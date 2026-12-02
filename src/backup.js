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

  function validRecord(record) {
    if (typeof record?.id !== "string" || !record.id) return false;
    if (!Number.isFinite(record.fetchedAt)) return false;
    const averages = record.averages;
    if (!averages || typeof averages !== "object" || Array.isArray(averages)) return false;
    return Object.entries(averages).every(([rarity, value]) => logic.RARITIES.includes(rarity) && Number.isFinite(value) && value >= 0);
  }

  function plan(backup, currentPrices) {
    const result = { records: [], added: 0, updated: 0, stale: 0, invalid: 0 };
    for (const record of backup.prices) {
      if (!validRecord(record)) {
        result.invalid += 1;
        continue;
      }
      const current = currentPrices[record.id];
      if (current && Number.isFinite(current.fetchedAt) && current.fetchedAt >= record.fetchedAt) {
        result.stale += 1;
        continue;
      }
      result[current ? "updated" : "added"] += 1;
      result.records.push({ id: record.id, averages: record.averages, fetchedAt: record.fetchedAt, title: record.title, rarity: record.rarity });
    }
    return result;
  }

  const exported = { FORMAT, fileName, build, parse, plan };
  if (typeof module !== "undefined" && module.exports) module.exports = exported;
  else (root.WMT = root.WMT || {}).backup = exported;
})(typeof globalThis !== "undefined" ? globalThis : window);
