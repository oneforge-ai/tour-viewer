import assert from "node:assert/strict";
import { openAsBlob, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, firefox, webkit } from "playwright-core";

const [workbookPath, pictureFolder] = process.argv.slice(2);
const pageUrl = new URL("../index.html", import.meta.url);
const BUTTON = { name: "Save these tours as one HTML file" };

async function expectedTours() {
  const script = readFileSync(fileURLToPath(pageUrl), "utf8").split("<script>")[1].split("</script>")[0];
  const readWorkbook = new Function("document", `${script}
return readWorkbook;`)(undefined);
  const { tours } = await readWorkbook(await openAsBlob(workbookPath));
  const pictures = tours.flatMap((tour) => tour.scenes).map((scene) => scene.picture).filter(Boolean);
  assert.ok(pictures.length > 0, "the workbook has pictures");
  return { names: tours.map((tour) => tour.name || "Tour with no name"), pictures };
}

async function readCopy() {
  const images = [...document.querySelectorAll(".scenes img")];
  await Promise.allSettled(images.map((image) => image.decode()));
  return {
    names: [...document.querySelectorAll("h2")].map((title) => title.textContent),
    pictures: images.filter((image) => image.naturalWidth > 1 && image.clientWidth > 1).map((image) => image.src),
  };
}

function readLayout() {
  const styleOf = (selector) => getComputedStyle(document.querySelector(selector));
  return {
    title: document.querySelector("h1").textContent,
    pageWidth: styleOf("body").maxWidth,
    sceneLayout: styleOf(".scenes").display,
    sceneBreaks: [...new Set([...document.querySelectorAll(".scenes > li")].map((scene) => getComputedStyle(scene).breakInside))],
    controls: document.querySelectorAll("script, input, button, link, iframe, a").length,
  };
}

const expected = await expectedTours();
const title = `Tours of ${basename(workbookPath)}`;

test("the machine has no network", () => {
  assert.deepEqual(Object.keys(networkInterfaces()).filter((name) => name !== "lo"), []);
});

for (const [type, options] of [[chromium, { channel: "chromium" }], [firefox, {}], [webkit, {}]]) {
  test(`${type.name()} saves the shown tours and opens the copy`, async () => {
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
      const button = page.getByRole("button", BUTTON);
      assert.equal(await button.count(), 0);
      await page.locator("#file").setInputFiles({ name: "table.csv", mimeType: "text/csv", buffer: Buffer.from("State,County") });
      await page.getByText("This is not an .xlsx file.").waitFor({ timeout: 10_000 });
      assert.equal(await button.count(), 0);
      await page.locator("#file").setInputFiles(workbookPath);
      await page.locator("#result .facts").waitFor({ timeout: 10_000 });
      assert.equal(await button.count(), 1);

      const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
      assert.equal(download.suggestedFilename(), basename(workbookPath).replace(/\.xlsx$/, ".tours.html"));
      const copyPath = join(pictureFolder, `${type.name()}-copy.html`);
      await download.saveAs(copyPath);

      const copy = await context.newPage();
      await copy.goto(pathToFileURL(copyPath).href);
      assert.deepEqual(await copy.evaluate(readCopy), expected);
      assert.deepEqual(await copy.evaluate(readLayout), { title, pageWidth: "1088px", sceneLayout: "grid", sceneBreaks: ["auto"], controls: 0 });
      const errorsBeforeScreenshot = [...errors];
      await copy.screenshot({ path: join(pictureFolder, `${type.name()}-copy.png`), fullPage: true });

      await copy.emulateMedia({ media: "print" });
      assert.deepEqual(await copy.evaluate(readLayout), { title, pageWidth: "none", sceneLayout: "block", sceneBreaks: ["avoid"], controls: 0 });
      if (type === chromium) await copy.pdf({ path: join(pictureFolder, "chromium-copy.pdf"), format: "A4" });

      assert.deepEqual(errorsBeforeScreenshot, []);
      assert.deepEqual(addresses.filter((address) => !/^(file|data|blob):/.test(address)), []);
      console.log(`${type.name()} ${browser.version()}: the copy shows ${expected.names.length} tours and ${expected.pictures.length} pictures, ${readFileSync(copyPath).length} bytes`);
    } finally {
      await browser.close();
    }
  });
}
