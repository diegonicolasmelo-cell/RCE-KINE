/**
 * svc_movil.gs — EL SERVIDOR DEL CELULAR (Kaptus) DENTRO DEL RCE (5-dic-2026, Diego: «un solo backend»).
 *
 * ⚠️ ARCHIVO GENERADO por build/movil_desde_kaptus.py desde backend/apps-script/Codigo.gs (repo RCE-ALMA).
 * Es un TRASLADO TAL CUAL: misma lógica, con
 *   · prefijo mov_ en todo lo de primer nivel (el espacio de nombres de Apps Script es único);
 *   · hojas MOVIL_* en la planilla del RCE y Propiedades MOVIL_* (no se pisan con las del RCE);
 *   · las llamadas al RCE ya no salen por internet: mov_UrlFetchLocal entrega el pedido a pulseAtender.
 * La puerta: webapp.gs → doPost/doGet. Un pedido es del celular si trae la llave de la app (MOVIL_APP_TOKEN*)
 * o es de lectura (?token=… / ?recurso=…). Lo demás sigue a Pulse como siempre.
 * Etapa siguiente (PRD_KAPTUS_FUENTE_UNICA.md): unir MOVIL_* con KAPTUS_* y que la estadística lea de aquí.
 */

/** El «UrlFetchApp» del enlace: el RCE está en este mismo proyecto, así que se le entrega el pedido en memoria. */
var mov_UrlFetchLocal = {
  fetch: function (url, opciones) {
    if (url !== "LOCAL") return UrlFetchApp.fetch(url, opciones);
    var cuerpo = null;
    try { cuerpo = JSON.parse((opciones && opciones.payload) || "null"); } catch (e) { cuerpo = null; }
    var r;
    try { r = pulseAtender(cuerpo); } catch (e) { r = { ok: false, error: "ERROR_INTERNO", detalle: String(e && e.message || e) }; }
    var texto = JSON.stringify(r);
    return { getResponseCode: function () { return 200; }, getContentText: function () { return texto; } };
  }
};

/** ¿Este POST es del celular? Trae la llave de la app del celular. */
function movilEsDelCelular(cuerpo) {
  if (!cuerpo || typeof cuerpo !== "object") return false;
  if (cuerpo.accion === "registrarLlaves") return true;
  return mov_tokenValido(cuerpo.token) || mov_tokenEstacionValido(cuerpo.token);
}

/** La puerta del celular, para webapp.gs. */
function movilPost(cuerpo) {
  try { return mov_respuesta(mov_procesarPost(cuerpo)); }
  catch (err) { return mov_respuesta({ ok: false, error: "ERROR_INTERNO", detalle: String(err) }); }
}
function movilGet(p) {
  try { return mov_respuesta(mov_procesarGet(p || {})); }
  catch (err) { return mov_respuesta({ ok: false, error: "ERROR_INTERNO", detalle: String(err) }); }
}

/**
 * Kapta (antes UPC-Pulse) — API de Google Apps Script sobre Google Sheets.
 *
 * ADVERTENCIA DE ARQUITECTURA, A LA VISTA A PROPOSITO
 * ---------------------------------------------------
 * Este script corre en servidores de Google, NO en la intranet del hospital.
 * Apps Script no puede leer la IP del cliente: no existe allowlist por IP.
 *
 * DECISION DEL USUARIO: nombre y RUT del paciente NUNCA se guardan en claro. El PC los
 * cifra en el navegador (AES-GCM, con la contrasena de la unidad, que no llega aqui) y
 * esta hoja ("referencia") solo guarda un bloque ilegible por episodio. Defensas:
 *   1. El servidor RECHAZA todo lo que no tenga forma de bloque cifrado (v1.<iv>.<datos>).
 *   2. Dos tokens. El celular solo tiene APP_TOKEN y nunca recibe esta hoja.
 *   3. El canal clinico rechaza cualquier llave identificable (validarSinIdentidad).
 *   4. Purga al alta (purgarReferencia): la hoja no acumula pacientes historicos.
 * El historial de versiones de Sheets conserva el texto cifrado, no el dato.
 * Ver docs/PLAN-MAESTRO.md capitulos 1 y 3.
 *
 * MODELO: APPEND-ONLY
 * -------------------
 * Nunca se edita ni se borra una fila. Una correccion es una fila nueva que
 * referencia a la anterior. Eso hace la sincronia idempotente (el UUID generado
 * en el cliente deduplica), da trazabilidad gratis y elimina la clase entera de
 * errores de escritura concurrente desde varios celulares.
 */

// ---------------------------------------------------------------------------
// Configuracion
// ---------------------------------------------------------------------------

/** Nombres de las hojas del libro. */
var mov_HOJAS = {
  EPISODIOS: "MOVIL_EPISODIOS",
  CONTROLES: "MOVIL_CONTROLES",
  EVENTOS: "MOVIL_EVENTOS",
  APK: "MOVIL_APK",
  USUARIOS: "MOVIL_USUARIOS",
  REFERENCIA: "MOVIL_REFERENCIA",
  AUDITORIA: "MOVIL_AUDITORIA",
  PENDIENTES_RCE: "MOVIL_PENDIENTES_RCE"
};

/**
 * Llaves prohibidas. Espejo de LLAVES_PROHIBIDAS en src/core/sanitizar.ts.
 * Si se agrega una alla, hay que agregarla aqui.
 */
var mov_LLAVES_PROHIBIDAS = [
  "nombre", "nombrepaciente", "apellido", "apellidos", "iniciales",
  "rut", "run", "ficha", "nficha", "numeroficha", "fechanacimiento",
  "fechadenacimiento", "direccion", "telefono", "prevision", "identidad",
  // Edad exacta y diagnostico escrito viajan cifrados con la identidad: lo clinico lleva
  // solo rangoEdad y categoriaRem.
  "edad", "diagnostico"
];

/** Identifican al profesional, no al paciente: necesarios para la trazabilidad. */
var mov_LLAVES_PERMITIDAS = ["rutautor", "ruttitular"];

var mov_MAX_REGISTROS_POR_LOTE = 200;

// ---------------------------------------------------------------------------
// Puntos de entrada HTTP
// ---------------------------------------------------------------------------

function mov_doPost(e) {
  try {
    return mov_respuesta(mov_procesarPost(JSON.parse(e.postData.contents)));
  } catch (err) {
    return mov_respuesta({ ok: false, error: "ERROR_INTERNO", detalle: String(err) });
  }
}

/**
 * Sin token ni recurso: se sirve la APP (index.html). Con token: es la API de lectura.
 * Asi un solo proyecto de Apps Script es pagina y servidor a la vez.
 */
function mov_doGet(e) {
  var p = (e && e.parameter) || {};
  if (!p.token && !p.recurso) return mov_servirApp();
  try {
    return mov_respuesta(mov_procesarGet(p));
  } catch (err) {
    return mov_respuesta({ ok: false, error: "ERROR_INTERNO", detalle: String(err) });
  }
}

/**
 * La pagina de la app. Se sirve con createHtmlOutputFromFile y SIN plantillas: el
 * index.html es un cargador ASCII con la app en base64 ("cohete"), asi el analizador
 * de Google nunca ve el codigo real. Generarlo con `npm run gas`.
 */
function mov_servirApp() {
  return HtmlService.createHtmlOutputFromFile("index")
    .setTitle("Kapta")
    .addMetaTag("viewport", "width=device-width, initial-scale=1, viewport-fit=cover");
}

/** Llamada desde la app servida por este mismo proyecto (google.script.run). Devuelve texto JSON. */
function mov_rcePost(texto) {
  try {
    return JSON.stringify(mov_procesarPost(JSON.parse(texto)));
  } catch (err) {
    return JSON.stringify({ ok: false, error: "ERROR_INTERNO", detalle: String(err) });
  }
}

/** Lectura desde la app servida por este mismo proyecto (google.script.run). Devuelve texto JSON. */
function mov_rceGet(params) {
  try {
    return JSON.stringify(mov_procesarGet(params || {}));
  } catch (err) {
    return JSON.stringify({ ok: false, error: "ERROR_INTERNO", detalle: String(err) });
  }
}

function mov_procesarPost(cuerpo) {
  // El primer PC aun no tiene llaves: registra sus huellas solo con el registro abierto desde el editor.
  if (cuerpo.accion === "registrarLlaves") return mov_registrarLlaves(cuerpo.huellaApp, cuerpo.huellaEstacion);
  // El canal de identidad exige el token de estacion; el resto, el de app.
  var esAccionIdentidad =
    cuerpo.accion === "guardarReferencia" ||
    cuerpo.accion === "purgarReferencia";
  var autorizado = esAccionIdentidad
    ? mov_tokenEstacionValido(cuerpo.token)
    : mov_tokenValido(cuerpo.token);
  if (!autorizado) return { ok: false, error: "TOKEN_INVALIDO" };
  // 🔒 Día del corte (svc_solo_lectura.gs): lo que escribe vuelve a la cola del celular. OCUPADO_REINTENTAR y no
  // SOLO_LECTURA: con este último la app bloquea los registros para siempre.
  if (typeof rceSoloLectura === "function" && !_soloLecturaPermiteMovil(cuerpo.accion) && rceSoloLectura()) {
    return { ok: false, error: "OCUPADO_REINTENTAR" };
  }

  switch (cuerpo.accion) {
    case "guardarReferencia":
      return mov_guardarReferencia(cuerpo.referencias);
    case "purgarReferencia":
      return mov_purgarReferencia(cuerpo.episodioIds);
    case "login":
      return mov_login(cuerpo.correo || cuerpo.rut, cuerpo.pin);
    case "entradaHuella":
      return mov_entradaHuella(cuerpo.correo || cuerpo.rut);
    case "errorCelular":
      return mov_errorCelular(cuerpo.correo || cuerpo.rut, cuerpo.detalle);
    case "definirPin":
      return mov_definirPin(cuerpo.correo || cuerpo.rut, cuerpo.pinActual, cuerpo.pinNuevo);
    case "registrarEstacion":
      return mov_registrarLlaves(null, cuerpo.huella);
    case "sincronizar":
      return mov_sincronizar(cuerpo);
    case "historias":
      return mov_historiasDesdeRce(cuerpo.camas);
    case "inventario":
      return mov_inventarioDesdeRce();
    case "ubicarEquipos":
      return mov_ubicarEquiposEnRce(cuerpo.correo, cuerpo.movimientos);
    case "ingresoRce":
      return mov_ingresoHaciaRce(cuerpo.correo, cuerpo.datos);
    case "egresoRce":
      return mov_egresoHaciaRce(cuerpo.correo, cuerpo.cama, cuerpo.pid, cuerpo.destino);
    case "altaEquipo":
      return mov_altaEquipoEnRce(cuerpo.correo, cuerpo.nombre, cuerpo.categoria, cuerpo.modelo);
    case "fichaEquipo":
      return mov_fichaEquipoEnRce(cuerpo.correo, cuerpo.equipo, cuerpo.serie, cuerpo.confirmar);
    case "misCamas":
      return mov_misCamasEnRce(cuerpo.correo, cuerpo.camas);
    case "examenes":
      return mov_examenesDesdeRce(cuerpo.pid);
    case "guardarHistoria":
      return mov_historiaHaciaRce(cuerpo.correo, cuerpo.cama, cuerpo.texto);
    // 📋 Pautas IAAS (7-dic-2026): además de la llave, cada una exige el pase de Supervisión o Coordinación.
    case "pautaGuardar":
      return pau_guardar(cuerpo.pase, cuerpo.registro);
    case "pautaListar":
      return pau_listar(cuerpo.pase, cuerpo.mes);
    case "pautaAnular":
      return pau_anular(cuerpo.pase, cuerpo.id);
    // 🛡️ Auditoría (9-dic-2026): solo administradores (columna «admin»), con el pase del login.
    case "auditoriaLeer":
      return mau_leer(cuerpo.pase);
    default:
      return { ok: false, error: "ACCION_DESCONOCIDA" };
  }
}

function mov_procesarGet(p) {
  if (p.recurso === "referencia") {
    if (!mov_tokenEstacionValido(p.token)) return { ok: false, error: "TOKEN_INVALIDO" };
    return { ok: true, referencias: mov_leerHoja(mov_HOJAS.REFERENCIA, "") };
  }
  if (!mov_tokenValido(p.token)) return { ok: false, error: "TOKEN_INVALIDO" };
  if (p.recurso === "dotacion") return { ok: true, dotacion: mov_leerDotacion() };
  // `desde` es un ISO 8601; permite sincronia incremental en vez de leer todo.
  return mov_leer(p.desde || "");
}

function mov_respuesta(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

// ---------------------------------------------------------------------------
// Autenticacion
// ---------------------------------------------------------------------------

/**
 * Llave de la app: la tienen los celulares y los PC. Sirve para que quien encuentre la
 * direccion no lea ni escriba datos clinicos; la autenticacion del profesional es su clave.
 * Como la de estacion, la crea el primer PC y aqui se guarda solo su HUELLA.
 */
function mov_tokenValido(token) {
  if (!token) return false;
  var props = PropertiesService.getScriptProperties();
  var huella = props.getProperty("MOVIL_APP_TOKEN_HASH");
  if (huella) return mov_sha256Hex(String(token)) === huella;
  // Instalaciones anteriores: la llave guardada tal cual, hasta que un PC registre una nueva.
  var antigua = props.getProperty("MOVIL_APP_TOKEN");
  return Boolean(antigua) && token === antigua;
}

/**
 * Llave de estacion: solo la tienen los PC. La CREA el primer PC (en su navegador) y aqui
 * se guarda solo su HUELLA (SHA-256): Google nunca tiene la llave. Los demas PC la reciben
 * con su enlace (`#estacion?t=LLAVE`), cuyo fragmento no viaja al servidor.
 *
 * Si se pierde la llave en todos los PC, no se puede recuperar de aqui: se abre el registro
 * otra vez (abrirRegistroEstacion) y un PC crea una nueva.
 */
function mov_tokenEstacionValido(token) {
  if (!token) return false;
  var props = PropertiesService.getScriptProperties();
  var huella = props.getProperty("MOVIL_STATION_TOKEN_HASH");
  if (huella) return mov_sha256Hex(String(token)) === huella;
  // Instalaciones anteriores: la llave guardada tal cual, hasta que un PC registre una nueva.
  var antigua = props.getProperty("MOVIL_STATION_TOKEN");
  return Boolean(antigua) && token === antigua;
}

function mov_sha256Hex(texto) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, texto)
    .map(function (b) {
      var v = (b < 0 ? b + 256 : b).toString(16);
      return v.length === 1 ? "0" + v : v;
    })
    .join("");
}

/**
 * Se ejecuta desde el editor antes de configurar el primer PC (o para cambiar las llaves si
 * se perdieron). Deja el registro abierto 15 minutos: en ese lapso un PC puede registrar las
 * HUELLAS de las llaves que creo. Google nunca recibe las llaves.
 */
function mov_abrirRegistroLlaves() {
  var hasta = new Date(Date.now() + 15 * 60 * 1000);
  PropertiesService.getScriptProperties().setProperty("MOVIL_REGISTRO_LLAVES_HASTA", hasta.toISOString());
  Logger.log("Registro de llaves abierto hasta las " + hasta.toLocaleTimeString() + ".");
  Logger.log("Ahora, en el PC: abre la app y pulsa «Configurar este PC como el primero» (o Estado -> Llaves).");
}

/** Nombre anterior: abre el mismo registro. */
function mov_abrirRegistroEstacion() {
  mov_abrirRegistroLlaves();
}

/**
 * El PC registra las huellas (SHA-256) de las llaves que creo: la de la app, la de estacion
 * o ambas. Solo con el registro abierto; despues se cierra solo.
 */
function mov_registrarLlaves(huellaApp, huellaEstacion) {
  var props = PropertiesService.getScriptProperties();
  var hasta = props.getProperty("MOVIL_REGISTRO_LLAVES_HASTA");
  if (!hasta || new Date(hasta).getTime() < Date.now()) return { ok: false, error: "REGISTRO_CERRADO" };
  var valida = function (h) { return /^[0-9a-f]{64}$/.test(String(h || "")); };
  if (!huellaApp && !huellaEstacion) return { ok: false, error: "HUELLA_INVALIDA" };
  if ((huellaApp && !valida(huellaApp)) || (huellaEstacion && !valida(huellaEstacion))) return { ok: false, error: "HUELLA_INVALIDA" };
  if (huellaApp) {
    props.setProperty("MOVIL_APP_TOKEN_HASH", String(huellaApp));
    props.deleteProperty("MOVIL_APP_TOKEN");
  }
  if (huellaEstacion) {
    props.setProperty("MOVIL_STATION_TOKEN_HASH", String(huellaEstacion));
    props.deleteProperty("MOVIL_STATION_TOKEN");
  }
  props.deleteProperty("MOVIL_REGISTRO_LLAVES_HASTA");
  mov_registrarAuditoria("", "llaves_registradas", (huellaApp ? "app " : "") + (huellaEstacion ? "estacion" : ""));
  return { ok: true };
}

/**
 * Hash del PIN.
 *
 * LIMITACION HONESTA: Apps Script no ofrece bcrypt ni scrypt. Se usa SHA-256
 * con sal por usuario mas una pimienta en ScriptProperties e iteraciones. Para
 * un PIN de 4-6 digitos esto NO resiste a un atacante que obtenga la hoja y
 * tenga tiempo: el espacio de busqueda es pequeno. Es una barrera contra la
 * suplantacion casual entre colegas, que es la amenaza real aqui, no contra un
 * atacante decidido. Si la firma APK llega a tener valor medico-legal formal,
 * hay que migrar a login institucional (LDAP/AD) o a un servidor propio.
 */
function mov_hashPin(pin, sal) {
  var pimienta = PropertiesService.getScriptProperties().getProperty("MOVIL_PIN_PEPPER") || "";
  var dato = sal + ":" + pin + ":" + pimienta;
  for (var i = 0; i < 1000; i++) {
    dato = Utilities.base64Encode(
      Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, dato)
    );
  }
  return dato;
}

function mov_nuevaSal() {
  return Utilities.getUuid().replace(/-/g, "");
}

/**
 * Hoja «usuarios»: correo | sal | hashPin | nombre | turno | rol. El profesional se
 * identifica por su CORREO; su RUT no se guarda. Coordinacion agrega reemplazos escribiendo
 * una fila nueva (correo, nombre, turno, rol): la app la toma sin publicar nada.
 */
function mov_normalizarCorreo(c) {
  return String(c || "").trim().toLowerCase();
}

function mov_filaUsuario(correo) {
  var buscado = mov_normalizarCorreo(correo);
  if (!buscado) return null;
  var hoja = mov_hojaPorNombre(mov_HOJAS.USUARIOS);
  var datos = hoja.getDataRange().getValues();
  for (var i = 1; i < datos.length; i++) {
    if (mov_normalizarCorreo(datos[i][0]) === buscado) {
      return { fila: i + 1, correo: buscado, sal: datos[i][1], hash: datos[i][2], nombre: String(datos[i][3] || "").trim(), rol: String(datos[i][5] || "").trim().toUpperCase(), admin: mov_esSi_(datos[i][8]) };
    }
  }
  return null;
}

/** La dotacion para la app: correo, nombre, turno y rol. Nunca la sal ni el hash. */
/** SÍ/TRUE/1 de una celda de la hoja «usuarios» (museo, tester, admin). */
function mov_esSi_(x) {
  var t = String(x === undefined || x === null ? "" : x).trim().toUpperCase();
  return x === true || t === "TRUE" || t === "SI" || t === "SÍ" || t === "1";
}

function mov_leerDotacion() {
  var datos = mov_hojaPorNombre(mov_HOJAS.USUARIOS).getDataRange().getValues();
  var lista = [];
  for (var i = 1; i < datos.length; i++) {
    var correo = mov_normalizarCorreo(datos[i][0]);
    var nombre = String(datos[i][3] || "").trim();
    if (correo.indexOf("@") < 0 || !nombre) continue;
    var museo = String(datos[i][6] === undefined ? "" : datos[i][6]).trim().toUpperCase();
    // «tester» (28-nov-2026, Diego: Álvaro pide camas de prueba): ve las 2 camas de prueba del RCE.
    var tester = String(datos[i][7] === undefined ? "" : datos[i][7]).trim().toUpperCase();
    var si = function (x) { return x === "TRUE" || x === "SI" || x === "SÍ" || x === "1"; };
    lista.push({ correo: correo, nombre: nombre, turno: String(datos[i][4] || "").trim().toUpperCase(), rol: String(datos[i][5] || "").trim().toUpperCase(), museo: si(museo), tester: si(tester), admin: mov_esSi_(datos[i][8]) });
  }
  return lista;
}

function mov_login(correo, pin) {
  var u = mov_filaUsuario(correo);
  if (!u) return { ok: false, error: "USUARIO_NO_ENCONTRADO" };
  if (!u.hash) return { ok: false, error: "PIN_NO_DEFINIDO" };
  if (mov_hashPin(pin, u.sal) !== u.hash) {
    mov_registrarAuditoria(u.correo, "login_fallido", "");
    return { ok: false, error: "PIN_INCORRECTO" };
  }
  mov_registrarAuditoria(u.correo, "login", "");
  // 7-dic-2026 (PRD_PAUTAS_IAAS): Supervisión y Coordinación reciben además un PASE (90 días) para las pautas.
  // 9-dic-2026 (PRD_AUDITORIA_EN_KAPTUS): los administradores también, para leer la auditoría.
  if (pau_esRolPautas(u.rol) || u.admin) {
    var p = pau_crearPase(u.correo, u.rol, u.nombre);
    return { ok: true, correo: u.correo, pase: p.pase, paseVence: p.vence };
  }
  return { ok: true, correo: u.correo };
}

/**
 * Entrada con huella o Face ID (9-dic-2026, Diego: «que la huella quede en la auditoría para tener claridad de quién
 * entra»). La huella la verifica el teléfono y nunca sale de él; el servidor solo ANOTA que esa persona entró así.
 * No da pase ni abre nada: es un registro. Quien ya no está en la hoja «usuarios» no se anota.
 */
function mov_entradaHuella(correo) {
  var u = mov_filaUsuario(correo);
  if (!u) return { ok: false, error: "USUARIO_NO_ENCONTRADO" };
  mov_registrarAuditoria(u.correo, "login_huella", "");
  return { ok: true };
}

/**
 * Un error del celular (9-dic-2026: «aprieta guardar y no pasa nada»): queda en la auditoría con un código corto
 * («guardar_control: SIN_ESPACIO»). Sin datos clínicos: se recorta y se quitan dígitos largos por si acaso.
 */
function mov_errorCelular(correo, detalle) {
  var u = mov_filaUsuario(correo);
  if (!u) return { ok: false, error: "USUARIO_NO_ENCONTRADO" };
  mov_registrarAuditoria(u.correo, "error_celular", String(detalle || "").replace(/\d{6,}/g, "#").slice(0, 200));
  return { ok: true };
}

/** Primer PIN: se define sin PIN previo. Cambios posteriores exigen el actual. */
function mov_definirPin(correo, pinActual, pinNuevo) {
  if (!pinNuevo || String(pinNuevo).length < 4) {
    return { ok: false, error: "PIN_DEMASIADO_CORTO" };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var u = mov_filaUsuario(correo);
    if (!u) return { ok: false, error: "USUARIO_NO_ENCONTRADO" };

    if (u.hash && mov_hashPin(pinActual, u.sal) !== u.hash) {
      return { ok: false, error: "PIN_ACTUAL_INCORRECTO" };
    }

    var sal = mov_nuevaSal();
    var hoja = mov_hojaPorNombre(mov_HOJAS.USUARIOS);
    hoja.getRange(u.fila, 2).setValue(sal);
    hoja.getRange(u.fila, 3).setValue(mov_hashPin(pinNuevo, sal));
    mov_registrarAuditoria(u.correo, "pin_definido", "");
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------
// Minimizacion de datos (defensa en profundidad del lado servidor)
// ---------------------------------------------------------------------------

/**
 * Rechaza cualquier objeto que contenga una llave identificable, en cualquier
 * nivel de anidamiento. Se prefiere perder la sincronia antes que escribir un
 * dato de paciente en una hoja alojada fuera del hospital.
 */
function mov_validarSinIdentidad(obj, ruta) {
  ruta = ruta || "";
  var hallazgos = [];

  if (obj === null || typeof obj !== "object") return hallazgos;

  if (Object.prototype.toString.call(obj) === "[object Array]") {
    for (var i = 0; i < obj.length; i++) {
      hallazgos = hallazgos.concat(mov_validarSinIdentidad(obj[i], ruta + "[" + i + "]"));
    }
    return hallazgos;
  }

  for (var llave in obj) {
    if (!Object.prototype.hasOwnProperty.call(obj, llave)) continue;
    var norm = llave.toLowerCase();
    var rutaActual = ruta === "" ? llave : ruta + "." + llave;

    if (mov_LLAVES_PROHIBIDAS.indexOf(norm) !== -1 && mov_LLAVES_PERMITIDAS.indexOf(norm) === -1) {
      hallazgos.push(rutaActual);
    }
    hallazgos = hallazgos.concat(mov_validarSinIdentidad(obj[llave], rutaActual));
  }

  return hallazgos;
}

// ---------------------------------------------------------------------------
// Escritura (append-only e idempotente)
// ---------------------------------------------------------------------------

function mov_hojaPorNombre(nombre) {
  var libro = SpreadsheetApp.getActiveSpreadsheet();
  var hoja = libro.getSheetByName(nombre);
  if (!hoja) throw new Error("Falta la hoja: " + nombre + ". Ejecute inicializarLibro().");
  return hoja;
}

/** Ids ya presentes en una hoja, para deduplicar sin releer fila por fila. */
function mov_idsExistentes(hoja) {
  var ultima = hoja.getLastRow();
  var set = {};
  if (ultima < 2) return set;
  var ids = hoja.getRange(2, 1, ultima - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) set[String(ids[i][0])] = true;
  return set;
}

/**
 * Agrega registros nuevos. Los ya presentes se ignoran en silencio: eso es lo
 * que hace seguro reintentar una sincronia que fallo a medio camino.
 */
function mov_agregarRegistros(nombreHoja, registros) {
  if (!registros || registros.length === 0) return { insertados: 0, duplicados: 0 };
  if (registros.length > mov_MAX_REGISTROS_POR_LOTE) {
    throw new Error("Lote demasiado grande para " + nombreHoja);
  }

  // 7-dic-2026: lo que sube un celular atrasado con una estadía ya unida va a la estadía que quedó.
  registros = movilReasignar_(nombreHoja, registros);
  var hoja = mov_hojaPorNombre(nombreHoja);
  var existentes = mov_idsExistentes(hoja);
  var filas = [];
  var duplicados = 0;

  for (var i = 0; i < registros.length; i++) {
    var r = registros[i];
    if (!r || !r.id) throw new Error("Registro sin id en " + nombreHoja);
    if (existentes[String(r.id)]) {
      duplicados++;
      continue;
    }
    existentes[String(r.id)] = true;
    // Una fila = id + JSON del registro. Sheets no es una base de datos
    // relacional: forzar un esquema de columnas aqui solo crea migraciones
    // dolorosas. El nucleo en TypeScript ya garantiza la forma del objeto.
    filas.push([r.id, r.episodioId || "", r.registradoEn || "", JSON.stringify(r)]);
  }

  if (filas.length > 0) {
    hoja.getRange(hoja.getLastRow() + 1, 1, filas.length, 4).setValues(filas);
  }

  return { insertados: filas.length, duplicados: duplicados };
}

/** Correo del primer autor del lote que es médico (rol MEDICO de la hoja «usuarios»), o "". */
function mov_autorSoloLectura_(cuerpo) {
  var medicos = {};
  var d = [];
  try { d = mov_leerDotacion(); } catch (e) { d = []; }
  // 9-dic-2026 (Manuel, traído aquí desde el Codigo.gs viejo): Supervisión (enfermería) mira el registro y tampoco
  // ingresa, da de alta ni registra equipos.
  for (var i = 0; i < d.length; i++) if (d[i].rol.indexOf("MED") === 0 || d[i].rol.indexOf("MÉD") === 0 || d[i].rol.indexOf("SUPERV") === 0) medicos[d[i].correo] = true;
  var tablas = ["episodios", "controles", "eventos", "apk"];
  for (var t = 0; t < tablas.length; t++) {
    var filas = cuerpo[tablas[t]] || [];
    for (var j = 0; j < filas.length; j++) {
      var f = filas[j] || {};
      var a = mov_normalizarCorreo(f.rutAutor || f.rutTitular || f.autor || "");
      if (a && medicos[a]) return a;
    }
  }
  var rce = cuerpo.paraRce || [];
  for (var k = 0; k < rce.length; k++) { var x = mov_normalizarCorreo((rce[k] || {}).autor || ""); if (x && medicos[x]) return x; }
  return "";
}

/** Escalas que solo completa el médico. Espejo de ESCALAS_SOLO_MEDICO en src/core/evaluaciones.ts. */
var mov_ESCALAS_SOLO_MEDICO = ["APACHE_II", "SOFA", "CHARLSON"];
/** Desde aquí, una de esas escalas firmada por otro perfil se rechaza (lo anterior queda como estaba). */
var mov_CORTE_SOLO_MEDICO = "2026-12-07T00:00:00.000Z";

function mov_esSoloMedico_(ev) {
  return !!ev && (ev.tipo === "HISTORIA_MEDICA" || (ev.tipo === "EVALUACION_PUNTUAL" && mov_ESCALAS_SOLO_MEDICO.indexOf(String(ev.escala || "")) !== -1));
}

/**
 * Qué puede subir cada perfil (6-dic-2026). Médico: solo eventos de su historia clínica y de sus tres escalas (y su
 * traducción al RCE como «EVALUACION»); ni episodios, ni controles, ni APK. Los demás: todo, menos esas cuatro cosas.
 * Devuelve null si el lote vale; si no, { error, autor, detalle }.
 */
function mov_rechazoPorPerfil_(cuerpo) {
  var medicos = {};
  var d = [];
  try { d = mov_leerDotacion(); } catch (e) { d = []; }
  for (var i = 0; i < d.length; i++) if (d[i].rol.indexOf("MED") === 0 || d[i].rol.indexOf("MÉD") === 0) medicos[d[i].correo] = true;
  var autorDe = function (f) { return mov_normalizarCorreo(f.rutAutor || f.rutTitular || f.autor || ""); };
  // 7-dic-2026 (PRD_PAUTAS_IAAS): Supervisión (Enfermería) no registra nada clínico; sus pautas van por pautaGuardar.
  var superv = {};
  for (var s0 = 0; s0 < d.length; s0++) if (d[s0].rol.indexOf("SUPERV") === 0) superv[d[s0].correo] = true;
  var todas = ["episodios", "controles", "apk", "eventos", "paraRce"];
  for (var t0 = 0; t0 < todas.length; t0++) {
    var fs0 = cuerpo[todas[t0]] || [];
    for (var j0 = 0; j0 < fs0.length; j0++) { var a0 = autorDe(fs0[j0] || {}); if (a0 && superv[a0]) return { error: "SOLO_LECTURA", autor: a0, detalle: todas[t0] }; }
  }
  var tablas = ["episodios", "controles", "apk"];
  for (var t = 0; t < tablas.length; t++) {
    var filas = cuerpo[tablas[t]] || [];
    for (var j = 0; j < filas.length; j++) { var a = autorDe(filas[j] || {}); if (a && medicos[a]) return { error: "SOLO_LECTURA", autor: a, detalle: tablas[t] }; }
  }
  var evs = cuerpo.eventos || [];
  for (var k = 0; k < evs.length; k++) {
    var ev = evs[k] || {};
    var au = autorDe(ev);
    var soloMed = mov_esSoloMedico_(ev);
    if (au && medicos[au] && !soloMed) return { error: "SOLO_LECTURA", autor: au, detalle: String(ev.tipo || "") };
    if (soloMed && !(au && medicos[au]) && String(ev.registradoEn || "") >= mov_CORTE_SOLO_MEDICO) return { error: "SOLO_MEDICO", autor: au, detalle: String(ev.tipo || "") + " " + String(ev.escala || "") };
  }
  var rce = cuerpo.paraRce || [];
  for (var q = 0; q < rce.length; q++) {
    var it = rce[q] || {};
    var ar = mov_normalizarCorreo(it.autor || "");
    if (ar && medicos[ar] && String(it.evento || "") !== "EVALUACION") return { error: "SOLO_LECTURA", autor: ar, detalle: "paraRce " + String(it.evento || it.tipo || "") };
  }
  return null;
}

function mov_sincronizar(cuerpo) {
  var hallazgos = mov_validarSinIdentidad({
    episodios: cuerpo.episodios,
    controles: cuerpo.controles,
    eventos: cuerpo.eventos,
    apk: cuerpo.apk,
    paraRce: cuerpo.paraRce
  });

  if (hallazgos.length > 0) {
    mov_registrarAuditoria(cuerpo.rutAutor || "", "rechazo_identidad", hallazgos.join(","));
    return { ok: false, error: "PAYLOAD_CON_IDENTIDAD", llaves: hallazgos };
  }

  // Médico UCI (24-nov-2026): perfil de SOLO LECTURA. La app no le muestra cómo registrar, pero el
  // candado vive aquí: un registro firmado por un médico no se guarda.
  // 6-dic-2026: el médico ya no es solo lectura en todo. Registra su historia clínica y sus tres escalas
  // (APACHE II, SOFA, Charlson); nada más. Y esas cuatro cosas solo las registra el médico.
  var perfil = mov_rechazoPorPerfil_(cuerpo);
  if (perfil) {
    mov_registrarAuditoria(perfil.autor, perfil.error === "SOLO_MEDICO" ? "rechazo_solo_medico" : "rechazo_solo_lectura", perfil.detalle || "");
    return { ok: false, error: perfil.error };
  }

  var resultado;
  var lock = LockService.getScriptLock();
  // Con 18 profesionales puede haber contencion: se espera en vez de fallar.
  if (!lock.tryLock(30000)) return { ok: false, error: "OCUPADO_REINTENTAR" };

  try {
    resultado = {
      ok: true,
      episodios: mov_agregarRegistros(mov_HOJAS.EPISODIOS, cuerpo.episodios),
      controles: mov_agregarRegistros(mov_HOJAS.CONTROLES, cuerpo.controles),
      eventos: mov_agregarRegistros(mov_HOJAS.EVENTOS, cuerpo.eventos),
      apk: mov_agregarRegistros(mov_HOJAS.APK, cuerpo.apk),
      servidorEn: new Date().toISOString()
    };
  } finally {
    lock.releaseLock();
  }
  // RCE by Kaptus: lo recien guardado sigue al tiro al RCE. Despues de soltar el candado (la
  // llamada tarda) y sin poner en riesgo el guardado: si el RCE no responde, queda en espera.
  try {
    resultado.rce = mov_reenviarAlRce_(cuerpo.paraRce || []);
  } catch (err) {
    resultado.rce = { estado: "error", detalle: String(err && err.message || err) };
  }
  return resultado;
}

// ---------------------------------------------------------------------------
// RCE by Kaptus: reenvio inmediato al RCE (22-nov-2026)
// ---------------------------------------------------------------------------
// El telefono ya tradujo cada control y evento al idioma del RCE (src/core/para-rce.ts); aqui solo
// se reenvia. La direccion y la llave del RCE viven en las Propiedades del script (RCE_URL y
// RCE_TOKEN), nunca en el codigo: el repositorio es publico. Sin ellas, el enlace esta apagado.
// Lo que no se pudo entregar espera en la hoja pendientes_rce y sale con la siguiente sincronia.

/** Cuanto se insiste con un item antes de darlo por perdido (queda en la auditoria). */
var mov_RCE_MAX_DIAS_PENDIENTE = 7;
var mov_RCE_MAX_POR_ENVIO = 200;
/** Cada cuantos minutos se reintenta lo que espera que alguien corrija la hora de ingreso (no en cada latido). */
var mov_RCE_MINUTOS_INGRESO = 15;

/**
 * 14-dic-2026 (Manuel): un registro CON estadia (`pid`) que el RCE rechaza por ser anterior al ingreso no se pierde:
 * espera en la misma hoja y entra solo cuando se corrige la hora. No esperan los que, aplicados tarde, pisarian algo
 * mas nuevo (traslado, equipos, filtros, ronda, egreso, correccion): esos se anotan como siempre.
 */
function mov_esperaElIngreso_(it, motivo) {
  if (!it || !it.pid || String(motivo) !== "ANTES_DEL_INGRESO") return false;
  return ["TRASLADO", "EQUIPOS", "FILTRO", "RONDA", "EGRESO", "CORRECCION"].indexOf(String(it.evento || "").toUpperCase()) === -1;
}

/** Como viaja al reintentar: sin la marca ni los equipos; un control, como relleno (se guarda, no cambia la cama). */
function mov_paraReintento_(it) {
  var x = Object.assign({}, it);
  delete x._esperaIngreso; delete x.equipos;
  if (String(x.tipo) === "CONTROL") x.relleno = true;
  return x;
}

function mov_enlaceRce_() {
  // Un solo backend (5-dic-2026): el «RCE» es este mismo proyecto. La llave es la del enlace (KAPTUS_SERVIDOR_TOKEN),
  // así que todo pasa por las mismas validaciones de svc_kaptus.gs. Con el enlace apagado, igual que antes.
  var token = PropertiesService.getScriptProperties().getProperty("KAPTUS_SERVIDOR_TOKEN");
  if (!token || (typeof kaptusEnlaceActivo === "function" && !kaptusEnlaceActivo())) return null;
  return { url: "LOCAL", token: token };
}

/** Los items en espera: [{fila, item, creado}]. */
function mov_pendientesRce_() {
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(mov_HOJAS.PENDIENTES_RCE);
  if (!hoja || hoja.getLastRow() < 2) return [];
  var v = hoja.getRange(2, 1, hoja.getLastRow() - 1, 3).getValues();
  var out = [];
  for (var i = 0; i < v.length; i++) {
    try { out.push({ fila: i + 2, item: JSON.parse(v[i][2]), creado: String(v[i][1]) }); } catch (e) {}
  }
  return out;
}

/**
 * Iniciales de un nombre como las firmas del RCE (25-nov-2026): primera letra del nombre y de los
 * dos apellidos. «Diego Melo Villagrán» → DMV. El RCE la usa solo si esa firma existe en su dotación.
 */
function mov_inicialesRce_(nombre) {
  var p = String(nombre || "").trim().split(/\s+/).filter(function (x) { return x; });
  if (!p.length) return "";
  var sel = p.length >= 3 ? [p[0], p[p.length - 2], p[p.length - 1]] : p;
  return sel.map(function (x) { return x.charAt(0); }).join("").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
}

/** A cada item le pone la firma por iniciales de quien lo anotó (el correo sigue en `autor`). */
function mov_conFirmaRce_(items) {
  var porCorreo = {};
  try { mov_leerDotacion().forEach(function (u) { porCorreo[u.correo] = mov_inicialesRce_(u.nombre); }); } catch (e) { /* sin dotacion */ }
  return items.map(function (it) {
    var f = porCorreo[mov_normalizarCorreo(it && it.autor)];
    return f ? Object.assign({}, it, { firma: f }) : it;
  });
}

/** Una llamada al RCE. Devuelve la respuesta o null si no hubo respuesta valida. */
function mov_llamarRce_(enlace, items) {
  items = mov_conFirmaRce_(items);
  var r = mov_UrlFetchLocal.fetch(enlace.url, {
    method: "post",
    contentType: "text/plain;charset=utf-8",
    payload: JSON.stringify({ accion: "desdeKaptus", token: enlace.token, items: items }),
    muteHttpExceptions: true,
    followRedirects: true
  });
  if (r.getResponseCode() !== 200) return null;
  try { return JSON.parse(r.getContentText()); } catch (e) { return null; }
}

/**
 * Manda al RCE lo nuevo mas lo que estaba esperando. El RCE deduplica por id, asi que reenviar
 * es seguro. Un item que el RCE RECHAZA (cama vacia, por ejemplo) no se reintenta: se anota. La excepcion es
 * ANTES_DEL_INGRESO con estadia (mov_esperaElIngreso_): va al final del envio y cada mov_RCE_MINUTOS_INGRESO.
 */
function mov_reenviarAlRce_(nuevos) {
  var enlace = mov_enlaceRce_();
  if (!enlace) return { estado: "apagado" };
  var libro = SpreadsheetApp.getActiveSpreadsheet();
  var hoja = libro.getSheetByName(mov_HOJAS.PENDIENTES_RCE);
  if (!hoja) { hoja = libro.insertSheet(mov_HOJAS.PENDIENTES_RCE); hoja.appendRow(["id", "creado", "json"]); hoja.setFrozenRows(1); }
  var espera = mov_pendientesRce_();
  var vistos = {};
  var items = [];
  // Nunca más de RCE_MAX_POR_ENVIO por llamada (28-nov-2026): el RCE rechaza el lote entero si pasa del tope.
  // Lo que no cabe espera en pendientes_rce y sale con la sincronía siguiente.
  for (var i = 0; i < nuevos.length && items.length < mov_RCE_MAX_POR_ENVIO; i++) {
    if (nuevos[i] && nuevos[i].id && !vistos[nuevos[i].id]) { vistos[nuevos[i].id] = true; items.push(nuevos[i]); }
  }
  for (var j = 0; j < espera.length && items.length < mov_RCE_MAX_POR_ENVIO; j++) {
    var it = espera[j].item;
    if (it && it.id && !it._esperaIngreso && !vistos[it.id]) { vistos[it.id] = true; items.push(it); }
  }
  // Los que esperan la hora de ingreso: ultimos, con el espacio que sobre y solo si toca.
  var quietos = espera.filter(function (e) { return e.item && e.item.id && e.item._esperaIngreso && !vistos[e.item.id]; });
  if (quietos.length && items.length < mov_RCE_MAX_POR_ENVIO) {
    // «cuando|desde»: la hora del proximo reintento y por cual seguir si no caben todos en un envio.
    var props = PropertiesService.getScriptProperties();
    var ahoraMs = new Date().getTime();
    var prox = String(props.getProperty("MOVIL_RCE_PROX_INGRESO") || "0|0").split("|");
    if (ahoraMs >= (Number(prox[0]) || 0)) {
      var desde = (Number(prox[1]) || 0) % quietos.length, idos = 0;
      for (; idos < quietos.length && items.length < mov_RCE_MAX_POR_ENVIO; idos++) {
        var iq = quietos[(desde + idos) % quietos.length].item;
        if (!vistos[iq.id]) { vistos[iq.id] = true; items.push(mov_paraReintento_(iq)); }
      }
      props.setProperty("MOVIL_RCE_PROX_INGRESO", (ahoraMs + mov_RCE_MINUTOS_INGRESO * 60000) + "|" + (desde + idos));
    }
  }
  if (!items.length) return { estado: "nada" };

  var resp = null;
  try { resp = mov_llamarRce_(enlace, items); } catch (e) { resp = null; }
  var entregado = resp && resp.ok === true;

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    mov_registrarAuditoria("", "rce_sin_candado", JSON.stringify(nuevos.map(function (x) { return x && x.id; })).slice(0, 4000));
    return { estado: entregado ? "entregado" : "en_espera" };
  }
  try {
    // Se relee bajo el candado: otra sincronia pudo mover las filas mientras se llamaba al RCE.
    espera = mov_pendientesRce_();
    if (entregado) {
      // Se sacan de la espera SOLO los que el RCE nombra como recibidos o rechazados (28-nov-2026): una
      // respuesta incompleta no se lleva por delante lo que no confirmó.
      var confirmados = {};
      (resp.recibidos || []).forEach(function (x) { confirmados[String(x)] = true; });
      (resp.rechazados || []).forEach(function (x) { if (x && x.id) confirmados[String(x.id)] = true; });
      // 14-dic-2026: los que se quedan esperando la hora de ingreso, con la antiguedad que ya traian.
      var enviado = {}, filaDe = {}, aEsperar = {}, nuevasEspera = [], vencidos = [];
      items.forEach(function (it) { if (it && it.id) enviado[String(it.id)] = it; });
      espera.forEach(function (e) { if (e.item && e.item.id) filaDe[String(e.item.id)] = e; });
      var topeIng = new Date().getTime() - mov_RCE_MAX_DIAS_PENDIENTE * 86400000;
      (resp.rechazados || []).forEach(function (x) {
        var idx = String((x && x.id) || ""), fx = filaDe[idx];
        if (!idx || aEsperar[idx] || !mov_esperaElIngreso_(enviado[idx], x.motivo)) return;
        aEsperar[idx] = true;
        if (fx && new Date(fx.creado).getTime() < topeIng) { vencidos.push(fx); return; }
        if (fx && fx.item._esperaIngreso) return;   // ya esperaba: su fila no se toca
        var guardado = Object.assign({}, enviado[idx], { _esperaIngreso: 1 });
        delete guardado.equipos;
        nuevasEspera.push([idx, fx ? new Date(fx.creado).toISOString() : new Date().toISOString(), JSON.stringify(guardado)]);
      });
      var filas = [];
      for (var k = 0; k < espera.length; k++) {
        var idk = espera[k].item && espera[k].item.id;
        if (!vistos[idk] || !confirmados[String(idk)]) continue;
        if (aEsperar[String(idk)] && espera[k].item._esperaIngreso && vencidos.indexOf(espera[k]) === -1) continue;
        filas.push(espera[k].fila);
      }
      mov_borrarFilas_(hoja, filas);
      if (nuevasEspera.length) hoja.getRange(hoja.getLastRow() + 1, 1, nuevasEspera.length, 3).setValues(nuevasEspera);
      // El primero que espera parte con el plazo entero: se acaba de intentar.
      if (nuevasEspera.length && !quietos.length) PropertiesService.getScriptProperties().setProperty("MOVIL_RCE_PROX_INGRESO", (new Date().getTime() + mov_RCE_MINUTOS_INGRESO * 60000) + "|0");
      if (vencidos.length) mov_registrarAuditoria("", "rce_perdido", (vencidos.length + " items con mas de " + mov_RCE_MAX_DIAS_PENDIENTE + " dias esperando la hora de ingreso: " + JSON.stringify(vencidos.map(function (e) {
        // Solo lo que ubica el registro: el contenido sigue en las hojas del celular, con este id.
        return { id: String(e.item.id), tipo: String(e.item.tipo || ""), evento: String(e.item.evento || ""), motivo: "ANTES_DEL_INGRESO" };
      }))).slice(0, 45000));
      // Lo nuevo que el RCE no nombró (respuesta incompleta, o no cupo en este envío) queda en espera.
      var yaEsperan = {};
      for (var q = 0; q < espera.length; q++) if (espera[q].item && espera[q].item.id) yaEsperan[String(espera[q].item.id)] = true;
      var faltan = [];
      var ahoraE = new Date().toISOString();
      for (var w = 0; w < nuevos.length; w++) {
        var nw = nuevos[w];
        if (nw && nw.id && !confirmados[String(nw.id)] && !yaEsperan[String(nw.id)]) faltan.push([nw.id, ahoraE, JSON.stringify(nw)]);
      }
      if (faltan.length) hoja.getRange(hoja.getLastRow() + 1, 1, faltan.length, 3).setValues(faltan);
      var rech = resp.rechazados || [];
      // 9-dic-2026 (Diego: «aún me sale el rce_rechazo»): el RELLENO (cada celular reenvía una vez lo que tiene
      // guardado) trae registros de pacientes que ya se fueron. Que el RCE no los acepte es lo correcto y no es un
      // problema: no se anotan como rechazo. Lo que se registró HOY y no entró sí se anota, siempre.
      var porIdR = {};
      items.forEach(function (it) { if (it && it.id) porIdR[String(it.id)] = it; });
      var DE_ANTES = { PACIENTE_YA_NO_ESTA: 1, ANTES_DEL_INGRESO: 1, CAMA_VACIA: 1 };
      var rechReal = rech.filter(function (x) { if (x && aEsperar[String(x.id)]) return false; var it = x && porIdR[String(x.id)]; return !(it && it.relleno && DE_ANTES[String(x.motivo)]); });
      // 9-dic-2026 (auditoría en Kaptus): con cama, tipo y hora, para decir en palabras qué no llegó.
      if (rechReal.length) mov_registrarAuditoria("", "rce_rechazo", JSON.stringify(mau_conContexto_(rechReal, items)).slice(0, 45000));
      return { estado: "entregado", enviados: items.length, rechazados: rech.length, enEspera: faltan.length + Object.keys(aEsperar).length - vencidos.length };
    }
    // Sin respuesta: los nuevos pasan a la espera; los viejos demasiado antiguos se sueltan.
    var ahora = new Date();
    var limite = ahora.getTime() - mov_RCE_MAX_DIAS_PENDIENTE * 86400000;
    var enEspera = {};
    var viejas = [];
    for (var m = 0; m < espera.length; m++) {
      if (espera[m].item && espera[m].item.id) enEspera[espera[m].item.id] = true;
      if (new Date(espera[m].creado).getTime() < limite) viejas.push(espera[m].fila);
    }
    var filasNuevas = [];
    for (var n = 0; n < nuevos.length; n++) {
      var x = nuevos[n];
      if (x && x.id && !enEspera[x.id]) filasNuevas.push([x.id, ahora.toISOString(), JSON.stringify(x)]);
    }
    if (filasNuevas.length) hoja.getRange(hoja.getLastRow() + 1, 1, filasNuevas.length, 3).setValues(filasNuevas);
    if (viejas.length) {
      // Con los ids y su contenido (28-nov-2026): lo vencido se puede recuperar desde la auditoría.
      var perdidos = [];
      for (var v2 = 0; v2 < espera.length; v2++) if (viejas.indexOf(espera[v2].fila) !== -1) perdidos.push(espera[v2].item);
      mov_registrarAuditoria("", "rce_perdido", (viejas.length + " items con mas de " + mov_RCE_MAX_DIAS_PENDIENTE + " dias sin entregarse: " + JSON.stringify(perdidos)).slice(0, 45000));
      mov_borrarFilas_(hoja, viejas);
    }
    return { estado: "en_espera", pendientes: espera.length - viejas.length + filasNuevas.length };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Historias de la entrega (Diego, 22-nov-2026): el telefono las pide al abrir la Entrega; se le
 * piden al RCE en ese momento y se devuelven SIN guardarlas aqui. El RCE ya las entrega sin nombre
 * ni RUT; igual se descarta cualquier texto con forma de RUT antes de mandarlo al telefono.
 */
/**
 * Inventario de equipos del RCE para la sala en 8 bits (25-nov-2026). La sala elige de AQUI, asi el
 * nombre que vuelve en CAMBIO_EQUIPOS es el del RCE. Solo nombre, tipo y ubicacion: nada de pacientes.
 */
function mov_inventarioDesdeRce() {
  var enlace = mov_enlaceRce_();
  if (!enlace) return { ok: true, equipos: [], estado: "apagado" };
  var r = mov_UrlFetchLocal.fetch(enlace.url, {
    method: "post",
    contentType: "text/plain;charset=utf-8",
    payload: JSON.stringify({ accion: "inventarioEquipos", token: enlace.token }),
    muteHttpExceptions: true,
    followRedirects: true
  });
  var resp = null;
  if (r.getResponseCode() === 200) {
    try { resp = JSON.parse(r.getContentText()); } catch (e) { resp = null; }
  }
  if (!resp) return { ok: false, error: "RCE_SIN_RESPUESTA", http: r.getResponseCode() };
  if (resp.ok !== true) return { ok: false, error: "RCE_" + String(resp.error || "ERROR") };
  var out = [];
  var lista = resp.equipos || [];
  for (var i = 0; i < lista.length && out.length < 200; i++) {
    var e = lista[i] || {};
    if (!e.nombre) continue;
    out.push({ nombre: String(e.nombre).slice(0, 40), categoria: String(e.categoria || "VM"), ubicacion: String(e.ubicacion || "BODEGA"),
      cama: e.cama === null || e.cama === undefined ? null : Number(e.cama), enUso: e.enUso === true, estado: String(e.estado || ""),
      // 28-nov-2026: la ficha del equipo (n.º de serie, marca, modelo y la unidad del préstamo). Nada de pacientes.
      detalle: String(e.detalle || "").slice(0, 40), serie: String(e.serie || "").slice(0, 40), marca: String(e.marca || "").slice(0, 40), modelo: String(e.modelo || "").slice(0, 40) });
  }
  return { ok: true, equipos: out };
}

/**
 * Mueve equipos en el RCE sin pasar por un paciente (25-nov-2026): cama libre, bodega, equipos medicos
 * o prestamo. Solo nombre del equipo, destino y si queda en uso. La firma va por iniciales.
 */
function mov_ubicarEquiposEnRce(correo, movimientos) {
  var enlace = mov_enlaceRce_();
  if (!enlace) return { ok: false, error: "RCE_ENLACE_APAGADO" };
  var lista = [];
  if (Object.prototype.toString.call(movimientos) === "[object Array]") {
    for (var i = 0; i < movimientos.length && lista.length < 12; i++) {
      var m = movimientos[i] || {};
      if (!m.equipo || !m.tipo) continue;
      lista.push({ equipo: String(m.equipo).slice(0, 40), tipo: String(m.tipo).toUpperCase().slice(0, 10), detalle: m.detalle === undefined || m.detalle === null ? "" : String(m.detalle).slice(0, 40), enUso: m.enUso === true });
    }
  }
  if (!lista.length) return { ok: true, movidos: 0, avisos: [] };
  var firma = "";
  try { var u = mov_leerDotacion().filter(function (x) { return x.correo === mov_normalizarCorreo(correo); })[0]; if (u) firma = mov_inicialesRce_(u.nombre); } catch (e) { firma = ""; }
  var r = mov_UrlFetchLocal.fetch(enlace.url, {
    method: "post",
    contentType: "text/plain;charset=utf-8",
    payload: JSON.stringify({ accion: "ubicarEquipos", token: enlace.token, autor: mov_normalizarCorreo(correo), firma: firma, movimientos: lista }),
    muteHttpExceptions: true,
    followRedirects: true
  });
  var resp = null;
  if (r.getResponseCode() === 200) { try { resp = JSON.parse(r.getContentText()); } catch (e) { resp = null; } }
  if (!resp) return { ok: false, error: "RCE_SIN_RESPUESTA" };
  if (resp.ok !== true) return { ok: false, error: "RCE_" + String(resp.error || "ERROR") };
  return { ok: true, movidos: Number(resp.movidos) || 0, avisos: resp.avisos || [] };
}

/**
 * Ingreso o identificacion desde el celular hacia el RCE (28-nov-2026, Diego: «que haga el ingreso desde
 * el celular y no tenga que depender de un computador»). Pasa de largo: NADA de esto se guarda en Kaptus
 * (ni en hojas ni en el registro). El RCE valida el RUT y decide: cama libre se ingresa; ocupada solo se
 * completa lo que falta.
 */
function mov_ingresoHaciaRce(correo, datos) {
  var enlace = mov_enlaceRce_();
  if (!enlace) return { ok: false, error: "RCE_ENLACE_APAGADO" };
  var d = datos || {};
  var n = parseInt(d.cama, 10);
  if (!(n >= 1 && n <= 40)) return { ok: false, error: "CAMA_INVALIDA" };
  // El médico es de solo lectura: tampoco ingresa ni identifica.
  if (mov_autorSoloLectura_({ eventos: [{ autor: correo }] })) return { ok: false, error: "SOLO_LECTURA" };
  var rut = String(d.rut || "").trim();
  if (rut && !/^\d{1,2}\.?\d{3}\.?\d{3}-?[\dkK]$/.test(rut)) return { ok: false, error: "RUT_INVALIDO" };
  var cuerpo = {
    accion: "ingresoKaptus", token: enlace.token, autor: mov_normalizarCorreo(correo), cama: n,
    ts: /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(String(d.ts || "")) ? String(d.ts) : "",
    via: String(d.via || "").slice(0, 10), soporte: String(d.soporte || "").slice(0, 30), modo: String(d.modo || "").slice(0, 30),
    sexo: String(d.sexo || "").slice(0, 1), talla: Number(d.talla) || "", edad: Number(d.edad) || "",
    calibre: String(d.calibre || "").slice(0, 6), fijacionCm: String(d.fijacionCm || "").slice(0, 6),
    nombre: String(d.nombre || "").slice(0, 80), rut: rut, diagnostico: String(d.diagnostico || "").slice(0, 200),
    // 2-dic-2026: código del paciente del hospital y residente a cargo (van al RCE y no quedan aquí).
    codHospital: String(d.codHospital || "").slice(0, 20), residente: /^R\d$/.test(String(d.residente || "")) ? String(d.residente) : "",
    pid: /^[A-Za-z0-9-]{8,64}$/.test(String(d.pid || "")) ? String(d.pid) : ""
  };
  try { var u = mov_leerDotacion().filter(function (x) { return x.correo === mov_normalizarCorreo(correo); })[0]; if (u) cuerpo.firma = mov_inicialesRce_(u.nombre); } catch (e) { /* sin firma */ }
  var r = mov_UrlFetchLocal.fetch(enlace.url, {
    method: "post",
    contentType: "text/plain;charset=utf-8",
    payload: JSON.stringify(cuerpo),
    muteHttpExceptions: true,
    followRedirects: true
  });
  var resp = null;
  if (r.getResponseCode() === 200) { try { resp = JSON.parse(r.getContentText()); } catch (e) { resp = null; } }
  if (!resp) return { ok: false, error: "RCE_SIN_RESPUESTA" };
  if (resp.ok !== true) return { ok: false, error: "RCE_" + String(resp.error || "ERROR") };
  var p = resp.paciente || {};
  return { ok: true, estado: String(resp.estado || ""), pid: /^[A-Za-z0-9-]{8,64}$/.test(String(resp.pid || "")) ? String(resp.pid) : "", paciente: { cama: n, nombre: String(p.nombre || "").slice(0, 80), edad: Number(p.edad) || null, rut: String(p.rut || "").slice(0, 14) }, avisos: resp.avisos || [] };
}

/** El alta dada en el celular también da de alta en el RCE (28-nov-2026), solo si es el mismo episodio. */
function mov_egresoHaciaRce(correo, cama, pid, destino) {
  var enlace = mov_enlaceRce_();
  if (!enlace) return { ok: false, error: "RCE_ENLACE_APAGADO" };
  if (mov_autorSoloLectura_({ eventos: [{ autor: correo }] })) return { ok: false, error: "SOLO_LECTURA" };
  var n = parseInt(cama, 10);
  if (!(n >= 1 && n <= 40) || !/^[A-Za-z0-9-]{8,64}$/.test(String(pid || ""))) return { ok: false, error: "SIN_VINCULO" };
  var cuerpo = { accion: "egresoKaptus", token: enlace.token, autor: mov_normalizarCorreo(correo), cama: n, pid: String(pid), destino: String(destino || "").slice(0, 60) };
  try { var u = mov_leerDotacion().filter(function (x) { return x.correo === mov_normalizarCorreo(correo); })[0]; if (u) cuerpo.firma = mov_inicialesRce_(u.nombre); } catch (e) { /* sin firma */ }
  var r = mov_UrlFetchLocal.fetch(enlace.url, { method: "post", contentType: "text/plain;charset=utf-8", payload: JSON.stringify(cuerpo), muteHttpExceptions: true, followRedirects: true });
  var resp = null;
  if (r.getResponseCode() === 200) { try { resp = JSON.parse(r.getContentText()); } catch (e) { resp = null; } }
  if (!resp) return { ok: false, error: "RCE_SIN_RESPUESTA" };
  if (resp.ok !== true) return { ok: false, error: "RCE_" + String(resp.error || "ERROR") };
  return { ok: true, estado: String(resp.estado || "") };
}

/** Carga un equipo nuevo a la bodega del RCE (28-nov-2026). Solo nombre, tipo y modelo: nada de pacientes. */
function mov_altaEquipoEnRce(correo, nombre, categoria, modelo) {
  var enlace = mov_enlaceRce_();
  if (!enlace) return { ok: false, error: "RCE_ENLACE_APAGADO" };
  if (mov_autorSoloLectura_({ eventos: [{ autor: correo }] })) return { ok: false, error: "SOLO_LECTURA" };
  var cuerpo = { accion: "altaEquipo", token: enlace.token, autor: mov_normalizarCorreo(correo), nombre: String(nombre || "").slice(0, 40), categoria: String(categoria || "").slice(0, 10), modelo: String(modelo || "").slice(0, 40) };
  try { var u = mov_leerDotacion().filter(function (x) { return x.correo === mov_normalizarCorreo(correo); })[0]; if (u) cuerpo.firma = mov_inicialesRce_(u.nombre); } catch (e) { /* sin firma */ }
  var r = mov_UrlFetchLocal.fetch(enlace.url, { method: "post", contentType: "text/plain;charset=utf-8", payload: JSON.stringify(cuerpo), muteHttpExceptions: true, followRedirects: true });
  var resp = null;
  if (r.getResponseCode() === 200) { try { resp = JSON.parse(r.getContentText()); } catch (e) { resp = null; } }
  if (!resp) return { ok: false, error: "RCE_SIN_RESPUESTA" };
  if (resp.ok !== true) return { ok: false, error: "RCE_" + String(resp.error || "ERROR") };
  return { ok: true, estado: String(resp.estado || ""), equipo: String(resp.equipo || nombre), ubicacion: String(resp.ubicacion || "") };
}

/**
 * Ficha de un equipo (28-nov-2026): guarda su n.º de serie en el RCE o deja constancia de que está donde
 * dice. Nunca crea equipos: el stock se define en el RCE. Solo el nombre del equipo, la serie y la firma.
 */
function mov_fichaEquipoEnRce(correo, equipo, serie, confirmar) {
  var enlace = mov_enlaceRce_();
  if (!enlace) return { ok: false, error: "RCE_ENLACE_APAGADO" };
  if (!equipo) return { ok: false, error: "FALTA_EQUIPO" };
  var cuerpo = { accion: "fichaEquipo", token: enlace.token, autor: mov_normalizarCorreo(correo), equipo: String(equipo).slice(0, 40), confirmar: confirmar === true };
  if (typeof serie === "string") cuerpo.serie = serie.slice(0, 40);
  try { var u = mov_leerDotacion().filter(function (x) { return x.correo === mov_normalizarCorreo(correo); })[0]; if (u) cuerpo.firma = mov_inicialesRce_(u.nombre); } catch (e) { /* sin firma */ }
  var r = mov_UrlFetchLocal.fetch(enlace.url, {
    method: "post",
    contentType: "text/plain;charset=utf-8",
    payload: JSON.stringify(cuerpo),
    muteHttpExceptions: true,
    followRedirects: true
  });
  var resp = null;
  if (r.getResponseCode() === 200) { try { resp = JSON.parse(r.getContentText()); } catch (e) { resp = null; } }
  if (!resp) return { ok: false, error: "RCE_SIN_RESPUESTA" };
  if (resp.ok !== true) return { ok: false, error: "RCE_" + String(resp.error || "ERROR") };
  return { ok: true, equipo: String(resp.equipo || equipo), serie: String(resp.serie || ""), confirmado: resp.confirmado === true };
}

/**
 * Mis camas del turno (Diego, 25-nov-2026): las que el colega elige en el celular quedan pintadas a su
 * firma en el reparto del RCE. Solo numeros de cama, el correo y las iniciales: nada de pacientes.
 */
function mov_misCamasEnRce(correo, camas) {
  var enlace = mov_enlaceRce_();
  if (!enlace) return { ok: false, error: "RCE_ENLACE_APAGADO" };
  var lista = [];
  if (Object.prototype.toString.call(camas) === "[object Array]") {
    for (var i = 0; i < camas.length && lista.length < 30; i++) {
      var n = parseInt(camas[i], 10);
      if (n > 0 && n <= 40 && lista.indexOf(n) === -1) lista.push(n);
    }
  }
  var firma = "";
  try { var u = mov_leerDotacion().filter(function (x) { return x.correo === mov_normalizarCorreo(correo); })[0]; if (u) firma = mov_inicialesRce_(u.nombre); } catch (e) { firma = ""; }
  var r = mov_UrlFetchLocal.fetch(enlace.url, {
    method: "post",
    contentType: "text/plain;charset=utf-8",
    payload: JSON.stringify({ accion: "misCamas", token: enlace.token, autor: mov_normalizarCorreo(correo), firma: firma, camas: lista }),
    muteHttpExceptions: true,
    followRedirects: true
  });
  var resp = null;
  if (r.getResponseCode() === 200) { try { resp = JSON.parse(r.getContentText()); } catch (e) { resp = null; } }
  if (!resp) return { ok: false, error: "RCE_SIN_RESPUESTA" };
  if (resp.ok !== true) return { ok: false, error: "RCE_" + String(resp.error || "ERROR") };
  return { ok: true, firma: String(resp.firma || ""), turno: String(resp.turno || "") };
}

/**
 * Historia clínica escrita (o dictada) en el celular (Diego, 26-nov-2026: «se puede dictar en cualquier
 * momento»). Pasa al RCE sin guardarse aquí. Un RUT dentro del texto se borra antes de salir; el RCE
 * además reemplaza el nombre del paciente. Tope: 1000 letras, el mismo del RCE.
 */
function mov_historiaHaciaRce(correo, cama, texto) {
  var enlace = mov_enlaceRce_();
  if (!enlace) return { ok: false, error: "RCE_ENLACE_APAGADO" };
  var n = parseInt(cama, 10);
  if (!(n > 0 && n <= 40)) return { ok: false, error: "CAMA_INVALIDA" };
  var t = String(texto || "").replace(/\b\d{1,2}\.?\d{3}\.?\d{3}-?[\dkK]\b/g, "").trim();
  if (!t) return { ok: false, error: "HISTORIA_VACIA" };
  if (t.length > 1000) return { ok: false, error: "HISTORIA_LARGA" };
  var firma = "";
  try { var u = mov_leerDotacion().filter(function (x) { return x.correo === mov_normalizarCorreo(correo); })[0]; if (u) firma = mov_inicialesRce_(u.nombre); } catch (e) { firma = ""; }
  var r = mov_UrlFetchLocal.fetch(enlace.url, {
    method: "post",
    contentType: "text/plain;charset=utf-8",
    payload: JSON.stringify({ accion: "guardarHistoria", token: enlace.token, autor: mov_normalizarCorreo(correo), firma: firma, cama: n, texto: t }),
    muteHttpExceptions: true,
    followRedirects: true
  });
  var resp = null;
  if (r.getResponseCode() === 200) { try { resp = JSON.parse(r.getContentText()); } catch (e) { resp = null; } }
  if (!resp) return { ok: false, error: "RCE_SIN_RESPUESTA" };
  if (resp.ok !== true) return { ok: false, error: "RCE_" + String(resp.error || "ERROR") };
  return { ok: true, cama: n, texto: String(resp.texto || "").slice(0, 1000), firma: String(resp.firma || ""), fecha: String(resp.fecha || "") };
}

function mov_historiasDesdeRce(camas) {
  var enlace = mov_enlaceRce_();
  if (!enlace) return { ok: true, historias: [], estado: "apagado" };
  var lista = [];
  if (Object.prototype.toString.call(camas) === "[object Array]") {
    for (var i = 0; i < camas.length && lista.length < 20; i++) {
      var n = parseInt(camas[i], 10);
      if (n >= 1 && n <= 40) lista.push(n);
    }
  }
  if (!lista.length) return { ok: true, historias: [] };
  var r = mov_UrlFetchLocal.fetch(enlace.url, {
    method: "post",
    contentType: "text/plain;charset=utf-8",
    payload: JSON.stringify({ accion: "historiasEntrega", token: enlace.token, camas: lista }),
    muteHttpExceptions: true,
    followRedirects: true
  });
  var resp = null;
  if (r.getResponseCode() === 200) {
    try { resp = JSON.parse(r.getContentText()); } catch (e) { resp = null; }
  }
  // El motivo del RCE viaja tal cual (ENLACE_APAGADO, TOKEN_INVALIDO, ACCION_DESCONOCIDA…): así el
  // teléfono dice qué falta, en vez de un «sin respuesta» que no ayuda (Diego, 23-nov-2026).
  if (!resp) return { ok: false, error: "RCE_SIN_RESPUESTA", http: r.getResponseCode() };
  if (resp.ok !== true) return { ok: false, error: "RCE_" + String(resp.error || "ERROR") };
  var rut = /\b\d{1,2}\.?\d{3}\.?\d{3}-?[\dkK]\b/;
  var out = [];
  var hs = resp.historias || [];
  for (var j = 0; j < hs.length; j++) {
    var h = hs[j] || {};
    var texto = String(h.texto || "").slice(0, 6000);   // texto libre (24-nov-2026); 6000 = tope de seguridad
    if (rut.test(texto)) texto = "";
    var pend = [];
    var ps = h.pendientes || [];
    for (var k = 0; k < ps.length && pend.length < 8; k++) { var t = String(ps[k] || "").slice(0, 140); if (t && !rut.test(t)) pend.push(t); }
    var plan = String(h.plan || "").slice(0, 400);
    if (rut.test(plan)) plan = "";
    if (!texto && !pend.length && !plan) continue;
    out.push({ cama: Number(h.cama), texto: texto, firma: String(h.firma || ""), fecha: String(h.fecha || ""), pendientes: pend, plan: plan });
  }
  // Nombre y edad (24-nov-2026, decisión de Diego mientras se prueba): pasan del RCE al teléfono
  // SIN guardarse aquí. Se apagan en el RCE (CONFIG.KAPTUS_NOMBRES_CELULAR).
  // RUT (28-nov-2026, Diego: «cobas y Synapse copian el RUT que alimentamos al RCE»): solo en su campo
  // propio y con forma de RUT, para los botones de Synapse y cobas. Tampoco se guarda aquí; el teléfono
  // lo tiene solo en memoria. Se apaga en el RCE (CONFIG.KAPTUS_RUT_CELULAR).
  var pacientes = [];
  var ps2 = resp.pacientes || [];
  var soloRut = /^\d{1,2}\.?\d{3}\.?\d{3}-?[\dkK]$/;
  for (var q = 0; q < ps2.length && pacientes.length < 20; q++) {
    var p = ps2[q] || {};
    var nombre = String(p.nombre || "").slice(0, 80);
    if (rut.test(nombre)) nombre = "";
    var rutP = String(p.rut || "").trim();
    if (!soloRut.test(rutP)) rutP = "";
    if (!nombre && !rutP) continue;
    var edad = parseInt(p.edad, 10);
    var fila = { cama: Number(p.cama), nombre: nombre, edad: edad >= 0 && edad <= 120 ? edad : null };
    if (rutP) fila.rut = rutP;
    pacientes.push(fila);
  }
  var res = { ok: true, historias: out };
  if (pacientes.length) res.pacientes = pacientes;
  // Censo de camas (28-nov-2026): lo hecho en el RCE (ingreso, alta, cambio de cama, vía aérea) se refleja
  // en el celular. Ids de episodio al azar, vía aérea, horas, sexo, talla y edad: nada de nombre ni RUT.
  var censo = [];
  var cs = resp.censo || [];
  var tsOk = function (x) { x = String(x || ""); return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(x) ? x : ""; };
  for (var w = 0; w < cs.length && censo.length < 40; w++) {
    var c = cs[w] || {};
    var nc = parseInt(c.cama, 10);
    if (!(nc >= 1 && nc <= 40)) continue;
    if (c.ocupada !== true) { censo.push({ cama: nc, ocupada: false }); continue; }
    var pidC = String(c.pid || "");
    if (!/^[A-Za-z0-9-]{8,64}$/.test(pidC)) continue;
    var edadC = parseInt(c.edad, 10), tallaC = parseInt(c.talla, 10);
    censo.push({ cama: nc, ocupada: true, pid: pidC, ingreso: tsOk(c.ingreso), va: String(c.va || "").slice(0, 12), calibre: String(c.calibre || "").slice(0, 6),
      cm: String(c.cm || "").slice(0, 6), vaDesde: tsOk(c.vaDesde), sexo: c.sexo === "M" || c.sexo === "F" ? c.sexo : "",
      talla: tallaC >= 100 && tallaC <= 230 ? tallaC : null, edad: edadC >= 0 && edadC <= 120 ? edadC : null,
      filtros: (function (f) { f = f || {}; var d = function (x) { x = String(x || ""); return /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : ""; }; return { hme: d(f.hme), tc: d(f.tc), hepa: d(f.hepa) }; })(c.filtros),
      // 6-dic-2026: residente a cargo del episodio (R1, R2…), para ordenar las tarjetas del médico.
      residente: /^R\d{1,2}$/.test(String(c.residente || "")) ? String(c.residente) : "" });
  }
  if (censo.length) res.censo = censo;
  // Las direcciones de Synapse y del laboratorio (cobas) viven en la CONFIG del RCE, nunca en el código.
  var en = resp.enlaces || {};
  var url = function (u) { u = String(u || "").trim(); return /^https?:\/\/[^\s"'<>]{3,300}$/.test(u) ? u : ""; };
  if (url(en.synapse) || url(en.lis)) res.enlaces = { synapse: url(en.synapse), lis: url(en.lis) };
  return res;
}

/** Desde el editor: pide al RCE las historias de las camas 1 a 20 y muestra que contesta. */
/**
 * Exámenes de UN episodio del RCE (6-dic-2026): gases y laboratorio para la pestaña «Exámenes». Se piden por el
 * identificador del episodio (pid), nunca por cama. No se guardan aquí.
 */
function mov_examenesDesdeRce(pid) {
  var enlace = mov_enlaceRce_();
  if (!enlace) return { ok: true, tomas: [], estado: "apagado" };
  pid = String(pid || "");
  if (!/^[A-Za-z0-9-]{8,64}$/.test(pid)) return { ok: false, error: "SIN_VINCULO" };
  var r = mov_UrlFetchLocal.fetch(enlace.url, {
    method: "post",
    contentType: "text/plain;charset=utf-8",
    payload: JSON.stringify({ accion: "examenesKaptus", token: enlace.token, pid: pid }),
    muteHttpExceptions: true,
    followRedirects: true
  });
  var resp = null;
  if (r.getResponseCode() === 200) { try { resp = JSON.parse(r.getContentText()); } catch (e) { resp = null; } }
  if (!resp) return { ok: false, error: "RCE_SIN_RESPUESTA" };
  if (resp.ok !== true) return { ok: false, error: "RCE_" + String(resp.error || "ERROR") };
  var claves = ["ph", "paco2", "pao2", "hco3", "eb", "sao2", "fio2", "pafi", "lact", "hb", "hto", "leuco", "plaq", "pcr", "inr", "k", "na", "glic"];
  var tomas = [];
  var ts = resp.tomas || [];
  for (var i = 0; i < ts.length && tomas.length < 200; i++) {
    var t = ts[i] || {};
    var f = String(t.fecha || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) continue;
    var v = {};
    for (var k = 0; k < claves.length; k++) { var x = Number((t.v || {})[claves[k]]); if (t.v && t.v[claves[k]] !== null && t.v[claves[k]] !== undefined && isFinite(x)) v[claves[k]] = x; }
    tomas.push({ fecha: f, hora: /^\d{2}:\d{2}$/.test(String(t.hora || "")) ? String(t.hora) : "", origen: ["lab", "pegado", "evolucion"].indexOf(t.origen) !== -1 ? t.origen : "lab", v: v });
  }
  return { ok: true, tomas: tomas };
}

function mov_probarHistoriasRce() {
  var enlace = mov_enlaceRce_();
  if (!enlace) { Logger.log("Enlace APAGADO en Kaptus: faltan RCE_URL y/o RCE_TOKEN en Propiedades del script."); return; }
  var camas = [];
  for (var i = 1; i <= 20; i++) camas.push(i);
  var r = mov_historiasDesdeRce(camas);
  if (r.ok !== true) { Logger.log("El RCE no entrego historias: " + r.error + (r.http ? " (HTTP " + r.http + ")" : "") + ". Si dice RCE_ACCION_DESCONOCIDA o RCE_PUERTA_CERRADA, el /exec del RCE es una version anterior a la 7.13."); return; }
  Logger.log("El RCE entrego " + r.historias.length + " historia(s): " + r.historias.map(function (h) {
    return "cama " + h.cama + " (" + (h.texto ? h.texto.length + " letras" : "sin historia") + ", " + h.pendientes.length + " pendientes" + (h.plan ? ", con plan" : "") + ")";
  }).join(" · "));
}

/** Desde el editor: prueba el enlace con el RCE sin mandar ningun dato. */
function mov_probarEnlaceRce() {
  var enlace = mov_enlaceRce_();
  if (!enlace) { Logger.log("Enlace APAGADO: faltan RCE_URL y/o RCE_TOKEN en Propiedades del script."); return; }
  var resp = mov_llamarRce_(enlace, []);
  Logger.log(resp ? "El RCE respondio: " + JSON.stringify(resp) : "El RCE NO respondio bien. Revisa la URL (/exec) y que el enlace este encendido en el RCE.");
}

/** Desde el editor: reintenta lo que esta en espera sin esperar a que alguien sincronice. */
function mov_reenviarPendientesRce() {
  Logger.log(JSON.stringify(mov_reenviarAlRce_([])));
}

// ---------------------------------------------------------------------------
// Identidad del paciente (canal separado, solo token de estacion)
// ---------------------------------------------------------------------------

/** Mapa episodioId -> numero de fila, para actualizar en vez de duplicar. */
function mov_filasPorEpisodio(hoja) {
  var ultima = hoja.getLastRow();
  var mapa = {};
  if (ultima < 2) return mapa;
  var ids = hoja.getRange(2, 1, ultima - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) mapa[String(ids[i][0])] = i + 2;
  return mapa;
}

var mov_FORMA_BLOQUE_CIFRADO = /^v1\.[A-Za-z0-9+\/=]+\.[A-Za-z0-9+\/=]+$/;

/** Upsert: una referencia si se corrige, a diferencia de lo clinico. Solo acepta bloques cifrados. */
function mov_guardarReferencia(referencias) {
  var identidades = referencias;
  if (!identidades || identidades.length === 0) return { ok: true, guardadas: 0 };
  if (identidades.length > mov_MAX_REGISTROS_POR_LOTE) throw new Error("Lote demasiado grande");

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { ok: false, error: "OCUPADO_REINTENTAR" };
  try {
    var hoja = mov_hojaPorNombre(mov_HOJAS.REFERENCIA);
    var filas = mov_filasPorEpisodio(hoja);
    var nuevas = [];

    for (var i = 0; i < identidades.length; i++) {
      var d = identidades[i];
      if (!d || !d.episodioId) throw new Error("Referencia sin episodioId");
      if (typeof d.dato !== "string" || !mov_FORMA_BLOQUE_CIFRADO.test(d.dato)) {
        return { ok: false, error: "DATO_NO_CIFRADO" };
      }
      // Solo estos tres campos se guardan, pase lo que pase con el resto del cuerpo.
      var limpio = { episodioId: String(d.episodioId), registradoEn: String(d.registradoEn || ""), dato: d.dato };
      var fila = [limpio.episodioId, limpio.episodioId, limpio.registradoEn, JSON.stringify(limpio)];
      if (filas[String(d.episodioId)]) {
        hoja.getRange(filas[String(d.episodioId)], 1, 1, 4).setValues([fila]);
      } else {
        nuevas.push(fila);
      }
    }
    if (nuevas.length > 0) {
      hoja.getRange(hoja.getLastRow() + 1, 1, nuevas.length, 4).setValues(nuevas);
    }
    mov_registrarAuditoria("", "referencia_guardada", String(identidades.length));
    return { ok: true, guardadas: identidades.length };
  } finally {
    lock.releaseLock();
  }
}

/** Al alta del paciente se borra su referencia cifrada; lo clinico des-identificado queda. */
function mov_purgarReferencia(episodioIds) {
  if (!episodioIds || episodioIds.length === 0) return { ok: true, purgadas: 0 };

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { ok: false, error: "OCUPADO_REINTENTAR" };
  try {
    var hoja = mov_hojaPorNombre(mov_HOJAS.REFERENCIA);
    var filas = mov_filasPorEpisodio(hoja);
    var aBorrar = [];
    for (var i = 0; i < episodioIds.length; i++) {
      var f = filas[String(episodioIds[i])];
      if (f) aBorrar.push(f);
    }
    // De abajo hacia arriba para que los indices no se corran.
    aBorrar.sort(function (a, b) { return b - a; });
    for (var j = 0; j < aBorrar.length; j++) hoja.deleteRow(aBorrar[j]);
    mov_registrarAuditoria("", "referencia_purgada", String(aBorrar.length));
    return { ok: true, purgadas: aBorrar.length };
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------

function mov_leerHoja(nombre, desde) {
  var hoja = mov_hojaPorNombre(nombre);
  var ultima = hoja.getLastRow();
  if (ultima < 2) return [];

  var filas = hoja.getRange(2, 1, ultima - 1, 4).getValues();
  var salida = [];

  for (var i = 0; i < filas.length; i++) {
    var registradoEn = String(filas[i][2]);
    if (desde && registradoEn && registradoEn < desde) continue;
    try {
      salida.push(JSON.parse(filas[i][3]));
    } catch (err) {
      // Una celda editada a mano no debe tumbar la lectura completa.
    }
  }

  return salida;
}

/**
 * Correcciones de hora hechas por coordinación EN EL RCE (Diego, 26-nov-2026: «se editan en el RCE y esto
 * repercute en Kaptus»). Se le preguntan al RCE como mucho una vez por minuto y cada una entra aquí como un
 * evento CORRECCION_EVENTO más (de solo agregar), así que todos los teléfonos la reciben en su próxima
 * descarga. Si el RCE no responde no pasa nada: se vuelve a preguntar al minuto siguiente.
 */
function mov_traerCorreccionesRce_() {
  var enlace = mov_enlaceRce_();
  if (!enlace) return 0;
  var cache = CacheService.getScriptCache();
  if (cache.get("rce_corr_reciente")) return 0;
  cache.put("rce_corr_reciente", "1", 60);
  var props = PropertiesService.getScriptProperties();
  var desde = props.getProperty("MOVIL_RCE_CORR_DESDE") || "";
  var resp = null;
  try {
    var r = mov_UrlFetchLocal.fetch(enlace.url, {
      method: "post", contentType: "text/plain;charset=utf-8",
      payload: JSON.stringify({ accion: "correccionesEventos", token: enlace.token, desde: desde }),
      muteHttpExceptions: true, followRedirects: true
    });
    if (r.getResponseCode() === 200) resp = JSON.parse(r.getContentText());
  } catch (e) { resp = null; }
  if (!resp || resp.ok !== true) return 0;
  var lista = resp.correcciones || [];
  if (!lista.length) return 0;
  var hoja = mov_hojaPorNombre(mov_HOJAS.EVENTOS);
  var ultima = hoja.getLastRow();
  var episodioDe = {};
  if (ultima >= 2) {
    var ids = hoja.getRange(2, 1, ultima - 1, 2).getValues();
    for (var i = 0; i < ids.length; i++) episodioDe[String(ids[i][0])] = String(ids[i][1]);
  }
  // 8-dic-2026 (modo edición del RCE): también se corrigen CONTROLES; su episodio sale de MOVIL_CONTROLES.
  if (lista.some(function (c) { return c && c.objeto === "control"; })) {
    var hc = mov_hojaPorNombre(mov_HOJAS.CONTROLES), uc = hc.getLastRow();
    if (uc >= 2) {
      var idc = hc.getRange(2, 1, uc - 1, 2).getValues();
      for (var q = 0; q < idc.length; q++) if (!episodioDe[String(idc[q][0])]) episodioDe[String(idc[q][0])] = String(idc[q][1]);
    }
  }
  var ahora = new Date().toISOString();
  var nuevos = [];
  var cursor = desde;
  for (var j = 0; j < lista.length && j < 100; j++) {
    var c = lista[j] || {};
    if (String(c.recibido || "") > cursor) cursor = String(c.recibido);
    var ep = episodioDe[String(c.corrige || "")];
    if (!ep || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(String(c.en || ""))) continue;
    // 8-dic-2026: lo editado en el PC (anular o restaurar un control, restaurar un evento, corregir valores) llega
    // como AJUSTE_RCE; la app lo aplica en core/ajustes-rce.ts. La anulación y la hora de un evento siguen igual.
    if (c.objeto === "control" || c.restaura === true || c.valores) {
      // El orden importa (anular y luego restaurar): vale la hora en que se hizo en el RCE, más j ms para desempatar.
      var regEn = ahora;
      try { regEn = new Date(Utilities.parseDate(String(c.recibido || ""), "America/Santiago", "yyyy-MM-dd HH:mm:ss").getTime() + j).toISOString(); } catch (e) { regEn = ahora; }
      var valores = null;
      if (c.valores) { try { valores = JSON.parse(String(c.valores)); } catch (e) { valores = null; } }
      if (c.valores && (!valores || typeof valores !== "object")) continue;
      nuevos.push({ id: "ajus-rce-" + String(c.id).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60), episodioId: ep, tipo: "AJUSTE_RCE",
        objeto: c.objeto === "control" ? "control" : "evento", objetoId: String(c.corrige),
        accion: valores ? "VALORES" : (c.restaura === true ? "RESTAURA" : "ANULA"), motivo: String(c.motivo || "").slice(0, 200), origen: "RCE",
        hora: String(c.en).slice(11, 16), registradoEn: regEn, rutAutor: "rce:" + String(c.firma || "").slice(0, 8), comentario: "" });
      if (valores) nuevos[nuevos.length - 1].valores = valores;
      continue;
    }
    // Anulada en el RCE (28-nov-2026): llega como una anulación más, igual que si coordinación anulara en el celular.
    if (c.anula === true) {
      nuevos.push({ id: "anul-rce-" + String(c.id).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60), episodioId: ep, tipo: "ANULACION_EVENTO",
        anulaId: String(c.corrige), motivo: String(c.motivo || "").slice(0, 200), origen: "RCE",
        hora: String(c.en).slice(11, 16), registradoEn: ahora, rutAutor: "rce:" + String(c.firma || "").slice(0, 8), comentario: "" });
      continue;
    }
    var en = Utilities.parseDate(String(c.en), "America/Santiago", "yyyy-MM-dd HH:mm");
    nuevos.push({
      id: "corr-rce-" + String(c.id).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60), episodioId: ep, tipo: "CORRECCION_EVENTO",
      corrigeId: String(c.corrige), en: en.toISOString(), motivo: String(c.motivo || "").slice(0, 200), origen: "RCE",
      hora: String(c.en).slice(11, 16), registradoEn: ahora, rutAutor: "rce:" + String(c.firma || "").slice(0, 8), comentario: ""
    });
  }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return 0;
  try {
    if (nuevos.length) mov_agregarRegistros(mov_HOJAS.EVENTOS, nuevos);
    if (cursor) props.setProperty("MOVIL_RCE_CORR_DESDE", cursor);
  } finally { lock.releaseLock(); }
  return nuevos.length;
}

function mov_leer(desde) {
  try { mov_traerCorreccionesRce_(); } catch (e) { /* el RCE no frena la descarga */ }
  var props = PropertiesService.getScriptProperties();
  var borrados = [];
  try {
    borrados = JSON.parse(props.getProperty("MOVIL_EPISODIOS_BORRADOS") || "[]");
  } catch (err) {
    borrados = [];
  }
  return {
    ok: true,
    // Si cambia la epoca, cada equipo vacia su copia local y vuelve a descargar (limpiarTodo).
    epoca: props.getProperty("MOVIL_DATOS_EPOCA") || "",
    // Episodios borrados con limpiarPaciente: cada equipo los quita de su copia.
    borrados: borrados,
    // 7-dic-2026: estadías unidas desde 🔐 COORDINACIÓN: cada equipo pasa sus registros de «de» a «a».
    reasignados: movilListaReasignados_(),
    episodios: mov_leerHoja(mov_HOJAS.EPISODIOS, desde),
    controles: mov_leerHoja(mov_HOJAS.CONTROLES, desde),
    eventos: mov_leerHoja(mov_HOJAS.EVENTOS, desde),
    apk: mov_leerHoja(mov_HOJAS.APK, desde),
    servidorEn: new Date().toISOString()
  };
}

// ---------------------------------------------------------------------------
// Auditoria
// ---------------------------------------------------------------------------

function mov_registrarAuditoria(rut, accion, detalle) {
  try {
    var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(mov_HOJAS.AUDITORIA);
    if (!hoja) return;
    hoja.appendRow([new Date().toISOString(), rut, accion, detalle]);
  } catch (err) {
    // La auditoria no debe bloquear la operacion clinica.
  }
}

// ---------------------------------------------------------------------------
// Instalacion (ejecutar una vez desde el editor de Apps Script)
// ---------------------------------------------------------------------------

/**
 * Crea las hojas y sus encabezados. Idempotente: se puede volver a ejecutar.
 * Despues hay que traer la dotacion con movilMigrarCONFIRMAR().
 */
function mov_inicializarLibro() {
  var libro = SpreadsheetApp.getActiveSpreadsheet();

  var esquema = {};
  esquema[mov_HOJAS.EPISODIOS] = ["id", "episodioId", "registradoEn", "json"];
  esquema[mov_HOJAS.CONTROLES] = ["id", "episodioId", "registradoEn", "json"];
  esquema[mov_HOJAS.EVENTOS] = ["id", "episodioId", "registradoEn", "json"];
  esquema[mov_HOJAS.APK] = ["id", "episodioId", "registradoEn", "json"];
  esquema[mov_HOJAS.REFERENCIA] = ["id", "episodioId", "registradoEn", "dato"];
  esquema[mov_HOJAS.USUARIOS] = mov_COLUMNAS_USUARIOS;
  esquema[mov_HOJAS.AUDITORIA] = ["registradoEn", "usuario", "accion", "detalle"];
  esquema[mov_HOJAS.PENDIENTES_RCE] = ["id", "creado", "json"];

  for (var nombre in esquema) {
    if (!Object.prototype.hasOwnProperty.call(esquema, nombre)) continue;
    var hoja = libro.getSheetByName(nombre);
    if (!hoja) hoja = libro.insertSheet(nombre);
    if (hoja.getLastRow() === 0) {
      hoja.appendRow(esquema[nombre]);
      hoja.setFrozenRows(1);
    }
  }

  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty("MOVIL_PIN_PEPPER")) props.setProperty("MOVIL_PIN_PEPPER", Utilities.getUuid());

  var sinApp = !props.getProperty("MOVIL_APP_TOKEN_HASH") && !props.getProperty("MOVIL_APP_TOKEN");
  var sinEstacion = !props.getProperty("MOVIL_STATION_TOKEN_HASH") && !props.getProperty("MOVIL_STATION_TOKEN");
  if (sinApp || sinEstacion) {
    Logger.log("Faltan las llaves: ejecuta abrirRegistroLlaves y configura el primer PC desde la app.");
    Logger.log("Google guarda solo sus huellas: las llaves quedan en los equipos, nunca aqui.");
  }
}

// «museo» (TRUE/vacio): quien ve el Museo mientras esta en prueba (Diego, 22-nov-2026). Al final: no mueve las demas.
// «tester» (TRUE/vacio, 28-nov-2026): quien ve las 2 camas de prueba (Álvaro). También al final.
// «admin» (SÍ/vacío, 9-dic-2026): quien ve la 🛡️ Auditoría en Kaptus (Diego y Manuel). Columna I, al final.
var mov_COLUMNAS_USUARIOS = ["correo", "sal", "hashPin", "nombre", "turno", "rol", "museo", "tester", "admin"];

// ---------------------------------------------------------------------------
// Empezar de cero (ejecutar a mano desde el editor; SIMULACRO primero, siempre)
// ---------------------------------------------------------------------------

/** Hojas con registros de pacientes. La hoja usuarios (dotacion) y las llaves no se tocan. */
var mov_HOJAS_CLINICAS = [mov_HOJAS.EPISODIOS, mov_HOJAS.CONTROLES, mov_HOJAS.EVENTOS, mov_HOJAS.APK, mov_HOJAS.REFERENCIA];

/** La fila que comprueba la contrasena de la unidad en los PC: nunca se borra. */
var mov_ID_VERIFICACION_REFERENCIA = "_verificacion";

/**
 * Paciente a borrar con limpiarPacienteSIMULACRO / limpiarPacienteCONFIRMAR. Escribe aqui la
 * cama ("UCI-17" o "17") o el identificador del episodio que muestra el simulacro, guarda y
 * ejecuta. Si en esa cama hubo mas de un paciente, el simulacro los lista con su identificador.
 */
var mov_PACIENTE_A_LIMPIAR = "";

/** Cuenta lo que borraria limpiarTodoCONFIRMAR, sin borrar nada. */
function mov_limpiarTodoSIMULACRO() {
  return mov_limpiarTodo_(false);
}

/**
 * Borra TODOS los registros de pacientes (episodios, controles, eventos, APK y nombres cifrados)
 * para empezar de cero. Deja los encabezados, la dotacion, las llaves y la auditoria. Los
 * celulares y PC vacian su copia local solos la proxima vez que se sincronizan.
 */
function mov_limpiarTodoCONFIRMAR() {
  return mov_limpiarTodo_(true);
}

function mov_limpiarTodo_(escribir) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error("La hoja esta ocupada: reintenta en un minuto.");
  try {
    var resumen = { escrito: false };
    for (var k = 0; k < mov_HOJAS_CLINICAS.length; k++) {
      var nombre = mov_HOJAS_CLINICAS[k];
      var hoja = mov_hojaPorNombre(nombre);
      var ultima = hoja.getLastRow();
      var filas = ultima < 2 ? [] : hoja.getRange(2, 1, ultima - 1, 2).getValues();
      var aBorrar = [];
      for (var i = 0; i < filas.length; i++) {
        if (nombre === mov_HOJAS.REFERENCIA && String(filas[i][1]) === mov_ID_VERIFICACION_REFERENCIA) continue;
        aBorrar.push(i + 2);
      }
      resumen[nombre] = aBorrar.length;
      if (escribir) mov_borrarFilas_(hoja, aBorrar);
    }
    if (escribir) {
      var props = PropertiesService.getScriptProperties();
      props.setProperty("MOVIL_DATOS_EPOCA", new Date().toISOString());
      props.setProperty("MOVIL_EPISODIOS_BORRADOS", "[]");
      mov_registrarAuditoria("", "limpieza_total", JSON.stringify(resumen));
      resumen.escrito = true;
    }
    Logger.log((escribir ? "CONFIRMAR: " : "SIMULACRO (no se borro nada): ") + JSON.stringify(resumen));
    return resumen;
  } finally {
    lock.releaseLock();
  }
}

/** Muestra que paciente borraria limpiarPacienteCONFIRMAR y cuantas filas tiene, sin borrar. */
function mov_limpiarPacienteSIMULACRO() {
  return mov_limpiarPaciente_(mov_PACIENTE_A_LIMPIAR, false);
}

/** Borra todos los registros de UN paciente (el de PACIENTE_A_LIMPIAR) en todas las hojas. */
function mov_limpiarPacienteCONFIRMAR() {
  return mov_limpiarPaciente_(mov_PACIENTE_A_LIMPIAR, true);
}

/** Los episodios de la hoja, cada uno con su ultima version. */
function mov_episodiosDeLaHoja_() {
  var hoja = mov_hojaPorNombre(mov_HOJAS.EPISODIOS);
  var ultima = hoja.getLastRow();
  var filas = ultima < 2 ? [] : hoja.getRange(2, 1, ultima - 1, 4).getValues();
  var porId = {};
  for (var i = 0; i < filas.length; i++) {
    var r;
    try {
      r = JSON.parse(filas[i][3]);
    } catch (err) {
      continue;
    }
    var id = String(filas[i][1] || r.episodioId || "");
    if (!id) continue;
    var en = String(filas[i][2] || "");
    if (!porId[id] || en >= porId[id].en) porId[id] = { id: id, en: en, cama: String(r.cama || ""), activo: r.activo !== false, ingresadoEn: String(r.ingresadoEn || "") };
  }
  var lista = [];
  for (var k in porId) if (Object.prototype.hasOwnProperty.call(porId, k)) lista.push(porId[k]);
  return lista;
}

function mov_limpiarPaciente_(valor, escribir) {
  var buscado = String(valor || "").trim();
  if (!buscado) throw new Error("Escribe en PACIENTE_A_LIMPIAR la cama (p. ej. \"UCI-17\") o el identificador del episodio, guarda y vuelve a ejecutar.");
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error("La hoja esta ocupada: reintenta en un minuto.");
  try {
    var episodios = mov_episodiosDeLaHoja_();
    var elegido = null;
    for (var i = 0; i < episodios.length; i++) if (episodios[i].id === buscado) elegido = episodios[i];
    if (!elegido) {
      var cama = /^\d+$/.test(buscado) ? "UCI-" + (buscado.length < 2 ? "0" + buscado : buscado) : buscado.toUpperCase();
      var enCama = episodios.filter(function (e) { return e.cama === cama; });
      var activos = enCama.filter(function (e) { return e.activo; });
      var candidatos = activos.length === 1 ? activos : enCama;
      if (candidatos.length === 0) throw new Error("No hay pacientes registrados en " + cama + ".");
      if (candidatos.length > 1) {
        var lista = candidatos.map(function (e) { return e.id + " (ingreso " + e.ingresadoEn.slice(0, 16) + (e.activo ? ", en la cama" : ", egresado") + ")"; });
        Logger.log("En " + cama + " hubo " + candidatos.length + " pacientes. Copia el identificador del que quieres borrar en PACIENTE_A_LIMPIAR:\n" + lista.join("\n"));
        throw new Error("En " + cama + " hubo mas de un paciente: mira el registro y escribe el identificador en PACIENTE_A_LIMPIAR.");
      }
      elegido = candidatos[0];
    }
    var resumen = { episodio: elegido.id, cama: elegido.cama, ingreso: elegido.ingresadoEn, enLaCama: elegido.activo, escrito: false };
    for (var k = 0; k < mov_HOJAS_CLINICAS.length; k++) {
      var hoja = mov_hojaPorNombre(mov_HOJAS_CLINICAS[k]);
      var ultima = hoja.getLastRow();
      var filas = ultima < 2 ? [] : hoja.getRange(2, 1, ultima - 1, 2).getValues();
      var aBorrar = [];
      for (var f = 0; f < filas.length; f++) if (String(filas[f][1]) === elegido.id) aBorrar.push(f + 2);
      resumen[mov_HOJAS_CLINICAS[k]] = aBorrar.length;
      if (escribir) mov_borrarFilas_(hoja, aBorrar);
    }
    if (escribir) {
      var props = PropertiesService.getScriptProperties();
      var borrados = [];
      try {
        borrados = JSON.parse(props.getProperty("MOVIL_EPISODIOS_BORRADOS") || "[]");
      } catch (err) {
        borrados = [];
      }
      if (borrados.indexOf(elegido.id) < 0) borrados.push(elegido.id);
      props.setProperty("MOVIL_EPISODIOS_BORRADOS", JSON.stringify(borrados.slice(-500)));
      mov_registrarAuditoria("", "limpieza_paciente", JSON.stringify(resumen));
      resumen.escrito = true;
    }
    Logger.log((escribir ? "CONFIRMAR: " : "SIMULACRO (no se borro nada): ") + JSON.stringify(resumen));
    return resumen;
  } finally {
    lock.releaseLock();
  }
}

/** Borra filas (numeros de fila de la hoja) de abajo hacia arriba, juntando las seguidas. */
function mov_borrarFilas_(hoja, filas) {
  var orden = filas.slice().sort(function (a, b) { return b - a; });
  var i = 0;
  while (i < orden.length) {
    var hasta = orden[i];
    var desde = hasta;
    while (i + 1 < orden.length && orden[i + 1] === desde - 1) {
      i++;
      desde = orden[i];
    }
    hoja.deleteRows(desde, hasta - desde + 1);
    i++;
  }
}

// ---------------------------------------------------------------------------
// Limpieza de episodios antiguos (ejecutar a mano desde el editor, una vez)
// ---------------------------------------------------------------------------

/** Rangos del REM 28. Espejo de RANGOS_EDAD en src/core/catalogos.ts. */
var mov_RANGOS_EDAD_REM = [
  "0\u20134", "5\u20139", "10\u201314", "15\u201319", "20\u201324", "25\u201329", "30\u201334", "35\u201339", "40\u201344",
  "45\u201349", "50\u201354", "55\u201359", "60\u201364", "65\u201369", "70\u201374", "75\u201379", "80 y m\u00e1s"
];

function mov_rangoDeEdadRem(edad) {
  var i = Math.floor(edad / 5);
  return mov_RANGOS_EDAD_REM[Math.min(mov_RANGOS_EDAD_REM.length - 1, Math.max(0, i))];
}

/** Cuenta lo que se limpiaria en la hoja episodios, sin escribir nada. */
function mov_limpiarEpisodiosAntiguosSIMULACRO() {
  return mov_limpiarEpisodiosAntiguos_(false);
}

/**
 * Quita de la hoja episodios la edad exacta y el diagnostico escrito que viajaban en claro
 * antes de noviembre de 2026: la edad pasa a rango del REM y el diagnostico se borra
 * (la categoria REM queda pendiente). Excepcion unica a la regla de solo agregar.
 * El historial de versiones de la planilla conserva lo anterior.
 */
function mov_limpiarEpisodiosAntiguosCONFIRMAR() {
  return mov_limpiarEpisodiosAntiguos_(true);
}

function mov_limpiarEpisodiosAntiguos_(escribir) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error("La hoja esta ocupada: reintenta en un minuto.");
  try {
    var hoja = mov_hojaPorNombre(mov_HOJAS.EPISODIOS);
    var resumen = { filas: 0, conEdad: 0, conDiagnostico: 0, ilegibles: 0, cambiadas: 0, escrito: false };
    var ultima = hoja.getLastRow();
    if (ultima < 2) {
      Logger.log(JSON.stringify(resumen));
      return resumen;
    }
    var rango = hoja.getRange(2, 4, ultima - 1, 1);
    var valores = rango.getValues();
    resumen.filas = valores.length;
    for (var i = 0; i < valores.length; i++) {
      var r;
      try {
        r = JSON.parse(valores[i][0]);
      } catch (err) {
        resumen.ilegibles++;
        continue;
      }
      if (!r || typeof r !== "object") continue;
      var tocada = false;
      if (Object.prototype.hasOwnProperty.call(r, "edad")) {
        if (r.rangoEdad === undefined) r.rangoEdad = typeof r.edad === "number" && r.edad > 0 ? mov_rangoDeEdadRem(r.edad) : null;
        delete r.edad;
        resumen.conEdad++;
        tocada = true;
      }
      if (Object.prototype.hasOwnProperty.call(r, "diagnostico")) {
        if (r.categoriaRem === undefined) r.categoriaRem = null;
        delete r.diagnostico;
        resumen.conDiagnostico++;
        tocada = true;
      }
      if (tocada) {
        valores[i][0] = JSON.stringify(r);
        resumen.cambiadas++;
      }
    }
    if (escribir && resumen.cambiadas > 0) {
      rango.setValues(valores);
      resumen.escrito = true;
      mov_registrarAuditoria("", "limpieza_episodios", String(resumen.cambiadas));
    }
    Logger.log((escribir ? "CONFIRMAR: " : "SIMULACRO (no se escribio nada): ") + JSON.stringify(resumen));
    return resumen;
  } finally {
    lock.releaseLock();
  }
}

