import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium, firefox, webkit } from "playwright-core";
import { sceneWith } from "./hostile-workbooks.mjs";
import { blobOf, tourXml } from "./workbooks.mjs";

const pageUrl = new URL("../index.html", import.meta.url).href;
const folder = mkdtempSync(join(tmpdir(), "events-"));
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function savedFile(name, content) {
  const path = join(folder, name);
  writeFileSync(path, content);
  return path;
}

const workbookFile = async (name, tour) => savedFile(name, Buffer.from(await blobOf(["customXml/item1.xml", tourXml(tour, sceneWith(""))]).arrayBuffer()));
const nameInInput = (page) => page.evaluate(() => document.querySelector("#file").files[0]?.name ?? "");
const headingsOf = (page) => page.locator("#result h2").allTextContents();
const waitForHeading = (page, text) => page.locator("#result h2", { hasText: text }).waitFor({ timeout: 10_000 });

async function dragFirstPictureWithTheMouse(page) {
  const picture = page.locator(".scenes img").first();
  await picture.scrollIntoViewIfNeeded();
  const box = await picture.boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const session = await page.context().newCDPSession(page);
  const mouse = (type, step) => Promise.race([
    session.send("Input.dispatchMouseEvent", { type, x: x + step * 10, y: y + step * 5, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 }),
    page.waitForTimeout(500),
  ]);
  await mouse("mousePressed", 0);
  for (const step of [1, 2, 3, 4, 5, 6, 7, 8]) await mouse("mouseMoved", step);
  await mouse("mouseReleased", 8);
}

const dragFirstPictureWithEvents = (page) => page.evaluate(() => {
  const data = new DataTransfer();
  data.items.add(new File(["picture"], "picture.png", { type: "image/png" }));
  const send = (target, kind) => target.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: data }));
  send(document.querySelector(".scenes img"), "dragstart");
  send(document.body, "dragover");
  send(document.body, "drop");
});

test("the machine has no network", () => {
  assert.deepEqual(Object.keys(networkInterfaces()).filter((name) => name !== "lo"), []);
});

for (const [type, options] of [[chromium, { channel: "chromium" }], [firefox, {}], [webkit, {}]]) {
  const name = type.name();
  let browser;
  before(async () => {
    browser = await type.launch(options);
    console.log(`${name} ${browser.version()}`);
  });
  after(() => browser?.close());

  const withPage = (use) => async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      const page = await context.newPage();
      await page.goto(pageUrl);
      await use(page);
    } finally {
      await context.close();
    }
  };

  test(`${name}: a drag of a picture inside the page keeps the tours, and a file from outside still opens`, withPage(async (page) => {
    await page.evaluate(() => {
      globalThis.dropped = [];
      document.addEventListener("drop", (event) => globalThis.dropped.push(event.dataTransfer.files.length), true);
    });
    await page.locator("#example").click();
    await waitForHeading(page, "Ten large cities");
    await (type === chromium ? dragFirstPictureWithTheMouse : dragFirstPictureWithEvents)(page);
    await page.waitForFunction(() => globalThis.dropped.length === 1);
    assert.deepEqual(await page.evaluate(() => globalThis.dropped), [1], "the drop holds the picture as a file");
    await page.waitForTimeout(500);
    assert.deepEqual(await headingsOf(page), ["Ten large cities of the world"]);

    await page.locator(".drop").drop({ files: await workbookFile("Sales.xlsx", "Tour of the sales") });
    await waitForHeading(page, "Tour of the sales");
    await page.locator("#file").setInputFiles(await workbookFile("Stores.xlsx", "Tour of the stores"));
    await waitForHeading(page, "Tour of the stores");
    await page.locator(".drop").drop({ files: savedFile("picture.png", Buffer.from(PNG, "base64")) });
    await page.getByText("This is not an .xlsx file.").waitFor({ timeout: 10_000 });
  }));

  test(`${name}: the page names the file that it shows, also after the user cancels a selection`, withPage(async (page) => {
    const shownFile = () => page.locator("#opened .file").textContent();
    await page.locator("#file").setInputFiles(await workbookFile("Sales.xlsx", "Tour of the sales"));
    await waitForHeading(page, "Tour of the sales");
    await Promise.all([page.waitForEvent("filechooser"), page.locator("#file").click()]);
    await page.locator("#file").dispatchEvent("cancel");
    assert.deepEqual(await headingsOf(page), ["Tour of the sales"]);
    assert.equal(await shownFile(), "File: Sales.xlsx");
    assert.equal(await nameInInput(page), "Sales.xlsx");
    await Promise.all([page.waitForEvent("filechooser").then((chooser) => chooser.setFiles(savedFile("Sales.xlsx", "changed"))), page.locator("#file").click()]);
    await page.getByText("This is not an .xlsx file.").waitFor({ timeout: 10_000 });
    assert.equal(await nameInInput(page), "Sales.xlsx");

    await page.locator(".drop").drop({ files: await workbookFile("Sales <b>&amp; stores.xlsx", "Tour of the stores") });
    await waitForHeading(page, "Tour of the stores");
    assert.equal(await shownFile(), "File: Sales <b>&amp; stores.xlsx");
    assert.equal(await nameInInput(page), "");
    await page.locator("#file").setInputFiles(savedFile("notes.txt", "no workbook"));
    await page.getByText("This is not an .xlsx file.").waitFor({ timeout: 10_000 });
    assert.equal(await shownFile(), "File: notes.txt");
    await page.setViewportSize({ width: 360, height: 800 });
    await page.locator("#file").setInputFiles(await workbookFile(`${"Sales".repeat(30)}.xlsx`, "Tour of a long name"));
    await waitForHeading(page, "Tour of a long name");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
    await page.locator("#example").click();
    await waitForHeading(page, "Ten large cities");
    assert.equal(await page.locator("#opened .file").count(), 0);
    await page.getByText("This is an example.").waitFor({ timeout: 10_000 });
  }));

  test(`${name}: a drop of two files shows the first one, and says so`, withPage(async (page) => {
    const oneFile = page.getByText("This page opens one file at a time. It opened only the first one.");
    const books = [await workbookFile("A.xlsx", "Tour of A"), await workbookFile("B.xlsx", "Tour of B")];
    await page.locator(".drop").drop({ files: books[1] });
    await waitForHeading(page, "Tour of B");
    assert.equal(await oneFile.count(), 0);
    await page.locator(".drop").drop({ files: books });
    await waitForHeading(page, "Tour of A");
    assert.deepEqual(await headingsOf(page), ["Tour of A"]);
    assert.equal(await page.locator("#opened .file").textContent(), "File: A.xlsx");
    assert.equal(await oneFile.count(), 1);
    await page.locator(".drop").drop({ files: [savedFile("notes.txt", "no workbook"), ...books] });
    await page.getByText("This is not an .xlsx file.").waitFor({ timeout: 10_000 });
    assert.equal(await oneFile.count(), 1);
    await page.locator("#file").setInputFiles(books[1]);
    await waitForHeading(page, "Tour of B");
    assert.equal(await oneFile.count(), 0);
  }));
}
