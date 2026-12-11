#!/usr/bin/env node
/* COA to release worklist. No network. Does not leave rows anywhere. */
"use strict";

var fs = require("fs");
var path = require("path");
var vm = require("vm");
var assert = require("assert/strict");

var file = path.join(__dirname, "..", "worklists.js");
var src = fs.readFileSync(file, "utf8");
var c = { console: console };
c.window = c;
vm.createContext(c);
vm.runInContext(src, c);
var api = c.WORKLISTS;
assert.ok(api && api.coaReleaseRows && api.commitCoaRelease && api.copyReleaseToStock, "coa release helpers are testable");

var n = 0;
function eq(actual, expected, msg) {
  assert.equal(actual, expected, msg);
  n++;
}
function ok(cond, msg) {
  assert.ok(cond, msg);
  n++;
}

var recv = [
  { id: "r-yes", recv_date: "2026-10-29", supplier: "Spice Co", item_id: "SEAS-S06", contents: "Cracked Pepper", lot: "LOT #  J1926", coa_received: "yes", coa_released_at: null },
  { id: "r-yes-only", recv_date: "2026-11-02", supplier: "Spice Co", item_id: "SEAS-S03", contents: "BBQ", lot: "# 6263", coa_received: "yes", coa_released_at: null },
  { id: "r-rel", recv_date: "2026-10-01", supplier: "Spice Co", item_id: "SEAS-S07", contents: "Dill", lot: "# 6281", coa_received: "yes", coa_released_at: "2026-10-02T16:00:00Z", coa_released_by: "Brittney" },
  { id: "r-file", recv_date: "2026-11-01", supplier: "Seed Co", item_id: "SEED-1", contents: "Sunflower", lot: "S-9", coa_received: "", coa_released_at: null },
  { id: "r-late", recv_date: "2026-11-05", supplier: "Malto", item_id: "MALTO", contents: "Maltodextrin", lot: "M-1", coa_received: "no", coa_released_at: null },
  { id: "r-no", recv_date: "2026-11-06", supplier: "Seed Co", item_id: "SEED-2", contents: "Pumpkin", lot: "S-2", coa_received: "no", coa_released_at: null },
  { id: "r-other", recv_date: "2026-11-03", supplier: "Spice Co", item_id: "SEAS-PEP", contents: "Pepper", lot: "J1926", coa_received: "", coa_released_at: null },
  { id: "r-blank", recv_date: "2026-11-04", supplier: "Box", item_id: "BOX", contents: "Box", lot: "B-1", coa_received: "", coa_released_at: null }
];
var docs = [
  { id: "d1", lot: "LOT #  J1926", item_id: "SEAS-S06", receiving_log_id: "r-yes", file_name: "COA-pepper.pdf" },
  { id: "d2", lot: "S-9", item_id: "SEED-1", receiving_log_id: "r-file", file_name: "COA-seed.pdf" },
  { id: "d3", lot: "J1926", item_id: "SEAS-S06", receiving_log_id: "nope", file_name: "other-item.pdf" },
  { id: "d4", lot: "M-1", item_id: "MALTO", receiving_log_id: "r-late", file_name: "COA-malto.pdf" }
];

var list = api.coaReleaseRows(recv, docs);
eq(list.map(function (r) { return r.id; }).join(","), "r-yes,r-file,r-yes-only,r-late", "lots with a COA and no release");
ok(!list.some(function (r) { return r.id === "r-rel" || r.id === "r-no" || r.id === "r-other" || r.id === "r-blank"; }), "released, missing, and the other item's shared lot stay off the list");
eq(api.coaReleaseRows([{ id: "dup-old", recv_date: "2026-10-01", item_id: "SEAS-S06", lot: "J1926", coa_received: "yes" }, { id: "dup-new", recv_date: "2026-10-20", item_id: "SEAS-S06", lot: "J1926", coa_received: "yes" }], []).length, 1, "one row per item and lot");

var items = [{ id: "SEAS-S06", code: "CODE-S06", name: "Cracked Pepper" }];
var stock = [
  { item_id: "SEAS-S06", location: "ST-01", lot: "LOT #  J1926", qty: 40, coa_received: "yes", coa_released_at: null },
  { item_id: "SEAS-S06", location: "ST-02", lot: "lot#j1926", qty: 10, coa_received: "yes", coa_released_at: null },
  { item_id: "CODE-S06", location: "WIP", lot: "LOT #  J1926", qty: 2, coa_received: "", coa_released_at: null },
  { item_id: "SEAS-S03", location: "ST-01", lot: "# 6263", qty: 5, coa_received: "yes", coa_released_at: null },
  { item_id: "SEAS-PEP", location: "ST-03", lot: "J1926", qty: 8, coa_received: "", coa_released_at: null }
];
var keys = api.releaseKeys(list, items);
ok(api.stockLacksRelease(stock[0], keys) && api.stockLacksRelease(stock[2], keys), "matching stock rows lack release");
ok(!api.stockLacksRelease(stock[4], keys), "a different item on the same lot is not badged from this COA");
eq(api.usageAllowed(stock[0]), true, "unreleased stock can still be used");

var calls = [];
function releaseRawCoa(opts) {
  calls.push(opts);
  return Promise.resolve({ ok: true, kept: "yes" });
}
var at = "2026-12-11T18:00:00.000Z";
var row = list[0];

api.commitCoaRelease({ name: "   ", confirm: true, row: row, at: at, stock: stock, items: items, releaseRawCoa: releaseRawCoa }).then(function (denied) {
  eq(denied.reason, "name", "a blank name does not release");
  eq(calls.length, 0, "release function is not called without a name");
  return api.commitCoaRelease({ name: "Monica Smith", confirm: false, row: row, at: at, stock: stock, items: items, releaseRawCoa: releaseRawCoa });
}).then(function (armed) {
  eq(armed.reason, "confirm", "the first tap asks for a confirm tap");
  eq(calls.length, 0, "confirm tap is required before the release function runs");
  eq(stock[0].coa_released_at, null, "stock is unchanged before confirm");
  return api.commitCoaRelease({ name: " Monica Smith ", confirm: true, row: row, at: at, stock: stock, items: items, releaseRawCoa: releaseRawCoa });
}).then(function (saved) {
  eq(saved.ok, true, "typed name plus confirm releases");
  eq(saved.blocksUse, false, "release does not block use");
  eq(calls.length, 1, "one call to the existing release function");
  eq(calls[0].itemId, "SEAS-S06", "release item");
  eq(calls[0].lot, "LOT #  J1926", "release lot");
  eq(calls[0].recvId, "r-yes", "release receipt");
  eq(calls[0].by, "Monica Smith", "release name");
  eq(calls[0].at, at, "release time is passed through");
  eq(saved.copied, 3, "both locations and the code alias are copied");
  eq(stock[0].coa_released_by, "Monica Smith", "stock location one records who released");
  eq(stock[0].coa_released_at, at, "stock location one records when");
  eq(stock[1].coa_released_by, "Monica Smith", "the other location of the same lot is copied");
  eq(stock[1].qty, 10, "quantity is not edited");
  eq(stock[2].coa_released_at, at, "the item code alias is the same lot");
  eq(stock[3].coa_released_at, null, "a different lot is not stamped");
  eq(stock[4].coa_released_at, null, "a different item is not stamped");
  eq(stock[4].qty, 8, "other stock quantity stays");
  ok(!api.stockLacksRelease(stock[0], keys), "a released stock row loses the badge");
  ok(api.stockLacksRelease(stock[3], keys), "the other unreleased lot still badges");
  eq(api.usageAllowed(stock[3]), true, "the badge does not block the remaining lot");
  ok(src.indexOf("COA to release") >= 0 && src.indexOf('tx("unreleased")') >= 0, "tab and badge copy");
  ok(src.indexOf("releaseRawCoa") >= 0, "uses the existing release function");
  var button = src.split("\n").filter(function (line) { return line.indexOf("data-wl-coa") >= 0; });
  ok(button.length >= 1 && button.every(function (line) { return line.indexOf("disabled") < 0; }), "the release button is not disabled and does not block stock");
  ok(src.indexOf("Monica Smith") >= 0 && src.indexOf("Brittney Christensen") >= 0, "the tab names Quality");
  console.log("coa-release ok (" + n + ")");
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
