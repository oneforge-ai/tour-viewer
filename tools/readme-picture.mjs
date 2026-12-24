import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [outputFolder] = process.argv.slice(2);
if (!outputFolder) {
  console.error("Usage: node tools/readme-picture.mjs <folder>");
  process.exit(2);
}

const WIDTH = 1100;
const HEIGHT = 640;
const SPACE = 20;
const TEXT_WIDTH = 270;
const LINE_HEIGHT = 21;
const LETTERS_PER_LINE = 34;
const LEFT = 2 * SPACE;
const CARD_TOP = 96;
const MAP = { x: LEFT + TEXT_WIDTH + SPACE, y: CARD_TOP + SPACE, width: WIDTH - LEFT - TEXT_WIDTH - 3 * SPACE, ratio: 600 / 960 };

const pageText = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const scriptText = pageText.split("<script>")[1].split("</script>")[0];
const { renderFile, EXAMPLE } = new Function("document", `${scriptText}
return { renderFile, EXAMPLE };`)(undefined);

const lightColorOf = (name) => new RegExp(`--${name}: light-dark\\((#[0-9a-f]+),`).exec(pageText)[1];
const [paper, card, ink, quiet, line, accent, land, water, border, layer] = ["paper", "card", "ink", "quiet", "line", "accent", "land", "water", "border", "layer"].map(lightColorOf);

const ATTRIBUTES_OF_CLASS = {
  land: `fill="${land}" fill-rule="evenodd"`,
  state: `fill="none" stroke="${border}" stroke-width="1" stroke-dasharray="5 4"`,
  country: `fill="none" stroke="${border}" stroke-width="1.5" stroke-linejoin="round"`,
  "points layer-1": `fill="none" stroke="${layer}" stroke-linecap="round"`,
  scale: `fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round"`,
  "scale-text": `fill="${ink}" font-size="18"`,
};

const textOf = (markup) => markup.replace(/<[^>]+>/g, "").trim();
const firstMatch = (markup, pattern) => textOf(pattern.exec(markup)[1]);

function linesOf(text) {
  const lines = [""];
  for (const word of text.split(" ")) {
    const longer = `${lines.at(-1)} ${word}`.trim();
    if (longer.length <= LETTERS_PER_LINE) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}

function textAt(x, y, text, attributes = "") {
  return `<text x="${x}" y="${y}"${attributes}>${text}</text>`;
}

function sceneColumn(scene) {
  const pieces = [];
  let y = CARD_TOP + 2 * SPACE;
  const add = (x, text, attributes) => {
    pieces.push(textAt(x, y, text, attributes));
    y += LINE_HEIGHT;
  };
  const bold = ' font-weight="bold"';
  add(LEFT, firstMatch(scene, /<h3>(.*?)<\/h3>/s), bold);
  const boxTop = y - LINE_HEIGHT / 2;
  const boxIndent = LEFT + SPACE / 2;
  y += SPACE / 4;
  add(boxIndent, firstMatch(scene, /<h4>(.*?)<\/h4>/s), bold);
  for (const text of linesOf(firstMatch(scene, /<p>(.*?)<\/p>/s))) add(boxIndent, text);
  pieces.push(`<path d="M${LEFT} ${boxTop}V${y - LINE_HEIGHT / 2}" stroke="${accent}" stroke-width="3"/>`);
  for (const [, name, value] of scene.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/gs)) {
    y += SPACE / 2;
    add(LEFT, name, ` fill="${quiet}"`);
    for (const item of value.split("<li>").map(textOf).filter(Boolean)) linesOf(item).forEach((text) => add(LEFT, text));
  }
  return pieces.join("\n");
}

function mapDrawing(scene) {
  const map = /<svg [^>]*>.*?<\/svg>/s.exec(scene)[0]
    .replace(/<svg [^>]*>/, `<svg x="${MAP.x}" y="${MAP.y}" width="${MAP.width}" height="${MAP.width * MAP.ratio}" viewBox="0 0 960 600">
<rect width="960" height="600" fill="${water}"/>`)
    .replace(/class="([^"]+)"/g, (_, name) => ATTRIBUTES_OF_CLASS[name]);
  const caption = firstMatch(scene, /<figcaption>.*?<span>(.*?)<\/span>/s);
  const captionTop = MAP.y + MAP.width * MAP.ratio + 1.5 * SPACE;
  return `${map}
<circle cx="${MAP.x + 5}" cy="${captionTop - 5}" r="5" fill="${layer}"/>
${textAt(MAP.x + SPACE, captionTop, caption)}`;
}

const markup = await renderFile(new Blob([Buffer.from(EXAMPLE, "base64")]));
const scene = markup.slice(markup.indexOf('<li class="with-map">'), markup.indexOf("</figure>"));
const tourName = firstMatch(markup, /<h2>(.*?)<\/h2>/s);
const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" font-family="system-ui, sans-serif" font-size="15" fill="${ink}">
<title>${tourName}</title>
<rect width="${WIDTH}" height="${HEIGHT}" fill="${paper}"/>
${textAt(SPACE, 42, tourName, ' font-size="24" font-weight="bold"')}
${textAt(SPACE, 74, firstMatch(markup, /<p class="description">(.*?)<\/p>/s))}
<rect x="${SPACE}" y="${CARD_TOP}" width="${WIDTH - 2 * SPACE}" height="${HEIGHT - CARD_TOP - SPACE}" rx="10" fill="${card}" stroke="${line}"/>
${sceneColumn(scene)}
${mapDrawing(scene)}
</svg>
`;
writeFileSync(join(outputFolder, "tour-viewer.svg"), drawing);
console.log(`tour-viewer.svg: ${WIDTH}x${HEIGHT}, ${Buffer.byteLength(drawing)} bytes`);
