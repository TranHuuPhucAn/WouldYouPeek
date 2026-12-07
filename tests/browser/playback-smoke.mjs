import assert from "node:assert/strict";

import { findButtons } from "./chrome.mjs";

function installSmokeFixture() {
  if (location.pathname !== "/playback-verification") return;
  const fetchOriginal = window.fetch;
  window.answerRequests = 0;
  window.fetch = async (input, init) => {
    const path = String(input);
    if (
      path.startsWith("/api/sessions/") &&
      (!init?.method || init.method === "GET")
    ) {
      const { session } = JSON.parse(
        document.querySelector("#verification-data").textContent,
      );
      return Response.json(window.fixtureSession ?? session);
    }
    if (!path.endsWith("/answer") && !path.endsWith("/api/media/playback"))
      return fetchOriginal(input, init);
    const { review, answers, assetId } = JSON.parse(
      document.querySelector("#verification-data").textContent,
    );
    if (path.endsWith("/answer")) {
      window.answerRequests++;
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
        this.update(1);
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

const bootstrap = findButtons + `(${installSmokeFixture.toString()})();`;
export async function checkPlaybackSmoke(
  { send, evaluate, until, navigate, click, key },
  origin,
) {
  await send("Page.addScriptToEvaluateOnNewDocument", { source: bootstrap });
  for (const source of ["youtube", "upload"]) {
    const play = source === "upload" ? "Play" : "Play setup";
    const url = origin + "/playback-verification?source=" + source;
    for (const width of [1200, 390]) {
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 720,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await navigate(url);
      await until(
        "findButton('" + play + "') && !findButton('" + play + "').disabled",
        "Setup ready",
      );
      assert.equal(
        await evaluate("!!document.querySelector('input[type=radio]')"),
        false,
      );
      await click(play);
      await until(
        "!!document.querySelector('.scenario-stage .decision-panel input[type=radio]')",
        "Decision Point",
      );
      assert(await evaluate("findButton('Lock in your call').disabled"));
      const positions = async (panel) =>
        evaluate(`(() => {
        const video = document.querySelector(".scenario-stage .media-card").getBoundingClientRect();
        const panel = document.querySelector("${panel}").getBoundingClientRect();
        return { beside: panel.left >= video.right && Math.abs(panel.top - video.top) < 1,
          below: panel.top >= video.bottom && Math.abs(panel.left - video.left) < 1,
          fits: panel.right <= innerWidth };
      })()`);
      let layout = await positions(".decision-panel");
      assert(
        layout.fits && (width === 1200 ? layout.beside : layout.below),
        JSON.stringify({ source, width, layout }),
      );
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
      await click("Replay setup");
      await until(
        "document.querySelectorAll('.decision-panel input')[1]?.checked",
        "Replay retains selection",
      );
      await evaluate("findButton('Lock in your call').focus()");
      await key("Enter", 13);
      await until(
        "!!document.querySelector('.results-panel')",
        "Results",
        12000,
      );
      assert.equal(await evaluate("window.answerRequests"), 1);
      assert.equal(
        await evaluate(
          "!!document.querySelector('.scenario-debrief') || !!findButton('Next scenario')",
        ),
        false,
      );
      layout = await positions(".results-panel");
      assert(
        layout.fits && (width === 1200 ? layout.beside : layout.below),
        JSON.stringify({ source, width, layout }),
      );
      if (source === "upload") {
        await until(
          "document.querySelector('video').paused && document.querySelector('video').currentTime === 5",
          "Uploaded continuation held at authored end",
        );
      } else {
        assert.equal(await evaluate("fixturePlayer.getPlayerState()"), 2);
        assert(
          await evaluate(
            "fixturePlayer.getCurrentTime() === fixturePlayer.bounds.endSeconds",
          ),
        );
      }
      const before = await evaluate(`(() => {
        const button = findButton("Continue");
        button.scrollIntoView({ behavior: "instant", block: "center" });
        button.focus({ preventScroll: true });
        return scrollY;
      })()`);
      await key("Enter", 13);
      await until(
        "document.activeElement.matches('.scenario-debrief h2')",
        "Debrief focus",
      );
      await until(
        `(() => {
          const heading = document.querySelector(".scenario-debrief h2").getBoundingClientRect();
          return scrollY > ${before} && heading.top >= 0 && heading.bottom < innerHeight / 2;
        })()`,
        "Debrief scroll",
      );
      assert(
        await evaluate(
          "!!findButton('Next scenario') && document.querySelector('.scenario-debrief details[open] .option-feedback') !== null",
        ),
      );
      await click("Watch setup");
      assert(await evaluate("!!document.querySelector('.scenario-debrief')"));
      await click("Watch continuation");
      assert(
        await evaluate(
          "!!document.querySelector('.scenario-debrief') && window.answerRequests === 1",
        ),
      );
      await navigate(url + "&saved=1");
      await until(
        "!!document.querySelector('.scenario-debrief') && !!findButton('Watch setup')",
        "Saved Debrief",
      );
      if (source === "upload")
        await until(
          "document.querySelector('video')?.paused && document.querySelector('video')?.currentTime === 3",
          "Saved recording cued without autoplay",
        );
      else
        await until(
          "window.fixturePlayer?.getPlayerState() === 5",
          "Saved YouTube cued without autoplay",
        );
      console.log(
        source +
          " at " +
          width +
          "px: layout, keyboard selection, replay, Results, Debrief scroll/focus, and no autoplay on resume passed",
      );
    }
  }
}
