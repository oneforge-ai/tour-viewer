import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, openAsBlob, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync, gzipSync } from "node:zlib";

const pageText = readFileSync(fileURLToPath(new URL("../index.html", import.meta.url)), "utf8");
const insideOf = (tag) => pageText.split(`<${tag}>`)[1].split(`</${tag}>`)[0];
const scriptText = insideOf("script");
const loadScript = (page) => new Function("document", `${scriptText}
return { readWorkbook, renderWorkbook, renderFile, PART_LIMIT, SENTENCES };`)(page);
const { readWorkbook, renderWorkbook, renderFile, PART_LIMIT, SENTENCES } = loadScript(undefined);

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const INJECTION = "<img src=x onerror=alert(1)>";

const escapeXml = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const utf8 = (text) => Buffer.from(text, "utf8");
const utf16le = (text) => Buffer.from(`\ufeff${text}`, "utf16le");
const utf16be = (text) => utf16le(text).swap16();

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

const column = (element, table, name) => `<${element} Name="${escapeXml(name)}" ModelQueryName="${escapeXml(`'${table.replaceAll("'", "''")}'[${name.replaceAll("]", "]]")}]`)}"/>`;
const placeLayer = (name, table, ...names) => `<LayerDefinition Name="${escapeXml(name)}"><GeoEntity>${names.map((item) => column("GeoColumn", table, item)).join("")}</GeoEntity></LayerDefinition>`;
const pointLayer = (name, table) => `<LayerDefinition Name="${escapeXml(name)}"><LatLong>${column("Latitude", table, "Lat")}${column("Longitude", table, "Long")}</LatLong></LayerDefinition>`;

function sceneXml({ picture = PNG, layers = placeLayer("Layer 1", "Sales", "City"), layersText } = {}) {
  const content = layersText ?? `<?xml version="1.0" encoding="utf-16"?><SerializedLayerManager><LayerDefinitions>${layers}</LayerDefinitions></SerializedLayerManager>`;
  const image = picture === null ? "" : `<Image>${picture}</Image>`;
  return `<Scene><Duration>60000000</Duration><TransitionDuration>25000000</TransitionDuration><Frame><Camera><Latitude>41.36401</Latitude><Longitude>-90.63302</Longitude></Camera>${image}</Frame><LayersContent>${escapeXml(content)}</LayersContent></Scene>`;
}

const tourXml = (name, ...scenes) => `<?xml version="1.0"?><Tour Name="${escapeXml(name)}" xmlns="http://microsoft.data.visualization.engine.tours/1.0"><Scenes>${scenes.join("")}</Scenes></Tour>`;
const tableXml = (name, ref, more = "") => `<table displayName="${name}" ref="${ref}" ${more}><tableColumns/></table>`;
const cacheXml = (inside, filler = 0) => {
  const packed = Buffer.concat([gzipSync(`<BingLatLonCache>${inside}</BingLatLonCache>`), Buffer.alloc(filler)]);
  return `<VisualizationLState><cg>${packed.toString("base64")}</cg></VisualizationLState>`;
};

const WORKBOOK = ["xl/workbook.xml", "<workbook/>"];
const SALES = ["xl/tables/table1.xml", tableXml("Sales", "A1:C101")];
const MODEL = ["xl/model/item.data", Buffer.from([1, 2, 3]), { stored: true }];
const SAVED_PLACES = ["customXml/item9.xml", utf16le(cacheXml('<GeoResolution lt="1.5" ln="2.5"/>'))];
const tourPart = (number, xml, encode = utf16le) => [`customXml/item${number}.xml`, encode(xml)];

const problemOf = async (blob, limit) => {
  const error = await readWorkbook(blob, limit).then(() => null, (reason) => reason);
  assert.ok(error, "the file gives a problem");
  assert.ok((await renderFile(blob, limit)).includes(error.message));
  return error.message;
};

for (const [name, encode] of [["UTF-8", utf8], ["UTF-16 little-endian", utf16le], ["UTF-16 big-endian", utf16be]]) {
  test(`reads a tour in ${name}`, async () => {
    const result = await readWorkbook(blobOf([WORKBOOK, SALES, tourPart(7, tourXml("Đà Nẵng & Huế", sceneXml()), encode)]));
    assert.deepEqual(result.tours, [{
      name: "Đà Nẵng & Huế",
      scenes: [{
        picture: `data:image/png;base64,${PNG}`,
        seconds: 6,
        transitionSeconds: 2.5,
        camera: { latitude: 41.36401, longitude: -90.63302 },
        layers: [{ name: "Layer 1", columns: [{ table: "Sales", column: "City" }], hasCoordinateColumns: false }],
      }],
    }]);
  });
}

test("shows two tours and their scenes in order", async () => {
  const first = tourXml("First", sceneXml({ layers: placeLayer("One", "Sales", "City") }), sceneXml({ layers: placeLayer("Two", "Sales", "City") }));
  const markup = await renderFile(blobOf([WORKBOOK, SALES, tourPart(10, tourXml("Second", sceneXml())), tourPart(2, first)]));
  const places = ["<h2>First</h2>", "Scene 1", "One", "Scene 2", "Two", "<h2>Second</h2>"].map((text) => markup.indexOf(text));
  assert.ok(places.every((place, index) => place > (places[index - 1] ?? 0)), String(places));
  assert.match(markup, /6 s, transition 2\.5 s/);
  assert.match(markup, /latitude 41\.3640, longitude -90\.6330/);
  assert.match(markup, /Sales: City/);
});

test("shows a tour with an empty name", async () => {
  const markup = await renderFile(blobOf([WORKBOOK, tourPart(1, tourXml("", sceneXml()))]));
  assert.match(markup, /<h2>Tour with no name<\/h2>/);
});

test("shows a scene with no picture", async () => {
  for (const picture of [null, "", "bm90IGEgcGljdHVyZQ==", `${PNG}" onerror="alert(1)`]) {
    const markup = await renderFile(blobOf([WORKBOOK, tourPart(1, tourXml("T", sceneXml({ picture: picture && escapeXml(picture) })))]));
    assert.match(markup, /No picture that this page can show/);
    assert.doesNotMatch(markup, /<img/);
  }
});

test("shows a scene with no values and with damaged layers", async () => {
  const markup = await renderFile(blobOf([WORKBOOK, tourPart(1, tourXml("T", "<Scene/>", sceneXml({ layersText: "<Layer" })))]));
  assert.match(markup, /not found, transition not found/);
  assert.match(markup, /<dt>Camera<\/dt><dd>not found/);
  assert.match(markup, /The layers of this scene are damaged/);
});

test("reads names with quotes, brackets, CDATA, comments, and a closing sign in an attribute", async () => {
  const layers = placeLayer("a > b", "Bob's [list]", "x]y");
  const xml = tourXml("T", sceneXml({ layers })).replace("<Duration>60000000", "<!-- <Scene> --><Duration><![CDATA[60000000]]>");
  const { tours } = await readWorkbook(blobOf([WORKBOOK, tourPart(1, xml)]));
  assert.equal(tours[0].scenes[0].seconds, 6);
  assert.deepEqual(tours[0].scenes[0].layers[0].columns, [{ table: "Bob's [list]", column: "x]y" }]);
  assert.equal(tours[0].scenes[0].layers[0].name, "a > b");
});

test("puts text of the file into the page as text", async () => {
  const layers = placeLayer(INJECTION, `T${INJECTION}`, `C${INJECTION}`);
  const tables = [["xl/tables/table1.xml", tableXml(escapeXml(`T${INJECTION}`), "A1:B3")]];
  const markup = await renderFile(blobOf([WORKBOOK, ...tables, tourPart(1, tourXml(INJECTION, sceneXml({ layers })))]));
  const escaped = "&lt;img src=x onerror=alert(1)&gt;";
  for (const text of [`<h2>${escaped}</h2>`, `<li>${escaped}<ul>`, `T${escaped}: C${escaped}`, `T${escaped}: in the worksheet`]) {
    assert.ok(markup.includes(text), text);
  }
  assert.deepEqual(markup.match(/<img[^>]*>/g), [`<img src="data:image/png;base64,${PNG}" alt="Saved picture of scene 1">`]);
});

test("puts the name of a damaged part into the page as text", async () => {
  const markup = await renderFile(blobOf([WORKBOOK, tourPart(1, tourXml("T", sceneXml())), [`xl/tables/${INJECTION}/table1.xml`, "x"]]));
  assert.doesNotMatch(markup, /<img src=x/);
});

test("finds the rows in the worksheet", async () => {
  const totals = ["xl/tables/table2.xml", tableXml("Costs", "B3:D13", 'totalsRowCount="1"')];
  const layers = placeLayer("L", "sales", "City") + placeLayer("M", "Costs", "City");
  const result = await readWorkbook(blobOf([WORKBOOK, SALES, totals, MODEL, tourPart(1, tourXml("T", sceneXml({ layers })))]));
  assert.equal(result.rows, "in the worksheet");
  assert.deepEqual(result.tables.map((table) => table.rows), [100, 9]);
});

test("finds the rows of a model table with a different name than its worksheet source", async () => {
  const workbook = `<workbook><definedNames><definedName name="c1">Sales[]</definedName><definedName name="c2">Sheet1!$A$1:$B$9</definedName><definedName name="c3">#REF!</definedName></definedNames>
    <x15:modelTable name="Sales 1" connection="A"/><x15:modelTable name="Range" connection="B"/><x15:modelTable name="Gone" connection="C"/></workbook>`;
  const connections = `<connections>${["A", "B", "C"].map((name, index) => `<connection name="${name}"><x15:rangePr sourceName="c${index + 1}"/></connection>`).join("")}</connections>`;
  const layers = ["Sales 1", "Range", "Gone"].map((name) => placeLayer("L", name, "City")).join("");
  const parts = [["xl/workbook.xml", workbook], ["xl/connections.xml", connections], SALES, MODEL, tourPart(1, tourXml("T", sceneXml({ layers })))];
  const result = await readWorkbook(blobOf(parts));
  assert.deepEqual(result.tables, [
    { name: "Sales 1", place: "in the worksheet", rows: 100 },
    { name: "Range", place: "in the worksheet", rows: null },
    { name: "Gone", place: "only in the data model", rows: null },
  ]);
  assert.equal(result.rows, "in the worksheet, only in the data model");
});

test("finds the rows only in the data model", async () => {
  const other = ["xl/tables/table1.xml", tableXml("Other", "A1:B5")];
  const blob = blobOf([WORKBOOK, other, MODEL, tourPart(1, tourXml("T", sceneXml()))]);
  assert.equal((await readWorkbook(blob)).rows, "only in the data model");
  assert.match(await renderFile(blob), /<dt>Rows<\/dt><dd>only in the data model/);
});

test("finds no rows", async () => {
  assert.equal((await readWorkbook(blobOf([WORKBOOK, tourPart(1, tourXml("T", sceneXml()))]))).rows, "not found");
  assert.equal((await readWorkbook(blobOf([WORKBOOK, SALES, MODEL, tourPart(1, tourXml("T", sceneXml({ layers: "" })))]))).rows, "not found");
});

test("finds the place of the coordinates", async () => {
  const coordinates = async (layers, ...parts) => (await readWorkbook(blobOf([WORKBOOK, ...parts, tourPart(1, tourXml("T", sceneXml({ layers })))]))).coordinates;
  const places = placeLayer("L", "Sales", "City");
  assert.equal(await coordinates(pointLayer("L", "Sales"), SAVED_PLACES), "columns");
  assert.equal(await coordinates(places, SAVED_PLACES), "saved by Excel");
  assert.equal(await coordinates(places), "not found");
  assert.equal(await coordinates(placeLayer("Empty", "Sales") + pointLayer("L", "Sales")), "columns");
  assert.equal(await coordinates(places, ["customXml/item9.xml", cacheXml("<Is/>")]), "not found");
  assert.equal(await coordinates(pointLayer("L", "Sales") + places), "columns, not found");
});

test("reads saved coordinates that end with filler zeros", async () => {
  for (const filler of [1, 7, 803]) {
    const saved = ["customXml/item9.xml", cacheXml('<GeoResolution lt="1.5" ln="2.5"/>', filler)];
    const result = await readWorkbook(blobOf([WORKBOOK, saved, tourPart(1, tourXml("T", sceneXml()))]));
    assert.equal(result.coordinates, "saved by Excel");
    assert.deepEqual(result.damaged, []);
  }
});

test("names a damaged part of saved coordinates", async () => {
  for (const inside of ["%%%", "bm90IGd6aXA="]) {
    const saved = ["customXml/item9.xml", `<VisualizationLState><cg>${inside}</cg></VisualizationLState>`];
    const result = await readWorkbook(blobOf([WORKBOOK, saved, tourPart(1, tourXml("T", sceneXml()))]));
    assert.deepEqual([result.coordinates, result.damaged], ["not found", ["customXml/item9.xml"]]);
  }
});

test("says that a workbook has no tour", async () => {
  const other = ["customXml/item1.xml", utf16le('<Visualization><Tours><Tour Name="x"/></Tours></Visualization>')];
  assert.equal(await problemOf(blobOf([WORKBOOK, SALES])), SENTENCES.noTour);
  assert.equal(await problemOf(blobOf([WORKBOOK, other, ["customXml/item2.xml", "<!DOCTYPE x><x/>"]])), SENTENCES.noTour);
});

test("says that a ZIP file is damaged", async () => {
  const whole = zipOf([WORKBOOK, SALES, tourPart(1, tourXml("T", sceneXml()))]);
  const brokenDirectory = Buffer.from(whole);
  brokenDirectory[whole.indexOf("PK\x01\x02")] = 0;
  for (const bytes of [whole.subarray(0, whole.length / 2), whole.subarray(0, 10), brokenDirectory]) {
    assert.equal(await problemOf(new Blob([bytes])), SENTENCES.damaged);
  }
});

test("says that the only tour part is damaged", async () => {
  const [name, data] = tourPart(1, tourXml("T", sceneXml()));
  const brokenPacked = zipOf([WORKBOOK, [name, data]]);
  brokenPacked.fill(0xff, brokenPacked.indexOf(name) + name.length, brokenPacked.indexOf(name) + name.length + 40);
  assert.equal(await problemOf(new Blob([brokenPacked])), SENTENCES.damaged);
  assert.equal(await problemOf(blobOf([WORKBOOK, [name, data, { crc: 1 }]])), SENTENCES.damaged);
  assert.equal(await problemOf(blobOf([WORKBOOK, [name, data, { crc: 1, stored: true }]])), SENTENCES.damaged);
  assert.equal(await problemOf(blobOf([WORKBOOK, [name, utf8("<Tour><Scenes></Tour>")]])), SENTENCES.damaged);
});

test("shows the good tour and names the damaged part", async () => {
  const [name, data] = tourPart(2, tourXml("Bad", sceneXml()));
  const markup = await renderFile(blobOf([WORKBOOK, tourPart(1, tourXml("Good", sceneXml())), [name, data, { crc: 1 }]]));
  assert.match(markup, /<h2>Good<\/h2>/);
  assert.match(markup, /damaged, and this page did not read them: customXml\/item2\.xml/);
});

test("names an .xls file, a file with a password, and other files", async () => {
  const container = (stream) => {
    const bytes = Buffer.alloc(2048);
    Buffer.from("d0cf11e0a1b11ae1", "hex").copy(bytes);
    Buffer.from(stream, "utf16le").copy(bytes, 1024 + 128);
    return new Blob([bytes]);
  };
  assert.equal(await problemOf(container("Workbook")), SENTENCES.oldFormat);
  assert.equal(await problemOf(container("EncryptedPackage")), SENTENCES.password);
  assert.equal(await problemOf(blobOf([["xl/workbook.bin", "x"]])), SENTENCES.binaryFormat);
  assert.equal(await problemOf(blobOf([["word/document.xml", "<document/>"]])), SENTENCES.notWorkbook);
  assert.equal(await problemOf(new Blob(["State,County\n"])), SENTENCES.notWorkbook);
  assert.equal(await problemOf(new Blob([])), SENTENCES.notWorkbook);
});

test("does not read a part above 300 MB", async () => {
  assert.equal(PART_LIMIT, 300_000_000);
  const large = Buffer.alloc(PART_LIMIT + 1, " ");
  const honest = ["customXml/item1.xml", large];
  const untrue = ["customXml/item2.xml", large, { declaredSize: 1000 }];
  assert.equal(await problemOf(blobOf([WORKBOOK, honest])), SENTENCES.noTourInSmallParts);
  const markup = await renderFile(blobOf([WORKBOOK, honest, untrue, tourPart(3, tourXml("Small", sceneXml()))]));
  assert.match(markup, /<h2>Small<\/h2>/);
  assert.match(markup, /larger than 300 MB, and this page did not read them: customXml\/item1\.xml, customXml\/item2\.xml/);
});

test("applies the limit to the saved coordinates after both unpackings", async () => {
  const places = ["customXml/item9.xml", cacheXml(" ".repeat(50_000))];
  const result = await readWorkbook(blobOf([WORKBOOK, places, tourPart(1, tourXml("T", sceneXml()))]), 20_000);
  assert.deepEqual(result.tooLarge, ["customXml/item9.xml"]);
});

test("shows the selected file and the dropped file in the page", async () => {
  const listeners = new Map();
  const elementOf = (name) => ({ innerHTML: "", files: [], addEventListener: (event, use) => listeners.set(`${name} ${event}`, use) });
  const elements = { "#result": elementOf("result"), "#file": elementOf("file") };
  loadScript({ querySelector: (name) => elements[name], addEventListener: (event, use) => listeners.set(event, use) });
  const fileOf = (name) => blobOf([WORKBOOK, tourPart(1, tourXml(name, sceneXml()))]);
  const settled = async (text) => {
    for (let turn = 0; turn < 500 && !elements["#result"].innerHTML.includes(text); turn += 1) {
      await new Promise((done) => setTimeout(done, 10));
    }
    assert.ok(elements["#result"].innerHTML.includes(text), text);
  };
  elements["#file"].files = [fileOf("Selected")];
  listeners.get("file change")();
  assert.match(elements["#result"].innerHTML, /The page reads the file/);
  await settled("<h2>Selected</h2>");
  let stopped = 0;
  const event = { preventDefault: () => { stopped += 1; }, dataTransfer: { files: [fileOf("Dropped")] } };
  listeners.get("dragover")(event);
  listeners.get("drop")(event);
  await settled("<h2>Dropped</h2>");
  assert.equal(stopped, 2);

  let release;
  const released = new Promise((done) => { release = done; });
  const slow = fileOf("Slow");
  const slowFile = { size: slow.size, slice: (...range) => ({ arrayBuffer: () => released.then(() => slow.slice(...range).arrayBuffer()), stream: () => slow.slice(...range).stream() }) };
  elements["#file"].files = [slowFile];
  listeners.get("file change")();
  elements["#file"].files = [fileOf("Quick")];
  listeners.get("file change")();
  await settled("<h2>Quick</h2>");
  release();
  await new Promise((done) => setTimeout(done, 200));
  assert.ok(elements["#result"].innerHTML.includes("<h2>Quick</h2>"));
});

test("the page loads nothing from a server and sends nothing", () => {
  const hashOf = (text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;
  const policy = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(pageText)[1];
  assert.equal(policy, `default-src 'none'; script-src ${hashOf(scriptText)}; style-src ${hashOf(insideOf("style"))}; img-src data:; base-uri 'none'; form-action 'none'`);
  assert.doesNotMatch(pageText, /https?:|\bfetch\b|XMLHttpRequest|WebSocket|sendBeacon|EventSource|@import|url\(|<link|<script\s|\bimport\b/);
});

test("at most 30 lines of the script use the page", () => {
  const lines = scriptText.split("\n").filter((line) => /\b(document|window)\b/.test(line));
  assert.ok(lines.length <= 30, `${lines.length} lines`);
});

test("the page says where the file stays, what it opens, and that it is not affiliated", () => {
  for (const text of ["The file stays on your computer", "tours made with Excel 3D Maps", "not affiliated with Microsoft", "larger than 300 MB"]) {
    assert.ok(pageText.includes(text), text);
  }
  assert.doesNotMatch(/<title>(.*)<\/title>/.exec(pageText)[1], /Excel|3D Maps/);
});

const SAMPLES = [
  { file: "a.xlsx", tours: 3, scenes: 17, rows: [17635], coordinates: "saved by Excel" },
  { file: "b.xlsx", tours: 1, scenes: 4, rows: [38449], coordinates: "columns" },
  { file: "c.xlsx", tours: 1, scenes: 4, rows: [77688], coordinates: "columns" },
];

for (const sample of process.env.SAMPLES ? SAMPLES : []) {
  test(`reads the sample ${sample.file}`, async () => {
    const path = join(process.env.SAMPLES, sample.file);
    assert.ok(existsSync(path), path);
    const result = await readWorkbook(await openAsBlob(path));
    const scenes = result.tours.flatMap((tour) => tour.scenes);
    const pictures = scenes.filter((scene) => {
      const bytes = Buffer.from(scene.picture?.split(",")[1] ?? "", "base64");
      return bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" && bytes.subarray(-8, -4).toString() === "IEND";
    });
    const markup = renderWorkbook(result);
    console.log(`${sample.file}: ${result.tours.length} tours, ${scenes.length} scenes, ${pictures.length} PNG pictures, rows ${result.rows}, coordinates ${result.coordinates}`);
    assert.equal(result.tours.length, sample.tours);
    assert.equal(scenes.length, sample.scenes);
    assert.equal(pictures.length, sample.scenes);
    assert.equal(markup.match(/<img src="data:image\/png;base64,/g).length, sample.scenes);
    assert.ok(scenes.every((scene) => scene.camera && scene.seconds > 0 && scene.layers));
    assert.equal(result.rows, "in the worksheet");
    assert.deepEqual(result.tables.map((table) => table.rows), sample.rows);
    assert.equal(result.coordinates, sample.coordinates);
    assert.deepEqual([...result.damaged, ...result.tooLarge], []);
  });
}
