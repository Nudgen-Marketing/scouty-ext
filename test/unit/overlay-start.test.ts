import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Message } from "../../src/messages";
import { SAMPLE_COACH } from "../../gallery/samples";
import { HOST_TAG, OFFLINE_RECHECK_MS, PANEL_REFRESH_MS, PROFILE_WATCH_MS, startOverlay } from "../../src/overlay/overlay";
import type { UiState } from "../../src/ui/state";

type Runtime = { sendMessage: (message: Message) => Promise<unknown>; onMessage: { addListener: ReturnType<typeof vi.fn> } };
const runtime = (): Runtime => (globalThis as unknown as { chrome: { runtime: Runtime } }).chrome.runtime;
const offline: UiState = { kind: "offline", workspace: "W" };

let answers: unknown[];
let timers: { fn: () => void; ms: number }[];
let original: Runtime["sendMessage"];

beforeEach(() => {
  delete (globalThis as unknown as { __scoutyOverlay?: boolean }).__scoutyOverlay;
  delete (globalThis as unknown as { __scoutyReshow?: () => void }).__scoutyReshow;
  document.documentElement.querySelectorAll(HOST_TAG).forEach((node) => node.remove());
  answers = [];
  timers = [];
  original = runtime().sendMessage;
  runtime().onMessage.addListener.mockClear();
  runtime().sendMessage = async (message) => (message.type === "overlay:hello" ? answers.shift() : null);
});

afterEach(() => {
  runtime().sendMessage = original;
});

const start = async (): Promise<void> => {
  startOverlay(document, { set: (fn, ms) => { timers.push({ fn, ms }); return timers.length - 1; }, clear: () => undefined });
  await vi.waitFor(() => expect(answers).toHaveLength(0));
  await Promise.resolve();
};
const host = (): Element | null => document.documentElement.querySelector(HOST_TAG);

describe("overlay after a background restart (deviation 28)", () => {
  it("removes itself when its recheck is answered null, instead of keeping a stale screen", async () => {
    answers.push(offline);
    await start();
    expect(host()).not.toBeNull();
    expect(timers).toEqual([{ fn: expect.any(Function), ms: OFFLINE_RECHECK_MS }]);
    // The background restarted and shows nothing in this tab any more.
    answers.push(null);
    timers[0]!.fn();
    await vi.waitFor(() => expect(host()).toBeNull());
  });

  it("removes itself when overlay:hello is answered null, and redraws on the next state message", async () => {
    answers.push(null);
    await start();
    expect(host()).toBeNull();
    const listener = runtime().onMessage.addListener.mock.calls[0]![0] as (message: Message) => void;
    listener({ type: "overlay:state", state: offline });
    expect(host()).not.toBeNull();
    listener({ type: "overlay:remove" });
    expect(host()).toBeNull();
  });

  it("a panel the page removed (as a site may) stays removed on later updates, and is drawn anew once shown again", async () => {
    answers.push(offline);
    await start();
    const first = host()!;
    first.remove();
    expect(host()).toBeNull();
    const listener = runtime().onMessage.addListener.mock.calls[0]![0] as (message: Message) => void;
    // An update alone does not bring it back (as before the redesign).
    listener({ type: "overlay:state", state: offline });
    expect(host()).toBeNull();
    // "Show next to the profile" injects the script again, then sends the state: a new panel.
    startOverlay(document, { set: (fn, ms) => { timers.push({ fn, ms }); return timers.length - 1; }, clear: () => undefined });
    listener({ type: "overlay:state", state: offline });
    expect(host()).not.toBeNull();
    expect(host()).not.toBe(first);
    expect(runtime().onMessage.addListener).toHaveBeenCalledTimes(1);
  });

  it("the plan panel asks for its plan again every 10 s while in view, and at once when its tab comes back into view", async () => {
    const panel: UiState = { kind: "insights", workspace: "W", panel: true, coach: SAMPLE_COACH };
    answers.push(panel);
    await start();
    expect(host()).not.toBeNull();
    const looks = timers.filter((t) => t.ms === PANEL_REFRESH_MS);
    expect(looks).toHaveLength(1);
    const asked: string[] = [];
    runtime().sendMessage = async (message) => { asked.push(message.type); return panel; };
    looks[0]!.fn();
    expect(asked).toEqual(["overlay:hello"]);
    // Hidden (another tab in front): no ask; back in view: one at once.
    const visibility = Object.getOwnPropertyDescriptor(Document.prototype, "visibilityState");
    try {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      looks[0]!.fn();
      document.dispatchEvent(new Event("visibilitychange"));
      expect(asked).toEqual(["overlay:hello"]);
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
      expect(asked).toEqual(["overlay:hello", "overlay:hello"]);
    } finally {
      delete (document as unknown as { visibilityState?: string }).visibilityState;
      if (visibility) Object.defineProperty(Document.prototype, "visibilityState", visibility);
    }
    // Another screen (or none): the panel's looks stop.
    const listener = runtime().onMessage.addListener.mock.calls[0]![0] as (message: Message) => void;
    listener({ type: "overlay:remove" });
    looks[0]!.fn();
    expect(asked).toHaveLength(2);
  });

  it("asks again at most once a minute as a backstop: Scouty's plan-changed notice brings changes at once (2026-12-20)", () => {
    expect(PANEL_REFRESH_MS).toBeGreaterThanOrEqual(60_000);
  });

  it("takes the plan down once LinkedIn moves the tab to another page, and drops a late answer for the profile it left (2026-12-20)", async () => {
    const panel: UiState = { kind: "insights", workspace: "W", panel: true, coach: SAMPLE_COACH };
    history.replaceState(null, "", "/in/synthetic-person-one/");
    try {
      answers.push(panel);
      await start();
      expect(host()).not.toBeNull();
      const watch = timers.filter((t) => t.ms === PROFILE_WATCH_MS);
      expect(watch).toHaveLength(1);
      // Same profile: nothing happens.
      watch[0]!.fn();
      expect(host()).not.toBeNull();
      // The feed: the plan goes at once, and the background is asked what this page shows now.
      let resolveAnswer: (value: unknown) => void = () => undefined;
      runtime().sendMessage = () => new Promise((resolve) => { resolveAnswer = resolve; });
      history.pushState(null, "", "/feed/");
      watch[0]!.fn();
      expect(host()).toBeNull();
      // An answer computed for the old profile arrives after the page moved on again: dropped.
      history.pushState(null, "", "/in/someone-else/");
      resolveAnswer(panel);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(host()).toBeNull();
    } finally {
      history.replaceState(null, "", "/");
    }
  });

  it("leaves the page when the extension was reloaded (context invalidated): overlay removed, no more rechecks", async () => {
    answers.push(offline);
    await start();
    expect(host()).not.toBeNull();
    const chrome = (globalThis as unknown as { chrome: { runtime: { id?: string } } }).chrome;
    const id = chrome.runtime.id;
    let asked = 0;
    runtime().sendMessage = () => { asked += 1; throw new Error("Extension context invalidated."); };
    try {
      delete chrome.runtime.id;
      timers[0]!.fn();
      await vi.waitFor(() => expect(host()).toBeNull());
      const after = timers.length;
      // Orphaned: a later recheck sends nothing and schedules nothing.
      timers[timers.length - 1]!.fn();
      await Promise.resolve();
      expect(asked).toBe(1);
      expect(timers).toHaveLength(after);
    } finally {
      chrome.runtime.id = id;
    }
  });

  it("keeps its screen when an ask gets no answer at all (a failed send)", async () => {
    answers.push(offline);
    await start();
    runtime().sendMessage = async () => { throw new Error("Could not establish connection"); };
    timers[0]!.fn();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(host()).not.toBeNull();
  });
});
