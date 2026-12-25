import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, openAsBlob, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { TWO_ROWS, csvOf, layer, pointParts, rangeParts, savedPlacesPart, sceneWith, tourPart } from "./hostile-workbooks.mjs";
import { blobOf, renderFile } from "./workbooks.mjs";

const MOST_SECONDS = 20;
const HEAP_MEGABYTES = 4096;

if (process.argv[2] === "--open") {
  const start = performance.now();
  const markup = await renderFile(await openAsBlob(process.argv[3]));
  const output = JSON.stringify({ seconds: (performance.now() - start) / 1000, markup: markup.slice(0, 100_000) });
  await new Promise((done) => process.stdout.write(output, done));
  process.exit(0);
}

async function markupOfHeavy(blob) {
  const folder = mkdtempSync(join(tmpdir(), "heavy-"));
  try {
    const path = join(folder, "book.xlsx");
    writeFileSync(path, Buffer.from(await blob.arrayBuffer()));
    const output = execFileSync(process.execPath, [`--max-old-space-size=${HEAP_MEGABYTES}`, fileURLToPath(import.meta.url), "--open", path], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 4 * MOST_SECONDS * 1000 });
    const { seconds, markup } = JSON.parse(output);
    console.log(`${seconds.toFixed(1)} s`);
    assert.ok(seconds < MOST_SECONDS, `${seconds} s`);
    return markup;
  } finally {
    rmSync(folder, { recursive: true });
  }
}

const cell = (reference, value) => `<c r="${reference}"><v>${value}</v></c>`;
const pageWithCells = (cells) => blobOf(tourPart(sceneWith(layer("Places"))), ...pointParts(cells));

test("a cell with a reference that no worksheet has is in no range", async () => {
  assert.match(await markupOfHeavy(pageWithCells(cell(`${"A".repeat(200_000_000)}1`, 1) + TWO_ROWS)), /2 rows on the map/);
  assert.match(await markupOfHeavy(pageWithCells(cell(`A${"1".repeat(200_000_000)}`, 1) + TWO_ROWS)), /2 rows on the map/);
  for (const reference of ["AAAA2", "XFE2", "ZZZ3", "A1048577", "A99999999"]) assert.match(await renderFile(pageWithCells(TWO_ROWS + cell(reference, 95))), /2 rows on the map\. 0 rows have/, reference);
  const lastColumns = [["xl/tables/table1.xml", '<table displayName="Places" ref="XFC1:XFD3"><tableColumns><tableColumn name="Lat"/><tableColumn name="Long"/></tableColumns></table>'], ...pointParts(cell("XFC2", 10) + cell("XFD2", 20) + cell("XFC3", 11) + cell("XFD3", 21)).slice(1)];
  assert.match(await renderFile(blobOf(tourPart(sceneWith(layer("Places"))), ...lastColumns)), /2 rows on the map/);
  assert.match(await renderFile(pageWithCells('<row r="2"><c><v>10</v></c><c><v>20</v></c></row>')), /1 row on the map/);
});

const headerRow = (first) => `<worksheet>${first}<c r="B1" t="str"><v>Long</v></c>${TWO_ROWS}</worksheet>`;
const pageWithHeader = (first) => blobOf(...rangeParts(headerRow(first)), tourPart(sceneWith(layer("S!A1:B3"))));

test("the page compares only the start of a very long name of a column", async () => {
  const entities = "&lt;".repeat(70_000_000);
  for (const first of [`<c r="A1"><v>${entities}</v></c>`, `<c r="A1" t="inlineStr"><is><t>${entities}</t></is></c>`]) assert.match(await markupOfHeavy(pageWithHeader(first)), /did not find the columns of the layer/);
  const names = ['<c r="A1" t="str"><v>Lat</v></c>', '<c r="A1" t="str"><v>&#x0000004c;&#x00000061;&#x00000074;</v></c>', '<c r="A1" t="str"><v>  Lat </v></c>', '<c r="A1" t="inlineStr"><is><t>L&#97;t</t></is></c>'];
  for (const first of names) assert.match(await renderFile(pageWithHeader(first)), /2 rows on the map/, first);
  const longName = "Lat".padEnd(990, "é");
  const encoded = [...longName].map((letter) => `&#x${letter.charCodeAt(0).toString(16).padStart(8, "0")};`).join("");
  const longBook = blobOf(...rangeParts(headerRow(`<c r="A1" t="str"><v>${encoded}</v></c>`)), tourPart(sceneWith(layer("S!A1:B3", longName))));
  assert.match(await renderFile(longBook), /2 rows on the map/);
});

const place = (name, city = "") => `<GeoResolution lt="1" ln="2"><FormattedAddress>${name}</FormattedAddress><AddressFields><a/><a>${city}</a></AddressFields></GeoResolution>`;
const controlLetters = String.fromCharCode(1).repeat(1990);
const longPlaces = (offset, count) => Array.from({ length: count }, (_, index) => place(controlLetters + (offset + index))).join("");

test("the page reads a limited count of letters of the saved places, and a small part after a large one", async () => {
  const large = await markupOfHeavy(blobOf(tourPart(sceneWith("")), ...[2, 3, 4].map((number) => savedPlacesPart(number, longPlaces(number * 1_000_000, 140_000)))));
  assert.match(large, /more data than this page can read, and this page did not read these parts: customXml\/item2\.xml, customXml\/item3\.xml, customXml\/item4\.xml</);
  const mixed = await markupOfHeavy(blobOf(tourPart(sceneWith("")), savedPlacesPart(2, longPlaces(0, 105_000)), savedPlacesPart(3, place("De Soto") + place("Addison"))));
  assert.match(mixed, /did not read these parts: customXml\/item2\.xml</);
  assert.match(mixed, /<\/button> 2 places</);
  const most = await markupOfHeavy(blobOf(tourPart(sceneWith("")), savedPlacesPart(2, longPlaces(0, 95_000)), savedPlacesPart(3, place("De Soto"))));
  assert.match(most, /<\/button> 95,001 places</);
  assert.doesNotMatch(most, /did not read/);
  const twice = blobOf(tourPart(sceneWith("")), savedPlacesPart(2, place("ab", "c") + place("a", "bc") + place("ab", "c")), savedPlacesPart(3, place("a", "bc") + place("1:a", "")));
  assert.deepEqual((await csvOf(twice)).split("\r\n").slice(1, -1).sort(), ["1:a,,,,,,,1,2", "a,bc,,,,,,1,2", "ab,c,,,,,,1,2"]);
});

const textBox = (title, text) => `<Decorator><Label><Title><Text>${title}</Text></Title><Description><Text>${text}</Text></Description></Label></Decorator>`;
const pageWithBoxes = (...boxes) => blobOf(tourPart(sceneWith(boxes.join(""))));
const TOO_MUCH = /class="message">The tours of this file hold more data than this page can show\.</;

test("the page shows a limited count of letters", async () => {
  assert.match(await markupOfHeavy(pageWithBoxes(textBox("", "a\n".repeat(50_000_000)))), TOO_MUCH);
  assert.match(await renderFile(pageWithBoxes(textBox("a".repeat(500_000), "b".repeat(300_000)), textBox("", "c".repeat(300_000)))), TOO_MUCH);
  const longNames = Array.from({ length: 200 }, (_, index) => layer("Places", "Lat", "Long", `${index}`.padEnd(7000, "n"))).join("");
  assert.match(await renderFile(blobOf(tourPart(sceneWith(longNames)))), TOO_MUCH);
  for (const book of [pageWithBoxes(textBox("Title", "b".repeat(900_000))), pageWithBoxes(...Array.from({ length: 400 }, () => textBox("Sales", "c".repeat(2000))))]) {
    const markup = await renderFile(book);
    assert.match(markup, /<h2>Tour<\/h2>/);
    assert.doesNotMatch(markup, TOO_MUCH);
  }
});
