// ==UserScript==
// @name         Text Faction Tags
// @namespace    xentac
// @version      2.0.0
// @description  Shows faction tags as plain text instead of images, so that pages with animated tags run faster.
// @author       xentac [3354782]
// @license      MIT
// @match        https://www.torn.com/*
// @grant        none
// @run-at       document-start
// ==/UserScript==

// Torn puts the text of a tag in the image's alt. The script copies it to the
// image's parent, normally the faction link, and CSS shows it there in place
// of the image. So Torn's rows get no new elements, and a row that Torn copies
// is right at once. A hidden image does not animate.
//
// Version 1 froze the tags on canvases. That was slower than the animations
// when loading, resizing, and redrawing a page.

(function () {
  "use strict";

  const LABEL = "data-xentac-faction-tag";
  // A tag without a text stays an image.
  const TAG = 'img[src*="//factiontags.torn.com/"][alt]:not([alt=""])';

  const css = document.createElement("style");
  css.textContent = `
    ${TAG} { display: none !important; }
    [${LABEL}]::after { content: attr(${LABEL}); }
  `;

  function label(parent) {
    if (!parent) return; // Torn has already removed the image again
    const text = [...parent.children].find((el) => el.matches(TAG))?.alt;
    if (!text) parent.removeAttribute(LABEL);
    else if (parent.getAttribute(LABEL) !== text) {
      parent.setAttribute(LABEL, text);
    }
  }

  // This runs for every element that Torn adds, so it must stay cheap.
  function labelAllIn(node) {
    if (node.localName === "img") label(node.parentElement);
    else if (node.hasAttribute(LABEL)) label(node);
    if (!node.firstElementChild) return;
    for (const img of node.querySelectorAll("img")) label(img.parentElement);
  }

  // This runs before the browser paints, so the image never shows.
  function update(mutations) {
    // At the start the page can still be empty.
    if (!css.isConnected) {
      (document.head || document.documentElement)?.append(css);
    }
    for (const { type, target, addedNodes } of mutations) {
      if (type === "attributes") {
        if (target.localName === "img") label(target.parentElement);
        continue;
      }
      // Torn may have taken the image out of a link that it keeps.
      if (target.nodeType === Node.ELEMENT_NODE && target.hasAttribute(LABEL)) {
        label(target);
      }
      for (const node of addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE) labelAllIn(node);
      }
    }
  }

  new MutationObserver(update).observe(document, {
    childList: true,
    subtree: true,
    attributeFilter: ["src", "alt"],
  });
  update([]);
  if (document.documentElement) labelAllIn(document.documentElement);
})();
