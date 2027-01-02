// ==UserScript==
// @name         Text Faction Tags
// @namespace    xentac
// @version      2.2.0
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
  //
  // A tag with a text is also only invisible at first, because an animation
  // does not start on an image that is not displayed. The text shows only
  // while the tag is there, so a link that Torn fills with something else is
  // right at once.
  //
  // In the Hall of Fame the image is in a box of its own. There the text goes
  // on top of the invisible image, so that the names next to it stay in line.
  const css = document.createElement("style");
  css.textContent = `
    @keyframes ${FOUND} { to { visibility: hidden; } }
    ${ANY_TAG} { visibility: hidden !important; }
    ${TAG} { animation: ${FOUND} 1ms !important; }
    a[${LABEL}] > ${TAG} { display: none !important; }
    [${LABEL}]:has(> ${TAG})::after { content: attr(${LABEL}); }
    [${LABEL}]:not(a) { position: relative; }
    [${LABEL}]:not(a)::after {
      position: absolute; left: 0; top: 50%; transform: translateY(-50%);
    }
  `;
  const addStyle = () =>
    (document.head || document.documentElement).append(css);
  if (document.documentElement) addStyle();
  else document.addEventListener("DOMContentLoaded", addStyle);

  // In the Hall of Fame the alt is the faction's name, which is also next to
  // the image. Only look inside one link: a player next to a tag can have the
  // same name as the tag.
  function repeatsName(img, parent) {
    return (
      parent.localName !== "a" &&
      parent.nextElementSibling?.textContent === img.alt
    );
  }

  // There, only the data that React keeps for the row has the tag. In a row
  // that React reuses, that can be the data of the faction before. So the data
  // must also have the name. Without a tag, the space stays empty.
  function tagInReact(img) {
    const key = Object.keys(img).find((k) => k.startsWith("__reactFiber$"));
    let fiber = img[key];
    for (let level = 0; fiber && level < 10; level++) {
      for (const version of [fiber, fiber.alternate]) {
        const props = version?.memoizedProps;
        if (
          typeof props?.tag === "string" &&
          Object.values(props).includes(img.alt)
        ) {
          return props.tag;
        }
      }
      fiber = fiber.return;
    }
    return "";
  }

  function label(img) {
    const parent = img.parentElement;
    if (!parent || !img.matches(TAG)) return;
    const text = repeatsName(img, parent) ? tagInReact(img) : img.alt;
    if (!text) parent.removeAttribute(LABEL);
    else if (parent.getAttribute(LABEL) !== text) {
      parent.setAttribute(LABEL, text);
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
