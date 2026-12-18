import { checkInformationHover } from "./information-hover.mjs";
import { checkInformationLayout, desktopPanel } from "./information-layout.mjs";
import { checkHeader } from "./header.mjs";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";

import { findButtons, startSessionFixture } from "./chrome.mjs";

function installSmokeFixture() {
  if (location.pathname !== "/playback-verification") return;
  window.scrollToHitTarget = (element) => {
    element.scrollIntoView({ behavior: "instant", block: "center" });
    const rect = element.getBoundingClientRect();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    return element.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
  };
  const fetchOriginal = window.fetch;
  window.answerRequests = 0;
  document.addEventListener(
    "play",
    ({ target }) => {
      if (target instanceof HTMLVideoElement)
        window.firstPlaybackTime ??= target.currentTime;
    },
    true,
  );
  if (new URLSearchParams(location.search).has("fresh")) {
    window.entrance = [];
    let startTime;
    requestAnimationFrame(function sample(now) {
      const surface = document.querySelector(".scenario-backdrop");
      const control = findButton("Start Scenario");
      if (!surface?.offsetHeight || !control) {
        if (!window.entrance.length) requestAnimationFrame(sample);
        return;
      }
      const box = surface.getBoundingClientRect();
      const button = control.getBoundingClientRect();
      const scale = box.width / surface.offsetWidth;
      // The first paint can precede Chrome starting the animation clock.
      if (
        startTime === undefined ||
        (now - startTime < 100 && Math.abs(scale - 0.4) < 0.002)
      )
        startTime = now;
      const elapsed = now - startTime;
      const style = getComputedStyle(control);
      const matrix = new DOMMatrix(style.transform);
      window.entrance.push({
        elapsed,
        // Metadata can switch the reserved frame from landscape to portrait.
        scale,
        fullWidth: surface.offsetWidth,
        fullHeight: surface.offsetHeight,
        center: box.x + box.width / 2,
        top: box.y,
        height: box.height,
        buttonWidth: matrix.b === 0 ? button.width : control.offsetWidth,
        angle: (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI,
        // The transformed center should trace an arc about the bottom midpoint.
        pivotError: Math.abs(
          button.x +
            button.width / 2 -
            box.x -
            box.width / 2 -
            (matrix.b * control.offsetHeight) / 2,
        ),
        opacity: Number(style.opacity),
        heading: document.querySelector("h1").getBoundingClientRect().y,
        situationGap:
          document.querySelector(".scenario-situation").getBoundingClientRect()
            .y - box.bottom,
      });
      requestAnimationFrame(sample);
    });
  }
  window.panelMotion = [];
  document.addEventListener("animationstart", ({ target }) => {
    if (!target.querySelector(".decision-panel")) return;
    const effect = target.getAnimations()[0]?.effect;
    if (effect)
      window.panelMotion.push({
        duration: effect.getTiming().duration,
        frames: effect.getKeyframes(),
      });
  });
  window.fetch = async (input, init) => {
    const path = String(input);
    if (
      path === "/api/sessions" &&
      init?.method === "POST" &&
      window.failStart
    ) {
      const code = window.failStart;
      window.failStart = null;
      await new Promise((resolve) => {
        window.releaseFailure = resolve;
      });
      window.releaseFailure = null;
      if (code === "offline") throw new Error("Connection interrupted");
      const { session } = JSON.parse(
        document.querySelector("#verification-data").textContent,
      );
      const activeSession = { ...session, answeredCount: 0, totalCount: 1 };
      return Response.json(
        {
          error: {
            code,
            message: "Start interrupted",
            details: { activeSession },
          },
        },
        { status: 409 },
      );
    }
    if (new URLSearchParams(location.search).has("lateMetadata")) {
      if (path === "/api/sessions" && init?.method === "POST")
        await new Promise((resolve) => {
          window.releaseStart = resolve;
        });
      if (
        path === "/api/media/playback" &&
        JSON.parse(init.body).kind === "library-scenario"
      ) {
        await new Promise((resolve) => {
          window.metadataRequest = init.signal;
          window.releaseMetadata = resolve;
        });
      }
    }
    // Returning to the fixture tab rechecks the guest account.
    if (path === "/api/account")
      return Response.json(
        { error: { code: "AUTH_REQUIRED", message: "Sign in required." } },
        { status: 401 },
      );
    if (
      path.startsWith("/api/sessions/") &&
      (!init?.method || init.method === "GET")
    ) {
      const { session } = JSON.parse(
        document.querySelector("#verification-data").textContent,
      );
      if (window.failRead) {
        window.failRead = false;
        throw new Error("Connection interrupted");
      }
      return Response.json(window.fixtureSession ?? session);
    }
    if (!path.endsWith("/answer") && !path.endsWith("/api/media/playback"))
      return fetchOriginal(input, init);
    const { review, answers, assetId } = JSON.parse(
      document.querySelector("#verification-data").textContent,
    );
    if (path.endsWith("/answer")) {
      if (window.failSave) {
        window.failSave = false;
        window.failRead = true;
        throw new Error("Connection interrupted");
      }
      window.answerRequests++;
      if (window.holdSave) {
        await new Promise((resolve) => {
          window.releaseSave = resolve;
        });
      }
      review.items[0].answer.result = answers.find(
        (answer) => answer.selectedOptionId === JSON.parse(init.body).optionId,
      );
      window.fixtureSession = review;
      return Response.json({ session: review, replayed: false });
    }
    const expiresAt = new Date(Date.now() + 1000 * 60 * 30).toISOString();
    const url =
      location.origin +
      "/storage/v1/object/sign/creator-vods/" +
      (new URLSearchParams(location.search).has("portrait")
        ? "portrait/"
        : "") +
      assetId +
      "/source.mp4?token=fixture";
    return Response.json({ assetId, url, expiresAt });
  };
  window.YT = {
    Player: class {
      constructor(element, { events }) {
        this.events = events;
        this.frame = document.createElement("iframe");
        element.replaceWith(this.frame);
        window.fixturePlayer = this;
        queueMicrotask(() => events.onReady({ target: this }));
      }
      cueVideoById(bounds) {
        this.bounds = bounds;
        this.time = bounds.startSeconds;
        this.update(5);
      }
      loadVideoById(bounds) {
        this.bounds = bounds;
        this.time = bounds.startSeconds;
        this.playVideo();
      }
      playVideo() {
        if (window.blockFirstPlay) {
          window.blockFirstPlay = false;
          this.events.onAutoplayBlocked({ target: this });
          return;
        }
        window.firstPlaybackTime ??= this.time;
        // Setup hides the provider thumbnail until PLAYING confirms the
        // opening mark. Check the rendered picture after that event.
        this.update(1);
        requestAnimationFrame(() => {
          if (getComputedStyle(this.frame).visibility !== "visible")
            window.playedHiddenEmbed = true;
        });
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
          this.time = this.bounds.endSeconds;
          this.update(1);
        }, 450);
      }
      pauseVideo() {
        clearTimeout(this.timer);
        this.update(2);
      }
      seekTo(time) {
        this.time = time;
      }
      getCurrentTime() {
        return this.time;
      }
      getPlayerState() {
        return this.state;
      }
      getIframe() {
        return this.frame;
      }
      getDuration() {
        return 100000;
      }
      destroy() {
        clearTimeout(this.timer);
        this.frame.remove();
      }
      update(data) {
        this.state = data;
        this.events.onStateChange({ target: this, data });
      }
    },
  };
}

function checkEntrance(frames, reducedMotion) {
  const expansion = 600;
  const fade = 300;
  const tolerance = 60; // Allow a few frames for the animation to start and paint.
  const final = frames.at(-1);
  for (const frame of frames) {
    for (const key of [
      "center",
      "top",
      "buttonWidth",
      "heading",
      "situationGap",
    ])
      assert(
        Math.abs(frame[key] - final[key]) < 1,
        key + " moved at " + frame.elapsed,
      );
    assert(
      Math.abs(frame.height - frame.fullHeight) < 1,
      "Full preview height",
    );
    assert(frame.pivotError < 0.5, "Start pivots around bottom center");
    const phase = (frame.elapsed - expansion - fade) % 3000;
    if (
      reducedMotion ||
      phase < -tolerance ||
      (phase > 1000 + tolerance && phase < 3000 - tolerance)
    )
      assert.equal(frame.angle, 0, "Start stays upright outside the shake");
    if (reducedMotion || frame.elapsed >= expansion + tolerance)
      assert(
        Math.abs(frame.scale - 1) * frame.fullWidth < 1,
        "Full preview width",
      );
    if (reducedMotion || frame.elapsed >= expansion + fade + tolerance)
      assert.equal(frame.opacity, 1, "Start Scenario visible");
    else if (frame.elapsed < expansion - tolerance)
      assert.equal(frame.opacity, 0, "Start Scenario hidden during expansion");
  }
  if (reducedMotion) return;
  for (
    let start = expansion + fade;
    start + 1000 <= final.elapsed;
    start += 3000
  ) {
    const shake = frames.filter(
      ({ elapsed }) => elapsed >= start && elapsed < start + 1000,
    );
    const moving = shake.filter(({ angle }) => Math.abs(angle) > 0.25);
    assert(
      moving[0]?.elapsed < start + tolerance &&
        moving.at(-1)?.elapsed > start + 1000 - 2 * tolerance,
      "Shake spans one second at " + start,
    );
    const peaks = [];
    for (const { angle } of moving) {
      if (Math.sign(angle) !== Math.sign(peaks.at(-1))) peaks.push(angle);
      else if (Math.abs(angle) > Math.abs(peaks.at(-1)))
        peaks[peaks.length - 1] = angle;
    }
    assert.equal(peaks.length, 8, "Four oscillations at " + start);
    for (const peak of [Math.max(...peaks), -Math.min(...peaks)])
      assert(peak > 4.5 && peak <= 5.01, "Shake reaches five degrees each way");
    assert(Math.abs(peaks.at(-1)) < 3, "Shake tapers off");
  }
  const near = (ms) => {
    const frame = frames.find(({ elapsed }) => Math.abs(elapsed - ms) < 35);
    assert(frame, "Missing preview frame near " + ms);
    return frame;
  };
  assert(Math.abs(frames[0].scale - 0.4) < 0.02, "Starts at 40% width");
  const halfway = near(expansion / 2).scale;
  assert(halfway > 0.71 && halfway < 0.86, "Expansion eases out");
  const opacity = near(expansion + fade / 2).opacity;
  assert(opacity > 0 && opacity < 1, "Start Scenario fades in");
}

const entryDuration = 220;
const exitDuration = 160;
const bootstrap =
  findButtons + startSessionFixture + `(${installSmokeFixture.toString()})();`;
export async function checkPlaybackSmoke(
  { send, evaluate, until, navigate, click, key },
  origin,
  openTab,
) {
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: bootstrap,
  });
  const context = `document.body.innerText.includes(
    JSON.parse(document.querySelector("#verification-data").textContent).session.items[0].challenge.context
  )`;
  const grid =
    "document.querySelector('[aria-label=\"Scenario information\"]')";
  const closed = `!${grid}?.querySelector('[aria-expanded="true"]')`;
  async function exitFullscreenWithCard() {
    await click("Source");
    await until("findButton('Source').ariaPressed === 'true'", "Source pinned");
    await key("Tab", 9);
    assert(
      await evaluate(
        `document.getElementById(findButton("Source").getAttribute("aria-controls")).contains(document.activeElement)`,
      ),
    );
    // A browser can consume Escape without sending a keydown to the page.
    await evaluate("void document.exitFullscreen()");
    await until(
      "!document.fullscreenElement && !!findButton('Fullscreen')",
      "Browser exited fullscreen",
    );
    assert(
      await evaluate(
        `${closed} && document.activeElement === findButton('Source')`,
      ),
      "Browser exit closes Source and returns focus",
    );
  }
  async function startPendingPreview() {
    await until(
      '!!scrollToHitTarget(findButton("Situation"))',
      "Situation reachable for hover",
    );
    const point = await evaluate('scrollToHitTarget(findButton("Situation"))');
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await delay(70);
    assert(
      await evaluate(
        `findButton("Situation").querySelector("[role=presentation]").getBoundingClientRect().width > 0 && ${closed}`,
      ),
      "Preview is pending",
    );
  }
  async function checkInformation(source, sparse) {
    assert.equal(await evaluate(context), false);
    assert(await evaluate(closed));
    assert.deepEqual(
      await evaluate(
        `[...${grid}.querySelectorAll('button')].map(b => b.textContent)`,
      ),
      sparse
        ? ["Situation", "Known facts", "Source"]
        : ["Situation", "Known facts", "Unknowns", "Source"],
    );
    if (sparse) return;
    const card =
      "document.querySelector('[aria-expanded=true][aria-controls]')";
    const content = `document.getElementById(${card}.getAttribute('aria-controls'))`;
    await click("Situation");
    const situation = await evaluate(content + ".innerText");
    assert.match(situation, /Bind, attacking/);
    assert.match(situation, /Linked follow-up/);
    await click("Known facts");
    assert.match(await evaluate(content + ".innerText"), /five players alive/);
    assert.doesNotMatch(await evaluate(content + ".innerText"), /Exact enemy/);
    for (const name of ["Unknowns", "Source"]) {
      await key("Tab", 9);
      assert(
        await evaluate(`document.activeElement === findButton("${name}")`),
      );
    }
    await key("Tab", 9);
    assert(
      await evaluate(`document.activeElement === ${content}`),
      "Tab reaches Known facts",
    );
    await key("End", 35);
    await until(
      `((node) => node.scrollTop > 0 && node.scrollTop + node.clientHeight >= node.scrollHeight - 1)(${content})`,
      "End reaches last fact",
    );
    await key("Escape", 27);
    assert(
      await evaluate("document.activeElement === findButton('Known facts')"),
    );
    await click("Unknowns");
    assert.match(await evaluate(content + ".innerText"), /Exact enemy/);
    assert.doesNotMatch(
      await evaluate(content + ".innerText"),
      /five players alive/,
    );
    await click("Unknowns");
    assert(await evaluate(closed));
    await key("Tab", 9);
    assert(await evaluate("document.activeElement === findButton('Source')"));
    await key(" ", 32);
    const credit = await evaluate(content + ".innerText");
    assert.match(credit, /TenZ · Clove · Bind/);
    assert.match(credit, /Round 11 · 7–3 · Attacking/);
    assert.match(credit, /Source: TenZ/);
    if (source === "youtube") {
      assert.match(credit, /Ranked player recording/);
      assert.match(credit, /Opening the source can reveal the outcome/);
      await key("Tab", 9);
      assert.equal(
        await evaluate("document.activeElement.href"),
        "https://www.youtube.com/watch?v=_yPrykaB2nE",
      );
    } else {
      assert.match(credit, /Creator-supplied recording/);
      assert(await evaluate(`!${content}.querySelector("a")`));
    }
    await key("Escape", 27);
    assert(
      await evaluate(
        closed + " && document.activeElement === findButton('Source')",
      ),
    );
    await key("Enter", 13);
    assert(await evaluate(`!!${card}`));
    await key("Escape", 27);
    for (const reduced of [true, false]) {
      await emulateMotion(reduced);
      await checkInformationHover(
        { send, evaluate, until, click, key },
        reduced,
      );
    }
  }
  async function clickLockIn() {
    await until(
      `(() => {
          const button = findButton("Lock in your call");
          return !button.disabled && !!window.scrollToHitTarget(button);
        })()`,
      "Lock-in action reachable",
    );
    await click("Lock in your call");
  }
  async function emulateMotion(reducedMotion) {
    await send("Emulation.setEmulatedMedia", {
      features: [
        {
          name: "prefers-reduced-motion",
          value: reducedMotion ? "reduce" : "no-preference",
        },
      ],
    });
  }
  async function openPreview(
    url,
    { width, height = 720, reducedMotion, portrait, lateMetadata },
  ) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await emulateMotion(reducedMotion);
    await navigate(
      url +
        "&fresh=" +
        crypto.randomUUID() +
        (portrait ? "&portrait=1" : "") +
        (lateMetadata ? "&lateMetadata=1" : ""),
    );
  }
  const header = 'document.querySelector("header").getBoundingClientRect()';
  await openPreview(origin + "/playback-verification?source=upload", {
    width: 390,
    height: 900,
    portrait: true,
  });
  await until(
    `document.readyState === "complete" && window.entrance?.at(-1)?.opacity === 1 &&
      document.querySelector(".scenario-backdrop").offsetHeight > document.querySelector(".scenario-backdrop").offsetWidth`,
    "Portrait preview ready",
  );
  async function interruptStart(code) {
    await evaluate("window.failStart = " + JSON.stringify(code));
    await click("Start Scenario");
    await until(
      "!!window.releaseFailure && " + header + ".bottom <= 0",
      "Hidden during request",
    );
    await evaluate("window.releaseFailure()");
    await until(header + ".top === 0", "Navigation restored on " + code);
  }
  await interruptStart("SESSION_LIMIT_REACHED");
  await until(
    'document.querySelector("dialog:modal:focus-within") && findButton("Continue") && !!findButton("Continue and do not warn me again")',
    "Replacement warning holds focus and offers both choices",
  );
  await key("Escape", 27);
  await until('!document.querySelector("dialog[open]")', "Warning dismissed");
  assert.equal(await evaluate(header + ".top"), 0);
  await interruptStart("ACTIVE_SESSION_EXISTS");
  await until(
    'findButton("End current session") && document.body.innerText.includes("Resume current session")',
    "Conflict offers resume or end",
  );
  await click("Cancel");
  await interruptStart("offline");
  await until(
    "findButton('Retry starting scenario') && " + header + ".top === 0",
    "Navigation restored with retry",
  );

  await click("Retry starting scenario");
  await until(
    header + ".bottom <= 0 && !!findButton('Lock in your call')",
    "Retry opens player",
  );
  await until(
    '!document.querySelector(".scenario-panel")?.getAnimations().some(a => a.playState === "running")',
    "Decision panel settled",
  );
  await evaluate("window.scrollTo({top: 0, behavior: 'instant'})");
  await until("scrollY === 0", "Player at the top");
  const pictureTop =
    'document.querySelector(".scenario-player video").getBoundingClientRect().top';
  const beforeReveal = await evaluate(pictureTop);
  await send("Input.dispatchMouseEvent", {
    type: "mouseWheel",
    x: 30,
    y: 300,
    deltaX: 0,
    deltaY: -5,
  });
  await until(header + ".top === 0", "Wheel at the top reveals navigation");
  assert.equal(await evaluate(pictureTop), beforeReveal);

  await checkHeader({ send, evaluate, until, key }, (options) =>
    openPreview(origin + "/playback-verification?source=upload", options),
  );
  for (const source of ["upload", "youtube"]) {
    const play = source === "upload" ? "Play" : "Play setup";
    const url = origin + "/playback-verification?source=" + source;
    for (const { width, blocked, portrait, lateMetadata, reducedMotion } of [
      { width: 390 },
      { width: 1440 },
      ...(source === "upload"
        ? [
            { width: 390, portrait: true },
            { width: 1440, portrait: true },
            { width: 390, portrait: true, lateMetadata: true },
          ]
        : []),
      { width: 390, blocked: true, reducedMotion: true },
      { width: 1440, reducedMotion: true },
    ]) {
      await openPreview(url, { width, reducedMotion, portrait, lateMetadata });
      // Sample two full cycles on mobile and take measurements in the following rest.
      const sampleUntil = width === 390 && !portrait ? 8100 : 2200;
      await until(
        `document.readyState === 'complete' && findButton('Start Scenario') && window.entrance?.at(-1)?.elapsed >= ${sampleUntil}`,
        "Fresh Scenario ready",
        12000,
      );
      if (lateMetadata) {
        await until(
          "!!window.releaseMetadata",
          "Backdrop metadata request pending",
        );
      } else if (portrait) {
        await until(
          "document.querySelector('.scenario-backdrop').offsetHeight > document.querySelector('.scenario-backdrop').offsetWidth",
          "Portrait Backdrop matches the recording",
        );
      }
      checkEntrance(await evaluate("window.entrance"), reducedMotion);
      assert.equal(await evaluate(header + ".top"), 0);
      const headerHeight = await evaluate(header + ".height");
      const backdrop = await evaluate(`(() => {
        const button = findButton("Start Scenario").getBoundingClientRect();
        const box = document.querySelector(".scenario-backdrop").getBoundingClientRect();
        return {
          centered: Math.abs(button.x + button.width/2 - box.x - box.width/2) < 1 &&
            Math.abs(button.y + button.height/2 - box.y - box.height/2) < 1,
          bounds: [box.x, box.y + scrollY, box.width, box.height].map(Math.round),
        };
      })()`);
      assert(backdrop.centered, JSON.stringify(backdrop));
      if (lateMetadata)
        assert(
          backdrop.bounds[2] > backdrop.bounds[3],
          "Landscape fallback before Start",
        );
      assert.equal(
        await evaluate(
          "!!document.querySelector('.scenario-player :is(video, iframe)')",
        ),
        false,
      );
      assert.equal(await evaluate("window.startRequests"), 0);
      await until(
        "!!window.scrollToHitTarget(findButton('Start Scenario'))",
        "Start Scenario reachable",
      );
      if (blocked)
        await evaluate(`(() => {
          window.blockFirstPlay = true;
          const play = HTMLMediaElement.prototype.play;
          HTMLMediaElement.prototype.play = function () {
            if (window.blockFirstPlay) {
              window.blockFirstPlay = false;
              return Promise.reject(new DOMException("Playback blocked", "NotAllowedError"));
            }
            return play.call(this);
          };
        })()`);
      if (lateMetadata) {
        await evaluate(`(() => {
          document.querySelector("h1").focus();
          const style = getComputedStyle(findButton("Start Scenario"));
          window.unfocusedShadow = style.boxShadow;
        })()`);
        await key("Tab", 9);
        await until(
          `(() => {
            const start = findButton("Start Scenario");
            const style = getComputedStyle(start);
            const ring = parseFloat(style.outlineWidth) > 0 ||
              (style.boxShadow !== "none" && style.boxShadow !== window.unfocusedShadow);
            return start.matches(":focus-visible") && ring &&
              Math.abs(new DOMMatrix(style.transform).b) > 0.05;
          })()`,
          "Keyboard focus visible during shake",
        );
        await key("Enter", 13);
        await until("!!window.releaseStart", "Start request pending", 300);
        await until(
          'findButton("Opening…") && new DOMMatrix(getComputedStyle(findButton("Opening…")).transform).b === 0',
          "Start stops shaking while the request is pending",
          300,
        );
        await until(
          header + ".bottom <= 0",
          "Keyboard Start hides navigation while pending",
        );
        await evaluate("window.scrollTo({top: 0, behavior: 'instant'})");
        for (const [type, y] of [
          ["touchStart", 300],
          ["touchMove", 350],
          ["touchEnd", null],
        ]) {
          await send("Input.dispatchTouchEvent", {
            type,
            touchPoints: y ? [{ x: 40, y }] : [],
          });
        }
        await until(
          header + ".top === 0",
          "Swipe down reveals navigation during loading",
        );
        await evaluate("window.releaseMetadata()");
        await until(
          "window.metadataRequest.aborted",
          "Backdrop metadata request settled",
        );
        await evaluate("window.releaseStart()");
      } else {
        await click("Start Scenario");
      }
      if (blocked) {
        await until(
          "window.blockFirstPlay === false && findButton('Play setup') && !findButton('Play setup').disabled",
          "Play setup after blocked playback",
        );
        assert.equal(await evaluate("window.startRequests"), 1);
        await click("Play setup");
      }

      await until(
        "!!findButton('Lock in your call')",
        "One press reaches the Decision Point",
      );
      await until(
        "document.querySelector('#verification-data').dataset.active === 'true'",
        "Scenario refresh finds the active attempt",
      );
      const picture = await evaluate(`(() => {
        const box = document.querySelector(".scenario-player :is(video, iframe)").getBoundingClientRect();
        return [box.x, box.y + scrollY, box.width, box.height].map(Math.round);
      })()`);
      if (lateMetadata) assert.equal(await evaluate(header + ".top"), 0);
      else
        assert(
          await evaluate(header + ".bottom <= 0"),
          "Header hidden after Start",
        );
      const [left, top, widthBefore, heightBefore] = backdrop.bounds;
      assert.deepEqual(picture, [
        left,
        top - headerHeight,
        widthBefore,
        heightBefore,
      ]);
      const times = await evaluate(`(() => {
        const { setup } = JSON.parse(document.querySelector("#verification-data").textContent);
        const video = document.querySelector(".scenario-player video");
        return { start: setup.startSeconds, end: setup.endSeconds, played: window.firstPlaybackTime,
          paused: video ? video.paused : fixturePlayer.getPlayerState() === 2,
          stopped: video ? video.currentTime : fixturePlayer.getCurrentTime() };
      })()`);
      assert(
        times.paused && Math.abs(times.stopped - times.end) < 0.4,
        JSON.stringify(times),
      );
      assert(Math.abs(times.played - times.start) < 0.2, JSON.stringify(times));
      assert.equal(await evaluate("window.startRequests"), 1);
      if (portrait) {
        await until(
          `!document.querySelector(".scenario-panel")?.getAnimations().some(a => a.playState === "running") &&
            !!window.scrollToHitTarget(findButton("Fullscreen"))`,
          "Portrait fullscreen control reachable",
        );
        await click("Fullscreen");
        await until(
          "!!document.fullscreenElement",
          "Fresh portrait player in fullscreen",
        );
        const fullscreenRatio = await evaluate(`(() => {
          const video = document.fullscreenElement.querySelector("video");
          const box = video.getBoundingClientRect();
          return Math.abs(box.width - box.height * video.videoWidth / video.videoHeight);
        })()`);
        assert(
          fullscreenRatio < 1,
          "Fullscreen keeps the upload's native proportions",
        );
        await click("Exit fullscreen");
        await until(
          "!document.fullscreenElement",
          "Fresh portrait player back in the page",
        );
      }
      console.log(source + " fresh start at " + width + "px passed");
    }
    for (const {
      width,
      height = 720,
      preview,
      longOptions,
      reducedMotion,
      failSave,
      lockInPage = true,
      pointerLockIn,
      portrait,
      switchTabs,
      sparse = false,
      exerciseCards = false,
    } of [
      ...(source === "upload" ? [{ width: 1280, portrait: true }] : []),
      { width: 1440, exerciseCards: true, longOptions: true },
      {
        width: 1024,
        height: 480,
        sparse: true,
        longOptions: true,
        pointerLockIn: true,
      },
      { width: 390 },
      { width: 390, longOptions: true, lockInPage: false, pointerLockIn: true },
      {
        width: 1200,
        height: 480,
        longOptions: true,
        reducedMotion: true,
        failSave: true,
        lockInPage: false,
      },
      { width: 390, preview: true, lockInPage: false },
      {
        width: 1440,
        exerciseCards: true,
        preview: true,
        longOptions: true,
        lockInPage: false,
        switchTabs: source === "youtube",
      },
    ]) {
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await emulateMotion(reducedMotion);
      const fixtureUrl = new URL(url);
      if (preview) fixtureUrl.searchParams.set("preview", "1");
      if (sparse) fixtureUrl.searchParams.set("sparse", "1");
      if (longOptions) fixtureUrl.searchParams.set("long", "1");
      if (portrait) fixtureUrl.searchParams.set("portrait", "1");
      await navigate(fixtureUrl.href);
      await until(
        "findButton('" + play + "') && !findButton('" + play + "').disabled",
        "Setup ready",
      );
      assert.equal(await evaluate(context), false);
      if (!preview) {
        assert(
          await evaluate(
            `findButton("Report a problem").closest("header") !== null`,
          ),
        );
      }
      assert.equal(
        await evaluate("!!document.querySelector('input[type=radio]')"),
        false,
      );
      const media = source === "upload" ? "video" : ".youtube-viewport iframe";
      const clearPicture =
        source === "upload"
          ? "document.querySelector('video').checkVisibility({ visibilityProperty: true }) && getComputedStyle(document.querySelector('video')).filter === 'none'"
          : "getComputedStyle(document.querySelector('.youtube-viewport iframe')).visibility === 'visible'";
      const bounds = () =>
        evaluate(`(() => {
        const rect = document.querySelector("${media}").getBoundingClientRect();
        // The site header can release its space on a downward scroll.
        // Keep comparing the picture against the beginning of the page content.
        const header = document.querySelector("header");
        const headerSpace = header.offsetHeight + parseFloat(getComputedStyle(header).marginBottom);
        const top = rect.top + (document.fullscreenElement?.scrollTop ?? (scrollY - headerSpace));
        return [rect.left, top, rect.width, rect.height].map(Math.round);
      })()`);
      // Compare positions relative to the picture so scrolling to an action
      // inside fullscreen doesn't change the measurement.
      const panelPosition = () =>
        evaluate(`(() => {
          const picture = document.querySelector("${media}").getBoundingClientRect();
          const panel = document.querySelector(".scenario-panel").getBoundingClientRect();
          return [panel.left - picture.left, panel.top - picture.top, panel.width].map(Math.round);
        })()`);
      const checkPanel = async (phase) => {
        await until(
          `(() => {
          if (document.querySelector(".scenario-panel").getAnimations().some(a => a.playState === "running")) return false;
          const screen = document.querySelector("${media}").getBoundingClientRect();
          const panel = document.querySelector(".${phase}-panel").getBoundingClientRect();
          return ${desktopPanel(media)}
            ? Math.abs(screen.right - panel.right) < 1 && panel.left >= screen.left - 1 &&
              panel.top >= screen.top - 1 && panel.bottom <= screen.bottom + 1
            : panel.top >= screen.bottom && panel.right <= innerWidth + 1;
        })()`,
          phase + " panel placement",
        );
        await until(clearPicture, phase + " frame visible");
        await checkInformationLayout(
          { send, evaluate, until, click },
          { media, longOptions },
        );
      };
      const pageBounds = await bounds();
      const aspectRatio =
        source === "upload"
          ? await evaluate(
              "document.querySelector('video').videoWidth / document.querySelector('video').videoHeight",
            )
          : 16 / 9;
      function assertPictureRatio([, , pictureWidth, pictureHeight]) {
        // bounds() rounds each dimension to the nearest pixel.
        const tolerance = (1 + aspectRatio) / 2;
        assert(
          Math.abs(pictureWidth - pictureHeight * aspectRatio) <= tolerance,
          "uncropped picture",
        );
      }
      assertPictureRatio(pageBounds);
      if (width === 1440) assert(pageBounds[2] > 1080, "large desktop picture");
      if (width === 390) {
        assert.deepEqual(
          [pageBounds[0], pageBounds[2]],
          [0, await evaluate("document.documentElement.clientWidth")],
        );
        assert(
          await evaluate(`(() => {
          const heading = document.querySelector(".scenario-heading").getBoundingClientRect();
          return heading.left > 0 && heading.right < innerWidth;
        })()`),
          "phone text retains its gutters",
        );
      }
      if (portrait) {
        assert(aspectRatio < 1, "portrait fixture");
        await click(play);
        await until(
          "!!findButton('Lock in your call')",
          "Portrait Decision Point",
        );
        await checkPanel("decision");
        assert.deepEqual(await bounds(), pageBounds);
        await evaluate(
          "document.querySelector('.decision-panel input').focus()",
        );
        await key(" ", 32);
        await key("ArrowDown", 40);
        const playbackPosition = () =>
          evaluate("document.querySelector('video').currentTime");
        const decisionTime = await playbackPosition();
        await click("Fullscreen");
        await until("!!document.fullscreenElement", "Portrait fullscreen");
        assertPictureRatio(await bounds());
        await checkPanel("decision");
        await click("Exit fullscreen");
        await until("!document.fullscreenElement", "Portrait page view");
        assert(
          await evaluate(
            "document.querySelectorAll('.decision-panel input')[1].checked",
          ),
        );
        assert.equal(await playbackPosition(), decisionTime);
        await clickLockIn();
        await until(
          "!document.querySelector('.decision-panel')",
          "Portrait Continuation",
        );
        assert.deepEqual(await bounds(), pageBounds);
        await until(
          "!!document.querySelector('.results-panel')",
          "Portrait Results",
        );
        await checkPanel("results");
        assert.deepEqual(await bounds(), pageBounds);
        continue;
      }
      await click("Fullscreen");
      await until(
        "document.fullscreenElement && !!findButton('Exit fullscreen')",
        "Fullscreen Setup",
      );
      const setupFullscreenBounds = await bounds();
      await click("Exit fullscreen");
      await until(
        "!document.fullscreenElement && !!findButton('Fullscreen')",
        "Setup in page view",
      );
      await click(play);
      await until("!!findButton('Lock in your call')", "Decision Point");
      assert(await evaluate("findButton('Lock in your call').disabled"));
      await checkPanel("decision");
      const position =
        source === "upload"
          ? "document.querySelector('video')?.currentTime"
          : "window.fixturePlayer?.getCurrentTime()";
      const decisionFrame = await evaluate(position);
      const visibleDebrief = `document.querySelector('[aria-label="Answer feedback"]')?.checkVisibility({ visibilityProperty: true })`;
      if (preview && exerciseCards) {
        await evaluate(
          "findButton('Switch scenario').focus({preventScroll:true})",
        );
        if (source === "upload") await startPendingPreview();
        else {
          await click("Situation");
          await evaluate(
            "findButton('Switch scenario').focus({preventScroll:true})",
          );
        }
        await key("Enter", 13);
        await until("!findButton('Lock in your call')", "Scenario changed");
        await delay(300);
        assert(
          await evaluate(
            `!${grid} && !document.querySelector('[role=region][aria-label="Situation"]')`,
          ),
        );
        await until(
          `findButton("${play}") && !findButton("${play}").disabled`,
          "Second scenario ready",
        );
        await click(play);
        await until("!!findButton('Situation')", "Second scenario decision");
        assert(await evaluate(closed));
        await checkPanel("decision");
        await evaluate("findButton('Situation').focus()");
        await key("Enter", 13);
        await until(
          "document.body.innerText.includes('Second scenario context')",
          "Situation belongs to the second scenario",
        );
        await key("Escape", 27);
      }
      if (width === 1440 && !preview) {
        const time =
          source === "upload"
            ? "document.querySelector('video')?.currentTime"
            : "window.fixturePlayer?.getCurrentTime()";
        const paused =
          source === "upload"
            ? "document.querySelector('video')?.paused"
            : "window.fixturePlayer?.getPlayerState() === 2";
        const decisionTime = await evaluate(time);
        await navigate(fixtureUrl.href);
        await until(
          "!!findButton('Lock in your call')",
          "Restored Decision Point",
        );
        await checkPanel("decision");
        await until(
          `(${paused}) && Math.abs((${time}) - ${decisionTime}) < 0.02`,
          "Restored Setup frame",
        );
      }
      assert.deepEqual(await bounds(), pageBounds);
      await evaluate(
        "document.querySelectorAll('.decision-panel input')[0].focus()",
      );
      await key(" ", 32);
      await key("ArrowDown", 40);
      assert(
        await evaluate(`(() => {
        const radios = [...document.querySelectorAll('.decision-panel input')];
        const card = radios[1].closest("label");
        return !radios[0].checked && radios[1].checked &&
          getComputedStyle(card).borderTopWidth === "2px" &&
          getComputedStyle(card.querySelector(".radio-mark"), "::after").borderRightWidth === "2px";
      })()`),
      );
      if (exerciseCards || sparse) {
        const frame =
          source === "upload"
            ? "document.querySelector('video').currentTime"
            : "fixturePlayer.getCurrentTime()";
        const before = await evaluate(frame);
        await checkInformation(source, sparse);
        assert.equal(await evaluate(frame), before);
        assert(
          await evaluate(
            "document.querySelectorAll('input[type=radio]')[1].checked && !window.answerRequests",
          ),
        );
      }
      async function hoverTooltip(label) {
        await until(
          `window.scrollToHitTarget(findButton("${label}")) &&
            !document.querySelector(".scenario-panel")?.getAnimations().some(a => a.playState === "running")`,
          "Fullscreen control reachable",
        );
        const point = await evaluate(
          `window.scrollToHitTarget(findButton("${label}"))`,
        );
        await send("Input.dispatchMouseEvent", {
          type: "mouseMoved",
          ...point,
        });
        await until(
          `getComputedStyle(findButton("${label}").querySelector('[role=tooltip]')).visibility === 'visible' && findButton("${label}").getAttribute('aria-label') === "${label}"`,
          "Hover tooltip",
        );
      }
      await hoverTooltip("Fullscreen");
      await click("Fullscreen");
      await until(
        "document.fullscreenElement && !!findButton('Exit fullscreen')",
        "Fullscreen entered",
      );
      await hoverTooltip("Exit fullscreen");
      await click("Exit fullscreen");
      await until(
        "!document.fullscreenElement && !!findButton('Fullscreen')",
        "Toggle exited",
      );
      await click("Fullscreen");
      await until("!!document.fullscreenElement", "Fullscreen reentered");
      if (switchTabs) {
        // Chrome exits element fullscreen when the learner switches tabs.
        const { targetId } = await send("Target.createTarget", {
          url: "about:blank",
        });
        await send("Target.activateTarget", { targetId });
        await send("Target.closeTarget", { targetId });
        await send("Page.bringToFront");
      } else if (exerciseCards) {
        await exitFullscreenWithCard();
      } else {
        await evaluate("void document.exitFullscreen()");
      }
      await until(
        "!document.fullscreenElement && !!findButton('Fullscreen')",
        "Browser exit synchronized",
      );
      await evaluate("findButton('Fullscreen').focus()");
      await key("Enter", 13);
      await until(
        "document.fullscreenElement && !!findButton('Exit fullscreen')",
        "Keyboard fullscreen",
      );
      await until(
        "findButton('Exit fullscreen').matches(':focus-visible') && getComputedStyle(findButton('Exit fullscreen').querySelector('[role=tooltip]')).visibility === 'visible'",
        "Keyboard tooltip",
      );
      await checkPanel("decision");
      assert(
        await evaluate(
          "document.querySelectorAll('.decision-panel input')[1].checked",
        ),
      );
      if (width === 390) {
        for (const viewport of [
          { width: 1024, height: 480 },
          { width, height },
        ]) {
          await send("Emulation.setDeviceMetricsOverride", {
            ...viewport,
            deviceScaleFactor: 1,
            mobile: false,
          });
          await checkPanel("decision");
          assert(
            await evaluate(
              "document.querySelectorAll('.decision-panel input')[1].checked",
            ),
          );
        }
      }
      if (longOptions) {
        assert(
          await evaluate(
            `[...document.querySelectorAll(".decision-panel .option-card")].every(window.scrollToHitTarget)`,
          ),
          "Each long choice is reachable in fullscreen",
        );
      }
      const firstChoice = await evaluate(
        'window.scrollToHitTarget(document.fullscreenElement.querySelector(".decision-panel .option-card"))',
      );
      assert(firstChoice, "First fullscreen choice is reachable");
      for (const type of ["mousePressed", "mouseReleased"])
        await send("Input.dispatchMouseEvent", {
          type,
          ...firstChoice,
          button: "left",
          clickCount: 1,
        });
      assert(
        await evaluate(
          "document.querySelector('.decision-panel input').checked",
        ),
      );
      const decisionPosition = await panelPosition();
      const fullscreenBounds = await bounds();
      assert.deepEqual(fullscreenBounds, setupFullscreenBounds);
      if (exerciseCards) {
        if (preview) await startPendingPreview();
        else await click("Situation");
      }
      await evaluate("findButton('Replay setup').focus()");
      await key("Enter", 13);
      await until("!findButton('Lock in your call')", "Replay started");
      await until(clearPicture, "Visible replay");
      assert.equal(await evaluate(context), false);
      assert(
        await evaluate("document.activeElement.matches('.recorded-stage')"),
        "Keyboard focus returns to the player during replay",
      );
      assert.deepEqual(await bounds(), fullscreenBounds);
      await until(
        "document.querySelector('.decision-panel input')?.checked",
        "Replay retains selection",
      );
      assert(
        await evaluate(
          "document.fullscreenElement.contains(findButton('Replay setup'))",
        ),
      );
      if (failSave) await evaluate("window.failSave = true");
      function checkMotion(motion, durations) {
        assert.deepEqual(
          motion.map(({ duration }) => duration),
          reducedMotion ? [] : durations,
        );
        for (const { duration, frames } of motion) {
          const closed = duration === entryDuration ? frames[0] : frames.at(-1);
          if (width >= 900)
            assert.equal(closed.clipPath, "inset(0px 0px 0px 100%)");
          else {
            assert.equal(closed.opacity, "0");
            assert.equal(closed.transform, "translateY(10px)");
          }
        }
      }
      // Rotation can restart entry motion. Isolate lock-in from replay.
      const replayMotion = await evaluate("window.panelMotion");
      if (reducedMotion) assert.deepEqual(replayMotion, []);
      else {
        const exit = replayMotion.findIndex(
          ({ duration }) => duration === exitDuration,
        );
        assert(exit > 0, "Choices opened before replay");
        checkMotion(replayMotion.slice(exit - 1, exit + 1), [
          entryDuration,
          exitDuration,
        ]);
      }
      if (lockInPage) {
        await click("Exit fullscreen");
        await until(
          "!document.fullscreenElement && !!findButton('Fullscreen')",
          "Choose in page view",
        );
      }
      await until(
        "!document.querySelector('.scenario-panel').getAnimations().some(a => a.playState === 'running')",
        "Reopened choices settled",
      );
      if (exerciseCards) {
        assert(await evaluate(closed));
        await click("Situation");
      }
      await evaluate("window.panelMotion = []");
      if (!preview) await evaluate("window.holdSave = true");
      if (pointerLockIn) {
        await clickLockIn();
      } else {
        await evaluate("findButton('Lock in your call').focus()");
        await key("Enter", 13);
      }
      if (failSave) {
        await until(
          "!!document.fullscreenElement.querySelector('.decision-panel button') && !!findButton('Retry save')",
          "Retry available",
        );
        assert(
          await evaluate(
            "document.fullscreenElement.contains(findButton('Retry save')) && document.querySelector('.decision-panel input').checked",
          ),
        );
        await click("Retry save");
      }
      if (!preview) {
        await until("!!window.releaseSave", "Answer awaiting confirmation");
        assert(
          await evaluate(
            "findButton('Submitting…').disabled && document.querySelector('.decision-panel input').checked",
          ),
        );
        await key("Enter", 13);
        assert.deepEqual(await evaluate("window.panelMotion"), []);
        await evaluate("window.releaseSave()");
      }
      await until(
        `document.querySelector("${media}") && !document.querySelector(".decision-panel") && !document.querySelector(".results-panel")`,
        "Continuation started",
      );
      assert.deepEqual(
        await bounds(),
        lockInPage ? pageBounds : fullscreenBounds,
      );
      assert.equal(await evaluate(context), false);
      assert(
        await evaluate(
          `document.querySelector('[aria-label="Scenario playback"]').contains(findButton("Skip to results"))`,
        ),
      );
      assert.equal(
        await evaluate(
          "document.body.innerText.includes('Watch what happened next.')",
        ),
        false,
      );
      checkMotion(await evaluate("window.panelMotion"), [exitDuration]);
      await until(
        `!document.querySelector(".results-panel") && ${clearPicture}`,
        "Visible Continuation",
      );
      await until(
        "!!document.querySelector('.results-panel')",
        "Results",
        12000,
      );
      if (source === "youtube") {
        assert.equal(
          await evaluate("!!window.playedHiddenEmbed"),
          false,
          "The first frame is visible when YouTube playback starts",
        );
      }
      assert(
        await evaluate(`[...document.querySelectorAll(".results-panel li:first-child .result-labels span")]
          .some(label => label.textContent === "You")`),
        "Results identify the choice made in fullscreen",
      );
      assert.equal(await evaluate("window.answerRequests"), preview ? 0 : 1);
      assert.equal(
        await evaluate(
          "!!document.querySelector('.scenario-debrief') || !!findButton('Next scenario')",
        ),
        false,
      );
      if (lockInPage) {
        await checkPanel("results");
        assert.deepEqual(await bounds(), pageBounds);
        await click("Fullscreen");
        await until(
          "document.fullscreenElement && !!findButton('Exit fullscreen')",
          "Review in fullscreen",
        );
      }
      await checkPanel("results");
      assert.deepEqual(await bounds(), fullscreenBounds);
      assert.deepEqual(await panelPosition(), decisionPosition);
      if (lockInPage) {
        if (exerciseCards) await exitFullscreenWithCard();
        else await click("Exit fullscreen");
        await until(
          "!document.fullscreenElement && !!findButton('Fullscreen')",
          "Results in page view",
        );
        await checkPanel("results");
        assert.deepEqual(await bounds(), pageBounds);
        await click("Fullscreen");
        await until("!!document.fullscreenElement", "Fullscreen Results");
      }
      if (exerciseCards || (width === 390 && preview)) {
        if (exerciseCards) {
          await checkInformation(source, sparse);
          await click("Situation");
        }
        await click("Replay continuation");
        await until(
          source === "upload"
            ? "document.querySelector('video') && !document.querySelector('video').paused && document.querySelector('video').currentTime >= 3 && document.querySelector('video').currentTime < 4"
            : "fixturePlayer.getPlayerState() === 1 && fixturePlayer.getCurrentTime() === fixturePlayer.bounds.startSeconds",
          "Continuation plays again from the Decision Point",
        );
        assert(
          await evaluate(
            "!!document.fullscreenElement && !document.querySelector('.results-panel')",
          ),
        );
        await until(
          "!!document.fullscreenElement?.querySelector('.results-panel')",
          "Results return in fullscreen",
        );
        await checkPanel("results");
        assert(
          await evaluate(
            `findButton('Continue').closest('section').querySelector('li').innerText.includes('You') && !findButton('Continue').disabled && !${visibleDebrief}`,
          ),
        );
        assert.equal(await evaluate("window.answerRequests"), preview ? 0 : 1);
      }
      const pausedAtEnd =
        source === "upload"
          ? "document.querySelector('video').paused && Math.abs(document.querySelector('video').currentTime - 5) < 1 / 30"
          : "fixturePlayer.getPlayerState() === 2 && fixturePlayer.getCurrentTime() === fixturePlayer.bounds.endSeconds";
      await until(pausedAtEnd, "Continuation held at authored end");
      const situationPinned = "findButton('Situation').ariaPressed === 'true'";
      if (exerciseCards && !preview) {
        await click("Exit fullscreen");
        await until(
          "!document.fullscreenElement && !!findButton('Fullscreen')",
          "Continue in page view",
        );
      }
      await evaluate(`(() => {
          const button = findButton("Continue");
          window.beforeContinue = {
            button, grid: ${grid}, color: getComputedStyle(button).backgroundColor,
            media: document.querySelector("video") ?? window.fixturePlayer,
          };
        })()`);
      if (exerciseCards) {
        assert(await evaluate(closed));
        await evaluate("findButton('Situation').focus()");
        await key("Enter", 13);
        await until(situationPinned, "Pinned before Continue");
      }
      if (pointerLockIn || preview) {
        await click("Continue");
      } else {
        await evaluate('findButton("Continue").focus()');
        await key("Enter", 13);
      }
      await until(
        "document.activeElement.matches('.scenario-debrief h2')",
        "Debrief focus",
      );
      await until(
        `(() => {
          const heading = document.querySelector(".scenario-debrief h2").getBoundingClientRect();
          return !document.fullscreenElement && heading.top >= 0 && heading.bottom < innerHeight / 2;
        })()`,
        "Debrief scroll",
      );
      assert.equal(await evaluate(context), false);
      assert(
        await evaluate(`beforeContinue.button === findButton("Continue") &&
          beforeContinue.button.disabled && beforeContinue.grid === ${grid} &&
          ${closed} && beforeContinue.media === (document.querySelector("video") ?? window.fixturePlayer) &&
          ${pausedAtEnd}`),
        "Continue preserves the paused frame and grid and closes the card",
      );
      if (exerciseCards) {
        await until(
          "getComputedStyle(beforeContinue.button).backgroundColor !== beforeContinue.color",
          "Continue dims",
        );
        await until(
          "!!scrollToHitTarget(findButton('Situation'))",
          "Situation reachable after Continue",
        );
        await evaluate("findButton('Situation').focus()");
        await key("Enter", 13);
        await until(situationPinned, "Pinned after Continue");
        await key("Escape", 27);
        await until(closed, "Dismissed after Continue");
      }
      assert(
        await evaluate(
          `!!findButton('${preview ? "Try another choice" : "Next scenario"}') && document.querySelector('.scenario-debrief details[open] .option-feedback') !== null`,
        ),
      );
      await click("Watch setup");
      assert(await evaluate(visibleDebrief));
      await click("Watch continuation");
      await until(
        `findButton("Continue")?.disabled && ${pausedAtEnd}`,
        "Rewatch restores paused Results with Continue disabled",
        12000,
      );
      assert(await evaluate(visibleDebrief));
      assert.equal(await evaluate("window.answerRequests"), preview ? 0 : 1);
      if (preview) {
        if (exerciseCards) {
          await evaluate(
            "findButton('Try another choice').focus({preventScroll:true})",
          );
          await startPendingPreview();
          await key("Enter", 13);
        } else {
          await click("Situation");
          await click("Try another choice");
        }
        await until(
          `document.activeElement.matches('[aria-label="Scenario playback"]') && findButton("${play}") && !findButton("${play}").disabled`,
          "Fresh preview focused",
        );
        await delay(300);
        assert(
          await evaluate(
            `!${grid} && !findButton('Continue') && !${visibleDebrief}`,
          ),
        );
        await click(play);
        await until("!!findButton('Lock in your call')", "Fresh decision");
        assert(
          await evaluate(
            `${closed} && !document.querySelector('input:checked')`,
          ),
        );
        await evaluate(
          "document.querySelectorAll('input[type=radio]')[1].focus()",
        );
        await key(" ", 32);
        await clickLockIn();
        await until(
          "!!findButton('Skip to results')",
          "Preview skip available",
        );
        await click("Skip to results");
        await until(
          `findButton("Continue") && !findButton("Continue").disabled && !${visibleDebrief} && document.querySelectorAll('.results-panel li')[1].innerText.includes('You')`,
          "New preview choice has fresh Results",
        );
        assert.equal(await evaluate("window.answerRequests"), 0);
        console.log(source + " Creator Preview at " + width + "px passed");
        continue;
      }
      await navigate(url + "&saved=1");
      await until(
        `${visibleDebrief} && !!findButton('Watch setup') && findButton('Continue')?.disabled && !!findButton('Situation')`,
        "Saved Debrief",
      );
      const paused =
        source === "upload"
          ? "document.querySelector('video')?.paused"
          : "window.fixturePlayer?.getPlayerState() === 2";
      await until(
        `(${paused}) && Math.abs((${position}) - ${decisionFrame}) < 0.02`,
        "Saved Results restore the paused Decision Point frame",
      );
      console.log(
        source +
          " at " +
          width +
          "px: layout, keyboard selection, replay, Results, Debrief scroll/focus, and no autoplay on resume passed",
      );
    }
  }

  let tab = { navigate, until, click };
  const ready =
    "findButton('Play setup') && !findButton('Play setup').disabled";
  const choices = "!!findButton('Lock in your call')";
  const setupStart =
    "JSON.parse(document.querySelector('#verification-data').textContent).setup.startSeconds";
  for (const source of ["upload", "youtube"]) {
    const resumeUrl = `${origin}/playback-verification?source=${source}&resume=${crypto.randomUUID()}`;
    await tab.navigate(resumeUrl);
    await tab.until(ready, "Saved Setup ready");
    await tab.click("Play setup");
    await tab.until(choices, "Saved attempt at the Decision Point");
    await tab.navigate(`${resumeUrl}&return=1`);
    const paused =
      source === "upload"
        ? "document.querySelector('video')?.paused"
        : "window.fixturePlayer?.getPlayerState() === 2";
    await tab.until(
      `${choices} && ${paused}`,
      "Same tab remembers the Decision Point",
    );

    const freshTab = await openTab();
    await freshTab.send("Page.addScriptToEvaluateOnNewDocument", {
      source: bootstrap,
    });
    await freshTab.navigate(resumeUrl);
    const cued =
      source === "upload"
        ? `${paused} && document.querySelector('video').currentTime === ${setupStart}`
        : `window.fixturePlayer?.getPlayerState() === 5 && window.fixturePlayer.getCurrentTime() === ${setupStart}`;
    await freshTab.until(
      `${ready} && ${cued}`,
      "Fresh tab pauses at the authored Setup start",
    );
    assert.equal(await freshTab.evaluate(choices), false);
    console.log(source + " same-tab and fresh-tab standalone resume passed");
    tab = freshTab;
  }
}
