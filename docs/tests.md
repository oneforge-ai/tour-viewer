# The tests

Run each command in the main folder of the repository.

## The tests with Node

These tests need Node 24, and they need no package:

    node test/test.mjs
    node test/tour-order.mjs
    node test/scene-names.mjs
    node test/custom-map.mjs
    node test/texts.mjs
    node test/map.mjs
    node test/copy.mjs
    node test/places.mjs
    node test/places-map.mjs
    node test/example.mjs
    node test/guide.mjs
    node test/docs.mjs
    node test/sources.mjs
    node test/hostile.mjs
    node test/small.mjs
    node test/pictures.mjs
    node test/forms.mjs
    node test/first-steps.mjs
    node test/unusual-workbooks.mjs
    node test/rows-and-ranges.mjs
    node test/page-sentences.mjs
    node test/heavy-parts.mjs
    node test/model-tables.mjs
    node test/model-sources.mjs
    node test/empty-rows.mjs
    node test/long-texts.mjs
    node test/help-pages.mjs
    node test/help-sentences.mjs
    node test/limits.mjs
    node test/changed-workbooks.mjs

| Test | What it checks |
|---|---|
| `test.mjs` | the reader, the sentences for files that do not open, and the policy line |
| `tour-order.mjs`, `scene-names.mjs`, `custom-map.mjs` | the order of the tours, the names of the scenes, and the scenes on a custom map |
| `texts.mjs` | the text boxes and the descriptions |
| `map.mjs` | the maps of the points |
| `copy.mjs` | the button that saves the tours as one HTML file |
| `places.mjs` | the button that saves the places and their coordinates as a CSV file |
| `places-map.mjs` | the map of all places that Excel saved in the workbook |
| `example.mjs` | the example workbook. It needs Node 24.21.0, as [example/README.md](../example/README.md) says. |
| `guide.mjs` | the guide `keep-your-tours.html` |
| `docs.mjs` | the links, the drawing, the policy line, and the sha256 in the documents |
| `sources.mjs` | the licence line and the sentence about AI agents in `index.html`, the guide, and `Find-Tours.ps1`, and the link beside each quote of Microsoft in the guide |
| `hostile.mjs` | workbooks that a person made to harm: no text becomes markup, and the time and the size have a limit |
| `forms.mjs` | the type and the filter of each layer, and the parts of a scene that the page does not show |
| `first-steps.mjs` | the first steps of the README and of the guide, and the sentence about the saved places in both |
| `pictures.mjs` | the button near each picture that saves it as a file |
| `small.mjs` | the .xlsm files, and the sentences for an .xlsb file and for an old browser |
| `unusual-workbooks.mjs` | workbooks with an unusual form: ranges of whole columns, a query with the name of a table, a main part with a different name, and a very long list of tours |
| `rows-and-ranges.mjs` | the worksheet rows of a layer: the links between the parts, ranges with an open end, queries, and custom maps |
| `page-sentences.mjs` | the sentence for a file with a password, and the names of parts in a notice |
| `heavy-parts.mjs` | small files with very much data: each one is ready in 20 seconds with 4 GB of memory. The test needs approximately 8 GB of free memory. |
| `model-tables.mjs` | the worksheet rows of a table of the data model: its source, a query of a different database, and damaged connections |
| `model-sources.mjs` | the second table of a model table: when its rows give the map, a range on a deleted worksheet, and the sentence about damaged connections |
| `empty-rows.mjs` | cells with an empty text, and the count of rows of a table to the last row of the worksheet |
| `long-texts.mjs` | very long texts, a long question in the saved places, and a large tour with many columns. It needs approximately 8 GB of free memory. |
| `help-pages.mjs` | the four help pages about a tour without Excel, and the sentences about Windows |
| `limits.mjs` | the memory for large workbooks, and the pauses that keep the page alive. It needs approximately 8 GB of free memory. |
| `changed-workbooks.mjs` | changed workbooks from a seed: each one gives a clear message or a correct tour, in 10 seconds, with at most 1 GB of memory more than before |

Four files in `test/` are helpers, and they are not tests: `workbooks.mjs` and `hostile-workbooks.mjs` make the workbooks of the tests, `changes.mjs` changes a workbook from a seed, and `page.mjs` opens the page with no browser.

`changed-workbooks.mjs` opens 1,000 changed workbooks with the seed 1. Give other numbers with `RUNS`, `SEED`, and `PROCESSES`:

    RUNS=20000 SEED=2 PROCESSES=4 node test/changed-workbooks.mjs

It prints each fault with its number and with its changes. It also prints how many workbooks reach the code for the saved places.

The tests make their own small workbooks. Five of them can also read three sample workbooks (`a.xlsx`, `b.xlsx`, and `c.xlsx`), which are not in this repository. Give their folder:

    SAMPLES=<folder> node test/test.mjs
    SAMPLES=<folder> node test/texts.mjs
    SAMPLES=<folder> node test/map.mjs
    SAMPLES=<folder> node test/places.mjs
    SAMPLES=<folder> node test/places-map.mjs

With `SAMPLES`, `places.mjs` also needs Python 3: it reads each CSV file with the module `csv`.

## After a change of the page

The Content-Security-Policy of `index.html` holds the SHA-256 hash of the script and of the style. After a change of one of them, the browser does not run the page until the hash is also changed. The test "the page loads nothing from a server and sends nothing" then fails, and it prints the correct hash.

Then change the sha256 in [check-it-yourself.md](check-it-yourself.md), and also the policy line there if a different part of it changed. `node test/docs.mjs` prints the correct values.

The drawing of the README, `tour-viewer.svg`, comes from the example and the map of the page. This command makes it again:

    node tools/readme-picture.mjs docs

## The check in real browsers

`test/browsers.mjs` opens the page in Chromium, Firefox, and WebKit, selects a workbook, drops it, and saves a picture each time. It needs Docker, a workbook with a tour, and the unpacked npm package `playwright-core` 1.66.1 in `<library>`:

    docker run --rm --init --network none --shm-size 1g --user $(id -u):$(id -g) -e HOME=/tmp -v "$PWD":/page:ro -v <library>:/node_modules/playwright-core:ro -v <workbook>:/workbook.xlsx:ro -v <pictures>:/pictures mcr.microsoft.com/playwright:v1.66.1-noble@sha256:6e51ecafc37cbc4a35e851b5610767561f89e7f0de7d2e91032b74a24f854199 node /page/test/browsers.mjs /workbook.xlsx /pictures

`<library>`, `<workbook>`, and `<pictures>` are full paths. `<pictures>` is a folder that exists. WebKit is near to Safari, but it is not Safari.

For the other checks, change only the end of the command, after `node`:

| End of the command | What it checks |
|---|---|
| `/page/test/copy-browsers.mjs /workbook.xlsx /pictures` | the saved HTML file |
| `/page/test/places-browsers.mjs /workbook.xlsx /pictures` | the saved CSV file. The workbook must hold saved places. |
| `/page/test/example-browsers.mjs /workbook.xlsx /pictures` | the button "Show an example". The workbook must be a different one than the example. |
| `/page/test/guide-browsers.mjs /pictures` | the guide, in a narrow and in a wide window |
| `/page/test/hostile-browsers.mjs /pictures` | workbooks that a person made to harm: no script runs, and the page makes no request to the network |
| `/page/test/small-browsers.mjs /workbook.xlsx /pictures` | the page in a window of 360, 400, and 1280 pixels: no sideways scroll, and no small button |
| `/page/test/unusual-browsers.mjs` | the colors in a dark and in an old browser, the selection of the same file again, the width of the maps, and the button "Stop" |
| `/page/test/page-events-browsers.mjs` | a drag of a picture inside the page, the name of the file, and a drop of two files |
| `/page/test/changed-workbooks.mjs` | changed workbooks in one browser. Add `-e BROWSER=chromium -e RUNS=500` before the name of the image. The other names are `firefox` and `webkit`. The page must be the same as in Node. |
| `/page/test/keyboard.mjs` | the page, the saved HTML file, and the guide with the keyboard only: each control, its name, the focus, the contrast of each text, and the size with the zoom |

## The other commands

- [save-tours.md](save-tours.md) has the four tests of `Save-Tours.ps1`: `test/save-tours.ps1`, `test/save-tours-limits.ps1`, `test/save-tours-again.ps1`, and `test/save-tours-browsers.mjs`.
- `test/way-2.ps1` tests the script of the four help pages with a good and with a damaged workbook. `test/way-2-again.ps1` runs it two times in one window. Use the command of `test/save-tours-limits.ps1`, and change only the name of the file.
- [find-tours.md](find-tours.md) has the three tests of `Find-Tours.ps1`: `test/find-tours.ps1`, `test/find-tours-changed.ps1`, and `test/find-tours-read-error.ps1`. It also names `test/refused-read.ps1`, which tests the two scripts.
- [map-data.md](map-data.md) has the check of the land and the borders.
- [example/README.md](../example/README.md) has the command that makes the example workbook.
