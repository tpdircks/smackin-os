/* ============================================================================
   Receiving SOP checklist (receiving-sop.js)
   WHSE_FORM_1.0 Warehouse Receiving Log and WHSE_FORM_3.0 HOLD Log.
   One receiving row per item and lot. A different item may share the lot
   number and keeps its own row. Any N or UA sets receiving_log.on_hold and
   writes hold_log (status held), except Trailer Sealed N. N means an
   unsealed LTL or shared trailer and does not hold the lot. Broken (B)
   holds and needs deviation actions. Stock already sitting in QUARANTINE
   or QA-HOLD is listed here too, including an inventory-sync lot that has
   no receiving row. Release moves that lot to RECEIVING and writes the
   hold. Thrown away,
   returned to vendor, and other keep the lot out of FEFO and Use.
   Approved supplier is a manual Y/N. The vendor register stays in Drive.
   Temperature is recorded when there is a reading. Not measured stores a
   null temperature and does not block the save. A dry-range mismatch warns
   only. Allergen Unknown does not hold the lot.
   Paper stays the backup until Troy confirms this storage.
   Does not import Smackin Receiving Log.xlsx or the 2023 WIP history.
   ========================================================================== */
(function (root) {
  "use strict";

  var doc = root.document;
  var cfg = root.SMACKIN_CONFIG || {};
  var LS_HOLDS = "smk-hold-log-v1";
  var FORM_VERSION = "WHSE_FORM_1.0 v1.0 12.12.25";
  var CHECKS = [
    { key: "chk_trailer_sealed", kind: "SEAL", label: "Trailer Sealed/Padlock", hint: "seal" },
    { key: "chk_trailer_clean", kind: "YN", label: "Trailer clean, no pests, no holes, no off odors" },
    { key: "chk_coa_label", kind: "AU", label: "COA/Label Acceptable" },
    { key: "chk_approved_supplier", kind: "YN", label: "Approved Supplier", hint: "supplier" },
    { key: "chk_carrier_sanitation", kind: "AU", label: "Carrier Sanitation" },
    { key: "chk_material_condition", kind: "AU", label: "Material Condition" }
  ];
  var BLOCK = { held: 1, destroyed: 1, returned_to_vendor: 1, other: 1 };
  var RECV_HEAD = [
    "Date and Time", "Receiver", "Supplier", "Raw Material", "Lot #", "# of Cases",
    "Trailer Sealed/Padlock", "Seal #",
    "Trailer clean, no pests, no holes, no off odors",
    "COA/Label Acceptable", "Approved Supplier", "Carrier Sanitation", "Material Condition",
    "Deviation Actions", "Temperature F", "Allergen", "On Hold",
    "PO / invoice #", "Transport / BOL #", "Invoice pending"
  ];
  var HOLD_HEAD = [
    "Date", "Warehouse Personnel", "Product, Ingredient, or Packaging Affected",
    "Lot #", "Quantity", "Location", "Reason for Hold", "Disposition Date", "Disposition", "QA sign-off"
  ];
  var HOLD_ZONES = ["RECEIVING", "QUARANTINE", "QA-HOLD", "ST-01", "ST-02", "ST-03", "ST-04", "ST-05", "ST-06", "ST-07", "ST-08", "WIP", "PACKOUT", "CAGE"];

  var I18N = {
    en: {
      title: "WHSE_FORM_1.0 Warehouse Receiving Log",
      paper: "Paper Receiving Log and HOLD Log stay the backup until Troy confirms this screen is the stored record.",
      oneLot: "One row per item and lot. A different item can use the same lot and keeps its own row.",
      supplierHint: "Manual Y or N. The approved vendor register is the Drive spreadsheet.",
      allergenHint: "Y means an allergen is present. Segregate the load. N means none known for this load. Unknown means a shared trailer or not enough information. Unknown does not hold the lot. Write a note or deviation if you need more detail.",
      devHint: "Required when a check is N or UA, or when the seal is Broken. N on Trailer Sealed means an unsealed LTL trailer and does not hold the lot by itself. A held lot is written to the HOLD Log and skipped by FEFO and Use.",
      time: "Time", item: "Item code", seal: "Seal #", temp: "Temperature F",
      tempNm: "Not measured",
      tempNmHint: "No thermometer on the dock. Check this to save without a number. A reading is still saved when you have one. 80 to 110 F warns only and does not block the save.",
      allergen: "Allergen present", deviation: "Deviation Actions",
      algU: "Unknown",
      sealN: "N (LTL OK)", sealB: "Broken",
      sealHint: "Choose N for an LTL or shared trailer that arrived unsealed. That is normal and does not hold the lot. Seal # is required only when sealed is Y. Choose Broken when a seal was expected and it is broken or missing. Broken holds the lot and needs deviation actions.",
      sealPick: " needs Y, N (LTL OK), or Broken.",
      holdTitle: "WHSE_FORM_3.0 Warehouse HOLD Log",
      holdHint: "Release puts the lot back into FEFO and Use. Thrown away, returned to vendor, and other close the hold and keep the lot unavailable.",
      exportRecv: "Export Receiving Log CSV", exportHold: "Export HOLD Log CSV",
      loading: "Loading the HOLD Log...", emptyHold: "Not in use yet. No HOLD Log rows.",
      by: "Disposition by", note: "Note", saveDisp: "Save disposition",
      pickDisp: "Pick a disposition.", needBy: "Disposition by is required.",
      needNote: "Other needs a note.",
      releaseAsk: "Release this lot back to FEFO and Use? The checklist still has N or UA.",
      released: "Released. The lot is available again.",
      closed: "Hold closed. The lot stays out of FEFO and Use.",
      held: "ON HOLD",
      willHold: "This save puts the lot ON HOLD.",
      stay: "Checks pass. This lot stays on hold until a release is recorded on the HOLD Log.",
      holdFail: "Receipt saved. HOLD Log write failed.",
      loc: "Location", locSave: "Save location", locSaved: "Location saved.", locFail: "Location was not saved.",
      qaSign: "Quality sign-off", qaName: "Quality name", qaNeed: "Type the Quality name to sign.",
      qaSaved: "Quality sign-off saved.", qaFail: "Quality sign-off was not saved.",
      filtAll: "All", filtSign: "Needs sign-off", filtAged: "Open > 14 days", filtEmpty: "No HOLD Log rows for this filter.",
      dup: "This item and lot already have a receiving row. Edit that row.",
      dateReq: "Date is required.", timeReq: "Time is required.", recvReq: "Receiver is required.",
      supReq: "I need a real supplier before I can save this receipt. Blank and Unknown are not a supplier.", matReq: "Raw material is required.",
      lotReq: "Lot # is required.", qtyReq: "# of cases is required.",
      ynReq: " needs Y or N.", auReq: " needs A or UA.",
      sealReq: "Seal # is required when the trailer is sealed.",
      tempReq: "Enter a temperature F, or check Not measured when there is no thermometer.",
      devReq: "Deviation Actions is required when a check is N or UA, or when the seal is Broken.",
      algReq: "Allergen needs Y, N, or Unknown.",
      tempWarn: "Recorded {n} F. Receiving dry range in the SOP is 80 to 110 F. Shipping dry range is 40 to 110 F. This value is saved either way. Tell Monica if those ranges should match.",
      notSaved: "Not saved. Nothing is in the receiving log until Log receipt succeeds.",
      editNotSaved: "Not saved. Save changes to update this row.",
      fileNotLogged: "Attached, not logged:",
      stillNeed: "Still needed:",
      checksOpen: "Checklist answers are still open.",
      recvFileNote: "Not saved. This file is not a saved receipt. Submit Receive with a supplier to write the log. Uniforms and other service invoices use the Services tab."
    },
    es: {
      title: "WHSE_FORM_1.0 Registro de recibo",
      paper: "El papel del registro de recibo y del registro HOLD sigue como respaldo hasta que Troy confirme que esta pantalla es el registro guardado.",
      oneLot: "Una fila por articulo y lote. Otro articulo puede usar el mismo lote y conserva su propia fila.",
      supplierHint: "Y o N manual. El registro de proveedores aprobados es la hoja de Drive.",
      allergenHint: "Y significa que hay alergeno. Separe la carga. N significa que no se conoce ninguno en esta carga. Desconocido significa trailer compartido o informacion insuficiente. Desconocido no retiene el lote. Escriba una nota o desviacion si hace falta mas detalle.",
      devHint: "Obligatorio si alguna revision es N o UA, o si el sello esta Roto. N en Trailer sellado significa un trailer LTL sin sello y no retiene el lote por si solo. Ese lote va al registro HOLD y FEFO y Uso lo saltan.",
      time: "Hora", item: "Codigo de item", seal: "Sello #", temp: "Temperatura F",
      tempNm: "No medida",
      tempNmHint: "No hay termometro en el muelle. Marque esto para guardar sin un numero. Si tiene una lectura, se guarda igual. 80 a 110 F solo avisa y no bloquea el guardado.",
      allergen: "Alergeno presente", deviation: "Acciones de desviacion",
      algU: "Desconocido",
      sealN: "N (LTL OK)", sealB: "Roto",
      sealHint: "Elija N para un trailer LTL o compartido que llego sin sello. Eso es normal y no retiene el lote. El numero de sello es obligatorio solo cuando el sello es Y. Elija Roto si se esperaba un sello y esta roto o falta. Roto retiene el lote y exige acciones de desviacion.",
      sealPick: " necesita Y, N (LTL OK) o Roto.",
      holdTitle: "WHSE_FORM_3.0 Registro HOLD",
      holdHint: "Liberar devuelve el lote a FEFO y Uso. Desechado, devuelto al proveedor y otro cierran la retencion y el lote sigue no disponible.",
      exportRecv: "Exportar registro de recibo CSV", exportHold: "Exportar registro HOLD CSV",
      loading: "Cargando el registro HOLD...", emptyHold: "Aun no hay filas en el registro HOLD.",
      by: "Disposicion por", note: "Nota", saveDisp: "Guardar disposicion",
      pickDisp: "Elija una disposicion.", needBy: "Disposicion por es obligatorio.",
      needNote: "Otro necesita una nota.",
      releaseAsk: "Liberar este lote a FEFO y Uso? La lista todavia tiene N o UA.",
      released: "Liberado. El lote vuelve a estar disponible.",
      closed: "Retencion cerrada. El lote sigue fuera de FEFO y Uso.",
      held: "EN HOLD",
      willHold: "Este guardado pone el lote EN HOLD.",
      stay: "Las revisiones pasan. El lote sigue en hold hasta registrar una liberacion en el registro HOLD.",
      holdFail: "Recibo guardado. No se escribio el registro HOLD.",
      loc: "Ubicacion", locSave: "Guardar ubicacion", locSaved: "Ubicacion guardada.", locFail: "No se guardo la ubicacion.",
      qaSign: "Firma de Calidad", qaName: "Nombre de Calidad", qaNeed: "Escriba el nombre de Calidad para firmar.",
      qaSaved: "Firma de Calidad guardada.", qaFail: "No se guardo la firma de Calidad.",
      filtAll: "Todos", filtSign: "Necesita firma", filtAged: "Abierto > 14 dias", filtEmpty: "No hay filas HOLD para este filtro.",
      dup: "Este articulo y lote ya tienen una fila de recibo. Edite esa fila.",
      dateReq: "La fecha es obligatoria.", timeReq: "La hora es obligatoria.", recvReq: "Quien recibe es obligatorio.",
      supReq: "Necesito un proveedor real antes de guardar este recibo. En blanco y Unknown no cuentan como proveedor.", matReq: "La materia prima es obligatoria.",
      lotReq: "El lote es obligatorio.", qtyReq: "El numero de cajas es obligatorio.",
      ynReq: " necesita Y o N.", auReq: " necesita A o UA.",
      sealReq: "El sello es obligatorio cuando el trailer esta sellado.",
      tempReq: "Ingrese la temperatura F, o marque No medida si no hay termometro.",
      devReq: "Las acciones de desviacion son obligatorias cuando una revision es N o UA, o cuando el sello esta Roto.",
      algReq: "Alergeno necesita Y, N o Desconocido.",
      tempWarn: "Registrado {n} F. El rango seco de recibo en el SOP es 80 a 110 F. El rango seco de envio es 40 a 110 F. Este valor se guarda igual. Avise a Monica si esos rangos deben coincidir.",
      notSaved: "No guardado. Nada entra al registro de recibo hasta que Registrar recibo termine.",
      editNotSaved: "No guardado. Guarde los cambios para actualizar esta fila.",
      fileNotLogged: "Adjunto, no registrado:",
      stillNeed: "Todavia falta:",
      checksOpen: "Faltan respuestas de la lista.",
      recvFileNote: "No guardado. Este archivo no es un recibo guardado. Envie Recibir con un proveedor para escribir el registro. Los uniformes y otras facturas de servicio van en la pestana Services."
    },
    pt: {
      title: "WHSE_FORM_1.0 Registro de recebimento",
      paper: "O papel do registro de recebimento e do registro HOLD continua como copia de apoio ate Troy confirmar que esta tela e o registro guardado.",
      oneLot: "Uma linha por item e lote. Outro item pode usar o mesmo lote e fica na propria linha.",
      supplierHint: "Y ou N manual. O cadastro de fornecedores aprovados e a planilha do Drive.",
      allergenHint: "Y significa que ha alergeno. Separe a carga. N significa que nenhum e conhecido nesta carga. Desconhecido significa trailer compartilhado ou informacao insuficiente. Desconhecido nao retem o lote. Escreva uma nota ou desvio se precisar de mais detalhe.",
      devHint: "Obrigatorio se alguma checagem for N ou UA, ou se o lacre estiver Quebrado. N em Trailer lacrado significa um trailer LTL sem lacre e nao retem o lote sozinho. Esse lote vai para o registro HOLD e o FEFO e o Uso pulam ele.",
      time: "Hora", item: "Codigo do item", seal: "Lacre #", temp: "Temperatura F",
      tempNm: "Nao medida",
      tempNmHint: "Nao ha termometro no cais. Marque isto para salvar sem um numero. Uma leitura ainda e salva quando voce tem uma. 80 a 110 F so avisa e nao bloqueia o salvamento.",
      allergen: "Alergeno presente", deviation: "Acoes de desvio",
      algU: "Desconhecido",
      sealN: "N (LTL OK)", sealB: "Quebrado",
      sealHint: "Escolha N para um trailer LTL ou compartilhado que chegou sem lacre. Isso e normal e nao retem o lote. O numero do lacre e obrigatorio so quando o lacre e Y. Escolha Quebrado se um lacre era esperado e esta quebrado ou ausente. Quebrado retem o lote e exige acoes de desvio.",
      sealPick: " precisa de Y, N (LTL OK) ou Quebrado.",
      holdTitle: "WHSE_FORM_3.0 Registro HOLD",
      holdHint: "Liberar devolve o lote ao FEFO e ao Uso. Descartado, devolvido ao fornecedor e outro fecham a retencao e o lote continua indisponivel.",
      exportRecv: "Exportar registro de recebimento CSV", exportHold: "Exportar registro HOLD CSV",
      loading: "Carregando o registro HOLD...", emptyHold: "Ainda nao ha linhas no registro HOLD.",
      by: "Disposicao por", note: "Nota", saveDisp: "Salvar disposicao",
      pickDisp: "Escolha uma disposicao.", needBy: "Disposicao por e obrigatorio.",
      needNote: "Outro precisa de uma nota.",
      releaseAsk: "Liberar este lote para FEFO e Uso? A lista ainda tem N ou UA.",
      released: "Liberado. O lote volta a ficar disponivel.",
      closed: "Retencao fechada. O lote continua fora do FEFO e do Uso.",
      held: "EM HOLD",
      willHold: "Este salvamento coloca o lote EM HOLD.",
      stay: "As checagens passam. O lote continua em hold ate registrar uma liberacao no registro HOLD.",
      holdFail: "Recebimento salvo. O registro HOLD nao foi gravado.",
      loc: "Local", locSave: "Salvar local", locSaved: "Local salvo.", locFail: "O local nao foi salvo.",
      qaSign: "Assinatura da Qualidade", qaName: "Nome da Qualidade", qaNeed: "Digite o nome da Qualidade para assinar.",
      qaSaved: "Assinatura da Qualidade salva.", qaFail: "A assinatura da Qualidade nao foi salva.",
      filtAll: "Todos", filtSign: "Precisa de assinatura", filtAged: "Aberto > 14 dias", filtEmpty: "Nenhuma linha HOLD para este filtro.",
      dup: "Este item e lote ja tem uma linha de recebimento. Edite essa linha.",
      dateReq: "A data e obrigatoria.", timeReq: "A hora e obrigatoria.", recvReq: "Quem recebe e obrigatorio.",
      supReq: "Preciso de um fornecedor real antes de salvar este recebimento. Em branco e Unknown nao contam como fornecedor.", matReq: "A materia-prima e obrigatoria.",
      lotReq: "O lote e obrigatorio.", qtyReq: "O numero de caixas e obrigatorio.",
      ynReq: " precisa de Y ou N.", auReq: " precisa de A ou UA.",
      sealReq: "O lacre e obrigatorio quando o trailer esta lacrado.",
      tempReq: "Informe a temperatura F, ou marque Nao medida se nao ha termometro.",
      devReq: "As acoes de desvio sao obrigatorias quando uma checagem e N ou UA, ou quando o lacre esta Quebrado.",
      algReq: "Alergeno precisa de Y, N ou Desconhecido.",
      tempWarn: "Registrado {n} F. A faixa seca de recebimento no SOP e 80 a 110 F. A faixa seca de envio e 40 a 110 F. Este valor e salvo mesmo assim. Avise a Monica se essas faixas devem coincidir.",
      notSaved: "Nao salvo. Nada entra no registro de recebimento ate Registrar recebimento terminar.",
      editNotSaved: "Nao salvo. Salve as alteracoes para atualizar esta linha.",
      fileNotLogged: "Anexado, nao registrado:",
      stillNeed: "Ainda falta:",
      checksOpen: "Faltam respostas da lista.",
      recvFileNote: "Nao salvo. Este arquivo nao e um recibo salvo. Envie Receber com um fornecedor para gravar o registro. Uniformes e outras faturas de servico ficam na aba Services."
    }
  };

  var holds = [];
  var holdFilter = "all";
  var loaded = false;
  var loadedMode = "";
  var lastFetch = 0;
  var inflight = null;
  var revision = 0;
  var sb = null;

  function lang() {
    if (!doc) return "en";
    var es = doc.getElementById("lang-es");
    var pt = doc.getElementById("lang-pt");
    if (es && es.classList.contains("active")) return "es";
    if (pt && pt.classList.contains("active")) return "pt";
    return "en";
  }
  function tx(key) {
    var pack = I18N[lang()] || I18N.en;
    return pack[key] || I18N.en[key] || key;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function toast(m) {
    if (!doc) return;
    var t = doc.getElementById("toast");
    if (!t) return;
    t.textContent = m;
    t.classList.add("show");
    setTimeout(function () { t.classList.remove("show"); }, 4200);
  }
  function normLot(lot) {
    return String(lot || "").toUpperCase().replace(/\s+/g, "");
  }
  function isUuid(s) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(s || ""));
  }
  function checklistOf(r) {
    var c = r && r.checklist;
    if (!c) return {};
    if (typeof c === "string") {
      try { return JSON.parse(c) || {}; } catch (e) { return {}; }
    }
    return c;
  }
  function cloudMode() {
    try { return !!(root.DB && root.DB.mode === "cloud"); } catch (e) { return false; }
  }
  function client() {
    if (sb) return sb;
    if (!root.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return null;
    try { sb = root.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY); } catch (e) { sb = null; }
    return sb;
  }
  function readLocal() {
    try { return JSON.parse(root.localStorage.getItem(LS_HOLDS) || "[]"); } catch (e) { return []; }
  }
  function writeLocal(rows) {
    try { root.localStorage.setItem(LS_HOLDS, JSON.stringify(rows || [])); } catch (e) {}
  }
  function recvRows() {
    try { return (root.DB && root.DB.receivingLog) ? root.DB.receivingLog() : []; } catch (e) { return []; }
  }
  function checkValue(input, key) {
    return String(input && input[key] != null ? input[key] : "").trim().toUpperCase();
  }
  function tempNotMeasured(input) {
    if (!input) return false;
    if (input.temp_not_measured === true) return true;
    var flag = String(input.temp_not_measured == null ? "" : input.temp_not_measured).trim().toUpperCase();
    return flag === "1" || flag === "Y" || flag === "NM" || flag === "TRUE";
  }
  function allergenCode(input) {
    var alg = checkValue(input, "allergen");
    if (!alg) {
      var stored = String(checklistOf(input).allergen || "").toUpperCase();
      if (stored === "U" || stored === "UNKNOWN") alg = "U";
      else if (stored === "Y" || stored === "N") alg = stored;
    }
    if (!alg && input && input.allergen_flag === true) alg = "Y";
    if (!alg && input && input.allergen_flag === false) alg = "N";
    if (alg === "UNKNOWN") alg = "U";
    return alg;
  }
  function temperatureStored(input) {
    if (tempNotMeasured(input)) return null;
    var raw = String(input && input.temperature_f != null ? input.temperature_f : "").trim();
    if (raw === "") return null;
    var n = Number(raw);
    return isNaN(n) ? null : n;
  }
  function recordPatch(input) {
    input = input || {};
    var alg = allergenCode(input);
    var nm = tempNotMeasured(input);
    var temp = temperatureStored(input);
    return {
      temperature_f: nm ? null : temp,
      allergen_flag: alg === "Y" ? true : (alg === "N" ? false : null),
      checklist: {
        version: FORM_VERSION,
        received_time: String(input.received_time || ""),
        temp_warn: !nm && tempWarn(temp) ? "outside-80-110" : "",
        temp_not_measured: nm,
        allergen: alg === "U" ? "U" : alg
      }
    };
  }
  function failingChecks(input) {
    var out = [];
    CHECKS.forEach(function (c) {
      var v = checkValue(input, c.key);
      // N on Trailer Sealed is an unsealed LTL. That is acceptable and does not hold.
      // Broken (B) is a seal that was expected and is broken or missing.
      if (c.key === "chk_trailer_sealed") {
        if (v === "B") out.push({ key: c.key, label: c.label, value: "Broken" });
        return;
      }
      if (v === "N" || v === "UA") out.push({ key: c.key, label: c.label, value: v });
    });
    return out;
  }
  function reasonText(input) {
    var fails = failingChecks(input);
    var parts = [];
    if (fails.length) parts.push(fails.map(function (f) { return f.label + ": " + f.value; }).join("; "));
    var dev = String(input.deviation_actions || "").trim();
    if (dev) parts.push("Deviation: " + dev);
    return parts.join(". ");
  }
  function tempWarn(v) {
    if (v === "" || v == null) return "";
    var n = Number(v);
    if (isNaN(n)) return "";
    if (n >= 80 && n <= 110) return "";
    return tx("tempWarn").replace("{n}", String(n));
  }
  function supplierText(name) {
    return String(name == null ? "" : name).replace(/^\s+|\s+$/g, "");
  }
  function supplierBad(name) {
    var s = supplierText(name);
    return !s || s.toLowerCase() === "unknown";
  }
  function supplierProblem(name) {
    return supplierBad(name) ? tx("supReq") : "";
  }
  function pushSupplier(out, seen, name) {
    var s = supplierText(name);
    if (!s || s.toLowerCase() === "unknown") return;
    var key = s.toLowerCase();
    if (seen[key]) return;
    seen[key] = 1;
    out.push(s);
  }
  // Names already on the receive list, supplier POs, or earlier receipts.
  // A typed name that is not in this list is still allowed. Unknown is not offered.
  function supplierChoices(parts) {
    parts = parts || {};
    var out = [];
    var seen = {};
    (parts.listed || []).forEach(function (n) { pushSupplier(out, seen, n); });
    (parts.pos || []).forEach(function (p) { pushSupplier(out, seen, p && (p.supplier || p.name)); });
    (parts.receipts || []).forEach(function (r) { pushSupplier(out, seen, r && r.supplier); });
    (parts.suppliers || []).forEach(function (s) { pushSupplier(out, seen, s && (s.name || s.id)); });
    out.sort(function (a, b) { return a.toLowerCase().localeCompare(b.toLowerCase()); });
    return out;
  }
  function validate(input) {
    input = input || {};
    var errors = [];
    if (!String(input.recv_date || "").trim()) errors.push(tx("dateReq"));
    if (!String(input.received_time || "").trim()) errors.push(tx("timeReq"));
    if (!String(input.received_by || "").trim()) errors.push(tx("recvReq"));
    var supMsg = supplierProblem(input.supplier);
    if (supMsg) errors.push(supMsg);
    if (!String(input.contents || "").trim()) errors.push(tx("matReq"));
    if (!normLot(input.lot)) errors.push(tx("lotReq"));
    if (String(input.qty_received == null ? "" : input.qty_received).trim() === "" || isNaN(Number(input.qty_received))) errors.push(tx("qtyReq"));
    CHECKS.forEach(function (c) {
      var v = checkValue(input, c.key);
      if (c.kind === "YN" && v !== "Y" && v !== "N") errors.push(c.label + tx("ynReq"));
      if (c.kind === "SEAL" && v !== "Y" && v !== "N" && v !== "B") errors.push(c.label + tx("sealPick"));
      if (c.kind === "AU" && v !== "A" && v !== "UA") errors.push(c.label + tx("auReq"));
    });
    var alg = allergenCode(input);
    if (alg !== "Y" && alg !== "N" && alg !== "U") errors.push(tx("algReq"));
    if (checkValue(input, "chk_trailer_sealed") === "Y" && !String(input.seal_number || "").trim()) errors.push(tx("sealReq"));
    if (!tempNotMeasured(input)) {
      var rawTemp = String(input.temperature_f == null ? "" : input.temperature_f).trim();
      if (rawTemp === "" || isNaN(Number(rawTemp))) errors.push(tx("tempReq"));
    }
    if (failingChecks(input).length && !String(input.deviation_actions || "").trim()) errors.push(tx("devReq"));
    if (input.duplicate) errors.push(tx("dup") + (input.duplicate === true ? "" : " (" + input.duplicate + ")"));
    return errors;
  }
  var DRAFT_KEYS = ["supplier", "contents", "lot", "qty", "by"];
  var DRAFT_INPUT = { supplier: "rl-supplier", contents: "rl-contents", lot: "rl-lot", qty: "rl-qrec", by: "rl-by" };
  function draftGaps(input) {
    input = input || {};
    var gaps = [];
    if (supplierBad(input.supplier)) gaps.push("supplier");
    if (!String(input.contents || "").trim()) gaps.push("contents");
    if (!normLot(input.lot)) gaps.push("lot");
    var qty = input.qty_received;
    if (qty == null || String(qty).trim() === "" || isNaN(Number(qty))) gaps.push("qty");
    if (!String(input.received_by || "").trim()) gaps.push("by");
    return gaps;
  }
  function lotBlocked(list, lot) {
    var key = normLot(lot);
    if (!key) return null;
    var rows = list || [];
    for (var i = 0; i < rows.length; i++) {
      if (normLot(rows[i].lot) === key && BLOCK[rows[i].status]) return rows[i];
    }
    return null;
  }
  function csvCell(v) {
    var s = v == null ? "" : String(v);
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function dateTimeCell(r) {
    var day = String((r && r.recv_date) || "").slice(0, 10);
    var t = checklistOf(r).received_time || "";
    return t ? (day + " " + t) : day;
  }
  function allergenCell(r) {
    var stored = String(checklistOf(r).allergen || "").toUpperCase();
    if (stored === "U" || stored === "UNKNOWN") return "U";
    if (stored === "Y") return "Y";
    if (stored === "N") return "N";
    if (!r || r.allergen_flag == null || r.allergen_flag === "") return "";
    return r.allergen_flag ? "Y" : "N";
  }
  function tempCell(r) {
    if (checklistOf(r).temp_not_measured && (r.temperature_f == null || r.temperature_f === "")) return "NM";
    return r.temperature_f == null || r.temperature_f === "" ? "" : r.temperature_f;
  }
  function invoicePendingOn(v) {
    return v === true || v === "1" || v === "true" || v === "t" || v === "TRUE";
  }
  function invoicePendingCell(r) {
    return invoicePendingOn(r && r.invoice_pending) ? "Pending" : "";
  }
  function blankText(v) {
    return String(v == null ? "" : v).trim();
  }
  function resolveInvoicePending(rec, prev, op) {
    rec = rec || {};
    prev = prev || null;
    var po = blankText(rec.po_num);
    var transport = rec.transport_ref !== undefined ? blankText(rec.transport_ref) : blankText(prev && prev.transport_ref);
    var was = !!(prev && invoicePendingOn(prev.invoice_pending));
    var pending;
    if (po) pending = false;
    else if (was) pending = true;
    else pending = invoicePendingOn(rec.invoice_pending);
    var when = rec._when || new Date().toISOString();
    var who = blankText(op || rec._op || rec.operator || rec.received_by);
    var resolved = was && !pending && !!po;
    return {
      po_num: po,
      transport_ref: transport,
      invoice_pending: pending,
      resolution: resolved ? {
        who: who,
        when: when,
        old_invoice_pending: true,
        new_invoice_pending: false,
        old_po_num: blankText(prev && prev.po_num),
        new_po_num: po,
        transport_ref: transport
      } : null
    };
  }
  function trailVal(v) {
    if (v === true) return "true";
    if (v === false) return "false";
    if (v == null || String(v).trim() === "") return "(blank)";
    return String(v);
  }
  function invoiceTrail(oldRow, newRow, meta) {
    oldRow = oldRow || {};
    newRow = newRow || {};
    var keys = ["invoice_pending", "po_num", "transport_ref"];
    var bits = [];
    keys.forEach(function (k) {
      var has = Object.prototype.hasOwnProperty.call(oldRow, k) || Object.prototype.hasOwnProperty.call(newRow, k);
      if (!has) return;
      if (trailVal(oldRow[k]) === trailVal(newRow[k])) return;
      bits.push(k + " " + trailVal(oldRow[k]) + " -> " + trailVal(newRow[k]));
    });
    if (!bits.length) return "";
    var who = meta && (meta.user_email || meta.operator) || "";
    var when = meta && meta.changed_at ? String(meta.changed_at) : "";
    var head = [];
    if (who) head.push(who);
    if (when) head.push(when);
    var resolved = trailVal(oldRow.invoice_pending) === "true" && trailVal(newRow.invoice_pending) === "false" && trailVal(newRow.po_num) !== "(blank)";
    var label = resolved ? "Invoice pending resolved" : "Invoice fields";
    return label + (head.length ? " (" + head.join(", ") + ")" : "") + ": " + bits.join("; ");
  }
  function sealCell(r) {
    var v = String((r && r.chk_trailer_sealed) || "").trim().toUpperCase();
    if (v === "B") return "Broken";
    return (r && r.chk_trailer_sealed) || "";
  }
  function receivingCsv(rows) {
    var lines = [RECV_HEAD.map(csvCell).join(",")];
    (rows || []).forEach(function (r) {
      lines.push([
        dateTimeCell(r), r.received_by, r.supplier, r.contents, r.lot, r.qty_received,
        sealCell(r), r.seal_number, r.chk_trailer_clean, r.chk_coa_label,
        r.chk_approved_supplier, r.chk_carrier_sanitation, r.chk_material_condition,
        r.deviation_actions, tempCell(r),
        allergenCell(r), r.on_hold ? "Yes" : "No",
        r.po_num, r.transport_ref, invoicePendingCell(r)
      ].map(csvCell).join(","));
    });
    return lines.join("\r\n");
  }
  function dispPhrase(h) {
    var s = String((h && (h.disposition || h.status)) || "");
    if (!s || s === "held") return "";
    if (s === "released") return "Released";
    if (s === "destroyed") return "Thrown away";
    if (s === "returned_to_vendor") return "Returned to vendor";
    if (s === "other") return h.disposition_note ? ("Other: " + h.disposition_note) : "Other";
    return s;
  }
  function denverDay(s) {
    if (!s) return "";
    var d = new Date(s);
    if (isNaN(d.getTime())) return String(s).slice(0, 10);
    try {
      var fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" });
      return fmt.format(d);
    } catch (e) {
      return d.toISOString().slice(0, 10);
    }
  }
  function holdCsv(rows) {
    var lines = [HOLD_HEAD.map(csvCell).join(",")];
    (rows || []).forEach(function (h) {
      var closed = h.status && h.status !== "held";
      lines.push([
        denverDay(h.hold_at), h.held_by, h.item_name, h.lot, h.hold_qty,
        h.location || h._location || "",
        h.hold_reason, closed ? denverDay(h.disposition_at) : "", dispPhrase(h),
        h.qa_signoff_by ? (h.qa_signoff_by + (h.qa_signoff_at ? " " + h.qa_signoff_at : "")) : ""
      ].map(csvCell).join(","));
    });
    return lines.join("\r\n");
  }
  function download(name, text) {
    if (!doc) return;
    var blob = new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8" });
    var a = doc.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    doc.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); if (a.parentNode) a.parentNode.removeChild(a); }, 0);
  }
  function val(id) {
    var el = doc && doc.getElementById(id);
    return el ? String(el.value || "").trim() : "";
  }
  function radioVal(name) {
    if (!doc) return "";
    var el = doc.querySelector('input[name="' + name + '"]:checked');
    return el ? String(el.value || "") : "";
  }
  function nowTime() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return p(d.getHours()) + ":" + p(d.getMinutes());
  }
  function matchItem(code) {
    var q = String(code || "").trim().toLowerCase();
    if (!q || !root.DB || !root.DB.items) return null;
    var items = [];
    try { items = root.DB.items() || []; } catch (e) { items = []; }
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (String(it.code || "").toLowerCase() === q || String(it.id || "").toLowerCase() === q) return it;
    }
    return null;
  }
  function sameReceiptItem(a, b) {
    if (root.RECVMATCH && typeof root.RECVMATCH.sameDockItem === "function") return root.RECVMATCH.sameDockItem(a, b);
    var ia = String((a && a.item_id) || "").trim();
    var ib = String((b && b.item_id) || "").trim();
    if (ia && ib) return ia === ib;
    var ca = String((a && (a.contents || a.item_name)) || "").trim().toLowerCase();
    var cb = String((b && (b.contents || b.item_name)) || "").trim().toLowerCase();
    if (ca && cb) return ca === cb;
    return true;
  }
  function duplicateOf(lot, id, item) {
    var rows = recvRows();
    var hit = null;
    if (root.RECVMATCH && typeof root.RECVMATCH.dockLotClash === "function") {
      hit = root.RECVMATCH.dockLotClash(rows, lot, id, item || {});
    } else {
      var key = normLot(lot);
      if (!key) return "";
      for (var i = 0; i < rows.length; i++) {
        if (id && String(rows[i].id) === String(id)) continue;
        if (normLot(rows[i].lot) !== key) continue;
        if (!sameReceiptItem(rows[i], item || {})) continue;
        hit = rows[i];
        break;
      }
    }
    if (!hit) return "";
    return String(hit.recv_date || "").slice(0, 10) + (hit.supplier ? " " + hit.supplier : "");
  }
  function openHoldFor(id, lot, item) {
    var key = normLot(lot);
    var self = item || {};
    for (var i = 0; i < holds.length; i++) {
      var h = holds[i];
      if (h.status !== "held") continue;
      if (id && h.receiving_log_id && String(h.receiving_log_id) === String(id)) return h;
      if (id && h.receiving_log_id && String(h.receiving_log_id) !== String(id)) continue;
      if (!(key && normLot(h.lot) === key)) continue;
      if ((h.item_id || h.item_name) && !sameReceiptItem({ item_id: h.item_id, contents: h.item_name }, self)) continue;
      if (!h.item_id && !h.item_name && (self.item_id || self.contents)) continue;
      return h;
    }
    return null;
  }
  function rowStillFails(id) {
    var rows = recvRows();
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].id) !== String(id)) continue;
      return failingChecks(rows[i]).length > 0;
    }
    return false;
  }
  function radios(name, opts, cur) {
    cur = String(cur || "").toUpperCase();
    return opts.map(function (o) {
      var value = typeof o === "string" ? o : o.value;
      var label = typeof o === "string" ? o : o.label;
      value = String(value || "");
      return '<label class="rsop-choice"><input type="radio" name="' + name + '" value="' + esc(value) + '"' + (cur === value.toUpperCase() ? " checked" : "") + "> " + esc(label) + "</label>";
    }).join("");
  }
  function fieldsHtml(ed) {
    ed = ed || {};
    var c = checklistOf(ed);
    var time = c.received_time || nowTime();
    var alg = allergenCode(ed);
    var nm = tempNotMeasured(c) || tempNotMeasured(ed);
    var warn = nm ? "" : tempWarn(ed.temperature_f);
    var fails = failingChecks(ed);
    var boxes = CHECKS.map(function (chk) {
      var opts = chk.kind === "SEAL"
        ? [{ value: "Y", label: "Y" }, { value: "N", label: tx("sealN") }, { value: "B", label: tx("sealB") }]
        : (chk.kind === "YN" ? ["Y", "N"] : ["A", "UA"]);
      var hint = "";
      if (chk.hint === "supplier") hint = '<p class="rsop-sub">' + esc(tx("supplierHint")) + "</p>";
      if (chk.hint === "seal") hint = '<p class="rsop-sub">' + esc(tx("sealHint")) + "</p>";
      var idAttr = chk.key === "chk_trailer_sealed" ? ' id="rsop-seal-fs"' : "";
      return "<fieldset" + idAttr + "><legend>" + esc(chk.label) + "</legend>" + radios("rsop_" + chk.key, opts, ed[chk.key]) + hint + "</fieldset>";
    }).join("");
    kick();
    return '<div id="rsop-box">' +
      "<h3 class=\"sub2\">" + esc(tx("title")) + "</h3>" +
      '<p class="rsop-paper">' + esc(tx("paper")) + "</p>" +
      '<p class="hint">' + esc(tx("oneLot")) + "</p>" +
      '<div class="row"><div><label>' + esc(tx("time")) + '</label><input id="rsop-time" type="time" value="' + esc(time) + '"></div>' +
      '<div><label>' + esc(tx("item")) + '</label><input id="rsop-item" list="dl-items" autocomplete="off" value="' + esc(ed.item_id || "") + '"></div>' +
      '<div><label>' + esc(tx("seal")) + '</label><input id="rsop-seal" autocomplete="off" value="' + esc(ed.seal_number || "") + '"></div>' +
      '<div><label>' + esc(tx("temp")) + '</label><input id="rsop-temp" type="number" step="0.1" inputmode="decimal" value="' + esc(nm || ed.temperature_f == null ? "" : ed.temperature_f) + '"' + (nm ? " disabled" : "") + ">" +
      '<label class="rsop-choice"><input type="checkbox" id="rsop-temp-nm"' + (nm ? " checked" : "") + "> " + esc(tx("tempNm")) + "</label>" +
      '<p class="rsop-sub">' + esc(tx("tempNmHint")) + "</p></div></div>" +
      '<p id="rsop-temp-warn" class="rsop-warn"' + (warn ? "" : " hidden") + ">" + esc(warn) + "</p>" +
      '<div id="rsop-checks">' + boxes +
      "<fieldset><legend>" + esc(tx("allergen")) + "</legend>" + radios("rsop_allergen", [{ value: "Y", label: "Y" }, { value: "N", label: "N" }, { value: "U", label: tx("algU") }], alg) +
      '<p class="rsop-sub">' + esc(tx("allergenHint")) + "</p></fieldset></div>" +
      "<div><label>" + esc(tx("deviation")) + '</label><textarea id="rsop-dev">' + esc(ed.deviation_actions || "") + "</textarea>" +
      '<p class="hint">' + esc(tx("devHint")) + "</p></div>" +
      '<p id="rsop-preview" class="rsop-hold"' + (fails.length ? "" : " hidden") + ">" + esc(fails.length ? (tx("held") + ". " + reasonText(ed)) : "") + "</p>" +
      '<p id="rsop-err" class="rsop-warn" hidden></p></div>';
  }
  function toolsHtml() {
    return '<p class="rsop-tools"><button type="button" class="ghost" data-rsop="export-recv">' + esc(tx("exportRecv")) +
      '</button> <button type="button" class="ghost" data-rsop="export-hold">' + esc(tx("exportHold")) + "</button></p>";
  }
  function stockOriginHold(h) {
    if (!h) return false;
    if (h._stock) return true;
    var reason = String(h.hold_reason || "");
    return reason.indexOf("Not a receipt") >= 0 || reason.indexOf("Sync backfill") >= 0 || reason.indexOf("Inventory sync placed") >= 0;
  }
  function stockOriginLocation(h) {
    if (h && h._location) return String(h._location).toUpperCase();
    var reason = String(h && h.hold_reason || "");
    if (reason.indexOf("QA-HOLD") >= 0) return "QA-HOLD";
    if (reason.indexOf("QUARANTINE") >= 0) return "QUARANTINE";
    return "";
  }
  var QUALITY_RELEASE = {
    "brittney.christensen@smackinsnacks.com": 1,
    "monica.smith@smackinsnacks.com": 1,
    "troy.dircks@smackinsnacks.com": 1
  };
  function qualityReleaseUser(email) {
    return !!QUALITY_RELEASE[String(email || "").trim().toLowerCase()];
  }
  function qualityActor() {
    var email = "";
    try { email = root.SMK_USER_EMAIL || ""; } catch (e) { email = ""; }
    email = String(email || "").trim().toLowerCase();
    return qualityReleaseUser(email) ? email : "";
  }
  function dispositionByValue(h) {
    var actor = qualityActor();
    if (actor) return actor;
    var who = String(h && h.held_by || "");
    if (/sync backfill|inventory sync|stock hold/i.test(who)) return "";
    return who;
  }
  function holdCoversStock(h, row) {
    if (!h || h.status !== "held" || !row) return false;
    if (normLot(h.lot) !== normLot(row.lot)) return false;
    if (h.item_id && row.item_id && String(h.item_id) !== String(row.item_id)) return false;
    if (!h.item_id) return false;
    return true;
  }
  function stockHoldRows(stock, items, openHolds, opts) {
    opts = opts || {};
    var byId = {};
    (items || []).forEach(function (it) {
      if (!it) return;
      if (it.id) byId[it.id] = it;
      if (it.code) byId[it.code] = it;
    });
    var out = [];
    (stock || []).forEach(function (r) {
      if (!r) return;
      var loc = String(r.location || "").toUpperCase();
      if (loc !== "QUARANTINE" && loc !== "QA-HOLD") return;
      if (!(Number(r.qty) > 0)) return;
      var covered = (openHolds || []).some(function (h) { return holdCoversStock(h, r); });
      if (opts.onlyMissing && covered) return;
      var it = byId[r.item_id];
      var match = null;
      (openHolds || []).forEach(function (h) { if (!match && holdCoversStock(h, r)) match = h; });
      out.push({
        id: match && match.id ? match.id : ("stk:" + String(r.item_id || "") + ":" + normLot(r.lot) + ":" + loc),
        hold_at: (match && match.hold_at) || r.updated_at || "",
        held_by: (match && match.held_by) || "",
        item_id: r.item_id,
        item_name: it ? (it.name || it.id) : (r.item_id || ""),
        lot: r.lot || "",
        hold_qty: Number(r.qty),
        hold_reason: (match && match.hold_reason) || ("Stock is in " + loc + ". Not a receipt."),
        receiving_log_id: match ? match.receiving_log_id : null,
        status: "held",
        location: (match && match.location) || "",
        _stock: !match,
        _location: loc,
        holdId: match && match.id ? match.id : "",
        expires_on: r.expires_on || ""
      });
    });
    return out;
  }
  function dbStock() {
    var D = root.DB;
    if (!D || !D.stock || !D.items) return { stock: [], items: [] };
    try { return { stock: D.stock() || [], items: D.items() || [] }; }
    catch (e) { return { stock: [], items: [] }; }
  }
  function visibleHolds() {
    var pack = dbStock();
    var extra = stockHoldRows(pack.stock, pack.items, holds.filter(function (h) { return h.status === "held"; }), { onlyMissing: true });
    return holds.concat(extra);
  }
  function holdOpenDays(h) {
    var t = new Date(h && h.hold_at || "").getTime();
    if (!t || isNaN(t)) return 0;
    return (Date.now() - t) / 86400000;
  }
  function holdFiltered(rows) {
    if (holdFilter === "signoff") {
      return rows.filter(function (h) { return h.status && h.status !== "held" && !h.qa_signoff_at; });
    }
    if (holdFilter === "aged") {
      return rows.filter(function (h) { return h.status === "held" && holdOpenDays(h) > 14; });
    }
    return rows;
  }
  function locCell(h) {
    var shown = h.location || h._location || "";
    if (h.status !== "held") return esc(shown);
    return '<div class="rsop-actions"><input id="rsop-loc-' + esc(h.id) + '" list="rsop-zones" value="' + esc(shown) + '" autocomplete="off">' +
      '<button type="button" class="primary sm" data-rsop="loc" data-id="' + esc(h.id) + '">' + esc(tx("locSave")) + "</button></div>";
  }
  function signCell(h) {
    if (!h.status || h.status === "held") return "";
    if (h.qa_signoff_at) {
      return esc(h.qa_signoff_by || "") + '<div class="muted sm">' + esc(String(h.qa_signoff_at).replace("T", " ").replace(/\.\d+.*$/, "")) + "</div>";
    }
    return '<div class="rsop-actions"><input id="rsop-qa-' + esc(h.id) + '" placeholder="' + esc(tx("qaName")) + '" autocomplete="off">' +
      '<button type="button" class="primary sm" data-rsop="signoff" data-id="' + esc(h.id) + '">' + esc(tx("qaSign")) + "</button></div>";
  }
  function holdInner() {
    if (!loaded) return '<p class="hint">' + esc(tx("loading")) + "</p>";
    var shown = visibleHolds();
    var chips = '<div class="rsop-filters">' +
      [["all", "filtAll"], ["signoff", "filtSign"], ["aged", "filtAged"]].map(function (pair) {
        return '<button type="button" class="' + (holdFilter === pair[0] ? "on" : "") + '" data-rsop="filt" data-f="' + pair[0] + '">' + esc(tx(pair[1])) + "</button>";
      }).join("") + "</div>";
    if (!shown.length) return chips + '<p class="muted">' + esc(tx("emptyHold")) + "</p>";
    var rows = holdFiltered(shown).slice().sort(function (a, b) {
      var ah = a.status === "held" ? 0 : 1;
      var bh = b.status === "held" ? 0 : 1;
      if (ah !== bh) return ah - bh;
      return String(b.hold_at || "").localeCompare(String(a.hold_at || ""));
    });
    if (!rows.length) return chips + '<p class="muted">' + esc(tx("filtEmpty")) + "</p>";
    var heads = ["Date", "Warehouse Personnel", "Product, Ingredient, or Packaging Affected", "Lot #", "Quantity", tx("loc"), "Reason for Hold", "Disposition Date", "Disposition", tx("qaSign")];
    var body = rows.map(function (h) {
      var open = h.status === "held";
      var disp = open
        ? '<div class="rsop-actions"><select id="rsop-disp-' + esc(h.id) + '">' +
          '<option value="">' + esc(tx("pickDisp")) + "</option>" +
          '<option value="released">Released</option>' +
          '<option value="destroyed">Thrown away</option>' +
          '<option value="returned_to_vendor">Returned to vendor</option>' +
          '<option value="other">Other</option></select>' +
          '<input id="rsop-note-' + esc(h.id) + '" placeholder="' + esc(tx("note")) + '">' +
          '<input id="rsop-by-' + esc(h.id) + '" placeholder="' + esc(tx("by")) + '" value="' + esc(dispositionByValue(h)) + '">' +
          '<button type="button" class="primary sm" data-rsop="dispose" data-id="' + esc(h.id) + '">' + esc(tx("saveDisp")) + "</button></div>"
        : esc(dispPhrase(h)) + (h.disposition_by ? '<div class="muted sm">' + esc(h.disposition_by) + "</div>" : "");
      return "<tr><td>" + esc(denverDay(h.hold_at)) + "</td><td>" + esc(h.held_by || "") + "</td><td>" + esc(h.item_name || "") +
        "</td><td><b>" + esc(h.lot || "") + "</b></td><td class=\"right\">" + esc(h.hold_qty == null ? "" : h.hold_qty) +
        "</td><td>" + locCell(h) + "</td><td>" + esc(h.hold_reason || "") + "</td><td>" + esc(open ? "" : denverDay(h.disposition_at)) +
        "</td><td>" + disp + "</td><td>" + signCell(h) + "</td></tr>";
    }).join("");
    var zones = '<datalist id="rsop-zones">' + HOLD_ZONES.map(function (z) { return '<option value="' + esc(z) + '"></option>'; }).join("") + "</datalist>";
    return chips + zones + '<div class="rsop-scroll"><table><thead><tr>' +
      heads.map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("") +
      "</tr></thead><tbody>" + body + "</tbody></table></div>";
  }
  function holdHtml() {
    kick();
    return '<div class="card" id="rsop-holdcard"><h2 class="sub2">' + esc(tx("holdTitle")) + "</h2>" +
      '<p class="hint">' + esc(tx("holdHint")) + '</p><div id="rsop-holdbox">' + holdInner() + "</div></div>";
  }
  function paintHolds(force) {
    if (!doc) return;
    var box = doc.getElementById("rsop-holdbox");
    if (!box) return;
    var ae = doc.activeElement;
    if (!force && ae && box.contains(ae)) return;
    box.innerHTML = holdInner();
  }
  function showError(msg) {
    if (!doc) return;
    var el = doc.getElementById("rsop-err");
    if (!el) return;
    el.textContent = msg || "";
    el.hidden = !msg;
    if (msg && el.scrollIntoView) { try { el.scrollIntoView({ block: "nearest" }); } catch (e) {} }
  }
  function readInput(base) {
    base = base || {};
    var input = {
      recv_date: base.recv_date || "",
      supplier: base.supplier || "",
      received_by: base.received_by || "",
      contents: base.contents || "",
      lot: base.lot || "",
      qty_received: base.qty_received,
      received_time: val("rsop-time"),
      seal_number: val("rsop-seal"),
      temperature_f: val("rsop-temp"),
      temp_not_measured: !!(doc && doc.getElementById("rsop-temp-nm") && doc.getElementById("rsop-temp-nm").checked),
      deviation_actions: val("rsop-dev"),
      allergen: radioVal("rsop_allergen"),
      item_code: val("rsop-item")
    };
    CHECKS.forEach(function (c) { input[c.key] = radioVal("rsop_" + c.key); });
    return input;
  }
  function prepare(base, opts) {
    opts = opts || {};
    if (!doc || !doc.getElementById("rsop-box")) return { ok: true, rec: base };
    var input = readInput(base);
    var whoItem = { item_id: input.item_code || (base && base.item_id) || "", contents: input.contents };
    var dup = duplicateOf(input.lot, opts.id, whoItem);
    if (dup) input.duplicate = dup;
    var errors = validate(input);
    if (errors.length) return { ok: false, msg: errors[0] };
    var it = matchItem(input.item_code);
    var fails = failingChecks(input);
    var open = openHoldFor(opts.id, input.lot, whoItem);
    var patch = recordPatch(input);
    var rec = Object.assign({}, base, {
      item_id: it ? (it.id || it.code || input.item_code) : (input.item_code || null),
      seal_number: input.seal_number,
      temperature_f: patch.temperature_f,
      allergen_flag: patch.allergen_flag,
      deviation_actions: input.deviation_actions,
      on_hold: fails.length > 0 || !!open,
      checklist: patch.checklist
    });
    CHECKS.forEach(function (c) { rec[c.key] = input[c.key]; });
    if (fails.length && (!rec.condition || rec.condition === "Good")) rec.condition = "Hold";
    if (it && !rec.contents) rec.contents = it.name || rec.contents;
    showError("");
    return { ok: true, rec: rec, held: fails.length > 0, open: open, warn: tempWarn(input.temperature_f) };
  }
  function pokeHoldFlag(id, lot, onHold) {
    // A shared trailer lot must not flip the other item. Only this receipt id changes.
    if (!id) return;
    recvRows().forEach(function (row) {
      if (String(row.id) === String(id)) row.on_hold = !!onHold;
    });
    if (!doc) return;
    var trs = doc.querySelectorAll("#rlBody tr");
    for (var t = 0; t < trs.length; t++) {
      if ((trs[t].getAttribute("data-recv") || "") !== String(id)) continue;
      var flag = trs[t].querySelector(".rsop-holdflag");
      if (onHold && !flag) {
        var lotCell = trs[t].children[6];
        if (lotCell) lotCell.insertAdjacentHTML("beforeend", ' <span class="pill out rsop-holdflag">HOLD</span>');
      }
      if (!onHold && flag && flag.parentNode) flag.parentNode.removeChild(flag);
    }
  }
  async function writeOnHold(id, onHold) {
    if (!id) return;
    if (!cloudMode()) {
      pokeHoldFlag(id, "", onHold);
      var row = null;
      recvRows().forEach(function (r) { if (String(r.id) === String(id)) row = r; });
      if (row) row.on_hold = !!onHold;
      if (row && root.DB && root.DB.updateReceivingLog) await root.DB.updateReceivingLog(id, row, null, row.received_by || "");
      return;
    }
    var c = client();
    if (!c) return;
    var r = await c.from("receiving_log").update({ on_hold: !!onHold }).eq("id", id);
    if (r && r.error) throw new Error(r.error.message || "on_hold");
    pokeHoldFlag(id, "", onHold);
  }
  async function insertHold(rec, id, op) {
    var row = {
      hold_at: new Date().toISOString(),
      held_by: rec.received_by || op || "",
      item_id: rec.item_id || null,
      item_name: rec.contents || "",
      lot: String(rec.lot || "").trim(),
      hold_qty: rec.qty_received === "" || rec.qty_received == null ? null : Number(rec.qty_received),
      hold_reason: reasonText(rec),
      receiving_log_id: isUuid(id) ? id : null,
      status: "held"
    };
    if (!cloudMode()) {
      row.id = "HLD-" + Date.now().toString(36);
      holds.unshift(row);
      writeLocal(holds);
      revision++;
      return row;
    }
    var c = client();
    if (!c) throw new Error("no database");
    var ins = await c.from("hold_log").insert(row).select("*");
    if (ins.error) throw new Error(ins.error.message || "hold_log");
    var saved = (ins.data && ins.data[0]) || row;
    holds.unshift(saved);
    revision++;
    return saved;
  }
  async function updateOpenHold(h, rec) {
    var patch = {
      hold_reason: reasonText(rec),
      hold_qty: rec.qty_received === "" || rec.qty_received == null ? null : Number(rec.qty_received),
      item_id: rec.item_id || null,
      item_name: rec.contents || "",
      lot: String(rec.lot || "").trim()
    };
    if (!cloudMode()) {
      Object.assign(h, patch);
      writeLocal(holds);
      revision++;
      return;
    }
    var c = client();
    if (!c) throw new Error("no database");
    var upd = await c.from("hold_log").update(patch).eq("id", h.id).select("*");
    if (upd.error) throw new Error(upd.error.message || "hold_log");
    if (upd.data && upd.data[0]) Object.assign(h, upd.data[0]);
    else Object.assign(h, patch);
    revision++;
  }
  async function afterSave(info) {
    info = info || {};
    var rec = info.rec || {};
    var id = info.id;
    var fails = failingChecks(rec);
    var open = openHoldFor(id, rec.lot, { item_id: rec.item_id, contents: rec.contents });
    if (!fails.length) {
      if (open) return { ok: true, held: true, note: tx("stay") };
      return { ok: true, held: false, note: tempWarn(rec.temperature_f) };
    }
    if (open) await updateOpenHold(open, rec);
    else await insertHold(rec, id, info.op);
    paintHolds();
    var note = tempWarn(rec.temperature_f);
    return { ok: true, held: true, note: note };
  }
  function lotHeld(lot) {
    var hit = lotBlocked(holds, lot);
    if (hit) return hit;
    var key = normLot(lot);
    if (!key) return null;
    var rows = recvRows();
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].on_hold && normLot(rows[i].lot) === key) {
        return { lot: rows[i].lot, status: "held", hold_reason: rows[i].deviation_actions || "Receiving checklist hold", receiving_log_id: rows[i].id };
      }
    }
    return null;
  }
  function holdMessage(lot) {
    var hit = lotHeld(lot);
    if (!hit) return "";
    var why = hit.hold_reason || "";
    return normLot(lot) + " ON HOLD" + (why ? " (" + why + ")" : "");
  }
  function openHolds() {
    return holds.filter(function (h) { return !!BLOCK[h.status]; });
  }
  function exportRecv() { download("WHSE_FORM_1.0_Receiving_Log.csv", receivingCsv(recvRows())); }
  function exportHold() { download("WHSE_FORM_3.0_HOLD_Log.csv", holdCsv(visibleHolds())); }
  function itemForHold(h) {
    var D = root.DB;
    if (!D || !D.items || !h) return null;
    var list = [];
    try { list = D.items() || []; } catch (e) { list = []; }
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === h.item_id || list[i].code === h.item_id) return list[i];
    }
    return null;
  }
  function expiresForHold(h) {
    if (h && h.expires_on) return h.expires_on;
    var D = root.DB;
    if (!D || !D.stock || !h) return "";
    var key = normLot(h.lot);
    var rows = [];
    try { rows = D.stock() || []; } catch (e) { rows = []; }
    var found = "";
    rows.forEach(function (r) {
      if (found || !r) return;
      if (h.item_id && r.item_id !== h.item_id) return;
      if (normLot(r.lot) !== key) return;
      if (r.expires_on) found = r.expires_on;
    });
    return found;
  }
  function findShownHold(id) {
    var shown = visibleHolds();
    for (var i = 0; i < shown.length; i++) if (String(shown[i].id) === String(id)) return shown[i];
    return null;
  }
  async function readHold(id) {
    var c = client();
    var cfgNow = root.SMACKIN_CONFIG || {};
    if (!c || !cfgNow.SUPABASE_URL || !id) return null;
    var token = cfgNow.SUPABASE_ANON_KEY;
    try {
      var sess = await c.auth.getSession();
      if (sess && sess.data && sess.data.session && sess.data.session.access_token) token = sess.data.session.access_token;
    } catch (e) {}
    var url = cfgNow.SUPABASE_URL + "/rest/v1/hold_log?id=eq." + encodeURIComponent(id) + "&select=id,location,qa_signoff_by,qa_signoff_at,status,disposition";
    var res = await fetch(url, {
      cache: "no-store",
      headers: { apikey: cfgNow.SUPABASE_ANON_KEY, Authorization: "Bearer " + token, Accept: "application/json" }
    });
    if (!res.ok) return null;
    var data = await res.json();
    return data && data[0] ? data[0] : null;
  }
  function applyHold(id, patch, saved) {
    var h = null;
    for (var i = 0; i < holds.length; i++) if (String(holds[i].id) === String(id)) h = holds[i];
    if (h) Object.assign(h, saved || patch);
    return h;
  }
  async function saveHoldLocation(id) {
    var h = findShownHold(id);
    if (!h || h.status !== "held") return;
    var loc = val("rsop-loc-" + id);
    if (h._stock || String(id).indexOf("stk:") === 0) {
      var created = {
        hold_at: h.hold_at || new Date().toISOString(),
        held_by: h.held_by || "",
        item_id: h.item_id || null,
        item_name: h.item_name || "",
        lot: String(h.lot || "").trim(),
        hold_qty: h.hold_qty == null ? null : Number(h.hold_qty),
        hold_reason: h.hold_reason || "",
        receiving_log_id: null,
        status: "held",
        location: loc || null
      };
      if (!cloudMode()) {
        created.id = "HLD-" + Date.now().toString(36);
        holds.unshift(created);
        writeLocal(holds);
        revision++;
        paintHolds(true);
        toast(tx("locSaved"));
        return;
      }
      var c0 = client();
      if (!c0) return toast(tx("locFail"));
      var ins = await c0.from("hold_log").insert(created).select("id");
      if (ins.error) return toast(ins.error.message || tx("locFail"));
      var newId = ins.data && ins.data[0] && ins.data[0].id;
      var back0 = await readHold(newId);
      if (!back0 || String(back0.location || "") !== String(loc || "")) return toast(tx("locFail"));
      holds.unshift(back0);
      revision++;
      paintHolds(true);
      toast(tx("locSaved"));
      return;
    }
    if (!cloudMode()) {
      h.location = loc || null;
      writeLocal(holds);
      revision++;
      paintHolds(true);
      toast(tx("locSaved"));
      return;
    }
    var c = client();
    if (!c) return toast(tx("locFail"));
    var upd = await c.from("hold_log").update({ location: loc || null }).eq("id", id).select("id");
    if (upd.error) return toast(upd.error.message || tx("locFail"));
    var back = await readHold(id);
    if (!back || String(back.location || "") !== String(loc || "")) return toast(tx("locFail"));
    applyHold(id, null, back);
    revision++;
    paintHolds(true);
    toast(tx("locSaved"));
  }
  async function signHold(id) {
    var h = findShownHold(id);
    if (!h || h.status === "held") return;
    var name = val("rsop-qa-" + id);
    if (!name) return toast(tx("qaNeed"));
    var when = new Date().toISOString();
    var patch = { qa_signoff_by: name, qa_signoff_at: when };
    if (!cloudMode()) {
      Object.assign(h, patch);
      writeLocal(holds);
      revision++;
      paintHolds(true);
      toast(tx("qaSaved"));
      return;
    }
    var c = client();
    if (!c) return toast(tx("qaFail"));
    var upd = await c.from("hold_log").update(patch).eq("id", id).select("id");
    if (upd.error) return toast(upd.error.message || tx("qaFail"));
    var back = await readHold(id);
    if (!back || String(back.qa_signoff_by || "") !== name || !back.qa_signoff_at) return toast(tx("qaFail"));
    applyHold(id, null, back);
    revision++;
    paintHolds(true);
    toast(tx("qaSaved"));
  }
  async function doDispose(id) {
    var shown = visibleHolds();
    var h = null;
    for (var i = 0; i < shown.length; i++) if (String(shown[i].id) === String(id)) h = shown[i];
    if (!h || h.status !== "held") return;
    var disp = val("rsop-disp-" + id);
    var note = val("rsop-note-" + id);
    var who = val("rsop-by-" + id);
    if (!disp) return toast(tx("pickDisp"));
    if (!who) who = qualityActor();
    if (!who) return toast(tx("needBy"));
    if (disp === "other" && !note) return toast(tx("needNote"));
    if (disp === "released" && root.RAW_EXP && typeof root.RAW_EXP.confirmRelease === "function") {
      if (!root.RAW_EXP.confirmRelease(itemForHold(h), [{ lot: h.lot, expires_on: expiresForHold(h) }])) return;
    }
    if (disp === "released" && rowStillFails(h.receiving_log_id) && !root.confirm(tx("releaseAsk"))) return;
    if (h._stock && root.DB && typeof root.DB.settleStockHold === "function") {
      var settled = await root.DB.settleStockHold({
        itemId: h.item_id,
        itemName: h.item_name,
        lot: h.lot,
        qty: h.hold_qty,
        location: h._location,
        by: who,
        note: note,
        disposition: disp,
        reason: h.hold_reason
      });
      if (!settled || settled.ok === false) return toast((settled && settled.msg) || tx("holdFail"));
      if (settled.row) holds.unshift(settled.row);
      revision++;
      paintHolds(true);
      try { await ensureLoaded(true); } catch (e) {}
      toast(disp === "released" ? tx("released") : tx("closed"));
      return;
    }
    var patch = {
      status: disp,
      disposition: disp,
      disposition_at: new Date().toISOString(),
      disposition_note: note,
      disposition_by: who
    };
    if (!cloudMode()) Object.assign(h, patch);
    else {
      var c = client();
      if (!c) return toast(tx("holdFail"));
      var upd = await c.from("hold_log").update(patch).eq("id", id).select("*");
      if (upd.error) return toast(upd.error.message || tx("holdFail"));
      if (upd.data && upd.data[0]) Object.assign(h, upd.data[0]);
      else Object.assign(h, patch);
    }
    if (!cloudMode()) writeLocal(holds);
    revision++;
    var still = lotBlocked(holds, h.lot);
    if (h.receiving_log_id) {
      try { await writeOnHold(h.receiving_log_id, !!still); } catch (e) { toast(String(e && e.message || e)); }
    }
    pokeHoldFlag(h.receiving_log_id, h.lot, !!still);
    paintHolds(true);
    if (disp === "released" && root.RAW_COA && typeof root.RAW_COA.afterHoldLogReleased === "function") {
      try {
        await root.RAW_COA.afterHoldLogReleased({
          id: h.receiving_log_id,
          lot: h.lot,
          itemId: h.item_id,
          by: who,
          note: note,
          reason: h.hold_reason
        });
      } catch (e) { toast(String(e && e.message || e)); }
    }
    if (disp === "released" && stockOriginHold(h) && root.DB && typeof root.DB.releaseHeldQty === "function") {
      try {
        await root.DB.releaseHeldQty({
          itemId: h.item_id,
          lot: h.lot,
          location: stockOriginLocation(h),
          by: who
        });
      } catch (e) { toast(String(e && e.message || e)); }
    }
    toast(disp === "released" && !still ? tx("released") : tx("closed"));
  }
  function noteExternalHold(row) {
    if (!row) return;
    for (var i = 0; i < holds.length; i++) {
      if (row.id && String(holds[i].id) === String(row.id)) return;
    }
    holds.unshift(row);
    revision++;
    if (!cloudMode()) writeLocal(holds);
    paintHolds();
  }
  function noteExternalRelease(recvId, lot) {
    var key = normLot(lot);
    holds.forEach(function (h) {
      if (h.status !== "held") return;
      var sameReceipt = recvId && String(h.receiving_log_id || "") === String(recvId);
      var sameCoa = key && normLot(h.lot) === key && String(h.hold_reason || "").indexOf("COA not received at the dock") === 0;
      if (!sameReceipt && !sameCoa) return;
      h.status = "released";
      h.disposition = "released";
      h.disposition_note = h.disposition_note || "Quality released";
      h.disposition_at = h.disposition_at || new Date().toISOString();
    });
    revision++;
    if (!cloudMode()) writeLocal(holds);
    paintHolds(true);
  }
  function paintPreview() {
    if (!doc || !doc.getElementById("rsop-box")) return;
    var input = readInput({});
    var el = doc.getElementById("rsop-preview");
    var fails = failingChecks(input);
    if (el) {
      el.hidden = !fails.length;
      el.textContent = fails.length ? (tx("willHold") + " " + reasonText(input)) : "";
    }
    var warn = doc.getElementById("rsop-temp-warn");
    if (warn && doc.activeElement && doc.activeElement.id === "rsop-temp") {
      var w = tempWarn(input.temperature_f);
      warn.hidden = !w;
      warn.textContent = w;
    }
  }
  function ensureLoaded(force) {
    var mode = cloudMode() ? "cloud" : "local";
    if (loadedMode && loadedMode !== mode) force = true;
    if (inflight) return inflight.then(function () { return revision; });
    if (!force && loaded && (Date.now() - lastFetch) < 15000) return Promise.resolve(revision);
    inflight = (mode === "cloud" ? fetchCloud() : Promise.resolve(readLocal())).then(function (rows) {
      holds = rows || [];
      loaded = true;
      loadedMode = mode;
      lastFetch = Date.now();
      revision++;
      if (mode !== "cloud") writeLocal(holds);
      paintHolds();
      return revision;
    }).catch(function () {
      loaded = true;
      loadedMode = mode;
      lastFetch = Date.now();
      paintHolds();
      return revision;
    }).then(function (rev) { inflight = null; return rev; });
    return inflight;
  }
  function fetchCloud() {
    var c = client();
    if (!c) return Promise.resolve([]);
    return c.from("hold_log").select("*").order("hold_at", { ascending: false }).limit(2000).then(function (r) {
      if (r.error) throw new Error(r.error.message || "hold_log");
      return r.data || [];
    });
  }
  function kick() { ensureLoaded(false); }
  var drafting = false;
  function formValue(id) {
    if (!doc) return "";
    var el = doc.getElementById(id);
    return el ? el.value : "";
  }
  function fieldLabel(id) {
    if (!doc) return "";
    var el = doc.getElementById(id);
    var wrap = el && el.parentNode;
    var lab = wrap && wrap.querySelector ? wrap.querySelector("label") : null;
    if (!lab) return "";
    return String(lab.textContent || "").replace(/\(opt\.\)/ig, "").replace(/\s+/g, " ").trim();
  }
  function checklistOpen() {
    if (!doc) return false;
    var box = doc.getElementById("rsop-checks");
    if (!box) return false;
    var sets = box.querySelectorAll("fieldset");
    var i, r, radios, picked;
    for (i = 0; i < sets.length; i++) {
      radios = sets[i].querySelectorAll("input[type=radio]");
      if (!radios.length) continue;
      picked = false;
      for (r = 0; r < radios.length; r++) if (radios[r].checked) picked = true;
      if (!picked) return true;
    }
    return false;
  }
  function fileChip(inputId) {
    if (!doc) return null;
    var input = doc.getElementById(inputId);
    var drop = input && input.closest ? input.closest(".spodrop") : null;
    var chip = drop && drop.nextElementSibling;
    if (!chip || !chip.classList || !chip.classList.contains("hint") || !chip.querySelector("button")) return null;
    return chip;
  }
  function markFileChip(inputId) {
    var chip = fileChip(inputId);
    if (!chip) return false;
    var mark = chip.querySelector("[data-rsop-file]");
    if (!mark) {
      mark = doc.createElement("strong");
      mark.setAttribute("data-rsop-file", "1");
      mark.className = "rsop-file-unsaved";
      chip.insertBefore(mark, chip.firstChild);
    }
    var phrase = tx("fileNotLogged") + " ";
    if (mark.textContent !== phrase) mark.textContent = phrase;
    return true;
  }
  function paintLogDraft() {
    if (!doc) return;
    var supplier = doc.getElementById("rl-supplier");
    if (!supplier) return;
    var form = supplier.closest ? supplier.closest(".ordform") : null;
    if (!form) return;
    var gaps = draftGaps({
      supplier: formValue("rl-supplier"),
      contents: formValue("rl-contents"),
      lot: formValue("rl-lot"),
      qty_received: formValue("rl-qrec"),
      received_by: formValue("rl-by")
    });
    var gapSet = {};
    gaps.forEach(function (key) { gapSet[key] = 1; });
    DRAFT_KEYS.forEach(function (key) {
      var el = doc.getElementById(DRAFT_INPUT[key]);
      if (!el || !el.classList) return;
      el.classList.toggle("rsop-missing", !!gapSet[key]);
    });
    var names = [];
    DRAFT_KEYS.forEach(function (key) {
      if (!gapSet[key]) return;
      var name = fieldLabel(DRAFT_INPUT[key]);
      if (name) names.push(name);
    });
    var need = names.length ? (tx("stillNeed") + " " + names.join(", ") + ".") : "";
    if (checklistOpen()) need += (need ? " " : "") + tx("checksOpen");
    var editing = !!doc.querySelector("[onclick*='rlEditCancel']");
    var lead = editing ? tx("editNotSaved") : tx("notSaved");
    var box = doc.getElementById("rsop-draft");
    if (box && !form.contains(box) && box.parentNode) box.parentNode.removeChild(box);
    if (!box || !form.contains(box)) {
      box = doc.createElement("div");
      box.id = "rsop-draft";
      box.className = "rsop-draft";
      box.setAttribute("role", "status");
      box.innerHTML = '<div class="rsop-draft-lead"></div><div class="rsop-draft-need"></div>';
      form.insertBefore(box, form.firstChild);
    }
    var leadEl = box.querySelector(".rsop-draft-lead");
    var needEl = box.querySelector(".rsop-draft-need");
    if (leadEl && leadEl.textContent !== lead) leadEl.textContent = lead;
    if (needEl) {
      needEl.hidden = !need;
      if (needEl.textContent !== need) needEl.textContent = need;
    }
    markFileChip("rl-input");
  }
  function paintRecvDraft() {
    if (!doc) return;
    var chip = fileChip("r-doc-input");
    var old = doc.getElementById("rsop-recv-draft");
    if (!chip) {
      if (old && old.parentNode) old.parentNode.removeChild(old);
      return;
    }
    markFileChip("r-doc-input");
    if (!old) {
      old = doc.createElement("p");
      old.id = "rsop-recv-draft";
      old.className = "rsop-draft";
      old.setAttribute("role", "status");
      chip.parentNode.insertBefore(old, chip.nextSibling);
    }
    var note = tx("recvFileNote");
    if (old.textContent !== note) old.textContent = note;
  }
  function paintDraft() {
    if (!doc || drafting) return;
    if (!doc.getElementById("rl-supplier") && !doc.getElementById("r-doc-input")) return;
    drafting = true;
    try {
      paintLogDraft();
      paintRecvDraft();
    } finally {
      drafting = false;
    }
  }
  function styleOnce() {
    if (!doc || doc.getElementById("rsop-style")) return;
    var s = doc.createElement("style");
    s.id = "rsop-style";
    s.textContent = [
      "#rsop-box .rsop-paper{background:#f4f7fb;border-left:4px solid #1F3864;padding:8px 10px;margin:8px 0}",
      "#rsop-box .rsop-warn,#rsop-holdbox .rsop-warn{background:#fff6e0;border:1px solid #e0c36a;border-radius:8px;padding:8px 10px;margin:8px 0}",
      "#rsop-box .rsop-hold{background:#fde2e2;border:1px solid #e23b3b;color:#8d1212;border-radius:8px;padding:8px 10px;margin:8px 0;font-weight:700}",
      "#rsop-checks{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:8px;margin:8px 0}",
      "#rsop-checks fieldset{border:1px solid #d5dde8;border-radius:8px;margin:0;padding:8px 10px}",
      "#rsop-checks legend{font-weight:800;color:#1F3864;padding:0 4px}",
      "#rsop-box label.rsop-choice{display:inline-flex;align-items:center;gap:6px;margin:4px 16px 4px 0;font-weight:800;font-size:16px;min-height:44px}",
      "#rsop-box input[type=radio],#rsop-box input[type=checkbox]{width:auto;padding:0;margin:0}",
      "#rsop-box .rsop-sub{margin:4px 0 0;color:#556;font-size:13px}",
      "#rsop-holdbox .rsop-scroll{overflow:auto}",
      "#rsop-holdbox select,#rsop-holdbox input{width:auto;min-width:140px}",
      "#rsop-holdbox .rsop-actions{display:flex;flex-wrap:wrap;gap:6px;align-items:center}",
      "#rsop-holdbox .rsop-actions button,#rsop-holdbox .rsop-filters button{min-height:48px;font-size:16px;padding:10px 14px}",
      "#rsop-holdbox .rsop-actions input,#rsop-holdbox .rsop-actions select{min-height:48px;font-size:16px}",
      "#rsop-holdbox .rsop-filters{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px}",
      "#rsop-holdbox .rsop-filters button.on{background:#1F3864;color:#fff}",
      "#rsop-holdbox button.primary{margin-top:0}",
      ".rsop-draft{background:#fff6e0;border:1px solid #c47d00;border-radius:8px;padding:8px 10px;margin:0 0 10px;color:#1a1204}",
      ".rsop-draft-lead{font-weight:800}",
      ".rsop-draft-need{margin-top:4px;font-weight:700}",
      ".rsop-file-unsaved{color:#8a4b00;margin-right:4px}",
      "input.rsop-missing{outline:2px solid #c47d00;background:#fff8ec}"
    ].join("");
    doc.head.appendChild(s);
  }
  function boot() {
    var tries = 0;
    function attempt() {
      tries++;
      if (!root.DB) {
        if (tries < 50) setTimeout(attempt, 200);
        return;
      }
      if (root.DB.mode !== "cloud" && tries < 40 && cfg.SUPABASE_URL) {
        setTimeout(attempt, 250);
        return;
      }
      ensureLoaded(true);
    }
    attempt();
  }

  var api = {
    fieldsHtml: fieldsHtml,
    toolsHtml: toolsHtml,
    holdHtml: holdHtml,
    prepare: prepare,
    afterSave: afterSave,
    showError: showError,
    lotHeld: lotHeld,
    holdMessage: holdMessage,
    openHolds: openHolds,
    stockHoldRows: stockHoldRows,
    dispositionByValue: dispositionByValue,
    stockOriginLocation: stockOriginLocation,
    qualityReleaseUser: qualityReleaseUser,
    qualityActor: qualityActor,
    noteExternalHold: noteExternalHold,
    noteExternalRelease: noteExternalRelease,
    ensureLoaded: ensureLoaded,
    normLot: normLot,
    draftGaps: draftGaps,
    supplierBad: supplierBad,
    supplierProblem: supplierProblem,
    supplierChoices: supplierChoices,
    resolveInvoicePending: resolveInvoicePending,
    invoiceTrail: invoiceTrail,
    invoicePendingCell: invoicePendingCell
  };
  root.RECVSOP = api;

  if (doc) {
    styleOnce();
    doc.addEventListener("input", function (e) {
      if (!e.target || e.target.id !== "rsop-temp") return;
      var nm = doc.getElementById("rsop-temp-nm");
      if (nm && String(e.target.value || "").trim() !== "") {
        nm.checked = false;
        e.target.disabled = false;
      }
      var warn = doc.getElementById("rsop-temp-warn");
      if (!warn) return;
      var w = tempWarn(e.target.value);
      warn.hidden = !w;
      warn.textContent = w;
    });
    doc.addEventListener("change", function (e) {
      if (!e.target) return;
      if (e.target.id === "rsop-temp-nm") {
        var temp = doc.getElementById("rsop-temp");
        var warn = doc.getElementById("rsop-temp-warn");
        if (temp) {
          temp.disabled = !!e.target.checked;
          if (e.target.checked) temp.value = "";
        }
        if (warn && e.target.checked) { warn.hidden = true; warn.textContent = ""; }
        return;
      }
      if (!e.target.name || String(e.target.name).indexOf("rsop_") !== 0) return;
      paintPreview();
    });
    doc.addEventListener("click", function (e) {
      var t = e.target && e.target.closest ? e.target.closest("[data-rsop]") : null;
      if (!t) return;
      var act = t.getAttribute("data-rsop");
      if (act === "export-recv") { e.preventDefault(); exportRecv(); }
      else if (act === "export-hold") { e.preventDefault(); exportHold(); }
      else if (act === "dispose") {
        e.preventDefault();
        Promise.resolve(doDispose(t.getAttribute("data-id"))).catch(function (err) {
          toast(String(err && err.message || err));
        });
      } else if (act === "filt") {
        e.preventDefault();
        holdFilter = t.getAttribute("data-f") || "all";
        paintHolds(true);
      } else if (act === "loc") {
        e.preventDefault();
        Promise.resolve(saveHoldLocation(t.getAttribute("data-id"))).catch(function (err) {
          toast(String(err && err.message || err));
        });
      } else if (act === "signoff") {
        e.preventDefault();
        Promise.resolve(signHold(t.getAttribute("data-id"))).catch(function (err) {
          toast(String(err && err.message || err));
        });
      }
    });
    if (root.DB && root.DB.onChange) {
      root.DB.onChange(function () { ensureLoaded(false); });
    }
    doc.addEventListener("input", function (e) {
      var id = e.target && e.target.id;
      if (!id || id.indexOf("rl-") !== 0) return;
      paintDraft();
    });
    doc.addEventListener("change", function (e) {
      var t = e.target;
      if (!t) return;
      var id = t.id || "";
      var name = t.name || "";
      if (id.indexOf("rl-") === 0 || id.indexOf("rsop-") === 0 || String(name).indexOf("rsop_") === 0) paintDraft();
    });
    if (typeof MutationObserver === "function") {
      var draftObs = new MutationObserver(function () {
        if (drafting) return;
        paintDraft();
      });
      draftObs.observe(doc.documentElement || doc.body, { childList: true, subtree: true });
    }
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot);
    else boot();
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      validate: validate,
      tempWarn: tempWarn,
      failingChecks: failingChecks,
      recordPatch: recordPatch,
      allergenCode: allergenCode,
      tempNotMeasured: tempNotMeasured,
      reasonText: reasonText,
      lotBlocked: lotBlocked,
      receivingCsv: receivingCsv,
      holdCsv: holdCsv,
      normLot: normLot,
      draftGaps: draftGaps,
      supplierBad: supplierBad,
      supplierProblem: supplierProblem,
      supplierChoices: supplierChoices,
      dispPhrase: dispPhrase,
      resolveInvoicePending: resolveInvoicePending,
      invoiceTrail: invoiceTrail,
      invoicePendingCell: invoicePendingCell,
      stockHoldRows: stockHoldRows,
      dispositionByValue: dispositionByValue,
      stockOriginLocation: stockOriginLocation,
      qualityReleaseUser: qualityReleaseUser,
      qualityActor: qualityActor,
      RECV_HEAD: RECV_HEAD,
      HOLD_HEAD: HOLD_HEAD
    };
  }
})(typeof window !== "undefined" ? window : globalThis);
