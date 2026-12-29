#!/usr/bin/env node
/* v363: PackValue below 72 on a seed4 case is clamped to 72 only when the
   case price indicates a 72-count case. Kroger 12ct stays 12. McLane 72ct
   with PackValue 12 stays 72. No network. Does not touch live demand_lines. */
"use strict";

var fs = require("fs");
var path = require("path");
var SPS = require("../sps-map.js");

var root = path.resolve(__dirname, "..");
var fail = 0;
function eq(a, b, m) { if (a !== b) { fail++; console.log("FAIL", m, JSON.stringify(a), "!=", JSON.stringify(b)); } else console.log("ok", m); }
function read(f) { return fs.readFileSync(path.join(root, f), "utf8"); }

function od(lineNo, qty, uom, pack, upc, desc, price) {
  return { lineNo: lineNo, qty: qty, uom: uom, pack: pack, unitPrice: price, upc: upc, description: desc };
}

function demand(partner, partnerId, po, lines) {
  return SPS.buildDemand({ partner: partner, partnerId: partnerId, po: po, orderLines: lines }, "out");
}

// ---- Kroger PO 74578 line 1: 486 cases of 12ct Backyard BBQ at $18.84/case
var kroger = demand("Kroger", "KROGER", "74578", [
  od("1", 486, "CA", 12, "850047865441", "SMACKIN BBQ SNFL SD 12CT", 18.84)
]);
eq(kroger[0].cases, 486, "Kroger 12ct cases stay 486");
eq(kroger[0].bags, 5832, "Kroger 12ct PackValue 12 at $18.84 is 12 bags/case (5,832 bags)");
eq(kroger[0].bags / kroger[0].cases, 12, "Kroger bags per case is 12");
eq(kroger[0].notes.indexOf("[[PACKCLAMP:") < 0, true, "Kroger priced 12ct has no pack-clamp tag");
eq(kroger[0].flavor, "Backyard BBQ", "Kroger line maps to Backyard BBQ");

// Full 850 path, PackValue 12 on the PhysicalDetails row.
var kroger850 = {
  Header: {
    OrderHeader: { TradingPartnerId: "KROGER", PurchaseOrderNumber: "74578", PurchaseOrderDate: "2026-12-01" },
    Address: [{ AddressTypeCode: "ST", AddressName: "Kroger DC", AddressLocationNumber: "01" }]
  },
  LineItem: [{
    OrderLine: {
      LineSequenceNumber: "1", OrderQty: 486, OrderQtyUOM: "CA", PurchasePrice: 18.84,
      GTIN: "00850047865441", BuyerPartNumber: "KR-S03"
    },
    PhysicalDetails: [{ PackValue: 12, PackQualifier: "OU" }],
    ProductOrItemDescription: [{ ProductDescription: "SMACKIN BACKYARD BBQ 12CT" }]
  }]
};
var krogerState = Object.values(SPS.interpret([{ json: kroger850 }]).states)[0];
var krogerRows = SPS.buildDemand(krogerState, "out");
eq(krogerRows[0].cases, 486, "Kroger 850 cases stay 486");
eq(krogerRows[0].bags, 5832, "Kroger 850 PackValue 12 at $18.84 imports as 5,832 bags");

// ---- McLane: PackValue 12 on a $108.72 72-count case still counts as 72
var mc = demand("McLane", "614ALLSMACKINSU", "SE10218721-01", [
  od("1", 10, "CA", 12, "850062557024", "SMACKIN CHDR JAL SNFL SD", 108.72),
  od("3", 5, "CA", 12, "850047865441", "SMACKIN BBQ SNFL SD", 108.72)
]);
eq(mc[0].bags, 720, "McLane PackValue 12 at $108.72 is 72 bags/case (10 CA = 720)");
eq(mc[0].cases, 10, "McLane cases stay 10");
eq(mc[1].bags, 360, "McLane 5 CA at $108.72 = 360 bags");
eq(mc[0].notes.indexOf("[[PACKCLAMP:") < 0, true, "McLane priced 72ct has no pack-clamp tag");

// Per-bag rule: unit price under $60 still clamps when unitPrice/pack > $4.00
var perBag = demand("McLane", "614ALLSMACKINSU", "SE-PERBAG", [
  od("1", 2, "CA", 12, "850047865441", "SMACKIN BBQ SNFL SD", 49.20)
]);
eq(perBag[0].bags, 144, "PackValue 12 at $49.20 ($4.10/bag) still clamps to 72");

// ---- 6ct seed4 case: no live 850 fixture in the repo. A priced 6-count case
// must keep PackValue 6. Mini buckets and cashew 6-packs are other pack kinds.
var six = demand("Kroger", "KROGER", "74578-6", [
  od("1", 10, "CA", 6, "850047865441", "SMACKIN BBQ SNFL SD 6CT", 9.42)
]);
eq(six[0].cases, 10, "6ct cases stay 10");
eq(six[0].bags, 60, "6ct PackValue 6 at $9.42 is 6 bags/case");
eq(six[0].bags / six[0].cases, 6, "6ct bags per case is 6");

// ---- Missing price: keep the v346 clamp and leave a note tag
var missing = demand("McLane", "614ALLSMACKINSU", "SE-NOPRICE", [
  od("1", 10, "CA", 12, "850047865441", "SMACKIN BBQ SNFL SD", null)
]);
eq(missing[0].bags, 720, "missing price still clamps PackValue 12 to 72");
eq(missing[0].cases, 10, "missing price cases stay 10");
eq(missing[0].notes.indexOf("[[PACKCLAMP:noprice]]") >= 0, true, "missing price leaves [[PACKCLAMP:noprice]]");
eq(missing[0].notes.indexOf("[[PACK:seed4]]") === 0, true, "pack tag stays first when price is missing");

// Each-priced Target lines still use PackValue 12
var tg = demand("Target", "2241", "10002205072", [
  od("1", 24, "EA", 12, "850047865441", "SMACKIN BBQ", 1.52)
]);
eq(tg[0].bags, 24, "Target each lines still count bags = qty");
eq(tg[0].cases, 2, "Target each lines still use PackValue 12 for cases");

var src = read("sps-map.js");
eq(src.indexOf("unit >= 60 || perBag > 4") >= 0, true, "clamp uses $60 case price or $4.00 per bag");
eq(src.indexOf("if (!eaches && kind === \"seed4\" && pack < BAGS_PER_CASE) pack = BAGS_PER_CASE;") < 0, true, "unconditional v346 clamp is gone");

if (fail) { console.log(fail + " failed"); process.exit(1); }
console.log("check-pack-clamp: all passed");
