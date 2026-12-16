#!/usr/bin/env node
/* E-Commerce Daily Report wording, totals, and no-scan batch plan.
   No network. Does not write the live database. */
"use strict";

var fs = require("fs");
var path = require("path");

var root = path.resolve(__dirname, "..");
var fail = [];
function eq(cond, msg) { if (!cond) fail.push(msg); }
function read(rel) { return fs.readFileSync(path.join(root, rel), "utf8"); }

var API = require(path.join(root, "fulfillment-daily-entry.js"));
var src = read("fulfillment-daily-entry.js");
var html = read("index.html");
var sw = read("service-worker.js");
var db = read("db.js");
var sql = read("supabase/migrations/20261216200000_fulfillment_daily_entry.sql");

eq(src.indexOf("setInterval") < 0, "no timer");
eq(src.indexOf("SMK_BUSY") >= 0, "editing lock");
eq(html.indexOf('src="fulfillment-daily-entry.js?b=2"') >= 0, "script tag");
eq(html.indexOf('src="fulfillment-daily-entry.js?b=2"') > html.indexOf('src="app.js?b='), "loads after app");
eq(src.indexOf("Las mismas palabras") < 0, "formula hint is gone");
eq(src.indexOf("Etiquetas procesadas hoy") >= 0 && src.indexOf("¿Qué no salió hoy?") >= 0, "spanish labels");
eq(src.indexOf("Fecha estimada de envío") >= 0 && src.indexOf("Conteo de Lenny (paquetes en el edificio)") >= 0, "spanish ship and lenny");
eq(src.indexOf("Tarimas enviadas") >= 0 && src.indexOf("Falta producto") >= 0, "spanish pallets and reason");
var noscan = read("ecom-noscan.js");
eq(noscan.indexOf(">No-scan labels<") < 0 && noscan.indexOf('tx("title")') >= 0, "no-scan nav follows the language");
eq(sw.indexOf('"./fulfillment-daily-entry.js"') >= 0, "service worker caches the module");
eq(db.indexOf("labels_start: fdNum") >= 0 && db.indexOf("pending_batches: fdJson") >= 0, "cache keeps the new columns when they exist");
eq(db.indexOf("saveFulfillmentDaily") >= 0 && db.indexOf('notes: rec.notes || ""') >= 0, "existing notes save stays");
eq(sql.indexOf("add column if not exists labels_start") >= 0, "migration adds labels_start");
eq(sql.indexOf("add column if not exists floor_reason") >= 0 && sql.indexOf("add column if not exists floor_expected_ship") >= 0, "migration adds no-scan columns");
eq(sql.indexOf("grant update (floor_reason, floor_expected_ship)") >= 0, "authenticated can update the new floor columns");
eq(sql.indexOf("anon can touch floor reason columns") >= 0, "migration refuses anon on floor reason");
eq(!/add column if not exists [a-z_]+ (integer|jsonb|text|date) not null/i.test(sql), "new columns stay nullable");

var DEC14 = [
  "E-Commerce Daily Report",
  "Starting labels: 166",
  "New labels received: 689",
  "Total labels: 855",
  "Labels processed: 502",
  "Labels remaining: 353",
  "Employees: 3",
  "Pallets shipped: 2 G / 3 DHL / 1 UPS",
  "Pending Labels",
  "12-Day Calendar: 24",
  "24-Day Calendar: 62",
  "Total: 86",
  "Summary: The team processed 502 labels with 3 employees. There are 353 labels remaining, including 86 calendar labels pending."
].join("\n\n");

var entry = API.blankEntry();
entry.start = 166;
entry.received = 689;
entry.processed = 502;
entry.employees = 3;
entry.pallets.G = 2;
entry.pallets.DHL = 3;
entry.pallets.UPS = 1;
entry.cal12 = 24;
entry.cal24 = 62;
eq(API.formulaLeft(entry) === 353, "left is start + received - processed");
eq(API.calendarTotal(entry) === 86, "calendar total");
eq(API.composeReport(entry) === DEC14, "Dec 14 wording\n" + API.composeReport(entry));
eq(API.roundTrip(DEC14) === DEC14, "Dec 14 notes round-trip back into the boxes");

var prose = "E-Commerce Daily Operations Report\n\nWe started the day with 752 pending labels.";
eq(API.parseReport(prose) === null, "older prose is not parsed into boxes");
eq(API.notesForSave(API.blankEntry(), prose, true, false) === prose, "saving without the boxes keeps the old notes");

entry.palletLabels.DHL = 40;
entry.palletLabels.UPS = 12;
entry.building = 14;
entry.pending = [{ batch: "107845", qty: 2, reason: "shortage", flavor: "", note: "", expected_ship: "2026-12-18" }];
var full = API.composeReport(entry);
eq(full.indexOf("Pallet labels: 40 DHL / 12 UPS") >= 0, "optional pallet labels");
eq(full.indexOf("Packages in building: 14") >= 0, "Lenny count");
eq(full.indexOf("Pending Labels (On Hold)") >= 0, "on hold heading");
eq(full.indexOf("Pending: Batch 107845, 2 labels. On hold due to a shortage of the required product. Expected ship 12/18/2026.") >= 0, "batch line uses his shortage words");
eq(API.roundTrip(full) === full, "full report round-trips\n" + API.roundTrip(full));

var flavor = API.blankEntry();
flavor.pending = [{ batch: "", qty: 2, reason: "out", flavor: "Sweet Thai Chili", note: "(8 bags)", expected_ship: "" }];
eq(API.pendingLine(flavor.pending[0]) === "Pending: 2 Sweet Thai Chili labels (8 bags)", "his pending flavor line");
eq(API.batchUpdates(flavor.pending).length === 0, "no batch means no no-scan write");

var held = API.blankEntry();
held.processed = 644;
held.employees = 3;
held.leftTouched = true;
held.left = 627;
held.start = 890;
held.received = 381;
eq(API.composeReport(held).indexOf("Summary: The team processed 644 labels with 3 employees, leaving 627 labels pending.") >= 0, "summary without calendars");

var one = API.blankEntry();
one.processed = 10;
one.employees = 1;
one.start = 10;
eq(API.composeReport(one).indexOf("with 1 employee,") >= 0, "one employee");

eq(API.previousLeft([
  { fdate: "2026-12-11", labels_left: 166, notes: "Labels remaining: 1" },
  { fdate: "2026-12-14", notes: "Labels remaining: 353" }
], "2026-12-16") === 353, "start prefill uses the previous day's Labels remaining");
eq(API.previousLeft([{ fdate: "2026-12-14", labels_left: 10, notes: "Labels remaining: 353" }], "2026-12-16") === 10, "saved left wins over the notes");
eq(API.leftFromNotes("leaving 627 labels remaining.") === 627, "older remaining sentence");

var override = API.blankEntry();
override.start = 10;
override.received = 5;
override.processed = 3;
override.leftTouched = true;
override.left = 7;
eq(API.shownLeft(override) === 7, "edited left is kept");
var cols = API.columnPayload(override);
eq(cols.labels_left === 7 && cols.labels_start === 10, "column payload keeps the edited left");
var back = API.fromColumns(cols);
eq(API.shownLeft(back) === 7, "reloaded left stays edited");
eq(API.columnPayload(API.blankEntry()).pallets === null, "empty pallets stay null");

eq(API.palletLine({ G: 2, DHL: 3, UPS: 1, USPS: null, Other: 0 }) === "2 G / 3 DHL / 1 UPS", "carrier order, zeros omitted");
eq(API.flavorName({ name: "Bags 4oz - Sweet Thai Chili" }) === "Sweet Thai Chili", "flavor name from items");
eq(API.flavorName({ name: "Bags 1.5oz - Banana Pie (e-Commerce)" }) === "Banana Pie", "flavor drops the size and channel");

var batch = [{ batch: "107845", qty: 2, reason: "shortage", flavor: "", note: "", expected_ship: "2026-12-18" }];
var updates = API.batchUpdates(batch);
eq(updates.length === 1 && updates[0].batch === "107845" && updates[0].floor_reason === "On hold due to a shortage of the required product" && updates[0].floor_expected_ship === "2026-12-18", "batch reason payload");
eq(API.planNoscan(null, batch).signedOut === true && API.planNoscan(null, batch).updates.length === 0, "signed out does not write no-scan");
eq(API.planNoscan({ user: { id: "x", is_anonymous: true } }, batch).signedOut === true, "anon user does not write no-scan");
eq(API.planNoscan({ user: { role: "anon", id: "y" } }, batch).signedOut === true, "anon role does not write no-scan");
var ok = API.planNoscan({ user: { id: "u", email: "fulfillment@smackinsnacks.com" } }, batch);
eq(ok.signedOut === false && ok.updates.length === 1, "signed-in user plans one batch update");
eq(API.planNoscan({ user: { id: "u", email: "fulfillment@smackinsnacks.com" } }, flavor.pending).updates.length === 0, "no batch, no update");
eq(API.columnMissing({ message: "Could not find the 'labels_start' column of 'fulfillment_daily' in the schema cache" }) === true, "missing column is detected");
eq(API.columnMissing({ code: "PGRST204" }) === true, "schema cache code");
eq(API.columnMissing({ message: "permission denied" }) === false, "other errors are not a missing column");

var reasonsEs = {
  shortage: "Falta producto",
  out: "Sabor agotado",
  address: "Problema de dirección",
  cancelled: "Cancelada / etiqueta anulada",
  pickup: "Esperando recolección",
  calendar: "Calendario pendiente",
  reprint: "Reimpresión",
  other: "Otro"
};
Object.keys(reasonsEs).forEach(function (id) {
  eq(API.reasonLabel(id, "es") === reasonsEs[id], "es reason " + id);
  eq(API.reasonLabel(id, "en") === API.reasonText({ reason: id, flavor: "", note: "", calendar: "" }), "en reason stays Jesus's words " + id);
});

var calRows = API.blankEntry();
calRows.start = 166;
calRows.received = 689;
calRows.processed = 502;
calRows.employees = 3;
calRows.pallets.G = 2;
calRows.pallets.DHL = 3;
calRows.pallets.UPS = 1;
calRows.pending = [
  { batch: "", qty: 24, reason: "calendar", calendar: "12-Day", flavor: "", note: "", expected_ship: "" },
  { batch: "", qty: 62, reason: "calendar", calendar: "24-Day", flavor: "", note: "", expected_ship: "" }
];
eq(API.composeReport(calRows) === DEC14, "calendar rows use his calendar wording\n" + API.composeReport(calRows));
eq(API.composeReport(calRows).indexOf("Pending Labels (On Hold)") < 0, "calendar rows are not hold lines");
var calPayload = API.columnPayload(calRows);
eq(calPayload.calendar_pending["12-Day Calendar"] === 24 && calPayload.calendar_pending["24-Day Calendar"] === 62 && calPayload.calendar_pending.total === 86, "calendar_pending comes from the rows");

var oldDay = API.fromColumns({
  labels_start: 166,
  labels_received: 689,
  labels_processed: 502,
  labels_left: 353,
  employees: 3,
  pallets: { G: 2, DHL: 3, UPS: 1 },
  calendar_pending: { "12-Day Calendar": 24, "24-Day Calendar": 62, "Calendar Mix": null, total: 86 },
  pending_batches: [{ batch: "107845", qty: 2, reason: "shortage", flavor: "", note: "", expected_ship: "2026-12-18" }],
  in_building_count: 14
});
eq(oldDay.pending.filter(function (p) { return p.reason === "calendar" && p.calendar === "12-Day" && p.qty === 24; }).length === 1, "old calendar_pending becomes a 12-Day row");
eq(oldDay.pending.filter(function (p) { return p.reason === "calendar" && p.calendar === "24-Day" && p.qty === 62; }).length === 1, "old calendar_pending becomes a 24-Day row");
eq(oldDay.pending.filter(function (p) { return p.batch === "107845" && p.reason === "shortage"; }).length === 1, "old hold row stays");
var oldText = API.composeReport(oldDay);
eq(oldText.indexOf("12-Day Calendar: 24") >= 0 && oldText.indexOf("24-Day Calendar: 62") >= 0 && oldText.indexOf("Pending: Batch 107845") >= 0, "old day still composes");
var reloaded = API.fromColumns(API.columnPayload(oldDay));
eq(reloaded.pending.filter(function (p) { return p.reason === "calendar"; }).length === 2, "saving the rows does not duplicate calendars");
eq(API.composeReport(reloaded) === oldText, "reloaded old day matches");

var withNote = API.notesForSave(entry, "Called out at 2.", false, true);
eq(withNote.indexOf("Notes:\nCalled out at 2.") >= 0 && withNote.indexOf("E-Commerce Daily Report") === 0, "optional notes stay under the report");

if (fail.length) {
  console.error(fail.join("\n"));
  process.exit(1);
}
console.log("ok fulfillment daily entry");
