/* Pallet lot and best-by on the Daily Production pallet log.
   Derived lots stay grey with a "from day" tag. A typed lot is normal text
   and is saved with lot_derived false. Best-by is never filled in. A shelf
   life hint appears only when kv_status fg_shelf_life parses, and only if
   the person taps it. */
(function (root) {
  "use strict";
  var doc = root.document;
  var TXT = {
    en: { lot: "Lot", best: "Best-by", fromDay: "from day", save: "Save lot", hint: "Suggested best-by", use: "Use", saved: "Pallet lot saved.", fail: "Pallet lot was not saved.", opt: "(optional)" },
    es: { lot: "Lote", best: "Consumir antes", fromDay: "del dia", save: "Guardar lote", hint: "Consumir antes sugerido", use: "Usar", saved: "Lote del pallet guardado.", fail: "No se guardo el lote del pallet.", opt: "(opcional)" },
    pt: { lot: "Lote", best: "Validade", fromDay: "do dia", save: "Salvar lote", hint: "Validade sugerida", use: "Usar", saved: "Lote do palete salvo.", fail: "O lote do palete nao foi salvo.", opt: "(opcional)" }
  };
  function lang() {
    if (!doc) return "en";
    var es = doc.getElementById("lang-es");
    var pt = doc.getElementById("lang-pt");
    if (es && es.classList.contains("active")) return "es";
    if (pt && pt.classList.contains("active")) return "pt";
    return "en";
  }
  function tx(k) {
    var pack = TXT[lang()] || TXT.en;
    return pack[k] || TXT.en[k] || k;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function toast(m) {
    if (!doc) return;
    var t = doc.getElementById("toast");
    if (!t) return;
    t.textContent = m;
    t.classList.add("show");
    setTimeout(function () { t.classList.remove("show"); }, 4200);
  }
  function $(id) { return doc ? doc.getElementById(id) : null; }
  function val(id) {
    var el = $(id);
    return el ? String(el.value || "").trim() : "";
  }
  function styleOnce() {
    if (!doc || $("pllot-style")) return;
    var s = doc.createElement("style");
    s.id = "pllot-style";
    s.textContent = [
      ".pl-derived{color:#6b7280}",
      ".pl-tag{display:inline-block;margin-left:4px;font-size:11px;font-weight:700;color:#1F3864;background:#e8eef6;border-radius:8px;padding:2px 6px}",
      ".pl-lot-in,.pl-best-in,#pl-lot,#pl-best{min-height:44px;font-size:16px}",
      ".pl-lot-save{min-height:44px;font-size:16px}"
    ].join("");
    doc.head.appendChild(s);
  }
  function palletsForDate() {
    var dateEl = doc.querySelector("#view input[type=date]");
    var date = dateEl && dateEl.value ? dateEl.value : new Date().toISOString().slice(0, 10);
    var rows = [];
    try { rows = root.DB && root.DB.prodPallets ? root.DB.prodPallets(date) : []; } catch (e) { rows = []; }
    return (rows || []).filter(function (p) { return (p.channel || "retail") === "retail"; });
  }
  function byId(id) {
    var rows = palletsForDate();
    for (var i = 0; i < rows.length; i++) if (String(rows[i].id) === String(id)) return rows[i];
    var all = [];
    try { all = root.DB && root.DB.prodPallets ? root.DB.prodPallets("") : []; } catch (e) { all = []; }
    if (!all.length && root.DB && root.DB.prodPallets) {
      try {
        var day = new Date().toISOString().slice(0, 10);
        all = root.DB.prodPallets(day);
      } catch (e2) { all = []; }
    }
    return null;
  }
  function suggest() {
    var FG = root.FGLOTS;
    if (!FG || typeof FG.currentRule !== "function" || typeof FG.monthsFor !== "function" || typeof FG.addMonths !== "function") return "";
    var rule = FG.currentRule();
    if (!rule) return "";
    var flavor = val("pl-flavor");
    var months = FG.monthsFor(rule, "", flavor);
    if (months == null) return "";
    var dateEl = doc.querySelector("#view input[type=date]");
    var day = dateEl && dateEl.value ? dateEl.value : new Date().toISOString().slice(0, 10);
    return FG.addMonths(day, months) || "";
  }
  function cellHtml(p) {
    var lot = p.lot || "";
    var best = p.best_by ? String(p.best_by).slice(0, 10) : "";
    var derived = p.lot_derived === true && lot;
    var lotView = derived
      ? '<span class="pl-derived">' + esc(lot) + '</span><span class="pl-tag">' + esc(tx("fromDay")) + "</span>"
      : esc(lot);
    return '<td class="pl-lot-cell">' + lotView +
      '<div><input class="pl-lot-in" data-pl-id="' + esc(p.id) + '" value="' + esc(lot) + '" autocomplete="off"></div></td>' +
      '<td class="pl-best-cell">' + esc(best) +
      '<div><input class="pl-best-in" type="date" data-pl-id="' + esc(p.id) + '" value="' + esc(best) + '"></div>' +
      '<button type="button" class="ghost sm pl-lot-save" data-pl-save="' + esc(p.id) + '">' + esc(tx("save")) + "</button></td>";
  }
  function enhanceTable() {
    var buttons = doc.querySelectorAll('#view button[onclick*="plDel"]');
    if (!buttons.length) return;
    var table = buttons[0].closest ? buttons[0].closest("table") : null;
    if (!table || !table.tHead || !table.tHead.rows[0]) return;
    var head = table.tHead.rows[0];
    if (!head.querySelector("[data-pl-h]")) {
      var lotTh = doc.createElement("th");
      lotTh.setAttribute("data-pl-h", "lot");
      lotTh.textContent = tx("lot");
      var bestTh = doc.createElement("th");
      bestTh.setAttribute("data-pl-h", "best");
      bestTh.textContent = tx("best");
      head.insertBefore(bestTh, head.lastElementChild);
      head.insertBefore(lotTh, bestTh);
    }
    var list = palletsForDate().slice().reverse();
    var map = {};
    list.forEach(function (p) { map[String(p.id)] = p; });
    for (var i = 0; i < buttons.length; i++) {
      var tr = buttons[i].closest ? buttons[i].closest("tr") : null;
      if (!tr || tr.querySelector(".pl-lot-in")) continue;
      var m = /plDel\('([^']+)'\)/.exec(buttons[i].getAttribute("onclick") || "");
      var p = m && map[m[1]];
      if (!p) continue;
      var hold = doc.createElement("tbody");
      hold.innerHTML = "<tr>" + cellHtml(p) + "</tr>";
      var lotTd = hold.firstChild.children[0];
      var bestTd = hold.firstChild.children[1];
      tr.insertBefore(bestTd, tr.lastElementChild);
      tr.insertBefore(lotTd, bestTd);
    }
  }
  function enhanceForm() {
    var notes = $("pl-notes");
    var btn = doc.querySelector('#view button[onclick*="plAdd"]');
    if (!notes || !btn || $("pl-lot")) return;
    var row = doc.createElement("div");
    row.className = "row";
    row.id = "pl-lot-row";
    var hint = suggest();
    row.innerHTML = '<div><label>' + esc(tx("lot")) + ' <span class="muted sm">' + esc(tx("opt")) + '</span></label><input id="pl-lot" autocomplete="off"></div>' +
      '<div><label>' + esc(tx("best")) + ' <span class="muted sm">' + esc(tx("opt")) + '</span></label><input id="pl-best" type="date">' +
      (hint ? '<p class="hint" id="pl-best-hint">' + esc(tx("hint")) + " " + esc(hint) + ' <button type="button" class="ghost sm" id="pl-best-use">' + esc(tx("use")) + "</button></p>" : "") +
      "</div>";
    btn.parentNode.insertBefore(row, btn);
  }
  function onView() {
    if (!doc || !$("pl-cases")) return;
    styleOnce();
    enhanceForm();
    enhanceTable();
  }
  function wrap() {
    if (root.UI && root.UI.plAdd && !root.UI.__plLotWrap) {
      var orig = root.UI.plAdd;
      root.UI.plAdd = function () {
        root.__plLotPending = { lot: val("pl-lot"), best_by: val("pl-best") };
        var ret = orig.apply(root.UI, arguments);
        Promise.resolve(ret).then(function () { root.__plLotPending = null; }, function () { root.__plLotPending = null; });
        return ret;
      };
      root.UI.__plLotWrap = true;
    }
    if (root.DB && root.DB.addProdPallet && !root.DB.__plLotWrap) {
      var add = root.DB.addProdPallet;
      root.DB.addProdPallet = function (rec, op) {
        var extra = root.__plLotPending;
        if (extra && rec) {
          rec = Object.assign({}, rec);
          if (extra.lot) rec.lot = extra.lot;
          if (extra.best_by) rec.best_by = extra.best_by;
        }
        return add.call(root.DB, rec, op);
      };
      root.DB.__plLotWrap = true;
    }
  }
  async function saveRow(id) {
    var lotEl = doc.querySelector('.pl-lot-in[data-pl-id="' + id + '"]');
    var bestEl = doc.querySelector('.pl-best-in[data-pl-id="' + id + '"]');
    if (!root.DB || typeof root.DB.updateProdPallet !== "function") return toast(tx("fail"));
    if (root.DB.mode !== "cloud") return toast(tx("fail"));
    var res = await root.DB.updateProdPallet(id, {
      lot: lotEl ? lotEl.value : "",
      best_by: bestEl ? bestEl.value : ""
    });
    if (!res || res.ok === false) return toast((res && res.msg) || tx("fail"));
    var tr = lotEl && lotEl.closest ? lotEl.closest("tr") : null;
    if (tr) {
      var lotCell = tr.querySelector(".pl-lot-cell");
      var shown = lotCell && lotCell.firstChild;
      if (shown && shown.nodeType === 3) shown.textContent = lotEl ? lotEl.value.trim() : "";
      var tag = lotCell && lotCell.querySelector(".pl-tag");
      if (tag) tag.remove();
      var grey = lotCell && lotCell.querySelector(".pl-derived");
      if (grey && grey.parentNode) grey.parentNode.removeChild(grey);
      var bestCell = tr.querySelector(".pl-best-cell");
      if (bestCell && bestCell.firstChild && bestCell.firstChild.nodeType === 3) bestCell.firstChild.textContent = bestEl ? bestEl.value : "";
    }
    toast(tx("saved"));
  }
  function boot() {
    wrap();
    styleOnce();
    if (root.FGLOTS && typeof root.FGLOTS.ensureRule === "function") {
      try { root.FGLOTS.ensureRule(); } catch (e) {}
    }
    var view = $("view");
    if (view && !view.__plLotObs && typeof MutationObserver === "function") {
      var obs = new MutationObserver(function () { onView(); });
      view.__plLotObs = obs;
      obs.observe(view, { childList: true, subtree: true });
    }
    if (root.UI_go && !root.UI_go.__plAfter) {
      var go = root.UI_go;
      var wrapped = function () {
        var ret = go.apply(this, arguments);
        onView();
        return ret;
      };
      wrapped.__plAfter = true;
      wrapped.__deptBack = go.__deptBack;
      wrapped.__icAfter = go.__icAfter;
      root.UI_go = wrapped;
    }
    if (doc) {
      doc.addEventListener("click", function (e) {
        var t = e.target;
        if (!t) return;
        if (t.id === "pl-best-use") {
          var hint = suggest();
          var input = $("pl-best");
          if (hint && input) input.value = hint;
          return;
        }
        var id = t.getAttribute && t.getAttribute("data-pl-save");
        if (!id) return;
        e.preventDefault();
        Promise.resolve(saveRow(id)).catch(function (err) { toast(String(err && err.message || err)); });
      });
    }
    root.SMK_BUSY = root.SMK_BUSY || [];
    root.SMK_BUSY.push(function () {
      var ae = doc && doc.activeElement;
      if (!ae) return false;
      if (ae.id === "pl-lot" || ae.id === "pl-best") return true;
      return !!(ae.classList && (ae.classList.contains("pl-lot-in") || ae.classList.contains("pl-best-in")));
    });
    onView();
  }
  if (doc) {
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
