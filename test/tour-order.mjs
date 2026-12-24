import assert from "node:assert/strict";
import { test } from "node:test";
import { TWO_TOURS, blobOf, headingsOf, itemWithId, layerXml, listPart, placedScene, readWorkbook, renderFile, swappedTours, tourXml } from "./workbooks.mjs";

const titlesOf = async (...parts) => headingsOf(await renderFile(blobOf(...parts)), 2);

test("shows the tours in the order of the list of the workbook", async () => {
  assert.deepEqual(await titlesOf(...swappedTours(), listPart(3, ...TWO_TOURS)), ["Tour 1", "Tour 2"]);
});

test("reads the list also when its part comes before the tours", async () => {
  assert.deepEqual(await titlesOf(listPart(0, ...TWO_TOURS), ...swappedTours()), ["Tour 1", "Tour 2"]);
});

test("compares the IDs with no regard to capital letters", async () => {
  const capital = "{ABCDEFAB-0000-0000-0000-000000000001}";
  const small = capital.toLowerCase();
  for (const [ofTour, ofList] of [[capital, small], [small, capital]]) {
    const parts = [["customXml/item1.xml", tourXml("Tour 2", "<Scene/>")], ...itemWithId(2, tourXml("Tour 1", "<Scene/>"), ofTour)];
    assert.deepEqual(await titlesOf(...parts, listPart(3, ["Tour 1", ofList])), ["Tour 1", "Tour 2"], ofList);
  }
});

test("shows the tours in the order of the part numbers when the workbook has no list", async () => {
  assert.deepEqual(await titlesOf(...swappedTours()), ["Tour 2", "Tour 1"]);
});

test("shows a tour that is not in the list one time, after the tours of the list", async () => {
  const parts = [
    ["customXml/item1.xml", tourXml("No ID", "<Scene/>")],
    ...itemWithId(2, tourXml("Not in the list", "<Scene/>"), "{33333333-3333-3333-3333-333333333333}"),
    ...itemWithId(4, tourXml("Tour 2", "<Scene/>"), TWO_TOURS[1][1]),
    ...itemWithId(5, tourXml("Tour 1", "<Scene/>"), TWO_TOURS[0][1]),
  ];
  assert.deepEqual(await titlesOf(...parts, listPart(6, ...TWO_TOURS)), ["Tour 1", "Tour 2", "No ID", "Not in the list"]);
});

test("shows the tours when the list names a tour that the workbook does not hold", async () => {
  const gone = ["Gone", "{44444444-4444-4444-4444-444444444444}"];
  assert.deepEqual(await titlesOf(...swappedTours(), listPart(3, gone, ...TWO_TOURS)), ["Tour 1", "Tour 2"]);
});

test("names a damaged list, and shows the tours in the order of the part numbers", async () => {
  const blob = blobOf(...swappedTours(), ["customXml/item3.xml", "<Visualization><Tours></Visualization>"]);
  assert.deepEqual((await readWorkbook(blob)).damaged, ["customXml/item3.xml"]);
  assert.deepEqual(headingsOf(await renderFile(blob), 2), ["Tour 2", "Tour 1"]);
});

test("keeps the texts, the scenes, and the maps of each tour with their tour", async () => {
  const box = "<Decorators><Decorator><Label><Title><Text>Box of Tour 1</Text></Title></Label></Decorator></Decorators>";
  const withBox = placedScene('Name="Scene of Tour 1"', layerXml("Layer of Tour 1", "Geo", ["GeoColumn", "City"]))
    .replace("&lt;/SerializedLayerManager&gt;", () => `${box.replaceAll("<", "&lt;").replaceAll(">", "&gt;")}&lt;/SerializedLayerManager&gt;`);
  const other = placedScene('Name="Scene of Tour 2"', layerXml("Layer of Tour 2", "Geo", ["GeoColumn", "City"]));
  const markup = await renderFile(blobOf(...swappedTours(withBox, other), listPart(3, ...TWO_TOURS)));
  const [, first, second] = markup.split("<h2>");
  for (const text of ["Scene of Tour 1", "Box of Tour 1", "No points for Layer of Tour 1"]) assert.ok(first.includes(text), text);
  for (const text of ["Scene of Tour 2", "No points for Layer of Tour 2"]) assert.ok(second.includes(text), text);
  assert.doesNotMatch(first, /of Tour 2/);
  assert.doesNotMatch(second, /of Tour 1/);
});
