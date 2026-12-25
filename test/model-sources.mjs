import assert from "node:assert/strict";
import { test } from "node:test";
import { TWO_ROWS, layer, pointParts, sceneWith, sheetLinks, sheetPart, tablePart, tourPart } from "./hostile-workbooks.mjs";
import { blobOf, renderFile } from "./workbooks.mjs";

const QUERY_TABLE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/queryTable";
const TOUR = tourPart(sceneWith(layer("Places")));
const OWN_ROWS_ON_MAP = /2 rows on the map\. 0 rows have no valid coordinates\./;
const SECOND_ROWS_ON_MAP = /1 row on the map/;
const NO_SUCH_COLUMNS = /No points for Layer: this page did not find the columns of the layer in the worksheet\./;
const NO_WORKSHEET = /No points for Layer: this page cannot read the worksheet of the rows\./;
const ONLY_IN_MODEL = /No points for Layer: the rows are only in the data model/;
const MAP_CAN_BE_WRONG = "This page could not read the list of the data connections. So a map of a layer can show the rows of a different table.";
const ONE_OTHER_ROW = '<c r="A2"><v>50</v></c><c r="B2"><v>60</v></c>';
const TEXT_ROWS = '<c r="A2" t="str"><v>north</v></c><c r="B2" t="str"><v>east</v></c>';
const OTHER_NAMES = ["Address", "Position"];

const headerOf = (names) => names.map((name, index) => `<c r="${"AB"[index]}1" t="inlineStr"><is><t>${name}</t></is></c>`).join("");
const workbookPart = (reference, sheetName) => ["xl/workbook.xml", `<workbook><sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="w">${reference}</definedName></definedNames><modelTable name="Places" connection="WorksheetConnection_Places"/></workbook>`];
const workbookLinks = ["xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'];
const connectionsPart = (end = "</connections>") => ["xl/connections.xml", `<connections><connection id="7" name="M" type="5"><dbPr connection="Data Model Connection" command="Places" commandType="3"/></connection><connection id="8" name="WorksheetConnection_Places" type="102"><rangePr sourceName="w"/></connection>${end}`];
const secondTable = (columns = ["Lat", "Long"], cells = ONE_OTHER_ROW) => [
  tablePart("Table_Places", 'ref="A1:B2" tableType="queryTable"', columns, 2),
  sheetPart(cells).with(0, "xl/worksheets/sheet2.xml"),
  ["xl/worksheets/_rels/sheet2.xml.rels", '<Relationships><Relationship Id="rId1" Target="../tables/table2.xml"/></Relationships>'],
  ["xl/tables/_rels/table2.xml.rels", `<Relationships><Relationship Id="r" Type="${QUERY_TABLE}" Target="../queryTables/queryTable2.xml"/></Relationships>`],
  ["xl/queryTables/queryTable2.xml", '<queryTable connectionId="7"/>'],
];
const bookOf = ({ source = "Places[]", sheetName = "S", end, own = pointParts(), second = secondTable() }) => renderFile(blobOf(
  workbookPart(source, sheetName),
  workbookLinks,
  connectionsPart(end),
  ["xl/model/item.data", "x"],
  ...own,
  ...second,
  TOUR,
));
const ownTable = (columns, cells = TWO_ROWS) => pointParts(cells, 'ref="A1:B3"', columns);
const ownRange = (columns) => [sheetPart(headerOf(columns) + TWO_ROWS)];
const RANGE = "S!$A$1:$B$3";

test("the second table gives the map when the source has no such columns", async () => {
  const books = {
    "a table with no column of the layer": { own: ownTable(OTHER_NAMES) },
    "a table with only the latitude": { own: ownTable(["Lat", "Position"]) },
    "a table with only the longitude": { own: ownTable(["Position", "Long"]) },
    "a range with no column of the layer": { source: RANGE, own: ownRange(OTHER_NAMES) },
  };
  for (const [name, book] of Object.entries(books)) assert.match(await bookOf(book), SECOND_ROWS_ON_MAP, name);
});

test("the second table gives the map when the source gives no point", async () => {
  const books = {
    "a range on an absent worksheet": { source: "Gone!$A$1:$B$3" },
    "a damaged worksheet": { own: [tablePart("Places", 'ref="A1:B3"'), sheetLinks, ["xl/worksheets/sheet1.xml", "<worksheet><sheetData>"]] },
    "columns with texts": { own: ownTable(undefined, TEXT_ROWS) },
  };
  for (const [name, book] of Object.entries(books)) assert.match(await bookOf(book), SECOND_ROWS_ON_MAP, name);
});

test("the source comes first when it has the columns", async () => {
  const books = {
    "a table": {},
    "a table and a second table with different columns": { second: secondTable(OTHER_NAMES) },
    "a table with the columns in a different case": { own: ownTable(["LAT", "long"]) },
    "a range": { source: RANGE, own: ownRange(["Lat", "Long"]) },
    "no second table": { second: [] },
  };
  for (const [name, book] of Object.entries(books)) assert.match(await bookOf(book), OWN_ROWS_ON_MAP, name);
});

test("the reason is the one of the source when no table has the columns", async () => {
  assert.match(await bookOf({ own: ownTable(OTHER_NAMES), second: secondTable(OTHER_NAMES) }), NO_SUCH_COLUMNS);
  assert.match(await bookOf({ own: ownTable(OTHER_NAMES), second: [] }), NO_SUCH_COLUMNS);
  assert.match(await bookOf({ source: "Gone!$A$1:$B$3", second: secondTable(OTHER_NAMES) }), NO_WORKSHEET);
});

const DELETED = ["#REF!$A$1:$B$3", "#REF!$A:$B", "#REF!$A$1"];

test("a range on a deleted worksheet is not a source in a worksheet", async () => {
  for (const source of DELETED) {
    const alone = await bookOf({ source, own: [], second: [] });
    assert.match(alone, ONLY_IN_MODEL, source);
    assert.match(alone, /Places: only in the data model/, source);
    assert.match(await bookOf({ source }), SECOND_ROWS_ON_MAP, source);
    assert.match(await bookOf({ source }), /Places: in the worksheet, 1 rows/, source);
  }
});

test("a worksheet with a name like the mark of a deleted one gives its rows", async () => {
  for (const sheetName of ["#REF", "#REF 2", "REF"]) {
    assert.match(await bookOf({ source: `'${sheetName}'!$A$1:$B$3`, sheetName, own: ownRange(["Lat", "Long"]), second: [] }), OWN_ROWS_ON_MAP, sheetName);
  }
});

test("with damaged connections, the page says that a map can show a different table", async () => {
  const damaged = await bookOf({ end: "" });
  assert.match(damaged, OWN_ROWS_ON_MAP);
  assert.ok(damaged.includes(MAP_CAN_BE_WRONG));
  assert.ok(!(await bookOf({})).includes(MAP_CAN_BE_WRONG));
  assert.ok(!(await bookOf({ end: "", own: ownTable(OTHER_NAMES) })).includes(MAP_CAN_BE_WRONG));
  assert.ok(!(await renderFile(blobOf(connectionsPart(""), ...pointParts(), TOUR))).includes(MAP_CAN_BE_WRONG));
});
