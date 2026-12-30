import { chromium } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";

const url = process.argv[2];
const server = url
  ? null
  : await preview({
      build: { outDir: "docs" },
      preview: { port: 4199, strictPort: true },
    });
const base = url || "http://localhost:4199/";
const browser = await chromium.launch(
  process.env.BROWSER_PATH
    ? { executablePath: process.env.BROWSER_PATH }
    : { channel: "msedge" },
);
async function check(width, height) {
  const mobile = width < 500;
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: mobile,
    isMobile: mobile,
    locale: "en-GB",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(25000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (m) => {
    // Browsers without a GPU report that reading pixels is slow.
    if (m.type() === "warning" && !m.text().includes("GL Driver Message"))
      errors.push(m.text());
  });
  const settled = async () => {
    // Moves and time changes start loading after a short pause.
    await page.waitForTimeout(300);
    await page.waitForFunction(() => document.querySelector("#loading").hidden);
    assert.equal(await page.isVisible("#status"), false);
  };
  const press = (x, y) =>
    mobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
  const layer = async (id) => {
    if (mobile) await page.click("#menu");
    await page.click(`${mobile ? "#drawer" : "#overlays"} [data-layer=${id}]`);
    await settled();
  };
  await page.goto(base + "#wind,48.857,2.352,5", {
    waitUntil: "domcontentloaded",
  });
  await settled();
  assert.equal(await page.inputValue(".search input"), "Paris");
  await page.waitForSelector("#widget li:nth-child(4)");
  const covered = async () => {
    const filled = await page.evaluate(async () => {
      // Loaded fields are drawn within the next few frames.
      for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
      const heat = document.querySelector("#heat"),
        c = new OffscreenCanvas(heat.width, heat.height),
        pen = c.getContext("2d", { willReadFrequently: true });
      pen.drawImage(heat, 0, 0);
      const d = pen.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) n += d[i] > 0;
      return n / (d.length / 4);
    });
    assert.ok(filled > 0.999, "Weather covers the view: " + filled);
  };
  await covered();

  await press(width * 0.4, height * 0.6);
  assert.match(await page.innerText("#value"), /^\s*\d+ kt$/);
  await layer("temp");
  assert.match(await page.innerText("#value"), /^-?\d+ °C$/);
  await page.click("#legend");
  assert.match(await page.innerText("#value"), /°F$/);
  await page.click("#legend");

  // Every model must run to its own last hour. Runs appear up to 9 hours late.
  const model = async (id) => {
    if (mobile) await page.click("#menu");
    await page.click(`${mobile ? "#drawer" : "#models"} [data-model=${id}]`);
    if (mobile) await page.click("[data-close]");
    await settled();
  };
  const time = (i) =>
    page.evaluate((i) => {
      const range = document.querySelector("#track input");
      range.value = i;
      range.dispatchEvent(new Event("input"));
      return +range.max;
    }, i);
  const lengths = {};
  for (const [id, days] of [
    ["gfs", 16],
    ["ecmwf", 15],
  ]) {
    await model(id);
    const end = (lengths[id] = await time(9999));
    assert.ok(
      end >= days * 24 - 21 && end <= days * 24,
      id + " ends at " + end,
    );
    await settled();
    assert.equal(+(await page.inputValue("#track input")), end);
    assert.match(await page.innerText("#value"), /^-?\d+ °C$/);
    await covered();
  }
  await time(0);
  await settled();

  // The point forecast and the map must agree on temperature.
  const onMap = parseInt(await page.innerText("#value"));
  await page.click("#open");
  await page.waitForSelector(".r-temp td");
  await page.click("[data-step]");
  const inTable = parseInt(
    await page.innerText(".r-temp td:nth-child(" + (await column(page)) + ")"),
  );
  assert.ok(Math.abs(onMap - inTable) <= 4, `map ${onMap}, table ${inTable}`);
  // The rain curve stands above every wet hour only, and more rain is never lower.
  const rain = await page.evaluate(() => {
    const svg = document.querySelector("#scroll .hill"),
      shape = svg.querySelector(".water"),
      floor = +svg.getAttribute("height");
    return [...document.querySelectorAll("#scroll .r-rain td")].map((td, i) => {
      let height = 0;
      while (
        shape?.isPointInFill(
          new DOMPoint(i * 30 + 15, floor - height - 0.25),
        ) &&
        height < floor
      )
        height += 0.5;
      return { mm: +td.innerText, height };
    });
  });
  for (const a of rain) {
    assert.equal(a.height > 0, a.mm > 0, JSON.stringify(a));
    for (const b of rain) assert.ok(a.mm <= b.mm || a.height >= b.height - 0.5);
  }
  await page.click("[data-tab=meteogram]");
  await page.waitForSelector(".r-graph svg");
  await page.selectOption("#tabs select", "gfs");
  await page.waitForSelector(".r-graph svg");
  await settled();
  await page.click("[data-tab=basic]");
  await page.click(".r-temp td:nth-child(9)");
  assert.notEqual(await page.inputValue("#track input"), "0");
  await settled();

  // Models share one time axis, so equal hours line up.
  await page.click("[data-compare]");
  await page.waitForSelector("#board .model .r-temp");
  const models = () =>
    page.$$eval("#board .model", (list) => list.map((m) => m.dataset.model));
  const listed = await models();
  assert.deepEqual(listed.slice(0, 3), ["ecmwf", "gfs", "wn3"]);
  assert.ok(listed.length >= 10, "Models: " + listed);
  // Slow or missing update times must not hold up the tables, so allow a few gaps.
  await page.waitForFunction(
    (n) =>
      [...document.querySelectorAll("#board .updated")].filter((el) =>
        /^Updated (just now|\d+ (min|h|days) ago)$/.test(el.textContent),
      ).length >=
      n - 3,
    listed.length,
  );
  const aligned = () =>
    page.$$eval("#board .shift", (rows) =>
      rows.map((r) => {
        const table = r.querySelector("table"),
          hours = [...r.querySelectorAll(".r-hour td")],
          line = r.querySelector(".cursor").getBoundingClientRect().left;
        const c = hours.find((h) => h.getBoundingClientRect().right > line);
        return c && table ? c.textContent : null;
      }),
    );
  const hours = new Set((await aligned()).filter(Boolean));
  assert.equal(hours.size, 1, "Hours at the cursor: " + [...hours]);
  // Names stay in view at the far end, also for models that stop early.
  const names = await page.$eval("#board .stack", (pane) => {
    pane.scrollLeft = pane.scrollWidth;
    const left = [...pane.querySelectorAll("h2, .rows")].map(
      (h) => h.getBoundingClientRect().left,
    );
    const moved = pane.scrollLeft;
    pane.scrollLeft = 0;
    return { left, moved };
  });
  assert.ok(names.moved > 1000);
  assert.ok(names.left.every((x) => Math.abs(x) < 1));
  // A slanted trackpad swipe moves the tables in its main direction only.
  if (!mobile) {
    const position = () =>
      page.evaluate(() => [
        document.querySelector("#board .stack").scrollLeft,
        document.querySelector("#board").scrollTop,
      ]);
    const swipe = async (x, y) => {
      await page.waitForTimeout(400);
      const [left, top] = await position();
      for (let i = 0; i < 8; i++) await page.mouse.wheel(x, y);
      await page.waitForTimeout(400);
      const now = await position();
      return [now[0] - left, now[1] - top];
    };
    await page.mouse.move(width / 2, height / 2);
    const across = await swipe(40, 9),
      down = await swipe(9, 40);
    assert.ok(across[0] > 200 && across[1] === 0, "Sideways: " + across);
    assert.ok(down[1] > 200 && down[0] === 0, "Down: " + down);
    await page.evaluate(() => {
      document.querySelector("#board .stack").scrollLeft = 0;
      document.querySelector("#board").scrollTop = 0;
    });
  }
  await page.click("#board [data-pin=icon]");
  assert.equal((await models())[0], "icon");
  await page.click("#board [data-hide=gfs]");
  assert.equal((await models()).includes("gfs"), false);
  await page.click("#board .hidden-models [data-hide=gfs]");
  assert.equal((await models()).length, listed.length);
  await page.click("#board [data-pin=icon]");
  await page.click("#board [data-step]");
  await page.click("#board [data-view=meteogram]");
  await page.waitForSelector("#board .r-graph svg");
  await page.keyboard.press("Escape");
  assert.equal(await page.isVisible("#compare"), false);
  assert.equal(await page.isVisible("#detail"), true);
  await page.keyboard.press("Escape");
  assert.equal(await page.isVisible("#detail"), false);

  const before = +(await page.inputValue("#track input"));
  if (mobile)
    await page.evaluate(
      () => (document.querySelector("#scroller").scrollLeft += 300),
    );
  else {
    const box = await page.locator("#track").boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + 20);
  }
  await page.waitForFunction(
    (v) => +document.querySelector("#track input").value > v + 20,
    before,
  );
  await settled();
  const at = await page.inputValue("#track input");
  await page.click("#play");
  await page.waitForFunction(
    (v) => +document.querySelector("#track input").value >= +v + 6,
    at,
  );
  await page.click("#play");
  await settled();

  await page.fill(".search input", "Tokyo");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".r-temp td");
  assert.match(page.url(), /#temp,3\d\.\d+,139\./);
  await settled();
  await page.keyboard.press("Escape");
  for (const id of ["rain", "clouds", "waves"]) await layer(id);
  // The radar shows the last two hours and reads a value at a point.
  await layer("radar");
  assert.match(await page.innerText("#radar output"), /\d min ago$/);
  assert.equal(await page.isVisible("#timeline"), false);
  await press(width * 0.4, height * 0.6);
  await page.waitForFunction(() =>
    /dBZ|Dry|No coverage/.test(document.querySelector("#value").innerText),
  );
  await page.click("#radar-play");
  await page.waitForFunction(
    () => +document.querySelector("#radar input").value === 3,
  );
  await page.click("#radar-live");
  assert.equal(await page.getAttribute("#radar-live", "aria-pressed"), "true");
  await layer("wind");
  assert.equal(await page.isVisible("#timeline"), true);
  // Street level still shows weather.
  await page.evaluate(() => (location.hash = "wind,48.85660,2.35220,16"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await settled();
  assert.match(page.url(), /,16$/);
  await covered();
  assert.deepEqual(errors, []);
  console.log(width, height, "passed", {
    onMap,
    inTable,
    lengths,
    models: listed.length,
  });
  await context.close();
}
const column = (page) =>
  page.evaluate(() => {
    const x = parseFloat(document.querySelector("#cursor").style.left);
    return Math.floor(x / 30) + 1;
  });
try {
  // Both sizes run together, each in its own browser context.
  const results = await Promise.allSettled([check(1366, 800), check(390, 844)]);
  for (const r of results)
    if (r.status === "rejected") {
      console.error(r.reason);
      process.exitCode = 1;
    }
} finally {
  await browser.close();
  await server?.close();
}
