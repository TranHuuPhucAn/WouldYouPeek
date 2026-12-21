import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CreatorScenarioSnapshot } from "@/contracts/creator";
import type { LibraryListResponse } from "@/contracts/library";
import type {
  CreatorPlaylistSnapshot,
  LibraryPlaylistResponse,
} from "@/contracts/playlist";
import type {
  CreateSessionResponse,
  SessionHistoryResponse,
  SessionMutationResponse,
  SessionSnapshot,
} from "@/contracts/session";
import {
  createDraftFixture,
  createVerifiedCreator,
  publishScenarioFixture,
  saveDraftFixture,
  validContent,
} from "../integration/helpers/creator-scenarios";
import {
  publishPlaylist,
  republishScenario,
  saveProfile,
  selected,
  withdrawScenario,
} from "../integration/helpers/playlists";
import { fixtureSql, sqlLiteral } from "../integration/helpers/database";
import {
  cleanupTestUsers,
  createVerifiedTestUser,
  type TestUser,
} from "../integration/helpers/test-users";
import {
  api,
  appOrigin,
  loginBrowser,
  page as visitPage,
  type Browser,
} from "./helpers/browser";

function expectPrivateNoStore(response: Response) {
  expect(response.headers.get("cache-control")).toContain("private");
  expect(response.headers.get("cache-control")).toContain("no-store");
}

/** Inspect both rendered HTML and the payload used by an App Router navigation. */
async function page(browser: Browser | null, rsc = false) {
  const headers = new Headers({
    Accept: rsc ? "text/x-component" : "text/html",
  });
  if (rsc) headers.set("RSC", "1");
  if (browser)
    headers.set(
      "Cookie",
      [...browser.jar].map(([name, value]) => `${name}=${value}`).join("; "),
    );
  // With no router-state, prefetch or next-url headers, Next's validated RSC
  // cache key is the empty string. The parameter must still be present: an
  // omitted or invented value correctly triggers a framework 307 redirect.
  const response = await fetch(`${appOrigin()}/${rsc ? "?_rsc=" : ""}`, {
    headers,
    redirect: "manual",
  });
  if (browser)
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(";", 1)[0],
        split = pair.indexOf("=");
      const name = pair.slice(0, split),
        value = pair.slice(split + 1);
      if (value && !/max-age=0(?:;|$)/i.test(header))
        browser.jar.set(name, value);
      else browser.jar.delete(name);
    }
  expect(response.status).toBe(200);
  expectPrivateNoStore(response);
  expect(response.headers.get("content-type")).toContain(
    rsc ? "text/x-component" : "text/html",
  );
  return response.text();
}

describe("Home through the production Next server and real account cookies", () => {
  const users: TestUser[] = [];
  const marker = randomUUID();
  const privateAnalysis = `Home private analysis ${marker}`;
  const privateContext = `Home private context ${marker}`;
  const privateDraft = `Home draft ${marker}`;
  const publicFirst = `Home published first ${marker}`;
  const publicSecond = `Home published second ${marker}`;
  const publicPlaylist = `Home ordered collection ${marker}`;
  const privateEdit = `Home unpublished edit ${marker}`;
  let owner: TestUser;
  let a: Browser,
    b: Browser,
    empty: Browser,
    dbUnverified: Browser,
    awaitingVerification: Browser;
  let aSession: SessionSnapshot,
    bSession: SessionSnapshot,
    unverifiedSession: SessionSnapshot,
    gatedSession: SessionSnapshot;
  let firstScenario: CreatorScenarioSnapshot,
    secondScenario: CreatorScenarioSnapshot;
  let playlist: CreatorPlaylistSnapshot;
  let firstContent: ReturnType<typeof validContent>;

  beforeAll(async () => {
    appOrigin();
    owner = await createVerifiedCreator();
    // Published immutable fixtures remain owned until the disposable CI project
    // is destroyed. Never disable history protections to delete their creator.
    await saveProfile(owner, "Home public coach");
    firstContent = validContent();
    firstContent.title = publicFirst;
    firstContent.context = privateContext;
    // The fixture normally repeats the public Tutorial. Distinguish private text.
    firstContent.question = `Home private question ${marker}?`;
    firstContent.options.forEach((option, index) => {
      option.label = `Home private choice ${index} ${marker}`;
    });
    firstContent.analysis.rationale = privateAnalysis;
    firstContent.source.player = `AAA Home Alpha ${marker}`;
    firstScenario = await publishScenarioFixture(owner, firstContent);
    const secondContent = validContent();
    secondContent.title = publicSecond;
    secondContent.source.player = `AAB Home Beta ${marker}`;
    secondScenario = await publishScenarioFixture(owner, secondContent);
    await createDraftFixture(owner, { ...validContent(), title: privateDraft });
    playlist = await publishPlaylist(
      owner,
      [selected(firstScenario), selected(secondScenario)],
      publicPlaylist,
    );

    for (let index = 0; index < 5; index++)
      users.push(await createVerifiedTestUser());
    [a, b, empty, dbUnverified, awaitingVerification] = await Promise.all(
      users.map(loginBrowser),
    );
    const beforeRevocation = await api<CreateSessionResponse>(
      awaitingVerification,
      "/api/sessions",
      { requestId: randomUUID(), target: { kind: "demo" } },
    );
    expect(beforeRevocation.response.status).toBe(200);
    unverifiedSession = beforeRevocation.data.session;
    // Retain a real signed-in cookie while exercising the Auth email verification gate.
    fixtureSql(
      `update auth.users set email_confirmed_at=null where id=${sqlLiteral(users[4].id)};`,
    );
    const firstStart = await api<CreateSessionResponse>(a, "/api/sessions", {
      requestId: randomUUID(),
      target: { kind: "playlist", playlistId: playlist.id },
      expectedPublicationVersion: playlist.publication.currentVersion,
    });
    expect(firstStart.response.status).toBe(200);
    aSession = firstStart.data.session;
    const item = aSession.items[0];
    const answered = await api<SessionMutationResponse>(
      a,
      `/api/sessions/${aSession.id}/items/${item.id}/answer`,
      {
        requestId: randomUUID(),
        expectedRevision: aSession.revision,
        optionId: item.challenge.options[0].id,
      },
    );
    expect(answered.response.status).toBe(200);
    aSession = answered.data.session;
    const secondStart = await api<CreateSessionResponse>(b, "/api/sessions", {
      requestId: randomUUID(),
      target: { kind: "scenario", scenarioId: secondScenario.id },
    });
    expect(secondStart.response.status).toBe(200);
    bSession = secondStart.data.session;
    const gatedStart = await api<CreateSessionResponse>(
      dbUnverified,
      "/api/sessions",
      { requestId: randomUUID(), target: { kind: "demo" } },
    );
    expect(gatedStart.response.status).toBe(200);
    gatedSession = gatedStart.data.session;
    // This is the existing database-verification boundary fixture, not a fake
    // auth cookie: Auth still confirms the user, while private RPC access fails.
    const gated = fixtureSql(
      `update public.profiles set email_verified_at=null where user_id=${sqlLiteral(users[3].id)} returning user_id;`,
    );
    expect(gated).toBe(users[3].id);
  }, 60_000);

  afterAll(async () => {
    await cleanupTestUsers(users);
  });

  function expectTutorial(output: string) {
    const tutorial = validContent();
    expect(output).toContain("Pro level situation.");
    expect(output).toContain("Make your decision");
    expect(output).toContain("Start with the tutorial");
    expect(output).toContain("Visit the library");
    expect(output).toContain("Start the tutorial with TenZ on Bind");
    expect(output).toContain("/tutorial/decision.png");
    expect(output).toContain(tutorial.question);
    for (const option of tutorial.options)
      expect(output).toContain(option.label);
  }

  function expectNoPrivatePayload(output: string) {
    for (const value of [
      privateAnalysis,
      firstContent.question,
      ...firstContent.options.map((option) => option.label),
      firstContent.outcomeText,
      "_yPrykaB2nE", // The Tutorial recording ID
      privateContext,
      privateDraft,
      owner.email,
      ...users.map((user) => user.email),
    ])
      expect(output).not.toContain(value);
    expect(output).not.toContain("youtube.com/embed/");
    expect(output).not.toContain("/api/videos/");
    expect(output).not.toMatch(/<iframe\b|<video\b/);
  }

  it.each([false, true])(
    "renders current metadata and matching bounded discovery for guests (RSC=%s)",
    async (rsc) => {
      const catalogue = await api<LibraryListResponse>(
        null,
        "/api/library/scenarios",
      );
      const collections = await api<LibraryPlaylistResponse>(
        null,
        "/api/library/playlists",
      );
      expect(catalogue.response.status).toBe(200);
      expect(collections.response.status).toBe(200);
      const output = await page(null, rsc);
      expectTutorial(output);
      expect(output).toContain("/library/bind-clove-smoke-contest");
      expect(output).toContain(
        "At 35 HP and down a player, how do you contest this smoked approach?",
      );
      for (const scenario of catalogue.data.scenarios
        .filter((item) => item.id !== "bind-clove-smoke-contest")
        .slice(0, 3))
        expect(output).toContain(`/library/${scenario.id}`);
      for (const collection of collections.data.playlists.slice(0, 3))
        expect(output).toContain(`/library/playlists/${collection.id}`);
      expect(output).toContain(publicFirst);
      expect(output).toContain(publicSecond);
      expect(output).toContain(publicPlaylist);
      expect(output).toContain("Home public coach");
      for (const session of [aSession, bSession, gatedSession])
        expect(output).not.toContain(session.id);
      expectNoPrivatePayload(output);
    },
  );

  it.each([false, true])(
    "isolates successive A, B and guest responses (RSC=%s)",
    async (rsc) => {
      const first = await page(a, rsc);
      expect(first).toContain(`/play/${aSession.id}`);
      expectTutorial(first);
      expect(first).not.toContain(bSession.id);
      expect(first).not.toContain(gatedSession.id);
      expectNoPrivatePayload(first);
      const second = await page(b, rsc);
      expectTutorial(second);
      expect(second).toContain(`/play/${bSession.id}`);
      expect(second).not.toContain(aSession.id);
      expect(second).not.toContain(gatedSession.id);
      expectNoPrivatePayload(second);
      const guest = await page(null, rsc);
      expect(guest).not.toContain(aSession.id);
      expect(guest).not.toContain(bSession.id);
      expectNoPrivatePayload(guest);
    },
  );

  it.each([false, true])(
    "keeps the Tutorial and discovery when private progress fails (RSC=%s)",
    async (rsc) => {
      const output = await page(dbUnverified, rsc);
      expect(output).toContain("/library/bind-clove-smoke-contest");
      // Client-rendered navigation contributes its links only to HTML.
      if (!rsc) expect(output).toContain("/history");
      expect(output).not.toContain("/play/");
      expect(output).not.toContain(gatedSession.id);
      expectTutorial(output);
      expect(output).toContain("/tutorial");
      expectNoPrivatePayload(output);
    },
  );

  it("does not create sessions or change saved answers, pins, phases or timestamps on repeated Home reads", async () => {
    async function persistedRows() {
      const userIds = users.map(({ id }) => sqlLiteral(id)).join(",");
      return JSON.parse(
        fixtureSql(`select jsonb_build_array(
          (select coalesce(jsonb_agg(to_jsonb(saved) order by saved.id),'[]'::jsonb)
            from public.training_sessions saved where saved.user_id in (${userIds})),
          (select coalesce(jsonb_agg(to_jsonb(saved) order by saved.id),'[]'::jsonb)
            from public.training_session_items saved where saved.user_id in (${userIds})),
          (select coalesce(jsonb_agg(to_jsonb(saved) order by saved.id),'[]'::jsonb)
            from public.attempts saved where saved.user_id in (${userIds}))
        );`),
      );
    }
    const before = await persistedRows();
    for (const browser of [a, b, empty, dbUnverified, a, empty])
      await page(browser);
    expect(await persistedRows()).toEqual(before);
    const history = await api<SessionHistoryResponse>(empty, "/api/sessions");
    expect(history.response.status).toBe(200);
    expect(history.data.sessions).toEqual([]);
    const saved = await api<SessionSnapshot>(a, `/api/sessions/${aSession.id}`);
    expect(saved.response.status).toBe(200);
    expect(saved.data).toEqual(aSession);
  });

  it("selects the most recently played unfinished run, including a Playlist at final review", async () => {
    const newer = await api<CreateSessionResponse>(a, "/api/sessions", {
      requestId: randomUUID(),
      target: { kind: "scenario", scenarioId: "bind-clove-utility-window" },
    });
    expect(newer.response.status).toBe(200);
    const newerPath = `/play/${newer.data.session.id}`;
    const first = await page(a);
    expect(first).toContain(newerPath);
    expect(first).not.toContain(aSession.id);

    const advanced = await api<SessionMutationResponse>(
      a,
      `/api/sessions/${aSession.id}/advance`,
      {
        requestId: randomUUID(),
        expectedRevision: aSession.revision,
        fromItemId: aSession.items[0].id,
      },
    );
    expect(advanced.response.status).toBe(200);
    const last = advanced.data.session.items[1];
    const answered = await api<SessionMutationResponse>(
      a,
      `/api/sessions/${aSession.id}/items/${last.id}/answer`,
      {
        requestId: randomUUID(),
        expectedRevision: advanced.data.session.revision,
        optionId: last.challenge.options[0].id,
      },
    );
    expect(answered.data.session).toMatchObject({
      phase: "review",
      status: "in_progress",
      currentIndex: 1,
    });
    const finalReview = await page(a);
    expect(finalReview).toContain(`/play/${aSession.id}`);
    expect(finalReview).not.toContain(newerPath);
  });

  it.each([false, true])(
    "offers the Tutorial without saved progress while awaiting verification (RSC=%s)",
    async (rsc) => {
      const home = await page(awaitingVerification, rsc);
      expect(home).toContain("Verify your email");
      expectTutorial(home);
      expect(home).not.toContain("Resume session");
      for (const session of [
        unverifiedSession,
        aSession,
        bSession,
        gatedSession,
      ])
        expect(home).not.toContain(session.id);
    },
  );

  it("keeps the Tutorial available through previews, starting and completing practice", async () => {
    expectTutorial(await page(empty));
    for (const path of ["/tutorial", `/library/${secondScenario.id}`]) {
      expect((await visitPage(empty, path)).response.status).toBe(200);
      expectTutorial(await page(empty));
    }
    const start = await api<CreateSessionResponse>(empty, "/api/sessions", {
      requestId: randomUUID(),
      target: { kind: "scenario", scenarioId: secondScenario.id },
    });
    expect(start.response.status).toBe(200);
    expectTutorial(await page(empty));
    const session = start.data.session;
    const item = session.items[0];
    const answer = await api<SessionMutationResponse>(
      empty,
      `/api/sessions/${session.id}/items/${item.id}/answer`,
      {
        requestId: randomUUID(),
        expectedRevision: session.revision,
        optionId: item.challenge.options[0].id,
      },
    );
    expect(answer.response.status).toBe(200);
    const finish = await api<SessionMutationResponse>(
      empty,
      `/api/sessions/${session.id}/advance`,
      {
        requestId: randomUUID(),
        expectedRevision: answer.data.session.revision,
        fromItemId: item.id,
      },
    );
    expect(finish.data.session.phase).toBe("completed");
    expectTutorial(await page(empty));
  });

  it("keeps a creator's unpublished edits out of Home while displaying the current publication", async () => {
    firstContent = { ...firstContent, title: privateEdit };
    firstScenario = await saveDraftFixture(owner, firstScenario, firstContent);
    const output = await page(null);
    expect(output).toContain(publicFirst);
    expect(output).not.toContain(privateEdit);
    expect(output).not.toContain(privateDraft);
  });

  it("removes withdrawn scenarios and blocked playlists without affecting saved resume", async () => {
    firstScenario = await withdrawScenario(owner, firstScenario);
    const output = await page(null);
    expect(output).not.toContain(publicFirst);
    expect(output).not.toContain(`/library/${firstScenario.id}`);
    expect(output).not.toContain(`/library/playlists/${playlist.id}`);
    expect(output).toContain(`/library/${secondScenario.id}`);
    const collections = await api<LibraryPlaylistResponse>(
      null,
      "/api/library/playlists",
    );
    expect(
      collections.data.playlists.some((item) => item.id === playlist.id),
    ).toBe(false);
    const own = await page(a);
    expect(own).toContain(`/play/${aSession.id}`);
    expect(own).toContain(publicPlaylist);
  });

  it("does not revive a stale playlist just because its withdrawn source is republished", async () => {
    firstScenario = await republishScenario(owner, firstScenario);
    const output = await page(null);
    expect(output).toContain(privateEdit);
    expect(output).toContain(`/library/${firstScenario.id}`);
    expect(output).not.toContain(`/library/playlists/${playlist.id}`);
    const collections = await api<LibraryPlaylistResponse>(
      null,
      "/api/library/playlists",
    );
    expect(
      collections.data.playlists.some((item) => item.id === playlist.id),
    ).toBe(false);
  });
});
