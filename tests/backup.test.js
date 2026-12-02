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
