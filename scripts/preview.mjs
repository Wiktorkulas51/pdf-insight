import { chromium } from "playwright";
import assert from "node:assert/strict";
import process from "node:process";
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || undefined,
});
try {
  const fixture = await browser.newPage();
  await fixture.setContent(
    Array.from(
      { length: 12 },
      (_, i) =>
        '<section style="page-break-after:always">Page ' +
        (i + 1) +
        " " +
        (i === 10 ? "13100 PLN" : "Report") +
        "</section>",
    ).join(""),
  );
  const buffer = await fixture.pdf();
  await fixture.close();
  const page = await browser.newPage({
    viewport: { width: 1280, height: 840 },
  });
  page.setDefaultTimeout(7500);
  let workers = 0;
  page.on("worker", () => workers++);
  await page.addInitScript(() => {
    const original = globalThis.File.prototype.arrayBuffer;
    globalThis.File.prototype.arrayBuffer = function () {
      globalThis.document.documentElement.dataset.reads = String(
        Number(globalThis.document.documentElement.dataset.reads || 0) + 1,
      );
      return original.call(this);
    };
  });
  await page.route("**/analyze", (route) => {
    const { fileName, pages } = route.request().postDataJSON();
    return route.fulfill({
      json: {
        document: {
          fileName,
          pages,
          language: "en",
          type: "raport",
          title: "Report",
          date: null,
        },
        summary: "First. Second. Third.",
        keyPoints: [],
        entities: { organizations: [], people: [] },
        dates: [],
        keywords: [],
        amounts: [{ value: 13100, currency: "PLN", context: "Fee" }],
      },
    });
  });
  await page.goto(process.env.DEMO_URL || "http://localhost:5188/pdf-insight/");
  await page
    .locator("input[type=file]")
    .setInputFiles({ name: "report.pdf", mimeType: "application/pdf", buffer });
  await page.waitForFunction(
    () => globalThis.document.querySelector("aside canvas")?.width > 400,
  );
  const reads = () => page.locator("html").getAttribute("data-reads");
  const initialWorkers = workers;
  const initialReads = await reads();
  const height = async () =>
    page.locator("aside").evaluate((el) => el.clientHeight);
  const initialHeight = await height();
  for (let i = 2; i <= 6; i++) {
    await page.getByLabel("Następna strona").click();
    await page.getByText(i + " / 12", { exact: true }).waitFor();
    assert.equal(await height(), initialHeight);
  }
  await page.getByRole("tab", { name: "Podsumowanie" }).focus();
  await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "Pokaż stronę 11" }).click();
  await page.getByText("11 / 12", { exact: true }).waitFor();
  await page.getByLabel("Następna strona").click();
  await page.getByText("12 / 12", { exact: true }).waitFor();
  assert.equal(
    await page
      .getByLabel("Następna strona")
      .evaluate((el) => el === el.ownerDocument.activeElement),
    true,
  );
  assert.equal(workers, initialWorkers);
  assert.equal(await reads(), initialReads);
  process.stdout.write(
    "OK. 7 zmian strony, 0 nowych workerów, 0 dodatkowych odczytów pliku.\n",
  );
} finally {
  await browser.close();
}
