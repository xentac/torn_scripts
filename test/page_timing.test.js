// jsdom has no PerformanceObserver, focus, or userscript manager, so the
// tests stand in for them: they hand entries to the script, move the clock,
// and record what the script would send.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const SCRIPT = fs.readFileSync(path.join(__dirname, "..", "page_timing.user.js"), "utf8");
const SEND_MS = 10_000;

const NAVIGATION = {
  type: "navigate",
  requestStart: 20,
  domainLookupStart: 1,
  domainLookupEnd: 5,
  connectStart: 5,
  connectEnd: 18,
  responseStart: 320,
  responseEnd: 350,
  domInteractive: 600,
  domContentLoadedEventEnd: 650,
  loadEventEnd: 900,
  nextHopProtocol: "h2",
  transferSize: 2048,
  serverTiming: [{ name: "cfOrigin", duration: 250 }],
};

function request(url, fields = {}) {
  return {
    initiatorType: "fetch",
    name: url,
    startTime: 5000,
    requestStart: 5002,
    responseStart: 5202,
    responseEnd: 5210,
    transferSize: 1024,
    ...fields,
  };
}

function page({ url = "https://www.torn.com/page.php?sid=attack&user2ID=3354782", body = "", saved = {} } = {}) {
  const { window } = new JSDOM(`<!doctype html><body>${body}</body>`, { url, runScripts: "outside-only" });
  const p = { window, focus: true, answer: 200, sent: [], calls: [], menu: {}, now: 0, asleep: 0 };
  const observers = {};
  const timers = [];
  for (const [key, value] of Object.entries(saved)) window.localStorage.setItem(key, value);

  Object.defineProperty(window.document, "visibilityState", { get: () => (p.hidden ? "hidden" : "visible") });
  window.document.hasFocus = () => p.focus;
  Object.defineProperty(window, "performance", {
    value: {
      timeOrigin: Date.UTC(2026, 11, 30, 12),
      now: () => p.now,
      getEntriesByType: () => [NAVIGATION],
      getEntriesByName: () => [{ startTime: 500 }],
    },
  });
  window.PerformanceLongAnimationFrameTiming = function () {};
  window.PerformanceObserver = class {
    static supportedEntryTypes = ["resource", "event", "long-animation-frame", "longtask", "largest-contentful-paint"];
    constructor(callback) {
      this.callback = callback;
      this.queue = [];
    }
    observe({ type }) {
      observers[type] = this;
    }
    takeRecords() {
      return this.queue.splice(0);
    }
  };
  // jsdom marks every event that a test makes as not from the player.
  const listeners = {};
  const add = window.addEventListener.bind(window);
  window.addEventListener = (type, run, options) => {
    listeners[type] = run;
    add(type, run, options);
  };
  window.Date.now = () => Date.UTC(2026, 11, 30, 12) + p.asleep + p.now;
  p.input = (type, timeStamp, isTrusted = true) => listeners[type]({ timeStamp, isTrusted });
  window.setTimeout = (run, wait) => timers.push({ run, at: p.now + wait });
  window.setInterval = (run, wait) => timers.push({ run, at: p.now + wait, wait });
  window.GM_registerMenuCommand = (name, run) => (p.menu[name] = run);
  window.GM_xmlhttpRequest = (call) => {
    p.calls.push(call);
    if (p.answer === "none") return call.onerror();
    if (p.answer === 200) p.sent.push(...call.data.split("\n").map((l) => JSON.parse(l)));
    call.onload({ status: p.answer });
  };

  p.watching = (type) => type in observers;
  p.see = (type, ...entries) => observers[type].callback({ getEntries: () => entries });
  p.queue = (type, ...entries) => observers[type].queue.push(...entries);
  p.wait = (time) => {
    const end = p.now + time;
    for (;;) {
      const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      p.now = next.at;
      if (next.wait) next.at += next.wait;
      else timers.splice(timers.indexOf(next), 1);
      next.run();
    }
    p.now = end;
  };
  p.fire = (type) => window.dispatchEvent(new window.Event(type));
  p.of = (kind) => p.sent.filter((r) => r.kind === kind);
  p.saved = () => Object.keys(window.localStorage).filter((k) => k.includes(":saved:"));
  window.eval(SCRIPT);
  return p;
}

test("a page load is sent with its parts", () => {
  const p = page({ body: '<li class="tt-overlay"></li>' });
  p.fire("load");
  p.wait(SEND_MS);
  const [load] = p.of("load");
  assert.equal(load.page, "page?sid=attack");
  assert.equal(load.server_ms, 300);
  assert.equal(load.origin_ms, 250);
  assert.equal(load.load_ms, 900);
  assert.equal(load.torntools, true);
  assert.equal(load._time, "2026-12-30T12:00:00.000Z");
  p.wait(SEND_MS * 3);
  assert.equal(p.of("load").length, 1);
});

test("IDs, names, keys, and other parameters never leave the page", () => {
  const p = page({ url: "https://www.torn.com/factions.php?step=your&ID=12345&name=Duke#/tab=armoury&start=50" });
  p.see(
    "resource",
    request("https://www.torn.com/page.php?sid=UserList&searchname=Duke&rfcv=SECRET"),
    request("https://api.torn.com/v2/faction/12345/members?key=SECRET", { requestStart: 0, responseStart: 0 }),
    request("https://www.torn.com/loader.php?sid=12345"),
    request("https://api.torn.com/user/Duke?selections=basic&key=SECRET"),
    request("https://api.torn.com/v2/Duke"),
    request("https://duke.torn.com/x"),
    request("https://www.torn.com/Duke/SECRET"),
    request("https://www.torn.com/page.php?sid=chat&action=Duke"),
  );
  p.wait(SEND_MS);
  assert.deepEqual(
    p.of("request").map((r) => r.request),
    ["page?sid=UserList", "api faction", "loader", "api user", "api other", "other host", "other", "page?sid=chat"],
  );
  assert.equal(p.sent[0].page, "factions?step=your#armoury");
  assert.doesNotMatch(p.calls.map((c) => c.data).join(), /12345|Duke|SECRET/i);
});

test("requests to other sites and page files are left out", () => {
  const p = page();
  p.see(
    "resource",
    request("https://example.com/x"),
    request("https://nottorn.com/x"),
    request("https://www.torn.com/a.js", { initiatorType: "script" }),
  );
  p.wait(SEND_MS);
  assert.equal(p.sent.length, 0);
});

test("a request right after a click is timed from the click", () => {
  const p = page();
  p.input("click", 4900);
  p.input("click", 4990, false); // another script's click
  p.see("resource", request("https://www.torn.com/page.php"), request("https://www.torn.com/page.php", { startTime: 6000 }));
  p.wait(SEND_MS);
  const [first, second] = p.of("request");
  assert.equal(first.after_click, true);
  assert.equal(first.click_to_data_ms, 310);
  assert.equal(first.input, "pointer");
  assert.equal(second.after_click, false);
  assert.equal("click_to_data_ms" in second, false);
});

test("a slow answer still belongs to the click before the request", () => {
  const p = page();
  p.input("click", 4900);
  p.input("keydown", 7000);
  p.see("resource", request("https://www.torn.com/page.php", { responseEnd: 8000 }));
  p.wait(SEND_MS);
  assert.equal(p.of("request")[0].click_to_data_ms, 3100);
  assert.equal(p.of("request")[0].input, "pointer");
});

test("times stay right after the computer has slept", () => {
  const p = page();
  p.wait(5300);
  p.asleep = 3_600_000;
  p.see("resource", request("https://www.torn.com/page.php"));
  p.wait(SEND_MS);
  assert.equal(p.of("request")[0]._time, "2026-12-30T13:00:05.000Z");
});

test("the events of one click become one record", () => {
  const p = page();
  const event = (name, startTime, duration, processingStart, processingEnd) => ({
    interactionId: 7, name, startTime, duration, processingStart, processingEnd,
  });
  p.see("event", event("pointerdown", 700, 16, 701, 702), { interactionId: 0, name: "mouseover", duration: 500 });
  p.see("event", event("pointerup", 1000, 200, 1003, 1004), event("click", 1000, 200, 1004, 1154));
  p.wait(SEND_MS);
  const clicks = p.of("click");
  assert.equal(clicks.length, 1);
  assert.equal(clicks[0].total_ms, 200);
  assert.equal(clicks[0].delay_ms, 3);
  assert.equal(clicks[0].work_ms, 151);
  assert.equal(clicks[0].paint_ms, 46);
});

test("long frames are split into Torn's scripts, layout, and the rest", () => {
  const p = page();
  assert.equal(p.watching("longtask"), false);
  const scripts = [
    { sourceURL: "https://www.torn.com/builds/app.js", duration: 80 },
    { sourceURL: "", duration: 60 }, // a userscript in the page
  ];
  const frame = { startTime: 1000, duration: 200, blockingDuration: 120, styleAndLayoutStart: 1180, scripts };
  p.see("long-animation-frame", frame, { ...frame, startTime: 2000, styleAndLayoutStart: 2180 });
  p.wait(SEND_MS);
  const [busy] = p.of("busy");
  assert.equal(busy.frames, 2);
  assert.equal(busy.blocking_ms, 240);
  assert.equal(busy.page_script_ms, 160);
  assert.equal(busy.layout_ms, 40);
  assert.equal(busy.other_ms, 200);
});

test("nothing is read or sent while the page is not focused", () => {
  const p = page();
  p.see("resource", request("https://www.torn.com/page.php?sid=before"));
  p.focus = false;
  p.see("resource", request("https://www.torn.com/page.php?sid=away"));
  p.fire("load");
  p.wait(SEND_MS * 2);
  assert.equal(p.calls.length, 0);
  p.focus = true;
  p.hidden = true;
  p.wait(SEND_MS);
  assert.equal(p.calls.length, 0);
  p.hidden = false;
  p.fire("focus");
  // Made while the page was away, but handed over only now.
  p.see("resource", request("https://www.torn.com/page.php?sid=late", { startTime: p.now - 100 }));
  p.wait(SEND_MS);
  assert.deepEqual(p.of("request").map((r) => r.request), ["page?sid=before"]);
});

test("moving into a frame on the page does not count as leaving it", () => {
  const p = page();
  p.wait(6000);
  p.fire("blur");
  p.fire("focus");
  p.see("resource", request("https://www.torn.com/page.php"));
  p.wait(SEND_MS);
  assert.equal(p.of("request").length, 1);
});

test("a page that goes to the background saves its records and sends nothing", () => {
  const p = page();
  p.see("resource", request("https://www.torn.com/page.php"));
  p.hidden = true;
  Object.defineProperty(p.window.document, "hidden", { value: true });
  p.window.document.dispatchEvent(new p.window.Event("visibilitychange"));
  p.wait(SEND_MS);
  assert.equal(p.saved().length, 1);
  assert.equal(p.calls.length, 0);
});

test("a page that comes back and closes again keeps both sets of records", () => {
  const p = page();
  for (const sid of ["first", "second"]) {
    p.see("resource", request(`https://www.torn.com/page.php?sid=${sid}`));
    p.fire("pagehide");
  }
  assert.equal(p.saved().length, 1);
  p.wait(SEND_MS);
  assert.deepEqual(p.of("request").map((r) => r.request), ["page?sid=first", "page?sid=second"]);
});

test("many short pages share one saved entry with a limit", () => {
  let saved = {};
  for (let i = 0; i < 30; i++) {
    const p = page({ saved });
    p.see("resource", ...Array.from({ length: 100 }, () => request("https://www.torn.com/page.php")));
    p.fire("pagehide");
    saved = Object.fromEntries(p.saved().map((k) => [k, p.window.localStorage.getItem(k)]));
  }
  assert.equal(Object.keys(saved).length, 1);
  assert.equal(JSON.parse(Object.values(saved)[0]).length, 2000);
});

test("a page that closes early leaves its records for the next page", () => {
  const p = page();
  p.queue("resource", request("https://www.torn.com/page.php?sid=last"));
  p.fire("pagehide");
  assert.equal(p.calls.length, 0);
  assert.equal(p.saved().length, 1);

  const key = p.saved()[0];
  const next = page({ saved: { [key]: p.window.localStorage.getItem(key), "xentac-page-timing:saved:bad": "{" } });
  next.wait(SEND_MS);
  assert.deepEqual(next.sent.map((r) => r.kind).sort(), ["load", "request"]);
  assert.equal(next.saved().length, 0);
});

test("records wait while the database doesn't answer", () => {
  const p = page();
  p.see("resource", request("https://www.torn.com/page.php?sid=one"));
  p.answer = "none";
  p.wait(SEND_MS);
  p.answer = 500;
  p.wait(SEND_MS);
  p.see("resource", request("https://www.torn.com/page.php?sid=two"));
  p.answer = 200;
  p.wait(SEND_MS);
  assert.deepEqual(p.of("request").map((r) => r.request), ["page?sid=one", "page?sid=two"]);
});

test("the label goes with every record until it is removed", () => {
  const p = page();
  const setLabel = p.menu["Set the label for what I'm testing"];
  p.window.prompt = () => " torntools-off ";
  setLabel();
  p.see("resource", request("https://www.torn.com/page.php"));
  p.window.prompt = () => null; // Cancel keeps it
  setLabel();
  p.see("resource", request("https://www.torn.com/page.php"));
  p.window.prompt = () => "";
  setLabel();
  p.see("resource", request("https://www.torn.com/page.php"));
  p.wait(SEND_MS);
  assert.deepEqual(p.sent.map((r) => r.label), ["torntools-off", "torntools-off", "none"]);
});

test("it sends only to this computer, without cookies", () => {
  const p = page();
  p.see("resource", request("https://www.torn.com/page.php"));
  p.wait(SEND_MS);
  assert.equal(p.calls.length, 1);
  assert.equal(new URL(p.calls[0].url).origin, "http://127.0.0.1:9428");
  assert.equal(p.calls[0].anonymous, true);
  assert.doesNotMatch(SCRIPT, /\bfetch\(|XMLHttpRequest\(|sendBeacon/);
});
