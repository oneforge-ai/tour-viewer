import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const LICENCE_FACTS = ["MIT", "The tour-viewer authors", "https://github.com/oneforge-ai/tour-viewer/blob/main/LICENSE"];
const ADDRESS_AS_TEXT = "github.com/oneforge-ai/tour-viewer/blob/main/LICENSE";
const PAGE_OF_THE_QUOTES = "https://support.microsoft.com/en-us/excel/3d-maps-is-disabled-by-default-in-excel-for-windows";
const QUOTES = /“This command is currently disabled”|“removes the protection that this security update provides and doesn't resolve the underlying vulnerabilities”/;
const readText = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

test("Find-Tours.ps1 holds its licence, its authors, and the address of LICENSE in a verbose line", () => {
  const line = /^Write-Verbose '([^'\n]*)'$/m.exec(readText("Find-Tours.ps1"))?.[1] ?? "";
  for (const fact of LICENCE_FACTS) assert.ok(line.includes(fact), fact);
});

test("the footer of index.html holds its licence, its authors, and the address of LICENSE as text", () => {
  const footer = readText("index.html").split("<footer>")[1].split("</footer>")[0];
  for (const fact of ["MIT", "The tour-viewer authors", ADDRESS_AS_TEXT]) assert.ok(footer.includes(fact), fact);
  assert.doesNotMatch(footer, /https:|href/);
});

test("the head of the guide names its licence, its authors, and the address of LICENSE", () => {
  const head = readText("keep-your-tours.html").split("<body>")[0];
  const line = /^<meta name="license" content="([^"\n]*)">$/m.exec(head)?.[1] ?? "";
  for (const fact of LICENCE_FACTS) assert.ok(line.includes(fact), fact);
});

test("each block of the guide with a quote of Microsoft links the page of the quote", () => {
  const body = readText("keep-your-tours.html").split("<body>")[1];
  const quoting = body.match(/<(h1|p|li)\b[^>]*>[\s\S]*?<\/\1>/g).filter((block) => QUOTES.test(block));
  assert.equal(quoting.length, 2);
  for (const block of quoting) assert.ok(block.includes(`href="${PAGE_OF_THE_QUOTES}"`), block);
});

const AI_SENTENCE = "AI agents wrote the code and the tests, and no person read each line.";
const AI_SENTENCE_OF_THE_GUIDE = "AI agents wrote this guide and Tour viewer, and no person read each line.";
const footerOf = (name) => readText(name).split("<footer>")[1].split("</footer>")[0];
const paragraphsOf = (footer) => [...footer.matchAll(/^<p(?: class="quiet")?>(.*)<\/p>$/gm)].map((match) => match[1]);

test("the footer of index.html says in a visible paragraph that AI agents wrote the code", () => {
  assert.ok(paragraphsOf(footerOf("index.html")).includes(AI_SENTENCE));
});

test("the footer of the guide says that AI agents wrote the guide and Tour viewer", () => {
  assert.ok(paragraphsOf(footerOf("keep-your-tours.html")).includes(AI_SENTENCE_OF_THE_GUIDE));
});

test("the verbose line of Find-Tours.ps1 says that AI agents wrote the code", () => {
  const line = /^Write-Verbose '([^'\n]*)'$/m.exec(readText("Find-Tours.ps1"))?.[1] ?? "";
  assert.ok(line.includes(AI_SENTENCE), line);
});
