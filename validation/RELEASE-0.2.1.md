# Release 0.2.1: checklist

The table of `RELEASE.md` for a fix release: the reader scrolls LinkedIn's main column, and posts
clipped only by CSS are read as whole (deviation 36). Same permissions, hosts, API contract and
selectors as 0.2.0; no app change is needed. Started on 2026-12-23. Copy it into the release pull
request.

Rows without evidence are still open. Nothing is submitted until every row is green.

| # | Gate | Evidence | Done by / date |
| --- | --- | --- | --- |
| 1 | CI green on the tagged commit | Run locally on 2026-12-23: typecheck, lint, unit 613, static 184, UI 173, contract 84, e2e 32, gallery 4, `lint:firefox` 0 errors. **Open:** CI | |
| 2 | The app's gates green on the commit to deploy | No app change | |
| 3 | Contract in sync | Not touched since 0.2.0 | |
| 4 | S1–S8 against the real app | **Open** | |
| 5 | State gallery reviewed (light and dark) | No UI change; `npm run test:gallery` 4/4 | |
| 6 | Real-LinkedIn validation for this version's selectors | 2026-12-23, by hand in the page: `main#workspace` scrolls and loads more items and sections; 38 of 38 clipped texts are the same before and after "… more". **Open:** one capture with this build | |
| 7 | Live AI eval | No app change | |
| 8 | Firefox: smoke, walk-through, source rebuild on a clean machine | **Open** | |
| 9 | Edge walk-through | **Open** | |
| 10 | Privacy, consent, store disclosures and public pages have legal sign-off | Texts not changed | |
| 11 | Server configured | Chrome on production since 2026-12-23. **Open:** the Edge id | |
| 12 | Exit criteria of the rollout stage | **Open** | |
| 13 | Store approvals | **Open** (0.2.0 is live on Chrome since 2026-12-23) | |
