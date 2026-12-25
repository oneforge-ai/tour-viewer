import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { openAsBlob, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";

const pathOf = (name) => fileURLToPath(new URL(name, import.meta.url));
const pageText = readFileSync(pathOf("../index.html"), "utf8");
const { readWorkbook, renderFile } = new Function("document", `${pageText.split("<script>")[1].split("</script>")[0]}
return { readWorkbook, renderFile };`)(undefined);

const INJECTION = "<img src=x onerror=alert(1)>";
const ESCAPED_INJECTION = "&lt;img src=x onerror=alert(1)&gt;";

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

const column = (element, table, name) => `<${element} Name="${escapeXml(name)}" ModelQueryName="${escapeXml(`'${table}'[${name}]`)}"/>`;
const pointLayer = ({ name = "Layer 1", table = "Places", latitude = "Lat", longitude = "Long", visible = "true" } = {}) =>
  `<LayerDefinition Name="${escapeXml(name)}" Visible="${visible}"><LatLong>${column("Latitude", table, latitude)}${column("Longitude", table, longitude)}</LatLong></LayerDefinition>`;
const placeLayer = (table) => `<LayerDefinition Name="Names"><GeoEntity>${column("GeoColumn", table, "City")}</GeoEntity></LayerDefinition>`;
const sceneXml = (...layers) => `<Scene><LayersContent>${escapeXml(`<SerializedLayerManager><LayerDefinitions>${layers.join("")}</LayerDefinitions></SerializedLayerManager>`)}</LayersContent></Scene>`;
const tourPart = (...scenes) => ["customXml/item1.xml", `<Tour Name="T"><Scenes>${scenes.join("")}</Scenes></Tour>`];
const onePointLayer = tourPart(sceneXml(pointLayer()));

const relationships = (...targets) => `<Relationships>${targets.map((target, index) => `<Relationship Id="rId${index + 1}" Target="${target}"/>`).join("")}</Relationships>`;
const letterOf = (number) => String.fromCharCode(64 + number);
const cellXml = (place, value) => {
  if (value === null) return `<c r="${place}" s="1"/>`;
  if (typeof value === "object") return `<c r="${place}" t="${value.type}">${value.inside}</c>`;
  return typeof value === "number" ? `<c r="${place}"><v>${value}</v></c>` : `<c r="${place}" t="inlineStr"><is><t>${escapeXml(value)}</t></is></c>`;
};
const sheetXml = (rows, { firstRow = 1, firstColumn = 1 } = {}) => `<worksheet><cols><col min="1" max="2"/></cols><sheetData>${rows
  .map((values, index) => `<row r="${firstRow + index}">${values.map((value, at) => cellXml(`${letterOf(firstColumn + at)}${firstRow + index}`, value)).join("")}</row>`)
  .join("")}</sheetData></worksheet>`;
const tableXml = (ref, columns, more = "") => `<table displayName="Places" ref="${ref}" ${more}><tableColumns>${columns.map((name) => `<tableColumn name="${escapeXml(name)}"/>`).join("")}</tableColumns></table>`;

const WORKBOOK = ["xl/workbook.xml", "<workbook/>"];
const MODEL = ["xl/model/item.data", Buffer.from([1, 2, 3])];
const partsWith = (sheet, table) => [
  WORKBOOK,
  ["xl/worksheets/sheet1.xml", "<worksheet/>"],
  ["xl/worksheets/_rels/sheet1.xml.rels", relationships("../drawings/drawing1.xml")],
  ["xl/worksheets/sheet2.xml", sheet],
  ["xl/worksheets/_rels/sheet2.xml.rels", relationships("../drawings/drawing2.xml", "../tables/table7.xml")],
  ["xl/tables/table7.xml", table],
];
const workbookWith = (coordinates, tour = onePointLayer) =>
  blobOf([...partsWith(sheetXml([["Lat", "Long"], ...coordinates]), tableXml(`A1:B${coordinates.length + 1}`, ["Lat", "Long"])), tour]);

const read = async (blob) => {
  const { maps, damaged, tooLarge } = await readWorkbook(blob);
  return { maps, damaged, tooLarge, markup: await renderFile(blob) };
};
const coordinatesOf = ({ points }) => Array.from(points.latitudes, (latitude, index) => [latitude, points.longitudes[index]]);
const pathsOf = (markup, name) => [...markup.matchAll(new RegExp(`<path class="${name}[^"]*"[^>]* d="([^"]*)"`, "g"))].map((found) => found[1]);
const assertNoMap = (markup, sentence) => {
  assert.ok(markup.includes(`<p class="no-points">${sentence}</p>`), sentence);
  assert.doesNotMatch(markup, /<svg|<figure/);
};

test("draws a point at a known pixel, with a scale bar", async () => {
  const { markup } = await read(workbookWith([[5, 0], [2, 10], [-5, 20]]));
  assert.deepEqual(pathsOf(markup, "points"), ["M30 75h0M480 210h0M930 525h0"]);
  assert.match(markup, /v6h81v-6"\/><text [^>]*>200 km<\/text>/);
  assert.match(markup, /Layer 1: 3 rows on the map\. 0 rows have no valid coordinates\./);
});

test("corrects the width with the cosine of the middle latitude", async () => {
  const { markup } = await read(workbookWith([[59, 10], [61, 12.02]]));
  assert.deepEqual(pathsOf(markup, "points"), ["M616 30h0M343 570h0"]);
});

test("draws the points of the same pixel together", async () => {
  const { markup } = await read(workbookWith([[5, 0], [5, 0], [5, 0.001], [5, 0.03], [-5, 20]]));
  assert.deepEqual(pathsOf(markup, "points"), ["M30 75h1M930 525h0"]);
  assert.match(markup, /5 rows on the map/);
});

test("draws one point on a map that is not smaller than 2 km", async () => {
  const { markup } = await read(workbookWith([[41.8, -87.6]]));
  assert.deepEqual(pathsOf(markup, "points"), ["M480 300h0"]);
  assert.match(markup, />0\.5 km<\/text>/);
  assert.match(markup, /1 row on the map/);
});

test("counts the rows with no valid coordinates", async () => {
  const cases = {
    "an empty cell": [null, 10],
    "a row with no cells": [],
    "a cell with an empty value": [{ type: "n", inside: "<v> </v>" }, 10],
    "a text": ["north", 10],
    "a shared text": [{ type: "s", inside: "<v>4</v>" }, 10],
    "a true value": [{ type: "b", inside: "<v>1</v>" }, 10],
    "an error": [{ type: "e", inside: "<v>#N/A</v>" }, 10],
    "a latitude of 95": [95, 10],
    "a longitude of -181": [2, -181],
  };
  for (const [name, row] of Object.entries(cases)) {
    const { maps, markup } = await read(workbookWith([[5, 0], row, [-5, 20]]));
    assert.deepEqual(coordinatesOf(maps[0][0][0]), [[5, 0], [-5, 20]], name);
    assert.equal(maps[0][0][0].points.missing, 1, name);
    assert.match(markup, /2 rows on the map\. 1 row has no valid coordinates\./, name);
  }
});

test("shows a sentence when no row has valid coordinates", async () => {
  const { markup } = await read(workbookWith([[95, 0], ["x", "y"]]));
  assertNoMap(markup, "No points for Layer 1: no row has valid coordinates.");
});

test("reads a table that does not start in A1, with a totals row", async () => {
  const rows = [[1, 1, 1, 1, 1], [1, "Name", "Long", "Lat", 1], [1, "a", 20, -5, 1], [1, "b", 0, 5, 1], [1, "Total", 7, 7, 1], [1, 1, 1, 1, 1]];
  const table = tableXml("D6:F9", ["Name", "Long", "Lat"], 'totalsRowCount="1"');
  const { maps } = await read(blobOf([...partsWith(sheetXml(rows, { firstRow: 5, firstColumn: 3 }), table), onePointLayer]));
  assert.deepEqual(coordinatesOf(maps[0][0][0]), [[-5, 20], [5, 0]]);
  assert.equal(maps[0][0][0].points.missing, 0);
});

test("draws points on both sides of longitude 180 next to each other", async () => {
  const { markup } = await read(workbookWith([[0, 179], [0, -180], [0, -179]]));
  assert.deepEqual(pathsOf(markup, "points"), ["M30 300h0M480 300h0M930 300h0"]);
});

test("shows a sentence when the rows are only in the data model, or when there are no rows", async () => {
  const inModel = await read(blobOf([WORKBOOK, MODEL, onePointLayer]));
  assertNoMap(inModel.markup, "No points for Layer 1: the rows are only in the data model, and this page cannot read them.");
  const nowhere = await read(blobOf([WORKBOOK, onePointLayer]));
  assertNoMap(nowhere.markup, "No points for Layer 1: this page did not find the rows of the layer.");
});

test("shows a sentence when the layer has no such columns", async () => {
  const names = await read(workbookWith([[5, 0]], tourPart(sceneXml(placeLayer("Places")))));
  assertNoMap(names.markup, "No points for Names: the layer has no columns for latitude and longitude.");
  const renamed = await read(workbookWith([[5, 0]], tourPart(sceneXml(pointLayer({ latitude: "Other" })))));
  assertNoMap(renamed.markup, "No points for Layer 1: this page did not find the columns of the layer in the worksheet.");
  const hidden = await read(workbookWith([[5, 0]], tourPart(sceneXml(pointLayer({ visible: "false" })))));
  assertNoMap(hidden.markup, "No points for Layer 1: the layer is hidden in this scene.");
});

test("says that a layer with names of places uses them, and says it of no other layer", async () => {
  const picture = "<Frame><Image>iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==</Image></Frame>";
  const withPicture = (...layers) => sceneXml(...layers).replace("<Scene>", `<Scene>${picture}`);
  const markupOf = async (...scenes) => (await read(workbookWith([[5, 0]], tourPart(...scenes)))).markup;
  const shown = await markupOf(withPicture(placeLayer("Places")));
  assertNoMap(shown, "No points for Names: the layer has no columns for latitude and longitude.");
  assertNoMap(shown, "This layer uses names of places, and the saved picture shows the map.");
  assertNoMap(await markupOf(sceneXml(placeLayer("Places"))), "This layer uses names of places. This page does not draw them.");
  const noColumns = '<LayerDefinition Name="Empty"><GeoEntity/></LayerDefinition>';
  const hidden = placeLayer("Places").replace("<LayerDefinition ", '<LayerDefinition Visible="false" ');
  assert.doesNotMatch(await markupOf(withPicture(pointLayer()), withPicture(noColumns), withPicture(hidden)), /names of places/);
});

test("treats a layer as hidden when the layer or its GeoVis is not visible", async () => {
  const columns = column("Latitude", "Places", "Lat") + column("Longitude", "Places", "Long");
  const layer = (layerVisible, geoVisVisible) =>
    `<LayerDefinition Name="Layer 1" Visible="${layerVisible}"><GeoVis Visible="${geoVisVisible}"><GeoFieldWellDefinition><LatLong>${columns}</LatLong></GeoFieldWellDefinition></GeoVis></LayerDefinition>`;
  const sentence = "No points for Layer 1: the layer is hidden in this scene.";
  for (const [layerVisible, geoVisVisible] of [["true", "false"], ["true", "False"], ["false", "true"], ["false", "false"]]) {
    assertNoMap((await read(workbookWith([[5, 0]], tourPart(sceneXml(layer(layerVisible, geoVisVisible)))))).markup, sentence);
  }
  const shown = await read(workbookWith([[5, 0]], tourPart(sceneXml(layer("true", "true")))));
  assert.deepEqual(pathsOf(shown.markup, "points"), ["M480 300h0"]);
});

test("shows a sentence when the worksheet is damaged or absent", async () => {
  const [workbook, first, firstLinks, [name, sheet], links, table] = partsWith(sheetXml([["Lat", "Long"], [5, 0]]), tableXml("A1:B2", ["Lat", "Long"]));
  const sentence = "No points for Layer 1: this page cannot read the worksheet of the rows.";
  const damaged = await read(blobOf([workbook, first, firstLinks, [name, sheet, { crc: 1 }], links, table, onePointLayer]));
  assertNoMap(damaged.markup, sentence);
  assert.deepEqual(damaged.damaged, ["xl/worksheets/sheet2.xml"]);
  assertNoMap((await read(blobOf([workbook, table, onePointLayer]))).markup, sentence);
});

test("stops at a worksheet with cells or comments that do not end", async () => {
  for (const piece of ['<c r="A2">', "<!--"]) {
    const start = performance.now();
    const { markup, damaged } = await read(blobOf([...partsWith(`<worksheet>${piece.repeat(500_000)}`, tableXml("A1:B3", ["Lat", "Long"])), onePointLayer]));
    assertNoMap(markup, "No points for Layer 1: this page cannot read the worksheet of the rows.");
    assert.deepEqual(damaged, ["xl/worksheets/sheet2.xml"]);
    assert.ok(performance.now() - start < 5000);
  }
});

test("draws one path for each layer, and names layers with the same points", async () => {
  const rows = [["Lat", "Long", "Lat 2", "Long 2"], [5, 0, 1, 1], [-5, 20, 2, 2]];
  const layers = [pointLayer(), pointLayer({ name: "Second" }), pointLayer({ name: "Third", latitude: "Lat 2", longitude: "Long 2" }), placeLayer("Places")];
  const { markup } = await read(blobOf([...partsWith(sheetXml(rows), tableXml("A1:D3", rows[0])), tourPart(sceneXml(...layers))]));
  const [first, second, third, ...rest] = pathsOf(markup, "points");
  assert.deepEqual([first, second, rest], ["M30 75h0M930 525h0", first, []]);
  assert.notEqual(third, first);
  assert.match(markup, /Second: 2 rows on the map\. 0 rows have no valid coordinates\. These are the same points as in Layer 1\./);
  assert.equal(markup.match(/These are the same points/g).length, 1);
  assert.match(markup, /No points for Names: the layer has no columns/);
});

test("keeps the points of each scene in the scene", async () => {
  const { maps, markup } = await read(workbookWith([[5, 0], [-5, 20]], tourPart(sceneXml(), sceneXml(pointLayer()), sceneXml(placeLayer("Places")))));
  assert.deepEqual(maps[0].map((layers) => layers.map((layer) => Boolean(layer.points))), [[], [true], [false]]);
  assert.match(markup, /aria-label="Map of the points of scene 2"/);
  assert.equal(markup.match(/<svg/g).length, 1);
});

test("reads a range of a worksheet through the data model", async () => {
  const workbook = `<workbook xmlns:r="r"><sheets><sheet name="Other" sheetId="1" r:id="rId1"/><sheet name="My data" sheetId="2" r:id="rId2"/></sheets>
    <definedNames><definedName name="c1">'My data'!$B$2:$C$4</definedName></definedNames><modelTable name="Range" connection="A"/></workbook>`;
  const shared = "<sst><si><t>x</t></si><si/><si><r><t>La</t></r><r><t>t</t></r><rPh sb=\"0\"><t>no</t></rPh></si></sst>";
  const rows = [[{ type: "s", inside: "<v>2</v>" }, "Long"], [5, 0], [-5, 20]];
  const { maps } = await read(blobOf([
    ["xl/workbook.xml", workbook],
    ["xl/_rels/workbook.xml.rels", relationships("worksheets/sheet1.xml", "/xl/worksheets/sheet2.xml")],
    ["xl/connections.xml", '<connections><connection name="A"><rangePr sourceName="c1"/></connection></connections>'],
    ["xl/sharedStrings.xml", shared],
    ["xl/worksheets/sheet1.xml", sheetXml([["Lat", "Long"], [1, 1]])],
    ["xl/worksheets/sheet2.xml", sheetXml(rows, { firstRow: 2, firstColumn: 2 })],
    MODEL,
    tourPart(sceneXml(pointLayer({ table: "Range" }))),
  ]));
  assert.deepEqual(coordinatesOf(maps[0][0][0]), [[5, 0], [-5, 20]]);
});

test("reads cells with a prefix, with a formula, with no place, and next to comments", async () => {
  const sheet = `<x:worksheet><x:sheetData><x:row><x:c t="inlineStr"><x:is><x:t>Lat</x:t></x:is></x:c><x:c/></x:row>
    <x:row><x:c><x:f>1+4</x:f><x:v>5</x:v></x:c><x:c><x:v xml:space="preserve"> 0 </x:v></x:c></x:row>
    <!-- <x:row><x:c><x:v>9</x:v></x:c></x:row> --><x:row/>
    <x:row r="4"><x:c r='B4'><x:v>2E1</x:v></x:c><x:c t="n" r='A4'><x:v>-5</x:v></x:c></x:row></x:sheetData></x:worksheet>`;
  const { maps } = await read(blobOf([...partsWith(sheet, tableXml("A1:B4", ["Lat", "Long"])), onePointLayer]));
  assert.deepEqual(coordinatesOf(maps[0][0][0]), [[5, 0], [-5, 20]]);
  assert.equal(maps[0][0][0].points.missing, 1);
});

test("finds a column with a line break and different capital letters in its name", async () => {
  const table = tableXml("A1:B3", ["Lat_x000a_north", "LONG"]);
  const tour = tourPart(sceneXml(pointLayer({ latitude: "Lat north" })));
  const { maps } = await read(blobOf([...partsWith(sheetXml([["Lat\nnorth", "LONG"], [5, 0], [-5, 20]]), table), tour]));
  assert.equal(maps[0][0][0].points.latitudes.length, 2);
});

test("puts the name of a layer into the map as text", async () => {
  const layers = [pointLayer({ name: INJECTION }), placeLayer("Places").replace("Names", escapeXml(INJECTION))];
  const { markup } = await read(workbookWith([[5, 0]], tourPart(sceneXml(...layers))));
  assert.ok(markup.includes(`<span>${ESCAPED_INJECTION}: 1 row on the map`));
  assert.ok(markup.includes(`No points for ${ESCAPED_INJECTION}: `));
  assert.doesNotMatch(markup, /<img/);
});

test("draws the outlines below the points, in the same place as the points", async () => {
  const pacific = await read(workbookWith([[0, -140], [5, -150]]));
  assert.deepEqual([pathsOf(pacific.markup, "land"), pathsOf(pacific.markup, "country")], [[""], [""]]);
  const kansas = await read(workbookWith([[38, -98], [39, -99]]));
  assert.match(pathsOf(kansas.markup, "land")[0], /^M(-?[0-9]+ -?[0-9]+L?){4}z$/);
  const border = await read(workbookWith([[48, -110], [50, -108]]));
  assert.match(pathsOf(border.markup, "country")[0], /^M-?[0-9.]+ 300(L-?[0-9.]+ 300)+$/);
  const places = ['class="land"', 'class="state"', 'class="country"', 'class="points'].map((text) => border.markup.indexOf(text));
  assert.deepEqual(places, places.toSorted((a, b) => a - b));
});

test("uses no inline style, and the page stays smaller than 200 kB", async () => {
  const { markup } = await read(workbookWith([[5, 0], [-5, 20]]));
  assert.doesNotMatch(markup, /\sstyle=|https?:/);
  assert.ok(Buffer.byteLength(pageText) < 200_000);
});

if (process.env.OUTLINE_SOURCES) {
  test("the page holds the outlines that the script makes", () => {
    const outlines = execFileSync(process.execPath, [pathOf("../tools/outlines.mjs"), process.env.OUTLINE_SOURCES], { encoding: "utf8" });
    assert.ok(pageText.includes(`\n${outlines}`));
  });
}

const SAMPLES = [
  { file: "b.xlsx", rows: 38449, drawn: 38440, south: 41.6449389246177, north: 42.0226450032662, layers: 3, hidden: 0 },
  { file: "c.xlsx", rows: 77688, drawn: 77688, south: 32.9339635811302, north: 32.9883013485678, layers: 5, hidden: 3 },
];

for (const sample of process.env.SAMPLES ? SAMPLES : []) {
  test(`draws each row of the sample ${sample.file}`, async () => {
    const blob = await openAsBlob(join(process.env.SAMPLES, sample.file));
    const start = performance.now();
    const markup = await renderFile(blob);
    const seconds = (performance.now() - start) / 1000;
    const { maps } = await readWorkbook(blob);
    const layers = maps.flat(2).filter((layer) => layer.points);
    for (const { points } of layers) {
      const { latitudes, missing } = points;
      assert.deepEqual([latitudes.length, latitudes.length + missing], [sample.drawn, sample.rows]);
      assert.deepEqual([latitudes.reduce((a, b) => Math.min(a, b)), latitudes.reduce((a, b) => Math.max(a, b))], [sample.south, sample.north]);
    }
    assert.equal(layers.length, sample.layers);
    assert.equal(pathsOf(markup, "points").length, sample.layers);
    assert.equal(markup.split("the layer is hidden in this scene.").length - 1, sample.hidden);
    assert.ok(seconds <= 20, `${seconds} s`);
    console.log(`${sample.file}: ${sample.drawn} rows drawn, ${sample.rows - sample.drawn} rows with no valid coordinates, renderFile ${seconds.toFixed(2)} s`);
  });
}

if (process.env.SAMPLES) {
  test("draws one map of the saved places for the sample a.xlsx, which uses names of places", async () => {
    const markup = await renderFile(await openAsBlob(join(process.env.SAMPLES, "a.xlsx")));
    assert.ok(markup.includes('<p class="no-points">No points for Power Stations: the layer has no columns for latitude and longitude.</p>'));
    assert.deepEqual([markup.match(/<figure/g).length, markup.match(/<svg/g).length], [1, 1]);
  });
}
