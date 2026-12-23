# Release checklist

A release is a git tag `v<version>`. **Nothing is submitted to a store until every gate below is
green.** Copy this table into the release pull request and fill it in.

Gate 1 is enforced by machine: `.github/workflows/release.yml` builds the packages only if the CI
workflow succeeded for the tagged commit. Gates 2 to 4 are commands whose output is pasted.
Gates 5 to 13 are attestations by a named person; the owner's sign-off on the filled-in checklist
is the control. Chrome and Firefox updates are sent by the release workflow, only after a reviewer
approves them on the run (see "Store connections"). Edge is still uploaded by hand.

| # | Gate | Evidence | Done by / date |
| --- | --- | --- | --- |
| 1 | CI green on the tagged commit: typecheck, lint, unit, static, UI, contract, browser e2e, gallery, Firefox lint, Firefox start-up smoke, double-build hash equality | The CI run | |
| 2 | The app's gates green on the commit to be deployed (`yarn lint && yarn typecheck && yarn test`, MCP, LinkedIn, integration, e2e, build) | The app's CI run | |
| 3 | Contract in sync: `diff -r protocol-v1 ../scouty/src/lib/linkedin/__fixtures__/protocol-v1` is empty, and `cmp src/ui/tokens.json ../scouty/src/lib/linkedin/__fixtures__/extension-tokens.json` reports no difference | Command output pasted | |
| 4 | The extension works against the real local app: the eight scripted scenarios S1–S8 of the app plan's §15.4 (E15) all pass | `## E15 real local app` in `validation/RESULTS-<version>.md` | |
| 5 | State gallery (`npm run gallery`, open `gallery/index.html`) reviewed in light and dark and signed off | Owner's initials and date | |
| 6 | Real-LinkedIn validation complete for this version's selectors: every mandatory row passes (app plan §13.4), click logs clean | `validation/RESULTS-<version>.md` | |
| 7 | Live AI eval passes on real-shaped data (app task A0) | Run log | |
| 8 | Firefox: `npm run smoke:firefox` passes (CI) and `validation/FIREFOX-SMOKE.md` is completed, and the source archive rebuilds to an identical package following BUILD.md on a clean machine with Node 24 | CI run link, tester's initials, hashes pasted | |
| 9 | Edge: the Edge build loaded in Edge completes `validation/EDGE-SMOKE.md` | Tester's initials | |
| 10 | Privacy text, consent text and store disclosures match PRIVACY.md and have legal sign-off | Reference to the approval | |
| 11 | Server configured: `SCOUTY_EXTENSION_CLIENTS` has the three ids; `SCOUTY_EXTENSION_MIN_VERSION` set; migration applied; `LINKEDIN_COACH_AUDIENCE=all` set before the first store submission (app plan Q15), so store reviewers can use the feature; rollout is controlled by store listing visibility | Owner's confirmation | |
| 12 | Exit criteria of the rollout stage being entered are met | The metric query results | |
| 13 | Store approval (Chrome / Edge / Firefox) with date | Each store's approval notice (Chrome Web Store, Microsoft Partner Center, AMO), with its date, per browser submitted | |

Gate 4 is a scripted manual run, because the automated browser suite always starts its own stub of
the capture API. An `E2E_API` mode that points the suite at a real app is listed under "Later" in
the app plan (§14.1).

## Steps

1. Set `version` in `package.json` (it is copied into every manifest and sent as
   `X-Scouty-Extension-Version`). The OAuth client ids are fixed in `build.mjs`
   (`scouty-ext-chrome`, `scouty-ext-edge`, `scouty-ext-firefox`) and no store changes them; a store
   assigns only the extension id. That id goes into the server's `SCOUTY_EXTENSION_CLIENTS` entry
   for the browser (redirect URL, origin and store URL), not into the build.
2. Open the release pull request with this checklist filled in; merge when CI is green.
3. When CI is green on `main`, tag the merge commit `v<version>` and push the tag. The release
   workflow checks CI for that commit, that it is on `main` and that the tag matches `package.json`,
   builds, attaches the four archives, and then waits.
4. Open the run, press **Review deployments**, tick `chrome-web-store`, `firefox-add-ons` or both, and
   press **Approve and deploy**. This is the last human step: each store publishes the version by
   itself once it has approved it. Then:
   - The run's summary says what each store answered.
   - A job that failed can be re-run on its own: a version that is already live or in review is not
     sent twice.
   - Chrome takes one submission at a time. While another version is in review the job stops and
     says so; it never cancels a review.
   - Firefox: the notes to the reviewer, which hold the test account, are copied from the previous
     version on AMO. Keep that account working, and change it on AMO, not here.
   - The jobs send the package only. Store texts, images, privacy answers and new permissions'
     justifications are changed in each store's dashboard, before approving the run.
5. Edge, and a store's **first** version, are uploaded by hand. The order for a first submission
   depends on the rollout configuration the owner chose (app plan §14.2, which has the exact
   settings):
   - **Recommended** (default): Chrome first with Visibility **Private** (trusted testers); after
     approval, a 7-day tester soak and the exit criteria; then Chrome **Public**, Edge submitted
     **Public** and Firefox submitted **"On this site"** (listed on AMO); watch 14 days.
   - **Fast track**: Chrome **Public**, Edge **Public** and Firefox listed, all submitted the same
     day; no private stage; watch 14 days.
   - **Cautious**: as Recommended, but Edge is first submitted **Hidden** (installable by link
     only) and Firefox **"On your own"** (signed, self-distributed file), each for a 7-day tester
     soak, before Edge is switched to Public and Firefox is submitted as listed.

   Firefox needs `scouty-ext-<version>-source.zip` and a pointer to BUILD.md, because the package
   is bundled and the popup script is minified.

## Store connections

Each store's credential lives in a GitHub environment of this repository. An environment has a
required reviewer and accepts only `main` and `v*` tags, so its secrets reach only a job that was
approved.

| Environment | Secret | Where it comes from |
| --- | --- | --- |
| `chrome-web-store` | `GOOGLE_WORKLOAD_IDENTITY_PROVIDER`, `GOOGLE_SERVICE_ACCOUNT` | Google Cloud: a workload identity provider that trusts only this repository's `chrome-web-store` environment, and the service account added in the Developer Dashboard. There is no key. |
| `chrome-web-store` | `CHROME_PUBLISHER_ID` | Developer Dashboard, Settings |
| `firefox-add-ons` | `AMO_JWT_ISSUER`, `AMO_JWT_SECRET` | https://addons.mozilla.org/developers/addon/api/key/, signed in as the add-on's author |

To check the connections without sending anything, run the **Release** workflow by hand on `main`
(Actions, Release, Run workflow) and approve it: it runs the same jobs with `--dry-run`, which only
read each store's status. Do this after changing a credential.

If the AMO key may have leaked, revoke it on the page above and store a new one.

## Rollback, fastest first

1. On the server, raise `SCOUTY_EXTENSION_MIN_VERSION`: older extensions are told to update at
   their next call.
2. Remove one browser's entry from `SCOUTY_EXTENSION_CLIENTS`: its connections stop at their next
   request.
3. `LINKEDIN_COACH_ENABLED=false`: the whole feature is off.
4. Unpublish the store listing (slow; last).

After changing any of these settings, restart the web and worker processes: they read the
environment only at start.

## What the automated tests do not prove

- **That the selectors match LinkedIn today.** Every fixture in CI is synthetic or structure-only.
- **What LinkedIn does to an account that uses the extension.**
- **That a store will approve or keep the listing.**
- **Branded Chrome, Edge and Firefox behaviour** beyond the manual matrix: the automated browser
  run uses Playwright's Chromium only, and Firefox gets a lint and a start-up check.
- **That submitted content is genuine.** A signed-in user can submit anything to their own workspace.
