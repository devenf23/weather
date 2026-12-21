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
const browser = await chromium.launch({ channel: "msedge" });
try {
  for (const [width, height] of [
    [1366, 800],
    [390, 844],
  ]) {
    const mobile = width < 500;
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: mobile,
      isMobile: mobile,
    });
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.goto(url || "http://localhost:4199/", {
      waitUntil: "domcontentloaded",
    });
    const ready = () =>
      page.waitForFunction(
        () =>
          document.querySelector("#value").textContent.includes("°C") ||
          document.querySelector("#value").textContent.includes("km/h"),
      );
    await ready();
    await page.waitForFunction(
      () =>
        document
          .querySelector("#heat")
          .getContext("2d")
          .getImageData(5, 5, 1, 1).data[3] > 0,
    );
    assert.equal(await page.innerText("#place"), "Paris");
    await page.click("#wind");
    await page.click("#forecast");
    await page.click('[data-detail="1"]');
    await page.locator("[data-time]").first().click();
    assert.notEqual(await page.inputValue("input[type=range]"), "0");
    await page.click("#now");
    const pos = [width * 0.31, height * 0.58];
    if (mobile) await page.touchscreen.tap(...pos);
    else await page.mouse.click(...pos);
    await page.waitForFunction(
      () => document.querySelector("#place").textContent !== "Paris",
    );
    await ready();
    await page.fill(".search input", "Tokyo");
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      () => document.querySelector("#place").textContent === "Tokyo",
    );
    await ready();
    assert.deepEqual(errors, []);
    console.log(width, height, "passed", await page.innerText("#value"));
    await page.close();
  }
} finally {
  await browser.close();
  await server?.close();
}
