# Tour viewer: open an Excel 3D Maps tour without Excel

Excel shows: "This workbook has 3D Maps tours available." But 3D Maps does not open the tour? The tour is still in the file.

1. Get the files: click "Code", and then click "Download ZIP". Unpack the ZIP file into one folder.
2. Open `index.html` from this folder in a current version of Chrome, Edge, Firefox, or Safari. Select an .xlsx or .xlsm file, or drop it on the page.
3. The page shows the scenes of each tour, with their saved pictures and texts. Your file stays on your computer.

Tour viewer is free. It does not play a tour. If you want a video, read `keep-your-tours.html`: Excel can still make one until Microsoft retires 3D Maps.

[How to open an Excel 3D Maps tour without Excel](docs/open-a-3d-maps-tour-without-excel.md) compares three ways. One of them needs only PowerShell. This help page is also in French, German, and Japanese: [Français](docs/open-a-3d-maps-tour-without-excel.fr.md), [Deutsch](docs/open-a-3d-maps-tour-without-excel.de.md), [日本語](docs/open-a-3d-maps-tour-without-excel.ja.md).

Tour viewer is one HTML page. The name of 3D Maps was Power Map before.

![A drawing of the tour "Ten large cities of the world": scene 1 with its text box, its duration, its camera, and its layer, and a map with ten points](docs/tour-viewer.svg)

This is a drawing of scene 1 of the example that is part of the page. The texts and the map are the ones that the page shows. The drawing leaves out the saved picture of the scene, which the page shows above the texts.

This project is not affiliated with Microsoft. Excel is a trademark of Microsoft.

## How to use it

1. Get all files as one ZIP file: on GitHub, go to the main page of this repository, click "Code", and then click "Download ZIP". Unpack the ZIP file into one folder.
2. If you do not know which of your workbooks hold a tour, run `Find-Tours.ps1` from that folder. It is a PowerShell script, and [how to use it](docs/find-tours.md) gives the steps.
3. Open `index.html` from that folder in a current version of Chrome, Edge, Firefox, or Safari.
4. Select an .xlsx or .xlsm file, or drop it on the page.

To see a tour with no file of your own, click "Show an example". The pictures of the example are larger than the ones that Excel saves.

To save the tours of all workbooks in a folder with one command, use `Save-Tours.ps1`. Nobody tested it on Windows. [How to use it](docs/save-tours.md) gives the three steps.

The page needs Chrome 123, Edge 123, Firefox 120, or Safari 17.5, or a newer version. These numbers come from [MDN browser-compat-data](https://github.com/mdn/browser-compat-data) 8.1.14, read on December 25, 2026. Nobody tested the page in these lowest versions.

If Excel says "This command is currently disabled" for 3D Maps, read `keep-your-tours.html`. This guide gives the dates of Microsoft and ways to keep a tour. It is in the same folder. Open it in a browser.

## Does my file stay on my computer?

Yes. The page reads the file in your browser, and it sends nothing to a server. You do not have to believe this: [Check it yourself](docs/check-it-yourself.md) gives three ways. One line of the page tells the browser to load nothing from a server. This line does not stop each kind of connection, and the same document names its limits.

## What the page shows

For each tour, the page shows its name, its description if the author wrote one, and its scenes in order. For each scene, it shows:

- its number, and its name if it has one
- the picture that Excel saved, and a button that saves it as a PNG file
- the text of the visible text boxes
- the duration and the duration of the transition
- the position of the camera (latitude and longitude), or the words "on a custom map" for a scene on a custom map, for example a floor plan
- the names of the layers, with the type of each layer in Excel, and the table and the columns that it uses
- the parts of the scene that the page does not show: a legend, a 2D chart, a time label, the flat map of Excel, or a camera effect
- a simple map with the points of each visible layer, if the page can read its latitude and longitude columns in a worksheet

If a layer uses names of places, Excel can save the coordinates of the places in the workbook. Then the page draws the saved places on one map, "Places that Excel saved", above the tours. This map does not say which place belongs to which layer. For some names, Excel saved more than one place, or a wrong place. So the map can show places that your tour does not use. If one country has 90 % or more of the places, the map shows only this country, and the page gives the count of the other places.

We tried 29 public workbooks with a tour. 14 of them get a map: 11 get the map of the saved places, and 4 get a map of the points of a layer. One of them gets both. The other 15 get no map, because the page found no coordinates in them.

The tours have the order of the tour list in the workbook. A tour that is not in the list comes last.

The button "Save these tours as one HTML file" keeps all this in one file. That file opens in a browser with no network, and it does not need Tour viewer. The HTML file does not hold the saved places: if the page shows the button "Save the places and their coordinates (CSV)", click it too. The HTML file can have a map of them, with no names and no exact coordinates.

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

If the workbook holds saved places, the button "Save the places and their coordinates (CSV)" beside the line "Coordinates" saves them with their latitude and longitude as a CSV file.

## What the page cannot do

- It does not play a tour. It shows the one picture that Excel saved for each scene, and this picture is small: 212 × 117 pixels in the workbooks that we opened.
- Its map shows each row of the table that has valid coordinates as a point. It does not show the colors, the heights, and the time of a layer. If the tour has a filter on a layer, the map also shows the rows that the filter removes, and the page says so.
- It draws a heat map, regions, columns, and pie charts only as points.
- It draws no map of one layer that has only names of places. The map "Places that Excel saved" shows the places of the workbook together. If Excel saved no places, there is no such map.
- It draws no map for a hidden layer, and for rows that are only in the data model.
- It does not draw a custom map or the points on it.
- It does not show the legends, the 2D charts, the time labels, the flat map, and the camera effects of a tour. It only names them.
- It does not list the rows. It says where they are.
- The count of the rows with no valid coordinates can be too high for a workbook with more than 50 MB of shared texts, if the table has cells with an empty text. The map is correct.
- "saved by Excel" means that the file holds saved coordinates. It does not mean that each place has them.
- It does not read a part of the file that is larger than 300 MB after unpacking.
- It draws at most 10,000,000 points of one file, and it shows at most approximately 75 MB of saved pictures.
- It shows no tour of a file that has more than 1,000,000 letters in the names and the texts of its tours, or more than 50,000 scenes, layers, columns, and text boxes. Then the page says that the file holds too much data.
- A very large file can need more than 10 seconds. Then the page shows that it still works, and the button "Stop" ends the read.
- It does not read .xls files, .xlsb files, or files with a password.
- It cannot show a tour that was exported as a video, or a tour that was not saved in the workbook.

## What we tested

- AI agents wrote the code and the tests, and no person read each line.
- We opened 29 public workbooks with a tour. The page showed the tours of each one. Nine of them are versions of one workbook, and at least seven come from two books about Excel. So your file can have a case that we did not see.
- The page works in Chromium, Firefox, and WebKit, in a container with no network, also in a window of 360 pixels. Nobody tested it on Windows, in Edge, in Safari, or on a real phone.
- We did not compare the page with the same tours in Excel.

[The tests](docs/tests.md) gives each command.

## If a file does not open

Open an issue in this repository, and copy the sentence that the page shows for the file. Do not attach the workbook, and do not copy data from it: other people can read an issue.

## The other files

| File | What it is |
|---|---|
| `keep-your-tours.html` | The guide: why 3D Maps is off, the dates, and ways to keep a tour |
| `Find-Tours.ps1` | A PowerShell script that lists the workbooks with a tour in a folder. Read [how to use it](docs/find-tours.md). |
| `Save-Tours.ps1` | A PowerShell script that saves the tours of all workbooks in a folder. Nobody tested it on Windows. Read [how to use it](docs/save-tours.md). |
| `example/` | The script that makes the example workbook, and [the sources of the example](example/README.md) |
| `docs/map-data.md` | [The source of the land and the borders](docs/map-data.md) in the maps |
| `docs/places.md` | [How to save the places and their coordinates](docs/places.md) as a CSV file |

## Licence

MIT. See [LICENSE](LICENSE). The land and the borders of the maps are made with Natural Earth, which is in the public domain.
