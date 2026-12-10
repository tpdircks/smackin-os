/* Cashew stock goes down when a cashew order ships.
   Retail demand lines use the bags already stored on the line.
   ShipStation and TikTok shipments use the SKU on the shipment.
   CA-BB is Backyard BBQ. CA-CC is Cinnamon Churro.
   CA-VP and the clip strip are the flavor duo. The shipment text says
   "BBQ & Churro" and "6 Cashews + 2 FREE Chipotle Ranch". The free
   Chipotle Ranch bags are sunflower seeds, not cashews. Adri's
   half-and-half rule (returns-workflow.js, Dec 8 2026) splits the
   cashew bags equally. An odd bag stays on BBQ.
   Lots leave earliest expiry first. Hold locations stay put.
   The same key never deducts twice. Shipments on or before
   Dec 10, 2026 8:40 AM MT are skipped. That is when stock was
   reset to Adri's count. */
(function (root) {
  "use strict";
  var BBQ = "NUTS-BBQ";
  var CHURRO = "NUTS-CINNAMONCHURRO";
  var CUTOFF = "2026-12-10T15:40:00.000Z";
  var CUTOFF_DAY = "2026-12-10";

  function num(n) {
    var x = Number(n);
    return x === x ? Math.round(x * 1000) / 1000 : 0;
  }
  function marker(key) { return "CASHDED:" + String(key || ""); }
  function held(loc) {
    var u = String(loc || "").toUpperCase();
    if (!u) return false;
    if (u === "RETURNS" || u === "QUARANTINE" || u === "QA-HOLD" || u === "RETURNS-HOLD") return true;
    return u.indexOf("HOLD") >= 0;
  }
  function dayOf(v) {
    var s = String(v || "").trim();
    var iso = /^(\d{4}-\d{2}-\d{2})/.exec(s);
    if (iso) return iso[1];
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
  function stampOf(v) {
    var s = String(v || "").trim();
    if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s;
    return "";
  }
  function afterCutoff(when) {
    var s = String(when || "").trim();
    // ShipStation stamps are naive America/Denver. 8:40 AM MT is the reset.
    if (/^\d{4}-\d{2}-\d{2}T/.test(s) && s.indexOf("Z") < 0 && !/[+-]\d{2}:?\d{2}$/.test(s)) {
      return s.slice(0, 19) > "2026-12-10T08:40:00";
    }
    var stamp = stampOf(s);
    if (stamp) return stamp > CUTOFF;
    var day = dayOf(s);
    return !!day && day > CUTOFF_DAY;
  }
  function splitDuo(bags) {
    bags = num(bags);
    if (!(bags > 0)) return [];
    var half = Math.floor(bags / 2);
    var extra = Math.round((bags - half * 2) * 1000) / 1000;
    var out = [];
    if (half + extra > 0) out.push({ item: BBQ, bags: num(half + extra) });
    if (half > 0) out.push({ item: CHURRO, bags: half });
    return out;
  }
  function bagsInBit(bit) {
    var named = /(\d+)\s+cashews?\b/i.exec(bit);
    if (named) return num(named[1]);
    var pk = /-(\d+)\s*PK\b/i.exec(bit);
    if (pk) return num(pk[1]);
    var master = /(\d+)\s*x\s*4\s*oz/i.exec(bit);
    if (master) return num(master[1]);
    return 0;
  }
  function kindOf(bit) {
    var sku = String(bit || "").split(/\s+/)[0].toUpperCase();
    if (sku.indexOf("CA-BB") === 0) return "bbq";
    if (sku.indexOf("CA-CC") === 0) return "churro";
    if (sku.indexOf("CA-VP") === 0 || sku.indexOf("CSH-CS-FD") === 0) return "duo";
    if (/cashew/i.test(bit) && /bbq/i.test(bit) && /churro/i.test(bit)) return "duo";
    if (/cashew/i.test(bit) && /flavor duo/i.test(bit)) return "duo";
    if (/cashew/i.test(bit) && /\bbbq\b|backyard/i.test(bit)) return "bbq";
    if (/cashew/i.test(bit) && /churro|cinnamon/i.test(bit)) return "churro";
    return "";
  }
  function addParts(out, kind, bags, qty) {
    var total = num(bags * (qty > 0 ? qty : 0));
    if (!(total > 0) || !kind) return;
    if (kind === "duo") {
      splitDuo(total).forEach(function (p) { out.push(p); });
      return;
    }
    out.push({ item: kind === "churro" ? CHURRO : BBQ, bags: total });
  }
  function partsFromBit(bit) {
    var qty = 1;
    var xm = /\bx\s*(\d+)\s*$/i.exec(String(bit || "").trim());
    if (xm) qty = num(xm[1]);
    if (!(qty > 0)) return [];
    var bags = bagsInBit(bit);
    var kind = kindOf(bit);
    if (!kind || !(bags > 0)) return [];
    var out = [];
    addParts(out, kind, bags, qty);
    return out;
  }
  function partsFromContents(contents) {
    var out = [];
    String(contents || "").split(";").forEach(function (bit) {
      partsFromBit(bit).forEach(function (p) { out.push(p); });
    });
    return mergeParts(out);
  }
  function partsFromItems(items) {
    var out = [];
    (items || []).forEach(function (it) {
      if (!it) return;
      var qty = num(it.qty != null ? it.qty : it.quantity);
      var bit = String(it.sku || "") + " " + String(it.name || "");
      var bags = bagsInBit(bit);
      var kind = kindOf(bit);
      addParts(out, kind, bags, qty);
    });
    return mergeParts(out);
  }
  function mergeParts(list) {
    var by = {};
    (list || []).forEach(function (p) {
      if (!p || !(num(p.bags) > 0)) return;
      by[p.item] = num((by[p.item] || 0) + num(p.bags));
    });
    return Object.keys(by).map(function (item) { return { item: item, bags: by[item] }; });
  }
  function retailParts(line) {
    if (!line) return [];
    var bags = num(line.bags);
    if (!(bags > 0) && num(line.cases) > 0) bags = num(line.cases) * 72;
    if (!(bags > 0)) return [];
    var code = String(line.flavor_code || "");
    var flavor = String(line.flavor || "");
    var notes = String(line.notes || "");
    var cashew = /\[\[PACK:cashew\]\]/.test(notes) || code === BBQ || code === CHURRO || /^cashews?\b/i.test(flavor);
    if (!cashew) return [];
    if (code === CHURRO || (/churro|cinnamon/i.test(flavor) && /cashew/i.test(flavor + " " + code))) {
      return [{ item: CHURRO, bags: bags }];
    }
    if (code === BBQ || /bbq|backyard/i.test(flavor)) return [{ item: BBQ, bags: bags }];
    return [];
  }
  function eventFromDemand(line, closedAt) {
    var parts = retailParts(line);
    if (!parts.length || !line || line.id == null) return null;
    var when = line.due_date || closedAt || "";
    if (!afterCutoff(when)) return null;
    return {
      key: "line:" + line.id,
      when: when,
      parts: parts,
      ref: String(line.partner || "") + " " + String(line.po || "")
    };
  }
  function shippedStatus(rec) {
    var st = String(rec && rec.status || "").toLowerCase();
    if (st === "voided" || st === "void" || st === "cancelled" || st === "canceled") return false;
    if (st === "awaiting_shipment" || st === "open" || st === "pending" || st === "new") return false;
    if (rec && rec.kind === "shipment") return st === "" || st === "shipped";
    return st === "shipped" || st === "fulfilled" || st === "delivered";
  }
  function eventFromShipment(rec) {
    if (!rec || !shippedStatus(rec)) return null;
    if (rec.kind === "order") return null;
    var when = rec.shipStamp || rec.shipDate || rec.ship_date || "";
    if (!afterCutoff(when)) return null;
    var parts = (rec.items && rec.items.length) ? partsFromItems(rec.items) : partsFromContents(rec.contents);
    if (!parts.length) return null;
    var id = rec.externalId || rec.id || "";
    if (!id) return null;
    var channel = rec.provider ? (rec.provider + ":" + (rec.kind || "shipment") + ":") : "ship:";
    return {
      key: "ship:" + channel + id,
      when: when,
      parts: parts,
      ref: String(rec.orderNumber || rec.recipient || id)
    };
  }
  function fefo(a, b) {
    var ae = a.expires_on || "9999-99-99";
    var be = b.expires_on || "9999-99-99";
    if (ae < be) return -1;
    if (ae > be) return 1;
    if (a.location < b.location) return -1;
    if (a.location > b.location) return 1;
    if (a.lot < b.lot) return -1;
    if (a.lot > b.lot) return 1;
    return 0;
  }
  function noteOf(ev, takes, short) {
    var bits = takes.map(function (t) {
      return t.item_id + " " + t.qty + " lot " + (t.lot || "(none)") + " @ " + t.location;
    });
    short.forEach(function (s) { bits.push(s.item + " short " + s.bags); });
    return (ev.ref ? ev.ref + " " : "") + bits.join("; ");
  }
  function plan(events, stock, seen) {
    var rows = (stock || []).map(function (r) {
      return {
        item_id: String(r.item_id || r.item || ""),
        location: String(r.location || ""),
        lot: r.lot == null ? "" : String(r.lot),
        qty: num(r.qty),
        expires_on: String(r.expires_on || r.exp || "").slice(0, 10)
      };
    });
    var groups = [];
    (events || []).forEach(function (ev) {
      if (!ev || !ev.key) return;
      if (seen && seen[ev.key]) return;
      if (!afterCutoff(ev.when)) return;
      var takes = [];
      var short = [];
      (ev.parts || []).forEach(function (part) {
        var left = num(part.bags);
        if (!(left > 0)) return;
        var pile = rows.filter(function (r) {
          return r.item_id === part.item && r.qty > 0 && !held(r.location);
        }).sort(fefo);
        pile.forEach(function (r) {
          if (!(left > 0)) return;
          var take = Math.min(r.qty, left);
          if (!(take > 0)) return;
          r.qty = num(r.qty - take);
          left = num(left - take);
          takes.push({
            item_id: part.item, location: r.location, lot: r.lot,
            qty: take, expires_on: r.expires_on
          });
        });
        if (left > 0.0001) short.push({ item: part.item, bags: left });
      });
      if (!takes.length && !short.length) return;
      groups.push({ key: ev.key, ref: ev.ref || "", takes: takes, short: short, note: noteOf(ev, takes, short) });
    });
    return { groups: groups };
  }

  async function applyRest(rest, events, op) {
    var live = (events || []).filter(Boolean);
    if (!live.length || typeof rest !== "function") return { groups: 0 };
    var stock = await rest("stock?select=item_id,location,lot,qty,expires_on&item_id=in.(" + BBQ + "," + CHURRO + ")&limit=500");
    var seen = {};
    var keys = live.map(function (ev) { return ev.key; });
    for (var k = 0; k < keys.length; k += 20) {
      var slice = keys.slice(k, k + 20);
      var or = slice.map(function (key) { return "detail.ilike.*" + marker(key) + "*"; }).join(",");
      var prior = await rest("transactions?select=detail&action=eq.Cashew%20shipped&or=(" + or + ")&limit=100");
      (prior || []).forEach(function (row) {
        var m = /CASHDED:(\S+)/.exec(String(row && row.detail || ""));
        if (m) seen[m[1]] = 1;
      });
    }
    var planned = plan(live, stock || [], seen);
    for (var i = 0; i < planned.groups.length; i++) {
      var group = planned.groups[i];
      for (var t = 0; t < group.takes.length; t++) {
        var take = group.takes[t];
        await rest("rpc/fn_apply_delta", {
          method: "POST",
          body: { p_item: take.item_id, p_loc: take.location, p_delta: -take.qty, p_lot: take.lot || null }
        });
      }
      await rest("transactions", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: { action: "Cashew shipped", detail: group.note + " " + marker(group.key), operator: op || "cashew-ship" }
      });
    }
    return { groups: planned.groups.length };
  }

  var api = {
    BBQ: BBQ,
    CHURRO: CHURRO,
    CUTOFF: CUTOFF,
    marker: marker,
    afterCutoff: afterCutoff,
    splitDuo: splitDuo,
    partsFromContents: partsFromContents,
    partsFromItems: partsFromItems,
    retailParts: retailParts,
    eventFromDemand: eventFromDemand,
    eventFromShipment: eventFromShipment,
    plan: plan,
    applyRest: applyRest
  };
  root.CASHEW_SHIP = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
