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
  const boxes = [...section.querySelectorAll(".wmt-export input[type=checkbox]")];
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

const backupText = (extra = {}) =>
  JSON.stringify({
    app: "wikimasters-tools",
    format: 1,
    exportedAt: 1,
    prices: [
      { id: "k1", averages: { R: 1 }, fetchedAt: 50, title: "Carte 1", rarity: "R" },
      { id: "k3", averages: { R: 30 }, fetchedAt: 300, title: "Carte 3", rarity: "R" },
      { id: "bad", averages: { R: -1 }, fetchedAt: 300 },
    ],
    ...extra,
  });

const pickFile = async (w, doc, text) => {
  const input = doc.querySelector('[data-section="data"] input[type=file]');
  Object.defineProperty(input, "files", { value: [new w.File([text], "backup.json")], configurable: true });
  input.dispatchEvent(new w.Event("change", { bubbles: true }));
};

const storedPrices = async (w) => Object.fromEntries((await w.WMT.store.loadAll("prices")).map((r) => [r.id, r.fetchedAt]));

test("a file that is not a backup shows a message and writes nothing", async () => {
  const { w, doc } = await seeded();
  let reloads = 0;
  w.WMT.data.reload = () => (reloads += 1);
  for (const text of ["not json", JSON.stringify({ app: "other", format: 1, prices: [] }), JSON.stringify({ app: "wikimasters-tools", format: 2, prices: [] })]) {
    const result = await w.WMT.data.importBackup(text, { collection: true, settings: true });
    assert.strictEqual(result.ok, false);
    assert.ok(result.error);
  }
  click(w, doc.querySelector("[data-wmt-nav]"));
  await pickFile(w, doc, "not json");
  await until(() => /pas un JSON valide/.test(doc.querySelector('[data-section="data"]').textContent));
  assert.deepStrictEqual(await storedPrices(w), { k1: 100, k2: 200 });
  assert.strictEqual(reloads, 0);
});

test("choosing a valid file previews the merge and writes nothing until confirmed", async () => {
  const { w, doc } = await seeded();
  let reloads = 0;
  w.WMT.data.reload = () => (reloads += 1);
  click(w, doc.querySelector("[data-wmt-nav]"));
  await pickFile(w, doc, backupText());
  const section = doc.querySelector('[data-section="data"]');
  await until(() => /3 prix dans le fichier : 1 nouveaux, 0 plus récents, 1 ignorés car plus anciens, 1 invalides/.test(section.textContent));
  assert.deepStrictEqual(await storedPrices(w), { k1: 100, k2: 200 });
  assert.strictEqual(reloads, 0);

  [...section.querySelectorAll("button")].find((b) => b.textContent === "Importer").click();
  await until(() => reloads === 1);
  assert.deepStrictEqual(await storedPrices(w), { k1: 100, k2: 200, k3: 300 });
});

test("the collection is replaced only by a newer snapshot and settings only when ticked", async () => {
  const { w, doc } = await seeded();
  w.WMT.data.reload = () => {};
  const collection = { cards: [{ cardId: "k9", title: "Neuf", rarity: "C", copies: [], tags: [] }], meta: { rarities: {}, tagMeta: {}, tagOptions: [], savedAt: Date.now() + 3600000 } };
  const settings = { prefs: { autoMarket: true, autoGlobal: false, rememberFilters: true } };

  await w.WMT.data.importBackup(backupText({ collection: { ...collection, meta: { ...collection.meta, savedAt: 0 } }, settings }), { collection: true, settings: false });
  assert.deepStrictEqual((await w.WMT.store.loadAll("cards")).map((c) => c.cardId).sort(), ["k1", "k2"]);
  assert.strictEqual((await w.WMT.store.get("prefs")).autoMarket, false);

  await w.WMT.data.importBackup(backupText({ collection, settings }), { collection: true, settings: true });
  assert.deepStrictEqual((await w.WMT.store.loadAll("cards")).map((c) => c.cardId), ["k9"]);
  assert.strictEqual((await w.WMT.store.get("collection-meta")).savedAt, collection.meta.savedAt);
  assert.strictEqual((await w.WMT.store.get("prefs")).autoMarket, true);
  assert.ok(doc);
});

test("a backup without prices imports its settings and reloads", async () => {
  const { w } = await seeded();
  let reloads = 0;
  w.WMT.data.reload = () => (reloads += 1);
  const result = await w.WMT.data.importBackup(JSON.stringify({ app: "wikimasters-tools", format: 1, prices: [], settings: { sale: { amount: 7, duration: 10, visible: true } } }), { collection: false, settings: true });
  assert.strictEqual(result.ok, true);
  assert.strictEqual((await w.WMT.store.get("sale")).amount, 7);
  assert.deepStrictEqual(await storedPrices(w), { k1: 100, k2: 200 });
  assert.strictEqual(reloads, 1);
});

const sectionOf = (doc, key) => doc.querySelector(`[data-section="${key}"]`);
const buttonOf = (section, label) => [...section.querySelectorAll("button")].find((b) => b.textContent === label);

test("the settings section reads and writes the existing settings", async () => {
  const { w, doc } = await seeded();
  click(w, doc.querySelector("[data-wmt-nav]"));
  const section = sectionOf(doc, "settings");
  const boxes = [...section.querySelectorAll("input[type=checkbox]")];
  assert.deepStrictEqual(boxes.slice(0, 3).map((b) => b.checked), [false, true, false]);
  boxes[0].checked = true;
  boxes[0].dispatchEvent(new w.Event("change", { bubbles: true }));
  assert.strictEqual(w.WMT.prefs.get("autoMarket"), true);
  assert.strictEqual((await w.WMT.store.get("prefs")).autoMarket, true);

  const amount = section.querySelector("input[type=number]");
  assert.strictEqual(amount.value, "25");
  amount.value = "40";
  amount.dispatchEvent(new w.Event("input", { bubbles: true }));
  assert.strictEqual(w.WMT.sale.get().amount, 40);
  assert.ok(section.querySelector("select").options.length > 1);
});

test("clearing the price cache asks for a confirmation that states the count, then keeps the rest", async () => {
  const { w, doc } = await seeded();
  click(w, doc.querySelector("[data-wmt-nav]"));
  const section = sectionOf(doc, "settings");
  buttonOf(section, "Vider le cache des prix").click();
  assert.match(section.textContent, /Supprimer 2 prix du cache/);
  buttonOf(section, "Annuler").click();
  assert.strictEqual(Object.keys(w.WMT.prices.all()).length, 2);

  buttonOf(section, "Vider le cache des prix").click();
  buttonOf(section, "Confirmer").click();
  await until(() => Object.keys(w.WMT.prices.all()).length === 0);
  assert.strictEqual((await w.WMT.store.loadAll("prices")).length, 0);
  assert.strictEqual((await w.WMT.store.loadAll("cards")).length, 2);
  assert.strictEqual((await w.WMT.store.get("prefs")).autoGlobal, true);
  assert.match(sectionOf(doc, "data").textContent, /0 prix en cache/);
});

test("the settings section opens the estimate panel for the request pace", async () => {
  const { w, doc } = await seeded();
  click(w, doc.querySelector("[data-wmt-nav]"));
  buttonOf(sectionOf(doc, "settings"), "Ouvrir le panneau d'estimation").click();
  assert.strictEqual(doc.querySelector(".wmt-panel").dataset.open, "true");
});

test("the features list names every feature of the French README", async () => {
  const { w, doc } = await seeded();
  click(w, doc.querySelector("[data-wmt-nav]"));
  const readme = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "README.fr.md"), "utf8");
  const features = readme.split("## Fonctions")[1].split("\n## ")[0];
  const leads = [...features.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]);
  assert.ok(leads.length >= 8);
  const text = sectionOf(doc, "features").textContent;
  for (const lead of leads) assert.ok(text.toLowerCase().includes(lead.toLowerCase()), lead);
});

const importBtnOf = (doc) => buttonOf(sectionOf(doc, "data"), "Importer");

test("the merge is planned again at confirmation, so a price refreshed in between is not overwritten", async () => {
  const { w, doc } = await seeded();
  w.WMT.data.reload = () => {};
  click(w, doc.querySelector("[data-wmt-nav]"));
  await pickFile(w, doc, backupText());
  await until(() => !importBtnOf(doc).closest(".wmt-import-options").hidden);
  await w.WMT.prices.merge([{ id: "k3", averages: { R: 99 }, fetchedAt: 999 }]);
  importBtnOf(doc).click();
  await sleep(100);
  assert.deepStrictEqual(await storedPrices(w), { k1: 100, k2: 200, k3: 999 });
});

test("an oversized file is refused before it is read", async () => {
  const { w, doc } = await seeded();
  click(w, doc.querySelector("[data-wmt-nav]"));
  let reads = 0;
  w.WMT.data.readFile = async () => (reads += 1, "{}");
  const input = doc.querySelector('[data-section="data"] input[type=file]');
  Object.defineProperty(input, "files", { value: [{ size: 50 * 1024 * 1024, name: "big.json" }], configurable: true });
  input.dispatchEvent(new w.Event("change", { bubbles: true }));
  await until(() => /trop volumineux/.test(sectionOf(doc, "data").textContent));
  assert.strictEqual(reads, 0);
});

test("malformed cards, snapshot dates and settings from a file never reach the storage", async () => {
  const { w } = await seeded();
  w.WMT.data.reload = () => {};
  const future = Date.now() + 10 * 86400000;
  const good = { cardId: "k9", title: "Neuf", rarity: "C", copies: [], tags: [] };
  const meta = { rarities: {}, tagMeta: {}, tagOptions: [], savedAt: Date.now() + 3600000 };
  await w.WMT.data.importBackup(backupText({ collection: { cards: [good, { cardId: "bad" }], meta }, settings: { "rate-setting": { manual: 1e12 }, filters: { rarities: "R" } } }), { collection: true, settings: true });
  assert.deepStrictEqual((await w.WMT.store.loadAll("cards")).map((c) => c.cardId), ["k9"]);
  assert.strictEqual((await w.WMT.store.get("rate-setting")).manual, 10000);
  assert.strictEqual(await w.WMT.store.get("filters"), undefined);
  await w.WMT.data.importBackup(backupText({ collection: { cards: [{ ...good, cardId: "k10" }], meta: { ...meta, savedAt: future } } }), { collection: true, settings: false });
  assert.deepStrictEqual((await w.WMT.store.loadAll("cards")).map((c) => c.cardId), ["k9"]);
});

test("a storage failure during the import is reported and the button works again", async () => {
  const { w, doc } = await seeded();
  let reloads = 0;
  w.WMT.data.reload = () => (reloads += 1);
  click(w, doc.querySelector("[data-wmt-nav]"));
  await pickFile(w, doc, backupText());
  await until(() => !importBtnOf(doc).closest(".wmt-import-options").hidden);
  w.WMT.store.putMany = async () => {
    throw new Error("quota");
  };
  importBtnOf(doc).click();
  await until(() => /Échec de l'import/.test(sectionOf(doc, "data").textContent));
  assert.strictEqual(importBtnOf(doc).disabled, false);
  assert.strictEqual(reloads, 0);
});

test("only the last chosen file is previewed, even when an earlier read finishes later", async () => {
  const { w, doc } = await seeded();
  click(w, doc.querySelector("[data-wmt-nav]"));
  const slow = backupText();
  const fast = JSON.stringify({ app: "wikimasters-tools", format: 1, prices: [] });
  let releaseSlow;
  const reads = [new Promise((resolve) => (releaseSlow = () => resolve(slow))), Promise.resolve(fast)];
  w.WMT.data.readFile = () => reads.shift();
  const input = doc.querySelector('[data-section="data"] input[type=file]');
  Object.defineProperty(input, "files", { value: [{ size: 10, name: "a.json" }], configurable: true });
  input.dispatchEvent(new w.Event("change", { bubbles: true }));
  input.dispatchEvent(new w.Event("change", { bubbles: true }));
  await until(() => /0 prix dans le fichier/.test(sectionOf(doc, "data").textContent));
  releaseSlow();
  await sleep(50);
  assert.match(sectionOf(doc, "data").textContent, /0 prix dans le fichier/);
});

test("a file that cannot be read shows a message", async () => {
  const { w, doc } = await seeded();
  click(w, doc.querySelector("[data-wmt-nav]"));
  w.WMT.data.readFile = async () => {
    throw new Error("disk");
  };
  const input = doc.querySelector('[data-section="data"] input[type=file]');
  Object.defineProperty(input, "files", { value: [{ size: 10, name: "a.json" }], configurable: true });
  input.dispatchEvent(new w.Event("change", { bubbles: true }));
  await until(() => /Lecture du fichier impossible/.test(sectionOf(doc, "data").textContent));
});
