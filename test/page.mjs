import assert from "node:assert/strict";
import { resolveObjectURL } from "node:buffer";
import { readFileSync } from "node:fs";

const pageText = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const insideOf = (tag) => pageText.split(`<${tag}>`)[1].split(`</${tag}>`)[0];
const policy = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(pageText)[1];

export async function waitFor(condition) {
  for (let turn = 0; turn < 500 && !condition(); turn += 1) await new Promise((done) => setTimeout(done, 10));
  assert.ok(condition(), String(condition));
}

export function openPage() {
  const listeners = new Map();
  const saved = [];
  const elementOf = (name) => ({ innerHTML: "", files: [], addEventListener: (event, use) => listeners.set(`${name} ${event}`, use) });
  const elements = {
    "#result": elementOf("result"),
    "#file": elementOf("file"),
    style: { textContent: insideOf("style") },
    "meta[http-equiv]": { content: policy },
  };
  const createElement = () => ({ click() { saved.push({ name: this.download, blob: resolveObjectURL(this.href) }); } });
  new Function("document", insideOf("script"))({ querySelector: (name) => elements[name], createElement, addEventListener: () => {} });
  const shown = () => elements["#result"].innerHTML;
  return {
    saved,
    shown,
    clickAt: (id) => listeners.get("result click")({ target: { id } }),
    open: async (file) => {
      elements["#file"].files = [file];
      listeners.get("file change")();
      await waitFor(() => !shown().includes("The page reads the file."));
    },
  };
}
