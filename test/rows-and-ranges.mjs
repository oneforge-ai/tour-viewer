import assert from "node:assert/strict";
import { test } from "node:test";
import { TWO_ROWS, layer, pointParts, savedPlacesPart, sceneWith, sheetLinks, sheetPart, tablePart, tourPart } from "./hostile-workbooks.mjs";
import { CUSTOM_MAP_ID, SHELF, blobOf, layerXml, placedScene, renderFile, tourXml } from "./workbooks.mjs";

const TYPES = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const STRICT_TYPES = "http://purl.oclc.org/ooxml/officeDocument/relationships";
const MODEL = ["xl/model/item.data", "x"];
const HEADER = '<c r="A1" t="inlineStr"><is><t>Lat</t></is></c><c r="B1" t="inlineStr"><is><t>Long</t></is></c>';
const SHARED_HEADER = '<c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c>';
const SHARED_TEXTS = "<sst><si><t>Lat</t></si><si><t>Long</t></si></sst>";
const RANGE_CONNECTION = '<connection name="W"><rangePr sourceName="d"/></connection>';
const ALL_ROWS = /2 rows on the map\. 0 rows have no valid coordinates\./;
const ONLY_IN_MODEL = /No points for Layer: the rows are only in the data model/;

const connectionsXml = (connections) => `<connections>${connections}</connections>`;
const linkTo = (type, target, types = TYPES) => `<Relationship Id="${type}" Type="${types}/${type}" Target="${target}"/>`;
const linksXml = (...links) => `<Relationships>${links.join("")}</Relationships>`;
const rangeWorkbookXml = (reference) => `<workbook><sheets><sheet name="S" sheetId="1" r:id="worksheet"/></sheets><definedNames><definedName name="d">S!${reference}</definedName></definedNames><modelTable name="Range" connection="W"/></workbook>`;

async function withNoUsualMainPart(...parts) {
  const bytes = Buffer.from(await blobOf(...parts).arrayBuffer()).toString("latin1");
  return new Blob([Buffer.from(bytes.replaceAll("xl/workbook.xml", "xl/not-used.xml"), "latin1")]);
}

const renamedBook = (workbookXml, links, ...parts) => withNoUsualMainPart(
  ["_rels/.rels", linksXml(linkTo("officeDocument", "xl/workbook2.xml"))],
  ["xl/workbook2.xml", workbookXml],
  ["xl/_rels/workbook2.xml.rels", linksXml(...links)],
  MODEL,
  ...parts,
);

test("the page finds the connections and the shared texts by the links of the main part", async () => {
  const sheet = linkTo("worksheet", "worksheets/sheet1.xml");
  const connections = connectionsXml(RANGE_CONNECTION);
  const layers = tourPart(sceneWith(layer("Range")));
  const book = (links, ...parts) => renamedBook(rangeWorkbookXml("$A$1:$B$3"), [sheet, ...links], sheetPart(HEADER + TWO_ROWS), layers, ...parts);
  const books = {
    "a renamed part": book([linkTo("connections", "connections2.xml")], ["xl/connections2.xml", connections]),
    "a link from the root": book([linkTo("connections", "/xl/other/list.xml")], ["xl/other/list.xml", connections]),
    "a link of the strict form": book([linkTo("connections", "connections2.xml", STRICT_TYPES)], ["xl/connections2.xml", connections]),
    "the usual name with no link": book([], ["xl/connections.xml", connections]),
    "a link to an absent part": book([linkTo("connections", "connections2.xml")], ["xl/connections.xml", connections]),
    "a linked part and a part that nothing links": book([linkTo("connections", "connections2.xml")], ["xl/connections2.xml", connections], ["xl/connections.xml", connectionsXml("")]),
  };
  for (const [name, blob] of Object.entries(books)) assert.match(await renderFile(await blob), ALL_ROWS, name);

  const shared = (links, ...parts) => renamedBook(rangeWorkbookXml("$A$1:$B$3"), [sheet, linkTo("connections", "connections2.xml"), ...links], ["xl/connections2.xml", connections], sheetPart(SHARED_HEADER + TWO_ROWS), layers, ...parts);
  assert.match(await renderFile(await shared([linkTo("sharedStrings", "sharedStrings2.xml")], ["xl/sharedStrings2.xml", SHARED_TEXTS])), ALL_ROWS);
  assert.match(await renderFile(await shared([], ["xl/sharedStrings.xml", SHARED_TEXTS])), ALL_ROWS);

  const query = await renamedBook('<workbook><modelTable name="Places" connection="Query - Places"/></workbook>', [linkTo("connections", "connections2.xml")], ["xl/connections2.xml", connectionsXml('<connection name="Query - Places" type="100"/>')], ...pointParts(), tourPart(sceneWith(layer("Places"))));
  assert.match(await renderFile(query), ONLY_IN_MODEL);
});

const rangeBook = (reference, cells) => blobOf(
  ["xl/workbook.xml", rangeWorkbookXml(reference)],
  ["xl/_rels/workbook.xml.rels", linksXml(linkTo("worksheet", "worksheets/sheet1.xml"))],
  ["xl/connections.xml", connectionsXml(RANGE_CONNECTION)],
  sheetPart(HEADER + TWO_ROWS + cells),
  MODEL,
  tourPart(sceneWith(layer("Range"))),
);

const cell = (place, value) => `<c r="${place}"><v>${value}</v></c>`;
const missingRowsOf = async (reference, cells = "") => Number(/2 rows on the map\. ([\d,]+) rows? ha(?:s|ve) no valid coordinates\./.exec(await renderFile(rangeBook(reference, cells)))?.[1].replaceAll(",", ""));

test("in a range of whole columns, only a cell with a value in these columns makes a row", async () => {
  const emptyCells = {
    "a value beside the range": cell("D1000", 5),
    "a format": '<c r="A500" s="1"/>',
    "a format beside the range": '<c r="D500" s="1"/>',
    "a format with an end tag": '<c r="B500" s="1"></c>',
    "a formula with an empty text": '<c r="A500" t="str"><f>IF(1,"")</f><v></v></c>',
    "an empty text": '<c r="B500" t="inlineStr"><is><t></t></is></c>',
    "a value with only spaces": '<c r="B500" t="str"><v> </v></c>',
    "a row with a height": '<row r="700" ht="30"/>',
  };
  for (const [name, cells] of Object.entries(emptyCells)) assert.equal(await missingRowsOf("$A:$B", cells), 0, name);
  assert.equal(await missingRowsOf("$A:$B", cell("A6", 95) + cell("B6", 1)), 3);
  assert.equal(await missingRowsOf("$A:$B", '<c r="B4" t="inlineStr"><is><t>no data</t></is></c>'), 1);
  assert.equal(await missingRowsOf("$A:$C", '<c r="C5" t="s"><v>0</v></c>'), 2);
  assert.equal(await missingRowsOf("$A$1:$B$10"), 7);
});

test("a range to the last row of the worksheet does not count the empty rows at its end", async () => {
  for (const reference of ["$1:$1048576", "$A$1:$XFD$1048576", "$A$1:$B$1048576", "A1:B1048576"]) {
    assert.equal(await missingRowsOf(reference), 0, reference);
    assert.equal(await missingRowsOf(reference, cell("A6", 95) + cell("B6", 1)), 3, reference);
  }
  for (const [reference, missing] of [["$A:$B", 0], ["$1:$3", 0], ["$1:$5", 2], ["$A$1:$B$1000", 997]]) assert.equal(await missingRowsOf(reference), missing, reference);
  const table = await renderFile(blobOf(...pointParts(TWO_ROWS, 'ref="A1:B1048576"'), tourPart(sceneWith(layer("Places")))));
  assert.match(table, ALL_ROWS);
});

const DATA_MODEL_COMMAND = (id, command) => `<connection id="${id}" name="ModelConnection_${id}" type="5"><dbPr connection="Data Model Connection" command="${command}" commandType="3"/></connection>`;

const queryBook = ({ model, table, commands, queryTable = '<queryTable name="ExternalData_1" connectionId="7"/>', tableType = 'tableType="queryTable"', link = linkTo("queryTable", "../queryTables/queryTable1.xml") }) => blobOf(
  ["xl/workbook.xml", `<workbook><modelTable name="${model}" connection="Query - ${model}"/></workbook>`],
  ["xl/connections.xml", connectionsXml(`<connection id="1" name="Query - ${model}" type="100"/>${commands}`)],
  MODEL,
  tablePart(table, `ref="A1:B3" ${tableType}`),
  sheetLinks,
  sheetPart(TWO_ROWS),
  ["xl/tables/_rels/table1.xml.rels", linksXml(link)],
  ["xl/queryTables/queryTable1.xml", queryTable],
  tourPart(sceneWith(layer(model))),
);

test("the page finds the worksheet table of a query by its connection, also with a different name", async () => {
  const inWorksheet = {
    "a space in the name": { model: "Store Places", table: "Store_Places", commands: DATA_MODEL_COMMAND(7, "Store Places") },
    "a number at the end": { model: "Table1", table: "Table1_2", commands: DATA_MODEL_COMMAND(7, "Table1") },
    "the same name": { model: "Places", table: "Places", commands: DATA_MODEL_COMMAND(7, "Places") },
    "different capital letters": { model: "Places", table: "Table9", commands: DATA_MODEL_COMMAND(7, "PLACES") },
    "a second command after the first one": { model: "Places", table: "Table9", commands: DATA_MODEL_COMMAND(6, "Stores") + DATA_MODEL_COMMAND(7, "Places") },
    "the same name and no connection": { model: "Places", table: "Places", commands: DATA_MODEL_COMMAND(7, "Places"), queryTable: '<queryTable name="ExternalData_1"/>' },
  };
  for (const [name, book] of Object.entries(inWorksheet)) assert.match(await renderFile(queryBook(book)), ALL_ROWS, name);
  const onlyInModel = {
    "a table of a different query": { model: "Places", table: "Table9", commands: DATA_MODEL_COMMAND(6, "Places") + DATA_MODEL_COMMAND(7, "Stores") },
    "the same name and a different query": { model: "Places", table: "Places", commands: DATA_MODEL_COMMAND(6, "Places") + DATA_MODEL_COMMAND(7, "Stores") },
    "a table with no query": { model: "Places", table: "Table9", commands: DATA_MODEL_COMMAND(7, "Places"), tableType: "" },
    "a link of a different type": { model: "Places", table: "Table9", commands: DATA_MODEL_COMMAND(7, "Places"), link: linkTo("hyperlink", "../queryTables/queryTable1.xml") },
  };
  for (const [name, book] of Object.entries(onlyInModel)) assert.match(await renderFile(queryBook(book)), ONLY_IN_MODEL, name);
});

const ROOMS = layerXml("Rooms", "GeoEntity", ["GeoColumn", "Room"]);
const CITIES = layerXml("Cities", "GeoEntity", ["GeoColumn", "City"]);
const ON_CUSTOM_MAP = `CustomMapId="${CUSTOM_MAP_ID}"`;
const SAVED_PLACES = savedPlacesPart(9, '<GeoResolution lt="1" ln="2"><FormattedAddress>A</FormattedAddress></GeoResolution><GeoResolution lt="3" ln="4"><FormattedAddress>B</FormattedAddress></GeoResolution>');
const pageWithScenes = (...scenes) => renderFile(blobOf(SAVED_PLACES, ["customXml/item1.xml", tourXml("Tour", ...scenes)]));
const mapsIn = (markup) => markup.split("<svg").length - 1;

test("a layer with names of places on a custom map gets no map of the earth", async () => {
  const custom = await pageWithScenes(placedScene(ON_CUSTOM_MAP, ROOMS));
  assert.equal(mapsIn(custom), 0);
  assert.match(custom, /No points for Rooms: the scene is on a custom map, and this page does not draw it\./);
  assert.match(custom, /id="save-places"/);
  assert.doesNotMatch(custom, /This layer uses names of places|has only a map of them/);
  assert.match(await pageWithScenes(placedScene(ON_CUSTOM_MAP, SHELF)), /No points for Shelf: the layer uses X and Y columns/);
  assert.equal(mapsIn(await pageWithScenes(placedScene("", CITIES))), 1);
  assert.equal(mapsIn(await pageWithScenes(placedScene('CustomMapId="00000000-0000-0000-0000-000000000000"', CITIES))), 1);
  const both = await pageWithScenes(placedScene(ON_CUSTOM_MAP, ROOMS), placedScene("", CITIES));
  assert.equal(mapsIn(both), 1);
  assert.equal(both.split("This layer uses names of places").length - 1, 1);
});
