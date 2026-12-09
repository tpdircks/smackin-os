#!/usr/bin/env node
/* Supplier PO CSV export. No network. */
"use strict";

var fs = require("fs");
var path = require("path");

var root = path.resolve(__dirname, "..");
var fail = [];
function eq(cond, msg) { if (!cond) fail.push(msg); }
function read(rel) { return fs.readFileSync(path.join(root, rel), "utf8"); }

var syntax = require("child_process").spawnSync(process.execPath, ["--check", path.join(root, "po-export.js")], { encoding: "utf8" });
eq(syntax.status === 0, "po-export.js syntax");
var appSyntax = require("child_process").spawnSync(process.execPath, ["--check", path.join(root, "app.js")], { encoding: "utf8" });
eq(appSyntax.status === 0, "app.js syntax");

var api = require(path.join(root, "po-export.js"));
var app = read("app.js");
var html = read("index.html");
var sw = read("service-worker.js");

eq(api.csvCell('Acme, "North"') === '"Acme, ""North"""', "quotes and commas");
eq(api.csvCell("plain") === "plain", "plain cell stays bare");
eq(api.csvCell("=cmd") === "'=cmd", "formula text is neutralized");
eq(api.csvCell("-12.50") === "-12.50", "negative amount stays numeric");
eq(api.fileBody("a").charCodeAt(0) === 0xFEFF, "utf-8 bom");
eq(/^smackin-purchase-orders-\d{4}-\d{2}-\d{2}\.csv$/.test(api.fileName("smackin-purchase-orders", new Date(2026, 11, 9))), "po filename");
eq(api.fileName("smackin-purchase-order-lines", new Date(2026, 11, 9)) === "smackin-purchase-order-lines-2026-12-09.csv", "line filename");

var po = {
  id: "1",
  vendor: 'Acme, "North"',
  po_num: "PO-100",
  po_date: "2026-03-01",
  total: "$1,234.50",
  item_count: 1,
  notes: "[[ETA:2026-04-15]] [[STATUS:Awaiting Payment]] Rush, please",
  uploaded_by: "Michelle",
  prepared_by: "Matt",
  created_at: "2026-03-02T15:04:05.000Z",
  file_name: "acme.xlsx",
  lines: JSON.stringify([
    { item: "F4-OG", desc: "Original, 4oz", qty: "10", unit: "cs", price: "1.50", total: "15" },
    { item: "BOX", description: "Mailer", qty: "2", unit_price: "3.25" }
  ])
};
var bare = {
  vendor: "Other Co",
  po_num: "PO-2",
  po_date: "2026-01-01",
  total: "10",
  notes: "no lines",
  prepared_by: "Troy",
  created_at: "2026-01-02T00:00:00.000Z",
  file_name: "other.pdf",
  lines: "[]"
};
eq(api.notesClean(po.notes) === "Rush, please", "notes drop eta and status tags");
var header = api.headerCsv([po, bare]);
eq(header.indexOf("\r\n") > 0, "crlf rows");
eq(header.indexOf("PO #,Vendor,PO date,Status,Expected date,Total,Line count,Notes,Created by,Created date\r\n") === 0, "header columns");
eq(header.indexOf('"Acme, ""North"""') >= 0, "vendor escaped in file");
eq(header.indexOf("Awaiting Payment") >= 0, "purchasing status");
eq(header.indexOf("2026-04-15") >= 0, "expected date");
eq(header.indexOf("1234.50") >= 0, "total is numeric");
eq(header.indexOf(",2,") >= 0, "line count from stored lines");
eq(header.indexOf("Rush, please") >= 0 && header.indexOf("[[ETA:") < 0, "clean notes");
eq(header.indexOf("Michelle") >= 0, "uploaded by");
eq(header.indexOf("2026-03-02") >= 0, "created date");
eq(header.indexOf("Troy") >= 0, "prepared by when upload name is empty");

var lines = api.linesCsv([po, bare]);
var lineBody = lines.split("\r\n").filter(Boolean);
eq(lineBody.length === 3, "one row per line, skip empty POs");
eq(lineBody[0] === "PO #,Vendor,PO date,Item,Description,Qty,Unit,Unit cost,Line total", "line columns");
eq(lineBody[1].indexOf("F4-OG") >= 0 && lineBody[1].indexOf('"Original, 4oz"') >= 0, "item and description");
eq(lineBody[1].indexOf(",cs,1.5,15.00") >= 0, "unit cost and line total");
eq(lineBody[2].indexOf("BOX,Mailer,2,,3.25,6.50") >= 0, "missing line total is qty times cost");

var mixed = [po, bare];
eq(api.applyQuery(mixed, "acme").length === 1, "search matches vendor");
eq(api.applyQuery(mixed, "PO-2").length === 1, "search matches po number");
eq(api.applyQuery(mixed, "  ").length === 2, "blank search is the whole list");
eq(api.applyQuery(mixed, "zz-none").length === 0, "search with no hit is empty");
var openOnly = api.select(mixed, "", function (list) { return list.filter(function (p) { return p.po_num === "PO-100"; }); });
eq(openOnly.length === 1 && openOnly[0].po_num === "PO-100", "status filter is applied");
var searched = api.select(mixed, "other", function (list) { return list; });
eq(searched.length === 1 && searched[0].po_num === "PO-2", "search applies after the filter");
var sorted = api.sortPos(mixed, { key: "po_date", dir: 1 });
eq(sorted[0].po_num === "PO-2" && sorted[1].po_num === "PO-100", "sort matches the list");

eq(app.indexOf('onclick="UI.spoCsv()"') >= 0 && app.indexOf('onclick="UI.spoCsvLines()"') >= 0, "buttons next to search");
eq(app.indexOf('id="spoSearch"') >= 0 && app.indexOf("UI.spoCsv()") > app.indexOf('id="spoSearch"') && app.indexOf("UI.spoCsv()") < app.indexOf('id="spoBody"'), "buttons sit with the search box");
["en", "es", "pt"].forEach(function (lang) { eq(app.indexOf("spoCsv:") >= 0, lang); });
eq(app.split('spoCsv:"').length === 4, "spoCsv in en es pt");
eq(app.split('spoCsvLines:"').length === 4, "spoCsvLines in en es pt");
eq(app.split('spoCsvEmpty:"').length === 4, "spoCsvEmpty in en es pt");
eq(app.split('spoCsvNoLines:"').length === 4, "spoCsvNoLines in en es pt");
eq(app.split('spoCsvDone:"').length === 4, "spoCsvDone in en es pt");
eq(app.indexOf("Descargar CSV") >= 0 && app.indexOf("Baixar CSV") >= 0, "es and pt labels");
eq(html.indexOf('po-export.js?b=1') >= 0 && html.indexOf('app.js?b=229') >= 0, "script bust");
eq(html.indexOf('var EMBEDDED = "smackin-inv-v349"') >= 0, "index embedded");
eq(sw.indexOf('"./po-export.js"') >= 0 && sw.indexOf('const CACHE = "smackin-inv-v349"') >= 0, "cache");
eq(read("build-id.txt").trim() === "smackin-inv-v349", "build id");
eq(read("sw-escape.js").indexOf('var EMBEDDED = "smackin-inv-v349"') >= 0, "escape embedded");
eq(app.indexOf("POEXPORT.download()") >= 0 && app.indexOf("POEXPORT.downloadLines()") >= 0, "app calls the module");
eq(read("po-export.js").indexOf(".insert(") < 0 && read("po-export.js").indexOf(".update(") < 0 && read("po-export.js").indexOf(".delete(") < 0, "export does not write");

if (fail.length) {
  fail.forEach(function (msg) { console.error("FAIL", msg); });
  process.exit(1);
}
console.log("po-export ok");
