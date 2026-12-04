// ==UserScript==
// @name         PROTOTYPE Bulk Send button placement
// @namespace    xentac-prototype
// @version      0.0.1
// @description  THROWAWAY. Three placements for the bulk-send Tap button. Every Tap only changes a fake label. Nothing on Torn's page is clicked, filled, or sent.
// @author       xentac
// @match        https://www.torn.com/item.php*
// @grant        none
// @run-at       document-end
// ==/UserScript==

/*
 * PROTOTYPE, throw away. Question: where does the Tap button live, and how
 * does the player pick the Sending item? (wayfinder ticket #4)
 *
 * Three variants, switched with the magenta pill at the top of the screen
 * (or the left and right arrow keys). The choice is kept in localStorage
 * under "bsproto:variant". No page load is needed to switch.
 *
 *   A  Row button   - pick: tap "Bulk" on a row. Button: inside that row, on top.
 *   B  In Send box  - pick: open Torn's Send form by hand. Button: inside the box.
 *   C  Fixed bar    - pick: a dropdown of the rows. Button: fixed bar at the bottom.
 *
 * SAFETY: this script never calls .click() on a Torn element, never writes
 * a Torn field, never dispatches events, and never sends a request. A Tap
 * only moves a fake label through the Tap sequence. On the local fixture
 * page only, a Tap also calls window.__fixture.advance() so the fake row
 * changes size the way Torn's row does. That hook does not exist on torn.com.
 */
(function () {
  "use strict";

  const KEY = "bsproto:";
  const VARIANTS = [
    { key: "A", name: "Row button" },
    { key: "B", name: "In Send box" },
    { key: "C", name: "Fixed bar" },
    { key: "D", name: "Top of Send box" },
    { key: "E", name: "Pops up, fixed, ×" },
  ];
  // Fake data for the labels. 7-digit IDs and a long name show the worst case.
  const RECIPIENTS = [2345678, 3456789, 1234567];
  const RECIPIENT_NAMES = ["Xx_LongPlayerName_xX", "Bob", "Alicia"];
  const MESSAGE = "Happy holidays!";

  const state = {
    variant: localStorage.getItem(KEY + "variant") || "A",
    item: null, // { id, name }
    step: 0, // index into steps()
    rot: 0, // rotation index
    preview: null, // "waiting" | "halted" | null
    bStopped: false, // variant B: Stop pressed while a box is still open
  };

  function steps() {
    const id = RECIPIENTS[state.rot % RECIPIENTS.length];
    const who = RECIPIENT_NAMES[state.rot % RECIPIENTS.length];
    const item = state.item ? state.item.name : "?";
    const s = [`Open Send: ${item}`, `Fill ID ${id}`];
    if (MESSAGE) s.push("Add message", "Fill Message");
    s.push(`SEND to ${id}`, `Confirm: ${item} to ${who} [${id}]`);
    return s;
  }

  function label() {
    if (!state.item) return "Pick a Sending item";
    if (state.preview === "waiting") return "Waiting…";
    if (state.preview === "halted")
      return `Halted: User ID field holds "99" and not ${RECIPIENTS[0]}`;
    return steps()[state.step];
  }

  // The stub Tap. It touches only the script's own state.
  function tap() {
    if (!state.item) return;
    state.preview = null;
    if (window.__fixture) window.__fixture.advance(state.item.id, state.step, steps().length);
    state.step++;
    if (state.step >= steps().length) {
      state.step = 0;
      state.rot++;
    }
    render();
  }

  function pick(id, name) {
    state.item = { id, name };
    state.step = 0;
    state.rot = 0;
    state.preview = null;
    if (window.__fixture) window.__fixture.reset();
    render();
  }

  function stopPick() {
    state.item = null;
    state.bStopped = true;
    state.step = 0;
    render();
  }

  // Keep Torn's own row handlers (accordion expand) from seeing our taps.
  function guard(el, fn) {
    for (const t of ["pointerdown", "mousedown", "touchstart"])
      el.addEventListener(t, (e) => e.stopPropagation());
    el.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      fn(e);
    });
    return el;
  }

  function mk(tag, cls, text) {
    const el = document.createElement(tag);
    el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }

  function tapButton(extra) {
    const b = guard(mk("button", "bsp-tap " + (extra || ""), label()), tap);
    b.type = "button";
    b.disabled = !state.item;
    if (state.preview === "halted") b.classList.add("bsp-halted");
    return b;
  }

  function rows() {
    return [...document.querySelectorAll("ul.items-cont li[data-item]")];
  }

  function rowName(li) {
    return li.getAttribute("data-sort") || "item " + li.getAttribute("data-item");
  }

  function rowQty(li) {
    const q = li.querySelector("span.qty");
    return q ? q.textContent.trim() : "";
  }

  // Remove everything the prototype injected.
  function clear() {
    document.querySelectorAll(".bsp-injected").forEach((n) => n.remove());
  }

  // ---------- Variant A: Bulk chip on every row, Tap button on top of the picked row
  function renderA() {
    for (const li of rows()) {
      const id = li.getAttribute("data-item");
      const picked = state.item && state.item.id === id;
      const box = mk("div", "bsp-injected bsp-a" + (picked ? "" : " bsp-a-chip"));
      li.classList.add("bsp-rel");
      if (picked) {
        box.append(tapButton("bsp-full"));
        box.append(guard(mk("a", "bsp-link", "Stop"), stopPick));
      } else {
        box.append(guard(mk("button", "bsp-chip", "Bulk"), () => pick(id, rowName(li))));
      }
      li.prepend(box);
    }
  }

  // ---------- Variant B: Tap button inside Torn's open Send box
  // top=false: variant B, button at the bottom of the box.
  // top=true: variant D, a short button at the very top of the box, so the
  // box's changing contents grow below it and the button does not move.
  function renderB(top) {
    const cls = top ? "bsp-b bsp-d" : "bsp-b";
    const btn = top ? "bsp-compact" : "bsp-full";
    const place = (box, holder) => (top ? box.prepend(holder) : box.append(holder));
    const boxes = [...document.querySelectorAll("ul.items-cont li[data-item] div.action-wrap.send-act")];
    if (!boxes.length) state.bStopped = false;
    if (!state.item && boxes.length === 1 && !state.bStopped) {
      const li = boxes[0].closest("li[data-item]");
      state.item = { id: li.getAttribute("data-item"), name: rowName(li) };
      state.step = 1; // the player already opened the form by hand
    }
    for (const b of boxes) {
      const li = b.closest("li[data-item]");
      const holder = mk("div", "bsp-injected " + cls);
      if (boxes.length > 1) {
        holder.append(mk("div", "bsp-warn", "Halted: more than one Send box is open"));
      } else if (state.item && li.getAttribute("data-item") === state.item.id) {
        holder.append(tapButton(btn));
        holder.append(guard(mk("a", "bsp-link", top ? "Stop" : "Stop bulk send"), stopPick));
      } else if (state.item) {
        holder.append(mk("div", "bsp-warn", `Bulk send is on for ${state.item.name}. Stop it to switch.`));
      } else {
        holder.append(mk("div", "bsp-hint", "Bulk send stopped. Close this box and open Send again to start."));
      }
      place(b, holder);
    }
    if (!boxes.length && !state.item) {
      // Nothing to attach to. Show a hint at the top of the list.
      const list = document.querySelector("ul.items-cont");
      if (list) {
        const hint = mk("div", "bsp-injected bsp-hint", "Bulk send: open Send on an item to start.");
        list.before(hint);
      }
    } else if (!boxes.length && state.item) {
      // Between Sends (no box open), the button has nowhere to live. Put it on the row.
      const li = document.querySelector(`ul.items-cont li[data-item="${state.item.id}"]`);
      if (li) {
        const holder = mk("div", "bsp-injected " + cls + " bsp-b-orphan");
        holder.append(tapButton(btn));
        holder.append(guard(mk("a", "bsp-link", top ? "Stop" : "Stop bulk send"), stopPick));
        // D: put it where the top of the box will be, so it stays in the same spot.
        const cw = top && li.querySelector("div.cont-wrap");
        if (cw) cw.prepend(holder);
        else li.append(holder);
      }
    }
  }

  // ---------- Variant E: appears when the player opens a Send form by hand,
  // then stays fixed at the bottom of the screen until the player taps ×.
  function renderE() {
    const boxes = [...document.querySelectorAll("ul.items-cont li[data-item] div.action-wrap.send-act")];
    if (!boxes.length) state.bStopped = false;
    if (!state.item && boxes.length === 1 && !state.bStopped) {
      const li = boxes[0].closest("li[data-item]");
      state.item = { id: li.getAttribute("data-item"), name: rowName(li) };
      state.step = 1; // the player already opened the form by hand
    }
    if (!state.item) return; // nothing on screen until a Send starts
    const bar = mk("div", "bsp-injected bsp-e");
    const wrap = document.querySelector(".content-wrapper");
    if (wrap) {
      const r = wrap.getBoundingClientRect();
      bar.style.left = r.left + "px";
      bar.style.width = r.width + "px";
    }
    const id = RECIPIENTS[state.rot % RECIPIENTS.length];
    const info = mk("div", "bsp-info",
      `${state.item.name} · Recipient ${(state.rot % RECIPIENTS.length) + 1}/${RECIPIENTS.length}: ${id}`);
    const x = guard(mk("button", "bsp-x", "×"), stopPick);
    x.type = "button";
    x.setAttribute("aria-label", "Stop bulk send");
    const top = mk("div", "bsp-e-top");
    top.append(info, x);
    bar.append(top, tapButton("bsp-full bsp-compact"));
    document.body.append(bar);
    document.body.classList.add("bsp-e-pad");
  }

  // ---------- Variant C: fixed bar with an item dropdown
  function renderC() {
    const bar = mk("div", "bsp-injected bsp-c");
    const wrap = document.querySelector(".content-wrapper");
    if (wrap) {
      const r = wrap.getBoundingClientRect();
      bar.style.left = r.left + "px";
      bar.style.width = r.width + "px";
    }
    const sel = mk("select", "bsp-select");
    sel.append(new Option("Sending item…", ""));
    for (const li of rows()) {
      const id = li.getAttribute("data-item");
      const o = new Option(`${rowName(li)} ${rowQty(li)}`, id);
      if (state.item && state.item.id === id) o.selected = true;
      sel.append(o);
    }
    for (const t of ["pointerdown", "mousedown", "touchstart", "click"])
      sel.addEventListener(t, (e) => e.stopPropagation());
    sel.addEventListener("change", () => {
      const li = rows().find((l) => l.getAttribute("data-item") === sel.value);
      if (li) pick(sel.value, rowName(li));
      else stopPick();
    });
    const id = RECIPIENTS[state.rot % RECIPIENTS.length];
    const info = mk(
      "div",
      "bsp-info",
      state.item ? `Recipient ${(state.rot % RECIPIENTS.length) + 1}/${RECIPIENTS.length}: ${id}` : ""
    );
    const top = mk("div", "bsp-c-top");
    top.append(sel, info);
    bar.append(top, tapButton("bsp-full"));
    document.body.append(bar);
    document.body.classList.add("bsp-c-pad");
  }

  // ---------- Switcher pill (not part of the design being judged)
  function renderSwitcher() {
    const i = VARIANTS.findIndex((v) => v.key === state.variant);
    const v = VARIANTS[i];
    const pill = mk("div", "bsp-injected bsp-switch");
    const prev = guard(mk("button", "", "◀"), () => cycle(-1));
    const next = guard(mk("button", "", "▶"), () => cycle(1));
    const name = mk("span", "", `${v.key} (${v.name})`);
    const wait = guard(mk("button", "bsp-small", "Waiting"), () => {
      state.preview = state.preview === "waiting" ? null : "waiting";
      render();
    });
    const halt = guard(mk("button", "bsp-small", "Halt"), () => {
      state.preview = state.preview === "halted" ? null : "halted";
      render();
    });
    const st = mk(
      "div",
      "bsp-state",
      `item=${state.item ? state.item.name + " #" + state.item.id : "none"} step=${state.step + 1}/${steps().length} rot=${state.rot} preview=${state.preview || "-"}`
    );
    pill.append(prev, name, next, wait, halt, st);
    document.body.append(pill);
  }

  function cycle(d) {
    const i = VARIANTS.findIndex((v) => v.key === state.variant);
    state.variant = VARIANTS[(i + d + VARIANTS.length) % VARIANTS.length].key;
    localStorage.setItem(KEY + "variant", state.variant);
    state.item = null;
    state.step = 0;
    state.rot = 0;
    state.preview = null;
    if (window.__fixture) window.__fixture.reset();
    render();
  }

  let rendering = false;
  function render() {
    rendering = true;
    clear();
    document.body.classList.remove("bsp-c-pad", "bsp-e-pad");
    if (state.variant === "A") renderA();
    if (state.variant === "B") renderB(false);
    if (state.variant === "D") renderB(true);
    if (state.variant === "E") renderE();
    if (state.variant === "C") renderC();
    renderSwitcher();
    // Drop the mutations that this render caused.
    observer.takeRecords();
    rendering = false;
  }

  // Torn replaces rows (lazy load, getCategoryList, TornTools). Inject again
  // when a change removes our elements or adds rows or Send boxes.
  const observer = new MutationObserver((muts) => {
    if (rendering) return;
    const relevant = muts.some((m) =>
      [...m.addedNodes, ...m.removedNodes].some(
        (n) => n.nodeType === 1 && !n.classList.contains("bsp-injected") && !n.closest?.(".bsp-injected")
      )
    );
    if (relevant) render();
  });
  observer.observe(document.body, { childList: true, subtree: true });

  document.addEventListener("keydown", (e) => {
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    if (e.key === "ArrowLeft") cycle(-1);
    if (e.key === "ArrowRight") cycle(1);
  });
  window.addEventListener("resize", () => (state.variant === "C" || state.variant === "E") && render());

  const css = document.createElement("style");
  css.textContent = `
    .bsp-tap { display:block; min-height:44px; padding:6px 10px; font:bold 14px/1.2 Arial,sans-serif;
      color:#fff; background:#2a7d2a; border:2px solid #9f9; border-radius:6px; cursor:pointer;
      text-align:center; white-space:normal; overflow-wrap:anywhere; }
    .bsp-tap:disabled { background:#555; border-color:#888; color:#ccc; }
    .bsp-tap.bsp-halted { background:#8a1f1f; border-color:#f99; }
    .bsp-full { width:100%; box-sizing:border-box; }
    .bsp-link { display:inline-block; margin:2px 4px; font-size:12px; color:#9cf; cursor:pointer; text-decoration:underline; }
    .bsp-a { display:flex; align-items:center; gap:4px; padding:2px 4px; background:rgba(42,125,42,.15); }
    .bsp-a .bsp-tap { flex:1; }
    .bsp-rel { position:relative; }
    .bsp-a-chip { position:absolute; top:5px; right:50px; z-index:5; padding:0; background:none; }
    .bsp-chip { font:bold 11px Arial,sans-serif; padding:2px 8px; min-height:24px; color:#cfc; background:#244; border:1px solid #6a6; border-radius:10px; cursor:pointer; }
    .bsp-b { margin-top:6px; padding:4px; border-top:1px dashed #6a6; }
    .bsp-d { display:flex; align-items:center; gap:6px; margin:0 0 6px; padding:0; border:0; }
    .bsp-d.bsp-b-orphan { padding:4px; }
    .bsp-compact { flex:1; min-height:30px; padding:3px 8px; font-size:12px; border-width:1px; }
    .bsp-b-orphan { border:1px dashed #6a6; }
    .bsp-warn { padding:6px; font:bold 12px Arial,sans-serif; color:#fc6; }
    .bsp-hint { padding:6px; font:12px Arial,sans-serif; color:#cfc; background:rgba(42,125,42,.15); }
    .bsp-c { position:fixed; bottom:0; left:0; width:100%; z-index:99998; box-sizing:border-box;
      padding:6px; background:#1b1b1b; border-top:2px solid #6a6; box-shadow:0 -2px 8px #000; }
    .bsp-c-top { display:flex; gap:6px; align-items:center; margin-bottom:4px; }
    .bsp-select { flex:1; min-width:0; min-height:30px; font-size:13px; }
    .bsp-info { font:12px Arial,sans-serif; color:#ccc; white-space:nowrap; }
    .bsp-e { position:fixed; bottom:0; left:0; width:100%; z-index:99998; box-sizing:border-box;
      padding:4px 6px 6px; background:#1b1b1b; border-top:2px solid #6a6; box-shadow:0 -2px 8px #000; }
    .bsp-e .bsp-tap { min-height:36px; }
    .bsp-e-top { display:flex; align-items:center; gap:6px; margin-bottom:3px; }
    .bsp-e-top .bsp-info { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; }
    .bsp-x { width:30px; height:26px; font:bold 18px/1 Arial,sans-serif; color:#fff; background:#444;
      border:1px solid #888; border-radius:4px; cursor:pointer; }
    body.bsp-e-pad { padding-bottom:80px !important; }
    body.bsp-c-pad { padding-bottom:110px !important; }
    .bsp-switch { position:fixed; top:4px; left:50%; transform:translateX(-50%); z-index:99999;
      display:flex; flex-wrap:wrap; justify-content:center; align-items:center; gap:4px; max-width:96vw;
      padding:4px 8px; background:#d0f; color:#fff; font:bold 12px Arial,sans-serif;
      border-radius:14px; box-shadow:0 2px 8px #000; }
    .bsp-switch button { background:#fff; color:#808; border:0; border-radius:8px; padding:2px 8px; font-weight:bold; cursor:pointer; }
    .bsp-switch .bsp-small { font-size:10px; }
    .bsp-state { flex-basis:100%; text-align:center; font:10px monospace; }
  `;
  document.head.append(css);

  render();
})();
