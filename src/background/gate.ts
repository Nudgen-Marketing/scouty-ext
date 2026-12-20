// The background's message gate: who may ask for what. Kept apart from index.ts so it can be tested
// with fakes; index.ts wires it to the real controller and screens.
import { API_ORIGIN } from "../config";
import { ext } from "../ext";
import type { Message, UiAction } from "../messages";
import type { UiState } from "../ui/state";
import { devRequest } from "./dev-log";
import type { CaptureController, CaptureState } from "./session";

/** What the overlay in the LinkedIn tab may ask for. Everything else comes from the popup only. */
export const OVERLAY_ACTIONS: readonly UiAction[] = [
  "stop", "dismiss", "openAnalysis", "retryNow", "captureAgain", "capture", "connect", "openScouty", "openStore",
  // Extension coach v1 (docs/FEATURES-v0.2.md): the plan panel next to the profile.
  "showResults", "hidePanel", "startPlan",
  // The panel's header: feedback by email (src/background/feedback.ts).
  "sendFeedback",
];

export type Sender = { id?: string; url?: string; tab?: { id?: number }; frameId?: number };

export type GateDeps = {
  controller: Pick<CaptureController, "current" | "retryIfDue" | "readerHello" | "readerProgress" | "readerResult">;
  /**
   * The tab the overlay was last sent to, kept in storage.session (src/background/capture-tab.ts) so
   * a restarted background still knows it while an idle notice, which has no tab id, is shown.
   */
  captureTab: () => Promise<number | null>;
  /** The tab that shows the plan panel (extension coach v1), if any. Its overlay may ask too. */
  panelTab?: () => Promise<number | null>;
  overlayState: (state: CaptureState, tabId: number) => Promise<UiState | null>;
  popupState: (tabId: number | null, settings: boolean, opening: boolean) => Promise<unknown>;
  act: (action: UiAction, tabId: number | null) => Promise<void>;
  /** The popup's feedback form (src/background/feedback.ts). */
  sendFeedback?: (input: { kind: "feedback" | "problem"; message: string; screen: string | null; requestId: string }) => Promise<unknown>;
  /** The feedback form's unsent words: kept when text is given (empty forgets), else read back. */
  feedbackDraft?: (kind: "feedback" | "problem", text?: string) => Promise<string | null>;
  /** Scouty's own page said a profile's plan changed (src/app-bridge). */
  appPlanChanged?: (profileKey: string) => Promise<void>;
};

/** True for the top frame of a tab on the Scouty app's origin (where app-bridge.js is injected). */
export function fromScoutyPage(sender: Sender): boolean {
  if (sender.tab?.id === undefined || (sender.frameId !== undefined && sender.frameId !== 0) || typeof sender.url !== "string") return false;
  try {
    return new URL(sender.url).origin === API_ORIGIN;
  } catch {
    return false;
  }
}

/** Answers one runtime message, or null when the sender may not ask for it. */
export function createGate(deps: GateDeps): (message: Message, sender: Sender) => Promise<unknown> {
  const { controller } = deps;
  /** The overlay in this tab shows the capture: its own tab, or the tab its last screen (an idle notice) went to. */
  const owns = async (state: CaptureState, tabId: number): Promise<boolean> =>
    ("tabId" in state && state.tabId === tabId) || (await deps.captureTab()) === tabId || (deps.panelTab ? (await deps.panelTab()) === tabId : false);
  return async function handle(message, sender) {
    if (sender.id !== ext.runtime.id) return null;
    const fromPage = typeof sender.url === "string" && sender.url.startsWith(ext.runtime.getURL(""));
    if (__SCOUTY_DEV__ && fromPage) {
      const dev = devRequest(message);
      if (dev) return dev;
    }
    const senderTab = sender.tab?.id ?? null;
    // A capture waiting on Scouty is tried again whenever the popup or the overlay asks for the state
    // and its wait is over, in case a stopped background context lost the timer.
    if (message.type === "ui:getState" || message.type === "overlay:hello") void controller.retryIfDue();
    switch (message.type) {
      case "reader:hello": return fromPage ? null : controller.readerHello(senderTab);
      case "reader:progress": return fromPage ? null : controller.readerProgress(senderTab, message.section, message.count);
      case "reader:result":
        if (!fromPage) await controller.readerResult(senderTab, message.section, message.seq, message.result);
        return null;
      case "overlay:hello": {
        if (fromPage || senderTab === null) return null;
        const state = await controller.current();
        if (!(await owns(state, senderTab))) return null;
        return deps.overlayState(state, senderTab);
      }
      case "ui:getState":
        if (!fromPage) return null;
        return deps.popupState(message.tabId, message.settings, message.opening === true);
      case "ui:action": {
        if (!fromPage) {
          if (senderTab === null || !OVERLAY_ACTIONS.includes(message.action)) return null;
          if (!(await owns(await controller.current(), senderTab))) return null;
          await deps.act(message.action, senderTab);
          return null;
        }
        await deps.act(message.action, message.tabId);
        return null;
      }
      case "feedback:send":
        if (!fromPage || !deps.sendFeedback) return null;
        return deps.sendFeedback({ kind: message.kind, message: message.message, screen: message.screen, requestId: message.requestId });
      case "feedback:draft":
        if (!fromPage || !deps.feedbackDraft || (message.kind !== "feedback" && message.kind !== "problem")) return null;
        if (message.text !== undefined && (typeof message.text !== "string" || message.text.length > 8_000)) return null;
        return deps.feedbackDraft(message.kind, message.text);
      case "app:planChanged":
        // Only Scouty's own page may say so; it carries a profile key and nothing else.
        if (fromPage || !fromScoutyPage(sender) || !deps.appPlanChanged || typeof message.profileKey !== "string" || message.profileKey.length > 200) return null;
        await deps.appPlanChanged(message.profileKey);
        return null;
      default: return null;
    }
  };
}
