import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const STEPS_PER_DEGREE = 100;

const SOURCES = [
  { key: "land", file: "ne_110m_land.geojson", sha256: "9e0729ee253ca7d7a5c4ae9395fb1902264c5377c52e224d13dd85010e2835d9" },
  { key: "countries", file: "ne_110m_admin_0_boundary_lines_land.geojson", sha256: "d42479fd79552cca4eec7f85fcdca717a790d29ff06be7676f1af0568c6d3f7c" },
  { key: "states", file: "ne_110m_admin_1_states_provinces_lines.geojson", sha256: "f204e94d5c4d16c6ce4b59ecb50e264bd95c22b9138d8a994c010c222e186aad" },
];

const LINES_OF_GEOMETRY = {
  LineString: (coordinates) => [coordinates],
  MultiLineString: (coordinates) => coordinates,
  Polygon: (coordinates) => coordinates,
  MultiPolygon: (coordinates) => coordinates.flat(),
};

function readSource(folder, source) {
  const bytes = readFileSync(join(folder, source.file));
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (sha256 !== source.sha256) throw new Error(`${source.file} has the sha256 ${sha256}, not ${source.sha256}`);
  return JSON.parse(bytes.toString("utf8"));
}

function shortLine(points) {
  const steps = points.map((point) => point.slice(0, 2).map((degrees) => Math.round(degrees * STEPS_PER_DEGREE)));
  const numbers = steps.flatMap(([x, y], index) => {
    const [previousX, previousY] = steps[index - 1] ?? [0, 0];
    return index > 0 && x === previousX && y === previousY ? [] : [x - previousX, y - previousY];
  });
  return numbers.join(" ").replaceAll(" -", "-");
}

function shortOutline(collection) {
  const lines = collection.features.flatMap(({ geometry }) => LINES_OF_GEOMETRY[geometry.type](geometry.coordinates));
  return lines.map(shortLine).join("|");
}

const [folder] = process.argv.slice(2);
if (!folder) throw new Error("Give the folder of the source files");
const outlines = SOURCES.map((source) => `  ${source.key}: "${shortOutline(readSource(folder, source))}",`);
console.log(["const OUTLINES = {", ...outlines, "};"].join("\n"));
