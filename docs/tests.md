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
    node test/example.mjs
    node test/guide.mjs
    node test/docs.mjs
    node test/sources.mjs

| Test | What it checks |
|---|---|
| `test.mjs` | the reader, the sentences for files that do not open, and the policy line |
| `tour-order.mjs`, `scene-names.mjs`, `custom-map.mjs` | the order of the tours, the names of the scenes, and the scenes on a custom map |
| `texts.mjs` | the text boxes and the descriptions |
| `map.mjs` | the maps of the points |
| `copy.mjs` | the button that saves the tours as one HTML file |
| `example.mjs` | the example workbook. It needs Node 24.21.0, as [example/README.md](../example/README.md) says. |
| `guide.mjs` | the guide `keep-your-tours.html` |
| `docs.mjs` | the links, the drawing, the policy line, and the sha256 in the documents |
| `sources.mjs` | the licence line and the sentence about AI agents in `index.html`, the guide, and `Find-Tours.ps1`, and the link beside each quote of Microsoft in the guide |

The tests make their own small workbooks. Three of them can also read three sample workbooks (`a.xlsx`, `b.xlsx`, and `c.xlsx`), which are not in this repository. Give their folder:

    SAMPLES=<folder> node test/test.mjs
    SAMPLES=<folder> node test/texts.mjs
    SAMPLES=<folder> node test/map.mjs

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
| `/page/test/example-browsers.mjs /workbook.xlsx /pictures` | the button "Show an example". The workbook must be a different one than the example. |
| `/page/test/guide-browsers.mjs /pictures` | the guide, in a narrow and in a wide window |

## The other commands

- [find-tours.md](find-tours.md) has the test of `Find-Tours.ps1`.
- [map-data.md](map-data.md) has the check of the land and the borders.
- [example/README.md](../example/README.md) has the command that makes the example workbook.
