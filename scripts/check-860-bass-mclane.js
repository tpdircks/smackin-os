// v346: 860 PO change orders update the existing PO; Bass Pro partner name; McLane 72 bags per case.
"use strict";
var fs = require("fs");
var path = require("path");
require("../sps-map.js");
require("../demand.js");
var SPS = globalThis.SPSMap, DEMAND = globalThis.DEMAND, fail = 0;
function eq(a, b, m) { if (a !== b) { fail++; console.log("FAIL", m, JSON.stringify(a), "!=", JSON.stringify(b)); } else console.log("ok", m); }
function read(f) { return fs.readFileSync(path.join(__dirname, "..", f), "utf8"); }

// ---- Bass Pro naming
eq(SPS.partnerFromId("563ALLSMACKINSU", "PRAIRIE DU CHIEN DC"), "Bass Pro", "Bass Pro id maps to Bass Pro");
eq(SPS.partnerFromId("SOMEOTHERID", "PRAIRIE DU CHIEN DC"), "Bass Pro", "Prairie du Chien ship-to maps to Bass Pro");
eq(SPS.partnerFromId("SOMEOTHERID", "BASS PRO SHOPS"), "Bass Pro", "Bass Pro Shops maps to Bass Pro");
eq(DEMAND.cleanPartner("PRAIRIE DU CHIEN DC"), "Bass Pro", "demand.js cleanPartner");
eq(DEMAND.partnerNorm("PRAIRIE DU CHIEN DC"), DEMAND.partnerNorm("Bass Pro"), "partnerNorm matches old and new name");
eq(SPS.partnerFromId("614ALLSMACKINSU", "MCLANE OHIO"), "McLane", "McLane id still wins");
eq(SPS.partnerFromId("BPRALLSMACKINSU", "THE COLONY SCHEELS"), "Scheels", "Scheels id still wins");
// 810 invoice close still matches by partner after the rename
var lines = [{ id: "a", partner: "Bass Pro", po: "15029008", status: "Open", source: "SPS", imported_by: "SPS Feed", notes: "" },
             { id: "b", partner: "Bass Pro", po: "15056988", status: "Open", source: "SPS", imported_by: "SPS Feed", notes: "" }];
var ev = DEMAND.evidenceFromRows([{ doc_type: "810 Invoice", partner: "PRAIRIE DU CHIEN DC", po_number: "15029008" }]);
var plan = DEMAND.planInvoiceClose(lines, [], ev, { today: "2026-12-08" });
eq(plan.lines.map(function (c) { return c.id; }).join(","), "a", "an 810 stored under the old name closes the renamed rows, only that PO");
var ev2 = DEMAND.evidenceFromRows([{ doc_type: "810 Invoice", partner: "Bass Pro", po_number: "15029008" }]);
eq(DEMAND.planInvoiceClose(lines, [], ev2, { today: "2026-12-08" }).lines.length, 1, "an 810 stored under the new name closes it");

// ---- McLane: PackValue 12 on a CA line is still the 72-bag case
function od(po, lineNo, qty, uom, pack, upc, desc, price) {
  return { lineNo: lineNo, qty: qty, uom: uom, pack: pack, unitPrice: price, upc: upc, description: desc };
}
var mc = SPS.buildDemand({ partner: "McLane", partnerId: "614ALLSMACKINSU", po: "SE10218721-01", orderLines: [
  od("x", "1", 10, "CA", 12, "850062557024", "SMACKIN CHDR JAL SNFL SD", 108.72),
  od("x", "3", 5, "CA", 12, "850047865441", "SMACKIN BBQ SNFL SD", 108.72)] }, "out");
eq(mc[0].bags, 720, "McLane 10 CA = 720 bags");
eq(mc[0].cases, 10, "McLane cases stay 10");
eq(mc[1].bags, 360, "McLane 5 CA = 360 bags");
var tg = SPS.buildDemand({ partner: "Target", partnerId: "2241", po: "10002205072", orderLines: [od("x", "1", 24, "EA", 12, "850047865441", "SMACKIN BBQ", 1.52)] }, "out");
eq(tg[0].bags, 24, "Target each lines still count bags = qty");
eq(tg[0].cases, 2, "Target each lines still use PackValue 12 for cases");
var bp = SPS.buildDemand({ partner: "Bass Pro", partnerId: "563ALLSMACKINSU", po: "15029008", orderLines: [od("x", "1", 144, "EA", 72, "860008266217", "SMACKIN SUNFLOWER SEEDS", 1.5)] }, "out");
eq(bp[0].bags, 144, "Bass Pro each lines unchanged");
eq(bp[0].cases, 2, "Bass Pro each cases unchanged");
var kh = SPS.buildDemand({ partner: "KeHE", partnerId: "JRZ", po: "4028646", orderLines: [od("x", "2", 10, "CA", 72, "860008266217", "SUNFLOWER SEEDS GRLC PRM", 101.52)] }, "out");
eq(kh[0].bags, 720, "KeHE pack 72 case unchanged");

// ---- 860 change orders
function order(po, purpose, items, extra) {
  return { Header: { OrderHeader: Object.assign({ TradingPartnerId: "JRZ123", PurchaseOrderNumber: po, TsetPurposeCode: purpose }, extra || {}),
    Address: [{ AddressTypeCode: "ST", AddressName: "KEHE DC", LocationCodeQualifier: "92", AddressLocationNumber: "0569813430015" }] },
    LineItem: items };
}
function li(no, gtin, qty, price, desc, extra) {
  return Object.assign({ OrderLine: { LineSequenceNumber: no, GTIN: gtin, OrderQty: qty, OrderQtyUOM: "CA", PurchasePrice: price, BuyerPartNumber: "B" + no },
    PhysicalDetails: [{ PackValue: 1, PackQualifier: "OU" }], Notes: [{ Note: desc, NoteCode: "GEN" }] }, extra || {});
}
var ok850 = order("4027679", "00", [li("1", "00850090770402", 640, 67.68, "SUNFLOWER SEED 6VAR 48PC"), li("2", "00860008266217", 5, 101.52, "SUNFLOWER SEEDS GRLC PRM")]);
var o860 = order("4027679", "04", [li("1", "00850090770402", 420, 67.68, "SUNFLOWER SEED 6VAR 48PC")]);
eq(SPS.mapDocument(ok850).change, false, "850 is not a change order");
eq(SPS.mapDocument(o860).change, true, "purpose 04 is a change order");
eq(SPS.mapDocument(o860).label, "860 PO Change", "860 label");
eq(SPS.mapDocument(order("1", "00", [li("1", "00850090770402", 1, 1, "x", { LineItemChange: [{ ChangeTypeCode: "QD" }] })])).change, true, "a line change code marks a change order");
var st = SPS.interpret([{ json: ok850 }, { json: o860 }]);
var state = st.states[Object.keys(st.states)[0]];
eq(state.orderLines.length, 2, "a change for one line keeps the untouched line");
eq(state.orderLines[0].qty, 420, "line 1 is now 420 displays");
eq(state.orderLines[1].qty, 5, "line 2 untouched");
var rows = SPS.buildDemand(state, "out");
eq(rows[0].bags, 420 * 48, "860 revised 6VAR to 420 = 20,160 bags");
eq(rows[0].cases, 420, "cases follow");
eq(rows[0].status, "Open", "a change order never closes the PO");
eq(rows[1].bags, 360, "untouched line keeps its bags");
eq(rows[0].notes.indexOf("[[PO860:1]]") >= 0, true, "rows carry the 860 tag");
eq(state.removedLines.length, 0, "nothing removed");
var del = order("4027679", "04", [li("2", "00860008266217", 0, 101.52, "SUNFLOWER SEEDS GRLC PRM", { LineItemChange: [{ ChangeTypeCode: "DI" }] })]);
var st2 = SPS.interpret([{ json: ok850 }, { json: o860 }, { json: del }]);
var s2 = st2.states[Object.keys(st2.states)[0]];
eq(s2.orderLines.length, 1, "a delete code removes only that line");
eq(s2.removedLines.join(","), "2|00860008266217".replace("00860008266217", "860008266217"), "removed line is recorded for cancel");
eq(s2.orderLines[0].qty, 420, "kept line stays at 420");
var summ = SPS.changeSummary(st.states[Object.keys(st.states)[0]], s2);
eq(/removed/.test(summ), true, "summary names the removed line");
var first = SPS.interpret([{ json: ok850 }]); var sf = first.states[Object.keys(first.states)[0]];
eq(/qty 640 to 420/.test(SPS.changeSummary(sf, state)), true, "history summary shows 640 to 420");
// a change order that arrives alone is treated as the PO lines
var alone = SPS.interpret([{ json: o860 }]); var sa = alone.states[Object.keys(alone.states)[0]];
eq(sa.orderLines.length, 1 && sa.orderLines[0].qty === 420 ? 1 : 0, "860 with no 850 on file keeps its lines");
// replace (05) is a full re-send
var rep = SPS.interpret([{ json: ok850 }, { json: order("4027679", "05", [li("1", "00850090770402", 300, 67.68, "SUNFLOWER SEED 6VAR 48PC")]) }]);
eq(rep.states[Object.keys(rep.states)[0]].orderLines.length, 1, "purpose 05 replaces the whole PO");
// 810/856 closes and Complete rules are untouched by a change order
eq(DEMAND.evidenceFromStates(st).length, 0, "a change order is not evidence of shipment");

// ---- code wiring
var sync = read("supabase/functions/sps-sync/index.js");
eq(sync.indexOf("PO change (860)") >= 0 && sync.indexOf("removed-by-860") >= 0, true, "sps-sync logs 860 changes and cancels removed lines");
eq(sync.indexOf('status: "Cancelled"') >= 0, true, "a line an 860 removes is Cancelled, not Complete");
if (fail) { console.log(fail + " failed"); process.exit(1); }
console.log("check-860-bass-mclane: all passed");
