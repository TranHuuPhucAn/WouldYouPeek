import { describe, expect, it } from "vitest";
import { api, appOrigin, loginBrowser } from "./helpers/browser";
import { launchChrome, restrictToApp } from "./helpers/chrome";
import {
  createVerifiedCreator,
  startSingle,
} from "../integration/helpers/creator-scenarios";
import {
  cleanupTestUsers,
  createVerifiedTestUser,
} from "../integration/helpers/test-users";
import { fixtureSql, sqlLiteral } from "../integration/helpers/database";
import { moderationSql } from "../integration/helpers/moderation";
import { parseHtml } from "./helpers/html.mjs";

describe("public launch HTTP surface", () => {
  it("serves Inter locally and keeps navigation reachable with enlarged text on Home, Privacy and Help", async () => {
    const origin = appOrigin();
    const browser = await launchChrome();
    try {
      const page = await browser.newPage({
        baseURL: origin,
        reducedMotion: "reduce",
      });
      await restrictToApp(page.context(), origin);
      for (const path of ["/", "/privacy", "/help"]) {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(path);
        const heading = page.getByRole("heading", { level: 1 });
        const typography = await heading.evaluate(async (node) => {
          await document.fonts.ready;
          const style = getComputedStyle(node);
          return {
            family: style.fontFamily,
            weight: style.fontWeight,
            loaded: [...document.fonts].some(
              (font) =>
                font.family.includes("Inter Variable") &&
                font.status === "loaded",
            ),
          };
        });
        expect(typography.family).toContain("Inter Variable");
        expect(typography.weight).toBe("550");
        expect(typography.loaded).toBe(true);
        await page.evaluate(() => {
          document.documentElement.style.fontSize = "200%";
        });
        for (const width of [1440, 768, 390, 320]) {
          await page.setViewportSize({ width, height: 900 });
          const menu = page.getByRole("button", { name: "Menu" });
          if (await menu.isVisible()) await menu.click();
          await page
            .getByRole("link", { name: "Library", exact: true })
            .waitFor();
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
          ).toBe(width);
          await page.keyboard.press("Escape");
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "";
      });
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.getByRole("link", { name: "Browse the Library" }).click();
      await page.waitForURL("**/library");
      await page.goBack();
      const returning = page.getByRole("heading", {
        name: "Help",
        exact: true,
      });
      expect(
        await returning.evaluate((heading) => {
          for (
            let element: Element | null = heading;
            element;
            element = element.parentElement
          ) {
            if (
              element
                .getAnimations()
                .some((animation) => animation.playState === "running")
            )
              return false;
          }
          return true;
        }),
      ).toBe(true);
    } finally {
      await browser.close();
    }
  }, 60_000);

  it("reaches Privacy from both footers and keeps a linked section readable on reload", async () => {
    const origin = appOrigin();
    const browser = await launchChrome();
    try {
      const page = await browser.newPage({
        baseURL: origin,
        viewport: { width: 320, height: 900 },
        reducedMotion: "reduce",
      });
      await restrictToApp(page.context(), origin);
      for (const path of ["/", "/help"]) {
        await page.goto(path);
        await page
          .getByRole("contentinfo")
          .getByRole("link", { name: "Privacy" })
          .click();
        await page
          .getByRole("heading", { level: 1, name: "Privacy" })
          .waitFor();
      }
      const name = "Connected services";
      const link = page.getByRole("link", { name });
      await link.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL("**/privacy#services");
      const heading = page.getByRole("heading", { name });
      expect(
        await heading.evaluate((node) => document.activeElement === node),
      ).toBe(true);
      async function checkSection() {
        await heading.waitFor();
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const header = await page.getByRole("banner").boundingBox();
        const target = await heading.boundingBox();
        expect(target!.y).toBeGreaterThanOrEqual(header!.y + header!.height);
        expect(target!.y + target!.height).toBeLessThan(900);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(320);
        expect(
          await page.getByText(/existing uploaded recordings/i).isVisible(),
        ).toBe(true);
        expect(
          await page.getByText(/original content snapshots/i).isVisible(),
        ).toBe(true);
      }
      await checkSection();
      await page.reload();
      await checkSection();
    } finally {
      await browser.close();
    }
  }, 60_000);

  it("keeps Videos discoverable while pausing upload controls on an upload-capable site", async () => {
    const origin = appOrigin();
    const creator = await createVerifiedCreator();
    const browser = await launchChrome();
    try {
      const { jar } = await loginBrowser(creator);
      const page = await browser.newPage({ baseURL: origin });
      await restrictToApp(page.context(), origin);
      await page
        .context()
        .addCookies(
          [...jar].map(([name, value]) => ({ name, value, url: origin })),
        );
      const main = page.getByRole("main");
      const videos = main.getByRole("link", { name: "Videos", exact: true });
      async function expectNoUploadControls() {
        const name =
          /upload|manage videos|remove unused|delete|choose.*recording|video source|refresh recordings|load more recordings/i;
        for (const role of ["link", "button", "combobox", "listbox"] as const)
          expect(await main.getByRole(role, { name }).count()).toBe(0);
        expect(await main.locator('input[type="file"]').count()).toBe(0);
      }
      for (const path of ["/creator", "/creator/playlists"]) {
        await page.goto(path);
        await videos.click();
        await page.waitForURL("**/creator/videos");
        await main.getByRole("heading", { name: "Coming soon" }).waitFor();
        expect(await videos.getAttribute("aria-current")).toBe("page");
        expect(await main.innerText()).toContain("YouTube");
        await expectNoUploadControls();
      }
      await main.getByRole("link", { name: "Scenarios", exact: true }).click();
      await main.getByRole("button", { name: /New scenario/ }).click();
      await main.getByLabel("YouTube URL").waitFor();
      await expectNoUploadControls();
      expect(await videos.count()).toBe(0);
    } finally {
      await browser.close();
      await cleanupTestUsers([creator]);
    }
  }, 60_000);

  it("recovers an unfinished source after reload and confirms local discard on a phone", async () => {
    const origin = appOrigin();
    const creator = await createVerifiedCreator();
    const browser = await launchChrome();
    try {
      const { jar } = await loginBrowser(creator);
      const page = await browser.newPage({
        baseURL: origin,
        viewport: { width: 320, height: 740 },
        reducedMotion: "reduce",
      });
      await restrictToApp(page.context(), origin);
      await page
        .context()
        .addCookies(
          [...jar].map(([name, value]) => ({ name, value, url: origin })),
        );
      await page.goto("/creator");
      const main = page.getByRole("main");
      const open = main.getByRole("button", { name: /New scenario/ });
      await open.click();
      await main.getByText("Step 1 of 5").waitFor();
      const input = main.getByLabel("YouTube URL");
      await input.fill("https://youtu.be/unfinished");
      await main.getByText("Saved in this browser").waitFor();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(320);
      await page.reload();
      const discard = main.getByRole("button", { name: "Discard local work" });
      await discard.click();
      await page.keyboard.press("Escape");
      const resume = main.getByRole("button", { name: "Continue editing" });
      await resume.click();
      expect(await input.inputValue()).toBe("https://youtu.be/unfinished");
      await main
        .getByRole("button", { name: /Back to Creator Studio/ })
        .click();
      await discard.click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Discard local work" })
        .click();
      await open.waitFor();
      await page.reload();
      await main
        .getByRole("heading", { name: /Your first scenario/ })
        .waitFor();
      expect(await resume.count()).toBe(0);
    } finally {
      await browser.close();
      await cleanupTestUsers([creator]);
    }
  }, 60_000);

  it("recovers confirmed frames and previews writing without changing publication, History or gameplay", async () => {
    const origin = appOrigin();
    const creator = await createVerifiedCreator();
    const learner = await createVerifiedTestUser();
    const browser = await launchChrome();
    try {
      const id = sqlLiteral(creator.id);
      const saved = () =>
        fixtureSql(`select
        (select count(*) from public.scenarios where creator_id=${id} and is_published),
        (select count(*) from public.scenario_versions v join public.scenarios s
          on s.id=v.scenario_id where s.creator_id=${id}),
        (select count(*) from public.training_sessions where user_id=${id}),
        (select count(*) from public.attempts where user_id=${id});`);
      const original = saved();
      expect(original).toBe("0|0|0|0");

      // Compare a learner's real Decision Point in fresh tabs before and after
      // the author tries a different choice. Neither tab locks an answer.
      const run = await startSingle(learner, "bind-clove-smoke-contest");
      const gameplay = await browser.newContext({
        baseURL: origin,
        viewport: { width: 1440, height: 900 },
        reducedMotion: "reduce",
      });
      await restrictToApp(gameplay, origin);
      await gameplay.addInitScript({
        path: "scripts/ticket-review/youtube.js",
      });
      const login = await loginBrowser(learner);
      await gameplay.addCookies(
        [...login.jar].map(([name, value]) => ({ name, value, url: origin })),
      );
      async function decision() {
        const tab = await gameplay.newPage();
        await tab.goto(`/play/${run.id}`);
        await tab.getByRole("button", { name: "Play setup" }).click();
        const paused = tab.getByRole("region", { name: "Decision paused" });
        await paused.waitFor();
        const question = tab.getByRole("heading", {
          name: run.items[0].challenge.question,
        });
        await question.waitFor();
        const lock = tab.getByRole("button", { name: "Lock in your call" });
        expect(await lock.isDisabled()).toBe(true);
        const choices = tab.getByRole("group", { name: "Choose your action" });
        expect(await choices.getByRole("radio").count()).toBe(
          run.items[0].challenge.options.length,
        );
        await tab.evaluate(() => document.fonts.ready.then(() => undefined));
        const presentation = {
          options: await choices.innerText(),
          layout: await Promise.all(
            [paused, question, choices, lock].map((element) =>
              element.evaluate((node) => {
                const style = getComputedStyle(node);
                return [
                  node.clientWidth,
                  node.clientHeight,
                  style.fontSize,
                  style.color,
                ];
              }),
            ),
          ),
        };
        await tab.close();
        return presentation;
      }
      const before = await decision();
      const { jar } = await loginBrowser(creator);
      const page = await browser.newPage({
        baseURL: origin,
        viewport: { width: 1440, height: 900 },
        reducedMotion: "reduce",
      });
      await restrictToApp(page.context(), origin);
      await page
        .context()
        .addCookies(
          [...jar].map(([name, value]) => ({ name, value, url: origin })),
        );
      await page.addInitScript({ path: "scripts/ticket-review/youtube.js" });
      await page.route("**/api/creator/youtube?*", (route) =>
        route.fulfill({ json: {} }),
      );
      await page.goto("/creator");
      const main = page.getByRole("main");
      const click = (name: string | RegExp) =>
        main.getByRole("button", { name }).click();
      await click(/New scenario/);
      const link = main.getByLabel("YouTube URL");
      await link.fill("https://youtu.be/abcdefghijk");
      await click("Use this video");
      const title = main.getByLabel("Video title");
      const frame = main.getByTitle("YouTube source recording");
      await title.fill("Archive match");
      const video = (await frame.boundingBox())!;
      const field = (await title.boundingBox())!;
      expect(video.x + video.width).toBeLessThanOrEqual(field.x);
      await main.getByLabel("Your team").fill("8");
      await main.getByLabel("Opponents").fill("3");
      await main.getByText("Round 12").waitFor();
      await page.setViewportSize({ width: 320, height: 740 });
      const phoneVideo = (await frame.boundingBox())!;
      expect(phoneVideo.y + phoneVideo.height).toBeLessThanOrEqual(
        (await title.boundingBox())!.y,
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(320);
      await click(/Next.*Mark and review/);
      await main.getByLabel("Seek recording").press("ArrowRight");
      await main.getByLabel("Seek recording").press("Home");
      await click("Forward 0.1s");
      await click("Set Setup start");
      await click("Confirm mark");
      await click("Forward 1s");
      await click("Forward 1s");
      await click("Set Decision Point");
      await click("Confirm mark");
      await click("Forward 1s");
      await click("Set Continuation end");
      await click("Confirm mark");
      await main.getByText("Setup · 0:00.1 – 0:02.1").waitFor();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(320);
      await click(/Next.*Basic information/);
      await click(/^Source/);
      await main.getByText("Saved in this browser").waitFor();
      await page.reload();
      await click("Continue editing");
      await main.getByText("Round 12").waitFor();
      expect(await title.inputValue()).toBe("Archive match");
      await link.fill("https://youtu.be/Z-y_9qK17Ws");
      await click("Use this video");
      await page.getByRole("dialog").waitFor();
      await page.keyboard.press("Escape");
      expect(await link.inputValue()).toBe("https://youtu.be/abcdefghijk");
      await click(/^Timing/);
      await main.getByText("Continuation · 0:02.1 – 0:03.1").waitFor();
      await click("Play full Setup");
      await main.getByText("Setup complete.").waitFor();
      await click("Play full Continuation");
      await main.getByText("Continuation complete.").waitFor();
      await click("Return to marking");
      await main.getByText("Decision Point · 0:02.1").waitFor();

      await page.setViewportSize({ width: 1440, height: 900 });
      await click(/Next.*Basic information/);
      const card = main.getByRole("article", { name: "Scenario Card preview" });
      const scenarioTitle = main.getByLabel("Scenario title");
      await scenarioTitle.fill("A private rehearsal");
      await card
        .getByRole("heading", { name: "A private rehearsal" })
        .waitFor();
      expect((await scenarioTitle.boundingBox())!.x).toBeLessThan(
        (await card.boundingBox())!.x,
      );
      await main.getByLabel("Training topic").fill("Crossfire");
      await main.getByLabel("Analysis authorship").selectOption("ai-assisted");
      await card.getByText("Creator-reviewed · AI-assisted analysis").waitFor();
      const context = "One player remains near the entrance. ".repeat(8).trim();
      await main.getByLabel("Player-visible context").fill(context);
      await main.getByText(`${context.length}/4000 characters`).waitFor();
      await main.getByText(/Only the first three lines/).waitFor();
      const lines = await card
        .getByText(context)
        .evaluate(
          (text) =>
            text.clientHeight / parseFloat(getComputedStyle(text).lineHeight),
        );
      expect(lines).toBeCloseTo(3, 1);
      await page.setViewportSize({ width: 320, height: 740 });
      await click(/^Preview$/);
      await card.waitFor();
      await click(/^Edit$/);
      expect(await main.getByLabel("Player-visible context").inputValue()).toBe(
        context,
      );

      await click(/Next.*Setup and Decision Point/);
      await main.getByLabel("Known facts").fill("No utility left");
      await main.getByLabel("Decision question").fill("What now?");
      await main.getByLabel("Choice 1 label").fill("Wait");
      await main.getByLabel("Choice 2 label").fill("Move");
      await click("Move choice 2 up");
      await click(/^Preview$/);
      await main.getByText("No utility left").waitFor();
      await main.getByRole("region", { name: "Decision paused" }).waitFor();
      const tried = main.getByRole("radio", { name: "Wait" });
      await tried.check();
      await click(/Replay setup/);
      await tried.waitFor();
      expect(await tried.isChecked()).toBe(true);
      await click(/^Edit$/);
      expect(await main.getByLabel("Choice 1 label").inputValue()).toBe("Move");
      await click(/Next.*Continuation and Result/);
      await main.getByLabel("Choice 2 assessment").selectOption("risky");
      await main.getByLabel("Learning takeaway").fill("Stay in cover");
      await click(/^Preview$/);
      await main
        .getByRole("region", { name: "Results", exact: true })
        .getByRole("listitem")
        .filter({ hasText: "Wait" })
        .getByText("You")
        .waitFor();
      await click(/^Continue/);
      await main
        .getByRole("region", { name: "Answer feedback" })
        .getByText("Stay in cover")
        .waitFor();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(320);
      await click(/^Edit$/);
      expect(await main.getByLabel("Learning takeaway").inputValue()).toBe(
        "Stay in cover",
      );
      await click(/Back to Creator Studio/);
      await main
        .getByRole("heading", { name: /No private drafts yet/ })
        .waitFor();
      await page.goto("/history");
      await page.getByRole("heading", { name: /Your first session/ }).waitFor();
      expect(saved()).toBe(original);
      expect(await decision()).toEqual(before);
    } finally {
      await browser.close();
      await cleanupTestUsers([creator, learner]);
    }
  }, 60_000);

  it("enforces YouTube-only UI and API admission before transport, then restores local uploads", async () => {
    const creator = await createVerifiedCreator();
    const browser = await loginBrowser(creator);
    const cookies = [...browser.jar]
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
    moderationSql(
      "update private.deployment_settings set source_mode='youtube-only' where singleton;",
    );
    try {
      const [list, create, page] = await Promise.all([
        api(browser, "/api/creator/videos"),
        api(browser, "/api/creator/videos", {}),
        fetch(`${appOrigin()}/creator/videos`, {
          headers: { Cookie: cookies },
        }),
      ]);
      for (const result of [list, create]) {
        expect(result.response.status).toBe(403);
        expect(result.data).toMatchObject({
          error: { code: "UPLOADS_DISABLED" },
        });
      }
      expect(page.status).toBe(200);
      const document = parseHtml(await page.text());
      expect(document.querySelector("main h2")?.textContent).toBe(
        "Coming soon",
      );
      expect(document.querySelector('input[type="file"]')).toBeNull();
      expect(
        document.querySelector('a[href="/creator/videos"][aria-current="page"]')
          ?.textContent,
      ).toBe("Videos");
    } finally {
      moderationSql(
        "update private.deployment_settings set source_mode='youtube-and-upload' where singleton;",
      );
      await cleanupTestUsers([creator]);
    }
  });
  it("exposes only bounded readiness and safe baseline headers", async () => {
    const response = await fetch(`${appOrigin()}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
  });
  it.each(["/help", "/privacy", "/library"])(
    "serves the public page %s to guests",
    async (path) => {
      const response = await fetch(`${appOrigin()}${path}`);
      expect(response.status).toBe(200);
      const html = await response.text();
      expect(html.includes("Would You Peek")).toBe(true);
    },
  );
  it.each([
    "/sign-in",
    "/forgot-password",
    "/auth/confirm-email?type=signup&token_hash=invalid",
  ])("protects private auth page %s from caching/indexing", async (path) => {
    const response = await fetch(`${appOrigin()}${path}`);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("x-robots-tag")).toContain("noindex");
    if (path.startsWith("/auth/"))
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });
});
