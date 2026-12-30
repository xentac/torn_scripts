// ==UserScript==
// @name         Torn Page Timing
// @namespace    xentac
// @version      0.1.0
// @description  Records how long Torn pages, requests, and clicks take, and how long scripts keep the page busy. Sends the numbers only to a log database on this computer.
// @author       xentac [3354782]
// @license      MIT
// @match        https://www.torn.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @connect      127.0.0.1
// @run-at       document-start
// ==/UserScript==

// What leaves the page: times, sizes, and the kind of page or request. Never
// IDs, names, keys, page content, or the rest of an address. It makes no
// request to Torn. It reads and sends only while the page has the focus, and
// it sends to VictoriaLogs on 127.0.0.1.

(function () {
  "use strict";

  const SERVER = "http://127.0.0.1:9428";
  const INSERT =
    SERVER + "/insert/jsonline?_stream_fields=app,browser&_time_field=_time&_msg_field=_msg";
  const STORE = "xentac-page-timing:";
  const SEND_MS = 10_000;
  const SETTLE_MS = 3_000; // wait after the load event for the last big paint
  const CLICK_WINDOW_MS = 1_000; // a request this soon after a click belongs to it
  const MAX_WAITING = 2_000; // records kept while the server doesn't answer
  const API_SECTIONS = ["company", "faction", "forum", "key", "market", "property", "racing", "torn", "user"];
  const PLAIN = /^[A-Za-z][A-Za-z_]{0,39}$/; // a value that is safe to record

  const loadId = Math.random().toString(36).slice(2, 10);
  const browser = /Firefox\//.test(navigator.userAgent) ? "firefox" : "chrome";
  const startedHidden = document.hidden;

  let waiting = []; // records to send
  let sending = false;
  let loadDone = false;
  let away = !focused(); // the page has been without focus
  let backSince = 0; // when the focus last came back
  const inputs = []; // the player's last clicks and key presses
  let lcp = null;
  let busy = null; // long frames since the last send
  const clicks = new Map(); // interactionId -> its events
  const observers = [];
  const status = { sent: 0, error: null };

  // Torn's rules allow reading and sending only on a page that is being used.
  function focused() {
    return document.visibilityState === "visible" && document.hasFocus();
  }

  // Also remembers when the focus came back, so that nothing from the time
  // before is read.
  function inUse() {
    if (!focused()) away = true;
    else if (away) {
      away = false;
      backSince = performance.now();
    }
    return !away;
  }

  const ms = (n) => Math.round(n * 10) / 10;

  // --- What a page or request is called -----------------------------------

  // "page.php?sid=attack&user2ID=1" becomes "page?sid=attack". Only Torn's own
  // words are kept: the file name, sid, and step. Everything else is dropped,
  // because it can hold IDs, names, or keys.
  function describe(url) {
    const file = /^\/([a-z_]{1,40})\.php$/i.exec(url.pathname);
    const parts = [];
    for (const key of ["sid", "step"]) {
      const value = url.searchParams.get(key);
      if (value && PLAIN.test(value)) parts.push(`${key}=${value}`);
    }
    const name = file ? file[1] : url.pathname === "/" ? "index" : "other";
    return name + (parts.length ? "?" + parts.join("&") : "");
  }

  function requestName(url) {
    if (url.hostname === "www.torn.com") return describe(url);
    if (url.hostname !== "api.torn.com") return "other host";
    const section = /^\/(?:v2\/)?([a-z]+)/.exec(url.pathname)?.[1];
    return "api " + (API_SECTIONS.includes(section) ? section : "other");
  }

  function pageName() {
    const tab = /[#/&?]tab=([A-Za-z_-]{1,40})(?=&|\/|$)/.exec(location.hash);
    return describe(new URL(location.href)) + (tab ? `#${tab[1]}` : "");
  }

  // --- Records ------------------------------------------------------------

  function record(kind, start, fields) {
    const page = pageName();
    waiting.push({
      // Not from timeOrigin, which falls behind when the computer sleeps.
      _time: new Date(Date.now() - (performance.now() - start)).toISOString(),
      _msg: `${kind} ${page}`,
      app: "torn-timing",
      browser,
      kind,
      page,
      load_id: loadId,
      frame: window.top === window.self ? "top" : "iframe",
      label: localStorage.getItem(STORE + "label") || "none",
      ...fields,
    });
    if (waiting.length > MAX_WAITING) waiting = waiting.slice(-MAX_WAITING);
  }

  // Cloudflare reports its own time and the time Torn's server took.
  function serverTiming(entry) {
    const out = {};
    for (const t of entry.serverTiming || []) {
      if (t.name === "cfOrigin") out.origin_ms = ms(t.duration);
      if (t.name === "cfEdge") out.edge_ms = ms(t.duration);
    }
    return out;
  }

  function recordLoad() {
    if (loadDone) return;
    const nav = performance.getEntriesByType("navigation")[0];
    if (!nav || !nav.responseStart) return;
    loadDone = true;
    const fcp = performance.getEntriesByName("first-contentful-paint")[0];
    const fields = {
      type: nav.type,
      setup_ms: ms(nav.requestStart),
      dns_ms: ms(nav.domainLookupEnd - nav.domainLookupStart),
      connect_ms: ms(nav.connectEnd - nav.connectStart),
      server_ms: ms(nav.responseStart - nav.requestStart),
      ...serverTiming(nav),
      protocol: nav.nextHopProtocol || "unknown",
      size_kb: ms(nav.transferSize / 1024),
      torntools: Boolean(document.querySelector('[class^="tt-"], [class*=" tt-"]')),
      background: startedHidden,
    };
    if (nav.responseEnd) fields.download_ms = ms(nav.responseEnd - nav.responseStart);
    if (nav.domInteractive) fields.parsed_ms = ms(nav.domInteractive);
    if (nav.domContentLoadedEventEnd) fields.ready_ms = ms(nav.domContentLoadedEventEnd);
    if (nav.loadEventEnd) fields.load_ms = ms(nav.loadEventEnd);
    if (fcp) fields.first_paint_ms = ms(fcp.startTime);
    if (lcp) fields.main_paint_ms = ms(lcp);
    record("load", 0, fields);
  }

  function onRequest(entry) {
    if (entry.initiatorType !== "fetch" && entry.initiatorType !== "xmlhttprequest") return;
    const url = new URL(entry.name);
    if (!/(^|\.)torn\.com$/.test(url.hostname)) return;
    const fields = {
      request: requestName(url),
      total_ms: ms(entry.responseEnd - entry.startTime),
      ...serverTiming(entry),
    };
    // Other hosts hide these unless they allow it.
    if (entry.requestStart) {
      fields.queue_ms = ms(entry.requestStart - entry.startTime);
      fields.server_ms = ms(entry.responseStart - entry.requestStart);
      fields.download_ms = ms(entry.responseEnd - entry.responseStart);
      fields.size_kb = ms(entry.transferSize / 1024);
    }
    // A slow answer can arrive after other clicks, so look for the one before
    // the request.
    const input = inputs.findLast((i) => i.time <= entry.startTime);
    fields.after_click = Boolean(input) && entry.startTime - input.time <= CLICK_WINDOW_MS;
    if (fields.after_click) {
      fields.input = input.kind;
      fields.click_to_data_ms = ms(entry.responseEnd - input.time);
    }
    record("request", entry.startTime, fields);
  }

  // One click gives several events, such as pointerup and click.
  function onEvent(entry) {
    if (!entry.interactionId) return;
    if (!clicks.has(entry.interactionId)) clicks.set(entry.interactionId, []);
    clicks.get(entry.interactionId).push(entry);
  }

  function recordClicks(all) {
    for (const [id, events] of clicks) {
      const end = (e) => e.startTime + e.duration;
      const slowest = events.reduce((a, b) => (b.duration > a.duration ? b : a));
      if (!all && performance.now() - end(slowest) < 1_000) continue;
      clicks.delete(id);
      // The events that led to the same paint. Chrome rounds to 8 ms. A
      // pointerdown can be much earlier, when the button is held.
      const group = events.filter((e) => Math.abs(end(e) - end(slowest)) <= 8);
      const workStart = Math.min(...group.map((e) => e.processingStart));
      const workEnd = Math.max(...group.map((e) => e.processingEnd));
      record("click", slowest.startTime, {
        input: slowest.name.startsWith("key") ? "key" : "pointer",
        total_ms: ms(slowest.duration),
        delay_ms: ms(Math.max(0, workStart - slowest.startTime)),
        work_ms: ms(workEnd - workStart),
        paint_ms: ms(Math.max(0, end(slowest) - workEnd)),
      });
    }
  }

  function onLongFrame(entry) {
    busy ||= { start: entry.startTime, frames: 0, total: 0, blocking: 0, longest: 0, layout: 0, page: 0 };
    busy.frames += 1;
    busy.total += entry.duration;
    busy.longest = Math.max(busy.longest, entry.duration);
    busy.blocking += entry.blockingDuration ?? Math.max(0, entry.duration - 50);
    if (entry.styleAndLayoutStart) {
      busy.layout += entry.startTime + entry.duration - entry.styleAndLayoutStart;
    }
    // Userscripts that run in the page itself are listed without an address.
    for (const script of entry.scripts || []) {
      if (/^https?:/.test(script.sourceURL)) busy.page += script.duration;
    }
  }

  function recordBusy() {
    if (!busy) return;
    const b = busy;
    busy = null;
    const fields = {
      frames: b.frames,
      frame_ms: ms(b.total),
      blocking_ms: ms(b.blocking),
      longest_ms: ms(b.longest),
    };
    // Chrome doesn't name userscripts or extensions here. Their time is in
    // other_ms, together with small tasks and garbage collection. Firefox
    // has none of this.
    if (window.PerformanceLongAnimationFrameTiming) {
      fields.page_script_ms = ms(b.page);
      fields.layout_ms = ms(b.layout);
      fields.other_ms = ms(Math.max(0, b.total - b.page - b.layout));
    }
    record("busy", b.start, fields);
  }

  // --- Sending ------------------------------------------------------------

  function collect(leaving) {
    for (const o of observers) o.read(o.observer.takeRecords());
    recordClicks(leaving);
    recordBusy();
  }

  // Records of pages that closed before they could send. Taking them out of
  // the store first keeps two tabs from sending the same ones.
  function takeSaved() {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(STORE + "saved:")) continue;
      const text = localStorage.getItem(key);
      localStorage.removeItem(key);
      try {
        waiting.unshift(...JSON.parse(text));
      } catch {
        // Broken or already taken: nothing to send.
      }
    }
    if (waiting.length > MAX_WAITING) waiting = waiting.slice(-MAX_WAITING);
  }

  function send() {
    if (!inUse() || sending) return;
    collect(false);
    takeSaved();
    if (!waiting.length) return;
    const batch = waiting;
    waiting = [];
    sending = true;
    const failed = (why) => {
      sending = false;
      status.error = why;
      waiting = batch.concat(waiting).slice(-MAX_WAITING);
    };
    GM_xmlhttpRequest({
      method: "POST",
      url: INSERT,
      headers: { "Content-Type": "application/stream+json" },
      data: batch.map((r) => JSON.stringify(r)).join("\n"),
      anonymous: true,
      timeout: 5_000,
      onload: (r) => {
        if (r.status < 200 || r.status > 299) return failed(`HTTP ${r.status}`);
        sending = false;
        status.error = null;
        status.sent += batch.length;
      },
      onerror: () => failed("no answer"),
      ontimeout: () => failed("no answer in 5 seconds"),
    });
  }

  // Keeps the records on this computer for the next page that has the focus.
  // Everything goes into one entry with a size limit, so Torn's storage can't
  // fill up.
  function save() {
    takeSaved();
    if (!waiting.length) return;
    try {
      localStorage.setItem(STORE + "saved:" + loadId, JSON.stringify(waiting));
      waiting = [];
    } catch {
      // Storage is full. Losing a few timings is fine.
    }
  }

  function leave() {
    if (inUse()) {
      collect(true);
      recordLoad();
    }
    save();
  }

  // --- Start --------------------------------------------------------------

  function watch(type, onEntry, options = {}) {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) return false;
    const read = (entries) => {
      if (inUse()) entries.filter((e) => e.startTime >= backSince).forEach(onEntry);
    };
    const observer = new PerformanceObserver((list) => read(list.getEntries()));
    observer.observe({ type, buffered: true, ...options });
    observers.push({ observer, read });
    return true;
  }

  const noteInput = (kind) => (e) => {
    if (!e.isTrusted) return; // another script's click
    inputs.push({ kind, time: e.timeStamp });
    if (inputs.length > 50) inputs.shift();
  };
  addEventListener("click", noteInput("pointer"), { capture: true, passive: true });
  addEventListener("keydown", noteInput("key"), { capture: true, passive: true });

  watch("resource", onRequest);
  watch("event", onEvent, { durationThreshold: 16 });
  watch("largest-contentful-paint", (e) => (lcp = e.startTime));
  watch("long-animation-frame", onLongFrame) || watch("longtask", onLongFrame);

  const settled = () => {
    if (inUse()) recordLoad();
  };
  addEventListener("load", () => setTimeout(settled, SETTLE_MS));
  // Moving into a frame on the page is a blur too, but the page keeps focus.
  addEventListener("blur", inUse);
  addEventListener("focus", () => {
    inUse();
    if (document.readyState === "complete") setTimeout(settled, SETTLE_MS);
  });
  document.addEventListener("visibilitychange", () => {
    inUse();
    // Chrome can drop a hidden tab without telling it.
    if (document.hidden) save();
  });
  addEventListener("pagehide", leave);
  setInterval(send, SEND_MS);

  if (window.top === window.self) {
    GM_registerMenuCommand("Set the label for what I'm testing", () => {
      const old = localStorage.getItem(STORE + "label") || "";
      const label = prompt(
        'A short name for the current setup, such as "torntools-off". Empty removes it.',
        old,
      );
      if (label === null) return;
      if (label.trim()) localStorage.setItem(STORE + "label", label.trim().slice(0, 60));
      else localStorage.removeItem(STORE + "label");
    });
    GM_registerMenuCommand("Show the status", () => {
      alert(
        `Torn Page Timing\n\nLabel: ${localStorage.getItem(STORE + "label") || "none"}\n` +
          `Sent from this page: ${status.sent}\nWaiting: ${waiting.length}\n` +
          `Last problem: ${status.error || "none"}`,
      );
    });
  }
})();
