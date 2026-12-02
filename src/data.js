(function (root) {
  const wmt = root.WMT;
  const { ui } = wmt;
  const LABEL = "Prix et données";
  const ICON_PATHS = ["M3 5a9 3 0 0 1 18 0a9 3 0 0 1-18 0", "M3 5v14a9 3 0 0 0 18 0V5", "M3 12a9 3 0 0 0 18 0"];
  const ACTIVE_FALLBACK = "bg-[var(--color-accent)]/10 text-[var(--color-accent)]";
  const SECTIONS = [
    ["data", "Données", "Sauvegarder les prix en cache dans un fichier, et les recharger."],
    ["settings", "Réglages", "Le comportement de l'extension sur le site."],
    ["features", "Fonctionnalités", "Ce que l'extension ajoute à WikiMasters."],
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
  const MAX_FILE_BYTES = 5 * 1024 * 1024;

  const sections = {};
  let item = null;
  let page = null;
  let scheduled = false;
  let inactiveClass = "";
  let held = null;
  let refreshExport = () => {};
  let refreshSettings = () => {};

  function guard(label, work, fallback) {
    try {
      return work();
    } catch (error) {
      console.error(`[wmt] ${label}: ${error?.message ?? error}`);
      return fallback;
    }
  }

  function attachPage() {
    if (page && !page.isConnected) document.body.append(page);
  }

  const navigation = () => document.querySelector("nav");
  const dotOf = (link) => link.querySelector(":scope > div.rounded-full");
  const siteLinks = (nav) => [...nav.querySelectorAll("a[href]:not([data-wmt-nav])")];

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

  const readFile = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(file);
    });

  function buildSection(key, title, description) {
    const section = ui.el("section", "grid gap-4 py-8 first:pt-0 last:pb-0 animate-fade-in-up xl:grid-cols-[15rem_minmax(0,1fr)] xl:gap-12");
    section.dataset.section = key;
    const side = ui.el("div", "xl:sticky xl:top-6 xl:self-start");
    side.append(
      ui.el("h2", "text-base font-semibold text-[var(--color-foreground)]", title),
      ui.el("p", "mt-1 text-sm leading-relaxed text-[var(--color-foreground)]/50", description),
    );
    const body = ui.el("div", "min-w-0 space-y-4");
    section.append(side, body);
    sections[key] = body;
    return section;
  }

  function buildPage() {
    const node = ui.el("div", "wmt-page");
    node.hidden = true;
    node.dataset.wmtPage = "";
    const header = ui.el("header", "mb-8 animate-fade-in-up");
    header.append(
      ui.el("h1", "text-2xl md:text-3xl font-bold", LABEL),
      ui.el("p", "mt-1 text-sm text-[var(--color-foreground)]/50", "Sauvegarde, réglages et fonctions de l'extension."),
    );
    const list = ui.el("div", "divide-y divide-[var(--color-border)]");
    for (const [key, title, description] of SECTIONS) list.append(buildSection(key, title, description));
    const content = ui.el("div", "mx-auto w-full max-w-2xl px-4 pb-10 pt-4 md:px-6 md:pt-8 xl:max-w-5xl");
    content.append(header, list);
    node.append(content);
    document.body.appendChild(node);
    return node;
  }

  function buildExport() {
    const prices = ui.siteRow("Prix en cache", "");
    const collection = ui.siteSwitch(true);
    const collectionRow = ui.siteRow("Collection", "", collection.el);
    const settings = ui.siteSwitch(true);
    const settingsRow = ui.siteRow("Réglages", "Préférences, vente et filtres.", settings.el);
    const exportBtn = ui.siteButton("Exporter", "primary");
    exportBtn.addEventListener("click", () => exportBackup({ collection: collection.get(), settings: settings.get() }));
    const footer = ui.el("div", "flex justify-end px-5 py-4");
    footer.append(exportBtn);
    const card = ui.siteCard(prices.el, collectionRow.el, settingsRow.el, footer);
    card.classList.add("wmt-export");
    sections.data.append(card);
    return function refresh() {
      prices.sub.textContent = `${ui.plural(Object.keys(wmt.prices.all()).length, "prix")}, toujours inclus.`;
      collectionRow.sub.textContent = `${ui.plural(wmt.collection.cache().cards.length, "carte")} de ta collection.`;
    };
  }

  function buildImport() {
    const input = ui.el("input", "hidden");
    input.type = "file";
    input.accept = ".json,application/json";
    input.setAttribute("aria-label", "Fichier de sauvegarde");
    const chooseBtn = ui.siteButton("Choisir un fichier", "secondary");
    chooseBtn.addEventListener("click", () => input.click());
    const pickHint = "Un fichier JSON exporté par l'extension.";
    const pick = ui.siteRow("Importer une sauvegarde", pickHint, chooseBtn, input);

    const message = ui.el("p", "text-sm text-[var(--color-foreground)]/60");
    const messageRow = ui.el("div", "px-5 py-4");
    messageRow.hidden = true;
    messageRow.append(message);
    const say = (text) => {
      message.textContent = text;
      messageRow.hidden = !text;
    };

    const withCollection = ui.siteSwitch(true);
    const collectionRow = ui.siteRow("Remplacer la collection", "Seulement si celle du fichier est plus récente.", withCollection.el);
    const withSettings = ui.siteSwitch(false);
    const settingsRow = ui.siteRow("Importer les réglages", "Écrase tes réglages actuels.", withSettings.el);
    const importBtn = ui.siteButton("Importer", "primary");
    const footer = ui.el("div", "flex justify-end px-5 py-4");
    footer.append(importBtn);
    const options = ui.el("div", "wmt-import-options divide-y divide-[var(--color-border)]");
    options.hidden = true;
    options.append(collectionRow.el, settingsRow.el, footer);

    let read = null;
    let sequence = 0;

    input.addEventListener("change", async () => {
      read = null;
      options.hidden = true;
      say("");
      sequence += 1;
      const turn = sequence;
      const file = input.files?.[0];
      pick.sub.textContent = file?.name ?? pickHint;
      if (!file) return;
      if (file.size > MAX_FILE_BYTES) {
        say("Ce fichier est trop volumineux (5 Mo maximum).");
        return;
      }
      let text;
      try {
        text = await wmt.data.readFile(file);
      } catch {
        if (turn === sequence) say("Lecture du fichier impossible.");
        return;
      }
      if (turn !== sequence) return;
      read = readBackup(text);
      if (!read.ok) {
        say(read.error);
        read = null;
        return;
      }
      const { plan, backup } = read;
      say(`${ui.format(backup.prices.length)} prix dans le fichier : ${plan.added} nouveaux, ${plan.updated} plus récents, ${plan.stale} ignorés car plus anciens, ${plan.invalid} invalides.`);
      collectionRow.el.hidden = !backup.collection;
      settingsRow.el.hidden = !backup.settings;
      options.hidden = false;
    });

    importBtn.addEventListener("click", async () => {
      if (!read) return;
      importBtn.disabled = true;
      say("Import en cours, la page va se recharger.");
      try {
        await applyBackup(read, { collection: withCollection.get(), settings: withSettings.get() });
      } catch (error) {
        say(`Échec de l'import : ${error.message}`);
        importBtn.disabled = false;
        return;
      }
      wmt.data.reload();
    });

    sections.data.append(ui.siteCard(pick.el, messageRow, options));
  }

  function buildSettings() {
    const prefRows = [
      ["autoMarket", "Prix automatiques du marché", "Désactivé, chaque carte a un bouton Calculer.", true],
      ["autoGlobal", "Prix automatiques de la collection globale", "Désactivé par défaut, la liste est longue.", true],
      ["rememberFilters", "Mémoriser mes filtres", "Retrouve les filtres de la collection à chaque visite.", false],
    ].map(([key, title, description, refresh]) => {
      const toggle = ui.siteSwitch(wmt.prefs.get(key), (value) => {
        wmt.prefs.set(key, value);
        if (refresh) wmt.badges.refreshAll();
      });
      return { key, toggle, row: ui.siteRow(title, description, toggle.el) };
    });

    const visible = ui.siteSwitch(true, (value) => wmt.sale.update({ visible: value }));
    const amount = ui.siteInput("input", "6rem");
    amount.type = "number";
    amount.min = "1";
    amount.step = "1";
    amount.setAttribute("aria-label", "Mise de départ");
    const duration = ui.siteInput("select", "9rem");
    duration.setAttribute("aria-label", "Durée");
    for (const [minutes, text] of wmt.logic.SALE_DURATIONS) {
      const option = ui.el("option", "", text);
      option.value = String(minutes);
      duration.append(option);
    }
    amount.addEventListener("input", () => {
      const value = Number(amount.value);
      const valid = Number.isInteger(value) && value >= 1;
      amount.toggleAttribute("aria-invalid", !valid);
      if (valid) wmt.sale.update({ amount: value });
    });
    duration.addEventListener("change", () => wmt.sale.update({ duration: Number(duration.value) }));

    const paceBtn = ui.siteButton("Ouvrir le panneau d'estimation", "secondary");
    paceBtn.addEventListener("click", () => wmt.estimate.toggle());

    const settingsCard = ui.siteCard(
      ...prefRows.map(({ row }) => row.el),
      ui.siteRow("Boutons de vente", "Affiche un bouton Vendre sur chaque carte.", visible.el).el,
      ui.siteRow("Mise en vente", "Mise de départ en W et durée.", amount, duration).el,
      ui.siteRow("Rythme des requêtes", "Se règle dans le panneau d'estimation.", paceBtn).el,
    );

    const clearBtn = ui.siteButton("Vider le cache des prix", "danger");
    const confirmText = ui.el("p", "text-sm text-[var(--color-foreground)]");
    const confirmBtn = ui.siteButton("Confirmer", "danger");
    const cancelBtn = ui.siteButton("Annuler", "secondary");
    const confirmRow = ui.el("div", "flex gap-4 px-5 py-4 items-center justify-between");
    confirmRow.hidden = true;
    const confirmActions = ui.el("div", "flex shrink-0 items-center gap-2");
    confirmActions.append(cancelBtn, confirmBtn);
    confirmRow.append(confirmText, confirmActions);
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
    const dangerCard = ui.siteCard(
      ui.siteRow("Cache des prix", "Supprime les prix calculés. La collection et les réglages sont gardés.", clearBtn).el,
      confirmRow,
    );

    sections.settings.append(settingsCard, dangerCard);
    return function refresh() {
      for (const { key, toggle } of prefRows) toggle.set(wmt.prefs.get(key));
      const sale = wmt.sale.get();
      amount.value = String(sale.amount);
      duration.value = String(sale.duration);
      visible.set(sale.visible);
      confirmRow.hidden = true;
    };
  }

  function buildFeatures() {
    sections.features.append(ui.siteCard(...FEATURES.map(([title, text]) => ui.siteRow(title, text).el)));
  }

  function buildIcon(link, template) {
    const svg = link.querySelector("svg");
    const path = template.querySelector("svg path");
    if (!svg || !path) return;
    svg.replaceChildren();
    for (const d of ICON_PATHS) {
      const copy = path.cloneNode(false);
      copy.setAttribute("d", d);
      svg.append(copy);
    }
    svg.setAttribute("class", (svg.getAttribute("class") ?? "").replace(/lucide-[\w-]+/, "lucide-database"));
  }

  function buildItem(template) {
    const link = template.cloneNode(true);
    link.removeAttribute("id");
    dotOf(link)?.remove();
    link.href = "#";
    link.dataset.wmtNav = "";
    buildIcon(link, template);
    for (const node of [...link.childNodes]) if (node.nodeType === Node.TEXT_NODE) node.remove();
    link.append(LABEL);
    return link;
  }

  function templateFor(nav) {
    const links = siteLinks(nav).filter((link) => link.querySelector("svg"));
    return links.find((link) => !dotOf(link)) ?? links[0] ?? null;
  }

  function showActive() {
    const nav = navigation();
    const current = nav && siteLinks(nav).find(dotOf);
    if (current) {
      const dot = dotOf(current);
      held = { node: current, className: current.className, dot };
      item.className = current.className;
      item.append(dot.cloneNode(true));
      current.className = inactiveClass;
      dot.style.display = "none";
    } else {
      item.className = `${inactiveClass} ${ACTIVE_FALLBACK}`;
    }
    item.setAttribute("aria-current", "page");
  }

  function hideActive() {
    if (!item) return;
    item.className = inactiveClass;
    dotOf(item)?.remove();
    item.removeAttribute("aria-current");
    if (held?.node.isConnected) {
      held.node.className = held.className;
      held.dot.style.display = "";
    }
    held = null;
  }

  function sync() {
    scheduled = false;
    if (isOpen()) attachPage();
    const nav = navigation();
    if (!nav || item?.isConnected) return;
    const template = templateFor(nav);
    if (!template) return;
    item = buildItem(template);
    inactiveClass = item.className;
    siteLinks(nav).at(-1).after(item);
    if (isOpen()) guard("active state", showActive);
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

  function onClick(event) {
    const target = event.target;
    if (target?.closest?.("[data-wmt-nav]")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      guard("open or close", () => (isOpen() && page.isConnected ? close() : open()));
      return;
    }
    if (isOpen() && target?.closest?.("nav a")) close();
  }

  function open() {
    attachPage();
    const nav = navigation();
    page.style.left = `${nav ? Math.round(nav.getBoundingClientRect().right) : 0}px`;
    page.hidden = false;
    guard("export counts", refreshExport);
    guard("settings", refreshSettings);
    guard("active state", () => item && showActive());
    document.addEventListener("keydown", onKey);
  }

  function close() {
    if (!page) return;
    page.hidden = true;
    guard("active state", hideActive);
    document.removeEventListener("keydown", onKey);
  }

  function mount() {
    page = buildPage();
    refreshExport = guard("export block", buildExport, () => {}) ?? (() => {});
    guard("import block", buildImport);
    refreshSettings = guard("settings block", buildSettings, () => {}) ?? (() => {});
    guard("features block", buildFeatures);
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", close);
    new MutationObserver(scheduleSync).observe(document.documentElement, { childList: true, subtree: true });
    sync();
  }

  wmt.data = { mount, open, close, isOpen, sections, exportBackup, importBackup, download, readFile, reload: () => location.reload() };
})(window);
