/* ============================================================================
   Smackin' OS - Demand Report  (demand-report.js)
   Self-serve live demand vs on-hand. Anyone on the team can open Plan >
   Demand Report, refresh, and download Excel, CSV, or PDF.
   Read-only. Uses existing DB helpers and tables. No new Supabase tables.
   Open demand follows Make Plan classifyLine (Open/New, skip ASN/invoice,
   skip Target POs from before this week). On-hand is SUM(stock.qty) per
   item, matching items.id or items.code so a code-keyed stock row still
   counts. Standalone. Does not edit app.js. No timers.
   ========================================================================== */
(function (root) {
  "use strict";

  var PACK_LABEL = {
    seed4: "4 oz",
    bag15: "1.5 oz",
    bucket15: "1.5 oz bucket",
    dt275: "2.75 oz",
    cashew: "Cashews",
    minibucket: "Mini bucket"
  };
  var PACK_BAGS = { seed4: 72, bag15: 72, minibucket: 24, cashew: 72, bucket15: 54, dt275: 16 };
  var HOLD = { "RETURNS-HOLD": 1, QUARANTINE: 1, "QA-HOLD": 1 };
  var FLAVOR_ALIAS = {
    original: "ogoriginal",
    og: "ogoriginal",
    cinnamonchurros: "cinnamonchurro",
    deepdishpizza: "pcapizza",
    cheezypizza: "pcapizza"
  };

  var open = false;
  var asOf = null;
  var lastReport = null;
  var liveFresh = null;
  var ui = { shortagesOnly: false, pack: "", channel: "", q: "", orderQ: "" };
  var STALE_HOURS = 4;
  var STALE_RED_HOURS = 8;
  var BIZ_START = 6;
  var BIZ_END = 18;

  function num(v) {
    var n = Number(v);
    return isFinite(n) ? n : 0;
  }
  function round3(n) {
    return Math.round(num(n) * 1000) / 1000;
  }
  function fmt(n) {
    var x = round3(n);
    try { return x.toLocaleString("en-US"); } catch (e) { return String(x); }
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function $(id) { return document.getElementById(id); }
  function toast(m) {
    if (root.UI && typeof root.UI.toast === "function") {
      try { root.UI.toast(m); return; } catch (e) {}
    }
    var t = $("toast");
    if (t) {
      t.textContent = m;
      t.classList.add("show");
      setTimeout(function () { t.classList.remove("show"); }, 2200);
    }
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function ymd(d) {
    d = d || new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function stampMountain(d) {
    d = d || new Date();
    try {
      var date = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Denver", month: "short", day: "numeric", year: "numeric"
      }).format(d);
      var time = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Denver", hour: "numeric", minute: "2-digit"
      }).format(d);
      var tz = "";
      new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Denver", timeZoneName: "short"
      }).formatToParts(d).forEach(function (p) {
        if (p.type === "timeZoneName") tz = p.value;
      });
      return date + ", " + time + (tz ? " " + tz : " MT");
    } catch (e) {
      return d.toLocaleString();
    }
  }
  function stampLocal(d) {
    d = d || new Date();
    try { return d.toLocaleString(); } catch (e) { return String(d); }
  }
  function parseStamp(v) {
    if (!v) return null;
    var d = v instanceof Date ? v : new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }
  function maxStamp(rows, fields) {
    var best = null;
    (rows || []).forEach(function (row) {
      if (!row) return;
      (fields || []).forEach(function (f) {
        var d = parseStamp(row[f]);
        if (d && (!best || d.getTime() > best.getTime())) best = d;
      });
    });
    return best ? best.toISOString() : "";
  }
  function denverParts(d) {
    d = d || new Date();
    try {
      var parts = {};
      new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Denver", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
      }).formatToParts(d).forEach(function (p) { parts[p.type] = p.value; });
      return { weekday: parts.weekday || "", hour: parseInt(parts.hour, 10) || 0 };
    } catch (e) {
      return { weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()], hour: d.getHours() };
    }
  }
  function isBusinessHours(now) {
    var p = denverParts(now || new Date());
    if (p.weekday === "Sat" || p.weekday === "Sun") return false;
    return p.hour >= BIZ_START && p.hour < BIZ_END;
  }
  function ageHours(iso, now) {
    var d = parseStamp(iso);
    if (!d) return Infinity;
    return ((now || new Date()).getTime() - d.getTime()) / 3600000;
  }
  function staleLevel(iso, now, watch) {
    if (!watch) return "";
    now = now || new Date();
    if (!isBusinessHours(now)) return "";
    var h = ageHours(iso, now);
    if (h <= STALE_HOURS) return "";
    if (!isFinite(h) || h > STALE_RED_HOURS) return "red";
    return "amber";
  }
  function sourceFresh(key, label, field, iso, now, watch) {
    var level = staleLevel(iso, now, watch);
    return {
      key: key,
      label: label,
      field: field,
      at: iso || "",
      display: iso ? stampMountain(parseStamp(iso)) : "No timestamp",
      stale: !!level,
      level: level
    };
  }
  function freshnessFromRows(ctx) {
    ctx = ctx || {};
    var now = ctx.now || new Date();
    var live = ctx.liveFresh || liveFresh || {};
    var stockAt = live.stock || maxStamp(ctx.stock, ["updated_at"]);
    var ordersAt = live.orders || maxStamp(ctx.orders, ["created_at"]);
    var demandAt = live.demand_lines || maxStamp(ctx.lines, ["created_at"]);
    var prodAt = live.production_days || maxStamp(ctx.prodDays, ["updated_at", "created_at"]);
    var sources = [
      sourceFresh("stock", "Stock", "MAX(updated_at)", stockAt, now, true),
      sourceFresh("demand_lines", "Demand lines", "MAX(created_at)", demandAt, now, true),
      sourceFresh("orders", "Orders", "MAX(created_at)", ordersAt, now, false),
      sourceFresh("production_days", "Production days", "MAX(updated_at)", prodAt, now, false)
    ];
    var stale = sources.filter(function (s) { return s.stale; });
    return {
      now: now,
      businessHours: isBusinessHours(now),
      sources: sources,
      stale: stale,
      anyStale: stale.length > 0,
      worst: stale.some(function (s) { return s.level === "red"; }) ? "red" : (stale.length ? "amber" : "")
    };
  }
  function freshnessLines(fresh) {
    fresh = fresh || { sources: [] };
    return (fresh.sources || []).map(function (s) {
      return s.label + " " + s.field + ": " + s.display + (s.stale ? "  STALE" : "");
    });
  }
  function denverISO(d) {
    try {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit"
      }).format(d || new Date());
    } catch (e) {
      return ymd(d);
    }
  }
  function normFlavor(s) {
    var k = String(s || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
    return FLAVOR_ALIAS[k] || k;
  }
  function parseDue(v) {
    var s = String(v || "").trim();
    var iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (iso) return iso[1] + "-" + iso[2] + "-" + iso[3];
    var us = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s);
    if (!us) return "";
    var y = parseInt(us[3], 10);
    if (y < 100) y += 2000;
    var m = String(parseInt(us[1], 10));
    var d = String(parseInt(us[2], 10));
    if (m.length < 2) m = "0" + m;
    if (d.length < 2) d = "0" + d;
    return y + "-" + m + "-" + d;
  }
  function weekMonday(today) {
    var iso = today || denverISO(new Date());
    var d = new Date(iso + "T12:00:00Z");
    var back = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - back);
    return d.toISOString().slice(0, 10);
  }
  function linePack(line) {
    if (root.MAKE_PLAN && typeof root.MAKE_PLAN.linePack === "function") {
      try { return root.MAKE_PLAN.linePack(line); } catch (e) {}
    }
    var notes = String(line && line.notes || "");
    var tag = /\[\[PACK:(seed4|cashew|minibucket|bucket15|dt275)\]\]/.exec(notes);
    if (tag) return tag[1];
    var blob = [line && line.desc, line && line.notes, line && line.flavor, line && line.uom].join(" ");
    if (/1\.5\s*oz/i.test(blob) && !/bucket|54/i.test(blob)) return "bag15";
    var code = String(line && line.flavor_code || "");
    var flavor = String(line && line.flavor || "");
    if (/^DT275-/i.test(code) || /2\.75\s*oz/i.test(flavor)) return "dt275";
    if (code === "NUTS-BBQ" || code === "NUTS-CINNAMONCHURRO" || /^cashews?\b/i.test(flavor)) return "cashew";
    if (code === "SMA77037" || /mini\s*bucket/i.test(flavor)) return "minibucket";
    if (/\b54\b/.test(blob) && /1\.5/.test(blob)) return "bucket15";
    return "seed4";
  }
  function bagsPer(pack) { return PACK_BAGS[pack] || 72; }
  function lineOpen(line, today) {
    if (root.MAKE_PLAN && typeof root.MAKE_PLAN.classifyLine === "function") {
      try { return !!root.MAKE_PLAN.classifyLine(line, today).keep; } catch (e) {}
    }
    if (!line) return false;
    var st = String(line.status || "Open");
    if (st !== "Open" && st !== "New") return false;
    var stage = (/\[\[SPSSTAGE:([a-z0-9-]+)\]\]/.exec(String(line.notes || "")) || [])[1] || "";
    if (stage === "asn-accepted" || stage === "invoice-pending" || stage === "complete") return false;
    if (/target/i.test(String(line.partner || ""))) {
      var due = parseDue(line.due_date);
      if (due && due < weekMonday(today)) return false;
    }
    return true;
  }
  function poKey(partner, po) {
    return String(partner || "").trim().toLowerCase() + "\n" + String(po || "").trim();
  }
  function stagedMap(rows) {
    var map = {};
    (rows || []).forEach(function (row) {
      if (!row || !row.po) return;
      map[poKey(row.partner, row.po)] = row;
    });
    return map;
  }
  function itemKeys(it) {
    var keys = [];
    if (!it) return keys;
    if (it.id) keys.push(String(it.id));
    if (it.code && keys.indexOf(String(it.code)) < 0) keys.push(String(it.code));
    return keys;
  }
  // SUM(qty) for every stock row whose item_id is this item's id or code.
  function sumStock(stock, item, skipHold) {
    var keys = {};
    itemKeys(item).forEach(function (k) { keys[k] = 1; });
    var n = 0;
    (stock || []).forEach(function (row) {
      if (!row || !keys[row.item_id]) return;
      if (skipHold && HOLD[String(row.location || "").toUpperCase()]) return;
      n += num(row.qty);
    });
    return round3(n);
  }
  function onHandForItem(item, stock) {
    if (!item) return 0;
    // SUM(qty) for stock rows keyed by items.id or items.code. DB.onHand
    // resolves to one key, so a mixed id/code ledger would drop the other.
    return sumStock(stock, item, false);
  }
  function flavorOfItem(it) {
    var f = String((it && (it.flavor || it.name)) || "");
    f = f.replace(/^Bags?\s+[\d.]+\s*oz\s*[-:]\s*/i, "").trim();
    return f;
  }
  function itemsForPack(items, pack, flavor) {
    var want = normFlavor(flavor);
    var catWant = pack === "bag15" ? "bag15" : pack === "dt275" ? "dollartree275" : pack === "cashew" ? "cashews" : pack === "seed4" ? "bag4" : "";
    var hits = [];
    (items || []).forEach(function (it) {
      if (!it) return;
      var cat = String(it.category || "").toLowerCase();
      var blob = ((it.id || "") + " " + (it.code || "") + " " + (it.name || "") + " " + (it.flavor || "")).toLowerCase();
      if (pack === "minibucket") {
        if (cat === "bucket") return;
        if (/mini/.test(blob) && /bucket/.test(blob)) hits.push(it);
        return;
      }
      if (pack === "bucket15") {
        if ((/bucket/.test(blob) && /1\.5|54/.test(blob)) || String(it.code || "") === "VP48" || String(it.id || "") === "VP48") hits.push(it);
        return;
      }
      if (pack === "cashew") {
        if (cat !== "cashews" && !/^nuts-/i.test(String(it.id || "")) && !/^nuts-/i.test(String(it.code || ""))) return;
        if (normFlavor(flavorOfItem(it)) === want || blob.indexOf(want.replace(/cashews/, "")) >= 0) hits.push(it);
        return;
      }
      if (pack === "dt275") {
        if (cat !== "dollartree275" && cat !== "bag275" && !/^dt275-/i.test(String(it.id || ""))) return;
        if (!want || normFlavor(flavorOfItem(it)) === want || normFlavor(it.flavor) === want || blob.indexOf(want.replace(/275oz/, "").replace(/oz/, "")) >= 0) hits.push(it);
        return;
      }
      if (catWant && cat !== catWant) return;
      var fl = normFlavor(flavorOfItem(it));
      if (fl === want) hits.push(it);
    });
    return hits;
  }
  function onHandForSku(items, stock, pack, flavor) {
    var hits = itemsForPack(items, pack, flavor);
    var seen = {};
    var bags = 0;
    var codes = [];
    hits.forEach(function (it) {
      var id = String(it.id || it.code || "");
      if (!id || seen[id]) return;
      seen[id] = 1;
      bags = round3(bags + onHandForItem(it, stock));
      if (it.code) codes.push(it.code);
      else if (it.id) codes.push(it.id);
    });
    return { bags: bags, codes: codes, items: hits };
  }
  function dtFinishedBags(rows, flavor) {
    var map = {
      "DT275-BBQ": "Backyard BBQ 2.75 oz",
      "DT275-CINNAMON": "Cinnamon Churro 2.75 oz",
      "DT275-GARLIC": "Garlic Parmesan 2.75 oz",
      "DT275-LEMONPEPPER": "Lemon Pepper 2.75 oz"
    };
    var want = normFlavor(flavor);
    var bags = 0;
    (rows || []).forEach(function (row) {
      if (!row) return;
      var st = String(row.status || "");
      if (st && st !== "ready_to_ship") return;
      var name = map[String(row.sku || "")] || "";
      if (normFlavor(name) !== want && normFlavor(row.sku) !== want) return;
      var units = num(row.units);
      var cases = num(row.cases);
      bags = round3(bags + (units > 0 ? units : (cases > 0 ? cases * 16 : 0)));
    });
    return bags;
  }
  function skuCode(line, pack, codes) {
    if (line && line.flavor_code) return String(line.flavor_code);
    if (codes && codes.length) return codes[0];
    var flavor = String(line && line.flavor || "");
    if (root.DEMAND && root.DEMAND.FLAVOR_CODES && root.DEMAND.FLAVOR_CODES[flavor]) return root.DEMAND.FLAVOR_CODES[flavor];
    return "";
  }
  function channelOf(partner) {
    if (/^e-?com$/i.test(String(partner || ""))) return "E-com";
    return "Retail";
  }

  function readDb() {
    var DB = root.DB || {};
    function call(fn, fallback) {
      try { return typeof DB[fn] === "function" ? DB[fn]() : fallback; } catch (e) { return fallback; }
    }
    return {
      items: call("items", []),
      stock: call("stock", []),
      demandLines: call("demandLines", []),
      demandPoStage: call("demandPoStage", []),
      shippingLog: call("shippingLog", []),
      orders: call("orders", []),
      dtFinished: call("dtFinished", []),
      ecomDemand: call("ecomDemand", []),
      prodDays: call("prodDays", []),
      mode: DB.mode || "local"
    };
  }

  function ecomRows(shipping, mapRow) {
    var by = {};
    var orders = 0;
    (shipping || []).forEach(function (row) {
      if (String(row.entered_by || "") !== "sync:shipstation") return;
      if (String(row.status || "") !== "awaiting_shipment") return;
      orders += 1;
      String(row.contents || "").split(";").forEach(function (bit) {
        var m = String(bit || "").trim().match(/^(.*?)\s+x(\d+(?:\.\d+)?)\s*$/i);
        if (!m) return;
        var left = m[1].trim();
        var sku = left.split(/\s+/)[0] || "";
        var desc = left.slice(sku.length).trim();
        var qty = num(m[2]);
        if (!(qty > 0)) return;
        var mapped = typeof mapRow === "function" ? mapRow(sku, desc, qty) : null;
        if (!mapped || !mapped.length) return;
        mapped.forEach(function (hit) {
          var pack = hit.size === "1.5oz" ? "bag15" : "seed4";
          var flavor = hit.flavor || "";
          if (!flavor) return;
          var key = pack + "|" + flavor;
          if (!by[key]) by[key] = { pack: pack, flavor: flavor, bags: 0, cases: 0 };
          by[key].bags = round3(by[key].bags + num(hit.bags));
        });
      });
    });
    return { byKey: by, orders: orders };
  }

  function compute(ctx) {
    ctx = ctx || {};
    var today = ctx.today || denverISO(ctx.now || new Date());
    var items = ctx.items || [];
    var stock = ctx.stock || [];
    var staged = stagedMap(ctx.stagedPos);
    var demand = {};
    var orders = {};
    var openLines = [];

    (ctx.lines || []).forEach(function (line) {
      if (!lineOpen(line, today)) return;
      var partner = line.partner || "Unknown";
      var po = String(line.po || "");
      var pack = linePack(line);
      var flavor = String(line.flavor || "Unmapped");
      var bags = num(line.bags);
      var cases = num(line.cases);
      if (!(cases > 0) && bags > 0) cases = round3(bags / bagsPer(pack));
      var held = staged[poKey(partner, po)];
      var key = pack + "|" + flavor;
      if (!demand[key]) {
        demand[key] = {
          pack: pack, flavor: flavor, code: line.flavor_code || "",
          bags: 0, cases: 0, stagedBags: 0, partners: {}
        };
      }
      if (held) demand[key].stagedBags = round3(demand[key].stagedBags + bags);
      else {
        demand[key].bags = round3(demand[key].bags + bags);
        demand[key].cases = round3(demand[key].cases + cases);
      }
      demand[key].partners[partner] = 1;
      if (line.flavor_code && !demand[key].code) demand[key].code = line.flavor_code;
      openLines.push(line);

      var ok = poKey(partner, po);
      if (!orders[ok]) {
        orders[ok] = {
          partner: partner, po: po, due: "", status: held ? "Built, awaiting pickup" : (line.status || "Open"),
          bags: 0, cases: 0, flavors: {}, channel: channelOf(partner), source: line.source || "SPS"
        };
      }
      orders[ok].bags = round3(orders[ok].bags + bags);
      orders[ok].cases = round3(orders[ok].cases + cases);
      orders[ok].flavors[flavor] = round3((orders[ok].flavors[flavor] || 0) + bags);
      var due = parseDue(line.due_date);
      if (due && (!orders[ok].due || due < orders[ok].due)) orders[ok].due = due;
      if (!due && line.due_date && !orders[ok].due) orders[ok].due = String(line.due_date);
    });

    var ecom = ecomRows(ctx.shipping, ctx.mapRow || (root.ECOM && root.ECOM.mapRow));
    Object.keys(ecom.byKey).forEach(function (key) {
      var row = ecom.byKey[key];
      if (!demand[key]) {
        demand[key] = { pack: row.pack, flavor: row.flavor, code: "", bags: 0, cases: 0, stagedBags: 0, partners: {} };
      }
      demand[key].bags = round3(demand[key].bags + row.bags);
      demand[key].cases = round3(demand[key].cases + row.bags / bagsPer(row.pack));
      demand[key].partners["E-com"] = 1;
    });
    if (ecom.orders) {
      orders["e-com\nqueue"] = {
        partner: "E-com", po: "ShipStation queue", due: "", status: "Awaiting shipment",
        bags: Object.keys(ecom.byKey).reduce(function (s, k) { return s + ecom.byKey[k].bags; }, 0),
        cases: 0, flavors: {}, channel: "E-com", source: "ShipStation"
      };
      Object.keys(ecom.byKey).forEach(function (k) {
        orders["e-com\nqueue"].flavors[ecom.byKey[k].flavor] = ecom.byKey[k].bags;
      });
      orders["e-com\nqueue"].cases = round3(orders["e-com\nqueue"].bags / 72);
    }

    var skuRows = Object.keys(demand).map(function (key) {
      var d = demand[key];
      var oh = onHandForSku(items, stock, d.pack, d.flavor);
      var onHand = oh.bags;
      if (d.pack === "dt275" && !(onHand > 0)) onHand = dtFinishedBags(ctx.dtFinished, d.flavor);
      var net = round3(onHand - d.bags);
      var needed = Math.max(0, round3(d.bags - onHand));
      var surplus = Math.max(0, net);
      var kind = needed > 0 ? (onHand > 0 ? "short" : "out") : "covered";
      return {
        key: key,
        code: skuCode({ flavor: d.flavor, flavor_code: d.code }, d.pack, oh.codes),
        flavor: d.flavor,
        pack: d.pack,
        format: PACK_LABEL[d.pack] || d.pack,
        onHand: onHand,
        demand: d.bags,
        demandCases: d.cases,
        stagedBags: d.stagedBags,
        net: net,
        needed: needed,
        surplus: surplus,
        kind: kind,
        partners: Object.keys(d.partners).sort(),
        itemIds: oh.items.map(function (it) { return it.id; })
      };
    }).filter(function (r) { return r.demand > 0 || r.stagedBags > 0; });

    skuRows.sort(function (a, b) {
      return (b.needed - a.needed) || (b.demand - a.demand) || a.flavor.localeCompare(b.flavor);
    });

    var orderRows = Object.keys(orders).map(function (k) {
      var o = orders[k];
      var bits = Object.keys(o.flavors).sort().map(function (f) {
        return f + " " + fmt(o.flavors[f]);
      });
      o.skuSummary = bits.join(", ");
      return o;
    }).sort(function (a, b) {
      return (a.due || "9999").localeCompare(b.due || "9999") || a.partner.localeCompare(b.partner) || a.po.localeCompare(b.po);
    });

    var demanded = skuRows.filter(function (r) { return r.demand > 0; });
    var totDemandBags = demanded.reduce(function (s, r) { return s + r.demand; }, 0);
    var totDemandCases = demanded.reduce(function (s, r) { return s + r.demandCases; }, 0);
    var totOnHand = demanded.reduce(function (s, r) { return s + r.onHand; }, 0);
    var totNeeded = demanded.reduce(function (s, r) { return s + r.needed; }, 0);
    var shortN = demanded.filter(function (r) { return r.needed > 0; }).length;
    var openOrders = orderRows.filter(function (o) { return o.channel !== "E-com" || o.po === "ShipStation queue"; }).length;

    return {
      today: today,
      asOf: ctx.now || new Date(),
      mode: ctx.mode || "",
      skuRows: skuRows,
      orderRows: orderRows,
      openLines: openLines,
      kpis: {
        demandBags: round3(totDemandBags),
        demandCases: round3(totDemandCases),
        onHand: round3(totOnHand),
        needed: round3(totNeeded),
        shortSkus: shortN,
        openOrders: openOrders
      },
      freshness: freshnessFromRows({
        now: ctx.now || new Date(),
        stock: stock,
        orders: ctx.orders,
        lines: ctx.lines,
        prodDays: ctx.prodDays,
        liveFresh: ctx.liveFresh
      })
    };
  }

  function fromDb(now) {
    var db = readDb();
    return compute({
      now: now || new Date(),
      items: db.items,
      stock: db.stock,
      lines: db.demandLines,
      stagedPos: db.demandPoStage,
      shipping: db.shippingLog,
      orders: db.orders,
      dtFinished: db.dtFinished,
      prodDays: db.prodDays,
      mode: db.mode,
      liveFresh: liveFresh,
      mapRow: root.ECOM && root.ECOM.mapRow
    });
  }

  function cloudClient() {
    var cfg = root.SMACKIN_CONFIG || {};
    if (!(root.DB && root.DB.mode === "cloud" && root.supabase && cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY)) return null;
    try { return root.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY); } catch (e) { return null; }
  }
  function latestCol(client, table, col) {
    return client.from(table).select(col).order(col, { ascending: false, nullsFirst: false }).limit(1)
      .then(function (r) {
        if (r && r.error) throw new Error(r.error.message || ("could not read " + table));
        var row = r && r.data && r.data[0];
        return row && row[col] ? String(row[col]) : "";
      });
  }
  function fetchLiveFreshness() {
    var client = cloudClient();
    if (!client) {
      liveFresh = null;
      return Promise.resolve(null);
    }
    return Promise.all([
      latestCol(client, "stock", "updated_at").catch(function () { return ""; }),
      latestCol(client, "orders", "created_at").catch(function () { return ""; }),
      latestCol(client, "demand_lines", "created_at").catch(function () { return ""; }),
      latestCol(client, "production_days", "updated_at").catch(function () {
        return latestCol(client, "production_days", "created_at").catch(function () { return ""; });
      })
    ]).then(function (vals) {
      liveFresh = {
        stock: vals[0] || "",
        orders: vals[1] || "",
        demand_lines: vals[2] || "",
        production_days: vals[3] || ""
      };
      return liveFresh;
    });
  }

  function applyFilters(report, state) {
    state = state || ui;
    var q = String(state.q || "").trim().toLowerCase();
    var rows = (report.skuRows || []).filter(function (r) {
      if (state.shortagesOnly && !(r.needed > 0)) return false;
      if (state.pack && r.pack !== state.pack) return false;
      if (state.channel === "Retail" && r.partners.every(function (p) { return /^e-?com$/i.test(p); })) return false;
      if (state.channel === "E-com" && r.partners.indexOf("E-com") < 0) return false;
      if (state.channel && state.channel !== "Retail" && state.channel !== "E-com" && r.partners.indexOf(state.channel) < 0) return false;
      if (q) {
        var blob = [r.code, r.flavor, r.format, r.partners.join(" ")].join(" ").toLowerCase();
        if (blob.indexOf(q) < 0) return false;
      }
      return true;
    });
    var oq = String(state.orderQ || state.q || "").trim().toLowerCase();
    var orders = (report.orderRows || []).filter(function (o) {
      if (state.channel === "Retail" && o.channel !== "Retail") return false;
      if (state.channel === "E-com" && o.channel !== "E-com") return false;
      if (state.channel && state.channel !== "Retail" && state.channel !== "E-com" && o.partner !== state.channel) return false;
      if (oq) {
        var blob = [o.partner, o.po, o.status, o.skuSummary, o.due].join(" ").toLowerCase();
        if (blob.indexOf(oq) < 0) return false;
      }
      return true;
    });
    return { skuRows: rows, orderRows: orders };
  }

  function csvCell(v) {
    var s = v == null ? "" : String(v);
    if (/^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function summaryCsv(rows) {
    var head = ["SKU", "Flavor", "Format", "On hand bags", "Open demand bags", "Open demand cases", "Net surplus or needed", "Needed bags", "Status", "Customers"];
    var lines = [head.map(csvCell).join(",")];
    (rows || []).forEach(function (r) {
      lines.push([
        r.code, r.flavor, r.format, r.onHand, r.demand, r.demandCases, r.net, r.needed,
        r.needed > 0 ? "Short" : "Covered", (r.partners || []).join("; ")
      ].map(csvCell).join(","));
    });
    return "\uFEFF" + lines.join("\r\n");
  }
  function downloadBlob(name, blob) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function fileStamp() { return denverISO(new Date()); }

  function exportCsv() {
    var report = lastReport || fromDb();
    var filtered = applyFilters(report, ui);
    downloadBlob("Smackin_Demand_Report_" + fileStamp() + ".csv", new Blob([summaryCsv(filtered.skuRows)], { type: "text/csv;charset=utf-8" }));
    toast("CSV downloaded");
  }
  function exportXlsx() {
    var XLSX = root.XLSX;
    if (!XLSX) { toast("Spreadsheet library is not loaded. Refresh the page."); return; }
    var report = lastReport || fromDb();
    var filtered = applyFilters(report, ui);
    var sum = [[
      "SKU", "Flavor", "Format", "On hand bags", "Open demand bags", "Open demand cases",
      "Net (on hand minus demand)", "Needed bags", "Status", "Customers"
    ]];
    filtered.skuRows.forEach(function (r) {
      sum.push([r.code, r.flavor, r.format, r.onHand, r.demand, r.demandCases, r.net, r.needed, r.needed > 0 ? "Short" : "Covered", (r.partners || []).join("; ")]);
    });
    var fresh = report.freshness || freshnessFromRows({ now: report.asOf });
    var kpi = [
      ["Smackin Demand Report"],
      ["As of (Mountain Time)", stampMountain(report.asOf)],
      ["As of (local)", stampLocal(report.asOf)],
      ["Data Freshness", fresh.anyStale ? "STALE: stock or demand lines are more than 4 hours old during business hours" : "Current"],
      ["Stock MAX(updated_at)", (fresh.sources[0] && fresh.sources[0].display) || ""],
      ["Demand lines MAX(created_at)", (fresh.sources[1] && fresh.sources[1].display) || ""],
      ["Orders MAX(created_at)", (fresh.sources[2] && fresh.sources[2].display) || ""],
      ["Production days MAX(updated_at)", (fresh.sources[3] && fresh.sources[3].display) || ""],
      ["Total open demand bags", report.kpis.demandBags],
      ["Total open demand cases", report.kpis.demandCases],
      ["Total on-hand bags (demanded SKUs)", report.kpis.onHand],
      ["Net shortage / to make bags", report.kpis.needed],
      ["Short SKUs", report.kpis.shortSkus],
      ["Open orders", report.kpis.openOrders]
    ];
    var ord = [["Customer", "PO / Order #", "Due / Ship date", "Status", "Cases", "Bags", "Channel", "SKU summary"]];
    filtered.orderRows.forEach(function (o) {
      ord.push([o.partner, o.po, o.due, o.status, o.cases, o.bags, o.channel, o.skuSummary]);
    });
    var wb = XLSX.utils.book_new();
    var wsK = XLSX.utils.aoa_to_sheet(kpi);
    wsK["!cols"] = [{ wch: 38 }, { wch: 36 }];
    var wsS = XLSX.utils.aoa_to_sheet(sum);
    wsS["!cols"] = [{ wch: 16 }, { wch: 28 }, { wch: 14 }, { wch: 14 }, { wch: 18 }, { wch: 18 }, { wch: 24 }, { wch: 13 }, { wch: 10 }, { wch: 36 }];
    var wsO = XLSX.utils.aoa_to_sheet(ord);
    wsO["!cols"] = [{ wch: 22 }, { wch: 18 }, { wch: 16 }, { wch: 22 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 48 }];
    XLSX.utils.book_append_sheet(wb, wsK, "Demand Summary");
    XLSX.utils.book_append_sheet(wb, wsS, "SKU Demand");
    XLSX.utils.book_append_sheet(wb, wsO, "Open Orders");
    XLSX.writeFile(wb, "Smackin_Demand_Report_" + fileStamp() + ".xlsx");
    toast("Excel downloaded");
  }
  function exportPdf() {
    var Ctor = root.jspdf && root.jspdf.jsPDF;
    if (!Ctor) { toast("PDF library is not loaded. Refresh the page."); return; }
    var report = lastReport || fromDb();
    var filtered = applyFilters(report, ui);
    var doc = new Ctor({ unit: "pt", format: "letter" });
    var y = 40;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(4, 34, 59);
    doc.text("Smackin' Demand Report", 36, y);
    y += 16;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(80);
    doc.text("As of " + stampMountain(report.asOf) + "  |  Local " + stampLocal(report.asOf), 36, y);
    y += 14;
    var fresh = report.freshness || freshnessFromRows({ now: report.asOf });
    doc.setFont("helvetica", "bold");
    if (fresh.anyStale) doc.setTextColor(fresh.worst === "red" ? 181 : 180, fresh.worst === "red" ? 32 : 90, fresh.worst === "red" ? 36 : 10);
    else doc.setTextColor(20);
    doc.text("Data Freshness" + (fresh.anyStale ? "  STALE" : ""), 36, y);
    y += 12;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    freshnessLines(fresh).forEach(function (line) {
      doc.text(String(line).slice(0, 110), 36, y);
      y += 11;
    });
    y += 6;
    doc.setTextColor(20);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    var k = report.kpis;
    var kpiLine = "Open demand " + fmt(k.demandBags) + " bags / " + fmt(k.demandCases) + " cs    On hand " + fmt(k.onHand) +
      "    Need to make " + fmt(k.needed) + "    Short SKUs " + k.shortSkus + "    Open orders " + k.openOrders;
    doc.text(kpiLine, 36, y);
    y += 16;
    doc.setDrawColor(180);
    doc.line(36, y, 576, y);
    y += 14;
    doc.setFontSize(8);
    var cols = [["SKU", 36], ["Flavor", 100], ["Size", 230], ["On hand", 300], ["Demand", 360], ["Need", 420], ["Status", 480]];
    cols.forEach(function (c) { doc.text(c[0], c[1], y); });
    y += 4;
    doc.line(36, y, 576, y);
    y += 12;
    doc.setFont("helvetica", "normal");
    var rows = filtered.skuRows.slice();
    rows.forEach(function (r) {
      if (y > 740) { doc.addPage(); y = 40; }
      if (r.needed > 0) doc.setTextColor(181, 32, 36);
      else doc.setTextColor(20);
      doc.text(String(r.code || "").slice(0, 12), 36, y);
      doc.text(String(r.flavor || "").slice(0, 24), 100, y);
      doc.text(String(r.format || "").slice(0, 12), 230, y);
      doc.text(fmt(r.onHand), 300, y);
      doc.text(fmt(r.demand), 360, y);
      doc.text(r.needed > 0 ? fmt(r.needed) : ("+" + fmt(r.surplus)), 420, y);
      doc.text(r.needed > 0 ? "Short" : "Covered", 480, y);
      y += 12;
    });
    doc.setTextColor(20);
    if (y > 680) { doc.addPage(); y = 40; }
    y += 10;
    doc.setFont("helvetica", "bold");
    doc.text("Open orders", 36, y);
    y += 14;
    doc.setFont("helvetica", "normal");
    filtered.orderRows.slice(0, 28).forEach(function (o) {
      if (y > 740) { doc.addPage(); y = 40; }
      doc.text(String(o.partner || "").slice(0, 18), 36, y);
      doc.text(String(o.po || "").slice(0, 16), 140, y);
      doc.text(String(o.due || ""), 230, y);
      doc.text(String(o.status || "").slice(0, 18), 300, y);
      doc.text(fmt(o.bags) + " bags", 410, y);
      y += 12;
    });
    if (filtered.orderRows.length > 28) {
      doc.text("More orders are in the Excel Open Orders tab.", 36, y + 4);
    }
    doc.save("Smackin_Demand_Report_" + fileStamp() + ".pdf");
    toast("PDF downloaded");
  }

  function styleOnce() {
    if ($("dmd-rpt-style")) return;
    var s = document.createElement("style");
    s.id = "dmd-rpt-style";
    s.textContent = [
      ".dmd-rpt .dmd-asof{font-size:13px;color:#5b6675;margin:4px 0 10px}",
      ".dmd-fresh{border:1px solid #d7dde6;border-radius:10px;padding:10px 12px;margin:0 0 12px;background:#f7fafc}",
      ".dmd-fresh.amber{background:#FFF6E9;border-color:#E08A1E}",
      ".dmd-fresh.red{background:#FBE3E0;border-color:#B52024}",
      ".dmd-fresh h3{margin:0 0 8px;font-size:14px}",
      ".dmd-fresh-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px}",
      ".dmd-fresh-item{background:#fff;border:1px solid #e5e9f0;border-radius:8px;padding:8px 10px}",
      ".dmd-fresh-item .src{font-size:11px;font-weight:700;color:#5b6675;text-transform:uppercase;letter-spacing:.4px}",
      ".dmd-fresh-item .when{font-size:13px;font-weight:700;margin-top:2px}",
      ".dmd-stale{display:inline-block;margin-left:6px;padding:1px 7px;border-radius:10px;font-size:11px;font-weight:800;color:#fff}",
      ".dmd-stale.amber{background:#E08A1E}",
      ".dmd-stale.red{background:#B52024}",
      ".dmd-rpt .dmd-actions{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 12px}",
      ".dmd-rpt .dmd-filters{display:flex;flex-wrap:wrap;gap:8px;align-items:end;margin:8px 0 12px}",
      ".dmd-rpt .dmd-filters label{display:block;font-size:12px;font-weight:600;margin-bottom:3px}",
      ".dmd-rpt tr.dmd-out td{background:#FBE3E0}",
      ".dmd-rpt tr.dmd-short td{background:#FFF6E9}",
      ".dmd-rpt tr.dmd-ok td{background:#E0F4E8}",
      ".dmd-rpt .need{font-weight:800;color:#B52024}",
      ".dmd-rpt .okn{font-weight:700;color:#1d5631}",
      ".dmd-rpt .kpi.alert{background:#B52024;color:#fff}"
    ].join("");
    (document.head || document.documentElement).appendChild(s);
  }

  function partnerOptions(report) {
    var seen = { Retail: 1, "E-com": 1 };
    var list = ["", "Retail", "E-com"];
    (report.orderRows || []).forEach(function (o) {
      if (o.partner && !seen[o.partner]) { seen[o.partner] = 1; list.push(o.partner); }
    });
    return list;
  }
  function packOptions(report) {
    var seen = {};
    var list = [""];
    (report.skuRows || []).forEach(function (r) {
      if (r.pack && !seen[r.pack]) { seen[r.pack] = 1; list.push(r.pack); }
    });
    return list;
  }

  function render() {
    styleOnce();
    var host = $("view");
    if (!host) return;
    var report = fromDb();
    lastReport = report;
    asOf = report.asOf;
    var filtered = applyFilters(report, ui);
    var k = report.kpis;
    var packs = packOptions(report).map(function (p) {
      return '<option value="' + esc(p) + '"' + (ui.pack === p ? " selected" : "") + ">" + esc(p ? (PACK_LABEL[p] || p) : "All sizes") + "</option>";
    }).join("");
    var chans = partnerOptions(report).map(function (c) {
      return '<option value="' + esc(c) + '"' + (ui.channel === c ? " selected" : "") + ">" + esc(c || "All customers") + "</option>";
    }).join("");
    var skuBody = filtered.skuRows.length ? filtered.skuRows.map(function (r) {
      var cls = r.kind === "out" ? "dmd-out" : r.kind === "short" ? "dmd-short" : "dmd-ok";
      var net = r.needed > 0
        ? '<span class="need">Need ' + fmt(r.needed) + "</span>"
        : '<span class="okn">+' + fmt(r.surplus) + " surplus</span>";
      return '<tr class="' + cls + '"><td>' + esc(r.code || "") + "</td><td><b>" + esc(r.flavor) + "</b></td><td>" + esc(r.format) +
        '</td><td class="right">' + fmt(r.onHand) + '</td><td class="right">' + fmt(r.demand) +
        '</td><td class="right">' + net + "</td><td>" + (r.needed > 0 ? "Short" : "Covered") + "</td></tr>";
    }).join("") : '<tr><td colspan="7" class="muted">No SKUs match these filters.</td></tr>';
    var ordBody = filtered.orderRows.length ? filtered.orderRows.map(function (o) {
      return "<tr><td>" + esc(o.partner) + "</td><td><b>" + esc(o.po) + "</b></td><td>" + esc(o.due || "") +
        "</td><td>" + esc(o.status) + '</td><td class="right">' + fmt(o.cases) + '</td><td class="right">' + fmt(o.bags) +
        "</td><td>" + esc(o.skuSummary) + "</td></tr>";
    }).join("") : '<tr><td colspan="7" class="muted">No open orders match these filters.</td></tr>';

    var fresh = report.freshness || freshnessFromRows({ now: asOf });
    var freshHtml = '<div class="dmd-fresh' + (fresh.worst ? " " + fresh.worst : "") + '" id="dmd-rpt-fresh">' +
      "<h3>Data Freshness" + (fresh.anyStale ? ' <span class="dmd-stale ' + esc(fresh.worst) + '">Stale</span>' : "") + "</h3>" +
      '<p class="hint" style="margin:0 0 8px">Latest live table times in Mountain Time. During weekday business hours (6:00 AM to 6:00 PM MT), Stock or Demand lines older than 4 hours show Stale.</p>' +
      '<div class="dmd-fresh-grid">' + (fresh.sources || []).map(function (s) {
        return '<div class="dmd-fresh-item"><div class="src">' + esc(s.label) + " · " + esc(s.field) + "</div>" +
          '<div class="when">' + esc(s.display) + (s.stale ? ' <span class="dmd-stale ' + esc(s.level) + '">Stale</span>' : "") + "</div></div>";
      }).join("") + "</div></div>";

    host.setAttribute("data-dmd-rpt", "1");
    host.innerHTML = '<div class="dmd-rpt" id="dmd-rpt-root">' +
      freshHtml +
      '<div class="card"><div class="suprow"><h2 style="flex:1;margin:0">Demand Report</h2>' +
      '<button class="ghost sm" type="button" onclick="DEMANDREPORT.refresh()">Refresh Data</button></div>' +
      '<p class="hint">Live open demand vs finished on-hand. Open Plan, then Demand Report, any time. Built POs awaiting pickup stay on the order list and are left out of bags still to make.</p>' +
      '<p class="dmd-asof">As of ' + esc(stampMountain(asOf)) + ". Local time " + esc(stampLocal(asOf)) +
      (report.mode === "cloud" ? ". Cloud data." : ". Local data.") + "</p>" +
      '<div class="kpis">' +
        '<div class="kpi"><div class="n">' + fmt(k.demandBags) + '</div><div class="l">Open demand bags</div></div>' +
        '<div class="kpi"><div class="n">' + fmt(k.demandCases) + '</div><div class="l">Open demand cases</div></div>' +
        '<div class="kpi"><div class="n">' + fmt(k.onHand) + '</div><div class="l">On hand, demanded SKUs</div></div>' +
        '<div class="kpi' + (k.needed > 0 ? " alert" : "") + '"><div class="n">' + fmt(k.needed) + '</div><div class="l">Need to make</div></div>' +
        '<div class="kpi"><div class="n">' + fmt(k.shortSkus) + '</div><div class="l">Short SKUs</div></div>' +
        '<div class="kpi"><div class="n">' + fmt(k.openOrders) + '</div><div class="l">Open orders</div></div>' +
      "</div>" +
      '<div class="dmd-actions">' +
        '<button class="primary" type="button" onclick="DEMANDREPORT.xlsx()">Download Excel</button>' +
        '<button class="ghost" type="button" onclick="DEMANDREPORT.csv()">Download CSV</button>' +
        '<button class="ghost" type="button" onclick="DEMANDREPORT.pdf()">Download PDF</button>' +
      "</div>" +
      '<div class="dmd-filters">' +
        '<div><label>Show</label><select id="dmd-rpt-short" onchange="DEMANDREPORT.filter()">' +
          '<option value="all"' + (!ui.shortagesOnly ? " selected" : "") + ">All demanded SKUs</option>" +
          '<option value="short"' + (ui.shortagesOnly ? " selected" : "") + ">Shortages only</option>" +
        "</select></div>" +
        '<div><label>Size</label><select id="dmd-rpt-pack" onchange="DEMANDREPORT.filter()">' + packs + "</select></div>" +
        '<div><label>Customer / channel</label><select id="dmd-rpt-ch" onchange="DEMANDREPORT.filter()">' + chans + "</select></div>" +
        '<div style="flex:1"><label>Search</label><input id="dmd-rpt-q" type="search" value="' + esc(ui.q) + '" placeholder="SKU, flavor, customer" oninput="DEMANDREPORT.filter()"></div>' +
      "</div></div>" +
      '<div class="card"><h2 class="sub2">Demand vs on-hand by SKU</h2>' +
      '<p class="hint">Sorted by largest shortage first. Red is out, amber is short, green is covered. On-hand is the sum of stock qty for that item.</p>' +
      '<div class="tblwrap"><table class="sortable"><thead><tr><th>SKU / Code</th><th>Flavor / Name</th><th>Format / Size</th>' +
      '<th class="right">On-Hand</th><th class="right">Open Demand</th><th class="right">Net Surplus / Needed</th><th>Status</th></tr></thead><tbody>' +
      skuBody + "</tbody></table></div></div>" +
      '<div class="card"><h2 class="sub2">Open orders / retail demand</h2>' +
      '<div class="tblwrap"><table class="sortable"><thead><tr><th>Customer</th><th>PO / Order #</th><th>Due / Ship Date</th><th>Status</th>' +
      '<th class="right">Cases</th><th class="right">Bags</th><th>SKU summary</th></tr></thead><tbody>' +
      ordBody + "</tbody></table></div></div></div>";
  }

  function readFilters() {
    var sh = $("dmd-rpt-short");
    var pk = $("dmd-rpt-pack");
    var ch = $("dmd-rpt-ch");
    var q = $("dmd-rpt-q");
    if (sh) ui.shortagesOnly = sh.value === "short";
    if (pk) ui.pack = pk.value || "";
    if (ch) ui.channel = ch.value || "";
    if (q) ui.q = q.value || "";
  }

  function openReport() {
    open = true;
    render();
    fetchLiveFreshness().then(function () { if (open) render(); }).catch(function () {});
  }
  function refresh() {
    var go = function () {
      if (!open) return;
      render();
      fetchLiveFreshness().then(function () { if (open) render(); }).catch(function () {});
    };
    if (root.DB && typeof root.DB.refresh === "function" && root.DB.mode === "cloud") {
      Promise.resolve(root.DB.refresh()).then(go).catch(function (e) {
        toast((e && e.message) || "Could not refresh");
        go();
      });
      return;
    }
    go();
  }
  function busy() {
    if (!open) return false;
    var ae = document.activeElement;
    if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && ae.closest && ae.closest("#dmd-rpt-root")) return true;
    return false;
  }

  function injectNav() {
    var nav = $("nav");
    if (!nav || $("dmd-rpt-nav")) return;
    var btn = document.createElement("button");
    btn.className = "navitem";
    btn.id = "dmd-rpt-nav";
    btn.setAttribute("onclick", "DEMANDREPORT.open(event)");
    btn.innerHTML = '<i class="navico" data-lucide="file-spreadsheet"></i><span>Demand Report</span>';
    var anchor = null;
    var items = nav.querySelectorAll("[onclick]");
    for (var i = 0; i < items.length; i++) {
      var oc = items[i].getAttribute("onclick") || "";
      if (oc.indexOf("makeplan") >= 0 || oc.indexOf("'demand'") >= 0) { anchor = items[i]; break; }
    }
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(btn, anchor);
    else nav.appendChild(btn);
    try { if (root.lucide && lucide.createIcons) lucide.createIcons(); } catch (e) {}
  }

  function injectDemandButton() {
    var host = $("view");
    if (!host || open || $("dmd-rpt-jump")) return;
    var h2 = host.querySelector("h2");
    var title = h2 ? String(h2.textContent || "") : "";
    if (!/make plan|order board|demand/i.test(title) && !host.querySelector(".dmd-family")) return;
    var bar = host.querySelector(".dmd-family") || host.querySelector(".card");
    if (!bar) return;
    var b = document.createElement("button");
    b.id = "dmd-rpt-jump";
    b.className = "ghost sm";
    b.type = "button";
    b.textContent = "Demand Report";
    b.onclick = function () { openReport(); };
    if (bar.classList.contains("dmd-family")) bar.appendChild(b);
    else bar.insertBefore(b, bar.firstChild.nextSibling);
  }

  function reportOpen() { return open && !!$("dmd-rpt-root"); }

  document.addEventListener("click", function (e) {
    var t = e.target && e.target.closest ? e.target.closest("#nav .navitem, [data-dept-sub], [data-dept-tool], #deptbar [data-dept], #dept-back") : null;
    if (!t) return;
    if (t.id === "dmd-rpt-nav") return;
    if (t.getAttribute("data-dept-sub") === "demandreport") return;
    if (t.getAttribute("data-dept-tool") === "demandreport") return;
    open = false;
  }, true);

  root.SMK_VIEW_LOCKS = root.SMK_VIEW_LOCKS || [];
  root.SMK_VIEW_LOCKS.push(reportOpen);
  root.SMK_BUSY = root.SMK_BUSY || [];
  root.SMK_BUSY.push(busy);

  if (root.DB && typeof root.DB.onChange === "function") {
    root.DB.onChange(function () {
      if (!reportOpen()) return;
      if (root.DB.mode !== "cloud" && root.DB.mode !== "local") return;
      if (busy()) return;
      try {
        if (typeof root.isBusyEditing === "function" && root.isBusyEditing()) return;
      } catch (e) {}
      render();
    });
  }

  try {
    var nav = $("nav");
    if (nav && typeof MutationObserver === "function") {
      var obs = new MutationObserver(function () { injectNav(); });
      obs.observe(nav, { childList: true, subtree: true });
    }
    var view = $("view");
    if (view && typeof MutationObserver === "function") {
      var vobs = new MutationObserver(function () {
        injectDemandButton();
        if (!open) return;
        var host = $("view");
        if (host && !host.querySelector("#dmd-rpt-root") && host.getAttribute("data-dmd-rpt") !== "1") render();
        else if (host && host.querySelector("#dmd-rpt-root")) host.setAttribute("data-dmd-rpt", "1");
      });
      vobs.observe(view, { childList: true, subtree: true });
    }
  } catch (e) {}

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { injectNav(); });
  else injectNav();

  var api = {
    open: function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); openReport(); },
    refresh: refresh,
    filter: function () { readFilters(); render(); },
    csv: exportCsv,
    xlsx: exportXlsx,
    pdf: exportPdf,
    compute: compute,
    fromDb: fromDb,
    applyFilters: applyFilters,
    summaryCsv: summaryCsv,
    sumStock: sumStock,
    lineOpen: lineOpen,
    linePack: linePack,
    onHandForSku: onHandForSku,
    freshnessFromRows: freshnessFromRows,
    isBusinessHours: isBusinessHours,
    staleLevel: staleLevel,
    maxStamp: maxStamp,
    fetchLiveFreshness: fetchLiveFreshness,
    _ui: ui
  };
  root.DEMANDREPORT = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
