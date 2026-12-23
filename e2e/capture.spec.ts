import type { Page } from "@playwright/test";
import { expect, expectOnlyExpandClicks, expectReadOnly, heading, test, type Browser } from "./harness";

const SLUG = "synthetic-person-one";
/** The app page the server names for a lead in a campaign (the app's round trip). */
const campaignPath = (key: string): string => `/dashboard/proj_1/campaigns/camp_1?linkedin=${encodeURIComponent(key)}&person=person_1`;

/** Connect, accept the first-run consent and start a capture of the tab. */
/** Presses a button inside the panel's closed shadow root, as the user would (found through the DevTools protocol). */
async function clickOverlay(rig: Browser, page: Page, action: string): Promise<void> {
  type Node = { nodeId: number; nodeName: string; attributes?: string[]; children?: Node[]; shadowRoots?: Node[] };
  const session = await rig.context.newCDPSession(page);
  const { root } = (await session.send("DOM.getDocument", { depth: -1, pierce: true })) as { root: Node };
  let found: Node | null = null;
  const visit = (node: Node, inside: boolean): void => {
    if (found) return;
    const here = inside || node.nodeName === "SCOUTY-CAPTURE-OVERLAY";
    const attrs = node.attributes ?? [];
    for (let i = 0; i < attrs.length; i += 2) if (here && attrs[i] === "data-action" && attrs[i + 1] === action) { found = node; return; }
    for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])]) visit(child, here);
  };
  visit(root, false);
  if (!found) { await session.detach(); throw new Error(`no ${action} in the panel`); }
  const { model } = (await session.send("DOM.getBoxModel", { nodeId: (found as Node).nodeId })) as { model: { border: number[] } };
  await session.detach();
  const [x1, y1, x2, , , y3] = model.border as [number, number, number, number, number, number];
  await page.mouse.click((x1 + x2) / 2, (y1 + y3) / 2);
}

async function startCapture(rig: Browser, slug: string, from?: Page) {
  const { page, tabId } = await rig.openProfile(slug, "", from);
  const popup = await rig.openPopup(tabId);
  await expect(heading(popup)).toHaveText("Get started with Scouty");
  await rig.connect(popup);
  await expect(heading(popup)).toHaveText("Before you start");
  await popup.getByRole("button", { name: "Got it, capture" }).click();
  return { page, popup, tabId };
}

test("someone new creates their account from the popup: the app is asked for sign-up first, then it connects", async ({ rig }) => {
  const { tabId } = await rig.openProfile("synthetic-person-0001");
  const popup = await rig.openPopup(tabId);
  await expect(heading(popup)).toHaveText("Get started with Scouty");
  await expect(popup.getByText("Sign in, or create an account, to capture profiles.")).toBeVisible();
  await expect(popup.getByRole("button", { name: "Create account", exact: true })).toBeVisible();
  await rig.connect(popup, { create: true });
  await expect(heading(popup)).toHaveText("Before you start");
  // "Create account" asked for sign-up (prompt=create); "Sign in" asks for nothing more.
  expect(rig.stub.state.prompts).toEqual(["create"]);
});

test("happy path: connect, consent, six pages read, finalize, back to the app tab with the analysis", async ({ rig }) => {
  rig.stub.state.caps = { posts: 5, comments: 5, reactions: 5 };
  rig.stub.state.appPath = campaignPath;
  // The user is in a campaign's lead list, which opens the LinkedIn profile in a new tab; another
  // app tab is already on the campaign page the server will name.
  const app = await rig.openApp("/dashboard/proj_1/campaigns/camp_1?view=leads");
  const other = await rig.openApp("/dashboard/proj_1/campaigns/camp_1?view=old");
  const { page, popup } = await startCapture(rig, SLUG, app);
  await expect(heading(popup)).toHaveText(/^Reading /);
  await expect(popup.getByRole("progressbar")).toBeVisible();
  // The in-page overlay is there, says what it is (and, once, that Scouty never acts), and is closed to the page.
  await expect.poll(() => rig.overlayText(page)).toContain("Scouty never posts or messages for you.");
  expect(await page.evaluate(() => document.querySelector("scouty-capture-overlay")?.shadowRoot ?? null)).toBeNull();
  expect(await page.evaluate(() => document.querySelector("scouty-capture-overlay")?.getAttribute("aria-label"))).toBe("Scouty capture");

  await expect(heading(popup)).toHaveText("Done");
  await expect(popup.getByText("Profile · 3 posts · 2 comments · 2 reactions", { exact: true })).toBeVisible();
  await expect.poll(() => rig.overlayText(page)).toContain("Profile · 3 posts · 2 comments · 2 reactions");
  // The finished overlay holds the counts and its two buttons, and nothing technical.
  expect(await rig.overlayText(page)).not.toMatch(/never clicks|controls pressed|selector|expandText/);

  const capture = [...rig.stub.state.captures.values()][0]!;
  expect(capture.status).toBe("finalized");
  expect(capture.result).toMatchObject({ completeness: "complete" });
  expect(capture.manifest!.sections.map((s) => `${s.section}:${s.state}`)).toEqual(["profile:complete", "experience:complete", "skills:complete", "posts:complete", "comments:complete", "reactions:complete"]);
  const posts = capture.sections.get("posts")!.payload;
  expect(posts.browser).toBe("chrome");
  expect(posts.pageSlug).toBe(SLUG);
  expect(posts.blocks[0]).toMatchObject({ urn: "urn:li:activity:7130316800000000000", urnTime: "2023-11-14T22:13:20.000Z" });
  expect(posts.blocks[1]!.text).toContain("THE-TAIL-OF-POST-TWO"); // expanded with the allowed control
  expect(posts.blocks[2]).toMatchObject({ urn: "urn:li:ugcPost:7131078450000000001", urnTime: "2023-11-17T00:39:51.510Z" }); // a ugcPost link is a post id too
  expect(posts.blocks[2]!.text.startsWith(`Synthetic Person One reposted this\n3d\n`)).toBe(true);
  const comments = capture.sections.get("comments")!.payload;
  expect(comments.blocks[0]!.urn).toBe("urn:li:activity:7127722905600000000");
  expect(comments.blocks[0]!.text.endsWith("THE-LEAD-COMMENT: an invented reply that must survive clamping.")).toBe(true);
  const profile = capture.sections.get("profile")!.payload;
  expect(profile.profile).toMatchObject({ name: "Synthetic Person One", headline: "Head of Placeholder Operations at Example Fabrication Co" });
  expect(profile.profile!.sections.map((s) => s.label)).toEqual(["About", "Experience", "Education", "Skills", "Licenses & certifications", "Languages"]);
  expect(JSON.stringify(profile)).not.toMatch(/THIS-MUST-NEVER-BE-READ|OWNER-ONLY|STRANGER|AD-TEXT|NO-HEADING|PROFILE-ACTIVITY-SNIPPET/);
  expect(JSON.stringify(capture.sections.get("experience")!.payload)).not.toContain("AD-TEXT");
  // Every capture call carried the version headers and none carried a cookie.
  for (const request of rig.stub.state.requests.filter((r) => r.path.startsWith("/api/"))) {
    expect(request.headers["x-scouty-protocol"]).toBe("1");
    expect(request.headers.cookie).toBeUndefined();
  }
  // Six page loads, each exactly once; nothing else.
  expect(rig.linkedin.requests.filter((r) => r.path.startsWith("/in/")).map((r) => r.path)).toEqual(rig.linkedin.pagesOf(SLUG));
  expectReadOnly(rig, [SLUG]);
  expectOnlyExpandClicks(await rig.clicks(page));
  // About, the experience description and the long post: each "… more" pressed once; nothing else.
  expect((await rig.clicks(page)).map((c) => c.path)).toEqual([`/in/${SLUG}/`, `/in/${SLUG}/details/experience/`, `/in/${SLUG}/recent-activity/all/`]);

  // "Open in Scouty" shows the page the server named, with its full query, in the app tab that
  // opened LinkedIn: no new tab, the other app tab and the LinkedIn tab untouched.
  const pages = rig.context.pages().length;
  const linkedinUrl = page.url();
  await popup.getByRole("button", { name: "Open in Scouty" }).click();
  await expect.poll(() => app.url()).toBe(`http://scouty.test${campaignPath(SLUG)}`);
  expect(rig.context.pages().length).toBe(pages);
  expect(other.url()).toBe("http://scouty.test/dashboard/proj_1/campaigns/camp_1?view=old");
  expect(page.url()).toBe(linkedinUrl);
  // The popup ran under the strict CSP without a violation or an error.
  expect(rig.problems).toEqual([]);
});

test("signed out of LinkedIn: stops on the reduced profile and sends no content", async ({ rig }) => {
  const { page, popup } = await startCapture(rig, "signed-out-person");
  await expect(heading(popup)).toHaveText("Can't read this profile");
  const capture = [...rig.stub.state.captures.values()][0]!;
  expect(capture.result).toMatchObject({ completeness: "insufficient" });
  expect(capture.manifest!.stop).toBe("reduced_profile");
  expect(rig.stub.state.requests.filter((r) => r.method === "PUT")).toEqual([]);
  expect(JSON.stringify([...rig.stub.state.captures.values()])).not.toContain("REDUCED-VIEW-TEXT");
  expect(rig.linkedin.requests.filter((r) => r.path.startsWith("/in/")).map((r) => r.path)).toEqual(["/in/signed-out-person/"]);
  expectReadOnly(rig, ["signed-out-person"]);
  expect(await rig.clicks(page)).toEqual([]);
});

test("checkpoint mid-scroll: that section is discarded, earlier ones are kept, capture stops", async ({ rig }) => {
  const { page, popup } = await startCapture(rig, "checkpoint-person");
  await expect(heading(popup)).toHaveText("This site wants to check it's you");
  const capture = [...rig.stub.state.captures.values()][0]!;
  expect(capture.manifest!.stop).toBe("checkpoint");
  expect(capture.manifest!.sections.map((s) => `${s.section}:${s.state}:${s.reason}`)).toEqual([
    "profile:complete:null", "experience:complete:null", "skills:complete:null", "posts:skipped:checkpoint",
  ]);
  expect(capture.sections.has("posts")).toBe(false);
  expect(rig.stub.state.requests.some((r) => r.method === "PUT" && r.path.endsWith("/posts"))).toBe(false);
  expectReadOnly(rig, ["checkpoint-person"]);
  expectOnlyExpandClicks(await rig.clicks(page));
});

test("slug redirect: stops with the address LinkedIn uses and reads nothing from it", async ({ rig }) => {
  const { page, popup } = await startCapture(rig, SLUG);
  await expect(heading(popup)).toHaveText(/^Reading /);
  // While the profile page is being read, the person "renames" their profile: every later page redirects.
  const { SLUGS } = await import("./mock-linkedin.mjs");
  (SLUGS as Record<string, unknown>)["synthetic-person-one"] = { redirect: "renamed-person" };
  try {
    await expect(heading(popup)).toHaveText("This profile has moved");
    await expect(popup.getByText("Capture it from its new page.")).toBeVisible();
    await expect(popup.getByRole("button", { name: "Capture this page" })).toBeVisible();
    const capture = [...rig.stub.state.captures.values()][0]!;
    expect(capture.manifest!.stop).toBe("wrong_profile");
    expect(capture.manifest!.sections.map((s) => `${s.section}:${s.state}`)).toEqual(["profile:complete", "experience:skipped", "skills:skipped", "posts:skipped"]);
    expect(JSON.stringify([...capture.sections.values()].map((s) => s.payload.pageSlug))).not.toContain("renamed");
    expectReadOnly(rig, ["synthetic-person-one", "renamed-person"]);
    expectOnlyExpandClicks(await rig.clicks(page));
  } finally {
    (SLUGS as Record<string, unknown>)["synthetic-person-one"] = {};
  }
});

test("a section over the cap stops at the cap", async ({ rig }) => {
  const { page, popup } = await startCapture(rig, "many-posts-person");
  await expect(heading(popup)).toHaveText("Done");
  const posts = [...rig.stub.state.captures.values()][0]!.sections.get("posts")!.payload;
  expect(posts.blockCount).toBe(5);
  expect(posts.reachedCap).toBe(true);
  expect(posts.blocks).toHaveLength(5);
  expectReadOnly(rig, ["many-posts-person"]);
  expectOnlyExpandClicks(await rig.clicks(page));
});

test("a page where the window scrolls is read to the cap too", async ({ rig }) => {
  const { page, popup } = await startCapture(rig, "window-scroll-person");
  await expect(heading(popup)).toHaveText("Done");
  const posts = [...rig.stub.state.captures.values()][0]!.sections.get("posts")!.payload;
  expect(posts.blocks).toHaveLength(5);
  expectOnlyExpandClicks(await rig.clicks(page));
});

test("long posts clipped by CSS are read whole, not marked cut and not pressed", async ({ rig }) => {
  const { page, popup } = await startCapture(rig, "clipped-posts-person");
  await expect(heading(popup)).toHaveText("Done");
  const posts = [...rig.stub.state.captures.values()][0]!.sections.get("posts")!.payload;
  expect(posts.blocks).toHaveLength(5);
  const lazy = posts.blocks!.filter((block) => block.text.includes("Synthetic lazy post"));
  expect(lazy).toHaveLength(2);
  for (const block of lazy) {
    expect(block.text).toMatch(/END-OF-LAZY-\d+\.$/);
    expect(block.truncated).toBe(false);
  }
  expect((await rig.clicks(page)).filter((click) => click.path.endsWith("/recent-activity/all/"))).toHaveLength(1); // the fixture's own long post, whose rest is not on the page until pressed
});

test("the user presses Stop: the section being read is sent as partial, later ones are skipped", async ({ rig }) => {
  rig.stub.state.caps = { posts: 100, comments: 5, reactions: 5 };
  const { page, popup } = await startCapture(rig, "slow-person");
  await expect(heading(popup)).toHaveText("Reading posts…");
  await expect(popup.getByRole("progressbar")).toHaveAttribute("aria-valuetext", /^[5-9] of 100 posts$/, { timeout: 60_000 });
  await popup.getByRole("button", { name: "Stop" }).click();
  await expect(heading(popup)).toHaveText("Partly done");
  // What was read (posts in part; comments and reactions not at all), then why it is partial.
  await expect(popup.getByText(/^Profile · \d+ posts?$/)).toBeVisible();
  await expect(popup.getByText("You stopped early, so some parts are missing.")).toBeVisible();
  const capture = [...rig.stub.state.captures.values()][0]!;
  expect(capture.result).toMatchObject({ completeness: "partial" });
  expect(capture.manifest!.stop).toBe("user_stopped");
  expect(capture.manifest!.sections.map((s) => `${s.section}:${s.state}:${s.reason}`)).toEqual([
    "profile:complete:null", "experience:complete:null", "skills:complete:null", "posts:partial:user_stopped", "comments:skipped:user_stopped", "reactions:skipped:user_stopped",
  ]);
  expect(capture.sections.get("posts")!.blockCount).toBeGreaterThan(3);
  expect(rig.linkedin.requests.some((r) => r.path.includes("/recent-activity/comments/"))).toBe(false);
  expectReadOnly(rig, ["slow-person"]);
  expectOnlyExpandClicks(await rig.clicks(page));
});

test("reloading the page mid-capture: that page is read again and the capture finishes", async ({ rig }) => {
  rig.stub.state.caps = { posts: 8, comments: 5, reactions: 5 };
  const { page, popup } = await startCapture(rig, "slow-person");
  await expect(heading(popup)).toHaveText("Reading posts…");
  await expect(popup.getByRole("progressbar")).toHaveAttribute("aria-valuetext", /^[1-7] of 8 posts$/, { timeout: 60_000 });
  // The user reloads the tab: the reader's document is gone; the extension did not start this load.
  await page.reload();
  await expect(heading(popup)).toHaveText("Done", { timeout: 90_000 });
  const posts = "/in/slow-person/recent-activity/all/";
  expect(rig.linkedin.requests.filter((r) => r.path === posts)).toHaveLength(2);
  const capture = [...rig.stub.state.captures.values()][0]!;
  expect(capture.result).toMatchObject({ completeness: "complete" });
  // The posts page was read again from the start, as a new sequence.
  expect(capture.sections.get("posts")!.payload).toMatchObject({ seq: 2, blockCount: 8 });
  expectReadOnly(rig, ["slow-person"]);
  expectOnlyExpandClicks(await rig.clicks(page));
});

test("network cut during upload, then restored: resumes without loading any LinkedIn page again", async ({ rig }) => {
  const { page, popup } = await startCapture(rig, SLUG);
  await expect.poll(() => rig.stub.state.captures.size).toBe(1);
  // The Scouty API becomes unreachable; LinkedIn stays up, so reading goes on.
  rig.stub.fail(/^(PUT|POST|GET) \/api\/linkedin\/ext\/captures\//, "drop", 100_000);
  await expect(heading(popup)).toHaveText("You're offline", { timeout: 200_000 });
  expect([...rig.stub.state.captures.values()][0]!.status).toBe("open");
  const loadsBefore = rig.linkedin.requests.filter((r) => r.path.startsWith("/in/")).map((r) => r.path);
  expect(loadsBefore).toEqual(rig.linkedin.pagesOf(SLUG).slice(0, 4));

  rig.stub.clearFaults();
  rig.stub.state.requests.length = 0;
  await popup.getByRole("button", { name: "Try now" }).click();
  await expect(heading(popup)).toHaveText("Done");
  const capture = [...rig.stub.state.captures.values()][0]!;
  expect(capture.result).toMatchObject({ completeness: "complete" });
  // Resume asked what the server holds, sent what was missing and finalized.
  const calls = rig.stub.state.requests.map((r) => `${r.method} ${r.path.replace(capture.id, ":id")} ${r.status}`);
  expect(calls[0]).toBe("GET /api/linkedin/ext/captures/:id 200");
  expect(calls.at(-1)).toBe("POST /api/linkedin/ext/captures/:id/finalize 200");
  expect(calls.filter((c) => c.startsWith("PUT")).length).toBeGreaterThan(0);
  // No second page load on LinkedIn.
  expect(rig.linkedin.requests.filter((r) => r.path.startsWith("/in/")).map((r) => r.path)).toEqual(loadsBefore);
  expectReadOnly(rig, [SLUG]);
  expectOnlyExpandClicks(await rig.clicks(page));
});

test("access token expired mid-capture: one refresh, then the capture completes", async ({ rig }) => {
  const { page, popup } = await startCapture(rig, SLUG);
  await expect.poll(() => rig.stub.state.captures.size).toBe(1);
  rig.stub.expireAccessTokens();
  await expect(heading(popup)).toHaveText("Done");
  const refreshes = rig.stub.state.requests.filter((r) => r.path === "/oauth/token" && r.status === 200);
  expect(refreshes.length).toBe(2); // the code exchange at connect, and exactly one refresh
  expect(rig.stub.state.requests.some((r) => r.status === 401)).toBe(true);
  expect([...rig.stub.state.captures.values()][0]!.result).toMatchObject({ completeness: "complete" });
  expectReadOnly(rig, [SLUG]);
  expectOnlyExpandClicks(await rig.clicks(page));
});

test("connection revoked mid-capture: reading stops; reconnecting saves what was read", async ({ rig }) => {
  const { page, popup } = await startCapture(rig, SLUG);
  await expect.poll(() => rig.stub.state.captures.size).toBe(1);
  rig.stub.revokeAll();
  await expect(heading(popup)).toHaveText("Connect to Scouty again");
  await expect(popup.getByText("Do it in the next few minutes to save what was already read.")).toBeVisible();
  const loads = rig.linkedin.requests.filter((r) => r.path.startsWith("/in/")).length;
  expect([...rig.stub.state.captures.values()][0]!.status).toBe("open");
  await popup.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(heading(popup)).toHaveText("Partly done");
  await expect(popup.getByText("The connection ended, so some parts are missing.")).toBeVisible();
  const capture = [...rig.stub.state.captures.values()][0]!;
  expect(capture.status).toBe("finalized");
  expect(capture.manifest!.stop).toBe("signed_out_of_scouty");
  expect(capture.manifest!.sections.filter((s) => s.state === "skipped").every((s) => s.reason === "signed_out_of_scouty")).toBe(true);
  expect(rig.linkedin.requests.filter((r) => r.path.startsWith("/in/")).length).toBe(loads);
  expectReadOnly(rig, [SLUG]);
  expectOnlyExpandClicks(await rig.clicks(page));
});

test("the same profile started in a second browser profile takes the capture over; the first stops", async ({ rig }) => {
  const first = await startCapture(rig, SLUG);
  await expect(heading(first.popup)).toHaveText(/^Reading /);
  await expect.poll(() => rig.stub.state.captures.size).toBe(1);
  // The same Scouty user, in another Chrome profile with its own extension, starts the same profile.
  const other = await rig.secondProfile();
  const second = await startCapture(other, SLUG);
  await expect(heading(first.popup)).toHaveText("This capture stopped", { timeout: 200_000 });
  await expect(first.popup.getByText("It was restarted elsewhere or removed in Scouty.")).toBeVisible();
  await expect(heading(second.popup)).toHaveText("Done", { timeout: 200_000 });
  // One capture row, handed to the second profile and finalized by it; nothing from the first counts.
  expect(rig.stub.state.captures.size).toBe(1);
  const capture = [...rig.stub.state.captures.values()][0]!;
  expect(capture.status).toBe("finalized");
  expect(capture.result).toMatchObject({ completeness: "complete" });
  // The first profile stopped reading: its LinkedIn tab stays on the page it was on.
  // Watched for 3 s through the mock site's request log: no profile page is requested after the stop.
  const stoppedAt = first.page.url();
  const profileRequests = () => rig.linkedin.requests.filter((r) => r.path.startsWith("/in/")).length;
  const before = profileRequests();
  const watchUntil = Date.now() + 3000;
  await expect.poll(() => (profileRequests() === before && first.page.url() === stoppedAt ? Date.now() >= watchUntil : "moved"), { timeout: 6000, intervals: [250] }).toBe(true);
  expectReadOnly(rig, [SLUG]);
  expectOnlyExpandClicks(await rig.clicks(first.page));
  expectOnlyExpandClicks(await other.clicks(second.page));
});

test("extension below the minimum version: told to update, nothing is read", async ({ rig }) => {
  const { page, tabId } = await rig.openProfile(SLUG);
  const popup = await rig.openPopup(tabId);
  await rig.connect(popup);
  await expect(heading(popup)).toHaveText("Before you start");
  rig.stub.state.minVersion = "99.0.0";
  await popup.getByRole("button", { name: "Got it, capture" }).click();
  await expect(heading(popup)).toHaveText("Update Scouty");
  await expect(popup.getByRole("button", { name: "Update", exact: true })).toBeVisible();
  expect(rig.stub.state.captures.size).toBe(0);
  expect(rig.linkedin.requests.filter((r) => r.path.startsWith("/in/")).map((r) => r.path)).toEqual([`/in/${SLUG}/`]); // the user's own page load
  expect(await rig.clicks(page)).toEqual([]);
  expect(await page.evaluate(() => document.querySelector("scouty-capture-overlay"))).toBeNull();
});

test("recently captured: offers what Scouty has, and Capture again reads the profile again", async ({ rig }) => {
  rig.stub.state.caps = { posts: 0, comments: 0, reactions: 0 };
  // Without the coach route (an app before extension coach v1, or Scouty not answering it) the
  // popup offers Capture as in 0.1, and the { recent } answer is what says the profile is known.
  rig.stub.fail(/ext\/coach/, "500", 1000);
  const { page, popup } = await startCapture(rig, "no-activity-person");
  await expect(heading(popup)).toHaveText("Done");
  await popup.getByRole("button", { name: "Close", exact: true }).click();
  await expect(heading(popup)).toHaveText("Capture this profile");
  const loads = rig.linkedin.requests.filter((r) => r.path.startsWith("/in/")).length;
  await popup.getByRole("button", { name: "Capture", exact: true }).click();
  await expect(heading(popup)).toHaveText("Captured today");
  await expect(popup.getByRole("button", { name: "Open in Scouty" })).toBeVisible();
  // The page never stays on the "Sending to Scouty…" drawn while Scouty was asked.
  await expect.poll(() => rig.overlayText(page)).not.toContain("Sending to Scouty");
  // The { recent } answer names the app page (recent.appUrl). No app tab opened LinkedIn here:
  // "Open in Scouty" goes to the app tab already on that page, not a new tab.
  const app = await rig.openApp("/dashboard/analytics/linkedin?view=old");
  const pages = rig.context.pages().length;
  await popup.getByRole("button", { name: "Open in Scouty" }).click();
  await expect.poll(() => app.url()).toBe("http://scouty.test/dashboard/analytics/linkedin?linkedin=no-activity-person");
  expect(rig.context.pages().length).toBe(pages);
  expect(rig.linkedin.requests.filter((r) => r.path.startsWith("/in/")).length).toBe(loads); // nothing was read
  expect(rig.stub.state.captures.size).toBe(1);
  await popup.getByRole("button", { name: "Capture again" }).click();
  await expect(heading(popup)).toHaveText("Done");
  expect(rig.stub.state.captures.size).toBe(2);
  expect([...rig.stub.state.captures.values()].every((c) => c.status === "finalized")).toBe(true);
  expectReadOnly(rig, ["no-activity-person"]);
  expectOnlyExpandClicks(await rig.clicks(page));

  // A server that names a campaign page in its { recent } answer: that page, query and all, in the
  // app tab already on that campaign.
  rig.stub.state.appPath = campaignPath;
  await popup.getByRole("button", { name: "Close", exact: true }).click();
  await popup.getByRole("button", { name: "Capture", exact: true }).click();
  await expect(heading(popup)).toHaveText("Captured today");
  const campaign = await rig.openApp("/dashboard/proj_1/campaigns/camp_1?view=leads");
  const before = rig.context.pages().length;
  await popup.getByRole("button", { name: "Open in Scouty" }).click();
  await expect.poll(() => campaign.url()).toBe(`http://scouty.test${campaignPath("no-activity-person")}`);
  expect(app.url()).toBe("http://scouty.test/dashboard/analytics/linkedin?linkedin=no-activity-person");
  expect(rig.context.pages().length).toBe(before);
});

test("a profile with no activity: the activity sections are declared unavailable, not uploaded", async ({ rig }) => {
  rig.stub.state.caps = { posts: 5, comments: 5, reactions: 5 };
  const { page, popup } = await startCapture(rig, "no-activity-person");
  await expect(heading(popup)).toHaveText("Done");
  const capture = [...rig.stub.state.captures.values()][0]!;
  expect(capture.manifest!.sections.slice(3).map((s) => `${s.section}:${s.state}:${s.reason}`)).toEqual([
    "posts:unavailable:no_such_section", "comments:unavailable:no_such_section", "reactions:unavailable:no_such_section",
  ]);
  expect(capture.result).toMatchObject({ completeness: "complete", captured: { posts: 0, comments: 0, reactions: 0 } });
  expectReadOnly(rig, ["no-activity-person"]);
  expectOnlyExpandClicks(await rig.clicks(page));
});

test("permission not granted: the popup asks first and offers nothing else", async ({ rig }) => {
  // A required host permission cannot be removed by the extension itself, so the test does what a
  // user does: on the extension's details page it sets "Site access" to "On click", which withholds
  // both host permissions (the state Firefox starts in).
  const settings = await rig.context.newPage();
  await settings.goto(`chrome://extensions/?id=${rig.extensionId}`);
  await settings.evaluate(async (id) => {
    const dev = (globalThis as unknown as { chrome: { developerPrivate: { updateExtensionConfiguration(update: { extensionId: string; hostAccess: string }): Promise<void> } } }).chrome.developerPrivate;
    await dev.updateExtensionConfiguration({ extensionId: id, hostAccess: "ON_CLICK" });
  }, rig.extensionId);
  await settings.close();
  const sw = await rig.worker();
  expect(await sw.evaluate(() => chrome.permissions.contains({ origins: ["http://linkedin.test/in/*", "http://scouty.test/*"] }))).toBe(false);

  // Without the permission the extension cannot even see the tab's address: the newest tab is it.
  const page = await rig.context.newPage();
  await page.goto(`http://linkedin.test/in/${SLUG}/`);
  const tabId = await sw.evaluate(async () => Math.max(...(await chrome.tabs.query({})).map((tab) => tab.id ?? -1)));
  expect(await sw.evaluate(async (id) => (await chrome.tabs.get(id)).url ?? null, tabId)).toBeNull();
  const popup = await rig.openPopup(tabId);
  await expect(heading(popup)).toHaveText("Allow access");
  await expect(popup.getByRole("button", { name: "Allow" })).toBeVisible();
  await expect(popup.getByRole("button", { name: "Connect", exact: true })).toHaveCount(0);
  await expect(popup.getByRole("button", { name: "Capture", exact: true })).toHaveCount(0);
  expect(rig.stub.state.requests).toEqual([]);
  expect(rig.linkedin.requests.filter((r) => r.path.startsWith("/in/")).map((r) => r.path)).toEqual([`/in/${SLUG}/`]); // the user's own page load
  expectReadOnly(rig, [SLUG]);
  expect(await rig.clicks(page)).toEqual([]);
  expect(await page.evaluate(() => document.querySelector("scouty-capture-overlay"))).toBeNull();
});

test("the service worker is stopped mid-capture: it wakes, picks the capture up and finishes it, each page read once", async ({ rig }) => {
  rig.stub.state.caps = { posts: 8, comments: 0, reactions: 0 };
  const { page, popup } = await startCapture(rig, "slow-person");
  await expect(heading(popup)).toHaveText("Reading posts…");
  await expect(popup.getByRole("progressbar")).toHaveAttribute("aria-valuetext", /^[1-6] of 8 posts$/, { timeout: 60_000 });
  // Chrome stops an idle or misbehaving extension worker at will; here it is stopped through the
  // DevTools protocol (Target.closeTarget, what Puppeteer's WebWorker.close() does), mid-read of the
  // posts page. A marker in the worker's global scope shows that the one that finishes is a new one.
  const sw = await rig.worker();
  await sw.evaluate(() => { (globalThis as { __e2eFirstLife?: boolean }).__e2eFirstLife = true; });
  // (A persistent context has no Browser object, so the session is opened on a page; its Target domain sees every target.)
  const cdp = await rig.context.newCDPSession(page);
  const { targetInfos } = await cdp.send("Target.getTargets");
  const target = targetInfos.find((t) => t.type === "service_worker" && t.url === `chrome-extension://${rig.extensionId}/background.js`);
  expect(target).toBeDefined();
  await cdp.send("Target.closeTarget", { targetId: target!.targetId });
  await cdp.detach();

  await expect(heading(popup)).toHaveText("Done", { timeout: 90_000 });
  // The worker that finished is not the one that was stopped (Chrome reuses the target, and
  // Playwright's handle evaluates in whichever worker runs now).
  expect(await sw.evaluate(() => (globalThis as { __e2eFirstLife?: boolean }).__e2eFirstLife ?? false)).toBe(false);
  const capture = [...rig.stub.state.captures.values()][0]!;
  expect(capture.status).toBe("finalized");
  expect(capture.result).toMatchObject({ completeness: "complete" });
  expect(capture.manifest!.sections.map((s) => `${s.section}:${s.state}`)).toEqual(["profile:complete", "experience:complete", "skills:complete", "posts:complete"]);
  expect(capture.sections.get("posts")!.payload).toMatchObject({ pageSlug: "slow-person", blockCount: 8 });
  // Each page was loaded once: the restart re-read nothing (the watchdog's one re-read would be a second posts load).
  expect(rig.linkedin.requests.filter((r) => r.path.startsWith("/in/")).map((r) => r.path)).toEqual(rig.linkedin.pagesOf("slow-person").slice(0, 4));
  // Every section was sent once, and one finalize.
  const calls = rig.stub.state.requests.filter((r) => r.path.startsWith(`/api/linkedin/ext/captures/${capture.id}`)).map((r) => `${r.method} ${r.path.replace(capture.id, ":id")}`);
  expect(calls.filter((c) => c.startsWith("PUT")).sort()).toEqual(["experience", "posts", "profile", "skills"].map((s) => `PUT /api/linkedin/ext/captures/:id/sections/${s}`));
  expect(calls.filter((c) => c.endsWith("/finalize"))).toHaveLength(1);
  expectReadOnly(rig, ["slow-person"]);
  expectOnlyExpandClicks(await rig.clicks(page));
});

test("the page moves in-page to another profile during the posts read: nothing of it is sent, the capture stops as moved", async ({ rig }) => {
  rig.stub.state.caps = { posts: 100, comments: 0, reactions: 0 };
  const { page, popup } = await startCapture(rig, "slow-person");
  await expect(heading(popup)).toHaveText("Reading posts…");
  await expect(popup.getByRole("progressbar")).toHaveAttribute("aria-valuetext", /^[2-9] of 100 posts$/, { timeout: 60_000 });
  // LinkedIn's application moves to another profile without a page load: the address changes
  // (history.pushState) and the other profile's posts are drawn into the same list.
  await page.evaluate(() => {
    history.pushState({}, "", "/in/someone-else/recent-activity/all/");
    const list = document.querySelector("main#workspace [role='list'][data-component-type='LazyColumn']")!;
    for (const item of Array.from(list.children)) item.remove();
    const item = document.createElement("div");
    item.setAttribute("role", "listitem");
    item.setAttribute("componentkey", "someone-else-1");
    item.innerHTML = `<span data-testid="expandable-text-box">SECOND-PROFILE-TEXT of someone else.</span><a href="/feed/update/urn:li:activity:7130316800000099999/">View post</a>`;
    list.append(item);
  });
  await expect(heading(popup)).toHaveText("This profile has moved");
  const capture = [...rig.stub.state.captures.values()][0]!;
  expect(capture.status).toBe("finalized");
  expect(capture.manifest!.stop).toBe("wrong_profile");
  expect(capture.manifest!.sections.map((s) => `${s.section}:${s.state}:${s.reason}`)).toEqual([
    "profile:complete:null", "experience:complete:null", "skills:complete:null", "posts:skipped:wrong_profile",
  ]);
  // Nothing of the posts page was sent (not even what was read of the right profile before the move),
  // and nothing of the other profile at all.
  expect(capture.sections.has("posts")).toBe(false);
  expect(rig.stub.state.requests.some((r) => r.method === "PUT" && r.path.endsWith("/posts"))).toBe(false);
  expect([...capture.sections.values()].every((s) => s.payload.pageSlug === "slow-person")).toBe(true);
  expect(JSON.stringify([...rig.stub.state.captures.values()])).not.toMatch(/SECOND-PROFILE-TEXT|someone-else/);
  // The popup offers to capture the page the tab is on now.
  await expect(popup.getByRole("button", { name: "Capture this page" })).toBeVisible();
  // The move was in-page: no request for the other profile reached LinkedIn.
  expectReadOnly(rig, ["slow-person"]);
  expectOnlyExpandClicks(await rig.clicks(page));
});

test("LinkedIn sends the tab to a security check between sections: the verification screen, earlier sections kept", async ({ rig }) => {
  const slug = "checkpoint-redirect-person";
  const { page, popup } = await startCapture(rig, slug);
  await expect(heading(popup)).toHaveText("This site wants to check it's you");
  await expect(heading(popup)).not.toHaveText(/Sign in to this site|The page changed/);
  await expect.poll(() => new URL(page.url()).pathname).toBe("/checkpoint/challenge/AgHsyntheticChallenge/");
  const capture = [...rig.stub.state.captures.values()][0]!;
  expect(capture.status).toBe("finalized");
  expect(capture.manifest!.stop).toBe("checkpoint");
  expect(capture.manifest!.sections.map((s) => `${s.section}:${s.state}:${s.reason}`)).toEqual([
    "profile:complete:null", "experience:skipped:checkpoint", "skills:skipped:checkpoint", "posts:skipped:checkpoint",
  ]);
  expect([...capture.sections.keys()]).toEqual(["profile"]);
  // Nothing was read after the redirect: no later section page was asked for.
  expect(rig.linkedin.requests.filter((r) => r.path.startsWith("/in/")).map((r) => r.path)).toEqual([`/in/${slug}/`, `/in/${slug}/details/experience/`]);
  expectReadOnly(rig, [slug], ["/checkpoint/challenge/AgHsyntheticChallenge/"]);
  expectOnlyExpandClicks(await rig.clicks(page));
});

test("Disconnect pressed twice: one sign-out, the grant revoked once, back to Get started", async ({ rig }) => {
  const { tabId } = await rig.openProfile("synthetic-person-0001");
  const popup = await rig.openPopup(tabId);
  await rig.connect(popup);
  await expect(heading(popup)).toHaveText("Before you start");
  await popup.getByRole("button", { name: "Settings" }).click();
  const disconnect = popup.getByRole("button", { name: "Disconnect" });
  await expect(disconnect).toBeVisible();
  await disconnect.dblclick();
  await expect(heading(popup)).toHaveText("Get started with Scouty");
  expect(rig.stub.state.requests.filter((r) => r.path === "/oauth/revoke")).toHaveLength(1);
  expect([...rig.stub.state.grants.values()].every((grant) => grant.revoked)).toBe(true);
});

test("extension coach v1: the app's plan opens next to the profile with Copy; the quick check reads only the top of a profile", async ({ rig }) => {
  rig.stub.state.caps = { posts: 5, comments: 5, reactions: 5 };
  const { page, popup, tabId } = await startCapture(rig, SLUG);
  await expect(heading(popup)).toHaveText("Done");
  // Feature 1: "See results here" asks the app to write the plan and opens the panel on the page.
  await popup.getByRole("button", { name: "See results here" }).click();
  await expect(heading(popup)).toHaveText("Synthetic Person One");
  await expect.poll(() => page.evaluate(() => document.querySelector("scouty-capture-overlay") !== null)).toBe(true);
  await expect.poll(() => rig.overlayText(page)).toContain("Send an invite with a note");
  const panel = await rig.overlayText(page);
  // Feature 3 first, every line dated; then the fit (feature 2's levels) and the plan with Copy.
  // Redesign 2026-12-17: "Plan" with the steps done as a tag beside it, as in the popup.
  for (const words of ["Why reach out now", "Fit with your offer", "Plan", "0 of 7 done", "Copy"]) expect(panel).toContain(words);
  expect(panel).toMatch(/Why reach out now.*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}, \d{4}/s);
  for (const gone of ["Your team", "What's new", "Mark “"]) expect(panel).not.toContain(gone);
  // One analysis was started, in the app's plan shape.
  const entry = rig.stub.state.coachByKey.get(SLUG)!;
  expect(entry.run).toMatchObject({ status: "done" });
  expect(entry.plan!.steps.map((s) => s.stepKey)).toContain("reply:next");
  // Copy in the popup: the words go to the clipboard, nothing is sent anywhere.
  const requests = rig.stub.state.requests.length;
  await rig.context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await popup.getByRole("button", { name: "Copy" }).first().click();
  await expect(popup.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(rig.stub.state.requests.slice(requests).filter((r) => r.path !== "/api/linkedin/ext/coach" && r.path !== "/api/linkedin/ext/session")).toEqual([]);
  // "Open in Scouty" from the plan: the page the app named for the profile, its coach sheet over the
  // app's LinkedIn page (2026-12-17; it opened the app's home before), in a new app tab.
  const opened = rig.context.waitForEvent("page");
  await popup.getByRole("button", { name: "Open in Scouty" }).click();
  const app = await opened;
  await expect.poll(() => app.url()).toBe(`http://scouty.test/dashboard/analytics/linkedin?linkedin=${SLUG}`);
  await app.close();
  // Nothing more was read, and nothing was sent to LinkedIn.
  expect(rig.linkedin.requests.filter((r) => r.path.startsWith("/in/")).map((r) => r.path)).toEqual(rig.linkedin.pagesOf(SLUG));
  expectReadOnly(rig, [SLUG]);
  // A reload of the page (F5) brings the panel back next to the profile.
  await page.reload();
  await expect.poll(() => rig.overlayText(page)).toContain("Send an invite with a note");
  // A page that wiped the panel (as a site may), once the reload's own checks are over: a popup
  // opened now offers to show it again.
  await page.waitForTimeout(4_500);
  await page.evaluate(() => document.querySelector("scouty-capture-overlay")?.remove());
  const reopened = await rig.openPopup(tabId);
  await expect(reopened.getByRole("button", { name: "Show next to the profile" })).toBeVisible();
  // Shown again from that popup, then closed from it. (The first popup refreshes on its own timer and
  // may already have dropped its Close once the panel was wiped, so the steps use the fresh one.)
  await reopened.getByRole("button", { name: "Show next to the profile" }).click();
  await expect.poll(() => rig.overlayText(page)).toContain("Send an invite with a note");
  await reopened.getByRole("button", { name: "Close", exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.querySelector("scouty-capture-overlay") !== null)).toBe(false);
  await reopened.close();

  // Feature 2: the quick check of another profile reads only its top page and makes no capture.
  // (The harness finds a LinkedIn tab by its address, so the first one is closed.)
  await page.close();
  const other = await rig.openProfile("renamed-person");
  const quick = await rig.openPopup(other.tabId);
  await expect(heading(quick)).toHaveText("Capture this profile");
  const before = rig.linkedin.requests.filter((r) => r.path.startsWith("/in/renamed-person")).length;
  await quick.getByRole("button", { name: "Quick check first" }).click();
  // The person read heads the answer (2026-12-19), with the fit as a tag beside the name.
  await expect(heading(quick)).toHaveText("Synthetic Person One");
  await expect(quick.locator("[data-slot='fit']")).toBeVisible();
  // A first look, worded apart from the full analysis's fit (2026-12-20).
  await expect(quick.getByText("First look at the fit", { exact: false })).toBeVisible();
  await expect(quick.getByText("Fit with your offer", { exact: false })).toHaveCount(0);
  expect(rig.linkedin.requests.filter((r) => r.path.startsWith("/in/renamed-person")).length).toBe(before);
  expectOnlyExpandClicks(await rig.clicks(other.page));
  expect(rig.stub.state.captures.size).toBe(1);
  await quick.getByRole("button", { name: "Not now" }).click();
  await expect(heading(quick)).toHaveText("Capture this profile");
  expect(rig.problems).toEqual([]);
});

test("a step ticked in Scouty shows in the panel as soon as its tab is back in front, and in the popup as soon as it opens (2026-12-18)", async ({ rig }) => {
  rig.stub.state.caps = { posts: 5, comments: 5, reactions: 5 };
  const { page, popup, tabId } = await startCapture(rig, SLUG);
  await expect(heading(popup)).toHaveText("Done");
  await popup.getByRole("button", { name: "See results here" }).click();
  await expect.poll(() => rig.overlayText(page)).toContain("0 of 7 done");
  await popup.close();
  // Ticked in the app, its tab in front; then back on the LinkedIn tab: no reload needed.
  const app = await rig.openApp("/dashboard/analytics/linkedin");
  await app.bringToFront();
  rig.stub.state.coachByKey.get(SLUG)!.plan!.steps[0]!.status = "done";
  await app.waitForTimeout(1_000);
  await page.bringToFront();
  await expect.poll(() => rig.overlayText(page), { timeout: 2_000 }).toContain("1 of 7 done");
  // Ticked again, and the popup opened at once: it shows the kept plan without waiting for the app
  // (2026-12-19), and the app's answer redraws it a moment later.
  rig.stub.state.coachByKey.get(SLUG)!.plan!.steps[1]!.status = "done";
  const again = await rig.openPopup(tabId);
  await expect(heading(again)).toHaveText("Synthetic Person One");
  await expect(again.locator("[data-slot='plan-count']")).toHaveText("2 of 7 done", { timeout: 2_000 });
  expect(rig.problems).toEqual([]);
});

test("Scouty says a step was ticked: the plan is asked for at once, before the user is back; the panel and the popup are current on arrival (2026-12-19)", async ({ rig }) => {
  rig.stub.state.caps = { posts: 5, comments: 5, reactions: 5 };
  const { page, popup, tabId } = await startCapture(rig, SLUG);
  await expect(heading(popup)).toHaveText("Done");
  await popup.getByRole("button", { name: "See results here" }).click();
  await expect.poll(() => rig.overlayText(page)).toContain("0 of 7 done");
  await popup.close();
  // A distant app: every plan read takes 800 ms.
  rig.stub.slow(/coach/, 800);
  const app = await rig.openApp(`/dashboard/analytics/linkedin?linkedin=${SLUG}`);
  await app.bringToFront();
  await app.waitForTimeout(500);
  const asks = () => rig.stub.state.requests.filter((r) => r.path === "/api/linkedin/ext/coach").length;
  const before = asks();
  // The app saves the tick, then tells its own page (scouty src/lib/linkedin/ext-bridge.ts).
  rig.stub.state.coachByKey.get(SLUG)!.plan!.steps[0]!.status = "done";
  await app.evaluate((key) => window.postMessage({ source: "scouty-app", type: "linkedin-plan-changed", profileKey: key }, location.origin), SLUG);
  // Asked at once, while the user is still in Scouty.
  await expect.poll(asks, { timeout: 2_000 }).toBeGreaterThan(before);
  await app.waitForTimeout(1_200);
  const switched = Date.now();
  await page.bringToFront();
  await expect.poll(() => rig.overlayText(page), { timeout: 600, intervals: [50] }).toContain("1 of 7 done");
  const popupAt = Date.now();
  const again = await rig.openPopup(tabId);
  await expect(again.locator("[data-slot='plan-count']")).toHaveText("1 of 7 done", { timeout: 600 });
  expect(Date.now() - switched).toBeLessThan(2_500);
  expect(Date.now() - popupAt).toBeLessThan(1_500);
  // Another site may not say so: a page outside Scouty's origin is never listened to.
  const other = await rig.openProfile("renamed-person");
  const beforeOther = asks();
  rig.stub.state.coachByKey.get(SLUG)!.plan!.steps[1]!.status = "done";
  await other.page.evaluate((key) => window.postMessage({ source: "scouty-app", type: "linkedin-plan-changed", profileKey: key }, location.origin), SLUG);
  await other.page.waitForTimeout(1_000);
  expect(asks()).toBe(beforeOther);
  expect(rig.problems).toEqual([]);
});

test("Send feedback and Report a problem send to the Scouty team from the popup, and from the panel in a tab (2026-12-19)", async ({ rig }) => {
  rig.stub.state.caps = { posts: 5, comments: 5, reactions: 5 };
  const { page, popup } = await startCapture(rig, SLUG);
  await expect(heading(popup)).toHaveText("Done");
  // The popup's header: the form in place of the screen; Send waits for words.
  await popup.locator("header [data-action='reportProblem']").click();
  await expect(popup.locator("[data-slot='feedback'] h1")).toHaveText("Report a problem");
  await expect(popup.locator("[data-action='feedbackSend']")).toBeDisabled();
  await popup.locator("textarea").fill("The panel did not update after a tick.");
  await popup.locator("[data-action='feedbackSend']").click();
  await expect(popup.locator("[data-slot='feedback'][data-phase='sent']")).toContainText("replies to tester@example.invalid");
  expect(rig.stub.state.feedback).toEqual([expect.objectContaining({ kind: "problem", message: "The panel did not update after a tick.", browser: "chrome", screen: "doneComplete", version: expect.any(String) })]);
  await popup.locator("[data-action='feedbackDone']").click();
  await expect(heading(popup)).toHaveText("Done");
  // Offline: the words stay and the address is shown; back online, Try again sends once.
  await popup.locator("header [data-action='sendFeedback']").click();
  await popup.locator("textarea").fill("Love it.");
  // (The browser itself sends a POST again once when a kept-alive connection is cut, so the fault is set
  // for more drops than the extension's two tries.)
  rig.stub.fail(/feedback/, "drop", 4);
  await popup.locator("[data-action='feedbackSend']").click();
  await expect(popup.locator("[data-slot='feedback-error']")).toContainText("offline", { timeout: 10_000 });
  rig.stub.clearFaults();
  await expect(popup.locator("textarea")).toHaveValue("Love it.");
  await popup.locator("[data-action='feedbackSend']").click();
  await expect(popup.locator("[data-slot='feedback'][data-phase='sent']")).toBeVisible();
  expect(rig.stub.state.feedback.map((item) => item.message)).toEqual(["The panel did not update after a tick.", "Love it."]);
  // The header's Settings and the form take turns: Settings closes the form, the form closes Settings.
  await popup.locator("header [data-action='reportProblem']").click();
  await expect(popup.locator("[data-slot='feedback'] h1")).toHaveText("Report a problem");
  // Each switch shows its screen at once (no old screen in between): Settings is kept from the opening.
  await popup.locator("header [data-action='openSettings']").click();
  await expect(heading(popup)).toHaveText("Settings", { timeout: 300 });
  await expect(popup.locator("[data-slot='feedback']")).toHaveCount(0);
  await popup.locator("header [data-action='sendFeedback']").click();
  await expect(popup.locator("[data-slot='feedback'] h1")).toHaveText("Send feedback", { timeout: 300 });
  await expect(popup.locator("header [data-action='closeSettings']")).toHaveCount(0);
  await popup.locator("[data-action='feedbackCancel']").click();
  await expect(heading(popup)).toHaveText("Done", { timeout: 300 });
  await popup.locator("header [data-action='openSettings']").click();
  await expect(heading(popup)).toHaveText("Settings", { timeout: 300 });
  await popup.locator("header [data-action='closeSettings']").click();
  await expect(heading(popup)).toHaveText("Done", { timeout: 300 });
  // From the panel: the form opens in a tab of its own.
  await popup.getByRole("button", { name: "See results here" }).click();
  await expect.poll(() => rig.overlayText(page)).toContain("0 of 7 done");
  // Over a plan in two columns, the form and Settings keep the popup's width: no resize while switching.
  const frameWidth = () => popup.evaluate(() => Math.round(document.querySelector("[data-view]")!.getBoundingClientRect().width));
  await expect.poll(frameWidth).toBe(800);
  await popup.locator("header [data-action='reportProblem']").click();
  expect(await frameWidth()).toBe(800);
  await popup.locator("header [data-action='openSettings']").click();
  await expect(heading(popup)).toHaveText("Settings", { timeout: 300 });
  expect(await frameWidth()).toBe(800);
  await popup.locator("header [data-action='closeSettings']").click();
  await expect(popup.locator("[data-view]")).toHaveAttribute("data-layout", "wide", { timeout: 300 });
  const opened = rig.context.waitForEvent("page");
  await clickOverlay(rig, page, "sendFeedback");
  const tab = await opened;
  await tab.waitForLoadState();
  expect(tab.url()).toMatch(/popup\.html#feedback$/);
  await expect(tab.locator("[data-slot='feedback'] h1")).toHaveText("Send feedback");
  await tab.locator("textarea").fill("From the panel.");
  await tab.locator("[data-action='feedbackSend']").click();
  await expect(tab.locator("[data-slot='feedback'][data-phase='sent']")).toBeVisible();
  expect(rig.stub.state.feedback.at(-1)).toMatchObject({ kind: "feedback", message: "From the panel.", screen: "panel" });
  expect(rig.problems).toEqual([]);
});

test("a finished capture's screen goes when its tab moves to another profile: the popup shows that profile, the card goes (2026-12-18)", async ({ rig }) => {
  rig.stub.state.caps = { posts: 5, comments: 5, reactions: 5 };
  const { page, popup, tabId } = await startCapture(rig, SLUG);
  await expect(heading(popup)).toHaveText("Done");
  await expect.poll(() => rig.overlayText(page)).toContain("Done");
  await popup.close();
  // Another page of the same profile: the result stays.
  await page.goto(`http://linkedin.test/in/${SLUG}/details/experience/`);
  await page.waitForTimeout(1_000);
  const same = await rig.openPopup(tabId);
  await expect(heading(same)).toHaveText("Done");
  await same.close();
  // Another profile in the same tab: the result goes; the popup shows that profile's own state.
  await page.goto("http://linkedin.test/in/renamed-person/");
  await expect.poll(() => page.evaluate(() => document.querySelector("scouty-capture-overlay") !== null)).toBe(false);
  const other = await rig.openPopup(tabId);
  await expect(heading(other)).toHaveText("Capture this profile");
  // Back on the captured profile: its own state (Captured today or its plan), not a stale "Done".
  await page.goto(`http://linkedin.test/in/${SLUG}/`);
  const back = await rig.openPopup(tabId);
  await expect(heading(back)).not.toHaveText("Done");
  expect(rig.problems).toEqual([]);
});

test("a finished capture's result goes too when LinkedIn moves to another profile without a page load (2026-12-18)", async ({ rig }) => {
  rig.stub.state.caps = { posts: 5, comments: 5, reactions: 5 };
  const { page, popup, tabId } = await startCapture(rig, SLUG);
  await expect(heading(popup)).toHaveText("Done");
  await expect.poll(() => rig.overlayText(page)).toContain("Done");
  await popup.close();
  // LinkedIn's application changes the address in place (history.pushState), as when a name is clicked.
  await page.evaluate(() => history.pushState({}, "", "/in/someone-else/"));
  await expect.poll(() => page.evaluate(() => document.querySelector("scouty-capture-overlay") !== null)).toBe(false);
  const other = await rig.openPopup(tabId);
  await expect(heading(other)).toHaveText("Capture this profile");
  expect(rig.problems).toEqual([]);
});

test("quick check without an offer in Scouty: the person read is named, the reason is said, and Add your website opens Scouty (2026-12-19)", async ({ rig }) => {
  rig.stub.state.offer = false;
  rig.stub.state.caps = { posts: 5, comments: 5, reactions: 5 };
  // The one-time notice is accepted with a first capture; the quick check is then on another profile.
  const first = await startCapture(rig, SLUG);
  await expect(heading(first.popup)).toHaveText("Done");
  await first.popup.close();
  await first.page.close();
  const { page, tabId } = await rig.openProfile("renamed-person");
  const popup = await rig.openPopup(tabId);
  await expect(heading(popup)).toHaveText("Capture this profile");
  await popup.getByRole("button", { name: "Quick check first" }).click();
  // The page was read: its name is the title and its headline is under it.
  await expect(heading(popup)).toHaveText("Synthetic Person One", { timeout: 30_000 });
  await expect(popup.locator("[data-slot='headline']")).not.toBeEmpty();
  await expect(popup.getByText("doesn't know what you sell yet", { exact: false })).toBeVisible();
  await expect(popup.locator("[data-action='capture']")).toBeEnabled();
  expect(rig.stub.state.captures.size).toBe(1);
  // Add your website: the app's home, where the website is set.
  const opened = rig.context.waitForEvent("page");
  await popup.locator("[data-action='addWebsite']").click();
  const app = await opened;
  await app.waitForLoadState();
  expect(new URL(app.url()).pathname).toBe("/dashboard");
  // Once Scouty knows the offer, Check again judges the fit.
  rig.stub.state.offer = true;
  await popup.bringToFront();
  await popup.locator("[data-action='quickCheck']").click();
  await expect(popup.locator("[data-slot='fit']")).toBeVisible({ timeout: 30_000 });
  await expect(heading(popup)).toHaveText("Synthetic Person One");
  expectOnlyExpandClicks(await rig.clicks(page));
  expect(rig.problems).toEqual([]);
});

test("a capture's result stays in its tab; a popup opened on another profile in another tab shows that profile (2026-12-19)", async ({ rig }) => {
  rig.stub.state.caps = { posts: 5, comments: 5, reactions: 5 };
  const { page, popup } = await startCapture(rig, SLUG);
  await expect(heading(popup)).toHaveText("Done");
  await popup.close();
  const other = await rig.openProfile("renamed-person");
  const second = await rig.openPopup(other.tabId);
  await expect(heading(second)).toHaveText("Capture this profile");
  await expect(second.getByRole("button", { name: "Quick check first" })).toBeEnabled();
  await expect.poll(() => page.evaluate(() => document.querySelector("scouty-capture-overlay") !== null)).toBe(false);
  expect(rig.problems).toEqual([]);
});
