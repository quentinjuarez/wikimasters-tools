(function (root) {
  const wmt = root.WMT;
  const { ui } = wmt;
  const LABEL = "Prix et données";
  const ICON_PATHS = ["M3 5a9 3 0 0 1 18 0a9 3 0 0 1-18 0", "M3 5v14a9 3 0 0 0 18 0V5", "M3 12a9 3 0 0 0 18 0"];
  const SECTIONS = [
    ["data", "Données"],
    ["settings", "Réglages"],
    ["features", "Fonctionnalités"],
  ];

  const SETTING_KEYS = ["prefs", "sale", "filters", "rate-setting"];

  const sections = {};
  let item = null;
  let page = null;
  let scheduled = false;
  let refreshExport = () => {};

  const navigation = () => document.querySelector("nav");

  function buildPage() {
    const node = ui.el("section", "wmt-page");
    node.hidden = true;
    node.dataset.wmtPage = "";
    const closeBtn = ui.button("×", "wmt-close");
    closeBtn.setAttribute("aria-label", "Fermer");
    closeBtn.addEventListener("click", close);
    const head = ui.el("div", "wmt-head");
    head.append(ui.el("h1", "", LABEL), closeBtn);
    node.append(head);
    for (const [key, title] of SECTIONS) {
      const section = ui.el("section", "card-frame wmt-card wmt-block");
      section.dataset.section = key;
      section.append(ui.el("h2", "wmt-title", title));
      sections[key] = section;
      node.append(section);
    }
    document.body.appendChild(node);
    return node;
  }

  function buildIcon(template) {
    const wrap = ui.el("span");
    const source = template.querySelector("svg");
    const path = source?.querySelector("path");
    if (!source || !path) return wrap;
    const svg = source.cloneNode(false);
    for (const d of ICON_PATHS) {
      const copy = path.cloneNode(false);
      copy.setAttribute("d", d);
      svg.append(copy);
    }
    wrap.append(svg);
    return wrap;
  }

  async function collectSettings() {
    const settings = {};
    for (const key of SETTING_KEYS) {
      const value = await wmt.store.get(key);
      if (value !== undefined) settings[key] = value;
    }
    return settings;
  }

  async function exportBackup({ collection, settings }) {
    await wmt.prices.flush();
    const { cards, ...meta } = wmt.collection.cache();
    const built = wmt.backup.build({
      prices: wmt.prices.all(),
      collection: collection ? { cards, meta } : null,
      settings: settings ? await collectSettings() : null,
      extensionVersion: root.chrome?.runtime?.getManifest?.().version ?? "dev",
      now: Date.now(),
    });
    wmt.data.download(wmt.backup.fileName(built.exportedAt), JSON.stringify(built, null, 2));
    return built;
  }

  function download(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const link = ui.el("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function buildExport() {
    const prices = ui.el("p", "wmt-line");
    const withCollection = ui.toggle("", true);
    const withSettings = ui.toggle("Inclure les réglages", true);
    const exportBtn = ui.button("Exporter", "wmt-primary");
    exportBtn.addEventListener("click", () => exportBackup({ collection: withCollection.box.checked, settings: withSettings.box.checked }));
    const block = ui.el("div", "wmt-export");
    block.append(ui.el("h3", "wmt-subtitle", "Exporter"), prices, withCollection.label, withSettings.label, exportBtn);
    sections.data.append(block);
    return function refresh() {
      const count = Object.keys(wmt.prices.all()).length;
      prices.textContent = `${ui.format(count)} prix en cache`;
      withCollection.label.lastChild.textContent = `Inclure la collection (${ui.plural(wmt.collection.cache().cards.length, "carte")})`;
    };
  }

  const isObject = (value) => value && typeof value === "object" && !Array.isArray(value);

  function readBackup(text) {
    const parsed = wmt.backup.parse(text);
    if (!parsed.ok) return parsed;
    return { ok: true, backup: parsed.backup, plan: wmt.backup.plan(parsed.backup, wmt.prices.all()) };
  }

  async function applyBackup({ backup, plan }, { collection, settings }) {
    wmt.prices.cancel(() => true);
    await wmt.prices.flush();
    await wmt.store.putMany("prices", plan.records);
    const incoming = backup.collection;
    const current = wmt.collection.cache();
    if (collection && Array.isArray(incoming?.cards) && isObject(incoming.meta) && incoming.meta.savedAt > (current.savedAt ?? 0)) {
      const cards = incoming.cards.filter((card) => typeof card?.cardId === "string");
      const kept = new Set(cards.map((card) => card.cardId));
      await wmt.store.putMany("cards", cards);
      await wmt.store.deleteMany("cards", current.cards.map((card) => card.cardId).filter((id) => !kept.has(id)));
      await wmt.store.set("collection-meta", incoming.meta);
    }
    if (settings && isObject(backup.settings)) {
      for (const key of SETTING_KEYS) if (isObject(backup.settings[key])) await wmt.store.set(key, backup.settings[key]);
    }
  }

  async function importBackup(text, options) {
    const read = readBackup(text);
    if (!read.ok) return read;
    await applyBackup(read, options);
    wmt.data.reload();
    return { ok: true, plan: read.plan };
  }

  const readFile = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(file);
    });

  function buildImport() {
    const input = ui.el("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.setAttribute("aria-label", "Fichier de sauvegarde");
    const message = ui.el("p", "wmt-line");
    const withCollection = ui.toggle("Remplacer la collection si elle est plus récente", true);
    const withSettings = ui.toggle("Importer aussi les réglages", false);
    const importBtn = ui.button("Importer", "wmt-primary");
    const options = ui.el("div", "wmt-import-options");
    options.hidden = true;
    options.append(withCollection.label, withSettings.label, importBtn);
    let read = null;

    input.addEventListener("change", async () => {
      read = null;
      options.hidden = true;
      const file = input.files?.[0];
      if (!file) return;
      read = readBackup(await readFile(file));
      if (!read.ok) {
        message.textContent = read.error;
        read = null;
        return;
      }
      const { plan, backup } = read;
      message.textContent = `${ui.format(backup.prices.length)} prix dans le fichier : ${plan.added} nouveaux, ${plan.updated} plus récents, ${plan.stale} ignorés car plus anciens, ${plan.invalid} invalides.`;
      withCollection.label.hidden = !backup.collection;
      withSettings.label.hidden = !backup.settings;
      options.hidden = false;
    });

    importBtn.addEventListener("click", async () => {
      if (!read) return;
      importBtn.disabled = true;
      message.textContent = "Import en cours, la page va se recharger.";
      await applyBackup(read, { collection: withCollection.box.checked, settings: withSettings.box.checked });
      wmt.data.reload();
    });

    const block = ui.el("div", "wmt-import");
    block.append(ui.el("h3", "wmt-subtitle", "Importer"), input, message, options);
    sections.data.append(block);
  }

  function buildItem(template) {
    const link = ui.el("a", template.className);
    link.href = "#";
    link.dataset.wmtNav = "";
    link.append(buildIcon(template), ui.el("span", "", LABEL));
    link.addEventListener("click", (event) => {
      event.preventDefault();
      if (isOpen()) close();
      else open();
    });
    return link;
  }

  function sync() {
    scheduled = false;
    const nav = navigation();
    if (!nav || item?.isConnected) return;
    const links = [...nav.querySelectorAll("a[href]:not([data-wmt-nav])")];
    if (!links.length) return;
    item = buildItem(links[0]);
    if (isOpen()) item.setAttribute("aria-current", "page");
    links[links.length - 1].after(item);
  }

  function scheduleSync() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(sync);
  }

  const isOpen = () => Boolean(page) && !page.hidden;

  function onKey(event) {
    if (event.key === "Escape") close();
  }

  function onNavClick(event) {
    if (isOpen() && event.target.closest?.("nav a:not([data-wmt-nav])")) close();
  }

  function open() {
    const nav = navigation();
    page.style.left = `${nav ? Math.round(nav.getBoundingClientRect().right) : 0}px`;
    page.hidden = false;
    refreshExport();
    item?.setAttribute("aria-current", "page");
    document.addEventListener("keydown", onKey);
  }

  function close() {
    if (!page) return;
    page.hidden = true;
    item?.removeAttribute("aria-current");
    document.removeEventListener("keydown", onKey);
  }

  function mount() {
    page = buildPage();
    refreshExport = buildExport();
    buildImport();
    document.addEventListener("click", onNavClick, true);
    window.addEventListener("popstate", close);
    new MutationObserver(scheduleSync).observe(document.body, { childList: true, subtree: true });
    sync();
  }

  wmt.data = { mount, open, close, isOpen, sections, exportBackup, importBackup, download, reload: () => location.reload() };
})(window);
