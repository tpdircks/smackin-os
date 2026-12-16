/* ============================================================================
   Smackin' OS — E-Commerce Daily Report entry  (fulfillment-daily-entry.js)
   Number boxes for the daily fulfillment report Jesus types by hand.
   Field names and the saved notes use his wording. The notes box stays,
   and it is optional. Old rows that are not in this shape are left as written.
   New columns are written in a second update. If they are not on the
   database yet, the notes still save and the screen does not error.
   A pending row with a batch # copies the reason onto open ecom_noscan_labels
   for that batch. Signed-in users only. No timers.
   ========================================================================== */
(function (root) {
  "use strict";

  var CARRIERS = ["G", "DHL", "UPS", "USPS", "Other"];
  var REASONS = [
    { id: "shortage", label: "On hold due to a shortage of the required product" },
    { id: "out", label: "Out of stock flavor" },
    { id: "address", label: "Address issue" },
    { id: "cancelled", label: "Cancelled / void label" },
    { id: "pickup", label: "Waiting on pickup" },
    { id: "calendar", label: "Calendar pending" },
    { id: "reprint", label: "Reprint" },
    { id: "other", label: "Other" }
  ];
  var COPY = {
    hint: {
      en: "Same words as the daily report. Starting labels begins at the previous day's Labels remaining. Labels remaining = Starting labels + New labels received − Labels processed. You can still change it. Filling these boxes rewrites today's notes in this wording. The notes box below is optional.",
      es: "Las mismas palabras del reporte. Starting labels empieza en las Labels remaining del dia anterior. Labels remaining = Starting labels + New labels received − Labels processed. Todavia puede cambiarlo. Llenar estas casillas reescribe las notas de hoy con estas palabras. La caja de notas de abajo es opcional.",
      pt: "As mesmas palavras do relatorio. Starting labels comeca nas Labels remaining do dia anterior. Labels remaining = Starting labels + New labels received − Labels processed. Ainda pode mudar. Preencher estas caixas reescreve as notas de hoje com estas palavras. A caixa de notas abaixo e opcional."
    },
    labels: { en: "labels", es: "etiquetas", pt: "etiquetas" },
    employees: { en: "Employees", es: "Employees", pt: "Employees" },
    pallets: { en: "Pallets shipped", es: "Pallets shipped", pt: "Pallets shipped" },
    palletLabels: { en: "Pallet labels", es: "Pallet labels", pt: "Pallet labels" },
    optional: { en: "optional", es: "opcional", pt: "opcional" },
    calendars: { en: "Calendars pending", es: "Calendars pending", pt: "Calendars pending" },
    total: { en: "Total", es: "Total", pt: "Total" },
    hold: { en: "Pending Labels (On Hold)", es: "Pending Labels (On Hold)", pt: "Pending Labels (On Hold)" },
    add: { en: "+ Add row", es: "+ Agregar fila", pt: "+ Adicionar linha" },
    remove: { en: "Remove", es: "Quitar", pt: "Tirar" },
    batch: { en: "Batch #", es: "Lote #", pt: "Lote #" },
    qty: { en: "Qty (labels)", es: "Cant. (etiquetas)", pt: "Qtd. (etiquetas)" },
    reason: { en: "Reason", es: "Motivo", pt: "Motivo" },
    flavor: { en: "Flavor", es: "Sabor", pt: "Sabor" },
    note: { en: "Note", es: "Nota", pt: "Nota" },
    ship: { en: "Expected ship date", es: "Fecha de envio esperada", pt: "Data de envio prevista" },
    pick: { en: "Pick…", es: "Elija…", pt: "Escolha…" },
    building: { en: "Packages in building", es: "Paquetes en el edificio", pt: "Pacotes no predio" },
    lenny: { en: "Lenny's count", es: "Conteo de Lenny", pt: "Contagem do Lenny" },
    preview: { en: "Saved in notes", es: "Se guarda en las notas", pt: "Salvo nas notas" },
    previewEmpty: { en: "Fill the boxes to write the report. Until then, the notes box is saved as typed.", es: "Llene las casillas para escribir el reporte. Hasta entonces, la caja de notas se guarda como esta.", pt: "Preencha as caixas para escrever o relatorio. Ate la, a caixa de notas e salva como esta." },
    notesPh: { en: "Optional. Anything else for today.", es: "Opcional. Algo mas de hoy.", pt: "Opcional. Mais alguma coisa de hoje." },
    colsMissing: { en: "Saved in notes. The new columns are not on the database yet.", es: "Guardado en las notas. Las columnas nuevas aun no estan en la base.", pt: "Salvo nas notas. As colunas novas ainda nao estao no banco." },
    colsFail: { en: "Notes saved. Extra fields did not save:", es: "Notas guardadas. Los campos extra no se guardaron:", pt: "Notas salvas. Os campos extras nao salvaram:" },
    signIn: { en: "Daily report saved. Sign in to put the reason on no-scan labels.", es: "Reporte guardado. Inicie sesion para poner el motivo en las etiquetas sin escaneo.", pt: "Relatorio salvo. Entre para por o motivo nas etiquetas sem escaneamento." },
    noscanOk: { en: "No-scan labels updated for batch", es: "Etiquetas sin escaneo actualizadas del lote", pt: "Etiquetas sem escaneamento atualizadas do lote" },
    noscanMiss: { en: "No open no-scan labels for batch", es: "No hay etiquetas sin escaneo abiertas del lote", pt: "Nao ha etiquetas sem escaneamento abertas do lote" },
    noscanFail: { en: "Notes saved. No-scan reason did not save:", es: "Notas guardadas. El motivo sin escaneo no se guardo:", pt: "Notas salvas. O motivo sem escaneamento nao salvou:" }
  };

  var state = { date: "", entry: null, extra: "", legacy: false, legacyText: "", managed: false, notesEdited: false };
  var sb = null;

  function doc() { return root.document; }
  function el(id) { var d = doc(); return d ? d.getElementById(id) : null; }
  function lang() {
    var es = el("lang-es"), pt = el("lang-pt");
    if (es && es.classList && es.classList.contains("active")) return "es";
    if (pt && pt.classList && pt.classList.contains("active")) return "pt";
    return "en";
  }
  function tx(key) {
    var v = COPY[key];
    if (!v) return "";
    return v[lang()] || v.en || "";
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function pad(n) { n = String(n); return n.length < 2 ? "0" + n : n; }
  function fmt(n) {
    var s = String(Math.round(Number(n)));
    var neg = s.charAt(0) === "-";
    if (neg) s = s.slice(1);
    s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return neg ? "-" + s : s;
  }
  function num(v) {
    if (v == null || v === "") return null;
    var n = Number(String(v).replace(/,/g, "").trim());
    return isFinite(n) ? Math.round(n) : null;
  }
  function normalize(text) { return String(text || "").replace(/\r\n/g, "\n").trim(); }
  function blankPending() {
    return { batch: "", qty: null, reason: "", flavor: "", note: "", expected_ship: "" };
  }
  function blankEntry() {
    var pallets = {};
    var palletLabels = {};
    CARRIERS.forEach(function (c) { pallets[c] = null; palletLabels[c] = null; });
    return {
      start: null, received: null, processed: null, left: null, leftTouched: false,
      employees: null, pallets: pallets, palletLabels: palletLabels,
      cal12: null, cal24: null, mix: null, pending: [], building: null
    };
  }
  function cloneEntry(entry) {
    return JSON.parse(JSON.stringify(entry || blankEntry()));
  }
  function formulaLeft(entry) {
    if (!entry || (entry.start == null && entry.received == null && entry.processed == null)) return null;
    return (entry.start || 0) + (entry.received || 0) - (entry.processed || 0);
  }
  function shownLeft(entry) {
    if (!entry) return null;
    if (entry.leftTouched) return entry.left;
    var f = formulaLeft(entry);
    return f != null ? f : entry.left;
  }
  function calendarTotal(entry) {
    if (!entry || (entry.cal12 == null && entry.cal24 == null && entry.mix == null)) return null;
    return (entry.cal12 || 0) + (entry.cal24 || 0) + (entry.mix || 0);
  }
  function palletLine(bucket) {
    var parts = [];
    CARRIERS.forEach(function (c) {
      if (bucket && bucket[c] != null && Number(bucket[c]) !== 0) parts.push(fmt(bucket[c]) + " " + c);
    });
    return parts.join(" / ");
  }
  function reasonById(id) {
    for (var i = 0; i < REASONS.length; i++) if (REASONS[i].id === id) return REASONS[i];
    return null;
  }
  function reasonText(p) {
    if (!p || !p.reason) return "";
    if (p.reason === "out") return p.flavor ? "Out of stock flavor: " + String(p.flavor).trim() : "Out of stock flavor";
    if (p.reason === "other") {
      var note = String(p.note || "").trim();
      return note ? "Other: " + note : "Other";
    }
    var hit = reasonById(p.reason);
    return hit ? hit.label : "";
  }
  function prettyDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
    if (!m) return "";
    return Number(m[2]) + "/" + Number(m[3]) + "/" + m[1];
  }
  function isoFromPretty(s) {
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s || "").trim());
    if (!m) return "";
    return m[3] + "-" + pad(m[1]) + "-" + pad(m[2]);
  }
  function pendingFilled(p) {
    if (!p) return false;
    return !!(String(p.batch || "").trim() || p.qty != null || p.reason || String(p.flavor || "").trim() || String(p.note || "").trim() || p.expected_ship);
  }
  function pendingLine(p) {
    if (!pendingFilled(p)) return "";
    var qty = p.qty == null || p.qty === "" ? null : Number(p.qty);
    var note = String(p.note || "").trim();
    var ship = p.expected_ship ? prettyDate(p.expected_ship) : "";
    var batch = String(p.batch || "").trim();
    if (p.reason === "out" && p.flavor) {
      var line = "Pending: " + (qty != null ? fmt(qty) + " " : "") + String(p.flavor).trim() + " labels";
      if (note) line += " " + note;
      if (batch) line += ". Batch " + batch;
      if (ship) line += ". Expected ship " + ship;
      return line;
    }
    var chunks = [];
    if (batch) chunks.push("Batch " + batch);
    if (qty != null) chunks.push(fmt(qty) + " labels");
    var reason = reasonText(p);
    var head = "Pending:";
    if (chunks.length) head += " " + chunks.join(", ");
    if (p.reason === "other") {
      head += (chunks.length ? ". " : " ") + reason;
    } else {
      if (chunks.length) head += ".";
      if (reason) head += " " + reason + ".";
      if (note) head += " " + note;
    }
    if (ship) head += " Expected ship " + ship + ".";
    return head.replace(/\s+/g, " ").replace(/\s+\./g, ".").trim();
  }
  function summaryLine(entry) {
    if (!entry || entry.processed == null) return "";
    var left = shownLeft(entry);
    var cal = calendarTotal(entry);
    var s = "The team processed " + fmt(entry.processed) + " labels";
    if (entry.employees != null) s += " with " + fmt(entry.employees) + " " + (Number(entry.employees) === 1 ? "employee" : "employees");
    if (cal && left != null) s += ". There are " + fmt(left) + " labels remaining, including " + fmt(cal) + " calendar labels pending.";
    else if (left != null) s += ", leaving " + fmt(left) + " labels pending.";
    else s += ".";
    return "Summary: " + s;
  }
  function composeReport(entry) {
    if (!entry) return "";
    var lines = [];
    if (entry.start != null) lines.push("Starting labels: " + fmt(entry.start));
    if (entry.received != null) lines.push("New labels received: " + fmt(entry.received));
    if (entry.start != null || entry.received != null) lines.push("Total labels: " + fmt((entry.start || 0) + (entry.received || 0)));
    if (entry.processed != null) lines.push("Labels processed: " + fmt(entry.processed));
    var left = shownLeft(entry);
    if (left != null) lines.push("Labels remaining: " + fmt(left));
    if (entry.employees != null) lines.push("Employees: " + fmt(entry.employees));
    var shipped = palletLine(entry.pallets);
    if (shipped) lines.push("Pallets shipped: " + shipped);
    var labels = palletLine(entry.palletLabels);
    if (labels) lines.push("Pallet labels: " + labels);
    if (entry.building != null) lines.push("Packages in building: " + fmt(entry.building));
    var cal = [];
    if (entry.cal12 != null) cal.push("12-Day Calendar: " + fmt(entry.cal12));
    if (entry.cal24 != null) cal.push("24-Day Calendar: " + fmt(entry.cal24));
    if (entry.mix != null) cal.push("Calendar Mix: " + fmt(entry.mix));
    if (cal.length) {
      lines.push("Pending Labels");
      cal.forEach(function (l) { lines.push(l); });
      lines.push("Total: " + fmt(calendarTotal(entry) || 0));
    }
    var hold = [];
    (entry.pending || []).forEach(function (p) {
      var line = pendingLine(p);
      if (line) hold.push(line);
    });
    if (hold.length) {
      lines.push("Pending Labels (On Hold)");
      hold.forEach(function (l) { lines.push(l); });
    }
    var summary = summaryLine(entry);
    if (summary) lines.push(summary);
    if (!lines.length) return "";
    return ["E-Commerce Daily Report"].concat(lines).join("\n\n");
  }
  function splitNotes(text) {
    var src = normalize(text);
    var mark = "\n\nNotes:\n";
    var i = src.indexOf(mark);
    if (i < 0) return { body: src, extra: "" };
    return { body: src.slice(0, i).trim(), extra: src.slice(i + mark.length).trim() };
  }
  function canonCarrier(s) {
    var u = String(s || "").toUpperCase();
    if (u === "G") return "G";
    if (u === "DHL") return "DHL";
    if (u === "UPS") return "UPS";
    if (u === "USPS") return "USPS";
    if (u === "OTHER") return "Other";
    return "";
  }
  function applyPallets(bucket, text) {
    String(text || "").split("/").forEach(function (part) {
      var m = /(\d+)\s+([A-Za-z]+)/.exec(part.trim());
      if (!m) return;
      var code = canonCarrier(m[2]);
      if (code && bucket) bucket[code] = num(m[1]);
    });
  }
  function assignReason(p, text) {
    text = String(text || "").replace(/\.$/, "").trim();
    if (!text) return;
    if (text.indexOf("Other:") === 0) {
      p.reason = "other";
      p.note = text.slice(6).trim();
      return;
    }
    for (var i = 0; i < REASONS.length; i++) {
      if (text === REASONS[i].label) { p.reason = REASONS[i].id; return; }
    }
    p.reason = "other";
    p.note = text;
  }
  function parsePending(line) {
    var p = blankPending();
    var src = String(line || "").trim();
    var ship = /\sExpected ship\s+(\d{1,2}\/\d{1,2}\/\d{4})\.?$/.exec(src);
    if (ship) {
      p.expected_ship = isoFromPretty(ship[1]);
      src = src.slice(0, ship.index).replace(/\.\s*$/, "").trim();
    }
    var batchTail = /\. Batch\s+([A-Za-z0-9-]+)$/.exec(src);
    if (batchTail) {
      p.batch = batchTail[1];
      src = src.slice(0, batchTail.index).trim();
    }
    var m = /^Pending:\s+Batch\s+([A-Za-z0-9-]+),\s+([\d,]+)\s+labels\.?\s*(.*)$/.exec(src);
    if (m) {
      p.batch = m[1];
      p.qty = num(m[2]);
      assignReason(p, m[3]);
      return p;
    }
    m = /^Pending:\s+([\d,]+)\s+(.+?)\s+labels(?:\s+(.*))?$/.exec(src);
    if (m) {
      p.qty = num(m[1]);
      p.flavor = m[2];
      p.reason = "out";
      p.note = String(m[3] || "").trim();
      return p;
    }
    m = /^Pending:\s+(.*)$/.exec(src);
    if (m) assignReason(p, m[1]);
    return p;
  }
  function parseReport(text) {
    var lines = normalize(text).split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
    if (!lines.length || lines[0] !== "E-Commerce Daily Report") return null;
    var e = blankEntry();
    var any = false;
    var mode = "";
    for (var i = 1; i < lines.length; i++) {
      var line = lines[i];
      var m;
      if (line === "Pending Labels") { mode = "cal"; continue; }
      if (line === "Pending Labels (On Hold)") { mode = "hold"; continue; }
      if (line === "Notes:" || line.indexOf("Summary:") === 0) { mode = "skip"; continue; }
      if ((m = /^Starting labels:\s*([\d,.-]+)/.exec(line))) { e.start = num(m[1]); any = true; continue; }
      if ((m = /^New labels received:\s*([\d,.-]+)/.exec(line))) { e.received = num(m[1]); any = true; continue; }
      if (/^Total labels:\s*/.test(line)) continue;
      if ((m = /^Labels processed:\s*([\d,.-]+)/.exec(line))) { e.processed = num(m[1]); any = true; continue; }
      if ((m = /^Labels remaining:\s*([\d,.-]+)/.exec(line))) { e.left = num(m[1]); any = true; continue; }
      if ((m = /^Employees:\s*([\d,.-]+)/.exec(line))) { e.employees = num(m[1]); any = true; continue; }
      if ((m = /^Pallets shipped:\s*(.+)$/.exec(line))) { applyPallets(e.pallets, m[1]); any = true; continue; }
      if ((m = /^Pallet labels:\s*(.+)$/.exec(line))) { applyPallets(e.palletLabels, m[1]); any = true; continue; }
      if ((m = /^Packages in building:\s*([\d,.-]+)/.exec(line))) { e.building = num(m[1]); any = true; continue; }
      if ((m = /^12-Day Calendar:\s*([\d,.-]+)/.exec(line))) { e.cal12 = num(m[1]); any = true; continue; }
      if ((m = /^24-Day Calendar:\s*([\d,.-]+)/.exec(line))) { e.cal24 = num(m[1]); any = true; continue; }
      if ((m = /^Calendar Mix:\s*([\d,.-]+)/.exec(line))) { e.mix = num(m[1]); any = true; continue; }
      if (/^Total:\s*/.test(line)) continue;
      if (line.indexOf("Pending:") === 0) {
        e.pending.push(parsePending(line));
        any = true;
        mode = "hold";
        continue;
      }
    }
    if (!any) return null;
    var formula = formulaLeft(e);
    e.leftTouched = e.left != null && formula != null && e.left !== formula;
    if (!e.leftTouched) e.left = formula != null ? formula : e.left;
    return e;
  }
  function roundTrip(text) {
    var split = splitNotes(text);
    var parsed = parseReport(split.body);
    if (!parsed) return "";
    return composeReport(parsed);
  }
  function notesForSave(entry, extra, legacy, notesEdited) {
    var report = composeReport(entry);
    var typed = String(extra || "");
    if (!report) return typed;
    var tail = "";
    if (notesEdited || !legacy) tail = typed.trim();
    if (tail && normalize(tail) !== normalize(report)) return report + "\n\nNotes:\n" + tail;
    return report;
  }
  function leftFromNotes(notes) {
    var src = String(notes || "");
    var m = /Labels remaining:\s*([\d,]+)/i.exec(src);
    if (m) return num(m[1]);
    m = /leaving\s+([\d,]+)\s+labels remaining/i.exec(src);
    if (m) return num(m[1]);
    m = /([\d,]+)\s+labels remaining in the queue/i.exec(src);
    if (m) return num(m[1]);
    return null;
  }
  function previousLeft(rows, date) {
    var best = null;
    (rows || []).forEach(function (r) {
      var d = String(r && r.fdate || "").slice(0, 10);
      if (!d || d >= date) return;
      if (best && d < best.d) return;
      var left = num(r.labels_left);
      if (left == null) left = leftFromNotes(r.notes);
      best = { d: d, left: left };
    });
    return best ? best.left : null;
  }
  function columnPayload(entry) {
    var pallets = null;
    var anyP = false;
    var o = {};
    var labels = {};
    var anyL = false;
    CARRIERS.forEach(function (c) {
      if (entry.pallets[c] != null) { o[c] = entry.pallets[c]; anyP = true; }
      if (entry.palletLabels[c] != null) { labels[c] = entry.palletLabels[c]; anyL = true; }
    });
    if (anyL) { o.labels = labels; anyP = true; }
    if (anyP) pallets = o;
    var cal = null;
    if (entry.cal12 != null || entry.cal24 != null || entry.mix != null) {
      cal = {
        "12-Day Calendar": entry.cal12,
        "24-Day Calendar": entry.cal24,
        "Calendar Mix": entry.mix,
        total: calendarTotal(entry)
      };
    }
    var pending = (entry.pending || []).filter(pendingFilled).map(function (p) {
      return {
        batch: String(p.batch || "").trim(),
        qty: p.qty == null ? null : Number(p.qty),
        reason: p.reason || "",
        flavor: p.flavor || "",
        note: p.note || "",
        expected_ship: p.expected_ship || null
      };
    });
    return {
      labels_start: entry.start,
      labels_received: entry.received,
      labels_processed: entry.processed,
      labels_left: shownLeft(entry),
      employees: entry.employees,
      pallets: pallets,
      calendar_pending: cal,
      pending_batches: pending.length ? pending : null,
      in_building_count: entry.building
    };
  }
  function fromColumns(row) {
    var e = blankEntry();
    e.start = num(row.labels_start);
    e.received = num(row.labels_received);
    e.processed = num(row.labels_processed);
    e.employees = num(row.employees);
    e.building = num(row.in_building_count);
    var pal = row.pallets || {};
    var labs = pal.labels || {};
    CARRIERS.forEach(function (c) {
      e.pallets[c] = num(pal[c]);
      e.palletLabels[c] = num(labs[c]);
    });
    var cal = row.calendar_pending || {};
    e.cal12 = num(cal["12-Day Calendar"]);
    e.cal24 = num(cal["24-Day Calendar"]);
    e.mix = num(cal["Calendar Mix"]);
    var list = row.pending_batches;
    if (typeof list === "string") {
      try { list = JSON.parse(list); } catch (err) { list = []; }
    }
    if (!Array.isArray(list)) list = [];
    e.pending = list.map(function (p) {
      return {
        batch: p && p.batch ? String(p.batch) : "",
        qty: p ? num(p.qty) : null,
        reason: p && p.reason ? String(p.reason) : "",
        flavor: p && p.flavor ? String(p.flavor) : "",
        note: p && p.note ? String(p.note) : "",
        expected_ship: p && p.expected_ship ? String(p.expected_ship).slice(0, 10) : ""
      };
    });
    e.left = num(row.labels_left);
    var formula = formulaLeft(e);
    e.leftTouched = e.left != null && formula != null && e.left !== formula;
    if (!e.leftTouched && formula != null) e.left = formula;
    return e;
  }
  function columnData(row) {
    if (!row) return false;
    if (row.labels_start != null || row.labels_received != null || row.labels_processed != null || row.labels_left != null) return true;
    if (row.employees != null || row.in_building_count != null) return true;
    if (row.pallets && typeof row.pallets === "object") return true;
    if (row.calendar_pending && typeof row.calendar_pending === "object") return true;
    return Array.isArray(row.pending_batches) && row.pending_batches.length > 0;
  }
  function batchUpdates(pending) {
    var map = {};
    var order = [];
    (pending || []).forEach(function (p) {
      if (!pendingFilled(p)) return;
      var batch = String(p.batch || "").trim();
      if (!batch) return;
      var reason = reasonText(p);
      var ship = p.expected_ship ? String(p.expected_ship).slice(0, 10) : null;
      if (!reason && !ship) return;
      if (!map[batch]) order.push(batch);
      map[batch] = { batch: batch, floor_reason: reason || null, floor_expected_ship: ship };
    });
    return order.map(function (b) { return map[b]; });
  }
  function signedInUser(session) {
    var u = session && session.user;
    if (!u || u.is_anonymous) return false;
    if (u.role === "anon") return false;
    return !!(u.id || u.email);
  }
  function planNoscan(session, pending) {
    var updates = batchUpdates(pending);
    if (!updates.length) return { updates: [], signedOut: false };
    if (!signedInUser(session)) return { updates: [], signedOut: true };
    return { updates: updates, signedOut: false };
  }
  function columnMissing(err) {
    var msg = String((err && (err.message || err.details || err.hint || err.code)) || "");
    return /schema cache|Could not find the|does not exist|PGRST204/i.test(msg);
  }
  function flavorName(item) {
    var n = String(item && item.name || "").trim();
    n = n.replace(/^Bags\s+[^-]+-\s*/, "");
    n = n.replace(/\s*\([^)]*\)\s*$/, "").trim();
    return n;
  }
  function flavorNames() {
    var items = [];
    try { items = (root.DB && root.DB.items) ? root.DB.items() : []; } catch (e) { items = []; }
    var seen = {};
    var out = [];
    (items || []).forEach(function (it) {
      var cat = String(it.category || "");
      if (cat !== "bag4" && cat !== "bag15" && cat !== "bag275") return;
      var name = flavorName(it);
      var key = name.toLowerCase();
      if (!name || seen[key]) return;
      seen[key] = 1;
      out.push(name);
    });
    out.sort(function (a, b) { return a.localeCompare(b); });
    return out;
  }
  function dailyRows() {
    try { return (root.DB && root.DB.fulfillmentDaily) ? root.DB.fulfillmentDaily() : []; }
    catch (e) { return []; }
  }
  function findRow(rows, date) {
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].fdate || "").slice(0, 10) === date) return rows[i];
    }
    return null;
  }
  function hydrate(date) {
    var rows = dailyRows();
    var row = findRow(rows, date);
    var entry = blankEntry();
    var extra = "";
    var legacy = false;
    var managed = false;
    if (row && columnData(row)) {
      entry = fromColumns(row);
      extra = splitNotes(row.notes || "").extra;
      managed = true;
    } else if (row && row.notes) {
      var split = splitNotes(row.notes);
      var parsed = parseReport(split.body);
      if (parsed && normalize(composeReport(parsed)) === normalize(split.body)) {
        entry = parsed;
        extra = split.extra;
        managed = true;
      } else {
        extra = row.notes;
        legacy = true;
      }
    } else {
      var left = previousLeft(rows, date);
      if (left != null) {
        entry.start = left;
        entry.left = left;
      }
      managed = true;
    }
    state.date = date;
    state.entry = entry;
    state.extra = extra;
    state.legacy = legacy;
    state.legacyText = legacy ? extra : "";
    state.managed = managed;
    state.notesEdited = false;
  }
  function pageDate() {
    var d = doc();
    var input = d && d.querySelector ? d.querySelector("#view input[type=date]") : null;
    if (input && input.value) return input.value;
    return new Date().toISOString().slice(0, 10);
  }
  function readNumEl(node) { return node ? num(node.value) : null; }
  function readDom() {
    var rootEl = el("fde-root");
    if (!rootEl || !state.entry) return;
    var e = state.entry;
    e.start = readNumEl(el("fde-start"));
    e.received = readNumEl(el("fde-received"));
    e.processed = readNumEl(el("fde-processed"));
    e.employees = readNumEl(el("fde-employees"));
    e.building = readNumEl(el("fde-building"));
    e.cal12 = readNumEl(el("fde-cal12"));
    e.cal24 = readNumEl(el("fde-cal24"));
    e.mix = readNumEl(el("fde-mix"));
    CARRIERS.forEach(function (c) {
      e.pallets[c] = readNumEl(el("fde-pal-" + c));
      e.palletLabels[c] = readNumEl(el("fde-plab-" + c));
    });
    if (e.leftTouched) e.left = readNumEl(el("fde-left"));
    else e.left = formulaLeft(e);
    var pending = [];
    var nodes = rootEl.querySelectorAll("[data-fde-row]");
    for (var i = 0; i < nodes.length; i++) {
      var row = nodes[i];
      var p = blankPending();
      p.batch = (row.querySelector("[data-k=batch]") || {}).value || "";
      p.qty = readNumEl(row.querySelector("[data-k=qty]"));
      p.reason = (row.querySelector("[data-k=reason]") || {}).value || "";
      p.flavor = (row.querySelector("[data-k=flavor]") || {}).value || "";
      p.note = (row.querySelector("[data-k=note]") || {}).value || "";
      p.expected_ship = (row.querySelector("[data-k=ship]") || {}).value || "";
      p.batch = String(p.batch).trim();
      pending.push(p);
    }
    e.pending = pending;
  }
  function captureForSave() {
    if (!state.entry || state.date !== pageDate()) hydrate(pageDate());
    readDom();
    var box = el("fd-notes");
    var typed = box ? box.value : state.extra;
    var useTyped = state.notesEdited || !state.managed;
    var notes = notesForSave(state.entry, useTyped ? typed : state.extra, state.legacy, state.notesEdited);
    var report = composeReport(state.entry);
    state.managed = !!report;
    state.legacy = !report;
    state.extra = report ? splitNotes(notes).extra : typed;
    state.notesEdited = false;
    if (box) box.value = notes;
    if (root.UI && typeof root.UI.fdNotesSet === "function") root.UI.fdNotesSet(notes);
    return { date: state.date || pageDate(), entry: cloneEntry(state.entry), notes: notes };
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
  function tell(msg) {
    try { if (root.UI && typeof root.UI.toast === "function") root.UI.toast(msg, 4200); } catch (e) {}
  }
  async function pushNoscan(db, updates) {
    var results = [];
    for (var i = 0; i < updates.length; i++) {
      var u = updates[i];
      var res = await db.from("ecom_noscan_labels").update({
        floor_reason: u.floor_reason,
        floor_expected_ship: u.floor_expected_ship
      }).eq("batch", u.batch).is("cleared_on", null).select("shipment_id");
      if (res && res.error) {
        if (columnMissing(res.error)) return { missing: true, results: results };
        return { error: res.error.message || "no-scan update failed", results: results };
      }
      results.push({ batch: u.batch, n: (res && res.data ? res.data.length : 0) });
    }
    return { ok: true, results: results };
  }
  async function persist(prep) {
    if (!prep || !prep.date || !composeReport(prep.entry)) return;
    var saved = findRow(dailyRows(), prep.date);
    if (!saved || normalize(saved.notes) !== normalize(prep.notes)) return;
    var payload = columnPayload(prep.entry);
    if (root.DB && root.DB.mode === "local") {
      Object.assign(saved, payload);
      return;
    }
    var db = client();
    if (!db) {
      Object.assign(saved, payload);
      return;
    }
    var res = await db.from("fulfillment_daily").update(payload).eq("fdate", prep.date).select("fdate");
    if (res && res.error) {
      if (columnMissing(res.error)) tell(tx("colsMissing"));
      else tell(tx("colsFail") + " " + (res.error.message || ""));
      return;
    }
    Object.assign(saved, payload);
    var session = null;
    try {
      var sessionRes = await db.auth.getSession();
      session = sessionRes && sessionRes.data && sessionRes.data.session;
    } catch (e) { session = null; }
    var plan = planNoscan(session, prep.entry.pending);
    if (!plan.updates.length) return;
    if (plan.signedOut) { tell(tx("signIn")); return; }
    var pushed = await pushNoscan(db, plan.updates);
    if (pushed.missing) { tell(tx("colsMissing")); return; }
    if (pushed.error) { tell(tx("noscanFail") + " " + pushed.error); return; }
    var hit = [];
    var miss = [];
    (pushed.results || []).forEach(function (r) {
      if (r.n > 0) hit.push(r.batch + " (" + r.n + ")");
      else miss.push(r.batch);
    });
    var msg = "";
    if (hit.length) msg = tx("noscanOk") + " " + hit.join(", ");
    if (miss.length) msg += (msg ? ". " : "") + tx("noscanMiss") + " " + miss.join(", ");
    if (msg) tell(msg);
  }
  function numInput(id, value, attrs) {
    var v = value == null ? "" : String(value);
    return '<input id="' + id + '" type="number" inputmode="numeric" step="1" autocomplete="off" value="' + esc(v) + '" ' + (attrs || "") + ">";
  }
  function flavorSelect(selected) {
    var names = flavorNames();
    if (selected && names.indexOf(selected) < 0) names.unshift(selected);
    var opts = '<option value="">' + esc(tx("pick")) + "</option>";
    names.forEach(function (n) {
      opts += '<option value="' + esc(n) + '"' + (n === selected ? " selected" : "") + ">" + esc(n) + "</option>";
    });
    return '<select data-k="flavor">' + opts + "</select>";
  }
  function reasonSelect(selected) {
    var opts = '<option value="">' + esc(tx("pick")) + "</option>";
    REASONS.forEach(function (r) {
      opts += '<option value="' + esc(r.id) + '"' + (r.id === selected ? " selected" : "") + ">" + esc(r.label) + "</option>";
    });
    return '<select data-k="reason">' + opts + "</select>";
  }
  function pendingHtml(p, i) {
    var showFlavor = p.reason === "out";
    return '<div class="fde-pend" data-fde-row="' + i + '">' +
      '<div class="fde-grid">' +
      '<div><label>' + esc(tx("batch")) + '</label><input data-k="batch" inputmode="numeric" autocomplete="off" value="' + esc(p.batch || "") + '"></div>' +
      '<div><label>' + esc(tx("qty")) + '</label><input data-k="qty" type="number" min="0" step="1" inputmode="numeric" value="' + esc(p.qty == null ? "" : p.qty) + '"></div>' +
      '<div><label>' + esc(tx("reason")) + "</label>" + reasonSelect(p.reason) + "</div>" +
      '<div data-flavor-wrap' + (showFlavor ? "" : " hidden") + '><label>' + esc(tx("flavor")) + "</label>" + flavorSelect(p.flavor || "") + "</div>" +
      '<div><label>' + esc(tx("note")) + '</label><input data-k="note" autocomplete="off" value="' + esc(p.note || "") + '" placeholder="(8 bags)"></div>' +
      '<div><label>' + esc(tx("ship")) + '</label><input data-k="ship" type="date" value="' + esc(p.expected_ship || "") + '"></div>' +
      "</div>" +
      '<button type="button" class="ghost" data-fde-del="' + i + '">' + esc(tx("remove")) + "</button></div>";
  }
  function previewText() {
    var typed = state.notesEdited || !state.managed ? (el("fd-notes") ? el("fd-notes").value : state.extra) : state.extra;
    return notesForSave(state.entry, typed, state.legacy, state.notesEdited) || tx("previewEmpty");
  }
  function paintDerived() {
    var e = state.entry;
    if (!e) return;
    var total = el("fde-total");
    if (total) {
      total.textContent = (e.start == null && e.received == null) ? "—" : fmt((e.start || 0) + (e.received || 0));
    }
    var left = el("fde-left");
    if (left && !e.leftTouched && doc().activeElement !== left) {
      var n = formulaLeft(e);
      left.value = n == null ? "" : String(n);
      e.left = n;
    }
    var ct = el("fde-cal-total");
    if (ct) {
      var c = calendarTotal(e);
      ct.textContent = c == null ? "—" : fmt(c);
    }
    var pre = el("fde-preview");
    if (pre) pre.textContent = previewText();
  }
  function buildCard() {
    var e = state.entry || blankEntry();
    var rows = e.pending.length ? e.pending : [blankPending()];
    var pals = CARRIERS.map(function (c) {
      return '<div><label>' + esc(c) + "</label>" + numInput("fde-pal-" + c, e.pallets[c], 'min="0" data-pal="' + c + '"') +
        '<div class="fde-sub"><label>' + esc(tx("labels")) + " <span class=\"muted\">(" + esc(tx("optional")) + ")</span></label>" +
        numInput("fde-plab-" + c, e.palletLabels[c], 'min="0" data-plab="' + c + '"') + "</div></div>";
    }).join("");
    var card = doc().createElement("div");
    card.className = "card";
    card.id = "fde-root";
    card.innerHTML =
      '<h2 class="sub2">E-Commerce Daily Report</h2>' +
      '<p class="hint">' + esc(tx("hint")) + "</p>" +
      '<div class="fde-grid">' +
      '<div><label>Starting labels</label>' + numInput("fde-start", e.start, 'min="0"') + "</div>" +
      '<div><label>New labels received</label>' + numInput("fde-received", e.received, 'min="0"') + "</div>" +
      '<div><label>Total labels</label><div class="fde-auto" id="fde-total"></div></div>' +
      '<div><label>Labels processed</label>' + numInput("fde-processed", e.processed, 'min="0"') + "</div>" +
      '<div><label>Labels remaining</label>' + numInput("fde-left", shownLeft(e), "") + "</div>" +
      '<div><label>' + esc(tx("employees")) + "</label>" + numInput("fde-employees", e.employees, 'min="0"') + "</div>" +
      "</div>" +
      '<h2 class="sub2">' + esc(tx("pallets")) + "</h2>" +
      '<div class="fde-pal">' + pals + "</div>" +
      '<h2 class="sub2">' + esc(tx("calendars")) + "</h2>" +
      '<div class="fde-grid">' +
      '<div><label>12-Day Calendar</label>' + numInput("fde-cal12", e.cal12, 'min="0"') + "</div>" +
      '<div><label>24-Day Calendar</label>' + numInput("fde-cal24", e.cal24, 'min="0"') + "</div>" +
      '<div><label>Calendar Mix</label>' + numInput("fde-mix", e.mix, 'min="0"') + "</div>" +
      '<div><label>' + esc(tx("total")) + '</label><div class="fde-auto" id="fde-cal-total"></div></div>' +
      "</div>" +
      '<h2 class="sub2">' + esc(tx("hold")) + "</h2>" +
      '<div id="fde-hold">' + rows.map(pendingHtml).join("") + "</div>" +
      '<div class="fde-actions"><button type="button" class="ghost" id="fde-add">' + esc(tx("add")) + "</button></div>" +
      '<h2 class="sub2">' + esc(tx("building")) + "</h2>" +
      '<p class="hint">' + esc(tx("lenny")) + "</p>" +
      '<div class="fde-grid"><div>' + numInput("fde-building", e.building, 'min="0"') + "</div></div>" +
      '<h2 class="sub2">' + esc(tx("preview")) + '</h2><div class="fde-preview" id="fde-preview"></div>';
    return card;
  }
  function styleOnce() {
    if (!doc() || el("fde-style")) return;
    var s = doc().createElement("style");
    s.id = "fde-style";
    s.textContent = [
      "#fde-root .fde-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(148px,1fr));gap:12px;align-items:end}",
      "#fde-root .fde-pal{display:grid;grid-template-columns:repeat(auto-fit,minmax(132px,1fr));gap:12px}",
      "#fde-root label{display:block;font-size:14px;font-weight:800;color:#3d4c5e;margin:0 0 4px}",
      "#fde-root input,#fde-root select{width:100%;box-sizing:border-box;font:inherit;font-size:22px;font-weight:700;padding:12px 10px;min-height:52px;border:1px solid #c5d0dc;border-radius:8px;background:#fff}",
      "#fde-root .fde-sub input{font-size:18px;min-height:44px}",
      "#fde-root .fde-sub{margin-top:8px}",
      "#fde-root .fde-auto{font-size:28px;font-weight:800;color:#04223B;min-height:52px;display:flex;align-items:center}",
      "#fde-root .fde-pend{border:1px solid #e1e6ee;border-radius:10px;padding:10px;margin:8px 0}",
      "#fde-root .fde-actions{margin:8px 0 4px}",
      "#fde-root .fde-actions button,#fde-root .fde-pend button{min-height:48px;font-size:16px}",
      "#fde-root .fde-preview{white-space:pre-wrap;background:#f4f7fb;border:1px solid #d7dde6;border-radius:8px;padding:12px;font-size:16px;line-height:1.45}",
      "#fde-root [hidden]{display:none}"
    ].join("");
    (doc().head || doc().documentElement).appendChild(s);
  }
  function syncNotesBox() {
    var box = el("fd-notes");
    if (!box) return;
    box.placeholder = tx("notesPh");
    if (!state.managed || state.notesEdited) return;
    if (doc().activeElement === box) return;
    if (box.value !== state.extra) {
      box.value = state.extra;
      if (root.UI && typeof root.UI.fdNotesSet === "function") root.UI.fdNotesSet(state.extra);
    }
  }
  function onField(e) {
    var t = e.target;
    if (!t) return;
    if (t.id === "fd-notes") {
      if (!el("fde-root")) return;
      state.notesEdited = true;
      state.extra = t.value;
      paintDerived();
      return;
    }
    if (!t.closest || !t.closest("#fde-root") || !state.entry) return;
    var id = t.id || "";
    if (id === "fde-start" || id === "fde-received" || id === "fde-processed") {
      state.entry.start = readNumEl(el("fde-start"));
      state.entry.received = readNumEl(el("fde-received"));
      state.entry.processed = readNumEl(el("fde-processed"));
      state.entry.leftTouched = false;
      state.entry.left = formulaLeft(state.entry);
    } else if (id === "fde-left") {
      state.entry.leftTouched = true;
      state.entry.left = readNumEl(t);
    } else if (id === "fde-employees") state.entry.employees = readNumEl(t);
    else if (id === "fde-building") state.entry.building = readNumEl(t);
    else if (id === "fde-cal12") state.entry.cal12 = readNumEl(t);
    else if (id === "fde-cal24") state.entry.cal24 = readNumEl(t);
    else if (id === "fde-mix") state.entry.mix = readNumEl(t);
    else if (t.getAttribute("data-pal")) state.entry.pallets[t.getAttribute("data-pal")] = readNumEl(t);
    else if (t.getAttribute("data-plab")) state.entry.palletLabels[t.getAttribute("data-plab")] = readNumEl(t);
    else if (t.getAttribute("data-k") === "reason") {
      var wrap = t.closest("[data-fde-row]");
      var flav = wrap && wrap.querySelector("[data-flavor-wrap]");
      if (flav) {
        if (t.value === "out") flav.removeAttribute("hidden");
        else flav.setAttribute("hidden", "");
      }
      readDom();
    }     else if (t.closest("[data-fde-row]")) readDom();
    var box = el("fd-notes");
    if (!state.notesEdited && composeReport(state.entry) && (state.legacy || state.legacyText)) {
      if (state.legacy && !state.legacyText && box) state.legacyText = box.value;
      state.legacy = false;
      state.managed = true;
      state.extra = "";
      if (box && doc().activeElement !== box && box.value !== "") {
        box.value = "";
        if (root.UI && typeof root.UI.fdNotesSet === "function") root.UI.fdNotesSet("");
      }
    } else if (!state.notesEdited && !composeReport(state.entry) && state.legacyText) {
      state.legacy = true;
      state.managed = false;
      state.extra = state.legacyText;
      if (box && doc().activeElement !== box) {
        box.value = state.legacyText;
        if (root.UI && typeof root.UI.fdNotesSet === "function") root.UI.fdNotesSet(state.legacyText);
      }
    }
    paintDerived();
  }
  function rebuild() {
    var notes = el("fd-notes");
    var old = el("fde-root");
    if (!notes || !notes.parentNode) return;
    var card = buildCard();
    var host = notes.closest(".card");
    if (old && old.parentNode) old.parentNode.replaceChild(card, old);
    else if (host && host.parentNode) host.parentNode.insertBefore(card, host);
    paintDerived();
  }
  function onClick(e) {
    var t = e.target;
    if (!t || !t.closest || !t.closest("#fde-root")) return;
    if (t.id === "fde-add") {
      readDom();
      state.entry.pending.push(blankPending());
      rebuild();
      return;
    }
    var del = t.getAttribute && t.getAttribute("data-fde-del");
    if (del == null) return;
    readDom();
    state.entry.pending.splice(Number(del), 1);
    rebuild();
  }
  function onWheel(e) {
    var t = e.target;
    if (t && t.closest && t.closest("#fde-root") && t.type === "number") t.blur();
  }
  function inject() {
    var notes = el("fd-notes");
    if (!notes) return;
    var date = pageDate();
    if (!el("fde-root")) {
      if (state.date !== date || !state.entry) hydrate(date);
      styleOnce();
      var host = notes.closest(".card");
      if (!host || !host.parentNode) return;
      host.parentNode.insertBefore(buildCard(), host);
      paintDerived();
      syncNotesBox();
    }
  }
  function watch() {
    var view = el("view");
    if (!view || view.__fdeObs || typeof MutationObserver !== "function") return;
    var obs = new MutationObserver(function () { inject(); });
    view.__fdeObs = obs;
    obs.observe(view, { childList: true });
    inject();
  }
  function hookSave() {
    var ui = root.UI;
    if (!ui || ui.__fdeHook || typeof ui.fdSave !== "function") return;
    var orig = ui.fdSave;
    ui.fdSave = async function () {
      var prep = null;
      try { prep = captureForSave(); } catch (err) { prep = null; }
      var out = await orig.call(this);
      try { if (prep) await persist(prep); } catch (err) { console.warn("fulfillment daily entry", err); }
      return out;
    };
    ui.__fdeHook = true;
  }
  function boot() {
    if (!doc()) return;
    hookSave();
    doc().addEventListener("input", onField, true);
    doc().addEventListener("change", onField, true);
    doc().addEventListener("click", onClick);
    doc().addEventListener("wheel", onWheel, { passive: true });
    root.SMK_BUSY = root.SMK_BUSY || [];
    if (!root.__fdeBusy) {
      root.__fdeBusy = true;
      root.SMK_BUSY.push(function () {
        var ae = doc() && doc().activeElement;
        return !!(ae && ae.closest && ae.closest("#fde-root"));
      });
    }
    if (doc().readyState === "loading") doc().addEventListener("DOMContentLoaded", watch);
    else watch();
  }

  var api = {
    CARRIERS: CARRIERS,
    REASONS: REASONS,
    blankEntry: blankEntry,
    formulaLeft: formulaLeft,
    shownLeft: shownLeft,
    calendarTotal: calendarTotal,
    palletLine: palletLine,
    reasonText: reasonText,
    pendingLine: pendingLine,
    composeReport: composeReport,
    parseReport: parseReport,
    roundTrip: roundTrip,
    notesForSave: notesForSave,
    leftFromNotes: leftFromNotes,
    previousLeft: previousLeft,
    columnPayload: columnPayload,
    fromColumns: fromColumns,
    columnData: columnData,
    batchUpdates: batchUpdates,
    signedInUser: signedInUser,
    planNoscan: planNoscan,
    columnMissing: columnMissing,
    flavorName: flavorName,
    splitNotes: splitNotes
  };
  root.FDENTRY = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  boot();
})(typeof window !== "undefined" ? window : globalThis);
