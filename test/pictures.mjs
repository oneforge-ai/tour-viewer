import assert from "node:assert/strict";
import { test } from "node:test";
import { openPage } from "./page.mjs";
import { blobOf, copyOf, tourXml } from "./workbooks.mjs";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const pictureWith = (...bytes) => Buffer.concat([PNG, Buffer.from(bytes)]);
const inLines = (text) => text.replace(/.{40}/g, "$&\r\n");
const sceneWithText = (text) => `<Scene><Frame><Image>${text}</Image></Frame></Scene>`;
const sceneWithPicture = (picture) => sceneWithText(inLines(picture.toString("base64")));
const workbookFile = (name, ...tours) => new File([blobOf(...tours.map((scenes, index) => [`customXml/item${index + 1}.xml`, tourXml(`Tour ${index + 1}`, ...scenes)]))], name);
const buttonsOf = (markup) => [...markup.matchAll(/<button id="(save-picture-[^"]*)" type="button">([^<]*)<\/button>/g)].map(([, id, label]) => [id, label]);

test("the button near a picture saves the bytes that the workbook holds", async () => {
  const pictures = [[pictureWith(), pictureWith(1)], [pictureWith(2, 3)]];
  const page = openPage();
  await page.open(workbookFile("Sales.xlsm", ...pictures.map((scenes) => scenes.map(sceneWithPicture))));
  assert.deepEqual(buttonsOf(page.shown()), [
    ["save-picture-1-1", "Save the picture of scene 1"],
    ["save-picture-1-2", "Save the picture of scene 2"],
    ["save-picture-2-1", "Save the picture of scene 1"],
  ]);
  assert.match(page.shown(), /<img [^>]*><button id="save-picture-1-1"/);
  for (const [id] of buttonsOf(page.shown())) page.clickAt(id);
  assert.deepEqual(page.saved.map(({ name, blob }) => [name, blob.type]), [
    ["Sales.tour-1-scene-1.png", "image/png"],
    ["Sales.tour-1-scene-2.png", "image/png"],
    ["Sales.tour-2-scene-1.png", "image/png"],
  ]);
  for (const [index, picture] of pictures.flat().entries()) {
    assert.ok(Buffer.from(await page.saved[index].blob.arrayBuffer()).equals(picture), `picture ${index + 1}`);
  }
});

test("a picture that is not a PNG file has no button and gives no file", async () => {
  const base64 = PNG.toString("base64");
  const texts = ["", Buffer.from("This is not a picture.".repeat(4)).toString("base64"), `data:image/png;base64,${base64}`, `${base64}A`, base64.slice(0, -1), `${base64.slice(0, 40)}=${base64.slice(40)}`];
  const page = openPage();
  await page.open(workbookFile("Sales.xlsx", texts.map(sceneWithText)));
  assert.equal(page.shown().match(/No picture that this page can show/g).length, texts.length);
  assert.doesNotMatch(page.shown(), /save-picture/);
  assert.deepEqual(page.saved, []);
});

test("the saved copy has the pictures and no button", async () => {
  const file = workbookFile("Sales.xlsx", [sceneWithPicture(pictureWith()), sceneWithPicture(pictureWith(1))]);
  const page = openPage();
  await page.open(file);
  page.clickAt("save");
  for (const copy of [await page.saved[0].blob.text(), await copyOf(file)]) {
    assert.equal(copy.match(/<img src="data:image\/png;base64,/g).length, 2);
    assert.doesNotMatch(copy, /<button/);
  }
});
