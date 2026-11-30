// v329: Bass Pro 850 lines carry only "SMACKIN SUNFLOWER SEEDS"; flavor comes from the UPC.
"use strict";
require("../sps-map.js");
var SPS = globalThis.SPSMap, fail = 0;
function eq(a, b, m) { if (a !== b) { fail++; console.log("FAIL", m, a, "!=", b); } else console.log("ok", m); }
var lines = [
  { lineNo: "1", qty: 1080, uom: "EA", pack: 72, unitPrice: 1.5, upc: "860008266217", description: "SMACKIN SUNFLOWER SEEDS" },
  { lineNo: "2", qty: 720, uom: "EA", pack: 72, unitPrice: 1.5, upc: "860008266279", description: "SMACKIN SUNFLOWER SEEDS" },
  { lineNo: "3", qty: 936, uom: "EA", pack: 72, unitPrice: 1.5, upc: "850047865984", description: "SMACKIN SUNFLOWER SEEDS" }
];
var rows = SPS.buildDemand({ partner: "PRAIRIE DU CHIEN DC", partnerId: "563ALLSMACKINSU", po: "15056988", orderLines: lines }, "out");
eq(rows[0].flavor, "Garlic Parmesan", "4156446 flavor"); eq(rows[0].flavor_code, "S04", "4156446 code"); eq(rows[0].bags, 1080, "4156446 bags"); eq(rows[0].cases, 15, "4156446 cases");
eq(rows[1].flavor, "Dill Pickle", "4156448 flavor"); eq(rows[1].flavor_code, "S05", "4156448 code"); eq(rows[1].bags, 720, "4156448 bags");
eq(rows[2].flavor, "Cheddar Jalapeno", "4156451 flavor"); eq(rows[2].flavor_code, "S07", "4156451 code"); eq(rows[2].bags, 936, "4156451 bags"); eq(rows[2].cases, 13, "4156451 cases");
var arod = SPS.buildDemand({ partner: "Vistar", po: "1", orderLines: [{ lineNo: "1", qty: 2, uom: "CA", upc: "085007304991", description: "6/12 4 oz Arod Honey BBQ" }] }, "out")[0];
eq(arod.flavor, "Honey BBQ (A-Rod)", "A-Rod UPC still maps");
if (fail) { console.log(fail + " failed"); process.exit(1); } console.log("all passed");
