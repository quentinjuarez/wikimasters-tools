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

  const FEATURES = [
    ["Prix moyen sur chaque carte", "Collection, marché, enchères, paquets et échanges. Un prix calculé est gardé et ne se met à jour que sur un clic."],
    ["Estimation de la collection", "Valeur totale, répartition par rareté, filtres et progression avec temps restant."],
    ["Tri « Prix décroissant »", "Ajouté au tri de la collection, avec les filtres du site."],
    ["Bouton Vendre", "Sur chaque carte, avec un montant et une durée réglés une fois."],
    ["Bouton Enchérir", "Sur les ventes du marché, avec la mise minimale."],
    ["Filtres mémorisés", "Les filtres de la collection sont retrouvés à chaque visite."],
    ["Raccourcis clavier", "Pour ouvrir les paquets."],
    ["Prix et données", "Cette page : export et import des prix en cache, réglages."],
  ];
  const SETTING_KEYS = ["prefs", "sale", "filters", "rate-setting"];

  const sections = {};
  let item = null;
  let page = null;
  let scheduled = false;
  let refreshExport = () => {};
  let refreshSettings = () => {};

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

  function readBackup(text) {
    const parsed = wmt.backup.parse(text);
    if (!parsed.ok) return parsed;
    return { ok: true, backup: parsed.backup, plan: wmt.backup.plan(parsed.backup, wmt.prices.all()) };
  }

  async function applyBackup({ backup }, { collection, settings }) {
    const now = Date.now();
    await wmt.prices.merge(wmt.backup.plan(backup, wmt.prices.all(), now).records);
    const incoming = collection ? wmt.backup.sanitizeCollection(backup.collection, now) : null;
    if (incoming && incoming.meta.savedAt > (wmt.collection.cache().savedAt ?? 0)) await wmt.collection.replace(incoming);
    if (settings) {
      for (const [key, value] of Object.entries(wmt.backup.sanitizeSettings(backup.settings))) await wmt.store.set(key, value);
    }
  }

  async function importBackup(text, options) {
    const read = readBackup(text);
    if (!read.ok) return read;
    await applyBackup(read, options);
    wmt.data.reload();
    return { ok: true, plan: read.plan };
  }

  const MAX_FILE_BYTES = 5 * 1024 * 1024;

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
    let sequence = 0;

    input.addEventListener("change", async () => {
      read = null;
      options.hidden = true;
      sequence += 1;
      const turn = sequence;
      const file = input.files?.[0];
      if (!file) return;
      if (file.size > MAX_FILE_BYTES) {
        message.textContent = "Ce fichier est trop volumineux (5 Mo maximum).";
        return;
      }
      let text;
      try {
        text = await wmt.data.readFile(file);
      } catch {
        if (turn === sequence) message.textContent = "Lecture du fichier impossible.";
        return;
      }
      if (turn !== sequence) return;
      read = readBackup(text);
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
      try {
        await applyBackup(read, { collection: withCollection.box.checked, settings: withSettings.box.checked });
      } catch (error) {
        message.textContent = `Échec de l'import : ${error.message}`;
        importBtn.disabled = false;
        return;
      }
      wmt.data.reload();
    });

    const block = ui.el("div", "wmt-import");
    block.append(ui.el("h3", "wmt-subtitle", "Importer"), input, message, options);
    sections.data.append(block);
  }

  function buildSettings() {
    const section = sections.settings;
    const prefToggles = [
      ["autoMarket", "Calcul automatique des prix du marché", true],
      ["autoGlobal", "Calcul automatique des prix de la collection globale", true],
      ["rememberFilters", "Mémoriser mes filtres", false],
    ].map(([key, label, refresh]) => {
      const toggle = ui.toggle(label, wmt.prefs.get(key));
      toggle.box.addEventListener("change", () => {
        wmt.prefs.set(key, toggle.box.checked);
        if (refresh) wmt.badges.refreshAll();
      });
      return { key, toggle };
    });

    const amount = ui.el("input", "wmt-input wmt-amount");
    amount.type = "number";
    amount.min = "1";
    amount.step = "1";
    amount.setAttribute("aria-label", "Mise de départ");
    const duration = ui.el("select", "wmt-input wmt-duration");
    duration.setAttribute("aria-label", "Durée");
    for (const [minutes, text] of wmt.logic.SALE_DURATIONS) {
      const option = ui.el("option", "", text);
      option.value = String(minutes);
      duration.append(option);
    }
    const visible = ui.toggle("Boutons de vente", true);
    amount.addEventListener("input", () => {
      const value = Number(amount.value);
      const valid = Number.isInteger(value) && value >= 1;
      amount.toggleAttribute("aria-invalid", !valid);
      if (valid) wmt.sale.update({ amount: value });
    });
    duration.addEventListener("change", () => wmt.sale.update({ duration: Number(duration.value) }));
    visible.box.addEventListener("change", () => wmt.sale.update({ visible: visible.box.checked }));
    const saleRow = ui.el("div", "wmt-row");
    saleRow.append(ui.el("span", "wmt-muted", "Vente"), amount, ui.el("span", "", "W"), duration);

    const paceBtn = ui.button("Ouvrir le panneau d'estimation");
    paceBtn.addEventListener("click", () => wmt.estimate.toggle());
    const paceRow = ui.el("div", "wmt-row");
    paceRow.append(ui.el("span", "wmt-line", "Rythme des requêtes"), paceBtn);

    const clearBtn = ui.button("Vider le cache des prix");
    const confirmText = ui.el("span", "wmt-line");
    const confirmBtn = ui.button("Confirmer", "wmt-primary");
    const cancelBtn = ui.button("Annuler");
    const confirmRow = ui.el("div", "wmt-row");
    confirmRow.hidden = true;
    confirmRow.append(confirmText, confirmBtn, cancelBtn);
    clearBtn.addEventListener("click", () => {
      confirmText.textContent = `Supprimer ${ui.plural(Object.keys(wmt.prices.all()).length, "prix")} du cache ? Cette action est irréversible.`;
      confirmRow.hidden = false;
    });
    cancelBtn.addEventListener("click", () => (confirmRow.hidden = true));
    confirmBtn.addEventListener("click", async () => {
      await wmt.prices.clear();
      confirmRow.hidden = true;
      refreshExport();
    });

    section.append(...prefToggles.map(({ toggle }) => toggle.label), visible.label, saleRow, paceRow, clearBtn, confirmRow);
    return function refresh() {
      for (const { key, toggle } of prefToggles) toggle.box.checked = wmt.prefs.get(key);
      const sale = wmt.sale.get();
      amount.value = String(sale.amount);
      duration.value = String(sale.duration);
      visible.box.checked = sale.visible;
      confirmRow.hidden = true;
    };
  }

  function buildFeatures() {
    const list = ui.el("ul", "wmt-features");
    for (const [title, text] of FEATURES) {
      const item = ui.el("li", "wmt-line");
      item.append(ui.el("strong", "", title), ` ${text}`);
      list.append(item);
    }
    sections.features.append(list);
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
    refreshSettings();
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
    refreshSettings = buildSettings();
    buildFeatures();
    document.addEventListener("click", onNavClick, true);
    window.addEventListener("popstate", close);
    new MutationObserver(scheduleSync).observe(document.body, { childList: true, subtree: true });
    sync();
  }

  wmt.data = { mount, open, close, isOpen, sections, exportBackup, importBackup, download, readFile, reload: () => location.reload() };
})(window);
