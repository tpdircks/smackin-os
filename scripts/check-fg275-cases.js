#!/usr/bin/env node
/* Finished boxed 2.75 oz cases and 2.75 oz film.
   Display only. No network. No stock writes. */
"use strict";

var fs = require("fs");
var path = require("path");
var vm = require("vm");

var root = path.resolve(__dirname, "..");
var fail = [];
function eq(cond, msg) { if (!cond) fail.push(msg); }
function read(rel) { return fs.readFileSync(path.join(root, rel), "utf8"); }

var api = require("../fg275-cases.js");
var vis = require("../inventory-visual.js");

function pallets(sku, n, cases, units) {
  var rows = [];
  for (var i = 0; i < n; i++) {
    rows.push({ id: sku + "-" + i, sku: sku, status: "ready_to_ship", cases: cases, units: units });
  }
  return rows;
}
var rows = pallets("DT275-BBQ", 50, 200, 160000)
  .concat(pallets("DT275-GARLIC", 50, 200, 160000))
  .concat(pallets("DT275-CINNAMON", 4, 200, 12800))
  .concat([{ sku: "DT275-BBQ", status: "shipped", cases: 200, units: 3200 }]);
var summary = api.summarize(rows);
function flavor(sku) {
  return summary.flavors.filter(function (f) { return f.sku === sku; })[0];
}
eq(flavor("DT275-BBQ").pallets === 50 && flavor("DT275-BBQ").cases === 10000, "bbq pallets and cases");
eq(flavor("DT275-GARLIC").name === "Garlic Parm" && flavor("DT275-GARLIC").pallets === 50 && flavor("DT275-GARLIC").cases === 10000, "garlic parm");
eq(flavor("DT275-CINNAMON").pallets === 4 && flavor("DT275-CINNAMON").cases === 800, "cinnamon");
eq(flavor("DT275-LEMONPEPPER").pallets === 0 && flavor("DT275-LEMONPEPPER").cases === 0, "lemon pepper is zero when no ready rows");
eq(summary.pallets === 104 && summary.cases === 20800 && summary.casesKnown, "total 104 pallets and 20800 cases");
eq(api.summarize([{ sku: "DT275-BBQ", status: "shipped", cases: 500, units: 8000 }]).pallets === 0, "shipped rows stay out");

var unknown = api.summarize([{ sku: "DT275-BBQ", status: "ready_to_ship", cases: null, units: 160000 }]);
eq(unknown.flavors[0].pallets === 1 && unknown.flavors[0].casesKnown === false, "blank cases stay unknown");

var html = api.blockHtml(summary, "stock") + api.blockHtml(summary, "floor") + api.blockHtml(unknown, "stock");
eq(html.indexOf("Finished boxed 2.75 oz cases (ready to ship)") >= 0, "stock build label");
eq(html.indexOf("Not included in the stock build goal or the on-hand total.") >= 0, "separate from the goal");
eq(html.indexOf("Not included in the bag on-hand totals.") >= 0, "separate from bag on-hand");
eq(html.indexOf("20,800") >= 0 && html.indexOf("10,000") >= 0 && html.indexOf(">104<") >= 0, "pallets and cases are shown");
eq(html.indexOf("160000") < 0 && html.indexOf("160,000") < 0 && html.indexOf("12800") < 0 && html.indexOf("12,800") < 0, "unit figures stay off these surfaces");
eq(html.indexOf("unknown") >= 0, "unknown cases are not shown as zero");
eq(api.blockHtml({ phase: "local" }, "stock").indexOf("cloud only") >= 0, "local mode does not invent a count");
eq(api.blockHtml({ phase: "local" }, "stock").indexOf(">0<") < 0, "local mode has no zero count");

var report = { date: "2026-12-02", rows: [{ cat: "Target", name: "OG Original", goal: 160, on: 10, tb: 150, pct: 6 }], g: 160, o: 10, tb: 150, pct: 6 };
var aoa = api.xlsxAoa(report, summary);
var totals = aoa.filter(function (r) { return r[0] === "TOTAL"; });
eq(totals.length === 2, "goal total and case total are separate rows");
eq(totals[0][2] === 160 && totals[0][3] === 10 && totals[0][4] === 150, "goal total is unchanged");
eq(totals[1][1] === 104 && totals[1][2] === 20800, "case total is not added to the goal");
eq(report.g === 160 && report.o === 10 && report.tb === 150, "report object is not mutated");
var flat = JSON.stringify(aoa) + api.pdfLines(summary).join("\n");
eq(flat.indexOf("160000") < 0 && flat.indexOf("160,000") < 0 && flat.indexOf("12800") < 0 && flat.indexOf("12,800") < 0, "excel and pdf omit unit figures");
eq(flat.indexOf("20800") >= 0 || flat.indexOf("20,800") >= 0, "excel or pdf shows the case total");

var film = { id: "TMP-F275-BBQ", code: "TMP-F275-BBQ", name: "Film 2.75oz - BBQ", flavor: "BBQ", category: "film275", unit: "ea" };
var film4 = { id: "FILM4-S03", code: "F4-S03", name: "Film 4oz - Backyard BBQ", flavor: "Backyard BBQ", category: "film4", unit: "ea" };
eq(vis._floor.sectionOf(film) === "film", "2.75 oz film is in the film group");
eq(vis._floor.sectionOf(film4) === "film" && vis._floor.sectionOf({ category: "film15" }) === "film", "4 oz and 1.5 oz film stay in film");
eq(vis._floor.sectionOf({ id: "DT275-BBQ", category: "dollartree275", flavor: "BBQ" }) === "other", "case sku category is not a bag card");
eq(vis._floor.sectionOf({ id: "TMP-B275-BBQ", category: "bag275", flavor: "BBQ" }) === "other", "2.75 oz bags stay off the finished bag cards");
var model = vis._floor.assemble([film, film4], function (it) {
  return { it: it, total: it.category === "film275" ? 83980 : 10, held: 0, avail: 1, stat: "ok", locs: [] };
});
var filmGroup = model.filter(function (g) { return g.g.k === "film"; })[0];
eq(!!filmGroup && filmGroup.cards.length === 1 && filmGroup.cards[0].rows.length === 2, "2.75 oz film shares the flavor card with 4 oz film");

var src = read("fg275-cases.js");
eq(!/\.(insert|update|upsert|delete|rpc)\s*\(/.test(src), "module does not write");
eq(src.indexOf("adjustTotal") < 0 && src.indexOf("setStockBuild") < 0 && src.indexOf('from("stock")') < 0, "no stock writes");
eq(src.indexOf("dollar_tree_finished_goods") >= 0 && src.indexOf('.select("id,sku,cases,status")') >= 0, "reads ready-to-ship pallet rows");
eq(src.indexOf("units") < 0, "does not select or show units");
eq(src.indexOf('DB.mode === "cloud"') >= 0, "cloud gate");
eq(src.indexOf("SB_ITEMS") < 0, "does not add stock build items");
eq(src.indexOf("\u2014") < 0 && src.indexOf("\u2013") < 0, "no em dash");
eq(read("make-plan.js").indexOf("function dollarTree") >= 0, "make plan netting stays");

var homes = read("dept-homes.js");
eq(homes.indexOf('dtfg: NL("2.75 oz Finished Cases"') >= 0, "nav label");
eq(homes.indexOf('title: { en: "2.75 oz Finished Cases"') >= 0, "screen title");
eq(homes.indexOf('stock: dash dtfg finbags') >= 0, "cases tab sits in the stock group");
eq(homes.indexOf('inv.fold = ["dtfg"') < 0, "cases tab is not in the old More list");
var docStub = { body: null, getElementById: function () { return null; }, addEventListener: function () {}, documentElement: {} };
var sandbox = { window: {}, document: docStub, setTimeout: setTimeout, console: console, location: { search: "" } };
vm.runInNewContext(homes, sandbox);
var inv = sandbox.window.DEPT.layout().depts.filter(function (d) { return d.id === "inv"; })[0];
eq(inv.subs.indexOf("dtfg") >= 0 && (inv.fold || []).indexOf("dtfg") < 0, "inventory nav shows the cases tab without More");
eq(inv.short.dtfg.en === "2.75 oz Finished Cases", "short label");
var stock = (inv.groups || []).filter(function (g) { return g.key === "stock"; })[0];
eq(stock && stock.ids.indexOf("dtfg") === 1, "cases tab is next to On hand");

var html = read("index.html");
var sw = read("service-worker.js");
eq(html.indexOf('src="fg275-cases.js?b=1"') > html.indexOf('src="inventory-visual.js?b=6"'), "script tag after the floor view");
eq(sw.indexOf('"./fg275-cases.js"') >= 0 && sw.indexOf('const CACHE = "smackin-inv-v346"') >= 0, "service worker caches the module");
eq(read("build-id.txt").trim() === "smackin-inv-v346", "build id");
eq(read("inventory-visual.js").indexOf('cats: ["film4", "film15", "film275"]') >= 0, "film group lists 2.75 oz film");

if (fail.length) {
  fail.forEach(function (msg) { console.error("FAIL", msg); });
  process.exit(1);
}
console.log("2.75 oz cases and film ok");
