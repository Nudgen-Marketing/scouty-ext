// The header's Send feedback and Report a problem (2026-12-19): the form's message goes to the Scouty
// app, which emails the Scouty team (before, a mailto: link that did nothing without a mail app).
import { describe, expect, it, vi } from "vitest";
import { ApiError, NetworkError, SignedOutError } from "../../src/background/api";
import { feedbackPagePath, feedbackText, sendFeedback } from "../../src/background/feedback";
import { FEEDBACK_EMAIL, FEEDBACK_MAX_CHARS } from "../../src/feedback-protocol";

const ID = "11111111-2222-3333-4444-555555555555";
const input = { kind: "problem" as const, message: "  The plan did not update.  ", screen: "insights", requestId: ID };

describe("sendFeedback", () => {
  it("sends the trimmed words, the browser and the screen, with the form's key, and says who gets the reply", async () => {
    const feedback = vi.fn(async () => ({ received: true as const, replyTo: "tester@example.invalid" }));
    expect(await sendFeedback({ feedback }, input)).toEqual({ ok: true, replyTo: "tester@example.invalid" });
    expect(feedback).toHaveBeenCalledWith({ kind: "problem", message: "The plan did not update.", browser: "chrome", screen: "insights" }, ID);
  });

  it("sends no screen name that is not a plain word, and nothing at all for empty words, a bad kind or a bad key", async () => {
    const feedback = vi.fn(async (_request: unknown, _key: string) => ({ received: true as const, replyTo: null }));
    await sendFeedback({ feedback }, { ...input, screen: "https://www.linkedin.com/in/x/" });
    expect(feedback.mock.calls[0]![0]).toMatchObject({ screen: null });
    expect(await sendFeedback({ feedback }, { ...input, message: "   " })).toEqual({ ok: false, reason: "invalid" });
    expect(await sendFeedback({ feedback }, { ...input, kind: "spam" as never })).toEqual({ ok: false, reason: "invalid" });
    expect(await sendFeedback({ feedback }, { ...input, requestId: "x" })).toEqual({ ok: false, reason: "invalid" });
    expect(feedback).toHaveBeenCalledTimes(1);
  });

  it.each([
    [new SignedOutError("no token"), { ok: false, reason: "signedOut" }],
    [new NetworkError("offline"), { ok: false, reason: "offline" }],
    [new ApiError(429, "LINKEDIN_RATE_LIMITED", null, 60_000), { ok: false, reason: "tooMany", retryAfterSeconds: 60 }],
    [new ApiError(404, null, null, null), { ok: false, reason: "notReady" }],
    [new ApiError(503, "LINKEDIN_DISABLED", null, null), { ok: false, reason: "notReady" }],
    [new ApiError(400, "LINKEDIN_INVALID_PAYLOAD", null, null), { ok: false, reason: "invalid" }],
    [new ApiError(503, "LINKEDIN_UNAVAILABLE", null, 5_000), { ok: false, reason: "failed" }],
    [new Error("boom"), { ok: false, reason: "failed" }],
  ])("tells the form why it was not sent (%s)", async (error, expected) => {
    expect(await sendFeedback({ feedback: vi.fn(async () => { throw error; }) }, input)).toEqual(expected);
  });

  it("keeps at most the limit of characters (an emoji counts once, as the app counts)", () => {
    expect(feedbackText("😀".repeat(FEEDBACK_MAX_CHARS + 5))).toBe("😀".repeat(FEEDBACK_MAX_CHARS));
    expect(feedbackText(" \n ")).toBeNull();
    expect(feedbackText(12)).toBeNull();
  });

  it("opens the form in a tab of the extension for the panel, and names the team's address for the fallback", () => {
    expect(feedbackPagePath("feedback")).toBe("popup.html#feedback");
    expect(feedbackPagePath("problem")).toBe("popup.html#problem");
    expect(FEEDBACK_EMAIL).toBe("contact@scouty.to");
  });
});
