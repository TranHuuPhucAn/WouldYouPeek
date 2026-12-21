// Installed before app scripts in the isolated review browser only.
(() => {
  const ENDED = 0,
    PLAYING = 1,
    PAUSED = 2,
    BUFFERING = 3,
    CUED = 5;
  const simulatedDurationSeconds = 12 * 60 * 60;
  let operation, expiry, pending;
  let status = "idle";
  function finish(outcome) {
    clearTimeout(expiry);
    pending = undefined;
    status = outcome;
  }
  function simulation(command) {
    if (pending && (command === "release" || command === "reset")) {
      const { player, seconds } = pending;
      const release = command === "release" && player.frame.isConnected;
      finish(release ? "matched and completed" : "matched and cancelled");
      if (player.frame.isConnected)
        player.change(PAUSED, release ? seconds : player.position);
    } else if (command === "reset") {
      if (status === "armed") finish("cancelled before match");
    } else if (command !== "status" && command !== "release") {
      if (pending || status === "armed") throw Error("Reset simulated playback first.");
      operation = command;
      status = "armed";
      expiry = setTimeout(() => simulation("reset"), 120000);
    }
    return `Simulated YouTube ${operation ?? ""} ${status}`;
  }
  window.addEventListener("pagehide", () => simulation("reset"));

  class Player {
    frame = document.createElement("iframe");
    state = CUED;
    position = 0;
    end = simulatedDurationSeconds;

    constructor(element, { events, width, height, playerVars }) {
      // Only the source check starts with native YouTube controls.
      this.checking = playerVars?.controls !== 0;
      this.events = events;
      this.frame.width = width;
      this.frame.height = height;
      element.replaceWith(this.frame);
      const body = this.frame.contentDocument.body;
      body.style.cssText =
        "margin:0;height:100vh;display:grid;place-content:center;text-align:center;background:#132031;color:white;font:600 16px system-ui";
      this.clock = document.createElement("div");
      body.append("Simulated YouTube player", this.clock);
      this.render();
      queueMicrotask(() => {
        if (this.frame.isConnected) events.onReady({ target: this });
      });
    }

    getIframe() {
      return this.frame;
    }
    getDuration() {
      return simulatedDurationSeconds;
    }
    getPlayerState() {
      return this.state;
    }
    getCurrentTime() {
      if (this.state !== PLAYING) return this.position;
      return Math.min(
        this.end,
        this.position + (performance.now() - this.started) / 1000,
      );
    }

    render() {
      const status = this.state === PLAYING ? "Playing" : "Paused";
      this.clock.textContent =
        status + " · " + this.getCurrentTime().toFixed(1) + " s";
    }

    change(state, position) {
      if (pending?.player === this) finish("matched and cancelled");
      clearInterval(this.timer);
      this.position = position;
      this.state = state;
      if (state === PLAYING) {
        this.started = performance.now();
        this.timer = setInterval(() => {
          if (this.getCurrentTime() >= this.end) this.change(ENDED, this.end);
          else this.render();
        }, 100);
      }
      this.render();
      // The source check can synchronously pause on the first PLAYING event.
      this.events.onStateChange({ target: this, data: state });
    }

    cueVideoById({ startSeconds, endSeconds }) {
      this.end = endSeconds;
      this.change(CUED, startSeconds);
    }

    loadVideoById({ startSeconds, endSeconds }) {
      this.end = endSeconds;
      if (operation === "reject-autoplay" && status === "armed") {
        finish("matched and completed");
        this.position = startSeconds;
        this.state = PAUSED;
        clearInterval(this.timer);
        this.render();
        this.events.onAutoplayBlocked({ target: this });
        return;
      }
      this.change(PLAYING, startSeconds);
    }

    playVideo() {
      if (this.checking) {
        this.checking = false;
        if (operation === "fail-check" && status === "armed") {
          finish("matched and completed");
          this.events.onError({ target: this, data: 101 });
          return;
        }
      }
      this.change(PLAYING, this.getCurrentTime());
    }
    pauseVideo() {
      this.change(PAUSED, this.getCurrentTime());
    }
    seekTo(seconds) {
      if (operation === "delay-seek" && status === "armed") {
        status = `matched and pending at ${seconds} s`;
        this.change(BUFFERING, this.getCurrentTime());
        pending = { player: this, seconds };
        return;
      }
      this.change(this.state === PLAYING ? PLAYING : PAUSED, seconds);
    }

    destroy() {
      if (pending?.player === this) finish("matched and cancelled");
      clearInterval(this.timer);
      this.frame.remove();
    }
  }

  window.YT = { Player, simulation };
})();
