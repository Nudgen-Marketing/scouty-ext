// The tab whose overlay shows the capture's screens, kept in storage.session (deviation 28). An idle
// notice ("This capture timed out", "failed"…) carries no tab id, so a background that restarted while
// such a screen was shown would otherwise not know where it is: the gate refused that overlay's
// buttons and nothing redrew it. storage.session is cleared when the browser or the extension
// restarts, when a tab id means nothing any more.
import { LINKEDIN_ORIGIN } from "../config";
import { ext } from "../ext";
import { profileFromUrl } from "../profile-key";
import type { StopReason } from "../protocol";

export const CAPTURE_TAB_KEY = "capture.overlayTab";

/** The capture tab, or null when no capture screen is shown in a tab. */
export async function captureTab(): Promise<number | null> {
  try {
    const value = (await ext.storage.session.get(CAPTURE_TAB_KEY))[CAPTURE_TAB_KEY];
    return typeof value === "number" ? value : null;
  } catch {
    return null;
  }
}

/** Remembers the capture tab (null: none), writing only when it changes. */
export async function setCaptureTab(tabId: number | null): Promise<void> {
  try {
    if ((await captureTab()) === tabId) return;
    if (tabId === null) await ext.storage.session.remove(CAPTURE_TAB_KEY);
    else await ext.storage.session.set({ [CAPTURE_TAB_KEY]: tabId });
  } catch {
    // No storage: the overlay's own state still comes from the capture while it has a tab.
  }
}

export const CAPTURE_PROFILE_KEY = "capture.profile";

/**
 * The profile the last capture read (its key), kept with the capture tab: once that capture is over,
 * its screen ("Done", "Partly done"…) belongs to that profile, and goes when its tab moves to another.
 */
export async function captureProfile(): Promise<string | null> {
  try {
    const value = (await ext.storage.session.get(CAPTURE_PROFILE_KEY))[CAPTURE_PROFILE_KEY];
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
}

export async function setCaptureProfile(profileKey: string): Promise<void> {
  try {
    if ((await captureProfile()) !== profileKey) await ext.storage.session.set({ [CAPTURE_PROFILE_KEY]: profileKey });
  } catch {
    // No storage: the finished capture's screen then stays until it is closed, as before.
  }
}

/**
 * Whether a screen about one profile no longer belongs to the page, which now shows another profile or
 * none: a finished capture ("Done", "Partly done"; its profile is the one captured) or "Captured
 * today" (its profile is in the notice). Anything else (a capture under way, a notice about the
 * workspace such as the daily limit) never is.
 */
export function leftCapturedProfile(screen: { done: true; captured: string | null } | { recentUrl: string }, pageProfile: string | null): boolean {
  const shownFor = "recentUrl" in screen ? profileFromUrl(screen.recentUrl, LINKEDIN_ORIGIN)?.key ?? null : screen.captured;
  return shownFor !== null && pageProfile !== shownFor;
}

/**
 * Stops whose screen tells why the tab is on another page (it moved to another address, LinkedIn asked
 * to sign in or to check it's you, the profile can't be read): the screen stays there until the user
 * answers it. Only the result of a capture ("Done", "Partly done", "Couldn't capture") goes when its tab
 * moves on to another profile.
 */
export const STOPS_ABOUT_THE_PAGE: readonly StopReason[] = [
  "logged_out", "left_linkedin", "checkpoint", "reduced_profile", "not_found", "unknown_page", "wrong_profile",
];
export function isCaptureResult(stop: StopReason | null): boolean {
  return stop === null || !STOPS_ABOUT_THE_PAGE.includes(stop);
}
