/* shipping-count.js
   ShipStation sync writes two shipping_log rows for one order: an order row
   ([[SHIPSYNC:shipstation:order:<orderId>]], usually no tracking) and a
   shipment row ([[SHIPSYNC:shipstation:shipment:<shipmentId>]], with tracking).
   Both are entered_by sync:*, status shipped, and share a recipient (the
   order number). KPI counts use one order per ship_date.
   Key: trimmed recipient when it is not blank, otherwise the SHIPSYNC marker,
   otherwise the row id. A row with none of those stays on its own.
   Team rows (entered_by is not sync:*) each count as they do today.
   Read only. No network. No writes.
*/
(function (root) {
  "use strict";

  function isSyncShip(row) {
    return /^sync:/i.test(String(row && row.entered_by || ""));
  }

  function syncOrderKey(row, idx) {
    var recipient = String(row && row.recipient != null ? row.recipient : "").trim();
    if (recipient) return "r:" + recipient;
    var notes = String(row && row.notes || "");
    var mark = notes.match(/\[\[SHIPSYNC:[^\]]+\]\]/);
    if (mark) return "m:" + mark[0];
    if (row && row.id != null && String(row.id) !== "") return "id:" + String(row.id);
    return "row:" + idx;
  }

  // One representative row per sync order per day. Team rows pass through.
  function countedShipRows(rows, dayFn) {
    var seen = {};
    var out = [];
    var dayOf = typeof dayFn === "function" ? dayFn : function (row) {
      return String(row && row.ship_date || "").slice(0, 10);
    };
    (rows || []).forEach(function (row, i) {
      if (!isSyncShip(row)) { out.push(row); return; }
      var day = dayOf(row) || "";
      var key = day + "\n" + syncOrderKey(row, i);
      if (seen[key]) return;
      seen[key] = 1;
      out.push(row);
    });
    return out;
  }

  var api = { isSyncShip: isSyncShip, syncOrderKey: syncOrderKey, countedShipRows: countedShipRows };
  if (root) root.SHIPPING_COUNT = api;
  var g = typeof globalThis !== "undefined" ? globalThis : root;
  if (g && g !== root) g.SHIPPING_COUNT = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
