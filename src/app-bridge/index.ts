// Injected by the background into the Scouty app's own pages (never LinkedIn, never another site).
// The app posts a notice to its own page when a plan changes there (a step ticked or skipped, a text
// edited: scouty src/lib/linkedin/ext-bridge.ts); this passes the profile key on to the background,
// which asks the app for that plan again at once, so the plan next to the LinkedIn profile is current
// by the time the user switches back. It reads nothing of the page, keeps nothing and sends nothing
// anywhere: the background asks the app for the plan as usual.
import { contextGone, ext } from "../ext";

const scope = globalThis as unknown as { __scoutyAppBridge?: boolean };

if (!scope.__scoutyAppBridge) {
  scope.__scoutyAppBridge = true;
  addEventListener("message", (event: MessageEvent) => {
    // Only the page itself, on its own origin, in the shape the app sends.
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data as { source?: unknown; type?: unknown; profileKey?: unknown } | null;
    if (!data || typeof data !== "object" || data.source !== "scouty-app" || data.type !== "linkedin-plan-changed") return;
    if (typeof data.profileKey !== "string" || !data.profileKey || data.profileKey.length > 200) return;
    // After the extension was reloaded or removed this copy is cut off: it stays silent.
    if (contextGone()) return;
    try {
      void ext.runtime.sendMessage({ type: "app:planChanged", profileKey: data.profileKey }).catch(() => undefined);
    } catch {
      // Cut off between the check and the call: nothing to do.
    }
  });
}
