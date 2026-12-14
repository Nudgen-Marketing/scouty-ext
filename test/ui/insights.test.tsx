// Extension coach v1 (docs/FEATURES-v0.2.md): the plan screen in the popup and as the panel on the page.
import axe from "axe-core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SAMPLE_COACH } from "../../gallery/samples";
import type { CoachView } from "../../src/insights-protocol";
import { mountOverlay, renderOverlay } from "../../src/overlay/overlay";
import { PopupView } from "../../src/popup/PopupView";
import type { UiState } from "../../src/ui/state";
import { signalDate, viewFor } from "../../src/ui/view";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const state = (coach: Partial<CoachView> = {}, over: { panel?: boolean; startFailed?: boolean } = {}): UiState =>
  ({ kind: "insights", workspace: "W", panel: false, coach: { ...SAMPLE_COACH, ...coach }, ...over });
const audit = async (node: Element): Promise<string[]> =>
  (await axe.run(node, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);

let root: Root | null = null;
let container: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
});
function mount(s: UiState, onAction = vi.fn()): HTMLElement {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(<PopupView view={viewFor(s)} onAction={onAction} />));
  return container;
}

describe("the coach view model", () => {
  it("why now comes first, then the fit, then the plan; nothing about the team or what changed", () => {
    expect(viewFor(state()).sections.map((s) => s.id)).toEqual(["timing", "fit", "plan"]);
  });

  it("why now: every line dated, a month alone when only the month is known", () => {
    const timing = viewFor(state()).sections[0]!;
    expect(timing.heading).toBe("Why reach out now");
    expect(timing.items.map((i) => i.note)).toEqual([`${signalDate("2026-10")} · New leaders review their tools`, signalDate("2026-12-11")]);
    expect(signalDate("2026-10")).toBe("Oct 2026");
    expect(signalDate("2026-12-11")).toBe("Dec 11, 2026");
    // No signal, no group.
    expect(viewFor(state({ timing: [] })).sections.map((s) => s.id)).toEqual(["fit", "plan"]);
  });

  it("the fit is the app's level and reason, then its matches; unclear shows no group", () => {
    const fit = viewFor(state()).sections[1]!;
    expect(fit.items.map((i) => [i.text, i.note])).toEqual([["Strong fit", SAMPLE_COACH.fit!.reason], ["Leads a team of eight sales reps", null], ["Writes about outbound tooling", null]]);
    expect(viewFor(state({ fit: { level: "unclear", reason: "", matches: [] } })).sections.map((s) => s.id)).toEqual(["timing", "plan"]);
  });

  it("the plan: done steps are marked (ticking stays in the app), the next step is marked, Copy only on steps with words to send", () => {
    const plan = viewFor(state()).sections[2]!;
    expect(plan.heading).toBe("Plan · 1 of 3 done");
    expect(plan.items.map((i) => i.step)).toEqual([{ done: true, next: false }, { done: false, next: true }, { done: false, next: false }]);
    expect(plan.items[0]!.note).toBe("Done");
    expect(plan.items.map((i) => i.copy?.text ?? null)).toEqual([null, null, SAMPLE_COACH.plan!.steps[2]!.text]);
  });

  it("while the app writes the plan: one line, working; a failed run offers Try again; no plan yet offers Write the plan", () => {
    const writing = viewFor(state({ run: { status: "writing", message: null }, plan: null }));
    expect(writing.body).toEqual(["Scouty is writing the plan. This takes about a minute."]);
    expect(writing.working).toBe(true);
    expect(writing.sections).toEqual([]);
    const failed = viewFor(state({ run: { status: "failed", message: "Couldn't write the plan. Try again: what you captured is kept." }, plan: null }));
    expect(failed.primary).toMatchObject({ id: "startPlan", label: "Try again" });
    const none = viewFor(state({ plan: null, timing: [], fit: null }));
    expect(none.body).toEqual(["Scouty hasn't written a plan for this person yet."]);
    expect(none.primary).toMatchObject({ id: "startPlan", label: "Write the plan" });
    const spent = viewFor(state({ plan: null, canStart: false }));
    expect(spent.primary!.disabled).toBe(true);
    expect(spent.hint).toBe("No plans left for now. Try again later.");
  });

  it("a withheld plan sends the user to the app to confirm the person", () => {
    const view = viewFor(state({ planWithheld: true }));
    expect(view.body).toEqual(["Open Scouty to confirm this is the right person."]);
    expect(view.primary).toMatchObject({ id: "openAnalysis" });
    expect(view.sections).toEqual([]);
  });

  it("in the popup it opens on the page; on the page it closes; a failed start is said", () => {
    expect(viewFor(state()).primary).toMatchObject({ id: "showPanel" });
    expect(viewFor(state({}, { panel: true })).secondary).toMatchObject({ id: "hidePanel", label: "Close" });
    expect(viewFor(state({}, { startFailed: true })).footer).toBe("Couldn't reach Scouty. Try again.");
  });

  it("the quick check: the app's level as the title, its reason and matches; Capture or Not now", () => {
    const view = viewFor({ kind: "quickResult", workspace: "W", fit: { level: "weak", reason: "Nothing points to a buying role.", matches: [] }, capturesLeft: 3 });
    expect(view.title).toBe("Probably not a fit");
    expect(view.sections[0]!.items.map((i) => [i.text, i.note])).toEqual([["Weak fit", "Nothing points to a buying role."]]);
    expect([view.primary!.id, view.secondary!.id]).toEqual(["capture", "dismiss"]);
  });
});

describe("the popup", () => {
  it("Copy hands the words to the renderer, not the background; no tick buttons; axe", async () => {
    const onAction = vi.fn();
    const node = mount(state(), onAction);
    expect(node.querySelectorAll("[data-action='toggleStep']")).toHaveLength(0);
    const copy = node.querySelector<HTMLButtonElement>("[data-action='copyText']")!;
    act(() => copy.click());
    expect(onAction.mock.calls).toEqual([["copyText", SAMPLE_COACH.plan!.steps[2]!.text]]);
    expect(copy.textContent).toBe("Copied");
    expect(node.querySelector("[data-next='true']")!.textContent).toContain("React to the post about hiring");
    expect(await audit(node)).toEqual([]);
  });
});

describe("the panel on the page", () => {
  it("draws the same groups on the right, with Copy; axe", async () => {
    const onAction = vi.fn();
    const card = renderOverlay(viewFor(state({}, { panel: true })), onAction);
    expect(card.getAttribute("data-view")).toBe("insights");
    expect([...card.querySelectorAll("[data-section]")].map((s) => s.getAttribute("data-section"))).toEqual(["timing", "fit", "plan"]);
    const copy = card.querySelector<HTMLButtonElement>("[data-action='copyText']")!;
    copy.click();
    expect(onAction.mock.calls).toEqual([["copyText", SAMPLE_COACH.plan!.steps[2]!.text]]);
    expect(copy.textContent).toBe("Copied");
    expect([...card.querySelectorAll(".actions button")].map((b) => b.textContent)).toEqual(["Open in Scouty", "Close", "Capture again"]);
    document.body.append(card);
    expect(await audit(card)).toEqual([]);
    card.remove();
  });

  it("mounts in a closed shadow root like the capture overlay", () => {
    const overlay = mountOverlay(document, () => undefined);
    overlay.update(state({}, { panel: true }));
    expect(overlay.host.shadowRoot).toBeNull();
    overlay.remove();
  });
});
