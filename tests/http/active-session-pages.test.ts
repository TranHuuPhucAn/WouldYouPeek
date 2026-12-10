import { randomUUID } from "node:crypto";
import { chromium, type Page } from "playwright-core";
import { expect, it } from "vitest";
import { appOrigin, loginBrowser } from "./helpers/browser";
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
  cleanupTestUsers,
  createVerifiedTestUser,
} from "../integration/helpers/test-users";

async function activeHistory(page: Page) {
  await page.goto("/history");
  await page
    .getByRole("heading", { name: "Return to your decisions." })
    .waitFor();
  const more = page.getByRole("button", { name: "Load more sessions" });
  while (await more.count()) {
    const count = await page.locator(".history-row").count();
    await more.click();
    await page.waitForFunction(
      (previous) => document.querySelectorAll(".history-row").length > previous,
      count,
    );
  }
  return page
    .getByRole("link", { name: /Resume session/ })
    .evaluateAll((links) =>
      links.map((link) => link.getAttribute("href")).sort(),
    );
}

it("starts the demo, a Playlist and a fresh Replay in the last slot and keeps every saved run at capacity", async () => {
  const origin = appOrigin();
  const creator = await createVerifiedCreator();
  const learner = await createVerifiedTestUser();
  const browser = await chromium.launch({
    channel: "chrome",
    executablePath: process.env.WYP_CHROME_PATH,
  });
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
    await finishSession(
      learner,
      (await startPlaylist(learner, playlist)).session,
    );
    for (const scenario of scenarios.slice(0, 49))
      await startSingle(learner, scenario.id);

    const context = await browser.newContext({ baseURL: origin });
    const { jar } = await loginBrowser(learner);
    await context.addCookies(
      [...jar].map(([name, value]) => ({ name, value, url: origin })),
    );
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

    const starts = [
      ["/demo", "Start or resume demo"],
      [`/library/playlists/${playlist.id}`, "Start playlist →"],
      ["/library", "Replay Last-slot playlist"],
    ] as const;
    for (const [url, label] of starts) {
      await page.goto(url);
      await page.getByRole("button", { name: label, exact: true }).click();
      await page.waitForURL("**/play/*");
      const path = new URL(page.url()).pathname;
      expect(original).not.toContain(path);
      const atCapacity = [...original, path].sort();
      expect(await activeHistory(history)).toEqual(atCapacity);

      await page.goto(`/library/${scenarios[50].id}`);
      await page.getByRole("button", { name: "Start Scenario" }).click();
      await page
        .getByRole("alert")
        .filter({ hasText: "50 unfinished sessions" })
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
