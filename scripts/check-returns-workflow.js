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
assert(html.indexOf('src="returns-workflow.js?b=7"') >= 0, "script tag");
assert(html.indexOf("app.js?b=") < html.indexOf("returns-workflow.js?b="), "loads after app");
assert(sw.indexOf('const CACHE = "smackin-inv-v351"') >= 0 && sw.indexOf("./returns-workflow.js") >= 0, "cache");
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
  { id: "BAG4-L03", code: "B4-L03", category: "bag4", flavor: "Good Good Salt & Vinegar", name: "Bags 4oz - Good Good Salt & Vinegar" },
  { id: "BAG4-S01", code: "B4-S01", category: "bag4", flavor: "OG Original", name: "Bags 4oz - OG Original" },
  { id: "BAG4-S02", code: "B4-S02", category: "bag4", flavor: "Cinnamon Churro", name: "Bags 4oz - Cinnamon Churro" },
  { id: "BAG4-S03", code: "B4-S03", category: "bag4", flavor: "Backyard BBQ", name: "Bags 4oz - Backyard BBQ" },
  { id: "BAG4-S04", code: "B4-S04", category: "bag4", flavor: "Garlic Parmesan", name: "Bags 4oz - Garlic Parmesan" },
  { id: "BAG4-S05", code: "B4-S05", category: "bag4", flavor: "Dill Pickle", name: "Bags 4oz - Dill Pickle" },
  { id: "BAG4-S06", code: "B4-S06", category: "bag4", flavor: "Cracked Pepper", name: "Bags 4oz - Cracked Pepper" },
  { id: "BAG4-S08", code: "B4-S08", category: "bag4", flavor: "Ranch", name: "Bags 4oz - Ranch" },
  { id: "BAG15-S03", code: "B15-S03", category: "bag15", flavor: "Backyard BBQ", name: "Bags 1.5oz - Backyard BBQ" },
  { id: "DT275-BBQ", code: "DT275-BBQ", category: "dollartree275", flavor: "", name: "Dollar Tree 2.75oz - BBQ (UPC TEMP-DT275BBQ)" },
  { id: "NUTS-BBQ", code: "NUTS-BBQ", category: "cashews", flavor: "", name: "Cashew BBQ - supplier stock, 144 bags per full master case" },
  { id: "NUTS-CINNAMONCHURRO", code: "NUTS-CINNAMONCHURRO", category: "cashews", flavor: "", name: "Cashew Churro - supplier stock, 144 bags per full master case" },
  { id: "Box - MC Cashew", code: "Box - MC Cashew", category: "MASTER CASE", flavor: "", name: "Box - Master Case Cashew" },
  { id: "TMP-ADV-12DAYSGREEN", code: "TMP-ADV-12DAYSGREEN", category: "packaging", flavor: "", name: "Advent Calendar 12 Days (Green)" },
  { id: "TMP-ADV-24DAYSGREEN", code: "TMP-ADV-24DAYSGREEN", category: "packaging", flavor: "", name: "Advent Calendar 24 Days (Green)" },
  { id: "DISPLAY-4OZ", code: "DISPLAY-4OZ", category: "display", flavor: "", name: "Retail Display 4oz" },
  { id: "SUP-LABEL12-BBQ", code: "SUP-LABEL12-BBQ", category: "packaging", flavor: "", name: "BBQ" },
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

assert(appSrc.indexOf('closest("#view")') >= 0, "blur inside the view does not rebuild the form");
assert(appSrc.indexOf('"#rw-lines"') >= 0, "returns form blocks a background rebuild");
assert(appSrc.indexOf("entryMounted") >= 0 && appSrc.indexOf("typedEntry") >= 0, "other entry screens stay up while a button takes focus");
assert(appSrc.indexOf("fdSkipCapture") >= 0 && appSrc.indexOf('data-fd="ecom"') >= 0, "fulfillment add-line keeps typed rows");
assert(appSrc.indexOf("function domPoCreate") >= 0 && appSrc.indexOf("function domNonPo") >= 0, "purchasing forms reread what was typed");
var poSrc = fs.readFileSync(path.join(root, "po-lines.js"), "utf8");
assert(poSrc.indexOf("function domLineEdits") >= 0, "saved PO lines keep unsaved edits across a rebuild");
assert(wfSrc.indexOf("freshLog = true") >= 0, "a full save can clear the returns form");
assert(wfSrc.indexOf("Nothing was logged. The form is unchanged.") >= 0, "a cancelled duplicate does not clear the form");
assert(wfSrc.indexOf("\u2014") < 0, "em dash still absent");

function makeReturnsDom(lines, fields) {
  var listeners = [];
  var box = {
    insertAdjacentHTML: function () { lines.push({ sku: "", qty: "" }); }
  };
  function lineEl(line) {
    return {
      querySelector: function (sel) {
        if (sel === ".rw-sku") return { value: line.sku };
        if (sel === ".rw-qty") return { value: line.qty };
        return null;
      }
    };
  }
  var doc = {
    getElementById: function (id) {
      if (id === "rw-lines") return box;
      if (id === "rw-root") return { id: "rw-root" };
      if (Object.prototype.hasOwnProperty.call(fields, id)) return fields[id];
      return null;
    },
    querySelectorAll: function (sel) {
      if (sel === "#rw-lines .rw-line") return lines.map(lineEl);
      return [];
    },
    querySelector: function () { return null; },
    addEventListener: function (type, fn) { if (type === "click") listeners.push(fn); }
  };
  doc.click = function (act, val) {
    var btn = {
      getAttribute: function (n) {
        if (n === "data-rw") return act;
        if (n === "data-val") return val || "";
        return "";
      },
      closest: function (sel) { return sel === "[data-rw]" ? btn : null; },
      parentNode: { querySelectorAll: function () { return []; } }
    };
    listeners.forEach(function (fn) { fn({ target: btn }); });
  };
  return doc;
}

function bootReturns(doc, db, confirm) {
  var host = {
    document: doc,
    DB: db,
    confirm: confirm || function () { return false; },
    SMACKIN_CONFIG: {}
  };
  host.window = host;
  var html = "";
  host.UI_go = function () { html = host.RETURNS_WF.view(); };
  vm.createContext(host);
  vm.runInContext(wfSrc, host);
  return {
    host: host,
    html: function () { return html; },
    view: function () { html = host.RETURNS_WF.view(); return html; }
  };
}

function field(v) { return { value: v }; }

function draftDb(addReturn) {
  var stockWrites = 0;
  return {
    db: {
      mode: "local",
      items: function () { return [
        { id: "BAG4-L02", code: "B4-L02", category: "bag4", flavor: "Deep Dish Pizza", name: "Bags 4oz - Deep Dish Pizza" },
        { id: "BAG4-L04", code: "B4-L04", category: "bag4", flavor: "Honey BBQ (A-Rod)", name: "Bags 4oz - Honey BBQ (A-Rod)" }
      ]; },
      returnsLog: function () { return []; },
      stock: function () { return []; },
      onHand: function () { return 0; },
      heldOnHand: function () { return 0; },
      atLoc: function () { return 0; },
      availableOnHand: function () { return 0; },
      itemByCode: function (code) {
        if (code === "B4-L02" || code === "BAG4-L02") return { id: "BAG4-L02", code: "B4-L02", name: "Bags 4oz - Deep Dish Pizza" };
        if (code === "B4-L04" || code === "BAG4-L04") return { id: "BAG4-L04", code: "B4-L04", name: "Bags 4oz - Honey BBQ (A-Rod)" };
        return null;
      },
      addReturn: addReturn,
      returnStock: function () { stockWrites++; return Promise.resolve(); },
      pullStock: function () { stockWrites++; return Promise.resolve({ taken: 0, short: 0 }); }
    },
    writes: function () { return stockWrites; }
  };
}

function filled(lines) {
  return {
    "rw-disp": field("Hold"),
    "rw-cust": field("KeHE Denver"),
    "rw-order": field("RMA-4419"),
    "rw-track": field("1Z999"),
    "rw-date": field("2026-12-04"),
    "rw-reason": field("Damaged"),
    "rw-cond": field("Damaged"),
    "rw-notes": field("torn case"),
    "rw-dest": field(""),
    "rw-dest-custom": field(""),
    "rw-op": field("Adriana")
  };
}

var lines = [
  { sku: "Master Case (Standard) - Deep Dish Pizza (ITEM:MCS-L02)", qty: "2" },
  { sku: "Master Case (Standard) - Honey BBQ (A-Rod) (ITEM:MCS-L04)", qty: "1" }
];
var pack = draftDb(function () { return Promise.resolve({ ok: true, id: "x" }); });
var doc = makeReturnsDom(lines, filled());
var live = bootReturns(doc, pack.db);
var first = live.view();
assert(first.indexOf("KeHE Denver") >= 0 && first.indexOf("RMA-4419") >= 0 && first.indexOf("torn case") >= 0, "header survives the first paint");
assert(first.indexOf("ITEM:MCS-L02") >= 0 && first.indexOf("ITEM:MCS-L04") >= 0, "both item lines survive the first paint");
assert((first.match(/class="rw-sku"/g) || []).length === 2, "two item rows");
doc.click("add-line");
assert(lines.length === 3 && lines[2].sku === "" && lines[2].qty === "", "Add item appends a blank line in place");
var again = live.view();
assert((again.match(/class="rw-sku"/g) || []).length === 3, "background render keeps the new line");
assert(again.indexOf("KeHE Denver") >= 0 && again.indexOf("RMA-4419") >= 0 && again.indexOf("1Z999") >= 0, "background render keeps the header");
assert(again.indexOf("ITEM:MCS-L02") >= 0 && again.indexOf("ITEM:MCS-L04") >= 0 && again.indexOf("torn case") >= 0, "background render keeps both items");
doc.click("channel", "ecom");
var ecom = live.html();
assert(ecom.indexOf('id="rw-ship"') >= 0 && ecom.indexOf("RMA-4419") >= 0 && ecom.indexOf("ITEM:MCS-L02") >= 0, "channel switch keeps the order and the items");
doc.click("channel", "major");
var major = live.html();
assert(major.indexOf("KeHE Denver") >= 0 && major.indexOf("ITEM:MCS-L04") >= 0, "switching back restores the customer");

function later(fn) { setTimeout(fn, 0); }

var dupLines = [{ sku: "Master Case (Standard) - Deep Dish Pizza (ITEM:MCS-L02)", qty: "2" }];
var dupCalls = 0;
var dupFields = filled();
dupFields["rw-disp"] = field("Scrap");
var dupPack = draftDb(function () { dupCalls++; return Promise.resolve({ dup: true }); });
var dupDoc = makeReturnsDom(dupLines, dupFields);
var dupLive = bootReturns(dupDoc, dupPack.db, function () { return false; });
dupLive.view();
dupDoc.click("save");
later(function () {
  var kept = dupLive.html();
  assert(dupCalls === 1, "cancelled duplicate asks once");
  assert(dupPack.writes() === 0, "cancelled duplicate does not write stock");
  assert(kept.indexOf("KeHE Denver") >= 0 && kept.indexOf("ITEM:MCS-L02") >= 0 && kept.indexOf("RMA-4419") >= 0, "cancelled duplicate leaves the form");

  var okCalls = 0;
  var okPack = draftDb(function (rec) {
    okCalls++;
    assert(rec.disposition === "Scrap" && rec.customer === "KeHE Denver", "save sends the typed header");
    return Promise.resolve({ ok: true, id: "saved-" + okCalls });
  });
  var okLines = [
    { sku: "Master Case (Standard) - Deep Dish Pizza (ITEM:MCS-L02)", qty: "2" },
    { sku: "Master Case (Standard) - Honey BBQ (A-Rod) (ITEM:MCS-L04)", qty: "1" }
  ];
  var okFields = filled();
  okFields["rw-disp"] = field("Scrap");
  var okDoc = makeReturnsDom(okLines, okFields);
  var okLive = bootReturns(okDoc, okPack.db);
  okLive.view();
  okDoc.click("save");
  later(function () {
    var cleared = okLive.html();
    assert(okCalls === 2, "both lines save");
    assert(okPack.writes() === 0, "scrap save does not move stock");
    assert(cleared.indexOf("KeHE Denver") < 0 && cleared.indexOf("RMA-4419") < 0, "a full save clears the header");
    assert(cleared.indexOf('placeholder="Flavor, SKU, or master case" value="Master Case') < 0, "a full save clears the item lines");
    assert((cleared.match(/class="rw-sku"/g) || []).length === 1, "a full save leaves one blank line");
    
// v344: more return formats (Sidelines return, Dec 8 2026)
var gg = RW.targetsFor("ITEM:MCS-L03", 4, limitedDb);
assert(gg.tracked && gg.parts.length === 1 && gg.parts[0].item_id === "BAG4-L03" && gg.parts[0].qty === 288, "Good Good Salt & Vinegar master case is 72 bags");
var mc15 = RW.targetsFor("ITEM:MC15-S03", 2, limitedDb);
assert(mc15.tracked && mc15.item_code === "MC15-S03" && mc15.parts[0].item_id === "BAG15-S03" && mc15.parts[0].qty === 432, "1.5oz master case is 216 bags");
assert(mc15.product.indexOf("Master Case 1.5oz - Backyard BBQ (216 bags)") === 0, "1.5oz case row label");
assert(RW.masterCaseBag("MC15-S03") === "B15-S03" && RW.masterCasePacks("MC15-S03") === 216, "1.5oz case helpers");
assert(RW.masterCasePacks("MCS-L03") === 72 && RW.masterCaseBag("MCS-L03") === "B4-L03", "L03 helpers");
var dt = RW.targetsFor("ITEM:DTBOX-BBQ", 3, limitedDb);
assert(dt.tracked && dt.parts[0].item_id === "DT275-BBQ" && dt.parts[0].qty === 48 && dt.product.indexOf("Dollar Tree Box - BBQ 2.75oz (16 bags)") === 0, "Dollar Tree box is 16 bags");
assert(RW.masterCaseBag("DTBOX-FAKE") === "" && RW.masterCasePacks("DTBOX-FAKE") === 1, "unknown formats stay off");
var adv = RW.targetsFor("ITEM:TMP-ADV-12DAYSGREEN", 2, limitedDb);
assert(adv.tracked && adv.parts[0].qty === 2, "advent calendar is 1:1");
var rel15 = RW.planAdds(mc15.parts, "Release", "");
assert(rel15.location === "RECEIVING" && rel15.adds[0].qty === 432, "1.5oz case release lands in RECEIVING");
var scr2 = RW.view();
[
  "Master Case (Standard) - Good Good Salt &amp; Vinegar (ITEM:MCS-L03)",
  "Master Case 1.5oz (36 x 6 = 216 bags) - Backyard BBQ (ITEM:MC15-S03)",
  "Dollar Tree Box 2.75oz (16 bags) - BBQ (ITEM:DTBOX-BBQ)",
  "Advent Calendar 12 Days (Green) (ITEM:TMP-ADV-12DAYSGREEN)",
  "Advent Calendar 24 Days (Green) (ITEM:TMP-ADV-24DAYSGREEN)",
  "Retail Display 4oz (ITEM:DISPLAY-4OZ)",
  "Box - Master Case Cashew (ITEM:Box - MC Cashew)"
].forEach(function (t) { assert(scr2.indexOf(t) >= 0, "picker lists " + t); });
assert(scr2.indexOf("ITEM:SUP-LABEL12-BBQ") < 0, "plain labels stay off the returns picker");
assert(scr2.indexOf('label="PCA Pizza"') >= 0 && scr2.indexOf('label="ARod Honey BBQ"') >= 0, "PCA Pizza and ARod Honey BBQ find the same items");
assert(RW.parseSku("Master Case 1.5oz (36 x 6 = 216 bags) - Backyard BBQ (ITEM:MC15-S03)") === "ITEM:MC15-S03", "1.5oz option parses");
assert(RW.parseSku("Dollar Tree Box 2.75oz (16 bags) - BBQ (ITEM:DTBOX-BBQ)") === "ITEM:DTBOX-BBQ", "DT box option parses");


// v347: cashew case types, displays, advent (Adri, Dec 8 2026 11:27 AM)
function partsOf(code, n) {
  var h = RW.targetsFor("ITEM:" + code, n, limitedDb);
  var o = {}; h.parts.forEach(function (p) { o[p.item_id] = (o[p.item_id] || 0) + p.qty; });
  return { hit: h, by: o };
}
var c6 = partsOf("CMC6-BBQ", 2);
assert(c6.hit.tracked && c6.by["NUTS-BBQ"] === 144 && Object.keys(c6.by).length === 1, "MC Cashew 12 x 6 is 72 bags");
var c12 = partsOf("CMC12-CINNAMONCHURRO", 1);
assert(c12.hit.tracked && c12.by["NUTS-CINNAMONCHURRO"] === 72, "MC 12 pack is 72 bags");
var c24 = partsOf("CMC24-BBQ", 1);
assert(c24.by["NUTS-BBQ"] === 144, "supplier MC is 144 bags");
var h6 = partsOf("CMC6-HALF", 1), h12 = partsOf("CMC12-HALF", 1), h24 = partsOf("CMC24-HALF", 1);
assert(h6.by["NUTS-BBQ"] === 36 && h6.by["NUTS-CINNAMONCHURRO"] === 36, "MC Cashew half and half 36/36");
assert(h12.by["NUTS-BBQ"] === 36 && h12.by["NUTS-CINNAMONCHURRO"] === 36, "MC 12 pack half and half 36/36");
assert(h24.by["NUTS-BBQ"] === 72 && h24.by["NUTS-CINNAMONCHURRO"] === 72, "supplier MC half and half 72/72");
var ds = partsOf("DSP-STD", 1);
assert(ds.hit.tracked && ds.by["BAG4-S07"] === 12 && ds.by["BAG4-S03"] === 12 && ds.by["BAG4-S02"] === 12 && ds.by["BAG4-S04"] === 12 && Object.keys(ds.by).length === 4, "standard display is 12 x 4 flavors");
["S05", "S06", "S01", "S08", "L03"].forEach(function (f) {
  var d = partsOf("DSP-" + f, 2);
  assert(d.hit.tracked && d.by["BAG4-" + f] === 96 && Object.keys(d.by).length === 1, "display " + f + " is 48 bags");
});
var dsRel = RW.planAdds(ds.hit.parts, "Release", "");
assert(dsRel.location === "RECEIVING" && dsRel.adds.length === 4 && dsRel.adds.every(function (a) { return a.qty === 12; }), "display release adds bags to each flavor in RECEIVING");
assert(RW.targetsFor("ITEM:DSP-STD", 1, fake).parts.length === 0 && !RW.targetsFor("ITEM:DSP-STD", 1, fake).tracked, "display with a missing flavor item does not half-write stock");
assert(RW.targetsFor("ITEM:MCCASH-BBQ", 1, limitedDb).parts.length === 0, "old 144 cashew code is gone");
var adv12 = RW.targetsFor("ITEM:TMP-ADV-12DAYSGREEN", 1, limitedDb), adv24 = RW.targetsFor("ITEM:TMP-ADV-24DAYSGREEN", 3, limitedDb);
assert(adv12.parts[0].qty === 1 && adv24.parts[0].qty === 3, "advent calendars count as units");
var scr3 = RW.view();
[
  "Cashew MC Cashew (12 x 6 pack) - Backyard BBQ Honey Roasted (72 bags) (ITEM:CMC6-BBQ)",
  "Cashew MC 12 pack (6 x 12 pack) - Cinnamon Churro Honey Roasted (72 bags) (ITEM:CMC12-CINNAMONCHURRO)",
  "Cashew Supplier MC (6 x 24 pack) - Half and half (72 Backyard BBQ + 72 Cinnamon Churro Honey Roasted) (ITEM:CMC24-HALF)",
  "Display Standard 48 (12 each Cheddar Jalapeno, Backyard BBQ, Cinnamon Churro, Garlic Parmesan) (ITEM:DSP-STD)",
  "Display Dill Pickle 48 (48 bags) (ITEM:DSP-S05)",
  "Display Good Good Salt &amp; Vinegar 48 (48 bags) (ITEM:DSP-L03)"
].forEach(function (t) { assert(scr3.indexOf(t) >= 0, "picker lists " + t); });
assert((scr3.match(/ITEM:CMC/g) || []).length === 9, "nine cashew case options");
assert(scr3.indexOf("ITEM:MCCASH") < 0, "old cashew option removed");
assert(scr3.indexOf("12 Days, 12 flavors") >= 0 && scr3.indexOf("24 Days, 24 flavors") >= 0, "advent labels");

if (failed) {
      console.error(failed + " failed");
      process.exit(1);
    }
    console.log("ok returns workflow");
  });
});
