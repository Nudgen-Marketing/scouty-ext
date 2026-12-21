// Background entry: listeners only, all registered at top level so a restarted service worker
// (Chromium) or event page (Firefox) is woken by the next event and picks up where it was.
import { API_ORIGIN, LINKEDIN_ORIGIN, PRIVACY_URL } from "../config";
import { singleFlight } from "./single-flight";
import { ext } from "../ext";
import type { Message, UiAction } from "../messages";
import { profileFromUrl } from "../profile-key";
import type { UiState } from "../ui/state";
import { createApi } from "./api";
import { appUrl, openAppPage, planAppUrl, recentAppUrl, WEBSITE_SETUP_URL } from "./app-tab";
import { feedbackDrafts, feedbackPagePath, sendFeedback } from "./feedback";
import * as auth from "./auth";
import { captureProfile, captureTab, isCaptureResult, leftCapturedProfile, setCaptureProfile, setCaptureTab } from "./capture-tab";
import { recordCapture } from "./dev-log";
import { createGate } from "./gate";
import * as outbox from "./outbox";
import { CaptureController, type CaptureState } from "./session";
import { storeUrlFrom } from "./store-url";
import { deferUpdates } from "./update";
import { clearWake, onWake, wakeAt } from "./wake";
import { consentGiven, captureUi, forgetSessionInfo, giveConsent, insightsUi, popupUi, sessionInfo, startCapture, targetIsProfile, type UiContext } from "./ui-state";
import { createInsights } from "./insights";
import { panelTab, setPanelTab } from "./panel-tab";
import { createQuickCheck } from "./quick-check";

const api = createApi(auth.tokenSource);
let connecting = false;
/** Applies a waiting extension update once no capture is in progress (src/background/update.ts). */
let updateIfIdle: ((state: CaptureState) => Promise<void>) | null = null;

const controller = new CaptureController({
  api,
  tabs: {
    async get(tabId) {
      try {
        const tab = await ext.tabs.get(tabId);
        return { url: tab.url, status: tab.status };
      } catch {
        return null;
      }
    },
    async update(tabId, url) {
      await ext.tabs.update(tabId, { url });
    },
  },
  async inject(tabId, file) {
    try {
      await ext.scripting.executeScript({ target: { tabId }, files: [file] });
      return true;
    } catch {
      return false;
    }
  },
  async readerAlive(tabId) {
    // Runs in the reader's own isolated world: its busy flag is there only while a reader works in
    // the tab's current document (a reload drops it).
    try {
      const [first] = await ext.scripting.executeScript({
        target: { tabId },
        func: () => (globalThis as unknown as { __scoutyReaderBusy?: boolean }).__scoutyReaderBusy === true,
      });
      return first?.result === true;
    } catch {
      return false;
    }
  },
  store: {
    get: async (key) => (await ext.storage.session.get(key))[key],
    set: (key, value) => ext.storage.session.set({ [key]: value }),
    remove: (key) => ext.storage.session.remove(key),
  },
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  wake: { at: wakeAt, clear: clearWake },
  now: Date.now,
  uuid: () => crypto.randomUUID(),
  changed: (state) => {
    if (state.phase === "starting") void setCaptureProfile(state.profileKey);
    void broadcast(state);
  },
});

const sessionStore = {
  get: async (key: string) => (await ext.storage.session.get(key))[key],
  set: (key: string, value: unknown) => ext.storage.session.set({ [key]: value }),
  remove: (key: string) => ext.storage.session.remove(key),
};

// Extension coach v1 (docs/FEATURES-v0.2.md).
// A newer answer found in the background redraws the popup and the panel.
const insights = createInsights({ api, store: sessionStore, now: Date.now, changed: () => void redrawPanel() });
const quick = createQuickCheck({
  api, store: sessionStore, now: Date.now,
  async inject(tabId) {
    try {
      await ext.scripting.executeScript({ target: { tabId }, files: ["reader.js"] });
      return true;
    } catch {
      return false;
    }
  },
  changed: () => void ext.runtime.sendMessage({ type: "ui:changed" } satisfies Message).catch(() => undefined),
});

/**
 * Whether the panel is really on the page: a reload, or the site itself, can wipe it while it is
 * still recorded as open. The popup then offers "Show next to the profile" again.
 */
async function panelOnPage(tabId: number): Promise<boolean> {
  try {
    const [first] = await ext.scripting.executeScript({ target: { tabId }, func: () => document.querySelector("scouty-capture-overlay") !== null });
    return first?.result === true;
  } catch {
    return false;
  }
}
const ui: UiContext = {
  api, controller, connecting: () => connecting, now: Date.now, insights, quick,
  panel: async () => {
    const panel = await panelTab();
    return panel && (await panelOnPage(panel.tabId)) ? panel : null;
  },
};

async function workspaceName(): Promise<string> {
  const info = await sessionInfo(ui);
  return info && "workspace" in info ? (info.workspace.name ?? "") : "";
}

/** The overlay's screen in its tab; a capture action there starts in that tab, so it needs a profile too. */
async function overlayState(state: CaptureState, tabId: number): Promise<UiState | null> {
  const extras = await controller.extras();
  // A capture's screens come first in its own tab (and an idle notice in the tab it was shown in).
  const own = ("tabId" in state && state.tabId === tabId) || (!("tabId" in state) && (await captureTab()) === tabId);
  const view = own ? captureUi(state, { minutesLeft: extras.minutesLeft }, await workspaceName(), Date.now()) : null;
  if (view?.kind === "capturing") await controller.noteMinutesLeft(view.minutesLeft);
  if (view) return { ...view, onProfile: await targetIsProfile(state, tabId, await tabUrl(tabId)) };
  return panelState(tabId);
}

/** Feature 1: the plan panel in its tab, while that tab still shows the profile it was opened for. */
async function panelState(tabId: number): Promise<UiState | null> {
  const panel = await panelTab();
  if (!panel || panel.tabId !== tabId) return null;
  const profile = profileFromUrl(await tabUrl(tabId), LINKEDIN_ORIGIN);
  if (!profile || profile.key !== panel.profileKey) return null;
  return insightsUi(ui, tabId, profile.key, profile.url, await workspaceName(), true);
}

/**
 * A finished capture's result ("Done", "Partly done", "Couldn't capture", or "Captured today" after it)
 * in this tab, while the tab shows another profile or none: it is closed, as if the user had pressed
 * Close, so the popup and the page show the new profile's own state and the card at the bottom left
 * goes (owner feedback 2026-12-18). A screen that tells why the tab is elsewhere (moved, sign in, check
 * it's you, can't read) stays until answered.
 * Asked from another tab (the popup opened there): the result goes too when that tab shows another
 * profile, or when the result's own tab was closed (2026-12-19: a capture finished in a tab since
 * closed showed "Done" over every other profile, and the quick check could not be reached).
 */
async function dropFinishedCapture(tabId: number, url: string | null): Promise<void> {
  const state = await controller.current();
  const page = profileFromUrl(url, LINKEDIN_ORIGIN)?.key ?? null;
  let resultTab: number | null;
  let screen: Parameters<typeof leftCapturedProfile>[0];
  if (state.phase === "done") {
    if (!isCaptureResult(state.result.stop)) return;
    resultTab = state.tabId;
    screen = { done: true, captured: await captureProfile() };
  } else if (state.phase === "idle" && state.notice?.kind === "recent") {
    resultTab = state.notice.tabId ?? null;
    screen = { recentUrl: state.notice.url };
  } else {
    return;
  }
  if (resultTab === tabId) {
    if (!leftCapturedProfile(screen, page)) return;
  } else {
    const anotherProfile = page !== null && leftCapturedProfile(screen, page);
    if (!anotherProfile && (resultTab === null || (await tabOpen(resultTab)))) return;
  }
  await controller.dismiss();
}

const tabOpen = (tabId: number): Promise<boolean> => ext.tabs.get(tabId).then(() => true, () => false);

/**
 * A tab is in view again. A LinkedIn profile whose plan is kept: the plan is asked for again at once
 * (a step may have been ticked in Scouty meanwhile), so the panel and the popup are current by the time
 * the user looks; a change redraws the panel. A Scouty page: its listener is put in (app-bridge.ts).
 */
async function lookAgain(tabId: number): Promise<void> {
  const url = await tabUrl(tabId);
  void listenOnScoutyPage(tabId, url);
  const profile = profileFromUrl(url, LINKEDIN_ORIGIN);
  if (!profile || !(await insights.peek(profile.key))?.coach) return;
  await insights.get(profile.key, profile.url, { recheck: true }).catch(() => null);
}

/**
 * Puts the listener for the app's "plan changed" notice (src/app-bridge) into a Scouty page: only the
 * Scouty app's own origin, top frame. A second injection into the same page does nothing.
 */
async function listenOnScoutyPage(tabId: number, url: string | null | undefined): Promise<void> {
  try {
    if (!url || new URL(url).origin !== API_ORIGIN) return;
    await ext.scripting.executeScript({ target: { tabId }, files: ["app-bridge.js"] });
  } catch {
    // A page that is not ready, or closed: the next load or the next look puts it in.
  }
}

/** Scouty said a profile's plan changed: a kept plan is asked for again now (src/background/insights.ts). */
async function planChangedInScouty(profileKey: string): Promise<void> {
  const profile = profileFromUrl(`${LINKEDIN_ORIGIN}/in/${encodeURIComponent(profileKey)}/`, LINKEDIN_ORIGIN);
  if (profile) await insights.changedInScouty(profile.key, profile.url);
}

/** Redraws the panel (once the plan is asked for or written) and tells the popup. */
async function redrawPanel(): Promise<void> {
  ext.runtime.sendMessage({ type: "ui:changed" } satisfies Message).catch(() => undefined);
  const panel = await panelTab();
  if (!panel) return;
  const state = await controller.current();
  const view = await overlayState(state, panel.tabId);
  const message: Message = view ? { type: "overlay:state", state: view } : { type: "overlay:remove" };
  ext.tabs.sendMessage(panel.tabId, message).catch(() => undefined);
}

/** Shows the plan next to the profile in the tab: the panel is injected there (or redrawn if it is). */
async function openPanel(tabId: number | null): Promise<void> {
  if (tabId === null) return;
  const profile = profileFromUrl(await tabUrl(tabId), LINKEDIN_ORIGIN);
  if (!profile) return;
  const previous = await panelTab();
  await setPanelTab({ tabId, profileKey: profile.key });
  if (previous && previous.tabId !== tabId) ext.tabs.sendMessage(previous.tabId, { type: "overlay:remove" } satisfies Message).catch(() => undefined);
  try {
    await ext.scripting.executeScript({ target: { tabId }, files: ["overlay.js"] });
  } catch {
    // Not permitted on this page: the popup still shows the results.
  }
  await redrawPanel();
}

async function closePanel(): Promise<void> {
  const panel = await panelTab();
  await setPanelTab(null);
  if (panel) {
    const state = await controller.current();
    const view = "tabId" in state && state.tabId === panel.tabId ? await overlayState(state, panel.tabId) : null;
    ext.tabs.sendMessage(panel.tabId, (view ? { type: "overlay:state", state: view } : { type: "overlay:remove" }) satisfies Message).catch(() => undefined);
  }
  ext.runtime.sendMessage({ type: "ui:changed" } satisfies Message).catch(() => undefined);
}

/** Tells the popup (if open) and the overlay in the capture tab to redraw. */
async function broadcast(state: CaptureState): Promise<void> {
  void updateIfIdle?.(state);
  ext.runtime.sendMessage({ type: "ui:changed" } satisfies Message).catch(() => undefined);
  // The capture tab is kept in storage.session: an idle notice has no tab id, and a restarted
  // background must still redraw that tab's overlay (src/background/capture-tab.ts).
  let tab: number | null;
  if ("tabId" in state) {
    tab = state.tabId;
    await setCaptureTab(tab);
  } else if (state.notice?.kind === "recent") {
    // The notice lives in the popup. Its tab may still hold an overlay (a capture made there, or the
    // "Sending to Scouty…" drawn while Scouty was asked): it is redrawn below, to the plan panel or
    // removed, so it never stays on "Sending".
    tab = state.notice.tabId;
    await setCaptureTab(null);
  } else {
    tab = await captureTab();
  }
  if (tab === null) return;
  // Development builds keep what the reader pressed for validation, outside every screen.
  if (__SCOUTY_DEV__ && state.phase === "done") {
    const url = await tabUrl(state.tabId);
    void recordCapture(state.result.appUrl, profileFromUrl(url, LINKEDIN_ORIGIN)?.key ?? "", (await controller.extras()).clickLog);
  }
  const view = await overlayState(state, tab);
  const message: Message = view ? { type: "overlay:state", state: view } : { type: "overlay:remove" };
  ext.tabs.sendMessage(tab, message).catch(() => undefined);
}

/**
 * Only pages of the Scouty app are ever opened (appUrl in app-tab.ts), plus the add-on store page the
 * server names (store-url.ts) and the extension's own feedback form (feedback.ts).
 */
function open(url: string): void {
  void ext.tabs.create({ url });
}

/** An app page: back in the Scouty tab the user came from when there is one (src/background/app-tab.ts). */
function openApp(url: string, linkedinTabId: number | null): void {
  void openAppPage(url, linkedinTabId);
}

async function tabUrl(tabId: number | null): Promise<string | null> {
  if (tabId === null) return null;
  try {
    return (await ext.tabs.get(tabId)).url ?? null;
  } catch {
    return null;
  }
}

async function connect(options: { create?: boolean } = {}): Promise<void> {
  if (connecting) return;
  connecting = true;
  void broadcast(await controller.current());
  try {
    await auth.connect(options);
    await forgetSessionInfo();
    const state = await controller.current();
    if (state.phase === "finalizing" && state.blocked === "auth") void controller.resume();
  } catch {
    // Cancelled, closed or refused: the popup shows Connect again.
  } finally {
    connecting = false;
    void broadcast(await controller.current());
  }
}

/**
 * One disconnect at a time: a sign-out can wait up to about 50 s (a refresh in flight, then the
 * revoke, each bounded by the request timeout), and a second press meanwhile joins it.
 */
const disconnect = singleFlight(async () => {
  await auth.signOut();
  await forgetSessionInfo();
  await controller.reset();
});

async function capture(tabId: number | null, recapture: boolean): Promise<void> {
  await startCapture(controller, tabId, recapture, tabUrl);
}

async function act(action: UiAction, tabId: number | null): Promise<void> {
  const state = await controller.current();
  switch (action) {
    case "showResults": {
      // The profile just captured (or the one a "recent" notice is about), in its tab.
      const target = "tabId" in state ? state.tabId : state.phase === "idle" && state.notice?.kind === "recent" ? state.notice.tabId : tabId;
      // The app writes the plan now (it starts an analysis only when none is current).
      const profile = profileFromUrl(await tabUrl(target), LINKEDIN_ORIGIN);
      if (profile) await insights.start(profile.key, profile.url);
      if (state.phase === "done" || state.phase === "idle") await controller.dismiss();
      return openPanel(target);
    }
    case "showPanel": return openPanel(tabId);
    case "hidePanel": return closePanel();
    case "quickCheck": {
      if (!(await consentGiven())) return;
      if (state.phase !== "idle" && state.phase !== "done") return;
      const url = await tabUrl(tabId);
      if (tabId === null || !url) return;
      await quick.start(tabId, url);
      return;
    }
    case "startPlan": {
      // "Write the plan" or "Try again": the profile of the panel's tab, or the popup's.
      const panel = await panelTab();
      const profile = profileFromUrl(await tabUrl(tabId ?? panel?.tabId ?? null), LINKEDIN_ORIGIN);
      if (!profile) return;
      await insights.start(profile.key, profile.url);
      return redrawPanel();
    }
    case "connect": void connect(); return;
    case "signUp": void connect({ create: true }); return;
    case "cancelConnect":
      auth.cancelConnect();
      connecting = false;
      void broadcast(state);
      return;
    case "acceptConsent": await giveConsent(); return capture(tabId, false);
    case "capture": await quick.clear(); return capture(tabId, false);
    case "captureAgain": await quick.clear(); return capture(tabId, true);
    case "stop": return controller.userStop();
    case "dismiss": await quick.clear(); return controller.dismiss();
    case "retryNow": return controller.resume();
    case "openAnalysis": {
      const linkedinTab = "tabId" in state ? state.tabId : tabId;
      if (state.phase === "done") return openApp(appUrl(state.result.appUrl), linkedinTab);
      if (state.phase === "idle" && state.notice?.kind === "recent") return openApp(recentAppUrl(state.notice), linkedinTab);
      // The plan of the profile in the tab (popup or panel): that profile's page in the app.
      const linkedinUrl = await tabUrl(linkedinTab);
      const profile = profileFromUrl(linkedinUrl, LINKEDIN_ORIGIN);
      const kept = profile ? await insights.peek(profile.key) : null;
      return openApp(planAppUrl(kept?.coach?.appUrl, linkedinUrl), linkedinTab);
    }
    case "openScouty": return openApp(appUrl(null), "tabId" in state ? state.tabId : tabId);
    case "addWebsite": return openApp(WEBSITE_SETUP_URL(), tabId);
    case "whatItReads": return open(PRIVACY_URL);
    // From the panel (the popup opens its own form): the form in a tab of its own.
    case "sendFeedback": return open(ext.runtime.getURL(feedbackPagePath("feedback")));
    case "reportProblem": return open(ext.runtime.getURL(feedbackPagePath("problem")));
    case "openStore": {
      const info = await sessionInfo(ui, true);
      const fromNotice = state.phase === "idle" && state.notice?.kind === "outdated" ? storeUrlFrom(state.notice.storeUrl) : null;
      const fromInfo = info && "kind" in info && info.kind === "outdated" ? storeUrlFrom(info.storeUrl) : null;
      return open(fromNotice ?? fromInfo ?? appUrl(null));
    }
    case "showCapture":
      if ("tabId" in state) await ext.tabs.update(state.tabId, { active: true }).catch(() => undefined);
      return;
    case "disconnect": return disconnect();
    case "switchWorkspace": await disconnect(); void connect(); return;
    default: return;
  }
}

/** The reader's messages go to the quick check while it reads (feature 2), else to the capture. */
const readers = {
  current: () => controller.current(),
  retryIfDue: (options?: { online?: boolean }) => controller.retryIfDue(options),
  readerHello: async (tabId: number | null) => ((await quick.owns(tabId)) ? quick.readerHello(tabId) : controller.readerHello(tabId)),
  readerProgress: async (tabId: number | null, section: Parameters<CaptureController["readerProgress"]>[1], count: number) =>
    ((await quick.owns(tabId)) ? quick.readerProgress(tabId) : controller.readerProgress(tabId, section, count)),
  readerResult: async (tabId: number | null, section: Parameters<CaptureController["readerResult"]>[1], seq: number, result: Parameters<CaptureController["readerResult"]>[3]) =>
    ((await quick.owns(tabId)) ? quick.readerResult(tabId, result) : controller.readerResult(tabId, section, seq, result)),
};

const handle = createGate({
  controller: readers,
  captureTab,
  panelTab: async () => (await panelTab())?.tabId ?? null,
  overlayState,
  popupState: async (tabId, settings, opening) => {
    const url = await tabUrl(tabId);
    if (tabId !== null) await dropFinishedCapture(tabId, url);
    return popupUi(ui, { tabId, tabUrl: url, settings, opening });
  },
  act,
  sendFeedback: (input) => sendFeedback(api, input),
  feedbackDraft: feedbackDrafts(sessionStore),
  appPlanChanged: planChangedInScouty,
});

function listen(): void {
  auth.onConnectionEnded(async () => {
    await forgetSessionInfo();
    await controller.connectionEnded();
    void broadcast(await controller.current());
  });

  ext.runtime.onMessage.addListener((message: Message, sender, sendResponse) => {
    handle(message, sender).then(sendResponse, () => sendResponse(null));
    return true;
  });
  // Back on the panel's tab (from Scouty, in this window or another): its plan is asked for again at
  // once, and the panel redrawn if a step was ticked or a text changed meanwhile.
  ext.tabs.onActivated?.addListener(({ tabId }) => void lookAgain(tabId));
  ext.windows?.onFocusChanged?.addListener((windowId) => {
    if (windowId === ext.windows.WINDOW_ID_NONE) return;
    void ext.tabs.query({ active: true, windowId }).then(([tab]) => (tab?.id !== undefined ? lookAgain(tab.id) : undefined), () => undefined);
  });
  ext.tabs.onRemoved.addListener((tabId) => {
    void controller.tabRemoved(tabId);
    void panelTab().then((panel) => (panel?.tabId === tabId ? setPanelTab(null) : undefined));
  });
  ext.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (change.status === "complete") {
      void controller.tabLoaded(tabId);
      // A Scouty page loaded: its listener for "plan changed" (src/app-bridge).
      void listenOnScoutyPage(tabId, tab?.url);
      // A reload of the profile the panel is open for (F5) wipes the page: the panel is drawn again,
      // unless a capture is running in that tab (its own screens come first). LinkedIn keeps building
      // its page after "complete", so it is checked again a little later and redrawn if it is gone.
      const restore = async (): Promise<void> => {
        const panel = await panelTab();
        if (panel?.tabId !== tabId) return;
        const state = await controller.current();
        if ("tabId" in state && state.tabId === tabId && state.phase !== "done") return;
        if (profileFromUrl(await tabUrl(tabId), LINKEDIN_ORIGIN)?.key !== panel.profileKey) return;
        if (!(await panelOnPage(tabId))) await openPanel(tabId);
      };
      void restore();
      for (const ms of [1_500, 4_000]) setTimeout(() => void restore(), ms);
    }
    // LinkedIn moves between profiles without reloading: a finished capture's screen goes when its
    // profile does, and so does the panel.
    if (change.url !== undefined) void dropFinishedCapture(tabId, change.url);
    if (change.url !== undefined) void panelTab().then(async (panel) => {
      if (panel?.tabId !== tabId || profileFromUrl(change.url, LINKEDIN_ORIGIN)?.key === panel.profileKey) return;
      await setPanelTab(null);
      const state = await controller.current();
      if (!("tabId" in state && state.tabId === tabId)) ext.tabs.sendMessage(tabId, { type: "overlay:remove" } satisfies Message).catch(() => undefined);
    });
  });
  // A browser start never finds a capture from the previous run.
  ext.runtime.onStartup.addListener(() => void outbox.purgeOnStartup().then(() => controller.reset()));
  ext.runtime.onInstalled.addListener(() => {
    void auth.hardenStorage();
    // Scouty pages open before an install or an update get their listener now, not at their next load.
    void ext.tabs.query({ url: `${API_ORIGIN}/*` }).then((tabs) => {
      for (const tab of tabs) if (tab.id !== undefined) void listenOnScoutyPage(tab.id, tab.url);
    }, () => undefined);
  });
  // An update waits while a capture is in progress (a reload would clear it) or sign-in is under way, then reloads.
  updateIfIdle = deferUpdates(() => controller.current(), { connecting: () => connecting });
  // "You're offline" is tried again as soon as the browser says the network is back (while this
  // background context is awake; otherwise when the popup or the overlay next asks, deviation 8).
  self.addEventListener("online", () => void controller.retryIfDue({ online: true }));
  // The retry alarm wakes a stopped background to try sending again (deviation 8), and to delete a
  // capture whose time ran out, also while it waits for sign-in (deviation 28).
  onWake(() => void controller.alarmFired());

  void auth.hardenStorage();
  void outbox.purgeIfExpired(Date.now()).then(() => controller.recover()).then(async () => updateIfIdle?.(await controller.current()));
}

if (__SCOUTY_ENTRY__) listen();
