import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const HTML_COPY_SENTENCE = /The HTML file does not hold the saved places\b/;
const SCRIPT = "Find-Tours.ps1";
const readText = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const readme = readText("README.md");
const guide = readText("keep-your-tours.html");
const csvButton = /<button id="save-places" type="button">([^<]+)<\/button>/.exec(readText("index.html"))[1];

const stepsOfReadme = [...readme.split("## How to use it\n")[1].split("\n## ")[0].matchAll(/^\d+\. (.*)$/gm)].map((match) => match[1]);
const stepsOfGuide = [...(guide.split("<h2>Open a tour in Tour viewer</h2>")[1] ?? "").split("</ol>")[0].matchAll(/<li>(.*)<\/li>/g)].map((match) => match[1]);
const sentencesOf = (text) => text.replace(/<[^>]*>/g, "\n").split(/(?<=[.!?])\s+|\n+/);

test("the first step of the README gets all files as one ZIP file with the buttons of GitHub", () => {
  assert.match(stepsOfReadme[0], /all files as one ZIP file/);
  assert.match(stepsOfReadme[0], /click "Code", and then click "Download ZIP"/);
  assert.doesNotMatch(stepsOfReadme[0], /`|\bgit\b|PowerShell|command/i);
});

test("the first step of the guide gets the ZIP file and unpacks it into one folder", () => {
  assert.match(stepsOfGuide[0] ?? "", /“Code”, then “Download ZIP”/);
  assert.match(stepsOfGuide[0] ?? "", /into one folder/);
});

for (const [name, text, quoted] of [["README.md", readme, `"${csvButton}"`], ["keep-your-tours.html", guide, `“${csvButton}”`]]) {
  test(`${name} says in one sentence that the HTML file does not hold the places, and names the CSV button`, () => {
    const sentences = sentencesOf(text).filter((sentence) => HTML_COPY_SENTENCE.test(sentence));
    assert.equal(sentences.length, 1);
    assert.ok(sentences[0].includes(quoted), sentences[0]);
  });
}

for (const [name, steps] of [["README.md", stepsOfReadme], ["keep-your-tours.html", stepsOfGuide]]) {
  test(`${name} names ${SCRIPT} in a step before the step that selects a workbook`, () => {
    const find = steps.findIndex((step) => step.includes(SCRIPT));
    const open = steps.findIndex((step) => /\bselect\b/i.test(step));
    assert.ok(find >= 0 && open > find, `${SCRIPT} in step ${find + 1}, select in step ${open + 1}`);
  });
}
