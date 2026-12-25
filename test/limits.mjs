import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, openAsBlob, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { layer, pointParts, savedPlacesPart, sceneWith, tourPart } from "./hostile-workbooks.mjs";
import { blobOf, renderFile, tourXml } from "./workbooks.mjs";

const MOST_MEGABYTES = { "long texts": 1500, "long pictures": 2100, "many points": 800, "many cells": 900 };
const numbers = (count) => Array.from({ length: count }, (_, index) => index);
const rowsOf = (count) => numbers(count).map((index) => `<c r="A${index + 2}"><v>${index * 7919 % 170_000 / 1000 - 85}</v></c><c r="B${index + 2}"><v>${index * 104_729 % 350_000 / 1000 - 175}</v></c>`).join("");

const LARGE_BOOKS = {
  "long texts": () => blobOf(...numbers(3).map((index) => [`customXml/item${index + 1}.xml`, tourXml(`A tour with a long name ${index}`, "<Scene/>", " ".repeat(290_000_000))])),
  "long pictures": () => blobOf(...numbers(9).map((index) => [`customXml/item${index + 1}.xml`, tourXml("Tour", `<Scene><Frame><Image>iVBORw0KGgo${"AAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ"}${"A".repeat(90_000_000)}</Image></Frame></Scene>`)])),
  "many points": () => blobOf(tourPart(...numbers(500).map(() => sceneWith(layer("Places")))), ...pointParts(rowsOf(60_000), 'ref="A1:B60001"')),
  "many cells": () => blobOf(tourPart(sceneWith(numbers(20).map((index) => layer("Places", "Lat", `c${index}`)).join(""))), ...pointParts("<c/>".repeat(70_000_000), 'ref="A1:U3"', ["Lat", ...numbers(20).map((index) => `c${index}`)])),
};

if (process.argv[2] === "--memory") {
  const before = process.resourceUsage().maxRSS;
  await renderFile(await openAsBlob(process.argv[3]));
  console.log((process.resourceUsage().maxRSS - before) * 1024 / 1_000_000);
  process.exit(0);
}

async function megabytesFor(name) {
  const folder = mkdtempSync(join(tmpdir(), "limits-"));
  try {
    const path = join(folder, "book.xlsx");
    writeFileSync(path, Buffer.from(await LARGE_BOOKS[name]().arrayBuffer()));
    return Number(execFileSync(process.execPath, [fileURLToPath(import.meta.url), "--memory", path], { encoding: "utf8" }));
  } finally {
    rmSync(folder, { recursive: true });
  }
}

async function longestBlockOf(work) {
  let last = performance.now();
  let longest = 0;
  const look = () => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
  };
  const timer = setInterval(look, 5);
  const result = await work();
  look();
  clearInterval(timer);
  return { result, seconds: longest / 1000 };
}

test("other work goes on while the page reads a long text of entities", async () => {
  const blob = blobOf(tourPart(`<Scene><LayersContent>${"&lt;".repeat(40_000_000)}</LayersContent></Scene>`));
  const { result, seconds } = await longestBlockOf(() => renderFile(blob));
  console.log(`longest block ${seconds.toFixed(2)} s`);
  assert.match(result, /The layers of this scene are damaged/);
  assert.ok(seconds < 3, `${seconds} s`);
});

test("other work goes on while the page reads many cells and sorts many places", async () => {
  const places = Array.from({ length: 150_000 }, (_, index) => `<GeoResolution lt="1" ln="2"><FormattedAddress>${"n".repeat(1000)}${index * 7919 % 1_000_003}</FormattedAddress></GeoResolution>`).join("");
  const blob = blobOf(tourPart(sceneWith(layer("Places"))), ...pointParts("<c/>".repeat(40_000_000)), savedPlacesPart(2, places));
  const { result, seconds } = await longestBlockOf(() => renderFile(blob));
  console.log(`longest block ${seconds.toFixed(2)} s`);
  assert.match(result, /150,000 places/);
  assert.ok(seconds < 2.5, `${seconds} s`);
});

test("a cell with very many signs in a CDATA part is a part that the page does not read", async () => {
  const cells = `<c r="A2"><v><![CDATA[${"<".repeat(280_000_000)}]]></v></c>`;
  const markup = await renderFile(blobOf(tourPart(sceneWith(layer("Places"))), ...pointParts(cells)));
  assert.match(markup, /more data than this page can read, and this page did not read these parts: xl\/worksheets\/sheet1\.xml/);
});

for (const name of Object.keys(LARGE_BOOKS)) {
  test(`the page needs at most ${MOST_MEGABYTES[name]} MB for ${name}`, async () => {
    const megabytes = await megabytesFor(name);
    console.log(`${name}: ${megabytes.toFixed(0)} MB`);
    assert.ok(megabytes < MOST_MEGABYTES[name], `${megabytes} MB`);
  });
}
