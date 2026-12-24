# tour-viewer

One HTML file that shows the tours of an .xlsx file. It opens tours made with Excel 3D Maps. The file stays on your computer: the page sends nothing to a server.

This project is not affiliated with Microsoft. Excel is a trademark of Microsoft.

## What the page does

For each tour in the file, the page shows its name and its scenes in order. For each scene, it shows:

- the saved picture
- the duration and the duration of the transition
- the position of the camera (latitude and longitude)
- the names of the layers, with the table and the columns that each layer uses

The page also shows where the data of the tours is:

| Line | Value | Meaning |
|---|---|---|
| Rows | in the worksheet | The rows are in a table or a range of a worksheet. |
| Rows | only in the data model | No worksheet table has the name, but the file has a data model. |
| Rows | not found | The page found no rows for the tours. |
| Coordinates | columns | The layers use a column for the latitude and a column for the longitude. |
| Coordinates | saved by Excel | The layers use names of places, and Excel saved coordinates in the file. |
| Coordinates | not found | The layers use names of places, and the file holds no saved coordinates. |

If the layers or the tables of one file differ, the line shows each value.

## How to use it

1. Download `index.html`.
2. Open it in a current version of Chrome, Edge, Firefox, or Safari.
3. Select an .xlsx file, or drop it on the page.

## What it cannot recover

- The page does not replay a tour, and it draws no map. It shows the one picture that Excel saved for each scene.
- It does not show the rows. It says only where they are. It cannot read rows that are only in the data model.
- "saved by Excel" means that the file holds saved coordinates. It does not mean that each place has them.
- It does not read a part of the file that is larger than 300 MB after unpacking. It shows the name of that part.
- It does not read .xls files, .xlsb files, or files with a password.
- It cannot show a tour that was exported as a video, or a tour that was not saved in the workbook.

## The check command

The test needs Node 24 and no package:

    node test/test.mjs

The test makes its own small workbooks. To read the three sample workbooks also (`a.xlsx`, `b.xlsx`, and `c.xlsx`, which are not in this repository), give their folder:

    SAMPLES=<folder> node test/test.mjs

The Content-Security-Policy of the page holds the SHA-256 hash of the script and of the style. After a change of one of them, the browser does not run the page until the hash is also changed. The test "the page loads nothing from a server and sends nothing" then fails, and it prints the correct hash.

## The check in real browsers

`test/browsers.mjs` opens the page in Chromium, Firefox, and WebKit, selects a workbook, drops it, and saves a picture each time. It needs Docker, a workbook with a tour, and the unpacked npm package `playwright-core` 1.66.1 in `<library>`:

    docker run --rm --init --network none --shm-size 1g --user $(id -u):$(id -g) -e HOME=/tmp -v "$PWD":/page:ro -v <library>:/node_modules/playwright-core:ro -v <workbook>:/workbook.xlsx:ro -v <pictures>:/pictures mcr.microsoft.com/playwright:v1.66.1-noble@sha256:6e51ecafc37cbc4a35e851b5610767561f89e7f0de7d2e91032b74a24f854199 node /page/test/browsers.mjs /workbook.xlsx /pictures

`<library>`, `<workbook>`, and `<pictures>` are full paths. `<pictures>` is a folder that exists. WebKit is near to Safari, but it is not Safari.

## Licence

MIT. See `LICENSE`.
