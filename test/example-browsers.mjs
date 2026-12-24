import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright-core";

const [workbookPath, pictureFolder] = process.argv.slice(2);
const pageUrl = new URL("../index.html", import.meta.url);
const exampleBytes = Buffer.from(/const EXAMPLE = "([^"]+)"/.exec(readFileSync(fileURLToPath(pageUrl), "utf8"))[1], "base64");
const NOTICE = "This is an example";

async function readResult() {
  const images = [...document.querySelectorAll("#result .scenes img")];
  await Promise.allSettled(images.map((image) => image.decode()));
  return {
    names: [...document.querySelectorAll("#result h2")].map((title) => title.textContent),
    pictures: images.filter((image) => image.naturalWidth > 1 && image.clientWidth > 1).length,
    words: document.body.innerText,
  };
}

test("the machine has no network", () => {
  assert.deepEqual(Object.keys(networkInterfaces()).filter((name) => name !== "lo"), []);
});

for (const [type, options] of [[chromium, { channel: "chromium" }], [firefox, {}], [webkit, {}]]) {
  test(`${type.name()} shows the example, saves it, and replaces it with a selected file`, async () => {
    const browser = await type.launch(options);
    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
      const errors = [];
      context.on("console", (message) => {
        if (message.type() === "error" || /content.security.policy/i.test(message.text())) errors.push(message.text().slice(0, 200));
      });
      context.on("weberror", (error) => errors.push(String(error.error())));
      const page = await context.newPage();
      await page.goto(pageUrl.href);

      await page.getByRole("button", { name: "Show an example" }).click();
      await page.locator("#result .facts").waitFor({ timeout: 10_000 });
      const example = await page.evaluate(readResult);
      assert.deepEqual([example.names, example.pictures], [["Ten large cities of the world"], 4]);
      assert.ok(example.words.includes(NOTICE));
      const errorsOfExample = [...errors];
      await page.screenshot({ path: join(pictureFolder, `${type.name()}-example.png`), fullPage: true });

      const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Save the example workbook" }).click()]);
      assert.equal(download.suggestedFilename(), "example-tour.xlsx");
      assert.ok(readFileSync(await download.path()).equals(exampleBytes));

      await page.locator("#file").setInputFiles(workbookPath);
      await page.getByText(NOTICE).waitFor({ state: "detached", timeout: 10_000 });
      await page.locator("#result .facts").waitFor({ timeout: 10_000 });
      const selected = await page.evaluate(readResult);
      assert.ok(selected.pictures > 0);
      assert.ok(!selected.names.includes(example.names[0]));
      assert.ok(!selected.words.includes(NOTICE));
      assert.deepEqual(errorsOfExample, []);
      console.log(`${type.name()} ${browser.version()}: example ${example.pictures} pictures, saved ${exampleBytes.length} bytes, then ${selected.names.length} tours and ${selected.pictures} pictures of the selected file`);
    } finally {
      await browser.close();
    }
  });
}
