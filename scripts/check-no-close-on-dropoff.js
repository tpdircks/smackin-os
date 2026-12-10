/* A PO that drops off the SPS New/Open saved search stays Open.
   Bass Pro 15029008, Vistar 88757643, and KeHE 4027679 / 4028646 / 4029157
   were closed with not-live-sps-open while they were still open.
   KeHE "6VAR 48PC" is 48 bags per display, not 1. */
"use strict";

var fs = require("fs");
var path = require("path");
var DEMAND = require("../demand.js");
var SPS = require("../sps-map.js");

var failed = 0;
function assert(cond, msg) {
  if (!cond) { failed++; console.error("FAIL", msg); }
}
function read(rel) { return fs.readFileSync(path.join(__dirname, "..", rel), "utf8"); }

var TODAY = "2026-11-18";
var dropped = [
  { id: "bp", partner: "Bass Pro", po: "15029008", dc: "PDC", flavor: "Garlic Parmesan", bags: 72, cases: 1, qty: 1, status: "Open", source: "SPS" },
  { id: "vis", partner: "Vistar", po: "88757643", dc: "", flavor: "Ranch", bags: 144, cases: 2, qty: 2, status: "Open", source: "SPS" },
  { id: "k1", partner: "KeHE", po: "4027679", dc: "0569813430025", flavor: "Ranch", bags: 720, cases: 10, qty: 10, status: "Open", source: "SPS" },
  { id: "k2", partner: "KeHE", po: "4028646", dc: "0569813430025", flavor: "Dill Pickle", bags: 360, cases: 5, qty: 5, status: "Open", source: "SPS" },
  { id: "k3", partner: "KeHE", po: "4029157", dc: "0569813430025", flavor: "OG Original", bags: 216, cases: 3, qty: 3, status: "Open", source: "SPS" },
  { id: "stay", partner: "Target", po: "10002181608", dc: "055", flavor: "Ranch", bags: 72, cases: 1, qty: 1, status: "Open", source: "SPS" }
];
var incoming = [
  { partner: "Target", po: "10002181608", dc: "055", flavor: "Ranch", bags: 72, cases: 1, qty: 1, status: "Open" }
];
var plan = DEMAND.reconcileOpen(dropped, incoming, { today: TODAY });
assert(plan.close.length === 0, "dropping off the open list closes nothing");
["bp", "vis", "k1", "k2", "k3"].forEach(function (id) {
  var row = (plan.review || []).filter(function (r) { return r.id === id; })[0];
  assert(row && row.status === "Open", id + " stays Open in plan.review");
});
assert(!(plan.review || []).some(function (r) { return r.id === "stay"; }), "a PO still in the file is not a review row");

var closedPlan = DEMAND.reconcileOpen(dropped, [
  { partner: "KeHE", po: "4027679", dc: "0569813430025", flavor: "Ranch", bags: 0, cases: 0, qty: 0, status: "Complete" }
], { today: TODAY });
assert(closedPlan.close.length === 1 && closedPlan.close[0].id === "k1" && closedPlan.close[0].reason === "sps-closed", "the file showing the PO closed uses sps-closed");
assert(closedPlan.close[0].notes.indexOf("[[CLOSED:" + TODAY + ":sps-closed]]") >= 0, "sps-closed note");
assert(closedPlan.review.some(function (r) { return r.id === "k2"; }), "a different KeHE PO still missing stays in review");

var dupExisting = [
  { id: "real", partner: "KeHE", po: "3942350", dc: "0569813430025", flavor: "Ranch", bags: 720, cases: 10, qty: 10, status: "Open" },
  { id: "blank", partner: "KeHE", po: "3942350", dc: "", flavor: "Ranch", bags: 720, cases: 10, qty: 10, status: "Open" }
];
var dupPlan = DEMAND.reconcileOpen(dupExisting, [
  { partner: "KeHE", po: "3942350", dc: "0569813430025", flavor: "Ranch", bags: 720, cases: 10, qty: 10, status: "Open" }
], { today: TODAY });
assert(dupPlan.close.length === 1 && dupPlan.close[0].id === "blank" && dupPlan.close[0].reason === "merged-duplicate", "blank-DC duplicate still closes");

var evidence = [
  { partner: "Bass Pro", po: "15029008", invoice: true, asn: false },
  { partner: "Vistar", po: "88757643", invoice: false, asn: true }
];
var evPlan = DEMAND.reconcileOpen(dropped, incoming, { today: TODAY, evidence: evidence });
function closedId(id) {
  return evPlan.close.filter(function (c) { return c.id === id && c.reason === "sps-810"; })[0];
}
assert(closedId("bp") && closedId("bp").notes.indexOf(":sps-810]]") >= 0, "an 810 closes with sps-810");
assert(closedId("vis"), "an accepted 856 closes with sps-810");
assert(!evPlan.close.some(function (c) { return c.id === "k1" || c.id === "k2" || c.id === "k3"; }), "KeHE POs without evidence stay open");
assert(evPlan.review.filter(function (r) { return r.id === "k1" || r.id === "k2" || r.id === "k3"; }).length === 3, "those KeHE POs are in review");

var csv = [
  "PO Number,Record Type,Qty Ordered,Unit of Measure,Product/Item Description,Partner",
  "4029157,H,1,CA,SEEDS SUNFLWR 6VAR 48PC,KeHE",
  "4029157,D,1,CA,SEEDS SUNFLWR 6VAR 48PC,KeHE",
  "4029157,D,2,EA,SEEDS SUNFLWR 6VAR 48PC,KeHE"
].join("\n");
var parsed = DEMAND.parseSPS(csv);
assert(parsed.lines.length === 2, "6VAR parses both display lines");
assert(parsed.lines[0].bags === 48 && parsed.lines[0].cases === 1 && parsed.lines[0].flavor === "Variety Pack", "one 6VAR display is 48 bags");
assert(parsed.lines[1].bags === 96 && parsed.lines[1].cases === 2, "two 6VAR displays are 96 bags");

var built = SPS.buildDemand({
  partner: "KeHE", po: "4029157",
  orderLines: [{ lineNo: "1", qty: 1, uom: "CA", pack: 1, description: "SEEDS SUNFLWR 6VAR 48PC" }]
}, "out");
assert(built.length === 1 && built[0].bags === 48 && built[0].cases === 1 && built[0].flavor === "Variety Pack", "feed PackValue 1 still counts 48 bags per 6VAR display");

var four = SPS.buildDemand({
  partner: "X", po: "P",
  orderLines: [{ lineNo: "1", qty: 2, uom: "CA", description: "SEEDS SUNFLWR 4VAR 48PC" }]
}, "out");
assert(four.length === 5 && four[0].bags === 0, "4VAR 48PC still explodes and does not use the 6VAR rule");

assert(read("db.js").indexOf(', review " + reviewN') >= 0, "reconcile log counts review rows");
assert(read("app.js").indexOf("left Open") >= 0 && read("app.js").indexOf("not-live-sps-open") < 0, "import copy no longer says a drop-off is closed");
assert(read("build-id.txt").trim() === "smackin-inv-v351", "build id v345");
assert(read("service-worker.js").indexOf('const CACHE = "smackin-inv-v351"') >= 0, "service worker cache v345");

if (failed) {
  console.error(failed + " failed");
  process.exit(1);
}
console.log("no close on dropoff ok");
