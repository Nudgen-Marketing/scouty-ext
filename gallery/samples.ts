// Fixed sample data: one UiState per screen (the 24 of plan 12.4 in its order, then "takenOver", "This capture stopped",
// "notAnswering", "Scouty isn't responding", and "expired", "This capture timed out"). Used by the
// state gallery and by the UI tests, so both show exactly the same 30 states. All names are invented.
import type { CoachView } from "../src/insights-protocol";
import type { UiState } from "../src/ui/state";

const workspace = "Example Workspace";

/** An invented coach view for a synthetic person, shaped like the app's plan: every group the panel can show. */
export const SAMPLE_COACH: CoachView = {
  person: { name: "Synthetic Person", headline: "Head of Sales at Example Software" },
  run: null,
  analyzedAt: "2026-12-12T09:00:00.000Z",
  canStart: true,
  planWithheld: false,
  refresh: null,
  gaps: null,
  summary: "Leads a sales team of eight and writes often about outbound tools.",
  fit: { level: "strong", reason: "Leads sales at a software company, the buyers this offer is for.", matches: ["Leads a team of eight sales reps", "Writes about outbound tooling"] },
  timing: [
    { kind: "new_role", text: "Became Head of Sales", why: "New leaders review their tools", date: "2026-10" },
    { kind: "recent_post", text: "Posted about hiring sales reps", why: null, date: "2026-12-11" },
  ],
  plan: {
    id: "plan_synthetic_01", summary: "Leads a sales team of eight and writes often about outbound tools.", leadLanguage: "en", nextStepId: "step_react_002",
    steps: [
      { id: "step_view_0001", stepKey: "view_profile", stage: "warm_up", kind: "view_profile", title: "View the profile", rationale: "They may see the visit.", text: null, charLimit: null, waitDays: 0, status: "done" },
      { id: "step_react_002", stepKey: "react:a1b2c3d4", stage: "engage", kind: "react", title: "React to the post about hiring", rationale: "A light first touch on a topic they care about.", text: null, charLimit: null, waitDays: 0, status: "todo" },
      { id: "step_invite_03", stepKey: "connect", stage: "connect", kind: "connect", title: "Send an invite with a note", rationale: "Mention the hiring post.", text: "Hi, your post on hiring reps rang true. Happy to swap notes.", charLimit: 200, waitDays: 2, status: "todo" },
    ],
  },
  appUrl: "https://scouty.to/dashboard/analytics/linkedin?linkedin=synthetic-person-one",
};

export const SAMPLES: readonly UiState[] = [
  { kind: "permission" },
  { kind: "signedOut" },
  { kind: "connecting" },
  { kind: "notOnProfile", workspace },
  { kind: "consent", slug: "synthetic-person-one", workspace },
  { kind: "ready", slug: "synthetic-person-one", workspace, capturesLeft: 38 },
  { kind: "recent", finalizedAt: "2026-11-20T09:00:00.000Z", now: "2026-11-23T10:00:00.000Z", workspace },
  {
    kind: "capturing", section: "posts", count: 23, cap: 50, loading: false, minutesLeft: 1, workspace,
    steps: [
      { section: "profile", status: "done" }, { section: "experience", status: "done" }, { section: "skills", status: "done" },
      { section: "posts", status: "current" }, { section: "comments", status: "waiting" }, { section: "reactions", status: "waiting" },
    ],
  },
  { kind: "sending", slow: true, workspace },
  { kind: "doneComplete", counts: { profileSections: 6, posts: 42, comments: 12, reactions: 50 }, workspace },
  {
    kind: "donePartial", notExpanded: false, workspace,
    sections: [
      { section: "profile", state: "complete", reason: null, count: 4 }, { section: "experience", state: "complete", reason: null, count: 1 },
      { section: "skills", state: "complete", reason: null, count: 1 }, { section: "posts", state: "partial", reason: "user_stopped", count: 23 },
      { section: "comments", state: "skipped", reason: "user_stopped", count: null }, { section: "reactions", state: "skipped", reason: "user_stopped", count: null },
    ],
  },
  { kind: "linkedinSignIn", workspace },
  { kind: "verification", workspace },
  { kind: "unavailable", workspace },
  { kind: "addressChanged", address: "https://www.linkedin.com/in/synthetic-person-renamed/", workspace },
  { kind: "offline", workspace },
  { kind: "connectionEnded" },
  { kind: "limit", resetAt: null, workspace },
  { kind: "outdated" },
  { kind: "notAvailable" },
  { kind: "suppressed", workspace },
  { kind: "failed", workspace },
  { kind: "busy", workspace },
  { kind: "settings", name: "Synthetic Tester", email: "tester@example.invalid", workspace, version: "0.2.0" },
  { kind: "takenOver", workspace },
  // A rate limit: the screen also says roughly when the next try is.
  { kind: "notAnswering", retryAt: "2026-11-23T10:42:00.000Z", sending: true, workspace },
  { kind: "expired", workspace },
  // Extension coach v1 (docs/FEATURES-v0.2.md): 28 to 30.
  { kind: "insights", workspace, panel: false, coach: SAMPLE_COACH },
  { kind: "quickChecking", workspace },
  { kind: "quickResult", workspace, capturesLeft: 38, fit: { level: "strong", reason: "Leads sales at a software company.", matches: ["Leads a team of eight sales reps"] }, why: null, person: { name: "Avery Example", headline: "Head of Sales at Example Software" } },
];

/**
 * Screens with a Capture action, drawn as they look when the popup's tab is not a LinkedIn profile:
 * the action disabled, with what to do instead (27, 25, 22).
 */
export const OFF_PROFILE_SAMPLES: readonly UiState[] = [
  { kind: "expired", workspace, onProfile: false },
  { kind: "takenOver", workspace, onProfile: false },
  { kind: "failed", workspace, onProfile: false },
];

/** What the in-page overlay shows during and after a capture. */
export const OVERLAY_SAMPLES: readonly UiState[] = [
  SAMPLES[7]!,
  { kind: "capturing", section: "experience", count: 0, cap: 0, loading: true, minutesLeft: 2, workspace, steps: [{ section: "profile", status: "done" }, { section: "experience", status: "current" }, { section: "skills", status: "waiting" }, { section: "posts", status: "waiting" }] },
  SAMPLES[8]!, SAMPLES[9]!, SAMPLES[10]!, SAMPLES[12]!, SAMPLES[15]!, SAMPLES[25]!,
];

/** A plan the app offers to write again (2026-12-20): a newer analysis would add to it, something it was written from changed, no analyses left. */
export const REFRESH_SAMPLES: UiState[] = [
  { kind: "insights", workspace, panel: false, coach: { ...SAMPLE_COACH, timing: [], refresh: "newVersion" } },
  { kind: "insights", workspace, panel: false, coach: { ...SAMPLE_COACH, refresh: "changed" } },
  { kind: "insights", workspace, panel: false, coach: { ...SAMPLE_COACH, timing: [], refresh: "newVersion", canStart: false } },
];

/** The quick check's answers without a judgement (2026-12-19): no offer known, nothing on the page. */
export const QUICK_ANSWER_SAMPLES: UiState[] = [
  { kind: "quickResult", workspace, capturesLeft: 38, why: "noOffer", person: { name: "Avery Example", headline: "Head of Sales at Example Software" },
    fit: { level: "unclear", reason: "Scouty doesn't know your offer yet. Add your website in Scouty, then check again.", matches: [] } },
  { kind: "quickResult", workspace, capturesLeft: 38, why: "emptyProfile", person: { name: "Avery Example", headline: null },
    fit: { level: "unclear", reason: "Too little on this profile to tell.", matches: [] } },
];
