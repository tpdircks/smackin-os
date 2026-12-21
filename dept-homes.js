/* ============================================================================
   Smackin' OS - Department homes (dept-homes.js)
   Top department bar. Every department opens on its primary work view.
   Inventory opens the Floor (on-hand by flavor, with bag photos). A short
   Actions row on that primary view is only the high-frequency do tools.
   Other jobs are subtabs, not a tool-card wall. Back from an action
   returns to the primary view. Subtabs replace each other and stay usable.
   Each tool opens a screen that already exists (UI_go, Lot Trace, or a
   module open()).
   Tabs, equal width, left to right: Dashboard, Demand, Purchasing,
   Receiving, Inventory, Mixing, P-Mac, Fulfillment, Shipping, Quality,
   and Ops. Each tab is a Lucide icon beside a short name. No Manufacturing tab.
   The menu stays off-canvas. A click outside the open panel, or Escape,
   closes it. The header button still toggles it. The left sidebar stays
   collapsed off screen. A tool, station, or other screen that replaces
   #view gets one Back control (same place, same wording) to the previous
   screen or the department primary view. It is a compact chip in the same
   language as the department tabs: navy label, Lucide chevron.
   The primary view does not show Back when Back would only reopen it.
   Inbound and Outbound (inout-hubs.js): Purchasing + Receiving are one
   Inbound tab and Shipping is the Outbound tab. Each opens a step page
   (supplier PO > receive > COA/QA > put away; order > pick > trailer
   release > ship > docs). The old purch, recv, and ship departments stay
   defined with hidden: true and bar: so DEPT.show and old links still work
   and light up the new tab.
   Simple layout (v322): seven top tabs. Home (Today: one big button per
   job, by role), Inbound, Production (plan > mix > P-Mac > finished lots;
   Demand, Mixing, and P-Mac stay as station pages under it), Inventory,
   Outbound (Fulfillment is a station page under it), Quality, and Admin
   (was Ops). Stations use hidden: true, keep: true, bar: so they open as
   before but light up the tab that holds them. Rarely used subtabs sit
   behind one "More" button (fold: list); they are still in subs, so old
   links and deptOfNav still work. DEPT.go(dept, tool) opens a tool on its
   department page (used by Home and Production steps).
   v325 nav: eleven top tabs from NAV_TABS (one tab(...) line each): Home,
   Plan, Inbound, Mixing, P-Mac, Inventory, Retail, E-commerce, Outbound,
   Quality, Admin. Section tabs sit in labeled groups on one compact row
   that scrolls sideways with a fade on narrow screens. Each screen has one
   owner tab (OWNER). A subtab or DEPT.go for a screen another tab owns
   opens it there. Old ids (prod, ful, ship, purch, recv) open the tab that
   owns their work now (LEGACY).
   No writes. No timers.
   ========================================================================== */
(function () {
  "use strict";

  var homeId = "";
  var barCurrent = "";
  var shownLang = "";
  var painting = false;
  var paintTries = 0;
  // Where Back returns. Top of the stack is the previous screen.
  // kind: "home" (department id), "go" (UI_go tab), "trace", "mod".
  var backStack = [];
  var backHere = null;
  var backRestoring = false;
  var backPressBusy = false;
  var backLeaving = false;
  var DEMAND_TABS = { makeplan: 1, demandreport: 1, demand: 1, demandboard: 1, demandsched: 1, demandimport: 1, ecomdemand: 1, forecast: 1 };
  // A department tap blurs the field before click, so remember the mid-entry
  // check from the press itself. Touch sends a later mousedown after the blur.
  var pressBusy = false;
  var touchArmed = false;
  // Which subtab is showing for the current department. Empty on an action screen.
  var shellHere = "";
  var INV_SUBS = ["dash", "returns", "finbags", "dtfg", "locations", "facility", "seed", "skus", "printlabels", "analytics", "trMove"];
  var INV_ACTIONS = ["receive", "adjust", "count", "move", "alerts"];
  var INV_SUB_SHORT = {
    trMove: { en: "Lot move", es: "Mover lote", pt: "Mover lote" },
    dtfg: { en: "2.75 oz Finished Cases", es: "Cajas 2.75 oz", pt: "Caixas 2.75 oz" }
  };

  var TAB_DEPT = {
    home: "home", daily: "home",
    receive: "recv", recvlog: "recv", returns: "inv", qa: "recv",
    dash: "inv", adjust: "inv", count: "inv", alerts: "inv",
    move: "inv", locations: "inv", facility: "inv", finbags: "inv",
    seed: "inv", skus: "inv", analytics: "inv", labels: "inv",
    seasoning: "mixing", recipes: "mixing", prodready: "mixing",
    purchasing: "purch", expreceipts: "purch", reorder15: "purch", supplierpos: "purch",
    prodorders: "mixing", reordertracker: "mixing", launch: "mixing", mixing: "mixing",
    pmac: "pmac", pmacout: "pmac", floor: "demand",
    compliance: "qa", quality: "qa", disposition: "qa",
    maintenance: "maintenance",
    produce: "ful", retailprod: "ful", ecomprod: "ful", skulookup: "ful",
    prodlog: "ful", fulfilldaily: "ful", flavinv: "ful", stockbuild: "ful",
    orders: "ful", ordersretail: "ful", ordersecom: "ful", orderdocs: "ful",
    shiplog: "ship",
    demand: "demand", makeplan: "demand", demandreport: "demand", demandboard: "demand", demandsched: "demand", demandimport: "demand",
    ecomdemand: "demand", forecast: "demand",
    people: "people", improve: "ops", rd: "rd", log: "ops",
    reference: "people", board: "mixing", settings: "ops", history: "ops"
  };

  function tx(v) {
    if (v == null) return "";
    if (typeof v === "string") return v;
    var l = lang();
    return v[l] || v.en || "";
  }
  function lang() {
    var es = document.getElementById("lang-es");
    var pt = document.getElementById("lang-pt");
    if (es && es.classList.contains("active")) return "es";
    if (pt && pt.classList.contains("active")) return "pt";
    return "en";
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c];
    });
  }
  function toast(m) {
    var t = document.getElementById("toast");
    if (!t) return;
    t.textContent = m;
    t.classList.add("show");
    setTimeout(function () { t.classList.remove("show"); }, 1700);
  }
  function Lbusy() {
    return tx({
      en: "Finish this entry before switching departments.",
      es: "Termine esta entrada antes de cambiar de departamento.",
      pt: "Termine este lancamento antes de trocar de departamento."
    });
  }
  function Lmissing() {
    return tx({
      en: "That screen is not available right now.",
      es: "Esa pantalla no esta disponible ahora.",
      pt: "Essa tela nao esta disponivel agora."
    });
  }

  // Cards point at live nav targets. Titles match the sidebar where the app
  // already has a translation; otherwise they stay in English, same as L().
  var TOOLS = {
    receive: { go: "receive", icon: "package-plus", title: { en: "Receive", es: "Recibir", pt: "Receber" }, blurb: { en: "Check product in and put it on hand.", es: "Reciba producto y dejelo en existencia.", pt: "Receba o produto e coloque em estoque." } },
    recvlog: { go: "recvlog", icon: "inbox", title: { en: "Receiving Log", es: "Registro de Recibo", pt: "Registro de Recebimento" }, blurb: { en: "WHSE_FORM_1.0 checklist for each lot. N or UA holds the lot. An unsealed LTL trailer does not hold it.", es: "Lista WHSE_FORM_1.0 por lote. N o UA retiene el lote. Un trailer LTL sin sello no lo retiene.", pt: "Lista WHSE_FORM_1.0 por lote. N ou UA retem o lote. Um trailer LTL sem lacre nao o retem." } },
    returns: { go: "returns", icon: "rotate-ccw", title: { en: "Returns", es: "Devoluciones", pt: "Devolucoes" }, blurb: { en: "Adriana's screen. Hold, release to stock, scrap, or other. Dock uses this same screen.", es: "Pantalla de Adriana. Retener, liberar, desechar u otro. El muelle abre la misma pantalla.", pt: "Tela da Adriana. Reter, liberar, descartar ou outro. O cais abre a mesma tela." } },
    quarantine: { go: "qa", icon: "shield-alert", title: { en: "Quarantine", es: "Cuarentena", pt: "Quarentena" }, blurb: { en: "Review items sitting in quarantine.", es: "Revise lo que esta en cuarentena.", pt: "Revise o que esta em quarentena." } },
    dash: { go: "dash", icon: "layout-dashboard", title: { en: "Overview", es: "Resumen", pt: "Visao geral" }, blurb: { en: "On-hand counts across the building.", es: "Existencias en todo el edificio.", pt: "Quantidades em estoque no predio." } },
    adjust: { go: "adjust", icon: "sliders-horizontal", title: { en: "Adjust", es: "Ajustar", pt: "Ajustar" }, blurb: { en: "Set a count to the number you just counted.", es: "Fije el conteo al numero que acaba de contar.", pt: "Defina a contagem com o numero que voce contou." } },
    count: { go: "count", icon: "clipboard-check", title: { en: "Count", es: "Conteo", pt: "Contagem" }, blurb: { en: "Cycle count: scan the item and the slot.", es: "Conteo ciclico: escanee el item y la ubicacion.", pt: "Contagem ciclica: leia o item e o local." } },
    alerts: { go: "alerts", icon: "bell", title: { en: "Alerts", es: "Alertas", pt: "Alertas" }, blurb: { en: "Out of stock, low stock, and seasoning dates.", es: "Agotado, stock bajo y fechas de sazon.", pt: "Esgotado, estoque baixo e datas de tempero." } },
    shortdated: { go: "disposition", icon: "archive", title: { en: "Short-Dated", es: "Short-Dated", pt: "Short-Dated" }, blurb: { en: "Finished goods flagged by date, with a disposition.", es: "Producto terminado marcado por fecha, con destino.", pt: "Produto acabado marcado por data, com destino." } },
    finbags: { go: "finbags", icon: "shopping-bag", title: { en: "Finished Bags", es: "Bolsas Terminadas", pt: "Sacos Terminados" }, blurb: { en: "Bags staged in storage after P-Mac.", es: "Bolsas en almacenamiento despues de P-Mac.", pt: "Sacos no estoque depois do P-Mac." } },
    dtfg: { fn: "dtfg", icon: "store", title: { en: "2.75 oz Finished Cases", es: "Cajas terminadas 2.75 oz", pt: "Caixas acabadas 2.75 oz" }, blurb: { en: "Finished boxed 2.75 oz cases, ready to ship. One row is one pallet.", es: "Cajas terminadas de 2.75 oz, listas para enviar. Una fila es una tarima.", pt: "Caixas acabadas de 2.75 oz, prontas para enviar. Uma linha e um palete." } },
    move: { go: "move", icon: "arrow-left-right", title: { en: "Move / Pick", es: "Mover / Sacar", pt: "Mover / Separar" }, blurb: { en: "Move or pick inventory between locations.", es: "Mueva o saque inventario entre ubicaciones.", pt: "Mova ou separe estoque entre locais." } },
    locations: { go: "locations", icon: "map-pin", title: { en: "Locations", es: "Ubicaciones", pt: "Locais" }, blurb: { en: "See what is in each location now.", es: "Vea que hay en cada ubicacion ahora.", pt: "Veja o que ha em cada local agora." } },
    facility: { go: "facility", icon: "warehouse", title: { en: "Facility Map", es: "Mapa de Planta", pt: "Mapa da Planta" }, blurb: { en: "Plant map and pallet racks.", es: "Mapa de la planta y racks de tarimas.", pt: "Mapa da planta e racks de paletes." } },
    seasoning: { go: "seasoning", icon: "flame", title: { en: "Seasoning", es: "Sazon", pt: "Tempero" }, blurb: { en: "Seasoning lots, suppliers, and dates.", es: "Lotes de sazon, proveedores y fechas.", pt: "Lotes de tempero, fornecedores e datas." } },
    seed: { go: "seed", icon: "sprout", title: { en: "Seed", es: "Semilla", pt: "Semente" }, blurb: { en: "Raw seed lots on hand.", es: "Lotes de semilla cruda en existencia.", pt: "Lotes de semente crua em estoque." } },
    skus: { go: "skus", icon: "barcode", title: { en: "SKUs", es: "SKUs", pt: "SKUs" }, blurb: { en: "Finished-goods SKU catalog.", es: "Catalogo de SKU de producto terminado.", pt: "Catalogo de SKU de produto acabado." } },
    recipes: { go: "recipes", icon: "chef-hat", title: { en: "Recipes", es: "Recipes", pt: "Recipes" }, blurb: { en: "Batch recipes for mixing.", es: "Recetas de lote para mezcla.", pt: "Receitas de lote para mistura." } },
    prodready: { go: "prodready", icon: "clipboard-list", title: { en: "Production Readiness", es: "Listo para producir", pt: "Pronto para produzir" }, blurb: { en: "Seasoning next to film, and whether a recipe can run from what is on hand.", es: "Sazon junto a film, y si una receta puede correr con lo que hay.", pt: "Tempero junto ao filme, e se uma receita pode rodar com o que ha." } },
    analytics: { go: "analytics", icon: "bar-chart-3", title: { en: "Analytics", es: "Analiticas", pt: "Analises" }, blurb: { en: "Inventory reports.", es: "Reportes de inventario.", pt: "Relatorios de estoque." } },
    printlabels: { go: "labels", icon: "tag", title: { en: "Labels", es: "Etiquetas", pt: "Etiquetas" }, blurb: { en: "Print location, item, and LPN labels.", es: "Imprima etiquetas de ubicacion, item y LPN.", pt: "Imprima etiquetas de local, item e LPN." } },
    purchasing: { go: "purchasing", icon: "shopping-cart", title: { en: "Purchasing", es: "Compras", pt: "Compras" }, blurb: { en: "Purchase orders, the buy list, and reorder setup.", es: "Ordenes de compra, lista de compra y puntos de reorden.", pt: "Ordens de compra, lista de compra e pontos de reposicao." } },
    expreceipts: { go: "expreceipts", icon: "container", title: { en: "Expected Receipts", es: "Recepciones Esperadas", pt: "Recebimentos Esperados" }, blurb: { en: "What is due in, and which supplier POs are still open.", es: "Lo que debe llegar y que ordenes de proveedor siguen abiertas.", pt: "O que deve chegar e quais OCs de fornecedor seguem abertas." } },
    reorder15: { go: "reorder15", icon: "repeat", title: { en: "1.5oz Reorder", es: "Reorden 1.5oz", pt: "Reposicao 1.5oz" }, blurb: { en: "Allen's reorder rule for 1.5oz bags.", es: "La regla de reorden de Allen para bolsas 1.5oz.", pt: "A regra de reposicao do Allen para sacos 1.5oz." } },
    sps: { fn: "sps", icon: "plug", title: { en: "SPS Feed", es: "SPS Feed", pt: "SPS Feed" }, blurb: { en: "Inbound SPS documents: orders, shipments, and invoices.", es: "Documentos SPS de entrada: ordenes, envios y facturas.", pt: "Documentos SPS de entrada: pedidos, envios e faturas." } },
    trRecv: { trace: "recv", icon: "package-plus", title: { en: "Receive", es: "Recibir", pt: "Receive" }, blurb: { en: "Lot station: scan a lot in and print labels.", es: "Estacion de lote: escanee un lote y imprima etiquetas.", pt: "Estacao de lote: leia um lote e imprima etiquetas." } },
    trQa: { trace: "qa", icon: "shield-alert", title: { en: "QA Hold", es: "Retención QA", pt: "QA Hold" }, blurb: { en: "Hold or release a lot before it can run.", es: "Retenga o libere un lote antes de usarlo.", pt: "Segure ou libere um lote antes de usar." } },
    trMix: { trace: "mix", icon: "cooking-pot", title: { en: "Mixing", es: "Mezcla", pt: "Mixing" }, blurb: { en: "Lot station: scan ingredients and print bin tags.", es: "Estacion de lote: escanee ingredientes e imprima etiquetas de bin.", pt: "Estacao de lote: leia ingredientes e imprima etiquetas de bin." } },
    batchrec: { fn: "batchrec", icon: "clipboard-list", title: { en: "Batch Tracking Record", es: "Registro de lote", pt: "Registro de lote" }, blurb: { en: "One sheet per flavor, date, and shift. Lots can fill from today's mixing scans.", es: "Una hoja por sabor, fecha y turno. Los lotes pueden llenarse con los escaneos de mezcla de hoy.", pt: "Uma ficha por sabor, data e turno. Os lotes podem vir das leituras de mistura de hoje." } },
    trPmac: { trace: "pmac", icon: "package-open", title: { en: "P-Mac", es: "P-Mac", pt: "P-Mac" }, blurb: { en: "Lot station: finish a pallet and print its label.", es: "Estacion de lote: termine una tarima e imprima su etiqueta.", pt: "Estacao de lote: feche um palete e imprima a etiqueta." } },
    trMove: { trace: "move", icon: "arrow-left-right", title: { en: "Move", es: "Mover", pt: "Move" }, blurb: { en: "Lot station: scan a label, then scan the location.", es: "Estacion de lote: escanee la etiqueta y luego la ubicacion.", pt: "Estacao de lote: leia a etiqueta e depois o local." } },
    mixing: { go: "mixing", icon: "cooking-pot", title: { en: "Mixing", es: "Mezcla", pt: "Mistura" }, blurb: { en: "What mixing needs, and usage scanned into the room.", es: "Lo que mezcla necesita y el uso escaneado en el cuarto.", pt: "O que a mistura precisa e o uso lido na sala." } },
    pmac: { go: "pmac", icon: "wrench", title: { en: "P-Mac", es: "P-Mac", pt: "P-Mac" }, blurb: { en: "What P-Mac needs, and usage scanned into the room.", es: "Lo que P-Mac necesita y el uso escaneado en el cuarto.", pt: "O que o P-Mac precisa e o uso lido na sala." } },
    pmacout: { go: "pmacout", icon: "package-open", title: { en: "P-Mac Log Output", es: "P-Mac Log Output", pt: "P-Mac Log Output" }, blurb: { en: "Log finished bags as they come off the line.", es: "Registre bolsas terminadas al salir de la linea.", pt: "Registre sacos prontos ao sair da linha." } },
    floor: { go: "floor", icon: "activity", title: { en: "Now Running / In Process", es: "En marcha / En proceso", pt: "Em andamento / Em processo" }, blurb: { en: "What is mixing, and what each P-Mac is running.", es: "Que se esta mezclando y que corre cada P-Mac.", pt: "O que esta misturando e o que cada P-Mac esta rodando." } },
    prodorders: { go: "prodorders", icon: "clipboard-pen", title: { en: "Work Orders", es: "Ordenes de trabajo", pt: "Ordens de trabalho" }, blurb: { en: "Open a work order, log bags done, and see bags demand still needs.", es: "Abra una orden de trabajo, registre bolsas hechas y vea lo que la demanda aun necesita.", pt: "Abra uma ordem de trabalho, registre sacos feitos e veja o que a demanda ainda precisa." } },
    reordertracker: { go: "reordertracker", icon: "package-search", title: { en: "Reorder Tracker", es: "Reorder Tracker", pt: "Reorder Tracker" }, blurb: { en: "Allen's pallet and bin reorder tracker.", es: "El tracker de reorden de tarimas y bins de Allen.", pt: "O tracker de reposicao de paletes e bins do Allen." } },
    launch: { go: "launch", icon: "rocket", title: { en: "Launches", es: "Launches", pt: "Launches" }, blurb: { en: "New-flavor launch calendar.", es: "Calendario de lanzamiento de sabores nuevos.", pt: "Calendario de lancamento de sabores novos." } },
    hist: { fn: "hist", icon: "history", title: { en: "Production History", es: "Production History", pt: "Production History" }, blurb: { en: "Past mixing and P-Mac runs.", es: "Corridas anteriores de mezcla y P-Mac.", pt: "Corridas anteriores de mistura e P-Mac." } },
    upload: { fn: "up", icon: "upload", title: { en: "Upload Production", es: "Upload Production", pt: "Upload Production" }, blurb: { en: "Load a mixing or P-Mac history file.", es: "Cargue un archivo de historial de mezcla o P-Mac.", pt: "Carregue um arquivo de historico de mistura ou P-Mac." } },
    trace: { trace: "trace", icon: "git-branch", title: { en: "Trace", es: "Rastrear", pt: "Trace" }, blurb: { en: "Look up a label, lot, supplier lot, or PO.", es: "Busque una etiqueta, lote, lote de proveedor u orden.", pt: "Busque uma etiqueta, lote, lote de fornecedor ou OC." } },
    trLabels: { trace: "labels", icon: "tags", title: { en: "Labels", es: "Etiquetas", pt: "Labels" }, blurb: { en: "Search lot labels and reprint one.", es: "Busque etiquetas de lote y reimprima una.", pt: "Busque etiquetas de lote e reimprima uma." } },
    fglots: { fn: "fglots", icon: "calendar-check", title: { en: "FG Lots / Best-by", es: "Lotes PT / Consumir antes", pt: "Lotes PA / Validade" }, blurb: { en: "Finished lots, best-by, and what is left. Logged bag codes have no quantity.", es: "Lotes terminados, consumir antes y lo que queda. Los codigos anotados no tienen cantidad.", pt: "Lotes acabados, validade e o que resta. Codigos anotados nao tem quantidade." } },
    quality: { go: "quality", icon: "microscope", title: { en: "Quality Logs", es: "Quality Logs", pt: "Quality Logs" }, blurb: { en: "CCP checks: allergen changeover, label verify, metal detector.", es: "Registros CCP: cambio de alergeno, verificacion de etiqueta, detector de metal.", pt: "Registros CCP: troca de alergeno, verificacao de rotulo, detector de metal." } },
    coalib: { fn: "coa", icon: "file-check", title: { en: "Vendor COAs", es: "COA de proveedores", pt: "COA de fornecedores" }, blurb: { en: "COA PDFs and photos by vendor, lot, and date. Upload from email before the dock receipt exists.", es: "PDF y fotos de COA por proveedor, lote y fecha. Suba el correo antes de que exista el recibo.", pt: "PDFs e fotos de COA por fornecedor, lote e data. Envie o e-mail antes de existir o recebimento." } },
    qacheck: { fn: "qacheck", icon: "clipboard-check", title: { en: "QA Checklists", es: "Listas de calidad", pt: "Listas de qualidade" }, blurb: { en: "Pre-op, GMP, metal detector, and hourly pouch checks. Paper stays the backup until QA confirms digital storage.", es: "Preoperacional, GMP, detector de metal y revision horaria de bolsas. El papel sigue como respaldo hasta que Calidad confirme el almacenamiento digital.", pt: "Pre-op, GMP, detector de metal e checagem horaria de sache. O papel continua como copia de apoio ate a Qualidade confirmar o armazenamento digital." } },
    compliance: { go: "compliance", icon: "shield-check", title: { en: "Compliance / SQF", es: "Cumplimiento / SQF", pt: "Conformidade / SQF" }, blurb: { en: "Certifications, the SQF calendar, and controlled documents.", es: "Certificaciones, el calendario SQF y documentos controlados.", pt: "Certificacoes, o calendario SQF e documentos controlados." } },
    sqftasks: { fn: "sqf", icon: "list-checks", title: { en: "SQF Tasks", es: "Tareas SQF", pt: "Tarefas SQF" }, blurb: { en: "Outstanding SQF clauses, owners, and due dates. This list is the live copy.", es: "Clausulas SQF pendientes, responsables y fechas. Esta lista es la copia viva.", pt: "Clausulas SQF pendentes, responsaveis e datas. Esta lista e a copia viva." } },
    maintenance: { go: "maintenance", icon: "hard-hat", title: { en: "Maintenance", es: "Mantenimiento", pt: "Manutencao" }, blurb: { en: "Requests, repairs, and projects.", es: "Solicitudes, reparaciones y proyectos.", pt: "Pedidos, reparos e projetos." } },
    services: { fn: "svc", icon: "hand-platter", title: { en: "Services", es: "Servicios", pt: "Servicos" }, blurb: { en: "Uniform cleaning and other service invoices: pest, waste, equipment. Not a material receipt.", es: "Limpieza de uniformes y otras facturas de servicio: plagas, basura, equipo. No es un recibo de material.", pt: "Lavagem de uniformes e outras faturas de servico: pragas, residuos, equipamento. Nao e um recebimento de material." } },
    produce: { go: "produce", icon: "factory", title: { en: "Produce", es: "Producir", pt: "Produzir" }, blurb: { en: "Record finished 4oz bags off the line.", es: "Registre bolsas 4oz terminadas de la linea.", pt: "Registre sacos 4oz prontos da linha." } },
    retailprod: { go: "retailprod", icon: "store", title: { en: "Retail Production", es: "Produccion Retail", pt: "Producao Varejo" }, blurb: { en: "Scan or pick a retail pallet and add it to stock.", es: "Escanee o elija una paleta retail y sumela al inventario.", pt: "Escaneie ou escolha um palete de varejo e some ao estoque." } },
    ecomprod: { go: "ecomprod", icon: "laptop", title: { en: "E-Commerce", es: "E-Commerce", pt: "E-Commerce" }, blurb: { en: "Scan or pick an e-commerce item and add what you built.", es: "Escanee o elija un item de e-commerce y sume lo producido.", pt: "Escaneie ou escolha um item de e-commerce e some o que produziu." } },
    trUse: { trace: "use", icon: "log-out", title: { en: "E-com lot pull", es: "Salida e-com", pt: "E-com lot pull" }, blurb: { en: "Log bags pulled for e-commerce. One save is the whole lot.", es: "Registre las bolsas tomadas para e-commerce. Un guardado es todo el lote.", pt: "Registre as bolsas separadas para e-commerce. Um salvamento e o lote inteiro." } },
    trElog: { trace: "elog", icon: "calendar-days", title: { en: "E-com lot log", es: "Registro de lotes e-com", pt: "Registro de lotes e-com" }, blurb: { en: "Pulls logged to e-com on a day, and which lots were still in pick.", es: "Salidas a e-com en un dia, y que lotes seguian en pick.", pt: "Saidas para e-com num dia, e quais lotes ainda estavam no pick." } },
    trShip: { trace: "ship", icon: "truck", title: { en: "Ship", es: "Enviar", pt: "Ship" }, blurb: { en: "Build an outbound pallet: enter the PO and scan each pallet you pull.", es: "Arme una tarima de salida: escriba la orden y escanee cada tarima.", pt: "Monte um palete de saida: escreva a OC e leia cada palete." } },
    skulookup: { go: "skulookup", icon: "scan-search", title: { en: "SKU Lookup", es: "Buscar SKU", pt: "SKU Lookup" }, blurb: { en: "Look up an e-commerce SKU, its picture, and what is inside.", es: "Busque un SKU de e-commerce, su imagen y que contiene.", pt: "Busque um SKU de e-commerce, a imagem e o que tem dentro." } },
    prodlog: { go: "prodlog", icon: "notebook-pen", title: { en: "Daily Production", es: "Produccion Diaria", pt: "Producao Diaria" }, blurb: { en: "Today's retail pallets, lots, and the metal detector counter.", es: "Paletas retail de hoy, lotes y el contador del detector de metal.", pt: "Paletes de varejo de hoje, lotes e o contador do detector de metal." } },
    fulfilldaily: { go: "fulfilldaily", icon: "list-todo", title: { en: "Daily Fulfillment", es: "Cumplimiento Diario", pt: "Cumprimento Diario" }, blurb: { en: "Log today's e-commerce labels and Amazon (FBA) builds.", es: "Registre las etiquetas de e-commerce y la produccion Amazon (FBA) de hoy.", pt: "Registre as etiquetas de e-commerce e a producao Amazon (FBA) de hoje." } },
    fulfillerr: { fn: "ferr", icon: "alert-triangle", title: { en: "Fulfillment Errors", es: "Errores de Fulfillment", pt: "Erros de Fulfillment" }, blurb: { en: "Error history, cost by month, and returns. Log a new error or return.", es: "Historial de errores, costo por mes y devoluciones. Registre un error o una devolucion.", pt: "Historico de erros, custo por mes e devolucoes. Registre um erro ou uma devolucao." } },
    flavinv: { go: "flavinv", icon: "bar-chart-2", title: { en: "Flavor Inventory", es: "Inventario de Sabores", pt: "Inventario de Sabores" }, blurb: { en: "On-floor pallets and finished on-hand by flavor.", es: "Paletas en piso y producto terminado en mano, por sabor.", pt: "Paletes no piso e produto acabado em estoque, por sabor." } },
    stockbuild: { go: "stockbuild", icon: "layers", title: { en: "Stock Build", es: "Construir Inventario", pt: "Construir Estoque" }, blurb: { en: "Build progress against the stock goals. Update on hand as you count.", es: "Avance contra las metas de inventario. Actualice en mano al contar.", pt: "Andamento contra as metas de estoque. Atualize em estoque ao contar." } },
    orders: { go: "orders", icon: "receipt", title: { en: "Orders", es: "Ordenes", pt: "Pedidos" }, blurb: { en: "Opens Retail or E-Commerce. Those boards are never combined.", es: "Abre Retail o E-Commerce. Esos tableros no se suman.", pt: "Abre Varejo ou E-Commerce. Esses paineis nao se somam." } },
    ordersRetail: { go: "ordersretail", icon: "store", title: { en: "Retail orders", es: "Ordenes retail", pt: "Pedidos varejo" }, blurb: { en: "EDI and SPS retail only. Open orders stay on top.", es: "Solo retail EDI y SPS. Las abiertas quedan arriba.", pt: "So varejo EDI e SPS. Os abertos ficam no topo." } },
    ordersEcom: { go: "ordersecom", icon: "laptop", title: { en: "E-Commerce orders", es: "Ordenes e-commerce", pt: "Pedidos e-commerce" }, blurb: { en: "Shopify, TikTok, ShipStation, Faire, and Stripe. Retail is a different board.", es: "Shopify, TikTok, ShipStation, Faire y Stripe. Retail es otro tablero.", pt: "Shopify, TikTok, ShipStation, Faire e Stripe. Varejo e outro painel." } },
    orderdocs: { go: "orderdocs", icon: "folder", title: { en: "Order Docs", es: "Docs de Orden", pt: "Docs de Pedido" }, blurb: { en: "Paperwork for fulfilled orders: BOL, packing list, pull sheet, invoice.", es: "Papeleo de ordenes cumplidas: BOL, lista de empaque, hoja de picking, factura.", pt: "Papelada de pedidos concluidos: BOL, lista de embalagem, folha de separacao, fatura." } },
    shiplog: { go: "shiplog", icon: "truck", title: { en: "Shipping Log", es: "Registro de Envios", pt: "Registro de Envios" }, blurb: { en: "Log a one-off outbound shipment and its tracking number.", es: "Registre un envio suelto y su numero de rastreo.", pt: "Registre um envio avulso e o numero de rastreio." } },
    shipments: { fn: "shipments", icon: "ship", title: { en: "Shipments", es: "Shipments", pt: "Shipments" }, blurb: { en: "ShipStation shipments the server already synced. This screen only reads them.", es: "Envios de ShipStation que el servidor ya sincronizo. Esta pantalla solo los lee.", pt: "Envios do ShipStation que o servidor ja sincronizou. Esta tela so le." } },
    noscan: { fn: "noscan", icon: "search", title: { en: "No-scan labels", es: "Sin escaneo", pt: "Sem escaneamento" }, blurb: { en: "E-commerce labels with no carrier scan. Floor status and note only.", es: "Etiquetas e-commerce sin escaneo del transportista. Solo estado y nota de piso.", pt: "Etiquetas e-commerce sem escaneamento. So estado e nota do piso." } },
    desk: { go: "home", icon: "home", title: { en: "Dashboard", es: "Panel", pt: "Painel" }, blurb: { en: "Facility snapshot: stock, orders, and what needs attention.", es: "Resumen de la planta: stock, ordenes y lo que necesita atencion.", pt: "Resumo da planta: estoque, pedidos e o que precisa de atencao." } },
    daily: { go: "daily", icon: "calendar-days", title: { en: "Daily Metrics", es: "Daily Metrics", pt: "Daily Metrics" }, blurb: { en: "Retail cases and e-com labels for this week and this month, plus manufacturing. Mini buckets stay separate.", es: "Cajas retail y etiquetas e-com de esta semana y este mes, mas manufactura. Los mini buckets van aparte.", pt: "Caixas de varejo e etiquetas e-com desta semana e deste mes, mais manufatura. Mini buckets ficam separados." } },
    demand: { go: "demand", icon: "calendar-clock", title: { en: "By Department", es: "Por Departamento", pt: "Por Departamento" }, blurb: { en: "Today's build target by department.", es: "La meta de produccion de hoy por departamento.", pt: "A meta de producao de hoje por departamento." } },
    makeplan: { go: "makeplan", icon: "clipboard-list", title: { en: "Make Plan", es: "Plan de produccion", pt: "Plano de producao" }, blurb: { en: "This week's demand, on hand, and what to produce. Allen's production view.", es: "La demanda de esta semana, lo que hay en mano y que producir.", pt: "A demanda desta semana, o que ha em estoque e o que produzir." } },
    demandreport: { fn: "demandreport", icon: "file-spreadsheet", title: { en: "Demand Report", es: "Reporte de demanda", pt: "Relatorio de demanda" }, blurb: { en: "Live demand vs on-hand. Refresh and download Excel, CSV, or PDF.", es: "Demanda en vivo contra existencias. Actualice y descargue Excel, CSV o PDF.", pt: "Demanda ao vivo contra estoque. Atualize e baixe Excel, CSV ou PDF." } },
    demandboard: { go: "demandboard", icon: "list-checks", title: { en: "Order Board", es: "Tablero de Pedidos", pt: "Painel de Pedidos" }, blurb: { en: "Open orders due to ship.", es: "Ordenes abiertas por enviar.", pt: "Pedidos abertos para enviar." } },
    demandsched: { go: "demandsched", icon: "gauge", title: { en: "Production Schedule", es: "Programa de Produccion", pt: "Programa de Producao" }, blurb: { en: "What to produce by flavor against finished bags on hand.", es: "Que producir por sabor contra bolsas terminadas en mano.", pt: "O que produzir por sabor contra sacos prontos em estoque." } },
    demandimport: { go: "demandimport", icon: "file-up", title: { en: "Import Orders", es: "Importar Pedidos", pt: "Importar Pedidos" }, blurb: { en: "Load SPS and ShipIQ exports into the demand board.", es: "Cargue exportaciones SPS y ShipIQ en el tablero de demanda.", pt: "Carregue exportacoes SPS e ShipIQ no painel de demanda." } },
    ecomdemand: { go: "ecomdemand", icon: "globe", title: { en: "E-Com Demand", es: "Demanda E-Com", pt: "Demanda E-Com" }, blurb: { en: "Bags needed per flavor from a ShipStation product-sales export.", es: "Bolsas necesarias por sabor desde una exportacion de ventas de ShipStation.", pt: "Sacos necessarios por sabor a partir de uma exportacao de vendas do ShipStation." } },
    forecast: { go: "forecast", icon: "scale", title: { en: "Forecast vs Target", es: "Pronostico vs Objetivo", pt: "Previsao vs Meta" }, blurb: { en: "Paused. Owner Troy Dircks. Data as of 2026-07-17. Not missing demand.", es: "En pausa. Dueno Troy Dircks. Datos al 2026-07-17. No es demanda faltante.", pt: "Em pausa. Dono Troy Dircks. Dados em 2026-07-17. Nao e demanda faltando." } },
    people: { go: "people", icon: "users", title: { en: "People", es: "Personal", pt: "Pessoas" }, blurb: { en: "Team directory and org chart.", es: "Directorio del equipo y organigrama.", pt: "Diretorio da equipe e organograma." } },
    improve: { go: "improve", icon: "trending-up", title: { en: "Continuous Improvement", es: "Mejora Continua", pt: "Melhoria Continua" }, blurb: { en: "Lean, 5S, and Kaizen ideas and projects.", es: "Ideas y proyectos Lean, 5S y Kaizen.", pt: "Ideias e projetos Lean, 5S e Kaizen." } },
    rd: { go: "rd", icon: "flask-conical", title: { en: "R&D", es: "I+D", pt: "P&D" }, blurb: { en: "Research requests and what is still out.", es: "Solicitudes de investigacion y lo que sigue pendiente.", pt: "Pedidos de pesquisa e o que ainda esta pendente." } },
    acct: { go: "log", icon: "history", title: { en: "Accountability", es: "Responsabilidad", pt: "Responsabilidade" }, blurb: { en: "Activity log of what changed.", es: "Registro de actividad de lo que cambio.", pt: "Registro de atividade do que mudou." } },
    reference: { go: "reference", icon: "book-open", title: { en: "Reference / SOPs", es: "Referencia / SOPs", pt: "Referencia / SOPs" }, blurb: { en: "SOPs, cheat sheets, and policies.", es: "SOPs, guias rapidas y politicas.", pt: "SOPs, guias rapidos e politicas." } },
    board: { go: "board", icon: "tv", title: { en: "Board Mode / TV", es: "Modo Pizarra / TV", pt: "Modo Painel / TV" }, blurb: { en: "Floor TV: what to make, and today's counts for Mixing, P-Mac, or Fulfillment.", es: "TV del piso: que hacer y los numeros de hoy para Mezcla, P-Mac o Fulfillment.", pt: "TV do piso: o que fazer e os numeros de hoje para Mistura, P-Mac ou Fulfillment." } },
    settings: { go: "settings", icon: "settings", title: { en: "Settings", es: "Ajustes", pt: "Configuracoes" }, blurb: { en: "Connection, lock, and backup.", es: "Conexion, bloqueo y respaldo.", pt: "Conexao, bloqueio e backup." } },
    health: { fn: "health", icon: "activity", title: { en: "Data Health", es: "Data Health", pt: "Data Health" }, blurb: { en: "How fresh each data source is. This screen only reads.", es: "Que tan reciente esta cada fuente de datos. Esta pantalla solo lee.", pt: "Quao recente esta cada fonte de dados. Esta tela so le." } }
  };

  // primary: tool opened when the department tab is tapped.
  // actions: do-tools on that primary view only. subs: jobs, primary first.
  // floorSel: Inventory actions show only when this element is on the Floor.
  TOOLS.inhub = { fn: "inhub", icon: "arrow-down-to-line", title: { en: "Inbound steps", es: "Pasos de entrada", pt: "Etapas de entrada" }, blurb: { en: "Supplier PO, receive, COA check, put away. In order, with what is open.", es: "OC, recibir, COA, guardar. En orden, con lo pendiente.", pt: "OC, receber, COA, guardar. Em ordem, com o que esta aberto." } };
  TOOLS.outhub = { fn: "outhub", icon: "arrow-up-from-line", title: { en: "Outbound steps", es: "Pasos de salida", pt: "Etapas de saida" }, blurb: { en: "Order in, pick, trailer release, ship, docs. In order, with what is open.", es: "Orden, surtir, liberar trailer, enviar, papeles. En orden.", pt: "Pedido, separar, liberar trailer, enviar, papeis. Em ordem." } };
  TOOLS.trailer = { fn: "trailer", icon: "clipboard-check", title: { en: "Trailer Release", es: "Liberacion de trailer", pt: "Liberacao de trailer" }, blurb: { en: "Inspect the trailer and release the load (SQF).", es: "Inspeccione el trailer y libere la carga (SQF).", pt: "Inspecione o trailer e libere a carga (SQF)." } };

  // Old department id -> the top tab that now holds it.
  var NEW_HOME = { recv: "inb", ship: "outb" };
  // Screens that moved to Inbound or Outbound, by sidebar tab or button id.
  var MOVED_TAB = { orderdocs: "outb", shiplog: "outb" };
  var MOVED_BTN = { "trc-nav-ship": "outb", "obr-nav": "outb", "sf-nav": "outb" };

  var DEPTS = [
    {
      id: "home",
      live: "home",
      primary: "desk",
      actions: ["board"],
      actionShort: { board: { en: "TV board", es: "Pizarra TV", pt: "Painel TV" } },
      subs: ["desk", "daily"],
      short: { desk: { en: "Overview", es: "Resumen", pt: "Visao geral" } },
      icon: "layout-dashboard",
      label: { en: "Dashboard", es: "Panel", pt: "Painel" },
      title: { en: "Dashboard", es: "Panel", pt: "Painel" },
      intro: { en: "Stockouts, past-due demand, and inbound that still needs a look. The TV board is the action for the floor. Daily metrics is a tab.", es: "Agotados, demanda vencida y la entrada por revisar. La pizarra TV es la accion para el piso. Metricas del dia es una pestana.", pt: "Esgotados, demanda vencida e a entrada por revisar. O painel TV e a acao para o piso. Metricas do dia e uma aba." }
    },
    {
      id: "demand",
      primary: "makeplan",
      actions: ["demandimport"],
      subs: ["makeplan", "demandreport", "demandboard", "demand", "floor", "demandsched", "ecomdemand", "forecast"],
      short: {
        makeplan: { en: "Make Plan", es: "Plan", pt: "Plano" },
        demandreport: { en: "Demand Report", es: "Reporte", pt: "Relatorio" },
        floor: { en: "Now Running", es: "En marcha", pt: "Em andamento" },
        demandsched: { en: "Schedule", es: "Programa", pt: "Programa" },
        forecast: { en: "Forecast", es: "Pronostico", pt: "Previsao" }
      },
      icon: "activity",
      label: { en: "Demand", es: "Demanda", pt: "Demanda" },
      title: { en: "Demand", es: "Demanda", pt: "Demanda" },
      intro: { en: "Make Plan is the production view. Order Board, Import, E-Com, and Forecast stay on their own tabs.", es: "El plan de produccion es la vista de produccion. El tablero, importar, e-com y el pronostico siguen en sus pestanas.", pt: "O plano de producao e a visao de producao. O painel, importar, e-com e a previsao continuam nas suas abas." }
    },
    {
      id: "inb",
      primary: "inhub",
      actions: [],
      subs: ["inhub", "purchasing", "expreceipts", "receive", "recvlog", "coalib", "quarantine", "move", "returns", "services", "reorder15"],
      short: {
        inhub: { en: "Steps", es: "Pasos", pt: "Etapas" },
        purchasing: { en: "1 Supplier POs", es: "1 OC proveedor", pt: "1 OCs fornecedor" },
        expreceipts: { en: "Due in", es: "Por llegar", pt: "A chegar" },
        receive: { en: "2 Receive", es: "2 Recibir", pt: "2 Receber" },
        recvlog: { en: "Dock checklist", es: "Lista del muelle", pt: "Lista do cais" },
        coalib: { en: "3 COAs", es: "3 COAs", pt: "3 COAs" },
        quarantine: { en: "On hold", es: "Retenido", pt: "Retido" },
        move: { en: "4 Put away", es: "4 Guardar", pt: "4 Guardar" },
        returns: { en: "Returns", es: "Devoluciones", pt: "Devolucoes" },
        services: { en: "Services", es: "Servicios", pt: "Servicos" },
        reorder15: { en: "1.5oz", es: "1.5oz", pt: "1.5oz" }
      },
      icon: "arrow-down-to-line",
      label: { en: "Inbound", es: "Entrada", pt: "Entrada" },
      title: { en: "Inbound", es: "Entrada", pt: "Entrada" },
      intro: { en: "Supplier PO, receive at the dock, COA and QA check, put away. Steps is the page that shows them in order.", es: "OC, recibir en el muelle, COA y calidad, guardar. Pasos los muestra en orden.", pt: "OC, receber no cais, COA e qualidade, guardar. Etapas mostra em ordem." }
    },
    {
      id: "purch",
      hidden: true,
      bar: "inb",
      primary: "purchasing",
      actions: ["expreceipts"],
      actionShort: { expreceipts: { en: "Due in", es: "Por llegar", pt: "A chegar" } },
      subs: ["purchasing", "expreceipts", "reorder15", "sps"],
      short: {
        purchasing: { en: "POs", es: "OC", pt: "OCs" },
        reorder15: { en: "1.5oz", es: "1.5oz", pt: "1.5oz" },
        sps: { en: "SPS", es: "SPS", pt: "SPS" }
      },
      icon: "shopping-cart",
      label: { en: "Purchasing", es: "Compras", pt: "Compras" },
      title: { en: "Purchasing", es: "Compras", pt: "Compras" },
      intro: { en: "Open purchase orders and the buy list. Expected receipts is the action. The 1.5oz rule and the SPS feed are later tabs.", es: "Ordenes de compra abiertas y la lista de compra. Lo que llega es la accion. La regla 1.5oz y SPS son pestanas de despues.", pt: "Ordens de compra abertas e a lista de compra. O que chega e a acao. A regra 1.5oz e o SPS sao abas depois." }
    },
    {
      id: "recv",
      hidden: true,
      bar: "inb",
      primary: "recvlog",
      actions: ["receive", "services", "trRecv"],
      actionShort: {
        trRecv: { en: "Lot station", es: "Estacion de lote", pt: "Estacao de lote" },
        services: { en: "Services", es: "Servicios", pt: "Servicos" }
      },
      subs: ["recvlog", "services", "returns", "quarantine"],
      short: {
        recvlog: { en: "Dock", es: "Muelle", pt: "Cais" },
        services: { en: "Services", es: "Servicios", pt: "Servicos" }
      },
      icon: "package-check",
      label: { en: "Receiving", es: "Recibo", pt: "Receber" },
      title: { en: "Receiving", es: "Recibo", pt: "Recebimento" },
      intro: { en: "Dock log of inbound lots. Receive, Services, and the lot station are the actions. Services is uniform cleaning and other service invoices.", es: "Registro del muelle de lotes de entrada. Recibir, Servicios y la estacion de lote son las acciones. Servicios es limpieza de uniformes y otras facturas de servicio.", pt: "Registro do cais dos lotes de entrada. Receber, Servicos e a estacao de lote sao as acoes. Servicos e lavagem de uniformes e outras faturas de servico." }
    },
    {
      id: "inv",
      live: "dash",
      primary: "dash",
      actions: INV_ACTIONS,
      subs: INV_SUBS,
      short: INV_SUB_SHORT,
      floorSel: "#dashBody",
      floorClass: "inv-floor",
      icon: "boxes",
      label: { en: "Inventory", es: "Inventario", pt: "Estoque" },
      title: { en: "Inventory", es: "Inventario", pt: "Estoque" },
      intro: { en: "On-hand by flavor. Actions are receive, adjust, count, move, and alerts. Other jobs are the tabs.", es: "Existencias por sabor. Las acciones son recibir, ajustar, contar, mover y alertas. Lo demas son las pestanas.", pt: "Estoque por sabor. As acoes sao receber, ajustar, contar, mover e alertas. O resto sao as abas." }
    },
    {
      id: "mixing",
      primary: "mixing",
      actions: ["board", "prodorders", "trMix", "batchrec"],
      actionShort: {
        board: { en: "TV board", es: "Pizarra TV", pt: "Painel TV" },
        trMix: { en: "Lot station", es: "Estacion de lote", pt: "Estacao de lote" },
        batchrec: { en: "Batch record", es: "Registro de lote", pt: "Registro de lote" }
      },
      subs: ["mixing", "prodready", "seasoning", "recipes", "reordertracker", "launch", "hist", "upload"],
      short: { mixing: { en: "Status", es: "Estado", pt: "Status" } },
      icon: "flask-conical",
      label: { en: "Mixing", es: "Mezcla", pt: "Mistura" },
      title: { en: "Mixing", es: "Mezcla", pt: "Mistura" },
      intro: { en: "What mixing needs today, and the log for this shift. The TV board, work orders, the lot station, and the batch record are the actions. Seasoning and recipes are the next tabs.", es: "Lo que mezcla necesita hoy y el registro del turno. La pizarra TV, las ordenes, la estacion de lote y el registro son las acciones. Sazon y recetas son las pestanas siguientes.", pt: "O que a mistura precisa hoje e o registro do turno. O painel TV, as ordens, a estacao de lote e o registro sao as acoes. Tempero e receitas sao as proximas abas." }
    },
    {
      id: "pmac",
      primary: "pmac",
      actions: ["board", "prodorders", "pmacout", "trPmac"],
      actionShort: {
        board: { en: "TV board", es: "Pizarra TV", pt: "Painel TV" },
        pmacout: { en: "Log output", es: "Registrar salida", pt: "Registrar saida" },
        trPmac: { en: "Lot station", es: "Estacion de lote", pt: "Estacao de lote" }
      },
      subs: ["pmac", "fglots", "hist", "upload"],
      short: { pmac: { en: "Status", es: "Estado", pt: "Status" } },
      icon: "factory",
      label: { en: "P-Mac", es: "P-Mac", pt: "P-Mac" },
      title: { en: "P-Mac", es: "P-Mac", pt: "P-Mac" },
      intro: { en: "What P-Mac needs today. The TV board, work orders, log output, and the lot station are the actions. Best-by lots are the next tab.", es: "Lo que P-Mac necesita hoy. La pizarra TV, las ordenes, registrar salida y la estacion de lote son las acciones. Los lotes de consumir antes son la pestana siguiente.", pt: "O que o P-Mac precisa hoje. O painel TV, as ordens, registrar saida e a estacao de lote sao as acoes. Os lotes de validade sao a proxima aba." }
    },
    {
      id: "ful",
      primary: "ordersRetail",
      actions: ["board", "retailprod", "ecomprod", "trUse", "outhub"],
      actionShort: {
        board: { en: "TV board", es: "Pizarra TV", pt: "Painel TV" },
        retailprod: { en: "Log retail", es: "Registrar retail", pt: "Registrar varejo" },
        ecomprod: { en: "Log e-com", es: "Registrar e-com", pt: "Registrar e-com" },
        trUse: { en: "Lot pull", es: "Salida lote", pt: "Saida lote" },
        outhub: { en: "Ship a load: Outbound", es: "Enviar carga: Salida", pt: "Enviar carga: Saida" }
      },
      subs: ["ordersRetail", "ordersEcom", "fulfilldaily", "prodlog", "skulookup", "flavinv", "stockbuild", "produce", "fglots", "trElog", "fulfillerr"],
      short: {
        ordersRetail: { en: "Retail", es: "Retail", pt: "Varejo" },
        ordersEcom: { en: "E-Commerce", es: "E-Commerce", pt: "E-Commerce" },
        fulfilldaily: { en: "Daily log", es: "Diario", pt: "Diario" },
        prodlog: { en: "Pallet log", es: "Paletas", pt: "Paletes" },
        skulookup: { en: "SKU lookup", es: "Buscar SKU", pt: "Buscar SKU" },
        trElog: { en: "E-com lots", es: "Lotes e-com", pt: "Lotes e-com" }
      },
      icon: "package",
      label: { en: "Fulfillment", es: "Fulfillment", pt: "Fulfillment" },
      title: { en: "Fulfillment", es: "Fulfillment", pt: "Fulfillment" },
      intro: { en: "Retail orders and e-commerce orders are separate boards with their own counts. Retail is this tab. E-Commerce is the next tab. The TV board and the log buttons are the actions.", es: "Las ordenes retail y las de e-commerce son tableros separados, cada uno con su conteo. Retail es esta pestana. E-Commerce es la siguiente. La pizarra TV y los registros son las acciones.", pt: "Pedidos de varejo e de e-commerce sao paineis separados, cada um com sua contagem. Varejo e esta aba. E-Commerce e a proxima. O painel TV e os registros sao as acoes." }
    },
    {
      id: "outb",
      primary: "outhub",
      actions: [],
      subs: ["outhub", "ordersRetail", "ordersEcom", "sps", "trShip", "trailer", "shiplog", "shipments", "orderdocs"],
      short: {
        outhub: { en: "Steps", es: "Pasos", pt: "Etapas" },
        ordersRetail: { en: "1 Retail orders", es: "1 Ordenes retail", pt: "1 Pedidos varejo" },
        ordersEcom: { en: "E-com orders", es: "Ordenes e-com", pt: "Pedidos e-com" },
        sps: { en: "SPS docs", es: "Docs SPS", pt: "Docs SPS" },
        trShip: { en: "2 Pick / build", es: "2 Surtir / armar", pt: "2 Separar / montar" },
        trailer: { en: "3 Trailer release", es: "3 Liberar trailer", pt: "3 Liberar trailer" },
        shiplog: { en: "4 Shipping log", es: "4 Registro de envios", pt: "4 Registro de envios" },
        shipments: { en: "Carrier shipments", es: "Envios transportista", pt: "Envios transportadora" },
        orderdocs: { en: "5 Order docs", es: "5 Docs de orden", pt: "5 Docs do pedido" }
      },
      icon: "arrow-up-from-line",
      label: { en: "Outbound", es: "Salida", pt: "Saida" },
      title: { en: "Outbound", es: "Salida", pt: "Saida" },
      intro: { en: "Order in, pick and build pallets, trailer release, ship and tracking, paperwork. Steps is the page that shows them in order.", es: "Orden, surtir, liberar trailer, enviar, papeles. Pasos los muestra en orden.", pt: "Pedido, separar, liberar trailer, enviar, papeis. Etapas mostra em ordem." }
    },
    {
      id: "ship",
      hidden: true,
      bar: "outb",
      primary: "shipments",
      actions: ["shiplog"],
      subs: ["shipments"],
      icon: "ship",
      label: { en: "Shipping", es: "Envios", pt: "Envios" },
      title: { en: "Shipping", es: "Envios", pt: "Envios" },
      intro: { en: "Shipments ShipStation already synced. The shipping log is the action.", es: "Envios que ShipStation ya sincronizo. El registro de envios es la accion.", pt: "Envios que o ShipStation ja sincronizou. O registro de envios e a acao." }
    },
    {
      id: "qa",
      primary: "qacheck",
      actions: ["trQa", "quality"],
      subs: ["qacheck", "coalib", "sqftasks", "allergenlog", "trace", "trElog", "trLabels", "fglots", "compliance", "shortdated"],
      short: { qacheck: { en: "Checklists", es: "Listas", pt: "Listas" }, coalib: { en: "COAs", es: "COAs", pt: "COAs" }, trElog: { en: "E-com lots", es: "Lotes e-com", pt: "Lotes e-com" } },
      icon: "shield-check",
      label: { en: "Quality", es: "Calidad", pt: "Qualidade" },
      title: { en: "Quality", es: "Calidad", pt: "Qualidade" },
      intro: { en: "Today's quality checklists. Hold and the CCP log are the actions. SQF tasks, trace, and the e-com lot log are tabs.", es: "Listas de calidad de hoy. Retener y el registro CCP son las acciones. Tareas SQF, rastreo y el registro de lotes e-com son pestanas.", pt: "Listas de qualidade de hoje. Reter e o registro CCP sao as acoes. Tarefas SQF, rastreio e o registro de lotes e-com sao abas." }
    },
    {
      id: "ops",
      primary: "maintenance",
      actions: [],
      subs: ["maintenance", "people", "improve", "rd", "acct", "reference", "settings", "health"],
      icon: "settings",
      label: { en: "Ops", es: "Ops", pt: "Ops" },
      title: { en: "Ops", es: "Ops", pt: "Ops" },
      intro: { en: "Open maintenance requests. People, docs, and system setup are tabs.", es: "Solicitudes de mantenimiento abiertas. Personal, documentos y sistema son pestanas.", pt: "Pedidos de manutencao abertos. Pessoas, documentos e sistema sao abas." }
    }
  ];

  // Hidden departments light up the tab that now holds them.
  function barKey(id) {
    var d = deptById(id);
    return d && d.bar ? d.bar : id;
  }
  function shownDepts() {
    return DEPTS.filter(function (d) { return !d.hidden; });
  }
  function deptById(id) {
    for (var i = 0; i < DEPTS.length; i++) if (DEPTS[i].id === id) return DEPTS[i];
    return null;
  }

  // ---- v322 simple layout --------------------------------------------------
  // Plain names, fewer top tabs, one More fold for rarely used subtabs.
  TOOLS.today = { fn: "today", icon: "sun", title: { en: "This week", es: "Esta semana", pt: "Esta semana" }, blurb: { en: "Bags made, orders out, retail priorities and stock, this week.", es: "Bolsas hechas, ordenes enviadas, prioridades retail y stock, esta semana.", pt: "Sacos feitos, pedidos enviados, prioridades varejo e estoque, esta semana." } };
  TOOLS.prodhub = { fn: "prodhub", icon: "factory", title: { en: "Production steps", es: "Pasos de produccion", pt: "Etapas de producao" }, blurb: { en: "Plan, mix, pack on P-Mac, finish the pallet. In order.", es: "Plan, mezcla, empaque en P-Mac, terminar paleta. En orden.", pt: "Plano, mistura, embalar na P-Mac, fechar palete. Em ordem." } };
  TOOLS.stDemand = { dept: "demand", icon: "clipboard-list", title: { en: "Plan", es: "Plan", pt: "Plano" }, blurb: { en: "Make plan, order board, schedule, forecast.", es: "Plan, tablero, programa, pronostico.", pt: "Plano, painel, programa, previsao." } };
  TOOLS.stMix = { dept: "mixing", icon: "flask-conical", title: { en: "Mixing", es: "Mezcla", pt: "Mistura" }, blurb: { en: "Mixing station page.", es: "Pagina de la estacion de mezcla.", pt: "Pagina da estacao de mistura." } };
  TOOLS.stPmac = { dept: "pmac", icon: "factory", title: { en: "P-Mac", es: "P-Mac", pt: "P-Mac" }, blurb: { en: "P-Mac bagging station page.", es: "Pagina de la estacion P-Mac.", pt: "Pagina da estacao P-Mac." } };
  // End-of-shift entry of the QA paper (waste-wip.js). Brian, 2026-12-01.
  TOOLS.wastelog = { fn: "wastelog", icon: "trash-2", title: { en: "Waste log", es: "Registro de desperdicio", pt: "Registro de desperdicio" }, blurb: { en: "Shift lead, end of shift: waste by line, type and reason. A 0 row when there was none.", es: "Lider de turno, fin de turno: desperdicio por linea, tipo y razon. Fila en 0 si no hubo.", pt: "Lider de turno, fim do turno: desperdicio por linha, tipo e motivo. Linha 0 se nao houve." } };
  TOOLS.wipsnap = { fn: "wipsnap", icon: "layers", title: { en: "WIP snapshot", es: "Foto de WIP", pt: "Foto do WIP" }, blurb: { en: "Production supervisor, end of day: WIP by flavor, size, stage and location.", es: "Supervisor, fin del dia: WIP por sabor, tamano, etapa y ubicacion.", pt: "Supervisor, fim do dia: WIP por sabor, tamanho, etapa e local." } };
  // Allergen inquiry and complaint log (allergen-log.js). Troy, 2026-12-07.
  TOOLS.allergenlog = { fn: "allergenlog", icon: "shield-alert", title: { en: "Complaints and feedback", es: "Quejas y comentarios", pt: "Reclamacoes e feedback" }, blurb: { en: "Three tabs: Complaints (SQF complaint log with lot, best-by, investigation, corrective action), Allergen questions, and Other feedback.", es: "Tres pestanas: Quejas (registro SQF con lote, fecha, investigacion, accion correctiva), Preguntas de alergenos y Otros comentarios.", pt: "Tres abas: Reclamacoes (registro SQF com lote, validade, investigacao, acao corretiva), Perguntas de alergenicos e Outros feedbacks." } };
  TOOLS.stFul = { dept: "ful", icon: "package", title: { en: "Fulfillment", es: "Fulfillment", pt: "Fulfillment" }, blurb: { en: "Build retail pallets and e-com orders.", es: "Armar paletas retail y ordenes e-com.", pt: "Montar paletes varejo e pedidos e-com." } };
  (function plainNames() {
    function t(id, en, es, pt) { if (TOOLS[id]) TOOLS[id].title = { en: en, es: es, pt: pt || es }; }
    function b(id, en, es, pt) { if (TOOLS[id]) TOOLS[id].blurb = { en: en, es: es, pt: pt || es }; }
    t("recvlog", "Dock checklist", "Lista del muelle", "Lista do cais");
    b("recvlog", "One checklist per lot: trailer, seal, condition, paperwork. A No or Unable answer puts the lot on hold.", "Una lista por lote: trailer, sello, condicion, papeles. Un No o No se puede retiene el lote.", "Uma lista por lote: trailer, lacre, condicao, papeis. Um Nao ou Nao deu retem o lote.");
    t("quarantine", "On hold", "Retenido", "Retido");
    t("trQa", "Hold or release a lot", "Retener o liberar lote", "Reter ou liberar lote");
    t("shortdated", "Short-dated stock", "Producto con fecha corta", "Produto com validade curta");
    t("fglots", "Best-by dates", "Fechas de consumo", "Validades");
    t("quality", "CCP checks", "Controles CCP", "Controles CCP");
    t("recipes", "Recipes", "Recetas", "Receitas");
    t("reordertracker", "Reorder tracker", "Seguimiento de reorden", "Acompanhar reposicao");
    t("launch", "New product launches", "Lanzamientos", "Lancamentos");
    t("hist", "Production history", "Historial de produccion", "Historico de producao");
    t("upload", "Upload production file", "Subir archivo de produccion", "Enviar arquivo de producao");
    t("pmacout", "Log bags off P-Mac", "Registrar bolsas de P-Mac", "Registrar sacos da P-Mac");
    t("sps", "Retailer orders (SPS)", "Ordenes de clientes (SPS)", "Pedidos de clientes (SPS)");
    t("shipments", "Carrier shipments", "Envios de transportista", "Envios da transportadora");
    t("daily", "Daily numbers", "Numeros del dia", "Numeros do dia");
    t("desk", "Big picture", "Resumen general", "Visao geral");
    t("health", "Data check", "Revision de datos", "Checagem de dados");
    t("acct", "Activity log", "Registro de actividad", "Registro de atividade");
    t("trace", "Find a lot", "Buscar un lote", "Achar um lote");
    t("trLabels", "Lot labels", "Etiquetas de lote", "Etiquetas de lote");
    t("printlabels", "Item labels", "Etiquetas de item", "Etiquetas de item");
    t("trShip", "Scan pallets out", "Escanear paletas de salida", "Escanear paletes de saida");
    t("trMove", "Move a lot (scan)", "Mover lote (escanear)", "Mover lote (escanear)");
    t("trMix", "Scan mixing lots", "Escanear lotes de mezcla", "Escanear lotes da mistura");
    t("trPmac", "Finish a pallet", "Terminar una paleta", "Fechar um palete");
    t("trRecv", "Receive: scan lots", "Recibir: escanear lotes", "Receber: escanear lotes");
    t("fulfillerr", "Fulfillment errors", "Errores de fulfillment", "Erros de fulfillment");
    t("board", "TV board", "Pizarra TV", "Painel TV");
    t("prodorders", "Work orders", "Ordenes de trabajo", "Ordens de trabalho");
  })();
  (function simpleLayout() {
    function d(id) { for (var i = 0; i < DEPTS.length; i++) if (DEPTS[i].id === id) return DEPTS[i]; return null; }
    function idx(id) { for (var i = 0; i < DEPTS.length; i++) if (DEPTS[i].id === id) return i; return -1; }
    function L(en, es, pt) { return { en: en, es: es, pt: pt || es }; }
    function noBoard(dept) { if (dept && dept.actions) dept.actions = dept.actions.filter(function (a) { return a !== "board"; }); }
    var home = d("home");
    if (home) {
      home.primary = "desk";
      home.actions = [];
      home.subs = ["desk", "today", "daily", "board"];
      home.fold = ["board"];
      home.short = { today: L("Week", "Semana", "Semana"), desk: L("Big picture", "Resumen", "Visao geral"), daily: L("Daily numbers", "Numeros del dia", "Numeros do dia") };
      home.icon = "home";
      home.label = L("Home", "Inicio", "Inicio");
      home.title = L("Home", "Inicio", "Inicio");
      home.intro = L("Plant numbers: the big picture, this week, and each day.", "Numeros de la planta: el resumen, esta semana y cada dia.", "Numeros da planta: o resumo, esta semana e cada dia.");
    }
    var inb = d("inb");
    if (inb) {
      inb.fold = ["expreceipts", "quarantine", "returns", "services", "reorder15"];
      inb.short.recvlog = L("2 Dock checklist", "2 Lista del muelle", "2 Lista do cais");
      inb.short.quarantine = L("On hold", "Retenido", "Retido");
      inb.short.reorder15 = L("1.5oz reorder", "Reorden 1.5oz", "Reposicao 1.5oz");
    }
    // Production: one tab for plan, mixing, P-Mac.
    var prod = {
      id: "prod",
      primary: "prodhub",
      actions: [],
      subs: ["prodhub", "stDemand", "stMix", "stPmac", "fglots", "prodorders", "hist", "upload", "launch"],
      fold: ["prodorders", "hist", "upload", "launch"],
      short: {
        prodhub: L("Steps", "Pasos", "Etapas"),
        stDemand: L("1 Plan", "1 Plan", "1 Plano"),
        stMix: L("2 Mixing", "2 Mezcla", "2 Mistura"),
        stPmac: L("3 P-Mac", "3 P-Mac", "3 P-Mac"),
        fglots: L("4 Best-by dates", "4 Fechas de consumo", "4 Validades")
      },
      icon: "factory",
      label: L("Production", "Produccion", "Producao"),
      title: L("Production", "Produccion", "Producao"),
      intro: L("Plan, mix, pack on P-Mac, finish the pallet.", "Plan, mezcla, empaque en P-Mac, terminar paleta.", "Plano, mistura, embalar na P-Mac, fechar palete.")
    };
    if (!d("prod")) DEPTS.splice(idx("inb") + 1, 0, prod);
    ["demand", "mixing", "pmac"].forEach(function (id) { var x = d(id); if (x) { x.hidden = true; x.keep = true; x.bar = "prod"; } });
    var dem = d("demand");
    if (dem) dem.fold = ["demand", "floor", "demandsched", "ecomdemand", "forecast"];
    var mix = d("mixing");
    if (mix) { noBoard(mix); mix.fold = ["reordertracker", "launch", "hist", "upload"]; mix.short.mixing = L("Mixing status", "Estado", "Status"); mix.actionShort.trMix = L("Scan lots", "Escanear lotes", "Escanear lotes"); }
    var pm = d("pmac");
    if (pm) { noBoard(pm); pm.fold = ["hist", "upload"]; pm.short.pmac = L("P-Mac status", "Estado", "Status"); pm.actionShort.trPmac = L("Finish a pallet", "Terminar paleta", "Fechar palete"); pm.actionShort.pmacout = L("Log bags", "Registrar bolsas", "Registrar sacos"); }
    var inv = d("inv");
    if (inv) { inv.fold = ["facility", "seed", "skus", "printlabels", "analytics", "trMove"]; inv.short = inv.short || {}; inv.short.dash = L("On hand", "Existencias", "Em estoque"); }
    var ful = d("ful");
    if (ful) {
      ful.hidden = true; ful.keep = true; ful.bar = "outb";
      noBoard(ful);
      ful.fold = ["skulookup", "flavinv", "stockbuild", "produce", "fglots", "trElog", "fulfillerr"];
      ful.actionShort.outhub = L("Outbound steps", "Pasos de salida", "Etapas de saida");
    }
    var outb = d("outb");
    if (outb) {
      outb.subs = ["outhub", "ordersRetail", "stFul", "trailer", "shiplog", "orderdocs", "trShip", "ordersEcom", "sps", "shipments"];
      outb.fold = ["trShip", "ordersEcom", "sps", "shipments"];
      outb.short.stFul = L("2 Build pallets", "2 Armar paletas", "2 Montar paletes");
      outb.short.trShip = L("Scan pallets out", "Escanear paletas", "Escanear paletes");
      outb.short.sps = L("Retailer orders (SPS)", "Ordenes SPS", "Pedidos SPS");
    }
    var qa = d("qa");
    if (qa) {
      qa.subs = ["qacheck", "sqftasks", "allergenlog", "coalib", "trace", "trElog", "trLabels", "fglots", "compliance", "shortdated"];
      qa.fold = ["trElog", "trLabels", "fglots", "compliance", "shortdated"];
      qa.short = { qacheck: L("Checklists", "Listas", "Listas"), coalib: L("Supplier COAs", "COA proveedores", "COA fornecedores"), trElog: L("E-com lots", "Lotes e-com", "Lotes e-com") };
      qa.actionShort = { trQa: L("Hold or release a lot", "Retener o liberar", "Reter ou liberar"), quality: L("CCP checks", "Controles CCP", "Controles CCP") };
    }
    var ops = d("ops");
    if (ops) {
      ops.subs = ["maintenance", "people", "reference", "settings", "improve", "rd", "acct", "health", "board"];
      ops.fold = ["improve", "rd", "acct", "health", "board"];
      ops.label = L("Admin", "Admin", "Admin");
      ops.title = L("Admin", "Admin", "Admin");
      ops.intro = L("Settings, improvement ideas, the activity log, and the data check.", "Ajustes, ideas de mejora, el registro de actividad y la revision de datos.", "Ajustes, ideias de melhoria, o registro de atividade e a checagem de dados.");
    }
  })();
  // ---- v325 nav (Troy, Nov 24): eleven top tabs, grouped section tabs ------
  // One line per top tab. Order here is the order on the bar.
  // tab(id, label, icon, primary, "actions", "group: subs | group: subs | more: subs")
  // Group keys are in NAV_GROUPS. "more" is the fold. A group with no key has
  // no label. To add a tab later, add one tab(...) line and its tools.
  // Departments not listed here are hidden. LEGACY ids open the tab that owns
  // their work now, so old links and DEPT.show / DEPT.go keep working.
  function NL(en, es, pt) { return { en: en, es: es, pt: pt || es }; }
  var NAV_GROUPS = {
    plan: NL("Plan", "Plan", "Plano"), run: NL("Run", "Corrida", "Producao"), records: NL("Records", "Registros", "Registros"),
    shiftend: NL("End of shift", "Fin de turno", "Fim do turno"),
    buy: NL("1 Buy", "1 Compra", "1 Compra"), dock: NL("2 Dock", "2 Muelle", "2 Cais"), check: NL("3 Check", "3 Revisar", "3 Conferir"), store: NL("4 Store", "4 Guardar", "4 Guardar"),
    today: NL("Today", "Hoy", "Hoje"), supplies: NL("Supplies", "Insumos", "Insumos"), recipes: NL("Recipes", "Recetas", "Receitas"),
    stock: NL("Stock", "Existencias", "Estoque"), where: NL("Where", "Donde", "Onde"), catalog: NL("Catalog", "Catalogo", "Catalogo"),
    orders: NL("Orders", "Ordenes", "Pedidos"), build: NL("Build", "Armar", "Montar"), pack: NL("Pack", "Empacar", "Embalar"),
    lots: NL("Lots", "Lotes", "Lotes"), issues: NL("Issues", "Problemas", "Problemas"), ship: NL("Ship", "Enviar", "Enviar"),
    docs: NL("Docs", "Documentos", "Documentos"), daily: NL("Daily", "Diario", "Diario"), program: NL("Program", "Programa", "Programa"),
    facility: NL("Facility", "Planta", "Planta"), team: NL("Team", "Equipo", "Equipe"), improve: NL("Improve", "Mejorar", "Melhorar"), system: NL("System", "Sistema", "Sistema")
  };
  var NAV_TABS = [];
  function tab(id, label, icon, primary, actions, groups) { NAV_TABS.push({ id: id, label: label, icon: icon, primary: primary, actions: actions, groups: groups }); }
  tab("home", NL("Home", "Inicio", "Inicio"), "home", "desk", "", "desk today daily board");
  tab("demand", NL("Plan", "Plan", "Plano"), "activity", "makeplan", "demandimport", "plan: makeplan demandreport demandboard demandsched forecast | run: prodhub prodorders | records: hist upload launch | more: demand floor");
  tab("purch", NL("Purchasing", "Compras", "Compras"), "shopping-cart", "purchasing", "", "purchasing expreceipts reorder15");
  tab("inb", NL("Inbound", "Entrada", "Entrada"), "arrow-down-to-line", "inhub", "", "inhub | dock: receive recvlog services | check: coalib quarantine | store: move");
  tab("mixing", NL("Mixing", "Mezcla", "Mistura"), "cooking-pot", "mixing", "prodorders trMix batchrec", "today: mixing prodready | supplies: seasoning reordertracker | recipes: recipes");
  tab("pmac", NL("P-Mac", "P-Mac", "P-Mac"), "package", "pmac", "prodorders pmacout trPmac", "today: pmac fglots | shiftend: wastelog | more: produce");
  tab("inv", NL("Inventory", "Inventario", "Estoque"), "boxes", "dash", "receive adjust count move alerts", "stock: dash dtfg finbags flavinv seed returns | where: locations facility trMove | catalog: skus printlabels analytics");
  tab("ret", NL("Retail", "Retail", "Varejo"), "store", "ordersRetail", "retailprod trShip", "orders: ordersRetail sps | build: prodlog stockbuild");
  tab("ecom", NL("E-commerce", "E-commerce", "E-commerce"), "shopping-cart", "ordersEcom", "ecomprod trUse", "orders: ordersEcom | pack: fulfilldaily skulookup | lots: trElog | plan: ecomdemand | issues: fulfillerr");
  tab("outb", NL("Outbound", "Salida", "Saida"), "arrow-up-from-line", "outhub", "", "outhub | ship: trShip trailer shiplog shipments noscan | docs: orderdocs");
  tab("qa", NL("Quality", "Calidad", "Qualidade"), "shield-check", "qacheck", "trQa quality", "daily: qacheck sqftasks allergenlog | lots: trace trLabels shortdated | program: compliance");
  tab("maintenance", NL("Maintenance", "Mantenimiento", "Manutenção"), "hard-hat", "maintenance", "", "maintenance");
  tab("people", NL("People", "Personal", "Pessoas"), "users", "people", "", "people reference");
  tab("rd", NL("R&D", "I+D", "P&D"), "flask-conical", "rd", "", "rd");
  tab("ops", NL("Admin", "Admin", "Admin"), "settings", "settings", "", "settings improve acct health");
  // Old department id -> [tab that owns it now, tool to open there].
  var LEGACY = { prod: ["demand", "prodhub"], ful: ["ret", ""], ship: ["outb", "shipments"], recv: ["inb", "recvlog"] };
  // Short names on the section tabs and action cards (tool title otherwise).
  var NAV_SHORT = {
    today: NL("Week", "Semana", "Semana"), daily: NL("Daily numbers", "Numeros del dia", "Numeros do dia"), desk: NL("Big picture", "Resumen", "Visao geral"),
    makeplan: NL("Make plan", "Plan", "Plano"), demandreport: NL("Demand report", "Reporte", "Relatorio"), demandboard: NL("Order board", "Tablero", "Painel"), demandsched: NL("Schedule", "Programa", "Programa"), forecast: NL("Forecast", "Pronostico", "Previsao"),
    prodhub: NL("Production steps", "Pasos de produccion", "Etapas de producao"), hist: NL("History", "Historial", "Historico"), upload: NL("Upload file", "Subir archivo", "Enviar arquivo"),
    launch: NL("New launches", "Lanzamientos", "Lancamentos"), demand: NL("By department", "Por departamento", "Por departamento"), floor: NL("Now running", "En marcha", "Em andamento"),
    demandimport: NL("Import orders", "Importar ordenes", "Importar pedidos"),
    wastelog: NL("Waste log", "Desperdicio", "Desperdicio"), wipsnap: NL("WIP", "WIP", "WIP"),
    inhub: NL("Steps", "Pasos", "Etapas"), purchasing: NL("Supplier POs", "OC proveedor", "OCs fornecedor"), expreceipts: NL("Due in", "Por llegar", "A chegar"),
    reorder15: NL("1.5oz reorder", "Reorden 1.5oz", "Reposicao 1.5oz"), receive: NL("Receive", "Recibir", "Receber"), recvlog: NL("Dock checklist", "Lista del muelle", "Lista do cais"),
    services: NL("Services", "Servicios", "Servicos"), coalib: NL("COAs", "COAs", "COAs"), quarantine: NL("On hold", "Retenido", "Retido"), move: NL("Put away", "Guardar", "Guardar"),
    mixing: NL("Mixing status", "Estado de mezcla", "Status da mistura"), prodready: NL("Ready to produce", "Listo para producir", "Pronto para produzir"),
    trMix: NL("Scan lots", "Escanear lotes", "Escanear lotes"), batchrec: NL("Batch record", "Registro de lote", "Registro de lote"), prodorders: NL("Work orders", "Ordenes de trabajo", "Ordens de trabalho"),
    pmac: NL("P-Mac status", "Estado de P-Mac", "Status da P-Mac"), pmacout: NL("Log bags", "Registrar bolsas", "Registrar sacos"), trPmac: NL("Finish a pallet", "Terminar paleta", "Fechar palete"),
    dash: NL("On hand", "Existencias", "Em estoque"), dtfg: NL("2.75 oz Finished Cases", "Cajas 2.75 oz", "Caixas 2.75 oz"), finbags: NL("Finished bags", "Bolsas terminadas", "Sacos prontos"), flavinv: NL("Flavor inventory", "Inventario por sabor", "Estoque por sabor"),
    facility: NL("Facility map", "Mapa de planta", "Mapa da planta"), trMove: NL("Lot move", "Mover lote", "Mover lote"), analytics: NL("Reports", "Reportes", "Relatorios"),
    ordersRetail: NL("Retail orders", "Ordenes retail", "Pedidos varejo"), sps: NL("SPS feed", "SPS", "SPS"), prodlog: NL("Pallet log", "Paletas", "Paletes"),
    stockbuild: NL("Stock build", "Construir inventario", "Montar estoque"), retailprod: NL("Log retail pallet", "Registrar paleta retail", "Registrar palete varejo"),
    ordersEcom: NL("E-com orders", "Ordenes e-com", "Pedidos e-com"), fulfilldaily: NL("Daily log", "Diario", "Diario"), skulookup: NL("SKU lookup", "Buscar SKU", "Buscar SKU"),
    trElog: NL("E-com lots", "Lotes e-com", "Lotes e-com"), ecomdemand: NL("E-com demand", "Demanda e-com", "Demanda e-com"), ecomprod: NL("Log e-com build", "Registrar e-com", "Registrar e-com"),
    trUse: NL("Lot pull", "Salida de lote", "Saida de lote"),
    outhub: NL("Steps", "Pasos", "Etapas"), trShip: NL("Scan pallets out", "Escanear salida", "Escanear saida"), trailer: NL("Trailer release", "Liberar trailer", "Liberar trailer"),
    shiplog: NL("Shipping log", "Registro de envios", "Registro de envios"), shipments: NL("Carriers", "Transportistas", "Transportadoras"), noscan: NL("No-scan labels", "Sin escaneo", "Sem escaneamento"), orderdocs: NL("Order docs", "Docs de orden", "Docs do pedido"),
    qacheck: NL("Checklists", "Listas", "Listas"), sqftasks: NL("SQF tasks", "Tareas SQF", "Tarefas SQF"), allergenlog: NL("Complaints and feedback", "Quejas y comentarios", "Reclamacoes e feedback"), trLabels: NL("Lot labels", "Etiquetas de lote", "Etiquetas de lote"),
    shortdated: NL("Short-dated", "Fecha corta", "Validade curta"), trQa: NL("Hold or release a lot", "Retener o liberar", "Reter ou liberar"), quality: NL("CCP checks", "Controles CCP", "Controles CCP"),
    reference: NL("SOPs and docs", "SOPs y documentos", "SOPs e documentos"), improve: NL("Continuous improvement", "Mejora continua", "Melhoria continua"), acct: NL("Activity log", "Registro de actividad", "Registro de atividade"), health: NL("Data check", "Revision de datos", "Checagem de dados")
  };
  // Action cards that need a different name than the same screen as a tab.
  var NAV_ACT_SHORT = { move: NL("Move / Pick", "Mover / Sacar", "Mover / Separar") };
  var NAV_INTRO = {
    ret: NL("Retail orders, the SPS feed, and retail pallets.", "Ordenes retail, SPS y paletas retail.", "Pedidos de varejo, SPS e paletes de varejo."),
    ecom: NL("E-commerce orders, the daily log, lots, and errors.", "Ordenes e-commerce, diario, lotes y errores.", "Pedidos e-commerce, diario, lotes e erros."),
    demand: NL("Make plan, demand report, order board, schedule, and production records.", "Plan, reporte de demanda, tablero, programa y registros de produccion.", "Plano, relatorio de demanda, painel, programa e registros de producao."),
    purch: NL("Supplier POs, what is due in, and the 1.5oz reorder.", "OC de proveedor, lo que llega y la reorden 1.5oz.", "OCs de fornecedor, o que chega e a reposicao 1.5oz."),
    inb: NL("Receive at the dock, check the COA, then put it away.", "Reciba en el muelle, revise el COA y luego guardelo.", "Receba no cais, confira o COA e depois guarde."),
    maintenance: NL("Requests, repairs, and projects.", "Solicitudes, reparaciones y proyectos.", "Pedidos, reparos e projetos."),
    people: NL("Team directory, SOPs, and docs.", "Directorio del equipo, SOPs y documentos.", "Diretorio da equipe, SOPs e documentos."),
    rd: NL("Research requests and what is still out.", "Solicitudes de investigacion y lo que sigue pendiente.", "Pedidos de pesquisa e o que ainda esta pendente."),
    ops: NL("Settings, improvement ideas, the activity log, and the data check.", "Ajustes, ideas de mejora, el registro de actividad y la revision de datos.", "Ajustes, ideias de melhoria, o registro de atividade e a checagem de dados.")
  };
  // Which top tab owns each screen. First section tab wins, then actions.
  var OWNER = {};
  (function navV2() {
    function d(id) { for (var i = 0; i < DEPTS.length; i++) if (DEPTS[i].id === id) return DEPTS[i]; return null; }
    function words(s) { return String(s || "").split(/\s+/).filter(Boolean); }
    var order = [];
    NAV_TABS.forEach(function (t) {
      var dept = d(t.id);
      if (!dept) { dept = { id: t.id, short: {}, actionShort: {} }; DEPTS.push(dept); }
      var groups = [], fold = [], subs = [];
      String(t.groups).split("|").forEach(function (part) {
        var m = part.match(/^\s*([a-z]+)\s*:(.*)$/);
        var key = m ? m[1] : "";
        var ids = words(m ? m[2] : part);
        if (key === "more") { fold = fold.concat(ids); return; }
        groups.push({ key: key, ids: ids });
        subs = subs.concat(ids);
      });
      dept.label = t.label;
      dept.title = t.label;
      dept.icon = t.icon;
      dept.primary = t.primary;
      dept.actions = words(t.actions);
      dept.groups = groups;
      dept.subs = subs.concat(fold);
      dept.fold = fold;
      dept.hidden = false;
      dept.keep = false;
      dept.bar = "";
      dept.short = dept.short || {};
      dept.actionShort = dept.actionShort || {};
      if (NAV_INTRO[t.id]) dept.intro = NAV_INTRO[t.id];
      dept.subs.forEach(function (id) { if (NAV_SHORT[id]) dept.short[id] = NAV_SHORT[id]; });
      dept.actions.forEach(function (id) { var a = NAV_ACT_SHORT[id] || NAV_SHORT[id]; if (a) dept.actionShort[id] = a; });
      if (t.id === "inv") { dept.floorSel = "#dashBody"; dept.floorClass = "inv-floor"; }
      else { delete dept.floorSel; delete dept.floorClass; }
      order.push(dept);
    });
    DEPTS.forEach(function (dept) {
      if (order.indexOf(dept) >= 0) return;
      var to = LEGACY[dept.id];
      dept.hidden = true;
      dept.keep = false;
      dept.bar = to ? to[0] : "home";
      dept.alias = to ? to[1] : "";
      order.push(dept);
    });
    DEPTS.length = 0;
    order.forEach(function (x) { DEPTS.push(x); });
    DEPTS.forEach(function (dept) {
      if (dept.hidden) return;
      dept.subs.forEach(function (id) { if (!OWNER[id]) OWNER[id] = dept.id; });
    });
    DEPTS.forEach(function (dept) {
      if (dept.hidden) return;
      (dept.actions || []).forEach(function (id) { if (!OWNER[id]) OWNER[id] = dept.id; });
    });
    TOOLS.stFul.dept = "ret";
  })();
  // A hidden (old) department id -> the top tab that shows its work.
  function liveDept(id) {
    var dept = deptById(id);
    var hops = 0;
    while (dept && dept.hidden && dept.bar && hops++ < 4) dept = deptById(dept.bar);
    return dept ? dept.id : "";
  }


  function entryInProgress() {
    if (document.getElementById("po-vendor") || document.getElementById("po-sup") ||
        document.getElementById("spo-vendor") || document.getElementById("po-em-body") ||
        document.getElementById("np-vendor") || document.getElementById("pn-to")) return true;
    var busy = window.SMK_BUSY || [];
    for (var i = 0; i < busy.length; i++) {
      try { if (busy[i]()) return true; } catch (e) {}
    }
    var ae = document.activeElement;
    if (!ae || !ae.closest || !ae.closest("#view")) return false;
    if (!/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return false;
    var typ = String(ae.type || "").toLowerCase();
    if (typ === "button" || typ === "submit" || typ === "checkbox" || typ === "radio" || typ === "file") return false;
    // A date or search box with focus is a filter (E-com lot log "from"
    // date, list searches), not an entry. Only typed text elsewhere counts.
    if (typ === "date" || typ === "time" || typ === "datetime-local" || typ === "search") return viewTyped(ae);
    if (ae.tagName === "SELECT" || String(ae.value || "").trim() !== "") return true;
    // An empty box that only has focus because the screen autofocused it
    // (Receive item box, lot station scan box) is not an entry, unless
    // something else on the screen was typed.
    return viewTyped(ae);
  }
  function viewTyped(skip) {
    var view = document.getElementById("view");
    if (!view) return false;
    var els = view.querySelectorAll("input, textarea");
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el === skip) continue;
      var t = String(el.type || "text").toLowerCase();
      if (t === "button" || t === "submit" || t === "checkbox" || t === "radio" || t === "file" || t === "hidden" || t === "date" || t === "time" || t === "datetime-local" || t === "search") continue;
      var v = String(el.value || "").trim();
      if (v !== "" && el.value !== el.defaultValue) return true;
    }
    return false;
  }

  function closeDrawer() {
    var n = document.getElementById("nav");
    var b = document.getElementById("navBackdrop");
    if (n) n.classList.remove("open");
    if (b) b.classList.remove("show");
  }

  function drawerOpen() {
    var nav = document.getElementById("nav");
    return !!(nav && nav.classList.contains("open"));
  }

  // The header button toggles the panel. Any other click while it is open
  // is outside the panel (including the dimmed backdrop) and closes it.
  function onDrawerOutside(e) {
    if (!drawerOpen()) return;
    var t = e.target;
    if (t && t.nodeType !== 1) t = t.parentElement;
    if (!t || !t.closest) return;
    if (t.closest("#nav") || t.closest("#navToggle")) return;
    closeDrawer();
  }

  function onDrawerKey(e) {
    if (!drawerOpen()) return;
    if (e.key !== "Escape" && e.key !== "Esc") return;
    closeDrawer();
  }

  // Menu items that open a module screen: the tool they open.
  var NAV_BTN_TOOL = {
    "svc-nav": "services", "dh-nav": "health", "sf-nav": "sps", "shs-nav": "shipments", "ens-nav": "noscan", "mfg-hist-nav": "hist",
    "mfg-up-nav": "upload", "btr-nav": "batchrec", "sqf-nav": "sqftasks", "coa-nav": "coalib", "fa-nav": "fulfillerr",
    "qa-nav": "qacheck", "fgl-nav": "fglots", "obr-nav": "trailer", "awo-nav": "prodorders",
    "trc-nav-use": "trUse", "trc-nav-ship": "trShip", "trc-nav-qa": "trQa", "trc-nav-mix": "trMix", "trc-nav-pmac": "trPmac",
    "trc-nav-move": "trMove", "trc-nav-trace": "trace", "trc-nav-labels": "trLabels", "trc-nav-elog-ful": "trElog", "trc-nav-elog-qa": "trElog"
  };
  var NAV_GO_TOOL = { ordersretail: "ordersRetail", ordersecom: "ordersEcom" };
  function navTool(btn) {
    var t = NAV_BTN_TOOL[btn.id] || "";
    if (!t) {
      var m = (btn.getAttribute("onclick") || "").match(/UI_go\('([^']+)'\)/);
      if (m) t = NAV_GO_TOOL[m[1]] || toolIdForGo(m[1]);
    }
    return t;
  }
  function navOwner(btn) {
    var t = navTool(btn);
    return t && OWNER[t] ? OWNER[t] : "";
  }
  function deptOfNav(btn) {
    if (!btn) return "";
    var own = navOwner(btn);
    if (own) return own;
    if (MOVED_BTN[btn.id]) return MOVED_BTN[btn.id];
    var mv = (btn.getAttribute("onclick") || "").match(/UI_go\('([^']+)'\)/);
    if (mv && MOVED_TAB[mv[1]]) return MOVED_TAB[mv[1]];
    var raw = deptOfNavRaw(btn);
    raw = NEW_HOME[raw] || raw;
    return liveDept(raw) || raw;
  }
  function deptOfNavRaw(btn) {
    if (!btn) return "";
    if (btn.id === "svc-nav") return "recv";
    if (btn.id === "dh-nav") return "ops";
    if (btn.id === "sf-nav") return "purch";
    if (btn.id === "shs-nav") return "ship";
    if (btn.id === "mfg-hist-nav" || btn.id === "mfg-up-nav" || btn.id === "btr-nav") return "mixing";
    if (btn.id === "sqf-nav" || btn.id === "coa-nav") return "qa";
    if (btn.id === "fa-nav") return "ful";
    if (btn.id === "mp-nav-entry" || btn.id === "mp-nav-log") return "mixing";
    // v322: menu items that lit no tab.
    if (btn.id === "awo-nav") return "mixing";
    if (btn.id === "qa-nav") return "qa";
    if (btn.id === "fgl-nav") return "prod";
    var trcHome = {
      "trc-nav-use": "ful",
      "trc-nav-ship": "ful",
      "trc-nav-recv": "recv",
      "trc-nav-qa": "qa",
      "trc-nav-mix": "mixing",
      "trc-nav-pmac": "pmac",
      "trc-nav-move": "inv",
      "trc-nav-trace": "qa",
      "trc-nav-labels": "qa",
      "trc-nav-elog-ful": "ful",
      "trc-nav-elog-qa": "qa"
    };
    if (trcHome[btn.id]) return trcHome[btn.id];
    if (btn.getAttribute("data-trc") === "1") {
      var h = btn.getAttribute("data-trc-home") || "";
      if (h === "ful") return "ful";
      if (h === "qa") return "qa";
      if (h === "mixing") return "mixing";
      if (h === "pmac") return "pmac";
      if (h === "recv") return "recv";
      if (h === "inv") return "inv";
      return "";
    }
    var m = (btn.getAttribute("onclick") || "").match(/UI_go\('([^']+)'\)/);
    if (m && TAB_DEPT[m[1]]) return TAB_DEPT[m[1]];
    return "";
  }

  function ensureRelease() {
    var nav = document.getElementById("nav");
    if (!nav || document.getElementById("dept-release")) return;
    // Wait until the real menu exists. A placeholder button too early makes
    // other modules treat an empty menu as ready and park their items at the top.
    if (!nav.querySelector(".navlabel")) return;
    var dummy = document.createElement("button");
    dummy.type = "button";
    dummy.id = "dept-release";
    dummy.className = "navitem";
    dummy.tabIndex = -1;
    dummy.setAttribute("aria-hidden", "true");
    dummy.style.display = "none";
    nav.appendChild(dummy);
  }

  function releaseOtherViews() {
    ensureRelease();
    var dummy = document.getElementById("dept-release");
    if (dummy) dummy.click();
  }

  function runTool(tool) {
    if (!tool) { toast(Lmissing()); return; }
    if (tool.go) {
      if (typeof window.UI_go === "function") window.UI_go(tool.go);
      else toast(Lmissing());
      return;
    }
    if (tool.trace) {
      if (window.TRACE && typeof TRACE.go === "function") TRACE.go(tool.trace);
      else toast(Lmissing());
      return;
    }
    if (tool.dept) { showHome(tool.dept); return; }
    var fn = tool.fn;
    if (fn === "today" && window.SIMPLE_HOME && typeof SIMPLE_HOME.open === "function") { SIMPLE_HOME.open("home"); return; }
    if (fn === "prodhub" && window.SIMPLE_HOME && typeof SIMPLE_HOME.open === "function") { SIMPLE_HOME.open("prod"); return; }
    if (fn === "svc" && window.SERVICES && typeof SERVICES.open === "function") { SERVICES.open(); return; }
    if (fn === "demandreport" && window.DEMANDREPORT && typeof DEMANDREPORT.open === "function") { DEMANDREPORT.open(); return; }
    if (fn === "hist" && window.MFGHIST && typeof MFGHIST.open === "function") { MFGHIST.open(); return; }
    if (fn === "up" && window.MFGUPLOAD && typeof MFGUPLOAD.open === "function") { MFGUPLOAD.open(); return; }
    if (fn === "sps" && window.SPSFEED && typeof SPSFEED.open === "function") { SPSFEED.open(); return; }
    if (fn === "shipments" && window.SHIPPING_SYNC && typeof SHIPPING_SYNC.open === "function") { SHIPPING_SYNC.open(); return; }
    if (fn === "noscan" && window.ECOM_NOSCAN && typeof ECOM_NOSCAN.open === "function") { ECOM_NOSCAN.open(); return; }
    if (fn === "health" && window.DATAHEALTH && typeof DATAHEALTH.open === "function") { DATAHEALTH.open(); return; }
    if (fn === "batchrec" && window.BATCHREC && typeof BATCHREC.open === "function") { BATCHREC.open(); return; }
    if (fn === "sqf" && window.SQFTASKS && typeof SQFTASKS.open === "function") { SQFTASKS.open(); return; }
    if (fn === "allergenlog" && window.ALLERGENLOG && typeof ALLERGENLOG.open === "function") { ALLERGENLOG.open(); return; }
    if (fn === "ferr" && window.FULFILL_ANALYTICS && typeof FULFILL_ANALYTICS.open === "function") { FULFILL_ANALYTICS.open(); return; }
    if (fn === "qacheck" && window.QACHECK && typeof QACHECK.open === "function") { QACHECK.open(); return; }
    if (fn === "coa" && window.COA_DOCS && typeof COA_DOCS.open === "function") { COA_DOCS.open(); return; }
    if (fn === "fglots" && window.FGLOTS && typeof FGLOTS.open === "function") { FGLOTS.open(); return; }
    if (fn === "dtfg" && window.DTFINISHED && typeof DTFINISHED.open === "function") { DTFINISHED.open(); return; }
    if (fn === "wastelog" && window.WASTELOG && typeof WASTELOG.open === "function") { WASTELOG.open(); return; }
    if (fn === "wipsnap" && window.WIPSNAP && typeof WIPSNAP.open === "function") { WIPSNAP.open(); return; }
    if (fn === "inhub" && window.INOUT_HUBS && typeof INOUT_HUBS.open === "function") { INOUT_HUBS.open("in"); return; }
    if (fn === "outhub" && window.INOUT_HUBS && typeof INOUT_HUBS.open === "function") { INOUT_HUBS.open("out"); return; }
    if (fn === "trailer" && window.OUTBOUND_RELEASE && typeof OUTBOUND_RELEASE.open === "function") { OUTBOUND_RELEASE.open(); return; }
    toast(Lmissing());
  }

  function cardHtml(id, label) {
    var tool = TOOLS[id];
    if (!tool) return "";
    return '<button type="button" class="dept-card" data-dept-tool="' + esc(id) + '">' +
      '<i class="dept-ico" data-lucide="' + esc(tool.icon) + '"></i>' +
      '<span class="dept-card-copy"><strong>' + esc(label || tx(tool.title)) + '</strong>' +
      '<span>' + esc(tx(tool.blurb)) + '</span></span></button>';
  }

  // ---- Live floor. Read-only. Same records the department screens already use.
  var ROW_CAP = 8;
  var traceState = "idle";

  function cloud() {
    try { return !!(window.DB && DB.mode === "cloud"); } catch (e) { return false; }
  }
  function dbReady() {
    return !!(window.DB && typeof DB.items === "function");
  }
  function arr(fn) {
    try { var v = fn(); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function num(v) {
    var n = parseFloat(String(v == null ? "" : v).replace(/,/g, ""));
    return isNaN(n) ? 0 : n;
  }
  function fmt(n) {
    var x = Number(n);
    if (isNaN(x)) x = 0;
    return (Math.round(x * 100) / 100).toLocaleString();
  }
  function slcDay(ts) {
    if (!ts) return "";
    var d = new Date(ts);
    if (isNaN(d.getTime())) return "";
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
    } catch (e) { return d.toISOString().slice(0, 10); }
  }
  function slcToday() { return slcDay(new Date().toISOString()); }
  // Date-only fields (production log, fulfillment daily, retail pallets) are
  // stored with the UTC day the rest of the app writes on those screens.
  function screenDay() { return new Date().toISOString().slice(0, 10); }
  function shiftDay(iso, n) {
    var p = String(iso || "").split("-");
    if (p.length < 3) return "";
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function dueISO(d) {
    if (!d) return "";
    d = String(d).trim();
    var m = d.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + "-" + m[2] + "-" + m[3];
    m = d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return m[3] + "-" + ("0" + m[1]).slice(-2) + "-" + ("0" + m[2]).slice(-2);
    return "";
  }
  function poKey(s) {
    return String(s || "").toUpperCase().replace(/\s+/g, "").replace(/-\d{2}$/, "");
  }
  function linesOf(po) {
    try {
      var l = typeof po.lines === "string" ? JSON.parse(po.lines || "[]") : (po.lines || []);
      return Array.isArray(l) ? l : [];
    } catch (e) { return []; }
  }
  function pill(text, cls) {
    return '<span class="df-pill ' + cls + '">' + esc(text) + "</span>";
  }
  function jump(toolId) {
    if (!toolId) return "";
    return '<button type="button" class="dept-jump" data-dept-tool="' + esc(toolId) + '">' +
      esc(tx({ en: "Open", es: "Abrir", pt: "Abrir" })) + "</button>";
  }
  function stat(n, label, tone) {
    return '<div class="card dept-stat' + (tone ? " dept-" + tone : "") + '"><div class="dept-n">' + esc(n) +
      '</div><div class="dept-l">' + esc(label) + "</div></div>";
  }
  function statRow(cards) {
    return '<div class="dept-statrow">' + cards.join("") + "</div>";
  }
  function panel(title, body, span, toolId) {
    return '<div class="card dept-span' + (span || 2) + '"><div class="df-head"><h2 class="sub2">' + title + "</h2>" +
      jump(toolId) + "</div>" + body + "</div>";
  }
  function foldPanel(title, body, span, toolId) {
    return '<details class="card dept-fold dept-span' + (span || 2) + '"><summary><span class="sub2">' + title + "</span>" +
      jump(toolId) + "</summary>" + body + "</details>";
  }
  function poNoteClass(label) {
    var s = String(label || "").toLowerCase();
    if (s.indexOf("awaiting payment") >= 0) return "fc-pay";
    if (s.indexOf("pre-production") >= 0 || s.indexOf("preproduction") >= 0) return "fc-pre";
    if (s.indexOf("closed") >= 0) return "fc-closed";
    return "fc-note";
  }
  function sub(text) {
    return '<p class="df-sub">' + esc(text) + "</p>";
  }
  function empty(text) {
    return '<p class="df-empty">' + esc(text) + "</p>";
  }
  function dfTable(cols, rows) {
    if (!rows.length) return "";
    var head = "<tr>" + cols.map(function (c) {
      return "<th" + (c.right ? ' class="right"' : "") + ">" + esc(c.h) + "</th>";
    }).join("") + "</tr>";
    var body = rows.map(function (r, i) {
      var hide = i >= ROW_CAP ? ' data-dept-extra="1" hidden' : "";
      return "<tr" + hide + ">" + r.map(function (cell, j) {
        return "<td" + (cols[j] && cols[j].right ? ' class="right"' : "") + ">" + cell + "</td>";
      }).join("") + "</tr>";
    }).join("");
    var more = rows.length > ROW_CAP
      ? '<button type="button" class="df-more" onclick="DEPT.more(this)">' +
        esc(tx({ en: "Show all " + rows.length, es: "Ver los " + rows.length, pt: "Ver todos os " + rows.length })) + "</button>"
      : "";
    return '<div class="df-scroll"><table class="df"><thead>' + head + "</thead><tbody>" + body + "</tbody></table></div>" + more;
  }
  function notLoaded() {
    return panel(tx({ en: "Live data", es: "Datos en vivo", pt: "Dados ao vivo" }),
      empty(tx({ en: "Inventory data is not loaded yet.", es: "Los datos aun no cargan.", pt: "Os dados ainda nao carregaram." })), 4, "");
  }

  function stockSplit() {
    var out = [], low = [];
    arr(function () { return DB.items(); }).forEach(function (it) {
      if (!it || !(Number(it.reorder) > 0)) return;
      var oh = null;
      try { oh = DB.availableOnHand ? DB.availableOnHand(it.id) : DB.onHand(it.id); } catch (e) { oh = null; }
      if (oh == null || oh !== oh) return;
      if (oh <= 0) out.push({ it: it, oh: oh });
      else if (oh < Number(it.reorder)) low.push({ it: it, oh: oh });
    });
    out.sort(function (a, b) { return String(a.it.name || "").localeCompare(String(b.it.name || "")); });
    low.sort(function (a, b) {
      return (Number(b.it.reorder) - b.oh) - (Number(a.it.reorder) - a.oh);
    });
    return { out: out, low: low };
  }
  function stockRows(list, kind) {
    return list.map(function (r) {
      var it = r.it;
      var gap = Math.max(0, (Number(it.reorder) || 0) - r.oh);
      return [
        '<div class="df-name">' + esc(it.name || it.code || "") + '</div><div class="df-meta">' + esc(it.code || it.id || "") + "</div>",
        "<b>" + fmt(r.oh) + "</b> " + esc(it.unit || ""),
        fmt(it.reorder),
        pill(kind === "out" ? "OUT" : "LOW", kind === "out" ? "df-out" : "df-low") +
          (gap ? '<div class="df-meta">' + fmt(gap) + " short</div>" : "")
      ];
    });
  }
  function quarantineRows() {
    var hold = [];
    var items = arr(function () { return DB.items(); });
    ["QA-HOLD", "QUARANTINE", "RETURNS-HOLD"].forEach(function (z) {
      items.forEach(function (i) {
        var q = 0;
        try { q = Number(DB.atLoc(i.id, z)) || 0; } catch (e) { q = 0; }
        if (q > 0) hold.push({ name: i.name || i.code || i.id, code: i.code || i.id, unit: i.unit || "", zone: z, qty: q });
      });
    });
    hold.sort(function (a, b) { return b.qty - a.qty || String(a.name).localeCompare(String(b.name)); });
    return hold;
  }
  function openSupplierPos() {
    var rlog = arr(function () { return DB.receivingLog(); });
    var out = [];
    var spos = arr(function () { return DB.supplierPos(); });
    spos.forEach(function (po) {
      var derived = null;
      try { if (window.POSTATUS && POSTATUS.derive) derived = POSTATUS.derive(po, rlog, spos); } catch (e) { derived = null; }
      if (derived && derived.status !== "open" && derived.status !== "partial") return;
      if (!derived && /\b(cancel+ed|cancel|void(ed)?)\b/i.test(String(po.notes || ""))) return;
      var raw = linesOf(po);
      var openLines = [];
      var outstanding = 0;
      raw.forEach(function (l, i) {
        var recv = derived && derived.lines && derived.lines[i] ? !!derived.lines[i].recv : !!(l.recv || l.received === true);
        if (recv) return;
        var q = num(l.qty || l.quantity);
        outstanding += q;
        openLines.push({
          desc: l.desc || l.description || l.product || l.item || l.item_no || "Line",
          qty: l.qty || l.quantity || "",
          uom: l.uom || l.unit_of_measure || "",
          ship: String(l.ship || l.ship_date || l.expected || l.eta || "").slice(0, 10)
        });
      });
      if (raw.length && !openLines.length) return;
      var expect = openLines.map(function (l) { return l.ship; }).filter(Boolean).sort()[0] || String(po.expected || "").slice(0, 10);
      var chip = "";
      try { if (window.POSTATUS && POSTATUS.statusLabel) chip = POSTATUS.statusLabel(po.notes); } catch (eChip) { chip = ""; }
      out.push({
        num: po.po_num || po.id || "",
        vendor: po.vendor || "",
        date: String(po.po_date || po.created_at || "").slice(0, 10),
        expect: expect,
        lines: openLines,
        outstanding: outstanding,
        nLines: openLines.length,
        partial: !!(derived && derived.status === "partial"),
        statusLabel: chip
      });
    });
    arr(function () { return DB.purchaseOrders(); }).forEach(function (po) {
      var st = String(po.status || "").toLowerCase();
      if (st !== "ordered" && st !== "partial") return;
      var openLines = [];
      var outstanding = 0;
      (po.lines || []).forEach(function (l) {
        var open = (Number(l.qty) || 0) - (Number(l.received) || 0);
        if (!(open > 0)) return;
        outstanding += open;
        var name = l.item_id;
        try {
          var items = DB.items() || [];
          for (var i = 0; i < items.length; i++) if (items[i].id === l.item_id) { name = items[i].name || name; break; }
        } catch (e) {}
        openLines.push({ desc: name || "Line", qty: open, uom: "", ship: String(po.expected || "").slice(0, 10) });
      });
      if (!openLines.length) return;
      var vendor = po.supplier || "";
      try { if (DB.supplierName) vendor = DB.supplierName(po.supplier) || vendor; } catch (e2) {}
      out.push({
        num: po.id || "", vendor: vendor, date: String(po.created || "").slice(0, 10),
        expect: String(po.expected || "").slice(0, 10), lines: openLines,
        outstanding: outstanding, nLines: openLines.length, legacy: true
      });
    });
    out.sort(function (a, b) { return String(a.expect || "9999").localeCompare(String(b.expect || "9999")) || String(a.num).localeCompare(String(b.num)); });
    return out;
  }
  function poTable(list) {
    return dfTable(
      [{ h: "PO" }, { h: "Vendor" }, { h: "Expected" }, { h: "Still open", right: true }],
      list.map(function (r) {
        var bits = r.lines.slice(0, 3).map(function (l) {
          var q = l.qty === "" || l.qty == null ? "" : fmt(num(l.qty)) || esc(l.qty);
          return esc(l.desc) + (l.qty !== "" && l.qty != null ? " · " + (typeof l.qty === "number" ? fmt(l.qty) : esc(l.qty)) + (l.uom ? " " + esc(l.uom) : "") : "");
        });
        var extra = r.lines.length > 3 ? '<div class="df-meta">+' + (r.lines.length - 3) + " more</div>" : "";
        return [
          "<b>" + esc(r.num || "-") + "</b>" +
            (r.partial ? ' <span class="pill partial fc-chip fc-partial">Partially received</span>' : "") +
            (r.statusLabel ? ' <span class="pill status fc-chip ' + poNoteClass(r.statusLabel) + '">' + esc(r.statusLabel) + "</span>" : "") +
            (r.legacy ? '<div class="df-meta">Legacy PO</div>' : ""),
          esc(r.vendor || "-"),
          esc(r.expect || "-"),
          "<b>" + fmt(r.outstanding) + "</b>" + '<div class="df-meta">' + r.nLines + (r.nLines === 1 ? " line" : " lines") + "</div>" +
            bits.map(function (s) { return "<div>" + s + "</div>"; }).join("") + extra
        ];
      })
    );
  }
  function recentReceipts() {
    return arr(function () { return DB.receivingLog(); }).slice().sort(function (a, b) {
      return String(b.recv_date || b.created_at || "").localeCompare(String(a.recv_date || a.created_at || ""));
    });
  }
  function recentReturns() {
    return arr(function () { return DB.returnsLog ? DB.returnsLog() : []; }).slice().sort(function (a, b) {
      return String(b.return_date || b.created_at || "").localeCompare(String(a.return_date || a.created_at || ""));
    });
  }
  function sdExpDate(s) {
    s = String(s || "").trim();
    var m;
    if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) return new Date(+m[3], +m[1] - 1, +m[2]);
    if ((m = s.match(/^(\d{1,2})\/(\d{4})$/))) return new Date(+m[2], +m[1] - 1, 28);
    if ((m = s.match(/^(\d{4})$/))) return new Date(+m[1], 11, 31);
    var d = new Date(s);
    return isNaN(d) ? null : d;
  }
  function sdDays(s) {
    var d = sdExpDate(s);
    return d ? Math.round((d - Date.now()) / 864e5) : null;
  }
  function sdFlag(x) {
    var days = sdDays(x.exp), t = String(x.type || "").toLowerCase();
    if (t.indexOf("off") >= 0) return "OFF-FLAVOR";
    if (days != null && days < 0) return "EXPIRED";
    if (days != null && days <= 120) return "SHORT-DATED";
    if (t.indexOf("discont") >= 0) return "DISCONTINUED";
    return "OK";
  }
  function shortDated() {
    var seed = (typeof window !== "undefined" && window.SHORTDATED_SEED) ? window.SHORTDATED_SEED : [];
    return seed.map(function (x) {
      var flag = sdFlag(x);
      var disp = "Open";
      try { if (DB.kvGet) disp = DB.kvGet("sd:" + x.id) || "Open"; } catch (e) {}
      return {
        flavor: x.flavor, size: x.size, exp: x.exp, type: x.type,
        bags: num(String(x.bags).replace(/[^0-9.]/g, "")),
        flag: flag, disp: disp, days: sdDays(x.exp)
      };
    }).filter(function (r) { return r.flag !== "OK"; });
  }
  function fgOnHand() {
    var bag4 = 0, bag15 = 0, rows = [];
    arr(function () { return DB.items(); }).forEach(function (i) {
      if (i.category !== "bag4" && i.category !== "bag15") return;
      var oh = 0;
      var held = 0;
      try { oh = Number(DB.availableOnHand ? DB.availableOnHand(i.id) : DB.onHand(i.id)) || 0; } catch (e) { oh = 0; }
      try { held = Number(DB.heldOnHand ? DB.heldOnHand(i.id) : 0) || 0; } catch (e2) { held = 0; }
      if (i.category === "bag4") bag4 += oh; else bag15 += oh;
      if (oh > 0 || held > 0) rows.push({ name: i.name || i.flavor || i.code, code: i.code || i.id, unit: i.unit || "", oh: oh, held: held, cat: i.category });
    });
    rows.sort(function (a, b) { return b.oh - a.oh; });
    return { bag4: bag4, bag15: bag15, rows: rows };
  }
  function buyRows() {
    return stockSplit().out.concat(stockSplit().low).map(function (r) {
      var onOrder = 0;
      try { onOrder = DB.onOrder ? Number(DB.onOrder(r.it.id)) || 0 : 0; } catch (e) { onOrder = 0; }
      return { it: r.it, oh: r.oh, gap: Math.max(0, (Number(r.it.reorder) || 0) - r.oh), onOrder: onOrder };
    });
  }
  function orderShipped(o) {
    if (window.SPSMap && typeof SPSMap.isSpsOrder === "function" && SPSMap.isSpsOrder(o)) return false;
    var t = String((o && o.tracking) || "").trim();
    return !!t && !/^ip$/i.test(t) && /(1z|\d{3,}|pick|deliver|ship|xpo|estes|fedex|ups|odfl|r\+l|saia|old dominion)/i.test(t);
  }
  function laneOfOrder(o) {
    try {
      if (window.ORDER_LANE && typeof ORDER_LANE.channel === "function") {
        return ORDER_LANE.channel(o) === "retail" ? "retail" : "ecom";
      }
    } catch (e) {}
    return "ecom";
  }
  function laneOfDemand(line) {
    try {
      if (window.ORDER_LANE && typeof ORDER_LANE.demandChannel === "function") {
        return ORDER_LANE.demandChannel(line) === "ecom" ? "ecom" : "retail";
      }
    } catch (e2) {}
    return "retail";
  }
  function openToShip() {
    return arr(function () { return DB.orders(); }).filter(function (o) {
      var st = String((o && o.status) || "Open");
      if (st === "Complete" || st === "Test") return false;
      return !orderShipped(o);
    }).sort(function (a, b) { return String(b.created_at || "").localeCompare(String(a.created_at || "")); });
  }
  function pulledRows() {
    var orders = arr(function () { return DB.orders(); });
    var by = {};
    arr(function () { return DB.demandLines ? DB.demandLines() : []; }).forEach(function (l) {
      var k = poKey(l.po);
      if (!k) return;
      (by[k] = by[k] || []).push(l);
    });
    var known = {};
    var rows = orders.map(function (o) {
      var a = poKey(o.customer_po), b = poKey(o.order_id);
      if (a) known[a] = 1;
      if (b) known[b] = 1;
      var lines = [];
      [a, b].forEach(function (k) { if (k && by[k]) lines = lines.concat(by[k]); });
      var flavors = {};
      lines.forEach(function (l) {
        var f = String(l.flavor || "").replace(/^UNMAPPED:\s*/i, "");
        if (f) flavors[f] = (flavors[f] || 0) + (Number(l.bags) || Number(l.cases) || 0);
      });
      var flav = Object.keys(flavors).sort(function (x, y) { return flavors[y] - flavors[x]; }).slice(0, 3).join(", ");
      return {
        day: slcDay(o.created_at), customer: o.customer || "", po: o.customer_po || o.order_id || "",
        status: o.status || "Open", ship: o.ship_date || o.invoice_date || "", flavors: flav,
        channel: laneOfOrder(o)
      };
    }).filter(function (r) { return r.day; });
    var groups = {};
    arr(function () { return DB.demandLines ? DB.demandLines() : []; }).forEach(function (l) {
      var k = poKey(l.po);
      if (!k || known[k]) return;
      var g = groups[k] || (groups[k] = { day: "", at: l.created_at || "", customer: l.partner || "", po: l.po || "", status: l.status || "Open", ship: l.due_date || "", flavors: {}, source: l.source || "", imported_by: l.imported_by || "", notes: l.notes || "" });
      if ((l.created_at || "") < (g.at || "\uffff")) g.at = l.created_at || g.at;
      var f = String(l.flavor || "").replace(/^UNMAPPED:\s*/i, "");
      if (f) g.flavors[f] = (g.flavors[f] || 0) + (Number(l.bags) || Number(l.cases) || 0);
      if (l.due_date) g.ship = l.due_date;
    });
    Object.keys(groups).forEach(function (k) {
      var g = groups[k];
      var flav = Object.keys(g.flavors).sort(function (a, b) { return g.flavors[b] - g.flavors[a]; }).slice(0, 3).join(", ");
      rows.push({
        day: slcDay(g.at), customer: g.customer, po: g.po, status: g.status || "Open", ship: g.ship || "", flavors: flav,
        channel: laneOfDemand({ source: g.source, partner: g.customer, imported_by: g.imported_by, notes: g.notes })
      });
    });
    return rows;
  }
  function pullTable(rows) {
    return dfTable(
      [{ h: "Customer" }, { h: "PO" }, { h: "Status" }, { h: "Flavors" }],
      rows.map(function (r) {
        var low = String(r.status || "Open").toLowerCase();
        var cls = low === "open" ? "df-open" : (low === "shipped" ? "df-ship" : "df-done");
        return [
          '<div class="df-name">' + esc(r.customer || "-") + "</div>",
          "<b>" + esc(r.po || "-") + "</b>",
          pill(r.status || "Open", cls),
          esc(r.flavors || "-")
        ];
      })
    );
  }
  function openDemand() {
    return arr(function () { return DB.demandLines ? DB.demandLines() : []; }).filter(function (r) {
      if (window.MAKE_PLAN && typeof MAKE_PLAN.classifyLine === "function") return MAKE_PLAN.classifyLine(r, new Date()).keep;
      if (window.SPSMap && typeof SPSMap.countsForBuild === "function") return SPSMap.countsForBuild(r);
      return (r.status || "Open") === "Open";
    }).slice().sort(function (a, b) {
      return (dueISO(a.due_date) || "9999").localeCompare(dueISO(b.due_date) || "9999") || String(a.partner || "").localeCompare(String(b.partner || ""));
    });
  }
  function ecomShort() {
    var q = {};
    arr(function () { return DB.ecomDemand ? DB.ecomDemand() : []; }).forEach(function (r) {
      if (!r || !r.flavor) return;
      q[r.flavor] = (q[r.flavor] || 0) + (Number(r.bags) || 0);
    });
    var oh = {};
    arr(function () { return DB.items(); }).forEach(function (i) {
      if (i.category !== "bag4" && i.category !== "bag15") return;
      var fl = i.flavor || "";
      if (!fl) return;
      var n = 0;
      try { n = Number(DB.availableOnHand ? DB.availableOnHand(i.id) : DB.onHand(i.id)) || 0; } catch (e) { n = 0; }
      oh[fl] = (oh[fl] || 0) + n;
    });
    return Object.keys(q).map(function (fl) {
      return { flavor: fl, demand: q[fl], oh: oh[fl] || 0, short: Math.max(0, q[fl] - (oh[fl] || 0)) };
    }).filter(function (x) { return x.demand > 0; }).sort(function (a, b) { return b.short - a.short || b.demand - a.demand; });
  }
  function outputToday() {
    var day = screenDay();
    return arr(function () { return DB.productionOutput ? DB.productionOutput() : []; }).filter(function (r) {
      return String(r.prod_date || "").slice(0, 10) === day;
    });
  }
  function machines() {
    return arr(function () { return DB.lineStatus ? DB.lineStatus() : []; }).slice().sort(function (a, b) {
      var area = String(a.area || "").localeCompare(String(b.area || ""));
      return area || ((Number(a.sort) || 0) - (Number(b.sort) || 0));
    });
  }
  function openProdOrders() {
    var custom = arr(function () { return DB.prodOrdersCustom ? DB.prodOrdersCustom() : []; });
    var seeded = (window.PROD_ORDERS || []).slice();
    var stages = { Open: 1, Mixing: 1, Labels: 1, Packaged: 1, "P-Mac": 1, Done: 1 };
    var all = custom.concat(seeded);
    all.forEach(function (o) {
      var st = "Open";
      try { st = (DB.kvGet && DB.kvGet("po:" + o.po)) || "Open"; } catch (e) { st = "Open"; }
      o._stage = stages[st] ? st : "Open";
    });
    return all.filter(function (o) { return o._stage !== "Done"; }).sort(function (a, b) {
      return String(a.deadline || a.date || "9999").localeCompare(String(b.deadline || b.date || "9999"));
    });
  }
  function allenReorder() {
    if (!window.ALLEN_REORDER || !window.ALLEN_CALC || !window.DB) return [];
    var rows = [];
    (ALLEN_REORDER.tiers || []).forEach(function (tier) {
      (tier.flavors || []).forEach(function (f) {
        var p4 = 0, p15 = 0, bins = 0;
        try {
          p4 = (Number(DB.availableOnHand ? DB.availableOnHand("BAG4-" + f.code) : DB.onHand("BAG4-" + f.code)) || 0) / 2500;
          p15 = (Number(DB.availableOnHand ? DB.availableOnHand("BAG15-" + f.code) : DB.onHand("BAG15-" + f.code)) || 0) / 6250;
          var ov4 = DB.kvGet ? DB.kvGet("arp4oz:" + f.code) : null;
          var ov15 = DB.kvGet ? DB.kvGet("arp15oz:" + f.code) : null;
          var bm = DB.kvGet ? DB.kvGet("arbm:" + f.code) : null;
          if (ov4 != null && String(ov4).trim() !== "") p4 = Number(ov4) || 0;
          if (ov15 != null && String(ov15).trim() !== "") p15 = Number(ov15) || 0;
          if (bm != null && String(bm).trim() !== "") bins = Number(bm) || 0;
        } catch (e) {}
        var r = ALLEN_CALC(f, p4, p15, bins);
        if (r && r.triggered) rows.push(r);
      });
    });
    rows.sort(function (a, b) { return (b.binsToOrder || 0) - (a.binsToOrder || 0); });
    return rows;
  }
  function traceLabels() {
    try {
      var st = window.TRACE && TRACE._state ? TRACE._state() : null;
      if (!st || !st.labels) return [];
      return Object.keys(st.labels).map(function (k) { return st.labels[k]; });
    } catch (e) { return []; }
  }
  function heldLabels() {
    return traceLabels().filter(function (l) {
      if (!l) return false;
      var s = String(l.status || "").toUpperCase();
      if (s === "EMPTY" || s === "SHIPPED") return false;
      var loc = String(l.location || "").toUpperCase();
      return s === "HOLD" || s === "REJECTED" || s === "QUARANTINE" || s === "QA-HOLD" || loc === "QUARANTINE" || loc === "QA-HOLD";
    });
  }
  function ensureTrace() {
    if (traceState === "loading" || traceState === "ready" || traceState === "err") return;
    if (!window.TRACE || typeof TRACE._load !== "function") { traceState = "err"; return; }
    if (traceLabels().length) { traceState = "ready"; return; }
    traceState = "loading";
    TRACE._load().then(function () {
      traceState = "ready";
      if (homeId === "qa") paintHome(true);
    }).catch(function () {
      traceState = "err";
      if (homeId === "qa") paintHome(true);
    });
  }
  function qFails(logs) {
    return logs.filter(function (l) {
      if (l.fe === "Fail" || l.nfe === "Fail" || l.ss === "Fail") return true;
      return String(l.checked || "").toLowerCase() === "no";
    });
  }
  function seasLots() {
    var today = screenDay();
    var lots = arr(function () { return DB.seasLots ? DB.seasLots() : []; }).slice().sort(function (a, b) {
      return String(a.exp || "9999").localeCompare(String(b.exp || "9999"));
    });
    var quar = 0, exp = 0, lbs = 0;
    lots.forEach(function (l) {
      lbs += Number(l.weight) || 0;
      if (l.status === "Quarantine") quar++;
      var e = String(l.exp || "").slice(0, 10);
      if (e && e < today && l.status !== "Quarantine") exp++;
    });
    return { lots: lots, quar: quar, exp: exp, lbs: lbs };
  }
  function seedLots() {
    var lots = arr(function () { return DB.seedLots ? DB.seedLots() : []; }).slice().sort(function (a, b) {
      return String(b.received_date || b.received_at || b.created_at || "").localeCompare(String(a.received_date || a.received_at || a.created_at || ""));
    });
    var quar = 0, lbs = 0;
    lots.forEach(function (l) {
      lbs += Number(l.weight) || 0;
      if (l.status === "Quarantine") quar++;
    });
    return { lots: lots, quar: quar, lbs: lbs };
  }

  function liveRecv() {
    var pos = openSupplierPos();
    var receipts = recentReceipts();
    var day = screenDay();
    var todayN = receipts.filter(function (r) { return String(r.recv_date || "").slice(0, 10) === day; }).length;
    var hold = quarantineRows();
    var rets = recentReturns();
    var outstanding = pos.reduce(function (s, r) { return s + r.outstanding; }, 0);
    var holdQty = hold.reduce(function (s, r) { return s + r.qty; }, 0);
    return statRow([
      stat(fmt(pos.length), tx({ en: "Open inbound POs", es: "OC abiertas", pt: "OCs abertas" }), pos.length ? "warn" : ""),
      stat(fmt(outstanding), tx({ en: "Qty still open", es: "Cantidad abierta", pt: "Qtd ainda aberta" })),
      stat(fmt(todayN), tx({ en: "Receipts dated today", es: "Recibos de hoy", pt: "Recebimentos de hoje" })),
      stat(fmt(hold.length), tx({ en: "Quarantine lines", es: "Lineas en cuarentena", pt: "Linhas em quarentena" }), hold.length ? "bad" : "")
    ]) +
      panel(tx({ en: "Open inbound", es: "Entrada abierta", pt: "Entrada aberta" }),
        pos.length ? sub(pos.length + " open " + (pos.length === 1 ? "PO" : "POs") + ". Received and closed stay off this list.") + poTable(pos)
          : empty(tx({ en: "No open inbound POs.", es: "No hay ordenes de compra abiertas.", pt: "Nao ha ordens de compra abertas." })),
        2, "expreceipts") +
      panel(tx({ en: "Recent receipts", es: "Recibos recientes", pt: "Recebimentos recentes" }),
        receipts.length ? dfTable(
          [{ h: "Date" }, { h: "Supplier" }, { h: "PO" }, { h: "Qty", right: true }],
          receipts.map(function (r) {
            var cond = r.condition && r.condition !== "Good" ? pill(r.condition, r.condition === "Damaged" || r.condition === "Hold" ? "df-out" : "df-low") : "";
            return [
              esc(String(r.recv_date || "").slice(0, 10) || "-"),
              '<div class="df-name">' + esc(r.supplier || "-") + "</div>" + (r.contents ? '<div class="df-meta">' + esc(r.contents) + "</div>" : ""),
              esc(r.po_num || "-") + (cond ? "<div>" + cond + "</div>" : ""),
              r.qty_received != null && r.qty_received !== "" ? fmt(r.qty_received) : "-"
            ];
          })
        ) : empty(tx({ en: "No receiving log rows yet.", es: "Aun no hay recibos.", pt: "Ainda nao ha recebimentos." })),
        2, "recvlog") +
      panel(tx({ en: "Quarantine", es: "Cuarentena", pt: "Quarentena" }),
        hold.length ? sub(fmt(holdQty) + " on hold in RETURNS-HOLD, QA-HOLD, or QUARANTINE. Not available to ship.") + dfTable(
          [{ h: "Item" }, { h: "Zone" }, { h: "Qty", right: true }],
          hold.map(function (r) {
            return ['<div class="df-name">' + esc(r.name) + '</div><div class="df-meta">' + esc(r.code) + "</div>", esc(r.zone), "<b>" + fmt(r.qty) + "</b> " + esc(r.unit)];
          })
        ) : empty(tx({ en: "Nothing is sitting in quarantine.", es: "Nada esta en cuarentena.", pt: "Nada esta em quarentena." })),
        2, "quarantine") +
      panel(tx({ en: "Recent returns", es: "Devoluciones recientes", pt: "Devolucoes recentes" }),
        rets.length ? dfTable(
          [{ h: "Date" }, { h: "Who" }, { h: "Product" }, { h: "Qty", right: true }],
          rets.map(function (r) {
            var who = r.channel === "ecom" ? (r.marketplace || "E-com") : (r.customer || "-");
            return [
              esc(String(r.return_date || r.created_at || "").slice(0, 10) || "-"),
              esc(who),
              esc(r.product || r.item_code || "-") + (r.disposition ? '<div class="df-meta">' + esc(r.disposition) + "</div>" : ""),
              fmt(r.qty)
            ];
          })
        ) : empty(tx({ en: "No returns logged.", es: "No hay devoluciones.", pt: "Nao ha devolucoes." })),
        2, "returns");
  }

  function liveInv() {
    var split = stockSplit();
    var fg = fgOnHand();
    var sd = shortDated().filter(function (r) { return r.flag !== "DISCONTINUED" || r.disp === "Open"; });
    var action = sd.filter(function (r) { return r.disp === "Open" && r.flag !== "OK"; });
    var cols = [{ h: "Item" }, { h: "On hand", right: true }, { h: "Reorder", right: true }, { h: "" }];
    var openR = recentReturns().filter(function (r) {
      if (window.RETURNS_WF && RETURNS_WF.isOpenRow) return RETURNS_WF.isOpenRow(r);
      return String(r.status || "") === "held" || Number(r.qty_hold) > 0;
    });
    return statRow([
      stat(fmt(split.out.length), tx({ en: "Out of stock", es: "Agotado", pt: "Esgotado" }), split.out.length ? "bad" : ""),
      stat(fmt(split.low.length), tx({ en: "Low stock", es: "Stock bajo", pt: "Estoque baixo" }), split.low.length ? "warn" : ""),
      stat(fmt(fg.bag4), tx({ en: "4oz available", es: "4oz disponible", pt: "4oz disponivel" })),
      stat(fmt(fg.bag15), tx({ en: "1.5oz available", es: "1.5oz disponible", pt: "1.5oz disponivel" }))
    ]) +
      panel(tx({ en: "Open returns", es: "Devoluciones abiertas", pt: "Devolucoes abertas" }),
        openR.length ? sub(openR.length + " held for Adriana. Release, scrap, or other from Returns.") + dfTable(
          [{ h: "Date" }, { h: "Item" }, { h: "Held", right: true }],
          openR.slice(0, 8).map(function (r) {
            return [
              esc(String(r.return_date || r.created_at || "").slice(0, 10) || "-"),
              esc(r.product || r.item_code || "-"),
              fmt(r.qty_hold || r.qty)
            ];
          })
        ) : empty(tx({ en: "No returns are sitting on hold.", es: "No hay devoluciones retenidas.", pt: "Nao ha devolucoes retidas." })),
        2, "returns") +
      panel(tx({ en: "Out of stock", es: "Agotado", pt: "Esgotado" }),
        split.out.length ? sub("Reorder point set and on-hand at zero.") + dfTable(cols, stockRows(split.out, "out"))
          : empty(tx({ en: "Nothing is out of stock.", es: "Nada esta agotado.", pt: "Nada esta esgotado." })),
        2, "alerts") +
      panel(tx({ en: "Low stock", es: "Stock bajo", pt: "Estoque baixo" }),
        split.low.length ? sub("Above zero and under the reorder point.") + dfTable(cols, stockRows(split.low, "low"))
          : empty(tx({ en: "Nothing is under its reorder point.", es: "Nada esta bajo su punto de reorden.", pt: "Nada esta abaixo do ponto de reposicao." })),
        2, "dash") +
      foldPanel(tx({ en: "Finished goods on hand", es: "Producto terminado", pt: "Produto acabado" }),
        fg.rows.length ? dfTable(
          [{ h: "Item" }, { h: "Size" }, { h: "On hand", right: true }],
          fg.rows.map(function (r) {
            return ['<div class="df-name">' + esc(r.name) + '</div><div class="df-meta">' + esc(r.code) + "</div>", r.cat === "bag4" ? "4oz" : "1.5oz", "<b>" + fmt(r.oh) + "</b> " + esc(r.unit) + (r.held > 0 ? '<div class="df-meta">' + fmt(r.held) + " held</div>" : "")];
          })
        ) : empty(tx({ en: "No finished bags on hand.", es: "No hay bolsas terminadas.", pt: "Nao ha sacos prontos." })),
        2, "finbags") +
      panel(tx({ en: "Short-dated", es: "Short-dated", pt: "Short-dated" }),
        action.length ? sub(action.length + " flagged with disposition still Open. Short-dated is within 120 days.") + dfTable(
          [{ h: "Item" }, { h: "Bags", right: true }, { h: "Flag" }, { h: "Disposition" }],
          action.map(function (r) {
            var cls = r.flag === "SHORT-DATED" ? "df-low" : "df-out";
            var left = r.days == null ? "" : (r.days < 0 ? Math.abs(r.days) + "d ago" : r.days + "d left");
            return [
              '<div class="df-name">' + esc(r.flavor) + '</div><div class="df-meta">' + esc(r.size || "") + (left ? " · " + left : "") + "</div>",
              fmt(r.bags),
              pill(r.flag, cls),
              esc(r.disp)
            ];
          })
        ) : empty(tx({ en: "No open short-dated, expired, or off-flavor rows.", es: "Nada short-dated abierto.", pt: "Nada short-dated aberto." })),
        2, "shortdated") + seedCatalogLive();
  }

  function seasoningLive() {
    var seas = seasLots();
    var recipes = window.RECIPES ? Object.keys(window.RECIPES).length : 0;
    var today = screenDay();
    var note = seas.lots.length + " lots · " + fmt(seas.lbs) + " lb";
    if (seas.exp) note += " · " + seas.exp + " expired";
    if (seas.quar) note += " · " + seas.quar + " in quarantine";
    note += ". " + recipes + " batch recipes on file.";
    return foldPanel(tx({ en: "Seasoning lots", es: "Lotes de sazon", pt: "Lotes de tempero" }),
      sub(note) + (seas.lots.length ? dfTable(
        [{ h: "Product" }, { h: "Lot" }, { h: "Exp" }, { h: "Lb", right: true }],
        seas.lots.map(function (l) {
          var exp = String(l.exp || "").slice(0, 10);
          var bad = l.status === "Quarantine" || (exp && exp < today);
          return [
            '<div class="df-name">' + esc(l.product || l.flavor_code || "-") + "</div>",
            esc(l.lot || "-"),
            esc(exp || "-") + (bad ? " " + pill(l.status === "Quarantine" ? "QUAR" : "EXP", "df-out") : ""),
            fmt(l.weight)
          ];
        })
      ) : empty(tx({ en: "No seasoning lots yet.", es: "Aun no hay lotes de sazon.", pt: "Ainda nao ha lotes de tempero." }))),
      2, "seasoning") +
      panel(tx({ en: "Recipes", es: "Recetas", pt: "Receitas" }),
        sub(recipes + " batch recipes for mixing."),
        2, "recipes");
  }

  function seedCatalogLive() {
    var seed = seedLots();
    var skuN = (window.SMACKIN_SKUS || []).length;
    var catN = 0;
    try { catN = DB.skuCatalog ? Object.keys(DB.skuCatalog() || {}).length : 0; } catch (e) { catN = 0; }
    return foldPanel(tx({ en: "Seed lots", es: "Lotes de semilla", pt: "Lotes de semente" }),
      seed.lots.length ? sub(fmt(seed.lbs) + " lb logged." + (seed.quar ? " " + seed.quar + " in quarantine." : "")) + dfTable(
        [{ h: "Product" }, { h: "Lot" }, { h: "Received" }, { h: "Lb", right: true }],
        seed.lots.map(function (l) {
          return [
            '<div class="df-name">' + esc(l.product || l.seed_code || "-") + "</div>" +
              (l.status === "Quarantine" ? pill("QUAR", "df-out") : ""),
            esc(l.lot || "-"),
            esc(String(l.received_date || l.received_at || "").slice(0, 10) || "-"),
            fmt(l.weight)
          ];
        })
      ) : empty(tx({ en: "No seed lots yet.", es: "Aun no hay lotes de semilla.", pt: "Ainda nao ha lotes de semente." })),
      2, "seed") +
      foldPanel(tx({ en: "SKU catalog", es: "Catalogo SKU", pt: "Catalogo SKU" }),
        sub(skuN + " finished SKUs in the pack list. " + catN + " extra SKUs saved on the catalog."),
        2, "skus");
  }

  function livePurch() {
    var pos = openSupplierPos();
    var buys = buyRows();
    var outstanding = pos.reduce(function (s, r) { return s + r.outstanding; }, 0);
    var covered = buys.filter(function (r) { return r.onOrder >= r.gap && r.gap > 0; }).length;
    return statRow([
      stat(fmt(pos.length), tx({ en: "Open supplier POs", es: "OC de proveedor abiertas", pt: "OCs de fornecedor abertas" }), pos.length ? "warn" : ""),
      stat(fmt(outstanding), tx({ en: "Outstanding qty", es: "Cantidad pendiente", pt: "Qtd pendente" })),
      stat(fmt(buys.length), tx({ en: "Under reorder point", es: "Bajo reorden", pt: "Abaixo da reposicao" }), buys.length ? "bad" : ""),
      stat(fmt(covered), tx({ en: "Shortfall already on a PO", es: "Falta ya en una OC", pt: "Falta ja em uma OC" }))
    ]) +
      panel(tx({ en: "Open supplier POs", es: "OC abiertas", pt: "OCs abertas" }),
        pos.length ? poTable(pos) : empty(tx({ en: "No open supplier POs.", es: "No hay OC abiertas.", pt: "Nao ha OCs abertas." })),
        2, "purchasing") +
      panel(tx({ en: "Buy pressure", es: "Presion de compra", pt: "Pressao de compra" }),
        buys.length ? sub("On hand under the reorder point. On order is open PO qty for that item.") + dfTable(
          [{ h: "Item" }, { h: "On hand", right: true }, { h: "Short", right: true }, { h: "On order", right: true }],
          buys.map(function (r) {
            return [
              '<div class="df-name">' + esc(r.it.name || "") + '</div><div class="df-meta">' + esc(r.it.code || "") + "</div>",
              fmt(r.oh) + " " + esc(r.it.unit || ""),
              "<b>" + fmt(r.gap) + "</b>",
              r.onOrder ? fmt(r.onOrder) : "-"
            ];
          })
        ) : empty(tx({ en: "Nothing is under its reorder point.", es: "Nada esta bajo reorden.", pt: "Nada esta abaixo da reposicao." })),
        2, "reorder15");
  }

  function liveDemand() {
    var open = openDemand();
    var pos = {};
    var cases = 0, bags = 0, unmapped = 0;
    open.forEach(function (r) {
      pos[String(r.source || "") + "|" + String(r.po || "")] = 1;
      cases += Number(r.cases) || 0;
      bags += Number(r.bags) || 0;
      if (/^UNMAPPED/i.test(String(r.flavor || ""))) unmapped++;
    });
    var todayD = slcToday();
    var latePo = {};
    open.forEach(function (r) {
      var due = dueISO(r.due_date);
      if (due && due < todayD) latePo[String(r.source || "") + "|" + String(r.po || "")] = 1;
    });
    var lateN = Object.keys(latePo).length;
    var poN = Object.keys(pos).length;
    var ecom = ecomShort();
    var shortN = ecom.filter(function (x) { return x.short > 0; }).length;
    var logged = outputToday();
    var byDept = {};
    logged.forEach(function (r) {
      var k = r.dept || "other";
      var e = byDept[k] || (byDept[k] = { bags: 0, cases: 0 });
      e.bags += Number(r.bags) || 0;
      e.cases += Number(r.cases) || 0;
    });
    var deptKeys = Object.keys(byDept);
    return statRow([
      stat(fmt(lateN), tx({ en: "Past due POs", es: "OC vencidas", pt: "OCs vencidas" }), lateN ? "bad" : ""),
      stat(fmt(poN), tx({ en: "Open demand POs", es: "OC de demanda abiertas", pt: "OCs de demanda abertas" })),
      stat(fmt(cases), tx({ en: "Open cases", es: "Cajas abiertas", pt: "Caixas abertas" })),
      stat(fmt(shortN), tx({ en: "E-com flavors short", es: "Sabores e-com cortos", pt: "Sabores e-com em falta" }), shortN ? "warn" : "")
    ]) +
      panel(tx({ en: "Open demand", es: "Demanda abierta", pt: "Demanda aberta" }),
        open.length ? sub((unmapped ? unmapped + " unmapped lines. " : "") + "Past due first.") + dfTable(
          [{ h: "Partner" }, { h: "PO" }, { h: "Flavor" }, { h: "Cases", right: true }, { h: "Due" }],
          open.map(function (r) {
            var due = dueISO(r.due_date) || String(r.due_date || "");
            var late = due && due < slcToday();
            return [
              esc(r.partner || "-"),
              "<b>" + esc(r.po || "-") + "</b>",
              esc(String(r.flavor || "").replace(/^UNMAPPED:\s*/i, "Unmapped: ")),
              fmt(r.cases),
              esc(due || "-") + (late ? " " + pill("DUE", "df-out") : "")
            ];
          })
        ) : empty(tx({ en: "No open demand lines.", es: "No hay lineas de demanda abiertas.", pt: "Nao ha linhas de demanda abertas." })),
        2, "demandboard") +
      foldPanel(tx({ en: "E-com queue vs bags on hand", es: "Cola e-com vs bolsas", pt: "Fila e-com vs sacos" }),
        ecom.length ? dfTable(
          [{ h: "Flavor" }, { h: "On hand", right: true }, { h: "Queue", right: true }, { h: "Short", right: true }],
          ecom.map(function (x) {
            return [esc(x.flavor), fmt(x.oh), fmt(x.demand), x.short > 0 ? "<b>" + fmt(x.short) + "</b>" : "-"];
          })
        ) : empty(tx({ en: "No e-com demand snapshot loaded.", es: "No hay demanda e-com cargada.", pt: "Nao ha demanda e-com carregada." })),
        2, "ecomdemand") +
      foldPanel(tx({ en: "Logged today", es: "Registrado hoy", pt: "Registrado hoje" }) + " · " + esc(screenDay()),
        deptKeys.length ? dfTable(
          [{ h: "Department" }, { h: "Bags", right: true }, { h: "Cases", right: true }],
          deptKeys.map(function (k) {
            return [esc(k), fmt(byDept[k].bags), fmt(byDept[k].cases)];
          })
        ) : empty(tx({ en: "Nothing logged on the production entry for this date.", es: "Nada registrado en produccion para esta fecha.", pt: "Nada registrado na producao para esta data." })),
        4, "demand");
  }

  function machineStatus(m) {
    return m.status || "idle";
  }
  function statusLabel(st) {
    if (st === "running") return tx({ en: "Running", es: "En marcha", pt: "Em andamento" });
    if (st === "changeover") return tx({ en: "In process", es: "En proceso", pt: "Em processo" });
    return tx({ en: "Idle", es: "Inactiva", pt: "Parada" });
  }
  // Same Now Running floor the Manufacturing home used to show (line_status / floor).
  function liveRunning() {
    var rank = { running: 0, changeover: 1, idle: 2 };
    var mach = machines().slice().sort(function (a, b) {
      var d = (rank[machineStatus(a)] == null ? 9 : rank[machineStatus(a)]) - (rank[machineStatus(b)] == null ? 9 : rank[machineStatus(b)]);
      if (d) return d;
      var area = String(a.area || "").localeCompare(String(b.area || ""));
      return area || ((Number(a.sort) || 0) - (Number(b.sort) || 0));
    });
    var running = mach.filter(function (m) { return machineStatus(m) === "running"; });
    var change = mach.filter(function (m) { return machineStatus(m) === "changeover"; });
    var idle = mach.filter(function (m) { return machineStatus(m) === "idle"; });
    return statRow([
      stat(running.length + " / " + mach.length, tx({ en: "Now running", es: "En marcha", pt: "Em andamento" }), running.length ? "" : "warn"),
      stat(fmt(change.length), tx({ en: "In process", es: "En proceso", pt: "Em processo" }), change.length ? "warn" : ""),
      stat(fmt(idle.length), tx({ en: "Idle", es: "Inactivas", pt: "Paradas" })),
      stat(fmt(mach.length), tx({ en: "Machines", es: "Maquinas", pt: "Maquinas" }))
    ]) +
      panel(tx({ en: "Now Running / In Process", es: "En marcha / En proceso", pt: "Em andamento / Em processo" }),
        sub(tx({
          en: "Floor board. In process is a changeover. Running is listed first.",
          es: "Tablero de piso. En proceso es un cambio. En marcha va primero.",
          pt: "Painel do piso. Em processo e uma troca. Em andamento vem primeiro."
        })) +
        (mach.length ? dfTable(
          [{ h: "Machine" }, { h: "Flavor" }, { h: "Status" }, { h: "Done", right: true }],
          mach.map(function (m) {
            var st = machineStatus(m);
            var cls = st === "running" ? "df-ship" : (st === "changeover" ? "df-low" : "df-done");
            var goal = Number(m.goal) || 0;
            return [
              '<div class="df-name">' + esc(m.machine || "-") + '</div><div class="df-meta">' + esc(m.area || "") + "</div>",
              esc(m.flavor || "-") + (m.size ? " " + esc(m.size) : ""),
              pill(statusLabel(st), cls),
              fmt(m.done || 0) + (goal ? " / " + fmt(goal) : "")
            ];
          })
        ) : empty(tx({ en: "No machines on the live board.", es: "No hay maquinas en el tablero.", pt: "Nao ha maquinas no painel." }))),
        4, "floor");
  }
  function loggedFor(dept) {
    return outputToday().filter(function (r) { return r.dept === dept; });
  }
  function usedFor(deptName) {
    var want = String(deptName || "").toLowerCase();
    return arr(function () { return DB.consumption ? DB.consumption() : []; }).filter(function (r) {
      return slcDay(r.created_at) === slcToday() && String(r.department || "").toLowerCase() === want;
    });
  }
  function prodOrderPanel(orders, emptyMsg) {
    return panel(tx({ en: "Open production orders", es: "Ordenes de produccion abiertas", pt: "Ordens de producao abertas" }),
      orders.length ? dfTable(
        [{ h: "Flavor" }, { h: "PO" }, { h: "Stage" }, { h: "Due" }],
        orders.map(function (o) {
          var bins = o.bins || o.bins4 || o.bins15;
          return [
            '<div class="df-name">' + esc(o.flavor || "-") + "</div>" + (o.size ? '<div class="df-meta">' + esc(o.size) + "</div>" : ""),
            esc(o.po || "-") + (bins ? '<div class="df-meta">' + esc(String(bins)) + " bins</div>" : ""),
            pill(o._stage, o._stage === "Open" ? "df-open" : "df-ship"),
            esc(o.deadline || o.date || "-")
          ];
        })
      ) : empty(emptyMsg),
      2, "prodorders");
  }
  function loggedPanel(rows, toolId, none) {
    return panel(tx({ en: "Logged today", es: "Registrado hoy", pt: "Registrado hoje" }) + " · " + esc(screenDay()),
      rows.length ? dfTable(
        [{ h: "Shift" }, { h: "Flavor" }, { h: "Bags", right: true }, { h: "Cases", right: true }],
        rows.map(function (r) {
          return [r.shift ? "S" + esc(r.shift) : "-", esc(r.flavor || "-"), fmt(r.bags), fmt(r.cases)];
        })
      ) : empty(none),
      2, toolId);
  }
  function usedPanel(rows, toolId) {
    return panel(tx({ en: "Scanned into the room today", es: "Escaneado hoy", pt: "Lido hoje" }),
      rows.length ? sub(tx({ en: "Consumption scans saved today (SLC).", es: "Escaneos de uso guardados hoy (SLC).", pt: "Leituras de uso salvas hoje (SLC)." })) + dfTable(
        [{ h: "Item" }, { h: "Qty", right: true }],
        rows.map(function (r) {
          return [esc(r.item_name || r.item_code || "-"), fmt(r.qty)];
        })
      ) : empty(tx({ en: "No consumption scans saved today.", es: "No hay escaneos de uso hoy.", pt: "Nao ha leituras de uso hoje." })),
      2, toolId);
  }
  function liveMix() {
    var orders = openProdOrders();
    var allen = allenReorder();
    var logged = loggedFor("mixing");
    var used = usedFor("Mixing");
    var bags = logged.reduce(function (s, r) { return s + (Number(r.bags) || 0); }, 0);
    return statRow([
      stat(fmt(orders.length), tx({ en: "Open prod orders", es: "Ordenes de produccion abiertas", pt: "Ordens de producao abertas" })),
      stat(fmt(bags), tx({ en: "Bags logged today", es: "Bolsas hoy", pt: "Sacos hoje" })),
      stat(fmt(used.length), tx({ en: "Scans today", es: "Escaneos hoy", pt: "Leituras hoje" })),
      stat(fmt(allen.length), tx({ en: "Allen reorder hits", es: "Reorden Allen", pt: "Reposicao Allen" }), allen.length ? "bad" : "")
    ]) +
      prodOrderPanel(orders, tx({ en: "No open production orders.", es: "No hay ordenes de produccion abiertas.", pt: "Nao ha ordens de producao abertas." })) +
      loggedPanel(logged, "mixing", tx({ en: "No mixing output logged for this date.", es: "Nada de mezcla en esta fecha.", pt: "Nada de mistura nesta data." })) +
      usedPanel(used, "mixing") +
      (allen.length ? panel(tx({ en: "Allen reorder", es: "Reorden Allen", pt: "Reposicao Allen" }),
        sub(tx({
          en: "Finished-goods pallets on hand are at or under Allen's trigger. Bins to order already subtract bins mixed.",
          es: "Las tarimas de producto terminado estan en el punto de Allen o debajo. Los bins a pedir ya restan lo mezclado.",
          pt: "Os paletes de produto acabado estao no gatilho do Allen ou abaixo. Os bins a pedir ja descontam o misturado."
        })) +
        dfTable(
          [{ h: "Flavor" }, { h: "4oz pal", right: true }, { h: "1.5oz pal", right: true }, { h: "Bins to order", right: true }],
          allen.map(function (r) {
            return [esc(r.name || r.code || "-"), fmt(r.pallets4), fmt(r.pallets15), "<b>" + fmt(r.binsToOrder) + "</b>"];
          })
        ), 4, "reordertracker") : "") + seasoningLive();
  }
  function livePmac() {
    var orders = openProdOrders().filter(function (o) {
      return o._stage === "P-Mac" || o._stage === "Packaged" || o._stage === "Labels";
    });
    var logged = loggedFor("pmac");
    var used = usedFor("P-Mac");
    var bags = logged.reduce(function (s, r) { return s + (Number(r.bags) || 0); }, 0);
    return statRow([
      stat(fmt(orders.length), tx({ en: "Open prod orders", es: "Ordenes de produccion abiertas", pt: "Ordens de producao abertas" })),
      stat(fmt(bags), tx({ en: "Bags logged today", es: "Bolsas hoy", pt: "Sacos hoje" })),
      stat(fmt(used.length), tx({ en: "Scans today", es: "Escaneos hoy", pt: "Leituras hoje" })),
      stat(fmt(logged.length), tx({ en: "Rows logged today", es: "Filas hoy", pt: "Linhas hoje" }))
    ]) +
      prodOrderPanel(orders, tx({ en: "No open production orders for P-Mac.", es: "No hay ordenes de produccion abiertas para P-Mac.", pt: "Nao ha ordens de producao abertas para P-Mac." })) +
      loggedPanel(logged, "pmac", tx({ en: "No P-Mac output logged for this date.", es: "Nada de P-Mac en esta fecha.", pt: "Nada de P-Mac nesta data." })) +
      usedPanel(used, "pmac");
  }

  function liveFul() {
    var pulled = pulledRows();
    var today = slcToday();
    var yday = shiftDay(today, -1);
    var tRows = pulled.filter(function (r) { return r.day === today; });
    var yRows = pulled.filter(function (r) { return r.day === yday; });
    var open = openToShip();
    var day = screenDay();
    var pallets = [];
    try { pallets = (DB.prodPallets ? DB.prodPallets(day) : []).filter(function (p) { return (p.channel || "retail") === "retail"; }); } catch (e) { pallets = []; }
    var cases = pallets.reduce(function (s, p) { return s + (Number(p.cases) || 0); }, 0);
    var fd = arr(function () { return DB.fulfillmentDaily ? DB.fulfillmentDaily() : []; }).filter(function (r) {
      return String(r.fdate || "").slice(0, 10) === day;
    })[0];
    var ecomN = fd ? Number(fd.ecom_total) || 0 : 0;
    var amz = fd ? Number(fd.amazon_bags) || 0 : 0;
    var tRetail = tRows.filter(function (r) { return r.channel === "retail"; });
    var tEcom = tRows.filter(function (r) { return r.channel !== "retail"; });
    var yRetail = yRows.filter(function (r) { return r.channel === "retail"; });
    var yEcom = yRows.filter(function (r) { return r.channel !== "retail"; });
    var openRetail = open.filter(function (o) { return laneOfOrder(o) === "retail"; });
    var openEcom = open.filter(function (o) { return laneOfOrder(o) === "ecom"; });
    function openTable(list) {
      return dfTable(
        [{ h: "Customer" }, { h: "PO" }, { h: "Ship / invoice" }],
        list.map(function (o) {
          return [
            '<div class="df-name">' + esc(o.customer || "-") + "</div>",
            "<b>" + esc(o.customer_po || o.order_id || "-") + "</b>",
            esc(o.ship_date || o.invoice_date || "-")
          ];
        })
      );
    }
    return statRow([
      stat(fmt(openRetail.length), tx({ en: "Retail open", es: "Retail abiertas", pt: "Varejo abertos" }), openRetail.length ? "warn" : ""),
      stat(fmt(openEcom.length), tx({ en: "E-com open", es: "E-com abiertas", pt: "E-com abertos" }), openEcom.length ? "warn" : ""),
      stat(fmt(cases), tx({ en: "Retail cases logged", es: "Cajas retail", pt: "Caixas varejo" }) + " · " + day),
      stat(fmt(ecomN), tx({ en: "E-com labels", es: "Etiquetas e-com", pt: "Etiquetas e-com" }) + " · " + day)
    ]) +
      panel(tx({ en: "Retail open", es: "Retail abiertas", pt: "Varejo abertos" }),
        openRetail.length ? openTable(openRetail) : empty(tx({ en: "No open retail orders.", es: "No hay ordenes retail abiertas.", pt: "Nao ha pedidos de varejo abertos." })),
        2, "ordersRetail") +
      panel(tx({ en: "E-Commerce open", es: "E-Commerce abiertas", pt: "E-Commerce abertos" }),
        sub(tx({
          en: "Shopify, TikTok, ShipStation, Faire, and Stripe. Not included in the Retail count.",
          es: "Shopify, TikTok, ShipStation, Faire y Stripe. No entra en el conteo retail.",
          pt: "Shopify, TikTok, ShipStation, Faire e Stripe. Nao entra na contagem de varejo."
        })) + (openEcom.length ? openTable(openEcom) : empty(tx({ en: "No open e-commerce orders.", es: "No hay ordenes e-commerce abiertas.", pt: "Nao ha pedidos de e-commerce abertos." }))),
        2, "ordersEcom") +
      panel(tx({ en: "Retail pulled today", es: "Retail entrado hoy", pt: "Varejo entrou hoje" }),
        sub("Saved into Smackin OS on " + today + " (SLC).") +
        (tRetail.length ? pullTable(tRetail) : empty(tx({ en: "No retail orders pulled today yet.", es: "Ninguna orden retail entrada hoy.", pt: "Nenhum pedido de varejo entrou hoje." }))),
        2, "ordersRetail") +
      panel(tx({ en: "E-Commerce pulled today", es: "E-Commerce entrado hoy", pt: "E-Commerce entrou hoje" }),
        tEcom.length ? pullTable(tEcom) : empty(tx({ en: "No e-commerce orders pulled today yet.", es: "Ninguna orden e-commerce entrada hoy.", pt: "Nenhum pedido de e-commerce entrou hoje." })),
        2, "ordersEcom") +
      foldPanel(tx({ en: "Retail pulled yesterday", es: "Retail entrado ayer", pt: "Varejo entrou ontem" }),
        yRetail.length ? pullTable(yRetail) : empty(tx({ en: "No retail orders pulled yesterday.", es: "Ninguna orden retail entrada ayer.", pt: "Nenhum pedido de varejo entrou ontem." })),
        2, "ordersRetail") +
      foldPanel(tx({ en: "E-Commerce pulled yesterday", es: "E-Commerce entrado ayer", pt: "E-Commerce entrou ontem" }),
        yEcom.length ? pullTable(yEcom) : empty(tx({ en: "No e-commerce orders pulled yesterday.", es: "Ninguna orden e-commerce entrada ayer.", pt: "Nenhum pedido de e-commerce entrou ontem." })),
        2, "ordersEcom") +
      panel(tx({ en: "E-com labels and Amazon", es: "Etiquetas e-com y Amazon", pt: "Etiquetas e-com e Amazon" }) + " · " + esc(day),
        sub(fd ? ("E-com labels " + fmt(ecomN) + " · Amazon " + fmt(amz) + " bags.") : ("No daily fulfillment row for " + day + ".")),
        2, "fulfilldaily") +
      panel(tx({ en: "Retail pallets", es: "Paletas retail", pt: "Paletes varejo" }) + " · " + esc(day),
        pallets.length ? dfTable(
          [{ h: "Line" }, { h: "Flavor" }, { h: "Cases", right: true }],
          pallets.map(function (p) {
            return ["L" + esc(p.line || "-"), esc(p.flavor_code || "-"), fmt(p.cases)];
          })
        ) : empty(tx({ en: "No retail pallets logged for this date.", es: "No hay paletas retail en esta fecha.", pt: "Nao ha paletes de varejo nesta data." })),
        2, "prodlog");
  }

  function liveShip() {
    var open = openToShip();
    var log = arr(function () { return DB.shippingLog(); }).slice().sort(function (a, b) {
      return String(b.ship_date || b.created_at || "").localeCompare(String(a.ship_date || a.created_at || ""));
    });
    var pending = log.filter(function (s) { return s.status === "Pending"; });
    var tracked = arr(function () { return DB.orders(); }).filter(orderShipped).sort(function (a, b) {
      return String(b.ship_date || b.created_at || "").localeCompare(String(a.ship_date || a.created_at || ""));
    });
    var openRetail = open.filter(function (o) { return laneOfOrder(o) === "retail"; });
    var openEcom = open.filter(function (o) { return laneOfOrder(o) === "ecom"; });
    function shipOpenTable(list) {
      return dfTable(
        [{ h: "Customer" }, { h: "PO / order" }, { h: "Ship date" }, { h: "Status" }],
        list.map(function (o) {
          return [
            '<div class="df-name">' + esc(o.customer || "-") + "</div>",
            esc(o.customer_po || o.order_id || "-"),
            esc(o.ship_date || "-"),
            pill(o.status || "Open", "df-open")
          ];
        })
      );
    }
    return statRow([
      stat(fmt(openRetail.length), tx({ en: "Retail open", es: "Retail abiertas", pt: "Varejo abertos" }), openRetail.length ? "warn" : ""),
      stat(fmt(openEcom.length), tx({ en: "E-com open", es: "E-com abiertas", pt: "E-com abertos" }), openEcom.length ? "warn" : ""),
      stat(fmt(pending.length), tx({ en: "Shipping log pending", es: "Envios pendientes", pt: "Envios pendentes" }), pending.length ? "warn" : ""),
      stat(fmt(tracked.length), tx({ en: "With tracking", es: "Con rastreo", pt: "Com rastreio" }))
    ]) +
      panel(tx({ en: "Retail open", es: "Retail abiertas", pt: "Varejo abertos" }),
        openRetail.length ? sub("EDI and SPS retail that are not Complete. An SPS BOL or ASN does not take an Open order off this list.") + shipOpenTable(openRetail)
          : empty(tx({ en: "No retail orders are waiting to ship.", es: "Ninguna orden retail por enviar.", pt: "Nenhum pedido de varejo para enviar." })),
        2, "ordersRetail") +
      panel(tx({ en: "E-Commerce open", es: "E-Commerce abiertas", pt: "E-Commerce abertos" }),
        openEcom.length ? sub("Shopify, TikTok, ShipStation, Faire, and Stripe. Not included in the Retail count.") + shipOpenTable(openEcom)
          : empty(tx({ en: "No e-commerce orders are waiting to ship.", es: "Ninguna orden e-commerce por enviar.", pt: "Nenhum pedido de e-commerce para enviar." })),
        2, "ordersEcom") +
      panel(tx({ en: "Recent shipments", es: "Envios recientes", pt: "Envios recentes" }),
        (log.length || tracked.length) ? dfTable(
          [{ h: "Date" }, { h: "To" }, { h: "Carrier" }, { h: "Status" }],
          log.map(function (s) {
            var st = s.status || "";
            var cls = st === "Delivered" ? "df-done" : (st === "Pending" ? "df-low" : "df-ship");
            return [esc(String(s.ship_date || "").slice(0, 10) || "-"), esc(s.recipient || "-"), esc(s.carrier || "-"), st ? pill(st, cls) : "-"];
          }).concat(tracked.slice(0, 12).map(function (o) {
            return [
              esc(String(o.ship_date || o.created_at || "").slice(0, 10) || "-"),
              '<div class="df-name">' + esc(o.customer || "-") + '</div><div class="df-meta">Order ' + esc(o.customer_po || o.order_id || "") + "</div>",
              esc(o.carrier || "-"),
              pill("Tracked", "df-ship")
            ];
          }))
        ) : empty(tx({ en: "No shipments in the log or on orders.", es: "No hay envios.", pt: "Nao ha envios." })),
        2, "shiplog");
  }

  function liveQa() {
    ensureTrace();
    var holds = heldLabels();
    var rejected = holds.filter(function (l) { return String(l.status || "").toUpperCase() === "REJECTED"; });
    var quar = quarantineRows();
    var sd = shortDated().filter(function (r) { return r.disp === "Open" && (r.flag === "SHORT-DATED" || r.flag === "EXPIRED" || r.flag === "OFF-FLAVOR"); });
    var logs = arr(function () { return DB.qualityLogs ? DB.qualityLogs() : []; }).slice().sort(function (a, b) {
      return String(b.created_at || b.dt || b.date || "").localeCompare(String(a.created_at || a.dt || a.date || ""));
    });
    var fails = qFails(logs);
    var holdBody;
    if (traceState === "loading") holdBody = empty(tx({ en: "Loading lot holds…", es: "Cargando retenciones…", pt: "Carregando retencoes…" }));
    else if (traceState === "err") holdBody = empty(tx({ en: "Lot holds could not be read.", es: "No se pudieron leer las retenciones.", pt: "Nao foi possivel ler as retencoes." }));
    else if (!holds.length) holdBody = empty(tx({ en: "No lots on hold or rejected.", es: "Ningun lote retenido o rechazado.", pt: "Nenhum lote retido ou rejeitado." }));
    else holdBody = dfTable(
      [{ h: "Lot / label" }, { h: "Item" }, { h: "Status" }, { h: "Where" }],
      holds.map(function (l) {
        var s = String(l.status || "").toUpperCase();
        return [
          "<b>" + esc(l.lot || l.lpn || "-") + "</b>",
          esc(((l.flavor || l.item || "") + " " + (l.size || "")).trim() || "-"),
          pill(s || "HOLD", s === "REJECTED" ? "df-out" : "df-low"),
          esc(l.location || "-")
        ];
      })
    );
    return statRow([
      stat(traceState === "loading" ? "…" : fmt(holds.length - rejected.length), tx({ en: "Lots on hold", es: "Lotes retenidos", pt: "Lotes retidos" }), holds.length ? "bad" : ""),
      stat(traceState === "loading" ? "…" : fmt(rejected.length), tx({ en: "Rejected", es: "Rechazados", pt: "Rejeitados" }), rejected.length ? "bad" : ""),
      stat(fmt(quar.length), tx({ en: "Quarantine lines", es: "Cuarentena", pt: "Quarentena" }), quar.length ? "warn" : ""),
      stat(fmt(fails.length), tx({ en: "CCP fails", es: "Fallos CCP", pt: "Falhas CCP" }), fails.length ? "bad" : "")
    ]) +
      panel(tx({ en: "Holds and rejects", es: "Retenciones y rechazos", pt: "Retencoes e rejeicoes" }), holdBody, 2, "trQa") +
      panel(tx({ en: "Quarantine locations", es: "Ubicaciones de cuarentena", pt: "Locais de quarentena" }),
        quar.length ? dfTable(
          [{ h: "Item" }, { h: "Zone" }, { h: "Qty", right: true }],
          quar.map(function (r) { return [esc(r.name), esc(r.zone), fmt(r.qty)]; })
        ) : empty(tx({ en: "QA-HOLD and QUARANTINE are empty.", es: "Cuarentena vacia.", pt: "Quarentena vazia." })),
        2, "quarantine") +
      panel(tx({ en: "Short-dated still open", es: "Short-dated abierto", pt: "Short-dated aberto" }),
        sd.length ? dfTable(
          [{ h: "Item" }, { h: "Bags", right: true }, { h: "Flag" }],
          sd.map(function (r) {
            return [esc(r.flavor) + '<div class="df-meta">' + esc(r.size || "") + "</div>", fmt(r.bags), pill(r.flag, r.flag === "SHORT-DATED" ? "df-low" : "df-out")];
          })
        ) : empty(tx({ en: "No open short-dated, expired, or off-flavor rows.", es: "Nada short-dated abierto.", pt: "Nada short-dated aberto." })),
        2, "shortdated") +
      panel(tx({ en: "CCP log", es: "Registro CCP", pt: "Registro CCP" }),
        logs.length ? sub(fails.length + " fail" + (fails.length === 1 ? "" : "s") + " in " + logs.length + " entries.") + dfTable(
          [{ h: "When" }, { h: "Type" }, { h: "Flavor" }, { h: "Result" }],
          logs.map(function (l) {
            var fail = qFails([l]).length > 0;
            return [
              esc(String(l.dt || l.date || l.created_at || "").replace("T", " ").slice(0, 16) || "-"),
              esc(l.type || "-"),
              esc(l.flavor || l.equip || "-"),
              fail ? pill("FAIL", "df-out") : pill("OK", "df-ship")
            ];
          })
        ) : empty(tx({ en: "No CCP entries yet.", es: "Aun no hay registros CCP.", pt: "Ainda nao ha registros CCP." })),
        2, "quality");
  }

  function liveTeam() {
    var ideas = arr(function () { return DB.improvements(); }).slice().sort(function (a, b) {
      return String(b.created_at || "").localeCompare(String(a.created_at || ""));
    });
    var openIdeas = ideas.filter(function (i) { return i.status !== "Done"; });
    var inProg = ideas.filter(function (i) { return i.status === "In Progress"; });
    var rd = arr(function () { return DB.rdRequests(); }).slice().sort(function (a, b) {
      return String(b.created_at || "").localeCompare(String(a.created_at || ""));
    });
    var pend = rd.filter(function (r) { return (r.status || "Pending") !== "Received"; });
    var today = screenDay();
    var late = pend.filter(function (r) { var nb = String(r.needed_by || "").slice(0, 10); return nb && nb < today; });
    var log = arr(function () { return DB.log(); }).slice().sort(function (a, b) {
      return String(b.t || "").localeCompare(String(a.t || ""));
    });
    return statRow([
      stat(fmt(openIdeas.length), tx({ en: "Open improvements", es: "Mejoras abiertas", pt: "Melhorias abertas" })),
      stat(fmt(inProg.length), tx({ en: "In progress", es: "En progreso", pt: "Em andamento" })),
      stat(fmt(pend.length), tx({ en: "R&D still out", es: "I+D pendiente", pt: "P&D pendente" }), pend.length ? "warn" : ""),
      stat(fmt(late.length), tx({ en: "R&D overdue", es: "I+D vencido", pt: "P&D atrasado" }), late.length ? "bad" : "")
    ]) +
      panel(tx({ en: "Improvements", es: "Mejoras", pt: "Melhorias" }),
        openIdeas.length ? dfTable(
          [{ h: "Idea" }, { h: "Area" }, { h: "Status" }],
          openIdeas.map(function (i) {
            return [
              '<div class="df-name">' + esc(i.title || "-") + "</div>" + (i.owner ? '<div class="df-meta">' + esc(i.owner) + "</div>" : ""),
              esc(i.area || i.ci_type || "-"),
              pill(i.status || "Idea", i.status === "In Progress" ? "df-ship" : "df-open")
            ];
          })
        ) : empty(tx({ en: "No open improvement items.", es: "No hay mejoras abiertas.", pt: "Nao ha melhorias abertas." })),
        2, "improve") +
      panel(tx({ en: "R&D requests", es: "Solicitudes I+D", pt: "Pedidos P&D" }),
        pend.length ? dfTable(
          [{ h: "Company" }, { h: "Item" }, { h: "Need by" }],
          pend.map(function (r) {
            var nb = String(r.needed_by || "").slice(0, 10);
            return [
              '<div class="df-name">' + esc(r.company || "-") + '</div><div class="df-meta">' + esc(r.req_no || "") + "</div>",
              esc(r.items || "-"),
              esc(nb || "-") + (nb && nb < today ? " " + pill("LATE", "df-out") : "")
            ];
          })
        ) : empty(tx({ en: "No R&D requests still out.", es: "No hay solicitudes I+D pendientes.", pt: "Nao ha pedidos de P&D pendentes." })),
        2, "rd") +
      panel(tx({ en: "Latest activity", es: "Actividad reciente", pt: "Atividade recente" }),
        log.length ? dfTable(
          [{ h: "When" }, { h: "Action" }, { h: "Who" }],
          log.slice(0, 12).map(function (e) {
            var when = "";
            try { when = e.t ? new Date(e.t).toLocaleString() : ""; } catch (err) { when = String(e.t || ""); }
            return [esc(when || "-"), '<div class="df-name">' + esc(e.a || "-") + "</div>" + (e.d ? '<div class="df-meta">' + esc(e.d) + "</div>" : ""), esc(e.u || "-")];
          })
        ) : empty(tx({ en: "No activity log rows yet.", es: "Aun no hay actividad.", pt: "Ainda nao ha atividade." })),
        4, "acct");
  }

  function liveMaint() {
    var all = arr(function () { return DB.maintenance(); });
    var rank = { Urgent: 0, High: 1, Medium: 2, Low: 3 };
    var active = all.filter(function (i) { return i.status !== "Done"; }).sort(function (a, b) {
      return (rank[a.priority] != null ? rank[a.priority] : 2) - (rank[b.priority] != null ? rank[b.priority] : 2);
    });
    var req = all.filter(function (i) { return i.status === "Requested"; }).length;
    var ip = all.filter(function (i) { return i.status === "In Progress"; }).length;
    var wait = all.filter(function (i) { return i.status === "Waiting"; }).length;
    var done = all.filter(function (i) { return i.status === "Done"; }).length;
    return statRow([
      stat(fmt(req), tx({ en: "Requested", es: "Solicitados", pt: "Pedidos" }), req ? "warn" : ""),
      stat(fmt(ip), tx({ en: "In progress", es: "En progreso", pt: "Em andamento" })),
      stat(fmt(wait), tx({ en: "Waiting", es: "En espera", pt: "Aguardando" }), wait ? "bad" : ""),
      stat(fmt(done), tx({ en: "Done", es: "Hechos", pt: "Feitos" }))
    ]) +
      panel(tx({ en: "Open work", es: "Trabajo abierto", pt: "Trabalho aberto" }),
        active.length ? dfTable(
          [{ h: "Request" }, { h: "Area" }, { h: "Priority" }, { h: "Status" }],
          active.map(function (i) {
            var pr = i.priority || "";
            var cls = pr === "Urgent" || pr === "High" ? "df-out" : "df-low";
            return [
              '<div class="df-name">' + esc(i.title || "-") + "</div>" + (i.problem ? '<div class="df-meta">' + esc(i.problem) + "</div>" : ""),
              esc(i.area || "-"),
              pr ? pill(pr, cls) : "-",
              esc(i.status || "-") + (i.status === "Waiting" && i.waiting_on ? '<div class="df-meta">' + esc(i.waiting_on) + "</div>" : "")
            ];
          })
        ) : empty(tx({ en: "No open maintenance requests.", es: "No hay solicitudes abiertas.", pt: "Nao ha pedidos abertos." })),
        4, "maintenance");
  }

  function liveDocs() {
    var docs = arr(function () { return DB.referenceDocs ? DB.referenceDocs() : []; }).slice().sort(function (a, b) {
      return String(b.created_at || b.id || "").localeCompare(String(a.created_at || a.id || ""));
    });
    var by = {};
    docs.forEach(function (d) { var c = d.category || "Other"; by[c] = (by[c] || 0) + 1; });
    var cats = Object.keys(by).sort();
    return statRow([
      stat(fmt(docs.length), tx({ en: "Documents", es: "Documentos", pt: "Documentos" })),
      stat(fmt(cats.length), tx({ en: "Categories", es: "Categorias", pt: "Categorias" })),
      stat(fmt(docs.filter(function (d) { return d.file_url; }).length), tx({ en: "With a file", es: "Con archivo", pt: "Com arquivo" })),
      stat(cats.length ? String(by[cats.slice().sort(function (a, b) { return by[b] - by[a]; })[0]]) : "0",
        cats.length ? cats.slice().sort(function (a, b) { return by[b] - by[a]; })[0] : tx({ en: "Largest category", es: "Categoria mayor", pt: "Maior categoria" }))
    ]) +
      panel(tx({ en: "Library", es: "Biblioteca", pt: "Biblioteca" }),
        docs.length ? (cats.length ? sub(cats.map(function (c) { return c + " " + by[c]; }).join(" · ")) : "") + dfTable(
          [{ h: "Title" }, { h: "Category" }, { h: "Notes" }],
          docs.map(function (d) {
            var title = esc(d.title || d.file_name || "Document");
            if (d.file_url) title = '<a href="' + esc(d.file_url) + '" target="_blank" rel="noopener">' + title + "</a>";
            return [title, esc(d.category || "Other"), esc(d.notes || "")];
          })
        ) : empty(tx({ en: "No SOPs or policies uploaded yet.", es: "Aun no hay SOPs.", pt: "Ainda nao ha SOPs." })),
        4, "reference");
  }

  function liveSystem() {
    var items = arr(function () { return DB.items(); });
    var stock = arr(function () { return DB.stock(); });
    var orders = arr(function () { return DB.orders(); });
    var rows = [
      ["Items", items.length],
      ["Stock rows", stock.length],
      ["Orders", orders.length],
      ["Demand lines", arr(function () { return DB.demandLines ? DB.demandLines() : []; }).length],
      ["Supplier POs", arr(function () { return DB.supplierPos(); }).length],
      ["Receiving log", arr(function () { return DB.receivingLog(); }).length],
      ["Shipping log", arr(function () { return DB.shippingLog(); }).length],
      ["Quality logs", arr(function () { return DB.qualityLogs ? DB.qualityLogs() : []; }).length],
      ["Maintenance", arr(function () { return DB.maintenance(); }).length],
      ["Line status", arr(function () { return DB.lineStatus ? DB.lineStatus() : []; }).length]
    ];
    var snap = "";
    try { snap = DB.SNAPSHOT || ""; } catch (e) { snap = ""; }
    return statRow([
      stat(cloud() ? "CLOUD" : "LOCAL", tx({ en: "Connection", es: "Conexion", pt: "Conexao" }), cloud() ? "" : "warn"),
      stat(fmt(items.length), tx({ en: "Items loaded", es: "Items cargados", pt: "Itens carregados" })),
      stat(fmt(stock.length), tx({ en: "Stock rows loaded", es: "Filas de stock", pt: "Linhas de estoque" })),
      stat(fmt(orders.length), tx({ en: "Orders loaded", es: "Ordenes cargadas", pt: "Pedidos carregados" }))
    ]) +
      panel(tx({ en: "What this screen has loaded", es: "Lo que cargo esta pantalla", pt: "O que esta tela carregou" }),
        sub(snap ? "Snapshot " + snap + "." : "Row counts from the data already on this screen.") +
        dfTable([{ h: "Source" }, { h: "Rows", right: true }], rows.map(function (r) {
          return [esc(r[0]), fmt(r[1])];
        })),
        4, "health");
  }

  function liveFor(id) {
    if (!dbReady()) return notLoaded();
    if (id === "recv") return liveRecv();
    if (id === "inv") return liveInv();
    if (id === "purch") return livePurch();
    if (id === "demand") return liveDemand();
    if (id === "mixing") return liveMix();
    if (id === "pmac") return livePmac();
    if (id === "ful") return liveFul();
    if (id === "ship") return liveShip();
    if (id === "qa") return liveQa();
    if (id === "ops") return liveTeam() + liveMaint() + liveDocs() + liveSystem();
    return "";
  }

  function toolsHtml(dept) {
    return '<div class="dept-tools">' + (dept.sections || []).map(function (sec) {
      return '<h2 class="dept-sec">' + esc(tx(sec.h)) + '</h2><div class="dept-grid">' +
        sec.tools.map(cardHtml).join("") + "</div>";
    }).join("") + "</div>";
  }

  function liveFailed() {
    return panel("Live data", empty(tx({
      en: "Live numbers could not be read.",
      es: "No se pudieron leer los numeros.",
      pt: "Nao foi possivel ler os numeros."
    })), 4, "");
  }
  function homeHtml(dept) {
    var leadLive = "";
    var live = "";
    // Demand puts the floor first. Every other home keeps tools under the title, then live lists.
    if (dept.runningFirst) {
      try { leadLive = dbReady() ? liveRunning() : notLoaded(); } catch (err) { leadLive = liveFailed(); }
      try { live = dbReady() ? liveDemand() : ""; } catch (err) { live = liveFailed(); }
    } else {
      try { live = liveFor(dept.id); } catch (err) { live = liveFailed(); }
    }
    var banner = cloud() ? "" : '<div class="df-banner dept-span4">' + esc(tx({
      en: "This browser is not on the shared cloud database. Counts below are not live plant data.",
      es: "Este navegador no esta en la base compartida. Lo de abajo no es dato en vivo de la planta.",
      pt: "Este navegador nao esta na base compartilhada. O que aparece abaixo nao e dado ao vivo da planta."
    })) + "</div>";
    var head = '<div id="dept-home" class="dept-floor" data-dept="' + esc(dept.id) + '">' +
      '<div class="card dept-lead"><h2>' + esc(tx(dept.title)) + '</h2>' +
      '<p class="hint">' + esc(tx(dept.intro)) + "</p></div>";
    if (dept.runningFirst) return head + banner + leadLive + toolsHtml(dept) + live + "</div>";
    return head + toolsHtml(dept) + banner + live + "</div>";
  }

  function sameStop(a, b) {
    return !!(a && b && a.kind === b.kind && a.id === b.id);
  }
  function toolBy(field, id) {
    var keys = Object.keys(TOOLS);
    for (var i = 0; i < keys.length; i++) {
      if (TOOLS[keys[i]][field] === id) return TOOLS[keys[i]];
    }
    return null;
  }
  function destName(entry) {
    if (!entry) return "";
    if (entry.kind === "home") {
      var dept = deptById(entry.id);
      return dept ? tx(dept.label || dept.title) : "";
    }
    var tool = null;
    if (entry.kind === "go") tool = toolBy("go", entry.id);
    else if (entry.kind === "trace") tool = toolBy("trace", entry.id);
    else if (entry.kind === "mod") tool = toolBy("fn", entry.id);
    return tool ? tx(tool.title) : "";
  }
  function backPhrase(entry) {
    var name = destName(entry);
    if (!name) return tx({ en: "Back", es: "Volver", pt: "Voltar" });
    return tx({
      en: "Back to " + name,
      es: "Volver a " + name,
      pt: "Voltar para " + name
    });
  }
  function currentReturn() {
    if (backStack.length) return backStack[backStack.length - 1];
    return { kind: "home", id: barCurrent || "home" };
  }
  function toolIdForField(field, id) {
    var keys = Object.keys(TOOLS);
    var i;
    for (i = 0; i < keys.length; i++) {
      if (TOOLS[keys[i]][field] === id) return keys[i];
    }
    return "";
  }
  function toolIdForGo(goId) { return toolIdForField("go", goId); }
  function shellDept() {
    var dept = deptById(barCurrent);
    if (!dept || !dept.primary || !dept.subs) return null;
    return dept;
  }
  function toolInSubs(dept, toolId) {
    return !!(dept && toolId && dept.subs.indexOf(toolId) >= 0);
  }
  function noteShell(kind, id) {
    if (kind === "go" && id === "orders") {
      var lane = "retail";
      try { if (window.ORDER_LANE && typeof ORDER_LANE.current === "function") lane = ORDER_LANE.current(); } catch (eLane) {}
      id = lane === "ecom" ? "ordersecom" : "ordersretail";
    }
    var dept = shellDept();
    if (!dept) { shellHere = ""; return; }
    var field = kind === "trace" ? "trace" : (kind === "mod" ? "fn" : "go");
    var toolId = toolIdForField(field, id);
    shellHere = toolInSubs(dept, toolId) ? toolId : "";
  }
  function subEntry(entry) {
    var dept = shellDept();
    if (!entry || !dept) return false;
    var field = entry.kind === "trace" ? "trace" : (entry.kind === "mod" ? "fn" : (entry.kind === "go" ? "go" : ""));
    if (!field) return false;
    return toolInSubs(dept, toolIdForField(field, entry.id));
  }
  function toolStop(toolId) {
    var tool = TOOLS[toolId];
    if (!tool) return null;
    if (tool.go) return { kind: "go", id: tool.go };
    if (tool.trace) return { kind: "trace", id: tool.trace };
    if (tool.fn) return { kind: "mod", id: tool.fn };
    return null;
  }
  // Remember the screen we are leaving so Back can return to it.
  // Leaving a department home replaces the trail with that home.
  // Demand tabs are siblings: switching them does not add a step.
  // Department subtabs are siblings too.
  function pushBefore(next) {
    if (backRestoring || !next) return;
    if (sameStop(backHere, next)) return;
    if (backHere && backHere.kind === "go" && next.kind === "go" && DEMAND_TABS[backHere.id] && DEMAND_TABS[next.id]) return;
    if (subEntry(backHere) && subEntry(next)) return;
    if (backHere && backHere.kind === "trace" && next.kind === "trace") return;
    if (!backHere) {
      backStack = [{ kind: "home", id: barCurrent || "home" }];
      return;
    }
    if (backHere.kind === "home") {
      backStack = [backHere];
      return;
    }
    var top = backStack[backStack.length - 1];
    if (!sameStop(top, backHere)) backStack.push(backHere);
    if (backStack.length > 12) backStack.shift();
  }
  // Full-screen editors that already have their own Back stay as they are.
  function ownsBack(view) {
    if (view.querySelector("#pn-to, #po-vendor, #np-vendor, #po-sup, #sk-sku")) return true;
    if (view.querySelector("[onclick*='spoCloseDetail'], [onclick*='poCreateBack'], [onclick*='nonPoBack'], [onclick*='poNewClose'], [onclick*='skuEditClose'], [onclick*='UI.poBack']")) return true;
    return false;
  }
  function isDashboard(view) {
    return !!(view && view.querySelector(".df-lead"));
  }
  function onPrimary(view, dept) {
    if (!view || !dept) return false;
    if (dept.floorSel) return !!view.querySelector(dept.floorSel);
    return shellHere === dept.primary;
  }
  // Back on the primary view that only reopens that view is a loop.
  // Keep Back when it returns to some other screen.
  function floorBackHidden(view) {
    var dept = shellDept();
    if (!dept || !onPrimary(view, dept)) return false;
    var dest = currentReturn();
    if (!dest) return false;
    if (dest.kind === "home" && dest.id === dept.id) return true;
    var stop = toolStop(dept.primary);
    if (stop && sameStop(dest, stop)) return true;
    return false;
  }
  function deptShellEl(view) {
    return view ? view.querySelector("#dept-shell") : null;
  }
  function backIsPlaced(view, bar) {
    var shell = deptShellEl(view);
    if (shell) return shell.nextSibling === bar;
    return view.firstChild === bar;
  }
  function removeBackBar(view) {
    var bar = view && view.querySelector("#dept-backbar");
    if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
  }
  function restoreStop(entry) {
    if (!entry || entry.kind === "home") {
      showHome(entry && entry.id ? entry.id : (barCurrent || "home"));
      return;
    }
    var landed = false;
    backRestoring = true;
    try {
      if (entry.kind === "go" && typeof window.UI_go === "function") { window.UI_go(entry.id); landed = true; }
      else if (entry.kind === "trace" && window.TRACE && typeof TRACE.go === "function") { TRACE.go(entry.id); landed = true; }
      else if (entry.kind === "mod" && entry.id === "hist" && window.MFGHIST) { MFGHIST.open(); landed = true; }
      else if (entry.kind === "mod" && entry.id === "up" && window.MFGUPLOAD) { MFGUPLOAD.open(); landed = true; }
      else if (entry.kind === "mod" && entry.id === "sps" && window.SPSFEED) { SPSFEED.open(); landed = true; }
      else if (entry.kind === "mod" && entry.id === "shipments" && window.SHIPPING_SYNC) { SHIPPING_SYNC.open(); landed = true; }
      else if (entry.kind === "mod" && entry.id === "noscan" && window.ECOM_NOSCAN) { ECOM_NOSCAN.open(); landed = true; }
      else if (entry.kind === "mod" && entry.id === "health" && window.DATAHEALTH) { DATAHEALTH.open(); landed = true; }
      else if (entry.kind === "mod" && entry.id === "svc" && window.SERVICES) { SERVICES.open(); landed = true; }
      else if (entry.kind === "mod" && entry.id === "sqf" && window.SQFTASKS) { SQFTASKS.open(); landed = true; }
      else if (entry.kind === "mod" && entry.id === "allergenlog" && window.ALLERGENLOG) { ALLERGENLOG.open(); landed = true; }
      else if (entry.kind === "mod" && entry.id === "ferr" && window.FULFILL_ANALYTICS) { FULFILL_ANALYTICS.open(); landed = true; }
      else if (entry.kind === "mod" && entry.id === "qacheck" && window.QACHECK) { QACHECK.open(); landed = true; }
      else if (entry.kind === "mod" && entry.id === "fglots" && window.FGLOTS) { FGLOTS.open(); landed = true; }
      else if (entry.kind === "mod" && entry.id === "dtfg" && window.DTFINISHED) { DTFINISHED.open(); landed = true; }
      else if (entry.kind === "mod" && entry.id === "wastelog" && window.WASTELOG) { WASTELOG.open(); landed = true; }
      else if (entry.kind === "mod" && entry.id === "wipsnap" && window.WIPSNAP) { WIPSNAP.open(); landed = true; }
    } finally {
      backRestoring = false;
    }
    if (landed) backHere = entry;
    else showHome(barCurrent || "home");
  }
  // Department tabs refuse to switch while any field is focused. Back is a
  // deliberate leave, so an empty scan box (Receive and the lot stations
  // focus one on open) does not count. A field the user has typed in does.
  function backBlocked() {
    if (document.getElementById("po-vendor") || document.getElementById("po-sup") ||
        document.getElementById("np-vendor") || document.getElementById("pn-to") ||
        document.getElementById("sk-sku")) return true;
    var ae = document.activeElement;
    if (!ae || !ae.closest || !ae.closest("#view")) return false;
    if (ae.tagName !== "INPUT" && ae.tagName !== "TEXTAREA") return false;
    var typ = String(ae.type || "text").toLowerCase();
    if (typ === "button" || typ === "submit" || typ === "checkbox" || typ === "radio" || typ === "file" || typ === "hidden" || typ === "date" || typ === "time" || typ === "datetime-local") return false;
    return String(ae.value || "").trim() !== "";
  }
  function goBack() {
    var blocked = backPressBusy || backBlocked();
    backPressBusy = false;
    if (blocked) { toast(Lbusy()); return; }
    var prev = backStack.length ? backStack.pop() : { kind: "home", id: barCurrent || "home" };
    // Back already decided an empty scan box is not an unfinished entry.
    backLeaving = true;
    try { restoreStop(prev); } finally { backLeaving = false; }
  }
  function syncBackBar() {
    var view = document.getElementById("view");
    if (!view || painting || homeId) return;
    if (view.querySelector("#dept-home") || isDashboard(view) || floorBackHidden(view)) {
      removeBackBar(view);
      if (!backHere) backHere = { kind: "home", id: barCurrent || "home" };
      return;
    }
    if (ownsBack(view)) {
      removeBackBar(view);
      return;
    }
    var phrase = backPhrase(currentReturn());
    var bar = view.querySelector("#dept-backbar");
    if (bar && bar.getAttribute("data-label") === phrase && backIsPlaced(view, bar)) return;
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "dept-backbar";
      var btn = document.createElement("button");
      btn.type = "button";
      btn.id = "dept-back";
      btn.addEventListener("touchstart", function () { backPressBusy = backBlocked(); }, { passive: true });
      btn.addEventListener("mousedown", function () { backPressBusy = backBlocked(); });
      btn.addEventListener("click", function (e) {
        e.preventDefault();
        goBack();
      });
      bar.appendChild(btn);
    }
    bar.setAttribute("data-label", phrase);
    var button = bar.querySelector("button");
    button.setAttribute("aria-label", phrase);
    var label = button.querySelector(".dept-back-label");
    if (!label) {
      button.textContent = "";
      var ico = document.createElement("i");
      ico.className = "dept-back-ico";
      ico.setAttribute("data-lucide", "chevron-left");
      ico.setAttribute("aria-hidden", "true");
      label = document.createElement("span");
      label.className = "dept-back-label";
      button.appendChild(ico);
      button.appendChild(label);
    }
    label.textContent = phrase;
    if (button.querySelector("i.dept-back-ico")) {
      try { if (window.lucide && lucide.createIcons) lucide.createIcons(); } catch (e) {}
    }
    var shell = deptShellEl(view);
    if (!backIsPlaced(view, bar)) view.insertBefore(bar, shell ? shell.nextSibling : view.firstChild);
  }
  function wrapFn(obj, name, next) {
    if (!obj || typeof obj[name] !== "function" || obj[name].__deptBack) return;
    var orig = obj[name];
    var wrapped = function () {
      noteShell(next.kind, next.id);
      if (!backRestoring) {
        pushBefore(next);
        backHere = next;
      }
      return orig.apply(this, arguments);
    };
    wrapped.__deptBack = true;
    obj[name] = wrapped;
  }
  function wrapNavigation() {
    if (typeof window.UI_go === "function" && !window.UI_go.__deptBack) {
      var origGo = window.UI_go;
      var go = function (tab) {
        var nextId = String(tab || "");
        noteShell("go", nextId);
        if (!backRestoring) {
          if (nextId === "home") {
            /* Dashboard is a home. The wrapper clears the trail after render. */
          } else {
            var next = { kind: "go", id: nextId };
            pushBefore(next);
            backHere = next;
          }
        }
        var result = origGo.apply(this, arguments);
        if (!backRestoring && nextId === "home") {
          backHere = { kind: "home", id: "home" };
          backStack = [];
        }
        return result;
      };
      go.__deptBack = true;
      window.UI_go = go;
    }
    if (window.TRACE && typeof TRACE.go === "function" && !TRACE.go.__deptBack) {
      var origTrace = TRACE.go;
      var traceGo = function (tab) {
        var next = { kind: "trace", id: String(tab || "") };
        noteShell("trace", next.id);
        if (!backRestoring) {
          pushBefore(next);
          backHere = next;
        }
        return origTrace.apply(this, arguments);
      };
      traceGo.__deptBack = true;
      TRACE.go = traceGo;
    }
    wrapFn(window.MFGHIST, "open", { kind: "mod", id: "hist" });
    wrapFn(window.MFGUPLOAD, "open", { kind: "mod", id: "up" });
    wrapFn(window.SPSFEED, "open", { kind: "mod", id: "sps" });
    wrapFn(window.SHIPPING_SYNC, "open", { kind: "mod", id: "shipments" });
    wrapFn(window.ECOM_NOSCAN, "open", { kind: "mod", id: "noscan" });
    wrapFn(window.DATAHEALTH, "open", { kind: "mod", id: "health" });
    wrapFn(window.SERVICES, "open", { kind: "mod", id: "svc" });
    wrapFn(window.SQFTASKS, "open", { kind: "mod", id: "sqf" });
    wrapFn(window.ALLERGENLOG, "open", { kind: "mod", id: "allergenlog" });
    wrapFn(window.FULFILL_ANALYTICS, "open", { kind: "mod", id: "ferr" });
    wrapFn(window.QACHECK, "open", { kind: "mod", id: "qacheck" });
    wrapFn(window.FGLOTS, "open", { kind: "mod", id: "fglots" });
    wrapFn(window.DTFINISHED, "open", { kind: "mod", id: "dtfg" });
    wrapFn(window.WASTELOG, "open", { kind: "mod", id: "wastelog" });
    wrapFn(window.WIPSNAP, "open", { kind: "mod", id: "wipsnap" });
  }
  function leaveBoardMode() {
    if (!document.body.classList.contains("boardmode")) return;
    var prev = backRestoring;
    backRestoring = true;
    try { if (typeof window.UI_go === "function") window.UI_go("home"); } catch (e) {}
    backRestoring = prev;
    document.body.classList.remove("boardmode");
  }

  function paintHome(force) {
    var view = document.getElementById("view");
    var dept = deptById(homeId);
    if (!view || !dept || dept.passthrough) return;
    var root = view.querySelector("#dept-home");
    if (!force && root && root.getAttribute("data-dept") === homeId && root.getAttribute("data-lang") === lang()) return;
    painting = true;
    view.innerHTML = homeHtml(dept);
    var held = view.querySelector("#dept-home");
    if (held) held.setAttribute("data-lang", lang());
    painting = false;
    try { if (window.lucide && lucide.createIcons) lucide.createIcons(); } catch (e) {}
  }

  function renderBar() {
    var bar = document.getElementById("deptbar");
    if (!bar) return;
    shownLang = lang();
    bar.setAttribute("aria-label", tx({ en: "Departments", es: "Departamentos", pt: "Departamentos" }));
    var lit = barKey(barCurrent);
    bar.innerHTML = shownDepts().map(function (d) {
      var on = d.id === lit;
      return '<button type="button" class="dept-tab' + (on ? " on" : "") + '" data-dept="' + d.id + '" title="' + esc(tx(d.title || d.label)) + '"' +
        (on ? ' aria-current="page"' : "") + '>' +
        '<i class="dept-tab-ico" data-lucide="' + esc(d.icon || "circle") + '" aria-hidden="true"></i>' +
        '<span class="dept-tab-label">' + esc(tx(d.label)) + '</span></button>';
    }).join("");
    scrollActiveTab();
    try { if (window.lucide && lucide.createIcons) lucide.createIcons(); } catch (e) {}
  }

  function markBar() {
    var bar = document.getElementById("deptbar");
    if (!bar) return;
    if (lang() !== shownLang) { renderBar(); return; }
    var buttons = bar.querySelectorAll("[data-dept]");
    for (var i = 0; i < buttons.length; i++) {
      var on = buttons[i].getAttribute("data-dept") === barKey(barCurrent);
      buttons[i].classList.toggle("on", on);
      if (on) buttons[i].setAttribute("aria-current", "page");
      else buttons[i].removeAttribute("aria-current");
    }
    scrollActiveTab();
  }

  function scrollActiveTab() {
    var bar = document.getElementById("deptbar");
    if (!bar) return;
    var onBtn = bar.querySelector(".dept-tab.on");
    if (!onBtn) return;
    var r = onBtn.getBoundingClientRect();
    var b = bar.getBoundingClientRect();
    if (r.left < b.left) bar.scrollLeft -= (b.left - r.left + 8);
    else if (r.right > b.right) bar.scrollLeft += (r.right - b.right + 8);
  }

  function syncOffset() {
    var stack = document.getElementById("dept-stack");
    if (!stack) return;
    var h = stack.offsetHeight || 0;
    if (h) document.documentElement.style.setProperty("--dept-stack-h", h + "px");
    var shell = document.getElementById("dept-shell");
    if (shell) { fitSubs(shell); measureShell(shell); }
  }

  function showHome(id) {
    var blocked = !backLeaving && (pressBusy || entryInProgress());
    pressBusy = false;
    touchArmed = false;
    if (blocked) { toast(Lbusy()); return; }
    var dept = deptById(id);
    // Purchasing, Receiving, and Shipping moved into Inbound and Outbound.
    var alias = "";
    if (dept && dept.hidden && !dept.keep && dept.bar && liveDept(id)) { alias = dept.alias || ""; id = liveDept(id); dept = deptById(id); }
    if (!dept || dept.passthrough) return;
    if (id !== "inv") document.body.classList.remove("inv-floor");
    if (barKey(id) !== barKey(barCurrent)) foldOpen = {};
    releaseOtherViews();
    leaveBoardMode();
    barCurrent = id;
    paintTries = 0;
    closeDrawer();
    backHere = { kind: "home", id: id };
    backStack = [];
    if (dept.primary && TOOLS[dept.primary]) {
      homeId = "";
      shellHere = dept.primary;
      markBar();
      paintDeptActive();
      backRestoring = true;
      try { runTool(TOOLS[dept.primary]); } finally { backRestoring = false; }
      backHere = { kind: "home", id: id };
      backStack = [];
      shellHere = dept.primary;
      try { window.scrollTo(0, 0); } catch (e) {}
      dressShell();
      syncOffset();
      if (alias && alias !== dept.primary && toolInSubs(dept, alias)) openSub(alias);
      return;
    }
    homeId = id;
    paintHome();
    markBar();
    paintDeptActive();
    try { window.scrollTo(0, 0); } catch (e) {}
    syncOffset();
  }

  function openTool(id, fromShell) {
    var tool = TOOLS[id];
    if (!tool) return;
    var blocked = fromShell ? backBlocked() : (entryInProgress() && !document.getElementById("dept-home"));
    if (blocked) { toast(Lbusy()); return; }
    homeId = "";
    paintTries = 0;
    closeDrawer();
    markBar();
    runTool(tool);
    if (fromShell) {
      try { window.scrollTo(0, 0); } catch (e) {}
    }
  }

  // Subtabs replace each other. Back from one returns to the primary view.
  function openSub(id) {
    var dept = shellDept();
    var tool = TOOLS[id];
    if (!tool) return;
    if (!dept || !toolInSubs(dept, id)) {
      // Another tab owns this screen: open it there.
      var own = OWNER[id];
      if (own && (!dept || own !== dept.id)) window.DEPT.go(own, id);
      return;
    }
    if (backBlocked()) { toast(Lbusy()); return; }
    homeId = "";
    paintTries = 0;
    closeDrawer();
    shellHere = id;
    backHere = { kind: "home", id: dept.id };
    backStack = [];
    markBar();
    paintDeptActive();
    runTool(tool);
    try { window.scrollTo(0, 0); } catch (e) {}
  }

  function subLabel(dept, id) {
    if (dept.short && dept.short[id]) return tx(dept.short[id]);
    var tool = TOOLS[id];
    return tool ? tx(tool.title) : id;
  }
  // Rarely used subtabs sit behind one More button (dept.fold). Open when
  // one of them is showing, or after More is pressed on this department.
  var foldOpen = {};
  function subsHtml(dept) {
    var fold = dept.fold || [];
    var open = !!foldOpen[dept.id] || fold.indexOf(shellHere) >= 0;
    var tab = function (id) {
      var on = shellHere === id;
      var tool = TOOLS[id];
      return '<button type="button" class="' + (on ? "active" : "") + (fold.indexOf(id) >= 0 ? " dept-sub-fold" : "") + '" role="tab" data-dept-sub="' + esc(id) + '"' +
        (on ? ' aria-selected="true"' : ' aria-selected="false"') + '>' +
        (tool && tool.icon ? '<i class="dsg-ico" data-lucide="' + esc(tool.icon) + '" aria-hidden="true"></i>' : "") +
        '<span>' + esc(subLabel(dept, id)) + "</span></button>";
    };
    var groups = dept.groups || [{ key: "", ids: dept.subs.filter(function (id) { return fold.indexOf(id) < 0; }) }];
    var body = groups.map(function (g) {
      var name = g.key && NAV_GROUPS[g.key] ? '<span class="dsg-l">' + esc(tx(NAV_GROUPS[g.key])) + "</span>" : "";
      return '<div class="dsg">' + name + g.ids.map(tab).join("") + "</div>";
    }).join("");
    if (fold.length) {
      var moreBtn = '<button type="button" class="dept-more" data-dept-fold="' + esc(dept.id) + '" aria-expanded="' + (open ? "true" : "false") + '">' +
        esc(open ? tx({ en: "Less", es: "Menos", pt: "Menos" }) : tx({ en: "More", es: "Mas", pt: "Mais" }) + " (" + fold.length + ")") + ' <span aria-hidden="true">' + (open ? "&#9662;" : "&#9656;") + "</span></button>";
      body += '<div class="dsg dsg-more">' + moreBtn + (open ? fold.map(tab).join("") : "") + "</div>";
    }
    return '<div class="dsg-wrap"><div class="ordtabs dept-subs dept-subs-g" role="tablist">' + body + "</div>" +
      '<span class="dsg-fade dsg-fade-l" aria-hidden="true"></span><span class="dsg-fade dsg-fade-r" aria-hidden="true">&rsaquo;</span></div>';
  }
  // Section row on a narrow screen: fade the edge that has more tabs past it,
  // and bring the open tab into view. Runs on render, scroll, and resize.
  function fitSubs(shell) {
    var wrap = shell && shell.querySelector ? shell.querySelector(".dsg-wrap") : null;
    var row = wrap ? wrap.querySelector(".dept-subs-g") : null;
    if (!row) return;
    var paint = function () {
      var max = row.scrollWidth - row.clientWidth;
      wrap.classList.toggle("dsg-more-l", row.scrollLeft > 2);
      wrap.classList.toggle("dsg-more-r", max > 2 && row.scrollLeft < max - 2);
    };
    if (!row.__dsgScroll) {
      row.__dsgScroll = true;
      row.addEventListener("scroll", paint, { passive: true });
      var on = row.querySelector("button.active");
      if (on && row.scrollWidth > row.clientWidth) {
        var left = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
        row.scrollLeft = Math.max(0, left);
      }
    }
    paint();
  }
  function actionsHtml(dept) {
    if (!dept.actions || !dept.actions.length) return "";
    return '<div class="dept-actions"><h2 class="dept-sec">' + esc(tx({ en: "Actions", es: "Acciones", pt: "Acoes" })) + '</h2><div class="dept-action-row">' +
      dept.actions.map(function (id) {
        var label = dept.actionShort && dept.actionShort[id] ? tx(dept.actionShort[id]) : "";
        return cardHtml(id, label);
      }).join("") + "</div></div>";
  }
  function measureShell(shell) {
    if (!shell) {
      document.documentElement.style.removeProperty("--inv-shell-h");
      return;
    }
    var h = shell.offsetHeight || 0;
    if (h) document.documentElement.style.setProperty("--inv-shell-h", h + "px");
  }
  function dressShell() {
    var view = document.getElementById("view");
    if (!view) return;
    var dept = shellDept();
    var show = !!(dept && !view.querySelector("#dept-home"));
    var floor = !!(show && onPrimary(view, dept));
    document.body.classList.toggle("inv-floor", !!(floor && dept.floorClass === "inv-floor"));
    var existing = document.getElementById("dept-shell");
    if (!show) {
      if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
      measureShell(null);
      return;
    }
    var langNow = lang();
    var floorFlag = floor ? "1" : "0";
    if (existing && existing.getAttribute("data-lang") === langNow && existing.getAttribute("data-dept") === dept.id && existing.getAttribute("data-here") === shellHere && existing.getAttribute("data-floor") === floorFlag && view.firstChild === existing) {
      measureShell(existing);
      return;
    }
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
    var shell = document.createElement("div");
    shell.id = "dept-shell";
    shell.setAttribute("data-lang", langNow);
    shell.setAttribute("data-dept", dept.id);
    shell.setAttribute("data-here", shellHere);
    shell.setAttribute("data-floor", floorFlag);
    shell.innerHTML = subsHtml(dept) + (floor ? actionsHtml(dept) : "");
    view.insertBefore(shell, view.firstChild);
    try { if (window.lucide && lucide.createIcons) lucide.createIcons(); } catch (e) {}
    fitSubs(shell);
    measureShell(shell);
  }

  function onBarClick(e) {
    var btn = e.target && e.target.closest ? e.target.closest("[data-dept]") : null;
    if (!btn) return;
    showHome(btn.getAttribute("data-dept"));
  }

  function onViewClick(e) {
    var fb = e.target && e.target.closest ? e.target.closest("[data-dept-fold]") : null;
    if (fb) {
      var fid = fb.getAttribute("data-dept-fold");
      var fdept = deptById(fid);
      foldOpen[fid] = !(foldOpen[fid] || (fdept && (fdept.fold || []).indexOf(shellHere) >= 0));
      var sh = document.getElementById("dept-shell");
      if (sh) sh.setAttribute("data-here", "~");
      dressShell();
      return;
    }
    var sub = e.target && e.target.closest ? e.target.closest("[data-dept-sub]") : null;
    if (sub) {
      openSub(sub.getAttribute("data-dept-sub"));
      return;
    }
    var btn = e.target && e.target.closest ? e.target.closest("[data-dept-tool]") : null;
    if (!btn) return;
    openTool(btn.getAttribute("data-dept-tool"), !!btn.closest("#dept-shell"));
  }

  function noteDashboard() {
    if (homeId) return;
    var view = document.getElementById("view");
    if (!view || !view.querySelector(".df-lead")) return;
    if (barCurrent !== "home") {
      barCurrent = "home";
      markBar();
      paintDeptActive();
    }
    shellHere = "desk";
  }

  function onView() {
    if (painting) return;
    if (lang() !== shownLang) renderBar();
    noteDashboard();
    dressShell();
    if (!homeId) { syncBackBar(); return; }
    var view = document.getElementById("view");
    if (!view) return;
    var root = view.querySelector("#dept-home");
    if (root && root.getAttribute("data-dept") === homeId && root.getAttribute("data-lang") === lang()) return;
    if (paintTries > 4) return;
    paintTries++;
    paintHome();
  }

  function onNav() {
    if (painting) return;
    ensureRelease();
    injectDeptNav();
  }

  function paintDeptActive() {
    var nav = document.getElementById("nav");
    if (!nav) return;
    var current = homeId || barCurrent;
    var buttons = nav.querySelectorAll("#dept-nav-homes [data-dept-nav]");
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].classList.toggle("active", buttons[i].getAttribute("data-dept-nav") === barKey(current));
    }
  }

  function injectDeptNav() {
    var nav = document.getElementById("nav");
    if (!nav || !nav.querySelector(".navitem, .navlabel")) return;
    var existing = document.getElementById("dept-nav-homes");
    if (existing && existing.getAttribute("data-lang") === lang()) return;
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
    var block = document.createElement("div");
    block.className = "navgroup";
    block.id = "dept-nav-homes";
    block.setAttribute("data-lang", lang());
    var label = tx({ en: "Departments", es: "Departamentos", pt: "Departamentos" });
    block.innerHTML = '<div class="navlabel">' + esc(label) + '</div>' +
      shownDepts().map(function (d) {
        var on = d.id === barKey(homeId || barCurrent);
        return '<button type="button" class="navitem' + (on ? " active" : "") + '" data-dept-nav="' + esc(d.id) + '">' +
          '<i class="navico" data-lucide="' + esc(d.icon || "layout-grid") + '"></i><span>' + esc(tx(d.title || d.label)) + '</span></button>';
      }).join("");
    var firstGroup = nav.querySelector(".navgroup");
    if (firstGroup) nav.insertBefore(block, firstGroup);
    else nav.appendChild(block);
    try { if (window.lucide && lucide.createIcons) lucide.createIcons(); } catch (e) {}
  }

  function styleOnce() {
    if (document.getElementById("dept-style")) return;
    var s = document.createElement("style");
    s.id = "dept-style";
    s.textContent = [
      "#dept-stack{position:sticky;top:0;z-index:70}",
      "#dept-stack header{padding:8px 14px!important;gap:12px!important}",
      "#dept-stack .logo{font-size:22px!important;line-height:1.1!important;letter-spacing:.2px!important}",
      "#dept-stack .sub{font-size:13px!important;line-height:1.25!important}",
      "#dept-stack .beta{font-size:11px!important;padding:2px 6px!important;margin-left:6px!important}",
      "#dept-stack .navtoggle{padding:6px 11px!important;font-size:20px!important;margin-right:4px!important}",
      "#dept-stack .modebadge{padding:4px 10px!important;font-size:12px!important}",
      "#dept-stack .lang button{padding:5px 10px!important;font-size:13px!important;margin-left:4px!important}",
      "#deptbar{display:flex;width:100%;box-sizing:border-box;gap:4px;align-items:stretch;overflow-x:auto;background:#f4f7fb;border-bottom:1px solid var(--line,#d7dde6);padding:6px 6px 7px;scrollbar-width:thin;-webkit-overflow-scrolling:touch}",
      "#deptbar .dept-tab{flex:1 1 0;min-width:0;display:flex;flex-direction:row;align-items:center;justify-content:center;gap:6px;text-align:center;font-family:inherit;font-weight:800;font-size:13px;line-height:1.1;color:var(--navy,#04223B);background:#fff;border:1px solid #c5d3e2;border-radius:8px;padding:8px 8px;cursor:pointer;min-height:46px;box-shadow:0 1px 0 rgba(4,34,59,.12)}",
      "#deptbar .dept-tab .dept-tab-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      "#deptbar .dept-tab .dept-tab-ico, #deptbar .dept-tab svg.dept-tab-ico{flex:0 0 auto;width:18px;height:18px;color:var(--blue,#006DB6);stroke-width:2.25}",
      "#deptbar .dept-tab:hover{border-color:var(--blue,#006DB6);background:#f3f8fc}",
      "#deptbar .dept-tab.on{background:var(--orange,#F26B21);color:#fff;border-color:#d4530d;box-shadow:0 2px 0 rgba(180,62,8,.35)}",
      "#deptbar .dept-tab.on .dept-tab-ico, #deptbar .dept-tab.on svg.dept-tab-ico{color:#fff}",
      "#deptbar .dept-tab:focus-visible{outline:3px solid var(--blue,#006DB6);outline-offset:2px}",
      "nav#nav{position:fixed!important;top:0;left:-320px!important;bottom:0;height:100vh;max-height:none!important;width:300px!important;flex:none!important;z-index:80;transform:none!important;transition:left .22s ease;box-shadow:2px 0 14px rgba(0,0,0,.25);visibility:visible!important;pointer-events:auto!important;overflow-y:auto!important;background:#fff}",
      "nav#nav.open{left:0!important}",
      "#navToggle,.navtoggle{display:inline-block!important}",
      "#navBackdrop.show{display:block!important;position:fixed!important;inset:0!important;background:rgba(0,0,0,.4);z-index:75}",
      ".layout{display:block!important;max-width:none!important;width:100%!important;margin:0!important}",
      "main{padding:4px 6px 12px!important}",
      "main,#view{max-width:none!important;width:100%!important;flex:none!important}",
      "#view:has(>.df-lead){display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;align-items:stretch}",
      "#view:has(>.df-lead)>.df-banner,#view:has(>.df-lead)>.df-lead,#view:has(>.df-lead)>#df-out,#view:has(>.df-lead)>#df-pastdue,#view:has(>.df-lead)>#df-inbound,#view:has(>.df-lead)>#df-also,#view:has(>.df-lead)>.df-note{grid-column:1 / -1}",
      "#view:has(>.df-lead)>.df-grid{display:contents}",
      "#view .df-grid{gap:6px;margin:0}",
      "#view .df-grid>.card,#view #df-inbound,#view #df-out,#view #df-pastdue,#view #df-also>.card,#view .df-lead{padding:8px 10px;border-radius:8px;margin:0}",
      "#view .df-lead h2{font-size:16px;margin:0}",
      "#view .df-head{margin:0 0 4px;gap:6px}",
      "#view .df-head h2{font-size:15px}",
      "#view .df-empty{font-size:14px;margin:4px 0 2px}",
      "#view .df-scroll{max-height:280px}",
      "#view table.df.df-wide{min-width:0}",
      "#view table.df th,#view table.df td{padding:4px 6px}",
      "#view .df-note{margin:0}",
      "#dept-daily-link{display:inline-block;margin:6px 0 0;padding:0;border:0;background:transparent;color:var(--blue,#006DB6);font:800 13px inherit;cursor:pointer}",
      "#dept-home.dept-floor{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;align-items:start;padding:0 0 12px}",
      "#dept-home>.card,#dept-home .dept-stat{padding:8px 10px;border-radius:8px;margin:0}",
      "#dept-home .dept-lead,#dept-home .dept-span4,#dept-home .dept-statrow,#dept-home .dept-tools,#dept-home .df-banner{grid-column:1 / -1}",
      "#dept-home .dept-span2{grid-column:span 2}",
      "#dept-home .dept-lead h2{font-size:16px;margin:0;color:var(--navy,#04223B)}",
      "#dept-home .dept-lead .hint{margin:2px 0 0;font-size:12px}",
      "#dept-home .dept-statrow{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}",
      "#dept-home .dept-n{font-size:22px;font-weight:800;line-height:1.05;color:var(--navy,#04223B)}",
      "#dept-home .dept-l{font-size:12px;font-weight:700;color:#3d4c5e;margin-top:2px}",
      "#dept-home .dept-stat.dept-bad .dept-n{color:#B52024}",
      "#dept-home .dept-stat.dept-warn .dept-n{color:#9a5b00}",
      "#dept-home .df-head{margin:0 0 4px}",
      "#dept-home .df-head h2,#dept-home h2.sub2{font-size:15px;margin:0 0 4px;padding-bottom:2px}",
      "#dept-home .df-sub{margin:0 0 4px;font-size:12px}",
      "#dept-home .df-empty{margin:4px 0 2px;font-size:14px}",
      "#dept-home .df-scroll{max-height:280px}",
      "#dept-home table.df th,#dept-home table.df td{padding:4px 6px}",
      "#dept-home table.df td.right,#dept-home table.df th.right{text-align:right}",
      ".df-banner{border:1px solid #E39412;background:#FFF8EC;border-radius:8px;padding:8px 10px;margin:0;font-weight:700;color:#1a1204}",
      ".df-pill{display:inline-block;font-size:11px;font-weight:800;letter-spacing:.3px;padding:2px 7px;border-radius:999px;color:#fff;vertical-align:middle}",
      ".df-out{background:#B52024}.df-low{background:#E39412;color:#1a1204}.df-open{background:#1F3864}.df-ship{background:#2E6FB5}.df-done{background:#5e6b7a}",
      "table.df{width:100%;border-collapse:collapse}",
      "table.df th{font-size:12px;text-align:left;color:#3d4c5e;font-weight:800;padding:4px 6px;border-bottom:1px solid var(--line,#d7dde6);position:sticky;top:0;background:#fff}",
      "table.df td{padding:4px 6px;border-bottom:1px solid #eef2f6;vertical-align:top;font-size:13px}",
      ".df-name{font-weight:800;color:var(--navy,#04223B)}",
      ".df-meta{font-size:12px;color:#3d4c5e;font-weight:600}",
      ".df-empty{margin:4px 0 2px;font-weight:800;color:var(--navy,#1F3864);font-size:14px}",
      ".df-sub{margin:0 0 4px;color:#3d4c5e;font-size:12px}",
      ".df-scroll{max-height:280px;overflow:auto}",
      ".df-more{display:block;width:100%;margin-top:6px;background:#fff;border:1px solid var(--line,#d7dde6);border-radius:8px;padding:6px 10px;font-family:inherit;font-weight:700;font-size:13px;color:var(--navy,#1F3864);cursor:pointer}",
      ".dept-jump{border:0;background:transparent;color:var(--blue,#006DB6);font:800 12px inherit;cursor:pointer;padding:0;white-space:nowrap}",
      "#dept-home .dept-sec{margin:8px 0 4px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#5c6b7c;font-weight:800}",
      "#dept-home .dept-tools{margin-top:0}",
      "#dept-home .dept-tools .dept-sec:first-child{margin-top:2px}",
      "#dept-home .dept-statrow,#dept-home>.df-banner{margin-top:2px}",
      "#dept-home .dept-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:6px}",
      "#dept-home .dept-card{display:flex;flex-direction:row;align-items:flex-start;gap:8px;text-align:left;background:#fff;border:1px solid var(--line,#d7dde6);border-radius:8px;padding:6px 8px;cursor:pointer;min-height:0;box-shadow:none;font-family:inherit;color:inherit;width:100%}",
      "#dept-home .dept-card:hover{border-color:var(--blue,#006DB6);box-shadow:0 4px 14px rgba(4,34,59,.08)}",
      "#dept-home .dept-card:focus-visible{outline:3px solid var(--blue,#006DB6);outline-offset:2px}",
      "#dept-home .dept-ico{color:var(--orange,#F26B21);width:18px;height:18px;margin:1px 0 0;flex:none}",
      "#dept-home .dept-ico svg{width:18px;height:18px;stroke-width:1.75}",
      "#dept-home .dept-card-copy{min-width:0}",
      "#dept-home .dept-card strong{display:block;font-size:13px;color:var(--navy,#04223B);margin:0 0 1px}",
      "#dept-home .dept-card-copy>span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:11px;color:#3d4c5e;line-height:1.25;font-weight:500}",
      "body.boardmode #deptbar{display:none!important}",
      "#dept-backbar{position:sticky;top:var(--dept-stack-h,0px);z-index:40;display:flex;align-items:center;box-sizing:border-box;margin:-4px -6px 8px;padding:8px 6px 0;background:#eef1f5;border:0;border-radius:0}",
      "#dept-back{display:inline-flex;align-items:center;gap:6px;max-width:100%;min-height:36px;margin:0;padding:6px 12px 6px 8px;border:1px solid #c5d3e2;border-radius:8px;background:#fff;color:var(--navy,#04223B);box-shadow:0 1px 0 rgba(4,34,59,.12);font-family:inherit;font-weight:700;font-size:13px;line-height:1.1;letter-spacing:0;cursor:pointer}",
      "#dept-back:hover{border-color:var(--blue,#006DB6);background:#f3f8fc;text-decoration:none}",
      "#dept-back:focus-visible{outline:3px solid var(--blue,#006DB6);outline-offset:2px}",
      "#dept-back .dept-back-ico,#dept-back svg.dept-back-ico{flex:0 0 auto;width:16px;height:16px;color:var(--blue,#006DB6);stroke-width:2.25}",
      "#dept-back .dept-back-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      "body.boardmode #dept-backbar{position:fixed;top:8px;left:8px;z-index:90;display:inline-flex;width:auto;max-width:calc(100vw - 16px);margin:0;padding:0;background:transparent}",
      "body.boardmode #dept-back{background:rgba(255,255,255,.96);box-shadow:0 2px 8px rgba(0,0,0,.28)}",
      "@media print{#dept-backbar{display:none!important}}",
      "#dept-shell{position:sticky;top:var(--dept-stack-h,0px);z-index:45;background:#eef1f5;margin:-4px -6px 8px;padding:8px 6px 6px}",
      "#dept-shell .dept-subs{flex-wrap:wrap;margin:0}",
      "#dept-shell .dept-more{font:inherit;font-weight:700;font-size:13px;color:#006DB6;background:#fff;border:1px dashed #9fb3c8;border-radius:999px;padding:6px 12px;cursor:pointer}",
      "#dept-shell .dept-sub-fold{opacity:.9;font-style:italic}",
      "#dept-shell .dept-actions{margin-top:8px}",
      "#dept-shell .dept-sec{margin:0 0 4px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#5c6b7c;font-weight:800}",
      "#dept-shell .dept-action-row{display:flex;gap:6px;overflow-x:auto;padding-bottom:2px}",
      "#dept-shell .dept-card{flex:1 0 168px;max-width:280px;display:flex;flex-direction:row;align-items:flex-start;gap:8px;text-align:left;background:#fff;border:1px solid var(--line,#d7dde6);border-radius:8px;padding:6px 8px;cursor:pointer;min-height:0;box-shadow:none;font-family:inherit;color:inherit;width:auto}",
      "#dept-shell .dept-card:hover{border-color:var(--blue,#006DB6)}",
      "#dept-shell .dept-card:focus-visible{outline:3px solid var(--blue,#006DB6);outline-offset:2px}",
      "#dept-shell .dept-ico{color:var(--orange,#F26B21);width:18px;height:18px;margin:1px 0 0;flex:none}",
      "#dept-shell .dept-ico svg{width:18px;height:18px;stroke-width:1.75}",
      "#dept-shell .dept-card-copy{min-width:0}",
      "#dept-shell .dept-card strong{display:block;font-size:13px;color:var(--navy,#04223B);margin:0 0 1px}",
      "#dept-shell .dept-card-copy>span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:11px;color:#3d4c5e;line-height:1.25;font-weight:500}",
      "body.inv-floor #dept-shell{order:-2}",
      "body.inv-floor #view{display:flex;flex-direction:column;gap:6px}",
      "body.inv-floor #view>.secalert{order:-1}",
      "body.inv-floor #view>.card:has(#dashBody){order:-1;display:flex;flex-direction:column}",
      "body.inv-floor .ivx-dashcard>#ivx-root{order:-1}",
      "#view:has(>.df-lead)>#dept-shell{grid-column:1 / -1}",
      "#view:has(#dept-shell[data-dept='demand']) .dmd-family{display:none!important}",
      "body.boardmode #dept-shell{display:none!important}",
      "body:has(#dept-shell) #dept-backbar{top:calc(var(--dept-stack-h, 0px) + var(--inv-shell-h, 0px))}",
      "@media print{#dept-shell{display:none!important}}",
      "@media(max-width:1100px){#view:has(>.df-lead){grid-template-columns:repeat(2,minmax(0,1fr))}#dept-home.dept-floor,#dept-home .dept-statrow{grid-template-columns:repeat(2,minmax(0,1fr))}#dept-home .dept-span2{grid-column:1 / -1}}",
      "@media(max-width:700px){#view:has(>.df-lead){grid-template-columns:1fr}#dept-home.dept-floor,#dept-home .dept-statrow{grid-template-columns:1fr}#dept-home .dept-span2{grid-column:1 / -1}}",
      "@media(max-width:1360px){#deptbar .dept-tab{font-size:12px;gap:4px;padding:8px 4px}#deptbar .dept-tab .dept-tab-ico,#deptbar .dept-tab svg.dept-tab-ico{width:16px;height:16px}}",
      "@media(max-width:1180px){#deptbar .dept-tab{flex:1 0 112px;min-width:112px}}",
      "@media(max-width:640px){#deptbar .dept-tab{flex:1 0 92px;min-width:92px;min-height:54px;flex-direction:column;gap:2px;padding:6px 4px;font-size:11px}#deptbar .dept-tab .dept-tab-label{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;text-align:center;line-height:1.05}}",
      "@media print{#deptbar{display:none!important}}",
      "#dept-stack header{padding:5px 12px!important;gap:10px!important}",
      "#dept-stack .logo{font-size:18px!important}",
      "#dept-stack .sub{font-size:11px!important}",
      "#dept-stack .beta{font-size:9px!important;padding:1px 5px!important}",
      "#dept-stack .navtoggle{padding:3px 9px!important;font-size:16px!important}",
      "#dept-stack .modebadge{padding:2px 8px!important;font-size:10px!important}",
      "#dept-stack .lang button{padding:3px 8px!important;font-size:12px!important}",
      "#deptbar{display:flex;flex-wrap:nowrap;gap:1px;align-items:stretch;overflow:visible;background:var(--navy,#04223B);border:0;border-top:1px solid rgba(255,255,255,.08);padding:0 8px}",
      "#deptbar .dept-tab{flex:0 0 auto;min-width:0;min-height:0;display:flex;flex-direction:row;align-items:center;gap:5px;font-family:inherit;font-weight:700;font-size:13px;line-height:1.1;color:#c3d1df;background:transparent;border:0;border-bottom:2px solid transparent;border-radius:0;padding:7px 11px 6px;box-shadow:none;white-space:nowrap}",
      "#deptbar .dept-tab .dept-tab-ico,#deptbar .dept-tab svg.dept-tab-ico{width:14px;height:14px;color:currentColor;opacity:.9;stroke-width:2.2}",
      "#deptbar .dept-tab:hover{color:#fff;background:rgba(255,255,255,.07);border-color:transparent}",
      "#deptbar .dept-tab.on{color:#fff;background:rgba(242,107,33,.18);border-bottom-color:var(--orange,#F26B21);box-shadow:none}",
      "#deptbar .dept-tab.on .dept-tab-ico,#deptbar .dept-tab.on svg.dept-tab-ico{color:var(--orange,#F26B21);opacity:1}",
      "#deptbar .dept-tab:focus-visible{outline:2px solid #fff;outline-offset:-2px}",
      "@media(max-width:1400px){#deptbar .dept-tab{padding:7px 8px 6px;font-size:12.5px;gap:4px}}",
      "@media(max-width:1280px){#deptbar{padding:0 4px}#deptbar .dept-tab{padding:6px 5px 5px;font-size:12px;gap:3px}#deptbar .dept-tab svg.dept-tab-ico{width:13px;height:13px}}",
      "@media(max-width:1100px){#deptbar .dept-tab{padding:6px 3px 5px;font-size:11px;gap:2px}#deptbar .dept-tab svg.dept-tab-ico{width:12px;height:12px}}",
      "@media(max-width:900px){#deptbar{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:3px;padding:5px 6px 6px}#deptbar .dept-tab{justify-content:center;border:0;border-radius:7px;background:rgba(255,255,255,.07);padding:6px 4px;white-space:normal}#deptbar .dept-tab .dept-tab-label{white-space:normal;overflow:visible;text-overflow:clip;line-height:1.05}#deptbar .dept-tab.on{background:var(--orange,#F26B21);color:#fff}#deptbar .dept-tab.on svg.dept-tab-ico{color:#fff}}",
      "@media(max-width:640px){#deptbar{grid-template-columns:repeat(4,minmax(0,1fr));gap:2px;padding:4px 4px 5px}#deptbar .dept-tab{flex-direction:column;gap:2px;font-size:11px;letter-spacing:0;padding:5px 2px;min-height:44px}#deptbar .dept-tab .dept-tab-label{max-width:100%;overflow:visible;text-overflow:clip;white-space:normal;display:block;line-height:1.05}#deptbar .dept-tab svg.dept-tab-ico{width:15px;height:15px}}",
      "#dept-shell{background:#fff;border-bottom:1px solid var(--line,#d7dde6);margin:-4px -6px 8px;padding:3px 8px}",
      ".dsg-wrap{position:relative}",
      "#dept-shell .dept-subs-g{display:flex;flex-wrap:nowrap;align-items:center;gap:0;margin:0;padding:1px 0;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}",
      "#dept-shell .dept-subs-g::-webkit-scrollbar{display:none}",
      "#dept-shell .dsg{display:flex;align-items:center;gap:2px;padding:0 8px;border-left:1px solid #e3e8ef;flex:none}",
      "#dept-shell .dsg:first-child{border-left:0;padding-left:0}",
      "#dept-shell .dsg-l{font-size:9.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#7a8797;margin-right:3px;white-space:nowrap}",
      "#dept-shell .dept-subs-g button[data-dept-sub]{display:inline-flex;align-items:center;gap:4px;font-family:inherit;font-size:12.5px;font-weight:700;line-height:1.2;color:#3b4a5c;background:transparent;border:0;border-radius:6px;padding:4px 8px;white-space:nowrap;cursor:pointer;font-style:normal;opacity:1}",
      "#dept-shell .dept-subs-g button[data-dept-sub]:hover{background:#E1EEF7}",
      "#dept-shell .dept-subs-g button[data-dept-sub].active{background:var(--navy,#04223B);color:#fff}",
      "#dept-shell .dsg-ico,#dept-shell svg.dsg-ico{width:13px;height:13px;flex:none;color:var(--blue,#006DB6);stroke-width:2}",
      "#dept-shell button.active svg.dsg-ico{color:#fff}",
      "#dept-shell .dept-subs-g .dept-more{font-family:inherit;font-size:12px;font-weight:700;color:var(--blue,#006DB6);background:#fff;border:1px dashed #9fb3c8;border-radius:6px;padding:3px 8px;white-space:nowrap;cursor:pointer}",
      "#dept-shell .dsg-fade{position:absolute;top:0;bottom:0;width:36px;pointer-events:none;display:none;align-items:center;justify-content:flex-end;padding-right:3px;color:var(--blue,#006DB6);font-weight:800;font-size:18px}",
      "#dept-shell .dsg-fade-l{left:0;background:linear-gradient(90deg,#fff,rgba(255,255,255,0))}",
      "#dept-shell .dsg-fade-r{right:0;background:linear-gradient(270deg,#fff 45%,rgba(255,255,255,0))}",
      "#dept-shell .dsg-more-l .dsg-fade-l,#dept-shell .dsg-more-r .dsg-fade-r{display:flex}",
      "@media(max-width:640px){#dept-shell .dept-subs-g button[data-dept-sub]{font-size:13px;padding:6px 9px}}"
    ].join("");
    document.head.appendChild(s);
  }

  function buildBar() {
    if (document.getElementById("deptbar")) return;
    styleOnce();
    var header = document.querySelector("header");
    var stack = document.getElementById("dept-stack");
    if (!stack && header && header.parentNode) {
      stack = document.createElement("div");
      stack.id = "dept-stack";
      header.parentNode.insertBefore(stack, header);
      stack.appendChild(header);
    }
    var bar = document.createElement("nav");
    bar.id = "deptbar";
    bar.setAttribute("aria-label", tx({ en: "Departments", es: "Departamentos", pt: "Departamentos" }));
    if (stack) stack.appendChild(bar);
    else {
      var layout = document.querySelector(".layout");
      if (layout && layout.parentNode) layout.parentNode.insertBefore(bar, layout);
      else document.body.appendChild(bar);
    }
    bar.addEventListener("touchstart", function (e) {
      var btn = e.target && e.target.closest ? e.target.closest("[data-dept]") : null;
      if (!btn) return;
      touchArmed = true;
      pressBusy = entryInProgress();
    }, { passive: true });
    bar.addEventListener("mousedown", function (e) {
      var btn = e.target && e.target.closest ? e.target.closest("[data-dept]") : null;
      if (!btn) return;
      if (touchArmed) { touchArmed = false; return; }
      pressBusy = entryInProgress();
    });
    bar.addEventListener("click", onBarClick);
    renderBar();
    syncOffset();
  }

  function boot() {
    wrapNavigation();
    buildBar();
    var nav = document.getElementById("nav");
    if (nav) nav.removeAttribute("aria-hidden");
    var toggle = document.getElementById("navToggle");
    if (toggle) toggle.removeAttribute("aria-hidden");
    if (nav && !nav.__deptHomeClick) {
      nav.__deptHomeClick = true;
      nav.addEventListener("touchstart", function (e) {
        var btn = e.target && e.target.closest ? e.target.closest("[data-dept-nav]") : null;
        if (!btn) return;
        touchArmed = true;
        pressBusy = entryInProgress();
      }, { passive: true });
      nav.addEventListener("mousedown", function (e) {
        var btn = e.target && e.target.closest ? e.target.closest("[data-dept-nav]") : null;
        if (!btn) return;
        if (touchArmed) { touchArmed = false; return; }
        pressBusy = entryInProgress();
      });
      nav.addEventListener("click", function (e) {
        var btn = e.target && e.target.closest ? e.target.closest("[data-dept-nav]") : null;
        if (!btn) return;
        showHome(btn.getAttribute("data-dept-nav"));
      });
    }
    var view = document.getElementById("view");
    if (nav && !nav.__deptObs && typeof MutationObserver === "function") {
      var nobs = new MutationObserver(onNav);
      nav.__deptObs = nobs;
      nobs.observe(nav, { childList: true });
      ensureRelease();
    }
    if (view && !view.__deptViewObs && typeof MutationObserver === "function") {
      var vobs = new MutationObserver(onView);
      view.__deptViewObs = vobs;
      vobs.observe(view, { childList: true });
      view.addEventListener("click", onViewClick);
    }
    if (!document.documentElement.__deptNavClick) {
      document.documentElement.__deptNavClick = true;
      document.addEventListener("click", function (e) {
        var t = e.target && e.target.closest ? e.target.closest("#nav .navitem") : null;
        if (!t || t.id === "dept-release" || t.getAttribute("data-dept-nav")) return;
        if (homeId) homeId = "";
        barCurrent = deptOfNav(t);
        // Light the section tab for the screen this menu item opens.
        var navT = navTool(t);
        if (navT && toolInSubs(deptById(barCurrent), navT)) shellHere = navT;
        markBar();
        paintDeptActive();
      }, true);
    }
    if (!window.__deptResize) {
      window.__deptResize = true;
      window.addEventListener("resize", syncOffset);
    }
    if (!window.__deptData && window.DB && typeof DB.onChange === "function") {
      window.__deptData = true;
      DB.onChange(function () { if (homeId && !painting) paintHome(true); });
    }
    if (!document.documentElement.__deptDrawerOff) {
      document.documentElement.__deptDrawerOff = true;
      document.addEventListener("click", onDrawerOutside);
      document.addEventListener("keydown", onDrawerKey);
    }
    window.SMK_VIEW_LOCKS = window.SMK_VIEW_LOCKS || [];
    window.SMK_VIEW_LOCKS.push(function () { return !!homeId; });
    // v326: Home opens on Big picture. A floor TV link (?board=) is left alone.
    if (!boardLink()) {
      barCurrent = "home";
      shellHere = "desk";
      markBar();
    }
    noteDashboard();
    dressShell();
    syncBackBar();
  }
  function boardLink() {
    try { return !!(new URLSearchParams(location.search).get("board")); } catch (e) { return false; }
  }

  window.DEPT = {
    show: showHome,
    tool: openTool,
    // Open a tool on its department page: the tab lights up, subtabs and
    // Back line up. Tool empty or the primary: just the department.
    go: function (deptId, toolId) {
      var old = deptById(deptId);
      if (old && old.hidden && !toolId) toolId = old.alias || "";
      var target = liveDept(deptId) || deptId;
      var tdept = deptById(target);
      if (toolId && tdept && OWNER[toolId] && OWNER[toolId] !== target && !toolInSubs(tdept, toolId) && (tdept.actions || []).indexOf(toolId) < 0) target = OWNER[toolId];
      showHome(target);
      if (barKey(barCurrent) !== barKey(target)) return;
      var dept = deptById(barCurrent);
      if (!toolId || !dept || toolId === dept.primary || !TOOLS[toolId]) return;
      if (toolInSubs(dept, toolId)) openSub(toolId);
      else openTool(toolId, true);
    },
    back: goBack,
    fulfillment: function () { showHome("ful"); },
    current: function () { return { home: homeId, bar: barCurrent }; },
    // Top tab that owns a screen, and the live tab for an old department id.
    owner: function (toolId) { return OWNER[toolId] || ""; },
    live: function (deptId) { return liveDept(deptId) || ""; },
    // Read-only view of the tab layout, for checks and other modules.
    layout: function () { return { depts: DEPTS, tools: TOOLS }; },
    more: function (btn) {
      var card = btn && btn.parentNode;
      if (!card) return;
      var rows = card.querySelectorAll("[data-dept-extra]");
      for (var i = 0; i < rows.length; i++) rows[i].hidden = false;
      if (btn.parentNode) btn.parentNode.removeChild(btn);
    }
  };

  var started = false;
  function start() {
    if (started) return;
    if (!document.body || !document.getElementById("view") || !document.getElementById("nav")) {
      document.addEventListener("DOMContentLoaded", start);
      return;
    }
    started = true;
    boot();
  }
  start();
})();
