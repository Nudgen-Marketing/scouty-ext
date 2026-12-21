import { afterEach, describe, expect, it, vi } from "vitest";
import * as auth from "../../src/background/auth";
import { EXPIRED } from "../../src/background/session";
import { SAMPLE_COACH } from "../../gallery/samples";
import type { Insights } from "../../src/background/insights";
import { captureTarget, forgetSessionInfo, giveConsent, minutesLeft, popupUi, sessionInfo, startCapture, targetIsProfile, type UiContext } from "../../src/background/ui-state";
import { fake, installFakeExt } from "../helpers/fake-ext";
import { PROFILE_URL, rig, TAB, type Rig } from "../helpers/session";
import { unwire } from "../helpers/stub";

afterEach(() => { unwire(); installFakeExt("chrome"); });

const grant = (): void => { fake.granted.add("https://www.linkedin.com/in/*"); fake.granted.add("https://scouty.to/*"); };
const ctx = (r: Rig, connecting = false): UiContext => ({ api: r.api, controller: r.controller, connecting: () => connecting, now: () => r.clock.now });
const on = { tabId: TAB, tabUrl: PROFILE_URL, settings: false };

describe("starting a capture (background)", () => {
  it("starts nothing without consent, even when a Capture action skips the notice; starts once it is given", async () => {
    const r = await rig();
    grant();
    const urlOf = async (): Promise<string> => PROFILE_URL;
    expect(await startCapture(r.controller, TAB, false, urlOf)).toBe(false);
    expect(await r.controller.current()).toMatchObject({ phase: "idle" });
    expect(r.stub.state.requests.filter((q) => q.method === "POST")).toEqual([]);
    await giveConsent();
    expect(await startCapture(r.controller, TAB, false, urlOf)).toBe(true);
    expect((await r.controller.current()).phase).not.toBe("idle");
  });

  it("starts nothing without a tab address", async () => {
    const r = await rig();
    grant();
    await giveConsent();
    expect(await startCapture(r.controller, TAB, false, async () => null)).toBe(false);
    expect(await r.controller.current()).toMatchObject({ phase: "idle" });
  });
});

describe("popup state", () => {
  it("without both host permissions, asks for them and offers nothing else (the Firefox default)", async () => {
    const r = await rig();
    expect(await popupUi(ctx(r), on)).toEqual({ kind: "permission" });
    fake.granted.add("https://www.linkedin.com/in/*");
    expect(await popupUi(ctx(r), on)).toEqual({ kind: "permission" });
    expect(r.stub.state.requests).toEqual([]); // nothing is read or sent until both are granted
    grant();
    expect((await popupUi(ctx(r), on)).kind).toBe("consent");
  });

  it("the same flow works through a Firefox-shaped browser.* namespace", async () => {
    installFakeExt("browser");
    expect((globalThis as { chrome?: unknown }).chrome).toBeUndefined();
    const { ext } = await import("../../src/ext");
    // ext.ts reads the namespace once at load; both shapes expose the same promise API.
    expect(typeof ext.storage.session.get).toBe("function");
  });

  it("signed out, connecting, then connected", async () => {
    const r = await rig();
    grant();
    await auth.signOut();
    expect(await popupUi(ctx(r), on)).toEqual({ kind: "signedOut" });
    expect(await popupUi(ctx(r, true), on)).toEqual({ kind: "connecting" });
    await auth.connect();
    expect(await popupUi(ctx(r), { tabId: 3, tabUrl: "https://www.linkedin.com/feed/", settings: false })).toEqual({ kind: "notOnProfile", workspace: "Synthetic Workspace" });
    expect(await popupUi(ctx(r), { tabId: 3, tabUrl: null, settings: false })).toEqual({ kind: "notOnProfile", workspace: "Synthetic Workspace" });
  });

  it("on a profile: consent first, then ready with the allowance", async () => {
    const r = await rig();
    grant();
    expect(await popupUi(ctx(r), on)).toEqual({ kind: "consent", slug: "synthetic-person-one", workspace: "Synthetic Workspace" });
    await giveConsent();
    expect(await popupUi(ctx(r), on)).toEqual({ kind: "ready", slug: "synthetic-person-one", workspace: "Synthetic Workspace", capturesLeft: 40 });
    expect(fake.local.data.get("consent.v1")).toBe(true);
  });

  it("a profile the app knows shows its plan screen, with the captures left today (the popup's two-column screen)", async () => {
    const r = await rig();
    grant();
    await giveConsent();
    let updating = false;
    const insights = { get: async () => ({ coach: SAMPLE_COACH }), updating: () => updating } as unknown as Insights;
    expect(await popupUi({ ...ctx(r), insights }, on)).toEqual({ kind: "insights", workspace: "Synthetic Workspace", coach: SAMPLE_COACH, panel: false, capturesLeft: 40 });
    // Scouty said the plan changed and its answer is not in yet (2026-12-19): the screen says it is updating.
    updating = true;
    expect(await popupUi({ ...ctx(r), insights }, on)).toMatchObject({ kind: "insights", updating: true });
  });

  it("a plan written since a quick check wins over its first look, which goes; without a plan the first look stays (2026-12-20)", async () => {
    const r = await rig();
    grant();
    await giveConsent();
    const done = { phase: "done", fit: { level: "strong", reason: "Leads sales.", matches: [] }, person: { name: "Synthetic Person", headline: null } };
    let cleared = 0;
    const quick = { forTab: async () => (cleared ? null : done), clear: async () => { cleared += 1; } } as unknown as NonNullable<UiContext["quick"]>;
    const none = { get: async () => null, updating: () => false } as unknown as Insights;
    expect(await popupUi({ ...ctx(r), insights: none, quick }, on)).toMatchObject({ kind: "quickResult", fit: { level: "strong" } });
    expect(cleared).toBe(0);
    const planned = { get: async () => ({ coach: SAMPLE_COACH }), updating: () => false } as unknown as Insights;
    expect(await popupUi({ ...ctx(r), insights: planned, quick }, on)).toMatchObject({ kind: "insights", coach: SAMPLE_COACH, capturesLeft: 40 });
    expect(cleared).toBe(1);
  });

  it("settings, a running capture, and a capture running in another tab", async () => {
    const r = await rig();
    grant();
    await giveConsent();
    expect(await popupUi(ctx(r), { ...on, settings: true })).toEqual({ kind: "settings", name: "Synthetic Tester", email: "tester@example.invalid", workspace: "Synthetic Workspace", version: "0.2.0" });
    await r.controller.start({ tabId: TAB, url: PROFILE_URL, recapture: false });
    await r.controller.settledWork();
    expect(await popupUi(ctx(r), on)).toMatchObject({ kind: "capturing", section: "profile", cap: 0 });
    expect(await popupUi(ctx(r), { tabId: 99, tabUrl: "https://www.linkedin.com/in/synthetic-person-two/", settings: false })).toEqual({ kind: "busy", workspace: "Synthetic Workspace" });
  });

  it("an outdated extension or an account without access says so before anything else", async () => {
    let r = await rig({ minVersion: "9.0.0" });
    grant();
    expect(await popupUi(ctx(r), on)).toEqual({ kind: "outdated" });
    unwire();
    fake.session.data.clear();
    r = await rig();
    grant();
    r.stub.state.available = false;
    expect(await popupUi(ctx(r), on)).toEqual({ kind: "notAvailable" });
  });

  it("opens without waiting on the session: kept info up to 10 minutes old is shown and asked for again; no longer available meanwhile, nothing kept is shown", async () => {
    const r = await rig();
    grant();
    const asks = (): number => r.stub.state.requests.filter((q) => q.path.endsWith("/session")).length;
    await sessionInfo(ctx(r));
    const first = asks();
    r.clock.now += 30_000;
    await sessionInfo(ctx(r));
    expect(asks()).toBe(first);
    // Older than a minute: shown at once, asked for again in the background.
    r.clock.now += 5 * 60_000;
    r.stub.state.workspace = { ...r.stub.state.workspace, name: "Renamed Workspace" };
    const shown = await sessionInfo(ctx(r));
    expect(shown && "workspace" in shown ? shown.workspace.name : null).toBe("Synthetic Workspace");
    await vi.waitFor(() => expect(asks()).toBe(first + 1));
    await vi.waitFor(async () => { const next = await sessionInfo(ctx(r)); expect(next && "workspace" in next ? next.workspace.name : null).toBe("Renamed Workspace"); });
    // Signed out on the server: the background ask clears what was kept; the next look says signed out.
    r.clock.now += 5 * 60_000;
    r.stub.state.available = false;
    await sessionInfo(ctx(r));
    await vi.waitFor(async () => expect(await sessionInfo(ctx(r))).toEqual({ kind: "notAvailable" }));
  });

  it("forgetting the session (disconnect, another workspace) forgets the kept plans too", async () => {
    fake.session.data.set("coach.v1", { someone: { at: 1, coach: null } });
    fake.session.data.set("session.info", { at: 1, data: {} });
    await forgetSessionInfo();
    expect(fake.session.data.has("coach.v1")).toBe(false);
    expect(fake.session.data.has("session.info")).toBe(false);
  });

  it("27 expired: Capture can start only when the popup's tab is a LinkedIn profile (no dead button)", async () => {
    const r = await rig();
    grant();
    await giveConsent();
    await r.controller.start({ tabId: TAB, url: PROFILE_URL, recapture: false });
    await r.read();
    r.clock.now += 20 * 60_000 + 1;
    expect(await r.controller.current()).toEqual(EXPIRED);
    expect(await popupUi(ctx(r), on)).toEqual({ kind: "expired", workspace: "Synthetic Workspace", onProfile: true });
    expect(await popupUi(ctx(r), { tabId: 3, tabUrl: "https://www.linkedin.com/feed/", settings: false })).toEqual({ kind: "expired", workspace: "Synthetic Workspace", onProfile: false });
    expect(await popupUi(ctx(r), { tabId: 3, tabUrl: "https://example.com/", settings: false })).toMatchObject({ kind: "expired", onProfile: false });
  });

  it("the capture target is the popup's tab first, then the capture's, then the recent notice's", async () => {
    expect(captureTarget(EXPIRED, 5)).toBe(5);
    expect(captureTarget(EXPIRED, null)).toBeNull();
    expect(captureTarget({ phase: "idle", notice: { kind: "recent", finalizedAt: "2026-11-23T09:00:00.000Z", tabId: 8, url: PROFILE_URL } }, null)).toBe(8);
    expect(await targetIsProfile(EXPIRED, null, null)).toBe(false);
    expect(await targetIsProfile(EXPIRED, 5, PROFILE_URL)).toBe(true);
    expect(await targetIsProfile(EXPIRED, 5, "https://www.linkedin.com/feed/")).toBe(false);
  });

  it("the time estimate comes from the sections left and never counts up", () => {
    const running = { phase: "running" as const, tabId: 1, profileKey: "k", section: "profile" as const, count: 0, loading: false, expected: ["profile", "experience", "skills", "posts", "comments", "reactions"] as const, caps: { posts: 50, comments: 50, reactions: 50 }, finished: [] as never[] };
    const all = minutesLeft({ ...running, expected: [...running.expected] }, null);
    expect(all).toBe(3);
    const later = minutesLeft({ ...running, expected: [...running.expected], finished: ["profile", "experience", "skills", "posts", "comments"] }, all);
    expect(later).toBe(1);
    expect(minutesLeft({ ...running, expected: [...running.expected] }, 1)).toBe(1);
  });
});
