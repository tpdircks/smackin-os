/* ============================================================================
   Smackin' OS - Fulfillment individuals charts  (imr.js)
   Read-only I-MR charts on Daily Metrics. No inventory, demand, or order
   writes. A marked day is a prompt to ask what changed.
   Center = average of the plotted daily values.
   Moving range = absolute difference between consecutive plotted points,
   in date order. A gap in logged days is not a point and is not filled in.
   Limits = center +/- 2.66 x average moving range.
   2 sigma = center +/- (2/3) x that same distance.
   Signals: a point beyond a limit; 8 plotted points in a row on one side
   of the center; 2 of 3 plotted points beyond the same 2-sigma line.
   Series start at 2026-07-20 (the live OS log). Earlier days are not plotted.
   ========================================================================== */
(function (root) {
  "use strict";

  var START = "2026-07-20";
  var E2 = 2.66;
  var cfg = (root && root.SMACKIN_CONFIG) || {};
  var sb = null;
  var gen = 0;
  var state = { status: "idle", html: "", error: "" };

  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var SIGNAL = {
    "above-limit": "beyond the upper limit",
    "below-limit": "beyond the lower limit",
    "run-above": "8 in a row above the center",
    "run-below": "8 in a row below the center",
    "two-of-three-above": "2 of 3 beyond the upper 2-sigma line",
    "two-of-three-below": "2 of 3 beyond the lower 2-sigma line"
  };

  function ymd(v) { return String(v || "").slice(0, 10); }
  function finite(v) {
    if (v == null || v === "") return null;
    var n = typeof v === "number" ? v : parseFloat(v);
    return isFinite(n) ? n : null;
  }
  function gt(a, b) { return a - b > 1e-9; }
  function lt(a, b) { return b - a > 1e-9; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmt(n) {
    if (n == null || !isFinite(n)) return "";
    var rounded = Math.round(n * 10) / 10;
    try {
      if (Math.abs(rounded - Math.round(rounded)) < 0.05) return Math.round(rounded).toLocaleString("en-US");
      return rounded.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    } catch (e) {
      return String(rounded);
    }
  }
  function pretty(iso) {
    var p = ymd(iso).split("-");
    if (p.length < 3) return String(iso || "");
    return (MON[+p[1] - 1] || p[1]) + " " + (+p[2]);
  }
  function isMiniNotes(notes) {
    var n = String(notes || "").replace(/\s+/g, " ").trim().toUpperCase();
    return n === "MINI BUCKETS" || n === "MINI BUCKET";
  }
  function isRetailChannel(channel) {
    return String(channel || "retail").toLowerCase() === "retail";
  }

  function cleanOptionalCount(v) {
    if (v === "" || v == null) return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  /* Same day-header payload Daily Production saves. Blank crew and hours
     stay null. A save that does not mention them leaves them off the row
     so the other fields can save on their own. Blank counter fields stay
     omitted, which is the existing counter behavior. */
  function shapeProdDayRow(date, channel, patch, op, now) {
    var row = Object.assign({ prod_date: date, channel: channel || "retail" }, patch || {}, {
      updated_by: op || "",
      updated_at: now || new Date().toISOString()
    });
    ["counter_start", "counter_end", "pallets_used"].forEach(function (k) {
      if (row[k] === "" || row[k] == null) delete row[k];
      else row[k] = Number(row[k]);
    });
    ["crew", "hours"].forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(row, k)) return;
      row[k] = cleanOptionalCount(row[k]);
    });
    return row;
  }

  function individuals(points) {
    var empty = { points: [], n: 0, center: null, mrBar: null, ucl: null, lcl: null, upper2: null, lower2: null, signals: [] };
    var src = (points || []).filter(function (p) {
      return p && ymd(p.date) && finite(p.value) != null;
    }).map(function (p) {
      return { date: ymd(p.date), value: finite(p.value), signals: [] };
    });
    src.sort(function (a, b) {
      if (a.date < b.date) return -1;
      if (a.date > b.date) return 1;
      return 0;
    });
    if (!src.length) return empty;
    var i, sum = 0;
    for (i = 0; i < src.length; i++) sum += src[i].value;
    var center = sum / src.length;
    var mrSum = 0;
    var mrs = [];
    for (i = 1; i < src.length; i++) {
      var mr = Math.abs(src[i].value - src[i - 1].value);
      mrs.push(mr);
      mrSum += mr;
    }
    var mrBar = mrs.length ? mrSum / mrs.length : null;
    var span = mrBar == null ? null : E2 * mrBar;
    var two = span == null ? null : (2 / 3) * span;
    var ucl = span == null ? null : center + span;
    var lcl = span == null ? null : center - span;
    var upper2 = two == null ? null : center + two;
    var lower2 = two == null ? null : center - two;
    var signals = [];
    function add(idx, type) {
      src[idx].signals.push(type);
      signals.push({ date: src[idx].date, type: type, index: idx });
    }
    function side(v) {
      if (gt(v, center)) return 1;
      if (lt(v, center)) return -1;
      return 0;
    }
    if (span != null) {
      for (i = 0; i < src.length; i++) {
        if (gt(src[i].value, ucl)) add(i, "above-limit");
        else if (lt(src[i].value, lcl)) add(i, "below-limit");
      }
    }
    if (src.length >= 8) {
      for (i = 7; i < src.length; i++) {
        var s0 = side(src[i].value);
        if (!s0) continue;
        var ok = true;
        var j;
        for (j = i - 7; j <= i; j++) {
          if (side(src[j].value) !== s0) { ok = false; break; }
        }
        if (ok) add(i, s0 > 0 ? "run-above" : "run-below");
      }
    }
    if (two != null && src.length >= 3) {
      for (i = 2; i < src.length; i++) {
        var up = 0, down = 0;
        for (j = i - 2; j <= i; j++) {
          if (gt(src[j].value, upper2)) up++;
          if (lt(src[j].value, lower2)) down++;
        }
        if (up >= 2) add(i, "two-of-three-above");
        if (down >= 2) add(i, "two-of-three-below");
      }
    }
    return {
      points: src.map(function (p, idx) {
        return {
          date: p.date,
          value: p.value,
          mr: idx === 0 ? null : mrs[idx - 1],
          signals: p.signals.slice()
        };
      }),
      n: src.length,
      center: center,
      mrBar: mrBar,
      ucl: ucl,
      lcl: lcl,
      upper2: upper2,
      lower2: lower2,
      signals: signals
    };
  }

  function sumByDay(rows, dateField, valueField, keep) {
    var map = {};
    (rows || []).forEach(function (r) {
      if (!r || (keep && !keep(r))) return;
      var d = ymd(r[dateField]);
      if (!d || d < START) return;
      var v = finite(r[valueField]);
      if (v == null) return;
      if (!map[d]) map[d] = 0;
      map[d] += v;
    });
    return Object.keys(map).sort().map(function (d) { return { date: d, value: map[d] }; });
  }

  function ecomLabelsByDay(rows) {
    return sumByDay(rows, "fdate", "ecom_total");
  }

  function retailCasesByDay(rows) {
    return sumByDay(rows, "prod_date", "cases", function (r) {
      return isRetailChannel(r.channel) && !isMiniNotes(r.notes);
    });
  }

  function ratePoints(casePoints, dayRows, mode) {
    var cases = {};
    (casePoints || []).forEach(function (p) {
      if (p && p.date && finite(p.value) != null) cases[ymd(p.date)] = finite(p.value);
    });
    var header = {};
    (dayRows || []).forEach(function (r) {
      if (!r || !isRetailChannel(r.channel)) return;
      var d = ymd(r.prod_date);
      if (!d || d < START) return;
      header[d] = r;
    });
    var out = [];
    Object.keys(cases).sort().forEach(function (d) {
      var row = header[d];
      if (!row) return;
      var hours = finite(row.hours);
      var crew = finite(row.crew);
      if (hours == null || !(hours > 0)) return;
      if (mode === "crew") {
        if (crew == null || !(crew > 0)) return;
        out.push({ date: d, value: cases[d] / (crew * hours) });
      } else {
        out.push({ date: d, value: cases[d] / hours });
      }
    });
    return out;
  }

  function sideOf(value, center) {
    if (gt(value, center)) return 1;
    if (lt(value, center)) return -1;
    return 0;
  }
  /* A run signal is stored on the day the window of 8 first completes, and
     on each plotted day that extends it. The streak itself starts earlier:
     the first plotted day on that same side of the center. */
  function runStreaks(result) {
    var groups = [];
    (result.signals || []).forEach(function (s) {
      if (s.type !== "run-above" && s.type !== "run-below") return;
      var prev = groups.length ? groups[groups.length - 1] : null;
      if (prev && prev.type === s.type && prev.signalEnd === s.index - 1) {
        prev.signalEnd = s.index;
        return;
      }
      groups.push({ type: s.type, signalStart: s.index, signalEnd: s.index });
    });
    return groups.map(function (g) {
      var want = g.type === "run-above" ? 1 : -1;
      var start = g.signalStart;
      while (start > 0 && sideOf(result.points[start - 1].value, result.center) === want) start--;
      return {
        type: g.type,
        start: start,
        end: g.signalEnd,
        startDate: result.points[start].date,
        endDate: result.points[g.signalEnd].date
      };
    });
  }
  function signalLines(result) {
    var streaks = runStreaks(result);
    var streakAt = {};
    streaks.forEach(function (st) { streakAt[st.type + ":" + st.end] = st; });
    var items = [];
    (result.signals || []).forEach(function (s) {
      if (s.type === "run-above" || s.type === "run-below") {
        var st = streakAt[s.type + ":" + s.index];
        if (!st) return;
        items.push(pretty(st.startDate) + " through " + pretty(st.endDate) + " · Ask what changed · " + SIGNAL[s.type]);
        return;
      }
      items.push(pretty(s.date) + " · Ask what changed · " + (SIGNAL[s.type] || s.type));
    });
    return items;
  }

  function chartSvg(result, yLabel) {
    var pts = result.points;
    var n = pts.length;
    var W = 760, H = 280, padL = 72, padR = 16, padT = 16, padB = 36;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    var vals = [result.center];
    pts.forEach(function (p) { vals.push(p.value); });
    if (result.ucl != null) vals.push(result.ucl, result.lcl, result.upper2, result.lower2);
    var lo = Math.min.apply(null, vals);
    var hi = Math.max.apply(null, vals);
    if (!(hi > lo)) { lo -= 1; hi += 1; }
    else {
      var pad = (hi - lo) * 0.08;
      lo -= pad;
      hi += pad;
    }
    function xAt(i) {
      if (n === 1) return padL + plotW / 2;
      return padL + plotW * (i / (n - 1));
    }
    function yAt(v) {
      return padT + plotH - ((v - lo) / (hi - lo)) * plotH;
    }
    var svg = "";
    var g;
    for (g = 0; g <= 3; g++) {
      var yv = lo + (hi - lo) * (g / 3);
      var y = yAt(yv);
      svg += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="#e6edf4"/>';
      svg += '<text x="' + (padL - 8) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="end" font-size="10" fill="#6E7C8A">' + esc(fmt(yv)) + "</text>";
    }
    svg += '<text transform="rotate(-90)" x="' + (-(padT + plotH / 2)).toFixed(1) + '" y="16" text-anchor="middle" font-size="11" fill="#445">' + esc(yLabel) + "</text>";
    function hline(v, color, dash, width) {
      if (v == null || !isFinite(v)) return;
      var y = yAt(v);
      svg += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="' + color + '" stroke-width="' + width + '"' + (dash ? ' stroke-dasharray="' + dash + '"' : "") + "/>";
    }
    hline(result.upper2, "#90a4ae", "2 3", "1");
    hline(result.lower2, "#90a4ae", "2 3", "1");
    hline(result.ucl, "#c62828", "6 4", "1.4");
    hline(result.lcl, "#c62828", "6 4", "1.4");
    hline(result.center, "#2e7d32", "", "1.6");
    var coords = pts.map(function (p, i) { return xAt(i).toFixed(1) + "," + yAt(p.value).toFixed(1); }).join(" ");
    if (n > 1) svg += '<polyline points="' + coords + '" fill="none" stroke="#1d4e89" stroke-width="1.6"/>';
    var runMark = {};
    runStreaks(result).forEach(function (st) {
      var k;
      for (k = st.start; k <= st.end; k++) runMark[k] = 1;
    });
    pts.forEach(function (p, i) {
      var beyond = p.signals.indexOf("above-limit") >= 0 || p.signals.indexOf("below-limit") >= 0;
      var ask = !!runMark[i] || p.signals.some(function (t) { return t !== "above-limit" && t !== "below-limit"; });
      var cx = xAt(i).toFixed(1);
      var cy = yAt(p.value).toFixed(1);
      var tip = pretty(p.date) + ": " + fmt(p.value);
      if (ask) svg += '<circle cx="' + cx + '" cy="' + cy + '" r="6" fill="none" stroke="#e07a1f" stroke-width="1.6"><title>' + esc(tip) + "</title></circle>";
      svg += '<circle cx="' + cx + '" cy="' + cy + '" r="' + (beyond ? "4.5" : "3") + '" fill="' + (beyond ? "#c62828" : "#1d4e89") + '"><title>' + esc(tip) + "</title></circle>";
    });
    var ticks = [];
    if (n <= 6) {
      for (g = 0; g < n; g++) ticks.push(g);
    } else {
      for (g = 0; g < 6; g++) ticks.push(Math.round(g * (n - 1) / 5));
    }
    var seen = {};
    ticks.forEach(function (i) {
      if (seen[i]) return;
      seen[i] = 1;
      svg += '<text x="' + xAt(i).toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle" font-size="10" fill="#6E7C8A">' + esc(pretty(pts[i].date)) + "</text>";
    });
    return '<svg viewBox="0 0 ' + W + " " + H + '" class="imr-svg" role="img" aria-label="' + esc(yLabel) + '">' + svg + "</svg>";
  }

  function legend(result) {
    var bits = '<span><i class="imr-swatch daily"></i>Daily value</span>' +
      '<span><i class="imr-swatch center"></i>Center line ' + esc(fmt(result.center)) + "</span>";
    if (result.ucl != null) {
      bits += '<span><i class="imr-swatch limit"></i>Upper limit ' + esc(fmt(result.ucl)) + "</span>" +
        '<span><i class="imr-swatch limit"></i>Lower limit ' + esc(fmt(result.lcl)) + "</span>" +
        '<span><i class="imr-swatch two"></i>2 sigma</span>';
    }
    var beyond = (result.signals || []).some(function (s) { return s.type === "above-limit" || s.type === "below-limit"; });
    var ask = (result.signals || []).some(function (s) { return s.type !== "above-limit" && s.type !== "below-limit"; });
    if (beyond) bits += '<span><i class="imr-swatch beyond"></i>Beyond a limit</span>';
    if (ask) bits += '<span><i class="imr-swatch ask"></i>Ask what changed</span>';
    return '<div class="imr-legend">' + bits + "</div>";
  }

  function panel(spec) {
    var title = '<h3>' + esc(spec.title) + "</h3>";
    if (spec.note) title += '<p class="hint">' + esc(spec.note) + "</p>";
    if (spec.err) {
      return '<div class="imr-panel">' + title + '<p class="imr-empty">Could not read this series.</p></div>';
    }
    if (!spec.points || !spec.points.length) {
      return '<div class="imr-panel">' + title + '<p class="imr-empty">' + esc(spec.empty) + "</p></div>";
    }
    var result = individuals(spec.points);
    var lines = signalLines(result);
    var span = pretty(result.points[0].date) + " through " + pretty(result.points[result.points.length - 1].date);
    var list = lines.length
      ? '<ul class="imr-signals">' + lines.map(function (line) { return "<li>" + esc(line) + "</li>"; }).join("") + "</ul>"
      : '<p class="hint">No marked days in this series.</p>';
    var limitsNote = result.n < 2 ? "Limits appear after two plotted days." : (result.n + " plotted days, " + span + ". Days with no log are left out.");
    return '<div class="imr-panel">' + title + legend(result) + chartSvg(result, spec.yLabel) +
      '<p class="hint">' + esc(limitsNote) + "</p>" + list + "</div>";
  }

  function renderCharts(input) {
    input = input || {};
    var ecom = input.ecomOk === false ? null : ecomLabelsByDay(input.ecomRows || []);
    var cases = input.palletOk === false ? null : retailCasesByDay(input.palletRows || []);
    var dayOk = input.dayOk !== false;
    var hour = dayOk && cases ? ratePoints(cases, input.dayRows || [], "hour") : null;
    var crew = dayOk && cases ? ratePoints(cases, input.dayRows || [], "crew") : null;
    var columns = input.columns !== false && dayOk;
    var rateEmpty = columns
      ? "This chart fills in once crew and hours are logged."
      : "This chart fills in once crew and hours are logged.";
    var rateNote = columns ? "" : "Crew and hours are not on the production day record yet.";
    var html = '<h2>Fulfillment individuals charts</h2>' +
      '<p class="hint">E-com labels and retail cases from Jul 20, 2026 through the latest logged day. The center line is the average of the plotted days. Limits are the center plus or minus 2.66 times the average moving range. The moving range is the gap between consecutive plotted days. A missing day is left out. A marked day is a prompt to ask what changed.</p>';
    html += panel({
      title: "E-com labels per day",
      yLabel: "E-com labels",
      note: "E-com labels from the daily fulfillment log.",
      points: ecom,
      err: input.ecomOk === false,
      empty: "No e-com labels logged from Jul 20, 2026."
    });
    html += panel({
      title: "Retail cases per day",
      yLabel: "Retail cases",
      note: "Retail cases are pallet cases for channel retail. MINI BUCKETS stay out of this chart.",
      points: cases,
      err: input.palletOk === false,
      empty: "No retail cases logged from Jul 20, 2026."
    });
    html += panel({
      title: "Retail cases per shift hour",
      yLabel: "Cases per shift hour",
      note: rateNote || "Retail cases divided by logged shift hours, on days where hours is greater than 0.",
      points: hour,
      err: !dayOk,
      empty: rateEmpty
    });
    html += panel({
      title: "Retail cases per crew-hour",
      yLabel: "Cases per crew-hour",
      note: rateNote || "Retail cases divided by crew times hours, on days where both are logged and greater than 0.",
      points: crew,
      err: !dayOk,
      empty: rateEmpty
    });
    return html;
  }

  function client() {
    if (sb) return sb;
    if (!root || !root.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return null;
    try { sb = root.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY); } catch (e) { sb = null; }
    return sb;
  }
  function fetchFrom(table, cols, dateCol, from) {
    var c = client();
    if (!c) return Promise.reject(new Error("Shared database is not connected."));
    var all = [];
    var step = 1000;
    function page(offset) {
      return c.from(table).select(cols).gte(dateCol, from).order(dateCol, { ascending: true }).range(offset, offset + step - 1)
        .then(function (r) {
          if (r && r.error) throw new Error(r.error.message || table);
          var rows = (r && r.data) || [];
          all = all.concat(rows);
          if (rows.length === step) return page(offset + step);
          return all;
        });
    }
    return page(0);
  }
  function fetchDays() {
    return fetchFrom("production_days", "prod_date,channel,crew,hours", "prod_date", START).then(function (rows) {
      return { ok: true, rows: rows, columns: true };
    }).catch(function (e) {
      var msg = (e && e.message) || String(e);
      if (/crew|hours/i.test(msg) && /column|schema/i.test(msg)) {
        return fetchFrom("production_days", "prod_date,channel", "prod_date", START).then(function (rows) {
          return { ok: true, rows: rows, columns: false };
        });
      }
      return { ok: false, rows: [], columns: false, err: msg };
    });
  }
  function settled(promise) {
    return promise.then(function (rows) { return { ok: true, rows: rows || [] }; }).catch(function (e) {
      return { ok: false, rows: [], err: (e && e.message) || String(e) };
    });
  }
  function load() {
    if (!client()) return Promise.resolve(renderCharts({ ecomOk: false, palletOk: false, dayOk: false }));
    return Promise.all([
      settled(fetchFrom("fulfillment_daily", "fdate,ecom_total", "fdate", START)),
      settled(fetchFrom("production_pallets", "prod_date,channel,cases,notes", "prod_date", START)),
      fetchDays()
    ]).then(function (parts) {
      var days = parts[2] || { ok: false, rows: [], columns: false };
      return renderCharts({
        ecomRows: parts[0].rows,
        palletRows: parts[1].rows,
        dayRows: days.rows,
        ecomOk: parts[0].ok,
        palletOk: parts[1].ok,
        dayOk: days.ok,
        columns: !!days.columns
      });
    });
  }

  function ensureStyle() {
    if (!root || !root.document || !root.document.getElementById) return;
    if (root.document.getElementById("imr-style")) return;
    var s = root.document.createElement("style");
    s.id = "imr-style";
    s.textContent = [
      ".imr-panel{background:#f7fafc;border:1px solid var(--line,#e6edf4);border-radius:10px;padding:12px 12px 8px;margin:0 0 12px}",
      ".imr-panel h3{margin:0 0 4px;font-size:15px;color:var(--navy,#04223b)}",
      ".imr-legend{display:flex;gap:12px;flex-wrap:wrap;font-size:12px;font-weight:600;color:#445;margin:4px 0 8px}",
      ".imr-swatch{display:inline-block;width:18px;height:0;border-top-width:3px;border-top-style:solid;margin-right:5px;vertical-align:middle}",
      ".imr-swatch.daily{border-top-color:#1d4e89}",
      ".imr-swatch.center{border-top-color:#2e7d32}",
      ".imr-swatch.limit{border-top-color:#c62828;border-top-style:dashed}",
      ".imr-swatch.two{border-top-color:#90a4ae;border-top-style:dashed}",
      ".imr-swatch.beyond{width:9px;height:9px;border:0;border-radius:50%;background:#c62828;vertical-align:-1px}",
      ".imr-swatch.ask{width:9px;height:9px;border:2px solid #e07a1f;border-radius:50%;background:transparent;vertical-align:-1px}",
      ".imr-svg{width:100%;height:auto;display:block}",
      ".imr-empty{margin:8px 0;color:#3d4c5c}",
      ".imr-signals{margin:6px 0 2px;padding-left:18px}",
      ".imr-signals li{margin:2px 0}"
    ].join("");
    (root.document.head || root.document.documentElement).appendChild(s);
  }
  function slotInner() {
    if (state.status === "ready") return state.html;
    if (state.status === "error") {
      return '<h2>Fulfillment individuals charts</h2><p class="hint">' + esc(state.error || "Could not load the charts.") + "</p>";
    }
    return '<h2>Fulfillment individuals charts</h2><p class="hint">Loading individuals charts...</p>';
  }
  function publish() {
    if (!root || !root.document || typeof root.setTimeout !== "function") return;
    root.setTimeout(function () {
      var slot = root.document.getElementById("imr-slot");
      if (!slot) return;
      slot.innerHTML = slotInner();
    }, 0);
  }
  function reset() {
    gen++;
    state = { status: "idle", html: "", error: "" };
  }
  function ensure() {
    if (state.status !== "idle") return;
    if (!root || !root.document) return;
    var g = gen;
    state.status = "loading";
    load().then(function (html) {
      if (g !== gen) return;
      state.status = "ready";
      state.html = html;
      publish();
    }).catch(function (e) {
      if (g !== gen) return;
      state.status = "error";
      state.error = (e && e.message) || "Could not load the charts.";
      publish();
    });
  }
  function card() {
    ensureStyle();
    ensure();
    return '<div class="card" id="imr-slot">' + slotInner() + "</div>";
  }

  var api = {
    START: START,
    individuals: individuals,
    ecomLabelsByDay: ecomLabelsByDay,
    retailCasesByDay: retailCasesByDay,
    ratePoints: ratePoints,
    signalLines: signalLines,
    renderCharts: renderCharts,
    cleanOptionalCount: cleanOptionalCount,
    shapeProdDayRow: shapeProdDayRow,
    isMiniNotes: isMiniNotes,
    card: card,
    ensure: ensure,
    reset: reset
  };
  if (root) root.IMR = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
