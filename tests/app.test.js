const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { randomUUID } = require("node:crypto");

const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");

function browser({ server, saved, failWrites = false } = {}) {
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
      createElement: () => ({ append() {}, click() {} }),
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
    crypto: { randomUUID },
    navigator: {},
    alert: (message) => alerts.push(message),
    confirm: () => true,
    prompt: () => null,
    setInterval() {},
    setTimeout() {},
    Intl,
    Date,
    JSON,
    Math,
    Number,
    String,
    Object,
    Array,
  };
  vm.runInNewContext(source, context);
  return { element, alerts, getLocal: () => local };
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
