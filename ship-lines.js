/* Ship-to lines. One text column keeps the address. A newline is a new line.
   A value with no newline is returned unchanged, so older single-line
   addresses display and print the same way they do today.
   No database access. */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.SHIPLINES = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function text(v) {
    return v == null ? "" : String(v);
  }
  function defaultEsc(s) {
    return text(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  }
  function hasBreak(s) {
    return s.indexOf("\n") >= 0 || s.indexOf("\r") >= 0;
  }
  function lines(v) {
    var s = text(v).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    if (!hasBreak(s)) return s === "" ? [] : [s];
    return s.split("\n");
  }
  function html(v, escFn) {
    var s = text(v);
    var esc = typeof escFn === "function" ? escFn : defaultEsc;
    if (!hasBreak(s)) return esc(s);
    return lines(s).map(function (line) { return esc(line); }).join("<br>");
  }
  function pdfLines(v, width, split) {
    var s = text(v);
    if (!s) return [];
    if (typeof split !== "function") split = function (t) { return [t]; };
    if (!hasBreak(s)) {
      var one = split(s, width);
      return Array.isArray(one) ? one.slice() : [text(one)];
    }
    var out = [];
    lines(s).forEach(function (line) {
      if (!line) { out.push(""); return; }
      var wrapped = split(line, width);
      var arr = Array.isArray(wrapped) ? wrapped : [text(wrapped)];
      if (!arr.length) out.push("");
      else arr.forEach(function (w) { out.push(w); });
    });
    return out;
  }
  function labeledLines(label, value) {
    var v = text(value);
    var head = text(label) + ": ";
    if (!hasBreak(v)) return [head + v];
    var parts = lines(v);
    if (!parts.length) return [head];
    return parts.map(function (p, i) { return (i === 0 ? head : "") + p; });
  }
  function csvCell(v) {
    var s = text(v);
    if (/^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function fieldHtml(opts) {
    opts = opts || {};
    var esc = typeof opts.esc === "function" ? opts.esc : defaultEsc;
    var id = text(opts.id || "ship-to");
    var value = text(opts.value);
    var prev = Array.isArray(opts.previous) ? opts.previous : [];
    var rows = parseInt(opts.rows, 10);
    if (!rows || rows < 2 || rows > 12) rows = 3;
    var htmlOut = '<div class="ship-lines">';
    htmlOut += '<label for="' + esc(id) + '">' + esc(text(opts.label || "Ship to")) + "</label>";
    if (prev.length && opts.onpick && opts.pickLabel) {
      htmlOut += '<select id="' + esc(id) + '-pick" data-ships="' + esc(JSON.stringify(prev.map(text))) + '" onchange="' + esc(text(opts.onpick)) + '">';
      htmlOut += '<option value="">' + esc(text(opts.pickLabel)) + "</option>";
      prev.forEach(function (s, i) {
        htmlOut += '<option value="' + i + '">' + esc(text(s).replace(/[\r\n]+/g, " / ")) + "</option>";
      });
      htmlOut += "</select>";
    }
    var gap = prev.length && opts.onpick ? ' style="margin-top:6px"' : "";
    htmlOut += '<textarea id="' + esc(id) + '" rows="' + rows + '" autocomplete="off"' + gap + ">" + esc(value) + "</textarea>";
    if (opts.hint) htmlOut += '<p class="hint">' + esc(text(opts.hint)) + "</p>";
    htmlOut += "</div>";
    return htmlOut;
  }

  return {
    lines: lines,
    html: html,
    pdfLines: pdfLines,
    labeledLines: labeledLines,
    csvCell: csvCell,
    fieldHtml: fieldHtml
  };
});
