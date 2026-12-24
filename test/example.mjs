import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const pathOf = (name) => fileURLToPath(new URL(name, import.meta.url));
const pageText = readFileSync(pathOf("../index.html"), "utf8");
const scriptText = pageText.split("<script>")[1].split("</script>")[0];
const loadScript = (page) => new Function("document", `${scriptText}
return { readWorkbook, renderFile, EXAMPLE };`)(page);
const { readWorkbook, renderFile, EXAMPLE } = loadScript(undefined);

const makePath = pathOf("../example/make.mjs");
const folder = mkdtempSync(join(tmpdir(), "example-tour-"));
after(() => rmSync(folder, { recursive: true }));

function makeExample(name) {
  execFileSync(process.execPath, [makePath, join(folder, name)]);
  return readFileSync(join(folder, name, "example-tour.xlsx"));
}

const file = makeExample("first run");
const blob = new Blob([file]);
const NOTICE = "This is an example";
const CITIES = ["Tokyo", "Shanghai", "Mumbai", "Jakarta", "Cairo", "Lagos", "London", "New York", "Mexico City", "São Paulo"];

function openPage() {
  const listeners = new Map();
  const elementOf = (name) => ({ innerHTML: "", files: [], value: "", addEventListener: (event, use) => listeners.set(`${name} ${event}`, use) });
  const elements = { "#result": elementOf("result"), "#file": elementOf("file"), "#example": elementOf("example") };
  loadScript({ querySelector: (name) => elements[name], addEventListener: () => {} });
  return {
    input: elements["#file"],
    result: elements["#result"],
    click: () => listeners.get("example click")(),
    select: (selected) => {
      elements["#file"].files = [selected];
      listeners.get("file change")();
    },
  };
}

async function waitFor(condition) {
  for (let turn = 0; turn < 500 && !condition(); turn += 1) await new Promise((done) => setTimeout(done, 10));
  assert.ok(condition(), String(condition));
}

test("the page holds the same bytes as the file that make.mjs writes", () => {
  assert.ok(Buffer.from(EXAMPLE, "base64").equals(file), `Node ${process.versions.node} writes different bytes. example/README.md names the version that gives the bytes of the page.`);
  assert.ok(file.length <= 60_000, `${file.length} bytes`);
});

test("two runs of make.mjs write the same bytes", () => {
  assert.ok(makeExample("second run").equals(file));
});

test("make.mjs writes no file when it gets no folder", () => {
  const run = spawnSync(process.execPath, [makePath], { cwd: folder, encoding: "utf8" });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /Usage: node example\/make\.mjs <folder>/);
  assert.ok(!existsSync(join(folder, "example-tour.xlsx")));
});

test("the example has one tour with four scenes, and its rows are in the worksheet", async () => {
  const result = await readWorkbook(blob);
  assert.deepEqual(result.tours.map((tour) => tour.scenes.length), [4]);
  assert.deepEqual([result.rows, result.coordinates], ["in the worksheet", "columns"]);
  assert.deepEqual(result.tables, [{ name: "Cities", place: "in the worksheet", rows: 10 }]);
  assert.deepEqual([...result.damaged, ...result.tooLarge], []);
});

test("each scene of the example has its own picture, a camera, and a duration", async () => {
  const [{ scenes }] = (await readWorkbook(blob)).tours;
  for (const scene of scenes) {
    const picture = Buffer.from(scene.picture.split(",")[1], "base64");
    assert.equal(picture.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.deepEqual([picture.readUInt32BE(16), picture.readUInt32BE(20)], [424, 234]);
    assert.equal(picture.subarray(-8, -4).toString(), "IEND");
    assert.ok(scene.camera && scene.seconds > 0 && scene.transitionSeconds > 0);
  }
  assert.equal(new Set(scenes.map((scene) => scene.picture)).size, 4);
});

test("each scene of the example explains itself in a text box and draws the ten cities", async () => {
  const { texts, maps } = await readWorkbook(blob);
  assert.deepEqual(texts[0].scenes.map((boxes) => boxes.filter((box) => box.title && box.text).length), [1, 1, 1, 1]);
  assert.deepEqual(maps[0].map((layers) => layers.map(({ points }) => [points.latitudes.length, points.missing])), Array(4).fill([[10, 0]]));
  const words = texts[0].scenes.flat().map((box) => box.text).join(" ");
  assert.deepEqual(CITIES.filter((city) => !words.includes(city)), []);
});

test("the button shows the example as a file of the user, below a notice", async () => {
  const page = openPage();
  page.input.value = "earlier.xlsx";
  page.click();
  await waitFor(() => page.result.innerHTML.includes(NOTICE));
  const [notice, ...rest] = page.result.innerHTML.split("</p>");
  assert.equal(rest.join("</p>"), await renderFile(blob));
  assert.equal(page.input.value, "");
  const [, address] = /<a download="example-tour\.xlsx" href="data:[^,"]*;base64,([^"]*)">/.exec(notice);
  assert.ok(Buffer.from(address, "base64").equals(file));
});

test("a file of the user replaces the example and its notice", async () => {
  const page = openPage();
  page.click();
  await waitFor(() => page.result.innerHTML.includes(NOTICE));
  page.select(blob);
  await waitFor(() => page.result.innerHTML.includes('class="scenes"') && !page.result.innerHTML.includes(NOTICE));
});

test("a file that the user selects while the page reads the example stays on the page", async () => {
  const page = openPage();
  page.click();
  page.select(new Blob(["no workbook"]));
  await new Promise((done) => setTimeout(done, 500));
  assert.match(page.result.innerHTML, /This is not an \.xlsx file/);
  assert.doesNotMatch(page.result.innerHTML, /This is an example/);
});
