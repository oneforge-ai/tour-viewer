import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, openAsBlob, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { changedWorkbook, partsOf, workbookWithPlaces, zipOf } from "./changes.mjs";

const RUNS = Number(process.env.RUNS ?? 1000);
const SEED = Number(process.env.SEED ?? 1);
const PROCESSES = Number(process.env.PROCESSES ?? 4);
const BROWSER = process.env.BROWSER ?? "";
const SEEDS_OF_ONE_START = 1_000_000;
const MOST_SECONDS = 10;
const MOST_MEGABYTES = 1000;
const LONGEST_WAIT = 60_000;
const RULES = ["answer", "time", "memory"];
const THIS_FILE = fileURLToPath(import.meta.url);
const PLACES_START = /async function savedPlacesFrom\([a-z, ]+\) \{/;
const TAGS_WITH_NO_END = new Set(["img", "br", "hr", "input", "meta", "link"]);
const WRONG_VALUE = /\bNaN\b|\bundefined\b|\[object /;

const pageUrl = new URL("../index.html", import.meta.url);
const script = readFileSync(pageUrl, "utf8").split("<script>")[1].split("</script>")[0];
if (!PLACES_START.test(script)) throw new Error("The page has no function for the saved places.");
const counter = { calls: 0 };
const { openTours, renderOpened, SENTENCES, EXAMPLE } = new Function("document", "counter", `${script.replace(PLACES_START, (start) => `${start} counter.calls += 1;`)}
return { openTours, renderOpened, SENTENCES, EXAMPLE };`)(undefined, counter);

const bases = { places: workbookWithPlaces(), example: partsOf(Buffer.from(EXAMPLE, "base64")) };
const markupOfBases = {};
for (const [name, parts] of Object.entries(bases)) markupOfBases[name] = renderOpened(await openTours(new Blob([zipOf(parts)])));

const seedOf = (index) => SEED * SEEDS_OF_ONE_START + index;

function tagFaultOf(markup) {
  const open = [];
  for (const [, end, name, own] of markup.matchAll(/<(\/?)([a-zA-Z][\w-]*)(?:\s(?:"[^"]*"|'[^']*'|[^"'<>])*?)?(\/?)>/g)) {
    if (end) {
      if (open.pop() !== name) return `the element ${name} ends at a wrong place`;
    } else if (!own && !TAGS_WITH_NO_END.has(name)) {
      open.push(name);
    }
  }
  return open.length ? `the element ${open.at(-1)} has no end` : "";
}

function faultOfAnswer(opened, run) {
  const markup = renderOpened(opened);
  if (run.harmless && markup !== markupOfBases[run.base]) return "a harmless change gives a different page";
  if (opened.shown === undefined) {
    if (opened.problem === SENTENCES.unknown) return "the message is not clear";
    return Object.values(SENTENCES).includes(opened.problem) ? "" : "the message is not known";
  }
  if (!markup.includes("<h2>")) return "the page shows no tour and no message";
  if (WRONG_VALUE.test(markup)) return "the page shows a value that is not a value";
  return tagFaultOf(markup);
}

const peakOfProcess = () => process.resourceUsage().maxRSS * 1024 / 1e6;

async function openAndMeasure(blob) {
  const callsBefore = counter.calls;
  const start = performance.now();
  const opened = await openTours(blob);
  return { opened, seconds: (performance.now() - start) / 1000, readsPlaces: counter.calls > callsBefore };
}

function answerRuns() {
  const before = peakOfProcess();
  process.on("message", async (index) => {
    const run = changedWorkbook(bases, seedOf(index));
    const { opened, seconds, readsPlaces } = await openAndMeasure(new Blob([run.bytes]));
    process.send({ index, seconds, readsPlaces, megabytes: peakOfProcess() - before, hasTour: opened.shown !== undefined, answer: faultOfAnswer(opened, run) });
  });
  process.send("ready");
}

async function answerAlone(path) {
  const blob = await openAsBlob(path);
  const before = peakOfProcess();
  const { seconds } = await openAndMeasure(blob);
  process.send({ seconds, megabytes: peakOfProcess() - before });
}

function nextMessage(child) {
  return new Promise((done) => {
    const finish = (message) => {
      clearTimeout(timer);
      child.off("message", finish);
      child.off("exit", stopped);
      done(message);
    };
    const stopped = () => finish(null);
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
    }, LONGEST_WAIT);
    child.on("message", finish);
    child.on("exit", stopped);
  });
}

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill();
  await once(child, "exit");
}

async function measuredAlone(index, folder) {
  const path = join(folder, `${index}.xlsx`);
  writeFileSync(path, changedWorkbook(bases, seedOf(index)).bytes);
  const child = fork(THIS_FILE, ["--alone", path]);
  const result = await nextMessage(child);
  await stop(child);
  rmSync(path);
  return result ?? { seconds: Infinity, megabytes: Infinity };
}

const isOverLimit = ({ seconds, megabytes }) => seconds > MOST_SECONDS || megabytes > MOST_MEGABYTES;

class Report {
  constructor() {
    this.runs = 0;
    this.withTour = 0;
    this.withPlaces = 0;
    this.mostSeconds = 0;
    this.mostMegabytes = 0;
    this.faults = { answer: 0, time: 0, memory: 0 };
  }

  add({ index, seconds, megabytes, hasTour, readsPlaces, answer }) {
    this.runs += 1;
    this.withTour += Number(hasTour);
    this.withPlaces += Number(readsPlaces);
    this.mostSeconds = Math.max(this.mostSeconds, seconds);
    this.mostMegabytes = Math.max(this.mostMegabytes, megabytes);
    if (answer) this.addFault("answer", index, answer);
    if (seconds > MOST_SECONDS) this.addFault("time", index, `${seconds.toFixed(1)} s`);
    if (megabytes > MOST_MEGABYTES) this.addFault("memory", index, `${megabytes.toFixed(0)} MB`);
  }

  addFault(rule, index, text) {
    this.faults[rule] += 1;
    const { base, changes } = changedWorkbook(bases, seedOf(index));
    console.log(`FAULT ${rule}, run ${index}: ${text}. Workbook ${base}: ${changes.join("; ")}`);
  }

  print() {
    console.log(`${BROWSER || "Node"}, seed ${SEED}: ${this.runs} changed workbooks, ${this.withTour} with a tour, ${this.withPlaces} that reach the code for the saved places`);
    console.log(`most time ${this.mostSeconds.toFixed(1)} s, most memory ${this.mostMegabytes.toFixed(0)} MB`);
    console.log(`faults: ${RULES.map((rule) => `${rule} ${this.faults[rule]}`).join(", ")}`);
  }

  isGood() {
    return this.runs === RUNS && RULES.every((rule) => this.faults[rule] === 0) && this.withPlaces > 0;
  }
}

async function runInNode(report, folder) {
  let next = 0;
  const lane = async () => {
    let child = null;
    while (next < RUNS) {
      const index = next;
      next += 1;
      if (!child) {
        child = fork(THIS_FILE, ["--runs"]);
        if (!await nextMessage(child)) throw new Error("The program for the runs did not start.");
      }
      child.send(index);
      const result = await nextMessage(child);
      if (!result || isOverLimit(result)) {
        await stop(child);
        child = null;
        const alone = await measuredAlone(index, folder);
        report.add({ index, hasTour: false, readsPlaces: false, answer: result ? "" : "the program stopped", ...result, ...alone });
      } else {
        report.add(result);
      }
    }
    if (child) await stop(child);
  };
  await Promise.all(Array.from({ length: PROCESSES }, lane));
}

function megabytesOfContainer() {
  const text = readFileSync("/sys/fs/cgroup/memory.stat", "utf8");
  return ["anon", "shmem"].reduce((sum, name) => sum + Number(new RegExp(`^${name} ([0-9]+)$`, "m").exec(text)[1]), 0) / 1e6;
}

function garbageCollector() {
  setFlagsFromString("--expose-gc");
  return runInNewContext("gc");
}

async function openInBrowser(browser, path, collectGarbage) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("crash", () => errors.push("the page stopped"));
  await page.goto(pageUrl.href);
  collectGarbage();
  const before = megabytesOfContainer();
  let peak = before;
  const timer = setInterval(() => {
    peak = Math.max(peak, megabytesOfContainer());
  }, 50);
  const start = performance.now();
  await page.locator("#file").setInputFiles(path);
  const hasAnswer = await page.waitForFunction(() => {
    const text = document.querySelector("#result").textContent;
    return text !== "" && !text.startsWith("The page reads the file.");
  }, null, { timeout: LONGEST_WAIT, polling: 20 }).then(() => true, () => false);
  const seconds = hasAnswer ? (performance.now() - start) / 1000 : Infinity;
  clearInterval(timer);
  return { page, errors, seconds, megabytes: peak - before };
}

const showsMarkup = (page, markup) => page.evaluate((text) => {
  const expected = document.createElement("div");
  expected.innerHTML = text;
  return expected.innerHTML === document.querySelector("#result").innerHTML;
}, markup);

async function runInBrowser(report, folder) {
  const type = (await import("playwright-core"))[BROWSER];
  const collectGarbage = garbageCollector();
  const launch = () => type.launch(BROWSER === "chromium" ? { channel: "chromium" } : {});
  let browser = await launch();
  console.log(`${BROWSER} ${browser.version()}`);
  for (let index = 0; index < RUNS; index += 1) {
    const run = changedWorkbook(bases, seedOf(index));
    const path = join(folder, "changed.xlsx");
    writeFileSync(path, run.bytes);
    let result = await openInBrowser(browser, path, collectGarbage);
    if (isOverLimit(result)) {
      await browser.close();
      browser = await launch();
      result = await openInBrowser(browser, path, collectGarbage);
    }
    const { page, errors, seconds, megabytes } = result;
    const { opened, readsPlaces } = await openAndMeasure(new Blob([run.bytes]));
    const isSame = seconds < Infinity && errors.length === 0 && await showsMarkup(page, renderOpened(opened));
    const answer = errors[0] ?? (faultOfAnswer(opened, run) || (isSame ? "" : "the browser shows a different page than Node"));
    report.add({ index, seconds, megabytes, readsPlaces, hasTour: opened.shown !== undefined, answer });
    await page.close();
  }
  await browser.close();
}

if (process.argv[2] === "--runs") {
  answerRuns();
} else if (process.argv[2] === "--alone") {
  await answerAlone(process.argv[3]);
} else {
  const folder = mkdtempSync(join(tmpdir(), "changed-"));
  const report = new Report();
  await (BROWSER ? runInBrowser : runInNode)(report, folder);
  rmSync(folder, { recursive: true });
  report.print();
  process.exitCode = report.isGood() ? 0 : 1;
}
