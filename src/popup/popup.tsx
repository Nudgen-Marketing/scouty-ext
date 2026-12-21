// Popup entry: asks the background for the current state, draws it, and sends the user's choices
// back. It reads no storage and makes no network request; the background owns both.
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { requestHostPermissions } from "../background/permissions";
import { ext } from "../ext";
import { FEEDBACK_KINDS, type FeedbackKind, type FeedbackResult } from "../feedback-protocol";
import type { Message, UiAction } from "../messages";
import { copyToClipboard } from "../ui/clipboard";
import { t } from "../ui/i18n";
import type { UiState } from "../ui/state";
import { viewFor } from "../ui/view";
import { Logo, Skeleton, Watermark } from "./components";
import { DevPanel } from "./DevPanel";
import { FeedbackForm, messageDraft } from "./FeedbackForm";
import { COLUMN_ROOM, PopupView } from "./PopupView";
import { targetTabId } from "./target-tab";
import { isToolbarPopup, windowRoom } from "./window-room";

const REFRESH_MS = 1500;

/** Sends the form's message through the background (src/background/feedback.ts). */
function sendFeedback(kind: FeedbackKind, screen: string | null) {
  return async (message: string, requestId: string): Promise<FeedbackResult> => {
    try {
      const result = (await ext.runtime.sendMessage({ type: "feedback:send", kind, message, screen, requestId } satisfies Message)) as FeedbackResult | null;
      return result && typeof result === "object" && "ok" in result ? result : { ok: false, reason: "failed" };
    } catch {
      return { ok: false, reason: "failed" };
    }
  };
}

const copyText = (text: string): Promise<boolean> => copyToClipboard(text);
// The background keeps the form's unsent words (the popup never touches extension storage).
const draft = messageDraft((message) => ext.runtime.sendMessage(message satisfies Message));

/**
 * Esc closes the popup, but not while a character is being composed (Vietnamese, Japanese and other
 * input methods use Esc to cancel it) nor inside a field with words in it (2026-12-20).
 */
/**
 * The popup's Esc (2026-12-21, found on staging): Chrome closes an extension's popup on Esc by itself
 * unless the page cancels the key, so an Esc that must not close it is cancelled, not only ignored.
 */
export function popupEscape(event: Pick<KeyboardEvent, "key" | "isComposing" | "keyCode" | "target" | "preventDefault">, close: () => void): void {
  if (event.key !== "Escape") return;
  if (escapeCloses(event)) close();
  else event.preventDefault();
}

export function escapeCloses(event: Pick<KeyboardEvent, "key" | "isComposing" | "keyCode" | "target">): boolean {
  if (event.key !== "Escape" || event.isComposing || event.keyCode === 229) return false;
  const target = event.target as HTMLInputElement | HTMLTextAreaElement | null;
  const field = target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT");
  return !(field && target.value.length > 0);
}

/** The main screen is a plan (the popup's two-column, 800 px shape). */
const hasPlan = (state: UiState | null): boolean =>
  state?.kind === "insights" && Boolean(state.coach.plan?.steps.length);

/**
 * The form in a tab of its own (popup.html#feedback or #problem): opened from the panel's header, which
 * has no room for it. Closing it closes the tab.
 */
function FeedbackPage({ kind, screen }: { kind: FeedbackKind; screen: string | null }) {
  return (
    <div data-view="feedbackPage" className="relative isolate min-h-screen w-full bg-[var(--surface-ground)] text-foreground">
      <Watermark />
      <header className="flex min-h-14 items-center border-b border-[var(--surface-header-line)] bg-[var(--surface-header)] px-4"><Logo className="h-7" /></header>
      <main className="mx-auto grid w-full max-w-[560px] gap-3 px-4 py-6">
        <FeedbackForm kind={kind} send={sendFeedback(kind, screen)} onClose={() => window.close()} copy={copyText} draft={draft} />
      </main>
    </div>
  );
}

function Popup() {
  // The main screen and the Settings screen are kept apart (2026-12-19): switching between them, or
  // to the feedback form and back, shows the kept screen at once instead of the old one for a moment.
  const [mainState, setMainState] = useState<UiState | null>(null);
  const [settingsState, setSettingsState] = useState<UiState | null>(null);
  const [tabId, setTabId] = useState<number | null | undefined>(undefined);
  const [settings, setSettings] = useState(false);
  // The browser window's width: the popup picks a width that stays inside it (PopupView's room).
  const [room, setRoom] = useState<number | null | undefined>(undefined);
  // The header's Send feedback or Report a problem: the form in place of the screen until closed.
  const [feedback, setFeedback] = useState<FeedbackKind | null>(null);
  const reducedMotion = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  // The first look since the popup opened says so: the background then asks for the plan again at once.
  const opened = useRef(false);
  const refresh = useCallback(async (tab: number | null, inSettings: boolean): Promise<UiState | null> => {
    try {
      const opening = !inSettings && !opened.current;
      if (!inSettings) opened.current = true;
      const next = (await ext.runtime.sendMessage({ type: "ui:getState", tabId: tab, settings: inSettings, opening } satisfies Message)) as UiState | null;
      if (next) (inSettings ? setSettingsState : setMainState)(next);
      return next ?? null;
    } catch {
      // The background is starting; the next tick asks again.
      return null;
    }
  }, []);

  useEffect(() => {
    void targetTabId().then(setTabId, () => setTabId(null));
    void windowRoom().then(setRoom);
  }, []);

  // Settings is asked for once soon after opening, so its button shows it at once.
  useEffect(() => {
    if (tabId === undefined) return;
    const soon = setTimeout(() => void refresh(tabId, true), 300);
    return () => clearTimeout(soon);
  }, [tabId, refresh]);

  useEffect(() => {
    if (tabId === undefined) return;
    void refresh(tabId, settings);
    const onMessage = (message: Message): undefined => {
      if (message?.type === "ui:changed") void refresh(tabId, settings);
      return undefined;
    };
    ext.runtime.onMessage.addListener(onMessage);
    const timer = setInterval(() => void refresh(tabId, settings), REFRESH_MS);
    return () => {
      ext.runtime.onMessage.removeListener(onMessage);
      clearInterval(timer);
    };
  }, [tabId, settings, refresh]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => popupEscape(event, () => window.close());
    // Capture phase: seen before any control can stop it.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const onAction = (action: UiAction, arg?: string): void | Promise<boolean> => {
    const tab = tabId ?? null;
    // Copying happens here, from the click: the words never go back to the background.
    if (action === "copyText") return copyText(arg ?? "");
    if (action === "allow") {
      // Called straight from the click, before any await: the browser requires a user action.
      void requestHostPermissions().then(() => refresh(tab, settings));
      return;
    }
    // The header's Settings and the feedback form take turns (2026-12-19: Settings pressed while the
    // form was open changed nothing on screen): opening one closes the other.
    if (action === "openSettings" || action === "closeSettings") {
      setFeedback(null);
      return setSettings(action === "openSettings");
    }
    if (action === "sendFeedback" || action === "reportProblem") {
      setSettings(false);
      return setFeedback(action === "reportProblem" ? "problem" : "feedback");
    }
    if (action === "cancel") return window.close();
    if (action === "disconnect" || action === "switchWorkspace") setSettings(false);
    void ext.runtime.sendMessage({ type: "ui:action", action, tabId: tab } satisfies Message).then(async () => {
      const next = await refresh(tab, false);
      // The panel now shows the same plan beside the profile: the popup steps aside rather than cover it.
      if ((action === "showPanel" || action === "showResults") && next?.kind === "insights" && next.panel && isToolbarPopup()) window.close();
    }, () => undefined);
  };

  const state = settings ? (settingsState ?? mainState) : mainState;
  if (!state || room === undefined) {
    return (
      <div aria-busy="true" aria-label={t("working")} className={`grid gap-3 p-4 ${room != null && room < COLUMN_ROOM ? "w-[400px]" : "w-[560px]"}`}>
        <Skeleton className="h-5 w-24" /><Skeleton className="h-5 w-56" /><Skeleton className="h-4 w-full" /><Skeleton className="h-9 w-full" />
      </div>
    );
  }
  const form = feedback
    ? <FeedbackForm key={feedback} kind={feedback} send={sendFeedback(feedback, state.kind)} onClose={() => setFeedback(null)} copy={copyText} draft={draft} />
    : null;
  // Settings or the form over a plan in two columns: the popup keeps its width (no resize while
  // switching), with the column centred in it.
  const keepWide = (settings || feedback !== null) && hasPlan(mainState);
  const view = <PopupView view={viewFor(state)} onAction={onAction} reducedMotion={reducedMotion} room={room} feedback={form} keepWide={keepWide} />;
  // Development builds only, outside the user's path: Settings (or the signed-out screen, for the
  // redirect URL) → a collapsed "Developer" disclosure. Store builds drop this branch and DevPanel.
  if (__SCOUTY_DEV__ && (state.kind === "settings" || state.kind === "signedOut")) return <>{view}<DevPanel /></>;
  return view;
}

function mount(): void {
  document.title = t("extTitle");
  const root = document.getElementById("root");
  if (!root) return;
  // Opened from the panel: the form's kind after "#"; the screen it was opened from is the panel.
  const kind = location.hash.slice(1) as FeedbackKind;
  if (FEEDBACK_KINDS.includes(kind)) {
    document.title = kind === "problem" ? t("problemTitle") : t("feedbackTitle");
    createRoot(root).render(<FeedbackPage kind={kind} screen="panel" />);
    return;
  }
  createRoot(root).render(<Popup />);
}

if (__SCOUTY_ENTRY__) mount();
