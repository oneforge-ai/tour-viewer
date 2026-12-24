import assert from "node:assert/strict";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium, firefox, webkit } from "playwright-core";

const [pictureFolder] = process.argv.slice(2);
const pageUrl = new URL("../keep-your-tours.html", import.meta.url);

function readLayout() {
  const width = document.documentElement.clientWidth;
  const rightEdgeOf = (element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return Math.max(element.getBoundingClientRect().right, range.getBoundingClientRect().right);
  };
  const elements = [...document.body.querySelectorAll("*")];
  return {
    width,
    scrollWidth: document.documentElement.scrollWidth,
    elements: elements.length,
    tooWide: elements.filter((element) => rightEdgeOf(element) > width + 0.5).map((element) => element.outerHTML.slice(0, 80)),
    rules: document.styleSheets[0]?.cssRules.length ?? 0,
    answerBorder: getComputedStyle(document.querySelector(".answer")).borderLeftWidth,
    cellLayout: getComputedStyle(document.querySelector("td")).display,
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

  for (const [width, cellLayout] of [[360, "block"], [1280, "table-cell"]]) {
    test(`${type.name()} shows the guide in a window of ${width} pixels`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      const messages = [];
      const addresses = [];
      context.on("console", (message) => messages.push({ type: message.type(), text: message.text().slice(0, 200) }));
      context.on("weberror", (error) => messages.push({ type: "error", text: String(error.error()).slice(0, 200) }));
      context.on("request", (request) => addresses.push(request.url()));
      try {
        const page = await context.newPage();
        await page.goto(pageUrl.href);
        const layout = await page.evaluate(readLayout);
        const messagesBeforeScreenshot = [...messages];
        await page.screenshot({ path: join(pictureFolder, `${type.name()}-${width}.png`), fullPage: true });
        console.log(`${type.name()}, ${width}: ${JSON.stringify({ ...layout, messages: messagesBeforeScreenshot })}`);
        assert.deepEqual(messagesBeforeScreenshot.filter((message) => message.type === "error" || /content.security.policy/i.test(message.text)), []);
        assert.equal(layout.width, width);
        assert.ok(layout.scrollWidth <= width, `scroll width ${layout.scrollWidth}`);
        assert.deepEqual(layout.tooWide, []);
        assert.ok(layout.rules > 0, "the page has its style");
        assert.deepEqual([layout.answerBorder, layout.cellLayout], ["4px", cellLayout]);
        await page.locator('a[href="index.html"]').first().click();
        await page.locator("#file").waitFor({ timeout: 10_000 });
        assert.deepEqual(addresses.filter((address) => !address.startsWith("file:")), []);
      } finally {
        await context.close();
      }
    });
  }
}
