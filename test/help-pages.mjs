import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const readText = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const pageOf = (language) => readText(`docs/open-a-3d-maps-tour-without-excel${language}.md`);
const scriptOf = (page) => page.split("```powershell\n")[1].split("```")[0];
const LANGUAGES = {
  "": {
    noTour: "If it prints nothing, and no error, the workbook holds no tour. After an error, the workbook can still hold a tour, so keep the file.",
    noWindows: "Nobody tested the page on Windows.",
  },
  ".de": {
    noTour: "Wenn das Skript nichts ausgibt, auch keinen Fehler, enthält die Arbeitsmappe keine Tour. Nach einem Fehler kann die Arbeitsmappe trotzdem eine Tour enthalten. Behalten Sie deshalb die Datei.",
    noWindows: "Unter Windows hat niemand die Seite getestet.",
  },
  ".fr": {
    noTour: "Si le script n'affiche rien, pas même une erreur, le classeur ne contient aucune visite guidée. Après une erreur, le classeur peut quand même contenir une visite guidée : gardez donc le fichier.",
    noWindows: "Personne n'a testé la page sous Windows.",
  },
  ".ja": {
    noTour: "何も表示されず、エラーも表示されない場合、そのブックにツアーは入っていません。エラーが表示された場合は、ブックにツアーが入っている可能性があるので、ファイルを残しておいてください。",
    noWindows: "Windows では、このページを誰もテストしていません。",
  },
};

test("the four help pages have the same script", () => {
  for (const language of Object.keys(LANGUAGES)) assert.equal(scriptOf(pageOf(language)), scriptOf(pageOf("")), language);
});

for (const [language, { noTour, noWindows }] of Object.entries(LANGUAGES)) {
  test(`the help page "${language}" says what no output and an error mean`, () => {
    assert.ok(pageOf(language).includes(noTour));
  });

  test(`the help page "${language}" says that nobody tested Tour viewer on Windows`, () => {
    assert.ok(pageOf(language).split("\n").some((line) => /Chromium/.test(line) && line.includes(noWindows)));
  });
}

test("the README says that nobody tested the page on Windows", () => {
  assert.match(readText("README.md"), /Nobody tested it on Windows, in Edge, in Safari, or on a real phone\./);
});

test("the README and the English help page say that Excel shows the note", () => {
  for (const text of [readText("README.md"), pageOf("")]) assert.match(text, /Excel shows: "This workbook has 3D Maps tours available\./);
});

test("the guide limits each date of the retirement to Microsoft 365", () => {
  const lines = readText("keep-your-tours.html").split(/<\/(?:li|td|p)>/).filter((line) => /March 2027/.test(line));
  assert.ok(lines.length > 1);
  for (const line of lines) assert.match(line, /Microsoft 365/);
});
