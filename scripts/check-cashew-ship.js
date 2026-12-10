#!/usr/bin/env node
/* Cashew shipments reduce NUTS stock once, FEFO, after the Dec 10 reset. */
"use strict";
var fs = require("fs");
var path = require("path");
var CS = require("../cashew-ship.js");
function read(name) { return fs.readFileSync(path.join(__dirname, "..", name), "utf8"); }
var failed = 0;
function eq(cond, msg) {
  if (cond) return;
  failed++;
  console.error("FAIL", msg);
}
var stock = [
  { item_id: "NUTS-BBQ", location: "QA-HOLD", lot: "OLD", qty: 50, expires_on: "2027-01-01" },
  { item_id: "NUTS-BBQ", location: "RACK B", lot: "H 26266", qty: 100, expires_on: "2027-09-23" },
  { item_id: "NUTS-BBQ", location: "RACK B", lot: "H 26282", qty: 500, expires_on: "2027-10-09" },
  { item_id: "NUTS-CINNAMONCHURRO", location: "RACK B", lot: "H 26268", qty: 40, expires_on: "2027-09-25" }
];
var duo = CS.partsFromContents("CA-VP-4OZ-6PK-2CR CASHEW FLAVOR DUO + FREE CHIPOTLE RANCH - 6 Cashews + 2 FREE Chipotle Ranch Seeds x1");
eq(duo.length === 2 && duo[0].item === "NUTS-BBQ" && duo[0].bags === 3 && duo[1].bags === 3, "flavor duo is 3 BBQ and 3 churro, not the free seeds");
var bb = CS.partsFromContents("CA-BB-4OZ-6PK CASHEWS - BACKYARD BBQ - 6 Resealable 4 OZ. Bags x2");
eq(bb.length === 1 && bb[0].item === "NUTS-BBQ" && bb[0].bags === 12, "CA-BB 6 pack times 2 is 12 BBQ bags");
var cc = CS.partsFromItems([{ sku: "CA-CC-4OZ-12PK", name: "CASHEWS - CINNAMON CHURRO - 12 Resealable 4 OZ. Bags", qty: 1 }]);
eq(cc.length === 1 && cc[0].item === "NUTS-CINNAMONCHURRO" && cc[0].bags === 12, "CA-CC 12 pack is 12 churro bags");
eq(CS.partsFromContents("CA-VP-4OZ-6PK CASHEWS - FLAVOR DUO - 6 Resealable 4 OZ. Bags x0").length === 0, "a zero quantity does not deduct");

var early = CS.eventFromDemand({
  id: "old", partner: "Vistar", po: "88751950", flavor: "Cashews BBQ", flavor_code: "NUTS-BBQ",
  bags: 13464, status: "Open", due_date: "11/20/2026", notes: "[[PACK:cashew]]"
}, "2026-12-11T18:00:00.000Z");
eq(early === null, "a Nov 20 retail ship is before the Dec 10 reset");

var line = {
  id: "line-1", partner: "Vistar", po: "900", flavor: "Cashews BBQ", flavor_code: "NUTS-BBQ",
  bags: 72, status: "Open", due_date: "12/15/2026", notes: "[[PACK:cashew]]"
};
var ev = CS.eventFromDemand(line, "2026-12-15T18:00:00.000Z");
var first = CS.plan([ev], stock, {});
eq(first.groups.length === 1 && first.groups[0].takes.length === 1, "one deduction group");
eq(first.groups[0].takes[0].lot === "H 26266" && first.groups[0].takes[0].qty === 72 && first.groups[0].takes[0].item_id === "NUTS-BBQ", "FEFO takes the earliest BBQ lot, not the hold lot");
var seen = {};
seen[first.groups[0].key] = 1;
var again = CS.plan([ev], stock, seen);
eq(again.groups.length === 0, "the same demand line does not deduct twice");

var ship = CS.eventFromShipment({
  kind: "shipment", status: "shipped", externalId: "SS1", provider: "shipstation",
  shipDate: "2026-12-11", orderNumber: "1001",
  items: [{ sku: "CA-VP-4OZ-6PK-2CR", name: "CASHEW FLAVOR DUO - 6 Cashews + 2 FREE Chipotle Ranch Seeds", qty: 1 }]
});
var duoPlan = CS.plan([ship], [
  { item_id: "NUTS-BBQ", location: "RACK B", lot: "A", qty: 10, expires_on: "2027-09-01" },
  { item_id: "NUTS-CINNAMONCHURRO", location: "RACK B", lot: "B", qty: 10, expires_on: "2027-09-02" }
], {});
var took = {};
duoPlan.groups[0].takes.forEach(function (t) { took[t.item_id] = t.qty; });
eq(duoPlan.groups.length === 1 && took["NUTS-BBQ"] === 3 && took["NUTS-CINNAMONCHURRO"] === 3, "one ShipStation duo deducts 3 and 3");
eq(CS.eventFromShipment({ kind: "order", status: "awaiting_shipment", externalId: "O1", shipDate: "2026-12-11", contents: "CA-BB-4OZ-6PK x1" }) === null, "an unshipped order does not deduct");
eq(CS.marker("line:line-1") === "CASHDED:line:line-1", "idempotency marker");
eq(CS.afterCutoff("2026-12-10T08:39:00") === false && CS.afterCutoff("2026-12-10T08:41:00") === true, "Denver wall time after 8:40 AM counts");
eq(CS.afterCutoff("2026-12-10") === false && CS.afterCutoff("2026-12-11") === true, "a date with no time waits until the next day");
eq(CS.eventFromShipment({ kind: "order", status: "shipped", externalId: "O2", shipDate: "2026-12-11", items: [{ sku: "CA-BB-4OZ-6PK", name: "6 pack", qty: 1 }] }) === null, "the order row is not a second deduction");
var html = read("index.html");
var sw = read("service-worker.js");
eq(html.indexOf('src="cashew-ship.js?b=1"') > 0 && html.indexOf('src="cashew-ship.js?b=1"') < html.indexOf('src="db.js?b=115"'), "cashew-ship loads before db.js");
eq(html.indexOf('src="inv-lot-plan.js?b=6"') > 0, "lot plan cache bust");
eq(sw.indexOf('"./cashew-ship.js"') > 0 && sw.indexOf('const CACHE = "smackin-inv-v351"') >= 0, "service worker caches the module");
eq(read("build-id.txt").trim() === "smackin-inv-v351", "build id");
eq(read("inv-lot-plan.js").indexOf("var CASHEW_STOCK") < 0, "Nov 6 cashew sheet is gone");

if (failed) {
  console.error(failed + " failed");
  process.exit(1);
}
console.log("cashew ship ok");
