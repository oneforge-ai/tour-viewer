import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { chromium, firefox, webkit } from "playwright-core";
import { layer, pointParts, sceneWith, tourPart } from "./hostile-workbooks.mjs";
import { blobOf } from "./workbooks.mjs";

const pageUrl = new URL("../index.html", import.meta.url).href;
const folder = mkdtempSync(join(tmpdir(), "unusual-"));
const DARK_PAPER = "rgb(22, 25, 29)";
const LIGHT_PAPER = "rgb(247, 246, 242)";

async function workbookFile(name) {
  const path = join(folder, name);
  writeFileSync(path, Buffer.from(await blobOf(tourPart(sceneWith(layer("Places"))), ...pointParts()).arrayBuffer()));
  return path;
}

const nameInInput = (page) => page.evaluate(() => document.querySelector("#file").files[0]?.name ?? "");

const looks = (page) => page.evaluate(() => ({
  points: getComputedStyle(document.querySelector(".map .points")).stroke,
  land: getComputedStyle(document.querySelector(".map .land")).fill,
  paper: getComputedStyle(document.body).backgroundColor,
}));

async function savedCopy(page, name) {
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#save").click()]);
  const path = join(folder, name);
  await download.saveAs(path);
  return path;
}

function copyForOldBrowser(path) {
  const text = readFileSync(path, "utf8");
  const style = text.split("<style>")[1].split("</style>")[0];
  const oldStyle = style.replaceAll("light-dark(", "not-known-to-an-old-browser(");
  const hash = createHash("sha256").update(oldStyle).digest("base64");
  const oldPath = path.replace(".html", ".old.html");
  writeFileSync(oldPath, text.replace(style, () => oldStyle).replace(/style-src '[^']+'/, () => `style-src 'sha256-${hash}'`));
  return oldPath;
}

test("the machine has no network", () => {
  assert.deepEqual(Object.keys(networkInterfaces()).filter((name) => name !== "lo"), []);
});

for (const [type, options] of [[chromium, { channel: "chromium" }], [firefox, {}], [webkit, {}]]) {
  const name = type.name();
  let browser;
  before(async () => {
    browser = await type.launch(options);
    console.log(`${name} ${browser.version()}`);
  });
  after(() => browser?.close());

  const withPage = (settings, use) => async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...settings });
    try {
      const page = await context.newPage();
      await page.goto(pageUrl);
      await use(page, context);
    } finally {
      await context.close();
    }
  };

  const open = async (page) => {
    await page.locator("#file").setInputFiles(await workbookFile("Sales.xlsx"));
    await page.locator("#save").waitFor({ timeout: 10_000 });
  };

  test(`${name}: a click on the file input empties it, so the same file can be selected again`, withPage({}, async (page) => {
    await open(page);
    assert.equal(await nameInInput(page), "Sales.xlsx");
    await Promise.all([page.waitForEvent("filechooser"), page.locator("#file").click()]);
    assert.equal(await nameInInput(page), "");
    assert.ok(await page.locator("#save").isVisible());
  }));

  test(`${name}: after a drop, the file input does not name the earlier file`, withPage({}, async (page) => {
    await open(page);
    await page.locator(".drop").drop({ files: await workbookFile("Other.xlsx") });
    await page.locator("#save").waitFor({ timeout: 10_000 });
    assert.equal(await nameInInput(page), "");
  }));

  for (const [colorScheme, paper] of [["light", LIGHT_PAPER], ["dark", DARK_PAPER]]) {
    test(`${name}: the saved file has its colors, also in an old browser, ${colorScheme}`, withPage({ colorScheme }, async (page, context) => {
      await open(page);
      const path = await savedCopy(page, `${name}-${colorScheme}.html`);
      const copy = await context.newPage();
      await copy.goto(pathToFileURL(path).href);
      const now = await looks(copy);
      assert.equal(now.paper, paper);
      await copy.goto(pathToFileURL(copyForOldBrowser(path)).href);
      const old = await looks(copy);
      console.log(name, colorScheme, JSON.stringify({ now, old }));
      assert.deepEqual(old, { points: "rgb(194, 65, 12)", land: "rgb(238, 236, 228)", paper: LIGHT_PAPER });
    }));
  }

  for (const width of [1280, 992, 768, 721, 360]) {
    test(`${name}: the scale text is at least 9 pixels high in a window of ${width} pixels`, withPage({ viewport: { width, height: 900 } }, async (page) => {
      await open(page);
      const height = await page.evaluate(() => {
        const map = document.querySelector(".map svg");
        return parseFloat(getComputedStyle(map.querySelector(".scale-text")).fontSize) * map.getBoundingClientRect().width / map.viewBox.baseVal.width;
      });
      console.log(name, width, height.toFixed(1));
      assert.ok(height >= 9, String(height));
    }));
  }

  test(`${name}: the saved file gets the style of the page, also when a program added a style`, withPage({}, async (page, context) => {
    await page.evaluate(() => {
      const added = document.createElement("style");
      added.textContent = "html { filter: none; }";
      document.head.prepend(added);
    });
    await open(page);
    const copy = await context.newPage();
    await copy.goto(pathToFileURL(await savedCopy(page, `${name}-added.html`)).href);
    assert.equal((await looks(copy)).paper, LIGHT_PAPER);
  }));

  test(`${name}: a person can stop a long read, and open a different file`, withPage({}, async (page) => {
    const path = join(folder, "long.xlsx");
    writeFileSync(path, Buffer.from(await blobOf(tourPart(sceneWith(layer("Places"))), ...pointParts("<c/>".repeat(48_000_000))).arrayBuffer()));
    await page.locator("#file").setInputFiles(path);
    await page.locator("#stop").click({ timeout: 10_000 });
    await page.getByText("You stopped the page. It did not read the full file.").waitFor({ timeout: 3_000 });
    await open(page);
    assert.equal(await page.locator("#result h2").textContent(), "Tour");
  }));
}
