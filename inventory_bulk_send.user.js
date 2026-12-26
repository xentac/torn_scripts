// ==UserScript==
// @name         Inventory Bulk Send
// @namespace    xentac
// @version      0.3.0
// @description  Send one item each to a list of players. Every Tap on the button does exactly one click or one field fill on Torn's Send form.
// @author       xentac [3354782]
// @license      MIT
// @match        https://www.torn.com/item.php*
// @grant        none
// ==/UserScript==

(function () {
  "use strict";

  const STORE = "xentac-bulk-send:";

  const state = {
    item: null, // the Sending item: { id, name }
    rot: 0, // rotation index into the Recipient list
    waiting: null, // the label of the step just clicked, until Torn answers
    pending: null, // the Recipient of the Send in progress
    lastRefused: false, // the Refusal guard: the last finished Send was refused
    dropped: null, // the Recipient dropped after the Refusal on screen
    halt: null, // why the script halted, until the next Tap clears it
    stopped: false, // Stop was tapped; hide until the Send box closes
    emptied: false, // drops emptied the Recipient list
    panelOpen: false,
    lastYes: null, // when the script last clicked Yes (memory only)
  };

  let tick = null; // the timer that updates the Send period countdown

  function loadRecipients() {
    try {
      const v = JSON.parse(localStorage.getItem(STORE + "recipients") || "[]");
      return Array.isArray(v) ? v.map(String) : [];
    } catch {
      return [];
    }
  }

  function saveRecipients(list) {
    localStorage.setItem(STORE + "recipients", JSON.stringify(list.map(Number)));
  }

  // Remove every entry with this ID, and keep the place in the rotation:
  // the run goes on with the entry after the dropped one.
  function drop(id) {
    const list = loadRecipients();
    const at = list.length ? state.rot % list.length : 0;
    state.rot = list.slice(0, at).filter((r) => r !== id).length;
    const left = list.filter((r) => r !== id);
    saveRecipients(left);
    state.dropped = id;
    if (!left.length) state.emptied = true;
  }

  // One Recipient line to a player ID, or null. Accepts "123",
  // "profiles.php?XID=123" (or a full profile link), and "Name [123]".
  function parseRecipient(line) {
    const t = line.trim();
    let m = t.match(/^(\d+)$/) || t.match(/profiles\.php\?XID=(\d+)/) || t.match(/^.+\[(\d+)\]$/);
    return m ? m[1] : null;
  }

  function loadMessage() {
    return localStorage.getItem(STORE + "message") || "";
  }

  // The Send period in seconds. Unset or bad means the default, 5.
  function loadPeriod() {
    const v = localStorage.getItem(STORE + "period");
    const n = v == null ? NaN : Number(v);
    return Number.isFinite(n) && n >= 0 ? n : 5;
  }

  // A Send period from the panel, or null if it is not 0 or more.
  function parsePeriod(text) {
    const t = text.trim();
    return /^(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null;
  }

  // Milliseconds left in the Send period, or 0.
  function periodLeft() {
    if (state.lastYes == null) return 0;
    return Math.max(0, loadPeriod() * 1000 - (Date.now() - state.lastYes));
  }

  function currentRecipient(list) {
    return list.length ? list[state.rot % list.length] : null;
  }

  // A row is a direct child of the list. Some action buttons inside a row
  // (for example "dump") also have data-item.
  const ROWS = "ul.items-cont > li[data-item]";
  const BOX = "div.cont-wrap > div.action-wrap.send-act";

  // Torn hides some parts (the Message field, a closed error box). The
  // exact way Torn hides the Message field was not recorded, so this
  // checks the common ways.
  function isShown(el) {
    if (el.type === "hidden") return false;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      if (e.hidden || getComputedStyle(e).display === "none") return false;
    }
    return true;
  }

  function openBoxes() {
    return [...document.querySelectorAll(`${ROWS} ${BOX}`)].filter(isShown);
  }

  // data-sort is not the name (it reads "1 Bunch of Flowers").
  function rowName(li) {
    const send = li.querySelector('li.send[data-action="send"]');
    return (send && send.getAttribute("data-name")) || "";
  }

  class Halt {
    constructor(reason) {
      this.reason = reason;
    }
  }

  function halt(reason) {
    throw new Halt(reason);
  }

  // All matches of `sel` inside `root` that are Torn's (not the script's).
  function all(root, sel) {
    return [...root.querySelectorAll(sel)].filter((el) => !el.closest("[data-bsx]"));
  }

  // The one match of `sel` inside `root`, or a halt.
  function one(root, sel, what) {
    const found = all(root, sel);
    if (found.length === 0) halt(`${what} not found`);
    if (found.length > 1) halt(`${what} found ${found.length} times`);
    return found[0];
  }

  // Torn keeps the same row in more than one list (for example a hidden
  // list of all items). Only rows shown on screen count.
  function shownRows() {
    return all(document, `${ROWS}[data-item="${state.item.id}"]`).filter(isShown);
  }

  function itemRow() {
    const rows = shownRows();
    if (rows.length === 0) halt("the item row not found");
    if (rows.length > 1) halt(`the item row found ${rows.length} times`);
    return rows[0];
  }

  // The open Send box in a row, or null.
  function rowBox(li) {
    const boxes = all(li, BOX).filter(isShown);
    if (boxes.length > 1) halt("more than one Send box in the row");
    return boxes[0] || null;
  }

  // A box with no form holds Torn's result: a success or a Refusal.
  function resultOf(box) {
    if (all(box, "form").length) return null;
    const p = all(box, "p")[0];
    if (!p) halt("the result box has no text");
    const text = p.textContent.trim();
    if (!text.startsWith("You sent")) return { sent: false, text };
    const b = all(p, "b")[0];
    if (!b || b.textContent.trim() !== state.item.name) halt("the success text names another item");
    return { sent: true, text };
  }

  // Take in the result of a Send, once.
  function absorb() {
    if (!state.item) return;
    try {
      const box = rowBox(itemRow());
      if (!box) return;
      // The player can click SEND by hand. A confirm form for the current
      // Recipient means that a Send is in progress.
      const rec = currentRecipient(loadRecipients());
      const confirm = all(box, "form[data-confirm='1'] input[name=userID]");
      if (state.pending == null && confirm.length === 1 && confirm[0].value === rec) {
        state.pending = rec;
      }
      const result = resultOf(box);
      if (!result) return;
      if (state.pending == null) return;
      const id = state.pending;
      state.pending = null;
      if (result.sent) {
        state.rot++;
        state.lastRefused = false;
      } else if (state.lastRefused) {
        // Two in a row: the cause is probably the player's own state.
        state.halt = result.text;
      } else {
        drop(id);
        state.lastRefused = true;
      }
    } catch (e) {
      if (!(e instanceof Halt)) throw e;
    }
  }

  // Read the page and decide the next step: { label, click } or
  // { label, run }. A halt comes back as a step with only a label.
  function decide() {
    try {
      return decideStep();
    } catch (e) {
      if (e instanceof Halt) return { label: `Halted: ${e.reason}` };
      throw e;
    }
  }

  function decideStep() {
    if (openBoxes().length > 1) halt("more than one Send box is open");
    const list = loadRecipients();
    const message = loadMessage();
    const li = itemRow();
    const box = rowBox(li);
    const rec = currentRecipient(list);
    const result = box && resultOf(box);
    const name = state.item.name;

    if (result && result.sent && li.classList.contains("remove-act")) {
      // The last item went. Close removes the row; then the script hides
      // until the player opens Send on another item.
      const close = one(box, "a.close-act", "the Close link");
      if (close.textContent.trim() !== "Close") halt("the Close link is not Close");
      return { label: "Close", click: close, after: () => (state.item = null) };
    }

    if (result && !result.sent) {
      const close = one(box, "a.close-act", "the Close link");
      if (close.textContent.trim() !== "Close") halt("the Close link is not Close");
      const label = state.dropped ? `Dropped [${state.dropped}]. Close` : "Close";
      return { label, click: close };
    }

    if (!list.length) {
      const label = state.emptied ? "No Recipients left. Edit list" : "Add Recipients";
      return { label, panel: true };
    }

    if (!box || result) {
      const open = one(
        li,
        `li.send[data-action="send"][data-id="${state.item.id}"] button.option-send`,
        "the Send button",
      );
      if (open.getAttribute("aria-label") !== `Send ${name}`) {
        halt("the Send button names another item");
      }
      return { label: `Open Send: ${name}`, click: open };
    }

    const confirm = all(box, "form[data-confirm='1']");
    if (confirm.length > 1) halt("more than one confirm form");
    if (confirm.length) {
      const f = confirm[0];
      if (one(f, "input[name=userID]", "the confirm User ID").value !== rec) {
        halt(`the confirm form User ID is not ${rec}`);
      }
      if (one(f, "input[name=amount]", "the confirm amount").value !== "1") {
        halt("the confirm amount is not 1");
      }
      if (one(f, "input[name=tag]", "the confirm Message").value !== message) {
        halt("the confirm Message is not your Message");
      }
      if (!one(f, "input[name=XID]", "the confirm XID").value) halt("the confirm XID is empty");
      const names = all(f, "p b");
      if (!names[0] || names[0].textContent.trim() !== name) {
        halt("the confirm text names another item");
      }
      const yes = one(f, "a.next-act", "the Yes link");
      if (yes.textContent.trim() !== "Yes") halt("the Yes link is not Yes");
      const player = names[1] ? names[1].textContent.trim() : "?";
      const label = `Confirm: ${name} to ${player} [${rec}]`;
      // In the Send period, the step is still Confirm (see the wait in
      // render), but it shows the countdown and does nothing.
      const left = periodLeft();
      if (left > 0) return { label: `Wait ${Math.ceil(left / 1000)}s: Confirm`, step: label, wait: left };
      return { label, click: yes, pending: rec, yes: true };
    }

    const form = one(box, "form[method=post]:not([data-confirm])", "the Send form");
    const userID = one(form, "input[name=userID]", "the User ID field");
    const tag = one(form, "input[name=tag]", "the Message field");
    if (userID.value === "") {
      return { label: `Fill ID [${rec}]`, run: () => (userID.value = rec) };
    }
    if (userID.value !== rec) halt(`User ID field holds "${userID.value}" and not ${rec}`);
    if (message) {
      if (!isShown(tag)) {
        return { label: "Add message", click: one(form, "a.action-message", "Add message") };
      }
      if (tag.value === "") {
        return { label: "Fill Message", run: () => (tag.value = message) };
      }
    }
    if (tag.value !== message) halt(`Message field holds "${tag.value}" and not your Message`);
    if (one(form, "input[name=itemID]", "the item ID").value !== state.item.id) {
      halt("the form is for another item");
    }
    const heading = one(box, "#wai-action-desc .bold", "the form heading");
    if (heading.textContent.trim() !== name) halt("the form heading names another item");
    const amounts = all(form, "input.amount");
    if (amounts.length !== 2 || amounts.some((a) => a.value !== "1")) halt("the amount is not 1");
    // Both amount fields carry data-max (the count owned).
    const maxes = all(form, "input.amount[data-max]");
    if (!maxes.length || maxes.some((m) => !(Number(m.getAttribute("data-max")) >= 1))) {
      halt("the amount is not 1 or more");
    }
    const send = one(form, "input.torn-btn[type=submit]", "the SEND button");
    if (send.value !== "SEND") halt("the SEND button is not SEND");
    return { label: `SEND to [${rec}]`, click: send, pending: rec };
  }

  // ---------- UI

  function mk(tag, attrs, text) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    if (text != null) el.textContent = text;
    return el;
  }

  const holder = mk("div", { "data-bsx": "holder", class: "bsx-holder" });
  const button = mk("button", { "data-bsx": "tap", type: "button", class: "bsx-tap", title: "Key: `" });
  const links = mk("span", { class: "bsx-links" });
  const stopLink = mk("a", { href: "#", class: "bsx-link" }, "Stop");
  const listLink = mk("a", { href: "#", class: "bsx-link" }, "List");
  links.append(stopLink, listLink);
  holder.append(button, links);

  // ---------- List panel

  const panel = mk("div", { "data-bsx": "panel", class: "bsx-panel" });
  const recipientsBox = mk("textarea", {
    rows: "6",
    class: "bsx-recipients",
    placeholder: "One per line: 123, Name [123], or a profile link",
  });
  const messageBox = mk("input", { type: "text", class: "bsx-message", placeholder: "Message (optional)" });
  const periodBox = mk("input", { type: "text", inputmode: "decimal", class: "bsx-period" });
  const countLine = mk("div", { class: "bsx-count" });
  const errorLine = mk("div", { class: "bsx-error" });
  const saveButton = mk("button", { type: "button", class: "bsx-save" }, "Save");
  const cancelButton = mk("button", { type: "button", class: "bsx-cancel" }, "Cancel");
  const panelButtons = mk("div", { class: "bsx-panel-buttons" });
  panelButtons.append(saveButton, cancelButton);
  panel.append(
    mk("label", {}, "Recipients"),
    recipientsBox,
    mk("label", {}, "Message"),
    messageBox,
    mk("label", {}, "Seconds between Sends"),
    periodBox,
    countLine,
    errorLine,
    panelButtons,
  );
  panel.hidden = true;
  holder.append(panel);

  function openPanel() {
    const list = loadRecipients();
    recipientsBox.value = list.join("\n");
    messageBox.value = loadMessage();
    periodBox.value = String(loadPeriod());
    countLine.textContent = `${list.length} Recipients`;
    errorLine.textContent = "";
    state.panelOpen = true;
  }

  listLink.addEventListener("click", (e) => {
    e.preventDefault();
    if (state.panelOpen) state.panelOpen = false;
    else openPanel();
    render();
  });

  saveButton.addEventListener("click", () => {
    const ids = [];
    const bad = [];
    recipientsBox.value.split("\n").forEach((line, i) => {
      if (!line.trim()) return;
      const id = parseRecipient(line);
      if (id) ids.push(id);
      else bad.push(i + 1);
    });
    if (bad.length) {
      errorLine.textContent = `Not saved. Bad ${bad.length > 1 ? "lines" : "line"}: ${bad.join(", ")}`;
      return;
    }
    const period = parsePeriod(periodBox.value);
    if (period == null) {
      errorLine.textContent = "Not saved. Seconds between Sends must be a number, 0 or more";
      return;
    }
    saveRecipients(ids);
    localStorage.setItem(STORE + "message", messageBox.value.trim());
    localStorage.setItem(STORE + "period", String(period));
    state.rot = 0;
    state.emptied = false;
    state.panelOpen = false;
    render();
  });

  cancelButton.addEventListener("click", () => {
    state.panelOpen = false;
    render();
  });

  // End the bulk send. The rotation keeps its place.
  function forget() {
    Object.assign(state, {
      item: null,
      pending: null,
      dropped: null,
      halt: null,
      waiting: null,
      panelOpen: false,
    });
  }

  stopLink.addEventListener("click", (e) => {
    e.preventDefault();
    forget();
    state.stopped = true;
    render();
  });

  // Torn's row accordion must not see our taps.
  for (const t of ["pointerdown", "mousedown", "touchstart", "click"]) {
    holder.addEventListener(t, (e) => e.stopPropagation());
  }
  button.addEventListener("click", (e) => {
    e.preventDefault();
    onTap();
  });
  // A held Enter clicks a focused button again and again. One press is one Tap.
  button.addEventListener("keydown", (e) => {
    if (e.repeat && e.key === "Enter") e.preventDefault();
  });

  // The Tap key is the key left of 1. It works on the whole page, because
  // the button loses focus each time Torn replaces the Send box. It goes
  // through the button, so a disabled button ignores it. While a field has
  // focus (chat, Torn's form, the List panel), the key only types.
  const FIELDS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
  document.addEventListener("keydown", (e) => {
    if (e.code !== "Backquote" || e.repeat) return;
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const at = e.composedPath()[0];
    if (at.closest && at.closest(FIELDS)) return;
    if (!button.isConnected) return;
    e.preventDefault();
    button.click();
  });

  function onTap() {
    if (state.waiting) return;
    absorb();
    if (state.halt) {
      // Clearing a halt only reads the page again.
      state.halt = null;
      render();
      return;
    }
    const d = decide();
    // The step done must be the step the label named.
    if (d.label === button.textContent) {
      if (d.panel) openPanel();
      if (d.run) d.run();
      if (d.click) {
        state.waiting = d.label;
        if (d.pending != null) state.pending = d.pending;
        if (d.yes) state.lastYes = Date.now();
        d.click.click();
      }
      if (d.after) d.after();
    }
    render();
  }

  // The button sits first in the open Send box, or first in the row's
  // empty content area between Sends, so it stays in the same spot.
  function place() {
    const li = shownRows()[0];
    if (!li) {
      holder.remove();
      return;
    }
    const box = all(li, BOX).filter(isShown)[0];
    const spot = box || li.querySelector("div.cont-wrap");
    if (!spot) holder.remove();
    else if (spot.firstElementChild !== holder) spot.prepend(holder);
  }

  // From Fill ID until Yes succeeds, the Recipient must not change.
  function sendInProgress() {
    if (state.pending != null) return true;
    const li = shownRows()[0];
    const box = li && all(li, BOX).filter(isShown)[0];
    if (!box) return false;
    if (all(box, "form[data-confirm='1']").length) return true;
    return all(box, "form input[name=userID]").some((i) => i.value !== "");
  }

  // Send boxes that the script does not drive get a notice and no button.
  function notices(boxes) {
    document.querySelectorAll("[data-bsx=notice]").forEach((n) => n.remove());
    for (const box of boxes) {
      const li = box.closest("li[data-item]");
      let text = null;
      if (state.item && li.getAttribute("data-item") !== state.item.id) {
        text = `Bulk send is on for ${state.item.name}. Tap Stop to change items.`;
      } else if (!state.item && !state.stopped && boxes.length > 1) {
        text = "Halted: more than one Send box is open";
      }
      if (text) box.prepend(mk("div", { "data-bsx": "notice", class: "bsx-notice" }, text));
    }
  }

  let rendering = false;
  function render() {
    rendering = true;
    try {
      const boxes = openBoxes();
      if (state.stopped && boxes.length === 0) state.stopped = false;
      // The row went away (the player closed the last item by hand, or
      // changed category), or the player collapsed it. Both work like Stop:
      // the next Send box opened starts a new run.
      if (state.item) {
        const rows = shownRows();
        const cont = rows.length === 1 && rows[0].querySelector("div.cont-wrap");
        if (!rows.length || (cont && !isShown(cont))) forget();
      }
      const li0 = boxes.length === 1 && boxes[0].closest("li[data-item]");
      // A row with remove-act has no items left, and Torn removes it on Close.
      if (!state.item && !state.stopped && li0 && !li0.classList.contains("remove-act")) {
        const li = li0;
        state.item = { id: li.getAttribute("data-item"), name: rowName(li) };
      }
      notices(boxes);
      panel.hidden = !state.panelOpen;
      if (!state.item) {
        state.waiting = null;
        holder.remove();
        return;
      }
      absorb();
      if (!openBoxes().some((b) => b.closest(`li[data-item="${state.item.id}"]`))) {
        state.dropped = null; // the error box is closed
      }
      const d = decide();
      clearTimeout(tick);
      tick = null;
      if (d.wait) {
        // Render again when the shown number of seconds goes down.
        const ms = d.wait - (Math.ceil(d.wait / 1000) - 1) * 1000;
        tick = setTimeout(render, ms);
      }
      // Wait until the page leads to another step than the one clicked.
      if (state.halt || (d.step || d.label) !== state.waiting) state.waiting = null;
      if (state.waiting) {
        button.textContent = "Waiting…";
        button.disabled = true;
      } else if (state.halt) {
        button.textContent = `Halted: ${state.halt}`;
        button.disabled = false;
      } else {
        button.textContent = d.label;
        // In the Send period, Taps do nothing.
        button.disabled = !!d.wait;
      }
      const busy = sendInProgress();
      listLink.hidden = busy;
      if (busy) state.panelOpen = false;
      panel.hidden = !state.panelOpen;
      place();
    } finally {
      observer.takeRecords();
      rendering = false;
    }
  }

  const observer = new MutationObserver(() => {
    if (!rendering) render();
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "style", "hidden", "type"],
  });

  const css = document.createElement("style");
  css.textContent = `
    .bsx-holder { display:flex; flex-wrap:wrap; align-items:flex-start; gap:4px 6px; margin:0 0 6px; }
    .bsx-tap { flex:1 1 0; min-width:0; min-height:30px; padding:4px 8px; box-sizing:border-box;
      font:bold 12px/1.3 Arial,sans-serif; color:#fff; background:#2a7d2a; border:1px solid #9f9;
      border-radius:5px; cursor:pointer; text-align:center; white-space:normal; overflow-wrap:anywhere; }
    @media (hover:hover) and (pointer:fine) {
      .bsx-tap::after { content:"\`"; display:inline-block; margin-left:8px; padding:0 4px; height:16px; font:bold 20px/24px monospace;
        vertical-align:middle; border:1px solid currentColor; border-radius:3px; opacity:.7; }
    }
    .bsx-tap:disabled { background:#555; border-color:#888; color:#ccc; cursor:default; }
    .bsx-links { display:flex; gap:6px; line-height:30px; }
    .bsx-link { font-size:12px; color:#9cf; cursor:pointer; text-decoration:underline; }
    .bsx-link[hidden] { display:none; }
    .bsx-panel { flex-basis:100%; display:flex; flex-direction:column; gap:4px; padding:6px;
      font:12px Arial,sans-serif; color:#ddd; background:rgba(0,0,0,.25); border-radius:5px; }
    .bsx-panel[hidden] { display:none; }
    .bsx-panel textarea, .bsx-panel input { width:100%; box-sizing:border-box; font-size:13px; }
    .bsx-error { color:#f88; }
    .bsx-panel-buttons { display:flex; gap:6px; }
    .bsx-panel-buttons button { min-height:30px; padding:4px 14px; font:bold 12px Arial,sans-serif;
      color:#fff; border-radius:5px; cursor:pointer; }
    .bsx-save { background:#2a7d2a; border:1px solid #9f9; }
    .bsx-cancel { background:#444; border:1px solid #888; }
    .bsx-notice { padding:6px; margin:0 0 6px; font:bold 12px Arial,sans-serif; color:#fc6; }
  `;
  document.head.append(css);

  render();
})();
