// Extension → app: a message to the Scouty team from the header's Send feedback and Report a problem
// (2026-12-19; before, a mailto: link that did nothing on a computer without a mail app). The app
// (POST /api/linkedin/ext/feedback) emails it to the Scouty team's inbox with the user's account, so
// the team can reply by email. It carries the user's words, the extension's version (a header), the
// browser and the name of the screen the user was on: nothing read from LinkedIn, no profile address.
import type { BrowserName } from "./protocol";

export type FeedbackKind = "feedback" | "problem";
export const FEEDBACK_KINDS: readonly FeedbackKind[] = ["feedback", "problem"];
/** The longest message, in characters (the app checks the same limit). */
export const FEEDBACK_MAX_CHARS = 2_000;
/** The screen's name: letters only, as the popup's view kinds are ("insights", "capturing", "panel"). */
export const FEEDBACK_SCREEN = /^[A-Za-z]{1,40}$/;
/** Where to write when the extension cannot send (signed out, offline): the address on the store listing. */
export const FEEDBACK_EMAIL = "contact@scouty.to";

export type FeedbackRequest = { kind: FeedbackKind; message: string; browser: BrowserName; screen: string | null };
/** replyTo: the account's email address the team replies to. */
export type FeedbackResponse = { received: true; replyTo: string | null };

/**
 * What the form shows after Send (src/background/feedback.ts). signedOut: no connection to Scouty;
 * offline: no answer; tooMany: the app's limit (retryAfterSeconds when it said); notReady: this app
 * cannot take messages yet (an older app, or the coach off); invalid: the message was refused as it
 * is; failed: anything else.
 */
export type FeedbackResult =
  | { ok: true; replyTo: string | null }
  | { ok: false; reason: "signedOut" | "offline" | "tooMany" | "notReady" | "invalid" | "failed"; retryAfterSeconds?: number };
