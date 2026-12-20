import type { Locator, Page } from "playwright-core";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { ApiErrorResponse } from "@/contracts/challenge";
import type { CreatorProfileMutationResponse } from "@/contracts/creator-profile";
import type {
  CreatorPlaylistScenarioList,
  CreatorPlaylistSnapshot,
  LibraryPlaylistResponse,
  PlaylistDetail,
  PlaylistMutationResponse,
  PlaylistReviewPreview,
} from "@/contracts/playlist";
import type {
  CreateSessionResponse,
  SessionHistoryResponse,
  SessionMutationResponse,
  SessionSnapshot,
} from "@/contracts/session";
import {
  createVerifiedCreator,
  publishScenarioFixture,
  saveDraftFixture,
  validContent,
} from "../integration/helpers/creator-scenarios";
import {
  createVerifiedTestUser,
  type TestUser,
} from "../integration/helpers/test-users";
import {
  createPlaylist,
  expectMetadataOnly,
  playlistChecklist,
  publishPlaylist,
  republishScenario,
  savePlaylist,
  saveProfile,
  selected,
  startPlaylist,
  withdrawScenario,
} from "../integration/helpers/playlists";
import {
  api,
  appOrigin,
  loginBrowser,
  page,
  type Browser,
} from "./helpers/browser";
import { launchChrome, restrictToApp } from "./helpers/chrome";
import { parseHtml } from "./helpers/html.mjs";

import { expectLibraryResume } from "./helpers/library";

async function markReviewed(tab: Page) {
  const mark = tab.getByRole("button", { name: "Mark reviewed" });
  await tab.getByText("0 of 4 checked").waitFor();
  expect(await mark.isDisabled()).toBe(true);
  const boxes = tab.getByRole("checkbox");
  expect(await boxes.count()).toBe(4);
  for (const box of await boxes.all()) await box.check();
  await tab.getByText("4 of 4 checked").waitFor();
  await mark.click();
  await tab
    .getByRole("button", { name: "This revision is reviewed" })
    .waitFor();
}

it("preserves a public sequence and saved run through private reordering, retry and conflict", async () => {
  const owner = await createVerifiedCreator();
  const learner = await createVerifiedTestUser();
  await saveProfile(owner);
  const first = await publishScenarioFixture(owner, {
    ...validContent(),
    title: "Hold mid",
  });
  const second = await publishScenarioFixture(owner, {
    ...validContent(),
    title: "Cross site",
  });
  const original = [selected(first), selected(second)];
  const playlist = await publishPlaylist(owner, original);
  const { session } = await startPlaylist(learner, playlist);
  const newer = await republishScenario(
    owner,
    await saveDraftFixture(owner, first, {
      ...first.draft.content,
      title: "Hold mid again",
    }),
  );
  const browser = await launchChrome();
  const origin = appOrigin();
  async function open(width: number) {
    const { jar } = await loginBrowser(owner);
    const tab = await browser.newPage({
      baseURL: origin,
      viewport: { width, height: width > 850 ? 1200 : 720 },
      reducedMotion: width > 850 ? "no-preference" : "reduce",
    });
    await restrictToApp(tab.context(), origin);
    await tab
      .context()
      .addCookies(
        [...jar].map(([name, value]) => ({ name, value, url: origin })),
      );
    await tab.goto("/creator/playlists/" + playlist.id);
    const order = tab.getByRole("list", { name: "Playlist order" });
    await order
      .getByRole("heading", { name: "Hold mid", exact: true })
      .waitFor();
    return {
      tab,
      order,
      save: tab.getByRole("button", { name: "Save draft" }),
    };
  }
  try {
    const { tab, order, save } = await open(1440);
    const mobile = await open(320);
    const headings = order.getByRole("heading");
    await order.evaluate((list) =>
      list.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    await order.getByTitle("Drag Hold mid to reorder").dragTo(headings.last());
    await expect
      .poll(() => headings.allTextContents())
      .toEqual(["Cross site", "Hold mid"]);
    await order.getByRole("button", { name: "Remove Cross site" }).click();
    await tab.getByRole("button", { name: "Undo" }).click();
    expect(await headings.allTextContents()).toEqual([
      "Cross site",
      "Hold mid",
    ]);
    await order.getByRole("button", { name: "Update to latest" }).click();
    await order.getByRole("heading", { name: "Hold mid again" }).waitFor();
    // The server commits the first request before the browser loses its response.
    await tab.route(
      "**/api/creator/playlists/" + playlist.id,
      async (route) => {
        await route.fetch();
        await route.abort();
      },
      { times: 1 },
    );
    await save.click();
    const retry = tab.getByRole("button", { name: "Retry the same save" });
    await retry.waitFor();
    const response = tab.waitForResponse(
      (res) =>
        res.request().method() === "PUT" &&
        res.url().endsWith("/api/creator/playlists/" + playlist.id),
    );
    await retry.click();
    expect((await (await response).json()).replayed).toBe(true);
    await tab.getByText("All changes saved.", { exact: true }).waitFor();
    await tab.reload();
    await expect
      .poll(() => headings.allTextContents())
      .toEqual(["Cross site", "Hold mid again"]);
    expect(await order.innerText()).toContain(selected(newer).scenarioVersion);

    const up = mobile.order.getByRole("button", { name: "Move Cross site up" });
    await up.focus();
    await up.press("Enter");
    await expect
      .poll(() =>
        mobile.order
          .getByRole("heading")
          .first()
          .evaluate((el) => el === document.activeElement),
      )
      .toBe(true);
    await mobile.save.click();
    await mobile.tab
      .getByRole("button", { name: "Compare latest saved draft" })
      .click();
    const mine = mobile.tab.getByRole("region", { name: "My edits" });
    const latest = mobile.tab.getByRole("region", {
      name: "Latest saved draft",
    });
    await mine.waitFor();
    expect(await mine.innerText()).toContain(
      "Hold mid · " + selected(first).scenarioVersion,
    );
    expect(await latest.innerText()).toContain(
      "Hold mid again · " + selected(newer).scenarioVersion,
    );
    expect(
      await mobile.tab.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
    await mobile.tab
      .getByRole("button", { name: "Replace my edits with this saved draft" })
      .click();
    await mobile.tab.getByText("All changes saved.", { exact: true }).waitFor();

    const live = await api<PlaylistDetail>(
      null,
      "/api/library/playlists/" + playlist.id,
    );
    expect(live.data.items).toMatchObject(original);
    const saved = await api<SessionSnapshot>(
      await loginBrowser(learner),
      "/api/sessions/" + session.id,
    );
    expect(
      saved.data.items.map(({ challenge }) => ({
        scenarioId: challenge.id,
        scenarioVersion: challenge.contentVersion,
      })),
    ).toEqual(original);
    await tab.getByRole("link", { name: /Review saved/ }).click();
    await markReviewed(tab);
    const publish = tab.getByRole("button", { name: "Publish update" });
    await saveProfile(owner, "Updated Coach", 1);
    await publish.click();
    await tab.getByRole("button", { name: "Reload latest review" }).click();
    const card = tab.getByRole("article");
    await card.getByText("By Updated Coach").waitFor();
    await markReviewed(tab);
    const publicPath = "/api/library/playlists/" + playlist.id;
    const current = async () =>
      (await api<PlaylistDetail>(null, publicPath)).data;
    expect(await current()).toEqual(live.data);
    await publish.click();
    await tab.getByText(/Playlist published/).waitFor();
    const updated = await current();
    expect(updated.credit.displayName).toBe("Updated Coach");
    expect(updated.items).toMatchObject([selected(second), selected(newer)]);
    const reviewUrl = tab.url();
    const editUrl = "/creator/playlists/" + playlist.id;
    await tab.goto(editUrl);
    const withdrawn = await withdrawScenario(owner, second);
    await tab.reload();
    await order.getByText(/This scenario is unavailable/).waitFor();
    expect(
      await tab.getByRole("button", { name: /Review saved/ }).isDisabled(),
    ).toBe(true);
    await tab.goto(reviewUrl);
    await tab
      .getByRole("link", { name: /Position 1.*This scenario is unavailable/ })
      .waitFor();
    const restored = await republishScenario(owner, withdrawn);
    expect((await api(null, publicPath)).response.status).toBe(404);
    await tab.reload();
    await tab.getByText("New starts are blocked").waitFor();
    await markReviewed(tab);
    expect((await api(null, publicPath)).response.status).toBe(404);
    await tab.getByRole("button", { name: "Republish" }).click();
    await tab.getByText(/Playlist published/).waitFor();
    expect((await current()).items).toEqual(updated.items);
    const unpublish = tab.getByRole("button", { name: "Unpublish playlist" });
    await unpublish.click();
    await tab.getByRole("button", { name: "Cancel" }).click();
    expect((await current()).items).toEqual(updated.items);
    await unpublish.click();
    await tab.getByRole("button", { name: "Confirm unpublish" }).click();
    await tab.getByText(/Playlist withdrawn/).waitFor();
    expect((await api(null, publicPath)).response.status).toBe(404);
    const retained = await api<SessionSnapshot>(
      await loginBrowser(learner),
      "/api/sessions/" + session.id,
    );
    expect(retained.data.items).toEqual(saved.data.items);
    expect(retained.data.playlist?.credit.displayName).toBe(
      "Playlist Test Creator",
    );
    await withdrawScenario(owner, restored);
    await tab.goto(editUrl);
    await order.getByText(/This scenario is unavailable/).waitFor();
    await order.getByRole("button", { name: "Remove Cross site" }).click();
    await save.click();
    await tab.getByText("All changes saved.", { exact: true }).waitFor();
    await tab.reload();
    await expect
      .poll(() => headings.allTextContents())
      .toEqual(["Hold mid again"]);
    expect(
      (
        await api(
          await loginBrowser(owner),
          "/api/creator/scenarios/" + second.id,
        )
      ).response.ok,
    ).toBe(true);
  } finally {
    await browser.close();
  }
}, 60_000);

async function expectAdded(button: Locator) {
  expect(await button.isDisabled()).toBe(true);
  expect(
    await button.evaluate((element) => {
      const label = document.createRange();
      label.selectNodeContents(element);
      return label.getClientRects().length;
    }),
  ).toBe(1);
}

it("recovers one private playlist and saves a mixed-player sequence from the phone picker", async () => {
  const owner = await createVerifiedCreator();
  const first = validContent(),
    second = validContent();
  first.title = "Holding the short angle";
  first.source.player = "Practice Alpha";
  second.title = "Retaking the site";
  second.source.player = "Practice Beta";
  const sources = [
    await publishScenarioFixture(owner, first),
    await publishScenarioFixture(owner, second),
  ];
  const browser = await launchChrome();
  const origin = appOrigin();
  async function signedInPage(width: number) {
    const { jar } = await loginBrowser(owner);
    const tab = await browser.newPage({
      baseURL: origin,
      viewport: { width, height: 720 },
      reducedMotion: "reduce",
    });
    await restrictToApp(tab.context(), origin);
    await tab
      .context()
      .addCookies(
        [...jar].map(([name, value]) => ({ name, value, url: origin })),
      );
    return tab;
  }
  try {
    const tab = await signedInPage(320);
    await tab.goto("/creator/playlists");
    // Let the creation commit but lose its response before offering Retry.
    await tab.route(
      "**/api/creator/playlists",
      async (route) => {
        await route.fetch();
        await route.abort();
      },
      { times: 1 },
    );
    await tab.getByRole("button", { name: /New playlist/ }).click();
    await tab.getByRole("button", { name: "Retry creating draft" }).click();
    await tab.waitForURL(/\/creator\/playlists\/[0-9a-f-]+$/);
    const title = tab.getByLabel("Playlist title");
    expect(await title.inputValue()).toBe("");
    const description = tab.getByLabel("Description (optional)");
    await description.fill("Two perspectives");
    await tab.getByRole("button", { name: "Set public name" }).click();
    await tab.getByLabel("Public display name").fill("Practice Coach");
    await tab.getByRole("button", { name: "Save public name" }).click();
    await tab.getByText("Practice Coach", { exact: true }).waitFor();
    expect(await description.inputValue()).toBe("Two perspectives");

    const open = tab.getByRole("button", { name: "Add scenarios" });
    await open.scrollIntoViewIfNeeded();
    const y = await tab.evaluate(() => window.scrollY);
    await open.click();
    const picker = tab.getByRole("dialog", { name: "Add scenarios" });
    await picker.waitFor();
    expect(await picker.boundingBox()).toMatchObject({
      width: 320,
      height: 720,
    });
    for (const [query, item] of [
      ["short angle", first],
      ["Practice Beta", second],
    ] as const) {
      await picker.getByRole("searchbox").fill(query);
      const result = tab.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
          "/api/creator/playlist-scenarios",
      );
      await picker.getByRole("button", { name: "Search" }).click();
      expect((await result).ok()).toBe(true);
      await expect.poll(() => picker.getByRole("listitem").count()).toBe(1);
      await picker.getByRole("button", { name: "Add " + item.title }).click();
      await expectAdded(
        picker.getByRole("button", { name: "Added " + item.title }),
      );
    }
    await picker.getByRole("button", { name: "Done" }).click();
    expect(await tab.evaluate(() => window.scrollY)).toBeCloseTo(y, 0);
    expect(await tab.evaluate(() => document.documentElement.scrollWidth)).toBe(
      320,
    );
    expect(
      await tab.getByRole("button", { name: /Review saved/ }).isDisabled(),
    ).toBe(true);
    const warning = tab.waitForEvent("dialog").then(async (dialog) => {
      await dialog.dismiss();
      return dialog.message();
    });
    await tab
      .getByRole("main")
      .getByRole("link", { name: /Creator Studio/ })
      .click();
    expect(await warning).toMatch(/unsaved changes/);
    await tab.getByRole("button", { name: "Save draft" }).click();
    await tab.getByText("All changes saved.", { exact: true }).waitFor();

    const desktop = await signedInPage(1440);
    await desktop.goto("/creator/playlists");
    await desktop.reload();
    const entry = desktop.getByRole("link", { name: "Untitled playlist" });
    expect(await entry.count()).toBe(1);
    await entry.click();
    expect(
      await desktop.getByLabel("Description (optional)").inputValue(),
    ).toBe("Two perspectives");
    const order = desktop.getByRole("list", { name: "Playlist order" });
    expect(await order.getByRole("heading").allTextContents()).toEqual([
      first.title,
      second.title,
    ]);
    const rows = await order.getByRole("listitem").allInnerTexts();
    sources.forEach((source, i) =>
      expect(rows[i]).toContain(selected(source).scenarioVersion),
    );
    await desktop.getByRole("searchbox", { name: /title or player/ }).waitFor();
    for (const item of [first, second])
      await expectAdded(
        desktop.getByRole("button", { name: "Added " + item.title }),
      );
    await tab.getByLabel("Playlist title").fill("Angle practice");
    await tab.getByRole("button", { name: "Save draft" }).click();
    await tab.getByRole("link", { name: /Review saved/ }).click();
    await tab.getByRole("article").getByText("By Practice Coach").waitFor();
    expect(await tab.evaluate(() => document.documentElement.scrollWidth)).toBe(
      320,
    );
    await markReviewed(tab);
    await tab.getByRole("button", { name: "Publish playlist" }).click();
    await tab.getByRole("link", { name: "View Library entry" }).click();
    const panel = tab.getByRole("dialog", { name: "Playlist preview" });
    await panel.waitFor();
    expect(await panel.innerText()).toContain("Practice Coach");
    const sequence = await panel.innerText();
    expect(sequence).toContain(first.title);
    expect(sequence.indexOf(second.title)).toBeGreaterThan(
      sequence.indexOf(first.title),
    );
    await desktop.goto("/account");
    await desktop.getByText("Practice Coach", { exact: true }).waitFor();
  } finally {
    await browser.close();
  }
}, 60_000);

it("searches past page one in Studio and restores the filtered playlist table after review", async () => {
  const owner = await createVerifiedCreator();
  await saveProfile(owner);
  const target = await createPlaylist(owner, [], "Setup beyond mid");
  for (let i = 1; i <= 20; i++) await createPlaylist(owner, [], "Setup " + i);
  const source = await publishScenarioFixture(owner);
  const live = await publishPlaylist(
    owner,
    [selected(source)],
    "Published sequence",
  );
  await savePlaylist(owner, live, {
    ...live.draft.content,
    title: "Setup beyond spawn",
  });
  await withdrawScenario(owner, source);
  const { jar } = await loginBrowser(owner);
  const browser = await launchChrome();
  try {
    const origin = appOrigin();
    const tab = await browser.newPage({
      baseURL: origin,
      viewport: { width: 320, height: 720 },
      reducedMotion: "reduce",
    });
    await restrictToApp(tab.context(), origin);
    await tab
      .context()
      .addCookies(
        [...jar].map(([name, value]) => ({ name, value, url: origin })),
      );
    await tab.goto("/creator");
    const main = tab.getByRole("main");
    await main.getByRole("link", { name: "Playlists" }).click();
    const more = main.getByRole("button", { name: "Load more playlists" });
    const title = main.getByRole("link", { name: target.draft.content.title });
    const search = main.getByRole("searchbox", { name: "Search titles" });
    await more.waitFor();
    expect(await title.count()).toBe(0);
    await search.fill("beyond");
    await title.waitFor();
    const liveRow = main
      .getByRole("row")
      .filter({ hasText: "Setup beyond spawn" });
    for (const text of [
      "Published",
      "Incomplete",
      "Unpublished changes",
      "Needs attention",
      "1 item",
    ])
      expect(await liveRow.innerText()).toContain(text);
    await main.getByRole("button", { name: "Private drafts" }).click();
    await liveRow.waitFor({ state: "detached" });
    await search.fill("Setup");
    await more.click();
    const review = main
      .getByRole("row")
      .filter({ hasText: target.draft.content.title })
      .getByRole("link", { name: /Review/ });
    await review.scrollIntoViewIfNeeded();
    const y = await tab.evaluate(() => window.scrollY);
    expect(y).toBeGreaterThan(0);
    await review.click();
    await tab.waitForURL("**/creator/playlists/" + target.id + "/review");
    await tab.goBack();
    await review.waitFor();
    await expect
      .poll(() => review.evaluate((el) => el === document.activeElement))
      .toBe(true);
    expect(await search.inputValue()).toBe("Setup");
    expect(
      await main
        .getByRole("button", { name: "Private drafts", pressed: true })
        .count(),
    ).toBe(1);
    expect(
      await main.getByRole("link", { name: "Setup 20", exact: true }).count(),
    ).toBe(1);
    expect(await tab.evaluate(() => document.documentElement.scrollWidth)).toBe(
      320,
    );
    expect(await tab.evaluate(() => window.scrollY)).toBeCloseTo(y, 0);
    await title.click();
    await tab.waitForURL("**/creator/playlists/" + target.id);
    await tab.goBack();
    await title.waitFor();
    await expect
      .poll(() => title.evaluate((el) => el === document.activeElement))
      .toBe(true);
  } finally {
    await browser.close();
  }
}, 60_000);

describe("playlist lifecycle through production Next HTTP routes and SSR cookies", () => {
  let creator: Browser, learner: Browser, other: Browser;
  let ownerUser: TestUser, learnerUser: TestUser;
  let playlist: CreatorPlaylistSnapshot,
    detail: PlaylistDetail,
    session: SessionSnapshot;
  let profileRevision: number;
  let selections: ReturnType<typeof selected>[];
  const endpoint = () => `/api/creator/playlists/${playlist.id}`;

  beforeAll(async () => {
    appOrigin();
    ownerUser = await createVerifiedCreator();
    learnerUser = await createVerifiedTestUser();
    const otherUser = await createVerifiedCreator();
    [creator, learner, other] = await Promise.all([
      loginBrowser(ownerUser),
      loginBrowser(learnerUser),
      loginBrowser(otherUser),
    ]);
    const one = validContent(),
      two = validContent();
    one.source.player = `HTTP Alpha ${randomUUID()}`;
    two.source.player = `HTTP Beta ${randomUUID()}`;
    selections = [
      selected(await publishScenarioFixture(ownerUser, one)),
      selected(await publishScenarioFixture(ownerUser, two)),
    ];
  });

  async function reviewAndPublish() {
    const reviewed = await api<PlaylistMutationResponse>(
      creator,
      `${endpoint()}/review`,
      {
        requestId: randomUUID(),
        expectedRevision: playlist.revision,
        profileRevision,
        checklist: playlistChecklist(),
      },
    );
    expect(reviewed.response.status).toBe(200);
    playlist = reviewed.data.playlist;
    const published = await api<PlaylistMutationResponse>(
      creator,
      `${endpoint()}/publish`,
      {
        requestId: randomUUID(),
        expectedRevision: playlist.revision,
        reviewId: playlist.review!.id,
      },
    );
    expect(published.response.status).toBe(200);
    playlist = published.data.playlist;
    return published;
  }

  it("requires creator access, saves explicit credit, and isolates drafts and published candidates", async () => {
    expect((await api(null, "/api/creator/playlists")).response.status).toBe(
      401,
    );
    expect((await api(learner, "/api/creator/playlists")).response.status).toBe(
      403,
    );
    expect(
      (await api(learner, "/api/account/creator-profile")).response.status,
    ).toBe(403);
    expect((await api(null, "/api/library/playlists")).response.status).toBe(
      200,
    );
    const profile = await api<CreatorProfileMutationResponse>(
      creator,
      "/api/account/creator-profile",
      {
        requestId: randomUUID(),
        expectedRevision: 0,
        displayName: "HTTP Public Coach",
      },
      { method: "PUT" },
    );
    expect(profile.response.status).toBe(200);
    profileRevision = profile.data.profile.revision;
    const createBody = { requestId: randomUUID() };
    const created = await api<PlaylistMutationResponse>(
      creator,
      "/api/creator/playlists",
      createBody,
    );
    expect(created.response.status).toBe(200);
    playlist = created.data.playlist;
    expect(
      (
        await api<PlaylistMutationResponse>(
          creator,
          "/api/creator/playlists",
          createBody,
        )
      ).data,
    ).toMatchObject({ replayed: true, playlist: { id: playlist.id } });
    const foreign = await api(other, endpoint()),
      unknown = await api(other, `/api/creator/playlists/${randomUUID()}`);
    expect(foreign.response.status).toBe(404);
    expect(foreign.data).toEqual(unknown.data);
    expect(
      (await api(null, `/api/library/playlists/${playlist.id}`)).data,
    ).toEqual((await api(null, `/api/library/playlists/${randomUUID()}`)).data);
    const saved = await api<PlaylistMutationResponse>(
      creator,
      endpoint(),
      {
        requestId: randomUUID(),
        expectedRevision: playlist.revision,
        content: {
          title: "HTTP mixed-player sequence",
          description: "Two decisions in their reviewed order.",
          items: selections,
        },
      },
      { method: "PUT" },
    );
    expect(saved.response.status).toBe(200);
    playlist = saved.data.playlist;
    const candidates = await api<CreatorPlaylistScenarioList>(
      creator,
      "/api/creator/playlist-scenarios",
    );
    expect(candidates.response.status).toBe(200);
    expect(
      new Set(candidates.data.scenarios.map((item) => item.scenarioId)),
    ).toEqual(new Set(selections.map((item) => item.scenarioId)));
    expectMetadataOnly(candidates.data, ownerUser);
    const preview = await api<PlaylistReviewPreview>(
      creator,
      `${endpoint()}/review?revision=${playlist.revision}`,
    );
    expect(preview.response.status).toBe(200);
    expect(preview.data.profileRevision).toBe(profileRevision);
    expect(preview.data.items.map((item) => item.scenarioId)).toEqual(
      selections.map((item) => item.scenarioId),
    );
    expectMetadataOnly(preview.data.items, ownerUser);
    expect(
      (await api<SessionHistoryResponse>(creator, "/api/sessions")).data
        .sessions,
    ).toHaveLength(0);
  });

  it("publishes safe guest metadata, rejects stale previews, and preserves an active original session", async () => {
    await reviewAndPublish();
    const publicDetail = await api<PlaylistDetail>(
      null,
      `/api/library/playlists/${playlist.id}`,
    );
    expect(publicDetail.response.status).toBe(200);
    detail = publicDetail.data;
    expectMetadataOnly(detail, ownerUser);
    expect(detail.credit).toEqual({
      kind: "creator",
      displayName: "HTTP Public Coach",
    });
    for (const player of detail.players) {
      const filtered = await api<LibraryPlaylistResponse>(
        null,
        `/api/library/playlists?playerId=${player.id}`,
      );
      expect(filtered.response.status).toBe(200);
      expect(
        filtered.data.playlists.find((item) => item.id === playlist.id)
          ?.itemCount,
      ).toBe(2);
    }
    const startBody = {
      requestId: randomUUID(),
      target: { kind: "playlist", playlistId: playlist.id },
      expectedPublicationVersion: detail.publicationVersion,
    };
    expect((await api(null, "/api/sessions", startBody)).response.status).toBe(
      401,
    );
    const { expectedPublicationVersion: ignored, ...missingVersion } =
      startBody;
    void ignored;
    expect(
      (await api(learner, "/api/sessions", missingVersion)).response.status,
    ).toBe(400);
    await reviewAndPublish();
    const stale = await api<ApiErrorResponse>(
      learner,
      "/api/sessions",
      startBody,
    );
    expect(stale.response.status).toBe(409);
    expect(stale.data.error.code).toBe("PLAYLIST_CHANGED");
    expect(
      (await api<SessionHistoryResponse>(learner, "/api/sessions")).data
        .sessions,
    ).toHaveLength(0);
    const started = await api<CreateSessionResponse>(learner, "/api/sessions", {
      ...startBody,
      requestId: randomUUID(),
      expectedPublicationVersion: playlist.publication.currentVersion,
    });
    expect(started.response.status).toBe(200);
    session = started.data.session;
    expect(session.items.map((item) => item.challenge.id)).toEqual(
      selections.map((item) => item.scenarioId),
    );
    expect(session.playlist?.publicationVersion).toBe(
      playlist.publication.currentVersion,
    );
    const demo = await api<CreateSessionResponse>(learner, "/api/sessions", {
      requestId: randomUUID(),
      target: { kind: "demo" },
    });
    expect(demo.response.status).toBe(200);
    expect(demo.data.created).toBe(true);
    expect(demo.data.session.id).not.toBe(session.id);
    expect(
      (
        await api(learner, `/api/sessions/${demo.data.session.id}/end`, {
          requestId: randomUUID(),
          expectedRevision: demo.data.session.revision,
        })
      ).response.status,
    ).toBe(200);
    expect(
      (await api(other, `/api/sessions/${session.id}`)).response.status,
    ).toBe(404);
  });

  it("requires fresh review for changed credit and keeps the original credit on saved sessions", async () => {
    const second = await loginBrowser(ownerUser);
    const rename = (browser: Browser, displayName: string) =>
      api<CreatorProfileMutationResponse>(
        browser,
        "/api/account/creator-profile",
        {
          displayName,
          expectedRevision: profileRevision,
          requestId: randomUUID(),
        },
        { method: "PUT" },
      );
    expect((await rename(learner, "Learner")).response.status).toBe(403);
    const changed = await rename(second, "  New   Coach  ");
    expect(changed.response.status).toBe(200);
    expect((await rename(creator, "Stale Coach")).response.status).toBe(409);
    profileRevision = changed.data.profile.revision;
    const settings = parseHtml((await page(creator, "/account")).html);
    expect(settings.querySelector("main")?.textContent).toContain("New Coach");
    expect(settings.querySelector("main")?.textContent).toContain(
      "Edit public name",
    );
    const review = parseHtml(
      (await page(creator, `/creator/playlists/${playlist.id}/review`)).html,
    ).querySelector("main")!;
    expect(review.textContent).toContain("New Coach");
    expect(
      review.querySelectorAll('input[type="checkbox"]:enabled:not(:checked)'),
    ).toHaveLength(4);
    const publishedCredit = async () =>
      (await api<PlaylistDetail>(null, `/api/library/playlists/${playlist.id}`))
        .data.credit.displayName;
    expect(await publishedCredit()).toBe("HTTP Public Coach");
    await reviewAndPublish();
    expect(await publishedCredit()).toBe("New Coach");
    const saved = await api<SessionSnapshot>(
      learner,
      `/api/sessions/${session.id}`,
    );
    expect(saved.data.playlist?.credit.displayName).toBe("HTTP Public Coach");
  });

  it("shows only this player's saved count after the published sequence shrinks", async () => {
    const shorter = await api<PlaylistMutationResponse>(
      creator,
      endpoint(),
      {
        requestId: randomUUID(),
        expectedRevision: playlist.revision,
        content: { ...playlist.draft.content, items: selections.slice(1) },
      },
      { method: "PUT" },
    );
    expect(shorter.response.status).toBe(200);
    playlist = shorter.data.playlist;
    await reviewAndPublish();
    const path = `/library/playlists/${playlist.id}`;
    const panel = parseHtml((await page(learner, path)).html).querySelector(
      "dialog",
    )!;
    expect(panel.querySelectorAll("ol li")).toHaveLength(1);
    expect(panel.textContent).toContain("0 of 2 scenarios completed");
    expect(
      panel.querySelector(`a[href="/play/${session.id}"]`)?.textContent,
    ).toBe("Resume playlist");
    for (const visitor of [null, other]) {
      const guest = await page(visitor, path);
      expect(guest.html).not.toContain(session.id);
      expect(
        parseHtml(guest.html).querySelector("dialog")?.textContent,
      ).toContain(visitor ? "Start playlist" : "Sign in to start");
    }
    expect(
      (await api<SessionSnapshot>(learner, `/api/sessions/${session.id}`)).data,
    ).toEqual(session);
    expect(
      (await api<SessionHistoryResponse>(other, "/api/sessions")).data.sessions,
    ).toHaveLength(0);
  });

  it("hides withdrawn details but lets existing session cookies answer, reload, advance and finish", async () => {
    const withdrawn = await api<PlaylistMutationResponse>(
      creator,
      `${endpoint()}/unpublish`,
      { requestId: randomUUID(), expectedRevision: playlist.revision },
    );
    expect(withdrawn.response.status).toBe(200);
    playlist = withdrawn.data.playlist;
    const unavailable = await api(
        null,
        `/api/library/playlists/${playlist.id}`,
      ),
      missing = await api(null, `/api/library/playlists/${randomUUID()}`);
    expect(unavailable.response.status).toBe(404);
    expect(unavailable.data).toEqual(missing.data);
    expect(
      (
        await api(other, "/api/sessions", {
          requestId: randomUUID(),
          target: { kind: "playlist", playlistId: playlist.id },
          expectedPublicationVersion: playlist.publication.currentVersion,
        })
      ).response.status,
    ).toBe(404);
    const resumed = await api<CreateSessionResponse>(learner, "/api/sessions", {
      requestId: randomUUID(),
      target: { kind: "playlist", playlistId: playlist.id },
      expectedPublicationVersion: detail.publicationVersion,
    });
    expect(resumed.response.status).toBe(200);
    expect(resumed.data.created).toBe(false);
    expect(resumed.data.session.id).toBe(session.id);
    const first = session.items[0];
    const answerBody = {
      requestId: randomUUID(),
      expectedRevision: session.revision,
      optionId: first.challenge.options[0].id,
    };
    const answered = await api<SessionMutationResponse>(
      learner,
      `/api/sessions/${session.id}/items/${first.id}/answer`,
      answerBody,
    );
    expect(answered.response.status).toBe(200);
    session = answered.data.session;
    learner = await loginBrowser(learnerUser);
    expect(
      (await api<SessionSnapshot>(learner, `/api/sessions/${session.id}`)).data,
    ).toEqual(session);
    expect(
      (
        await api<SessionMutationResponse>(
          learner,
          `/api/sessions/${session.id}/items/${first.id}/answer`,
          answerBody,
        )
      ).data.replayed,
    ).toBe(true);
    for (const nextPhase of ["setup", "review", "completed"]) {
      const item = session.items[session.currentIndex!];
      const result =
        session.phase === "setup"
          ? await api<SessionMutationResponse>(
              learner,
              `/api/sessions/${session.id}/items/${item.id}/answer`,
              {
                requestId: randomUUID(),
                expectedRevision: session.revision,
                optionId: item.challenge.options[0].id,
              },
            )
          : await api<SessionMutationResponse>(
              learner,
              `/api/sessions/${session.id}/advance`,
              {
                requestId: randomUUID(),
                expectedRevision: session.revision,
                fromItemId: item.id,
              },
            );
      expect(result.response.status).toBe(200);
      session = result.data.session;
      expect(session.phase).toBe(nextPhase);
      if (nextPhase === "setup") {
        expect(session.currentIndex).toBe(1);
        learner = await loginBrowser(learnerUser);
        await expectLibraryResume(learner, session);
        expect(
          (await api<SessionSnapshot>(learner, `/api/sessions/${session.id}`))
            .data,
        ).toEqual(session);
        expect(session.items[0].answer).toEqual(
          answered.data.session.items[0].answer,
        );
      }
    }
    await expectLibraryResume(learner, null);
    expect(
      (await api<SessionHistoryResponse>(learner, "/api/sessions")).data
        .sessions,
    ).toContainEqual(
      expect.objectContaining({
        id: session.id,
        totalCount: 2,
        answeredCount: 2,
        playlist: session.playlist,
        status: "completed",
      }),
    );
  });

  it("rejects invalid bodies, foreign-origin writes, stale revisions and unsupported query shapes without mutation", async () => {
    const before = playlist.revision;
    const body = {
      requestId: randomUUID(),
      expectedRevision: before,
      content: playlist.draft.content,
    };
    const invalidWrites: NonNullable<Parameters<typeof api>[3]>[] = [
      { method: "PUT", headers: { Origin: "https://foreign.example" } },
      { method: "PUT", headers: { "Content-Type": "text/plain" } },
      { method: "PUT", rawBody: "{" },
    ];
    for (const options of invalidWrites)
      expect(
        (await api(creator, endpoint(), body, options)).response.status,
      ).toBe(400);
    expect(
      (
        await api(
          creator,
          endpoint(),
          { ...body, ownerId: randomUUID() },
          { method: "PUT" },
        )
      ).response.status,
    ).toBe(400);
    expect(
      (
        await api(creator, endpoint(), undefined, {
          method: "PUT",
          rawBody: JSON.stringify({ padding: "🙂".repeat(18_000) }),
        })
      ).response.status,
    ).toBe(413);
    expect(
      (
        await api(
          creator,
          endpoint(),
          { ...body, expectedRevision: before - 1 },
          { method: "PUT" },
        )
      ).response.status,
    ).toBe(409);
    expect(
      (
        await api(
          creator,
          "/api/account/creator-profile",
          {
            requestId: randomUUID(),
            expectedRevision: profileRevision - 1,
            displayName: "Stale credit",
          },
          { method: "PUT" },
        )
      ).response.status,
    ).toBe(409);
    for (const path of [
      "/api/library/playlists?query=a&query=b",
      "/api/library/playlists?cursor=garbage",
      "/api/library/playlists?playerId=bad",
      "/api/library/playlists?limit=1000",
      "/api/creator/playlists?status=all&status=published",
      "/api/creator/playlist-scenarios?unexpected=1",
      `${endpoint()}/review?revision=01`,
      "/api/library/playlists/not-a-uuid",
    ])
      expect((await api(creator, path)).response.status, path).toBe(400);
    expect(
      (await api<CreatorPlaylistSnapshot>(creator, endpoint())).data.revision,
    ).toBe(before);
  });
});
