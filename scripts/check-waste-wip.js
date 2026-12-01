#!/usr/bin/env node
/* Waste log and WIP snapshot (waste-wip.js). No network. No live rows. */
"use strict";

var fs = require("fs");
var path = require("path");
var api = require("../waste-wip.js");

var root = path.resolve(__dirname, "..");
var fail = [];
function eq(cond, msg) { if (!cond) fail.push(msg); }
function read(rel) { return fs.readFileSync(path.join(root, rel), "utf8"); }

// Lists match the database checks.
var sql = read("supabase/migrations/20261201170000_waste_log_wip_snapshot.sql");
api.WASTE_TYPES.forEach(function (t) { eq(sql.indexOf("'" + t + "'") > 0, "waste type in SQL: " + t); });
api.REASONS.forEach(function (t) { eq(sql.indexOf("'" + t + "'") > 0, "reason in SQL: " + t); });
api.STAGES.forEach(function (t) { eq(sql.indexOf("'" + t + "'") > 0, "stage in SQL: " + t); });
var sql2 = read("supabase/migrations/20261201190000_waste_log_entries.sql");
eq(sql2.indexOf("drop constraint if exists waste_log_natural") > 0, "v331 drops the waste natural key (repeat entries add rows)");
eq(sql2.indexOf("waste_type in ('seed', 'seasoning', 'film', 'none') and unit = 'lb'") > 0 && sql2.indexOf("waste_type = 'finished_bags' and unit = 'bags'") > 0, "v331 unit lock in SQL");
eq(sql2.indexOf("waste_log_one_none") > 0 && sql2.indexOf("WASTE_EXISTS") > 0, "v331 none guard in SQL");
var sql3 = read("supabase/migrations/20261201210000_waste_log_permanent.sql");
eq(/waste_log_no_delete/.test(sql3) && /before delete on public\.waste_log/i.test(sql3) && /WASTE_PERMANENT/.test(sql3), "v332 DB trigger blocks DELETE");
eq(/waste_log_no_truncate/.test(sql3) && /before truncate on public\.waste_log/i.test(sql3), "v332 DB trigger blocks TRUNCATE");
eq(/revoke delete, truncate on public\.waste_log/i.test(sql3) && !/for delete/i.test(sql3) && !/for all/i.test(sql3), "v332 no delete policy or grant");
eq(/voided_at/.test(sql3) && /voided_by/.test(sql3) && /void_reason/.test(sql3) && /waste_log_void_chk/.test(sql3) && /WASTE_VOIDED/.test(sql3), "v332 void columns, check and frozen voided rows");
eq(sql3.indexOf("waste_type in ('finished_bags', 'film')") > 0 || sql3.indexOf("'film'") > 0 && /film[^;]*bags/i.test(sql3), "v332 film unit is bags in SQL");
eq(!/delete from public\.waste_log/i.test(sql3), "v332 none guard voids, never deletes");
eq(sql.indexOf("unique (snap_date, flavor_code, bag_size, stage, location)") > 0, "wip natural key");
var js = read("waste-wip.js");
eq(js.indexOf("insertOnly: true, allowVoid: true") > 0, "waste saves insert new rows; author can void");
eq(/function isMine\(r\)/.test(js) && js.indexOf("isMine(r) ?") > 0, "void button only on own rows");
eq(js.indexOf('conflict: "snap_date,flavor_code,bag_size,stage,location"') > 0, "wip upsert key matches SQL");
eq(!/setInterval/.test(js), "no setInterval");
eq((js.match(/\.delete\(/g) || []).length === 0, "no delete call anywhere (rows are permanent)");
eq(js.indexOf("voidRow") > 0 && js.indexOf("void_reason: why") > 0 && js.indexOf("exportCsv") > 0, "void with reason and CSV export");

// Zero row.
var z = api.wasteRow({ log_date: "2026-12-01", shift: "2", line: "Mixer 1", no_waste: true, quantity: "9", entered_by: "Lead" });
eq(z.ok && z.row.quantity === 0 && z.row.waste_type === "none" && z.row.reason === "none", "no waste saves a 0 row");
// Waste above 0 needs type and reason.
eq(api.wasteRow({ log_date: "2026-12-01", shift: "1", line: "L", quantity: "3", reason: "spill", entered_by: "x" }).msg === "needType", "type needed");
eq(api.wasteRow({ log_date: "2026-12-01", shift: "1", line: "L", quantity: "3", waste_type: "film", entered_by: "x" }).msg === "needReason", "reason needed");
eq(api.wasteRow({ log_date: "2026-12-01", shift: "1", line: "L", quantity: "3", waste_type: "film", reason: "other", entered_by: "x" }).msg === "needNote", "Other needs a note");
eq(api.wasteRow({ log_date: "2026-12-01", shift: "1", line: "", quantity: "3", waste_type: "film", reason: "spill", entered_by: "x" }).msg === "needLine", "line needed");
eq(api.wasteRow({ log_date: "2026-12-01", shift: "1", line: "L", quantity: "-1", waste_type: "film", reason: "spill", entered_by: "x" }).msg === "needQty", "negative refused");
eq(api.wasteRow({ log_date: "2026-12-01", shift: "1", line: "L", quantity: "2", waste_type: "film", reason: "spill", entered_by: "" }).msg === "needBy", "name needed");
var w = api.wasteRow({ log_date: "2026-12-01", shift: "3", line: "4oz - Machine 41", flavor_code: "S03", bag_size: "4 oz", quantity: "2.5", waste_type: "film", reason: "seal_film_defect", entered_by: "x" });
eq(w.ok && w.row.quantity === 2.5 && w.row.shift === 3 && w.row.unit === "bags", "film waste row (bags)");
// WIP.
var s = api.wipRow({ snap_date: "2026-12-01", flavor_code: "S01", stage: "bagged_not_cased", quantity: "120", location: "P-Mac", entered_by: "Sup" });
eq(s.ok && s.row.unit === "bags", "bagged defaults to bags");
eq(api.wipRow({ snap_date: "2026-12-01", flavor_code: "", stage: "bagged_not_cased", quantity: "1", location: "P", entered_by: "S" }).msg === "needFlavor", "WIP flavor needed");
eq(api.wipRow({ snap_date: "2026-12-01", flavor_code: "S01", stage: "x", quantity: "1", location: "P", entered_by: "S" }).msg === "needStage", "WIP stage needed");
eq(api.wipRow({ snap_date: "2026-12-01", flavor_code: "S01", stage: "seasoned_bulk", quantity: "1", location: "", entered_by: "S" }).msg === "needLoc", "WIP location needed");
eq(api.wipRow({ snap_date: "2026-12-01", flavor_code: "S01", stage: "seasoned_bulk", quantity: "0", location: "Mixing", entered_by: "S" }).ok, "WIP zero allowed");

// Wiring.
var html = read("index.html");
eq(html.indexOf('src="waste-wip.js?b=3"') > html.indexOf('src="dt-finished.js'), "index.html loads waste-wip.js");
var sw = read("service-worker.js");
eq(sw.indexOf('"./waste-wip.js"') > 0, "service worker caches waste-wip.js");
// Unit lock.
eq(api.TYPE_UNIT.seed === "lb" && api.TYPE_UNIT.seasoning === "lb" && api.TYPE_UNIT.film === "bags" && api.TYPE_UNIT.finished_bags === "bags", "unit per type");
var fb = api.wasteRow({ log_date: "2026-12-01", shift: "1", line: "L", quantity: "40", unit: "cases", waste_type: "finished_bags", reason: "qa_reject", entered_by: "x" });
eq(fb.ok && fb.row.unit === "bags", "finished bags locked to bags");
var fl = api.wasteRow({ log_date: "2026-12-01", shift: "1", line: "L", quantity: "4", unit: "ft", waste_type: "film", reason: "spill", entered_by: "x" });
eq(fl.ok && fl.row.unit === "bags", "film locked to bags");
eq(z.row.unit === "lb", "zero row is 0 lb");
["en", "es", "pt"].forEach(function (l) { ["del", "voidPrompt", "voidedMsg", "voidNeed", "exportCsv", "notMine", "wasteExists", "noneExists", "unitFixed", "voidedFrozen", "permanent"].forEach(function (k) { eq(api.TXT[l][k], "text " + l + "." + k); }); });
var dh = read("dept-homes.js");
eq(dh.indexOf("TOOLS.wastelog") > 0 && dh.indexOf("TOOLS.wipsnap") > 0, "tools defined");
eq(dh.indexOf('"today: pmac fglots | shiftend: wastelog | more: produce"') > 0, "P-Mac tab End of shift group: waste log only (WIP held)");
var shx = read("simple-home.js");
eq(!/jobs: \[[^\]]*"wipsnap"/.test(shx), "no Home job opens WIP snapshot");
eq(dh.indexOf('fn === "wastelog" && window.WASTELOG') > 0 && dh.indexOf('fn === "wipsnap" && window.WIPSNAP') > 0, "tools open the module");
eq(dh.indexOf('wrapFn(window.WASTELOG, "open"') > 0 && dh.indexOf('wrapFn(window.WIPSNAP, "open"') > 0, "Back trail");
var gate = read("supabase/functions/os-viewer/gate.js");
eq(gate.indexOf('"waste_log"') > 0 && gate.indexOf('"wip_snapshot"') > 0, "os-viewer allowlist lists both tables");

if (fail.length) {
  fail.forEach(function (m) { console.error("FAIL: " + m); });
  console.error(fail.length + " waste-wip check(s) failed");
  process.exit(1);
}
console.log("waste-wip ok");
