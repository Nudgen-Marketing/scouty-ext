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
 * A plan kept longer than READY_TTL_MS too: it is never waited for (the popup opens at once), only
 * replaced when the app's answer differs.
 */
export const REVALIDATE_MS = 3_000;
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
  /**
   * Per profile: the last ask started, the last ask whose answer was kept, and how many times the
   * entry was written otherwise (start, an ask with nothing usable kept, forget). An answer is kept
   * only if no later ask's answer was kept first and nothing was written otherwise since it was asked.
   */
  const order = new Map<string, { started: number; applied: number; writes: number }>();
  const orderOf = (profileKey: string) => {
    let entry = order.get(profileKey);
    if (!entry) order.set(profileKey, (entry = { started: 0, applied: 0, writes: 0 }));
    return entry;
  };
  /** Profiles Scouty said changed (a step ticked there): the ask that must answer before the kept plan is current again. */
  const changedAt = new Map<string, number>();
  // Writes go one after another (2026-12-20): each reads the whole map and writes it back, so two at
  // once (two profiles answered together) would lose one of them.
  let writing: Promise<void> = Promise.resolve();
  function put(profileKey: string, entry: InsightsEntry | null): Promise<void> {
    const write = writing.then(async () => {
      const map = await all();
      if (entry) map[profileKey] = entry;
      else delete map[profileKey];
      const kept = Object.entries(map).sort(([, a], [, b]) => b.at - a.at).slice(0, MAX_ENTRIES);
      await deps.store.set(INSIGHTS_KEY, Object.fromEntries(kept));
    });
    writing = write.catch(() => undefined);
    return write;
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

  /** The latest ask under way per profile, and every ask under way (for settled). */
  const refreshing = new Map<string, Promise<void>>();
  const underWay = new Set<Promise<void>>();
  /**
   * Asks the app again for a kept plan, after showing it. Without `again`, an ask already under way
   * is shared. With it (the popup opening, the tab back in front, Scouty saying a step was ticked), a
   * new ask starts at once: one under way may have been answered before the change. The newest answer
   * wins; a write meanwhile from elsewhere (start) wins over both.
   */
  function revalidate(profileKey: string, linkedinUrl: string, again: boolean): Promise<void> {
    const running = refreshing.get(profileKey);
    if (running && !again) return running;
    const turn = orderOf(profileKey);
    const mine = ++turn.started;
    const writes = turn.writes;
    const done = (async () => {
      const coach = await ask(linkedinUrl, false);
      if (coach === undefined) {
        // No answer (offline, a fault): the kept plan stays, and no longer says it is being updated.
        const mark = changedAt.get(profileKey);
        if (mark !== undefined && mark <= mine && mine === turn.started) {
          changedAt.delete(profileKey);
          deps.changed?.();
        }
        return;
      }
      const latest = (await all())[profileKey];
      if (!latest || turn.writes !== writes || mine < turn.applied) return;
      turn.applied = mine;
      await put(profileKey, { at: deps.now(), coach });
      // Asked after Scouty's notice: the plan is current again (its "Updating…" goes).
      const mark = changedAt.get(profileKey);
      const caughtUp = mark !== undefined && mark <= mine;
      if (caughtUp) changedAt.delete(profileKey);
      if (JSON.stringify(coach) !== JSON.stringify(latest.coach) || caughtUp) deps.changed?.();
    })().catch(() => undefined).finally(() => {
      underWay.delete(done);
      if (refreshing.get(profileKey) === done) refreshing.delete(profileKey);
    });
    refreshing.set(profileKey, done);
    underWay.add(done);
    return done;
  }

  return {
    /** Resolves once the background asks under way are over (for tests). */
    async settled(): Promise<void> {
      while (underWay.size > 0) await Promise.all([...underWay]);
    },

    /**
     * Scouty says the profile's plan changed (a step ticked or a text edited there, app-bridge.ts): a
     * kept plan is asked for again at once and is shown as being updated until that answer is in.
     * Nothing kept, nothing to do: the next look asks the app anyway.
     */
    async changedInScouty(profileKey: string, linkedinUrl: string): Promise<void> {
      const kept = (await all())[profileKey];
      if (!kept?.coach) return;
      changedAt.set(profileKey, orderOf(profileKey).started + 1);
      deps.changed?.();
      await revalidate(profileKey, linkedinUrl, true);
    },

    /** True while Scouty said the plan changed and its new answer is not in yet. */
    updating(profileKey: string): boolean {
      return changedAt.has(profileKey);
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
    async get(profileKey: string, linkedinUrl: string, options: GetOptions = {}): Promise<InsightsEntry | null> {
      const kept = (await all())[profileKey] ?? null;
      const settledPlan = Boolean(kept?.coach) && !runInFlight(kept!.coach!);
      // A kept answer within its time, or a kept plan (not being written) of any age, is shown at once;
      // a plan is asked for again once older than REVALIDATE_MS, or whenever the caller says so.
      if (kept && !options.fresh && (deps.now() - kept.at < ttl(kept) || settledPlan)) {
        if (settledPlan && (options.recheck || deps.now() - kept.at >= REVALIDATE_MS)) {
          const asked = revalidate(profileKey, linkedinUrl, options.recheck === true);
          // The popup just opened: the app's answer is worth a short wait, so the steps done are right
          // at first sight; a slow app does not hold the popup longer than waitMs.
          if (options.waitMs) {
            await Promise.race([asked, new Promise((resolve) => setTimeout(resolve, options.waitMs))]);
            return (await all())[profileKey] ?? kept;
          }
        }
        return kept;
      }
      const coach = await ask(linkedinUrl, false);
      if (coach === undefined) return kept;
      const entry: InsightsEntry = { at: deps.now(), coach };
      orderOf(profileKey).writes++;
      changedAt.delete(profileKey);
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
      orderOf(profileKey).writes++;
      if (coach === undefined) {
        if (kept) await put(profileKey, { ...kept, startFailed: true });
        return kept ? { ...kept, startFailed: true } : null;
      }
      const entry: InsightsEntry = { at: deps.now(), coach };
      changedAt.delete(profileKey);
      await put(profileKey, entry);
      return entry;
    },

    /** After a capture of the profile: the next ask goes to the app. */
    async forget(profileKey: string): Promise<void> {
      orderOf(profileKey).writes++;
      changedAt.delete(profileKey);
      await put(profileKey, null);
    },
  };
}

export type Insights = ReturnType<typeof createInsights>;

/**
 * fresh: ask the app, whatever is kept. recheck: ask again in the background at once, even if the
 * kept plan is newer than REVALIDATE_MS or an ask is under way (the popup opening, a profile's tab
 * coming back into view). waitMs: wait that long at most for that answer before showing the kept plan
 * (no caller waits since 2026-12-19: the popup shows the kept plan at once and is redrawn).
 */
export type GetOptions = { fresh?: boolean; recheck?: boolean; waitMs?: number };
