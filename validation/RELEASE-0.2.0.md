# Release 0.2.0: checklist

The table of `RELEASE.md` for the second store release. It covers the coach in the extension
(`docs/FEATURES-v0.2.md`, deviations 31 to 35). The checklist was started on 2026-12-21. Copy it
into the release pull request.

Rows without evidence are still open. Nothing is submitted until every row is green.

The extension calls the app's new routes:
- the plan (`/ext/coach`);
- the quick check;
- feedback.

So app PR #239 (`feat/linkedin-ext-coach`) must be live on production before this version
reaches any store.

| # | Gate | Evidence | Done by / date |
| --- | --- | --- | --- |
| 1 | CI green on the tagged commit | PR #1 head `f515562` (0.1.0 in `package.json`): CI green on 2026-12-21. The version change ran locally: unit 606, static 184, UI 171, contract 83. **Open:** CI on the tagged merge commit | |
| 2 | The app's gates green on the commit to deploy | App PR #239 at `24c6f273`, run locally on 2026-12-20: typecheck, eslint, unit 5,279, LinkedIn integration 407 (Postgres 18), legal 15. No migration. **Open:** the app's CI on the merge commit to `main` | |
| 3 | Contract in sync | 2026-12-21, app `24c6f273`: `diff -r protocol-v1 …/protocol-v1` gives nothing; `cmp src/ui/tokens.json …/extension-tokens.json` finds no difference | |
| 4 | S1–S8 against the real app | Staging, 2026-12-20/21, dev build against `staging.scouty.to` running PR #239. Checked live: capture and plan, Copy, a tick in Scouty shown in the panel, the panel leaving with the profile, "Update the plan" on an older plan, quick check on an uncaptured profile, and feedback (draft kept, Esc kept, delivered). Esc fix `0717377` was checked again live. **Open:** the S1–S8 script in full | |
| 5 | State gallery reviewed (light and dark) | `npm run test:gallery` 4/4 (axe and AA contrast in both themes) after the app's look (deviation 35). The owner looked at the new look on 2026-12-21 and found it fine. **Open:** owner's initials | |
| 6 | Real-LinkedIn validation for this version's selectors | **Open.** One staging capture on 2026-12-20 stopped early on the activity pages ("read too long"); the panel did not say so. Look into this before signing | |
| 7 | Live AI eval (app task A0) | **Open:** re-run on the app commit to deploy (the "why now" checks changed in `67f26306`) | |
| 8 | Firefox: smoke, walk-through, source rebuild on a clean machine | **Open** | |
| 9 | Edge walk-through | **Open** | |
| 10 | Privacy, consent, store disclosures and public pages have legal sign-off | Changed since 0.1.0: `PRIVACY.md` and `STORE-LISTING.md` (the popup sends a profile's address after the first-run notice; session storage items). The app's privacy page has the same sentence (`24c6f273`). The CSP adds `font-src 'self'` for the bundled Geist (`THIRD_PARTY.md`). **Open:** the reviewer's approval, and pasting the new texts into each store's dashboard | |
| 11 | Server configured | **Open.** On production: `SCOUTY_EXTENSION_CLIENTS` has the three store ids (on 2026-12-03 `scouty-ext-chrome` was missing, so a reviewer could not sign in); `SCOUTY_EXTENSION_MIN_VERSION` as chosen; `LINKEDIN_QUICK_CHECK_WORKSPACE_HOURLY_LIMIT` if not the default 40 | |
| 12 | Exit criteria of the rollout stage | **Open** | |
| 13 | Store approvals | **Open** | |
