#!/usr/bin/env node
/* No-scan labels: grouping, filters, business days, floor update payload, stale banner.
   Mock client only. Does not open a network connection and does not write the live database. */
"use strict";

var fs = require("fs");
var path = require("path");

var root = path.resolve(__dirname, "..");
var fail = [];
function eq(cond, msg) { if (!cond) fail.push(msg); }
function read(rel) { return fs.readFileSync(path.join(root, rel), "utf8"); }
function ids(rows) { return rows.map(function (r) { return r.shipment_id; }); }

var API = require(path.join(root, "ecom-noscan.js"));
var src = read("ecom-noscan.js");
var html = read("index.html");
var sw = read("service-worker.js");

eq(API.PAGE === 1000, "page size");
eq(src.indexOf("SMK_VIEW_LOCKS") >= 0 && src.indexOf("shs-nav") >= 0 && src.indexOf("MutationObserver") >= 0, "nav lock and observer");
eq(src.indexOf("ordersecom") >= 0, "link from e-commerce orders");
eq(src.indexOf(".insert(") < 0 && src.indexOf(".delete(") < 0 && src.indexOf(".upsert(") < 0, "no insert delete or upsert");
eq(src.indexOf("Today's report is not loaded yet") >= 0, "stale banner copy");
eq(html.indexOf('src="ecom-noscan.js?b=2"') >= 0, "script tag");
eq(sw.indexOf('"./ecom-noscan.js"') >= 0 && sw.indexOf('const CACHE = "smackin-inv-v358"') >= 0, "service worker");
eq(read("simple-nav.js").indexOf('"ens-nav"') >= 0, "menu name");

eq(API.bizDaysSince("2026-12-08", "2026-12-09") === 1, "Tue to Wed is one business day");
eq(API.bizDaysSince("2026-12-07", "2026-12-09") === 2, "Mon to Wed is two business days");
eq(API.bizDaysSince("2026-12-11", "2026-12-14") === 1, "Fri to Mon is one business day");
eq(API.bizDaysSince("2026-12-10", "2026-12-14") === 2, "Thu to Mon is two business days");
eq(API.bizDaysSince("2026-12-12", "2026-12-14") === 1, "Sat to Mon counts Monday");
eq(API.bizDaysSince("2026-12-15", "2026-12-15") === 0, "same day is zero");
eq(API.calendarDays("2026-12-10", "2026-12-15") === 5, "calendar days");

eq(API.staleRun(new Date("2026-12-15T17:00:00Z"), "2026-12-14") === true, "weekday after 9 with an older run");
eq(API.staleRun(new Date("2026-12-15T15:30:00Z"), "2026-12-14") === false, "before 9 AM");
eq(API.staleRun(new Date("2026-12-15T16:00:00Z"), "2026-12-14") === false, "exactly 9 AM is not after");
eq(API.staleRun(new Date("2026-12-15T16:01:00Z"), "2026-12-14") === true, "9:01 AM is after");
eq(API.staleRun(new Date("2026-12-13T18:00:00Z"), "2026-12-12") === false, "Saturday stays quiet");
eq(API.staleRun(new Date("2026-12-15T17:00:00Z"), "2026-12-15") === false, "today's run is current");
eq(API.staleRun(new Date("2026-12-15T17:00:00Z"), "") === true, "missing run is stale after 9");
eq(API.runHeadline("2026-12-15T18:14:00Z") === "Tue 12/15, 11:14 AM MT", "report run stamp");

var today = "2026-12-15";
var sample = [
  { shipment_id: 10, channel_group: "walmart", scan_status: "no_scan", label_date: "2026-12-14", days_old: 1, order_number: "WM-1", marketplace_order_id: "PO-9", tracking_number: "1ZAAA", ship_to_name: "Ana Ruiz", batch: "AM", carrier: "UPS", floor_status: "open", first_seen_run_date: "2026-12-15" },
  { shipment_id: 11, channel_group: "walmart", scan_status: "no_scan", label_date: "2026-12-12", days_old: 3, order_number: "WM-2", marketplace_order_id: "PO-8", tracking_number: "1ZBBB", ship_to_name: "Bo Lee", batch: "PM", carrier: "FedEx", floor_status: "shipped", first_seen_run_date: "2026-12-12" },
  { shipment_id: 12, channel_group: "walmart", scan_status: "not_checkable", label_date: "2026-12-01", days_old: 14, order_number: "WM-3", marketplace_order_id: "PO-7", tracking_number: "9400", ship_to_name: "Cia", batch: "AM", carrier: "USPS", floor_status: "open", first_seen_run_date: "2026-12-10" },
  { shipment_id: 20, channel_group: "amazon", scan_status: "no_scan", label_date: "2026-12-13", days_old: 2, order_number: "AMZ-1", marketplace_order_id: "111-222", tracking_number: "TBA1", ship_to_name: "Dee", batch: "FBA", carrier: "Amazon", floor_status: "in_building", first_seen_run_date: "2026-12-15", ship_by_date: "2026-12-14" },
  { shipment_id: 21, channel_group: "amazon", scan_status: "no_scan", label_date: "2026-12-11", days_old: 4, order_number: "AMZ-2", marketplace_order_id: "111-333", tracking_number: "TBA2", ship_to_name: "Eli", batch: "FBA", carrier: "UPS", floor_status: "resolved", first_seen_run_date: "2026-12-11", ship_by_date: "2026-12-20" },
  { shipment_id: 30, channel_group: "other", scan_status: "no_scan", label_date: "2026-12-09", days_old: 6, order_number: "TT-1", marketplace_order_id: "TT9", tracking_number: "DHL1", ship_to_name: "Fae", batch: "TT", carrier: "DHL", floor_status: "open", first_seen_run_date: "2026-12-09" }
];
var counts = API.tabCounts(sample);
eq(counts.walmart === 2 && counts.amazon === 2 && counts.other === 1, "tab counts are no-scan only");
var strip = API.countStrip(sample, today);
eq(strip.noScan === 5 && strip.cant === 1 && strip.fresh === 2 && strip.pastAmazon === 1 && strip.floorOpen === 4, "count strip");
eq(JSON.stringify(ids(API.filterRows(sample, { channel: "walmart" }, today))) === "[11,10]", "default is walmart no-scan, oldest first");
eq(ids(API.filterRows(sample, { channel: "walmart", scan: "all" }, today)).length === 3, "all scan results");
eq(JSON.stringify(ids(API.filterRows(sample, { channel: "walmart", scan: "not_checkable" }, today))) === "[12]", "can't check");
eq(JSON.stringify(ids(API.filterRows(sample, { channel: "walmart", batch: "AM" }, today))) === "[10]", "batch");
eq(JSON.stringify(ids(API.filterRows(sample, { channel: "walmart", age: "1" }, today))) === "[10]", "1 day");
eq(JSON.stringify(ids(API.filterRows(sample, { channel: "walmart", age: "2-3" }, today))) === "[11]", "2-3 days");
eq(JSON.stringify(ids(API.filterRows(sample, { channel: "amazon", age: "4+" }, today))) === "[21]", "4+ days");
eq(JSON.stringify(ids(API.filterRows(sample, { channel: "walmart", carrier: "UPS" }, today))) === "[10]", "carrier");
eq(JSON.stringify(ids(API.filterRows(sample, { channel: "walmart", floor: "shipped" }, today))) === "[11]", "floor status");
eq(JSON.stringify(ids(API.filterRows(sample, { channel: "walmart", fresh: true }, today))) === "[10]", "new today");
eq(JSON.stringify(ids(API.filterRows(sample, { channel: "walmart", q: "PO-9" }, today))) === "[10]", "search marketplace id");
eq(JSON.stringify(ids(API.filterRows(sample, { channel: "walmart", q: "1zbbb" }, today))) === "[11]", "search tracking");
eq(JSON.stringify(ids(API.filterRows(sample, { channel: "walmart", q: "bo lee" }, today))) === "[11]", "search recipient");
eq(JSON.stringify(ids(API.filterRows(sample, { channel: "amazon", q: "AMZ-1" }, today))) === "[20]", "search order number");
eq(JSON.stringify(ids(API.filterRows(sample, { channel: "walmart", batch: "PM", age: "2-3", carrier: "FedEx", floor: "shipped" }, today))) === "[11]", "combined filters");

var unchecked = [];
for (var i = 0; i < 18; i++) unchecked.push({ shipment_id: 100 + i, channel_group: "walmart", scan_status: "not_checkable" });
eq(API.emptyLine(unchecked, "walmart") === "0 confirmed no-scan. 18 cannot be checked by script (UPS/USPS)", "empty walmart");

var payload = API.floorPayload("in_building", "on the dock");
eq(Object.keys(payload).length === 2 && payload.floor_status === "in_building" && payload.floor_note === "on the dock", "payload shape");
eq(API.floorReasonText({ floor_reason: "On hold due to a shortage of the required product" }) === "On hold due to a shortage of the required product", "floor reason text");
eq(API.floorReasonText({}) === "" && API.floorShipText({}) === "", "missing floor columns stay blank");
eq(API.floorShipText({ floor_expected_ship: "2026-12-18" }) === "12/18", "expected ship date");
eq(src.indexOf("data-ens-reason") < 0 && src.indexOf("floor_reason") >= 0 && src.indexOf("floor_expected_ship") >= 0, "reason is shown, not edited per label");

function mockDb(tables) {
  var log = [];
  function from(name) {
    var st = { name: name, op: "select", payload: null, eqs: [], range: null, limit: null };
    var b = {
      select: function () { return b; },
      update: function (p) { st.op = "update"; st.payload = JSON.parse(JSON.stringify(p)); return b; },
      eq: function (c, v) { st.eqs.push([c, v]); return b; },
      order: function () { return b; },
      limit: function (n) { st.limit = n; return b; },
      range: function (a, c) { st.range = [a, c]; return b; },
      then: function (ok, bad) {
        log.push({ name: st.name, op: st.op, payload: st.payload, eqs: st.eqs.slice(), range: st.range ? st.range.slice() : null, limit: st.limit });
        var data = st.op === "update"
          ? [{ shipment_id: st.eqs.length ? st.eqs[0][1] : null, floor_status: st.payload.floor_status, floor_note: st.payload.floor_note, floor_updated_by: "floor@smackinsnacks.com", floor_updated_at: "2026-12-15T18:14:00Z" }]
          : (tables[name] || []).slice();
        if (st.op !== "update" && st.range) data = data.slice(st.range[0], st.range[1] + 1);
        else if (st.op !== "update" && st.limit != null) data = data.slice(0, st.limit);
        return Promise.resolve({ data: data, error: null }).then(ok, bad);
      }
    };
    return b;
  }
  return { from: from, log: log };
}

var many = [];
for (var n = 0; n < 1001; n++) many.push({ shipment_id: n + 1, channel_group: "amazon", scan_status: "no_scan", label_date: "2026-12-01", order_number: "R" + n });
var db = mockDb({
  ecom_noscan_open: many,
  ecom_noscan_runs: [{ run_date: "2026-12-15", run_at: "2026-12-15T18:14:00Z", noscan_walmart: 4, noscan_amazon: 2, noscan_other: 1 }]
});

Promise.resolve().then(function () {
  return API.loadPack(db);
}).then(function (pack) {
  eq(pack.rows.length === 1001 && !pack.error, "paged read of the open view");
  var ranges = db.log.filter(function (c) { return c.name === "ecom_noscan_open"; }).map(function (c) { return c.range ? c.range.join("-") : ""; });
  eq(ranges.indexOf("0-999") >= 0 && ranges.indexOf("1000-1999") >= 0, "second page starts at 1000");
  eq(db.log.every(function (c) { return c.op !== "update"; }), "load does not write");
  return API.saveFloor(db, 42, "trace_requested", "called carrier");
}).then(function (res) {
  var upd = db.log.filter(function (c) { return c.op === "update"; });
  eq(upd.length === 1 && upd[0].name === "ecom_noscan_labels", "one update of the label row");
  var keys = Object.keys(upd[0].payload).sort();
  eq(JSON.stringify(keys) === '["floor_note","floor_status"]', "update payload is only floor_status and floor_note");
  eq(upd[0].payload.floor_status === "trace_requested" && upd[0].payload.floor_note === "called carrier", "payload values");
  eq(upd[0].eqs[0][0] === "shipment_id" && upd[0].eqs[0][1] === 42, "updates that shipment");
  eq(res.data[0].floor_updated_by === "floor@smackinsnacks.com", "who comes back from the database");
  if (fail.length) {
    console.error(fail.join("\n"));
    process.exit(1);
  }
  console.log("ok ecom noscan");
}).catch(function (e) {
  console.error(e && e.stack || e);
  process.exit(1);
});
