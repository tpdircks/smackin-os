#!/usr/bin/env node
/* Order Board must open when due dates arrive as Date objects, MM/DD/YYYY,
   YYYY-MM-DD, or empty. classifyLine used to throw Invalid time value when
   Order Board passed a Date into a string-only week check. No network. */
"use strict";

var fs = require("fs");
var path = require("path");
var vm = require("vm");
var DEMAND = require("../demand.js");
global.DEMAND = DEMAND;
var plan = require("../make-plan.js");
var SPS = require("../sps-map.js");

var root = path.resolve(__dirname, "..");
var failed = 0;
function assert(cond, msg) {
  if (!cond) { failed++; console.error("FAIL", msg); }
}
function read(rel) { return fs.readFileSync(path.join(root, rel), "utf8"); }

var today = new Date("2026-12-29T18:00:00Z");
var lineDate = { partner: "Target", po: "T-DATE", due_date: new Date("2026-12-28T12:00:00Z"), flavor: "Ranch", bags: 72, cases: 1, status: "Open" };
var lineMdy = { partner: "Target", po: "T-MDY", due_date: "12/28/2026", flavor: "Ranch", bags: 72, cases: 1, status: "Open" };
var lineIso = { partner: "KeHE", po: "K-ISO", due_date: "2026-12-30", flavor: "Dill Pickle", bags: 36, cases: 1, status: "Open" };
var lineEmpty = { partner: "KeHE", po: "K-EMPTY", due_date: "", flavor: "Ranch", bags: 12, cases: 1, status: "Open" };

assert(DEMAND.dueISO(new Date("2026-12-28T18:00:00Z")) === "2026-12-28", "dueISO accepts a Date object");
assert(DEMAND.dueISO("12/28/2026") === "2026-12-28", "dueISO accepts MM/DD/YYYY");
assert(DEMAND.dueISO("2026-12-28") === "2026-12-28", "dueISO accepts YYYY-MM-DD");
assert(DEMAND.dueISO("") === "" && DEMAND.dueISO(null) === "", "dueISO accepts empty");
assert(plan.parseDue(new Date("2026-12-28T18:00:00Z")) === "2026-12-28", "parseDue accepts a Date object");
assert(plan.parseDue("12/28/2026") === "2026-12-28", "parseDue accepts MM/DD/YYYY");
assert(plan.parseDue("2026-12-30") === "2026-12-30", "parseDue accepts YYYY-MM-DD");
assert(plan.parseDue("") === "" && plan.parseDue(null) === "", "parseDue accepts empty");

try {
  assert(plan.classifyLine(lineMdy, today).keep === true, "classifyLine accepts a Date today");
} catch (e) {
  assert(false, "classifyLine Date today threw " + (e && e.message));
}
var staleLine = { partner: "Target", po: "T-OLD", due_date: "12/20/2026", flavor: "Ranch", bags: 72, cases: 1, status: "Open" };
try {
  assert(DEMAND.isStaleTarget(staleLine, today) === true, "isStaleTarget accepts a Date today");
  assert(DEMAND.isStaleTarget(lineMdy, today) === false, "this week's Target PO is not stale");
} catch (e2) {
  assert(false, "isStaleTarget Date today threw " + (e2 && e2.message));
}
try {
  assert(SPS.isStaleTarget(staleLine, today) === true, "SPS isStaleTarget accepts a Date today");
} catch (e3) {
  assert(false, "SPS isStaleTarget Date today threw " + (e3 && e3.message));
}
try {
  DEMAND.weekStartISO(today);
  SPS.weekStartISO(today);
} catch (e4) {
  assert(false, "weekStartISO Date threw " + (e4 && e4.message));
}

[lineDate, lineMdy, lineIso, lineEmpty].forEach(function (line) {
  try {
    var c = plan.classifyLine(line, today);
    assert(c && typeof c.keep === "boolean", "classifyLine handles due " + String(line.due_date));
  } catch (err) {
    assert(false, "classifyLine due " + String(line.due_date) + " threw " + (err && err.message));
  }
});

try {
  var states = plan.openDemandStates([lineDate, lineMdy, lineIso, lineEmpty], { today: today });
  assert(states && states.past && states.past.pos >= 1, "openDemandStates accepts a Date today");
} catch (e5) {
  assert(false, "openDemandStates Date today threw " + (e5 && e5.message));
}

assert(read("app.js").indexOf("classifyLine(r, new Date())") < 0, "Order Board no longer passes a Date into classifyLine");
assert(read("app.js").indexOf("MAKE_PLAN.classifyLine(r, planToday())") >= 0, "Order Board passes a Denver date string");
assert(read("dept-homes.js").indexOf("classifyLine(r, new Date())") < 0, "demand home no longer passes a Date into classifyLine");
assert(read("index.html").indexOf("app.js?b=236") >= 0, "app cache bust");
assert(read("index.html").indexOf("demand.js?b=14") >= 0, "demand cache bust");
assert(read("index.html").indexOf("make-plan.js?b=10") >= 0, "make-plan cache bust");
assert(read("index.html").indexOf("dept-homes.js?b=50") >= 0, "dept-homes cache bust");
assert(read("index.html").indexOf("sps-map.js?b=15") >= 0, "sps-map cache bust");

function serve() {
  var http = require("http");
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
function installFake() {
  var session = { user: { id: "view-1", email: "viewer@smackinsnacks.com" } };
  function builder(table) {
    var b = {};
    function chain() { return b; }
    ["select", "insert", "update", "upsert", "delete", "eq", "order", "limit", "in", "or", "gte", "lte", "neq", "gt", "range", "single", "maybeSingle"].forEach(function (name) {
      b[name] = chain;
    });
    b.then = function (resolve, reject) {
      var data = [];
      if (table === "items") data = [{ id: "BAG4-S08", code: "BAG4-S08", name: "Ranch 4oz", category: "bag4", unit: "bags", flavor: "Ranch" }];
      if (table === "demand_lines") {
        data = [
          { id: "D1", partner: "Target", po: "T-DATE", flavor: "Ranch", flavor_code: "S08", bags: 72, cases: 1, due_date: "12/28/2026", status: "Open", source: "SPS" },
          { id: "D2", partner: "KeHE", po: "K-ISO", flavor: "Ranch", flavor_code: "S08", bags: 36, cases: 1, due_date: "2026-12-30", status: "Open", source: "SPS" },
          { id: "D3", partner: "KeHE", po: "K-EMPTY", flavor: "Ranch", flavor_code: "S08", bags: 12, cases: 1, due_date: "", status: "Open", source: "SPS" }
        ];
      }
      return Promise.resolve({ data: data, error: null }).then(resolve, reject);
    };
    return b;
  }
  window.supabase = {
    createClient: function () {
      var ch = { on: function () { return ch; }, subscribe: function () { return { unsubscribe: function () {} }; } };
      return {
        auth: {
          getSession: function () { return Promise.resolve({ data: { session: session } }); },
          onAuthStateChange: function (cb) {
            setTimeout(function () { try { cb("SIGNED_IN", session); } catch (e) {} }, 0);
            return { data: { subscription: { unsubscribe: function () {} } } };
          },
          signOut: function () { return Promise.resolve({ error: null }); }
        },
        from: builder,
        channel: function () { return ch; },
        removeChannel: function () {}
      };
    }
  };
}

async function smoke() {
  var playwright;
  try { playwright = require("playwright-core"); }
  catch (e) { console.log("skip browser smoke: playwright-core is not installed"); return; }
  var server = serve();
  await new Promise(function (resolve) { server.listen(0, "127.0.0.1", resolve); });
  var port = server.address().port;
  var browser = await playwright.chromium.launch({ channel: "chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  var page = await browser.newPage();
  page.setDefaultTimeout(30000);
  var errors = [];
  page.on("pageerror", function (err) { errors.push(String(err && err.message || err)); });
  await page.route("**/@supabase/supabase-js@2.116.0*", function (route) {
    route.fulfill({ status: 200, contentType: "application/javascript", body: "/* stub */" });
  });
  await page.route(/service-worker\.js/, function (route) {
    route.fulfill({ status: 200, contentType: "application/javascript", body: "self.addEventListener('install',function(){});" });
  });
  await page.addInitScript(installFake);
  await page.goto("http://127.0.0.1:" + port + "/index.html", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(function () { return window.DB && window.UI_go && window.MAKE_PLAN && (!DB.ready || DB.ready()) && DB.demandLines && DB.demandLines().length; });
  await page.evaluate(function () {
    var rows = DB.demandLines ? DB.demandLines() : [];
    if (rows[0]) rows[0].due_date = new Date("2026-12-28T12:00:00Z");
    window.UI_go("makeplan");
    window.UI_go("demandboard");
  });
  var text = await page.locator("#view").innerText();
  var active = await page.evaluate(function () {
    var btn = document.querySelector(".dmd-family button.active");
    return btn ? btn.textContent : "";
  });
  assert(/order board/i.test(text) || /order board/i.test(active), "Order Board opens");
  assert(text.indexOf("T-DATE") >= 0 && text.indexOf("K-ISO") >= 0, "Order Board lists mixed date formats");
  var pageErrors = errors.filter(function (e) { return /Invalid time value/.test(e); });
  assert(!pageErrors.length, "Order Board does not throw Invalid time value: " + pageErrors.join(" | "));
  var other = errors.filter(function (e) { return !/Failed to load resource/.test(e) && !/wip-production/.test(e) && !/Invalid time value/.test(e); });
  assert(!other.length, "no page errors: " + other.join(" | "));
  await browser.close();
  server.close();
}

smoke().then(function () {
  if (failed) {
    console.error(failed + " failed");
    process.exit(1);
  }
  console.log("order board ok");
}).catch(function (err) {
  console.error(err && err.stack || err);
  process.exit(1);
});
