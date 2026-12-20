import { leave, storage } from "./recovery.mjs";
import { networkProgram } from "./network.mjs";
import { confirmationLink } from "./email.mjs";
import { readActionIds, writes } from "./writes.mjs";
import { initialReads } from "./initial-reads.mjs";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { serveBrowserActions } from "./control.mjs";
import { matchesPage, parseTicketPages } from "./scope.mjs";
import { fixtureCommand, fixtures, historyClock, verificationStarts } from "./fixtures.mjs";
import { parseInputs, inputProgram } from "./inputs.mjs";
import { observationProgram } from "./observation.mjs";

const commands = new Set([
  "goto",
  "click",
  "dblclick",
  "press",
  "fill",
  "type",
  "select",
  "check",
  "uncheck",
  "hover",
  "resize",
  "reload",
  "go-back",
  "go-forward",
  "tab-list",
  "tab-new",
  "tab-select",
  "tab-close",
  "snapshot",
  "find",
  "screenshot",
  "mousewheel",
  "set-reduced-motion",
  "clear-reduced-motion",
]);

function cliArguments(args, origin) {
  if (
    !Array.isArray(args) ||
    !commands.has(args[0]) ||
    args.some(
      (arg) =>
        typeof arg !== "string" ||
        (arg.startsWith("-") &&
          !/^-\d+$/.test(arg) &&
          !(args[0] === "snapshot" && arg === "--boxes") &&
          !(
            args[0] === "tab-new" &&
            /^--isolated-context=[a-zA-Z0-9_-]+$/.test(arg)
          )),
    )
  )
    throw new Error(
      "Use a listed Playwright CLI action and its supported arguments.",
    );
  if (["goto", "tab-new"].includes(args[0])) {
    const urls = args.slice(1).filter((arg) => !arg.startsWith("-"));
    if (!urls.length) return args;
    if (urls.length > 1) throw new Error("Expected a single local page.");
    const index = args.findIndex((arg, i) => i > 0 && !arg.startsWith("-"));
    const url = new URL(urls[0], origin);
    if (
      url.protocol !== "http:" ||
      url.origin !== origin ||
      url.username ||
      url.password
    )
      throw new Error("Use a local app path.");
    return args.with(index, url.href);
  }
  return args;
}

// The runner verifies the workspace, daemon and dead owner before calling this.
// Docker labels survive a crash even between create and receipt of the ID.
export async function recoverReview({ workspace, runId }, run) {
  const docker = (...args) => run("docker", args, { cwd: workspace, capture: true });
  const list = async () => (
    await docker("ps", "-aq", "--no-trunc", "--filter", "label=wyp.review=" + runId)
  ).trim().split(/\s+/).filter(Boolean);
  const containers = new Map();
  for (const id of await list()) {
    if (!/^[a-f0-9]{64}$/.test(id)) throw Error("Invalid review container ID.");
    const labels = JSON.parse(
      await docker("container", "inspect", "--format", "{{json .Config.Labels}}", id),
    );
    const role = labels?.["wyp.role"];
    if (
      labels?.["wyp.review"] !== runId ||
      labels["wyp.workspace"] !== workspace ||
      !["browser", "gateway"].includes(role) ||
      containers.has(role)
    ) throw Error("Cannot verify review container ownership.");
    containers.set(role, id);
  }
  for (const role of ["browser", "gateway"]) {
    const id = containers.get(role);
    if (id) await docker("rm", "--force", "--volumes", id);
  }
  if (containers.size && (await list()).length)
    throw Error("Review containers remain after cleanup.");
}

export function ticketReview(ticket, profile = "connected") {
  if (!["connected", "hosted", "sample"].includes(profile))
    throw Error("Use --profile connected, hosted or sample.");
  const pages = parseTicketPages(readFileSync(ticket, "utf8"));
  return async (target, env, { signal, run }) => {
    const { workspace } = target;
    const directory = join(workspace, "scripts/ticket-review");
    const manifest = JSON.parse(
      readFileSync(join(workspace, ".next/routes-manifest.json"), "utf8"),
    );
    const routes = [...manifest.staticRoutes, ...manifest.dynamicRoutes];
    const origins = [env.SUPABASE_TEST_APP_URL];
    if (profile !== "sample") origins.push(env.SUPABASE_TEST_URL);
    const policy = JSON.stringify({
      pages,
      routes,
      appOrigin: origins[0],
      apiOrigin: origins[1],
    });
    const docker = (args, options = {}) =>
      run("docker", args, { cwd: workspace, capture: true, signal, ...options });
    const containers = [];
    async function start(role, args) {
      signal?.throwIfAborted();
      // Acquire the exact ID before observing cancellation, so finally can reclaim it.
      const id = (
        await docker(
          [
            "create",
            "--init",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges",
            "--label",
            `wyp.review=${target.runId}`,
            "--label",
            `wyp.workspace=${workspace}`,
            "--label",
            `wyp.role=${role}`,
            ...args,
          ],
          { signal: undefined },
        )
      ).trim();
      containers.unshift(id);
      await docker(["start", id]);
      return id;
    }
    try {
      // A concurrent checkout can move a shared tag before container creation.
      const image = (await docker(["build", "--quiet", directory])).trim();
      if (!/^sha256:[a-f0-9]{64}$/.test(image))
        throw new Error("Expected a Docker image ID for the review browser.");
      const desktop = (
        await docker(["info", "--format", "{{.OperatingSystem}}"])
      ).includes("Docker Desktop");
      const gateway = await start("gateway", [
        "--network",
        desktop ? "bridge" : "host",
        "--volume",
        "/connections",
        "--volume",
        directory + ":/review:ro",
        "node:24-bookworm-slim",
        "node",
        "/review/gateway.mjs",
        desktop ? "host.docker.internal" : "127.0.0.1",
        policy,
      ]);
      const browser = await start("browser", [
        "--network",
        "none",
        "--volumes-from",
        gateway + ":ro",
        image,
        "node",
        "/review/loopback.mjs",
        ...origins.map((origin) => new URL(origin).port),
      ]);
      await interact({
        profile,
        browser,
        docker,
        target,
        env,
        pages,
        routes,
        signal,
        run,
      });
    } finally {
      // Remove the consumer first so Docker can release the gateway's anonymous volume.
      const errors = [];
      for (const id of containers) {
        try {
          await docker(["rm", "--force", "--volumes", id], {
            signal: undefined,
          });
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length)
        throw new AggregateError(
          errors,
          "Could not remove review containers: " + containers.join(", "),
        );
    }
  };
}

async function interact({
  profile,
  browser,
  docker,
  target,
  env,
  pages,
  routes,
  signal,
  run,
}) {
  const cli = (...args) => docker(["exec", browser, "playwright-cli", ...args]);
  const open = async (dated = false) => {
    let config = "/review/cli.config.json";
    if (dated || profile === "hosted") {
      const settings = JSON.parse(readFileSync(new URL("./cli.config.json", import.meta.url), "utf8"));
      if (dated) settings.browser.contextOptions.timezoneId = historyClock.timeZone;
      if (profile === "hosted") settings.browser.initScript.push("/review/challenge.js");
      config = "/tmp/profile.config.json";
      await saveState(config, JSON.stringify(settings));
    }
    return cli("open", "--browser=firefox", "--config=" + config);
  };
  await open();
  const accounts = new Set();
  const prepared = new Map();
  const secrets = new Set();
  let screenshot = 0;
  let held = [];
  let holdMayBeActive = false;
  const actionIds = readActionIds(target.workspace);
  // Killing docker exec can lose the result while Firefox still receives the
  // inputs. Drain the bounded command before releasing its holds on shutdown.
  const dispatch = (steps) =>
    docker(
      [
        "exec",
        browser,
        "playwright-cli",
        "--raw",
        "run-code",
        inputProgram(steps, held),
      ],
      { signal: undefined },
    );

  async function runNetwork(program) {
    const output = (await cli("--raw", "run-code", program)).trim();
    const result = JSON.parse(output);
    if (result.error) throw Error(result.error);
    holdMayBeActive = Boolean(result.armed || result.pending);
    return output;
  }

  async function saveState(file, state) {
    await docker(
      [
        "exec",
        "-i",
        browser,
        "sh",
        "-c",
        'umask 077 && cat > "$1"',
        "save-state",
        file,
      ],
      { input: state },
    );
  }

  const reads = initialReads(
    target.workspace,
    program => cli("--raw", "run-code", program),
    args => cliArguments(args, env.SUPABASE_TEST_APP_URL),
  );
  let previewId;
  const settings = {
    connected: "Connected local Supabase and local mail. Local support guidance. No challenge.",
    hosted: "Hosted-style local Supabase and local mail. Long test support address. Simulated challenge: choose Fail, Retry security check, then Pass.",
    sample: "Sample browser-local workspace. No backend, sign-in, fixture preparation, mail or challenge.",
  }[profile] + " Simulated YouTube. Start a new review to change profiles.";
  async function execute(args) {
    if (args.length === 1 && args[0] === "profile") return settings;
    if (profile === "sample" && ["sign-in", "fixture", "auth-fill", "mail-open"].includes(args[0]))
      throw Error("Connected commands are unavailable in the sample workspace.");
    if (args[0] === "playback") {
      const operation = args[1];
      if (operation === "saved" && args.length === 2) {
        if (!previewId) throw Error("Apply creator-preview first.");
        try {
          return await run(
            process.execPath,
            ["--import", "tsx", "scripts/ticket-review/prepare.ts", "timing", "creator-preview"],
            { cwd: target.workspace, env, signal, capture: true, input: previewId },
          );
        } catch {
          throw Error("Saved preview timing unavailable.");
        }
      }
      const controls = ["reject-autoplay", "fail-check", "delay-seek", "status", "reset", "release"];
      if (args.length !== 2 || !controls.includes(operation))
        throw Error("Use a listed playback operation.");
      const result = await cli("--raw", "run-code", `page => page.evaluate(
        op => window.YT?.simulation?.(op) ?? "Simulated playback unavailable",
        ${JSON.stringify(operation)})`);
      return JSON.parse(result);
    }
    if (["auth-fill", "mail-open"].includes(args[0])) {
      const account = prepared.get(args[1]);
      const recovery = account?.name === "auth-recovery";
      if ((!recovery && account?.name !== "auth-verification") ||
          args.length > (recovery || args[0] === "mail-open" ? 3 : 2))
        throw Error("Use a current authentication handle.");
      const resend = ["expired", "consumed", "resend"].includes(account.role);
      const destination = recovery ? "/reset-password" :
        verificationStarts[resend ? "scenario" : account.role];
      const origin = env.SUPABASE_TEST_APP_URL;
      if (args[0] === "auth-fill") {
        const { email, password, replacement } = account.actor;
        const forms = {
          login: ["/sign-in", { email, password }],
          new: ["/sign-in", { email, password: replacement }],
          request: ["/forgot-password", { email }],
          reset: ["/reset-password", { password: replacement, confirmPassword: replacement }],
          mismatch: ["/reset-password", { password: replacement, confirmPassword: password }],
        };
        const mode = args[2] ?? "login";
        if (!Object.hasOwn(forms, mode)) throw Error("Unknown form.");
        const [form, fields] = recovery ? forms[mode] : resend
          ? ["/check-email", { email }]
          : ["/sign-up", { email, password, confirmPassword: password }];
        if (!matchesPage(pages, routes, form) || (!recovery && !matchesPage(pages, routes, destination)))
          throw Error("Form outside ticket scope.");
        try {
          const filled = await cli("--raw", "run-code", `async page => {
            if (page.url().split(/[?#]/)[0] !== ${JSON.stringify(origin + form)}) return false;
            for (const [name, value] of Object.entries(${JSON.stringify(fields)}))
              await page.locator('input[name="' + name + '"]').fill(value);
            return true;
          }`);
          if (JSON.parse(filled) !== true) throw Error();
          return "Filled form. Submit explicitly.";
        } catch {
          throw Error("Open the form on " + form + " first.");
        }
      }
      if (![destination, "/auth/confirm", "/auth/confirm-email"].every(path => matchesPage(pages, routes, path)))
        throw Error("Mail outside ticket scope.");
      const kind = recovery ? "recovery" : "signup";
      if (args.length === 3 && !["example", "replay"].includes(args[2])) throw Error("Unknown mail option.");
      try {
        const link = args[2] === "example" ? account.actor.example :
          args[2] === "replay" ? account.lastLink : await run(
          process.execPath,
          ["--import", "tsx", "scripts/ticket-review/prepare.ts", "mail", account.name],
          { cwd: target.workspace, env, signal, capture: true,
            input: JSON.stringify({ email: account.actor.email, destination }) },
        );
        const url = confirmationLink(link, origin, kind, destination);
        if (!url) throw Error();
        secrets.add(url.searchParams.get("token_hash"));
        const opened = await cli("--raw", "run-code", `async page => {
          await page.goto(${JSON.stringify(url.href)});
          return true;
        }`);
        if (JSON.parse(opened) !== true) throw Error();
        account.lastLink = url.href;
        const token = url.searchParams.get("token_hash");
        account.deliveries ??= new Set();
        if (account.actor.example)
          account.deliveries.add(new URL(account.actor.example).searchParams.get("token_hash"));
        account.deliveries.add(token);
        const number = [...account.deliveries].indexOf(token) + 1;
        return `Opened local ${kind} mail for ${account.role}, delivery ${number}. Confirm explicitly.`;
      } catch {
        throw Error("No matching " + kind + " delivery.");
      }
    }
    const read = await reads.handle(args, holdMayBeActive);
    if (read) return read;
    if (args[0] === "fixture") {
      if (args[1] === "sign-in") {
        const account = prepared.get(args[2]);
        if (!account || args.length !== 3)
          throw Error("Unknown fixture account. Use a current accounts handle.");
        if (held.length || holdMayBeActive)
          throw Error("Release inputs and network holds before switching accounts.");
        try {
          const state = await run(
            process.execPath,
            ["--import", "tsx", "scripts/ticket-review/prepare.ts", "sign-in", account.name],
            {
              cwd: target.workspace, env, signal, capture: true,
              input: JSON.stringify(account.actor),
            },
          );
          await saveState("/tmp/fixture.json", state);
          await cli("state-load", "/tmp/fixture.json");
          return `Signed in as ${account.role}. Open or reload a ticket page.`;
        } catch {
          throw Error("Fixture sign-in failed.");
        }
      }
      const { action, name, start, steps, roles } = fixtureCommand(args);
      if (action === "list")
        return JSON.stringify(
          Object.fromEntries(
            Object.entries(fixtures).map(([name, entry]) => [
              name,
              entry.roles.join(", ") + " — " + entry.start + " — " + entry.steps,
            ]),
          ),
        );
      if (action === "apply" && !matchesPage(pages, routes, start))
        throw Error(start + " is not permitted by this ticket.");
      if (held.length) throw Error("Release held inputs before changing fixtures.");
      if (holdMayBeActive)
        await runNetwork(networkProgram(["network-reset"], env.SUPABASE_TEST_APP_URL));
      if (name === "creator-preview") previewId = undefined;
      for (const [handle, account] of prepared)
        if (account.name === name) prepared.delete(handle);
      // Drop all tabs, cached documents and isolated contexts before changing identity.
      await cli("close");
      await open(action === "apply" && name === "dated-history");
      try {
        const output = await run(
          process.execPath,
          ["--import", "tsx", "scripts/ticket-review/prepare.ts", action, name],
          { cwd: target.workspace, env, signal, capture: true },
        );
        if (action === "reset") return `Reset ${name}. Browser signed out.`;
        const { state, player, session, oldest, drafts, actors, moderation, history, scenarios, playlists, editor } = JSON.parse(output);
        const result = { name, player, roles, start, starts: [start], steps, session, oldest };
        if (name === "creator-catalogue") Object.assign(result, { scenarios, playlists });
        if (name === "creator-preview") {
          for (const { path } of [drafts.upload, drafts.youtube]) {
            if (
              !/^\/creator\/scenarios\/[\w-]+\/review$/.test(path) ||
              !matchesPage(pages, routes, path)
            )
              throw Error("Invalid review path.");
          }
          result.start = drafts.upload.path;
          result.starts = [drafts.upload.path, drafts.youtube.path];
          result.drafts = { upload: drafts.upload, youtube: drafts.youtube };
        }
        if (name === "playlist-editor") {
          const path = `/creator/playlists/${editor.id}`;
          if (!/^\/creator\/playlists\/[\w-]+$/.test(path) || !matchesPage(pages, routes, path))
            throw Error("Invalid Playlist path.");
          result.start = path;
          result.starts = [path];
          result.editor = editor;
        }
        if (name === "operator-reports") {
          const path = `/library/${moderation.fresh.scenarioId}`;
          if (!/^\/library\/[\w-]+$/.test(path) || !matchesPage(pages, routes, path))
            throw Error("Invalid preview path.");
          result.start = path;
          result.starts = [path];
          result.moderation = moderation;
        }
        if (name === "auth-verification") {
          result.destinations = Object.fromEntries(
            Object.entries(verificationStarts).filter(([, path]) =>
              matchesPage(pages, routes, path.split("?")[0])),
          );
          result.starts = Object.values(result.destinations);
        } else if (name !== "auth-recovery") {
          const file = "/tmp/fixture.json";
          await saveState(file, JSON.stringify(state));
          await cli("state-load", file);
        }
        if (name === "dated-history") {
          const zone = await cli("--raw", "run-code", `async page => {
            await page.clock.setFixedTime(${Date.parse(history.reference)});
            return page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
          }`);
          if (!zone.includes(history.timeZone)) throw Error("Could not set review time zone.");
          result.history = history;
        }
        result.accounts = {};
        for (const role of roles) {
          const actor = actors?.[role];
          if (!actor) continue;
          if (name === "auth-verification" || name === "auth-recovery") {
            secrets.add(actor.email);
            secrets.add(actor.password);
            if (actor.replacement) secrets.add(actor.replacement);
          }
          const handle = "fixture." + crypto.randomUUID();
          prepared.set(handle, { name, role, actor });
          result.accounts[role] = handle;
        }
        if (name === "creator-preview") previewId = drafts.youtube.id;
        return JSON.stringify(result);
      } catch {
        throw Error(
          "Fixture preparation failed. Reset or reapply the named fixture.",
        );
      }
    }
    const origin = env.SUPABASE_TEST_APP_URL;
    if (args[0] === "leave") return leave(cli, args, origin);
    if (args[0] === "storage") return storage(cli, args);
    const changesTab = args[0].startsWith("tab-") && args[0] !== "tab-list";
    // The daemon can expire a hold between launcher commands.
    if (holdMayBeActive && changesTab) {
      await runNetwork(networkProgram(["requests"], origin, false, actionIds));
      if (holdMayBeActive)
        throw Error(
          "Resolve the hold or use network-reset before changing tabs.",
        );
    }
    const network = networkProgram(args, origin, holdMayBeActive, actionIds);
    if (network) {
      if (args[0] === "hold") holdMayBeActive = true;
      return runNetwork(network);
    }
    const program = observationProgram(args);
    if (program) return (await cli("--raw", "run-code", program)).trim();
    const steps = parseInputs(args);
    if (steps) {
      const output = await dispatch(steps);
      const result = JSON.parse(output);
      held = result.held;
      return JSON.stringify(result);
    }
    if (held.length && args[0].startsWith("tab-"))
      throw new Error("Release held inputs before changing tabs.");
    if (args[0] === "sign-in") {
      const account = args[1] ?? "learner";
      if (args.length > 2 || !/^[a-zA-Z0-9_-]{1,40}$/.test(account))
        throw new Error("Use sign-in with an optional account name.");
      const file = "/tmp/review-user-" + account + ".json";
      if (!accounts.has(account)) {
        const state = await run(
          process.execPath,
          ["--import", "tsx", "scripts/ticket-review/sign-in.ts", account],
          { cwd: target.workspace, env, signal, capture: true },
        );
        await saveState(file, state);
        accounts.add(account);
      }
      await cli("state-load", file);
      return `Signed in as ${account}. Open or reload a ticket page.`;
    }
    const browserArgs = cliArguments(args, origin);
    if (browserArgs[0] === "screenshot") {
      if (secrets.size) {
        const exposed = await cli("--raw", "run-code", `async page =>
          page.locator('input[name="password"][type="text"]:visible, input[name="confirmPassword"][type="text"]:visible').count()`);
        if (JSON.parse(exposed) !== 0) throw Error("Hide passwords before taking a screenshot.");
      }
      await cli(...browserArgs, "--filename=/tmp/review.png");
      const folder = join(
        target.sourceRoot,
        "test-results",
        "review-" + target.runId,
      );
      mkdirSync(folder, { recursive: true });
      const destination = join(folder, `screenshot-${++screenshot}.png`);
      await docker(["cp", browser + ":/tmp/review.png", destination]);
      return destination;
    }
    return (await cli("--raw", ...browserArgs)).trim();
  }

  try {
    function redact(output) {
      let safe = output.replace(/https?:\/\/[^\s"']+\/auth\/confirm(?:-email)?\?[^\s"']+/g, "[verification link]");
      for (const value of secrets) {
        if (value) safe = safe.replaceAll(value, "[redacted]");
      }
      return safe;
    }
    async function dispatchReview(args) {
      try {
        return redact(await execute(args));
      } catch (error) {
        throw Error(redact(error.message));
      }
    }
    await serveBrowserActions(target, signal, dispatchReview, () => {
      console.log("Review profile:", settings);
      console.log("Review ready. Allowed pages:", pages.join(", "));
      console.log(
        "Use the playwright-cli skill. Run each action from this checkout:",
      );
      console.log(
        `node scripts/playwright-ticket.mjs ${target.runId} <action> [arguments...]`,
      );
      console.log(
        "Commands:",
        [...commands, "profile", "sign-in", "fixture", "auth-fill", "mail-open", "playback", "done"].join(", "),
      );
      console.log(
        "playback reject-autoplay before Start Scenario | playback fail-check before checking a new YouTube URL | playback delay-seek before a single timing step. Simulated YouTube only, next matching operation in this document, one at a time for 120 s. playback status | playback release settles a pending seek | playback reset cancels. Transport changes cancel pending seeks. Reload, fixture reset and teardown clear controls. playback saved reads the creator-preview YouTube draft timing from local storage on the server.",
      );
      console.log(
        "storage hold | deny in New scenario simulates one delayed or denied browser save for this creator in this tab. Edit once. storage status | release | reset. A later edit supersedes a pending save. Reset, 120 s expiry, leaving, fixture changes and teardown cancel without writing.",
        "leave dismiss | leave accept immediately reloads this saved Scenario or Playlist editor (8 s timeout). Handles only this reload's native leave prompt. Check prompt (absent, dismissed, accepted or failed) and navigation, then snapshot.",
        "fixture list | fixture apply NAME | fixture reset NAME. Writes disposable Supabase data. Cancels holds and closes all tabs. Release inputs first. Use goto with the reported start path. On failure reset or reapply.",
      );
      console.log(
        "auth-fill HANDLE [request|mismatch|reset|new] fills only. Submit explicitly. Hide passwords before screenshots. mail-open HANDLE opens current local mail. Add example for the prepared expired or consumed link, replay for the last opened link. Numbers identify distinct deliveries seen per handle.",
      );
      console.log(
        "fixture sign-in HANDLE uses accounts from apply. For a separate device run tab-new --isolated-context=device2 first. Use tab-select to return. Reset or reapply expires that fixture's handles.",
      );
      console.log(
        "lose-reply ID forwards a held Scenario or Playlist create/save once. Check requests for lost-reply (HTTP success withheld), server-rejected (response delivered) or forward-failed (no confirmed response). Check Studio before retry and reload after retry.",
        "One-shot submission controls: hold start-playlist | hold " + writes.join(" | hold ") + ". Use hydrated forms. A failed hold aborts before dispatch. Check requests for HTTP server-rejected and inspect the page for form errors.",
      );
      console.log(
        "requests starts/lists 256 local requests | hold start-scenario | hold scenario-row | hold playlist-row (with search query) | click ref then requests for pending ID | release ID | fail ID | network-reset. One hold per context, 120 s from arming. Resolve before switching tabs. Reset, expiry and shutdown cancel. Stale IDs rejected.",
      );
      console.log(
        "hold library-initial | library-playlists-initial | creator-initial | creator-playlists-initial | preferences-initial, then goto the corresponding page. requests shows a pending ID only at the server read. hold <list>-refresh or <list>-continuation [filtered|unfiltered] for library-players, library-scenarios, library-playlists, creator-scenarios, creator-playlists. Same release, fail and reset commands and 120 s limit.",
      );
      console.log(
        "measure | observe-start with 1–6 refs (e2 e3:media or e3:media2). observe-summary | observe-stop. Up to 30 s, 3600 frames, 256 events. Check gaps and lost targets. focus | wait-for ref visible|hidden|stable [1–5000 ms].",
        "observe-start preview e2 before opening a card. Compare appearance, settled and backdropFilter. Missing samples or unsupported filters are inconclusive. observe-stop before repeating. measure e3:date on a History entry or its Review/Resume link.",
        "text-zoom [200|100] reports or scales computed HTML font sizes in this document. Verify selected fonts with measure. Restore with 100, reload or end review. Reapply after navigation. Excludes frames, shadow DOM and pseudo-elements.",
      );
      console.log(
        "console-start | console-stop | trace-start | trace-stop. Metadata only, 30 s or 512 events. Raw traces risk authentication leaks. Stop on the same tab before closing.",
      );
      console.log(
        "mousemove x y | mousedown/up [left|middle|right] (mousedown, mouseup) | drag x y endX endY | mousewheel dx dy | keydown/keyup key | tap x y (emulated touch) | swipe x y endX endY (simulated DOM touch) | wait ms",
      );
      console.log(
        'sequence \'[["mousemove",100,250],["wait",50],["mousemove",100,11]]\' accepts these inputs and press key. Max 32 steps, 2000 ms per wait, 5000 ms total waits, 10 s dispatch cutoff, 256 events. Invalid sequences do nothing. Failed steps stop and release inputs. See README for keys and timing.',
      );
    });
  } finally {
    reads.close();
    try {
      if (holdMayBeActive) {
        const reset = networkProgram(
          ["network-reset"],
          env.SUPABASE_TEST_APP_URL,
        );
        const output = await docker(
          ["exec", browser, "playwright-cli", "--raw", "run-code", reset],
          { signal: undefined },
        );
        console.log("Network cleanup", JSON.parse(output).cancellation);
      }
    } finally {
      if (held.length) await dispatch(held.slice().reverse());
    }
  }
}
