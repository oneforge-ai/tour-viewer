import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolveObjectURL } from "node:buffer";
import { mkdtempSync, openAsBlob, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { blobOf, escapeXml, layerXml, placedScene, tourXml, valueOf } from "./workbooks.mjs";

const pageText = readFileSync(fileURLToPath(new URL("../index.html", import.meta.url)), "utf8");
const insideOf = (tag) => pageText.split(`<${tag}>`)[1].split(`</${tag}>`)[0];
const loadScript = (page) => new Function("document", `${insideOf("script")}
return { readWorkbook, renderFile, distinctPlaces, placesCsv };`)(page);
const { readWorkbook, renderFile, distinctPlaces, placesCsv } = loadScript(undefined);

const BUTTON = "Save the places and their coordinates (CSV)";
const HEADER = "Name,City,County,State,Postal code,Country,Kind,Latitude,Longitude";
const BYTE_ORDER_MARK = Buffer.from([0xef, 0xbb, 0xbf]);

const TOUR = ["customXml/item1.xml", tourXml("T", placedScene("", layerXml("Counties", "GeoEntity", ["GeoColumn", "County"])))];

const answerXml = ({ name = "", address = "", city = "", county = "", state = "", postalCode = "", country = "", kind = "AdminDivision2", latitude = "1.5", longitude = "2.5" }) => {
  const fields = [address, city, county, state, postalCode, country].map((text) => (text ? `<string>${escapeXml(text)}</string>` : '<string xsi:nil="true" />'));
  return `<GeoResolution lt="${latitude}" ln="${longitude}" et="${kind}"><FormattedAddress>${escapeXml(name)}</FormattedAddress><AddressFields>${fields.join("")}</AddressFields></GeoResolution>`;
};
const questionXml = (key, ...answers) => `<I k="${escapeXml(key)}"><Value hc="true"><GeoResolutions>${answers.map(answerXml).join("")}</GeoResolutions></Value></I>`;
const savedPart = (cache, number = 9) => [`customXml/item${number}.xml`, `<VisualizationLState><cg>${gzipSync(cache).toString("base64")}</cg></VisualizationLState>`];
const cacheOf = (...questions) => `<?xml version="1.0" encoding="utf-8"?><BingLatLonCache xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Is xmlns="http://microsoft.data.visualization.geo3d/1.0">${questions.join("")}</Is></BingLatLonCache>`;
const workbookOf = (...questions) => blobOf(TOUR, savedPart(cacheOf(...questions)));
const csvOf = async (blob) => placesCsv(distinctPlaces((await readWorkbook(blob)).places));
const rowsOf = async (...answers) => {
  const text = await csvOf(workbookOf(questionXml("?q", ...answers)));
  assert.ok(text.startsWith(`\u{feff}${HEADER}\r\n`));
  assert.ok(text.endsWith("\r\n"));
  return text.slice(HEADER.length + 3, -2);
};

const DESOTO = { name: "DeSoto", county: "DeSoto Co.", state: "FL", country: "United States", latitude: "27.186319351196289", longitude: "-81.809310913085938" };
const DE_SOTO = { name: "De Soto", county: "De Soto Co.", state: "MS", country: "United States", latitude: "34.875400543212891", longitude: "-89.991836547851563" };

test("gives each answer of one question, with the names of the answer and not of the question", async () => {
  const { places } = await readWorkbook(workbookOf(questionXml("?adminDistrict2=Desot&", DESOTO, DE_SOTO)));
  assert.deepEqual(places, [
    { name: "DeSoto", city: "", county: "DeSoto Co.", state: "FL", postalCode: "", country: "United States", kind: "AdminDivision2", latitude: 27.18631935119629, longitude: -81.80931091308594 },
    { name: "De Soto", city: "", county: "De Soto Co.", state: "MS", postalCode: "", country: "United States", kind: "AdminDivision2", latitude: 34.87540054321289, longitude: -89.99183654785156 },
  ]);
});

test("puts the city, the postal code, and an answer with no city into their columns", async () => {
  const city = { name: "Addison, ME", city: "Addison", county: "Washington Co.", state: "ME", postalCode: "04606", country: "United States", kind: "PopulatedPlace", latitude: "44.5", longitude: "-67.5" };
  assert.equal(await rowsOf(city), '"Addison, ME",Addison,Washington Co.,ME,04606,United States,PopulatedPlace,44.5,-67.5');
  assert.equal(await rowsOf(DE_SOTO), "De Soto,,De Soto Co.,MS,,United States,AdminDivision2,34.87540054321289,-89.99183654785156");
});

test("puts a name with a comma, a quote, or a line break between quotes", async () => {
  for (const [name, field] of [["A, B", '"A, B"'], ['A "B"', '"A ""B"""'], ["A\nB", '"A\nB"'], ["A\rB", '"A\rB"'], ['A, "B"\nC', '"A, ""B""\nC"']]) {
    assert.equal(await rowsOf({ name }), `${field},,,,,,AdminDivision2,1.5,2.5`);
  }
});

test("puts a sign before a text that Excel can run as a formula, and not before a number", async () => {
  for (const sign of ["=", "+", "-", "@"]) {
    assert.equal(await rowsOf({ name: `${sign}1+1`, latitude: "-1.5", longitude: "-2.5" }), `'${sign}1+1,,,,,,AdminDivision2,-1.5,-2.5`);
  }
  assert.equal(await rowsOf({ name: '=HYPERLINK("x","y")', city: "=1" }), `"'=HYPERLINK(""x"",""y"")",'=1,,,,,AdminDivision2,1.5,2.5`);
  assert.equal(await rowsOf({ name: "Stoke-on-Trent" }), "Stoke-on-Trent,,,,,,AdminDivision2,1.5,2.5");
});

test("removes equal rows, also of different questions, and sorts by country, state, county, and name", async () => {
  const place = (name, county, state, country) => ({ name, county, state, country });
  const first = [place("b", "K", "S", "B"), place("a", "K", "S", "B"), place("z", "J", "S", "B")];
  const second = [place("a", "K", "S", "B"), place("z", "Z", "R", "B"), place("z", "Z", "Z", "A")];
  const text = await csvOf(workbookOf(questionXml("?1", ...first), questionXml("?2", ...second)));
  const rows = text.trimEnd().split("\r\n").slice(1).map((row) => row.split(",AdminDivision2")[0]);
  assert.deepEqual(rows, ["z,,Z,Z,,A", "z,,Z,R,,B", "z,,J,S,,B", "a,,K,S,,B", "b,,K,S,,B"]);
});

test("keeps two rows that differ only in the coordinates", async () => {
  assert.equal((await rowsOf(DESOTO, { ...DESOTO, latitude: "27.5" })).split("\r\n").length, 2);
});

test("leaves out an answer with no valid coordinates", async () => {
  const wrong = [{ latitude: "" }, { latitude: "NaN" }, { latitude: "90.1" }, { longitude: "-180.1" }];
  assert.equal(await rowsOf(...wrong.map((values) => ({ name: "Wrong", ...values })), { name: "Pole", latitude: "-90", longitude: "180" }), "Pole,,,,,,AdminDivision2,-90,180");
  assert.doesNotMatch(await renderFile(workbookOf(questionXml("?q", wrong[0]))), /save-places/);
});

test("shows the button with the count of the rows beside the place of the coordinates", async () => {
  const facts = async (...answers) => valueOf(await renderFile(workbookOf(questionXml("?q", ...answers))), "Coordinates");
  const shown = await facts(DESOTO, DE_SOTO, DE_SOTO);
  assert.ok(shown.startsWith("saved by Excel "), shown);
  assert.ok(shown.includes(`<button id="save-places" type="button">${BUTTON}</button> 2 places`), shown);
  assert.match(await facts(DESOTO), /<\/button> 1 place</);
});

test("says beside the button that the HTML file does not hold the places, and only in the page", async () => {
  const sentence = "The HTML file does not hold these places. To keep them, save the CSV file too.";
  const withPlaces = workbookOf(questionXml("?q", DESOTO));
  assert.equal((await renderFile(withPlaces)).split(sentence).length, 2);
  assert.ok(!(await renderFile(blobOf(TOUR))).includes(sentence));
  const page = openPage();
  await page.show(new File([withPlaces], "Places.xlsx"));
  page.clickAt("save");
  assert.ok(!(await page.saved[0].blob.text()).includes(sentence));
});

test("shows no button when the workbook has no saved coordinates", async () => {
  for (const blob of [blobOf(TOUR), workbookOf(), blobOf(TOUR, ["customXml/item9.xml", "<VisualizationLState/>"])]) {
    assert.deepEqual((await readWorkbook(blob)).places, []);
    const markup = await renderFile(blob);
    assert.equal(valueOf(markup, "Coordinates"), "not found");
    assert.ok(!markup.includes(BUTTON));
  }
});

test("names a damaged part of saved coordinates, and shows no button", async () => {
  const broken = `<VisualizationLState><cg>${Buffer.from("not gzip").toString("base64")}</cg></VisualizationLState>`;
  const halfCache = cacheOf(questionXml("?q", DESOTO)).slice(0, -20);
  for (const part of [["customXml/item9.xml", broken], savedPart(halfCache)]) {
    const result = await readWorkbook(blobOf(TOUR, part));
    assert.deepEqual([result.places, result.damaged, result.tours.length], [[], ["customXml/item9.xml"], 1]);
    const markup = await renderFile(blobOf(TOUR, part));
    assert.ok(!markup.includes(BUTTON));
    assert.match(markup, /damaged, and this page did not read them: customXml\/item9\.xml/);
  }
});

function openPage() {
  const listeners = new Map();
  const saved = [];
  const elementOf = (name) => ({ innerHTML: "", files: [], addEventListener: (event, use) => listeners.set(`${name} ${event}`, use) });
  const elements = {
    "#result": elementOf("result"),
    "#file": elementOf("file"),
    style: { textContent: insideOf("style") },
    "meta[http-equiv]": { content: "style-src 'sha256-x'" },
  };
  const createElement = () => ({ click() { saved.push({ name: this.download, blob: resolveObjectURL(this.href) }); } });
  loadScript({ querySelector: (name) => elements[name], createElement, addEventListener: () => {} });
  return {
    saved,
    clickAt: (id) => listeners.get("result click")({ target: { id } }),
    show: async (file) => {
      elements["#file"].files = [file];
      listeners.get("file change")();
      for (let turn = 0; turn < 500 && !elements["#result"].innerHTML.includes("<h2>"); turn += 1) await new Promise((done) => setTimeout(done, 10));
      assert.ok(elements["#result"].innerHTML.includes("<h2>"));
    },
  };
}

test("a click on the button saves the file in UTF-8 with a byte order mark", async () => {
  const page = openPage();
  const blob = workbookOf(questionXml("?q", { name: "Đà Nẵng", country: "Việt Nam" }));
  await page.show(new File([blob], "báo cáo.xlsx"));
  page.clickAt("");
  assert.equal(page.saved.length, 0);
  page.clickAt("save-places");
  assert.equal(page.saved[0].name, "báo cáo.places.csv");
  assert.equal(page.saved[0].blob.type, "text/csv");
  const bytes = Buffer.from(await page.saved[0].blob.arrayBuffer());
  assert.deepEqual(bytes.subarray(0, 3), BYTE_ORDER_MARK);
  assert.equal(bytes.subarray(3).toString("utf8"), `${HEADER}\r\nĐà Nẵng,,,,,Việt Nam,AdminDivision2,1.5,2.5\r\n`);
});

test("the saved HTML file has no button for the places", async () => {
  const page = openPage();
  await page.show(new File([workbookOf(questionXml("?q", DESOTO))], "Sales.xlsx"));
  page.clickAt("save");
  const copy = await page.saved[0].blob.text();
  assert.equal(valueOf(copy, "Coordinates"), "saved by Excel");
  assert.doesNotMatch(copy, /<button/);
});

const READ_WITH_PYTHON = `
import csv, json, sys
with open(sys.argv[1], encoding="utf-8-sig", newline="") as file:
    print(json.dumps(list(csv.reader(file, strict=True))))
`;

function readWithPython(text) {
  const folder = mkdtempSync(join(tmpdir(), "places-"));
  try {
    const path = join(folder, "places.csv");
    writeFileSync(path, text);
    return JSON.parse(execFileSync("python3", ["-I", "-c", READ_WITH_PYTHON, path], { encoding: "utf8", maxBuffer: 100_000_000 }));
  } finally {
    rmSync(folder, { recursive: true });
  }
}

const KNOWN_PLACES = [
  ["De Soto", "De Soto Co.", "MS", "United States", 34.8754, -89.9918],
  ["DeSoto", "DeSoto Co.", "FL", "United States", 27.1863, -81.8093],
  ["Vermont", "", "VT", "United States", 44.0752, -72.6628],
];

const SAMPLES = [
  { file: "a.xlsx", answers: 3192, rows: 2212, known: KNOWN_PLACES },
  { file: "c.xlsx", answers: 10, rows: 10, known: [["Addison, ME", "Washington Co.", "ME", "United States", 44.6177, -67.7389]] },
];

for (const { file, answers, rows, known } of process.env.SAMPLES ? SAMPLES : []) {
  test(`saves the places of the sample ${file}`, async () => {
    const blob = await openAsBlob(join(process.env.SAMPLES, file));
    const { places } = await readWorkbook(blob);
    const [header, ...table] = readWithPython(await csvOf(blob));
    console.log(`${file}: ${places.length} answers, ${table.length} rows, ${header.length} columns`);
    assert.equal(places.length, answers);
    assert.equal(table.length, rows);
    assert.equal(header.join(","), HEADER);
    for (const row of table) {
      assert.equal(row.length, header.length);
      const [latitude, longitude] = row.slice(-2).map(Number);
      assert.ok(latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180, row.join());
    }
    const found = table.map(([name, , county, state, , country, , latitude, longitude]) => [name, county, state, country, Number(Number(latitude).toFixed(4)), Number(Number(longitude).toFixed(4))].join("|"));
    for (const place of known) assert.ok(found.includes(place.join("|")), place.join("|"));
    assert.ok((await renderFile(blob)).includes(`${BUTTON}</button> ${rows.toLocaleString("en-US")} places`));
  });
}

if (process.env.SAMPLES) {
  test("shows no button for the sample b.xlsx", async () => {
    const blob = await openAsBlob(join(process.env.SAMPLES, "b.xlsx"));
    assert.deepEqual((await readWorkbook(blob)).places, []);
    assert.ok(!(await renderFile(blob)).includes("save-places"));
  });
}
