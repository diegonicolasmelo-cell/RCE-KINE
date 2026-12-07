/**
 * svc_pulse.gs — La puerta de Pulse (etapa 1 de la fusión RCE-KINE + UPC-Pulse).
 *
 * Contrato: docs/PRD_ETAPA1_PULSE_LECTURA.md (§5 y §6) y, del PRD padre, P02
 * (puerta propia), R9 (cortes de turno desde CONFIG) y R13 (PIN reforzado).
 * Lo que el cliente necesita saber está en docs/CONTRATO_PUERTA_PULSE.md.
 *
 * Qué hace, y nada más:
 *   · login       — FIRMA + PIN → sesión que vence en el próximo corte de turno.
 *   · definirPin  — siempre exige el PIN actual. El primero (o tras un olvido)
 *                   es un TEMPORAL que entrega coordinación en persona; con él
 *                   el login no da sesión hasta que se cambie aquí.
 *   · lectura     — las camas de la unidad con la LISTA PERMITIDA de campos,
 *                   la hoja de cada cama (HOJA_*: valores de la evolución del
 *                   turno vigente o, si no hay, de la última del MISMO episodio;
 *                   §5.1 del PRD) y las camas que el tablero del turno vigente
 *                   le asigna a la firma de la sesión. Nada escribe datos
 *                   clínicos. Ni texto libre, ni categorías, ni el diagnóstico.
 *
 * Candados:
 *   · CONFIG.PULSE_ACTIVO (nace FALSE). Apagado, la puerta solo dice
 *     «PUERTA_CERRADA» y el resto de RCE-KINE sigue exactamente como hoy: el
 *     doGet que sirve la app no se tocó.
 *   · Token de app en las propiedades del script (PULSE_APP_TOKEN) y pimienta
 *     del PIN también ahí (PULSE_PIN_PEPPER). Nunca en una hoja ni en el código.
 *     Sin cualquiera de las dos, la puerta tampoco abre.
 *   · La respuesta de lectura pasa por una lista permitida: si aparece UN campo
 *     fuera de ella, se rechaza la respuesta ENTERA. Un RUT colado en un texto
 *     de una cama vacía solo ese campo y marca la cama (REVISAR_EN_RCE).
 *   · Cada intento de entrada y cada lectura quedan en AUDIT_LOG (auditar).
 *   · Se lee fresco en cada lectura: nada de datos clínicos en caché.
 *
 * Ley 19.628: nombre y RUT del paciente nunca salen por esta puerta.
 */

var _PULSE_MAX_FALLOS = 5;          // R13 (c): propuesta de Claude aceptada en el PRD
var _PULSE_BLOQUEO_MIN = 15;
var _PULSE_ITER_HUELLA = 1000;      // las mismas iteraciones que hashPin de Pulse
var _PULSE_SESIONES_POR_FIRMA = 3;  // teléfono + tablet + uno de recambio
/**
 * La hoja de cada cama (PRD etapa 1, §5.2 y §5.3; mockup v8, 9-nov-2026): de
 * qué columna de EVOLUCIONES sale cada campo HOJA_*. Lista CERRADA y solo
 * valores: ni texto libre, ni categorías (FC, S5Q, DVA, escalón y meta de PAM
 * no bajan, R15), ni el diagnóstico (R12). Las 7 filas sin número las pinta el
 * teléfono como «—» «no en RCE»; el servidor no manda nada para ellas.
 */
var _PULSE_HOJA_DIRECTAS = {
  HOJA_SAS: 'SED_SAS',
  HOJA_SOPORTE: 'VENT_SOPORTE', HOJA_MODO: 'VENT_MODO',
  HOJA_SOPORTE_FINAL: 'VENT_SOPORTE_FINAL', HOJA_MODO_FINAL: 'VENT_MODO_FINAL',
  HOJA_VT: 'VENT_VT', HOJA_TI: 'VENT_TI', HOJA_FLUJO: 'VENT_FLUJO', HOJA_FR: 'VENT_FR',
  HOJA_PEEP: 'VENT_PEEP', HOJA_EPAP: 'VENT_EPAP', HOJA_PS: 'VENT_PS', HOJA_PINSP: 'VENT_PINSP',
  HOJA_IPAP: 'VENT_IPAP', HOJA_IPAP_MAX: 'VENT_IPAP_MAX', HOJA_PMAX: 'VENT_PMAX',
  HOJA_PMEDIA: 'VENT_PMEDIA', HOJA_PPL: 'VENT_PPL', HOJA_DP: 'CALC_DP', HOJA_CESR: 'CALC_CESR',
  HOJA_AUTOPEEP: 'VENT_AUTOPEEP', HOJA_IE: 'CALC_IE', HOJA_TOBIN: 'CALC_TOBIN',
  HOJA_VOL_MIN: 'CALC_VOL_MIN', HOJA_LITROS: 'VENT_LITROS', HOJA_TEMP: 'VENT_TEMP',
  HOJA_FIO2: 'VENT_FIO2', HOJA_SPO2: 'VENT_SPO2', HOJA_PIC: 'HEMO_PIC', HOJA_PPC: 'HEMO_PPC',
};
/** Glasgow: solo números, sin la «T» del intubado (R15). */
var _PULSE_HOJA_GCS = { HOJA_GCS_TOT: 'SED_GCS_TOT', HOJA_GCS_O: 'SED_GCS_O', HOJA_GCS_V: 'SED_GCS_V', HOJA_GCS_M: 'SED_GCS_M' };
/**
 * Catálogo cerrado de sedantes: los botones `data-f` de `#sedFarmacos` en
 * v2/index.html (_sedFarmLista). HOJA_SED_FARMACOS es el único texto no numérico
 * que baja de EVOLUCIONES: un nombre fuera de esta lista se descarta. Si el
 * index suma un fármaco, se suma aquí (pulse_lectura.js lo compara con el index).
 */
var _PULSE_SED_CATALOGO = ['Fentanyl', 'Propofol', 'Midazolam', 'Ketamina', 'Precedex'];
/** Campos de la hoja que no son copia directa de una columna. */
var _PULSE_HOJA_OTROS = ['HOJA_ESTADO', 'HOJA_TURNO_KEY', 'HOJA_TIMESTAMP', 'HOJA_FIRMA', 'HOJA_VIA_AEREA',
  'HOJA_SED_FARMACOS', 'HOJA_CON_DVA'];
var PULSE_CAMPOS_HOJA = _PULSE_HOJA_OTROS.concat(Object.keys(_PULSE_HOJA_GCS), Object.keys(_PULSE_HOJA_DIRECTAS));
/** Las columnas de EVOLUCIONES que se bajan: identidad para elegir la fila + las de la hoja. Nada más. */
var _PULSE_EVO_COLS = (function () {
  const c = ['ID_CAMA', 'PATIENT_ID', 'TURNO_KEY', 'TIMESTAMP', 'PLAN_FIRMA_KINE', 'VENT_VIA_AEREA',
    'VENT_VIA_AEREA_FINAL', 'SED_FARMACOS', 'HEMO_DVA'];
  Object.keys(_PULSE_HOJA_GCS).forEach(function (k) { c.push(_PULSE_HOJA_GCS[k]); });
  Object.keys(_PULSE_HOJA_DIRECTAS).forEach(function (k) { c.push(_PULSE_HOJA_DIRECTAS[k]); });
  return c;
})();

/** Campos por cama que pueden bajar al teléfono. NADA fuera de aquí. Sin DIAGNOSTICO (R12). */
var PULSE_CAMPOS_CAMA = ['CAMA', 'OCUPADA', 'PATIENT_ID', 'EDAD', 'SEXO',
  'DIAS_ESTADIA', 'AISLAMIENTO', 'AISL_MICRO', 'VIA_AEREA', 'SOPORTE', 'MODO',
  'TOT_CM_LABIO', 'DIAS_VM', 'REVISAR_EN_RCE'].concat(PULSE_CAMPOS_HOJA);
/** Claves de primer nivel de la respuesta de lectura. */
var PULSE_CAMPOS_LECTURA = ['ok', 'leidoEn', 'turnoKey', 'firma', 'origen', 'camas', 'misCamas'];

// ─────────────────────────────────────────────────────────────────────────────
// ENTRADA HTTP
// ─────────────────────────────────────────────────────────────────────────────

/** doPost (webapp.gs) delega aquí. Siempre responde JSON. */
function pulsePuerta(e) {
  let cuerpo = null;
  try { cuerpo = JSON.parse((e && e.postData && e.postData.contents) || ''); } catch (x) { cuerpo = null; }
  return ContentService.createTextOutput(JSON.stringify(pulseAtender(cuerpo)))
    .setMimeType(ContentService.MimeType.JSON);
}

function pulseActivo() {
  return String(leerConfig('PULSE_ACTIVO', 'FALSE') || 'FALSE').trim().toUpperCase() === 'TRUE';
}

/** Despacho de la puerta. Devuelve el objeto (testeable sin ContentService). */
function pulseAtender(cuerpo) {
  if (typeof _memoReset === 'function') _memoReset();
  try {
    // Endpoint nativo de Kaptus en el MISMO proyecto y libro de RCE-KINE.
    // Su token y sus hojas están aislados; sin el canal no se altera Pulse.
    if (cuerpo && cuerpo.canal === 'kaptus-movil-v2') return KaptusNativo.procesarPost(cuerpo);
    // RCE by Kaptus: el servidor de Kaptus entra con SU llave, independiente de la puerta de Pulse.
    if (cuerpo && cuerpo.accion === 'desdeKaptus') return kaptusDesdeServidor(cuerpo);
    if (cuerpo && cuerpo.accion === 'historiasEntrega') return kaptusHistoriasEntrega(cuerpo);
    if (cuerpo && cuerpo.accion === 'inventarioEquipos') return kaptusInventarioEquipos(cuerpo);
    if (cuerpo && cuerpo.accion === 'ubicarEquipos') return kaptusUbicarEquipos(cuerpo);
    if (cuerpo && cuerpo.accion === 'fichaEquipo') return kaptusFichaEquipo(cuerpo);
    if (cuerpo && cuerpo.accion === 'altaEquipo') return kaptusAltaEquipo(cuerpo);
    if (cuerpo && cuerpo.accion === 'ingresoKaptus') return kaptusIngreso(cuerpo);
    if (cuerpo && cuerpo.accion === 'egresoKaptus') return kaptusEgreso(cuerpo);
    if (cuerpo && cuerpo.accion === 'misCamas') return kaptusMisCamas(cuerpo);
    if (cuerpo && cuerpo.accion === 'guardarHistoria') return kaptusGuardarHistoria(cuerpo);
    if (cuerpo && cuerpo.accion === 'correccionesEventos') return kaptusCorreccionesEventos(cuerpo);
    if (!pulseActivo()) return { ok: false, error: 'PUERTA_CERRADA' };
    const props = PropertiesService.getScriptProperties();
    const tokApp = props.getProperty('PULSE_APP_TOKEN');
    if (!tokApp || !props.getProperty('PULSE_PIN_PEPPER')) return { ok: false, error: 'PUERTA_CERRADA' };
    if (!cuerpo || typeof cuerpo !== 'object') return { ok: false, error: 'PETICION_INVALIDA' };
    if (String(cuerpo.token || '') !== tokApp) return { ok: false, error: 'TOKEN_INVALIDO' };
    switch (String(cuerpo.accion || '')) {
      case 'login':      return pulseLogin(cuerpo.usuario, cuerpo.pin);
      case 'definirPin': return pulseDefinirPin(cuerpo.usuario, cuerpo.pinActual, cuerpo.pinNuevo);
      case 'lectura':    return pulseLectura(cuerpo.sesion);
      // 📱 Enlace RCE Kaptus, etapa 2 (svc_kaptus.gs): el teléfono sube sus controles.
      case 'subirControles': return kaptusSubirControles(cuerpo);
      default:           return { ok: false, error: 'ACCION_DESCONOCIDA' };
    }
  } catch (x) {
    console.error('pulseAtender', x);
    return { ok: false, error: 'ERROR_INTERNO' };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// PIN (R13): huella, fallos y bloqueo — viven en KINESIOLOGOS, la pimienta no
// ─────────────────────────────────────────────────────────────────────────────

/** La MISMA huella que hashPin de Pulse: sal:pin:pimienta, SHA-256 iterado. */
function _pulseHuellaPin(pin, sal) {
  const pimienta = PropertiesService.getScriptProperties().getProperty('PULSE_PIN_PEPPER') || '';
  let dato = String(sal) + ':' + String(pin) + ':' + pimienta;
  for (let i = 0; i < _PULSE_ITER_HUELLA; i++) {
    dato = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, dato));
  }
  return dato;
}

function _pulseFirmaNorm(f) { return String(f || '').trim().toUpperCase(); }

/** Fila del kinesiólogo por FIRMA (sin distinguir mayúsculas), o null. */
function _pulseKine(firma) {
  const f = _pulseFirmaNorm(firma);
  if (!f) return null;
  const k = repoLeerTodos('KINESIOLOGOS').filter(function (x) { return _pulseFirmaNorm(x.FIRMA) === f; })[0];
  return k || null;
}

function _pulseKineActivo(k) {
  return !!k && !(k.ACTIVO === false || String(k.ACTIVO).trim().toUpperCase() === 'FALSE');
}

/** 'yyyy-MM-dd HH:mm' + n minutos (aritmética sobre el reloj de pared, como _msDeTS). */
function _pulseTsMas(ts, minutos) {
  const ms = _msDeTS(ts);
  if (ms === null) return '';
  return new Date(ms + minutos * 60000).toISOString().slice(0, 16).replace('T', ' ');
}

function _pulseAntesDe(tsA, tsB) {
  const a = _msDeTS(tsA), b = _msDeTS(tsB);
  return a !== null && b !== null && a < b;
}

/** Minutos de bloqueo que quedan, o 0. */
function _pulseBloqueoRestante(k) {
  const hasta = String((k && k.PIN_BLOQUEO_HASTA) || '');
  const ahora = _tsAhora();
  if (!hasta || !_pulseAntesDe(ahora, hasta)) return 0;
  return Math.max(1, Math.ceil((_msDeTS(hasta) - _msDeTS(ahora)) / 60000));
}

/** Suma un fallo; al quinto seguido bloquea 15 minutos y vuelve el contador a 0. */
function _pulseSumarFallo(k) {
  const n = (parseInt(k.PIN_FALLIDOS, 10) || 0) + 1;
  const bloquea = n >= _PULSE_MAX_FALLOS;
  repoActualizar('KINESIOLOGOS', 'FIRMA', k.FIRMA, {
    PIN_FALLIDOS: bloquea ? 0 : n,
    PIN_BLOQUEO_HASTA: bloquea ? _pulseTsMas(_tsAhora(), _PULSE_BLOQUEO_MIN) : String(k.PIN_BLOQUEO_HASTA || ''),
  });
  return bloquea;
}

function _pulseAuditar(firma, accion, resumen) {
  auditar({ email: 'pulse', firma: firma || '', accion: accion, entidad: 'PULSE',
    idEntidad: '', patientId: '', resumen: String(resumen || '').slice(0, 300) });
}

function _pulsePinValido(pin) {
  const s = String(pin == null ? '' : pin);
  return s.length >= 4 && s.length <= 12;
}

/** conLock devuelve err(...) si no consigue el candado: lo pasa al formato de la puerta. */
function _pulseConLock(fn) {
  const r = conLock(fn);
  if (r && r.ok === false && r.codigo === ERR.LOCK_TIMEOUT) return { ok: false, error: 'OCUPADO' };
  return r;
}

function pulseLogin(usuario, pin) {
  return _pulseConLock(function () {
    const k = _pulseKine(usuario);
    const firmaTxt = _pulseFirmaNorm(usuario).slice(0, 12);
    if (!k || !_pulseKineActivo(k)) {
      _pulseAuditar(firmaTxt, 'PULSE_LOGIN_FALLIDO', !k ? 'firma desconocida' : 'firma inactiva');
      return { ok: false, error: 'CREDENCIALES_INVALIDAS' };
    }
    const firma = _pulseFirmaNorm(k.FIRMA);
    const espera = _pulseBloqueoRestante(k);
    if (espera) {
      _pulseAuditar(firma, 'PULSE_LOGIN_BLOQUEADO', 'intento durante el bloqueo');
      return { ok: false, error: 'USUARIO_BLOQUEADO', minutos: espera };
    }
    if (!k.PIN_HUELLA || !k.PIN_SAL) {
      _pulseAuditar(firma, 'PULSE_LOGIN_FALLIDO', 'PIN no definido');
      return { ok: false, error: 'PIN_NO_DEFINIDO' };
    }
    if (_pulseHuellaPin(pin, k.PIN_SAL) !== String(k.PIN_HUELLA)) {
      const bloqueo = _pulseSumarFallo(k);
      _pulseAuditar(firma, 'PULSE_LOGIN_FALLIDO', bloqueo ? 'PIN incorrecto: bloqueado ' + _PULSE_BLOQUEO_MIN + ' min' : 'PIN incorrecto');
      return bloqueo ? { ok: false, error: 'USUARIO_BLOQUEADO', minutos: _PULSE_BLOQUEO_MIN }
                     : { ok: false, error: 'CREDENCIALES_INVALIDAS' };
    }
    repoActualizar('KINESIOLOGOS', 'FIRMA', k.FIRMA, { PIN_FALLIDOS: 0, PIN_BLOQUEO_HASTA: '' });
    if (esVerdadero(k.PIN_TEMPORAL)) {
      _pulseAuditar(firma, 'PULSE_LOGIN_TEMPORAL', 'PIN temporal correcto: debe cambiarlo');
      return { ok: false, error: 'PIN_DEBE_CAMBIARSE' };
    }
    const s = _pulseAbrirSesion(firma);
    _pulseAuditar(firma, 'PULSE_LOGIN', 'sesión hasta ' + s.vence);
    return { ok: true, sesion: s.token, firma: firma, vence: s.vence, turnoKey: s.turnoKey };
  });
}

function pulseDefinirPin(usuario, pinActual, pinNuevo) {
  if (!_pulsePinValido(pinNuevo)) return { ok: false, error: 'PIN_INVALIDO' };
  return _pulseConLock(function () {
    const k = _pulseKine(usuario);
    const firmaTxt = _pulseFirmaNorm(usuario).slice(0, 12);
    if (!k || !_pulseKineActivo(k)) {
      _pulseAuditar(firmaTxt, 'PULSE_PIN_FALLIDO', !k ? 'firma desconocida' : 'firma inactiva');
      return { ok: false, error: 'CREDENCIALES_INVALIDAS' };
    }
    const firma = _pulseFirmaNorm(k.FIRMA);
    const espera = _pulseBloqueoRestante(k);
    if (espera) {
      _pulseAuditar(firma, 'PULSE_PIN_BLOQUEADO', 'cambio de PIN durante el bloqueo');
      return { ok: false, error: 'USUARIO_BLOQUEADO', minutos: espera };
    }
    // Sin PIN no se fija el primero: coordinación restablece y entrega un
    // temporal en persona (Manuel, 9-nov-2026). Así nadie «reclama» una firma.
    if (!k.PIN_HUELLA || !k.PIN_SAL) {
      _pulseAuditar(firma, 'PULSE_PIN_FALLIDO', 'sin PIN: falta el temporal de coordinación');
      return { ok: false, error: 'PIN_NO_DEFINIDO' };
    }
    // Cambiarlo exige el actual (o el temporal), y uno errado cuenta como
    // fallo (si no, definirPin sería una puerta trasera para probar PIN).
    if (_pulseHuellaPin(pinActual, k.PIN_SAL) !== String(k.PIN_HUELLA)) {
      const bloqueo = _pulseSumarFallo(k);
      _pulseAuditar(firma, 'PULSE_PIN_FALLIDO', bloqueo ? 'PIN actual incorrecto: bloqueado' : 'PIN actual incorrecto');
      return bloqueo ? { ok: false, error: 'USUARIO_BLOQUEADO', minutos: _PULSE_BLOQUEO_MIN }
                     : { ok: false, error: 'PIN_ACTUAL_INCORRECTO' };
    }
    const eraTemporal = esVerdadero(k.PIN_TEMPORAL);
    if (String(pinNuevo) === String(pinActual)) return { ok: false, error: 'PIN_INVALIDO' };
    const sal = Utilities.getUuid().replace(/-/g, '');
    repoActualizar('KINESIOLOGOS', 'FIRMA', k.FIRMA, {
      PIN_SAL: sal, PIN_HUELLA: _pulseHuellaPin(pinNuevo, sal), PIN_FALLIDOS: 0, PIN_BLOQUEO_HASTA: '',
      PIN_TEMPORAL: false,
    });
    _pulseCerrarSesionesDe(firma);   // un PIN nuevo invalida las sesiones abiertas con el viejo
    _pulseAuditar(firma, 'PULSE_PIN_DEFINIDO', eraTemporal ? 'reemplazó el PIN temporal' : 'cambio de PIN');
    return { ok: true };
  });
}

/** PIN temporal de 6 dígitos (mismo patrón que coordSembrarClaves: se muestra
    UNA vez, se entrega en persona y solo queda su huella). */
function _pulsePinTemporal() {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    Utilities.getUuid() + '|' + Date.now() + '|' + Math.random());
  let s = '';
  for (let i = 0; s.length < 6; i++) s += String(((bytes[i % bytes.length] % 256) + 256) % 10);
  return s;
}

/**
 * Coordinación restablece el PIN de una firma (R13 d). Exige la sesión de
 * coordinación EN EL SERVIDOR, como toda COORD_*. Genera un PIN TEMPORAL, lo
 * devuelve una sola vez para entregarlo en persona y guarda solo su huella con
 * PIN_TEMPORAL=TRUE: con él el login no da sesión hasta cambiarlo en definirPin.
 */
function coordPinRestablecer(datos) {
  try {
    const g = coordExigirSesion(datos && datos.token);
    if (!g.ok) return g;
    const k = _pulseKine(datos && datos.firma);
    if (!k) return err('Esa firma no existe en KINESIOLOGOS.', ERR.VALIDACION);
    const firma = _pulseFirmaNorm(k.FIRMA);
    const temporal = _pulsePinTemporal();
    const sal = Utilities.getUuid().replace(/-/g, '');
    const r = conLock(function () {
      repoActualizar('KINESIOLOGOS', 'FIRMA', k.FIRMA, { PIN_SAL: sal, PIN_HUELLA: _pulseHuellaPin(temporal, sal),
        PIN_FALLIDOS: 0, PIN_BLOQUEO_HASTA: '', PIN_TEMPORAL: true });
      _pulseCerrarSesionesDe(firma);
      return ok({ firma: firma });
    });
    if (!r.ok) return r;
    auditar({ email: 'coordinacion', firma: g.firma, accion: 'COORD_PIN_RESTABLECER',
      entidad: 'PULSE', idEntidad: firma, patientId: '',
      resumen: g.firma + ' restableció el PIN de Pulse de ' + firma + ' (temporal entregado en persona)' });
    return ok({ firma: firma, accion: 'pin_restablecido', pinTemporal: temporal });
  } catch (e) { return err('coordPinRestablecer: ' + e.message, ERR.INTERNO, e); }
}

// ─────────────────────────────────────────────────────────────────────────────
// SESIÓN (R13 b): vence en el próximo corte de turno de CONFIG (R9)
// ─────────────────────────────────────────────────────────────────────────────

function _pulseSumarDia(f) {
  const d = new Date(String(f).slice(0, 10) + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Turno vigente y su fin, con la regla del servidor (turnoLogicoServidor y
 * _tsInicioTurno leen TURNO_DIA_INICIO / TURNO_NOCHE_INICIO de CONFIG).
 * @return {{turnoKey:string, vence:string}}
 */
function _pulseTurnoVigente() {
  const t = turnoLogicoServidor(hoyISO(), _horaAhora());
  const vence = t.turno === 'Dia' ? _tsInicioTurno(t.fecha, 'Noche') : _tsInicioTurno(_pulseSumarDia(t.fecha), 'Dia');
  return { turnoKey: t.turnoKey, vence: vence };
}

/** Huella del token de sesión: en las propiedades no queda el token usable. */
function _pulseHuellaToken(token) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'pulse-ses|' + String(token)));
}

function _pulseSesKey(firma) { return 'pulse_ses_' + _pulseFirmaNorm(firma); }

function _pulseLeerSesiones(firma) {
  const raw = PropertiesService.getScriptProperties().getProperty(_pulseSesKey(firma));
  if (!raw) return [];
  try { const a = JSON.parse(raw); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}

function _pulseAbrirSesion(firma) {
  const tv = _pulseTurnoVigente();
  const token = firma + '.' + Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const ahora = _tsAhora();
  const vivas = _pulseLeerSesiones(firma).filter(function (s) { return s && _pulseAntesDe(ahora, s.v); });
  vivas.push({ h: _pulseHuellaToken(token), v: tv.vence, k: tv.turnoKey });
  PropertiesService.getScriptProperties().setProperty(_pulseSesKey(firma),
    JSON.stringify(vivas.slice(-_PULSE_SESIONES_POR_FIRMA)));
  return { token: token, vence: tv.vence, turnoKey: tv.turnoKey };
}

function _pulseCerrarSesionesDe(firma) {
  PropertiesService.getScriptProperties().deleteProperty(_pulseSesKey(firma));
}

/** Resuelve un token a {firma, vence} o null (vencida, inventada o firma ya inactiva). */
function pulseSesion(token) {
  const t = String(token || '');
  const firma = t.split('.')[0];
  if (!firma || t.indexOf('.') === -1) return null;
  const h = _pulseHuellaToken(t), ahora = _tsAhora();
  const s = _pulseLeerSesiones(firma).filter(function (x) { return x && x.h === h; })[0];
  if (!s || !_pulseAntesDe(ahora, s.v)) return null;
  const k = _pulseKine(firma);
  if (!_pulseKineActivo(k)) return null;
  return { firma: _pulseFirmaNorm(firma), vence: s.v };
}

// ─────────────────────────────────────────────────────────────────────────────
// LECTURA (PRD etapa 1, §5): lista permitida, fresca, auditada
// ─────────────────────────────────────────────────────────────────────────────

/** La hoja vacía: todos los HOJA_* en '' y el estado que corresponda. */
function _pulseHojaVacia(estado) {
  const h = {};
  PULSE_CAMPOS_HOJA.forEach(function (k) { h[k] = ''; });
  h.HOJA_ESTADO = estado || '';
  return h;
}

/** Un valor de celda como primitivo: número tal cual, texto recortado, el resto ''. */
function _pulsePrim(v) {
  if (typeof v === 'number') return isFinite(v) ? v : '';
  if (v === null || v === undefined || typeof v === 'boolean' || typeof v === 'object') return '';
  return String(v).trim();
}

/** Glasgow sin letras: «1T» → 1; vacío o sin dígitos → ''. */
function _pulseSoloDigitos(v) {
  const s = String(v == null ? '' : v).replace(/[^0-9]/g, '');
  return s === '' ? '' : parseInt(s, 10);
}

/**
 * Qué evolución se muestra en la hoja de una cama (PRD §5.1). Pura: recibe las
 * filas ya bajadas. Devuelve {estado, evo}:
 *   · 'vigente'  — la fila de esta cama y este turno con el MISMO pid; si no hay
 *                  y hay UNA sin pid en este turno, se adopta (como
 *                  _ubicarFilaGuardado). Una fila de OTRO pid nunca.
 *   · 'anterior' — la más reciente del MISMO pid antes del turno vigente. Aquí
 *                  una fila sin pid NO se adopta: podría ser del anterior.
 *   · 'ambigua'  — dos filas candidatas del mismo turno: no se elige ninguna.
 *   · 'sin_evolucion' — el episodio no tiene ninguna.
 * Cama sin pid: solo puede adoptar una fila sin pid del turno vigente; con
 * nada que la amarre al episodio, no se busca hacia atrás.
 */
function _pulseElegirEvolucion(evos, idCama, pidCama, turnoKey) {
  const pid = String(pidCama || '').trim();
  const tk = String(turnoKey || '');
  const deCama = function (e) { return String(e.ID_CAMA).trim() === String(idCama); };
  const pidDe = function (e) { return String(e.PATIENT_ID || '').trim(); };
  const tkDe = function (e) { return String(e.TURNO_KEY || '').trim(); };
  const delTurno = evos.filter(function (e) { return tkDe(e) === tk && (pid ? pidDe(e) === pid : false); });
  if (delTurno.length > 1) return { estado: 'ambigua', evo: null };
  if (delTurno.length === 1) return { estado: 'vigente', evo: delTurno[0] };
  const sinPid = evos.filter(function (e) { return deCama(e) && tkDe(e) === tk && !pidDe(e); });
  if (sinPid.length > 1) return { estado: 'ambigua', evo: null };
  if (sinPid.length === 1) return { estado: 'vigente', evo: sinPid[0] };
  if (!pid) return { estado: 'sin_evolucion', evo: null };
  let mejorKey = '', mejores = [];
  evos.forEach(function (e) {
    if (pidDe(e) !== pid) return;
    const k = tkDe(e);
    if (!k || k >= tk) return;
    if (k > mejorKey) { mejorKey = k; mejores = [e]; } else if (k === mejorKey) mejores.push(e);
  });
  if (mejores.length > 1) return { estado: 'ambigua', evo: null };
  if (mejores.length === 1) return { estado: 'anterior', evo: mejores[0] };
  return { estado: 'sin_evolucion', evo: null };
}

/**
 * Los campos HOJA_* de una evolución elegida. Solo la lista cerrada, siempre
 * primitivos: la fila completa no sale de aquí. La firma solo si es una FIRMA
 * de KINESIOLOGOS (`firmas`, normalizadas); si no, vacía.
 */
function _pulseHojaDe(estado, e, firmas) {
  const h = _pulseHojaVacia(estado);
  if (!e) return h;
  h.HOJA_TURNO_KEY = _pulsePrim(e.TURNO_KEY);
  h.HOJA_TIMESTAMP = _pulsePrim(e.TIMESTAMP);
  const f = _pulseFirmaNorm(e.PLAN_FIRMA_KINE);
  h.HOJA_FIRMA = f && firmas[f] ? f : '';
  h.HOJA_VIA_AEREA = _pulsePrim(e.VENT_VIA_AEREA_FINAL) || _pulsePrim(e.VENT_VIA_AEREA);
  let farm = [];
  try { farm = JSON.parse(String(e.SED_FARMACOS || '[]')); } catch (x) { farm = []; }
  h.HOJA_SED_FARMACOS = (Array.isArray(farm) ? farm : [])
    .map(function (x) { return typeof x === 'string' ? x.trim() : ''; })
    .filter(function (x) { return _PULSE_SED_CATALOGO.indexOf(x) !== -1; }).join(' · ');
  // La presencia de DVA, no su dosis (la dosis es categoría: R15).
  const dva = String(e.HEMO_DVA || '').trim();
  h.HOJA_CON_DVA = dva === '' ? '' : /^DVA\b/i.test(dva);
  Object.keys(_PULSE_HOJA_GCS).forEach(function (k) { h[k] = _pulseSoloDigitos(e[_PULSE_HOJA_GCS[k]]); });
  Object.keys(_PULSE_HOJA_DIRECTAS).forEach(function (k) { h[k] = _pulsePrim(e[_PULSE_HOJA_DIRECTAS[k]]); });
  return h;
}

/** Una cama de obtenerTodasLasCamas → solo los campos permitidos (sin la hoja). */
function _pulseFilaCama(n, c) {
  const vacia = Object.assign({ CAMA: n, OCUPADA: false, PATIENT_ID: '', EDAD: '', SEXO: '',
    DIAS_ESTADIA: '', AISLAMIENTO: false, AISL_MICRO: '', VIA_AEREA: '', SOPORTE: '', MODO: '',
    TOT_CM_LABIO: '', DIAS_VM: '', REVISAR_EN_RCE: false }, _pulseHojaVacia(''));
  if (!c || c.OCUPADA !== true) return vacia;
  const via = String(c.VIA_AEREA || '');
  return Object.assign({
    CAMA: n, OCUPADA: true,
    PATIENT_ID: String(c.PATIENT_ID || ''),
    EDAD: c.EDAD === '' || c.EDAD == null ? '' : c.EDAD,
    SEXO: String(c.SEXO || ''),
    // Los mismos números que la tarjeta: obtenerTodasLasCamas ya los calculó
    // con diasEntre (estadía, calendario) y diasVMReloj (VM, bloques de 24 h).
    DIAS_ESTADIA: c.DIA_ESTADIA,
    AISLAMIENTO: esVerdadero(c.AISLAMIENTO),
    AISL_MICRO: esVerdadero(c.AISLAMIENTO) ? String(c.AISL_MICRO || '') : '',
    VIA_AEREA: via,
    SOPORTE: String(c.SOPORTE || ''),
    MODO: String(c.MODO || ''),
    TOT_CM_LABIO: via === 'TOT' ? String(c.TOT_CM_LABIO || '') : '',
    DIAS_VM: c.SOPORTE === 'VM' ? c.DIAS_VM : '',
    REVISAR_EN_RCE: false,
  }, _pulseHojaVacia(''));
}

/**
 * Un RUT colado en un TEXTO de una cama (Manuel, 9-nov-2026): se vacía SOLO
 * ese campo de esa cama, la cama lleva REVISAR_EN_RCE=true y queda auditado
 * (cama y campo, nunca el valor). El resto de la lectura sigue.
 * Devuelve la lista de «cama N · CAMPO» vaciados.
 */
function _pulseVaciarRutColado(fila) {
  const vaciados = [];
  Object.keys(fila).forEach(function (k) {
    if (typeof fila[k] === 'string' && _PULSE_RE_RUT.test(fila[k])) {
      fila[k] = '';
      fila.REVISAR_EN_RCE = true;
      vaciados.push('cama ' + fila.CAMA + ' · ' + k);
    }
  });
  return vaciados;
}

var _PULSE_RE_RUT = /(^|[^\d])\d{1,2}\.?\d{3}\.?\d{3}\s*-\s*[\dkK](?![\dA-Za-z])/;

/**
 * La lista permitida. Devuelve '' si la respuesta puede salir, o el motivo
 * del rechazo. Rechaza la respuesta ENTERA ante cualquier campo fuera de la
 * lista, cualquier valor que no sea primitivo o cualquier texto con forma de RUT.
 */
function pulseValidarLectura(resp) {
  if (!resp || typeof resp !== 'object') return 'respuesta vacía';
  const top = Object.keys(resp);
  for (let i = 0; i < top.length; i++) if (PULSE_CAMPOS_LECTURA.indexOf(top[i]) === -1) return 'campo no permitido: ' + top[i];
  if (!Array.isArray(resp.camas) || !Array.isArray(resp.misCamas)) return 'forma inválida';
  for (let i = 0; i < resp.misCamas.length; i++) {
    if (typeof resp.misCamas[i] !== 'number') return 'misCamas con un valor que no es número de cama';
  }
  for (let i = 0; i < resp.camas.length; i++) {
    const c = resp.camas[i];
    if (!c || typeof c !== 'object' || Array.isArray(c)) return 'cama inválida';
    const ks = Object.keys(c);
    for (let j = 0; j < ks.length; j++) {
      const k = ks[j], v = c[k];
      if (PULSE_CAMPOS_CAMA.indexOf(k) === -1) return 'campo no permitido en cama ' + c.CAMA + ': ' + k;
      if (v !== null && typeof v === 'object') return 'valor no primitivo en cama ' + c.CAMA + ': ' + k;
      if (typeof v === 'string' && _PULSE_RE_RUT.test(v)) return 'valor con forma de RUT en cama ' + c.CAMA + ': ' + k;
    }
  }
  return '';
}

function pulseLectura(token) {
  const s = pulseSesion(token);
  if (!s) return { ok: false, error: 'SESION_INVALIDA' };
  const r = obtenerTodasLasCamas();      // lectura fresca de CAMAS_ESTADO, sin caché
  if (!r || !r.ok) { _pulseAuditar(s.firma, 'PULSE_LECTURA_RECHAZADA', 'error al leer camas'); return { ok: false, error: 'ERROR_INTERNO' }; }
  const porId = {};
  (r.data || []).forEach(function (c) { porId[String(c.ID_CAMA)] = c; });
  const nCamas = parseInt(leerConfig('NUM_CAMAS', '18'), 10) || 18;
  const tv = _pulseTurnoVigente();
  // La hoja (PRD §5.1): EVOLUCIONES UNA vez por lectura, solo las columnas de
  // _PULSE_EVO_COLS (ningún texto libre se pide), fresca y sin caché. Las
  // firmas válidas, también una vez.
  const evos = repoLeerColumnas('EVOLUCIONES', _PULSE_EVO_COLS);
  const firmas = {};
  repoLeerTodos('KINESIOLOGOS').forEach(function (k) { const f = _pulseFirmaNorm(k.FIRMA); if (f) firmas[f] = true; });
  const camas = [];
  const vaciados = [];
  for (let n = 1; n <= nCamas; n++) {
    const fila = _pulseFilaCama(n, porId[String(n)]);
    if (fila.OCUPADA) {
      const el = _pulseElegirEvolucion(evos, n, fila.PATIENT_ID, tv.turnoKey);
      Object.assign(fila, _pulseHojaDe(el.estado, el.evo, firmas));
      if (el.estado === 'ambigua') fila.REVISAR_EN_RCE = true;
    }
    Array.prototype.push.apply(vaciados, _pulseVaciarRutColado(fila));
    camas.push(fila);
  }

  const misCamas = [];
  const asig = obtenerAsignacionTurno(tv.turnoKey);
  const assign = (asig && asig.ok && asig.data && asig.data.assign) || {};
  Object.keys(assign).forEach(function (cama) {
    const n = parseInt(cama, 10);
    if (_pulseFirmaNorm(assign[cama]) === s.firma && n >= 1 && n <= nCamas && String(n) === String(cama).trim()) misCamas.push(n);
  });
  misCamas.sort(function (a, b) { return a - b; });

  const resp = { ok: true, leidoEn: _tsAhora(), turnoKey: tv.turnoKey, firma: s.firma, origen: 'RCE',
    camas: camas, misCamas: misCamas };
  const motivo = pulseValidarLectura(resp);
  if (motivo) {
    _pulseAuditar(s.firma, 'PULSE_LECTURA_RECHAZADA', motivo);
    return { ok: false, error: 'LECTURA_RECHAZADA' };
  }
  vaciados.forEach(function (v) {
    _pulseAuditar(s.firma, 'PULSE_LECTURA_CAMPO_VACIADO', v + ': texto con forma de RUT, revisar en RCE-KINE');
  });
  _pulseAuditar(s.firma, 'PULSE_LECTURA', camas.filter(function (c) { return c.OCUPADA; }).length + ' camas ocupadas · turno ' + tv.turnoKey);
  return resp;
}
