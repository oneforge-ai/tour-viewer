import assert from "node:assert/strict";
import { test } from "node:test";
import { TWO_ROWS, layer, pointParts, sceneWith, sheetLinks, sheetPart, tablePart, tourPart } from "./hostile-workbooks.mjs";
import { blobOf, renderFile } from "./workbooks.mjs";

const QUERY_TABLE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/queryTable";
const MODEL = ["xl/model/item.data", "x"];
const TOUR = tourPart(sceneWith(layer("Places")));
const TWO_ROWS_ON_MAP = /2 rows on the map\. 0 rows have no valid coordinates\./;
const ONLY_IN_MODEL = /No points for Layer: the rows are only in the data model/;
const OTHER_ROWS = '<c r="A2"><v>50</v></c><c r="B2"><v>60</v></c>';
const ACCESS = 'connection="Provider=Microsoft.ACE.OLEDB.12.0;Data Source=old.accdb"';
const DATA_MODEL = 'connection="Data Model Connection"';
const MODEL_MARK = '<extLst><ext><x15:connection id="" model="1"/></ext></extLst>';

const workbookPart = (modelTables, names = "") => ["xl/workbook.xml", `<workbook><definedNames>${names}</definedNames>${modelTables}</workbook>`];
const connectionsPart = (connections, end = "</connections>") => ["xl/connections.xml", `<connections>${connections}${end}`];
const tableConnection = (id, database, mark = "", command = "Places") => `<connection id="${id}" name="C${id}" type="5"><dbPr ${database} command="${command}" commandType="3"/>${mark}</connection>`;
const queryLinks = (number, connectionId) => [
  [`xl/tables/_rels/table${number}.xml.rels`, `<Relationships><Relationship Id="r" Type="${QUERY_TABLE}" Target="../queryTables/queryTable${number}.xml"/></Relationships>`],
  [`xl/queryTables/queryTable${number}.xml`, `<queryTable connectionId="${connectionId}"/>`],
];
const rangeName = (reference) => `<definedName name="w">${reference}</definedName>`;
const RANGE_CONNECTION = '<connection id="8" name="W" type="102"><rangePr sourceName="w"/></connection>';

const secondTable = (columns, cells) => [
  tablePart("Table_Places", 'ref="A1:B2" tableType="queryTable"', columns, 2),
  ["xl/worksheets/sheet2.xml", `<worksheet><sheetData>${cells}</sheetData></worksheet>`],
  ["xl/worksheets/_rels/sheet2.xml.rels", '<Relationships><Relationship Id="rId1" Target="../tables/table2.xml"/></Relationships>'],
  ...queryLinks(2, 7),
];
const bookWithSource = (source, ...parts) => blobOf(
  workbookPart('<modelTable name="Places" connection="W"/>', rangeName(source)),
  connectionsPart(tableConnection(7, DATA_MODEL, MODEL_MARK) + RANGE_CONNECTION),
  MODEL,
  ...pointParts(),
  ...parts,
  TOUR,
);

test("the source of a model table wins over a worksheet table that shows the model table", async () => {
  const books = {
    "no second table": bookWithSource("Places[]"),
    "a second table with different columns": bookWithSource("Places[]", ...secondTable(["City", "Value"], OTHER_ROWS)),
    "a second table with different rows": bookWithSource("Places[]", ...secondTable(["Lat", "Long"], OTHER_ROWS)),
    "a second table with the same rows": bookWithSource("Places[]", ...secondTable(["Lat", "Long"], TWO_ROWS)),
  };
  for (const [name, book] of Object.entries(books)) assert.match(await renderFile(book), TWO_ROWS_ON_MAP, name);
});

test("a worksheet table that shows the model table helps when the source is absent", async () => {
  for (const source of ["#REF!", "Deleted[]", "Deleted[#Data]"]) assert.match(await renderFile(bookWithSource(source, ...secondTable(["Lat", "Long"], OTHER_ROWS))), /1 row on the map/, source);
});

const bookOfQuery = (connection, table = "Table_old") => blobOf(
  workbookPart('<modelTable name="Places" connection="Query - Places"/>'),
  connectionsPart(`<connection id="1" name="Query - Places" type="100"/>${connection}`),
  MODEL,
  tablePart(table, 'ref="A1:B3" tableType="queryTable"'),
  sheetLinks,
  sheetPart(TWO_ROWS),
  ...queryLinks(1, 7),
  TOUR,
);

test("a query of a different database is not a table of the data model", async () => {
  const databases = {
    "a file of Access": ACCESS,
    "a query of Power Query": 'connection="Provider=Microsoft.Mashup.OleDb.1;Data Source=$Workbook$;Location=Places"',
    "a name of a data source": 'connection="DSN=Sales"',
    "a very long text": `connection="Provider=Microsoft.Mashup.OleDb.1;Mashup=${"U".repeat(9000)}"`,
  };
  for (const [name, database] of Object.entries(databases)) {
    for (const table of ["Table_old", "Places"]) {
      const markup = await renderFile(bookOfQuery(tableConnection(7, database), table));
      assert.match(markup, ONLY_IN_MODEL, `${name}, ${table}`);
      assert.match(markup, /Places: only in the data model/, `${name}, ${table}`);
    }
  }
});

test("a table of the data model gives its rows in each language of Excel", async () => {
  const databases = {
    "the usual words and the mark": [DATA_MODEL, MODEL_MARK],
    "the usual words and no mark": [DATA_MODEL, ""],
    "other words and the mark": ['connection="Connexion"', MODEL_MARK],
    "other words and no mark": ['connection="Connexion"', ""],
    "a connection text and the mark": [ACCESS, MODEL_MARK],
    "the mark as a word": [ACCESS, MODEL_MARK.replace('"1"', '"true"')],
    "no words": ["", ""],
  };
  for (const [name, [database, mark]] of Object.entries(databases)) assert.match(await renderFile(bookOfQuery(tableConnection(7, database, mark))), TWO_ROWS_ON_MAP, name);
});

const bookWithDamage = (connection, end) => blobOf(
  workbookPart(`<modelTable name="Places" ${connection}/>`),
  connectionsPart('<connection id="1" name="Query - Places" type="100"/>', end),
  MODEL,
  ...pointParts(),
  TOUR,
);

test("with damaged connections, a table of a query gets no rows of a worksheet table", async () => {
  const query = 'connection="Query - Places"';
  assert.match(await renderFile(bookWithDamage(query, "</connections>")), ONLY_IN_MODEL);
  const damaged = await renderFile(bookWithDamage(query, ""));
  assert.match(damaged, ONLY_IN_MODEL);
  assert.match(damaged, /damaged, and this page did not read them: xl\/connections\.xml/);
  for (const connection of ['connection="WorksheetConnection_Places"', 'connection="LinkedTable_Places"', ""]) assert.match(await renderFile(bookWithDamage(connection, "")), TWO_ROWS_ON_MAP, connection);
  assert.match(await renderFile(blobOf(...pointParts(), TOUR)), TWO_ROWS_ON_MAP);
});
