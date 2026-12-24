# Tour viewer

Tour viewer is one HTML page that opens the tours of Excel 3D Maps (before: Power Map) from a workbook, and it does not need Excel. It shows the scenes of each tour with their saved pictures, and your file stays on your computer.

![A drawing of the tour "Ten large cities of the world": scene 1 with its text box, its duration, its camera, and its layer, and a map with ten points](docs/tour-viewer.svg)

This is a drawing of scene 1 of the example that is part of the page. The texts and the map are the ones that the page shows. The drawing leaves out the saved picture of the scene, which the page shows above the texts.

This project is not affiliated with Microsoft. Excel is a trademark of Microsoft.

## How to use it

1. Save `index.html` on your computer.
2. Open it in a current version of Chrome, Edge, Firefox, or Safari.
3. Select an .xlsx file, or drop it on the page. If you have an .xlsm file, drop it: the file dialog shows only .xlsx files.

To see a tour with no file of your own, click "Show an example".

If Excel says "This command is currently disabled" for 3D Maps, read `keep-your-tours.html`. This guide gives the dates of Microsoft and ways to keep a tour. Save it in the folder of `index.html`, and open it in a browser.

## Does my file stay on my computer?

Yes. The page reads the file in your browser, and it sends nothing to a server. One line of the page tells the browser that the page can load nothing from a server and can connect to no server. You do not have to believe this: [Check it yourself](docs/check-it-yourself.md) gives three ways.

## What the page shows

For each tour, the page shows its name, its description if the author wrote one, and its scenes in order. For each scene, it shows:

- its number, and its name if it has one
- the picture that Excel saved
- the text of the visible text boxes
- the duration and the duration of the transition
- the position of the camera (latitude and longitude), or the words "on a custom map" for a scene on a custom map, for example a floor plan
- the names of the layers, with the table and the columns that each layer uses
- a simple map with the points of each visible layer, if the page can read its latitude and longitude columns in a worksheet

The tours have the order of the tour list in the workbook. A tour that is not in the list comes last.

The button "Save these tours as one HTML file" keeps all this in one file. That file opens in a browser with no network, and it does not need Tour viewer.

The page also shows where the data of the tours is:

| Line | Value | Meaning |
|---|---|---|
| Rows | in the worksheet | The rows are in a table or a range of a worksheet. |
| Rows | only in the data model | The page found no such table or range, but the file has a data model. |
| Rows | not found | The page found no rows for the tours. |
| Coordinates | columns | The layers use a column for the latitude and a column for the longitude. |
| Coordinates | X and Y columns | The layers use a column for X and a column for Y, for a custom map. |
| Coordinates | saved by Excel | The layers use names of places, and Excel saved coordinates in the file. |
| Coordinates | not found | The page found no coordinates. |

If the layers or the tables of one file differ, the line shows each value.

## What the page cannot do

- It does not play a tour. It shows the one picture that Excel saved for each scene, and this picture is small: 212 × 117 pixels in the workbooks that we opened.
- Its map shows each row of the table that has valid coordinates as a point. It does not show the colors, the heights, and the time of a layer.
- It draws no map for a layer that has only names of places, for a hidden layer, and for rows that are only in the data model.
- It does not draw a custom map or the points on it.
- It does not show the legends and the charts of a tour.
- It does not list the rows. It says where they are.
- "saved by Excel" means that the file holds saved coordinates. It does not mean that each place has them.
- It does not read a part of the file that is larger than 300 MB after unpacking.
- It does not read .xls files, .xlsb files, or files with a password.
- It cannot show a tour that was exported as a video, or a tour that was not saved in the workbook.

## What we tested

- AI agents wrote the code and the tests, and no person read each line.
- We opened 14 public workbooks of other people, from 8 sites. The page showed the tours of each one. Most of them are teaching files, and 6 come from one book. So your file can have a case that we did not see.
- The page works in Chromium, Firefox, and WebKit, in a container with no network. We did not test it in Edge or in Safari.
- We did not compare the page with the same tours in Excel.

[The tests](docs/tests.md) gives each command.

## If a file does not open

Open an issue in this repository, and copy the sentence that the page shows for the file. Do not attach the workbook, and do not copy data from it: other people can read an issue.

## The other files

| File | What it is |
|---|---|
| `keep-your-tours.html` | The guide: why 3D Maps is off, the dates, and ways to keep a tour |
| `Find-Tours.ps1` | A PowerShell script that lists the workbooks with a tour in a folder. Read [how to use it](docs/find-tours.md). |
| `example/` | The script that makes the example workbook, and [the sources of the example](example/README.md) |
| `docs/map-data.md` | [The source of the land and the borders](docs/map-data.md) in the maps |

## Licence

MIT. See [LICENSE](LICENSE). The land and the borders of the maps are made with Natural Earth, which is in the public domain.
