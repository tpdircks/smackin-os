// v341: Core-Mark and Kroger names from live 850 ship-to names match the board names.
"use strict";
require("../sps-map.js");
require("../demand.js");
var SPS = globalThis.SPSMap, DEMAND = globalThis.DEMAND, fail = 0;
function eq(a, b, m) { if (a !== b) { fail++; console.log("FAIL", m, a, "!=", b); } else console.log("ok", m); }
eq(SPS.partnerFromId("UNKNOWNID", "CORE-MARK US, LLC"), "Core-Mark", "Core-Mark ship-to name");
eq(SPS.partnerFromId("UNKNOWNID", "Core Mark Bakersfield"), "Core-Mark", "Core Mark spaced name");
eq(SPS.partnerFromId("UNKNOWNID", "KROGER DC 123"), "The Kroger Company", "Kroger ship-to name");
eq(SPS.partnerFromId("614ALLSMACKINSU", "MCLANE OHIO"), "McLane", "McLane id still wins");
eq(SPS.partnerFromId("BPRALLSMACKINSU", "THE COLONY SCHEELS"), "Scheels", "Scheels id still wins");
eq(DEMAND.partnerNorm("The Kroger Company"), DEMAND.partnerNorm("KROGER DC 123"), "Kroger partnerNorm matches");
eq(DEMAND.partnerNorm("Core-Mark"), DEMAND.partnerNorm("CORE-MARK US, LLC"), "Core-Mark partnerNorm matches");
var rows = SPS.buildDemand({ partner: "Core-Mark", partnerId: "X", po: "1", orderLines: [
  { lineNo: "1", qty: 6, uom: "CA", unitPrice: 108.72, upc: "", description: "SMACKIN SNFLWR SDS BACKYARD BBQ" },
  { lineNo: "2", qty: 1, uom: "CA", unitPrice: 108.72, upc: "", description: "SMACKIN SUNFLWR SDS LEMON PEPER" },
  { lineNo: "3", qty: 2, uom: "CA", unitPrice: 108.72, upc: "", description: "SMACKIN SNFLWR SDS ORIG" }
] }, "out");
eq(rows[0].flavor, "Backyard BBQ", "Core-Mark BBQ desc"); eq(rows[0].bags, 432, "Core-Mark 6 CA = 432 bags");
eq(rows[1].flavor, "Lemon Pepper", "Core-Mark LEMON PEPER typo desc");
eq(rows[2].flavor, "OG Original", "Core-Mark ORIG desc");
if (fail) { console.log(fail + " failed"); process.exit(1); } console.log("all passed");
