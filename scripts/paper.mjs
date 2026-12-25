import { chromium } from "playwright";
import assert from "node:assert/strict";
import process from "node:process";

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || undefined,
});
try {
  const url = process.env.DEMO_URL || "http://localhost:5188/pdf-insight/";
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "no-preference",
  });
  page.setDefaultTimeout(8000);
  await page.goto(url);
  const canvas = page.locator(".paper-field canvas[data-ready]");
  await canvas.waitFor({ state: "attached" });
  const clip = { x: 0, y: 180, width: 320, height: 520 };
  const pixels = () => page.screenshot({ clip });
  const start = await pixels();
  await page.waitForTimeout(600);
  assert.ok(!start.equals(await pixels()), "Shader must animate while idle");
  await page.mouse.move(110, 410);
  const drop = page.locator(".drop");
  await drop.dispatchEvent("dragover", { clientX: 700, clientY: 490 });
  await page.locator("canvas[data-dragging=true]").waitFor();
  await drop.dispatchEvent("dragleave");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(250);
  const still = await pixels();
  await page.mouse.move(230, 260);
  await page.waitForTimeout(400);
  assert.ok(
    still.equals(await pixels()),
    "Reduced motion must freeze the canvas",
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.route("**/analyze", () => {});
  await page.locator(".sample").click();
  await page.locator("canvas[data-paused=true]").waitFor();
  await page.waitForTimeout(250);
  const paused = await pixels();
  await page.waitForTimeout(350);
  assert.ok(paused.equals(await pixels()), "Shader must pause during analysis");
  await page.getByText("Anuluj").click();
  await page.locator("canvas[data-paused=false]").waitFor();
  await page.waitForTimeout(350);
  assert.ok(
    !paused.equals(await pixels()),
    "Animation must resume on cancellation",
  );
  const fallback = await browser.newPage();
  await fallback.addInitScript(() => {
    const canvas = globalThis.HTMLCanvasElement.prototype;
    const original = canvas.getContext;
    canvas.getContext = function (type, ...args) {
      return type === "webgl2" ? null : original.call(this, type, ...args);
    };
  });
  await fallback.goto(url);
  await fallback.locator(".paper-field canvas:not([data-ready])").waitFor();
  await fallback.getByText("Wybierz plik").click({ trial: true });
  process.stdout.write(
    "OK: motion, drag, reduced motion, analysis pause, recovery and CSS fallback.\n",
  );
} finally {
  await browser.close();
}
