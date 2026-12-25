import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, openAsBlob, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { sceneWith, tourPart } from "./hostile-workbooks.mjs";
import { blobOf, layerXml, placedScene, renderFile, tourXml } from "./workbooks.mjs";

const MOST_SECONDS = 20;
const HEAP_MEGABYTES = 4096;
const TOO_MUCH = /The tours of this file hold more data than this page can show\./;

if (process.argv[2] === "--open") {
  const start = performance.now();
  const markup = await renderFile(await openAsBlob(process.argv[3]));
  const output = JSON.stringify({ seconds: (performance.now() - start) / 1000, markup: markup.slice(0, 1000) });
  await new Promise((done) => process.stdout.write(output, done));
  process.exit(0);
}

async function markupOfHeavy(blob) {
  const folder = mkdtempSync(join(tmpdir(), "long-"));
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

const box = (field, text) => `<Decorator><Label><${field}><Text>${text}</Text></${field}></Label></Decorator>`;
const pageWith = (...boxes) => blobOf(tourPart(sceneWith(boxes.join(""))));

test("a very long text gives a message, with each kind of line end", async () => {
  for (const lineEnd of ["\r", "\r\n", "\n"]) assert.match(await markupOfHeavy(pageWith(box("Description", `x${lineEnd.repeat(280_000_000 / lineEnd.length)}x`))), TOO_MUCH, JSON.stringify(lineEnd));
  assert.match(await markupOfHeavy(pageWith(box("Title", `x${"\r".repeat(280_000_000)}x`))), TOO_MUCH);
});

test("a text of usual length keeps its lines", async () => {
  for (const lineEnd of ["\r", "\r\n", "\n", "&#13;", "&#13;&#10;"]) assert.match(await renderFile(pageWith(box("Description", `one${lineEnd}two${lineEnd}${lineEnd}three`))), /<p>one\ntwo\n\nthree<\/p>/, JSON.stringify(lineEnd));
  const long = await renderFile(pageWith(box("Description", "a\r\n".repeat(330_000) + "end")));
  assert.doesNotMatch(long, TOO_MUCH);
  assert.doesNotMatch(long, /\r/);
});

const place = (name, at) => `<GeoResolution lt="${at}" ln="${at}"><FormattedAddress>${name}</FormattedAddress></GeoResolution>`;
const cachePart = (cache) => ["customXml/item9.xml", `<VisualizationLState><cg>${gzipSync(cache).toString("base64")}</cg></VisualizationLState>`];
const pageWithCache = (cache) => renderFile(blobOf(["customXml/item1.xml", tourXml("T", placedScene("", layerXml("Cities", "GeoEntity", ["GeoColumn", "City"])))], cachePart(cache)));

test("a long question keeps the saved places", async () => {
  for (const length of [10, 7990, 8001, 100_000]) {
    const markup = await pageWithCache(`<B><I k="?q=${"x".repeat(length)}">${place("A", 1)}</I><I k="?q=b">${place("B", 3)}</I></B>`);
    assert.match(markup, /<dt>Coordinates<\/dt><dd>saved by Excel/, `${length}`);
    assert.match(markup, /<\/button> 2 places</, `${length}`);
    assert.doesNotMatch(markup, /did not read/, `${length}`);
  }
  const longDegrees = await pageWithCache(`<B><GeoResolution lt="${"1".repeat(9000)}" ln="1"/>${place("B", 3)}${place("C", 4)}</B>`);
  assert.match(longDegrees, /<\/button> 2 places</);
});

const wideLayer = (scene, index) => `<LayerDefinition Name="L${scene}-${index}">${Array.from({ length: 15 }, (_, column) => `<Color ModelQueryName="'${"T".repeat(31)}'[${`C${column}`.padEnd(30, "c")}]"/>`).join("")}</LayerDefinition>`;
const wideTour = (scenes) => blobOf(tourPart(...Array.from({ length: scenes }, (_, scene) => sceneWith(Array.from({ length: 10 }, (_, index) => wideLayer(scene, index)).join("")))));

test("the page shows a large tour with many columns, and each table name counts one time for a layer", async () => {
  for (const scenes of [100, 120, 180]) {
    const markup = await renderFile(wideTour(scenes));
    assert.doesNotMatch(markup, TOO_MUCH, `${scenes} scenes`);
    assert.equal(markup.split("<h3").length - 1, scenes);
  }
  const manyTables = Array.from({ length: 200 }, (_, index) => `<LayerDefinition Name="L"><Color ModelQueryName="'${`${index}`.padEnd(7000, "t")}'[c]"/></LayerDefinition>`).join("");
  assert.match(await renderFile(blobOf(tourPart(sceneWith(manyTables)))), TOO_MUCH);
});
