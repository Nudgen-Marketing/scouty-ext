// The state every screen is drawn from. Plain data: built in the background, drawn by the popup
// (React) and the in-page overlay (plain DOM) through the same viewFor().
import type { CoachView, Fit, QuickWhy } from "../insights-protocol";
import type { Counts, ManifestReason, SectionName, SectionState } from "../protocol";

export type SectionLine = { section: SectionName; state: SectionState; reason: ManifestReason | null; count: number | null; degraded?: boolean };
export type StepStatus = "done" | "current" | "waiting";

/**
 * onProfile: false when the tab a capture action would start in is not a LinkedIn profile; the
 * screen then shows its Capture action disabled, with what to do instead. Absent means it can start.
 */
export type UiState = UiScreen & { onProfile?: boolean };

type UiScreen =
  | { kind: "permission" }
  | { kind: "signedOut" }
  | { kind: "connecting" }
  | { kind: "notOnProfile"; workspace: string }
  | { kind: "consent"; slug: string; workspace: string }
  /**
   * quickFailed: the last quick check of this profile could not be made (the footer says so, and why:
   * too many for now, with the minutes to wait when known, or offline). quickUnavailable: the app
   * cannot answer quick checks (an older app), so the button is not offered (2026-12-20).
   */
  | { kind: "ready"; slug: string; workspace: string; capturesLeft: number | null; quickFailed?: boolean | "tooMany" | "offline"; quickRetryMinutes?: number; quickUnavailable?: boolean }
  | { kind: "recent"; finalizedAt: string; now: string; workspace: string }
  | { kind: "capturing"; section: SectionName; count: number; cap: number; loading: boolean; steps: { section: SectionName; status: StepStatus }[]; minutesLeft: number; workspace: string }
  | { kind: "sending"; slow: boolean; workspace: string }
  | { kind: "doneComplete"; counts: Counts; workspace: string }
  | { kind: "donePartial"; sections: SectionLine[]; notExpanded: boolean; workspace: string }
  /**
   * left: the tab went somewhere the extension could not follow (another site, an address it cannot
   * see, a page outside the profile), as opposed to a sign-in page it actually saw. Same screen,
   * neutral copy.
   */
  | { kind: "linkedinSignIn"; workspace: string; left?: boolean }
  | { kind: "verification"; workspace: string }
  | { kind: "unavailable"; workspace: string }
  | { kind: "addressChanged"; address: string; workspace: string }
  | { kind: "offline"; workspace: string }
  | { kind: "connectionEnded" }
  | { kind: "limit"; resetAt: string | null; workspace: string }
  | { kind: "outdated" }
  | { kind: "notAvailable" }
  | { kind: "suppressed"; workspace: string }
  | { kind: "failed"; workspace: string }
  | { kind: "busy"; workspace: string }
  | { kind: "settings"; name: string; email: string; workspace: string; version: string }
  | { kind: "takenOver"; workspace: string }
  /**
   * Scouty answered but could not take it now; retryAt (ISO) only for a rate limit. sending: a
   * capture is kept and waits to be sent; false when the capture could not be started at all.
   */
  | { kind: "notAnswering"; retryAt: string | null; sending: boolean; workspace: string }
  /** The capture's 20 minutes ran out before it was sent (this browser's clock, or Scouty's 410). */
  | { kind: "expired"; workspace: string }
  /**
   * 28, extension coach v1 (docs/FEATURES-v0.2.md): the app's plan, fit and timing for the profile
   * in the tab, drawn in the popup and next to the profile on LinkedIn. panel: it is shown on the
   * page right now. startFailed: asking the app to write the plan did not go through.
   */
  | { kind: "insights"; workspace: string; coach: CoachView; panel: boolean; startFailed?: boolean; capturesLeft?: number | null; updating?: boolean }
  /** 29: the quick check reads the top of the profile page and asks Scouty for the fit. */
  | { kind: "quickChecking"; workspace: string }
  /** 30: the quick check's answer, before any capture. */
  | { kind: "quickResult"; workspace: string; fit: Fit; capturesLeft: number | null; why?: QuickWhy | null; person?: { name: string | null; headline: string | null } | null };

export type UiKind = UiScreen["kind"];

/**
 * The 30 screens: the 24 of plan 12.4 in its order, then three added after review (docs/DEVIATIONS.md):
 * "takenOver" (25, "This capture stopped") for a capture the server no longer knows, started again
 * from another browser or device or removed in Scouty; "notAnswering" (26, "Scouty isn't
 * responding") when Scouty is reachable but failing or rate-limiting, as opposed to 16,
 * "You're offline", which is only for a network failure; and "expired" (27, "This capture timed
 * out") when a capture's 20 minutes ran out before it was sent. Insights v1 adds 28 to 30
 * (docs/FEATURES-v0.2.md): "insights", "quickChecking" and "quickResult".
 */
export const UI_KINDS: readonly UiKind[] = [
  "permission", "signedOut", "connecting", "notOnProfile", "consent", "ready", "recent", "capturing", "sending",
  "doneComplete", "donePartial", "linkedinSignIn", "verification", "unavailable", "addressChanged", "offline",
  "connectionEnded", "limit", "outdated", "notAvailable", "suppressed", "failed", "busy", "settings", "takenOver",
  "notAnswering", "expired", "insights", "quickChecking", "quickResult",
];
