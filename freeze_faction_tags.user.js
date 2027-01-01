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

// Torn puts the text of a tag in the image's alt, but CSS can only show an
// element's own attributes, and an image that loads has no place for text. So
// the script copies the alt to the image's parent, normally the faction link,
// and CSS does the rest: it finds the tags, hides them, and shows the text.
//
// CSS reports a new tag by starting an animation on it, which does nothing
// else. A MutationObserver would run for everything that Torn adds to any
// page, and that made pages without tags slower.

(function () {
  "use strict";

  const LABEL = "data-xentac-faction-tag";
  const FOUND = "xentac-faction-tag-found";
  // A tag without a text stays an image.
  const TAG = 'img[src*="//factiontags.torn.com/"][alt]:not([alt=""])';

  // A new tag is only invisible at first, because an animation does not start
  // on an image that is not displayed. The text shows only while the tag is
  // there, so a link that Torn fills with something else is right at once.
  const css = document.createElement("style");
  css.textContent = `
    @keyframes ${FOUND} { to { visibility: hidden; } }
    ${TAG} {
      visibility: hidden !important;
      animation: ${FOUND} 1ms !important;
    }
    [${LABEL}] > ${TAG} { display: none !important; }
    [${LABEL}]:has(> ${TAG})::after { content: attr(${LABEL}); }
  `;
  const addStyle = () =>
    (document.head || document.documentElement).append(css);
  if (document.documentElement) addStyle();
  else document.addEventListener("DOMContentLoaded", addStyle);

  function label({ target }) {
    if (target.localName !== "img" || !target.matches(TAG)) return;
    const parent = target.parentElement;
    if (parent.getAttribute(LABEL) !== target.alt) {
      parent.setAttribute(LABEL, target.alt);
    }
  }

  document.addEventListener(
    "animationstart",
    (event) => {
      if (event.animationName === FOUND) label(event);
    },
    true,
  );
  // An image that Torn reuses for another faction is hidden already, so it
  // starts no animation. These events do not bubble, but can be captured.
  document.addEventListener("load", label, true);
  document.addEventListener("error", label, true);
})();
