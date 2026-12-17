/* ============================================================================
   Smackin' OS - PO number combobox (po-combobox.js)
   Searchable type-ahead for the PO / invoice field on Receive and the
   PO # field on the Receiving Log. Options are placed supplier_pos that
   POSTATUS still calls open or partially received. Closed, cancelled, and
   aged POs stay out of the browse list.
   Picking a row writes that PO's exact po_num into the existing input
   (rl-po or r-inv) and runs the same invoice-pending handler as typing.
   A blank value is still allowed. A number that matches no open PO can
   still be saved (the PO may not be in Purchasing yet). A near-miss of an
   open PO, such as MN09126-01 for MN092126-01, must be picked or confirmed
   before save. This file does not write supplier_pos or receiving_log.
   ========================================================================== */
(function (root) {
  "use strict";

  var MAX_SHOW = 40;
  var TXT = {
    en: {
      ph: "Type a PO, supplier, or item",
      open: "Open",
      partial: "Partially received",
      closed: "Closed",
      likely: "Likely match",
      noneTitle: "No matching open PO",
      emptyList: "No open supplier POs.",
      showing: "Showing {shown} of {total}. Type to narrow.",
      more: "+{n} more",
      match: "{detail}",
      typoHint: "{typed} looks like {po} ({detail}). Pick that PO, or confirm this is a different number.",
      typoBlock: "{typed} looks like a typo of {po}. Pick that PO from the list, or confirm this is a different number. Not saved.",
      partialHint: "Not an exact open PO number. Pick one from the list, or confirm to save this text.",
      partialBlock: "{typed} is not an exact open PO number. Pick one from the list, or confirm to save this text. Not saved.",
      anyway: "Use {typed} anyway",
      confirmed: "This number will be saved as typed. It is not an exact open PO.",
      unlisted: "No matching open PO. You can still save this number if it is not in Purchasing yet.",
      closedHint: "{po} is already closed{detail}. You can still log this receipt."
    },
    es: {
      ph: "Escriba una OC, proveedor o item",
      open: "Abierta",
      partial: "Recibida en parte",
      closed: "Cerrada",
      likely: "Parece esta",
      noneTitle: "Ninguna OC abierta coincide",
      emptyList: "No hay OC abiertas de proveedor.",
      showing: "Mostrando {shown} de {total}. Escriba para reducir.",
      more: "+{n} mas",
      match: "{detail}",
      typoHint: "{typed} se parece a {po} ({detail}). Elija esa OC, o confirme que es otro numero.",
      typoBlock: "{typed} parece un error de {po}. Elija esa OC de la lista, o confirme que es otro numero. No se guardo.",
      partialHint: "No es el numero exacto de una OC abierta. Elija una de la lista, o confirme para guardar este texto.",
      partialBlock: "{typed} no es el numero exacto de una OC abierta. Elija una de la lista, o confirme para guardar este texto. No se guardo.",
      anyway: "Usar {typed} de todos modos",
      confirmed: "Este numero se guardara tal como esta. No es una OC abierta exacta.",
      unlisted: "Ninguna OC abierta coincide. Puede guardar este numero si todavia no esta en Compras.",
      closedHint: "{po} ya esta cerrada{detail}. Puede registrar este recibo igual."
    },
    pt: {
      ph: "Digite uma OC, fornecedor ou item",
      open: "Aberta",
      partial: "Recebida em parte",
      closed: "Fechada",
      likely: "Parece esta",
      noneTitle: "Nenhuma OC aberta coincide",
      emptyList: "Nao ha OC abertas de fornecedor.",
      showing: "Mostrando {shown} de {total}. Digite para reduzir.",
      more: "+{n} mais",
      match: "{detail}",
      typoHint: "{typed} parece {po} ({detail}). Escolha essa OC, ou confirme que e outro numero.",
      typoBlock: "{typed} parece um erro de {po}. Escolha essa OC na lista, ou confirme que e outro numero. Nao foi salvo.",
      partialHint: "Nao e o numero exato de uma OC aberta. Escolha uma na lista, ou confirme para salvar este texto.",
      partialBlock: "{typed} nao e o numero exato de uma OC aberta. Escolha uma na lista, ou confirme para salvar este texto. Nao foi salvo.",
      anyway: "Usar {typed} mesmo assim",
      confirmed: "Este numero sera salvo como digitado. Nao e uma OC aberta exata.",
      unlisted: "Nenhuma OC aberta coincide. Voce ainda pode salvar este numero se ele ainda nao esta em Compras.",
      closedHint: "{po} ja esta fechada{detail}. Voce ainda pode registrar este recebimento."
    }
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c];
    });
  }
  function fill(s, vars) {
    return String(s == null ? "" : s).replace(/\{(\w+)\}/g, function (_, k) {
      return vars && vars[k] != null ? String(vars[k]) : "";
    });
  }
  function text(lang, key) {
    var pack = TXT[lang] || TXT.en;
    if (pack[key] != null) return pack[key];
    return TXT.en[key] != null ? TXT.en[key] : key;
  }
  function currentLang() {
    if (typeof document === "undefined" || !document.querySelector) return "en";
    var b = document.querySelector(".lang button.active");
    var m = b && b.id ? /^lang-(en|es|pt)$/.exec(b.id) : null;
    return m ? m[1] : "en";
  }
  function normPO(s) {
    return String(s == null ? "" : s).toUpperCase().replace(/[^A-Z0-9]/g, "");
  }
  function primaryDigits(s) {
    var runs = String(s == null ? "" : s).match(/\d{5,}/g) || [];
    var best = "";
    for (var i = 0; i < runs.length; i++) if (runs[i].length > best.length) best = runs[i];
    return best;
  }
  function levenshtein(a, b) {
    if (a === b) return 0;
    var n = a.length, m = b.length;
    if (!n) return m;
    if (!m) return n;
    var prev = new Array(m + 1);
    var cur = new Array(m + 1);
    for (var j = 0; j <= m; j++) prev[j] = j;
    for (var i = 1; i <= n; i++) {
      cur[0] = i;
      for (var k = 1; k <= m; k++) {
        var cost = a.charAt(i - 1) === b.charAt(k - 1) ? 0 : 1;
        var v = prev[k] + 1;
        if (cur[k - 1] + 1 < v) v = cur[k - 1] + 1;
        if (prev[k - 1] + cost < v) v = prev[k - 1] + cost;
        cur[k] = v;
      }
      var tmp = prev;
      prev = cur;
      cur = tmp;
    }
    return prev[m];
  }
  function oneDigitOff(a, b) {
    if (!a || !b || a === b) return false;
    if (Math.abs(a.length - b.length) > 1) return false;
    if (a.length === b.length) {
      var diff = 0;
      for (var i = 0; i < a.length; i++) if (a.charAt(i) !== b.charAt(i)) diff++;
      return diff === 1;
    }
    var longer = a.length > b.length ? a : b;
    var shorter = a.length > b.length ? b : a;
    var i2 = 0, j2 = 0, skips = 0;
    while (i2 < shorter.length && j2 < longer.length) {
      if (shorter.charAt(i2) === longer.charAt(j2)) { i2++; j2++; }
      else { skips++; j2++; if (skips > 1) return false; }
    }
    return i2 === shorter.length && (skips + (longer.length - j2) === 1);
  }
  function isNear(typed, poNum) {
    var a = normPO(typed), b = normPO(poNum);
    if (!a || !b || a === b) return false;
    if (a.length >= 6 && b.length >= 6 && Math.abs(a.length - b.length) <= 2 && levenshtein(a, b) <= 2) return true;
    var da = primaryDigits(typed), db = primaryDigits(poNum);
    return !!(da && db && da !== db && da.length >= 5 && db.length >= 5 && oneDigitOff(da, db));
  }
  function linesOf(po) {
    try {
      var raw = po && po.lines;
      var l = typeof raw === "string" ? JSON.parse(raw || "[]") : (raw || []);
      return Array.isArray(l) ? l : [];
    } catch (e) { return []; }
  }
  function lineText(l) {
    if (!l) return "";
    var desc = String(l.desc || l.description || l.product || l.item || l.item_no || "").trim();
    var qty = String(l.qty != null && l.qty !== "" ? l.qty : (l.quantity != null ? l.quantity : "")).trim();
    var uom = String(l.uom || l.unit || l.unit_of_measure || "").trim();
    var bit = desc;
    if (qty) bit = (bit ? bit + " " : "") + qty;
    if (uom) bit = (bit ? bit + " " : "") + uom;
    if (bit.length > 90) bit = bit.slice(0, 87) + "...";
    return bit;
  }
  function describeLines(po, st) {
    var raw = linesOf(po);
    var flags = (st && st.lines) || [];
    var open = [], done = [];
    for (var i = 0; i < raw.length; i++) {
      var textLine = lineText(raw[i]);
      if (!textLine) continue;
      if (flags[i] && flags[i].recv) done.push(textLine);
      else open.push(textLine);
    }
    return open.concat(done);
  }
  function optionFrom(po, st) {
    var status = st && (st.status === "partial" || st.status === "closed" || st.status === "open") ? st.status : "open";
    var poNum = String(po && po.po_num || "").trim();
    var lines = describeLines(po, st);
    var vendor = String(po && po.vendor || "").trim();
    var date = String(po && po.po_date || "").slice(0, 10);
    return {
      id: String(po && po.id != null ? po.id : poNum),
      po_num: poNum,
      norm: normPO(poNum),
      vendor: vendor,
      date: date,
      status: status,
      lines: lines,
      search: [poNum, vendor, date, status].concat(lines).join(" ").toLowerCase()
    };
  }
  function byRecent(a, b) {
    var da = a.date || "", db = b.date || "";
    if (da !== db) return da < db ? 1 : -1;
    if (a.po_num === b.po_num) return 0;
    return a.po_num < b.po_num ? -1 : 1;
  }
  function collect(pos, statusFn) {
    var open = [], closed = [];
    (pos || []).forEach(function (po) {
      if (!po) return;
      var num = String(po.po_num || "").trim();
      if (!num) return;
      var st = { status: "open", lines: [] };
      try { st = (statusFn && statusFn(po)) || st; } catch (e) {}
      var opt = optionFrom(po, st);
      if (st.status === "closed") closed.push(opt);
      else open.push(opt);
    });
    open.sort(byRecent);
    closed.sort(byRecent);
    return { open: open, closed: closed };
  }
  function findExact(typed, options) {
    var n = normPO(typed);
    var raw = String(typed || "").trim().toLowerCase();
    if (!n && !raw) return null;
    for (var i = 0; i < (options || []).length; i++) {
      var o = options[i];
      if (!o) continue;
      if (o.norm === n || String(o.po_num).toLowerCase() === raw) return o;
    }
    return null;
  }
  function incomplete(typed, options) {
    var n = normPO(typed);
    if (n.length < 4 || !/\d/.test(n)) return [];
    var hits = [];
    (options || []).forEach(function (o) {
      if (o && o.norm && o.norm.indexOf(n) === 0 && o.norm !== n) hits.push(o);
    });
    return hits.length === 1 ? hits : [];
  }
  function filterOptions(options, query) {
    var raw = String(query || "").trim();
    if (!raw) return (options || []).map(function (o) { return { option: o, likely: false }; });
    var q = raw.toLowerCase();
    var nq = normPO(raw);
    var tokens = q.split(/\s+/).filter(Boolean);
    var hits = [], near = [];
    (options || []).forEach(function (o) {
      var tokenHit = tokens.every(function (t) { return o.search.indexOf(t) >= 0; });
      var numHit = !!(nq && o.norm.indexOf(nq) >= 0);
      if (tokenHit || numHit) hits.push(o);
      else if (isNear(raw, o.po_num)) near.push(o);
    });
    var inc = incomplete(raw, options);
    var seen = {}, out = [];
    function push(o, likely) {
      if (!o || seen[o.id]) return;
      seen[o.id] = 1;
      out.push({ option: o, likely: !!likely });
    }
    near.forEach(function (o) { push(o, true); });
    inc.forEach(function (o) { push(o, true); });
    hits.forEach(function (o) { push(o, false); });
    return out;
  }
  function assess(typed, options, closed) {
    var t = String(typed || "").trim();
    if (!t) return { kind: "empty" };
    var exact = findExact(t, options);
    if (exact) return { kind: "match", option: exact };
    var rows = filterOptions(options, t);
    var suggestions = rows.filter(function (r) { return r.likely; }).map(function (r) { return r.option; });
    if (suggestions.length) return { kind: "typo", suggestions: suggestions };
    if (rows.length) return { kind: "partial", matches: rows.map(function (r) { return r.option; }) };
    var closedExact = findExact(t, closed || []);
    if (closedExact) return { kind: "closed", option: closedExact };
    return { kind: "unlisted" };
  }
  function detailOf(o) {
    if (!o) return "";
    var bits = [];
    if (o.vendor) bits.push(o.vendor);
    if (o.lines && o.lines[0]) bits.push(o.lines[0]);
    return bits.join(", ");
  }
  function saveBlockReason(typed, options, confirmedNorm, lang, closed) {
    var v = assess(typed, options, closed);
    if (v.kind !== "typo" && v.kind !== "partial") return "";
    if (confirmedNorm && confirmedNorm === normPO(typed)) return "";
    if (v.kind === "typo") {
      var po = v.suggestions[0] ? v.suggestions[0].po_num : "";
      return fill(text(lang, "typoBlock"), { typed: String(typed || "").trim(), po: po });
    }
    return fill(text(lang, "partialBlock"), { typed: String(typed || "").trim() });
  }
  function liveStatus(po) {
    try {
      if (root.POSTATUS && typeof root.POSTATUS.statusOf === "function") return root.POSTATUS.statusOf(po) || { status: "open", lines: [] };
    } catch (e) {}
    return { status: "open", lines: [] };
  }
  function livePos() {
    try { return (root.DB && root.DB.supplierPos) ? (root.DB.supplierPos() || []) : []; }
    catch (e) { return []; }
  }
  function catalog() { return collect(livePos(), liveStatus); }
  function findInput(typed) {
    if (typeof document === "undefined" || !document.querySelectorAll) return null;
    var nodes = document.querySelectorAll(".pocb-input");
    var t = String(typed == null ? "" : typed).trim();
    var fallback = null;
    for (var i = 0; i < nodes.length; i++) {
      if (!fallback) fallback = nodes[i];
      if (String(nodes[i].value || "").trim() === t) return nodes[i];
    }
    return fallback;
  }
  function saveBlock(value) {
    var cat = catalog();
    var input = findInput(value);
    var confirmed = input ? (input.getAttribute("data-pocb-ok") || "") : "";
    return saveBlockReason(value, cat.open, confirmed, currentLang(), cat.closed);
  }
  function supplierBad(name) {
    try {
      if (root.RECVSOP && typeof root.RECVSOP.supplierBad === "function") return !!root.RECVSOP.supplierBad(name);
    } catch (e) {}
    var s = String(name == null ? "" : name).trim();
    return !s || s.toLowerCase() === "unknown";
  }
  function syncSave(input) {
    if (!input || typeof document === "undefined") return;
    var which = input.id === "rl-po" ? "rl" : (input.id === "r-inv" ? "r" : "");
    if (!which) return;
    var btn = document.getElementById(which === "rl" ? "rl-save" : "r-save");
    var sup = document.getElementById(which === "rl" ? "rl-supplier" : "r-sup");
    if (!btn) return;
    btn.disabled = !!saveBlock(input.value) || !!(sup && supplierBad(sup.value));
  }
  function fieldHtml(opts) {
    opts = opts || {};
    var id = String(opts.id || "po-combo");
    var value = opts.value == null ? "" : String(opts.value);
    var lang = currentLang();
    return '<div class="pocb" data-pocb="' + esc(id) + '">' +
      '<input id="' + esc(id) + '" class="pocb-input" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="pocb-list-' + esc(id) + '" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="' + esc(text(lang, "ph")) + '" value="' + esc(value) + '" oninput="UI.recvInvoiceTyped()">' +
      '<div class="pocb-pop" id="pocb-pop-' + esc(id) + '" hidden>' +
        '<ul class="pocb-list" id="pocb-list-' + esc(id) + '" role="listbox"></ul>' +
      "</div>" +
      '<p class="pocb-hint" id="pocb-hint-' + esc(id) + '" aria-live="polite"></p>' +
      '<button type="button" class="ghost sm pocb-anyway" id="pocb-anyway-' + esc(id) + '" hidden></button>' +
    "</div>";
  }
  function summaryText(o, lang) {
    var lines = (o && o.lines) || [];
    var shown = lines.slice(0, 2);
    var extra = lines.length - shown.length;
    var body = shown.join(" | ");
    if (extra > 0) body = (body ? body + " " : "") + fill(text(lang, "more"), { n: extra });
    return body;
  }
  function statusLabel(status, lang) {
    if (status === "partial") return text(lang, "partial");
    if (status === "closed") return text(lang, "closed");
    return text(lang, "open");
  }

  function wire(scope) {
    if (typeof document === "undefined") return;
    var rootEl = scope && scope.querySelectorAll ? scope : document;
    var boxes = rootEl.querySelectorAll ? rootEl.querySelectorAll(".pocb") : [];
    for (var i = 0; i < boxes.length; i++) bindBox(boxes[i]);
    bindDoc();
  }
  var docBound = false;
  function bindDoc() {
    if (docBound) return;
    docBound = true;
    document.addEventListener("pointerdown", function (e) {
      var boxes = document.querySelectorAll(".pocb");
      for (var i = 0; i < boxes.length; i++) {
        if (boxes[i].contains(e.target)) continue;
        if (boxes[i].__pocbClose) boxes[i].__pocbClose();
      }
    }, true);
  }
  function bindBox(box) {
    if (!box || box.getAttribute("data-pocb-wired") === "1") return;
    var input = box.querySelector(".pocb-input");
    var pop = box.querySelector(".pocb-pop");
    var list = box.querySelector(".pocb-list");
    var hint = box.querySelector(".pocb-hint");
    var anyway = box.querySelector(".pocb-anyway");
    if (!input || !pop || !list || !hint || !anyway) return;
    box.setAttribute("data-pocb-wired", "1");
    var active = -1;
    var items = [];
    var picking = false;

    function close() {
      pop.hidden = true;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
    }
    box.__pocbClose = close;
    function open() {
      pop.hidden = false;
      input.setAttribute("aria-expanded", "true");
    }
    function supplierEl() {
      if (input.id === "rl-po") return document.getElementById("rl-supplier");
      if (input.id === "r-inv") return document.getElementById("r-sup");
      return null;
    }
    function fillSupplier(opt) {
      var sup = supplierEl();
      if (!sup || String(sup.value || "").trim() || !opt || !opt.vendor) return;
      if (supplierBad(opt.vendor)) return;
      sup.value = opt.vendor;
      try { sup.dispatchEvent(new Event("input", { bubbles: true })); } catch (e) {}
    }
    function rowsFor(cat) {
      var rows = filterOptions(cat.open, input.value);
      rows.forEach(function (r) { r.closed = false; });
      if (String(input.value || "").trim() && !rows.length) {
        var exact = findExact(input.value, cat.closed);
        if (exact) rows = [{ option: exact, likely: false, closed: true }];
      }
      return rows;
    }
    function paintHint(cat) {
      var lang = currentLang();
      var v = assess(input.value, cat.open, cat.closed);
      var confirmed = input.getAttribute("data-pocb-ok") || "";
      hint.className = "pocb-hint";
      anyway.hidden = true;
      anyway.textContent = "";
      if ((v.kind === "typo" || v.kind === "partial") && confirmed && confirmed === normPO(input.value)) {
        hint.className = "pocb-hint warn";
        hint.textContent = text(lang, "confirmed");
        return v;
      }
      if (v.kind === "match") {
        var d = detailOf(v.option);
        var st = statusLabel(v.option.status, lang);
        hint.className = "pocb-hint match";
        hint.textContent = [d, st].filter(Boolean).join(" | ");
        return v;
      }
      if (v.kind === "typo") {
        var sug = v.suggestions[0];
        hint.className = "pocb-hint bad";
        hint.textContent = fill(text(lang, "typoHint"), { typed: String(input.value || "").trim(), po: sug ? sug.po_num : "", detail: detailOf(sug) || statusLabel(sug && sug.status, lang) });
        anyway.hidden = false;
        anyway.textContent = fill(text(lang, "anyway"), { typed: String(input.value || "").trim() });
        return v;
      }
      if (v.kind === "partial") {
        hint.className = "pocb-hint warn";
        hint.textContent = text(lang, "partialHint");
        anyway.hidden = false;
        anyway.textContent = fill(text(lang, "anyway"), { typed: String(input.value || "").trim() });
        return v;
      }
      if (v.kind === "closed") {
        var extra = detailOf(v.option);
        hint.className = "pocb-hint warn";
        hint.textContent = fill(text(lang, "closedHint"), { po: v.option.po_num, detail: extra ? " (" + extra + ")" : "" });
        return v;
      }
      if (v.kind === "unlisted") {
        hint.className = "pocb-hint warn";
        hint.textContent = text(lang, "unlisted");
        return v;
      }
      hint.textContent = "";
      return v;
    }
    function renderList() {
      var lang = currentLang();
      var cat = catalog();
      var rows = rowsFor(cat);
      var total = rows.length;
      var slice = rows.slice(0, MAX_SHOW);
      items = slice.map(function (r) { return r.option; });
      if (items.length === 1) active = 0;
      else if (active >= items.length) active = -1;
      var html = "";
      if (!slice.length) {
        var emptyKey = cat.open.length ? "noneTitle" : "emptyList";
        html = '<li class="pocb-empty" role="presentation">' + esc(text(lang, emptyKey)) + "</li>";
      } else {
        slice.forEach(function (row, idx) {
          var o = row.option;
          var on = idx === active;
          var id = "pocb-opt-" + input.id + "-" + idx;
          html += '<li role="presentation"><button type="button" class="pocb-opt' + (on ? " is-active" : "") + '" role="option" id="' + id + '" data-pocb-idx="' + idx + '" aria-selected="' + (on ? "true" : "false") + '">' +
            '<span class="pocb-po">' + esc(o.po_num) + "</span> " +
            '<span class="pill ' + (o.status === "partial" ? "partial" : (o.status === "closed" ? "ok" : "low")) + '">' + esc(statusLabel(o.status, lang)) + "</span>" +
            (row.likely ? ' <span class="tag">' + esc(text(lang, "likely")) + "</span>" : "") +
            '<div class="pocb-meta">' + esc([o.vendor, o.date].filter(Boolean).join(" | ")) + "</div>" +
            (summaryText(o, lang) ? '<div class="pocb-meta">' + esc(summaryText(o, lang)) + "</div>" : "") +
            "</button></li>";
        });
        if (total > slice.length) {
          html += '<li class="pocb-empty" role="presentation">' + esc(fill(text(lang, "showing"), { shown: slice.length, total: total })) + "</li>";
        }
      }
      list.innerHTML = html;
      if (active >= 0) input.setAttribute("aria-activedescendant", "pocb-opt-" + input.id + "-" + active);
      else input.removeAttribute("aria-activedescendant");
      var current = active >= 0 ? document.getElementById("pocb-opt-" + input.id + "-" + active) : null;
      if (current && current.scrollIntoView) {
        try { current.scrollIntoView({ block: "nearest" }); } catch (e) {}
      }
      paintHint(cat);
      syncSave(input);
      return cat;
    }
    function selectAt(idx) {
      var o = items[idx];
      if (!o) return;
      picking = true;
      input.value = o.po_num;
      input.removeAttribute("data-pocb-ok");
      try { input.dispatchEvent(new Event("input", { bubbles: true })); } catch (e) {}
      fillSupplier(o);
      picking = false;
      close();
      renderList();
      try { input.focus(); } catch (e2) {}
    }
    function move(delta) {
      if (pop.hidden) open();
      if (!items.length) return;
      if (active < 0) active = delta > 0 ? 0 : items.length - 1;
      else active = Math.max(0, Math.min(items.length - 1, active + delta));
      renderList();
    }
    input.addEventListener("focus", function () { open(); renderList(); });
    input.addEventListener("click", function () { open(); renderList(); });
    input.addEventListener("input", function () {
      if (!picking) input.removeAttribute("data-pocb-ok");
      active = -1;
      if (!picking) open();
      renderList();
    });
    input.addEventListener("keydown", function (e) {
      var key = e.key;
      if (key === "ArrowDown") { e.preventDefault(); move(1); return; }
      if (key === "ArrowUp") { e.preventDefault(); move(-1); return; }
      if (key === "Escape") { close(); return; }
      if (key === "Tab") { close(); return; }
      if (key === "Enter") {
        if (pop.hidden) { open(); renderList(); e.preventDefault(); return; }
        if (active >= 0 && items[active]) { e.preventDefault(); selectAt(active); return; }
        if (items.length === 1) { e.preventDefault(); selectAt(0); }
      }
    });
    input.addEventListener("blur", function () {
      var cat = catalog();
      var v = assess(input.value, cat.open, cat.closed);
      if (v.kind === "match" && input.value !== v.option.po_num) {
        picking = true;
        input.value = v.option.po_num;
        try { input.dispatchEvent(new Event("input", { bubbles: true })); } catch (e) {}
        picking = false;
        renderList();
      }
    });
    list.addEventListener("pointerdown", function (e) {
      var btn = e.target && e.target.closest ? e.target.closest(".pocb-opt") : null;
      if (!btn) return;
      e.preventDefault();
      var idx = parseInt(btn.getAttribute("data-pocb-idx"), 10);
      selectAt(idx);
    });
    anyway.addEventListener("click", function () {
      input.setAttribute("data-pocb-ok", normPO(input.value));
      renderList();
      try { input.focus(); } catch (e) {}
    });
    renderList();
  }

  function busyEditing() {
    try {
      if (typeof document === "undefined" || !document.querySelector) return false;
      if (document.querySelector(".pocb-pop:not([hidden])")) return true;
      var ae = document.activeElement;
      if (ae && ae.classList && ae.classList.contains("pocb-input")) return true;
    } catch (e) {}
    return false;
  }
  if (!root.__pocbBusy) {
    root.__pocbBusy = true;
    root.SMK_BUSY = root.SMK_BUSY || [];
    root.SMK_BUSY.push(busyEditing);
  }

  var api = {
    fieldHtml: fieldHtml,
    wire: wire,
    saveBlock: saveBlock,
    busyEditing: busyEditing,
    forTest: {
      normPO: normPO,
      isNear: isNear,
      oneDigitOff: oneDigitOff,
      linesOf: linesOf,
      lineText: lineText,
      optionFrom: optionFrom,
      collect: collect,
      filterOptions: filterOptions,
      assess: assess,
      incomplete: incomplete,
      saveBlockReason: saveBlockReason,
      text: text,
      catalog: catalog
    }
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.POCOMBO = api;
})(typeof window !== "undefined" ? window : (typeof global !== "undefined" ? global : this));
