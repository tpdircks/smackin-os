/* Smackin' OS - Supplier PO list CSV export (po-export.js)
   Two downloads from the Purchasing / Supplier PO list:
     - one row per PO (what the list is showing)
     - one row per line, when supplier_pos.lines has items
   The export uses the same search box and Open / Partial / Closed / All
   filter as the table. An empty search on All is every PO.
   CSV quoting follows the make-plan helper. The file starts with a UTF-8
   BOM so Excel opens it as UTF-8. Read-only. */
(function (root, factory) {
  var api = factory(root);
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.POEXPORT = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  var HEAD = ["PO #", "Vendor", "PO date", "Status", "Expected date", "Total", "Line count", "Notes", "Created by", "Created date"];
  var LINE_HEAD = ["PO #", "Vendor", "PO date", "Item", "Description", "Qty", "Unit", "Unit cost", "Line total"];
  var ITEM_KEYS = ["item", "item_no", "itemNo", "part", "part_no", "sku", "code"];
  var DESC_KEYS = ["desc", "description", "name", "product"];
  var QTY_KEYS = ["qty", "quantity", "cases"];
  var PRICE_KEYS = ["price", "unit_price", "unitPrice", "cost"];
  var UNIT_KEYS = ["unit", "uom", "units", "u_o_m"];
  var TOT_KEYS = ["total", "line_total", "lineTotal", "amount", "ext"];
  var SHIP_KEYS = ["ship", "ship_date", "shipdate", "expected", "eta"];

  function csvCell(v) {
    var s = v == null ? "" : String(v);
    if (/^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function csvRow(cells) {
    return cells.map(csvCell).join(",");
  }
  function fileBody(text) {
    return "\uFEFF" + String(text || "");
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function stamp(d) {
    d = d || new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function fileName(prefix, d) {
    return prefix + "-" + stamp(d) + ".csv";
  }
  function pick(o, keys) {
    if (!o) return "";
    for (var i = 0; i < keys.length; i++) {
      var v = o[keys[i]];
      if (v != null && v !== "") return v;
    }
    return "";
  }
  function num(v) {
    if (v == null || v === "") return null;
    var s = String(v).replace(/[$,\s]/g, "");
    if (!s) return null;
    var n = parseFloat(s);
    return isNaN(n) ? null : n;
  }
  function money2(v) {
    var n = num(v);
    if (n == null) return v == null || v === "" ? "" : String(v);
    return n.toFixed(2);
  }
  function plainNum(v) {
    var n = num(v);
    if (n == null) return v == null || v === "" ? "" : String(v);
    var s = String(n);
    return s;
  }
  function linesRaw(po) {
    var cur = po && po.lines;
    if (cur == null || cur === "") return [];
    for (var i = 0; i < 2 && typeof cur === "string"; i++) {
      try { cur = JSON.parse(cur); } catch (e) { return []; }
    }
    return Array.isArray(cur) ? cur : [];
  }
  function linesOf(po) {
    return linesRaw(po).map(function (l) {
      var qty = pick(l, QTY_KEYS);
      var price = pick(l, PRICE_KEYS);
      var tot = pick(l, TOT_KEYS);
      if (tot === "" && num(qty) != null && num(price) != null) tot = num(qty) * num(price);
      return {
        item: pick(l, ITEM_KEYS),
        desc: pick(l, DESC_KEYS),
        qty: qty,
        unit: pick(l, UNIT_KEYS),
        price: price,
        tot: tot,
        ship: String(pick(l, SHIP_KEYS) || "").slice(0, 10)
      };
    });
  }
  function notesClean(n) {
    return String(n || "")
      .replace(/\[\[ETA:\d{4}-\d{2}-\d{2}\]\]/ig, " ")
      .replace(/\[\[STATUS:[^\]]*\]\]/ig, " ")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/^\s+|\s+$/g, "");
  }
  function etaOf(n) {
    var m = /\[\[ETA:(\d{4}-\d{2}-\d{2})\]\]/i.exec(String(n || ""));
    return m ? m[1] : "";
  }
  function purchasingStatus(notes) {
    try {
      if (root.POSTATUS && typeof root.POSTATUS.statusLabel === "function") {
        return root.POSTATUS.statusLabel(notes) || "";
      }
    } catch (e) {}
    var m = /\[\[STATUS:\s*([^\]\r\n]{1,40}?)\s*\]\]/i.exec(String(notes || ""));
    return m ? m[1].replace(/\s+/g, " ").trim() : "";
  }
  function derivedStatus(po) {
    var st = null;
    try {
      if (root.POSTATUS && typeof root.POSTATUS.statusOf === "function") st = root.POSTATUS.statusOf(po);
    } catch (e) { st = null; }
    if (!st || !st.status) return "";
    if (st.status === "partial") return "Partially received";
    if (st.status === "closed") {
      if (st.reason && st.reason !== "Received") return "Closed - " + st.reason;
      return "Closed";
    }
    if (st.status === "open") return "Open";
    return String(st.status);
  }
  function statusCell(po) {
    var derived = derivedStatus(po);
    var note = purchasingStatus(po && po.notes);
    if (derived && note) return derived + " | " + note;
    return derived || note;
  }
  function expectedDate(po, lines) {
    var eta = etaOf(po && po.notes);
    if (eta) return eta;
    var ships = [];
    (lines || []).forEach(function (l) { if (l.ship) ships.push(l.ship); });
    ships.sort();
    return ships[0] || "";
  }
  function createdBy(po) {
    var up = po && po.uploaded_by ? String(po.uploaded_by).trim() : "";
    if (up) return up;
    return po && po.prepared_by ? String(po.prepared_by).trim() : "";
  }
  function createdDate(po) {
    var s = po && po.created_at ? String(po.created_at) : "";
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    return s;
  }
  function lineCount(po, lines) {
    if (lines && lines.length) return String(lines.length);
    var n = Number(po && po.item_count);
    return n > 0 ? String(n) : "0";
  }
  function headerRow(po) {
    var lines = linesOf(po);
    return [
      po.po_num || "",
      po.vendor || "",
      po.po_date || "",
      statusCell(po),
      expectedDate(po, lines),
      money2(po.total),
      lineCount(po, lines),
      notesClean(po.notes),
      createdBy(po),
      createdDate(po)
    ];
  }
  function lineRows(po) {
    var lines = linesOf(po);
    return lines.map(function (l) {
      return [
        po.po_num || "",
        po.vendor || "",
        po.po_date || "",
        l.item,
        l.desc,
        plainNum(l.qty),
        l.unit,
        plainNum(l.price),
        money2(l.tot)
      ];
    });
  }
  function headerCsv(list) {
    var rows = [csvRow(HEAD)];
    (list || []).forEach(function (po) { rows.push(csvRow(headerRow(po))); });
    return rows.join("\r\n") + "\r\n";
  }
  function linesCsv(list) {
    var rows = [csvRow(LINE_HEAD)];
    (list || []).forEach(function (po) {
      lineRows(po).forEach(function (r) { rows.push(csvRow(r)); });
    });
    return rows.join("\r\n") + "\r\n";
  }
  function haystack(s) {
    return ((s.vendor || "") + " " + (s.po_num || "") + " " + (s.file_name || "")).toLowerCase().replace(/"/g, "");
  }
  function applyQuery(list, query) {
    var q = String(query || "").toLowerCase().trim();
    var src = list || [];
    if (!q) return src.slice();
    return src.filter(function (s) { return haystack(s).indexOf(q) >= 0; });
  }
  function select(list, query, filterFn) {
    var out = (list || []).slice();
    if (typeof filterFn === "function") {
      try { out = filterFn(out) || []; } catch (e) { out = (list || []).slice(); }
    }
    return applyQuery(out, query);
  }
  function sortValue(po, key) {
    if (key === "total") return num(po.total) || 0;
    if (key === "item_count") return Number(po.item_count) || linesOf(po).length || 0;
    if (key === "po_date") return Date.parse(po.po_date) || 0;
    if (key === "created") return String(po.created_at || "");
    return String(po[key] || "").toLowerCase();
  }
  function sortPos(list, spec) {
    var key = (spec && spec.key) || "created";
    var dir = spec && spec.dir === 1 ? 1 : -1;
    return (list || []).slice().sort(function (a, b) {
      var va = sortValue(a, key), vb = sortValue(b, key);
      if (va < vb) return -dir;
      if (va > vb) return dir;
      return 0;
    });
  }
  function allPos() {
    try { return (root.DB && typeof root.DB.supplierPos === "function") ? (root.DB.supplierPos() || []) : []; }
    catch (e) { return []; }
  }
  function currentQuery() {
    try {
      var el = root.document && root.document.getElementById && root.document.getElementById("spoSearch");
      return el ? String(el.value || "") : "";
    } catch (e) { return ""; }
  }
  function sortSpec() {
    var spec = { key: "created", dir: -1 };
    try {
      var doc = root.document;
      var body = doc && doc.getElementById && doc.getElementById("spoBody");
      var table = body;
      while (table && table.tagName !== "TABLE") table = table.parentNode;
      if (!table || !table.querySelectorAll) return spec;
      var ths = table.querySelectorAll("th");
      for (var i = 0; i < ths.length; i++) {
        var oc = ths[i].getAttribute("onclick") || "";
        var m = /spoSortBy\('([^']+)'\)/.exec(oc);
        if (!m) continue;
        var text = ths[i].textContent || "";
        if (text.indexOf("\u25B2") >= 0) return { key: m[1], dir: 1 };
        if (text.indexOf("\u25BC") >= 0) return { key: m[1], dir: -1 };
      }
    } catch (e) {}
    return spec;
  }
  function pageList() {
    var filterFn = null;
    if (root.POSTATUS && typeof root.POSTATUS.filter === "function") {
      filterFn = function (list) { return root.POSTATUS.filter(list); };
    }
    return sortPos(select(allPos(), currentQuery(), filterFn), sortSpec());
  }
  function saveFile(name, body) {
    var doc = root.document;
    if (!doc || !root.Blob) return false;
    var blob = new root.Blob([body], { type: "text/csv;charset=utf-8" });
    var a = doc.createElement("a");
    var url = root.URL && root.URL.createObjectURL ? root.URL.createObjectURL(blob) : "";
    a.href = url;
    a.download = name;
    doc.body.appendChild(a);
    a.click();
    setTimeout(function () {
      try { if (url && root.URL && root.URL.revokeObjectURL) root.URL.revokeObjectURL(url); } catch (e) {}
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 0);
    return true;
  }
  function download() {
    var list = pageList();
    if (!list.length) return { ok: false, reason: "empty", count: 0, rows: 0 };
    var text = headerCsv(list);
    var name = fileName("smackin-purchase-orders");
    var saved = saveFile(name, fileBody(text));
    return { ok: saved, reason: saved ? "" : "download", count: list.length, rows: list.length, name: name, text: text };
  }
  function downloadLines() {
    var list = pageList();
    if (!list.length) return { ok: false, reason: "empty", count: 0, rows: 0 };
    var rows = 0;
    list.forEach(function (po) { rows += linesOf(po).length; });
    var text = linesCsv(list);
    if (!rows) return { ok: false, reason: "nolines", count: list.length, rows: 0, text: text };
    var name = fileName("smackin-purchase-order-lines");
    var saved = saveFile(name, fileBody(text));
    return { ok: saved, reason: saved ? "" : "download", count: list.length, rows: rows, name: name, text: text };
  }

  return {
    HEAD: HEAD,
    LINE_HEAD: LINE_HEAD,
    csvCell: csvCell,
    fileBody: fileBody,
    fileName: fileName,
    linesOf: linesOf,
    headerCsv: headerCsv,
    linesCsv: linesCsv,
    applyQuery: applyQuery,
    select: select,
    sortPos: sortPos,
    notesClean: notesClean,
    statusCell: statusCell,
    download: download,
    downloadLines: downloadLines
  };
});
