// ==UserScript==
// @name         Text Faction Tags
// @namespace    xentac
// @version      2.1.1
// @description  Shows faction tags as plain text instead of images, so that pages with animated tags run faster.
// @author       xentac [3354782]
// @license      MIT
// @match        https://www.torn.com/*
// @grant        none
// @run-at       document-start
// ==/UserScript==

// Torn puts the text of a tag in the image's alt, but CSS can only show an
// element's own attributes, and an image that loads has no place for text. So
// the script copies the alt to the image's parent, normally the faction link,
// and CSS hides the image and shows the text.
//
// Watching every change costs time on pages without tags. So the script only
// starts to watch when CSS has found a first tag, which CSS reports by
// starting an animation on it. That animation does nothing else.

(function () {
  "use strict";

  const LABEL = "data-xentac-faction-tag";
  const FOUND = "xentac-faction-tag-found";
  const ANY_TAG = 'img[src*="//factiontags.torn.com/"]';
  const TAG = `${ANY_TAG}[alt]:not([alt=""])`;

  // A tag without a text, as on the Faction Warfare page, is next to the
  // faction's name. It leaves its space empty, so that the row stays in line.
  // So does a tag in the Hall of Fame, where the alt is that same name.
  //
  // A tag with a text is also only invisible at first, because an animation
  // does not start on an image that is not displayed. The text shows only
  // while the tag is there, so a link that Torn fills with something else is
  // right at once.
  const css = document.createElement("style");
  css.textContent = `
    @keyframes ${FOUND} { to { visibility: hidden; } }
    ${ANY_TAG} { visibility: hidden !important; }
    ${TAG} { animation: ${FOUND} 1ms !important; }
    [${LABEL}] > ${TAG} { display: none !important; }
    [${LABEL}]:has(> ${TAG})::after { content: attr(${LABEL}); }
  `;
  const addStyle = () =>
    (document.head || document.documentElement).append(css);
  if (document.documentElement) addStyle();
  else document.addEventListener("DOMContentLoaded", addStyle);

  // Only inside one link: a player next to a tag can have the same name.
  function repeatsName(img, parent) {
    return (
      parent.localName !== "a" &&
      parent.nextElementSibling?.textContent === img.alt
    );
  }

  function label(img) {
    const parent = img.parentElement;
    if (!parent || !img.matches(TAG) || repeatsName(img, parent)) return;
    if (parent.getAttribute(LABEL) !== img.alt) {
      parent.setAttribute(LABEL, img.alt);
    }
  }

  function labelAllIn(node) {
    if (node.localName === "img") label(node);
    else if (node.firstElementChild) {
      node.querySelectorAll("img").forEach(label);
    }
  }

  // From here on, a new tag gets its text before the browser paints it.
  function watch() {
    labelAllIn(document.documentElement);
    new MutationObserver((mutations) => {
      for (const { type, target, addedNodes } of mutations) {
        if (type === "attributes") labelAllIn(target);
        for (const node of addedNodes) {
          if (node.nodeType === Node.ELEMENT_NODE) labelAllIn(node);
        }
      }
    }).observe(document, {
      childList: true,
      subtree: true,
      attributeFilter: ["alt", "src"],
    });
  }

  document.addEventListener(
    "animationstart",
    function found({ animationName }) {
      if (animationName !== FOUND) return;
      document.removeEventListener("animationstart", found, true);
      watch();
    },
    true,
  );
})();
