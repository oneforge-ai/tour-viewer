import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { chromium, firefox, webkit } from "playwright-core";
import { layer, pointParts, savedPlacesPart, sceneWith } from "./hostile-workbooks.mjs";
import { blobOf, tourXml } from "./workbooks.mjs";

const pageUrl = new URL("../index.html", import.meta.url).href;
const guideUrl = new URL("../keep-your-tours.html", import.meta.url).href;

const SELECT = "Drop an .xlsx or .xlsm file here, or select it";
const EXAMPLE = "Show an example";
const SAVE_EXAMPLE = "Save the example workbook";
const SAVE_TOURS = "Save these tours as one HTML file";
const SAVE_PLACES = "Save the places and their coordinates (CSV)";
const CONTROLS = "a, button, input, select, textarea, summary, [tabindex], [contenteditable]";

const WINDOW_WIDTHS = [1280, 1536, 1920];
const ZOOM_STEPS = [2, 3, 4, 5];
const NARROWEST_WINDOW = 320;
const MOST_TABS = 40;
const SMALLEST_CONTRAST = 4.5;
const SMALLEST_CONTRAST_OF_LARGE_TEXT = 3;

const PLACE = '<GeoResolution lt="1.5" ln="2.5" et="PopulatedPlace"><FormattedAddress>Town</FormattedAddress><AddressFields><string/><string>Town</string><string/><string/><string/><string>Land</string></AddressFields></GeoResolution>';
const TEXT_BOX = "<Decorator><Label><Title><Text>Title</Text></Title><Description><Text>Text</Text></Description></Label></Decorator>";
const workbook = Buffer.from(await blobOf(
  ["customXml/item1.xml", tourXml("Shops", sceneWith(layer("Places") + layer("Gone") + TEXT_BOX, "", 'Name="First"'))],
  ["customXml/item2.xml", "<Tour"],
  savedPlacesPart(9, PLACE),
  ...pointParts(),
).arrayBuffer());
const fileNamed = (name) => ({ name, mimeType: "application/octet-stream", buffer: workbook });

const nameOfFocus = () => {
  const element = document.activeElement;
  return element === document.body ? null : (element.labels?.[0] ?? element).textContent.trim();
};

function readTexts() {
  const pixel = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const colorOf = (value) => {
    pixel.clearRect(0, 0, 1, 1);
    pixel.fillStyle = value;
    pixel.fillRect(0, 0, 1, 1);
    return [...pixel.getImageData(0, 0, 1, 1).data];
  };
  const backgroundOf = (element) => {
    for (let at = element; at; at = at.parentElement) {
      const color = colorOf(getComputedStyle(at).backgroundColor);
      if (color[3] === 255) return color;
    }
    return [255, 255, 255, 255];
  };
  const luminanceOf = (color) => {
    const [red, green, blue] = color.map((value) => value / 255).map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const contrastOf = (first, second) => {
    const [dark, light] = [luminanceOf(first), luminanceOf(second)].sort((a, b) => a - b);
    return (light + 0.05) / (dark + 0.05);
  };
  const texts = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const element = walker.currentNode.parentElement;
    if (!walker.currentNode.data.trim() || element.closest("script")) continue;
    const style = getComputedStyle(element);
    const drawing = element.closest("svg");
    texts.push({
      words: walker.currentNode.data.trim().slice(0, 60),
      isShown: element.getClientRects().length > 0,
      size: parseFloat(style.fontSize) * (drawing ? drawing.clientWidth / drawing.viewBox.baseVal.width : 1),
      isBold: Number(style.fontWeight) >= 700,
      contrast: contrastOf(colorOf(drawing ? style.fill : style.color), backgroundOf(element)),
    });
  }
  return texts;
}

const isLarge = ({ size, isBold }) => size >= 24 || (isBold && size >= 18.66);

async function assertContrast(page) {
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    const texts = (await page.evaluate(readTexts)).filter((text) => text.isShown);
    assert.ok(texts.length > 0, "the page has texts");
    assert.deepEqual(texts.filter((text) => text.contrast < (isLarge(text) ? SMALLEST_CONTRAST_OF_LARGE_TEXT : SMALLEST_CONTRAST)), [], colorScheme);
    console.log(`${colorScheme}: ${texts.length} texts, smallest contrast ${Math.min(...texts.map((text) => text.contrast)).toFixed(2)}`);
  }
}

async function textsAtWidth(page, width) {
  await page.setViewportSize({ width: Math.round(width), height: 600 });
  const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert.ok(widths[0] <= widths[1], `the page of ${widths[0]} pixels fits into ${widths[1]} pixels`);
  return page.evaluate(readTexts);
}

async function assertZoom(page) {
  await textsAtWidth(page, NARROWEST_WINDOW);
  for (const width of WINDOW_WIDTHS) {
    const usual = await textsAtWidth(page, width);
    const zoomed = [];
    for (const zoom of ZOOM_STEPS) {
      const texts = await textsAtWidth(page, width / zoom);
      zoomed.push(texts.map((text) => (text.isShown ? text.size * zoom : 0)));
    }
    const isTooSmall = (text, index) => zoomed.some((sizes) => sizes[index] > 0) && Math.max(...zoomed.map((sizes) => sizes[index])) < 2 * text.size;
    assert.deepEqual(usual.filter(isTooSmall), [], `window of ${width} pixels`);
  }
}

async function pressTabTo(page, name) {
  const passed = [];
  while (passed.at(-1) !== name) {
    assert.ok(passed.length < MOST_TABS, `Tab reaches "${name}", and not only ${passed}`);
    await page.keyboard.press("Tab");
    passed.push(await page.evaluate(nameOfFocus));
  }
}

const placeOfFocus = (selector) => [...document.querySelectorAll(selector)].indexOf(document.activeElement);

async function namesUntilTheEnd(page) {
  const names = [];
  let place = null;
  for (let count = 0; count < MOST_TABS; count += 1) {
    await page.keyboard.press("Tab");
    const name = await page.evaluate(nameOfFocus);
    if (name === null) return names;
    const next = await page.evaluate(placeOfFocus, CONTROLS);
    if (next !== place) names.push(name);
    place = next;
  }
  assert.fail("Tab leaves the page after its last control");
}

async function namesInTabOrder(page) {
  await namesUntilTheEnd(page);
  return namesUntilTheEnd(page);
}

async function assertFocusIsVisible(page) {
  const place = await page.evaluate(() => {
    document.activeElement.scrollIntoView({ block: "center" });
    const { x, y, width, height } = document.activeElement.getBoundingClientRect();
    return { x: Math.max(0, x - 6), y: Math.max(0, y - 6), width: width + 12, height: height + 12 };
  });
  const focused = await page.screenshot({ clip: place, caret: "initial" });
  const name = await page.evaluate(nameOfFocus);
  await page.evaluate(() => {
    globalThis.lastFocus = document.activeElement;
    lastFocus.blur();
  });
  const plain = await page.screenshot({ clip: place, caret: "initial" });
  await page.evaluate(() => lastFocus.focus({ focusVisible: true }));
  assert.ok(!focused.equals(plain), `the focus on "${name}" is visible`);
}

async function selectWithKey(page, key, file) {
  await pressTabTo(page, SELECT);
  await assertFocusIsVisible(page);
  const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 10_000 }), page.keyboard.press(key)]);
  await chooser.setFiles(file);
  await page.getByRole("heading", { name: "Shops", exact: true }).waitFor({ timeout: 10_000 });
}

async function saveWithKey(page, name, key) {
  await pressTabTo(page, name);
  await assertFocusIsVisible(page);
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 10_000 }), page.keyboard.press(key)]);
  assert.equal(await page.evaluate(nameOfFocus), name, "the focus stays on the control");
  return download;
}

for (const [type, options] of [[chromium, { channel: "chromium" }], [firefox, {}], [webkit, {}]]) {
  const testInBrowser = (title, work) => test(`${type.name()}: ${title}`, async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      const page = await context.newPage();
      page.on("filechooser", () => {});
      await page.goto(pageUrl);
      await work(page);
    } finally {
      await context.close();
    }
  });
  let browser;
  let folder;
  before(async () => {
    folder = mkdtempSync(join(tmpdir(), "keyboard-"));
    browser = await type.launch(options);
    console.log(`${type.name()} ${browser.version()}`);
  });
  after(async () => {
    await browser?.close();
    rmSync(folder, { recursive: true });
  });

  testInBrowser("a person opens a workbook and saves it with the keys only", async (page) => {
    for (const key of ["Enter", "Space"]) {
      await selectWithKey(page, key, fileNamed("shops.xlsx"));
      assert.equal((await saveWithKey(page, SAVE_TOURS, key)).suggestedFilename(), "shops.tours.html");
      assert.equal((await saveWithKey(page, SAVE_PLACES, key)).suggestedFilename(), "shops.places.csv");
      await page.reload();
    }
  });

  testInBrowser("a person opens the example and saves it with the keys only", async (page) => {
    for (const key of ["Enter", "Space"]) {
      await pressTabTo(page, EXAMPLE);
      await assertFocusIsVisible(page);
      await page.keyboard.press(key);
      await page.getByRole("link", { name: SAVE_EXAMPLE }).waitFor({ timeout: 10_000 });
      assert.equal((await saveWithKey(page, SAVE_EXAMPLE, "Enter")).suggestedFilename(), "example-tour.xlsx");
      await page.reload();
    }
  });

  testInBrowser("the two ways to open a file take the same files", async (page) => {
    const shownKinds = (await page.locator("#file").getAttribute("accept")).split(",").map((kind) => kind.trim());
    for (const kind of [".xlsx", ".xlsm"]) {
      await page.reload();
      await page.locator(".drop").drop({ files: fileNamed(`shops${kind}`) });
      await page.getByRole("heading", { name: "Shops", exact: true }).waitFor({ timeout: 10_000 });
      assert.ok(shownKinds.includes(kind), `the file dialog shows ${kind} files`);
    }
  });

  testInBrowser("each control has a role and a name, and Tab goes through them in the order of the page", async (page) => {
    const assertControls = async (...controls) => {
      for (const [role, name] of controls) assert.equal(await page.getByRole(role, { name, exact: true }).count(), 1, name);
      assert.equal(await page.locator(CONTROLS).count(), controls.length);
      assert.deepEqual(await namesInTabOrder(page), controls.map(([, name]) => name));
    };
    const start = [["button", SELECT], ["button", EXAMPLE]];
    await assertControls(...start);
    await page.locator("#file").setInputFiles(fileNamed("shops.xlsx"));
    await page.getByRole("heading", { name: "Shops", exact: true }).waitFor({ timeout: 10_000 });
    await assertControls(...start, ["button", SAVE_TOURS], ["button", SAVE_PLACES]);
    await page.getByRole("button", { name: EXAMPLE }).click();
    await page.getByRole("link", { name: SAVE_EXAMPLE }).waitFor({ timeout: 10_000 });
    const savePictures = [1, 2, 3, 4].map((scene) => ["button", `Save the picture of scene ${scene}`]);
    await assertControls(...start, ["link", SAVE_EXAMPLE], ["button", SAVE_TOURS], ...savePictures);
  });

  testInBrowser("a screen reader gets the sentence for a file that does not open", async (page) => {
    await page.locator("#file").setInputFiles({ name: "table.csv", mimeType: "text/csv", buffer: Buffer.from("State,County") });
    await page.locator('[aria-live="polite"]').getByText("This is not an .xlsx file.").waitFor({ timeout: 10_000 });
  });

  testInBrowser("each text of the page and of the saved copy has enough contrast and becomes larger with the zoom", async (page) => {
    await page.locator("#file").setInputFiles(fileNamed("shops.xlsx"));
    await page.locator("#result svg").waitFor({ timeout: 10_000 });
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: SAVE_TOURS }).click()]);
    const copyPath = join(folder, "copy.html");
    await download.saveAs(copyPath);
    await assertContrast(page);
    await assertZoom(page);
    await page.goto(pathToFileURL(copyPath).href);
    await assertContrast(page);
    await assertZoom(page);
  });

  testInBrowser("each link of the guide works with the keys, and its texts have enough contrast and become larger", async (page) => {
    await page.goto(guideUrl);
    const links = await page.locator("a").evaluateAll((all) => all.map((link) => link.textContent.trim()));
    assert.ok(links.length > 0, "the guide has links");
    assert.deepEqual(await namesInTabOrder(page), links);
    for (const link of links) {
      await page.keyboard.press("Tab");
      assert.equal(await page.evaluate(nameOfFocus), link);
      await assertFocusIsVisible(page);
    }
    await assertContrast(page);
    await assertZoom(page);
  });
}
