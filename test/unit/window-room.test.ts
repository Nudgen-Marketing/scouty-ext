import { afterEach, describe, expect, it } from "vitest";
import { isToolbarPopup, windowRoom } from "../../src/popup/window-room";

type Api = { windows?: unknown; extension?: unknown };
const api = (): Api => (globalThis as unknown as { chrome: Api }).chrome;
const saved = { windows: api().windows, extension: api().extension };
afterEach(() => {
  api().windows = saved.windows;
  api().extension = saved.extension;
});

describe("the popup's room in the browser window", () => {
  it("is the window's width, or null when the browser does not say or fails", async () => {
    api().windows = { getCurrent: async () => ({ width: 900 }) };
    expect(await windowRoom()).toBe(900);
    api().windows = { getCurrent: async () => ({}) };
    expect(await windowRoom()).toBeNull();
    api().windows = { getCurrent: async () => { throw new Error("no window"); } };
    expect(await windowRoom()).toBeNull();
  });

  it("closes itself only as the toolbar popup, never when the same page is opened in a tab", () => {
    api().extension = { getViews: () => [window] };
    expect(isToolbarPopup()).toBe(true);
    api().extension = { getViews: () => [] };
    expect(isToolbarPopup()).toBe(false);
    api().extension = undefined;
    expect(isToolbarPopup()).toBe(false);
  });
});
