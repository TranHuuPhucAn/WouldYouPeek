// Installed before app scripts in the isolated review browser only.
(() => {
  const ENDED = 0,
    PLAYING = 1,
    PAUSED = 2,
    CUED = 5;
  const simulatedDurationSeconds = 12 * 60 * 60;

  class Player {
    frame = document.createElement("iframe");
    state = CUED;
    position = 0;
    end = simulatedDurationSeconds;

    constructor(element, { events, width, height }) {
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
      this.change(PLAYING, startSeconds);
    }

    playVideo() {
      this.change(PLAYING, this.getCurrentTime());
    }
    pauseVideo() {
      this.change(PAUSED, this.getCurrentTime());
    }
    seekTo(seconds) {
      this.change(this.state === PLAYING ? PLAYING : PAUSED, seconds);
    }

    destroy() {
      clearInterval(this.timer);
      this.frame.remove();
    }
  }

  window.YT = { Player };
})();
