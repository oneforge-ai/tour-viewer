import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { chromium, firefox, webkit } from "playwright-core";
import { PAYLOADS, workbookWithTextInEachPlace } from "./hostile-workbooks.mjs";

const [copyFolder] = process.argv.slice(2);
const pageUrl = new URL("../index.html", import.meta.url).href;
const ANY_NETWORK_ADDRESS = "http://hostile.example/picture.png";

const workbooks = await Promise.all(PAYLOADS.map(async (payload) => ({
  payload,
  file: { name: `${payload.replaceAll("/", "")}.xlsx`, mimeType: "application/octet-stream", buffer: Buffer.from(await workbookWithTextInEachPlace(payload).arrayBuffer()) },
})));

const readPage = () => ({
  names: [...document.querySelectorAll("h2")].map((title) => title.textContent),
  maps: document.querySelectorAll(".map svg").length,
  scriptRan: "hostile" in globalThis,
  foreignElements: document.querySelectorAll("main :is(script, iframe, img, a, form, object, embed, link, meta, base)").length,
});

test("the machine has no network", () => {
  assert.deepEqual(Object.keys(networkInterfaces()).filter((name) => name !== "lo"), []);
});

for (const [type, options] of [[chromium, { channel: "chromium" }], [firefox, {}], [webkit, {}]]) {
  test(`${type.name()} runs no script and makes no request for a workbook that a person made to harm`, async () => {
    const browser = await type.launch(options);
    try {
      const context = await browser.newContext({ acceptDownloads: true });
      const addresses = [];
      const problems = [];
      context.on("request", (request) => addresses.push(request.url().slice(0, 80)));
      context.on("console", (message) => {
        if (message.type() === "error" || /content.security.policy/i.test(message.text())) problems.push(message.text().slice(0, 200));
      });
      context.on("weberror", (error) => problems.push(String(error.error())));
      context.on("dialog", (dialog) => problems.push(dialog.message()));
      const networkAddresses = () => addresses.filter((address) => !/^(file|data|blob):/.test(address));

      const page = await context.newPage();
      await page.goto(pageUrl);
      const expected = (payload) => ({ names: [payload, "Second"], maps: 1, scriptRan: false, foreignElements: 0 });
      for (const [index, { payload, file }] of workbooks.entries()) {
        await page.locator("#file").setInputFiles(file);
        await page.locator("h2", { hasText: payload }).first().waitFor({ timeout: 10_000 });
        assert.deepEqual(await page.evaluate(readPage), expected(payload));
        const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#save").click()]);
        const path = join(copyFolder, `${type.name()}-hostile-${index}.html`);
        await download.saveAs(path);
        assert.match(download.suggestedFilename(), /\.tours\.html$/);
        assert.match(readFileSync(path, "utf8"), /<title>Tours of /);
        const copy = await context.newPage();
        await copy.goto(pathToFileURL(path).href);
        assert.deepEqual(await copy.evaluate(readPage), expected(payload));
        await copy.close();
      }
      assert.deepEqual(problems, []);
      assert.deepEqual(networkAddresses(), []);
      assert.equal(context.pages().length, 1);
      console.log(`${type.name()} ${browser.version()}: ${workbooks.length} workbooks, ${addresses.length} requests, 0 to the network`);

      const control = await context.newPage();
      await control.setContent(`<img src="${ANY_NETWORK_ADDRESS}">`).catch(() => {});
      assert.deepEqual(networkAddresses(), [ANY_NETWORK_ADDRESS], "this test sees a request to the network");
    } finally {
      await browser.close();
    }
  });
}
