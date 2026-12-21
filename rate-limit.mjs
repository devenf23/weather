import { chromium } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({
  build: { outDir: "docs" },
  preview: { port: 4200, strictPort: true },
});
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage();
  const counts = [];
  let limited = false;
  await page.route("https://ensemble-api.open-meteo.com/**", async (route) => {
    const n = new URL(route.request().url()).searchParams
      .get("latitude")
      .split(",").length;
    counts.push(n);
    if (limited)
      return route.fulfill({
        status: 429,
        headers: { "Retry-After": "30" },
        body: "Rate limited",
      });
    const time = Array.from(
      { length: 144 },
      (_, i) => 3600 * (Math.floor(Date.now() / 3600000) + i),
    );
    const hourly = {
      time,
      temperature_2m: time.map(() => 14),
      wind_speed_10m: time.map(() => 12),
      wind_direction_10m: time.map(() => 45),
      precipitation: time.map(() => 0),
    };
    await route.fulfill({
      json: Array.from({ length: n }, () => ({ hourly })),
    });
  });
  const ready = () =>
    page.waitForFunction(
      () =>
        document
          .querySelector("#heat")
          .getContext("2d")
          .getImageData(20, 20, 1, 1).data[3] > 0,
    );
  await page.goto("http://localhost:4200/", { waitUntil: "domcontentloaded" });
  await ready();
  assert.equal(counts[0], 1);
  assert.ok(counts[1] <= 49);
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready();
  assert.equal(counts.length, 2);
  limited = true;
  await page.mouse.click(525, 415);
  await page.waitForSelector("#status:not([hidden])");
  assert.match(await page.innerText("#status"), /Retrying/);
  await page.waitForFunction(() =>
    document.querySelector("#value").textContent.includes("≈"),
  );
  await page.click("#forecast");
  assert.match(await page.innerText("#detail"), /Estimated/);
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready();
  await page.mouse.click(400, 415);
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
