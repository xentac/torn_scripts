// Test harness: a fake Torn Inventory page in jsdom, with the real
// userscript loaded into it. The fake page is inert. Torn's responses are
// faked by the test with the `torn.*` helpers, which swap the Send box HTML
// the way Torn does. The markup follows the recordings in issues #2 and #6.
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { JSDOM, VirtualConsole } = require("jsdom");

const SCRIPT = fs.readFileSync(
  path.join(__dirname, "..", "inventory_bulk_send.user.js"),
  "utf8",
);

const STORE = "xentac-bulk-send:";

const DEFAULT_ITEMS = [
  { id: 263, name: "Bunch of Flowers", qty: 99 },
  { id: 260, name: "Dahlia", qty: 5 },
];

function rowHtml({ id, name, qty }) {
  return `
    <li class="tt-overlay-ignore" data-item="${id}" data-category="Flower" data-sort="1 ${name}" data-qty="${qty}">
      <div class="thumbnail-wrap"></div>
      <div class="title-wrap"><span class="name">${name}</span><span class="qty bold">x${qty}</span></div>
      <div class="cont-wrap">
        <div class="actions right">
          <ul class="actions-wrap">
            <li class="left" data-action="use"><span class="icon-h"><button class="option-use">Use</button></span></li>
            <li class="left send" data-action="send" data-id="${id}" data-name="${name}"><span class="icon-h"><button class="option-send wai-btn" aria-label="Send ${name}">Send</button></span></li>
            <li class="left dump" data-action="dump" data-item="${id}" data-id="${id}"><span class="icon-h"></span></li>
            <li class="clear"></li>
          </ul>
        </div>
      </div>
      <div class="clear"></div>
    </li>`;
}

// With `instant: true`, the fake page answers the clicks that send no
// request at once, inside the click, the way Torn does: "Add message" shows
// the field, Close on an error box hides it, and Close on the last item
// removes the row.
// `period` is the saved Send period in seconds. It is "0" unless the test
// gives one, so that other tests do not wait. With null, nothing is saved.
// With `clock: true`, Date.now() is fake and moves only with `advance`.
function page({
  recipients,
  message,
  storage,
  items = DEFAULT_ITEMS,
  instant = false,
  period = storage ? undefined : "0",
  clock = false,
} = {}) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => errors.push(e));
  vc.on("error", (e) => errors.push(e));

  const dom = new JSDOM(
    `<!doctype html><html><head></head><body>
      <div class="content-wrapper">
        <ul class="items-cont current-cont" id="flowers-items">
          ${items.map(rowHtml).join("")}
        </ul>
      </div>
    </body></html>`,
    {
      url: "https://www.torn.com/item.php#flowers-items",
      runScripts: "outside-only",
      virtualConsole: vc,
    },
  );
  const { window } = dom;
  const doc = window.document;

  // Forms never navigate in the fixture.
  doc.addEventListener("submit", (e) => e.preventDefault());

  if (storage) {
    for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, v);
  }
  if (recipients) {
    window.localStorage.setItem(STORE + "recipients", JSON.stringify(recipients));
  }
  if (message != null) window.localStorage.setItem(STORE + "message", message);
  if (period != null) window.localStorage.setItem(STORE + "period", String(period));

  let now = 1_000_000;
  if (clock) window.Date.now = () => now;

  if (instant) {
    doc.addEventListener("click", (e) => {
      const t = e.target;
      const li = t.closest && t.closest("li[data-item]");
      if (!li) return;
      if (t.matches("a.action-message")) {
        li.querySelector("div.message-wrap").style.display = "";
      } else if (t.matches("a.close-act.remove-act")) {
        li.remove();
      } else if (t.matches("a.close-act:not(.refresh-act)") && !t.closest("form")) {
        t.closest("div.action-wrap.send-act").style.display = "none";
      }
    });
  }

  // Every click on an element that is not the script's own UI.
  let clicks = [];
  window.addEventListener(
    "click",
    (e) => {
      if (!isScriptUi(e.target)) clicks.push(e.target);
    },
    true,
  );

  function isScriptUi(el) {
    return !!(el && el.closest && el.closest("[data-bsx]"));
  }

  function row(id) {
    return doc.querySelector(`ul.items-cont.current-cont > li[data-item="${id}"]`);
  }
  function setBox(id, html) {
    for (const old of cont(id).querySelectorAll("div.action-wrap.send-act")) old.remove();
    cont(id).insertAdjacentHTML("beforeend", html);
  }
  function cont(id) {
    return row(id).querySelector("div.cont-wrap");
  }
  function itemName(id) {
    return row(id).querySelector("li.send").getAttribute("data-name");
  }

  // Values of Torn's own fields, to see fills (a fill fires no events).
  function fieldValues() {
    const out = new Map();
    for (const el of doc.querySelectorAll("input, textarea")) {
      if (!isScriptUi(el)) out.set(el, el.value);
    }
    return out;
  }

  // With the fake clock, timers of 1 ms or more wait for `advance`.
  const timers = new Set();
  if (clock) {
    const realSet = window.setTimeout.bind(window);
    const realClear = window.clearTimeout.bind(window);
    window.setTimeout = (fn, ms = 0) => {
      if (!(ms >= 1)) return realSet(fn, ms);
      const t = { fn, at: now + ms };
      timers.add(t);
      return t;
    };
    window.clearTimeout = (t) => (timers.has(t) ? timers.delete(t) : realClear(t));
  }

  window.eval(SCRIPT);

  const flush = () => new Promise((r) => window.setTimeout(r, 0));

  function failOnErrors() {
    if (errors.length) {
      const e = errors.splice(0);
      throw new Error("Errors in the page: " + e.map((x) => x.stack || x).join("\n"));
    }
  }

  const ui = {
    holder() {
      return doc.querySelector("[data-bsx=holder]");
    },
    button() {
      return doc.querySelector("[data-bsx=holder] button[data-bsx=tap]");
    },
    label() {
      const b = ui.button();
      return b && b.isConnected ? b.textContent : null;
    },
    link(text) {
      return [...doc.querySelectorAll("[data-bsx=holder] a")].find(
        (a) => a.textContent === text && !a.hidden,
      );
    },
    notices() {
      return [...doc.querySelectorAll("[data-bsx=notice]")].map((n) => n.textContent);
    },
    panel() {
      return doc.querySelector("[data-bsx=panel]");
    },
  };

  // One Tap on the script's button. Returns the one interaction with
  // Torn's page ({click: el} or {fill: el, value}) or null. Fails if a Tap
  // caused more than one interaction.
  async function tap() {
    const b = ui.button();
    assert.ok(b && b.isConnected, "the script button is on the page");
    return interaction(() => b.click());
  }

  // One keydown on the element with focus: the Tap key, unless `init` says
  // otherwise. Returns the same as `tap`.
  async function press(init = {}) {
    return interaction(() => keydown(init));
  }

  function keydown(init = {}) {
    const e = new window.KeyboardEvent("keydown", {
      code: "Backquote",
      key: "`",
      bubbles: true,
      cancelable: true,
      composed: true,
      ...init,
    });
    doc.activeElement.dispatchEvent(e);
    return e;
  }

  async function interaction(act) {
    const before = fieldValues();
    clicks = [];
    act();
    const after = fieldValues();
    const fills = [];
    for (const [el, v] of after) {
      if (before.has(el) && before.get(el) !== v) fills.push({ fill: el, value: v });
    }
    const all = [...clicks.map((c) => ({ click: c })), ...fills];
    clicks = [];
    failOnErrors();
    assert.ok(all.length <= 1, `one Tap caused ${all.length} interactions`);
    await flush();
    failOnErrors();
    return all[0] || null;
  }

  async function clickLink(text) {
    const a = ui.link(text);
    assert.ok(a, `link "${text}" is visible`);
    clicks = [];
    a.click();
    const n = clicks.length;
    clicks = [];
    assert.equal(n, 0, `the "${text}" link clicked something on Torn's page`);
    await flush();
    failOnErrors();
  }

  // Torn's responses, faked by swapping HTML the way Torn does.
  const torn = {
    row,
    async openForm(id) {
      const name = itemName(id);
      setBox(id, `
        <div class="action-wrap send-act">
          <button class="close-icon" aria-label="Close"></button>
          <h5 id="wai-action-desc">Who would you like to send your <span class="bold">${name}</span> to?</h5>
          <form method="post">
            <a class="action-message" href="#">Add message</a>
            <div class="message-wrap" style="display: none;"><input class="message m-top5" name="tag" maxlength="200" value=""></div>
            <div>
              <input id="ac-search-0" class="user-id ac-search" name="userID" placeholder="User ID" value="">
              <input class="amount input-money" value="1" data-max="${row(id).getAttribute("data-qty")}">
              <input class="amount m-top5 input-money" type="hidden" name="amount" value="1" data-max="${row(id).getAttribute("data-qty")}">
              <input type="hidden" name="itemID" value="${id}">
            </div>
            <div class="btn-wrap"><input class="torn-btn" type="submit" value="SEND"></div>
          </form>
        </div>`);
      await flush();
    },
    async showMessage(id) {
      cont(id).querySelector("div.message-wrap").style.display = "";
      await flush();
    },
    async confirm(id, { userID, player = "Alice", tag = "", xid = "987654321", amount = "1", item } = {}) {
      const name = item || itemName(id);
      const msg = tag ? ` with the message: ${tag}` : "";
      setBox(id, `
        <div class="action-wrap send-act">
          <form method="post" data-confirm="1">
            <p>Are you sure you want to send a <b>${name}</b> to <b>${player}</b>${msg}?</p>
            ${xid == null ? "" : `<input type="hidden" name="XID" value="${xid}">`}
            <input type="hidden" name="userID" value="${userID}">
            <input type="hidden" name="tag" value="${tag}">
            <input type="hidden" name="amount" value="${amount}">
            <a class="close-act t-gray3 h" href="#">Close</a>
            <a class="next-act t-blue h" href="#">Yes</a>
          </form>
        </div>`);
      await flush();
    },
    async success(id, { player = "Alice", tag = "", last = false, item } = {}) {
      const name = item || itemName(id);
      const msg = tag ? ` with the message: ${tag}` : ".";
      const extra = last ? " remove-act" : "";
      setBox(id, `
        <div class="action-wrap send-act">
          <p>You sent a <b>${name}</b> to <a href="/profiles.php?XID=1">${player}</a>${msg}</p>
          <p><a class="close-act t-gray3 h${extra} refresh-act" href="#">Close</a></p>
        </div>`);
      const q = row(id).querySelector("span.qty");
      if (last) {
        row(id).classList.add("remove-act");
        q.textContent = "";
        q.classList.add("d-hide");
      } else {
        q.textContent = "x" + (Number(q.textContent.slice(1)) - 1);
      }
      await flush();
    },
    async refuse(id, text = "There is no user with that ID") {
      setBox(id, `
        <div class="action-wrap send-act">
          <p>${text}</p>
          <p><a class="close-act t-gray3 h" href="#">Close</a></p>
        </div>`);
      await flush();
    },
    // Close on an error box hides it (display: none) and sends nothing.
    async hideBox(id) {
      cont(id).querySelector("div.action-wrap.send-act").style.display = "none";
      await flush();
    },
    async closeBox(id) {
      setBox(id, "");
      await flush();
    },
    async removeRow(id) {
      row(id).remove();
      await flush();
    },
    // Something on the page that has nothing to do with the Send.
    async noise() {
      const s = doc.createElement("span");
      doc.querySelector(".content-wrapper").append(s);
      await flush();
    },
  };

  // Move the fake clock, then let the script's timers run.
  async function advance(ms) {
    now += ms;
    await new Promise((r) => setTimeout(r, 0));
    const due = [];
    for (const t of timers) if (t.at <= now) due.push(t);
    for (const t of due) {
      timers.delete(t);
      t.fn();
    }
    await flush();
    failOnErrors();
  }

  function savedRecipients() {
    return JSON.parse(window.localStorage.getItem(STORE + "recipients") || "null");
  }
  function savedMessage() {
    return window.localStorage.getItem(STORE + "message");
  }
  function storageDump() {
    const out = {};
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      out[k] = window.localStorage.getItem(k);
    }
    return out;
  }

  return {
    window,
    doc,
    tap,
    press,
    keydown,
    clickLink,
    flush,
    advance,
    torn,
    ui,
    label: ui.label,
    notices: ui.notices,
    savedRecipients,
    savedMessage,
    storageDump,
    q: (sel) => doc.querySelector(sel),
    within: (id, sel) => row(id).querySelector(sel),
  };
}

module.exports = { page };
