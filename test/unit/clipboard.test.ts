import { afterEach, describe, expect, it, vi } from "vitest";
import { copyToClipboard } from "../../src/ui/clipboard";

const setClipboard = (clipboard: unknown) => Object.defineProperty(globalThis.navigator, "clipboard", { configurable: true, value: clipboard });

describe("copyToClipboard (2026-12-20)", () => {
  afterEach(() => setClipboard(undefined));
  it("is true only once the browser took the words", async () => {
    const writeText = vi.fn(async () => undefined);
    setClipboard({ writeText });
    expect(await copyToClipboard("Hi there")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("Hi there");
  });
  it("is false when the browser refuses, has no clipboard, or there is nothing to copy", async () => {
    setClipboard({ writeText: vi.fn(async () => { throw new DOMException("Document is not focused.", "NotAllowedError"); }) });
    expect(await copyToClipboard("Hi")).toBe(false);
    expect(await copyToClipboard("")).toBe(false);
    setClipboard(undefined);
    expect(await copyToClipboard("Hi")).toBe(false);
  });
});
