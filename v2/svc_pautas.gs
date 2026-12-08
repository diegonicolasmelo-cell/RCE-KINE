/**
 * 📋 PAUTAS DE SUPERVISIÓN IAAS (PCIAAS v0.6) aplicadas desde Kaptus por el perfil Supervisión (Enfermería)
 * — PRD_PAUTAS_IAAS.md, 7-dic-2026.
 *
 * Una fila de PAUTAS_APLICADAS = UNA observación (una columna de la hoja de papel). Es una hoja APARTE de los
 * eventos del paciente: nunca entra a la sábana, al REM, a la entrega ni a la estadística clínica.
 *
 * 🔴 EL CANDADO VIVE AQUÍ. La llave de la unidad la tienen todos los celulares; para pautas además se exige el
 * PASE que entrega el login (90 días desde el 8-dic-2026) y que sea de rol SUPERVISION o COORDINACION. Son evaluaciones de personas.
 *
 * El RUT del paciente NO se guarda: se guarda la cama y el episodio (PATIENT_ID); la «RUT o CP» de la hoja impresa
 * se resuelve al listar, solo para estos dos roles.
 */

var pau_HOJA = "PAUTAS_APLICADAS";
var pau_COLUMNAS = ["ID_PAUTA_APL", "TS_REGISTRO", "FECHA", "PAGINA", "VERSION", "APLICO", "APLICO_CORREO", "SUPERVISADO",
  "ESTAMENTO", "ID_CAMA", "PATIENT_ID", "PRODUCTO", "RESPUESTAS", "CUMPLE", "OBSERVACION", "ESTADO", "ANULADA_POR", "TS_ANULACION"];
var pau_VERSION = "PCIAAS v0.6";
// 8-dic-2026 (Diego: «solo con la huella basta, no hay que repetir la clave»): el pase dura 90 días y el celular
// lo guarda aunque se salga. Se corta antes si coordinación quita el rol o vuelve a correr supervisionCrearUsuarios.
var pau_HORAS_PASE = 24 * 90;
var pau_HORAS_ANULAR = 24;

/** Copia del catálogo de Kaptus (src/supervision/catalogo.json): requisitos por pauta, si admite N/A y qué pide. */
var pau_CATALOGO = {
  "5": { req: 5, na: true, campos: ["supervisado", "estamento", "fecha"] },
  "6": { req: 8, na: false, campos: ["supervisado", "estamento", "fecha"] },
  "8": { req: 4, na: true, campos: ["supervisado", "estamento", "fecha"] },
  "9": { req: 5, na: true, campos: ["supervisado", "estamento", "fecha"] },
  "10": { req: 8, na: true, campos: ["supervisado", "estamento", "fecha"] },
  "11": { req: 4, na: false, campos: ["fecha", "producto"] },
  "12": { req: 4, na: false, campos: ["supervisado", "estamento", "fecha"] },
  "13": { req: 6, na: true, campos: ["supervisado", "estamento", "fecha"] },
  "14": { req: 6, na: true, campos: ["supervisado", "estamento", "fecha"] },
  "17": { req: 8, na: false, campos: ["supervisado", "estamento", "paciente", "fecha"] },
  "18": { req: 7, na: false, campos: ["supervisado", "estamento", "paciente", "fecha"] },
  "19": { req: 7, na: false, campos: ["supervisado", "estamento", "paciente", "fecha"] },
  "20": { req: 8, na: false, campos: ["supervisado", "paciente", "fecha"] },
  "21": { req: 2, na: false, campos: ["paciente", "fecha"] },
  "22": { req: 2, na: false, campos: ["paciente", "fecha"] },
  "23": { req: 8, na: true, campos: ["supervisado", "estamento", "paciente", "fecha"] },
  "25": { req: 7, na: false, campos: ["paciente", "fecha"] },
  "26": { req: 7, na: false, campos: ["supervisado", "estamento", "paciente", "fecha"] },
  "27": { req: 8, na: false, campos: ["supervisado", "estamento", "paciente", "fecha"] },
  "30": { req: 8, na: false, campos: ["supervisado", "estamento", "fecha"] },
  "34": { req: 13, na: false, campos: ["supervisado", "estamento", "paciente", "fecha"] }

};

/** Estamentos (Diego, 7-dic-2026). */
var pau_ESTAMENTOS = ["Enfermería", "TENS", "Kinesiología", "Médico", "Médico becado", "Auxiliar", "Fonoaudiología", "Terapia ocupacional", "Nutricionista"];

function pau_esRolPautas(rol) {
  var r = String(rol || "").toUpperCase();
  return r.indexOf("SUPERV") === 0 || r.indexOf("COORD") === 0;
}

// ---------------------------------------------------------------------------
// Pase de sesión (lo entrega mov_login a Supervisión y Coordinación)
// ---------------------------------------------------------------------------

function pau_clavePase(pase) {
  return "MOVIL_PASE_" + mov_sha256Hex("pase:" + String(pase)).slice(0, 40);
}

/** Crea un pase (pau_HORAS_PASE). Guarda solo su HUELLA; el pase viaja al equipo y no se vuelve a ver. */
function pau_crearPase(correo, rol, nombre) {
  var props = PropertiesService.getScriptProperties();
  var ahora = Date.now();
  // Limpieza de pases vencidos (son pocos: Supervisión y Coordinación).
  try {
    var todas = props.getProperties();
    for (var k in todas) {
      if (k.indexOf("MOVIL_PASE_") !== 0) continue;
      var v = null; try { v = JSON.parse(todas[k]); } catch (e) { v = null; }
      if (!v || !(v.v > ahora)) props.deleteProperty(k);
    }
  } catch (e) { /* la limpieza no bloquea el ingreso */ }
  var pase = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "");
  var vence = ahora + pau_HORAS_PASE * 3600000;
  props.setProperty(pau_clavePase(pase), JSON.stringify({ c: String(correo), r: String(rol).toUpperCase(), n: String(nombre || ""), v: vence }));
  return { pase: pase, vence: new Date(vence).toISOString() };
}

/** Borra los pases de un correo: la clave nueva corta los celulares que entraban con la vieja. */
function pau_revocarPases(correo) {
  var props = PropertiesService.getScriptProperties();
  var c = String(correo).toLowerCase();
  var todas = props.getProperties();
  for (var k in todas) {
    if (k.indexOf("MOVIL_PASE_") !== 0) continue;
    var v = null; try { v = JSON.parse(todas[k]); } catch (e) { v = null; }
    if (!v || String(v.c).toLowerCase() === c) props.deleteProperty(k);
  }
}

/** La sesión del pase, o null si no existe, venció o el rol ya no corresponde. */
function pau_sesion(pase) {
  if (!pase || String(pase).length < 20) return null;
  var props = PropertiesService.getScriptProperties();
  var v = null;
  try { v = JSON.parse(props.getProperty(pau_clavePase(pase)) || "null"); } catch (e) { v = null; }
  if (!v || !(v.v > Date.now())) return null;
  // El rol se vuelve a mirar en la hoja: si coordinación le quitó el rol, el pase deja de servir.
  var u = mov_filaUsuario(v.c);
  if (!u || !pau_esRolPautas(u.rol)) return null;
  return { correo: v.c, rol: String(u.rol).toUpperCase(), nombre: u.nombre || v.n };
}

function pau_exigir(pase) {
  var s = pau_sesion(pase);
  if (!s) return { error: { ok: false, error: "SESION_PAUTAS" } };
  return { sesion: s };
}

// ---------------------------------------------------------------------------
// Hoja
// ---------------------------------------------------------------------------

function pau_hoja() {
  var libro = SpreadsheetApp.getActiveSpreadsheet();
  var h = libro.getSheetByName(pau_HOJA);
  if (!h) {
    h = libro.insertSheet(pau_HOJA);
    h.appendRow(pau_COLUMNAS);
    h.setFrozenRows(1);
  }
  return h;
}

function pau_filas() {
  var h = pau_hoja();
  var datos = h.getDataRange().getValues();
  var cab = datos[0] || [];
  var out = [];
  for (var i = 1; i < datos.length; i++) {
    var o = { _fila: i + 1 };
    for (var j = 0; j < cab.length; j++) o[String(cab[j])] = datos[i][j];
    if (o.ID_PAUTA_APL) out.push(o);
  }
  return out;
}

function pau_fechaTexto(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), "yyyy-MM-dd");
  return String(v || "").slice(0, 10);
}

/** «Cumple»: todos los requisitos que aplican en Sí. Si ninguno aplica (todo N/A) no hay veredicto. */
function pau_cumple(respuestas) {
  var aplican = respuestas.filter(function (r) { return r !== "NA"; });
  if (!aplican.length) return "";
  return aplican.every(function (r) { return r === "S"; }) ? "SI" : "NO";
}

// ---------------------------------------------------------------------------
// Acciones
// ---------------------------------------------------------------------------

function pau_guardar(pase, reg) {
  var x = pau_exigir(pase);
  if (x.error) return x.error;
  var s = x.sesion;
  reg = reg || {};
  var pag = String(parseInt(reg.pagina, 10));
  var cat = pau_CATALOGO[pag];
  if (!cat) return { ok: false, error: "PAUTA_DESCONOCIDA" };
  var id = String(reg.id || "").trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) return { ok: false, error: "ID_INVALIDO" };
  var resp = Array.isArray(reg.respuestas) ? reg.respuestas.map(function (r) { return String(r); }) : [];
  if (resp.length !== cat.req) return { ok: false, error: "RESPUESTAS_INCOMPLETAS" };
  for (var i = 0; i < resp.length; i++) {
    if (resp[i] !== "S" && resp[i] !== "N" && !(cat.na && resp[i] === "NA")) return { ok: false, error: "RESPUESTA_INVALIDA" };
  }
  var fecha = String(reg.fecha || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { ok: false, error: "FECHA_INVALIDA" };
  var texto = function (v, max) { return String(v == null ? "" : v).replace(/[\r\n\t]+/g, " ").trim().slice(0, max); };
  var tiene = function (c) { return cat.campos.indexOf(c) >= 0; };
  var supervisado = tiene("supervisado") ? texto(reg.supervisado, 60) : "";
  var estamento = tiene("estamento") ? texto(reg.estamento, 40) : "";
  var producto = tiene("producto") ? texto(reg.producto, 60) : "";
  if (tiene("supervisado") && !supervisado) return { ok: false, error: "FALTA_SUPERVISADO" };
  if (tiene("producto") && !producto) return { ok: false, error: "FALTA_PRODUCTO" };
  var cama = "", pid = "";
  if (tiene("paciente")) {
    cama = String(parseInt(reg.cama, 10) || "");
    if (!cama) return { ok: false, error: "FALTA_CAMA" };
    // El episodio que está HOY en esa cama (el que se supervisó). No se guarda el RUT.
    try { var est = repoBuscarPorId("CAMAS_ESTADO", "ID_CAMA", cama) || {}; pid = String(est.PATIENT_ID || ""); } catch (e) { pid = ""; }
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var h = pau_hoja();
    var ids = h.getLastRow() > 1 ? h.getRange(2, 1, h.getLastRow() - 1, 1).getValues() : [];
    for (var k = 0; k < ids.length; k++) if (String(ids[k][0]) === id) return { ok: true, id: id, repetida: true };
    var cumple = pau_cumple(resp);
    var fila = {
      ID_PAUTA_APL: id, TS_REGISTRO: new Date().toISOString(), FECHA: fecha, PAGINA: Number(pag), VERSION: pau_VERSION,
      APLICO: s.nombre, APLICO_CORREO: s.correo, SUPERVISADO: supervisado, ESTAMENTO: estamento, ID_CAMA: cama, PATIENT_ID: pid,
      PRODUCTO: producto, RESPUESTAS: resp.join(","), CUMPLE: cumple, OBSERVACION: texto(reg.observacion, 300), ESTADO: "vigente",
      ANULADA_POR: "", TS_ANULACION: ""
    };
    // Texto plano: que la planilla no convierta la fecha ni las iniciales.
    h.appendRow(pau_COLUMNAS.map(function (c) { return fila[c]; }));
    mov_registrarAuditoria(s.correo, "pauta_guardada", "p." + pag + " " + id);
    return { ok: true, id: id, cumple: cumple };
  } finally {
    lock.releaseLock();
  }
}

/** Las pautas de un mes («yyyy-MM»), más las de aspiración (pág. 26) que los kinesiólogos aplican como evento. */
function pau_listar(pase, mes) {
  var x = pau_exigir(pase);
  if (x.error) return x.error;
  mes = /^\d{4}-\d{2}$/.test(String(mes || "")) ? String(mes) : Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM");
  // «RUT o CP» por episodio: el código del hospital si existe; si no, el RUT. Solo para la hoja impresa.
  var docDe = {};
  var poner = function (f) {
    var pid = String(f.PATIENT_ID || "");
    if (!pid || docDe[pid]) return;
    var cp = String(f.COD_HOSPITAL || "").trim();
    var rut = String(f.RUT || "").trim();
    if (cp || rut) docDe[pid] = cp || rut;
  };
  try { repoLeerTodos("CAMAS_ESTADO").forEach(poner); } catch (e) { /* */ }
  try { repoLeerTodos("ARCHIVO_PACIENTES").forEach(poner); } catch (e) { /* */ }
  var items = pau_filas().filter(function (f) { return pau_fechaTexto(f.FECHA).slice(0, 7) === mes; }).map(function (f) {
    return {
      id: String(f.ID_PAUTA_APL), fecha: pau_fechaTexto(f.FECHA), registrado: String(f.TS_REGISTRO || ""), pagina: Number(f.PAGINA),
      version: String(f.VERSION || ""), aplico: String(f.APLICO || ""), supervisado: String(f.SUPERVISADO || ""), estamento: String(f.ESTAMENTO || ""),
      cama: String(f.ID_CAMA || ""), paciente: docDe[String(f.PATIENT_ID || "")] || "", producto: String(f.PRODUCTO || ""),
      respuestas: String(f.RESPUESTAS || "").split(",").filter(function (r) { return r !== ""; }), cumple: String(f.CUMPLE || ""),
      observacion: String(f.OBSERVACION || ""), anulada: String(f.ESTADO || "") === "anulada", origen: "supervision"
    };
  });
  // Piloto: pág. 26 aplicada por kinesiología desde la ficha del paciente (evento SUPERVISION_SUCCION).
  try {
    var nombres = {};
    try { mov_leerDotacion().forEach(function (u) { nombres[u.correo] = u.nombre; }); } catch (e) { /* */ }
    try { repoLeerTodos("KINESIOLOGOS").forEach(function (k) { if (k.FIRMA) nombres[String(k.FIRMA).trim().toUpperCase()] = String(k.NOMBRE || "").trim(); }); } catch (e) { /* */ }
    repoLeerTodos("KAPTUS_EVENTOS", "CODIGO", "SUPERVISION_SUCCION").forEach(function (f) {
      if (String(f.ESTADO || "") === "anulado" || String(f.HORA || "").slice(0, 7) !== mes) return;
      var d = {}; try { d = JSON.parse(f.DATOS_JSON || "{}") || {}; } catch (e) { d = {}; }
      var resp = String(d.resp || "").split(",").map(function (r) { return r === "1" ? "S" : r === "0" ? "N" : ""; });
      if (resp.length !== pau_CATALOGO["26"].req || resp.indexOf("") >= 0) return;
      var firma = String(f.FIRMA || "").trim();
      items.push({
        id: "k-" + String(f.ID_EVENTO), fecha: String(f.HORA).slice(0, 10), registrado: String(f.HORA || ""), pagina: 26, version: pau_VERSION,
        aplico: nombres[firma.toUpperCase()] || nombres[firma.toLowerCase()] || firma, supervisado: String(d.supervisado || ""), estamento: "Kinesiología",
        cama: String(f.ID_CAMA || ""), paciente: docDe[String(f.PATIENT_ID || "")] || "", producto: "", respuestas: resp, cumple: pau_cumple(resp),
        observacion: "", anulada: false, origen: "kinesiologia"
      });
    });
  } catch (e) { /* sin hoja de eventos del celular: solo lo de Supervisión */ }
  items.sort(function (a, b) { return (a.fecha + a.registrado).localeCompare(b.fecha + b.registrado); });
  mov_registrarAuditoria(x.sesion.correo, "pautas_consulta", mes);
  return { ok: true, mes: mes, items: items, servicio: "UCI Adulto" };
}

/** Anula sin borrar. Quien la aplicó, dentro de 24 h; Coordinación, siempre. */
function pau_anular(pase, id) {
  var x = pau_exigir(pase);
  if (x.error) return x.error;
  var s = x.sesion;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var f = pau_filas().filter(function (r) { return String(r.ID_PAUTA_APL) === String(id); })[0];
    if (!f) return { ok: false, error: "NO_EXISTE" };
    if (String(f.ESTADO) === "anulada") return { ok: true, id: String(id) };
    var esCoord = s.rol.indexOf("COORD") === 0;
    var propia = String(f.APLICO_CORREO) === s.correo;
    var reciente = Date.now() - Date.parse(String(f.TS_REGISTRO)) < pau_HORAS_ANULAR * 3600000;
    if (!esCoord && !(propia && reciente)) return { ok: false, error: "NO_PUEDE_ANULAR" };
    var h = pau_hoja();
    var col = function (c) { return pau_COLUMNAS.indexOf(c) + 1; };
    h.getRange(f._fila, col("ESTADO")).setValue("anulada");
    h.getRange(f._fila, col("ANULADA_POR")).setValue(s.correo);
    h.getRange(f._fila, col("TS_ANULACION")).setValue(new Date().toISOString());
    mov_registrarAuditoria(s.correo, "pauta_anulada", String(id));
    return { ok: true, id: String(id) };
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------
// Instalación (a mano, desde el editor)
// ---------------------------------------------------------------------------

var pau_USUARIOS_SUPERVISION = [
  { correo: "jefatura@supervision.ucia", nombre: "Jefatura UCIA" },
  { correo: "subrogancia@supervision.ucia", nombre: "Subrogancia UCIA" }
];

/**
 * Crea (o repone) los dos usuarios del perfil Supervisión con una CLAVE TEMPORAL nueva cada uno, y la muestra
 * en el registro de ejecución para entregarla EN PERSONA. Así nadie «gana» la clave en el primer ingreso.
 * Volver a correrla cambia las dos claves (sirve si alguien la olvida).
 */
function supervisionCrearUsuarios() {
  var hoja = mov_hojaPorNombre(mov_HOJAS.USUARIOS);
  pau_hoja();
  pau_USUARIOS_SUPERVISION.forEach(function (u) {
    var clave = Utilities.getUuid().replace(/-/g, "").slice(0, 6).toUpperCase();
    var sal = mov_nuevaSal();
    var hash = mov_hashPin(clave, sal);
    pau_revocarPases(u.correo);
    var f = mov_filaUsuario(u.correo);
    if (f) {
      hoja.getRange(f.fila, 2, 1, 2).setValues([[sal, hash]]);
      hoja.getRange(f.fila, 6).setValue("SUPERVISION");
    } else {
      var fila = mov_COLUMNAS_USUARIOS.map(function (c) {
        return c === "correo" ? u.correo : c === "sal" ? sal : c === "hashPin" ? hash : c === "nombre" ? u.nombre : c === "rol" ? "SUPERVISION" : "";
      });
      hoja.appendRow(fila);
    }
    Logger.log(u.nombre + " → usuario: «" + u.correo + "» · clave temporal: " + clave);
  });
  Logger.log("Entregar las claves EN PERSONA. No enviarlas por chat ni correo.");
  Logger.log("El nombre que sale como SUPERVISOR en la hoja impresa es la columna «nombre» de la hoja «usuarios»: " +
    "escribir ahí el de la jefatura y el de la subrogancia (los nombres de personas no van en el código). " +
    "Volver a correr esta rutina cambia las claves y obliga a escribir la nueva en los celulares: no toca el nombre.");
}
