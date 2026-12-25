import assert from "node:assert/strict";
import { test } from "node:test";
import { TWO_ROWS, layer, pointParts, tourPart } from "./hostile-workbooks.mjs";
import { blobOf, copyOf, escapeXml, renderFile, valueOf } from "./workbooks.mjs";

const sceneXml = ({ layers = "", decorators = "", more = "" }) =>
  `<Scene>${more}<LayersContent>${escapeXml(`<SerializedLayerManager><LayerDefinitions>${layers}</LayerDefinitions><Decorators>${decorators}</Decorators></SerializedLayerManager>`)}</LayersContent></Scene>`;
const typedLayer = (type, inside = "") => `<LayerDefinition Name="Sales"><GeoVis VisualType="${type}"><GeoFieldWellDefinition>${inside}</GeoFieldWellDefinition></GeoVis></LayerDefinition>`;
const decorator = (kind, visible = "true") => `<Decorator><IsVisible>${visible}</IsVisible><${kind}><LayerId>1</LayerId></${kind}></Decorator>`;
const filterXml = (conditions) => `<Filter><FCs>${conditions}</FCs></Filter>`;
const CITY_FILTER = filterXml(`<CFCStr><Measure ModelQueryName="'Places'[City]"/><Is><I>A</I></Is></CFCStr>`);
const FILTER_SENTENCE = "The tour has a filter on this layer.";
const MAP_SENTENCE = "The map also shows the rows that the filter removes.";
const pageOf = (scene, ...parts) => renderFile(blobOf(tourPart(sceneXml(scene)), ...parts));
const notShownIn = (markup) => (markup.includes("<dt>Not shown</dt>") ? [...valueOf(markup, "Not shown").matchAll(/<li>([^<]*)<\/li>/g)].map((match) => match[1]) : []);

for (const [type, words] of [["RegionChart", "regions"], ["HeatMapChart", "heat map"], ["PieChart", "pie charts"], ["StackedColumnChart", "stacked columns"], ["PointMarkerChart", "points"]]) {
  test(`names the type ${type} of a layer`, async () => {
    assert.ok((await pageOf({ layers: typedLayer(type) })).includes(`<li>Sales (in Excel: ${words})`));
  });
}

test("shows no text of the file for a type or an effect that the page does not know", async () => {
  const markup = await pageOf({ layers: typedLayer("NewChart") + typedLayer("__proto__"), more: "<Effect>CallNow555</Effect>" });
  assert.equal(markup.match(/<li>Sales \(in Excel: not known\)/g).length, 2);
  assert.deepEqual(notShownIn(markup), ["a camera effect"]);
  assert.doesNotMatch(markup, /NewChart|proto|555/);
});

test("says that the page does not show a 2D chart", async () => {
  assert.deepEqual(notShownIn(await pageOf({ decorators: decorator("Chart") })), ["a 2D chart"]);
});

test("says that the page does not show a legend", async () => {
  assert.deepEqual(notShownIn(await pageOf({ decorators: decorator("Legend") + decorator("Legend") })), ["a legend"]);
});

test("says that the page does not show a time label, a flat map, and an effect", async () => {
  const more = "<Effect>Figure8</Effect><FlatModeEnabled>true</FlatModeEnabled>";
  assert.deepEqual(notShownIn(await pageOf({ decorators: decorator("Time"), more })), ["a time label", "the flat map of Excel", "the camera effect &quot;Figure 8&quot;"]);
  assert.deepEqual(notShownIn(await pageOf({ more: "<Effect>PushIn</Effect>" })), ["the camera effect &quot;Push In&quot;"]);
});

test("names no part that the scene does not have or that Excel hides", async () => {
  const more = "<Effect>Station</Effect><FlatModeEnabled>false</FlatModeEnabled>";
  const markup = await pageOf({ layers: '<LayerDefinition Name="Sales"/>', decorators: decorator("Legend", "false") + decorator("Label"), more });
  assert.deepEqual(notShownIn(markup), []);
  assert.ok(markup.includes("<li>Sales (no columns)</li>"));
});

test("says that the tour has a filter on a layer, and what the map shows", async () => {
  const filtered = await pageOf({ layers: layer("Places").replace("</LatLong>", `</LatLong>${CITY_FILTER}`) }, ...pointParts(TWO_ROWS));
  assert.match(filtered, /2 rows on the map/);
  assert.ok(filtered.includes(`</ul> ${FILTER_SENTENCE} ${MAP_SENTENCE}</li>`));
  const withNoMap = await pageOf({ layers: typedLayer("PieChart", CITY_FILTER) });
  assert.ok(withNoMap.includes(FILTER_SENTENCE));
  assert.ok(!withNoMap.includes(MAP_SENTENCE));
  for (const empty of ["", "<Filter/>", filterXml("")]) assert.ok(!(await pageOf({ layers: typedLayer("PieChart", empty) })).includes(FILTER_SENTENCE));
});

test("the saved copy has the same facts", async () => {
  const scene = sceneXml({ layers: typedLayer("HeatMapChart", CITY_FILTER), decorators: decorator("Chart") });
  const copy = await copyOf(blobOf(tourPart(scene)));
  assert.ok(copy.includes("<li>Sales (in Excel: heat map)"));
  assert.ok(copy.includes(FILTER_SENTENCE));
  assert.deepEqual(notShownIn(copy), ["a 2D chart"]);
});
