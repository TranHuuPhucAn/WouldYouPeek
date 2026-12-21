import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ApiErrorResponse } from "@/contracts/challenge";
import type {
  LibraryListResponse,
  LibraryScenarioPreview,
} from "@/contracts/library";
import { TENZ_PLAYER_ID, type PlayerListResponse } from "@/contracts/player";
import type {
  CreateSessionResponse,
  SessionHistoryResponse,
  SessionMutationResponse,
} from "@/contracts/session";
import demos from "../../supabase/fixtures/demo-scenarios.json";
import {
  createDraftFixture,
  createVerifiedCreator,
  publishScenarioFixture,
  validContent,
} from "../integration/helpers/creator-scenarios";
import { fixtureSql, sqlLiteral } from "../integration/helpers/database";
import {
  createPlaylist,
  publishPlaylist,
  publishReviewed,
  reviewPlaylist,
  savePlaylist,
  saveProfile,
  selected,
} from "../integration/helpers/playlists";
import {
  cleanupTestUsers,
  createVerifiedTestUser,
  type TestUser,
} from "../integration/helpers/test-users";
import {
  api,
  appOrigin,
  loginBrowser,
  page,
  type Browser,
} from "./helpers/browser";

import { parseHtml } from "./helpers/html.mjs";
import { launchChrome, restrictToApp } from "./helpers/chrome";
import { expectLibraryResume } from "./helpers/library";

type PageResult = Awaited<ReturnType<typeof page>>;
function expectRedirect(result: PageResult, destination: string) {
  let location: string | null;
  if ([307, 308].includes(result.response.status)) {
    location = result.response.headers.get("location");
  } else {
    // Next may flush a shell before an asynchronous page redirect is known.
    expect(result.response.status).toBe(200);
    const meta = result.html.match(
      /<meta\b[^>]*http-equiv="refresh"[^>]*>/i,
    )?.[0];
    expect(meta).toBeTruthy();
    location = meta?.match(/content="\d+;url=([^"]+)"/i)?.[1] ?? null;
  }
  expect(location).toBeTruthy();
  const url = new URL(location!, appOrigin());
  expect(url.origin).toBe(appOrigin());
  expect(`${url.pathname}${url.search}`).toBe(destination);
}

function expectUnavailable(result: PageResult) {
  expect([200, 404]).toContain(result.response.status);
  expect(result.html).toContain("Player unavailable");
  // Streamed notFound responses use 200 plus noindex rather than an HTTP 404.
  if (result.response.status === 200)
    expect(result.html).toMatch(
      /<meta\b(?=[^>]*name="robots")(?=[^>]*content="noindex")[^>]*>/,
    );
}

function expectSafePreview(preview: LibraryScenarioPreview) {
  expect(Object.keys(preview).sort()).toEqual([
    "contentVersion",
    "context",
    "editorialOrigin",
    "id",
    "mediaStatus",
    "order",
    "player",
    "provenance",
    "publishedAt",
    "setup",
    "source",
    "title",
    "topic",
  ]);
  const forbidden = new Set([
    "question",
    "options",
    "decision",
    "knownFacts",
    "unknowns",
    "reveal",
    "answer",
    "analysis",
    "observedAction",
    "optionFeedback",
    "ownerId",
    "creatorId",
    "email",
    "draft",
    "storageKey",
    "storagePath",
    "signedUrl",
  ]);
  function inspect(value: unknown) {
    if (!value || typeof value !== "object") return;
    for (const [key, nested] of Object.entries(value)) {
      expect(forbidden.has(key), `Public preview must not contain ${key}`).toBe(
        false,
      );
      inspect(nested);
    }
  }
  inspect(preview);
}

function cursor(value: Record<string, unknown>) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

describe("public player Library through real Next HTTP routes", () => {
  const users: TestUser[] = [];
  const playerName = "Aster";
  let emptyLearner: Browser, unverified: Browser;
  let unverifiedUser: TestUser;
  let playerId: string, draftId: string;
  const publishedIds: string[] = [];
  const playlistTitles = [
    "Holding the short angle while your teammate rotates with the last flash",
    "Trading through smoke",
    "Playing for time",
    "Choosing when to rotate",
    "Retaking the site",
    "First contact",
  ];
  const scenarioBrowsers: Browser[] = [];
  const scenarioLearners: TestUser[] = [];

  beforeAll(async () => {
    appOrigin();
    const dormant = await createVerifiedTestUser();
    users.push(dormant);
    emptyLearner = await loginBrowser(dormant);
    unverifiedUser = await createVerifiedTestUser();
    users.push(unverifiedUser);
    unverified = await loginBrowser(unverifiedUser);
    // Preserve genuine SSR cookies while making the database verification gate fail.
    // Auth metadata stays confirmed; this fixture specifically tests the DB boundary.
    const changed = fixtureSql(
      `update public.profiles set email_verified_at=null where user_id=${sqlLiteral(unverifiedUser.id)} returning user_id;`,
    );
    expect(changed).toBe(unverifiedUser.id);
    for (let index = 0; index <= demos.length; index++) {
      const user = await createVerifiedTestUser();
      users.push(user);
      scenarioLearners.push(user);
      scenarioBrowsers.push(await loginBrowser(user));
    }
    const creator = await createVerifiedCreator();
    // Published fixture ownership is retained in the disposable project because
    // immutable scenario history must not be bypassed for test cleanup.
    for (let index = 0; index < 8; index++) {
      const content = validContent();
      content.source.player = playerName;
      content.title =
        index === 7
          ? "Holding the short angle while your teammate crosses through smoke with the last flash"
          : `Aster scenario ${index + 1}`;
      if (index === 7) content.analysis.author = "ai-assisted";
      publishedIds.push((await publishScenarioFixture(creator, content)).id);
    }
    const draft = validContent();
    draft.source.player = playerName;
    draft.title = `${playerName} unpublished scenario`;
    draftId = (await createDraftFixture(creator, draft)).id;
    const preview = await api<LibraryScenarioPreview>(
      null,
      `/api/library/scenarios/${publishedIds[0]}`,
    );
    expect(preview.response.status).toBe(200);
    playerId = preview.data.player.id;
    // A single alias search spans a second page, including another full row.
    const names = [
      "Aster",
      "Beryl",
      "Cedar",
      "Dawn",
      "Ember",
      "Flint",
      "Gale",
      "Harborlight",
      "Iris",
      "Juniper",
      "Kite",
      "Lark",
      "Merlin",
    ];
    const selections = [];
    for (const name of names.slice(1)) {
      const count = name === "Beryl" || name === "Merlin" ? 6 : 1;
      for (let n = 1; n <= count; n++) {
        const content = validContent();
        content.source.player = name;
        content.title = `${name} decision ${n}`;
        const published = await publishScenarioFixture(creator, content);
        if (n === 1 && selections.length < 4)
          selections.push(selected(published));
      }
    }
    fixtureSql(`insert into private.player_aliases(normalized_key,player_id)
      select 'side lane ' || normalized_key, id from public.players
      where display_name in (${names.map((name) => sqlLiteral(name)).join(",")});`);
    await saveProfile(creator, "Side Lane Coaching");
    for (const title of playlistTitles.slice(1).reverse())
      await publishPlaylist(creator, selections.slice(0, 2), title);
    const draftPlaylist = await createPlaylist(
      creator,
      selections,
      playlistTitles[0],
    );
    const long = await savePlaylist(creator, draftPlaylist, {
      ...draftPlaylist.draft.content,
      description:
        "The spike is down and your teammate is still rotating. Compare four perspectives on holding a narrow angle, timing your last flash and choosing when to swing together.",
    });
    await publishReviewed(creator, await reviewPlaylist(creator, long));
  }, 60000);

  afterAll(async () => {
    await cleanupTestUsers(users);
  });

  it("exposes only published counts and setup previews to guests and DB-unverified accounts", async () => {
    for (const browser of [null, unverified]) {
      for (const path of ["/library", "/library/playlists"]) {
        const catalogue = parseHtml(
          (await page(browser, path + "?query=side%20lane&progress=completed"))
            .html,
        );
        expect(
          catalogue.querySelector('nav[aria-label="Progress"]'),
        ).toBeNull();
        expect(catalogue.querySelector("main article")).not.toBeNull();
      }
      const groups = await api<PlayerListResponse>(
        browser,
        `/api/library/players?${new URLSearchParams({ query: playerName })}`,
      );
      expect(groups.response.status).toBe(200);
      expect(groups.data.players).toHaveLength(1);
      const group = groups.data.players[0];
      expect(group.player).toEqual({ id: playerId, displayName: playerName });
      expect(group.scenarioCount).toBe(8);
      expect(group.scenarios).toHaveLength(3);
      for (const preview of group.scenarios) {
        expect(publishedIds).toContain(preview.id);
        expectSafePreview(preview);
      }
      const listing = await api<LibraryListResponse>(
        browser,
        `/api/library/scenarios?playerId=${playerId}`,
      );
      expect(listing.response.status).toBe(200);
      expect(listing.data.scenarios.map((item) => item.id).sort()).toEqual(
        [...publishedIds].sort(),
      );
      expect(listing.data.nextCursor).toBeNull();
      for (const preview of listing.data.scenarios) expectSafePreview(preview);
      expect(
        (await api(browser, `/api/library/scenarios/${draftId}`)).response
          .status,
      ).toBe(404);
    }
    const denied = await api<ApiErrorResponse>(unverified, "/api/sessions", {
      requestId: randomUUID(),
      target: { kind: "scenario", scenarioId: demos[0].id },
    });
    expect(denied.response.status).toBe(403);
    expect(denied.data.error.code).toBe("EMAIL_NOT_VERIFIED");
    expect(
      (
        await api(null, "/api/sessions", {
          requestId: randomUUID(),
          target: { kind: "scenario", scenarioId: demos[0].id },
        })
      ).response.status,
    ).toBe(401);
  });

  it("recovers from a missing page and an unavailable player by keyboard at phone width", async () => {
    const origin = appOrigin();
    const browser = await launchChrome();
    try {
      const context = await browser.newContext({
        baseURL: origin,
        viewport: { width: 320, height: 720 },
        reducedMotion: "reduce",
      });
      await restrictToApp(context, origin);
      const tab = await context.newPage();
      const main = tab.getByRole("main");
      await tab.goto("/missing-page");
      await main.getByRole("link", { name: "Back to home" }).press("Enter");
      await tab.waitForURL(origin + "/");
      for (const player of [randomUUID(), "not-a-player"]) {
        await tab.goto("/library/players/" + player);
        await main
          .getByRole("heading", { name: "Player unavailable" })
          .waitFor();
        expect(
          await tab.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(320);
        await main
          .getByRole("link", { name: "Back to Library" })
          .press("Enter");
        await tab.getByRole("searchbox").waitFor();
        expect(new URL(tab.url()).pathname).toBe("/library");
      }
      await tab.goto("/history");
      await tab.getByRole("button", { name: "Sign in", exact: true }).waitFor();
      expect(new URL(tab.url()).searchParams.get("returnTo")).toBe("/history");
    } finally {
      await browser.close();
    }
  });

  it("restores all scrolled rows after changing a player's tab with motion enabled", async () => {
    const origin = appOrigin();
    const browser = await launchChrome();
    try {
      const context = await browser.newContext({
        baseURL: origin,
        viewport: { width: 1280, height: 900 },
        reducedMotion: "no-preference",
      });
      await restrictToApp(context, origin);
      const tab = await context.newPage();
      const user = scenarioBrowsers[0];
      await context.addCookies(
        [...user.jar].map(([name, value]) => ({ name, value, url: origin })),
      );
      await tab.goto("/library?query=side%20lane&progress=unplayed");
      const originUrl = tab.url();
      const row = (name: string) =>
        tab.getByRole("region", { name, exact: true });
      async function advance(player: string) {
        const next = row(player).getByRole("button", { name: /Next/ });
        const movement = await next.evaluateHandle((button) => ({
          finished: new Promise<void>((resolve) => {
            const track = document.getElementById(
              button.getAttribute("aria-controls")!,
            )!;
            track.addEventListener("scrollend", () => resolve(), {
              once: true,
            });
          }),
        }));
        await next.click();
        await movement.evaluate(({ finished }) => finished);
        await movement.dispose();
      }
      await advance("Aster");
      await advance("Aster");
      await advance("Beryl");
      await tab.getByRole("button", { name: "Load more players" }).click();
      await advance("Merlin");
      const players = ["Aster", "Beryl", "Merlin"];
      const offsets = () =>
        Promise.all(
          players.map((player) =>
            row(player)
              .getByRole("article")
              .first()
              .evaluate((card) => card.getBoundingClientRect().left),
          ),
        );
      const all = row("Merlin").getByRole("link", { name: /View all Merlin/ });
      await all.focus();
      const before = await offsets();
      const position = await all.boundingBox();
      await all.press("Enter");
      await tab.getByRole("link", { name: "Playlists (0)" }).click();
      await tab.getByText("No matching playlists.").waitFor();
      await tab.getByRole("link", { name: "Back to Library" }).click();
      await all.waitFor();
      expect(tab.url()).toBe(originUrl);
      expect(
        await all.evaluate((link) => link === document.activeElement),
      ).toBe(true);
      expect(await all.boundingBox()).toEqual(position);
      expect(await offsets()).toEqual(before);
      for (const player of players)
        expect(
          await row(player)
            .getByRole("button", { name: /Previous/ })
            .isEnabled(),
        ).toBe(true);
    } finally {
      await browser.close();
    }
  }, 60000);

  it("searches aliases and retries one row without replacing its neighbours", async () => {
    const origin = appOrigin();
    const browser = await launchChrome();
    try {
      const context = await browser.newContext({
        baseURL: origin,
        viewport: { width: 1440, height: 900 },
        reducedMotion: "reduce",
      });
      await restrictToApp(context, origin);
      const tab = await context.newPage();
      await tab.goto("/library");
      await tab.getByRole("searchbox").fill("side lane");
      await tab.getByRole("button", { name: "Search", exact: true }).click();
      const row = tab.getByRole("region", { name: playerName, exact: true });
      await row.getByText("8 scenarios", { exact: true }).waitFor();
      const cards = row.getByRole("article").getByRole("link");
      expect(
        await cards.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href")),
        ),
      ).toEqual(
        publishedIds
          .slice(-6)
          .reverse()
          .map((id) => `/library/${id}`),
      );
      await tab.route("**/api/library/scenarios?*", (route) => route.abort(), {
        times: 1,
      });
      await row.getByRole("button", { name: /Next/ }).click();
      await row.getByRole("alert").waitFor();
      expect(await tab.getByRole("searchbox").inputValue()).toBe("side lane");
      expect(await cards.count()).toBe(6);
      await tab
        .getByRole("region", { name: "Beryl", exact: true })
        .getByRole("button", { name: /Next/ })
        .click();
      const retry = row.getByRole("button", { name: /Retry/ });
      await retry.focus();
      await retry.press("Enter");
      await row
        .getByRole("link", { name: "Aster scenario 1", exact: true })
        .waitFor({ state: "attached" });
      expect(await cards.count()).toBe(8);
      expect(await row.getByRole("alert").count()).toBe(0);
      expect(await tab.getByRole("searchbox").inputValue()).toBe("side lane");
      expect(
        await row
          .getByRole("link", { name: "Aster scenario 2", exact: true })
          .evaluate((link) => link === document.activeElement),
      ).toBe(true);
      const opener = row.getByRole("link", {
        name: "Aster scenario 2",
        exact: true,
      });
      const original = tab.url();
      const href = await opener.getAttribute("href");
      const position = () =>
        opener.evaluate((link) => [scrollY, link.getBoundingClientRect().left]);
      const before = await position();
      await opener.press("Enter");
      const preview = tab.getByRole("dialog", { name: "Scenario preview" });
      await preview
        .getByRole("heading", { name: "Aster scenario 2" })
        .waitFor();
      expect(new URL(tab.url()).pathname).toBe(href);
      await tab.goBack();
      await preview.waitFor({ state: "detached" });
      expect(tab.url()).toBe(original);
      expect(
        await opener.evaluate((link) => link === document.activeElement),
      ).toBe(true);
      expect(await position()).toEqual(before);
      expect(await cards.count()).toBe(8);
      await tab.getByRole("button", { name: "Load more players" }).click();
      const last = tab.getByRole("region", { name: "Merlin", exact: true });
      await last.getByRole("heading", { name: "Merlin" }).first().waitFor();
      expect(await last.getByRole("article").count()).toBe(6);
      expect(await cards.count()).toBe(8);
      const all = last.getByRole("link", { name: /View all Merlin/ });
      await all.focus();
      const libraryPosition = await position();
      await all.press("Enter");
      await tab.getByRole("heading", { level: 1, name: "Merlin" }).waitFor();
      await tab.getByRole("link", { name: "Scenarios (6)" }).waitFor();
      const grid = tab.getByRole("region", { name: "Merlin scenarios" });
      const cardTops = await grid
        .getByRole("article")
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getBoundingClientRect().top),
        );
      expect(cardTops).toHaveLength(6);
      expect(cardTops[5]).toBeGreaterThan(cardTops[0]);
      await tab.getByRole("link", { name: "Playlists (0)" }).click();
      await tab
        .getByText("No published playlists for this player yet.")
        .waitFor();
      await tab.getByRole("link", { name: "Back to Library" }).click();
      await all.waitFor();
      expect(tab.url()).toBe(original);
      expect(
        await all.evaluate((link) => link === document.activeElement),
      ).toBe(true);
      expect(await position()).toEqual(libraryPosition);
      expect(await cards.count()).toBe(8);
    } finally {
      await browser.close();
    }
  }, 60000);

  it("keeps the alias across tabs and retries the mixed Playlist row in place", async () => {
    const origin = appOrigin();
    const browser = await launchChrome();
    try {
      const context = await browser.newContext({
        baseURL: origin,
        viewport: { width: 1440, height: 900 },
        reducedMotion: "reduce",
      });
      await restrictToApp(context, origin);
      const tab = await context.newPage();
      await tab.goto("/library");
      const search = tab.getByRole("searchbox");
      await search.fill("side lane");
      await tab.getByRole("link", { name: "Playlists", exact: true }).click();
      const row = tab.getByRole("region", { name: "Playlists", exact: true });
      const titles = row.getByRole("heading", { level: 3 });
      await titles.first().waitFor();
      expect(await search.inputValue()).toBe("side lane");
      expect(await titles.allTextContents()).toEqual(
        playlistTitles.slice(0, 4),
      );
      await tab.route("**/api/library/playlists?*", (route) => route.abort(), {
        times: 1,
      });
      await row.getByRole("button", { name: "Next playlist" }).click();
      await row.getByRole("alert").waitFor();
      expect(await titles.allTextContents()).toEqual(
        playlistTitles.slice(0, 4),
      );
      await row
        .getByRole("button", { name: "Retry loading playlists" })
        .press("Enter");
      await row
        .getByRole("link", { name: playlistTitles[5] })
        .waitFor({ state: "attached" });
      expect(await titles.allTextContents()).toEqual(playlistTitles);
      const opener = row.getByRole("link", { name: playlistTitles[5] });
      await opener.focus();
      const original = tab.url();
      await opener.press("Enter");
      const preview = tab.getByRole("dialog", { name: "Playlist preview" });
      await preview.getByRole("heading", { name: playlistTitles[5] }).waitFor();
      expect(
        await preview
          .getByRole("list", { name: "Play order" })
          .getByRole("listitem")
          .count(),
      ).toBe(2);
      await tab.keyboard.press("Escape");
      await preview.waitFor({ state: "detached" });
      await tab.waitForURL(original);
      expect(
        await opener.evaluate((link) => document.activeElement === link),
      ).toBe(true);
      expect(await titles.allTextContents()).toEqual(playlistTitles);
      expect(await search.inputValue()).toBe("side lane");
      const featured = row
        .getByRole("link", { name: "Cedar", exact: true })
        .first();
      await featured.click();
      await tab.getByRole("heading", { level: 1, name: "Cedar" }).waitFor();
      expect(
        await tab
          .getByRole("link", { name: "Playlists (6)" })
          .getAttribute("aria-current"),
      ).toBe("page");
      const collection = tab.getByRole("region", { name: "Cedar playlists" });
      expect(await collection.getByRole("article").count()).toBe(6);
      expect(
        await collection
          .getByRole("link", { name: "Beryl", exact: true })
          .count(),
      ).toBe(6);
      const gridOpener = collection.getByRole("link", {
        name: playlistTitles[0],
      });
      await gridOpener.click();
      await preview.getByRole("heading", { name: playlistTitles[0] }).waitFor();
      expect(
        await preview
          .getByRole("list", { name: "Play order" })
          .getByRole("listitem")
          .count(),
      ).toBe(4);
      await preview.getByRole("button", { name: "Close preview" }).click();
      await preview.waitFor({ state: "detached" });
      expect(
        await gridOpener.evaluate((link) => document.activeElement === link),
      ).toBe(true);
      await tab.goBack();
      await featured.waitFor();
      expect(
        await featured.evaluate((link) => link === document.activeElement),
      ).toBe(true);
      expect(await titles.allTextContents()).toEqual(playlistTitles);
      await tab.getByRole("link", { name: "Scenarios", exact: true }).click();
      await tab.getByRole("heading", { name: "Aster", exact: true }).waitFor();
      expect(await search.inputValue()).toBe("side lane");
    } finally {
      await browser.close();
    }
  }, 60000);

  it("serves all original scenario slugs with explicit curated AI attribution", async () => {
    expect(demos).toHaveLength(3);
    const filteredIds = new Set<string>(),
      cursors = new Set<string>();
    let nextCursor: string | null = null;
    // Other suites retain published TenZ fixtures; the curated scenarios can be
    // beyond the first page, so follow the actual public pagination contract.
    do {
      const params = new URLSearchParams({ playerId: TENZ_PLAYER_ID });
      if (nextCursor) params.set("cursor", nextCursor);
      const filtered = await api<LibraryListResponse>(
        null,
        `/api/library/scenarios?${params}`,
      );
      expect(filtered.response.status).toBe(200);
      filtered.data.scenarios.forEach((item) => filteredIds.add(item.id));
      nextCursor = filtered.data.nextCursor;
      if (nextCursor) {
        expect(cursors.has(nextCursor)).toBe(false);
        cursors.add(nextCursor);
      }
    } while (nextCursor);
    for (const seed of demos) {
      const detail = await api<LibraryScenarioPreview>(
        null,
        `/api/library/scenarios/${seed.id}`,
      );
      expect(detail.response.status).toBe(200);
      expect(detail.data).toMatchObject({
        id: seed.id,
        player: { id: TENZ_PLAYER_ID, displayName: "TenZ" },
        editorialOrigin: "curated",
        provenance: "ai",
        publishedAt: null,
      });
      expectSafePreview(detail.data);
      expect(filteredIds.has(seed.id)).toBe(true);
      const view = await page(null, `/library/${seed.id}`);
      expect(view.response.status).toBe(200);
      expect(view.html).toContain(seed.title);
      expect(view.html).toContain("Curated · AI-authored analysis");
      expect(view.html).toContain(
        `href="/sign-in?returnTo=${encodeURIComponent(`/library/${seed.id}`)}"`,
      );
      expect(view.html).not.toContain(seed.outcomeText);
    }
  });

  it("opens published Scenario cards and shared links without touching Explore", async () => {
    async function visit(path: string) {
      const result = await page(emptyLearner, path);
      expect(result.response.status).toBe(200);
      return parseHtml(result.html);
    }
    // Pick a card actually shown on each surface, including bounded Home and Explore lists.
    for (const path of ["/", "/library", `/library/players/${playerId}`]) {
      const listing = await visit(path);
      const link = [...listing.querySelectorAll("article a")].find(
        (a) =>
          /^\/library\/[^/]+$/.test(a.getAttribute("href") ?? "") &&
          !["/library/players", "/library/playlists"].includes(
            a.getAttribute("href")!,
          ),
      );
      expect(link).toBeDefined();
      const destination = await visit(link!.getAttribute("href")!);
      expect(destination.querySelector("dialog h1")?.textContent).toBeTruthy();
      expect(
        destination.querySelector('[aria-label="The situation"]')?.textContent,
      ).toBeTruthy();
      expect(
        [...destination.querySelectorAll("button")].filter(
          (b) => b.textContent === "Start Scenario",
        ),
      ).toHaveLength(1);
      expect(destination.querySelector("video, iframe")).toBeNull();
    }
    const explorePath = `/library?query=${encodeURIComponent(playerName)}`;
    const explore = await visit(explorePath);
    const scenarioLink = [...explore.querySelectorAll("article a")].find(
      (link) => link.textContent?.includes("Open scenario →"),
    );
    expect(scenarioLink).toBeDefined();
    const href = scenarioLink!.getAttribute("href")!;
    const shared = await visit(href);
    expect(
      [...shared.querySelectorAll("button")].some(
        (b) => b.textContent === "Report a problem",
      ),
    ).toBe(true);
    const scenarioId = href.split("/").at(-1)!;
    const { data } = await api<LibraryScenarioPreview>(
      emptyLearner,
      `/api/library/scenarios/${scenarioId}`,
    );
    expect(shared.querySelector("dialog h1")?.textContent).toBe(data.title);
    expect(
      shared.querySelector('[aria-label="The situation"]')?.textContent,
    ).toContain(data.context);
    const report = await api(emptyLearner, "/api/scenario-reports", {
      requestId: randomUUID(),
      category: "incorrect_context",
      detail: "",
      target: {
        kind: "publication",
        scenarioId,
        contentVersion: data.contentVersion,
      },
    });
    expect(report.response.status).toBe(200);
    const returned = await visit(explorePath);
    expect(returned.querySelector(`a[href="${href}"]`)).not.toBeNull();
    await expectLibraryResume(emptyLearner, null);
    const playlists = await visit("/library/playlists");
    const playlistLink = playlists.querySelector(
      'a[href^="/library/playlists/"]',
    )!;
    const playlist = await visit(playlistLink.getAttribute("href")!);
    expect(playlist.querySelector("dialog h1")?.textContent).toBe(
      playlistLink.textContent,
    );
    expect(
      [...playlist.querySelectorAll("button")].some((b) =>
        b.textContent?.includes("Start playlist"),
      ),
    ).toBe(true);
  });

  it("returns unavailable pages for missing or malformed players and scenarios", async () => {
    for (const path of [
      `/library/players/${randomUUID()}`,
      "/library/players/not-a-player",
    ])
      expectUnavailable(await page(null, path));
    for (const path of [
      `/library/${randomUUID()}`,
      "/library/missing-editorial-scenario",
    ]) {
      const result = await page(null, path);
      const preview = parseHtml(result.html).querySelector("dialog");
      expect(preview?.textContent).toContain("This scenario isn’t available.");
      expect(preview?.querySelector('a[href="/library"]')).toBeTruthy();
      expect(preview?.querySelector('a[href="/history"]')).toBeNull();
      expect(result.html).toContain("noindex");
    }
  });

  it("keeps old entry routes as reads and never starts sessions on GET", async () => {
    expectRedirect(
      await page(null, "/demo"),
      `/library/players/${TENZ_PLAYER_ID}`,
    );
    expectRedirect(await page(null, "/play"), "/library");
    const before = await api<SessionHistoryResponse>(
      emptyLearner,
      "/api/sessions",
    );
    expect(before.data.sessions).toEqual([]);
    for (const path of [
      "/",
      "/library",
      `/library/players/${TENZ_PLAYER_ID}`,
      `/library/${demos[0].id}`,
    ])
      expect((await page(emptyLearner, path)).response.status).toBe(200);
    const demoPage = await page(emptyLearner, "/demo");
    expect(demoPage.response.status).toBe(200);
    expect(demoPage.html).toContain("Start or resume demo");
    expectRedirect(await page(emptyLearner, "/play"), "/library");
    const after = await api<SessionHistoryResponse>(
      emptyLearner,
      "/api/sessions",
    );
    expect(after.data.sessions).toEqual([]);
    const count = fixtureSql(
      `select count(*) from public.training_sessions where user_id=${sqlLiteral(unverifiedUser.id)};`,
    );
    expect(count).toBe("0");
  });

  it("preserves the exact selected scenario across sign-in, sign-up and verification forms", async () => {
    const returnTo = `/library/${demos[0].id}`;
    for (const route of ["/sign-in", "/sign-up", "/check-email"]) {
      const view = await page(
        null,
        `${route}?returnTo=${encodeURIComponent(returnTo)}`,
      );
      expect(view.response.status).toBe(200);
      const hidden =
        view.html.match(
          /<input\b(?=[^>]*type="hidden")(?=[^>]*name="returnTo")[^>]*>/g,
        ) ?? [];
      expect(hidden).toHaveLength(1);
      expect(hidden[0]).toContain(`value="${returnTo}"`);
      const destinations =
        route === "/sign-in" ? ["/sign-up", "/check-email"] : ["/sign-in"];
      const links = [...parseHtml(view.html).links].map((link) =>
        link.getAttribute("href"),
      );
      for (const destination of destinations) {
        const resend = destination === "/check-email" ? "&resend=1" : "";
        expect(links).toContain(
          `${destination}?returnTo=${encodeURIComponent(returnTo)}${resend}`,
        );
      }
    }
  });

  it.each([
    ...demos.map((seed, index) => ({ label: seed.id, seed, index })),
    { label: "an untouched Explore Scenario", seed: null, index: demos.length },
  ])(
    "starts only $label and resumes the same owned session through /play",
    async ({ seed, index }) => {
      const browser = scenarioBrowsers[index];
      const explorePath = `/library?query=${encodeURIComponent(playerName)}`;
      const exploreCard = (html: string) =>
        parseHtml(html).querySelector<HTMLAnchorElement>(
          "main article a[aria-label]",
        );
      const exploreLink = seed
        ? null
        : exploreCard((await page(browser, explorePath)).html);
      const id =
        seed?.id ?? exploreLink?.getAttribute("href")?.split("/").at(-1);
      const title = seed?.title ?? exploreLink?.getAttribute("aria-label");
      const scenarioPath = `/library/${id}`;
      if (!seed) {
        expect(publishedIds).toContain(id);
        expect(exploreLink).not.toBeNull();
        expect(exploreLink!.textContent).toContain("Open scenario →");
        const untouched = parseHtml(
          (await page(browser, exploreLink!.getAttribute("href")!)).html,
        );
        expect(untouched.querySelector("dialog h1")?.textContent).toBe(title);
        expect(untouched.querySelector("dialog")!.textContent).toContain(
          "Start Scenario",
        );
        expect(
          exploreCard((await page(browser, explorePath)).html)?.getAttribute(
            "href",
          ),
        ).toBe(scenarioPath);
      }

      const stale = await api<ApiErrorResponse>(browser, "/api/sessions", {
        requestId: randomUUID(),
        target: { kind: "scenario", scenarioId: id },
        expectedContentVersion: "before-publication",
      });
      expect(stale.response.status).toBe(409);
      expect(stale.data.error.code).toBe("SCENARIO_CHANGED");
      const publication = await api<LibraryScenarioPreview>(
        null,
        `/api/library/scenarios/${id}`,
      );
      const start = await api<CreateSessionResponse>(browser, "/api/sessions", {
        requestId: randomUUID(),
        target: { kind: "scenario", scenarioId: id },
        expectedContentVersion: publication.data.contentVersion,
      });
      expect(start.response.status).toBe(200);
      expect(start.data.created).toBe(true);
      const session = start.data.session;
      expect(session).toMatchObject({
        target: { kind: "scenario", scenarioId: id },
        title,
        phase: "setup",
        revision: 0,
      });
      expect(session.items).toHaveLength(1);
      expect(session.items[0].challenge.id).toBe(id);
      expect(session.items[0].answer).toBeNull();
      const sessionPath = `/play/${session.id}`;
      const freshPage = await page(browser, scenarioPath);
      expect(freshPage.response.status).toBe(200);
      expect(freshPage.response.headers.get("cache-control")).toContain(
        "no-store",
      );
      const freshPlayer = parseHtml(freshPage.html);
      expect(
        freshPlayer.querySelector(`dialog a[href="${sessionPath}"]`)
          ?.textContent,
      ).toBe("Resume scenario");
      expect(freshPlayer.querySelector("dialog")!.textContent).not.toContain(
        "Play setup",
      );
      expect(freshPlayer.querySelector("dialog")!.textContent).not.toContain(
        "Start Scenario",
      );
      const visitor = await page(emptyLearner, scenarioPath);
      expect(visitor.response.status).toBe(200);
      expect(visitor.html).toContain("Start Scenario");
      expect(visitor.html).not.toContain(sessionPath);
      await expectLibraryResume(browser, session);
      await expectLibraryResume(emptyLearner, null);
      expectRedirect(await page(browser, "/play"), `/play/${session.id}`);
      const history = await api<SessionHistoryResponse>(
        browser,
        "/api/sessions",
      );
      expect(history.data.sessions).toHaveLength(1);
      expect(history.data.sessions[0]).toMatchObject({
        id: session.id,
        totalCount: 1,
        answeredCount: 0,
      });
      expectRedirect(await page(emptyLearner, "/play"), "/library");
      expect(
        (await api(emptyLearner, `/api/sessions/${session.id}`)).response
          .status,
      ).toBe(404);
      const item = session.items[0];
      const answered = await api<SessionMutationResponse>(
        browser,
        `/api/sessions/${session.id}/items/${item.id}/answer`,
        {
          requestId: randomUUID(),
          expectedRevision: session.revision,
          optionId: item.challenge.options[0].id,
        },
      );
      expect(answered.response.status).toBe(200);
      expect(answered.data.session.phase).toBe("review");
      const returning = await loginBrowser(scenarioLearners[index]);
      const decision = parseHtml((await page(returning, scenarioPath)).html);
      expect(
        decision.querySelector('[aria-label="Answer feedback"]'),
      ).toBeNull();
      const reviewLink = decision.querySelector(
        `dialog a[href^="${sessionPath}?review="]`,
      );
      expect(reviewLink?.textContent).toBe("Review decision");
      const debrief = parseHtml(
        (await page(returning, reviewLink!.getAttribute("href")!)).html,
      );
      expect(
        debrief.querySelector('[aria-label="Answer feedback"]')?.textContent,
      ).toContain(`YOUR CALL${item.challenge.options[0].label}`);
      await expectLibraryResume(returning, answered.data.session);
      const completed = await api(
        returning,
        `/api/sessions/${session.id}/advance`,
        {
          fromItemId: item.id,
          requestId: randomUUID(),
          expectedRevision: answered.data.session.revision,
        },
      );
      expect(completed.response.status).toBe(200);
      await expectLibraryResume(returning, null);

      const listing = parseHtml(
        (await page(returning, seed ? "/library?query=TenZ" : explorePath))
          .html,
      );
      expect(listing.querySelector("main")!.textContent).not.toContain(
        "Replay a Scenario",
      );
      if (exploreLink) {
        const cards = listing.querySelectorAll(
          `article a[href="${scenarioPath}"]`,
        );
        expect(cards).toHaveLength(1);
        expect(cards[0].getAttribute("aria-label")).toBe(
          exploreLink.getAttribute("aria-label"),
        );
        expect(cards[0].textContent).toContain("Completed");
        const filtered = "/library?query=side%20lane&progress=completed";
        const completedPage = await page(returning, filtered);
        expect(completedPage.response.headers.get("cache-control")).toContain(
          "no-store",
        );
        const matches = parseHtml(completedPage.html);
        expect(matches.querySelector("main")?.textContent).toContain(
          "1 scenario",
        );
        expect(
          matches.querySelector(`article a[href="${scenarioPath}"]`)
            ?.textContent,
        ).toContain("Completed");
        expect(
          parseHtml((await page(emptyLearner, filtered)).html).querySelector(
            "main",
          )?.textContent,
        ).toContain("Clear filter");
        const playerPath = matches
          .querySelector('a[href^="/library/players/"]')!
          .getAttribute("href")!;
        const playerPage = await page(returning, playerPath);
        expect(playerPage.response.headers.get("cache-control")).toContain(
          "no-store",
        );
        const playerCollection = parseHtml(playerPage.html);
        expect(
          playerCollection.querySelector(
            'nav[aria-label="Progress"] [aria-current]',
          )?.textContent,
        ).toBe("Completed");
        expect(
          playerCollection.querySelector(
            'nav[aria-label="Library views"] [aria-current]',
          )?.textContent,
        ).toBe("Scenarios (1)");
        expect(playerCollection.querySelectorAll("main article")).toHaveLength(
          1,
        );
        expect(
          parseHtml(
            (await page(emptyLearner, playerPath)).html,
          ).querySelectorAll("main article"),
        ).toHaveLength(0);
        const apiPath =
          "/api/library/players?rows=1&query=side%20lane&progress=completed";
        expect(
          (await api<PlayerListResponse>(returning, apiPath)).data.players,
        ).toMatchObject([
          { scenarioCount: 1, scenarios: [{ id, progress: "completed" }] },
        ]);
        expect(
          (await api<PlayerListResponse>(emptyLearner, apiPath)).data.players,
        ).toEqual([]);
        expect((await api(null, apiPath)).response.status).toBe(401);
        expect((await api(unverified, apiPath)).response.status).toBe(403);
      }
      const preview = parseHtml((await page(returning, scenarioPath)).html);
      expect(
        preview.querySelector('[aria-label="The situation"]')?.textContent,
      ).toContain(item.challenge.context);
      expect(preview.querySelector("dialog")!.textContent).toContain(
        "Review decision",
      );
      expect(preview.querySelector("dialog")!.textContent).toContain(
        "Replay scenario",
      );
      await expectLibraryResume(returning, null);
      const historyBeforeReplay = await api<SessionHistoryResponse>(
        returning,
        "/api/sessions",
      );
      expect(historyBeforeReplay.data.sessions).toMatchObject([
        { id: session.id, answeredCount: 1 },
      ]);

      const replay = await api<CreateSessionResponse>(
        returning,
        "/api/sessions",
        {
          requestId: randomUUID(),
          target: { kind: "scenario", scenarioId: id },
        },
      );
      expect(replay.response.status).toBe(200);
      expect(replay.data.created).toBe(true);
      expect(replay.data.session.id).not.toBe(session.id);
      expect(replay.data.session.items[0].answer).toBeNull();
      await expectLibraryResume(returning, replay.data.session);
      const resumedReplay = parseHtml(
        (await page(returning, scenarioPath)).html,
      );
      expect(
        resumedReplay.querySelector(
          `dialog a[href="/play/${replay.data.session.id}"]`,
        )?.textContent,
      ).toBe("Resume scenario");
      const savedHistory = parseHtml((await page(returning, "/history")).html);
      expect(savedHistory.querySelector(`a[href="${sessionPath}"]`)).toBeNull();
      expect(
        savedHistory.querySelector(`a[href="/play/${replay.data.session.id}"]`)
          ?.textContent,
      ).toContain("Resume scenario");
      const recap = parseHtml((await page(returning, sessionPath)).html);
      expect(recap.querySelector("main")?.textContent).toContain(
        item.challenge.options[0].label,
      );
    },
  );

  it("binds valid player and scenario cursors to their original filters", async () => {
    const playersCursor = cursor({
      v: 1,
      kind: "players",
      query: "tenz",
      id: TENZ_PLAYER_ID,
    });
    expect(
      (
        await api(
          null,
          `/api/library/players?${new URLSearchParams({ query: "TenZ", cursor: playersCursor })}`,
        )
      ).response.status,
    ).toBe(200);
    const { data: groups } = await api<PlayerListResponse>(
      null,
      `/api/library/players?${new URLSearchParams({ query: playerName, rows: "1" })}`,
    );
    const scenarioCursor = groups.players.find(
      (group) => group.player.id === playerId,
    )?.nextCursor;
    expect(scenarioCursor).toBeTruthy();
    const continuation = {
      query: playerName,
      playerId,
      cursor: scenarioCursor!,
    };
    const accepted = await api<LibraryListResponse>(
      null,
      `/api/library/scenarios?${new URLSearchParams(continuation)}`,
    );
    expect(accepted.response.status).toBe(200);
    expect(accepted.data.scenarios.map((item) => item.id)).toEqual(
      publishedIds.slice(0, 2).reverse(),
    );
    expect(
      accepted.data.scenarios.every((item) => item.player.id === playerId),
    ).toBe(true);
    for (const path of [
      `/api/library/players?${new URLSearchParams({ query: playerName, cursor: playersCursor })}`,
      `/api/library/scenarios?${new URLSearchParams({ ...continuation, playerId: TENZ_PLAYER_ID })}`,
      `/api/library/scenarios?${new URLSearchParams({ ...continuation, query: "side lane" })}`,
      `/api/library/scenarios?${new URLSearchParams({ playerId, cursor: scenarioCursor! })}`,
      `/api/library/scenarios?${new URLSearchParams({ query: playerName, cursor: scenarioCursor! })}`,
    ]) {
      const rejected = await api<ApiErrorResponse>(null, path);
      expect(rejected.response.status).toBe(400);
      expect(rejected.data.error.code).toBe("INVALID_REQUEST");
    }
  });
});
