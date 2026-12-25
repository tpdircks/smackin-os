#!/usr/bin/env node
/* PO combobox on Receive and the Receiving Log.
   Open and partially received supplier POs. A dropped digit cannot be saved.
   No network. No receiving_log or supplier_pos writes. */
"use strict";

var fs = require("fs");
var http = require("http");
var path = require("path");
var vm = require("vm");

var root = path.resolve(__dirname, "..");
var fail = [];
function eq(cond, msg) { if (!cond) fail.push(msg); }
function read(rel) { return fs.readFileSync(path.join(root, rel), "utf8"); }

var api = require(path.join(root, "po-combobox.js"));
var T = api.forTest;

var elite = {
  id: "E1", vendor: "Elite Spice", po_num: "MN092126-01", po_date: "2026-12-01",
  lines: JSON.stringify([{ desc: "Bacon Type Jalapeno Popper seasoning", qty: "1000", uom: "lb" }])
};
var partial = {
  id: "B1", vendor: "Belmark", po_num: "MN100100-02", po_date: "2026-12-01",
  lines: JSON.stringify([
    { desc: "4 oz film", qty: "1000", uom: "ft" },
    { desc: "Labels ranch", qty: "500", uom: "roll" }
  ])
};
var sun = {
  id: "S1", vendor: "Sunrich", po_num: "MN080826-04", po_date: "2026-12-01",
  lines: JSON.stringify([{ desc: "Cashew raw", qty: "200", uom: "lb" }])
};
var closed = {
  id: "C1", vendor: "Old Vendor", po_num: "MN010101-09", po_date: "2026-08-01", notes: "",
  lines: JSON.stringify([{ desc: "Sugar", qty: "10", uom: "lb" }])
};
var cancelled = {
  id: "X1", vendor: "Nope Co", po_num: "MN070707-01", po_date: "2026-12-01", notes: "Cancelled",
  lines: JSON.stringify([{ desc: "Salt", qty: "1", uom: "lb" }])
};
var pos = [elite, partial, sun, closed, cancelled];
var logs = [
  { id: "R1", po_num: "MN100100-02", contents: "4 oz film", recv_date: "2026-11-02", supplier: "Belmark" },
  { id: "R2", po_num: "MN010101-09", contents: "Sugar", recv_date: "2026-10-02", supplier: "Old Vendor" }
];

function stubStatus(po) {
  if (/cancel/i.test(String(po.notes || ""))) return { status: "closed", lines: [] };
  if (po.po_num === "MN010101-09") return { status: "closed", lines: [{ recv: true }] };
  if (po.po_num === "MN100100-02") return { status: "partial", lines: [{ recv: true }, { recv: false }] };
  return { status: "open", lines: [{ recv: false }] };
}
var listed = T.collect(pos, stubStatus);
eq(listed.open.map(function (o) { return o.po_num; }).join(",") === "MN080826-04,MN092126-01,MN100100-02", "open and partial only, got " + listed.open.map(function (o) { return o.po_num; }).join(","));
eq(listed.closed.map(function (o) { return o.po_num; }).sort().join(",") === "MN010101-09,MN070707-01", "closed and cancelled stay out of the browse list");
var part = listed.open.filter(function (o) { return o.po_num === "MN100100-02"; })[0];
eq(part && part.status === "partial" && part.lines[0].indexOf("Labels ranch") >= 0, "partial lists the line still open first");
eq(part.lines[0].indexOf("500") >= 0 && part.lines[0].indexOf("roll") >= 0, "open line keeps qty and uom");

eq(T.isNear("MN09126-01", "MN092126-01") === true, "dropped digit is a near miss");
eq(T.isNear("MN0912601", "MN092126-01") === true, "dropped digit without the dash is a near miss");
eq(T.isNear("MN092126-01", "MN092126-01") === false, "exact number is not a near miss");
eq(T.isNear("NOTAPO-555", "MN092126-01") === false, "unrelated number is not a near miss");
eq(T.oneDigitOff("09126", "092126") === true, "digit run is one insert off");
eq(T.oneDigitOff("080826", "092126") === false, "different dates are not one digit off");

var jal = T.filterOptions(listed.open, "jalapeno");
eq(jal.length === 1 && jal[0].option.po_num === "MN092126-01", "item text filters");
var num = T.filterOptions(listed.open, "092126");
eq(num.length === 1 && num[0].option.po_num === "MN092126-01", "partial PO number filters");
var vend = T.filterOptions(listed.open, "elite spice");
eq(vend.length === 1 && vend[0].option.vendor === "Elite Spice", "supplier text filters");
var typoRows = T.filterOptions(listed.open, "MN09126-01");
eq(typoRows.length === 1 && typoRows[0].likely && typoRows[0].option.po_num === "MN092126-01", "typo suggests the real open PO");
eq(T.filterOptions(listed.open, "NOTAPO-555").length === 0, "no-match filter is empty");
eq(T.filterOptions(listed.open, "").length === 3, "empty query browses every open PO");

eq(T.assess("", listed.open, listed.closed).kind === "empty", "blank is allowed");
eq(T.assess("MN092126-01", listed.open, listed.closed).kind === "match", "exact PO matches");
eq(T.assess("mn09212601", listed.open, listed.closed).kind === "match", "punctuation-insensitive exact match");
var typo = T.assess("MN09126-01", listed.open, listed.closed);
eq(typo.kind === "typo" && typo.suggestions[0].po_num === "MN092126-01", "assess flags the dropped digit");
eq(T.assess("jalapeno", listed.open, listed.closed).kind === "partial", "item text is not an exact PO");
eq(T.assess("NOTAPO-555", listed.open, listed.closed).kind === "unlisted", "unknown number is unlisted");
eq(T.assess("MN010101-09", listed.open, listed.closed).kind === "closed", "a closed PO is named when typed exactly");

eq(T.saveBlockReason("", listed.open, "", "en", listed.closed) === "", "blank does not block");
eq(T.saveBlockReason("MN092126-01", listed.open, "", "en", listed.closed) === "", "exact does not block");
eq(T.saveBlockReason("NOTAPO-555", listed.open, "", "en", listed.closed) === "", "unlisted does not block");
eq(T.saveBlockReason("MN010101-09", listed.open, "", "en", listed.closed) === "", "closed exact does not block");
var block = T.saveBlockReason("MN09126-01", listed.open, "", "en", listed.closed);
eq(block.indexOf("MN092126-01") >= 0 && block.indexOf("Not saved") >= 0, "typo blocks save");
eq(T.saveBlockReason("MN09126-01", listed.open, T.normPO("MN09126-01"), "en", listed.closed) === "", "confirmed different number can be saved");
eq(T.saveBlockReason("jalapeno", listed.open, "", "es", listed.closed).indexOf("No se guardo") >= 0, "spanish block copy");
eq(T.text("es", "noneTitle").indexOf("Ninguna OC") >= 0, "spanish empty state");
eq(T.text("pt", "unlisted").indexOf("Nenhuma OC") >= 0, "portuguese empty state");

var ctx = {
  console: console,
  localStorage: { getItem: function () { return null; }, setItem: function () {} },
  document: {
    getElementById: function () { return null; },
    addEventListener: function () {},
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; }
  },
  MutationObserver: function () { this.observe = function () {}; }
};
ctx.window = ctx;
ctx.DB = {
  supplierPos: function () { return pos; },
  receivingLog: function () { return logs; },
  items: function () { return []; },
  onHand: function () { return 0; },
  purchaseOrders: function () { return []; }
};
vm.createContext(ctx);
vm.runInContext(read("po-status.js"), ctx);
vm.runInContext(read("po-combobox.js"), ctx);
var live = ctx.POCOMBO.forTest.catalog();
eq(live.open.map(function (o) { return o.po_num; }).join(",") === "MN080826-04,MN092126-01,MN100100-02", "POSTATUS open list, got " + live.open.map(function (o) { return o.po_num; }).join(","));
eq(live.open.filter(function (o) { return o.po_num === "MN100100-02"; })[0].status === "partial", "POSTATUS keeps the partial PO selectable");
eq(!live.open.some(function (o) { return o.po_num === "MN010101-09" || o.po_num === "MN070707-01"; }), "POSTATUS drops closed and cancelled");

var src = read("po-combobox.js");
var app = read("app.js");
var html = read("index.html");
var sw = read("service-worker.js");
eq(src.indexOf("setInterval") < 0, "no setInterval");
eq(src.indexOf("SMK_BUSY") >= 0 && src.indexOf("pocb-input") >= 0, "busy while the field or list is open");
eq(src.indexOf(".insert(") < 0 && src.indexOf(".update(") < 0 && src.indexOf(".from(") < 0, "combobox does not write");
eq(src.indexOf("\u2014") < 0 && src.indexOf("\u2013") < 0, "no em dash");
eq(app.indexOf('poComboField("rl-po"') >= 0 && app.indexOf('poComboField("r-inv"') >= 0, "both PO fields use the combobox");
eq(app.indexOf("poNumberBlock(meta.invoice)") >= 0 && app.indexOf("poNumberBlock(snap.po_num)") >= 0, "both saves refuse a near miss");
eq(app.indexOf("POCOMBO.wire") >= 0, "wire after render");
eq(app.indexOf("recvInvoiceTyped") >= 0, "invoice pending still follows the PO field");
eq(html.indexOf('src="po-combobox.js?b=1"') >= 0, "script bust");
eq(html.indexOf("po-status.js?b=4") < html.indexOf("po-combobox.js?b=1"), "loads after PO status");
eq(html.indexOf('src="app.js?b=235"') >= 0 && html.indexOf('href="styles.css?b=62"') >= 0, "app and css bust");
eq(sw.indexOf('"./po-combobox.js"') >= 0 && sw.indexOf('const CACHE = "smackin-inv-v361"') >= 0, "service worker");
eq(read("build-id.txt").trim() === "smackin-inv-v361", "build id");

function serve() {
  return http.createServer(function (req, res) {
    var u = decodeURIComponent(String(req.url || "/").split("?")[0]);
    if (u === "/") u = "/index.html";
    var file = path.normalize(path.join(root, u));
    if (file.indexOf(root) !== 0) { res.statusCode = 403; res.end(); return; }
    fs.readFile(file, function (err, buf) {
      if (err) { res.statusCode = 404; res.end("missing"); return; }
      if (/\.js$/.test(file)) res.setHeader("Content-Type", "application/javascript");
      else if (/\.html$/.test(file)) res.setHeader("Content-Type", "text/html");
      else if (/\.css$/.test(file)) res.setHeader("Content-Type", "text/css");
      res.end(buf);
    });
  });
}

function installFake(seed) {
  window.__smkCalls = [];
  window.__smkPos = seed.pos.map(function (row) { return JSON.parse(JSON.stringify(row)); });
  window.__smkRecv = seed.recv.map(function (row) { return JSON.parse(JSON.stringify(row)); });
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function exec(state) {
    var table = state.table;
    var op = state.op;
    if (op === "insert" || op === "update" || op === "delete" || op === "upsert") {
      window.__smkCalls.push({ op: op, table: table });
      return { data: [], error: null };
    }
    if (op === "select" && table === "supplier_pos") return { data: clone(window.__smkPos), error: null };
    if (op === "select" && table === "receiving_log") return { data: clone(window.__smkRecv), error: null };
    if (op === "select" && table === "items") {
      return { data: [{ id: "I1", code: "SEAS-1", name: "Seasoning", unit: "lb", reorder: 0, supplier: "", category: "seasoning" }], error: null };
    }
    return { data: [], error: null };
  }
  function builder(table) {
    var state = { table: table, op: "select", filters: [], payload: null };
    var b = {};
    function chain(name, fn) {
      b[name] = function () { if (fn) fn.apply(null, arguments); return b; };
    }
    chain("select", function () { if (state.op === "select") state.op = "select"; });
    chain("insert", function (row) { state.op = "insert"; state.payload = row; });
    chain("update", function (row) { state.op = "update"; state.payload = row; });
    chain("upsert", function (row) { state.op = "upsert"; state.payload = row; });
    chain("delete", function () { state.op = "delete"; });
    chain("eq", function () {});
    chain("order", function () {});
    chain("limit", function () {});
    chain("range", function () {});
    chain("in", function () {});
    chain("or", function () {});
    chain("gte", function () {});
    chain("lte", function () {});
    chain("gt", function () {});
    chain("lt", function () {});
    chain("neq", function () {});
    chain("ilike", function () {});
    chain("like", function () {});
    chain("is", function () {});
    chain("not", function () {});
    chain("contains", function () {});
    chain("filter", function () {});
    b.then = function (resolve, reject) {
      return Promise.resolve(exec(state)).then(resolve, reject);
    };
    return b;
  }
  var session = { user: { id: "adri-1", email: "inventory@smackinsnacks.com" } };
  window.supabase = {
    createClient: function () {
      var ch = { on: function () { return ch; }, subscribe: function () { return { unsubscribe: function () {} }; } };
      return {
        auth: {
          getSession: function () { return Promise.resolve({ data: { session: session } }); },
          getUser: function () { return Promise.resolve({ data: { user: session.user }, error: null }); },
          onAuthStateChange: function (cb) {
            setTimeout(function () { try { cb("SIGNED_IN", session); } catch (e) {} }, 0);
            return { data: { subscription: { unsubscribe: function () {} } } };
          },
          signOut: function () { return Promise.resolve({ error: null }); },
          updateUser: function () { return Promise.resolve({ data: { user: session.user }, error: null }); }
        },
        channel: function () { return ch; },
        rpc: function () { return Promise.resolve({ data: null, error: null }); },
        storage: {
          from: function () {
            return {
              upload: function () { return Promise.resolve({ data: { path: "x" }, error: null }); },
              getPublicUrl: function () { return { data: { publicUrl: "https://example.test/x" } }; },
              remove: function () { return Promise.resolve({ data: [], error: null }); }
            };
          }
        },
        from: function (table) { return builder(table); }
      };
    }
  };
}

async function browserCheck() {
  var playwright;
  try { playwright = require("playwright-core"); }
  catch (e) { eq(false, "playwright-core is installed"); return; }
  var server = serve();
  await new Promise(function (resolve) { server.listen(0, "127.0.0.1", resolve); });
  var port = server.address().port;
  var browser = await playwright.chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });
  var page = await browser.newPage({ viewport: { width: 1280, height: 800 }, hasTouch: true });
  page.setDefaultTimeout(30000);
  var pageErrors = [];
  var consoleErrors = [];
  page.on("pageerror", function (err) { pageErrors.push(String(err && err.message || err)); });
  page.on("console", function (msg) {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  await page.route("**/@supabase/supabase-js@2.116.0*", function (route) {
    route.fulfill({ status: 200, contentType: "application/javascript", body: "/* supabase stub */" });
  });
  await page.route(/service-worker\.js/, function (route) {
    route.fulfill({ status: 200, contentType: "application/javascript; charset=utf-8", body: "self.addEventListener('install',function(){});" });
  });
  await page.addInitScript(installFake, { pos: pos, recv: logs });
  await page.goto("http://127.0.0.1:" + port + "/index.html", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(function () {
    return window.DB && DB.mode === "cloud" && window.UI && window.POCOMBO && window.POSTATUS && !document.getElementById("smk-auth");
  });

  await page.evaluate(function () { window.UI_go("recvlog"); });
  await page.waitForSelector("#rl-po");
  await page.click("#rl-po");
  await page.waitForSelector(".pocb-opt");
  var browse = await page.locator(".pocb-list").innerText();
  eq(browse.indexOf("MN092126-01") >= 0 && browse.indexOf("Elite Spice") >= 0, "dropdown shows the open PO");
  eq(browse.indexOf("MN100100-02") >= 0 && browse.indexOf("Partially received") >= 0, "dropdown shows a partially received PO");
  eq(browse.indexOf("1000") >= 0 && browse.indexOf("Jalapeno") >= 0, "option shows item and qty");
  eq(browse.indexOf("MN010101-09") < 0 && browse.indexOf("MN070707-01") < 0, "closed and cancelled are not in the browse list");

  await page.fill("#rl-po", "jalapeno");
  await page.waitForFunction(function () {
    var nodes = document.querySelectorAll(".pocb-opt .pocb-po");
    return nodes.length === 1 && nodes[0].textContent === "MN092126-01";
  });
  await page.fill("#rl-po", "092126");
  await page.waitForFunction(function () {
    var nodes = document.querySelectorAll(".pocb-opt .pocb-po");
    return nodes.length === 1 && nodes[0].textContent === "MN092126-01";
  });
  await page.fill("#rl-po", "NOTAPO-555");
  await page.waitForFunction(function () {
    var hint = document.getElementById("pocb-hint-rl-po");
    var list = document.querySelector(".pocb-list");
    return hint && hint.textContent.indexOf("No matching open PO") >= 0 && list && list.textContent.indexOf("No matching open PO") >= 0;
  });
  var unlistedBlock = await page.evaluate(function () { return window.POCOMBO.saveBlock("NOTAPO-555"); });
  eq(unlistedBlock === "", "an unknown PO number can still be saved");

  await page.fill("#rl-supplier", "Already Typed");
  await page.fill("#rl-po", "MN09126-01");
  await page.waitForFunction(function () {
    var hint = document.getElementById("pocb-hint-rl-po");
    var po = document.querySelector(".pocb-opt .pocb-po");
    var tag = document.querySelector(".pocb-opt .tag");
    return hint && hint.textContent.indexOf("MN092126-01") >= 0 && po && po.textContent === "MN092126-01" && tag && tag.textContent.indexOf("Likely") >= 0;
  });
  eq(await page.locator("#rl-save").isDisabled(), "typo disables Log receipt");
  await page.evaluate(function () { window.UI.rlSave(); });
  await page.waitForFunction(function () {
    var t = document.getElementById("toast");
    return t && t.textContent.indexOf("Not saved") >= 0;
  });
  eq(await page.inputValue("#rl-po") === "MN09126-01", "blocked save keeps the typed value");

  await page.click("#pocb-anyway-rl-po");
  var confirmed = await page.evaluate(function () { return window.POCOMBO.saveBlock(document.getElementById("rl-po").value); });
  eq(confirmed === "", "confirming a different number clears the block");
  await page.fill("#rl-po", "");
  await page.keyboard.press("Escape");
  eq(await page.locator(".pocb-pop").evaluate(function (el) { return el.hidden; }), "escape closes the list");

  await page.click("#rl-po");
  await page.waitForSelector(".pocb-opt");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForFunction(function () { return document.getElementById("rl-po").value === "MN080826-04"; });
  eq(await page.inputValue("#rl-supplier") === "Already Typed", "picking a PO does not replace a supplier she already typed");
  eq(await page.locator("#rl-inv-pending").isDisabled(), "a picked PO clears invoice pending");

  await page.evaluate(function () {
    document.getElementById("rl-po").setAttribute("data-keep", "1");
    document.getElementById("rl-po").value = "jalap";
    document.getElementById("rl-po").dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.waitForSelector(".pocb-pop:not([hidden])");
  var busy = await page.evaluate(function () {
    var list = window.SMK_BUSY || [];
    for (var i = 0; i < list.length; i++) { try { if (list[i]()) return true; } catch (e) {} }
    return false;
  });
  eq(busy, "open list counts as busy editing");
  await page.evaluate(function () { return window.DB.refresh(); });
  eq(await page.getAttribute("#rl-po", "data-keep") === "1", "background refresh did not rebuild the PO field");
  eq(await page.inputValue("#rl-po") === "jalap", "background refresh kept what she was typing");
  eq(await page.locator(".pocb-pop").evaluate(function (el) { return !el.hidden; }), "background refresh left the dropdown open");

  await page.evaluate(function () { window.UI_go("receive"); });
  await page.waitForSelector("#r-inv");
  await page.tap("#r-inv");
  await page.fill("#r-inv", "jalapeno");
  await page.waitForSelector(".pocb-opt");
  await page.tap(".pocb-opt");
  await page.waitForFunction(function () { return document.getElementById("r-inv").value === "MN092126-01"; });
  eq(await page.inputValue("#r-sup") === "Elite Spice", "empty supplier fills from the picked PO");
  eq(await page.locator("#r-inv-pending").isDisabled(), "receive invoice pending follows the picked PO");
  await page.fill("#r-inv", "MN09212601");
  await page.click("#r-sup");
  await page.waitForFunction(function () { return document.getElementById("r-inv").value === "MN092126-01"; });

  await page.evaluate(function () { window.UI_go("putaway"); });
  await page.waitForSelector("#p-qty");
  eq(await page.locator(".pocb").count() === 0, "put-away has no PO combobox");
  await page.evaluate(function () { window.UI_go("count"); });
  await page.waitForSelector("#c-qty");
  await page.evaluate(function () { window.UI_go("purchasing"); });
  await page.waitForSelector("#view h2, #view .card");
  await page.evaluate(function () { window.UI_go("recvlog"); });
  await page.waitForSelector("#rl-po");
  await page.click("#lang-es");
  await page.waitForFunction(function () {
    var el = document.getElementById("rl-po");
    return el && el.getAttribute("placeholder").indexOf("OC") >= 0;
  });
  await page.fill("#rl-po", "NOTAPO-555");
  await page.waitForFunction(function () {
    var hint = document.getElementById("pocb-hint-rl-po");
    return hint && hint.textContent.indexOf("Ninguna OC") >= 0;
  });

  var writes = await page.evaluate(function () {
    return (window.__smkCalls || []).filter(function (c) {
      return c.table === "receiving_log" || c.table === "supplier_pos";
    });
  });
  eq(writes.length === 0, "no receiving_log or supplier_pos writes, got " + JSON.stringify(writes));
  if (pageErrors.length) eq(false, "page errors " + pageErrors.join(" | "));
  var badConsole = consoleErrors.filter(function (line) {
    return /POCOMBO|pocb|po-combobox/i.test(line);
  });
  if (badConsole.length) eq(false, "console errors " + badConsole.join(" | "));

  await browser.close();
  server.close();
}

browserCheck().then(function () {
  if (fail.length) {
    fail.forEach(function (msg) { console.error("FAIL", msg); });
    process.exit(1);
  }
  console.log("po combobox ok");
}).catch(function (err) {
  console.error(err && err.stack || err);
  process.exit(1);
});
