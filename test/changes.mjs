import { crc32, deflateRawSync, gunzipSync, gzipSync, inflateRawSync } from "node:zlib";
import { savedPlacesPart, sceneWith } from "./hostile-workbooks.mjs";
import { CUSTOM_MAP_ID, LOCATIONS, SHELF, TWO_TOURS, itemWithId, layerXml, listPart, placedScene, tourXml } from "./workbooks.mjs";

const LARGEST_REPEATED_TEXT = 20_000_000;
const SIGNS = ["<", ">", "&", '"', "'", "&#x3c;", "&lt;", "&#0;", "&#xD800;", "&#x110000;", "<![CDATA[", "]]>", "<!--", "-->", "<?", "?>", "<!DOCTYPE a>", "/", "=", " ", "</"];
const VALUES = ["", "0", "-1", "0.5", "1e9", "1e308", "1e400", "-50000", "Infinity", "0x10", "true", "false", "A1:XFD1048576", "ZZZZZZZZ1:A1", "A9:B1", "A0:B0", "A:B", "1:3", "S!A:XFD", "99999999999999999999", "../../..", "/", "rId1", "180", "-180", "90", "-90", "90.0001"];
const PLACE_NAMES = ["Springfield", "Paris", "Old Town", "Bay"];

export function randomFrom(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
  };
  const below = (limit) => Math.floor(next() * limit);
  return { below, pick: (list) => list[below(list.length)] };
}

export function partsOf(bytes) {
  const end = bytes.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
  let at = bytes.readUInt32LE(end + 16);
  return Array.from({ length: bytes.readUInt16LE(end + 10) }, () => {
    const [method, size, nameSize, extraSize, noteSize, start] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 20), bytes.readUInt16LE(at + 28), bytes.readUInt16LE(at + 30), bytes.readUInt16LE(at + 32), bytes.readUInt32LE(at + 42)];
    const name = bytes.toString("utf8", at + 46, at + 46 + nameSize);
    const from = start + 30 + bytes.readUInt16LE(start + 26) + bytes.readUInt16LE(start + 28);
    const packed = bytes.subarray(from, from + size);
    at += 46 + nameSize + extraSize + noteSize;
    return { name, data: Buffer.from(method ? inflateRawSync(packed) : packed) };
  });
}

function headerOf(signature, size, fields) {
  const header = Buffer.alloc(size);
  header.write(signature, "latin1");
  for (const [at, value, width] of fields) header.writeUIntLE(value, at, width);
  return header;
}

export function zipOf(parts) {
  const bodies = [];
  const directory = [];
  let position = 0;
  for (const { name, data, stored = false, wrongFields = {} } of parts) {
    const packed = stored ? data : deflateRawSync(data, { level: 1 });
    const nameBytes = Buffer.from(name);
    const field = { flags: 0, method: stored ? 0 : 8, crc: crc32(data), packedSize: packed.length, size: data.length, position, ...wrongFields };
    const common = (at) => [[at, 20, 2], [at + 2, field.flags, 2], [at + 4, field.method, 2], [at + 10, field.crc, 4], [at + 14, field.packedSize, 4], [at + 18, field.size, 4], [at + 22, nameBytes.length, 2]];
    bodies.push(headerOf("PK\x03\x04", 30, common(4)), nameBytes, packed);
    directory.push(headerOf("PK\x01\x02", 46, [[4, 20, 2], ...common(6), [42, field.position, 4]]), nameBytes);
    position += 30 + nameBytes.length + packed.length;
  }
  const list = Buffer.concat(directory);
  return Buffer.concat([...bodies, list, headerOf("PK\x05\x06", 22, [[8, parts.length, 2], [10, parts.length, 2], [12, list.length, 4], [16, position, 4]])]);
}

const answer = (index) => `<GeoResolution et="PopulatedPlace" lt="${10 + index * 7 % 50}.${index}" ln="${20 + index * 13 % 90}.${index}"><AddressFields><string/><string>${PLACE_NAMES[index % 4]}</string><string>County ${index % 7}</string><string>ST</string><string>0${index}</string><string>${index % 12 ? "Land" : "Other land"}</string></AddressFields><FormattedAddress>${PLACE_NAMES[index % 4]} ${index}, ST</FormattedAddress></GeoResolution>`;
const cell = (place, value, type = "") => `<c r="${place}"${type && ` t="${type}"`}><v>${value}</v></c>`;
const rows = (first, count) => Array.from({ length: count }, (_, index) => `<row r="${first + index}">${cell(`A${first + index}`, 10 + index * 3)}${cell(`B${first + index}`, index * 17 - 90)}${cell(`C${first + index}`, "North", "str")}</row>`).join("");
const source = (element, column) => `<${element} Name="${column}" ModelQueryName="'Range'[${column}]"/>`;
const TEXT_BOX = "<Decorator><IsVisible>true</IsVisible><Label><Title><Text>Title</Text></Title><Description><Text>Text of the box</Text></Description></Label></Decorator>";

export function workbookWithPlaces() {
  const names = layerXml("Cities", "GeoEntity", ["Locality", "City"], ["GeoColumn", "County"]);
  const points = `<LayerDefinition Name="Points"><GeoVis Visible="true" VisualType="BubbleChart"><LatLong>${source("Latitude", "Lat")}${source("Longitude", "Long")}</LatLong><Filter><FCs><FC/></FCs></Filter></GeoVis></LayerDefinition>`;
  const values = "<Duration>60000000</Duration><TransitionDuration>30000000</TransitionDuration><Effect>FlyOver</Effect><FlatModeEnabled>false</FlatModeEnabled><Frame><Camera><Latitude>12.5</Latitude><Longitude>-7.25</Longitude></Camera></Frame>";
  const parts = [
    ["_rels/.rels", '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ["xl/workbook.xml", '<workbook><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="d">S!$A$1:$C$9</definedName></definedNames><modelTable name="Range" connection="W"/></workbook>'],
    ["xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'],
    ["xl/connections.xml", '<connections><connection name="W"><rangePr sourceName="d"/></connection><connection name="Query"/></connections>'],
    ["xl/sharedStrings.xml", "<sst><si><t>Lat</t></si><si><r><t>Lo</t></r><r><t>ng</t></r><rPh><t>x</t></rPh></si></sst>"],
    ["xl/worksheets/sheet1.xml", `<worksheet><sheetData><row r="1">${cell("A1", 0, "s")}${cell("B1", 1, "s")}${cell("C1", "Name", "str")}</row>${rows(2, 8)}</sheetData></worksheet>`],
    ["xl/worksheets/_rels/sheet1.xml.rels", '<Relationships><Relationship Id="rId1" Target="../tables/table1.xml"/></Relationships>'],
    LOCATIONS,
    ["xl/model/item.data", "x"],
    ...itemWithId(1, tourXml("Second tour", placedScene(`CustomMapId="${CUSTOM_MAP_ID}"`, SHELF), placedScene('Name="Cities"', names)), TWO_TOURS[1][1]),
    ...itemWithId(2, tourXml("First tour", sceneWith(points + names + TEXT_BOX, values, 'Name="Start"')), TWO_TOURS[0][1]),
    listPart(3, ...TWO_TOURS),
    savedPlacesPart(4, Array.from({ length: 60 }, (_, index) => answer(index)).join("")),
  ];
  return parts.map(([name, content]) => ({ name, data: Buffer.from(content) }));
}

const escapeText = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const plainText = (text) => text.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&apos;", "'").replaceAll("&amp;", "&");
const isWide = (data) => data[1] === 0 || data[0] === 0xff;
const textOf = (data) => data.toString(isWide(data) ? "utf16le" : "utf8");
const bytesOf = (text, wide) => Buffer.from(text, wide ? "utf16le" : "utf8");

function replaceMatch(text, pattern, random, change) {
  const matches = [...text.matchAll(pattern)];
  if (!matches.length) return text;
  const match = random.pick(matches);
  return text.slice(0, match.index) + change(match[0]) + text.slice(match.index + match[0].length);
}

function repeated(piece, random) {
  const count = Math.floor(10 ** (random.below(56) / 10));
  return piece.repeat(Math.max(1, Math.min(count, Math.floor(LARGEST_REPEATED_TEXT / Math.max(1, piece.length)))));
}

const TAG = /<[^<>]*>/g;
const ELEMENT = /<([\w:.-]+)(?:\s[^<>]*)?>[^<>]*<\/\1>|<[\w:.-]+(?:\s[^<>]*)?\/>/g;
const BLOCK = /<(GeoResolution|Scene|LayerDefinition|LatLong|Decorator|Frame|Tour|row|c|si|tableColumn|connection|modelTable)\b[^<>]*[^<>/]>[\s\S]*?<\/\1>/g;

const TEXT_CHANGES = {
  sign: (text, random) => {
    const at = random.below(text.length + 1);
    return text.slice(0, at) + random.pick(SIGNS) + text.slice(at);
  },
  cut: (text, random) => {
    const at = random.below(text.length + 1);
    return text.slice(0, at) + text.slice(at + random.below(200));
  },
  end: (text, random) => text.slice(0, random.below(text.length + 1)),
  value: (text, random) => replaceMatch(text, /"[^"<>]*"/g, random, () => `"${random.pick(VALUES)}"`),
  content: (text, random) => replaceMatch(text, />[^<>]+</g, random, () => `>${random.pick(VALUES)}<`),
  number: (text, random) => replaceMatch(text, /[0-9]+/g, random, () => random.pick(["-1", "1e400", "0", "99999999999", "", "1048577", "16385"])),
  "removed tag": (text, random) => replaceMatch(text, TAG, random, () => ""),
  "removed element": (text, random) => replaceMatch(text, ELEMENT, random, () => ""),
  "moved tag": (text, random) => {
    const tags = text.match(TAG);
    return tags ? replaceMatch(text, TAG, random, (tag) => random.pick(tags) + tag) : text;
  },
  "repeated tag": (text, random) => replaceMatch(text, TAG, random, (tag) => repeated(tag, random)),
  "repeated element": (text, random) => replaceMatch(text, ELEMENT, random, (element) => repeated(element, random)),
  "repeated block": (text, random) => replaceMatch(text, BLOCK, random, (block) => repeated(block, random)),
  "removed block": (text, random) => replaceMatch(text, BLOCK, random, () => ""),
  "repeated content": (text, random) => replaceMatch(text, />[^<>]+</g, random, (content) => `>${repeated(content.slice(1, -1), random)}<`),
  "long value": (text, random) => replaceMatch(text, /"[^"<>]*"/g, random, (value) => `"${repeated(`${value.slice(1, -1)}x`, random)}"`),
};

const HARMLESS_CHANGES = {
  comment: (text, random) => replaceMatch(text, /></g, random, () => "><!-- a comment <a> --><"),
  instruction: (text, random) => replaceMatch(text, /></g, random, () => "><?name value?><"),
  spaces: (text, random) => replaceMatch(text, TAG, random, (tag) => (/^<[\w:.-]+(?:\s[^<>]*)?\/?>$/.test(tag) ? tag.replace(/\/?>$/, (end) => ` \n${end}`) : tag)),
  "other element": (text, random) => replaceMatch(text, /><\/(?:Tour|Tours|sheetData|connections|definedNames|table)>/g, random, (end) => `><notKnown a="1">x</notKnown>${end.slice(1)}`),
};

const ENCODED_TEXT = /(<cg>)([A-Za-z0-9+\/=]+)(<\/cg>)/;
const INNER_TEXT = /(<LayersContent>)([^<>]+)(<\/LayersContent>)/;

function changeInside(text, pattern, open, close, change) {
  const found = pattern.exec(text);
  const content = found && open(found[2]);
  if (content === null) return null;
  return text.slice(0, found.index) + found[1] + close(change(content)) + found[3] + text.slice(found.index + found[0].length);
}

function changeText(text, random, changes) {
  const name = random.pick(Object.keys(changes));
  const change = (piece) => changes[name](piece, random);
  const unpackOrNull = (packed) => {
    try {
      return gunzipSync(Buffer.from(packed, "base64")).toString();
    } catch {
      return null;
    }
  };
  const pack = (cache) => gzipSync(Buffer.concat([Buffer.from(cache)]), { level: 1 }).toString("base64");
  const inside = random.below(4)
    ? changeInside(text, ENCODED_TEXT, unpackOrNull, pack, change) ?? changeInside(text, INNER_TEXT, plainText, escapeText, change)
    : null;
  return { name, text: inside ?? change(text) };
}

function changePart(part, random, changes) {
  const wide = isWide(part.data);
  const { name, text } = changeText(textOf(part.data), random, changes);
  part.data = bytesOf(text, wide);
  return `${name} in ${part.name}`;
}

const PART_CHANGES = {
  removed: (parts, random) => parts.splice(random.below(parts.length), 1)[0].name,
  renamed: (parts, random) => {
    const part = random.pick(parts);
    const old = part.name;
    part.name = random.pick(parts).name;
    return `${old} to ${part.name}`;
  },
  doubled: (parts, random) => {
    const part = random.pick(parts);
    parts.push({ ...part, name: random.below(2) ? part.name : part.name.replace(/[0-9]+/, String(5 + random.below(90))) });
    return part.name;
  },
  "of random bytes": (parts, random) => {
    const part = random.pick(parts);
    part.data = Buffer.from(part.data);
    for (let count = 1 + random.below(20); count > 0 && part.data.length; count -= 1) part.data[random.below(part.data.length)] = random.below(256);
    return part.name;
  },
  "with a wrong field": (parts, random) => {
    const part = random.pick(parts);
    const field = random.pick(["flags", "method", "crc", "packedSize", "size", "position"]);
    part.wrongFields = { [field]: random.pick([0, 1, 9, 65535, random.below(65536)]) };
    return `${field} of ${part.name}`;
  },
};

function changedBytes(bytes, random) {
  const changed = Buffer.from(bytes);
  for (let count = 1 + random.below(12); count > 0; count -= 1) {
    const fromEnd = random.below(3) === 0;
    changed[fromEnd ? changed.length - 1 - random.below(Math.min(2500, changed.length)) : random.below(changed.length)] = random.below(256);
  }
  return random.below(5) ? changed : changed.subarray(0, random.below(changed.length));
}

export function changedWorkbook(bases, seed) {
  const random = randomFrom(seed);
  const base = random.pick(Object.keys(bases));
  const parts = bases[base].map((part) => ({ ...part }));
  const kind = random.below(20);
  if (kind === 0) return { base, changes: ["bytes of the file"], harmless: false, bytes: changedBytes(zipOf(parts), random) };
  const harmless = kind <= 3;
  const changes = [];
  const readable = parts.filter((part) => /\.(?:xml|rels)$/.test(part.name));
  const items = parts.filter((part) => /^customXml\/item[0-9]+\.xml$/.test(part.name));
  const pickPart = () => random.pick(random.below(2) ? readable : items);
  for (let count = 1 + random.below(4); count > 0; count -= 1) {
    if (harmless) changes.push(changePart(pickPart(), random, HARMLESS_CHANGES));
    else if (random.below(6)) changes.push(changePart(pickPart(), random, TEXT_CHANGES));
    else {
      const name = random.pick(Object.keys(PART_CHANGES));
      changes.push(`part ${name}: ${PART_CHANGES[name](parts, random)}`);
    }
  }
  if (random.below(8) === 0) for (const part of parts) part.stored = true;
  return { base, changes, harmless, bytes: zipOf(parts) };
}
