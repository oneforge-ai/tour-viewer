import assert from "node:assert/strict";
import { openAsBlob, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { blobOf, copyOf, escapeXml, headingsOf, layerXml, placedScene, readWorkbook, renderFile, tourXml } from "./workbooks.mjs";

const TITLE = "Places that Excel saved";
const WARNING = "that Excel saved in this workbook, not the places of one layer. For some names, Excel saved more than one place, or a wrong place. So the map can show places that your tour does not use.";
const PICTURE = "<Frame><Image>iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==</Image></Frame>";
const NAMES = layerXml("Counties", "GeoEntity", ["GeoColumn", "County"]);
const scene = placedScene("", NAMES);
const sceneWithPicture = scene.replace(/<Frame>.*?<\/Frame>/, PICTURE);

const answerXml = ({ name = "Place", state = "", country = "", latitude = 0, longitude = 0 }) =>
  `<GeoResolution lt="${latitude}" ln="${longitude}" et="PopulatedPlace"><FormattedAddress>${escapeXml(name)}</FormattedAddress><AddressFields>${["", "", "", state, "", country].map((text) => `<string>${escapeXml(text)}</string>`).join("")}</AddressFields></GeoResolution>`;
const savedPart = (places) => ["customXml/item9.xml", `<VisualizationLState><cg>${gzipSync(`<BingLatLonCache>${places.map(answerXml).join("")}</BingLatLonCache>`).toString("base64")}</cg></VisualizationLState>`];
const workbookOf = (places, tourScene = scene) => blobOf(["customXml/item1.xml", tourXml("T", tourScene)], ...(places ? [savedPart(places)] : []));
const at = (latitude, longitude, more = {}) => ({ latitude, longitude, ...more });

const pointsOf = (markup) => [...markup.matchAll(/<path class="points[^"]*"[^>]* d="([^"]*)"/g)].map((found) => found[1]);
const countOf = (markup) => /<li class="layer-1"><span>([^<]*)<\/span>/.exec(markup)[1];

test("draws no map when the workbook has no saved place", async () => {
  for (const places of [null, [], [at("NaN", 5)]]) {
    const markup = await renderFile(workbookOf(places));
    assert.doesNotMatch(markup, /<svg|<figure/);
    assert.ok(!markup.includes(TITLE));
  }
});

test("draws one place in the middle of the map", async () => {
  const markup = await renderFile(workbookOf([at(41.8, -87.6)]));
  assert.deepEqual(pointsOf(markup), ["M480 300h0"]);
  assert.equal(countOf(markup), "1 place");
});

test("draws two equal places as one point and counts them one time", async () => {
  const markup = await renderFile(workbookOf([at(5, 5), at(5, 5)]));
  assert.deepEqual(pointsOf(markup), ["M480 300h0"]);
  assert.equal(countOf(markup), "1 place");
});

test("counts two names in one position as two places", async () => {
  const markup = await renderFile(workbookOf([at(5, 5, { name: "A" }), at(5, 5, { name: "B" })]));
  assert.deepEqual(pointsOf(markup), ["M480 300h0"]);
  assert.equal(countOf(markup), "2 places");
});

test("draws places on both sides of longitude 180 next to each other", async () => {
  const markup = await renderFile(workbookOf([at(0, 179), at(0, -180), at(0, -179)]));
  assert.deepEqual(pointsOf(markup), ["M30 300h0M480 300h0M930 300h0"]);
});

test("puts one map above the tours, with the sentences about all places and about wrong places", async () => {
  const markup = await renderFile(workbookOf([at(1, 2), at(3, 4)]));
  assert.equal(markup.split("<svg").length, 2);
  assert.ok(markup.indexOf('class="points') < markup.indexOf("<h2>"));
  assert.deepEqual(headingsOf(markup, 3)[0], TITLE);
  assert.deepEqual(headingsOf(markup, 2), ["T"]);
  assert.ok(markup.includes(`These are all places ${WARNING}`));
  assert.match(markup, new RegExp(`aria-label="${TITLE}"`));
});

test("draws no new map when no layer uses names of places, and keeps the CSV button", async () => {
  const columns = layerXml("Points", "LatLong", ["Latitude", "Lat"], ["Longitude", "Long"]);
  const hidden = NAMES.replace("<LayerDefinition ", '<LayerDefinition Visible="false" ');
  for (const layers of [[columns], [hidden], []]) {
    const markup = await renderFile(workbookOf([at(1, 2), at(3, 4)], placedScene("", ...layers)));
    assert.ok(markup.includes('id="save-places"'));
    assert.ok(!markup.includes(TITLE));
    assert.doesNotMatch(markup, /<svg|The HTML file has only a map/);
  }
});

test("draws only the places of a country that has 90 % of the places, and counts the others", async () => {
  const inside = Array.from({ length: 9 }, (_, index) => at(40 + index, -100, { name: `In ${index}`, country: "United States" }));
  const outside = at(-20, 165, { name: "New Caledonia", country: "New Caledonia" });
  const markup = await renderFile(workbookOf([...inside, outside]));
  assert.equal(countOf(markup), "9 places, country: United States");
  assert.ok(markup.includes(`These are 9 places of the 10 ${WARNING}`));
  assert.match(markup, /1 place has a different country or no country, and the map does not show it\. The CSV file of Tour viewer has all places\./);
  assert.deepEqual(pointsOf(markup), pointsOf(await renderFile(workbookOf(inside))));
  const more = await renderFile(workbookOf([...inside.slice(1), outside, at(1, 1)]));
  assert.equal(countOf(more), "10 places");
  assert.doesNotMatch(more, /a different country/);
  const many = await renderFile(workbookOf([...inside, ...inside.map((place) => ({ ...place, longitude: -90 })), outside, at(1, 1)]));
  assert.match(many, /2 places have a different country or no country, and the map does not show them\./);
});

test("draws all places when 90 % of them have no country", async () => {
  const markup = await renderFile(workbookOf([...Array.from({ length: 9 }, (_, index) => at(index, 0)), at(20, 20, { country: "Chad" })]));
  assert.equal(countOf(markup), "10 places");
});

test("shows a country with markup as text, and a name with markup adds no element", async () => {
  const place = { name: "<script>alert(1)</script>", country: "<script>alert(2)</script><img src=x onerror=alert(3)>" };
  const blob = workbookOf([...Array.from({ length: 9 }, (_, index) => at(index, 0, place)), at(20, 20)]);
  for (const markup of [await renderFile(blob), await copyOf(blob)]) {
    assert.equal(countOf(markup), "9 places, country: &lt;script&gt;alert(2)&lt;/script&gt;&lt;img src=x onerror=alert(3)&gt;");
    assert.doesNotMatch(markup, /<script|<img|alert\(1\)/);
  }
});

test("the page says beside the CSV button what the saved HTML file has", async () => {
  const markup = await renderFile(workbookOf([at(1, 2)]));
  assert.ok(markup.includes("The HTML file does not hold these places. To keep them, save the CSV file too. The HTML file has only a map of them, with no names and no exact coordinates."));
});

test("the saved HTML file has the same map as the page, and says what it does not have", async () => {
  const blob = workbookOf([at(1, 2), at(3, 4)]);
  const note = "\n<p>This file has only a map of the places, with no names and no exact coordinates.</p>";
  const mapOf = (markup) => /<section class="saved-places">.*?<\/section>/s.exec(markup)[0];
  const [page, copy] = [mapOf(await renderFile(blob)), mapOf(await copyOf(blob))];
  assert.ok(!page.includes(note));
  assert.ok(copy.includes(note));
  assert.equal(copy.replace(note, ""), page);
  assert.doesNotMatch(await copyOf(blobOf(["customXml/item1.xml", tourXml("T", scene)])), /only a map/);
});

test("a layer with names of places keeps its sentence, and names the new map only when the page draws it", async () => {
  const start = `This layer uses names of places. The map &quot;${TITLE}&quot; above the tours shows `;
  const noPoints = '<p class="no-points">No points for Counties: the layer has no columns for latitude and longitude.</p>';
  const sentenceOf = async (places, tourScene) => {
    const markup = await renderFile(workbookOf(places, tourScene));
    return markup.split(`${noPoints}<p class="no-points">`)[1].split("</p>")[0];
  };
  assert.ok((await sentenceOf([at(1, 2)], scene)).startsWith(start));
  assert.ok((await sentenceOf([at(1, 2)], sceneWithPicture)).startsWith(start));
  assert.match(await sentenceOf([at(1, 2)], sceneWithPicture), / The saved picture shows the map of this scene\.$/);
  assert.equal(await sentenceOf([], scene), "This layer uses names of places. This page does not draw them.");
  assert.equal(await sentenceOf([], sceneWithPicture), "This layer uses names of places, and the saved picture shows the map.");
});

test("reads and draws 20,000 saved places in less than 2 seconds", async () => {
  const places = Array.from({ length: 20_000 }, (_, index) => at((index * 7919) % 17_000 / 100 - 85, (index * 104_729) % 36_000 / 100 - 180, { name: `Place ${index}`, country: `Country ${index % 200}` }));
  const blob = workbookOf(places);
  const start = performance.now();
  const markup = await renderFile(blob);
  const seconds = (performance.now() - start) / 1000;
  console.log(`read and draw ${seconds.toFixed(2)} s, ${markup.length} letters`);
  assert.equal(countOf(markup), "20,000 places");
  assert.ok(seconds < 2, `${seconds} s`);
});

test("the README, the guide, and the document about the places name the map", () => {
  const textOf = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
  for (const name of ["README.md", "docs/places.md"]) assert.ok(textOf(name).includes(`"${TITLE}"`), name);
  assert.match(textOf("keep-your-tours.html"), /Saved places are on one map\./);
});

if (process.env.SAMPLES) {
  test("draws no new map for the sample c.xlsx, which has saved places and no layer that uses names of places", async () => {
    const blob = await openAsBlob(join(process.env.SAMPLES, "c.xlsx"));
    assert.equal((await readWorkbook(blob)).places.length, 10);
    assert.ok(!(await renderFile(blob)).includes(TITLE));
  });

  test("draws the 2,086 places of the main country of the sample a.xlsx", async () => {
    const markup = await renderFile(await openAsBlob(join(process.env.SAMPLES, "a.xlsx")));
    assert.equal(countOf(markup), "2,086 places, country: United States");
    assert.match(markup, /126 places have a different country or no country/);
  });
}
