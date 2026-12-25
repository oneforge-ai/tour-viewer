import assert from "node:assert/strict";
import { openAsBlob, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright-core";

const [workbookPath, pictureFolder] = process.argv.slice(2);
const pageUrl = new URL("../index.html", import.meta.url);

async function expectedFile() {
  const script = readFileSync(fileURLToPath(pageUrl), "utf8").split("<script>")[1].split("</script>")[0];
  const { readWorkbook, distinctPlaces, placesCsv } = new Function("document", `${script}
return { readWorkbook, distinctPlaces, placesCsv };`)(undefined);
  const places = distinctPlaces((await readWorkbook(await openAsBlob(workbookPath))).places);
  assert.ok(places.length > 0, "the workbook has saved places");
  return { count: places.length, bytes: Buffer.from(placesCsv(places), "utf8") };
}

const expected = await expectedFile();

test("the machine has no network", () => {
  assert.deepEqual(Object.keys(networkInterfaces()).filter((name) => name !== "lo"), []);
});

for (const [type, options] of [[chromium, { channel: "chromium" }], [firefox, {}], [webkit, {}]]) {
  test(`${type.name()} saves the places as a CSV file`, async () => {
    const browser = await type.launch(options);
    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
      const errors = [];
      const addresses = [];
      context.on("console", (message) => {
        if (message.type() === "error" || /content.security.policy/i.test(message.text())) errors.push(message.text().slice(0, 200));
      });
      context.on("weberror", (error) => errors.push(String(error.error())));
      context.on("request", (request) => addresses.push(request.url().slice(0, 80)));

      const page = await context.newPage();
      await page.goto(pageUrl.href);
      const button = page.getByRole("button", { name: "Save the places and their coordinates (CSV)" });
      assert.equal(await button.count(), 0);
      await page.locator("#file").setInputFiles(workbookPath);
      await page.locator("#result .facts").waitFor({ timeout: 10_000 });
      assert.equal(await button.count(), 1);

      const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
      assert.equal(download.suggestedFilename(), basename(workbookPath).replace(/\.xlsx$/, ".places.csv"));
      const csvPath = join(pictureFolder, `${type.name()}-places.csv`);
      await download.saveAs(csvPath);
      assert.ok(readFileSync(csvPath).equals(expected.bytes), "the file of the browser has the expected bytes");

      const errorsBeforeScreenshot = [...errors];
      await page.locator("#result .facts").screenshot({ path: join(pictureFolder, `${type.name()}-places.png`) });
      assert.deepEqual(errorsBeforeScreenshot, []);
      assert.deepEqual(addresses.filter((address) => !/^(file|data|blob):/.test(address)), []);
      console.log(`${type.name()} ${browser.version()}: ${expected.count} places, ${expected.bytes.length} bytes`);
    } finally {
      await browser.close();
    }
  });
}
