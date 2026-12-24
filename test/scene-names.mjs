import assert from "node:assert/strict";
import { test } from "node:test";
import { blobOf, escapeXml, headingsOf, renderFile, tourXml } from "./workbooks.mjs";

const pageOf = (...scenes) => renderFile(blobOf(["customXml/item1.xml", tourXml("T", ...scenes)]));

test("shows the name of a scene after its number", async () => {
  assert.deepEqual(headingsOf(await pageOf('<Scene Name="Fly over China"/>'), 3), ["Scene 1: Fly over China"]);
});

test("keeps the heading of a scene with no name", async () => {
  const markup = await pageOf("<Scene/>", '<Scene Name=""/>', '<Scene Name="  "/>', '<Scene Name=" Last "/>');
  assert.deepEqual(headingsOf(markup, 3), ["Scene 1", "Scene 2", "Scene 3", "Scene 4: Last"]);
});

test("puts a name with HTML into the page as text", async () => {
  const markup = await pageOf(`<Scene Name="${escapeXml("<img src=x onerror=alert(1)>")}"/>`);
  assert.deepEqual(headingsOf(markup, 3), ["Scene 1: &lt;img src=x onerror=alert(1)&gt;"]);
  assert.doesNotMatch(markup, /<img/);
});
