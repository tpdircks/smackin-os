/* Shared retail build-priority pins for Home (home-week.js) and the TV board
   (tv-board.js). Applied after the date sort. Each PO moves to directly after
   its anchor when both are on the list. If the anchor is missing, the previous
   pin in the chain is used. If none of those anchors are present, the PO stays
   in its date position. */
(function (root) {
  "use strict";

  // Troy, 2026-12-30: build KeHE 4088170, Hy-Vee 407108, and Georgia Wholesale
  // P00634 right after Target 10002257202 so they can ship by Tue 1/5/2027.
  var PRIORITY_AFTER = [
    { po: "4088170", after: "10002257202" },
    { po: "407108", after: "4088170" },
    { po: "P00634", after: "407108" }
  ];

  function pinNorm(po) {
    var s = String(po || "").trim().toUpperCase();
    s = s.replace(/^\s*PO\b[\s#:\-]*/, "").replace(/^[#\-\s]+/, "").trim();
    s = (s.split(/[\s\/]/)[0] || "");
    s = s.split("-")[0];
    s = s.replace(/^([A-Z]*)0+(?=\d)/, "$1");
    return s;
  }

  function pinMatch(stored, wanted) {
    var a = pinNorm(stored);
    var b = pinNorm(wanted);
    return !!a && a === b;
  }

  function rowPo(row, keyFn) {
    if (typeof keyFn === "function") return keyFn(row);
    if (!row) return "";
    return row.po || row.key || row.customer_po || "";
  }

  function findIndex(rows, wanted, keyFn) {
    for (var i = 0; i < rows.length; i++) {
      if (pinMatch(rowPo(rows[i], keyFn), wanted)) return i;
    }
    return -1;
  }

  function findLastIndex(rows, wanted, keyFn) {
    for (var i = rows.length - 1; i >= 0; i--) {
      if (pinMatch(rowPo(rows[i], keyFn), wanted)) return i;
    }
    return -1;
  }

  function resolveAnchor(rows, after, keyFn) {
    var want = after;
    var guard = 0;
    while (want && guard++ < 20) {
      if (findLastIndex(rows, want, keyFn) >= 0) return want;
      var next = "";
      for (var i = 0; i < PRIORITY_AFTER.length; i++) {
        if (pinMatch(PRIORITY_AFTER[i].po, want)) { next = PRIORITY_AFTER[i].after; break; }
      }
      want = next;
    }
    return "";
  }

  function apply(rows, keyFn) {
    var list = (rows || []).slice();
    PRIORITY_AFTER.forEach(function (entry) {
      var from = findIndex(list, entry.po, keyFn);
      if (from < 0) return;
      var anchor = resolveAnchor(list, entry.after, keyFn);
      if (!anchor) return;
      var row = list.splice(from, 1)[0];
      var at = findLastIndex(list, anchor, keyFn);
      if (at < 0) {
        list.splice(from, 0, row);
        return;
      }
      list.splice(at + 1, 0, row);
    });
    return list;
  }

  var api = {
    PRIORITY_AFTER: PRIORITY_AFTER,
    pinNorm: pinNorm,
    pinMatch: pinMatch,
    apply: apply
  };
  if (root) root.RETAIL_PRIORITY = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
