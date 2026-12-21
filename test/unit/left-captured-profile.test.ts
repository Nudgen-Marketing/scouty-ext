import { describe, expect, it } from "vitest";
import { isCaptureResult, leftCapturedProfile } from "../../src/background/capture-tab";

describe("a finished capture's screen goes when its tab moves to another profile (2026-12-18)", () => {
  it("\"Done\" / \"Partly done\": kept on the captured profile (any of its pages), closed on another profile or off profiles", () => {
    const done = { done: true as const, captured: "ovquang" };
    expect(leftCapturedProfile(done, "ovquang")).toBe(false);
    expect(leftCapturedProfile(done, "nathan-ngz")).toBe(true);
    expect(leftCapturedProfile(done, null)).toBe(true);
    // The captured profile is not known (a capture from before this rule): left as it was.
    expect(leftCapturedProfile({ done: true, captured: null }, "nathan-ngz")).toBe(false);
  });

  it("only a capture's result goes: a screen that tells why the tab is elsewhere stays until answered", () => {
    expect(isCaptureResult(null)).toBe(true);
    expect(isCaptureResult("user_stopped")).toBe(true);
    expect(isCaptureResult("timeout")).toBe(true);
    for (const stop of ["wrong_profile", "checkpoint", "logged_out", "left_linkedin", "not_found", "reduced_profile", "unknown_page"] as const) {
      expect(isCaptureResult(stop)).toBe(false);
    }
  });

  it("\"Captured today\": its profile is the one in the notice", () => {
    const recent = { recentUrl: "https://www.linkedin.com/in/toannhu/" };
    expect(leftCapturedProfile(recent, "toannhu")).toBe(false);
    expect(leftCapturedProfile(recent, "ovquang")).toBe(true);
    expect(leftCapturedProfile({ recentUrl: "https://example.org/" }, "ovquang")).toBe(false);
  });
});
