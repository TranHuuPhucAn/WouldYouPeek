import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import { networkProgram } from "../../scripts/ticket-review/network.mjs";
import { beforeAll, describe, expect, it } from "vitest";
import type { ApiErrorResponse } from "@/contracts/challenge";
import type {
  CreatorDraftContent,
  CreatorListResponse,
  CreatorMutationResponse,
  CreatorReviewPreview,
  CreatorScenarioSnapshot,
} from "@/contracts/creator";
import type {
  LibraryListResponse,
  LibraryScenarioPreview,
} from "@/contracts/library";
import type {
  CreateSessionResponse,
  SessionHistoryResponse,
  SessionMutationResponse,
  SessionSnapshot,
} from "@/contracts/session";
import {
  checklist,
  createDraftFixture,
  createVerifiedCreator,
  publishScenarioFixture,
  validContent,
} from "../integration/helpers/creator-scenarios";
import {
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
import { launchChrome, restrictToApp } from "./helpers/chrome";

for (const kind of ["scenario", "playlist"] as const) {
  it.each(["fail", "lose-reply"])("persists one " + kind + " and one edit across %s and retry", async (mode) => {
    const creator = await loginBrowser(await createVerifiedCreator());
    const origin = appOrigin();
    const browser = await launchChrome();
    try {
      const tab = await browser.newPage({ baseURL: origin });
      await restrictToApp(tab.context(), origin);
      await tab.context().addCookies(
        [...creator.jar].map(([name, value]) => ({ name, value, url: origin })),
      );
      await tab.goto(kind === "scenario" ? "/creator" : "/creator/playlists");
      const command = (...args: [string, ...string[]]) =>
        runInNewContext(networkProgram(args, origin, false)!, { setTimeout, clearTimeout })(tab);
      const base = "/api/creator/" + kind + "s";
      const list = async () =>
        (await api<Record<string, { id: string }[]>>(creator, base)).data[kind + "s"];
      const lost = mode === "lose-reply";
      async function retry(path: string, payload: object, inspect: () => Promise<void>) {
        const method = path === base ? "POST" : "PUT";
        const body = JSON.stringify(payload);
        await command("hold", (method === "POST" ? "create-" : "save-") + kind);
        const submit = () => tab.evaluate(async ({ path, method, body }) => {
          const response = await fetch(path, {
            method, body, headers: { "Content-Type": "application/json" },
          }).catch(() => null);
          return response ? response.json() : null;
        }, { path, method, body });
        const first = submit();
        await expect.poll(async () => (await command("requests")).pending).toBeTruthy();
        const { pending } = await command("requests");
        const result = await command(mode, pending);
        expect(await first).toBeNull();
        if (lost) expect(result.history.find((r: { id: string }) => r.id === pending))
          .toMatchObject({ status: 200, outcome: "lost-reply" });
        await inspect();
        const confirmed = await submit();
        expect(confirmed.replayed).toBe(lost);
        await tab.reload();
        return confirmed[kind];
      }
      const created = await retry(base, { requestId: randomUUID() }, async () => {
        expect(await list()).toHaveLength(lost ? 1 : 0);
      });
      expect((await list()).map(row => row.id)).toEqual([created.id]);
      const endpoint = base + "/" + created.id;
      const load = async () => (await api(creator, endpoint)).data;
      const title = "Confirmed edit";
      const content = kind === "scenario"
        ? { ...validContent(), title }
        : { title, description: "", items: [] };
      const saved = { revision: created.revision + 1, draft: { content: { title } } };
      await retry(endpoint, {
        requestId: randomUUID(), expectedRevision: created.revision, content,
      }, async () => {
        expect(await load()).toMatchObject(lost ? saved : { revision: created.revision });
      });
      expect(await load()).toMatchObject(saved);
    } finally {
      await browser.close();
    }
  }, 60_000);
}

it("searches a private draft beyond page one and restores the loaded Studio view from its editor", async () => {
  const creator = await createVerifiedCreator();
  const target = await createDraftFixture(creator, {
    ...validContent(),
    title: "Opening on B",
  });
  for (let i = 1; i <= 20; i++)
    await createDraftFixture(creator, {
      ...validContent(),
      title: "Opening " + i,
    });
  const { jar } = await loginBrowser(creator);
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
    const title = main.getByRole("link", { name: target.draft.content.title });
    const search = main.getByRole("searchbox", { name: "Search titles" });
    const more = main.getByRole("button", { name: "Load more scenarios" });
    await more.waitFor();
    expect(await title.count()).toBe(0);
    await search.fill("on B");
    await title.waitFor();
    await main.getByRole("button", { name: "Private drafts" }).click();
    await search.fill("Opening");
    await more.click();
    await title.scrollIntoViewIfNeeded();
    const y = await tab.evaluate(() => window.scrollY);
    expect(y).toBeGreaterThan(0);
    await title.click();
    await tab.waitForURL("**/creator/scenarios/" + target.id);
    await tab.goBack();
    await title.waitFor();
    expect(await search.inputValue()).toBe("Opening");
    expect(
      await main
        .getByRole("button", { name: "Private drafts", pressed: true })
        .count(),
    ).toBe(1);
    await expect
      .poll(() => title.evaluate((el) => el === document.activeElement))
      .toBe(true);
    expect(await tab.evaluate(() => document.documentElement.scrollWidth)).toBe(
      320,
    );
    expect(await tab.evaluate(() => window.scrollY)).toBeCloseTo(y, 0);
    await main
      .getByRole("row")
      .filter({ hasText: "Opening on B" })
      .getByRole("link", { name: /Review/ })
      .click();
    await tab.waitForURL("**/creator/scenarios/" + target.id + "/review");
    await tab
      .getByRole("heading", { level: 1, name: target.draft.content.title })
      .waitFor();
    expect(await main.innerText()).toContain(
      "Saved revision " + target.draft.revision,
    );
  } finally {
    await browser.close();
  }
}, 60_000);

it("saves incomplete edits across sections and resolves a stale draft without changing its publication", async () => {
  const owner = await createVerifiedCreator();
  const original = await publishScenarioFixture(owner);
  const origin = appOrigin();
  const browser = await launchChrome();
  async function open(width: number) {
    const { jar } = await loginBrowser(owner);
    const tab = await browser.newPage({
      baseURL: origin,
      viewport: { width, height: 850 },
      reducedMotion: width === 320 ? "reduce" : "no-preference",
    });
    await restrictToApp(tab.context(), origin);
    await tab
      .context()
      .addCookies(
        [...jar].map(([name, value]) => ({ name, value, url: origin })),
      );
    await tab.goto("/creator/scenarios/" + original.id);
    const section = (name: string) =>
      tab.getByRole("tab", { name: new RegExp("^" + name) }).click();
    const save = tab.getByRole("button", { name: "Save draft" });
    const title = tab.getByLabel("Scenario title");
    await tab.getByRole("link", { name: "Review saved scenario" }).waitFor();
    return { tab, section, save, title };
  }
  try {
    const { tab, section, save, title } = await open(1440);
    const phone = await open(320);
    await phone.section("Details");
    await phone.title.fill("Phone edit");
    await phone.tab
      .getByRole("button", { name: "Preview", exact: true })
      .click();
    await phone.tab.getByText("Phone edit", { exact: true }).waitFor();
    await phone.tab.getByRole("button", { name: "Edit", exact: true }).click();
    expect(await phone.title.inputValue()).toBe("Phone edit");
    await section("Timing");
    const pause = tab.getByLabel("Decision pause");
    await pause.fill("unfinished");
    await section("Details");
    await title.fill("Desktop edit");
    await tab.getByRole("link", { name: /Decision pause/ }).click();
    await expect
      .poll(() => pause.evaluate((el) => el === document.activeElement))
      .toBe(true);
    expect(await pause.inputValue()).toBe("unfinished");
    await pause.fill("");
    await section("Details");
    const endpoint = "/api/creator/scenarios/" + original.id;
    // Interrupt the confirmation after the server commits. Keep typing before retrying.
    await tab.route(
      "**" + endpoint,
      async (route) => {
        await route.fetch();
        await route.abort();
      },
      { times: 1 },
    );
    await save.click();
    const retry = tab.getByRole("button", { name: "Retry the same save" });
    await retry.waitFor();
    let release!: () => void;
    const gate = new Promise<void>((done) => {
      release = done;
    });
    await tab.route(
      "**" + endpoint,
      async (route) => {
        const result = await route.fetch();
        await gate;
        await route.fulfill({ response: result });
      },
      { times: 1 },
    );
    const response = tab.waitForResponse(
      (res) => res.request().method() === "PUT" && res.url().endsWith(endpoint),
    );
    await retry.click();
    try {
      await tab.getByText("Saving draft…", { exact: true }).waitFor();
      await title.fill("Later edit");
    } finally {
      release();
    }
    const saved: CreatorMutationResponse = await (await response).json();
    expect(saved.replayed).toBe(true);
    expect(saved.scenario.draft.revision).toBe(original.draft.revision + 1);
    expect(saved.scenario.review).toBeNull();
    await tab.getByText("Unsaved changes", { exact: true }).waitFor();
    expect(await title.inputValue()).toBe("Later edit");
    await save.click();
    await tab.getByText("All changes saved.", { exact: true }).waitFor();
    const notice = tab.getByRole("status").filter({ hasText: "Draft saved." });
    await notice.waitFor();
    await tab
      .getByRole("button", { name: "Dismiss notification" })
      .press("Enter");
    await notice.waitFor({ state: "hidden" });
    expect(
      await tab.getByText("All changes saved.", { exact: true }).isVisible(),
    ).toBe(true);
    await tab.reload();
    await section("Timing");
    expect(await pause.inputValue()).toBe("");
    await section("Details");
    expect(await title.inputValue()).toBe("Later edit");
    await tab.getByRole("link", { name: "Review saved scenario" }).click();
    await tab.waitForURL("**/creator/scenarios/" + original.id + "/review");
    await tab.getByRole("link", { name: /^Decision pause ·/ }).click();
    await expect
      .poll(() => pause.evaluate((el) => el === document.activeElement))
      .toBe(true);
    expect(await pause.inputValue()).toBe("");
    await phone.save.click();
    await phone.tab
      .getByRole("button", { name: "Compare with latest" })
      .click();
    const differences = phone.tab.getByRole("region", {
      name: "Draft differences",
    });
    await differences.waitFor();
    expect(await differences.innerText()).toContain("Later edit");
    expect(await phone.title.inputValue()).toBe("Phone edit");
    expect(
      await phone.tab.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
    await differences
      .getByRole("button", { name: "Replace my edits with this saved draft" })
      .click();
    await phone.section("Details");
    expect(await phone.title.inputValue()).toBe("Later edit");
    const live = await api<LibraryScenarioPreview>(
      null,
      "/api/library/scenarios/" + original.id,
    );
    expect(live.data.title).toBe(original.draft.content.title);
  } finally {
    await browser.close();
  }
}, 60_000);

it("previews a saved scenario without practice and publishes and withdraws it separately on mobile", async () => {
  const creator = await createVerifiedCreator();
  const content = validContent();
  content.media.decisionSeconds = content.media.startSeconds! + 3;
  content.media.endSeconds = content.media.decisionSeconds + 2;
  const draft = await createDraftFixture(creator, content);
  const owner = await loginBrowser(creator);
  const origin = appOrigin();
  const browser = await launchChrome();
  try {
    const tab = await browser.newPage({
      baseURL: origin,
      viewport: { width: 320, height: 720 },
      reducedMotion: "reduce",
    });
    await restrictToApp(tab.context(), origin);
    await tab
      .context()
      .addCookies(
        [...owner.jar].map(([name, value]) => ({ name, value, url: origin })),
      );
    await tab.addInitScript({ path: "scripts/ticket-review/youtube.js" });
    await tab.goto(`/creator/scenarios/${draft.id}/review`);
    const main = tab.getByRole("main");
    const preview = main.getByRole("region", { name: "Creator Preview" });
    const button = (name: string) =>
      main.getByRole("button", { name, exact: true });
    await button("Play setup").click();
    await preview
      .getByRole("radio", { name: content.options[0].label })
      .click();
    await button("Lock in your call").click();
    await preview
      .getByRole("region", { name: "Results" })
      .getByRole("button", { name: "Continue" })
      .click();
    const debrief = preview.getByRole("region", { name: "Answer feedback" });
    await debrief.waitFor();
    expect(
      (await api<SessionHistoryResponse>(owner, "/api/sessions")).data.sessions,
    ).toEqual([]);

    const mark = button("Mark reviewed");
    const checks = main
      .getByRole("group", { name: "Confirm your review" })
      .getByRole("checkbox");
    expect(await checks.count()).toBe(7);
    for (const box of await checks.all()) {
      expect(await mark.isDisabled()).toBe(true);
      await box.check();
    }
    await main.getByText("7 of 7 checked").waitFor();
    const publish = button("Publish scenario");
    expect(await publish.isDisabled()).toBe(true);
    await mark.click();
    await button("This revision is reviewed").waitFor();
    expect(await debrief.isVisible()).toBe(true);
    const entry = "/api/library/scenarios/" + draft.id;
    expect((await api(null, entry)).response.status).toBe(404);
    await publish.click();
    await main.getByText(/is now visible in the Library/).waitFor();
    expect(
      await main
        .getByRole("link", { name: "View Library entry" })
        .getAttribute("href"),
    ).toBe("/library/" + draft.id);
    expect(await tab.evaluate(() => document.documentElement.scrollWidth)).toBe(
      320,
    );
    const unpublish = button("Unpublish scenario");
    await unpublish.click();
    await button("Cancel").click();
    expect((await api<LibraryScenarioPreview>(null, entry)).data.title).toBe(
      content.title,
    );
    await unpublish.click();
    await button("Confirm unpublish").click();
    await main.getByText(/Scenario withdrawn/).waitFor();
    await tab.reload();
    await main.getByText("0 of 7 checked").waitFor();
    expect(await button("Republish").isDisabled()).toBe(true);
    expect((await api(null, entry)).response.status).toBe(404);
  } finally {
    await browser.close();
  }
}, 60_000);

describe("creator publication and selected learning through real Next HTTP routes", () => {
  let creator: Browser, learner: Browser, other: Browser;
  let learnerUser: TestUser,
    scenario: CreatorScenarioSnapshot,
    session: SessionSnapshot;
  let publishBody: {
    requestId: string;
    expectedRevision: number;
    reviewId: string;
  };
  const createId = randomUUID();
  const endpoint = () => `/api/creator/scenarios/${scenario.id}`;

  beforeAll(async () => {
    appOrigin();
    learnerUser = await createVerifiedTestUser();
    const [ownerUser, otherUser] = await Promise.all([
      createVerifiedTestUser(),
      createVerifiedTestUser(),
    ]);
    [creator, learner, other] = await Promise.all([
      loginBrowser(ownerUser),
      loginBrowser(learnerUser),
      loginBrowser(otherUser),
    ]);
    for (const browser of [creator, other])
      expect(
        (await api(browser, "/api/account/creator", {})).response.status,
      ).toBe(200);
  });
  // Published fixtures are intentionally retained within the owned disposable
  // project; stack disposal removes them without weakening immutable-history rules.

  async function save(content: CreatorDraftContent) {
    const result = await api<CreatorMutationResponse>(
      creator,
      endpoint(),
      { requestId: randomUUID(), expectedRevision: scenario.revision, content },
      { method: "PUT" },
    );
    expect(result.response.status).toBe(200);
    scenario = result.data.scenario;
    return result;
  }
  async function review() {
    const result = await api<CreatorMutationResponse>(
      creator,
      `${endpoint()}/review`,
      {
        requestId: randomUUID(),
        expectedRevision: scenario.revision,
        checklist: checklist(),
      },
    );
    expect(result.response.status).toBe(200);
    scenario = result.data.scenario;
  }

  it("limits YouTube credits to creators and a single video ID", async () => {
    const credit = "/api/creator/youtube?videoId=Z-y_9qK17Ws";
    expect((await api(null, credit)).response.status).toBe(401);
    expect((await api(learner, credit)).response.status).toBe(403);
    expect((await api(creator, credit + ",abcdefghijk")).response.status).toBe(
      400,
    );
    expect((await api(creator, credit)).response.status).toBe(200);
  });

  it("requires verified creator identity and keeps missing/foreign drafts indistinguishable", async () => {
    expect((await api(null, "/api/creator/scenarios")).response.status).toBe(
      401,
    );
    expect((await api(learner, "/api/creator/scenarios")).response.status).toBe(
      403,
    );
    expect((await api(null, "/api/library/scenarios")).response.status).toBe(
      200,
    );
    const created = await api<CreatorMutationResponse>(
      creator,
      "/api/creator/scenarios",
      { requestId: createId },
    );
    expect(created.response.status).toBe(200);
    scenario = created.data.scenario;
    expect(scenario.readiness.canReview).toBe(false);
    expect(
      (
        await api<CreatorMutationResponse>(creator, "/api/creator/scenarios", {
          requestId: createId,
        })
      ).data,
    ).toMatchObject({ replayed: true, scenario: { id: scenario.id } });
    const foreign = await api(other, endpoint());
    const missing = await api(other, `/api/creator/scenarios/${randomUUID()}`);
    expect(foreign.response.status).toBe(404);
    expect(foreign.data).toEqual(missing.data);
    expect(
      (
        await api(
          other,
          endpoint(),
          {
            requestId: randomUUID(),
            expectedRevision: scenario.revision,
            content: validContent(),
          },
          { method: "PUT" },
        )
      ).response.status,
    ).toBe(404);
  });

  it("saves canonical content, previews without learner history, and reviews an exact saved revision", async () => {
    const content = validContent();
    content.title = `  HTTP creator scenario ${randomUUID()}  `;
    await save(content);
    expect(scenario.draft.content.title).toBe(content.title.trim());
    expect(scenario.readiness).toEqual({ canReview: true, issues: [] });
    const preview = await api<CreatorReviewPreview>(
      creator,
      `${endpoint()}/review?revision=${scenario.revision}`,
    );
    expect(preview.response.status).toBe(200);
    expect(preview.data.challenge.id).toBe(scenario.id);
    expect(Object.keys(preview.data.feedbackByOption)).toHaveLength(
      content.options.length,
    );
    expect(
      (await api<SessionHistoryResponse>(creator, "/api/sessions")).data
        .sessions,
    ).toEqual([]);
    const oldRevision = scenario.revision;
    await review();
    const reviewId = scenario.review!.id,
      draftRevision = scenario.draft.revision;
    await save(scenario.draft.content);
    expect(scenario.review?.id).toBe(reviewId);
    expect(scenario.draft.revision).toBe(draftRevision);
    expect(
      (await api(creator, `${endpoint()}/review?revision=${oldRevision}`))
        .response.status,
    ).toBe(409);
    const listing = await api<CreatorListResponse>(
      creator,
      "/api/creator/scenarios?status=unpublished",
    );
    expect(listing.data.scenarios.map((s) => s.id)).toContain(scenario.id);
  });

  it("publishes safe library metadata and starts only the selected pinned scenario", async () => {
    publishBody = {
      requestId: randomUUID(),
      expectedRevision: scenario.revision,
      reviewId: scenario.review!.id,
    };
    const published = await api<CreatorMutationResponse>(
      creator,
      `${endpoint()}/publish`,
      publishBody,
    );
    expect(published.response.status).toBe(200);
    scenario = published.data.scenario;
    expect(published.data.publishedVersion).toBe("creator-1");
    expect(
      (await api(null, `/api/challenges/${scenario.id}`)).response.status,
    ).toBe(404);
    const preview = await api<LibraryScenarioPreview>(
      learner,
      `/api/library/scenarios/${scenario.id}`,
    );
    expect(preview.response.status).toBe(200);
    expect(preview.data).toMatchObject({
      id: scenario.id,
      provenance: "creator",
    });
    for (const field of [
      "question",
      "options",
      "analysis",
      "observedAction",
      "reveal",
      "ownerId",
      "email",
    ])
      expect(preview.data).not.toHaveProperty(field);
    const list = await api<LibraryListResponse>(
      learner,
      "/api/library/scenarios",
    );
    expect(list.data.scenarios.map((s) => s.id)).toContain(scenario.id);
    const started = await api<CreateSessionResponse>(learner, "/api/sessions", {
      requestId: randomUUID(),
      target: { kind: "scenario", scenarioId: scenario.id },
    });
    expect(started.response.status).toBe(200);
    session = started.data.session;
    expect(session).toMatchObject({
      target: { kind: "scenario", scenarioId: scenario.id },
      title: scenario.draft.content.title,
      phase: "setup",
    });
    expect(session.items).toHaveLength(1);
    expect(session.items[0].challenge.contentVersion).toBe("creator-1");
    expect(session.items[0].answer).toBeNull();
    const demo = await api<CreateSessionResponse>(learner, "/api/sessions", {
      requestId: randomUUID(),
      target: { kind: "demo" },
    });
    expect(demo.response.status).toBe(200);
    expect(demo.data.created).toBe(true);
    expect(demo.data.session.id).not.toBe(session.id);
    // Leave only the selected run so its Completed tab is the initial
    // History view after withdrawal and Finish.
    expect((await page(learner, "/history")).html).toContain(
      `/play/${demo.data.session.id}`,
    );
    expect(
      (
        await api(learner, `/api/sessions/${demo.data.session.id}/end`, {
          requestId: randomUUID(),
          expectedRevision: demo.data.session.revision,
        })
      ).response.status,
    ).toBe(200);
  });

  it("keeps a pinned learner version while later edits are reviewed and published", async () => {
    const content = structuredClone(scenario.draft.content);
    content.question = "Updated creator question for version two";
    content.analysis.author = "ai-assisted";
    await save(content);
    expect(scenario.review).toBeNull();
    expect(
      (
        await api(creator, `${endpoint()}/publish`, {
          requestId: randomUUID(),
          expectedRevision: scenario.revision,
          reviewId: publishBody.reviewId,
        })
      ).response.status,
    ).toBe(409);
    await review();
    const published = await api<CreatorMutationResponse>(
      creator,
      `${endpoint()}/publish`,
      {
        requestId: randomUUID(),
        expectedRevision: scenario.revision,
        reviewId: scenario.review!.id,
      },
    );
    expect(published.response.status).toBe(200);
    scenario = published.data.scenario;
    expect(scenario.publication.currentVersion).toBe("creator-2");
    const publicCurrent = await api<LibraryScenarioPreview>(
      null,
      `/api/library/scenarios/${scenario.id}`,
    );
    expect(publicCurrent.response.status).toBe(200);
    expect(publicCurrent.data).toMatchObject({
      id: scenario.id,
      title: scenario.draft.content.title,
      editorialOrigin: "creator",
      provenance: "ai-assisted",
    });
    expect(publicCurrent.data.player.displayName).toBe("TenZ");
    expect(
      (await api<SessionSnapshot>(learner, `/api/sessions/${session.id}`)).data
        .items[0].challenge.question,
    ).toBe(session.items[0].challenge.question);
    const replay = await api<CreatorMutationResponse>(
      creator,
      `${endpoint()}/publish`,
      publishBody,
    );
    expect(replay.data).toMatchObject({
      replayed: true,
      publishedVersion: "creator-1",
      scenario: { publication: { currentVersion: "creator-2" } },
    });
  });

  it("withdraws new availability while old sessions reveal, finish, and reload from history", async () => {
    const withdrawn = await api<CreatorMutationResponse>(
      creator,
      `${endpoint()}/unpublish`,
      { requestId: randomUUID(), expectedRevision: scenario.revision },
    );
    expect(withdrawn.response.status).toBe(200);
    scenario = withdrawn.data.scenario;
    expect(scenario.review).toBeNull();
    expect(
      (await api(null, `/api/library/scenarios/${scenario.id}`)).response
        .status,
    ).toBe(404);
    expect(
      (await api(learner, `/api/library/scenarios/${scenario.id}`)).response
        .status,
    ).toBe(404);
    expect(
      (
        await api(other, "/api/sessions", {
          requestId: randomUUID(),
          target: { kind: "scenario", scenarioId: scenario.id },
        })
      ).response.status,
    ).toBe(404);
    const item = session.items[0];
    const answered = await api<SessionMutationResponse>(
      learner,
      `/api/sessions/${session.id}/items/${item.id}/answer`,
      {
        requestId: randomUUID(),
        expectedRevision: session.revision,
        optionId: item.challenge.options[0].id,
      },
    );
    expect(answered.response.status).toBe(200);
    session = answered.data.session;
    expect(session.phase).toBe("review");
    expect(session.items[0].answer?.result.analysis?.author).toBe("creator");
    const finished = await api<SessionMutationResponse>(
      learner,
      `/api/sessions/${session.id}/advance`,
      {
        requestId: randomUUID(),
        expectedRevision: session.revision,
        fromItemId: item.id,
      },
    );
    expect(finished.response.status).toBe(200);
    session = finished.data.session;
    expect(session).toMatchObject({ phase: "completed", revision: 2 });
    const fresh = await loginBrowser(learnerUser);
    const saved = (await page(fresh, "/history")).html;
    expect(saved).toContain("Review saved decision");
    expect(saved).toContain("Replay unavailable");
    expect(
      (await api<SessionSnapshot>(fresh, `/api/sessions/${session.id}`)).data,
    ).toEqual(session);
    expect(
      (await api<SessionHistoryResponse>(fresh, "/api/sessions")).data.sessions,
    ).toContainEqual(
      expect.objectContaining({
        id: session.id,
        title: session.title,
        totalCount: 1,
        status: "completed",
      }),
    );
  });

  it("rejects oversized, malformed, unsupported, and cross-origin writes without changing saved state", async () => {
    const before = scenario.revision;
    const request = {
      requestId: randomUUID(),
      expectedRevision: before,
      content: scenario.draft.content,
    };
    const badRequests: NonNullable<Parameters<typeof api>[3]>[] = [
      { method: "PUT", headers: { Origin: "https://other.example" } },
      { method: "PUT", headers: { "Content-Type": "text/plain" } },
      { method: "PUT", rawBody: "{" },
    ];
    for (const options of badRequests)
      expect(
        (await api(creator, endpoint(), request, options)).response.status,
      ).toBe(400);
    const tooLarge = await api<ApiErrorResponse>(
      creator,
      endpoint(),
      undefined,
      {
        method: "PUT",
        rawBody: JSON.stringify({ padding: "🙂".repeat(18_000) }),
      },
    );
    expect(tooLarge.response.status).toBe(413);
    expect(tooLarge.data.error.code).toBe("PAYLOAD_TOO_LARGE");
    expect(
      (
        await api(
          creator,
          endpoint(),
          { ...request, ownerId: randomUUID() },
          { method: "PUT" },
        )
      ).response.status,
    ).toBe(400);
    for (const path of [
      "/api/creator/scenarios?status=all&status=published",
      "/api/creator/scenarios?limit=1000",
      "/api/library/scenarios?cursor=garbage",
      `${endpoint()}/review?revision=01`,
    ])
      expect((await api(creator, path)).response.status).toBe(400);
    expect(
      (await api<CreatorScenarioSnapshot>(creator, endpoint())).data.revision,
    ).toBe(before);
  });
});
