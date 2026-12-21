import { randomUUID } from "node:crypto";
import { datedHistory } from "../../scripts/ticket-review/dated-history";
import type { Browser, Page } from "playwright-core";
import { fixtureSql, sqlLiteral } from "../integration/helpers/database";
import { expect, it } from "vitest";
import { appOrigin, loginBrowser } from "./helpers/browser";
import { launchChrome, restrictToApp } from "./helpers/chrome";
import {
  createVerifiedCreator,
  finishSession,
  publishScenarioFixture,
  rpc,
  startSingle,
  validContent,
} from "../integration/helpers/creator-scenarios";
import {
  publishPlaylist,
  saveProfile,
  selected,
  startPlaylist,
} from "../integration/helpers/playlists";
import {
  type TestUser,
  cleanupTestUsers,
  createVerifiedTestUser,
} from "../integration/helpers/test-users";

async function signedInContext(
  browser: Browser,
  learner: TestUser,
  origin: string,
  timezoneId?: string,
) {
  const context = await browser.newContext({ baseURL: origin, timezoneId });
  const { jar } = await loginBrowser(learner);
  await context.addCookies(
    [...jar].map(([name, value]) => ({ name, value, url: origin })),
  );
  return context;
}

it("orders History by activity and localizes precise saved times across Melbourne midnight and New Year", async () => {
  const origin = appOrigin();
  const learner = await createVerifiedTestUser();
  const browser = await launchChrome();
  try {
    const guide = await datedHistory(learner, await createVerifiedCreator());
    const context = await signedInContext(browser, learner, origin, guide.timeZone);
    await restrictToApp(context, origin);
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date(guide.reference));
    await page.goto("/history");
    await page.getByText("Today · 00:07").first().waitFor();
    for (const [name, expected] of [
      ["In progress", guide.inProgress],
      ["Completed", guide.completed],
    ] as const) {
      await page.getByRole("tab", { name }).click();
      const rows = page.getByRole("article");
      const entries = [...expected.scenarios, ...expected.playlists];
      expect(await rows.count()).toBe(entries.length);
      for (const [index, entry] of entries.entries()) {
        const row = rows.nth(index);
        expect(await row.innerText()).toContain(entry.title);
        const time = row.locator("time");
        expect(await time.innerText()).toBe(entry.local);
        const exact = await time.getAttribute("aria-label");
        expect(exact).toBe(await time.getAttribute("datetime"));
        expect(new Date(exact!).toISOString()).toBe(entry.instant);
      }
    }
  } finally {
    await browser.close();
    await cleanupTestUsers([learner]);
  }
}, 60_000);

async function activeHistory(page: Page) {
  await page.goto("/history");
  await page.getByRole("heading", { name: "History", exact: true }).waitFor();
  return page
    .getByRole("link", {
      name: /Resume scenario|Resume playlist|Resume session/,
    })
    .evaluateAll((links) =>
      [...new Set(links.map((link) => link.getAttribute("href")))].sort(),
    );
}

it("advances in place from a Library playlist and resumes the same saved run after Back", async () => {
  const origin = appOrigin();
  const creator = await createVerifiedCreator();
  const learner = await createVerifiedTestUser();
  const browser = await launchChrome();
  try {
    await saveProfile(creator);
    const items = [];
    for (const n of [49, 50]) {
      items.push(
        await publishScenarioFixture(creator, {
          ...validContent(),
          title: `Slot decision ${n}`,
        }),
      );
    }
    const playlist = await publishPlaylist(
      creator,
      items.map(selected),
      "Last-slot playlist",
    );
    const context = await signedInContext(browser, learner, origin);
    await restrictToApp(context, origin);
    const page = await context.newPage();
    await page.addInitScript({ path: "scripts/ticket-review/youtube.js" });
    await page.goto("/library/playlists");
    const opener = page.getByRole("link", {
      name: "Last-slot playlist",
      exact: true,
    });
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await opener.click();
    await button("Start playlist").click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await page.getByRole("heading", { name: "Slot decision 49" }).waitFor();
    const choice = page.getByRole("radio").first();
    await choice.click();
    await button("Lock in your call").click();
    await button("Skip to results").click();
    await button("Continue").click();
    await button("Next scenario").click();
    // A refresh used to replace Setup with the preview after a brief flash.
    await choice.waitFor({ timeout: 15000 });
    await page.getByRole("heading", { name: "Slot decision 50" }).waitFor();
    expect(await page.getByRole("dialog").count()).toBe(0);
    const history = await context.newPage();
    const runs = await activeHistory(history);
    expect(runs).toHaveLength(1);

    await page.goBack();
    await page.waitForURL("**/library/playlists");
    await opener.waitFor();
    expect(
      await opener.evaluate((link) => link === document.activeElement),
    ).toBe(true);
    await opener.click();
    const preview = page.getByRole("dialog", { name: "Playlist preview" });
    await preview.getByText("1 of 2 scenarios completed").waitFor();
    const resume = preview.getByRole("link", { name: "Resume playlist" });
    expect(await resume.getAttribute("href")).toBe(runs[0]);
    expect(new URL(page.url()).pathname).toBe(
      `/library/playlists/${playlist.id}`,
    );
    await resume.click();
    await page.waitForURL(`**${runs[0]}`);
    await page.getByRole("heading", { name: "Slot decision 50" }).waitFor();
    expect(await activeHistory(history)).toEqual(runs);
  } finally {
    await browser.close();
    await cleanupTestUsers([learner]);
  }
}, 60_000);

it("continues the most recently played Active Session at its saved position", async () => {
  const origin = appOrigin();
  const learner = await createVerifiedTestUser();
  const browser = await launchChrome();
  try {
    const older = await startSingle(learner, "bind-clove-utility-window");
    fixtureSql(`update public.training_sessions set created_at = '2026-01-02'
      where id = ${sqlLiteral(older.id)}`);
    const item = older.items[0];
    await rpc(learner.client, "submit_session_answer", {
      p_session_id: older.id,
      p_item_id: item.id,
      p_option_id: item.challenge.options[0].id,
      p_expected_revision: older.revision,
      p_request_id: randomUUID(),
    });
    const visit = {
      p_session_id: older.id,
      p_expected_revision: older.revision,
      p_request_id: randomUUID(),
    };
    const resumed = await rpc(learner.client, "record_session_resume", visit);
    expect(resumed).toMatchObject({
      session: { id: older.id, phase: "review", revision: older.revision + 1 },
      replayed: false,
    });
    const newer = await startSingle(learner, "bind-clove-smoke-contest");
    // A delayed retry of the first visit must leave the newer session first.
    expect(
      await rpc(learner.client, "record_session_resume", visit),
    ).toMatchObject({
      session: { id: older.id, phase: "review" },
      replayed: true,
    });
    const context = await signedInContext(browser, learner, origin);
    await restrictToApp(context, origin);
    const page = await context.newPage();
    const resume = page
      .getByRole("region", { name: "Saved session" })
      .getByRole("link", { name: /Resume session/ });
    const olderRow = page.getByRole("article").filter({ hasText: older.title });
    await page.goto("/");
    expect(await resume.getAttribute("href")).toBe(`/play/${newer.id}`);
    await page
      .getByRole("contentinfo")
      .getByRole("link", { name: "Help" })
      .click();
    await page
      .getByRole("button", { name: "Getting started", expanded: true })
      .waitFor();
    await page
      .getByRole("link", { name: "Link to Sessions and History" })
      .click();
    await page.waitForURL("**/help#sessions-and-history");
    await page.reload();
    await page
      .getByRole("button", { name: "Sessions and History", expanded: true })
      .waitFor();
    await page.getByRole("link", { name: "Open History" }).click();
    await page
      .getByRole("tab", { name: "In progress", selected: true })
      .waitFor();
    const hero = page.getByRole("heading", { name: "History", exact: true });
    await hero.hover({ trial: true });
    const initialPosition = await hero.boundingBox();
    await page.getByRole("tab", { name: "Completed" }).click();
    expect(await hero.boundingBox()).toEqual(initialPosition);
    await olderRow.getByRole("button", { name: /Replay scenario/ }).waitFor();
    // An answered Scenario is completed in History while Play still permits finishing final review.
    const [visitSaved] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname === `/play/${older.id}`,
      ),
      olderRow.getByRole("link", { name: /Review saved decision/ }).click(),
    ]);
    expect(visitSaved.ok()).toBe(true);
    await page.getByRole("region", { name: "Results", exact: true }).waitFor();
    await page.getByRole("region", { name: "Answer feedback" }).waitFor();
    await page.getByRole("link", { name: "Home", exact: true }).click();
    expect(await resume.getAttribute("href")).toBe(`/play/${older.id}`);
    await page.goto("/library");
    expect(await resume.getAttribute("href")).toBe(`/play/${older.id}`);
    expect(await page.getByRole("link", { name: /^Resume/ }).count()).toBe(1);
    expect(await page.getByRole("button", { name: /Replay/ }).count()).toBe(0);
    await resume.click();
    await page.waitForURL(`**/play/${older.id}`);
    const finish = page.getByRole("button", { name: /Finish session/ });
    await finish.click();
    await page.getByText("SESSION COMPLETE", { exact: true }).waitFor();
    await page.goto("/");
    expect(await resume.getAttribute("href")).toBe(`/play/${newer.id}`);
  } finally {
    await browser.close();
    await cleanupTestUsers([learner]);
  }
}, 60_000);

it("starts the demo, a Playlist and a fresh Replay in the last slot and keeps every saved run at capacity", async () => {
  const origin = appOrigin();
  const creator = await createVerifiedCreator();
  const learner = await createVerifiedTestUser();
  const browser = await launchChrome();
  try {
    await saveProfile(creator);
    const scenarios = [];
    for (let index = 0; index < 51; index++) {
      scenarios.push(
        await publishScenarioFixture(creator, {
          ...validContent(),
          title: `Slot decision ${index}`,
        }),
      );
    }
    const playlist = await publishPlaylist(
      creator,
      scenarios.slice(49).map(selected),
      "Last-slot playlist",
    );
    const completedRun = await finishSession(
      learner,
      (await startPlaylist(learner, playlist)).session,
    );
    // Both Playlist decisions now offer Review and Replay in preview.
    const untouched = await publishScenarioFixture(creator, {
      ...validContent(),
      title: "New decision at capacity",
    });
    for (const scenario of scenarios.slice(0, 49))
      await startSingle(learner, scenario.id);

    const context = await signedInContext(browser, learner, origin);
    await context.route("**/*", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const ticketPage =
        /^\/(demo|history|library(?:\/(?:playlists\/)?[\w-]+)?|play(?:\/[\w-]+)?)$/.test(
          url.pathname,
        );
      return url.origin === origin &&
        (!request.isNavigationRequest() || ticketPage)
        ? route.continue()
        : route.abort();
    });
    const page = await context.newPage();
    const history = await context.newPage();
    const original = await activeHistory(history);
    expect(original).toHaveLength(49);

    await history.emulateMedia({ reducedMotion: "reduce" });
    // Row controls appear once the app has hydrated and measured the track.
    await history.getByRole("button", { name: "Next scenario" }).waitFor();
    const search = history.getByRole("searchbox", { name: "Search History" });
    await search.fill("decision 0");
    await history.getByText("1 scenario", { exact: true }).waitFor();
    const oldest = history.getByRole("link", {
      name: /Resume scenario.*Slot decision 0$/,
    });
    const savedPath = await oldest.getAttribute("href");
    expect(original).toContain(savedPath);
    await search.fill("clove");
    await history.getByText("49 scenarios", { exact: true }).waitFor();
    const expand = history.getByRole("button", { name: "View all scenarios" });
    await history.getByRole("button", { name: "Next scenario" }).click();
    await history
      .getByRole("button", { name: "Previous scenario", disabled: false })
      .waitFor();
    await expand.focus();
    const first = history
      .getByRole("link", { name: /Resume scenario/ })
      .first();
    const previousPlace = await first.boundingBox();
    await history.keyboard.press("Enter");
    const back = history.getByRole("button", { name: /Back to History/ });
    await back.waitFor();
    expect(
      await back.evaluate((button) => button === document.activeElement),
    ).toBe(true);
    expect(await oldest.getAttribute("href")).toBe(savedPath);
    await history.keyboard.press("Enter");
    await expand.waitFor();
    expect(
      await expand.evaluate((button) => button === document.activeElement),
    ).toBe(true);
    expect(await search.inputValue()).toBe("clove");
    expect(await first.boundingBox()).toEqual(previousPlace);

    await history.getByRole("tab", { name: "Completed" }).click();
    await history.getByText("2 scenarios", { exact: true }).waitFor();
    await history.getByText("1 playlist", { exact: true }).waitFor();
    await search.fill("decision 0");
    await history.getByText("No matches in Completed.").waitFor();
    await history.getByRole("button", { name: "Clear search" }).click();
    await history.getByText("2 scenarios", { exact: true }).waitFor();

    const starts = [
      ["/demo", "Start or resume demo"],
      [`/library/playlists/${playlist.id}`, "Replay playlist"],
      ["/history", "Replay playlist · Last-slot playlist"],
    ] as const;
    for (const [url, label] of starts) {
      await page.goto(url);
      if (url === "/history") {
        await page.getByRole("tab", { name: "Completed" }).click();
        const decisions = page.getByRole("link", {
          name: /Review saved decision/,
        });
        expect(await decisions.first().getAttribute("aria-label")).toContain(
          "Slot decision 50",
        );
        await Promise.all([
          page.waitForResponse(
            (response) =>
              response.request().method() === "POST" &&
              new URL(response.url()).pathname === `/play/${completedRun.id}`,
          ),
          decisions.last().click(),
        ]);
        await page.getByRole("heading", { name: "Slot decision 49" }).waitFor();
        await page.goto("/history");
        await page.getByRole("tab", { name: "Completed" }).click();
        expect(await decisions.first().getAttribute("aria-label")).toContain(
          "Slot decision 49",
        );
        await page
          .getByRole("link", { name: "Review playlist · Last-slot playlist" })
          .waitFor();
      }
      await page.getByRole("button", { name: label, exact: true }).click();
      let path: string;
      if (url.startsWith("/library/")) {
        await page.getByRole("dialog").waitFor({ state: "detached" });
        await page.getByRole("heading", { name: "Slot decision 49" }).waitFor();
        expect(await page.getByRole("dialog").count()).toBe(0);
        expect(await page.getByRole("main").count()).toBe(1);
        path = (await activeHistory(history)).find(
          (href) => !original.includes(href),
        )!;
        expect(path).toMatch(/^\/play\//);
      } else {
        await page.waitForURL("**/play/*");
        path = new URL(page.url()).pathname;
      }
      expect(original).not.toContain(path);
      const atCapacity = [...original, path].sort();
      expect(await activeHistory(history)).toEqual(atCapacity);
      if (url === "/history") {
        expect(
          await history
            .getByRole("heading", { name: "Last-slot playlist", exact: true })
            .count(),
        ).toBe(1);
        await page.getByRole("heading", { name: "Slot decision 49" }).waitFor();
      }

      if (url === "/demo") {
        // At capacity the learner can cancel before replacing a saved run.
        const candidate = await publishPlaylist(
          creator,
          [selected(untouched)],
          "One more playlist",
        );
        async function practice() {
          const [sessions, choices] = await Promise.all([
            learner.client.from("training_sessions").select("*").order("id"),
            learner.client.from("attempts").select("*").order("id"),
          ]);
          expect(sessions.error).toBeNull();
          expect(choices.error).toBeNull();
          return { sessions: sessions.data, choices: choices.data };
        }
        const before = await practice();
        expect(before.sessions).toHaveLength(51); // 50 active plus one finished
        expect(before.choices).toHaveLength(2);
        await page.goto(`/library/playlists/${candidate.id}`);
        const start = page.getByRole("button", { name: "Start playlist" });
        await start.waitFor();
        expect(await practice()).toEqual(before);
        await start.click();
        const warning = page.getByRole("dialog", {
          name: "Replace your oldest run?",
        });
        await warning.waitFor();
        await page.keyboard.press("Escape");
        await warning.waitFor({ state: "detached" });
        await start.waitFor();
        expect(await practice()).toEqual(before);
      }

      await page.goto(`/library/${untouched.id}`);
      await page.getByRole("button", { name: "Start Scenario" }).click();
      await page
        .getByRole("dialog", { name: "Replace your oldest run?" })
        .filter({ hasText: "Slot decision 0" })
        .waitFor();
      expect(await activeHistory(history)).toEqual(atCapacity);
      await rpc(learner.client, "end_training_session", {
        p_session_id: path.split("/").at(-1),
        p_expected_revision: 0,
        p_request_id: randomUUID(),
      });
    }
  } finally {
    await browser.close();
    await cleanupTestUsers([learner]);
  }
}, 120_000);
