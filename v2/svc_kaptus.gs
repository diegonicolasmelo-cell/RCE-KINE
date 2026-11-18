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
  'SED_GCS_TOT', 'SED_GCS_O', 'SED_GCS_V', 'SED_GCS_M', 'SED_SAS', 'HEMO_DVA', 'HEMO_NUM_DVA',
  'KAP_FC', 'KAP_PAS', 'KAP_PAD', 'KAP_PAM', 'KAP_PIC', 'KAP_ETCO2',
  // kinesiología
  'RESP_SECR_REOL', 'RESP_SECR_CAR', 'RESP_SECR_QTY', 'KTM_NIVEL_KTR',
];

/** Eventos que puede anotar el teléfono (solo se muestran en la sábana: el
    registro oficial del evento sigue siendo el de la evolución). */
var KAPTUS_EVENTOS = {
  INTUBACION: 'Intubación', EXTUBACION: 'Extubación', REINTUBACION: 'Reintubación',
  AUTOEXTUBACION: 'Autoextubación', PVE: 'PVE', TQT: 'Traqueostomía', DECANULACION: 'Decanulación',
  PRONO: 'Prono', SUPINO: 'Supino', KTM: 'KTM', IMT: 'IMT', EDUCACION: 'Educación a la familia',
};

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
function _kaptusLimpiarDatos(datos) {
  const out = {};
  if (!datos || typeof datos !== 'object') return out;
  KAPTUS_CAMPOS.forEach(function (k) {
    const v = datos[k];
    if (v === null || v === undefined || v === '') return;
    if (typeof v === 'number' && isFinite(v)) { out[k] = v; return; }
    if (typeof v === 'boolean') { out[k] = v; return; }
    if (typeof v === 'string') {
      const s = v.trim().slice(0, 80);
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
      if (!(cama >= 1 && cama <= nCamas)) return no('CAMA_INVALIDA');
      const ts = String(c.horaToma || '');
      if (!_KAPTUS_RE_TS.test(ts)) return no('HORA_INVALIDA');
      if (_pulseAntesDe(_pulseTsMas(ahora, 10), ts)) return no('HORA_FUTURA');
      if (vencida && !_pulseAntesDe(ts, ses.vence)) return no('SESION_VENCIDA');
      const pid = String(c.patientId || '');
      if (!pid) return no('SIN_EPISODIO');

      const previo = repoBuscarPorId('KAPTUS_CONTROLES', 'ID_CONTROL', id);
      if (previo && _pulseFirmaNorm(previo.FIRMA) !== ses.firma) return no('DE_OTRA_FIRMA');

      const camaEst = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(cama)) || {};
      const estado = String(camaEst.PATIENT_ID || '') === pid ? 'vigente' : 'revisar';
      const t = turnoLogicoServidor(ts.slice(0, 10), ts.slice(11, 16));
      repoUpsert('KAPTUS_CONTROLES', 'ID_CONTROL', id, {
        ID_CONTROL: id, ID_CAMA: String(cama), PATIENT_ID: pid,
        FECHA: t.fecha, TURNO: t.turno, TURNO_KEY: t.turnoKey, HORA_TOMA: ts,
        FIRMA: ses.firma, ESTADO: estado,
        DATOS_JSON: JSON.stringify(_kaptusLimpiarDatos(c.datos)),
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
  const parse = function (s) { try { return JSON.parse(s || '') || null; } catch (e) { return null; } };
  return filas.map(function (f) {
    return {
      ID_CONTROL: String(f.ID_CONTROL), ID_CAMA: String(f.ID_CAMA), TURNO_KEY: String(f.TURNO_KEY),
      HORA_TOMA: String(f.HORA_TOMA), FIRMA: String(f.FIRMA || ''), ESTADO: String(f.ESTADO || ''),
      datos: parse(f.DATOS_JSON) || {}, eventos: parse(f.EVENTOS_JSON) || [],
    };
  }).sort(function (a, b) { return a.HORA_TOMA.localeCompare(b.HORA_TOMA); });
}
