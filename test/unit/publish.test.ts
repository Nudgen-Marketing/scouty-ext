// @vitest-environment node
// The two store publishers against in-memory stand-ins for the stores' APIs: nothing leaves the machine.
import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { publishChrome } from "../../tools/publish-chrome.mjs";
import { amoToken, publishFirefox } from "../../tools/publish-firefox.mjs";
import { compareVersions, requiredEnv } from "../../tools/publish-lib.mjs";

type Call = { method: string; url: string; body: unknown; auth: string };
type Reply = { status?: number; json: unknown };

/** A fetch that answers from `routes` ("METHOD path") and records every call. */
function fakeStore(routes: Record<string, (call: Call) => Reply | unknown>) {
  const calls: Call[] = [];
  const fetch = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    const call = { method: init.method ?? "GET", url: url.pathname, body: init.body, auth: new Headers(init.headers).get("authorization") ?? "" };
    calls.push(call);
    const route = routes[`${call.method} ${call.url}`];
    if (!route) return new Response("no such route", { status: 404 });
    const reply = route(call) as Reply;
    const isReply = typeof reply === "object" && reply !== null && "json" in reply;
    return new Response(JSON.stringify(isReply ? reply.json : reply), { status: isReply ? (reply.status ?? 200) : 200 });
  }) as typeof globalThis.fetch;
  return { fetch, calls, writes: () => calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.url}`) };
}
const readArchive = async (kind: string) => ({ name: `scouty-ext-0.2.2-${kind}.zip`, data: Buffer.from(`zip of ${kind}`) });
const sleep = async () => undefined;
const textOf = async (value: unknown) => (value as File).text();

describe("compareVersions", () => {
  it("compares numbers, not text", () => {
    expect(compareVersions("0.2.10", "0.2.9")).toBeGreaterThan(0);
    expect(compareVersions("0.2.1", "0.2.1")).toBe(0);
    expect(compareVersions("0.2", "0.2.1")).toBeLessThan(0);
  });
});

describe("requiredEnv", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("drops the space or line break that a pasted secret ends with, and refuses an empty one", () => {
    vi.stubEnv("AMO_JWT_SECRET", " s3cret \n");
    expect(requiredEnv("AMO_JWT_SECRET")).toBe("s3cret");
    vi.stubEnv("AMO_JWT_SECRET", " \n");
    expect(() => requiredEnv("AMO_JWT_SECRET")).toThrow(/AMO_JWT_SECRET is not set/);
  });
});

describe("Chrome Web Store", () => {
  const ITEM = "/v2/publishers/pub/items/item";
  const UPLOAD = "/upload/v2/publishers/pub/items/item:upload";
  const revision = (state: string, crxVersion: string) => ({ state, distributionChannels: [{ deployPercentage: 100, crxVersion }] });
  const live = { publishedItemRevisionStatus: revision("PUBLISHED", "0.2.1") };
  const run = (store: ReturnType<typeof fakeStore>, more = {}) => publishChrome({ fetch: store.fetch, token: "t0ken", publisherId: "pub", itemId: "item", version: "0.2.2", readArchive, sleep, log: () => undefined, ...more });

  it("uploads the Chrome package, then submits it", async () => {
    const store = fakeStore({
      [`GET ${ITEM}:fetchStatus`]: () => live,
      [`POST ${UPLOAD}`]: () => ({ uploadState: "SUCCEEDED", crxVersion: "0.2.2" }),
      [`POST ${ITEM}:publish`]: () => ({ state: "PENDING_REVIEW" }),
    });
    expect((await run(store)).state).toBe("submitted");
    expect(store.writes()).toEqual([`POST ${UPLOAD}`, `POST ${ITEM}:publish`]);
    expect(String(store.calls[1]!.body)).toBe("zip of chrome");
    expect(store.calls.every((c) => c.auth === "Bearer t0ken")).toBe(true);
  });

  it("waits for a package that is processed later", async () => {
    let reads = 0;
    const store = fakeStore({
      [`GET ${ITEM}:fetchStatus`]: () => ({ ...live, lastAsyncUploadState: (reads += 1) < 4 ? "IN_PROGRESS" : "SUCCEEDED" }),
      [`POST ${UPLOAD}`]: () => ({ uploadState: "IN_PROGRESS" }),
      [`POST ${ITEM}:publish`]: () => ({ state: "PENDING_REVIEW" }),
    });
    expect((await run(store)).state).toBe("submitted");
    expect(reads).toBe(4);
  });

  it.each([
    ["live", { publishedItemRevisionStatus: revision("PUBLISHED", "0.2.2") }, "live"],
    ["in review", { ...live, submittedItemRevisionStatus: revision("PENDING_REVIEW", "0.2.2") }, "in-review"],
  ])("sends nothing when the version is already %s", async (_name, status, state) => {
    const store = fakeStore({ [`GET ${ITEM}:fetchStatus`]: () => status });
    expect((await run(store)).state).toBe(state);
    expect(store.writes()).toEqual([]);
  });

  it("never replaces another version that is in review", async () => {
    const store = fakeStore({ [`GET ${ITEM}:fetchStatus`]: () => ({ ...live, submittedItemRevisionStatus: revision("PENDING_REVIEW", "0.2.3") }) });
    await expect(run(store)).rejects.toThrow(/0\.2\.3 is still submitted/);
    expect(store.writes()).toEqual([]);
  });

  it("sends a new version after a rejected or cancelled one", async () => {
    for (const state of ["REJECTED", "CANCELLED"]) {
      const store = fakeStore({
        [`GET ${ITEM}:fetchStatus`]: () => ({ ...live, submittedItemRevisionStatus: revision(state, "0.2.2") }),
        [`POST ${UPLOAD}`]: () => ({ uploadState: "SUCCEEDED", crxVersion: "0.2.2" }),
        [`POST ${ITEM}:publish`]: () => ({ state: "PENDING_REVIEW" }),
      });
      expect((await run(store)).state).toBe("submitted");
    }
  });

  it("refuses an older version, and does not submit a package the store refused or read as another version", async () => {
    const newer = fakeStore({ [`GET ${ITEM}:fetchStatus`]: () => ({ publishedItemRevisionStatus: revision("PUBLISHED", "0.3.0") }) });
    await expect(run(newer)).rejects.toThrow(/older than the live version/);
    expect(newer.writes()).toEqual([]);
    for (const upload of [{ uploadState: "FAILED" }, { uploadState: "SUCCEEDED", crxVersion: "0.2.1" }]) {
      const store = fakeStore({ [`GET ${ITEM}:fetchStatus`]: () => live, [`POST ${UPLOAD}`]: () => upload });
      await expect(run(store)).rejects.toThrow();
      expect(store.writes()).toEqual([`POST ${UPLOAD}`]);
    }
  });

  it("says what the store answered, without the token", async () => {
    const store = fakeStore({ [`GET ${ITEM}:fetchStatus`]: () => ({ status: 403, json: { error: { message: "no access" } } }) });
    const error = await run(store).catch((e: Error) => e.message);
    expect(error).toMatch(/HTTP 403.*no access/);
    expect(error).not.toContain("t0ken");
  });

  it("a dry run only reads", async () => {
    const store = fakeStore({ [`GET ${ITEM}:fetchStatus`]: () => live });
    expect((await run(store, { dryRun: true })).state).toBe("dry-run");
    expect(store.writes()).toEqual([]);
  });
});

describe("Firefox Add-ons", () => {
  const V = "/api/v5/addons/addon/prospector%40scouty.to/versions/";
  const UPLOAD = "/api/v5/addons/upload/";
  const NOTES = "Test account: reviewer@example.test / not-a-real-one\nSource code: scouty-ext-0.2.1-source.zip";
  const old = { id: 11, version: "0.2.1", approval_notes: NOTES, source: "https://amo.test/source/11", file: { status: "public" } };
  const run = (store: ReturnType<typeof fakeStore>, more = {}) => publishFirefox({ fetch: store.fetch, issuer: "user:1:2", secret: "s3cret", version: "0.2.2", readArchive, sleep, log: () => undefined, ...more });
  const listing = (...versions: object[]) => ({ [`GET ${V}`]: () => ({ results: versions }), [`GET ${V}11/`]: () => old });

  it("uploads, waits for the validation, submits with the previous notes, then adds the source", async () => {
    let reads = 0;
    const store = fakeStore({
      ...listing(old),
      [`POST ${UPLOAD}`]: () => ({ uuid: "abc" }),
      [`GET ${UPLOAD}abc/`]: () => ((reads += 1) < 3 ? { processed: false } : { processed: true, valid: true, version: "0.2.2" }),
      [`POST ${V}`]: () => ({ id: 12 }),
      [`PATCH ${V}12/`]: () => ({ id: 12 }),
    });
    const result = await run(store);
    expect(result.state).toBe("submitted");
    expect(store.writes()).toEqual([`POST ${UPLOAD}`, `POST ${V}`, `PATCH ${V}12/`]);
    const [upload, create, source] = store.calls.filter((c) => c.method !== "GET").map((c) => c.body) as [FormData, string, FormData];
    expect(upload.get("channel")).toBe("listed");
    expect((upload.get("upload") as File).name).toBe("scouty-ext-0.2.2-firefox.zip");
    expect(await textOf(upload.get("upload"))).toBe("zip of firefox");
    expect(JSON.parse(create)).toEqual({ upload: "abc", compatibility: ["firefox"], approval_notes: NOTES.replace("0.2.1", "0.2.2") });
    expect(await textOf(source.get("source"))).toBe("zip of source");
  });

  it("never shows the reviewer's notes or the key in what it reports", async () => {
    const lines: string[] = [];
    const store = fakeStore({
      ...listing(old),
      [`POST ${UPLOAD}`]: () => ({ uuid: "abc" }),
      [`GET ${UPLOAD}abc/`]: () => ({ processed: true, valid: true, version: "0.2.2" }),
      [`POST ${V}`]: () => ({ status: 400, json: { version: ["bad"] } }),
    });
    const error = await run(store, { log: (line: string) => lines.push(line) }).catch((e: Error) => e.message);
    expect(error).toMatch(/Submitting the version failed \(HTTP 400\)/);
    for (const secret of ["not-a-real-one", "s3cret"]) expect([error, ...lines].join("\n")).not.toContain(secret);
  });

  it("submits nothing when the validation fails, and says why", async () => {
    const store = fakeStore({
      ...listing(old),
      [`POST ${UPLOAD}`]: () => ({ uuid: "abc" }),
      [`GET ${UPLOAD}abc/`]: () => ({ processed: true, valid: false, validation: { messages: [{ type: "warning", message: "fine" }, { type: "error", file: "manifest.json", message: "bad id" }] } }),
    });
    await expect(run(store)).rejects.toThrow(/manifest\.json: bad id\. Nothing was submitted/);
    expect(store.writes()).toEqual([`POST ${UPLOAD}`]);
  });

  it("stops before uploading when there are no notes to copy, or no listed version yet", async () => {
    const noNotes = fakeStore({ ...listing(old), [`GET ${V}11/`]: () => ({ ...old, approval_notes: "" }) });
    await expect(run(noNotes)).rejects.toThrow(/no notes to the reviewer/);
    const empty = fakeStore(listing());
    await expect(run(empty)).rejects.toThrow(/no listed version/);
    expect([...noNotes.writes(), ...empty.writes()]).toEqual([]);
  });

  it("run again: leaves a complete version alone, completes one without its source, refuses a disabled one", async () => {
    const again = (existing: object) => fakeStore({ ...listing({ id: 12, version: "0.2.2" }, old), [`GET ${V}12/`]: () => ({ id: 12, version: "0.2.2", approval_notes: "n", source: "s", file: { status: "unreviewed" }, ...existing }), [`PATCH ${V}12/`]: () => ({}) });
    const complete = again({});
    expect((await run(complete)).state).toBe("in-review");
    expect(complete.writes()).toEqual([]);
    const half = again({ source: null });
    expect((await run(half)).message).toMatch(/source archive was missing and is now added/);
    expect(half.writes()).toEqual([`PATCH ${V}12/`]);
    const locked = again({ source: null, is_source_editable: false, file: { status: "public" } });
    expect((await run(locked)).state).toBe("live");
    expect(locked.writes()).toEqual([]);
    await expect(run(again({ file: { status: "disabled" } }))).rejects.toThrow(/release a new version/);
  });

  it("refuses an older version; a dry run only reads", async () => {
    await expect(run(fakeStore(listing({ id: 13, version: "0.3.0" }, old)))).rejects.toThrow(/older than 0\.3\.0/);
    const store = fakeStore(listing(old));
    expect((await run(store, { dryRun: true })).state).toBe("dry-run");
    expect(store.writes()).toEqual([]);
  });

  it("signs a token AMO accepts: HS256, under five minutes, a new nonce each time", () => {
    const token = amoToken({ issuer: "user:1:2", secret: "s3cret", now: 1_800_000_000_000 });
    const [head, body, signature] = token.split(".") as [string, string, string];
    const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString()) as Record<string, unknown>;
    expect(decode(head)).toEqual({ alg: "HS256", typ: "JWT" });
    expect(decode(body)).toMatchObject({ iss: "user:1:2", iat: 1_800_000_000, exp: 1_800_000_240 });
    expect(signature).toBe(createHmac("sha256", "s3cret").update(`${head}.${body}`).digest("base64url"));
    expect(amoToken({ issuer: "user:1:2", secret: "s3cret", now: 1_800_000_000_000 })).not.toBe(token);
  });
});
