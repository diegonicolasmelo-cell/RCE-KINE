/**
 * rescate_egreso_cama4.gs - HERRAMIENTA DE UN SOLO USO (3-oct-2026).
 *
 * Revierte el egreso registrado POR ERROR hoy en la cama 4. Se pega como
 * archivo NUEVO en el editor de Apps Script, se corre a mano y se BORRA del
 * editor al terminar. No se llama desde api() ni desde el index. No requiere
 * crear version nueva de la implementacion: el editor corre el codigo guardado.
 *
 * Pareja SIMULACRO / CONFIRMAR (convencion de mantenimiento_manuel.gs):
 *   1) rescatarEgresoCama4SIMULACRO()  -> solo lee e informa. No escribe nada.
 *   2) rescatarEgresoCama4CONFIRMAR()  -> respalda y revierte.
 *
 * Que deshace (efectos de svc_camas.gs:darAltaPaciente):
 *   a) fila nueva en ARCHIVO_PACIENTES            -> se borra (tras respaldarla)
 *   b) hito TIPO='egreso' en TIMELINE              -> se borra (tras respaldarlo)
 *   c) evoluciones movidas a EVOLUCIONES_ARCHIVO   -> vuelven a EVOLUCIONES
 *   d) fila de la cama vaciada en CAMAS_ESTADO     -> se repone desde una FOTO
 *      previa al egreso (copia de la planilla; ver _RESC_FUENTE_ID)
 *   La traza DAR_ALTA de AUDIT_LOG NO se toca: se agrega REVERTIR_EGRESO_ERROR.
 *
 * Aborta SIN escribir si: no hay exactamente 1 egreso de la cama 4 en la fecha
 * fijada, la cama 4 la ocupa otro paciente, el episodio esta en otra cama, la
 * foto no es del mismo episodio o sus columnas no calzan con el esquema, o el
 * respaldo falla.
 *
 * Idempotente: si una corrida se corta a la mitad, volver a correr CONFIRMAR
 * termina el trabajo sin duplicar (cada paso salta lo que ya esta hecho).
 *
 * PRIVACIDAD: el registro (Logger) muestra solo PATIENT_ID y conteos, nunca
 * nombre ni RUT. Este archivo no lleva datos de pacientes y no debe llevarlos.
 */

// Reloj y cama FIJOS: el egreso fue el 3-oct-2026. No usar hoyISO(): si se
// corre despues de medianoche, "hoy" ya no es el dia del egreso.
const _RESC_CAMA  = '4';
const _RESC_FECHA = '2026-10-03';
// Identidad del episodio (UUID interno, no es dato de identidad). La fila del
// egreso por error quedo con FECHA_EGRESO vacia (borrada a mano al intentar
// deshacer), asi que se identifica por PATIENT_ID + ID_ARCHIVO, no solo por fecha.
const _RESC_PID   = 'a0a93936-b993-457d-b417-85bbb146d2d6';
const _RESC_ARCH  = 'ARCH_1791038576844_RA6C9';

/**
 * ID de la planilla FUENTE de la fila de la cama (la foto previa al egreso).
 * Se escribe aqui en el editor justo antes de correr. Opciones, de mejor a peor:
 *  1. Copia desde Historial de versiones: Archivo > Historial de versiones >
 *     version inmediatamente ANTERIOR al egreso > menu de 3 puntos > Crear una
 *     copia. Es exacta.
 *  2. El respaldo automatico de hoy (03-04 AM) en la carpeta RCE_KINE_backups
 *     (correr listarBackups() para ver su ID). Puede estar atrasado respecto
 *     de lo guardado en el turno antes del egreso: el simulacro lo avisa.
 * El ID es la parte de la URL entre /d/ y /edit.
 */
const _RESC_FUENTE_ID = '';

function rescatarEgresoCama4SIMULACRO() { return _rescEgreso(false); }
function rescatarEgresoCama4CONFIRMAR() { return _rescEgreso(true); }

function _rescEgreso(escribir) {
  const log = [];
  const p = function (m) { log.push(m); Logger.log(m); };
  p(escribir ? '=== REVERSION REAL ===' : '=== SIMULACRO (no se escribe nada) ===');
  p('cama ' + _RESC_CAMA + ' - egreso del ' + _RESC_FECHA);

  if (!escribir) {
    const plan = _rescPlan(p);
    if (plan) {
      p('');
      p('Todo calza. Si es el paciente correcto, correr rescatarEgresoCama4CONFIRMAR().');
    }
    return log.join('\n');
  }

  const r = conLock(function () {
    const plan = _rescPlan(p);
    if (!plan) return null;
    return _rescEjecutar(plan, p) || null;
  });
  if (r && r.ok === false) p('NO SE PUDO TOMAR EL CANDADO: ' + r.error + ' - reintentar en un minuto.');
  return log.join('\n');
}

/** Lee todo, valida todo y devuelve el plan; null = abortar (ya informado). */
function _rescPlan(p) {
  const aborta = function (m) { p('ABORTA sin cambiar nada: ' + m); return null; };
  const cama = _RESC_CAMA, fecha = _RESC_FECHA;

  // 1 - el egreso: exactamente UNA fila de ARCHIVO_PACIENTES
  const cands = repoLeerTodos('ARCHIVO_PACIENTES').filter(function (a) {
    const fe = _statISO(a.FECHA_EGRESO);
    return String(a.CAMA_ORIGEN).trim() === cama && String(a.PATIENT_ID).trim() === _RESC_PID &&
           String(a.ID_ARCHIVO).trim() === _RESC_ARCH && (fe === fecha || fe === '');
  });
  if (cands.length === 0) {
    // Puede ser una re-corrida que ya termino: lo dice el estado de la cama.
    const c0 = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', cama);
    if (c0 && esVerdadero(c0.OCUPADA) && c0.PATIENT_ID) {
      return aborta('no hay egreso de la cama ' + cama + ' el ' + fecha +
        ' en ARCHIVO_PACIENTES y la cama esta ocupada (PATIENT_ID ' + c0.PATIENT_ID +
        '). Si ya se corrio CONFIRMAR, el rescate esta hecho.');
    }
    return aborta('0 egresos de la cama ' + cama + ' el ' + fecha + ' en ARCHIVO_PACIENTES.');
  }
  if (cands.length > 1) {
    return aborta(cands.length + ' egresos de la cama ' + cama + ' el ' + fecha +
      ' (IDs ' + cands.map(function (a) { return a.ID_ARCHIVO; }).join(', ') + '). Hay que decidir a mano.');
  }
  const arch = cands[0];
  const pid = String(arch.PATIENT_ID || '').trim();
  if (!pid) return aborta('el egreso ' + arch.ID_ARCHIVO + ' no tiene PATIENT_ID.');
  p('egreso: ' + arch.ID_ARCHIVO + ' - PATIENT_ID ' + pid + ' - motivo: ' + (arch.MOTIVO_EGRESO || '(vacio)'));

  // 2 - la cama: libre, o ya repuesta con el MISMO episodio (re-corrida)
  const camaAhora = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', cama);
  if (!camaAhora) return aborta('la cama ' + cama + ' no existe en CAMAS_ESTADO.');
  const pidCama = String(camaAhora.PATIENT_ID || '').trim();
  let camaYaRepuesta = false;
  if (esVerdadero(camaAhora.OCUPADA) || pidCama) {
    if (pidCama !== pid) {
      return aborta('la cama ' + cama + ' ya la ocupa OTRO episodio (PATIENT_ID ' +
        (pidCama || '(vacio)') + '). No se pisa a otro paciente.');
    }
    camaYaRepuesta = true;
    p('cama ' + cama + ': ya tiene este episodio (re-corrida) - no se vuelve a reponer.');
  } else {
    p('cama ' + cama + ': libre (como la dejo el egreso).');
  }
  const otras = repoLeerTodos('CAMAS_ESTADO').filter(function (c) {
    return String(c.PATIENT_ID || '').trim() === pid && String(c.ID_CAMA).trim() !== cama;
  });
  if (otras.length) return aborta('el episodio ya esta activo en la cama ' + otras[0].ID_CAMA + '.');

  // 3 - el hito de egreso en TIMELINE
  const hitos = repoLeerTodos('TIMELINE', 'PATIENT_ID', pid).filter(function (h) {
    return String(h.TIPO) === 'egreso' && String(h.ID_CAMA).trim() === cama && _statISO(h.FECHA) === fecha;
  });
  if (hitos.length > 1) return aborta(hitos.length + ' hitos de egreso del episodio ese dia. Revisar a mano.');
  p('TIMELINE: ' + hitos.length + ' hito de egreso a borrar' + (hitos.length ? ' (' + hitos[0].ID_HITO + ')' : ''));

  // 4 - las evoluciones archivadas del episodio
  const vivas = repoLeerTodos('EVOLUCIONES', 'PATIENT_ID', pid);
  const idsVivas = {};
  vivas.forEach(function (e) { idsVivas[String(e.ID_EVOLUCION)] = true; });
  const archivadas = repoLeerTodos('EVOLUCIONES_ARCHIVO', 'PATIENT_ID', pid);
  const ajenasCama = archivadas.filter(function (e) { return String(e.ID_CAMA).trim() !== cama; });
  if (ajenasCama.length) {
    return aborta(ajenasCama.length + ' evolucion(es) archivadas del episodio estan en OTRA cama ' +
      '(traslado previo). Revisar a mano antes de moverlas.');
  }
  const vistos = {};
  for (let i = 0; i < archivadas.length; i++) {
    const id = String(archivadas[i].ID_EVOLUCION);
    if (vistos[id]) return aborta('ID_EVOLUCION repetido dentro de EVOLUCIONES_ARCHIVO: ' + id + '. Revisar a mano.');
    vistos[id] = true;
  }
  const aInsertar = archivadas.filter(function (e) { return !idsVivas[String(e.ID_EVOLUCION)]; });
  p('EVOLUCIONES_ARCHIVO: ' + archivadas.length + ' del episodio (' + aInsertar.length +
    ' vuelven a EVOLUCIONES, ' + (archivadas.length - aInsertar.length) + ' ya estaban y solo se quitan del archivo)');
  p('EVOLUCIONES (viva): ' + vivas.length + ' del episodio antes del rescate');
  // Huerfanas: evoluciones de la cama SIN PATIENT_ID que el barrido dejo en el
  // archivo. NO se mueven (CONFIRMAR no las toca); se LISTAN (solo cuenta y
  // TURNO_KEY, nada personal) las que caen dentro del episodio para que se
  // decida a mano si se devuelven.
  const desde = _statISO(arch.FECHA_INGRESO), hasta = _statISO(arch.FECHA_EGRESO) || fecha;
  const huerfanas = repoLeerTodos('EVOLUCIONES_ARCHIVO', 'ID_CAMA', cama).filter(function (e) {
    return !String(e.PATIENT_ID || '').trim();
  });
  const enRango = huerfanas.filter(function (e) {
    const d = String(e.TURNO_KEY || '').slice(0, 10);
    return d && d >= desde && d <= hasta;
  });
  p('HUERFANAS (cama ' + cama + ' sin PATIENT_ID en EVOLUCIONES_ARCHIVO): ' + huerfanas.length +
    ' en total, ' + enRango.length + ' dentro del episodio (' + desde + ' a ' + hasta + '). CONFIRMAR NO las mueve.');
  enRango.forEach(function (e) { p('  - huerfana con TURNO_KEY ' + e.TURNO_KEY); });
  if (enRango.length) p('  Decidir a mano si corresponden a este paciente (ver PROCEDIMIENTO, paso 5).');

  // 5 - la foto de la cama previa al egreso
  let fuente = null;
  if (!camaYaRepuesta) {
    fuente = _rescLeerFuente(pid, arch, p);
    if (!fuente) return null;
  }

  // 6 - traza en AUDIT_LOG (solo informativa)
  const trazas = repoLeerTodos('AUDIT_LOG', 'PATIENT_ID', pid).filter(function (a) {
    return String(a.ACCION) === 'DAR_ALTA' && String(a.TIMESTAMP).slice(0, 10) === fecha;
  }).length;
  p('AUDIT_LOG: ' + trazas + ' traza(s) DAR_ALTA del episodio ese dia (no se tocan)');

  return { pid: pid, arch: arch, hitos: hitos, archivadas: archivadas, aInsertar: aInsertar,
           nVivasAntes: vivas.length, camaAhora: camaAhora, fuente: fuente, camaYaRepuesta: camaYaRepuesta };
}

/** Lee la fila de la cama en la planilla foto y la valida contra el episodio. */
function _rescLeerFuente(pid, arch, p) {
  const aborta = function (m) { p('ABORTA sin cambiar nada: ' + m); return null; };
  const id = String(_RESC_FUENTE_ID || '').trim();
  if (!id) {
    p('Falta la foto previa al egreso en _RESC_FUENTE_ID.');
    try {
      const lb = listarBackups();
      p('Respaldos disponibles (listarBackups): ' + JSON.stringify(lb && lb.data ? lb.data : lb).slice(0, 1500));
    } catch (e) { p('(no se pudieron listar los respaldos: ' + e.message + ')'); }
    return aborta('sin foto de la cama no se reponen via aerea, soporte ni relojes de dias.');
  }
  if (id === SpreadsheetApp.getActiveSpreadsheet().getId()) {
    return aborta('_RESC_FUENTE_ID apunta a la planilla VIVA; debe ser la copia previa al egreso.');
  }
  let ss;
  try { ss = SpreadsheetApp.openById(id); } catch (e) { return aborta('no se pudo abrir la foto: ' + e.message); }
  const h = ss.getSheetByName('CAMAS_ESTADO');
  if (!h) return aborta('la foto no tiene hoja CAMAS_ESTADO.');
  const total = TOTAL_COLS.CAMAS_ESTADO, fi = FILA_DATOS.CAMAS_ESTADO, col = COL.CAMAS_ESTADO;
  if (h.getLastColumn() < total) {
    return aborta('la foto tiene ' + h.getLastColumn() + ' columnas en CAMAS_ESTADO y el esquema ' + total + '.');
  }
  // El encabezado debe calzar con el esquema actual, columna por columna.
  const nombres = ESQUEMA.CAMAS_ESTADO.cols.map(function (c) { return c[0]; });
  const enc = h.getRange(1, 1, fi - 1, total).getValues();
  const filaEnc = enc.filter(function (r) { return String(r[col.ID_CAMA - 1]).trim() === 'ID_CAMA'; })[0];
  if (!filaEnc) return aborta('no encontre la fila de encabezados de CAMAS_ESTADO en la foto.');
  for (let i = 0; i < total; i++) {
    if (String(filaEnc[i]).trim() !== nombres[i]) {
      return aborta('columna ' + (i + 1) + ' de la foto es "' + filaEnc[i] + '" y el esquema espera "' +
        nombres[i] + '". La foto es de otra version del esquema.');
    }
  }
  const ult = h.getLastRow();
  if (ult < fi) return aborta('la foto no tiene camas.');
  const datos = h.getRange(fi, 1, ult - fi + 1, total).getValues();
  const filas = datos.filter(function (r) { return String(r[col.ID_CAMA - 1]).trim() === _RESC_CAMA; });
  if (filas.length !== 1) return aborta(filas.length + ' filas de la cama ' + _RESC_CAMA + ' en la foto.');
  const raw = filas[0];
  const o = esquemaFilaAObjeto('CAMAS_ESTADO', raw);
  if (String(o.PATIENT_ID || '').trim() !== pid || !esVerdadero(o.OCUPADA)) {
    return aborta('en la foto la cama ' + _RESC_CAMA + ' no tiene este episodio ocupandola (PATIENT_ID ' +
      (o.PATIENT_ID || '(vacio)') + '). La foto es POSTERIOR al egreso o de otro paciente.');
  }
  // Identidad del episodio: la foto y el resumen del egreso deben coincidir.
  const iguales = ['COD_PACIENTE', 'FECHA_INGRESO', 'TS_INGRESO'];
  for (let k = 0; k < iguales.length; k++) {
    const c = iguales[k];
    if (String(o[c] || '').trim() !== String(arch[c] || '').trim()) {
      return aborta(c + ' de la foto no coincide con el del egreso. No es el mismo episodio.');
    }
  }
  p('foto: "' + ss.getName() + '" - cama ' + _RESC_CAMA + ' con este episodio, ' +
    'via aerea ' + o.VIA_AEREA + ', soporte ' + o.SOPORTE + ', ultimo turno ' + (o.ULTIMO_TURNO_KEY || '(vacio)'));

  // Aviso de foto atrasada: el ultimo turno guardado es posterior a la foto.
  const evos = repoLeerTodos('EVOLUCIONES', 'PATIENT_ID', pid)
    .concat(repoLeerTodos('EVOLUCIONES_ARCHIVO', 'PATIENT_ID', pid));
  const ultima = evos.sort(function (a, b) { return String(a.TURNO_KEY).localeCompare(String(b.TURNO_KEY)); }).pop();
  if (ultima && String(ultima.TURNO_KEY) > String(o.ULTIMO_TURNO_KEY || '')) {
    p('AVISO: el ultimo turno guardado (' + ultima.TURNO_KEY + ') es POSTERIOR a la foto (' +
      (o.ULTIMO_TURNO_KEY || 'sin turno') + '). Tras el rescate hay que abrir la cama y volver a guardar ese turno.');
  }
  if (ultima) {
    const vaF = String(ultima.VENT_VIA_AEREA_FINAL || ultima.VENT_VIA_AEREA || '');
    const sopF = String(ultima.VENT_SOPORTE_FINAL || ultima.VENT_SOPORTE || '');
    if ((vaF && vaF !== String(o.VIA_AEREA)) || (sopF && sopF !== String(o.SOPORTE))) {
      p('AVISO: la ultima evolucion termina en via aerea ' + (vaF || '?') + ' / soporte ' + (sopF || '?') +
        ' y la foto dice ' + o.VIA_AEREA + ' / ' + o.SOPORTE + '. Revisar la tarjeta tras el rescate.');
    }
  }

  // Campos a reponer: TODO menos la clave y el cache de hitos (se reconstruye).
  const campos = {};
  nombres.forEach(function (n, i) {
    if (n === 'ID_CAMA' || n === 'TIMELINE_JSON') return;
    campos[n] = raw[i];
  });
  return { nombre: ss.getName(), id: id, raw: raw, campos: campos };
}

/** Respaldo primero; luego reponer antes de borrar. Cada paso salta lo hecho. */
function _rescEjecutar(plan, p) {
  const pid = plan.pid, cama = _RESC_CAMA;

  // 1 - respaldo completo de la planilla (si falla, no se toca nada)
  try {
    const rb = backupDiario();
    if (!rb || !rb.ok) { p('RESPALDO FALLO (' + ((rb && rb.error) || 'sin detalle') + ') - no se toco nada.'); return; }
    p('respaldo completo OK: ' + rb.data.nombre);
  } catch (e) { p('RESPALDO FALLO (' + e + ') - no se toco nada.'); return; }

  // 2 - respaldo puntual de cada fila afectada en RESPALDO_REVERSION (misma planilla)
  try {
    const n = _rescRespaldarFilas(plan);
    p('RESPALDO_REVERSION: ' + n + ' fila(s) copiadas');
  } catch (e) { p('RESPALDO_REVERSION FALLO (' + e.message + ') - no se toco nada.'); return; }

  // 3 - reponer la cama (antes de borrar nada: el dato nunca queda en cero lugares)
  if (!plan.camaYaRepuesta) {
    if (!repoActualizar('CAMAS_ESTADO', 'ID_CAMA', cama, plan.fuente.campos)) {
      p('ERROR: no se encontro la fila de la cama al reponer. Nada se borro; revisar.'); return;
    }
    SpreadsheetApp.flush();
    p('cama ' + cama + ' repuesta desde la foto');
  }

  // 4 - evoluciones de vuelta a la hoja viva
  if (plan.aInsertar.length) repoInsertarVarios('EVOLUCIONES', plan.aInsertar);
  SpreadsheetApp.flush();
  const idsArch = {};
  plan.archivadas.forEach(function (e) { idsArch[String(e.ID_EVOLUCION)] = true; });
  const vivasAhora = {};
  repoLeerTodos('EVOLUCIONES', 'PATIENT_ID', pid).forEach(function (e) { vivasAhora[String(e.ID_EVOLUCION)] = true; });
  const faltan = Object.keys(idsArch).filter(function (id) { return !vivasAhora[id]; });
  if (faltan.length) {
    p('ERROR: ' + faltan.length + ' evolucion(es) no aparecen en EVOLUCIONES tras insertar. ' +
      'Se detiene ANTES de quitarlas del archivo (no se pierde nada). Re-correr CONFIRMAR.');
    return;
  }
  p('EVOLUCIONES: ' + plan.aInsertar.length + ' repuestas');

  // 5 - quitarlas del archivo (solo las de este episodio que ya estan vivas)
  const nQ = repoEliminarDonde('EVOLUCIONES_ARCHIVO', function (e) {
    return String(e.PATIENT_ID || '').trim() === pid && !!idsArch[String(e.ID_EVOLUCION)] && !!vivasAhora[String(e.ID_EVOLUCION)];
  });
  p('EVOLUCIONES_ARCHIVO: ' + nQ + ' quitadas');

  // 6 - hito de egreso
  const idsHito = {};
  plan.hitos.forEach(function (h) { idsHito[String(h.ID_HITO)] = true; });
  const nH = plan.hitos.length ? repoEliminarDonde('TIMELINE', function (h) { return !!idsHito[String(h.ID_HITO)]; }) : 0;
  p('TIMELINE: ' + nH + ' hito(s) de egreso quitados');

  // 7 - resumen del egreso (ultimo: mientras exista, una re-corrida encuentra el caso)
  const idArch = String(plan.arch.ID_ARCHIVO);
  const nA = repoEliminarDonde('ARCHIVO_PACIENTES', function (a) { return String(a.ID_ARCHIVO) === idArch; });
  p('ARCHIVO_PACIENTES: ' + nA + ' fila quitada (' + idArch + ')');

  // 8 - cache de hitos de la cama y traza
  _sincronizarTimelineCama(cama);
  auditar({
    email: '', firma: 'MANTENIMIENTO', accion: 'REVERTIR_EGRESO_ERROR', entidad: 'CAMAS_ESTADO',
    idEntidad: cama, patientId: pid,
    resumen: 'egreso por error revertido: ' + idArch + ' borrado, ' + plan.aInsertar.length +
      ' evoluciones repuestas, ' + nH + ' hito egreso quitado' +
      (plan.fuente ? ', cama desde foto "' + plan.fuente.nombre + '"' : '') + '. Respaldo en RESPALDO_REVERSION.',
  });
  SpreadsheetApp.flush();

  // 9 - comprobacion final
  const c = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', cama);
  const quedanArch = repoLeerTodos('ARCHIVO_PACIENTES', 'PATIENT_ID', pid).length;
  const quedanEvoArch = repoLeerTodos('EVOLUCIONES_ARCHIVO', 'PATIENT_ID', pid).length;
  const vivasFin = repoLeerTodos('EVOLUCIONES', 'PATIENT_ID', pid);
  const ids = {}; let dup = 0;
  vivasFin.forEach(function (e) { const k = String(e.ID_EVOLUCION); if (ids[k]) dup++; ids[k] = true; });
  const egresosHito = repoLeerTodos('TIMELINE', 'PATIENT_ID', pid).filter(function (h) { return String(h.TIPO) === 'egreso'; }).length;
  const okFinal = c && esVerdadero(c.OCUPADA) && String(c.PATIENT_ID) === pid && quedanArch === 0 &&
                  quedanEvoArch === 0 && dup === 0 && egresosHito === 0 &&
                  vivasFin.length === plan.nVivasAntes + plan.aInsertar.length;
  p('');
  p('COMPROBACION: cama ocupada por el episodio=' + !!(c && esVerdadero(c.OCUPADA) && String(c.PATIENT_ID) === pid) +
    ' | ARCHIVO_PACIENTES del episodio=' + quedanArch + ' | EVOLUCIONES_ARCHIVO del episodio=' + quedanEvoArch +
    ' | EVOLUCIONES vivas=' + vivasFin.length + ' (esperado ' + (plan.nVivasAntes + plan.aInsertar.length) + ')' +
    ' | ID_EVOLUCION duplicados=' + dup + ' | hitos de egreso=' + egresosHito);
  p(okFinal ? 'RESCATE COMPLETO. Recargar la app y revisar la tarjeta de la cama ' + cama + '.'
            : 'ALGO NO CALZA: no tocar nada mas, avisar con este registro.');
}

/** Copia cada fila afectada (en orden de esquema) a RESPALDO_REVERSION. */
function _rescRespaldarFilas(plan) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let h = ss.getSheetByName('RESPALDO_REVERSION');
  if (!h) {
    h = ss.insertSheet('RESPALDO_REVERSION');
    h.getRange(1, 1, 1, 4).setValues([['TS_RESPALDO', 'HOJA_ORIGEN', 'NOTA', 'VALORES (columnas en orden de esquema) ->']]);
  }
  const ts = ahoraTS();
  const filas = [];
  const agrega = function (hoja, nota, arr) { filas.push([ts, hoja, nota].concat(arr)); };
  const encab = function (hoja) {
    agrega(hoja, '#COLUMNAS', ESQUEMA[hoja].cols.map(function (c) { return c[0]; }));
  };
  encab('ARCHIVO_PACIENTES');
  agrega('ARCHIVO_PACIENTES', 'fila del egreso (se borra)', esquemaObjetoAFila('ARCHIVO_PACIENTES', plan.arch));
  if (plan.hitos.length) {
    encab('TIMELINE');
    plan.hitos.forEach(function (x) { agrega('TIMELINE', 'hito de egreso (se borra)', esquemaObjetoAFila('TIMELINE', x)); });
  }
  if (plan.archivadas.length) {
    encab('EVOLUCIONES_ARCHIVO');
    plan.archivadas.forEach(function (x) {
      agrega('EVOLUCIONES_ARCHIVO', 'evolucion archivada (vuelve a EVOLUCIONES)', esquemaObjetoAFila('EVOLUCIONES_ARCHIVO', x));
    });
  }
  encab('CAMAS_ESTADO');
  agrega('CAMAS_ESTADO', 'cama ANTES del rescate', esquemaObjetoAFila('CAMAS_ESTADO', plan.camaAhora));
  if (plan.fuente) agrega('CAMAS_ESTADO', 'cama en la FOTO ' + plan.fuente.id, plan.fuente.raw);

  const ancho = filas.reduce(function (m, f) { return Math.max(m, f.length); }, 0);
  const norm = filas.map(function (f) { while (f.length < ancho) f.push(''); return f; });
  const desde = Math.max(h.getLastRow() + 1, 2);
  if (h.getMaxColumns() < ancho) h.insertColumnsAfter(h.getMaxColumns(), ancho - h.getMaxColumns());
  _repoAsegurarFilas(h, desde + norm.length - 1);
  h.getRange(desde, 1, norm.length, ancho).setValues(norm);
  SpreadsheetApp.flush();
  // Verificacion: lo escrito se puede leer de vuelta.
  const leidas = h.getRange(desde, 1, norm.length, 2).getValues()
    .filter(function (r) { return String(r[0]) !== '' && String(r[1]) !== ''; }).length;
  if (leidas !== norm.length) throw new Error('se escribieron ' + norm.length + ' y se leen ' + leidas);
  return norm.length;
}
