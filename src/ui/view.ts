// viewFor(state): the view model of every screen (plan 12.4). Pure and framework-free: the popup
// (React) and the in-page overlay (plain DOM) are thin renderers of what this returns.
// Every string comes from messages.json through t(); a test fails on a sentence written here.
// Copy rule (owner feedback 2026-11-24): one short title, at most one short sentence, one clear
// primary action, no technical words.
import { runInFlight, signalTime, type CoachView, type Fit } from "../insights-protocol";
import type { UiAction } from "../messages";
import type { Counts, SectionName } from "../protocol";
import { t } from "./i18n";
import type { IconName } from "./icons";
import { UI_KINDS, type SectionLine, type UiKind, type UiState } from "./state";

export type ButtonVariant = "primary" | "outline" | "ghost" | "link";
export type ViewAction = { id: UiAction; label: string; variant: ButtonVariant; icon: IconName | null; disabled?: boolean };

/**
 * Extension coach v1 (docs/FEATURES-v0.2.md): a titled group of lines under the message. A line may
 * be a plan step (shown as done, skipped or next; ticking stays in the app) and carry words to copy
 * (copied by the renderer, never sent).
 */
export type ViewItem = {
  text: string;
  /** A quieter second line: a date and why, a step's rationale. */
  note: string | null;
  step: { done: boolean; next: boolean } | null;
  copy: { text: string; label: string; done: string } | null;
};
export type ViewSection = {
  id: "timing" | "fit" | "plan";
  heading: string;
  items: ViewItem[];
};

export type View = {
  /**
   * 1 to 30: the row of plan 12.4 (1 to 24), 25 for "takenOver", 26 for "notAnswering", 27 for
   * "expired", 28 to 30 for extension coach v1 ("insights", "quickChecking", "quickResult").
   */
  n: number;
  kind: UiKind;
  /** "alert" for errors (role="alert"), "status" otherwise (a polite live region). */
  tone: "status" | "alert";
  icon: IconName | null;
  title: string;
  /** At most one short sentence. */
  body: string[];
  bullets: string[];
  /** text: the count beside the bar ("23 of 50"), empty when there is none; valueText: the fuller screen-reader value. */
  progress: { value: number; max: number; text: string; valueText: string; indeterminate: boolean } | null;
  estimate: string | null;
  details: { label: string; value: string }[];
  /** True while something is happening without a number to show (spinner, or a "Working…" label under reduced motion). */
  working: boolean;
  primary: ViewAction | null;
  secondary: ViewAction | null;
  links: ViewAction[];
  /** Why the disabled action cannot be used yet and what to do; shown next to the actions. */
  hint: string | null;
  footer: string | null;
  workspace: string | null;
  showSettings: boolean;
  sections: ViewSection[];
};

const READING: Record<SectionName, string> = {
  profile: "readingProfile", experience: "readingExperience", skills: "readingSkills",
  posts: "readingPosts", comments: "readingComments", reactions: "readingReactions",
};
const PROGRESS_VALUE: Partial<Record<SectionName, string>> = {
  posts: "progressValuePosts", comments: "progressValueComments", reactions: "progressValueReactions",
};
const DAY_MS = 86_400_000;

const action = (id: UiAction, key: string, variant: ButtonVariant = "primary", icon: IconName | null = null): ViewAction =>
  ({ id, label: t(key), variant, icon });

const plural = (count: number, one: string, many: string): string => (count === 1 ? t(one) : t(many, count));

/** "Profile · 19 posts · 20 comments · 20 reactions". */
function countsLine(counts: Counts): string {
  const parts: string[] = [];
  if (counts.profileSections > 0) parts.push(t("countProfile"));
  parts.push(plural(counts.posts, "countPostsOne", "countPosts"));
  parts.push(plural(counts.comments, "countCommentsOne", "countComments"));
  parts.push(plural(counts.reactions, "countReactionsOne", "countReactions"));
  return parts.join(" · ");
}

/** The counts of what a partial capture did read; sections not read are left out. */
function partialCountsLine(sections: SectionLine[]): string {
  const read = (line: SectionLine): boolean => line.state === "complete" || line.state === "partial";
  const parts: string[] = [];
  if (sections.some((line) => line.section === "profile" && read(line))) parts.push(t("countProfile"));
  const KEYS = { posts: ["countPostsOne", "countPosts"], comments: ["countCommentsOne", "countComments"], reactions: ["countReactionsOne", "countReactions"] } as const;
  for (const [section, [one, many]] of Object.entries(KEYS)) {
    const line = sections.find((l) => l.section === section);
    if (line && read(line)) parts.push(plural(line.count ?? 0, one, many));
  }
  return parts.join(" · ");
}

/** The one short line that says why a capture is partial. */
function partialReason(sections: SectionLine[], notExpanded: boolean): string {
  const gaps = sections.filter((line) => line.state === "skipped" || line.state === "partial");
  if (gaps.some((line) => line.reason === "user_stopped")) return t("partialStopped");
  if (gaps.some((line) => line.reason === "signed_out_of_scouty")) return t("partialSignedOut");
  if (gaps.length === 0 && notExpanded) return t("partialShortened");
  return t("partialMissing");
}

function recentTitle(finalizedAt: string, now: string): string {
  const days = Math.max(0, Math.floor((Date.parse(now) - Date.parse(finalizedAt)) / DAY_MS));
  if (days === 0) return t("recentTitleToday");
  if (days === 1) return t("recentTitleYesterday");
  return t("recentTitleDays", days);
}

function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const item = (text: string, note: string | null = null): ViewItem => ({ text, note, step: null, copy: null });

/** A signal's date as the reader's locale writes it: "Dec 11, 2026", or "Oct 2026" when only the month is known. */
export function signalDate(date: string): string {
  const time = signalTime(date);
  if (time === null) return date;
  const withDay = date.length > 7;
  // In the language of the texts (messages.json's dateLocale), never the computer's: an English
  // screen on a Vietnamese computer says "Oct 2026", not "thg 10 2026".
  return new Date(time).toLocaleDateString(t("dateLocale") || "en", { timeZone: "UTC", year: "numeric", month: "short", ...(withDay ? { day: "numeric" } : {}) });
}

const FIT_WORDS: Record<Fit["level"], string> = { strong: "fitStrong", some: "fitSome", weak: "fitWeak", unclear: "fitUnclear" };
const FIT_TITLES: Record<Fit["level"], string> = { strong: "fitStrongTitle", some: "fitSomeTitle", weak: "fitWeakTitle", unclear: "fitUnclearTitle" };

/** The level and its reason, then the points where the person meets the offer. */
function fitSection(fit: Fit): ViewSection {
  return { id: "fit", heading: t("sectionFit"), items: [item(t(FIT_WORDS[fit.level]), fit.reason || null), ...fit.matches.map((match) => item(match))] };
}

/** Feature 3 first (why now, every line dated), then 2 (the fit) and 1 (the plan, with Copy). */
function coachSections(coach: CoachView): ViewSection[] {
  const sections: ViewSection[] = [];
  if (coach.timing.length > 0) {
    sections.push({ id: "timing", heading: t("sectionTiming"), items: coach.timing.map((signal) => item(signal.text, [signalDate(signal.date), signal.why].filter(Boolean).join(" · "))) });
  }
  if (coach.fit && coach.fit.level !== "unclear") sections.push(fitSection(coach.fit));
  const plan = coach.plan;
  if (plan && plan.steps.length > 0) {
    const doneCount = plan.steps.filter((step) => step.status !== "todo").length;
    sections.push({
      id: "plan", heading: t("sectionPlan", doneCount, plan.steps.length),
      items: plan.steps.map((step) => ({
        text: step.title,
        note: step.status === "done" ? t("stepDone") : step.status === "skipped" ? t("stepSkipped") : step.rationale || null,
        step: { done: step.status !== "todo", next: plan.nextStepId === step.id },
        copy: step.text && step.status === "todo" ? { text: step.text, label: t("actionCopy"), done: t("copied") } : null,
      })),
    });
  }
  return sections;
}

/** What the insights screen says and offers, by where the app is with the plan. */
function coachDraft(state: Extract<UiState, { kind: "insights" }>): Draft {
  const coach = state.coach;
  const open = state.panel ? action("openAnalysis", "actionOpenInScouty", "primary", "external") : action("showPanel", "actionShowPanel");
  const base: Draft = {
    title: coach.person?.name ?? t("insightsTitle"),
    secondary: state.panel ? action("hidePanel", "actionClose", "outline") : action("openAnalysis", "actionOpenInScouty", "outline", "external"),
    links: [action("captureAgain", "actionCaptureAgain", "link")],
    footer: state.startFailed ? t("startFailed") : null,
  };
  if (runInFlight(coach)) return { ...base, body: [t("insightsAnalyzing")], working: true, primary: state.panel ? null : open };
  if (coach.planWithheld) return { ...base, body: [t("planWithheld")], primary: action("openAnalysis", "actionOpenInScouty", "primary", "external"), secondary: state.panel ? base.secondary : null };
  if (!coach.plan) {
    const failed = coach.run?.status === "failed";
    const start = action("startPlan", failed ? "actionTryAgain" : "actionWritePlan");
    return {
      ...base, body: [failed ? (coach.run?.message ?? t("planFailed")) : t("noPlanYet")],
      primary: coach.canStart ? start : { ...start, disabled: true },
      ...(coach.canStart ? {} : { hint: t("noAllowance") }),
    };
  }
  const summary = coach.plan.summary || coach.summary;
  return { ...base, body: summary ? [summary] : [], sections: coachSections(coach), primary: open };
}

type Draft = Partial<View> & { title: string };

function draft(state: UiState): Draft {
  switch (state.kind) {
    case "permission":
      return { title: t("permissionTitle"), body: [t("permissionBody")], primary: action("allow", "actionAllow"), secondary: action("whatItReads", "actionWhatScoutyReads", "link", "external") };
    case "signedOut":
      return {
        // Someone with a Scouty account signs in (primary); someone new creates one right here.
        title: t("signedOutTitle"), body: [t("signedOutBody")], primary: action("connect", "actionSignIn"), secondary: action("signUp", "actionSignUp", "outline"),
      };
    case "connecting":
      return { title: t("connectingTitle"), body: [t("connectingBody")], working: true, secondary: action("cancelConnect", "actionCancel", "outline") };
    case "notOnProfile":
      return { title: t("notOnProfileTitle"), body: [t("notOnProfileBody")], primary: action("openScouty", "actionOpenScouty", "primary", "external") };
    case "consent":
      return {
        title: t("consentTitle"), bullets: [t("consentPoint1"), t("consentPoint2"), t("consentPoint3")],
        primary: action("acceptConsent", "actionAcceptConsent"), secondary: action("cancel", "actionCancel", "outline"),
      };
    case "ready":
      return {
        // Feature 2: a quick check of the top of the profile before the whole capture.
        title: t("readyTitle"), primary: action("capture", "actionCapture"), secondary: action("quickCheck", "actionQuickCheck", "outline"),
        footer: state.quickFailed ? t("quickFailed") : state.capturesLeft === null ? null : plural(state.capturesLeft, "capturesLeftOne", "capturesLeft"),
      };
    case "recent":
      return {
        title: recentTitle(state.finalizedAt, state.now), body: [t("recentBody")],
        primary: action("showResults", "actionShowResults"), secondary: action("captureAgain", "actionCaptureAgain", "outline"),
        links: [action("openAnalysis", "actionOpenInScouty", "link", "external")],
      };
    case "capturing": {
      const counted = state.cap > 0;
      const valueKey = PROGRESS_VALUE[state.section];
      const text = state.loading ? t("progressLoading") : counted ? t("progressCount", state.count, state.cap) : "";
      const title = t(READING[state.section]);
      return {
        // The one place the trust message is shown: while Scouty is on the page.
        title, body: [t("readingTrust")],
        progress: {
          value: counted ? Math.min(state.count, state.cap) : 0, max: counted ? state.cap : 1, text,
          valueText: counted && valueKey && !state.loading ? t(valueKey, state.count, state.cap) : text || title,
          indeterminate: state.loading || !counted,
        },
        estimate: state.minutesLeft <= 1 ? t("estimateOne") : t("estimateMany", state.minutesLeft),
        primary: action("stop", "actionStop", "primary", "x"),
      };
    }
    case "sending":
      return { title: t("sendingTitle"), body: [state.slow ? t("sendingSlow") : t("sendingBody")], working: true };
    case "doneComplete":
      return {
        // Feature 1: the results open next to the profile, not only in the app.
        title: t("doneTitle"), icon: "check", body: [countsLine(state.counts)],
        primary: action("showResults", "actionShowResults"), secondary: action("openAnalysis", "actionOpenInScouty", "outline", "external"),
        links: [action("dismiss", "actionClose", "link")],
      };
    case "donePartial": {
      const counts = partialCountsLine(state.sections);
      return {
        // The counts line, then one short line on what is missing.
        title: t("partialTitle"), body: counts ? [counts, partialReason(state.sections, state.notExpanded)] : [partialReason(state.sections, state.notExpanded)],
        primary: action("showResults", "actionShowResults"), secondary: action("captureAgain", "actionCaptureAgain", "outline"),
        links: [action("openAnalysis", "actionOpenInScouty", "link", "external")],
      };
    }
    case "linkedinSignIn":
      if (state.left) {
        // Not a sign-in page the reader saw: the tab simply left the profile.
        return { tone: "alert", icon: "alert", title: t("leftPageTitle"), body: [t("leftPageBody")], primary: action("captureAgain", "actionCapture") };
      }
      return { tone: "alert", icon: "alert", title: t("linkedinSignInTitle"), body: [t("linkedinSignInBody")], primary: action("captureAgain", "actionTryAgain") };
    case "verification":
      return { tone: "alert", icon: "alert", title: t("verificationTitle"), body: [t("verificationBody")], primary: action("dismiss", "actionOk") };
    case "unavailable":
      return { tone: "alert", icon: "alert", title: t("unavailableTitle"), body: [t("unavailableBody")], primary: action("dismiss", "actionOk") };
    case "addressChanged":
      return { tone: "alert", icon: "alert", title: t("addressChangedTitle"), body: [t("addressChangedBody")], primary: action("capture", "actionCaptureThisPage") };
    case "offline":
      return { tone: "alert", icon: "alert", title: t("offlineTitle"), body: [t("offlineBody")], primary: action("retryNow", "actionTryNow") };
    case "notAnswering":
      if (!state.sending) {
        // The capture could not be started: nothing is kept, so Try now starts it again.
        return {
          tone: "alert", icon: "alert", title: t("notAnsweringTitle"),
          body: [state.retryAt ? t("notAnsweringStartRetryAt", clockTime(state.retryAt)) : t("notAnsweringStartBody")],
          primary: action("capture", "actionTryNow"),
        };
      }
      return {
        tone: "alert", icon: "alert", title: t("notAnsweringTitle"),
        body: [state.retryAt ? t("notAnsweringRetryAt", clockTime(state.retryAt)) : t("notAnsweringBody")],
        primary: action("retryNow", "actionTryNow"),
      };
    case "connectionEnded":
      return { tone: "alert", icon: "alert", title: t("connectionEndedTitle"), body: [t("connectionEndedBody")], primary: action("connect", "actionConnect") };
    case "limit":
      return {
        tone: "alert", icon: "alert", title: t("limitTitle"), body: [state.resetAt ? t("limitBody", clockTime(state.resetAt)) : t("limitBodyLater")],
        primary: action("openScouty", "actionOpenScouty", "primary", "external"),
      };
    case "outdated":
      return { tone: "alert", icon: "alert", title: t("outdatedTitle"), body: [t("outdatedBody")], primary: action("openStore", "actionOpenStore", "primary", "external") };
    case "notAvailable":
      return { tone: "alert", icon: "alert", title: t("notAvailableTitle"), body: [t("notAvailableBody")], primary: action("openScouty", "actionOpenScouty", "primary", "external") };
    case "suppressed":
      return { tone: "alert", icon: "alert", title: t("suppressedTitle"), body: [t("suppressedBody")], primary: action("dismiss", "actionOk") };
    case "failed":
      return { tone: "alert", icon: "alert", title: t("failedTitle"), body: [t("failedBody")], primary: action("captureAgain", "actionTryAgain") };
    case "busy":
      return { tone: "alert", icon: "alert", title: t("busyTitle"), body: [t("busyBody")], primary: action("showCapture", "actionShowIt") };
    case "settings":
      return {
        title: t("settingsTitle"),
        details: [
          { label: t("settingsAccount"), value: [state.name, state.email].filter(Boolean).join(" · ") },
          { label: t("settingsWorkspace"), value: state.workspace },
          { label: t("settingsVersion"), value: state.version },
        ],
        links: [action("switchWorkspace", "actionSwitchWorkspace", "link"), action("whatItReads", "actionWhatScoutyReads", "link", "external")],
        secondary: action("disconnect", "actionDisconnect", "outline"),
      };
    case "takenOver":
      return {
        tone: "alert", icon: "alert", title: t("takenOverTitle"), body: [t("takenOverBody")],
        primary: action("dismiss", "actionOk"), secondary: action("captureAgain", "actionCaptureHere", "outline"),
      };
    case "expired":
      // Capture starts a new capture of the profile in the tab the popup is on, as Capture here does on 25.
      return {
        tone: "alert", icon: "alert", title: t("expiredTitle"), body: [t("expiredBody")],
        primary: action("captureAgain", "actionCapture"), secondary: action("dismiss", "actionOk", "outline"),
      };
    case "insights":
      return coachDraft(state);
    case "quickChecking":
      return { title: t("quickCheckingTitle"), body: [t("quickCheckingBody")], working: true, secondary: action("dismiss", "actionCancel", "outline") };
    case "quickResult":
      return {
        title: t(FIT_TITLES[state.fit.level]), sections: [fitSection(state.fit)],
        primary: action("capture", "actionCapture"), secondary: action("dismiss", "actionNotNow", "outline"),
        footer: state.capturesLeft === null ? null : plural(state.capturesLeft, "capturesLeftOne", "capturesLeft"),
      };
  }
}

/** The actions that start a capture in the tab the popup (or the overlay) is on. */
const CAPTURE_ACTIONS: readonly UiAction[] = ["capture", "captureAgain", "quickCheck"];

/** Off a profile, a capture action could not start: it is shown disabled, with what to do instead. */
function blockCapture(d: Draft): Draft {
  const blocked = (a: ViewAction | null | undefined): ViewAction | null | undefined => (a && CAPTURE_ACTIONS.includes(a.id) ? { ...a, disabled: true } : a);
  const primary = blocked(d.primary);
  const secondary = blocked(d.secondary);
  const links = d.links?.map((link) => blocked(link) ?? link);
  const changedLinks = links?.some((link, i) => link !== d.links?.[i]) ?? false;
  if (primary === d.primary && secondary === d.secondary && !changedLinks) return d;
  return { ...d, primary, secondary, ...(links ? { links } : {}), hint: t("captureNeedsProfile") };
}

export function viewFor(state: UiState): View {
  const d = state.onProfile === false ? blockCapture(draft(state)) : draft(state);
  const workspace = "workspace" in state && state.workspace ? state.workspace : null;
  return {
    n: UI_KINDS.indexOf(state.kind) + 1,
    kind: state.kind,
    tone: d.tone ?? "status",
    icon: d.icon ?? null,
    title: d.title,
    body: d.body ?? [],
    bullets: d.bullets ?? [],
    progress: d.progress ?? null,
    estimate: d.estimate ?? null,
    details: d.details ?? [],
    working: d.working ?? false,
    primary: d.primary ?? null,
    secondary: d.secondary ?? null,
    links: d.links ?? [],
    hint: d.hint ?? null,
    footer: d.footer ?? null,
    workspace,
    showSettings: workspace !== null && state.kind !== "settings",
    sections: d.sections ?? [],
  };
}
