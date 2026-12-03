#!/usr/bin/env node
/* Individuals (I-MR) math, retail-case exclusion, and optional crew/hours.
   No network. */
"use strict";

var fs = require("fs");
var path = require("path");
var assert = require("assert");

var root = path.resolve(__dirname, "..");
function read(rel) { return fs.readFileSync(path.join(root, rel), "utf8"); }

var IMR = require(path.join(root, "imr.js"));
var dm = require(path.join(root, "daily-metrics.js"));

assert.strictEqual(IMR.START, "2026-07-20");

var limits = IMR.individuals([
  { date: "2026-07-20", value: 10 },
  { date: "2026-07-21", value: 12 },
  { date: "2026-07-22", value: 11 },
  { date: "2026-07-23", value: 13 },
  { date: "2026-07-24", value: 10 }
]);
assert.strictEqual(limits.n, 5);
assert.strictEqual(limits.center, 11.2);
assert.deepStrictEqual(limits.points.map(function (p) { return p.mr; }), [null, 2, 1, 2, 3]);
assert.strictEqual(limits.mrBar, 2);
var span = 2.66 * 2;
assert.strictEqual(limits.ucl, 11.2 + span);
assert.strictEqual(limits.lcl, 11.2 - span);
assert.strictEqual(limits.upper2, 11.2 + (2 / 3) * span);
assert.strictEqual(limits.lower2, 11.2 - (2 / 3) * span);
assert.deepStrictEqual(limits.signals, []);

var gap = IMR.individuals([
  { date: "2026-07-20", value: 10 },
  { date: "2026-07-22", value: 14 }
]);
assert.strictEqual(gap.n, 2);
assert.strictEqual(gap.points[1].mr, 4);
assert.strictEqual(gap.mrBar, 4, "a missing day is not a plotted point");

var flat = IMR.individuals([
  { date: "2026-07-20", value: 5 },
  { date: "2026-07-21", value: 5 },
  { date: "2026-07-22", value: 5 },
  { date: "2026-07-23", value: 5 }
]);
assert.strictEqual(flat.center, 5);
assert.strictEqual(flat.mrBar, 0);
assert.strictEqual(flat.ucl, 5);
assert.strictEqual(flat.lcl, 5);
assert.deepStrictEqual(flat.signals, [], "a point on the limit is not beyond it, and a point on the center is not a run");

var upper = IMR.individuals([
  { date: "2026-07-20", value: 10 },
  { date: "2026-07-21", value: 10 },
  { date: "2026-07-22", value: 10 },
  { date: "2026-07-23", value: 10 },
  { date: "2026-07-24", value: 20 },
  { date: "2026-07-25", value: 20 }
]);
assert.strictEqual(upper.center, 80 / 6);
assert.strictEqual(upper.mrBar, 2);
assert.strictEqual(upper.ucl, 80 / 6 + 2.66 * 2);
assert.strictEqual(upper.upper2, 80 / 6 + (2 / 3) * 2.66 * 2);
assert.deepStrictEqual(upper.signals.map(function (s) { return s.date + " " + s.type; }), [
  "2026-07-24 above-limit",
  "2026-07-25 above-limit",
  "2026-07-25 two-of-three-above"
]);

var lower = IMR.individuals([
  { date: "2026-07-20", value: 10 },
  { date: "2026-07-21", value: 10 },
  { date: "2026-07-22", value: 10 },
  { date: "2026-07-23", value: 10 },
  { date: "2026-07-24", value: 0 },
  { date: "2026-07-25", value: 0 }
]);
assert.deepStrictEqual(lower.signals.map(function (s) { return s.date + " " + s.type; }), [
  "2026-07-24 below-limit",
  "2026-07-25 below-limit",
  "2026-07-25 two-of-three-below"
]);

var runVals = [10, 12, 9, 11, 10, 12, 9, 11, 13, 13, 13, 13, 13, 13, 13, 13];
var runPts = runVals.map(function (v, i) {
  var day = i + 1;
  return { date: "2026-07-" + (day < 10 ? "0" : "") + day, value: v };
});
var run = IMR.individuals(runPts);
assert.strictEqual(run.n, 16);
assert.strictEqual(run.center, 11.75);
assert.ok(run.points.every(function (p) { return p.value < run.ucl && p.value > run.lcl; }), "the run stays inside the limits");
assert.deepStrictEqual(run.signals.map(function (s) { return s.date + " " + s.type; }), ["2026-07-16 run-above"]);
assert.strictEqual(IMR.signalLines(run)[0], "Jul 9 through Jul 16 · Ask what changed · 8 in a row above the center");

var longer = runPts.concat([{ date: "2026-07-17", value: 13 }]);
var run2 = IMR.individuals(longer);
assert.deepStrictEqual(run2.signals.map(function (s) { return s.date + " " + s.type; }), [
  "2026-07-16 run-above",
  "2026-07-17 run-above"
]);
var longLine = IMR.signalLines(run2)[0];
assert.strictEqual(longLine, "Jul 9 through Jul 17 · Ask what changed · 8 in a row above the center");
assert.ok(longLine.indexOf("Jul 16 through") < 0, "a run longer than 8 is named from the start of the streak, not from the 8th point");
var ringRows = longer.map(function (p, i) {
  var day = 20 + i;
  var month = day > 31 ? "08" : "07";
  var dom = day > 31 ? day - 31 : day;
  return { fdate: "2026-" + month + "-" + (dom < 10 ? "0" : "") + dom, ecom_total: p.value };
});
var longPage = IMR.renderCharts({ ecomRows: ringRows, palletRows: [], dayRows: [], columns: true });
assert.ok(longPage.indexOf("Jul 28 through Aug 5") >= 0, "the shifted streak still names its first plotted day");
assert.strictEqual((longPage.match(/stroke="#e07a1f"/g) || []).length, 9, "every plotted day of the streak gets the ask ring");

var ecom = IMR.ecomLabelsByDay([
  { fdate: "2026-07-19", ecom_total: 500 },
  { fdate: "2026-07-20", ecom_total: 0 },
  { fdate: "2026-07-21", ecom_total: null },
  { fdate: "2026-07-22", ecom_total: "12" },
  { fdate: "2026-07-23", ecom_total: 5 },
  { fdate: "2026-07-23", ecom_total: 7 }
]);
assert.deepStrictEqual(ecom, [
  { date: "2026-07-20", value: 0 },
  { date: "2026-07-22", value: 12 },
  { date: "2026-07-23", value: 12 }
]);

var pallets = [
  { prod_date: "2026-11-02", channel: "retail", line: "2", flavor_code: "S02", cases: 259, notes: "TARGET" },
  { prod_date: "2026-11-02", channel: "ecom", line: "9", flavor_code: "NO", cases: 9999, notes: "TARGET" },
  { prod_date: "2026-11-03", channel: "retail", line: "2", flavor_code: "WM-S04", cases: 162, notes: "KROGER" },
  { prod_date: "2026-11-03", channel: "retail", line: "2", flavor_code: "S08", cases: 422, notes: "TARGET" },
  { prod_date: "2026-11-04", channel: "Retail", line: "2", flavor_code: "S01", cases: 136, notes: "TARGET" },
  { prod_date: "2026-11-05", channel: "retail", line: "2", flavor_code: "MINI", cases: 4500, notes: "MINI BUCKETS" },
  { prod_date: "2026-11-06", channel: "retail", line: "2", flavor_code: "MINI", cases: 4050, notes: "  mini   bucket  " },
  { prod_date: "2026-11-09", channel: "retail", line: "1", flavor_code: "S04", cases: 120, notes: "MASTER" },
  { prod_date: "2026-11-09", channel: "retail", line: "1", flavor_code: "S03", cases: 30, notes: "MASTER" },
  { prod_date: "2026-11-10", channel: "", line: "1", flavor_code: "S01", cases: 10, notes: "MASTER" },
  { prod_date: "2026-07-19", channel: "retail", line: "1", flavor_code: "S01", cases: 80, notes: "MASTER" }
];
var model = dm.buildModel({ pallets: pallets }, "2026-11-10");
var byDate = {};
model.month.cells.forEach(function (c) { byDate[c.d] = c.cases; });
var series = IMR.retailCasesByDay(pallets);
var got = {};
series.forEach(function (p) { got[p.date] = p.value; });
Object.keys(byDate).forEach(function (d) {
  var cell = byDate[d];
  if (cell && cell.kind === "value") assert.strictEqual(got[d], cell.n, "retail cases " + d);
  else assert.strictEqual(got[d], undefined, "not a retail-case point " + d);
});
assert.strictEqual(got["2026-07-19"], undefined, "before the live series");
assert.strictEqual(got["2026-11-05"], undefined, "MINI BUCKETS stay out");
assert.strictEqual(got["2026-11-06"], undefined, "MINI BUCKET stays out");
assert.strictEqual(got["2026-11-10"], 10, "a blank channel counts as retail, same as Daily Metrics");
assert.strictEqual(series.reduce(function (s, p) { return s + p.value; }, 0), 259 + 584 + 136 + 150 + 10);

var notesOnly = [{ prod_date: "2026-07-20", channel: "retail", notes: "crew 8 hours 10", crew: null, hours: null }];
assert.deepStrictEqual(IMR.ratePoints([{ date: "2026-07-20", value: 100 }], notesOnly, "hour"), []);
assert.deepStrictEqual(IMR.ratePoints([{ date: "2026-07-20", value: 100 }], notesOnly, "crew"), [], "notes are not parsed into crew or hours");

var dayRows = [
  { prod_date: "2026-07-20", channel: "retail", hours: 10, crew: 4 },
  { prod_date: "2026-07-21", channel: "retail", hours: 8, crew: "" },
  { prod_date: "2026-07-22", channel: "ecom", hours: 8, crew: 4 },
  { prod_date: "2026-07-23", channel: "retail", hours: 0, crew: 3 }
];
var casePts = [
  { date: "2026-07-20", value: 100 },
  { date: "2026-07-21", value: 80 },
  { date: "2026-07-22", value: 50 },
  { date: "2026-07-23", value: 30 }
];
assert.deepStrictEqual(IMR.ratePoints(casePts, dayRows, "hour"), [
  { date: "2026-07-20", value: 10 },
  { date: "2026-07-21", value: 10 }
]);
assert.deepStrictEqual(IMR.ratePoints(casePts, dayRows, "crew"), [
  { date: "2026-07-20", value: 2.5 }
]);

var blank = IMR.shapeProdDayRow("2026-07-20", "retail", { lot: "L1", crew: "", hours: "" }, "Troy", "2026-12-03T00:00:00.000Z");
assert.strictEqual(blank.crew, null);
assert.strictEqual(blank.hours, null);
assert.strictEqual(blank.lot, "L1");
assert.notStrictEqual(blank.crew, 0);
assert.notStrictEqual(blank.hours, 0);
var untouched = IMR.shapeProdDayRow("2026-07-20", "retail", { lot: "L2" }, "Troy", "2026-12-03T00:00:00.000Z");
assert.strictEqual(Object.prototype.hasOwnProperty.call(untouched, "crew"), false);
assert.strictEqual(Object.prototype.hasOwnProperty.call(untouched, "hours"), false);
assert.strictEqual(untouched.lot, "L2");
var counted = IMR.shapeProdDayRow("2026-07-20", "retail", { counter_start: "", counter_end: "5", crew: "6", hours: "7.5" }, "Troy", "t");
assert.strictEqual(Object.prototype.hasOwnProperty.call(counted, "counter_start"), false);
assert.strictEqual(counted.counter_end, 5);
assert.strictEqual(counted.crew, 6);
assert.strictEqual(counted.hours, 7.5);

var page = IMR.renderCharts({
  ecomRows: [
    { fdate: "2026-07-20", ecom_total: 10 },
    { fdate: "2026-07-21", ecom_total: 10 },
    { fdate: "2026-07-22", ecom_total: 10 },
    { fdate: "2026-07-23", ecom_total: 10 },
    { fdate: "2026-07-24", ecom_total: 20 },
    { fdate: "2026-07-25", ecom_total: 20 }
  ],
  palletRows: [{ prod_date: "2026-07-20", channel: "retail", cases: 40, notes: "MASTER" }],
  dayRows: [],
  columns: true
});
assert.ok(page.indexOf("E-com labels per day") >= 0);
assert.ok(page.indexOf("Retail cases per day") >= 0);
assert.ok(page.indexOf("Retail cases per shift hour") >= 0);
assert.ok(page.indexOf("Retail cases per crew-hour") >= 0);
assert.ok(page.indexOf("Ask what changed") >= 0);
assert.ok(page.indexOf("beyond the upper limit") >= 0);
assert.ok(page.indexOf("2 of 3 beyond the upper 2-sigma line") >= 0);
assert.ok(page.indexOf('fill="#c62828"') >= 0);
assert.ok(page.indexOf("This chart fills in once crew and hours are logged.") >= 0);
assert.strictEqual(page.split("This chart fills in once crew and hours are logged.").length - 1, 2);
assert.ok(page.toLowerCase().indexOf("out of control") < 0);
assert.ok(page.toLowerCase().indexOf("failure") < 0);
assert.ok(page.toLowerCase().indexOf("alarm") < 0);
assert.ok(page.toLowerCase().indexOf("orders per day") < 0);
assert.ok(page.indexOf("<svg") >= 0);
assert.strictEqual(page.indexOf("\u2014"), -1);

var src = read("imr.js");
[".insert(", ".update(", ".delete(", ".upsert(", 'from("stock")', 'from("demand_lines")', 'from("orders")'].forEach(function (bit) {
  assert.strictEqual(src.indexOf(bit), -1, "read only, no " + bit);
});
assert.ok(read("daily-metrics.js").indexOf("IMR.card") >= 0, "Daily Metrics renders the charts");
assert.ok(read("db.js").indexOf("IMR.shapeProdDayRow") >= 0, "day header save uses the shared blank rule");
assert.ok(read("db.js").indexOf('["crew", "hours"]') >= 0);
assert.strictEqual(read("db.js").indexOf("crew: 0"), -1);
assert.strictEqual(read("db.js").indexOf("hours: 0"), -1);
assert.ok(read("app.js").indexOf("UI.plDay(\\'crew\\',this.value)") >= 0);
assert.ok(read("app.js").indexOf("UI.plDay(\\'hours\\',this.value)") >= 0);
var html = read("index.html");
var sw = read("service-worker.js");
assert.ok(html.indexOf("imr.js?b=1") >= 0);
assert.ok(html.indexOf("daily-metrics.js?b=4") >= 0);
assert.ok(sw.indexOf('"./imr.js"') >= 0);
assert.ok(sw.indexOf('const CACHE = "smackin-inv-v334"') >= 0);
assert.strictEqual(read("build-id.txt").trim(), "smackin-inv-v334");

console.log("ok imr");
