import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

// Give unintended dismissal or motion a chance to surface before checking stability.
const settle = () => delay(500);

export async function checkHeader({ send, evaluate, until, key }, openPreview) {
  const box = 'document.querySelector("header").getBoundingClientRect()';
  function move(x, y) {
    return send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  }
  async function wheel(deltaY, x = 20, y = 340) {
    const target = (await evaluate("scrollY")) + deltaY;
    await send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x,
      y,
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
    await openPreview({ width, height: 400, reducedMotion: reduced });
    await until(
      `document.readyState === 'complete' && findButton("Start Scenario")?.checkVisibility({opacityProperty: true, visibilityProperty: true})`,
      "Preview ready",
    );
    await evaluate(`{
      window.slid = false;
      requestAnimationFrame(function observe() {
        const rect = ${box};
        if (rect.top < 0 && rect.bottom > 0) window.slid = true;
        requestAnimationFrame(observe);
      });
    }`);
    await move(60, 36);
    await move(60, 340);
    await settle();
    assert.equal(await evaluate(box + ".top"), 0);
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
    const readingPosition = await evaluate(heading);
    await move(60, 12);
    await settle();
    assert(await evaluate(box + ".bottom <= 0"));
    await evaluate("window.slid = false");
    await move(60, 11);
    await until(box + ".top === 0", "Top edge reveals navigation");
    assert.equal(await evaluate("window.slid"), !reduced);
    assert.equal(await evaluate(heading), readingPosition);
    const library = `document.querySelector('header nav a[href="/library"]')`;
    const [x, y] = await evaluate(`(() => {
      const link = ${library};
      const rect = link.getBoundingClientRect();
      return [rect.x + rect.width / 2, rect.y + rect.height / 2];
    })()`);
    await move(60, 36);
    await move(x, y);
    await move(x, 340);
    await move(x, y);
    await settle();
    const overLibrary = library + '.matches(":hover")';
    assert(await evaluate(overLibrary));
    await evaluate("window.slid = false");
    await move(60, 340);
    await until(box + ".bottom <= 0", "Leaving dismisses navigation");
    assert.equal(await evaluate("window.slid"), !reduced);
    assert.equal(await evaluate(heading), readingPosition);

    async function scrollOverLibrary(message) {
      await move(x, y);
      await wheel(10, x, y);
      await settle();
      assert(await evaluate(overLibrary), message);
    }

    await move(60, 4);
    await until(box + ".top === 0", "Hover again");
    await scrollOverLibrary("Keep temporary navigation usable during scroll");
    await wheel(-5, x, y);
    await move(60, 340);
    await settle();
    assert.equal(await evaluate(box + ".top"), 0);
    await scrollOverLibrary("Keep scroll-revealed navigation usable until exit");
    await move(60, 340);
    await until(box + ".bottom <= 0", "Downward scroll takes effect on exit");

    await move(60, 4);
    await until(box + ".top === 0", "Reveal before scrolling up");
    await move(60, 340);
    await wheel(-5);
    await settle();
    assert.equal(await evaluate(box + ".top"), 0);
    await wheel(10);
    await until(box + ".bottom <= 0", "Hidden before keyboard navigation");
    // Exercise Tab from both a hidden header and a temporary reveal.
    if (width === 390) {
      await move(60, 4);
      await until(box + ".top === 0", "Temporary reveal before Tab");
    }
    await key("Tab", 9);
    await until(
      'document.activeElement.matches("header a") && ' + box + ".top === 0",
      "Visible focused link",
    );
    await key("Tab", 9);
    await move(60, 340);
    await settle();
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
