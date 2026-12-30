import { chromium } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({
  build: { outDir: "docs" },
  preview: { port: 4200, strictPort: true },
});
const browser = await chromium.launch(
  process.env.BROWSER_PATH
    ? { executablePath: process.env.BROWSER_PATH }
    : { channel: "msedge" },
);
try {
  const page = await browser.newPage({ locale: "en-GB" });
  await page.addInitScript(() => localStorage.setItem("aero:model", '"wn3"'));
  page.setDefaultTimeout(12000);
  const home = "http://localhost:4200/#temp,48.857,2.352,5";
  const counts = [];
  let limited = false;
  await page.route(
    "https://ensemble-api.open-meteo.com/v1/**",
    async (route) => {
      const lats = new URL(route.request().url()).searchParams
        .get("latitude")
        .split(",")
        .map(Number);
      const n = lats.length;
      counts.push(n);
      if (limited)
        return route.fulfill({
          status: 429,
          headers: { "Retry-After": "30" },
          body: "Rate limited",
        });
      const time = Array.from(
        { length: 384 },
        (_, i) => 3600 * (Math.floor(Date.now() / 3600000) + i),
      );
      // Temperature equals latitude, which exposes a flipped or shifted grid.
      const hourly = (lat) => ({
        time,
        // The run ends before the last calendar day does.
        temperature_2m: time.map((_, i) => (i < 340 ? lat : null)),
        wind_speed_10m: time.map(() => 12),
        wind_direction_10m: time.map(() => 45),
        precipitation: time.map(() => 0),
        weather_code: time.map(() => 0),
        cloud_cover: time.map(() => 10),
        rain: time.map(() => 0),
        snowfall: time.map(() => 0),
        pressure_msl: time.map(() => 1015),
        relative_humidity_2m: time.map(() => 60),
        apparent_temperature: time.map(() => lat),
      });
      await route.fulfill({
        json: lats.map((lat) => ({ hourly: hourly(lat) })),
      });
    },
  );
  const ready = () =>
    page.waitForFunction(
      () =>
        document
          .querySelector("#heat")
          .getContext("2d")
          .getImageData(20, 20, 1, 1).data[3] > 0,
    );
  const pan = async () => {
    await page.mouse.move(800, 350);
    await page.mouse.down();
    await page.mouse.move(420, 350, { steps: 8 });
    // A pause stops the map from gliding past the loaded samples.
    await page.waitForTimeout(150);
    await page.mouse.up();
  };
  await page.goto(home, {
    waitUntil: "domcontentloaded",
  });
  await ready();
  assert.equal(counts[0], 1);
  assert.ok(counts[1] <= 70);
  assert.equal(await page.getAttribute("#track input", "max"), "339");
  await page.mouse.click(640, 360);
  const lat = parseFloat(page.url().split(",")[1]);
  const shown = parseInt(await page.innerText("#value"));
  assert.ok(Math.abs(shown - lat) <= 1, `${shown} at latitude ${lat}`);
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready();
  assert.equal(counts.length, 2);
  limited = true;
  await pan();
  await page.waitForSelector("#status:not([hidden])");
  assert.match(await page.innerText("#status"), /Retrying/);
  await page.mouse.click(400, 415);
  await page.click("#open");
  await page.waitForFunction(() =>
    /Estimated/.test(document.querySelector("#detail").textContent),
  );
  await page.waitForSelector(".r-temp td");
  // A refused WeatherNext 3 request must not hide the other models.
  await page.click("[data-compare]");
  await page.waitForSelector("#board [data-model=ecmwf] .r-temp");
  assert.match(await page.innerText("#board [data-model=wn3] h2"), /estimated/);
  await page.click("#close-compare");
  // The address now holds the panned view, so return to the cached one.
  await page.goto("about:blank");
  await page.goto(home, { waitUntil: "domcontentloaded" });
  await ready();
  await pan();
  await page.waitForTimeout(1300);
  assert.equal(counts.length, 3);
  console.log(
    "Forecast locations per request",
    counts,
    "Cache, 429 cooldown and estimates passed",
  );
} finally {
  await browser.close();
  await server.close();
}
