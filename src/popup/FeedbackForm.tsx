// The header's Send feedback and Report a problem (2026-12-19): a form in the popup (or in a tab of its
// own when opened from the panel) that sends the message to the Scouty team through the app
// (src/background/feedback.ts). Nothing is sent until Send; a failure keeps the words and shows the
// team's address, with buttons to copy the address and the message.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { FEEDBACK_EMAIL, FEEDBACK_MAX_CHARS, type FeedbackKind, type FeedbackResult } from "../feedback-protocol";
import { t } from "../ui/i18n";
import { Button, cn, Icon } from "./components";

export type FeedbackPhase =
  | { name: "editing" }
  | { name: "sending" }
  | { name: "sent"; replyTo: string | null }
  | { name: "failed"; result: Extract<FeedbackResult, { ok: false }> };

export type FeedbackFormProps = {
  kind: FeedbackKind;
  /** Sends the message; the same id while the words are unchanged, so a repeat counts once. */
  send: (message: string, requestId: string) => Promise<FeedbackResult>;
  onClose: () => void;
  copy: (text: string) => void;
  /** For the gallery and tests: the words and the phase to start from. */
  initial?: { message?: string; phase?: FeedbackPhase };
};

const characters = (text: string): number => Array.from(text).length;

function newRequestId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `fb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Why it was not sent, and where to write instead. */
function failureText(result: Extract<FeedbackResult, { ok: false }>): string {
  switch (result.reason) {
    case "offline": return t("feedbackOffline");
    case "signedOut": return t("feedbackSignedOut", FEEDBACK_EMAIL);
    case "tooMany": return t("feedbackTooMany", FEEDBACK_EMAIL);
    case "notReady": return t("feedbackNotReady", FEEDBACK_EMAIL);
    default: return t("feedbackFailed", FEEDBACK_EMAIL);
  }
}

export function FeedbackForm({ kind, send, onClose, copy, initial }: FeedbackFormProps) {
  const [message, setMessage] = useState(initial?.message ?? "");
  const [phase, setPhase] = useState<FeedbackPhase>(initial?.phase ?? { name: "editing" });
  const [copied, setCopied] = useState<"address" | "message" | null>(null);
  const request = useRef<{ text: string; id: string } | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), [phase.name === "sent"]);

  const text = message.trim();
  const sending = phase.name === "sending";
  const canSend = text.length > 0 && !sending;

  const submit = async (): Promise<void> => {
    if (!canSend) return;
    // A repeat of the same words keeps its id (a lost answer is not sent twice); new words get a new one.
    if (request.current?.text !== text) request.current = { text, id: newRequestId() };
    setPhase({ name: "sending" });
    setCopied(null);
    let result: FeedbackResult;
    try {
      result = await send(text, request.current.id);
    } catch {
      result = { ok: false, reason: "failed" };
    }
    setPhase(result.ok ? { name: "sent", replyTo: result.replyTo } : { name: "failed", result });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    // Ctrl+Enter (Cmd+Enter on a Mac) sends; Enter alone is a new line.
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void submit();
    }
  };

  const heading = kind === "problem" ? t("problemTitle") : t("feedbackTitle");
  if (phase.name === "sent") {
    return (
      <section data-slot="feedback" data-kind={kind} data-phase="sent" role="status" aria-live="polite" className="grid gap-3 rounded-xl border border-border bg-card p-4 shadow-xs">
        <h1 ref={title} tabIndex={-1} className="flex items-start gap-2 text-[16px] leading-snug font-semibold outline-none">
          <Icon name="check" className="mt-0.5 text-pill-good-fg" />
          <span>{t("feedbackSentTitle")}</span>
        </h1>
        <p className="text-[13px] break-words text-muted-foreground">{phase.replyTo ? t("feedbackSentTo", phase.replyTo) : t("feedbackSentBody")}</p>
        <Button data-action="feedbackDone" className="min-h-10 w-full rounded-[10px]" onClick={onClose}>{t("feedbackDone")}</Button>
      </section>
    );
  }

  const count = characters(message);
  return (
    <section data-slot="feedback" data-kind={kind} data-phase={phase.name} aria-label={heading} className="grid gap-3 rounded-xl border border-border bg-card p-4 shadow-xs">
      <h1 ref={title} tabIndex={-1} className="flex items-start gap-2 text-[16px] leading-snug font-semibold outline-none">
        <Icon name={kind === "problem" ? "flag" : "messageSquare"} className="mt-0.5 text-primary-strong" />
        <span>{heading}</span>
      </h1>
      <p className="text-[13px] break-words text-muted-foreground">{kind === "problem" ? t("problemIntro") : t("feedbackIntro")}</p>
      <div className="grid gap-1.5">
        <label htmlFor="feedback-message" className="text-[13px] font-medium">{t("feedbackLabel")}</label>
        <textarea id="feedback-message" data-slot="feedback-message" rows={6} maxLength={FEEDBACK_MAX_CHARS} value={message} disabled={sending}
          placeholder={kind === "problem" ? t("problemPlaceholder") : t("feedbackPlaceholder")}
          onChange={(event) => setMessage(event.target.value)} onKeyDown={onKeyDown}
          className={cn("min-h-28 w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-[14px] leading-relaxed text-foreground",
            "outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/45 disabled:opacity-70")} />
        <p data-slot="feedback-count" className="justify-self-end text-[12px] text-muted-foreground">{t("feedbackCount", count, FEEDBACK_MAX_CHARS)}</p>
      </div>
      <p className="text-[12px] break-words text-muted-foreground">{t("feedbackAbout")}</p>
      {phase.name === "failed" ? (
        <div data-slot="feedback-error" role="alert" className="grid gap-2 rounded-lg border border-[var(--hue-amber)] wash-amber px-3 py-2.5">
          <p className="text-[13px] break-words">{failureText(phase.result)}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" data-action="copyAddress" onClick={() => { copy(FEEDBACK_EMAIL); setCopied("address"); }}>
              <Icon name={copied === "address" ? "check" : "copy"} />{copied === "address" ? t("copied") : t("feedbackCopyAddress")}
            </Button>
            <Button variant="outline" size="sm" data-action="copyMessage" disabled={!text} onClick={() => { copy(text); setCopied("message"); }}>
              <Icon name={copied === "message" ? "check" : "copy"} />{copied === "message" ? t("copied") : t("feedbackCopyMessage")}
            </Button>
          </div>
        </div>
      ) : null}
      <div data-slot="actions" className="grid gap-2">
        <Button data-action="feedbackSend" data-primary="true" disabled={!canSend} onClick={() => void submit()} className="min-h-11 rounded-[10px] text-[15px] font-semibold">
          {sending ? <Icon name="loader" className="animate-spin motion-reduce:animate-none" /> : <Icon name="send" />}
          <span>{sending ? t("feedbackSending") : phase.name === "failed" ? t("feedbackTryAgain") : t("feedbackSend")}</span>
        </Button>
        <Button variant="outline" data-action="feedbackCancel" disabled={sending} onClick={onClose} className="min-h-10 rounded-[10px]">{t("feedbackCancel")}</Button>
      </div>
    </section>
  );
}
