(function (root) {
  const format = (value) =>
    Number.isFinite(value) ? new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) : "?";

  const plural = (count, word) => `${count} ${word}${count > 1 && !/[sx]$/.test(word) ? "s" : ""}`;

  function age(timestamp, now = Date.now()) {
    const minutes = Math.max(1, Math.round((now - timestamp) / 60000));
    if (minutes < 60) return `${minutes} min`;
    if (minutes < 1440) return `${Math.round(minutes / 60)} h`;
    return `${Math.round(minutes / 1440)} j`;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(label, className = "") {
    const node = el("button", `wmt-btn ${className}`.trim(), label);
    node.type = "button";
    return node;
  }

  function progress() {
    const node = el("div", "wmt-progress");
    const fill = el("div", "wmt-progress-fill");
    node.append(fill);
    return {
      el: node,
      set(ratio) {
        fill.style.width = `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`;
      },
    };
  }

  function toggle(label, checked) {
    const box = el("input");
    box.type = "checkbox";
    box.checked = checked;
    box.className = "wmt-switch-input";
    const wrap = el("label", "wmt-switch");
    wrap.append(box, el("span", "wmt-switch-track"), el("span", "", label));
    return { box, label: wrap };
  }

  function search(placeholder) {
    const input = el("input", "wmt-input");
    input.type = "search";
    input.placeholder = placeholder;
    input.setAttribute("aria-label", placeholder);
    return input;
  }

  async function waitFor(find, ms = 4000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const found = find();
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    return null;
  }

  const SITE_BUTTONS = {
    primary:
      "px-4 py-2.5 rounded-lg bg-[var(--color-accent)] text-[var(--color-accent-foreground)] font-semibold text-sm hover:bg-[var(--color-accent-light)] disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer",
    secondary:
      "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--color-border)] px-4 py-2 text-sm font-medium text-[var(--color-foreground)] transition-colors hover:bg-[var(--color-surface-light)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
    danger:
      "inline-flex shrink-0 items-center justify-center rounded-lg border border-red-500/25 bg-red-500/10 px-4 py-2 text-sm font-medium text-red-400 transition-colors hover:bg-red-500/20 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
  };
  const SITE_INPUT =
    "rounded-lg bg-[var(--color-surface-light)] border px-4 py-2.5 text-sm text-[var(--color-foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/50 border-[var(--color-border)]";
  const SITE_SWITCH =
    "relative shrink-0 w-12 h-6 rounded-full transition-colors duration-300 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/50 disabled:opacity-50 disabled:cursor-not-allowed";
  const SITE_KNOB = "absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform duration-300";

  function siteButton(label, variant = "secondary") {
    const node = el("button", SITE_BUTTONS[variant], label);
    node.type = "button";
    return node;
  }

  function siteInput(tag = "input", width = "7rem") {
    const node = el(tag, SITE_INPUT);
    node.style.width = width;
    node.style.height = "2.75rem";
    return node;
  }

  function siteSwitch(checked, onChange) {
    const node = el("button", SITE_SWITCH);
    node.type = "button";
    node.setAttribute("role", "switch");
    const knob = el("span", SITE_KNOB);
    node.append(knob);
    function set(value) {
      node.setAttribute("aria-checked", String(value));
      node.style.background = value ? "var(--color-accent)" : "var(--color-border)";
      knob.style.transform = value ? "translateX(24px)" : "";
    }
    node.addEventListener("click", () => {
      set(node.getAttribute("aria-checked") !== "true");
      onChange?.(node.getAttribute("aria-checked") === "true");
    });
    set(checked);
    return { el: node, set, get: () => node.getAttribute("aria-checked") === "true" };
  }

  function siteRow(title, description, ...controls) {
    const row = el("div", "flex gap-4 px-5 py-4 items-center justify-between");
    const text = el("div", "min-w-0");
    const sub = el("p", "mt-0.5 text-xs leading-relaxed text-[var(--color-foreground)]/45", description);
    text.append(el("p", "text-sm font-medium text-[var(--color-foreground)]", title), sub);
    row.append(text);
    if (controls.length) {
      const holder = el("div", "flex shrink-0 items-center gap-2");
      holder.append(...controls);
      row.append(holder);
    }
    return { el: row, sub };
  }

  const siteCard = (...children) => {
    const card = el("div", "card-frame divide-y divide-[var(--color-border)]");
    card.append(...children);
    return card;
  };

  const api = { siteButton, siteInput, siteSwitch, siteRow, siteCard, toggle, waitFor, format, plural, age, el, button, progress, search };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else (root.WMT = root.WMT || {}).ui = api;
})(typeof globalThis !== "undefined" ? globalThis : window);
