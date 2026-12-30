// jsdom neither loads nor draws images, so the tests say when an image has
// loaded, and record what the script draws on each canvas.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const SCRIPT = fs.readFileSync(
  path.join(__dirname, "..", "freeze_faction_tags.user.js"),
  "utf8",
);

const TAG_1 = "https://factiontags.torn.com/14821-13344.png";
const TAG_2 = "https://factiontags.torn.com/35085-2713.png";
const HONOR = "https://www.torn.com/images/honors/1/f.png";

const row = (src = TAG_1) =>
  `<a class="user faction gold" href="/factions.php?step=profile&amp;ID=1"><img src="${src}" alt="JFK" title="JFK" style="opacity:0.6"></a>`;

// A page with one frozen tag.
async function frozenPage(body = row()) {
  const p = page(body);
  p.run();
  const img = p.doc.querySelector("img");
  p.load(img);
  await p.settle();
  assertFrozen(img);
  return { p, img };
}

function page(body = "") {
  const { window } = new JSDOM(`<!doctype html><body>${body}</body>`, {
    url: "https://www.torn.com/page.php?sid=UserList",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const doc = window.document;
  const loaded = new WeakSet();
  const image = window.HTMLImageElement.prototype;
  Object.defineProperty(image, "complete", { get() { return loaded.has(this); } });
  Object.defineProperty(image, "naturalWidth", { get() { return loaded.has(this) ? 40 : 0; } });
  Object.defineProperty(image, "naturalHeight", { get() { return loaded.has(this) ? 20 : 0; } });
  window.HTMLCanvasElement.prototype.getContext = function () {
    return { drawImage: (img) => (this.drawn = img.src) };
  };

  return {
    doc,
    run: () => window.eval(SCRIPT),
    markLoaded: (img) => loaded.add(img),
    load(img) {
      loaded.add(img);
      img.dispatchEvent(new window.Event("load"));
    },
    fail(img) {
      loaded.delete(img);
      img.dispatchEvent(new window.Event("error"));
    },
    // Lets the observer run, then the frame it asked for.
    settle: () => new Promise((r) => window.setTimeout(r, 50)),
    resize(width) {
      window.innerWidth = width;
      window.dispatchEvent(new window.Event("resize"));
    },
    canvases: () => [...doc.querySelectorAll("canvas")],
  };
}

const hidden = (el) =>
  el.ownerDocument.defaultView.getComputedStyle(el).display === "none";

function assertFrozen(img, src = TAG_1) {
  const canvas = img.nextSibling;
  assert.equal(canvas?.tagName, "CANVAS");
  assert.equal(canvas.drawn, src);
  assert.ok(hidden(img));
  assert.ok(!hidden(canvas));
}

test("a tag that loads is replaced by a still copy inside its link", async () => {
  const p = page(row());
  p.run();
  const img = p.doc.querySelector("img");
  p.load(img);
  await p.settle();
  assertFrozen(img);
  const canvas = img.nextSibling;
  assert.equal(canvas.parentNode.className, "user faction gold");
  assert.equal(canvas.width, 40);
  assert.equal(canvas.height, 20);
  assert.equal(canvas.title, "JFK");
  assert.equal(canvas.style.opacity, "0.6");
});

test("a tag that loaded before the script started is frozen", async () => {
  const p = page(row());
  const img = p.doc.querySelector("img");
  p.markLoaded(img);
  p.run();
  await p.settle();
  assertFrozen(img);
});

test("a tag that loaded before Torn added its row is frozen", async () => {
  const p = page();
  p.run();
  await p.settle(); // past the script's first look at the page
  const div = p.doc.createElement("div");
  div.innerHTML = row();
  const img = div.querySelector("img");
  p.markLoaded(img);
  p.doc.body.append(div);
  await p.settle();
  assertFrozen(img);
});

test("other images stay as they are", async () => {
  const p = page(row(HONOR));
  p.run();
  const img = p.doc.querySelector("img");
  p.load(img);
  await p.settle();
  assert.equal(p.canvases().length, 0);
  assert.ok(!hidden(img));
});

test("an image reused for another tag shows the new tag", async () => {
  const p = page(row());
  p.run();
  const img = p.doc.querySelector("img");
  p.load(img);
  await p.settle();
  img.src = TAG_2;
  p.load(img);
  await p.settle();
  assertFrozen(img, TAG_2);
  assert.equal(p.canvases().length, 1);
});

for (const [name, change] of [
  ["reused for something else", (p, img) => { img.src = HONOR; p.load(img); }],
  ["whose next tag fails to load", (p, img) => { img.src = TAG_2; p.fail(img); }],
]) {
  test(`an image ${name} is shown again`, async () => {
    const p = page(row());
    p.run();
    const img = p.doc.querySelector("img");
    p.load(img);
    await p.settle();
    change(p, img);
    await p.settle();
    assert.equal(p.canvases().length, 0);
    assert.ok(!hidden(img));
  });
}

test("removing only the image removes its still copy", async () => {
  const p = page(row());
  p.run();
  const img = p.doc.querySelector("img");
  p.load(img);
  await p.settle();
  img.remove();
  await p.settle();
  assert.equal(p.canvases().length, 0);
});

test("a copy of a frozen row gets its own still copy", async () => {
  const p = page(row());
  p.run();
  const img = p.doc.querySelector("img");
  p.load(img);
  await p.settle();
  const copy = p.doc.querySelector("a").cloneNode(true);
  p.doc.body.append(copy);
  p.load(copy.querySelector("img"));
  await p.settle();
  assertFrozen(copy.querySelector("img"));
  assert.equal(p.canvases().length, 2);
});

test("a new style on the image reaches its still copy", async () => {
  const { p, img } = await frozenPage();
  img.setAttribute("style", "opacity:1");
  await p.settle();
  assertFrozen(img);
  assert.equal(img.nextSibling.style.opacity, "1");
});

test("the still copy follows the page's styles", async () => {
  const { p, img } = await frozenPage();
  const width = () => img.nextSibling.style.width;
  const css = p.doc.createElement("style");
  css.textContent = "a.faction img { width: 48px }";
  p.doc.head.append(css);
  css.dispatchEvent(new p.doc.defaultView.Event("load"));
  await p.settle();
  assert.equal(width(), "48px");
  css.textContent = "a.faction img { width: 24px }";
  p.resize(400);
  await p.settle();
  assert.equal(width(), "24px");
  assertFrozen(img);
});

test("the image keeps its own display style", async () => {
  // Not frozenPage: jsdom lets an inline style win over !important.
  const p = page(row().replace("opacity:0.6", "display:block"));
  p.run();
  const img = p.doc.querySelector("img");
  p.load(img);
  await p.settle();
  assert.equal(img.nextSibling.style.display, "block");
  img.remove();
  await p.settle();
  assert.equal(img.style.display, "block");
  assert.ok(!img.hasAttribute("data-xentac-frozen-tag"));
});

test("an image reused while off the page shows its new picture", async () => {
  const { p, img } = await frozenPage();
  const link = img.parentNode;
  link.remove();
  await p.settle();
  img.src = HONOR;
  await p.settle();
  p.doc.body.append(link);
  await p.settle();
  assert.equal(p.canvases().length, 0);
  assert.ok(!hidden(img));
});

test("a copied row with another image shows that image at once", async () => {
  const { p, img } = await frozenPage();
  const copy = img.parentNode.cloneNode(true);
  copy.querySelector("img").src = HONOR;
  p.doc.body.append(copy);
  await p.settle();
  assert.ok(!hidden(copy.querySelector("img")));
  assert.equal(p.canvases().length, 1);
  assertFrozen(img);
});

test("an image without an address shows no old tag", async () => {
  const { p, img } = await frozenPage();
  img.removeAttribute("src");
  await p.settle();
  assert.equal(p.canvases().length, 0);
});

test("the script does nothing more once the tags are frozen", async () => {
  const { p } = await frozenPage(row() + row(HONOR));
  let changes = 0;
  new p.doc.defaultView.MutationObserver((m) => (changes += m.length)).observe(
    p.doc,
    { subtree: true, childList: true, attributes: true },
  );
  await p.settle();
  await p.settle();
  assert.equal(changes, 0);
});
