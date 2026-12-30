/* ============================================================================
   Smackin' OS - Live plant TV board for demand and priority (tv-board.js)
   Read only. Same Make Plan, Order Board, WOS, and ShipStation queue numbers
   the Demand screens already show. New presentation for a floor TV, laptop,
   or tablet. Bookmark index.html?tv=1 or index.html#tv.
   No writes. No new business rules. Background renders held off through
   SMK_VIEW_LOCKS while the board is open.
   ========================================================================== */
(function (root) {
  "use strict";

  var STORE = "smk-tv-board";
  var PANELS = ["priority", "retail", "ecom", "cover"];
  var PANEL_TITLE = {
    priority: "Make now",
    retail: "Retail open POs",
    ecom: "Ecommerce",
    cover: "Finished goods"
  };
  var PACK_LABEL = {
    seed4: "4 oz",
    cashew: "Cashew",
    minibucket: "Mini bucket",
    bucket15: "1.5 oz bucket",
    dt275: "2.75 oz"
  };
  var STALE_MS = 10 * 60 * 1000;
  var POLL_MS = 60 * 1000;
  var DEFAULT_ROTATE = 20;

  var state = {
    open: false,
    panel: 0,
    paused: false,
    settingsOpen: false,
    rotate: DEFAULT_ROTATE,
    panels: PANELS.slice(),
    filter: "all",
    snap: null,
    loadedAt: 0,
    offline: false,
    rotateStarted: 0,
    wake: null,
    signedIn: false,
    dtRows: null,
    sources: { demand: "loading", shipping: "loading", fulfill: "loading", stock: "loading", forecast: "loading", dt: "loading" },
    loadError: ""
  };
  var rotateTimer = null;
  var pollTimer = null;
  var clockTimer = null;
  var progressTimer = null;
  var recoverTimer = null;

  function doc() { return root.document; }
  function $(id) { var d = doc(); return d ? d.getElementById(id) : null; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function num(n) {
    var x = Number(n);
    return x === x ? x : 0;
  }
  function fmt(n) {
    var x = Math.round(num(n));
    try { return x.toLocaleString("en-US"); } catch (e) { return String(x); }
  }
  function fmt1(n) {
    var x = Math.round(num(n) * 10) / 10;
    try { return x.toLocaleString("en-US"); } catch (e) { return String(x); }
  }
  function denverToday(now) {
    if (root.MAKE_PLAN && typeof root.MAKE_PLAN.denverISO === "function") {
      return root.MAKE_PLAN.denverISO(now || new Date());
    }
    if (root.DEMAND && typeof root.DEMAND.denverToday === "function") {
      return root.DEMAND.denverToday(now || new Date());
    }
    try {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit"
      }).format(now || new Date());
    } catch (e) {
      return new Date(now || Date.now()).toISOString().slice(0, 10);
    }
  }
  function addDays(iso, days) {
    var d = new Date(String(iso) + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }
  function weekMonday(today) {
    if (root.MAKE_PLAN && typeof root.MAKE_PLAN.weekMonday === "function") {
      return root.MAKE_PLAN.weekMonday(new Date(today + "T12:00:00Z"));
    }
    var d = new Date(today + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  }
  function parseDue(v) {
    if (v == null || v === "") return "";
    if (root.DEMAND && typeof root.DEMAND.dueISO === "function") {
      var iso = root.DEMAND.dueISO(v);
      if (iso) return iso;
    }
    if (Object.prototype.toString.call(v) === "[object Date]") {
      if (isNaN(v.getTime())) return "";
      return denverToday(v);
    }
    var s = String(v).trim();
    if (!s) return "";
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) return m[1] + "-" + m[2] + "-" + m[3];
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s);
    if (!m) return "";
    var y = +m[3]; if (y < 100) y += 2000;
    return y + "-" + ("0" + m[1]).slice(-2) + "-" + ("0" + m[2]).slice(-2);
  }
  function prettyDay(iso) {
    var p = String(iso || "").split("-");
    if (p.length < 3 || p[0].length !== 4) return String(iso || "");
    return String(parseInt(p[1], 10)) + "/" + String(parseInt(p[2], 10));
  }
  function mtClock(ms) {
    var d = new Date(ms || Date.now());
    try {
      var parts = {};
      new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Denver", hour: "2-digit", minute: "2-digit", hour12: false
      }).formatToParts(d).forEach(function (p) { parts[p.type] = p.value; });
      var hh = parts.hour === "24" ? "00" : parts.hour;
      return hh + ":" + parts.minute + " MT";
    } catch (e) {
      return d.toISOString().slice(11, 16) + " MT";
    }
  }
  function packLabel(pack) { return PACK_LABEL[pack] || pack || ""; }
  function dueBand(due, today) {
    if (!due) return "later";
    if (due <= today) return "hot";
    var weekEnd = addDays(weekMonday(today), 7);
    if (due < weekEnd) return "week";
    return "later";
  }
  function wantTv() {
    try {
      var q = new URLSearchParams(root.location.search || "");
      if (q.get("tv") === "1" || q.get("tv") === "true") return true;
      var h = String(root.location.hash || "").replace(/^#/, "").toLowerCase();
      return h === "tv" || h.indexOf("tv&") === 0 || h.indexOf("tv?") === 0;
    } catch (e) { return false; }
  }
  function readStore() {
    try {
      var raw = root.localStorage && root.localStorage.getItem(STORE);
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }
  function writeStore(cfg) {
    try { if (root.localStorage) root.localStorage.setItem(STORE, JSON.stringify(cfg)); } catch (e) {}
  }
  function parsePanels(raw) {
    var list = String(raw || "").split(",").map(function (s) { return s.trim(); }).filter(function (s) {
      return PANELS.indexOf(s) >= 0;
    });
    return list.length ? list : PANELS.slice();
  }
  function clampRotate(v) {
    var n = parseInt(v, 10);
    if (!isFinite(n)) return DEFAULT_ROTATE;
    if (n < 8) n = 8;
    if (n > 90) n = 90;
    return n;
  }
  function readConfig() {
    var saved = readStore();
    var q = { get: function () { return ""; } };
    try { q = new URLSearchParams(root.location.search || ""); } catch (e) {}
    var hash = String(root.location.hash || "");
    var hq = { get: function () { return ""; } };
    var qi = hash.indexOf("?");
    if (qi >= 0) {
      try { hq = new URLSearchParams(hash.slice(qi + 1)); } catch (e2) {}
    }
    function pick(key) {
      var a = typeof q.get === "function" ? q.get(key) : "";
      var b = typeof hq.get === "function" ? hq.get(key) : "";
      return a || b || "";
    }
    var panels = pick("panels") || (saved.panels && saved.panels.join(",")) || PANELS.join(",");
    var rotate = pick("rotate") || saved.rotate || DEFAULT_ROTATE;
    var filter = pick("filter") || saved.filter || "all";
    if (filter !== "seeds" && filter !== "retail") filter = "all";
    return { panels: parsePanels(panels), rotate: clampRotate(rotate), filter: filter };
  }
  function applyConfig(cfg) {
    state.panels = cfg.panels.slice();
    state.rotate = cfg.rotate;
    state.filter = cfg.filter;
    if (state.panel >= state.panels.length) state.panel = 0;
  }
  function persistAndEncode() {
    var cfg = { panels: state.panels.slice(), rotate: state.rotate, filter: state.filter };
    writeStore(cfg);
    try {
      var u = new URL(root.location.href);
      u.searchParams.set("tv", "1");
      u.searchParams.set("panels", state.panels.join(","));
      u.searchParams.set("rotate", String(state.rotate));
      u.searchParams.set("filter", state.filter);
      u.hash = "tv";
      root.history.replaceState(null, "", u.pathname + u.search + u.hash);
    } catch (e) {}
  }
  function tvHref() {
    var cfg = { panels: state.panels, rotate: state.rotate, filter: state.filter };
    return "index.html?tv=1&panels=" + encodeURIComponent(cfg.panels.join(",")) +
      "&rotate=" + encodeURIComponent(String(cfg.rotate)) +
      "&filter=" + encodeURIComponent(cfg.filter) + "#tv";
  }

  function db() { return root.DB || null; }
  function planApi() { return root.MAKE_PLAN || null; }
  function wosApi() { return root.DEMAND_WOS || null; }

  var sbClient = null;
  function authStore() {
    try {
      if (root.localStorage && root.localStorage.getItem("smk-persist") === "0" && root.sessionStorage) return root.sessionStorage;
    } catch (e) {}
    return root.localStorage || null;
  }
  function sb() {
    if (sbClient) return sbClient;
    var cfg = root.SMACKIN_CONFIG || {};
    if (!root.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return null;
    try {
      sbClient = root.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storage: authStore() || undefined }
      });
    } catch (e) { sbClient = null; }
    return sbClient;
  }
  function readSession() {
    var c = sb();
    if (!c || !c.auth || typeof c.auth.getSession !== "function") return Promise.resolve(null);
    return c.auth.getSession().then(function (r) {
      return r && r.data && r.data.session ? r.data.session : null;
    }).catch(function () { return null; });
  }
  function readFailed(res) {
    if (!res) return true;
    if (res.error) return true;
    return false;
  }
  function denied(res) {
    var err = res && res.error;
    if (!err) return false;
    var code = String(err.status || err.code || err.statusCode || "");
    var msg = String(err.message || err.msg || "").toLowerCase();
    if (code === "401" || code === "403" || code === "42501" || code === "PGRST301") return true;
    return /jwt|permission|not authorized|row-level|401|403/.test(msg);
  }
  function probeTable(table, build) {
    var c = sb();
    if (!c) return Promise.resolve({ status: "fail", rows: null });
    return readSession().then(function (session) {
      state.signedIn = !!session;
      var q = c.from(table);
      q = build ? build(q) : q.select("*");
      return q.then(function (res) {
        if (!readFailed(res)) return { status: "ok", rows: res.data || [], session: session };
        if (denied(res) && !session) return { status: "signin", rows: null, session: session };
        return { status: "fail", rows: null, session: session };
      }).catch(function () {
        return { status: session ? "fail" : "signin", rows: null, session: session };
      });
    });
  }
  function mapDt(rows) {
    return (rows || []).map(function (r) {
      return {
        sku: r.sku || "",
        cases: r.cases == null || r.cases === "" ? null : Number(r.cases),
        units: r.units == null || r.units === "" ? null : Number(r.units),
        status: r.status || "ready_to_ship"
      };
    });
  }
  function probeSources() {
    if (!sb()) {
      if (liveDbReady()) {
        state.sources = { demand: "ok", shipping: "ok", fulfill: "ok", stock: "ok", forecast: "ok", dt: "ok" };
      }
      return Promise.resolve(state.sources);
    }
    return readSession().then(function (session) {
      state.signedIn = !!session;
      if (!session && root.SMACKIN_CONFIG && root.SMACKIN_CONFIG.SUPABASE_URL) {
        state.sources = { demand: "signin", shipping: "signin", fulfill: "signin", stock: "signin", forecast: "signin", dt: "signin" };
        return state.sources;
      }
      return Promise.all([
        probeTable("dollar_tree_finished_goods", function (q) {
          return q.select("sku,cases,units,status").eq("status", "ready_to_ship").limit(2000);
        }),
        readAllDemand(sb()),
        probeTable("shipping_log", function (q) { return q.select("id").limit(1); }),
        probeTable("fulfillment_daily", function (q) { return q.select("id").limit(1); }),
        probeTable("stock", function (q) { return q.select("item_id").limit(1); }),
        probeTable("demand_forecast", function (q) { return q.select("id").limit(1); })
      ]).then(function (out) {
        var dt = out[0];
        state.sources = {
          dt: dt.status,
          demand: out[1].status,
          shipping: out[2].status,
          fulfill: out[3].status,
          stock: out[4].status,
          forecast: out[5].status
        };
        state.dtRows = dt.status === "ok" ? mapDt(dt.rows) : null;
        state.signedIn = !!(session || dt.session);
        if (out[1].status === "ok") state.demandRows = out[1].rows || [];
        else state.demandRows = null;
        return state.sources;
      });
    }).catch(function () {
      state.sources = {
        demand: "fail", shipping: "fail", fulfill: "fail", stock: "fail", forecast: "fail", dt: "fail"
      };
      return state.sources;
    });
  }
  function boardDb(DB) {
    if (!DB) return DB;
    var dt = state.sources.dt === "ok" && state.dtRows ? state.dtRows : (DB.dtFinished ? DB.dtFinished() : []);
    return {
      demandLines: function () {
        var cached = DB.demandLines ? DB.demandLines() : [];
        if (cached && cached.length) return cached;
        if (state.demandRows && state.demandRows.length) return state.demandRows;
        return cached || [];
      },
      demandPoStage: function () { return DB.demandPoStage ? DB.demandPoStage() : []; },
      shippingLog: function () { return DB.shippingLog ? DB.shippingLog() : []; },
      items: function () { return DB.items ? DB.items() : []; },
      stock: function () { return DB.stock ? DB.stock() : []; },
      stockBuild: function () { return DB.stockBuild ? DB.stockBuild() : {}; },
      kvGet: function (k) { return DB.kvGet ? DB.kvGet(k) : null; },
      purchaseOrders: function () { return DB.purchaseOrders ? DB.purchaseOrders() : []; },
      dtFinished: function () { return dt || []; },
      orders: function () { return DB.orders ? DB.orders() : []; },
      forecast: function () { return DB.forecast ? DB.forecast() : []; },
      onHand: function (id) { return DB.onHand ? DB.onHand(id) : 0; },
      fulfillmentDaily: function () { return DB.fulfillmentDaily ? DB.fulfillmentDaily() : []; }
    };
  }
  function srcOf(ctx, key) {
    var sources = (ctx && ctx.sources) || state.sources || {};
    return sources[key] || "ok";
  }
  function blocked(status) { return status === "signin" || status === "fail" || status === "loading"; }
  function liveDbReady() {
    var DB = db();
    if (!DB) return false;
    if (typeof DB.ready === "function" && !DB.ready()) return false;
    return true;
  }
  function liveLoadError() {
    var DB = db();
    if (state.loadError) return state.loadError;
    if (DB && typeof DB.loadError === "function") return DB.loadError() || "";
    return "";
  }
  var PAGE_ROWS = 1000;
  function readAllDemand(client) {
    if (!client) return Promise.resolve({ status: "fail", rows: null });
    var rows = [];
    function page(from) {
      return client.from("demand_lines").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + PAGE_ROWS - 1).then(function (res) {
        if (readFailed(res)) {
          if (denied(res) && !state.signedIn) return { status: "signin", rows: null };
          return { status: "fail", rows: null };
        }
        var part = (res && res.data) || [];
        for (var i = 0; i < part.length; i++) rows.push(part[i]);
        if (part.length < PAGE_ROWS) return { status: "ok", rows: rows };
        if (rows.length >= 20000) return { status: "ok", rows: rows };
        return page(from + part.length);
      }).catch(function () {
        return { status: state.signedIn ? "fail" : "signin", rows: null };
      });
    }
    return page(0);
  }
  function unavailableText(status, signinText) {
    if (status === "signin") return signinText || "sign in to show";
    return "not available";
  }

  function fromDbInput(DB, filter) {
    var MP = planApi();
    if (!MP || typeof MP.fromDb !== "function") return null;
    var plan = MP.fromDb(DB);
    if (filter !== "retail") return plan;
    var sb = [];
    var items = root.SB_ITEMS || [];
    var counts = DB && DB.stockBuild ? DB.stockBuild() : {};
    items.forEach(function (item) {
      var row = counts[item.key] || {};
      var bagsEach = 0;
      var mixed = false;
      if (item.cat === "Target" || item.cat === "Master Case") bagsEach = 72;
      else if (item.cat === "Walmart") bagsEach = item.bagsPer || 12;
      else mixed = true;
      if (mixed && /1\.5/.test(item.name || "")) bagsEach = 0;
      sb.push({
        flavor: mixed ? "" : item.name,
        mixed: mixed,
        targetStaged: item.cat === "Target",
        on_hand: num(row.on_hand),
        bagsEach: mixed ? 0 : bagsEach,
        bags: mixed ? 0 : num(row.on_hand) * bagsEach,
        updated_at: row.updated_at || ""
      });
    });
    var snap = null;
    try {
      var raw = DB && DB.kvGet ? DB.kvGet("demand:open-snapshot") : null;
      if (raw) snap = JSON.parse(raw);
    } catch (e) { snap = null; }
    return MP.build({
      now: new Date(),
      lines: DB && DB.demandLines ? DB.demandLines() : [],
      shipping: [],
      items: DB && DB.items ? DB.items() : [],
      stock: DB && DB.stock ? DB.stock() : [],
      stockBuild: sb,
      stagedPos: DB && DB.demandPoStage ? DB.demandPoStage() : [],
      purchaseOrders: DB && DB.purchaseOrders ? DB.purchaseOrders() : [],
      mapRow: root.ECOM && root.ECOM.mapRow,
      recipe: root.RECIPE_LOOKUP,
      loadSnapshot: snap,
      spsRefresh: snap && (snap.at || (snap.current && snap.current.at)) || "",
      dtFinished: DB && DB.dtFinished ? DB.dtFinished() : [],
      orders: DB && DB.orders ? DB.orders() : []
    });
  }

  function pickupStates(DB, today) {
    var MP = planApi();
    if (!MP || typeof MP.openDemandStates !== "function") return null;
    var staged = 0;
    var counts = DB && DB.stockBuild ? DB.stockBuild() : {};
    (root.SB_ITEMS || []).forEach(function (item) {
      if (item.cat !== "Target") return;
      staged += num((counts[item.key] || {}).on_hand);
    });
    var records = ((DB && DB.orders ? DB.orders() : []) || []).concat((DB && DB.shippingLog ? DB.shippingLog() : []) || []);
    var bookings = typeof MP.bookingsFromOrders === "function" ? MP.bookingsFromOrders(records) : {};
    return MP.openDemandStates(DB && DB.demandLines ? DB.demandLines() : [], {
      today: today,
      stagedCases: staged,
      bookings: bookings,
      stagedPos: DB && DB.demandPoStage ? DB.demandPoStage() : []
    });
  }

  function customersForFlavor(lines, flavor, MP, today) {
    var bags = {};
    (lines || []).forEach(function (line) {
      if (MP && typeof MP.classifyLine === "function" && !MP.classifyLine(line, today).keep) return;
      var f = String(line.flavor || "");
      if (f !== flavor && f.indexOf(": " + flavor) < 0 && flavor.indexOf(f) < 0) return;
      var p = line.partner || "Unknown";
      bags[p] = (bags[p] || 0) + num(line.bags);
    });
    return Object.keys(bags).sort(function (a, b) { return bags[b] - bags[a] || a.localeCompare(b); });
  }

  function retailPos(DB, MP, today, pickup) {
    var groups = {};
    var staged = MP && typeof MP.indexStagedPos === "function"
      ? MP.indexStagedPos(DB && DB.demandPoStage ? DB.demandPoStage() : [])
      : {};
    ((DB && DB.demandLines ? DB.demandLines() : []) || []).forEach(function (line) {
      if (MP && typeof MP.classifyLine === "function" && !MP.classifyLine(line, today).keep) return;
      var po = String(line.po || "");
      if (!po) return;
      var partner = line.partner || "Unknown";
      var key = (MP && MP.indexStagedPos ? (String(partner).trim().toLowerCase() + "\n" + po.trim()) : partner + "|" + po);
      if (staged[key]) return;
      var g = groups[key] || (groups[key] = {
        partner: partner, po: po, bags: 0, cases: 0, lines: 0, due: "", flavors: {}
      });
      g.bags += num(line.bags);
      g.cases += num(line.cases);
      g.lines += 1;
      var due = parseDue(line.due_date);
      if (due && (!g.due || due < g.due)) g.due = due;
      if (line.flavor) g.flavors[line.flavor] = 1;
    });
    var rows = Object.keys(groups).map(function (k) {
      var g = groups[k];
      var st = pickup && pickup.byPo ? pickup.byPo[g.po] : null;
      var band = st && st.state === "past" ? "hot" : dueBand(g.due, today);
      if (g.due && g.due < today && (!st || st.state === "past")) band = "hot";
      return {
        partner: g.partner,
        po: g.po,
        bags: g.bags,
        cases: g.cases,
        lines: g.lines,
        due: g.due,
        flavors: Object.keys(g.flavors).slice(0, 4).join(", "),
        state: st ? st.state : (g.due && g.due < today ? "past" : "open"),
        band: band
      };
    });
    rows.sort(function (a, b) {
      var da = a.due || "9999";
      var db = b.due || "9999";
      if (da !== db) return da < db ? -1 : 1;
      return a.partner.localeCompare(b.partner) || a.po.localeCompare(b.po);
    });
    // Same pin chain as Home. See retail-priority.js.
    var pins = (root && root.RETAIL_PRIORITY) || (typeof globalThis !== "undefined" && globalThis.RETAIL_PRIORITY);
    if (pins && typeof pins.apply === "function") rows = pins.apply(rows, function (r) { return r.po; });
    return rows;
  }

  function ecomPanel(DB, MP, today) {
    var shipping = DB && DB.shippingLog ? DB.shippingLog() : [];
    var ecom = MP && typeof MP.ecomFromShipping === "function"
      ? MP.ecomFromShipping(shipping, root.ECOM && root.ECOM.mapRow)
      : { byFlavor: {}, orders: 0, asOf: "", oz15: 0, unmapped: 0 };
    var tomorrow = addDays(today, 1);
    var dueToday = [];
    var dueTomorrow = [];
    var later = [];
    var undated = [];
    (shipping || []).forEach(function (row) {
      if (String(row.entered_by || "") !== "sync:shipstation") return;
      if (String(row.status || "") !== "awaiting_shipment") return;
      var ship = parseDue(row.ship_date) || String(row.ship_date || "").slice(0, 10);
      var rec = {
        id: row.recipient || row.id || "",
        ship: ship,
        contents: String(row.contents || "").trim()
      };
      if (!ship) undated.push(rec);
      else if (ship < today) dueToday.push(rec);
      else if (ship === today) dueToday.push(rec);
      else if (ship === tomorrow) dueTomorrow.push(rec);
      else later.push(rec);
    });
    var flavors = Object.keys(ecom.byFlavor || {}).map(function (f) {
      return { flavor: f, bags: ecom.byFlavor[f] };
    }).sort(function (a, b) { return b.bags - a.bags || a.flavor.localeCompare(b.flavor); });
    var labels = latestLabels(DB);
    return {
      orders: ecom.orders || 0,
      asOf: ecom.asOf || "",
      oz15: ecom.oz15 || 0,
      unmapped: ecom.unmapped || 0,
      flavors: flavors,
      dueToday: dueToday,
      dueTomorrow: dueTomorrow,
      later: later,
      undated: undated,
      labels: labels
    };
  }

  function latestLabels(DB) {
    var rows = DB && DB.fulfillmentDaily ? DB.fulfillmentDaily() : [];
    var best = null;
    (rows || []).forEach(function (r) {
      if (!r || r.labels_left == null || r.labels_left === "") return;
      if (!best || String(r.fdate || "") > String(best.fdate || "")) best = r;
    });
    if (!best) return null;
    return { date: best.fdate || "", left: num(best.labels_left), processed: best.labels_processed };
  }

  function coverPanel(DB, today) {
    var W = wosApi();
    if (!W) return { mode: "none", rows: [], current: false, note: "Weeks of supply did not load." };
    var forecast = [];
    var items = [];
    var demand = [];
    try { forecast = (DB.forecast && DB.forecast()) || []; } catch (e) { forecast = []; }
    try { items = (DB.items && DB.items()) || []; } catch (e2) { items = []; }
    try { demand = (DB.demandLines && DB.demandLines()) || []; } catch (e3) { demand = []; }
    var series = [];
    try {
      var raw = DB.kvGet ? DB.kvGet("wos:weeks") : null;
      if (raw) series = (JSON.parse(raw) || {}).rows || [];
    } catch (e4) { series = []; }
    var pacing = 0.5;
    try {
      var p = parseFloat(DB.kvGet ? DB.kvGet("wos:pacing") : "");
      if (isFinite(p)) pacing = W.clampPacing ? W.clampPacing(p) : p;
    } catch (e5) {}
    var onHand = function (id) {
      try { return DB.onHand ? DB.onHand(id) : 0; } catch (e6) { return 0; }
    };
    var model = W.build({
      forecast: forecast, items: items, onHand: onHand, demand: demand,
      series: series, pacing: pacing, today: today
    });
    if (model.current) {
      return {
        mode: "wos",
        current: true,
        sourceMonth: model.sourceMonth || "",
        rows: (model.rows || []).filter(function (r) { return r.fresh; }).map(function (r) {
          return {
            flavor: r.flavor,
            size: r.size,
            sku: r.sku,
            onHand: r.onHand,
            wos: r.wos,
            band: r.band,
            short: r.gap != null && r.gap > 0,
            gap: r.gap
          };
        })
      };
    }
    var MP = planApi();
    var plan = MP && DB ? fromDbInput(DB, "all") : null;
    var rows = [];
    ((plan && plan.packs) || []).forEach(function (p) {
      (p.required || []).concat(p.covered || []).forEach(function (r) {
        if (!(r.demand > 0 || r.onHand > 0)) return;
        rows.push({
          flavor: r.flavor,
          size: packLabel(r.pack),
          onHand: r.onHand,
          open: r.demand,
          after: r.onHand - r.demand,
          due: r.earliest || "",
          short: r.toProduce > 0,
          toProduce: r.toProduce,
          band: r.toProduce > 0 ? (dueBand(r.earliest, today) === "hot" ? "red" : "amber") : "green"
        });
      });
    });
    rows.sort(function (a, b) {
      if (a.short !== b.short) return a.short ? -1 : 1;
      return (b.toProduce || 0) - (a.toProduce || 0) || a.flavor.localeCompare(b.flavor);
    });
    return {
      mode: "ops",
      current: false,
      sourceMonth: model.sourceMonth || "",
      note: "Forecast is not current, so weeks of supply stay hidden. Coverage is Make Plan on hand against open demand.",
      rows: rows
    };
  }

  function snapshot(ctx) {
    ctx = ctx || {};
    var DB = boardDb(ctx.DB || db());
    var MP = ctx.MAKE_PLAN || planApi();
    var now = ctx.now || new Date();
    var today = ctx.today || denverToday(now);
    var filter = ctx.filter || "all";
    var sources = ctx.sources || (ctx.MAKE_PLAN ? { demand: "ok", shipping: "ok", fulfill: "ok", stock: "ok", forecast: "ok", dt: "ok" } : state.sources) || {};
    if (!DB || !MP) {
      return { ready: false, loading: true, today: today, kpis: {}, priority: [], retail: [], ecom: {}, cover: { rows: [] }, sources: sources };
    }
    if (!ctx.MAKE_PLAN && !liveDbReady()) {
      return { ready: false, loading: true, today: today, kpis: {}, priority: [], retail: [], ecom: {}, cover: { rows: [] }, sources: sources };
    }
    if (ctx.dtFinished) {
      DB = boardDb(ctx.DB || db());
      DB.dtFinished = function () { return ctx.dtFinished; };
    }
    var plan = fromDbInput(DB, filter);
    var pickup = pickupStates(DB, today);
    var lines = DB.demandLines ? DB.demandLines() : [];
    var census = typeof MP.openCensus === "function" ? MP.openCensus(lines) : { pos: 0, bags: 0, lines: 0 };
    var packs = (plan && plan.packs) || [];
    if (filter === "seeds") packs = packs.filter(function (p) { return p.id === "seed4"; });
    var required = [];
    packs.forEach(function (p) {
      (p.required || []).forEach(function (r) { required.push(r); });
    });
    var covered = [];
    packs.forEach(function (p) {
      (p.covered || []).forEach(function (r) { covered.push(r); });
    });
    var priority = required.map(function (r, i) {
      var due = r.earliest || "";
      var band = r.toProduce <= 0 ? "ok" : dueBand(due, today);
      if (r.kind === "blocked") band = "hot";
      var customers = customersForFlavor(lines, r.flavor, MP, today);
      if (r.ecom > 0 && filter !== "retail") customers = customers.concat(["E-com"]);
      return {
        rank: i + 1,
        flavor: r.flavor,
        pack: r.pack,
        size: packLabel(r.pack),
        title: /2\.75|cashew|bucket|mini/i.test(r.flavor) ? r.flavor : (r.flavor + " " + packLabel(r.pack)),
        bags: r.toProduce,
        cases: r.cases,
        demand: r.demand,
        onHand: r.onHand,
        due: due,
        customers: customers.slice(0, 3).join(", "),
        short: r.toProduce > 0,
        covered: r.toProduce <= 0,
        ready: r.ready,
        kind: r.kind,
        band: r.toProduce <= 0 ? "ok" : band
      };
    });
    if (blocked(sources.dt)) {
      priority.forEach(function (r) {
        if (r.pack !== "dt275" && !/2\.75/.test(r.flavor || "")) return;
        r.unavailable = true;
        r.short = false;
        r.covered = false;
        r.onHand = null;
        r.bags = null;
        r.cases = null;
        r.band = "na";
        r.ready = unavailableText(sources.dt, "2.75 oz: sign in to show");
        r.note = r.ready;
      });
      priority.sort(function (a, b) {
        if (!!a.unavailable !== !!b.unavailable) return a.unavailable ? 1 : -1;
        return (a.rank || 0) - (b.rank || 0);
      });
      priority.forEach(function (r, i) { r.rank = i + 1; });
    }
    if (blocked(sources.stock)) {
      priority.forEach(function (r) {
        if (r.unavailable) return;
        r.unavailable = true;
        r.short = false;
        r.onHand = null;
        r.band = "na";
        r.ready = "not available";
        r.note = "not available";
      });
    }
    var bagsShort = 0;
    if (filter === "seeds" && packs[0]) bagsShort = packs[0].headline.toProduce;
    else if (plan && plan.headline) bagsShort = plan.headline.toProduce;
    var retail = retailPos(DB, MP, today, pickup);
    if (filter === "seeds") {
      retail = retail.filter(function (row) {
        return !/cashew|mini bucket|2\.75/i.test(row.flavors || "");
      });
    }
    var ecom = ecomPanel(DB, MP, today);
    if (blocked(sources.shipping)) {
      ecom.unavailable = true;
      ecom.note = unavailableText(sources.shipping, "Ecommerce: sign in to show");
      ecom.orders = null;
      ecom.dueToday = [];
      ecom.dueTomorrow = [];
      ecom.flavors = [];
    }
    if (blocked(sources.fulfill)) {
      ecom.labels = null;
      ecom.labelsUnavailable = true;
      ecom.labelsNote = unavailableText(sources.fulfill, "Labels remaining: sign in to show");
    }
    var cover = coverPanel(DB, today);
    if (blocked(sources.dt) && cover.rows) {
      cover.rows.forEach(function (r) {
        if (!/2\.75/.test(r.flavor || "") && r.size !== "2.75 oz") return;
        r.unavailable = true;
        r.short = false;
        r.onHand = null;
        r.after = null;
        r.toProduce = null;
        r.band = "na";
        r.note = unavailableText(sources.dt, "2.75 oz: sign in to show");
      });
    }
    if (blocked(sources.stock) && cover.rows) {
      cover.rows.forEach(function (r) {
        r.unavailable = true;
        r.short = false;
        r.onHand = null;
        r.band = "na";
        r.note = "not available";
      });
    }
    if (blocked(sources.demand)) {
      cover.unavailable = true;
      cover.note = unavailableText(sources.demand, "Finished goods: sign in to show");
    }
    if (filter === "seeds" && cover.rows) {
      cover.rows = cover.rows.filter(function (r) {
        return !/^cashew/i.test(r.flavor) && r.flavor !== "Mini Bucket Mixed" && !/2\.75/.test(r.flavor);
      });
    }
    return {
      ready: true,
      today: today,
      week: plan && plan.week,
      filter: filter,
      kpis: {
        openPos: census.pos || 0,
        openBags: census.bags || 0,
        pastDue: pickup && pickup.past ? pickup.past.pos : 0,
        awaiting: pickup && pickup.awaiting ? pickup.awaiting.pos : 0,
        bagsShort: bagsShort,
        flavorsShort: priority.filter(function (r) { return r.short && !r.unavailable; }).length,
        covered: covered.length,
        demandOk: !blocked(sources.demand),
        stockOk: !blocked(sources.stock)
      },
      priority: priority,
      covered: covered,
      retail: retail,
      ecom: ecom,
      cover: cover,
      planNote: plan && plan.headline ? plan.headline : null,
      sources: sources
    };
  }

  function bandClass(band) {
    if (band === "hot" || band === "red") return "tvb-hot";
    if (band === "week" || band === "amber") return "tvb-week";
    if (band === "ok" || band === "green") return "tvb-ok";
    if (band === "na") return "tvb-na";
    return "tvb-later";
  }

  function kpiHtml(snap) {
    var k = snap.kpis || {};
    var stale = isStale();
    var updated = state.loadedAt ? mtClock(state.loadedAt) : "";
    var demandNa = k.demandOk === false;
    var stockNa = k.stockOk === false;
    var demandLoading = !snap.ready || ((snap.sources || {}).demand === "loading");
    var demandText = demandLoading ? "…" : (demandNa ? "n/a" : fmt(k.openPos));
    var pastText = demandLoading ? "…" : (demandNa ? "n/a" : fmt(k.pastDue));
    var shortText = demandLoading ? "…" : (stockNa || demandNa ? "n/a" : fmt(k.bagsShort));
    var demandLabel = demandLoading ? "Open POs · loading" : (demandNa ? "Open POs · not available" : "Open POs");
    var pastLabel = demandLoading ? "Past due · loading" : (demandNa ? "Past due · not available" : "Past due");
    var shortLabel = demandLoading ? "Bags short · loading" : (stockNa || demandNa ? "Bags short · not available" : "Bags short · 4 oz");
    return '<div class="tvb-kpis">' +
      '<div class="tvb-kpi' + (demandNa || demandLoading ? " tvb-na" : "") + '"><div class="tvb-n">' + demandText + '</div><div class="tvb-l">' + demandLabel + "</div></div>" +
      '<div class="tvb-kpi' + (demandNa || demandLoading ? " tvb-na" : (k.pastDue ? " tvb-hot" : "")) + '"><div class="tvb-n">' + pastText + '</div><div class="tvb-l">' + pastLabel + "</div></div>" +
      '<div class="tvb-kpi' + (stockNa || demandNa || demandLoading ? " tvb-na" : (k.bagsShort ? " tvb-week" : " tvb-ok")) + '"><div class="tvb-n">' + shortText + '</div><div class="tvb-l">' + shortLabel + "</div></div>" +
      '<div class="tvb-kpi tvb-updated' + (stale ? " tvb-stale" : "") + '"><div class="tvb-n tvb-clock" id="tvb-clock">' + esc(mtClock()) + '</div>' +
      '<div class="tvb-l" id="tvb-updated">' + (updated ? "Updated " + esc(updated) : "Loading") +
      (stale ? " · STALE" : "") + (state.offline ? " · OFFLINE" : "") + "</div></div></div>";
  }

  function isStale() {
    if (state.offline) return true;
    if (!state.loadedAt) return true;
    return Date.now() - state.loadedAt > STALE_MS;
  }

  function priorityHtml(snap) {
    if (snap.kpis && snap.kpis.demandOk === false) {
      return '<div class="tvb-empty tvb-na">Demand is not available.</div>';
    }
    var rows = snap.priority || [];
    if (!rows.length) {
      return '<div class="tvb-empty tvb-ok">All covered. Nothing to make on this filter.</div>';
    }
    var body = rows.slice(0, 9).map(function (r) {
      if (r.unavailable) {
        return '<div class="tvb-row tvb-na">' +
          '<div class="tvb-rank">' + r.rank + "</div>" +
          '<div class="tvb-main"><div class="tvb-flavor">' + esc(r.title || r.flavor) + "</div>" +
          '<div class="tvb-sub">' + esc(r.note || r.ready || "not available") + "</div></div>" +
          '<div class="tvb-qty"><div class="tvb-qn">n/a</div><div class="tvb-qu">on hand not shown</div></div>' +
          '<div class="tvb-flag">' + esc(r.note || r.ready || "not available") + "</div></div>";
      }
      return '<div class="tvb-row ' + bandClass(r.band) + '">' +
        '<div class="tvb-rank">' + r.rank + "</div>" +
        '<div class="tvb-main"><div class="tvb-flavor">' + esc(r.title || r.flavor) + "</div>" +
        '<div class="tvb-sub">' + esc(r.customers || "No customer") +
        (r.due ? " · due " + esc(prettyDay(r.due)) : " · no due date") +
        " · " + esc(r.ready || "") + "</div></div>" +
        '<div class="tvb-qty"><div class="tvb-qn">' + fmt(r.bags) + '</div><div class="tvb-qu">bags · ' + fmt1(r.cases) + " cs</div></div>" +
        '<div class="tvb-flag">' + (r.short ? "SHORT " + fmt(r.bags) : "COVERED") +
        '<div class="tvb-sub">on hand ' + fmt(r.onHand) + "</div></div></div>";
    }).join("");
    var extra = rows.length > 9 ? '<div class="tvb-more">+' + (rows.length - 9) + " more flavors on Make Plan</div>" : "";
    return '<div class="tvb-list">' + body + extra + "</div>";
  }

  function retailHtml(snap) {
    if (snap.kpis && snap.kpis.demandOk === false) {
      return '<div class="tvb-empty tvb-na">Retail open POs are not available.</div>';
    }
    var rows = snap.retail || [];
    var past = (snap.kpis && snap.kpis.pastDue) || 0;
    var head = '<div class="tvb-banner' + (past ? " tvb-hot" : " tvb-ok") + '">' +
      fmt(past) + " past due PO" + (past === 1 ? "" : "s") +
      " · " + fmt(rows.length) + " open retail POs on this filter</div>";
    if (!rows.length) return head + '<div class="tvb-empty">No open retail POs.</div>';
    var body = rows.slice(0, 8).map(function (r) {
      return '<div class="tvb-row tvb-wide ' + bandClass(r.band) + '">' +
        '<div class="tvb-main"><div class="tvb-flavor">' + esc(r.partner) +
        ' <span class="tvb-size">PO ' + esc(r.po) + "</span></div>" +
        '<div class="tvb-sub">' + esc(r.flavors || "") + " · " + fmt(r.lines) + " lines</div></div>" +
        '<div class="tvb-qty"><div class="tvb-qn">' + fmt(r.bags) + '</div><div class="tvb-qu">bags · ' + fmt1(r.cases) + " cs</div></div>" +
        '<div class="tvb-flag">' + (r.due ? esc(prettyDay(r.due)) : "No date") +
        '<div class="tvb-sub">' + (r.state === "past" ? "PAST DUE" : r.band === "hot" ? "DUE TODAY" : r.band === "week" ? "THIS WEEK" : "OPEN") +
        "</div></div></div>";
    }).join("");
    var extra = rows.length > 8 ? '<div class="tvb-more">+' + (rows.length - 8) + " more POs</div>" : "";
    return head + '<div class="tvb-list">' + body + extra + "</div>";
  }

  function ecomHtml(snap) {
    var e = snap.ecom || {};
    if (e.unavailable) {
      return '<div class="tvb-empty tvb-na">' + esc(e.note || "Ecommerce is not available.") + "</div>";
    }
    var labels = e.labels;
    var labelsText = e.labelsUnavailable ? "n/a" : (labels ? fmt(labels.left) : "n/a");
    var labelsLabel = e.labelsUnavailable ? (e.labelsNote || "Labels remaining · not available") : ("Labels remaining" + (labels && labels.date ? " · " + esc(prettyDay(labels.date)) : ""));
    var kpis = '<div class="tvb-mini">' +
      '<div class="tvb-kpi"><div class="tvb-n">' + fmt(e.orders) + '</div><div class="tvb-l">Unshipped orders</div></div>' +
      '<div class="tvb-kpi' + ((e.dueToday || []).length ? " tvb-hot" : "") + '"><div class="tvb-n">' + fmt((e.dueToday || []).length) + '</div><div class="tvb-l">Due today</div></div>' +
      '<div class="tvb-kpi' + ((e.dueTomorrow || []).length ? " tvb-week" : "") + '"><div class="tvb-n">' + fmt((e.dueTomorrow || []).length) + '</div><div class="tvb-l">Due tomorrow</div></div>' +
      '<div class="tvb-kpi' + (e.labelsUnavailable ? " tvb-na" : "") + '"><div class="tvb-n">' + labelsText + '</div><div class="tvb-l">' + labelsLabel + "</div></div></div>";
    var flavors = (e.flavors || []).slice(0, 10).map(function (r) {
      return '<div class="tvb-row tvb-wide tvb-later"><div class="tvb-main"><div class="tvb-flavor">' + esc(r.flavor) +
        '</div></div><div class="tvb-qty"><div class="tvb-qn">' + fmt(r.bags) + '</div><div class="tvb-qu">bags in queue</div></div></div>';
    }).join("");
    if (!flavors) flavors = '<div class="tvb-empty">No mapped 4 oz bags in the ShipStation awaiting_shipment queue.</div>';
    var note = '<p class="tvb-note">Same ShipStation unshipped queue Make Plan uses. Due today and tomorrow use ship_date on those rows. Labels remaining is the latest Daily Fulfillment count.</p>';
    if (e.oz15) note += '<p class="tvb-note">Queue also has ' + fmt(e.oz15) + " bags of 1.5 oz, not in the 4 oz plan.</p>";
    return kpis + note + '<div class="tvb-list">' + flavors + "</div>";
  }

  function coverHtml(snap) {
    var c = snap.cover || {};
    var rows = c.rows || [];
    var note = c.mode === "wos"
      ? '<p class="tvb-note">Weeks of supply from the current forecast. Red under 2, amber 2 to 4, green over 4.</p>'
      : '<p class="tvb-note">' + esc(c.note || "") + "</p>";
    if (c.unavailable) return '<div class="tvb-empty tvb-na">' + esc(c.note || "Finished goods are not available.") + "</div>";
    if (!rows.length) return note + '<div class="tvb-empty">No finished goods coverage to show.</div>';
    var body = rows.slice(0, 8).map(function (r) {
      if (r.unavailable) {
        return '<div class="tvb-row tvb-wide tvb-na">' +
          '<div class="tvb-main"><div class="tvb-flavor">' + esc(r.flavor) + "</div>" +
          '<div class="tvb-sub">' + esc(r.note || "not available") + "</div></div>" +
          '<div class="tvb-qty"><div class="tvb-qn">n/a</div><div class="tvb-qu">on hand not shown</div></div>' +
          '<div class="tvb-flag">' + esc(r.note || "not available") + "</div></div>";
      }
      if (c.mode === "wos") {
        var w = r.wos == null || !isFinite(r.wos) ? "n/a" : (Math.round(r.wos * 100) / 100).toFixed(2);
        return '<div class="tvb-row tvb-wide ' + bandClass(r.band) + '">' +
          '<div class="tvb-main"><div class="tvb-flavor">' + esc(r.sku || (r.flavor + " " + r.size)) + "</div>" +
          '<div class="tvb-sub">on hand ' + fmt(r.onHand) + (r.short ? " · short " + fmt(r.gap) : "") + "</div></div>" +
          '<div class="tvb-qty"><div class="tvb-qn">' + esc(w) + '</div><div class="tvb-qu">weeks</div></div>' +
          '<div class="tvb-flag">' + (r.band === "red" ? "SHORT" : r.band === "amber" ? "TIGHT" : "COVERED") + "</div></div>";
      }
      return '<div class="tvb-row tvb-wide ' + bandClass(r.band) + '">' +
        '<div class="tvb-main"><div class="tvb-flavor">' + esc(r.flavor) +
        (r.size && String(r.flavor).toLowerCase().indexOf(String(r.size).toLowerCase()) < 0 ? ' <span class="tvb-size">' + esc(r.size) + "</span>" : "") + "</div>" +
        '<div class="tvb-sub">on hand ' + fmt(r.onHand) +
        (r.due ? " · earliest due " + esc(prettyDay(r.due)) : "") + "</div></div>" +
        '<div class="tvb-qty"><div class="tvb-qn">' + fmt(r.open) + '</div><div class="tvb-qu">demand bags</div></div>' +
        '<div class="tvb-flag">' + (r.short ? "SHORT " + fmt(r.toProduce || Math.abs(r.after || 0)) : "COVERED") +
        '<div class="tvb-sub">after orders ' + (r.after == null ? "n/a" : fmt(r.after)) + "</div></div></div>";
    }).join("");
    return note + '<div class="tvb-list">' + body + "</div>";
  }

  function panelHtml(snap, id) {
    if (id === "priority") return priorityHtml(snap);
    if (id === "retail") return retailHtml(snap);
    if (id === "ecom") return ecomHtml(snap);
    return coverHtml(snap);
  }

  function visiblePanels() {
    var list = state.panels.filter(function (id) {
      if (state.filter === "retail" && id === "ecom") return false;
      return true;
    });
    return list.length ? list : ["priority"];
  }

  function shellHtml() {
    var snap = state.snap || { kpis: {}, priority: [], retail: [], ecom: {}, cover: { rows: [] } };
    var panels = visiblePanels();
    if (state.panel >= panels.length) state.panel = 0;
    var id = panels[state.panel] || "priority";
    var dots = panels.map(function (p, i) {
      return '<button type="button" class="tvb-dot' + (i === state.panel ? " on" : "") + '" data-tvb-panel="' + i + '" aria-label="' + esc(PANEL_TITLE[p]) + '"></button>';
    }).join("");
    return '<div id="tv-board" class="tvb" role="application" aria-label="Plant demand TV board">' +
      '<div class="tvb-progress"><div class="tvb-progress-bar" id="tvb-bar"></div></div>' +
      '<div class="tvb-head">' +
      '<div class="tvb-brand">SMACKIN\' <span>PLANT BOARD</span></div>' +
      '<div class="tvb-title">' + esc(PANEL_TITLE[id] || id) +
      (state.filter !== "all" ? ' <span class="tvb-filter">' + esc(state.filter) + "</span>" : "") + "</div>" +
      '<div class="tvb-tools">' +
      '<button type="button" class="tvb-btn" id="tvb-prev" aria-label="Previous panel">&#8249;</button>' +
      '<button type="button" class="tvb-btn" id="tvb-pause">' + (state.paused ? "Play" : "Pause") + "</button>" +
      '<button type="button" class="tvb-btn" id="tvb-next" aria-label="Next panel">&#8250;</button>' +
      '<button type="button" class="tvb-btn tvb-gear" id="tvb-gear">Settings</button>' +
      '<button type="button" class="tvb-btn tvb-exit" id="tvb-exit">Exit</button>' +
      "</div></div>" +
      kpiHtml(snap) +
      (isStale() ? '<div class="tvb-stalebar">' + (state.offline ? "Offline. Showing last load." : "Data is older than 10 minutes.") + " Last update " +
        (state.loadedAt ? esc(mtClock(state.loadedAt)) : "none") + ".</div>" : "") +
      '<section class="tvb-panel" id="tvb-panel" data-panel="' + esc(id) + '">' +
      (snap.ready ? panelHtml(snap, id) : '<div class="tvb-empty">' + (state.loadError || liveLoadError() ? "Live demand is not available." : "Loading live demand...") + "</div>") +
      "</section>" +
      '<footer class="tvb-foot"><div class="tvb-dots">' + dots + "</div>" +
      '<div class="tvb-hint">Tap or arrows to change panel. Same Make Plan and Order Board numbers.</div></footer>' +
      settingsHtml() +
      "</div>";
  }

  function settingsHtml() {
    if (!state.settingsOpen) return "";
    var checks = PANELS.map(function (id) {
      var on = state.panels.indexOf(id) >= 0;
      return '<label class="tvb-check"><input type="checkbox" data-tvb-show="' + id + '"' + (on ? " checked" : "") + "> " +
        esc(PANEL_TITLE[id]) + "</label>";
    }).join("");
    return '<aside class="tvb-drawer" id="tvb-drawer">' +
      "<h2>Board settings</h2>" +
      "<p>Saved on this device and in the link, so any TV can open the same view.</p>" +
      '<div class="tvb-set"><div class="tvb-setl">Panels</div>' + checks + "</div>" +
      '<div class="tvb-set"><label class="tvb-setl" for="tvb-rotate">Rotate every (seconds)</label>' +
      '<input id="tvb-rotate" type="number" min="8" max="90" value="' + state.rotate + '"></div>' +
      '<div class="tvb-set"><label class="tvb-setl" for="tvb-filter">Filter</label>' +
      '<select id="tvb-filter">' +
      '<option value="all"' + (state.filter === "all" ? " selected" : "") + ">All demand</option>" +
      '<option value="seeds"' + (state.filter === "seeds" ? " selected" : "") + ">Only seeds</option>" +
      '<option value="retail"' + (state.filter === "retail" ? " selected" : "") + ">Only retail</option>" +
      "</select></div>" +
      '<p class="tvb-link">TV link<br><input id="tvb-link" readonly value="' + esc(tvHref()) + '"></p>' +
      '<button type="button" class="tvb-btn" id="tvb-copy">Copy TV link</button> ' +
      '<button type="button" class="tvb-btn" id="tvb-close-set">Close</button>' +
      "</aside>";
  }

  function injectStyle() {
    if ($("tvb-style")) return;
    var s = doc().createElement("style");
    s.id = "tvb-style";
    s.textContent = [
      "body.tvboard{background:#05080d;overflow:hidden}",
      "body.tvboard > header,body.tvboard nav#nav,body.tvboard #navBackdrop,body.tvboard #deptbar,body.tvboard #dept-shell,body.tvboard #dept-backbar,body.tvboard #dept-stack,body.tvboard #smk-signout,body.tvboard #smk-auth{display:none!important}",
      "body.tvboard .layout{display:block;max-width:none;margin:0}",
      "body.tvboard main{display:none}",
      "#tv-board{position:fixed;inset:0;z-index:2147482500;background:#070b12;color:#f4f7fb;font-family:Barlow,system-ui,Arial,sans-serif;display:flex;flex-direction:column}",
      ".tvb-progress{height:8px;background:#1a2433;flex:none}",
      ".tvb-progress-bar{height:100%;width:0;background:#f2c61e}",
      ".tvb-head{display:flex;align-items:center;gap:16px;padding:10px 22px 6px;flex:none}",
      ".tvb-brand{font-weight:800;letter-spacing:.08em;font-size:22px;color:#f2c61e}",
      ".tvb-brand span{color:#9fb0c3;font-weight:700;margin-left:8px}",
      ".tvb-title{flex:1;font-size:42px;font-weight:800;line-height:1}",
      ".tvb-filter{font-size:18px;background:#1a2433;padding:4px 10px;border-radius:999px;vertical-align:middle;text-transform:uppercase}",
      ".tvb-tools{display:flex;gap:8px;flex-wrap:wrap}",
      ".tvb-btn{background:#152033;color:#f4f7fb;border:1px solid #31425a;border-radius:10px;padding:10px 14px;font:800 18px Barlow,system-ui,Arial;cursor:pointer}",
      ".tvb-btn:hover{background:#1d2c44}",
      ".tvb-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;padding:8px 22px 10px;flex:none}",
      ".tvb-kpi{background:#101826;border:2px solid #24344c;border-radius:14px;padding:10px 16px}",
      ".tvb-n{font-size:56px;font-weight:800;line-height:1;letter-spacing:-.02em}",
      ".tvb-l{margin-top:4px;font-size:18px;font-weight:700;color:#b7c4d4;text-transform:uppercase;letter-spacing:.04em}",
      ".tvb-clock{font-variant-numeric:tabular-nums}",
      ".tvb-hot .tvb-n,.tvb-row.tvb-hot .tvb-qn,.tvb-banner.tvb-hot{color:#ff5a5f}",
      ".tvb-week .tvb-n,.tvb-row.tvb-week .tvb-qn{color:#f2c61e}",
      ".tvb-ok .tvb-n,.tvb-row.tvb-ok .tvb-qn,.tvb-empty.tvb-ok{color:#3ddc84}",
      ".tvb-na,.tvb-na .tvb-n,.tvb-row.tvb-na,.tvb-row.tvb-na .tvb-qn,.tvb-row.tvb-na .tvb-flag,.tvb-row.tvb-na .tvb-flavor,.tvb-row.tvb-na .tvb-sub,.tvb-empty.tvb-na{color:#8b97a6}",
      ".tvb-row.tvb-na{border-left-color:#4a5562}",
      ".tvb-row.tvb-na .tvb-flag,.tvb-row.tvb-na .tvb-sub{white-space:normal;line-height:1.15}",
      ".tvb-stale .tvb-l,.tvb-stalebar{color:#ffb020}",
      ".tvb-stalebar{margin:0 22px 8px;padding:8px 12px;border-radius:10px;background:#3a2a08;font-weight:800;font-size:20px}",
      ".tvb-panel{flex:1;overflow:auto;padding:4px 22px 8px}",
      ".tvb-list{display:flex;flex-direction:column;gap:8px}",
      ".tvb-row{display:grid;grid-template-columns:64px minmax(0,1.6fr) 220px 200px;gap:12px;align-items:center;background:#101826;border-left:10px solid #31425a;border-radius:12px;padding:10px 14px}",
      ".tvb-row.tvb-wide{grid-template-columns:minmax(0,1.8fr) 220px 260px}",
      ".tvb-main{min-width:0}",
      ".tvb-flavor,.tvb-sub{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".tvb-row.tvb-hot{border-left-color:#ff5a5f}",
      ".tvb-row.tvb-week{border-left-color:#f2c61e}",
      ".tvb-row.tvb-ok{border-left-color:#3ddc84}",
      ".tvb-rank{font-size:40px;font-weight:800;color:#9fb0c3}",
      ".tvb-flavor{font-size:34px;font-weight:800;line-height:1.05}",
      ".tvb-size{font-size:20px;color:#9fb0c3;font-weight:700}",
      ".tvb-sub{font-size:18px;color:#b7c4d4;font-weight:600;margin-top:2px}",
      ".tvb-qn{font-size:40px;font-weight:800;text-align:right;line-height:1}",
      ".tvb-qu{font-size:16px;color:#9fb0c3;text-align:right;font-weight:700}",
      ".tvb-flag{font-size:22px;font-weight:800;text-align:right}",
      ".tvb-empty{font-size:36px;font-weight:800;padding:40px 8px}",
      ".tvb-more,.tvb-note,.tvb-hint{color:#9fb0c3;font-size:16px;font-weight:600}",
      ".tvb-note{margin:0 0 10px}",
      ".tvb-banner{font-size:28px;font-weight:800;margin:0 0 10px}",
      ".tvb-mini{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:10px}",
      ".tvb-foot{display:flex;align-items:center;justify-content:space-between;padding:8px 22px 12px;flex:none}",
      ".tvb-dots{display:flex;gap:8px}",
      ".tvb-dot{width:16px;height:16px;border-radius:50%;border:0;background:#31425a;cursor:pointer}",
      ".tvb-dot.on{background:#f2c61e}",
      ".tvb-drawer{position:absolute;top:0;right:0;width:min(420px,92vw);height:100%;background:#0d1522;border-left:1px solid #31425a;padding:22px;overflow:auto;z-index:2}",
      ".tvb-drawer h2{margin:0 0 8px;font-size:28px}",
      ".tvb-set{margin:16px 0}",
      ".tvb-setl{display:block;font-weight:800;margin-bottom:6px}",
      ".tvb-check{display:block;margin:6px 0;font-size:18px;font-weight:700}",
      ".tvb-drawer input[type=number],.tvb-drawer select,.tvb-drawer input[readonly]{width:100%;padding:10px;border-radius:8px;border:1px solid #31425a;background:#101826;color:#f4f7fb;font:700 18px Barlow,system-ui,Arial}",
      ".tvb-link{font-size:14px;color:#9fb0c3}",
      "#tvb-launch{margin:0 0 12px}",
      "#tvb-launch .tvb-open{font-size:16px;font-weight:800;padding:10px 16px}",
      "@media(max-width:1100px){.tvb-title{font-size:28px}.tvb-n{font-size:36px}.tvb-flavor{font-size:24px}.tvb-qn{font-size:28px}.tvb-row{grid-template-columns:44px minmax(0,1.6fr) 140px 130px}.tvb-row.tvb-wide{grid-template-columns:minmax(0,1.8fr) 140px 160px}.tvb-flag .tvb-sub{display:none}.tvb-kpis,.tvb-mini{grid-template-columns:repeat(2,1fr)}}",
      "@media(max-width:720px){.tvb-head{flex-wrap:wrap}.tvb-row{grid-template-columns:minmax(0,1fr) auto}.tvb-rank{display:none}.tvb-flag,.tvb-qn,.tvb-qu{text-align:left}}"
    ].join("");
    doc().head.appendChild(s);
  }

  function hideAuth() {
    var wall = $("smk-auth");
    if (wall && wall.parentNode) wall.parentNode.removeChild(wall);
    try { doc().body.style.overflow = "hidden"; } catch (e) {}
  }

  function paint() {
    injectStyle();
    hideAuth();
    var host = $("tv-board");
    var html = shellHtml();
    if (host) host.outerHTML = html;
    else doc().body.insertAdjacentHTML("beforeend", html);
    bindBoard();
    startProgress();
  }

  function bindBoard() {
    var prev = $("tvb-prev"), next = $("tvb-next"), pause = $("tvb-pause");
    if (prev) prev.onclick = function (e) { e.stopPropagation(); step(-1); };
    if (next) next.onclick = function (e) { e.stopPropagation(); step(1); };
    if (pause) pause.onclick = function (e) { e.stopPropagation(); togglePause(); };
    var gear = $("tvb-gear");
    if (gear) gear.onclick = function (e) { e.stopPropagation(); state.settingsOpen = !state.settingsOpen; paint(); };
    var exit = $("tvb-exit");
    if (exit) exit.onclick = function (e) { e.stopPropagation(); closeBoard(); };
    var panel = $("tvb-panel");
    if (panel) panel.onclick = function () { if (!state.settingsOpen) step(1); };
    var dots = doc().querySelectorAll("[data-tvb-panel]");
    for (var i = 0; i < dots.length; i++) {
      dots[i].onclick = function (e) {
        e.stopPropagation();
        state.panel = parseInt(this.getAttribute("data-tvb-panel"), 10) || 0;
        state.rotateStarted = Date.now();
        paint();
      };
    }
    if (!state.settingsOpen) return;
    var checks = doc().querySelectorAll("[data-tvb-show]");
    for (var c = 0; c < checks.length; c++) {
      checks[c].onchange = function () {
        var id = this.getAttribute("data-tvb-show");
        var on = this.checked;
        var nextPanels = PANELS.filter(function (p) {
          if (p === id) return on;
          return state.panels.indexOf(p) >= 0;
        });
        if (!nextPanels.length) nextPanels = [id];
        state.panels = nextPanels;
        persistAndEncode();
        refreshSnap();
        paint();
      };
    }
    var rot = $("tvb-rotate");
    if (rot) rot.onchange = function () {
      state.rotate = clampRotate(rot.value);
      persistAndEncode();
      state.rotateStarted = Date.now();
      startRotate();
    };
    var filt = $("tvb-filter");
    if (filt) filt.onchange = function () {
      state.filter = filt.value === "seeds" || filt.value === "retail" ? filt.value : "all";
      persistAndEncode();
      refreshSnap();
      paint();
    };
    var copy = $("tvb-copy");
    if (copy) copy.onclick = function () {
      var link = $("tvb-link");
      var href = root.location.origin + root.location.pathname.replace(/index\.html$/, "") + (link ? link.value : tvHref());
      if (root.navigator.clipboard && root.navigator.clipboard.writeText) {
        root.navigator.clipboard.writeText(href).catch(function () {});
      }
    };
    var close = $("tvb-close-set");
    if (close) close.onclick = function () { state.settingsOpen = false; paint(); };
  }

  function step(dir) {
    var panels = visiblePanels();
    state.panel = (state.panel + dir + panels.length) % panels.length;
    state.rotateStarted = Date.now();
    paint();
  }
  function togglePause() {
    state.paused = !state.paused;
    state.rotateStarted = Date.now();
    paint();
  }

  function startProgress() {
    if (progressTimer) return;
    progressTimer = root.setInterval(function () {
      var bar = $("tvb-bar");
      if (!bar) return;
      if (state.paused || state.settingsOpen) { bar.style.width = "0%"; return; }
      var span = state.rotate * 1000;
      var pct = Math.min(100, ((Date.now() - state.rotateStarted) / span) * 100);
      bar.style.width = pct + "%";
    }, 200);
  }

  function startRotate() {
    if (rotateTimer) root.clearInterval(rotateTimer);
    state.rotateStarted = Date.now();
    rotateTimer = root.setInterval(function () {
      if (!state.open || state.paused || state.settingsOpen) return;
      if (Date.now() - state.rotateStarted >= state.rotate * 1000) step(1);
    }, 250);
  }

  function refreshSnap() {
    try {
      if (!liveDbReady()) {
        state.snap = { ready: false, loading: true, today: denverToday(), kpis: {}, priority: [], retail: [], ecom: {}, cover: { rows: [] }, sources: state.sources };
        return;
      }
      var err = liveLoadError();
      if (err && db() && db().mode === "cloud" && !(db().demandLines && db().demandLines().length) && !(state.demandRows && state.demandRows.length)) {
        state.sources.demand = "fail";
        state.loadError = err;
      }
      state.snap = snapshot({ DB: db(), filter: state.filter });
      if (state.snap && state.snap.ready && !blocked((state.sources || {}).demand)) state.loadedAt = Date.now();
    } catch (e) {
      state.loadError = String(e && e.message || e || "Live demand failed");
      state.snap = { ready: false, loading: false, kpis: {}, priority: [], retail: [], ecom: {}, cover: { rows: [] }, sources: { demand: "fail" } };
    }
  }

  function recover() {
    var DB = db();
    var start = Promise.resolve();
    if (DB && typeof DB.ready === "function" && !DB.ready() && typeof DB.init === "function") {
      start = Promise.resolve(DB.init());
    } else if (!DB) {
      refreshSnap();
      if (state.open) paint();
      if (recoverTimer) root.clearTimeout(recoverTimer);
      recoverTimer = root.setTimeout(recover, 1000);
      return;
    }
    start.then(function () {
      if (DB && typeof DB.refresh === "function" && DB.mode === "cloud") return DB.refresh();
    }).then(function () {
      return probeSources();
    }).then(function () {
      state.offline = root.navigator && root.navigator.onLine === false;
      if (DB && typeof DB.loadError === "function") state.loadError = DB.loadError() || "";
      refreshSnap();
      if (state.open) paint();
    }).catch(function (err) {
      state.offline = true;
      state.loadError = String(err && err.message || err || "Live demand failed");
      state.sources.demand = "fail";
      refreshSnap();
      if (state.open) paint();
      if (recoverTimer) root.clearTimeout(recoverTimer);
      recoverTimer = root.setTimeout(recover, 5000);
    });
  }

  function requestWake() {
    try {
      if (!root.navigator || !root.navigator.wakeLock || !root.navigator.wakeLock.request) return;
      root.navigator.wakeLock.request("screen").then(function (lock) {
        state.wake = lock;
      }).catch(function () {});
    } catch (e) {}
  }
  function releaseWake() {
    try { if (state.wake && state.wake.release) state.wake.release(); } catch (e) {}
    state.wake = null;
  }

  function startTimers() {
    startRotate();
    startProgress();
    if (!pollTimer) pollTimer = root.setInterval(recover, POLL_MS);
    if (!clockTimer) clockTimer = root.setInterval(function () {
      var c = $("tvb-clock");
      if (c) c.textContent = mtClock();
      var u = $("tvb-updated");
      if (u && state.loadedAt) {
        u.textContent = "Updated " + mtClock(state.loadedAt) + (isStale() ? " · STALE" : "") + (state.offline ? " · OFFLINE" : "");
      }
    }, 1000);
  }
  function stopTimers() {
    if (rotateTimer) { root.clearInterval(rotateTimer); rotateTimer = null; }
    if (pollTimer) { root.clearInterval(pollTimer); pollTimer = null; }
    if (clockTimer) { root.clearInterval(clockTimer); clockTimer = null; }
    if (progressTimer) { root.clearInterval(progressTimer); progressTimer = null; }
    if (recoverTimer) { root.clearTimeout(recoverTimer); recoverTimer = null; }
  }

  function openBoard() {
    applyConfig(readConfig());
    state.open = true;
    state.settingsOpen = false;
    persistAndEncode();
    injectStyle();
    hideAuth();
    doc().body.classList.add("tvboard");
    refreshSnap();
    paint();
    startTimers();
    requestWake();
    recover();
    bindAuthReload();
  }
  function bindAuthReload() {
    if (bindAuthReload.done) return;
    var c = sb();
    if (!c || !c.auth || typeof c.auth.onAuthStateChange !== "function") return;
    bindAuthReload.done = true;
    try {
      c.auth.onAuthStateChange(function (evt, session) {
        state.signedIn = !!session;
        if (!state.open) return;
        if (session && (evt === "SIGNED_IN" || evt === "TOKEN_REFRESHED" || evt === "INITIAL_SESSION")) recover();
        else if (!session) {
          state.sources = { demand: "signin", shipping: "signin", fulfill: "signin", stock: "signin", forecast: "signin", dt: "signin" };
          refreshSnap();
          paint();
        }
      });
    } catch (e) {}
  }
  function closeBoard() {
    state.open = false;
    state.settingsOpen = false;
    stopTimers();
    releaseWake();
    var host = $("tv-board");
    if (host && host.parentNode) host.parentNode.removeChild(host);
    doc().body.classList.remove("tvboard");
    try { doc().body.style.overflow = ""; } catch (e) {}
    try {
      var u = new URL(root.location.href);
      u.searchParams.delete("tv");
      u.searchParams.delete("panels");
      u.searchParams.delete("rotate");
      u.searchParams.delete("filter");
      if (String(u.hash || "").indexOf("#tv") === 0) u.hash = "";
      root.history.replaceState(null, "", u.pathname + u.search + u.hash);
    } catch (e2) {}
  }

  function ensureNav() {
    var nav = $("nav");
    if (!nav || $("tvb-nav")) return;
    var btn = doc().createElement("button");
    btn.type = "button";
    btn.id = "tvb-nav";
    btn.className = "navitem";
    btn.innerHTML = '<i class="navico" data-lucide="monitor"></i><span>TV Board</span>';
    btn.addEventListener("click", function () { openBoard(); });
    var demand = nav.querySelector('[onclick*="makeplan"], [onclick*="demandboard"], #dept-nav-homes');
    if (demand && demand.parentNode) demand.parentNode.insertBefore(btn, demand);
    else nav.appendChild(btn);
    try { if (root.lucide && root.lucide.createIcons) root.lucide.createIcons(); } catch (e) {}
  }

  function ensureDemandButton() {
    var view = $("view");
    if (!view) return;
    var shell = $("dept-shell");
    var demand = shell && shell.getAttribute("data-dept") === "demand";
    var family = view.querySelector(".dmd-family");
    if (!demand && !family) return;
    if (view.querySelector("#tvb-launch")) return;
    var bar = doc().createElement("div");
    bar.id = "tvb-launch";
    bar.className = "card";
    bar.innerHTML = '<div class="suprow"><h2 style="flex:1;margin:0">Plant TV Board</h2>' +
      '<button type="button" class="primary tvb-open" id="tvb-open">TV Board</button></div>' +
      '<p class="hint">Full screen live demand and priority for the floor TVs. Same Make Plan, Order Board, past due, ecommerce queue, and finished goods numbers. Bookmark the TV link.</p>';
    if (family && family.parentNode) family.parentNode.insertBefore(bar, family);
    else view.insertBefore(bar, view.firstChild);
    var open = $("tvb-open");
    if (open) open.onclick = function () { openBoard(); };
    if (family && !family.querySelector("[data-tvb-tab]")) {
      var tab = doc().createElement("button");
      tab.type = "button";
      tab.setAttribute("data-tvb-tab", "1");
      tab.textContent = "TV Board";
      tab.onclick = function () { openBoard(); };
      family.appendChild(tab);
    }
    var shellTabs = shell && shell.querySelector("[data-dept-sub]");
    if (shell && demand && !shell.querySelector("[data-tvb-tab]")) {
      var anchor = shell.querySelector('[data-dept-sub="makeplan"]') || shellTabs;
      if (anchor && anchor.parentNode) {
        var b = doc().createElement("button");
        b.type = "button";
        b.className = (anchor.className || "").replace(/\bactive\b/, "").trim();
        b.setAttribute("data-tvb-tab", "1");
        b.innerHTML = "<span>TV Board</span>";
        b.addEventListener("click", function () { openBoard(); });
        anchor.parentNode.insertBefore(b, anchor);
      }
    }
  }

  function watch() {
    ensureNav();
    ensureDemandButton();
    var nav = $("nav");
    if (nav && !nav.__tvbObs && typeof MutationObserver === "function") {
      var obs = new MutationObserver(function () { ensureNav(); });
      nav.__tvbObs = obs;
      obs.observe(nav, { childList: true });
    }
    var view = $("view");
    if (view && !view.__tvbViewObs && typeof MutationObserver === "function") {
      var vobs = new MutationObserver(function () { ensureDemandButton(); });
      view.__tvbViewObs = vobs;
      vobs.observe(view, { childList: true, subtree: true });
    }
    if (state.open) hideAuth();
    var body = doc() && doc().body;
    if (body && !body.__tvbAuthObs && typeof MutationObserver === "function") {
      var aobs = new MutationObserver(function () { if (state.open) hideAuth(); });
      body.__tvbAuthObs = aobs;
      aobs.observe(body, { childList: true });
    }
  }

  function onKey(e) {
    if (!state.open) return;
    if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); step(1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
    else if (e.key === "p" || e.key === "P") togglePause();
    else if (e.key === "Escape") {
      if (state.settingsOpen) { state.settingsOpen = false; paint(); }
      else closeBoard();
    }
  }

  function boot() {
    applyConfig(readConfig());
    watch();
    if (wantTv()) openBoard();
    if (db() && typeof db().onChange === "function") {
      db().onChange(function () {
        if (!state.open) return;
        refreshSnap();
        paint();
      });
    } else {
      var n = 0;
      var iv = root.setInterval(function () {
        if (db() && typeof db().onChange === "function") {
          root.clearInterval(iv);
          db().onChange(function () {
            if (!state.open) return;
            refreshSnap();
            paint();
          });
          if (state.open) recover();
          bindAuthReload();
        } else if (++n > 80) root.clearInterval(iv);
      }, 150);
    }
    bindAuthReload();
  }

  if (doc()) {
    doc().addEventListener("keydown", onKey);
    root.addEventListener("online", function () { state.offline = false; if (state.open) recover(); });
    root.addEventListener("offline", function () { state.offline = true; if (state.open) paint(); });
    doc().addEventListener("visibilitychange", function () {
      if (doc().visibilityState === "visible" && state.open) requestWake();
    });
    root.addEventListener("hashchange", function () {
      if (wantTv() && !state.open) openBoard();
    });
    if (doc().readyState === "loading") doc().addEventListener("DOMContentLoaded", boot);
    else boot();
  }

  root.SMK_VIEW_LOCKS = root.SMK_VIEW_LOCKS || [];
  root.SMK_VIEW_LOCKS.push(function () { return state.open; });

  var api = {
    snapshot: snapshot,
    open: openBoard,
    close: closeBoard,
    wantTv: wantTv,
    readConfig: readConfig,
    dueBand: dueBand,
    denverToday: denverToday,
    _state: state
  };
  root.TV_BOARD = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
