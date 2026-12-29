/* ============================================================================
   Smackin' Inventory — data layer
   One interface, two backends:
     - CLOUD  : Supabase (Postgres + realtime) when config keys are present
     - LOCAL  : browser localStorage fallback (single device) otherwise
   The UI (app.js) only ever calls DB.* and never talks to a backend directly.
   ============================================================================ */
window.DB = (function () {
  "use strict";
  // Supabase reads are GET. Force a network re-read so a confirm after save
  // cannot come back from the browser cache. The service worker also ignores
  // supabase.co. Never cache those responses here either.
  if (!window.__smkNoStoreFetch && typeof window.fetch === "function") {
    const origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      const url = typeof input === "string" ? input : (input && input.url) || "";
      if (String(url).indexOf("supabase.co") >= 0) {
        init = Object.assign({}, init || {}, { cache: "no-store" });
      }
      return origFetch(input, init);
    };
    window.__smkNoStoreFetch = true;
  }
  const KEY = "smackin_inv_app_v1";
  const cfg = window.SMACKIN_CONFIG || {};
  const seed = window.SMACKIN_SEED;
  let mode = "local";
  let sb = null;                  // supabase client
  let cache = { items: [], suppliers: [], stock: [], pos: [], log: [], seasLots: [], orders: [], rdRequests: [], supplierPos: [], orderDocs: [], consumption: [], seedLots: [], stockBuild: {}, shippingLog: [], receivingLog: [], improvements: [], prodDays: [], prodPallets: [], refDocs: [], demandLines: [], demandPoStage: [], dtFinished: [], returnsLog: [], prodOut: [], lineStatus: [], forecast: [], ecomDemand: [], maintenance: [], fulfillmentDaily: [] };
  let subscribers = [];

  function emit() { subscribers.forEach(fn => { try { fn(); } catch (e) {} }); }
  function onChange(fn) { subscribers.push(fn); }
  function toastErr(msg) {
    console.warn(msg);
    try { if (window.UI && typeof window.UI.toast === "function") window.UI.toast(msg); } catch (e) {}
  }
  // Supabase does not throw when a write is rejected. Await this and it throws
  // (and tells the operator) instead of letting the caller toast "Saved".
  async function must(q, label) {
    const r = await q;
    if (r && r.error) {
      const msg = (label || "Save") + " failed: " + (r.error.message || "not saved");
      toastErr(msg);
      throw new Error(msg);
    }
    return r;
  }
  let lastLoadAt = 0;
  let refreshTimer = null;
  let loadGate = null;
  let loadAgain = false;
  let initDone = false;
  let initGate = null;
  let loadError = "";
  function noteLoaded() { lastLoadAt = Date.now(); loadError = ""; }
  function dbReady() { return initDone; }
  async function waitForAuthSession() {
    if (!sb || !sb.auth) return null;
    try {
      if (typeof sb.auth.getSession === "function") {
        const got = await sb.auth.getSession();
        if (got && got.data && got.data.session) return got.data.session;
      }
    } catch (e) {}
    if (typeof sb.auth.onAuthStateChange !== "function") return null;
    return await new Promise(function (resolve) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        resolve(null);
      }, 2000);
      try {
        sb.auth.onAuthStateChange(function (_evt, session) {
          if (settled || !session) return;
          settled = true;
          clearTimeout(timer);
          resolve(session);
        });
      } catch (e2) {
        if (!settled) { settled = true; clearTimeout(timer); resolve(null); }
      }
    });
  }
  function bindAuthReload() {
    if (bindAuthReload.done || !sb || !sb.auth || typeof sb.auth.onAuthStateChange !== "function") return;
    bindAuthReload.done = true;
    try {
      sb.auth.onAuthStateChange(function (evt, session) {
        if (!session) return;
        if (evt === "SIGNED_IN" || evt === "TOKEN_REFRESHED" || evt === "INITIAL_SESSION") scheduleRefresh();
      });
    } catch (e) {}
  }
  async function refreshFromCloud() {
    if (!initDone && initGate) {
      try { await initGate; } catch (e) {}
    }
    if (mode !== "cloud" || !sb) return;
    // A load already in flight may have read before this change committed.
    // Fold into that load so it runs once more, instead of dropping the event.
    if (loadGate) { loadAgain = true; return loadGate; }
    try { await cloud.loadAll(); noteLoaded(); emit(); }
    catch (e) {
      loadError = String(e && e.message || e || "Cloud read failed");
      console.warn("refresh failed", e);
    }
  }
  // One reload for a burst of realtime events. Polling is not used.
  // The timer always forces a reload. The old 1.5s gate dropped events that
  // arrived while a load was running, so an open screen kept the previous cache.
  function scheduleRefresh() {
    if (mode !== "cloud") return;
    if (refreshTimer) return;
    refreshTimer = setTimeout(function () { refreshTimer = null; refreshFromCloud(); }, 600);
  }
  function bindFocusRefresh() {
    if (bindFocusRefresh.done) return;
    bindFocusRefresh.done = true;
    const kick = function () {
      if (document.visibilityState === "hidden") return;
      scheduleRefresh();
    };
    window.addEventListener("focus", kick);
    document.addEventListener("visibilitychange", kick);
  }

  // ---------- derived reads (work the same in both modes) ----------
  function items() { return (cache.items || []).filter(i => String(i.id) !== "DEADSTOCK"); } // hide the dead-stock sentinel from all UI lists
  function suppliers() { return cache.suppliers; }
  function stock() { return cache.stock; }
  function purchaseOrders() { return cache.pos || []; }
  function log() { return cache.log; }
  function seasLots() { return cache.seasLots || []; }
  function seedLots() { return cache.seedLots || []; }
  function stockBuild() { return cache.stockBuild || {}; }
  function shippingLog() { return cache.shippingLog || []; }
  function receivingLog() { return cache.receivingLog || []; }
  function improvements() { return cache.improvements || []; }
  function maintenance() { return cache.maintenance || []; }
  function fulfillmentDaily() { return cache.fulfillmentDaily || []; }
  function demandLines() { return cache.demandLines || []; }
  function dtFinished() { return cache.dtFinished || []; }
  function demandPoStage() { return cache.demandPoStage || []; }
  function stageEditorEmail(email) {
    var who = String(email || "");
    if (!who && window.POLINES && typeof POLINES.currentEmail === "function") who = POLINES.currentEmail();
    return window.POLINES && typeof POLINES.canEdit === "function" && POLINES.canEdit(who);
  }
  function productionOutput() { return cache.prodOut || []; }
  function lineStatus() { return cache.lineStatus || []; }
  function forecast() { return cache.forecast || []; }
  function ecomDemand() { return cache.ecomDemand || []; }
  function returnsLog() { return cache.returnsLog || []; }
  function orders() { return cache.orders || []; }
  function rdRequests() { return cache.rdRequests || []; }
  function supplierPos() { return cache.supplierPos || []; }
  function supplierName(id) { const s = cache.suppliers.find(x => x.id === id); return s ? s.name : id; }
  function itemByCode(code) {
    code = (code || "").trim().toLowerCase();
    if (!code) return null;
    return cache.items.find(i =>
      (i.code || "").toLowerCase() === code ||
      (i.id || "").toLowerCase() === code ||
      (i.name || "").toLowerCase() === code) || null;
  }
  // Stock rows are keyed by items.id (BAG4-S01). Some callers pass the short code
  // (B4-S01). Resolve to whichever key the stock table actually uses.
  function resolveItemId(itemOrId) {
    const id = itemOrId && typeof itemOrId === "object" ? itemOrId.id : itemOrId;
    const code = itemOrId && typeof itemOrId === "object" ? itemOrId.code : null;
    const stockHas = (k) => !!(k && cache.stock.some(r => r.item_id === k));
    if (stockHas(id)) return id;
    if (stockHas(code)) return code;
    const it = (cache.items || []).find(i => i && (i.id === id || i.code === id || (code && (i.id === code || i.code === code))));
    if (it && stockHas(it.id)) return it.id;
    if (it && stockHas(it.code)) return it.code;
    return (it && it.id) || id;
  }
  function onHand(id) {
    const itemId = resolveItemId(id);
    return cache.stock.filter(r => r.item_id === itemId).reduce((s, r) => s + Number(r.qty), 0);
  }
  function atLoc(id, loc) {
    const itemId = resolveItemId(id);
    return cache.stock.filter(r => r.item_id === itemId && r.location === loc).reduce((s, r) => s + Number(r.qty), 0);
  }
  // Hold locations are on the books but not sellable. RETURNS is intentionally
  // not in this set: older count loads parked sellable-looking units there, and
  // this release does not reclassify or move them.
  const HOLD_LOCATIONS = ["RETURNS-HOLD", "QUARANTINE", "QA-HOLD"];
  const ADJUST_SKIP_LOCATIONS = ["RETURNS", "QUARANTINE", "QA-HOLD", "RETURNS-HOLD"];
  const HOLD_LOC_SET = {};
  HOLD_LOCATIONS.forEach(function (l) { HOLD_LOC_SET[l] = 1; });
  const ADJUST_SKIP_SET = {};
  ADJUST_SKIP_LOCATIONS.forEach(function (l) { ADJUST_SKIP_SET[l] = 1; });
  function isHoldLocation(loc) { return !!HOLD_LOC_SET[String(loc || "").toUpperCase()]; }
  function heldOnHand(id) {
    const itemId = resolveItemId(id);
    return cache.stock.filter(r => r.item_id === itemId && isHoldLocation(r.location)).reduce((s, r) => s + Number(r.qty), 0);
  }
  function availableOnHand(id) { return onHand(id) - heldOnHand(id); }
  // Largest location that a total-count correction is allowed to change.
  // Skip locations stay as they are. When every row is skipped, the correction
  // parks in RECEIVING.
  function adjustTargetLocation(rows) {
    const open = (rows || []).filter(r => !ADJUST_SKIP_SET[String(r.location || "").toUpperCase()] && Number(r.qty) !== 0);
    if (!open.length) return "RECEIVING";
    return open.slice().sort((a, b) => Number(b.qty) - Number(a.qty))[0].location;
  }
  // Positive qty lands on the largest lot already at that location so a count
  // does not create a second blank RECEIVING row beside the real lot rows.
  // Negative qty peels those lot rows, largest first.
  function planQtyDelta(itemId, loc, delta) {
    delta = Number(delta) || 0;
    if (!delta) return [];
    const rows = cache.stock.filter(r => r.item_id === itemId && r.location === loc && Number(r.qty) > 0)
      .slice().sort((a, b) => Number(b.qty) - Number(a.qty));
    if (delta > 0) {
      return [{ item_id: itemId, location: loc, delta: delta, lot: rows.length ? (rows[0].lot || null) : null }];
    }
    let left = -delta;
    const out = [];
    rows.forEach(r => {
      if (left <= 0) return;
      const take = Math.min(Number(r.qty), left);
      if (!(take > 0)) return;
      out.push({ item_id: itemId, location: loc, delta: -take, lot: r.lot || null });
      left -= take;
    });
    if (left > 0.0001) out.push({ item_id: itemId, location: loc, delta: -left, lot: rows.length ? (rows[0].lot || null) : null });
    return out;
  }

  // Lot expiration remembered across a local move. Not a quantity.
  const lotExpMemo = {};
  // ---------- LOCAL backend ----------
  const local = {
    loadOrSeed() {
      let raw = null;
      try { raw = localStorage.getItem(KEY); } catch (e) {}
      if (raw) { cache = JSON.parse(raw); if (!cache.pos) cache.pos = []; if (!cache.log) cache.log = []; if (!cache.seasLots) cache.seasLots = []; if (!cache.orders) cache.orders = []; if (!cache.rdRequests) cache.rdRequests = []; if (!cache.supplierPos) cache.supplierPos = []; if (!cache.orderDocs) cache.orderDocs = []; if (!cache.consumption) cache.consumption = []; if (!cache.seedLots) cache.seedLots = []; if (!cache.stockBuild) cache.stockBuild = {}; if (!cache.shippingLog) cache.shippingLog = []; if (!cache.receivingLog) cache.receivingLog = []; if (!cache.improvements) cache.improvements = []; if (!cache.maintenance) cache.maintenance = []; if (!cache.demandPoStage) cache.demandPoStage = []; return; }
      const s = seed.build();
      cache = { items: s.items, suppliers: s.suppliers, stock: s.stock, pos: [], log: [], seasLots: [], orders: [], rdRequests: [], supplierPos: [], orderDocs: [], consumption: [], seedLots: [], stockBuild: {}, shippingLog: [], receivingLog: [], improvements: [], prodDays: [], prodPallets: [], refDocs: [], maintenance: [], demandPoStage: [] };
      this.save();
    },
    save() { try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (e) {} },
    delta(item_id, location, d, lot) {
      lot = lot || null;
      // Local mode copies a raw-material expiration onto a new row of the same
      // lot. Cloud moves are stamped after DB.move. fn_apply_delta only changes
      // qty, so this memo does not change quantities.
      const memoKey = item_id + "\n" + (lot || "");
      let row = cache.stock.find(r => r.item_id === item_id && r.location === location && (r.lot || null) === lot);
      if (row && row.expires_on) lotExpMemo[memoKey] = row.expires_on;
      else if (!lotExpMemo[memoKey]) {
        const sib = cache.stock.find(r => r.item_id === item_id && (r.lot || null) === lot && r.expires_on);
        if (sib) lotExpMemo[memoKey] = sib.expires_on;
      }
      if (!row) {
        row = { item_id, location, qty: 0, lot, expires_on: lotExpMemo[memoKey] || null };
        cache.stock.push(row);
      }
      const prior = Number(row.qty);
      row.qty = prior + d;
      // Same rule as fn_apply_delta (v338): keep a count-correction row that was
      // already negative; delete an empty row or a positive row picked below zero.
      if (row.qty === 0 || (row.qty < 0 && prior >= 0)) cache.stock = cache.stock.filter(r => r !== row);
    },
    addLog(entry) { cache.log.unshift(entry); if (cache.log.length > 500) cache.log.pop(); },
    reset() { try { localStorage.removeItem(KEY); } catch (e) {} this.loadOrSeed(); }
  };

  // ---------- CLOUD backend (Supabase) ----------
  // PostgREST returns at most 1000 rows per request and does not error when
  // .limit() asks for more. Page with a unique trailing sort so a screen that
  // asks for 3000 rows actually receives them. cap null means "the whole table"
  // up to a safety ceiling.
  const PAGE_ROWS = 1000;
  const READ_CEILING = 20000;
  async function readRows(make, cap) {
    const max = cap == null ? READ_CEILING : cap;
    const rows = [];
    let from = 0;
    while (rows.length < max) {
      const size = Math.min(PAGE_ROWS, max - rows.length);
      const res = await make().range(from, from + size - 1);
      if (res && res.error) throw new Error(res.error.message || "Cloud read failed");
      const part = (res && res.data) || [];
      for (let i = 0; i < part.length; i++) rows.push(part[i]);
      if (part.length < size) break;
      from += part.length;
    }
    return { data: rows, error: null };
  }
  // Keyset page so the (ship_date desc, id) index is used. Offset .range()
  // walks the same rows again on every page. "After" a row is an earlier
  // ship_date, or the same ship_date with a greater id.
  function shipLit(v) {
    const s = String(v == null ? "" : v);
    if (/^[0-9A-Za-z-]+$/.test(s)) return s;
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function shipKeysetOr(cursor) {
    const id = shipLit(cursor.id);
    const day = cursor.ship_date;
    if (day == null || day === "") {
      return "and(ship_date.is.null,id.gt." + id + "),ship_date.not.is.null";
    }
    const d = shipLit(day);
    return "ship_date.lt." + d + ",and(ship_date.eq." + d + ",id.gt." + id + ")";
  }
  async function readShippingRecent(cap) {
    const max = cap == null ? 3000 : cap;
    const rows = [];
    let cursor = null;
    while (rows.length < max) {
      const size = Math.min(PAGE_ROWS, max - rows.length);
      let q = sb.from("shipping_log").select("*")
        .order("ship_date", { ascending: false })
        .order("id", { ascending: true })
        .limit(size);
      if (cursor) q = q.or(shipKeysetOr(cursor));
      const res = await q;
      if (res && res.error) throw new Error(res.error.message || "Cloud read failed");
      const part = (res && res.data) || [];
      for (let i = 0; i < part.length; i++) rows.push(part[i]);
      if (part.length < size) break;
      const last = part[part.length - 1];
      if (!last || (cursor && String(last.id) === String(cursor.id) && String(last.ship_date || "") === String(cursor.ship_date || ""))) break;
      cursor = { ship_date: last.ship_date, id: last.id };
    }
    return { data: rows, error: null };
  }
  // Newest shipments fill the archive window. One-off rows (not sync:*) have
  // older ship dates, so a newest-N read drops them once ShipStation rows pass
  // the page size. Always union those rows back in.
  async function loadShippingLog() {
    const recent = await readShippingRecent(3000);
    let manual = [];
    let queue = [];
    try {
      const extra = await readRows(function () {
        return sb.from("shipping_log").select("*").or("entered_by.is.null,entered_by.not.like.sync:*").order("id", { ascending: true });
      }, 2000);
      manual = extra.data || [];
    } catch (e) { manual = []; }
    try {
      const waiting = await readRows(function () {
        return sb.from("shipping_log").select("*").eq("status", "awaiting_shipment").eq("entered_by", "sync:shipstation");
      }, 2000);
      queue = waiting.data || [];
    } catch (e2) { queue = []; }
    const seen = {};
    const rows = [];
    manual.concat(queue).concat(recent.data || []).forEach(function (r) {
      const id = String(r && r.id);
      if (seen[id]) return;
      seen[id] = true;
      rows.push(r);
    });
    return { data: rows, error: null };
  }
  const cloud = {
    // Overlapping loadAll calls used to finish out of order and write an older
    // snapshot over a newer one. One load runs at a time. A change that arrives
    // mid-load sets another pass instead of starting a second race.
    async loadAll() {
      if (loadGate) { loadAgain = true; return loadGate; }
      const self = this;
      loadGate = (async function () {
        let passes = 0;
        try {
          do {
            loadAgain = false;
            await self.loadAllOnce();
            passes++;
          } while (loadAgain && passes < 3);
        } finally {
          const more = loadAgain;
          loadGate = null;
          if (more) scheduleRefresh();
        }
      })();
      return loadGate;
    },
    async loadAllOnce() {
      const [it, su, st, lg, po, pl, sl, od, rd, sp, odc, con, sdl, sbd, slog, rlog, imp, pday, ppal, refd, dmd, rtl] = await Promise.all([
        readRows(function () { return sb.from("items").select("*").order("id", { ascending: true }); }),
        readRows(function () { return sb.from("suppliers").select("*").order("id", { ascending: true }); }),
        readRows(function () { return sb.from("stock").select("*").order("item_id", { ascending: true }).order("location", { ascending: true }).order("lot", { ascending: true }); }),
        readRows(function () { return sb.from("transactions").select("*").order("ts", { ascending: false }).order("id", { ascending: false }); }, 500),
        readRows(function () { return sb.from("purchase_orders").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }); }),
        readRows(function () { return sb.from("po_lines").select("*").order("po_id", { ascending: true }).order("item_id", { ascending: true }); }),
        readRows(function () { return sb.from("seasoning_lots").select("*").order("exp", { ascending: true }).order("id", { ascending: true }); }),
        // Orders feed the Orders board and the Shipping Log paperwork rows.
        // The old limit of 2000 was already short of the live table, and the
        // server was only returning the first 1000.
        readRows(function () { return sb.from("orders").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }); }, 10000),
        readRows(function () { return sb.from("rd_requests").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }); }, 2000),
        readRows(function () { return sb.from("supplier_pos").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }); }, 2000),
        readRows(function () { return sb.from("order_docs").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }); }, 3000),
        readRows(function () { return sb.from("consumption").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }); }, 3000),
        readRows(function () { return sb.from("seed_lots").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }); }, 3000),
        readRows(function () { return sb.from("stock_build").select("*").order("item_key", { ascending: true }); }, 500),
        loadShippingLog(),
        readRows(function () { return sb.from("receiving_log").select("*").order("recv_date", { ascending: false }).order("id", { ascending: false }); }, 3000),
        readRows(function () { return sb.from("improvements").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }); }, 3000),
        readRows(function () { return sb.from("production_days").select("*").order("prod_date", { ascending: false }).order("channel", { ascending: true }); }, 2000),
        readRows(function () { return sb.from("production_pallets").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }); }, 5000),
        readRows(function () { return sb.from("reference_docs").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }); }, 2000),
        readRows(function () { return sb.from("demand_lines").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }); }, 6000),
        readRows(function () { return sb.from("returns_log").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }); }, 5000)
      ]);
      cache.items = it.data || [];
      cache.suppliers = su.data || [];
      cache.stock = (st.data || []).map(r => ({
        item_id: r.item_id, location: r.location, qty: Number(r.qty), lot: r.lot,
        updated_at: r.updated_at || null,
        expires_on: r.expires_on ? String(r.expires_on).slice(0, 10) : null,
        coa_received: coaNorm(r.coa_received),
        coa_note: r.coa_note || "",
        coa_by: r.coa_by || "",
        coa_at: r.coa_at || null,
        coa_released_by: r.coa_released_by || "",
        coa_released_at: r.coa_released_at || null,
        coa_release_note: r.coa_release_note || ""
      }));
      cache.log = (lg.data || []).map(r => ({ t: r.ts, a: r.action, d: r.detail, u: r.operator }));
      cache.seasLots = (sl && sl.data ? sl.data : []).map(r => ({
        id: r.id, flavor_code: r.flavor_code, product: r.product, lot: r.lot,
        manufacturer: r.manufacturer, exp: r.exp, weight: Number(r.weight) || 0,
        location: r.location || "", status: r.status || "Good", received_at: r.received_at,
        lot_status: r.lot_status || "", review_note: r.review_note || ""
      }));
      cache.orders = (od && od.data ? od.data : []).map(r => ({
        id: r.id, customer: r.customer, customer_po: r.customer_po, appointment: r.appointment,
        order_id: r.order_id, stripe_link: r.stripe_link, invoice_date: r.invoice_date,
        ship_date: r.ship_date, tracking: r.tracking, carrier: r.carrier,
        status: r.status || "Open", notes: r.notes, entered_by: r.entered_by, created_at: r.created_at
      }));
      cache.rdRequests = (rd && rd.data ? rd.data : []).map(r => ({
        id: r.id, req_no: r.req_no, req_type: r.req_type, company: r.company,
        contact_name: r.contact_name, contact_email: r.contact_email, items: r.items,
        quantity: r.quantity, needed_by: r.needed_by, purpose: r.purpose,
        requested_by: r.requested_by, status: r.status || "Pending",
        sent_at: r.sent_at, received_at: r.received_at, follow_up: r.follow_up,
        notes: r.notes, created_at: r.created_at
      }));
      cache.supplierPos = (sp && sp.data ? sp.data : []).map(r => ({
        id: r.id, vendor: r.vendor, po_num: r.po_num, po_date: r.po_date, total: r.total,
        item_count: r.item_count, lines: r.lines, file_name: r.file_name, file_url: r.file_url,
        file_path: r.file_path, notes: r.notes, uploaded_by: r.uploaded_by, created_at: r.created_at,
        vendor_addr: r.vendor_addr, vendor_email: r.vendor_email, vendor_phone: r.vendor_phone,
        ship_to: r.ship_to, subtotal: r.subtotal, shipping: r.shipping, tax: r.tax, other: r.other, prepared_by: r.prepared_by
      }));
      cache.orderDocs = (odc && odc.data ? odc.data : []).map(r => ({
        id: r.id, customer: r.customer, po_num: r.po_num, doc_type: r.doc_type, notes: r.notes,
        file_name: r.file_name, file_url: r.file_url, file_path: r.file_path,
        uploaded_by: r.uploaded_by, created_at: r.created_at
      }));
      cache.consumption = (con && con.data ? con.data : []).map(r => ({
        id: r.id, item_code: r.item_code, item_name: r.item_name, qty: Number(r.qty) || 0,
        lot: r.lot, department: r.department, operator: r.operator, created_at: r.created_at
      }));
      cache.seedLots = (sdl && sdl.data ? sdl.data : []).map(r => ({
        id: r.id, seed_code: r.seed_code, product: r.product, lot: r.lot, supplier: r.supplier,
        received_date: r.received_date, weight: Number(r.weight) || 0, status: r.status || "Good", created_at: r.created_at,
        internal_code: r.internal_code || "", packaged_date: r.packaged_date, pallets: Number(r.pallets) || 0, packaging: r.packaging || ""
      }));
      cache.stockBuild = {};
      (sbd && sbd.data ? sbd.data : []).forEach(r => { cache.stockBuild[r.item_key] = { on_hand: Number(r.on_hand) || 0, updated_by: r.updated_by, updated_at: r.updated_at }; });
      cache.shippingLog = (slog && slog.data ? slog.data : []).map(r => ({
        id: r.id, ship_date: r.ship_date, ship_type: r.ship_type, recipient: r.recipient,
        address: r.address, carrier: r.carrier, tracking: r.tracking, requested_by: r.requested_by,
        contents: r.contents, lot: r.lot, status: r.status || "Shipped", cost: Number(r.cost) || 0,
        notes: r.notes, entered_by: r.entered_by, created_at: r.created_at,
        lane: r.lane || "", po_num: r.po_num || "", bol_number: r.bol_number || "",
        pallet_count: r.pallet_count == null || r.pallet_count === "" ? "" : Number(r.pallet_count),
        carton_count: r.carton_count == null || r.carton_count === "" ? "" : Number(r.carton_count),
        weight_lb: r.weight_lb == null || r.weight_lb === "" ? "" : Number(r.weight_lb),
        freight_class: r.freight_class || "", seal_number: r.seal_number || "",
        pickup_date: r.pickup_date || "", hold_log_id: r.hold_log_id || "", qa_hold: !!r.qa_hold
      }));
      cache.receivingLog = (rlog && rlog.data ? rlog.data : []).map(r => ({
        id: r.id, recv_date: r.recv_date, supplier: r.supplier, po_num: r.po_num,
        carrier: r.carrier, tracking: r.tracking, contents: r.contents, lot: r.lot,
        qty_ordered: r.qty_ordered, qty_received: r.qty_received, condition: r.condition || "Good",
        received_by: r.received_by, notes: r.notes, file_name: r.file_name, file_url: r.file_url,
        file_path: r.file_path, entered_by: r.entered_by, created_at: r.created_at,
        item_id: r.item_id || "", seal_number: r.seal_number || "",
        temperature_f: r.temperature_f, allergen_flag: r.allergen_flag,
        chk_trailer_sealed: r.chk_trailer_sealed || "", chk_trailer_clean: r.chk_trailer_clean || "",
        chk_coa_label: r.chk_coa_label || "", chk_approved_supplier: r.chk_approved_supplier || "",
        chk_carrier_sanitation: r.chk_carrier_sanitation || "", chk_material_condition: r.chk_material_condition || "",
        deviation_actions: r.deviation_actions || "",
        checklist: (r.checklist && typeof r.checklist === "object") ? r.checklist : {},
        on_hold: !!r.on_hold,
        expires_on: r.expires_on ? String(r.expires_on).slice(0, 10) : null,
        coa_received: coaNorm(r.coa_received),
        coa_note: r.coa_note || "",
        coa_by: r.coa_by || "",
        coa_at: r.coa_at || null,
        coa_released_by: r.coa_released_by || "",
        coa_released_at: r.coa_released_at || null,
        coa_release_note: r.coa_release_note || ""
      }));
      cache.improvements = (imp && imp.data ? imp.data : []).map(r => ({
        id: r.id, title: r.title, ci_type: r.ci_type, area: r.area, owner: r.owner,
        priority: r.priority || "Medium", status: r.status || "Idea", problem: r.problem,
        impact: r.impact, opened_date: r.opened_date, completed_date: r.completed_date,
        entered_by: r.entered_by, created_at: r.created_at
      }));
      cache.prodDays = (pday && pday.data ? pday.data : []);
      cache.prodPallets = (ppal && ppal.data ? ppal.data : []).map(function (r) {
        const copy = Object.assign({}, r);
        delete copy.updated_at;
        copy.lot = r.lot == null ? "" : String(r.lot);
        copy.best_by = r.best_by ? String(r.best_by).slice(0, 10) : "";
        copy.lot_derived = r.lot_derived === true;
        return copy;
      });
      cache.refDocs = (refd && refd.data ? refd.data : []);
      cache.returnsLog = (rtl && rtl.data ? rtl.data : []).map(r => ({
        id: r.id, channel: r.channel, marketplace: r.marketplace, return_date: r.return_date,
        customer: r.customer, shipment_id: r.shipment_id, ship_address: r.ship_address,
        product: r.product, item_code: r.item_code, flavor: r.flavor, upc: r.upc, add_upc: r.add_upc,
        tracking: r.tracking, qty: Number(r.qty) || 0, is_kit: !!r.is_kit, kit_sku: r.kit_sku,
        reason: r.reason, condition: r.condition, disposition: r.disposition, restocked: !!r.restocked,
        dup_key: r.dup_key, order_ref: r.order_ref, received_by: r.received_by, notes: r.notes, created_at: r.created_at,
        status: r.status || "", inspected_by: r.inspected_by || "", inspected_at: r.inspected_at || "",
        disposed_at: r.disposed_at || "", stock_item_id: r.stock_item_id || "",
        stock_qty: r.stock_qty == null || r.stock_qty === "" ? null : Number(r.stock_qty),
        stock_loc: r.stock_loc || "",
        stock_moves: Array.isArray(r.stock_moves) ? r.stock_moves : null,
        qty_hold: Number(r.qty_hold) || 0, qty_release: Number(r.qty_release) || 0,
        qty_scrap: Number(r.qty_scrap) || 0, qty_other: Number(r.qty_other) || 0
      }));
      try {
        const staged = await readRows(function () { return sb.from("demand_po_stage").select("*").order("partner", { ascending: true }).order("po", { ascending: true }); }, 2000);
        cache.demandPoStage = (staged && staged.data ? staged.data : []).map(r => ({
          partner: r.partner, po: r.po, pickup_date: r.pickup_date ? String(r.pickup_date).slice(0, 10) : "",
          note: r.note || "", updated_at: r.updated_at || "", updated_by: r.updated_by || ""
        }));
      } catch (e) { cache.demandPoStage = cache.demandPoStage || []; }
      cache.demandLines = (dmd && dmd.data ? dmd.data : []).map(r => ({
        id: r.id, batch_id: r.batch_id, batch_label: r.batch_label, source: r.source,
        partner: r.partner, po: r.po, dc: r.dc, flavor: r.flavor, flavor_code: r.flavor_code,
        uom: r.uom, qty: Number(r.qty) || 0, cases: Number(r.cases) || 0, bags: Number(r.bags) || 0,
        unit_price: Number(r.unit_price) || 0, due_date: r.due_date, load: r.load,
        status: r.status || "Open", notes: r.notes, imported_by: r.imported_by, created_at: r.created_at
      }));
      try {
        const dtf = await readRows(function () {
          return sb.from("dollar_tree_finished_goods").select("sku,cases,units,status").eq("status", "ready_to_ship");
        }, 2000);
        cache.dtFinished = (dtf && dtf.data ? dtf.data : []).map(r => ({
          sku: r.sku || "",
          cases: r.cases == null || r.cases === "" ? null : Number(r.cases),
          units: r.units == null || r.units === "" ? null : Number(r.units),
          status: r.status || "ready_to_ship"
        }));
      } catch (e) { cache.dtFinished = []; }
      const lines = pl.data || [];
      cache.pos = (po.data || []).map(p => ({
        id: p.id, supplier: p.supplier, status: p.status, created: p.created_at,
        ordered: p.ordered, expected: p.expected, operator: p.operator,
        lines: lines.filter(x => x.po_id === p.id).map(x => ({ item_id: x.item_id, qty: Number(x.qty), cost: Number(x.cost), received: Number(x.received) }))
      }));
      // production_output loaded separately + resiliently so a missing table never breaks the app shell
      try {
        const pr = await readRows(function () { return sb.from("production_output").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }); }, 6000);
        cache.prodOut = (pr && pr.data ? pr.data : []).map(r => ({
          id: r.id, prod_date: r.prod_date, dept: r.dept, shift: Number(r.shift) || 1,
          flavor: r.flavor || "", bags: Number(r.bags) || 0, cases: Number(r.cases) || 0,
          entered_by: r.entered_by || "", created_at: r.created_at
        }));
      } catch (e) { cache.prodOut = cache.prodOut || []; }
      // line_status (Now Running floor board) loaded separately + resiliently so a missing table never breaks the app shell
      try {
        const lsr = await readRows(function () { return sb.from("line_status").select("*").order("sort", { ascending: true }).order("id", { ascending: true }); });
        cache.lineStatus = (lsr && lsr.data ? lsr.data : []).map(r => ({
          id: r.id, area: r.area || "", machine: r.machine || "", flavor: r.flavor || "",
          size: r.size || "", status: r.status || "idle", sort: Number(r.sort) || 0,
          done: Number(r.done) || 0, goal: Number(r.goal) || 0,
          updated_by: r.updated_by || "", updated_at: r.updated_at
        }));
      } catch (e) { cache.lineStatus = cache.lineStatus || []; }
      // demand_forecast (WIP FORECAST snapshot, compare-only) loaded separately + resiliently so a missing table never breaks the app shell
      try {
        const fc = await readRows(function () { return sb.from("demand_forecast").select("*").order("id", { ascending: true }); });
        cache.forecast = (fc && fc.data ? fc.data : []).map(r => ({
          flavor: r.flavor || "", size: r.size || "", forecast_bags: Number(r.forecast_bags) || 0,
          source_month: r.source_month || "",
          updated_at: r.updated_at || null
        }));
      } catch (e) { cache.forecast = cache.forecast || []; }
      // ecom_demand (ShipStation e-com bags-needed-per-flavor snapshot) loaded separately + resiliently
      // so a missing table never breaks the app shell (same pattern as demand_forecast above).
      try {
        const ecd = await readRows(function () { return sb.from("ecom_demand").select("*").order("id", { ascending: true }); });
        cache.ecomDemand = (ecd && ecd.data ? ecd.data : []).map(r => ({
          id: r.id, flavor: r.flavor || "", size: r.size || "", bags: Number(r.bags) || 0,
          period_days: Number(r.period_days) || 0, avg_day: Number(r.avg_day) || 0,
          source_label: r.source_label || "", updated_at: r.updated_at
        }));
      } catch (e) { cache.ecomDemand = cache.ecomDemand || []; }
      // kv_status: generic cloud key/value used for production-order stages ("po:<num>") and
      // short-dated dispositions ("sd:<id>"), so those sync to every screen. Resilient: a missing
      // table just leaves the app on localStorage until the table is created (one-time SQL).
      try {
        const kvr = await readRows(function () { return sb.from("kv_status").select("*").order("key", { ascending: true }); }, 5000);
        if (kvr && kvr.error) throw kvr.error;    // table missing -> stay on localStorage
        cache.kv = {}; (kvr && kvr.data ? kvr.data : []).forEach(r => { cache.kv[r.key] = r.value; });
        cache.kvCloud = true;
      } catch (e) { cache.kv = cache.kv || {}; cache.kvCloud = false; }
      // production_orders: new POs Allen creates in-app (flexible JSON blob). Resilient: falls back to
      // localStorage until the table exists. Merged with the imported PROD_ORDERS seed on the board.
      try {
        const por = await readRows(function () { return sb.from("production_orders").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }); }, 2000);
        if (por && por.error) throw por.error;
        cache.prodOrders = (por && por.data ? por.data : []).map(r => r.data || r);
        cache.poCloud = true;
      } catch (e) {
        cache.poCloud = false;
        try { cache.prodOrders = JSON.parse(localStorage.getItem("prodorders-custom") || "[]"); } catch (_) { cache.prodOrders = []; }
      }
      // quality_logs: CCP monitoring records (allergen changeover, label check, metal detector). Flexible JSON,
      // resilient with localStorage fallback until the table is created.
      try {
        const qlr = await readRows(function () { return sb.from("quality_logs").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }); }, 3000);
        if (qlr && qlr.error) throw qlr.error;
        cache.qualityLogs = (qlr && qlr.data ? qlr.data : []).map(r => r.data || r);
      } catch (e) {
        try { cache.qualityLogs = JSON.parse(localStorage.getItem("quality-logs") || "[]"); } catch (_) { cache.qualityLogs = []; }
      }
      // sku_catalog: curated overlay for the SKU Lookup (image + Spanish contents/notes per SKU),
      // plus brand-new SKUs not in the built-in list. Resilient: falls back to localStorage.
      try {
        const scr = await readRows(function () { return sb.from("sku_catalog").select("*").order("sku", { ascending: true }); });
        if (scr && scr.error) throw scr.error;
        cache.skuCatalog = {}; (scr && scr.data ? scr.data : []).forEach(r => { cache.skuCatalog[String(r.sku).toUpperCase()] = r; });
      } catch (e) {
        try { cache.skuCatalog = JSON.parse(localStorage.getItem("sku-catalog") || "{}"); } catch (_) { cache.skuCatalog = {}; }
      }
      // maintenance_items (Maintenance request + project tracker) loaded separately + resiliently
      // so a missing table never breaks the app shell (same pattern as demand_forecast above).
      try {
        const mnt = await readRows(function () { return sb.from("maintenance_items").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }); }, 3000);
        cache.maintenance = (mnt && mnt.data ? mnt.data : []).map(r => ({
          id: r.id, title: r.title, mtype: r.mtype, area: r.area, priority: r.priority || "Medium",
          status: r.status || "Requested", assignee: r.assignee, waiting_on: r.waiting_on,
          problem: r.problem, notes: r.notes, opened_date: r.opened_date, target_date: r.target_date,
          completed_date: r.completed_date, requested_by: r.requested_by, entered_by: r.entered_by,
          created_at: r.created_at
        }));
      } catch (e) { cache.maintenance = cache.maintenance || []; }
      // fulfillment_daily (Daily Fulfillment tracker: e-com labels/person + Amazon FBA units->bags + notes)
      // loaded separately + resiliently so a missing table never breaks the app shell.
      try {
        const fd = await readRows(function () { return sb.from("fulfillment_daily").select("*").order("fdate", { ascending: false }).order("id", { ascending: false }); }, 400);
        cache.fulfillmentDaily = (fd && fd.data ? fd.data : []).map(r => ({
          id: r.id, fdate: r.fdate,
          ecom_labels: typeof r.ecom_labels === "string" ? JSON.parse(r.ecom_labels || "[]") : (r.ecom_labels || []),
          amazon: typeof r.amazon === "string" ? JSON.parse(r.amazon || "[]") : (r.amazon || []),
          ecom_total: Number(r.ecom_total) || 0, amazon_units: Number(r.amazon_units) || 0, amazon_bags: Number(r.amazon_bags) || 0,
          notes: r.notes || "", entered_by: r.entered_by || "", created_at: r.created_at,
          // Nullable report columns. Absent until the migration is applied; select * simply omits them.
          labels_start: fdNum(r.labels_start), labels_received: fdNum(r.labels_received),
          labels_processed: fdNum(r.labels_processed), labels_left: fdNum(r.labels_left),
          employees: fdNum(r.employees), in_building_count: fdNum(r.in_building_count),
          pallets: fdJson(r.pallets), calendar_pending: fdJson(r.calendar_pending),
          pending_batches: fdJson(r.pending_batches)
        }));
      } catch (e) { cache.fulfillmentDaily = cache.fulfillmentDaily || []; }
      noteLoaded();
    },
    // One-time bootstrap: load the item master + opening stock into an empty cloud DB.
    async seedAll() {
      const s = seed.build();
      const chunk = (arr, n) => { const o = []; for (let i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; };
      if (s.suppliers && s.suppliers.length) await must(sb.from("suppliers").insert(s.suppliers), "suppliers");
      for (const c of chunk(s.items, 100)) await must(sb.from("items").insert(c), "items");
      const stockRows = s.stock.map(r => ({ item_id: r.item_id, location: r.location, lot: r.lot || "", qty: r.qty }));
      for (const c of chunk(stockRows, 100)) await must(sb.from("stock").insert(c), "stock");
    },
    async delta(item_id, location, d, lot) {
      // atomic per-row upsert via Postgres function fn_apply_delta (see schema.sql)
      if (!Number(d)) return;
      await must(sb.rpc("fn_apply_delta", { p_item: item_id, p_loc: location, p_delta: d, p_lot: lot || null }), "Stock");
    },
    async addLog(entry) {
      // Audit row. A failed log must not undo a stock write or invite a second adjust.
      const r = await sb.from("transactions").insert({ action: entry.a, detail: entry.d, operator: entry.u });
      if (r && r.error) console.warn("audit log failed:", r.error.message || r.error);
    },
    subscribeRealtime() {
      // One channel, debounced full reload. transactions used to be the only
      // broadcast; screens whose write did not also insert a log stayed stale.
      const tables = ["stock", "transactions", "orders", "demand_lines", "demand_po_stage", "receiving_log", "shipping_log", "production_output", "line_status", "ecom_demand", "supplier_pos", "purchase_orders", "po_lines", "seasoning_lots", "seed_lots", "improvements", "maintenance_items", "quality_logs", "production_orders", "kv_status", "fulfillment_daily", "returns_log", "items", "production_days", "production_pallets", "consumption", "order_docs", "rd_requests", "stock_build", "sku_catalog"];
      let ch = sb.channel("inv");
      tables.forEach(function (t) {
        ch = ch.on("postgres_changes", { event: "*", schema: "public", table: t }, function () { scheduleRefresh(); });
      });
      ch.subscribe();
    }
  };

  // ---------- public transaction API ----------
  // Each tx applies one or more stock deltas, writes an audit log row, refreshes, emits.
  async function applyDeltas(deltas, logEntry) {
    if (mode === "cloud") {
      for (const d of deltas) await cloud.delta(d.item_id, d.location, d.delta, d.lot);
      await cloud.addLog(logEntry);
      await cloud.loadAll();
    } else {
      deltas.forEach(d => local.delta(d.item_id, d.location, d.delta, d.lot));
      local.addLog(logEntry);
      local.save();
    }
    emit();
  }

  function fmt(n) { return (Math.round(n * 100) / 100).toLocaleString(); }

  // meta: { supplier, invoice, category, pallets, condition, status }
  async function receive(item, qty, lot, op, meta) {
    meta = meta || {};
    const itemId = resolveItemId(item);
    const loc = meta.condition === "Quarantine" ? "QUARANTINE" : (meta.location || "RECEIVING");
    const parts = [];
    if (meta.supplier) parts.push("from " + meta.supplier);
    if (meta.invoice) parts.push("inv " + meta.invoice);
    if (meta.pallets) parts.push(meta.pallets + " pal");
    if (lot) parts.push("lot " + lot);
    if (meta.condition && meta.condition !== "Good") parts.push("[" + meta.condition + "]");
    if (meta.status && meta.status !== "Received") parts.push(meta.status);
    const extra = parts.length ? " (" + parts.join(", ") + ")" : "";
    await applyDeltas(
      [{ item_id: itemId, location: loc, delta: qty, lot: lot || null }],
      { a: "Receive", d: fmt(qty) + " " + item.unit + " " + item.flavor + extra + " -> " + loc, u: op, t: new Date().toISOString() }
    );
    return { ok: true, location: loc };
  }
  async function move(item, from, to, qty, op) {
    const itemId = resolveItemId(item);
    const avail = atLoc(itemId, from);
    const mv = Math.min(qty, avail);
    if (mv <= 0) return { ok: false, msg: "Nothing at " + from };
    const take = planQtyDelta(itemId, from, -mv);
    const deltas = [];
    take.forEach(d => {
      deltas.push(d);
      deltas.push({ item_id: itemId, location: to, delta: -d.delta, lot: d.lot });
    });
    await applyDeltas(
      deltas,
      { a: (from === "RECEIVING" ? "Put-Away" : "Move"), d: fmt(mv) + " " + item.unit + " " + item.flavor + " " + from + " -> " + to, u: op, t: new Date().toISOString() }
    );
    return { ok: true };
  }
  const _lastAdjust = {};
  async function adjust(item, loc, newQty, op) {
    // Dedupe double-submits (double-click or a re-render re-firing the save). These were double-applying
    // the delta and corrupting counts (e.g. a 20,800->1,500 count fired twice drove the row negative and
    // wiped it). Skip an identical item+location+newQty adjust within 1.5s.
    const itemId = resolveItemId(item);
    const _k = (window.RECVMATCH && typeof RECVMATCH.adjustDedupeKey === "function")
      ? RECVMATCH.adjustDedupeKey(itemId, loc, newQty)
      : (String(itemId) + "|" + loc + "|" + newQty), _now = Date.now();
    if (_lastAdjust[_k] && _now - _lastAdjust[_k] < 1500) return { ok: true, deduped: true };
    _lastAdjust[_k] = _now;
    const cur = atLoc(itemId, loc);
    const deltas = planQtyDelta(itemId, loc, Number(newQty) - cur);
    if (!deltas.length) return { ok: true, unchanged: true };
    await applyDeltas(
      deltas,
      { a: "Count/Adjust", d: item.flavor + " @ " + loc + ": " + fmt(cur) + " -> " + fmt(newQty), u: op, t: new Date().toISOString() }
    );
    return { ok: true };
  }
  // Set an item's TOTAL on-hand. The correction never targets RETURNS, QUARANTINE,
  // QA-HOLD, or RETURNS-HOLD. It lands on the largest other location, or on
  // RECEIVING when every existing row is in a skipped location.
  // Units already sitting in RETURNS (count-load contamination, including the
  // Cheddar Jalapeno / Original / BBQ pile) are not moved by this function.
  // Adriana confirms any RETURNS cleanup separately.
  async function adjustTotal(item, newTotal, op) {
    newTotal = Number(newTotal);
    const itemId = resolveItemId(item);
    const rows = cache.stock.filter(r => r.item_id === itemId);
    const cur = rows.reduce((s, r) => s + Number(r.qty), 0);
    if (newTotal === cur) return { ok: true, unchanged: true, location: adjustTargetLocation(rows) };
    const loc = adjustTargetLocation(rows);
    const primaryCur = rows.filter(r => r.location === loc).reduce((s, r) => s + Number(r.qty), 0);
    const others = cur - primaryCur;
    const next = newTotal - others;
    if (next < -0.0001) {
      return {
        ok: false,
        location: loc,
        blocked: true,
        msg: "Count is below the qty already in RETURNS or a hold location. Those locations were not changed."
      };
    }
    await adjust(item, loc, Math.max(next, 0), op);
    return { ok: true, location: loc };
  }
  // ---------- Recipe engine (Allen's Manufacturing doc: Recipes + Codes tabs) ----------
  // Real per-flavor seasoning consumption. seas_lbs = lbs per 100-lb seed batch.
  // 100 lb seed => ~400 bags 4oz OR ~1067 bags 1.5oz. The old flat 0.0035 lb/bag under-counted
  // seasoning ~4-5x (e.g. BBQ real = 6.5/400 = 0.01625 lb/bag), a key cause of surprise stockouts.
  const SEAS_LB_PER_BAG_FALLBACK = 0.0165;   // ~recipe average, used only when a flavor has no recipe
  function recipeFor(flavorName) { return (typeof window !== "undefined" && window.RECIPE_LOOKUP) ? window.RECIPE_LOOKUP(flavorName) : null; }
  function bagsPerBatch(size) { return (String(size).indexOf("1.5") >= 0) ? 1067 : 400; }
  function seasLbPerBag(flavorName, size) {
    const r = recipeFor(flavorName);
    if (r && r.seas_lbs) return r.seas_lbs / bagsPerBatch(size);
    return SEAS_LB_PER_BAG_FALLBACK;
  }
  const _flNorm = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  // Same Open set as the Demand board. Blank status counts as Open.
  // Ack and ASN stay Open. Complete, Shipped, and Test do not.
  // Invoice Accepted stays Open until the Order document itself is Complete.
  // Production build need is stricter (it drops ASN and invoice stages) and is not used here.
  function demandLineIsOpen(d) {
    return String((d && d.status) || "Open") === "Open";
  }
  // Open SPS demand bags for a flavor (wholesale backlog for Purchasing reorder).
  function flavorDemandBags(flavorName) {
    const k = _flNorm(flavorName); let t = 0;
    (cache.demandLines || []).forEach(d => {
      if (!demandLineIsOpen(d) || _flNorm(d.flavor) !== k) return;
      t += Number(d.bags) || 0;
    });
    return t;
  }
  // E-com bags for a flavor from the ShipStation snapshot: period total, and a real weekly rate (avg_day*7).
  function ecomBagsFor(flavorName) {
    const k = _flNorm(flavorName); let t = 0;
    (cache.ecomDemand || []).forEach(r => { if (_flNorm(r.flavor) === k) t += Number(r.bags) || 0; });
    return t;
  }
  function ecomWeeklyBags(flavorName) {
    const k = _flNorm(flavorName); let t = 0;
    (cache.ecomDemand || []).forEach(r => { if (_flNorm(r.flavor) === k) t += (Number(r.avg_day) || 0) * 7; });
    return Math.round(t);
  }
  // UNIFIED per-flavor demand: SPS Target + SPS Exclude-Target (both in demandLines) + ShipStation e-com.
  // Weekly-rate basis for reorder math: e-com weekly rate + SPS open backlog (treated as ~current week).
  function unifiedWeeklyBags(flavorName) { return flavorDemandBags(flavorName) + ecomWeeklyBags(flavorName); }
  function unifiedDemand(flavorName) {
    const sps = flavorDemandBags(flavorName), ecomWk = ecomWeeklyBags(flavorName);
    return { sps: sps, ecomWeekly: ecomWk, ecomPeriod: ecomBagsFor(flavorName), weekly: sps + ecomWk };
  }
  // Recommended seasoning reorder point (lbs) = cover (lead+safety) weeks at unified weekly demand.
  function recommendedSeasReorder(flavorName, size, weeklyBags, leadWeeks, safetyWeeks) {
    leadWeeks = leadWeeks == null ? 5 : leadWeeks; safetyWeeks = safetyWeeks == null ? 2 : safetyWeeks;
    const perBag = seasLbPerBag(flavorName, size || "4oz");
    const wk = weeklyBags != null ? weeklyBags : unifiedWeeklyBags(flavorName);
    return Math.ceil(wk * perBag * (leadWeeks + safetyWeeks));
  }
  // Produce finished 4oz bags: +bags, consume 1 film (4oz) impression/bag + seasoning.
  async function produce(flavorCode, qty, loc, op) {
    const bagItem = itemByCode("B4-" + flavorCode) || cache.items.find(i => i.id === "BAG4-" + flavorCode);
    const bagId = resolveItemId(bagItem || ("BAG4-" + flavorCode));
    const deltas = planQtyDelta(bagId, loc, qty);
    if (!deltas.length) deltas.push({ item_id: bagId, location: loc, delta: qty, lot: null });
    let detail = "+" + fmt(qty) + " bags " + (bagItem ? bagItem.flavor : flavorCode) + " -> " + loc;
    // consume film and seasoning from the lot rows that actually hold them
    let filmNeed = qty, filmUsed = 0;
    const filmId = resolveItemId("FILM4-" + flavorCode);
    cache.stock.filter(r => r.item_id === filmId).forEach(r => {
      if (filmNeed <= 0) return;
      const take = Math.min(r.qty, filmNeed);
      deltas.push({ item_id: filmId, location: r.location, delta: -take, lot: r.lot || null });
      filmNeed -= take; filmUsed += take;
    });
    let seasNeed = qty * seasLbPerBag(bagItem ? bagItem.flavor : flavorCode, "4oz"), seasUsed = 0;
    const seasId = resolveItemId("SEAS-" + flavorCode);
    cache.stock.filter(r => r.item_id === seasId).forEach(r => {
      if (seasNeed <= 0) return;
      const take = Math.min(r.qty, seasNeed);
      deltas.push({ item_id: seasId, location: r.location, delta: -take, lot: r.lot || null });
      seasNeed -= take; seasUsed += take;
    });
    detail += " | -" + fmt(filmUsed) + " film, -" + fmt(seasUsed) + " lb seasoning";
    await applyDeltas(deltas, { a: "Produce", d: detail, u: op, t: new Date().toISOString() });
  }
  // ---------- Returns (customer + Amazon) ----------
  // meta: { channel, reason, disposition, rma, location }
  // Hold -> RETURNS-HOLD (not available). Release / legacy Restock -> RECEIVING.
  // Quarantine -> QUARANTINE. Scrap and Other with no location -> log only.
  // meta.location wins when the caller already picked a destination.
  // New sellable returns do not land in RETURNS.
  async function returnStock(item, qty, op, meta) {
    meta = meta || {};
    const disp = meta.disposition || "Restock";
    let loc = meta.location ? String(meta.location).toUpperCase() : "";
    if (!loc) {
      if (disp === "Hold") loc = "RETURNS-HOLD";
      else if (disp === "Quarantine") loc = "QUARANTINE";
      else if (disp === "Release" || disp === "Restock") loc = "RECEIVING";
      else loc = "";
    }
    if (meta.stock === false) loc = "";
    const parts = [];
    if (meta.channel) parts.push(meta.channel);
    if (meta.rma) parts.push("RMA " + meta.rma);
    if (meta.reason) parts.push(meta.reason);
    parts.push("[" + disp + "]");
    const detail = fmt(qty) + " " + (item.unit || "") + " " + (item.flavor || item.name || "") + " (" + parts.join(", ") + ")" + (loc ? " -> " + loc : " (no stock)");
    const deltas = loc ? [{ item_id: resolveItemId(item), location: loc, delta: qty, lot: null }] : [];
    await applyDeltas(deltas, { a: "Return", d: detail, u: op, t: new Date().toISOString() });
    return { ok: true, location: loc || null };
  }
  // Remove qty from one location. Never pulls from a different location and
  // never drives the row negative. short > 0 means the units were not all there.
  async function pullStock(item, loc, qty, op) {
    qty = Number(qty) || 0;
    loc = String(loc || "").toUpperCase();
    if (!(qty > 0) || !loc) return { ok: true, taken: 0, short: qty, have: 0 };
    const have = atLoc(resolveItemId(item), loc);
    const take = Math.min(qty, have);
    if (!(take > 0)) return { ok: true, taken: 0, short: qty, have: have };
    const next = Math.round((have - take) * 1000) / 1000;
    const res = await adjust(item, loc, next, op || "");
    return { ok: !res || res.ok !== false, taken: take, short: Math.round((qty - take) * 1000) / 1000, have: have };
  }

  // ---------- Seasoning lot registry (Lot / Exp / Manufacturer / Weight, FEFO) ----------
  function seasLocalId() { return "SL-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1000); }
  async function addSeasLot(rec, op) {
    const row = {
      flavor_code: rec.flavor_code || "", product: rec.product || "", lot: rec.lot || "",
      manufacturer: rec.manufacturer || "", exp: rec.exp || null, weight: Number(rec.weight) || 0,
      location: rec.location || "", status: "Good", received_at: new Date().toISOString()
    };
    const logEntry = { a: "Seasoning lot", d: (row.product || row.flavor_code) + " lot " + row.lot + " " + fmt(row.weight) + " lb (exp " + (row.exp || "n/a") + ")", u: op, t: row.received_at };
    if (mode === "cloud") {
      await must(sb.from("seasoning_lots").insert(row), "seasoning_lots");
      await cloud.addLog(logEntry);
      await cloud.loadAll();
    } else {
      row.id = seasLocalId();
      cache.seasLots.push(row);
      local.addLog(logEntry); local.save();
    }
    emit();
    return { ok: true };
  }
  async function setSeasLotStatus(id, status, op) {
    const lot = (cache.seasLots || []).find(l => String(l.id) === String(id));
    const logEntry = { a: "Seasoning " + status, d: lot ? ((lot.product || lot.flavor_code) + " lot " + lot.lot) : String(id), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("seasoning_lots").update({ status }).eq("id", id), "seasoning_lots");
      await cloud.addLog(logEntry);
      await cloud.loadAll();
    } else {
      if (lot) lot.status = status;
      local.addLog(logEntry); local.save();
    }
    emit();
  }
  async function updateSeasLot(id, patch, op) {
    const cur = (cache.seasLots || []).find(x => String(x.id) === String(id));
    const p = {
      flavor_code: patch.flavor_code != null ? patch.flavor_code : (cur ? cur.flavor_code || "" : ""),
      product: patch.product != null ? patch.product : (cur ? cur.product || "" : ""),
      lot: patch.lot != null ? patch.lot : (cur ? cur.lot || "" : ""),
      manufacturer: patch.manufacturer != null ? patch.manufacturer : (cur ? cur.manufacturer || "" : ""),
      exp: patch.exp !== undefined ? (patch.exp || null) : (cur ? cur.exp || null : null),
      weight: patch.weight !== undefined ? (Number(patch.weight) || 0) : (cur ? Number(cur.weight) || 0 : 0),
      location: patch.location != null ? patch.location : (cur ? cur.location || "" : "")
    };
    if (patch.lot_status !== undefined) p.lot_status = patch.lot_status;
    if (patch.review_note !== undefined) p.review_note = patch.review_note;
    const logEntry = { a: "Seasoning edited", d: (p.product || p.flavor_code) + " lot " + p.lot, u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("seasoning_lots").update(p).eq("id", id), "seasoning_lots");
      if (p.lot_status !== undefined || p.review_note !== undefined) {
        const back = await sb.from("seasoning_lots").select("id,lot_status,review_note").eq("id", id).limit(1);
        const got = back && back.data && back.data[0];
        if (!got) return { ok: false, msg: "Seasoning lot was not saved" };
        if (p.lot_status !== undefined && got.lot_status !== p.lot_status) return { ok: false, msg: "Status did not save" };
        if (p.review_note !== undefined && String(got.review_note || "") !== String(p.review_note)) return { ok: false, msg: "Note did not save" };
      }
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      const l = (cache.seasLots || []).find(x => String(x.id) === String(id)); if (l) Object.assign(l, p);
      local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true };
  }
  // Move any Good lot past its expiration into Quarantine. Returns count moved.
  async function quarantineExpiredSeas(op) {
    const today = new Date().toISOString().slice(0, 10);
    const expired = (cache.seasLots || []).filter(l => l.status === "Good" && l.exp && String(l.exp).slice(0, 10) < today);
    for (const l of expired) await setSeasLotStatus(l.id, "Quarantine", op || "system");
    return expired.length;
  }

  // ---------- Shipping Log (outbound shipments: samples, orders, replacements) ----------
  // Lane columns are optional on the record. Callers that do not send them leave
  // the stored values alone. shipping-lanes.js feature-detects the columns and
  // only sends them when the select succeeds.
  const SHIP_LANE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  function applyShipLane(target, rec) {
    if (!rec) return target;
    ["lane", "po_num", "bol_number", "freight_class", "seal_number"].forEach(function (k) {
      if (rec[k] !== undefined) target[k] = rec[k] ? String(rec[k]) : null;
    });
    if (rec.pickup_date !== undefined) target.pickup_date = rec.pickup_date ? String(rec.pickup_date).slice(0, 10) : null;
    ["pallet_count", "carton_count", "weight_lb"].forEach(function (k) {
      if (rec[k] === undefined) return;
      if (rec[k] === "" || rec[k] == null) target[k] = null;
      else {
        const n = Number(rec[k]);
        target[k] = isFinite(n) ? n : null;
      }
    });
    if (rec.qa_hold !== undefined) target.qa_hold = !!rec.qa_hold;
    if (rec.hold_log_id !== undefined) {
      const id = rec.hold_log_id ? String(rec.hold_log_id) : "";
      if (!id) target.hold_log_id = null;
      else if (mode === "cloud") target.hold_log_id = SHIP_LANE_UUID.test(id) ? id : null;
      else target.hold_log_id = id;
    }
    return target;
  }
  function shipLocalId() { return "SHP-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1000); }
  async function addShipping(rec, op) {
    const row = {
      ship_date: rec.ship_date || new Date().toISOString().slice(0, 10),
      ship_type: rec.ship_type || "", recipient: rec.recipient || "", address: rec.address || "",
      carrier: rec.carrier || "", tracking: rec.tracking || "", requested_by: rec.requested_by || "",
      contents: rec.contents || "", lot: rec.lot || "", status: rec.status || "Shipped", cost: Number(rec.cost) || 0,
      notes: rec.notes || "", entered_by: op || "", created_at: new Date().toISOString()
    };
    applyShipLane(row, rec);
    const logEntry = { a: "Shipment logged", d: (row.ship_type ? row.ship_type + " - " : "") + row.recipient + (row.tracking ? " (" + row.tracking + ")" : ""), u: op, t: row.created_at };
    if (mode === "cloud") {
      await must(sb.from("shipping_log").insert(row), "shipping_log");
      await cloud.addLog(logEntry);
      await cloud.loadAll();
    } else {
      row.id = shipLocalId();
      cache.shippingLog.unshift(row);
      local.addLog(logEntry); local.save();
    }
    emit();
    return { ok: true };
  }
  async function setShippingStatus(id, status, op) {
    const s = (cache.shippingLog || []).find(x => String(x.id) === String(id));
    const logEntry = { a: "Shipment " + status, d: s ? (s.recipient + (s.tracking ? " (" + s.tracking + ")" : "")) : String(id), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("shipping_log").update({ status }).eq("id", id), "shipping_log");
      await cloud.addLog(logEntry);
      await cloud.loadAll();
    } else {
      if (s) s.status = status;
      local.addLog(logEntry); local.save();
    }
    emit();
    return { ok: true };
  }
  async function updateShipping(id, rec, op) {
    const patch = {
      ship_date: rec.ship_date || null, ship_type: rec.ship_type || "", recipient: rec.recipient || "",
      address: rec.address || "", carrier: rec.carrier || "", tracking: rec.tracking || "",
      requested_by: rec.requested_by || "", contents: rec.contents || "", lot: rec.lot || "", status: rec.status || "Shipped",
      cost: Number(rec.cost) || 0, notes: rec.notes || ""
    };
    applyShipLane(patch, rec);
    const logEntry = { a: "Shipment edited", d: (patch.recipient || "") + (patch.tracking ? " (" + patch.tracking + ")" : ""), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("shipping_log").update(patch).eq("id", id), "shipping_log");
      await cloud.addLog(logEntry);
      await cloud.loadAll();
    } else {
      const s = (cache.shippingLog || []).find(x => String(x.id) === String(id));
      if (s) Object.assign(s, patch);
      local.addLog(logEntry); local.save();
    }
    emit();
    return { ok: true };
  }
  async function deleteShipping(id, op) {
    if (mode === "cloud") {
      await must(sb.from("shipping_log").delete().eq("id", id), "shipping_log");
      await cloud.loadAll();
    } else {
      cache.shippingLog = (cache.shippingLog || []).filter(x => String(x.id) !== String(id));
      local.save();
    }
    emit();
    return { ok: true };
  }

  // ---------- Receiving Log (inbound shipments + attached paperwork) ----------
  const RECV_BUCKET = "supplier-pos"; // reuse the existing public bucket for receiving paperwork
  // Checklist columns are optional. Trace and the stock Receive screen omit them.
  // The Receiving Log form sends them (WHSE_FORM_1.0). Null checks stay null on old rows.
  function extraRecv(rec) {
    const o = {};
    if (!rec) return o;
    if (rec.item_id !== undefined) o.item_id = rec.item_id ? String(rec.item_id) : null;
    if (rec.seal_number !== undefined) o.seal_number = rec.seal_number || "";
    if (rec.temperature_f !== undefined) {
      const n = rec.temperature_f === "" || rec.temperature_f == null ? null : Number(rec.temperature_f);
      o.temperature_f = n == null || isNaN(n) ? null : n;
    }
    if (rec.allergen_flag !== undefined) o.allergen_flag = rec.allergen_flag == null ? null : !!rec.allergen_flag;
    ["chk_trailer_sealed", "chk_trailer_clean", "chk_coa_label", "chk_approved_supplier", "chk_carrier_sanitation", "chk_material_condition", "deviation_actions"].forEach(k => {
      if (rec[k] !== undefined) o[k] = rec[k] || "";
    });
    if (rec.checklist !== undefined) o.checklist = rec.checklist || {};
    if (rec.on_hold !== undefined) o.on_hold = !!rec.on_hold;
    if (rec.transport_ref !== undefined) o.transport_ref = rec.transport_ref == null ? "" : String(rec.transport_ref);
    if (rec.invoice_pending !== undefined) o.invoice_pending = !!rec.invoice_pending;
    return o;
  }
  function stampInvoice(rec, prev, op) {
    if (window.RECVSOP && typeof window.RECVSOP.resolveInvoicePending === "function") {
      const out = window.RECVSOP.resolveInvoicePending(rec, prev, op);
      rec.po_num = out.po_num;
      rec.transport_ref = out.transport_ref;
      rec.invoice_pending = out.invoice_pending;
      return out.resolution || null;
    }
    const po = String(rec.po_num || "").trim();
    rec.po_num = po;
    if (rec.transport_ref === undefined) rec.transport_ref = prev && prev.transport_ref ? String(prev.transport_ref) : "";
    if (po) rec.invoice_pending = false;
    else if (prev && (prev.invoice_pending === true || prev.invoice_pending === "true" || prev.invoice_pending === "t")) rec.invoice_pending = true;
    else rec.invoice_pending = !!rec.invoice_pending;
    return null;
  }
  function invoiceResolvedLog(resolution, op) {
    if (!resolution) return null;
    return {
      a: "Invoice pending resolved",
      d: "who " + (resolution.who || op || "") +
        "; when " + (resolution.when || "") +
        "; invoice_pending " + resolution.old_invoice_pending + " -> " + resolution.new_invoice_pending +
        "; po_num '" + (resolution.old_po_num || "") + "' -> '" + (resolution.new_po_num || "") + "'" +
        "; transport_ref '" + (resolution.transport_ref || "") + "'",
      u: op || resolution.who || "",
      t: resolution.when || new Date().toISOString()
    };
  }
  function supplierText(name) {
    return String(name == null ? "" : name).trim();
  }
  function supplierRejected(name) {
    const s = supplierText(name);
    if (!s || s.toLowerCase() === "unknown") return "I need a real supplier before I can save this receipt. Blank and Unknown are not a supplier.";
    return "";
  }
  // A hold rewrite can keep a bad supplier that is already stored.
  // A new receipt, or a change to blank or Unknown, is refused.
  function supplierChangeBlocked(prevName, nextName) {
    const err = supplierRejected(nextName);
    if (!err) return "";
    if (supplierText(prevName).toLowerCase() === supplierText(nextName).toLowerCase()) return "";
    return err;
  }
  async function addReceivingLog(rec, file, op) {
    const supErr = supplierRejected(rec && rec.supplier);
    if (supErr) return { ok: false, msg: supErr };
    let file_name = file ? file.name : "", file_path = "", file_url = "";
    if (mode === "cloud" && file) {
      try {
        const path = "recv_" + Date.now() + "_" + (file.name || "doc").replace(/[^\w.\-]+/g, "_");
        const up = await sb.storage.from(RECV_BUCKET).upload(path, file, { upsert: false, contentType: file.type || undefined });
        if (up.error) return { ok: false, msg: up.error.message || "upload failed" };
        file_path = path;
        const pub = sb.storage.from(RECV_BUCKET).getPublicUrl(path);
        file_url = (pub && pub.data && pub.data.publicUrl) || "";
      } catch (e) { return { ok: false, msg: String(e) }; }
    }
    const resolution = stampInvoice(rec, null, op);
    const row = Object.assign({
      recv_date: rec.recv_date || new Date().toISOString().slice(0, 10),
      supplier: supplierText(rec.supplier), po_num: rec.po_num || "", carrier: rec.carrier || "",
      tracking: rec.tracking || "", contents: rec.contents || "", lot: rec.lot || "",
      qty_ordered: rec.qty_ordered === "" || rec.qty_ordered == null ? null : Number(rec.qty_ordered),
      qty_received: rec.qty_received === "" || rec.qty_received == null ? null : Number(rec.qty_received),
      condition: rec.condition || "Good", received_by: rec.received_by || "",
      notes: rec.notes || "", file_name: file_name, file_path: file_path, file_url: file_url,
      entered_by: op || "", created_at: new Date().toISOString()
    }, extraRecv(rec));
    const logEntry = { a: "Receiving logged", d: (row.supplier || "") + (row.po_num ? " PO " + row.po_num : "") + (row.transport_ref ? " BOL " + row.transport_ref : "") + (row.invoice_pending ? " invoice pending" : "") + (file_name ? " [" + file_name + "]" : ""), u: op, t: row.created_at };
    const resolvedEntry = invoiceResolvedLog(resolution, op);
    let newId = null;
    if (mode === "cloud") {
      const ins = await must(sb.from("receiving_log").insert(row).select("id"), "receiving_log");
      newId = ins && ins.data && ins.data[0] ? ins.data[0].id : null;
      if (!newId) {
        let againQ = sb.from("receiving_log").select("id")
          .eq("supplier", row.supplier || "")
          .eq("lot", row.lot || "")
          .eq("entered_by", row.entered_by || "");
        if (row.item_id) againQ = againQ.eq("item_id", row.item_id);
        if (row.contents) againQ = againQ.eq("contents", row.contents);
        const again = await againQ.order("created_at", { ascending: false }).limit(1);
        newId = again && again.data && again.data[0] ? again.data[0].id : null;
      }
      if (!newId) return { ok: false, msg: "Receiving log did not confirm a saved row. The form was kept." };
      await cloud.addLog(logEntry);
      if (resolvedEntry) await cloud.addLog(resolvedEntry);
      await cloud.loadAll();
    } else {
      row.id = "RCV-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1000);
      newId = row.id;
      if (file && !file_url) row.file_url = URL.createObjectURL(file);
      cache.receivingLog.unshift(row);
      local.addLog(logEntry);
      if (resolvedEntry) local.addLog(resolvedEntry);
      local.save();
    }
    emit();
    return { ok: true, id: newId };
  }
  async function updateReceivingLog(id, rec, file, op) {
    const prevEarly = (cache.receivingLog || []).find(x => String(x.id) === String(id)) || null;
    const supErr = supplierChangeBlocked(prevEarly && prevEarly.supplier, rec && rec.supplier);
    if (supErr) return { ok: false, msg: supErr };
    let filePatch = {};
    if (mode === "cloud" && file) {
      try {
        const path = "recv_" + Date.now() + "_" + (file.name || "doc").replace(/[^\w.\-]+/g, "_");
        const up = await sb.storage.from(RECV_BUCKET).upload(path, file, { upsert: false, contentType: file.type || undefined });
        if (up.error) return { ok: false, msg: up.error.message || "upload failed" };
        const pub = sb.storage.from(RECV_BUCKET).getPublicUrl(path);
        filePatch = { file_name: file.name, file_path: path, file_url: (pub && pub.data && pub.data.publicUrl) || "" };
      } catch (e) { return { ok: false, msg: String(e) }; }
    }
    const prev = (cache.receivingLog || []).find(x => String(x.id) === String(id)) || null;
    const resolution = stampInvoice(rec, prev, op);
    const patch = Object.assign({
      recv_date: rec.recv_date || null, supplier: supplierText(rec.supplier), po_num: rec.po_num || "",
      carrier: rec.carrier || "", tracking: rec.tracking || "", contents: rec.contents || "", lot: rec.lot || "",
      qty_ordered: rec.qty_ordered === "" || rec.qty_ordered == null ? null : Number(rec.qty_ordered),
      qty_received: rec.qty_received === "" || rec.qty_received == null ? null : Number(rec.qty_received),
      condition: rec.condition || "Good", received_by: rec.received_by || "", notes: rec.notes || ""
    }, extraRecv(rec), filePatch);
    const logEntry = { a: "Receiving edited", d: (patch.supplier || "") + (patch.po_num ? " PO " + patch.po_num : "") + (patch.transport_ref ? " BOL " + patch.transport_ref : ""), u: op, t: new Date().toISOString() };
    const resolvedEntry = invoiceResolvedLog(resolution, op);
    if (mode === "cloud") {
      const upd = await must(sb.from("receiving_log").update(patch).eq("id", id).select("id"), "receiving_log");
      if (!upd || !upd.data || !upd.data.length) return { ok: false, msg: "Receiving log update did not confirm. The form was kept." };
      await cloud.addLog(logEntry);
      if (resolvedEntry) await cloud.addLog(resolvedEntry);
      await cloud.loadAll();
    } else {
      const s = (cache.receivingLog || []).find(x => String(x.id) === String(id));
      if (s) Object.assign(s, patch);
      local.addLog(logEntry);
      if (resolvedEntry) local.addLog(resolvedEntry);
      local.save();
    }
    emit();
    return { ok: true, id: id };
  }
  async function deleteReceivingLog(id, op) {
    if (mode === "cloud") {
      await must(sb.from("receiving_log").delete().eq("id", id), "receiving_log");
      await cloud.loadAll();
    } else {
      cache.receivingLog = (cache.receivingLog || []).filter(x => String(x.id) !== String(id));
      local.save();
    }
    emit();
    return { ok: true };
  }

  // ---------- Item field edit (reorder point / preferred supplier, etc.) ----------
  async function updateItemFields(id, patch, op) {
    const clean = {};
    if (patch.reorder !== undefined) clean.reorder = (patch.reorder === "" || patch.reorder == null) ? 0 : Number(patch.reorder);
    if (patch.supplier !== undefined) clean.supplier = patch.supplier || null;
    if (patch.unit !== undefined) clean.unit = patch.unit;
    if (patch.name !== undefined) clean.name = patch.name;
    if (!Object.keys(clean).length) return { ok: true };
    const it = cache.items.find(x => x.id === id);
    const logEntry = { a: "Item updated", d: (it ? it.name : id) + " " + JSON.stringify(clean), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      const r = await sb.from("items").update(clean).eq("id", id);
      if (r && r.error) return { ok: false, msg: r.error.message || "update failed" };
      if (it) Object.assign(it, clean);
      await cloud.addLog(logEntry);
    } else {
      if (it) Object.assign(it, clean);
      local.addLog(logEntry); local.save();
    }
    emit();
    return { ok: true };
  }

  // ---------- Create a new item on the fly (e.g. during Receiving) ----------
  async function createItem(rec, op) {
    const code = (rec.code || "").trim(); const name = (rec.name || "").trim();
    if (!code || !name) return { ok: false, msg: "Code and name required" };
    const existing = cache.items.find(i => String(i.id) === code || String(i.code) === code);
    if (existing) return { ok: true, item: existing, existed: true };
    const row = { id: code, code: code, name: name, flavor: rec.flavor || name,
      category: rec.category || "other", unit: rec.unit || "ea",
      reorder: Number(rec.reorder) || 0, supplier: rec.supplier || null };
    if (mode === "cloud") {
      const r = await sb.from("items").insert(row).select();
      if (r && r.error) return { ok: false, msg: r.error.message || "create failed" };
    }
    cache.items.push(row);
    const logEntry = { a: "Item created", d: name + " [" + code + "]", u: op, t: new Date().toISOString() };
    if (mode === "cloud") await cloud.addLog(logEntry); else { local.addLog(logEntry); local.save(); }
    emit();
    return { ok: true, item: row };
  }

  // ---------- Daily Production log (Retail pallet log + per-day header) ----------
  function prodDay(date, channel) { channel = channel || "retail"; return (cache.prodDays || []).find(d => d.prod_date === date && (d.channel || "retail") === channel) || null; }
  function prodDays() { return cache.prodDays || []; }
  function prodPallets(date) { return (cache.prodPallets || []).filter(p => p.prod_date === date); }
  async function setProdDay(date, channel, patch, op) {
    channel = channel || "retail";
    const row = Object.assign({ prod_date: date, channel: channel }, patch, { updated_by: op || "", updated_at: new Date().toISOString() });
    ["counter_start", "counter_end", "pallets_used"].forEach(k => { if (row[k] === "" || row[k] == null) delete row[k]; else row[k] = Number(row[k]); });
    if (mode === "cloud") {
      const r = await sb.from("production_days").upsert(row, { onConflict: "prod_date,channel" }).select();
      if (r && r.error) return { ok: false, msg: r.error.message || "save failed" };
      const cur = prodDay(date, channel);
      if (cur) Object.assign(cur, row); else cache.prodDays.push(row);
    } else {
      const cur = prodDay(date, channel);
      if (cur) Object.assign(cur, row); else cache.prodDays.push(row);
      local.save();
    }
    emit();
    return { ok: true };
  }
  async function addProdPallet(rec, op) {
    const lot = String(rec.lot || "").trim();
    const bestRaw = String(rec.best_by || "").trim();
    const best = bestRaw ? bestRaw.slice(0, 10) : "";
    const row = {
      prod_date: rec.prod_date, channel: rec.channel || "retail", line: rec.line || "",
      flavor_code: rec.flavor_code || "", cases: Number(rec.cases) || 0,
      log_time: rec.log_time || "", notes: rec.notes || "", entered_by: op || "",
      created_at: new Date().toISOString()
    };
    if (lot) {
      row.lot = lot;
      row.lot_derived = false;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(best)) row.best_by = best;
    const logEntry = { a: "Pallet logged", d: row.flavor_code + " " + row.cases + " cases (L" + row.line + ")", u: op, t: row.created_at };
    if (mode === "cloud") {
      const r = await sb.from("production_pallets").insert(row).select();
      if (r && r.error) return { ok: false, msg: r.error.message || "save failed" };
      if (r.data && r.data[0]) row.id = r.data[0].id;
      cache.prodPallets.unshift(row); await cloud.addLog(logEntry);
    } else {
      row.id = "pp_" + Date.now(); cache.prodPallets.unshift(row); local.addLog(logEntry); local.save();
    }
    emit();
    return { ok: true, id: row.id || "" };
  }
  // Inline lot / best-by edit. Only those two columns, plus lot_derived false
  // because a person typed them. Does not emit, so the pallet table is not rebuilt.
  async function updateProdPallet(id, patch) {
    patch = patch || {};
    const lot = patch.lot != null ? String(patch.lot).trim() : "";
    const bestRaw = patch.best_by != null ? String(patch.best_by).trim() : "";
    const best = bestRaw ? bestRaw.slice(0, 10) : "";
    if (best && !/^\d{4}-\d{2}-\d{2}$/.test(best)) return { ok: false, msg: "Enter a date" };
    const body = { lot: lot || null, best_by: best || null, lot_derived: false };
    const cur = (cache.prodPallets || []).find(p => String(p.id) === String(id));
    if (mode !== "cloud") {
      if (cur) Object.assign(cur, { lot: lot, best_by: best, lot_derived: false });
      local.save();
      return { ok: true };
    }
    const upd = await sb.from("production_pallets").update(body).eq("id", id).select("id");
    if (upd && upd.error) return { ok: false, msg: upd.error.message || "save failed" };
    const back = await sb.from("production_pallets").select("id,lot,best_by,lot_derived").eq("id", id).limit(1);
    const got = back && back.data && back.data[0];
    if (!got) return { ok: false, msg: "Pallet was not saved" };
    if (String(got.lot || "") !== lot) return { ok: false, msg: "Lot did not save" };
    if (String(got.best_by || "").slice(0, 10) !== best) return { ok: false, msg: "Best-by did not save" };
    if (got.lot_derived !== false) return { ok: false, msg: "Lot was still marked from the day" };
    if (cur) Object.assign(cur, { lot: lot, best_by: best, lot_derived: false });
    return { ok: true, row: got };
  }
  async function deleteProdPallet(id, op) {
    if (mode === "cloud") { await must(sb.from("production_pallets").delete().eq("id", id), "production_pallets"); }
    cache.prodPallets = (cache.prodPallets || []).filter(p => String(p.id) !== String(id));
    if (mode !== "cloud") local.save();
    emit();
    return { ok: true };
  }

  // ---------- Continuous Improvement (Lean / 5S / Kaizen initiatives) ----------
  const IMP_FIELDS = ["title","ci_type","area","owner","priority","status","problem","impact","opened_date","completed_date"];
  function cleanImp(rec) { const o = {}; IMP_FIELDS.forEach(k => { if (rec[k] !== undefined) o[k] = rec[k] === "" ? null : rec[k]; }); return o; }
  async function addImprovement(rec, op) {
    const row = Object.assign({ status: "Idea", priority: "Medium", opened_date: new Date().toISOString().slice(0, 10) }, cleanImp(rec));
    row.title = row.title || ""; row.entered_by = op || ""; row.created_at = new Date().toISOString();
    const logEntry = { a: "Improvement added", d: (row.ci_type ? row.ci_type + ": " : "") + row.title, u: op, t: row.created_at };
    if (mode === "cloud") {
      await must(sb.from("improvements").insert(row), "improvements");
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      row.id = "IMP-" + Date.now().toString(36); cache.improvements.unshift(row);
      local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true };
  }
  async function updateImprovement(id, patch, op) {
    const p = cleanImp(patch);
    const cur = (cache.improvements || []).find(x => String(x.id) === String(id));
    const logEntry = { a: "Improvement updated", d: (cur ? cur.title : String(id)), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("improvements").update(p).eq("id", id), "improvements");
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      if (cur) Object.assign(cur, p); local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true };
  }
  async function setImprovementStatus(id, status, op) {
    const cur = (cache.improvements || []).find(x => String(x.id) === String(id));
    const patch = { status };
    if (status === "Done") patch.completed_date = new Date().toISOString().slice(0, 10);
    const logEntry = { a: "Improvement " + status, d: (cur ? cur.title : String(id)), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("improvements").update(patch).eq("id", id), "improvements");
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      if (cur) Object.assign(cur, patch); local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true };
  }
  async function deleteImprovement(id, op) {
    if (mode === "cloud") { await must(sb.from("improvements").delete().eq("id", id), "improvements"); await cloud.loadAll(); }
    else { cache.improvements = (cache.improvements || []).filter(x => String(x.id) !== String(id)); local.save(); }
    emit(); return { ok: true };
  }

  // ---------- Maintenance (requests / repairs / PM / projects tracker) ----------
  const MNT_FIELDS = ["title","mtype","area","priority","status","assignee","waiting_on","problem","notes","opened_date","target_date","completed_date","requested_by"];
  function cleanMnt(rec) { const o = {}; MNT_FIELDS.forEach(k => { if (rec[k] !== undefined) o[k] = rec[k] === "" ? null : rec[k]; }); return o; }
  async function addMaintenance(rec, op) {
    const row = Object.assign({ status: "Requested", priority: "Medium", opened_date: new Date().toISOString().slice(0, 10) }, cleanMnt(rec));
    row.title = row.title || ""; row.entered_by = op || ""; row.created_at = new Date().toISOString();
    const logEntry = { a: "Maintenance item added", d: (row.mtype ? row.mtype + ": " : "") + row.title, u: op, t: row.created_at };
    if (mode === "cloud") {
      await must(sb.from("maintenance_items").insert(row).select(), "maintenance_items");
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      cache.maintenance = cache.maintenance || [];
      row.id = "MNT-" + Date.now().toString(36); cache.maintenance.unshift(row);
      local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true };
  }
  async function updateMaintenance(id, patch, op) {
    const p = cleanMnt(patch);
    const cur = (cache.maintenance || []).find(x => String(x.id) === String(id));
    const logEntry = { a: "Maintenance item updated", d: (cur ? cur.title : String(id)), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("maintenance_items").update(p).eq("id", id), "maintenance_items");
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      if (cur) Object.assign(cur, p); local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true };
  }
  async function setMaintenanceStatus(id, status, op) {
    const cur = (cache.maintenance || []).find(x => String(x.id) === String(id));
    const patch = { status };
    if (status === "Done") patch.completed_date = new Date().toISOString().slice(0, 10);
    const logEntry = { a: "Maintenance " + status, d: (cur ? cur.title : String(id)), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("maintenance_items").update(patch).eq("id", id), "maintenance_items");
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      if (cur) Object.assign(cur, patch); local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true };
  }
  async function deleteMaintenance(id, op) {
    if (mode === "cloud") { await must(sb.from("maintenance_items").delete().eq("id", id), "maintenance_items"); await cloud.loadAll(); }
    else { cache.maintenance = (cache.maintenance || []).filter(x => String(x.id) !== String(id)); local.save(); }
    emit(); return { ok: true };
  }

  // ---------- Seed lot registry (Type / Lot / Supplier / Received / Weight - recall trace) ----------
  function seedLocalId() { return "SD-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1000); }
  async function addSeedLot(rec, op) {
    const row = {
      seed_code: rec.seed_code || "", product: rec.product || "", lot: rec.lot || "",
      supplier: rec.supplier || "", received_date: rec.received_date || null, weight: Number(rec.weight) || 0,
      internal_code: rec.internal_code || "", packaged_date: rec.packaged_date || null,
      pallets: Number(rec.pallets) || 0, packaging: rec.packaging || "",
      status: "Good", created_at: new Date().toISOString()
    };
    const logEntry = { a: "Seed lot", d: (row.product || row.seed_code) + " lot " + row.lot + " " + fmt(row.weight) + " lb (" + (row.supplier || "n/a") + ")", u: op, t: row.created_at };
    if (mode === "cloud") {
      await must(sb.from("seed_lots").insert(row), "seed_lots");
      await cloud.addLog(logEntry);
      await cloud.loadAll();
    } else {
      row.id = seedLocalId();
      cache.seedLots.push(row);
      local.addLog(logEntry); local.save();
    }
    emit();
    return { ok: true };
  }
  async function setSeedLotStatus(id, status, op) {
    const lot = (cache.seedLots || []).find(l => String(l.id) === String(id));
    const logEntry = { a: "Seed " + status, d: lot ? ((lot.product || lot.seed_code) + " lot " + lot.lot) : String(id), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("seed_lots").update({ status }).eq("id", id), "seed_lots");
      await cloud.addLog(logEntry);
      await cloud.loadAll();
    } else {
      if (lot) lot.status = status;
      local.addLog(logEntry); local.save();
    }
    emit();
  }
  async function updateSeedLot(id, patch, op) {
    const p = { seed_code: patch.seed_code || "", product: patch.product || "", lot: patch.lot || "",
      supplier: patch.supplier || "", received_date: patch.received_date || null, weight: Number(patch.weight) || 0,
      internal_code: patch.internal_code || "", packaged_date: patch.packaged_date || null,
      pallets: Number(patch.pallets) || 0, packaging: patch.packaging || "" };
    const logEntry = { a: "Seed edited", d: (p.product || p.seed_code) + " lot " + p.lot, u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("seed_lots").update(p).eq("id", id), "seed_lots");
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      const l = (cache.seedLots || []).find(x => String(x.id) === String(id)); if (l) Object.assign(l, p);
      local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true };
  }

  // ---------- Stock Build (live on-hand vs goals; on-hand entered in-app) ----------
  async function setStockBuildOnHand(itemKey, onHand, op) {
    const row = { item_key: itemKey, on_hand: Number(onHand) || 0, updated_by: op || "", updated_at: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("stock_build").upsert(row, { onConflict: "item_key" }), "stock_build");
      await cloud.loadAll();
    } else {
      cache.stockBuild[itemKey] = { on_hand: row.on_hand, updated_by: row.updated_by, updated_at: row.updated_at };
      local.save();
    }
    emit();
    return { ok: true };
  }

  // ---------- Dead stock (unusable/expired product occupying rack/floor space) ----------
  // Stored as sentinel stock rows (item_id="DEADSTOCK", reason in lot, pallets in qty). Shared/cloud
  // and marks the slot occupied WITHOUT touching any real flavor counts (different item_id). Writes
  // are scoped strictly to item_id="DEADSTOCK" so Adriana's rack rows are never altered.
  function deadStock() { return (cache.stock || []).filter(r => String(r.item_id) === "DEADSTOCK"); }
  async function flagDeadStock(location, reason, pallets, op) {
    if (!location) return { ok: false };
    const loc = String(location);
    const row = { item_id: "DEADSTOCK", location: loc, qty: Number(pallets) || 0, lot: String(reason || "").slice(0, 140) };
    const logEntry = { a: "Dead stock flagged", d: loc + " - " + (reason || "") + " (" + (Number(pallets) || 0) + " pallets)", u: op || "", t: new Date().toISOString() };
    if (mode === "cloud") { await must(sb.from("stock").delete().eq("item_id", "DEADSTOCK").eq("location", loc), "stock"); await must(sb.from("stock").insert([row]), "stock"); await cloud.addLog(logEntry); await cloud.loadAll(); }
    else { cache.stock = (cache.stock || []).filter(r => !(String(r.item_id) === "DEADSTOCK" && r.location === loc)); cache.stock.push(row); local.addLog(logEntry); local.save(); }
    emit(); return { ok: true };
  }
  async function clearDeadStock(location, op) {
    const loc = String(location);
    const logEntry = { a: "Dead stock cleared", d: loc, u: op || "", t: new Date().toISOString() };
    if (mode === "cloud") { await must(sb.from("stock").delete().eq("item_id", "DEADSTOCK").eq("location", loc), "stock"); await cloud.addLog(logEntry); await cloud.loadAll(); }
    else { cache.stock = (cache.stock || []).filter(r => !(String(r.item_id) === "DEADSTOCK" && r.location === loc)); local.addLog(logEntry); local.save(); }
    emit(); return { ok: true };
  }

  // ---------- Pallet license plates (LPN). A pallet = a stock row whose lot = LPN. ----------
  function isLpn(lot) { return /^SMK\d{6}-[0-9A-Z]{4}$/.test(String(lot || "")); }
  function pallets() {
    return (cache.stock || []).filter(r => isLpn(r.lot)).map(r => {
      const it = (cache.items || []).find(i => String(i.id) === String(r.item_id));
      return { lpn: r.lot, item_id: r.item_id, name: it ? (it.name || it.flavor) : r.item_id, location: r.location, bags: Number(r.qty) || 0 };
    });
  }
  function palletByLpn(lpn) { return (cache.stock || []).find(r => String(r.lot) === String(lpn) && isLpn(r.lot)); }
  function newLpn() { return "SMK" + new Date().toISOString().slice(2, 10).replace(/-/g, "") + "-" + Math.random().toString(36).slice(2, 6).toUpperCase(); }
  async function mintPallet(item, bags, op, loc) {
    if (!item || !(Number(bags) > 0)) return { ok: false, msg: "Item and bags required" };
    const lpn = newLpn(); const at = loc || "STAGING";
    await applyDeltas([{ item_id: item.id, location: at, delta: Number(bags), lot: lpn }],
      { a: "Mint Pallet", d: fmt(bags) + " bags " + (item.flavor || item.name || item.id) + " LPN " + lpn + " @ " + at, u: op, t: new Date().toISOString() });
    return { ok: true, lpn: lpn, bags: Number(bags), location: at };
  }
  async function putawayPallet(lpn, toLoc, op) {
    const row = palletByLpn(lpn); if (!row) return { ok: false, msg: "Unknown pallet " + lpn };
    toLoc = String(toLoc || "").trim().toUpperCase(); if (!toLoc) return { ok: false, msg: "Scan a location" };
    if (row.location === toLoc) return { ok: true, already: true, bags: row.qty, item_id: row.item_id };
    await applyDeltas([{ item_id: row.item_id, location: row.location, delta: -row.qty, lot: lpn }, { item_id: row.item_id, location: toLoc, delta: row.qty, lot: lpn }],
      { a: "Put-Away", d: "LPN " + lpn + " " + row.location + " -> " + toLoc, u: op, t: new Date().toISOString() });
    return { ok: true, bags: row.qty, item_id: row.item_id, from: row.location, to: toLoc };
  }
  async function pickPallet(lpn, qty, op) {
    const row = palletByLpn(lpn); if (!row) return { ok: false, msg: "Unknown pallet " + lpn };
    const take = qty != null ? Math.min(Number(qty), Number(row.qty)) : Number(row.qty);
    if (!(take > 0)) return { ok: false, msg: "Nothing to pick" };
    await applyDeltas([{ item_id: row.item_id, location: row.location, delta: -take, lot: lpn }],
      { a: "Pick", d: "LPN " + lpn + " -" + fmt(take) + " @ " + row.location, u: op, t: new Date().toISOString() });
    return { ok: true, took: take, item_id: row.item_id, location: row.location, remaining: Number(row.qty) - take };
  }

  // ---------- Demand flavor re-map (fix stale UNMAPPED rows using the parser's rules) ----------
  // Prefer DEMAND.resolveFlavor so a stored "UNMAPPED:" label, 4Z/4OZ, and SNFL/SNFLWR SDS
  // noise are stripped the same way a new import strips them. The local copy is only for a
  // page that loaded db.js without demand.js.
  function cleanFlavorText(s) {
    let t = String(s || "");
    t = t.replace(/^(?:unmapped:\s*)+/i, "");
    t = t.replace(/['\u2019]/g, "");
    t = t.replace(/\b\d+(?:\.\d+)?\s*(?:oz|z)\b/ig, " ");
    t = t.replace(/\b(?:smackin|smackn|sunflower|sunflwr|snflwr|seeds|snfl|seed|sds|sd)\b/ig, " ");
    t = t.replace(/[._\-\/]+/g, " ").replace(/\s+/g, " ").trim();
    return t;
  }
  function codeForFlavor(flavor) {
    const codes = (window.DEMAND && window.DEMAND.FLAVOR_CODES) || {};
    if (codes[flavor]) return codes[flavor];
    const it = (cache.items || []).find(i => String(i.name || "").toLowerCase() === ("bags 4oz - " + flavor).toLowerCase());
    return it ? String(it.code).replace(/^B4-/, "") : "";
  }
  function fallbackResolveFlavor(raw) {
    const rules = [[/cashews?\b.*\b(bbq|backyard)\b|\b(bbq|backyard)\b.*\bcashews?\b/i, "Cashews BBQ"], [/cashews?\b.*\b(cinnamon|churro)\b|\b(cinnamon|churro)\b.*\bcashews?\b/i, "Cashews Cinnamon Churro"], [/mini\s*bucket/i, "Mini Bucket Mixed"], [/cotton\s*candy/i, "Cotton Candy"], [/cinnamon|churro/i, "Cinnamon Churro"], [/garlic|parm|\bgrlc\b|prmsn|\bgrl\b|\bprm\b/i, "Garlic Parmesan"], [/backyard|bbq|barbe|\bbyrd\b/i, "Backyard BBQ"], [/dill|pickle|\bdll\b|\bpckl\b/i, "Dill Pickle"], [/crack|\bcrck\b|black pepper|\bcrckd\b|\bcrk\b|\bpeppr\b/i, "Cracked Pepper"], [/cheddar|jalap|\bchd\b|\bched\b|\bchdr\b|\bjala?\b|\bjlp\b/i, "Cheddar Jalapeno"], [/ranch|\brnch\b/i, "Ranch"], [/maple|brown sugar|\bmple\b|\bbrwn sug/i, "Maple Brown Sugar"], [/lemon/i, "Lemon Pepper"], [/sour cream|onion|s&o|sco/i, "Sour Cream & Onion"], [/cheeseburger/i, "Cheeseburger"], [/pizza|deep dish|pca/i, "PCA Pizza"], [/4\s*-?\s*var|variety/i, "Variety Pack"], [/original|\bog\b|\borig\b/i, "OG Original"]];
    const hit = rules.find(r => r[0].test(cleanFlavorText(raw)));
    if (!hit) return null;
    return { flavor: hit[1], flavor_code: codeForFlavor(hit[1]) };
  }
  function resolveStoredFlavor(raw) {
    if (window.DEMAND && typeof window.DEMAND.resolveFlavor === "function") {
      const hit = window.DEMAND.resolveFlavor(raw);
      if (!hit || !hit.flavor) return null;
      return { flavor: hit.flavor, flavor_code: hit.flavor_code || codeForFlavor(hit.flavor) };
    }
    return fallbackResolveFlavor(raw);
  }
  async function remapDemandFlavors(op) {
    const rows = (cache.demandLines || []).filter(d => /^UNMAPPED/i.test(String(d.flavor || "")));
    let fixed = 0;
    for (const d of rows) {
      const hit = resolveStoredFlavor(d.flavor);
      if (!hit) continue;
      const patch = { flavor: hit.flavor, flavor_code: hit.flavor_code || "" };
      if (mode === "cloud") { if (d.id != null) await must(sb.from("demand_lines").update(patch).eq("id", d.id), "demand_lines"); }
      else { d.flavor = hit.flavor; d.flavor_code = patch.flavor_code; }
      fixed++;
    }
    if (mode === "cloud") await cloud.loadAll(); else local.save();
    emit();
    return { ok: true, fixed: fixed, scanned: rows.length };
  }

  // ---------- Orders (non-SPS / Stripe outbound order log) ----------
  const ORDER_FIELDS = ["customer","customer_po","appointment","order_id","stripe_link","invoice_date","ship_date","tracking","carrier","status","notes","entered_by"];
  function orderLocalId() { return "OR-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1000); }
  function cleanOrder(rec) { const o = {}; ORDER_FIELDS.forEach(f => { if (rec[f] !== undefined && rec[f] !== null) o[f] = rec[f]; }); if (!o.status) o.status = "Open"; return o; }
  async function createOrder(rec, op) {
    const row = cleanOrder(rec);
    const logEntry = { a: "Order added", d: (row.customer || "") + " " + (row.customer_po || row.order_id || ""), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("orders").insert(row), "orders");
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      row.id = orderLocalId(); row.created_at = new Date().toISOString();
      cache.orders.unshift(row); local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true };
  }
  async function updateOrder(id, patch, op) {
    const p = cleanOrder(patch);
    const cur = (cache.orders || []).find(o => String(o.id) === String(id));
    const logEntry = { a: "Order updated", d: (cur ? (cur.customer + " " + (cur.customer_po || cur.order_id || "")) : String(id)), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("orders").update(p).eq("id", id), "orders");
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      if (cur) Object.assign(cur, p); local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true };
  }
  async function setOrderStatus(id, status, op) {
    const cur = (cache.orders || []).find(o => String(o.id) === String(id));
    const logEntry = { a: "Order " + status, d: (cur ? (cur.customer + " " + (cur.customer_po || cur.order_id || "")) : String(id)), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("orders").update({ status }).eq("id", id), "orders");
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      if (cur) cur.status = status; local.addLog(logEntry); local.save();
    }
    emit();
  }
  async function deleteOrder(id, op) {
    if (mode === "cloud") { await must(sb.from("orders").delete().eq("id", id), "orders"); await cloud.loadAll(); }
    else { cache.orders = cache.orders.filter(o => String(o.id) !== String(id)); local.addLog({ a: "Order deleted", d: String(id), u: op, t: new Date().toISOString() }); local.save(); }
    emit();
  }
  // Reconcile the Orders board to the current SPS "Exclude Target" open set.
  // list = [{customer, docId, date}]. Only touches the SPS-synced subset (entered_by "SPS Sync"):
  // inserts new opens, marks any that dropped off SPS as Complete (shipped). Legacy orders untouched.
  async function reconcileSpsOrders(list, op) {
    list = (list || []).filter(x => x && x.docId);
    const openKeys = {}; list.forEach(x => { openKeys[String(x.docId)] = x; });
    const existing = (cache.orders || []).filter(o => o.entered_by === "SPS Sync");
    const openExisting = {}; existing.forEach(o => { if ((o.status || "Open") !== "Complete") openExisting[String(o.order_id)] = o; });
    const toInsert = list.filter(x => !openExisting[String(x.docId)]).map(x => ({
      customer: x.customer || "", order_id: String(x.docId), customer_po: String(x.docId),
      ship_date: x.date || "", status: "Open", entered_by: "SPS Sync", notes: "SPS Exclude-Target (open)"
    }));
    const toArchive = existing.filter(o => (o.status || "Open") !== "Complete" && !openKeys[String(o.order_id)]).map(o => o.id);
    if (mode === "cloud") {
      if (toInsert.length) await must(sb.from("orders").insert(toInsert), "orders");
      if (toArchive.length) await must(sb.from("orders").update({ status: "Complete" }).in("id", toArchive), "orders");
      await cloud.addLog({ a: "SPS orders synced", d: "open " + list.length + " (+" + toInsert.length + " new / " + toArchive.length + " shipped)", u: op || "SPS Sync", t: new Date().toISOString() });
      await cloud.loadAll();
    } else {
      toArchive.forEach(id => { const c = cache.orders.find(o => String(o.id) === String(id)); if (c) c.status = "Complete"; });
      toInsert.forEach(r => { r.id = orderLocalId(); r.created_at = new Date().toISOString(); cache.orders.unshift(r); });
      local.save();
    }
    emit();
    return { ok: true, inserted: toInsert.length, archived: toArchive.length, open: list.length };
  }

  // ---------- R&D / sample requests ----------
  const RD_FIELDS = ["req_no","req_type","company","contact_name","contact_email","items","quantity","needed_by","purpose","requested_by","status","sent_at","received_at","follow_up","notes"];
  function rdLocalId() { return "RD-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1000); }
  function cleanRd(rec) { const o = {}; RD_FIELDS.forEach(f => { if (rec[f] !== undefined && rec[f] !== null) o[f] = rec[f]; }); if (!o.status) o.status = "Pending"; return o; }
  function nextRdNumber() {
    const d = new Date();
    const ymd = "" + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
    const n = (cache.rdRequests || []).filter(r => (r.req_no || "").indexOf("RND-" + ymd) === 0).length + 1;
    return "RND-" + ymd + "-" + pad2(n);
  }
  async function createRdRequest(rec, op) {
    const row = cleanRd(rec);
    if (!row.req_no) row.req_no = nextRdNumber();
    const logEntry = { a: "R&D request", d: row.req_no + " " + (row.company || "") + " - " + (row.items || ""), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      const ins = await must(sb.from("rd_requests").insert(row).select(), "rd_requests");
      const data = ins && ins.data;
      if (!data || !data.length) { toastErr("R&D request failed: not confirmed"); return { ok: false, msg: "not confirmed" }; }
      await cloud.addLog(logEntry); await cloud.loadAll();
      emit(); return { ok: true, id: data[0].id, req_no: row.req_no };
    } else {
      row.id = rdLocalId(); row.created_at = new Date().toISOString();
      cache.rdRequests.unshift(row); local.addLog(logEntry); local.save();
      emit(); return { ok: true, id: row.id, req_no: row.req_no };
    }
  }
  async function updateRdRequest(id, patch, op) {
    const p = cleanRd(patch);
    const cur = (cache.rdRequests || []).find(r => String(r.id) === String(id));
    const logEntry = { a: "R&D updated", d: (cur ? cur.req_no : String(id)), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("rd_requests").update(p).eq("id", id), "rd_requests");
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      if (cur) Object.assign(cur, p); local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true };
  }
  async function setRdStatus(id, status, op) {
    const cur = (cache.rdRequests || []).find(r => String(r.id) === String(id));
    const patch = { status }; if (status === "Received") patch.received_at = new Date().toISOString();
    const logEntry = { a: "R&D " + status, d: (cur ? cur.req_no + " " + (cur.company || "") : String(id)), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("rd_requests").update(patch).eq("id", id), "rd_requests");
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      if (cur) Object.assign(cur, patch); local.addLog(logEntry); local.save();
    }
    emit();
  }
  async function deleteRdRequest(id, op) {
    if (mode === "cloud") { await must(sb.from("rd_requests").delete().eq("id", id), "rd_requests"); await cloud.loadAll(); }
    else { cache.rdRequests = cache.rdRequests.filter(r => String(r.id) !== String(id)); local.addLog({ a: "R&D deleted", d: String(id), u: op, t: new Date().toISOString() }); local.save(); }
    emit();
  }
  // Relay the request email through the Supabase Edge Function (which holds the Resend key).
  // payload: { to, cc, subject, html, pdfBase64, pdfName }. Returns {ok, msg}.
  async function sendRdEmail(id, payload, op) {
    if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return { ok: false, msg: "not-configured" };
    const url = cfg.SUPABASE_URL.replace(/\/+$/, "") + "/functions/v1/send-rd-request";
    let resp;
    try {
      resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + cfg.SUPABASE_ANON_KEY, "apikey": cfg.SUPABASE_ANON_KEY },
        body: JSON.stringify(payload)
      });
    } catch (e) { return { ok: false, msg: "network" }; }
    if (resp.status === 404) return { ok: false, msg: "not-configured" };
    let body = {}; try { body = await resp.json(); } catch (e) {}
    if (!resp.ok || body.error) return { ok: false, msg: (body && (body.error || body.message)) || ("http " + resp.status) };
    // record that it was sent (status stays Pending until goods arrive)
    await updateRdRequest(id, { sent_at: new Date().toISOString() }, op || "system");
    return { ok: true, id: body.id || null };
  }

  // Fire-and-forget email to Troy when a new order is added (reuses the send-rd-request
  // relay). Silently no-ops until the email backend (Resend) is configured.
  const NOTIFY_TO = "troy.dircks@smackinsnacks.com";
  async function notifyNewOrder(o) {
    o = o || {};
    if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return { ok: false, msg: "not-configured" };
    const url = cfg.SUPABASE_URL.replace(/\/+$/, "") + "/functions/v1/send-rd-request";
    const html = '<div style="font-family:Arial,sans-serif;color:#222">' +
      '<p>A new order was just added in Smackin\' OS:</p><table style="border-collapse:collapse">' +
      ['Customer:' + (o.customer || ''), 'Customer PO#:' + (o.customer_po || ''),
       'Order / INV #:' + (o.order_id || ''), 'Ship date:' + (o.ship_date || o.invoice_date || ''),
       'Carrier:' + (o.carrier || ''), 'Tracking:' + (o.tracking || '')]
        .map(function (r) { var p = r.split(':'); return '<tr><td style="padding:3px 12px 3px 0;color:#667">' + p[0] + '</td><td style="padding:3px 0"><b>' + (p.slice(1).join(':') || '') + '</b></td></tr>'; }).join('') +
      '</table></div>';
    try {
      const r = await fetch(url, { method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + cfg.SUPABASE_ANON_KEY, "apikey": cfg.SUPABASE_ANON_KEY },
        body: JSON.stringify({ to: NOTIFY_TO, subject: "New order: " + (o.customer || "") + " " + (o.customer_po || ""), html: html }) });
      if (r.status === 404) return { ok: false, msg: "not-configured" };
      const b = await r.json().catch(() => ({}));
      return (r.ok && !b.error) ? { ok: true } : { ok: false, msg: b.error || ("http " + r.status) };
    } catch (e) { return { ok: false, msg: "network" }; }
  }

  // ---------- Supplier POs (uploaded from external systems) ----------
  const SPO_BUCKET = "supplier-pos";
  // A transient network drop surfaces from fetch as "Failed to fetch" / "Load failed" / NetworkError.
  // Retry those once (a common cause of Michelle's PO-upload error) and always return a plain-English message.
  const spoIsNetErr = e => /failed to fetch|load failed|networkerror|network error/i.test(String((e && e.message) || e || ""));
  async function createSupplierPO(rec, file, op) {
    let file_name = file ? file.name : "", file_path = "", file_url = "";
    if (mode === "cloud" && file) {
      const doUpload = async () => {
        const path = Date.now() + "_" + (file.name || "po").replace(/[^\w.\-]+/g, "_");
        const up = await sb.storage.from(SPO_BUCKET).upload(path, file, { upsert: false, contentType: file.type || undefined });
        if (up.error) throw new Error(up.error.message || "upload failed");
        return path;
      };
      try {
        try { file_path = await doUpload(); }
        catch (e) { if (spoIsNetErr(e)) { await new Promise(r => setTimeout(r, 1200)); file_path = await doUpload(); } else throw e; }
        const pub = sb.storage.from(SPO_BUCKET).getPublicUrl(file_path);
        file_url = (pub && pub.data && pub.data.publicUrl) || "";
      } catch (e) {
        return { ok: false, msg: spoIsNetErr(e)
          ? "Upload failed — network issue reaching the server. Check your connection and try again. If it keeps failing, hard-refresh the app (Ctrl+Shift+R)."
          : ("Upload failed: " + ((e && e.message) || e)) };
      }
    }
    const row = { vendor: rec.vendor || "", po_num: rec.po_num || "", po_date: rec.po_date || "",
      total: rec.total || "", item_count: Number(rec.item_count) || 0, lines: rec.lines || "",
      notes: rec.notes || "", file_name: file_name, file_path: file_path, file_url: file_url, uploaded_by: op || "",
      vendor_addr: rec.vendor_addr || "", vendor_email: rec.vendor_email || "", vendor_phone: rec.vendor_phone || "",
      ship_to: rec.ship_to || "", subtotal: rec.subtotal || "", shipping: rec.shipping || "", tax: rec.tax || "", other: rec.other || "", prepared_by: rec.prepared_by || "" };
    const logEntry = { a: "Supplier PO", d: (row.vendor || "") + " " + (row.po_num || "") + (file_name ? " [" + file_name + "]" : ""), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      const doInsert = async () => { const ins = await sb.from("supplier_pos").insert(row); if (ins && ins.error) throw new Error(ins.error.message || "insert failed"); };
      try {
        try { await doInsert(); }
        catch (e) { if (spoIsNetErr(e)) { await new Promise(r => setTimeout(r, 1200)); await doInsert(); } else throw e; }
      } catch (e) {
        // Roll back the orphaned storage file so a retry doesn't leave an unreferenced upload behind.
        if (file_path) { try { await sb.storage.from(SPO_BUCKET).remove([file_path]); } catch (_) {} }
        return { ok: false, msg: spoIsNetErr(e)
          ? "Save failed — network issue reaching the server. The PO was NOT recorded; please try again. If it keeps failing, hard-refresh the app (Ctrl+Shift+R)."
          : ("Save failed: " + ((e && e.message) || e)) };
      }
      try { await cloud.addLog(logEntry); } catch (_) {}
      try { await cloud.loadAll(); } catch (_) {}
    } else {
      row.id = "SPO-" + Date.now().toString(36); row.created_at = new Date().toISOString();
      if (file && !file_url) row.file_url = URL.createObjectURL(file);
      cache.supplierPos.unshift(row); local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true };
  }
  async function deleteSupplierPO(id, op) {
    const cur = (cache.supplierPos || []).find(s => String(s.id) === String(id));
    if (mode === "cloud") {
      if (cur && cur.file_path) { try { await sb.storage.from(SPO_BUCKET).remove([cur.file_path]); } catch (e) {} }
      await must(sb.from("supplier_pos").delete().eq("id", id), "supplier_pos"); await cloud.loadAll();
    } else {
      cache.supplierPos = cache.supplierPos.filter(s => String(s.id) !== String(id));
      local.addLog({ a: "Supplier PO deleted", d: cur ? (cur.vendor + " " + cur.po_num) : String(id), u: op, t: new Date().toISOString() }); local.save();
    }
    emit();
  }
  async function updateSupplierPO(id, patch, op) {
    if (mode === "cloud") {
      const r = await sb.from("supplier_pos").update(patch).eq("id", id).select();
      if (r && r.error) return { ok: false, msg: r.error.message || "update failed" };
      if (!r || !r.data || !r.data.length) return { ok: false, msg: "The PO was not updated." };
      await cloud.loadAll();
    } else {
      const s = (cache.supplierPos || []).find(x => String(x.id) === String(id));
      if (s) Object.assign(s, patch);
      local.save();
    }
    emit(); return { ok: true };
  }
  // ---------- Expected Receipts (per-line ship dates on supplier POs) ----------
  function poLinesRaw(po) { try { return typeof po.lines === "string" ? JSON.parse(po.lines || "[]") : (po.lines || []); } catch (e) { return []; } }
  // Flatten every supplier-PO line that carries a ship/expected date into one arrival list.
  function expectedReceipts() {
    const out = [];
    (cache.supplierPos || []).forEach(po => {
      poLinesRaw(po).forEach((l, i) => {
        const ship = String(l.ship || l.ship_date || l.expected || "").slice(0, 10);
        if (!ship) return;
        out.push({
          poId: po.id, po_num: po.po_num || "", vendor: po.vendor || "", idx: i,
          item: l.item || l.item_no || "", desc: l.desc || l.description || l.product || "",
          qty: l.qty || l.quantity || "", uom: l.uom || l.unit_of_measure || "",
          ship: ship, recv: !!(l.recv || l.received === true), recv_date: String(l.recv_date || "").slice(0, 10)
        });
      });
    });
    return out;
  }
  // ---- On-order quantities: how much of each item is already on a placed PO (ordered/partial),
  // net of what has been received. Lets the dashboard stop nagging to reorder something already inbound.
  function onOrderMap() {
    const m = {};
    (cache.pos || []).forEach(po => {
      const st = String(po.status || "").toLowerCase();
      if (st !== "ordered" && st !== "partial") return; // draft = not placed yet; received = done
      (po.lines || []).forEach(l => {
        const id = l.item_id; if (!id) return;
        const open = (Number(l.qty) || 0) - (Number(l.received) || 0);
        if (open > 0) m[id] = (m[id] || 0) + open;
      });
    });
    return m;
  }
  function onOrder(itemId) { return onOrderMap()[itemId] || 0; }
  // ---- Generic cloud key/value (syncs PO stages + short-dated dispositions to every screen) ----
  function kvGet(key) {
    if (cache.kv && cache.kv[key] != null) return cache.kv[key];
    try { const v = localStorage.getItem("kv-" + key); if (v != null) return v; } catch (e) {}
    return null;
  }
  async function kvSet(key, val) {
    cache.kv = cache.kv || {};
    const prev = cache.kv[key];
    cache.kv[key] = val;
    try { localStorage.setItem("kv-" + key, val); } catch (e) {}
    if (mode !== "cloud") { emit(); return { ok: true, where: "local" }; }
    try {
      const up = await sb.from("kv_status").upsert({ key: key, value: String(val), updated_at: new Date().toISOString() }).select();
      if (up && up.error) throw new Error(up.error.message || "not saved");
      const got = await sb.from("kv_status").select("value").eq("key", key).limit(1);
      if (got && got.error) throw new Error(got.error.message || "could not confirm");
      if (!got.data || !got.data.length || String(got.data[0].value) !== String(val)) throw new Error("saved value did not read back");
      emit();
      return { ok: true };
    } catch (e) {
      if (prev === undefined) delete cache.kv[key]; else cache.kv[key] = prev;
      try { if (prev === undefined) localStorage.removeItem("kv-" + key); else localStorage.setItem("kv-" + key, prev); } catch (e2) {}
      const msg = "Save failed: " + ((e && e.message) || e);
      toastErr(msg);
      return { ok: false, msg: msg };
    }
  }
  function kvCloudOn() { return !!cache.kvCloud; }
  // ---- SKU catalog overlay (curated image + Spanish contents/notes for the SKU Lookup) ----
  function skuCatalog() { return cache.skuCatalog || {}; }
  function skuCatalogGet(sku) { return (cache.skuCatalog || {})[String(sku || "").toUpperCase()] || null; }
  async function saveSkuCatalog(o) {
    const sku = String(o.sku || "").trim().toUpperCase(); if (!sku) return { ok: false, msg: "SKU required" };
    o.sku = sku; o.updated_at = new Date().toISOString();
    cache.skuCatalog = cache.skuCatalog || {};
    const prev = cache.skuCatalog[sku];
    const next = Object.assign({}, prev, o);
    if (mode !== "cloud") {
      cache.skuCatalog[sku] = next;
      try { localStorage.setItem("sku-catalog", JSON.stringify(cache.skuCatalog)); } catch (e) {}
      emit();
      return { ok: true, where: "local" };
    }
    const up = await sb.from("sku_catalog").upsert(next).select();
    if (up && up.error) {
      const msg = "SKU save failed: " + (up.error.message || "not saved");
      toastErr(msg);
      return { ok: false, msg: msg };
    }
    if (!up.data || !up.data.length) {
      const msg = "SKU save failed: not confirmed";
      toastErr(msg);
      return { ok: false, msg: msg };
    }
    cache.skuCatalog[sku] = up.data[0];
    emit();
    return { ok: true };
  }
  // ---- Quality CCP monitoring logs (allergen changeover / label check / metal detector) ----
  function qualityLogs() { return cache.qualityLogs || []; }
  async function addQualityLog(o) {
    o.id = "QL-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); o.created_at = new Date().toISOString();
    if (mode !== "cloud") {
      cache.qualityLogs = cache.qualityLogs || []; cache.qualityLogs.unshift(o);
      try { localStorage.setItem("quality-logs", JSON.stringify(cache.qualityLogs.slice(0, 500))); } catch (e) {}
      emit();
      return { ok: true, where: "local" };
    }
    const ins = await sb.from("quality_logs").insert({ id: o.id, data: o, created_at: o.created_at }).select();
    if (ins && ins.error) {
      const msg = "Quality log failed: " + (ins.error.message || "not saved");
      toastErr(msg);
      return { ok: false, msg: msg };
    }
    if (!ins.data || !ins.data.length) {
      const msg = "Quality log failed: not confirmed";
      toastErr(msg);
      return { ok: false, msg: msg };
    }
    cache.qualityLogs = cache.qualityLogs || []; cache.qualityLogs.unshift(o);
    emit();
    return { ok: true };
  }
  // ---- Production orders created in-app (Allen's digital PO) ----
  function prodOrdersCustom() { return cache.prodOrders || []; }
  async function addProdOrder(o) {
    o.id = o.po; o.created_at = new Date().toISOString();
    if (mode !== "cloud") {
      cache.prodOrders = cache.prodOrders || []; cache.prodOrders.unshift(o);
      try { localStorage.setItem("prodorders-custom", JSON.stringify(cache.prodOrders)); } catch (e) {}
      emit();
      return { ok: true, where: "local" };
    }
    const ins = await sb.from("production_orders").insert({ id: o.po, data: o, created_at: o.created_at }).select();
    if (ins && ins.error) {
      const msg = "Production order failed: " + (ins.error.message || "not saved");
      toastErr(msg);
      return { ok: false, msg: msg };
    }
    if (!ins.data || !ins.data.length) {
      const msg = "Production order failed: not confirmed";
      toastErr(msg);
      return { ok: false, msg: msg };
    }
    cache.prodOrders = cache.prodOrders || []; cache.prodOrders.unshift(o);
    emit();
    return { ok: true };
  }
  // Mark one PO line received (persists recv flag onto the line JSON) + logs it. Returns line info for notify.
  async function markLineReceived(poId, idx, op) {
    const po = (cache.supplierPos || []).find(x => String(x.id) === String(poId)); if (!po) return { ok: false };
    const lines = poLinesRaw(po); if (!lines[idx]) return { ok: false };
    lines[idx].recv = true; lines[idx].recv_date = new Date().toISOString().slice(0, 10);
    const desc = lines[idx].desc || lines[idx].item || "";
    const logEntry = { a: "PO item received", d: (po.vendor || "") + " " + (po.po_num || "") + " - " + desc + " (" + (lines[idx].qty || "") + " " + (lines[idx].uom || "") + ")", u: op || "", t: new Date().toISOString() };
    if (mode === "cloud") { await must(sb.from("supplier_pos").update({ lines: JSON.stringify(lines) }).eq("id", poId), "supplier_pos"); await cloud.addLog(logEntry); await cloud.loadAll(); }
    else { po.lines = JSON.stringify(lines); local.addLog(logEntry); local.save(); }
    emit();
    return { ok: true, vendor: po.vendor || "", po_num: po.po_num || "", desc: desc, qty: lines[idx].qty || "", uom: lines[idx].uom || "" };
  }
  // Email a Supplier PO to the vendor via the same Supabase Edge Function relay used for R&D
  // requests (which holds the Resend key). payload: { to, cc, subject, html }. Returns {ok, msg}.
  // Degrades gracefully: if the relay isn't configured/reachable, the UI falls back to mailto.
  async function emailPO(po, payload, op) {
    if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return { ok: false, msg: "not-configured" };
    const url = cfg.SUPABASE_URL.replace(/\/+$/, "") + "/functions/v1/send-rd-request";
    let resp;
    try {
      resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + cfg.SUPABASE_ANON_KEY, "apikey": cfg.SUPABASE_ANON_KEY },
        body: JSON.stringify(payload)
      });
    } catch (e) { return { ok: false, msg: "network" }; }
    if (resp.status === 404) return { ok: false, msg: "not-configured" };
    let body = {}; try { body = await resp.json(); } catch (e) {}
    if (!resp.ok || body.error) return { ok: false, msg: (body && (body.error || body.message)) || ("http " + resp.status) };
    const logEntry = { a: "Supplier PO emailed", d: ((po && po.vendor) || "") + " " + ((po && po.po_num) || "") + " -> " + (payload.to || ""), u: op, t: new Date().toISOString() };
    if (mode === "cloud") { await cloud.addLog(logEntry); } else { local.addLog(logEntry); local.save(); }
    return { ok: true, id: body.id || null };
  }

  // ---------- Order Docs (fulfilled-order paperwork, SPS-style archive) ----------
  const ODOC_BUCKET = "order-docs";
  async function createOrderDoc(rec, file, op) {
    let file_name = file ? file.name : "", file_path = "", file_url = "";
    if (mode === "cloud" && file) {
      try {
        const path = Date.now() + "_" + (file.name || "doc").replace(/[^\w.\-]+/g, "_");
        const up = await sb.storage.from(ODOC_BUCKET).upload(path, file, { upsert: false, contentType: file.type || undefined });
        if (up.error) return { ok: false, msg: up.error.message || "upload failed" };
        file_path = path;
        const pub = sb.storage.from(ODOC_BUCKET).getPublicUrl(path);
        file_url = (pub && pub.data && pub.data.publicUrl) || "";
      } catch (e) { return { ok: false, msg: String(e) }; }
    }
    const row = { customer: rec.customer || "", po_num: rec.po_num || "", doc_type: rec.doc_type || "",
      notes: rec.notes || "", file_name: file_name, file_path: file_path, file_url: file_url, uploaded_by: op || "" };
    const logEntry = { a: "Order doc", d: (row.customer || "") + " " + (row.po_num || "") + " " + (row.doc_type || "") + (file_name ? " [" + file_name + "]" : ""), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("order_docs").insert(row), "order_docs");
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      row.id = "ODC-" + Date.now().toString(36); row.created_at = new Date().toISOString();
      if (file && !file_url) row.file_url = URL.createObjectURL(file);
      cache.orderDocs.unshift(row); local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true };
  }
  async function deleteOrderDoc(id, op) {
    const cur = (cache.orderDocs || []).find(s => String(s.id) === String(id));
    if (mode === "cloud") {
      if (cur && cur.file_path) { try { await sb.storage.from(ODOC_BUCKET).remove([cur.file_path]); } catch (e) {} }
      await must(sb.from("order_docs").delete().eq("id", id), "order_docs"); await cloud.loadAll();
    } else {
      cache.orderDocs = cache.orderDocs.filter(s => String(s.id) !== String(id));
      local.addLog({ a: "Order doc deleted", d: cur ? (cur.customer + " " + cur.po_num) : String(id), u: op, t: new Date().toISOString() }); local.save();
    }
    emit();
  }
  function orderDocs() { return cache.orderDocs || []; }

  // ---------- Reference / SOP library (uploaded docs in Supabase Storage) ----------
  function referenceDocs() { return cache.refDocs || []; }
  async function createRefDoc(rec, file, op) {
    let file_name = file ? file.name : "", file_path = "", file_url = "";
    if (mode === "cloud" && file) {
      try {
        const path = "ref_" + Date.now() + "_" + Math.floor(Math.random() * 1000) + "_" + (file.name || "doc").replace(/[^\w.\-]+/g, "_");
        const up = await sb.storage.from(ODOC_BUCKET).upload(path, file, { upsert: false, contentType: file.type || undefined });
        if (up.error) return { ok: false, msg: up.error.message || "upload failed" };
        file_path = path;
        const pub = sb.storage.from(ODOC_BUCKET).getPublicUrl(path);
        file_url = (pub && pub.data && pub.data.publicUrl) || "";
      } catch (e) { return { ok: false, msg: String(e) }; }
    }
    const row = { title: rec.title || file_name || "Document", category: rec.category || "Other",
      notes: rec.notes || "", file_name: file_name, file_path: file_path, file_url: file_url, uploaded_by: op || "" };
    const logEntry = { a: "Reference doc", d: (row.category || "") + ": " + row.title, u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      const r = await sb.from("reference_docs").insert(row).select();
      if (r && r.error) return { ok: false, msg: r.error.message || "save failed" };
      if (r.data && r.data[0]) row.id = r.data[0].id;
      cache.refDocs.unshift(row); await cloud.addLog(logEntry);
    } else {
      row.id = "REF-" + Date.now().toString(36); row.created_at = new Date().toISOString();
      if (file && !file_url) row.file_url = URL.createObjectURL(file);
      cache.refDocs.unshift(row); local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true, doc: row };
  }
  async function deleteRefDoc(id, op) {
    const cur = (cache.refDocs || []).find(s => String(s.id) === String(id));
    if (mode === "cloud") {
      if (cur && cur.file_path) { try { await sb.storage.from(ODOC_BUCKET).remove([cur.file_path]); } catch (e) {} }
      await must(sb.from("reference_docs").delete().eq("id", id), "reference_docs");
    }
    cache.refDocs = (cache.refDocs || []).filter(s => String(s.id) !== String(id));
    if (mode !== "cloud") local.save();
    emit();
  }

  // ---------- Consumption (Mixing / P-Mac scan-out to production) ----------
  function consumption() { return cache.consumption || []; }
  async function consume(itemCode, qty, lot, dept, op) {
    itemCode = (itemCode || "").trim();
    const item = itemByCode(itemCode);
    const q = Number(qty) || 0;
    if (item && q > 0) { try { await adjustTotal(item, Math.max(onHand(item.id) - q, 0), op); } catch (e) {} }
    const row = { item_code: itemCode, item_name: item ? (item.name || item.flavor || "") : "", qty: q,
      lot: lot || "", department: dept || "", operator: op || "" };
    const logEntry = { a: "Consumed (" + dept + ")", d: itemCode + " x" + q + (lot ? "  lot " + lot : ""), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("consumption").insert(row), "consumption");
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      row.id = "CON-" + Date.now().toString(36); row.created_at = new Date().toISOString();
      cache.consumption.unshift(row); local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true, itemFound: !!item };
  }

  // ---------- Purchase Orders ----------
  function pad2(n) { return String(n).padStart(2, "0"); }
  function nextPONumber() {
    const d = new Date();
    const ymd = "" + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
    const n = (cache.pos || []).filter(p => (p.id || "").indexOf("PO-" + ymd) === 0).length + 1;
    return "PO-" + ymd + "-" + pad2(n);
  }
  // lines: [{ item_id, qty, cost }]
  async function createPO(supplierId, lines, expected, op) {
    const id = nextPONumber();
    const po = {
      id, supplier: supplierId, status: "draft",
      created: new Date().toISOString(), ordered: null, expected: expected || null, operator: op,
      lines: lines.map(l => ({ item_id: l.item_id, qty: Number(l.qty), cost: Number(l.cost) || 0, received: 0 }))
    };
    const logEntry = { a: "PO created", d: po.id + " " + supplierName(supplierId) + " (" + po.lines.length + " lines)", u: op, t: po.created };
    if (mode === "cloud") {
      await must(sb.from("purchase_orders").insert({ id: po.id, supplier: po.supplier, status: po.status, expected: po.expected, operator: op }), "purchase_orders");
      for (const l of po.lines) await must(sb.from("po_lines").insert({ po_id: po.id, item_id: l.item_id, qty: l.qty, cost: l.cost, received: 0 }), "po_lines");
      await cloud.addLog(logEntry);
      await cloud.loadAll();
    } else {
      cache.pos.unshift(po);
      local.addLog(logEntry);
      local.save();
    }
    emit();
    return po;
  }
  async function setPOStatus(poId, status, op) {
    const po = (cache.pos || []).find(p => p.id === poId);
    if (!po) return;
    const logEntry = { a: "PO " + status, d: poId + " " + supplierName(po.supplier), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      const patch = { status }; if (status === "ordered") patch.ordered = new Date().toISOString();
      await must(sb.from("purchase_orders").update(patch).eq("id", poId), "purchase_orders");
      await cloud.addLog(logEntry);
      await cloud.loadAll();
    } else {
      po.status = status; if (status === "ordered" && !po.ordered) po.ordered = new Date().toISOString();
      local.addLog(logEntry);
      local.save();
    }
    emit();
  }
  async function deletePO(poId, op) {
    if (mode === "cloud") {
      await must(sb.from("po_lines").delete().eq("po_id", poId), "po_lines");
      await must(sb.from("purchase_orders").delete().eq("id", poId), "purchase_orders");
      await cloud.loadAll();
    } else {
      cache.pos = cache.pos.filter(p => p.id !== poId);
      local.addLog({ a: "PO deleted", d: poId, u: op, t: new Date().toISOString() });
      local.save();
    }
    emit();
  }
  // receipts: { lineIndex: qtyReceivedNow }. Adds received stock to RECEIVING, closes when fully received.
  async function receivePO(poId, receipts, op) {
    const po = (cache.pos || []).find(p => p.id === poId);
    if (!po) return { ok: false, msg: "PO not found" };
    const deltas = []; let any = 0; const detail = [];
    po.lines.forEach((l, idx) => {
      let q = Number(receipts[idx] || 0);
      const outstanding = l.qty - l.received;
      if (q > outstanding) q = outstanding;
      if (!(q > 0)) return;
      planQtyDelta(resolveItemId(l.item_id), "RECEIVING", q).forEach(d => deltas.push(d));
      l.received += q; any += q;
      const it = cache.items.find(i => i.id === l.item_id);
      detail.push((it ? it.code : l.item_id) + " +" + fmt(q));
    });
    if (any <= 0) return { ok: false, msg: "Nothing to receive" };
    po.status = po.lines.every(l => l.received >= l.qty) ? "received" : "partial";
    const logEntry = { a: "PO receive", d: poId + ": " + detail.join(", ") + " -> RECEIVING (" + po.status + ")", u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      for (const d of deltas) await cloud.delta(d.item_id, d.location, d.delta, d.lot);
      for (const l of po.lines) await must(sb.from("po_lines").update({ received: l.received }).eq("po_id", poId).eq("item_id", l.item_id), "po_lines");
      await must(sb.from("purchase_orders").update({ status: po.status }).eq("id", poId), "purchase_orders");
      await cloud.addLog(logEntry);
      await cloud.loadAll();
    } else {
      deltas.forEach(d => local.delta(d.item_id, d.location, d.delta, d.lot));
      local.addLog(logEntry);
      local.save();
    }
    emit();
    return { ok: true, status: po.status };
  }

  async function resetDemo() {
    if (mode === "local") { local.reset(); emit(); }
  }

  // ---------- init ----------
  async function init() {
    if (initGate) return initGate;
    initGate = (async function () {
      if (cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && window.supabase) {
        try {
          sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
          await waitForAuthSession();
          await cloud.loadAll();
          if (!cache.items.length) { await cloud.seedAll(); await cloud.loadAll(); }  // first-run bootstrap
          mode = "cloud";
          cloud.subscribeRealtime();
          bindFocusRefresh();
          bindAuthReload();
          initDone = true;
          emit();
          return;
        } catch (e) {
          loadError = String(e && e.message || e || "Cloud init failed");
          console.warn("Cloud init failed, falling back to local:", e);
        }
      }
      mode = "local";
      local.loadOrSeed();
      initDone = true;
      emit();
    })();
    return initGate;
  }

  // ---- Demand lines (SPS 850 + ShipIQ import) ----
  const DMD_COLS = ["batch_id","batch_label","source","partner","po","dc","flavor","flavor_code","uom","qty","cases","bags","unit_price","due_date","load","status","notes","imported_by"];
  function cleanDmd(r) { const o = {}; DMD_COLS.forEach(k => { if (r[k] !== undefined) o[k] = r[k]; }); return o; }
  // Import a batch of demand rows. Idempotent per PO: any existing Open/New lines whose (source,po) is
  // in this batch are deleted first, so re-dropping an updated export replaces rather than duplicates.
  // v328 (TSO-15): a re-import never reopens or replaces a line that is already Complete (or any other
  // closed status). A batch row that matches a closed line on source + partner + PO + DC + flavor is
  // skipped, so the closed line keeps its status and no Open twin is created.
  function dmdKey(r) {
    return [r.source || "", r.partner || "", r.po || "", r.dc || "", r.flavor_code || r.flavor || ""]
      .map(function (x) { return String(x).trim().toLowerCase(); }).join("|");
  }
  function dmdOpenish(st) { st = String(st || "Open"); return st === "Open" || st === "New"; }
  async function importDemand(rows, meta, op) {
    meta = meta || {}; op = op || "";
    const batch_id = meta.batch_id || ("B-" + Date.now().toString(36));
    const label = meta.batch_label || new Date().toISOString().slice(0, 10);
    const now = new Date().toISOString();
    const clean = rows.map(r => Object.assign(cleanDmd(r), { batch_id, batch_label: label, status: r.status || "Open", imported_by: op }));
    const poKeys = {}; clean.forEach(r => { poKeys[(r.source || "") + "|" + (r.po || "")] = true; });
    let kept = 0;
    const keepClosed = function (closedRows) {
      const done = {};
      (closedRows || []).forEach(function (r) { if (!dmdOpenish(r.status)) done[dmdKey(r)] = true; });
      const out = clean.filter(function (r) { return !done[dmdKey(r)]; });
      kept = clean.length - out.length;
      return out;
    };
    let fresh = clean;
    if (mode === "cloud") {
      // remove prior Open/New lines for the same source|po (replace semantics); closed lines stay
      const keys = Object.keys(poKeys);
      const closed = [];
      for (const k of keys) {
        const [src, po] = k.split("|");
        await must(sb.from("demand_lines").delete().eq("source", src).eq("po", po).in("status", ["Open", "New"]), "demand_lines");
        const left = await sb.from("demand_lines").select("id,source,partner,po,dc,flavor,flavor_code,status").eq("source", src).eq("po", po).limit(5000);
        if (left.error) throw new Error("demand_lines: " + left.error.message);
        (left.data || []).forEach(function (r) { closed.push(r); });
      }
      fresh = keepClosed(closed);
      for (let i = 0; i < fresh.length; i += 100) await must(sb.from("demand_lines").insert(fresh.slice(i, i + 100)), "demand_lines");
      await cloud.addLog({ a: "Demand imported", d: label + " — " + fresh.length + " lines" + (kept ? " (" + kept + " already Complete, kept as is)" : ""), u: op, t: now });
      await cloud.loadAll();
    } else {
      cache.demandLines = (cache.demandLines || []).filter(r => !(dmdOpenish(r.status) && poKeys[(r.source || "") + "|" + (r.po || "")]));
      fresh = keepClosed(cache.demandLines.filter(r => poKeys[(r.source || "") + "|" + (r.po || "")]));
      fresh.forEach(c => { c.id = "DMD-" + Math.random().toString(36).slice(2, 9); c.created_at = now; cache.demandLines.unshift(c); });
      local.addLog({ a: "Demand imported", d: label + " — " + fresh.length + " lines" + (kept ? " (" + kept + " already Complete, kept as is)" : ""), u: op, t: now });
      local.save();
    }
    emit(); return { ok: true, count: fresh.length, kept: kept, batch_id };
  }
  function demandApi() { return (typeof window !== "undefined" && window.DEMAND) ? window.DEMAND : null; }
  async function reconcileDemandOpen(rows, meta, op) {
    meta = meta || {}; op = op || "";
    const api = demandApi();
    if (!api || typeof api.reconcileOpen !== "function") return { ok: false, msg: "reconcile is not loaded" };
    const today = meta.today || (api.denverToday ? api.denverToday() : new Date().toISOString().slice(0, 10));
    const plan = api.reconcileOpen(cache.demandLines || [], rows || [], { staged: cache.demandPoStage || [], today: today });
    if (plan.refused) return { ok: false, msg: "The export has no lines. Open demand was not changed.", plan: plan };
    if (typeof api.blankDcDuplicates === "function") {
      const dupes = api.blankDcDuplicates(cache.demandLines || [], { staged: cache.demandPoStage || [], today: today });
      const seen = {};
      plan.close.forEach(function (c) { seen[String(c.id)] = c; });
      dupes.forEach(function (c) {
        const prev = seen[String(c.id)];
        if (!prev) { plan.close.push(c); seen[String(c.id)] = c; return; }
        if (c.reason === "merged-duplicate" && prev.reason !== "sps-closed") {
          prev.reason = "merged-duplicate";
          prev.notes = c.notes;
        }
      });
    }
    const before = api.openCensus ? api.openCensus(cache.demandLines || []) : null;
    const batch_id = meta.batch_id || ("SPS-UI-" + today);
    const label = meta.batch_label || ("SPS UI " + today);
    const now = new Date().toISOString();
    const reviewN = plan.review ? plan.review.length : 0;
    const logEntry = { a: "Demand reconciled", d: label + " insert " + plan.insert.length + ", update " + plan.update.length + ", close " + plan.close.length + ", review " + reviewN, u: op, t: now };
    function applyCache() {
      plan.close.forEach(function (c) {
        const row = (cache.demandLines || []).find(function (x) { return String(x.id) === String(c.id); });
        if (!row) return;
        row.status = "Complete";
        row.notes = c.notes;
      });
      plan.update.forEach(function (u) {
        const row = (cache.demandLines || []).find(function (x) { return String(x.id) === String(u.id); });
        if (!row) return;
        row.qty = u.qty; row.cases = u.cases; row.bags = u.bags;
        if (u.due_date) row.due_date = u.due_date;
        if (u.uom) row.uom = u.uom;
        if (u.dc) row.dc = u.dc;
        row.batch_id = batch_id; row.batch_label = label;
      });
      plan.insert.forEach(function (r) {
        const row = Object.assign({}, r, {
          id: "DMD-" + Math.random().toString(36).slice(2, 9),
          batch_id: batch_id, batch_label: label, status: "Open",
          source: r.source || "SPS", imported_by: op, created_at: now
        });
        (cache.demandLines = cache.demandLines || []).unshift(row);
      });
    }
    if (mode === "cloud") {
      for (const c of plan.close) await must(sb.from("demand_lines").update({ status: "Complete", notes: c.notes }).eq("id", c.id), "demand_lines");
      for (const u of plan.update) {
        const patch = { qty: u.qty, cases: u.cases, bags: u.bags, batch_id: batch_id, batch_label: label };
        if (u.due_date) patch.due_date = u.due_date;
        if (u.uom) patch.uom = u.uom;
        if (u.dc) patch.dc = u.dc;
        await must(sb.from("demand_lines").update(patch).eq("id", u.id), "demand_lines");
      }
      const clean = plan.insert.map(function (r) {
        return Object.assign(cleanDmd(r), {
          batch_id: batch_id, batch_label: label, status: "Open",
          source: r.source || "SPS", imported_by: op, notes: r.notes || ""
        });
      });
      for (let i = 0; i < clean.length; i += 100) await must(sb.from("demand_lines").insert(clean.slice(i, i + 100)), "demand_lines");
      await cloud.addLog(logEntry);
      await cloud.loadAll();
    } else {
      applyCache();
      local.addLog(logEntry);
      local.save();
    }
    const afterLines = cache.demandLines || [];
    const after = api.openCensus ? api.openCensus(afterLines) : null;
    if (before && after) {
      const snap = { at: now, current: Object.assign({ at: now }, after), previous: Object.assign({ at: now }, before) };
      try { await kvSet("demand:open-snapshot", JSON.stringify(snap)); } catch (e) {}
    }
    emit();
    return { ok: true, plan: plan, batch_id: batch_id, before: before, after: after };
  }
  async function saveDemandPoStage(rec, email) {
    if (!stageEditorEmail(email)) return { ok: false, reason: "forbidden" };
    rec = rec || {};
    const partner = String(rec.partner || "").trim();
    const po = String(rec.po || "").trim();
    if (!partner || !po) return { ok: false, reason: "missing" };
    const who = String(email || (window.POLINES && POLINES.currentEmail ? POLINES.currentEmail() : "") || "");
    const row = {
      partner: partner,
      po: po,
      pickup_date: rec.pickup_date ? String(rec.pickup_date).slice(0, 10) : null,
      note: String(rec.note || ""),
      updated_at: new Date().toISOString(),
      updated_by: who
    };
    if (mode === "cloud") {
      await must(sb.from("demand_po_stage").upsert(row, { onConflict: "partner,po" }), "demand_po_stage");
      await cloud.loadAll();
    } else {
      cache.demandPoStage = (cache.demandPoStage || []).filter(r => !(r.partner === partner && r.po === po));
      cache.demandPoStage.push(Object.assign({}, row, { pickup_date: row.pickup_date || "" }));
      local.save();
    }
    emit();
    return { ok: true };
  }
  async function clearDemandPoStage(partner, po, email) {
    if (!stageEditorEmail(email)) return { ok: false, reason: "forbidden" };
    partner = String(partner || "").trim();
    po = String(po || "").trim();
    if (!partner || !po) return { ok: false, reason: "missing" };
    if (mode === "cloud") {
      await must(sb.from("demand_po_stage").delete().eq("partner", partner).eq("po", po), "demand_po_stage");
      await cloud.loadAll();
    } else {
      cache.demandPoStage = (cache.demandPoStage || []).filter(r => !(r.partner === partner && r.po === po));
      local.save();
    }
    emit();
    return { ok: true };
  }
  async function deductCashewEvents(events, op) {
    var CS = (typeof globalThis !== "undefined" && globalThis.CASHEW_SHIP) || null;
    if (!CS || !events || !events.length) return { ok: true, groups: 0 };
    var seen = {};
    for (var i = 0; i < events.length; i++) {
      var mark = CS.marker(events[i].key);
      var hit = false;
      if (mode === "cloud" && sb) {
        const q = await sb.from("transactions").select("id").ilike("detail", "%" + mark + "%").limit(1);
        hit = !!(q && q.data && q.data.length);
      } else {
        hit = (cache.log || []).some(function (row) { return String(row.d || "").indexOf(mark) >= 0; });
      }
      if (hit) seen[events[i].key] = 1;
    }
    var planned = CS.plan(events, cache.stock || [], seen);
    for (var g = 0; g < planned.groups.length; g++) {
      var group = planned.groups[g];
      var deltas = group.takes.map(function (t) {
        return { item_id: t.item_id, location: t.location, delta: -t.qty, lot: t.lot || null };
      });
      await applyDeltas(deltas, {
        a: "Cashew shipped",
        d: group.note + " " + CS.marker(group.key),
        u: op || "cashew-ship",
        t: new Date().toISOString()
      });
    }
    return { ok: true, groups: planned.groups.length };
  }
  async function setDemandStatus(id, status, op) {
    const cur = (cache.demandLines || []).find(x => String(x.id) === String(id));
    const logEntry = { a: "Demand " + status, d: cur ? (cur.partner + " " + cur.po + " " + cur.flavor) : String(id), u: op, t: new Date().toISOString() };
    var closing = (status === "Shipped" || status === "Complete") && cur && (cur.status === "Open" || cur.status === "New" || !cur.status);
    if (closing && globalThis.CASHEW_SHIP) {
      var ev = globalThis.CASHEW_SHIP.eventFromDemand(cur, new Date().toISOString());
      if (ev) await deductCashewEvents([ev], op);
    }
    if (mode === "cloud") { await must(sb.from("demand_lines").update({ status }).eq("id", id), "demand_lines"); await cloud.addLog(logEntry); await cloud.loadAll(); }
    else { if (cur) cur.status = status; local.addLog(logEntry); local.save(); }
    emit(); return { ok: true };
  }
  async function shipDemandPO(source, po, op) {
    const rows = (cache.demandLines || []).filter(r => r.source === source && r.po === po && r.status === "Open");
    if (globalThis.CASHEW_SHIP) {
      var nowIso = new Date().toISOString();
      var events = rows.map(function (r) { return globalThis.CASHEW_SHIP.eventFromDemand(r, nowIso); }).filter(Boolean);
      if (events.length) await deductCashewEvents(events, op);
    }
    if (mode === "cloud") { await must(sb.from("demand_lines").update({ status: "Shipped" }).eq("source", source).eq("po", po).eq("status", "Open"), "demand_lines"); await cloud.addLog({ a: "Demand PO shipped", d: source + " " + po + " (" + rows.length + " lines)", u: op, t: new Date().toISOString() }); await cloud.loadAll(); }
    else { rows.forEach(r => r.status = "Shipped"); local.addLog({ a: "Demand PO shipped", d: source + " " + po, u: op, t: new Date().toISOString() }); local.save(); }
    emit(); return { ok: true, count: rows.length };
  }
  async function clearDemandBatch(batch_id, op) {
    if (mode === "cloud") { await must(sb.from("demand_lines").delete().eq("batch_id", batch_id), "demand_lines"); await cloud.loadAll(); }
    else { cache.demandLines = (cache.demandLines || []).filter(r => r.batch_id !== batch_id); local.save(); }
    emit(); return { ok: true };
  }
  async function clearAllDemand(op) {
    if (mode === "cloud") { await must(sb.from("demand_lines").delete().neq("id", "00000000-0000-0000-0000-000000000000"), "demand_lines"); await cloud.loadAll(); }
    else { cache.demandLines = []; local.save(); }
    emit(); return { ok: true };
  }

  // ---- Production output (per-department, per-shift actual output logging) ----
  async function addProdOutput(rec, op) {
    const row = {
      prod_date: rec.prod_date || new Date().toISOString().slice(0, 10),
      dept: rec.dept || "", shift: Number(rec.shift) || 1, flavor: rec.flavor || "",
      bags: Number(rec.bags) || 0, cases: Number(rec.cases) || 0, entered_by: op || ""
    };
    const logEntry = { a: "Production logged (" + row.dept + " S" + row.shift + ")", d: (row.flavor ? row.flavor + " " : "") + (row.bags ? row.bags + " bags " : "") + (row.cases ? row.cases + " cases" : ""), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      const r = await sb.from("production_output").insert(row).select();
      if (r && r.error) return { ok: false, msg: r.error.message || "save failed (is the production_output table created?)" };
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      row.id = "PRO-" + Date.now().toString(36); row.created_at = new Date().toISOString();
      (cache.prodOut = cache.prodOut || []).unshift(row); local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true };
  }
  async function deleteProdOutput(id, op) {
    if (mode === "cloud") { await must(sb.from("production_output").delete().eq("id", id), "production_output"); await cloud.loadAll(); }
    else { cache.prodOut = (cache.prodOut || []).filter(r => String(r.id) !== String(id)); local.save(); }
    emit(); return { ok: true };
  }

  // ---- Line status ("Now Running" floor board — Mixing / P-Mac machines, operator-named + additive) ----
  function lineLocalId() { return "LS-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1000); }
  async function addMachine(rec, op) {
    const list = cache.lineStatus || [];
    const maxSort = list.filter(r => r.area === rec.area).reduce((m, r) => Math.max(m, Number(r.sort) || 0), 0);
    const row = { area: rec.area || "", machine: rec.machine || "", flavor: "", size: "", status: "idle", done: 0, goal: 0, sort: maxSort + 1, updated_by: op || "" };
    const logEntry = { a: "Machine added", d: row.area + " - " + row.machine, u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      const r = await sb.from("line_status").insert(row).select();
      if (r && r.error) return { ok: false, msg: r.error.message || "save failed (is the line_status table created?)" };
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      row.id = lineLocalId(); row.updated_at = new Date().toISOString();
      (cache.lineStatus = cache.lineStatus || []).push(row); local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true };
  }
  // patch: { flavor?, size?, status? }
  async function setLineStatus(id, patch, op) {
    const existing = (cache.lineStatus || []).find(r => String(r.id) === String(id));
    const row = { updated_by: op || "", updated_at: new Date().toISOString() };
    if (patch.flavor !== undefined) row.flavor = patch.flavor;
    if (patch.size !== undefined) row.size = patch.size;
    if (patch.status !== undefined) row.status = patch.status;
    if (patch.done !== undefined) row.done = Math.max(0, Number(patch.done) || 0);
    if (patch.goal !== undefined) row.goal = Math.max(0, Number(patch.goal) || 0);
    const logEntry = { a: "Line status", d: (existing ? existing.machine : String(id)) + ": " + (row.flavor !== undefined ? row.flavor : (existing ? existing.flavor : "") || "") + " " + (row.status || (existing ? existing.status : "")), u: op, t: row.updated_at };
    if (mode === "cloud") {
      const r = await sb.from("line_status").update(row).eq("id", id).select();
      if (r && r.error) return { ok: false, msg: r.error.message || "save failed" };
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      if (existing) Object.assign(existing, row);
      local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true };
  }
  async function deleteMachine(id, op) {
    if (mode === "cloud") { await must(sb.from("line_status").delete().eq("id", id), "line_status"); await cloud.loadAll(); }
    else { cache.lineStatus = (cache.lineStatus || []).filter(r => String(r.id) !== String(id)); local.save(); }
    emit(); return { ok: true };
  }

  // ---- Returns log (major-customer + e-commerce, with duplicate prevention) ----
  const RTL_COLS = ["channel","marketplace","return_date","customer","shipment_id","ship_address","product","item_code","flavor","upc","add_upc","tracking","qty","is_kit","kit_sku","reason","condition","disposition","restocked","dup_key","order_ref","received_by","notes","status","inspected_by","inspected_at","disposed_at","stock_item_id","stock_qty","stock_loc","stock_moves","qty_hold","qty_release","qty_scrap","qty_other"];
  function cleanRtl(r) { const o = {}; RTL_COLS.forEach(k => { if (r[k] !== undefined) o[k] = r[k]; }); return o; }
  function returnDupKey(rec) {
    // one order/tracking can hold many returned items, so the dedup key is per (order-ref + item + date)
    const ref = (rec.tracking || rec.shipment_id || rec.order_ref || rec.customer || "").toString().trim().toLowerCase();
    const item = (rec.item_code || rec.kit_sku || rec.product || "").toString().trim().toLowerCase();
    const k = (ref + "|" + item + "|" + (rec.return_date || "")).toString().trim().toLowerCase();
    return k;
  }
  function findReturnDup(dupKey) {
    if (!dupKey) return null;
    return (cache.returnsLog || []).find(r => (r.dup_key || "").toLowerCase() === dupKey) || null;
  }
  // addReturn: writes a return record. If its dup_key already exists and !force, returns {ok:false,dup,existing}.
  async function addReturn(rec, op, force) {
    const row = cleanRtl(rec);
    row.dup_key = returnDupKey(rec);
    if (!force) { const ex = findReturnDup(row.dup_key); if (ex) return { ok: false, dup: true, existing: ex }; }
    row.received_by = op || row.received_by || ""; row.qty = Number(row.qty) || 0; row.is_kit = !!row.is_kit; row.restocked = !!row.restocked;
    ["qty_hold", "qty_release", "qty_scrap", "qty_other"].forEach(function (k) { if (row[k] !== undefined) row[k] = Number(row[k]) || 0; });
    if (row.stock_qty !== undefined && row.stock_qty !== null && row.stock_qty !== "") row.stock_qty = Number(row.stock_qty) || 0;
    const now = new Date().toISOString();
    const logEntry = { a: "Return logged", d: (row.channel === "ecom" ? "E-Com " : "") + (row.product || row.item_code || "") + " x" + row.qty + (row.status ? " [" + row.status + "]" : "") + (row.tracking ? " [" + row.tracking + "]" : ""), u: op, t: now };
    let newId = null;
    if (mode === "cloud") {
      const ins = await must(sb.from("returns_log").insert(row).select("id"), "returns_log");
      newId = ins.data && ins.data[0] && ins.data[0].id;
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      row.id = "RTN-" + Date.now().toString(36); newId = row.id; row.created_at = now;
      cache.returnsLog.unshift(row); local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true, id: newId };
  }
  async function updateReturn(id, rec, op) {
    const row = cleanRtl(rec || {});
    ["qty_hold", "qty_release", "qty_scrap", "qty_other", "qty"].forEach(function (k) { if (row[k] !== undefined) row[k] = Number(row[k]) || 0; });
    if (row.stock_qty !== undefined && row.stock_qty !== null && row.stock_qty !== "") row.stock_qty = Number(row.stock_qty) || 0;
    if (row.restocked !== undefined) row.restocked = !!row.restocked;
    if (row.is_kit !== undefined) row.is_kit = !!row.is_kit;
    const logEntry = { a: "Return updated", d: (row.product || row.item_code || id) + (row.disposition ? " [" + row.disposition + "]" : "") + (row.status ? " " + row.status : ""), u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      await must(sb.from("returns_log").update(row).eq("id", id), "returns_log");
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      const cur = (cache.returnsLog || []).find(r => String(r.id) === String(id));
      if (cur) Object.assign(cur, row);
      local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true };
  }
  async function deleteReturn(id, op) {
    if (mode === "cloud") { await must(sb.from("returns_log").delete().eq("id", id), "returns_log"); await cloud.loadAll(); }
    else { cache.returnsLog = (cache.returnsLog || []).filter(r => String(r.id) !== String(id)); local.save(); }
    emit(); return { ok: true };
  }

  // ---- E-Com Demand (ShipStation "Product Sales" snapshot -> bags-needed-per-flavor, window.ECOM) ----
  // meta: { period_days, source_label }. Replaces the whole snapshot (clear + insert) so re-loading an
  // updated export always reflects the latest period rather than piling up old rows.
  async function addEcomDemand(rows, meta, op) {
    meta = meta || {}; op = op || "";
    const now = new Date().toISOString();
    const periodDays = Number(meta.period_days) || 0;
    const sourceLabel = meta.source_label || "";
    const clean = rows.map(r => ({
      flavor: r.flavor || "", size: r.size || "", bags: Number(r.bags) || 0,
      period_days: periodDays, avg_day: Number(r.avg_day) || 0,
      source_label: sourceLabel, updated_at: now
    }));
    const logEntry = { a: "E-Com demand loaded", d: (sourceLabel || "") + " — " + clean.length + " lines (" + periodDays + "d)", u: op, t: now };
    if (mode === "cloud") {
      await must(sb.from("ecom_demand").delete().neq("id", "00000000-0000-0000-0000-000000000000"), "ecom_demand");
      for (let i = 0; i < clean.length; i += 100) {
        const r = await sb.from("ecom_demand").insert(clean.slice(i, i + 100));
        if (r && r.error) return { ok: false, msg: r.error.message || "save failed (is the ecom_demand table created?)" };
      }
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      cache.ecomDemand = clean.map(c => Object.assign({ id: "ECD-" + Math.random().toString(36).slice(2, 9) }, c));
      local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true, count: clean.length };
  }
  async function clearEcomDemand(op) {
    if (mode === "cloud") { await must(sb.from("ecom_demand").delete().neq("id", "00000000-0000-0000-0000-000000000000"), "ecom_demand"); await cloud.loadAll(); }
    else { cache.ecomDemand = []; local.save(); }
    emit(); return { ok: true };
  }

  // ---- Daily Fulfillment tracker (manual backup/double-check while automation is built out) ----
  // One row per day (upsert on fdate): E-Com labels per employee + Amazon FBA units->bags per SKU + notes.
  async function saveFulfillmentDaily(rec, op) {
    const ecomRows = (rec.ecom_labels || []).filter(r => r && (r.employee || Number(r.labels) > 0))
      .map(r => ({ employee: r.employee || "", labels: Number(r.labels) || 0 }));
    const amzRows = (rec.amazon || []).filter(r => r && (r.sku || Number(r.units) > 0))
      .map(r => ({ sku: r.sku || "", units: Number(r.units) || 0, bags: Number(r.bags) || 0 }));
    const ecomTotal = ecomRows.reduce((s, r) => s + (Number(r.labels) || 0), 0);
    const amzUnits = amzRows.reduce((s, r) => s + (Number(r.units) || 0), 0);
    const amzBags = amzRows.reduce((s, r) => s + (Number(r.bags) || 0), 0);
    const row = {
      fdate: rec.fdate, ecom_labels: JSON.stringify(ecomRows), amazon: JSON.stringify(amzRows),
      ecom_total: ecomTotal, amazon_units: amzUnits, amazon_bags: amzBags,
      notes: rec.notes || "", entered_by: op || ""
    };
    const logEntry = { a: "Daily Fulfillment saved", d: row.fdate + " - " + L_ecomLabel(ecomTotal) + ", " + amzUnits + " Amazon units (" + amzBags + " bags)", u: op, t: new Date().toISOString() };
    if (mode === "cloud") {
      const r = await sb.from("fulfillment_daily").upsert(row, { onConflict: "fdate" }).select();
      if (r && r.error) {
        // Fallback for a table without a unique constraint on fdate yet: delete any existing row for
        // this date, then insert fresh, so re-saving a day still updates it instead of erroring out.
        await must(sb.from("fulfillment_daily").delete().eq("fdate", row.fdate), "fulfillment_daily");
        const r2 = await sb.from("fulfillment_daily").insert(row).select();
        if (r2 && r2.error) return { ok: false, msg: r2.error.message || "save failed (is the fulfillment_daily table created?)" };
      }
      await cloud.addLog(logEntry); await cloud.loadAll();
    } else {
      cache.fulfillmentDaily = cache.fulfillmentDaily || [];
      const existing = cache.fulfillmentDaily.find(x => x.fdate === row.fdate);
      if (existing) Object.assign(existing, row);
      else { row.id = "FD-" + Date.now().toString(36); row.created_at = new Date().toISOString(); cache.fulfillmentDaily.unshift(row); }
      local.addLog(logEntry); local.save();
    }
    emit(); return { ok: true, ecom_total: ecomTotal, amazon_units: amzUnits, amazon_bags: amzBags };
  }
  function L_ecomLabel(n) { return n + " e-com labels"; }
  function fdNum(v) {
    if (v == null || v === "") return null;
    const n = Number(v);
    return isFinite(n) ? Math.round(n) : null;
  }
  function fdJson(v) {
    if (v == null || v === "") return null;
    if (typeof v === "string") {
      try { return JSON.parse(v); } catch (e) { return null; }
    }
    return v;
  }

  // Raw-material expiration only. Seasoning, seed, oil, and stevia.
  // Finished goods keep trace_labels.exp. This never changes qty.
  function rawExpiresCategory(cat) {
    const c = String(cat || "").toLowerCase().replace(/[\s_-]+/g, "");
    return c === "seed" || c === "seeds" || c === "seasoning" || c === "oil" || c === "stevia";
  }
  function rawLotKey(lot) {
    return String(lot || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  }
  function rawExpiresMissing(error) {
    const msg = (error && (error.message || error.details)) || "";
    return /expires_on|schema cache/i.test(String(msg));
  }
  // opts: { itemId, lot, location, expiresOn, recvId, stockOnly, quiet }
  // expiresOn "" clears the date. A missing column returns { missing: true }
  // and does not throw, so Receive still saves the receipt.
  async function setRawExpires(opts) {
    opts = opts || {};
    const item = opts.itemId ? (cache.items.find(i => i.id === opts.itemId || i.code === opts.itemId) || null) : null;
    if (item && !rawExpiresCategory(item.category)) return { ok: false, skipped: true };
    let value = null;
    if (opts.expiresOn) {
      const m = String(opts.expiresOn).match(/^(\d{4}-\d{2}-\d{2})/);
      if (!m) return { ok: false, msg: "Enter a date" };
      value = m[1];
    } else if (opts.expiresOn !== "" && opts.expiresOn !== null) {
      return { ok: false, msg: "Enter a date" };
    }
    const ids = new Set();
    if (item) { ids.add(item.id); if (item.code) ids.add(item.code); }
    else if (opts.itemId) ids.add(opts.itemId);
    const lotKey = rawLotKey(opts.lot);
    const canStock = !!(item && rawExpiresCategory(item.category));
    if (!canStock && !opts.recvId) return { ok: false, skipped: true };
    const stockScope = canStock ? cache.stock.filter(r => {
      if (!ids.has(r.item_id)) return false;
      if (rawLotKey(r.lot) !== lotKey) return false;
      // A blank lot is one pile. Do not stamp every unlotted location.
      if (!lotKey) return !!opts.location && r.location === opts.location;
      return true;
    }) : [];
    let recvScope = [];
    if (!opts.stockOnly) {
      if (opts.recvId) {
        recvScope = (cache.receivingLog || []).filter(r => String(r.id) === String(opts.recvId));
      } else if (lotKey && canStock) {
        recvScope = (cache.receivingLog || []).filter(r => ids.has(r.item_id) && rawLotKey(r.lot) === lotKey);
      }
    }
    if (mode === "cloud") {
      for (const r of stockScope) {
        const res = await sb.from("stock").update({ expires_on: value }).eq("item_id", r.item_id).eq("location", r.location).eq("lot", r.lot == null ? "" : r.lot);
        if (res && res.error) {
          if (rawExpiresMissing(res.error)) return { ok: false, missing: true, msg: res.error.message || "" };
          return { ok: false, msg: res.error.message || "Expiration date was not saved" };
        }
      }
      for (const r of recvScope) {
        const res = await sb.from("receiving_log").update({ expires_on: value }).eq("id", r.id);
        if (res && res.error) {
          if (rawExpiresMissing(res.error)) return { ok: false, missing: true, msg: res.error.message || "" };
          return { ok: false, msg: res.error.message || "Expiration date was not saved" };
        }
      }
    }
    stockScope.forEach(r => { r.expires_on = value; });
    recvScope.forEach(r => { r.expires_on = value; });
    if (lotKey && value) lotExpMemo[(item ? item.id : opts.itemId) + "\n" + (opts.lot || "")] = value;
    if (mode !== "cloud") local.save();
    if (!opts.quiet) emit();
    return { ok: true, stock: stockScope.length, log: recvScope.length };
  }

  // Dock COA presence. yes / no / na. The PDF stays in the Vendor COA folder.
  // No on seed, seasoning, maltodextrin, oil, or stevia goes on QA Hold
  // (hold_log + on_hold, and RECEIVING qty moves to QA-HOLD).
  // A missing coa_* column returns { missing: true } and does not throw.
  const COA_HOLD_REASON = "COA not received at the dock";
  function coaNorm(v) {
    const s = String(v == null ? "" : v).trim().toLowerCase().replace(/[^a-z]/g, "");
    if (s === "y" || s === "yes") return "yes";
    if (s === "n" || s === "no") return "no";
    if (s === "na" || s === "notapplicable") return "na";
    return "";
  }
  function coaCat(cat) {
    return String(cat || "").toLowerCase().replace(/[\s_-]+/g, "");
  }
  function coaBlob(it) {
    return coaCat([it && it.id, it && it.code, it && it.name, it && it.flavor].join(" "));
  }
  function coaIsMalto(it) {
    if (!it) return false;
    const c = coaCat(it.category);
    if (c === "adhesion" || c === "maltodextrin" || c === "malto") return true;
    const h = coaBlob(it);
    return h.indexOf("maltodextrin") >= 0 || h.indexOf("malto") >= 0 || h.indexOf("adhesion") >= 0 || h.indexOf("clintose") >= 0;
  }
  function coaIsOilStevia(it) {
    if (!it) return false;
    const c = coaCat(it.category);
    if (c === "oil" || c === "stevia") return true;
    const id = coaCat(it.code || it.id);
    if (id === "oil" || id === "stevia") return true;
    return coaCat(it.name) === "oil" || coaCat(it.name) === "stevia";
  }
  function coaTracked(it) {
    if (!it) return false;
    if (coaIsMalto(it) || coaIsOilStevia(it)) return true;
    const c = coaCat(it.category);
    return c === "seed" || c === "seeds" || c === "seasoning" || c === "oil" || c === "stevia" || c === "adhesion";
  }
  function coaHighRisk(it) {
    return !!coaTracked(it);
  }
  function coaMissing(error) {
    const msg = (error && (error.message || error.details || error.hint)) || error || "";
    return /coa_received|coa_note|coa_by|coa_at|coa_release|schema cache|PGRST204/i.test(String(msg));
  }
  function coaNoteTrim(v) {
    return String(v == null ? "" : v).trim().slice(0, 160);
  }
  function coaUuid(s) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(s || ""));
  }
  function coaIds(itemId) {
    const ids = new Set();
    if (itemId) ids.add(itemId);
    const item = itemId ? (cache.items.find(i => i.id === itemId || i.code === itemId) || null) : null;
    if (item) {
      if (item.id) ids.add(item.id);
      if (item.code) ids.add(item.code);
    }
    return { ids: ids, item: item };
  }
  function coaApply(row, patch) {
    if (!row || !patch) return;
    Object.keys(patch).forEach(k => { row[k] = patch[k]; });
  }
  function coaStockScope(itemId, lot, location) {
    const found = coaIds(itemId);
    const key = rawLotKey(lot);
    const rows = cache.stock.filter(r => {
      if (!found.ids.has(r.item_id)) return false;
      if (rawLotKey(r.lot) !== key) return false;
      if (!key) return r.location === "QA-HOLD" || r.location === "RECEIVING" || (!!location && r.location === location);
      return true;
    });
    return { found: found, rows: rows, key: key };
  }
  // opts: { itemId, lot, location, coaReceived, coaNote, coaBy, coaAt, recvId, stockOnly, clearRelease, quiet }
  // Blank coaReceived clears the answer. clearRelease drops a previous Quality release
  // when the dock marks No again. A missing column does not block the receipt.
  async function setRawCoa(opts) {
    opts = opts || {};
    const found = coaIds(opts.itemId);
    const item = found.item;
    if (item && !coaTracked(item) && !opts.recvId) return { ok: false, skipped: true };
    const value = coaNorm(opts.coaReceived);
    if (opts.coaReceived && !value) return { ok: false, msg: "COA received must be Yes, No, or N/A" };
    const note = coaNoteTrim(opts.coaNote);
    const by = String(opts.coaBy || "").trim().slice(0, 80);
    let at = opts.coaAt || null;
    if (value && !at) at = new Date().toISOString();
    if (!value) at = null;
    const patch = {
      coa_received: value || null,
      coa_note: note,
      coa_by: value ? by : "",
      coa_at: value ? at : null
    };
    if (opts.clearRelease) {
      patch.coa_released_by = "";
      patch.coa_released_at = null;
      patch.coa_release_note = "";
    }
    const scoped = (item && coaTracked(item)) ? coaStockScope(opts.itemId, opts.lot, opts.location) : { rows: [] };
    const stockScope = opts.skipStock ? [] : scoped.rows;
    let recvScope = [];
    if (!opts.stockOnly) {
      const tracked = !!(item && coaTracked(item));
      if (window.RECVMATCH && typeof RECVMATCH.receivingLogCoaScope === "function") {
        recvScope = RECVMATCH.receivingLogCoaScope(cache.receivingLog, {
          recvId: opts.recvId || "",
          itemIds: (opts.recvId || tracked) ? Array.from(found.ids) : [],
          lot: tracked ? (opts.lot || "") : ""
        });
      } else if (opts.recvId) recvScope = (cache.receivingLog || []).filter(r => String(r.id) === String(opts.recvId));
      else if (scoped.key && item && coaTracked(item)) recvScope = (cache.receivingLog || []).filter(r => found.ids.has(r.item_id) && rawLotKey(r.lot) === scoped.key);
    }
    if (mode === "cloud") {
      for (const r of stockScope) {
        const res = await sb.from("stock").update(patch).eq("item_id", r.item_id).eq("location", r.location).eq("lot", r.lot == null ? "" : r.lot);
        if (res && res.error) {
          if (coaMissing(res.error)) return { ok: false, missing: true, msg: res.error.message || "" };
          return { ok: false, msg: res.error.message || "COA answer was not saved" };
        }
      }
      for (const r of recvScope) {
        const res = await sb.from("receiving_log").update(patch).eq("id", r.id);
        if (res && res.error) {
          if (coaMissing(res.error)) return { ok: false, missing: true, msg: res.error.message || "" };
          return { ok: false, msg: res.error.message || "COA answer was not saved" };
        }
      }
    }
    stockScope.forEach(r => coaApply(r, patch));
    recvScope.forEach(r => coaApply(r, patch));
    if (mode !== "cloud") local.save();
    if (!opts.quiet) emit();
    return { ok: true, stock: stockScope.length, log: recvScope.length };
  }
  // Does not write coa_received. No stays No.
  async function stampRawCoaRelease(opts) {
    opts = opts || {};
    const extra = coaNoteTrim(opts.releaseNote);
    const releaseNote = !extra || extra.toLowerCase() === "quality released" ? "Quality released" : ("Quality released. " + extra);
    const patch = {
      coa_released_by: String(opts.by || "").trim().slice(0, 80),
      coa_released_at: opts.at || new Date().toISOString(),
      coa_release_note: releaseNote
    };
    const scoped = coaStockScope(opts.itemId, opts.lot, opts.location);
    const stockScope = scoped.rows;
    let recvScope = [];
    if (window.RECVMATCH && typeof RECVMATCH.receivingLogCoaScope === "function") {
      recvScope = RECVMATCH.receivingLogCoaScope(cache.receivingLog, {
        recvId: opts.recvId || "",
        itemIds: (opts.recvId || scoped.key) ? Array.from(scoped.found.ids) : [],
        lot: scoped.key ? (opts.lot || "") : ""
      });
      if (!opts.recvId) recvScope = recvScope.filter(r => coaNorm(r.coa_received) === "no");
    } else if (opts.recvId) recvScope = (cache.receivingLog || []).filter(r => String(r.id) === String(opts.recvId));
    else if (scoped.key) recvScope = (cache.receivingLog || []).filter(r => scoped.found.ids.has(r.item_id) && rawLotKey(r.lot) === scoped.key && coaNorm(r.coa_received) === "no");
    if (mode === "cloud") {
      for (const r of stockScope) {
        const res = await sb.from("stock").update(patch).eq("item_id", r.item_id).eq("location", r.location).eq("lot", r.lot == null ? "" : r.lot);
        if (res && res.error) {
          if (coaMissing(res.error)) return { ok: false, missing: true, msg: res.error.message || "" };
          return { ok: false, msg: res.error.message || "Quality release was not saved" };
        }
      }
      for (const r of recvScope) {
        const res = await sb.from("receiving_log").update(patch).eq("id", r.id);
        if (res && res.error) {
          if (coaMissing(res.error)) return { ok: false, missing: true, msg: res.error.message || "" };
          return { ok: false, msg: res.error.message || "Quality release was not saved" };
        }
      }
    }
    stockScope.forEach(r => coaApply(r, patch));
    recvScope.forEach(r => coaApply(r, patch));
    if (mode !== "cloud") local.save();
    if (!opts.quiet) emit();
    return { ok: true, kept: "no", release_note: releaseNote };
  }
  async function shiftLot(itemId, from, to, lot, op, action) {
    if (!from || !to || from === to) return { ok: true, moved: 0 };
    const found = coaIds(itemId);
    const key = rawLotKey(lot);
    const rows = cache.stock.filter(r => found.ids.has(r.item_id) && r.location === from && rawLotKey(r.lot) === key && Number(r.qty) > 0.0001);
    if (!rows.length) return { ok: true, moved: 0 };
    const deltas = [];
    const keptExp = [];
    let qty = 0;
    rows.forEach(r => {
      const q = Number(r.qty);
      qty += q;
      deltas.push({ item_id: r.item_id, location: from, delta: -q, lot: r.lot || null });
      deltas.push({ item_id: r.item_id, location: to, delta: q, lot: r.lot || null });
      if (r.expires_on) keptExp.push({ item_id: r.item_id, lot: r.lot || "", expiresOn: String(r.expires_on).slice(0, 10) });
    });
    const name = found.item ? (found.item.name || found.item.id) : itemId;
    await applyDeltas(deltas, { a: action, d: name + " lot " + (lot || "") + " " + from + " -> " + to, u: op || "", t: new Date().toISOString() });
    await keepDestExp(keptExp, to);
    return { ok: true, moved: qty };
  }
  // Copy an expiration the source row already had onto a blank destination.
  // A blank source date is left blank. An existing destination date is left alone.
  async function keepDestExp(keptExp, to) {
    for (const e of keptExp) {
      if (!e || !e.expiresOn) continue;
      const dest = cache.stock.find(r => r.item_id === e.item_id && r.location === to && (r.lot || "") === e.lot);
      if (dest && dest.expires_on) continue;
      if (mode === "cloud") {
        const res = await sb.from("stock").update({ expires_on: e.expiresOn }).eq("item_id", e.item_id).eq("location", to).eq("lot", e.lot);
        if (res && res.error) {
          if (!rawExpiresMissing(res.error)) return { ok: false, msg: res.error.message || "expires_on" };
          continue;
        }
      }
      cache.stock.forEach(r => {
        if (r.item_id === e.item_id && r.location === to && (r.lot || "") === e.lot && !r.expires_on) r.expires_on = e.expiresOn;
      });
    }
    return { ok: true };
  }
  function sameHeldLot(h, opts) {
    if (!h || h.status !== "held") return false;
    opts = opts || {};
    if (rawLotKey(h.lot) !== rawLotKey(opts.lot)) return false;
    if (!opts.itemId) return !h.item_id;
    const ids = coaIds(opts.itemId).ids;
    if (h.item_id && !ids.has(h.item_id)) return false;
    return !!h.item_id;
  }
  function stockOriginReason(reason) {
    const s = String(reason || "");
    return s.indexOf("Not a receipt") >= 0 || s.indexOf("Sync backfill") >= 0 || s.indexOf("Inventory sync placed") >= 0;
  }
  async function releaseHeldQty(opts) {
    opts = opts || {};
    const loc = String(opts.location || "").toUpperCase();
    const froms = (loc === "QUARANTINE" || loc === "QA-HOLD") ? [loc] : ["QUARANTINE", "QA-HOLD"];
    let moved = 0;
    for (const from of froms) {
      const res = await shiftLot(opts.itemId, from, "RECEIVING", opts.lot, opts.by || "", "Hold released");
      moved += (res && res.moved) || 0;
    }
    return { ok: true, moved: moved };
  }
  async function patchHold(id, patch) {
    if (!id) return { ok: false, msg: "hold_log" };
    if (mode !== "cloud") {
      const all = coaHoldStore();
      all.forEach(h => { if (String(h.id) === String(id)) Object.assign(h, patch); });
      coaHoldSave(all);
      return { ok: true };
    }
    const res = await sb.from("hold_log").update(patch).eq("id", id).select("*");
    if (res && res.error) return { ok: false, msg: res.error.message || "hold_log" };
    return { ok: true, row: res.data && res.data[0] };
  }
  async function ensureOpenStockHold(opts) {
    opts = opts || {};
    const loc = String(opts.location || "QUARANTINE").toUpperCase();
    const reason = opts.reason || ("Stock is in " + loc + ". Not a receipt.");
    const held = await listHeld();
    const open = held.filter(h => sameHeldLot(h, opts) && stockOriginReason(h.hold_reason));
    if (open.length) return open[0];
    const row = {
      hold_at: new Date().toISOString(),
      held_by: String(opts.by || "").trim().slice(0, 80),
      item_id: opts.itemId || null,
      item_name: opts.itemName || "",
      lot: String(opts.lot || "").trim(),
      hold_qty: opts.qty == null || opts.qty === "" || isNaN(Number(opts.qty)) ? null : Number(opts.qty),
      hold_reason: reason,
      receiving_log_id: null,
      location: loc || null,
      status: "held"
    };
    if (mode !== "cloud") {
      row.id = "HLD-" + Date.now().toString(36);
      const all = coaHoldStore();
      all.unshift(row);
      coaHoldSave(all);
      return row;
    }
    const ins = await sb.from("hold_log").insert(row).select("*");
    if (ins && ins.error) return { ok: false, msg: ins.error.message || "hold_log" };
    return (ins.data && ins.data[0]) || row;
  }
  // Quality release of a QUARANTINE or QA-HOLD stock row. Writes hold_log
  // (the audit trigger records it) and moves a release to RECEIVING.
  // Does not create a receiving_log row and does not invent an expiration.
  async function settleStockHold(opts) {
    opts = opts || {};
    const by = String(opts.by || "").trim();
    if (!by) return { ok: false, msg: "Your name is required" };
    const disp = opts.disposition || "released";
    const note = coaNoteTrim(opts.note);
    if (disp === "other" && !note) return { ok: false, msg: "Note is required" };
    const loc = String(opts.location || "QUARANTINE").toUpperCase();
    let hold = null;
    if (opts.holdId && String(opts.holdId).indexOf("stk:") !== 0) {
      const held = await listHeld();
      hold = held.find(h => String(h.id) === String(opts.holdId)) || null;
    }
    if (!hold) {
      hold = await ensureOpenStockHold({
        itemId: opts.itemId,
        itemName: opts.itemName,
        lot: opts.lot,
        qty: opts.qty,
        location: loc,
        by: by,
        reason: opts.reason || ("Stock is in " + loc + ". Not a receipt.")
      });
      if (hold && hold.ok === false) return hold;
    }
    const now = new Date().toISOString();
    const patch = {
      status: disp,
      disposition: disp,
      disposition_at: now,
      disposition_note: disp === "released" && (!note || note.toLowerCase() === "quality released") ? "Quality released" : note,
      disposition_by: by
    };
    const saved = await patchHold(hold.id, patch);
    if (saved && saved.ok === false) return saved;
    const rest = (await listHeld()).filter(h => sameHeldLot(h, opts) && stockOriginReason(h.hold_reason) && String(h.hold_reason).indexOf(loc) >= 0 && String(h.id) !== String(hold.id));
    for (const h of rest) {
      const again = await patchHold(h.id, patch);
      if (again && again.ok === false) return again;
    }
    if (disp === "released") {
      const moved = await releaseHeldQty({ itemId: opts.itemId, lot: opts.lot, location: loc, by: by });
      if (moved && moved.ok === false) return moved;
    }
    if (mode !== "cloud") local.save();
    if (!opts.quiet) emit();
    return { ok: true, id: hold.id, row: Object.assign({}, hold, patch) };
  }
  function coaHoldMatch(h, opts) {
    if (!h || h.status !== "held") return false;
    if (opts.recvId && h.receiving_log_id && String(h.receiving_log_id) === String(opts.recvId)) return true;
    return !!(opts.lot && rawLotKey(h.lot) === rawLotKey(opts.lot) && String(h.hold_reason || "").indexOf(COA_HOLD_REASON) === 0);
  }
  function coaHoldStore() {
    try { return JSON.parse(localStorage.getItem("smk-hold-log-v1") || "[]"); } catch (e) { return []; }
  }
  function coaHoldSave(rows) {
    try { localStorage.setItem("smk-hold-log-v1", JSON.stringify(rows || [])); } catch (e) {}
  }
  async function listHeld() {
    if (mode !== "cloud") return coaHoldStore().filter(h => h && h.status === "held");
    const res = await sb.from("hold_log").select("id,status,hold_reason,receiving_log_id,lot,item_id,item_name,hold_qty").eq("status", "held").limit(2000);
    if (res && res.error) return [];
    return (res && res.data) || [];
  }
  async function closeCoaHolds(opts, note, by) {
    const now = new Date().toISOString();
    const patch = {
      status: "released",
      disposition: "released",
      disposition_at: now,
      disposition_note: note,
      disposition_by: by || ""
    };
    const held = await listHeld();
    const mine = held.filter(h => coaHoldMatch(h, opts));
    if (mode !== "cloud") {
      const all = coaHoldStore();
      all.forEach(h => { if (coaHoldMatch(h, opts)) Object.assign(h, patch); });
      coaHoldSave(all);
      return mine;
    }
    for (const h of mine) {
      const res = await sb.from("hold_log").update(patch).eq("id", h.id);
      if (res && res.error) return { ok: false, msg: res.error.message || "hold_log" };
    }
    return mine;
  }
  async function ensureCoaHoldLog(opts, reason, by) {
    const row = {
      hold_at: new Date().toISOString(),
      held_by: by || "",
      item_id: opts.itemId || null,
      item_name: opts.itemName || "",
      lot: String(opts.lot || "").trim(),
      hold_qty: opts.qty == null || opts.qty === "" || isNaN(Number(opts.qty)) ? null : Number(opts.qty),
      hold_reason: reason,
      receiving_log_id: coaUuid(opts.recvId) ? opts.recvId : null,
      location: "QA-HOLD",
      status: "held"
    };
    const held = await listHeld();
    const open = held.filter(h => coaHoldMatch(h, opts));
    if (mode !== "cloud") {
      const all = coaHoldStore();
      if (open.length) {
        all.forEach(h => { if (String(h.id) === String(open[0].id)) h.hold_reason = reason; });
        coaHoldSave(all);
        open[0].hold_reason = reason;
        return open[0];
      }
      row.id = "HLD-" + Date.now().toString(36);
      all.unshift(row);
      coaHoldSave(all);
      return row;
    }
    if (open.length) {
      const upd = await sb.from("hold_log").update({
        hold_reason: reason,
        hold_qty: row.hold_qty,
        item_name: row.item_name || undefined,
        location: "QA-HOLD"
      }).eq("id", open[0].id).select("*");
      if (upd && upd.error) return { ok: false, msg: upd.error.message || "hold_log" };
      return (upd.data && upd.data[0]) || open[0];
    }
    const ins = await sb.from("hold_log").insert(row).select("*");
    if (ins && ins.error) return { ok: false, msg: ins.error.message || "hold_log" };
    return (ins.data && ins.data[0]) || row;
  }
  async function writeOnHold(id, on, condition) {
    if (!id) return { ok: true };
    const patch = { on_hold: !!on };
    if (condition) patch.condition = condition;
    if (mode === "cloud") {
      const res = await sb.from("receiving_log").update(patch).eq("id", id);
      if (res && res.error) return { ok: false, msg: res.error.message || "on_hold" };
    }
    (cache.receivingLog || []).forEach(r => {
      if (String(r.id) === String(id)) coaApply(r, patch);
    });
    return { ok: true };
  }
  // Puts a No answer on the existing HOLD Log and moves dock qty to QA-HOLD.
  async function placeRawCoaHold(opts) {
    opts = opts || {};
    const by = String(opts.by || "").trim();
    const reason = COA_HOLD_REASON + (coaNoteTrim(opts.note) ? ". " + coaNoteTrim(opts.note) : "");
    let moved = { ok: true, moved: 0 };
    try { moved = await shiftLot(opts.itemId, "RECEIVING", "QA-HOLD", opts.lot, by, "QA Hold"); }
    catch (e) { return { ok: false, msg: String(e && e.message || e) }; }
    if (opts.recvId) {
      const row = (cache.receivingLog || []).find(r => String(r.id) === String(opts.recvId));
      const cond = row && (!row.condition || row.condition === "Good") ? "Hold" : "";
      const flagged = await writeOnHold(opts.recvId, true, cond);
      if (flagged && flagged.ok === false) return flagged;
    }
    const hold = await ensureCoaHoldLog(opts, reason, by);
    if (hold && hold.ok === false) return hold;
    if (mode !== "cloud") local.save();
    if (!opts.quiet) emit();
    return { ok: true, moved: moved.moved || 0, hold: hold };
  }
  // Dock answer changed off No. Closes the COA hold without a Quality release stamp.
  async function clearRawCoaHold(opts) {
    opts = opts || {};
    const closed = await closeCoaHolds(opts, "COA answer corrected", opts.by || "");
    if (closed && closed.ok === false) return closed;
    const still = (await listHeld()).some(h => opts.lot && rawLotKey(h.lot) === rawLotKey(opts.lot) && h.status === "held");
    if (!still && opts.recvId) {
      const flagged = await writeOnHold(opts.recvId, false, "");
      if (flagged && flagged.ok === false) return flagged;
    }
    if (!still) {
      try { await shiftLot(opts.itemId, "QA-HOLD", "RECEIVING", opts.lot, opts.by || "", "QA Hold cleared"); }
      catch (e) { return { ok: false, msg: String(e && e.message || e) }; }
    }
    if (mode !== "cloud") local.save();
    if (!opts.quiet) emit();
    return { ok: true };
  }
  async function closeStockOriginHolds(opts, note, by) {
    const now = new Date().toISOString();
    const patch = {
      status: "released",
      disposition: "released",
      disposition_at: now,
      disposition_note: note,
      disposition_by: by || ""
    };
    const loc = String((opts && opts.location) || "").toUpperCase();
    if (loc !== "QUARANTINE" && loc !== "QA-HOLD") return [];
    const held = await listHeld();
    const mine = held.filter(h => sameHeldLot(h, opts) && stockOriginReason(h.hold_reason) && String(h.hold_reason || "").toUpperCase().indexOf(loc) >= 0);
    for (const h of mine) {
      const res = await patchHold(h.id, patch);
      if (res && res.ok === false) return res;
    }
    return mine;
  }
  // Quality release. coa_received is not changed.
  // A QUARANTINE location moves that lot out of QUARANTINE. Other releases
  // still move QA-HOLD only, so an expired pile of the same lot stays put.
  async function releaseRawCoa(opts) {
    opts = opts || {};
    const by = String(opts.by || "").trim();
    if (!by) return { ok: false, msg: "Your name is required" };
    const note = coaNoteTrim(opts.note);
    const releaseNote = !note || note.toLowerCase() === "quality released" ? "Quality released" : ("Quality released. " + note);
    if (!opts.skipHoldWrite) {
      const closed = await closeCoaHolds(opts, releaseNote, by);
      if (closed && closed.ok === false) return closed;
      const stockClosed = await closeStockOriginHolds(opts, releaseNote, by);
      if (stockClosed && stockClosed.ok === false) return stockClosed;
    }
    const still = (await listHeld()).some(h => opts.lot && rawLotKey(h.lot) === rawLotKey(opts.lot) && h.status === "held");
    if (!still && opts.recvId && !opts.skipHoldWrite) {
      const flagged = await writeOnHold(opts.recvId, false, "");
      if (flagged && flagged.ok === false) return flagged;
    }
    const priorLog = (cache.receivingLog || []).find(r => opts.recvId && String(r.id) === String(opts.recvId));
    const priorStock = coaStockScope(opts.itemId, opts.lot, opts.location).rows.find(r => coaNorm(r.coa_received));
    const kept = {
      coaReceived: (priorLog && priorLog.coa_received) || (priorStock && priorStock.coa_received) || "no",
      coaNote: (priorLog && priorLog.coa_note) || (priorStock && priorStock.coa_note) || "",
      coaBy: (priorLog && priorLog.coa_by) || (priorStock && priorStock.coa_by) || "",
      coaAt: (priorLog && priorLog.coa_at) || (priorStock && priorStock.coa_at) || null
    };
    const asked = String(opts.location || "").toUpperCase();
    if (!still) {
      try {
        if (asked === "QUARANTINE") await shiftLot(opts.itemId, "QUARANTINE", "RECEIVING", opts.lot, by, "QA Hold released");
        else await shiftLot(opts.itemId, "QA-HOLD", "RECEIVING", opts.lot, by, "QA Hold released");
      }
      catch (e) { return { ok: false, msg: String(e && e.message || e) }; }
    }
    const loc = still ? (opts.location || "QA-HOLD") : "RECEIVING";
    if (coaNorm(kept.coaReceived)) {
      const again = await setRawCoa({
        itemId: opts.itemId, lot: opts.lot, recvId: opts.recvId, location: loc,
        coaReceived: kept.coaReceived, coaNote: kept.coaNote, coaBy: kept.coaBy, coaAt: kept.coaAt,
        quiet: true
      });
      if (again && again.missing) return again;
    }
    return stampRawCoaRelease({
      itemId: opts.itemId,
      lot: opts.lot,
      recvId: opts.recvId,
      by: by,
      at: opts.at,
      releaseNote: opts.note || "",
      location: loc,
      quiet: opts.quiet
    });
  }
  async function deleteFulfillmentDaily(id, op) {
    if (mode === "cloud") { await must(sb.from("fulfillment_daily").delete().eq("id", id), "fulfillment_daily"); await cloud.loadAll(); }
    else { cache.fulfillmentDaily = (cache.fulfillmentDaily || []).filter(x => String(x.id) !== String(id)); local.save(); }
    emit(); return { ok: true };
  }

  // One retail trailer load in shipping_log. Key is po + BOL + ship day.
  // A second save updates that row. ShipStation rows (entered_by sync:) are never written.
  async function upsertRetailLoad(rec, op) {
    rec = rec || {};
    if (mode !== "cloud") return { ok: false, msg: "Not connected" };
    const who = String(op || rec.entered_by || "").trim();
    if (!who || who.indexOf("sync:") === 0) return { ok: false, msg: "operator" };
    const day = String(rec.ship_date || "").slice(0, 10);
    const po = String(rec.po_num || "").trim();
    const bol = String(rec.bol_number || "").trim();
    if (!day || !po) return { ok: false, msg: "PO and ship date are required" };
    const row = {
      ship_date: day,
      ship_type: "retail",
      recipient: rec.recipient || "",
      address: rec.address || "",
      carrier: rec.carrier || "",
      tracking: rec.tracking || "",
      requested_by: rec.requested_by || who,
      contents: rec.contents || "",
      lot: rec.lot || "",
      status: "Shipped",
      cost: 0,
      notes: rec.notes || "",
      entered_by: who
    };
    applyShipLane(row, rec);
    let q = sb.from("shipping_log").select("id,entered_by").eq("po_num", po).eq("ship_date", day).limit(20);
    q = bol ? q.eq("bol_number", bol) : q.is("bol_number", null);
    const found = await q;
    if (found && found.error) return { ok: false, msg: found.error.message || "shipping_log" };
    const mine = ((found && found.data) || []).filter(function (r) {
      return String(r.entered_by || "").indexOf("sync:") !== 0;
    });
    let id = "";
    if (mine.length) {
      id = mine[0].id;
      const upd = await sb.from("shipping_log").update(row).eq("id", id).select("id");
      if (upd && upd.error) return { ok: false, msg: upd.error.message || "shipping_log" };
    } else {
      const ins = await sb.from("shipping_log").insert(row).select("id");
      if (ins && ins.error) return { ok: false, msg: ins.error.message || "shipping_log" };
      id = ins && ins.data && ins.data[0] ? ins.data[0].id : "";
    }
    if (!id) return { ok: false, msg: "shipping_log" };
    const back = await sb.from("shipping_log").select("id,ship_type,ship_date,recipient,po_num,bol_number,pallet_count,carrier,seal_number,lane,lot,contents,entered_by,status,notes").eq("id", id).limit(1);
    const got = back && back.data && back.data[0];
    if (!got) return { ok: false, msg: "Shipping log write failed" };
    if (String(got.entered_by || "").indexOf("sync:") === 0) return { ok: false, msg: "Shipping log write failed" };
    if (String(got.po_num || "") !== po) return { ok: false, msg: "Shipping log write failed" };
    if (String(got.bol_number || "") !== bol) return { ok: false, msg: "Shipping log write failed" };
    if (String(got.ship_date || "").slice(0, 10) !== day) return { ok: false, msg: "Shipping log write failed" };
    if (String(got.ship_type || "") !== "retail") return { ok: false, msg: "Shipping log write failed" };
    if (String(got.status || "") !== "Shipped") return { ok: false, msg: "Shipping log write failed" };
    const mapped = {
      id: got.id, ship_date: got.ship_date, ship_type: got.ship_type, recipient: got.recipient || "",
      address: rec.address || "", carrier: got.carrier || "", tracking: rec.tracking || "",
      requested_by: rec.requested_by || who, contents: got.contents || "", lot: got.lot || "",
      status: got.status || "Shipped", cost: 0, notes: got.notes || "", entered_by: got.entered_by || "",
      created_at: "", lane: got.lane || "", po_num: got.po_num || "", bol_number: got.bol_number || "",
      pallet_count: got.pallet_count == null || got.pallet_count === "" ? "" : Number(got.pallet_count),
      carton_count: "", weight_lb: "", freight_class: "", seal_number: got.seal_number || "",
      pickup_date: "", hold_log_id: "", qa_hold: false
    };
    const idx = (cache.shippingLog || []).findIndex(function (x) { return String(x.id) === String(id); });
    if (idx >= 0) cache.shippingLog[idx] = Object.assign({}, cache.shippingLog[idx], mapped);
    else cache.shippingLog.unshift(mapped);
    return { ok: true, id: id, row: got };
  }

  return {
    init, onChange, refresh: function () { return refreshFromCloud(true); }, ready: dbReady, loadError: function () { return loadError; }, loadedAt: function () { return lastLoadAt; }, get mode() { return mode; },
    demandLines, demandPoStage, dtFinished, saveDemandPoStage, clearDemandPoStage, importDemand, reconcileDemandOpen, setDemandStatus, shipDemandPO, clearDemandBatch, clearAllDemand, remapDemandFlavors,
    productionOutput, addProdOutput, deleteProdOutput,
    lineStatus, addMachine, setLineStatus, deleteMachine,
    forecast,
    ecomDemand, addEcomDemand, clearEcomDemand,
    returnsLog, addReturn, updateReturn, deleteReturn, returnDupKey, findReturnDup,
    items, suppliers, stock, log, itemByCode, onHand, atLoc, availableOnHand, heldOnHand, isHoldLocation,
    HOLD_LOCATIONS, ADJUST_SKIP_LOCATIONS, adjustTargetLocation,
    purchaseOrders, supplierName, createPO, setPOStatus, deletePO, receivePO,
    receive, move, adjust, adjustTotal, produce, resetDemo, updateItemFields, createItem,
    prodDay, prodDays, prodPallets, setProdDay, addProdPallet, updateProdPallet, deleteProdPallet,
    returnStock, pullStock, seasLots, addSeasLot, setSeasLotStatus, updateSeasLot, quarantineExpiredSeas,
    seedLots, addSeedLot, setSeedLotStatus, updateSeedLot,
    stockBuild, setStockBuildOnHand,
    deadStock, flagDeadStock, clearDeadStock,
    pallets, palletByLpn, mintPallet, putawayPallet, pickPallet, newLpn, isLpn,
    shippingLog, addShipping, setShippingStatus, updateShipping, deleteShipping, upsertRetailLoad,
    receivingLog, addReceivingLog, updateReceivingLog, deleteReceivingLog, setRawExpires,
    setRawCoa, placeRawCoaHold, clearRawCoaHold, releaseRawCoa, releaseHeldQty, settleStockHold,
    improvements, addImprovement, updateImprovement, setImprovementStatus, deleteImprovement,
    maintenance, addMaintenance, updateMaintenance, setMaintenanceStatus, deleteMaintenance,
    fulfillmentDaily, saveFulfillmentDaily, deleteFulfillmentDaily,
    orders, createOrder, updateOrder, setOrderStatus, deleteOrder, notifyNewOrder, reconcileSpsOrders,
    rdRequests, createRdRequest, updateRdRequest, setRdStatus, deleteRdRequest, sendRdEmail,
    supplierPos, createSupplierPO, updateSupplierPO, deleteSupplierPO, emailPO, expectedReceipts, markLineReceived,
    onOrderMap, onOrder, kvGet, kvSet, kvCloudOn, skuCatalog, skuCatalogGet, saveSkuCatalog, prodOrdersCustom, addProdOrder, qualityLogs, addQualityLog,
    recipeFor, seasLbPerBag, bagsPerBatch, flavorDemandBags, recommendedSeasReorder,
    ecomBagsFor, ecomWeeklyBags, unifiedWeeklyBags, unifiedDemand,
    orderDocs, createOrderDoc, deleteOrderDoc,
    referenceDocs, createRefDoc, deleteRefDoc,
    consumption, consume,
    config: (seed ? seed.CONFIG : null), allLocations: (seed ? seed.allLocations : () => []),
    floorSlots: (seed && seed.floorSlots) ? seed.floorSlots : () => [],
    floor4Slots: (seed && seed.floor4Slots) ? seed.floor4Slots : () => [],
    floor15Slots: (seed && seed.floor15Slots) ? seed.floor15Slots : () => [],
    floorLabel: (seed && seed.floorLabel) ? seed.floorLabel : () => "",
    SNAPSHOT: (seed ? seed.SNAPSHOT : ""),
    recvSuppliers: (seed && seed.RECV_SUPPLIERS) || [], recvCategories: (seed && seed.RECV_CATEGORIES) || [],
    recvStatuses: (seed && seed.RECV_STATUSES) || [], conditions: (seed && seed.CONDITIONS) || [],
    returnChannels: (seed && seed.RETURN_CHANNELS) || [], returnReasons: (seed && seed.RETURN_REASONS) || [],
    returnDispositions: (seed && seed.RETURN_DISPOSITIONS) || []
  };
})();
