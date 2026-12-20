import { describe, expect, it } from "vitest";
import { feedbackDrafts } from "../../src/background/feedback";
import { messageDraft } from "../../src/popup/FeedbackForm";
import { escapeCloses } from "../../src/popup/popup";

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
