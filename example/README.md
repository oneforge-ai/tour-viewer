# The example tour

`make.mjs` writes `example-tour.xlsx`, a small workbook with one tour. The button "Show an example" of the page shows it. `index.html` holds the bytes of the workbook, and this repository has no separate .xlsx file. To get the file, click the button and then "Save the example workbook", or run the script.

## What is in the file

- One worksheet with the table `Cities`: ten large cities, with the columns `City`, `Country`, `Latitude`, and `Longitude`.
- One tour with four scenes. Each scene has a saved picture, a camera, a duration, one layer, and one text box.

The file has no data model and no saved coordinates.

## What nobody checked

Nobody opened this file in Excel. It has the parts that this page reads. We do not know if Excel or 3D Maps opens it.

## The sources

- The texts and the choice of the cities are our own.
- `make.mjs` draws the pictures. They hold no picture and no map of Microsoft or Bing. Each one is 424 × 234 pixels. The pictures that Excel saves are smaller: 212 × 117 pixels in the 29 public workbooks that we opened.
- The land in the pictures comes from the outlines in `index.html`. `docs/map-data.md` names their source.
- The names of the countries and the coordinates come from [Natural Earth](https://www.naturalearthdata.com/), which is in the public domain. The file is `geojson/ne_110m_populated_places.geojson` of the repository [nvkelso/natural-earth-vector](https://github.com/nvkelso/natural-earth-vector), at the commit `ca96624a56bd078437bca8184e78163e5039ad19`. Its sha256 is `a86028b083182b68c7620fc6e1a8a47ee547cb9cd2fb62ccbb78bea786440899`.

## How to make the file again

    node example/make.mjs <folder>

The script writes `<folder>/example-tour.xlsx`, and it needs no package. Two runs with the same version of Node give the same bytes. The bytes in `index.html` come from Node 24.21.0. A different version can pack the same content into different bytes, and `test/example.mjs` then fails at the comparison of the bytes.

After a change of the script:

1. Put the output of `base64 -w 0 <folder>/example-tour.xlsx` into the constant `EXAMPLE` of `index.html`.
2. Run `node test/test.mjs`. It prints the correct hash for the Content-Security-Policy line. Put that hash into the line.
3. Run `node test/example.mjs`.

## The check in real browsers

`test/example-browsers.mjs` clicks the button in Chromium, Firefox, and WebKit, saves the example, and then selects a different workbook. The section "The check in real browsers" of [docs/tests.md](../docs/tests.md) has the full command. Use `/page/test/example-browsers.mjs` in place of `/page/test/browsers.mjs`.
