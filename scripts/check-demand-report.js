#!/usr/bin/env node
/* Demand Report math and wiring. No network. No stock writes. */
"use strict";

var fs = require("fs");
var path = require("path");
var vm = require("vm");

var root = path.resolve(__dirname, "..");
var failed = 0;
function eq(ok, msg) {
  if (!ok) { failed++; console.error("FAIL", msg); }
}
function read(rel) { return fs.readFileSync(path.join(root, rel), "utf8"); }

var src = read("demand-report.js");
eq(src.indexOf("setInterval") < 0, "no setInterval");
eq(src.indexOf("MutationObserver") >= 0, "nav uses MutationObserver");
eq(src.indexOf("SMK_VIEW_LOCKS") >= 0, "view lock");
eq(src.indexOf("\u2014") < 0 && src.indexOf("\u2013") < 0, "no em dash");
eq(src.indexOf(".insert(") < 0 && src.indexOf(".update(") < 0 && src.indexOf(".delete(") < 0, "read only");
eq(read("index.html").indexOf('demand-report.js?b=2') >= 0, "script tag");
eq(read("service-worker.js").indexOf("./demand-report.js") >= 0, "precached");
eq(read("service-worker.js").indexOf('const CACHE = "smackin-inv-v362"') >= 0, "cache bump");
eq(src.indexOf("Data Freshness") >= 0 && src.indexOf("MAX(updated_at)") >= 0 && src.indexOf("production_days") >= 0, "freshness strip");
eq(read("dept-homes.js").indexOf("demandreport") >= 0, "plan tab");
eq(read("index.html").indexOf("xlsx@0.18.5") >= 0 && read("index.html").indexOf("jspdf/2.5.1") >= 0, "cdn libs");

var sandbox = {
  window: {},
  document: {
    readyState: "complete",
    getElementById: function () { return null; },
    addEventListener: function () {},
    createElement: function () { return { style: {}, setAttribute: function () {}, appendChild: function () {} }; },
    head: { appendChild: function () {} },
    documentElement: {}
  },
  MutationObserver: function () { this.observe = function () {}; },
  console: console
};
sandbox.window = sandbox;
vm.runInNewContext(src, sandbox, { filename: "demand-report.js" });
var R = sandbox.DEMANDREPORT;
eq(!!R && typeof R.compute === "function", "exports compute");

var NOW = new Date("2026-12-21T18:00:00Z");
var items = [
  { id: "BAG4-S05", code: "B4-S05", category: "bag4", flavor: "Dill Pickle", name: "Bags 4oz - Dill Pickle" },
  { id: "BAG4-S01", code: "B4-S01", category: "bag4", flavor: "OG Original", name: "Bags 4oz - OG Original" },
  { id: "BAG15-S05", code: "B15-S05", category: "bag15", flavor: "Dill Pickle", name: "Bags 1.5oz - Dill Pickle" }
];
var stock = [
  { item_id: "BAG4-S05", location: "A-01-L1", qty: 1000 },
  { item_id: "B4-S05", location: "RECEIVING", qty: 200 },
  { item_id: "BAG4-S05", location: "QUARANTINE", qty: 50 },
  { item_id: "BAG4-S01", location: "A-02-L1", qty: 40 },
  { item_id: "BAG15-S05", location: "S27-01", qty: 9000 }
];
eq(R.sumStock(stock, items[0], false) === 1250, "sum uses id and code, got " + R.sumStock(stock, items[0], false));

var report = R.compute({
  now: NOW,
  today: "2026-12-21",
  items: items,
  stock: stock,
  lines: [
    { partner: "KeHE", po: "K1", flavor: "Dill Pickle", flavor_code: "S05", bags: 2000, cases: 28, status: "Open", due_date: "12/22/2026", notes: "[[PACK:seed4]]" },
    { partner: "Target", po: "T-OLD", flavor: "OG Original", flavor_code: "S01", bags: 720, cases: 10, status: "Open", due_date: "12/01/2026", notes: "[[PACK:seed4]]" },
    { partner: "KeHE", po: "ASN1", flavor: "Dill Pickle", bags: 72, status: "Open", notes: "[[SPSSTAGE:asn-accepted]] [[PACK:seed4]]" },
    { partner: "KeHE", po: "DONE", flavor: "Dill Pickle", bags: 72, status: "Complete", notes: "[[PACK:seed4]]" },
    { partner: "Bass Pro", po: "B1", flavor: "OG Original", flavor_code: "S01", bags: 144, cases: 2, status: "Open", due_date: "12/18/2026", notes: "[[PACK:seed4]]" }
  ]
});

var dill = report.skuRows.filter(function (r) { return r.flavor === "Dill Pickle" && r.pack === "seed4"; })[0];
eq(!!dill, "dill row");
eq(dill && dill.demand === 2000, "ASN and complete stay out of demand, got " + (dill && dill.demand));
eq(dill && dill.onHand === 1250, "on-hand sums id + code stock rows, got " + (dill && dill.onHand));
eq(dill && dill.needed === 750, "needed is demand minus on-hand, got " + (dill && dill.needed));
eq(!report.skuRows.some(function (r) { return r.flavor === "OG Original" && r.partners.indexOf("Target") >= 0 && r.demand === 720; }), "stale Target PO is not demand");
var og = report.skuRows.filter(function (r) { return r.flavor === "OG Original"; })[0];
eq(og && og.demand === 144 && og.onHand === 40 && og.needed === 104, "Bass Pro OG shortage");
eq(report.skuRows[0].needed >= report.skuRows[report.skuRows.length - 1].needed, "sorted by shortage");
eq(report.kpis.shortSkus === 2, "two short SKUs, got " + report.kpis.shortSkus);
eq(report.kpis.openOrders === 2, "two open POs, got " + report.kpis.openOrders);
eq(report.orderRows.some(function (o) { return o.po === "K1" && o.partner === "KeHE"; }), "open order listed");

var filtered = R.applyFilters(report, { shortagesOnly: true, pack: "seed4", channel: "KeHE", q: "dill" });
eq(filtered.skuRows.length === 1 && filtered.skuRows[0].flavor === "Dill Pickle", "filters shortages, size, customer, search");
eq(R.summaryCsv(filtered.skuRows).indexOf("Dill Pickle") >= 0, "csv has flavor");
eq(R.summaryCsv(filtered.skuRows).indexOf("Smackin") < 0, "csv is the table");

eq(R.maxStamp([
  { updated_at: "2026-12-21T16:00:00Z" },
  { updated_at: "2026-12-21T17:30:00Z" },
  { updated_at: "2026-12-21T15:00:00Z" }
], ["updated_at"]) === "2026-12-21T17:30:00.000Z", "max stamp");

var bizNow = new Date("2026-12-21T18:00:00Z"); // Monday 11:00 AM MT
eq(R.isBusinessHours(bizNow) === true, "Monday 11 AM MT is business hours");
eq(R.isBusinessHours(new Date("2026-12-20T18:00:00Z")) === false, "Sunday is not business hours");
eq(R.staleLevel("2026-12-21T17:00:00Z", bizNow, true) === "", "one hour old is current");
eq(R.staleLevel("2026-12-21T13:00:00Z", bizNow, true) === "amber", "five hours old is amber stale");
eq(R.staleLevel("2026-12-21T08:00:00Z", bizNow, true) === "red", "ten hours old is red stale");
eq(R.staleLevel("2026-12-21T08:00:00Z", new Date("2026-12-20T18:00:00Z"), true) === "", "weekend does not warn");
eq(R.staleLevel("2026-12-21T08:00:00Z", bizNow, false) === "", "orders do not get the stale badge");

var freshReport = R.compute({
  now: bizNow,
  today: "2026-12-21",
  items: items,
  stock: stock.map(function (r, i) { return Object.assign({}, r, { updated_at: i === 0 ? "2026-12-21T12:00:00Z" : "2026-12-21T11:00:00Z" }); }),
  orders: [{ created_at: "2026-12-21T16:10:00Z" }],
  lines: [
    { partner: "KeHE", po: "K1", flavor: "Dill Pickle", flavor_code: "S05", bags: 2000, cases: 28, status: "Open", due_date: "12/22/2026", notes: "[[PACK:seed4]]", created_at: "2026-12-21T17:40:00Z" }
  ],
  prodDays: [{ updated_at: "2026-12-21T14:00:00Z" }]
});
eq(freshReport.freshness.sources[0].at === "2026-12-21T12:00:00.000Z", "stock max updated_at");
eq(freshReport.freshness.sources[1].at === "2026-12-21T17:40:00.000Z", "demand max created_at");
eq(freshReport.freshness.sources[2].display.indexOf("MT") >= 0 || freshReport.freshness.sources[2].display.indexOf("MST") >= 0 || freshReport.freshness.sources[2].display.indexOf("MDT") >= 0, "orders time in Mountain Time");
eq(freshReport.freshness.sources[0].stale === true && freshReport.freshness.sources[0].level === "amber", "stock older than 4 hours is stale in business hours");
eq(freshReport.freshness.sources[1].stale === false, "fresh demand lines are not stale");
eq(freshReport.freshness.anyStale === true, "strip flags stale stock");

if (failed) {
  console.error(failed + " demand report check(s) failed");
  process.exit(1);
}
console.log("demand report ok");
