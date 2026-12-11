#!/usr/bin/env node
/* Metal detector counter continuity. Fixture is shaped like production_days.
   Finds exactly the four known gaps. Does not write a counter. */
"use strict";

var fs = require("fs");
var path = require("path");
var vm = require("vm");
var assert = require("assert/strict");

var src = fs.readFileSync(path.join(__dirname, "..", "data-health.js"), "utf8");
var c = {
  document: {
    readyState: "loading",
    addEventListener: function () {},
    createElement: function () { return { id: "", style: {} }; },
    getElementById: function () { return null; }
  },
  MutationObserver: function () { return { observe: function () {} }; }
};
c.window = c;
c.SMACKIN_CONFIG = {};
c.supabase = {};
vm.createContext(c);
vm.runInContext(src, c);
var api = c.DATAHEALTH && c.DATAHEALTH.forTest;
assert.ok(api && api.counterGaps && api.counterFormWarning && api.counterGapHtml, "counter helpers are testable");

var n = 0;
function eq(actual, expected, msg) {
  assert.equal(actual, expected, msg);
  n++;
}
function ok(cond, msg) {
  assert.ok(cond, msg);
  n++;
}

// Live-shaped retail rows. The four gaps are the real metal-detector breaks:
// 8/17 +90, 9/29 -468, 10/6 +10, 11/30 -300.
var rows = [
  { prod_date: "2026-08-14", channel: "retail", counter_start: 550000, counter_end: 551905 },
  { prod_date: "2026-08-15", channel: "retail", counter_start: null, counter_end: null },
  { prod_date: "2026-08-16", channel: "ecom", counter_start: 1, counter_end: 9 },
  { prod_date: "2026-08-17", channel: "retail", counter_start: 551995, counter_end: 554414 },
  { prod_date: "2026-08-18", channel: "retail", counter_start: 554414, counter_end: 555000 },
  { prod_date: "2026-09-28", channel: "retail", counter_start: 555000, counter_end: 593173 },
  { prod_date: "2026-09-29", channel: "retail", counter_start: 592705, counter_end: 593173 },
  { prod_date: "2026-09-30", channel: "retail", counter_start: 593173, counter_end: 594000 },
  { prod_date: "2026-10-05", channel: "retail", counter_start: 594000, counter_end: 599877 },
  { prod_date: "2026-10-06", channel: "retail", counter_start: 599887, counter_end: 601783 },
  { prod_date: "2026-10-07", channel: "retail", counter_start: 601783, counter_end: 602000 },
  { prod_date: "2026-11-25", channel: "retail", counter_start: 602000, counter_end: 623645 },
  { prod_date: "2026-11-30", channel: "retail", counter_start: 623345, counter_end: 623832 },
  { prod_date: "2026-12-01", channel: "retail", counter_start: 623832, counter_end: 624000 },
  { prod_date: "2026-12-01", channel: "retail", counter_start: 1, counter_end: 2 }
];

var gaps = api.counterGaps(rows);
eq(gaps.length, 4, "exactly four counter gaps");
eq(gaps.map(function (g) { return api.slashDate(g.date) + " " + api.signedDelta(g.delta); }).join(", "), "8/17 +90, 9/29 -468, 10/6 +10, 11/30 -300", "known gap days and differences");
eq(gaps[0].prevDate, "2026-08-14", "8/17 compares to the previous production day, not the blank day");
eq(gaps[0].prevEnd, 551905, "8/17 previous end");
eq(gaps[0].start, 551995, "8/17 start is left as entered");
eq(gaps[1].start, 592705, "9/29 start stays even when it equals that day's end");
eq(gaps[1].delta, -468, "9/29 difference");
eq(gaps[2].delta, 10, "10/6 difference");
eq(gaps[3].prevDate, "2026-11-25", "11/30 skips the calendar gap and uses the previous production day");
eq(gaps[3].delta, -300, "11/30 difference");
ok(!gaps.some(function (g) { return g.date === "2026-08-18" || g.date === "2026-12-01"; }), "continuous days and a duplicate row are not gaps");

var html = api.counterGapHtml(gaps);
ok(html.indexOf("8/17 (+90)") >= 0 && html.indexOf("9/29 (-468)") >= 0 && html.indexOf("10/6 (+10)") >= 0 && html.indexOf("11/30 (-300)") >= 0, "data check lists the four days");
ok(html.indexOf("Nothing was changed") >= 0, "data check does not edit counters");
eq(api.counterGapHtml([]).indexOf("ex ok") >= 0, true, "a continuous chain is ok");

var warn = api.counterFormWarning(rows, "2026-08-17", "551995");
ok(warn.indexOf("8/14") >= 0 && warn.indexOf("+90") >= 0 && warn.indexOf("not changed") >= 0, "entry form warns when the entered start does not match");
eq(api.counterFormWarning(rows, "2026-08-17", "551905"), "", "a start that matches the previous end is quiet");
eq(api.counterFormWarning(rows, "2026-08-18", 554414), "", "a continuous saved day is quiet");
eq(api.counterFormWarning(rows, "2026-11-30", 623345).indexOf("-300") >= 0, true, "11/30 form warning names the difference");
eq(api.counterFormWarning(rows, "2026-12-02", ""), "", "a blank start is not a warning");
var typed = api.counterFormWarning(rows, "2026-12-02", 624050);
ok(typed.indexOf("+50") >= 0 && typed.indexOf("12/1") >= 0, "a newly typed start is compared before it is saved");

ok(src.indexOf('from("production_days")') >= 0, "data check reads production days");
ok(src.indexOf("input.value =") < 0 && src.indexOf(".update(") < 0, "the counter warning does not write");
ok(src.indexOf('input[onchange*="counter_start"]') >= 0, "the warning hangs on the Daily Production start field");

console.log("counter-gap ok (" + n + ")");
