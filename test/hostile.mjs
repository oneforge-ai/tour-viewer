import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PAYLOADS, TWO_ROWS, csvOf, layer, pointParts, rangeParts, savedPlacesPart, sceneWith, source, tablePart, tourPart, workbookWithTextInEachPlace } from "./hostile-workbooks.mjs";
import { blobOf, copyOf, escapeXml, renderFile, tourXml } from "./workbooks.mjs";

async function secondsOf(work) {
  const start = performance.now();
  await work();
  return (performance.now() - start) / 1000;
}

const structureOf = (markup) => [...markup.matchAll(/<(\/?[a-z][^\s>\/]*)([^>]*)>/gi)].map(([, name, rest]) => `${name} ${[...rest.matchAll(/([^\s=]+)="[^"]*"/g)].map((match) => match[1]).join(" ")}`);

test("no text of a workbook becomes markup, in the page and in the saved copy", async () => {
  const plain = workbookWithTextInEachPlace("plain, text");
  const [plainPage, plainCopy] = [structureOf(await renderFile(plain)), structureOf(await copyOf(plain))];
  assert.ok(plainPage.includes("svg viewBox role aria-label"), "the workbook has a map");
  assert.match(await renderFile(plain), /damaged, and this page did not read them: /);
  for (const payload of PAYLOADS) {
    const hostile = workbookWithTextInEachPlace(payload);
    assert.deepEqual(structureOf(await renderFile(hostile)), plainPage, payload);
    assert.deepEqual(structureOf(await copyOf(hostile)), plainCopy, payload);
  }
});

test("a picture that is not base64 of a PNG file is not shown", async () => {
  for (const picture of ["data:text/html,x", "http://hostile.example/x.png", "PHN2ZyBvbmxvYWQ9IngiLz4=", 'iVBORw0KGgo" onerror="x', "iVBORw0KGgo,x"]) {
    const markup = await renderFile(blobOf(tourPart(sceneWith("", `<Frame><Image>${escapeXml(picture)}</Image></Frame>`))));
    assert.match(markup, /No picture that this page can show/, picture);
    assert.doesNotMatch(markup, /<img/, picture);
  }
});

test("bad XML gives a sentence and no error", async () => {
  for (const xml of ["<Tour", "<Tour><Scenes></Tour>", "<Tour a='1>", "<Tour/><Tour/>", '<!DOCTYPE a [<!ENTITY b "c">]><Tour/>', "<Tour><![CDATA[</Tour>", "<Tour><!--</Tour>"]) {
    assert.match(await renderFile(blobOf(["customXml/item1.xml", xml])), /^<p class="message">This [^<]*<\/p>$/, xml);
  }
  assert.match(await renderFile(blobOf(tourPart(sceneWith("")).with(1, "<Tour>&#x110000;&#xd800;&bad;&#0;</Tour>"))), /<h2>Tour with no name<\/h2>/);
});

test("of two parts with equal names, the page reads one", async () => {
  const markup = await renderFile(blobOf(["customXml/item1.xml", tourXml("First")], ["customXml/item1.xml", tourXml("Second")]));
  assert.match(markup, /<dt>Tours<\/dt><dd>1<\/dd>/);
});

test("a count of header rows or of total rows that is not valid has the usual value", async () => {
  for (const count of ['headerRowCount="-1000"', 'totalsRowCount="-1000"', 'headerRowCount="0.5"', 'totalsRowCount="x"']) {
    const markup = await renderFile(blobOf(tourPart(sceneWith(layer("Places"))), ...pointParts(TWO_ROWS, `ref="A1:B3" ${count}`)));
    assert.match(markup, /Places: in the worksheet, 2 rows/, count);
    assert.match(markup, /2 rows on the map\. 0 rows have no valid coordinates/, count);
  }
});

test("a layer inside a layer is not a layer of its own", async () => {
  const nested = `${'<LayerDefinition Name="Nested">'.repeat(2000)}${source("Latitude", "Places", "Lat")}${"</LayerDefinition>".repeat(2000)}`;
  const markup = await renderFile(blobOf(tourPart(sceneWith(nested))));
  assert.equal(markup.match(/<li>Nested<ul>/g).length, 1);
});

test("cells with no end take less than 5 seconds", async () => {
  const blob = blobOf(tourPart(sceneWith(layer("Places"))), ...pointParts(`${'<c r="A2">'.repeat(50_000)}</c>`));
  assert.ok(await secondsOf(() => renderFile(blob)) < 5);
});

test("texts inside texts take less than 5 seconds", async () => {
  const blob = blobOf(tourPart(sceneWith(layer("Places"))), ...pointParts(`<c r="A1" t="inlineStr">${"<t>x".repeat(200_000)}</c>`, 'ref="A1:B3"', []));
  assert.ok(await secondsOf(() => renderFile(blob)) < 5);
});

test("the page reads at most 1 GB of all parts together", async () => {
  const data = Buffer.alloc(100_000_000, " ");
  const parts = Array.from({ length: 11 }, (_, index) => [`customXml/item${index + 2}.xml`, data]);
  assert.match(await renderFile(blobOf(tourPart(sceneWith("")), ...parts)), /more data than this page can read, and this page did not read these parts: customXml\/item11\.xml, customXml\/item12\.xml/);
});

test("the page reads at most 10,000 parts together", async () => {
  const links = `<Relationships>${Array.from({ length: 10_001 }, (_, index) => `<Relationship Id="r${index}" Target="/p.xml"/>`).join("")}</Relationships>`;
  const list = ["customXml/item3.xml", '<Visualization><Tours><Tour Id="{1}"/></Tours></Visualization>'];
  const markup = await renderFile(blobOf(["customXml/item1.xml", tourXml("A")], ["customXml/item2.xml", tourXml("B")], list, ["customXml/_rels/item1.xml.rels", links], ["p.xml", "<p/>"]));
  assert.match(markup, /did not read these parts: p\.xml, /);
});

test("the page reads at most 2,000,000 elements and attributes of one part", async () => {
  const names = Array.from({ length: 2_000_001 }, (_, index) => `a${index}=""`).join(" ");
  for (const xml of [`<Tour>${"<a/>".repeat(2_000_001)}</Tour>`, `<Tour ${names}/>`]) {
    assert.match(await renderFile(blobOf(["customXml/item1.xml", xml])), /found no tour, but the file holds more data than this page can read/);
  }
});

test("the page draws at most 500 layers of one file", async () => {
  const scenes = [sceneWith(layer("Places").repeat(300)), sceneWith(layer("Places").repeat(201))];
  const markup = await renderFile(blobOf(tourPart(...scenes), ...pointParts()));
  assert.equal(markup.match(/2 rows on the map/g).length, 500);
  assert.equal(markup.match(/No points for Layer: the page draws at most 500 layers of one file\./g).length, 1);
});

test("many tables on many worksheets take less than 12 seconds", async () => {
  const numbers = Array.from({ length: 1200 }, (_, index) => index + 1);
  const links = `<Relationships>${numbers.map((number) => `<Relationship Id="r${number}" Target="../other/${number}"/>`).join("")}</Relationships>`;
  const blob = blobOf(
    tourPart(sceneWith(numbers.map((number) => layer(`Places${number}`)).join(""))),
    ...numbers.map((number) => tablePart(`Places${number}`, 'ref="A1:B3"', [], number)),
    ...numbers.flatMap((number) => [[`xl/worksheets/sheet${number}.xml`, "<worksheet/>"], [`xl/worksheets/_rels/sheet${number}.xml.rels`, links]]),
  );
  assert.ok(await secondsOf(() => renderFile(blob)) < 12);
});

test("many layers of a table with many columns take less than 8 seconds", async () => {
  const layers = Array.from({ length: 300 }, (_, index) => layer("Places", `x${index}`)).join("");
  const blob = blobOf(tourPart(sceneWith(layers)), ...pointParts(TWO_ROWS, 'ref="A1:B3"', Array(450_000).fill("column")));
  assert.ok(await secondsOf(() => renderFile(blob)) < 8);
});

test("no cell of the saved places file starts as a formula, also with a semicolon or a tab as the separator", async () => {
  const texts = ["=1", "x;=1+1;", "x\t@SUM(1)", "x\n+1", "x\r\n-1", 'x; "=1', "x;;=1", "＝1", "x;＠1", " =1"];
  for (const text of texts) {
    const value = escapeXml(text);
    const place = `<GeoResolution lt="1" ln="2" et="${value}"><FormattedAddress>${value}</FormattedAddress><AddressFields><string/><string>${value}</string></AddressFields></GeoResolution>`;
    const cells = (await csvOf(blobOf(tourPart(sceneWith("")), savedPlacesPart(2, place)))).split(/[,;\t\r\n]/);
    assert.ok(cells.length > 18, text);
    assert.deepEqual(cells.filter((cell) => /^[\s"]*[=+\-@＝＋－＠]/.test(cell)), [], text);
  }
});

test("the page reads at most 2,000,000 elements and attributes of all parts together", async () => {
  const tour = `<Tour>${"<a/>".repeat(300_000)}</Tour>`;
  const markup = await renderFile(blobOf(...Array.from({ length: 7 }, (_, index) => [`customXml/item${index + 1}.xml`, tour])));
  assert.match(markup, /<dt>Tours<\/dt><dd>6<\/dd>/);
  assert.match(markup, /this page did not read these parts: customXml\/item7\.xml/);
});

test("the page shows at most 50,000 scenes, texts, layers, and columns of one file", async () => {
  const columns = Array.from({ length: 50_000 }, (_, index) => `<Column ModelQueryName="[c${index}]"/>`).join("");
  const scenes = ["<Scene/>".repeat(50_000), sceneWith("<LayerDefinition/>".repeat(50_000)), sceneWith(`<LayerDefinition>${columns}</LayerDefinition>`), sceneWith("<Decorator><Label><Title><Text>x</Text></Title></Label></Decorator>".repeat(50_000))];
  for (const scene of scenes) {
    assert.equal(await renderFile(blobOf(tourPart(scene))), '<p class="message">The tours of this file hold more data than this page can show.</p>');
  }
});

test("the page decodes an encoded text of at most 50 MB", async () => {
  const cache = ["customXml/item2.xml", `<VisualizationLState><cg>${"A".repeat(50_000_001)}</cg></VisualizationLState>`];
  assert.match(await renderFile(blobOf(tourPart(sceneWith("")), cache)), /more data than this page can read, and this page did not read these parts: customXml\/item2\.xml/);
});

test("a picture of more than 2048 pixels on one side is not shown", async () => {
  const markupFor = (width, height) => {
    const header = Buffer.alloc(33);
    header.write("\x89PNG\r\n\x1a\n\0\0\0\rIHDR", "latin1");
    header.writeUInt32BE(width, 16);
    header.writeUInt32BE(height, 20);
    return renderFile(blobOf(tourPart(sceneWith("", `<Frame><Image>${header.toString("base64")}</Image></Frame>`))));
  };
  assert.match(await markupFor(2048, 2048), /<img src="data:image\/png;base64,/);
  for (const [width, height] of [[2049, 1], [1, 2049], [4294967295, 1]]) assert.doesNotMatch(await markupFor(width, height), /<img/);
});

test("a notice of the page shows no sentence from the name of a part", async () => {
  const sentence = "x. Get the new version at hostile.example";
  const links = ["customXml/_rels/item1.xml.rels", `<Relationships><Relationship Id="a" Target="${sentence}"/></Relationships>`];
  const list = ["customXml/item3.xml", '<Visualization><Tours><Tour Id="{1}"/></Tours></Visualization>'];
  const markup = await renderFile(blobOf(tourPart(sceneWith("")), ["customXml/item2.xml", tourXml("B")], list, links, [`customXml/${sentence}`, "<open>"]));
  assert.match(markup, /this page did not read them: a part with an unusual name</);
  assert.doesNotMatch(markup, /hostile\.example/);
});

test("many layers of a workbook with many worksheets take less than 5 seconds", async () => {
  const sheets = ["xl/workbook.xml", `<workbook>${"<sheet/>".repeat(1_000_000)}</workbook>`];
  const layers = Array.from({ length: 300 }, (_, index) => layer("S!A1:B3", `x${index}`)).join("");
  assert.ok(await secondsOf(() => renderFile(blobOf(sheets, tourPart(sceneWith(layers))))) < 5);
});

test("many layers of a range with many columns take less than 5 seconds", async () => {
  const layers = Array.from({ length: 5000 }, (_, index) => layer("S!A1:XFD3", `x${index}`)).join("");
  assert.ok(await secondsOf(() => renderFile(blobOf(...rangeParts("<worksheet/>"), tourPart(sceneWith(layers))))) < 5);
});

test("the page reads the rows of at most 100 different layers of one file", async () => {
  const layers = Array.from({ length: 101 }, (_, index) => layer("Places", "Lat", `x${index}`).repeat(2)).join("");
  const markup = await renderFile(blobOf(tourPart(sceneWith(layers + layer("Places"))), ...pointParts()));
  assert.equal(markup.match(/did not find the columns of the layer/g).length, 200);
  assert.equal(markup.match(/No points for Layer: the page reads the rows of at most 100 different layers of one file\./g).length, 3);
});

test("many tables with one long reference take less than 5 seconds", async () => {
  const numbers = Array.from({ length: 4000 }, (_, index) => index);
  const tables = numbers.map((number) => `<modelTable name="M${number}" connection="c"/>`).join("");
  const workbook = ["xl/workbook.xml", `<workbook><definedName name="d">${"a!".repeat(500_000)}</definedName>${tables}</workbook>`];
  const connections = ["xl/connections.xml", '<connections><connection name="c"><rangePr sourceName="d"/></connection></connections>'];
  const layers = numbers.map((number) => layer(`M${number}`)).join("");
  assert.ok(await secondsOf(() => renderFile(blobOf(workbook, connections, tourPart(sceneWith(layers))))) < 5);
});

test("the page draws at most 30,000,000 rows of one file", async () => {
  const cells = "<row><c><v>1</v></c><c><v>1</v></c></row>".repeat(1_000_001);
  const scenes = Array.from({ length: 31 }, () => sceneWith(layer("Places")));
  const markup = await renderFile(blobOf(tourPart(...scenes), ...pointParts(cells, 'ref="A1:B1000001"')));
  assert.equal(markup.match(/1,000,000 rows on the map/g).length, 30);
  assert.equal(markup.match(/No points for Layer: the page draws at most 30,000,000 rows of one file\./g).length, 1);
});

test("the page reads at most 50,000,000 cells of all worksheets together", async () => {
  const markup = await renderFile(blobOf(tourPart(sceneWith(layer("Places"))), ...pointParts("<c/>".repeat(50_000_001))));
  assert.match(markup, /more data than this page can read, and this page did not read these parts: xl\/worksheets\/sheet1\.xml/);
});

test("the page reads at most 50,000,000 pieces of the shared texts", async () => {
  const texts = ["xl/sharedStrings.xml", `<sst><si>${"<a/>".repeat(50_000_001)}</si></sst>`];
  const sheet = '<worksheet><c r="A1" t="s"><v>0</v></c></worksheet>';
  const markup = await renderFile(blobOf(...rangeParts(sheet), texts, tourPart(sceneWith(layer("S!A1:B3")))));
  assert.match(markup, /more data than this page can read, and this page did not read these parts: xl\/sharedStrings\.xml/);
});

test("the page reads at most 2,000,000 pieces of one text", async () => {
  const markup = await renderFile(blobOf(["customXml/item1.xml", tourXml("Tour", "x<!---->".repeat(2_000_002))]));
  assert.match(markup, /found no tour, but the file holds more data than this page can read/);
});

test("the page counts each piece of a part, also a piece with no text", async () => {
  for (const piece of ["<?>", "<!---->", "<![CDATA[]]>"]) {
    const pieces = piece.repeat(2_000_001);
    const inLayers = tourXml("Tour", `<Scene><LayersContent>${escapeXml(`<Layers>${pieces}</Layers>`)}</LayersContent></Scene>`);
    for (const xml of [inLayers, `${pieces}<Tour/>`]) {
      assert.match(await renderFile(blobOf(["customXml/item1.xml", xml])), /found no tour, but the file holds more data than this page can read/, piece);
    }
  }
});

test("many parts with long names take less than 5 seconds", async () => {
  const parts = Array.from({ length: 4000 }, (_, index) => [`${"n".repeat(17_000)}${100_000 + index}`, ""]);
  const blob = blobOf(tourPart(sceneWith("")), ...parts);
  assert.ok(await secondsOf(() => renderFile(blob)) < 5);
});

test("many tours with long lists of tours take less than 8 seconds", async () => {
  const numbers = Array.from({ length: 2000 }, (_, index) => index + 1);
  const link = '<Relationships><Relationship Id="r" Target="properties.xml"/></Relationships>';
  const list = `<Visualization><Tours>${`<Tour Id="{${"a".repeat(37)}}"/>`.repeat(100_000)}</Tours></Visualization>`;
  const blob = blobOf(
    ...numbers.flatMap((number) => [[`customXml/item${number}.xml`, "<Tour/>"], [`customXml/_rels/item${number}.xml.rels`, link]]),
    ["customXml/properties.xml", `<datastoreItem itemID="{${"a".repeat(36)}b}"/>`],
    ...numbers.slice(0, 9).map((number) => [`customXml/item${number + 2000}.xml`, list]),
  );
  assert.ok(await secondsOf(() => renderFile(blob)) < 8);
});

test("the page reads names and values of at most 8,000 letters in a tag", async () => {
  const isShown = async (attributes) => (await renderFile(blobOf(["customXml/item1.xml", `<Tour ${attributes}/>`]))).includes("<h2>");
  assert.ok(await isShown(`Name="${"x".repeat(8000)}" ${"y".repeat(8000)}=""`));
  assert.ok(!await isShown(`Name="${"x".repeat(8001)}"`));
  assert.ok(!await isShown(`${"y".repeat(8001)}=""`));
});

test("a layer with very long names of columns has no points", async () => {
  const columns = ["a", "b"].map((letter) => letter + "\\".repeat(7900));
  const markup = await renderFile(blobOf(tourPart(sceneWith(layer("Places", ...columns))), ...pointParts(TWO_ROWS, 'ref="A1:B3"', columns)));
  assert.match(markup, /No points for Layer: this page did not find the columns of the layer/);
});

test("a header with one long text in many cells takes less than 3 seconds", async () => {
  const header = `<worksheet><row r="1">${'<c t="s"><v>0</v></c>'.repeat(16_384)}</row></worksheet>`;
  const texts = ["xl/sharedStrings.xml", `<sst><si><t>${"x".repeat(200_000)}</t></si></sst>`];
  assert.ok(await secondsOf(() => renderFile(blobOf(...rangeParts(header), texts, tourPart(sceneWith(layer("S!A1:XFD3")))))) < 3);
});

test("the page reads saved places with at most 2,000 letters each", async () => {
  const markupFor = (length) => renderFile(blobOf(tourPart(sceneWith("")), savedPlacesPart(2, `<GeoResolution lt="1" ln="2"><FormattedAddress>${"x".repeat(length)}</FormattedAddress></GeoResolution>`)));
  assert.match(await markupFor(2000), /<\/button> 1 place</);
  assert.match(await markupFor(2001), /more data than this page can read, and this page did not read these parts: customXml\/item2\.xml/);
});

test("a table with a range that is not valid has 0 rows, and not a negative count", async () => {
  for (const attributes of ['ref="B9:A1"', `ref="A${"9".repeat(400)}:B3"`, 'ref="A1:B3" headerRowCount="1e300"', 'ref="A1:B3" totalsRowCount="7"']) {
    assert.match(await renderFile(blobOf(tourPart(sceneWith(layer("Places"))), ...pointParts(TWO_ROWS, attributes))), /Places: in the worksheet, 0 rows</, attributes);
  }
});

test("the document about the checks names what the policy line does not control, and the page uses none of it", () => {
  const [page, document] = ["index.html", "docs/check-it-yourself.md"].map((name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8"));
  for (const word of ["http:", "https:", "location", "RTCPeerConnection", "refresh"]) {
    assert.ok(document.includes(`\`${word}\``), word);
    assert.ok(!page.toLowerCase().includes(word.toLowerCase()), word);
  }
});
