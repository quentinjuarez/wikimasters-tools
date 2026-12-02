const { test, after } = require("node:test");
const assert = require("node:assert");
const { CARDS, SIDEBAR, closeAll, createPage, sleep, until } = require("./helpers.js");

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
