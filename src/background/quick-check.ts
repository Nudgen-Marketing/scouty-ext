// Feature 2, the quick check (docs/FEATURES-v0.2.md): on the user's click, the same reader reads only
// the top of the profile page the user is on (the "profile" section: name, headline, about), and
// the app answers how well the person fits the user's offer (campaignFit's levels). No capture is made and nothing else is read. At most one
// quick check at a time, and never while a capture runs (the caller checks).
import { BROWSER, LINKEDIN_ORIGIN } from "../config";
import { quickWhyOf, validateFit, type Fit, type QuickWhy } from "../insights-protocol";
import type { ProfileContent } from "../protocol";
import type { ReaderArgs, ReaderResult } from "../messages";
import { profileFromUrl } from "../profile-key";
import type { Api } from "./api";
import { ApiError, NetworkError } from "./api";

export const QUICK_KEY = "quick.v1";
/** Only the top of the profile goes to Scouty: what the app's quick check reads (scouty quick-fit.ts QUICK_CLAMPS). */
export const QUICK_PROFILE = { sections: 4, sectionChars: 1_500, totalChars: 4_000 } as const;

/** The profile cut to its top: the first sections, each and all together within the quick check's budget. */
export function topOfProfile(profile: ProfileContent): ProfileContent {
  let left: number = QUICK_PROFILE.totalChars;
  const sections: ProfileContent["sections"] = [];
  const truncated = new Set(profile.truncated);
  for (const section of profile.sections.slice(0, QUICK_PROFILE.sections)) {
    if (left <= 0) break;
    const chars = Array.from(section.text);
    const keep = Math.min(QUICK_PROFILE.sectionChars, left);
    if (chars.length > keep) truncated.add(section.label);
    const text = chars.slice(0, keep).join("");
    left -= Array.from(text).length;
    sections.push({ label: section.label, text });
  }
  const labels = new Set(sections.map((section) => section.label));
  return { name: profile.name, headline: profile.headline, sections, truncated: [...truncated].filter((label) => labels.has(label)) };
}
/** A read that has not answered after this long has failed (the profile section's own budget is 45 s). */
export const QUICK_TIMEOUT_MS = 60_000;

export type QuickState =
  | { phase: "reading" | "checking"; tabId: number; profileKey: string; url: string; startedAt: number }
  /** person: the name and headline just read (shown with the answer, so it is plain what was read). */
  | { phase: "done"; tabId: number; profileKey: string; fit: Fit; why?: QuickWhy | null; person?: { name: string | null; headline: string | null } }
  /**
   * reason (2026-12-20): what went wrong, so the screen says what to do: wait (tooMany, with the
   * app's Retry-After), get back online, or nothing (failed). notReady (an app without the route, or
   * the coach turned off) also hides Quick check for a day.
   */
  | { phase: "failed"; tabId: number; profileKey: string; reason?: QuickFailure; retryAfterSeconds?: number };

export type QuickFailure = "tooMany" | "offline" | "notReady" | "failed";
/** How long an app that cannot answer quick checks keeps the button hidden. */
export const QUICK_NOT_READY_MS = 24 * 60 * 60 * 1000;
const NOT_READY_KEY = "quick.notReady.v1";

/** Why a quick check's request failed, as the feedback form reads the same errors. */
export function quickFailure(error: unknown): { reason: QuickFailure; retryAfterSeconds?: number } {
  if (error instanceof NetworkError) return { reason: "offline" };
  if (error instanceof ApiError) {
    if (error.status === 429) return { reason: "tooMany", ...(error.retryAfterMs ? { retryAfterSeconds: Math.ceil(error.retryAfterMs / 1000) } : {}) };
    if (error.status === 404 || error.status === 405 || error.code === "LINKEDIN_DISABLED" || error.code === "LINKEDIN_NOT_AVAILABLE") return { reason: "notReady" };
  }
  return { reason: "failed" };
}

type Store = { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void>; remove(key: string): Promise<void> };
export type QuickDeps = {
  api: Pick<Api, "quickCheck">;
  store: Store;
  inject(tabId: number): Promise<boolean>;
  now(): number;
  changed(): void;
};

export function createQuickCheck(deps: QuickDeps) {
  async function load(): Promise<QuickState | null> {
    const value = (await deps.store.get(QUICK_KEY)) as QuickState | undefined;
    if (!value || typeof value !== "object" || typeof value.phase !== "string") return null;
    // A read that never answered (the tab was closed, the page was replaced) ends as failed.
    if ((value.phase === "reading" || value.phase === "checking") && deps.now() - value.startedAt > QUICK_TIMEOUT_MS) {
      const failed: QuickState = { phase: "failed", tabId: value.tabId, profileKey: value.profileKey };
      await deps.store.set(QUICK_KEY, failed);
      return failed;
    }
    return value;
  }
  async function save(state: QuickState | null): Promise<void> {
    if (state) await deps.store.set(QUICK_KEY, state);
    else await deps.store.remove(QUICK_KEY);
    deps.changed();
  }
  async function reading(tabId: number | null): Promise<Extract<QuickState, { startedAt: number }> | null> {
    const state = await load();
    return state && state.phase === "reading" && tabId !== null && state.tabId === tabId ? state : null;
  }

  return {
    current: load,

    /** False for a day after the app said it cannot answer quick checks (notReady). */
    async available(): Promise<boolean> {
      const since = await deps.store.get(NOT_READY_KEY);
      return !(typeof since === "number" && deps.now() - since < QUICK_NOT_READY_MS);
    },

    /** The quick check of this profile in this tab, if any. */
    async forTab(tabId: number | null, profileKey: string): Promise<QuickState | null> {
      const state = await load();
      return state && tabId !== null && state.tabId === tabId && state.profileKey === profileKey ? state : null;
    },

    /** True while this tab's reader belongs to the quick check (the gate routes its messages here). */
    async owns(tabId: number | null): Promise<boolean> {
      return (await reading(tabId)) !== null;
    },

    /** Starts a quick check of the profile in the tab. False when the tab is not a profile or the reader could not be started. */
    async start(tabId: number, url: string): Promise<boolean> {
      const profile = profileFromUrl(url, LINKEDIN_ORIGIN);
      if (!profile) return false;
      await save({ phase: "reading", tabId, profileKey: profile.key, url: profile.url, startedAt: deps.now() });
      if (await deps.inject(tabId)) return true;
      await save({ phase: "failed", tabId, profileKey: profile.key });
      return false;
    },

    async readerHello(tabId: number | null): Promise<{ args: ReaderArgs | null }> {
      const state = await reading(tabId);
      if (!state) return { args: null };
      return { args: { section: "profile", profileKey: state.profileKey, seq: 1, cap: 0, browser: BROWSER } };
    },

    async readerProgress(tabId: number | null): Promise<{ stop: boolean }> {
      return { stop: (await reading(tabId)) === null };
    },

    async readerResult(tabId: number | null, result: ReaderResult): Promise<void> {
      const state = await reading(tabId);
      if (!state) return;
      const profile = result.kind === "read" ? result.payload.profile : null;
      if (result.kind !== "read" || !profile) return save({ phase: "failed", tabId: state.tabId, profileKey: state.profileKey });
      await save({ ...state, phase: "checking" });
      try {
        const answer = await deps.api.quickCheck({ linkedinUrl: state.url, profile: topOfProfile(profile), selectorsVersion: result.payload.selectorsVersion, browser: result.payload.browser });
        const checked = validateFit(answer && typeof answer === "object" ? (answer as { fit?: unknown }).fit : undefined);
        if (!checked.ok) throw new Error("bad answer");
        // The user may have dismissed it meanwhile: only a check still under way is answered.
        const now = await load();
        if (now?.phase === "checking" && now.tabId === state.tabId && now.profileKey === state.profileKey) {
          await save({
            phase: "done", tabId: state.tabId, profileKey: state.profileKey, fit: checked.value, why: quickWhyOf(answer),
            person: { name: profile.name?.trim() || null, headline: profile.headline?.trim() || null },
          });
        }
      } catch (error) {
        const failure = quickFailure(error);
        if (failure.reason === "notReady") await deps.store.set(NOT_READY_KEY, deps.now());
        const now = await load();
        if (now?.phase === "checking" && now.tabId === state.tabId) await save({ phase: "failed", tabId: state.tabId, profileKey: state.profileKey, ...failure });
      }
    },

    async clear(): Promise<void> {
      if (await load()) await save(null);
    },
  };
}

export type QuickCheck = ReturnType<typeof createQuickCheck>;
