import { findButtons, startSessionFixture } from "./chrome.mjs";

function installYouTubeObserver() {
  if (location.pathname !== "/playback-verification") return;
  let player;
  let readyCallback;
  const timeline = (window.youtubeTimeline = []);
  function readPlayer() {
    try {
      return {
        state: player?.getPlayerState?.() ?? null,
        playheadSeconds: player?.getCurrentTime?.() ?? null,
      };
    } catch (error) {
      return { state: null, playheadSeconds: null, sampleError: error.message };
    }
  }
  const record = (event, details) =>
    timeline.push({
      at: new Date().toISOString(),
      elapsedMs: Math.round(performance.now()),
      event,
      ...details,
    });
  window.addEventListener(
    "error",
    (event) => {
      if (event.target.dataset?.peekYoutubeApi !== undefined)
        record("iframe-api-script-error");
    },
    true,
  );
  window.addEventListener(
    "click",
    (event) => {
      if (event.target.closest?.("button") === window.findButton("Play setup"))
        record("play-setup-clicked", {
          ...readPlayer(),
          trusted: event.isTrusted,
        });
    },
    true,
  );
  Object.defineProperty(window, "onYouTubeIframeAPIReady", {
    configurable: true,
    set(callback) {
      readyCallback = callback;
    },
    get() {
      if (typeof readyCallback !== "function") return readyCallback;
      return function (...args) {
        if (window.YT?.Player) {
          record("iframe-api-ready");
          window.YT.Player = new Proxy(window.YT.Player, {
            construct(Player, [mount, options], newTarget) {
              record("player-created", { videoId: options.videoId });
              const events = { ...options.events };
              for (const name of [
                "onReady",
                "onStateChange",
                "onError",
                "onAutoplayBlocked",
              ]) {
                const original = events[name];
                events[name] = function (event) {
                  player = event.target;
                  record(name, {
                    ...readPlayer(),
                    providerCode: event.data ?? null,
                  });
                  return original?.call(this, event);
                };
              }
              player = Reflect.construct(
                Player,
                [mount, { ...options, events }],
                newTarget,
              );
              return player;
            },
          });
        }
        return readyCallback.apply(this, args);
      };
    },
  });
  setInterval(() => record("sample", readPlayer()), 500);
}

const observePlayer = findButtons + `(${installYouTubeObserver.toString()})();`;

export async function checkLiveYouTube(browser, origin, report) {
  const { send, evaluate, until, navigate, click } = browser;
  report.phase = "navigation";
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: observePlayer + startSessionFixture,
  });
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1200,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const sessionId = crypto.randomUUID();
  await navigate(
    origin + "/playback-verification?source=youtube&fresh=" + sessionId,
  );
  try {
    const { setup, decision } = await evaluate(
      'JSON.parse(document.querySelector("#verification-data").textContent)',
    );
    report.videoId = setup.videoId;
    report.setupStartSeconds = setup.startSeconds;
    report.decisionPointSeconds = decision.atSeconds;
    report.phase = "starting-scenario";
    await until(
      "document.readyState === 'complete' && !!findButton('Start Scenario')",
      "Fresh Scenario ready",
    );
    await click("Start Scenario");
    report.phase = "playing-setup";
    await until(
      "!!document.querySelector('.decision-panel input') || window.youtubeTimeline.some(sample => sample.event === 'onAutoplayBlocked')",
      "Live YouTube fresh start",
      40000,
    );
    if (
      !(await evaluate("!!document.querySelector('.decision-panel input')"))
    ) {
      report.phase = "resuming-blocked-setup";
      await click("Play setup");
      await until(
        "!!document.querySelector('.decision-panel input')",
        "Live YouTube Decision Point",
        40000,
      );
    }
    report.startTimeline = await evaluate("window.youtubeTimeline");
    report.phase = "decision-point";
    await navigate(
      origin + "/playback-verification?source=youtube&resume=" + sessionId,
    );
    await until(
      "!!document.querySelector('.decision-panel input')",
      "Live YouTube restored the Decision Point",
    );
    await until(
      `window.youtubeTimeline.some(sample => sample.state === 2 &&
        Math.abs(sample.playheadSeconds - ${decision.atSeconds - 0.3}) < 0.15)`,
      "Live YouTube restored the paused Setup frame",
      20000,
    );
    report.phase = "restored-decision-point";
  } finally {
    try {
      report.timeline = (await evaluate("window.youtubeTimeline")) ?? [];
      report.providerErrors = report.timeline.filter(
        ({ event }) => event === "onError",
      );
      report.iframePresent = await evaluate(
        "!!document.querySelector('.scenario-stage iframe')",
      );
    } catch (error) {
      report.telemetryError = error.message;
    }
  }
}
