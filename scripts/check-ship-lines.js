#!/usr/bin/env node
/* Multi-line ship-to. Saves and renders in memory only. No Supabase, no test rows. */
"use strict";

var fs = require("fs");
var path = require("path");

var root = path.resolve(__dirname, "..");
var fail = [];
function eq(cond, msg) { if (!cond) fail.push(msg); }
function read(rel) { return fs.readFileSync(path.join(root, rel), "utf8"); }

var lines = require(path.join(root, "ship-lines.js"));
var lanes = require(path.join(root, "shipping-lanes.js"));
var obr = require(path.join(root, "outbound-release.js"));

function appEsc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
function trimKeep(s) { return String(s == null ? "" : s).trim(); }
function parseCsv(text) {
  var rows = [];
  var row = [];
  var cur = "";
  var q = false;
  var s = String(text);
  for (var i = 0; i < s.length; i++) {
    var c = s.charAt(i);
    if (q) {
      if (c === '"') {
        if (s.charAt(i + 1) === '"') { cur += '"'; i++; }
        else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
    else if (c !== "\r") cur += c;
  }
  if (cur.length || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

var one = "1736 S 4250 W, Salt Lake City, UT 84104";
var padded = "1736 S 4250 W          Salt Lake City, UT 84104";
var addr = "Acme Warehouse\n500 Dock St\nDallas, TX 75201";

eq(lines.html(one, appEsc) === appEsc(one), "single-line html matches the old escape");
eq(lines.html(one, appEsc).indexOf("<br>") < 0, "single-line html has no break");
eq(lines.html(padded, appEsc) === padded, "padded single-line address is unchanged");
eq(lines.labeledLines("Ship to", one).join("\n") === "Ship to: " + one, "single-line label stays one string");
eq(lines.labeledLines("Ship-to", padded)[0] === "Ship-to: " + padded, "padded label stays one string");
eq(lines.lines(one).length === 1 && lines.lines(one)[0] === one, "single-line split is the same string");

eq(lines.html(addr, appEsc) === "Acme Warehouse<br>500 Dock St<br>Dallas, TX 75201", "newlines become br");
eq(lines.html('A & B <script>\n"C"', appEsc) === "A &amp; B &lt;script><br>&quot;C&quot;", "lines are escaped before br");
eq(lines.html('A & B <script>\n"C"', appEsc).indexOf("<script>") < 0, "a tag in the address cannot run");
eq(lines.html("A\n\nB", appEsc) === "A<br><br>B", "a blank address line is kept");
eq(lines.lines("A\r\nB\rC").join("|") === "A|B|C", "CRLF is one break");
eq(lines.labeledLines("Ship-to", addr).join("\n") === "Ship-to: Acme Warehouse\n500 Dock St\nDallas, TX 75201", "pdf label is only on the first line");
eq(trimKeep("  " + addr + " \n") === addr, "save trim keeps the inner lines");
eq(trimKeep(one) === one, "save trim leaves a one-line address alone");

var calls = [];
var wrapped = lines.pdfLines(padded, 238, function (t, w) { calls.push([t, w]); return ["[" + t + "]"]; });
eq(calls.length === 1 && calls[0][0] === padded && calls[0][1] === 238, "pdf wraps a one-line address once, spaces included");
eq(wrapped.join("|") === "[" + padded + "]", "pdf result is that one wrap");
calls = [];
var multi = lines.pdfLines(addr, 200, function (t) { calls.push(t); return [t]; });
eq(calls.join("|") === "Acme Warehouse|500 Dock St|Dallas, TX 75201", "pdf wraps each entered line");
eq(multi.join("|") === calls.join("|"), "pdf keeps those lines");

eq(lines.csvCell("DC 1") === "DC 1", "plain csv cell is not quoted");
eq(lines.csvCell(one) === '"' + one + '"', "a comma in a one-line address is quoted");
eq(lines.csvCell('Dock "A"\nCity') === '"Dock ""A""\nCity"', "newline and quote stay inside one csv cell");

var form = lines.fieldHtml({
  id: "po-shipto",
  value: addr,
  previous: [one, addr],
  label: "Ship to",
  hint: "Press Enter for the next line (street, then city and ZIP).",
  pickLabel: "Use a previous ship-to",
  onpick: "UI.poShipPick(this)",
  esc: appEsc
});
eq(form.indexOf("<textarea") >= 0 && form.indexOf('id="po-shipto"') >= 0, "ship-to field is a textarea");
eq(form.indexOf("<input") < 0, "ship-to field is not a single-line input");
eq(form.indexOf(addr) >= 0 && form.indexOf("<br>") < 0, "textarea keeps the newlines");
eq(form.indexOf("Acme Warehouse / 500 Dock St / Dallas, TX 75201") >= 0, "previous list shows lines on one option");
eq(form.indexOf(one) >= 0, "previous one-line address is listed as stored");
var form1 = lines.fieldHtml({ id: "po-shipto", value: padded, label: "Ship to", esc: appEsc });
eq(form1.indexOf(">" + padded + "</textarea>") >= 0, "one-line textarea value is exact");

var rec = obr.emptyRecord({
  po: "PO-ML-1",
  customer: "Acme",
  ship_to: "  " + addr + "  ",
  carrier: "XPO",
  trailer: "T1",
  seal: "S1",
  released_by: "Michelle",
  lines: [{ flavor: "OG", lot: "L1", best_by: "2027-06-01", cases: "2" }]
});
eq(rec.ship_to === addr, "release record keeps the line breaks");
var ev = obr.evaluate(rec, { lots: {} }, "2026-12-01");
var row = obr.buildRow(rec, "REJECTED", ev, "office@example.com");
eq(row.header.ship_to === addr, "saved header keeps the line breaks");
eq(row.form_type === "outbound_trailer_release", "row is a release record, not a database write");
var csv = obr.csvText([row]);
var parsed = parseCsv(csv);
eq(parsed.length === 2, "trailer csv is one record, got " + parsed.length);
var shipCol = parsed[0].indexOf("Ship-to");
eq(shipCol >= 0 && parsed[1][shipCol] === addr, "trailer csv ship-to cell keeps the lines");
var load = obr.retailLoadFrom(rec);
eq(load.address === addr, "shipping log copy keeps the lines");

var shipCsv = lanes.csvFor([{
  ship_date: "2026-12-01",
  lane: "xpo",
  recipient: "Acme",
  address: addr,
  carrier: "XPO",
  tracking: "PRO1",
  bol_number: "BOL1",
  po_num: "PO-ML-1",
  status: "Pending",
  notes: ""
}], {});
var shipRows = parseCsv(shipCsv);
eq(shipRows.length === 2, "shipping csv is one record, got " + shipRows.length);
eq(shipRows[0][3] === "Address" && shipRows[1][3] === addr, "shipping csv address cell keeps the lines");
var accepted = lanes.validateShipment({
  lane: "xpo", ship_date: "2026-12-01", recipient: "Acme", address: addr,
  requested_by: "Michelle", contents: "OG", lot: "L1", po_num: "PO1",
  bol_number: "BOL1", pallet_count: "1", weight_lb: "100", freight_class: "70",
  seal_number: "S1", status: "Pending"
}, {});
eq(accepted === "", "a multi-line ship-to counts as filled: " + accepted);
var stillOne = lanes.validateShipment({
  lane: "xpo", ship_date: "2026-12-01", recipient: "Acme", address: one,
  requested_by: "Michelle", contents: "OG", lot: "L1", po_num: "PO1",
  bol_number: "BOL1", pallet_count: "1", weight_lb: "100", freight_class: "70",
  seal_number: "S1", status: "Pending"
}, {});
eq(stillOne === "", "a one-line address still counts as filled: " + stillOne);

var app = read("app.js");
var po = read("po-format.js");
var rel = read("outbound-release.js");
var html = read("index.html");
var sw = read("service-worker.js");
var db = read("db.js");
eq(app.indexOf('id: "po-shipto"') >= 0 && app.indexOf('<textarea id="po-shipto"') >= 0, "PO form uses the textarea");
eq(app.indexOf('<input id="po-shipto"') < 0, "PO single-line ship-to input is gone");
eq(app.indexOf('<textarea id="shl-address"') >= 0 && app.indexOf('<input id="shl-address"') < 0, "shipping log address is a textarea");
eq(app.indexOf("shipHtml(") >= 0 && app.indexOf("shipPdfLines(") >= 0, "screen and PO pdf use the line helper");
eq(app.indexOf("poShipPick") >= 0, "previous ship-to fills the textarea");
eq(po.indexOf("pdfLines") >= 0, "downloaded PO pdf uses the line helper");
eq(rel.indexOf('shipArea("ship_to"') >= 0 && rel.indexOf("labeledLines") >= 0 && rel.indexOf("shipCell") >= 0, "trailer release edits and prints lines");
eq(html.indexOf('src="ship-lines.js?b=1"') >= 0 && html.indexOf('src="app.js?b=235"') > html.indexOf("ship-lines.js"), "app cache bust and helper load first");
eq(html.indexOf('src="po-format.js?b=4"') >= 0 && html.indexOf('src="outbound-release.js?b=4"') >= 0, "print scripts busted");
eq(sw.indexOf('const CACHE = "smackin-inv-v360"') >= 0 && sw.indexOf('"./ship-lines.js"') >= 0, "service worker cache");
eq(read("build-id.txt").trim() === "smackin-inv-v360", "build id");
eq(html.indexOf('var EMBEDDED = "smackin-inv-v360"') >= 0 && read("sw-escape.js").indexOf('var EMBEDDED = "smackin-inv-v360"') >= 0, "embedded build");
eq(db.indexOf('ship_to: rec.ship_to || ""') >= 0 && db.indexOf("address: rec.address || \"\"") >= 0, "stored in the existing text columns");
eq(read("ship-lines.js").indexOf("supabase") < 0 && read("ship-lines.js").indexOf(".from(") < 0, "helper does not touch the database");

["ship-lines.js", "outbound-release.js", "scripts/check-ship-lines.js"].forEach(function (relPath) {
  var text = read(relPath);
  eq(text.indexOf("\u2014") < 0 && text.indexOf("\u2013") < 0, relPath + " dash");
});

if (fail.length) {
  fail.forEach(function (msg) { console.error("FAIL", msg); });
  process.exit(1);
}
console.log("ship-lines ok");
