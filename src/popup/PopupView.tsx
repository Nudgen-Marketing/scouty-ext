// The one renderer of the popup: a thin React view of the framework-free view model (ui/view.ts).
// It holds no logic about states; it draws what viewFor() returned.
// Redesign 2026-12-17 (design canvas "Scouty extension: thiết kế lại popup và panel"): a soft blue header
// with the logo, the workspace and four buttons, a grey ground with the Scouty pattern, the content in
// white cards, and one icon and hue per kind of plan step. Two shapes:
// - a plan to show (the "insights" screen with its plan): 800 px wide in two columns (360 px on the
//   left since 2026-12-18, the plan narrower), the person, why
//   now, the fit and today's captures on the left, the plan on the right, the actions in a bar at the
//   bottom (canvas frame "B1 · Popup ngang 800×600");
// - every other screen: one column, 560 px wide (canvas frame "Popup · Capture và Quick check").
// The popup opens under the toolbar icon, near the browser window's right edge: in a window too
// narrow for 800 px the plan is one column too, and in a narrower one every screen is 400 px wide,
// so the popup never runs past the window.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { UiAction } from "../messages";
import { selectText } from "../ui/clipboard";
import { t } from "../ui/i18n";
import type { IconName } from "../ui/icons";
import { noteBesideBadge, planCountLabel, type FitTone, type View, type ViewAction, type ViewItem, type ViewSection } from "../ui/view";
import { Alert, Button, cn, Icon, IconTile, Logo, Progress, Watermark, Working } from "./components";

/**
 * arg: the words of a copyText, copied by the popup itself. room: the browser window's width (CSS px),
 * when known. feedback: the feedback form, shown under the header in place of the screen (2026-12-19).
 * keepWide: Settings or the form opened over a plan in two columns keep the popup 800 px wide, the
 * column centred, so the popup does not resize back and forth while switching (2026-12-19).
 */
/** copyText answers whether the words reached the clipboard; every other action answers nothing. */
export type PopupViewProps = { view: View; onAction: (action: UiAction, arg?: string) => void | Promise<boolean>; reducedMotion?: boolean; room?: number | null; feedback?: ReactNode; keepWide?: boolean };

/** The browser window's width that leaves room for an 800 px popup beside the toolbar's other buttons. */
export const WIDE_ROOM = 1000;
/** The same for a 560 px popup; in a narrower window the popup is 400 px wide. */
export const COLUMN_ROOM = 760;
type OnAction = PopupViewProps["onAction"];

const HINT_ID = "action-hint";
/** A pale wash of the Scouty blue, mixed from the tokens so the dark theme follows. */
const BLUE_WASH = "bg-[color-mix(in_oklab,var(--brand-500)_12%,var(--card))]";
const CARD = "rounded-xl border border-border bg-card shadow-xs";
const LABEL = "text-[11px] font-semibold tracking-wider uppercase";
const TONES: Record<FitTone, string> = {
  good: "bg-pill-good-bg text-pill-good-fg",
  waiting: "bg-pill-waiting-bg text-pill-waiting-fg",
  problem: "bg-pill-problem-bg text-pill-problem-fg",
};

/** One line of a coach group: its icon, the words, a quieter note, and Copy for a step with words to send. */
function SectionItem({ entry, inPlan, onAction }: { entry: ViewItem; inPlan: boolean; onAction: OnAction }) {
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);
  const quote = useRef<HTMLQuoteElement>(null);
  const done = entry.step?.done ?? false;
  const next = entry.step?.next ?? false;
  const note = noteBesideBadge(entry);
  return (
    <li data-slot="item" data-next={next ? "true" : undefined} data-done={done ? "true" : undefined}
      className={cn("flex items-start gap-3", inPlan && "px-4 py-2.5", next && BLUE_WASH)}>
      {entry.look
        ? <IconTile look={entry.look} done={done} next={next} />
        : entry.step
          ? (done ? <Icon name="check" className="mt-0.5 size-4 text-pill-good-fg" /> : <span aria-hidden="true" className="mt-1 size-3 shrink-0 rounded-full border border-border" />)
          : <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-muted-foreground" />}
      <div className="grid min-w-0 flex-1 gap-0.5">
        <p className={cn("text-[14px] break-words", entry.look ? "font-semibold" : "font-medium", done && "text-muted-foreground")}>
          {entry.text}
          {entry.badge ? <span data-slot="date" className="ml-2 rounded-full bg-pill-waiting-ring px-2 py-px align-middle text-[12px] font-semibold whitespace-nowrap text-pill-waiting-fg">{entry.badge}</span> : null}
          {next ? <span data-slot="next" className="ml-2 rounded-full bg-brand-600 px-2 py-px align-middle text-[11px] font-semibold text-white">{t("nextStep")}</span> : null}
        </p>
        {note ? <p className="text-[13px] break-words text-muted-foreground">{note}</p> : null}
        {entry.copy ? <blockquote ref={quote} data-slot="quote" className="mt-1.5 rounded-md border-l-2 border-brand-300 bg-card px-3 py-2 text-[13px] whitespace-pre-wrap break-words text-foreground">{entry.copy.text}</blockquote> : null}
      </div>
      {entry.copy ? (
        <Button variant="outline" size="sm" data-action="copyText" aria-live="polite"
          className={cn("self-start border-brand-300 font-semibold text-primary-strong", BLUE_WASH)}
          onClick={() => void Promise.resolve(onAction("copyText", entry.copy!.text)).then((ok) => {
            setCopied(ok === false ? "failed" : "done");
            if (ok === false) selectText(quote.current);
          })}>
          <Icon name={copied === "done" ? "check" : "copy"} />
          {copied === "done" ? entry.copy.done : copied === "failed" ? entry.copy.failed : entry.copy.label}
        </Button>
      ) : null}
    </li>
  );
}

/** The plan's steps done, as a bar beside the heading (the tag says the numbers). */
function PlanBar({ done, total }: { done: number; total: number }) {
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <div aria-hidden="true" className="h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-muted">
      <div className="h-full rounded-full bg-pill-good-fg" style={{ width: `${percent}%` }} />
    </div>
  );
}

function SectionBlock({ section, onAction }: { section: ViewSection; onAction: OnAction }) {
  const items = section.items.length
    ? <ul className={section.id === "plan" ? "divide-y divide-border" : "grid gap-3"}>{section.items.map((entry, i) => <SectionItem key={i} entry={entry} inPlan={section.id === "plan"} onAction={onAction} />)}</ul>
    : null;
  if (section.id === "plan") {
    return (
      <section data-section={section.id} aria-label={section.heading} className={cn("overflow-hidden", CARD)}>
        <div className="flex items-center gap-2.5 border-b border-border bg-muted/50 px-4 py-2.5">
          <h2 className="shrink-0 text-[14px] font-semibold">{section.progress ? t("planLabel") : section.heading}</h2>
          {section.progress ? (
            <>
              <span data-slot="plan-count" aria-live="polite" className="shrink-0 rounded-full bg-pill-good-bg px-2 py-px text-[12px] font-semibold text-pill-good-fg">{planCountLabel(section.progress)}</span>
              <PlanBar done={section.progress.done} total={section.progress.total} />
            </>
          ) : null}
        </div>
        {section.notice ? (
          <div data-slot="plan-notice" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-pill-waiting-bg px-4 py-2.5 text-[13px] text-pill-waiting-fg">
            <span className="min-w-0 flex-1 basis-48 break-words">{section.notice.text}</span>
            {section.notice.action ? <ActionButton action={section.notice.action} onAction={onAction} className="text-[13px] font-semibold" /> : null}
          </div>
        ) : null}
        {items}
      </section>
    );
  }
  // "Why reach out now" sits on an amber wash; the fit on a white card.
  const timing = section.id === "timing";
  return (
    <section data-section={section.id} aria-label={section.heading}
      className={cn("grid gap-2.5 rounded-xl border px-3.5 py-3 shadow-xs", timing ? "wash-amber" : "border-border bg-card")}>
      <h2 className={cn(LABEL, timing ? "text-[var(--hue-amber)]" : "text-muted-foreground")}>{section.heading}</h2>
      {items}
    </section>
  );
}

/** The plan screen's fit: the level is the tag beside the name, so the card holds the reason and the matches. */
function FitCard({ section }: { section: ViewSection }) {
  const [level, ...matches] = section.items;
  return (
    <section data-section={section.id} aria-label={section.heading} className={cn("grid gap-2 px-3.5 py-3", CARD)}>
      <h2 className={cn(LABEL, "text-muted-foreground")}>{section.heading}</h2>
      {level?.note ? <p className="text-[13px] break-words text-muted-foreground">{level.note}</p> : null}
      {matches.length ? (
        <ul className="grid gap-1.5 text-[13px]">
          {matches.map((entry, i) => (
            <li key={i} data-slot="item" className="flex items-start gap-2"><Icon name="check" className="mt-0.5 text-pill-good-fg" /><span className="min-w-0 break-words">{entry.text}</span></li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** fill: as wide as its row (false for the secondary action of the plan screen's bar, which keeps its own width). */
function ActionButton({ action, onAction, primary, className, fill = true }: { action: ViewAction; onAction: OnAction; primary?: boolean; className?: string; fill?: boolean }) {
  // "Opens elsewhere" icons trail the label; the Stop icon and the panel icon lead it.
  const lead: IconName | null = action.id === "stop" ? action.icon : action.id === "showPanel" ? "panelRight" : null;
  return (
    <Button variant={action.variant} data-action={action.id} data-primary={primary ? "true" : undefined} onClick={() => onAction(action.id)}
      disabled={action.disabled} aria-describedby={action.disabled ? HINT_ID : undefined}
      className={cn(action.variant === "link" ? "justify-start text-left" : fill && "w-full", className)}>
      {lead ? <Icon name={lead} /> : null}
      <span>{action.label}</span>
      {action.icon && action.id !== "stop" ? <Icon name={action.icon} /> : null}
    </Button>
  );
}

/** An icon-only button of the header: its name is its tooltip and its accessible name. */
function HeaderButton({ icon, label, action, onAction }: { icon: IconName; label: string; action: UiAction; onAction: OnAction }) {
  return (
    <Button variant="ghost" size="icon" aria-label={label} title={label} data-action={action} onClick={() => onAction(action)}
      className="size-[34px] text-primary-strong hover:bg-[color-mix(in_oklab,var(--brand-500)_22%,var(--background))]">
      <Icon name={icon} className="size-[18px]" />
    </Button>
  );
}

/** The message card's lines under the title: bullets, the body, a progress bar, a spinner. */
function MessageLines({ view, reducedMotion }: { view: View; reducedMotion: boolean }) {
  return (
    <>
      {view.bullets.length ? (
        <ul className="grid list-disc gap-1.5 pl-5 text-[13px] text-muted-foreground">{view.bullets.map((line, i) => <li key={i} className="break-words">{line}</li>)}</ul>
      ) : null}
      {view.body.map((line, i) => <p key={i} className="text-[13px] break-words text-muted-foreground">{line}</p>)}
      {view.progress ? (
        <div className="mt-1 grid gap-1.5">
          <Progress value={view.progress.value} max={view.progress.max} valueText={view.progress.valueText} label={view.title} indeterminate={view.progress.indeterminate} reducedMotion={reducedMotion} />
          {/* The count and the time left on one line, under the bar. */}
          <div className="flex justify-between gap-2 text-[12px] text-muted-foreground">
            <span data-slot="progress-text">{view.progress.indeterminate && reducedMotion ? t("working") : view.progress.text}</span>
            {view.estimate ? <span data-slot="estimate">{view.estimate}</span> : null}
          </div>
        </div>
      ) : null}
      {view.working ? <Working label={t("working")} reducedMotion={reducedMotion} /> : null}
    </>
  );
}

/** The plan screen's person: initials, the name with the fit as a tag, and the headline under it. */
function PersonHeading({ view, heading }: { view: View; heading: ReactNode }) {
  const fitTag = view.person?.fit ?? null;
  return (
    <div className="flex items-center gap-3">
      {view.initials ? <Avatar initials={view.initials} /> : null}
      <div className="grid min-w-0 flex-1 gap-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {heading}
          {fitTag ? <span data-slot="fit" className={cn("shrink-0 rounded-full px-2 py-px text-[11px] font-semibold", TONES[fitTag.tone])}>{fitTag.label}</span> : null}
        </div>
        {view.person?.headline ? <p data-slot="headline" title={view.person.headline} className="truncate text-[13px] text-muted-foreground">{view.person.headline}</p> : null}
      </div>
    </div>
  );
}

/** The summary under the name, unless it only repeats the headline shown just above it. */
function withoutHeadline(view: View): View {
  return view.person?.headline ? { ...view, body: view.body.filter((line) => line !== view.person?.headline) } : view;
}

/**
 * Today's captures beside Capture again, and why it waits when it does; without the count (not known),
 * the links alone, and the hint too unless the caller shows it under its actions (withHint false).
 */
function QuotaAndLinks({ view, onAction, withHint = true }: { view: View; onAction: OnAction; withHint?: boolean }) {
  if (view.quota) {
    return (
      <div data-slot="quota" className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2.5 text-[13px]", CARD)}>
        <span className="text-muted-foreground">{view.quota}</span>
        <span className="flex-1" />
        {view.links.map((link) => <ActionButton key={link.id} action={link} onAction={onAction} className="text-[13px]" />)}
        <Hint text={view.hint} className="basis-full" />
      </div>
    );
  }
  return (
    <>
      {view.links.length ? <div className="grid justify-items-start gap-2 px-1">{view.links.map((link) => <ActionButton key={link.id} action={link} onAction={onAction} />)}</div> : null}
      {withHint ? <Hint text={view.hint} /> : null}
    </>
  );
}

function Avatar({ initials }: { initials: string }) {
  return <span aria-hidden="true" data-slot="avatar" className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-700 text-[15px] font-semibold text-white ring-[3px] ring-brand-100">{initials}</span>;
}

function Hint({ text, className = "px-1" }: { text: string | null; className?: string }) {
  return text ? <p id={HINT_ID} data-slot="hint" className={cn("text-[13px] break-words text-muted-foreground", className)}>{text}</p> : null;
}

function Details({ view }: { view: View }) {
  if (!view.details.length) return null;
  return (
    <dl className={cn("grid gap-3 p-4 text-[13px]", CARD)}>
      {view.details.map((row, i) => (
        <div key={i} className="grid gap-0.5"><dt className="text-[12px] text-muted-foreground">{row.label}</dt><dd className="m-0 break-words">{row.value}</dd></div>
      ))}
    </dl>
  );
}

/** Every screen but a plan: one column, the message, then what to do. */
function Column({ view, onAction, heading, reducedMotion, centered = false }: { view: View; onAction: OnAction; heading: ReactNode; reducedMotion: boolean; centered?: boolean }) {
  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className={cn("grid gap-3 px-4 py-3.5", centered && "mx-auto w-full max-w-[560px]")}>
        <Alert tone={view.tone}>
          {view.person ? <PersonHeading view={view} heading={heading} /> : view.initials ? <div className="flex items-center gap-3"><Avatar initials={view.initials} />{heading}</div> : heading}
          <MessageLines view={withoutHeadline(view)} reducedMotion={reducedMotion} />
        </Alert>
        {view.sections.map((section) => (section.id === "fit" && view.person?.fit
          ? <FitCard key={section.id} section={section} />
          : <SectionBlock key={section.id} section={section} onAction={onAction} />))}
        <Details view={view} />
        <QuotaAndLinks view={view} onAction={onAction} withHint={false} />
        {view.primary || view.secondary ? (
          <div data-slot="actions" className="grid gap-2">
            {view.primary ? <ActionButton action={view.primary} onAction={onAction} primary className="min-h-11 rounded-[10px] text-[15px] font-semibold" /> : null}
            {view.secondary ? <ActionButton action={view.secondary} onAction={onAction} className="min-h-10 rounded-[10px]" /> : null}
          </div>
        ) : null}
        {/* Why an action waits, under the actions (with today's captures, beside Capture again). */}
        {view.quota ? null : <Hint text={view.hint} />}
        {view.footer ? <p data-slot="footer" className={cn("px-3.5 py-2.5 text-[13px] text-muted-foreground", CARD)}>{view.footer}</p> : null}
      </div>
    </main>
  );
}

/** The plan screen: the person, why now, the fit and today's captures on the left, the plan on the right, the actions in a bar. */
function TwoColumns({ view, plan, onAction, heading, reducedMotion }: { view: View; plan: ViewSection; onAction: OnAction; heading: ReactNode; reducedMotion: boolean }) {
  const timing = view.sections.find((section) => section.id === "timing") ?? null;
  const fit = view.sections.find((section) => section.id === "fit") ?? null;
  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="grid grid-cols-[360px_minmax(0,1fr)] items-start gap-3.5 px-4 py-3.5">
          <div className="grid min-w-0 gap-3">
            <Alert tone={view.tone}>
              <PersonHeading view={view} heading={heading} />
              <MessageLines view={withoutHeadline(view)} reducedMotion={reducedMotion} />
            </Alert>
            {timing ? <SectionBlock section={timing} onAction={onAction} /> : null}
            {fit ? (view.person?.fit ? <FitCard section={fit} /> : <SectionBlock section={fit} onAction={onAction} />) : null}
            <QuotaAndLinks view={view} onAction={onAction} />
            <Details view={view} />
            {view.footer ? <p data-slot="footer" className={cn("px-3.5 py-2.5 text-[13px] text-muted-foreground", CARD)}>{view.footer}</p> : null}
          </div>
          <div className="min-w-0">
            <SectionBlock section={plan} onAction={onAction} />
          </div>
        </div>
      </div>
      {view.primary || view.secondary ? (
        <div data-slot="actions" className="flex min-h-16 shrink-0 items-center gap-2 border-t border-border bg-card px-4 py-3">
          {view.primary ? <ActionButton action={view.primary} onAction={onAction} primary className="min-h-10 flex-1 rounded-[10px] text-[15px] font-semibold" /> : null}
          {view.secondary ? <ActionButton action={view.secondary} onAction={onAction} fill={false} className="min-h-10 rounded-[10px] px-4" /> : null}
        </div>
      ) : null}
    </main>
  );
}

export function PopupView({ view, onAction, reducedMotion = false, room = null, feedback = null, keepWide = false }: PopupViewProps) {
  const title = useRef<HTMLHeadingElement>(null);
  // Focus moves to the title when the screen changes, so a screen reader announces the new state
  // and the next Tab lands on the primary action.
  useEffect(() => {
    if (!feedback) title.current?.focus();
  }, [view.kind, feedback === null]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const target = event.target as HTMLElement;
    if (event.key === "Enter" && view.primary && !view.primary.disabled && target.tagName !== "BUTTON" && target.tagName !== "A") {
      event.preventDefault();
      onAction(view.primary.id);
    }
  };

  const heading = (
    <h1 ref={title} tabIndex={-1} className={cn("flex items-start gap-2 leading-snug font-semibold break-words outline-none", view.initials ? "text-[17px]" : "text-[16px]")}>
      {view.icon ? <Icon name={view.icon} className={view.tone === "alert" ? "mt-0.5 text-destructive" : "mt-0.5 text-pill-good-fg"} /> : null}
      <span>{view.title}</span>
    </h1>
  );

  // Two columns only when there is a plan to show and the window has room; every other screen is one column.
  const fits = room ?? Number.POSITIVE_INFINITY;
  const found = view.kind === "insights" ? (view.sections.find((section) => section.id === "plan") ?? null) : null;
  const plan = found && fits >= WIDE_ROOM && !feedback ? found : null;
  const centered = !plan && keepWide && fits >= WIDE_ROOM;
  const width = plan || centered ? "w-[800px]" : fits >= COLUMN_ROOM ? "w-[560px]" : "w-[400px]";

  return (
    <div data-view={feedback ? "feedback" : view.kind} data-view-number={feedback ? undefined : view.n} data-layout={plan ? "wide" : "column"} onKeyDown={feedback ? undefined : onKeyDown}
      className={cn("relative isolate flex max-h-[600px] flex-col bg-[var(--surface-ground)] text-foreground", width)}>
      <Watermark />
      <header className="flex min-h-14 shrink-0 items-center gap-1 border-b border-[var(--surface-header-line)] bg-[var(--surface-header)] py-2 pr-2.5 pl-4">
        <Logo className="h-7" />
        {view.workspace
          ? <span data-slot="workspace" className="ml-2 max-w-[260px] min-w-0 truncate rounded-full border border-[var(--surface-header-line)] bg-card px-2.5 py-0.5 text-[12px] font-medium text-primary-strong">{view.workspace}</span>
          : null}
        <span className="flex-1" />
        <HeaderButton icon="home" label={t("actionOpenScouty")} action="openScouty" onAction={onAction} />
        <HeaderButton icon="messageSquare" label={t("feedbackButton")} action="sendFeedback" onAction={onAction} />
        <HeaderButton icon="flag" label={t("reportButton")} action="reportProblem" onAction={onAction} />
        {view.showSettings ? <HeaderButton icon="settings" label={t("settingsButton")} action="openSettings" onAction={onAction} /> : null}
        {view.kind === "settings" ? (
          <Button variant="ghost" size="sm" data-action="closeSettings" onClick={() => onAction("closeSettings")}>{t("backButton")}</Button>
        ) : null}
      </header>
      {feedback
        ? <main className="min-h-0 flex-1 overflow-y-auto"><div className={cn("grid gap-3 px-4 py-3.5", centered && "mx-auto w-full max-w-[560px]")}>{feedback}</div></main>
        : plan
          ? <TwoColumns view={view} plan={plan} onAction={onAction} heading={heading} reducedMotion={reducedMotion} />
          : <Column view={view} onAction={onAction} heading={heading} reducedMotion={reducedMotion} centered={centered} />}
    </div>
  );
}
