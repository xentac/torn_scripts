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
  `<a class="user faction gold" href="/factions.php?step=profile&amp;ID=1"><img src="${src}" alt="${alt}" title="${alt}" style="opacity:0.6"></a>`;

// A page with the script running. `early` rows are there before it starts.
function page({ early = "", late = "" } = {}) {
  const { window } = new JSDOM(`<!doctype html><body>${early}</body>`, {
    url: "https://www.torn.com/page.php?sid=UserList",
    runScripts: "outside-only",
  });
  const doc = window.document;
  window.eval(SCRIPT);
  doc.body.insertAdjacentHTML("beforeend", late);
  return {
    window,
    doc,
    link: doc.querySelector("a"),
    img: doc.querySelector("img"),
    settle: () => new Promise((resolve) => window.setTimeout(resolve, 0)),
  };
}

function assertText(link, text) {
  const img = link.querySelector("img");
  const { getComputedStyle } = link.ownerDocument.defaultView;
  assert.equal(link.getAttribute(LABEL), text);
  assert.equal(getComputedStyle(img).display, "none");
}

function assertUntouched(link) {
  const img = link.querySelector("img");
  const { getComputedStyle } = link.ownerDocument.defaultView;
  assert.ok(!link.hasAttribute(LABEL));
  assert.notEqual(getComputedStyle(img).display, "none");
}

test("a tag on the page before the script starts becomes text", () => {
  const { link } = page({ early: row() });
  assertText(link, "JFK™");
});

test("a tag that Torn adds later becomes text before the next paint", async () => {
  const { link } = page({ late: `<ul><li>${row()}</li></ul>` });
  await Promise.resolve(); // no timer and no frame in between
  assertText(link, "JFK™");
});

test("a tag image added to a link of its own becomes text", async () => {
  const { doc, link, settle } = page({ late: '<a href="#"></a>' });
  await settle();
  const img = doc.createElement("img");
  img.alt = "SOTA";
  img.src = TAG_2;
  link.append(img);
  await settle();
  assertText(link, "SOTA");
});

test("a tag whose address and text come after the image becomes text", async () => {
  const { link, img, settle } = page({ late: '<a href="#"><img></a>' });
  await settle();
  img.src = TAG_1;
  await settle();
  img.alt = "[X]";
  await settle();
  assertText(link, "[X]");
});

test("other images, and tags without a text, stay images", async () => {
  const p = page({ late: row(HONOR, "Honor") + row(TAG_1, "") });
  await p.settle();
  p.doc.querySelectorAll("a").forEach(assertUntouched);
});

test("an image reused for another faction shows the new text", async () => {
  const { link, img, settle } = page({ late: row() });
  await settle();
  img.src = TAG_2;
  img.alt = "SOTA";
  await settle();
  assertText(link, "SOTA");
});

test("an image reused for something else is shown again", async () => {
  const { link, img, settle } = page({ late: row() });
  await settle();
  img.src = HONOR;
  await settle();
  assertUntouched(link);
});

test("a link that gets Torn's own text shows only that", async () => {
  const { link, settle } = page({ late: row() });
  await settle();
  link.innerHTML = '<span class="factionName">JFK</span>';
  await settle();
  assert.ok(!link.hasAttribute(LABEL));
});

test("a row changed while off the page is right when it returns", async () => {
  const { doc, link, img, settle } = page({ late: row() });
  await settle();
  link.remove();
  await settle();
  img.alt = "SOTA";
  doc.body.append(link);
  await settle();
  assertText(link, "SOTA");
  link.remove();
  await settle();
  img.src = HONOR;
  doc.body.append(link);
  await settle();
  assertUntouched(link);
});

test("a copied row shows the text, also with another image", async () => {
  const { doc, link, settle } = page({ late: row() });
  await settle();
  const same = link.cloneNode(true);
  const other = link.cloneNode(true);
  other.querySelector("img").alt = "SOTA";
  doc.body.append(same, other);
  await settle();
  assertText(same, "JFK™");
  assertText(other, "SOTA");
});

test("a copied list with an image that is no tag shows that image", async () => {
  const { doc, settle } = page({ late: `<ul><li>${row()}</li></ul>` });
  await settle();
  const copy = doc.querySelector("ul").cloneNode(true);
  copy.querySelector("img").src = HONOR;
  doc.body.append(copy);
  await settle();
  assertUntouched(copy.querySelector("a"));
});

test("an image that is added and removed at once does no harm", async () => {
  const { doc, link, img, settle } = page({ late: row() });
  await settle();
  const passing = doc.createElement("img");
  doc.body.append(passing);
  passing.remove();
  img.alt = "SOTA"; // the script must still handle what comes after
  await settle();
  assertText(link, "SOTA");
});

test("the script adds no elements to Torn's rows", async () => {
  const { doc, settle } = page({ late: row() });
  await settle();
  assert.equal(doc.body.querySelectorAll("*").length, 2);
});

test("the script does nothing more once the tags are text", async () => {
  const { window, doc, settle } = page({ late: row() + row(HONOR) });
  await settle();
  let changes = 0;
  new window.MutationObserver((m) => (changes += m.length)).observe(doc, {
    subtree: true,
    childList: true,
    attributes: true,
  });
  await settle();
  await settle();
  assert.equal(changes, 0);
});
