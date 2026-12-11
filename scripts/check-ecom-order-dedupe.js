#!/usr/bin/env node
/* E-com orders count once. ShipStation sync stores an order row and a
   shipment row for the same order number. KPIs count distinct orders.
   Team rows still count one each. No browser, no network. */
"use strict";
var fs = require("fs");
var path = require("path");
var vm = require("vm");
var root = path.resolve(__dirname, "..");
function read(f) { return fs.readFileSync(path.join(root, f), "utf8"); }
var failed = 0;
function eq(ok, msg) { if (!ok) { failed++; console.log("FAIL: " + msg); } }

var SC = require(path.join(root, "shipping-count.js"));
var HW = require(path.join(root, "home-week.js"));
var DM = require(path.join(root, "daily-metrics.js"));
var Hubs = require(path.join(root, "inout-hubs.js"));
var F = HW.forTest;
var DAY = "2026-12-07";
var TODAY = "2026-12-08";

function syncRow(kind, orderNo, extra) {
  var row = {
    id: kind + "-" + orderNo,
    ship_date: DAY,
    entered_by: "sync:shipstation",
    status: "shipped",
    recipient: orderNo,
    notes: "[[SHIPSYNC:shipstation:" + kind + ":" + (kind === "shipment" ? "S" : "") + orderNo + "]]",
    tracking: kind === "shipment" ? "1Z" + orderNo : ""
  };
  if (extra) Object.keys(extra).forEach(function (k) { row[k] = extra[k]; });
  return row;
}
function pair(orderNo, extra) {
  return [syncRow("order", orderNo, extra), syncRow("shipment", orderNo, extra)];
}
var team = { id: "team-1", ship_date: DAY, entered_by: "Jesus", status: "Shipped", recipient: "KeHE", po_num: "PO-1", notes: "" };
var rows = pair("1001").concat(pair("1002")).concat([team]);

eq(SC.countedShipRows(rows).length === 3, "2 paired orders + 1 team row count as 3 shipments");
eq(SC.countedShipRows(pair("1001")).length === 1, "one order's order row and shipment row are one order");
eq(SC.syncOrderKey(syncRow("order", " 1001 ")) === "r:1001" && SC.syncOrderKey(syncRow("shipment", "1001")) === "r:1001", "recipient is trimmed and wins over the marker");

var markerOnly = [
  syncRow("order", "A", { recipient: "", id: "m1" }),
  syncRow("shipment", "A", { recipient: "  ", id: "m2" })
];
eq(SC.countedShipRows(markerOnly).length === 2, "blank recipient falls back to the SHIPSYNC marker, so order and shipment stay apart");
var sameMarker = [
  syncRow("order", "B", { recipient: "", id: "s1", notes: "[[SHIPSYNC:shipstation:order:B]]\nextra" }),
  syncRow("shipment", "B", { recipient: "", id: "s2", notes: "note [[SHIPSYNC:shipstation:order:B]]" })
];
eq(SC.countedShipRows(sameMarker).length === 1, "the same SHIPSYNC marker counts once");
var idOnly = [
  { id: "i1", ship_date: DAY, entered_by: "sync:shipstation", status: "shipped" },
  { id: "i2", ship_date: DAY, entered_by: "sync:shipstation", status: "shipped" }
];
eq(SC.countedShipRows(idOnly).length === 2, "no recipient and no marker falls back to the row id");
var noKey = [
  { ship_date: DAY, entered_by: "sync:shipstation", status: "shipped" },
  { ship_date: DAY, entered_by: "sync:shipstation", status: "shipped" }
];
eq(SC.countedShipRows(noKey).length === 2, "a row with no recipient, marker, or id still counts");
var twoDays = pair("1001").concat(pair("1001", { ship_date: TODAY }));
eq(SC.countedShipRows(twoDays, function (r) { return String(r.ship_date).slice(0, 10); }).length === 2, "the same order on two ship dates counts on each date");
var twoTeam = [team, { id: "team-2", ship_date: DAY, entered_by: "Jesus", status: "Shipped", recipient: "KeHE", po_num: "PO-2" }];
eq(SC.countedShipRows(twoTeam).length === 2, "team rows are not collapsed, even with the same recipient");

var hw = F.buildModel({ ship: rows, sps: [] }, TODAY);
eq(hw.out.ecom.s.wtd === 2 && hw.out.ecom.s.values[0] === 2, "e-com orders out is 2, not the 4 sync rows");
eq(hw.out.retail.s.wtd === 1, "the team row still counts as a retail shipment");
var waiting = rows.concat([syncRow("order", "1003", { status: "awaiting_shipment" })]);
var hwWait = F.buildModel({ ship: waiting, sps: [] }, TODAY);
eq(hwWait.out.ecom.s.wtd === 2, "a sync row that is not shipped is not an e-com order out");
var hwDays = F.buildModel({ ship: twoDays, sps: [] }, TODAY);
eq(hwDays.out.ecom.s.wtd === 2 && hwDays.out.ecom.s.values[0] === 1 && hwDays.out.ecom.s.values[1] === 1, "e-com counts the order once per ship date");

var dm = DM.buildModel({ ship: rows }, TODAY);
eq(dm.week.rolls.ship.total === 3, "daily Shipments is 2 orders + 1 team row");
var dmCell = {};
dm.week.cells.forEach(function (c) { dmCell[c.d] = c; });
eq(dmCell[DAY].ship.kind === "value" && dmCell[DAY].ship.n === 3, "Dec 7 shipments cell is 3");
var dmWait = DM.buildModel({ ship: waiting }, TODAY);
eq(dmWait.week.rolls.ship.total === 4, "an awaiting sync order with its own order number still counts");
var dmPairStatus = DM.buildModel({
  ship: pair("1001").concat([syncRow("order", "1001", { status: "awaiting_shipment", id: "again" })])
}, TODAY);
eq(dmPairStatus.week.rolls.ship.total === 1, "awaiting and shipped rows for one order number are one shipment");

var hub = Hubs.outboundModel({
  today: DAY,
  demandLines: [],
  orders: [],
  releases: [],
  orderDocs: [],
  shippingLog: rows
});
eq(hub.shipsToday === 3, "outbound shipments today is 2 orders + 1 team row");

function denverToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
var liveDay = denverToday();
function livePair(orderNo) {
  return pair(orderNo, { ship_date: liveDay });
}
var liveTeam = { id: "team-live", ship_date: liveDay, entered_by: "Jesus", status: "Shipped", recipient: "KeHE", po_num: "PO-9" };
var docStub = { getElementById: function () { return null; }, addEventListener: function () {}, createElement: function () { return {}; }, head: { appendChild: function () {} } };
var win = {
  document: docStub,
  DB: { shippingLog: function () { return livePair("1001").concat(livePair("1002")).concat([liveTeam]); } }
};
var sandbox = { window: win, document: docStub, Intl: Intl, Date: Date, Math: Math, console: console };
vm.runInNewContext(read("shipping-count.js"), sandbox);
vm.runInNewContext(read("smk-viz.js"), sandbox);
var parcels = win.SMK_VIZ._h.parcelsToday();
var chart = win.SMK_VIZ._h.shippedDaily(7);
eq(parcels === 2, "e-com parcels today is 2 orders, not 4 rows (" + parcels + ")");
eq(chart[chart.length - 1].v === 1, "the loads chart still counts the team row and skips sync rows");

var html = read("index.html");
var sw = read("service-worker.js");
var at = html.indexOf('src="shipping-count.js?b=1"');
eq(at > 0 && at < html.indexOf('src="app.js?b=231"') && at < html.indexOf('src="daily-metrics.js?b=4"') && at < html.indexOf('src="smk-viz.js?b=4"') && at < html.indexOf('src="inout-hubs.js?b=5"') && at < html.indexOf('src="home-week.js?b=3"'), "shipping-count.js loads before the screens that count");
eq(read("home-week.js").indexOf("id,ship_date,entered_by,status,po_num,recipient,notes") > 0, "home week select includes recipient and notes");
eq(read("daily-metrics.js").indexOf("id,ship_date,entered_by,recipient,notes") > 0, "daily metrics select includes recipient and notes");
var app = read("app.js");
eq(app.indexOf("function countedShipments(rows)") > 0 && app.indexOf("window.SHIPPING_COUNT") > 0 && app.indexOf("shipments: countedShipments(sh)") > 0, "fallback daily shipments use the order count");
eq(sw.indexOf('"./shipping-count.js"') > 0 && sw.indexOf('const CACHE = "smackin-inv-v353"') > 0, "service worker caches the helper on v339");
eq(read("build-id.txt").trim() === "smackin-inv-v353" && read("sw-escape.js").indexOf('var EMBEDDED = "smackin-inv-v353"') > 0 && html.indexOf('var EMBEDDED = "smackin-inv-v353"') > 0, "build id v339");
eq(read("shipping-count.js").indexOf("\u2014") < 0 && read("home-week.js").indexOf("\u2014") < 0, "no em dash");
eq(read("supabase/functions/shipping-sync/index.js").indexOf("function toRow") > 0, "edge function still owns the row write");

if (failed) { console.log(failed + " ecom order dedupe check(s) failed"); process.exit(1); }
console.log("ecom order dedupe ok");
