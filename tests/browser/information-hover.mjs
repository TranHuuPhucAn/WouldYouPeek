import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

function sampleHover() {
  window.hoverFrames = null;
  const button = findButton("Situation");
  button.addEventListener(
    "pointerenter",
    () => {
      const start = performance.now();
      window.hoverFrames = [];
      function sample() {
        const elapsed = performance.now() - start;
        const line = button
          .querySelector('[role="presentation"]')
          .getBoundingClientRect();
        const card = document.getElementById(
          button.getAttribute("aria-controls"),
        );
        const style = card && getComputedStyle(card);
        window.hoverFrames.push({
          elapsed,
          fill: line.width / button.clientWidth,
          opacity: style && Number(style.opacity),
          left: card && card.getBoundingClientRect().left,
        });
        if (elapsed < 430) requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    },
    { once: true },
  );
}

export async function checkInformationHover(
  { send, evaluate, until, click, key },
  reducedMotion = false,
) {
  const move = (x, y) =>
    send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  async function hover(label) {
    await until(
      `!!scrollToHitTarget(findButton("${label}"))`,
      label + " reachable",
    );
    const { x, y } = await evaluate(
      `scrollToHitTarget(findButton("${label}"))`,
    );
    await move(x, y);
  }
  await move(1, 1);
  await evaluate(`(${sampleHover})()`);
  await hover("Situation");
  await until("window.hoverFrames?.at(-1)?.elapsed >= 430", "hover sampled");
  const frames = await evaluate("window.hoverFrames");
  const opened = frames.find((f) => f.opacity !== null);
  assert(opened && Math.abs(opened.elapsed - 200) < 65, JSON.stringify(frames));
  assert(Math.abs(frames.at(-1).fill - 1) < 0.01);
  assert.equal(frames.at(-1).opacity, 1);
  if (reducedMotion) {
    assert(
      frames.every(
        (f) =>
          (f.fill === 0 || Math.abs(f.fill - 1) < 0.01) &&
          (f.opacity === null || (f.opacity === 1 && f.left === opened.left)),
      ),
    );
    await click("Situation");
    assert(await evaluate('findButton("Situation").ariaPressed === "true"'));
    await move(1, 1);
    await key("Escape", 27);
    return;
  } else {
    assert(frames.some((f) => f.fill > 0 && f.fill < 1 && f.opacity === null));
    const visible = frames.find((f) => f.opacity === 1);
    assert(Math.abs(visible.elapsed - opened.elapsed - 150) < 65);
    assert(
      frames.some(
        (f) => f.opacity > 0 && f.opacity < 1 && f.left > visible.left,
      ),
    );
  }
  const open = (label) => `findButton("${label}").ariaExpanded === "true"`;
  const pinned = (label) => `findButton("${label}").ariaPressed === "true"`;
  const closed = `!document.querySelector('[aria-label="Scenario information"] [aria-expanded="true"]')`;
  assert(!(await evaluate(pinned("Situation"))));
  const heading = await evaluate(`(() => {
    const title = document.getElementById(findButton("Situation").getAttribute("aria-controls")).getBoundingClientRect();
    return {x:title.left+23, y:title.top+30};
  })()`);
  await move(heading.x, heading.y);
  for (const type of ["mousePressed", "mouseReleased"])
    await send("Input.dispatchMouseEvent", {
      type,
      ...heading,
      button: "left",
      clickCount: 2,
    });
  assert.equal(await evaluate("getSelection().toString().trim()"), "Situation");
  await hover("Source");
  await delay(90);
  assert(await evaluate(open("Situation")));
  await until(open("Source"), "Source replaces Situation");
  assert(!(await evaluate(open("Situation"))));
  const sourceCard =
    'document.getElementById(findButton("Source").getAttribute("aria-controls"))';
  const point = await evaluate(`(() => {
    const card = ${sourceCard};
    const rect = card.getBoundingClientRect();
    return [rect.x+20, rect.y+20];
  })()`);
  await move(...point);
  await delay(250);
  await evaluate(`(${sourceCard}.querySelector("a") || ${sourceCard}).focus()`);
  await move(1, 1);
  await delay(250);
  assert(await evaluate(open("Source")));
  await evaluate("document.activeElement.blur()");
  await until(closed, "preview dismissed after leaving");
  await hover("Situation");
  await delay(70);
  await move(1, 1);
  await delay(240);
  assert(await evaluate(closed));
  assert.equal(
    await evaluate(
      'findButton("Situation").querySelector("[role=presentation]").getBoundingClientRect().width',
    ),
    0,
  );
  await hover("Known facts");
  await delay(80);
  await click("Known facts");
  assert(await evaluate(pinned("Known facts")));
  await hover("Situation");
  await delay(240);
  assert(await evaluate(pinned("Known facts")));
  await click("Situation");
  assert(await evaluate(pinned("Situation")));
  for (const type of ["mousePressed", "mouseReleased"])
    await send("Input.dispatchMouseEvent", {
      type,
      x: 1,
      y: 1,
      button: "left",
      clickCount: 1,
    });
  assert(await evaluate(closed));
  await move(1, 1);
  await hover("Source");
  await until(open("Source"), "Source opens");
  await click("Source");
  assert(await evaluate(pinned("Source")));
  await move(1, 1);
  await key("Escape", 27);
}
