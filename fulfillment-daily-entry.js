/* ============================================================================
   Smackin' OS — E-Commerce Daily Report entry  (fulfillment-daily-entry.js)
   Four things on the phone: labels processed today, pallets, what did not
   go out, and Lenny's count. Labels on screen follow EN/ES/PT. The notes
   that Daily Metrics and Recent Days read stay in Jesus's English.
   Reason codes are stored as codes. Calendar holds are rows; calendar_pending
   is still filled from those rows. Old days load into this layout.
   New columns are written in a second update. If they are not on the
   database yet, the notes still save and the screen does not error.
   A pending row with a batch # copies the English reason onto open
   ecom_noscan_labels for that batch. Signed-in users only. No timers.
   ========================================================================== */
(function (root) {
  "use strict";

  var CARRIERS = ["G", "DHL", "UPS", "USPS", "Other"];
  var MAIN_CARRIERS = ["G", "DHL", "UPS"];
  var EXTRA_CARRIERS = ["USPS", "Other"];
  var CAL_TYPES = ["12-Day", "24-Day", "Mix"];
  var REASONS = [
    { id: "shortage", en: "On hold due to a shortage of the required product", es: "Falta producto", pt: "Falta produto" },
    { id: "out", en: "Out of stock flavor", es: "Sabor agotado", pt: "Sabor em falta" },
    { id: "address", en: "Address issue", es: "Problema de dirección", pt: "Problema de endereço" },
    { id: "cancelled", en: "Cancelled / void label", es: "Cancelada / etiqueta anulada", pt: "Cancelada / etiqueta anulada" },
    { id: "pickup", en: "Waiting on pickup", es: "Esperando recolección", pt: "Esperando coleta" },
    { id: "calendar", en: "Calendar pending", es: "Calendario pendiente", pt: "Calendário pendente" },
    { id: "reprint", en: "Reprint", es: "Reimpresión", pt: "Reimpressão" },
    { id: "other", en: "Other", es: "Otro", pt: "Outro" }
  ];
  var COPY = {
    hint: {
      en: "Starting labels and labels remaining fill in on their own.",
      es: "Las etiquetas iniciales y las restantes se llenan solas.",
      pt: "As etiquetas iniciais e as que sobram se preenchem sozinhas."
    },
    processed: { en: "Labels processed today", es: "Etiquetas procesadas hoy", pt: "Etiquetas processadas hoje" },
    received: { en: "New labels received", es: "Etiquetas recibidas", pt: "Etiquetas recebidas" },
    start: { en: "Starting labels", es: "Etiquetas iniciales", pt: "Etiquetas iniciais" },
    left: { en: "Labels remaining", es: "Etiquetas restantes", pt: "Etiquetas restantes" },
    employees: { en: "Employees", es: "Empleados", pt: "Funcionários" },
    edit: { en: "Edit", es: "Editar", pt: "Editar" },
    done: { en: "Done", es: "Listo", pt: "Pronto" },
    pallets: { en: "Pallets shipped", es: "Tarimas enviadas", pt: "Paletes enviados" },
    more: { en: "More", es: "Más", pt: "Mais" },
    less: { en: "Less", es: "Menos", pt: "Menos" },
    labelCounts: { en: "Label counts", es: "Conteo de etiquetas", pt: "Contagem de etiquetas" },
    optional: { en: "optional", es: "opcional", pt: "opcional" },
    hold: { en: "What didn't go out", es: "¿Qué no salió hoy?", pt: "O que não saiu hoje?" },
    add: { en: "Add", es: "Agregar", pt: "Adicionar" },
    remove: { en: "Remove", es: "Quitar", pt: "Tirar" },
    batch: { en: "Batch", es: "Lote", pt: "Lote" },
    qty: { en: "Qty", es: "Cantidad", pt: "Quantidade" },
    reason: { en: "Reason", es: "Motivo", pt: "Motivo" },
    flavor: { en: "Flavor", es: "Sabor", pt: "Sabor" },
    note: { en: "Note", es: "Nota", pt: "Nota" },
    ship: { en: "Expected ship date", es: "Fecha estimada de envío", pt: "Data prevista de envio" },
    pick: { en: "Pick…", es: "Elija…", pt: "Escolha…" },
    calType: { en: "Calendar", es: "Calendario", pt: "Calendário" },
    building: { en: "Lenny's count (packages in the building)", es: "Conteo de Lenny (paquetes en el edificio)", pt: "Contagem do Lenny (pacotes no prédio)" },
    save: { en: "Save", es: "Guardar", pt: "Salvar" },
    notesPh: { en: "Optional. Anything else for today.", es: "Opcional. Algo más de hoy.", pt: "Opcional. Mais alguma coisa de hoje." },
    colsMissing: { en: "Saved in notes. The new columns are not on the database yet.", es: "Guardado en las notas. Las columnas nuevas aún no están en la base.", pt: "Salvo nas notas. As colunas novas ainda não estão no banco." },
    colsFail: { en: "Notes saved. Extra fields did not save:", es: "Notas guardadas. Los campos extra no se guardaron:", pt: "Notas salvas. Os campos extras não salvaram:" },
    signIn: { en: "Daily report saved. Sign in to put the reason on no-scan labels.", es: "Reporte guardado. Inicie sesión para poner el motivo en las etiquetas sin escaneo.", pt: "Relatório salvo. Entre para pôr o motivo nas etiquetas sem escaneamento." },
    noscanOk: { en: "No-scan labels updated for batch", es: "Etiquetas sin escaneo actualizadas del lote", pt: "Etiquetas sem escaneamento atualizadas do lote" },
    noscanMiss: { en: "No open no-scan labels for batch", es: "No hay etiquetas sin escaneo abiertas del lote", pt: "Não há etiquetas sem escaneamento abertas do lote" },
    noscanFail: { en: "Notes saved. No-scan reason did not save:", es: "Notas guardadas. El motivo sin escaneo no se guardó:", pt: "Notas salvas. O motivo sem escaneamento não salvou:" }
  };

  var state = {
    date: "", entry: null, extra: "", legacy: false, legacyText: "", managed: false, notesEdited: false,
    showMore: false, editQuiet: false
  };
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
    return { batch: "", qty: null, reason: "", flavor: "", note: "", expected_ship: "", calendar: "" };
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
  function reasonLabel(id, language) {
    var hit = reasonById(id);
    if (!hit) return "";
    var L = language || "en";
    return hit[L] || hit.en || "";
  }
  function reasonText(p) {
    if (!p || !p.reason) return "";
    if (p.reason === "out") return p.flavor ? "Out of stock flavor: " + String(p.flavor).trim() : "Out of stock flavor";
    if (p.reason === "other") {
      var note = String(p.note || "").trim();
      return note ? "Other: " + note : "Other";
    }
    if (p.reason === "calendar") return p.calendar ? "Calendar pending: " + p.calendar : "Calendar pending";
    var hit = reasonById(p.reason);
    return hit ? hit.en : "";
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
    return !!(String(p.batch || "").trim() || p.qty != null || p.reason || p.calendar || String(p.flavor || "").trim() || String(p.note || "").trim() || p.expected_ship);
  }
  function syncCalendars(entry) {
    if (!entry) return;
    var rows = [];
    (entry.pending || []).forEach(function (p) {
      if (p && p.reason === "calendar") rows.push(p);
    });
    if (!rows.length) {
      if (entry._calRows) {
        entry.cal12 = null;
        entry.cal24 = null;
        entry.mix = null;
      }
      return;
    }
    entry._calRows = true;
    var sum = { "12-Day": null, "24-Day": null, "Mix": null };
    rows.forEach(function (p) {
      if (p.qty == null || !Object.prototype.hasOwnProperty.call(sum, p.calendar)) return;
      sum[p.calendar] = (sum[p.calendar] || 0) + Number(p.qty);
    });
    entry.cal12 = sum["12-Day"];
    entry.cal24 = sum["24-Day"];
    entry.mix = sum["Mix"];
  }
  function seedCalendarRows(entry) {
    if (!entry) return;
    function has(type) {
      return (entry.pending || []).some(function (p) {
        return p && p.reason === "calendar" && p.calendar === type;
      });
    }
    function push(qty, type) {
      if (qty == null || has(type)) return;
      entry.pending.push({ batch: "", qty: qty, reason: "calendar", flavor: "", note: "", expected_ship: "", calendar: type });
    }
    push(entry.cal12, "12-Day");
    push(entry.cal24, "24-Day");
    push(entry.mix, "Mix");
    if (has("12-Day") || has("24-Day") || has("Mix")) entry._calRows = true;
  }
  function needsMore(entry) {
    if (!entry) return false;
    if (entry.pallets.USPS != null || entry.pallets.Other != null) return true;
    for (var i = 0; i < CARRIERS.length; i++) {
      if (entry.palletLabels[CARRIERS[i]] != null) return true;
    }
    return false;
  }
  function pendingLine(p) {
    if (!pendingFilled(p) || p.reason === "calendar") return "";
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
    syncCalendars(entry);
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
    if (text.indexOf("Out of stock flavor:") === 0) {
      p.reason = "out";
      p.flavor = text.slice(20).trim();
      return;
    }
    for (var i = 0; i < REASONS.length; i++) {
      if (text === REASONS[i].en) { p.reason = REASONS[i].id; return; }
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
    for (var i = 1; i < lines.length; i++) {
      var line = lines[i];
      var m;
      if (line === "Pending Labels" || line === "Pending Labels (On Hold)" || line === "Notes:" || line.indexOf("Summary:") === 0) continue;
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
        continue;
      }
    }
    if (!any) return null;
    var formula = formulaLeft(e);
    e.leftTouched = e.left != null && formula != null && e.left !== formula;
    if (!e.leftTouched) e.left = formula != null ? formula : e.left;
    seedCalendarRows(e);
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
    syncCalendars(entry);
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
        expected_ship: p.expected_ship || null,
        calendar: p.calendar || ""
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
        expected_ship: p && p.expected_ship ? String(p.expected_ship).slice(0, 10) : "",
        calendar: p && p.calendar ? String(p.calendar) : ""
      };
    });
    e.left = num(row.labels_left);
    var formula = formulaLeft(e);
    e.leftTouched = e.left != null && formula != null && e.left !== formula;
    if (!e.leftTouched && formula != null) e.left = formula;
    seedCalendarRows(e);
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
    state.showMore = needsMore(entry);
    state.editQuiet = false;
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
    var startEl = el("fde-start");
    if (startEl) e.start = readNumEl(startEl);
    var recv = el("fde-received");
    if (recv) e.received = readNumEl(recv);
    var proc = el("fde-processed");
    if (proc) e.processed = readNumEl(proc);
    var emp = el("fde-employees");
    if (emp) e.employees = readNumEl(emp);
    var bld = el("fde-building");
    if (bld) e.building = readNumEl(bld);
    CARRIERS.forEach(function (c) {
      var pal = el("fde-pal-" + c);
      var lab = el("fde-plab-" + c);
      if (pal) e.pallets[c] = readNumEl(pal);
      if (lab) e.palletLabels[c] = readNumEl(lab);
    });
    var leftEl = el("fde-left");
    if (leftEl && e.leftTouched) e.left = readNumEl(leftEl);
    else if (!e.leftTouched) e.left = formulaLeft(e);
    var pending = [];
    var nodes = rootEl.querySelectorAll("[data-fde-row]");
    for (var i = 0; i < nodes.length; i++) {
      var row = nodes[i];
      var prev = (e.pending && e.pending[i]) || blankPending();
      var p = blankPending();
      var batchEl = row.querySelector("[data-k=batch]");
      var calEl = row.querySelector("[data-k=calendar]");
      var flavEl = row.querySelector("[data-k=flavor]");
      var noteEl = row.querySelector("[data-k=note]");
      p.qty = readNumEl(row.querySelector("[data-k=qty]"));
      p.reason = (row.querySelector("[data-k=reason]") || {}).value || "";
      p.expected_ship = (row.querySelector("[data-k=ship]") || {}).value || "";
      p.batch = batchEl ? String(batchEl.value || "").trim() : (prev.batch || "");
      p.flavor = flavEl ? (flavEl.value || "") : (prev.flavor || "");
      p.note = noteEl ? (noteEl.value || "") : (prev.note || "");
      p.calendar = calEl ? (calEl.value || "") : (prev.calendar || "");
      if (p.reason !== "out") p.flavor = "";
      if (p.reason !== "out" && p.reason !== "other") p.note = "";
      if (p.reason !== "calendar") p.calendar = "";
      if (p.reason === "calendar") p.batch = "";
      pending.push(p);
    }
    e.pending = pending;
    syncCalendars(e);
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
      opts += '<option value="' + esc(r.id) + '"' + (r.id === selected ? " selected" : "") + ">" + esc(reasonLabel(r.id, lang())) + "</option>";
    });
    return '<select data-k="reason">' + opts + "</select>";
  }
  function calendarSelect(selected) {
    var opts = '<option value="">' + esc(tx("pick")) + "</option>";
    CAL_TYPES.forEach(function (t) {
      opts += '<option value="' + esc(t) + '"' + (t === selected ? " selected" : "") + ">" + esc(t) + "</option>";
    });
    return '<select data-k="calendar">' + opts + "</select>";
  }
  function pendingHtml(p, i) {
    var reason = p.reason || "";
    var idCell = reason === "calendar"
      ? '<div><label>' + esc(tx("calType")) + "</label>" + calendarSelect(p.calendar || "") + "</div>"
      : '<div><label>' + esc(tx("batch")) + '</label><input data-k="batch" inputmode="text" autocomplete="off" value="' + esc(p.batch || "") + '"></div>';
    var flavor = reason === "out"
      ? '<div><label>' + esc(tx("flavor")) + "</label>" + flavorSelect(p.flavor || "") + "</div>"
      : "";
    var note = reason === "other"
      ? '<div><label>' + esc(tx("note")) + '</label><input data-k="note" autocomplete="off" value="' + esc(p.note || "") + '"></div>'
      : "";
    return '<div class="fde-pend" data-fde-row="' + i + '">' +
      '<div class="fde-grid">' +
      idCell +
      '<div><label>' + esc(tx("qty")) + '</label><input data-k="qty" type="number" min="0" step="1" inputmode="numeric" value="' + esc(p.qty == null ? "" : p.qty) + '"></div>' +
      '<div><label>' + esc(tx("reason")) + "</label>" + reasonSelect(reason) + "</div>" +
      flavor + note +
      '<div><label>' + esc(tx("ship")) + '</label><input data-k="ship" type="date" value="' + esc(p.expected_ship || "") + '"></div>' +
      "</div>" +
      '<button type="button" class="ghost fde-remove" data-fde-del="' + i + '">' + esc(tx("remove")) + "</button></div>";
  }
  function quietHtml(e) {
    if (state.editQuiet) {
      return '<div class="fde-quiet">' +
        '<div><label for="fde-start">' + esc(tx("start")) + "</label>" + numInput("fde-start", e.start, 'min="0"') + "</div>" +
        '<div><label for="fde-left">' + esc(tx("left")) + "</label>" + numInput("fde-left", shownLeft(e), "") + "</div>" +
        '<div><label for="fde-employees">' + esc(tx("employees")) + "</label>" + numInput("fde-employees", e.employees, 'min="0"') + "</div>" +
        "</div>" +
        '<button type="button" class="fde-link" id="fde-edit">' + esc(tx("done")) + "</button>";
    }
    var start = e.start == null ? "-" : fmt(e.start);
    var leftN = shownLeft(e);
    var leftTxt = leftN == null ? "-" : fmt(leftN);
    var emp = e.employees == null ? "" : '<span>' + esc(tx("employees")) + ' <b id="fde-emp-view">' + esc(fmt(e.employees)) + "</b></span>";
    return '<div class="fde-meta" id="fde-meta">' +
      "<span>" + esc(tx("start")) + ' <b id="fde-start-view">' + esc(start) + "</b></span>" +
      "<span>" + esc(tx("left")) + ' <b id="fde-left-view">' + esc(leftTxt) + "</b></span>" +
      emp +
      '<button type="button" class="fde-link" id="fde-edit">' + esc(tx("edit")) + "</button></div>";
  }
  function paintDerived() {
    var e = state.entry;
    if (!e) return;
    var sv = el("fde-start-view");
    if (sv) sv.textContent = e.start == null ? "-" : fmt(e.start);
    var lv = el("fde-left-view");
    if (lv) {
      var left = shownLeft(e);
      lv.textContent = left == null ? "-" : fmt(left);
    }
    var ev = el("fde-emp-view");
    if (ev && e.employees != null) ev.textContent = fmt(e.employees);
    var leftInput = el("fde-left");
    if (leftInput && !e.leftTouched && doc().activeElement !== leftInput) {
      var n = formulaLeft(e);
      leftInput.value = n == null ? "" : String(n);
      e.left = n;
    }
  }
  function buildCard() {
    var e = state.entry || blankEntry();
    var main = MAIN_CARRIERS.map(function (c) {
      return '<div><label>' + esc(c) + "</label>" + numInput("fde-pal-" + c, e.pallets[c], 'min="0" data-pal="' + c + '"') + "</div>";
    }).join("");
    var extra = "";
    if (state.showMore) {
      var rest = EXTRA_CARRIERS.map(function (c) {
        return '<div><label>' + esc(c) + "</label>" + numInput("fde-pal-" + c, e.pallets[c], 'min="0" data-pal="' + c + '"') + "</div>";
      }).join("");
      var counts = CARRIERS.map(function (c) {
        return '<div><label>' + esc(c) + "</label>" + numInput("fde-plab-" + c, e.palletLabels[c], 'min="0" data-plab="' + c + '"') + "</div>";
      }).join("");
      extra = '<div class="fde-extra">' + rest + "</div>" +
        '<div class="fde-count-title">' + esc(tx("labelCounts")) + " (" + esc(tx("optional")) + ")</div>" +
        '<div class="fde-counts">' + counts + "</div>";
    }
    var rows = e.pending || [];
    var card = doc().createElement("div");
    card.className = "card";
    card.id = "fde-root";
    card.innerHTML =
      '<p class="fde-hint">' + esc(tx("hint")) + "</p>" +
      '<div class="fde-pair">' +
      '<div><label for="fde-processed">' + esc(tx("processed")) + "</label>" + numInput("fde-processed", e.processed, 'min="0"') + "</div>" +
      '<div class="fde-small"><label for="fde-received">' + esc(tx("received")) + "</label>" + numInput("fde-received", e.received, 'min="0"') + "</div>" +
      "</div>" +
      quietHtml(e) +
      '<h2 class="sub2">' + esc(tx("pallets")) + "</h2>" +
      '<div class="fde-pals">' + main + "</div>" +
      '<button type="button" class="ghost fde-morebtn" id="fde-more" aria-expanded="' + (state.showMore ? "true" : "false") + '">' + esc(state.showMore ? tx("less") : tx("more")) + "</button>" +
      extra +
      '<h2 class="sub2">' + esc(tx("hold")) + "</h2>" +
      '<div id="fde-hold">' + rows.map(pendingHtml).join("") + "</div>" +
      '<div class="fde-actions"><button type="button" class="ghost" id="fde-add">+ ' + esc(tx("add")) + "</button></div>" +
      '<h2 class="sub2">' + esc(tx("building")) + "</h2>" +
      '<div class="fde-one">' + numInput("fde-building", e.building, 'min="0"') + "</div>" +
      '<button type="button" class="primary fde-save" id="fde-save">' + esc(tx("save")) + "</button>";
    return card;
  }
  function styleOnce() {
    if (!doc() || el("fde-style")) return;
    var s = doc().createElement("style");
    s.id = "fde-style";
    s.textContent = [
      "#view:has(#fd-notes) p.hint{display:none !important}",
      "#fde-root .fde-hint{display:block;margin:0 0 12px;font-size:16px;line-height:1.35;color:#3d4c5e}",
      "#fde-root h2.sub2{margin:18px 0 8px;font-size:20px}",
      "#fde-root .fde-pair{display:grid;grid-template-columns:1.35fr .9fr;gap:10px;align-items:end}",
      "#fde-root .fde-pals{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}",
      "#fde-root .fde-extra{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}",
      "#fde-root .fde-counts{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}",
      "#fde-root .fde-count-title{margin:12px 0 6px;font-size:15px;font-weight:800;color:#3d4c5e}",
      "#fde-root .fde-quiet{display:grid;grid-template-columns:1fr;gap:10px;margin-top:10px}",
      "#fde-root .fde-meta{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;margin-top:10px;font-size:16px;color:#3d4c5e}",
      "#fde-root .fde-meta b{color:#04223B;font-size:18px}",
      "#fde-root label{display:block;font-size:16px;font-weight:800;color:#3d4c5e;margin:0 0 6px}",
      "#fde-root input,#fde-root select{width:100%;box-sizing:border-box;font:inherit;font-size:22px;font-weight:800;padding:14px 12px;min-height:56px;border:1px solid #c5d0dc;border-radius:12px;background:#fff}",
      "#fde-root .fde-small input,#fde-root .fde-quiet input,#fde-root .fde-counts input,#fde-root .fde-extra input{font-size:20px;min-height:52px}",
      "#fde-root .fde-link{background:none;border:0;color:#1d4e89;font-weight:800;font-size:18px;min-height:48px;padding:8px 2px}",
      "#fde-root .fde-morebtn{margin-top:10px;min-height:48px;padding:8px 16px;font-size:17px;font-weight:800;border-radius:999px;width:auto}",
      "#fde-root .fde-pend{border:1px solid #e1e6ee;border-radius:12px;padding:12px;margin:10px 0}",
      "#fde-root .fde-grid{display:grid;grid-template-columns:1fr;gap:10px}",
      "#fde-root .fde-actions{margin:8px 0 4px}",
      "#fde-root .fde-actions button,#fde-root .fde-remove,#fde-root .fde-save{min-height:56px;font-size:18px;font-weight:800;border-radius:12px}",
      "#fde-root .fde-remove{width:100%;margin-top:10px}",
      "#fde-root .fde-save{width:100%;margin-top:16px}",
      "#fde-root .fde-one{max-width:220px}",
      "@media (min-width:720px){#fde-root .fde-grid{grid-template-columns:1fr 1fr}#fde-root .fde-quiet{grid-template-columns:1fr 1fr 1fr}}"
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
  function relabelChrome() {
    var d = doc();
    if (!d || !d.querySelector) return;
    var buttons = d.querySelectorAll('#view button[onclick*="fdSave"]');
    for (var i = 0; i < buttons.length; i++) buttons[i].textContent = tx("save");
    syncNotesBox();
  }
  function onField(e) {
    var t = e.target;
    if (!t) return;
    if (t.id === "fd-notes") {
      if (!el("fde-root")) return;
      state.notesEdited = true;
      state.extra = t.value;
      return;
    }
    if (!t.closest || !t.closest("#fde-root") || !state.entry) return;
    var id = t.id || "";
    if (id === "fde-start" || id === "fde-received" || id === "fde-processed") {
      if (el("fde-start")) state.entry.start = readNumEl(el("fde-start"));
      state.entry.received = readNumEl(el("fde-received"));
      state.entry.processed = readNumEl(el("fde-processed"));
      state.entry.leftTouched = false;
      state.entry.left = formulaLeft(state.entry);
    } else if (id === "fde-left") {
      state.entry.leftTouched = true;
      state.entry.left = readNumEl(t);
    } else if (id === "fde-employees") state.entry.employees = readNumEl(t);
    else if (id === "fde-building") state.entry.building = readNumEl(t);
    else if (t.getAttribute("data-pal")) state.entry.pallets[t.getAttribute("data-pal")] = readNumEl(t);
    else if (t.getAttribute("data-plab")) state.entry.palletLabels[t.getAttribute("data-plab")] = readNumEl(t);
    else if (t.getAttribute("data-k") === "reason") {
      readDom();
      rebuild();
      return;
    } else if (t.closest("[data-fde-row]")) readDom();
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
    if (old && old.parentNode) old.parentNode.replaceChild(card, old);
    else {
      var host = notes.closest(".card");
      if (host && host.parentNode) host.parentNode.insertBefore(card, host);
    }
    paintDerived();
    relabelChrome();
  }
  function onClick(e) {
    var t = e.target && e.target.closest ? e.target.closest("button") : e.target;
    if (!t || !t.closest || !t.closest("#fde-root") || !state.entry) return;
    if (t.id === "fde-save") {
      var ui = root.UI;
      if (ui && typeof ui.fdSave === "function") {
        Promise.resolve(ui.fdSave()).catch(function (err) { console.warn("fulfillment daily entry", err); });
      }
      return;
    }
    if (t.id === "fde-more") {
      readDom();
      state.showMore = !state.showMore;
      rebuild();
      return;
    }
    if (t.id === "fde-edit") {
      readDom();
      state.editQuiet = !state.editQuiet;
      rebuild();
      return;
    }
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
    syncCalendars(state.entry);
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
      relabelChrome();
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
    reasonLabel: reasonLabel,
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
