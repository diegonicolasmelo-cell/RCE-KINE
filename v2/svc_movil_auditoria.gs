/**
 * svc_movil_auditoria.gs — 🛡️ Auditoría en Kaptus (PRD_AUDITORIA_EN_KAPTUS.md, 9-dic-2026).
 *
 * Solo LEE. Junta lo que hoy pasa en silencio y lo devuelve listo para mostrar en el celular de un administrador:
 *   · lo del celular que NO llegó al RCE (rechazado o vencido en la espera) y lo que todavía espera;
 *   · los rechazos por VÍNCULO cama ↔ paciente (otro paciente, egresado, antes del ingreso);
 *   · las desvinculaciones / reconexiones de VM que SÍ llegaron (para comprobar que se ven);
 *   · claves mal escritas, cambios de Coordinación, limpiezas y llaves;
 *   · el registro completo de los últimos 7 días (celular + RCE).
 *
 * 🔴 El candado vive aquí: la llave de la unidad la tienen todos los celulares, así que se exige además el PASE del
 * login y que la fila del usuario diga «admin» = SÍ en ESE momento (quitarla corta el acceso al instante).
 * 🔴 Privacidad: nunca sale el contenido clínico ni un RUT; solo cama, tipo, hora, motivo y quién registró.
 */

var mau_DIAS = 7;
/** Filas que se leen desde el final de cada hoja (lo nuevo está abajo): alcanza de sobra para 7 días. */
var mau_MAX_FILAS = 6000;
/** Rechazos que significan «el registro no coincide con el paciente de la cama». */
var mau_MOTIVOS_VINCULO = { PACIENTE_YA_NO_ESTA: 1, CAMA_VACIA: 1, ANTES_DEL_INGRESO: 1, CAMA_INVALIDA: 1 };
var mau_EVENTOS_VM = { DESVINCULACION: 1, RECONEXION: 1 };

// ---------------------------------------------------------------------------
// Candado
// ---------------------------------------------------------------------------

/** El correo del administrador dueño del pase, o null. Vuelve a mirar «admin» en la hoja en cada llamada. */
function mau_sesion(pase) {
  if (!pase || String(pase).length < 20) return null;
  var v = null;
  try { v = JSON.parse(PropertiesService.getScriptProperties().getProperty(pau_clavePase(pase)) || "null"); } catch (e) { v = null; }
  if (!v || !(v.v > Date.now())) return null;
  var u = mov_filaUsuario(v.c);
  if (!u || !u.admin) return null;
  return { correo: u.correo, nombre: u.nombre };
}

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------

/** Texto ISO (o «yyyy-MM-dd HH:mm:ss») de una celda que puede venir como Date. */
function mau_ts_(x) {
  if (x instanceof Date) return x.toISOString();
  return String(x === undefined || x === null ? "" : x).trim();
}

/** Momento comparable (ms) de una marca de tiempo: ISO con zona, o local «yyyy-MM-dd HH:mm(:ss)». */
function mau_ms_(t) {
  var s = String(t || "");
  if (!s) return NaN;
  if (/[zZ]$|[+-]\d\d:?\d\d$/.test(s)) return Date.parse(s);
  return Date.parse(s.replace(" ", "T"));
}

/** Las últimas filas de una hoja como objetos por encabezado (lo nuevo al final). */
function mau_ultimas_(nombre, max) {
  var h = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombre);
  if (!h) return [];
  var ultima = h.getLastRow();
  if (ultima < 2) return [];
  var nCol = h.getLastColumn ? h.getLastColumn() : h.getDataRange().getValues()[0].length;
  var cab = h.getRange(1, 1, 1, nCol).getValues()[0].map(function (c) { return String(c).trim(); });
  var desde = Math.max(2, ultima - (max || mau_MAX_FILAS) + 1);
  var datos = h.getRange(desde, 1, ultima - desde + 1, nCol).getValues();
  return datos.map(function (f) { var o = {}; cab.forEach(function (c, i) { if (c) o[c] = f[i]; }); return o; });
}

/** Rechazos con su cama, tipo y hora (se llama al anotar `rce_rechazo`). Nada clínico: solo lo que ubica el dato. */
function mau_conContexto_(rech, items) {
  var porId = {};
  (items || []).forEach(function (it) { if (it && it.id) porId[String(it.id)] = it; });
  return (rech || []).map(function (r) { return mau_resumenItem_(porId[String(r && r.id)], r && r.id, r && r.motivo); });
}

/** Lo mínimo para ubicar un registro del celular. */
function mau_resumenItem_(it, id, motivo) {
  it = it || {};
  var o = { id: String(id || it.id || ""), cama: String(it.cama === undefined ? "" : it.cama), tipo: String(it.tipo || ""),
    evento: String(it.evento || ""), hora: String(it.horaToma || ""), firma: String(it.firma || "") };
  if (motivo) o.motivo = String(motivo);
  if (it.relleno) o.relleno = true;   // 9-dic-2026: reenvío de lo guardado (no es de hoy)
  return o;
}

/** Lista JSON que viene dentro del detalle de la auditoría del celular (puede venir truncada). */
function mau_listaDe_(texto) {
  var s = String(texto || "");
  var i = s.indexOf("[");
  if (i < 0) return [];
  try { var v = JSON.parse(s.slice(i)); return Array.isArray(v) ? v : []; } catch (e) { return null; }
}

/** Resumen corto y sin contenido clínico de una fila de auditoría del celular, para el registro. */
function mau_detalleCorto_(accion, detalle) {
  var s = String(detalle || "");
  if (accion === "rce_rechazo" || accion === "rce_perdido" || accion === "rce_sin_candado") {
    var l = mau_listaDe_(s);
    return l === null ? "(detalle demasiado largo)" : l.length + " registro" + (l.length === 1 ? "" : "s");
  }
  return s.slice(0, 160);
}

function mau_leer(pase) {
  var ses = mau_sesion(pase);
  if (!ses) return { ok: false, error: "NO_AUTORIZADO" };
  mov_registrarAuditoria(ses.correo, "auditoria_vista", "");

  var corte = Date.now() - mau_DIAS * 86400000;
  var noLlego = [], vinculo = [], enEspera = [], identidad = [], claves = [], cambios = [], vm = [], registro = [];

  // 1 · Auditoría del celular
  mau_ultimas_(mov_HOJAS.AUDITORIA).forEach(function (f) {
    var ts = mau_ts_(f.registradoEn !== undefined ? f.registradoEn : f[Object.keys(f)[0]]);
    var ms = mau_ms_(ts);
    if (!(ms >= corte)) return;
    var quien = String(f.usuario || f.rut || "");
    var accion = String(f.accion || "");
    var detalle = String(f.detalle || "");
    registro.push({ ts: ts, fuente: "celular", quien: quien, accion: accion, detalle: mau_detalleCorto_(accion, detalle) });
    if (accion === "rce_rechazo" || accion === "rce_perdido") {
      var lista = mau_listaDe_(detalle);
      if (lista === null) { noLlego.push({ ts: ts, motivo: accion === "rce_perdido" ? "VENCIDO" : "RECHAZADO", cama: "", tipo: "", evento: "", hora: "", firma: "", id: "", incompleto: true }); return; }
      lista.forEach(function (x) {
        var r = mau_resumenItem_(x, x && x.id, accion === "rce_perdido" ? "VENCIDO" : (x && x.motivo) || "RECHAZADO");
        r.ts = ts;
        (mau_MOTIVOS_VINCULO[r.motivo] ? vinculo : noLlego).push(r);
      });
    } else if (accion === "rechazo_identidad") {
      identidad.push({ ts: ts, quien: quien, campos: detalle.slice(0, 200) });
    } else if (accion === "login_fallido") {
      claves.push({ ts: ts, quien: quien });
    } else if (/^limpieza|^llaves|^referencia_purgada/.test(accion)) {
      cambios.push({ ts: ts, fuente: "celular", quien: quien, accion: accion, detalle: detalle.slice(0, 200) });
    }
  });

  // 2 · Lo que espera entrega al RCE
  mau_ultimas_(mov_HOJAS.PENDIENTES_RCE).forEach(function (f) {
    var it = null; try { it = JSON.parse(String(f.json || "null")); } catch (e) { it = null; }
    var r = mau_resumenItem_(it, f.id);
    r.creado = mau_ts_(f.creado);
    enEspera.push(r);
  });

  // 3 · Registro del RCE (PC): cambios de Coordinación y rechazos de guardado
  mau_ultimas_("AUDIT_LOG").forEach(function (f) {
    var ts = mau_ts_(f.TIMESTAMP);
    if (!(mau_ms_(ts) >= corte)) return;
    var accion = String(f.ACCION || "");
    var fila = { ts: ts, fuente: "rce", quien: String(f.FIRMA || f.USUARIO_EMAIL || ""), accion: accion,
      detalle: String(f.RESUMEN || "").slice(0, 160), entidad: String(f.ID_ENTIDAD || "") };
    registro.push(fila);
    if (/^COORD_/.test(accion)) cambios.push(fila);
  });

  // 4 · Desvinculaciones y reconexiones de VM que llegaron del celular (para comprobar que se ven en el RCE)
  mau_ultimas_("KAPTUS_EVENTOS", 3000).forEach(function (f) {
    var cod = String(f.CODIGO || "").toUpperCase();
    if (!mau_EVENTOS_VM[cod]) return;
    var rec = mau_ts_(f.RECIBIDO_EN);
    var fecha = mau_ts_(f.FECHA).slice(0, 10);
    if (!(mau_ms_(rec || fecha) >= corte)) return;
    vm.push({ cama: String(f.ID_CAMA || ""), episodio: String(f.PATIENT_ID || ""), codigo: cod, fecha: fecha,
      hora: String(f.HORA || ""), firma: String(f.FIRMA || ""), estado: String(f.ESTADO || ""), recibido: rec });
  });

  var nuevo = function (a, b) { return String(b.ts || b.creado || b.recibido || "").localeCompare(String(a.ts || a.creado || a.recibido || "")); };
  [noLlego, vinculo, enEspera, identidad, claves, cambios, vm, registro].forEach(function (l) { l.sort(nuevo); });
  return {
    ok: true, dias: mau_DIAS, generado: new Date().toISOString(),
    noLlego: noLlego, vinculo: vinculo, enEspera: enEspera, identidad: identidad, claves: claves,
    cambios: cambios, vm: vm, registro: registro.slice(0, 1500)
  };
}
