/* ============================================================================
   Smackin' OS - No-scan labels  (ecom-noscan.js)
   Reads ecom_noscan_open and ecom_noscan_runs with the signed-in session.
   Floor staff can change floor_status and floor_note on one label. The database
   stamps who and when, and the edit trail records old and new.
   floor_reason and floor_expected_ship are display-only here. The daily report
   sets them for every open label in a batch. Signed-in users only.
   The nav item is kept by a MutationObserver on #nav. No DOM timers.
   ========================================================================== */
(function (root) {
  "use strict";

  var PAGE = 1000;
  var GROUPS = ["walmart", "amazon", "other"];
  var FLOORS = ["open", "in_building", "shipped", "trace_requested", "reship", "resolved"];
  var COPY = {
    title: { en: "No-scan labels", es: "Sin escaneo", pt: "Sem escaneamento" },
    hint: { en: "Labels printed before today with no carrier scan. Changing the floor status or leaving the note saves that row. Floor reason and expected ship come from the daily report for the whole batch.", es: "Etiquetas impresas antes de hoy sin escaneo del transportista. Al cambiar el estado o salir de la nota se guarda esa fila. El motivo y la fecha de envio vienen del reporte diario para todo el lote.", pt: "Etiquetas impressas antes de hoje sem escaneamento. Mudar o estado ou sair da nota grava a linha. O motivo e a data de envio vem do relatorio diario para o lote inteiro." },
    run: { en: "Report run {when}", es: "Corrida del reporte {when}", pt: "Rodada do relatorio {when}" },
    noRun: { en: "No report run yet", es: "Aun no hay corrida del reporte", pt: "Ainda nao ha rodada do relatorio" },
    stale: { en: "Today's report is not loaded yet", es: "El reporte de hoy aun no esta cargado", pt: "O relatorio de hoje ainda nao foi carregado" },
    refresh: { en: "Refresh", es: "Actualizar", pt: "Atualizar" },
    loading: { en: "Loading...", es: "Cargando...", pt: "Carregando..." },
    signedOut: { en: "Sign in to load no-scan labels.", es: "Inicie sesion para ver las etiquetas sin escaneo.", pt: "Entre para ver as etiquetas sem escaneamento." },
    readFail: { en: "Could not load no-scan labels.", es: "No se pudieron cargar las etiquetas sin escaneo.", pt: "Nao foi possivel carregar as etiquetas sem escaneamento." },
    noScan: { en: "No scan", es: "Sin escaneo", pt: "Sem escaneamento" },
    cant: { en: "Can't check", es: "No se puede revisar", pt: "Nao da para conferir" },
    fresh: { en: "New today", es: "Nuevas hoy", pt: "Novas hoje" },
    past: { en: "Past ship-by (Amazon)", es: "Ship-by vencido (Amazon)", pt: "Ship-by vencido (Amazon)" },
    floorOpen: { en: "Still open on the floor", es: "Sigue abierto en el piso", pt: "Ainda aberto no piso" },
    trend: { en: "Last 14 runs", es: "Ultimas 14 corridas", pt: "Ultimas 14 rodadas" },
    walmart: { en: "Walmart", es: "Walmart", pt: "Walmart" },
    amazon: { en: "Amazon", es: "Amazon", pt: "Amazon" },
    other: { en: "Other", es: "Otros", pt: "Outros" },
    scan: { en: "Scan result", es: "Resultado", pt: "Resultado" },
    all: { en: "All", es: "Todos", pt: "Todos" },
    batch: { en: "Batch", es: "Lote", pt: "Lote" },
    any: { en: "Any", es: "Cualquiera", pt: "Qualquer" },
    age: { en: "Label date", es: "Fecha de etiqueta", pt: "Data da etiqueta" },
    age1: { en: "1 day", es: "1 dia", pt: "1 dia" },
    age23: { en: "2-3 days", es: "2-3 dias", pt: "2-3 dias" },
    age4: { en: "4+", es: "4+", pt: "4+" },
    carrier: { en: "Carrier", es: "Transportista", pt: "Transportadora" },
    floor: { en: "Floor status", es: "Estado en piso", pt: "Estado no piso" },
    freshOnly: { en: "New today only", es: "Solo nuevas hoy", pt: "So novas hoje" },
    search: { en: "Order, marketplace id, tracking, or recipient", es: "Orden, id del mercado, rastreo o destinatario", pt: "Pedido, id do mercado, rastreio ou destinatario" },
    ordersLink: { en: "No-scan labels", es: "Sin escaneo", pt: "Sem escaneamento" },
    empty: { en: "{n} confirmed no-scan. {u} cannot be checked by script (UPS/USPS)", es: "{n} confirmadas sin escaneo. {u} no se pueden revisar por script (UPS/USPS)", pt: "{n} confirmadas sem escaneamento. {u} nao da para conferir por script (UPS/USPS)" },
    none: { en: "No labels match these filters.", es: "Ninguna etiqueta coincide con estos filtros.", pt: "Nenhuma etiqueta combina com estes filtros." },
    saved: { en: "saved", es: "guardado", pt: "salvo" },
    colOrder: { en: "Order #", es: "Orden #", pt: "Pedido #" },
    colMarket: { en: "Marketplace id", es: "Id del mercado", pt: "Id do mercado" },
    colLabel: { en: "Label date", es: "Fecha de etiqueta", pt: "Data da etiqueta" },
    colAge: { en: "Age", es: "Edad", pt: "Idade" },
    colShip: { en: "Ship-by", es: "Enviar antes", pt: "Enviar ate" },
    colTrack: { en: "Carrier", es: "Transportista", pt: "Transportadora" },
    colBatch: { en: "Batch", es: "Lote", pt: "Lote" },
    colWho: { en: "Recipient", es: "Destinatario", pt: "Destinatario" },
    colDetail: { en: "Scan detail", es: "Detalle", pt: "Detalhe" },
    colStatus: { en: "Floor status", es: "Estado en piso", pt: "Estado no piso" },
    colNote: { en: "Floor note", es: "Nota de piso", pt: "Nota do piso" },
    colReason: { en: "Floor reason", es: "Motivo en piso", pt: "Motivo no piso" },
    colExpect: { en: "Expected ship", es: "Envio esperado", pt: "Envio previsto" },
    colEdit: { en: "Last edit", es: "Ultimo cambio", pt: "Ultima edicao" },
    ageTitle: { en: "Calendar days / business days", es: "Dias calendario / dias habiles", pt: "Dias corridos / dias uteis" },
    open: { en: "Open", es: "Abierto", pt: "Aberto" },
    in_building: { en: "In the building", es: "En el edificio", pt: "No predio" },
    shipped: { en: "Shipped", es: "Enviado", pt: "Enviado" },
    trace_requested: { en: "Trace requested", es: "Rastreo pedido", pt: "Rastreio pedido" },
    reship: { en: "Reship", es: "Reenvio", pt: "Reenvio" },
    resolved: { en: "Resolved", es: "Resuelto", pt: "Resolvido" }
  };

  var state = {
    viewOpen: false,
    token: 0,
    channel: "walmart",
    scan: "no_scan",
    batch: "",
    age: "any",
    carrier: "",
    floor: "",
    fresh: false,
    q: "",
    rows: [],
    runs: [],
    error: "",
    loading: false,
    msgs: {},
    gen: {}
  };
  var sb = null;

  function doc() { return root.document; }
  function $(id) { var d = doc(); return d ? d.getElementById(id) : null; }
  function lang() {
    var es = $("lang-es"), pt = $("lang-pt");
    if (es && es.classList && es.classList.contains("active")) return "es";
    if (pt && pt.classList && pt.classList.contains("active")) return "pt";
    return "en";
  }
  function tx(key) {
    var v = COPY[key];
    if (!v) return "";
    return v[lang()] || v.en || "";
  }
  function fill(key, map) {
    return tx(key).replace(/\{(\w+)\}/g, function (_, k) { return map && map[k] != null ? String(map[k]) : ""; });
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function pad2(n) { n = String(n); return n.length < 2 ? "0" + n : n; }
  function dayKey(v) { return String(v || "").slice(0, 10); }
  function addDays(iso, n) {
    var p = String(iso || "").split("-");
    if (p.length < 3) return "";
    var dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + Number(n || 0)));
    return dt.getUTCFullYear() + "-" + pad2(dt.getUTCMonth() + 1) + "-" + pad2(dt.getUTCDate());
  }
  function isWeekday(iso) {
    var p = String(iso || "").split("-");
    if (p.length < 3) return false;
    var dow = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay();
    return dow >= 1 && dow <= 5;
  }
  function calendarDays(start, end) {
    var a = dayKey(start), b = dayKey(end);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return null;
    var as = a.split("-"), bs = b.split("-");
    return Math.round((Date.UTC(+bs[0], +bs[1] - 1, +bs[2]) - Date.UTC(+as[0], +as[1] - 1, +as[2])) / 86400000);
  }
  // Mon-Fri, America/Denver dates. Weekdays strictly after the label date through today.
  function bizDaysSince(start, end) {
    start = dayKey(start);
    end = dayKey(end);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return null;
    if (start >= end) return 0;
    var n = 0, cursor = addDays(start, 1), guard = 0;
    while (cursor && cursor <= end && guard < 800) {
      if (isWeekday(cursor)) n++;
      cursor = addDays(cursor, 1);
      guard++;
    }
    return n;
  }
  function denverParts(now) {
    var d = now instanceof Date ? now : new Date(now || Date.now());
    if (isNaN(d.getTime())) return { date: "", hour: 0, minute: 0, weekday: "" };
    var parts = {};
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Denver",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23"
    }).formatToParts(d).forEach(function (part) { parts[part.type] = part.value; });
    return {
      date: parts.year + "-" + parts.month + "-" + parts.day,
      hour: parseInt(parts.hour, 10) || 0,
      minute: parseInt(parts.minute, 10) || 0,
      weekday: parts.weekday || ""
    };
  }
  function denverToday(now) { return denverParts(now).date; }
  function staleRun(now, runDate) {
    var p = denverParts(now);
    if (!p.date || p.weekday === "Sat" || p.weekday === "Sun") return false;
    if (!(p.hour > 9 || (p.hour === 9 && p.minute > 0))) return false;
    var latest = dayKey(runDate);
    return !latest || latest < p.date;
  }
  function runHeadline(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    var parts = {};
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Denver",
      weekday: "short", month: "numeric", day: "numeric",
      hour: "numeric", minute: "2-digit", hour12: true
    }).formatToParts(d).forEach(function (part) { parts[part.type] = part.value; });
    var minute = parts.minute || "00";
    if (minute.length < 2) minute = "0" + minute;
    return parts.weekday + " " + parts.month + "/" + parts.day + ", " + parts.hour + ":" + minute + " " + (parts.dayPeriod || "") + " MT";
  }
  function daysOld(row, today) {
    if (row && row.days_old != null && row.days_old !== "" && !isNaN(Number(row.days_old))) return Number(row.days_old);
    return calendarDays(row && row.label_date, today);
  }
  function tabCounts(rows) {
    var out = { walmart: 0, amazon: 0, other: 0 };
    (rows || []).forEach(function (r) {
      if (!r || r.scan_status !== "no_scan" || out[r.channel_group] == null) return;
      out[r.channel_group]++;
    });
    return out;
  }
  function uncheckedCount(rows, channel) {
    var n = 0;
    (rows || []).forEach(function (r) {
      if (r && r.channel_group === channel && r.scan_status === "not_checkable") n++;
    });
    return n;
  }
  function emptyLine(rows, channel) {
    var counts = tabCounts(rows);
    return fill("empty", { n: counts[channel] || 0, u: uncheckedCount(rows, channel) });
  }
  function countStrip(rows, today) {
    var noScan = 0, cant = 0, fresh = 0, pastAmazon = 0, floorOpen = 0;
    (rows || []).forEach(function (r) {
      if (!r) return;
      if (r.scan_status === "no_scan") noScan++;
      if (r.scan_status === "not_checkable") cant++;
      if (dayKey(r.first_seen_run_date) === today) fresh++;
      if (r.channel_group === "amazon" && dayKey(r.ship_by_date) && dayKey(r.ship_by_date) < today) pastAmazon++;
      if (r.floor_status === "open" || r.floor_status === "in_building") floorOpen++;
    });
    return { noScan: noScan, cant: cant, fresh: fresh, pastAmazon: pastAmazon, floorOpen: floorOpen };
  }
  function sortRows(rows) {
    return (rows || []).slice().sort(function (a, b) {
      var d = dayKey(a.label_date).localeCompare(dayKey(b.label_date));
      if (d) return d;
      return (Number(a.shipment_id) || 0) - (Number(b.shipment_id) || 0);
    });
  }
  function filterRows(rows, f, today) {
    f = f || {};
    var channel = f.channel || "walmart";
    var scan = f.scan == null ? "no_scan" : f.scan;
    var batch = f.batch || "";
    var age = f.age || "any";
    var carrier = f.carrier || "";
    var floor = f.floor || "";
    var fresh = !!f.fresh;
    var q = String(f.q || "").trim().toLowerCase();
    return sortRows((rows || []).filter(function (r) {
      if (!r || r.channel_group !== channel) return false;
      if (scan !== "all" && r.scan_status !== scan) return false;
      if (batch && String(r.batch || "") !== batch) return false;
      if (carrier && String(r.carrier || "") !== carrier) return false;
      if (floor && r.floor_status !== floor) return false;
      if (fresh && dayKey(r.first_seen_run_date) !== today) return false;
      if (age !== "any") {
        var d = daysOld(r, today);
        if (age === "1" && d !== 1) return false;
        if (age === "2-3" && !(d >= 2 && d <= 3)) return false;
        if (age === "4+" && !(d >= 4)) return false;
      }
      if (q) {
        var blob = [r.order_number, r.marketplace_order_id, r.tracking_number, r.ship_to_name].join(" ").toLowerCase();
        if (blob.indexOf(q) < 0) return false;
      }
      return true;
    }));
  }
  function floorPayload(status, note) {
    return { floor_status: status, floor_note: note };
  }
  function floorReasonText(row) {
    return row && row.floor_reason != null && String(row.floor_reason) !== "" ? String(row.floor_reason) : "";
  }
  function floorShipText(row) {
    if (!row || !row.floor_expected_ship) return "";
    return shortDate(row.floor_expected_ship);
  }
  function trendValues(runs) {
    return (runs || []).slice().sort(function (a, b) {
      return dayKey(a.run_date).localeCompare(dayKey(b.run_date));
    }).slice(-14).map(function (r) {
      return (Number(r.noscan_walmart) || 0) + (Number(r.noscan_amazon) || 0) + (Number(r.noscan_other) || 0);
    });
  }
  function spark(points) {
    if (!points || points.length < 2) return "";
    var w = 128, h = 36, pad = 3;
    var min = Math.min.apply(null, points), max = Math.max.apply(null, points), span = (max - min) || 1;
    var d = points.map(function (v, i) {
      var x = pad + (w - pad * 2) * (i / (points.length - 1));
      var y = pad + (h - pad * 2) * (1 - (v - min) / span);
      return (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
    }).join(" ");
    return '<svg class="ens-spark" viewBox="0 0 ' + w + " " + h + '" width="' + w + '" height="' + h + '" aria-hidden="true"><path d="' + d + '" fill="none" stroke="#1F3864" stroke-width="2"></path></svg>';
  }
  function trackHref(carrier, num) {
    var n = encodeURIComponent(String(num || "").trim());
    if (!n) return "";
    var c = String(carrier || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (c.indexOf("UPS") === 0) return "https://www.ups.com/track?tracknum=" + n;
    if (c.indexOf("FEDEX") === 0) return "https://www.fedex.com/fedextrack/?trknbr=" + n;
    if (c.indexOf("USPS") === 0) return "https://tools.usps.com/go/TrackConfirmAction?tLabels=" + n;
    if (c.indexOf("DHL") === 0) return "https://www.dhl.com/us-en/home/tracking.html?tracking-id=" + n;
    if (c.indexOf("ONTRAC") === 0) return "https://www.ontrac.com/tracking/?number=" + n;
    return "";
  }
  function shortDate(iso) {
    var p = dayKey(iso).split("-");
    if (p.length < 3) return "";
    return Number(p[1]) + "/" + Number(p[2]);
  }
  function editStamp(row) {
    var name = String((row && row.floor_updated_by) || "").split("@")[0];
    if (!row || !row.floor_updated_at) return name;
    var when = runHeadline(row.floor_updated_at).replace(/^\w+\s+/, "");
    return name ? name + ", " + when : when;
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
    var store = authStore();
    try {
      sb = root.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storage: store || undefined }
      });
    } catch (e) { sb = null; }
    return sb;
  }
  function pageAll(db, table, shape) {
    var from = 0, all = [];
    function step() {
      var q = db.from(table).select("*");
      if (shape) q = shape(q);
      return q.range(from, from + PAGE - 1).then(function (res) {
        if (res && res.error) throw new Error(res.error.message || tx("readFail"));
        var chunk = (res && res.data) || [];
        all = all.concat(chunk);
        if (chunk.length < PAGE) return all;
        from += PAGE;
        return step();
      });
    }
    return step();
  }
  function loadPack(db) {
    if (!db || typeof db.from !== "function") return Promise.resolve({ rows: [], runs: [], error: tx("signedOut") });
    return Promise.all([
      pageAll(db, "ecom_noscan_open", function (q) {
        return q.order("label_date", { ascending: true }).order("shipment_id", { ascending: true });
      }),
      db.from("ecom_noscan_runs").select("run_date,run_at,noscan_walmart,noscan_amazon,noscan_other,uncheckable_walmart,uncheckable_amazon,uncheckable_other,new_labels,cleared_labels").order("run_date", { ascending: false }).limit(14).then(function (res) {
        if (res && res.error) throw new Error(res.error.message || tx("readFail"));
        return (res && res.data) || [];
      })
    ]).then(function (pair) {
      var runs = (pair[1] || []).slice().sort(function (a, b) { return dayKey(b.run_date).localeCompare(dayKey(a.run_date)); });
      return { rows: sortRows(pair[0] || []), runs: runs, error: "" };
    }).catch(function (e) {
      return { rows: [], runs: [], error: (e && e.message) || tx("readFail") };
    });
  }
  function saveFloor(db, shipmentId, status, note) {
    var payload = floorPayload(status, note);
    return db.from("ecom_noscan_labels").update(payload).eq("shipment_id", shipmentId).select("shipment_id,floor_status,floor_note,floor_updated_by,floor_updated_at");
  }
  function findRow(id) {
    for (var i = 0; i < state.rows.length; i++) if (String(state.rows[i].shipment_id) === String(id)) return state.rows[i];
    return null;
  }
  function filters() {
    return { channel: state.channel, scan: state.scan, batch: state.batch, age: state.age, carrier: state.carrier, floor: state.floor, fresh: state.fresh, q: state.q };
  }
  function option(value, label, selected) {
    return '<option value="' + esc(value) + '"' + (selected ? " selected" : "") + ">" + esc(label) + "</option>";
  }
  function styleOnce() {
    if (!doc() || $("ens-style")) return;
    var s = doc().createElement("style");
    s.id = "ens-style";
    s.textContent = [
      ".ens-banner{padding:10px 12px;border-radius:8px;font-size:14px;line-height:1.45;margin:0 0 12px;background:#fff6e9;color:#7a4d05;border:1px solid #f3d7a1}",
      ".ens-counts{display:flex;flex-wrap:wrap;gap:8px;align-items:stretch;margin:0 0 12px}",
      ".ens-box{min-width:108px;border:1px solid #d7dde6;border-radius:8px;padding:8px 10px;background:#fff}",
      ".ens-n{font-size:22px;font-weight:800;line-height:1.05;color:#04223B}",
      ".ens-l{font-size:12px;font-weight:700;color:#3d4c5e;margin-top:2px}",
      ".ens-trend{display:flex;flex-direction:column;justify-content:center;padding:4px 8px}",
      ".ens-filters{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin:10px 0}",
      ".ens-filters label{display:block;font-size:12px;font-weight:700;color:#3d4c5e}",
      ".ens-filters select,.ens-filters input{font:inherit;font-size:14px;padding:6px 8px}",
      ".ens-note{width:160px;font:inherit;font-size:13px}",
      ".ens-reason{max-width:240px;white-space:normal}",
      ".ens-past{color:#B52024;font-weight:700}",
      ".ens-msg{display:block;font-size:12px;font-weight:700}",
      ".ens-msg.ok{color:#1d5631}",
      ".ens-msg.bad{color:#8d1f1a}",
      "#ens-orders-link{margin-left:8px}"
    ].join("");
    (doc().head || doc().documentElement).appendChild(s);
  }
  function countsHtml(today) {
    var c = countStrip(state.rows, today);
    function box(n, key) { return '<div class="ens-box"><div class="ens-n">' + n + '</div><div class="ens-l">' + esc(tx(key)) + "</div></div>"; }
    return box(c.noScan, "noScan") + box(c.cant, "cant") + box(c.fresh, "fresh") + box(c.pastAmazon, "past") + box(c.floorOpen, "floorOpen") +
      '<div class="ens-trend"><div class="ens-l">' + esc(tx("trend")) + "</div>" + spark(trendValues(state.runs)) + "</div>";
  }
  function tabsHtml() {
    var counts = tabCounts(state.rows);
    return '<div class="ordtabs">' + GROUPS.map(function (g) {
      return '<button type="button" class="' + (state.channel === g ? "active" : "") + '" data-ens-tab="' + g + '">' + esc(tx(g)) + " (" + counts[g] + ")</button>";
    }).join("") + "</div>";
  }
  function filtersHtml(today) {
    var base = filterRows(state.rows, { channel: state.channel, scan: state.scan }, today);
    var batches = {}, carriers = {};
    base.forEach(function (r) {
      var b = String(r.batch || ""); if (b) batches[b] = (batches[b] || 0) + 1;
      var c = String(r.carrier || ""); if (c) carriers[c] = (carriers[c] || 0) + 1;
    });
    var batchOpts = Object.keys(batches).sort().map(function (b) { return option(b, b + " (" + batches[b] + ")", state.batch === b); }).join("");
    var carrierOpts = Object.keys(carriers).sort().map(function (c) { return option(c, c, state.carrier === c); }).join("");
    var floorOpts = FLOORS.map(function (f) { return option(f, tx(f), state.floor === f); }).join("");
    return '<div class="ens-filters">' +
      '<div><label>' + esc(tx("scan")) + '</label><select data-ens-filter="scan">' +
        option("no_scan", tx("noScan"), state.scan === "no_scan") + option("all", tx("all"), state.scan === "all") + option("not_checkable", tx("cant"), state.scan === "not_checkable") +
      "</select></div>" +
      '<div><label>' + esc(tx("batch")) + '</label><select data-ens-filter="batch">' + option("", tx("any"), !state.batch) + batchOpts + "</select></div>" +
      '<div><label>' + esc(tx("age")) + '</label><select data-ens-filter="age">' +
        option("any", tx("any"), state.age === "any") + option("1", tx("age1"), state.age === "1") + option("2-3", tx("age23"), state.age === "2-3") + option("4+", tx("age4"), state.age === "4+") +
      "</select></div>" +
      '<div><label>' + esc(tx("carrier")) + '</label><select data-ens-filter="carrier">' + option("", tx("any"), !state.carrier) + carrierOpts + "</select></div>" +
      '<div><label>' + esc(tx("floor")) + '</label><select data-ens-filter="floor">' + option("", tx("any"), !state.floor) + floorOpts + "</select></div>" +
      '<div><label>' + esc(tx("freshOnly")) + '</label><input type="checkbox" data-ens-filter="fresh"' + (state.fresh ? " checked" : "") + "></div>" +
      '<div><label>' + esc(tx("search")) + '</label><input id="ens-q" type="search" data-ens-filter="q" value="' + esc(state.q) + '" placeholder="' + esc(tx("search")) + '"></div>' +
      "</div>";
  }
  function rowHtml(r, today) {
    var id = String(r.shipment_id);
    var age = daysOld(r, today);
    var biz = bizDaysSince(r.label_date, today);
    var ship = dayKey(r.ship_by_date);
    var past = ship && ship < today;
    var href = trackHref(r.carrier, r.tracking_number);
    var track = href ? '<a href="' + href + '" target="_blank" rel="noopener">' + esc(r.tracking_number || "") + "</a>" : esc(r.tracking_number || "");
    var city = [r.ship_to_city, r.ship_to_state].filter(Boolean).join(", ");
    var msg = state.msgs[id];
    var note = r.floor_note == null ? "" : String(r.floor_note);
    var floors = FLOORS.map(function (f) { return option(f, tx(f), r.floor_status === f); }).join("");
    return "<tr><td><b>" + esc(r.order_number || "") + "</b></td>" +
      "<td class=\"sm\">" + esc(r.marketplace_order_id || "") + "</td>" +
      "<td class=\"sm\">" + esc(shortDate(r.label_date)) + "</td>" +
      '<td class="sm" title="' + esc(tx("ageTitle")) + '">' + (age == null ? "" : age) + " / " + (biz == null ? "" : biz) + "</td>" +
      '<td class="sm' + (past ? " ens-past" : "") + '">' + esc(shortDate(ship)) + "</td>" +
      "<td class=\"sm\">" + esc(r.carrier || "") + (track ? "<div>" + track + "</div>" : "") + "</td>" +
      "<td class=\"sm\">" + esc(r.batch || "") + "</td>" +
      "<td>" + esc(r.ship_to_name || "") + (city ? '<div class="muted sm">' + esc(city) + "</div>" : "") + "</td>" +
      "<td class=\"sm\">" + esc(r.scan_detail || "") + "</td>" +
      '<td><select data-ens-status="' + esc(id) + '">' + floors + "</select>" +
        (msg ? '<span class="ens-msg ' + (msg.ok ? "ok" : "bad") + '" data-ens-msg="' + esc(id) + '">' + esc(msg.text) + "</span>" : '<span class="ens-msg" data-ens-msg="' + esc(id) + '"></span>') +
      "</td>" +
      '<td><input class="ens-note" data-ens-note="' + esc(id) + '" value="' + esc(note) + '"></td>' +
      '<td class="sm ens-reason" title="' + esc(floorReasonText(r)) + '">' + esc(floorReasonText(r)) + "</td>" +
      '<td class="sm" title="' + esc(dayKey(r.floor_expected_ship)) + '">' + esc(floorShipText(r)) + "</td>" +
      '<td class="sm" data-ens-who="' + esc(id) + '">' + esc(editStamp(r)) + "</td></tr>";
  }
  function tableHtml(shown, today) {
    if (!shown.length) {
      var counts = tabCounts(state.rows);
      var text = (state.scan === "no_scan" || state.scan === "all") && !counts[state.channel]
        ? emptyLine(state.rows, state.channel)
        : tx("none");
      return '<p class="muted">' + esc(text) + "</p>";
    }
    var head = ["colOrder", "colMarket", "colLabel", "colAge", "colShip", "colTrack", "colBatch", "colWho", "colDetail", "colStatus", "colNote", "colReason", "colExpect", "colEdit"];
    return '<div class="tblwrap"><table class="sortable"><thead><tr>' + head.map(function (k) {
      return "<th>" + esc(tx(k)) + "</th>";
    }).join("") + "</tr></thead><tbody>" + shown.map(function (r) { return rowHtml(r, today); }).join("") + "</tbody></table></div>";
  }
  function viewHtml() {
    var today = denverToday(new Date());
    var latest = state.runs[0] || null;
    var when = latest && latest.run_at ? runHeadline(latest.run_at) : "";
    var head = when ? fill("run", { when: when }) : tx("noRun");
    var banner = staleRun(new Date(), latest && latest.run_date) ? '<div class="ens-banner">' + esc(tx("stale")) + "</div>" : "";
    var body = state.loading ? '<p class="muted">' + esc(tx("loading")) + "</p>" : (state.error ? '<p class="hint">' + esc(state.error) + "</p>" : tableHtml(filterRows(state.rows, filters(), today), today));
    return '<div id="ens-root"><div class="card"><div class="suprow"><h2>' + esc(tx("title")) + '</h2><button type="button" class="ghost sm" id="ens-refresh">' + esc(tx("refresh")) + "</button></div>" +
      '<p class="hint">' + esc(tx("hint")) + "</p>" +
      '<p class="ens-run"><b>' + esc(head) + "</b></p>" + banner +
      '<div class="ens-counts" id="ens-counts">' + countsHtml(today) + "</div>" +
      tabsHtml() + filtersHtml(today) + '<div data-ens-table>' + body + "</div></div></div>";
  }
  function bind(host) {
    if (!host || host.__ensOn) return;
    host.__ensOn = true;
    host.addEventListener("click", onClick);
    host.addEventListener("change", onFilter);
    host.addEventListener("focusout", onBlur);
    host.addEventListener("input", onInput);
  }
  function paint() {
    var host = $("view");
    if (!host || !state.viewOpen) return;
    var q = $("ens-q");
    if (q && doc().activeElement === q) state.q = q.value;
    styleOnce();
    host.innerHTML = viewHtml();
    bind($("ens-root"));
  }
  function reload() {
    var token = ++state.token;
    state.loading = true;
    state.error = "";
    paint();
    var db = client();
    loadPack(db).then(function (pack) {
      if (!state.viewOpen || token !== state.token) return;
      state.loading = false;
      state.rows = pack.rows || [];
      state.runs = pack.runs || [];
      state.error = pack.error || "";
      paint();
    });
  }
  function showMsg(id, ok, text) {
    state.msgs[id] = { ok: ok, text: text };
    var el = doc() && doc().querySelector ? doc().querySelector('[data-ens-msg="' + id + '"]') : null;
    if (!el) return;
    el.textContent = text;
    el.className = "ens-msg " + (ok ? "ok" : "bad");
  }
  function pushFloor(row, prevStatus, prevNote) {
    var db = client();
    var id = String(row.shipment_id);
    if (!db) { showMsg(id, false, tx("signedOut")); return; }
    var gen = (state.gen[id] = (state.gen[id] || 0) + 1);
    var sent = state.token;
    saveFloor(db, row.shipment_id, row.floor_status, row.floor_note).then(function (res) {
      if (state.gen[id] !== gen || sent !== state.token) return;
      if (res && res.error) {
        row.floor_status = prevStatus;
        row.floor_note = prevNote;
        showMsg(id, false, res.error.message || "Save failed");
        var sel = doc().querySelector('[data-ens-status="' + id + '"]');
        if (sel) sel.value = prevStatus;
        return;
      }
      var got = res && res.data && res.data[0];
      if (got) {
        row.floor_status = got.floor_status;
        row.floor_note = got.floor_note;
        row.floor_updated_by = got.floor_updated_by;
        row.floor_updated_at = got.floor_updated_at;
      }
      showMsg(id, true, tx("saved"));
      var who = doc().querySelector('[data-ens-who="' + id + '"]');
      if (who) who.textContent = editStamp(row);
      var counts = $("ens-counts");
      if (counts) counts.innerHTML = countsHtml(denverToday(new Date()));
    }).catch(function (e) {
      if (state.gen[id] !== gen) return;
      row.floor_status = prevStatus;
      row.floor_note = prevNote;
      showMsg(id, false, (e && e.message) || "Save failed");
    });
  }
  function onClick(e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    if (t.id === "ens-refresh") { reload(); return; }
    var tab = t.getAttribute("data-ens-tab");
    if (!tab) return;
    state.channel = tab;
    state.batch = "";
    state.carrier = "";
    paint();
  }
  function onFilter(e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    var filter = t.getAttribute("data-ens-filter");
    if (filter) {
      if (filter === "q") return;
      if (filter === "fresh") state.fresh = !!t.checked;
      else state[filter] = t.value;
      if (filter === "scan") { state.batch = ""; state.carrier = ""; }
      paint();
      return;
    }
    var sid = t.getAttribute("data-ens-status");
    if (!sid) return;
    var row = findRow(sid);
    if (!row || t.value === row.floor_status) return;
    var prev = row.floor_status;
    row.floor_status = t.value;
    pushFloor(row, prev, row.floor_note);
  }
  function onBlur(e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    var sid = t.getAttribute("data-ens-note");
    if (!sid) return;
    var row = findRow(sid);
    if (!row) return;
    var note = t.value;
    if (note === (row.floor_note == null ? "" : String(row.floor_note))) return;
    var prev = row.floor_note;
    row.floor_note = note;
    pushFloor(row, row.floor_status, prev);
  }
  function onInput(e) {
    var t = e.target;
    if (!t || t.id !== "ens-q") return;
    state.q = t.value;
    var hold = doc() && doc().querySelector ? doc().querySelector("[data-ens-table]") : null;
    if (!hold) return;
    var today = denverToday(new Date());
    hold.innerHTML = tableHtml(filterRows(state.rows, filters(), today), today);
  }
  function render() { paint(); }
  function openView(ev) {
    if (ev && ev.preventDefault) { ev.preventDefault(); ev.stopPropagation(); }
    state.viewOpen = true;
    var nav = $("nav");
    if (nav) {
      var items = nav.querySelectorAll(".navitem");
      for (var i = 0; i < items.length; i++) items[i].classList.remove("active");
    }
    var mine = $("ens-nav");
    if (mine) mine.classList.add("active");
    try {
      var n = $("nav"), b = $("navBackdrop");
      if (n) n.classList.remove("open");
      if (b) b.classList.remove("show");
    } catch (e) {}
    reload();
  }
  function ensureNav() {
    var nav = $("nav");
    if (!nav || $("ens-nav")) return;
    var anchor = $("shs-nav");
    if (!anchor || !anchor.parentNode) return;
    var btn = doc().createElement("button");
    btn.type = "button";
    btn.id = "ens-nav";
    btn.className = "navitem";
    btn.innerHTML = '<i class="navico" data-lucide="search"></i><span>' + esc(tx("title")) + '</span>';
    btn.addEventListener("click", openView);
    if (anchor.nextSibling) anchor.parentNode.insertBefore(btn, anchor.nextSibling);
    else anchor.parentNode.appendChild(btn);
    try { if (root.lucide && root.lucide.createIcons) root.lucide.createIcons(); } catch (e) {}
  }
  function ensureOrdersLink() {
    var view = $("view");
    if (!view || $("ens-orders-link") || $("ens-root")) return;
    var buttons = view.querySelectorAll(".ordtabs button");
    var on = false;
    for (var i = 0; i < buttons.length; i++) {
      var oc = buttons[i].getAttribute("onclick") || "";
      if (oc.indexOf("ordersecom") >= 0 && buttons[i].classList.contains("active")) on = true;
    }
    if (!on) return;
    var h2 = view.querySelector("h2");
    if (!h2) return;
    var link = doc().createElement("button");
    link.type = "button";
    link.id = "ens-orders-link";
    link.className = "ghost sm";
    link.textContent = tx("ordersLink");
    link.addEventListener("click", openView);
    h2.appendChild(link);
  }
  function watch() {
    var nav = $("nav");
    if (nav && !nav.__ensObs && typeof MutationObserver === "function") {
      ensureNav();
      var obs = new MutationObserver(function () { ensureNav(); });
      nav.__ensObs = obs;
      obs.observe(nav, { childList: true });
    }
    var view = $("view");
    if (view && !view.__ensViewObs && typeof MutationObserver === "function") {
      ensureOrdersLink();
      var vobs = new MutationObserver(function () { ensureOrdersLink(); });
      view.__ensViewObs = vobs;
      vobs.observe(view, { childList: true });
    }
  }

  if (doc()) {
    doc().addEventListener("click", function (e) {
      var it = e.target && e.target.closest ? e.target.closest(".navitem") : null;
      if (!it || it.id === "ens-nav") return;
      state.viewOpen = false;
    }, true);
    doc().addEventListener("click", function (e) {
      var t = e.target;
      if (!t || !t.id || t.id.indexOf("lang-") !== 0 || !state.viewOpen) return;
      var ae = doc().activeElement;
      if (ae && ae.getAttribute && ae.getAttribute("data-ens-note")) return;
      render();
    });
    if (doc().readyState === "loading") doc().addEventListener("DOMContentLoaded", watch);
    else watch();
  }
  root.SMK_VIEW_LOCKS = root.SMK_VIEW_LOCKS || [];
  root.SMK_VIEW_LOCKS.push(function () { return state.viewOpen; });

  var api = {
    open: openView,
    bizDaysSince: bizDaysSince,
    calendarDays: calendarDays,
    denverParts: denverParts,
    denverToday: denverToday,
    staleRun: staleRun,
    runHeadline: runHeadline,
    tabCounts: tabCounts,
    countStrip: countStrip,
    filterRows: filterRows,
    sortRows: sortRows,
    emptyLine: emptyLine,
    floorPayload: floorPayload,
    floorReasonText: floorReasonText,
    floorShipText: floorShipText,
    loadPack: loadPack,
    saveFloor: saveFloor,
    PAGE: PAGE
  };
  root.ECOM_NOSCAN = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
