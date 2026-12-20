// Messages between the extension's own contexts (runtime messaging only; never the page).
import type { FeedbackKind } from "./feedback-protocol";
import type { BrowserName, SectionName, SectionPayload, StopReason } from "./protocol";

export type ClickLogEntry = { tag: string; selector: string; name: string; container: string };

export type ReaderArgs = { section: SectionName; profileKey: string; seq: number; cap: number; browser: BrowserName };

export type ReaderResult =
  /** The page was read. `state` says whether to its end (or cap) or only in part. */
  | { kind: "read"; payload: SectionPayload; state: "complete" | "partial"; reason: StopReason | null; clickLog: ClickLogEntry[] }
  /** The page is in a state that must not be read. Nothing is kept. */
  | { kind: "stopped"; reason: StopReason; address: string | null; clickLog: ClickLogEntry[] }
  /** Nothing readable was found. */
  | { kind: "failed"; clickLog: ClickLogEntry[] };

export type ReaderMessage =
  | { type: "reader:hello" }
  | { type: "reader:progress"; section: SectionName; count: number; step: number }
  | { type: "reader:result"; section: SectionName; seq: number; result: ReaderResult };

export type UiAction =
  | "allow" | "whatItReads" | "connect" | "signUp" | "cancelConnect" | "openScouty" | "acceptConsent" | "cancel"
  | "capture" | "captureAgain" | "openAnalysis" | "stop" | "dismiss" | "retryNow" | "openStore"
  | "showCapture" | "openSettings" | "closeSettings" | "disconnect" | "switchWorkspace"
  // Extension coach v1 (docs/FEATURES-v0.2.md): the plan next to the profile, the quick check.
  // copyText never leaves the renderer that drew the button.
  | "showResults" | "showPanel" | "hidePanel" | "startPlan" | "quickCheck" | "copyText"
  // The quick check could not judge for lack of an offer (2026-12-19): the app's page to add the website.
  | "addWebsite"
  // The header's feedback buttons: the popup opens its own form; from the panel, the form opens in a
  // tab (2026-12-19; before, a mailto: link).
  | "sendFeedback" | "reportProblem";

export type UiMessage =
  | { type: "ui:getState"; tabId: number | null; settings: boolean; opening?: boolean }
  | { type: "ui:action"; action: UiAction; tabId: number | null }
  | { type: "ui:changed" }
  | { type: "overlay:hello" }
  | { type: "overlay:state"; state: unknown }
  | { type: "overlay:remove" }
  /** Development builds only: the popup's developer disclosure asks for the click log. */
  | { type: "dev:info" }
  /** The popup's (or the feedback tab's) form: a message to the Scouty team (src/background/feedback.ts). */
  | { type: "feedback:send"; kind: FeedbackKind; message: string; screen: string | null; requestId: string }
  /**
   * The form's unsent words (2026-12-20), kept by the background in session storage so closing the
   * popup does not lose them: text to keep (empty forgets), or no text to read them back.
   */
  | { type: "feedback:draft"; kind: FeedbackKind; text?: string };

/** From Scouty's own pages (src/app-bridge): the app says a profile's plan changed there. */
export type AppMessage = { type: "app:planChanged"; profileKey: string };

export type Message = ReaderMessage | UiMessage | AppMessage;
