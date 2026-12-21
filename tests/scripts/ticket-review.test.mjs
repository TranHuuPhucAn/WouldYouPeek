import assert from "node:assert/strict";
import test from "node:test";
import {
  parseTicketPages,
  allowsRequest,
  allowsActionRedirect,
} from "../../scripts/ticket-review/scope.mjs";

const pages = ["/library", "/library/[scenarioId]"];
const creatorReview = "/creator/scenarios/[id]/review";

async function playbackReview(t) {
  const { JSDOM } = await import("jsdom");
  const { readFileSync } = await import("node:fs");
  const { page, action } = await startReview(t);
  const { window } = new JSDOM("", { runScripts: "outside-only" });
  t.after(() => window.close());
  window.eval(readFileSync("scripts/ticket-review/youtube.js", "utf8"));
  page.evaluate = (fn, arg) => window.eval("(" + fn + ")")(arg);
  const events = [];
  function player(check = false) {
    const mount = window.document.createElement("div");
    window.document.body.append(mount);
    return new window.YT.Player(mount, {
      playerVars: check ? {} : { controls: 0 },
      events: {
        onReady() {},
        onStateChange: e => events.push(e.data),
        onAutoplayBlocked: () => events.push("blocked"),
        onError: e => events.push(e.data),
      },
    });
  }
  return { player, events, run: op => action("playback", op) };
}

test("delayed seek settles only on release and stays in the selected document", async t => {
  const { run, player } = await playbackReview(t);
  const peer = await playbackReview(t);
  const editor = player();
  editor.seekTo(3);
  await run("delay-seek");
  const other = peer.player();
  other.seekTo(5);
  assert.equal(other.getCurrentTime(), 5);
  editor.seekTo(13.25);
  assert.equal(editor.getPlayerState(), 3);
  assert.equal(editor.getCurrentTime(), 3);
  assert.match(await run("status"), /pending.*13.25/);
  assert.match(await run("release"), /completed/);
  assert.equal(editor.getCurrentTime(), 13.25);
  assert.equal(editor.getPlayerState(), 2);
  editor.seekTo(16);
  assert.equal(editor.getCurrentTime(), 16);
  for (const cancel of [
    () => run("reset"),
    () => editor.cueVideoById({ startSeconds: 0, endSeconds: 20 }),
    () => editor.destroy(),
  ]) {
    await run("delay-seek");
    editor.seekTo(17);
    await cancel();
    assert.match(await run("release"), /matched and cancelled/);
    assert.notEqual(editor.getCurrentTime(), 17);
  }
});
test("sample gateway requires both routes for every Next proxy rewrite", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync("src/proxy.ts", "utf8");
  const rewrite = source.match(/\/(\^.+)\/\.test\(\s*path,?\s*\)/)?.[1];
  assert.ok(rewrite, "Review the gateway policy when changing the sample proxy");
  const { sampleRewrite } = await import("../../scripts/ticket-review/scope.mjs");
  assert.equal(sampleRewrite.source, rewrite);
});


test("simulated source failure skips manual playback and permits a retry", async t => {
  const { run, player, events } = await playbackReview(t);
  await run("fail-check");
  player().playVideo();
  player(true).playVideo();
  player(true).playVideo();
  assert.deepEqual(events, [1, 101, 1]);
  assert.match(await run("status"), /fail-check matched and completed/);
});

test("scoped simulated autoplay rejection keeps the setup available for manual play", async t => {
  const { run, player, events } = await playbackReview(t);
  await assert.rejects(run("arbitrary"), /playback/);
  assert.match(await run("reject-autoplay"), /armed/);
  const setup = player();
  setup.loadVideoById({ startSeconds: 12, endSeconds: 30 });
  assert.equal(setup.getCurrentTime(), 12);
  assert.deepEqual(events, ["blocked"]);
  setup.playVideo();
  assert.equal(setup.getPlayerState(), 1);
  assert.match(await run("status"), /completed/);
});

for (const [fixture, type, next, start] of [
  ["auth-verification", "signup", "/library/bind-clove-smoke-contest", "/library/[scenarioId]"],
  ["auth-recovery", "recovery", "/reset-password", "/sign-in"],
]) test(fixture + " distinguishes prepared examples from newer deliveries", async t => {
  const original = policy.appOrigin + "/auth/confirm?type=" + type + "&next=" + next + "&token_hash=private-original-token";
  const replacement = original.replace("original", "replacement");
  const actor = { email: "hidden@example.test", password: "hidden-password", example: original };
  const { action, page } = await startReview(t, op => op === "mail" ? replacement :
    JSON.stringify({ actors: { expired: actor, consumed: actor } }),
    start + ", /auth/confirm, /auth/confirm-email, /reset-password");
  const guide = await action("fixture", "apply", fixture);
  assert.doesNotMatch(guide, /hidden|private-original/);
  const { expired, consumed } = JSON.parse(guide).accounts;
  const visits = [];
  page.goto = async url => { visits.push(url); };
  for (const handle of [expired, consumed]) {
    const result = await action("mail-open", handle, "example");
    assert.match(result, /delivery 1/);
    assert.doesNotMatch(result, /private|hidden/);
  }
  assert.match(await action("mail-open", expired), /delivery 2/);
  assert.match(await action("mail-open", expired), /delivery 2/);
  assert.deepEqual(visits, [original, original, replacement, replacement]);
  await action("fixture", "reset", fixture);
  await assert.rejects(action("mail-open", consumed, "example"), /current/);
});
test("profile is attempt-local and sample denies backend access and unlisted rewrite targets", async t => {
  const policies = [];
  const sample = await startReview(t, null, "/creator/videos, /library", { profile: "sample", policies });
  const hosted = await startReview(t, null, "/help", { profile: "hosted" });
  assert.deepEqual(hosted.events[0][1].browser.initScript, ["/review/snapshot.js", "/review/challenge.js"]);
  assert.match(await hosted.action("profile"), /simulated challenge/i);
  assert.match(await sample.action("profile"), /browser-local/i);
  await assert.rejects(sample.action("sign-in"), /sample/i);
  const [scope] = policies;
  assert.equal(scope.apiOrigin, undefined);
  const get = (url, dest = "document", p = scope) => allowsRequest(p, { url, method: "GET",
    headers: { host: new URL(p.appOrigin).host, "sec-fetch-dest": dest, referer: p.appOrigin + "/library" } });
  assert.equal(get("/creator/videos"), false);
  assert.equal(get("/creator/videos", "empty", { ...scope, pages: [...scope.pages, "/sample-unavailable"] }), true);
  assert.equal(get("/api/challenges", "empty"), false);
  assert.equal(get("/library"), true);
});

test("recovery fills real password fields without loading a session or exposing credentials", async t => {
  const { action, events, page } = await startReview(t, () => JSON.stringify({
    actors: { player: { email: "private@example.test", password: "original", replacement: "changed" } },
  }), "/sign-in, /forgot-password, /reset-password");
  const guide = await action("fixture", "apply", "auth-recovery");
  assert.doesNotMatch(guide, /private|original|changed/);
  assert.ok(!events.some(([name]) => name === "state-load"));
  const { player } = JSON.parse(guide).accounts;
  const values = [];
  page.locator = () => ({ fill: async value => values.push(value) });
  async function check(path, mode, expected) {
    page.url = () => policy.appOrigin + path;
    assert.doesNotMatch(await action("auth-fill", player, ...mode), /private|original|changed/);
    assert.deepEqual(values.splice(0), expected);
  }
  await check("/sign-in", [], ["private@example.test", "original"]);
  await check("/forgot-password", ["request"], ["private@example.test"]);
  await check("/reset-password", ["mismatch"], ["changed", "original"]);
  await check("/reset-password", ["reset"], ["changed", "changed"]);
  page.locator = () => ({ count: async () => 1 });
  await assert.rejects(action("screenshot"), /Hide passwords/);
  page.locator = () => ({ fill: async value => values.push(value) });
  await check("/sign-in", ["new"], ["private@example.test", "changed"]);
  assert.doesNotMatch(await action("find", "private@example.test original changed"), /private|original|changed/);
  await action("fixture", "apply", "auth-recovery");
  await assert.rejects(action("auth-fill", player), /current/);
});
test("only scoped recovery mail can be opened and replayed by its current handle", async t => {
  const link = policy.appOrigin + "/auth/confirm?type=recovery&next=/reset-password&token_hash=private-recovery-token";
  let delivery = link.replace("recovery", "signup");
  const worker = operation => operation === "mail" ? delivery : JSON.stringify({
    actors: { player: { email: "private@example.test" } },
  });
  const { action, page } = await startReview(t, worker, "/sign-in, /auth/confirm, /auth/confirm-email, /reset-password");
  const { player } = JSON.parse(await action("fixture", "apply", "auth-recovery")).accounts;
  const visits = [];
  page.goto = async url => { visits.push(url); };
  await assert.rejects(action("mail-open", player), /No matching recovery/);
  await assert.rejects(action("mail-open", player, "replay"), /No matching recovery/);
  delivery = link;
  assert.doesNotMatch(await action("mail-open", player), /private/);
  delivery = "";
  await assert.rejects(action("mail-open", player), /No matching recovery/);
  assert.doesNotMatch(await action("mail-open", player, "replay"), /private/);
  assert.deepEqual(visits, [link, link]);
  await action("fixture", "reset", "auth-recovery");
  await assert.rejects(action("mail-open", player, "replay"), /current/);
});
test("mail-open permits only the intended scoped signup and never submits it", async t => {
  const path = "/library/bind-clove-smoke-contest";
  const token = "private-signup-token-value";
  const link = policy.appOrigin + "/auth/confirm?type=signup&next=" + path + "&token_hash=" + token;
  let delivery;
  const prepare = action => action === "mail" ? delivery : JSON.stringify({
    actors: { scenario: { email: "private@example.test", password: "secret" } },
  });
  const { action, page } = await startReview(t, prepare, "/library/[scenarioId], /auth/confirm, /auth/confirm-email, /sign-up");
  const { scenario } = JSON.parse(await action("fixture", "apply", "auth-verification")).accounts;
  const visits = [];
  const fields = [];
  page.url = () => policy.appOrigin + "/sign-up";
  page.locator = selector => ({ fill: async value => fields.push([selector, value]) });
  assert.doesNotMatch(await action("auth-fill", scenario), /private|secret/);
  assert.deepEqual(fields.map(([, value]) => value), ["private@example.test", "secret", "secret"]);
  page.goto = async url => { visits.push(url); };
  for (delivery of ["", link.replace("localhost", "other"), link.replace("signup", "recovery"),
    link.replace(path, "/library/other"), link.replace("confirm", "other"), link + "&next=/history"]) {
    await assert.rejects(action("mail-open", scenario), /^Error: No matching signup delivery\.$/);
  }
  assert.deepEqual(visits, []);
  delivery = link;
  assert.doesNotMatch(await action("mail-open", scenario), /private|token_hash/);
  assert.deepEqual(visits, [link]);
  assert.doesNotMatch(await action("find", link + " private@example.test secret"), /private|secret|token_hash/);
  const restricted = await startReview(t, prepare, "/library/[scenarioId], /auth/confirm");
  const { accounts } = JSON.parse(await restricted.action("fixture", "apply", "auth-verification"));
  await assert.rejects(restricted.action("mail-open", accounts.scenario), /scope/);
});
test("registration starts signed out and reset expires the mailbox handle", async t => {
  const { action, events } = await startReview(t, () => JSON.stringify({
    actors: { scenario: { email: "private@example.test", password: "secret" } },
  }), "/library/[scenarioId], /auth/confirm, /auth/confirm-email");
  const result = await action("fixture", "apply", "auth-verification");
  assert.doesNotMatch(result, /private|secret/);
  const guide = JSON.parse(result);
  assert.equal(guide.start, "/library/bind-clove-smoke-contest");
  assert.ok(guide.accounts.scenario);
  assert.ok(!events.some(([name]) => name === "state-load"));
  await action("fixture", "reset", "auth-verification");
  await assert.rejects(action("mail-open", guide.accounts.scenario), /current/);
});
const routes = [
  { page: "/creator/playlists/[id]", regex: "^/creator/playlists/([^/]+)/?$" },
  { page: creatorReview, regex: "^/creator/scenarios/([^/]+)/review/?$" },
  { page: "/library/players", regex: "^/library/players/?$" },
  { page: "/library/[scenarioId]", regex: "^/library/([^/]+)/?$" },
];
const policy = {
  pages,
  routes,
  appOrigin: "http://localhost:3100",
  apiOrigin: "http://127.0.0.1:55321",
};
test("ticket pages admit their concrete routes and exclude unlisted pages, including static siblings", () => {
  assert.deepEqual(
    parseTicketPages("**Pages for testing:** /library, /library/[scenarioId]"),
    pages,
  );
  const request = (path, dest = "document") =>
    allowsRequest(policy, {
      url: path,
      method: "GET",
      headers: {
        host: "localhost:3100",
        "sec-fetch-dest": dest,
        referer: "http://localhost:3100/library",
      },
    });
  assert.ok(request("/library/example?q=one"));
  assert.ok(request("/_next/static/chunks/app.js", "script"));
  assert.ok(request("/api/library/scenarios", "empty"));
  assert.equal(request("/library/players"), false);
  assert.equal(request("/history", "empty"), false);
  assert.equal(request("/api/library/scenarios"), false);
  assert.throws(() => parseTicketPages("**Pages for testing:** /*"));
});

test("a Server Action may return a bundled redirect only for a page on the ticket", async () => {
  assert.equal(
    allowsActionRedirect(policy, "/library", "/history;push"),
    false,
  );
  assert.equal(
    allowsActionRedirect(policy, "/library", "/library/a;replace"),
    true,
  );
});

test("a page with no-referrer can recheck its account without enabling account API navigation", () => {
  const policy = {
    pages: ["/auth/error"],
    routes,
    appOrigin: "http://localhost:3100",
    apiOrigin: "http://127.0.0.1:55321",
  };
  const headers = {
    host: "localhost:3100",
    "sec-fetch-site": "same-origin",
    "sec-fetch-dest": "empty",
  };
  const req = { url: "/api/account", method: "GET", headers };
  assert.equal(allowsRequest(policy, req), true);
  assert.equal(
    allowsRequest(policy, {
      ...req,
      headers: { ...headers, "sec-fetch-dest": "document" },
    }),
    false,
  );
});

async function firstSnapshot(action, signal) {
  const { setTimeout: delay } = await import("node:timers/promises");
  for (;;) {
    try {
      return await action("snapshot");
    } catch (error) {
      if (!error.message.includes("Review is not active")) throw error;
      await delay(10, undefined, { signal });
    }
  }
}

async function startReview(t, prepare, allowedPages, options = {}) {
  const { randomUUID } = await import("node:crypto");
  const { mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { runBrowserAction } =
    await import("../../scripts/playwright-ticket.mjs");
  const { ticketReview } =
    await import("../../scripts/ticket-review/session.mjs");
  const runId = randomUUID();
  const browser = randomUUID();
  const image = options.image ?? "sha256:" + "a".repeat(64);
  let launchedImage;
  const target = {
    sourceRoot: process.cwd(),
    runId,
    workspace: join(process.cwd(), ".wyp-test-work", runId),
  };
  mkdirSync(join(target.workspace, "scripts/ticket-review"), { recursive: true });
  writeFileSync(join(target.workspace, "scripts/ticket-review/cli.config.json"),
    JSON.stringify({browser: {contextOptions: {}, initScript: ["/review/snapshot.js"]}}));
  mkdirSync(join(target.workspace, ".next"), { recursive: true });
  mkdirSync(join(target.workspace, ".next/server"), { recursive: true });
  writeFileSync(
    join(target.workspace, ".next/server/server-reference-manifest.json"),
    JSON.stringify({
      node: {
        restore: { exportedName: "restoreWarnings" },
        retry: { exportedName: "retryWarnings" },
        register: { exportedName: "signUpAction" },
        resend: { exportedName: "resendVerificationAction" },
      },
      encryptionKey: "secret",
    }),
  );
  t.after(() => rmSync(target.workspace, { recursive: true, force: true }));
  const ticket = options.ticket ?? join(target.workspace, "ticket.md");
  if (!options.ticket) {
    writeFileSync(
      ticket,
      "**Pages for testing:** " +
        (allowedPages ??
          (prepare ? "/library, /history, /library/[scenarioId]" : "/library")),
    );
  }
  writeFileSync(
    join(target.workspace, ".next/routes-manifest.json"),
    JSON.stringify({ staticRoutes: [], dynamicRoutes: routes }),
  );
  const controller = new AbortController();
  const events = [];
  const page = {
    async evaluate() {
      return [];
    },
    mouse: {
      wheel: (x, y) => events.push(["wheel", x, y]),
      down: ({ button }) => events.push(["down", button]),
      up: ({ button }) => events.push(["up", button]),
    },
    keyboard: {
      down: (key) => events.push(["down", key]),
      up: (key) => events.push(["up", key]),
    },
    touchscreen: {
      tap() {
        throw new Error("hasTouch disabled");
      },
    },
  };
  const review = ticketReview(ticket, options.profile)(
    target,
    {
      SUPABASE_TEST_APP_URL: options.appOrigin ?? policy.appOrigin,
      SUPABASE_TEST_URL: options.apiOrigin ?? policy.apiOrigin,
      SUPABASE_TEST_SERVICE_ROLE_KEY: "private-service-key",
    },
    {
      signal: controller.signal,
      async run(command, args, { signal, input, cwd, env }) {
        if (command === process.execPath && prepare) {
          assert.equal(cwd, target.workspace);
          return prepare(...args.slice(3), input);
        }
        assert.equal(command, "docker");
        assert.equal(env?.SUPABASE_TEST_SERVICE_ROLE_KEY, undefined);
        assert.doesNotMatch(JSON.stringify(args), /private-service-key/);
        if (args[0] === "build") {
          assert.equal(
            args.at(-1),
            join(target.workspace, "scripts/ticket-review"),
          );
          if (args.includes("-t"))
            options.tags?.set(args[args.indexOf("-t") + 1], image);
          await options.afterBuild?.();
          return image;
        }
        if (args[0] === "create") {
          if (args.includes("none")) {
            const reference = args[args.indexOf("node") - 1];
            launchedImage = options.tags?.get(reference) ?? reference;
            return browser;
          }
          options.policies?.push(JSON.parse(args.at(-1)));
          return "gateway-" + runId;
        }
        if (args[0] === "cp" || args.includes("--raw"))
          options.calls?.push(args);
        if (args[0] === "exec") {
          if (args[1] === "-i") {
            assert.equal(args[2], browser);
            events.push(["state", JSON.parse(input)]);
            return "";
          }
          if (prepare && ["close", "open", "state-load"].includes(args[3]))
            events.push(args.slice(3));
          assert.deepEqual(args.slice(1, 3), [browser, "playwright-cli"]);
          if (args[3] === "-s=zoom") {
            page.zoomed = args[4] !== "close";
            args.splice(3, 1);
          }
          if (args[4] === "run-code") {
            const { runInNewContext } = await import("node:vm");
            const result = await runInNewContext(args[5], {
              setTimeout,
              clearTimeout,
            })(page);
            signal?.throwIfAborted();
            return JSON.stringify(result);
          }
          return JSON.stringify(args.slice(3));
        }
        return "";
      },
    },
  );
  // Surface startup errors as well as commands reaching a ready runner.
  t.after(async () => {
    controller.abort();
    await Promise.allSettled([review]);
  });
  const action = (...args) => runBrowserAction(runId, args);
  const snapshot = firstSnapshot(action, controller.signal);
  assert.deepEqual(JSON.parse(await Promise.race([review, snapshot])), [
    "--raw",
    "snapshot",
  ]);
  return {
    action,
    review,
    controller,
    events,
    page,
    target,
    browser,
    launchedImage,
  };
}
test("an external ticket scopes the candidate build and rejects peer navigation", async (t) => {
  const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const other = mkdtempSync(join(tmpdir(), "review-ticket-"));
  t.after(() => rmSync(other, { recursive: true, force: true }));
  const ticket = join(other, "ticket.md");
  writeFileSync(ticket, "**Pages for testing:** /history");
  const policies = [];
  const library = await startReview(t, null, "/library", { policies });
  const otherOrigins = {
    appOrigin: "http://localhost:3900",
    apiOrigin: "http://127.0.0.1:3901",
  };
  const history = await startReview(t, null, null, {
    ticket,
    policies,
    ...otherOrigins,
  });
  assert.deepEqual(policies, [
    { ...policy, pages: ["/library"] },
    { ...otherOrigins, routes, pages: ["/history"] },
  ]);
  for (const [review, own, peer] of [
    [library, policies[0], policies[1]],
    [history, policies[1], policies[0]],
  ]) {
    const [page] = own.pages;
    const link = (origin, url) =>
      allowsRequest(own, {
        url,
        method: "GET",
        headers: {
          host: new URL(origin).host,
          "sec-fetch-dest": "document",
          referer: own.appOrigin + page,
        },
      });
    assert.ok(link(own.appOrigin, page));
    assert.equal(link(own.appOrigin, peer.pages[0]), false);
    assert.equal(link(peer.appOrigin, page), false);
    const storage = (origin) =>
      allowsRequest(own, {
        url: "/storage/v1/object/public/media/example.mp4",
        method: "GET",
        headers: {
          host: new URL(origin).host,
          origin: own.appOrigin,
          "sec-fetch-dest": "video",
        },
      });
    assert.ok(storage(own.apiOrigin));
    assert.equal(storage(peer.apiOrigin), false);
    assert.equal(allowsActionRedirect(own, page, peer.appOrigin + page), false);
    assert.equal(allowsActionRedirect(own, page, peer.pages[0]), false);
    const credentialed = own.appOrigin.replace("//", "//user:secret@") + page;
    assert.equal(allowsActionRedirect(own, page, credentialed), false);
    for (const action of ["goto", "tab-new"]) {
      for (const url of [peer.appOrigin + page, peer.apiOrigin, credentialed])
        await assert.rejects(
          review.action(action, url),
          /^Error: Use a local app path\.$/,
        );
      assert.equal(
        JSON.parse(await review.action(action, page)).at(-1),
        own.appOrigin + page,
      );
    }
  }
});
test("commands, fixture state and evidence stay with the named live attempt", async (t) => {
  const { join } = await import("node:path");
  const { rmSync } = await import("node:fs");
  async function launch(name) {
    const calls = [];
    const prepare = () =>
      JSON.stringify({ player: name, state: { cookies: ["private-" + name] } });
    const session = await startReview(t, prepare, "/history", { calls });
    const { sourceRoot, runId } = session.target;
    const folder = join(sourceRoot, "test-results", "review-" + runId);
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    calls.length = 0;
    return { ...session, calls, folder };
  }
  const [a, b] = await Promise.all([launch("one"), launch("two")]);
  for (const [session, name] of [
    [a, "one"],
    [b, "two"],
  ]) {
    const { action, events, calls, folder, browser } = session;
    const result = await action("fixture", "apply", "resume");
    assert.equal(JSON.parse(result).player, name);
    assert.doesNotMatch(result, /private-/);
    assert.deepEqual(
      events.filter(([kind]) => kind === "state"),
      [["state", { cookies: ["private-" + name] }]],
    );
    await action("fill", "e1", name);
    await action("snapshot");
    const file = await action("screenshot");
    assert.equal(file, join(folder, "screenshot-1.png"));
    assert.deepEqual(calls, [
      ["exec", browser, "playwright-cli", "--raw", "fill", "e1", name],
      ["exec", browser, "playwright-cli", "--raw", "snapshot"],
      ["cp", browser + ":/tmp/review.png", file],
    ]);
  }
  await a.action("done");
  await a.review;
  const replacement = await launch("three");
  await assert.rejects(a.action("done"), /Review is not active/);
  await assert.rejects(a.action("fill", "e1", "stale"), /Review is not active/);
  assert.deepEqual(replacement.calls, []);
  await b.action("snapshot");
  await replacement.action("snapshot");
});

test("a second build between build and launch cannot replace the candidate browser", async (t) => {
  const tags = new Map();
  const a = "sha256:" + "a".repeat(64);
  const b = "sha256:" + "b".repeat(64);
  const candidate = await startReview(t, null, "/library", {
    image: a,
    tags,
    async afterBuild() {
      const peer = await startReview(t, null, "/library", { image: b, tags });
      assert.equal(peer.launchedImage, b);
    },
  });
  assert.equal(candidate.launchedImage, a);
});
test(
  "separate reviewer commands share the scoped browser and expire on done",
  { timeout: 10000 },
  async (t) => {
    const { action, review, events } = await startReview(t);
    assert.deepEqual(JSON.parse(await action("fill", "e3", "My playlist")), [
      "--raw",
      "fill",
      "e3",
      "My playlist",
    ]);
    await assert.rejects(action("open"), /listed Playwright CLI action/);
    assert.deepEqual(JSON.parse(await action("click", "e4")), [
      "--raw",
      "click",
      "e4",
    ]);
    await action("mousedown");
    await action("done");
    await review;
    assert.deepEqual(events.at(-1), ["up", "left"]);
    await assert.rejects(action("snapshot"), /Review is not active/);
  },
);

test("fixture catalogue accepts only named cases and permitted starting pages", async (t) => {
  const { action } = await startReview(t);
  const list = JSON.parse(await action("fixture", "list"));
  assert.deepEqual(Object.keys(list), [
    "unverified",
    "resume",
    "conflict",
    "capacity",
    "creator-preview",
    "auth-verification",
    "auth-recovery",
    "operator-reports",
    "dated-history",
    "playlist-editor",
    "creator-catalogue",
  ]);
  assert.match(list["playlist-editor"], /creator.*\/creator\/playlists\/\[id\].*19.*20.*21/);
  assert.match(list["playlist-editor"], /publisher, returning, visitor.*History.*withdraw.*republish/i);
  assert.match(list["playlist-editor"], /editor.conflicts.*device2.*missing title.*keep.*order.*version.*replace/i);
  assert.match(list["creator-catalogue"], /creator, empty, other.*\/creator.*Private drafts/);
  assert.match(list["dated-history"], /player.*\/history.*Today.*Yesterday/);
  assert.match(list["operator-reports"], /player, creator, operator.*\/library.*Report a problem/);
  assert.match(list["operator-reports"], /withdrawn.*Republish.*History.*Debrief.*Restore/);
  assert.match(list.capacity, /player.*50 Active Sessions/);
  assert.match(list["creator-preview"], /creator.*two private drafts/);
  assert.match(list.resume, /player.*\/history/);
  assert.match(list["creator-preview"], /simulated YouTube/);
  await assert.rejects(
    action("fixture", "apply", "creator-preview"),
    /not permitted/,
  );
  for (const args of [
    ["apply", "creator"],
    ["reset", "__proto__"],
    ["apply", "resume", "select *"],
    ["list", "extra"],
    ["reset"],
  ])
    await assert.rejects(action("fixture", ...args), /fixture list/);
  await assert.rejects(
    action("fixture", "apply", "resume"),
    /history.*not permitted/,
  );
});

test("Playlist guide opens only a permitted private draft and keeps account credentials private", async (t) => {
  const editor = { id: "draft", revision: 1, selected: [], additions: [] };
  const actors = { creator: { password: "secret" } };
  const { action } = await startReview(t, () =>
    JSON.stringify({ editor, actors, state: {} }), "/creator/playlists/[id]");
  const apply = () => action("fixture", "apply", "playlist-editor");
  const guide = JSON.parse(await apply());
  assert.equal(guide.start, "/creator/playlists/draft");
  assert.deepEqual(guide.editor, editor);
  assert.deepEqual(Object.keys(guide.accounts), ["creator"]);
  assert.doesNotMatch(JSON.stringify(guide), /secret/);
  editor.id = "draft/review";
  await assert.rejects(apply(), /Fixture preparation failed/);
});

test("Studio guide exposes Scenario and Playlist search examples and account handles", async (t) => {
  const scenarios = { query: "Harbor", later: { id: "lantern" } };
  const playlists = { query: "Coast", later: { id: "beacon" } };
  const actors = { creator: { password: "secret" }, empty: {}, other: {} };
  const { action } = await startReview(t, () =>
    JSON.stringify({ scenarios, playlists, actors, state: {} }), "/creator");
  const guide = JSON.parse(await action("fixture", "apply", "creator-catalogue"));
  assert.equal(guide.start, "/creator");
  assert.deepEqual(guide.scenarios, scenarios);
  assert.deepEqual(guide.playlists, playlists);
  assert.deepEqual(Object.keys(guide.accounts), ["creator", "empty", "other"]);
  assert.doesNotMatch(JSON.stringify(guide), /secret/);
});

test("operator guide starts at the fresh preview and keeps credentials private", async (t) => {
  const moderation = {
    fresh: { scenarioId: "fresh", currentVersion: "v1" },
    open: { id: "older", reportedVersion: "v1", currentVersion: "v2" },
    resolved: { id: "held", status: "resolved" },
  };
  const actors = { player: {}, creator: {}, operator: { password: "secret" } };
  const { action } = await startReview(t, () =>
    JSON.stringify({ moderation, actors, state: {} }), "/library/[scenarioId]");
  const apply = () => action("fixture", "apply", "operator-reports");
  const guide = JSON.parse(await apply());
  assert.equal(guide.start, "/library/fresh");
  assert.deepEqual(guide.moderation, moderation);
  assert.deepEqual(Object.keys(guide.accounts), ["player", "creator", "operator"]);
  assert.doesNotMatch(JSON.stringify(guide), /secret/);
  moderation.fresh.scenarioId = "players";
  await assert.rejects(apply(), /Fixture preparation failed/);
});

test("saved timing reads only the active Creator Preview YouTube draft", async t => {
  const worker = (op, name, input) => op === "timing"
    ? JSON.stringify({ id: input, decisionSeconds: 10.25 })
    : JSON.stringify({ drafts: {
        upload: { path: "/creator/scenarios/one/review" },
        youtube: { path: "/creator/scenarios/two/review", id: "two" },
      }, state: { cookies: [] } });
  const { action } = await startReview(t, worker, creatorReview);
  const saved = () => action("playback", "saved");
  await assert.rejects(saved(), /creator-preview/);
  await action("fixture", "apply", "creator-preview");
  await assert.rejects(action("playback", "saved", "one"));
  assert.deepEqual(JSON.parse(await saved()), { id: "two", decisionSeconds: 10.25 });
  await action("fixture", "reset", "creator-preview");
  await assert.rejects(saved(), /creator-preview/);
});

test("both Creator Preview paths must be permitted before loading the sign-in", async (t) => {
  const drafts = {
    upload: {
      path: "/creator/scenarios/one/review",
      expected: { context: "Upload" },
    },
    youtube: {
      path: "/creator/scenarios/two/review",
      expected: { context: "YouTube" },
    },
  };
  const worker = () =>
    JSON.stringify({ drafts, state: { cookies: ["secret"] } });
  const { action, events } = await startReview(t, worker, creatorReview);
  const apply = () => action("fixture", "apply", "creator-preview");
  const result = JSON.parse(await apply());
  assert.equal(result.start, drafts.upload.path);
  assert.deepEqual(result.roles, ["creator", "player"]);
  assert.deepEqual(result.starts, [drafts.upload.path, drafts.youtube.path]);
  assert.deepEqual(result.drafts, drafts);
  assert.doesNotMatch(JSON.stringify(result), /secret/);
  const scope = { ...policy, pages: [creatorReview] };
  for (const draft of Object.values(drafts)) {
    assert.equal(
      allowsActionRedirect(scope, draft.path, "/creator;push"),
      false,
    );
    const path = draft.path;
    draft.path = "/creator";
    await assert.rejects(apply(), /Fixture preparation failed/);
    draft.path = path;
  }
  assert.equal(events.filter(([kind]) => kind === "state-load").length, 1);
});

test("prepared sign-ins are scoped to the application and attempt", async (t) => {
  let login = 0;
  const worker = (operation, name, input) => {
    if (operation === "sign-in") {
      const actor = JSON.parse(input);
      if (actor.id === "bad") throw Error("private password");
      return JSON.stringify({ cookies: [actor.id + "-private-" + ++login] });
    }
    return JSON.stringify({
      drafts: {
        upload: { path: "/creator/scenarios/a/review" },
        youtube: { path: "/creator/scenarios/b/review" },
      },
      state: { cookies: ["private"] },
      actors: {
        creator: { id: "owner", password: "private" },
        player: { id: "bad", password: "private" },
      },
    });
  };
  const { action, events } = await startReview(t, worker, creatorReview);
  const peer = await startReview(t, worker, creatorReview);
  const apply = async () => {
    const guide = await action("fixture", "apply", "creator-preview");
    assert.doesNotMatch(guide, /private"|password|cookies/);
    return JSON.parse(guide).accounts;
  };
  const { creator, player } = await apply();
  const select = handle => action("fixture", "sign-in", handle);
  await assert.rejects(peer.action("fixture", "sign-in", creator), /Unknown/);
  await assert.rejects(select("creator"), /Unknown/);
  await action("tab-new", "--isolated-context=device2");
  assert.match(await select(creator), /^Signed in as creator\./);
  await select(creator);
  await assert.rejects(select(player), /^Error: Fixture sign-in failed\.$/);
  assert.deepEqual(events.filter(([op]) => op === "state").map(([, s]) => s.cookies[0]),
    ["private", "owner-private-1", "owner-private-2"]);
  assert.equal(events.filter(([op]) => op === "close").length, 1);
  await assert.rejects(action("tab-new", "https://example.org"), /local app/);
  const next = await apply();
  await assert.rejects(select(creator), /Unknown/);
  await action("fixture", "reset", "creator-preview");
  await assert.rejects(select(next.creator), /Unknown/);
});

test("fixture changes discard stale browser state and never return private worker output", async (t) => {
  let attempt = 0;
  const { action, events } = await startReview(t, (operation, name) => {
    if (operation === "reset") return "";
    if (++attempt === 2) throw Error("private password");
    return JSON.stringify({
      state: { cookies: ["secret-" + attempt] },
      player: name,
    });
  });
  const apply = () => action("fixture", "apply", "resume");
  const result = JSON.parse(await apply());
  assert.equal(result.start, "/history");
  assert.match(result.steps, /one saved choice/);
  assert.equal(result.player, "resume");
  assert.doesNotMatch(JSON.stringify(result), /secret|cookies/);
  await assert.rejects(apply(), /^Error: Fixture preparation failed/);
  await action("fixture", "reset", "resume");
  await apply();
  assert.deepEqual(
    events
      .filter(([kind]) => kind === "state")
      .map(([, state]) => state.cookies[0]),
    ["secret-1", "secret-3"],
  );
  assert.equal(events.filter(([kind]) => kind === "close").length, 4);
});

test("invalid sequences dispatch no prefix", async (t) => {
  const { action, events } = await startReview(t);
  for (const tail of [
    ["sequence", []],
    ["if", true],
    ["fixture", "apply"],
    ["wait", 2001],
    ["mousemove", 0, -1],
    ["mousewheel", null, ["-5"]],
    ["keydown", "NoSuchKey"],
    ["run-code", "page => 1"],
  ]) {
    await assert.rejects(
      action("sequence", JSON.stringify([["mousedown"], tail])),
      /Invalid sequence/,
    );
  }
  for (const steps of [
    Array(33).fill(["mousedown"]),
    Array(3).fill(["wait", 2000]),
  ]) {
    await assert.rejects(
      action("sequence", JSON.stringify(steps)),
      /Invalid sequence/,
    );
  }
  assert.deepEqual(events, []);
});
test("failed sequences report timing, skip subsequent inputs and release holds", async (t) => {
  const { action, events } = await startReview(t);
  await action("keydown", "Shift");
  const result = JSON.parse(
    await action(
      "sequence",
      JSON.stringify([
        ["mousedown"],
        ["wait", 10],
        ["mousewheel", 0, -5],
        ["tap", 10, 20],
        ["mousewheel", 0, 100],
      ]),
    ),
  );
  assert.equal(result.steps.length, 4);
  assert.equal(result.steps[2].requestedMs, 10);
  assert.ok(result.steps[2].elapsedMs >= 8);
  assert.ok(result.steps[2].timestampMs >= result.steps[0].timestampMs);
  assert.match(result.steps[3].error, /unsupported/i);
  assert.deepEqual(events, [
    ["down", "Shift"],
    ["down", "left"],
    ["wheel", 0, -5],
    ["up", "left"],
    ["up", "Shift"],
  ]);
});
test("a crashed review expires and its browser and gateway can be reclaimed beside a live peer", async (t) => {
  const { randomUUID } = await import("node:crypto");
  const { mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { fork } = await import("node:child_process");
  const { once } = await import("node:events");
  const { join } = await import("node:path");
  const { runBrowserAction } =
    await import("../../scripts/playwright-ticket.mjs");
  const { recoverReview } =
    await import("../../scripts/ticket-review/session.mjs");
  const peer = await startReview(t);
  const runId = randomUUID();
  const workspace = join(process.cwd(), ".wyp-test-work", runId);
  const target = { runId, workspace, sourceRoot: process.cwd() };
  mkdirSync(join(workspace, ".next"), { recursive: true });
  mkdirSync(join(workspace, ".next/server"), { recursive: true });
  writeFileSync(join(workspace, ".next/server/server-reference-manifest.json"), '{"node":{}}');
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  writeFileSync(join(workspace, "ticket.md"), "**Pages for testing:** /");
  writeFileSync(
    join(workspace, ".next/routes-manifest.json"),
    JSON.stringify({ staticRoutes: [], dynamicRoutes: routes }),
  );
  const child = fork(new URL("./ticket-review-child.mjs", import.meta.url), [
    JSON.stringify(target),
  ]);
  t.after(() => child.kill());
  const signal = AbortSignal.timeout(5000);
  const [containers] = await once(child, "message", { signal });
  const action = (...args) => runBrowserAction(runId, args);
  await firstSnapshot(action, signal);
  const exited = once(child, "exit");
  child.kill("SIGKILL");
  await exited;
  await assert.rejects(action("snapshot"), /Review is not active/);
  const removed = [];
  async function docker(command, args) {
    assert.equal(command, "docker");
    if (args[0] === "ps") {
      assert.ok(args.includes("label=wyp.review=" + runId));
      return containers.map(({ id }) => id).join("\n");
    }
    const resource = containers.find(({ id }) => id === args.at(-1));
    if (args.includes("inspect")) return JSON.stringify(resource.labels);
    assert.deepEqual(args, ["rm", "--force", "--volumes", resource.id]);
    removed.push(resource.id);
    containers.splice(containers.indexOf(resource), 1);
  }
  const [gateway, browser] = containers;
  browser.labels["wyp.workspace"] = peer.target.workspace;
  await assert.rejects(recoverReview(target, docker), /ownership/);
  assert.deepEqual(removed, []);
  browser.labels["wyp.workspace"] = workspace;
  await recoverReview(target, docker);
  assert.deepEqual(removed, [browser.id, gateway.id]);
  assert.deepEqual(JSON.parse(await peer.action("snapshot")), [
    "--raw",
    "snapshot",
  ]);
});

test("interrupting a review releases held inputs and expires the attempt", async (t) => {
  const { action, events, controller, review } = await startReview(t);
  await action("keydown", "Shift");
  controller.abort();
  await assert.rejects(review, { name: "AbortError" });
  assert.deepEqual(events, [
    ["down", "Shift"],
    ["up", "Shift"],
  ]);
  await assert.rejects(action("snapshot"), /Review is not active/);
});

test("interruption during dispatch releases the newly held key", async (t) => {
  const { action, controller, events, review, page } = await startReview(t);
  page.keyboard.down = (key) => {
    events.push(["down", key]);
    controller.abort();
  };
  await Promise.all([
    assert.rejects(action("sequence", '[["keydown","Shift"],["wait",10]]')),
    assert.rejects(review, { name: "AbortError" }),
  ]);
  assert.deepEqual(events, [
    ["down", "Shift"],
    ["up", "Shift"],
  ]);
});

test("simulated swipes deliver a touch path without a Touch constructor", async (t) => {
  const { action, page } = await startReview(t);
  const { runInNewContext } = await import("node:vm");
  const target = new EventTarget();
  const path = [];
  for (const name of ["touchstart", "touchmove", "touchend"])
    target.addEventListener(name, (e) =>
      path.push([name, e.changedTouches[0].clientY, e.touches.length]),
    );
  const navigator = { maxTouchPoints: 0 };
  let hit = target;
  page.evaluate = async (fn, args) =>
    runInNewContext("(" + fn + ")", {
      navigator,
      window: {},
      Event,
      document: { elementFromPoint: () => hit },
    })(args);
  const swipe = async () =>
    JSON.parse(await action("swipe", "20", "40", "20", "120")).steps[0];
  assert.equal((await swipe()).error, undefined);
  assert.deepEqual(path[0], ["touchstart", 40, 1]);
  assert.deepEqual(path.at(-2), ["touchmove", 120, 1]);
  assert.deepEqual(path.at(-1), ["touchend", 120, 0]);
  hit = null;
  assert.match((await swipe()).error, /unsupported/);
});

async function observationReview(t) {
  const { JSDOM } = await import("jsdom");
  const review = await startReview(t);
  const { window } = new JSDOM(
    '<header></header><main><iframe></iframe></main><input type=password value="credential">',
    {
      pretendToBeVisual: true,
      runScripts: "outside-only",
      url: "http://localhost/history",
    },
  );
  t.after(() => window.close());
  const { document } = window;
  const nodes = [
    document.querySelector("header"),
    document.querySelector("main"),
    document.querySelector("input"),
  ];
  const frame = document.querySelector("iframe");
  frame.getBoundingClientRect = () => ({
    x: 4.25,
    y: 51,
    width: 105.75,
    height: 100,
  });
  const { page, action } = review;
  page.locator = (selector) => ({
    elementHandle: async () =>
      nodes[Number(selector.match(/^aria-ref=(?:f\d+)?e(\d+)$/)[1])] || null,
  });
  page.evaluate = (fn, arg) => window.eval("(" + fn + ")")(arg);
  return {
    ...review,
    window,
    nodes,
    read: async (...args) => JSON.parse(await action(...args)),
  };
}

test("measure shares one viewport sample and scopes embedded media to a snapshot ref", async (t) => {
  const { read, nodes, action } = await observationReview(t);
  nodes[2].focus();
  const sample = await read("measure", "e0", "e1:media", "e2", "e99");
  assert.ok(sample.timestampMs > 1e12);
  assert.equal(sample.scrollY, 0);
  assert.equal(sample.targets["e1:media"].x, 4.25);
  assert.equal(sample.targets["e1:media"].width, 105.75);
  assert.equal(sample.targets.e2.focused, true);
  assert.equal(sample.targets.e99.state, "stale");
  const reloaded = await read("measure", "f1e1:media");
  assert.equal(reloaded.targets["f1e1:media"].width, 105.75);
  nodes[1].innerHTML =
    '<div class="scenario-backdrop" aria-hidden="true"></div>';
  nodes[1].firstChild.getBoundingClientRect = () => ({
    x: 64,
    y: 430,
    width: 1152,
    height: 648,
  });
  const preview = await read("measure", "f1e1:media");
  assert.equal(preview.targets["f1e1:media"].width, 1152);
  await assert.rejects(action("measure", "e1:body"), /target/);
});

test("preview observation records late appearance, blur, settling and detachment", async (t) => {
  const { window, page, read } = await observationReview(t);
  page.exposeBinding = async (name, fn) => {
    window[name] = (data) => fn({ page }, data);
  };
  const next = () =>
    new Promise((resolve) => window.requestAnimationFrame(resolve));
  const initial = await read("observe-start", "preview", "e1");
  assert.equal(initial.targets.preview.state, "waiting");
  assert.equal((await read("observe-summary")).settled, undefined);
  const panel = window.document.createElement("dialog");
  panel.innerHTML = '<button aria-label="Close preview"></button>';
  panel.open = true;
  let x = 400;
  panel.getBoundingClientRect = () => ({ x, y: 0, width: 300, height: 500 });
  const style = window.getComputedStyle;
  window.getComputedStyle = (node, pseudo) =>
    pseudo === "::backdrop" ? { backdropFilter: "blur(2px)" } : style(node);
  window.document.body.append(panel);
  await next();
  x = 100;
  await next();
  await next();
  const report = await read("observe-summary");
  assert.equal(report.appearance.targets.preview.x, 400);
  assert.equal(report.settled.targets.preview.x, 100);
  assert.equal(report.settled.targets.preview.backdropFilter, "blur(2px)");
  panel.remove();
  assert.equal(
    (await read("observe-stop")).final.targets.preview.state,
    "detached",
  );
});

test("History date measurement reports only the selected entry's accessible timestamp", async (t) => {
  const { nodes, read } = await observationReview(t);
  nodes[1].innerHTML =
    '<article><time aria-label="2026-12-12T00:00:01Z">Today · 11:00</time><a>Review</a></article><article><time aria-label="private">other</time></article>';
  nodes.push(nodes[1].querySelector("a"));
  const sample = await read("measure", "e3:date", "e1:date");
  assert.deepEqual(sample.targets["e3:date"], {
    local: "Today · 11:00",
    accessible: "2026-12-12T00:00:01Z",
  });
  assert.equal(sample.targets["e1:date"].state, "unavailable");
  nodes[1].querySelector("time").setAttribute("aria-label", "private");
  assert.equal(
    (await read("measure", "e3:date")).targets["e3:date"].state,
    "unavailable",
  );
});

test("text zoom doubles fixed-size controls without page scaling and restores defaults", async (t) => {
  const { nodes, window, read, action, page } = await observationReview(t);
  window.innerWidth = 320;
  window.visualViewport = { scale: 1 };
  window.document.documentElement.style.fontSize = "16px";
  nodes[2].style.fontSize = "13px";
  page.url = () => policy.appOrigin + "/library";
  page.goto = async url => assert.equal(url, page.url());
  page.setViewportSize = async ({width}) => assert.equal(width, 320);
  window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: page.zoomed ? 240 : 120 });
  const zoom = await read("text-zoom", "200");
  assert.equal(zoom.width, 320);
  assert.equal(zoom.pageScale, 1);
  assert.equal(zoom.effectivePercent, 200);
  assert.equal(window.document.documentElement.style.fontSize, "16px");
  assert.equal(nodes[2].style.fontSize, "13px");
  window.document.body.innerHTML = "<main>Next page</main>";
  assert.equal((await read("text-zoom")).effectivePercent, 200);
  assert.equal((await read("text-zoom", "100")).effectivePercent, 100);
  window.HTMLElement.prototype.getBoundingClientRect = () => ({width: 120});
  assert.equal((await read("text-zoom", "200")).status, "unsupported");
  await assert.rejects(action("text-zoom", "150"), /unsupported/i);
});

test("recording retains intermediate positions and lost nodes across navigation", async (t) => {
  const { window, page, nodes, read } = await observationReview(t);
  page.exposeBinding = async (name, fn) => {
    window[name] = (data) => fn({ page }, data);
  };
  let y = 0;
  nodes[0].getBoundingClientRect = () => ({ x: 0, y, width: 100, height: 50 });
  await read("observe-start", "e0");
  for (let i = 0; i < 257; i++)
    window.dispatchEvent(new window.Event("pointermove"));
  y = -25;
  await new Promise((resolve) => window.requestAnimationFrame(resolve));
  assert.equal((await read("observe-summary")).extremes.e0.minY, -25);
  nodes[0].remove();
  window.document.body.prepend(window.document.createElement("header"));
  window.dispatchEvent(new window.Event("pagehide"));
  const result = await read("observe-stop");
  assert.equal(result.reason, "document changed");
  assert.equal(result.events[0].type, "pointermove");
  assert.equal(result.events.length, 256);
  assert.equal(result.eventsTruncated, true);
  assert.equal(result.samples[0].targets.e0.y, 0);
  assert.equal(result.samples.at(-1).targets.e0.state, "detached");
});

test("wait returns the last sample on timeout and never treats stale as hidden", async (t) => {
  const { read, nodes, action } = await observationReview(t);
  nodes[2].focus();
  assert.equal((await read("focus")).tag, "input");
  const timeout = await read("wait-for", "e2", "visible", "30");
  assert.equal(timeout.result, "timeout");
  assert.equal(timeout.last.targets.e2.state, "hidden");
  assert.equal((await read("wait-for", "e2", "hidden")).result, "hidden");
  assert.equal((await read("wait-for", "e1:media", "stable")).result, "stable");
  await assert.rejects(action("wait-for", "e2", "visible", "5001"), /5000/);
  assert.equal((await read("wait-for", "e99", "hidden")).result, "stale");
});

test("diagnostics retain only event categories and outcomes across navigation", async (t) => {
  const { page, read, action } = await observationReview(t);
  const { EventEmitter } = await import("node:events");
  const emitter = new EventEmitter();
  page.on = emitter.on.bind(emitter);
  page.off = emitter.off.bind(emitter);
  const secret = "Bearer credential Cookie password payload";
  await assert.rejects(action("trace-start", "raw"), /authentication/);
  await read("console-start");
  await read("trace-start");
  emitter.emit("console", { type: () => "error", text: () => secret });
  const request = { postData: () => secret };
  emitter.emit("request", request);
  emitter.emit("request", {});
  emitter.emit("response", {
    request: () => request,
    url: () => secret,
    status: () => 401,
    headers: () => ({ cookie: secret }),
  });
  emitter.emit("framenavigated", { url: () => secret });
  const trace = await read("trace-stop");
  assert.deepEqual(
    trace.events.slice(1, 4).map((x) => x.requestId),
    [1, 2, 1],
  );
  assert.equal(trace.events.find((x) => x.type === "response").status, 401);
  assert.doesNotMatch(
    JSON.stringify(trace),
    /credential|Cookie|password|payload/,
  );
  assert.equal((await read("console-stop")).events[0].type, "error");
  assert.equal(emitter.listenerCount("console"), 0);
  await read("trace-start");
  for (let i = 0; i < 513; i++) emitter.emit("load");
  const capped = await read("trace-stop");
  assert.equal(capped.reason, "truncated");
  assert.equal(capped.events.length, 512);
  assert.equal(emitter.listenerCount("load"), 0);
});

test("leave handles one native editor reload and reports a missing prompt separately", async (t) => {
  const { page, action } = await startReview(t);
  const { EventEmitter } = await import("node:events");
  const events = new EventEmitter();
  page.on = events.on.bind(events);
  page.off = events.off.bind(events);
  page.url = () => policy.appOrigin + "/creator/playlists/123";
  const decisions = [];
  page.reload = async () => {
    events.emit("dialog", {
      type: () => "beforeunload",
      dismiss: async () => decisions.push("dismiss"),
      accept: async () => decisions.push("accept"),
    });
    if (decisions.at(-1) === "dismiss") throw Error("aborted");
  };
  assert.match(await action("leave", "dismiss"), /dismissed/);
  await action("snapshot");
  assert.match(await action("leave", "accept"), /accepted/);
  page.reload = async () => {};
  assert.match(await action("leave", "dismiss"), /absent/);
  page.reload = async () => { throw Error("timeout"); };
  assert.match(await action("leave", "accept"), /failed/);
  events.emit("dialog", { type: () => "beforeunload", accept: async () => decisions.push("extra") });
  assert.deepEqual(decisions, ["dismiss", "accept"]);
});

test("review storage commands are limited to New scenario on the selected page", async (t) => {
  const { action, page } = await startReview(t);
  const { runInNewContext } = await import("node:vm");
  let creator = false;
  page.evaluate = async (fn, action) => runInNewContext("("+fn+")(action)", {
    window: creator ? { reviewCreation: () => "pending" } : {},
    action,
  });
  await assert.rejects(action("storage", "hold"), /New scenario/);
  creator = true;
  assert.match(await action("storage", "status"), /pending/);
  await assert.rejects(action("storage", "deny", "arbitrary-key"), /Use storage/);
});

async function networkReview(t) {
  const review = await startReview(t, () => "");
  const { EventEmitter } = await import("node:events");
  const context = new EventEmitter();
  review.page.context = () => context;
  const sent = [];
  const aborted = [];
  const sessions = policy.appOrigin + "/api/sessions";
  const scenarios = policy.appOrigin + "/api/library/scenarios?";
  const playlists = policy.appOrigin + "/api/library/playlists?";
  let intercept, match;
  context.route = (url, handler) => {
    if (typeof url === "function") {
      match = (value) => url(new URL(value));
      intercept = handler;
      return;
    }
    assert.ok(
      [
        sessions,
        scenarios + "*",
        playlists + "*",
        policy.appOrigin + "/api/library/players*",
        policy.appOrigin + "/api/creator/scenarios*",
        policy.appOrigin + "/api/creator/playlists*",
      ].includes(url),
    );
    match =
      url === sessions
        ? (value) => value === sessions
        : (value) => value.startsWith(url.slice(0, -1));
    intercept = handler;
  };
  // Firefox resumes outstanding routes when interception is disabled.
  const paused = new Set();
  context.unroute = () => {
    for (const resume of paused) resume();
    intercept = undefined;
  };
  async function send(kind, url = sessions, method = "POST", headers = {}, status = 201, body = "") {
    const request = {
      url: () => url,
      method: () => method,
      resourceType: () => "fetch",
      headers: () => ({ "content-type": "application/json", cookie: "secret", ...headers }),
      postDataJSON: () => ({
        requestId: "secret",
        target: { kind, scenarioId: "secret" },
      }),
    };
    context.emit("request", request);
    const forward = () => {
      paused.delete(forward);
      sent.push(kind);
      context.emit("response", { request: () => request, status: () => status, text: async () => body });
      context.emit("requestfinished", request);
    };
    paused.add(forward);
    if (intercept && match(url))
      await intercept({
        request: () => request,
        continue: forward,
        fetch: async () => {
          sent.push(kind);
          if (!status) throw Error("secret connection error");
          return { status: () => status, dispose: async () => {} };
        },
        fulfill: ({ response }) => {
          paused.delete(forward);
          context.emit("response", { request: () => request, status: response.status });
          context.emit("requestfinished", request);
        },
        abort: () => {
          paused.delete(forward);
          aborted.push(kind);
          context.emit("requestfailed", request);
        },
      });
    else forward();
  }
  const read = async (...args) => JSON.parse(await review.action(...args));
  return { ...review, read, sent, aborted, send };
}

test("initial Library hold returns before navigation finishes and matches only its own server read", async (t) => {
  const { request } = await import("node:http");
  const { page, action, target, controller, review } = await startReview(t, () => "{}");
  const { relative, join } = await import("node:path");
  const command = async (...args) => JSON.parse(await action(...args));
  let route, finished;
  page.route = (url, handler) => {
    route = handler;
  };
  page.goto = async (url) => {
    await route({
      request: () => ({ headers: () => ({}), resourceType: () => "document" }),
      continue: ({ headers }) => {
        finished = new Promise((resolve, reject) => {
          request(
            {
              socketPath: relative(
                process.cwd(),
                join(target.workspace, "reads.sock"),
              ),
              path: "/library-initial/" + headers["x-review-read"],
            },
            (res) => {
              res.resume();
              resolve(res.statusCode);
            },
          )
            .on("error", reject)
            .end();
        });
      },
    });
    return finished;
  };
  await command("hold", "library-initial");
  await command("goto", "/library?query=secret");
  const result = await command("requests");
  assert.ok(result.pending);
  assert.doesNotMatch(JSON.stringify(result), /secret/);
  const other = await startReview(t);
  await other.action("hold", "library-initial");
  await assert.rejects(other.action("release", result.pending), /pending/);
  await other.action("network-reset");
  await command("release", result.pending);
  assert.equal(await finished, 204);
  await command("hold", "library-initial");
  const held = await command("goto", "/library");
  await action("fixture", "reset", "creator-preview");
  assert.equal(await finished, 503);
  assert.ok(held.pending);
  assert.equal((await command("requests")).outcome, "cancelled");
  await command("hold", "library-initial");
  await command("goto", "/library");
  await command("network-reset");
  assert.equal(await finished, 503);
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  await command("hold", "library-initial");
  const expired = await command("goto", "/library");
  t.mock.timers.tick(120001);
  assert.equal(await finished, 503);
  assert.equal((await command("requests")).outcome, "expired");
  await command("hold", "library-initial");
  await command("goto", "/library");
  await assert.rejects(action("release", expired.pending), /pending/);
  controller.abort();
  await assert.rejects(review);
  assert.equal(await finished, 503);
});

test("Studio refresh skips continuations, malformed filters, writes and peer tabs' contexts", async (t) => {
  const { read, send, sent, aborted } = await networkReview(t);
  const peer = await networkReview(t);
  for (const list of ["scenarios", "playlists"]) {
    const path =
      policy.appOrigin +
      "/api/creator/" +
      list +
      "?status=published&query=secret";
    await read("hold", "creator-" + list + "-refresh");
    await send("page", path + "&cursor=abc", "GET");
    await send("malformed", path + "&status=all", "GET");
    await send("write", path);
    await peer.send("peer", path, "GET");
    await send("refresh", path, "GET");
    const result = await read("requests");
    assert.ok(result.pending);
    await read("fail", result.pending);
    await send("retry", path, "GET");
    assert.deepEqual(sent.splice(0), ["page", "malformed", "write", "retry"]);
    assert.deepEqual(peer.sent.splice(0), ["peer"]);
    assert.deepEqual(aborted.splice(0), ["refresh"]);
  }
});

test("filtered Library continuation leaves other reads usable and retry goes through", async (t) => {
  const { read, send, sent, aborted } = await networkReview(t);
  const path =
    policy.appOrigin +
    "/api/library/players?progress=completed&rows=1&query=secret";
  await read("hold", "library-players-continuation", "filtered");
  await send("refresh", path, "GET");
  await send(
    "other",
    policy.appOrigin + "/api/library/players?rows=1&cursor=abc",
    "GET",
  );
  await send("page", path + "&cursor=abc", "GET");
  const result = await read("requests");
  assert.ok(result.pending);
  assert.doesNotMatch(JSON.stringify(result), /secret|cursor/);
  await read("fail", result.pending);
  await send("retry", path + "&cursor=abc", "GET");
  assert.deepEqual(sent, ["refresh", "other", "retry"]);
  assert.deepEqual(aborted, ["page"]);
});

test("requests distinguishes local starts from supporting traffic without disclosing payloads", async (t) => {
  const { read, send } = await networkReview(t);
  await read("requests");
  await send("scenario");
  await send("demo");
  await send("secret", policy.appOrigin + "/assets/secret?q=secret");
  await send("scenario", policy.apiOrigin + "/auth/v1/secret");
  const result = await read("requests");
  assert.deepEqual(
    result.history.map((x) => x.operation),
    ["start-scenario", "start-demo", "support"],
  );
  assert.doesNotMatch(JSON.stringify(result), /secret/);
  for (const entry of result.history) {
    assert.equal(entry.status, 201);
    assert.ok(entry.finishedMs >= entry.startedMs && entry.startedMs > 0);
  }
});

test("a row hold fails only one local player continuation and permits retry", async (t) => {
  const { read, action, send, sent, aborted } = await networkReview(t);
  const path = policy.appOrigin + "/api/library/scenarios?";
  const row =
    path + "cursor=secret&playerId=76af0a04-4751-4d26-9233-183a252e124b";
  await assert.rejects(action("hold", path), /scenario-row/);
  await read("hold", "scenario-row");
  await send("first", path + "playerId=secret", "GET");
  await send("wrong method", row);
  await send(
    "other host",
    row.replace(policy.appOrigin, policy.apiOrigin),
    "GET",
  );
  await send("attempt", row, "GET");
  const result = await read("requests");
  assert.ok(result.pending);
  assert.equal(result.history.at(-1).operation, "scenario-row");
  assert.doesNotMatch(JSON.stringify(result), /secret|playerId|cursor/);
  await send("neighbour", row, "GET");
  await read("fail", result.pending);
  await send("retry", row, "GET");
  assert.deepEqual(aborted, ["attempt"]);
  assert.deepEqual(sent, [
    "first",
    "wrong method",
    "other host",
    "neighbour",
    "retry",
  ]);
  await assert.rejects(action("release", result.pending), /pending/);
});

test("a Playlist hold fails one local search, then lets the retry and pagination through", async (t) => {
  const { read, action, send, sent, aborted } = await networkReview(t);
  const path = policy.appOrigin + "/api/library/playlists";
  const search = path + "?query=side+lane";
  await read("hold", "playlist-row");
  await assert.rejects(action("hold", path), /playlist-row/);
  await send("detail", path + "/secret", "GET");
  await send("wrong method", search);
  await send(
    "other host",
    search.replace(policy.appOrigin, policy.apiOrigin),
    "GET",
  );
  await send("extra field", search + "&token=secret", "GET");
  await send("attempt", search, "GET");
  const { pending } = await read("requests");
  assert.ok(pending);
  await read("fail", pending);
  await send("retry", search, "GET");
  await send("next", search + "&cursor=secret", "GET");
  assert.deepEqual(aborted, ["attempt"]);
  assert.deepEqual(sent, [
    "detail",
    "wrong method",
    "other host",
    "extra field",
    "retry",
    "next",
  ]);
  const result = await read("requests");
  assert.deepEqual(
    result.history
      .filter((x) => x.operation === "playlist-row")
      .map((x) => x.outcome),
    ["failed", "completed", "completed"],
  );
  assert.doesNotMatch(JSON.stringify(result), /secret|side|lane|cursor|query/);
});

test("a Playlist hold skips unfiltered loads and can pause a search continuation", async (t) => {
  const { read, send, sent } = await networkReview(t);
  const path = policy.appOrigin + "/api/library/playlists?";
  await read("hold", "playlist-row");
  await send("all", path, "GET");
  await send("misspelled", path + "QUERY=secret", "GET");
  await send("next", path + "query=side%20lane&cursor=secret", "GET");
  assert.deepEqual(sent, ["all", "misspelled"]);
  const { pending } = await read("requests");
  assert.ok(pending);
  await read("release", pending);
  assert.deepEqual(sent, ["all", "misspelled", "next"]);
});

test("one held start permits input and other operations, then releases exactly once", async (t) => {
  const { read, action, send, sent, page } = await networkReview(t);
  await assert.rejects(action("hold", "/api/sessions"), /start-scenario/);
  await read("hold", "start-scenario");
  await send("playlist");
  page.locator = () => ({ click: async () => send("scenario") });
  const { pending } = await read("click", "e2");
  assert.ok(pending);
  await action("mousewheel", "0", "-60");
  assert.equal((await read("requests")).pending, pending);
  await send("scenario");
  assert.deepEqual(sent, ["playlist", "scenario"]);
  const other = await networkReview(t);
  await other.read("hold", "start-scenario");
  await other.send("scenario");
  await assert.rejects(other.action("release", pending), /pending/);
  const result = await read("release", pending);
  assert.equal(result.history[1].outcome, "completed");
  assert.deepEqual(sent, ["playlist", "scenario", "scenario"]);
  await assert.rejects(action("fail", pending), /pending/);
});

test("throttled Server Action returns a rejection without exposing form data", async t => {
  const { read, send } = await networkReview(t);
  await read("requests");
  for (const status of ["error", "success"]) {
    await send("resend", policy.appOrigin + "/check-email", "POST", {"next-action":"resend"}, 200,
      '0:{"a":"$@2"}\n1:{"status":"success"}\n2:' + JSON.stringify({status, message:"secret", retryAfter:60}));
    const result = await read("requests");
    assert.equal(result.history.at(-1).outcome, status === "error" ? "server-rejected" : "completed");
    assert.doesNotMatch(JSON.stringify(result), /secret|retryAfter/);
  }
});

test("Server Action holds isolate Restore warnings from retry and omit registration data", async (t) => {
  const { read, send, sent, aborted } = await networkReview(t);
  const submit = (path, id) =>
    send(id, policy.appOrigin + path + "?token=secret", "POST", {
      "next-action": id,
      "content-type": "multipart/form-data; boundary=secret",
    });
  await read("hold", "restore-warnings");
  await submit("/account", "retry");
  await submit("/account", "restore");
  await read("fail", (await read("requests")).pending);
  await submit("/account", "restore");
  await read("hold", "sign-up");
  await submit("/sign-up", "register");
  const result = await read("release", (await read("requests")).pending);
  assert.doesNotMatch(JSON.stringify(result), /secret|register/);
  assert.deepEqual(sent, ["retry", "restore", "register"]);
  assert.deepEqual(aborted, ["restore"]);
});

test("draft holds distinguish creation, save and review and expose rejected releases", async (t) => {
  const { read, send, sent, aborted } = await networkReview(t);
  for (const kind of ["scenario", "playlist"]) {
    const base = policy.appOrigin + "/api/creator/" + kind + "s";
    const draft = base + "/76af0a04-4751-4d26-9233-183a252e124b";
    await read("hold", "create-" + kind);
    await send("review", draft + "/review");
    await send("create", base);
    await read("fail", (await read("requests")).pending);
    await send("retry", base);
    await read("hold", "save-" + kind);
    await send("save", draft, "PUT", {}, 409);
    const result = await read("release", (await read("requests")).pending);
    assert.equal(result.history.at(-1).outcome, "server-rejected");
    assert.equal(result.history.at(-1).status, 409);
  }
  assert.deepEqual(sent, ["review", "retry", "save", "review", "retry", "save"]);
  assert.deepEqual(aborted, ["create", "create"]);
});

test("lose-reply forwards a draft once, drops the success and leaves retry alone", async (t) => {
  const { read, send, sent, aborted, action } = await networkReview(t);
  const peer = await networkReview(t);
  for (const kind of ["scenario", "playlist"]) {
    const base = policy.appOrigin + "/api/creator/" + kind + "s";
    const draft = base + "/76af0a04-4751-4d26-9233-183a252e124b";
    for (const [operation, url, method] of [["create", base, "POST"], ["save", draft, "PUT"]]) {
      await read("hold", operation + "-" + kind);
      await send("review", draft + "/review");
      await send("original", url, method, {}, 200);
      const { pending } = await read("requests");
      await assert.rejects(peer.action("lose-reply", pending), /pending/);
      const result = await read("lose-reply", pending);
      assert.equal(result.history.at(-1).outcome, "lost-reply");
      assert.equal(result.history.at(-1).status, 200);
      assert.doesNotMatch(JSON.stringify(result), /secret|76af0a04/);
      await assert.rejects(action("lose-reply", pending), /pending/);
      await send("retry", url, method);
      assert.deepEqual(sent.splice(0), ["review", "original", "retry"]);
      assert.deepEqual(aborted.splice(0), ["original"]);
    }
  }
});

test("lose-reply preserves rejection, distinguishes transport failure and refuses non-drafts", async (t) => {
  const { read, action, send, sent, aborted } = await networkReview(t);
  await read("hold", "start-playlist");
  await send("playlist");
  const { pending } = await read("requests");
  await assert.rejects(action("lose-reply", pending), /draft/);
  await read("network-reset");
  for (const status of [409, 0]) {
    await read("hold", "create-playlist");
    await send("draft", policy.appOrigin + "/api/creator/playlists", "POST", {}, status);
    const result = await read("lose-reply", (await read("requests")).pending);
    assert.equal(result.history.at(-1).outcome, status ? "server-rejected" : "forward-failed");
    assert.doesNotMatch(JSON.stringify(result), /secret/);
  }
  assert.deepEqual(sent, ["draft", "draft"]);
  assert.deepEqual(aborted, ["playlist", "draft"]);
});

test("expired and reset draft holds never forward or capture a future attempt", async (t) => {
  const { read, action, send, sent } = await networkReview(t);
  const path = policy.appOrigin + "/api/creator/scenarios";
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  for (const expired of [false, true]) {
    await read("hold", "create-scenario");
    await send("original", path);
    const { pending } = await read("requests");
    if (expired) t.mock.timers.tick(120001);
    else await read("network-reset");
    await assert.rejects(action("lose-reply", pending), /pending/);
    await send("retry", path);
    assert.deepEqual(sent.splice(0), ["retry"]);
  }
});

test("a Playlist start ignores Scenario starts and cancellation permits retry", async (t) => {
  const { read, send, sent, aborted } = await networkReview(t);
  await read("hold", "start-playlist");
  await send("scenario");
  await send("playlist");
  const { pending } = await read("requests");
  assert.ok(pending);
  const result = await read("network-reset");
  assert.equal(result.cancellation.id, pending);
  await send("playlist");
  assert.deepEqual(aborted, ["playlist"]);
  assert.deepEqual(sent, ["scenario", "playlist"]);
});

test("failure, reset, expiry and interruption abort without submitting or trapping retries", async (t) => {
  const { read, action, send, sent, aborted, controller, review } =
    await networkReview(t);
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  for (const mode of ["fail", "network-reset", "expiry", "interrupt"]) {
    await read("hold", "start-scenario");
    await send("scenario");
    const { pending } = await read("requests");
    if (mode === "interrupt") {
      controller.abort();
      await assert.rejects(review);
      break;
    }
    if (mode === "expiry") t.mock.timers.tick(120001);
    else await read(mode, ...(mode === "fail" ? [pending] : []));
    const last = (await read("requests")).history.at(-1);
    assert.equal(last.outcome, mode === "fail" ? "failed" : "cancelled");
    await assert.rejects(action("release", pending), /pending/);
    await send("scenario");
  }
  assert.equal(aborted.length, 4);
  assert.equal(sent.length, 3);
});

test("reset cancels a held start without forwarding and invalidates its ID", async (t) => {
  const { read, action, send, sent, aborted } = await networkReview(t);
  await read("hold", "start-scenario");
  await send("scenario");
  const { pending } = await read("requests");
  await action("fixture", "reset", "resume");
  assert.deepEqual(aborted, ["scenario"]);
  assert.deepEqual(sent, []);
  await assert.rejects(action("release", pending), /pending/);
});

test("tab changes resume immediately after a hold expires", async (t) => {
  const { action, read, send } = await networkReview(t);
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  await read("hold", "start-scenario");
  await send("scenario");
  const { pending } = await read("requests");
  await assert.rejects(action("tab-new"), /Resolve the hold/);
  t.mock.timers.tick(120001);
  await assert.rejects(action("release", pending), /expired/);
  assert.deepEqual(await read("tab-new"), ["--raw", "tab-new"]);
});
