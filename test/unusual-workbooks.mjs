import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { TWO_ROWS, layer, pointParts, savedPlacesPart, sceneWith, sheetLinks, sheetPart, tablePart, tourPart } from "./hostile-workbooks.mjs";
import { CUSTOM_MAP_ID, TWO_TOURS, blobOf, copyOf, headingsOf, listPart, renderFile, swappedTours, tourXml } from "./workbooks.mjs";

const textOf = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const MODEL = ["xl/model/item.data", "x"];
const HEADER = '<c r="A1" t="inlineStr"><is><t>Lat</t></is></c><c r="B1" t="inlineStr"><is><t>Long</t></is></c>';
const cell = (place, value) => `<c r="${place}"><v>${value}</v></c>`;
const workbookXml = (reference) => `<workbook><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="d">S!${reference}</definedName></definedNames><modelTable name="Range" connection="W"/></workbook>`;
const WORKBOOK_LINKS = '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>';
const connectionsPart = (more = "") => ["xl/connections.xml", `<connections><connection name="W"><rangePr sourceName="d"/></connection>${more}</connections>`];

const rangeBook = (reference, cells = HEADER + TWO_ROWS, moreConnections = "") => blobOf(
  ["xl/workbook.xml", workbookXml(reference)],
  ["xl/_rels/workbook.xml.rels", WORKBOOK_LINKS],
  sheetPart(cells),
  connectionsPart(moreConnections),
  MODEL,
  tourPart(sceneWith(layer("Range"))),
);

const pointsBook = (points, layers = layer("Places"), attributes = "") => blobOf(
  ...pointParts(points.map(([latitude, longitude], index) => cell(`A${index + 2}`, latitude) + cell(`B${index + 2}`, longitude)).join(""), `ref="A1:B${points.length + 1}"`),
  tourPart(sceneWith(layers, "", attributes)),
);

const manyLayers = (count) => pointsBook(
  Array.from({ length: 39 }, (_, index) => [10 + index, 20 + index]),
  Array.from({ length: count }, (_, index) => layer("Places", "Lat", "Long", `Layer ${index + 1}`)).join(""),
);

const captionOf = (markup) => /<p class="quiet">([^<]*)<\/p><\/figcaption>/.exec(markup)[1];

test("a table of the data model from a query does not take the rows of a worksheet table with the same name", async () => {
  const query = [["xl/workbook.xml", '<workbook><modelTable name="Places" connection="Query - Places"/></workbook>'], ["xl/connections.xml", '<connections><connection name="Query - Places" type="100"/></connections>']];
  const markup = await renderFile(blobOf(...query, MODEL, ...pointParts(), tourPart(sceneWith(layer("Places")))));
  assert.match(markup, /Places: only in the data model/);
  assert.match(markup, /No points for Layer: the rows are only in the data model/);
});

test("a table of the data model that a worksheet also shows has its rows in the worksheet", async () => {
  const connections = '<connections><connection name="Query - Places" type="100"/><connection id="7" name="ModelConnection_1" type="5"><dbPr connection="Data Model Connection" command="Places" commandType="3"/></connection></connections>';
  const query = [["xl/workbook.xml", '<workbook><modelTable name="Places" connection="Query - Places"/></workbook>'], ["xl/connections.xml", connections]];
  const bookWith = (attributes) => blobOf(...query, MODEL, ...pointParts(TWO_ROWS, attributes), tourPart(sceneWith(layer("Places"))));
  assert.match(await renderFile(bookWith('ref="A1:B3" tableType="queryTable"')), /Places: in the worksheet, 2 rows/);
  assert.match(await renderFile(bookWith('ref="A1:B3"')), /Places: only in the data model/);
});

test("a range of whole columns or of whole rows gives a map", async () => {
  for (const reference of ["$A:$B", "A:B", "$1:$3"]) {
    const markup = await renderFile(rangeBook(reference));
    assert.match(markup, /2 rows on the map\. 0 rows have no valid coordinates\./, reference);
    assert.match(markup, /Range: in the worksheet/, reference);
  }
  const markup = await renderFile(rangeBook("$A:$B", HEADER + TWO_ROWS + cell("A6", 95) + cell("B6", 1)));
  assert.match(markup, /2 rows on the map\. 3 rows have no valid coordinates\./);
});

async function withNoUsualMainPart(...parts) {
  const bytes = Buffer.from(await blobOf(...parts).arrayBuffer()).toString("latin1");
  return new Blob([Buffer.from(bytes.replaceAll("xl/workbook.xml", "xl/not-used.xml"), "latin1")]);
}

test("a workbook opens when its main part has a different name", async () => {
  const linkTo = (target) => ["_rels/.rels", `<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="${target}"/></Relationships>`];
  const parts = [tourPart(sceneWith(layer("S!A1:B3"))), sheetPart(HEADER + TWO_ROWS)];
  const named = (name) => [[`xl/${name}.xml`, '<workbook><sheet name="S" r:id="rId1"/></workbook>'], [`xl/_rels/${name}.xml.rels`, WORKBOOK_LINKS]];
  const books = {
    "a link": [...named("main"), linkTo("xl/main.xml")],
    "a link from the root": [...named("main"), linkTo("/xl/main.xml")],
    "a link to an absent part": [...named("workbook2"), linkTo("xl/absent.xml")],
    "no link": named("workbook2"),
  };
  for (const [name, main] of Object.entries(books)) assert.match(await renderFile(await withNoUsualMainPart(...parts, ...main)), /2 rows on the map/, name);
  assert.match(await renderFile(await withNoUsualMainPart(...parts, ["word/document.xml", "<document/>"], linkTo("word/document.xml"))), /This is not an \.xlsx file/);
});

test("a scene on a custom map gets no map of the earth", async () => {
  const markup = await renderFile(pointsBook([[10, 20], [11, 21]], undefined, `CustomMapId="${CUSTOM_MAP_ID}"`));
  assert.match(markup, /No points for Layer: the scene is on a custom map, and this page does not draw it\./);
  assert.doesNotMatch(markup, /<svg/);
});

test("the caption of a map does not say that the map shows rows with no valid coordinates", async () => {
  const markup = await renderFile(pointsBook([[10, 20], [11, 21], [95, 22]]));
  assert.match(markup, /1 row has no valid coordinates/);
  assert.match(captionOf(markup), /^The map shows each row of the table that has valid coordinates\. /);
  assert.doesNotMatch(markup, /all rows/);
});

function kilometersBetween([latitude, longitude], [otherLatitude, otherLongitude]) {
  const radians = (degrees) => degrees * Math.PI / 180;
  const share = Math.sin(radians(otherLatitude - latitude) / 2) ** 2 + Math.cos(radians(latitude)) * Math.cos(radians(otherLatitude)) * Math.sin(radians(otherLongitude - longitude) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(share));
}

test("the scale of a map is right within a factor of 2, also near a pole", async () => {
  for (const [first, second] of [[[0, 0], [0, 20]], [[80, 0], [80, 20]], [[89, 0], [89, 90]], [[-89, 0], [-89, 90]], [[89.99, 0], [89.99, 180]]]) {
    const markup = await renderFile(pointsBook([first, second]));
    const [start, end] = [...markup.matchAll(/M(\d+) \d+h0/g)].map((match) => Number(match[1]));
    const [, width, label] = /class="scale" d="M\d+ \d+v6h(\d+)v-6"\/><text[^>]*>([\d,.]+) km</.exec(markup);
    const shown = (end - start) / Number(width) * Number(label.replaceAll(",", ""));
    const factor = shown / kilometersBetween(first, second);
    assert.ok(factor > 0.5 && factor < 2, `latitude ${first[0]}: ${factor}`);
  }
});

test("the dots of the first of 30 layers are at most 21 units wide", async () => {
  const widths = [...(await renderFile(manyLayers(30))).matchAll(/<path class="points [^"]*" stroke-width="(\d+)"/g)].map((match) => Number(match[1]));
  assert.equal(widths.length, 30);
  assert.equal(Math.max(...widths), 21);
  assert.deepEqual(widths.slice(-3), [13, 11, 9]);
});

test("many saved places do not hide a small tour and its rows", async () => {
  const places = '<GeoResolution lt="1" ln="2"/>'.repeat(700_000);
  const markup = await renderFile(blobOf(savedPlacesPart(1, places), ["customXml/item2.xml", tourXml("Tour", sceneWith(layer("Places")))], ...pointParts()));
  assert.match(markup, /<h2>Tour</);
  assert.match(markup, /2 rows on the map/);
  assert.match(markup, /more data than this page can read, and this page did not read these parts: customXml\/item1\.xml</);
});

test("a very long value in a different connection does not hide the rows of a range", async () => {
  const markup = await renderFile(rangeBook("$A$1:$B$3", undefined, `<connection name="Q"><dbPr command="${"x".repeat(8001)}"/></connection>`));
  assert.match(markup, /2 rows on the map/);
  assert.doesNotMatch(markup, /did not read/);
});

test("the caption of a map says that the colors repeat, only when two layers have the same color", async () => {
  assert.match(captionOf(await renderFile(manyLayers(6))), / The colors repeat after 5 layers\. /);
  assert.doesNotMatch(captionOf(await renderFile(manyLayers(5))), /repeat/);
});

const savedPlacesBook = () => blobOf(savedPlacesPart(2, '<GeoResolution lt="1" ln="2"/>'), tourPart(sceneWith('<LayerDefinition><GeoEntity><Column ModelQueryName="[City]"/></GeoEntity></LayerDefinition>')));

test("the caption of each map and the document about the map data say that small islands are absent", async () => {
  for (const book of [pointsBook([[35.9, 14.5], [36, 14.3]]), savedPlacesBook()]) assert.match(captionOf(await renderFile(book)), /small islands are absent/);
  assert.match(textOf("docs/map-data.md"), /small islands are absent, for example Malta/);
});

test("the caption of each map says where the scale is right", async () => {
  for (const book of [pointsBook([[64, -22], [-34, 151]]), savedPlacesBook()]) assert.match(captionOf(await renderFile(book)), /The scale is right only near the middle of the map\.$/);
});

test("the saved file promises only the pictures that the page can show", async () => {
  assert.match(await copyOf(blobOf(tourPart(sceneWith("")))), /It holds each saved picture that Tour viewer can show, and it needs no other file\./);
});

test("the first text of the page says which layers get a map", () => {
  assert.match(textOf("index.html"), /When a layer uses columns for latitude and longitude, and the rows are in a worksheet, the page also draws a map of its points\./);
});

test("a notice names a damaged part one time, also when two layers need it", async () => {
  const layers = layer("Places") + layer("Places", "Long", "Lat");
  const markup = await renderFile(blobOf(tourPart(sceneWith(layers)), ...pointParts('<c r="A2"><v>1</v></c><c r="B2"><!--')));
  assert.match(markup, /damaged, and this page did not read them: xl\/worksheets\/sheet1\.xml</);
});

test("a list with very many tours gives the order of the tours", async () => {
  const [listName, shortList] = listPart(3, ...TWO_TOURS);
  const list = [listName, shortList.replace("</Tours>", `${'<Tour Name="t" Id="x"/>'.repeat(400_000)}</Tours>`)];
  assert.deepEqual(headingsOf(await renderFile(blobOf(...swappedTours(), list)), 2), ["Tour 1", "Tour 2"]);
});
