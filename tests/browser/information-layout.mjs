import assert from "node:assert/strict";

export const desktopPanel = (media) =>
  `innerWidth >= 900 && document.querySelector("${media}").getBoundingClientRect().width > 480`;

export async function checkInformationLayout(
  { send, evaluate, until, click },
  { media, longOptions },
) {
  const card = `document.querySelector("[aria-label='Scenario information'] [aria-expanded=true]")`;
  const region =
    "document.getElementById(" + card + '.getAttribute("aria-controls"))';
  const trigger = 'findButton("Source")';
  const tap = async (label) => {
    const point = await evaluate(
      'window.scrollToHitTarget(findButton("' + label + '"))',
    );
    assert(point, label + " reachable");
    await send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [point],
    });
    await send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  };
  if (!(await evaluate(desktopPanel(media)))) {
    await send("Emulation.setTouchEmulationEnabled", { enabled: true });
    try {
      await tap("Source");
      await until(card + '?.textContent === "Source"', "Tap opens Source");
      assert(
        await evaluate(
          region +
            ".getBoundingClientRect().top >= " +
            trigger +
            ".getBoundingClientRect().bottom",
        ),
        "Source expands below grid",
      );
      await tap("Situation");
      await until(card + '?.textContent === "Situation"', "Tap switches card");
      await tap("Situation");
      await until("!" + card, "Tap collapses card");
    } finally {
      await send("Emulation.setTouchEmulationEnabled", { enabled: false });
    }
    return;
  }
  const challenge =
    "JSON.parse(document.getElementById('verification-data').textContent).session.items[0].challenge";
  const panel = `[...document.querySelectorAll("[aria-labelledby]")].find(node =>
    document.getElementById(node.getAttribute("aria-labelledby"))?.textContent ===
    (findButton("Lock in your call") ? ${challenge}.question : "Results"))`;
  const rows = `${challenge}.options.map(({label}) =>
    findButton("Lock in your call")
      ? [...${panel}.querySelectorAll("input[type=radio]")].map(radio => radio.labels[0]).find(node => node.textContent.includes(label))
      : [...${panel}.querySelector("[role=list]").children].find(node => node.textContent.includes(label)))`;
  const option = rows + "[0]";
  const offset = () =>
    evaluate(
      option +
        ".getBoundingClientRect().top - " +
        panel +
        ".getBoundingClientRect().top",
    );
  assert(await evaluate("!!scrollToHitTarget(" + trigger + ")"));
  const position = await offset();
  await click("Source");
  await until(card + '?.textContent === "Source"', "Source opens");
  await until(
    `!${region}.getAnimations().some(a=>a.playState==="running")`,
    "Card entered",
  );
  assert(
    await evaluate(`(() => {
    const picture=document.querySelector("${media}").getBoundingClientRect();
    const info=${region}.getBoundingClientRect();
    const edge=${panel}.getBoundingClientRect();
    const source=${trigger}.getBoundingClientRect();
    return info.left>=picture.left && info.top>=picture.top && info.bottom<=picture.bottom+1 &&
      info.right<=edge.left && info.bottom>=source.top && info.top<=source.bottom;
  })()`),
    "Source next to trigger inside picture",
  );
  assert.equal(await offset(), position);
  await click("Source");
  if (longOptions) {
    await click("Known facts");
    await until(card + '?.textContent === "Known facts"', "Facts open");
    const before = await offset();
    assert(
      await evaluate(`(() => {
      const info=${region};
      info.scrollTop=info.scrollHeight;
      return info.scrollTop>0 && info.scrollTop + info.clientHeight >= info.scrollHeight - 1;
    })()`),
      "Long facts scroll to last line",
    );
    assert.equal(await offset(), before);
    await click("Known facts");
  }
  if (longOptions) {
    const layout = await evaluate(`(() => {
      const section=${panel};
      const action=findButton("Lock in your call") ?? findButton("Continue");
      const rows=${rows};
      const source=${trigger};
      const y=node=>node.getBoundingClientRect().top-section.getBoundingClientRect().top;
      const footer=()=>[y(action),y(source)];
      const initial=footer();
      const reachable=[...rows,action,...section.querySelectorAll("[aria-expanded]")].every(node => {
        const hit=scrollToHitTarget(node);
        return hit || node.disabled;
      });
      scrollToHitTarget(rows[0]);
      return {reachable,initial,after:footer(),height:section.clientHeight};
    })()`);
    assert(layout.reachable, "Every option and action reachable");
    if (layout.height > 540)
      assert.deepEqual(
        layout.initial,
        layout.after,
        "Options scroll independently",
      );
    if (layout.height < 340)
      assert.notDeepEqual(
        layout.initial,
        layout.after,
        "Short panel scrolls as a whole",
      );
  }
}
