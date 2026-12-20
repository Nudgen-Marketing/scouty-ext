// The in-page overlay: progress and Stop while a capture runs, because the popup closes as soon as
// the page is clicked or navigates. Injected only into the capture tab, only during a capture.
//
// Framework-free on purpose: this runs inside the LinkedIn page. One host element appended to
// <html>, a CLOSED shadow root, a small static stylesheet built from the same tokens as the popup,
// and only text nodes, buttons and SVG drawings (the Scouty mark and pattern, line icons) created with DOM
// APIs (no HTML strings). It reads nothing from the page, touches no storage and makes no request.
// Redesign 2026-12-17: every card has the popup's look: the soft blue header with the Scouty logo, the
// grey ground with the Scouty pattern, white cards, one icon per step. The capture card is 380 px wide;
// the plan panel is as wide as the page allows without covering the profile, and can be made small.
import { cutOff, ext } from "../ext";
import { slugFromPath } from "../profile-key";
import { BRAND_LOGO_WIDTH, BRAND_MARK_PATHS, BRAND_WORD_PATHS } from "../ui/brand";
import { ICONS, type IconName } from "../ui/icons";
import type { LineLook } from "../ui/step-style";
import type { Message, UiAction } from "../messages";
import { copyToClipboard, selectText } from "../ui/clipboard";
import { t } from "../ui/i18n";
import { runInFlight } from "../insights-protocol";
import type { UiState } from "../ui/state";
import tokensCss from "../ui/tokens.css?inline";
import { noteBesideBadge, planCountLabel, viewFor, type View, type ViewSection } from "../ui/view";
import overlayCss from "./overlay.css?inline";

export const HOST_TAG = "scouty-capture-overlay";

type Child = Node | string | null | false;
/** The element helper: tag, attributes, children. Text is always a text node. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  for (const child of children) if (child) node.append(child);
  return node;
}

const SVG_NS = "http://www.w3.org/2000/svg";
/** The Scouty mark, decorative (the "Scouty" text next to it names the panel), in the text colour. */
function markSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  for (const [name, value] of Object.entries({ class: "mark", viewBox: "0 0 40 40", fill: "currentColor", "aria-hidden": "true", focusable: "false" })) svg.setAttribute(name, value);
  for (const d of BRAND_MARK_PATHS) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

/**
 * The header's Scouty logo, drawn as the popup's (the mark and the wordmark), with the name "Scouty" as
 * text for assistive technology and the page's text (the drawing itself is decorative).
 */
function brand(): Node[] {
  const mark = markSvg();
  for (const [name, value] of Object.entries({ x: "2", y: "7", width: "40", height: "40" })) mark.setAttribute(name, value);
  const logo = svgEl("svg", { class: "logo", viewBox: `0 0 ${BRAND_LOGO_WIDTH} 60`, fill: "currentColor", "aria-hidden": "true", focusable: "false" },
    mark, svgEl("g", { class: "word" }, ...BRAND_WORD_PATHS.map((d) => svgEl("path", { d }))));
  return [logo, el("span", { class: "sr-only" }, t("brand"))];
}

/** An SVG element with its attributes. */
function svgEl(tag: string, attrs: Record<string, string>, ...children: Node[]): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  for (const child of children) node.append(child);
  return node;
}

/** A line icon (src/ui/icons.ts), decorative: the words beside it, or its button's name, say what it is. */
function iconSvg(name: IconName, cls = "icon"): SVGElement {
  const shapes = ICONS[name].map((shape) => ("path" in shape
    ? svgEl("path", { d: shape.path })
    : svgEl("circle", { cx: String(shape.circle[0]), cy: String(shape.circle[1]), r: String(shape.circle[2]) })));
  return svgEl("svg", { class: cls, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false" }, ...shapes);
}

/** The grey ground's pattern: the Scouty logo, small and repeated (the popup's Watermark). */
function watermarkSvg(): SVGElement {
  const logo = (x: number, y: number): SVGElement => svgEl("g", { transform: `translate(${x} ${y}) rotate(-12) scale(0.496)` },
    svgEl("g", { transform: "translate(2 7)" }, ...BRAND_MARK_PATHS.map((d) => svgEl("path", { d }))),
    ...BRAND_WORD_PATHS.map((d) => svgEl("path", { d })));
  return svgEl("svg", { class: "watermark", fill: "currentColor", "aria-hidden": "true", focusable: "false" },
    svgEl("defs", {}, svgEl("pattern", { id: "scouty-pattern", width: "240", height: "150", patternUnits: "userSpaceOnUse" }, logo(14, 40), logo(134, 115))),
    svgEl("rect", { width: "100%", height: "100%", fill: "url(#scouty-pattern)" }));
}

/** A coach line's icon on a pale wash of its hue; a done step gets a check at the corner. */
function tile(look: LineLook, done: boolean, next: boolean): HTMLElement {
  const box = el("span", { class: `tile tile-${look.hue}${next ? " tile--next" : ""}`, "aria-hidden": "true" });
  box.append(iconSvg(look.icon, "tile-icon"));
  if (done) box.append(el("span", { class: "tile-done" }, iconSvg("check", "tile-check")));
  return box;
}

/** copyText answers whether the words reached the clipboard; every other action answers nothing. */
type OnAction = (action: UiAction, arg?: string) => void | Promise<boolean>;

/**
 * Extension coach v1 (docs/FEATURES-v0.2.md): one group of lines. Copy is a button; copying writes
 * to the clipboard from the click and sends nothing anywhere.
 */
/** copied: the words already copied on this page (PanelLook), shown as "Copied" again when the panel is redrawn. */
function renderSection(section: ViewSection, onAction: OnAction, fitTagShown = false, copied?: Set<string>): HTMLElement {
  const head = el("div", { class: "group-head" }, el("p", { class: "group-title" }, section.progress ? t("planLabel") : section.heading));
  if (section.progress) {
    const fill = el("div", { class: "plan-bar-fill" });
    fill.style.width = `${section.progress.total > 0 ? Math.round((section.progress.done / section.progress.total) * 100) : 0}%`;
    head.append(el("span", { class: "plan-count", "aria-live": "polite" }, planCountLabel(section.progress)), el("div", { class: "plan-bar", "aria-hidden": "true" }, fill));
  }
  const box = el("section", { class: "group", "data-section": section.id, "aria-label": section.heading }, head);
  if (section.notice) {
    const notice = section.notice;
    const button = notice.action ? el("button", { type: "button", class: "btn btn--link", "data-action": notice.action.id }, notice.action.label) : null;
    button?.addEventListener("click", () => onAction(notice.action!.id));
    box.append(el("div", { class: "plan-notice", "data-slot": "plan-notice" }, el("span", {}, notice.text), button));
  }
  // The plan screen's fit: the level is the tag beside the name, so the card holds the reason and the matches.
  if (section.id === "fit" && fitTagShown) {
    const [level, ...matches] = section.items;
    if (level?.note) box.append(el("p", { class: "text" }, level.note));
    if (matches.length > 0) box.append(el("ul", { class: "matches" }, ...matches.map((entry) => el("li", { class: "match" }, iconSvg("check", "match-icon"), el("span", {}, entry.text)))));
    return box;
  }
  if (section.items.length > 0) {
    box.append(el("ul", { class: "items" }, ...section.items.map((entry) => {
      const row = el("li", { class: entry.step?.next ? "item item--next" : "item" });
      if (entry.look) row.append(tile(entry.look, entry.step?.done ?? false, entry.step?.next ?? false));
      else if (entry.step) row.append(el("span", { class: entry.step.done ? "state state--done" : "state", "aria-hidden": "true" }, entry.step.done ? "✓" : ""));
      else row.append(el("span", { class: "dot", "aria-hidden": "true" }));
      const note = noteBesideBadge(entry);
      // The words Copy writes, shown in full so they are read before they are sent.
      const quote = entry.copy ? el("blockquote", { class: "quote", "data-slot": "quote" }, entry.copy.text) : null;
      row.append(el("div", { class: "item-words" },
        el("p", { class: entry.step?.done ? "item-text item-text--done" : "item-text" }, entry.text,
          entry.badge ? el("span", { class: "date-tag" }, entry.badge) : null,
          entry.step?.next ? el("span", { class: "badge" }, t("nextStep")) : null),
        note ? el("p", { class: "text" }, note) : null,
        // The words Copy writes, shown in full so they are read before they are sent.
        quote,
      ));
      if (entry.copy) {
        const copy = entry.copy;
        // "Copied" stays while the panel is redrawn (it asks for its plan every few seconds), as in the popup.
        const shown = copied?.has(copy.text) ?? false;
        const button = el("button", { type: "button", class: "btn btn--outline btn--small btn--copy", "data-action": "copyText", "aria-live": "polite" },
          iconSvg(shown ? "check" : "copy"), shown ? copy.done : copy.label);
        button.addEventListener("click", () => void Promise.resolve(onAction("copyText", copy.text)).then((ok) => {
          if (ok === false) {
            // Refused by the browser: say so and select the words, so the keyboard's copy takes them.
            copied?.delete(copy.text);
            button.replaceChildren(iconSvg("copy"), copy.failed);
            selectText(quote);
            return;
          }
          copied?.add(copy.text);
          button.replaceChildren(iconSvg("check"), copy.done);
        }));
        row.append(button);
      }
      return row;
    })));
  }
  return box;
}

/** The panel's own controls, kept by the overlay and never sent anywhere: drawn small or whole. */
/**
 * The panel's choices on this page, kept while it is redrawn: small or whole, and the words already
 * copied (their Copy buttons say "Copied").
 */
export type PanelLook = { mini: boolean; toggle: () => void; copied?: Set<string> };

/** An icon-only button of the header: its name is its tooltip and its accessible name. */
function toolButton(id: string, icon: IconName, label: string, onClick: () => void): HTMLElement {
  const button = el("button", { type: "button", class: "icon-btn", "data-action": id, "aria-label": label, title: label }, iconSvg(icon));
  button.addEventListener("click", onClick);
  return button;
}

/**
 * The plan panel drawn small (redesign 2026-12-17): at the bottom left, clear of the profile, with the
 * plan's progress and the next step with Copy. The whole plan is one click away.
 */
function renderMini(view: View, onAction: OnAction, look: PanelLook): HTMLElement {
  const header = el("div", { class: "header" }, ...brand(), el("span", { class: "spacer" }),
    toolButton("openScouty", "home", t("actionOpenScouty"), () => onAction("openScouty")),
    toolButton("sendFeedback", "messageSquare", t("feedbackButton"), () => onAction("sendFeedback")),
    toolButton("expandPanel", "maximize", t("expandButton"), look.toggle),
    toolButton("hidePanel", "x", t("actionClose"), () => onAction("hidePanel")));
  const body = el("div", { class: "body" });
  const plan = view.sections.find((section) => section.id === "plan");
  if (plan) {
    const nextIndex = plan.items.findIndex((entry) => entry.step?.next);
    const index = nextIndex >= 0 ? nextIndex : plan.items.findIndex((entry) => entry.step && !entry.step.done);
    const shown = index >= 0 ? plan.items[index]! : null;
    body.append(renderSection({ ...plan, items: shown ? [{ ...shown, step: shown.step ? { ...shown.step, next: true } : null }] : [] }, onAction, false, look.copied));
  } else {
    body.append(el("div", { class: "message", role: "status", "aria-live": "polite" },
      el("p", { class: "title" }, view.title), ...view.body.map((line) => el("p", { class: "text" }, line))));
  }
  return el("div", { class: "card card--mini", "data-view": view.kind }, watermarkSvg(), header, body);
}

export function renderOverlay(view: View, onAction: OnAction, look?: PanelLook): HTMLElement {
  const panel = view.kind === "insights";
  if (panel && look?.mini) return renderMini(view, onAction, look);
  const title = el("p", { class: "title" }, view.title);
  // The plan screen names the person beside their initials, with the fit as a tag and the headline, as the popup does.
  const fitTag = view.person?.fit ?? null;
  const headline = view.person?.headline ?? null;
  const who = view.initials
    ? el("div", { class: "who" }, el("span", { class: "avatar", "aria-hidden": "true" }, view.initials),
      el("div", { class: "who-words" },
        el("div", { class: "who-name" }, title, fitTag && el("span", { class: `fit-tag fit-tag--${fitTag.tone}` }, fitTag.label)),
        headline && el("p", { class: "headline", title: headline }, headline)))
    : title;
  const message = el("div", { class: "message", role: view.tone === "alert" ? "alert" : "status", "aria-live": view.tone === "alert" ? "assertive" : "polite" },
    who,
    view.bullets.length > 0 && el("ul", { class: "lines" }, ...view.bullets.map((line) => el("li", {}, line))),
    // The summary, unless it only repeats the headline shown just above it.
    ...view.body.filter((line) => line !== headline).map((line) => el("p", { class: "text" }, line)),
  );
  if (view.progress) {
    const p = view.progress;
    const attrs: Record<string, string> = { class: "progress", role: "progressbar", "aria-label": view.title, "aria-valuemin": "0", "aria-valuemax": String(p.max), "aria-valuetext": p.valueText };
    if (!p.indeterminate) attrs["aria-valuenow"] = String(p.value);
    const bar = el("div", { class: p.indeterminate ? "shimmer" : "bar" });
    if (!p.indeterminate) bar.style.width = `${p.max > 0 ? Math.round((Math.min(p.value, p.max) / p.max) * 100) : 0}%`;
    message.append(el("div", attrs, bar));
    // The count and the time left on one line, under the bar.
    const row = el("div", { class: "progress-row" }, el("span", {}, p.text), view.estimate && el("span", {}, view.estimate));
    message.append(row);
    if (p.indeterminate) message.append(el("p", { class: "text working-label" }, t("working")));
  } else if (view.working) {
    message.append(el("div", { class: "progress", "aria-hidden": "true" }, el("div", { class: "shimmer" })), el("p", { class: "text working-label" }, t("working")));
  }
  const groups = view.sections.map((section) => renderSection(section, onAction, fitTag !== null, look?.copied));
  const buttons = [view.primary, view.secondary, ...view.links].filter((a) => a !== null).map((a) => {
    const attrs: Record<string, string> = { type: "button", class: a.variant === "primary" ? "btn" : a.variant === "link" ? "btn btn--link" : "btn btn--outline", "data-action": a.id };
    if (a.disabled) Object.assign(attrs, { disabled: "", "aria-describedby": "action-hint" });
    const button = el("button", attrs, a.label);
    if (!a.disabled) button.addEventListener("click", () => onAction(a.id));
    return button;
  });
  // The Scouty mark and name, so the panel is never mistaken for part of LinkedIn. The plan panel's
  // header also has Open Scouty, Send feedback, Make smaller and Close, icons named for assistive technology.
  const header = el("div", { class: "header" }, ...brand());
  if (panel) {
    header.append(el("span", { class: "spacer" }),
      toolButton("openScouty", "home", t("actionOpenScouty"), () => onAction("openScouty")),
      toolButton("sendFeedback", "messageSquare", t("feedbackButton"), () => onAction("sendFeedback")));
    if (look) header.append(toolButton("minimizePanel", "minimize", t("minimizeButton"), look.toggle));
    header.append(toolButton("hidePanel", "x", t("actionClose"), () => onAction("hidePanel")));
  }
  // The plan panel keeps its actions in a bar at the bottom, as the popup's plan screen; a capture card
  // shows them under its message, as the popup's one-column screens.
  const actions = buttons.length > 0 && el("div", { class: panel ? "actions actions--bar" : "actions" }, ...buttons);
  // The pattern lies under the whole card, as the popup's: it stays put while the body scrolls.
  return el("div", { class: "card", "data-view": view.kind },
    watermarkSvg(),
    header,
    el("div", { class: "body" },
      message,
      ...groups,
      !panel && actions,
      view.hint !== null && el("p", { class: "text", id: "action-hint" }, view.hint),
    ),
    panel && actions,
  );
}

export type Overlay = { host: HTMLElement; update(state: UiState): void; remove(): void };

/**
 * Below this page width (CSS px) the panel cannot stand beside LinkedIn's profile column (1128 px
 * centred, its main column 804 px) without covering it: it starts small there.
 */
export const NARROW_PAGE_PX = 1220;

/** Whether the panel starts small on a page this wide (CSS px; unknown: whole). */
export function startsSmall(pageWidth: number | undefined): boolean {
  return (pageWidth ?? NARROW_PAGE_PX) < NARROW_PAGE_PX;
}

/** Mounts the overlay: one host on <html>, a closed shadow root, all styles inside it. */
export function mountOverlay(doc: Document, onAction: OnAction, theme?: "light" | "dark"): Overlay {
  // One overlay per page: one left by an earlier copy of the extension (reloaded or updated) goes.
  for (const stale of doc.querySelectorAll(HOST_TAG)) stale.remove();
  const host = doc.createElement(HOST_TAG);
  host.setAttribute("role", "region");
  host.setAttribute("aria-label", t("overlayRegion"));
  if (theme) host.setAttribute("data-theme", theme);
  const root = host.attachShadow({ mode: "closed" });
  const style = doc.createElement("style");
  style.textContent = `${tokensCss}\n${overlayCss}`;
  const slot = doc.createElement("div");
  root.append(style, slot);
  doc.documentElement.append(host);
  // Small or whole is the user's choice on this page; it stays while the panel is redrawn. On a page too
  // narrow for the panel beside the profile, it starts small (the whole plan is one click away).
  let last: UiState | null = null;
  let lastJson = "";
  // Only reader/interactions.ts may focus or scroll (store policy, test/static), so a redraw cannot
  // put back focus or scroll: it is kept rare instead. The same state is never redrawn (update), the
  // panel asks again at most once a minute, and a change in Scouty redraws once.
  const draw = (state: UiState): void => {
    slot.replaceChildren(renderOverlay(viewFor(state), onAction, look));
  };
  // Until the user picks small or whole, the window's width decides, also when it is resized.
  let chosen = false;
  const look: PanelLook = { mini: startsSmall(doc.defaultView?.innerWidth), copied: new Set(), toggle: () => {
    chosen = true;
    look.mini = !look.mini;
    if (last) draw(last);
  } };
  const onResize = (): void => {
    if (chosen) return;
    const mini = startsSmall(doc.defaultView?.innerWidth);
    if (mini === look.mini) return;
    look.mini = mini;
    if (last) draw(last);
  };
  doc.defaultView?.addEventListener("resize", onResize);
  return {
    host,
    update(state) {
      // The same state again (the panel asks every few seconds): nothing to redraw, so "Copied" and
      // where the reader had scrolled to in the panel stay.
      const json = JSON.stringify(state);
      if (json === lastJson && slot.firstChild) return;
      last = state;
      lastJson = json;
      draw(state);
    },
    remove() {
      doc.defaultView?.removeEventListener("resize", onResize);
      host.remove();
    },
  };
}

/**
 * How often the overlay asks for the state again while it shows "You're offline", or "Scouty isn't
 * answering" while sending (deviation 8).
 */
export const OFFLINE_RECHECK_MS = 15_000;

/**
 * While the plan panel is on screen it asks for its plan again this often, as a backstop, and at once
 * when its tab comes back into view. A step ticked or a text edited in Scouty reaches it at once
 * without this: the app tells the extension (app-bridge, "linkedin-plan-changed"), which redraws the
 * panel. A plan being written is asked for every OFFLINE_RECHECK_MS (offlineRecheck). Before
 * 2026-12-20 this was 5 s: about 720 requests an hour for a tab left open.
 */
export const PANEL_REFRESH_MS = 60_000;

/** How often the overlay compares the page's profile with the one it shows (no network: the address only). */
export const PROFILE_WATCH_MS = 1_000;

type Timers = { set: (fn: () => void, ms: number) => unknown; clear: (id: unknown) => void };
const realTimers: Timers = { set: (fn, ms) => setInterval(fn, ms), clear: (id) => clearInterval(id as ReturnType<typeof setInterval>) };

/**
 * While the overlay shows "You're offline", or "Scouty isn't answering" while sending, asks for the
 * state every OFFLINE_RECHECK_MS: each ask wakes the background and lets it try sending again once
 * its wait is over (retryIfDue). Any other state (the create form of "Scouty isn't answering"
 * included: nothing waits to be sent), or none, stops asking. Returns the function to call with
 * every state shown.
 */
export function offlineRecheck(ask: () => void, timers: Timers = realTimers): (state: UiState | null) => void {
  let timer: unknown = null;
  return (state) => {
    // Also while the app writes the plan (extension coach v1): the panel asks until the plan is there.
    const offline = state?.kind === "offline" || (state?.kind === "notAnswering" && state.sending) || (state?.kind === "insights" && runInFlight(state.coach));
    if (offline && timer === null) timer = timers.set(ask, OFFLINE_RECHECK_MS);
    if (!offline && timer !== null) {
      timers.clear(timer);
      timer = null;
    }
  };
}

/**
 * Starts the overlay in this document: asks the background for its screen and redraws on every
 * message. An answer of null to overlay:hello (the first ask or a recheck) means the background no
 * longer shows a capture screen in this tab, for example after it restarted with nothing to show
 * here: the overlay removes itself instead of keeping a stale screen whose buttons would do nothing
 * (deviation 28). A failed ask (no answer at all) leaves the screen as it is.
 */
export function startOverlay(doc: Document = document, timers: Timers = realTimers): void {
  const scope = globalThis as unknown as { __scoutyOverlay?: boolean; __scoutyReshow?: () => void };
  // Injected again ("Show next to the profile", src/background/index.ts openPanel): the panel the page
  // may have removed is drawn anew with the state that follows.
  if (scope.__scoutyOverlay) {
    scope.__scoutyReshow?.();
    return;
  }
  scope.__scoutyOverlay = true;
  let overlay: Overlay | null = null;
  let reshow = false;
  scope.__scoutyReshow = () => { reshow = true; };
  // The plan panel looks again while it is on screen (PANEL_REFRESH_MS, and when its tab is back in view).
  let shownKind: UiState["kind"] | null = null;
  let panelTimer: unknown = null;
  const lookAgain = (): void => {
    if (orphaned || shownKind !== "insights" || !overlay?.host.isConnected || doc.visibilityState === "hidden") return;
    hello();
  };
  // The profile the plan panel was drawn for (2026-12-20). LinkedIn changes page without loading one,
  // and the background is not told when the tab leaves the profile pages: the overlay watches the
  // address itself and, once it names another profile or none, takes the plan down and asks again.
  const profileNow = (): string | null => slugFromPath(doc.location?.pathname ?? "");
  let shownProfile: string | null = null;
  let watchTimer: unknown = null;
  const watchProfile = (): void => {
    if (orphaned || shownKind !== "insights" || profileNow() === shownProfile) return;
    overlay?.remove();
    overlay = null;
    panelLooks(null);
    hello();
  };
  const panelLooks = (state: UiState | null): void => {
    shownKind = state?.kind ?? null;
    if (shownKind === "insights") shownProfile = profileNow();
    if (shownKind === "insights" && panelTimer === null) {
      panelTimer = timers.set(lookAgain, PANEL_REFRESH_MS);
      watchTimer = timers.set(watchProfile, PROFILE_WATCH_MS);
    }
    if (shownKind !== "insights" && panelTimer !== null) {
      timers.clear(panelTimer);
      timers.clear(watchTimer);
      panelTimer = null;
      watchTimer = null;
    }
  };
  doc.addEventListener("visibilitychange", lookAgain);
  doc.defaultView?.addEventListener("focus", lookAgain);
  let orphaned = false;
  // After the extension is reloaded or updated this script is cut off: sendMessage then throws at
  // once ("Extension context invalidated") instead of rejecting. The overlay leaves the page quietly;
  // the new copy of the extension shows its own.
  const leave = (): undefined => {
    orphaned = true;
    recheck(null);
    panelLooks(null);
    overlay?.remove();
    overlay = null;
    return undefined;
  };
  /** The background's answer, or undefined when the ask failed (no answer). */
  const send = (message: Message): Promise<unknown> => {
    if (orphaned) return Promise.resolve(undefined);
    try {
      return ext.runtime.sendMessage(message).catch((error: unknown) => (cutOff(error) ? leave() : undefined));
    } catch (error) {
      return Promise.resolve(cutOff(error) ? leave() : undefined);
    }
  };
  const onAction = (action: UiAction, arg?: string): void | Promise<boolean> => {
    // Copying stays in the page: the words are written to the clipboard from the click and sent nowhere.
    if (action === "copyText") return copyToClipboard(arg ?? "");
    void send({ type: "ui:action", action, tabId: null });
  };
  const hello = (): void => {
    // An answer to an ask made on another profile's page is dropped: the page has moved on since.
    const askedOn = profileNow();
    void send({ type: "overlay:hello" }).then((answer) => {
      if (answer === undefined || orphaned) return;
      const state = (answer as UiState | null) ?? null;
      if (state?.kind === "insights" && profileNow() !== askedOn) return;
      show(state);
    });
  };
  const recheck = offlineRecheck(hello, timers);
  const show = (state: UiState | null): void => {
    recheck(state);
    panelLooks(state);
    if (!state) {
      overlay?.remove();
      overlay = null;
      return;
    }
    // A page that removed the panel (as a site may) keeps it removed, as before; once the user asks
    // to show it again, a new one is drawn (the old host is gone for good).
    if (overlay && !overlay.host.isConnected && reshow) overlay = null;
    reshow = false;
    overlay ??= mountOverlay(doc, onAction);
    overlay.update(state);
  };
  ext.runtime.onMessage.addListener((message: Message) => {
    if (orphaned) return undefined;
    if (message?.type === "overlay:state") show(message.state as UiState);
    if (message?.type === "overlay:remove") show(null);
    return undefined;
  });
  hello();
}

if (__SCOUTY_ENTRY__) startOverlay();
