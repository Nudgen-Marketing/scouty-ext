// Shared by tools/publish-chrome.mjs and tools/publish-firefox.mjs. Node built-ins only: the jobs that
// hold store credentials install no package (.github/workflows/release.yml).
import { appendFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Negative when `a` is older than `b`, 0 when equal, positive when newer ("0.2.10" > "0.2.9"). */
export function compareVersions(a, b) {
  const [left, right] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

/** Sends one request and returns its JSON. An error names the step and carries the store's own answer. */
export async function requestJson(fetchImpl, what, url, init = {}) {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(120_000), ...init });
  const text = await response.text();
  if (!response.ok) throw new Error(`${what} failed (HTTP ${response.status}): ${text.slice(0, 1500)}`);
  return text ? JSON.parse(text) : {};
}

/** Calls `check` until it returns something, waiting `every` ms between tries, `tries` times at most. */
export async function waitFor(what, check, { sleep, every = 5_000, tries = 60 }) {
  for (let i = 0; i < tries; i += 1) {
    if (i) await sleep(every);
    const result = await check();
    if (result) return result;
  }
  throw new Error(`${what} did not finish in ${Math.round((every * tries) / 1000)} seconds. Re-run this job: it continues where it stopped.`);
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function packageVersion() {
  return JSON.parse(await readFile(path.join(root, "package.json"), "utf8")).version;
}

/** An archive written by `npm run package`: `kind` is chrome, firefox or source. */
export async function releaseArchive(version, kind) {
  const name = `scouty-ext-${version}-${kind}.zip`;
  return { name, data: await readFile(path.join(root, "release", name)) };
}

/** A secret pasted into GitHub often ends with a space or a line break; no value read here may hold one. */
export function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set. RELEASE.md, "Store connections", says where it comes from.`);
  return value;
}

/** Runs `main` when the file is started as a command, and reports its one-line result. */
export function runAsCommand(moduleUrl, store, main) {
  if (!process.argv[1] || moduleUrl !== pathToFileURL(process.argv[1]).href) return;
  main({ dryRun: process.argv.includes("--dry-run") }).then(
    (result) => {
      console.log(`${store}: ${result.message}`);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `**${store}:** ${result.message}\n`);
    },
    (error) => {
      const message = error instanceof Error ? error.message : String(error);
      // One line for GitHub's annotation, which ends at the first line break.
      console.error(process.env.GITHUB_ACTIONS ? `::error title=${store}::${message.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A")}` : `${store}: ${message}`);
      process.exitCode = 1;
    },
  );
}
