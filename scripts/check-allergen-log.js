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
  eq(html.indexOf('src="allergen-log.js?b=3"') > html.indexOf("waste-wip.js") && html.indexOf('src="allergen-log.js?b=3"') < html.indexOf("dept-homes.js"), "index.html loads allergen-log.js before dept-homes.js");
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

  /* ---- tabs: complaints, allergen questions, other feedback (v340) ---- */
  eq(api.CATEGORIES.join(",") === "complaint,allergen_question,other_feedback", "three tabs");
  var cmp = { category: "complaint", received_on: "2026-12-08", question: "Found a piece of plastic in the bag", product: "Dill Pickle 4 oz", lot_code: " L2611A ", best_by: "2027-06-01", purchase_location: "Smith's, Murray UT", incident_date: "2026-12-06", status: "open" };
  eq(api.buildRow(cmp, "ken").msg === "needCat", "complaint needs a category");
  cmp.complaint_category = "foreign_material";
  var bc = api.buildRow(cmp, "ken");
  eq(bc.ok && bc.row.category === "complaint" && bc.row.lot_code === "L2611A" && bc.row.best_by === "2027-06-01" && bc.row.incident_date === "2026-12-06" && bc.row.purchase_location.indexOf("Murray") > 0, "complaint fields saved");
  eq(bc.row.closed_on === null, "open complaint has no closed date");
  var closedC = api.buildRow(Object.assign({}, cmp, { status: "closed", corrective_action: "Checked metal detector logs", solution: "Refund sent" }), "ken");
  eq(closedC.ok && /^\d{4}-\d{2}-\d{2}$/.test(closedC.row.closed_on) && closedC.row.corrective_action.indexOf("metal") > 0, "closing fills the closed date");
  eq(api.buildRow(Object.assign({}, cmp, { status: "closed", closed_on: "2026-12-09" }), "ken").row.closed_on === "2026-12-09", "typed closed date kept");
  eq(api.buildRow(Object.assign({}, cmp, { status: "in_progress", closed_on: "2026-12-09" }), "ken").row.closed_on === null, "reopening clears the closed date");
  eq(api.buildRow(Object.assign({}, cmp, { best_by: "06/01/2027" }), "ken").msg === "badDate", "bad date rejected");
  var q2 = api.buildRow({ category: "allergen_question", received_on: "2026-12-07", question: "Peanut free?", complaint_category: "illness" }, "ken");
  eq(q2.ok && q2.row.category === "allergen_question" && q2.row.complaint_category === null, "question drops a complaint category");
  eq(api.buildRow({ received_on: "2026-12-07", question: "x" }, "a").row.category === "allergen_question", "no tab = allergen questions");
  eq(api.buildRow({ category: "other_feedback", received_on: "2026-12-07", question: "Where can I buy Dill?" }, "a").row.category === "other_feedback", "other feedback");
  /* before the migration: only allergen questions save, original columns only */
  eq(api.buildRow(cmp, "ken", { schema: false }).msg === "needDb", "complaint waits for the database update");
  var legacy = api.buildRow({ received_on: "2026-12-07", question: "x", category: "allergen_question" }, "a", { schema: false });
  eq(legacy.ok && !("category" in legacy.row) && !("closed_on" in legacy.row) && !("lot_code" in legacy.row), "legacy save sends only the original columns");
  var mixed = [
    { id: "1", status: "open" },
    { id: "2", status: "closed", category: "allergen_question" },
    { id: "3", status: "open", category: "complaint", complaint_category: "packaging", lot_code: "L77" },
    { id: "4", status: "closed", category: "complaint", complaint_category: "quality" },
    { id: "5", status: "answered", category: "other_feedback" }
  ];
  eq(api.rowCat(mixed[0]) === "allergen_question", "row with no tab shows under allergen questions");
  eq(api.filterRows(mixed, { category: "complaint" }).length === 2 && api.filterRows(mixed, { category: "allergen_question" }).length === 2, "tab filter");
  eq(api.filterRows(mixed, { category: "complaint", status: "__open" }).length === 1, "not closed filter");
  eq(api.filterRows(mixed, { category: "complaint", ccat: "packaging" })[0].id === "3" && api.filterRows(mixed, { q: "l77" })[0].id === "3", "complaint category filter and lot search");
  var tc = api.tabCounts(mixed);
  eq(tc.complaint.total === 2 && tc.complaint.notClosed === 1 && tc.allergen_question.notClosed === 1 && tc.other_feedback.notClosed === 1, "tab counts");
  var ccsv = api.toCsv([bc.row], "complaint");
  eq(ccsv.indexOf("Lot code") > 0 && ccsv.indexOf("Corrective action") > 0 && ccsv.indexOf("L2611A") > 0, "complaint csv");
  var cf = api.FORM.complaint.map(function (x) { return x[0]; }).join(",");
  ["product", "lot_code", "best_by", "purchase_location", "incident_date", "complaint_category", "investigation", "root_cause", "corrective_action", "solution", "closed_on", "status"].forEach(function (k) { eq(cf.indexOf(k) >= 0, "complaint form has " + k); });
  eq(api.FORM.allergen_question.map(function (x) { return x[0]; }).indexOf("allergen") >= 0, "allergen form has allergen");
  ["complaint", "allergen_question", "other_feedback"].forEach(function (k) { eq(api.FORM[k][0][0] === "category", k + " form can move an entry to another tab"); });
  eq(dh.indexOf('allergenlog: NL("Complaints and feedback"') > 0, "Quality sub is named Complaints and feedback");
  var fm = read("supabase/migrations/20261208150000_feedback_tabs.sql");
  var fu = read("supabase/migrations/20261208150000_feedback_tabs_undo.sql");
  ["category", "lot_code", "best_by", "purchase_location", "incident_date", "complaint_category", "investigation", "root_cause", "corrective_action", "closed_on"].forEach(function (col) {
    eq(new RegExp("add column if not exists " + col + "\\b").test(fm), "feedback migration adds " + col);
    eq(new RegExp("drop column if exists " + col + "\\b").test(fu), "undo drops " + col);
  });
  eq(/category in \('complaint', 'allergen_question', 'other_feedback'\)/.test(fm) && /set category = 'allergen_question'/.test(fm), "migration checks tabs and backfills allergen questions");
  eq(fm.indexOf("delete from") < 0 && fm.indexOf("drop table") < 0, "migration deletes nothing");
  eq((fm + fu).indexOf("\u2014") < 0 && (fm + fu).indexOf("\u2013") < 0, "no dashes in migration");

  /* ---- v341: history, sticky save bar, no lost typing, status and date closed in step ---- */
  var hl = api.histLines([
    { changed_at: "2026-12-08T15:18:16Z", action: "insert", operator: "ken", old_row: null, new_row: { status: "open" }, changed_columns: ["status", "id"] },
    { changed_at: "2026-12-08T15:18:20Z", action: "update", operator: "ken", old_row: { status: "open", closed_on: null, updated_at: "a" }, new_row: { status: "closed", closed_on: "2026-12-08", updated_at: "b" }, changed_columns: ["closed_on", "status", "updated_at"] },
    { changed_at: "2026-12-08T15:18:21Z", action: "update", operator: "ken", old_row: { updated_at: "b" }, new_row: { updated_at: "c" }, changed_columns: ["updated_at"] }
  ]);
  eq(hl.length === 2 && hl[0].action === "update" && hl[1].action === "insert", "history newest first, timestamp-only saves hidden");
  eq(hl[0].changes.length === 2 && hl[0].changes[0].k === "closed_on" && hl[0].changes[0].from === null && hl[0].changes[0].to === "12/08/2026", "history keeps the old and new value");
  eq(js.indexOf('from("audit_log")') > 0 && js.indexOf('"id=" + id') > 0, "drawer reads public.audit_log for the row");
  eq(js.indexOf(".al-foot{position:sticky;bottom:0") > 0 && js.indexOf('<div class="al-foot">') > 0, "Save and Cancel stay on screen");
  eq(js.indexOf("function okToClose()") > 0 && (js.match(/okToClose\(\)/g) || []).length >= 3, "closing asks before throwing away typing");
  eq(js.indexOf('t.id === "al-f-status"') > 0 && js.indexOf('t.id === "al-f-closed_on"') > 0, "status and date closed stay in step");
  eq(js.indexOf("function focusField(") > 0, "a blocked save jumps to the missing field");

  if (fail.length) {
    console.error(fail.join("\n"));
    process.exit(1);
  }
  console.log("allergen-log ok");
}
