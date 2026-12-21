// Extension coach v1 (docs/FEATURES-v0.2.md) end to end against the stub: a real capture through the
// controller, then the coach read, the plan started and written, and the quick check.
import { afterEach, describe, expect, it } from "vitest";
import { createInsights, INSIGHTS_KEY } from "../../src/background/insights";
import { createQuickCheck, QUICK_PROFILE, topOfProfile } from "../../src/background/quick-check";
import { validateCoach, validateFit } from "../../src/insights-protocol";
import { buildProfilePayload } from "../../src/protocol";
import { fake } from "../helpers/fake-ext";
import { PROFILE_URL, rig, TAB } from "../helpers/session";
import { unwire } from "../helpers/stub";

afterEach(() => unwire());

const store = {
  get: async (key: string) => (await fake.session.get(key))[key],
  set: (key: string, value: unknown) => fake.session.set({ [key]: value }),
  remove: (key: string) => fake.session.remove(key),
};
const KEY = "synthetic-person-one";

async function captured(options: Record<string, unknown> = {}) {
  const r = await rig(options);
  await r.controller.start({ tabId: TAB, url: PROFILE_URL, recapture: false });
  await r.readAll();
  expect(await r.phase()).toBe("done");
  return r;
}

describe("coach read (start false)", () => {
  it("a profile never captured is { coach: null }; a captured one has no plan until it is asked for", async () => {
    const r = await captured();
    const insights = createInsights({ api: r.api, store, now: () => r.clock.now });
    expect((await r.api.coach({ linkedinUrl: "https://www.linkedin.com/in/someone-else/", start: false })).coach).toBeNull();
    const entry = (await insights.get(KEY, PROFILE_URL))!;
    expect(entry.coach).toMatchObject({ person: { name: "Synthetic Person One" }, run: null, plan: null, canStart: true });
    // Reading never starts an analysis.
    expect(r.stub.state.coachByKey.get(KEY)!.run).toBeNull();
  });
});

describe("the plan (feature 1) and why now (feature 3)", () => {
  it("start writes the plan in the app's shape; while it is written the client asks again sooner", async () => {
    const r = await captured({ analyzingMs: 10_000 });
    const insights = createInsights({ api: r.api, store, now: () => r.clock.now });
    const asks = () => r.stub.state.requests.filter((q) => q.path === "/api/linkedin/ext/coach").length;
    const started = (await insights.start(KEY, PROFILE_URL))!;
    expect(started.coach!.run).toEqual({ status: "analyzing", message: null });
    await insights.get(KEY, PROFILE_URL);
    expect(asks()).toBe(1);
    r.clock.now += 5_000;
    await insights.get(KEY, PROFILE_URL);
    expect(asks()).toBe(2);
    r.clock.now += 6_000;
    const ready = (await insights.get(KEY, PROFILE_URL))!.coach!;
    expect(ready.run).toBeNull();
    expect(validateCoach(r.stub.coachOf(KEY), r.clock.now).ok).toBe(true);
    const plan = ready.plan!;
    expect(plan.steps.map((s) => s.stepKey)).toEqual(expect.arrayContaining(["view_profile", "connect", "message:first", "reply:next"]));
    expect(plan.steps.find((s) => s.stepKey === "connect")!.text!.length).toBeLessThanOrEqual(200);
    expect(plan.nextStepId).toBe(plan.steps[0]!.id);
    // Every timing signal shown carries a date.
    expect(ready.timing.length).toBeGreaterThan(0);
    for (const signal of ready.timing) expect(signal.date).toMatch(/^\d{4}-\d{2}(-\d{2})?$/);
  });

  it("a step ticked in the app shows within seconds: the kept plan is shown at once and asked for again", async () => {
    const r = await captured();
    let redraws = 0;
    const insights = createInsights({ api: r.api, store, now: () => r.clock.now, changed: () => { redraws += 1; } });
    const asks = () => r.stub.state.requests.filter((q) => q.path === "/api/linkedin/ext/coach").length;
    await insights.start(KEY, PROFILE_URL);
    r.clock.now += 10_000;
    const first = (await insights.get(KEY, PROFILE_URL, { fresh: true }))!.coach!.plan!;
    expect(first.steps[0]!.status).toBe("todo");
    const before = asks();
    // The user ticks the first step in the app.
    r.stub.state.coachByKey.get(KEY)!.plan!.steps[0]!.status = "done";
    r.clock.now += 1_000;
    expect((await insights.get(KEY, PROFILE_URL))!.coach!.plan!.steps[0]!.status).toBe("todo");
    expect(asks()).toBe(before);
    r.clock.now += 5_000;
    // Older than REVALIDATE_MS: shown at once, asked again in the background, then redrawn.
    expect((await insights.get(KEY, PROFILE_URL))!.coach!.plan!.steps[0]!.status).toBe("todo");
    await insights.settled();
    expect(asks()).toBe(before + 1);
    expect(redraws).toBe(1);
    expect((await insights.get(KEY, PROFILE_URL))!.coach!.plan!.steps[0]!.status).toBe("done");
    // Nothing changed since: no redraw.
    r.clock.now += 6_000;
    await insights.get(KEY, PROFILE_URL);
    await insights.settled();
    expect(redraws).toBe(1);
  });

  it("a plan kept an hour opens at once (no wait for the app) and is replaced once the app's answer differs", async () => {
    const r = await captured();
    let redraws = 0;
    const insights = createInsights({ api: r.api, store, now: () => r.clock.now, changed: () => { redraws += 1; } });
    const asks = () => r.stub.state.requests.filter((q) => q.path === "/api/linkedin/ext/coach").length;
    await insights.start(KEY, PROFILE_URL);
    r.clock.now += 10_000;
    await insights.get(KEY, PROFILE_URL, { fresh: true });
    r.stub.state.coachByKey.get(KEY)!.plan!.steps[0]!.status = "done";
    r.clock.now += 3_600_000;
    const before = asks();
    // Shown at once: the kept plan, before the app answered.
    expect((await insights.get(KEY, PROFILE_URL))!.coach!.plan!.steps[0]!.status).toBe("todo");
    await insights.settled();
    expect(asks()).toBe(before + 1);
    expect(redraws).toBe(1);
    expect((await insights.get(KEY, PROFILE_URL))!.coach!.plan!.steps[0]!.status).toBe("done");
  });

  it("back from Scouty: a recheck asks again even for a plan kept a moment ago, and a short wait shows the app's answer at once", async () => {
    const r = await captured();
    let redraws = 0;
    const insights = createInsights({ api: r.api, store, now: () => r.clock.now, changed: () => { redraws += 1; } });
    const asks = () => r.stub.state.requests.filter((q) => q.path === "/api/linkedin/ext/coach").length;
    await insights.start(KEY, PROFILE_URL);
    r.clock.now += 10_000;
    await insights.get(KEY, PROFILE_URL, { fresh: true });
    // Ticked in the app a moment later: without a recheck the kept plan (1 s old) is shown and not asked for.
    r.stub.state.coachByKey.get(KEY)!.plan!.steps[0]!.status = "done";
    r.clock.now += 1_000;
    let before = asks();
    expect((await insights.get(KEY, PROFILE_URL))!.coach!.plan!.steps[0]!.status).toBe("todo");
    expect(asks()).toBe(before);
    // The panel's tab back in view: asked again at once; the panel is redrawn with the change.
    await insights.get(KEY, PROFILE_URL, { recheck: true });
    await insights.settled();
    expect(asks()).toBe(before + 1);
    expect(redraws).toBe(1);
    // The popup opening: the app's answer, waited for, is what it shows first.
    r.stub.state.coachByKey.get(KEY)!.plan!.steps[1]!.status = "done";
    r.clock.now += 1_000;
    before = asks();
    const first = await insights.get(KEY, PROFILE_URL, { recheck: true, waitMs: 1_500 });
    expect(first!.coach!.plan!.steps[1]!.status).toBe("done");
    expect(asks()).toBe(before + 1);
  });

  it("an app slower than the popup's short wait: the kept plan is shown, the answer redraws it when it comes", async () => {
    const r = await captured();
    let redraws = 0;
    let slow = 0;
    const api = { coach: async (body: Parameters<typeof r.api.coach>[0]) => { await new Promise((resolve) => setTimeout(resolve, slow)); return r.api.coach(body); } };
    const insights = createInsights({ api, store, now: () => r.clock.now, changed: () => { redraws += 1; } });
    await insights.start(KEY, PROFILE_URL);
    r.clock.now += 10_000;
    await insights.get(KEY, PROFILE_URL, { fresh: true });
    r.stub.state.coachByKey.get(KEY)!.plan!.steps[0]!.status = "done";
    slow = 200;
    const first = await insights.get(KEY, PROFILE_URL, { recheck: true, waitMs: 20 });
    expect(first!.coach!.plan!.steps[0]!.status).toBe("todo");
    await insights.settled();
    expect(redraws).toBe(1);
    expect((await insights.get(KEY, PROFILE_URL))!.coach!.plan!.steps[0]!.status).toBe("done");
  });

  it("a recheck while an older ask is under way asks again at once; the newer answer is kept even when the older one comes last (2026-12-19)", async () => {
    const r = await captured();
    const gates: (() => void)[] = [];
    // Each ask is read by the app at once (as the app reads its database), then answered only when released.
    const api = { coach: async (body: Parameters<typeof r.api.coach>[0]) => {
      const answer = await r.api.coach(body);
      await new Promise<void>((resolve) => gates.push(resolve));
      return answer;
    } };
    let redraws = 0;
    const insights = createInsights({ api, store, now: () => r.clock.now, changed: () => { redraws += 1; } });
    await r.api.coach({ linkedinUrl: PROFILE_URL, start: true });
    await store.set("coach.v1", { [KEY]: { at: r.clock.now, coach: validateCoach(r.stub.coachOf(KEY), r.clock.now).ok ? (validateCoach(r.stub.coachOf(KEY), r.clock.now) as { value: unknown }).value : null } });
    // An ask under way (before the tick), then the tick in Scouty, then the tab back in front.
    void insights.get(KEY, PROFILE_URL, { recheck: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    r.stub.state.coachByKey.get(KEY)!.plan!.steps[0]!.status = "done";
    void insights.get(KEY, PROFILE_URL, { recheck: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(gates).toHaveLength(2);
    // The newer answer first, then the older one: the newer stays.
    gates[1]!();
    await new Promise((resolve) => setTimeout(resolve, 0));
    gates[0]!();
    await insights.settled();
    expect((await insights.peek(KEY))!.coach!.plan!.steps[0]!.status).toBe("done");
    expect(redraws).toBe(1);
  });

  it("Scouty says the plan changed: it is asked for at once and shown as updating until that answer is in (2026-12-19)", async () => {
    const r = await captured();
    let redraws = 0;
    const gate: { release?: () => void } = {};
    const api = { coach: async (body: Parameters<typeof r.api.coach>[0]) => {
      const answer = await r.api.coach(body);
      if (!body.start) await new Promise<void>((resolve) => { gate.release = resolve; });
      return answer;
    } };
    const insights = createInsights({ api, store, now: () => r.clock.now, changed: () => { redraws += 1; } });
    await insights.start(KEY, PROFILE_URL);
    r.clock.now += 10_000;
    // Nothing kept for another profile: nothing to ask.
    await insights.changedInScouty("someone-else", "https://www.linkedin.com/in/someone-else/");
    expect(insights.updating("someone-else")).toBe(false);
    r.stub.state.coachByKey.get(KEY)!.plan!.steps[0]!.status = "done";
    const asked = insights.changedInScouty(KEY, PROFILE_URL);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(insights.updating(KEY)).toBe(true);
    expect(redraws).toBe(1);
    gate.release!();
    await asked;
    expect(insights.updating(KEY)).toBe(false);
    expect(redraws).toBe(2);
    expect((await insights.peek(KEY))!.coach!.plan!.steps[0]!.status).toBe("done");
    // No answer after the notice (offline): the kept plan stays and stops saying it is being updated.
    r.stub.fail(/coach/, "drop", 2);
    await insights.changedInScouty(KEY, PROFILE_URL);
    await insights.settled();
    expect(insights.updating(KEY)).toBe(false);
    expect((await insights.peek(KEY))!.coach!.plan!.steps[0]!.status).toBe("done");
  });

  it("pressing start twice starts one analysis; no plans left is said, not hidden", async () => {
    const r = await captured({ plansLeft: 1 });
    const insights = createInsights({ api: r.api, store, now: () => r.clock.now });
    await insights.start(KEY, PROFILE_URL);
    await insights.start(KEY, PROFILE_URL);
    expect(r.stub.state.plansLeft).toBe(0);
    expect((await insights.get(KEY, PROFILE_URL, { fresh: true }))!.coach!.canStart).toBe(false);
  });

  it("offline or an app without the route: the kept answer is shown; none kept: null (0.1 behaviour)", async () => {
    const r = await captured();
    const insights = createInsights({ api: r.api, store, now: () => r.clock.now });
    r.stub.fail(/ext\/coach/, "drop", 10);
    expect(await insights.get(KEY, PROFILE_URL)).toBeNull();
    r.stub.clearFaults();
    const kept = await insights.get(KEY, PROFILE_URL);
    r.clock.now += 3_600_000;
    r.stub.fail(/ext\/coach/, "500", 10);
    expect(await insights.get(KEY, PROFILE_URL)).toEqual(kept);
    expect((await insights.start(KEY, PROFILE_URL))!.startFailed).toBe(true);
  });

  it("a timing signal without a readable date, or dated in the future, is dropped by the client", () => {
    const view = { ...r0(), timing: [
      { kind: "recent_post", text: "Dated", why: null, date: "2026-12-01" },
      { kind: "new_role", text: "Month only", why: null, date: "2026-10" },
      { kind: "other", text: "No date", why: null, date: "recently" },
      { kind: "recent_post", text: "Future", why: null, date: "2027-01-05" },
    ] };
    const checked = validateCoach(view, Date.UTC(2026, 11, 14));
    expect(checked.ok && checked.value.timing.map((s) => s.text)).toEqual(["Dated", "Month only"]);
  });

  it("refresh (app 2026-12-20): kept for a plan, null when absent, unknown or without a plan", () => {
    const plan = { id: "plan_1", summary: "", leadLanguage: "en", nextStepId: null, steps: [] };
    const refreshOf = (extra: Record<string, unknown>) => {
      const checked = validateCoach({ ...r0(), ...extra });
      return checked.ok ? checked.value.refresh : "refused";
    };
    expect(refreshOf({ plan, refresh: "changed" })).toBe("changed");
    expect(refreshOf({ plan, refresh: "newVersion" })).toBe("newVersion");
    expect(refreshOf({ plan })).toBeNull();
    expect(refreshOf({ plan, refresh: "somethingNew" })).toBeNull();
    expect(refreshOf({ refresh: "changed" })).toBeNull();
  });
  it("gaps (app 2026-12-21): the known ones in order for a plan, null when absent, not a list or without a plan", () => {
    const plan = { id: "plan_1", summary: "", leadLanguage: "en", nextStepId: null, steps: [] };
    const gapsOf = (extra: Record<string, unknown>) => {
      const checked = validateCoach({ ...r0(), ...extra });
      return checked.ok ? checked.value.gaps : "refused";
    };
    expect(gapsOf({ plan, gaps: ["reactions", "posts", "somethingNew", "posts"] })).toEqual(["posts", "reactions"]);
    expect(gapsOf({ plan, gaps: [] })).toEqual([]);
    expect(gapsOf({ plan })).toBeNull();
    expect(gapsOf({ plan, gaps: "posts" })).toBeNull();
    expect(gapsOf({ gaps: ["posts"] })).toBeNull();
  });
});

function r0() {
  return { person: null, run: null, analyzedAt: null, canStart: true, planWithheld: false, summary: null, fit: null, timing: [], plan: null, appUrl: "https://scouty.to/dashboard" };
}

describe("quick check (feature 2)", () => {
  const profile = { name: "Synthetic Person One", headline: "Founder and Head of Sales at Example Software", sections: [{ label: "About", text: "Invented" }], truncated: [] };
  const meta = { seq: 1, pageSlug: KEY, capturedAt: "2026-11-23T09:00:00.000Z", selectorsVersion: 3, browser: "chrome" as const, locale: "en", read: "ok" as const, expanded: true, reachedCap: false };

  it("reads only the top of the profile page, makes no capture, and answers the fit in the app's levels", async () => {
    const r = await rig();
    const injected: number[] = [];
    const quick = createQuickCheck({ api: r.api, store, now: () => r.clock.now, inject: async (tab) => { injected.push(tab); return true; }, changed: () => undefined });
    expect(await quick.start(TAB, PROFILE_URL)).toBe(true);
    expect(injected).toEqual([TAB]);
    expect((await quick.readerHello(TAB)).args).toEqual({ section: "profile", profileKey: KEY, seq: 1, cap: 0, browser: "chrome" });
    expect((await quick.readerHello(TAB + 1)).args).toBeNull();
    await quick.readerResult(TAB, { kind: "read", payload: buildProfilePayload("profile", meta, profile), state: "complete", reason: null, clickLog: [] });
    const state = await quick.forTab(TAB, KEY);
    expect(state).toMatchObject({ phase: "done", fit: { level: "strong" } });
    expect(validateFit((state as { fit: unknown }).fit).ok).toBe(true);
    expect(r.stub.state.captures.size).toBe(0);
    expect(await quick.owns(TAB)).toBe(false);
    // The person just read is kept with the answer, so the popup can show what was read (2026-12-19).
    expect(state).toMatchObject({ why: null, person: { name: "Synthetic Person One", headline: "Founder and Head of Sales at Example Software" } });
  });

  it("no offer known in the workspace: the app answers why, and the answer keeps it (2026-12-19)", async () => {
    const r = await rig();
    r.stub.state.offer = false;
    const quick = createQuickCheck({ api: r.api, store, now: () => r.clock.now, inject: async () => true, changed: () => undefined });
    await quick.start(TAB, PROFILE_URL);
    await quick.readerResult(TAB, { kind: "read", payload: buildProfilePayload("profile", meta, profile), state: "complete", reason: null, clickLog: [] });
    expect(await quick.forTab(TAB, KEY)).toMatchObject({ phase: "done", fit: { level: "unclear" }, why: "noOffer", person: { name: "Synthetic Person One" } });
    // An app from before `why`: the answer is kept without it.
    const old = createQuickCheck({ api: { quickCheck: async () => ({ fit: { level: "some", reason: "Their role matches.", matches: [] } }) }, store, now: () => r.clock.now, inject: async () => true, changed: () => undefined });
    await old.start(TAB, PROFILE_URL);
    await old.readerResult(TAB, { kind: "read", payload: buildProfilePayload("profile", meta, profile), state: "complete", reason: null, clickLog: [] });
    expect(await old.forTab(TAB, KEY)).toMatchObject({ phase: "done", fit: { level: "some" }, why: null });
  });

  it("sends only the top of the profile: the first sections, cut to the app's quick-check budget", () => {
    const long = { name: "Synthetic Person One", headline: "Head of Sales", truncated: ["Skills"],
      sections: ["About", "Experience", "Education", "Skills", "Languages"].map((label) => ({ label, text: "x".repeat(2_000) })) };
    const top = topOfProfile(long);
    expect(top.sections.map((section) => section.label)).toEqual(["About", "Experience", "Education"]);
    expect(top.sections.map((section) => section.text.length)).toEqual([QUICK_PROFILE.sectionChars, QUICK_PROFILE.sectionChars, QUICK_PROFILE.totalChars - 2 * QUICK_PROFILE.sectionChars]);
    expect(top.truncated).toEqual(["About", "Experience", "Education"]);
    expect(JSON.stringify(top).length).toBeLessThan(64_000);
    expect(topOfProfile(profile)).toEqual(profile);
  });

  it("a page that could not be read, or a refused answer, ends as failed; a silent reader times out", async () => {
    const r = await rig();
    const quick = createQuickCheck({ api: r.api, store, now: () => r.clock.now, inject: async () => true, changed: () => undefined });
    await quick.start(TAB, PROFILE_URL);
    await quick.readerResult(TAB, { kind: "stopped", reason: "checkpoint", address: null, clickLog: [] });
    expect((await quick.forTab(TAB, KEY))?.phase).toBe("failed");
    await quick.start(TAB, PROFILE_URL);
    r.stub.fail(/quick-check/, "500", 5);
    await quick.readerResult(TAB, { kind: "read", payload: buildProfilePayload("profile", meta, profile), state: "complete", reason: null, clickLog: [] });
    expect((await quick.forTab(TAB, KEY))?.phase).toBe("failed");
    await quick.start(TAB, PROFILE_URL);
    r.clock.now += 61_000;
    expect((await quick.forTab(TAB, KEY))?.phase).toBe("failed");
    expect(await quick.start(TAB, "https://www.linkedin.com/feed/")).toBe(false);
  });
});

describe("the kept answers (2026-12-20)", () => {
  it("two profiles forgotten at once both go: writes wait for each other, so neither undoes the other", async () => {
    const items: Record<string, unknown> = {};
    // A store whose reads take a turn, as extension storage does: two writes at once would both read
    // the map before either wrote it back.
    const slow = {
      get: async (key: string) => { const value = structuredClone(items[key]); await new Promise((resolve) => setTimeout(resolve, 0)); return value; },
      set: async (key: string, value: unknown) => { items[key] = structuredClone(value); },
      remove: async (key: string) => { delete items[key]; },
    };
    const kept = { at: 1, coach: null };
    items[INSIGHTS_KEY] = { a: kept, b: kept, c: kept };
    const insights = createInsights({ api: {} as never, store: slow, now: () => 1 });
    await Promise.all([insights.forget("a"), insights.forget("b")]);
    expect(Object.keys(items[INSIGHTS_KEY] as object)).toEqual(["c"]);
  });
});
