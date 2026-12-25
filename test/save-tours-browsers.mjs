import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { chromium, firefox } from "playwright-core";

const [resultFolder] = process.argv.slice(2);
const pageUrl = pathToFileURL(join(resultFolder, "index.html")).href;
const CODE = '<img src=x onerror="globalThis.hostile=1"><script>globalThis.hostile=1</script>';
const FILE_WITH_CODE = "<img src=x onerror=globalThis.hostile=1>.xlsx";

const readPage = () => ({
  texts: [...document.querySelectorAll("bdi")].map((element) => element.textContent),
  scriptRan: "hostile" in globalThis,
  foreignElements: document.querySelectorAll("script, svg, b, iframe, form, object, embed, link, base, [onerror], [onload]").length,
  addresses: [...document.querySelectorAll("img, a")].map((element) => element.src || element.href),
  brokenPictures: [...document.images].filter((picture) => picture.naturalWidth === 0).length,
  hasStyle: getComputedStyle(document.querySelector(".scenes")).display === "flex",
});

test("the machine has no network", () => {
  assert.deepEqual(Object.keys(networkInterfaces()).filter((name) => name !== "lo"), []);
});

for (const [type, options] of [[chromium, { channel: "chromium" }], [firefox, {}]]) {
  test(`${type.name()} shows the code of a workbook as text and runs none of it`, async () => {
    const browser = await type.launch(options);
    try {
      const page = await browser.newPage();
      const requests = [];
      const problems = [];
      page.on("request", (request) => requests.push(request.url()));
      page.on("console", (message) => problems.push(message.text().slice(0, 200)));
      page.on("dialog", (dialog) => problems.push(dialog.message()));
      await page.goto(pageUrl);
      for (const picture of await page.locator("img").all()) await picture.scrollIntoViewIfNeeded();
      await page.waitForFunction(() => [...document.images].every((picture) => picture.complete));
      const shown = await page.evaluate(readPage);
      assert.ok(shown.texts.filter((text) => text === CODE).length >= 3, "the name of the tour, its description, and the name of the scene");
      assert.ok(shown.texts.includes(`${CODE}\n${CODE}`), "the text box");
      assert.ok(shown.texts.includes(FILE_WITH_CODE), "the name of the file");
      assert.deepEqual([shown.scriptRan, shown.foreignElements, shown.brokenPictures, shown.hasStyle], [false, 0, 0, true]);
      const folderUrl = pageUrl.replace(/index\.html$/, "");
      for (const address of shown.addresses) {
        assert.ok(address.startsWith(folderUrl), address);
        assert.ok(existsSync(new URL(address.split("#")[0])), address);
      }
      assert.deepEqual(requests.filter((address) => !address.startsWith(folderUrl)), []);
      assert.deepEqual(problems, []);
      console.log(`${type.name()} ${browser.version()}: ${shown.texts.length} texts, ${shown.addresses.length} addresses, ${requests.length} requests, 0 to the network`);
    } finally {
      await browser.close();
    }
  });
}
