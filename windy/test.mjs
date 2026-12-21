import { chromium } from "playwright";
import assert from "node:assert/strict";
import path from "node:path";
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
});
try {
  for (const width of [1250, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: 844 },
      isMobile: width < 500,
      hasTouch: width < 500,
    });
    const errors = [];
    page.on("pageerror", (err) => {
      console.log(err.message);
      errors.push(err.message);
    });
    page.setDefaultTimeout(23000);
    await page.route("https://localhost/**", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/leaflet.css">
 <style>body{margin:0;font:14px system-ui}#map{height:100vh;background:#acbfcb}#panel{position:absolute;z-index:1000;right:0;top:0;width:min(400px,100%);background:#233245;color:white}.plugin__title,.plugin__mobile-header{display:none}@media(max-width:500px){#panel{bottom:0;top:auto}}</style>
 <div id="map"></div><div id="panel"></div><script src="/leaflet.js"></script>`,
        });
      const file = {
        "/leaflet.js": "../node_modules/leaflet/dist/leaflet.js",
        "/leaflet.css": "../node_modules/leaflet/dist/leaflet.css",
        "/plugin.js": "dist/plugin.min.js",
      }[url.pathname];
      return file ? route.fulfill({ path: path.resolve(file) }) : route.abort();
    });
    await page.goto("https://localhost/");
    await page.evaluate(async () => {
      const map = L.map("map").setView([48.85, 2.35], 6);
      const state = { timestamp: Date.now(), particlesAnim: "intensive" };
      window.W = {
        map: { map },
        colors: {
          wind: { RGBA: (v) => [v, 20, 30, 255] },
          temp: { RGBA: (v) => [10, v - 200, 60, 255] },
        },
        singleclick: { singleclick: new L.Evented() },
        broadcast: {},
        store: Object.assign(new L.Evented(), {
          get: (k) => state[k],
          set(k, v) {
            state[k] = v;
            this.fire(k);
          },
        }),
      };
      const { default: Plugin, __pluginConfig } = await import("/plugin.js");
      window.plugin = new Plugin({ target: document.querySelector("#panel") });
      plugin.onopen();
      map.on("click", (e) =>
        W.singleclick.singleclick.fire(__pluginConfig.name, {
          lat: e.latlng.lat,
          lon: e.latlng.lng,
        }),
      );
    });
    await page.waitForSelector(".summary");
    assert.equal(await page.locator(".days button").count(), 15);
    assert.ok((await page.locator(".chart .icon svg").count()) > 300);
    await page.locator(".modes button").nth(1).click();
    await page.waitForSelector(".aero-wn3-trails");
    assert.equal(
      await page.evaluate(() => W.store.get("particlesAnim")),
      "off",
    );
    await page.locator(".modes button").nth(2).click();
    await page.locator(".days button").last().click();
    await page.waitForSelector(".days button:last-child[aria-pressed=true]");
    await page.locator(".days button").nth(1).click();
    await page.waitForSelector(".days button:nth-child(2)[aria-pressed=true]");
    await page.locator(".top button").click();
    await page.waitForSelector('.summary:has-text("mph")');
    await page.screenshot({ path: "../windy" + width + ".png" });
    const before = await page.innerText(".loc");
    if (width < 500) await page.touchscreen.tap(120, 220);
    else await page.mouse.click(260, 280);
    await page.waitForFunction(
      (before) => document.querySelector(".loc").innerText !== before,
      before,
    );
    await page.waitForSelector(".summary");
    console.log(width, await page.innerText(".summary"));
    await page.evaluate(() => plugin.$destroy());
    assert.equal(
      await page.evaluate(() => W.store.get("particlesAnim")),
      "intensive",
    );
    assert.equal(
      await page
        .locator(".aero-wn3-marker,.aero-wn3-field,.aero-wn3-trails")
        .count(),
      0,
    );
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
