import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync, deflateSync } from "node:zlib";

const pathOf = (name) => fileURLToPath(new URL(name, import.meta.url));

const [outputFolder] = process.argv.slice(2);
if (!outputFolder) {
  console.error("Usage: node example/make.mjs <folder>");
  process.exit(2);
}

const TABLE = "Cities";
const HEADER = ["City", "Country", "Latitude", "Longitude"];
const CITIES = [
  ["Tokyo", "Japan", 35.686963, 139.749462],
  ["Shanghai", "China", 31.218398, 121.434559],
  ["Mumbai", "India", 19.068408, 72.875839],
  ["Jakarta", "Indonesia", -6.172472, 106.827492],
  ["Cairo", "Egypt", 30.051906, 31.248022],
  ["Lagos", "Nigeria", 6.445208, 3.389585],
  ["London", "United Kingdom", 51.501941, -0.118668],
  ["New York", "United States of America", 40.721562, -73.995718],
  ["Mexico City", "Mexico", 19.444388, -99.132934],
  ["São Paulo", "Brazil", -23.556734, -46.626966],
];

const TOUR = {
  name: "Ten large cities of the world",
  description: "A small example tour, made for this page. It has four scenes and one table with ten cities.",
  scenes: [
    {
      camera: { latitude: 22, longitude: 45, distance: 1.9 },
      seconds: 8,
      transitionSeconds: 2,
      title: "Ten cities, one table",
      text: "Each orange point is a city. The picture shows only the side of the earth that the camera sees. The map of this page shows all ten rows of the table.",
    },
    {
      camera: { latitude: 15, longitude: 108, distance: 1.2 },
      seconds: 6,
      transitionSeconds: 3,
      title: "Asia",
      text: "The camera moves to Tokyo, Shanghai, Mumbai, and Jakarta. The page shows the duration of the scene and the position of the camera below this text.",
    },
    {
      camera: { latitude: 28, longitude: 12, distance: 1.2 },
      seconds: 6,
      transitionSeconds: 3,
      title: "Africa and Europe",
      text: "The camera moves to Cairo, Lagos, and London. A text box such as this one is a part of the tour, and the page shows its words.",
    },
    {
      camera: { latitude: 9, longitude: -74, distance: 1.4 },
      seconds: 6,
      transitionSeconds: 3,
      title: "The Americas",
      text: "The tour ends at New York, Mexico City, and São Paulo. Now open a workbook of your own. It stays on your computer.",
    },
  ],
};

const PICTURE_WIDTH = 424;
const PICTURE_HEIGHT = 234;
const FOCAL_LENGTH = 280;
const SAMPLES_PER_SIDE = 3;
const POINT_RADIUS = 5;
const RING_RADIUS = 7;
const COLORS = {
  space: [243, 239, 230],
  water: [47, 72, 88],
  land: [143, 179, 160],
  ring: [255, 255, 255],
  point: [232, 93, 4],
};

const CELLS_PER_DEGREE = 10;
const LAND_COLUMNS = 360 * CELLS_PER_DEGREE;
const LAND_ROWS = 180 * CELLS_PER_DEGREE;
const RADIANS = Math.PI / 180;

const TICKS_PER_SECOND = 10_000_000;
const DATE_OF_1980 = 0x0021;

function landRings() {
  const script = readFileSync(pathOf("../index.html"), "utf8").split("<script>")[1].split("</script>")[0];
  const { linesFrom, OUTLINES } = new Function("document", `${script}
return { linesFrom, OUTLINES };`)(undefined);
  return linesFrom(OUTLINES.land);
}

function crossingsAt(latitude, rings) {
  const crossings = rings.flatMap((ring) => ring.flatMap(([longitude, end], index) => {
    const [previousLongitude, start] = ring.at(index - 1);
    if (start > latitude === end > latitude) return [];
    return [previousLongitude + (longitude - previousLongitude) * (latitude - start) / (end - start)];
  }));
  return crossings.sort((a, b) => a - b);
}

function landCells(rings) {
  const cells = new Uint8Array(LAND_COLUMNS * LAND_ROWS);
  const columnOf = (longitude) => Math.round((longitude + 180) * CELLS_PER_DEGREE);
  for (let row = 0; row < LAND_ROWS; row += 1) {
    const crossings = crossingsAt((row + 0.5) / CELLS_PER_DEGREE - 90, rings);
    for (let index = 0; index + 1 < crossings.length; index += 2) {
      cells.fill(1, row * LAND_COLUMNS + columnOf(crossings[index]), row * LAND_COLUMNS + columnOf(crossings[index + 1]));
    }
  }
  return cells;
}

function isLand(cells, latitude, longitude) {
  const row = Math.min(LAND_ROWS - 1, Math.floor((latitude + 90) * CELLS_PER_DEGREE));
  const column = Math.floor(((longitude + 540) % 360) * CELLS_PER_DEGREE) % LAND_COLUMNS;
  return cells[row * LAND_COLUMNS + column] === 1;
}

function cameraView({ latitude, longitude, distance }) {
  const sine = Math.sin(latitude * RADIANS);
  const cosine = Math.cos(latitude * RADIANS);
  const fromCenter = 1 + distance;
  return {
    placeAt(x, y) {
      const across = x / FOCAL_LENGTH;
      const up = y / FOCAL_LENGTH;
      const slope = across ** 2 + up ** 2 + 1;
      const inside = fromCenter ** 2 - slope * (fromCenter ** 2 - 1);
      if (inside < 0) return null;
      const reach = (fromCenter - Math.sqrt(inside)) / slope;
      const [east, north, near] = [across * reach, up * reach, fromCenter - reach];
      return {
        latitude: Math.asin(north * cosine + near * sine) / RADIANS,
        longitude: longitude + Math.atan2(east, near * cosine - north * sine) / RADIANS,
      };
    },
    pixelOf(place) {
      const turn = (place.longitude - longitude) * RADIANS;
      const height = Math.sin(place.latitude * RADIANS);
      const radius = Math.cos(place.latitude * RADIANS);
      const near = height * sine + radius * Math.cos(turn) * cosine;
      if (near <= 1 / fromCenter) return null;
      const scale = FOCAL_LENGTH / (fromCenter - near);
      return { x: radius * Math.sin(turn) * scale, y: (height * cosine - radius * Math.cos(turn) * sine) * scale };
    },
  };
}

function drawScene(camera, cells) {
  const view = cameraView(camera);
  const points = CITIES.map(([, , latitude, longitude]) => view.pixelOf({ latitude, longitude })).filter(Boolean);
  const colorAt = (x, y) => {
    const nearest = Math.min(...points.map((point) => Math.hypot(point.x - x, point.y - y)));
    if (nearest <= POINT_RADIUS) return COLORS.point;
    if (nearest <= RING_RADIUS) return COLORS.ring;
    const place = view.placeAt(x, y);
    if (!place) return COLORS.space;
    return isLand(cells, place.latitude, place.longitude) ? COLORS.land : COLORS.water;
  };
  const pixels = Buffer.alloc(PICTURE_WIDTH * PICTURE_HEIGHT * 3);
  for (let row = 0; row < PICTURE_HEIGHT; row += 1) {
    for (let column = 0; column < PICTURE_WIDTH; column += 1) {
      const sum = [0, 0, 0];
      for (let sample = 0; sample < SAMPLES_PER_SIDE ** 2; sample += 1) {
        const x = column + (sample % SAMPLES_PER_SIDE + 0.5) / SAMPLES_PER_SIDE - PICTURE_WIDTH / 2;
        const y = PICTURE_HEIGHT / 2 - row - (Math.floor(sample / SAMPLES_PER_SIDE) + 0.5) / SAMPLES_PER_SIDE;
        colorAt(x, y).forEach((value, part) => { sum[part] += value; });
      }
      sum.forEach((value, part) => { pixels[(row * PICTURE_WIDTH + column) * 3 + part] = Math.round(value / SAMPLES_PER_SIDE ** 2); });
    }
  }
  return pixels;
}

function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const chunk = Buffer.alloc(body.length + 8);
  chunk.writeUInt32BE(data.length, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(body), body.length + 4);
  return chunk;
}

function pngOf(pixels) {
  const header = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 2, 0, 0, 0]);
  header.writeUInt32BE(PICTURE_WIDTH, 0);
  header.writeUInt32BE(PICTURE_HEIGHT, 4);
  const noFilter = Buffer.alloc(1);
  const rowSize = PICTURE_WIDTH * 3;
  const rows = Array.from({ length: PICTURE_HEIGHT }, (_, row) => [noFilter, pixels.subarray(row * rowSize, (row + 1) * rowSize)]);
  return Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(Buffer.concat(rows.flat()), { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const SPREADSHEET = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const CONTENT = "application/vnd.openxmlformats-officedocument.spreadsheetml";

const escapeXml = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const LAST_CELL = `${String.fromCharCode(64 + HEADER.length)}${CITIES.length + 1}`;

function contentTypesXml() {
  const parts = { "/xl/workbook.xml": "sheet.main", "/xl/worksheets/sheet1.xml": "worksheet", "/xl/tables/table1.xml": "table" };
  const overrides = Object.entries(parts).map(([part, type]) => `<Override PartName="${part}" ContentType="${CONTENT}.${type}+xml"/>`);
  return `${DECLARATION}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides.join("")}</Types>`;
}

function relationshipsXml(...links) {
  const items = links.map(([type, target], index) => `<Relationship Id="rId${index + 1}" Type="${OFFICE}/${type}" Target="${target}"/>`);
  return `${DECLARATION}<Relationships xmlns="${PACKAGE}/relationships">${items.join("")}</Relationships>`;
}

function workbookXml() {
  return `${DECLARATION}<workbook xmlns="${SPREADSHEET}" xmlns:r="${OFFICE}"><sheets><sheet name="${TABLE}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
}

function sheetXml() {
  const cellXml = (value, place) => (typeof value === "number"
    ? `<c r="${place}"><v>${value}</v></c>`
    : `<c r="${place}" t="inlineStr"><is><t>${escapeXml(value)}</t></is></c>`);
  const rows = [HEADER, ...CITIES].map((values, index) => {
    const cells = values.map((value, column) => cellXml(value, `${String.fromCharCode(65 + column)}${index + 1}`));
    return `<row r="${index + 1}">${cells.join("")}</row>`;
  });
  return `${DECLARATION}<worksheet xmlns="${SPREADSHEET}" xmlns:r="${OFFICE}"><dimension ref="A1:${LAST_CELL}"/><cols><col min="1" max="2" width="24" customWidth="1"/><col min="3" max="4" width="14" customWidth="1"/></cols><sheetData>${rows.join("")}</sheetData><tableParts count="1"><tablePart r:id="rId1"/></tableParts></worksheet>`;
}

function tableXml() {
  const columns = HEADER.map((name, index) => `<tableColumn id="${index + 1}" name="${name}"/>`);
  return `${DECLARATION}<table xmlns="${SPREADSHEET}" id="1" name="${TABLE}" displayName="${TABLE}" ref="A1:${LAST_CELL}" totalsRowShown="0"><autoFilter ref="A1:${LAST_CELL}"/><tableColumns count="${HEADER.length}">${columns.join("")}</tableColumns><tableStyleInfo name="TableStyleMedium2" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>`;
}

function layersXml({ title, text }) {
  const columnXml = (name) => `<${name} Name="${name}" Visible="true" DataType="Double" ModelQueryName="'${TABLE}'[${name}]"><Table ModelName="${TABLE}" NameInSource="${TABLE}" Visible="true"/></${name}>`;
  const layer = `<LayerDefinition Name="Cities" Visible="true"><GeoVis Visible="true" VisualType="PointMarkerChart"><GeoFieldWellDefinition><LatLong Name="LatLon" Visible="true">${columnXml("Latitude")}${columnXml("Longitude")}</LatLong></GeoFieldWellDefinition></GeoVis></LayerDefinition>`;
  const labelPart = (name, words) => `<${name}><FormatType>Static</FormatType><Text>${escapeXml(words)}</Text></${name}>`;
  const textBox = `<Decorator><ZOrder>0</ZOrder><IsVisible>true</IsVisible><Label>${labelPart("Title", title)}${labelPart("Description", text)}</Label><Dock>TopLeft</Dock></Decorator>`;
  return `<?xml version="1.0" encoding="utf-16"?><SerializedLayerManager xmlns="http://microsoft.data.visualization.geo3d/1.0"><LayerDefinitions>${layer}</LayerDefinitions><Decorators>${textBox}</Decorators></SerializedLayerManager>`;
}

function sceneXml(scene, cells) {
  const { latitude, longitude, distance } = scene.camera;
  const picture = pngOf(drawScene(scene.camera, cells)).toString("base64");
  const camera = `<Camera><Latitude>${latitude}</Latitude><Longitude>${longitude}</Longitude><Rotation>0</Rotation><PivotAngle>0</PivotAngle><Distance>${distance}</Distance></Camera>`;
  return `<Scene><Duration>${scene.seconds * TICKS_PER_SECOND}</Duration><TransitionDuration>${scene.transitionSeconds * TICKS_PER_SECOND}</TransitionDuration><Frame>${camera}<Image>${picture}</Image></Frame><LayersContent>${escapeXml(layersXml(scene))}</LayersContent></Scene>`;
}

function tourXml() {
  const cells = landCells(landRings());
  const scenes = TOUR.scenes.map((scene) => sceneXml(scene, cells));
  return `<?xml version="1.0" encoding="UTF-8"?><Tour Name="${escapeXml(TOUR.name)}" Description="${escapeXml(TOUR.description)}" xmlns="http://microsoft.data.visualization.engine.tours/1.0"><Scenes>${scenes.join("")}</Scenes></Tour>`;
}

function zipOf(parts) {
  const bodies = [];
  const directory = [];
  let position = 0;
  for (const [name, text] of parts) {
    const data = Buffer.from(text, "utf8");
    const packed = deflateRawSync(data, { level: 9 });
    const fields = Buffer.alloc(26);
    fields.writeUInt16LE(20, 0);
    fields.writeUInt16LE(8, 4);
    fields.writeUInt16LE(DATE_OF_1980, 8);
    fields.writeUInt32LE(crc32(data), 10);
    fields.writeUInt32LE(packed.length, 14);
    fields.writeUInt32LE(data.length, 18);
    fields.writeUInt16LE(name.length, 22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(position, 10);
    const body = Buffer.concat([Buffer.from("PK\x03\x04"), fields, Buffer.from(name), packed]);
    directory.push(Buffer.concat([Buffer.from("PK\x01\x02"), Buffer.from([20, 0]), fields, tail, Buffer.from(name)]));
    bodies.push(body);
    position += body.length;
  }
  const list = Buffer.concat(directory);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(parts.length, 4);
  end.writeUInt16LE(parts.length, 6);
  end.writeUInt32LE(list.length, 8);
  end.writeUInt32LE(position, 12);
  return Buffer.concat([...bodies, list, Buffer.from("PK\x05\x06"), end]);
}

mkdirSync(outputFolder, { recursive: true });
writeFileSync(join(outputFolder, "example-tour.xlsx"), zipOf([
  ["[Content_Types].xml", contentTypesXml()],
  ["_rels/.rels", relationshipsXml(["officeDocument", "xl/workbook.xml"])],
  ["xl/workbook.xml", workbookXml()],
  ["xl/_rels/workbook.xml.rels", relationshipsXml(["worksheet", "worksheets/sheet1.xml"], ["customXml", "../customXml/item1.xml"])],
  ["xl/worksheets/sheet1.xml", sheetXml()],
  ["xl/worksheets/_rels/sheet1.xml.rels", relationshipsXml(["table", "../tables/table1.xml"])],
  ["xl/tables/table1.xml", tableXml()],
  ["customXml/item1.xml", tourXml()],
]));
