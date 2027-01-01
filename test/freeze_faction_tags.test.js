// jsdom runs no animations, loads no images, and draws no ::after. So the
// tests send the events that a browser would send, and check the attribute
// that the script's CSS shows.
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

function page(src = TAG_1, alt = "JFK™") {
  const { window } = new JSDOM(
    `<!doctype html><body><a class="user faction gold" href="#"><img src="${src}" alt="${alt}"></a></body>`,
    { url: "https://www.torn.com/page.php", runScripts: "outside-only" },
  );
  window.eval(SCRIPT);
  const doc = window.document;
  const css = doc.querySelector("style").textContent;
  const name = /@keyframes (\S+)/.exec(css)[1];
  return {
    doc,
    css,
    link: doc.querySelector("a"),
    img: doc.querySelector("img"),
    send: (el, type) => el.dispatchEvent(new window.Event(type)),
    animate(el, animationName = name) {
      const event = new window.Event("animationstart", { bubbles: true });
      el.dispatchEvent(Object.assign(event, { animationName }));
    },
  };
}

test("a tag that the CSS finds gets its text on the link", () => {
  const { link, img, animate } = page();
  animate(img);
  assert.equal(link.getAttribute(LABEL), "JFK™");
});

test("the CSS finds tags with a text, and no other images", () => {
  const { css, img } = page();
  const tag = /^\s*(img\[.*\]\)) \{$/m.exec(css)[1];
  assert.ok(img.matches(tag));
  assert.ok(!page(HONOR, "Honor").img.matches(tag));
  assert.ok(!page(TAG_1, "").img.matches(tag));
});

for (const type of ["load", "error"]) {
  test(`an image reused for another faction gets its text on ${type}`, () => {
    const { link, img, animate, send } = page();
    animate(img);
    img.src = TAG_2;
    img.alt = "SOTA";
    send(img, type);
    assert.equal(link.getAttribute(LABEL), "SOTA");
  });
}

test("other images and tags without a text get nothing", () => {
  for (const args of [[HONOR, "Honor"], [TAG_1, ""]]) {
    const { link, img, animate, send } = page(...args);
    animate(img);
    send(img, "load");
    send(img, "error");
    assert.ok(!link.hasAttribute(LABEL));
  }
});

test("Torn's own animations and other loading elements do nothing", () => {
  const { doc, link, img, animate, send } = page();
  animate(img, "torn-spin");
  const script = doc.createElement("script");
  link.append(script);
  send(script, "load");
  assert.ok(!link.hasAttribute(LABEL));
});

test("the script adds no elements to Torn's rows", () => {
  const { doc, img, animate } = page();
  animate(img);
  assert.equal(doc.body.querySelectorAll("*").length, 2);
});
