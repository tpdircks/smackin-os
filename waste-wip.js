/* ============================================================================
   Smackin' OS - Waste log and WIP snapshot (waste-wip.js)
   Brian, 2026-12-01. Waste is entered here directly (no paper form) so the ERP
   (os-viewer API) can read it.
   - Waste log (window.WASTELOG): shift lead, end of each shift. One row per
     shift per line (and flavor/size, waste type, reason). "No waste this
     shift" saves a zero row (waste_type none, reason none, quantity 0) so a
     blank day does not read as no waste.
   - WIP snapshot (window.WIPSNAP): production supervisor, end of each
     production day. One row per flavor / size / stage / location.
   Tables public.waste_log and public.wip_snapshot (open plant RLS, same as
   pmac_log; erp_reader can select). Schema:
   supabase/migrations/20261201170000_waste_log_wip_snapshot.sql
   v331: each waste save adds its own row. One unit per waste type.
   Saving real waste voids that shift/line's No waste row; No waste is refused
   when waste is already logged (DB trigger waste_log_none_guard).
   v332: rows are PERMANENT. No delete from the app or the API (DB triggers
   block DELETE and TRUNCATE for every role). A mistake is Edited (every
   change is kept in audit_log) or Voided with a reason (voided_at, voided_by,
   void_reason; voided rows are frozen and stay in the table). Film is counted
   in bags. Export CSV downloads every row including voided ones.
   WIP snapshot is held: no menu or Home button opens it (table kept, unused).
   Cloud only. One observer. No timers.
   ========================================================================== */
(function (root) {
  "use strict";

  var SIZES = ["", "1.5 oz", "2.75 oz", "4 oz", "other"];
  var WASTE_TYPES = ["seed", "seasoning", "film", "finished_bags"];
  var REASONS = ["startup_changeover", "seal_film_defect", "spill", "qa_reject", "weight_out_of_spec", "other"];
  var WASTE_UNITS = ["lb", "kg", "bags", "cases", "rolls", "ft", "each"];
  var STAGES = ["seasoned_bulk", "bagged_not_cased", "cased_not_palletized"];
  var WIP_UNITS = ["lb", "kg", "bags", "cases", "totes", "each"];
  var STAGE_UNIT = { seasoned_bulk: "lb", bagged_not_cased: "bags", cased_not_palletized: "cases" };
  var TYPE_UNIT = { seed: "lb", seasoning: "lb", film: "bags", finished_bags: "bags" };
  var CAP = 1000000;
  var LS_NAME = "waste-wip-name";

  function lang() {
    if (typeof document === "undefined") return "en";
    var es = document.getElementById("lang-es");
    var pt = document.getElementById("lang-pt");
    if (es && es.classList.contains("active")) return "es";
    if (pt && pt.classList.contains("active")) return "pt";
    return "en";
  }
  var TXT = {
    en: {
      wTitle: "Waste log", wHint: "Shift lead or assistant lead: enter waste here at the end of each shift. One row for each line, flavor/size, waste type and reason. If there was no waste, tick No waste this shift. Entries are permanent: fix a mistake with Edit, or Void it with a reason. Film is counted in bags.",
      sTitle: "WIP snapshot", sHint: "Production supervisor, end of each production day. One row per flavor, size, stage and location. The QA paper stays the source of truth.",
      date: "Date", shift: "Shift", line: "Line", flavor: "Flavor", size: "Size", type: "Waste type", qty: "Quantity", unit: "Unit", reason: "Reason",
      reasonNote: "Reason note (needed for Other)", notes: "Notes (optional)", notesH: "Notes", by: "Entered by", stage: "Stage", location: "Location",
      noWaste: "No waste this shift (saves a 0 row)", save: "Save", saveEdit: "Save changes", cancel: "Cancel", edit: "Edit", refresh: "Refresh",
      saved: "Saved", fail: "Not saved.", cloud: "Sign in to use this screen. It saves to the shared database only.",
      needLine: "Pick or type the line.", needBy: "Type your name.", needQty: "Quantity must be a number 0 or more.", needType: "Pick the waste type.",
      needReason: "Pick the reason.", needNote: "Reason Other needs a note.", needFlavor: "Pick the flavor.", needStage: "Pick the stage.", needLoc: "Type the location.",
      needDate: "Pick the date.", zeroHint: "For waste above 0 pick a type and reason. Use No waste this shift for a 0 row.",
      empty: "Nothing logged yet.", recent: "Last 30 days", anyFlavor: "Not flavor specific", anySize: "Not size specific", pick: "Pick...",
      none: "No waste", total: "rows",
      sameKey: "Each save adds its own row. Use Edit to fix a row, or Void on your own row (a reason is required). Rows are never deleted.", del: "Void", voidPrompt: "Why are you voiding this row? (required)", voidedMsg: "Voided", notMine: "Only the person who entered this row can void it.", voidNeed: "A reason is required to void a row.", exportCsv: "Export CSV (all rows)", voidLabel: "VOID", voidReasonLbl: "Reason", wasteExists: "This shift and line already has waste logged. Void those rows first if there really was none.", noneExists: "No waste is already saved for this shift and line.", unitFixed: "Unit is set by the waste type.", voidedFrozen: "This row is voided and cannot be changed.", permanent: "Waste rows are permanent. Void the row with a reason instead.",
      sameKeyWip: "Same date, flavor, size, stage and location updates that row.",
      t_seed: "Seed", t_seasoning: "Seasoning", t_film: "Film", t_finished_bags: "Finished bags", t_none: "None",
      r_startup_changeover: "Startup / changeover", r_seal_film_defect: "Seal / film defect", r_spill: "Spill", r_qa_reject: "QA reject",
      r_weight_out_of_spec: "Weight out of spec", r_other: "Other", r_none: "None",
      s_seasoned_bulk: "Seasoned bulk, not bagged", s_bagged_not_cased: "Bagged, not cased", s_cased_not_palletized: "Cased, not palletized",
      z_other: "Other size"
    },
    es: {
      wTitle: "Registro de desperdicio", wHint: "Lider o asistente de turno: registre el desperdicio aqui al final de cada turno. Una fila por linea, sabor/tamano, tipo y razon. Si no hubo desperdicio, marque Sin desperdicio. Los registros son permanentes: corrija con Editar o Anule con una razon. La pelicula se cuenta en bolsas.",
      sTitle: "Foto de WIP", sHint: "Supervisor de produccion, al final de cada dia de produccion. Una fila por sabor, tamano, etapa y ubicacion. El papel de QA sigue siendo la fuente oficial.",
      date: "Fecha", shift: "Turno", line: "Linea", flavor: "Sabor", size: "Tamano", type: "Tipo de desperdicio", qty: "Cantidad", unit: "Unidad", reason: "Razon",
      reasonNote: "Nota de razon (necesaria para Otra)", notes: "Notas (opcional)", notesH: "Notas", by: "Registrado por", stage: "Etapa", location: "Ubicacion",
      noWaste: "Sin desperdicio este turno (guarda una fila en 0)", save: "Guardar", saveEdit: "Guardar cambios", cancel: "Cancelar", edit: "Editar", refresh: "Actualizar",
      saved: "Guardado", fail: "No guardado.", cloud: "Inicie sesion para usar esta pantalla. Solo guarda en la base compartida.",
      needLine: "Elija o escriba la linea.", needBy: "Escriba su nombre.", needQty: "La cantidad debe ser 0 o mas.", needType: "Elija el tipo.",
      needReason: "Elija la razon.", needNote: "Otra razon necesita una nota.", needFlavor: "Elija el sabor.", needStage: "Elija la etapa.", needLoc: "Escriba la ubicacion.",
      needDate: "Elija la fecha.", zeroHint: "Para desperdicio mayor a 0 elija tipo y razon. Use Sin desperdicio para una fila en 0.",
      empty: "Nada registrado.", recent: "Ultimos 30 dias", anyFlavor: "Sin sabor especifico", anySize: "Sin tamano especifico", pick: "Elegir...",
      none: "Sin desperdicio", total: "filas",
      sameKey: "Cada guardado agrega su propia fila. Use Editar para corregir, o Anular en su propia fila (se requiere una razon). Las filas nunca se borran.", del: "Anular", voidPrompt: "Por que anula esta fila? (obligatorio)", voidedMsg: "Anulada", notMine: "Solo quien registro esta fila puede anularla.", voidNeed: "Se requiere una razon para anular.", exportCsv: "Exportar CSV (todas las filas)", voidLabel: "ANULADA", voidReasonLbl: "Razon", wasteExists: "Este turno y linea ya tiene desperdicio registrado. Anule esas filas primero si de verdad no hubo.", noneExists: "Sin desperdicio ya esta guardado para este turno y linea.", unitFixed: "La unidad depende del tipo de desperdicio.", voidedFrozen: "Esta fila esta anulada y no se puede cambiar.", permanent: "Las filas son permanentes. Anule la fila con una razon.",
      sameKeyWip: "La misma fecha, sabor, tamano, etapa y ubicacion actualiza esa fila.",
      t_seed: "Semilla", t_seasoning: "Sazon", t_film: "Pelicula", t_finished_bags: "Bolsas terminadas", t_none: "Ninguno",
      r_startup_changeover: "Arranque / cambio", r_seal_film_defect: "Defecto de sello / pelicula", r_spill: "Derrame", r_qa_reject: "Rechazo QA",
      r_weight_out_of_spec: "Peso fuera de especificacion", r_other: "Otra", r_none: "Ninguna",
      s_seasoned_bulk: "Granel sazonado, sin embolsar", s_bagged_not_cased: "Embolsado, sin caja", s_cased_not_palletized: "En caja, sin paleta",
      z_other: "Otro tamano"
    },
    pt: {
      wTitle: "Registro de desperdicio", wHint: "Lider ou assistente de turno: lance o desperdicio aqui no fim de cada turno. Uma linha por maquina, sabor/tamanho, tipo e motivo. Se nao houve desperdicio, marque Sem desperdicio. Os registros sao permanentes: corrija com Editar ou Anule com um motivo. O filme conta em sacos.",
      sTitle: "Foto do WIP", sHint: "Supervisor de producao, no fim de cada dia de producao. Uma linha por sabor, tamanho, etapa e local. O papel de QA continua sendo a fonte oficial.",
      date: "Data", shift: "Turno", line: "Linha", flavor: "Sabor", size: "Tamanho", type: "Tipo de desperdicio", qty: "Quantidade", unit: "Unidade", reason: "Motivo",
      reasonNote: "Nota do motivo (obrigatoria para Outro)", notes: "Notas (opcional)", notesH: "Notas", by: "Lancado por", stage: "Etapa", location: "Local",
      noWaste: "Sem desperdicio neste turno (salva uma linha 0)", save: "Salvar", saveEdit: "Salvar alteracoes", cancel: "Cancelar", edit: "Editar", refresh: "Atualizar",
      saved: "Salvo", fail: "Nao salvo.", cloud: "Entre para usar esta tela. Ela salva so na base compartilhada.",
      needLine: "Escolha ou digite a linha.", needBy: "Digite seu nome.", needQty: "A quantidade deve ser 0 ou mais.", needType: "Escolha o tipo.",
      needReason: "Escolha o motivo.", needNote: "Motivo Outro precisa de nota.", needFlavor: "Escolha o sabor.", needStage: "Escolha a etapa.", needLoc: "Digite o local.",
      needDate: "Escolha a data.", zeroHint: "Para desperdicio acima de 0 escolha tipo e motivo. Use Sem desperdicio para uma linha 0.",
      empty: "Nada lancado.", recent: "Ultimos 30 dias", anyFlavor: "Sem sabor especifico", anySize: "Sem tamanho especifico", pick: "Escolher...",
      none: "Sem desperdicio", total: "linhas",
      sameKey: "Cada salvamento adiciona sua propria linha. Use Editar para corrigir, ou Anular na sua propria linha (motivo obrigatorio). As linhas nunca sao apagadas.", del: "Anular", voidPrompt: "Por que anula esta linha? (obrigatorio)", voidedMsg: "Anulada", notMine: "So quem lancou esta linha pode anula-la.", voidNeed: "Um motivo e obrigatorio para anular.", exportCsv: "Exportar CSV (todas as linhas)", voidLabel: "ANULADA", voidReasonLbl: "Motivo", wasteExists: "Este turno e linha ja tem desperdicio lancado. Anule essas linhas primeiro se realmente nao houve.", noneExists: "Sem desperdicio ja esta salvo para este turno e linha.", unitFixed: "A unidade depende do tipo de desperdicio.", voidedFrozen: "Esta linha esta anulada e nao pode ser alterada.", permanent: "As linhas sao permanentes. Anule a linha com um motivo.",
      sameKeyWip: "A mesma data, sabor, tamanho, etapa e local atualiza essa linha.",
      t_seed: "Semente", t_seasoning: "Tempero", t_film: "Filme", t_finished_bags: "Sacos prontos", t_none: "Nenhum",
      r_startup_changeover: "Partida / troca", r_seal_film_defect: "Defeito de selo / filme", r_spill: "Derramamento", r_qa_reject: "Rejeicao QA",
      r_weight_out_of_spec: "Peso fora da especificacao", r_other: "Outro", r_none: "Nenhum",
      s_seasoned_bulk: "Granel temperado, sem ensacar", s_bagged_not_cased: "Ensacado, sem caixa", s_cased_not_palletized: "Em caixa, sem palete",
      z_other: "Outro tamanho"
    }
  };
  function tx(k) {
    var d = TXT[lang()] || TXT.en;
    return d[k] != null ? d[k] : (TXT.en[k] != null ? TXT.en[k] : k);
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c];
    });
  }
  function trim(v) { return String(v == null ? "" : v).trim(); }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function daysAgoISO(n) {
    var d = new Date();
    d.setDate(d.getDate() - n);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function qtyOk(v) {
    var s = trim(v);
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    var n = Number(s);
    if (n !== n || n < 0 || n > CAP) return null;
    return n;
  }
  function isDate(v) { return /^\d{4}-\d{2}-\d{2}$/.test(trim(v)); }

  // ---- Pure row builders (Node checks use these) ----
  function wasteRow(input, email) {
    input = input || {};
    var d = trim(input.log_date);
    if (!isDate(d)) return { ok: false, msg: "needDate" };
    var shift = parseInt(input.shift, 10);
    if (!(shift >= 1 && shift <= 3)) shift = 1;
    var line = trim(input.line);
    if (!line) return { ok: false, msg: "needLine" };
    var size = trim(input.bag_size);
    if (SIZES.indexOf(size) < 0) size = "";
    var by = trim(input.entered_by);
    if (!by) return { ok: false, msg: "needBy" };
    var zero = !!input.no_waste;
    var type = zero ? "none" : trim(input.waste_type);
    var reason = zero ? "none" : trim(input.reason);
    var qty = zero ? 0 : qtyOk(input.quantity);
    var unit = zero ? "lb" : (TYPE_UNIT[type] || "lb");
    if (!zero) {
      if (WASTE_TYPES.indexOf(type) < 0) return { ok: false, msg: "needType" };
      if (REASONS.indexOf(reason) < 0) return { ok: false, msg: "needReason" };
      if (qty == null) return { ok: false, msg: "needQty" };
    }
    var note = zero ? "" : trim(input.reason_note);
    if (reason === "other" && !note) return { ok: false, msg: "needNote" };
    return {
      ok: true,
      row: {
        log_date: d,
        shift: shift,
        line: line,
        flavor_code: trim(input.flavor_code),
        flavor_name: trim(input.flavor_name),
        bag_size: size,
        waste_type: type,
        quantity: qty,
        unit: unit,
        reason: reason,
        reason_note: note || null,
        notes: trim(input.notes) || null,
        entered_by: by,
        entered_by_email: trim(email) || null,
        source: "os",
        updated_at: new Date().toISOString()
      }
    };
  }
  function wipRow(input, email) {
    input = input || {};
    var d = trim(input.snap_date);
    if (!isDate(d)) return { ok: false, msg: "needDate" };
    var code = trim(input.flavor_code);
    if (!code) return { ok: false, msg: "needFlavor" };
    var stage = trim(input.stage);
    if (STAGES.indexOf(stage) < 0) return { ok: false, msg: "needStage" };
    var qty = qtyOk(input.quantity);
    if (qty == null) return { ok: false, msg: "needQty" };
    var loc = trim(input.location);
    if (!loc) return { ok: false, msg: "needLoc" };
    var by = trim(input.entered_by);
    if (!by) return { ok: false, msg: "needBy" };
    var size = trim(input.bag_size);
    if (SIZES.indexOf(size) < 0) size = "";
    var unit = trim(input.unit) || STAGE_UNIT[stage];
    if (WIP_UNITS.indexOf(unit) < 0) unit = STAGE_UNIT[stage];
    return {
      ok: true,
      row: {
        snap_date: d,
        flavor_code: code,
        flavor_name: trim(input.flavor_name),
        bag_size: size,
        stage: stage,
        quantity: qty,
        unit: unit,
        location: loc,
        notes: trim(input.notes) || null,
        entered_by: by,
        entered_by_email: trim(email) || null,
        source: "os",
        updated_at: new Date().toISOString()
      }
    };
  }

  // ---- Reference lists ----
  function flavorList() {
    var out = [];
    var seen = {};
    try {
      var list = root.TRACE && root.TRACE.flavors ? root.TRACE.flavors : [];
      for (var i = 0; i < list.length; i++) {
        var f = list[i];
        var code = Array.isArray(f) ? f[0] : f && f.code;
        var name = Array.isArray(f) ? f[1] : f && f.name;
        var status = Array.isArray(f) ? (f[4] || "active") : (f && f.status) || "active";
        if (!code || status !== "active" || seen[code]) continue;
        seen[code] = 1;
        out.push({ code: String(code), name: String(name || code) });
      }
    } catch (e) {}
    if (!out.length) {
      var k = root.KITS_FLAVORS || { S01: "OG Original", S02: "Cinnamon Churro", S03: "Backyard BBQ", S04: "Garlic Parmesan", S05: "Dill Pickle", S06: "Cracked Pepper", S07: "Cheddar Jalapeno", S08: "Ranch", S09: "Maple Brown Sugar", S10: "Lemon Pepper", S11: "Sour Cream & Onion" };
      Object.keys(k).forEach(function (c) { out.push({ code: c, name: k[c] }); });
    }
    return out;
  }
  function flavorName(code) {
    var l = flavorList();
    for (var i = 0; i < l.length; i++) if (l[i].code === code) return l[i].name;
    return "";
  }

  // ---- Shared screen state ----
  var sb = null;
  var email = "";
  var lines = [];
  var screens = {};

  function $(id) { return typeof document === "undefined" ? null : document.getElementById(id); }
  function toast(m) {
    var t = $("toast");
    if (!t) return;
    t.textContent = m;
    t.classList.add("show");
    setTimeout(function () { t.classList.remove("show"); }, 2200);
  }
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
    try {
      sb = root.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storage: authStore() || undefined }
      });
    } catch (e) { sb = null; }
    return sb;
  }
  function cloudReady() { return !!(root.DB && root.DB.mode === "cloud" && client()); }
  function readEmail() {
    if (root.SMK_USER_EMAIL) return String(root.SMK_USER_EMAIL);
    if (root.POLINES && typeof root.POLINES.currentEmail === "function") return String(root.POLINES.currentEmail() || "");
    return email || "";
  }
  function ensureEmail() {
    var known = readEmail();
    var c = client();
    if (!c || !c.auth || typeof c.auth.getSession !== "function") return Promise.resolve(known);
    return c.auth.getSession().then(function (r) {
      var s = r && r.data && r.data.session;
      if (s && s.user && s.user.email) email = String(s.user.email);
      return email || known;
    }).catch(function () { return known; });
  }
  function lastName() { try { return root.localStorage.getItem(LS_NAME) || ""; } catch (e) { return ""; } }
  function keepName(n) { try { if (n) root.localStorage.setItem(LS_NAME, n); } catch (e) {} }
  function loadLines() {
    var c = client();
    if (!c || lines.length) return Promise.resolve(lines);
    return c.from("line_status").select("area,machine,sort").order("sort", { ascending: true }).limit(200).then(function (r) {
      var d = (r && r.data) ? r.data : [];
      var seen = {};
      lines = [];
      d.forEach(function (x) {
        var m = trim(x.machine);
        if (!m || seen[m]) return;
        seen[m] = 1;
        lines.push(m);
      });
      return lines;
    }).catch(function () { return lines; });
  }

  function opts(list, cur, label, blankLabel) {
    var h = blankLabel != null ? '<option value=""' + (cur ? "" : " selected") + ">" + esc(blankLabel) + "</option>" : "";
    return h + list.map(function (v) {
      return '<option value="' + esc(v) + '"' + (v === cur ? " selected" : "") + ">" + esc(label ? label(v) : v) + "</option>";
    }).join("");
  }
  function flavorOpts(cur, blankLabel) {
    var l = flavorList();
    var h = '<option value=""' + (cur ? "" : " selected") + ">" + esc(blankLabel) + "</option>";
    var found = !cur;
    h += l.map(function (f) {
      if (f.code === cur) found = true;
      return '<option value="' + esc(f.code) + '"' + (f.code === cur ? " selected" : "") + ">" + esc(f.code + " - " + f.name) + "</option>";
    }).join("");
    if (!found) h += '<option value="' + esc(cur) + '" selected>' + esc(cur) + "</option>";
    return h;
  }
  function sizeLabel(v) { return v === "other" ? tx("z_other") : v; }

  // ---- One screen factory for both tables ----
  function makeScreen(cfg) {
    var S = { open: false, saving: false, rows: [], draft: {}, editId: null, error: "", loaded: false, skip: false };
    screens[cfg.id] = S;
    function capture() {
      if (!$(cfg.prefix + "-date")) return;
      var d = {};
      cfg.fields.forEach(function (f) {
        var el = $(cfg.prefix + "-" + f.el);
        if (!el) return;
        d[f.key] = el.type === "checkbox" ? !!el.checked : el.value;
      });
      S.draft = d;
    }
    function current() {
      if (!S.editId) return null;
      for (var i = 0; i < S.rows.length; i++) if (String(S.rows[i].id) === String(S.editId)) return S.rows[i];
      return null;
    }
    function paint() {
      var host = $("view");
      if (!host) return;
      if (!S.saving && !S.skip) capture();
      S.skip = false;
      host.innerHTML = cfg.html(S, current());
      host.setAttribute("data-wastewip", cfg.id);
    }
    function load() {
      var c = client();
      if (!c) return Promise.reject(new Error(tx("cloud")));
      return c.from(cfg.table).select("*").gte(cfg.dateCol, daysAgoISO(30))
        .order(cfg.dateCol, { ascending: false }).order("created_at", { ascending: false }).limit(1000)
        .then(function (r) {
          if (r && r.error) throw new Error(r.error.message || tx("fail"));
          S.rows = (r && r.data) ? r.data : [];
          S.loaded = true;
          return S.rows;
        });
    }
    function showError(e) {
      var host = $("view");
      if (!host || !S.open) return;
      var msg = (e && e.message) || tx("fail");
      host.innerHTML = '<div id="' + cfg.prefix + '-root"><div class="card"><h2>' + esc(tx(cfg.title)) + '</h2><p class="hint">' + esc(msg) + "</p></div></div>";
      host.setAttribute("data-wastewip", cfg.id);
    }
    function open() {
      Object.keys(screens).forEach(function (k) { if (k !== cfg.id) screens[k].open = false; });
      S.open = true;
      S.error = "";
      var host = $("view");
      if (host && !host.querySelector("#" + cfg.prefix + "-root")) {
        host.innerHTML = '<div id="' + cfg.prefix + '-root"><div class="card"><h2>' + esc(tx(cfg.title)) + '</h2><p class="muted">Loading...</p></div></div>';
        host.setAttribute("data-wastewip", cfg.id);
      }
      if (!cloudReady()) { showError(new Error(tx("cloud"))); return; }
      ensureEmail().then(function (who) {
        email = who || "";
        return Promise.all([load(), loadLines()]);
      }).then(function () { if (S.open) paint(); }).catch(showError);
    }
    function save() {
      if (S.saving) return;
      capture();
      var built = cfg.build(S.draft, email || readEmail());
      if (!built.ok) { S.error = tx(built.msg); paint(); return; }
      var c = client();
      if (!c || !cloudReady()) { S.error = tx("cloud"); paint(); return; }
      S.saving = true;
      var prev = current();
      var q = prev
        ? c.from(cfg.table).update(built.row).eq("id", prev.id).select("id")
        : (cfg.insertOnly ? c.from(cfg.table).insert(built.row).select("id") : c.from(cfg.table).upsert(built.row, { onConflict: cfg.conflict }).select("id"));
      q.then(function (r) {
        S.saving = false;
        if (r && r.error) { S.error = cfg.errMsg ? cfg.errMsg(r.error) : ((r.error.code === "23505" ? cfg.dupMsg() + " " : "") + (r.error.message || tx("fail"))); paint(); return; }
        if (!r || !r.data || !r.data.length) { S.error = tx("fail"); paint(); return; }
        keepName(built.row.entered_by);
        S.error = "";
        S.editId = null;
        S.draft = cfg.keepAfterSave(S.draft);
        S.skip = true;
        toast(tx("saved"));
        load().then(function () { if (S.open) paint(); }).catch(showError);
      }).catch(function (e) {
        S.saving = false;
        S.error = (e && e.message) || tx("fail");
        paint();
      });
    }
    var api = {
      open: open,
      save: save,
      paint: paint,
      refresh: function () {
        if (S.saving) return;
        capture();
        load().then(function () { if (S.open) paint(); }).catch(showError);
      },
      edit: function (id) {
        capture();
        for (var k = 0; k < S.rows.length; k++) if (String(S.rows[k].id) === String(id) && S.rows[k].voided_at) { S.error = tx("voidedFrozen"); S.skip = true; paint(); return; }
        S.editId = id;
        S.error = "";
        var row = current();
        if (row) { S.draft = cfg.fromRow(row); S.skip = true; }
        paint();
        try { root.scrollTo(0, 0); } catch (e) {}
      },
      cancel: function () { S.editId = null; S.draft = {}; S.error = ""; S.skip = true; paint(); },
      changed: function () { capture(); paint(); },
      voidRow: function (id) {
        if (!cfg.allowVoid || S.saving) return;
        var row = null;
        for (var i = 0; i < S.rows.length; i++) if (String(S.rows[i].id) === String(id)) row = S.rows[i];
        if (!row || row.voided_at) return;
        capture();
        if (!isMine(row)) { S.error = tx("notMine"); S.skip = true; paint(); return; }
        var why = root.prompt ? trim(root.prompt(tx("voidPrompt"), "")) : "";
        if (!why) { S.error = tx("voidNeed"); S.skip = true; paint(); return; }
        var who = trim((S.draft && S.draft.entered_by) || lastName() || row.entered_by);
        var c = client();
        if (!c || !cloudReady()) { S.error = tx("cloud"); S.skip = true; paint(); return; }
        S.saving = true;
        c.from(cfg.table).update({ voided_at: new Date().toISOString(), voided_by: who, void_reason: why }).eq("id", row.id).is("voided_at", null).select("id").then(function (r) {
          S.saving = false;
          if (r && r.error) { S.error = cfg.errMsg ? cfg.errMsg(r.error) : (r.error.message || tx("fail")); S.skip = true; paint(); return; }
          if (!r || !r.data || !r.data.length) { S.error = tx("fail"); S.skip = true; paint(); return; }
          if (String(S.editId) === String(row.id)) { S.editId = null; S.draft = {}; }
          S.error = "";
          S.skip = true;
          toast(tx("voidedMsg"));
          load().then(function () { if (S.open) paint(); }).catch(showError);
        }).catch(function (e) { S.saving = false; S.error = (e && e.message) || tx("fail"); S.skip = true; paint(); });
      },
      exportCsv: function () {
        var c = client();
        if (!c || !cloudReady()) { S.error = tx("cloud"); S.skip = true; paint(); return; }
        var all = [];
        function page(from) {
          return c.from(cfg.table).select("*").order(cfg.dateCol, { ascending: true }).order("created_at", { ascending: true }).range(from, from + 999).then(function (r) {
            if (r && r.error) throw new Error(r.error.message || tx("fail"));
            var d = (r && r.data) || [];
            all = all.concat(d);
            return d.length === 1000 ? page(from + 1000) : all;
          });
        }
        page(0).then(function (rows) {
          var csv = toCsv(rows);
          var blob = new root.Blob([csv], { type: "text/csv" });
          var url = root.URL.createObjectURL(blob), a = root.document.createElement("a");
          a.href = url; a.download = cfg.table + "-" + todayISO() + ".csv";
          root.document.body.appendChild(a); a.click();
          setTimeout(function () { root.URL.revokeObjectURL(url); a.remove(); }, 1500);
        }).catch(function (e) { S.error = (e && e.message) || tx("fail"); S.skip = true; paint(); });
      },
      state: function () { return S; }
    };
    return api;
  }

  function toCsv(rows) {
    if (!rows.length) return "";
    var cols = Object.keys(rows[0]);
    function q(v) { v = v == null ? "" : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
    return [cols.join(",")].concat(rows.map(function (r) { return cols.map(function (k) { return q(r[k]); }).join(","); })).join("\n") + "\n";
  }
  function myEmail() { return String(readEmail() || email || "").trim().toLowerCase(); }
  function isMine(r) {
    var me = myEmail();
    return !!(me && r && r.entered_by_email && String(r.entered_by_email).trim().toLowerCase() === me);
  }
  function wasteErr(e) {
    var m = String((e && e.message) || "");
    if (/WASTE_EXISTS/.test(m)) return tx("wasteExists");
    if (/WASTE_VOIDED/.test(m)) return tx("voidedFrozen");
    if (/WASTE_PERMANENT/.test(m)) return tx("permanent");
    if (e && e.code === "23505" && /waste_log_one_none/.test(m)) return tx("noneExists");
    return m || tx("fail");
  }
  function errBlock(S, prefix) {
    return S.error ? '<p class="hint" id="' + prefix + '-err" style="color:#b42318;font-weight:700">' + esc(S.error) + "</p>" : "";
  }
  function byVal(src) { return src.entered_by != null && src.entered_by !== "" ? src.entered_by : lastName(); }

  var WASTE = makeScreen({
    id: "wastelog", prefix: "wl", table: "waste_log", dateCol: "log_date", title: "wTitle",
    insertOnly: true, allowVoid: true, errMsg: wasteErr,
    dupMsg: function () { return tx("noneExists"); },
    build: function (d, em) { var x = Object.assign({}, d); x.flavor_name = flavorName(x.flavor_code); return wasteRow(x, em); },
    fields: [
      { key: "log_date", el: "date" }, { key: "shift", el: "shift" }, { key: "line", el: "line" }, { key: "no_waste", el: "zero" },
      { key: "flavor_code", el: "flavor" }, { key: "bag_size", el: "size" }, { key: "waste_type", el: "type" }, { key: "quantity", el: "qty" },
      { key: "unit", el: "unit" }, { key: "reason", el: "reason" }, { key: "reason_note", el: "rnote" }, { key: "notes", el: "notes" }, { key: "entered_by", el: "by" }
    ],
    fromRow: function (r) {
      var zero = r.waste_type === "none";
      return { log_date: String(r.log_date || "").slice(0, 10), shift: String(r.shift || 1), line: r.line || "", no_waste: zero, flavor_code: r.flavor_code || "", bag_size: r.bag_size || "",
        waste_type: zero ? "" : r.waste_type, quantity: r.quantity == null ? "" : String(r.quantity), unit: r.unit || "", reason: zero ? "" : r.reason,
        reason_note: r.reason_note || "", notes: r.notes || "", entered_by: r.entered_by || "" };
    },
    keepAfterSave: function (d) { return { log_date: d.log_date, shift: d.shift, line: d.line, entered_by: d.entered_by }; },
    html: function (S, editing) {
      var src = S.draft || {};
      var zero = !!src.no_waste;
      var dis = zero ? " disabled" : "";
      var unit = zero ? "lb" : (TYPE_UNIT[src.waste_type] || "");
      var lineList = '<datalist id="wl-lines">' + lines.map(function (l) { return '<option value="' + esc(l) + '"></option>'; }).join("") + "</datalist>";
      var form = '<div class="ordform" id="wl-form">' + lineList +
        (editing ? '<p class="hint">&#9998; ' + esc(tx("edit")) + "</p>" : "") +
        '<div class="row"><div><label>' + esc(tx("date")) + '</label><input id="wl-date" type="date" value="' + esc(src.log_date || todayISO()) + '"></div>' +
        '<div><label>' + esc(tx("shift")) + '</label><select id="wl-shift">' + opts(["1", "2", "3"], String(src.shift || "1")) + "</select></div>" +
        '<div><label>' + esc(tx("line")) + '</label><input id="wl-line" list="wl-lines" autocomplete="off" placeholder="4oz - Machine 41 / Mixer 1" value="' + esc(src.line || "") + '"></div></div>' +
        '<div class="row"><div><label style="display:flex;gap:8px;align-items:center"><input id="wl-zero" type="checkbox" style="width:auto" onchange="WASTELOG.changed()"' + (zero ? " checked" : "") + "> " + esc(tx("noWaste")) + "</label></div></div>" +
        '<div class="row"><div><label>' + esc(tx("flavor")) + '</label><select id="wl-flavor">' + flavorOpts(src.flavor_code || "", tx("anyFlavor")) + "</select></div>" +
        '<div><label>' + esc(tx("size")) + '</label><select id="wl-size">' + opts(SIZES.slice(1), src.bag_size || "", sizeLabel, tx("anySize")) + "</select></div></div>" +
        '<div class="row"><div><label>' + esc(tx("type")) + '</label><select id="wl-type" onchange="WASTELOG.changed()"' + dis + ">" + opts(WASTE_TYPES, zero ? "" : (src.waste_type || ""), function (v) { return tx("t_" + v); }, tx("pick")) + "</select></div>" +
        '<div><label>' + esc(tx("qty")) + '</label><input id="wl-qty" inputmode="decimal" autocomplete="off"' + dis + ' value="' + esc(zero ? "0" : (src.quantity || "")) + '"></div>' +
        '<div><label>' + esc(tx("unit")) + '</label><input id="wl-unit" disabled title="' + esc(tx("unitFixed")) + '" value="' + esc(unit || "-") + '"></div></div>' +
        '<div class="row"><div><label>' + esc(tx("reason")) + '</label><select id="wl-reason" onchange="WASTELOG.changed()"' + dis + ">" + opts(REASONS, zero ? "" : (src.reason || ""), function (v) { return tx("r_" + v); }, tx("pick")) + "</select></div>" +
        '<div><label>' + esc(tx("reasonNote")) + '</label><input id="wl-rnote" autocomplete="off"' + dis + ' value="' + esc(src.reason_note || "") + '"></div></div>' +
        '<div><label>' + esc(tx("notes")) + '</label><input id="wl-notes" autocomplete="off" value="' + esc(src.notes || "") + '"></div>' +
        '<div><label>' + esc(tx("by")) + '</label><input id="wl-by" autocomplete="off" value="' + esc(byVal(src)) + '"></div>' +
        '<p class="hint">' + esc(tx("zeroHint")) + " " + esc(tx("sameKey")) + "</p>" + errBlock(S, "wl") +
        '<button class="primary" type="button" id="wl-save" onclick="WASTELOG.save()">' + esc(editing ? tx("saveEdit") : tx("save")) + "</button>" +
        (editing ? ' <button class="ghost" type="button" onclick="WASTELOG.cancel()">' + esc(tx("cancel")) + "</button>" : "") +
        "</div>";
      var body = S.rows.map(function (r) {
        var zr = r.waste_type === "none";
        var vd = !!r.voided_at;
        var st = vd ? ' style="opacity:.55;text-decoration:line-through"' : "";
        var act = vd
          ? '<div class="muted sm" style="text-decoration:none">' + esc(tx("voidLabel")) + " " + esc(r.voided_by || "") + " - " + esc(tx("voidReasonLbl")) + ": " + esc(r.void_reason || "") + "</div>"
          : '<button class="ghost sm" type="button" onclick="WASTELOG.edit(\'' + esc(r.id) + '\')">' + esc(tx("edit")) + "</button>" +
            (isMine(r) ? ' <button class="ghost sm wl-void" type="button" onclick="WASTELOG.voidRow(\'' + esc(r.id) + '\')">' + esc(tx("del")) + "</button>" : "");
        return '<tr class="wl-row' + (vd ? " wl-voided" : "") + '"' + st + ">" +
          "<td>" + esc(String(r.log_date || "").slice(0, 10)) + "</td><td>" + esc(r.shift) + "</td><td>" + esc(r.line) + "</td>" +
          "<td>" + esc(r.flavor_code ? (r.flavor_code + (r.flavor_name ? " " + r.flavor_name : "")) : "-") + "</td><td>" + esc(r.bag_size || "-") + "</td>" +
          "<td>" + esc(zr ? tx("none") : tx("t_" + r.waste_type)) + "</td><td>" + esc(r.quantity) + " " + esc(r.unit) + "</td>" +
          "<td>" + esc(zr ? "-" : tx("r_" + r.reason)) + (r.reason_note ? '<div class="muted sm">' + esc(r.reason_note) + "</div>" : "") + "</td>" +
          "<td>" + esc(r.notes || "") + "</td><td>" + esc(r.entered_by || "") + "</td>" +
          "<td>" + act + "</td></tr>";
      }).join("");
      var activeN = S.rows.filter(function (r) { return !r.voided_at; }).length;
      var table = S.rows.length
        ? '<div style="overflow:auto"><table><thead><tr><th>' + [tx("date"), tx("shift"), tx("line"), tx("flavor"), tx("size"), tx("type"), tx("qty"), tx("reason"), tx("notesH"), tx("by"), ""].map(esc).join("</th><th>") + '</th></tr></thead><tbody id="wl-rows">' + body + "</tbody></table></div>"
        : '<p class="muted" id="wl-empty">' + esc(tx("empty")) + "</p>";
      return '<div id="wl-root"><div class="card"><h2>' + esc(tx("wTitle")) + '</h2><p class="hint">' + esc(tx("wHint")) + "</p>" + form + "</div>" +
        '<div class="card"><h3>' + esc(tx("recent")) + ' <span class="muted sm">(' + activeN + " " + esc(tx("total")) + ')</span> <button class="ghost sm" type="button" onclick="WASTELOG.refresh()">' + esc(tx("refresh")) + '</button> <button class="ghost sm" type="button" id="wl-export" onclick="WASTELOG.exportCsv()">' + esc(tx("exportCsv")) + "</button></h3>" + table + "</div></div>";
    }
  });

  var WIP = makeScreen({
    id: "wipsnap", prefix: "ws", table: "wip_snapshot", dateCol: "snap_date", title: "sTitle",
    conflict: "snap_date,flavor_code,bag_size,stage,location",
    dupMsg: function () { return tx("sameKeyWip"); },
    build: function (d, em) { var x = Object.assign({}, d); x.flavor_name = flavorName(x.flavor_code); return wipRow(x, em); },
    fields: [
      { key: "snap_date", el: "date" }, { key: "flavor_code", el: "flavor" }, { key: "bag_size", el: "size" }, { key: "stage", el: "stage" },
      { key: "quantity", el: "qty" }, { key: "unit", el: "unit" }, { key: "location", el: "loc" }, { key: "notes", el: "notes" }, { key: "entered_by", el: "by" }
    ],
    fromRow: function (r) {
      return { snap_date: String(r.snap_date || "").slice(0, 10), flavor_code: r.flavor_code || "", bag_size: r.bag_size || "", stage: r.stage || "",
        quantity: r.quantity == null ? "" : String(r.quantity), unit: r.unit || "", location: r.location || "", notes: r.notes || "", entered_by: r.entered_by || "" };
    },
    keepAfterSave: function (d) { return { snap_date: d.snap_date, location: d.location, entered_by: d.entered_by }; },
    html: function (S, editing) {
      var src = S.draft || {};
      var unit = src.unit || STAGE_UNIT[src.stage] || "lb";
      var form = '<div class="ordform" id="ws-form">' +
        (editing ? '<p class="hint">&#9998; ' + esc(tx("edit")) + "</p>" : "") +
        '<div class="row"><div><label>' + esc(tx("date")) + '</label><input id="ws-date" type="date" value="' + esc(src.snap_date || todayISO()) + '"></div>' +
        '<div><label>' + esc(tx("flavor")) + '</label><select id="ws-flavor">' + flavorOpts(src.flavor_code || "", tx("pick")) + "</select></div>" +
        '<div><label>' + esc(tx("size")) + '</label><select id="ws-size">' + opts(SIZES.slice(1), src.bag_size || "", sizeLabel, tx("anySize")) + "</select></div></div>" +
        '<div class="row"><div><label>' + esc(tx("stage")) + '</label><select id="ws-stage" onchange="WIPSNAP.stage()">' + opts(STAGES, src.stage || "", function (v) { return tx("s_" + v); }, tx("pick")) + "</select></div>" +
        '<div><label>' + esc(tx("qty")) + '</label><input id="ws-qty" inputmode="decimal" autocomplete="off" value="' + esc(src.quantity || "") + '"></div>' +
        '<div><label>' + esc(tx("unit")) + '</label><select id="ws-unit">' + opts(WIP_UNITS, unit) + "</select></div></div>" +
        '<div class="row"><div><label>' + esc(tx("location")) + '</label><input id="ws-loc" list="dl-locs" autocomplete="off" placeholder="P-Mac floor / A-05-L3" value="' + esc(src.location || "") + '"></div></div>' +
        '<div><label>' + esc(tx("notes")) + '</label><input id="ws-notes" autocomplete="off" value="' + esc(src.notes || "") + '"></div>' +
        '<div><label>' + esc(tx("by")) + '</label><input id="ws-by" autocomplete="off" value="' + esc(byVal(src)) + '"></div>' +
        '<p class="hint">' + esc(tx("sameKeyWip")) + "</p>" + errBlock(S, "ws") +
        '<button class="primary" type="button" id="ws-save" onclick="WIPSNAP.save()">' + esc(editing ? tx("saveEdit") : tx("save")) + "</button>" +
        (editing ? ' <button class="ghost" type="button" onclick="WIPSNAP.cancel()">' + esc(tx("cancel")) + "</button>" : "") +
        "</div>";
      var body = S.rows.map(function (r) {
        return '<tr class="ws-row">' +
          "<td>" + esc(String(r.snap_date || "").slice(0, 10)) + "</td>" +
          "<td>" + esc(r.flavor_code + (r.flavor_name ? " " + r.flavor_name : "")) + "</td><td>" + esc(r.bag_size || "-") + "</td>" +
          "<td>" + esc(tx("s_" + r.stage)) + "</td><td>" + esc(r.quantity) + " " + esc(r.unit) + "</td><td>" + esc(r.location) + "</td>" +
          "<td>" + esc(r.notes || "") + "</td><td>" + esc(r.entered_by || "") + "</td>" +
          '<td><button class="ghost sm" type="button" onclick="WIPSNAP.edit(\'' + esc(r.id) + '\')">' + esc(tx("edit")) + "</button></td></tr>";
      }).join("");
      var table = S.rows.length
        ? '<div style="overflow:auto"><table><thead><tr><th>' + [tx("date"), tx("flavor"), tx("size"), tx("stage"), tx("qty"), tx("location"), tx("notesH"), tx("by"), ""].map(esc).join("</th><th>") + '</th></tr></thead><tbody id="ws-rows">' + body + "</tbody></table></div>"
        : '<p class="muted" id="ws-empty">' + esc(tx("empty")) + "</p>";
      return '<div id="ws-root"><div class="card"><h2>' + esc(tx("sTitle")) + '</h2><p class="hint">' + esc(tx("sHint")) + "</p>" + form + "</div>" +
        '<div class="card"><h3>' + esc(tx("recent")) + ' <span class="muted sm">(' + S.rows.length + " " + esc(tx("total")) + ')</span> <button class="ghost sm" type="button" onclick="WIPSNAP.refresh()">' + esc(tx("refresh")) + "</button></h3>" + table + "</div></div>";
    }
  });
  // Stage picks the usual unit (lb, bags, cases) unless the user changed it.
  WIP.stage = function () {
    var st = $("ws-stage"), un = $("ws-unit");
    if (st && un && STAGE_UNIT[st.value]) un.value = STAGE_UNIT[st.value];
  };
  var wasteChanged = WASTE.changed;
  WASTE.changed = function () {
    var ty = $("wl-type"), un = $("wl-unit");
    if (ty && un) un.value = TYPE_UNIT[ty.value] || "-";
    wasteChanged();
  };

  var pure = {
    SIZES: SIZES, WASTE_TYPES: WASTE_TYPES, REASONS: REASONS, WASTE_UNITS: WASTE_UNITS, STAGES: STAGES, WIP_UNITS: WIP_UNITS,
    TYPE_UNIT: TYPE_UNIT, wasteRow: wasteRow, wipRow: wipRow, TXT: TXT
  };
  if (typeof module !== "undefined" && module.exports && (typeof root === "undefined" || !root.document)) {
    module.exports = pure;
    return;
  }
  WASTE.pure = pure;
  root.WASTELOG = WASTE;
  root.WIPSNAP = WIP;

  if (root.document) {
    root.SMK_VIEW_LOCKS = root.SMK_VIEW_LOCKS || [];
    root.SMK_VIEW_LOCKS.push(function () { return screens.wastelog.open || screens.wipsnap.open; });
    root.SMK_BUSY = root.SMK_BUSY || [];
    root.SMK_BUSY.push(function () { return (screens.wastelog.open && screens.wastelog.saving) || (screens.wipsnap.open && screens.wipsnap.saving); });
    root.document.addEventListener("click", function (e) {
      var t = e.target && e.target.closest ? e.target.closest("#nav .navitem, [data-dept-sub], [data-dept-tool], #deptbar [data-dept], #dept-back") : null;
      if (!t || !t.getAttribute) return;
      var id = t.getAttribute("data-dept-sub") || t.getAttribute("data-dept-tool") || "";
      if (id === "wastelog" || id === "wipsnap") return;
      screens.wastelog.open = false;
      screens.wipsnap.open = false;
    }, true);
    if (typeof MutationObserver === "function") {
      var obs = new MutationObserver(function () {
        var host = root.document.getElementById("view");
        if (!host) return;
        if (screens.wastelog.open && screens.wastelog.loaded && !host.querySelector("#wl-root")) WASTE.paint();
        else if (screens.wipsnap.open && screens.wipsnap.loaded && !host.querySelector("#ws-root")) WIP.paint();
      });
      obs.observe(root.document.getElementById("view") || root.document.documentElement, { childList: true });
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
