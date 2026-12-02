/* Finished boxed 2.75 oz cases. Display only.
   Reads public.dollar_tree_finished_goods where status is ready_to_ship.
   One row is one pallet. Cases come from the cases column.
   Stock Build and the Floor view show pallets and cases, in a block
   that is not part of the stock build goal or the bag on-hand total.
   Cloud only, after DB.mode === "cloud". No stock, order, or demand writes.
   No timer. */
(function (root) {
  "use strict";
  var FLAVORS = [
    { sku: "DT275-BBQ", name: "BBQ" },
    { sku: "DT275-GARLIC", name: "Garlic Parm" },
    { sku: "DT275-CINNAMON", name: "Cinnamon" },
    { sku: "DT275-LEMONPEPPER", name: "Lemon Pepper" }
  ];
  var TXT = {
    en: {
      title: "Finished boxed 2.75 oz cases (ready to ship)",
      note: "Not included in the stock build goal or the on-hand total.",
      floorNote: "Not included in the bag on-hand totals.",
      flavor: "Flavor", pallets: "Pallets", cases: "Cases", total: "Total",
      pack: "16 bags per case. 200 cases per pallet.",
      loading: "Loading finished boxed 2.75 oz cases...",
      cloud: "Finished boxed 2.75 oz cases load from the cloud only.",
      fail: "Finished boxed 2.75 oz cases did not load.",
      unknown: "unknown"
    },
    es: {
      title: "Cajas terminadas de 2.75 oz (listas para enviar)",
      note: "No entra en la meta de inventario ni en el total en mano.",
      floorNote: "No entra en los totales de bolsas en mano.",
      flavor: "Sabor", pallets: "Tarimas", cases: "Cajas", total: "Total",
      pack: "16 bolsas por caja. 200 cajas por tarima.",
      loading: "Cargando cajas terminadas de 2.75 oz...",
      cloud: "Las cajas terminadas de 2.75 oz se cargan solo desde la nube.",
      fail: "Las cajas terminadas de 2.75 oz no cargaron.",
      unknown: "desconocido"
    },
    pt: {
      title: "Caixas acabadas de 2.75 oz (prontas para enviar)",
      note: "Nao entra na meta de estoque nem no total em maos.",
      floorNote: "Nao entra nos totais de sacos em maos.",
      flavor: "Sabor", pallets: "Paletes", cases: "Caixas", total: "Total",
      pack: "16 sacos por caixa. 200 caixas por palete.",
      loading: "Carregando caixas acabadas de 2.75 oz...",
      cloud: "As caixas acabadas de 2.75 oz vem so da nuvem.",
      fail: "As caixas acabadas de 2.75 oz nao carregaram.",
      unknown: "desconhecido"
    }
  };

  function lang() {
    if (typeof document === "undefined") return "en";
    var es = document.getElementById("lang-es");
    var pt = document.getElementById("lang-pt");
    if (es && es.classList.contains("active")) return "es";
    if (pt && pt.classList.contains("active")) return "pt";
    return "en";
  }
  function tx(k) {
    var d = TXT[lang()] || TXT.en;
    return d[k] != null ? d[k] : TXT.en[k];
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmt(n) {
    var x = Number(n);
    if (x !== x) return tx("unknown");
    return x.toLocaleString("en-US");
  }
  function cloudOn() {
    return !!(root.DB && root.DB.mode === "cloud");
  }
  function summarize(list) {
    var by = {};
    var order = [];
    FLAVORS.forEach(function (f) {
      var slot = { sku: f.sku, name: f.name, pallets: 0, cases: 0, casesKnown: true };
      by[f.sku] = slot;
      order.push(slot);
    });
    (list || []).forEach(function (r) {
      if (!r || String(r.status || "") !== "ready_to_ship") return;
      var sku = String(r.sku || "");
      var slot = by[sku];
      if (!slot) {
        slot = { sku: sku, name: sku, pallets: 0, cases: 0, casesKnown: true };
        by[sku] = slot;
        order.push(slot);
      }
      slot.pallets += 1;
      if (r.cases == null || r.cases === "") { slot.casesKnown = false; return; }
      var n = Number(r.cases);
      if (n !== n || n < 0) { slot.casesKnown = false; return; }
      slot.cases += n;
    });
    var pallets = 0, cases = 0, casesKnown = true;
    order.forEach(function (f) {
      pallets += f.pallets;
      if (!f.casesKnown) casesKnown = false;
      else cases += f.cases;
    });
    return { phase: "ready", flavors: order, pallets: pallets, cases: cases, casesKnown: casesKnown };
  }
  function caseText(slot) {
    return slot.casesKnown ? fmt(slot.cases) : tx("unknown");
  }
  function rowsHtml(summary) {
    var body = summary.flavors.map(function (f) {
      return "<tr><td>" + esc(f.name) + "</td><td class=\"right\">" + esc(String(f.pallets)) + "</td><td class=\"right\">" + esc(caseText(f)) + "</td></tr>";
    }).join("");
    var totalCases = summary.casesKnown ? fmt(summary.cases) : tx("unknown");
    body += "<tr><td><b>" + esc(tx("total")) + "</b></td><td class=\"right\"><b>" + esc(String(summary.pallets)) + "</b></td><td class=\"right\"><b>" + esc(totalCases) + "</b></td></tr>";
    return body;
  }
  function tableHtml(summary) {
    return "<table><thead><tr><th>" + esc(tx("flavor")) + "</th><th class=\"right\">" + esc(tx("pallets")) + "</th><th class=\"right\">" + esc(tx("cases")) + "</th></tr></thead><tbody>" + rowsHtml(summary) + "</tbody></table>";
  }
  function blockHtml(summary, where) {
    summary = summary || { phase: "loading" };
    var note = where === "floor" ? tx("floorNote") : tx("note");
    var inner;
    if (summary.phase === "ready") {
      inner = tableHtml(summary) + "<p class=\"hint\">" + esc(tx("pack")) + "</p>";
    } else if (summary.phase === "local") {
      inner = "<p class=\"hint\">" + esc(tx("cloud")) + "</p>";
    } else if (summary.phase === "error") {
      inner = "<p class=\"hint\">" + esc(tx("fail")) + "</p>";
    } else {
      inner = "<p class=\"hint\">" + esc(tx("loading")) + "</p>";
    }
    var floor = where === "floor";
    var id = floor ? "fg275-floor" : "fg275-sb";
    var cls = floor ? "ivx-group" : "card";
    var tag = floor ? "section" : "div";
    var head = floor ? "h3" : "h2";
    return "<" + tag + " id=\"" + id + "\" class=\"" + cls + "\" data-grp=\"fg275\">" +
      "<" + head + ">" + esc(tx("title")) + "</" + head + "><p class=\"hint\">" + esc(note) + "</p>" + inner +
      "</" + tag + ">";
  }
  function xlsxAoa(report, summary) {
    report = report || { rows: [], date: "" };
    var aoa = [["Smackin' Snacks - Stock Build Report", report.date || ""], [], ["Category", "Item", "Goal", "On hand", "To build", "% Complete"]];
    (report.rows || []).forEach(function (r) {
      aoa.push([r.cat, r.name, r.goal, r.on, r.tb, (r.pct || 0) + "%"]);
    });
    aoa.push(["TOTAL", "", report.g, report.o, report.tb, (report.pct || 0) + "%"]);
    aoa.push([]);
    aoa.push([TXT.en.title]);
    aoa.push([TXT.en.note]);
    if (!summary || summary.phase !== "ready") {
      aoa.push([summary && summary.phase === "error" ? TXT.en.fail : summary && summary.phase === "local" ? TXT.en.cloud : TXT.en.loading]);
      return aoa;
    }
    aoa.push([TXT.en.flavor, TXT.en.pallets, TXT.en.cases]);
    summary.flavors.forEach(function (f) {
      aoa.push([f.name, f.pallets, f.casesKnown ? f.cases : TXT.en.unknown]);
    });
    aoa.push(["TOTAL", summary.pallets, summary.casesKnown ? summary.cases : TXT.en.unknown]);
    aoa.push([TXT.en.pack]);
    return aoa;
  }
  function pdfLines(summary) {
    var lines = [TXT.en.title, TXT.en.note];
    if (!summary || summary.phase !== "ready") {
      lines.push(summary && summary.phase === "error" ? TXT.en.fail : summary && summary.phase === "local" ? TXT.en.cloud : TXT.en.loading);
      return lines;
    }
    summary.flavors.forEach(function (f) {
      lines.push(f.name + "    " + f.pallets + " pallets    " + (f.casesKnown ? fmt(f.cases) : TXT.en.unknown) + " cases");
    });
    lines.push(TXT.en.total + "    " + summary.pallets + " pallets    " + (summary.casesKnown ? fmt(summary.cases) : TXT.en.unknown) + " cases");
    lines.push(TXT.en.pack);
    return lines;
  }

  var api = {
    FLAVORS: FLAVORS,
    TXT: TXT,
    summarize: summarize,
    blockHtml: blockHtml,
    xlsxAoa: xlsxAoa,
    pdfLines: pdfLines
  };
  if (typeof module !== "undefined" && module.exports && (typeof root === "undefined" || !root.document)) {
    module.exports = api;
    return;
  }

  var sb = null;
  var rows = [];
  var phase = "loading";
  var lastError = "";
  var loadedAt = 0;
  var inflight = null;
  var hooked = false;

  function authStore() {
    try {
      if (root.localStorage && root.localStorage.getItem("smk-persist") === "0" && root.sessionStorage) return root.sessionStorage;
    } catch (e) {}
    return root.localStorage || null;
  }
  function client() {
    if (sb) return sb;
    var cfg = root.SMACKIN_CONFIG || {};
    if (!root.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return null;
    var store = authStore();
    try {
      sb = root.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storage: store || undefined }
      });
    } catch (e) { sb = null; }
    return sb;
  }
  function load() {
    var c = client();
    if (!c) return Promise.reject(new Error("cloud"));
    var session = c.auth && typeof c.auth.getSession === "function" ? c.auth.getSession().catch(function () { return null; }) : Promise.resolve(null);
    return session.then(function () {
      return c.from("dollar_tree_finished_goods").select("id,sku,cases,status").eq("status", "ready_to_ship").limit(1000);
    }).then(function (r) {
      if (r && r.error) throw new Error(r.error.message || "fail");
      return (r && r.data) ? r.data : [];
    });
  }
  function ensure() {
    if (!cloudOn()) { phase = "local"; return Promise.resolve(); }
    if (phase === "ready" && Date.now() - loadedAt < 15000) return Promise.resolve();
    if (inflight) return inflight;
    phase = "loading";
    inflight = load().then(function (data) {
      if (!cloudOn()) { phase = "local"; rows = []; return; }
      rows = data || [];
      phase = "ready";
      loadedAt = Date.now();
      lastError = "";
    }).catch(function (e) {
      rows = [];
      if (!cloudOn()) { phase = "local"; return; }
      phase = "error";
      lastError = (e && e.message) || "fail";
    }).then(function () { inflight = null; });
    return inflight;
  }
  function displaySummary() {
    if (!cloudOn()) return { phase: "local", flavors: [], pallets: 0, cases: 0, casesKnown: true };
    if (phase !== "ready") return { phase: phase || "loading", flavors: [], pallets: 0, cases: 0, casesKnown: true };
    return summarize(rows);
  }
  function writeXlsx(report, summary) {
    var XLSX = root.XLSX;
    if (!XLSX) return;
    var aoa = xlsxAoa(report, summary);
    var ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = [{ wch: 42 }, { wch: 28 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 12 }];
    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Stock Build");
    XLSX.writeFile(wb, "Stock Build Report " + (report.date || "") + ".xlsx");
  }
  function writePdf(report, summary) {
    if (!root.jspdf || !root.jspdf.jsPDF) return;
    var doc = new root.jspdf.jsPDF({ unit: "pt", format: "letter" });
    var y = 46;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.text("Smackin' Snacks - Stock Build Report", 40, y);
    y += 16;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(90);
    doc.text(String(report.date || ""), 40, y);
    y += 22;
    doc.setTextColor(20);
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text("Goal " + report.g + "     On hand " + report.o + "     To build " + report.tb + "     " + report.pct + "% complete", 40, y);
    y += 20;
    doc.setFontSize(8.5);
    [["Category", 40], ["Item", 130], ["Goal", 400], ["On hand", 450], ["To build", 510]].forEach(function (c) {
      doc.text(c[0], c[1], y);
    });
    y += 4;
    doc.setDrawColor(200);
    doc.line(40, y, 560, y);
    y += 12;
    doc.setFont("helvetica", "normal");
    (report.rows || []).forEach(function (r) {
      if (y > 700) { doc.addPage(); y = 46; }
      doc.text(String(r.cat), 40, y);
      doc.text(String(r.name).slice(0, 46), 130, y);
      doc.text(String(r.goal), 400, y);
      doc.text(String(r.on), 450, y);
      doc.text(String(r.tb), 510, y);
      y += 13;
    });
    y += 4;
    doc.setDrawColor(200);
    doc.line(40, y, 560, y);
    y += 13;
    doc.setFont("helvetica", "bold");
    doc.text("TOTAL", 40, y);
    doc.text(String(report.g), 400, y);
    doc.text(String(report.o), 450, y);
    doc.text(String(report.tb), 510, y);
    y += 28;
    if (y > 680) { doc.addPage(); y = 46; }
    doc.setFontSize(11);
    pdfLines(summary).forEach(function (line) {
      if (y > 740) { doc.addPage(); y = 46; }
      doc.text(String(line).slice(0, 110), 40, y);
      y += 16;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
    });
    doc.save("Stock Build Report " + (report.date || "") + ".pdf");
  }
  function hookReports() {
    var UI = root.UI;
    if (!UI || hooked || typeof UI._sbReportRows !== "function" || typeof UI.sbReportXlsx !== "function") return;
    hooked = true;
    var origRows = UI._sbReportRows.bind(UI);
    UI._sbReportRows = function () {
      var R = origRows();
      R.fg275 = displaySummary();
      return R;
    };
    UI.sbReportXlsx = function () {
      return ensure().then(function () { writeXlsx(origRows(), displaySummary()); });
    };
    UI.sbReportPdf = function () {
      return ensure().then(function () { writePdf(origRows(), displaySummary()); });
    };
  }
  function floorAllows() {
    var on = document.querySelector("#ivx-root button.on[data-grp]");
    if (!on) return true;
    var g = on.getAttribute("data-grp") || "all";
    return g === "all" || g === "finished";
  }
  function place(id, html, parent, before) {
    var node = document.getElementById(id);
    if (node && node.parentNode === parent && node.getAttribute("data-html") === html && (before ? node.nextSibling === before : parent.lastChild === node)) return;
    if (node && node.parentNode) node.parentNode.removeChild(node);
    var hold = document.createElement("div");
    hold.innerHTML = html;
    node = hold.firstChild;
    if (!node) return;
    node.setAttribute("data-html", html);
    if (before) parent.insertBefore(node, before);
    else parent.appendChild(node);
  }
  function paintSurfaces() {
    hookReports();
    var view = document.getElementById("view");
    if (!view) return;
    var summary = displaySummary();
    var stock = view.querySelector('button[onclick*="sbReportPdf"]');
    if (stock) place("fg275-sb", blockHtml(summary, "stock"), view, null);
    else {
      var oldSb = document.getElementById("fg275-sb");
      if (oldSb && oldSb.parentNode) oldSb.parentNode.removeChild(oldSb);
    }
    var body = document.getElementById("ivx-body");
    if (body && floorAllows()) {
      var finished = body.querySelector('section[data-grp="finished"]');
      var before = finished ? finished.nextSibling : body.firstChild;
      if (before && before.id === "fg275-floor") before = before.nextSibling;
      place("fg275-floor", blockHtml(summary, "floor"), body, before);
    } else {
      var oldFl = document.getElementById("fg275-floor");
      if (oldFl && oldFl.parentNode) oldFl.parentNode.removeChild(oldFl);
    }
  }
  var painting = false;
  function onView() {
    if (painting) return;
    painting = true;
    try {
      if (!cloudOn()) phase = "local";
      else if (phase === "local") phase = "loading";
      paintSurfaces();
    } catch (e) {}
    painting = false;
    if (cloudOn() && phase !== "ready" && phase !== "error") {
      ensure().then(function () {
        if (painting) return;
        painting = true;
        try { paintSurfaces(); } catch (e2) {}
        painting = false;
      });
    }
  }
  function boot() {
    hookReports();
    var view = document.getElementById("view");
    if (view && !view.__fg275Obs && typeof MutationObserver === "function") {
      var obs = new MutationObserver(onView);
      view.__fg275Obs = obs;
      obs.observe(view, { childList: true, subtree: true });
    }
    if (root.DB && typeof root.DB.onChange === "function" && !root.__fg275Db) {
      root.__fg275Db = true;
      root.DB.onChange(function () { ensure().then(paintSurfaces); });
    }
    onView();
  }
  root.FG275 = api;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})(typeof window !== "undefined" ? window : globalThis);
