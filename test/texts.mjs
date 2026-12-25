import assert from "node:assert/strict";
import { openAsBlob, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";

const pageText = readFileSync(fileURLToPath(new URL("../index.html", import.meta.url)), "utf8");
const insideOf = (tag) => pageText.split(`<${tag}>`)[1].split(`</${tag}>`)[0];
const { readWorkbook, renderFile } = new Function("document", `${insideOf("script")}
return { readWorkbook, renderFile };`)(undefined);

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const INJECTION = "<img src=x onerror=alert(1)>";
const ESCAPED_INJECTION = "&lt;img src=x onerror=alert(1)&gt;";
const DEFAULT_DESCRIPTION = "Some description for the tour goes here";

const escapeXml = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const utf8 = (text) => Buffer.from(text, "utf8");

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

const blobOf = (parts) => new Blob([zipOf(parts)]);

const decoratorXml = (inside, { visible = "true", order = 0 } = {}) => `<Decorator><ZOrder>${order}</ZOrder><IsVisible>${visible}</IsVisible>${inside}</Decorator>`;
const labelXml = (title, text) => `<Label><Title><FormatType>Static</FormatType><Text>${escapeXml(title)}</Text></Title><Description><FormatType>Static</FormatType><Text>${escapeXml(text)}</Text></Description></Label>`;
const textBox = (title, text, options) => decoratorXml(labelXml(title, text), options);
const layersXml = (...decorators) => `<?xml version="1.0" encoding="utf-16"?><SerializedLayerManager><LayerDefinitions><LayerDefinition Name="Layer 1"/></LayerDefinitions><Decorators>${decorators.join("")}</Decorators></SerializedLayerManager>`;
const sceneXml = (layers) => `<Scene><Duration>60000000</Duration><Frame><Image>${PNG}</Image></Frame><LayersContent>${escapeXml(layers)}</LayersContent></Scene>`;
const sceneWith = (...decorators) => sceneXml(layersXml(...decorators));
const tourXml = (attributes, ...scenes) => `<Tour Name="T" ${attributes} xmlns="http://microsoft.data.visualization.engine.tours/1.0"><Scenes>${scenes.join("")}</Scenes></Tour>`;
const described = (text) => `Description="${escapeXml(text)}"`;
const workbookOf = (...tours) => blobOf([["xl/workbook.xml", "<workbook/>"], ...tours.map((tour, index) => [`customXml/item${index + 1}.xml`, tour])]);

const read = async (...tours) => {
  const blob = workbookOf(...tours);
  return { texts: (await readWorkbook(blob)).texts, markup: await renderFile(blob) };
};

test("shows a text box with a title only", async () => {
  const { texts, markup } = await read(tourXml("", sceneWith(textBox("Hydropower", ""))));
  assert.deepEqual(texts, [{ description: "", scenes: [[{ title: "Hydropower", text: "" }]] }]);
  assert.ok(markup.includes('<div class="text-box"><h4>Hydropower</h4></div>'));
});

test("shows a text box with a text only", async () => {
  const { markup } = await read(tourXml("", sceneWith(textBox("", "Only a text"))));
  assert.ok(markup.includes('<div class="text-box"><p>Only a text</p></div>'));
});

test("shows a text with two lines, and keeps the line break", async () => {
  for (const lineBreak of ["\n", "\r\n", "\r"]) {
    const { markup } = await read(tourXml("", sceneWith(textBox("Title", `First line${lineBreak}Second line`))));
    assert.ok(markup.includes('<div class="text-box"><h4>Title</h4><p>First line\nSecond line</p></div>'), JSON.stringify(lineBreak));
  }
  assert.match(insideOf("style"), /\.text-box p[^{}]*\{[^}]*white-space: pre-line/);
});

test("does not show a hidden text box", async () => {
  const { texts, markup } = await read(tourXml("", sceneWith(textBox("Hidden", "Secret", { visible: "false" }), textBox("Shown", ""))));
  assert.deepEqual(texts[0].scenes, [[{ title: "Shown", text: "" }]]);
  assert.doesNotMatch(markup, /Hidden|Secret/);
});

test("shows a scene with no text box", async () => {
  const others = [decoratorXml("<Legend><LayerId>1</LayerId></Legend>"), decoratorXml("<Time><Text>1900</Text></Time>"), decoratorXml("<Chart/>"), textBox("", "")];
  const { texts, markup } = await read(tourXml("", sceneWith(), sceneWith(...others), "<Scene/>"));
  assert.deepEqual(texts[0].scenes, [[], [], []]);
  assert.match(markup, /Scene 3/);
  assert.doesNotMatch(markup, /class="text-box"|1900/);
});

test("shows a scene with damaged layers with no text, and keeps the texts of the next scene", async () => {
  const damaged = layersXml(textBox("Lost", "")).replace("</Decorators>", "");
  const { texts, markup } = await read(tourXml("", sceneXml(damaged), sceneWith(textBox("Kept", ""))));
  assert.deepEqual(texts[0].scenes, [[], [{ title: "Kept", text: "" }]]);
  assert.match(markup, /The layers of this scene are damaged/);
  assert.equal(markup.match(/<img src="data:image\/png;base64,/g).length, 2);
  assert.doesNotMatch(markup, /Lost/);
});

test("does not show the default description of Excel", async () => {
  for (const attributes of ["", described(""), described(DEFAULT_DESCRIPTION), described(` ${DEFAULT_DESCRIPTION} `)]) {
    const { texts, markup } = await read(tourXml(attributes, sceneWith()));
    assert.equal(texts[0].description, "");
    assert.doesNotMatch(markup, /Some description|class="description"/);
  }
});

for (const [language, value] of [["German", "Hier steht eine Beschreibung für die Tour."], ["Japanese", "ツアーの説明がここに表示されます"], ["French", "Veuillez décrire la visite guidée ici"]]) {
  test(`does not show the default description of Excel in ${language}`, async () => {
    const { texts, markup } = await read(tourXml(described(value), sceneWith()));
    assert.equal(texts[0].description, "");
    assert.doesNotMatch(markup, /class="description"/);
    assert.match((await read(tourXml(described(`${value} 2`), sceneWith()))).markup, /class="description"/);
  });
}

test("shows a different description below the name of the tour", async () => {
  const { markup } = await read(tourXml(described("How the city grew"), sceneWith()));
  assert.match(markup, /<h2>T<\/h2>\s*<p class="description">How the city grew<\/p>\s*<ol/);
});

test("shows the text boxes below the picture, in the order of the file", async () => {
  const { markup } = await read(tourXml("", sceneWith(textBox("Alpha", "", { order: 2 }), textBox("Beta", "", { order: 0 }), textBox("Gamma", "", { order: 1 }))));
  const places = ["<img", "Alpha", "Beta", "Gamma", "<dl>\n<dt>Duration"].map((text) => markup.indexOf(text));
  assert.ok(places.every((place, index) => place > (places[index - 1] ?? 0)), String(places));
});

test("shows the texts in their own tour and scene", async () => {
  const first = tourXml(described("One"), sceneWith(textBox("One A", "")), sceneWith(textBox("One B", "")));
  const { markup } = await read(first, tourXml(described("Two"), sceneWith(textBox("Two A", ""))));
  const order = [...markup.matchAll(/<(?:p class="description"|h3|h4)>([^<]*)</g)].map((found) => found[1]);
  assert.deepEqual(order, ["One", "Scene 1", "One A", "Scene 2", "One B", "Two", "Scene 1", "Two A"]);
});

test("puts a title, a text, and a description into the page as text", async () => {
  const { markup } = await read(tourXml(described(INJECTION), sceneWith(textBox(INJECTION, INJECTION))));
  for (const element of [`<p class="description">${ESCAPED_INJECTION}</p>`, `<h4>${ESCAPED_INJECTION}</h4>`, `<p>${ESCAPED_INJECTION}</p>`]) {
    assert.ok(markup.includes(element), element);
  }
  assert.deepEqual(markup.match(/<img[^>]*>/g), [`<img src="data:image/png;base64,${PNG}" alt="Saved picture of scene 1">`]);
});

for (const [name, expected] of process.env.SAMPLES ? [["a.xlsx", 42], ["b.xlsx", 5], ["c.xlsx", 0]] : []) {
  test(`finds the text boxes of the sample ${name}`, async () => {
    const blob = await openAsBlob(join(process.env.SAMPLES, name));
    const { texts } = await readWorkbook(blob);
    const markup = await renderFile(blob);
    const boxes = texts.flatMap((tour) => tour.scenes).flat();
    const letters = boxes.reduce((sum, box) => sum + box.title.length + box.text.length, 0);
    console.log(`${name}: ${boxes.length} text boxes, ${letters} characters`);
    assert.equal(boxes.length, expected);
    assert.equal(markup.split('<div class="text-box">').length - 1, expected);
    assert.ok(texts.every((tour) => tour.description === ""));
  });
}
