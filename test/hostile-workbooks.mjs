import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { blobOf, escapeXml, readWorkbook, tourXml } from "./workbooks.mjs";

const script = readFileSync(new URL("../index.html", import.meta.url), "utf8").split("<script>")[1].split("</script>")[0];
const { distinctPlaces, placesCsv } = new Function("document", `${script}
return { distinctPlaces, placesCsv };`)(undefined);

export const csvOf = async (blob) => placesCsv(distinctPlaces((await readWorkbook(blob)).places));
export const savedPlacesPart = (number, places) => [`customXml/item${number}.xml`, `<VisualizationLState><cg>${gzipSync(`<Cache>${places}</Cache>`).toString("base64")}</cg></VisualizationLState>`];

export const PAYLOADS = [
  "<script>globalThis.hostile = 1</script>",
  "<img src=x onerror='globalThis.hostile = 1'>",
  "\"><svg onload=globalThis.hostile=1>",
  "' onmouseover='globalThis.hostile=1' x='",
  "</title></style></h2></section><iframe src=http://hostile.example/>",
  "&lt;script&gt;globalThis.hostile = 1&lt;/script&gt;",
  "<!--<a href=\"javascript:globalThis.hostile=1\">-->",
];

export const source = (element, table, column) => `<${element} Name="${escapeXml(column)}" ModelQueryName="${escapeXml(`'${table.replaceAll("'", "''")}'[${column.replaceAll("]", "]]")}]`)}"/>`;
export const layer = (table, latitude = "Lat", longitude = "Long", name = "Layer") => `<LayerDefinition Name="${escapeXml(name)}"><LatLong>${source("Latitude", table, latitude)}${source("Longitude", table, longitude)}</LatLong></LayerDefinition>`;
export const sceneWith = (layers, more = "", attributes = "") => `<Scene ${attributes}>${more}<LayersContent>${escapeXml(`<Layers>${layers}</Layers>`)}</LayersContent></Scene>`;
export const tourPart = (...scenes) => ["customXml/item1.xml", tourXml("Tour", ...scenes)];
export const tablePart = (name, attributes, columns = ["Lat", "Long"], number = 1) => [`xl/tables/table${number}.xml`, `<table displayName="${escapeXml(name)}" ${attributes}><tableColumns>${columns.map((column) => `<tableColumn name="${escapeXml(column)}"/>`).join("")}</tableColumns></table>`];
export const sheetLinks = ["xl/worksheets/_rels/sheet1.xml.rels", '<Relationships><Relationship Id="rId1" Target="../tables/table1.xml"/></Relationships>'];
export const sheetPart = (cells) => ["xl/worksheets/sheet1.xml", `<worksheet><sheetData>${cells}</sheetData></worksheet>`];
export const TWO_ROWS = '<c r="A2"><v>10</v></c><c r="B2"><v>20</v></c><c r="A3"><v>11</v></c><c r="B3"><v>21</v></c>';
export const pointParts = (cells = TWO_ROWS, attributes = 'ref="A1:B3"', columns = undefined) => [tablePart("Places", attributes, columns), sheetLinks, sheetPart(cells)];
export const rangeParts = (sheet) => [["xl/workbook.xml", '<workbook><sheet name="S" r:id="rId1"/></workbook>'], ["xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="rId1" Target="s.xml"/></Relationships>'], ["xl/s.xml", sheet]];

export function workbookWithTextInEachPlace(text) {
  const box = `<Decorator><Label><Title><Text>${escapeXml(text)}</Text></Title><Description><Text>${escapeXml(text)}</Text></Description></Label></Decorator>`;
  const values = `<Duration>${escapeXml(text)}</Duration><TransitionDuration>${escapeXml(text)}</TransitionDuration><Frame><Camera><Latitude>${escapeXml(text)}</Latitude><Longitude>${escapeXml(text)}</Longitude></Camera><Image>${escapeXml(`iVBORw0KGgo${text}`)}</Image></Frame>`;
  const tour = tourXml(text, sceneWith(layer(text, text, "Long", text) + layer("Other", text, "Long", text) + box, values, `Name="${escapeXml(text)}"`)).replace("<Tour ", `<Tour Description="${escapeXml(text)}" `);
  return blobOf(
    ["customXml/item1.xml", tour],
    ["customXml/item2.xml", tourXml("Second")],
    ["customXml/item3.xml", '<Visualization><Tours><Tour Id="{1}"/></Tours></Visualization>'],
    ["customXml/_rels/item1.xml.rels", `<Relationships><Relationship Id="rId1" Target="/${escapeXml(text.replaceAll("/", ""))}"/></Relationships>`],
    [text.replaceAll("/", ""), "<open>"],
    tablePart(text, 'ref="A1:B3"', [text, "Long"]),
    sheetLinks,
    sheetPart(TWO_ROWS),
  );
}
