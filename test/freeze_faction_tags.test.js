// jsdom runs no animations and draws no ::after. So the tests send the event
// that a browser sends when the CSS finds a first tag, and check the attribute
// that the CSS shows.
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

const LABEL = "data-xentac-faction-tag";
const TAG_1 = "https://factiontags.torn.com/14821-13344.png";
const TAG_2 = "https://factiontags.torn.com/35085-2713.png";
const HONOR = "https://www.torn.com/images/honors/1/f.png";

const row = (src = TAG_1, alt = "JFK™") =>
  `<li><a class="user faction gold" href="#"><img src="${src}" alt="${alt}"></a></li>`;

// From the Faction Warfare page: the tag has no text, the name is next to it.
const WAR_ROW = `<span class="faction___R1nu7 first___d43SN"><a href="/factions.php?step=profile&amp;ID=16053" class="tagWp___MWuNv user faction diamond"><img class="tag___IxeI8" alt="" src="https://factiontags.torn.com/16053-26402.png"></a> <a href="/factions.php?step=profile&amp;ID=16053" class="name____WIJR"><span>Asylum 2.0</span></a></span>`;

// From the Hall of Fame's faction lists: the alt is the faction's name.
const HOF_ROW = `<li><a href="factions.php?step=profile&amp;ID=1117" class="tdFactionLink___uLkbE"><div class="tdFactionImageWrapper___FKyez"><img alt="Next Level Ascension" src="https://factiontags.torn.com/1117-89645.png"></div><div class="tdFactionName___dqu63">Next Level Ascension</div></a></li>`;

// What React keeps for a Hall of Fame image: its own data, and above it the
// data of the faction. React can keep an older version of each as `alternate`.
const faction = (name, tag) => ({ memoizedProps: { name, tag }, return: null });
function setReactData(img, data) {
  const link = { memoizedProps: { href: "#" }, return: data };
  img.__reactFiber$x1 = { memoizedProps: { alt: img.alt }, return: link };
}

function page(rows = row()) {
  const { window } = new JSDOM(`<!doctype html><body><ul>${rows}</ul></body>`, {
    url: "https://www.torn.com/page.php",
    runScripts: "outside-only",
  });
  let observers = 0;
  const { MutationObserver } = window;
  window.MutationObserver = class extends MutationObserver {
    constructor(callback) {
      super(callback);
      observers++;
    }
  };
  window.eval(SCRIPT);
  const doc = window.document;
  const name = /@keyframes (\S+)/.exec(doc.querySelector("style").textContent)[1];
  const p = {
    window,
    doc,
    list: doc.querySelector("ul"),
    img: doc.querySelector("img"),
    observers: () => observers,
    animate(animationName = name) {
      const event = new window.Event("animationstart", { bubbles: true });
      p.img.dispatchEvent(Object.assign(event, { animationName }));
    },
    add(html) {
      p.list.insertAdjacentHTML("beforeend", html);
      return p.list.lastElementChild.querySelector("img");
    },
    settle: () => new Promise((resolve) => window.setTimeout(resolve, 0)),
  };
  return p;
}

// A page on which the script has found a first tag.
function watchingPage(rows) {
  const p = page(rows);
  p.animate();
  return p;
}

const text = (img) => img.parentElement.getAttribute(LABEL);
const style = (img) => img.ownerDocument.defaultView.getComputedStyle(img);

test("the script watches nothing until the CSS finds a tag", () => {
  const p = page();
  p.animate("torn-spin");
  assert.equal(p.observers(), 0);
  p.animate();
  p.animate();
  assert.equal(p.observers(), 1);
});

test("the first tag found puts the text on all tags on the page", () => {
  const p = watchingPage(row() + row(TAG_2, "SOTA"));
  const imgs = [...p.doc.querySelectorAll("img")];
  assert.deepEqual(imgs.map(text), ["JFK™", "SOTA"]);
  imgs.forEach((img) => assert.equal(style(img).display, "none"));
});

test("a tag that Torn adds later gets its text before the next paint", async () => {
  const p = watchingPage();
  const img = p.add(row(TAG_2, "SOTA"));
  await Promise.resolve(); // no timer and no frame in between
  assert.equal(text(img), "SOTA");
});

test("a tag image added to a link of its own gets its text", async () => {
  const p = watchingPage();
  const link = p.doc.createElement("a");
  p.list.append(link);
  await p.settle();
  const img = p.doc.createElement("img");
  img.src = TAG_2;
  img.alt = "SOTA";
  link.append(img);
  await p.settle();
  assert.equal(text(img), "SOTA");
});

test("an image reused for another faction gets the new text", async () => {
  const p = watchingPage();
  p.img.src = TAG_2;
  p.img.alt = "SOTA";
  await p.settle();
  assert.equal(text(p.img), "SOTA");
});

test("an image that becomes a tag only by its address gets its text", async () => {
  const p = watchingPage(row() + row(HONOR, "SOTA"));
  const img = p.doc.querySelectorAll("img")[1];
  assert.equal(text(img), null);
  img.src = TAG_2;
  await p.settle();
  assert.equal(text(img), "SOTA");
});

test("an image that is added and removed at once does no harm", async () => {
  const p = watchingPage();
  const passing = p.doc.createElement("img");
  p.list.append(passing);
  passing.remove();
  const img = p.add(row(TAG_2, "SOTA"));
  await p.settle();
  assert.equal(text(img), "SOTA");
});

test("a tag without a text is hidden and keeps its space", async () => {
  const p = watchingPage(WAR_ROW + row());
  await p.settle();
  assert.equal(style(p.img).visibility, "hidden");
  assert.notEqual(style(p.img).display, "none");
  assert.equal(text(p.img), null);
});

test("a name that Torn already shows next to the tag is not repeated", async () => {
  const p = watchingPage(HOF_ROW + row());
  const later = p.add(HOF_ROW);
  await p.settle();
  for (const img of [p.img, later]) {
    assert.equal(text(img), null);
    assert.equal(style(img).visibility, "hidden");
    assert.notEqual(style(img).display, "none");
  }
});

test("a tag that only React knows is shown in the image's space", () => {
  const p = page(HOF_ROW);
  setReactData(p.img, faction("Next Level Ascension", "NLA"));
  p.animate();
  assert.equal(text(p.img), "NLA");
  assert.equal(style(p.img).visibility, "hidden");
  assert.notEqual(style(p.img).display, "none");
});

test("the space stays empty when React's data has no usable tag", () => {
  const name = "Next Level Ascension";
  const unusable = [
    null,
    { memoizedProps: null, return: null },
    { memoizedProps: name, return: null },
    { memoizedProps: { name }, return: null },
    { memoizedProps: { tag: "NLA" }, return: null },
    faction(name, ""),
    faction(name, null),
    faction(name, { text: "NLA" }),
  ];
  for (const data of unusable) {
    const p = page(HOF_ROW + row());
    setReactData(p.img, data);
    p.animate();
    assert.equal(text(p.img), null);
    assert.equal(style(p.img).visibility, "hidden");
    assert.equal(text(p.doc.querySelectorAll("img")[1]), "JFK™");
  }
  const p = page(HOF_ROW);
  p.img.__reactFiber$x1 = null;
  p.animate();
  assert.equal(text(p.img), null);
});

test("React's data of another faction is not used", () => {
  const p = page(HOF_ROW);
  setReactData(p.img, faction("Aquarius", "AQUA"));
  p.animate();
  assert.equal(text(p.img), null);
});

test("a reused row shows the new faction's tag, or none", async () => {
  const p = page(HOF_ROW);
  const data = faction("Next Level Ascension", "NLA");
  setReactData(p.img, data);
  p.animate();
  const show = async (name) => {
    p.img.alt = name;
    p.img.parentElement.nextElementSibling.textContent = name;
    await p.settle();
    return text(p.img);
  };
  data.alternate = faction("Aquarius", "AQUA");
  assert.equal(await show("Aquarius"), "AQUA");
  assert.equal(await show("Dystopia"), null);
});

test("a tag stays when the player next to it has the same name", () => {
  const p = watchingPage(row().replace("</li>", '<a class="user name">JFK™</a></li>'));
  assert.equal(text(p.img), "JFK™");
});

test("other images stay as they are", async () => {
  const p = watchingPage();
  const img = p.add(row(HONOR, "Honor"));
  await p.settle();
  assert.equal(text(img), null);
  assert.notEqual(style(img).visibility, "hidden");
  assert.notEqual(style(img).display, "none");
});

test("the script adds no elements to Torn's rows", async () => {
  const p = watchingPage();
  await p.settle();
  assert.equal(p.list.querySelectorAll("*").length, 3);
});

test("the script does nothing more once the tags are text", async () => {
  const p = watchingPage(row() + WAR_ROW);
  await p.settle();
  let changes = 0;
  new p.window.MutationObserver((m) => (changes += m.length)).observe(p.doc, {
    subtree: true,
    childList: true,
    attributes: true,
  });
  await p.settle();
  await p.settle();
  assert.equal(changes, 0);
});
