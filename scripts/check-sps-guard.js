#!/usr/bin/env node
/* v328 (TSO-15 / TSO-16, approved by Troy 2026-11-30).
   - Re-importing a PO never reopens or replaces a Complete line, and adds no duplicates
     (DB.importDemand used by "SPS Auto", and the sps-sync replaceDemand upsert).
   - A Target PO with a ship date before this week is an exception, not open demand.
   - Target 850 ship (037) and cancel (038) dates are saved.
   - Vistar UPC 085007304991 is Honey BBQ (A-Rod) B4-L04; VP48 bucket is 54 x 1.5 oz bags.
   No network. */
"use strict";

var fs = require("fs");
var path = require("path");
var DEMAND = require("../demand.js");
global.DEMAND = DEMAND;
var SPS = require("../sps-map.js");
var plan = require("../make-plan.js");

var failed = 0;
var passed = 0;
function eq(cond, msg) { if (cond) { passed++; return; } failed++; console.error("FAIL:", msg); }
function read(rel) { return fs.readFileSync(path.join(__dirname, "..", rel), "utf8"); }

// ---- Target 850 dates (shape of Target PO 10002218030-0551 as stored in sps_transactions) ----
var target850 = {
  Header: {
    OrderHeader: { TradingPartnerId: "009ALLSMACKINSU", PurchaseOrderNumber: "10002218030-0551", Vendor: "2004694", PurchaseOrderDate: "2026-11-30" },
    Dates: [{ Date: "2026-12-14", DateTimeQualifier: "037" }, { Date: "2026-12-15", DateTimeQualifier: "038" }],
    Address: [{ AddressTypeCode: "ST", AddressName: "TARGET DC 0551", AddressLocationNumber: "0551" }]
  },
  LineItem: [{
    OrderLine: { LineSequenceNumber: "1", OrderQty: 72, OrderQtyUOM: "EA", PurchasePrice: 1.52, ConsumerPackageCode: "860008266217", BuyerPartNumber: "071081448" },
    PhysicalDetails: [{ PackValue: 12, PackQualifier: "OU" }, { PackValue: 6, PackQualifier: "IN" }],
    ProductOrItemDescription: [{ ProductDescription: "SMACKIN' Garlic Parmesan4oz" }]
  }],
  Summary: { TotalLineItemNumber: 1 }
};
var m = SPS.mapDocument(target850);
eq(m.dates.requestedShip === "2026-12-14" && m.dates.cancelAfter === "2026-12-15", "037/038 map to ship and cancel");
eq(m.dates.shipNotBefore === "2026-12-14" && m.dates.shipNoLater === "2026-12-15", "raw ship window kept");
var st = Object.values(SPS.interpret([{ json: target850 }]).states)[0];
var order = SPS.buildOrder(st, "out", "", SPS.flagsOf(st));
eq(order.ship_date === "12/14/2026", "Target order ship_date saved, got " + order.ship_date);
eq(order.notes.indexOf("Ship 12/14/2026 · cancel 12/15/2026") > 0, "Target order notes carry the cancel date");
eq(order.appointment === "" && order.status === "Open", "no appointment invented, status still Open");
var dem = SPS.buildDemand(st, "out");
eq(dem.length === 1 && dem[0].due_date === "12/14/2026", "Target demand due date is the ship date");
eq(/ · ship 12\/14\/2026 · cancel 12\/15\/2026$/.test(dem[0].notes), "Target demand notes carry ship and cancel");
eq(!/\bpickup\b/i.test(dem[0].notes), "ship/cancel text does not read as a booked pickup");
// Older qualifiers still win when present.
var old = SPS.mapDocument({ Header: { OrderHeader: { PurchaseOrderNumber: "X" }, Dates: [{ Date: "2026-12-01", DateTimeQualifier: "010" }, { Date: "2026-12-09", DateTimeQualifier: "001" }, { Date: "2026-12-05", DateTimeQualifier: "037" }] }, LineItem: [] });
eq(old.dates.requestedShip === "2026-12-01" && old.dates.cancelAfter === "2026-12-09", "010/001 still win over 037/038");

// ---- Vistar mapping (Vistar Retail West PO 88764453 lines 1, 3, 5) ----
function vistarLine(no, qty, price, upc, buyer, desc) {
  return { OrderLine: { LineSequenceNumber: String(no), OrderQty: qty, OrderQtyUOM: "CA", PurchasePrice: price, ConsumerPackageCode: upc, BuyerPartNumber: buyer }, ProductOrItemDescription: [{ ProductDescription: desc }] };
}
var vistar = {
  Header: { OrderHeader: { TradingPartnerId: "VISTAR", PurchaseOrderNumber: "88764453" }, Dates: [{ Date: "2026-12-11", DateTimeQualifier: "002" }], Address: [{ AddressTypeCode: "ST", AddressName: "Vistar Retail West", AddressLocationNumber: "0407089194007" }] },
  LineItem: [
    vistarLine(1, 5, 118.8, "085007304991", "SMA04991", "6/12 4 oz Sunflower Arod Honey BBQ"),
    vistarLine(3, 3, 45, "085004786591", "SMA55729", "54 1.5 oz Sunflower Seeds Variety Bucket"),
    vistarLine(5, 5, 118.8, "085004786544", "SMA86544", "6/12 4 oz Seed Sunflower BBQ Backyard")
  ]
};
var vs = Object.values(SPS.interpret([{ json: vistar }]).states)[0];
var vrows = SPS.buildDemand(vs, "out");
function byLine(n) { return vrows.filter(function (r) { return r.notes.indexOf("[[SPSFEED:" + n + ":") >= 0; })[0]; }
eq(byLine(1).flavor === "Honey BBQ (A-Rod)" && byLine(1).flavor_code === "L04" && byLine(1).bags === 360, "UPC 085007304991 is Honey BBQ (A-Rod) L04, 360 bags");
eq(byLine(5).flavor === "Backyard BBQ" && byLine(5).flavor_code === "S03" && byLine(5).bags === 360, "real Backyard BBQ stays S03");
eq(byLine(3).flavor_code === "VP48" && byLine(3).cases === 3 && byLine(3).bags === 162, "VP48 3 buckets = 162 bags, got " + byLine(3).bags);
eq(byLine(3).notes.indexOf("[[PACK:bucket15]]") === 0, "VP48 carries the bucket15 pack tag");
eq(vrows.length === 3, "bucket does not explode into components");
var east = SPS.buildDemand({ partner: "Vistar Retail East", po: "88763072", orderLines: [{ lineNo: "3", qty: 9, uom: "CA", unitPrice: 45, upc: "085004786591", buyerItem: "SMA55729", description: "54 1.5 oz Sunflower Seeds Variety Bucket" }] }, "out")[0];
eq(east.bags === 486 && east.cases === 9, "Vistar East VP48 9 buckets = 486 bags");
var honeyByDesc = SPS.buildDemand({ partner: "X", po: "P", orderLines: [{ lineNo: "1", qty: 2, uom: "CA", upc: "000000000000", description: "6/12 4 oz Sunflower Arod Honey BBQ" }] }, "out")[0];
eq(honeyByDesc.flavor === "Honey BBQ (A-Rod)", "A-Rod description maps without the UPC too");
var fourVar = SPS.buildDemand({ partner: "X", po: "P", orderLines: [{ lineNo: "1", qty: 2, uom: "CA", description: "SEEDS SUNFLWR 4VAR 48PC" }] }, "out");
eq(fourVar.length === 5 && fourVar[0].bags === 0, "4VAR 48PC display still explodes into 4 components");
// CSV path keeps step.
var csv = "PO Number,Record Type,Qty Ordered,Unit of Measure,Product/Item Description,Unit Price,Partner,Delivery Dates\n" +
  "88764453,H,,,,,Vistar Retail West,12/11/2026\n" +
  "88764453,D,5,CA,6/12 4 oz Sunflower Arod Honey BBQ,118.8,,\n" +
  "88764453,D,3,CA,54 1.5 oz Sunflower Seeds Variety Bucket,45,,\n";
var parsed = DEMAND.parseSPS(csv).lines;
eq(parsed[0].flavor === "Honey BBQ (A-Rod)" && parsed[0].flavor_code === "L04" && parsed[0].bags === 360, "CSV: A-Rod Honey BBQ is L04");
eq(parsed[1].flavor_code === "VP48" && parsed[1].bags === 162 && parsed[1].notes.indexOf("[[PACK:bucket15]]") === 0, "CSV: VP48 bucket is 54 per unit");

// ---- Target before this week is an exception ----
var TODAY = "2026-11-30";
var stale = { partner: "Target", po: "10002181608", due_date: "11/23/2026", flavor: "Ranch", bags: 44280, status: "Open", source: "SPS", imported_by: "SPS Auto" };
var thisWeek = { partner: "Target", po: "10002192961", due_date: "11/30/2026", flavor: "Ranch", bags: 31176, status: "Open", source: "SPS", imported_by: "SPS Auto" };
var vistarPast = { partner: "Vistar Retail East", po: "V1", due_date: "11/20/2026", flavor: "Ranch", bags: 72, status: "Open", source: "SPS" };
eq(DEMAND.weekStartISO(TODAY) === "2026-11-30" && DEMAND.weekStartISO("2026-12-06") === "2026-11-30", "Denver week starts Monday");
eq(DEMAND.isStaleTarget(stale, TODAY) && !DEMAND.isStaleTarget(thisWeek, TODAY) && !DEMAND.isStaleTarget(vistarPast, TODAY), "only Target before this week is stale");
eq(!DEMAND.isStaleTarget(Object.assign({}, stale, { status: "Complete" }), TODAY), "closed lines are not exceptions");
eq(SPS.isStaleTarget(stale, TODAY) === true && SPS.isStaleTarget(thisWeek, TODAY) === false, "sps-map rule matches demand.js");
eq(SPS.countsForBuild(stale, TODAY) === false && SPS.countsForBuild(thisWeek, TODAY) === true, "build need leaves out the stale Target PO");
var filterToday = DEMAND.denverToday();
var filterParts = filterToday.split("-");
var filterDue = Number(filterParts[1]) + "/" + Number(filterParts[2]) + "/" + filterParts[0];
var filterLive = Object.assign({}, thisWeek, { due_date: filterDue, po: "LIVEWEEK" });
var filterOld = Object.assign({}, stale, { due_date: "01/06/2020", po: "OLDWEEK" });
var filtered = [filterOld, filterLive].filter(SPS.countsForBuild);
eq(filtered.length === 1 && filtered[0].po === "LIVEWEEK", "countsForBuild still works as an array filter callback");
var safety = DEMAND.pastDueSafety([stale, thisWeek, vistarPast], [], { today: TODAY });
eq(safety.flags.indexOf("Target PO before this week") >= 0 && safety.targetStale.length === 1 && safety.targetStale[0].po === "10002181608" && safety.targetStale[0].bags === 44280, "Data Health flags the stale Target PO");
eq(safety.close.length === 0, "flagging does not close anything");
eq(stale.status === "Open", "the stale Target row itself is unchanged");
var census = DEMAND.openCensus([stale, thisWeek, vistarPast], TODAY);
eq(census.bags === 31176 + 72 && census.pos === 2, "open census leaves out the stale Target PO");
var mp = plan.build({ now: new Date("2026-11-30T18:00:00Z"), lines: [stale, thisWeek, { partner: "Vistar Retail West", po: "88764453", due_date: "12/11/2026", flavor: "Variety Pack", flavor_code: "VP48", bags: 162, cases: 3, status: "Open", notes: "[[PACK:bucket15]] x" }], items: [], stock: [], purchaseOrders: [] });
eq(mp.headline.demand === 31176, "Make Plan 4 oz demand leaves out the stale Target PO and the 1.5 oz bucket, got " + mp.headline.demand);
eq(mp.targetExceptions.length === 1 && mp.notes.some(function (n) { return n.indexOf("Exception: Target PO 10002181608 ship date 11/23/2026") === 0; }), "Make Plan lists the Target exception");
var bucketPack = mp.packs.filter(function (p) { return p.id === "bucket15"; })[0];
eq(bucketPack && bucketPack.headline.demand === 162 && bucketPack.headline.cases === 3, "1.5 oz buckets are their own pack at 54 per bucket");

// ---- DB.importDemand re-import guard (functional, against an in-memory table) ----
function fakeSb(table) {
  function q(op, payload) {
    var f = []; var ins = null; var lim = null;
    var api = {
      eq: function (c, v) { f.push(function (r) { return String(r[c]) === String(v); }); return api; },
      in: function (c, vs) { f.push(function (r) { return vs.indexOf(r[c]) >= 0; }); return api; },
      limit: function (n) { lim = n; return api; },
      then: function (res, rej) {
        try {
          var hit = function (r) { return f.every(function (fn) { return fn(r); }); };
          if (op === "delete") { for (var i = table.length - 1; i >= 0; i--) if (hit(table[i])) table.splice(i, 1); return Promise.resolve({ error: null }).then(res, rej); }
          if (op === "insert") { payload.forEach(function (r) { table.push(Object.assign({ id: "id" + (table.length + 1) + "-" + Math.random().toString(36).slice(2, 6) }, r)); }); return Promise.resolve({ error: null }).then(res, rej); }
          var rows = table.filter(hit).map(function (r) { return Object.assign({}, r); });
          return Promise.resolve({ data: lim ? rows.slice(0, lim) : rows, error: null }).then(res, rej);
        } catch (e) { return Promise.reject(e).then(res, rej); }
      }
    };
    return api;
  }
  return { from: function () { return { delete: function () { return q("delete"); }, select: function () { return q("select"); }, insert: function (rows) { return q("insert", rows); } }; } };
}
var dbSrc = read("db.js");
var start = dbSrc.indexOf("  const DMD_COLS");
var end = dbSrc.indexOf("  function demandApi()");
eq(start > 0 && end > start, "importDemand block found");
var table = [];
var logs = [];
var factory = new Function("sb", "mode", "cache", "cloud", "local", "emit", "must",
  dbSrc.slice(start, end) + "\nreturn importDemand;");
var importDemand = factory(fakeSb(table), "cloud", {}, { addLog: function (e) { logs.push(e); return Promise.resolve(); }, loadAll: function () { return Promise.resolve(); } }, {}, function () {},
  function (p) { return Promise.resolve(p).then(function (r) { if (r && r.error) throw new Error(r.error.message); return r; }); });
var batch = [
  { source: "SPS", partner: "Target", po: "10002181608", dc: "0551", flavor: "Ranch", flavor_code: "S08", bags: 720, due_date: "11/23/2026" },
  { source: "SPS", partner: "Target", po: "10002181608", dc: "0553", flavor: "Ranch", flavor_code: "S08", bags: 360, due_date: "11/23/2026" },
  { source: "SPS", partner: "Target", po: "10002181608", dc: "0553", flavor: "Dill Pickle", flavor_code: "S05", bags: 144, due_date: "11/23/2026" }
];
(async function () {
  await importDemand(batch, { batch_label: "first" }, "SPS Auto");
  eq(table.length === 3 && table.every(function (r) { return r.status === "Open"; }), "first import loads 3 Open lines");
  var done = table.filter(function (r) { return r.dc === "0551"; })[0];
  done.status = "Complete"; done.notes = "[[CLOSED:2026-11-30:sps-810]]";
  var doneId = done.id;
  var res = await importDemand(batch, { batch_label: "second" }, "SPS Auto");
  await importDemand(batch, { batch_label: "third" }, "SPS Auto");
  var again = table.filter(function (r) { return r.po === "10002181608"; });
  eq(again.length === 3, "re-import twice: still 3 lines, no duplicates (got " + again.length + ")");
  var kept = again.filter(function (r) { return r.id === doneId; })[0];
  eq(kept && kept.status === "Complete" && kept.batch_label === "first" && kept.notes.indexOf("[[CLOSED:") === 0, "the Complete line keeps its status, batch, and close note");
  eq(again.filter(function (r) { return r.dc === "0551"; }).length === 1, "no Open twin of the Complete line");
  eq(again.filter(function (r) { return r.status === "Open"; }).length === 2 && again.filter(function (r) { return r.status === "Open"; }).every(function (r) { return r.batch_label === "third"; }), "Open lines are still replaced by the newest batch");
  eq(res.kept === 1 && res.count === 2, "importDemand reports 1 kept, 2 loaded");
  eq(logs.some(function (l) { return /already Complete, kept as is/.test(l.d); }), "the log says the Complete line was kept");
  // A New line is replaced too (it used to be left behind and duplicated).
  table.filter(function (r) { return r.dc === "0553" && r.flavor_code === "S08"; })[0].status = "New";
  await importDemand(batch, { batch_label: "fourth" }, "SPS Auto");
  eq(table.filter(function (r) { return r.po === "10002181608"; }).length === 3, "a New line is replaced, not duplicated");

  // ---- sps-sync replaceDemand guard (functional) ----
  var fnSrc = read("supabase/functions/sps-sync/index.js");
  var rs = fnSrc.indexOf("async function replaceDemand(");
  var re = fnSrc.indexOf("function txPathFilter(");
  eq(rs > 0 && re > rs, "replaceDemand found");
  var store = {};
  var restLog = [];
  async function rest(p, opts) {
    restLog.push([opts && opts.method || "GET", p.split("?")[0]]);
    if (p.indexOf("demand_lines?on_conflict=id") === 0) { opts.body.forEach(function (r) { store[r.id] = Object.assign({}, store[r.id] || {}, r); }); return null; }
    if (p.indexOf("demand_lines?select=") === 0) return Object.keys(store).map(function (k) { return { id: k, status: store[k].status, notes: store[k].notes }; });
    if (p.indexOf("demand_lines?") === 0 && opts && opts.method === "PATCH") { var id = decodeURIComponent(p.split("id=eq.")[1]); store[id] = Object.assign(store[id], opts.body); return null; }
    return null;
  }
  var mk = new Function("SPS", "DEMAND", "rest", "pgEq", "uuidNamed", "addLog", fnSrc.slice(rs, re) + "\nreturn replaceDemand;");
  var fnLogs = [];
  var replaceDemand = mk(SPS, DEMAND, rest, SPS.pgEq, async function (s) { return "u-" + s.replace(/[^a-z0-9]/gi, "").slice(-24); }, async function (e) { fnLogs.push(e); });
  await replaceDemand(vs, "out");
  var ids = Object.keys(store);
  eq(ids.length === 3 && ids.every(function (k) { return store[k].status === "Open"; }), "feed loads 3 Open lines");
  store[ids[0]].status = "Complete";
  store[ids[0]].notes = "[[CLOSED:2026-11-30:sps-810]]";
  await replaceDemand(vs, "out");
  await replaceDemand(vs, "out");
  eq(Object.keys(store).length === 3, "feed re-import adds no rows");
  eq(store[ids[0]].status === "Complete" && store[ids[0]].notes.indexOf("[[CLOSED:") === 0, "feed re-import keeps the Complete line");
  eq(store[ids[1]].status === "Open" && store[ids[2]].status === "Open", "other lines stay Open");
  eq(fnLogs.some(function (l) { return l.a === "Demand re-import guard"; }), "feed logs the guard");

  // ---- static checks ----
  var html = read("index.html");
  eq(html.indexOf('src="sps-map.js?b=16"') > 0 && html.indexOf('src="demand.js?b=15"') > 0 && html.indexOf('src="make-plan.js?b=10"') > 0 && html.indexOf('src="db.js?b=119"') > 0 && html.indexOf('src="cashew-ship.js?b=1"') > 0 && html.indexOf('src="data-health.js?b=21"') > 0 && html.indexOf('src="demand-wos.js?b=3"') > 0, "cache busts");
  eq(html.indexOf('var EMBEDDED = "smackin-inv-v365"') > 0 && read("sw-escape.js").indexOf('var EMBEDDED = "smackin-inv-v365"') >= 0, "EMBEDDED v335");
  eq(read("service-worker.js").indexOf('const CACHE = "smackin-inv-v365"') >= 0 && read("build-id.txt").trim() === "smackin-inv-v365", "CACHE and build-id v335");
  eq(read("data-health.js").indexOf("Target PO before this week") > 0, "Data Health shows the Target exception");
  eq(read("supabase/migrations/20261130150000_demand_keep_complete.sql").indexOf("demand_keep_complete") > 0, "DB guard migration is in the repo");

  if (failed) { console.error(failed + " failed"); process.exit(1); }
  console.log("ok " + passed + " sps guard checks");
})().catch(function (e) { console.error("FAIL: threw", e && e.stack || e); process.exit(1); });
