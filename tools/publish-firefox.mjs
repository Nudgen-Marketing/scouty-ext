// Sends release/scouty-ext-<version>-firefox.zip and its source archive to Firefox Add-ons (AMO).
//   node tools/publish-firefox.mjs [--dry-run]
// Mozilla publishes it by itself once it is approved. Safe to run again: a version that is already
// there is only completed (source archive, reviewer notes). `--dry-run` changes nothing.
// The notes to the reviewer hold the test account, so they are copied from the previous version on AMO
// and are never kept in this repository, in a GitHub secret or in a log.
// API: https://mozilla.github.io/addons-server/topics/api/addons.html (v5)
import { createHmac, randomUUID } from "node:crypto";
import { compareVersions, packageVersion, releaseArchive, requestJson, requiredEnv, runAsCommand, sleep as realSleep, waitFor } from "./publish-lib.mjs";

const API = "https://addons.mozilla.org/api/v5/addons/";
export const FIREFOX_ADDON_ID = "prospector@scouty.to";

const base64url = (value) => Buffer.from(value).toString("base64url");

/** AMO's JSON web token (HS256). AMO refuses one that lives longer than five minutes; each request gets its own. */
export function amoToken({ issuer, secret, now = Date.now() }) {
  const issuedAt = Math.floor(now / 1000);
  const body = `${base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${base64url(JSON.stringify({ iss: issuer, jti: randomUUID(), iat: issuedAt, exp: issuedAt + 240 }))}`;
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}

const zipFile = ({ name, data }) => new File([data], name, { type: "application/zip" });

export async function publishFirefox({ fetch, issuer, secret, addonId = FIREFOX_ADDON_ID, version, readArchive, dryRun = false, sleep = realSleep, log = console.log }) {
  const call = (what, path, { json, form, method = "GET" } = {}) =>
    requestJson(fetch, what, new URL(path, API).href, {
      method,
      headers: { Authorization: `JWT ${amoToken({ issuer, secret })}`, Accept: "application/json", ...(json ? { "Content-Type": "application/json" } : {}) },
      ...(json ? { body: JSON.stringify(json) } : form ? { body: form } : {}),
    });
  const addon = `addon/${encodeURIComponent(addonId)}/`;
  const readVersion = (id) => call(`Reading version ${id}`, `${addon}versions/${id}/`);
  const sendSource = async (id) => {
    const form = new FormData();
    form.set("source", zipFile(await readArchive("source")));
    await call("Uploading the source archive", `${addon}versions/${id}/`, { method: "PATCH", form });
  };

  const { results } = await call("Reading the versions", `${addon}versions/?filter=all_without_unlisted&page_size=50`);
  const newestFirst = [...results].sort((a, b) => compareVersions(b.version, a.version));
  const newest = newestFirst[0];
  if (!newest) throw new Error("The add-on has no listed version. The first one is submitted by hand (RELEASE.md).");
  if (compareVersions(version, newest.version) < 0) throw new Error(`${version} is older than ${newest.version}, which is already on AMO.`);

  const notesFromPrevious = async () => {
    const previous = newestFirst.find((v) => compareVersions(v.version, version) < 0);
    const notes = previous ? (await readVersion(previous.id)).approval_notes : "";
    if (!notes) throw new Error(`There are no notes to the reviewer to copy from ${previous?.version ?? "an earlier version"}, and the reviewer needs the test account in them. Fill them in on that version's page on AMO, then re-run this job.`);
    return notes.replaceAll(`scouty-ext-${previous.version}-source.zip`, `scouty-ext-${version}-source.zip`);
  };

  if (newest.version === version) {
    const existing = await readVersion(newest.id);
    if (existing.file.status === "disabled") throw new Error(`${version} was rejected or disabled on AMO. A number cannot be used twice: release a new version.`);
    // AMO locks the source archive once a person has reviewed the version.
    const needsSource = !existing.source && existing.is_source_editable !== false;
    const missing = [...(needsSource ? ["source archive"] : []), ...(existing.approval_notes ? [] : ["notes to the reviewer"])];
    const where = existing.file.status === "public" ? "live" : "waiting for review";
    const state = existing.file.status === "public" ? "live" : "in-review";
    if (!missing.length) return { state, message: `${version} is already ${where}. Nothing to send.` };
    if (dryRun) return { state: "dry-run", message: `connected. ${version} is ${where} without its ${missing.join(" and ")}, which would be added.` };
    if (!existing.approval_notes) await call("Adding the notes to the reviewer", `${addon}versions/${newest.id}/`, { method: "PATCH", json: { approval_notes: await notesFromPrevious() } });
    if (needsSource) await sendSource(newest.id);
    return { state, message: `${version} is ${where}; its ${missing.join(" and ")} was missing and is now added.` };
  }

  const approvalNotes = await notesFromPrevious();
  if (dryRun) return { state: "dry-run", message: `connected. Newest on AMO: ${newest.version}. ${version} would be uploaded with its source archive and submitted for review.` };

  const form = new FormData();
  form.set("channel", "listed");
  form.set("upload", zipFile(await readArchive("firefox")));
  const { uuid } = await call("Uploading the package", "upload/", { method: "POST", form });
  log("Firefox Add-ons: the package is being validated…");
  const upload = await waitFor("Mozilla's validation", async () => {
    const detail = await call("Reading the validation", `upload/${uuid}/`);
    return detail.processed ? detail : null;
  }, { sleep });
  if (!upload.valid) {
    const errors = (upload.validation?.messages ?? []).filter((m) => m.type === "error").map((m) => [m.file, m.message].filter(Boolean).join(": "));
    throw new Error(`Mozilla's validation refused the package: ${errors.join("; ") || "no reason given"}. Nothing was submitted.`);
  }
  if (upload.version !== version) throw new Error(`Mozilla read version ${upload.version} from the package, not ${version}. Nothing was submitted.`);

  // Two calls, because AMO takes a source archive only as form data and a compatibility list only as JSON.
  // Desktop Firefox only: without the list AMO could also offer it on Android. The licence is inherited.
  const created = await call("Submitting the version", `${addon}versions/`, { method: "POST", json: { upload: uuid, compatibility: ["firefox"], approval_notes: approvalNotes } });
  await sendSource(created.id);
  return { state: "submitted", message: `${version} was submitted with its source archive. Mozilla publishes it once it is approved.` };
}

runAsCommand(import.meta.url, "Firefox Add-ons", async ({ dryRun }) => {
  const version = await packageVersion();
  return publishFirefox({
    fetch,
    issuer: requiredEnv("AMO_JWT_ISSUER"),
    secret: requiredEnv("AMO_JWT_SECRET"),
    version,
    readArchive: (kind) => releaseArchive(version, kind),
    dryRun,
  });
});
