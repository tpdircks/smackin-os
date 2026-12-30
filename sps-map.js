/* ============================================================================
   Smackin' OS — SPS Commerce document map (sps-map.js)
   Pure mapping for Transaction API v5 JSON (850 / 856 / 810). No network.
   Used by the browser feed and by the sps-sync Edge Function.
   ========================================================================== */
(function (root) {
  "use strict";

  var PARTNERS = {
    "614ALLSMACKINSU": "McLane",
    "614CCPSMACKINSU": "McLane",
    "BPRALLSMACKINSU": "Scheels",
    // v346: Bass Pro ships to its Prairie du Chien DC. TradingPartnerId 563ALLSMACKINSU.
    "563ALLSMACKINSU": "Bass Pro"
  };
  // Dollar Tree's bill-to on the 850 guide is Greenbrier International, Inc.
  // The ship-to is the DC (Greenbrier DC 1, Olive Branch DC 2, ...) and is not the partner.
  // Vendor 19615 is the vendor number on the 17 POs loaded 2026-12-09. DLTR is the EDI sender.
  var FLAVOR_CODES = {
    "OG Original": "S01", "Cinnamon Churro": "S02", "Backyard BBQ": "S03", "Garlic Parmesan": "S04",
    "Dill Pickle": "S05", "Cracked Pepper": "S06", "Cheddar Jalapeno": "S07", "Ranch": "S08",
    "Maple Brown Sugar": "S09", "Lemon Pepper": "S10", "Sour Cream & Onion": "S11",
    "Cheeseburger": "L25", "PCA Pizza": "L20", "Variety Pack": "VP48",
    "Cotton Candy": "L56", "Honey BBQ (A-Rod)": "L04",
    "Cashews BBQ": "NUTS-BBQ", "Cashews Cinnamon Churro": "NUTS-CINNAMONCHURRO",
    "Mini Bucket Mixed": "SMA77037"
  };
  // Same description rules as demand.js. GRL / PRM are whole words. ORIG stays last so it cannot steal a flavor above.
  // cleanFlavorText drops a stored UNMAPPED prefix, pack sizes (4Z / 4OZ), and brand/seed noise
  // (SMACKIN, SNFL, SNFLWR, SDS, SD) before these rules run.
  var DESC_RULES = [
    [/cashews?\b.*\b(bbq|backyard)\b|\b(bbq|backyard)\b.*\bcashews?\b/i, "Cashews BBQ"],
    [/cashews?\b.*\b(cinnamon|churro)\b|\b(cinnamon|churro)\b.*\bcashews?\b/i, "Cashews Cinnamon Churro"],
    [/mini\s*bucket/i, "Mini Bucket Mixed"],
    [/cotton\s*candy/i, "Cotton Candy"],
    // v328 (TSO-16): A-Rod Honey BBQ is B4-L04. It must win before the generic BBQ rule.
    [/\ba-?rod\b|honey\s*bbq/i, "Honey BBQ (A-Rod)"],
    [/cinnamon|churro|\bcn\s*chrro\b/i, "Cinnamon Churro"],
    [/garlic|parm|\bgrlc\b|prmsn|\bgrl\b|\bprm\b/i, "Garlic Parmesan"],
    [/backyard|bbq|barbe|\bbyrd\b/i, "Backyard BBQ"],
    [/dill|pickle|\bdll\b|\bpckl\b/i, "Dill Pickle"],
    [/crack|\bcrck\b|black pepper|\bcrckd\b|\bcrk\b|\bpeppr\b/i, "Cracked Pepper"],
    [/cheddar|jalap|\bchd\b|\bched\b|\bchdr\b|\bjala?\b|\bjlp\b/i, "Cheddar Jalapeno"],
    [/ranch|\brnch\b/i, "Ranch"],
    [/maple|brown sugar|\bmple\b|\bbrwn sug/i, "Maple Brown Sugar"],
    [/lemon/i, "Lemon Pepper"],
    [/sour cream|onion|s&o|sco/i, "Sour Cream & Onion"],
    [/cheeseburger/i, "Cheeseburger"],
    [/pizza|deep dish|pca/i, "PCA Pizza"],
    [/4\s*-?\s*var|variety/i, "Variety Pack"],
    [/original|\bog\b|\borig\b/i, "OG Original"]
  ];
  var BAGS_PER_CASE = 72;
  // v328 (TSO-16): exact UPCs that a description rule could misread.
  // 085007304991 is "6/12 4 oz Arod Honey BBQ" (Vistar SMA04991), item B4-L04.
  // v329: Bass Pro (563ALLSMACKINSU, Prairie du Chien DC) sends only "SMACKIN SUNFLOWER SEEDS"
  // as the description, with the flavor in ProductColorDescription. Map by UPC.
  // 860008266217 = Bass Pro SKU 4156446 GARLIC PARM 4OZ, 860008266279 = 4156448 DILL PICKLE 4OZ,
  // 850047865984 = 4156451 CHED JALAPENO 4OZ.
  var UPC_FLAVOR = {
    "085007304991": "Honey BBQ (A-Rod)",
    "860008266217": "Garlic Parmesan",
    "860008266279": "Dill Pickle",
    "850047865984": "Cheddar Jalapeno",
    // KeHE 4 oz Cinnamon Churro. UPC 860008266231, GTIN 00850047865502.
    // Same UPC is Cinnamon Churro on Target, Bass Pro, and Scheels.
    "860008266231": "Cinnamon Churro",
    "850047865502": "Cinnamon Churro"
  };
  // v328 (TSO-16): VP48 on Vistar is "54 1.5 oz Sunflower Seeds Variety Bucket"
  // (buyer SMA55729, UPC 085004786591, $45 per unit). One unit is one bucket of
  // 54 x 1.5 oz bags, the same 54 the OS uses for BUCK / VP-54. It is not a
  // 72-bag 4 oz case.
  var BAGS_PER_BUCKET15 = 54;
  var BUCKET15_UPC = { "085004786591": 1 };
  // Dollar Tree 2.75 oz. 16 bags per case. Buyer part is the DT SKU.
  // 850062557628 Lemon Pepper vendor item 210, DT SKU 437523.
  // 850062557567 Garlic Parm 202 / 437527.
  // 850062557857 Cinnamon Churro 201 / 437530.
  // 850062557901 Backyard BBQ 203 / 437535.
  var BAGS_PER_DT275 = 16;
  var DT275_UPC = {
    "850062557628": { flavor: "Lemon Pepper 2.75 oz", code: "DT275-LEMONPEPPER" },
    "850062557567": { flavor: "Garlic Parmesan 2.75 oz", code: "DT275-GARLIC" },
    "850062557857": { flavor: "Cinnamon Churro 2.75 oz", code: "DT275-CINNAMON" },
    "850062557901": { flavor: "Backyard BBQ 2.75 oz", code: "DT275-BBQ" }
  };
  var DT275_BUYER = {
    "437523": "850062557628",
    "437527": "850062557567",
    "437530": "850062557857",
    "437535": "850062557901"
  };
  var VARIETY_4PACK = ["Cinnamon Churro", "Garlic Parmesan", "Cheddar Jalapeno", "Backyard BBQ"];
  var BAGS_PER_VARIETY = 12;
  var DOC_LABEL = { "860": "860 PO Change", "850": "850 Purchase Order", "855": "855 Order Ack", "856": "856 Ship Notice", "810": "810 Invoice" };
  var FLAG_LABEL = {
    total_x100: "Invoice total is 100× the line sum. The line sum was stored.",
    total_mismatch: "Invoice total does not equal the line sum. The line sum was stored.",
    overship: "Shipped quantity is above the ordered quantity.",
    invoice_qty_mismatch: "Invoice quantity does not equal the shipped quantity.",
    price_mismatch: "Invoice price does not equal the order price.",
    uom_mismatch: "Quantity units differ, so those quantities were not compared.",
    rejected: "810 file has no line items or no summary."
  };

  function num(v) {
    if (v == null || v === "") return null;
    var n = Number(String(v).replace(/[^0-9.\-]/g, ""));
    return isFinite(n) ? n : null;
  }
  function digits(v) { return String(v == null ? "" : v).replace(/\D/g, ""); }
  function pad12(d) {
    if (!d) return "";
    if (d.length > 12) d = d.replace(/^0+/, "");
    if (d.length < 12) return d.padStart(12, "0");
    if (d.length === 12) return d;
    return d.slice(-12);
  }
  // GTIN: strip leading zeros, then pad to 12 so it matches a UPC. ConsumerPackageCode wins when present.
  function normUpc(gtin, consumer) {
    if (consumer != null && String(consumer).trim() !== "") return pad12(digits(consumer));
    return pad12(digits(gtin).replace(/^0+/, ""));
  }
  function cleanPartner(p) {
    p = String(p || "").trim();
    if (/mclane/i.test(p)) return "McLane";
    if (/scheels/i.test(p)) return "Scheels";
    if (/target/i.test(p)) return "Target";
    if (/kehe/i.test(p)) return "KeHE";
    if (/walmart/i.test(p)) return "Walmart";
    // v341: live 850s for Core-Mark and Kroger arrive on TAPI. Use the same names the board already
    // uses for their manual and SPS UI rows, so a feed re-import replaces the same rows and the
    // past-due and invoice checks match by partner. Ship-to names seen: "CORE-MARK US, LLC".
    if (/core-?\s?mark/i.test(p)) return "Core-Mark";
    if (/kroger/i.test(p)) return "The Kroger Company";
    // v346: the Bass Pro 850 ship-to is its Prairie du Chien DC. The board and the manual rows say Bass Pro.
    if (/prairie\s*du\s*chien|bass\s*pro/i.test(p)) return "Bass Pro";
    if (/dollar\s*-?\s*tree/i.test(p)) return "Dollar Tree";
    if (/greenbrier\s+international/i.test(p)) return "Dollar Tree";
    return p;
  }
  function isDollarTree(id, vendor, addresses, notes) {
    var key = String(id || "").trim().toUpperCase();
    if (PARTNERS[key] === "Dollar Tree") return true;
    if (/DLTR|DOLLARTREE|DOLLAR.?TREE/.test(key)) return true;
    if (String(vendor || "").trim() === "19615") return true;
    var names = [];
    (Array.isArray(addresses) ? addresses : []).forEach(function (a) {
      if (!a || String(a.AddressTypeCode || "").toUpperCase() === "ST") return;
      if (a.AddressName) names.push(String(a.AddressName));
    });
    if (notes) names.push(String(notes));
    var text = names.join("\n");
    if (/dollar\s*-?\s*tree/i.test(text)) return true;
    if (/greenbrier\s+international/i.test(text)) return true;
    return false;
  }
  function partnerFromId(id, shipToName, ctx) {
    ctx = ctx || {};
    if (isDollarTree(id, ctx.vendor, ctx.addresses, ctx.notes)) return "Dollar Tree";
    var key = String(id || "").trim().toUpperCase();
    if (PARTNERS[key]) return PARTNERS[key];
    var named = cleanPartner(shipToName);
    return named || String(id || "").trim();
  }
  function partnerCall(id, shipName, header, vendor) {
    var h = header || {};
    return partnerFromId(id, shipName, { vendor: vendor, addresses: h.Address, notes: joinNotes(h.Notes) });
  }
  function addr(list, code) {
    var rows = Array.isArray(list) ? list : [];
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].AddressTypeCode || "").toUpperCase() === code) return rows[i];
    }
    return null;
  }
  function addrView(row) {
    if (!row) return null;
    return { name: String(row.AddressName || "").trim(), location: String(row.AddressLocationNumber || "").trim() };
  }
  function dateByQual(dates, qual) {
    var rows = Array.isArray(dates) ? dates : [];
    for (var i = 0; i < rows.length; i++) {
      var q = String(rows[i].DateTimeQualifier == null ? "" : rows[i].DateTimeQualifier);
      if (q === qual || q.padStart(3, "0") === qual) return String(rows[i].Date || rows[i].DateTime || "");
    }
    return "";
  }
  // Same cleaner as demand.js cleanFlavorText. Keep the two copies in step.
  function cleanFlavorText(s) {
    var t = String(s || "");
    t = t.replace(/^(?:unmapped:\s*)+/i, "");
    t = t.replace(/['\u2019]/g, "");
    t = t.replace(/\b\d+(?:\.\d+)?\s*(?:oz|z)\b/ig, " ");
    t = t.replace(/\b(?:smackin|smackn|sunflower|sunflwr|snflwr|seeds|snfl|seed|sds|sd)\b/ig, " ");
    t = t.replace(/[._\-\/]+/g, " ").replace(/\s+/g, " ").trim();
    return t;
  }
  function flavorFromDesc(desc) {
    var d = cleanFlavorText(desc);
    for (var i = 0; i < DESC_RULES.length; i++) if (DESC_RULES[i][0].test(d)) return DESC_RULES[i][1];
    return "";
  }
  function isVarietyFourPack(desc) { return /4\s*-?\s*var/i.test(String(desc || "")); }
  function lineDesc(li) {
    var d = li && li.ProductOrItemDescription;
    if (Array.isArray(d) && d[0] && d[0].ProductDescription) return String(d[0].ProductDescription);
    var n = li && li.Notes;
    if (Array.isArray(n) && n[0] && n[0].Note) return String(n[0].Note);
    return "";
  }
  function retailOf(li) {
    var rows = (li && li.PriceInformation) || [];
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].PriceTypeIDCode || "").toUpperCase() === "RTL") return num(rows[i].UnitPrice);
    }
    return null;
  }
  function packOf(li) {
    var rows = li && li.PhysicalDetails;
    if (Array.isArray(rows) && rows[0] && rows[0].PackValue != null) return num(rows[0].PackValue);
    return null;
  }
  function joinNotes(notes) {
    if (!Array.isArray(notes)) return "";
    return notes.map(function (n) { return n && n.Note ? String(n.Note).trim() : ""; }).filter(Boolean).join(" ");
  }
  function money(n) {
    var v = Number(n);
    if (!isFinite(v)) return "";
    return "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function mdY(iso) {
    var m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return String(iso || "");
    return m[2].replace(/^0/, "") + "/" + m[3].replace(/^0/, "") + "/" + m[1];
  }
  function addDays(iso, days) {
    var m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m || days == null) return "";
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    d.setUTCDate(d.getUTCDate() + Number(days));
    return d.toISOString().slice(0, 10);
  }
  function near(a, b, tol) { return a != null && b != null && Math.abs(Number(a) - Number(b)) <= (tol == null ? 0.01 : tol); }
  function uniq(list) {
    var seen = {}; var out = [];
    (list || []).forEach(function (x) { if (x && !seen[x]) { seen[x] = 1; out.push(x); } });
    return out;
  }
  function round2(n) { return Math.round(Number(n) * 100) / 100; }
  // X12 810 TDS01 (Summary.TotalAmount) is N2: two implied decimal places.
  // McLane files arrive as that integer (641448 means $6,414.48) while
  // InvoiceLine.PurchasePrice is already dollars. Scale only when the raw
  // value is the line sum times 100. A total that already matches the lines,
  // or that matches neither, is left unchanged so a real mismatch still flags.
  // 850 TotalAmount is a different element and is already in dollars.
  function decode810Total(raw, lineSum) {
    if (raw == null || raw === "") return null;
    var n = num(raw);
    if (n == null) return null;
    var scaled = round2(n / 100);
    if (lineSum != null && !near(n, lineSum) && near(scaled, lineSum)) return scaled;
    return n;
  }

  // Fulfillment UI statuses verified 2026-10-30 on commerce.spscommerce.com/fulfillment
  // (Troy Dircks / SMACKIN' Sunflower Seeds). Saved is an outbound draft. Accepted
  // means the partner accepted it. There is no "Sent" status. Workflow Done shows
  // the Order document as Complete.
  var DOC_STATUS = {
    "accepted": "Accepted",
    "accepted manually": "Accepted Manually",
    "cancelled": "Cancelled",
    "canceled": "Cancelled",
    "changed": "Changed",
    "complete": "Complete",
    "done": "Complete",
    "error": "Error",
    "in transit": "In Transit",
    "new": "New",
    "not accepted": "Not Accepted",
    "open": "Open",
    "partially accepted": "Partially Accepted",
    "preview": "Preview",
    "rejected": "Rejected",
    "saved": "Saved",
    "template": "Template"
  };
  function canonDocStatus(v) {
    var s = String(v == null ? "" : v).replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
    return DOC_STATUS[s] || "";
  }
  function statusFrom(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return "";
    var keys = ["FulfillmentStatus", "DocumentStatus", "WorkflowStatus", "Status"];
    for (var i = 0; i < keys.length; i++) {
      if (obj[keys[i]] == null || typeof obj[keys[i]] === "object") continue;
      var c = canonDocStatus(obj[keys[i]]);
      if (c) return c;
    }
    return "";
  }
  function blankWorkflow() { return { order: "", ack: "", shipment: "", invoice: "" }; }
  function statusSlot(docType) {
    if (docType === "850") return "order";
    if (docType === "855") return "ack";
    if (docType === "856") return "shipment";
    if (docType === "810") return "invoice";
    return "";
  }
  function rememberStatus(state, slot, status) {
    var c = canonDocStatus(status);
    if (!state || !slot || !c) return;
    if (!state.workflow) state.workflow = blankWorkflow();
    state.workflow[slot] = c;
  }
  function takeStatus(entry, mapped) {
    return canonDocStatus(entry && entry.docStatus) || canonDocStatus(mapped && mapped.docStatus) || "";
  }

  function docKind(json) {
    var h = (json && json.Header) || {};
    if (h.OrderHeader) return "850";
    if (h.OrderAckHeader || h.OrderAcknowledgmentHeader || h.OrderAcknowledgementHeader) return "855";
    if (h.ShipmentHeader) return "856";
    if (h.InvoiceHeader) return "810";
    return "unknown";
  }

  // v346: an 860 PO change order. SPS sends it as an Order document like the 850, so it is told apart by
  // TsetPurposeCode 04 (change), a ChangeOrderSequenceNumber, or a line change code. Purpose 05 (replace)
  // is a full re-send and stays on the 850 replace path. UNVERIFIED against a live 860: none has landed in
  // sps_transactions yet, so check the first real one.
  function lineChangeCode(li) {
    var ol = (li && li.OrderLine) || {};
    var lc = li && li.LineItemChange;
    if (Array.isArray(lc)) lc = lc[0];
    return String((lc && (lc.ChangeTypeCode || lc.ChangeCode)) || ol.ChangeTypeCode || ol.LineItemChangeCode || "").trim().toUpperCase();
  }
  function isChangeOrder(oh, items) {
    if (String((oh && oh.TsetPurposeCode) || "") === "04") return true;
    if (oh && oh.ChangeOrderSequenceNumber != null && String(oh.ChangeOrderSequenceNumber) !== "") return true;
    return (items || []).some(function (li) { return !!lineChangeCode(li); });
  }
  var DELETE_CODES = { "DI": 1, "DL": 1, "CA": 1, "D": 1 };
  function lineKey(l) { return String((l && l.lineNo) || "") + "|" + String((l && (l.upc || l.buyerItem)) || ""); }
  function findLineIndex(list, l) {
    var i;
    for (i = 0; i < list.length; i++) if (l.lineNo && list[i].lineNo === l.lineNo) return i;
    for (i = 0; i < list.length; i++) if (l.upc && list[i].upc === l.upc) return i;
    for (i = 0; i < list.length; i++) if (l.buyerItem && list[i].buyerItem === l.buyerItem) return i;
    return -1;
  }
  // Merge a change order into the order lines already on the PO. Lines the 860 does not mention stay
  // exactly as they were. A change line updates quantity, unit and price. A delete code removes the line
  // and it is listed in removed so the caller can cancel (not ship) its demand row. A line the PO does not
  // have yet is added. With no earlier 850 the 860 lines are all there is.
  function mergeChangeLines(existing, incoming) {
    var out = (existing || []).map(function (l) { return Object.assign({}, l); });
    var removed = [];
    (incoming || []).forEach(function (l) {
      var idx = findLineIndex(out, l);
      var del = !!DELETE_CODES[l.change];
      if (idx < 0) { if (!del) out.push(Object.assign({}, l)); return; }
      if (del) { removed.push(lineKey(out[idx])); out.splice(idx, 1); return; }
      var prev = out[idx];
      out[idx] = Object.assign({}, prev, {
        qty: l.qty != null ? l.qty : prev.qty,
        uom: l.uom || prev.uom,
        unitPrice: l.unitPrice != null ? l.unitPrice : prev.unitPrice,
        ext: l.ext != null ? l.ext : prev.ext,
        pack: l.pack != null ? l.pack : prev.pack,
        description: l.description || prev.description,
        buyerItem: l.buyerItem || prev.buyerItem,
        change: l.change
      });
    });
    return { lines: out, removed: removed };
  }
  // One line per changed quantity or price, for History. before and after are interpret() states.
  function changeSummary(before, after) {
    var a = (before && before.orderLines) || [];
    var b = (after && after.orderLines) || [];
    var parts = [];
    b.forEach(function (l) {
      var i = findLineIndex(a, l);
      if (i < 0) { parts.push("added " + (l.description || l.buyerItem || l.upc) + " " + l.qty); return; }
      if (a[i].qty !== l.qty) parts.push((l.description || l.buyerItem || l.upc) + " qty " + a[i].qty + " to " + l.qty);
      else if (a[i].unitPrice !== l.unitPrice && l.unitPrice != null) parts.push((l.description || l.buyerItem || l.upc) + " price " + a[i].unitPrice + " to " + l.unitPrice);
    });
    a.forEach(function (l) { if (findLineIndex(b, l) < 0) parts.push("removed " + (l.description || l.buyerItem || l.upc)); });
    return parts.join("; ");
  }

  function map850(json) {
    var h = json.Header || {};
    var oh = h.OrderHeader || {};
    var ship = addrView(addr(h.Address, "ST"));
    var bill = addrView(addr(h.Address, "BT"));
    var partnerId = String(oh.TradingPartnerId || "").trim();
    var po = String(oh.PurchaseOrderNumber || "").trim();
    var items = Array.isArray(json.LineItem) ? json.LineItem : [];
    var lines = [];
    var computed = 0;
    var isChange = isChangeOrder(oh, items);
    items.forEach(function (li) {
      var ol = (li && li.OrderLine) || {};
      var qty = num(ol.OrderQty);
      var price = num(ol.PurchasePrice);
      var ext = num(ol.ExtendedItemTotal);
      if (ext == null && qty != null && price != null) ext = round2(qty * price);
      if (ext != null) computed += ext;
      lines.push({
        change: lineChangeCode(li),
        lineNo: String(ol.LineSequenceNumber || ""),
        buyerItem: String(ol.BuyerPartNumber || ""),
        upc: normUpc(ol.GTIN, ol.ConsumerPackageCode),
        qty: qty, uom: String(ol.OrderQtyUOM || "").trim(),
        unitPrice: price, ext: ext, pack: packOf(li), retail: retailOf(li),
        description: lineDesc(li), po: po
      });
    });
    var qt = (Array.isArray(h.QuantityTotals) && h.QuantityTotals[0]) || {};
    var terms = (Array.isArray(h.PaymentTerms) && h.PaymentTerms[0]) || {};
    var summary = json.Summary || {};
    return {
      docType: "850", label: DOC_LABEL[isChange ? "860" : "850"], change: isChange,
      partnerId: partnerId, partner: partnerCall(partnerId, ship && ship.name, h, oh.Vendor),
      pos: po ? [po] : [],
      vendor: String(oh.Vendor || "").trim(),
      poDate: String(oh.PurchaseOrderDate || ""),
      purpose: String(oh.TsetPurposeCode || ""),
      poType: String(oh.PrimaryPOTypeCode || ""),
      termsDays: num(terms.TermsNetDueDays),
      shipTo: ship, billTo: bill,
      // v328 (TSO-15): Target sends 037 (ship not before) and 038 (ship no
      // later than, the cancel date) instead of 010 / 001.
      dates: {
        requestedDelivery: dateByQual(h.Dates, "002"),
        requestedShip: dateByQual(h.Dates, "010") || dateByQual(h.Dates, "037"),
        cancelAfter: dateByQual(h.Dates, "001") || dateByQual(h.Dates, "038"),
        shipNotBefore: dateByQual(h.Dates, "037"),
        shipNoLater: dateByQual(h.Dates, "038")
      },
      headerNotes: joinNotes(h.Notes),
      totalQty: num(qt.Quantity), totalUom: String(qt.QuantityUOM || ""),
      weight: num(qt.Weight), volume: num(qt.Volume),
      statedTotal: summary.TotalAmount == null || summary.TotalAmount === "" ? null : num(summary.TotalAmount),
      computedTotal: round2(computed),
      lineCount: summary.TotalLineItemNumber != null ? num(summary.TotalLineItemNumber) : lines.length,
      lines: lines, shipment: null, invoice: null, reject: null,
      docStatus: statusFrom(oh) || statusFrom(h) || statusFrom(json)
    };
  }

  function map855(json) {
    var h = json.Header || {};
    var ah = h.OrderAckHeader || h.OrderAcknowledgmentHeader || h.OrderAcknowledgementHeader || {};
    var ship = addrView(addr(h.Address, "ST"));
    var partnerId = String(ah.TradingPartnerId || "").trim();
    var po = String(ah.PurchaseOrderNumber || "").trim();
    return {
      docType: "855", label: DOC_LABEL["855"],
      partnerId: partnerId, partner: partnerCall(partnerId, ship && ship.name, h, ah.Vendor),
      pos: po ? [po] : [],
      vendor: "", poDate: String(ah.PurchaseOrderDate || ""), purpose: "", poType: "", termsDays: null,
      shipTo: ship, billTo: null, dates: {}, headerNotes: joinNotes(h.Notes),
      totalQty: null, totalUom: "", weight: null, volume: null,
      statedTotal: null, computedTotal: null, lineCount: 0,
      lines: [], shipment: null, invoice: null, reject: null,
      docStatus: statusFrom(ah) || statusFrom(h) || statusFrom(json)
    };
  }

  function map856(json) {
    var h = json.Header || {};
    var sh = h.ShipmentHeader || {};
    var ship = addrView(addr(h.Address, "ST"));
    var partnerId = String(sh.TradingPartnerId || "").trim();
    var carrier = "";
    var ci = Array.isArray(h.CarrierInformation) ? h.CarrierInformation[0] : null;
    if (ci) carrier = String(ci.CarrierAlphaCode || ci.CarrierRouting || "").trim();
    var qw = (Array.isArray(h.QuantityAndWeight) && h.QuantityAndWeight[0]) || {};
    var sscc = [];
    var byPo = {};
    var pos = [];
    (Array.isArray(json.OrderLevel) ? json.OrderLevel : []).forEach(function (ol) {
      var po = String(((ol || {}).OrderHeader || {}).PurchaseOrderNumber || "").trim();
      if (po && pos.indexOf(po) < 0) pos.push(po);
      if (!byPo[po]) byPo[po] = {};
      (Array.isArray(ol.PackLevel) ? ol.PackLevel : []).forEach(function (pack) {
        var marks = (pack && pack.MarksAndNumbersCollection) || [];
        marks.forEach(function (m) { if (m && m.MarksAndNumbers1) sscc.push(String(m.MarksAndNumbers1)); });
        (Array.isArray(pack.ItemLevel) ? pack.ItemLevel : []).forEach(function (item) {
          var sl = (item && item.ShipmentLine) || {};
          var upc = normUpc(sl.GTIN, sl.ConsumerPackageCode);
          var key = upc || String(sl.BuyerPartNumber || "");
          if (!key) return;
          if (!byPo[po][key]) byPo[po][key] = {
            lineNo: "", buyerItem: String(sl.BuyerPartNumber || ""), upc: upc,
            qty: 0, uom: String(sl.ShipQtyUOM || "").trim(), unitPrice: null, ext: null,
            pack: null, retail: null, description: lineDesc(item), po: po
          };
          byPo[po][key].qty += num(sl.ShipQty) || 0;
          if (sl.ShipQtyUOM) byPo[po][key].uom = String(sl.ShipQtyUOM).trim();
        });
      });
    });
    var lines = [];
    Object.keys(byPo).forEach(function (po) {
      Object.keys(byPo[po]).forEach(function (k) { lines.push(byPo[po][k]); });
    });
    return {
      docType: "856", label: DOC_LABEL["856"],
      partnerId: partnerId, partner: partnerCall(partnerId, ship && ship.name, h, sh.Vendor),
      pos: pos, vendor: "", poDate: "", purpose: "", poType: "", termsDays: null,
      shipTo: ship, billTo: null,
      dates: {}, headerNotes: joinNotes(h.Notes),
      totalQty: null, totalUom: "", weight: num(qw.Weight), volume: null,
      statedTotal: null, computedTotal: null, lineCount: lines.length,
      lines: lines,
      shipment: {
        id: String(sh.ShipmentIdentification || "").trim(),
        shipDate: String(sh.ShipDate || ""),
        asnDate: String(sh.ShipNoticeDate || ""),
        asnTime: String(sh.ShipNoticeTime || ""),
        bol: String(sh.BillOfLadingNumber || "").trim(),
        carrier: carrier,
        cartons: num(qw.LadingQuantity),
        sscc: sscc
      },
      invoice: null, reject: null,
      docStatus: statusFrom(sh) || statusFrom(h) || statusFrom(json)
    };
  }

  function map810(json) {
    var h = json.Header || {};
    var ih = h.InvoiceHeader || {};
    var ship = addrView(addr(h.Address, "ST"));
    var partnerId = String(ih.TradingPartnerId || "").trim();
    var po = String(ih.PurchaseOrderNumber || "").trim();
    var items = Array.isArray(json.LineItem) ? json.LineItem : [];
    var summary = json.Summary;
    var reject = (!items.length || !summary || typeof summary !== "object") ? "rejected" : null;
    var lines = [];
    var computed = 0;
    if (!reject) {
      items.forEach(function (li) {
        var il = (li && li.InvoiceLine) || {};
        var qty = num(il.InvoiceQty);
        var price = num(il.PurchasePrice);
        var ext = (qty != null && price != null) ? round2(qty * price) : null;
        if (ext != null) computed += ext;
        lines.push({
          lineNo: String(il.LineSequenceNumber || ""),
          buyerItem: String(il.BuyerPartNumber || ""),
          upc: normUpc(il.GTIN, il.ConsumerPackageCode),
          qty: qty, uom: String(il.InvoiceQtyUOM || "").trim(),
          unitPrice: price, ext: ext, pack: packOf(li), retail: null,
          description: lineDesc(li), po: po
        });
      });
    }
    var terms = (Array.isArray(h.PaymentTerms) && h.PaymentTerms[0]) || {};
    var invDate = String(ih.InvoiceDate || "");
    var due = String(terms.TermsNetDueDate || "") || addDays(invDate, num(terms.TermsNetDueDays));
    var lineSum = reject ? null : round2(computed);
    var stated = reject ? null : decode810Total(summary && summary.TotalAmount, lineSum);
    return {
      docType: "810", label: DOC_LABEL["810"],
      partnerId: partnerId, partner: partnerCall(partnerId, ship && ship.name, h, ih.Vendor),
      pos: po ? [po] : [],
      vendor: "", poDate: String(ih.PurchaseOrderDate || ""), purpose: "", poType: "",
      termsDays: num(terms.TermsNetDueDays),
      shipTo: ship, billTo: addrView(addr(h.Address, "BT")),
      dates: {}, headerNotes: joinNotes(h.Notes),
      totalQty: null, totalUom: "", weight: null, volume: null,
      statedTotal: stated,
      computedTotal: lineSum,
      lineCount: lines.length, lines: lines, shipment: null,
      docStatus: statusFrom(ih) || statusFrom(h) || statusFrom(json),
      invoice: {
        number: String(ih.InvoiceNumber || "").trim(),
        date: invDate,
        bol: String(ih.BillOfLadingNumber || "").trim(),
        shipDate: String(ih.ShipDate || ""),
        due: due,
        poDate: String(ih.PurchaseOrderDate || ""),
        cartonCount: !reject && summary ? num(summary.TotalCartonCount) : null,
        stated: stated,
        computed: lineSum
      },
      reject: reject
    };
  }

  function mapDocument(json, docStatus) {
    var kind = docKind(json || {});
    var mapped;
    if (kind === "850") mapped = map850(json);
    else if (kind === "855") mapped = map855(json);
    else if (kind === "856") mapped = map856(json);
    else if (kind === "810") mapped = map810(json);
    else mapped = {
      docType: "unknown", label: "Unknown", partnerId: "", partner: "", pos: [],
      vendor: "", poDate: "", purpose: "", poType: "", termsDays: null,
      shipTo: null, billTo: null, dates: {}, headerNotes: "", totalQty: null, totalUom: "",
      weight: null, volume: null, statedTotal: null, computedTotal: null, lineCount: 0,
      lines: [], shipment: null, invoice: null, reject: null, docStatus: ""
    };
    mapped.docStatus = canonDocStatus(docStatus) || canonDocStatus(mapped.docStatus) || statusFrom(json);
    return mapped;
  }

  function stateKey(partnerId, po) { return String(partnerId || "") + "\u001f" + String(po || ""); }
  function blankState(mapped, po) {
    return {
      partnerId: mapped.partnerId || "", partner: mapped.partner || "", po: po || "",
      vendor: "", poDate: "", purpose: "", poType: "", termsDays: null,
      shipTo: null, billTo: null, dates: {}, headerNotes: "",
      totalQty: null, totalUom: "", weight: null, volume: null,
      lines: {}, orderLines: [], invoices: [], shipments: [],
      workflow: blankWorkflow()
    };
  }
  function lineSlot(state, upc, buyer) {
    var key = upc || ("item:" + (buyer || "?"));
    if (!state.lines[key]) state.lines[key] = {
      upc: upc || "", buyerItem: buyer || "", orderQty: null, orderUom: "", price: null,
      shipQty: null, shipUom: "", invoiceQty: null, invoiceUom: "", invoicePrice: null, desc: ""
    };
    return state.lines[key];
  }

  function applyMapped(state, mapped) {
    if (mapped.partner) state.partner = mapped.partner;
    if (mapped.partnerId) state.partnerId = mapped.partnerId;
    if (mapped.docType === "850") {
      state.vendor = mapped.vendor || state.vendor;
      state.poDate = mapped.poDate || state.poDate;
      state.purpose = mapped.purpose || state.purpose;
      state.poType = mapped.poType || state.poType;
      state.termsDays = mapped.termsDays != null ? mapped.termsDays : state.termsDays;
      state.shipTo = mapped.shipTo || state.shipTo;
      state.billTo = mapped.billTo || state.billTo;
      if (mapped.change && state.dates) {
        var nd = Object.assign({}, state.dates);
        Object.keys(mapped.dates || {}).forEach(function (k) { if (mapped.dates[k]) nd[k] = mapped.dates[k]; });
        state.dates = nd;
      } else state.dates = mapped.dates || state.dates;
      state.headerNotes = mapped.headerNotes || state.headerNotes;
      if (!mapped.change || mapped.totalQty != null) state.totalQty = mapped.totalQty;
      state.totalUom = mapped.totalUom || state.totalUom || "";
      state.weight = mapped.weight;
      state.volume = mapped.volume;
      var docLines = (mapped.lines || []).filter(function (l) { return !l.po || l.po === state.po; });
      if (mapped.change && (state.orderLines || []).length) {
        var merged = mergeChangeLines(state.orderLines, docLines);
        state.orderLines = merged.lines;
        state.removedLines = (state.removedLines || []).concat(merged.removed);
      } else {
        state.orderLines = mapped.change ? docLines.filter(function (l) { return !DELETE_CODES[l.change]; }) : docLines;
        state.removedLines = [];
      }
      if (mapped.change) state.changeOrders = (state.changeOrders || 0) + 1;
      Object.keys(state.lines).forEach(function (k) {
        state.lines[k].orderQty = null; state.lines[k].orderUom = ""; state.lines[k].price = null;
      });
      state.orderLines.forEach(function (l) {
        var slot = lineSlot(state, l.upc, l.buyerItem);
        slot.orderQty = (slot.orderQty || 0) + (l.qty || 0);
        slot.orderUom = l.uom || slot.orderUom;
        if (l.unitPrice != null) slot.price = l.unitPrice;
        if (l.description) slot.desc = l.description;
        if (l.buyerItem) slot.buyerItem = l.buyerItem;
      });
    } else if (mapped.docType === "856" && mapped.shipment) {
      if (mapped.shipTo) state.shipTo = mapped.shipTo;
      state.shipments.push(mapped.shipment);
      (mapped.lines || []).forEach(function (l) {
        if (l.po && l.po !== state.po) return;
        var slot = lineSlot(state, l.upc, l.buyerItem);
        slot.shipQty = (slot.shipQty || 0) + (l.qty || 0);
        slot.shipUom = l.uom || slot.shipUom;
        if (l.buyerItem) slot.buyerItem = l.buyerItem;
      });
    } else if (mapped.docType === "810" && !mapped.reject && mapped.invoice) {
      state.invoices.push(mapped.invoice);
      (mapped.lines || []).forEach(function (l) {
        if (l.po && l.po !== state.po) return;
        var slot = lineSlot(state, l.upc, l.buyerItem);
        slot.invoiceQty = (slot.invoiceQty || 0) + (l.qty || 0);
        slot.invoiceUom = l.uom || slot.invoiceUom;
        if (l.unitPrice != null) slot.invoicePrice = l.unitPrice;
      });
    }
    return state;
  }

  // entries: [{json}] oldest first. Returns { states: {key: state} }.
  function interpret(entries) {
    var states = {};
    (entries || []).forEach(function (entry) {
      var mapped = entry && entry.mapped ? entry.mapped : mapDocument(entry && entry.json, entry && entry.docStatus);
      if (mapped.reject && mapped.docType === "810") {
        var poR = (mapped.pos && mapped.pos[0]) || "";
        var keyR = stateKey(mapped.partnerId, poR);
        if (!states[keyR]) states[keyR] = blankState(mapped, poR);
        states[keyR].rejected = true;
        if (mapped.invoice) states[keyR].invoices.push(Object.assign({ rejected: true }, mapped.invoice));
        rememberStatus(states[keyR], "invoice", takeStatus(entry, mapped));
        return;
      }
      var pos = mapped.pos && mapped.pos.length ? mapped.pos : [""];
      pos.forEach(function (po) {
        var key = stateKey(mapped.partnerId, po);
        if (!states[key]) states[key] = blankState(mapped, po);
        applyMapped(states[key], mapped);
        rememberStatus(states[key], statusSlot(mapped.docType), takeStatus(entry, mapped));
      });
    });
    return { states: states };
  }

  function uomClash(a, b) {
    a = String(a || "").toUpperCase(); b = String(b || "").toUpperCase();
    return !!(a && b && a !== b);
  }

  function flagsOf(state) {
    var flags = [];
    var details = [];
    if (!state) return { flags: flags, details: details };
    if (state.rejected) {
      flags.push("rejected");
      details.push(state.po ? ("PO " + state.po + ": " + FLAG_LABEL.rejected) : FLAG_LABEL.rejected);
    }
    (state.invoices || []).forEach(function (inv) {
      if (!inv || inv.rejected || inv.stated == null || inv.computed == null) return;
      if (near(inv.stated, inv.computed)) return;
      if (near(inv.stated / 100, inv.computed)) {
        flags.push("total_x100");
        details.push("Invoice " + (inv.number || "") + " says " + money(inv.stated) + " but the lines sum to " + money(inv.computed) + " (100×).");
      } else {
        flags.push("total_mismatch");
        details.push("Invoice " + (inv.number || "") + " says " + money(inv.stated) + " but the lines sum to " + money(inv.computed) + ".");
      }
    });
    Object.keys(state.lines || {}).forEach(function (k) {
      var l = state.lines[k];
      var who = l.upc || l.buyerItem || k;
      if (l.orderQty != null && l.shipQty != null && l.shipQty > l.orderQty + 0.001) {
        if (uomClash(l.orderUom, l.shipUom)) {
          flags.push("uom_mismatch");
          details.push(who + " units differ (" + l.orderUom + " ordered, " + l.shipUom + " shipped).");
        } else {
          flags.push("overship");
          details.push(who + " shipped " + l.shipQty + " against order qty " + l.orderQty + ".");
        }
      }
      if (l.shipQty != null && l.invoiceQty != null && Math.abs(l.shipQty - l.invoiceQty) > 0.001) {
        if (uomClash(l.shipUom, l.invoiceUom)) {
          flags.push("uom_mismatch");
          details.push(who + " units differ (" + l.shipUom + " shipped, " + l.invoiceUom + " invoiced).");
        } else {
          flags.push("invoice_qty_mismatch");
          details.push(who + " invoiced " + l.invoiceQty + " against shipped " + l.shipQty + ".");
        }
      }
      if (l.price != null && l.invoicePrice != null && Math.abs(l.price - l.invoicePrice) > 0.001) {
        flags.push("price_mismatch");
        details.push(who + " order price " + money(l.price) + " vs invoice price " + money(l.invoicePrice) + ".");
      }
    });
    return { flags: uniq(flags), details: uniq(details) };
  }

  // Flags written on one stored file. Cross-document issues count only when
  // this file introduces them. A flag this file produces by itself (810 total,
  // rejected) is kept when an earlier copy already raised it, so a duplicate
  // invoice is not stored live with an empty flag list and the same note.
  function fileFlags(prevFlags, nowFlags, ownFlags) {
    var prev = prevFlags || [];
    var now = nowFlags || [];
    var out = now.filter(function (f) { return prev.indexOf(f) < 0; });
    (ownFlags || []).forEach(function (f) {
      if (now.indexOf(f) >= 0 && out.indexOf(f) < 0) out.push(f);
    });
    return out;
  }

  function buyerCode(line) {
    return String((line && (line.buyerItem || line.sku || line.vendorItem)) || "").toUpperCase();
  }
  function dt275Spec(line) {
    var upc = String((line && line.upc) || "");
    if (DT275_UPC[upc]) return DT275_UPC[upc];
    var buyer = buyerCode(line);
    var via = DT275_BUYER[buyer];
    if (via && DT275_UPC[via]) return DT275_UPC[via];
    return null;
  }
  function packKind(line) {
    var desc = String((line && line.description) || "");
    var buyer = buyerCode(line);
    if (dt275Spec(line)) return "dt275";
    if (/SMA77037/.test(buyer) || /mini\s*bucket/i.test(desc)) return "minibucket";
    if (/SMA55478|SMA55479/.test(buyer) || /\bcashews?\b/i.test(desc)) return "cashew";
    if (isBucket15(line)) return "bucket15";
    return "seed4";
  }
  function isBucket15(line) {
    var desc = String((line && line.description) || "");
    var upc = String((line && line.upc) || "");
    if (BUCKET15_UPC[upc] || /SMA55729/.test(buyerCode(line))) return true;
    return /\b54\b[^\n]*1\.5\s*oz[^\n]*bucket/i.test(desc);
  }
  function casesBags(line) {
    var qty = Number(line.qty) || 0;
    var desc = line.description || "";
    var uom = line.uom || "";
    var kind = packKind(line);
    if (kind === "dt275") {
      var spec = dt275Spec(line);
      var eaches275 = /each|^ea$|\bea\b/i.test(uom);
      var cases275, bags275;
      if (eaches275) { bags275 = qty; cases275 = Math.round(qty / BAGS_PER_DT275); }
      else { cases275 = qty; bags275 = qty * BAGS_PER_DT275; }
      return {
        flavor: spec.flavor,
        code: spec.code,
        cases: cases275, bags: bags275, components: false, pack: "dt275"
      };
    }
    if (kind === "seed4" && isVarietyFourPack(desc)) {
      return { flavor: "Variety Pack", code: FLAVOR_CODES["Variety Pack"], cases: qty, bags: 0, components: true, packQty: qty, pack: "seed4" };
    }
    // KeHE "6VAR 48PC" is one display of 48 bags. PackValue on the feed is 1,
    // and using that pack counted the display as 1 bag.
    if (/6\s*-?\s*var/i.test(desc) && /48\s*pc/i.test(desc)) {
      return {
        flavor: "Variety Pack", code: FLAVOR_CODES["Variety Pack"],
        cases: qty, bags: qty * 48, components: false, pack: "seed4"
      };
    }
    if (kind === "bucket15") {
      var units = qty;
      var eachBags = /each|^ea$|\bea\b/i.test(uom);
      return {
        flavor: "Variety Pack", code: FLAVOR_CODES["Variety Pack"],
        cases: eachBags ? Math.round(qty / BAGS_PER_BUCKET15) : units,
        bags: eachBags ? qty : units * BAGS_PER_BUCKET15,
        components: false, pack: "bucket15"
      };
    }
    var flavor = UPC_FLAVOR[String(line.upc || "")] || flavorFromDesc(desc);
    if (kind === "cashew" && flavor !== "Cashews BBQ" && flavor !== "Cashews Cinnamon Churro") {
      flavor = /churro|cinnamon|SMA55479/i.test(desc + " " + buyerCode(line)) ? "Cashews Cinnamon Churro" : "Cashews BBQ";
    }
    if (kind === "minibucket") flavor = "Mini Bucket Mixed";
    var pack = kind === "minibucket" ? 24 : ((line.pack && line.pack > 0 && kind === "seed4") ? line.pack : BAGS_PER_CASE);
    var eaches = /each|^ea$|\bea\b/i.test(uom);
    // v346: McLane sends PackValue 12 (the inner pack) on a 72-bag case priced at $108.72, so the feed counted
    // 12 bags per case. v363: clamp PackValue up to 72 only when the case price indicates a 72-count case
    // (unit price >= $60, or unitPrice/pack > $4.00 per bag). A genuine 12-count case such as Kroger
    // $18.84 stays at the feed pack. Missing price keeps the v346 clamp and tags the row.
    // Each-priced lines (Target, Bass Pro) still use PackValue.
    var packNote = "";
    if (!eaches && kind === "seed4" && pack < BAGS_PER_CASE) {
      var casePrice = line.unitPrice;
      var priceMissing = casePrice == null || casePrice === "" || !isFinite(Number(casePrice));
      if (priceMissing) {
        pack = BAGS_PER_CASE;
        packNote = "[[PACKCLAMP:noprice]]";
      } else {
        var unit = Number(casePrice);
        var perBag = pack > 0 ? unit / pack : 0;
        if (unit >= 60 || perBag > 4) pack = BAGS_PER_CASE;
      }
    }
    var cases, bags;
    if (eaches) { bags = qty; cases = Math.round(qty / pack); }
    else { cases = qty; bags = qty * pack; }
    return {
      flavor: flavor || ("UNMAPPED: " + (desc || line.buyerItem || line.upc || "line")),
      code: flavor ? (FLAVOR_CODES[flavor] || "") : "",
      cases: cases, bags: bags, components: false, pack: kind, packNote: packNote
    };
  }

  // Order document Complete is the only live close. An 856 or 810 file, a BOL,
  // or an invoice Accepted status does not close the order while the Order
  // document is still Open (or has no status). testout is never live demand.
  function orderIsComplete(state) {
    var w = (state && state.workflow) || {};
    return w.order === "Complete";
  }
  function boardStatus(state, folder) {
    if (folder !== "out") return "Test";
    if (orderIsComplete(state)) return "Complete";
    return "Open";
  }
  function stageNote(state) {
    if (orderIsComplete(state)) return "";
    var w = (state && state.workflow) || {};
    var parts = [];
    if (w.ack === "Accepted" || w.ack === "Accepted Manually") parts.push("Ack Accepted");
    else if (w.ack) parts.push("Ack " + w.ack);
    if (w.shipment === "Saved") parts.push("ASN Saved");
    else if (w.shipment === "Accepted" || w.shipment === "Accepted Manually") parts.push("ASN Accepted");
    else if (w.shipment) parts.push("ASN " + w.shipment);
    if (w.invoice === "Accepted" || w.invoice === "Accepted Manually") parts.push("Invoice Accepted");
    else if (w.invoice === "Saved" || w.invoice === "New" || w.invoice === "Open" || w.invoice === "Preview" || w.invoice === "In Transit" || w.invoice === "Partially Accepted") parts.push("Invoice pending");
    else if (w.invoice) parts.push("Invoice " + w.invoice);
    if (w.order && w.order !== "Open" && w.order !== "New" && w.order !== "Complete") parts.push("Order " + w.order);
    return parts.join(" · ");
  }
  // Build Need skips these only when a real Fulfillment status was stored.
  // A mailbox 856/810 with no status is not tagged, so those Open lines still count.
  function stageId(state) {
    if (orderIsComplete(state)) return "complete";
    var w = (state && state.workflow) || {};
    var invoiceLater = {
      "Saved": 1, "New": 1, "Open": 1, "Preview": 1, "In Transit": 1,
      "Partially Accepted": 1, "Accepted": 1, "Accepted Manually": 1, "Complete": 1
    };
    if (invoiceLater[w.invoice]) return "invoice-pending";
    if (w.shipment === "Accepted" || w.shipment === "Accepted Manually" || w.shipment === "Complete") return "asn-accepted";
    if (w.shipment === "Saved" || w.shipment === "Preview" || w.shipment === "Template") return "asn-saved";
    if (w.ack === "Accepted" || w.ack === "Accepted Manually") return "ack-accepted";
    return "open";
  }
  function stageBits(state) {
    var id = stageId(state);
    var human = stageNote(state);
    return (state.changeOrders ? " [[PO860:" + state.changeOrders + "]]" : "") + " [[SPSSTAGE:" + id + "]]" + (human ? "[[SPSNOTE:" + human + "]]" : "");
  }
  var BUILD_SKIP = { "asn-accepted": 1, "invoice-pending": 1, "complete": 1 };
  // v328 (TSO-15): a Target PO whose ship date is before this week (Monday,
  // America/Denver) is an exception, not open demand. Status is not changed;
  // Data Health lists it until SPS confirms it shipped or is still open.
  // Same rule as DEMAND.isStaleTarget in demand.js. Keep the two in step.
  function denverTodayISO(now) {
    var d = now instanceof Date ? now : new Date(now || Date.now());
    try {
      var parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
      var o = {};
      parts.forEach(function (p) { o[p.type] = p.value; });
      return o.year + "-" + o.month + "-" + o.day;
    } catch (e) { return d.toISOString().slice(0, 10); }
  }
  function isDateObj(v) {
    return Object.prototype.toString.call(v) === "[object Date]";
  }
  function lineDueISO(v) {
    if (v == null || v === "") return "";
    if (isDateObj(v)) {
      if (isNaN(v.getTime())) return "";
      return denverTodayISO(v);
    }
    var t = String(v).trim();
    if (!t) return "";
    var m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + "-" + m[2] + "-" + m[3];
    m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (!m) return "";
    var y = +m[3]; if (y < 100) y += 2000;
    return y + "-" + ("0" + m[1]).slice(-2) + "-" + ("0" + m[2]).slice(-2);
  }
  function dayISO(today) {
    if (today == null || today === "") return denverTodayISO();
    if (isDateObj(today)) {
      if (isNaN(today.getTime())) return denverTodayISO();
      return denverTodayISO(today);
    }
    var iso = lineDueISO(today);
    if (iso) return iso;
    return denverTodayISO();
  }
  function weekStartISO(today) {
    var d = new Date(dayISO(today) + "T12:00:00Z");
    if (isNaN(d.getTime())) d = new Date(denverTodayISO() + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  }
  function isStaleTarget(line, today) {
    if (!line) return false;
    var p = String(line.partner || "").trim();
    if (!(p === "2241" || /target/i.test(p))) return false;
    var st = String(line.status || "Open");
    if (st !== "Open" && st !== "New") return false;
    var due = lineDueISO(line.due_date);
    if (!due) return false;
    return due < weekStartISO(today || denverTodayISO());
  }
  function countsForBuild(line, today) {
    if (!line || String(line.status || "Open") !== "Open") return false;
    if (isStaleTarget(line, today || denverTodayISO())) return false;
    var sps = String(line.source || "") === "SPS" || String(line.imported_by || "") === "SPS Feed" || String(line.batch_id || "") === "SPS-FEED";
    if (!sps) return true;
    var m = String(line.notes || "").match(/\[\[SPSSTAGE:([a-z0-9-]+)\]\]/);
    if (!m) return true;
    return !BUILD_SKIP[m[1]];
  }
  function stageLabel(line) {
    var m = String(line && line.notes || "").match(/\[\[SPSNOTE:([\s\S]*?)\]\]/);
    return m ? m[1].trim() : "";
  }
  function isSpsOrder(o) {
    if (!o) return false;
    var by = String(o.entered_by || "");
    if (by === "SPS Feed" || by === "SPS Sync") return true;
    return /\[\[SPS\]\]/.test(String(o.notes || ""));
  }

  // v328 (TSO-15): ship and cancel dates on every SPS line (Target sends 037 / 038).
  function shipBits(state) {
    var d = (state && state.dates) || {};
    var ship = d.shipNotBefore || d.requestedShip || "";
    var cancel = d.shipNoLater || d.cancelAfter || "";
    var out = "";
    if (ship) out += " · ship " + mdY(ship);
    if (cancel) out += " · cancel " + mdY(cancel);
    return out;
  }
  function buildDemand(state, folder) {
    var live = folder === "out";
    var rows = [];
    var bits = stageBits(state);
    (state.orderLines || []).forEach(function (line) {
      var math = casesBags(line);
      var dc = (state.shipTo && (state.shipTo.location || state.shipTo.name)) || "";
      var base = {
        batch_id: live ? "SPS-FEED" : "SPS-TEST",
        batch_label: live ? "SPS" : "SPS testout",
        source: "SPS",
        partner: state.partner || "Unknown",
        po: state.po,
        dc: dc,
        uom: line.uom || "",
        unit_price: line.unitPrice || 0,
        due_date: mdY(state.dates && state.dates.requestedDelivery) || mdY(state.dates && state.dates.requestedShip) || "",
        status: boardStatus(state, folder),
        imported_by: "SPS Feed"
      };
      rows.push(Object.assign({}, base, {
        _key: "line|" + (line.lineNo || "") + "|" + (line.upc || line.buyerItem || ""),
        flavor: math.flavor, flavor_code: math.code,
        qty: line.qty || 0, cases: math.cases, bags: math.bags,
        notes: "[[PACK:" + (math.pack || "seed4") + "]]" + (math.packNote ? " " + math.packNote : "") + " [[SPSFEED:" + (line.lineNo || "") + ":" + (line.upc || "") + "]]" + bits + " " +
          (line.description || "") + (line.buyerItem ? " · buyer " + line.buyerItem : "") +
          (line.retail != null ? " · retail " + money(line.retail) : "") + shipBits(state)
      }));
      if (math.components) {
        VARIETY_4PACK.forEach(function (flavor) {
          var compBags = math.packQty * BAGS_PER_VARIETY;
          rows.push(Object.assign({}, base, {
            _key: "comp|" + (line.lineNo || "") + "|" + flavor,
            flavor: flavor, flavor_code: FLAVOR_CODES[flavor] || "",
            uom: "Bags", qty: 0, cases: compBags / BAGS_PER_CASE, bags: compBags, unit_price: 0,
            notes: "[[PACK:seed4]] [[SPSFEED:comp:" + flavor + "]]" + bits + " Variety Pack component"
          }));
        });
      }
    });
    return rows;
  }

  function noteBlock(state, flagInfo, folder) {
    var lines = [];
    if (folder !== "out") lines.push("Test file only. It is not a live warehouse order.");
    var head = "SPS " + (folder === "out" ? "live" : "testout") + " · " + (state.partner || "Partner") + " · PO " + (state.po || "");
    if (state.vendor) head += " · vendor " + state.vendor;
    lines.push(head);
    if (state.shipTo && (state.shipTo.name || state.shipTo.location)) {
      lines.push("Ship to " + (state.shipTo.name || "") + (state.shipTo.location ? " (" + state.shipTo.location + ")" : ""));
    }
    if (state.dates && state.dates.requestedDelivery) lines.push("Requested delivery " + mdY(state.dates.requestedDelivery));
    var shipOn = state.dates && (state.dates.shipNotBefore || state.dates.requestedShip);
    var cancelOn = state.dates && (state.dates.shipNoLater || state.dates.cancelAfter);
    if (shipOn) lines.push("Ship " + mdY(shipOn) + (cancelOn ? " · cancel " + mdY(cancelOn) : ""));
    else if (cancelOn) lines.push("Cancel " + mdY(cancelOn));
    var stage = stageNote(state);
    if (stage) lines.push(stage);
    var inv = (state.invoices || []).filter(function (x) { return x && !x.rejected; }).slice(-1)[0];
    if (inv) {
      var bit = "Invoice " + (inv.number || "");
      if (inv.computed != null) bit += " · line sum " + money(inv.computed);
      if (inv.stated != null && !near(inv.stated, inv.computed)) bit += " · file said " + money(inv.stated);
      lines.push(bit);
    }
    (flagInfo.details || []).slice(0, 4).forEach(function (d) { lines.push(d); });
    return "[[SPS]]\n" + lines.join("\n") + "\n[[/SPS]]";
  }
  function mergeNotes(existing, block) {
    var text = String(existing || "");
    if (/\[\[SPS\]\][\s\S]*?\[\[\/SPS\]\]/.test(text)) return text.replace(/\[\[SPS\]\][\s\S]*?\[\[\/SPS\]\]/, block).trim();
    if (!text.trim()) return block;
    return (text.trim() + "\n" + block).trim();
  }

  // Second arg used to be flag info. Flags do not close an order. Folder
  // "out" is live. Anything else, including testout, is Test.
  function lifecycle(state, folder) {
    if (folder && typeof folder !== "string") folder = "out";
    return boardStatus(state, folder || "out");
  }

  function buildOrder(state, folder, existingNotes, flagInfo) {
    flagInfo = flagInfo || flagsOf(state);
    var live = folder === "out";
    var inv = (state.invoices || []).filter(function (x) { return x && !x.rejected; }).slice(-1)[0];
    var ship = (state.shipments || []).slice(-1)[0];
    var life = boardStatus(state, folder);
    return {
      customer: state.partner || "",
      customer_po: state.po || "",
      appointment: mdY(state.dates && state.dates.requestedDelivery) || "",
      order_id: (inv && inv.number) || state.vendor || (ship && ship.id) || "",
      invoice_date: mdY(inv && inv.date) || mdY(state.poDate) || "",
      ship_date: mdY(ship && ship.shipDate) || mdY(state.dates && state.dates.requestedShip) || "",
      tracking: live && ship && ship.bol ? ship.bol : "",
      carrier: ship && ship.carrier ? ship.carrier : "",
      // Test stays Test. Live stays Open until the Order document is Complete.
      // BOL on tracking does not change this status.
      status: life,
      notes: mergeNotes(existingNotes, noteBlock(state, flagInfo, folder)),
      entered_by: "SPS Feed"
    };
  }

  function buildShipment(mapped, id, folder) {
    var s = mapped.shipment || {};
    var live = folder === "out";
    var asnStatus = canonDocStatus(mapped && mapped.docStatus);
    var logStatus = "Test";
    if (live) {
      logStatus = (asnStatus === "Accepted" || asnStatus === "Accepted Manually" || asnStatus === "Complete") ? "Shipped" : "Pending";
    }
    var bits = (mapped.lines || []).map(function (l) {
      return (l.upc || l.buyerItem || "item") + " × " + (l.qty || 0) + (l.uom ? " " + l.uom : "") + (l.po ? " (PO " + l.po + ")" : "");
    });
    var sscc = (s.sscc || []).slice(0, 20).join(", ");
    return {
      id: id,
      ship_date: mdY(s.shipDate || s.asnDate) || "",
      ship_type: live ? "856 ASN" : "856 ASN test",
      recipient: mapped.partner || "",
      address: mapped.shipTo ? ((mapped.shipTo.name || "") + (mapped.shipTo.location ? " #" + mapped.shipTo.location : "")) : "",
      carrier: s.carrier || "",
      tracking: s.bol || s.id || "",
      requested_by: "SPS Feed",
      contents: bits.join("; ").slice(0, 1800),
      lot: s.id || "",
      status: logStatus,
      cost: 0,
      notes: ("[[SPS]]\nASN " + (s.id || "") + (s.bol ? " · BOL " + s.bol : "") +
        (s.cartons != null ? " · cartons " + s.cartons : "") +
        (sscc ? "\nSSCC " + sscc : "") + "\n[[/SPS]]").slice(0, 1800),
      entered_by: "SPS Feed"
    };
  }

  function flagLabel(code) { return FLAG_LABEL[code] || code; }

  // PostgREST matches eq values that are percent-encoded as-is. Wrapping them in
  // quotes makes the quotes part of the value, so the lookup misses and every
  // SPS file inserts another order.
  function pgEq(column, value) {
    if (typeof value === "number" || (typeof value === "string" && /^-?\d+$/.test(value))) {
      return column + "=eq." + String(value);
    }
    return column + "=eq." + encodeURIComponent(String(value == null ? "" : value));
  }
  // Among duplicate SPS Feed rows for one partner+PO, keep the 850. That row's
  // notes include "vendor <number>". Later 856/810 copies can repeat that line
  // once the 850 is already stored, so the earliest of those rows is the 850.
  function spsFeedUpc(notes) {
    var m = /\[\[SPSFEED:[^:\]]*:(.*?)\]\]/.exec(String(notes || ""));
    return m ? String(m[1]).trim() : "";
  }
  // A later /out 850 for a PO that was loaded by hand (partner Dollar Tree,
  // [[SPSFEED:line:UPC]] and [[dt-load-1209]]) must update that row. Matching
  // is the UPC, so a different line number still hits the same id.
  function reuseDemandIds(planned, existing) {
    var openByUpc = {};
    (existing || []).forEach(function (row) {
      if (!row || row.id == null || row.id === "") return;
      var st = String(row.status || "Open");
      if (st !== "Open" && st !== "New") return;
      var upc = spsFeedUpc(row.notes);
      if (!upc) return;
      var tagged = /\[\[dt-load-1209\]\]/.test(String(row.notes || ""));
      var prev = openByUpc[upc];
      if (!prev || (tagged && !prev.tagged)) openByUpc[upc] = { id: row.id, tagged: tagged };
    });
    var used = {};
    var map = {};
    (planned || []).forEach(function (line) {
      var upc = spsFeedUpc(line.notes);
      var hit = upc && openByUpc[upc];
      if (!hit || used[String(hit.id)]) return;
      used[String(hit.id)] = 1;
      map[line._key] = hit.id;
    });
    return map;
  }
  // Prefer the live SPS Feed order. A hand-loaded Dollar Tree order
  // (entered_by SPS Sync, notes [[dt-load-1209]]) is the same PO and is updated in place.
  function pickExistingOrder(rows) {
    var list = (rows || []).filter(function (r) { return r && r.id != null && r.id !== ""; });
    var feed = list.filter(function (r) { return String(r.entered_by || "") === "SPS Feed"; });
    if (feed.length) return pickSpsOrderKeeper(feed);
    var manual = list.filter(function (r) { return /\[\[dt-load-1209\]\]/.test(String(r.notes || "")); });
    return manual.length ? manual[0] : null;
  }
  function pickSpsOrderKeeper(rows) {
    var list = (rows || []).filter(function (r) { return r && r.id != null && r.id !== ""; });
    if (!list.length) return null;
    var withVendor = list.filter(function (r) { return /vendor\s+\S/i.test(String(r.notes || "")); });
    var pool = (withVendor.length ? withVendor : list).slice();
    pool.sort(function (a, b) { return Number(a.id) - Number(b.id); });
    return pool[0];
  }

  var api = {
    mapDocument: mapDocument,
    interpret: interpret,
    flagsOf: flagsOf,
    fileFlags: fileFlags,
    buildOrder: buildOrder,
    buildDemand: buildDemand,
    buildShipment: buildShipment,
    canonDocStatus: canonDocStatus,
    isChangeOrder: isChangeOrder,
    mergeChangeLines: mergeChangeLines,
    changeSummary: changeSummary,
    lineKey: lineKey,
    boardStatus: boardStatus,
    lifecycle: lifecycle,
    stageNote: stageNote,
    stageId: stageId,
    stageLabel: stageLabel,
    countsForBuild: countsForBuild,
    isStaleTarget: isStaleTarget,
    weekStartISO: weekStartISO,
    isSpsOrder: isSpsOrder,
    orderIsComplete: orderIsComplete,
    partnerFromId: partnerFromId,
    normUpc: normUpc,
    flagLabel: flagLabel,
    money: money,
    stateKey: stateKey,
    pgEq: pgEq,
    pickSpsOrderKeeper: pickSpsOrderKeeper,
    reuseDemandIds: reuseDemandIds,
    pickExistingOrder: pickExistingOrder,
    DOC_LABEL: DOC_LABEL
  };
  root.SPSMap = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
