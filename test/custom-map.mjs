import assert from "node:assert/strict";
import { test } from "node:test";
import { CUSTOM_MAP_ID, LOCATIONS, SHELF, TWO_TOURS, blobOf, copyOf, headingsOf, layerXml, listPart, placedScene, renderFile, swappedTours, tourXml, valueOf } from "./workbooks.mjs";

const ON_CUSTOM_MAP = `CustomMapId="${CUSTOM_MAP_ID}"`;
const GLOBE_POSITION = "latitude 0.9608, longitude -0.6321";
const CITIES = layerXml("Cities", "Geo", ["GeoColumn", "City"]);
const PLACES = layerXml("Places", "LatLong", ["Latitude", "Lat"], ["Longitude", "Long"]);
const pageOf = (...scenes) => renderFile(blobOf(LOCATIONS, ["customXml/item1.xml", tourXml("T", ...scenes)]));

test("says that a scene is on a custom map, and shows no latitude and no longitude for it", async () => {
  const markup = await pageOf(placedScene(ON_CUSTOM_MAP, SHELF));
  assert.equal(valueOf(markup, "Camera"), "on a custom map, not on the globe");
  assert.doesNotMatch(markup, /latitude 0\.9608|longitude -0\.6321/);
});

test("names the X and Y columns as the coordinates", async () => {
  const markup = await pageOf(placedScene(ON_CUSTOM_MAP, SHELF));
  assert.equal(valueOf(markup, "Coordinates"), "X and Y columns");
  assert.match(markup, /No points for Shelf: the layer uses X and Y columns/);
});

test("names each kind of coordinates when the layers differ", async () => {
  const markup = await pageOf(placedScene(ON_CUSTOM_MAP, SHELF), placedScene("", CITIES, PLACES));
  assert.equal(valueOf(markup, "Coordinates"), "X and Y columns, not found, columns");
});

test("shows the latitude and the longitude of a scene on the globe", async () => {
  for (const attributes of ["", 'CustomMapId=""', 'CustomMapId="00000000-0000-0000-0000-000000000000"', 'CustomMapId="{00000000-0000-0000-0000-000000000000}"']) {
    const markup = await pageOf(placedScene(attributes, CITIES));
    assert.equal(valueOf(markup, "Camera"), GLOBE_POSITION, attributes);
    assert.doesNotMatch(markup, /custom map/, attributes);
  }
});

test("the saved HTML file has the order of the list, the names of the scenes, and the words custom map", async () => {
  const named = placedScene(`Name="Shelves of the shop" ${ON_CUSTOM_MAP}`, SHELF);
  const copy = await copyOf(blobOf(LOCATIONS, ...swappedTours(named, '<Scene Name="Fly over China"/>'), listPart(3, ...TWO_TOURS)));
  assert.ok(copy.startsWith("<!DOCTYPE html>"));
  assert.deepEqual(headingsOf(copy, 2), ["Tour 1", "Tour 2"]);
  assert.deepEqual(headingsOf(copy, 3), ["Scene 1: Shelves of the shop", "Scene 1: Fly over China"]);
  assert.equal(valueOf(copy, "Camera"), "on a custom map, not on the globe");
  assert.equal(valueOf(copy, "Coordinates"), "X and Y columns");
  assert.doesNotMatch(copy, /latitude 0\.9608/);
});
