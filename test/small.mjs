import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { openPage } from "./page.mjs";
import { blobOf, renderFile, tourXml } from "./workbooks.mjs";

const readText = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const pageText = readText("index.html");
const OLD_BROWSER = "This browser is too old for this page. Open the page in a newer version of Chrome, Edge, Firefox, or Safari.";
const workbook = () => blobOf(["customXml/item1.xml", tourXml("Plan", "<Scene/>")]);

async function withGlobal(holder, name, value, use) {
  const usual = Object.getOwnPropertyDescriptor(holder, name);
  Object.defineProperty(holder, name, { value, configurable: true, writable: true });
  try {
    await use();
  } finally {
    Object.defineProperty(holder, name, usual);
  }
}

test("the file dialog shows .xlsx and .xlsm files", () => {
  assert.match(pageText, /<input id="file" type="file" accept="\.xlsx,\.xlsm">/);
  assert.match(pageText, /Drop an \.xlsx or \.xlsm file here, or select it/);
});

test("the page opens an .xlsm file", async () => {
  const page = openPage();
  await page.open(new File([workbook()], "Plan.xlsm"));
  assert.match(page.shown(), /<h2>Plan<\/h2>/);
});

test("the sentence for a different file names the files that the page reads", async () => {
  assert.equal(await renderFile(new Blob(["State,County"])), '<p class="message">This is not an .xlsx file. This page reads .xlsx and .xlsm files.</p>');
});

test("the sentence for an .xlsb file says to keep it, and gives the next step", async () => {
  const sentence = await renderFile(blobOf(["xl/workbook.bin", "x"]));
  for (const text of ["This is an .xlsb file", "In Excel, save a copy as .xlsx, and keep the .xlsb file.", "Then open the copy here.", "Nobody tested if the copy keeps the tour."]) assert.ok(sentence.includes(text), text);
});

test("the page gives one sentence in a browser that is too old", async () => {
  class OldDecompressionStream {
    constructor(format) {
      if (format === "deflate-raw") throw new TypeError("not supported");
    }
  }
  for (const [holder, name, value] of [[globalThis, "DecompressionStream", undefined], [globalThis, "DecompressionStream", OldDecompressionStream], [Map, "groupBy", undefined]]) {
    await withGlobal(holder, name, value, async () => assert.equal(await renderFile(workbook()), `<p class="message">${OLD_BROWSER}</p>`));
  }
  assert.match(await renderFile(workbook()), /<h2>Plan<\/h2>/);
});

test("no document says that the page opens .xlsx files only", () => {
  for (const name of ["README.md", "keep-your-tours.html", "docs/find-tours.md"]) {
    assert.doesNotMatch(readText(name), /only \.xlsx|\.xlsx files only/, name);
    assert.match(readText(name), /\.xlsm/, name);
  }
});
