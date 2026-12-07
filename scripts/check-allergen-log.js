#!/usr/bin/env node
/* Allergen log (allergen-log.js). No network. No live rows.
   Covers: row building and validation, add and edit save path against a mock
   Supabase client, status filter and sort, CSV, wiring into the Quality tab,
   the migration, and the backfill. */
"use strict";

var fs = require("fs");
var path = require("path");
var api = require("../allergen-log.js");

var root = path.resolve(__dirname, "..");
var fail = [];
function eq(cond, msg) { if (!cond) fail.push(msg); }
function read(rel) { return fs.readFileSync(path.join(root, rel), "utf8"); }

/* ---- validation ---- */
var good = { received_on: "2026-12-07", question: " Is Everything Bagel the only sesame flavor? ", status: "in_progress", entry_type: "customer", ticket_no: " 307501342 ", handled_by: "Ken Tschanz", solution: "" };
var built = api.buildRow(good, "troy.dircks@smackinsnacks.com");
eq(built.ok === true, "good row builds");
eq(built.row.question === "Is Everything Bagel the only sesame flavor?", "question trimmed");
eq(built.row.ticket_no === "307501342" && built.row.solution === null && built.row.channel === null, "blank fields become null");
eq(built.row.status === "in_progress" && built.row.updated_by === "troy.dircks@smackinsnacks.com", "status and updated_by");
eq(api.buildRow({ received_on: "", question: "x" }, "a").msg === "needDate", "date required");
eq(api.buildRow({ received_on: "12/07/2026", question: "x" }, "a").msg === "needDate", "date must be ISO");
eq(api.buildRow({ received_on: "2026-12-07", question: "   " }, "a").msg === "needQuestion", "question required");
eq(api.buildRow({ received_on: "2026-12-07", question: "x", status: "bogus", entry_type: "bogus" }, "a").row.status === "open", "bad status falls back to open");
eq(api.buildRow({ received_on: "2026-12-07", question: "x", status: "bogus", entry_type: "bogus" }, "a").row.entry_type === "customer", "bad type falls back to customer");

/* ---- mock Supabase client: add, edit, read back ---- */
function mockClient() {
  var store = [];
  var seq = 0;
  function builder(op, payload) {
    var filter = null;
    var b = {
      eq: function (col, val) { filter = { col: col, val: val }; return b; },
      select: function () { return b; },
      then: function (ok, bad) {
        var out;
        if (op === "insert") {
          var rec = Object.assign({ id: "id-" + (++seq), created_at: "t", status: "open" }, payload);
          store.push(rec);
          out = { data: [rec], error: null };
        } else if (op === "update") {
          var hit = store.filter(function (r) { return r[filter.col] === filter.val; });
          hit.forEach(function (r) { Object.assign(r, payload); });
          out = { data: hit.slice(), error: null };
        } else out = { data: store.slice(), error: null };
        return Promise.resolve(out).then(ok, bad);
      }
    };
    return b;
  }
  return {
    store: store,
    from: function (t) {
      if (t !== "allergen_log") throw new Error("wrong table " + t);
      return { insert: function (p) { return builder("insert", p); }, update: function (p) { return builder("update", p); }, select: function () { return builder("select"); } };
    }
  };
}

var mc = mockClient();
api.saveRow(null, good, "troy", mc).then(function (res) {
  eq(res.ok && res.row.id === "id-1", "insert returns the saved row");
  eq(mc.store.length === 1 && mc.store[0].created_by === "troy" && mc.store[0].question.indexOf("Everything Bagel") > 0, "insert persisted with created_by");
  var edit = Object.assign({}, good, { status: "answered", solution: "Everything Bagel (L67) is the sesame flavor. Monica confirmed the labels." });
  return api.saveRow("id-1", edit, "monica", mc);
}).then(function (res) {
  eq(res.ok && res.row.status === "answered", "update returns the saved row");
  eq(mc.store.length === 1, "edit does not add a second row");
  eq(mc.store[0].status === "answered" && mc.store[0].solution.indexOf("L67") > 0 && mc.store[0].updated_by === "monica", "edit persisted");
  eq(mc.store[0].created_by === "troy", "edit keeps created_by");
  return api.saveRow("missing-id", good, "x", mc);
}).then(function (res) {
  eq(res.ok === false, "update of a missing row reports failure, not success");
  return api.saveRow(null, { received_on: "", question: "x" }, "x", mc);
}).then(function (res) {
  eq(res.ok === false && res.msg === "needDate" && mc.store.length === 1, "invalid save writes nothing");
  var err = { from: function () { return { insert: function () { return { select: function () { return Promise.resolve({ data: null, error: { message: "permission denied" } }); } }; } }; } };
  return api.saveRow(null, good, "x", err);
}).then(function (res) {
  eq(res.ok === false && /permission denied/.test(res.msg), "DB error is surfaced");
  finish();
}).catch(function (e) { fail.push("save path threw " + (e && e.stack || e)); finish(); });

function finish() {
  /* ---- filter and sort ---- */
  var list = [
    { id: "a", received_on: "2026-11-02", status: "closed", product: "Birthday Cake", allergen: "Milk", question: "q1", ticket_no: "" },
    { id: "b", received_on: "2026-12-07", status: "in_progress", product: "24 Day Advent Calendar", allergen: "Sesame", question: "q2", ticket_no: "307501342" },
    { id: "c", received_on: "2026-12-03", status: "open", product: "Cinnamon Churro", allergen: "Unknown", question: "q3", ticket_no: "307220162" },
    { id: "d", received_on: "2026-11-23", status: "answered", entry_type: "customer", product: "Cashews", allergen: "Gluten", question: "gluten?", ticket_no: "304766796", entry_type: "customer" }
  ];
  eq(api.sortRows(list, "status").map(function (r) { return r.id; }).join("") === "cbda", "sort by status: open, in progress, answered, closed");
  eq(api.sortRows(list, "date").map(function (r) { return r.id; }).join("") === "bcda", "sort by date newest first");
  eq(api.sortRows(list, "dateOld").map(function (r) { return r.id; }).join("") === "adcb", "sort by date oldest first");
  eq(api.sortRows(list, "product")[0].id === "b", "sort by product");
  eq(api.filterRows(list, { status: "open" }).length === 1, "filter by status");
  eq(api.filterRows(list, { openOnly: true }).length === 3, "filter not closed");
  eq(api.filterRows(list, { q: "sesame" }).length === 1 && api.filterRows(list, { q: "304766796" })[0].id === "d", "search by allergen and ticket");
  var c = api.counts(list);
  eq(c.total === 4 && c.open === 1 && c.in_progress === 1 && c.answered === 1 && c.closed === 1, "counts");

  /* ---- csv ---- */
  var csv = api.toCsv([{ received_on: "2026-12-07", question: 'He said "no", then\nleft', ticket_no: "1" }]);
  eq(csv.split("\n")[0].indexOf("Date received") === 0 && csv.indexOf('"He said ""no"", then\nleft"') > 0, "csv quoting");

  /* ---- wiring ---- */
  var js = read("allergen-log.js");
  var dh = read("dept-homes.js");
  var html = read("index.html");
  var sw = read("service-worker.js");
  eq(html.indexOf('src="allergen-log.js?b=1"') > html.indexOf("waste-wip.js") && html.indexOf('src="allergen-log.js?b=1"') < html.indexOf("dept-homes.js"), "index.html loads allergen-log.js before dept-homes.js");
  eq(sw.indexOf('"./allergen-log.js"') > 0, "service worker caches allergen-log.js");
  eq(dh.indexOf("TOOLS.allergenlog") > 0, "tool defined");
  eq(dh.indexOf('"daily: qacheck sqftasks allergenlog |') > 0, "Quality tab lists the allergen log in daily");
  eq(dh.split('"allergenlog"').length >= 3, "Quality subs include allergenlog");
  eq(dh.indexOf('fn === "allergenlog" && window.ALLERGENLOG') > 0 && dh.indexOf('wrapFn(window.ALLERGENLOG, "open"') > 0, "tool opens the module and has a Back trail");
  eq(js.indexOf("SMK_BUSY") > 0 && js.indexOf("SMK_VIEW_LOCKS") > 0, "edit form is protected from background renders");
  eq(js.indexOf("\u2014") < 0 && js.indexOf("\u2013") < 0, "no dashes in module copy");

  /* ---- migration and backfill ---- */
  var mig = read("supabase/migrations/20261207120000_allergen_log.sql");
  var back = read("supabase/migrations/20261207120100_allergen_log_backfill.sql");
  eq(/create table if not exists public\.allergen_log/.test(mig) && /enable row level security/.test(mig) && /create policy allergen_log_all/.test(mig), "migration creates table with open RLS");
  ["received_on", "escalated_on", "entry_type", "channel", "ticket_no", "customer", "product", "allergen", "question", "handled_by", "status", "solution", "source_ref", "notes"].forEach(function (col) {
    eq(new RegExp("\\b" + col + "\\b").test(mig), "migration has column " + col);
  });
  eq(/status in \('open', 'in_progress', 'answered', 'closed'\)/.test(mig), "status values");
  eq((back.match(/\(date '2026-/g) || []).length === 6, "backfill has 6 entries");
  ["307501342", "307220162", "304327974", "304766796"].forEach(function (t) { eq(back.indexOf(t) > 0, "backfill has ticket " + t); });
  eq(back.indexOf("Birthday Cake has only Milk allergen") > 0, "backfill has the Birthday Cake correction");
  eq(back.indexOf("\u2014") < 0 && back.indexOf("\u2013") < 0, "no dashes in backfill");

  if (fail.length) {
    console.error(fail.join("\n"));
    process.exit(1);
  }
  console.log("allergen-log ok");
}
