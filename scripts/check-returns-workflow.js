/* Inventory returns disposition and adjustTotal location guard. */
var fs = require("fs");
var path = require("path");
var vm = require("vm");

var failed = 0;
function assert(cond, msg) {
  if (cond) return;
  failed++;
  console.error("FAIL:", msg);
}

var root = path.join(__dirname, "..");
var wfSrc = fs.readFileSync(path.join(root, "returns-workflow.js"), "utf8");
var dbSrc = fs.readFileSync(path.join(root, "db.js"), "utf8");
var appSrc = fs.readFileSync(path.join(root, "app.js"), "utf8");
var faSrc = fs.readFileSync(path.join(root, "fulfillment-analytics.js"), "utf8");
var html = fs.readFileSync(path.join(root, "index.html"), "utf8");
var sw = fs.readFileSync(path.join(root, "service-worker.js"), "utf8");

assert(wfSrc.indexOf("\u2014") < 0, "em dash in returns-workflow.js");
assert(html.indexOf('src="returns-workflow.js?b=4"') >= 0, "script tag");
assert(html.indexOf("app.js?b=") < html.indexOf("returns-workflow.js?b="), "loads after app");
assert(sw.indexOf('const CACHE = "smackin-inv-v335"') >= 0 && sw.indexOf("./returns-workflow.js") >= 0, "cache");
assert(appSrc.indexOf("/^B4-(L01|L02|L04)$/i") >= 0 && appSrc.indexOf("/^MCS-(L01|L02|L04)$/i") >= 0, "fallback path includes cheeseburger, pizza, and honey bbq");
assert(appSrc.indexOf("RETURNS_WF.view") >= 0, "returns view delegates");
assert(appSrc.indexOf('items:["returns","dash"') >= 0, "inventory nav owns returns");
assert(appSrc.indexOf('items:["receive","recvlog","returns","qa"]') >= 0, "receiving shortcut");
assert(faSrc.indexOf('rest("returns_log",') < 0, "fulfillment does not post returns");
assert(dbSrc.indexOf("ADJUST_SKIP_LOCATIONS") >= 0, "skip list");
["RETURNS", "QUARANTINE", "QA-HOLD", "RETURNS-HOLD"].forEach(function (loc) {
  assert(dbSrc.indexOf('"' + loc + '"') >= 0, "skip " + loc);
});
assert(dbSrc.indexOf("rows.slice().sort((a, b) => Number(b.qty) - Number(a.qty))[0].location") < 0, "old largest-row target is gone");

var window = {};
vm.createContext(window);
vm.runInContext(wfSrc, window);
var RW = window.RETURNS_WF;

var hold = RW.planAdds([{ item_id: "BAG4-S07", qty: 12 }], "Hold", "");
assert(hold.location === "RETURNS-HOLD" && hold.adds.length === 1 && hold.adds[0].qty === 12, "hold location");
assert(RW.isHoldLoc("RETURNS-HOLD") && !RW.isHoldLoc("RECEIVING") && !RW.isHoldLoc("RETURNS"), "hold set");

var rel = RW.planAdds([{ item_id: "BAG4-S01", qty: 4 }], "Release", "RETURNS");
assert(rel.error === "returns" && rel.adds.length === 0, "release refuses RETURNS");
var relOk = RW.planAdds([{ item_id: "BAG4-S01", qty: 4 }], "Release", "");
assert(relOk.location === "RECEIVING" && relOk.adds[0].qty === 4, "release receiving");

var scrap = RW.planAdds([{ item_id: "BAG4-S01", qty: 4 }], "Scrap", "RECEIVING");
assert(scrap.adds.length === 0 && scrap.location === "", "scrap has no stock");

var other = RW.planAdds([{ item_id: "BAG4-S01", qty: 3 }], "Other", "");
assert(other.adds.length === 0, "other without dest");
var otherGo = RW.planAdds([{ item_id: "BAG4-S01", qty: 3 }], "Other", "RECEIVING");
assert(otherGo.location === "RECEIVING" && otherGo.adds.length === 1, "other with dest");
var otherHold = RW.planAdds([{ item_id: "BAG4-S01", qty: 3 }], "Other", "QUARANTINE");
assert(otherHold.location === "QUARANTINE" && RW.isHoldLoc(otherHold.location), "other can stay held");

var buck = RW.buckets(10, "Hold");
assert(buck.status === "held" && buck.qty_hold === 10 && buck.qty_release === 0, "hold bucket");
assert(RW.isOpenRow({ status: "held", qty_hold: 2 }) && !RW.isOpenRow({ status: "", disposition: "Restock", restocked: true, qty_hold: 0 }), "open queue");

assert(RW.legacyLocation({ disposition: "Restock", restocked: true, qty: 6 }) === "RETURNS", "legacy restock location");
assert(RW.legacyLocation({ disposition: "Quarantine", restocked: true }) === "QUARANTINE", "legacy quarantine");
assert(RW.legacyLocation({ disposition: "Scrap", restocked: false }) === "", "legacy scrap");
assert(RW.recordedMoves({ stock_moves: [{ item_id: "BAG4-S07", location: "returns-hold", qty: 5 }] }).length === 1, "recorded moves");
assert(RW.recordedMoves({ stock_moves: [{ item_id: "BAG4-S07", location: "returns-hold", qty: 5 }] })[0].location === "RETURNS-HOLD", "move loc normalized");

var fake = {
  itemByCode: function (code) {
    if (code === "B4-S07" || code === "BAG4-S07") return { id: "BAG4-S07", code: "B4-S07", name: "Bags 4oz - Cheddar Jalapeno" };
    return null;
  }
};
var mc = RW.targetsFor("ITEM:MCS-S07", 2, fake);
assert(mc.tracked && mc.parts.length === 1 && mc.parts[0].item_id === "BAG4-S07" && mc.parts[0].qty === 144, "master case is 72 bags");
var plain = RW.targetsFor("ITEM:B4-S07", 3, fake);
assert(plain.parts[0].qty === 3 && plain.parts[0].item_id === "BAG4-S07", "bag item");

var limitedItems = [
  { id: "BAG4-S07", code: "B4-S07", category: "bag4", flavor: "Cheddar Jalapeno", name: "Bags 4oz - Cheddar Jalapeno" },
  { id: "BAG4-L02", code: "B4-L02", category: "bag4", flavor: "Deep Dish Pizza", name: "Bags 4oz - Deep Dish Pizza" },
  { id: "BAG4-L04", code: "B4-L04", category: "bag4", flavor: "Honey BBQ (A-Rod)", name: "Bags 4oz - Honey BBQ (A-Rod)" },
  { id: "BAG4-L01", code: "B4-L01", category: "bag4", flavor: "Cheeseburger", name: "Bags 4oz - Cheeseburger" },
  { id: "BAG4-L05", code: "B4-L05", category: "bag4", flavor: "Salsa", name: "Bags 4oz - Salsa" },
  { id: "BAG4-L20", code: "B4-L20", category: "bag4", flavor: "Honey Mustard", name: "Bags 4oz - Honey Mustard" },
  { id: "SLV-PIZZA", code: "SLV-PIZZA", category: "mastercase", flavor: "Deep Dish Pizza", name: "Target Sleeve - Deep Dish Pizza" },
  { id: "SLV-CHZ", code: "SLV-CHZ", category: "mastercase", flavor: "Cheeseburger", name: "Target Sleeve - Cheeseburger" }
];
var byCode = {};
limitedItems.forEach(function (it) { byCode[it.code] = it; byCode[it.id] = it; });
var limitedDb = {
  items: function () { return limitedItems; },
  returnsLog: function () { return []; },
  stock: function () { return []; },
  onHand: function () { return 0; },
  heldOnHand: function () { return 0; },
  atLoc: function () { return 0; },
  itemByCode: function (code) { return byCode[code] || null; }
};
var pizza = RW.targetsFor("ITEM:MCS-L02", 1, limitedDb);
assert(pizza.item_code === "MCS-L02" && pizza.tracked && pizza.parts.length === 1, "pizza master case is tracked");
assert(pizza.parts[0].item_id === "BAG4-L02" && pizza.parts[0].qty === 72, "pizza hold maps 1 case to 72 BAG4-L02");
var pizzaHold = RW.planAdds(pizza.parts, "Hold", "");
assert(pizzaHold.location === "RETURNS-HOLD" && pizzaHold.adds.length === 1 && pizzaHold.adds[0].item_id === "BAG4-L02" && pizzaHold.adds[0].qty === 72, "pizza hold lands in RETURNS-HOLD");
var honey = RW.targetsFor("ITEM:MCS-L04", 1, limitedDb);
assert(honey.item_code === "MCS-L04" && honey.parts[0].item_id === "BAG4-L04" && honey.parts[0].qty === 72, "honey bbq hold maps 1 case to 72 BAG4-L04");
var honeyHold = RW.planAdds(honey.parts, "Hold", "");
assert(honeyHold.location === "RETURNS-HOLD" && honeyHold.adds[0].qty === 72, "honey bbq hold lands in RETURNS-HOLD");
var cheese = RW.targetsFor("ITEM:MCS-L01", 1, limitedDb);
assert(cheese.item_code === "MCS-L01" && cheese.tracked && cheese.parts.length === 1, "cheeseburger master case is tracked");
assert(cheese.parts[0].item_id === "BAG4-L01" && cheese.parts[0].qty === 72, "cheeseburger hold maps 1 case to 72 BAG4-L01");
var cheeseHold = RW.planAdds(cheese.parts, "Hold", "");
assert(cheeseHold.location === "RETURNS-HOLD" && cheeseHold.adds.length === 1 && cheeseHold.adds[0].item_id === "BAG4-L01" && cheeseHold.adds[0].qty === 72, "cheeseburger hold lands in RETURNS-HOLD");
var sleeve = RW.targetsFor("ITEM:SLV-CHZ", 1, limitedDb);
assert(sleeve.parts.length === 1 && sleeve.parts[0].item_id === "SLV-CHZ" && sleeve.parts[0].qty === 1, "target sleeve cheeseburger stays 1:1");
assert(RW.masterCaseBag("MCS-L01") === "B4-L01" && RW.masterCaseBag("MCS-L02") === "B4-L02" && RW.masterCaseBag("MCS-L04") === "B4-L04", "limited bag codes");
assert(RW.masterCaseBag("MCS-L20") === "" && RW.masterCaseBag("MCS-L05") === "" && RW.masterCaseBag("SLV-CHZ") === "", "other limited codes and the target sleeve are not standard cases");
assert(RW.masterCasePacks("MCS-L01") === 72 && RW.masterCasePacks("MCS-L02") === 72 && RW.masterCasePacks("MCS-L04") === 72, "cheeseburger, pizza, and honey bbq are x72");
assert(RW.masterCasePacks("MCS-L20") === 1 && RW.masterCasePacks("MCS-L05") === 1 && RW.masterCasePacks("SLV-CHZ") === 1 && RW.masterCasePacks("MCS-S07") === 72, "x72 stays on standard cases only");
assert(RW.targetsFor("ITEM:MCS-L20", 1, limitedDb).parts.length === 0, "honey mustard sheet code is not a case");
window.DB = limitedDb;
var screen = RW.view();
assert(screen.indexOf('id="rw-skus"') >= 0, "returns picker datalist");
assert(screen.indexOf("Master Case (Standard) - Cheeseburger (ITEM:MCS-L01)") >= 0, "picker lists cheeseburger standard master case");
assert(screen.indexOf("Master Case (Standard) - Deep Dish Pizza (ITEM:MCS-L02)") >= 0, "picker lists pizza standard master case");
assert(screen.indexOf("Master Case (Standard) - Honey BBQ (A-Rod) (ITEM:MCS-L04)") >= 0, "picker lists honey bbq standard master case");
assert(screen.indexOf("Master Case (Standard) - Cheddar Jalapeno (ITEM:MCS-S07)") >= 0, "core standard master case stays");
assert(screen.indexOf("Bags 4oz - Cheeseburger (ITEM:B4-L01)") >= 0 && screen.indexOf("Bags 4oz - Deep Dish Pizza (ITEM:B4-L02)") >= 0 && screen.indexOf("Bags 4oz - Honey BBQ (A-Rod) (ITEM:B4-L04)") >= 0, "bag skus stay as bags");
assert(screen.indexOf("ITEM:MCS-L20") < 0 && screen.indexOf("ITEM:MCS-L05") < 0, "other limited flavors are not master cases");
assert(screen.indexOf("Master Case (Standard) - Honey Mustard") < 0 && screen.indexOf("Master Case (Standard) - Salsa") < 0, "no extra standard cases");
assert(screen.indexOf("Target Sleeve - Deep Dish Pizza (ITEM:SLV-PIZZA)") >= 0, "target sleeve list is unchanged");
assert(screen.indexOf("Target Sleeve - Cheeseburger (ITEM:SLV-CHZ)") >= 0, "cheeseburger target sleeve keeps its name");
assert(screen.indexOf("Master Case (Target)") < 0, "standard cases are not labeled Target");
assert(RW.parseSku("Master Case (Standard) - Cheeseburger (ITEM:MCS-L01)") === "ITEM:MCS-L01", "cheeseburger option parses");
assert(RW.parseSku("Master Case (Standard) - Deep Dish Pizza (ITEM:MCS-L02)") === "ITEM:MCS-L02", "pizza option parses");
assert(RW.parseSku("Master Case (Standard) - Honey BBQ (A-Rod) (ITEM:MCS-L04)") === "ITEM:MCS-L04", "honey bbq option parses");

var dbWindow = {
  SMACKIN_CONFIG: {},
  fetch: function () { return Promise.resolve({ ok: true, json: function () { return Promise.resolve([]); } }); }
};
dbWindow.window = dbWindow;
vm.createContext(dbWindow);
vm.runInContext(dbSrc, dbWindow);
var DB = dbWindow.DB;
assert(DB.adjustTargetLocation([{ location: "RETURNS", qty: 36000 }]) === "RECEIVING", "returns-only parks in receiving");
assert(DB.adjustTargetLocation([
  { location: "RETURNS", qty: 36000 },
  { location: "RECEIVING", qty: 100 }
]) === "RECEIVING", "does not pick the larger RETURNS row");
assert(DB.adjustTargetLocation([
  { location: "ST-01", qty: 5000 },
  { location: "RECEIVING", qty: 100 },
  { location: "RETURNS", qty: 9000 }
]) === "ST-01", "largest non-skip location");
assert(DB.adjustTargetLocation([
  { location: "QUARANTINE", qty: 40 },
  { location: "QA-HOLD", qty: 10 },
  { location: "RETURNS-HOLD", qty: 8 }
]) === "RECEIVING", "hold-only parks in receiving");
assert(DB.isHoldLocation("RETURNS-HOLD") && DB.isHoldLocation("QUARANTINE") && !DB.isHoldLocation("RETURNS") && !DB.isHoldLocation("RECEIVING"), "available hold set");
assert(DB.ADJUST_SKIP_LOCATIONS.indexOf("RETURNS") >= 0 && DB.HOLD_LOCATIONS.indexOf("RETURNS") < 0, "RETURNS is skipped for counts and still on-hand");

if (failed) {
  console.error(failed + " failed");
  process.exit(1);
}
console.log("ok returns workflow");
