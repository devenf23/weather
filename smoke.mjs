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
const browser = await chromium.launch({ channel: "msedge" });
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
  page.on("console", (m) => m.type() === "warning" && errors.push(m.text()));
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
  const filled = await page.evaluate(() => {
    const c = document.querySelector("#heat"),
      d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) n += d[i] > 0;
    return n / (d.length / 4);
  });
  assert.ok(filled > 0.999, "Weather covers the view: " + filled);

  await press(width * 0.4, height * 0.6);
  assert.match(await page.innerText("#value"), /^\s*\d+ kt$/);
  await layer("temp");
  assert.match(await page.innerText("#value"), /^-?\d+ °C$/);
  await page.click("#legend");
  assert.match(await page.innerText("#value"), /°F$/);
  await page.click("#legend");

  // The point forecast and the map must agree on temperature.
  const onMap = parseInt(await page.innerText("#value"));
  await page.click("#open");
  await page.waitForSelector(".r-temp td");
  await page.click("[data-step]");
  const inTable = parseInt(
    await page.innerText(".r-temp td:nth-child(" + (await column(page)) + ")"),
  );
  assert.ok(Math.abs(onMap - inTable) <= 4, `map ${onMap}, table ${inTable}`);
  await page.click("[data-tab=meteogram]");
  await page.waitForSelector(".r-graph svg");
  await page.selectOption("#tabs select", "gfs");
  await page.waitForSelector(".r-graph svg");
  await settled();
  await page.click("[data-tab=basic]");
  await page.click(".r-temp td:nth-child(9)");
  assert.notEqual(await page.inputValue("#track input"), "0");
  await settled();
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
  assert.deepEqual(errors, []);
  console.log(width, height, "passed", { onMap, inTable });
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
