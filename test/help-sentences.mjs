import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const readText = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const LANGUAGES = {
  "": {
    menu: 'select "View", "Show", and "File name extensions"',
    notTested: "Nobody tested them on Windows.",
    nothingPrinted: "So keep the file also when it prints nothing.",
  },
  ".de": {
    menu: "wählen Sie im Datei-Explorer „Ansicht“, „Anzeigen“ und „Dateinamenerweiterungen“",
    notTested: "Unter Windows hat sie niemand getestet.",
    nothingPrinted: "Behalten Sie die Datei deshalb auch, wenn es nichts ausgibt.",
  },
  ".fr": {
    menu: "sélectionnez « Afficher », encore « Afficher », puis « Extensions de noms de fichiers »",
    notTested: "Personne ne les a testés sous Windows.",
    nothingPrinted: "Gardez donc aussi le fichier quand il n'affiche rien.",
  },
  ".ja": {
    menu: "「表示」、「表示」、「ファイル名拡張子」の順に選択",
    notTested: "Windows では誰もテストしていません",
    nothingPrinted: "何も表示されない場合も、ファイルを残しておいてください。",
  },
};

for (const [language, { menu, notTested, nothingPrinted }] of Object.entries(LANGUAGES)) {
  const lines = readText(`docs/open-a-3d-maps-tour-without-excel${language}.md`).split("\n");

  test(`the help page "${language}" shows the ends of the names before the step of the name, and repairs a name with two ends`, () => {
    const step = lines.find((line) => line.startsWith("1. ") && line.includes("my-workbook.xlsx"));
    assert.ok(step.includes(menu) && step.includes(notTested));
    assert.ok(step.indexOf(menu) < step.indexOf("`my-workbook.xlsx`"));
    assert.ok(step.indexOf("`my-workbook.xlsx`") < step.indexOf("`my-workbook.xlsx.xlsm`"));
  });

  test(`the help page "${language}" says to keep the file also when the script prints nothing`, () => {
    assert.ok(lines.some((line) => line.includes("Picture") && line.includes(nothingPrinted)));
  });
}

test("the documents of the two scripts name a question of PowerShell after the two lines", () => {
  for (const name of ["docs/find-tours.md", "docs/save-tours.md"]) {
    const after = readText(name).split("Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned\n   ```\n")[1];
    assert.match(after, /^\n   If PowerShell asks a question, type the letter for "Yes" \(`Y` in English\), and press Enter\. Nobody tested these lines on Windows/, name);
  }
});

test("the README names the limit of the policy line and the limit of the count of rows", () => {
  const readme = readText("README.md");
  assert.doesNotMatch(readme, /can connect to no server/);
  assert.match(readme, /This line does not stop each kind of connection/);
  assert.match(readme, /can be too high for a workbook with more than 50 MB of shared texts/);
});
