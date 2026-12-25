# Save the places and their coordinates

3D Maps can put a name of a place on the map, for example a county or a city. It asks Bing Maps for the coordinates, and Excel saves the answers in the workbook. The worksheet does not show them. Tour viewer can save them as a CSV file, so that a different map tool does not have to find each place again.

## How to save the file

1. Open your workbook in Tour viewer.
2. Look at the line "Coordinates". If the workbook holds saved places, the line has a button and the count of the places. If the line has no button, the page found no saved places.
3. Click "Save the places and their coordinates (CSV)".

The name of the file is the name of the workbook with `.places.csv` at its end. The page makes the file in your browser, and it sends nothing to a server.

## The map of the places

If the workbook holds saved places, and a layer uses names of places, the page also draws the places on one map, "Places that Excel saved", above the tours. The HTML file that the page saves has the same map.

- **The map shows the places of the workbook, and not the places of one layer.** The workbook does not say which place belongs to which layer.
- **A point can be wrong.** For some names, Excel saved more than one place, or a wrong place. So the map can show places that your tour does not use.
- **The map can leave out other countries.** If one country has 90 % or more of the places, the map shows only the places of this country. The page says how many places it leaves out. The CSV file has all places.
- **The map has no names and no exact coordinates.** Save the CSV file to keep them.

## What the file holds

Each row is one place that Bing Maps gave. The rows are in the order of country, state, county, and name. Rows that are fully equal are there one time.

| Column | Meaning |
|---|---|
| `Name` | The name that Bing Maps gave, for example `De Soto` or `Addison, ME` |
| `City` | The city. It is empty for a county or a state. |
| `County` | The county, for example `De Soto Co.` |
| `State` | The state or the region, often in its short form, for example `MS` |
| `Postal code` | The postal code. Of the 29 public workbooks with a tour that we tried, 13 have saved places. Only 2 of these 13 have postal codes. |
| `Country` | The country |
| `Kind` | The kind of the place, in the words of the workbook. In our workbooks, `CountryRegion` is a country, `AdminDivision1` is a state or a region, `AdminDivision2` is a county, `AdminDivision3` is a smaller area, and `PopulatedPlace` is a city. Three workbooks also have the kinds `Neighborhood`, `PointOfInterest`, or `RoadBlock`. |
| `Latitude`, `Longitude` | The coordinates in degrees |

The file is in UTF-8. If a text starts with `=`, `+`, `-`, or `@`, the file has a `'` before it, so that Excel does not run the text as a formula. This holds also for the full-width signs `＝`, `＋`, `－`, and `＠`, and for a sign after white space or a quotation mark at the start of a text. The file also has this `'` when one of these signs follows a semicolon, a tab, or a line break in a text, because Excel can start a new cell there.

## How to join the file to your table

First make a copy of the workbook, and do these steps in the copy. We did not test these steps in Excel, and we do not know if Excel then keeps the tour. `XLOOKUP` is [not available in Excel 2016 and Excel 2019](https://support.microsoft.com/en-us/office/xlookup-function-b7fd680e-6d10-43e6-84f9-88eae8bf5929).

1. In your workbook, select "Data", and then "From Text/CSV". Select the file, and load it as a table.
   - In some regions, the comma is the decimal sign, and the program can then read wrong coordinates. Select "Transform Data", and set the type of `Latitude` and `Longitude` with the locale "English (United States)". A formula can also need `;` in place of `,` there.
   - Set the type of `Postal code` to "Text". A code such as `04606` then keeps the zero at its start.
2. Give the new table the name `places`.
3. Add a column `Latitude` to your table. If your table has a column `County` and a column `State`, use this formula:

   ```text
   =XLOOKUP(1, (places[Name]=[@County])*(places[State]=[@State]), places[Latitude], "not found")
   ```

4. Add a column `Longitude` with the same formula and `places[Longitude]`.

For cities, use `places[City]=[@City]` in place of `places[Name]=[@County]`. The names must be the same in the two tables: `MS` is not equal to `Mississippi`, and `De Soto` is not equal to `De Soto Co.`

## Check the result

- **One name can have more than one place.** `XLOOKUP` gives only the first one. For example, the file of one workbook has "De Soto" in Louisiana and in Mississippi. So use the state also. This formula counts the places of one row:

  ```text
  =COUNTIFS(places[Name], [@County], places[State], [@State])
  ```

- **The file can hold places that your map does not show.** Excel saved each answer of Bing Maps, also the ones for a different country. One workbook that we tested uses counties of the United States, and its file also has places in France and in the United Kingdom. Look at the column `Country`.
- **The file does not say which place belongs to which row of your table.** The workbook keeps the question to Bing Maps, but the question can lose its last letter. So the file has only the names of the answers.
- **A place can be absent,** if Bing Maps did not find it.

## Before you publish the coordinates

The coordinates came from Bing Maps, and not from your table. Read the terms of Bing Maps before you publish them or give them to other people. This is also for a saved HTML file that has the map of the places.

This project is not affiliated with Microsoft. Excel is a trademark of Microsoft.
