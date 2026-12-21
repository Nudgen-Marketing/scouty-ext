// Extension coach v1 (docs/FEATURES-v0.2.md): the plan screen in the popup and as the panel on the page.
import axe from "axe-core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SAMPLE_COACH } from "../../gallery/samples";
import type { CoachView } from "../../src/insights-protocol";
import { mountOverlay, NARROW_PAGE_PX, renderOverlay, startsSmall } from "../../src/overlay/overlay";
import { COLUMN_ROOM, PopupView, WIDE_ROOM } from "../../src/popup/PopupView";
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
/** Lets the copy answer (a promise) land before the label is read. */
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

function mount(s: UiState, onAction = vi.fn(), room: number | null = null): HTMLElement {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(<PopupView view={viewFor(s)} onAction={onAction} room={room} />));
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

  it("the quick check: the app's level as the title, its reason and matches, in words of its own (a first look, never the analysis's \"Weak fit\"); Capture or Not now", () => {
    const view = viewFor({ kind: "quickResult", workspace: "W", fit: { level: "weak", reason: "Nothing points to a buying role.", matches: [] }, capturesLeft: 3 });
    expect(view.title).toBe("Probably not a fit");
    expect(view.body).toEqual(["A first look from the top of the profile; capture it for the full analysis and a plan."]);
    expect(view.sections[0]!.heading).toBe("First look at the fit");
    expect(view.sections[0]!.items.map((i) => [i.text, i.note])).toEqual([["Likely not a fit", "Nothing points to a buying role."]]);
    expect([view.primary!.id, view.secondary!.id]).toEqual(["capture", "dismiss"]);
  });

  it("the quick check names the person read, with the fit as a tag beside the name (2026-12-19)", () => {
    const view = viewFor({ kind: "quickResult", workspace: "W", capturesLeft: 3, fit: { level: "strong", reason: "Leads sales.", matches: ["Leads a team"] }, person: { name: "Rick Kumar", headline: "Co-Founder, Saola" } });
    expect(view.title).toBe("Rick Kumar");
    expect(view.initials).toBe("RK");
    expect(view.person).toEqual({ headline: "Co-Founder, Saola", fit: { label: "Likely strong fit", tone: "good" } });
    expect(view.sections[0]!.items.map((i) => i.text)).toEqual(["Likely strong fit", "Leads a team"]);
    // The full analysis keeps its own words (2026-12-20).
    expect(viewFor(state()).person!.fit!.label).toBe("Strong fit");
  });

  it("no offer known: says Scouty read the profile but can't judge without what you sell, and offers to add the website (2026-12-19)", () => {
    const view = viewFor({ kind: "quickResult", workspace: "W", capturesLeft: 3, why: "noOffer", person: { name: "Rick Kumar", headline: "Co-Founder, Saola" },
      fit: { level: "unclear", reason: "Scouty doesn't know your offer yet. Add your website in Scouty, then check again.", matches: [] } });
    expect(view.title).toBe("Rick Kumar");
    expect(view.person).toEqual({ headline: "Co-Founder, Saola", fit: null });
    expect(view.body).toEqual([
      "Scouty read this profile, but it doesn't know what you sell yet, so it can't judge the fit.",
      "Add your website in Scouty once, then check again. Capturing works without it.",
    ]);
    expect(view.sections).toEqual([]);
    expect(view.primary).toMatchObject({ id: "addWebsite", label: "Add your website in Scouty", icon: "external" });
    expect(view.secondary).toMatchObject({ id: "capture", label: "Capture" });
    expect(view.links.map((l) => l.id)).toEqual(["quickCheck", "dismiss"]);
    // Off a profile, Capture and Check again are disabled; adding the website is not.
    const off = viewFor({ kind: "quickResult", workspace: "W", capturesLeft: 3, why: "noOffer", fit: { level: "unclear", reason: "", matches: [] }, onProfile: false } as UiState);
    expect(off.primary!.disabled).toBeFalsy();
    expect(off.secondary!.disabled).toBe(true);
  });

  it("nothing on the page to judge: says so, and that a capture reads the whole profile (2026-12-19)", () => {
    const view = viewFor({ kind: "quickResult", workspace: "W", capturesLeft: null, why: "emptyProfile", person: { name: null, headline: null }, fit: { level: "unclear", reason: "Too little on this profile to tell.", matches: [] } });
    expect(view.title).toBe("Not enough to tell yet");
    expect(view.body).toEqual(["There is too little at the top of this profile to judge. A capture reads the whole profile."]);
    expect(view.person).toBeNull();
    expect(view.primary!.id).toBe("capture");
  });
});

describe("the popup", () => {
  it("Copy hands the words to the renderer, not the background; no tick buttons; axe", async () => {
    const onAction = vi.fn();
    const node = mount(state(), onAction);
    expect(node.querySelectorAll("[data-action='toggleStep']")).toHaveLength(0);
    const copy = node.querySelector<HTMLButtonElement>("[data-action='copyText']")!;
    // The words Copy writes are on screen, in full, in the same step, before they are copied (2026-12-20).
    expect(copy.closest("li")!.querySelector("[data-slot='quote']")!.textContent).toBe(SAMPLE_COACH.plan!.steps[2]!.text);
    expect(node.querySelectorAll("[data-slot='quote']")).toHaveLength(1);
    act(() => copy.click());
    await settle();
    expect(onAction.mock.calls).toEqual([["copyText", SAMPLE_COACH.plan!.steps[2]!.text]]);
    expect(copy.textContent).toBe("Copied");
    expect(node.querySelector("[data-next='true']")!.textContent).toContain("React to the post about hiring");
    expect(await audit(node)).toEqual([]);
  });
});

describe("a copy the browser refused (2026-12-20)", () => {
  it("never says Copied: the button says it couldn't, and the words are selected for the keyboard, in the popup and the panel", async () => {
    const node = mount(state(), vi.fn(async () => false));
    const copy = node.querySelector<HTMLButtonElement>("[data-action='copyText']")!;
    act(() => copy.click());
    await settle();
    expect(copy.textContent).toBe("Couldn't copy");
    expect(document.getSelection()!.toString()).toBe(SAMPLE_COACH.plan!.steps[2]!.text);
    const look = { mini: false, toggle: () => undefined, copied: new Set<string>() };
    const card = renderOverlay(viewFor(state({}, { panel: true })), async () => false, look);
    document.body.append(card);
    const inPanel = card.querySelector<HTMLButtonElement>("[data-action='copyText']")!;
    inPanel.click();
    await settle();
    expect(inPanel.textContent).toBe("Couldn't copy");
    expect(look.copied.size).toBe(0);
    card.remove();
  });
});

describe("writing the plan again (app 2026-12-20)", () => {
  // Several popups in one test: each goes before the next (the afterEach removes only the last).
  const unmount = () => { act(() => root?.unmount()); container?.remove(); container = null; };
  it("says why at the top of the plan and offers Update the plan, in the popup and the panel; nothing without refresh", () => {
    for (const [refresh, words] of [["newVersion", "Scouty can now add dated reasons to reach out"], ["changed", "Something changed since this plan was written"]] as const) {
      const onAction = vi.fn();
      const node = mount(state({ refresh }), onAction);
      const notice = node.querySelector("[data-section='plan'] [data-slot='plan-notice']")!;
      expect(notice.textContent).toContain(words);
      act(() => notice.querySelector<HTMLButtonElement>("[data-action='startPlan']")!.click());
      expect(onAction.mock.calls).toEqual([["startPlan"]]);
      const panelAction = vi.fn();
      const card = renderOverlay(viewFor(state({ refresh }, { panel: true })), panelAction);
      const inPanel = card.querySelector("[data-section='plan'] [data-slot='plan-notice']")!;
      expect(inPanel.textContent).toContain(words);
      inPanel.querySelector<HTMLButtonElement>("[data-action='startPlan']")!.click();
      expect(panelAction.mock.calls).toEqual([["startPlan"]]);
      unmount();
    }
    expect(mount(state(), vi.fn()).querySelector("[data-slot='plan-notice']")).toBeNull();
  });
  it("with no analyses left, says so instead of offering the button", () => {
    const notice = mount(state({ refresh: "newVersion", canStart: false }), vi.fn()).querySelector("[data-slot='plan-notice']")!;
    expect(notice.textContent).toContain("No plans left for now");
    expect(notice.querySelector("[data-action='startPlan']")).toBeNull();
  });
});

describe("a plan from a capture that stopped early (app 2026-12-21)", () => {
  const unmount = () => { act(() => root?.unmount()); container?.remove(); container = null; };
  it("says what was not read at the top of the plan, with Capture again, in the popup and the panel; not twice", async () => {
    const onAction = vi.fn();
    const node = mount(state({ gaps: ["posts", "comments"] }), onAction);
    const notice = node.querySelector("[data-section='plan'] [data-slot='plan-notice']")!;
    expect(notice.textContent).toContain("Written from a capture that stopped early: Scouty couldn't read their posts and their comments. Capture again to fill the gaps.");
    // Capture again sits in the notice, not also among the links under the person.
    expect(node.querySelectorAll("[data-action='captureAgain']")).toHaveLength(1);
    act(() => notice.querySelector<HTMLButtonElement>("[data-action='captureAgain']")!.click());
    expect(onAction.mock.calls).toEqual([["captureAgain"]]);
    expect(await audit(node)).toEqual([]);
    unmount();
    const panelAction = vi.fn();
    const card = renderOverlay(viewFor(state({ gaps: ["posts", "comments", "reactions"] }, { panel: true })), panelAction);
    const inPanel = card.querySelector("[data-section='plan'] [data-slot='plan-notice']")!;
    expect(inPanel.textContent).toContain("their posts, their comments and their reactions");
    inPanel.querySelector<HTMLButtonElement>("[data-action='captureAgain']")!.click();
    expect(panelAction.mock.calls).toEqual([["captureAgain"]]);
  });
  it("names nothing when the app names nothing; an out-of-date plan asks to write it again instead", () => {
    expect(mount(state({ gaps: [] }), vi.fn()).querySelector("[data-slot='plan-notice']")!.textContent).toContain("part of the profile wasn't read");
    unmount();
    const changed = mount(state({ gaps: ["posts"], refresh: "changed" }), vi.fn());
    expect(changed.querySelector("[data-slot='plan-notice']")!.textContent).toContain("Something changed since this plan was written");
    expect(changed.querySelector("[data-slot='plan-notice'] [data-action='startPlan']")).not.toBeNull();
    expect(changed.querySelectorAll("[data-action='captureAgain']")).toHaveLength(1);
  });
});

describe("the panel on the page", () => {
  it("draws the same groups on the right, with Copy; axe", async () => {
    const onAction = vi.fn();
    const card = renderOverlay(viewFor(state({}, { panel: true })), onAction);
    expect(card.getAttribute("data-view")).toBe("insights");
    expect([...card.querySelectorAll("[data-section]")].map((s) => s.getAttribute("data-section"))).toEqual(["timing", "fit", "plan"]);
    const copy = card.querySelector<HTMLButtonElement>("[data-action='copyText']")!;
    expect(copy.closest("li")!.querySelector("[data-slot='quote']")!.textContent).toBe(SAMPLE_COACH.plan!.steps[2]!.text);
    expect(card.querySelectorAll("[data-slot='quote']")).toHaveLength(1);
    copy.click();
    await settle();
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

// Redesign 2026-12-17 (design canvas "Scouty extension: thiết kế lại popup và panel", page "Bản chốt"):
// the header's buttons, one icon per kind of step, the person's initials, and a panel that can be made small.
describe("the redesign", () => {
  it("each plan step carries its kind's icon and hue, the plan its counts, the screen the person's initials", () => {
    const view = viewFor(state());
    const plan = view.sections.find((s) => s.id === "plan")!;
    expect(plan.items.map((i) => i.look)).toEqual([{ icon: "userSearch", hue: "violet" }, { icon: "heart", hue: "rose" }, { icon: "send", hue: "teal" }]);
    expect(plan.progress).toEqual({ done: 1, total: 3 });
    expect(view.sections.find((s) => s.id === "timing")!.items.every((i) => i.look?.hue === "amber")).toBe(true);
    expect(view.sections.find((s) => s.id === "fit")!.items.every((i) => i.look === null)).toBe(true);
    expect(view.initials).toBe("SP");
    expect(viewFor(state({ person: null })).initials).toBeNull();
    expect(viewFor({ kind: "ready", slug: "s", workspace: "W", capturesLeft: 3 }).initials).toBeNull();
  });

  it("the popup header offers Open Scouty, Send feedback and Report a problem, named and sent as actions", () => {
    const onAction = vi.fn();
    const node = mount(state(), onAction);
    const header = node.querySelector("header")!;
    const named = [...header.querySelectorAll<HTMLButtonElement>("button")].map((b) => [b.getAttribute("data-action"), b.getAttribute("aria-label"), b.getAttribute("title")]);
    expect(named).toEqual([
      ["openScouty", "Open Scouty", "Open Scouty"],
      ["sendFeedback", "Send feedback", "Send feedback"],
      ["reportProblem", "Report a problem", "Report a problem"],
      ["openSettings", "Settings", "Settings"],
    ]);
    for (const id of ["openScouty", "sendFeedback", "reportProblem"]) act(() => header.querySelector<HTMLButtonElement>(`[data-action='${id}']`)!.click());
    expect(onAction.mock.calls.map((c) => c[0])).toEqual(["openScouty", "sendFeedback", "reportProblem"]);
    // One tile per step, with a check on the done one; the initials beside the name.
    expect(node.querySelectorAll("[data-section='plan'] [data-slot='tile']")).toHaveLength(3);
    expect(node.querySelector("[data-done='true'] [data-slot='tile'] svg + span")).not.toBeNull();
    expect(node.querySelector("[data-slot='avatar']")!.textContent).toBe("SP");
    // The app's look (2026-12-21): no pattern on the ground, the main action in the app's --primary.
    expect(node.querySelector("[data-slot='watermark']")).toBeNull();
    expect(node.querySelector("[data-primary='true']")!.className).toContain("bg-primary");
  });

  it("a plan is two columns, 800 px: the person with the headline and the fit tag, why now with its date, the fit, today's captures, the plan, the actions in a bar; axe", async () => {
    const node = mount({ ...state(), capturesLeft: 38 } as UiState);
    const frame = node.querySelector("[data-view]")!;
    expect(frame.getAttribute("data-layout")).toBe("wide");
    expect(frame.className).toContain("w-[800px]");
    const message = node.querySelector("[data-slot='message']")!;
    expect(message.querySelector("h1")!.textContent).toBe("Synthetic Person");
    expect(message.querySelector("[data-slot='fit']")!.textContent).toBe("Strong fit");
    expect(message.querySelector("[data-slot='headline']")!.textContent).toBe("Head of Sales at Example Software");
    // The date is the tag beside the words, and is not said twice.
    const timing = node.querySelector("[data-section='timing']")!;
    expect([...timing.querySelectorAll("[data-slot='date']")].map((d) => d.textContent)).toEqual([signalDate("2026-10"), signalDate("2026-12-11")]);
    expect(timing.textContent).toContain("New leaders review their tools");
    expect(timing.textContent!.split(signalDate("2026-10")).length).toBe(2);
    // The fit card holds the reason and the matches; the level is the tag.
    const fit = node.querySelector("[data-section='fit']")!;
    expect(fit.textContent).toContain(SAMPLE_COACH.fit!.reason);
    expect(fit.textContent).toContain("Leads a team of eight sales reps");
    expect(fit.textContent).not.toContain("Strong fit");
    expect(node.querySelector("[data-slot='quota']")!.textContent).toBe("38 captures left todayCapture again");
    expect(node.querySelector("[data-slot='plan-count']")!.textContent).toBe("1 of 3 done");
    expect(node.querySelector("[data-section='plan']")!.getAttribute("aria-label")).toBe("Plan · 1 of 3 done");
    const bar = node.querySelector("[data-slot='actions']")!;
    expect([...bar.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Show next to the profile", "Open in Scouty"]);
    expect(bar.closest("main")).not.toBeNull();
    expect(await audit(node)).toEqual([]);
  });

  it("the popup stays inside a narrow browser window: the plan in one column below 1000 px, every screen 400 px below 760 px; axe", async () => {
    expect([WIDE_ROOM, COLUMN_ROOM]).toEqual([1000, 760]);
    const sizes: [number, string, string][] = [];
    for (const room of [1280, 999, 759]) {
      const node = mount({ ...state(), capturesLeft: 38 } as UiState, vi.fn(), room);
      const frame = node.querySelector("[data-view]")!;
      sizes.push([room, frame.getAttribute("data-layout")!, frame.className.match(/w-\[(\d+)px\]/)![1]!]);
      // In one column too: the person with the fit tag and the headline, the fit's reasons, today's captures, the plan, the actions.
      expect(node.querySelector("[data-slot='fit']")!.textContent).toBe("Strong fit");
      expect(node.querySelector("[data-slot='headline']")!.textContent).toBe("Head of Sales at Example Software");
      expect(node.querySelector("[data-section='fit']")!.textContent).not.toContain("Strong fit");
      expect(node.querySelector("[data-slot='quota']")!.textContent).toBe("38 captures left todayCapture again");
      expect(node.querySelector("[data-slot='plan-count']")!.textContent).toBe("1 of 3 done");
      expect([...node.querySelectorAll("[data-slot='actions'] button")].map((b) => b.textContent)).toEqual(["Show next to the profile", "Open in Scouty"]);
      if (room === 759) expect(await audit(node)).toEqual([]);
      act(() => root?.unmount());
      container?.remove();
    }
    expect(sizes).toEqual([[1280, "wide", "800"], [999, "column", "560"], [759, "column", "400"]]);
    const off = mount({ kind: "notOnProfile", workspace: "W" }, vi.fn(), 700).querySelector("[data-view]")!;
    expect(off.className).toContain("w-[400px]");
  });

  it("every other screen is one column, 560 px: a plan being written, Capture, the quick check, off a profile, signed out", () => {
    const others: UiState[] = [
      state({ plan: null }),
      { kind: "ready", slug: "s", workspace: "W", capturesLeft: 3 },
      { kind: "quickResult", workspace: "W", capturesLeft: 3, fit: { level: "some", reason: "Their role matches.", matches: [] } },
      { kind: "notOnProfile", workspace: "W" },
      { kind: "signedOut" },
    ];
    for (const s of others) {
      const frame = mount(s).querySelector("[data-view]")!;
      expect([s.kind, frame.getAttribute("data-layout")]).toEqual([s.kind, "column"]);
      expect(frame.className).toContain("w-[560px]");
      act(() => root?.unmount());
      container?.remove();
    }
    // The headline, the fit tag and the captures left are for the plan screen only.
    expect(viewFor({ kind: "ready", slug: "s", workspace: "W", capturesLeft: 3 }).person).toBeNull();
    expect(viewFor(state()).quota).toBeNull();
    expect(viewFor(state({ fit: { level: "unclear", reason: "", matches: [] } })).person!.fit).toBeNull();
    expect(viewFor(state({ fit: { level: "weak", reason: "", matches: [] } })).person!.fit).toEqual({ label: "Weak fit", tone: "problem" });
  });

  it("the panel's header has Open Scouty, Send feedback, Make smaller and Close; small, it shows the next step with Copy; axe", async () => {
    const onAction = vi.fn();
    const overlay = mountOverlay(document, onAction);
    overlay.update(state({}, { panel: true }));
    // The overlay's shadow root is closed: the test reads the card through a fresh render instead.
    const toggles: boolean[] = [];
    const look = { mini: false, toggle: () => { look.mini = !look.mini; toggles.push(look.mini); } };
    const card = renderOverlay(viewFor(state({}, { panel: true })), onAction, look);
    expect([...card.querySelectorAll(".header button")].map((b) => b.getAttribute("aria-label"))).toEqual(["Open Scouty", "Send feedback", "Make smaller", "Close"]);
    expect(card.querySelector(".header")!.textContent).toBe("Scouty");
    card.querySelector<HTMLButtonElement>("[data-action='sendFeedback']")!.click();
    card.querySelector<HTMLButtonElement>("[data-action='minimizePanel']")!.click();
    expect(onAction.mock.calls.map((c) => c[0])).toEqual(["sendFeedback"]);
    expect(toggles).toEqual([true]);
    const mini = renderOverlay(viewFor(state({}, { panel: true })), onAction, look);
    expect(mini.classList.contains("card--mini")).toBe(true);
    expect([...mini.querySelectorAll(".header button")].map((b) => b.getAttribute("aria-label"))).toEqual(["Open Scouty", "Send feedback", "Show the whole plan", "Close"]);
    // Only the next step, with its Copy; the rest of the plan is one click away.
    expect([...mini.querySelectorAll(".item-text")].map((p) => p.firstChild!.textContent)).toEqual(["React to the post about hiring"]);
    expect(mini.querySelector(".group-title")!.textContent).toBe("Plan");
    expect(mini.querySelector(".plan-count")!.textContent).toBe("1 of 3 done");
    expect(mini.querySelector("[data-section='plan']")!.getAttribute("aria-label")).toBe("Plan · 1 of 3 done");
    // The popup's look: the logo, the app's plain ground (no pattern since 2026-12-21).
    expect(mini.querySelector(".header svg.logo svg.mark")).not.toBeNull();
    expect(mini.querySelector("svg.watermark")).toBeNull();
    document.body.append(mini);
    expect(await audit(mini)).toEqual([]);
    mini.remove();
    mini.querySelector<HTMLButtonElement>("[data-action='expandPanel']")!.click();
    expect(toggles).toEqual([true, false]);
    overlay.remove();
  });

  it("the panel looks like the popup's plan screen: name with the fit tag and headline, dated why-now, the fit's reasons, the actions in a bar", async () => {
    const card = renderOverlay(viewFor(state({}, { panel: true })), () => undefined, { mini: false, toggle: () => undefined });
    expect(card.querySelector(".who .title")!.textContent).toBe("Synthetic Person");
    expect(card.querySelector(".fit-tag")!.textContent).toBe("Strong fit");
    expect(card.querySelector(".headline")!.textContent).toBe("Head of Sales at Example Software");
    expect([...card.querySelectorAll("[data-section='timing'] .date-tag")].map((d) => d.textContent)).toEqual([signalDate("2026-10"), signalDate("2026-12-11")]);
    expect(card.querySelector("[data-section='timing']")!.textContent!.split(signalDate("2026-10")).length).toBe(2);
    const fit = card.querySelector("[data-section='fit']")!;
    expect(fit.textContent).toContain(SAMPLE_COACH.fit!.reason);
    expect([...fit.querySelectorAll(".match")].map((m) => m.textContent)).toEqual(SAMPLE_COACH.fit!.matches);
    // The app's plain ground: no pattern of logos (2026-12-21).
    expect(card.querySelector("svg.watermark")).toBeNull();
    // The bar sits under the scrolling body, as the popup's.
    const bar = card.querySelector(":scope > .actions--bar")!;
    expect([...bar.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Open in Scouty", "Close", "Capture again"]);
    expect(card.querySelector(".body .actions")).toBeNull();
    document.body.append(card);
    expect(await audit(card)).toEqual([]);
    card.remove();
    // A capture card has the same ground and logo; its actions stay under the message.
    const capture = renderOverlay(viewFor({ kind: "capturing", section: "posts", count: 3, cap: 50, loading: false, workspace: "W", steps: [], minutesLeft: 2 } as UiState), () => undefined);
    expect(capture.querySelector("svg.watermark")).toBeNull();
    expect(capture.querySelector(".body .actions [data-action='stop']")).not.toBeNull();
    expect(capture.querySelector(".header")!.textContent).toBe("Scouty");
  });

  it("a page too narrow for the panel beside the profile (under 1220 px) opens it small", () => {
    expect(NARROW_PAGE_PX).toBe(1220);
    expect([1100, 1219, 1220, 1366, 1920].map(startsSmall)).toEqual([true, true, false, false, false]);
    expect(startsSmall(undefined)).toBe(false);
  });

  it("no dated signal, no \"Why reach out now\": not in the popup (two columns or one), not in the panel; the plan and its Copy stay", () => {
    const quiet = state({ timing: [] }, { panel: true });
    expect(viewFor(quiet).sections.map((s) => s.id)).toEqual(["fit", "plan"]);
    for (const room of [1280, 900]) {
      const node = mount(quiet, vi.fn(), room);
      expect(node.querySelector("[data-section='timing']")).toBeNull();
      expect(node.textContent).not.toContain("Why reach out now");
      expect(node.querySelectorAll("[data-section='plan'] [data-action='copyText']").length).toBeGreaterThan(0);
      act(() => root?.unmount());
      container?.remove();
    }
    const card = renderOverlay(viewFor(quiet), () => undefined, { mini: false, toggle: () => undefined });
    expect(card.querySelector("[data-section='timing']")).toBeNull();
    expect(card.querySelectorAll("[data-section='plan'] [data-action='copyText']").length).toBeGreaterThan(0);
  });

  it("Copied stays when the panel is redrawn (it asks for its plan every few seconds), until the page goes", async () => {
    const look = { mini: false, toggle: () => undefined, copied: new Set<string>() };
    const draw = () => renderOverlay(viewFor(state({}, { panel: true })), () => undefined, look);
    const first = draw();
    const copy = first.querySelector<HTMLButtonElement>("[data-section='plan'] [data-action='copyText']")!;
    expect(copy.textContent).toBe("Copy");
    copy.click();
    await settle();
    expect(copy.textContent).toBe("Copied");
    expect(copy.querySelector("svg")).not.toBeNull();
    // Redrawn with the same plan: the same button still says Copied; the others still say Copy.
    const again = draw();
    const buttons = [...again.querySelectorAll("[data-section='plan'] [data-action='copyText']")].map((b) => b.textContent);
    expect(buttons[0]).toBe("Copied");
    expect(buttons.slice(1).every((label) => label === "Copy")).toBe(true);
    // A capture card (no panel choices) keeps nothing.
    expect(renderOverlay(viewFor(state({}, { panel: true })), () => undefined).querySelector("[data-section='plan'] [data-action='copyText']")!.textContent).toBe("Copy");
  });

  it("small, a step with words to send keeps its Copy", async () => {
    const onAction = vi.fn();
    const coach = { ...SAMPLE_COACH, plan: { ...SAMPLE_COACH.plan!, nextStepId: SAMPLE_COACH.plan!.steps[2]!.id } };
    const mini = renderOverlay(viewFor(state(coach, { panel: true })), onAction, { mini: true, toggle: () => undefined });
    const copy = mini.querySelector<HTMLButtonElement>("[data-action='copyText']")!;
    copy.click();
    await settle();
    expect(onAction.mock.calls).toEqual([["copyText", SAMPLE_COACH.plan!.steps[2]!.text]]);
    expect(copy.textContent).toBe("Copied");
  });
});
