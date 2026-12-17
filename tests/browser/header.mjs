import assert from "node:assert/strict";

export async function checkHeader(
  { send, evaluate, until, navigate, key },
  origin,
  emulateMotion,
) {
  const box = 'document.querySelector("header").getBoundingClientRect()';
  async function wheel(deltaY) {
    const target = (await evaluate("scrollY")) + deltaY;
    await send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: 20,
      y: 340,
      deltaX: 0,
      deltaY,
    });
    await until("scrollY === " + target, "Wheel to " + target);
  }

  async function automaticScroll(top) {
    await evaluate(`{
      window.settled = false;
      window.addEventListener("scrollend", () => window.settled = true, { once: true });
      window.scrollTo({top: ${top}, behavior: 'instant'});
    }`);
    await until("window.settled && scrollY === " + top, "Automatic scroll");
  }

  for (const [width, reduced] of [
    [1440, false],
    [390, true],
  ]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 400,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await emulateMotion(reduced);
    await navigate(
      origin +
        "/playback-verification?source=upload&fresh=" +
        crypto.randomUUID(),
    );
    await until("window.entrance?.at(-1)?.elapsed > 2000", "Preview ready");
    await evaluate(`{
      window.slid = false;
      requestAnimationFrame(function observe() {
        const rect = ${box};
        if (rect.top < 0 && rect.bottom > 0) window.slid = true;
        requestAnimationFrame(observe);
      });
    }`);
    await wheel(6);
    await wheel(3);
    assert.equal(await evaluate(box + ".top"), 0);
    await wheel(1);
    await until(box + ".bottom <= 0", "Header hidden");
    assert.equal(await evaluate("window.slid"), !reduced);
    await evaluate("window.slid = false");
    await automaticScroll(250);
    await automaticScroll(220);
    assert(await evaluate(box + ".bottom <= 0"));
    await wheel(-3);
    await wheel(1);
    await wheel(-4);
    assert(await evaluate(box + ".bottom <= 0"));
    const heading = 'document.querySelector("h1").getBoundingClientRect().top';
    const before = await evaluate(heading);
    await wheel(-1);
    await until(box + ".top === 0", "Header revealed");
    assert.equal(await evaluate("window.slid"), !reduced);
    assert.equal(await evaluate(heading), before + 1);
    await wheel(10);
    await until(box + ".bottom <= 0", "Header hidden again");
    await key("Tab", 9);
    await until(
      'document.activeElement.matches("header a") && ' + box + ".top === 0",
      "Visible focused link",
    );
    await key("Tab", 9);
    assert(
      await evaluate(`(() => {
      const link = document.activeElement;
      const rect = link.getBoundingClientRect();
      return link.matches("nav a") && link.contains(document.elementFromPoint(
        rect.x + rect.width / 2, rect.y + rect.height / 2
      ));
    })()`),
    );
  }
}
