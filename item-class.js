/* Item class chips on the On hand list. Reads item_class_map once per session.
   Hides rows. Does not rebuild the list and does not write. Packaging and
   Components stay as item counts because their units are not the same. */
(function (root) {
  "use strict";
  var doc = root.document;
  var CHIPS = ["All", "Finished Goods", "Packaging", "Components", "Raw"];
  var TXT = {
    en: {
      all: "All", fg: "Finished Goods", pack: "Packaging", comp: "Components", raw: "Raw",
      review: "review",
      note: "Class list counts are items, not summed quantities. Packaging is mixed units (film is bags-worth, boxes are boxes). On hand stays on each row.",
      counts: "Finished Goods {fg} items, Packaging {pack} items, Components {comp} items, Raw {raw} items, Retired / Hold {ret} items."
    },
    es: {
      all: "Todos", fg: "Producto terminado", pack: "Empaque", comp: "Componentes", raw: "Materia prima",
      review: "revisar",
      note: "Los conteos de clase son articulos, no cantidades sumadas. Empaque mezcla unidades (film es en bolsas, cajas son cajas). La existencia queda en cada fila.",
      counts: "Producto terminado {fg} articulos, Empaque {pack} articulos, Componentes {comp} articulos, Materia prima {raw} articulos, Retirado / Hold {ret} articulos."
    },
    pt: {
      all: "Todos", fg: "Produto acabado", pack: "Embalagem", comp: "Componentes", raw: "Materia-prima",
      review: "revisar",
      note: "As contagens de classe sao itens, nao quantidades somadas. Embalagem mistura unidades (filme e em sacos, caixas sao caixas). O estoque fica em cada linha.",
      counts: "Produto acabado {fg} itens, Embalagem {pack} itens, Componentes {comp} itens, Materia-prima {raw} itens, Aposentado / Hold {ret} itens."
    }
  };
  var cache = null;
  var loading = null;
  var filter = "All";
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
  function chipLabel(name) {
    if (name === "All") return tx("all");
    if (name === "Finished Goods") return tx("fg");
    if (name === "Packaging") return tx("pack");
    if (name === "Components") return tx("comp");
    if (name === "Raw") return tx("raw");
    return name;
  }
  function client() {
    var cfg = root.SMACKIN_CONFIG || {};
    if (!root.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return null;
    try { return root.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY); } catch (e) { return null; }
  }
  function load() {
    if (cache) return Promise.resolve(cache);
    if (loading) return loading;
    var c = client();
    if (!c) return Promise.resolve(null);
    loading = c.from("item_class_map").select("item_id,code,name,item_class,needs_review,on_hand_total").limit(2000).then(function (r) {
      loading = null;
      if (r && r.error) return null;
      var byId = {};
      var byCode = {};
      var counts = {};
      (r.data || []).forEach(function (row) {
        byId[String(row.item_id || "")] = row;
        if (row.code) byCode[String(row.code)] = row;
        var k = row.item_class || "Unclassified";
        counts[k] = (counts[k] || 0) + 1;
      });
      cache = { byId: byId, byCode: byCode, counts: counts, rows: r.data || [] };
      return cache;
    }).catch(function () { loading = null; return null; });
    return loading;
  }
  function styleOnce() {
    if (!doc || doc.getElementById("ic-style")) return;
    var s = doc.createElement("style");
    s.id = "ic-style";
    s.textContent = [
      "#ic-chips{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}",
      "#ic-chips button{min-height:44px;font-size:16px;padding:8px 12px}",
      "#ic-chips button.on{background:#1F3864;color:#fff}",
      ".ic-badge{display:inline-block;margin-left:6px;font-size:11px;font-weight:800;padding:2px 6px;border-radius:8px;background:#e8eef6;color:#1F3864}",
      ".ic-review{background:#fff6e0;color:#7a4d05}"
    ].join("");
    doc.head.appendChild(s);
  }
  function lookup(tr) {
    if (!cache) return null;
    var id = tr.getAttribute("data-item") || "";
    var code = tr.getAttribute("data-code") || "";
    return cache.byId[id] || cache.byCode[code] || cache.byCode[id] || null;
  }
  function apply() {
    var body = doc.getElementById("dashBody");
    if (!body || !cache) return;
    styleOnce();
    var table = body.closest ? body.closest("table") : null;
    var host = table ? table.parentNode : body.parentNode;
    if (host && !doc.getElementById("ic-bar")) {
      var bar = doc.createElement("div");
      bar.id = "ic-bar";
      var counts = cache.counts || {};
      var line = tx("counts")
        .replace("{fg}", counts["Finished Goods"] || 0)
        .replace("{pack}", counts.Packaging || 0)
        .replace("{comp}", counts.Components || 0)
        .replace("{raw}", counts.Raw || 0)
        .replace("{ret}", counts["Retired / Hold"] || 0);
      bar.innerHTML = '<div id="ic-chips"></div><p class="hint" id="ic-note"></p>';
      host.insertBefore(bar, table || body);
      var note = doc.getElementById("ic-note");
      if (note) note.textContent = line + " " + tx("note");
    }
    var chips = doc.getElementById("ic-chips");
    if (chips && chips.getAttribute("data-lang") !== lang()) {
      chips.setAttribute("data-lang", lang());
      chips.innerHTML = CHIPS.map(function (name) {
        return '<button type="button" data-ic="' + esc(name) + '"' + (filter === name ? ' class="on"' : "") + ">" + esc(chipLabel(name)) + "</button>";
      }).join("");
    }
    var rows = body.querySelectorAll("tr");
    for (var i = 0; i < rows.length; i++) {
      var tr = rows[i];
      var row = lookup(tr);
      var cls = row ? (row.item_class || "") : "";
      tr.setAttribute("data-ic-class", cls);
      if (row && !tr.querySelector(".ic-badge")) {
        var nameCell = tr.querySelector("b");
        if (nameCell) {
          var badge = doc.createElement("span");
          badge.className = "ic-badge";
          badge.textContent = cls;
          nameCell.appendChild(badge);
          if (row.needs_review === true) {
            var rev = doc.createElement("span");
            rev.className = "ic-badge ic-review";
            rev.textContent = tx("review");
            nameCell.appendChild(rev);
          }
        }
      }
      var q = "";
      var search = doc.getElementById("dashSearch");
      if (search) q = String(search.value || "").toLowerCase().trim();
      var txt = tr.getAttribute("data-txt") || "";
      var show = (filter === "All" || cls === filter) && (!q || txt.indexOf(q) >= 0);
      tr.style.display = show ? "" : "none";
    }
  }
  function onView() {
    if (!doc.getElementById("dashBody")) return;
    load().then(function () { if (doc.getElementById("dashBody")) apply(); });
  }
  function boot() {
    var view = doc && doc.getElementById("view");
    if (view && !view.__icObs && typeof MutationObserver === "function") {
      var obs = new MutationObserver(function () { onView(); });
      view.__icObs = obs;
      obs.observe(view, { childList: true, subtree: true });
    }
    if (root.UI_go && !root.UI_go.__icAfter) {
      var go = root.UI_go;
      var wrapped = function () {
        var ret = go.apply(this, arguments);
        onView();
        return ret;
      };
      wrapped.__icAfter = true;
      wrapped.__deptBack = go.__deptBack;
      root.UI_go = wrapped;
    }
    if (doc) {
      doc.addEventListener("click", function (e) {
        var t = e.target && e.target.closest ? e.target.closest("[data-ic]") : null;
        if (!t) return;
        filter = t.getAttribute("data-ic") || "All";
        var chips = doc.getElementById("ic-chips");
        if (chips) chips.removeAttribute("data-lang");
        apply();
      });
    }
    if (root.UI && root.UI.dashSearch && !root.UI.__icSearch) {
      var orig = root.UI.dashSearch;
      root.UI.dashSearch = function (v) {
        orig.call(root.UI, v);
        apply();
      };
      root.UI.__icSearch = true;
    }
    onView();
  }
  root.ITEM_CLASS = { load: load, counts: function () { return cache && cache.counts; } };
  if (doc) {
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
