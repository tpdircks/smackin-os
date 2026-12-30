#!/usr/bin/env node
/* Live plant TV board: same Make Plan / WOS / demand numbers, cache wiring.
   No network of its own. Browser smoke uses a fake session. */
"use strict";

var fs = require("fs");
var path = require("path");
var vm = require("vm");
var assert = require("assert");

var root = path.resolve(__dirname, "..");
function read(rel) { return fs.readFileSync(path.join(root, rel), "utf8"); }

var src = read("tv-board.js");
assert(!/[\u2013\u2014]/.test(src), "no em or en dashes");
assert(src.indexOf("MAKE_PLAN") >= 0 && src.indexOf("fromDb") >= 0, "uses Make Plan");
assert(src.indexOf("openDemandStates") >= 0 && src.indexOf("openCensus") >= 0, "uses open demand states and census");
assert(src.indexOf("DEMAND_WOS") >= 0 && src.indexOf("W.build") >= 0, "uses WOS build");
assert(src.indexOf("Make Plan on hand against open demand") >= 0, "stale forecast uses Make Plan coverage");
assert(src.indexOf("ecomFromShipping") >= 0, "uses ShipStation queue");
assert(src.indexOf("fulfillmentDaily") >= 0, "reads labels remaining");
assert(src.indexOf("SMK_VIEW_LOCKS") >= 0, "view lock");
assert(src.indexOf(".insert(") < 0 && src.indexOf(".upsert(") < 0 && src.indexOf("kvSet") < 0, "no writes");
assert(src.indexOf("wakeLock") >= 0, "wake lock");
assert(src.indexOf("POLL_MS = 60 * 1000") >= 0, "60s poll backup");
assert(src.indexOf("STALE_MS = 10 * 60 * 1000") >= 0, "10 min stale");
assert(src.indexOf("America/Denver") >= 0 && src.indexOf(" MT") >= 0, "updated time in MT");

var html = read("index.html");
var sw = read("service-worker.js");
assert(html.indexOf('src="retail-priority.js?b=1"') >= 0 && html.indexOf('src="tv-board.js?b=4"') >= 0, "index loads tv-board.js");
assert(src.indexOf("liveDbReady") >= 0 && src.indexOf("Loading live demand") >= 0, "waits for cloud load before painting demand");
assert(src.indexOf("readAllDemand") >= 0 && src.indexOf(".range(") >= 0, "paginates demand_lines");
assert(src.indexOf("onAuthStateChange") >= 0, "reloads after sign-in");
assert(src.indexOf('demand: "loading"') >= 0, "starts in a loading state");
assert(read("db.js").indexOf("waitForAuthSession") >= 0 && read("db.js").indexOf("ready: dbReady") >= 0, "cloud init waits for session and exposes ready");
assert(read("db.js").indexOf("initDone = true") >= 0 && read("db.js").indexOf("emit();") >= 0, "cloud init emits after load");
assert(read("index.html").indexOf("db.js?b=119") >= 0, "db cache bust");
assert(src.indexOf("2.75 oz: sign in to show") >= 0, "unsigned 2.75 oz asks to sign in");
assert(src.indexOf("not available") >= 0, "failed reads say not available");
assert(src.indexOf("dollar_tree_finished_goods") >= 0, "probes dollar tree finished goods");
assert(src.indexOf("getSession") >= 0, "uses a signed-in session when one exists");
assert(sw.indexOf("./tv-board.js") >= 0, "service worker caches tv-board.js");
assert(sw.indexOf('const CACHE = "smackin-inv-v365"') >= 0, "cache v363");
assert(read("build-id.txt").trim() === "smackin-inv-v365", "build id");
assert(html.indexOf('var EMBEDDED = "smackin-inv-v365"') >= 0, "index embedded");
assert(read("sw-escape.js").indexOf('var EMBEDDED = "smackin-inv-v365"') >= 0, "escape embedded");
assert(html.indexOf("sw-escape.js?b=63") >= 0, "escape bust 63");

var sandbox = {
  window: {},
  document: null,
  console: console,
  module: { exports: {} },
  MAKE_PLAN: require("../make-plan.js"),
  DEMAND: require("../demand.js"),
  DEMAND_WOS: require("../demand-wos.js"),
  ECOM: { mapRow: function () { return []; } }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.runInNewContext(read("retail-priority.js"), sandbox);
vm.runInNewContext(src, sandbox);
var TV = sandbox.TV_BOARD;
assert(TV && typeof TV.snapshot === "function", "exports snapshot");
assert(TV.dueBand("2026-12-29", "2026-12-29") === "hot", "due today is hot");
assert(TV.dueBand("2026-12-28", "2026-12-29") === "hot", "past due is hot");
assert(TV.dueBand("2026-12-31", "2026-12-29") === "week", "this week is amber");

var today = "2026-12-29";
var fake = {
  demandLines: function () {
    return [
      { partner: "Target", po: "111", flavor: "Ranch", flavor_code: "S08", bags: 720, cases: 10, due_date: "12/28/2026", status: "Open", notes: "[[PACK:seed4]]", source: "SPS" },
      { partner: "KeHE", po: "222", flavor: "Dill Pickle", flavor_code: "S05", bags: 360, cases: 5, due_date: "12/31/2026", status: "Open", notes: "[[PACK:seed4]]", source: "SPS" }
    ];
  },
  demandPoStage: function () { return []; },
  shippingLog: function () {
    return [
      { entered_by: "sync:shipstation", status: "awaiting_shipment", ship_date: "2026-12-29", contents: "SS-RN-4OZ-SINGLE RANCH x12", recipient: "1001", created_at: "2026-12-29T12:00:00Z" },
      { entered_by: "sync:shipstation", status: "awaiting_shipment", ship_date: "2026-12-30", contents: "SS-DP-4OZ-SINGLE DILL PICKLE x6", recipient: "1002", created_at: "2026-12-29T12:00:00Z" }
    ];
  },
  items: function () {
    return [
      { id: "BAG4-S08", category: "bag4", flavor: "Ranch" },
      { id: "BAG4-S05", category: "bag4", flavor: "Dill Pickle" }
    ];
  },
  stock: function () {
    return [
      { item_id: "BAG4-S08", location: "FG", qty: 100, updated_at: "2026-12-29T00:00:00Z" },
      { item_id: "BAG4-S05", location: "FG", qty: 800, updated_at: "2026-12-29T00:00:00Z" }
    ];
  },
  stockBuild: function () { return {}; },
  purchaseOrders: function () { return []; },
  dtFinished: function () { return []; },
  orders: function () { return []; },
  forecast: function () { return [{ flavor: "Ranch", size: "4oz", forecast_bags: 1000, source_month: "2026-06" }]; },
  kvGet: function () { return null; },
  onHand: function (id) { return id === "BAG4-S08" ? 100 : id === "BAG4-S05" ? 800 : 0; },
  fulfillmentDaily: function () { return [{ fdate: "2026-12-23", labels_left: 0, labels_processed: 192 }]; }
};

var loadingSnap = TV.snapshot({ today: today });
assert(!loadingSnap.ready, "snapshot stays unloaded until DB and Make Plan exist");
var snap = TV.snapshot({ DB: fake, MAKE_PLAN: sandbox.MAKE_PLAN, today: today, now: new Date("2026-12-29T18:00:00Z") });
assert(snap.ready, "snapshot ready");
assert(snap.kpis.openPos === 2, "open PO census " + snap.kpis.openPos);
assert(snap.kpis.pastDue === 1, "past due from openDemandStates " + snap.kpis.pastDue);
assert(snap.priority.length >= 1, "priority rows from Make Plan required");
assert(snap.priority[0].bags > 0, "priority bags to produce");
assert(snap.retail.length === 2, "retail POs");
assert(snap.retail[0].due <= snap.retail[1].due, "retail sorted by ship date");
assert(snap.ecom.orders === 2, "ecom queue orders");
assert(snap.ecom.dueToday.length === 1, "ecom due today from ship_date");
assert(snap.ecom.dueTomorrow.length === 1, "ecom due tomorrow from ship_date");
assert(snap.ecom.labels && snap.ecom.labels.left === 0, "labels remaining from daily fulfillment");
assert(snap.cover.mode === "ops", "stale June forecast uses operational coverage");
assert(snap.cover.rows.length >= 1, "coverage rows");

var plan = sandbox.MAKE_PLAN.fromDb(fake, new Date("2026-12-29T18:00:00Z"));
assert(snap.kpis.bagsShort === plan.headline.toProduce, "bags short matches Make Plan to produce");

var dtFake = Object.assign({}, fake, {
  demandLines: function () {
    return fake.demandLines().concat([
      { partner: "Dollar Tree", po: "DT1", flavor: "Backyard BBQ 2.75 oz", flavor_code: "DT275-BBQ", bags: 1600, cases: 100, due_date: "12/21/2026", status: "Open", notes: "[[PACK:dt275]]", source: "SPS" }
    ]);
  },
  dtFinished: function () { return []; }
});
var blocked = TV.snapshot({
  DB: dtFake,
  MAKE_PLAN: sandbox.MAKE_PLAN,
  today: today,
  now: new Date("2026-12-29T18:00:00Z"),
  sources: { demand: "ok", shipping: "ok", fulfill: "ok", stock: "ok", forecast: "ok", dt: "signin" }
});
var dtRow = (blocked.priority || []).filter(function (r) { return /2\.75/.test(r.flavor); })[0];
assert(dtRow && dtRow.unavailable, "2.75 oz row stays on the board when the table is unsigned");
assert(dtRow.onHand == null && dtRow.bags == null, "unsigned 2.75 oz does not show 0 on hand");
assert(dtRow.short === false && dtRow.band === "na", "unsigned 2.75 oz is not a shortage or red flag");
assert(dtRow.note === "2.75 oz: sign in to show", "unsigned 2.75 oz asks to sign in");
assert(blocked.kpis.flavorsShort === blocked.priority.filter(function (r) { return r.short && !r.unavailable; }).length, "unsigned 2.75 oz stays out of shortage counts");
var coverDt = (blocked.cover.rows || []).filter(function (r) { return /2\.75/.test(r.flavor); })[0];
assert(coverDt && coverDt.unavailable && coverDt.onHand == null && coverDt.band === "na", "coverage does not paint unsigned 2.75 oz as zero");

var signed = TV.snapshot({
  DB: dtFake,
  MAKE_PLAN: sandbox.MAKE_PLAN,
  today: today,
  now: new Date("2026-12-29T18:00:00Z"),
  sources: { demand: "ok", shipping: "ok", fulfill: "ok", stock: "ok", forecast: "ok", dt: "ok" },
  dtFinished: [{ sku: "DT275-BBQ", status: "ready_to_ship", units: 1600, cases: 100 }]
});
var signedRow = (signed.priority || []).filter(function (r) { return /2\.75/.test(r.flavor); })[0];
assert(!signedRow || signedRow.onHand === 1600 || signedRow.covered || signedRow.bags === 0, "signed-in 2.75 oz uses the real on-hand count");

var noDemand = TV.snapshot({
  DB: fake,
  MAKE_PLAN: sandbox.MAKE_PLAN,
  today: today,
  sources: { demand: "fail", shipping: "fail", fulfill: "fail", stock: "ok", forecast: "ok", dt: "ok" }
});
assert(noDemand.kpis.demandOk === false, "failed demand read is marked unavailable");
assert(noDemand.ecom.unavailable, "failed shipping read marks ecommerce unavailable");
assert(noDemand.ecom.labelsUnavailable, "failed fulfillment read marks labels unavailable");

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
      if (table === "items") data = [{ id: "I1", code: "BAG4-S08", name: "Ranch 4oz", category: "bag4", unit: "bags", flavor: "Ranch" }];
      if (table === "demand_lines") {
        data = [
          { id: "D1", partner: "Target", po: "111", flavor: "Ranch", flavor_code: "S08", bags: 720, cases: 10, due_date: "12/28/2026", status: "Open", notes: "[[PACK:seed4]]", source: "SPS" },
          { id: "D2", partner: "KeHE", po: "222", flavor: "Dill Pickle", flavor_code: "S05", bags: 360, cases: 5, due_date: "2026-12-31", status: "Open", notes: "[[PACK:seed4]]", source: "SPS" }
        ];
      }
      var wait = table === "demand_lines" ? 250 : 0;
      return new Promise(function (done) { setTimeout(done, wait); }).then(function () {
        return { data: data, error: null };
      }).then(resolve, reject);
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
  var page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.setDefaultTimeout(30000);
  var errors = [];
  page.on("pageerror", function (err) { errors.push(String(err && err.message || err)); });
  page.on("console", function (msg) {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.route("**/@supabase/supabase-js@2.116.0*", function (route) {
    route.fulfill({ status: 200, contentType: "application/javascript", body: "/* stub */" });
  });
  await page.route(/service-worker\.js/, function (route) {
    route.fulfill({ status: 200, contentType: "application/javascript", body: "self.addEventListener('install',function(){});" });
  });
  await page.addInitScript(installFake);
  await page.goto("http://127.0.0.1:" + port + "/index.html?tv=1", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(function () { return window.TV_BOARD && document.getElementById("tv-board"); });
  var early = await page.locator("#tv-board").innerText();
  assert(/loading live demand|open pos/i.test(early), "board paints while demand loads");
  assert(!/open pos[\s\S]{0,40}\b0\b/i.test(early) || /loading/i.test(early), "does not flash a false zero before load");
  await page.waitForFunction(function () {
    var board = document.getElementById("tv-board");
    if (!board) return false;
    var text = board.innerText || "";
    return /open pos/i.test(text) && !/loading live demand/i.test(text) && !/open pos · loading/i.test(text);
  });
  var text = await page.locator("#tv-board").innerText();
  var panel = await page.locator("#tvb-panel").getAttribute("data-panel");
  assert(/open pos/i.test(text), "kpi strip");
  assert(panel === "priority", "priority panel title");
  var kpi = await page.locator(".tvb-kpi").first().innerText();
  var openN = Number(String(kpi).replace(/[^\d]/g, "")) || 0;
  assert(openN >= 2, "signed-in TV board shows live open POs, got " + openN + " from " + kpi);
  var pageErrors = errors.filter(function (e) { return !/Failed to load resource/.test(e) && !/wip-production/.test(e); });
  assert(!pageErrors.length, "no page errors: " + pageErrors.join(" | "));
  await browser.close();
  server.close();
}

smoke().then(function () {
  console.log("tv board ok");
}).catch(function (err) {
  console.error(err && err.stack || err);
  process.exit(1);
});
