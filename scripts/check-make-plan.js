#!/usr/bin/env node
/* Make Plan math. No network. No stock writes. */
"use strict";

var fs = require("fs");
var path = require("path");
require("../ecom.js");
var plan = require("../make-plan.js");
var SPS = require("../sps-map.js");

var root = path.resolve(__dirname, "..");
var failed = 0;
function assert(cond, msg) {
  if (!cond) { failed++; console.error("FAIL", msg); }
}
function read(rel) { return fs.readFileSync(path.join(root, rel), "utf8"); }

var NOW = new Date("2026-11-10T23:00:00Z");
assert(plan.weekMonday(NOW) === "2026-11-09", "Denver week starts Monday 11/9, got " + plan.weekMonday(NOW));
assert(plan.weekLabel("2026-11-09") === "11/9", "week label");

var lines = [
  { partner: "Target", po: "10002133500", due_date: "10/26/2026", flavor: "Backyard BBQ", flavor_code: "S03", bags: 100, status: "Open" },
  { partner: "Target", po: "10002144994", due_date: "11/02/2026", flavor: "Ranch", flavor_code: "S08", bags: 80, status: "Open" },
  { partner: "Target", po: "10002157898", due_date: "11/09/2026", flavor: "Dill Pickle", flavor_code: "S05", bags: 5040, status: "Open" },
  { partner: "Bass Pro", po: "14903367", due_date: "10/22/2026", flavor: "Ranch", flavor_code: "S08", bags: 288, status: "Open" },
  { partner: "Target", po: "ASN1", due_date: "11/12/2026", flavor: "Ranch", bags: 10, status: "Open", notes: "[[SPSSTAGE:asn-accepted]]" },
  { partner: "KeHE", po: "INV1", due_date: "11/12/2026", flavor: "Ranch", bags: 9, status: "Open", notes: "[[SPSSTAGE:invoice-pending]]" },
  { partner: "KeHE", po: "DONE", due_date: "11/12/2026", flavor: "Ranch", bags: 7, status: "Complete" },
  { partner: "KeHE", po: "NEW1", due_date: "11/12/2026", flavor: "OG Original", flavor_code: "S01", bags: 72, status: "New" }
];
var split = plan.splitLines(lines, NOW);
// v328 (TSO-15, Troy 2026-11-30): a Target PO with a ship date before this week is an exception, not demand.
assert(!split.kept.some(function (l) { return l.po === "10002133500" || l.po === "10002144994"; }), "older Target POs are not counted");
assert(split.excluded.length === 2 && split.excluded.every(function (l) { return l.status === "Open"; }), "older Target POs are flagged and their status is unchanged");
assert(split.kept.some(function (l) { return l.po === "10002157898"; }), "this week's Target PO stays");
assert(split.kept.some(function (l) { return l.po === "14903367"; }), "past-due non-Target stays");
assert(!split.kept.some(function (l) { return l.po === "ASN1" || l.po === "INV1" || l.po === "DONE"; }), "ASN, invoice, and complete stay out");
assert(split.kept.some(function (l) { return l.po === "NEW1"; }), "SPS New still counts");

var deduped = plan.dedupeOnHand(
  { "Backyard BBQ": { bags: 7600 } },
  { "Backyard BBQ": 7200, "Cheeseburger": 400 }
);
assert(deduped.byFlavor["Backyard BBQ"].bags === 7600 && deduped.byFlavor["Backyard BBQ"].dropped === 7200, "same goods are not added twice");
assert(deduped.byFlavor["Cheeseburger"].bags === 400 && deduped.byFlavor["Cheeseburger"].source === "stock build", "stock build fills a flavor the bag table does not have");

assert(plan.casesOf(8664) === 120 && plan.palletsOf(8664) === 3.5, "workbook case and pallet rounding");
assert(plan.casesOf(8960) === 124 && plan.palletsOf(8960) === 3.6, "workbook total rounding");

var built = plan.build({
  now: NOW,
  lines: lines,
  shipping: [
    { entered_by: "sync:shipstation", status: "awaiting_shipment", created_at: "2026-11-10T21:40:03Z", contents: "SS-DP-4OZ-SINGLE DILL PICKLE x12" },
    { entered_by: "sync:shipstation", status: "shipped", contents: "SS-DP-4OZ-SINGLE DILL PICKLE x99" },
    { entered_by: "sync:shipstation", status: "awaiting_shipment", contents: "SS-CJ-6 CHEDDAR JALAPENO 1.5oz bags (6 Pack) x1" }
  ],
  items: [
    { id: "BAG4-S05", category: "bag4", flavor: "Dill Pickle" },
    { id: "FILM4-S05", category: "film4", flavor: "Dill Pickle" },
    { id: "SEAS-S05", category: "seasoning", flavor: "Dill Pickle" },
    { id: "DT275-BBQ", category: "dollartree275", flavor: "BBQ" },
    { id: "BAG4-S01", category: "bag4", flavor: "OG Original" }
  ],
  stock: [
    { item_id: "BAG4-S05", location: "RECEIVING", qty: 1000, updated_at: "2026-11-10T00:00:00Z" },
    { item_id: "BAG4-S05", location: "QUARANTINE", qty: 5000 },
    { item_id: "BAG4-S05", location: "RETURNS", qty: 40 },
    { item_id: "FILM4-S05", location: "RECEIVING", qty: 200000, updated_at: "2026-11-01T00:00:00Z" },
    { item_id: "SEAS-S05", location: "L-20", qty: 12, updated_at: "2026-11-02T00:00:00Z" },
    { item_id: "DT275-BBQ", location: "RECEIVING", qty: 7920 },
    { item_id: "BAG4-S01", location: "RECEIVING", qty: 50 }
  ],
  stockBuild: [
    { flavor: "Dill Pickle", bags: 7200, on_hand: 100, bagsEach: 72 }
  ],
  purchaseOrders: [],
  recipe: function () { return { seas_lbs: 8 }; }
});
assert(built.wip.note === "No WIP PO-tab orders in OS", "empty PO tab note");
assert(built.headline.toProduce === Math.max(0, (5040 + 12) - 7200) + Math.max(0, 72 - 50) + 288, "to produce leaves out Target POs from before this week");
var dill = built.required.concat(built.covered).filter(function (r) { return r.flavor === "Dill Pickle"; })[0];
assert(dill && dill.onHand === 7200 && dill.demand === 5052, "Dill keeps the larger count and adds the unshipped 4 oz queue once");
assert(dill.ecom === 12, "shipped ShipStation rows are not demand");
assert(built.ecom.oz15 === 6, "1.5 oz queue is counted aside, not as 4 oz");
assert(dill.film === 0 && dill.filmHeld === 200000, "film over 100,000 is held");
assert(built.dollarTree.total === 7920, "Dollar Tree units stay on the display");
assert(built.headline.demand === 5040 + 12 + 288 + 72, "headline demand leaves out Target POs from before this week");
assert(built.targetExceptions.length === 2 && built.notes.some(function (n) { return n.indexOf("Exception: Target PO 10002133500") === 0 && n.indexOf("were not closed") > 0; }), "Target exceptions are listed in Key notes");
assert(!built.required.concat(built.covered).some(function (r) { return r.flavor === "BBQ"; }), "Dollar Tree flavor is not a 4 oz row");
var pack = plan.emailPack(built);
assert(pack.plain.indexOf("Attached/below is this week's demand report (week of 11/9).") === 0, "email opens with the week line");
assert(pack.html.indexOf("Production required") >= 0 && pack.html.indexOf("Covered from stock") >= 0 && pack.html.indexOf("Demand by customer") >= 0, "email has the three tables");
assert(pack.plain.indexOf("Excluded Target") < 0 && plan.view(built).indexOf("Excluded Target") < 0, "excluded Target notes are gone");
assert(read("app.js").indexOf("Excluded Target POs") < 0, "order board does not list excluded Target POs");
assert(plan.view(built).indexOf("\u2014") < 0 && plan.view(built).indexOf("\u2013") < 0, "plan view has no em dash");
assert(read("make-plan.js").indexOf("\u2014") < 0 && read("make-plan.js").indexOf("\u2013") < 0, "source has no em dash");
assert(read("app.js").indexOf("function viewMakePlan") >= 0 && read("app.js").indexOf("makePlanCopy") >= 0, "Make Plan is a view and can be copied");
assert(read("app.js").indexOf("async function receive(item, qty, lot, op, meta)") < 0 || read("db.js").indexOf("async function receive(item, qty, lot, op, meta)") >= 0, "receive signature stays in db");
assert(read("make-plan.js").indexOf(".insert(") < 0 && read("make-plan.js").indexOf(".update(") < 0 && read("make-plan.js").indexOf(".delete(") < 0, "plan does not write");
assert(read("dept-homes.js").indexOf('primary: "makeplan"') >= 0, "Demand opens Make Plan");
assert(read("index.html").indexOf("make-plan.js?b=10") >= 0, "script tag");
assert(read("service-worker.js").indexOf('"./make-plan.js"') >= 0, "precached");

var refused = plan.build({
  now: NOW,
  lines: [],
  items: [{ id: "DT", category: "dollartree275", flavor: "BBQ" }],
  stock: [{ item_id: "DT", location: "RECEIVING", qty: 332800 }],
  purchaseOrders: [{ id: "PO-1", status: "ordered", lines: [{ item_id: "X" }] }]
});
assert(refused.dollarTree.total === 0 && refused.dollarTree.refused, "332,800 DT units are not used");
assert(refused.headline.demand === 0 && refused.headline.toProduce === 0, "refused DT units do not create production");
assert(refused.wip.connected && refused.wip.rows.length === 1 && refused.wip.note.indexOf("not added to demand") >= 0, "PO rows stay a hook");

var pizza = plan.build({
  now: NOW,
  lines: [],
  shipping: [{ entered_by: "sync:shipstation", status: "awaiting_shipment", contents: "SS-PCA-4OZ-SINGLE PCA PIZZA x92" }],
  items: [{ id: "BAG4-L20", category: "bag4", flavor: "Deep Dish Pizza" }],
  stock: [{ item_id: "BAG4-L20", location: "S24-01", qty: 12183 }],
  purchaseOrders: [{ id: "x", lines: [] }]
});
var pizzaRow = pizza.required.concat(pizza.covered).filter(function (r) { return r.flavor === "PCA Pizza"; })[0];
assert(pizzaRow && pizzaRow.onHand === 12183 && pizzaRow.toProduce === 0, "Deep Dish stock covers PCA Pizza demand");

function one(desc, qty, uom, extra) {
  var line = Object.assign({ description: desc, qty: qty, uom: uom, lineNo: "1" }, extra || {});
  return SPS.buildDemand({ partner: "Vistar", po: "PO", orderLines: [line] }, "out")[0];
}
var cashew = one("6/12 4 oz Cashews BBQ Backyard", 93, "Case", { buyerItem: "SMA55478" });
assert(cashew.flavor === "Cashews BBQ" && cashew.flavor_code === "NUTS-BBQ" && cashew.bags === 93 * 72, "cashew BBQ is its own 72-bag case");
assert(cashew.notes.indexOf("[[PACK:cashew]]") >= 0, "cashew pack tag");
var churroSeed = one("6/12 4 oz Seed Sunflower Cinnamon Churro", 25, "Case");
assert(churroSeed.flavor === "Cinnamon Churro" && churroSeed.flavor_code === "S02" && churroSeed.bags === 25 * 72, "seed churro stays seed");
var cashewChurro = one("6/12 4 oz Cashews Cinnamon Churro", 56, "Case", { buyerItem: "SMA55479" });
assert(cashewChurro.flavor === "Cashews Cinnamon Churro" && cashewChurro.bags === 56 * 72, "cashew churro is not seed churro");
var mini = one("6 4 oz Sunflower Mini Bucket Mixed", 284, "Case", { buyerItem: "SMA77037" });
assert(mini.flavor === "Mini Bucket Mixed" && mini.bags === 284 * 24 && mini.notes.indexOf("[[PACK:minibucket]]") >= 0, "mini bucket is 24 per case");
assert(SPS.buildDemand({ partner: "Vistar", po: "PO", orderLines: [{ description: "6 4 oz Sunflower Mini Bucket Mixed", qty: 2, uom: "Case", buyerItem: "SMA77037", lineNo: "1" }] }, "out").length === 1, "mini bucket does not explode");
var candy = one("6/12 4 oz Sunflower Seed Cotton Candy", 149, "Case", { buyerItem: "SMA77039" });
assert(candy.flavor === "Cotton Candy" && candy.flavor_code === "L56" && candy.bags === 149 * 72, "cotton candy is L56 at 72 bags");
var eachLine = one("SMACKIN Sunflower Seeds 4OZ Cinnamon Churro", 648, "Each");
assert(eachLine.flavor === "Cinnamon Churro" && eachLine.bags === 648, "Bass Pro and Target eaches stay eaches");
var kehe = one("Sunflower Seeds Cinnamon Churro Pack : 72", 15, "Case", { pack: 72 });
assert(kehe.flavor === "Cinnamon Churro" && kehe.bags === 15 * 72, "KeHE pack 72 stays 72");
var pizzaSeed = one("6/12 4 oz Seed Sunflower PCA Pizza", 50, "Case");
assert(pizzaSeed.flavor === "PCA Pizza" && pizzaSeed.bags === 50 * 72, "PCA Pizza stays a seed flavor");

var splitPack = plan.build({
  now: NOW,
  lines: [
    { partner: "Vistar", po: "1", flavor: "Cashews BBQ", flavor_code: "NUTS-BBQ", bags: 200, status: "Open", notes: "[[PACK:cashew]]", due_date: "11/19/2026" },
    { partner: "Vistar", po: "1", flavor: "Backyard BBQ", flavor_code: "S03", bags: 100, status: "Open", notes: "[[PACK:seed4]]", due_date: "11/19/2026" },
    { partner: "Vistar", po: "2", flavor: "Mini Bucket Mixed", flavor_code: "SMA77037", bags: 48, status: "Open", notes: "[[PACK:minibucket]]", due_date: "11/19/2026" }
  ],
  items: [
    { id: "BAG4-S03", category: "bag4", flavor: "Backyard BBQ" },
    { id: "NUTS-BBQ", category: "cashews", flavor: "Cashew BBQ", name: "Cashew BBQ" },
    { id: "BKT-STD", category: "bucket", flavor: "Bucket", name: "Bucket - Standard" }
  ],
  stock: [
    { item_id: "BAG4-S03", location: "RECEIVING", qty: 5000 },
    { item_id: "NUTS-BBQ", location: "RACK B", qty: 80 },
    { item_id: "BKT-STD", location: "RECEIVING", qty: 900 }
  ],
  purchaseOrders: []
});
var seedBbq = splitPack.packs[0].required.concat(splitPack.packs[0].covered).filter(function (r) { return r.flavor === "Backyard BBQ"; })[0];
var nutBbq = splitPack.packs[1].required.concat(splitPack.packs[1].covered).filter(function (r) { return r.flavor === "Cashews BBQ"; })[0];
var miniRow = splitPack.packs[2].required.concat(splitPack.packs[2].covered).filter(function (r) { return r.flavor === "Mini Bucket Mixed"; })[0];
assert(seedBbq && seedBbq.onHand === 5000 && seedBbq.toProduce === 0, "seed BBQ keeps bag stock");
assert(nutBbq && nutBbq.onHand === 80 && nutBbq.demand === 200 && nutBbq.toProduce === 120, "cashew need uses NUTS-BBQ only");
assert(miniRow && miniRow.onHand === 0 && miniRow.demand === 48 && miniRow.toProduce === 48, "empty buckets are not mini-bucket stock");
assert(splitPack.headline.demand === 100, "seed headline does not include cashew or mini demand");
var sync = read("supabase/functions/sps-sync/index.js");
assert(sync.indexOf('Deno.env.get("SPS_FOLDER") || "out"') >= 0, "SPS folder default is out");
assert(sync.indexOf('if (f === "testout") f = "out"') >= 0, "a stale testout secret still reads out");
assert(sync.indexOf("MAX_FILES = 30") >= 0 && sync.indexOf("BUDGET_MS = 60000") >= 0, "live folder budget");
assert(sync.indexOf("method: \"DELETE\"") < 0 || sync.indexOf("api.spscommerce.com") >= 0, "SPS list stays a GET");
assert(sync.indexOf("/transactions/v5/data/") >= 0 && sync.indexOf("never deletes or moves") >= 0, "SPS files are not deleted or moved");
assert(sync.indexOf("fetch(url, { headers:") >= 0 && sync.indexOf("fetch(url, { method:") < 0, "SPS list is a GET");

var stagedPlan = plan.build({
  now: NOW,
  lines: [
    { partner: "Target", po: "T1", due_date: "11/09/2026", flavor: "Backyard BBQ", bags: 3600, cases: 50, status: "Open" },
    { partner: "KeHE", po: "K1", due_date: "11/12/2026", flavor: "Backyard BBQ", bags: 2000, cases: 28, status: "Open" }
  ],
  items: [{ id: "BAG4-S03", category: "bag4", flavor: "Backyard BBQ" }],
  stock: [{ item_id: "BAG4-S03", location: "RECEIVING", qty: 1000 }],
  stockBuild: [
    { flavor: "Backyard BBQ", bags: 3600, on_hand: 50, bagsEach: 72, targetStaged: true },
    { flavor: "Backyard BBQ", bags: 720, on_hand: 10, bagsEach: 72 }
  ],
  purchaseOrders: []
});
var bbq = stagedPlan.required.concat(stagedPlan.covered).filter(function (r) { return r.flavor === "Backyard BBQ"; })[0];
assert(bbq && bbq.targetStaged === 3600 && bbq.onHand === 1000 && bbq.toProduce === 1000, "Target staged nets Target demand and loose bags still cover other customers");
assert(stagedPlan.targetStaged.cases === 50, "staged cases stay out of the shared on-hand pool");
assert(plan.view(stagedPlan).indexOf("Target staged") >= 0, "Target staged is its own column");
assert(plan.emailPack(stagedPlan).plain.indexOf("Target staged") >= 0, "email shows Target staged");

var maxDrop = plan.build({
  now: NOW,
  lines: [
    { partner: "Target", po: "T2", due_date: "11/09/2026", flavor: "Ranch", bags: 3600, cases: 50, status: "Open" },
    { partner: "KeHE", po: "K2", due_date: "11/12/2026", flavor: "Ranch", bags: 500, cases: 7, status: "Open" }
  ],
  items: [{ id: "BAG4-S08", category: "bag4", flavor: "Ranch" }],
  stock: [{ item_id: "BAG4-S08", location: "RECEIVING", qty: 10000 }],
  stockBuild: [{ flavor: "Ranch", bags: 3600, on_hand: 50, bagsEach: 72, targetStaged: true }],
  purchaseOrders: []
});
var ranchStaged = maxDrop.required.concat(maxDrop.covered).filter(function (r) { return r.flavor === "Ranch"; })[0];
assert(ranchStaged && ranchStaged.onHand === 10000 && ranchStaged.targetStaged === 3600 && ranchStaged.toProduce === 0, "max() no longer drops Target staged when loose bags are larger");
var mixedAway = plan.dedupeOnHand({ Ranch: { bags: 10000 } }, { Ranch: 3600 });
assert(mixedAway.byFlavor.Ranch.bags === 10000 && mixedAway.byFlavor.Ranch.dropped === 3600, "the old max() would have dropped the smaller Target pile");

var wave = [
  { partner: "Target", po: "10002157898-1", due_date: "11/09/2026", flavor: "Dill Pickle", bags: 5040, cases: 70, status: "Open", load: "ship 11/09/2026 - 11/10/2026" },
  { partner: "Target", po: "10002157898-2", due_date: "11/16/2026", flavor: "Ranch", bags: 720, cases: 10, status: "Open", load: "ship 11/16/2026 - 11/17/2026" },
  { partner: "KeHE", po: "3942350", due_date: "10/7/2026", flavor: "Ranch", bags: 1440, cases: 20, status: "Open", load: "ship 10/07/2026", notes: "[[SPSSTAGE:open]]" },
  { partner: "Target", po: "BOOKED", due_date: "11/02/2026", flavor: "Backyard BBQ", bags: 1440, cases: 20, status: "Open", notes: "New Legend pickup 11/11 9:00 AM MST" },
  { partner: "Target", po: "SHORT", due_date: "10/20/2026", flavor: "Dill Pickle", bags: 7200, cases: 100, status: "Open", load: "ship 10/20/2026 - 10/21/2026" }
];
var states = plan.openDemandStates(wave, {
  today: "2026-11-11",
  stagedCases: 90,
  bookings: plan.bookingsFromOrders([{ customer_po: "BOOKED", appointment: "11/11/2026 9:00 AM MST", notes: "New Legend" }])
});
function posOf(list) { return list.map(function (g) { return g.po; }).sort().join(","); }
assert(posOf(states.awaiting.list) === "10002157898-1,BOOKED", "covered Target POs and booked pickups are awaiting pickup");
assert(posOf(states.past.list) === "3942350,SHORT", "KeHE and uncovered Target POs stay past due");
assert(!states.byPo["10002157898-2"] || states.byPo["10002157898-2"].state === "open", "a future Target wave is not awaiting pickup");
var shipOnly = plan.openDemandStates(wave, { today: "2026-11-11", stagedCases: 0, bookings: {} });
assert(posOf(shipOnly.past.list) === "10002157898-1,3942350,SHORT", "a ship window is not a booked pickup");
assert(posOf(shipOnly.awaiting.list) === "BOOKED", "New Legend pickup text is a booking even when staged cases are zero");
assert(read("app.js").indexOf("Built, awaiting pickup") >= 0, "order board names the awaiting pickup state");
assert(read("data-health.js").indexOf("Built, awaiting pickup") >= 0, "past-due view names the awaiting pickup state");

var keheNote = "On pallet since 9/25; KeHE picking up with PO 4012582 (Daniel Jones email 11/10)";
var heldPlan = plan.build({
  now: NOW,
  lines: [
    { partner: "KeHE", po: "3942350", due_date: "10/7/2026", flavor: "Cinnamon Churro", bags: 720, cases: 10, status: "Open" },
    { partner: "KeHE", po: "3942350", due_date: "10/7/2026", flavor: "Garlic Parmesan", bags: 720, cases: 10, status: "Open" },
    { partner: "KeHE", po: "4012582", due_date: "11/16/2026", flavor: "Cinnamon Churro", bags: 1080, cases: 15, status: "Open" },
    { partner: "Target", po: "T1", due_date: "11/09/2026", flavor: "Backyard BBQ", bags: 3600, cases: 50, status: "Open" }
  ],
  items: [
    { id: "BAG4-S02", category: "bag4", flavor: "Cinnamon Churro" },
    { id: "BAG4-S04", category: "bag4", flavor: "Garlic Parmesan" }
  ],
  stock: [
    { item_id: "BAG4-S02", location: "RECEIVING", qty: 100 },
    { item_id: "BAG4-S04", location: "RECEIVING", qty: 50 }
  ],
  stockBuild: [{ flavor: "Backyard BBQ", bags: 3600, on_hand: 50, bagsEach: 72, targetStaged: true }],
  stagedPos: [{ partner: "KeHE", po: "3942350", pickup_date: "2026-11-19", note: keheNote }],
  purchaseOrders: []
});
var churro = heldPlan.required.concat(heldPlan.covered).filter(function (r) { return r.flavor === "Cinnamon Churro"; })[0];
var garlic = heldPlan.required.concat(heldPlan.covered).filter(function (r) { return r.flavor === "Garlic Parmesan"; })[0];
var heldBbq = heldPlan.required.concat(heldPlan.covered).filter(function (r) { return r.flavor === "Backyard BBQ"; })[0];
assert(churro && churro.demand === 1080 && churro.onHand === 100 && churro.toProduce === 980, "a staged PO is left out of to-produce and is not added to on hand");
assert(!garlic || garlic.demand === 0, "both flavors on the staged PO leave the plan");
assert(heldBbq && heldBbq.targetStaged === 3600 && heldBbq.toProduce === 0, "Target staged stock still nets Target demand");
assert(heldPlan.headline.demand === 1080 + 3600, "headline demand keeps the unmarked PO");
assert(heldPlan.heldPOs.some(function (h) { return h.po === "3942350" && h.bags === 1440 && h.pickup === "2026-11-19"; }), "the staged PO is listed with its pickup");
assert(plan.view(heldPlan).indexOf(keheNote) >= 0, "the staged note is on the plan");
assert(!heldPlan.heldPOs.some(function (h) { return h.po === "4012582"; }), "an unmarked PO stays in the plan");
var marked = plan.openDemandStates([
  { partner: "KeHE", po: "3942350", due_date: "10/7/2026", flavor: "Cinnamon Churro", bags: 720, cases: 10, status: "Open", load: "ship 10/07/2026" },
  { partner: "KeHE", po: "4012582", due_date: "11/16/2026", flavor: "Cinnamon Churro", bags: 1080, cases: 15, status: "Open" },
  { partner: "KeHE", po: "OLD", due_date: "10/1/2026", flavor: "Ranch", bags: 72, cases: 1, status: "Open" }
], { today: "2026-11-11", stagedCases: 0, stagedPos: [{ partner: "KeHE", po: "3942350", pickup_date: "2026-11-19", note: keheNote }] });
assert(marked.past.pos === 1 && marked.past.list[0].po === "OLD", "only an unmarked past-due PO stays past due");
assert(marked.byPo["3942350"].state === "awaiting" && marked.byPo["3942350"].pickup === "2026-11-19", "a marked PO is awaiting pickup on its date");
assert(marked.byPo["4012582"].state === "open", "4012582 is not marked staged");
assert(read("app.js").indexOf("POLINES.canEditCurrent") >= 0, "Order Board uses the PO line editors");
assert(read("db.js").indexOf("POLINES.canEdit") >= 0, "the save refuses anyone who cannot edit PO lines");
assert(read("po-lines.js").indexOf('"troy.dircks@smackinsnacks.com"') >= 0 && read("po-lines.js").indexOf('"michelle.nydegger@smackinsnacks.com"') >= 0 && read("po-lines.js").indexOf('"mattb@smackinsnacks.com"') >= 0, "the same three editors remain");
var stageSql = read("supabase/migrations/20261111150000_demand_po_stage.sql");
assert(stageSql.indexOf("3942350") >= 0 && stageSql.indexOf("2026-11-19") >= 0 && stageSql.indexOf(keheNote) >= 0, "KeHE 3942350 is seeded staged");
assert(stageSql.indexOf("'4012582'") < 0, "4012582 is not stored as a staged PO");

var dtPlan = plan.build({
  now: NOW,
  lines: [
    { partner: "Dollar Tree", po: "0001527625999001", flavor: "Lemon Pepper 2.75 oz", flavor_code: "DT275-LEMONPEPPER", bags: 3200, cases: 200, status: "Open", notes: "[[PACK:dt275]] [[SPSFEED:1:850062557628]] [[dt-load-1209]]", due_date: "2/1/2027" },
    { partner: "Dollar Tree", po: "0001527625999001", flavor: "Backyard BBQ 2.75 oz", flavor_code: "DT275-BBQ", bags: 76800, cases: 4800, status: "Open", notes: "[[PACK:dt275]] [[SPSFEED:4:850062557901]] [[dt-load-1209]]", due_date: "2/1/2027" },
    { partner: "Dollar Tree", po: "0001527625999001", flavor: "Cinnamon Churro 2.75 oz", flavor_code: "DT275-CINNAMON", bags: 76800, cases: 4800, status: "Open", due_date: "2/1/2027" },
    { partner: "KeHE", po: "KLP", flavor: "Lemon Pepper", flavor_code: "S10", bags: 720, cases: 10, status: "Open", notes: "[[PACK:seed4]]", due_date: "11/19/2026" },
    { partner: "KeHE", po: "KBBQ", flavor: "Backyard BBQ", flavor_code: "S03", bags: 1440, cases: 20, status: "Open", due_date: "11/19/2026" }
  ],
  items: [
    { id: "BAG4-S10", category: "bag4", flavor: "Lemon Pepper" },
    { id: "BAG4-S03", category: "bag4", flavor: "Backyard BBQ" },
    { id: "DT275-BBQ", category: "dollartree275", flavor: "BBQ" }
  ],
  stock: [
    { item_id: "BAG4-S10", location: "RECEIVING", qty: 5000 },
    { item_id: "BAG4-S03", location: "RECEIVING", qty: 8000 },
    { item_id: "DT275-BBQ", location: "RECEIVING", qty: 7920 }
  ],
  dtFinished: [
    { sku: "DT275-BBQ", status: "ready_to_ship", cases: 10396, units: 166336 },
    { sku: "DT275-CINNAMON", status: "ready_to_ship", cases: 795, units: 12720 },
    { sku: "DT275-GARLIC", status: "ready_to_ship", cases: 9997, units: 159952 },
    { sku: "DT275-LEMONPEPPER", status: "shipped", cases: 10, units: 160 }
  ],
  purchaseOrders: []
});
var seedPack = dtPlan.packs.filter(function (p) { return p.id === "seed4"; })[0];
var ozPack = dtPlan.packs.filter(function (p) { return p.id === "dt275"; })[0];
function packRow(pack, flavor) {
  return (pack.required || []).concat(pack.covered || []).filter(function (r) { return r.flavor === flavor; })[0];
}
assert(dtPlan.headline.demand === 720 + 1440, "4 oz seed total does not include DT275 lines, got " + dtPlan.headline.demand);
assert(seedPack.headline.demand === 2160, "seed pack demand is the 4 oz lines only");
assert(ozPack && ozPack.headline.demand === 3200 + 76800 + 76800, "2.75 oz pack holds the DT275 bags");
assert(plan.bagsPerCase("dt275") === 16, "2.75 oz is 16 bags per case");
var lp4 = packRow(seedPack, "Lemon Pepper");
var bbq4 = packRow(seedPack, "Backyard BBQ");
assert(lp4 && lp4.pack === "seed4" && lp4.demand === 720 && lp4.onHand === 5000, "4 oz Lemon Pepper row is unchanged");
assert(bbq4 && bbq4.pack === "seed4" && bbq4.demand === 1440 && bbq4.onHand === 8000, "4 oz Backyard BBQ row is unchanged");
var lp275 = packRow(ozPack, "Lemon Pepper 2.75 oz");
var bbq275 = packRow(ozPack, "Backyard BBQ 2.75 oz");
var churro275 = packRow(ozPack, "Cinnamon Churro 2.75 oz");
assert(lp275 && lp275.onHand === 0 && lp275.toProduce === 3200 && lp275.cases === 200, "shipped 2.75 oz pallets are not on hand");
assert(bbq275 && bbq275.onHand === 166336 && bbq275.toProduce === 0, "2.75 oz BBQ nets against finished cases");
assert(churro275 && churro275.onHand === 12720 && churro275.toProduce === 76800 - 12720, "2.75 oz churro shortfall uses finished cases");
assert(!dtPlan.required.concat(dtPlan.covered).some(function (r) { return /2\.75/.test(r.flavor); }), "2.75 oz rows are not in the 4 oz required table");
assert(dtPlan.dollarTree.total === 7920, "older Dollar Tree stock note stays off the finished-case count");
assert(plan.view(dtPlan).indexOf("2.75 oz") >= 0 && plan.view(dtPlan).indexOf("Not included in the 4 oz seed total") >= 0, "Make Plan shows the 2.75 oz pack");

function dt850(lines) {
  return {
    Header: {
      OrderHeader: { TradingPartnerId: "DLTRALLSMACKINSU", PurchaseOrderNumber: "0001527625999001", Vendor: "19615", PurchaseOrderDate: "2026-11-13" },
      Address: [
        { AddressTypeCode: "BT", AddressName: "Greenbrier International, Inc." },
        { AddressTypeCode: "ST", AddressName: "99001 Greenbrier DC 1", AddressLocationNumber: "99001" }
      ],
      Dates: [{ Date: "2027-02-01", DateTimeQualifier: "037" }]
    },
    LineItem: lines
  };
}
function dtItem(no, qty, uom, upc, buyer, desc) {
  return {
    OrderLine: { LineSequenceNumber: String(no), OrderQty: qty, OrderQtyUOM: uom, PurchasePrice: 0.58, ConsumerPackageCode: upc, BuyerPartNumber: buyer },
    PhysicalDetails: [{ PackValue: 16 }],
    ProductOrItemDescription: [{ ProductDescription: desc }]
  };
}
var dtMapped = SPS.mapDocument(dt850([
  dtItem(1, 200, "CA", "850062557628", "437523", "LEMON PEPPER SNFLWR SD 2.75Z"),
  dtItem(2, 3200, "EA", "850062557567", "437527", "GRLC PARM"),
  dtItem(3, 200, "CA", "850062557857", "437530", "CINN CHRO"),
  dtItem(4, 200, "CA", "850062557901", "437535", "BKYRD BBQ")
]));
assert(dtMapped.partner === "Dollar Tree", "Dollar Tree partner is not the ship-to DC, got " + dtMapped.partner);
var dtState = Object.values(SPS.interpret([{ json: dt850([
  dtItem(1, 200, "CA", "850062557628", "437523", "LEMON PEPPER SNFLWR SD 2.75Z"),
  dtItem(2, 3200, "EA", "850062557567", "437527", "GRLC PARM"),
  dtItem(3, 200, "CA", "850062557857", "437530", "CINN CHRO"),
  dtItem(4, 200, "CA", "850062557901", "437535", "BKYRD BBQ")
]) }]).states)[0];
var dtRows = SPS.buildDemand(dtState, "out");
function dtByUpc(upc) { return dtRows.filter(function (r) { return r.notes.indexOf(":" + upc + "]]") >= 0; })[0]; }
var lemon = dtByUpc("850062557628");
var garlicDt = dtByUpc("850062557567");
var churroDt = dtByUpc("850062557857");
var bbqDt = dtByUpc("850062557901");
assert(lemon && lemon.partner === "Dollar Tree" && lemon.flavor === "Lemon Pepper 2.75 oz" && lemon.flavor_code === "DT275-LEMONPEPPER" && lemon.bags === 3200 && lemon.cases === 200 && lemon.notes.indexOf("[[PACK:dt275]]") === 0, "Lemon Pepper UPC is DT275 at 16 per case");
assert(garlicDt && garlicDt.flavor === "Garlic Parmesan 2.75 oz" && garlicDt.flavor_code === "DT275-GARLIC" && garlicDt.bags === 3200, "Garlic each qty stays bags");
assert(churroDt && churroDt.flavor === "Cinnamon Churro 2.75 oz" && churroDt.flavor_code === "DT275-CINNAMON" && churroDt.bags === 3200, "Cinnamon Churro UPC");
assert(bbqDt && bbqDt.flavor === "Backyard BBQ 2.75 oz" && bbqDt.flavor_code === "DT275-BBQ" && bbqDt.bags === 3200, "Backyard BBQ UPC is not the 4 oz flavor");
assert(SPS.partnerFromId("UNKNOWN", "99002 Olive Branch DC 2") === "99002 Olive Branch DC 2", "a DC name alone is not Dollar Tree");
assert(SPS.partnerFromId("X", "99005 Savannah DC 5", { vendor: "19615" }) === "Dollar Tree", "vendor 19615 is Dollar Tree");
assert(SPS.partnerFromId("X", "Greenbrier DC 1", { addresses: [{ AddressTypeCode: "ST", AddressName: "Greenbrier DC 1" }, { AddressTypeCode: "BT", AddressName: "Greenbrier International, Inc." }] }) === "Dollar Tree", "bill-to Greenbrier International is Dollar Tree");
var buyerOnly = SPS.buildDemand({ partner: "Dollar Tree", po: "P", orderLines: [{ lineNo: "1", qty: 10, uom: "CA", upc: "", buyerItem: "437523", description: "LEMON PEPPER" }] }, "out")[0];
assert(buyerOnly.flavor_code === "DT275-LEMONPEPPER" && buyerOnly.bags === 160, "DT SKU 437523 maps without the UPC");
var seedStill = SPS.buildDemand({ partner: "KeHE", po: "P", orderLines: [{ lineNo: "1", qty: 2, uom: "CA", upc: "850047865984", description: "6/12 4 oz Cheddar Jalapeno" }] }, "out")[0];
assert(seedStill.flavor === "Cheddar Jalapeno" && seedStill.bags === 144 && seedStill.notes.indexOf("[[PACK:seed4]]") === 0, "a 4 oz UPC stays 72 bags");
var manualId = "9f0c7525-9903-545a-8376-3a2dacfe5580";
var reused = SPS.reuseDemandIds(dtRows, [
  { id: manualId, status: "Open", notes: "[[PACK:dt275]] [[SPSFEED:line:850062557628]] [[dt-load-1209]]" },
  { id: "closed-1", status: "Complete", notes: "[[SPSFEED:2:850062557567]] [[dt-load-1209]]" },
  { id: "other", status: "Open", notes: "[[SPSFEED:9:850099999999]]" }
]);
assert(reused[lemon._key] === manualId, "a later 850 reuses the hand-loaded line id for that UPC");
assert(!reused[garlicDt._key], "a Complete line is not reopened");
var orderKeeper = SPS.pickExistingOrder([
  { id: "a", entered_by: "SPS Sync", notes: "[[SPS]]\nLoaded [[dt-load-1209]]\n[[/SPS]]" },
  { id: "b", entered_by: "someone", notes: "manual" }
]);
assert(orderKeeper && orderKeeper.id === "a", "the dt-load order is the keeper");
var feedWins = SPS.pickExistingOrder([
  { id: "a", entered_by: "SPS Sync", notes: "[[dt-load-1209]]" },
  { id: "b", entered_by: "SPS Feed", notes: "[[SPS]]\nvendor 19615" }
]);
assert(feedWins && feedWins.id === "b", "an SPS Feed order wins over the hand load");
assert(read("supabase/functions/sps-sync/index.js").indexOf("reuseDemandIds") >= 0 && read("supabase/functions/sps-sync/index.js").indexOf("pickExistingOrder") >= 0, "sps-sync uses the same match");
assert(read("db.js").indexOf("dollar_tree_finished_goods") >= 0 && read("db.js").indexOf("dtFinished") >= 0, "Make Plan can read finished 2.75 oz cases");

var laNote732 = "Ship by 12/21/2026. REVISED 12/7: 4,800 cs (1,600 each BBQ/Garlic Parm/Churro) 16/2.75oz (76,800 bags) BB 8/1/2027. [[mirror-1208]]";
var laNote915 = "Ship by 12/21/2026. NEW PO 12/7: 1,200 cs (400 each BBQ/Garlic Parm/Churro) 16/2.75oz (19,200 bags) BB 8/1/2027. [[mirror-1208]]";
var laNote733 = "Ship by 12/21/2026. 82 cs (5,904 bags) 4 oz. [[mirror-1208]]";
var laOrders = [
  { customer: "LA Foods", customer_po: "113732", status: "Open", notes: laNote732 },
  { customer: "LA Foods", customer_po: "113915", status: "Open", notes: laNote915 },
  { customer: "LA Foods", customer_po: "113733", status: "Open", notes: laNote733 }
];
var laPlan = plan.build({
  now: NOW,
  lines: [
    { partner: "KeHE", po: "KLP", flavor: "Lemon Pepper", flavor_code: "S10", bags: 720, cases: 10, status: "Open", notes: "[[PACK:seed4]]", due_date: "11/19/2026" }
  ],
  orders: laOrders,
  dtFinished: [
    { sku: "DT275-BBQ", status: "ready_to_ship", units: 166336 },
    { sku: "DT275-GARLIC", status: "ready_to_ship", units: 159952 },
    { sku: "DT275-CINNAMON", status: "ready_to_ship", units: 12720 }
  ],
  purchaseOrders: []
});
var laOz = laPlan.packs.filter(function (p) { return p.id === "dt275"; })[0];
function laRow(flavor) {
  return (laOz.required || []).concat(laOz.covered || []).filter(function (r) { return r.flavor === flavor; })[0];
}
assert(laPlan.headline.demand === 720, "LA Foods 2.75 oz stays out of the 4 oz seed total, got " + laPlan.headline.demand);
assert(laOz.headline.demand === 96000, "open LA Foods 2.75 oz is 2,000 cases per flavor, got " + laOz.headline.demand);
assert(laRow("Backyard BBQ 2.75 oz").demand === 32000 && laRow("Backyard BBQ 2.75 oz").onHand === 166336 && laRow("Backyard BBQ 2.75 oz").toProduce === 0, "LA BBQ nets against finished cases");
assert(laRow("Garlic Parmesan 2.75 oz").demand === 32000 && laRow("Garlic Parmesan 2.75 oz").onHand === 159952, "LA garlic");
assert(laRow("Cinnamon Churro 2.75 oz").demand === 32000 && laRow("Cinnamon Churro 2.75 oz").onHand === 12720 && laRow("Cinnamon Churro 2.75 oz").toProduce === 19280, "LA churro shortfall");
assert(!laRow("Lemon Pepper 2.75 oz"), "LA Foods notes do not invent a lemon pepper line");
assert(!laPlan.required.concat(laPlan.covered).some(function (r) { return r.flavor === "Lemon Pepper" && r.demand !== 720; }), "the 4 oz LA Foods PO is not added as seed demand");
var shipped = plan.build({
  now: NOW,
  lines: [],
  orders: [
    { customer: "LA Foods", customer_po: "113732", status: "Complete", notes: laNote732 },
    { customer: "LA Foods", customer_po: "113915", status: "Shipped", notes: laNote915 },
    { customer: "LA Foods", customer_po: "113733", status: "Open", notes: laNote733 }
  ],
  dtFinished: [{ sku: "DT275-BBQ", status: "ready_to_ship", units: 166336 }],
  purchaseOrders: []
});
var shippedOz = shipped.packs.filter(function (p) { return p.id === "dt275"; })[0];
assert(shippedOz.headline.demand === 0 && shipped.headline.demand === 0, "complete and shipped LA Foods orders leave the plan");
var fulfilled = plan.build({
  now: NOW, lines: [], purchaseOrders: [],
  orders: [{ customer: "LA Foods", customer_po: "113732", status: "Fulfilled", notes: laNote732 }]
});
assert(fulfilled.packs.filter(function (p) { return p.id === "dt275"; })[0].headline.demand === 0, "fulfilled leaves the plan");
var stillOpen = plan.build({
  now: new Date("2026-12-22T18:00:00Z"),
  lines: [], purchaseOrders: [],
  orders: [{ customer: "LA Foods", customer_po: "113732", status: "Open", notes: laNote732 }]
});
assert(stillOpen.packs.filter(function (p) { return p.id === "dt275"; })[0].headline.demand === 76800, "a past ship-by date does not drop an open LA Foods order");
var doubled = plan.build({
  now: NOW, purchaseOrders: [],
  lines: [{ partner: "LA Foods", po: "113732", flavor: "Backyard BBQ 2.75 oz", flavor_code: "DT275-BBQ", bags: 25600, cases: 1600, status: "Open", notes: "[[PACK:dt275]]", due_date: "12/21/2026" }],
  orders: [{ customer: "LA Foods", customer_po: "113732", status: "Open", notes: laNote732 }]
});
var doubledBbq = doubled.packs.filter(function (p) { return p.id === "dt275"; })[0];
var doubledRow = (doubledBbq.required || []).concat(doubledBbq.covered || []).filter(function (r) { return r.flavor === "Backyard BBQ 2.75 oz"; })[0];
assert(doubledRow.demand === 25600, "an existing LA Foods demand line is not added again from the order note");
assert(read("demand-autoclose.js").indexOf("No database writes") >= 0 && read("demand-autoclose.js").indexOf(".update(") < 0, "demand autoclose does not close orders");
assert(read("supabase/functions/sps-sync/index.js").indexOf("entered_by=like.SPS%20UI*") >= 0, "sps-sync only closes SPS UI orders");
assert(read("db.js").indexOf('o.entered_by === "SPS Sync"') >= 0, "SPS order reconcile leaves non-SPS orders alone");

if (failed) {
  console.error(failed + " failed");
  process.exit(1);
}
console.log("make plan ok");
