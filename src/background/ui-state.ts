// Builds the UiState the popup and the overlay draw, from permissions, the connection, the tab
// in front of the user and the capture state.
import { EXTENSION_VERSION, LINKEDIN_ORIGIN } from "../config";
import { ext } from "../ext";
import { profileFromUrl } from "../profile-key";
import { ACTIVITY_SECTIONS, type Caps, type SectionName, type SessionResponse } from "../protocol";
import type { UiState } from "../ui/state";
import { ApiError, SignedOutError, type Api } from "./api";
import * as auth from "./auth";
import { INSIGHTS_KEY, type Insights, type InsightsEntry } from "./insights";
import type { Panel } from "./panel-tab";
import type { QuickCheck } from "./quick-check";
import { hasHostPermissions } from "./permissions";
import type { CaptureController, CaptureState, Notice } from "./session";
import { storeUrlFrom } from "./store-url";

const INFO_KEY = "session.info";
const CONSENT_KEY = "consent.v1";
const INFO_TTL_MS = 60_000;

type Info = { at: number; data: SessionResponse };
export type Blocker = { kind: "outdated"; storeUrl: string | null } | { kind: "notAvailable" };

export type UiContext = {
  api: Api;
  controller: CaptureController;
  connecting: () => boolean;
  now: () => number;
  /** Insights v1 (docs/FEATURES-v0.2.md). Without them the popup is as in 0.1. */
  insights?: Insights;
  quick?: QuickCheck;
  panel?: () => Promise<Panel | null>;
};

export async function forgetSessionInfo(): Promise<void> {
  // The plans kept for the popup belong to the workspace too (a plan is shown before it is asked for again).
  await ext.storage.session.remove([INFO_KEY, INSIGHTS_KEY]);
}

export async function consentGiven(): Promise<boolean> {
  return (await ext.storage.local.get(CONSENT_KEY))[CONSENT_KEY] === true;
}
export async function giveConsent(): Promise<void> {
  await ext.storage.local.set({ [CONSENT_KEY]: true });
}

/** Who is connected and to which workspace. Cached for a minute in memory-only storage. */
export async function sessionInfo(ctx: UiContext, fresh = false): Promise<SessionResponse | Blocker | null> {
  const cached = (await ext.storage.session.get(INFO_KEY))[INFO_KEY] as Info | undefined;
  if (!fresh && cached) {
    const age = ctx.now() - cached.at;
    if (age < INFO_TTL_MS) return cached.data;
    // Older, but not by much: shown at once (the popup opens without waiting) and asked for again;
    // the popup's next look (every 1.5 s) gets the new answer.
    if (age < INFO_STALE_MS) {
      infoRefresh ??= askSession(ctx, cached).catch(() => undefined).finally(() => { infoRefresh = null; });
      return cached.data;
    }
  }
  return askSession(ctx, cached);
}

/**
 * The session info kept older than INFO_TTL_MS but younger than this is shown while it is asked for
 * again (2026-12-19: 12 hours, from 10 minutes, so a popup opened after a pause never waits for the
 * app; storage.session is emptied when the browser closes). Signed out, outdated or not available
 * replace it as soon as the app says so (askSession).
 */
const INFO_STALE_MS = 12 * 60 * 60_000;
let infoRefresh: Promise<unknown> | null = null;

async function askSession(ctx: UiContext, cached: Info | undefined): Promise<SessionResponse | Blocker | null> {
  try {
    const data = await ctx.api.session();
    await ext.storage.session.set({ [INFO_KEY]: { at: ctx.now(), data } satisfies Info });
    return data;
  } catch (error) {
    // Signed out, too old or not available: nothing kept may be shown in its place any more.
    const blocked = error instanceof SignedOutError || (error instanceof ApiError && (error.status === 426 || error.code === "LINKEDIN_NOT_AVAILABLE" || error.code === "LINKEDIN_DISABLED"));
    if (blocked) await ext.storage.session.remove(INFO_KEY);
    if (error instanceof SignedOutError) return null;
    if (error instanceof ApiError && error.status === 426) {
      return { kind: "outdated", storeUrl: storeUrlFrom(error.body?.storeUrl) };
    }
    if (error instanceof ApiError && (error.code === "LINKEDIN_NOT_AVAILABLE" || error.code === "LINKEDIN_DISABLED")) return { kind: "notAvailable" };
    // Offline or a server fault: show what is known rather than blocking the popup.
    return cached?.data ?? { protocol: 1, user: { name: "", email: "" }, workspace: { id: "", name: "" }, caps: { posts: 50, comments: 50, reactions: 50 }, limits: { capturesLeftToday: -1 }, serverTime: new Date(ctx.now()).toISOString() };
  }
}

function secondsFor(section: SectionName, caps: Caps): number {
  if (!ACTIVITY_SECTIONS.includes(section)) return 10;
  return Math.min(90, 10 + caps[section as keyof Caps] * 0.8);
}

/** "About N minutes left": from the sections left and the caps. It never counts up. */
export function minutesLeft(state: Extract<CaptureState, { phase: "running" }>, previous: number | null): number {
  const left = state.expected.filter((section) => !state.finished.includes(section));
  const seconds = left.reduce((sum, section) => sum + secondsFor(section, state.caps), 0);
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return previous === null ? minutes : Math.min(previous, minutes);
}

function noticeState(notice: Notice, workspace: string, now: number): UiState {
  switch (notice.kind) {
    case "recent": return { kind: "recent", finalizedAt: notice.finalizedAt, now: new Date(now).toISOString(), workspace };
    case "outdated": return { kind: "outdated" };
    case "notAvailable": return { kind: "notAvailable" };
    case "limit": return { kind: "limit", resetAt: notice.resetAt, workspace };
    case "suppressed": return { kind: "suppressed", workspace };
    case "failed": return { kind: "failed", workspace };
    case "takenOver": return { kind: "takenOver", workspace };
    case "expired": return { kind: "expired", workspace };
    case "notAnswering": return { kind: "notAnswering", retryAt: notice.retryAt, sending: false, workspace };
  }
}

/** The screen for a capture that is running, sending or finished; null when there is none. */
export function captureUi(state: CaptureState, extras: { minutesLeft: number | null }, workspace: string, now: number): UiState | null {
  switch (state.phase) {
    case "idle":
      return state.notice ? noticeState(state.notice, workspace, now) : null;
    case "starting":
      return { kind: "sending", slow: false, workspace };
    case "running": {
      const cap = ACTIVITY_SECTIONS.includes(state.section) ? state.caps[state.section as keyof Caps] : 0;
      return {
        kind: "capturing", section: state.section, count: state.count, cap, loading: state.loading, workspace,
        steps: state.expected.map((section) => ({ section, status: state.finished.includes(section) ? "done" : section === state.section ? "current" : "waiting" })),
        minutesLeft: minutesLeft(state, extras.minutesLeft),
      };
    }
    case "stopped":
      return { kind: "sending", slow: false, workspace };
    case "finalizing":
      if (state.blocked === "auth") return { kind: "connectionEnded" };
      if (state.blocked === "offline") return { kind: "offline", workspace };
      if (state.blocked === "server") {
        const retryAt = state.rateLimited && typeof state.retryAt === "number" ? new Date(state.retryAt).toISOString() : null;
        return { kind: "notAnswering", retryAt, sending: true, workspace };
      }
      return { kind: "sending", slow: state.slow, workspace };
    case "done": {
      const r = state.result;
      if (r.stop === "logged_out") return { kind: "linkedinSignIn", workspace };
      // The tab left the profile pages without showing where: not a sign-in page, so neutral words.
      if (r.stop === "left_linkedin") return { kind: "linkedinSignIn", workspace, left: true };
      if (r.stop === "checkpoint") return { kind: "verification", workspace };
      if (r.stop === "reduced_profile" || r.stop === "not_found" || r.stop === "unknown_page") return { kind: "unavailable", workspace };
      if (r.stop === "wrong_profile") return { kind: "addressChanged", address: r.address ?? "", workspace };
      if (r.completeness === "insufficient") return { kind: "failed", workspace };
      if (r.completeness === "complete") return { kind: "doneComplete", counts: r.captured, workspace };
      return { kind: "donePartial", sections: r.sections, notExpanded: r.notExpanded, workspace };
    }
  }
}

/**
 * The tab a Capture or Capture again starts in: the one the popup (or the overlay) is on, else the
 * capture's own tab, else the tab of a "recent" notice.
 */
export function captureTarget(state: CaptureState, tabId: number | null): number | null {
  return tabId ?? ("tabId" in state ? state.tabId : state.phase === "idle" && state.notice?.kind === "recent" ? state.notice.tabId : null);
}

/**
 * A Capture action: starts a capture in the target tab. Consent is checked here too, not only on the
 * screen (defence in depth): an action that skips the one-time notice starts nothing.
 */
export async function startCapture(controller: Pick<CaptureController, "current" | "start">, tabId: number | null, recapture: boolean, urlOf: (tabId: number) => Promise<string | null>): Promise<boolean> {
  if (!(await consentGiven())) return false;
  const target = captureTarget(await controller.current(), tabId);
  const url = target === null ? null : await urlOf(target);
  if (target === null || !url) return false;
  await controller.start({ tabId: target, url, recapture });
  return true;
}

/** Whether a capture action on this screen could start: the target tab is a LinkedIn profile. */
export async function targetIsProfile(state: CaptureState, tabId: number | null, knownUrl: string | null): Promise<boolean> {
  const target = captureTarget(state, tabId);
  if (target === null) return false;
  let url = knownUrl;
  if (target !== tabId) {
    try {
      url = (await ext.tabs.get(target)).url ?? null;
    } catch {
      url = null;
    }
  }
  return profileFromUrl(url, LINKEDIN_ORIGIN) !== null;
}

/** opening: the popup's first look since it opened (its plan is asked for again at once). */
export type PopupQuery = { tabId: number | null; tabUrl: string | null; settings: boolean; opening?: boolean };

export async function popupUi(ctx: UiContext, query: PopupQuery): Promise<UiState> {
  if (!(await hasHostPermissions())) return { kind: "permission" };
  const state = await ctx.controller.current();
  const extras = await ctx.controller.extras();
  const connected = await auth.isConnected();

  if (!connected) {
    // A capture waiting for a reconnect says so; otherwise there is only Connect.
    if (state.phase === "finalizing" && state.blocked === "auth") return { kind: "connectionEnded" };
    if (ctx.connecting()) return { kind: "connecting" };
    return { kind: "signedOut" };
  }

  // The plan of the profile on screen is asked for beside the session info: the popup waits for one
  // round trip, not two (only once the one-time notice was accepted, as before).
  // Not while a capture (or its notice) has the screen: then no plan is shown, so none is asked for.
  const onScreen = query.settings ? null : profileFromUrl(query.tabUrl, LINKEDIN_ORIGIN);
  const free = state.phase === "idle" && !state.notice;
  // On opening, a kept plan is shown at once and asked for again (a step may have been ticked in Scouty a
  // moment ago); the popup is redrawn when the answer differs. It never waits for the app (2026-12-19:
  // it waited up to 1.5 s, which the owner saw as a slow popup). A step ticked in Scouty is usually
  // known before the popup opens: the app says so (src/app-bridge) and the tab's return asks again.
  const ask = query.opening ? { recheck: true } : {};
  const early = onScreen && free && ctx.insights && (await consentGiven()) ? ctx.insights.get(onScreen.key, onScreen.url, ask).catch(() => null) : undefined;
  const info = await sessionInfo(ctx);
  if (info === null) return ctx.connecting() ? { kind: "connecting" } : { kind: "signedOut" };
  if ("kind" in info) return info.kind === "outdated" ? { kind: "outdated" } : { kind: "notAvailable" };
  const workspace = info.workspace.name ?? "";

  if (query.settings) return { kind: "settings", name: info.user.name ?? "", email: info.user.email, workspace, version: EXTENSION_VERSION };

  const active = state.phase !== "idle" && state.phase !== "done";
  if (active && "tabId" in state && query.tabId !== null && query.tabId !== state.tabId) return { kind: "busy", workspace };
  const capture = captureUi(state, { minutesLeft: extras.minutesLeft }, workspace, ctx.now());
  if (capture?.kind === "capturing") await ctx.controller.noteMinutesLeft(capture.minutesLeft);
  // Off a profile, the screen's Capture action is disabled with what to do instead (no dead button).
  if (capture) return { ...capture, onProfile: await targetIsProfile(state, query.tabId, query.tabUrl) };

  const profile = profileFromUrl(query.tabUrl, LINKEDIN_ORIGIN);
  if (!profile) return { kind: "notOnProfile", workspace };
  const left = info.limits.capturesLeftToday;
  const capturesLeft = left >= 0 ? left : null;
  // Feature 2: a quick check of this profile, under way or answered.
  const quick = ctx.quick ? await ctx.quick.forTab(query.tabId, profile.key) : null;
  if (quick && (quick.phase === "reading" || quick.phase === "checking")) return { kind: "quickChecking", workspace };
  const consented = await consentGiven();
  // Features 1, 2, 3: a profile the app already knows shows its plan, fit and timing, next to Capture again.
  const known = consented ? await insightsUi(ctx, query.tabId, profile.key, profile.url, workspace, undefined, early) : null;
  // The popup's plan screen also says how many captures are left today (the panel does not).
  const withCount = (screen: UiState): UiState => (screen.kind === "insights" && capturesLeft !== null ? { ...screen, capturesLeft } : screen);
  if (quick?.phase === "done") {
    // A plan written since the quick check (captured from another tab, or in Scouty) wins over its first
    // look, which then goes (2026-12-20: the first look stayed until "Not now").
    if (known?.kind === "insights" && known.coach.plan) {
      await ctx.quick?.clear();
      return withCount(known);
    }
    return { kind: "quickResult", workspace, fit: quick.fit, capturesLeft, ...(quick.why ? { why: quick.why } : {}), ...(quick.person ? { person: quick.person } : {}) };
  }
  if (!consented) return { kind: "consent", slug: profile.key, workspace };
  if (known) return withCount(known);
  const failed = quick?.phase === "failed" ? quick : null;
  const why = failed?.reason === "tooMany" || failed?.reason === "offline" ? failed.reason : true;
  const retry = failed?.retryAfterSeconds ? Math.max(1, Math.ceil(failed.retryAfterSeconds / 60)) : null;
  const unavailable = ctx.quick ? !(await ctx.quick.available()) : false;
  return {
    kind: "ready", slug: profile.key, workspace, capturesLeft,
    ...(failed && failed.reason !== "notReady" ? { quickFailed: why, ...(retry && why === "tooMany" ? { quickRetryMinutes: retry } : {}) } : {}),
    ...(unavailable ? { quickUnavailable: true } : {}),
  };
}

/** The coach screen for a profile, or null when the app does not know it (or cannot be asked and nothing is kept). */
export async function insightsUi(ctx: UiContext, tabId: number | null, profileKey: string, linkedinUrl: string, workspace: string, panel?: boolean, asked?: Promise<InsightsEntry | null>): Promise<UiState | null> {
  if (!ctx.insights) return null;
  const entry = await (asked ?? ctx.insights.get(profileKey, linkedinUrl));
  if (!entry?.coach) return null;
  const shown = panel ?? (await (async () => {
    const p = ctx.panel ? await ctx.panel() : null;
    return p !== null && p.tabId === tabId && p.profileKey === profileKey;
  })());
  // Scouty said this plan changed and its new answer is not in yet: the plan says it is being updated.
  const updating = ctx.insights.updating(profileKey);
  return { kind: "insights", workspace, coach: entry.coach, panel: shown, ...(entry.startFailed ? { startFailed: true } : {}), ...(updating ? { updating: true } : {}) };
}
