import assert from "node:assert/strict";
import { openAsBlob, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright-core";

const [workbookPath, pictureFolder] = process.argv.slice(2);
const pageUrl = new URL("../index.html", import.meta.url);

async function expectedTours() {
  const script = readFileSync(fileURLToPath(pageUrl), "utf8").split("<script>")[1].split("</script>")[0];
  const readWorkbook = new Function("document", `${script}
return readWorkbook;`)(undefined);
  const { tours } = await readWorkbook(await openAsBlob(workbookPath));
  const pictures = tours.flatMap((tour) => tour.scenes).map((scene) => scene.picture).filter(Boolean);
  assert.ok(pictures.length > 0, "the workbook has pictures");
  return { names: tours.map((tour) => tour.name || "Tour with no name"), pictures };
}

function readStyle() {
  const styleOf = (selector) => getComputedStyle(document.querySelector(selector));
  return {
    rules: document.styleSheets[0]?.cssRules.length ?? 0,
    pageWidth: styleOf("body").maxWidth,
    dropBorder: styleOf(".drop").borderTopStyle,
  };
}

async function readShownTours() {
  const images = [...document.querySelectorAll("#result .scenes img")];
  await Promise.allSettled(images.map((image) => image.decode()));
  const scenes = document.querySelector("#result .scenes");
  return {
    names: [...document.querySelectorAll("#result h2")].map((title) => title.textContent),
    pictures: images.filter((image) => image.naturalWidth > 1 && image.clientWidth > 1).map((image) => image.src),
    sceneLayout: scenes && getComputedStyle(scenes).display,
  };
}

const waysToOpen = {
  selected: (page) => page.locator("#file").setInputFiles(workbookPath),
  dropped: (page) => page.locator(".drop").drop({ files: workbookPath }),
};

const expected = await expectedTours();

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

  for (const [way, open] of Object.entries(waysToOpen)) {
    test(`${type.name()} shows the tours of a ${way} file`, async () => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const messages = [];
      const addresses = [];
      context.on("console", (message) => messages.push({ type: message.type(), text: message.text() }));
      context.on("weberror", (error) => messages.push({ type: "error", text: String(error.error()) }));
      context.on("request", (request) => addresses.push(request.url().slice(0, 80)));
      try {
        const page = await context.newPage();
        await page.goto(pageUrl.href);
        await open(page);
        await page.locator("#result .facts").waitFor({ timeout: 10_000 }).catch(() => {});
        const style = await page.evaluate(readStyle);
        const shown = await page.evaluate(readShownTours);
        const messagesBeforeScreenshot = [...messages];
        await page.screenshot({ path: join(pictureFolder, `${type.name()}-${way}.png`), fullPage: true });
        for (const message of messagesBeforeScreenshot) console.log(`${type.name()}, ${way}, console ${message.type}: ${message.text.slice(0, 200)}`);
        const errors = messagesBeforeScreenshot.filter((message) => message.type === "error" || /content.security.policy/i.test(message.text));
        assert.deepEqual(errors.map((message) => message.text.slice(0, 200)), []);
        assert.ok(style.rules > 0, "the page has its style");
        assert.deepEqual([style.pageWidth, style.dropBorder], ["1088px", "dashed"]);
        assert.deepEqual(shown, { ...expected, sceneLayout: "grid" });
        assert.deepEqual(addresses.filter((address) => !/^(file|data|blob):/.test(address)), []);
        console.log(`${type.name()}, ${way}: ${shown.names.length} tours, ${shown.pictures.length} pictures, requests: ${[...new Set(addresses.map((address) => address.split(",")[0]))].join(" ")}`);
      } finally {
        await context.close();
      }
    });
  }
}
