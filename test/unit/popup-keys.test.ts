import { describe, expect, it, vi } from "vitest";
import { feedbackDrafts } from "../../src/background/feedback";
import { messageDraft } from "../../src/popup/FeedbackForm";
import { escapeCloses, popupEscape } from "../../src/popup/popup";

const key = (extra: Partial<KeyboardEvent> & { target?: unknown } = {}) =>
  ({ key: "Escape", isComposing: false, keyCode: 27, target: null, ...extra }) as Pick<KeyboardEvent, "key" | "isComposing" | "keyCode" | "target">;

describe("Esc in the popup (2026-12-20)", () => {
  it("closes it, but not while a character is composed nor inside a field with words in it", () => {
    expect(escapeCloses(key())).toBe(true);
    expect(escapeCloses(key({ isComposing: true }))).toBe(false);
    expect(escapeCloses(key({ keyCode: 229 }))).toBe(false);
    expect(escapeCloses(key({ target: { tagName: "TEXTAREA", value: "The plan did not update" } as unknown as EventTarget }))).toBe(false);
    expect(escapeCloses(key({ target: { tagName: "TEXTAREA", value: "" } as unknown as EventTarget }))).toBe(true);
    expect(escapeCloses(key({ key: "Enter" }))).toBe(false);
  });
});

describe("Esc is cancelled when it must not close the popup (2026-12-21)", () => {
  it("Chrome closes the popup on an Esc the page does not cancel: one in a field with words, or composing, is cancelled", () => {
    const run = (extra: Partial<KeyboardEvent> & { target?: unknown }) => {
      const event = { ...key(extra), preventDefault: vi.fn() } as unknown as KeyboardEvent;
      const close = vi.fn();
      popupEscape(event, close);
      return { closed: close.mock.calls.length, cancelled: (event.preventDefault as ReturnType<typeof vi.fn>).mock.calls.length };
    };
    expect(run({})).toEqual({ closed: 1, cancelled: 0 });
    expect(run({ target: { tagName: "TEXTAREA", value: "Unsent words" } as unknown as EventTarget })).toEqual({ closed: 0, cancelled: 1 });
    expect(run({ isComposing: true })).toEqual({ closed: 0, cancelled: 1 });
    expect(run({ key: "a" })).toEqual({ closed: 0, cancelled: 0 });
  });
});

describe("the feedback draft (2026-12-20)", () => {
  it("the background keeps the unsent words per kind and forgets an emptied one; the popup asks it by message", async () => {
    const items: Record<string, unknown> = {};
    const store = { get: async (k: string) => items[k], set: async (k: string, v: unknown) => { items[k] = v; }, remove: async (k: string) => { delete items[k]; } };
    const drafts = feedbackDrafts(store);
    const draft = messageDraft(async (message) => drafts(message.kind, message.text));
    draft.save("problem", "The panel showed an old plan.");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await draft.load("problem")).toBe("The panel showed an old plan.");
    expect(await draft.load("feedback")).toBeNull();
    draft.clear("problem");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await draft.load("problem")).toBeNull();
    expect(await messageDraft(async () => { throw new Error("no background"); }).load("problem")).toBeNull();
    expect(await drafts("other" as never, "x")).toBeNull();
  });
});
