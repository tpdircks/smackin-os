#!/usr/bin/env node
/* Pin chain: Target 10002257202, KeHE 4088170, Hy-Vee 407108, Georgia P00634.
   No network. */
"use strict";

var fs = require("fs");
var path = require("path");
var vm = require("vm");
var root = path.resolve(__dirname, "..");
function read(f) { return fs.readFileSync(path.join(root, f), "utf8"); }

var failed = 0;
function eq(ok, msg) { if (!ok) { failed++; console.log("FAIL: " + msg); } }

var RP = require(path.join(root, "retail-priority.js"));
require(path.join(root, "shipping-count.js"));
var HW = require(path.join(root, "home-week.js"));

function keys(rows) { return rows.map(function (r) { return r.po || r.key; }); }

var sample = [
  { po: "10002257202", key: "10002257202" },
  { po: "AAA", key: "AAA" },
  { po: "4088170", key: "4088170" },
  { po: "BBB", key: "BBB" },
  { po: "407108", key: "407108" },
  { po: "CCC", key: "CCC" },
  { po: "P00634", key: "P00634" },
  { po: "DDD", key: "DDD" }
];
var pinned = RP.apply(sample, function (r) { return r.po; });
eq(keys(pinned).join(",") === "10002257202,4088170,407108,P00634,AAA,BBB,CCC,DDD", "chain sits right after Target: " + keys(pinned).join(","));

var noAnchor = sample.filter(function (r) { return r.po !== "10002257202"; });
var left = RP.apply(noAnchor, function (r) { return r.po; });
eq(keys(left).join(",") === "AAA,4088170,407108,P00634,BBB,CCC,DDD", "missing Target leaves KeHE in date position and keeps the rest of the chain: " + keys(left).join(","));
var noHead = sample.filter(function (r) { return r.po !== "10002257202" && r.po !== "4088170"; });
var leftHead = RP.apply(noHead, function (r) { return r.po; });
eq(keys(leftHead).join(",") === "AAA,BBB,407108,P00634,CCC,DDD", "missing Target and KeHE leaves Hy-Vee in date position and Georgia after Hy-Vee: " + keys(leftHead).join(","));

var noKehe = sample.filter(function (r) { return r.po !== "4088170"; });
var fallback = RP.apply(noKehe, function (r) { return r.po; });
eq(keys(fallback).join(",") === "10002257202,407108,P00634,AAA,BBB,CCC,DDD", "Hy-Vee falls back to Target when KeHE is missing: " + keys(fallback).join(","));

eq(RP.pinMatch(" 10002257202-0551 ", "10002257202"), "Target DC suffix matches the PO");
eq(RP.pinMatch("po 4088170", "4088170"), "PO prefix and case match");
eq(RP.pinMatch("p00634", "P00634"), "Georgia PO is case-insensitive");
eq(RP.pinMatch("0407108", "407108"), "leading zeros match");

var today = "2026-12-30";
var praw = {
  demand: [
    { partner: "Target", po: "10002257202-0551", cases: 10, bags: 720, due_date: "1/4/2027", status: "Open" },
    { partner: "KeHE", po: "4088170", cases: 3, bags: 216, due_date: "1/6/2027", status: "Open" },
    { partner: "HY VEE, INC", po: "407108", cases: 3, bags: 216, due_date: "1/6/2027", status: "Open" },
    { partner: "Georgia Wholesale", po: "P00634", cases: 7, bags: 504, due_date: "01/06/2027", status: "Open" },
    { partner: "McLane", po: "MD10100653-01", cases: 4, bags: 288, due_date: "1/6/2027", status: "Open" },
    { partner: "Scheels", po: "023942022", cases: 2, bags: 144, due_date: "1/7/2027", status: "Open" }
  ],
  orders: [],
  stage: []
};
var home = HW.forTest.buildPriorities(praw, today).rows.map(function (r) { return r.key; });
var tAt = home.indexOf("10002257202");
eq(tAt >= 0 && home[tAt + 1] === "4088170" && home[tAt + 2] === "407108" && home[tAt + 3] === "P00634", "Home pin order " + home.join(","));
var rest = home.filter(function (k) { return ["10002257202", "4088170", "407108", "P00634"].indexOf(k) < 0; });
eq(rest.join(",") === "MD10100653,023942022" || rest.indexOf("MD10100653") < rest.indexOf("023942022"), "Home keeps other POs in date order " + rest.join(","));

var noTarget = JSON.parse(JSON.stringify(praw));
noTarget.demand = noTarget.demand.filter(function (d) { return d.partner !== "Target"; });
var home2 = HW.forTest.buildPriorities(noTarget, today).rows.map(function (r) { return r.key; });
eq(home2.join(",") === "MD10100653,4088170,407108,P00634,023942022", "Home without Target keeps KeHE in date position and chains Hy-Vee and Georgia after it: " + home2.join(","));

var SPS = require(path.join(root, "sps-map.js"));
var mapped = SPS.buildDemand({
  partner: "KeHE", po: "4088170",
  orderLines: [{ description: "SUNFLOWER SEEDS CN CHRRO", qty: 1, uom: "CA", lineNo: "2", upc: "860008266231", buyerItem: "02413086" }]
}, "out")[0];
eq(mapped.flavor === "Cinnamon Churro" && mapped.flavor_code === "S02", "sps-map CN CHRRO / UPC maps to S02");
var gtin = SPS.buildDemand({
  partner: "KeHE", po: "4088170",
  orderLines: [{ description: "SUNFLOWER SEEDS", qty: 1, uom: "CA", lineNo: "2", upc: SPS.normUpc("00850047865502", ""), buyerItem: "02413086" }]
}, "out")[0];
eq(gtin.flavor === "Cinnamon Churro" && gtin.flavor_code === "S02", "sps-map GTIN 00850047865502 maps to S02");
var core = SPS.buildDemand({
  partner: "Core-Mark", po: "0714530690",
  orderLines: [{ description: "SMACKIN SUNFLWR SDS SR CRM ON", qty: 1, uom: "CA", lineNo: "6", upc: "085006255781" }]
}, "out")[0];
eq(core.flavor === "UNMAPPED: SMACKIN SUNFLWR SDS SR CRM ON", "Core-Mark SR CRM ON stays unmapped");

var demandCtx = { window: {}, console: console };
demandCtx.window = demandCtx;
vm.createContext(demandCtx);
vm.runInContext(read("demand.js"), demandCtx, { filename: "demand.js" });
var hit = demandCtx.DEMAND.resolveFlavor("SUNFLOWER SEEDS CN CHRRO");
eq(hit && hit.flavor === "Cinnamon Churro" && hit.flavor_code === "S02", "demand.js maps CN CHRRO");
eq(demandCtx.DEMAND.resolveFlavor("SMACKIN SUNFLWR SDS SR CRM ON") == null, "demand.js leaves SR CRM ON unmapped");

var html = read("index.html");
var sw = read("service-worker.js");
eq(html.indexOf('src="retail-priority.js?b=1"') >= 0 && html.indexOf('src="retail-priority.js?b=1"') < html.indexOf('src="tv-board.js?b=4"'), "retail-priority.js loads before tv-board.js");
eq(html.indexOf('src="retail-priority.js?b=1"') < html.indexOf('src="home-week.js?b=4"'), "retail-priority.js loads before home-week.js");
eq(sw.indexOf("./retail-priority.js") >= 0 && sw.indexOf('const CACHE = "smackin-inv-v365"') >= 0, "service worker caches retail-priority.js on v365");
eq(read("home-week.js").indexOf("Tier 3") < 0 && read("tv-board.js").indexOf("Tier 3") < 0, "Home and TV board do not read a Tier 3 hold marker");

var tvSandbox = {
  window: {},
  document: null,
  console: console,
  module: { exports: {} },
  MAKE_PLAN: require(path.join(root, "make-plan.js")),
  DEMAND: require(path.join(root, "demand.js")),
  DEMAND_WOS: require(path.join(root, "demand-wos.js")),
  ECOM: { mapRow: function () { return []; } }
};
tvSandbox.window = tvSandbox;
tvSandbox.globalThis = tvSandbox;
vm.runInNewContext(read("retail-priority.js"), tvSandbox);
vm.runInNewContext(read("tv-board.js"), tvSandbox);
var tvDb = {
  demandLines: function () {
    return [
      { partner: "Target", po: "10002257202-0551", flavor: "Ranch", bags: 720, cases: 10, due_date: "1/4/2027", status: "Open", notes: "[[PACK:seed4]]", source: "SPS" },
      { partner: "Target", po: "10002257202-0553", flavor: "Ranch", bags: 720, cases: 10, due_date: "1/4/2027", status: "Open", notes: "[[PACK:seed4]]", source: "SPS" },
      { partner: "KeHE", po: "4088170", flavor: "Cinnamon Churro", bags: 216, cases: 3, due_date: "1/6/2027", status: "Open", notes: "[[PACK:seed4]]", source: "SPS" },
      { partner: "HY VEE, INC", po: "407108", flavor: "Dill Pickle", bags: 216, cases: 3, due_date: "1/6/2027", status: "Open", notes: "[[PACK:seed4]] Tier 3 hold", source: "SPS" },
      { partner: "Georgia Wholesale", po: "P00634", flavor: "Ranch", bags: 504, cases: 7, due_date: "01/06/2027", status: "Open", notes: "[[PACK:seed4]]", source: "SPS" },
      { partner: "McLane", po: "MD10100653-01", flavor: "Ranch", bags: 288, cases: 4, due_date: "1/6/2027", status: "Open", notes: "[[PACK:seed4]]", source: "SPS" }
    ];
  },
  demandPoStage: function () { return []; },
  shippingLog: function () { return []; },
  items: function () { return []; },
  stock: function () { return []; },
  stockBuild: function () { return {}; },
  purchaseOrders: function () { return []; },
  dtFinished: function () { return []; },
  orders: function () { return []; },
  forecast: function () { return []; },
  kvGet: function () { return null; },
  onHand: function () { return 0; },
  fulfillmentDaily: function () { return []; }
};
var tv = tvSandbox.TV_BOARD.snapshot({ DB: tvDb, MAKE_PLAN: tvSandbox.MAKE_PLAN, today: today, now: new Date("2026-12-30T18:00:00Z") });
var tvPos = (tv.retail || []).map(function (r) { return r.po; });
var lastTarget = Math.max(tvPos.indexOf("10002257202-0551"), tvPos.indexOf("10002257202-0553"));
eq(lastTarget >= 0 && tvPos[lastTarget + 1] === "4088170" && tvPos[lastTarget + 2] === "407108" && tvPos[lastTarget + 3] === "P00634", "TV board pin order " + tvPos.join(","));
eq(tvPos.indexOf("407108") >= 0, "TV board still shows Hy-Vee when notes mention Tier 3 hold");

if (failed) { console.log(failed + " retail-priority check(s) failed"); process.exit(1); }
console.log("retail-priority ok");
