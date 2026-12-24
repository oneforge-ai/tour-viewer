import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const DRAWING_LIMIT = 300_000;
const root = new URL("../", import.meta.url);
const readText = (name) => readFileSync(new URL(name, root), "utf8");
const documents = ["README.md", "example/README.md", ...readdirSync(new URL("docs/", root)).filter((name) => name.endsWith(".md")).map((name) => `docs/${name}`)];
const relativeLinksOf = (name) => [...readText(name).matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1]).filter((link) => !/^[a-z][a-z0-9+.-]*:/i.test(link));
const pageBytes = readFileSync(new URL("index.html", root));
const checkText = readText("docs/check-it-yourself.md");

for (const name of documents) {
  test(`each relative link of ${name} names a file`, () => {
    for (const link of relativeLinksOf(name)) {
      const target = new URL(link.split("#")[0], new URL(name, root));
      console.log(`${name}: ${link}`);
      assert.ok(target.href.startsWith(root.href) && existsSync(target), link);
    }
  });
}

test("the README links each document", () => {
  const links = relativeLinksOf("README.md");
  for (const name of documents.filter((document) => document !== "README.md")) assert.ok(links.includes(name), name);
});

test("the drawing of the README has only shapes and text", () => {
  const drawing = readText("docs/tour-viewer.svg");
  assert.ok(relativeLinksOf("README.md").includes("docs/tour-viewer.svg"));
  assert.ok(drawing.length <= DRAWING_LIMIT, `${drawing.length} bytes`);
  const elements = new Set([...drawing.matchAll(/<([a-z]+)/gi)].map((match) => match[1]));
  assert.deepEqual([...elements].sort(), ["circle", "path", "rect", "svg", "text", "title"]);
  assert.doesNotMatch(drawing, /data:|base64|href|url\(/i);
});

test("readme-picture.mjs makes the drawing of the README from the page", () => {
  const folder = mkdtempSync(join(tmpdir(), "readme-picture-"));
  try {
    execFileSync(process.execPath, [fileURLToPath(new URL("tools/readme-picture.mjs", root)), folder]);
    assert.ok(readFileSync(join(folder, "tour-viewer.svg"), "utf8") === readText("docs/tour-viewer.svg"));
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test("the document about the checks gives the policy line of the page, with no hash", () => {
  const policyLine = pageBytes.toString("utf8").split("\n").find((line) => line.includes("Content-Security-Policy"));
  const lineWithNoHash = policyLine.replace(/'sha256-[^']{44}'/g, "'sha256-…'");
  assert.ok(checkText.split("\n").includes(lineWithNoHash), lineWithNoHash);
});

test("the document about the checks gives the sha256 of the page", () => {
  const sha256 = createHash("sha256").update(pageBytes).digest("hex");
  const shown = checkText.match(/\b[0-9a-f]{64}\b/g);
  assert.deepEqual(shown, [sha256, sha256]);
});
