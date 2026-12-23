// Sends release/scouty-ext-<version>-chrome.zip to the Chrome Web Store and submits it for review.
//   node tools/publish-chrome.mjs [--dry-run]
// Google publishes it by itself once it is approved. Safe to run again: a version that is already
// live or in review is left alone. `--dry-run` reads the item's status and changes nothing.
// API: https://developer.chrome.com/docs/webstore/using-api (v2)
import { compareVersions, packageVersion, releaseArchive, requestJson, requiredEnv, runAsCommand, sleep as realSleep, waitFor } from "./publish-lib.mjs";

const API = "https://chromewebstore.googleapis.com";
export const CHROME_ITEM_ID = "oiakhiiklohdcgghambgchnckmkpdgmh";

const versionOf = (revision) => revision?.distributionChannels?.[0]?.crxVersion;

export async function publishChrome({ fetch, token, publisherId, itemId = CHROME_ITEM_ID, version, readArchive, dryRun = false, sleep = realSleep, log = console.log }) {
  const item = `publishers/${publisherId}/items/${itemId}`;
  const headers = { Authorization: `Bearer ${token}` };
  const readStatus = () => requestJson(fetch, "Reading the item's status", `${API}/v2/${item}:fetchStatus`, { headers });

  const status = await readStatus();
  const live = versionOf(status.publishedItemRevisionStatus);
  if (live === version) return { state: "live", message: `${version} is already live. Nothing to send.` };
  const submitted = status.submittedItemRevisionStatus;
  if (submitted?.state === "PENDING_REVIEW" || submitted?.state === "STAGED") {
    const waiting = versionOf(submitted);
    if (waiting === version) return { state: "in-review", message: `${version} is already submitted (${submitted.state}). Nothing to send.` };
    throw new Error(`${waiting ?? "Another version"} is still submitted (${submitted.state}), so ${version} cannot be sent. Wait for Google's answer, or cancel that review in the Developer Dashboard, then re-run this job.`);
  }
  if (live && compareVersions(version, live) < 0) throw new Error(`${version} is older than the live version ${live}.`);
  if (dryRun) return { state: "dry-run", message: `connected. Live: ${live ?? "none"}. ${version} would be uploaded and submitted for review.` };

  const { data } = await readArchive("chrome");
  const upload = await requestJson(fetch, "Uploading the package", `${API}/upload/v2/${item}:upload`, { method: "POST", headers, body: data });
  let uploadState = upload.uploadState;
  if (uploadState === "IN_PROGRESS") {
    log("Chrome Web Store: the package is being processed…");
    uploadState = await waitFor("Processing the package", async () => {
      const { lastAsyncUploadState } = await readStatus();
      return lastAsyncUploadState === "IN_PROGRESS" ? null : (lastAsyncUploadState ?? "UNKNOWN");
    }, { sleep });
  }
  if (uploadState !== "SUCCEEDED") throw new Error(`The store did not accept the package (upload state ${uploadState}).`);
  if (upload.crxVersion && upload.crxVersion !== version) throw new Error(`The store read version ${upload.crxVersion} from the package, not ${version}. Nothing was submitted.`);

  const published = await requestJson(fetch, "Submitting for review", `${API}/v2/${item}:publish`, { method: "POST", headers });
  for (const warning of published.warningInfo?.warnings ?? []) log(`Chrome Web Store warning: ${warning.reason}: ${warning.description}`);
  if (!["PENDING_REVIEW", "PUBLISHED", "PUBLISHED_TO_TESTERS", "STAGED"].includes(published.state)) throw new Error(`Submitting ended in the state ${published.state}. Check the Developer Dashboard.`);
  return { state: "submitted", message: `${version} was submitted (${published.state}). Google publishes it once it is approved.` };
}

runAsCommand(import.meta.url, "Chrome Web Store", async ({ dryRun }) => {
  const version = await packageVersion();
  return publishChrome({
    fetch,
    token: requiredEnv("CHROME_ACCESS_TOKEN"),
    publisherId: requiredEnv("CHROME_PUBLISHER_ID"),
    version,
    readArchive: (kind) => releaseArchive(version, kind),
    dryRun,
  });
});
