// Extension coach v1 (docs/FEATURES-v0.2.md): what the app's LinkedIn coach knows about a profile
// (its plan, the campaign fit, the timing signals), asked for when the popup or the panel shows that
// profile and kept for a short while in memory-only storage (storage.session).
import { runInFlight, validateCoach, type CoachView } from "../insights-protocol";
import type { Api } from "./api";

export const INSIGHTS_KEY = "coach.v1";
/** How long an answer is used before the app is asked again. */
export const READY_TTL_MS = 60_000;
/** While the app writes the plan, the popup (every 1.5 s) and the panel ask again after this long. */
export const ANALYZING_TTL_MS = 4_000;
/**
 * A plan kept longer than this is still shown at once, and the app is asked again in the background:
 * a step ticked or a text edited in the app reaches the popup and the panel within seconds, not a minute.
 */
export const REVALIDATE_MS = 5_000;
/** "Never captured" is believed for this long: a capture made meanwhile clears it (forget). */
export const MISS_TTL_MS = 30_000;
/** At most this many profiles are kept. */
export const MAX_ENTRIES = 20;

export type InsightsEntry = { at: number; coach: CoachView | null; startFailed?: boolean };
type Store = { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> };
/** `changed` is told when a background ask brought a different answer, so the popup and the panel redraw. */
export type InsightsDeps = { api: Pick<Api, "coach">; store: Store; now(): number; changed?(): void };

function ttl(entry: InsightsEntry): number {
  if (!entry.coach) return MISS_TTL_MS;
  return runInFlight(entry.coach) ? ANALYZING_TTL_MS : READY_TTL_MS;
}

export function createInsights(deps: InsightsDeps) {
  async function all(): Promise<Record<string, InsightsEntry>> {
    const value = await deps.store.get(INSIGHTS_KEY);
    return value && typeof value === "object" ? (value as Record<string, InsightsEntry>) : {};
  }
  async function put(profileKey: string, entry: InsightsEntry | null): Promise<void> {
    const map = await all();
    if (entry) map[profileKey] = entry;
    else delete map[profileKey];
    const kept = Object.entries(map).sort(([, a], [, b]) => b.at - a.at).slice(0, MAX_ENTRIES);
    await deps.store.set(INSIGHTS_KEY, Object.fromEntries(kept));
  }
  /** Asks the app; undefined when it could not be asked or answered something of the wrong shape. */
  async function ask(linkedinUrl: string, start: boolean): Promise<CoachView | null | undefined> {
    try {
      const answer = await deps.api.coach({ linkedinUrl, start });
      const raw = answer && typeof answer === "object" ? (answer as { coach?: unknown }).coach : undefined;
      if (raw === undefined) return undefined;
      if (raw === null) return null;
      const checked = validateCoach(raw, deps.now());
      return checked.ok ? checked.value : undefined;
    } catch {
      return undefined;
    }
  }

  const refreshing = new Map<string, Promise<void>>();
  /** Asks the app again for a kept plan, after showing it; a newer write meanwhile (start) wins. */
  function revalidate(profileKey: string, linkedinUrl: string, kept: InsightsEntry): void {
    if (refreshing.has(profileKey)) return;
    const done = (async () => {
      const coach = await ask(linkedinUrl, false);
      if (coach === undefined) return;
      const latest = (await all())[profileKey];
      if (!latest || latest.at !== kept.at) return;
      await put(profileKey, { at: deps.now(), coach });
      if (JSON.stringify(coach) !== JSON.stringify(kept.coach)) deps.changed?.();
    })().catch(() => undefined).finally(() => refreshing.delete(profileKey));
    refreshing.set(profileKey, done);
  }

  return {
    /** Resolves once the background asks under way are over (for tests). */
    async settled(): Promise<void> {
      await Promise.all([...refreshing.values()]);
    },

    /** What is kept for the profile, without asking the app. */
    async peek(profileKey: string): Promise<InsightsEntry | null> {
      return (await all())[profileKey] ?? null;
    },

    /**
     * What the app knows about the profile: the kept answer while it is fresh (a plan older than
     * REVALIDATE_MS is also asked for again in the background), else the app's. When
     * the app cannot be asked (offline, a fault, an app without these routes) the kept answer is
     * used, however old; with none, null (the popup then shows Capture as in 0.1).
     */
    async get(profileKey: string, linkedinUrl: string, options: { fresh?: boolean } = {}): Promise<InsightsEntry | null> {
      const kept = (await all())[profileKey] ?? null;
      if (kept && !options.fresh && deps.now() - kept.at < ttl(kept)) {
        if (kept.coach && !runInFlight(kept.coach) && deps.now() - kept.at >= REVALIDATE_MS) revalidate(profileKey, linkedinUrl, kept);
        return kept;
      }
      const coach = await ask(linkedinUrl, false);
      if (coach === undefined) return kept;
      const entry: InsightsEntry = { at: deps.now(), coach };
      await put(profileKey, entry);
      return entry;
    },

    /**
     * Asks the app to write the plan (after a capture, "See results here"; or "Write the plan").
     * The app starts an analysis only when none is current, so pressing twice costs nothing more.
     * When it cannot be asked, the kept answer stays and says so (startFailed).
     */
    async start(profileKey: string, linkedinUrl: string): Promise<InsightsEntry | null> {
      const coach = await ask(linkedinUrl, true);
      const kept = (await all())[profileKey] ?? null;
      if (coach === undefined) {
        if (kept) await put(profileKey, { ...kept, startFailed: true });
        return kept ? { ...kept, startFailed: true } : null;
      }
      const entry: InsightsEntry = { at: deps.now(), coach };
      await put(profileKey, entry);
      return entry;
    },

    /** After a capture of the profile: the next ask goes to the app. */
    async forget(profileKey: string): Promise<void> {
      await put(profileKey, null);
    },
  };
}

export type Insights = ReturnType<typeof createInsights>;
