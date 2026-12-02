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
    document.addEventListener("click", onNavClick, true);
    window.addEventListener("popstate", close);
    new MutationObserver(scheduleSync).observe(document.body, { childList: true, subtree: true });
    sync();
  }

  wmt.data = { mount, open, close, isOpen, sections, exportBackup, download };
})(window);
