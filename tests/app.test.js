const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { randomUUID } = require("node:crypto");

const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");

function browser({ server, saved, failWrites = false, now } = {}) {
  let currentTime = now;
  class Clock extends Date {
    constructor(...args) {
      super(...(args.length || currentTime === undefined ? args : [currentTime]));
    }
    static now() { return currentTime === undefined ? Date.now() : new Date(currentTime).getTime(); }
  }
  const downloads = [];
  const timers = [];
  const prompts = [];
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) {
      elements.set(id, {
        value: id === "period" ? "today" : id === "type" ? "Uber ride" : "",
        textContent: "",
        hidden: false,
        children: [],
        append(...items) { this.children.push(...items); },
        replaceChildren() { this.children = []; },
        focus() {},
        click() { if (this.onclick) this.onclick(); },
      });
    }
    return elements.get(id);
  }
  const alerts = [];
  const session = new Map();
  let local = saved || null;
  const location = {
    hostname: server ? "127.0.0.1" : "example.test",
    port: server ? "8765" : "",
    hash: server ? "#local=test-token" : "",
    pathname: "/",
  };
  class Request {
    constructor() { this.headers = {}; }
    open(method) { this.method = method; }
    setRequestHeader(name, value) { this.headers[name] = value; }
    send(body) {
      if (failWrites && this.method === "PUT") throw new Error("storage unavailable");
      if (this.headers["X-Drive-Token"] !== "test-token") {
        this.status = 403;
      } else if (this.method === "GET") {
        this.status = server.data === null ? 204 : 200;
        this.responseText = server.data;
      } else if (this.headers["X-State-Version"] !== server.version) {
        this.status = 409;
      } else {
        server.data = body;
        server.counter = (server.counter || 0) + 1;
        server.version = "v" + server.counter;
        this.status = 204;
      }
    }
    getResponseHeader() { return server.version; }
  }
  const context = {
    document: {
      getElementById: element,
      createElement: () => ({
        children: [],
        append(...items) { this.children.push(...items); },
        click() { if (this.download) downloads.push(this.download); },
      }),
      addEventListener() {},
      hidden: false,
    },
    window: { addEventListener() {} },
    location,
    history: { replaceState() { location.hash = ""; } },
    sessionStorage: {
      setItem(key, value) { session.set(key, value); },
      getItem(key) { return session.get(key); },
    },
    localStorage: {
      getItem() { return local; },
      setItem(key, value) {
        if (failWrites) throw new Error("storage unavailable");
        local = value;
      },
    },
    XMLHttpRequest: Request,
    URLSearchParams,
    URL: {
      createObjectURL(blob) { downloads.push(blob); return "blob:test"; },
      revokeObjectURL() {},
    },
    Blob,
    crypto: { randomUUID },
    navigator: {},
    alert: (message) => alerts.push(message),
    confirm: () => true,
    prompt: () => prompts.length ? prompts.shift() : null,
    setTimeout(callback, delay) { timers.push({ callback, delay }); },
    Intl,
    Date: Clock,
    JSON,
    Math,
    Number,
    String,
    Object,
    Array,
  };
  vm.runInNewContext(source, context);
  return {
    element, alerts, downloads, prompts, timers, getLocal: () => local,
    setTime(value) { currentTime = value; },
  };
}

test("native storage persists spoken entries across browser sessions", () => {
  const server = { data: null, version: "missing" };
  const first = browser({ server });
  first.element("voice").value = "ride 12 dollars and 50 cents";
  first.element("parse").click();
  assert.equal(JSON.parse(server.data).entries[0].cents, 1250);
  assert.match(first.element("status").textContent, /recorded/);
  const reopened = browser({ server });
  assert.match(reopened.element("totals").textContent, /\$12\.50/);
});

test("failed writes do not report success or retain unsaved entries", () => {
  const server = { data: null, version: "missing" };
  const page = browser({ server, failWrites: true });
  page.element("amount").value = "12.50";
  page.element("add").click();
  assert.equal(server.data, null);
  assert.equal(page.element("status").textContent, "Changes were not saved.");
  assert.equal(page.element("amount").value, "12.50");
  assert.match(page.element("totals").textContent, /\$0\.00/);
  assert.match(page.alerts[0], /not saved/);
});

test("a stale browser tab cannot overwrite newer earnings", () => {
  const server = { data: null, version: "missing" };
  const first = browser({ server });
  const second = browser({ server });
  first.element("amount").value = "10";
  first.element("add").click();
  second.element("amount").value = "20";
  second.element("add").click();
  assert.equal(JSON.parse(server.data).entries.length, 1);
  assert.equal(JSON.parse(server.data).entries[0].cents, 1000);
  assert.match(second.alerts[0], /another tab/);
});

test("existing browser-only storage continues to save entries", () => {
  const page = browser();
  page.element("amount").value = "7.25";
  page.element("add").click();
  assert.equal(JSON.parse(page.getLocal()).entries[0].cents, 725);
});

test("invalid saved data cannot be silently overwritten", () => {
  const server = { data: '{"entries":"invalid"}', version: "v1" };
  const page = browser({ server });
  page.element("amount").value = "5";
  page.element("add").click();
  assert.equal(server.data, '{"entries":"invalid"}');
  assert.match(page.alerts[0], /could not be read/);
  assert.match(page.alerts[1], /not saved/);
});

test("the default boundary handles midnight, Monday and exact 4 AM", () => {
  const page = browser({ now: "2026-01-05T03:59:00" });
  assert.equal(page.element("daystart").value, "04:00");
  page.element("amount").value = "12.50";
  page.element("add").click();
  const entry = JSON.parse(page.getLocal()).entries[0];
  assert.equal(entry.date, "2026-01-05");
  assert.equal(entry.minute, 239);
  assert.match(page.element("date").textContent, /January 4, 2026/);
  assert.match(page.element("totals").textContent, /\$12\.50/);
  assert.match(page.element("weekly").textContent, /\$12\.50 earned/);
  assert.match(page.element("log").children[0].children[0].textContent, /^2026-01-04/);
  page.setTime("2026-01-05T04:00:00");
  page.element("period").onchange();
  assert.match(page.element("date").textContent, /January 5, 2026/);
  assert.match(page.element("totals").textContent, /\$0\.00/);
  assert.match(page.element("weekly").textContent, /\$0\.00 earned/);
  page.element("undo").click();
  assert.equal(JSON.parse(page.getLocal()).entries.length, 1);
});

test("history uses the assigned day at year and month boundaries", async () => {
  const page = browser({ now: "2026-01-01T03:00:00" });
  page.element("amount").value = "15";
  page.element("add").click();
  page.element("period").value = "year";
  page.element("period").onchange();
  assert.match(page.element("historytotal").textContent, /\$15\.00/);
  page.element("pickdate").value = "2025-12-31";
  page.element("pickdate").onchange();
  assert.match(page.element("historytotal").textContent, /\$15\.00/);
  page.element("csv").click();
  assert.match(await page.downloads[0].text(), /"2025-12-31"/);
  page.setTime("2026-01-01T04:00:00");
  page.element("period").value = "month";
  page.element("period").onchange();
  assert.match(page.element("historytotal").textContent, /\$0\.00/);
  page.element("period").value = "year";
  page.element("period").onchange();
  assert.match(page.element("historytotal").textContent, /\$0\.00/);
});

test("changing the boundary reassigns recorded entries and persists after reopening", async () => {
  const page = browser({ now: "2026-01-05T03:30:00" });
  page.element("amount").value = "10";
  page.element("add").click();
  page.element("daystart").value = "03:30";
  page.element("savedaystart").click();
  assert.equal(JSON.parse(page.getLocal()).dayStart, "03:30");
  assert.match(page.element("date").textContent, /January 5, 2026/);
  assert.match(page.element("totals").textContent, /\$10\.00/);
  page.element("csv").click();
  assert.match(await page.downloads[0].text(), /"2026-01-05"/);
  const reopened = browser({ saved: page.getLocal(), now: "2026-01-05T03:30:00" });
  assert.equal(reopened.element("daystart").value, "03:30");
  assert.match(reopened.element("totals").textContent, /\$10\.00/);
  reopened.element("undo").click();
  assert.equal(JSON.parse(reopened.getLocal()).entries.length, 0);
});

test("legacy entries use their best available time and flag unrecognized times", () => {
  const saved = JSON.stringify({
    daily: 20000, weekly: 100000, speak: false,
    entries: [
      { id: "1", date: "2026-01-05", time: "03:30 AM", type: "Uber ride", cents: 1000 },
      { id: "2", date: "2026-01-05", time: "03:30", type: "Uber ride", cents: 2000 },
      { id: "3", date: "2026-01-05", time: "unknown", type: "Uber ride", cents: 3000 },
    ],
  });
  const page = browser({ saved, now: "2026-01-05T03:45:00" });
  assert.equal(page.element("daystart").value, "04:00");
  assert.match(page.element("totals").textContent, /\$30\.00/);
  assert.match(page.element("reviewtimes").textContent, /1 entry has an unrecognized time/);
  page.element("period").value = "all";
  page.element("period").onchange();
  assert.match(page.element("log").children[0].children[0].textContent, /^2026-01-05.*time needs review/);
  page.element("daystart").value = "00:00";
  page.element("savedaystart").click();
  assert.match(page.element("totals").textContent, /\$60\.00/);
  assert.equal(JSON.parse(page.getLocal()).entries[0].date, "2026-01-05");
});

test("flagged entries can be corrected using their actual calendar date and time", () => {
  const saved = JSON.stringify({
    daily: 20000, weekly: 100000, speak: false,
    entries: [{ id: "1", date: "2026-01-05", time: "unknown", type: "Uber ride", cents: 1000 }],
  });
  const page = browser({ saved, now: "2026-01-05T03:30:00" });
  page.element("period").value = "all";
  page.element("period").onchange();
  page.prompts.push("2026-02-30");
  page.element("log").children[0].children[2].onclick();
  assert.match(page.element("status").textContent, /valid calendar date/);
  assert.equal(page.getLocal(), saved);
  page.prompts.push("2026-01-05", "03:00");
  page.element("log").children[0].children[2].onclick();
  assert.equal(JSON.parse(page.getLocal()).entries[0].minute, 180);
  assert.equal(page.element("reviewtimes").textContent, "");
  assert.match(page.element("totals").textContent, /\$10\.00/);
});

test("day boundaries use calendar days across daylight saving changes", () => {
  const page = browser({ now: "2026-03-08T03:30:00" });
  page.element("amount").value = "8";
  page.element("add").click();
  assert.match(page.element("date").textContent, /March 7, 2026/);
  assert.match(page.element("totals").textContent, /\$8\.00/);
  page.setTime("2026-03-08T04:00:00");
  page.element("period").onchange();
  assert.match(page.element("date").textContent, /March 8, 2026/);
  assert.match(page.element("totals").textContent, /\$0\.00/);
  page.setTime("2026-11-01T03:30:00");
  page.element("period").onchange();
  assert.match(page.element("date").textContent, /October 31, 2026/);
});

test("the display refresh is scheduled at the next minute boundary", () => {
  const page = browser({ now: "2026-01-05T03:59:58" });
  assert.equal(page.timers[0].delay, 2000);
  page.setTime("2026-01-05T04:00:00");
  page.timers[0].callback();
  assert.match(page.element("date").textContent, /January 5, 2026/);
  assert.equal(page.timers[1].delay, 60000);
});

test("invalid settings and failed saves do not change the stored day boundary", () => {
  const saved = JSON.stringify({ daily: 20000, weekly: 100000, speak: true, entries: [] });
  const page = browser({ saved, failWrites: true, now: "2026-01-05T03:30:00" });
  page.element("daystart").value = "25:00";
  page.element("savedaystart").click();
  assert.match(page.element("status").textContent, /valid day start/);
  assert.equal(page.getLocal(), saved);
  page.element("daystart").value = "00:00";
  page.element("savedaystart").click();
  assert.equal(page.getLocal(), saved);
  assert.equal(page.element("daystart").value, "04:00");
  assert.match(page.element("date").textContent, /January 4, 2026/);
  assert.match(page.alerts[0], /not saved/);
});

test("restoring an old backup defaults to 4 AM and new backups retain the setting", async () => {
  const page = browser({ now: "2026-01-05T03:30:00" });
  page.element("daystart").value = "07:15";
  page.element("savedaystart").click();
  page.element("backup").click();
  assert.equal(JSON.parse(await page.downloads[0].text()).dayStart, "07:15");
  const old = {
    daily: 20000, weekly: 100000, speak: false,
    entries: [{ id: "1", date: "2026-01-05", time: "3:00 AM", type: "Uber ride", cents: 1000 }],
  };
  page.element("file").files = [{ text: async () => JSON.stringify(old) }];
  await page.element("file").onchange();
  assert.equal(page.element("daystart").value, "04:00");
  assert.equal(JSON.parse(page.getLocal()).dayStart, "04:00");
  assert.match(page.element("totals").textContent, /\$10\.00/);
});
