import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Buffer } from "node:buffer";
import process from "node:process";
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || undefined,
});
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  await page.goto(
    process.env.DEMO_URL || "https://wiktorkulas51.github.io/pdf-insight/",
  );
  const upload = page.locator("input[type=file]");
  await upload.setInputFiles({
    name: "invalid.txt",
    mimeType: "text/plain",
    buffer: Buffer.from([0]),
  });
  await page.getByText("Analiza nie powiodła się").waitFor();
  await page.getByRole("button", { name: "Wróć" }).click();
  const start = Date.now();
  await page.getByText("Wypróbuj na przykładzie").click();
  await page.locator("article,.bad").first().waitFor({ timeout: 95000 });
  if (await page.locator(".bad").count())
    throw new Error(await page.locator(".busy").innerText());
  const elapsed = Date.now() - start;
  assert.equal(
    await page.locator("body").evaluate((body) => body.scrollWidth),
    360,
  );
  await page.getByRole("tab", { name: "JSON", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByText("Pobierz JSON").click();
  const result = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  );
  assert.deepEqual(result, JSON.parse(await page.locator("pre").innerText()));
  assert.equal(result.document.pages, 1);
  assert.ok(
    result.amounts.some((a) => a.value === 18000 && a.currency === "PLN"),
  );
  await page.reload();
  await page.getByRole("button", { name: /Historia/ }).click();
  await page.getByText("Oferta Forma Studio.pdf").click();
  await page.locator("article").waitFor();
  process.stdout.write("OK, czas analizy: " + elapsed + " ms\n");
  assert.ok(elapsed < 30000, "Przekroczono próg 30 sekund");
} finally {
  await browser.close();
}
