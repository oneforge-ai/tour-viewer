import assert from "node:assert/strict";
import { resolveObjectURL } from "node:buffer";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";

const pageText = readFileSync(fileURLToPath(new URL("../index.html", import.meta.url)), "utf8");
const insideOf = (text, tag) => text.split(`<${tag}>`)[1].split(`</${tag}>`)[0];
const styleText = insideOf(pageText, "style");
const loadScript = (page) => new Function("document", `${insideOf(pageText, "script")}
return { readWorkbook, renderWorkbook, renderFile, renderCopy, copyFileName };`)(page);
const { readWorkbook, renderWorkbook, renderFile, renderCopy, copyFileName } = loadScript(undefined);
const pagePolicy = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(pageText)[1];

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const INJECTION = "<img src=x onerror=alert(1)>";
const ESCAPED_INJECTION = "&lt;img src=x onerror=alert(1)&gt;";
const BUTTON = "Save these tours as one HTML file";
const NO_TOUR = "This workbook holds no 3D Maps tour.";

const escapeXml = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const utf8 = (text) => Buffer.from(text, "utf8");
const hashOf = (text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

function zipOf(parts) {
  const bodies = [];
  const directory = [];
  let position = 0;
  for (const [name, content, options = {}] of parts) {
    const data = Buffer.isBuffer(content) ? content : utf8(content);
    const packed = options.stored ? data : deflateRawSync(data, { level: 1 });
    const fields = Buffer.alloc(26);
    fields.writeUInt16LE(20, 0);
    fields.writeUInt16LE(options.stored ? 0 : 8, 4);
    fields.writeUInt32LE(options.crc ?? crc32(data), 10);
    fields.writeUInt32LE(packed.length, 14);
    fields.writeUInt32LE(options.declaredSize ?? data.length, 18);
    fields.writeUInt16LE(Buffer.byteLength(name), 22);
    const body = Buffer.concat([utf8("PK\x03\x04"), fields, utf8(name), packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(position, 10);
    directory.push(Buffer.concat([utf8("PK\x01\x02"), Buffer.from([20, 0]), fields, tail, utf8(name)]));
    bodies.push(body);
    position += body.length;
  }
  const list = Buffer.concat(directory);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(parts.length, 4);
  end.writeUInt16LE(parts.length, 6);
  end.writeUInt32LE(list.length, 8);
  end.writeUInt32LE(position, 12);
  return Buffer.concat([...bodies, list, utf8("PK\x05\x06"), end]);
}

const layerXml = (name) => `<LayerDefinition Name="${escapeXml(name)}"><GeoEntity><GeoColumn Name="City" ModelQueryName="'Sales'[City]"/></GeoEntity></LayerDefinition>`;
const sceneXml = (layer) => `<Scene><Duration>60000000</Duration><Frame><Image>${PNG}</Image></Frame><LayersContent>${escapeXml(`<SerializedLayerManager><LayerDefinitions>${layerXml(layer)}</LayerDefinitions></SerializedLayerManager>`)}</LayersContent></Scene>`;
const tourXml = (name, ...layers) => `<Tour Name="${escapeXml(name)}"><Scenes>${layers.map(sceneXml).join("")}</Scenes></Tour>`;
const workbookFile = (fileName, ...tours) => new File([zipOf([["xl/workbook.xml", "<workbook/>"], ...tours.map((tour, index) => [`customXml/item${index + 1}.xml`, tour])])], fileName);

const toursOf = async (file) => renderWorkbook(await readWorkbook(file));
const copyOf = async (file) => renderCopy({
  name: file.name,
  date: new Date(2026, 11, 24),
  tours: await toursOf(file),
  style: styleText,
  styleHash: hashOf(styleText).slice(1, -1),
});

function checkClosedDocument(copy) {
  assert.ok(copy.startsWith("<!DOCTYPE html>\n"));
  assert.doesNotMatch(copy, /<script|<input|<button|<link|https?:|url\(|\sstyle=/i);
  const policies = [...copy.matchAll(/http-equiv="Content-Security-Policy" content="([^"]*)"/g)].map((match) => match[1]);
  assert.deepEqual(policies, [`default-src 'none'; style-src ${hashOf(insideOf(copy, "style"))}; img-src data:; base-uri 'none'; form-action 'none'`]);
}

function openPage() {
  const listeners = new Map();
  const saved = [];
  const elementOf = (name) => ({ innerHTML: "", files: [], value: "", addEventListener: (event, use) => listeners.set(`${name} ${event}`, use) });
  const elements = {
    "#result": elementOf("result"),
    "#file": elementOf("file"),
    "#example": elementOf("example"),
    style: { textContent: styleText },
    "meta[http-equiv]": { content: pagePolicy },
  };
  const createElement = (tag) => {
    assert.equal(tag, "a");
    return { click() { saved.push({ name: this.download, blob: resolveObjectURL(this.href) }); } };
  };
  loadScript({ querySelector: (name) => elements[name], createElement, addEventListener: () => {} });
  return {
    saved,
    shown: () => elements["#result"].innerHTML,
    clickAt: (id) => listeners.get("result click")({ target: { id } }),
    clickExample: () => listeners.get("example click")(),
    select: (file) => {
      elements["#file"].files = [file];
      listeners.get("file change")();
    },
  };
}

async function waitFor(condition) {
  for (let turn = 0; turn < 500 && !condition(); turn += 1) await new Promise((done) => setTimeout(done, 10));
  assert.ok(condition(), String(condition));
}

test("the copy is one closed document with the style of the page", async () => {
  const copy = await copyOf(workbookFile("Sales.xlsx", tourXml("First", "One", "Two"), tourXml("Second", "Three")));
  checkClosedDocument(copy);
  assert.equal(insideOf(copy, "style"), styleText);
  assert.equal(copy.match(/<img src="data:image\/png;base64,/g).length, 3);
});

test("the copy holds the name of the workbook, the date, and the same tours and facts as the page", async () => {
  const file = workbookFile("Sales.xlsx", tourXml("First", "One", "Two"), tourXml("Second", "Three"));
  const copy = await copyOf(file);
  const tours = await toursOf(file);
  assert.match(copy, /<title>Tours of Sales\.xlsx<\/title>/);
  assert.match(copy, /<h1>Tours of Sales\.xlsx<\/h1>/);
  assert.match(copy, /The copy was made on 24 December 2026\./);
  assert.match(tours, /class="facts"[^]*<h2>First<\/h2>[^]*<h2>Second<\/h2>/);
  assert.equal(insideOf(copy, "main"), `\n${tours}`);
  assert.ok((await renderFile(file)).replace(/<button id="save-picture-[^>]*>[^<]*<\/button>/g, "").endsWith(tours));
});

test("the copy holds the text of the file as text", async () => {
  const copy = await copyOf(workbookFile(`${INJECTION}.xlsx`, tourXml(INJECTION, INJECTION)));
  checkClosedDocument(copy);
  for (const text of [`<title>Tours of ${ESCAPED_INJECTION}.xlsx</title>`, `<h1>Tours of ${ESCAPED_INJECTION}.xlsx</h1>`, `<h2>${ESCAPED_INJECTION}</h2>`, `<li>${ESCAPED_INJECTION}<ul>`]) {
    assert.ok(copy.includes(text), text);
  }
  assert.deepEqual(copy.match(/<img[^>]*>/g), [`<img src="data:image/png;base64,${PNG}" alt="Saved picture of scene 1">`]);
});

test("the name of the copy comes from the name of the workbook", () => {
  const names = {
    "Sales.xlsx": "Sales.tours.html",
    "a/b:c*.xlsx": "abc.tours.html",
    "báo cáo.xlsx": "báo cáo.tours.html",
    'a<b>c"d\\e|f?g\t\n.XLSX': "abcdefg.tours.html",
    "Plan.v2.xlsm": "Plan.v2.tours.html",
    " ?.xlsx": "workbook.tours.html",
  };
  assert.deepEqual(Object.keys(names).map(copyFileName), Object.values(names));
});

test("the button is in the page only while the page shows tours", async () => {
  assert.ok(!pageText.split("<script>")[0].includes(BUTTON));
  const page = openPage();
  assert.equal(page.shown(), "");
  page.select(workbookFile("Sales.xlsx", tourXml("First", "One")));
  assert.ok(!page.shown().includes(BUTTON));
  await waitFor(() => page.shown().includes("<h2>First</h2>"));
  assert.equal(page.shown().split(BUTTON).length, 2);
  page.select(workbookFile("Empty.xlsx"));
  assert.ok(!page.shown().includes(BUTTON));
  await waitFor(() => page.shown().includes(NO_TOUR));
  assert.ok(!page.shown().includes(BUTTON));
  page.select(new File(["State,County"], "table.csv"));
  await waitFor(() => page.shown().includes("This is not an .xlsx file."));
  assert.ok(!page.shown().includes(BUTTON));
});

test("a click on the button saves the tours that the page shows", async () => {
  const page = openPage();
  const files = [workbookFile("Sales.xlsx", tourXml("First", "One")), workbookFile("báo cáo.xlsx", tourXml("Second", "Two"))];
  for (const [index, title] of ["First", "Second"].entries()) {
    page.select(files[index]);
    await waitFor(() => page.shown().includes(`<h2>${title}</h2>`));
    page.clickAt("");
    assert.equal(page.saved.length, index);
    page.clickAt("save");
    const copy = await page.saved[index].blob.text();
    checkClosedDocument(copy);
    assert.equal(page.saved[index].blob.type, "text/html");
    assert.equal(insideOf(copy, "main"), `\n${await toursOf(files[index])}`);
    assert.ok(copy.includes(`<h1>Tours of ${files[index].name}</h1>`));
    assert.ok(copy.includes(String(new Date().getFullYear())));
  }
  assert.deepEqual(page.saved.map((copy) => copy.name), ["Sales.tours.html", "báo cáo.tours.html"]);
});

test("a click on the button saves the example", async () => {
  const page = openPage();
  page.clickExample();
  await waitFor(() => page.shown().includes(BUTTON));
  page.clickAt("save");
  assert.equal(page.saved[0].name, "example-tour.tours.html");
  const copy = await page.saved[0].blob.text();
  checkClosedDocument(copy);
  assert.equal(copy.match(/<svg /g).length, 4);
});
