// How much room the browser window gives the popup, and whether this page is the toolbar popup.
// The popup opens under the toolbar icon near the window's right edge: in a narrow window a wide popup
// would run past the window onto whatever is beside it, so the popup picks a width that fits.
import { ext } from "../ext";

/** The width (CSS px) of the browser window the popup opened in; null when the browser does not say. */
export async function windowRoom(): Promise<number | null> {
  try {
    const current = await ext.windows.getCurrent();
    return typeof current.width === "number" ? current.width : null;
  } catch {
    return null;
  }
}

/** True when this page is the toolbar popup, not the same page opened in a tab (as the end-to-end tests do). */
export function isToolbarPopup(): boolean {
  try {
    return (ext.extension?.getViews?.({ type: "popup" }) ?? []).includes(window);
  } catch {
    return false;
  }
}
