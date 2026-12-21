// viewFor(state): the view model of every screen (plan 12.4). Pure and framework-free: the popup
// (React) and the in-page overlay (plain DOM) are thin renderers of what this returns.
// Every string comes from messages.json through t(); a test fails on a sentence written here.
// Copy rule (owner feedback 2026-11-24): one short title, at most one short sentence, one clear
// primary action, no technical words.
import { runInFlight, signalTime, type CaptureGap, type CoachView, type Fit } from "../insights-protocol";
import type { UiAction } from "../messages";
import type { Counts, SectionName } from "../protocol";
import { t } from "./i18n";
import type { IconName } from "./icons";
import { UI_KINDS, type SectionLine, type UiKind, type UiState } from "./state";
import { initials, STEP_LOOK, TIMING_LOOK, type LineLook } from "./step-style";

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
  /** failed: what the button says when the browser refused the clipboard (the words are then selected). */
  copy: { text: string; label: string; done: string; failed: string } | null;
  /** The icon and hue of a plan step or timing line (src/ui/step-style.ts); null for other lines. */
  look: LineLook | null;
  /** A timing line's date, which the popup also shows as a small tag beside the words (the note still starts with it). */
  badge?: string | null;
};
export type ViewSection = {
  id: "timing" | "fit" | "plan";
  heading: string;
  items: ViewItem[];
  /**
   * The plan's steps done and in all, drawn as a bar beside the heading; null for other groups.
   * updating: Scouty said the plan changed there and its new answer is not in yet (the tag says so).
   */
  progress: { done: number; total: number; updating?: boolean } | null;
  /**
   * The plan's only: a line at the top of the plan saying it can be written again and why, with the
   * action that does it (null when the workspace has no analyses left today).
   */
  notice?: { text: string; action: ViewAction | null } | null;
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
  /** The person's initials on the plan screen, drawn in the avatar circle; null elsewhere. */
  initials: string | null;
  /** On the plan screen: the person's LinkedIn headline and the fit as a tag beside the name; null elsewhere. */
  person: { headline: string | null; fit: { label: string; tone: FitTone } | null } | null;
  /** On the plan screen: how many captures are left today ("38 captures left today"), when known. */
  quota: string | null;
};

/** A timing line's note without the date the tag beside the words already shows (popup and panel). */
export function noteBesideBadge(entry: ViewItem): string | null {
  if (!entry.badge || !entry.note) return entry.note;
  if (entry.note === entry.badge) return null;
  return entry.note.startsWith(`${entry.badge} · `) ? entry.note.slice(entry.badge.length + 3) : entry.note;
}

/** The colour of the fit tag: the app's good, waiting and problem pills. */
export type FitTone = "good" | "waiting" | "problem";
const FIT_TONES: Record<Exclude<Fit["level"], "unclear">, FitTone> = { strong: "good", some: "waiting", weak: "problem" };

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

/** A time in the language of the texts (messages.json's dateLocale), as dates are: never the browser's own (2026-12-20). */
function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(t("dateLocale") || "en", { hour: "numeric", minute: "2-digit" });
}

const item = (text: string, note: string | null = null, look: LineLook | null = null): ViewItem => ({ text, note, step: null, copy: null, look });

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
/**
 * The quick check's levels (2026-12-20): it read only the top of the profile, so its words say
 * "likely", never the full analysis's own "Strong fit", which a quick look must not be taken for.
 */
const QUICK_FIT_WORDS: Record<Fit["level"], string> = { strong: "quickFitStrong", some: "quickFitSome", weak: "quickFitWeak", unclear: "fitUnclear" };

/** The level and its reason, then the points where the person meets the offer. */
function fitSection(fit: Fit, quick = false): ViewSection {
  const words = quick ? QUICK_FIT_WORDS : FIT_WORDS;
  return { id: "fit", heading: t(quick ? "quickSectionFit" : "sectionFit"), items: [item(t(words[fit.level]), fit.reason || null), ...fit.matches.map((match) => item(match))], progress: null };
}

/** The quick check's person: the headline read, and the fit as a tag when the app judged it. */
function quickPerson(state: Extract<UiState, { kind: "quickResult" }>): View["person"] {
  const judged = !state.why && state.fit.level !== "unclear";
  return { headline: state.person?.headline ?? null, fit: judged ? { label: t(QUICK_FIT_WORDS[state.fit.level]), tone: FIT_TONES[state.fit.level as Exclude<Fit["level"], "unclear">] } : null };
}

/** The plan's tag: "3 of 7 done", or "Updating…" while Scouty's newer answer is on its way. */
export function planCountLabel(progress: NonNullable<ViewSection["progress"]>): string {
  return progress.updating ? t("planUpdating") : t("planDone", progress.done, progress.total);
}

/** Feature 3 first (why now, every line dated), then 2 (the fit) and 1 (the plan, with Copy). */
function coachSections(coach: CoachView, updating = false): ViewSection[] {
  const sections: ViewSection[] = [];
  if (coach.timing.length > 0) {
    sections.push({ id: "timing", heading: t("sectionTiming"), items: coach.timing.map((signal) => ({ ...item(signal.text, [signalDate(signal.date), signal.why].filter(Boolean).join(" · "), TIMING_LOOK[signal.kind]), badge: signalDate(signal.date) || null })), progress: null });
  }
  if (coach.fit && coach.fit.level !== "unclear") sections.push(fitSection(coach.fit));
  const plan = coach.plan;
  if (plan && plan.steps.length > 0) {
    const doneCount = plan.steps.filter((step) => step.status !== "todo").length;
    sections.push({
      id: "plan", heading: t("sectionPlan", doneCount, plan.steps.length), progress: { done: doneCount, total: plan.steps.length, ...(updating ? { updating: true } : {}) },
      notice: planNotice(coach),
      items: plan.steps.map((step) => ({
        text: step.title,
        note: step.status === "done" ? t("stepDone") : step.status === "skipped" ? t("stepSkipped") : step.rationale || null,
        step: { done: step.status !== "todo", next: plan.nextStepId === step.id },
        copy: step.text && step.status === "todo" ? { text: step.text, label: t("actionCopy"), done: t("copied"), failed: t("copyFailed") } : null,
        look: STEP_LOOK[step.kind],
      })),
    });
  }
  return sections;
}

/**
 * Writing the plan again, offered at the top of the plan (2026-12-20): a must when something it was
 * written from changed, an offer when only a newer analysis would add the dated reasons to reach out.
 * A plan written from a capture that stopped early says what was not read, with Capture again
 * (2026-12-21), unless it is already out of date (writing it again comes first).
 */
function planNotice(coach: CoachView): ViewSection["notice"] {
  if (coach.gaps && coach.refresh !== "changed") return { text: partialText(coach.gaps), action: action("captureAgain", "actionCaptureAgain", "link") };
  if (!coach.refresh) return null;
  const text = t(coach.refresh === "changed" ? "planRefreshChanged" : "planRefreshNewVersion");
  return { text: coach.canStart ? text : `${text} ${t("noAllowance")}`, action: coach.canStart ? action("startPlan", "actionUpdatePlan", "link") : null };
}

/** "their posts, comments and reactions": the gaps a partial capture left, in English. */
function partialText(gaps: CaptureGap[]): string {
  const names = gaps.map((gap) => t(GAP_NAMES[gap]));
  if (names.length === 0) return t("planPartialSome");
  const list = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} ${t("listAnd")} ${names.at(-1)!}`;
  return t("planPartial", list);
}
const GAP_NAMES = { profile: "gapProfile", posts: "gapPosts", comments: "gapComments", reactions: "gapReactions" } as const satisfies Record<CaptureGap, string>;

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
  // The plan's notice carries Capture again when the capture stopped early: not twice.
  const links = coach.gaps && coach.refresh !== "changed" && coach.plan.steps.length > 0 ? [] : base.links;
  return { ...base, body: summary ? [summary] : [], sections: coachSections(coach, state.updating === true), primary: open, links };
}

type Draft = Partial<View> & { title: string };

/** Why the last quick check could not be made, and what to do (2026-12-20). */
function quickFailedText(state: Extract<UiState, { kind: "ready" }>): string {
  if (state.quickFailed === "offline") return t("quickOffline");
  if (state.quickFailed === "tooMany") return state.quickRetryMinutes ? plural(state.quickRetryMinutes, "quickTooManyMinute", "quickTooManyMinutes") : t("quickTooMany");
  return t("quickFailed");
}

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
        title: t("readyTitle"), primary: action("capture", "actionCapture"), secondary: state.quickUnavailable ? null : action("quickCheck", "actionQuickCheck", "outline"),
        footer: state.quickFailed ? quickFailedText(state) : state.capturesLeft === null ? null : plural(state.capturesLeft, "capturesLeftOne", "capturesLeft"),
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
    case "quickResult": {
      // The person just read heads the answer (2026-12-19), so it is plain that the page was read.
      const footer = state.capturesLeft === null ? null : plural(state.capturesLeft, "capturesLeftOne", "capturesLeft");
      const title = state.person?.name ?? t(FIT_TITLES[state.fit.level]);
      if (state.why === "noOffer") {
        // Nothing to compare with: say so, and where to fix it; a capture still works.
        return {
          title, body: [t("quickNoOfferBody"), t("quickNoOfferHint")],
          // Today's captures go beside Check again and Not now (the quota card), as on the plan screen.
          primary: action("addWebsite", "actionAddWebsite", "primary", "external"), secondary: action("capture", "actionCapture", "outline"),
          links: [action("quickCheck", "actionCheckAgain", "link"), action("dismiss", "actionNotNow", "link")],
        };
      }
      if (state.why === "emptyProfile") {
        return { title, body: [t("quickEmptyBody")], primary: action("capture", "actionCapture"), secondary: action("dismiss", "actionNotNow", "outline"), footer };
      }
      // A first look, said as one: what it read, and that a capture gives the full analysis and the plan.
      return {
        title, body: [t("quickBasis")], sections: [fitSection(state.fit, true)],
        primary: action("capture", "actionCapture"), secondary: action("dismiss", "actionNotNow", "outline"), footer,
      };
    }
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
    initials: state.kind === "insights" ? initials(state.coach.person?.name) : state.kind === "quickResult" && state.person?.name ? initials(state.person.name) : null,
    person: state.kind === "insights" ? personOf(state.coach) : state.kind === "quickResult" && state.person?.name ? quickPerson(state) : null,
    quota: (state.kind === "insights" || (state.kind === "quickResult" && state.why === "noOffer")) && state.capturesLeft != null ? plural(state.capturesLeft, "capturesLeftOne", "capturesLeft") : null,
  };
}

/** The plan screen's person card: the headline under the name, and the fit (when the app could tell) as a tag. */
function personOf(coach: CoachView): NonNullable<View["person"]> {
  const fit = coach.fit && coach.fit.level !== "unclear" ? { label: t(FIT_WORDS[coach.fit.level]), tone: FIT_TONES[coach.fit.level] } : null;
  return { headline: coach.person?.headline?.trim() || null, fit };
}
