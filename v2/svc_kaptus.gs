/**
 * svc_kaptus.gs — Enlace «RCE Kaptus», etapa 2: el teléfono sube sus controles.
 *
 * Kaptus captura al pie de cama (un control por hora, más o menos) y el RCE es
 * la estación: visualiza (la sábana) y escribe la evolución oficial. Esta
 * etapa solo RECIBE y GUARDA los controles en KAPTUS_CONTROLES:
 *   · no cuentan para ninguna cifra (REM, estadística, indicadores siguen
 *     saliendo de EVOLUCIONES);
 *   · no tocan la cama ni la evolución: el colega decide en el PC qué trae
 *     al formulario, y nada vale hasta que aprieta Guardar.
 *
 * Entra por la misma puerta de Manuel (svc_pulse.gs, doPost): mismo token de
 * app, misma sesión por PIN. Contrato: docs del repo de Kaptus.
 *
 * Reglas (las decidió Diego o salieron de la revisión del PRD de fusión):
 *   1. El ID lo pone el teléfono y subir dos veces el mismo control lo
 *      REEMPLAZA (la cola sin señal reintenta). Solo su autor puede reemplazarlo.
 *   2. El turno lo calcula el RCE desde la HORA DE TOMA, con los cortes de
 *      CONFIG, nunca desde la hora de llegada.
 *   3. Una sesión vencida en el corte de turno sigue sirviendo una hora más
 *      (gracia de Diego, 17-nov), solo para controles tomados ANTES del corte.
 *   4. Los datos viajan con los nombres de columna de EVOLUCIONES y solo los
 *      de la lista KAPTUS_CAMPOS: así la sábana y el formulario los leen con
 *      las mismas reglas que una evolución. Lo que no está en la lista se
 *      descarta. Un texto con forma de RUT se vacía.
 *   5. Si el episodio del control no es el que ocupa la cama ahora, el control
 *      se guarda igual pero con ESTADO 'revisar' (traslado no registrado,
 *      lectura vieja): no se pierde y no se le pega a otro paciente.
 */

var KAPTUS_GRACIA_MIN = 60;
var KAPTUS_MAX_POR_ENVIO = 60;

/** Lista cerrada de datos que puede traer un control (nombres de EVOLUCIONES,
    más KAP_* para lo que el RCE no guarda como valor: FC y presión arterial). */
var KAPTUS_CAMPOS = [
  // vía aérea y soporte
  'VENT_VIA_AEREA', 'VENT_SOPORTE', 'VENT_MODO',
  // parámetros
  'VENT_VT', 'VENT_FLUJO', 'VENT_TI', 'VENT_FR', 'VENT_PEEP', 'VENT_EPAP', 'VENT_PS', 'VENT_IPAP',
  'VENT_PMAX', 'VENT_PMEDIA', 'VENT_PPL', 'VENT_AUTOPEEP', 'VENT_FIO2', 'VENT_SPO2', 'VENT_LITROS', 'VENT_TEMP',
  'CALC_ML_KG', 'CALC_DP', 'CALC_CESR', 'CALC_IE', 'CALC_TOBIN', 'CALC_VOL_MIN',
  // conciencia y hemodinamia
  'SED_GCS_TOT', 'SED_GCS_O', 'SED_GCS_V', 'SED_GCS_M', 'SED_SAS', 'SED_TIPO', 'SED_FARMACOS', 'HEMO_DVA', 'HEMO_NUM_DVA',
  'KAP_FC', 'KAP_PAS', 'KAP_PAD', 'KAP_PAM', 'KAP_PIC', 'KAP_ETCO2',
  // 25-nov-2026: las bombas con su dosis y el nivel de DVA (semáforo del celular).
  'KAP_DVA_DETALLE', 'KAP_DVA_NIVEL', 'KAP_SED_DETALLE',
  // 9-dic-2026 (Diego): el resto de las bombas con su dosis (amiodarona, nitroglicerina, BNM).
  'KAP_OTRAS_DETALLE',
  // 30-nov-2026: sin sedantes, el estado de conciencia (vigil, somnoliento, estuporoso, coma).
  'KAP_VIGILIA',
  // 30-nov-2026: el tubo y la cánula que tiene el celular (N°, cm, calibre y tipo), corregibles en el PC.
  'KAP_TOT_N', 'KAP_TOT_CM', 'KAP_TQT_N', 'KAP_TQT_TIPO',
  // kinesiología
  'RESP_SECR_REOL', 'RESP_SECR_CAR', 'RESP_SECR_QTY', 'KTM_NIVEL_KTR',
  // 28-nov-2026 (Diego: «que los datos que guardo sean los que realmente viajan»): lo que el celular anotaba
  // y no llegaba. DVE, manejo de secreciones (tos, flujo pico, deglución), asincronía, IPAP máx. y la nota.
  'KAP_DVE', 'KAP_DVE_ALT', 'KAP_TOS', 'KAP_PFT', 'KAP_DEGLUCION', 'KAP_POCL', 'KAP_TEST_AZUL', 'KAP_ASINCRONICO', 'VENT_IPAP_MAX', 'KAP_OBS',
];

/** Eventos que puede anotar el teléfono (solo se muestran en la sábana: el
    registro oficial del evento sigue siendo el de la evolución). */
var KAPTUS_EVENTOS = {
  INTUBACION: 'Intubación', EXTUBACION: 'Extubación programada', REINTUBACION: 'Reintubación',
  AUTOEXTUBACION: 'Autoextubación', PVE: 'Inicio de PVE', TQT: 'Traqueostomía', DECANULACION: 'Decanulación',
  // Automáticos al guardar el control en Kaptus (23-nov-2026): sedantes o BNM que se apagan.
  SUSPENSION_SEDACION: 'Suspensión de sedación', FIN_BNM: 'Suspensión de bloqueo neuromuscular', SUSPENSION_DVA: 'Suspensión de DVA',
  // Coordinación anula un evento del celular (25-nov-2026): marca, no se muestra.
  ANULACION: 'Evento anulado',
  // Coordinación corrige la hora de un evento, en el celular o en el RCE (26-nov-2026): marca, no se muestra.
  CORRECCION: 'Hora corregida',
  PRONO: 'Inicio de ciclo de prono', SUPINO: 'Supinación', KTM: 'Terapia física (KTM)', AET: 'Adecuación del esfuerzo terapéutico', IMT: 'Entrenamiento muscular inspiratorio (IMT)', EDUCACION: 'Educación a la familia',
  // RCE by Kaptus (22-nov-2026): el resto de la primera tanda del PRD de eventos oficiales.
  EXTUBACION_ACCIDENTAL: 'Extubación accidental', FALLA_POST_EXTUB: 'Falla post extubación',
  PVE_FIN: 'Fin de PVE', PVE_NO_REALIZADA: 'PVE no realizada', PVE_SIN_EXTUBAR: 'PVE superada sin extubar',
  DESVINCULACION: 'Desvinculación', RECONEXION: 'Reconexión', CAMBIO_TUBO: 'Cambio de tubo',
  CAMBIO_CANULA: 'Cambio de cánula', AJUSTE_TUBO: 'Ajuste de fijación del tubo', CULTIVO: 'Toma de cultivo',
  IMAGEN: 'Traslado a imagenología', ASISTENCIA: 'Asistencia en procedimiento', EVALUACION: 'Evaluación',
  TRASLADO: 'Traslado de cama', EQUIPOS: 'Cambio de equipos', FILTRO: 'Cambio de filtro', RONDA: 'Ronda de equipos',
  // Evento escrito a mano en el teléfono (22-nov-2026): en la sábana se ve su texto, no «Nota».
  NOTA: 'Nota',
  // 30-nov-2026 (Diego): lo anotado al recibir en el celular llega al RCE como anotación del turno.
  NOTA_ENTREGA: 'Anotado al recibir',
  // 30-nov-2026: metas del paciente fijadas con el engranaje del celular (no es hecho clínico).
  METAS: 'Metas del paciente',
  // 1-dic-2026 (Diego): pauta 22 de supervisión de la aspiración. Es evaluación de personas: no sale en la sábana ni en la
  // evolución; solo la ve Coordinación (documento del mes).
  SUPERVISION_SUCCION: 'Supervisión de aspiración (pauta 22)',
  // Pauta de cotejo APK firmada en el celular (28-nov-2026, Diego: «el APK en ambos»): la sábana la nombra
  // y la hoja APK del historial sale con las marcas puestas. No es un evento clínico ni cuenta para cifras.
  APK: 'APK',
  // 2-dic-2026 (Diego: «que cualquier colega dé el alta desde el celular, pero que el RCE archive igual»): el egreso del
  // celular. No se guarda como evento: el RCE da el alta oficial de ese episodio (archiva, libera y limpia la cama).
  EGRESO: 'Egreso',
};

// _KAPTUS_DEST_MOTIVO (destino del celular → motivo del RCE) está definido más abajo, junto a kaptusEgreso.

var _KAPTUS_RE_TS = /^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/;
var _KAPTUS_RE_ID = /^[A-Za-z0-9_-]{6,64}$/;

/**
 * Sesión del teléfono con la gracia del corte: como pulseSesion, pero una
 * sesión vencida hace menos de KAPTUS_GRACIA_MIN sigue sirviendo para subir
 * controles tomados antes de que venciera.
 * @return {{firma:string, vence:string}|null}
 */
function _kaptusSesion(token) {
  const t = String(token || '');
  const firma = t.split('.')[0];
  if (!firma || t.indexOf('.') === -1) return null;
  const h = _pulseHuellaToken(t), ahora = _tsAhora();
  const s = _pulseLeerSesiones(firma).filter(function (x) { return x && x.h === h; })[0];
  if (!s || !_pulseAntesDe(ahora, _pulseTsMas(s.v, KAPTUS_GRACIA_MIN))) return null;
  if (!_pulseKineActivo(_pulseKine(firma))) return null;
  return { firma: _pulseFirmaNorm(firma), vence: s.v };
}

/** Solo los campos de la lista, solo valores simples, nunca un RUT. */
/**
 * Rangos posibles (24-nov-2026, Diego: «una colega anotó el volumen corriente en la frecuencia…
 * Vt 26»). Kaptus ya no deja guardar un valor así; esto es la segunda red, para un celular con una
 * versión vieja: un valor imposible no entra a la sábana (el resto del control sí).
 */
var _KAPTUS_RANGOS = {
  VENT_VT: [80, 2000], VENT_FR: [0, 70], VENT_PEEP: [0, 30], VENT_PS: [0, 60], VENT_IPAP: [0, 60], VENT_EPAP: [0, 30],
  VENT_PMAX: [0, 80], VENT_PMEDIA: [0, 50], VENT_PPL: [0, 60], VENT_AUTOPEEP: [0, 30], VENT_FIO2: [21, 100],
  VENT_SPO2: [50, 100], VENT_FLUJO: [0, 80], VENT_LITROS: [0, 80], VENT_TEMP: [30, 40], VENT_TI: [0.2, 5],
  KAP_FC: [20, 250], KAP_PAS: [40, 300], KAP_PAD: [15, 200], KAP_PAM: [20, 250], SED_SAS: [1, 7]
};
function _kaptusLimpiarDatos(datos) {
  const out = {};
  if (!datos || typeof datos !== 'object') return out;
  KAPTUS_CAMPOS.forEach(function (k) {
    const v = datos[k];
    if (v === null || v === undefined || v === '') return;
    if (typeof v === 'number' && isFinite(v)) {
      const r = _KAPTUS_RANGOS[k];
      if (r && (v < r[0] || v > r[1])) return;   // imposible: casi siempre la casilla equivocada
      out[k] = v; return;
    }
    if (typeof v === 'boolean') { out[k] = v; return; }
    if (typeof v === 'string') {
      const s = v.trim().slice(0, /_DETALLE$/.test(k) ? 200 : k === 'KAP_OBS' ? 300 : 80);
      if (s && !_PULSE_RE_RUT.test(s)) out[k] = s;
    }
  });
  return out;
}

function _kaptusLimpiarEventos(evs) {
  if (!Array.isArray(evs)) return [];
  return evs.slice(0, 10).map(function (e) {
    const tipo = String((e && e.tipo) || '').toUpperCase();
    if (!KAPTUS_EVENTOS[tipo]) return null;
    const hora = String((e && e.hora) || '');
    return { tipo: tipo, hora: /^([01]\d|2[0-3]):[0-5]\d$/.test(hora) ? hora : '' };
  }).filter(Boolean);
}

/**
 * accion 'subirControles' de la puerta (svc_pulse.gs → pulseAtender).
 * cuerpo: { sesion, controles: [{ id, cama, patientId, horaToma:'yyyy-MM-dd HH:mm',
 *           datos:{…KAPTUS_CAMPOS}, eventos:[{tipo, hora}] }] }
 * Responde { ok, recibidos:[id], rechazados:[{id, motivo}] }: el teléfono
 * borra de su cola los recibidos y deja los rechazados a la vista.
 */
function kaptusSubirControles(cuerpo) {
  const lista = (cuerpo && cuerpo.controles) || [];
  const primera = Array.isArray(lista) && lista[0] ? String(lista[0].horaToma || '') : '';
  const ses = _kaptusSesion(cuerpo && cuerpo.sesion);
  if (!ses) return { ok: false, error: 'SESION_VENCIDA' };
  if (!Array.isArray(lista) || !lista.length) return { ok: false, error: 'PETICION_INVALIDA' };
  if (lista.length > KAPTUS_MAX_POR_ENVIO) return { ok: false, error: 'DEMASIADOS' };

  const ahora = _tsAhora();
  const vencida = !_pulseAntesDe(ahora, ses.vence);
  const nCamas = parseInt(leerConfig('NUM_CAMAS', '18'), 10) || 18;
  const recibidos = [], rechazados = [];
  const r = _pulseConLock(function () {
    lista.forEach(function (c) {
      const id = String((c && c.id) || '');
      const no = function (m) { rechazados.push({ id: id, motivo: m }); };
      if (!_KAPTUS_RE_ID.test(id)) return no('ID_INVALIDO');
      const cama = parseInt(c.cama, 10);
      if (!(cama >= 1 && cama <= nCamas + KAPTUS_CAMAS_PRUEBA)) return no('CAMA_INVALIDA');
      const ts = String(c.horaToma || '');
      if (!_KAPTUS_RE_TS.test(ts)) return no('HORA_INVALIDA');
      if (_pulseAntesDe(_pulseTsMas(ahora, 10), ts)) return no('HORA_FUTURA');
      if (vencida && !_pulseAntesDe(ts, ses.vence)) return no('SESION_VENCIDA');
      const pid = String(c.patientId || '');
      if (!pid) return no('SIN_EPISODIO');

      const previo = repoBuscarPorId('KAPTUS_CONTROLES', 'ID_CONTROL', id);
      if (previo && _pulseFirmaNorm(previo.FIRMA) !== ses.firma) return no('DE_OTRA_FIRMA');

      const camaEst = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(cama)) || {};
      let estado = String(camaEst.PATIENT_ID || '') === pid ? 'vigente' : 'revisar';
      let datosJson = JSON.stringify(_kaptusLimpiarDatos(c.datos));
      // 8-dic-2026 (modo edición): un reenvío no revive lo que Coordinación anuló ni pisa sus correcciones.
      if (previo) {
        if (String(previo.ESTADO || '') === 'anulado') estado = 'anulado';
        if (String(previo.DATOS_JSON || '').indexOf('"_corr"') !== -1) datosJson = String(previo.DATOS_JSON);
      }
      const t = turnoLogicoServidor(ts.slice(0, 10), ts.slice(11, 16));
      repoUpsert('KAPTUS_CONTROLES', 'ID_CONTROL', id, {
        ID_CONTROL: id, ID_CAMA: String(cama), PATIENT_ID: pid,
        FECHA: t.fecha, TURNO: t.turno, TURNO_KEY: t.turnoKey, HORA_TOMA: ts,
        FIRMA: ses.firma, ESTADO: estado,
        DATOS_JSON: datosJson,
        EVENTOS_JSON: JSON.stringify(_kaptusLimpiarEventos(c.eventos)),
        RECIBIDO_EN: ahora,
      });
      recibidos.push(id);
    });
    return { ok: true };
  });
  if (r && r.ok === false) return r;
  _pulseAuditar(ses.firma, 'KAPTUS_SUBIR', recibidos.length + ' controles, ' + rechazados.length + ' rechazados' +
    (primera ? ' · desde ' + primera : ''));
  return { ok: true, recibidos: recibidos, rechazados: rechazados };
}

/**
 * Controles de un episodio para la sábana y el formulario del PC.
 * Devuelve los vigentes y los «revisar» (marcados), ordenados por hora de toma.
 */
function kaptusControlesDeEpisodio(patientId) {
  if (!patientId) return [];
  let filas = [];
  try { filas = repoLeerTodos('KAPTUS_CONTROLES', 'PATIENT_ID', String(patientId)); } catch (e) { return []; }
  return _kaptusControlesDeFilas(filas);
}

/** Filas de KAPTUS_CONTROLES → lo que lee la sábana (también para la unidad completa). */
function _kaptusControlesDeFilas(filas, conAnulados) {
  const parse = function (s) { try { return JSON.parse(s || '') || null; } catch (e) { return null; } };
  // 8-dic-2026 (modo edición): lo anulado por Coordinación no lo recibe quien solo mira. Solo la lista de
  // anulados de Coordinación (_kaptusAnuladosDeFilas) los pide.
  if (!conAnulados) filas = filas.filter(function (f) { return String(f.ESTADO || '') !== 'anulado'; });
  // 8-dic-2026 (Álvaro: el control de las 07:12 cinco veces): un toque doble a «Guardar» en el celular guardaba
  // copias idénticas, cada una con su id. Misma cama, turno, hora, firma y mismos datos = una sola en la sábana.
  const vistos = {};
  filas = filas.filter(function (f) {
    const k = [f.ID_CAMA, f.TURNO_KEY, f.HORA_TOMA, f.FIRMA, String(f.ESTADO || ''), String(f.DATOS_JSON || ''), String(f.EVENTOS_JSON || '')].join('\u0001');
    if (vistos[k]) return false;
    vistos[k] = true;
    return true;
  });
  return filas.map(function (f) {
    return {
      ID_CONTROL: String(f.ID_CONTROL), ID_CAMA: String(f.ID_CAMA), TURNO_KEY: String(f.TURNO_KEY),
      HORA_TOMA: String(f.HORA_TOMA), FIRMA: String(f.FIRMA || ''), ESTADO: String(f.ESTADO || ''),
      datos: parse(f.DATOS_JSON) || {}, eventos: parse(f.EVENTOS_JSON) || [],
    };
  }).sort(function (a, b) { return a.HORA_TOMA.localeCompare(b.HORA_TOMA); });
}

// ─────────────────────────────────────────────────────────────────────────────
// RCE by Kaptus — enlace INMEDIATO servidor a servidor (22-nov-2026)
// ─────────────────────────────────────────────────────────────────────────────
// Decisión de Diego: Kaptus y el RCE son un solo proyecto. Cada control y
// evento que el teléfono guarda llega aquí al tiro, reenviado por el servidor
// de Kaptus (que ya lo tradujo al idioma del RCE). No pasa por el teléfono: la
// llave de este enlace vive en las Propiedades de los DOS scripts y nunca en
// un navegador.
//   · Llave: Propiedad del script KAPTUS_SERVIDOR_TOKEN (la genera
//     kaptusGenerarLlaveEnlace() desde el editor). Sin ella, la puerta no abre.
//   · Interruptor: CONFIG.KAPTUS_ENLACE_ACTIVO (FALSE por defecto).
//   · CONFIG.KAPTUS_EVENTOS_OFICIALES (FALSE): los eventos se GUARDAN en
//     KAPTUS_EVENTOS y se ven en la sábana; todavía no cuentan para cifras.
//   · La cama decide el episodio: Kaptus no conoce el PATIENT_ID del RCE. Cama
//     vacía, o un control anterior al ingreso de quien está ahora ⇒ rechazo
//     (no se le pega a otro paciente).
//   · La firma sale del correo de quien anotó (KINESIOLOGOS.EMAIL); un correo
//     que no está en la dotación del RCE firma «KAPTUS».

var KAPTUS_SERVIDOR_MAX = 200;
/** Las camas de prueba van a continuación de las reales (agregarCamasPrueba crea 2): Kaptus las
    llama «Cama de prueba 1/2» y las manda como 19 y 20. Si la cama no existe, igual se rechaza. */
var KAPTUS_CAMAS_PRUEBA = 2;

function kaptusEnlaceActivo() {
  return String(leerConfig('KAPTUS_ENLACE_ACTIVO', 'FALSE') || 'FALSE').trim().toUpperCase() === 'TRUE';
}

/** Correo → firma de KINESIOLOGOS (memo por llamada). */
function _kaptusFirmasPorCorreo() {
  const m = {};
  try {
    repoLeerTodos('KINESIOLOGOS').forEach(function (k) {
      const c = String(k.EMAIL || '').trim().toLowerCase();
      if (k.FIRMA) m['@firma:' + _pulseFirmaNorm(k.FIRMA)] = _pulseFirmaNorm(k.FIRMA);
      if (c && k.FIRMA) m[c] = _pulseFirmaNorm(k.FIRMA);
    });
  } catch (e) { /* sin dotación: firma genérica */ }
  return m;
}
/**
 * La firma de un item del celular. 1º el correo en KINESIOLOGOS.EMAIL; 2º (25-nov-2026, Diego:
 * «¿por qué aparece KAPTUS y no mi nombre?») las iniciales que manda Kaptus desde su dotación
 * («Diego Melo Villagrán» → DMV), solo si esa firma existe en KINESIOLOGOS; si no, «KAPTUS».
 */
function _kaptusFirmaDe(it, firmas) {
  const porCorreo = firmas[String((it && it.autor) || '').trim().toLowerCase()];
  if (porCorreo) return porCorreo;
  const ini = _pulseFirmaNorm(String((it && it.firma) || ''));
  return (ini && firmas['@firma:' + ini]) || 'KAPTUS';
}

/**
 * accion 'desdeKaptus' (servidor de Kaptus → RCE).
 * cuerpo: { token, items: [{ id, tipo:'CONTROL'|'EVENTO', cama, horaToma, autor, evento?, datos, eventos? }] }
 * Responde { ok, recibidos:[id], rechazados:[{id, motivo}] }. Una lista vacía
 * sirve para probar el enlace (probarEnlaceRce del lado de Kaptus).
 */
function kaptusDesdeServidor(cuerpo) {
  const llave = PropertiesService.getScriptProperties().getProperty('KAPTUS_SERVIDOR_TOKEN');
  if (!llave || !kaptusEnlaceActivo()) return { ok: false, error: 'ENLACE_APAGADO' };
  if (String((cuerpo && cuerpo.token) || '') !== llave) return { ok: false, error: 'TOKEN_INVALIDO' };
  const lista = (cuerpo && cuerpo.items) || [];
  if (!Array.isArray(lista)) return { ok: false, error: 'PETICION_INVALIDA' };
  if (lista.length > KAPTUS_SERVIDOR_MAX) return { ok: false, error: 'DEMASIADOS' };
  if (!lista.length) return { ok: true, recibidos: [], rechazados: [], enlace: 'listo' };

  const ahora = _tsAhora();
  const nCamas = parseInt(leerConfig('NUM_CAMAS', '18'), 10) || 18;
  const firmas = _kaptusFirmasPorCorreo();
  const recibidos = [], rechazados = [];
  // 🔁 Lo que ya llegó una vez, o lo que manda el relleno de lo anterior (23-nov-2026), NO vuelve a
  // mover camas, equipos ni filtros: repetir un traslado viejo movería al paciente de nuevo, y una
  // fecha de filtro vieja pisaría la última edición. Solo se guarda (el guardado es por id).
  const ids = {};
  lista.forEach(function (it) { if (it && it.id) ids[String(it.id)] = true; });
  const vistos = {};
  try { repoLeerFiltrado('KAPTUS_EVENTOS', 'ID_EVENTO', function (v) { return ids[String(v)] === true; }).forEach(function (f) { vistos[String(f.ID_EVENTO)] = true; }); } catch (e) { /* sin hoja */ }
  try { repoLeerFiltrado('KAPTUS_CONTROLES', 'ID_CONTROL', function (v) { return ids[String(v)] === true; }).forEach(function (f) { vistos[String(f.ID_CONTROL)] = true; }); } catch (e) { /* sin hoja */ }
  // 🛡️ (28-nov-2026, revisión externa del enlace) Se valida ANTES de cualquier efecto: un ítem que después
  // se rechaza no puede haber movido equipos, filtros ni la ronda.
  const valido = function (it) {
    if (!it || !_KAPTUS_RE_ID.test(String(it.id || ''))) return false;
    const c = parseInt(it.cama, 10), ts = String(it.horaToma || '');
    if (!(c >= 1 && c <= nCamas + KAPTUS_CAMAS_PRUEBA) || !_KAPTUS_RE_TS.test(ts) || _pulseAntesDe(_pulseTsMas(ahora, 10), ts)) return false;
    if (it.tipo === 'EVENTO' && !KAPTUS_EVENTOS[String(it.evento || '').toUpperCase()]) return false;
    return it.tipo === 'EVENTO' || it.tipo === 'CONTROL';
  };
  const conEfecto = function (it) { return it && it.relleno !== true && !vistos[String(it.id || '')] && valido(it); };
  // 🔀 Cambios de cama primero (23-nov-2026, Diego: «necesito la certeza de que si muevo un
  // paciente en el celular también se mueve en el RCE»). Van antes que el resto porque los
  // controles que vienen detrás ya traen la cama nueva. Fuera del candado del lote: mover la
  // cama toma su propio candado.
  const yaMovidos = {};
  lista.forEach(function (it) {
    if (!it || it.tipo !== 'EVENTO' || String(it.evento || '').toUpperCase() !== 'TRASLADO') return;
    const id = String(it.id || '');
    if (!conEfecto(it)) { yaMovidos[id] = { ok: true }; return; }
    const r = _kaptusAplicarTraslado(it, nCamas, firmas);
    if (r.ok) { yaMovidos[id] = r; } else { rechazados.push({ id: id, motivo: r.motivo }); yaMovidos[id] = r; }
  });
  // 🔧 Equipos de la sala (23-nov-2026, Diego: «se debe sincronizar el VM que anuncia arriba el RCE
  // con el que tiene Kaptus»). Kaptus alimenta y el RCE muestra: por cama se aplica la lista MÁS
  // RECIENTE del lote (control o cambio de equipo). También fuera del candado del lote.
  const ultEquipos = {};
  lista.forEach(function (it) {
    if (!it || !Array.isArray(it.equipos) || !it.equipos.length || !conEfecto(it)) return;
    let c = parseInt(it.cama, 10);
    const ts = String(it.horaToma || '');
    if (!(c >= 1 && c <= nCamas + KAPTUS_CAMAS_PRUEBA)) return;
    // 1-dic-2026: los equipos van a la cama donde está HOY ese episodio (si lo movieron en el RCE).
    if (it.pid) { const est = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(c)) || {};
      if (String(est.PATIENT_ID || '') !== String(it.pid)) { const d = _kaptusCamaDelPid(String(it.pid)); if (!d) return; c = parseInt(d.ID_CAMA, 10); } }
    if (!ultEquipos[c] || ts >= ultEquipos[c].ts) ultEquipos[c] = { ts: ts, equipos: it.equipos, autor: it.autor };
  });
  const avisosEquipos = [];
  Object.keys(ultEquipos).forEach(function (c) {
    const camaEst = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(c)) || {};
    if (!esVerdadero(camaEst.OCUPADA)) return;
    const u = ultEquipos[c];
    const rr = _kaptusAplicarEquipos(String(c), u.equipos, _kaptusFirmaDe(u, firmas));
    (rr.avisos || []).forEach(function (a) { avisosEquipos.push('Cama ' + c + ': ' + a); });
  });
  // 🔧 Ronda y filtros (23-nov-2026): la fecha que se VE en la etiqueta pasa a la cama del RCE (manda la
  // última edición, igual que la lista de ventiladores) y la ronda deja la cama «revisada» en el turno.
  lista.filter(function (it) { return conEfecto(it) && it.tipo === 'EVENTO' && ['FILTRO', 'RONDA'].indexOf(String(it.evento || '').toUpperCase()) !== -1; })
    .sort(function (a, b) { return String(a.horaToma || '').localeCompare(String(b.horaToma || '')); })
    .forEach(function (it) {
      let c = String(parseInt(it.cama, 10));
      let camaEst = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', c) || {};
      // 1-dic-2026: filtros y ronda van a la cama donde está HOY ese episodio.
      if (it.pid && String(camaEst.PATIENT_ID || '') !== String(it.pid)) { const d = _kaptusCamaDelPid(String(it.pid)); if (!d) return; camaEst = d; c = String(d.ID_CAMA); }
      if (!esVerdadero(camaEst.OCUPADA)) return;
      const ctxK = { firma: _kaptusFirmaDe(it, firmas), email: '' };
      const datos = it.datos || {};
      // Una cama de prueba fuera de NUM_CAMAS o un dato raro no puede tumbar el lote entero.
      try {
      if (String(it.evento).toUpperCase() === 'FILTRO') {
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(datos.fecha || '')) && ['hme', 'hepa', 'tc'].indexOf(String(datos.k)) !== -1) {
          equipoFiltroFecha({ k: String(datos.k), idCama: c, fecha: String(datos.fecha), origen: 'kaptus' }, ctxK);
        }
      } else {
        equipoCheck({ idCama: c, detalle: { origen: 'kaptus', hallazgos: String(datos.hallazgos || '') } }, ctxK);
      }
      } catch (e) { Logger.log('Ronda/filtro de Kaptus no aplicado en cama ' + c + ': ' + e); }
    });
  // Anulaciones y correcciones ya guardadas, por evento al que apuntan: si llegaron ANTES que su evento,
  // se aplican cuando el evento aparece (la anulación es un hecho que no se pierde por el orden de llegada).
  const marcas = {};
  const anotarMarca = function (f) {
    let d = {}; try { d = JSON.parse(f.DATOS_JSON || '{}') || {}; } catch (e) { d = {}; }
    const obj = String(d.anula === true ? (d.corrige || '') : (d.anula || d.corrige || ''));
    if (!obj) return;
    (marcas[obj] = marcas[obj] || []).push({ cod: String(f.CODIGO), pid: String(f.PATIENT_ID || ''), datos: d, firma: String(f.FIRMA || ''), en: String(f.RECIBIDO_EN || '') });
  };
  ['ANULACION', 'CORRECCION'].forEach(function (cod) { try { repoLeerTodos('KAPTUS_EVENTOS', 'CODIGO', cod).forEach(anotarMarca); } catch (e) { /* sin hoja */ } });
  const altas = [];   // 2-dic-2026: egresos del celular; se ejecutan al soltar el candado (el alta toma el suyo)
  const r = _pulseConLock(function () {
    lista.forEach(function (it) {
      const id = String((it && it.id) || '');
      if (yaMovidos[id] && !yaMovidos[id].ok) return;
      // 🛡️ Lo que ya está guardado NO se reescribe (28-nov-2026): un reenvío confirma y nada más. Antes el
      // reenvío pisaba la fila entera y una anulación o una corrección de hora se perdían.
      if (vistos[id]) { recibidos.push(id); return; }
      const no = function (m) { rechazados.push({ id: id, motivo: m }); };
      if (!_KAPTUS_RE_ID.test(id)) return no('ID_INVALIDO');
      let cama = parseInt(it.cama, 10);
      if (!(cama >= 1 && cama <= nCamas + KAPTUS_CAMAS_PRUEBA)) return no('CAMA_INVALIDA');
      const ts = String(it.horaToma || '');
      if (!_KAPTUS_RE_TS.test(ts)) return no('HORA_INVALIDA');
      if (_pulseAntesDe(_pulseTsMas(ahora, 10), ts)) return no('HORA_FUTURA');
      let camaEst = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(cama)) || {};
      // 1-dic-2026 (Diego: «movieron camas en el RCE y me aparecía un paciente que estaba en otra cama»): si el
      // celular dice de qué episodio es, manda el EPISODIO y no el número de cama. Si lo movieron, va a su cama
      // nueva; si ya no está en la unidad, se rechaza (nunca se le anota a quien ocupa ahora esa cama).
      const pidCel = String(it.pid || '');
      if (pidCel && String(camaEst.PATIENT_ID || '') !== pidCel) {
        const donde = _kaptusCamaDelPid(pidCel);
        if (!donde) return no('PACIENTE_YA_NO_ESTA');
        cama = parseInt(donde.ID_CAMA, 10); camaEst = donde;
      }
      const pid = String(camaEst.PATIENT_ID || '');
      if (!pid || camaEst.OCUPADA === false || String(camaEst.OCUPADA).toUpperCase() === 'FALSE') return no('CAMA_VACIA');
      // 8-dic-2026 (Diego: «basta que coincida con el RUT, la hora que vale es la del celular»): si el celular dice
      // de qué estadía es (el vínculo se hizo por RUT) y es la de esta cama, entra aunque sea anterior a la hora de
      // ingreso escrita en el PC (ingreso escrito tarde o corregido). Sin estadía, la hora sigue protegiendo: un
      // control solo con número de cama, anterior al ingreso, puede ser del paciente que estaba antes.
      const porEstadia = !!pidCel && pid === pidCel;
      const ingreso = String(camaEst.TS_INGRESO || '').slice(0, 16);
      if (!porEstadia && ingreso && _KAPTUS_RE_TS.test(ingreso) && ts < ingreso) return no('ANTES_DEL_INGRESO');
      const firma = _kaptusFirmaDe(it, firmas);
      const t = turnoLogicoServidor(ts.slice(0, 10), ts.slice(11, 16));
      // 📅 14-dic-2026 (Manuel): una EVALUACIÓN anterior al turno del ingreso no es de esta hospitalización, aunque
      // venga con la estadía. Tampoco se corrige la hora de una para dejarla antes.
      const _antes = function (cuando) {
        const x = turnoLogicoServidor(cuando.slice(0, 10), cuando.slice(11, 16));
        return _fueraDeHospitalizacion_(camaEst, x.fecha, x.turno) === 'ANTES';
      };
      // Marcas que llegaron ANTES que este evento: vale la última hora corregida, y lo anulado no toca la cama. Una
      // corrección sin su evento se guarda: es el evento, al llegar con esa hora, el que pasa por la regla de rango.
      const misMarcas = it.tipo === 'EVENTO' && ['ANULACION', 'CORRECCION'].indexOf(String(it.evento || '').toUpperCase()) === -1
        ? (marcas[id] || []).filter(function (m) { return m.pid === pid; }) : [];
      const yaAnulado = misMarcas.some(function (m) { return m.cod === 'ANULACION' || m.datos.anula === true; });
      const corrM = misMarcas.filter(function (m) { return m.cod === 'CORRECCION' && m.datos.anula !== true && _KAPTUS_RE_TS.test(String(m.datos.en || '')); }).pop();
      const tsVale = corrM ? String(corrM.datos.en) : ts;
      if (it.tipo === 'EVENTO') {
        const codR = String(it.evento || '').toUpperCase(), dR = it.datos || {};
        if (codR === 'EVALUACION' && !yaAnulado && _antes(tsVale)) return no('ANTES_DEL_INGRESO');
        if (codR === 'CORRECCION' && _KAPTUS_RE_TS.test(String(dR.en || '')) && _antes(String(dR.en))) {
          const fR = repoBuscarPorId('KAPTUS_EVENTOS', 'ID_EVENTO', String(dR.corrige || ''));
          if (fR && String(fR.CODIGO) === 'EVALUACION' && String(fR.PATIENT_ID || '') === pid) return no('ANTES_DEL_INGRESO');
        }
      }
      if (it.tipo === 'CONTROL') {
        repoUpsert('KAPTUS_CONTROLES', 'ID_CONTROL', id, {
          ID_CONTROL: id, ID_CAMA: String(cama), PATIENT_ID: pid,
          FECHA: t.fecha, TURNO: t.turno, TURNO_KEY: t.turnoKey, HORA_TOMA: ts,
          FIRMA: firma, ESTADO: 'vigente',
          DATOS_JSON: JSON.stringify(_kaptusLimpiarDatos(it.datos)),
          EVENTOS_JSON: JSON.stringify(_kaptusLimpiarEventos(it.eventos)),
          RECIBIDO_EN: ahora,
        });
        // El modo del celular se ve en la cama si la vía y el soporte coinciden (no abre tramos: solo el nombre).
        if (!it.relleno) _kaptusModoACama(String(cama), pid, it.datos || {}, ts);
      } else if (it.tipo === 'EVENTO') {
        const cod = String(it.evento || '').toUpperCase();
        if (!KAPTUS_EVENTOS[cod]) return no('EVENTO_DESCONOCIDO');
        if (cod === 'EGRESO') {
          if (it.relleno) { recibidos.push(id); return; }
          altas.push({ id: id, cama: String(cama), pid: pid, datos: it.datos || {}, firma: firma, turno: t.turno });
          recibidos.push(id); return;
        }
        // 25-nov-2026 · Coordinación anuló un evento en el celular: la copia del RCE queda «anulado» y
        // deja de leerse (sábana, prellenado). La marca también se guarda, como constancia.
        // Solo se aplica dentro del MISMO episodio (28-nov-2026): una marca de otro paciente no toca nada.
        if (cod === 'ANULACION' || cod === 'CORRECCION') {
          const objetivo = String((it.datos && (cod === 'ANULACION' ? it.datos.anula : it.datos.corrige)) || '');
          const fo = objetivo ? repoBuscarPorId('KAPTUS_EVENTOS', 'ID_EVENTO', objetivo) : null;
          if (fo && String(fo.PATIENT_ID || '') === pid) {
            if (cod === 'ANULACION') repoActualizar('KAPTUS_EVENTOS', 'ID_EVENTO', objetivo, { ESTADO: 'anulado' });
            else _kaptusAplicarCorreccion(objetivo, String((it.datos && it.datos.en) || ''), String((it.datos && it.datos.motivo) || ''), firma);
          }
          if (objetivo) (marcas[objetivo] = marcas[objetivo] || []).push({ cod: cod, pid: pid, datos: it.datos || {}, firma: firma, en: ahora });
        }
        repoUpsert('KAPTUS_EVENTOS', 'ID_EVENTO', id, {
          ID_EVENTO: id, ID_CAMA: String(cama), PATIENT_ID: pid,
          FECHA: t.fecha, TURNO: t.turno, TURNO_KEY: t.turnoKey, HORA: ts,
          CODIGO: cod, FIRMA: firma, ESTADO: (cod === 'ANULACION' || cod === 'CORRECCION') ? 'anulado' : 'vigente',   // la marca tampoco se muestra
          DATOS_JSON: JSON.stringify(_kaptusDatosEvento(it.datos)),
          RECIBIDO_EN: ahora,
        });
        // 30-nov-2026: las metas fijadas con el engranaje del celular pasan a la cama (manda la más nueva).
        if (cod === 'METAS' && !yaAnulado) _metasACama(String(cama), pid, it.datos || {}, ts);
        // 10-dic-2026 (Diego: «se harán desde el celular»): la MRC / FSS del celular es la que muestra la tarjeta.
        if (cod === 'EVALUACION' && !it.relleno && !yaAnulado) {
          const tV = turnoLogicoServidor(tsVale.slice(0, 10), tsVale.slice(11, 16));
          _kaptusEscalaACama(String(cama), pid, it.datos || {}, tV.fecha, firma, tV.turno);
        }
        // 1-dic-2026 (Diego: «se reintubó y en el RCE seguía con CNAF»): la vía aérea de la cama cambia al tiro.
        if (!it.relleno && !yaAnulado && (it.datos || {}).vaFin) _kaptusViaACama(String(cama), pid, it.datos, ts, t.turnoKey, id);
        // Marcas que llegaron antes que este evento: anulación → anulado; corrección → la última hora.
        if (misMarcas.length) {
          if (yaAnulado) repoActualizar('KAPTUS_EVENTOS', 'ID_EVENTO', id, { ESTADO: 'anulado' });
          if (corrM) _kaptusAplicarCorreccion(id, tsVale, String(corrM.datos.motivo || ''), corrM.firma);
        }
      } else return no('TIPO_INVALIDO');
      recibidos.push(id);
    });
    return { ok: true };
  });
  if (r && r.ok === false) return r;
  // 2-dic-2026: el alta oficial de cada egreso del celular, solo si la cama SIGUE con ese mismo episodio.
  altas.forEach(function (a) {
    try {
      const c = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', a.cama) || {};
      if (!esVerdadero(c.OCUPADA) || String(c.PATIENT_ID || '') !== a.pid) return;
      let destino = String(a.datos.destino || '').trim();
      if (/fallec/i.test(destino) || String(a.datos.motivo || '') === 'FALLECIMIENTO') destino = 'Anatomía patológica';
      const motivo = _KAPTUS_DEST_MOTIVO[destino] || (String(a.datos.motivo || '') === 'OTROS' ? 'Traslado a otro establecimiento' : 'Traslado a sala');
      const rr = darAltaPaciente({ idCama: a.cama, motivoEgreso: motivo, destinoEgreso: destino || 'Sin especificar', firmaKine: a.firma || 'KAPTUS',
        turno: a.turno || 'Dia', observaciones: 'Alta registrada desde Kaptus (celular)' }, { firma: a.firma || 'KAPTUS', email: '' });
      _pulseAuditar('KAPTUS', 'KAPTUS_EGRESO', 'cama ' + a.cama + (rr && rr.ok !== false ? ' egresada desde el celular' : ' · no se pudo egresar: ' + String((rr && rr.error) || '').slice(0, 120)));
    } catch (e) { _pulseAuditar('KAPTUS', 'KAPTUS_EGRESO', 'cama ' + a.cama + ' · error: ' + e.message); }
  });
  _pulseAuditar('KAPTUS', 'KAPTUS_ENLACE', recibidos.length + ' recibidos, ' + rechazados.length + ' rechazados' +
    (avisosEquipos.length ? ' · equipos: ' + avisosEquipos.join(' | ') : ''));
  return { ok: true, recibidos: recibidos, rechazados: rechazados, avisosEquipos: avisosEquipos };
}

/**
 * Le pone a un evento del celular la hora que vale (26-nov-2026). El original queda escrito en
 * DATOS_JSON._horaOriginal: se corrige, no se borra. Devuelve false si el evento no está en el RCE.
 */
function _kaptusAplicarCorreccion(idEvento, enTs, motivo, firma) {
  if (!idEvento || !_KAPTUS_RE_TS.test(String(enTs || ''))) return false;
  const fila = repoBuscarPorId('KAPTUS_EVENTOS', 'ID_EVENTO', idEvento);
  if (!fila) return false;
  let datos = {};
  try { datos = JSON.parse(fila.DATOS_JSON || '{}') || {}; } catch (e) { datos = {}; }
  if (!datos._horaOriginal) datos._horaOriginal = String(fila.HORA || '');
  datos.hora = String(enTs).slice(11, 16);
  datos._corregido = { en: String(enTs).slice(0, 16), motivo: String(motivo || '').slice(0, 200), firma: String(firma || '').slice(0, 8) };
  const t = turnoLogicoServidor(String(enTs).slice(0, 10), String(enTs).slice(11, 16));
  repoActualizar('KAPTUS_EVENTOS', 'ID_EVENTO', idEvento, {
    HORA: String(enTs).slice(0, 16), FECHA: t.fecha, TURNO: t.turno, TURNO_KEY: t.turnoKey, DATOS_JSON: JSON.stringify(datos),
  });
  return true;
}

/**
 * COORD_CORREGIR_EVENTO (PC, 26-nov-2026). Diego: «todos los eventos se pueden modificar por coordinación…
 * un paciente que se supinó y no tenemos claro a qué hora». Exige la sesión de coordinación EN EL SERVIDOR.
 * datos: { token, idEvento, fecha 'yyyy-MM-dd' (opcional: la del evento), hora 'HH:mm', motivo }.
 * Corrige la copia del RCE y deja una marca que el servidor de Kaptus recoge (accion
 * 'correccionesEventos'): los teléfonos la reciben como un evento más y recalculan con la hora nueva.
 */
function coordCorregirEventoKaptus(datos) {
  return conLock(function () {
    try {
      const g = coordExigirSesion(datos && datos.token);
      if (!g.ok) return g;
      const id = String((datos && datos.idEvento) || '');
      const fila = id ? repoBuscarPorId('KAPTUS_EVENTOS', 'ID_EVENTO', id) : null;
      if (!fila) return err('Ese evento no está en el RCE.', ERR.NO_ENCONTRADO);
      // «Anular» desde el RCE (28-nov-2026): el evento no ocurrió. Sale de la sábana, del prellenado y de las
      // cifras, y Kaptus lo recibe como una anulación más. Exige motivo, como en el celular.
      if (datos && datos.anular === true) {
        const motivoA = String((datos && datos.motivo) || '').trim();
        if (motivoA.length < 4) return err('Escribe por qué se anula.', ERR.VALIDACION);
        repoActualizar('KAPTUS_EVENTOS', 'ID_EVENTO', id, { ESTADO: 'anulado' });
        repoInsertar('KAPTUS_EVENTOS', {
          ID_EVENTO: 'anul' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36), ID_CAMA: String(fila.ID_CAMA || ''), PATIENT_ID: String(fila.PATIENT_ID || ''),
          FECHA: fila.FECHA, TURNO: fila.TURNO, TURNO_KEY: fila.TURNO_KEY, HORA: String(fila.HORA || '').slice(0, 16),
          CODIGO: 'CORRECCION', FIRMA: g.firma, ESTADO: 'anulado',
          DATOS_JSON: JSON.stringify({ corrige: id, anula: true, en: String(fila.HORA || '').slice(0, 16), motivo: motivoA.slice(0, 200), origen: 'RCE' }),
          RECIBIDO_EN: ahoraTS(),
        });
        _pulseAuditar(g.firma, 'COORD_ANULAR_EVENTO', id + ' · ' + motivoA.slice(0, 80));
        return ok({ idEvento: id, anulado: true, firma: g.firma });
      }
      const hora = String((datos && datos.hora) || '');
      const fecha = String((datos && datos.fecha) || String(fila.HORA || '').slice(0, 10));
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora) || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return err('Escribe la fecha y la hora (HH:mm).', ERR.VALIDACION);
      const en = fecha + ' ' + hora;
      if (en > _tsAhora()) return err('La hora corregida no puede quedar en el futuro.', ERR.VALIDACION);
      const motivo = String((datos && datos.motivo) || '').trim();
      if (motivo.length < 4) return err('Escribe por qué se corrige.', ERR.VALIDACION);
      if (String(fila.CODIGO) === 'EVALUACION') {   // 📅 14-dic-2026: no se saca una medición de la hospitalización
        const epC = _kaptusCamaDelPid(String(fila.PATIENT_ID || '')) ||
          (function () { try { return repoLeerTodos('ARCHIVO_PACIENTES', 'PATIENT_ID', String(fila.PATIENT_ID || '')).pop(); } catch (e) { return null; } })() || {};
        const tC = turnoLogicoServidor(fecha, hora), fC = _fueraDeHospitalizacion_(epC, tC.fecha, tC.turno);
        if (fC) return err(_msgFueraDeRango_(fC, epC, tC.fecha, tC.turno, 'La evaluación'), ERR.VALIDACION);
      }
      _kaptusAplicarCorreccion(id, en, motivo, g.firma);
      const marca = 'corr' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
      repoInsertar('KAPTUS_EVENTOS', {
        ID_EVENTO: marca, ID_CAMA: String(fila.ID_CAMA || ''), PATIENT_ID: String(fila.PATIENT_ID || ''),
        FECHA: fila.FECHA, TURNO: fila.TURNO, TURNO_KEY: fila.TURNO_KEY, HORA: en,
        CODIGO: 'CORRECCION', FIRMA: g.firma, ESTADO: 'anulado',
        DATOS_JSON: JSON.stringify({ corrige: id, en: en, motivo: motivo.slice(0, 200), origen: 'RCE' }),
        RECIBIDO_EN: ahoraTS(),
      });
      _pulseAuditar(g.firma, 'COORD_CORREGIR_EVENTO', id + ' · ' + String(fila.HORA || '').slice(0, 16) + ' → ' + en + ' · ' + motivo.slice(0, 80));
      return ok({ idEvento: id, hora: en, firma: g.firma });
    } catch (e) { return err('coordCorregirEventoKaptus: ' + e.message, ERR.INTERNO, e); }
  });
}

/**
 * accion 'correccionesEventos' (servidor de Kaptus → RCE): { token, desde }. Las correcciones hechas en el
 * RCE después de `desde` (RECIBIDO_EN), para que Kaptus las reparta a los teléfonos. Solo ids, horas y motivo.
 */
function kaptusCorreccionesEventos(cuerpo) {
  var llave = PropertiesService.getScriptProperties().getProperty('KAPTUS_SERVIDOR_TOKEN');
  if (!llave || !kaptusEnlaceActivo()) return { ok: false, error: 'ENLACE_APAGADO' };
  if (String((cuerpo && cuerpo.token) || '') !== llave) return { ok: false, error: 'TOKEN_INVALIDO' };
  var desde = String((cuerpo && cuerpo.desde) || '');
  var out = [];
  repoLeerTodos('KAPTUS_EVENTOS', 'CODIGO', 'CORRECCION').forEach(function (f) {
    var d = {}; try { d = JSON.parse(f.DATOS_JSON || '{}') || {}; } catch (e) { d = {}; }
    var rec = String(f.RECIBIDO_EN || '');
    if (d.origen !== 'RCE' || (desde && rec < desde)) return;   // «<»: dos en el mismo segundo no se pierden; Kaptus descarta por id
    // 8-dic-2026 (modo edición): también controles (objeto «control»), restauraciones y valores corregidos.
    out.push({ id: String(f.ID_EVENTO), corrige: String(d.corrige || ''), en: String(d.en || ''), anula: d.anula === true, motivo: String(d.motivo || ''), firma: String(f.FIRMA || ''), recibido: rec,
      objeto: String(d.objeto || 'evento'), restaura: d.restaura === true, valores: String(d.valores || ''), antes: String(d.antes || '') });
  });
  out.sort(function (a, b) { return a.recibido.localeCompare(b.recibido); });
  return { ok: true, correcciones: out.slice(0, 100) };
}

// ─────────────────────────────────────────────────────────────────────────────
// ✎ MODO EDICIÓN DE COORDINACIÓN (8-dic-2026, PRD_MODO_EDICION_COORDINACION.md)
// ─────────────────────────────────────────────────────────────────────────────
// Diego: «tiene la potestad de cambiar manualmente los controles, cancelar monitorizaciones con una x…
// eliminar gsa duplicada… cambiar valores numéricos como en un excel… esto genera una marca para el resto».
//   · Solo las tres firmas de COORD_USUARIOS (la sesión se exige AQUÍ, en cada acción).
//   · Nada se borra: anular cambia ESTADO; corregir guarda el valor original en DATOS_JSON._corr.
//   · Cada cambio deja una marca CORRECCION (origen RCE) que Kaptus reparte a los teléfonos.
//   · La hora de un control no se edita; la vía aérea y el soporte tampoco (los cambian los eventos).
// 10-dic-2026 (Diego): la MISMA lista tipificada en el celular, en el ✖ del PC y en «anular evento» del formulario.
var COORD_MOTIVOS_ANULAR = ['Error de digitación', 'Paciente equivocado', 'Duplicado', 'No ocurrió (anotado por adelantado)'];

function _coordMotivo(m) {
  const s = String(m || '').trim().slice(0, 200);
  return s.length >= 4 ? s : '';
}

function _coordIdMarca(pref) { return pref + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36); }

/** Las copias idénticas de un control (mismo episodio, cama, turno, hora, firma y datos) que siguen a la vista. */
function _coordGemelos(fila) {
  const k = function (f) { return [f.ID_CAMA, f.TURNO_KEY, f.HORA_TOMA, f.FIRMA, String(f.DATOS_JSON || ''), String(f.EVENTOS_JSON || '')].join('\u0001'); };
  const yo = k(fila);
  let l = [];
  try { l = repoLeerTodos('KAPTUS_CONTROLES', 'PATIENT_ID', String(fila.PATIENT_ID || '')); } catch (e) { return []; }
  return l.filter(function (f) { return String(f.ID_CONTROL) !== String(fila.ID_CONTROL) && String(f.ESTADO || '') !== 'anulado' && k(f) === yo; });
}

/** Marca de corrección hecha en el RCE, colgada del objeto que corrige (control o evento). */
function _coordMarcaKaptus(fila, hora, firma, datos) {
  const id = _coordIdMarca('corr');
  repoInsertar('KAPTUS_EVENTOS', {
    ID_EVENTO: id, ID_CAMA: String(fila.ID_CAMA || ''), PATIENT_ID: String(fila.PATIENT_ID || ''),
    FECHA: fila.FECHA, TURNO: fila.TURNO, TURNO_KEY: fila.TURNO_KEY, HORA: String(hora || '').slice(0, 16),
    CODIGO: 'CORRECCION', FIRMA: firma, ESTADO: 'anulado',
    DATOS_JSON: JSON.stringify(Object.assign({ origen: 'RCE' }, datos)),
    RECIBIDO_EN: ahoraTS(),
  });
  return id;
}

/**
 * COORD_ANULAR_CONTROL { token, idControl, motivo, restaurar }. Anula (o restaura) un control del celular.
 * Anulado: sale de la sábana, del prellenado, de la evolución y de las cifras; Coordinación lo ve tachado.
 */
function coordAnularControlKaptus(datos) {
  return conLock(function () {
    try {
      const g = coordExigirSesion(datos && datos.token);
      if (!g.ok) return g;
      const id = String((datos && datos.idControl) || '');
      const fila = id ? repoBuscarPorId('KAPTUS_CONTROLES', 'ID_CONTROL', id) : null;
      if (!fila) return err('Ese control no está en el RCE.', ERR.NO_ENCONTRADO);
      const restaurar = !!(datos && datos.restaurar);
      const motivo = restaurar ? (_coordMotivo(datos && datos.motivo) || 'Restaurado') : _coordMotivo(datos && datos.motivo);
      if (!motivo) return err('Elige por qué se anula.', ERR.VALIDACION);
      const estado = String(fila.ESTADO || '');
      if (restaurar) {
        if (estado !== 'anulado') return ok({ idControl: id, estado: estado });
        // Vuelve al estado que tenía antes de anularlo («vigente» o «revisar»), según la última marca.
        let previo = 'vigente';
        try {
          repoLeerTodos('KAPTUS_EVENTOS', 'PATIENT_ID', String(fila.PATIENT_ID || '')).forEach(function (m) {
            if (String(m.CODIGO) !== 'CORRECCION') return;
            let d = {}; try { d = JSON.parse(m.DATOS_JSON || '{}') || {}; } catch (e) { d = {}; }
            if (d.corrige === id && d.objeto === 'control' && d.anula === true && d.previo) previo = String(d.previo);
          });
        } catch (e) { /* sin marcas */ }
        repoActualizar('KAPTUS_CONTROLES', 'ID_CONTROL', id, { ESTADO: previo === 'revisar' ? 'revisar' : 'vigente' });
        _coordMarcaKaptus(fila, fila.HORA_TOMA, g.firma, { corrige: id, objeto: 'control', restaura: true, en: String(fila.HORA_TOMA || '').slice(0, 16), motivo: motivo });
        _pulseAuditar(g.firma, 'COORD_RESTAURAR_CONTROL', id + ' · ' + String(fila.HORA_TOMA || '') + ' · cama ' + fila.ID_CAMA);
        return ok({ idControl: id, estado: previo === 'revisar' ? 'revisar' : 'vigente', firma: g.firma });
      }
      if (estado === 'anulado') return ok({ idControl: id, estado: 'anulado' });
      // Las copias idénticas del toque doble (la sábana muestra una sola): se anulan juntas, si no la gemela
      // escondida aparecería en su lugar y parecería que la anulación no funcionó.
      _coordGemelos(fila).forEach(function (gm) {
        repoActualizar('KAPTUS_CONTROLES', 'ID_CONTROL', String(gm.ID_CONTROL), { ESTADO: 'anulado' });
        _coordMarcaKaptus(gm, gm.HORA_TOMA, g.firma, { corrige: String(gm.ID_CONTROL), objeto: 'control', anula: true, previo: String(gm.ESTADO || 'vigente'), en: String(gm.HORA_TOMA || '').slice(0, 16), motivo: 'Copia de ' + id });
      });
      repoActualizar('KAPTUS_CONTROLES', 'ID_CONTROL', id, { ESTADO: 'anulado' });
      _coordMarcaKaptus(fila, fila.HORA_TOMA, g.firma, { corrige: id, objeto: 'control', anula: true, previo: estado || 'vigente', en: String(fila.HORA_TOMA || '').slice(0, 16), motivo: motivo });
      _pulseAuditar(g.firma, 'COORD_ANULAR_CONTROL', id + ' · ' + String(fila.HORA_TOMA || '') + ' · cama ' + fila.ID_CAMA + ' · ' + motivo.slice(0, 80));
      return ok({ idControl: id, estado: 'anulado', firma: g.firma });
    } catch (e) { return err('coordAnularControlKaptus: ' + e.message, ERR.INTERNO, e); }
  });
}

/** COORD_RESTAURAR_EVENTO { token, idEvento }: deshace la anulación de un evento (el del celular o la del RCE). */
function coordRestaurarEventoKaptus(datos) {
  return conLock(function () {
    try {
      const g = coordExigirSesion(datos && datos.token);
      if (!g.ok) return g;
      const id = String((datos && datos.idEvento) || '');
      const fila = id ? repoBuscarPorId('KAPTUS_EVENTOS', 'ID_EVENTO', id) : null;
      if (!fila) return err('Ese evento no está en el RCE.', ERR.NO_ENCONTRADO);
      const cod = String(fila.CODIGO || '');
      if (cod === 'CORRECCION' || cod === 'ANULACION') return err('Una marca de corrección no se restaura.', ERR.VALIDACION);
      if (String(fila.ESTADO || '') !== 'anulado') return ok({ idEvento: id, estado: String(fila.ESTADO || '') });
      repoActualizar('KAPTUS_EVENTOS', 'ID_EVENTO', id, { ESTADO: 'vigente' });
      _coordMarcaKaptus(fila, fila.HORA, g.firma, { corrige: id, objeto: 'evento', restaura: true, en: String(fila.HORA || '').slice(0, 16), motivo: _coordMotivo(datos && datos.motivo) || 'Restaurado' });
      _pulseAuditar(g.firma, 'COORD_RESTAURAR_EVENTO', id + ' · ' + cod + ' · ' + String(fila.HORA || ''));
      return ok({ idEvento: id, estado: 'vigente', firma: g.firma });
    } catch (e) { return err('coordRestaurarEventoKaptus: ' + e.message, ERR.INTERNO, e); }
  });
}

/**
 * COORD_ANULAR_GSA { token, idGsa, motivo, restaurar }. Un gas duplicado (o del paciente equivocado) sale de
 * Exámenes, de la hoja de registro y del celular. Solo se anula lo que está «ok»; restaurar lo devuelve a «ok».
 * El DETALLE guarda quién, cuándo y por qué (la constancia también queda en la auditoría).
 */
function coordAnularGsa(datos) {
  return conLock(function () {
    try {
      const g = coordExigirSesion(datos && datos.token);
      if (!g.ok) return g;
      const id = String((datos && datos.idGsa) || '');
      const fila = id ? repoBuscarPorId('GSA_IMPORTADAS', 'ID_GSA', id) : null;
      if (!fila) return err('Ese examen no está en el RCE.', ERR.NO_ENCONTRADO);
      const restaurar = !!(datos && datos.restaurar);
      const motivo = restaurar ? (_coordMotivo(datos && datos.motivo) || 'Restaurado') : _coordMotivo(datos && datos.motivo);
      if (!motivo) return err('Elige por qué se anula.', ERR.VALIDACION);
      const estado = String(fila.ESTADO || '');
      if (restaurar ? estado !== 'anulado' : estado !== 'ok') return err(restaurar ? 'Ese examen no está anulado.' : 'Solo se anula un examen que se está mostrando.', ERR.VALIDACION);
      const sello = (restaurar ? 'restaurado' : 'anulado') + ' por ' + g.firma + ' ' + _tsAhora() + ': ' + motivo;
      const det = (String(fila.DETALLE || '') + (fila.DETALLE ? ' · ' : '') + sello).slice(-480);
      repoActualizar('GSA_IMPORTADAS', 'ID_GSA', id, { ESTADO: restaurar ? 'ok' : 'anulado', DETALLE: det });
      _pulseAuditar(g.firma, restaurar ? 'COORD_RESTAURAR_GSA' : 'COORD_ANULAR_GSA', id + ' · ' + String(fila.FECHA || '').slice(0, 10) + ' ' + String(fila.HORA || '') + ' · ' + motivo.slice(0, 80));
      return ok({ idGsa: id, estado: restaurar ? 'ok' : 'anulado', firma: g.firma });
    } catch (e) { return err('coordAnularGsa: ' + e.message, ERR.INTERNO, e); }
  });
}

/** Lo que se puede corregir en un control, con su rango (los mismos del celular). Lo calculado se recalcula solo. */
var COORD_VALORES_EDITABLES = {
  KAP_FC: [20, 250], KAP_PAS: [40, 300], KAP_PAD: [15, 200], VENT_SPO2: [50, 100], SED_SAS: [1, 7],
  VENT_VT: [80, 2000], VENT_FLUJO: [0, 80], VENT_TI: [0.2, 5], VENT_FR: [0, 70],
  VENT_PEEP: [0, 30], VENT_EPAP: [0, 30], VENT_PS: [0, 60], VENT_IPAP: [0, 60],
  VENT_PMAX: [0, 80], VENT_PMEDIA: [0, 50], VENT_PPL: [0, 60], VENT_AUTOPEEP: [0, 30], CALC_CESR: [5, 200],
  VENT_FIO2: [21, 100], VENT_MODO: 'lista', RESP_SECR_QTY: ['escasa', 'moderada', 'abundante', 'auto'],
};

/** Recalcula lo derivado de los valores corregidos (la misma fisiología del celular). */
function _coordRecalcular(d, antes) {
  const n = function (k) { const x = parseFloat(String(d[k] == null ? '' : d[k]).replace(',', '.')); return isFinite(x) ? x : null; };
  const r1 = function (x) { return Math.round(x * 10) / 10; };
  const pas = n('KAP_PAS'), pad = n('KAP_PAD');
  if (pas !== null && pad !== null) d.KAP_PAM = Math.round((pas + 2 * pad) / 3); else delete d.KAP_PAM;
  const ppl = n('VENT_PPL'), peep = n('VENT_PEEP') !== null ? n('VENT_PEEP') : n('VENT_EPAP'), ap = n('VENT_AUTOPEEP') || 0;
  if (ppl !== null && peep !== null && ppl - (peep + ap) > 0) d.CALC_DP = r1(ppl - (peep + ap)); else delete d.CALC_DP;
  const vt = n('VENT_VT'), vt0 = parseFloat(antes.VENT_VT), mlkg0 = parseFloat(antes.CALC_ML_KG);
  if (vt === null) delete d.CALC_ML_KG;
  else if (isFinite(vt0) && vt0 > 0 && isFinite(mlkg0)) d.CALC_ML_KG = r1(mlkg0 * vt / vt0);   // el peso ideal es el mismo
  const fr = n('VENT_FR');
  if (d.CALC_VOL_MIN !== undefined) { if (fr !== null && vt !== null) d.CALC_VOL_MIN = r1(fr * vt / 1000); else delete d.CALC_VOL_MIN; }
  if (d.CALC_TOBIN !== undefined) { if (fr !== null && vt) d.CALC_TOBIN = Math.round(fr / (vt / 1000)); else delete d.CALC_TOBIN; }
  return d;
}

/**
 * COORD_CORREGIR_VALOR { token, idControl, cambios: { CAMPO: valor | '' } }. Corrige valores de un control como en
 * una planilla. El valor que mandó el celular queda en DATOS_JSON._corr[CAMPO].a (se corrige, no se borra) y la
 * celda se ve con ✎ para todos. Volver al valor original quita la marca.
 */
function coordCorregirValorKaptus(datos) {
  return conLock(function () {
    try {
      const g = coordExigirSesion(datos && datos.token);
      if (!g.ok) return g;
      const id = String((datos && datos.idControl) || '');
      const fila = id ? repoBuscarPorId('KAPTUS_CONTROLES', 'ID_CONTROL', id) : null;
      if (!fila) return err('Ese control no está en el RCE.', ERR.NO_ENCONTRADO);
      if (String(fila.ESTADO || '') === 'anulado') return err('El control está anulado: restáuralo antes de corregirlo.', ERR.VALIDACION);
      const cambios = (datos && datos.cambios && typeof datos.cambios === 'object') ? datos.cambios : {};
      const campos = Object.keys(cambios);
      if (!campos.length || campos.length > 6) return err('No hay nada que corregir.', ERR.VALIDACION);
      let d = {}; try { d = JSON.parse(fila.DATOS_JSON || '{}') || {}; } catch (e) { d = {}; }
      const antes = JSON.parse(JSON.stringify(d));
      const corr = (d._corr && typeof d._corr === 'object') ? d._corr : {};
      const nuevos = {}, previos = {};
      for (let i = 0; i < campos.length; i++) {
        const k = campos[i], regla = COORD_VALORES_EDITABLES[k];
        if (!regla) return err('Ese dato no se corrige aquí.', ERR.VALIDACION);
        const crudo = cambios[k];
        let val;
        if (crudo === '' || crudo === null || crudo === undefined) val = null;   // borrar un dato mal anotado
        else if (regla === 'lista') {
          val = String(crudo).trim().slice(0, 40);
          if (!/^[A-Za-zÁÉÍÓÚáéíóúÑñ0-9 /+.-]{1,40}$/.test(val)) return err('Elige una opción de la lista.', ERR.VALIDACION);
        } else if (Array.isArray(regla) && typeof regla[0] === 'string') {
          val = String(crudo).trim().toLowerCase();
          if (regla.indexOf(val) === -1) return err('Elige una opción de la lista.', ERR.VALIDACION);
        } else {
          val = parseFloat(String(crudo).replace(',', '.'));
          if (!isFinite(val)) return err('Escribe un número.', ERR.VALIDACION);
          if (val < regla[0] || val > regla[1]) return err('Fuera de rango (' + regla[0] + ' a ' + regla[1] + ').', ERR.VALIDACION);
        }
        const actual = d[k] === undefined ? null : d[k];
        if (String(actual) === String(val)) continue;
        previos[k] = actual;
        nuevos[k] = val;
        const orig = corr[k] ? corr[k].a : actual;
        if (String(orig) === String(val)) delete corr[k];               // volvió a lo que mandó el celular
        else corr[k] = { a: orig, f: g.firma, ts: _tsAhora() };
        if (val === null) delete d[k]; else d[k] = val;
      }
      if (!Object.keys(nuevos).length) return ok({ idControl: id, sinCambios: true });
      _coordRecalcular(d, antes);
      if (Object.keys(corr).length) d._corr = corr; else delete d._corr;
      // La copia idéntica escondida (toque doble) dejaría de ser idéntica y aparecería con el valor viejo.
      _coordGemelos(fila).forEach(function (gm) {
        repoActualizar('KAPTUS_CONTROLES', 'ID_CONTROL', String(gm.ID_CONTROL), { ESTADO: 'anulado' });
        _coordMarcaKaptus(gm, gm.HORA_TOMA, g.firma, { corrige: String(gm.ID_CONTROL), objeto: 'control', anula: true, previo: String(gm.ESTADO || 'vigente'), en: String(gm.HORA_TOMA || '').slice(0, 16), motivo: 'Copia de ' + id });
      });
      repoActualizar('KAPTUS_CONTROLES', 'ID_CONTROL', id, { DATOS_JSON: JSON.stringify(d) });
      _coordMarcaKaptus(fila, fila.HORA_TOMA, g.firma, { corrige: id, objeto: 'control', valores: JSON.stringify(nuevos).slice(0, 300), antes: JSON.stringify(previos).slice(0, 300), en: String(fila.HORA_TOMA || '').slice(0, 16), motivo: 'Corrección de valor' });
      _pulseAuditar(g.firma, 'COORD_CORREGIR_VALOR', id + ' · ' + String(fila.HORA_TOMA || '') + ' · cama ' + fila.ID_CAMA + ' · ' +
        Object.keys(nuevos).map(function (k) { return k + ' ' + previos[k] + '→' + nuevos[k]; }).join(', ').slice(0, 200));
      const out = _kaptusControlesDeFilas([Object.assign({}, fila, { DATOS_JSON: JSON.stringify(d) })])[0];
      return ok({ idControl: id, control: out, firma: g.firma });
    } catch (e) { return err('coordCorregirValorKaptus: ' + e.message, ERR.INTERNO, e); }
  });
}

/**
 * Lo anulado de un episodio, solo para la vista de Coordinación (tachado, con «Restaurar»). Cada uno lleva quién,
 * cuándo y por qué, sacado de su marca. Los que solo miran nunca lo reciben.
 */
function _kaptusAnuladosDeFilas(kc, ke) {
  const parse = function (s) { try { return JSON.parse(s || '') || {}; } catch (e) { return {}; } };
  const porObj = {};
  ke.forEach(function (f) {
    const cod = String(f.CODIGO || '');
    if (cod !== 'CORRECCION' && cod !== 'ANULACION') return;
    const d = parse(f.DATOS_JSON);
    const obj = String(cod === 'ANULACION' ? (d.anula || '') : (d.corrige || ''));
    if (!obj || (cod === 'CORRECCION' && d.anula !== true)) return;
    const ts = String(f.RECIBIDO_EN || '');
    if (!porObj[obj] || ts >= porObj[obj].en) porObj[obj] = { motivo: String(d.motivo || ''), firma: String(f.FIRMA || ''), en: ts };
  });
  const controles = _kaptusControlesDeFilas(kc.filter(function (f) { return String(f.ESTADO || '') === 'anulado'; }), true)
    .map(function (c) { c.anul = porObj[c.ID_CONTROL] || null; return c; });
  const vivos = ke.filter(function (f) { const c = String(f.CODIGO || ''); return String(f.ESTADO || '') === 'anulado' && c !== 'CORRECCION' && c !== 'ANULACION' && c !== 'SUPERVISION_SUCCION'; })
    .map(function (f) { return Object.assign({}, f, { ESTADO: '' }); });
  const eventos = _kaptusEventosDeFilas(vivos).map(function (x) { x.anul = porObj[x.ID_EVENTO] || null; return x; });
  return { controles: controles, eventos: eventos };
}

/**
 * COORD_ANULADOS { token, pid }: lo anulado del episodio (controles, eventos y gases) para pintar tachado en el
 * modo edición. Exige la sesión: lo anulado no lo ve quien solo mira.
 */
function coordAnuladosEpisodio(datos) {
  try {
    const g = coordExigirSesion(datos && datos.token);
    if (!g.ok) return g;
    const pid = String((datos && datos.pid) || '');
    if (!pid) return err('Falta el episodio.', ERR.VALIDACION);
    let kc = [], ke = [], gs = [];
    try { kc = repoLeerTodos('KAPTUS_CONTROLES', 'PATIENT_ID', pid); } catch (e) { /* sin hoja */ }
    try { ke = repoLeerTodos('KAPTUS_EVENTOS', 'PATIENT_ID', pid); } catch (e) { /* sin hoja */ }
    try { gs = repoLeerTodos('GSA_IMPORTADAS', 'PATIENT_ID', pid).filter(function (x) { return String(x.ESTADO) === 'anulado'; }); } catch (e) { /* sin hoja */ }
    const a = _kaptusAnuladosDeFilas(kc, ke);
    return ok({ controles: a.controles, eventos: a.eventos, gsa: gs, firma: g.firma });
  } catch (e) { return err('coordAnuladosEpisodio: ' + e.message, ERR.INTERNO, e); }
}

/** Datos de un evento: solo valores simples, cortos, nunca un RUT. */
function _kaptusDatosEvento(datos) {
  const out = {};
  if (!datos || typeof datos !== 'object') return out;
  Object.keys(datos).slice(0, 30).forEach(function (k) {
    if (!/^[A-Za-z0-9_]{1,30}$/.test(k) || /^(nombre|rut|run|apellidos?)$/i.test(k)) return;
    const v = datos[k];
    if (typeof v === 'number' && isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string') { const s = v.trim().slice(0, k === 'descripcion' || k === 'texto' ? 140 : 80); if (s && !_PULSE_RE_RUT.test(s)) out[k] = s; }
  });
  return out;
}

/** Eventos de un episodio para la sábana (ordenados por hora). */
function kaptusEventosDeEpisodio(patientId) {
  if (!patientId) return [];
  let filas = [];
  try { filas = repoLeerTodos('KAPTUS_EVENTOS', 'PATIENT_ID', String(patientId)); } catch (e) { return []; }
  return _kaptusEventosDeFilas(filas);
}

/** Filas de KAPTUS_EVENTOS → lo que lee la sábana (también para la unidad completa). */
function _kaptusEventosDeFilas(filas) {
  const parse = function (s) { try { return JSON.parse(s || '') || {}; } catch (e) { return {}; } };
  // La supervisión de la pauta 22 evalúa a personas: no sale en ninguna vista del paciente (solo Coordinación, por mes).
  return filas.filter(function (f) { return String(f.ESTADO || '') !== 'anulado' && String(f.CODIGO || '') !== 'SUPERVISION_SUCCION'; }).map(function (f) {
    const datos = parse(f.DATOS_JSON);
    // 28-nov-2026 («unificar»): el celular manda la MISMA frase que muestra (datos.texto); el RCE la usa tal
    // cual, así un evento se llama igual en los dos lados. Los eventos viejos (sin texto) usan la lista.
    const nombre = String(f.CODIGO) === 'NOTA' && datos.descripcion ? String(datos.descripcion)
      : String(f.CODIGO) === 'APK' ? (datos.resultado === 'NO_CUMPLE' ? 'APK no cumple' : 'APK cumple')
      : datos.texto ? String(datos.texto)
      : (KAPTUS_EVENTOS[String(f.CODIGO)] || String(f.CODIGO));
    return {
      ID_EVENTO: String(f.ID_EVENTO), CODIGO: String(f.CODIGO), NOMBRE: nombre,
      HORA: String(f.HORA), TURNO_KEY: String(f.TURNO_KEY), FIRMA: String(f.FIRMA || ''), datos: datos,
    };
  }).sort(function (a, b) { return a.HORA.localeCompare(b.HORA); });
}

/**
 * Desde el editor, UNA vez: genera la llave del enlace y la imprime para
 * copiarla en las Propiedades del script de KAPTUS (RCE_TOKEN). No se
 * escribe en ninguna hoja. Volver a correrla cambia la llave (y corta el
 * enlace hasta copiar la nueva).
 */
function kaptusGenerarLlaveEnlace() {
  const llave = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('KAPTUS_SERVIDOR_TOKEN', llave);
  console.log('Llave del enlace RCE by Kaptus (cópiala en Kaptus → Configuración del proyecto → Propiedades del script → RCE_TOKEN):');
  console.log(llave);
  console.log('Y en RCE_URL, la dirección /exec de este RCE. Después enciende CONFIG.KAPTUS_ENLACE_ACTIVO = TRUE.');
}

// ─────────────────────────────────────────────────────────────────────────────
// 📝 Historia para la entrega (RCE by Kaptus, 22-nov-2026)
// ─────────────────────────────────────────────────────────────────────────────
// Diego copia el resumen de la historia clínica desde ALMA y lo pega aquí; el
// teléfono lo muestra en la Entrega (cara de atrás de la tarjeta). Reglas:
//   · Hasta HISTORIA_MAX letras; puede ser un punteo.
//   · Se guarda SIN nombre ni RUT: el RCE los conoce de la ficha y los
//     reemplaza antes de escribir (más cualquier texto con forma de RUT).
//   · Es del episodio: viaja con los traslados (se copia la fila) y se borra
//     al egreso (_limpiarCamaInterno).
//   · Al teléfono llega por el servidor de Kaptus, con la llave del enlace, y
//     ninguno de los dos la guarda.

// 24-nov-2026 (Diego: «600 caracteres se hace muy corto»). 25-nov-2026: «a 1000 letras».
// 29-nov-2026 (Diego: «mil palabras es muy poco, que sea texto libre»): el tope solo protege la celda de
// la planilla (50 000 caracteres).
var HISTORIA_MAX = 20000;
var _RE_RUT_TEXTO = /\b\d{1,2}\.?\d{3}\.?\d{3}\s*-?\s*[\dkK]\b/g;

/** Quita el nombre (completo y cada parte de 3+ letras) y cualquier RUT. */
function _historiaAnonima(texto, cama) {
  var t = String(texto || '').replace(/\r\n?/g, '\n');
  t = t.replace(_RE_RUT_TEXTO, '');
  var nombre = String((cama && cama.NOMBRE) || '').trim();
  if (nombre) {
    var esc = function (x) { return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
    t = t.replace(new RegExp(esc(nombre), 'gi'), 'Paciente');
    nombre.split(/\s+/).filter(function (p) { return p.length >= 3; }).forEach(function (p) {
      t = t.replace(new RegExp('(^|[^A-Za-zÁÉÍÓÚÑáéíóúñü])' + esc(p) + '(?=$|[^A-Za-zÁÉÍÓÚÑáéíóúñü])', 'gi'), '$1Paciente');
    });
    t = t.replace(/Paciente(\s+Paciente)+/g, 'Paciente');
  }
  return t.replace(/,\s*,/g, ',').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * GUARDAR_HISTORIA_ENTREGA: { idCama, texto, firma }. Texto vacío = borrarla.
 * Devuelve el texto tal como quedó guardado (ya sin nombre ni RUT).
 */
function guardarHistoriaEntrega(datos, ctx) {
  ctx = ctx || {};
  return conLock(function () {
    try {
      var id = String((datos && datos.idCama) || '');
      var cama = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', id);
      if (!cama || !esVerdadero(cama.OCUPADA)) return err('La cama no tiene paciente.', ERR.VALIDACION);
      // La firma NO se pide (25-nov-2026): llega la del colega asignado a la cama o la última usada.
      var firma = String((datos && datos.firma) || '').trim().toUpperCase().slice(0, 8);
      var texto = _historiaAnonima(datos && datos.texto, cama);
      if (texto.length > HISTORIA_MAX) return err('La historia pasa de ' + HISTORIA_MAX + ' letras: acórtala.', ERR.VALIDACION);
      repoActualizar('CAMAS_ESTADO', 'ID_CAMA', id, {
        HISTORIA_ENTREGA: texto, HISTORIA_FIRMA: texto ? firma : '', HISTORIA_FECHA: texto ? hoyISO() : '',
      });
      SpreadsheetApp.flush();
      return ok({ idCama: id, texto: texto, firma: texto ? firma : '', fecha: texto ? hoyISO() : '' });
    } catch (e) { return err('guardarHistoriaEntrega: ' + e.message, ERR.INTERNO, e); }
  });
}

/**
 * accion 'guardarHistoria' (servidor de Kaptus → RCE, 26-nov-2026). Diego: «la historia se puede dictar
 * en cualquier momento; de hecho es mejor después, porque uno está preocupado más de controlar».
 * cuerpo: { token, autor (correo), firma (iniciales), cama, texto }. Pasa por el MISMO guardado del PC
 * (guardarHistoriaEntrega: candado, tope de letras y limpieza de nombre y RUT). Manda la última que se
 * guarda, venga del PC o del celular. Un texto vacío NO borra: desde el celular no se borra una historia.
 */
function kaptusGuardarHistoria(cuerpo) {
  var llave = PropertiesService.getScriptProperties().getProperty('KAPTUS_SERVIDOR_TOKEN');
  if (!llave || !kaptusEnlaceActivo()) return { ok: false, error: 'ENLACE_APAGADO' };
  if (String((cuerpo && cuerpo.token) || '') !== llave) return { ok: false, error: 'TOKEN_INVALIDO' };
  var n = parseInt(cuerpo && cuerpo.cama, 10);
  if (!(n > 0)) return { ok: false, error: 'CAMA_INVALIDA' };
  var texto = String((cuerpo && cuerpo.texto) || '').trim();
  if (!texto) return { ok: false, error: 'HISTORIA_VACIA' };
  if (texto.length > HISTORIA_MAX) return { ok: false, error: 'HISTORIA_LARGA' };
  var firma = _kaptusFirmaDe({ autor: cuerpo.autor, firma: cuerpo.firma }, _kaptusFirmasPorCorreo());
  var r = guardarHistoriaEntrega({ idCama: String(n), firma: firma, texto: texto }, {});
  if (!r || r.ok === false) return { ok: false, error: /no tiene paciente/i.test(String((r && r.error) || '')) ? 'CAMA_VACIA' : 'NO_SE_GUARDO' };
  _pulseAuditar('KAPTUS', 'KAPTUS_HISTORIA', 'cama ' + n + ' · ' + firma + ' · ' + r.data.texto.length + ' letras');
  return { ok: true, cama: n, texto: r.data.texto, firma: r.data.firma, fecha: r.data.fecha };
}

/**
 * accion 'historiasEntrega' (servidor de Kaptus → RCE): { token, camas:[n] }.
 * Responde { ok, historias:[{cama, texto, firma, fecha}] } solo de camas ocupadas
 * con historia. Misma llave e interruptor que el envío inmediato.
 */
function kaptusHistoriasEntrega(cuerpo) {
  var llave = PropertiesService.getScriptProperties().getProperty('KAPTUS_SERVIDOR_TOKEN');
  if (!llave || !kaptusEnlaceActivo()) return { ok: false, error: 'ENLACE_APAGADO' };
  if (String((cuerpo && cuerpo.token) || '') !== llave) return { ok: false, error: 'TOKEN_INVALIDO' };
  var camas = Array.isArray(cuerpo && cuerpo.camas) ? cuerpo.camas.slice(0, 40) : [];
  var historias = [];
  var porCama = {}, pids = {};
  camas.forEach(function (n) {
    var id = String(parseInt(n, 10));
    if (!/^\d+$/.test(id)) return;
    var c = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', id);
    if (!c || !esVerdadero(c.OCUPADA) || !c.PATIENT_ID) return;
    porCama[id] = c; pids[String(c.PATIENT_ID)] = id;
  });
  // v7.15: el pendiente y el plan de la ÚLTIMA evolución de cada paciente viajan con la historia
  // («Para el que llega» en la Entrega del celular). Una sola lectura para todas las camas.
  var ultima = {};
  try {
    repoLeerFiltrado('EVOLUCIONES', 'PATIENT_ID', function (v) { return pids[String(v).trim()] !== undefined; }).forEach(function (e) {
      var pid = String(e.PATIENT_ID).trim();
      if (!ultima[pid] || String(e.TURNO_KEY) > String(ultima[pid].TURNO_KEY)) ultima[pid] = e;
    });
  } catch (e) { /* sin evoluciones: solo la historia */ }
  Object.keys(porCama).forEach(function (id) {
    var c = porCama[id];
    var e = ultima[String(c.PATIENT_ID)] || {};
    var pend = [];
    try { pend = (JSON.parse(e.PLAN_PENDIENTES || '[]') || []).map(function (x) { return _historiaAnonima(x, c).slice(0, 140); }).filter(Boolean).slice(0, 8); } catch (x) { pend = []; }
    var plan = _historiaAnonima(e.PLAN_PLANES || '', c).slice(0, 400);
    var texto = _historiaAnonima(c.HISTORIA_ENTREGA, c).slice(0, HISTORIA_MAX);
    if (!texto && !pend.length && !plan) return;
    historias.push({ cama: Number(id), texto: texto, firma: String(c.HISTORIA_FIRMA || ''), fecha: String(c.HISTORIA_FECHA || ''),
      pendientes: pend, plan: plan, turnoPlan: String(e.TURNO_KEY || '') });
  });
  // 👤 Nombre y edad (24-nov-2026, Diego: «dejemos que todos vean el nombre por mientras… luego lo
  // adaptamos a privacidad»). Viajan al teléfono, que los tiene solo en memoria; el servidor de
  // Kaptus no los guarda. NUNCA el RUT. Se apaga con CONFIG.KAPTUS_NOMBRES_CELULAR = FALSE.
  // 🖼️🧪 RUT (28-nov-2026, Diego: «cobas y Synapse copian el RUT que alimentamos al RCE»): viaja igual que
  // el nombre, solo para que los botones de Synapse y cobas del celular lo copien. El teléfono lo tiene
  // solo en memoria. Se apaga con CONFIG.KAPTUS_RUT_CELULAR = FALSE (o sin SYNAPSE_URL ni LIS_URL).
  var pacientes = [];
  var conNombres = String(leerConfig('KAPTUS_NOMBRES_CELULAR', 'TRUE') || 'TRUE').trim().toUpperCase() !== 'FALSE';
  var enlaces = { synapse: String(leerConfig('SYNAPSE_URL', '') || '').trim(), lis: String(leerConfig('LIS_URL', '') || '').trim() };
  var conRut = String(leerConfig('KAPTUS_RUT_CELULAR', 'TRUE') || 'TRUE').trim().toUpperCase() !== 'FALSE' && !!(enlaces.synapse || enlaces.lis);
  if (conNombres || conRut) {
    Object.keys(porCama).forEach(function (id) {
      var c = porCama[id], nombre = conNombres ? String(c.NOMBRE || '').trim().slice(0, 80) : '';
      var rut = conRut && rutValido(String(c.RUT || '')) ? String(c.RUT).trim().slice(0, 14) : '';
      if (!nombre && !rut) return;
      var edad = parseInt(c.EDAD, 10);
      var p = { cama: Number(id), nombre: nombre, edad: conNombres && edad >= 0 && edad <= 120 ? edad : null };
      // 30-nov-2026 (Diego): la lista del médico es la misma del «Listado de pacientes» del Registro: diagnóstico,
      // fecha de ingreso y días de estadía contados COMO EL RCE (calendario, el día de ingreso es el 0).
      if (conNombres) {
        var dx = String(c.DIAGNOSTICO || '').trim().slice(0, 160);
        var ing = String(c.TS_INGRESO || '').slice(0, 16) || String(_statISO(c.FECHA_INGRESO) || '').slice(0, 10);
        if (dx) p.diagnostico = dx;
        if (ing) p.ingreso = ing;
        if (c.FECHA_INGRESO) { try { var dd = diasEntre(c.FECHA_INGRESO, hoyISO()); if (isFinite(dd)) p.dias = dd; } catch (e) { /* sin fecha */ } }
      }
      if (rut) p.rut = rut;
      pacientes.push(p);
    });
  }
  _pulseAuditar('KAPTUS', 'KAPTUS_HISTORIAS', historias.length + ' historias leídas (' + camas.length + ' camas pedidas)' + (pacientes.length ? ' · ' + pacientes.length + ' nombres' : '') + (conRut ? ' · con RUT para Synapse/cobas' : ''));
  var res = { ok: true, historias: historias, pacientes: pacientes, censo: _kaptusCenso(camas) };
  if (conRut) res.enlaces = enlaces;
  return res;
}

/**
 * 🔁 Censo de camas para el celular (28-nov-2026, Diego: «todo lo que se haga en un lado se ve en el otro»).
 * Por cada cama pedida: si está ocupada, el episodio (PATIENT_ID, un id al azar), la hora del ingreso, la
 * vía aérea con su tubo y desde cuándo, y sexo, talla y edad. Con esto el celular refleja lo hecho en el
 * RCE: un ingreso, un alta, un cambio de cama y un cambio de vía aérea. Sin nombre ni RUT (van aparte).
 */
function _kaptusCenso(camas) {
  var out = [];
  (camas || []).forEach(function (n) {
    var id = String(parseInt(n, 10));
    if (!/^\d+$/.test(id)) return;
    var c = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', id);
    if (!c) return;
    if (!esVerdadero(c.OCUPADA) || !c.PATIENT_ID) { out.push({ cama: Number(id), ocupada: false }); return; }
    if (typeof _espejoVigente_ === 'function') c = _espejoVigente_(c);   // 📅 TS_DATOS_VA del paciente anterior no viaja
    var va = String(c.VIA_AEREA || 'Natural');
    var ts = function (x) { var t = String(x || '').slice(0, 16); return _KAPTUS_RE_TS.test(t) ? t : (/^\d{4}-\d{2}-\d{2}$/.test(String(x || '').slice(0, 10)) ? String(x).slice(0, 10) + ' 00:00' : ''); };
    var edad = parseInt(c.EDAD, 10);
    var dia = function (x) { var d = _statISO(x) || String(x || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : ''; };
    out.push({
      cama: Number(id), ocupada: true, pid: String(c.PATIENT_ID), ingreso: ts(c.TS_INGRESO) || ts(c.FECHA_INGRESO),
      va: va, calibre: String(va === 'TOT' ? (c.TOT_NUMERO || '') : va === 'TQT' ? (c.TQT_CALIBRE || '') : '').slice(0, 6),
      cm: String(va === 'TOT' ? (c.TOT_CM_LABIO || '') : '').slice(0, 6), vaDesde: ts(c.TS_INICIO_VA) || ts(c.FECHA_INICIO_VA),
      // 30-nov-2026 (ida y vuelta): tipo de cánula, días de vía aérea previos a la UCI y cuándo el RCE cambió el tubo.
      tqtTipo: String(va === 'TQT' ? (c.TQT_TIPO || '') : '').slice(0, 40), vaPrevDias: parseInt(c.VA_PREV_DIAS, 10) || 0, tsDatosVa: ts(c.TS_DATOS_VA),
      metas: _metasLeer(c.METAS_JSON), tsMetas: ts(c.TS_METAS),
      sexo: ['M', 'F'].indexOf(String(c.SEXO || '')) !== -1 ? String(c.SEXO) : '', talla: parseInt(c.TALLA_CM, 10) || null,
      edad: edad >= 0 && edad <= 120 ? edad : null,
      // Fecha de etiqueta de cada filtro (28-nov-2026): editada en el RCE, vuelve al celular.
      filtros: { hme: dia(c.DISP_HME_FECHA), tc: dia(c.DISP_TC_FECHA), hepa: dia(c.DISP_HEPA_FECHA) },
      // 6-dic-2026: residente a cargo de ESTE episodio (R1, R2…), para ordenar las tarjetas del médico. Vacío si no hay.
      residente: /^R\d{1,2}$/.test(String(c.RESIDENTE || '').trim().toUpperCase()) ? String(c.RESIDENTE).trim().toUpperCase() : '',
    });
  });
  return out;
}

/**
 * accion 'egresoKaptus' (servidor de Kaptus → RCE), 28-nov-2026: el alta dada en el celular también da de
 * alta en el RCE. Solo si la cama tiene EL MISMO episodio que el celular conoce (pid): un alta no puede
 * archivar a otro paciente. Las mediciones de egreso (MRC, FSS…) quedan en blanco: el RCE las ofrece después.
 * cuerpo: { token, autor, firma?, cama, pid, destino }. Responde { ok, estado: 'egresado'|'ya_estaba' }.
 */
var _KAPTUS_DEST_MOTIVO = {
  'Medicina': 'Traslado a sala', 'Cirugía': 'Traslado a sala', 'Traumatología': 'Traslado a sala', 'Neurología/Neurocirugía': 'Traslado a sala',
  'Pediatría': 'Traslado a sala', 'Pensionado': 'Traslado a sala', 'Psiquiatría': 'Traslado a sala', 'UGA': 'Traslado a sala', 'UTI': 'Traslado a sala',
  'Domicilio': 'Alta a domicilio', 'ELEAM': 'Traslado a otro establecimiento', 'Otro hospital': 'Traslado a otro establecimiento',
  'Anatomía patológica': 'Fallecimiento', 'Fallecimiento (anatomía patológica)': 'Fallecimiento',
};
function kaptusEgreso(cuerpo) {
  var llave = PropertiesService.getScriptProperties().getProperty('KAPTUS_SERVIDOR_TOKEN');
  if (!llave || !kaptusEnlaceActivo()) return { ok: false, error: 'ENLACE_APAGADO' };
  if (String((cuerpo && cuerpo.token) || '') !== llave) return { ok: false, error: 'TOKEN_INVALIDO' };
  var n = String(parseInt(cuerpo.cama, 10));
  var pid = String(cuerpo.pid || '');
  if (!pid) return { ok: false, error: 'SIN_VINCULO' };
  var c = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', n);
  if (!c) return { ok: false, error: 'CAMA_INVALIDA' };
  if (!esVerdadero(c.OCUPADA) || String(c.PATIENT_ID || '') !== pid) {
    // Ya no está en esa cama: o ya se dio de alta, o lo cambiaron de cama en el RCE. No se toca nada.
    var enOtra = repoLeerTodos('CAMAS_ESTADO').filter(function (x) { return esVerdadero(x.OCUPADA) && String(x.PATIENT_ID || '') === pid; })[0];
    return enOtra ? { ok: false, error: 'EN_OTRA_CAMA', cama: Number(enOtra.ID_CAMA) } : { ok: true, estado: 'ya_estaba' };
  }
  var destino = String(cuerpo.destino || '').trim();
  var destRce = destino === 'Fallecimiento (anatomía patológica)' ? 'Anatomía patológica' : destino;
  var motivo = _KAPTUS_DEST_MOTIVO[destino] || 'Traslado a sala';
  var firma = _kaptusFirmaDe({ autor: cuerpo.autor, firma: cuerpo.firma }, _kaptusFirmasPorCorreo());
  var r = darAltaPaciente({ idCama: n, motivoEgreso: motivo, destinoEgreso: destRce, firmaKine: firma, observaciones: 'Alta registrada desde Kaptus', turno: turnoLogicoServidor(hoyISO(), _horaAhora()).turno }, { firma: firma, email: '' });
  if (!r || r.ok === false) return { ok: false, error: 'NO_SE_EGRESO', detalle: String((r && r.error) || '').slice(0, 200) };
  _pulseAuditar('KAPTUS', 'KAPTUS_EGRESO', 'cama ' + n + ' egresada desde el celular · ' + destRce);
  return { ok: true, estado: 'egresado' };
}

/** «UCI-03» o «3» → 3. */
function _kaptusNumCama(x) {
  const m = /(\d+)\s*$/.exec(String(x || ''));
  return m ? parseInt(m[1], 10) : NaN;
}

/**
 * Un cambio de cama de Kaptus en el RCE: lo mismo que «mover a cama vacía». Se aplica una sola
 * vez: si el paciente ya está en la cama nueva (reintento, o lo movieron a mano en el RCE), no se
 * hace nada y se da por recibido.
 * @return {{ok:boolean, motivo?:string}}
 */
function _kaptusAplicarTraslado(it, nCamas, firmas) {
  const datos = it.datos || {};
  const desde = _kaptusNumCama(datos.desde), hasta = _kaptusNumCama(datos.hasta);
  if (!(desde >= 1 && desde <= nCamas + KAPTUS_CAMAS_PRUEBA) || !(hasta >= 1 && hasta <= nCamas + KAPTUS_CAMAS_PRUEBA) || desde === hasta) return { ok: false, motivo: 'TRASLADO_CAMAS_INVALIDAS' };
  const O = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(desde)) || {};
  const D = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(hasta)) || {};
  const ocupada = function (c) { return esVerdadero(c.OCUPADA) && !!c.PATIENT_ID; };
  // 1-dic-2026: con el episodio, nunca se mueve a OTRO paciente que hoy ocupe la cama de origen.
  const pid = String(it.pid || '');
  if (pid) {
    if (String(D.PATIENT_ID || '') === pid && ocupada(D)) return { ok: true, yaEstaba: true };
    if (String(O.PATIENT_ID || '') !== pid) return { ok: false, motivo: 'TRASLADO_OTRO_PACIENTE' };
  }
  if (!ocupada(O) && ocupada(D)) return { ok: true, yaEstaba: true };
  if (!ocupada(O)) return { ok: false, motivo: 'TRASLADO_ORIGEN_VACIA' };
  if (ocupada(D)) return { ok: false, motivo: 'TRASLADO_DESTINO_OCUPADA' };
  const firma = _kaptusFirmaDe(it, firmas);
  const r = moverACamaVacia(String(desde), String(hasta), { firma: firma, email: '' });
  return r && r.ok ? { ok: true } : { ok: false, motivo: 'TRASLADO_FALLO' };
}

/** Cuántos controles de Kaptus (vigentes) tiene un episodio en un turno: cada uno es una KTR. */
function kaptusControlesDelTurno(patientId, turnoKey) {
  if (!patientId || !turnoKey) return 0;
  try {
    // 8-dic-2026: las copias del toque doble cuentan una vez (misma regla que la sábana, _kaptusControlesDeFilas).
    return _kaptusControlesDeFilas(repoLeerTodos('KAPTUS_CONTROLES', 'PATIENT_ID', String(patientId))
      .filter(function (f) { return String(f.TURNO_KEY) === String(turnoKey); })).length;
  } catch (e) { return 0; }
}

// ─────────────────────────────────────────────────────────────────────────────
// ✏️ Identificación sin abrir el formulario (v7.15, 23-nov-2026, Diego)
// ─────────────────────────────────────────────────────────────────────────────
// Un paciente se ingresa a veces como «cama 1» y después se corrige el nombre. Hasta ahora eso
// obligaba a abrir el formulario y guardar la evolución a medio turno. Esto escribe SOLO la
// identificación del episodio en CAMAS_ESTADO; no toca ninguna evolución.
function guardarIdentificacion(datos, ctx) {
  ctx = ctx || {};
  return conLock(function () {
    try {
      var id = String((datos && datos.idCama) || '');
      var cama = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', id);
      if (!cama || !esVerdadero(cama.OCUPADA)) return err('La cama no tiene paciente.', ERR.VALIDACION);
      var nombre = String((datos && datos.nombre) || '').trim().slice(0, 80);
      var rut = String((datos && datos.rut) || '').trim();
      var edad = String((datos && datos.edad) != null ? datos.edad : '').trim();
      var sexo = String((datos && datos.sexo) || '').trim();
      var diag = String((datos && datos.diagnostico) || '').trim().slice(0, 200);
      if (!nombre) return err('El nombre no puede quedar vacío.', ERR.VALIDACION);
      if (rut && typeof rutValido === 'function' && !rutValido(rut)) return err('El RUT no es válido (revisa el dígito verificador).', ERR.VALIDACION);
      if (edad && !(/^\d{1,3}$/.test(edad) && +edad <= 120)) return err('Revisa la edad.', ERR.VALIDACION);
      if (sexo && ['M', 'F'].indexOf(sexo) === -1) return err('Sexo: M o F.', ERR.VALIDACION);
      // 16-dic-2026 (Manuel): la talla también se corrige aquí. Vacía = no se toca (como la edad).
      var talla = String((datos && datos.talla) != null ? datos.talla : '').trim().replace(',', '.');
      if (talla && !(/^\d{2,3}(\.\d)?$/.test(talla) && +talla >= 100 && +talla <= 230)) return err('Revisa la talla (100 a 230 cm).', ERR.VALIDACION);
      var cambios = { NOMBRE: nombre, RUT: rut, DIAGNOSTICO: diag };
      // 2-dic-2026: código del paciente del hospital y residente a cargo (solo si vienen en el pedido).
      if (datos && datos.codHospital !== undefined) cambios.COD_HOSPITAL = String(datos.codHospital || '').trim().slice(0, 20);
      if (datos && datos.residente !== undefined) cambios.RESIDENTE = String(datos.residente || '').trim().toUpperCase().slice(0, 6);
      if (edad) cambios.EDAD = +edad;
      if (sexo) cambios.SEXO = sexo;
      if (talla) cambios.TALLA_CM = +talla;
      // El peso ideal sale de sexo y talla: si cambia cualquiera de los dos, se recalcula.
      if (talla || sexo) {
        var pi = calcularPI(cambios.SEXO || cama.SEXO, cambios.TALLA_CM != null ? cambios.TALLA_CM : cama.TALLA_CM);
        if (pi) cambios.PESO_IDEAL_KG = pi;
      }
      repoActualizar('CAMAS_ESTADO', 'ID_CAMA', id, cambios);
      SpreadsheetApp.flush();
      return ok({ idCama: id, nombre: nombre, rut: rut, edad: cambios.EDAD != null ? cambios.EDAD : cama.EDAD, sexo: cambios.SEXO || cama.SEXO, diagnostico: diag,
        codHospital: cambios.COD_HOSPITAL != null ? cambios.COD_HOSPITAL : (cama.COD_HOSPITAL || ''), residente: cambios.RESIDENTE != null ? cambios.RESIDENTE : (cama.RESIDENTE || ''),
        talla: cambios.TALLA_CM != null ? cambios.TALLA_CM : (cama.TALLA_CM || ''), pesoIdeal: cambios.PESO_IDEAL_KG != null ? cambios.PESO_IDEAL_KG : (cama.PESO_IDEAL_KG || '') });
    } catch (e) { return err('guardarIdentificacion: ' + e.message, ERR.INTERNO, e); }
  });
}

/**
 * Clave para reconocer un equipo aunque cada sistema lo escriba distinto:
 * «Meckis 12» = «Mek 12» = «Mekics 12» · «PB 840 1» = «PB 1» · «V60 1» = «V60 Nº1» ·
 * «Airvo 2 n.º 3» = «Airvo2 Nº3» · «Servo U» = «Servo-u» · «PB 980 1» = «PB 980».
 */
function _eqClave(nombre) {
  let t = String(nombre || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/n\.?\s*[ºo°]\.?\s*/g, ' ').replace(/[-_]/g, ' ').replace(/\s+/g, ' ').trim();
  let m;
  if ((m = /^(meckis|mekics|mekic|mek)\s*(\d+)$/.exec(t))) return 'mek' + (+m[2]);
  if (/^pb\s*980(\s*\d+)?$/.test(t)) return 'pb980';
  if ((m = /^pb\s*840\s*(\d+)$/.exec(t)) || (m = /^pb\s*(\d+)$/.exec(t))) return 'pb' + (+m[1]);
  if ((m = /^airvo\s*2?\s+(\d+)$/.exec(t)) || (m = /^airvo2\s*(\d+)$/.exec(t))) return 'airvo' + (+m[1]);
  if (/^servo\s*u$/.test(t)) return 'servou';
  if ((m = /^([a-z]+)\s*(\d+)$/.exec(t.replace(/\s+(?=\d)/, ' ')))) return m[1] + (+m[2]);
  return t.replace(/\s+/g, '');
}

/**
 * Pone en la cama los equipos que Kaptus dice que están en la sala, y marca cuál está en uso.
 * Lo que el RCE tenía en esa cama y Kaptus ya no lista (solo VM, VNI y CNAF; los de apoyo no los
 * maneja Kaptus) pasa a PASILLO. Una lista vacía no cambia nada. Se mueve con el mismo «mover
 * varios» del tablero: valida el lote completo y deja la huella en MOVIMIENTOS_VM.
 * @return {{ok:boolean, avisos:string[]}}
 */
function _kaptusAplicarEquipos(cama, lista, firma) {
  const avisos = [];
  if (!Array.isArray(lista) || !lista.length) return { ok: true, avisos: avisos };
  let vms = [];
  try { vms = repoLeerTodos('VENTILADORES').filter(function (x) { return esVerdadero(x.ACTIVO); }); } catch (e) { return { ok: false, avisos: ['sin hoja de ventiladores'] }; }
  const porClave = {};
  vms.forEach(function (v) { porClave[_eqClave(v.NOMBRE)] = v; });
  const quiero = [];
  lista.slice(0, 8).forEach(function (q) {
    const v = porClave[_eqClave(q && q.equipo)];
    if (!v) { avisos.push('«' + String((q && q.equipo) || '') + '» no está en el inventario del RCE'); return; }
    quiero.push({ v: v, enUso: !!(q && q.enUso) });
  });
  const movs = [];
  quiero.forEach(function (q) {
    const yaEsta = q.v.UBIC_TIPO === 'CAMA' && String(q.v.UBIC_DETALLE) === cama;
    if (!yaEsta) movs.push({ idVm: q.v.ID_VM, tipo: 'CAMA', detalle: cama, enUso: q.enUso, motivo: 'Kaptus' });
  });
  // 🔧 28-nov-2026 (Diego): «los pacientes egresan y no se llevan su ventilador… el ventilador queda ahí».
  // Un VM que no viene en la lista del celular NO sale de la cama: queda SIN USO. Solo se va al pasillo si
  // a esa cama entra OTRO VM (se cambió: el RCE admite un solo VM por cama). Antes salía siempre, y un
  // paciente con vía aérea natural (cuya lista no trae el VM) dejaba la cama «sin ventilador».
  const entraOtroVm = quiero.some(function (q) { return _vmCategoria(q.v) === 'VM'; });
  const quedanSinUso = [];
  vms.forEach(function (v) {
    if (v.UBIC_TIPO !== 'CAMA' || String(v.UBIC_DETALLE) !== cama) return;
    const cat = _vmCategoria(v);
    if (['VM', 'VNI', 'CNAF'].indexOf(cat) === -1) return;
    if (quiero.some(function (q) { return q.v.ID_VM === v.ID_VM; })) return;
    if (cat === 'VM' && !entraOtroVm) { if (esVerdadero(v.EN_USO)) quedanSinUso.push(v.ID_VM); return; }
    movs.push({ idVm: v.ID_VM, tipo: 'PASILLO', motivo: 'Kaptus: ya no está en la sala' });
  });
  quedanSinUso.forEach(function (id) { repoActualizar('VENTILADORES', 'ID_VM', id, { EN_USO: false }); });
  if (movs.length) {
    const r = moverVentiladoresLote({ movimientos: movs }, { firma: firma, email: '' });
    if (!r || r.ok === false) { avisos.push('no se pudo mover: ' + String((r && r.error) || '')); return { ok: false, avisos: avisos }; }
  }
  // «En uso» de los que ya estaban en la cama (los que se movieron ya lo traen).
  quiero.forEach(function (q) {
    const yaEsta = q.v.UBIC_TIPO === 'CAMA' && String(q.v.UBIC_DETALLE) === cama;
    if (yaEsta && esVerdadero(q.v.EN_USO) !== q.enUso) repoActualizar('VENTILADORES', 'ID_VM', q.v.ID_VM, { EN_USO: q.enUso });
  });
  return { ok: true, avisos: avisos };
}

/**
 * accion 'inventarioEquipos' (servidor de Kaptus → RCE), 25-nov-2026. Diego: «no puedo guardar los VM…
 * tiene que tener integración con el panel del RCE». La sala en 8 bits del celular elige de ESTE
 * inventario, así el nombre que vuelve en CAMBIO_EQUIPOS es exactamente el del RCE (antes Kaptus usaba
 * su propio catálogo —«PB 840 2»— y el RCE lo descartaba por no existir).
 * Responde { ok, equipos:[{ nombre, categoria, ubicacion, cama, enUso, estado }] } — sin datos de pacientes.
 */
function kaptusInventarioEquipos(cuerpo) {
  var llave = PropertiesService.getScriptProperties().getProperty('KAPTUS_SERVIDOR_TOKEN');
  if (!llave || !kaptusEnlaceActivo()) return { ok: false, error: 'ENLACE_APAGADO' };
  if (String((cuerpo && cuerpo.token) || '') !== llave) return { ok: false, error: 'TOKEN_INVALIDO' };
  var equipos = [];
  try {
    repoLeerTodos('VENTILADORES').forEach(function (v) {
      if (!esVerdadero(v.ACTIVO) || !String(v.NOMBRE || '').trim()) return;
      var est = String(v.ESTADO || 'Operativo');
      if (/baja/i.test(est)) return;
      var tipo = String(v.UBIC_TIPO || 'BODEGA').toUpperCase();
      // 28-nov-2026: la ficha del celular muestra el n.º de serie y a qué unidad se prestó.
      equipos.push({ nombre: String(v.NOMBRE).trim(), categoria: _vmCategoria(v), ubicacion: tipo,
        cama: tipo === 'CAMA' ? parseInt(v.UBIC_DETALLE, 10) || null : null, enUso: esVerdadero(v.EN_USO), estado: est,
        detalle: tipo === 'PRESTAMO' ? String(v.UBIC_DETALLE || '').slice(0, 40) : '',
        serie: String(v.NUM_SERIE || '').slice(0, 40), marca: String(v.MARCA || '').slice(0, 40), modelo: String(v.MODELO || '').slice(0, 40) });
    });
  } catch (e) { return { ok: false, error: 'SIN_INVENTARIO' }; }
  equipos.sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es', { numeric: true }); });
  _pulseAuditar('KAPTUS', 'KAPTUS_INVENTARIO', equipos.length + ' equipos leídos');
  return { ok: true, equipos: equipos };
}

/**
 * accion 'ubicarEquipos' (servidor de Kaptus → RCE), 25-nov-2026. Diego: «los ventiladores habitan las
 * camas, haya o no paciente». Mueve equipos SIN pasar por un paciente: a una cama libre, a bodega, a
 * equipos médicos o a préstamo. cuerpo: { token, autor, firma?, movimientos:[{ equipo, tipo, detalle?, enUso? }] }
 * tipo: CAMA | BODEGA | EQUIPOS | PRESTAMO | PASILLO. Responde { ok, movidos, avisos }.
 */
function kaptusUbicarEquipos(cuerpo) {
  var llave = PropertiesService.getScriptProperties().getProperty('KAPTUS_SERVIDOR_TOKEN');
  if (!llave || !kaptusEnlaceActivo()) return { ok: false, error: 'ENLACE_APAGADO' };
  if (String((cuerpo && cuerpo.token) || '') !== llave) return { ok: false, error: 'TOKEN_INVALIDO' };
  var lista = Array.isArray(cuerpo && cuerpo.movimientos) ? cuerpo.movimientos.slice(0, 12) : [];
  if (!lista.length) return { ok: true, movidos: 0, avisos: [] };
  var firma = _kaptusFirmaDe({ autor: cuerpo.autor, firma: cuerpo.firma }, _kaptusFirmasPorCorreo());
  var vms = [];
  try { vms = repoLeerTodos('VENTILADORES').filter(function (x) { return esVerdadero(x.ACTIVO); }); } catch (e) { return { ok: false, error: 'SIN_INVENTARIO' }; }
  var porClave = {};
  vms.forEach(function (v) { porClave[_eqClave(v.NOMBRE)] = v; });
  var avisos = [], movs = [], usos = [];
  lista.forEach(function (m) {
    var v = porClave[_eqClave(m && m.equipo)];
    var tipo = String((m && m.tipo) || '').toUpperCase();
    if (!v) { avisos.push('«' + String((m && m.equipo) || '') + '» no está en el inventario del RCE'); return; }
    if (['CAMA', 'BODEGA', 'EQUIPOS', 'PRESTAMO', 'PASILLO'].indexOf(tipo) === -1) { avisos.push('destino inválido para ' + v.NOMBRE); return; }
    var detalle = tipo === 'CAMA' ? String(parseInt(m.detalle, 10) || '') : tipo === 'PRESTAMO' ? String(m.detalle || 'Otra unidad').slice(0, 40) : '';
    if (tipo === 'CAMA' && !detalle) { avisos.push('falta la cama para ' + v.NOMBRE); return; }
    var yaEsta = v.UBIC_TIPO === tipo && String(v.UBIC_DETALLE || '') === detalle;
    if (!yaEsta) movs.push({ idVm: v.ID_VM, tipo: tipo, detalle: detalle, enUso: tipo === 'CAMA' && m.enUso === true, motivo: 'Kaptus · ronda' });
    else if (tipo === 'CAMA' && esVerdadero(v.EN_USO) !== (m.enUso === true)) usos.push({ id: v.ID_VM, enUso: m.enUso === true });
  });
  if (movs.length) {
    var r = moverVentiladoresLote({ movimientos: movs }, { firma: firma, email: '' });
    if (!r || r.ok === false) return { ok: false, error: 'NO_SE_PUDO_MOVER', avisos: avisos.concat([String((r && r.error) || '')]) };
  }
  usos.forEach(function (u) { repoActualizar('VENTILADORES', 'ID_VM', u.id, { EN_USO: u.enUso }); });
  _pulseAuditar('KAPTUS', 'KAPTUS_UBICAR', (movs.length + usos.length) + ' equipos ubicados' + (avisos.length ? ' · ' + avisos.join(' | ') : ''));
  return { ok: true, movidos: movs.length + usos.length, avisos: avisos };
}

/**
 * Código de paciente o número de ficha (16-dic-2026, la misma regla que Django). Para INGRESAR basta con que lleve algún
 * número: «NN» o «S/N» no distinguen a nadie. Para decir que dos pacientes son el MISMO (o son otro) tiene que tener tres
 * cifras o más y no ser «NN 7», la cama o una fecha: si no, dos NN seguidos en una cama quedaban unidos.
 */
function _kaptusCodNorm(c) {
  return String(c || '').trim().slice(0, 20).replace(/[\u2010-\u2015\u2212]/g, '-').toUpperCase()
    .replace(/([0-9])[\s.\-]+(?=[0-9])/g, '$1_').replace(/[\s.\-]/g, '');
}
function _kaptusCodIdentifica(c) { return /[1-9]/.test(_kaptusCodNorm(c)); }
function _kaptusCodCompara(c) {
  var t = _kaptusCodNorm(c);
  if (t.replace(/[^0-9]/g, '').length < 3 || !/[1-9]/.test(t)) return '';
  return /^(NN|S\/?N[0-9]|SIN|CAMA|SALA|BOX|HAB|PIEZA|UCI|UTI|UPC|[^0-9]*(19|20)[0-9]{2}$|[^0-9]*[0-9]{1,4}[_/][0-9]{1,2}[_/][0-9]{1,4}$)/.test(t) ? '' : t;
}

/** Nombre provisorio de un ingreso hecho en el celular sin nombre: el primer nombre real lo reemplaza. */
var KAPTUS_SIN_NOMBRE = 'Sin nombre · cama ';
function _kaptusNombreProvisorio(nombre) { return !String(nombre || '').trim() || String(nombre).indexOf(KAPTUS_SIN_NOMBRE) === 0; }

/**
 * accion 'ingresoKaptus' (servidor de Kaptus → RCE), 28-nov-2026. Diego: «que haga el ingreso desde el
 * celular y no tenga que depender de un computador… tengo que tener opciones para completar el ingreso
 * desde cualquier dispositivo».
 * cuerpo: { token, autor, firma?, cama, ts 'yyyy-MM-dd HH:mm', via 'TOT'|'TQT'|'Natural', soporte, modo,
 *           sexo 'M'|'F', talla, edad, calibre?, fijacionCm?, nombre?, rut?, diagnostico? }
 *  · Cama LIBRE en el RCE → se ingresa el paciente (lo mismo que el formulario de ingreso del PC). Sin
 *    nombre queda «Sin nombre · cama N» hasta que alguien lo complete (aquí o en el PC).
 *  · Cama OCUPADA → solo se COMPLETA lo que falta (nombre provisorio, RUT, edad, sexo, diagnóstico). Un
 *    nombre real distinto NO se pisa: puede ser otro paciente; se avisa y se corrige en el RCE.
 * Responde { ok, estado: 'ingresado'|'completado'|'sin_cambios', paciente: { nombre, edad, rut }, avisos }.
 */
function kaptusIngreso(cuerpo) {
  var llave = PropertiesService.getScriptProperties().getProperty('KAPTUS_SERVIDOR_TOKEN');
  if (!llave || !kaptusEnlaceActivo()) return { ok: false, error: 'ENLACE_APAGADO' };
  if (String((cuerpo && cuerpo.token) || '') !== llave) return { ok: false, error: 'TOKEN_INVALIDO' };
  var nCamas = parseInt(leerConfig('NUM_CAMAS', '18'), 10) || 18;
  var n = parseInt(cuerpo.cama, 10);
  if (!(n >= 1 && n <= nCamas + KAPTUS_CAMAS_PRUEBA)) return { ok: false, error: 'CAMA_INVALIDA' };
  var firma = _kaptusFirmaDe({ autor: cuerpo.autor, firma: cuerpo.firma }, _kaptusFirmasPorCorreo());
  var nombre = String(cuerpo.nombre || '').trim().slice(0, 80);
  var rut = String(cuerpo.rut || '').trim();
  if (rut && !rutValido(rut)) return { ok: false, error: 'RUT_INVALIDO' };
  var edad = cuerpo.edad === undefined || cuerpo.edad === null || cuerpo.edad === '' ? '' : parseInt(cuerpo.edad, 10);
  if (edad !== '' && !(edad >= 15 && edad <= 110)) edad = '';
  var sexo = ['M', 'F'].indexOf(String(cuerpo.sexo || '')) !== -1 ? String(cuerpo.sexo) : '';
  var diag = String(cuerpo.diagnostico || '').trim().slice(0, 200);
  var cama = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(n));
  if (!cama) return { ok: false, error: 'CAMA_INVALIDA' };

  if (!esVerdadero(cama.OCUPADA)) {
    // 13-dic-2026 (Diego: «es súper importante que lo liguemos a través del RUT… que sea obligatorio»): el ingreso
    // desde el celular abre la cama solo con RUT o, en NN, con código de paciente o número de ficha.
    if (!rut && !_kaptusCodIdentifica(cuerpo.codHospital)) return { ok: false, error: 'FALTA_IDENTIFICACION' };
    var ts = String(cuerpo.ts || '');
    var fecha = _KAPTUS_RE_TS.test(ts) ? ts.slice(0, 10) : hoyISO();
    var via = ['TOT', 'TQT', 'Natural'].indexOf(String(cuerpo.via)) !== -1 ? String(cuerpo.via) : 'Natural';
    var talla = parseInt(cuerpo.talla, 10);
    var r = ingresarPaciente({
      idCama: String(n), nombre: nombre || (KAPTUS_SIN_NOMBRE + n), rut: rut, edad: edad, sexo: sexo,
      talla: talla >= 100 && talla <= 230 ? talla : '', fechaIngreso: fecha, horaIngreso: _KAPTUS_RE_TS.test(ts) ? ts.slice(11, 16) : '',
      viaAerea: via, soporte: String(cuerpo.soporte || 'Ambiente').slice(0, 30), modo: String(cuerpo.modo || 'Sin soporte').slice(0, 30),
      diagnostico: diag, totNum: via === 'TOT' ? String(cuerpo.calibre || '').slice(0, 6) : '', totCm: via === 'TOT' ? String(cuerpo.fijacionCm || '').slice(0, 6) : '',
      tqtCal: via === 'TQT' ? String(cuerpo.calibre || '').slice(0, 6) : '', firmaKine: firma || 'KAPTUS',
      codHospital: String(cuerpo.codHospital || '').trim().slice(0, 20), residente: String(cuerpo.residente || '').trim().slice(0, 6),
      origen: _KAPTUS_RE_TS.test(ts) ? 'CELULAR' : '',   // 8-dic-2026: la hora del celular manda (ver ingresarPaciente)
    }, { firma: firma, email: '' });
    if (!r || r.ok === false) return { ok: false, error: 'NO_SE_INGRESO', detalle: String((r && r.error) || '').slice(0, 200) };
    _pulseAuditar('KAPTUS', 'KAPTUS_INGRESO', 'cama ' + n + ' ingresada desde el celular' + (nombre ? '' : ' (sin nombre)'));
    return { ok: true, estado: 'ingresado', pid: String((r.data && r.data.patientId) || ''), paciente: { nombre: nombre || (KAPTUS_SIN_NOMBRE + n), edad: edad === '' ? null : edad, rut: rut ? _rutNormal(rut) : '' }, avisos: [] };
  }

  // Cama ocupada: completar, nunca pisar. Y solo si es EL MISMO paciente (28-nov-2026): el episodio que
  // el celular conoce (pid) o, sin vínculo, uno ingresado a una hora que calza (± 36 h). Si no, es otro
  // paciente que nadie egresó en el RCE: no se le pega la identidad del que llegó.
  var pidC = String(cuerpo.pid || '');
  var tsK = String(cuerpo.ts || '');
  var ingRce = String(cama.TS_INGRESO || '').slice(0, 16);
  var lejos = _KAPTUS_RE_TS.test(tsK) && _KAPTUS_RE_TS.test(ingRce) &&
    Math.abs(new Date(tsK.replace(' ', 'T') + ':00').getTime() - new Date(ingRce.replace(' ', 'T') + ':00').getTime()) > 36 * 3600 * 1000;
  // 2-dic-2026 (Diego: «vinculemos a través del RUT»): si el celular manda un RUT y la cama ya tiene el suyo, manda
  // el RUT y no la hora ni el episodio. Igual ⇒ es la misma persona (aunque se anotó a otra hora o con otro episodio);
  // distinto ⇒ es otro paciente. Sin RUT en alguno de los dos lados, rige lo de antes (episodio u hora).
  var rutCama = String(cama.RUT || '').trim();
  var porRut = rut && rutCama ? (_rutNormal(rut) === _rutNormal(rutCama) ? 'mismo' : 'otro') : '';
  // 13-dic-2026 (Diego: «en NN se pide código paciente o número de ficha. Pero algo que lo identifique»): sin
  // RUT en alguno de los dos lados, el código de paciente o número de ficha hace lo mismo que el RUT, si está
  // en los dos y distingue a alguien (_kaptusCodCompara). Un mismo NN puede tener código Y ficha: si el celular ya está
  // vinculado a este episodio, otro código solo se avisa. El mismo código con dos nombres reales distintos es otro.
  var codCuerpo = _kaptusCodCompara(cuerpo.codHospital), codCama = _kaptusCodCompara(cama.COD_HOSPITAL), otroCod = false;
  if (porRut === '' && codCuerpo && codCama) {
    var vinculado = !!pidC && pidC === String(cama.PATIENT_ID || '');
    if (codCuerpo !== codCama) { if (vinculado) otroCod = true; else porRut = 'otro'; }
    else porRut = !vinculado && nombre && !_kaptusNombreProvisorio(cama.NOMBRE) && _eqClave(nombre) !== _eqClave(cama.NOMBRE) ? 'otro' : 'mismo';
  }
  if (porRut === 'otro' || (porRut === '' && (pidC ? pidC !== String(cama.PATIENT_ID || '') : lejos))) {
    return { ok: false, error: 'OTRO_PACIENTE_EN_CAMA', ingreso: ingRce };
  }
  var avisos = otroCod ? ['El RCE ya tiene otro código o ficha en la cama ' + n + ': si es un error, corrígelo en el RCE.'] : [];
  var datos = { idCama: String(n), nombre: String(cama.NOMBRE || ''), rut: String(cama.RUT || ''), edad: cama.EDAD, sexo: String(cama.SEXO || ''), diagnostico: String(cama.DIAGNOSTICO || '') };
  var codK = String(cuerpo.codHospital || '').trim().slice(0, 20), resK = String(cuerpo.residente || '').trim().toUpperCase().slice(0, 6);
  var cambia = false;
  if (nombre) {
    if (_kaptusNombreProvisorio(cama.NOMBRE)) { datos.nombre = nombre; cambia = true; }
    else if (_eqClave(nombre) !== _eqClave(cama.NOMBRE)) avisos.push('El RCE ya tiene otro nombre en la cama ' + n + ': si es un error, corrígelo en el RCE.');
  }
  if (rut) {
    if (!String(cama.RUT || '').trim()) { datos.rut = rut; cambia = true; }
    else if (_rutNormal(rut) !== _rutNormal(cama.RUT)) avisos.push('El RCE ya tiene otro RUT en la cama ' + n + ': si es un error, corrígelo en el RCE.');
  }
  if (edad !== '' && !String(cama.EDAD || '').trim()) { datos.edad = edad; cambia = true; }
  if (sexo && !String(cama.SEXO || '').trim()) { datos.sexo = sexo; cambia = true; }
  if (diag && !String(cama.DIAGNOSTICO || '').trim()) { datos.diagnostico = diag; cambia = true; }
  if (codK && !String(cama.COD_HOSPITAL || '').trim()) { datos.codHospital = codK; cambia = true; }
  if (resK && !String(cama.RESIDENTE || '').trim()) { datos.residente = resK; cambia = true; }
  if (!cambia) return { ok: true, estado: 'sin_cambios', pid: String(cama.PATIENT_ID || ''), paciente: { nombre: String(cama.NOMBRE || ''), edad: cama.EDAD || null, rut: String(cama.RUT || '') }, avisos: avisos };
  var g = guardarIdentificacion(datos, { firma: firma, email: '' });
  if (!g || g.ok === false) return { ok: false, error: 'NO_SE_GUARDO', detalle: String((g && g.error) || '').slice(0, 200) };
  _pulseAuditar('KAPTUS', 'KAPTUS_IDENTIFICACION', 'cama ' + n + ' completada desde el celular');
  return { ok: true, estado: 'completado', pid: String(cama.PATIENT_ID || ''), paciente: { nombre: datos.nombre, edad: datos.edad || null, rut: datos.rut ? _rutNormal(datos.rut) : '' }, avisos: avisos };
}

/**
 * accion 'altaEquipo' (servidor de Kaptus → RCE), 28-nov-2026. Diego: «un más en bodega… aprieto uno de esos
 * ventiladores y pongo agregar a bodega… y ese es el stock con el que voy a contar». Carga el stock DESDE la
 * bodega: crea el equipo en VENTILADORES, en BODEGA. Si ya existe uno con ese nombre, no lo duplica.
 * cuerpo: { token, autor, firma?, nombre, categoria: VM|VNI|CNAF|APOYO, modelo? }.
 */
function kaptusAltaEquipo(cuerpo) {
  var llave = PropertiesService.getScriptProperties().getProperty('KAPTUS_SERVIDOR_TOKEN');
  if (!llave || !kaptusEnlaceActivo()) return { ok: false, error: 'ENLACE_APAGADO' };
  if (String((cuerpo && cuerpo.token) || '') !== llave) return { ok: false, error: 'TOKEN_INVALIDO' };
  var nombre = String(cuerpo.nombre || '').trim().slice(0, 40);
  if (!/^[A-Za-z0-9ÁÉÍÓÚáéíóúÑñº° ._\/-]{2,40}$/.test(nombre)) return { ok: false, error: 'NOMBRE_INVALIDO' };
  var cat = String(cuerpo.categoria || '').toUpperCase();
  if (['VM', 'VNI', 'CNAF', 'APOYO'].indexOf(cat) === -1) return { ok: false, error: 'CATEGORIA_INVALIDA' };
  var ya = null;
  try { repoLeerTodos('VENTILADORES').forEach(function (v) { if (!ya && esVerdadero(v.ACTIVO) && _eqClave(v.NOMBRE) === _eqClave(nombre)) ya = v; }); } catch (e) { return { ok: false, error: 'SIN_INVENTARIO' }; }
  if (ya) return { ok: true, estado: 'ya_existe', equipo: String(ya.NOMBRE), ubicacion: String(ya.UBIC_TIPO || '') };
  var firma = _kaptusFirmaDe({ autor: cuerpo.autor, firma: cuerpo.firma }, _kaptusFirmasPorCorreo());
  var r = guardarVentilador({ nombre: nombre, modelo: String(cuerpo.modelo || '').slice(0, 40), categoria: cat, ubicTipo: 'BODEGA', ubicDetalle: '', obs: 'Cargado desde Kaptus (bodega)' }, { firma: firma, email: '' });
  if (!r || r.ok === false) return { ok: false, error: 'NO_SE_CREO', detalle: String((r && r.error) || '').slice(0, 200) };
  _pulseAuditar('KAPTUS', 'KAPTUS_ALTA_EQUIPO', nombre + ' a bodega');
  return { ok: true, estado: 'creado', equipo: nombre, ubicacion: 'BODEGA' };
}

/**
 * accion 'fichaEquipo' (servidor de Kaptus → RCE), 28-nov-2026. Diego: «un detalle de cada ventilador
 * con número de serie para agregarlo manual… desde ahora con el stock definido: no ser que demos de baja
 * o compren nuevos, es solo mover de un lado a otro y confirmar dónde están».
 * cuerpo: { token, autor, firma?, equipo, serie?, confirmar? }
 *  · serie: escribe NUM_SERIE de ESE equipo (nunca crea uno: el stock se define en el RCE).
 *  · confirmar: deja en MOVIMIENTOS_VM la constancia «está donde dice» (DESDE = HACIA), con firma y hora.
 * Responde { ok, equipo, serie, confirmado }.
 */
function kaptusFichaEquipo(cuerpo) {
  var llave = PropertiesService.getScriptProperties().getProperty('KAPTUS_SERVIDOR_TOKEN');
  if (!llave || !kaptusEnlaceActivo()) return { ok: false, error: 'ENLACE_APAGADO' };
  if (String((cuerpo && cuerpo.token) || '') !== llave) return { ok: false, error: 'TOKEN_INVALIDO' };
  var firma = _kaptusFirmaDe({ autor: cuerpo.autor, firma: cuerpo.firma }, _kaptusFirmasPorCorreo());
  var cambiaSerie = typeof cuerpo.serie === 'string';
  var serie = cambiaSerie ? String(cuerpo.serie).trim().slice(0, 40) : '';
  if (cambiaSerie && serie && !/^[A-Za-z0-9 ._\/-]{1,40}$/.test(serie)) return { ok: false, error: 'SERIE_INVALIDA' };
  return conLock(function () {
    var v = null;
    try {
      repoLeerTodos('VENTILADORES').forEach(function (x) {
        if (!v && esVerdadero(x.ACTIVO) && _eqClave(x.NOMBRE) === _eqClave(cuerpo.equipo)) v = x;
      });
    } catch (e) { return { ok: false, error: 'SIN_INVENTARIO' }; }
    if (!v) return { ok: false, error: 'EQUIPO_NO_EXISTE' };
    if (cambiaSerie) repoActualizar('VENTILADORES', 'ID_VM', v.ID_VM, { NUM_SERIE: serie, TIMESTAMP: ahoraTS() });
    var confirmado = false;
    if (cuerpo.confirmar === true) {
      var aqui = _vmUbicLabel(String(v.UBIC_TIPO || 'BODEGA'), String(v.UBIC_DETALLE || ''));
      repoInsertar('MOVIMIENTOS_VM', {
        ID_MOV: uid('MOV'), ID_VM: v.ID_VM, TIMESTAMP: ahoraTS(), FECHA: hoyISO(),
        DESDE: aqui, HACIA: aqui, MOTIVO: 'Confirmado en Kaptus', FIRMA: firma, AUTOR_EMAIL: '',
      });
      confirmado = true;
    }
    _pulseAuditar('KAPTUS', 'KAPTUS_FICHA_EQUIPO', String(v.NOMBRE) + (cambiaSerie ? ' · n.º de serie' : '') + (confirmado ? ' · ubicación confirmada' : ''));
    return { ok: true, equipo: String(v.NOMBRE), serie: cambiaSerie ? serie : String(v.NUM_SERIE || ''), confirmado: confirmado };
  });
}

/**
 * ¿A qué turno van las camas que alguien elige AHORA? (8-dic-2026, Diego: «los turnos cambian a las 08:00 y
 * a las 20:00»). El turno lógico del RCE arranca a las 9 y a las 21 (la hora de gracia para escribir
 * atrasado), así que quien llegaba a las 8:15 y elegía sus camas quedaba pintado en la NOCHE anterior y a las
 * 9 el PC lo mostraba sin camas. Desde una hora antes del cambio real (07:00 / 19:00) y hasta que arranca el
 * turno lógico, las camas elegidas son del turno QUE VIENE. Horas en CONFIG: TURNO_CAMBIO_DIA / _NOCHE.
 */
function _turnoParaReparto(fechaISO, hora) {
  var t = turnoLogicoServidor(fechaISO, hora);
  var h = parseInt(String(hora || '00:00').slice(0, 2), 10) || 0;
  var iniDia = parseInt(leerConfig('TURNO_DIA_INICIO', '9'), 10) || 9;
  var iniNoche = parseInt(leerConfig('TURNO_NOCHE_INICIO', '21'), 10) || 21;
  var camDia = parseInt(leerConfig('TURNO_CAMBIO_DIA', '8'), 10) || 8;
  var camNoche = parseInt(leerConfig('TURNO_CAMBIO_NOCHE', '20'), 10) || 20;
  var f = String(fechaISO || '').slice(0, 10);
  if (h >= camDia - 1 && h < iniDia) return { fecha: f, turno: 'Dia', turnoKey: f + '-Dia' };
  if (h >= camNoche - 1 && h < iniNoche) return { fecha: f, turno: 'Noche', turnoKey: f + '-Noche' };
  return t;
}

/**
 * accion 'misCamas' (servidor de Kaptus → RCE, 25-nov-2026). Diego: «si yo selecciono mis camas en
 * Kaptus, debería seleccionar mis camas en RCE de forma automática».
 * cuerpo: { token, autor (correo), firma (iniciales), camas: [n] }
 * Pinta esas camas a su firma en el reparto del turno EN CURSO (el mismo que pinta 🎨 Asignar turno):
 * suma la firma al equipo del turno, le quita las camas que ya no eligió y le da las elegidas (si otra
 * firma tenía una de esas camas, la pierde: manda la última elección). Una firma que no existe en
 * KINESIOLOGOS no pinta nada (respondería «KAPTUS», que no es una persona).
 */
function kaptusMisCamas(cuerpo) {
  var llave = PropertiesService.getScriptProperties().getProperty('KAPTUS_SERVIDOR_TOKEN');
  if (!llave || !kaptusEnlaceActivo()) return { ok: false, error: 'ENLACE_APAGADO' };
  if (String((cuerpo && cuerpo.token) || '') !== llave) return { ok: false, error: 'TOKEN_INVALIDO' };
  var firma = _kaptusFirmaDe({ autor: cuerpo.autor, firma: cuerpo.firma }, _kaptusFirmasPorCorreo());
  if (!firma || firma === 'KAPTUS') return { ok: false, error: 'FIRMA_DESCONOCIDA' };
  var tope = (parseInt(leerConfig('NUM_CAMAS', '18'), 10) || 18) + 2;   // + las 2 camas de prueba
  var camas = [];
  (Array.isArray(cuerpo.camas) ? cuerpo.camas : []).forEach(function (c) {
    var n = parseInt(c, 10);
    if (n > 0 && n <= tope && camas.indexOf(n) === -1) camas.push(n);
  });
  var t = _turnoParaReparto(hoyISO(), _horaAhora());
  return conLock(function () {
    var props = PropertiesService.getScriptProperties();
    var data = { team: [], assign: {} };
    try { data = JSON.parse(props.getProperty(_ASIG_PREFIX + t.turnoKey) || '{}') || data; } catch (e) { /* se parte en blanco */ }
    var team = Array.isArray(data.team) ? data.team.map(String) : [];
    var assign = (data.assign && typeof data.assign === 'object') ? data.assign : {};
    if (team.indexOf(firma) === -1) {
      if (team.length >= 6) return { ok: false, error: 'TURNO_LLENO' };
      team.push(firma);
    }
    Object.keys(assign).forEach(function (k) { if (assign[k] === firma) delete assign[k]; });
    var quitadas = 0;
    camas.forEach(function (n) {
      if (assign[String(n)] && assign[String(n)] !== firma) quitadas++;
      assign[String(n)] = firma;
    });
    props.setProperty(_ASIG_PREFIX + t.turnoKey, JSON.stringify({ team: team, assign: assign }));
    _asigPodarViejas(props);
    _pulseAuditar('KAPTUS', 'KAPTUS_MIS_CAMAS', firma + ' · ' + t.turnoKey + ' · camas ' + (camas.join(',') || 'ninguna') + (quitadas ? ' · ' + quitadas + ' cambiaron de firma' : ''));
    return { ok: true, firma: firma, turno: t.turnoKey, camas: camas };
  });
}


/* 🎯 Metas por paciente (30-nov-2026, Diego: «engranaje en la tarjeta, por episodio, en el celular y en el RCE»).
   Viven en CAMAS_ESTADO (METAS_JSON + TS_METAS) y manda la más nueva. Solo números, sí/no y un texto corto. */
var _METAS_CLAVES = ['pamMin', 'spo2Min', 'spo2Max', 'sasMin', 'sasMax', 'picMax'];
function _metasLimpias(d) {
  const o = {};
  _METAS_CLAVES.forEach(function (k) { const v = d && d[k]; if (v !== '' && v !== null && v !== undefined && isFinite(Number(v))) o[k] = Number(v); });
  if (d && (d.protPulm === true || d.protPulm === 'true')) o.protPulm = true;
  if (d && typeof d.otra === 'string' && d.otra.trim()) { const t = d.otra.trim().slice(0, 80); if (!_PULSE_RE_RUT.test(t)) o.otra = t; }
  // 1-dic-2026: fase y plan viajan con las metas (sin RUT).
  if (d && typeof d.fase === 'string' && d.fase.trim()) o.fase = d.fase.trim().slice(0, 80);
  if (d && typeof d.plan === 'string' && d.plan.trim()) { const t = d.plan.trim().slice(0, 300); if (!_PULSE_RE_RUT.test(t)) o.plan = t; }
  return o;
}
function _metasLeer(json) { try { const m = JSON.parse(String(json || '') || '{}'); return Object.keys(m).length ? m : null; } catch (e) { return null; } }
function _metasACama(idCama, pid, datos, ts) {
  const c = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(idCama));
  if (!c || String(c.PATIENT_ID || '') !== String(pid)) return;
  if (String(c.TS_METAS || '') && String(c.TS_METAS).slice(0, 16) >= String(ts).slice(0, 16)) return;
  const m = _metasLimpias(datos);
  const cambios = { METAS_JSON: JSON.stringify(m), TS_METAS: String(ts).slice(0, 16) };
  // La fase elegida en el celular pasa a ser la fase del paciente en el RCE (la hereda la próxima evolución).
  if (m.fase) cambios.FASE_JSON = JSON.stringify([m.fase]);
  repoActualizar('CAMAS_ESTADO', 'ID_CAMA', String(idCama), cambios);
}
/** Desde el engranaje de la tarjeta del RCE. */
function guardarMetasCama(datos) {
  const id = String((datos && datos.idCama) || '');
  const c = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', id);
  if (!c || !esVerdadero(c.OCUPADA)) return err('La cama no está ocupada.', ERR.VALIDACION);
  const m = _metasLimpias(datos.metas || {});
  const ts = _tsAhora().slice(0, 16);
  const cambios = { METAS_JSON: JSON.stringify(m), TS_METAS: ts };
  if (m.fase) cambios.FASE_JSON = JSON.stringify([m.fase]);
  repoActualizar('CAMAS_ESTADO', 'ID_CAMA', id, cambios);
  return ok({ entidad: 'CAMAS_ESTADO', accion: 'metas cama ' + id, metas: m, ts: ts });
}


/** La cama donde está HOY un episodio (ocupada con ese PATIENT_ID), o null si ya no está en la unidad. */
/**
 * La escala medida en el celular (MRC-SS, FSS-ICU, Pimáx) pasa al valor que muestra la tarjeta del PC
 * (ULT_* de CAMAS_ESTADO), con su fecha y firma. Diego (10-dic-2026): las escalas se hacen desde el celular y la
 * tarjeta solo muestra el valor. Solo si la cama sigue con ese episodio y la medición no es más vieja que la que ya
 * está. No escribe en EVALUACIONES: el registro es el evento del celular (KAPTUS_EVENTOS).
 */
function _kaptusEscalaACama(idCama, pid, d, fecha, firma, turno) {
  try {
    const esc = _evalEscala(d.escala);
    const def = EVAL_SERIE[esc];
    if (!def || !def.ult || !def.fecha) return false;
    const total = String(d.total == null ? '' : d.total).trim();
    const n = parseFloat(total.replace(',', '.'));
    if (total === '' || isNaN(n) || n < 0 || (def.max != null && n > def.max)) return false;
    const cama = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', idCama);
    if (!cama || String(cama.PATIENT_ID || '') !== String(pid)) return false;
    if (_fueraDeHospitalizacion_(cama, fecha, turno)) return false;
    const antes = String(_espejoVigente_(cama)[def.fecha] || '').slice(0, 10);   // un resto del anterior no bloquea
    if (antes && antes > String(fecha)) return false;
    _evalEspejoCama(idCama, esc, { TOTAL: total, FECHA: String(fecha), FIRMA: firma || '' });
    return true;
  } catch (e) { console.warn('_kaptusEscalaACama: ' + e.message); return false; }
}

function _kaptusCamaDelPid(pid) {
  if (!pid) return null;
  let filas = [];
  try { filas = repoLeerTodos('CAMAS_ESTADO', 'PATIENT_ID', String(pid)); } catch (e) { return null; }
  return filas.filter(function (c) { return esVerdadero(c.OCUPADA); })[0] || null;
}


/* 🫁 Vía aérea del celular a la cama (1-dic-2026). La cama cambia al tiro con la hora del evento (los días de VM
   parten de ahí), pero se guarda cómo ESTABA en VA_KAPTUS_JSON: la evolución de ese turno abre con ese estado de
   llegada, así el formulario sigue registrando la reintubación/extubación y la cifra oficial no se pierde. */
function _kaptusViaACama(idCama, pid, d, ts, turnoKey, idEvento) {
  const c = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(idCama));
  if (!c || String(c.PATIENT_ID || '') !== String(pid) || !esVerdadero(c.OCUPADA)) return;
  const t16 = String(ts || '').slice(0, 16);
  const ref = [String(c.TS_INICIO_VA || '').slice(0, 16), String(c.TS_INICIO_SOPORTE || '').slice(0, 16)].sort().pop() || '';
  if (ref && t16 <= ref) return;   // el RCE ya registró algo más nuevo: no se pisa
  const vaFin = String(d.vaFin || ''), sopFin = String(d.sopFin || ''), modoFin = String(d.modoFin || '');
  if (['TOT', 'TQT', 'Natural', 'Full Face', 'Oronasal'].indexOf(vaFin) === -1) return;
  const cambios = {};
  const fecha = t16.slice(0, 10);
  // Lo de antes, una sola vez por turno (si ya hay una marca del mismo turno, se conserva la primera llegada).
  let marca = null; try { marca = JSON.parse(String(c.VA_KAPTUS_JSON || '') || 'null'); } catch (e) { marca = null; }
  if (!marca || marca.turnoKey !== turnoKey) {
    cambios.VA_KAPTUS_JSON = JSON.stringify({ turnoKey: turnoKey, ev: idEvento, antes: {
      VIA_AEREA: c.VIA_AEREA || '', SOPORTE: c.SOPORTE || '', MODO: c.MODO || '',
      FECHA_INICIO_VA: _statISO(c.FECHA_INICIO_VA) || String(c.FECHA_INICIO_VA || '').slice(0, 10), TS_INICIO_VA: c.TS_INICIO_VA || '',
      FECHA_INICIO_SOPORTE: _statISO(c.FECHA_INICIO_SOPORTE) || String(c.FECHA_INICIO_SOPORTE || '').slice(0, 10), TS_INICIO_SOPORTE: c.TS_INICIO_SOPORTE || '' } });
  }
  if (vaFin !== String(c.VIA_AEREA || '')) {
    cambios.VIA_AEREA = vaFin;
    if (vaFin === 'Natural') { cambios.FECHA_INICIO_VA = ''; cambios.TS_INICIO_VA = ''; }
    else { cambios.FECHA_INICIO_VA = fecha; cambios.TS_INICIO_VA = t16; }
  }
  if (sopFin && sopFin !== String(c.SOPORTE || '')) { cambios.SOPORTE = sopFin; cambios.FECHA_INICIO_SOPORTE = fecha; cambios.TS_INICIO_SOPORTE = t16; }
  if (sopFin || modoFin) cambios.MODO = modoFin;
  if (d.calibre && vaFin === 'TOT') cambios.TOT_NUMERO = String(d.calibre).slice(0, 6);
  if (d.fijacionCm && vaFin === 'TOT') cambios.TOT_CM_LABIO = String(d.fijacionCm).slice(0, 6);
  if (d.calibre && vaFin === 'TQT') cambios.TQT_CALIBRE = String(d.calibre).slice(0, 6);
  if (Object.keys(cambios).length) repoActualizar('CAMAS_ESTADO', 'ID_CAMA', String(idCama), cambios);
}

/** El modo del último control del celular, si su vía y su soporte son los de la cama (solo el nombre). */
function _kaptusModoACama(idCama, pid, d, ts) {
  const modo = String(d.VENT_MODO || '').trim(); if (!modo) return;
  const c = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(idCama));
  if (!c || String(c.PATIENT_ID || '') !== String(pid)) return;
  if (String(d.VENT_VIA_AEREA || '') !== String(c.VIA_AEREA || '') || String(d.VENT_SOPORTE || '') !== String(c.SOPORTE || '')) return;
  if (String(c.MODO || '') === modo) return;
  const ref = [String(c.TS_INICIO_VA || '').slice(0, 16), String(c.TS_INICIO_SOPORTE || '').slice(0, 16)].sort().pop() || '';
  if (ref && String(ts).slice(0, 16) < ref) return;
  repoActualizar('CAMAS_ESTADO', 'ID_CAMA', String(idCama), { MODO: modo.slice(0, 40) });
}


/**
 * accion 'examenesKaptus' (servidor del celular → RCE, 6-dic-2026): los exámenes de UN episodio (pid) para la pestaña
 * «Exámenes» del celular: gases y laboratorio importados o pegados (GSA_IMPORTADAS) y los gases anotados en las
 * evoluciones. Se buscan por EPISODIO, nunca por cama: una cama reutilizada no muestra los exámenes de otro paciente.
 * Sin nombre ni RUT. cuerpo: { token, pid }.
 */
function kaptusExamenes(cuerpo) {
  var llave = PropertiesService.getScriptProperties().getProperty('KAPTUS_SERVIDOR_TOKEN');
  if (!llave || !kaptusEnlaceActivo()) return { ok: false, error: 'ENLACE_APAGADO' };
  if (String((cuerpo && cuerpo.token) || '') !== llave) return { ok: false, error: 'TOKEN_INVALIDO' };
  var pid = String((cuerpo && cuerpo.pid) || '');
  if (!/^[A-Za-z0-9-]{8,64}$/.test(pid)) return { ok: false, error: 'SIN_VINCULO' };
  var num = function (x) { var k = parseFloat(String(x == null ? '' : x).replace(',', '.')); return isFinite(k) ? k : null; };
  var MAPA = { ph: 'PH', paco2: 'PACO2', pao2: 'PAO2', hco3: 'HCO3', eb: 'EB', sao2: 'SATO2', fio2: 'FIO2', pafi: 'PAFI', lact: 'LACTATO',
    hb: 'HB', hto: 'HTO', leuco: 'LEUCOCITOS', plaq: 'PLAQUETAS', pcr: 'PCR', inr: 'INR', k: 'K', na: 'NA', glic: 'GLICEMIA' };
  var tomas = [];
  try {
    repoLeerTodos('GSA_IMPORTADAS', 'PATIENT_ID', pid).forEach(function (g) {
      if (String(g.ESTADO) !== 'ok') return;
      var v = {}, n = 0;
      Object.keys(MAPA).forEach(function (k) { var x = num(g[MAPA[k]]); if (x !== null) { v[k] = x; n++; } });
      if (!n) return;
      tomas.push({ fecha: String(_statISO(g.FECHA) || String(g.FECHA || '').slice(0, 10)), hora: String(g.HORA || '').slice(0, 5),
        origen: /^pegado/.test(String(g.ID_GSA || '')) ? 'pegado' : 'lab', v: v });
    });
  } catch (e) { /* sin hoja de gases */ }
  try {
    var EV = { ph: 'GSA_PH', paco2: 'GSA_PACO2', pao2: 'GSA_PAO2', hco3: 'GSA_HCO3', eb: 'GSA_EB', sao2: 'GSA_SAO2', fio2: 'GSA_FIO2', lact: 'GSA_LACTATO' };
    repoLeerTodos('EVOLUCIONES', 'PATIENT_ID', pid).forEach(function (e) {
      if (!esVerdadero(e.GSA_TOMADA)) return;
      var v = {}, n = 0;
      Object.keys(EV).forEach(function (k) { var x = num(e[EV[k]]); if (x !== null) { v[k] = x; n++; } });
      if (!n) return;
      tomas.push({ fecha: String(e.TURNO_KEY || '').slice(0, 10), hora: String(e.GSA_HORA || '').slice(0, 5), origen: 'evolucion', v: v });
    });
  } catch (e) { /* sin evoluciones */ }
  tomas.sort(function (a, b) { return (a.fecha + a.hora) < (b.fecha + b.hora) ? -1 : 1; });
  return { ok: true, tomas: tomas.slice(-200) };
}
