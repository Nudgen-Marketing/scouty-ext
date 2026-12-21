// The header's Send feedback and Report a problem (2026-12-19): a form in the popup that sends the
// message to the Scouty team through the app, keeps the words when it cannot, and names the address.
import axe from "axe-core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SAMPLE_COACH } from "../../gallery/samples";
import type { FeedbackResult } from "../../src/feedback-protocol";
import { renderOverlay } from "../../src/overlay/overlay";
import { FeedbackForm, type FeedbackFormProps } from "../../src/popup/FeedbackForm";
import { PopupView } from "../../src/popup/PopupView";
import type { UiState } from "../../src/ui/state";
import { viewFor } from "../../src/ui/view";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
});
function mount(props: Partial<FeedbackFormProps> = {}): { node: HTMLElement; send: ReturnType<typeof vi.fn>; onClose: ReturnType<typeof vi.fn>; copy: ReturnType<typeof vi.fn> } {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const send = vi.fn(async (): Promise<FeedbackResult> => ({ ok: true, replyTo: "tester@example.invalid" }));
  const onClose = vi.fn();
  const copy = vi.fn(async () => true);
  act(() => root!.render(<FeedbackForm kind="feedback" send={send} onClose={onClose} copy={copy} {...props} />));
  return { node: container, send: (props.send as never) ?? send, onClose, copy };
}
const type = (node: HTMLElement, text: string): void => {
  const box = node.querySelector<HTMLTextAreaElement>("textarea")!;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => { setter.call(box, text); box.dispatchEvent(new Event("input", { bubbles: true })); });
};
const button = (node: HTMLElement, action: string) => node.querySelector<HTMLButtonElement>(`[data-action='${action}']`)!;
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

describe("feedback form", () => {
  it("Send waits for words; then sends them trimmed and says who gets the reply", async () => {
    const { node, send, onClose } = mount();
    expect(node.querySelector("h1")!.textContent).toBe("Send feedback");
    expect(button(node, "feedbackSend").disabled).toBe(true);
    type(node, "   ");
    expect(button(node, "feedbackSend").disabled).toBe(true);
    type(node, "  Love the plan beside the profile.  ");
    expect(node.querySelector("[data-slot='feedback-count']")!.textContent).toBe("37 / 2000");
    act(() => button(node, "feedbackSend").click());
    await settle();
    expect(send).toHaveBeenCalledWith("Love the plan beside the profile.", expect.stringMatching(/^[A-Za-z0-9-]{8,64}$/));
    const sent = node.querySelector("[data-slot='feedback']")!;
    expect(sent.getAttribute("data-phase")).toBe("sent");
    expect(sent.textContent).toContain("Thank you, it's sent");
    expect(sent.textContent).toContain("replies to tester@example.invalid");
    act(() => button(node, "feedbackDone").click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Report a problem has its own title, words and placeholder", () => {
    const { node } = mount({ kind: "problem" });
    expect(node.querySelector("h1")!.textContent).toBe("Report a problem");
    expect(node.textContent).toContain("Tell us what happened and what you expected.");
    expect(node.querySelector("textarea")!.getAttribute("placeholder")).toBe("What were you doing, and what went wrong?");
    expect(node.textContent).toContain("Nothing from the profiles you visit.");
  });

  it("not sent: the words stay, the reason and the team's address are shown, both can be copied; Try again keeps the same key", async () => {
    const answers: FeedbackResult[] = [{ ok: false, reason: "offline" }, { ok: false, reason: "failed" }, { ok: true, replyTo: null }];
    const send = vi.fn(async (_message: string, _key: string) => answers.shift()!);
    const { node, copy } = mount({ send });
    type(node, "The panel did not update.");
    act(() => button(node, "feedbackSend").click());
    await settle();
    expect(node.querySelector("[data-slot='feedback-error']")!.textContent).toContain("You seem to be offline");
    expect(node.querySelector("textarea")!.value).toBe("The panel did not update.");
    expect(button(node, "feedbackSend").textContent).toBe("Try again");
    act(() => button(node, "feedbackSend").click());
    await settle();
    expect(node.querySelector("[data-slot='feedback-error']")!.textContent).toContain("write to contact@scouty.to");
    act(() => button(node, "copyAddress").click());
    act(() => button(node, "copyMessage").click());
    expect(copy.mock.calls).toEqual([["contact@scouty.to"], ["The panel did not update."]]);
    // The same words again: the same key (a lost answer is not sent twice).
    expect(send.mock.calls[0]![1]).toBe(send.mock.calls[1]![1]);
    // New words: a new key.
    type(node, "The panel did not update after a tick.");
    act(() => button(node, "feedbackSend").click());
    await settle();
    expect(send.mock.calls[2]![1]).not.toBe(send.mock.calls[1]![1]);
    expect(node.textContent).toContain("replies by email");
  });

  it.each([
    [{ ok: false, reason: "signedOut" } as const, "Connect Scouty to send from here, or write to contact@scouty.to."],
    [{ ok: false, reason: "tooMany" } as const, "Try again in a few minutes, or write to contact@scouty.to."],
    [{ ok: false, reason: "notReady" } as const, "Scouty can't take messages from here yet. Please write to contact@scouty.to."],
  ])("says why: %s", async (result, words) => {
    const { node } = mount({ send: vi.fn(async () => result) });
    type(node, "Hello");
    act(() => button(node, "feedbackSend").click());
    await settle();
    expect(node.querySelector("[data-slot='feedback-error']")!.textContent).toContain(words);
  });

  it("Ctrl+Enter sends; the box is labelled; no accessibility violation", async () => {
    const { node, send } = mount();
    type(node, "Quick note");
    act(() => { node.querySelector("textarea")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true })); });
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
    const { node: fresh } = mount({ kind: "problem" });
    expect(fresh.querySelector("label")!.getAttribute("for")).toBe(fresh.querySelector("textarea")!.id);
    const violations = (await axe.run(fresh, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } })).violations.map((v) => v.id);
    expect(violations).toEqual([]);
  });

  it("in the popup: under the header in place of the screen, one column, the header kept", () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    const plan: UiState = { kind: "insights", workspace: "W", panel: false, coach: SAMPLE_COACH };
    const form = <FeedbackForm kind="problem" send={vi.fn()} onClose={vi.fn()} copy={vi.fn()} />;
    act(() => root!.render(<PopupView view={viewFor(plan)} onAction={vi.fn()} room={1400} feedback={form} />));
    const view = container.querySelector("[data-view]")!;
    expect(view.getAttribute("data-view")).toBe("feedback");
    expect(view.getAttribute("data-layout")).toBe("column");
    expect(view.className).toContain("w-[560px]");
    expect(container.querySelector("header [data-action='reportProblem']")).not.toBeNull();
    expect(container.querySelector("[data-section='plan']")).toBeNull();
    expect(container.querySelector("[data-slot='feedback']")).not.toBeNull();
  });
});

describe("switching smoothly over a plan (2026-12-19)", () => {
  it("Settings or the form over a plan keep the popup 800 px wide, the column centred; without a plan they are 560 px", () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    const settings: UiState = { kind: "settings", name: "N", email: "n@example.invalid", workspace: "W", version: "0.1.0" };
    act(() => root!.render(<PopupView view={viewFor(settings)} onAction={vi.fn()} room={1400} keepWide />));
    const frame = container.querySelector("[data-view]")!;
    expect(frame.className).toContain("w-[800px]");
    expect(frame.getAttribute("data-layout")).toBe("column");
    expect(container.querySelector("main > div")!.className).toContain("max-w-[560px]");
    const form = <FeedbackForm kind="feedback" send={vi.fn()} onClose={vi.fn()} copy={vi.fn()} />;
    const plan: UiState = { kind: "insights", workspace: "W", panel: false, coach: SAMPLE_COACH };
    act(() => root!.render(<PopupView view={viewFor(plan)} onAction={vi.fn()} room={1400} feedback={form} keepWide />));
    expect(container.querySelector("[data-view]")!.className).toContain("w-[800px]");
    expect(container.querySelector("main > div")!.className).toContain("max-w-[560px]");
    // A narrow window, or nothing wide underneath: the usual column.
    act(() => root!.render(<PopupView view={viewFor(settings)} onAction={vi.fn()} room={900} keepWide />));
    expect(container.querySelector("[data-view]")!.className).toContain("w-[560px]");
    act(() => root!.render(<PopupView view={viewFor(settings)} onAction={vi.fn()} room={1400} />));
    expect(container.querySelector("[data-view]")!.className).toContain("w-[560px]");
  });
});

describe("a plan Scouty said changed (2026-12-19)", () => {
  it("says Updating… in the popup and on the panel until the new answer is in", () => {
    const updating: UiState = { kind: "insights", workspace: "W", panel: true, coach: SAMPLE_COACH, updating: true };
    expect(viewFor(updating).sections.find((s) => s.id === "plan")!.progress).toMatchObject({ updating: true });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root!.render(<PopupView view={viewFor(updating)} onAction={vi.fn()} room={1400} />));
    expect(container.querySelector("[data-slot='plan-count']")!.textContent).toBe("Updating…");
    expect(renderOverlay(viewFor(updating), () => undefined, { mini: false, toggle: () => undefined }).querySelector(".plan-count")!.textContent).toBe("Updating…");
    const current: UiState = { ...updating, updating: undefined };
    expect(renderOverlay(viewFor(current), () => undefined, { mini: false, toggle: () => undefined }).querySelector(".plan-count")!.textContent).toMatch(/^\d+ of \d+ done$/);
  });
});

describe("unsent words wait for the next time (2026-12-20)", () => {
  it("comes back with the words left last time, saves each change, forgets them once sent", async () => {
    const save = vi.fn();
    const clear = vi.fn();
    const { node } = mount({ draft: { load: async () => "Left from last time.", save, clear } });
    await settle();
    expect(node.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe("Left from last time.");
    type(node, "Left from last time. And more.");
    expect(save).toHaveBeenLastCalledWith("feedback", "Left from last time. And more.");
    act(() => button(node, "feedbackSend").click());
    await settle();
    expect(clear).toHaveBeenCalledWith("feedback");
  });
  it("a copy the browser refused says so instead of Copied", async () => {
    const { node } = mount({ copy: vi.fn(async () => false), send: vi.fn(async (): Promise<FeedbackResult> => ({ ok: false, reason: "failed" })) });
    type(node, "Words");
    act(() => button(node, "feedbackSend").click());
    await settle();
    act(() => button(node, "copyAddress").click());
    await settle();
    expect(button(node, "copyAddress").textContent).toBe("Couldn't copy");
  });
});
