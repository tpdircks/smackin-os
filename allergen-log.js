/* ============================================================================
   Complaints and feedback (allergen-log.js)
   Quality screen with three tabs on one table, public.allergen_log:
     Complaints         Ken Tschanz's SQF complaint log (product, lot, best-by,
                        where bought, incident date, category, investigation,
                        root cause, corrective action, response, closed date).
     Allergen questions Customer allergen questions and internal allergen rulings.
     Other feedback     General customer questions and other feedback.
   The category column picks the tab
   (supabase/migrations/20261208150000_feedback_tabs.sql). Until that column
   exists, every row shows under Allergen questions and the other two tabs say
   they need the database update and do not save.
   Open RLS like the other plant tables. Writes go through the signed-in session
   so the audit trail records who changed a row. A browser that is not on the
   cloud database cannot save and says so.
   Loaded before dept-homes.js so Back can wrap ALLERGENLOG.open.
   Pure helpers are exported for scripts/check-allergen-log.js.
   ========================================================================== */
(function (root) {
  "use strict";

  var TABLE = "allergen_log";
  var STATUSES = ["open", "in_progress", "answered", "closed"];
  var TYPES = ["customer", "internal", "supplier", "other"];
  var CATEGORIES = ["complaint", "allergen_question", "other_feedback"];
  var DEFAULT_CAT = "allergen_question";
  var COMPLAINT_CATS = ["foreign_material", "quality", "allergen_reaction", "illness", "packaging", "other"];
  var CHANNELS = ["CX ticket (email)", "CX ticket (Instagram DM)", "CX ticket (Facebook)", "Email", "Phone", "Retailer / distributor", "Email (internal)", "In person", "Other"];
  var HANDLERS = ["Ken Tschanz", "Monica Smith", "Brittney Christensen", "Troy Dircks", "Brian Waddick"];
  var STATUS_RANK = { open: 0, in_progress: 1, answered: 2, closed: 3 };
  var LEGACY_FIELDS = ["received_on", "escalated_on", "entry_type", "channel", "ticket_no", "customer", "product", "allergen", "question", "handled_by", "status", "solution", "source_ref", "notes"];
  var NEW_FIELDS = ["category", "lot_code", "best_by", "purchase_location", "incident_date", "complaint_category", "investigation", "root_cause", "corrective_action", "closed_on"];
  var EDIT_FIELDS = LEGACY_FIELDS.concat(NEW_FIELDS);
  var DATE_FIELDS = { received_on: 1, escalated_on: 1, best_by: 1, incident_date: 1, closed_on: 1 };

  // Drawer fields per tab, in order. full = spans both columns.
  var FORM = {
    complaint: [
      ["category", "sel"], ["status", "sel"],
      ["received_on", "date"], ["incident_date", "date"],
      ["complaint_category", "sel"], ["channel", "text"],
      ["ticket_no", "text"], ["handled_by", "text"],
      ["customer", "text", 1], ["purchase_location", "text", 1],
      ["product", "text", 1], ["lot_code", "text"], ["best_by", "date"],
      ["allergen", "text", 1],
      ["question", "area", 1], ["investigation", "area", 1], ["root_cause", "area", 1],
      ["corrective_action", "area", 1], ["solution", "area", 1],
      ["closed_on", "date"], ["escalated_on", "date"],
      ["source_ref", "area", 1], ["notes", "area", 1]
    ],
    allergen_question: [
      ["category", "sel"], ["status", "sel"],
      ["received_on", "date"], ["escalated_on", "date"],
      ["entry_type", "sel"], ["channel", "text"],
      ["ticket_no", "text"], ["handled_by", "text"],
      ["customer", "text", 1], ["product", "text"], ["allergen", "text"],
      ["question", "area", 1], ["solution", "area", 1],
      ["closed_on", "date"], ["lot_code", "text"],
      ["source_ref", "area", 1], ["notes", "area", 1]
    ],
    other_feedback: [
      ["category", "sel"], ["status", "sel"],
      ["received_on", "date"], ["entry_type", "sel"],
      ["channel", "text"], ["ticket_no", "text"],
      ["customer", "text", 1], ["product", "text"], ["handled_by", "text"],
      ["question", "area", 1], ["solution", "area", 1],
      ["closed_on", "date"],
      ["source_ref", "area", 1], ["notes", "area", 1]
    ]
  };

  var I18N = {
    en: {
      title: "Complaints and feedback",
      tab_complaint: "Complaints",
      tab_allergen_question: "Allergen questions",
      tab_other_feedback: "Other feedback",
      hint_complaint: "SQF complaint log. Use this tab when a customer reports a problem with a product they bought: foreign material, quality, an allergic reaction, illness, or packaging. Ken Tschanz owns this tab. Record the lot code and best-by from the bag whenever the customer can give them. Close an entry only after the corrective action and the response to the customer are filled in.",
      hint_allergen_question: "Allergen questions from customers, plus internal allergen rulings. A question is not a complaint. If the customer reports a reaction or a problem with a product they bought, move the entry to Complaints. Monica Smith and Brittney Christensen own the allergen answers. If the allergen status of an item is not known, leave the answer blank and note: ask Brittney.",
      hint_other_feedback: "General customer questions and other feedback that is not an allergen question and not a complaint, such as ingredient, nutrition, where to buy, or flavor requests.",
      needDb: "This tab needs a one-time database update before it can save. Ask Troy.",
      add: "Add entry",
      edit: "Edit",
      save: "Save",
      cancel: "Cancel",
      close: "Close",
      status: "Status",
      allStatus: "All statuses",
      openWork: "Not closed",
      type: "From",
      allTypes: "Everyone",
      ccatFilter: "Complaint category",
      allCcat: "All categories",
      search: "Search ticket, customer, product, lot, allergen, text",
      sort: "Sort",
      sDate: "Received, newest first",
      sDateOld: "Received, oldest first",
      sStatus: "Status, open first",
      sProduct: "Product",
      sAllergen: "Allergen",
      f_category: "Tab",
      f_status: "Status",
      f_received_on: "Date received",
      f_escalated_on: "Date sent to Quality",
      f_entry_type: "From",
      f_channel: "How it came in",
      f_ticket_no: "Ticket #",
      f_customer: "Customer name and contact",
      f_product: "Product / flavor / size",
      f_allergen: "Allergen",
      f_question: "Question or feedback",
      f_handled_by: "Handled by",
      f_solution: "Answer / response",
      f_source_ref: "Source link or reference",
      f_notes: "Notes",
      f_lot_code: "Lot code",
      f_best_by: "Best-by date",
      f_purchase_location: "Where bought (store, city, online order #)",
      f_incident_date: "Date of incident",
      f_complaint_category: "Complaint category",
      f_investigation: "Investigation (what we checked)",
      f_root_cause: "Root cause",
      f_corrective_action: "Corrective action",
      f_closed_on: "Date closed",
      c_question: "Complaint details (what the customer said happened)",
      c_solution: "Response to customer",
      a_question: "Question",
      a_solution: "Approved answer",
      received: "Received",
      escalated: "To Quality",
      customer: "Customer / source",
      product: "Product",
      allergen: "Allergen",
      question: "Question or feedback",
      complaintCol: "Complaint",
      handled: "Handled by",
      solution: "Answer / response",
      actionCol: "Corrective action / response",
      noSolution: "No answer yet",
      showing: "Showing {n} of {t}",
      empty: "No entries match these filters.",
      loading: "Loading...",
      cloudErr: "Could not load the log.",
      localNote: "This browser is not on the shared cloud database, so entries cannot be saved here.",
      saved: "Saved",
      saveErr: "Could not save",
      needQuestion: "Enter the question, feedback, or complaint details.",
      needDate: "Enter the date received.",
      needCat: "Pick a complaint category.",
      badDate: "A date field is not a real date.",
      newTitle: "New entry",
      editTitle: "Edit entry",
      exportCsv: "Export CSV",
      openCount: "{n} not closed",
      stOpen: "Open",
      stProg: "In progress",
      stAns: "Answered",
      stClosed: "Closed",
      tCustomer: "Customer",
      tInternal: "Internal",
      tSupplier: "Supplier",
      tOther: "Other",
      cc_foreign_material: "Foreign material",
      cc_quality: "Quality (taste, texture, stale, seasoning)",
      cc_allergen_reaction: "Allergen reaction",
      cc_illness: "Illness",
      cc_packaging: "Packaging (seal, leak, label, weight)",
      cc_other: "Other",
      pickOne: "Pick one",
      lot: "Lot",
      bestBy: "Best by",
      closedOn: "Closed",
      updated: "Last saved {d} by {w}",
      hist: "Change history",
      histLoading: "Loading history...",
      histNone: "No changes saved yet.",
      histErr: "Could not load the history. Every save is still kept in the audit log.",
      histCreated: "Created",
      histDeleted: "Deleted",
      histTo: "to",
      blank: "(blank)",
      discard: "Close without saving? What you typed will be lost."
    },
    es: {
      title: "Quejas y comentarios",
      tab_complaint: "Quejas", tab_allergen_question: "Preguntas de alergenos", tab_other_feedback: "Otros comentarios",
      add: "Agregar", edit: "Editar", save: "Guardar", cancel: "Cancelar", close: "Cerrar",
      status: "Estado", allStatus: "Todos los estados", openWork: "No cerrados", search: "Buscar ticket, cliente, producto, lote, alergeno, texto", sort: "Ordenar",
      received: "Recibido", product: "Producto", allergen: "Alergeno", handled: "Atendido por", complaintCol: "Queja",
      f_lot_code: "Lote", f_best_by: "Consumir antes de", f_complaint_category: "Tipo de queja", f_corrective_action: "Accion correctiva", f_root_cause: "Causa raiz", f_investigation: "Investigacion", f_closed_on: "Fecha de cierre",
      saved: "Guardado", saveErr: "No se pudo guardar", newTitle: "Nueva entrada", editTitle: "Editar entrada", exportCsv: "Exportar CSV",
      stOpen: "Abierto", stProg: "En proceso", stAns: "Respondido", stClosed: "Cerrado", tCustomer: "Cliente", tInternal: "Interno", tSupplier: "Proveedor", tOther: "Otro"
    },
    pt: {
      title: "Reclamacoes e feedback",
      tab_complaint: "Reclamacoes", tab_allergen_question: "Perguntas de alergenicos", tab_other_feedback: "Outros feedbacks",
      add: "Adicionar", edit: "Editar", save: "Salvar", cancel: "Cancelar", close: "Fechar",
      status: "Status", allStatus: "Todos os status", openWork: "Nao fechados", search: "Buscar ticket, cliente, produto, lote, alergenico, texto", sort: "Ordenar",
      received: "Recebido", product: "Produto", allergen: "Alergenico", handled: "Tratado por", complaintCol: "Reclamacao",
      f_lot_code: "Lote", f_best_by: "Validade", f_complaint_category: "Tipo de reclamacao", f_corrective_action: "Acao corretiva", f_root_cause: "Causa raiz", f_investigation: "Investigacao", f_closed_on: "Data de fechamento",
      saved: "Salvo", saveErr: "Nao foi possivel salvar", newTitle: "Nova entrada", editTitle: "Editar entrada", exportCsv: "Exportar CSV",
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
  var schemaReady = false;
  var tab = "complaint";
  var filters = { status: "", type: "", ccat: "", q: "", openOnly: false };
  var sortKey = "status";
  var email = "";
  try { var savedTab = root.localStorage && root.localStorage.getItem("smk-al-tab"); if (CATEGORIES.indexOf(savedTab) >= 0) tab = savedTab; } catch (e0) {}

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
  function todayIso() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }
  function rowCat(r) {
    return r && CATEGORIES.indexOf(r.category) >= 0 ? r.category : DEFAULT_CAT;
  }
  // Build the DB row from form values. Returns { ok, row } or { ok:false, msg }.
  // opts.schema false = the category columns are not in the database yet:
  // only Allergen questions can save, and only the original columns are sent.
  function buildRow(src, who, opts) {
    var d = src || {};
    var schema = !(opts && opts.schema === false);
    var cat = CATEGORIES.indexOf(d.category) >= 0 ? d.category : DEFAULT_CAT;
    if (!schema && cat !== DEFAULT_CAT) return { ok: false, msg: "needDb" };
    var received = clean(d.received_on);
    if (!isIsoDate(received)) return { ok: false, msg: "needDate" };
    var question = clean(d.question);
    if (!question) return { ok: false, msg: "needQuestion" };
    var dates = {};
    var bad = false;
    ["escalated_on", "best_by", "incident_date", "closed_on"].forEach(function (k) {
      var v = clean(d[k]);
      if (v && !isIsoDate(v)) bad = true;
      dates[k] = isIsoDate(v) ? v : null;
    });
    if (bad && schema) return { ok: false, msg: "badDate" };
    var ccat = COMPLAINT_CATS.indexOf(d.complaint_category) >= 0 ? d.complaint_category : null;
    if (cat === "complaint" && !ccat) return { ok: false, msg: "needCat" };
    var status = STATUSES.indexOf(d.status) >= 0 ? d.status : "open";
    var type = TYPES.indexOf(d.entry_type) >= 0 ? d.entry_type : "customer";
    var row = {
      received_on: received,
      escalated_on: dates.escalated_on,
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
    if (schema) {
      row.category = cat;
      row.lot_code = orNull(d.lot_code);
      row.best_by = dates.best_by;
      row.purchase_location = orNull(d.purchase_location);
      row.incident_date = dates.incident_date;
      row.complaint_category = cat === "complaint" ? ccat : null;
      row.investigation = orNull(d.investigation);
      row.root_cause = orNull(d.root_cause);
      row.corrective_action = orNull(d.corrective_action);
      // Closed date: filled with today when the entry is closed, cleared when reopened.
      row.closed_on = status === "closed" ? (dates.closed_on || todayIso()) : null;
    }
    return { ok: true, row: row };
  }
  function haystack(r) {
    return [r.ticket_no, r.customer, r.product, r.allergen, r.question, r.handled_by, r.solution, r.channel, r.notes, r.source_ref,
      r.lot_code, r.purchase_location, r.investigation, r.root_cause, r.corrective_action, r.complaint_category].join(" ").toLowerCase();
  }
  function filterRows(list, f) {
    var q = clean(f && f.q).toLowerCase();
    return (list || []).filter(function (r) {
      if (f && f.category && rowCat(r) !== f.category) return false;
      if (f && f.status === "__open" && r.status === "closed") return false;
      if (f && f.status && f.status !== "__open" && r.status !== f.status) return false;
      if (f && f.openOnly && r.status === "closed") return false;
      if (f && f.type && r.entry_type !== f.type) return false;
      if (f && f.ccat && r.complaint_category !== f.ccat) return false;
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
  // Not-closed count per tab, for the tab buttons.
  function tabCounts(list) {
    var c = { complaint: { total: 0, notClosed: 0 }, allergen_question: { total: 0, notClosed: 0 }, other_feedback: { total: 0, notClosed: 0 } };
    (list || []).forEach(function (r) {
      var k = c[rowCat(r)];
      k.total++;
      if (r.status !== "closed") k.notClosed++;
    });
    return c;
  }
  function csvCell(v) {
    var s = String(v == null ? "" : v);
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  var CSV_COLS = {
    base: [["Date received", "received_on"], ["To Quality", "escalated_on"], ["Tab", "category"], ["Type", "entry_type"], ["Source", "channel"], ["Ticket #", "ticket_no"], ["Customer / source", "customer"], ["Product", "product"], ["Allergen", "allergen"], ["Question or complaint", "question"], ["Handled by", "handled_by"], ["Status", "status"], ["Solution", "solution"], ["Date closed", "closed_on"], ["Source reference", "source_ref"], ["Notes", "notes"]],
    complaint: [["Date received", "received_on"], ["Date of incident", "incident_date"], ["Complaint category", "complaint_category"], ["Source", "channel"], ["Ticket #", "ticket_no"], ["Customer", "customer"], ["Where bought", "purchase_location"], ["Product", "product"], ["Lot code", "lot_code"], ["Best by", "best_by"], ["Allergen", "allergen"], ["Complaint details", "question"], ["Handled by", "handled_by"], ["Investigation", "investigation"], ["Root cause", "root_cause"], ["Corrective action", "corrective_action"], ["Response to customer", "solution"], ["Status", "status"], ["Date closed", "closed_on"], ["Source reference", "source_ref"], ["Notes", "notes"]]
  };
  function toCsv(list, cat) {
    var cols = cat === "complaint" ? CSV_COLS.complaint : CSV_COLS.base;
    var lines = [cols.map(function (c) { return csvCell(c[0]); }).join(",")];
    (list || []).forEach(function (r) {
      lines.push(cols.map(function (c) { return csvCell(c[1] === "category" ? rowCat(r) : r[c[1]]); }).join(","));
    });
    return lines.join("\n");
  }
  var HIST_SKIP = { updated_at: 1, updated_by: 1, created_at: 1, created_by: 1, id: 1 };
  function shortVal(v) {
    if (v == null || v === "") return null;
    var s = String(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return usDate(s);
    return s.length > 140 ? s.slice(0, 137) + "..." : s;
  }
  // Audit rows (public.audit_log) -> plain lines, newest first.
  // Each: { when, who, action, changes: [{ k, from, to }] }.
  function histLines(audit) {
    return (audit || []).slice().sort(function (a, b) { return String(b.changed_at).localeCompare(String(a.changed_at)); }).map(function (a) {
      var oldR = a.old_row || {}, newR = a.new_row || {};
      var cols = (a.changed_columns || []).filter(function (k) { return !HIST_SKIP[k]; });
      var changes = a.action === "update" ? cols.map(function (k) { return { k: k, from: shortVal(oldR[k]), to: shortVal(newR[k]) }; }) : [];
      return { when: a.changed_at, who: a.operator || a.user_email || a.actor_role || "", action: a.action, changes: changes };
    }).filter(function (l) { return l.action !== "update" || l.changes.length; });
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
  function ccatLabel(c) { return c ? tx("cc_" + c) : ""; }
  function tabLabel(c) { return tx("tab_" + c); }
  function fieldLabel(k, cat) {
    if (k === "question") return tx(cat === "complaint" ? "c_question" : cat === "allergen_question" ? "a_question" : "f_question");
    if (k === "solution") return tx(cat === "complaint" ? "c_solution" : cat === "allergen_question" ? "a_solution" : "f_solution");
    return tx("f_" + k);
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
    // Probe for the category column first, so the screen knows which tabs can save.
    var probe = c.from(TABLE).select("id,category").limit(1).then(function (r) {
      schemaReady = !(r && r.error);
    }).catch(function () { schemaReady = false; });
    return probe.then(function () {
      return c.from(TABLE).select("*").order("received_on", { ascending: false }).limit(2000);
    }).then(function (res) {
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
  function saveRow(id, values, who, clientOverride, opts) {
    var built = buildRow(values, who, opts);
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

  function loadHistory(id) {
    var c = client();
    if (!c || !cloudReady()) return Promise.resolve({ error: true });
    return c.from("audit_log").select("changed_at,action,operator,user_email,actor_role,old_row,new_row,changed_columns")
      .eq("table_name", TABLE).eq("row_pk", "id=" + id).order("changed_at", { ascending: false }).limit(200)
      .then(function (r) { return (r && r.error) ? { error: true } : { rows: (r && r.data) || [] }; })
      .catch(function () { return { error: true }; });
  }

  /* ---------------------------------- UI ---------------------------------- */
  function styleOnce() {
    if (!doc || $("al-style")) return;
    var s = doc.createElement("style");
    s.id = "al-style";
    s.textContent = [
      "#al-root .al-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:4px 0 2px}",
      "#al-root .al-tabs button{border:2px solid #04223B;background:#fff;color:#04223B;border-radius:999px;padding:8px 16px;font-weight:800;cursor:pointer;font-family:inherit;font-size:14px}",
      "#al-root .al-tabs button.on{background:#04223B;color:#fff}",
      "#al-root .al-tabs button small{font-weight:600;opacity:.8;margin-left:6px}",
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
      "#al-root .al-ref{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;max-width:340px;overflow-wrap:anywhere}",
      "#al-root .pill.al-prog{background:#E1EEF7;color:#04223B}",
      "#al-root .al-back{position:fixed;inset:0;background:rgba(4,34,59,.4);z-index:10000}",
      "#al-root .al-drawer{position:fixed;top:0;right:0;height:100vh;height:100dvh;width:min(600px,100vw);background:#fff;z-index:10001;overflow:auto;padding:18px 18px 0;box-shadow:-8px 0 28px rgba(0,0,0,.2)}",
      "#al-root .al-foot{position:sticky;bottom:0;background:#fff;border-top:1px solid #d6dde4;margin:14px -18px 0;padding:10px 18px 14px;z-index:2}",
      "#al-root .al-foot .al-tools{margin-top:0}",
      "#al-root .al-foot .al-err{margin:0 0 8px}",
      "#al-root .al-hist{margin-top:14px;border-top:1px solid #d6dde4;padding-top:6px}",
      "#al-root .al-hist h3{font-size:14px;margin:6px 0}",
      "#al-root .al-hist ul{list-style:none;padding:0;margin:0;font-size:13px}",
      "#al-root .al-hist li{padding:6px 0;border-bottom:1px solid #eef1f4;overflow-wrap:anywhere}",
      "#al-root .al-drawer textarea{min-height:80px}",
      "#al-root .al-grid{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}",
      "#al-root .al-grid .full{grid-column:1 / -1}",
      "#al-root .al-err{color:#B52024;font-weight:700;margin:8px 0}",
      "#al-root .al-warn{background:#FFF4E0;border-left:4px solid #E39412;padding:8px 12px;border-radius:6px}",
      "#al-root td.al-wide{min-width:220px}",
      "#al-root th button{all:unset;cursor:pointer;font-weight:800}"
    ].join("");
    doc.head.appendChild(s);
  }
  function opt(value, label, current) {
    return '<option value="' + esc(value) + '"' + (value === current ? " selected" : "") + ">" + esc(label) + "</option>";
  }
  function fieldHtml(spec, r, cat) {
    var k = spec[0], kind = spec[1], full = spec[2];
    var id = "al-f-" + k;
    var v = r[k] == null ? "" : String(r[k]);
    var ctl;
    if (kind === "sel") {
      var list, lab, blank = false;
      if (k === "category") { list = schemaReady ? CATEGORIES : [cat]; lab = tabLabel; }
      else if (k === "status") { list = STATUSES; lab = statusLabel; }
      else if (k === "entry_type") { list = TYPES; lab = typeLabel; }
      else { list = COMPLAINT_CATS; lab = ccatLabel; blank = true; }
      ctl = '<select id="' + id + '">' + (blank ? opt("", tx("pickOne"), v) : "") + list.map(function (x) { return opt(x, lab(x), v); }).join("") + "</select>";
    } else if (kind === "area") {
      ctl = '<textarea id="' + id + '">' + esc(v) + "</textarea>";
    } else {
      var dl = k === "channel" ? ' list="al-dl-channel"' : k === "handled_by" ? ' list="al-dl-handled"' : "";
      ctl = '<input id="' + id + '" type="' + (kind === "date" ? "date" : "text") + '" value="' + esc(v) + '" autocomplete="off"' + dl + ">";
    }
    var req = (k === "received_on" || k === "question" || (k === "complaint_category" && cat === "complaint")) ? " *" : "";
    return "<div" + (full ? ' class="full"' : "") + '><label for="' + id + '">' + esc(fieldLabel(k, cat)) + req + "</label>" + ctl + "</div>";
  }
  function drawerHtml() {
    if (editId == null) return "";
    var isNew = editId === "new";
    var r = isNew ? { received_on: todayIso(), category: tab, entry_type: "customer", status: "open", handled_by: tab === "allergen_question" ? "" : "Ken Tschanz" } : findRow(editId);
    if (!r) return "";
    r = Object.assign({}, r, { category: rowCat(r) });
    // A pending tab switch inside the drawer re-renders with that tab's fields.
    if (drawerCat && CATEGORIES.indexOf(drawerCat) >= 0) r.category = drawerCat;
    if (drawerDraft) Object.keys(drawerDraft).forEach(function (k) { if (k !== "category") r[k] = drawerDraft[k]; });
    var cat = r.category;
    var last = (!isNew && r.updated_at) ? '<p class="muted sm">' + esc(tx("updated").replace("{d}", String(r.updated_at).slice(0, 10)).replace("{w}", r.updated_by || "")) + "</p>" : "";
    return '<div class="al-back" data-al="close"></div><div class="al-drawer" id="al-drawer" data-cat="' + esc(cat) + '">' +
      "<h2>" + esc(tx(isNew ? "newTitle" : "editTitle")) + ": " + esc(tabLabel(cat)) + "</h2>" +
      '<p class="muted sm">' + esc(tx("hint_" + cat)) + "</p>" +
      '<div class="al-grid">' + FORM[cat].map(function (spec) { return fieldHtml(spec, r, cat); }).join("") + "</div>" +
      '<datalist id="al-dl-channel">' + CHANNELS.map(function (c) { return '<option value="' + esc(c) + '">'; }).join("") + "</datalist>" +
      '<datalist id="al-dl-handled">' + HANDLERS.map(function (c) { return '<option value="' + esc(c) + '">'; }).join("") + "</datalist>" +
      last + (isNew ? "" : '<div class="al-hist" id="al-hist">' + histHtml(r.id, cat) + "</div>") +
      '<div class="al-foot">' + (formError ? '<p class="al-err" id="al-err">' + esc(formError) + "</p>" : "") +
      '<div class="al-tools"><button type="button" class="primary" data-al="save"' + (saving ? " disabled" : "") + ">" + esc(tx("save")) + '</button><button type="button" class="ghost" data-al="cancel">' + esc(tx("cancel")) + "</button></div></div>" +
      "</div>";
  }
  function fmtWhen(ts) {
    try { return new Date(ts).toLocaleString("en-US", { timeZone: "America/Denver", month: "2-digit", day: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit" }) + " MT"; } catch (e) { return String(ts || ""); }
  }
  function histHtml(id, cat) {
    var h = histCache[id];
    var head = "<h3>" + esc(tx("hist")) + "</h3>";
    if (!h) return head + '<p class="muted sm">' + esc(tx("histLoading")) + "</p>";
    if (h.error) return head + '<p class="muted sm">' + esc(tx("histErr")) + "</p>";
    var lines = histLines(h.rows);
    if (!lines.length) return head + '<p class="muted sm">' + esc(tx("histNone")) + "</p>";
    return head + "<ul>" + lines.map(function (l) {
      var what = l.action === "insert" ? esc(tx("histCreated")) : l.action === "delete" ? esc(tx("histDeleted")) :
        l.changes.map(function (c) {
          var lab = c.k === "category" ? tx("f_category") : fieldLabel(c.k, cat);
          var fmt = function (v, k) { if (v == null) return esc(tx("blank")); if (k === "status") return esc(statusLabel(v)); if (k === "category") return esc(tabLabel(v)); if (k === "complaint_category") return esc(ccatLabel(v)); return esc(v); };
          return "<b>" + esc(lab) + "</b>: " + fmt(c.from, c.k) + " " + esc(tx("histTo")) + " " + fmt(c.to, c.k);
        }).join("<br>");
      return '<li><span class="muted sm">' + esc(fmtWhen(l.when)) + (l.who ? ", " + esc(l.who) : "") + "</span><div>" + what + "</div></li>";
    }).join("") + "</ul>";
  }
  function ensureHistory(id) {
    if (!id || id === "new" || histCache[id]) return;
    histCache[id] = null;
    loadHistory(id).then(function (h) {
      histCache[id] = h;
      var box = $("al-hist");
      var dr = $("al-drawer");
      if (box && editId === id) box.innerHTML = histHtml(id, dr ? dr.getAttribute("data-cat") : DEFAULT_CAT);
    });
  }
  var drawerCat = null;
  var drawerDraft = null;
  var dirty = false;
  var histCache = {};
  function readForm() {
    var out = {};
    EDIT_FIELDS.forEach(function (k) {
      var el = $("al-f-" + k);
      out[k] = el ? el.value : "";
    });
    // Fields that this tab hides keep the value already saved on the row.
    var base = drawerDraft || ((editId && editId !== "new") ? findRow(editId) : null);
    if (base) EDIT_FIELDS.forEach(function (k) { if (!$("al-f-" + k) && base[k] != null) out[k] = base[k]; });
    if (!$("al-f-category")) out.category = tab;
    return out;
  }
  function shut() { editId = null; formError = ""; drawerCat = null; drawerDraft = null; dirty = false; }
  // Ask before throwing away typed text (backdrop click, Cancel, Escape).
  function okToClose() {
    if (!dirty) return true;
    try { return root.confirm ? root.confirm(tx("discard")) : true; } catch (e) { return true; }
  }
  function render() {
    if (!doc) return;
    styleOnce();
    var host = $("view");
    if (!host) return;
    var all = rows || [];
    var tc = tabCounts(all);
    var inTab = filterRows(all, { category: tab });
    var c = counts(inTab);
    var f = Object.assign({}, filters, { category: tab });
    if (tab !== "complaint") f.ccat = "";
    if (tab === "complaint") f.type = "";
    var shown = sortRows(filterRows(all, f), sortKey);
    var focusQ = doc.activeElement && doc.activeElement.id === "al-q";
    var qPos = focusQ ? (doc.activeElement.selectionStart || 0) : 0;

    var tabs = '<div class="al-tabs" role="tablist">' + CATEGORIES.map(function (k) {
      return '<button type="button" role="tab" data-al="tab" data-val="' + k + '" class="' + (k === tab ? "on" : "") + '" aria-selected="' + (k === tab) + '">' +
        esc(tabLabel(k)) + "<small>" + esc(tx("openCount").replace("{n}", String(tc[k].notClosed))) + "</small></button>";
    }).join("") + "</div>";
    var kpi = function (key, num, label, cls, on) {
      return '<button type="button" data-al="kpi" data-val="' + key + '" class="' + cls + (on ? " on" : "") + '"><strong>' + num + "</strong><span>" + esc(label) + "</span></button>";
    };
    var stOpts = opt("", tx("allStatus"), filters.status) + opt("__open", tx("openWork"), filters.status) + STATUSES.map(function (s) { return opt(s, statusLabel(s), filters.status); }).join("");
    var extraFilter = "";
    if (tab === "complaint") {
      extraFilter = "<div><label>" + esc(tx("ccatFilter")) + '</label><select data-al="ccat">' + opt("", tx("allCcat"), filters.ccat) + COMPLAINT_CATS.map(function (x) { return opt(x, ccatLabel(x), filters.ccat); }).join("") + "</select></div>";
    } else {
      extraFilter = "<div><label>" + esc(tx("type")) + '</label><select data-al="type">' + opt("", tx("allTypes"), filters.type) + TYPES.map(function (x) { return opt(x, typeLabel(x), filters.type); }).join("") + "</select></div>";
    }
    var soOpts = opt("status", tx("sStatus"), sortKey) + opt("date", tx("sDate"), sortKey) + opt("dateOld", tx("sDateOld"), sortKey) + opt("product", tx("sProduct"), sortKey) + opt("allergen", tx("sAllergen"), sortKey);

    function th(label, key) {
      return "<th><button type=\"button\" data-al=\"sortcol\" data-val=\"" + key + "\">" + esc(label) + (sortKey === key ? " &#9662;" : "") + "</button></th>";
    }
    function clip(v, muted) { return v ? '<div class="al-clip' + (muted ? " muted sm" : "") + '" title="' + esc(v) + '">' + esc(v) + "</div>" : ""; }
    function dateCell(r) {
      return "<td>" + esc(usDate(r.received_on)) +
        (r.escalated_on ? '<div class="muted sm">' + esc(tx("escalated")) + ": " + esc(usDate(r.escalated_on)) + "</div>" : "") +
        (r.closed_on ? '<div class="muted sm">' + esc(tx("closedOn")) + ": " + esc(usDate(r.closed_on)) + "</div>" : "") + "</td>";
    }
    function whoCell(r) {
      return "<td><b>" + esc(r.ticket_no || "") + '</b><div class="muted sm">' + esc(r.channel || "") + "</div><div>" + esc(r.customer || "") + "</div>" +
        (r.purchase_location ? '<div class="muted sm">' + esc(r.purchase_location) + "</div>" : "") + "</td>";
    }
    var editBtn = function (r) { return '<td><button type="button" class="ghost sm" data-al="edit" data-id="' + esc(r.id) + '">' + esc(tx("edit")) + "</button></td>"; };
    var pill = function (r) { return '<td><span class="pill ' + pillClass(r.status) + '">' + esc(statusLabel(r.status)) + "</span></td>"; };
    var head, body;
    if (tab === "complaint") {
      head = th(tx("received"), "date") + "<th>" + esc(tx("customer")) + "</th>" + th(tx("product"), "product") + "<th>" + esc(tx("f_complaint_category")) + "</th><th>" + esc(tx("complaintCol")) + "</th><th>" + esc(tx("handled")) + "</th>" + th(tx("status"), "status") + "<th>" + esc(tx("actionCol")) + "</th><th></th>";
      body = shown.map(function (r) {
        var lot = (r.lot_code ? '<div class="muted sm">' + esc(tx("lot")) + ": " + esc(r.lot_code) + "</div>" : "") + (r.best_by ? '<div class="muted sm">' + esc(tx("bestBy")) + ": " + esc(usDate(r.best_by)) + "</div>" : "");
        var act = (r.corrective_action || r.solution) ? clip(r.corrective_action) + clip(r.solution, true) : '<span class="muted">' + esc(tx("noSolution")) + "</span>";
        return '<tr data-id="' + esc(r.id) + '">' + dateCell(r) + whoCell(r) + "<td>" + esc(r.product || "") + lot + "</td><td>" + esc(ccatLabel(r.complaint_category)) + (r.allergen ? '<div class="muted sm">' + esc(r.allergen) + "</div>" : "") + "</td>" +
          '<td class="al-wide">' + clip(r.question) + "</td><td>" + esc(r.handled_by || "") + "</td>" + pill(r) + "<td>" + act + "</td>" + editBtn(r) + "</tr>";
      }).join("");
    } else {
      var withAllergen = tab === "allergen_question";
      head = th(tx("received"), "date") + "<th>" + esc(tx("customer")) + "</th>" + th(tx("product"), "product") + (withAllergen ? th(tx("allergen"), "allergen") : "") + "<th>" + esc(fieldLabel("question", tab)) + "</th><th>" + esc(tx("handled")) + "</th>" + th(tx("status"), "status") + "<th>" + esc(fieldLabel("solution", tab)) + "</th><th></th>";
      body = shown.map(function (r) {
        var sol = r.solution ? clip(r.solution) : '<span class="muted">' + esc(tx("noSolution")) + "</span>";
        var ref = r.source_ref ? '<div class="al-ref muted sm">' + esc(r.source_ref) + "</div>" : "";
        return '<tr data-id="' + esc(r.id) + '">' + dateCell(r) + whoCell(r) + "<td>" + esc(r.product || "") + "</td>" + (withAllergen ? "<td>" + esc(r.allergen || "") + "</td>" : "") +
          '<td class="al-wide">' + clip(r.question) + "</td><td>" + esc(r.handled_by || "") + "</td>" + pill(r) + "<td>" + sol + clip(r.notes, true) + ref + "</td>" + editBtn(r) + "</tr>";
      }).join("");
    }
    var table = shown.length
      ? '<div class="tblwrap"><table><thead><tr>' + head + "</tr></thead><tbody>" + body + "</tbody></table></div>"
      : '<p class="muted">' + esc(loadError || tx("empty")) + "</p>";

    var localNote = cloudReady() ? "" : '<p class="hint">' + esc(tx("localNote")) + "</p>";
    var canAdd = schemaReady || tab === DEFAULT_CAT;
    var dbNote = (cloudReady() && !canAdd) ? '<p class="al-warn" id="al-needdb">' + esc(tx("needDb")) + "</p>" : "";

    host.innerHTML = '<div id="al-root" data-allergenlog="1" data-tab="' + esc(tab) + '">' +
      '<div class="card"><h2>' + esc(tx("title")) + "</h2>" + tabs +
      '<p class="muted sm">' + esc(tx("hint_" + tab)) + "</p>" +
      '<div class="al-kpis">' +
      kpi("open", c.open, tx("stOpen"), "al-open", filters.status === "open") +
      kpi("in_progress", c.in_progress, tx("stProg"), "al-prog", filters.status === "in_progress") +
      kpi("answered", c.answered, tx("stAns"), "", filters.status === "answered") +
      kpi("closed", c.closed, tx("stClosed"), "", filters.status === "closed") +
      kpi("", c.total, tx("allStatus"), "", !filters.status) +
      "</div>" +
      '<div class="al-tools"><button type="button" class="primary" data-al="add"' + (canAdd ? "" : " disabled") + ">" + esc(tx("add")) + '</button><button type="button" class="ghost" data-al="csv">' + esc(tx("exportCsv")) + "</button></div>" + localNote + dbNote + "</div>" +
      '<div class="card"><div class="al-filters">' +
      "<div><label>" + esc(tx("status")) + '</label><select data-al="status">' + stOpts + "</select></div>" +
      extraFilter +
      "<div><label>" + esc(tx("sort")) + '</label><select data-al="sort">' + soOpts + "</select></div>" +
      "<div><label>" + esc(tx("search")) + '</label><input id="al-q" data-al="q" value="' + esc(filters.q) + '" autocomplete="off"></div>' +
      "</div>" +
      '<p class="muted sm">' + esc(tx("showing").replace("{n}", String(shown.length)).replace("{t}", String(inTab.length))) + "</p></div>" +
      '<div class="card">' + table + "</div>" +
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
    var opts = { schema: schemaReady };
    var chk = buildRow(values, readEmail(), opts);
    if (!chk.ok) { formError = tx(chk.msg); keepDraft(values); render(); focusField(chk.msg); return; }
    if (!cloudReady()) { formError = tx("localNote"); keepDraft(values); render(); return; }
    saving = true;
    formError = "";
    saveRow(isNew ? null : editId, values, readEmail() || email, null, opts).then(function (res) {
      saving = false;
      if (!res.ok) {
        formError = res.raw ? tx("saveErr") + ": " + res.msg : tx(res.msg);
        keepDraft(values);
        if (active) render();
        return;
      }
      var savedCat = rowCat(res.row);
      if (res.row && res.row.id) delete histCache[res.row.id];
      shut();
      if (savedCat !== tab) setTab(savedCat);
      toast(tx("saved"));
      load().then(function () { if (active) render(); });
    });
  }
  function focusField(msg) {
    var id = { needDate: "al-f-received_on", needQuestion: "al-f-question", needCat: "al-f-complaint_category" }[msg];
    var el = id && $(id);
    if (!el) return;
    try { el.scrollIntoView({ block: "center" }); el.focus(); } catch (e) {}
  }
  function keepDraft(values) { drawerDraft = values; drawerCat = values.category || drawerCat; }
  function setTab(k) {
    if (CATEGORIES.indexOf(k) < 0) return;
    tab = k;
    filters.ccat = "";
    filters.type = "";
    try { root.localStorage && root.localStorage.setItem("smk-al-tab", k); } catch (e) {}
  }
  function exportCsv() {
    var f = Object.assign({}, filters, { category: tab });
    var list = sortRows(filterRows(rows || [], f), sortKey);
    var blob;
    try { blob = new Blob([toCsv(list, tab)], { type: "text/csv;charset=utf-8" }); } catch (e) { return; }
    var a = doc.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = tab.replace("_", "-") + "-log-" + todayIso() + ".csv";
    doc.body.appendChild(a);
    a.click();
    setTimeout(function () { doc.body.removeChild(a); URL.revokeObjectURL(a.href); }, 0);
  }

  function onClick(e) {
    var t = e.target && e.target.closest ? e.target.closest("[data-al]") : null;
    if (!t || !$("al-root")) return;
    var act = t.getAttribute("data-al");
    if (act === "tab") { if (editId != null) return; setTab(t.getAttribute("data-val")); render(); return; }
    if (act === "add") { if (!(schemaReady || tab === DEFAULT_CAT)) return; shut(); editId = "new"; render(); return; }
    if (act === "edit") { shut(); editId = t.getAttribute("data-id"); render(); ensureHistory(editId); return; }
    if (act === "cancel" || act === "close") { if (saving || !okToClose()) return; shut(); render(); return; }
    if (act === "save") { doSave(); return; }
    if (act === "csv") { exportCsv(); return; }
    if (act === "kpi") { filters.status = t.getAttribute("data-val") || ""; render(); return; }
    if (act === "sortcol") { sortKey = t.getAttribute("data-val") || "status"; render(); return; }
  }
  function onChange(e) {
    var t = e.target;
    if (!t || !t.getAttribute || !$("al-root")) return;
    if (t.id && t.id.indexOf("al-f-") === 0) dirty = true;
    // Status and Date closed stay in step on screen: Closed fills today, reopening clears it,
    // and typing a Date closed sets Status to Closed.
    if (t.id === "al-f-status") {
      var dc = $("al-f-closed_on");
      if (dc) dc.value = t.value === "closed" ? (dc.value || todayIso()) : "";
      return;
    }
    if (t.id === "al-f-closed_on") {
      var st = $("al-f-status");
      if (st && t.value && st.value !== "closed") st.value = "closed";
      return;
    }
    // Moving an entry to another tab inside the drawer: keep what was typed, show that tab's fields.
    if (t.id === "al-f-category" && editId != null) {
      var vals = readForm();
      drawerDraft = vals;
      drawerCat = t.value;
      formError = "";
      render();
      return;
    }
    var act = t.getAttribute("data-al");
    if (act === "status") filters.status = t.value;
    else if (act === "type") filters.type = t.value;
    else if (act === "ccat") filters.ccat = t.value;
    else if (act === "sort") sortKey = t.value;
    else return;
    render();
  }
  function onInput(e) {
    var t = e.target;
    if (t && t.id && t.id.indexOf("al-f-") === 0) { dirty = true; return; }
    if (!t || t.id !== "al-q") return;
    filters.q = t.value || "";
    render();
  }

  function open(which) {
    if (!doc) return;
    if (typeof which === "string") setTab(which);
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
    shut();
  }


  var api = {
    open: open,
    STATUSES: STATUSES,
    TYPES: TYPES,
    CATEGORIES: CATEGORIES,
    COMPLAINT_CATS: COMPLAINT_CATS,
    FORM: FORM,
    rowCat: rowCat,
    tabCounts: tabCounts,
    histLines: histLines,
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
      if (e.key === "Escape" && editId != null && !saving && $("al-root") && okToClose()) { shut(); render(); }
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
