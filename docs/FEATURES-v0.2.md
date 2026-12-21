# Extension coach v1 (extension 0.2): three features learned from Apollo on LinkedIn

Status: **built and tested on both sides.** The extension is tested against its stub; the app side
(scouty branch `feat/linkedin-ext-coach`) has the two routes and the analysis `timing` field, with
unit and database integration tests. An app without the routes still works: the extension then
behaves as 0.1 (any failure of `/api/linkedin/ext/coach` simply shows "Capture this profile").

What the app branch adds (for review):

| File | What |
|---|---|
| `src/lib/linkedin/analysis.ts` | Prompt version 3: `timing` (at most 3, each dated and citing evidence), checked in code: a post or comment dated as its evidence's `post_date` and at most 30 days old; a role or promotion at most 183 days old citing a profile block; nothing in the future. `FIT_RULE` and `sellerPromptLines` shared with the quick check |
| `src/lib/linkedin/ext-coach.ts` | `toExtCoachView`: the CoachView cut down to this protocol, every text bounded to `COACH_LIMITS` |
| `src/lib/linkedin/ext-coach-scope.ts` | Which campaign's coach to show: the campaign the user opened the profile from in the app in the last 24 hours, else the workspace's latest plan for the profile, else none |
| `src/app/api/linkedin/ext/coach/route.ts` | Route 1 |
| `src/lib/linkedin/quick-fit.ts`, `src/app/api/linkedin/ext/quick-check/route.ts` | Route 2. Its own budgets: `LINKEDIN_QUICK_CHECK_DAILY_LIMIT` (200 per workspace a day) and `LINKEDIN_QUICK_CHECK_HOURLY_LIMIT` (300 AI calls an hour overall), apart from the analyses' budget so a quick check never defers a run |
| `src/app/(legal)/privacy/page.tsx` | Quick check sentences (pending legal sign-off) |

Two choices differ from the first draft below: the quick check does not take the analyses' AI
budget (`linkedin-coach-ai` is 60 calls an hour for every workspace together, and quick checks would
have deferred real analyses), and the extension sends only the top of the profile (first 4 sections,
4,000 characters, `topOfProfile` in `src/background/quick-check.ts`), the part the app reads.

Scope (owner, 2026-12-14): three features, in this order. The extension still reads one profile at a
time, only when the user presses a button, and never presses anything on LinkedIn. No new permission.

| # | Feature | Owner's note | Extension | App |
|---|---|---|---|---|
| 1 | The plan next to the profile, with Copy | "The plan and messages already exist on the server: only the interface is needed" | Done: a panel on the right of the LinkedIn page and the same screen in the popup; Copy on every step with words to send; done steps and the next step marked (ticking stays in the app) | One read-and-start route over the existing coach (`readCoach`, `beginAnalysis`, `PlanView`) |
| 3 | Why reach out now | "Cheap: the data (role start date, posts) is already read; mostly the prompt and the interface. Valuable only if shown with a real signal and its date" | Done: first group of the panel, every line dated ("Oct 2026", "Dec 11, 2026"); a signal without a readable date, or dated in the future, is dropped | A `timing` field in the analysis prompt, checked in code against the evidence dates |
| 2 | Quick check before the full capture | "Needs a light analysis step and the user's target customer. Saves ~85 s and ~$0.05 per lead who does not fit" | Done: "Quick check first" reads only the profile page the user is on (the reader's `profile` section) and shows the app's fit levels in words of its own ("Likely strong fit", "Maybe a fit", "Likely not a fit", under "First look at the fit", with one line saying it read only the top of the profile; 2026-12-20), so it is never taken for the full analysis's "Strong fit"; no capture is made | One small AI call against the existing seller context |

Removed from the earlier draft (not asked for): team status and step ticks, "what changed" on a
re-capture, the Sales Navigator hint.

## Screens (extension)

Three screens after the 27 of 0.1 (`src/ui/state.ts`): **28 `insights`** (the coach: why now, fit,
plan; or "writing the plan", "write the plan", "try again", "confirm in Scouty"), **29
`quickChecking`**, **30 `quickResult`**. Changed: `ready` gains "Quick check first"; `recent`,
`doneComplete` and `donePartial` lead with "See results here" (Open in Scouty stays).

"See results here" asks the app to write the plan (it starts an analysis only when none is current)
and opens the panel. Opening the popup on a profile the workspace captured shows the coach screen
instead of "Capture this profile".

**Writing the plan again (2026-12-20).** The coach answer may carry `refresh`: `"changed"` when
something the plan was written from changed (a new capture, the campaign, a reply), `"newVersion"`
when only a newer analysis would add to it (a plan written before "why reach out now"; the app no
longer calls such a plan stale), else `null` (also when absent: older apps). The plan card then opens
with one line saying why and **Update the plan** (`startPlan`, one analysis from the daily
allowance); with no analyses left the line says so instead of offering the button.

## App side, route 1: `POST /api/linkedin/ext/coach` (features 1 and 3)

New file `src/app/api/linkedin/ext/coach/route.ts`, like `ext/session/route.ts` (`extensionAuth`,
`extJson`, `extError`, `export const OPTIONS = extOptions`).

Request `{ "linkedinUrl": string, "start": boolean }` (strict; `linkedinUrl` as in create).

- `start: false`: `linkedinProfileKey(linkedinUrl)` (`src/lib/linkedin/profile-key.ts`), then
  `readCoach({ workspaceId: auth.workspace.id, userId: auth.actor.id, profileKey })`. Never starts
  anything. The extension calls it whenever the popup opens on a profile (cached 60 s; 4 s while a
  run is in flight).
- `start: true`: `beginAnalysis({ workspaceId, userId, linkedinUrl })`. Answer 202 while the run is
  in flight, as `POST /api/linkedin/coach` does. Its own errors pass through `extError`
  (`LINKEDIN_NOTHING_CAPTURED`, the allowance, `LINKEDIN_PROFILE_UNAVAILABLE`).

Response `200 | 202 { "coach": ExtCoachView | null }`, `null` when the workspace has neither a
capture nor a plan for the profile (`view.captured.lastCaptureAt === null && view.plan === null`).
Map `CoachView` (`src/lib/linkedin/service.ts`) in a new pure function, e.g.
`src/lib/linkedin/ext-coach.ts`:

```ts
type ExtCoachView = {
  person: { name: string | null; headline: string | null } | null;          // view.person
  run: { status: string; message: string | null } | null;                   // view.run only when status is "analyzing", "writing" or "failed"
  analyzedAt: string | null;                                                // view.analyzedAt
  canStart: boolean;                                                        // view.allowance.canStart
  planWithheld: boolean;                                                    // view.identity.status === "mismatch" && !view.identity.confirmed
  summary: string | null;                                                   // view.analysis?.summary
  fit: { level: "strong" | "some" | "weak" | "unclear"; reason: string; matches: string[] } | null;
                                                                            // view.analysis?.campaignFit, matches → match.point; null when absent
  timing: { kind: TimingKind; text: string; why: string | null; date: string }[];   // view.analysis?.timing ?? [] (route 1b below)
  plan: { id: string; summary: string; leadLanguage: string; nextStepId: string | null;
          steps: { id: string; stepKey: string; stage: StepStage; kind: StepKind; title: string; rationale: string;
                   text: string | null; charLimit: number | null; waitDays: number; status: StepStatus }[] } | null;
                                                                            // view.plan (PlanView), the step fields picked as listed
  appUrl: string;                                                           // appUrlFor(auth.caller, profileKey) (src/lib/linkedin/open-intent.ts)
};
```

Nothing else of `CoachView` leaves the app (no extension listings, connections or capture ids).
The extension checks every field (`src/insights-protocol.ts`): unknown fields are dropped, a wrong
one rejects the answer. Allow the route in `extHeaders` CORS (it already allows POST).

### 1b. Feature 3 in the analysis (`src/lib/linkedin/analysis.ts`)

1. `ANALYSIS_PROMPT_VERSION = 3` (it is part of the input hash: the next analysis of a profile is a
   new one; nothing stored needs a migration, `StoredAnalysis` is JSON).
2. Add to `LinkedinAnalysisSchema`:
   ```ts
   export const TIMING_KINDS = ["new_role", "promotion", "recent_post", "recent_comment", "other"] as const;
   timing: z.array(z.object({
     kind: z.enum(TIMING_KINDS), signal: z.string().max(140), why: z.string().max(120),
     date: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/), evidence: Evidence.min(1),
   })).max(3),
   ```
3. Add to `INSTRUCTIONS` (keep the word-limit style): *"timing (at most 3, most recent first): only
   what makes the coming weeks a good moment to reach out: a role or company started in the last 6
   months (date: the month it started, YYYY-MM, from an Experience [P…] block), a promotion, or the
   person's own post or comment in the last 30 days (date: its post_date, YYYY-MM-DD). Each cites
   its evidence. Leave timing empty rather than guess a date. signal 10 words, why 12."*
4. In `validateAnalysis`: keep an item only when its evidence ids are known; its date parses and is
   not after `Today`; a `recent_post` / `recent_comment` date equals its evidence's `postedAt` day
   and is at most 30 days old; a `new_role` / `promotion` is at most 183 days old and cites a `P`
   block. Clean `signal` and `why` with `clean()` like the hooks.
5. `StoredAnalysis` gains `timing` (optional for analyses stored before version 3: read as `[]`).
6. Tests next to the existing ones (`analysis.test.ts`): a dated post kept, an undated or mismatched
   one dropped, an old role dropped; the eval (`linkedin-coach.eval.test.ts`) asked for no invented dates.

## App side, route 2: `POST /api/linkedin/ext/quick-check` (feature 2)

New file `src/app/api/linkedin/ext/quick-check/route.ts`, same auth and helpers.

Request `{ "linkedinUrl": string, "profile": ProfileContent, "selectorsVersion": number, "browser": "chrome" | "edge" | "firefox" }`
(strict). `profile` is exactly the `profile` object of a `profile` section payload: parse it with
the same schema `SectionPayloadSchema` uses for it (export that sub-schema from
`src/lib/linkedin/protocol.ts`, e.g. `ProfileContentSchema`). `isSuppressed(profileKey)` → 404
`LINKEDIN_PROFILE_UNAVAILABLE`, as for create.

Work, in a new `src/lib/linkedin/quick-fit.ts`:

1. `resolveSellerContext({ workspaceId })` (`src/lib/linkedin/seller-context.ts`). A `neutral`
   seller (nothing known about what the user sells) answers
   `{ fit: { level: "unclear", reason: "", matches: [] } }` without any AI call.
2. One `requestStructured` call (`src/lib/openai.ts`) with a small model, the profile inside
   `untrusted("linkedin_profile", …)`, the seller lines built as in `buildAnalysisPrompt`, the
   campaignFit rules copied from the analysis instructions, `INJECTION_RULES` at the end, and the
   schema `{ level: z.enum(FIT_LEVELS), reason: z.string().max(240), matches: z.array(z.object({ point: z.string().max(160) })).max(3) }`.
3. Answer `200 { "fit": { level, reason, matches: matches.map(m => m.point) }, "why": null }`.
   Since 2026-12-19 the answer also says why there was no judgement: `why: "noOffer"` (step 1's
   neutral seller: no campaign and no confirmed website) or `"emptyProfile"` (nothing on the page);
   clients treat it as optional.

Rules: it creates no capture and no run, stores nothing, and does not count against the capture
limit or the analysis allowance. It does consume the AI budget (`consumeBudgets` with
`"linkedin-coach-ai"`, as `advanceRun` does) and gets its own per-workspace limit (a
`createSharedRateLimiter`, e.g. 200 a day) answering 429 `LINKEDIN_RATE_LIMITED` with `Retry-After`.

## Privacy and store texts to update before release

- After the first-run consent, opening the popup on a profile sends that profile's URL to Scouty
  (route 1, `start: false`). It sends no page content.
- The quick check sends the top of the profile page (what the `profile` section already sends
  during a capture) without creating a capture, and the app keeps nothing of it.
- Copy writes to the clipboard from the user's click; nothing is sent.
- No permission changes (`test/static/manifest.test.ts` is unchanged). The store's single purpose
  still holds: researching a lead the user chose.

Done in `PRIVACY.md`, `STORE-LISTING.md` and the app privacy page. Still to do: legal sign-off on
those lines, and a question in the legal review pack (`validation/LEGAL-REVIEW-0.1.0.md`) for the
URL sent when the popup opens.

## Try it without the app

```
npm ci
npm run build:dev            # API origin http://localhost:3000 (see .env.example)
npm run mock-api             # the stub on :3000 answering both routes with made-up plans
```

Load `dist/chrome` unpacked, sign in from the popup (the stub approves at once), open a LinkedIn
profile, Capture, then "See results here". `MOCK_ANALYZING_MS` (default 6000) sets how long the plan
reads as being written. The stub keeps everything in memory and makes up the plan (in `PlanView`'s
shape), the fit and the dated signals from what was captured.

## Where the code is (extension)

| Part | Files |
|---|---|
| Protocol and checks | `src/insights-protocol.ts` |
| API client (2 paths added to the allow-list) | `src/background/api.ts` |
| Coach cache and "write the plan" | `src/background/insights.ts` |
| Quick check (routes the reader while it reads) | `src/background/quick-check.ts`, `src/background/index.ts` (`readers`) |
| Panel tab | `src/background/panel-tab.ts`, `src/background/index.ts` (`openPanel`, `panelState`) |
| Screens and view model | `src/ui/state.ts`, `src/ui/view.ts` (`coachDraft`, `coachSections`) |
| Renderers | `src/popup/PopupView.tsx`, `src/overlay/overlay.ts`, `src/overlay/overlay.css` |
| Stub routes and mock server | `e2e/stub-api.mjs`, `tools/mock-api.mjs` |
| Tests | `test/contract/insights.test.ts`, `test/ui/insights.test.tsx`, `test/unit/gate.test.ts`, the last test in `e2e/capture.spec.ts` |
