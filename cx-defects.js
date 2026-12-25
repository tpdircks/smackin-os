/* ============================================================================
   Smackin' OS - CX Defect Log  (cx-defects.js)
   Ops-side log of Gorgias CX tickets from Brian Waddick's CX escalations digest.
   Reads and writes public.cx_defects with the signed-in session. One row per
   Gorgias ticket (ticket_id). Customer replies stay in Gorgias; this screen
   never touches Gorgias.
   Nav: a #nav item after No-scan labels, plus a section tab in the E-commerce
   "Issues" group and the Outbound "Ship" group, kept by MutationObservers.
   No DOM timers. Background renders are held off through SMK_VIEW_LOCKS.
   ========================================================================== */
(function (root) {
  "use strict";

  var TABLE = "cx_defects";
  var GORGIAS = "https://smackin.gorgias.com/app/ticket/";
  var STATUSES = ["Open", "Checking", "Routed", "Closed"];
  var CATEGORIES = ["Wrong pick", "Missing item", "Shipping delay", "Replacement pending", "Allergen / safety", "CX escalation", "Quality / other"];
  var OWNERS = ["Warehouse / Fulfillment", "Quality (Monica/Brittney)", "CX / Brian", "Troy"];
  var WRONG = ["Wrong pick", "Missing item"];
  var SHIP = ["Shipping delay", "Replacement pending"];

  var state = {
    viewOpen: false, rows: [], loading: false, error: "", token: 0,
    scope: "open", category: "", q: "", msgs: {}, gen: {},
    adding: false, addDraft: null, addMsg: "", savingNew: false
  };
  var sb = null;

  function doc() { return root.document; }
  function $(id) { var d = doc(); return d ? d.getElementById(id) : null; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function cloudReady() {
    try { return !!(root.DB && root.DB.mode === "cloud"); } catch (e) { return false; }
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
  function ticketHref(id) {
    var t = String(id || "").replace(/[^0-9A-Za-z_-]/g, "");
    return GORGIAS + encodeURIComponent(t);
  }
  function isClosed(r) { return String(r.status || "") === "Closed"; }
  function counts(rows) {
    var c = { open: 0, wrong: 0, ship: 0, safety: 0, closed: 0, all: (rows || []).length };
    (rows || []).forEach(function (r) {
      if (isClosed(r)) { c.closed++; return; }
      c.open++;
      if (WRONG.indexOf(r.category) >= 0) c.wrong++;
      if (SHIP.indexOf(r.category) >= 0) c.ship++;
      if (r.category === "Allergen / safety") c.safety++;
    });
    return c;
  }
  function matches(r, s) {
    if (s.scope === "open" && isClosed(r)) return false;
    if (s.scope === "closed" && !isClosed(r)) return false;
    if (s.category && r.category !== s.category) return false;
    var q = String(s.q || "").trim().toLowerCase().replace(/^#/, "");
    if (!q) return true;
    var hay = [r.ticket_id, r.order_number, r.summary, r.category, r.gorgias_tag, r.sku_or_item, r.lot, r.carrier, r.tracking, r.owner, r.status, r.ops_note, r.ship_status]
      .map(function (v) { return String(v == null ? "" : v).toLowerCase(); }).join(" ");
    return hay.indexOf(q) >= 0;
  }
  function filterRows(rows, s) {
    return (rows || []).filter(function (r) { return matches(r, s); }).sort(function (a, b) {
      var d = String(b.digest_date || "").localeCompare(String(a.digest_date || ""));
      if (d) return d;
      return String(b.created_at || "").localeCompare(String(a.created_at || ""));
    });
  }
  function findRow(id) {
    for (var i = 0; i < state.rows.length; i++) if (String(state.rows[i].id) === String(id)) return state.rows[i];
    return null;
  }
  function option(value, label, selected) {
    return '<option value="' + esc(value) + '"' + (selected ? " selected" : "") + ">" + esc(label) + "</option>";
  }
  function optionsWith(list, current) {
    var out = list.slice();
    if (current && out.indexOf(current) < 0) out.unshift(current);
    return out;
  }
  function shortDay(v) {
    var s = String(v || "").slice(0, 10);
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? Number(m[2]) + "/" + Number(m[3]) : s;
  }

  function loadRows(db) {
    if (!db || typeof db.from !== "function") return Promise.resolve({ rows: [], error: "Sign in to load the CX defect log." });
    return db.from(TABLE).select("*").order("digest_date", { ascending: false }).order("created_at", { ascending: false }).limit(2000)
      .then(function (res) {
        if (res && res.error) throw new Error(res.error.message || "Could not load the CX defect log.");
        return { rows: (res && res.data) || [], error: "" };
      }).catch(function (e) {
        return { rows: [], error: (e && e.message) || "Could not load the CX defect log." };
      });
  }
  function savePatch(db, id, patch) {
    return db.from(TABLE).update(patch).eq("id", id).select("*");
  }
  function insertRow(db, row) {
    return db.from(TABLE).insert(row).select("*");
  }

  function styleOnce() {
    if (!doc() || $("cxd-style")) return;
    var s = doc().createElement("style");
    s.id = "cxd-style";
    s.textContent = [
      ".cxd-counts{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 12px}",
      ".cxd-box{min-width:120px;border:1px solid #d7dde6;border-radius:8px;padding:8px 10px;background:#fff}",
      ".cxd-n{font-size:22px;font-weight:800;line-height:1.05;color:#04223B}",
      ".cxd-l{font-size:12px;font-weight:700;color:#3d4c5e;margin-top:2px}",
      ".cxd-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin:8px 0 12px}",
      ".cxd-bar label{display:block;font-size:12px;font-weight:700;color:#3d4c5e}",
      ".cxd-bar select,.cxd-bar input,.cxd-add input,.cxd-add select,.cxd-add textarea{font:inherit;font-size:14px;padding:6px 8px}",
      ".cxd-bar input[type=search]{min-width:240px}",
      ".cxd-pills{display:flex;gap:6px}",
      ".cxd-pills button{font:inherit;font-size:13px;font-weight:700;border:1px solid #c5cfdb;background:#fff;color:#04223B;border-radius:999px;padding:5px 12px;cursor:pointer}",
      ".cxd-pills button.active{background:#04223B;color:#fff;border-color:#04223B}",
      ".cxd-tbl td{vertical-align:top;font-size:13px}",
      ".cxd-tbl select,.cxd-tbl input,.cxd-tbl textarea{font:inherit;font-size:13px;padding:4px 6px;max-width:100%}",
      ".cxd-tbl textarea{width:200px;min-height:48px}",
      ".cxd-sum{max-width:280px;white-space:normal}",
      ".cxd-sub{display:block;color:#5b6b7d;font-size:12px;margin-top:2px;white-space:normal}",
      ".cxd-msg{display:block;font-size:12px;font-weight:700;margin-top:3px}",
      ".cxd-msg.ok{color:#1d5631}.cxd-msg.bad{color:#8d1f1a}",
      ".cxd-banner{padding:10px 12px;border-radius:8px;font-size:14px;margin:0 0 12px;background:#fff6e9;color:#7a4d05;border:1px solid #f3d7a1}",
      ".cxd-add{border:1px solid #d7dde6;border-radius:8px;background:#f8fafc;padding:12px;margin:0 0 12px}",
      ".cxd-add h3{margin:0 0 8px;font-size:15px}",
      ".cxd-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px}",
      ".cxd-grid label{display:block;font-size:12px;font-weight:700;color:#3d4c5e}",
      ".cxd-grid input,.cxd-grid select,.cxd-grid textarea{width:100%;box-sizing:border-box}",
      ".cxd-wide{grid-column:1/-1}",
      ".cxd-actions{display:flex;gap:8px;margin-top:10px;align-items:center}",
      ".cxd-st-Closed{color:#5b6b7d}"
    ].join("");
    (doc().head || doc().documentElement).appendChild(s);
  }

  function countsHtml() {
    var c = counts(state.rows);
    function box(n, label) { return '<div class="cxd-box"><div class="cxd-n">' + n + '</div><div class="cxd-l">' + esc(label) + "</div></div>"; }
    return '<div class="cxd-counts" id="cxd-counts">' + box(c.open, "Open (incl. checking / routed)") + box(c.wrong, "Wrong pick / missing") +
      box(c.ship, "Shipping / replacement") + box(c.safety, "Safety / allergen") + box(c.closed, "Closed") + "</div>";
  }
  function barHtml() {
    var c = counts(state.rows);
    function pill(k, label, n) {
      return '<button type="button" data-cxd-scope="' + k + '" class="' + (state.scope === k ? "active" : "") + '">' + esc(label) + " (" + n + ")</button>";
    }
    var cats = optionsWith(CATEGORIES, state.category).map(function (x) { return option(x, x, state.category === x); }).join("");
    return '<div class="cxd-bar">' +
      '<div class="cxd-pills">' + pill("open", "Open", c.open) + pill("all", "All", c.all) + pill("closed", "Closed", c.closed) + "</div>" +
      '<div><label for="cxd-cat">Category</label><select id="cxd-cat" data-cxd-filter="category">' + option("", "Any", !state.category) + cats + "</select></div>" +
      '<div><label for="cxd-q">Search</label><input type="search" id="cxd-q" data-cxd-filter="q" placeholder="Ticket #, order #, or text" value="' + esc(state.q) + '"></div>' +
      '<button type="button" class="ghost sm" id="cxd-refresh">Refresh</button>' +
      '<button type="button" class="sm" id="cxd-add-btn">' + (state.adding ? "Close add ticket" : "Add ticket") + "</button>" +
      "</div>";
  }
  function addHtml() {
    if (!state.adding) return "";
    var d = state.addDraft || {};
    function inp(k, label, ph) {
      return '<div><label>' + esc(label) + '</label><input data-cxd-new="' + k + '" value="' + esc(d[k] || "") + '" placeholder="' + esc(ph || "") + '"></div>';
    }
    var cats = CATEGORIES.map(function (x) { return option(x, x, (d.category || "Quality / other") === x); }).join("");
    var sts = STATUSES.map(function (x) { return option(x, x, (d.status || "Open") === x); }).join("");
    var owns = OWNERS.map(function (x) { return option(x, x, (d.owner || "") === x); }).join("");
    return '<div class="cxd-add" id="cxd-add"><h3>Add ticket</h3><div class="cxd-grid">' +
      inp("ticket_id", "Gorgias ticket #", "e.g. 311587692") +
      inp("order_number", "Order #", "") +
      '<div><label>Category</label><select data-cxd-new="category">' + cats + "</select></div>" +
      '<div><label>Status</label><select data-cxd-new="status">' + sts + "</select></div>" +
      '<div><label>Owner</label><select data-cxd-new="owner">' + option("", "", !d.owner) + owns + "</select></div>" +
      inp("lot", "Lot", "") + inp("sku_or_item", "SKU / item", "") + inp("carrier", "Carrier", "") + inp("tracking", "Tracking", "") +
      '<div class="cxd-wide"><label>Summary</label><textarea data-cxd-new="summary" rows="2">' + esc(d.summary || "") + "</textarea></div>" +
      '<div class="cxd-wide"><label>Ops note</label><textarea data-cxd-new="ops_note" rows="2">' + esc(d.ops_note || "") + "</textarea></div>" +
      '</div><div class="cxd-actions"><button type="button" class="sm" id="cxd-add-save"' + (state.savingNew ? " disabled" : "") + '>Save ticket</button>' +
      '<button type="button" class="ghost sm" id="cxd-add-cancel">Cancel</button>' +
      '<span class="cxd-msg ' + (state.addMsg && state.addMsg.indexOf("Saved") === 0 ? "ok" : "bad") + '" id="cxd-add-msg">' + esc(state.addMsg || "") + "</span></div></div>";
  }
  function rowHtml(r) {
    var id = esc(r.id);
    var sts = optionsWith(STATUSES, r.status).map(function (x) { return option(x, x, r.status === x); }).join("");
    var owns = optionsWith(OWNERS, r.owner).map(function (x) { return option(x, x, (r.owner || "") === x); }).join("");
    var m = state.msgs[r.id];
    var ship = [r.carrier, r.tracking].filter(Boolean).join(" ");
    return '<tr data-cxd-row="' + id + '">' +
      '<td><a href="' + esc(ticketHref(r.ticket_id)) + '" target="_blank" rel="noopener">#' + esc(r.ticket_id) + "</a>" +
        '<span class="cxd-sub">' + esc(shortDay(r.digest_date)) + (r.gorgias_tag ? " · " + esc(r.gorgias_tag) : "") +
        (r.gorgias_replied === true ? " · replied" : r.gorgias_replied === false ? " · no reply yet" : "") + "</span></td>" +
      "<td>" + (r.order_number ? "#" + esc(r.order_number) : '<span class="cxd-sub">no order #</span>') + "</td>" +
      "<td>" + esc(r.category) + "</td>" +
      '<td class="cxd-sum">' + esc(r.summary) +
        (r.sku_or_item ? '<span class="cxd-sub">' + esc(r.sku_or_item) + "</span>" : "") +
        (ship ? '<span class="cxd-sub">' + esc(ship) + "</span>" : "") +
        (r.ship_status ? '<span class="cxd-sub">' + esc(r.ship_status) + "</span>" : "") + "</td>" +
      '<td><select data-cxd-field="status" data-cxd-id="' + id + '">' + sts + "</select></td>" +
      '<td><select data-cxd-field="owner" data-cxd-id="' + id + '">' + option("", "", !r.owner) + owns + "</select></td>" +
      '<td><input data-cxd-field="lot" data-cxd-id="' + id + '" value="' + esc(r.lot || "") + '" style="width:90px"></td>' +
      '<td><textarea data-cxd-field="ops_note" data-cxd-id="' + id + '">' + esc(r.ops_note || "") + "</textarea>" +
        '<span class="cxd-msg ' + (m ? (m.ok ? "ok" : "bad") : "") + '" data-cxd-msg="' + id + '">' + esc(m ? m.text : "") + "</span></td>" +
      "</tr>";
  }
  function tableHtml() {
    if (state.loading) return "<p>Loading...</p>";
    var shown = filterRows(state.rows, state);
    if (!shown.length) return "<p>No tickets match this view.</p>";
    var head = ["Ticket", "Order", "Category", "Summary / item / shipping", "Status", "Owner", "Lot", "Ops note"];
    return '<div class="tblwrap"><table class="sortable cxd-tbl"><thead><tr>' + head.map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("") +
      "</tr></thead><tbody>" + shown.map(rowHtml).join("") + "</tbody></table></div>";
  }
  function viewHtml() {
    return '<div id="cxd-root"><div class="card"><h2>CX Defect Log</h2>' +
      '<p class="muted" style="margin-top:0">Gorgias CX tickets tracked on the ops side: wrong picks, missing items, shipping and replacement issues, and allergen questions. Answer customers in Gorgias, not here. Status, owner, lot, and note save as soon as you change or leave the field.</p>' +
      (state.error ? '<div class="cxd-banner">' + esc(state.error) + "</div>" : "") +
      countsHtml() + barHtml() + addHtml() + '<div id="cxd-table">' + tableHtml() + "</div></div></div>";
  }

  function editingInside() {
    var d = doc();
    var ae = d && d.activeElement;
    var rootEl = $("cxd-root");
    if (!ae || !rootEl || !rootEl.contains(ae)) return false;
    return /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName);
  }
  function paint(force) {
    var host = $("view");
    if (!host || !state.viewOpen) return;
    if (!force && $("cxd-root") && editingInside()) return;
    var q = $("cxd-q");
    if (q) state.q = q.value;
    if (state.adding) state.addDraft = readAdd();
    styleOnce();
    host.innerHTML = viewHtml();
    bind($("cxd-root"));
    try { if (root.lucide && root.lucide.createIcons) root.lucide.createIcons(); } catch (e) {}
  }
  function paintTable() {
    var t = $("cxd-table");
    if (t) t.innerHTML = tableHtml();
    var bar = doc() && doc().querySelector("#cxd-root .cxd-bar");
    if (bar) {
      var pills = bar.querySelectorAll("[data-cxd-scope]");
      for (var i = 0; i < pills.length; i++) pills[i].classList.toggle("active", pills[i].getAttribute("data-cxd-scope") === state.scope);
    }
    var c = $("cxd-counts");
    if (c) c.outerHTML = countsHtml();
  }
  function reload() {
    var token = ++state.token;
    state.loading = true;
    state.error = "";
    paint(true);
    if (!cloudReady()) {
      // Boot starts LOCAL and flips to cloud after sign-in. Try once the session is there.
      var db0 = client();
      if (db0 && db0.auth && db0.auth.getSession) {
        db0.auth.getSession().then(function (s) {
          if (!state.viewOpen || token !== state.token) return;
          if (s && s.data && s.data.session) { finish(db0, token); }
          else { state.loading = false; state.error = "Sign in to load the CX defect log."; paint(); }
        }).catch(function () { state.loading = false; state.error = "Sign in to load the CX defect log."; paint(); });
        return;
      }
    }
    finish(client(), token);
  }
  function finish(db, token) {
    loadRows(db).then(function (pack) {
      if (!state.viewOpen || token !== state.token) return;
      state.loading = false;
      state.rows = pack.rows || [];
      state.error = pack.error || "";
      paint();
    });
  }
  function showMsg(id, ok, text) {
    state.msgs[id] = { ok: ok, text: text };
    var el = doc() && doc().querySelector('[data-cxd-msg="' + id + '"]');
    if (!el) return;
    el.textContent = text;
    el.className = "cxd-msg " + (ok ? "ok" : "bad");
  }
  function pushField(row, field, value) {
    var db = client();
    var id = String(row.id);
    var prev = row[field];
    var next = value === "" && field !== "status" ? null : value;
    if (field === "status" && STATUSES.indexOf(value) < 0) return;
    if ((prev == null ? "" : String(prev)) === (next == null ? "" : String(next))) return;
    row[field] = next;
    if (!db) { row[field] = prev; showMsg(id, false, "Sign in to save."); return; }
    var gen = (state.gen[id] = (state.gen[id] || 0) + 1);
    var patch = {};
    patch[field] = next;
    savePatch(db, row.id, patch).then(function (res) {
      if (res && res.error) throw new Error(res.error.message || "Save failed");
      var got = res && res.data && res.data[0];
      if (!got) throw new Error("Save did not return the row. Refresh and check.");
      if (state.gen[id] === gen) {
        row[field] = got[field];
        row.updated_at = got.updated_at;
      }
      showMsg(id, true, "Saved");
      if (field === "status") paintTable();
    }).catch(function (e) {
      row[field] = prev;
      showMsg(id, false, (e && e.message) || "Save failed");
      var el = doc().querySelector('[data-cxd-field="' + field + '"][data-cxd-id="' + id + '"]');
      if (el) el.value = prev == null ? "" : prev;
    });
  }
  function readAdd() {
    var box = $("cxd-add");
    var d = {};
    if (!box) return state.addDraft || d;
    var els = box.querySelectorAll("[data-cxd-new]");
    for (var i = 0; i < els.length; i++) d[els[i].getAttribute("data-cxd-new")] = els[i].value;
    return d;
  }
  function saveNew() {
    var d = readAdd();
    state.addDraft = d;
    var ticket = String(d.ticket_id || "").trim().replace(/^#/, "");
    var summary = String(d.summary || "").trim();
    if (!ticket) { state.addMsg = "Enter the Gorgias ticket #."; paint(true); return; }
    if (!summary) { state.addMsg = "Enter a short summary."; paint(true); return; }
    for (var i = 0; i < state.rows.length; i++) {
      if (String(state.rows[i].ticket_id) === ticket) { state.addMsg = "Ticket #" + ticket + " is already in the log."; paint(true); return; }
    }
    var db = client();
    if (!db) { state.addMsg = "Sign in to save."; paint(true); return; }
    var now = new Date();
    var today = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
    function v(k) { var x = String(d[k] || "").trim(); return x ? x : null; }
    var row = {
      ticket_id: ticket, digest_date: today, category: d.category || "Quality / other",
      order_number: v("order_number") ? String(d.order_number).trim().replace(/^#/, "") : null,
      lot: v("lot"), sku_or_item: v("sku_or_item"), carrier: v("carrier"), tracking: v("tracking"),
      summary: summary, owner: v("owner"), status: STATUSES.indexOf(d.status) >= 0 ? d.status : "Open",
      ops_note: v("ops_note"), source: "Added in Smackin OS"
    };
    state.savingNew = true;
    insertRow(db, row).then(function (res) {
      state.savingNew = false;
      if (res && res.error) {
        state.addMsg = /duplicate|unique/i.test(res.error.message || "") ? "Ticket #" + ticket + " is already in the log." : (res.error.message || "Save failed");
        paint(true); return;
      }
      var got = res && res.data && res.data[0];
      if (got) state.rows.unshift(got);
      state.adding = false;
      state.addDraft = null;
      state.addMsg = "";
      if (got && isClosed(got)) state.scope = "all";
      paint(true);
    }).catch(function (e) {
      state.savingNew = false;
      state.addMsg = (e && e.message) || "Save failed";
      paint(true);
    });
  }

  function onClick(e) {
    var t = e.target && e.target.closest ? e.target.closest("button") : null;
    if (!t) return;
    if (t.id === "cxd-refresh") { reload(); return; }
    if (t.id === "cxd-add-btn") { state.adding = !state.adding; state.addMsg = ""; if (!state.adding) state.addDraft = null; paint(true); return; }
    if (t.id === "cxd-add-cancel") { state.adding = false; state.addDraft = null; state.addMsg = ""; paint(true); return; }
    if (t.id === "cxd-add-save") { saveNew(); return; }
    var sc = t.getAttribute("data-cxd-scope");
    if (sc) { state.scope = sc; paintTable(); }
  }
  function onChange(e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    if (t.getAttribute("data-cxd-filter") === "category") { state.category = t.value; paintTable(); return; }
    var f = t.getAttribute("data-cxd-field");
    if (!f || t.tagName !== "SELECT") return;
    var row = findRow(t.getAttribute("data-cxd-id"));
    if (row) pushField(row, f, t.value);
  }
  function onBlur(e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    var f = t.getAttribute("data-cxd-field");
    if (!f || t.tagName === "SELECT") return;
    var row = findRow(t.getAttribute("data-cxd-id"));
    if (row) pushField(row, f, String(t.value || "").trim());
  }
  function onInput(e) {
    var t = e.target;
    if (!t || !t.getAttribute || t.getAttribute("data-cxd-filter") !== "q") return;
    state.q = t.value;
    var tb = $("cxd-table");
    if (tb) tb.innerHTML = tableHtml();
  }
  function bind(host) {
    if (!host || host.__cxdOn) return;
    host.__cxdOn = true;
    host.addEventListener("click", onClick);
    host.addEventListener("change", onChange);
    host.addEventListener("focusout", onBlur);
    host.addEventListener("input", onInput);
  }

  function openView(ev) {
    if (ev && ev.preventDefault) { ev.preventDefault(); ev.stopPropagation(); }
    state.viewOpen = true;
    var nav = $("nav");
    if (nav) {
      var items = nav.querySelectorAll(".navitem");
      for (var i = 0; i < items.length; i++) items[i].classList.remove("active");
    }
    var mine = $("cxd-nav");
    if (mine) mine.classList.add("active");
    try {
      var n = $("nav"), b = $("navBackdrop");
      if (n) n.classList.remove("open");
      if (b) b.classList.remove("show");
    } catch (e) {}
    reload();
    markShellTab();
  }

  function ensureNav() {
    var nav = $("nav");
    if (!nav || $("cxd-nav")) return;
    var anchor = $("ens-nav") || $("shs-nav");
    if (!anchor || !anchor.parentNode) return;
    var btn = doc().createElement("button");
    btn.type = "button";
    btn.id = "cxd-nav";
    btn.className = "navitem";
    btn.innerHTML = '<i class="navico" data-lucide="message-square-warning"></i><span>CX Defect Log</span>';
    btn.addEventListener("click", openView);
    if (anchor.nextSibling) anchor.parentNode.insertBefore(btn, anchor.nextSibling);
    else anchor.parentNode.appendChild(btn);
    try { if (root.lucide && root.lucide.createIcons) root.lucide.createIcons(); } catch (e) {}
  }
  // Section tabs: E-commerce > Issues (next to Fulfillment Errors) and Outbound > Ship (next to No-scan labels).
  function ensureShellTab() {
    var shell = $("dept-shell");
    if (!shell || shell.querySelector("[data-cxd-tab]")) return;
    var dept = shell.getAttribute("data-dept");
    var anchor = null;
    if (dept === "ecom") anchor = shell.querySelector('[data-dept-sub="fulfillerr"]');
    else if (dept === "outb") anchor = shell.querySelector('[data-dept-sub="noscan"]');
    if (!anchor || !anchor.parentNode) return;
    var b = doc().createElement("button");
    b.type = "button";
    b.className = anchor.className.replace(/\bactive\b/, "").trim();
    b.setAttribute("role", "tab");
    b.setAttribute("data-cxd-tab", "1");
    b.setAttribute("aria-selected", "false");
    b.innerHTML = '<i class="dsg-ico" data-lucide="message-square-warning" aria-hidden="true"></i><span>CX Defect Log</span>';
    b.addEventListener("click", openView);
    anchor.parentNode.insertBefore(b, anchor.nextSibling);
    try { if (root.lucide && root.lucide.createIcons) root.lucide.createIcons(); } catch (e) {}
    markShellTab();
  }
  function markShellTab() {
    var shell = $("dept-shell");
    if (!shell) return;
    var mine = shell.querySelector("[data-cxd-tab]");
    if (state.viewOpen) {
      var subs = shell.querySelectorAll("[data-dept-sub].active");
      for (var i = 0; i < subs.length; i++) { subs[i].classList.remove("active"); subs[i].setAttribute("aria-selected", "false"); }
      if (mine) { mine.classList.add("active"); mine.setAttribute("aria-selected", "true"); }
    } else if (mine) {
      mine.classList.remove("active");
      mine.setAttribute("aria-selected", "false");
    }
  }
  function watch() {
    ensureNav();
    ensureShellTab();
    var nav = $("nav");
    if (nav && !nav.__cxdObs && typeof MutationObserver === "function") {
      var obs = new MutationObserver(function () { ensureNav(); });
      nav.__cxdObs = obs;
      obs.observe(nav, { childList: true });
    }
    var view = $("view");
    if (view && !view.__cxdViewObs && typeof MutationObserver === "function") {
      var vobs = new MutationObserver(function () { ensureShellTab(); markShellTab(); });
      view.__cxdViewObs = vobs;
      vobs.observe(view, { childList: true });
    }
  }

  if (doc()) {
    doc().addEventListener("click", function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest("#cxd-nav") || t.closest("[data-cxd-tab]")) return;
      var it = t.closest(".navitem") || t.closest("[data-dept-sub]") || t.closest("[data-dept-tool]") || t.closest("[data-dept]");
      if (!it) return;
      if (state.viewOpen) { state.viewOpen = false; markShellTab(); }
    }, true);
    if (doc().readyState === "loading") doc().addEventListener("DOMContentLoaded", watch);
    else watch();
  }
  root.SMK_VIEW_LOCKS = root.SMK_VIEW_LOCKS || [];
  root.SMK_VIEW_LOCKS.push(function () { return state.viewOpen; });

  var api = {
    open: openView, counts: counts, filterRows: filterRows, matches: matches, ticketHref: ticketHref,
    STATUSES: STATUSES, CATEGORIES: CATEGORIES, _state: state
  };
  root.CX_DEFECTS = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
