import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";

const pageText = readFileSync(fileURLToPath(new URL("../index.html", import.meta.url)), "utf8");
const insideOf = (tag) => pageText.split(`<${tag}>`)[1].split(`</${tag}>`)[0];
const { readWorkbook, renderWorkbook, renderFile, renderCopy } = new Function("document", `${insideOf("script")}
return { readWorkbook, renderWorkbook, renderFile, renderCopy };`)(undefined);

const utf8 = (text) => Buffer.from(text, "utf8");

export const escapeXml = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function zipOf(parts) {
  const bodies = [];
  const directory = [];
  let position = 0;
  for (const [name, content, options = {}] of parts) {
    const data = Buffer.isBuffer(content) ? content : utf8(content);
    const packed = options.stored ? data : deflateRawSync(data, { level: 1 });
    const fields = Buffer.alloc(26);
    fields.writeUInt16LE(20, 0);
    fields.writeUInt16LE(options.stored ? 0 : 8, 4);
    fields.writeUInt32LE(options.crc ?? crc32(data), 10);
    fields.writeUInt32LE(packed.length, 14);
    fields.writeUInt32LE(options.declaredSize ?? data.length, 18);
    fields.writeUInt16LE(Buffer.byteLength(name), 22);
    const body = Buffer.concat([utf8("PK\x03\x04"), fields, utf8(name), packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(position, 10);
    directory.push(Buffer.concat([utf8("PK\x01\x02"), Buffer.from([20, 0]), fields, tail, utf8(name)]));
    bodies.push(body);
    position += body.length;
  }
  const list = Buffer.concat(directory);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(parts.length, 4);
  end.writeUInt16LE(parts.length, 6);
  end.writeUInt32LE(list.length, 8);
  end.writeUInt32LE(position, 12);
  return Buffer.concat([...bodies, list, utf8("PK\x05\x06"), end]);
}

const WORKBOOK = ["xl/workbook.xml", "<workbook/>"];
const FIRST_ID = "{11111111-1111-1111-1111-111111111111}";
const SECOND_ID = "{22222222-2222-2222-2222-222222222222}";

export const tourXml = (name, ...scenes) => `<Tour Name="${escapeXml(name)}" xmlns="http://microsoft.data.visualization.engine.tours/1.0"><Scenes>${scenes.join("")}</Scenes></Tour>`;

export const itemWithId = (number, xml, id) => [
  [`customXml/item${number}.xml`, xml],
  [`customXml/_rels/item${number}.xml.rels`, `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXmlProps" Target="itemProps${number}.xml"/></Relationships>`],
  [`customXml/itemProps${number}.xml`, `<ds:datastoreItem ds:itemID="${id}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"/>`],
];

export const listPart = (number, ...tours) => [`customXml/item${number}.xml`, `<Visualization xmlns="http://microsoft.data.visualization.Client.Excel/1.0"><Tours>${tours.map(([name, id]) => `<Tour Name="${name}" Id="${id}"/>`).join("")}</Tours></Visualization>`];

export const blobOf = (...parts) => new Blob([zipOf([WORKBOOK, ...parts])]);

export const TWO_TOURS = [["Tour 1", FIRST_ID], ["Tour 2", SECOND_ID]];

export const swappedTours = (firstScene = "<Scene/>", secondScene = "<Scene/>") => [
  ...itemWithId(1, tourXml("Tour 2", secondScene), SECOND_ID),
  ...itemWithId(2, tourXml("Tour 1", firstScene), FIRST_ID),
];

export const CUSTOM_MAP_ID = "88074906-f7f4-4142-a8f3-dac2ae99185c";
export const LOCATIONS = ["xl/tables/table1.xml", '<table displayName="Locations" ref="A1:C41"><tableColumns/></table>'];

const sourceXml = ([element, column]) => `<${element} Name="${column}" ModelQueryName="'Locations'[${column}]"/>`;

export const layerXml = (name, wrapper, ...sources) => `<LayerDefinition Name="${name}"><GeoVis><GeoFieldWellDefinition><${wrapper}>${sources.map(sourceXml).join("")}</${wrapper}></GeoFieldWellDefinition></GeoVis></LayerDefinition>`;

export const SHELF = layerXml("Shelf", "XY", ["XCoord", "X"], ["YCoord", "Y"]);

export const placedScene = (attributes, ...layers) => `<Scene ${attributes}><Frame><Camera><Latitude>0.9608</Latitude><Longitude>-0.6321</Longitude></Camera></Frame><LayersContent>${escapeXml(`<SerializedLayerManager><LayerDefinitions>${layers.join("")}</LayerDefinitions></SerializedLayerManager>`)}</LayersContent></Scene>`;

export const headingsOf = (markup, level) => [...markup.matchAll(new RegExp(`<h${level}>([^<]*)</h${level}>`, "g"))].map((match) => match[1]);

export const valueOf = (markup, label) => markup.split(`<dt>${label}</dt><dd>`)[1].split("</dd>")[0];

export async function copyOf(blob) {
  const style = insideOf("style");
  return renderCopy({
    name: "Sales.xlsx",
    date: new Date(2026, 11, 24),
    tours: renderWorkbook(await readWorkbook(blob)),
    style,
    styleHash: `sha256-${createHash("sha256").update(style).digest("base64")}`,
  });
}

export { readWorkbook, renderFile };
