(function (root) {
  const logic = typeof require !== "undefined" ? require("./logic.js") : root.WMT.logic;
  const APP = "wikimasters-tools";
  const FORMAT = 1;

  const pad = (value) => String(value).padStart(2, "0");

  function fileName(now) {
    const date = new Date(now);
    return `${APP}-backup-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`;
  }

  function build({ prices, collection, settings, extensionVersion, now }) {
    const backup = {
      app: APP,
      format: FORMAT,
      exportedAt: now,
      extensionVersion,
      prices: Object.entries(prices).map(([id, entry]) => ({ id, ...entry })),
    };
    if (collection) backup.collection = collection;
    if (settings) backup.settings = settings;
    return backup;
  }

  function parse(text) {
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      return { ok: false, error: "Ce fichier n'est pas un JSON valide." };
    }
    if (json?.app !== APP) return { ok: false, error: "Ce fichier n'est pas une sauvegarde de l'extension." };
    if (json.format !== FORMAT) return { ok: false, error: "Ce format de sauvegarde n'est pas pris en charge." };
    if (!Array.isArray(json.prices)) return { ok: false, error: "La sauvegarde ne contient pas de liste de prix." };
    return { ok: true, backup: json };
  }

  const DAY_MS = 86400000;
  const MAX_PRICE = 1e9;
  const MAX_TEXT = 200;
  const MAX_MANUAL_GAP_MS = 10000;

  const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
  const isText = (value) => typeof value === "string" && value.length > 0 && value.length <= MAX_TEXT && value !== "__proto__";
  const isRarity = (value) => logic.RARITIES.includes(value);
  const isDate = (value, now) => Number.isFinite(value) && value >= 0 && value <= now + DAY_MS;

  function validRecord(record, now) {
    if (!isText(record?.id) || !isDate(record.fetchedAt, now)) return false;
    if (record.title !== undefined && typeof record.title !== "string") return false;
    if (record.rarity != null && !isRarity(record.rarity)) return false;
    if (!isObject(record.averages)) return false;
    return Object.entries(record.averages).every(([rarity, value]) => isRarity(rarity) && Number.isFinite(value) && value >= 0 && value <= MAX_PRICE);
  }

  function plan(backup, currentPrices, now = Date.now()) {
    const result = { records: [], added: 0, updated: 0, stale: 0, invalid: 0 };
    for (const record of backup.prices) {
      if (!validRecord(record, now)) {
        result.invalid += 1;
        continue;
      }
      const current = Object.hasOwn(currentPrices, record.id) ? currentPrices[record.id] : null;
      if (current && Number.isFinite(current.fetchedAt) && current.fetchedAt >= record.fetchedAt) {
        result.stale += 1;
        continue;
      }
      result[current ? "updated" : "added"] += 1;
      result.records.push({ id: record.id, averages: record.averages, fetchedAt: record.fetchedAt, title: record.title, rarity: record.rarity });
    }
    return result;
  }

  function cleanCard(card) {
    if (!isText(card?.cardId) || !isText(card.title) || !isRarity(card.rarity)) return null;
    if (!Array.isArray(card.copies) || !Array.isArray(card.tags)) return null;
    if (!card.copies.every((copy) => isText(copy?.id)) || !card.tags.every((tag) => isText(tag?.name) && (tag.id === null || isText(tag.id)))) return null;
    return {
      cardId: card.cardId,
      title: card.title,
      rarity: card.rarity,
      copies: card.copies.map((copy) => ({ id: copy.id, starred: copy.starred === true })),
      tags: card.tags.map((tag) => ({ id: tag.id, name: tag.name })),
    };
  }

  function sanitizeCollection(collection, now = Date.now()) {
    if (!Array.isArray(collection?.cards) || !isObject(collection.meta) || !isDate(collection.meta.savedAt, now)) return null;
    const rarities = {};
    for (const rarity of logic.RARITIES) {
      const entry = collection.meta.rarities?.[rarity];
      if (!isObject(entry)) continue;
      const count = (value) => (Number.isFinite(value) && value >= 0 ? value : 0);
      rarities[rarity] = { serverCount: count(entry.serverCount), loaded: count(entry.loaded), syncedAt: count(entry.syncedAt) };
    }
    return { cards: collection.cards.map(cleanCard).filter(Boolean), meta: { rarities, tagMeta: {}, tagOptions: [], savedAt: collection.meta.savedAt } };
  }

  function sanitizeSettings(settings) {
    const clean = {};
    if (!isObject(settings)) return clean;
    const { prefs, sale, filters } = settings;
    if (isObject(prefs)) clean.prefs = { autoMarket: prefs.autoMarket !== false, autoGlobal: prefs.autoGlobal === true, rememberFilters: prefs.rememberFilters !== false };
    if (isObject(sale)) clean.sale = logic.normalizeSale(sale);
    if (isObject(filters) && Array.isArray(filters.rarities) && filters.rarities.every(isRarity) && typeof filters.text === "string") {
      clean.filters = {
        text: filters.text.slice(0, MAX_TEXT),
        tag: typeof filters.tag === "string" ? filters.tag.slice(0, MAX_TEXT) : null,
        sort: typeof filters.sort === "string" ? filters.sort.slice(0, MAX_TEXT) : null,
        rarities: [...filters.rarities],
      };
    }
    const manual = settings["rate-setting"]?.manual;
    if (Number.isFinite(manual)) clean["rate-setting"] = { manual: Math.min(MAX_MANUAL_GAP_MS, Math.max(0, manual)) };
    return clean;
  }

  const exported = { FORMAT, fileName, build, parse, plan, sanitizeCollection, sanitizeSettings };
  if (typeof module !== "undefined" && module.exports) module.exports = exported;
  else (root.WMT = root.WMT || {}).backup = exported;
})(typeof globalThis !== "undefined" ? globalThis : window);
