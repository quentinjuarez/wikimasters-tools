const test = require("node:test");
const assert = require("node:assert");
const backup = require("../src/backup.js");

const entry = (fetchedAt, averages = { R: 5 }) => ({ averages, fetchedAt, title: "A", rarity: "R" });

test("file name carries the local date", () => {
  assert.strictEqual(backup.fileName(new Date(2026, 11, 2).getTime()), "wikimasters-tools-backup-2026-12-02.json");
});

test("build exports prices as an array and omits the parts that were not asked for", () => {
  const built = backup.build({ prices: { c1: entry(10) }, collection: null, settings: null, extensionVersion: "1.1.0", now: 5 });
  assert.strictEqual(built.app, "wikimasters-tools");
  assert.strictEqual(built.format, 1);
  assert.strictEqual(built.exportedAt, 5);
  assert.strictEqual(built.extensionVersion, "1.1.0");
  assert.deepStrictEqual(built.prices, [{ id: "c1", averages: { R: 5 }, fetchedAt: 10, title: "A", rarity: "R" }]);
  assert.ok(!("collection" in built));
  assert.ok(!("settings" in built));
});

test("build keeps the collection and the settings when given", () => {
  const collection = { cards: [{ cardId: "c1" }], meta: { savedAt: 1 } };
  const settings = { prefs: { autoMarket: true } };
  const built = backup.build({ prices: {}, collection, settings, extensionVersion: "1.1.0", now: 5 });
  assert.deepStrictEqual(built.collection, collection);
  assert.deepStrictEqual(built.settings, settings);
  assert.deepStrictEqual(built.prices, []);
});

test("parse rejects anything that is not a backup of this extension, with a message", () => {
  const bad = ["not json", JSON.stringify({ app: "other", format: 1, prices: [] }), JSON.stringify({ app: "wikimasters-tools", format: 2, prices: [] }), JSON.stringify({ app: "wikimasters-tools", format: 1 }), "null"];
  for (const text of bad) {
    const result = backup.parse(text);
    assert.strictEqual(result.ok, false, text);
    assert.ok(result.error.length > 0, text);
  }
  const good = backup.parse(JSON.stringify({ app: "wikimasters-tools", format: 1, prices: [] }));
  assert.strictEqual(good.ok, true);
  assert.deepStrictEqual(good.backup.prices, []);
});

test("plan keeps the freshest price, counts what it adds, updates, skips and rejects", () => {
  const current = { c1: entry(100), c3: entry(100) };
  const incoming = {
    prices: [
      { id: "c1", ...entry(50) },
      { id: "c2", ...entry(1) },
      { id: "c3", ...entry(200, { R: 9 }) },
      { ...entry(1) },
      { id: "n", ...entry(1, { R: NaN }) },
      { id: "m", ...entry(1, { R: -1 }) },
      { id: "x", ...entry(1, { X: 1 }) },
      { id: "t", averages: { R: 1 } },
    ],
  };
  const result = backup.plan(incoming, current);
  assert.deepStrictEqual({ added: result.added, updated: result.updated, stale: result.stale, invalid: result.invalid }, { added: 1, updated: 1, stale: 1, invalid: 5 });
  assert.deepStrictEqual(result.records.map((record) => record.id).sort(), ["c2", "c3"]);
});

test("plan accepts an entry without sales and an empty backup", () => {
  assert.strictEqual(backup.plan({ prices: [{ id: "c9", ...entry(1, {}) }] }, {}).added, 1);
  assert.deepStrictEqual(backup.plan({ prices: [] }, { c1: entry(1) }), { records: [], added: 0, updated: 0, stale: 0, invalid: 0 });
});

test("plan rejects records that could poison the cache or the prototype", () => {
  const now = 1000000000000;
  const base = { averages: { R: 5 }, fetchedAt: now - 10, title: "A", rarity: "R" };
  const incoming = {
    prices: [
      { id: "ok", ...base },
      { id: "t", ...base, title: 5 },
      { id: "r", ...base, rarity: "ZZ" },
      { id: "f", ...base, fetchedAt: now + 3 * 86400000 },
      { ...base, id: "__proto__" },
      { id: "big", ...base, averages: { R: 1e12 } },
    ],
  };
  const result = backup.plan(incoming, {}, now);
  assert.deepStrictEqual({ added: result.added, invalid: result.invalid }, { added: 1, invalid: 5 });
  assert.strictEqual(backup.plan({ prices: [{ id: "constructor", ...base }] }, {}, now).added, 1);
});

test("sanitizeCollection rebuilds valid cards, drops malformed ones and refuses an impossible snapshot date", () => {
  const now = 1000000000000;
  const card = { cardId: "k1", title: "Un", rarity: "R", copies: [{ id: "o1", starred: true, extra: 1 }], tags: [{ id: null, name: "Paris" }], extra: "x" };
  const collection = {
    cards: [card, { ...card, cardId: "k2", copies: "x" }, { ...card, cardId: "k3", rarity: "ZZ" }, { ...card, cardId: "k4", tags: [{ name: "" }] }, { ...card, cardId: "k5", copies: [{ id: 5 }] }, { ...card, cardId: 7 }],
    meta: { savedAt: now - 5, rarities: { R: { serverCount: 2, loaded: 2, syncedAt: 1, junk: 1 }, X: { serverCount: 1 } }, tagMeta: { a: 1 }, tagOptions: [{ id: "t" }] },
  };
  const result = backup.sanitizeCollection(collection, now);
  assert.deepStrictEqual(result.cards, [{ cardId: "k1", title: "Un", rarity: "R", copies: [{ id: "o1", starred: true }], tags: [{ id: null, name: "Paris" }] }]);
  assert.deepStrictEqual(result.meta, { rarities: { R: { serverCount: 2, loaded: 2, syncedAt: 1 } }, tagMeta: {}, tagOptions: [], savedAt: now - 5 });
  assert.strictEqual(backup.sanitizeCollection({ ...collection, meta: { ...collection.meta, savedAt: now + 3 * 86400000 } }, now), null);
  assert.strictEqual(backup.sanitizeCollection({ cards: "x", meta: {} }, now), null);
});

test("sanitizeSettings keeps only known keys, normalized", () => {
  const result = backup.sanitizeSettings({
    prefs: { autoMarket: "yes", autoGlobal: 1 },
    sale: { amount: -5, duration: 999 },
    filters: { rarities: "R", text: "a" },
    "rate-setting": { manual: 1e12 },
    other: { a: 1 },
  });
  assert.deepStrictEqual(result, { prefs: { autoMarket: true, autoGlobal: false, rememberFilters: true }, sale: { amount: 10, duration: 10, visible: true }, "rate-setting": { manual: 10000 } });
  const filters = { text: "a", tag: null, sort: "Nom", rarities: ["R"], junk: 1 };
  assert.deepStrictEqual(backup.sanitizeSettings({ filters }).filters, { text: "a", tag: null, sort: "Nom", rarities: ["R"] });
  assert.deepStrictEqual(backup.sanitizeSettings(null), {});
});
