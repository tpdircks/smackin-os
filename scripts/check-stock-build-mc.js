#!/usr/bin/env node
/* Stock Build master cases for Honey BBQ (A-Rod), PCA Pizza, and Cheeseburger.
   Goal is 0 and the unit is cases. Each name is a flavor name already used
   in app.js (a demand / production flavor, or the flavorImg key). No network. */
"use strict";

var fs = require("fs");
var path = require("path");

var root = path.resolve(__dirname, "..");
var src = fs.readFileSync(path.join(root, "app.js"), "utf8");
var failed = 0;
function eq(ok, msg) {
  if (ok) return;
  failed++;
  console.error("FAIL: " + msg);
}

var WANT = ["Honey BBQ (A-Rod)", "PCA Pizza", "Cheeseburger"];

var rowRe = /\{\s*cat:"Master Case",\s*name:"([^"]*)",\s*goal:(\d+),\s*unit:"([^"]*)",\s*pallet:(\d+)\s*\}/g;
var rows = [];
var match;
while ((match = rowRe.exec(src))) {
  rows.push({
    name: match[1],
    goal: Number(match[2]),
    unit: match[3],
    pallet: Number(match[4])
  });
}

var lemonAt = -1;
rows.forEach(function (row, i) {
  if (row.name === "Lemon Pepper") lemonAt = i;
});
eq(lemonAt >= 0, "Master Case / Lemon Pepper is present");

WANT.forEach(function (name, n) {
  var row = rows[lemonAt + 1 + n];
  eq(!!row && row.name === name, name + " is the Master Case row right after Lemon Pepper");
  if (!row || row.name !== name) return;
  eq(row.goal === 0, name + " goal is 0");
  eq(row.unit === "cases", name + " unit is cases");
  eq(row.pallet === 30, name + " pallet is 30");
  eq(rows.filter(function (r) { return r.name === name; }).length === 1, name + " is listed once");
});

function norm(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
}

var sbStart = src.indexOf("const SB_ITEMS = [");
var sbEnd = src.indexOf("].map(x => Object.assign", sbStart);
eq(sbStart >= 0 && sbEnd > sbStart, "SB_ITEMS block is readable");
var elsewhere = (sbStart >= 0 && sbEnd > sbStart) ? src.slice(0, sbStart) + src.slice(sbEnd) : "";

var display = {};
function takeQuoted(block) {
  var quoted = /"([^"]+)"/g;
  var hit;
  while ((hit = quoted.exec(block))) display[hit[1]] = true;
}
var dmd = elsewhere.match(/const DMD_FLAVOR_ORDER = \[([^\]]*)\]/);
if (dmd) takeQuoted(dmd[1]);
var prod = elsewhere.match(/const PROD_FLAVORS = \[([\s\S]*?)\];/);
if (prod) {
  var named = /name:\s*"([^"]+)"/g;
  var hit;
  while ((hit = named.exec(prod[1]))) display[hit[1]] = true;
}
var byCode = elsewhere.match(/var nameByCode = \{([^}]*)\}/);
if (byCode) {
  var values = /:\s*"([^"]+)"/g;
  var hit;
  while ((hit = values.exec(byCode[1]))) display[hit[1]] = true;
}

var imgKeys = {};
var img = elsewhere.match(/const FLAVOR_IMG = \{([\s\S]*?)\n  \};/);
if (img) {
  var keys = /^\s*([a-z0-9]+)\s*:/gm;
  var hit;
  while ((hit = keys.exec(img[1]))) imgKeys[hit[1]] = true;
}
eq(Object.keys(display).length > 0 && Object.keys(imgKeys).length > 0, "flavor names elsewhere in app.js were found");

WANT.forEach(function (name) {
  var exact = Object.prototype.hasOwnProperty.call(display, name);
  var keyed = Object.prototype.hasOwnProperty.call(imgKeys, norm(name));
  eq(exact || keyed, name + " matches a flavor name used elsewhere in app.js");
});

if (failed) {
  console.error(failed + " stock build master case check(s) failed");
  process.exit(1);
}
console.log("stock build master cases ok");
