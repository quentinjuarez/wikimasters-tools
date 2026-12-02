const { test, after } = require("node:test");
const assert = require("node:assert");
const { IDBFactory } = require("fake-indexeddb");
const { CARDS, SIDEBAR, closeAll, createPage, seed, sleep, until } = require("./helpers.js");

after(closeAll);

const click = (w, node) => {
  const event = new w.MouseEvent("click", { bubbles: true, cancelable: true });
  node.dispatchEvent(event);
  return event;
};

async function setup() {
  const page = createPage([], { html: SIDEBAR + CARDS });
  const doc = page.w.document;
  await until(() => doc.querySelector("nav [data-wmt-nav]"));
  return { ...page, doc };
}

test("the sidebar gets one item that survives the site re-rendering its navigation", async () => {
  const { w, doc } = await setup();
  assert.strictEqual(doc.querySelectorAll("[data-wmt-nav]").length, 1);
  assert.match(doc.querySelector("[data-wmt-nav]").textContent, /Prix et données/);
  assert.strictEqual(doc.querySelector("[data-wmt-nav]").className, doc.querySelector("nav a").className);

  const svg = doc.querySelector("[data-wmt-nav] svg");
  assert.strictEqual(svg.getAttribute("class"), "lucide");
  assert.strictEqual(svg.querySelectorAll("path").length, 3);

  doc.querySelector("[data-wmt-nav]").remove();
  doc.querySelector("nav").append(doc.createElement("span"));
  await until(() => doc.querySelector("[data-wmt-nav]"));
  doc.querySelector("nav").append(doc.createElement("span"));
  await sleep(60);
  assert.strictEqual(doc.querySelectorAll("[data-wmt-nav]").length, 1);
  assert.ok(w.WMT.data);
});

test("clicking the item opens the page without navigating, and it shows the three sections", async () => {
  const { w, doc } = await setup();
  const item = doc.querySelector("[data-wmt-nav]");
  assert.strictEqual(w.WMT.data.isOpen(), false);
  const event = click(w, item);
  assert.strictEqual(event.defaultPrevented, true);
  assert.strictEqual(w.WMT.data.isOpen(), true);
  assert.strictEqual(item.getAttribute("aria-current"), "page");
  const page = doc.querySelector(".wmt-page");
  assert.ok(page && !page.hidden);
  assert.deepStrictEqual([...page.querySelectorAll("section[data-section] > h2")].map((h) => h.textContent), ["Données", "Réglages", "Fonctionnalités"]);
  assert.deepStrictEqual(Object.keys(w.WMT.data.sections), ["data", "settings", "features"]);
});

test("another sidebar link, Escape and the close button each close the page", async () => {
  const { w, doc } = await setup();
  const open = () => click(w, doc.querySelector("[data-wmt-nav]"));

  open();
  const other = doc.querySelector("nav a:not([data-wmt-nav])");
  other.addEventListener("click", (event) => event.preventDefault());
  click(w, other);
  assert.strictEqual(w.WMT.data.isOpen(), false);
  assert.strictEqual(doc.querySelector("[data-wmt-nav]").hasAttribute("aria-current"), false);

  open();
  doc.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.strictEqual(w.WMT.data.isOpen(), false);

  open();
  doc.querySelector(".wmt-page .wmt-close").click();
  assert.strictEqual(w.WMT.data.isOpen(), false);
  assert.ok(doc.querySelector(".wmt-page").hidden);
});

const cards = [1, 2].map((n) => ({ cardId: `k${n}`, title: `Carte ${n}`, rarity: "R", copies: [{ id: `o${n}`, starred: false }], tags: [] }));
const prices = { k1: { averages: { R: 10 }, fetchedAt: 100, title: "Carte 1", rarity: "R" }, k2: { averages: { R: 20 }, fetchedAt: 200, title: "Carte 2", rarity: "R" } };

async function seeded() {
  const idb = new IDBFactory();
  const seeder = createPage([], { idb });
  await sleep(50);
  await seed(seeder.w, { cards, rarities: { R: { serverCount: 2, loaded: 2, syncedAt: 1 } }, prices });
  await seeder.w.WMT.store.set("prefs", { autoMarket: false, autoGlobal: true, rememberFilters: false });
  await seeder.w.WMT.store.set("sale", { amount: 25, duration: 10, visible: true });
  const page = createPage([], { html: SIDEBAR + CARDS, idb });
  await until(() => page.w.document.querySelector("[data-wmt-nav]"));
  await sleep(100);
  const files = [];
  page.w.WMT.data.download = (name, text) => files.push({ name, backup: JSON.parse(text) });
  return { ...page, files, doc: page.w.document };
}

test("export carries every cached price and only the parts that were asked for", async () => {
  const { w, files } = await seeded();
  const built = await w.WMT.data.exportBackup({ collection: false, settings: false });
  assert.strictEqual(built.prices.length, 2);
  assert.ok(!("collection" in built) && !("settings" in built));
  assert.match(files[0].name, /^wikimasters-tools-backup-\d{4}-\d{2}-\d{2}\.json$/);
  assert.deepStrictEqual(files[0].backup.prices.map((p) => p.id).sort(), ["k1", "k2"]);

  const full = await w.WMT.data.exportBackup({ collection: true, settings: true });
  assert.deepStrictEqual(full.collection.cards.map((c) => c.cardId).sort(), ["k1", "k2"]);
  assert.ok(full.collection.meta.rarities.R);
  assert.deepStrictEqual(Object.keys(full.settings).sort(), ["prefs", "sale"]);
  assert.strictEqual(full.settings.sale.amount, 25);
});

test("export with an empty cache still produces a valid file with no price", async () => {
  const { w, doc } = await setup();
  const files = [];
  w.WMT.data.download = (name, text) => files.push(JSON.parse(text));
  click(w, doc.querySelector("[data-wmt-nav]"));
  assert.match(doc.querySelector('[data-section="data"]').textContent, /0 prix en cache/);
  const built = await w.WMT.data.exportBackup({ collection: false, settings: false });
  assert.strictEqual(built.prices.length, 0);
  assert.strictEqual(files.length, 1);
});

test("the export block shows the counts and honours its checkboxes", async () => {
  const { w, doc, files } = await seeded();
  click(w, doc.querySelector("[data-wmt-nav]"));
  const section = doc.querySelector('[data-section="data"]');
  assert.match(section.textContent, /2 prix en cache/);
  assert.match(section.textContent, /collection \(2 cartes\)/i);
  const exportBtn = [...section.querySelectorAll("button")].find((b) => b.textContent === "Exporter");
  const boxes = [...section.querySelectorAll("input[type=checkbox]")];
  assert.deepStrictEqual(boxes.map((b) => b.checked), [true, true]);
  boxes[1].checked = false;
  exportBtn.click();
  await until(() => files.length === 1);
  assert.ok(files[0].backup.collection);
  assert.ok(!("settings" in files[0].backup));
});

test("the default download hands a JSON blob to an anchor with the file name", async () => {
  const { w } = await setup();
  const seen = [];
  w.URL.createObjectURL = (blob) => (seen.push(blob), "blob:x");
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () {
    seen.push(this.download);
  };
  w.WMT.data.download("a.json", "{}");
  assert.strictEqual(seen[0].type, "application/json");
  assert.strictEqual(seen[1], "a.json");
});
