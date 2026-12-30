// ==UserScript==
// @name         Freeze Faction Tags
// @namespace    xentac
// @version      1.0.0
// @description  Stops animated faction tags from moving. Each tag shows its first frame instead.
// @author       xentac [3354782]
// @license      MIT
// @match        https://www.torn.com/*
// @grant        none
// @run-at       document-start
// ==/UserScript==

// Animated tags are animated PNGs with the same .png address as still ones,
// and the page may not read the pixels of an image from another host. So the
// script freezes every tag: it hides the image and shows a canvas with the
// image's first frame in its place. A still tag looks the same as before.
// The canvas uses the image that Torn already loaded, so there is no request.

(function () {
  "use strict";

  const TAG = 'img[src*="//factiontags.torn.com/"]';
  const FROZEN = "data-xentac-frozen-tag"; // "yes", or "stale" to do it again

  // What the canvas copies from the image, so that the row keeps its layout.
  const COPIED = [
    "display",
    "opacity",
    "box-sizing",
    "width",
    "height",
    "max-width",
    "max-height",
    "margin",
    "padding",
    "border-width",
    "border-style",
    "border-color",
    "float",
    "vertical-align",
    "position",
    "inset",
    "z-index",
    "object-fit",
  ];

  const canvases = new WeakMap(); // image -> its canvas
  const ours = new WeakSet(); // canvases in use, as opposed to copies of them
  let scheduled = false;

  // The image keeps its own style attribute, which Torn may rewrite.
  const css = document.createElement("style");
  css.textContent = `img[${FROZEN}] { display: none !important; }`;

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(freezeAll);
  }

  // Freezes every loaded tag that is not frozen yet, before the next paint.
  // Each step runs for all images before the next one, so that a long list
  // needs one layout and not one for each row.
  function freezeAll() {
    scheduled = false;
    const imgs = [
      ...document.querySelectorAll(`${TAG}:not([${FROZEN}="yes"])`),
    ].filter((img) => img.complete && img.naturalWidth);
    if (!imgs.length) return;
    // Not at the start: the page can still be empty then.
    if (!css.isConnected) (document.head || document.documentElement).append(css);
    imgs.forEach((img) => {
      img.removeAttribute(FROZEN);
      canvases.get(img)?.style.setProperty("display", "none");
    });
    const styles = imgs.map((img) => {
      const computed = getComputedStyle(img);
      return COPIED.map((name) => [name, computed.getPropertyValue(name)]);
    });
    imgs.forEach((img, i) => freeze(img, styles[i]));
  }

  function freeze(img, style) {
    const canvas = canvases.get(img) ?? document.createElement("canvas");
    canvas.setAttribute(FROZEN, "");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", img.alt);
    canvas.title = img.title;
    style.forEach(([name, value]) => canvas.style.setProperty(name, value));
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    // drawImage always draws the first frame of an animated image.
    canvas.getContext("2d").drawImage(img, 0, 0);

    canvases.set(img, canvas);
    ours.add(canvas);
    if (img.nextSibling !== canvas) img.after(canvas);
    img.setAttribute(FROZEN, "yes");
    changes.observe(img, { attributeFilter: ["src", "style", "class"] });
  }

  function unfreeze(img) {
    canvases.get(img)?.remove();
    canvases.delete(img);
    img.removeAttribute(FROZEN);
  }

  // Torn may reuse an image for another tag, or restyle it. This also sees
  // images that are not on the page at the moment.
  const changes = new MutationObserver((mutations) => {
    for (const { target, attributeName } of mutations) {
      if (attributeName === "src") unfreeze(target);
      else if (canvases.has(target)) target.setAttribute(FROZEN, "stale");
    }
    schedule();
  });

  function refreshAll() {
    document
      .querySelectorAll(`img[${FROZEN}]`)
      .forEach((img) => img.setAttribute(FROZEN, "stale"));
    schedule();
  }

  // Load events do not bubble, but they can be captured.
  document.addEventListener(
    "load",
    ({ target }) => {
      if (!(target instanceof Element)) return;
      if (target.matches(TAG)) schedule();
      else if (target !== css && target.matches("link, style")) refreshAll();
    },
    true,
  );

  // Phones change the height all the time while scrolling.
  let width = window.innerWidth;
  window.addEventListener("resize", () => {
    if (window.innerWidth === width) return;
    width = window.innerWidth;
    refreshAll();
  });

  function find(node, selector) {
    if (!(node instanceof Element)) return [];
    const inside = [...node.querySelectorAll(selector)];
    return node.matches(selector) ? [node, ...inside] : inside;
  }

  new MutationObserver((mutations) => {
    for (const { addedNodes, removedNodes } of mutations) {
      for (const node of addedNodes) {
        for (const el of find(node, `${TAG}, [${FROZEN}]`)) {
          // A copy of a frozen row holds a hidden image and an empty canvas.
          if (el.matches("canvas")) ours.has(el) || el.remove();
          else if (!canvases.has(el)) unfreeze(el);
          // An image that loaded before it was added has no load event here.
          if (el.matches(TAG)) schedule();
        }
      }
      for (const node of removedNodes) {
        // An image that is removed on its own leaves its canvas behind.
        if (canvases.has(node) && !node.isConnected) unfreeze(node);
      }
    }
  }).observe(document, { childList: true, subtree: true });

  schedule();
})();
