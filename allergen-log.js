/* ============================================================================
   Allergen log (allergen-log.js)
   Quality screen: every customer or internal allergen question or complaint,
   who handled it, its status, and the approved solution.
   Table: public.allergen_log (supabase/migrations/20261207120000_allergen_log.sql).
   Open RLS like the other plant tables. Writes go through the signed-in session
   so the audit trail records who changed a row. Add and edit save to Supabase;
   a browser that is not on the cloud database cannot save and says so.
   Loaded before dept-homes.js so Back can wrap ALLERGENLOG.open.
   Pure helpers are exported for scripts/check-allergen-log.js.
   ========================================================================== */
(function (root) {
  "use strict";

  var TABLE = "allergen_log";
  var STATUSES = ["open", "in_progress", "answered", "closed"];
  var TYPES = ["customer", "internal", "supplier", "other"];
  var CHANNELS = ["CX ticket (email)", "CX ticket (Instagram DM)", "Email", "Phone", "Email (internal)", "In person", "Other"];
  var HANDLERS = ["Ken Tschanz", "Monica Smith", "Brittney Christensen", "Troy Dircks", "Brian Waddick"];
  var STATUS_RANK = { open: 0, in_progress: 1, answered: 2, closed: 3 };
  var EDIT_FIELDS = ["received_on", "escalated_on", "entry_type", "channel", "ticket_no", "customer", "product", "allergen", "question", "handled_by", "status", "solution", "source_ref", "notes"];

  var I18N = {
    en: {
      title: "Allergen log",
      hint: "Every allergen question or complaint from customers or inside the plant: who asked, product, allergen, who handled it, status, and the approved answer. Ken Tschanz tracks complaints. Monica Smith and Brittney Christensen own the allergen answers. If the allergen status of an item is not known, leave the solution blank and note: ask Brittney.",
      add: "Add entry",
      edit: "Edit",
      save: "Save",
      cancel: "Cancel",
      close: "Close",
      status: "Status",
      allStatus: "All statuses",
      openWork: "Not closed",
      type: "Type",
      allTypes: "All types",
      search: "Search ticket, customer, product, allergen, text",
      sort: "Sort",
      sDate: "Received, newest first",
      sDateOld: "Received, oldest first",
      sStatus: "Status, open first",
      sProduct: "Product",
      sAllergen: "Allergen",
      received: "Received",
      escalated: "To Quality",
      channel: "Source",
      ticket: "Ticket #",
      customer: "Customer / source",
      product: "Product / flavor",
      allergen: "Allergen",
      question: "Question or complaint",
      handled: "Handled by",
      solution: "Solution / approved answer",
      sourceRef: "Source link or reference",
      notes: "Notes",
      noSolution: "No solution yet",
      showing: "Showing {n} of {t}",
      empty: "No entries match these filters.",
      loading: "Loading allergen log...",
      cloudErr: "Could not load the allergen log.",
      localNote: "This browser is not on the shared cloud database, so entries cannot be saved here.",
      saved: "Saved",
      saveErr: "Could not save",
      needQuestion: "Enter the question or complaint.",
      needDate: "Enter the date received.",
      newTitle: "New allergen entry",
      editTitle: "Edit allergen entry",
      exportCsv: "Export CSV",
      stOpen: "Open",
      stProg: "In progress",
      stAns: "Answered",
      stClosed: "Closed",
      tCustomer: "Customer",
      tInternal: "Internal",
      tSupplier: "Supplier",
      tOther: "Other",
      updated: "Last saved {d} by {w}",
      pick: "Pick or type"
    },
    es: {
      title: "Registro de alergenos",
      add: "Agregar", edit: "Editar", save: "Guardar", cancel: "Cancelar", close: "Cerrar",
      status: "Estado", allStatus: "Todos los estados", openWork: "No cerrados", type: "Tipo", allTypes: "Todos los tipos",
      search: "Buscar ticket, cliente, producto, alergeno, texto", sort: "Ordenar",
      sDate: "Recibido, mas nuevo primero", sDateOld: "Recibido, mas antiguo primero", sStatus: "Estado, abiertos primero", sProduct: "Producto", sAllergen: "Alergeno",
      received: "Recibido", escalated: "A Calidad", channel: "Fuente", ticket: "Ticket #", customer: "Cliente / fuente", product: "Producto / sabor", allergen: "Alergeno",
      question: "Pregunta o queja", handled: "Atendido por", solution: "Solucion / respuesta aprobada", sourceRef: "Enlace o referencia", notes: "Notas",
      noSolution: "Sin solucion aun", showing: "Mostrando {n} de {t}", empty: "Ninguna entrada coincide.", loading: "Cargando registro...",
      saved: "Guardado", saveErr: "No se pudo guardar", needQuestion: "Escriba la pregunta o queja.", needDate: "Escriba la fecha de recibido.",
      newTitle: "Nueva entrada de alergeno", editTitle: "Editar entrada de alergeno", exportCsv: "Exportar CSV",
      stOpen: "Abierto", stProg: "En proceso", stAns: "Respondido", stClosed: "Cerrado", tCustomer: "Cliente", tInternal: "Interno", tSupplier: "Proveedor", tOther: "Otro"
    },
    pt: {
      title: "Registro de alergenicos",
      add: "Adicionar", edit: "Editar", save: "Salvar", cancel: "Cancelar", close: "Fechar",
      status: "Status", allStatus: "Todos os status", openWork: "Nao fechados", type: "Tipo", allTypes: "Todos os tipos",
      search: "Buscar ticket, cliente, produto, alergenico, texto", sort: "Ordenar",
      sDate: "Recebido, mais novo primeiro", sDateOld: "Recebido, mais antigo primeiro", sStatus: "Status, abertos primeiro", sProduct: "Produto", sAllergen: "Alergenico",
      received: "Recebido", escalated: "Para Qualidade", channel: "Fonte", ticket: "Ticket #", customer: "Cliente / fonte", product: "Produto / sabor", allergen: "Alergenico",
      question: "Pergunta ou reclamacao", handled: "Tratado por", solution: "Solucao / resposta aprovada", sourceRef: "Link ou referencia", notes: "Notas",
      noSolution: "Sem solucao ainda", showing: "Mostrando {n} de {t}", empty: "Nenhuma entrada combina.", loading: "Carregando registro...",
      saved: "Salvo", saveErr: "Nao foi possivel salvar", needQuestion: "Digite a pergunta ou reclamacao.", needDate: "Digite a data de recebimento.",
      newTitle: "Nova entrada de alergenico", editTitle: "Editar entrada de alergenico", exportCsv: "Exportar CSV",
      stOpen: "Aberto", stProg: "Em andamento", stAns: "Respondido", stClosed: "Fechado", tCustomer: "Cliente", tInternal: "Interno", tSupplier: "Fornecedor", tOther: "Outro"
    }
  };

  var doc = root.document;
  var sb = null;
  var rows = [];
  var loaded = false;
  var active = false;
  var loadError = "";
  var saving = false;
  var formError = "";
  var editId = null; // row id, "new", or null
  var filters = { status: "", type: "", q: "", openOnly: false };
  var sortKey = "status";
  var email = "";

  /* ----------------------------- pure helpers ---------------------------- */
  function clean(v) {
    if (v == null) return "";
    return String(v).replace(/\r\n/g, "\n").trim();
  }
  function orNull(v) {
    var s = clean(v);
    return s ? s : null;
  }
  function isIsoDate(s) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && !isNaN(Date.parse(s + "T00:00:00Z"));
  }
  // Build the DB row from form values. Returns { ok, row } or { ok:false, msg }.
  function buildRow(src, who) {
    var d = src || {};
    var received = clean(d.received_on);
    if (!isIsoDate(received)) return { ok: false, msg: "needDate" };
    var question = clean(d.question);
    if (!question) return { ok: false, msg: "needQuestion" };
    var esc = clean(d.escalated_on);
    var status = STATUSES.indexOf(d.status) >= 0 ? d.status : "open";
    var type = TYPES.indexOf(d.entry_type) >= 0 ? d.entry_type : "customer";
    var row = {
      received_on: received,
      escalated_on: isIsoDate(esc) ? esc : null,
      entry_type: type,
      channel: orNull(d.channel),
      ticket_no: orNull(d.ticket_no),
      customer: orNull(d.customer),
      product: orNull(d.product),
      allergen: orNull(d.allergen),
      question: question,
      handled_by: orNull(d.handled_by),
      status: status,
      solution: orNull(d.solution),
      source_ref: orNull(d.source_ref),
      notes: orNull(d.notes),
      updated_by: who ? String(who).slice(0, 80) : "smackin-os",
      updated_at: new Date().toISOString()
    };
    return { ok: true, row: row };
  }
  function haystack(r) {
    return [r.ticket_no, r.customer, r.product, r.allergen, r.question, r.handled_by, r.solution, r.channel, r.notes, r.source_ref].join(" ").toLowerCase();
  }
  function filterRows(list, f) {
    var q = clean(f && f.q).toLowerCase();
    return (list || []).filter(function (r) {
      if (f && f.status && r.status !== f.status) return false;
      if (f && f.openOnly && r.status === "closed") return false;
      if (f && f.type && r.entry_type !== f.type) return false;
      if (q && haystack(r).indexOf(q) < 0) return false;
      return true;
    });
  }
  function cmpText(a, b) {
    return String(a || "").toLowerCase().localeCompare(String(b || "").toLowerCase());
  }
  function sortRows(list, key) {
    var out = (list || []).slice();
    function byDateDesc(a, b) { return String(b.received_on || "").localeCompare(String(a.received_on || "")); }
    out.sort(function (a, b) {
      var c = 0;
      if (key === "date") c = byDateDesc(a, b);
      else if (key === "dateOld") c = -byDateDesc(a, b);
      else if (key === "product") c = cmpText(a.product, b.product);
      else if (key === "allergen") c = cmpText(a.allergen, b.allergen);
      else c = (STATUS_RANK[a.status] == null ? 9 : STATUS_RANK[a.status]) - (STATUS_RANK[b.status] == null ? 9 : STATUS_RANK[b.status]);
      if (c) return c;
      c = byDateDesc(a, b);
      if (c) return c;
      return cmpText(a.ticket_no, b.ticket_no);
    });
    return out;
  }
  function counts(list) {
    var c = { total: 0, open: 0, in_progress: 0, answered: 0, closed: 0 };
    (list || []).forEach(function (r) {
      c.total++;
      if (c[r.status] != null) c[r.status]++;
    });
    return c;
  }
  function csvCell(v) {
    var s = String(v == null ? "" : v);
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function toCsv(list) {
    var head = ["Date received", "To Quality", "Type", "Source", "Ticket #", "Customer / source", "Product", "Allergen", "Question or complaint", "Handled by", "Status", "Solution", "Source reference", "Notes"];
    var lines = [head.map(csvCell).join(",")];
    (list || []).forEach(function (r) {
      lines.push([r.received_on, r.escalated_on, r.entry_type, r.channel, r.ticket_no, r.customer, r.product, r.allergen, r.question, r.handled_by, r.status, r.solution, r.source_ref, r.notes].map(csvCell).join(","));
    });
    return lines.join("\n");
  }
  function usDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
    return m ? m[2] + "/" + m[3] + "/" + m[1] : "";
  }

  /* ------------------------------- helpers -------------------------------- */
  function lang() {
    if (!doc) return "en";
    var es = doc.getElementById("lang-es");
    var pt = doc.getElementById("lang-pt");
    if (es && es.classList.contains("active")) return "es";
    if (pt && pt.classList.contains("active")) return "pt";
    return "en";
  }
  function tx(key) {
    var pack = I18N[lang()] || I18N.en;
    return pack[key] || I18N.en[key] || key;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function $(id) { return doc ? doc.getElementById(id) : null; }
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
    try {
      var e = root.localStorage.getItem("smk-email");
      if (e) return String(e);
    } catch (err) {}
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
  function statusLabel(s) {
    return tx({ open: "stOpen", in_progress: "stProg", answered: "stAns", closed: "stClosed" }[s] || "stOpen");
  }
  function typeLabel(t) {
    return tx({ customer: "tCustomer", internal: "tInternal", supplier: "tSupplier", other: "tOther" }[t] || "tOther");
  }
  function pillClass(s) {
    if (s === "closed") return "ok";
    if (s === "answered") return "low";
    if (s === "in_progress") return "al-prog";
    return "out";
  }
  function findRow(id) {
    for (var i = 0; i < rows.length; i++) if (rows[i].id === id) return rows[i];
    return null;
  }

  /* --------------------------------- data --------------------------------- */
  function load() {
    var c = client();
    if (!cloudReady() || !c) {
      rows = [];
      loaded = true;
      loadError = "";
      return Promise.resolve(rows);
    }
    return c.from(TABLE).select("*").order("received_on", { ascending: false }).limit(2000).then(function (res) {
      if (res && res.error) throw new Error(res.error.message || "read failed");
      rows = (res && res.data) || [];
      loaded = true;
      loadError = "";
      return rows;
    }).catch(function (e) {
      rows = [];
      loaded = true;
      loadError = (e && e.message) || tx("cloudErr");
      return rows;
    });
  }
  // Insert (id null) or update. Resolves { ok, row, msg }.
  function saveRow(id, values, who, clientOverride) {
    var built = buildRow(values, who);
    if (!built.ok) return Promise.resolve({ ok: false, msg: built.msg });
    var c = clientOverride || client();
    if (!c) return Promise.resolve({ ok: false, msg: "localNote" });
    var row = built.row;
    var q;
    if (id) q = c.from(TABLE).update(row).eq("id", id).select("*");
    else {
      row.created_by = row.updated_by;
      q = c.from(TABLE).insert(row).select("*");
    }
    return q.then(function (r) {
      if (r && r.error) return { ok: false, msg: r.error.message || "saveErr", raw: true };
      if (!r || !r.data || !r.data.length) return { ok: false, msg: "saveErr" };
      return { ok: true, row: r.data[0] };
    }).catch(function (e) {
      return { ok: false, msg: (e && e.message) || "saveErr", raw: true };
    });
  }

  /* ---------------------------------- UI ---------------------------------- */
  function styleOnce() {
    if (!doc || $("al-style")) return;
    var s = doc.createElement("style");
    s.id = "al-style";
    s.textContent = [
      "#al-root .al-kpis{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px}",
      "#al-root .al-kpis button{flex:1;min-width:110px;text-align:left;border:0;border-radius:10px;padding:12px 14px;background:#04223B;color:#fff;cursor:pointer;font-family:inherit}",
      "#al-root .al-kpis button strong{display:block;font-size:22px;font-weight:800}",
      "#al-root .al-kpis button span{font-size:12px;opacity:.85}",
      "#al-root .al-kpis button.al-open{background:#B52024}",
      "#al-root .al-kpis button.al-prog{background:#E39412;color:#1a1204}",
      "#al-root .al-kpis button.on{outline:3px solid #F26B21}",
      "#al-root .al-filters{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end}",
      "#al-root .al-filters > div{min-width:160px;flex:1}",
      "#al-root .al-filters label{margin-top:0}",
      "#al-root .al-tools{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}",
      "#al-root table{font-size:13px}",
      "#al-root td{vertical-align:top}",
      "#al-root .al-clip{display:-webkit-box;-webkit-line-clamp:5;-webkit-box-orient:vertical;overflow:hidden;min-width:200px;max-width:340px;white-space:pre-wrap}",
      "#al-root .al-ref{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;max-width:340px}",
      "#al-root .pill.al-prog{background:#E1EEF7;color:#04223B}",
      "#al-root .al-back{position:fixed;inset:0;background:rgba(4,34,59,.4);z-index:10000}",
      "#al-root .al-drawer{position:fixed;top:0;right:0;height:100vh;width:min(560px,100vw);background:#fff;z-index:10001;overflow:auto;padding:18px 18px 48px;box-shadow:-8px 0 28px rgba(0,0,0,.2)}",
      "#al-root .al-drawer textarea{min-height:90px}",
      "#al-root .al-grid{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}",
      "#al-root .al-grid .full{grid-column:1 / -1}",
      "#al-root .al-err{color:#B52024;font-weight:700;margin:8px 0}",
      "#al-root .al-ref{overflow-wrap:anywhere}",
      "#al-root td.al-wide{min-width:220px}",
      "#al-root th button{all:unset;cursor:pointer;font-weight:800}"
    ].join("");
    doc.head.appendChild(s);
  }
  function opt(value, label, current) {
    return '<option value="' + esc(value) + '"' + (value === current ? " selected" : "") + ">" + esc(label) + "</option>";
  }
  function field(id, label, value, extra) {
    return "<div" + (extra && extra.full ? ' class="full"' : "") + "><label for=\"" + id + "\">" + esc(label) + "</label>" + extra.html(value) + "</div>";
  }
  function input(id, type, list) {
    return { html: function (v) { return '<input id="' + id + '" type="' + type + '" value="' + esc(v || "") + '" autocomplete="off"' + (list ? ' list="' + list + '"' : "") + ">"; } };
  }
  function area(id, full) {
    return { full: full, html: function (v) { return '<textarea id="' + id + '">' + esc(v || "") + "</textarea>"; } };
  }
  function drawerHtml() {
    if (editId == null) return "";
    var isNew = editId === "new";
    var r = isNew ? { received_on: todayIso(), entry_type: "customer", status: "open", handled_by: "Ken Tschanz" } : (findRow(editId) || null);
    if (!r) return "";
    var statusOpts = STATUSES.map(function (s) { return opt(s, statusLabel(s), r.status); }).join("");
    var typeOpts = TYPES.map(function (t) { return opt(t, typeLabel(t), r.entry_type); }).join("");
    var last = (!isNew && r.updated_at) ? '<p class="muted sm">' + esc(tx("updated").replace("{d}", String(r.updated_at).slice(0, 10)).replace("{w}", r.updated_by || "")) + "</p>" : "";
    return '<div class="al-back" data-al="close"></div><div class="al-drawer" id="al-drawer">' +
      "<h2>" + esc(tx(isNew ? "newTitle" : "editTitle")) + "</h2>" +
      '<div class="al-grid">' +
      field("al-f-received_on", tx("received"), r.received_on, input("al-f-received_on", "date")) +
      field("al-f-escalated_on", tx("escalated"), r.escalated_on, input("al-f-escalated_on", "date")) +
      "<div><label for=\"al-f-entry_type\">" + esc(tx("type")) + '</label><select id="al-f-entry_type">' + typeOpts + "</select></div>" +
      "<div><label for=\"al-f-status\">" + esc(tx("status")) + '</label><select id="al-f-status">' + statusOpts + "</select></div>" +
      field("al-f-channel", tx("channel"), r.channel, input("al-f-channel", "text", "al-dl-channel")) +
      field("al-f-ticket_no", tx("ticket"), r.ticket_no, input("al-f-ticket_no", "text")) +
      field("al-f-customer", tx("customer"), r.customer, { full: true, html: function (v) { return '<input id="al-f-customer" type="text" value="' + esc(v || "") + '" autocomplete="off">'; } }) +
      field("al-f-product", tx("product"), r.product, input("al-f-product", "text")) +
      field("al-f-allergen", tx("allergen"), r.allergen, input("al-f-allergen", "text")) +
      field("al-f-question", tx("question"), r.question, area("al-f-question", true)) +
      field("al-f-handled_by", tx("handled"), r.handled_by, { full: true, html: function (v) { return '<input id="al-f-handled_by" type="text" value="' + esc(v || "") + '" list="al-dl-handled" autocomplete="off">'; } }) +
      field("al-f-solution", tx("solution"), r.solution, area("al-f-solution", true)) +
      field("al-f-source_ref", tx("sourceRef"), r.source_ref, area("al-f-source_ref", true)) +
      field("al-f-notes", tx("notes"), r.notes, area("al-f-notes", true)) +
      "</div>" +
      '<datalist id="al-dl-channel">' + CHANNELS.map(function (c) { return '<option value="' + esc(c) + '">'; }).join("") + "</datalist>" +
      '<datalist id="al-dl-handled">' + HANDLERS.map(function (c) { return '<option value="' + esc(c) + '">'; }).join("") + "</datalist>" +
      (formError ? '<p class="al-err" id="al-err">' + esc(formError) + "</p>" : "") + last +
      '<div class="al-tools"><button type="button" class="primary" data-al="save"' + (saving ? " disabled" : "") + ">" + esc(tx("save")) + '</button><button type="button" class="ghost" data-al="cancel">' + esc(tx("cancel")) + "</button></div>" +
      "</div>";
  }
  function todayIso() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }
  function readForm() {
    var out = {};
    EDIT_FIELDS.forEach(function (k) {
      var el = $("al-f-" + k);
      out[k] = el ? el.value : "";
    });
    return out;
  }
  function render() {
    if (!doc) return;
    styleOnce();
    var host = $("view");
    if (!host) return;
    var all = rows || [];
    var c = counts(all);
    var shown = sortRows(filterRows(all, filters), sortKey);
    var focusQ = doc.activeElement && doc.activeElement.id === "al-q";
    var qPos = focusQ ? (doc.activeElement.selectionStart || 0) : 0;

    var kpi = function (key, num, label, cls, on) {
      return '<button type="button" data-al="kpi" data-val="' + key + '" class="' + cls + (on ? " on" : "") + '"><strong>' + num + "</strong><span>" + esc(label) + "</span></button>";
    };
    var stOpts = opt("", tx("allStatus"), filters.status) + STATUSES.map(function (s) { return opt(s, statusLabel(s), filters.status); }).join("");
    var tyOpts = opt("", tx("allTypes"), filters.type) + TYPES.map(function (t) { return opt(t, typeLabel(t), filters.type); }).join("");
    var soOpts = opt("status", tx("sStatus"), sortKey) + opt("date", tx("sDate"), sortKey) + opt("dateOld", tx("sDateOld"), sortKey) + opt("product", tx("sProduct"), sortKey) + opt("allergen", tx("sAllergen"), sortKey);

    var body = shown.map(function (r) {
      var sol = r.solution
        ? '<div class="al-clip" title="' + esc(r.solution) + '">' + esc(r.solution) + "</div>"
        : '<span class="muted">' + esc(tx("noSolution")) + "</span>";
      var ref = r.source_ref ? '<div class="al-ref muted sm">' + esc(r.source_ref) + "</div>" : "";
      var notes = r.notes ? '<div class="al-clip muted sm">' + esc(r.notes) + "</div>" : "";
      return '<tr data-id="' + esc(r.id) + '">' +
        "<td>" + esc(usDate(r.received_on)) + (r.escalated_on ? '<div class="muted sm">' + esc(tx("escalated")) + ": " + esc(usDate(r.escalated_on)) + "</div>" : "") + "</td>" +
        "<td><b>" + esc(r.ticket_no || "") + '</b><div class="muted sm">' + esc(r.channel || "") + "</div><div>" + esc(r.customer || "") + "</div></td>" +
        "<td>" + esc(r.product || "") + "</td>" +
        "<td>" + esc(r.allergen || "") + "</td>" +
        '<td class="al-wide"><div class="al-clip" title="' + esc(r.question || "") + '">' + esc(r.question || "") + "</div></td>" +
        "<td>" + esc(r.handled_by || "") + "</td>" +
        '<td><span class="pill ' + pillClass(r.status) + '">' + esc(statusLabel(r.status)) + "</span></td>" +
        "<td>" + sol + notes + ref + "</td>" +
        '<td><button type="button" class="ghost sm" data-al="edit" data-id="' + esc(r.id) + '">' + esc(tx("edit")) + "</button></td></tr>";
    }).join("");

    function th(label, key) {
      return "<th><button type=\"button\" data-al=\"sortcol\" data-val=\"" + key + "\">" + esc(label) + (sortKey === key ? " &#9662;" : "") + "</button></th>";
    }
    var table = shown.length
      ? '<div class="tblwrap"><table><thead><tr>' + th(tx("received"), "date") + "<th>" + esc(tx("customer")) + "</th>" + th(tx("product"), "product") + th(tx("allergen"), "allergen") +
        "<th>" + esc(tx("question")) + "</th><th>" + esc(tx("handled")) + "</th>" + th(tx("status"), "status") + "<th>" + esc(tx("solution")) + "</th><th></th></tr></thead><tbody>" + body + "</tbody></table></div>"
      : '<p class="muted">' + esc(loadError || tx("empty")) + "</p>";

    var localNote = cloudReady() ? "" : '<p class="hint">' + esc(tx("localNote")) + "</p>";

    host.innerHTML = '<div id="al-root" data-allergenlog="1">' +
      '<div class="card"><h2>' + esc(tx("title")) + "</h2>" +
      '<div class="al-kpis">' +
      kpi("open", c.open, tx("stOpen"), "al-open", filters.status === "open") +
      kpi("in_progress", c.in_progress, tx("stProg"), "al-prog", filters.status === "in_progress") +
      kpi("answered", c.answered, tx("stAns"), "", filters.status === "answered") +
      kpi("closed", c.closed, tx("stClosed"), "", filters.status === "closed") +
      kpi("", c.total, tx("allStatus"), "", !filters.status) +
      "</div>" +
      '<div class="al-tools"><button type="button" class="primary" data-al="add">' + esc(tx("add")) + '</button><button type="button" class="ghost" data-al="csv">' + esc(tx("exportCsv")) + "</button></div>" + localNote + "</div>" +
      '<div class="card"><div class="al-filters">' +
      "<div><label>" + esc(tx("status")) + '</label><select data-al="status">' + stOpts + "</select></div>" +
      "<div><label>" + esc(tx("type")) + '</label><select data-al="type">' + tyOpts + "</select></div>" +
      "<div><label>" + esc(tx("sort")) + '</label><select data-al="sort">' + soOpts + "</select></div>" +
      "<div><label>" + esc(tx("search")) + '</label><input id="al-q" data-al="q" value="' + esc(filters.q) + '" autocomplete="off"></div>' +
      "</div>" +
      '<p class="muted sm">' + esc(tx("showing").replace("{n}", String(shown.length)).replace("{t}", String(all.length))) + "</p></div>" +
      '<div class="card">' + table + "</div>" +
      '<div class="card"><p class="hint">' + esc(tx("hint")) + "</p></div>" +
      drawerHtml() + "</div>";

    if (focusQ) {
      var box = $("al-q");
      if (box) {
        box.focus();
        try { box.setSelectionRange(qPos, qPos); } catch (e) {}
      }
    }
    try { if (root.lucide && root.lucide.createIcons) root.lucide.createIcons(); } catch (e2) {}
  }

  function doSave() {
    if (saving) return;
    var values = readForm();
    var isNew = editId === "new";
    var chk = buildRow(values, readEmail());
    if (!chk.ok) { formError = tx(chk.msg); render(); return; }
    if (!cloudReady()) { formError = tx("localNote"); render(); return; }
    saving = true;
    formError = "";
    saveRow(isNew ? null : editId, values, readEmail() || email).then(function (res) {
      saving = false;
      if (!res.ok) {
        formError = res.raw ? tx("saveErr") + ": " + res.msg : tx(res.msg);
        if (active) render();
        // keep what was typed
        var again = values;
        EDIT_FIELDS.forEach(function (k) { var el = $("al-f-" + k); if (el && again[k] != null) el.value = again[k]; });
        return;
      }
      editId = null;
      formError = "";
      toast(tx("saved"));
      load().then(function () { if (active) render(); });
    });
  }
  function exportCsv() {
    var list = sortRows(filterRows(rows || [], filters), sortKey);
    var blob;
    try { blob = new Blob([toCsv(list)], { type: "text/csv;charset=utf-8" }); } catch (e) { return; }
    var a = doc.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "allergen-log-" + todayIso() + ".csv";
    doc.body.appendChild(a);
    a.click();
    setTimeout(function () { doc.body.removeChild(a); URL.revokeObjectURL(a.href); }, 0);
  }

  function onClick(e) {
    var t = e.target && e.target.closest ? e.target.closest("[data-al]") : null;
    if (!t || !$("al-root")) return;
    var act = t.getAttribute("data-al");
    if (act === "add") { editId = "new"; formError = ""; render(); return; }
    if (act === "edit") { editId = t.getAttribute("data-id"); formError = ""; render(); return; }
    if (act === "cancel" || act === "close") { if (saving) return; editId = null; formError = ""; render(); return; }
    if (act === "save") { doSave(); return; }
    if (act === "csv") { exportCsv(); return; }
    if (act === "kpi") { filters.status = t.getAttribute("data-val") || ""; render(); return; }
    if (act === "sortcol") { sortKey = t.getAttribute("data-val") || "status"; render(); return; }
  }
  function onChange(e) {
    var t = e.target;
    if (!t || !t.getAttribute || !$("al-root")) return;
    var act = t.getAttribute("data-al");
    if (act === "status") filters.status = t.value;
    else if (act === "type") filters.type = t.value;
    else if (act === "sort") sortKey = t.value;
    else return;
    render();
  }
  function onInput(e) {
    var t = e.target;
    if (!t || t.id !== "al-q") return;
    filters.q = t.value || "";
    render();
  }

  function open() {
    if (!doc) return;
    active = true;
    styleOnce();
    var host = $("view");
    if (host) host.innerHTML = '<div id="al-root" data-allergenlog="1"><div class="card"><h2>' + esc(tx("title")) + '</h2><p class="muted">' + esc(tx("loading")) + "</p></div></div>";
    try {
      var n = $("nav");
      var bd = $("navBackdrop");
      if (n) n.classList.remove("open");
      if (bd) bd.classList.remove("show");
    } catch (e) {}
    var go = function () {
      return ensureEmail().then(function (who) { email = who || ""; return load(); }).then(function () { if (active) render(); });
    };
    if (cloudReady()) go();
    else {
      // DB flips to cloud after sign-in; wait a short while before showing the local note.
      var tries = 0;
      (function wait() {
        if (!active) return;
        if (cloudReady()) { go(); return; }
        if (++tries >= 20) { load().then(function () { if (active) render(); }); return; }
        setTimeout(wait, 500);
      })();
    }
  }

  function leaveIfOther(e) {
    var t = e.target && e.target.closest ? e.target.closest("[data-dept-tool], [data-dept-sub], #nav .navitem, .dept-tab, #deptbar [data-dept], #dept-back") : null;
    if (!t) return;
    var id = t.getAttribute && (t.getAttribute("data-dept-tool") || t.getAttribute("data-dept-sub"));
    if (id === "allergenlog") return;
    active = false;
    editId = null;
    formError = "";
  }

  var api = {
    open: open,
    STATUSES: STATUSES,
    TYPES: TYPES,
    buildRow: buildRow,
    filterRows: filterRows,
    sortRows: sortRows,
    counts: counts,
    toCsv: toCsv,
    saveRow: saveRow,
    isIsoDate: isIsoDate,
    TABLE: TABLE
  };
  if (typeof module !== "undefined" && module.exports && !doc) {
    module.exports = api;
    return;
  }
  root.ALLERGENLOG = api;

  if (doc) {
    doc.addEventListener("click", onClick);
    doc.addEventListener("change", onChange);
    doc.addEventListener("input", onInput);
    doc.addEventListener("click", leaveIfOther, true);
    doc.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && editId != null && !saving && $("al-root")) { editId = null; formError = ""; render(); }
    });
    ["lang-en", "lang-es", "lang-pt"].forEach(function (id) {
      doc.addEventListener("click", function (e) {
        if (e.target && e.target.id === id && active) setTimeout(function () { if (active && $("al-root") && editId == null) render(); }, 0);
      });
    });
    root.SMK_VIEW_LOCKS = root.SMK_VIEW_LOCKS || [];
    root.SMK_VIEW_LOCKS.push(function () { return active && !!$("al-root"); });
    root.SMK_BUSY = root.SMK_BUSY || [];
    root.SMK_BUSY.push(function () { return active && editId != null && !!$("al-root"); });
    if (typeof MutationObserver === "function") {
      var obs = new MutationObserver(function () {
        var host = $("view");
        if (!host || !active || !loaded || $("al-root")) return;
        if (host.querySelector("#sqf-root, #qa-root, #trc-root, #fgl-root, #btr-root, #fa-root, #dept-home")) return;
        render();
      });
      obs.observe($("view") || doc.documentElement, { childList: true });
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
