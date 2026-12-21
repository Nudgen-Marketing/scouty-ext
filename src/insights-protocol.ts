// Extension coach protocol v1 (docs/FEATURES-v0.2.md): the app's LinkedIn coach (its plan, the
// analysis's campaign fit and, new, its timing signals) as the extension shows it next to a
// profile, plus the quick check. The shapes follow the app: `PlanView` (scouty
// src/lib/linkedin/plan.ts), `campaignFit` and `FIT_LEVELS` (src/lib/linkedin/analysis.ts).
// No imports but types, and only erasable TypeScript syntax, so Node can load it (the API stub does).
import type { BrowserName, ProfileContent } from "./protocol.ts";

/** As the app's analysis (FIT_LEVELS): "unclear" when too little was read or no offer is known. */
export const FIT_LEVELS = ["strong", "some", "weak", "unclear"] as const;
export type FitLevel = (typeof FIT_LEVELS)[number];
/** Feature 3: what makes now a good moment. Every signal carries the date it rests on. */
export const TIMING_KINDS = ["new_role", "promotion", "recent_post", "recent_comment", "other"] as const;
/** What a capture that stopped early did not read (app 2026-12-21, capture-gaps.ts). */
export const CAPTURE_GAPS = ["profile", "posts", "comments", "reactions"] as const;
export type CaptureGap = (typeof CAPTURE_GAPS)[number];
export type TimingKind = (typeof TIMING_KINDS)[number];
/** As the app's playbook (StepStage, StepKind) and plan (StepStatus). */
export const STEP_STAGES = ["warm_up", "engage", "connect", "message", "follow_up", "reply"] as const;
export const STEP_KINDS = ["view_profile", "follow", "react", "comment", "connect", "message", "follow_up", "reply_next"] as const;
export const STEP_STATUSES = ["todo", "done", "skipped"] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

export const COACH_LIMITS = { text: 2_000, short: 300, name: 300, matches: 3, timing: 3, steps: 20 } as const;

/** The analysis's campaignFit: a level, one sentence why, and the points where the person meets the offer. */
export type Fit = { level: FitLevel; reason: string; matches: string[] };
/** `date`: YYYY-MM-DD, or YYYY-MM when only the month is known (a role start read from the profile). */
export type TimingSignal = { kind: TimingKind; text: string; why: string | null; date: string };
/** A step of the app's PlanView, with what the extension shows. `text` is what to copy (null: nothing to paste). */
export type PlanStep = {
  id: string; stepKey: string; stage: (typeof STEP_STAGES)[number]; kind: (typeof STEP_KINDS)[number];
  title: string; rationale: string; text: string | null; charLimit: number | null; waitDays: number; status: StepStatus;
};
export type Plan = { id: string; summary: string; leadLanguage: string; nextStepId: string | null; steps: PlanStep[] };

/**
 * What the app knows about the profile in this workspace. `run`: the latest analysis run, when one
 * is in flight or failed ("analyzing", "writing", "failed"); null otherwise. `planWithheld`: the plan
 * waits for the user to confirm the person in the app (the app's identity gate).
 */
export type CoachView = {
  person: { name: string | null; headline: string | null } | null;
  run: { status: string; message: string | null } | null;
  analyzedAt: string | null;
  canStart: boolean;
  planWithheld: boolean;
  summary: string | null;
  fit: Fit | null;
  timing: TimingSignal[];
  plan: Plan | null;
  /**
   * Whether the app offers to write the plan again (app 2026-12-20): "changed" when something it was
   * written from changed, "newVersion" when only a newer analysis would add to it (the dated reasons
   * to reach out now); null otherwise. Optional on the wire: an app without it, or a value this
   * extension does not know, reads as null.
   */
  refresh: "changed" | "newVersion" | null;
  /**
   * The plan was written from a capture that stopped early (app 2026-12-21): what it did not read,
   * possibly none named; null when it was not. Optional on the wire: an app without it reads as null,
   * and a value this extension does not know is left out.
   */
  gaps: CaptureGap[] | null;
  appUrl: string;
};

/**
 * POST /api/linkedin/ext/coach. start false: read only (null when the workspace never captured the
 * profile). start true: begin the analysis when none is current (the app's beginAnalysis).
 */
export type CoachRequest = { linkedinUrl: string; start: boolean };
export type CoachResponse = { coach: CoachView | null };
/** POST /api/linkedin/ext/quick-check: the top of the profile page only; no capture, no plan. */
export type QuickCheckRequest = { linkedinUrl: string; profile: ProfileContent; selectorsVersion: number; browser: BrowserName };
/**
 * Why the app could not judge (added 2026-12-19; absent from older apps): noOffer, it knows nothing
 * the user sells (no campaign, no confirmed website); emptyProfile, nothing on the page to judge.
 */
export type QuickWhy = "noOffer" | "emptyProfile";
export const QUICK_WHYS: readonly QuickWhy[] = ["noOffer", "emptyProfile"];
export type QuickCheckResponse = { fit: Fit; why?: QuickWhy | null };
/** The answer's `why`, or null when absent or unknown (an older or newer app). */
export const quickWhyOf = (answer: unknown): QuickWhy | null => {
  const why = answer && typeof answer === "object" ? (answer as { why?: unknown }).why : null;
  return QUICK_WHYS.includes(why as QuickWhy) ? (why as QuickWhy) : null;
};

/** A run the extension waits on. */
export const runInFlight = (coach: CoachView): boolean => coach.run !== null && (coach.run.status === "analyzing" || coach.run.status === "writing");

// ---- validation: everything shown from Scouty is bounded and of the expected shape ----

export type Checked<T> = { ok: true; value: T } | { ok: false; message: string };
const no = (message: string): { ok: false; message: string } => ({ ok: false, message });
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max * 2 && Array.from(v).length <= max;
const strOrNull = (v: unknown, max: number): boolean => v === null || str(v, max);
const iso = (v: unknown): v is string => str(v, 40) && !Number.isNaN(Date.parse(v));
const oneOf = <T extends string>(v: unknown, list: readonly T[]): v is T => typeof v === "string" && (list as readonly string[]).includes(v);
const isId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_:-]{1,100}$/.test(v);
const DATE = /^(\d{4})-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01]))?$/;
const httpUrl = (v: unknown): v is string => {
  if (!str(v, 2000)) return false;
  try {
    return /^https?:$/.test(new URL(v).protocol);
  } catch {
    return false;
  }
};

/** The time a signal's date stands for (the first of the month when only the month is known), or null. */
export function signalTime(date: string): number | null {
  const m = DATE.exec(date);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, m[3] ? Number(m[3]) : 1);
}

export function validateFit(v: unknown): Checked<Fit> {
  if (!isRecord(v)) return no("fit");
  if (!oneOf(v.level, FIT_LEVELS)) return no("fit.level");
  if (!str(v.reason, COACH_LIMITS.short)) return no("fit.reason");
  if (!Array.isArray(v.matches) || v.matches.length > COACH_LIMITS.matches || !v.matches.every((m) => str(m, COACH_LIMITS.short))) return no("fit.matches");
  return { ok: true, value: { level: v.level, reason: v.reason, matches: [...(v.matches as string[])] } };
}

function validateStep(v: unknown): Checked<PlanStep> {
  if (!isRecord(v) || !isId(v.id) || !isId(v.stepKey)) return no("step");
  if (!oneOf(v.stage, STEP_STAGES) || !oneOf(v.kind, STEP_KINDS) || !oneOf(v.status, STEP_STATUSES)) return no("step.kind");
  if (!str(v.title, COACH_LIMITS.short) || !str(v.rationale, COACH_LIMITS.text) || !strOrNull(v.text, COACH_LIMITS.text)) return no("step.text");
  if (!(v.charLimit === null || (typeof v.charLimit === "number" && Number.isInteger(v.charLimit) && v.charLimit > 0))) return no("step.charLimit");
  if (!(typeof v.waitDays === "number" && Number.isInteger(v.waitDays) && v.waitDays >= 0 && v.waitDays <= 365)) return no("step.waitDays");
  return {
    ok: true,
    value: { id: v.id, stepKey: v.stepKey, stage: v.stage, kind: v.kind, title: v.title, rationale: v.rationale as string, text: v.text as string | null, charLimit: v.charLimit as number | null, waitDays: v.waitDays, status: v.status },
  };
}

/**
 * Rebuilds the coach view field by field: an unknown field is dropped, a bad one refuses the whole
 * answer. A timing signal without a readable date, or dated in the future, is dropped (feature 3
 * shows only signals with a real date).
 */
export function validateCoach(v: unknown, now: number = Date.now()): Checked<CoachView> {
  if (!isRecord(v)) return no("coach");
  let person: CoachView["person"] = null;
  if (v.person !== null) {
    if (!isRecord(v.person) || !strOrNull(v.person.name, COACH_LIMITS.name) || !strOrNull(v.person.headline, COACH_LIMITS.name)) return no("person");
    person = { name: v.person.name as string | null, headline: v.person.headline as string | null };
  }
  let run: CoachView["run"] = null;
  if (v.run !== null) {
    if (!isRecord(v.run) || !str(v.run.status, 40) || !strOrNull(v.run.message, COACH_LIMITS.short)) return no("run");
    run = { status: v.run.status, message: v.run.message as string | null };
  }
  if (!(v.analyzedAt === null || iso(v.analyzedAt))) return no("analyzedAt");
  if (typeof v.canStart !== "boolean" || typeof v.planWithheld !== "boolean") return no("flags");
  if (!strOrNull(v.summary, COACH_LIMITS.text)) return no("summary");
  let fit: Fit | null = null;
  if (v.fit !== null) {
    const checked = validateFit(v.fit);
    if (!checked.ok) return checked;
    fit = checked.value;
  }
  if (!Array.isArray(v.timing) || v.timing.length > COACH_LIMITS.timing * 2) return no("timing");
  const timing: TimingSignal[] = [];
  for (const s of v.timing as unknown[]) {
    if (!isRecord(s) || !oneOf(s.kind, TIMING_KINDS) || !str(s.text, COACH_LIMITS.short) || !strOrNull(s.why, COACH_LIMITS.short) || typeof s.date !== "string") return no("timing item");
    const time = signalTime(s.date);
    if (time === null || time > now) continue;
    timing.push({ kind: s.kind, text: s.text, why: s.why as string | null, date: s.date });
  }
  let plan: Plan | null = null;
  if (v.plan !== null) {
    const p = v.plan;
    if (!isRecord(p) || !isId(p.id) || !str(p.summary, COACH_LIMITS.text) || !str(p.leadLanguage, 35) || !(p.nextStepId === null || isId(p.nextStepId))) return no("plan");
    if (!Array.isArray(p.steps) || p.steps.length > COACH_LIMITS.steps) return no("plan.steps");
    const steps: PlanStep[] = [];
    for (const raw of p.steps as unknown[]) {
      const checked = validateStep(raw);
      if (!checked.ok) return checked;
      steps.push(checked.value);
    }
    plan = { id: p.id, summary: p.summary, leadLanguage: p.leadLanguage, nextStepId: p.nextStepId as string | null, steps };
  }
  if (!httpUrl(v.appUrl)) return no("appUrl");
  return {
    ok: true,
    value: {
      person, run, analyzedAt: v.analyzedAt as string | null, canStart: v.canStart, planWithheld: v.planWithheld,
      summary: v.summary as string | null, fit, timing: timing.slice(0, COACH_LIMITS.timing), plan,
      refresh: plan && (v.refresh === "changed" || v.refresh === "newVersion") ? v.refresh : null,
      gaps: plan && Array.isArray(v.gaps) ? CAPTURE_GAPS.filter((gap) => (v.gaps as unknown[]).includes(gap)) : null,
      appUrl: v.appUrl,
    },
  };
}
