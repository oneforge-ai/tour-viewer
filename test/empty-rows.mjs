import assert from "node:assert/strict";
import { test } from "node:test";
import { TWO_ROWS, layer, pointParts, sceneWith, sheetPart, tourPart } from "./hostile-workbooks.mjs";
import { blobOf, renderFile } from "./workbooks.mjs";

const HEADER = '<c r="A1" t="inlineStr"><is><t>Lat</t></is></c><c r="B1" t="inlineStr"><is><t>Long</t></is></c>';
const textCell = (place, index) => `<c r="${place}" t="s"><v>${index}</v></c>`;
const TEXTS = [["xl/sharedStrings.xml", '<sst><si><t/></si><si><t>note</t></si><si><t xml:space="preserve">  </t></si><si><r><t></t></r><r><t>x</t></r></si></sst>']];
const EMPTY = 0;
const NOTE = 1;
const SPACES = 2;
const RUNS = 3;
const ABSENT = 9;

const rangeBook = (cells, { reference = "$A:$B", texts = TEXTS } = {}) => blobOf(
  ["xl/workbook.xml", `<workbook><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="d">S!${reference}</definedName></definedNames><modelTable name="Range" connection="W"/></workbook>`],
  ["xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'],
  ["xl/connections.xml", '<connections><connection name="W"><rangePr sourceName="d"/></connection></connections>'],
  ...texts,
  sheetPart(HEADER + TWO_ROWS + cells),
  tourPart(sceneWith(layer("Range"))),
);
const missingRowsOf = async (cells, options) => Number(/2 rows on the map\. ([\d,]+) rows? ha(?:s|ve) no valid coordinates\./.exec(await renderFile(rangeBook(cells, options)))?.[1].replaceAll(",", ""));

test("a cell with an empty shared text makes no row in a range of whole columns", async () => {
  assert.equal(await missingRowsOf(""), 0);
  assert.equal(await missingRowsOf(textCell("A500", EMPTY)), 0);
  assert.equal(await missingRowsOf(textCell("B500", SPACES)), 0);
  assert.equal(await missingRowsOf(textCell("A5", EMPTY) + textCell("A6", EMPTY) + textCell("B6", SPACES)), 0);
});

test("a cell with a shared text makes a row in a range of whole columns", async () => {
  assert.equal(await missingRowsOf(textCell("A500", NOTE)), 497);
  assert.equal(await missingRowsOf(textCell("A6", RUNS) + textCell("A500", EMPTY)), 3);
  assert.equal(await missingRowsOf(textCell("A500", EMPTY) + textCell("A6", NOTE)), 3);
  assert.equal(await missingRowsOf(textCell("A6", NOTE) + textCell("A5", NOTE)), 3);
  assert.equal(await missingRowsOf(textCell("A5", NOTE) + '<c r="B7"><v>1</v></c>' + textCell("A500", EMPTY)), 4);
  assert.equal(await missingRowsOf(textCell("D500", NOTE)), 0);
});

test("a shared text that the page cannot read counts as a text", async () => {
  assert.equal(await missingRowsOf(textCell("A5", ABSENT)), 2);
  assert.equal(await missingRowsOf(textCell("A5", EMPTY), { texts: [] }), 2);
  assert.equal(await missingRowsOf(textCell("A5", EMPTY), { texts: [["xl/sharedStrings.xml", "<sst><si><t/>"]] }), 2);
  assert.equal(await missingRowsOf(textCell("A5", EMPTY), { reference: "$A$1:$B$10" }), 7);
});

test("the line Rows gives no count for a table to the last row of the worksheet", async () => {
  const pageWith = (reference) => renderFile(blobOf(...pointParts(TWO_ROWS, `ref="${reference}"`), tourPart(sceneWith(layer("Places")))));
  const open = await pageWith("A1:B1048576");
  assert.match(open, /<li>Places: in the worksheet<\/li>/);
  assert.match(open, /2 rows on the map\. 0 rows/);
  for (const [reference, count] of [["A1:B3", "2"], ["A1:B1000", "999"], ["A1:B1048575", "1,048,574"]]) assert.ok((await pageWith(reference)).includes(`<li>Places: in the worksheet, ${count} rows</li>`), reference);
});
