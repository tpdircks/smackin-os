/* Worklists: RECEIVING put-away, missing best-by, seasoning lots to confirm.
   Put-away uses DB.move for the full row qty and then re-reads stock.
   Best-by uses DB.setRawExpires. Seasoning confirm uses DB.updateSeasLot
   and stays disabled until a lot is selected. No guessed dates. */
(function (root) {
  "use strict";
  var doc = root.document;
  var SKIP = { RETURNS: 1, "RETURNS-HOLD": 1, QUARANTINE: 1, "QA-HOLD": 1, RECEIVING: 1 };
  var TXT = {
    en: {
      nav: "Worklists", put: "RECEIVING put-away", exp: "Missing best-by", sea: "Seasoning lots",
      putHint: "Rows sitting in RECEIVING. Pick a storage location. Returns and hold zones are not destinations. Nothing is suggested.",
      expHint: "Lot-tracked rows with no best-by. The date is only what you type.",
      seaHint: "Unverified and Review seasoning lots. Confirm sets Available and writes your name. Nothing changes until you select a lot and tap confirm twice.",
      item: "Item", lot: "Lot", qty: "Qty", updated: "Updated", dest: "Location", move: "Move",
      name: "Your name", needName: "Type your name.", nothing: "Nothing moved.",
      moved: "Moved.", landed: "Quantity landed.",
      best: "Best-by", save: "Save date", saved: "Best-by saved.", notSaved: "Best-by was not saved.",
      qtyOn: "Qty > 0", qtyAll: "Include zero qty",
      product: "Product", status: "Status", confirm: "Confirm",
      confirmN: "Confirm {n} lots", yes: "Yes, set {n} to Available",
      confirmed: "Confirmed {n}.", none: "Select at least one lot.",
      empty: "Nothing in this list.", loading: "Loading…", cloud: "Not connected. Nothing was saved.",
      coa: "COA to release", date: "Date", supplier: "Supplier", coaFile: "COA",
      coaHint: "Quality (Monica Smith, Brittney Christensen). Received lots with a COA and no release. Type your name, tap Release, then tap again to confirm. Using the stock is not blocked.",
      coaGo: "Release", coaYes: "Yes, release", coaDone: "Released.",
      unreleased: "not released"
    },
    es: {
      nav: "Listas de trabajo", put: "Acomodo de RECEIVING", exp: "Sin consumir antes", sea: "Lotes de sazon",
      putHint: "Filas en RECEIVING. Elija un lugar de almacen. Devoluciones y zonas de retencion no son destino. No hay sugerencia.",
      expHint: "Filas con lote y sin fecha. La fecha es solo la que usted escribe.",
      seaHint: "Lotes de sazon Sin verificar y En revision. Confirmar los pone Disponibles y escribe su nombre. Nada cambia hasta seleccionar un lote y tocar confirmar dos veces.",
      item: "Articulo", lot: "Lote", qty: "Cant.", updated: "Actualizado", dest: "Ubicacion", move: "Mover",
      name: "Su nombre", needName: "Escriba su nombre.", nothing: "No se movio nada.",
      moved: "Movido.", landed: "La cantidad llego.",
      best: "Consumir antes", save: "Guardar fecha", saved: "Fecha guardada.", notSaved: "No se guardo la fecha.",
      qtyOn: "Cant. > 0", qtyAll: "Incluir cantidad cero",
      product: "Producto", status: "Estado", confirm: "Confirmar",
      confirmN: "Confirmar {n} lotes", yes: "Si, poner {n} en Disponible",
      confirmed: "Confirmados {n}.", none: "Seleccione al menos un lote.",
      empty: "Nada en esta lista.", loading: "Cargando…", cloud: "Sin conexion. No se guardo nada.",
      coa: "COA por liberar", date: "Fecha", supplier: "Proveedor", coaFile: "COA",
      coaHint: "Calidad (Monica Smith, Brittney Christensen). Lotes recibidos con COA y sin liberar. Escriba su nombre, toque Liberar y toque otra vez para confirmar. El uso del stock no se bloquea.",
      coaGo: "Liberar", coaYes: "Si, liberar", coaDone: "Liberado.",
      unreleased: "sin liberar"
    },
    pt: {
      nav: "Listas de trabalho", put: "Guardar RECEIVING", exp: "Sem validade", sea: "Lotes de tempero",
      putHint: "Linhas em RECEIVING. Escolha um local de estoque. Devolucoes e zonas de retencao nao sao destino. Nada e sugerido.",
      expHint: "Linhas com lote e sem validade. A data e so o que voce digita.",
      seaHint: "Lotes de tempero Nao verificados e Em revisao. Confirmar poe Disponivel e grava seu nome. Nada muda ate selecionar um lote e tocar confirmar duas vezes.",
      item: "Item", lot: "Lote", qty: "Qtd", updated: "Atualizado", dest: "Local", move: "Mover",
      name: "Seu nome", needName: "Digite seu nome.", nothing: "Nada foi movido.",
      moved: "Movido.", landed: "A quantidade chegou.",
      best: "Validade", save: "Salvar data", saved: "Validade salva.", notSaved: "A validade nao foi salva.",
      qtyOn: "Qtd > 0", qtyAll: "Incluir quantidade zero",
      product: "Produto", status: "Status", confirm: "Confirmar",
      confirmN: "Confirmar {n} lotes", yes: "Sim, por {n} como Disponivel",
      confirmed: "Confirmados {n}.", none: "Selecione pelo menos um lote.",
      empty: "Nada nesta lista.", loading: "Carregando…", cloud: "Sem conexao. Nada foi salvo.",
      coa: "COA a liberar", date: "Data", supplier: "Fornecedor", coaFile: "COA",
      coaHint: "Qualidade (Monica Smith, Brittney Christensen). Lotes recebidos com COA e sem liberacao. Digite seu nome, toque Liberar e toque de novo para confirmar. O uso do estoque nao e bloqueado.",
      coaGo: "Liberar", coaYes: "Sim, liberar", coaDone: "Liberado.",
      unreleased: "sem liberar"
    }
  };
  var state = { active: false, tab: "put", name: "", expAll: false, sea: [], armed: false, classes: null, coa: [], coaDocs: [], coaArmed: "" };
  function normLot(lot) {
    return String(lot == null ? "" : lot).toUpperCase().replace(/[^A-Z0-9]/g, "");
  }
  function normAnswer(v) {
    var s = String(v == null ? "" : v).trim().toLowerCase().replace(/[^a-z]/g, "");
    if (s === "y" || s === "yes") return "yes";
    if (s === "n" || s === "no") return "no";
    if (s === "na" || s === "notapplicable") return "na";
    return "";
  }
  function itemIdsFor(itemId, items) {
    var ids = {};
    if (itemId) ids[String(itemId)] = 1;
    (items || []).forEach(function (it) {
      if (!it) return;
      if (String(it.id) === String(itemId) || String(it.code) === String(itemId)) {
        if (it.id) ids[String(it.id)] = 1;
        if (it.code) ids[String(it.code)] = 1;
      }
    });
    return ids;
  }
  function hasCoa(row, docs) {
    if (!row) return false;
    if (normAnswer(row.coa_received) === "yes") return true;
    var id = String(row.id || "");
    var lot = normLot(row.lot);
    var item = String(row.item_id || "");
    var i;
    for (i = 0; i < (docs || []).length; i++) {
      var d = docs[i];
      if (!d) continue;
      if (id && String(d.receiving_log_id || "") === id) return true;
      if (!lot || normLot(d.lot) !== lot) continue;
      if (item && d.item_id && String(d.item_id) !== item) continue;
      return true;
    }
    return false;
  }
  function coaReleaseRows(recv, docs) {
    var seen = {};
    (recv || []).forEach(function (r) {
      if (!r || r.coa_released_at) return;
      if (!hasCoa(r, docs)) return;
      var lot = normLot(r.lot);
      if (!lot) return;
      var key = String(r.item_id || "") + "|" + lot;
      var prev = seen[key];
      if (!prev || String(r.recv_date || "") >= String(prev.recv_date || "")) seen[key] = r;
    });
    return Object.keys(seen).map(function (k) { return seen[k]; }).sort(function (a, b) {
      var byDate = String(a.recv_date || "").localeCompare(String(b.recv_date || ""));
      if (byDate) return byDate;
      return String(a.contents || a.item_id || "").localeCompare(String(b.contents || b.item_id || ""));
    });
  }
  function coaFileNames(row, docs) {
    var id = String(row && row.id || "");
    var lot = normLot(row && row.lot);
    var item = String(row && row.item_id || "");
    var names = [];
    (docs || []).forEach(function (d) {
      if (!d) return;
      var byId = !!(id && String(d.receiving_log_id || "") === id);
      var byLot = !!(lot && normLot(d.lot) === lot && (!item || !d.item_id || String(d.item_id) === item));
      if (!byId && !byLot) return;
      var name = d.file_name || "COA";
      if (names.indexOf(name) < 0) names.push(name);
    });
    return names;
  }
  function copyReleaseToStock(stock, itemId, lot, by, at, items) {
    var ids = itemIdsFor(itemId, items);
    var key = normLot(lot);
    var n = 0;
    (stock || []).forEach(function (r) {
      if (!r || !ids[String(r.item_id || "")]) return;
      if (normLot(r.lot) !== key) return;
      r.coa_released_by = by;
      r.coa_released_at = at;
      n++;
    });
    return n;
  }
  function releaseKeys(rows, items) {
    var keys = {};
    (rows || []).forEach(function (row) {
      if (!row) return;
      var ids = itemIdsFor(row.item_id, items);
      Object.keys(ids).forEach(function (id) { keys[id + "|" + normLot(row.lot)] = 1; });
    });
    return keys;
  }
  function stockLacksRelease(row, keys) {
    if (!row || row.coa_released_at) return false;
    if (!(Number(row.qty) > 0)) return false;
    if (normAnswer(row.coa_received) === "yes") return true;
    return !!(keys && keys[String(row.item_id || "") + "|" + normLot(row.lot)]);
  }
  function usageAllowed() { return true; }
  async function commitCoaRelease(opts) {
    opts = opts || {};
    var name = String(opts.name || "").trim().slice(0, 80);
    if (!name) return { ok: false, reason: "name" };
    if (!opts.confirm) return { ok: false, reason: "confirm" };
    var row = opts.row;
    if (!row) return { ok: false, reason: "row" };
    if (typeof opts.releaseRawCoa !== "function") return { ok: false, reason: "release" };
    var at = opts.at || new Date().toISOString();
    var res;
    try {
      res = await opts.releaseRawCoa({
        itemId: row.item_id,
        lot: row.lot,
        recvId: row.id || "",
        by: name,
        at: at,
        note: opts.note || "",
        quiet: true
      });
    } catch (e) {
      return { ok: false, reason: "save", msg: String(e && e.message || e) };
    }
    if (!res || res.ok === false) return { ok: false, reason: "save", msg: (res && res.msg) || "" };
    var copied = copyReleaseToStock(opts.stock || [], row.item_id, row.lot, name, at, opts.items);
    return { ok: true, by: name, at: at, copied: copied, blocksUse: false };
  }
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
    var t = doc && doc.getElementById("toast");
    if (!t) return;
    t.textContent = m;
    t.classList.add("show");
    setTimeout(function () { t.classList.remove("show"); }, 4200);
  }
  function $(id) { return doc ? doc.getElementById(id) : null; }
  function onScreen() { return !!$("wl-root"); }
  function client() {
    var cfg = root.SMACKIN_CONFIG || {};
    if (!root.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return null;
    try { return root.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY); } catch (e) { return null; }
  }
  async function readStock(itemId) {
    var c = client();
    var cfg = root.SMACKIN_CONFIG || {};
    if (!c || !cfg.SUPABASE_URL) return null;
    var token = cfg.SUPABASE_ANON_KEY;
    try {
      var sess = await c.auth.getSession();
      if (sess && sess.data && sess.data.session && sess.data.session.access_token) token = sess.data.session.access_token;
    } catch (e) {}
    var url = cfg.SUPABASE_URL + "/rest/v1/stock?item_id=eq." + encodeURIComponent(itemId) + "&select=item_id,location,lot,qty,expires_on,updated_at";
    var res = await fetch(url, { cache: "no-store", headers: { apikey: cfg.SUPABASE_ANON_KEY, Authorization: "Bearer " + token, Accept: "application/json" } });
    if (!res.ok) return null;
    return res.json();
  }
  function zones() {
    var list = ["RECEIVING", "ST-01", "ST-02", "ST-03", "ST-04", "ST-05", "ST-06", "ST-07", "ST-08", "WIP", "PACKOUT", "CAGE"];
    try {
      if (root.DB && root.DB.config && root.DB.config.zones && root.DB.config.zones.length) list = root.DB.config.zones.slice();
    } catch (e) {}
    return list.filter(function (z) { return !SKIP[String(z).toUpperCase()]; });
  }
  function itemsById() {
    var map = {};
    try {
      (root.DB.items() || []).forEach(function (it) {
        if (it.id) map[it.id] = it;
        if (it.code) map[it.code] = it;
      });
    } catch (e) {}
    return map;
  }
  function classOf(id) {
    var row = state.classes && (state.classes[id] || state.classes[String(id)]);
    return row ? (row.item_class || "") : "";
  }
  function loadClasses() {
    if (state.classes) return Promise.resolve(state.classes);
    var c = client();
    if (!c) return Promise.resolve({});
    return c.from("item_class_map").select("item_id,code,name,item_class").limit(2000).then(function (r) {
      var map = {};
      ((r && r.data) || []).forEach(function (row) {
        if (row.item_id) map[row.item_id] = row;
        if (row.code) map[row.code] = row;
      });
      state.classes = map;
      return map;
    }).catch(function () { return {}; });
  }
  function receivingRows() {
    var stock = [];
    try { stock = root.DB.stock() || []; } catch (e) { stock = []; }
    var items = itemsById();
    return stock.filter(function (r) {
      return String(r.location || "").toUpperCase() === "RECEIVING" && Number(r.qty) !== 0;
    }).map(function (r) {
      var it = items[r.item_id];
      return {
        item_id: r.item_id,
        name: it ? (it.name || it.code || r.item_id) : r.item_id,
        lot: r.lot || "",
        qty: Number(r.qty),
        updated_at: r.updated_at || "",
        cls: classOf(r.item_id),
        item: it || { id: r.item_id, unit: "", flavor: r.item_id }
      };
    }).sort(function (a, b) {
      var c = String(a.cls).localeCompare(String(b.cls));
      if (c) return c;
      return String(a.name).localeCompare(String(b.name));
    });
  }
  function sameLot(a, b) { return String(a || "") === String(b || ""); }
  function moveIsSafe(row, rows) {
    if (!(Number(row.qty) > 0)) return false;
    var mates = rows.filter(function (r) { return r.item_id === row.item_id && Number(r.qty) > 0; });
    if (mates.length <= 1) return true;
    var top = mates.slice().sort(function (a, b) { return Number(b.qty) - Number(a.qty); })[0];
    if (!top || !sameLot(top.lot, row.lot) || Number(top.qty) !== Number(row.qty)) return false;
    var ties = mates.filter(function (r) { return Number(r.qty) === Number(row.qty); });
    return ties.length === 1;
  }
  function missingRows() {
    var stock = [];
    try { stock = root.DB.stock() || []; } catch (e) { stock = []; }
    var items = itemsById();
    return stock.filter(function (r) {
      if (!String(r.lot || "").trim()) return false;
      if (r.expires_on) return false;
      if (!state.expAll && !(Number(r.qty) > 0)) return false;
      return true;
    }).map(function (r) {
      var it = items[r.item_id];
      return { item_id: r.item_id, name: it ? (it.name || r.item_id) : r.item_id, lot: r.lot || "", qty: Number(r.qty), location: r.location || "" };
    }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)) || String(a.lot).localeCompare(String(b.lot)); });
  }
  function styleOnce() {
    if (!doc || $("wl-style")) return;
    var s = doc.createElement("style");
    s.id = "wl-style";
    s.textContent = [
      "#wl-root .wl-tabs{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}",
      "#wl-root .wl-tabs button,#wl-root button.primary,#wl-root button.ghost{min-height:48px;font-size:16px}",
      "#wl-root input,#wl-root select{min-height:44px;font-size:16px}",
      "#wl-root .wl-tabs button.on{background:#1F3864;color:#fff}",
      ".wl-unrel{display:inline-block;margin-left:6px;padding:1px 6px;border-radius:8px;background:#fff7ed;color:#9a3412;font-size:11px;font-weight:800;vertical-align:middle}"
    ].join("");
    doc.head.appendChild(s);
  }
  function tabs() {
    return '<div class="wl-tabs">' +
      [["put", "put"], ["exp", "exp"], ["sea", "sea"], ["coa", "coa"]].map(function (p) {
        return '<button type="button" data-wl-tab="' + p[0] + '"' + (state.tab === p[0] ? ' class="on"' : "") + ">" + esc(tx(p[1])) + "</button>";
      }).join("") + "</div>";
  }
  function nameField() {
    return '<label>' + esc(tx("name")) + '</label><input id="wl-name" autocomplete="off" value="' + esc(state.name) + '">';
  }
  function putHtml() {
    var rows = receivingRows();
    var opts = zones().map(function (z) { return '<option value="' + esc(z) + '">' + esc(z) + "</option>"; }).join("");
    var body = rows.length ? rows.map(function (r, i) {
      var safe = moveIsSafe(r, rows);
      return "<tr><td>" + esc(r.cls) + "</td><td><b>" + esc(r.name) + '</b><div class="muted sm">' + esc(r.item_id) + "</div></td><td>" + esc(r.lot) +
        '</td><td class="right">' + esc(r.qty) + "</td><td class=\"sm\">" + esc(String(r.updated_at || "").replace("T", " ").slice(0, 16)) + "</td><td>" +
        (safe ? '<select data-wl-dest="' + i + '"><option value=""></option>' + opts + "</select>" : "") +
        "</td><td>" + (safe && r.qty > 0 ? '<button type="button" class="primary sm" data-wl-move="' + i + '">' + esc(tx("move")) + "</button>" : "") + "</td></tr>";
    }).join("") : '<tr><td colspan="7" class="muted">' + esc(tx("empty")) + "</td></tr>";
    return '<p class="hint">' + esc(tx("putHint")) + "</p>" + nameField() +
      '<div class="tblwrap"><table><thead><tr><th></th><th>' + esc(tx("item")) + "</th><th>" + esc(tx("lot")) + '</th><th class="right">' + esc(tx("qty")) + "</th><th>" + esc(tx("updated")) + "</th><th>" + esc(tx("dest")) + "</th><th></th></tr></thead><tbody>" + body + "</tbody></table></div>";
  }
  function expHtml() {
    var rows = missingRows();
    var body = rows.length ? rows.map(function (r, i) {
      return "<tr><td><b>" + esc(r.name) + '</b><div class="muted sm">' + esc(r.item_id) + "</div></td><td>" + esc(r.lot) + "</td><td>" + esc(r.location) +
        '</td><td class="right">' + esc(r.qty) + '</td><td><input type="date" data-wl-exp="' + i + '"></td><td><button type="button" class="primary sm" data-wl-exp-save="' + i + '">' + esc(tx("save")) + "</button></td></tr>";
    }).join("") : '<tr><td colspan="6" class="muted">' + esc(tx("empty")) + "</td></tr>";
    return '<p class="hint">' + esc(tx("expHint")) + '</p><button type="button" class="ghost" id="wl-exp-all">' + esc(state.expAll ? tx("qtyOn") : tx("qtyAll")) + "</button>" +
      '<div class="tblwrap"><table><thead><tr><th>' + esc(tx("item")) + "</th><th>" + esc(tx("lot")) + "</th><th>" + esc(tx("dest")) + '</th><th class="right">' + esc(tx("qty")) + "</th><th>" + esc(tx("best")) + "</th><th></th></tr></thead><tbody>" + body + "</tbody></table></div>";
  }
  function seaHtml() {
    var rows = state.sea || [];
    var n = selectedSea().length;
    var body = rows.length ? rows.map(function (r) {
      return '<tr><td><input type="checkbox" data-wl-sea="' + esc(r.id) + '"' + (r.pick ? " checked" : "") + '></td><td><b>' + esc(r.product || r.flavor_code || "") + "</b></td><td>" + esc(r.lot || "") + "</td><td>" + esc(r.lot_status || "") + "</td></tr>";
    }).join("") : '<tr><td colspan="4" class="muted">' + esc(tx("empty")) + "</td></tr>";
    var label = state.armed ? tx("yes").replace("{n}", n) : tx("confirmN").replace("{n}", n);
    return '<p class="hint">' + esc(tx("seaHint")) + "</p>" + nameField() +
      '<p><button type="button" class="primary" id="wl-sea-go"' + (n ? "" : " disabled") + ">" + esc(label) + "</button></p>" +
      '<div class="tblwrap"><table><thead><tr><th></th><th>' + esc(tx("product")) + "</th><th>" + esc(tx("lot")) + "</th><th>" + esc(tx("status")) + "</th></tr></thead><tbody>" + body + "</tbody></table></div>";
  }
  function coaHtml() {
    var rows = state.coa || [];
    var body = rows.length ? rows.map(function (r, i) {
      var names = coaFileNames(r, state.coaDocs);
      var armed = state.coaArmed === String(r.id);
      return "<tr><td>" + esc(String(r.recv_date || "").slice(0, 10)) + "</td><td>" + esc(r.supplier || "") + "</td><td><b>" + esc(r.contents || r.item_id || "") + '</b><div class="muted sm">' + esc(r.item_id || "") + "</div></td><td>" + esc(r.lot || "") + "</td><td>" + esc(names.join(", ")) + '</td><td><button type="button" class="primary sm" data-wl-coa="' + i + '">' + esc(armed ? tx("coaYes") : tx("coaGo")) + "</button></td></tr>";
    }).join("") : '<tr><td colspan="6" class="muted">' + esc(tx("empty")) + "</td></tr>";
    return '<p class="hint">' + esc(tx("coaHint")) + "</p>" + nameField() +
      '<div class="tblwrap"><table><thead><tr><th>' + esc(tx("date")) + "</th><th>" + esc(tx("supplier")) + "</th><th>" + esc(tx("item")) + "</th><th>" + esc(tx("lot")) + "</th><th>" + esc(tx("coaFile")) + "</th><th></th></tr></thead><tbody>" + body + "</tbody></table></div>";
  }
  function view() {
    var body = state.tab === "exp" ? expHtml() : state.tab === "sea" ? seaHtml() : state.tab === "coa" ? coaHtml() : putHtml();
    return '<div class="card" id="wl-root"><h2>' + esc(tx("nav")) + "</h2>" + tabs() + body + "</div>";
  }
  function render() {
    var host = $("view");
    if (!host) return;
    styleOnce();
    host.innerHTML = view();
  }
  function selectedSea() {
    return (state.sea || []).filter(function (r) { return r.pick; });
  }
  function open(ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    state.active = true;
    markNav();
    try { var nav = $("nav"), bd = $("navBackdrop"); if (nav) nav.classList.remove("open"); if (bd) bd.classList.remove("show"); } catch (e) {}
    loadClasses().then(function () {
      if (state.tab === "sea") return loadSea();
      if (state.tab === "coa") return loadCoa();
    }).then(function () { if (state.active) render(); });
    render();
  }
  function loadCoa() {
    var recv = [];
    try { recv = (root.DB && root.DB.receivingLog) ? root.DB.receivingLog() : []; } catch (e) { recv = []; }
    var c = client();
    var docsP = !c ? Promise.resolve([]) : c.from("coa_docs").select("id,lot,item_id,receiving_log_id,file_name").limit(2000).then(function (r) {
      if (r && r.error) return [];
      return (r && r.data) || [];
    }).catch(function () { return []; });
    return docsP.then(function (docs) {
      state.coaDocs = docs || [];
      state.coa = coaReleaseRows(recv, state.coaDocs);
      state.coaArmed = "";
    });
  }
  function loadSea() {
    var c = client();
    if (!c) { state.sea = []; return Promise.resolve(); }
    return c.from("seasoning_lots").select("id,flavor_code,product,lot,lot_status,review_note").in("lot_status", ["Unverified", "Review"]).limit(2000).then(function (r) {
      state.sea = ((r && r.data) || []).map(function (row) { row.pick = false; return row; });
      state.armed = false;
    }).catch(function () { state.sea = []; });
  }
  function markNav() {
    var nav = $("nav");
    if (!nav) return;
    nav.querySelectorAll(".navitem.active").forEach(function (b) { b.classList.remove("active"); });
    var m = $("wl-nav");
    if (m && state.active) m.classList.add("active");
  }
  async function doMove(index) {
    if (!root.DB || root.DB.mode !== "cloud") return toast(tx("cloud"));
    var name = ($("wl-name") && $("wl-name").value || "").trim();
    state.name = name;
    if (!name) return toast(tx("needName"));
    var rows = receivingRows();
    var row = rows[index];
    if (!row) return toast(tx("nothing"));
    var sel = doc.querySelector('[data-wl-dest="' + index + '"]');
    var dest = sel ? String(sel.value || "").trim() : "";
    if (!dest || SKIP[dest.toUpperCase()]) return toast(tx("nothing"));
    if (!moveIsSafe(row, rows)) return toast(tx("nothing"));
    var before = await readStock(row.item_id);
    if (!before) return toast(tx("nothing"));
    var srcBefore = before.filter(function (r) { return String(r.location).toUpperCase() === "RECEIVING" && sameLot(r.lot, row.lot); }).reduce(function (s, r) { return s + Number(r.qty); }, 0);
    var destBefore = before.filter(function (r) { return r.location === dest && sameLot(r.lot, row.lot); }).reduce(function (s, r) { return s + Number(r.qty); }, 0);
    var res;
    try { res = await root.DB.move(row.item, "RECEIVING", dest, row.qty, name); }
    catch (e) { return toast(tx("nothing")); }
    if (!res || res.ok === false) return toast(tx("nothing"));
    var after = await readStock(row.item_id);
    if (!after) return toast(tx("nothing"));
    var srcAfter = after.filter(function (r) { return String(r.location).toUpperCase() === "RECEIVING" && sameLot(r.lot, row.lot); }).reduce(function (s, r) { return s + Number(r.qty); }, 0);
    var destAfter = after.filter(function (r) { return r.location === dest && sameLot(r.lot, row.lot); }).reduce(function (s, r) { return s + Number(r.qty); }, 0);
    var left = Math.round((srcBefore - row.qty) * 1000) / 1000;
    var landed = Math.round((destBefore + row.qty) * 1000) / 1000;
    if (Math.abs(srcAfter - left) > 0.001 || Math.abs(destAfter - landed) > 0.001) return toast(tx("nothing"));
    toast(tx("moved") + " " + tx("landed"));
    if (state.active) render();
  }
  async function saveExp(index) {
    if (!root.DB || root.DB.mode !== "cloud" || typeof root.DB.setRawExpires !== "function") return toast(tx("cloud"));
    var rows = missingRows();
    var row = rows[index];
    var input = doc.querySelector('[data-wl-exp="' + index + '"]');
    var date = input ? String(input.value || "").trim() : "";
    if (!row || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return toast(tx("notSaved"));
    var res = await root.DB.setRawExpires({ itemId: row.item_id, lot: row.lot, location: row.location, expiresOn: date, quiet: true });
    if (!res || res.ok === false || res.skipped) return toast(tx("notSaved"));
    var after = await readStock(row.item_id);
    var hit = (after || []).filter(function (r) { return r.location === row.location && sameLot(r.lot, row.lot) && String(r.expires_on || "").slice(0, 10) === date; });
    if (!hit.length) return toast(tx("notSaved"));
    toast(tx("saved"));
    if (state.active) render();
  }
  async function confirmSea() {
    if (!root.DB || root.DB.mode !== "cloud" || typeof root.DB.updateSeasLot !== "function") return toast(tx("cloud"));
    var name = ($("wl-name") && $("wl-name").value || "").trim();
    state.name = name;
    if (!name) return toast(tx("needName"));
    var picks = selectedSea();
    if (!picks.length) { state.armed = false; return toast(tx("none")); }
    if (!state.armed) { state.armed = true; render(); return; }
    var note = "Confirmed by " + name + " " + new Date().toISOString().slice(0, 10);
    var n = 0;
    for (var i = 0; i < picks.length; i++) {
      var row = picks[i];
      var res = await root.DB.updateSeasLot(row.id, {
        flavor_code: row.flavor_code || "",
        product: row.product || "",
        lot: row.lot || "",
        lot_status: "Available",
        review_note: note
      }, name);
      if (!res || res.ok === false) return toast((res && res.msg) || tx("notSaved"));
      n++;
    }
    state.armed = false;
    toast(tx("confirmed").replace("{n}", n));
    await loadSea();
    if (state.active) render();
  }
  async function releaseCoa(index) {
    if (!root.DB || root.DB.mode !== "cloud" || typeof root.DB.releaseRawCoa !== "function") return toast(tx("cloud"));
    var name = ($("wl-name") && $("wl-name").value || state.name || "").trim();
    state.name = name;
    var row = (state.coa || [])[index];
    if (!row) return;
    if (!name) return toast(tx("needName"));
    if (state.coaArmed !== String(row.id)) {
      state.coaArmed = String(row.id);
      render();
      return;
    }
    var at = new Date().toISOString();
    var res = await commitCoaRelease({
      name: name,
      confirm: true,
      row: row,
      at: at,
      note: "",
      stock: root.DB.stock ? root.DB.stock() : [],
      items: root.DB.items ? root.DB.items() : [],
      releaseRawCoa: function (opts) { return root.DB.releaseRawCoa(opts); }
    });
    if (!res || res.ok === false) {
      state.coaArmed = "";
      return toast((res && res.msg) || tx("notSaved"));
    }
    state.coaArmed = "";
    toast(tx("coaDone"));
    await loadCoa();
    if (state.active) render();
    paintReleaseBadges();
  }
  function paintReleaseBadges() {
    if (!doc || !doc.querySelectorAll || !doc.createElement) return;
    var stock = [];
    var items = [];
    try {
      stock = (root.DB && root.DB.stock) ? root.DB.stock() : [];
      items = (root.DB && root.DB.items) ? root.DB.items() : [];
    } catch (e2) { return; }
    var keys = releaseKeys(state.coa, items);
    function mark(el) {
      if (!el || (el.querySelector && el.querySelector(".wl-unrel"))) return;
      var b = doc.createElement("span");
      b.className = "wl-unrel";
      b.textContent = tx("unreleased");
      el.appendChild(b);
    }
    function clear(el) {
      if (!el || !el.querySelector) return;
      var old = el.querySelector(".wl-unrel");
      if (old && old.parentNode) old.parentNode.removeChild(old);
    }
    styleOnce();
    var card = doc.querySelector(".locsel");
    if (card) {
      var h = card.querySelector("h2");
      var parts = String((h && h.textContent) || "").trim().split(/\s+/);
      var code = parts.length ? parts[parts.length - 1] : "";
      var locRows = stock.filter(function (r) {
        return r && r.location === code && String(r.item_id) !== "DEADSTOCK" && Number(r.qty) > 0;
      });
      var trs = card.querySelectorAll("table tbody tr");
      if (trs.length === locRows.length) {
        for (var i = 0; i < trs.length; i++) {
          var cell = trs[i].cells && trs[i].cells[0];
          if (!cell) continue;
          if (stockLacksRelease(locRows[i], keys)) mark(cell);
          else clear(cell);
        }
      }
    }
    var ivx = doc.querySelectorAll(".ivx-row");
    for (var j = 0; j < ivx.length; j++) {
      var btn = ivx[j].querySelector("[data-id]");
      var id = btn ? btn.getAttribute("data-id") : "";
      var ids = itemIdsFor(id, items);
      var lacks = stock.some(function (r) {
        return r && ids[String(r.item_id || "")] && stockLacksRelease(r, keys);
      });
      var codeEl = ivx[j].querySelector(".ivx-code");
      if (lacks) mark(codeEl); else clear(codeEl);
    }
    var body = doc.getElementById("dashBody");
    if (body) {
      var drows = body.querySelectorAll("tr");
      for (var k = 0; k < drows.length; k++) {
        var tr = drows[k];
        var iid = tr.getAttribute("data-item") || "";
        var icode = tr.getAttribute("data-code") || "";
        var idset = itemIdsFor(iid, items);
        if (icode) idset[icode] = 1;
        var hit = stock.some(function (r) {
          return r && idset[String(r.item_id || "")] && stockLacksRelease(r, keys);
        });
        var nameEl = tr.querySelector("b");
        if (hit) mark(nameEl); else clear(nameEl);
      }
    }
  }
  function injectNav() {
    var nav = $("nav");
    if (!nav || $("wl-nav")) return;
    if (!nav.querySelector(".navitem") && !nav.querySelector(".navlabel")) return;
    var btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "navitem";
    btn.id = "wl-nav";
    btn.innerHTML = '<i class="navico" data-lucide="list-checks"></i><span>' + esc(tx("nav")) + "</span>";
    btn.addEventListener("click", open);
    var anchor = null;
    var items = nav.querySelectorAll("[onclick]");
    for (var i = 0; i < items.length; i++) {
      if ((items[i].getAttribute("onclick") || "").indexOf("'shiplog'") >= 0) { anchor = items[i]; break; }
    }
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(btn, anchor.nextSibling);
    else nav.appendChild(btn);
    try { if (root.lucide && root.lucide.createIcons) root.lucide.createIcons(); } catch (e) {}
  }
  function boot() {
    root.SMK_VIEW_LOCKS = root.SMK_VIEW_LOCKS || [];
    root.SMK_VIEW_LOCKS.push(function () { return state.active && onScreen(); });
    root.SMK_BUSY = root.SMK_BUSY || [];
    root.SMK_BUSY.push(function () {
      if (!state.active || !onScreen()) return false;
      var ae = doc.activeElement;
      if (ae && ae.closest && ae.closest("#wl-root") && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return true;
      return false;
    });
    if (doc) {
      doc.addEventListener("click", function (e) {
        var t = e.target && e.target.closest ? e.target.closest("#nav .navitem, [data-dept-sub], [data-dept-tool], #deptbar [data-dept], #dept-back") : null;
        if (!t || t.id === "wl-nav") return;
        state.active = false;
      }, true);
      doc.addEventListener("click", function (e) {
        var t = e.target;
        if (!t || !t.closest || !t.closest("#wl-root")) return;
        if (t.id === "wl-name") return;
        var tab = t.getAttribute && t.getAttribute("data-wl-tab");
        if (tab) {
          state.tab = tab;
          state.armed = false;
          state.coaArmed = "";
          var next = tab === "sea" ? loadSea() : tab === "coa" ? loadCoa() : Promise.resolve();
          next.then(function () { if (state.active) render(); paintReleaseBadges(); });
          return;
        }
        if (t.id === "wl-exp-all") { state.expAll = !state.expAll; render(); return; }
        if (t.id === "wl-sea-go") { Promise.resolve(confirmSea()).catch(function (err) { toast(String(err && err.message || err)); }); return; }
        var move = t.getAttribute && t.getAttribute("data-wl-move");
        if (move != null) { Promise.resolve(doMove(Number(move))).catch(function () { toast(tx("nothing")); }); return; }
        var exp = t.getAttribute && t.getAttribute("data-wl-exp-save");
        if (exp != null) { Promise.resolve(saveExp(Number(exp))).catch(function () { toast(tx("notSaved")); }); return; }
        var coa = t.getAttribute && t.getAttribute("data-wl-coa");
        if (coa != null) { Promise.resolve(releaseCoa(Number(coa))).catch(function (err) { toast(String(err && err.message || err)); }); }
      });
      doc.addEventListener("change", function (e) {
        var t = e.target;
        if (!t || !t.getAttribute) return;
        var id = t.getAttribute("data-wl-sea");
        if (!id) return;
        state.armed = false;
        (state.sea || []).forEach(function (r) { if (String(r.id) === String(id)) r.pick = !!t.checked; });
        render();
      });
      doc.addEventListener("input", function (e) {
        if (e.target && e.target.id === "wl-name") state.name = e.target.value;
      });
    }
    try {
      var mo = new MutationObserver(function () { injectNav(); paintReleaseBadges(); });
      mo.observe(doc.documentElement, { childList: true, subtree: true });
    } catch (e) {}
    var lastRecv = -1;
    function watchCoa() {
      if (!root.DB || typeof root.DB.onChange !== "function" || state.coaWatch) return;
      state.coaWatch = true;
      root.DB.onChange(function () {
        if (state.coaArmed) return;
        var n = 0;
        try { n = (root.DB.receivingLog && root.DB.receivingLog().length) || 0; } catch (e2) { n = 0; }
        if (n === lastRecv && (state.coa || []).length) return;
        lastRecv = n;
        loadCoa().then(function () { paintReleaseBadges(); });
      });
    }
    watchCoa();
    injectNav();
    paintReleaseBadges();
  }
  root.WORKLISTS = {
    open: open, receivingRows: receivingRows, missingRows: missingRows, moveIsSafe: moveIsSafe, zones: zones,
    coaReleaseRows: coaReleaseRows, copyReleaseToStock: copyReleaseToStock, commitCoaRelease: commitCoaRelease,
    stockLacksRelease: stockLacksRelease, releaseKeys: releaseKeys, hasCoa: hasCoa, usageAllowed: usageAllowed
  };
  if (doc) {
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
