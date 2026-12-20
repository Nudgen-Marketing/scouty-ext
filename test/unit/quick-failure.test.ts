import { describe, expect, it } from "vitest";
import { ApiError, NetworkError } from "../../src/background/api";
import { createQuickCheck, QUICK_NOT_READY_MS, quickFailure } from "../../src/background/quick-check";
import { viewFor } from "../../src/ui/view";

describe("why a quick check failed, and what the screen says (2026-12-20)", () => {
  it("reads the app's errors as the feedback form does", () => {
    expect(quickFailure(new ApiError(429, "LINKEDIN_RATE_LIMITED", null, 125_000))).toEqual({ reason: "tooMany", retryAfterSeconds: 125 });
    expect(quickFailure(new ApiError(429, null, null, null))).toEqual({ reason: "tooMany" });
    expect(quickFailure(new NetworkError("down"))).toEqual({ reason: "offline" });
    expect(quickFailure(new ApiError(404, null, null, null))).toEqual({ reason: "notReady" });
    expect(quickFailure(new ApiError(403, "LINKEDIN_DISABLED", null, null))).toEqual({ reason: "notReady" });
    expect(quickFailure(new ApiError(500, null, null, null))).toEqual({ reason: "failed" });
    expect(quickFailure(new Error("bad answer"))).toEqual({ reason: "failed" });
  });

  it("says to wait (with the minutes when known), to get back online, or to try again; hides Quick check for an app that cannot answer", () => {
    const ready = { kind: "ready", slug: "s", workspace: "W", capturesLeft: 3 } as const;
    expect(viewFor({ ...ready, quickFailed: "tooMany", quickRetryMinutes: 3 }).footer).toBe("Too many quick checks for now. Try again in 3 minutes, or capture the profile.");
    expect(viewFor({ ...ready, quickFailed: "tooMany", quickRetryMinutes: 1 }).footer).toBe("Too many quick checks for now. Try again in 1 minute, or capture the profile.");
    expect(viewFor({ ...ready, quickFailed: "tooMany" }).footer).toBe("Too many quick checks for now. Try again in a little while, or capture the profile.");
    expect(viewFor({ ...ready, quickFailed: "offline" }).footer).toBe("You're offline, so the quick check couldn't run. Try again once you're back online.");
    expect(viewFor({ ...ready, quickFailed: true }).footer).toBe("Couldn't check this profile. Try again, or capture it.");
    expect(viewFor(ready).secondary?.id).toBe("quickCheck");
    expect(viewFor({ ...ready, quickUnavailable: true }).secondary).toBeNull();
  });

  it("an app that cannot answer hides Quick check for a day", async () => {
    const items: Record<string, unknown> = {};
    let now = 1_000;
    const quick = createQuickCheck({
      api: { quickCheck: async () => { throw new ApiError(404, null, null, null); } },
      store: { get: async (k) => items[k], set: async (k, v) => { items[k] = v; }, remove: async (k) => { delete items[k]; } },
      inject: async () => true, now: () => now, changed: () => undefined,
    });
    expect(await quick.available()).toBe(true);
    await quick.start(7, "https://www.linkedin.com/in/synthetic-person-one/");
    await quick.readerResult(7, { kind: "read", payload: { profile: { name: "A", headline: null, sections: [], truncated: [] }, selectorsVersion: 1, browser: "chrome" } as never, state: "complete", reason: null, clickLog: [] });
    expect(await quick.current()).toMatchObject({ phase: "failed", reason: "notReady" });
    expect(await quick.available()).toBe(false);
    now += QUICK_NOT_READY_MS;
    expect(await quick.available()).toBe(true);
  });
});
