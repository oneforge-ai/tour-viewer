import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WORD_LIMIT = 900;
const pageUrl = new URL("../keep-your-tours.html", import.meta.url);
const pageText = readFileSync(fileURLToPath(pageUrl), "utf8");
const insideOf = (tag) => pageText.split(`<${tag}>`)[1].split(`</${tag}>`)[0];
const links = [...pageText.matchAll(/\shref="([^"]*)"/g)].map((match) => match[1]);
const isRelative = (link) => !/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(link);

test("the page has no script", () => {
  assert.doesNotMatch(pageText, /<script|javascript:|<[^>]*\son[a-z]+\s*=/i);
});

test("the policy permits only the style of the page", () => {
  const hash = createHash("sha256").update(insideOf("style")).digest("base64");
  const policies = [...pageText.matchAll(/http-equiv="Content-Security-Policy" content="([^"]*)"/g)].map((match) => match[1]);
  assert.deepEqual(policies, [`default-src 'none'; style-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'`]);
});

test("the page loads no other file", () => {
  assert.doesNotMatch(pageText, /\ssrc(set)?\s*=|<link|@import|url\(|<iframe|<object|<embed|<form|http-equiv="refresh"/i);
});

test("the page has a title and a description for search pages", () => {
  const title = insideOf("title").trim();
  const description = /<meta name="description" content="([^"]*)">/.exec(pageText)?.[1].trim() ?? "";
  assert.ok(title.length >= 20 && title.length <= 80, `title: ${title.length} letters`);
  assert.ok(description.length >= 50 && description.length <= 160, `description: ${description.length} letters`);
  for (const text of [title, description]) assert.match(text, /This command is currently disabled/);
});

test(`the page has at most ${WORD_LIMIT} words`, () => {
  const words = `${insideOf("title")} ${insideOf("body")}`.replace(/<[^>]*>/g, " ").split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
  console.log(`${words.length} words`);
  assert.ok(words.length > 0 && words.length <= WORD_LIMIT, `${words.length} words`);
});

test("the test reads each link of the page", () => {
  assert.equal(links.length, pageText.match(/href/gi).length);
  assert.equal(links.length, pageText.match(/<a[\s>]/gi).length);
});

test("each relative link names a file that exists", () => {
  const relative = links.filter(isRelative);
  assert.ok(relative.includes("index.html"), "a link to the viewer");
  for (const link of relative) assert.ok(existsSync(fileURLToPath(new URL(link, pageUrl))), link);
});

test("each outside link is an https address of microsoft.com", () => {
  const outside = links.filter((link) => !isRelative(link));
  assert.ok(outside.length > 0, "a link to Microsoft");
  for (const link of outside) {
    const { protocol, hostname } = new URL(link, "https://no-host.invalid");
    assert.equal(protocol, "https:", link);
    assert.match(hostname, /(^|\.)microsoft\.com$/, link);
  }
});

test("the page gives the warning and not the registry steps", () => {
  assert.ok(pageText.includes("removes the protection that this security update provides"));
  assert.ok(pageText.includes("ask your IT administrator"));
  assert.doesNotMatch(pageText, /HKEY_|AllowUnsafe|regedit|DWORD/i);
});

test("the page says that the project is not affiliated with Microsoft", () => {
  assert.ok(insideOf("footer").includes("not affiliated with Microsoft"));
});
