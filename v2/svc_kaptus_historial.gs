/**
 * Proyección de controles anteriores a la sábana del RCE. Las filas originales
 * permanecen intactas en KN_*. Sólo se proyecta un episodio vinculado por
 * pidRce o por revisión explícita; cama y fecha por sí solas no identifican a
 * un paciente. No toca CAMAS_ESTADO ni cifras oficiales.
 */
function _knFilas(tipo) {
  var nombre = KaptusNativo.hojas[tipo];
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombre);
  if (!hoja || hoja.getLastRow() < 2) return [];
  return hoja.getRange(2, 1, hoja.getLastRow() - 1, 4).getValues().map(function (f) {
    try { return JSON.parse(String(f[3] || '')); } catch (e) { return null; }
  }).filter(Boolean);
}

function _knUltimoEpisodio(episodioId) {
  var versiones = _knFilas('EPISODIOS').filter(function (v) { return String(v.episodioId || v.id) === String(episodioId); });
  versiones.sort(function (a, b) { return String(a.registradoEn || '').localeCompare(String(b.registradoEn || '')); });
  return versiones[versiones.length - 1] || null;
}

function _knPidExiste(pid) {
  if (!pid) return false;
  return ['CAMAS_ESTADO', 'EVOLUCIONES', 'EVOLUCIONES_ARCHIVO'].some(function (nombre) {
    return repoLeerTodos(nombre, 'PATIENT_ID', String(pid)).length > 0;
  });
}

/** Sólo IDs y conteos; identifica qué episodios necesitan un vínculo revisado. */
function kaptusHistorialPendiente() {
  var latest = {};
  var pids = {};
  ['CAMAS_ESTADO', 'EVOLUCIONES', 'EVOLUCIONES_ARCHIVO'].forEach(function (nombre) {
    repoLeerTodos(nombre).forEach(function (f) { if (f.PATIENT_ID) pids[String(f.PATIENT_ID)] = true; });
  });
  _knFilas('EPISODIOS').forEach(function (ep) {
    var id = String(ep.episodioId || ep.id || '');
    if (id && (!latest[id] || String(ep.registradoEn || '') > String(latest[id].registradoEn || ''))) latest[id] = ep;
  });
  // Coincidencia por ID exacto del registro ya recibido en RCE: permite
  // proponer vínculo para revisión, sin deducir identidad de cama/fecha.
  var destino = {};
  [['CONTROLES', 'KAPTUS_CONTROLES', 'ID_CONTROL'], ['EVENTOS', 'KAPTUS_EVENTOS', 'ID_EVENTO']].forEach(function (partes) {
    var porId = {};
    repoLeerTodos(partes[1]).forEach(function (r) {
      if (r[partes[2]] && r.PATIENT_ID) porId[String(r[partes[2]])] = String(r.PATIENT_ID);
    });
    _knFilas(partes[0]).forEach(function (r) {
      var ep = String(r.episodioId || ''), pid = porId[String(r.id || '')];
      if (!ep || !pid) return;
      if (!destino[ep]) destino[ep] = { candidatos: {}, coincidencias: 0 };
      destino[ep].candidatos[pid] = true;
      destino[ep].coincidencias++;
    });
  });
  var total = 0, vinculados = 0, candidatosUnicos = 0, ambiguos = 0, porRevisar = [];
  Object.keys(latest).forEach(function (id) {
    total++;
    var pid = String(latest[id].pidRce || '');
    if (pid && pids[pid]) vinculados++;
    else {
      var hallazgo = destino[id] || { candidatos: {}, coincidencias: 0 };
      var lista = Object.keys(hallazgo.candidatos);
      if (lista.length === 1 && pids[lista[0]]) candidatosUnicos++;
      if (lista.length > 1) ambiguos++;
      porRevisar.push({ episodioKaptus: id, pidDeclarado: pid, cama: String(latest[id].cama || ''),
        ingreso: String(latest[id].ingresadoEn || '').slice(0, 16),
        candidatosPorIdExacto: lista, candidatosAusentesEnRce: lista.filter(function (x) { return !pids[x]; }),
        coincidenciasExactas: hallazgo.coincidencias });
    }
  });
  return { total: total, vinculados: vinculados, candidatosUnicos: candidatosUnicos,
    ambiguos: ambiguos, sinCoincidencias: porRevisar.filter(function (x) { return !x.coincidenciasExactas; }).length,
    porRevisar: porRevisar };
}

function _knHora(iso) {
  var d = new Date(iso);
  if (!isFinite(d.getTime())) return '';
  return Utilities.formatDate(d, 'America/Santiago', 'yyyy-MM-dd HH:mm');
}

function _knSoporte(via, modo, flujo) {
  var va = via === 'TET' ? 'TOT' : via === 'TQT' ? 'TQT' : 'Natural';
  var vm = { ACVC:'ACVC', PCV:'ACPC', CPAP_PS:'CPAP/PS', VNI_ST:'S/T', AVAPS:'AVAPS', VNI_CPAP:'CPAP' };
  var o2 = { TUBO_T:'Tubo T', CNAF_TQT:'CTAF', VALVULA_FONACION:'Válvula de fonación',
    O2_NARICERA:'NRC', O2_VENTURI:'MMV', O2_RESERVORIO:'MR', O2_MASCARILLA:'Mascarilla', CNAF:'CNAF' };
  if (modo === 'AIRE_AMBIENTE' || (modo === 'VALVULA_FONACION' && !flujo)) return { va:va, sop:'Ambiente', modo:modo === 'AIRE_AMBIENTE' ? 'Sin soporte' : 'Válvula de fonación' };
  if (o2[modo]) return { va:va, sop:'Oxigenoterapia/OAF', modo:o2[modo] };
  if (vm[modo] && via === 'NATURAL') return { va:'Full Face', sop:'VNI', modo:vm[modo] };
  return { va:va, sop:'VM', modo:vm[modo] || '' };
}

function _knDatosControl(c) {
  var v = c.ventilacion || {}, r = c.kineResp || {};
  var soporte = _knSoporte(c.viaAerea, v.modalidad, v.flujo);
  var datos = {
    VENT_VIA_AEREA: soporte.va, VENT_SOPORTE: soporte.sop, VENT_MODO: soporte.modo,
    VENT_VT: v.modalidad === 'ACVC' ? v.vtProgramado : v.vtEspirado,
    VENT_FR: v.frTotal == null ? v.frProgramada : v.frTotal,
    VENT_PEEP: soporte.sop === 'VNI' ? null : v.peep,
    VENT_EPAP: soporte.sop === 'VNI' ? v.peep : null,
    VENT_PS: v.modalidad === 'CPAP_PS' ? v.presion : null,
    VENT_IPAP: soporte.sop === 'VNI' && v.modalidad !== 'VNI_CPAP' ? v.presion : null,
    VENT_FIO2: v.fio2, VENT_SPO2: c.spo2,
    VENT_LITROS: soporte.sop === 'Oxigenoterapia/OAF' ? v.flujo : null,
    VENT_PMAX: v.pPico, VENT_PMEDIA: v.pMedia, VENT_PPL: v.pPlateau,
    VENT_AUTOPEEP: v.autoPeep, VENT_TEMP: v.temperatura,
    KAP_FC: c.fc, KAP_PAS: c.pas, KAP_PAD: c.pad,
    KAP_PAM: c.pas != null && c.pad != null ? Math.round((Number(c.pas) + 2 * Number(c.pad)) / 3) : null,
    KAP_PIC: c.neuro && c.neuro.pic, KAP_ETCO2: c.neuro && c.neuro.etco2,
    SED_SAS: c.sas,
    SED_GCS_O: c.glasgow && c.glasgow.ocular,
    SED_GCS_V: c.glasgow && (c.viaAerea === 'TET' || c.viaAerea === 'TQT' ? 'T' : c.glasgow.verbal),
    SED_GCS_M: c.glasgow && c.glasgow.motora,
    RESP_SECR_REOL: r.reologia && String(r.reologia).toLowerCase(),
    RESP_SECR_QTY: r.cantidad && String(r.cantidad).toLowerCase()
  };
  return _kaptusLimpiarDatos(datos);
}

var _KN_CODIGOS = {
  EXTUBACION_PROGRAMADA:'EXTUBACION', AUTOEXTUBACION:'AUTOEXTUBACION', REINTUBACION:'REINTUBACION',
  FALLA_POST_EXTUB:'FALLA_POST_EXTUB', TRAQUEOSTOMIA:'TQT', DECANULACION:'DECANULACION',
  INICIO_PVE:'PVE', FIN_PVE:'PVE_FIN', PVE_NO_REALIZADA:'PVE_NO_REALIZADA', PVE_SIN_EXTUBAR:'PVE_SIN_EXTUBAR',
  ANULACION_EVENTO:'ANULACION', CORRECCION_EVENTO:'CORRECCION', INICIO_PRONO:'PRONO', SUPINACION:'SUPINO',
  DESVINCULACION:'DESVINCULACION', RECONEXION:'RECONEXION', CAMBIO_TUBO:'CAMBIO_TUBO',
  CAMBIO_CANULA:'CAMBIO_CANULA', AJUSTE_TUBO:'AJUSTE_TUBO', TERAPIA_FISICA:'KTM', IMT:'IMT',
  EDUCACION:'EDUCACION', AET:'AET', TOMA_CULTIVO:'CULTIVO', TRASLADO_IMAGEN:'IMAGEN',
  ASISTENCIA_PROCEDIMIENTO:'ASISTENCIA', ASISTENCIA_FBC:'ASISTENCIA', EVALUACION_PUNTUAL:'EVALUACION',
  SUSPENSION_SEDACION:'SUSPENSION_SEDACION', SUSPENSION_DVA:'SUSPENSION_DVA', FIN_BNM:'FIN_BNM',
  EVENTO_LIBRE:'NOTA', NOTA_ENTREGA:'NOTA_ENTREGA', TRASLADO_CAMA:'TRASLADO',
  CAMBIO_EQUIPOS:'EQUIPOS', RONDA_EQUIPOS:'RONDA', CAMBIO_HMEF:'FILTRO', CAMBIO_FILTRO:'FILTRO',
  METAS:'METAS', SUPERVISION_SUCCION:'SUPERVISION_SUCCION'
};

/**
 * Pasa a la sábana el historial de UN episodio, sin modificar cama ni evolución.
 * Si Kaptus ya trae pidRce debe coincidir. Si no, el vínculo se entrega en
 * pidRevisado tras comprobarlo fuera de la app; nunca se deduce por cama.
 */
function kaptusIntegrarHistorial(episodioId, pidRevisado, confirmar) {
  // El chequeo de IDs y la inserción comparten el mismo candado. Dos ejecuciones
  // simultáneas del mismo episodio no pueden insertar filas repetidas.
  if (confirmar === true) return conLock(function () { return _knIntegrarHistorial(episodioId, pidRevisado, true); });
  return _knIntegrarHistorial(episodioId, pidRevisado, false);
}

function _knIntegrarHistorial(episodioId, pidRevisado, confirmar) {
  var ep = _knUltimoEpisodio(episodioId);
  if (!ep) throw new Error('Episodio de Kaptus no encontrado.');
  var pid = String(ep.pidRce || pidRevisado || '');
  if (!pid || (ep.pidRce && pidRevisado && String(ep.pidRce) !== String(pidRevisado))) throw new Error('Vínculo contradictorio.');
  if (!_knPidExiste(pid)) throw new Error('Ese PATIENT_ID no existe en RCE.');
  var cama = String(ep.cama || '').match(/(\d+)\s*$/);
  if (!cama) throw new Error('Cama inválida en el episodio original.');
  var controles = _knFilas('CONTROLES').filter(function (c) { return String(c.episodioId) === String(episodioId); });
  var eventos = _knFilas('EVENTOS').filter(function (e) { return String(e.episodioId) === String(episodioId); });
  var pautas = _knFilas('APK').filter(function (a) { return String(a.episodioId) === String(episodioId); });
  var anulados = {}, correcciones = {};
  eventos.slice().sort(function (a, b) { return String(a.registradoEn || '').localeCompare(String(b.registradoEn || '')); }).forEach(function (e) {
    if (e.tipo === 'ANULACION_EVENTO') anulados[String(e.anulaId || '')] = true;
    if (e.tipo === 'CORRECCION_EVENTO' && _knHora(e.en)) correcciones[String(e.corrigeId || '')] = e.en;
  });
  var idsC = {}, idsE = {};
  repoLeerTodos('KAPTUS_CONTROLES').forEach(function (f) { idsC[String(f.ID_CONTROL)] = String(f.PATIENT_ID); });
  repoLeerTodos('KAPTUS_EVENTOS').forEach(function (f) { idsE[String(f.ID_EVENTO)] = String(f.PATIENT_ID); });
  var filasC = [], filasE = [], invalidos = 0, conflictos = 0;
  controles.forEach(function (c) {
    var ts = _knHora(c.registradoEn), id = String(c.id || '');
    if (!id || !ts) { invalidos++; return; }
    if (Object.prototype.hasOwnProperty.call(idsC, id)) { if (idsC[id] !== pid) conflictos++; return; }
    var t = turnoLogicoServidor(ts.slice(0, 10), ts.slice(11, 16));
    filasC.push({ ID_CONTROL:id, ID_CAMA:cama[1], PATIENT_ID:pid, FECHA:t.fecha, TURNO:t.turno,
      TURNO_KEY:t.turnoKey, HORA_TOMA:ts, FIRMA:_kaptusFirmaDe({autor:c.rutAutor},_kaptusFirmasPorCorreo()),
      ESTADO:'vigente', DATOS_JSON:JSON.stringify(_knDatosControl(c)), EVENTOS_JSON:'[]', RECIBIDO_EN:_tsAhora() });
    idsC[id] = pid;
  });
  eventos.forEach(function (e) {
    var cod = _KN_CODIGOS[e.tipo], id = String(e.id || '');
    var ts = _knHora(correcciones[id] || e.realizadaEn || e.registradoEn);
    if (!cod) return;
    if (e.tipo === 'AUTOEXTUBACION' && e.accidental) cod = 'EXTUBACION_ACCIDENTAL';
    if (!id || !ts) { invalidos++; return; }
    if (Object.prototype.hasOwnProperty.call(idsE, id)) { if (idsE[id] !== pid) conflictos++; return; }
    var t = turnoLogicoServidor(ts.slice(0, 10), ts.slice(11, 16));
    filasE.push({ ID_EVENTO:id, ID_CAMA:cama[1], PATIENT_ID:pid, FECHA:t.fecha, TURNO:t.turno,
      TURNO_KEY:t.turnoKey, HORA:ts, CODIGO:cod, FIRMA:_kaptusFirmaDe({autor:e.rutAutor},_kaptusFirmasPorCorreo()),
      ESTADO:anulados[id] || cod === 'ANULACION' || cod === 'CORRECCION' ? 'anulado' : 'vigente',
      DATOS_JSON:JSON.stringify(e.tipo === 'CORRECCION_EVENTO' ? { corrige:e.corrigeId, en:_knHora(e.en) }
        : e.tipo === 'ANULACION_EVENTO' ? { anula:e.anulaId }
        : e.tipo === 'EVENTO_LIBRE' ? { descripcion:String(e.descripcion || '').slice(0, 140) } : {}), RECIBIDO_EN:_tsAhora() });
    idsE[id] = pid;
  });
  pautas.forEach(function (a) {
    var id = String(a.id || '');
    var ts = /^\d{4}-\d{2}-\d{2}$/.test(String(a.fecha || '')) && /^\d{2}:\d{2}$/.test(String(a.hora || ''))
      ? String(a.fecha) + ' ' + String(a.hora) : _knHora(a.registradoEn);
    if (!id || !ts) { invalidos++; return; }
    if (Object.prototype.hasOwnProperty.call(idsE, id)) { if (idsE[id] !== pid) conflictos++; return; }
    var t = turnoLogicoServidor(ts.slice(0, 10), ts.slice(11, 16));
    filasE.push({ ID_EVENTO:id, ID_CAMA:cama[1], PATIENT_ID:pid, FECHA:t.fecha, TURNO:t.turno,
      TURNO_KEY:t.turnoKey, HORA:ts, CODIGO:'APK', FIRMA:_kaptusFirmaDe({autor:a.rutAutor},_kaptusFirmasPorCorreo()),
      ESTADO:'vigente', DATOS_JSON:JSON.stringify({ fecha:a.fecha, hora:a.hora, resultado:a.resultado,
        marcas:Array.isArray(a.marcas) ? a.marcas.join(',') : '', version:String(a.versionPauta || '').slice(0, 40) }),
      RECIBIDO_EN:_tsAhora() });
    idsE[id] = pid;
  });
  var resultado = { episodioKaptus:String(episodioId), patientId:pid,
    controlesNuevos:filasC.length, eventosNuevos:filasE.length, invalidos:invalidos,
    conflictos:conflictos, escrito:false };
  if (confirmar === true) {
    if (invalidos || conflictos) throw new Error('Hay filas inválidas o conflictos de PATIENT_ID: no se escribió el episodio.');
    if (filasC.length) repoInsertarVarios('KAPTUS_CONTROLES', filasC);
    if (filasE.length) repoInsertarVarios('KAPTUS_EVENTOS', filasE);
    resultado.escrito = true;
    return resultado;
  }
  return resultado;
}
