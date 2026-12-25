import assert from "node:assert/strict";
import { test } from "node:test";
import { layer, pointParts, sceneWith, sheetLinks, sheetPart, tablePart, tourPart } from "./hostile-workbooks.mjs";
import { TWO_TOURS, blobOf, listPart, renderFile, swappedTours } from "./workbooks.mjs";

const OLD_CONTAINER = "d0cf11e0a1b11ae1";
const containerWith = (name) => {
  const bytes = Buffer.alloc(4096);
  Buffer.from(OLD_CONTAINER, "hex").copy(bytes);
  Buffer.from(name, "utf16le").copy(bytes, 1024);
  return new Blob([bytes]);
};
const messageOf = async (blob) => /class="message">([^<]*)</.exec(await renderFile(blob))?.[1] ?? "";

test("the sentence for a file with a password tells the user to work on a copy", async () => {
  const sentence = await messageOf(containerWith("EncryptedPackage"));
  assert.match(sentence, /password/);
  assert.match(sentence, /make a copy of the file, remove the protection from the copy/);
  assert.match(sentence, /Nobody tested if the copy keeps the tour\./);
  assert.match(await messageOf(containerWith("Workbook")), /^This is an old \.xls file\./);
  assert.match(await messageOf(blobOf(["xl/workbook.bin", "x"], tourPart(sceneWith("")))), /save a copy as \.xlsx, and keep the \.xlsb file/);
  assert.match(await messageOf(new Blob(["State,County\n"])), /^This is not an \.xlsx file\./);
  assert.equal(await messageOf(blobOf(tourPart(sceneWith("")))), "");
});

const DAMAGED = "These parts of the file are damaged, and this page did not read them: ";
const UNUSUAL = "a part with an unusual name";
const linkToPart = (name) => ["customXml/_rels/item1.xml.rels", `<Relationships><Relationship Id="rId1" Target="/${name}"/></Relationships>`];
const messageForPart = (name) => messageOf(blobOf(...swappedTours().map((part) => (part[0] === linkToPart(name)[0] ? linkToPart(name) : part)), listPart(3, ...TWO_TOURS), [name, "<open>"]));

test("a notice shows the name of a part only in the usual form", async () => {
  const unusual = ["www.hostile.example/get-the-new-viewer", "customXml/READ-THIS.Get-it-at-www.hostile.example", "hostile.example", "customXml/call.hostile.xml", "xl/CALL0123456789.xml", "Open/the/other/viewer/now.xml", "Get the new viewer.xml", "customXml/item1.xml.example"];
  for (const name of unusual) assert.equal(await messageForPart(name), DAMAGED + UNUSUAL, name);
  for (const name of ["customXml/itemProps1.xml", "customXml/itemProps12.xml", "xl/theme/theme1.xml", "docProps/core.xml", "xl/binaryIndex1.bin"]) assert.equal(await messageForPart(name), DAMAGED + name);
  const links = blobOf(tourPart(sceneWith(layer("Places"))), tablePart("Places", 'ref="A1:B3"'), sheetPart(""), [sheetLinks[0], "<open>"]);
  assert.equal(await messageOf(links), `${DAMAGED}xl/worksheets/_rels/sheet1.xml.rels`);
  const [table, tableLinks] = pointParts();
  assert.equal(await messageOf(blobOf(tourPart(sceneWith(layer("Places"))), table, tableLinks, ["xl/worksheets/sheet1.xml", "<c"], ["_rels/.rels", "<open>"])), `${DAMAGED}_rels/.rels`);
});
