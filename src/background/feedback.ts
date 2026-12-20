// The header's Send feedback and Report a problem (popup and panel). Until 2026-12-18 they opened a
// mailto: link, which does nothing on a computer without a mail app (the owner's own test). Now the
// popup's form sends the message to the Scouty app, which emails it to the Scouty team's inbox with
// the user's account (src/feedback-protocol.ts); the team replies to the account's email address.
// When it cannot be sent (signed out, offline, an app without the route), the form keeps the words
// and shows the team's address to write to instead.
import { BROWSER } from "../config";
import { FEEDBACK_KINDS, FEEDBACK_MAX_CHARS, FEEDBACK_SCREEN, type FeedbackKind, type FeedbackResult } from "../feedback-protocol";
import type { Api } from "./api";
import { ApiError, NetworkError, SignedOutError } from "./api";

export type FeedbackInput = { kind: FeedbackKind; message: string; screen: string | null; requestId: string };
export type { FeedbackResult };

const REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

/** The message as sent: trimmed, at most FEEDBACK_MAX_CHARS characters (code points), or null when empty. */
export function feedbackText(message: unknown): string | null {
  if (typeof message !== "string") return null;
  const text = message.trim();
  return text ? Array.from(text).slice(0, FEEDBACK_MAX_CHARS).join("") : null;
}

/**
 * The page that shows the form in a tab, for the panel's Feedback button (the panel has no room for
 * it): the popup's page with the form's kind after "#" (store builds read no query string: only the
 * end-to-end build names a tab there).
 */
export function feedbackPagePath(kind: FeedbackKind): string {
  return `popup.html#${kind}`;
}

export async function sendFeedback(api: Pick<Api, "feedback">, input: FeedbackInput): Promise<FeedbackResult> {
  const message = feedbackText(input.message);
  if (!FEEDBACK_KINDS.includes(input.kind) || !message || !REQUEST_ID.test(input.requestId)) return { ok: false, reason: "invalid" };
  const screen = typeof input.screen === "string" && FEEDBACK_SCREEN.test(input.screen) ? input.screen : null;
  try {
    const answer = await api.feedback({ kind: input.kind, message, browser: BROWSER, screen }, input.requestId);
    const replyTo = answer && typeof answer === "object" && typeof answer.replyTo === "string" ? answer.replyTo : null;
    return { ok: true, replyTo };
  } catch (error) {
    if (error instanceof SignedOutError) return { ok: false, reason: "signedOut" };
    if (error instanceof NetworkError) return { ok: false, reason: "offline" };
    if (error instanceof ApiError) {
      if (error.status === 429) return { ok: false, reason: "tooMany", ...(error.retryAfterMs ? { retryAfterSeconds: Math.ceil(error.retryAfterMs / 1000) } : {}) };
      // No such route (an app from before 2026-12-19) or the coach turned off: write by email instead.
      if (error.status === 404 || error.status === 405 || error.code === "LINKEDIN_DISABLED" || error.code === "LINKEDIN_NOT_AVAILABLE") return { ok: false, reason: "notReady" };
      if (error.status === 400 || error.status === 413 || error.status === 415 || error.status === 422) return { ok: false, reason: "invalid" };
    }
    return { ok: false, reason: "failed" };
  }
}

/** Longest draft kept: the form's limit with room for an over-long paste the form then refuses. */
const DRAFT_MAX_CHARS = FEEDBACK_MAX_CHARS * 2;

/**
 * The feedback form's unsent words (2026-12-20), one per kind, in session storage: closing the
 * popup does not lose them, closing the browser does. With text: keep it (empty forgets); without:
 * read it back.
 */
export function feedbackDrafts(store: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void>; remove(key: string): Promise<void> }) {
  return async (kind: FeedbackKind, text?: string): Promise<string | null> => {
    if (!FEEDBACK_KINDS.includes(kind)) return null;
    const key = `feedbackDraft.${kind}`;
    if (text === undefined) {
      const value = await store.get(key);
      return typeof value === "string" ? value : null;
    }
    if (text) await store.set(key, text.slice(0, DRAFT_MAX_CHARS));
    else await store.remove(key);
    return null;
  };
}
