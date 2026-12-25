import assert from "node:assert/strict";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium, firefox, webkit } from "playwright-core";

const [workbookPath, pictureFolder] = process.argv.slice(2);
const pageUrl = new URL("../index.html", import.meta.url);
const SMALLEST_TARGET = 24;

function readLayout() {
  const width = document.documentElement.clientWidth;
  const buttons = [...document.querySelectorAll("button, input")];
  const isInDrawing = (element) => element.closest("svg") && element.tagName !== "svg";
  return {
    width,
    scrollWidth: document.documentElement.scrollWidth,
    tooWide: [...document.body.querySelectorAll("*")].filter((element) => !isInDrawing(element) && element.getBoundingClientRect().right > width + 0.5).map((element) => element.outerHTML.slice(0, 80)),
    buttons: buttons.length,
    smallestButton: Math.min(...buttons.map((button) => button.getBoundingClientRect().height)),
  };
}

test("the machine has no network", () => {
  assert.deepEqual(Object.keys(networkInterfaces()).filter((name) => name !== "lo"), []);
});

for (const [type, options] of [[chromium, { channel: "chromium" }], [firefox, {}], [webkit, {}]]) {
  let browser;
  before(async () => {
    browser = await type.launch(options);
    console.log(`${type.name()} ${browser.version()}`);
  });
  after(() => browser?.close());

  for (const width of [360, 400, 1280]) {
    test(`${type.name()} shows the page in a window of ${width} pixels, before and after a file opens`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 740 } });
      try {
        const page = await context.newPage();
        await page.goto(pageUrl.href);
        const check = async (name) => {
          const layout = await page.evaluate(readLayout);
          console.log(`${type.name()}, ${width}, ${name}: ${JSON.stringify(layout)}`);
          await page.screenshot({ path: join(pictureFolder, `${type.name()}-${width}-${name}.png`) });
          assert.ok(layout.scrollWidth <= layout.width, `scroll width ${layout.scrollWidth}`);
          assert.deepEqual(layout.tooWide, []);
          assert.ok(layout.smallestButton >= SMALLEST_TARGET, `a button of ${layout.smallestButton} pixels`);
          return layout;
        };
        const start = await check("start");
        await page.locator("#file").setInputFiles(workbookPath);
        await page.locator("#result .facts").waitFor({ timeout: 10_000 });
        const opened = await check("opened");
        assert.ok(opened.buttons > start.buttons, "the opened file has buttons");
      } finally {
        await context.close();
      }
    });
  }
}
