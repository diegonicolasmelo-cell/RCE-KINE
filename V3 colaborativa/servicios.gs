/**
 * servicios.gs — TODOS los servicios en un solo archivo (fusión de los 29 svc_*.gs).
 * En Apps Script los archivos comparten un único espacio global, así que esta
 * fusión es puramente organizativa: mismo código, menos pegado.
 */


// ════════════════════════════════════════════════════════════════════
// ── svc_auditoria.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_auditoria.gs — Control de calidad del registro (solo lectura).
 * Recorre los episodios ACTIVOS (pacientes ingresados) y detecta:
 *   1. huecos      — turnos sin evolución dentro del episodio + atraso del último registro
 *   2. transicion  — cambios de vía aérea/soporte entre turnos sin evento que los explique
 *   3. evaluacion  — cooperador sin MRC/FSS o con evaluación envejecida (EVAL_DIAS_ALERTA)
 *   4. pve         — candidato a PVE con racha de turnos sin PVE (PVE_TURNOS_ALERTA)
 *   5. clones      — parámetros idénticos N turnos seguidos (evolución fantasma)
 * Es la red de seguridad de las defensas en línea (avisos del panel/entrega):
 * mide lo que igual se escapó. No modifica ninguna hoja.
 */

/** Turno siguiente a una TURNO_KEY: Dia→Noche mismo día; Noche→Dia del día siguiente. */
function _audTurnoSiguiente(key) {
  const p = String(key).split('-');           // [yyyy, mm, dd, turno]
  const fecha = p[0] + '-' + p[1] + '-' + p[2];
  if (p[3] === 'Dia') return fecha + '-Noche';
  const d = new Date(parseInt(p[0]), parseInt(p[1]) - 1, parseInt(p[2]));
  d.setDate(d.getDate() + 1);
  const pad = function (n) { return ('0' + n).slice(-2); };
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '-Dia';
}

/** Estado final de un turno: campos *_FINAL si el evento los dejó; si no, el estado registrado. */
function _audFin(e, base, fin) {
  const f = e[fin];
  return (f !== undefined && f !== null && f !== '') ? f : (e[base] || '');
}

function auditoriaCalidad() {
  try {
    const hoy = hoyISO();
    const cutEval = parseInt(leerConfig('EVAL_DIAS_ALERTA', '5')) || 5;
    const cutPve = parseInt(leerConfig('PVE_TURNOS_ALERTA', '2')) || 2;
    const inv = function (x) { return x === 'TOT' || x === 'TQT'; };

    const camas = repoLeerTodos('CAMAS_ESTADO').filter(function (c) { return esVerdadero(c.OCUPADA); })
      .map(function (c) { return typeof _espejoVigente_ === 'function' ? _espejoVigente_(c) : c; });   // 📅 sin restos del paciente anterior
    const evosAll = repoLeerTodos('EVOLUCIONES');
    const porPid = {};
    evosAll.forEach(function (e) {
      if (e.PATIENT_ID) (porPid[e.PATIENT_ID] = porPid[e.PATIENT_ID] || []).push(e);
    });

    // Huella de mediciones para detectar clones (mismos campos que la réplica marca en ámbar)
    const HUELLA = ['VENT_FIO2', 'VENT_PEEP', 'VENT_VT', 'VENT_FR', 'VENT_SPO2', 'VENT_PS',
      'VENT_IPAP', 'VENT_EPAP', 'SED_TIPO', 'SED_SAS', 'HEMO_ESTADO', 'HEMO_DVA'];
    const huella = function (e) {
      const vals = HUELLA.map(function (k) { return (e[k] === undefined || e[k] === null) ? '' : String(e[k]); });
      return vals.join('|') === '|||||||||||' ? '' : vals.join('|');   // '' = sin mediciones
    };

    const resumen = { huecos: 0, transicion: 0, evaluacion: 0, pve: 0, clones: 0, texto: 0 };
    const filas = [];

    camas.forEach(function (c) {
      const h = [];   // hallazgos de esta cama: {tipo, sev:'rojo'|'ambar', texto}
      const add = function (tipo, sev, texto) { h.push({ tipo: tipo, sev: sev, texto: texto }); resumen[tipo]++; };
      const evos = (porPid[c.PATIENT_ID] || []).slice()
        .sort(function (a, b) { return String(a.TURNO_KEY).localeCompare(String(b.TURNO_KEY)); });

      // ── 1) Huecos: turnos faltantes ENTRE registros + atraso del último ──
      if (!evos.length) {
        if (c.FECHA_INGRESO && diasEntre(c.FECHA_INGRESO, hoy) >= 1)
          add('huecos', 'rojo', 'Ingresado el ' + String(c.FECHA_INGRESO).slice(0, 10) + ' sin ninguna evolución del episodio');
      } else {
        let faltantes = [];
        for (let i = 1; i < evos.length; i++) {
          let k = _audTurnoSiguiente(evos[i - 1].TURNO_KEY), tope = 0;
          while (k < String(evos[i].TURNO_KEY) && tope < 90) { faltantes.push(k); k = _audTurnoSiguiente(k); tope++; }
        }
        if (faltantes.length) {
          const det = faltantes.slice(0, 6).map(function (k) {
            const p = k.split('-'); return p[2] + '-' + p[1] + ' ' + (p[3] === 'Dia' ? '☀️' : '🌙');
          }).join(', ');
          add('huecos', 'rojo', faltantes.length + ' turno(s) sin evolución dentro del episodio: ' + det + (faltantes.length > 6 ? '…' : ''));
        }
        const ultFecha = String(evos[evos.length - 1].TURNO_KEY).slice(0, 10);
        const atraso = diasEntre(ultFecha, hoy);
        if (atraso >= 1) add('huecos', atraso >= 2 ? 'rojo' : 'ambar', 'Última evolución hace ' + atraso + ' día(s) (' + ultFecha + ')');
      }

      // ── 2) Transiciones sin evento (entre turnos consecutivos registrados) ──
      for (let i = 1; i < evos.length; i++) {
        const prev = evos[i - 1], cur = evos[i];
        const vaPrev = _audFin(prev, 'VENT_VIA_AEREA', 'VENT_VIA_AEREA_FINAL');
        const sopPrev = _audFin(prev, 'VENT_SOPORTE', 'VENT_SOPORTE_FINAL');
        const vaCur = cur.VENT_VIA_AEREA || '';
        const sopCur = cur.VENT_SOPORTE || '';
        if (!vaPrev || !vaCur) continue;
        const tk = String(cur.TURNO_KEY);
        const et = tk.slice(8, 10) + '-' + tk.slice(5, 7) + ' ' + (tk.indexOf('Noche') !== -1 ? '🌙' : '☀️');
        if (vaPrev === 'TOT' && !inv(vaCur) && !esVerdadero(cur.EXT_OCURRIO))
          add('transicion', 'rojo', 'Salió de TOT (→ ' + vaCur + ') sin extubación registrada — turno ' + et);
        if (vaPrev === 'TQT' && vaCur === 'Natural' && !esVerdadero(cur.DECAN_OCURRIO))
          add('transicion', 'rojo', 'Salió de TQT (→ Natural) sin decanulación registrada — turno ' + et);
        if (!inv(vaPrev) && inv(vaCur) && !esVerdadero(cur.INTUB_OCURRIO) && !esVerdadero(cur.EXT_REINTUB) && !esVerdadero(cur.TQT_OCURRIO))
          add('transicion', 'rojo', 'Pasó de ' + vaPrev + ' a ' + vaCur + ' sin intubación/reintubación registrada — turno ' + et);
        if (vaPrev === 'TOT' && vaCur === 'TQT' && !esVerdadero(cur.TQT_OCURRIO))
          add('transicion', 'ambar', 'Pasó de TOT a TQT sin traqueostomía registrada — turno ' + et);
        if (sopPrev === 'VM' && sopCur && sopCur !== 'VM' && vaPrev === 'TQT' && vaCur === 'TQT' &&
            !/DESVINCULACI/i.test(String(cur.PROC_RESUMEN || '')) && !esVerdadero(cur.DECAN_OCURRIO))
          add('transicion', 'ambar', 'Salió de VM con TQT (→ ' + sopCur + ') sin desvinculación registrada — turno ' + et);
      }

      // ── 3) Evaluaciones: cooperador sin MRC/FSS o envejecidas ──
      if (/^cooperador$/i.test(String(c.ULT_COOP || '').trim())) {
        const edad = function (f) { const iso = f ? String(f).slice(0, 10) : ''; return iso ? diasEntre(iso, hoy) : null; };
        if (c.ULT_MRC === '' || c.ULT_MRC == null) add('evaluacion', 'ambar', 'Cooperador sin MRC-SS del episodio');
        else { const e1 = edad(c.ULT_MRC_FECHA); if (e1 != null && e1 > cutEval) add('evaluacion', 'ambar', 'MRC-SS hace ' + e1 + ' días (corte ' + cutEval + ')'); }
        if (c.ULT_FSS === '' || c.ULT_FSS == null) add('evaluacion', 'ambar', 'Cooperador sin FSS-ICU del episodio');
        else { const e2 = edad(c.ULT_FSS_FECHA); if (e2 != null && e2 > cutEval) add('evaluacion', 'ambar', 'FSS-ICU hace ' + e2 + ' días (corte ' + cutEval + ')'); }
      }

      // ── 4) Candidato a PVE que insiste (misma racha que la entrega) ──
      if (String(c.SOPORTE) === 'VM' && esVerdadero(c.WEAN_CAND_PVE)) {
        let racha = 0;
        for (let i = evos.length - 1; i >= 0; i--) {
          if (_turnoCandidatoPve(evos[i])) racha++; else break;
        }
        if (racha >= cutPve) add('pve', 'ambar', 'Candidato a PVE hace ' + racha + ' turnos sin PVE registrada');
      }

      // ── 5) Clones: mediciones idénticas N turnos seguidos ──
      if (evos.length >= 3) {
        const fpUlt = huella(evos[evos.length - 1]);
        if (fpUlt) {
          let n = 1;
          for (let i = evos.length - 2; i >= 0; i--) {
            if (huella(evos[i]) === fpUlt) n++; else break;
          }
          if (n >= 3) add('clones', 'ambar', 'Mediciones idénticas (FiO₂/PEEP/VT/FR/SpO₂/sedación/HDN) en los últimos ' + n + ' turnos — revisar si se están re-midiendo');
        }
      }

      // ── 6) Textos editados a mano (informativo): insumo para refinar el motor ──
      const editados = evos.filter(function (e) { return esVerdadero(e.TEXTO_MANUAL); });
      if (editados.length) {
        const dets = editados.slice(-4).map(function (e) {
          const k = String(e.TURNO_KEY); return k.slice(8, 10) + '-' + k.slice(5, 7) + ' ' + (k.indexOf('Noche') !== -1 ? '🌙' : '☀️');
        }).join(', ');
        add('texto', 'info', 'Texto retocado a mano en ' + editados.length + ' turno(s): ' + dets +
          (editados.length > 4 ? '…' : '') + ' — compara con el texto del motor para ver qué frases afinar');
      }

      if (h.length) filas.push({ cama: String(c.ID_CAMA), nombre: c.NOMBRE || '', cod: c.COD_PACIENTE || '', hallazgos: h });
    });

    filas.sort(function (a, b) { return (parseInt(a.cama) || 0) - (parseInt(b.cama) || 0); });
    return ok({
      generado: ahoraTS(), fecha: hoy,
      camasRevisadas: camas.length, camasConHallazgos: filas.length,
      cortes: { evalDias: cutEval, pveTurnos: cutPve },
      resumen: resumen, filas: filas,
    });
  } catch (e) { return err('auditoriaCalidad: ' + e.message, ERR.INTERNO, e); }
}


// ════════════════════════════════════════════════════════════════════
// ── svc_backup.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_backup.gs — Respaldo diario automático a Google Drive.
 *
 * Crea una copia completa de la planilla en la carpeta "RCE_KINE_backups"
 * (auto-creada en Mi Drive la primera vez; su ID queda en ScriptProperties)
 * y rota el historial manteniendo los últimos CONFIG.BACKUP_MAX_DIARIOS.
 *
 * PUESTA EN MARCHA (una sola vez, desde el editor de Apps Script):
 *   1) Ejecutar `instalarTriggerBackup` y autorizar Drive → instala el
 *      activador diario (03-04 AM) y corre el primer backup de prueba.
 *   2) Verificar con `listarBackups()`.
 * Restaurar: `restaurarDesdeBackup(idBackup)` crea una COPIA del respaldo
 * (nunca sobreescribe la planilla activa).
 */

const BACKUP_FOLDER_NAME = 'RCE_KINE_backups';
const BACKUP_PROP_FOLDER_ID = 'BACKUP_FOLDER_ID';

/** Carpeta de backups (la crea si no existe; cachea el ID en ScriptProperties). */
function _obtenerCarpetaBackup() {
  const props = PropertiesService.getScriptProperties();
  let folderId = props.getProperty(BACKUP_PROP_FOLDER_ID);
  if (folderId) {
    try {
      const carpeta = DriveApp.getFolderById(folderId);
      if (!carpeta.isTrashed()) return carpeta;
      console.warn('Carpeta de backups en papelera. Creando nueva.');
    } catch (e) { console.warn('ID de carpeta guardado inválido, creando nueva.'); }
  }
  const existentes = DriveApp.getRootFolder().getFoldersByName(BACKUP_FOLDER_NAME);
  if (existentes.hasNext()) {
    const carpeta = existentes.next();
    props.setProperty(BACKUP_PROP_FOLDER_ID, carpeta.getId());
    return carpeta;
  }
  const nueva = DriveApp.createFolder(BACKUP_FOLDER_NAME);
  props.setProperty(BACKUP_PROP_FOLDER_ID, nueva.getId());
  console.log('✨ Carpeta de backups creada: ' + nueva.getUrl());
  return nueva;
}

/** Función principal — la ejecuta el activador diario. */
function backupDiario() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const carpeta = _obtenerCarpetaBackup();
    const fecha = Utilities.formatDate(new Date(), leerConfig('TIMEZONE', 'America/Santiago'), 'yyyy-MM-dd_HH-mm');
    const copia = DriveApp.getFileById(ss.getId()).makeCopy('RCE_KINE_backup_' + fecha, carpeta);
    console.log('✅ Backup creado: ' + copia.getName());

    const max = parseInt(leerConfig('BACKUP_MAX_DIARIOS', '30')) || 30;
    _rotarBackups(carpeta, max);
    _setConfig('ULTIMO_BACKUP', ahoraTS());

    return ok({ nombre: copia.getName(), id: copia.getId(), url: copia.getUrl(), carpeta: carpeta.getUrl() });
  } catch (e) { return err('backupDiario: ' + e.message, ERR.INTERNO, e); }
}

/** Elimina backups más antiguos que los últimos N. */
function _rotarBackups(carpeta, maxHistoria) {
  try {
    const archivos = carpeta.getFilesByType(MimeType.GOOGLE_SHEETS);
    const lista = [];
    while (archivos.hasNext()) {
      const f = archivos.next();
      if (f.getName().indexOf('RCE_KINE_backup_') === 0) lista.push({ file: f, created: f.getDateCreated() });
    }
    lista.sort(function (a, b) { return b.created - a.created; });
    lista.slice(maxHistoria).forEach(function (item) {
      try { item.file.setTrashed(true); console.log('🗑️ Backup rotado: ' + item.file.getName()); }
      catch (e) { console.warn('No se pudo rotar backup:', e.message); }
    });
  } catch (e) { console.warn('_rotarBackups:', e.message); }
}

/** Escribe/actualiza una clave de CONFIG (silencioso si no existe la hoja). */
function _setConfig(clave, valor) {
  try {
    const h = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('CONFIG');
    if (!h || h.getLastRow() < 2) return;
    const vals = h.getRange(2, 1, h.getLastRow() - 1, 1).getValues();
    for (let i = 0; i < vals.length; i++) {
      if (String(vals[i][0]).trim() === clave) { h.getRange(i + 2, 2).setValue(valor); return; }
    }
    h.appendRow([clave, valor]);
  } catch (e) { console.warn('_setConfig:', e.message); }
}

/**
 * Instala el activador diario del backup (03-04 AM) y corre un backup de
 * prueba. Ejecutar UNA VEZ desde el editor (autoriza Drive + triggers).
 * Es idempotente: si el activador ya existe, no lo duplica.
 */
function instalarTriggerBackup() {
  const yaExiste = ScriptApp.getProjectTriggers()
    .some(function (t) { return t.getHandlerFunction() === 'backupDiario'; });
  if (!yaExiste) {
    ScriptApp.newTrigger('backupDiario').timeBased().everyDays(1).atHour(3).create();
    console.log('⏰ Activador diario instalado (03-04 AM).');
  } else {
    console.log('⏰ El activador diario ya estaba instalado.');
  }
  const r = backupDiario();
  console.log(r.ok ? ('✅ Backup de prueba OK → ' + r.data.url) : ('❌ ' + r.error));
  return r;
}

/** Lista los backups existentes (auditoría). */
function listarBackups() {
  try {
    const carpeta = _obtenerCarpetaBackup();
    const archivos = carpeta.getFilesByType(MimeType.GOOGLE_SHEETS);
    const lista = [];
    while (archivos.hasNext()) {
      const f = archivos.next();
      if (f.getName().indexOf('RCE_KINE_backup_') !== 0) continue;
      lista.push({ nombre: f.getName(), id: f.getId(), url: f.getUrl(),
        creado: Utilities.formatDate(f.getDateCreated(), leerConfig('TIMEZONE', 'America/Santiago'), 'yyyy-MM-dd HH:mm'),
        tamano: f.getSize() });
    }
    lista.sort(function (a, b) { return b.creado.localeCompare(a.creado); });
    console.log('📋 ' + lista.length + ' backups en ' + carpeta.getUrl());
    lista.forEach(function (b) { console.log('  · ' + b.nombre + ' (' + b.creado + ')'); });
    return ok(lista);
  } catch (e) { return err('listarBackups: ' + e.message, ERR.INTERNO, e); }
}

/** Restaura desde un backup creando una COPIA nueva (no sobreescribe nada). */
function restaurarDesdeBackup(idBackup) {
  try {
    const archivo = DriveApp.getFileById(idBackup);
    const copia = archivo.makeCopy('RCE_KINE_RESTAURADO_' + hoyISO(), _obtenerCarpetaBackup());
    console.log('✅ Restauración manual creada: ' + copia.getUrl());
    return ok({ url: copia.getUrl(), nombre: copia.getName() });
  } catch (e) { return err('restaurarDesdeBackup: ' + e.message, ERR.INTERNO, e); }
}


// ════════════════════════════════════════════════════════════════════
// ── svc_camas.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_camas.gs — Censo, ingreso, egreso, traslado (intercambio / mover a cama vacía).
 * Identidad de episodio: PATIENT_ID (uuid) generado UNA vez en el ingreso (ruta única).
 * COD_PACIENTE (legible) reemplaza al RUT.
 */

// ── LECTURA ────────────────────────────────────────────────
function obtenerTodasLasCamas() {
  try {
    const hoy = hoyISO();
    const _ahora = _horaAhora();
    // 📅 Un ULT_* del paciente anterior cuenta como vacío (14-dic-2026); leer no escribe.
    let camas = repoLeerTodos('CAMAS_ESTADO');
    if (typeof _espejosVigentes_ === 'function') camas = _espejosVigentes_(camas);
    camas.forEach(c => {
      if (esVerdadero(c.OCUPADA)) {
        c.OCUPADA = true;
        // Los días se cuentan COMO LA LISTA OFICIAL DEL HOSPITAL (BUDA): un día
        // más por cada día de CALENDARIO, el de ingreso es Día 0 (ago-2026).
        // El tablero debe mostrar el MISMO número que el papel que el equipo
        // lee en la reunión — verificado contra la lista del 3-ago en 17 camas.
        c.DIA_ESTADIA = diasEntre(c.FECHA_INGRESO, hoy);
        // VM: bloques de 24 h desde la hora de inicio (Diego, 11-sep-2026); la
        // estadía sigue por calendario. diasVMReloj cae a calendario sin hora.
        c.DIAS_VM = (c.SOPORTE === 'VM') ? diasVMReloj(c.TS_INICIO_SOPORTE, c.FECHA_INICIO_SOPORTE, _tsAhora(), hoy) : 0;
        c.DIAS_VA = (c.VIA_AEREA && c.VIA_AEREA !== 'Natural') ? diasEntre(c.FECHA_INICIO_VA, hoy) : 0;
        try { c.TIMELINE = c.TIMELINE_JSON ? JSON.parse(c.TIMELINE_JSON) : []; } catch (e) { c.TIMELINE = []; }
      } else {
        c.OCUPADA = false; c.DIA_ESTADIA = 0; c.DIAS_VM = 0; c.DIAS_VA = 0; c.TIMELINE = [];
      }
    });
    // Tag del ventilador asignado a cada cama (v4): el cruce se hace AQUÍ, en
    // una sola lectura de VENTILADORES — nunca N llamadas desde el cliente.
    try {
      // SOLO el VM invasivo ocupa el casillero de la cama (ago-2026, regla de
      // Diego): el V60/Airvo «queda en una cama pero no vive ahí», va con el
      // PACIENTE. Antes todos competían por el mismo chip y el que llegaba
      // último pisaba al anterior — con el inventario real, las camas con VM +
      // V60/Airvo mostraban solo uno y el otro desaparecía de la vista.
      const vmPorCama = {};
      const apoyoPorCama = {};
      repoLeerTodos('VENTILADORES').forEach(x => {
        if (!esVerdadero(x.ACTIVO) || x.UBIC_TIPO !== 'CAMA' || !x.UBIC_DETALLE) return;
        const cat = _vmCategoria(x);
        const id = String(x.UBIC_DETALLE);
        // El ID_VM viaja (ago-2026) para que el traslado de paciente pueda
        // ofrecer mover el equipo con él (MOVER_VENTILADORES_LOTE) sin tener
        // que volver a buscarlo por nombre.
        if (_vmEsDeCama(cat)) vmPorCama[id] = { id: String(x.ID_VM), n: String(x.NOMBRE || ''), e: String(x.ESTADO || '') };
        else (apoyoPorCama[id] = apoyoPorCama[id] || []).push({ id: String(x.ID_VM), n: String(x.NOMBRE || ''), c: cat, e: String(x.ESTADO || '') });
      });
      camas.forEach(c => {
        const t = vmPorCama[String(c.ID_CAMA)];
        c.VM_TAG = t ? t.n : ''; c.VM_TAG_ESTADO = t ? t.e : ''; c.VM_TAG_ID = t ? t.id : '';
        c.EQUIPOS_PACIENTE = apoyoPorCama[String(c.ID_CAMA)] || [];
      });
    } catch (e) { camas.forEach(c => { c.VM_TAG = ''; c.VM_TAG_ESTADO = ''; c.VM_TAG_ID = ''; c.EQUIPOS_PACIENTE = []; }); }
    // 30-nov-2026 (Diego: «que se pinten también en el RCE»): para las camas con metas, el último control del
    // celular (solo lo que se compara con las metas). Una lectura por cama con metas, no por cama.
    camas.forEach(function (c) {
      if (!c.OCUPADA || !String(c.METAS_JSON || '').trim() || typeof kaptusControlesDeEpisodio !== 'function') return;
      try {
        const u = kaptusControlesDeEpisodio(c.PATIENT_ID).filter(function (k) { return k.ESTADO !== 'anulado'; }).pop();
        const d = (u && u.datos) || {};
        if (u) c.METAS_ULT = { hora: String(u.HORA_TOMA || '').slice(11, 16), pam: d.KAP_PAM, spo2: d.VENT_SPO2, sas: d.SED_SAS, pic: d.KAP_PIC, pplat: d.VENT_PPL, vtkg: d.CALC_ML_KG, dp: d.CALC_DP };
      } catch (e) { /* sin controles del celular: los chips quedan neutros */ }
    });
    return ok(camas);
  } catch (e) { return err('obtenerTodasLasCamas: ' + e.message, ERR.INTERNO, e); }
}

function obtenerCama(idCama) {
  try {
    let c = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(idCama));
    if (c && typeof _espejosVigentes_ === 'function') c = _espejosVigentes_([c])[0];
    if (!c) return err('Cama "' + idCama + '" no encontrada.', ERR.NO_ENCONTRADO);
    const hoy = hoyISO();
    if (esVerdadero(c.OCUPADA)) {
      c.OCUPADA = true;
      c.DIA_ESTADIA = diasEntre(c.FECHA_INGRESO, hoy);
      c.DIAS_VM = (c.SOPORTE === 'VM') ? diasVMReloj(c.TS_INICIO_SOPORTE, c.FECHA_INICIO_SOPORTE, _tsAhora(), hoy) : 0;
      c.DIAS_VA = (c.VIA_AEREA && c.VIA_AEREA !== 'Natural') ? diasEntre(c.FECHA_INICIO_VA, hoy) : 0;
    } else { c.OCUPADA = false; }
    try { c.TIMELINE = c.TIMELINE_JSON ? JSON.parse(c.TIMELINE_JSON) : []; } catch (e) { c.TIMELINE = []; }
    return ok(c);
  } catch (e) { return err('obtenerCama: ' + e.message, ERR.INTERNO, e); }
}

// ── INGRESO ────────────────────────────────────────────────
// APACHE II: entero 0-71 o vacío. Valor inválido → vacío (el dato honesto
// vale más que un dedazo; el egreso vuelve a ofrecerlo si quedó en blanco).
function _apacheNorm(x) {
  if (x === undefined || x === null || String(x).trim() === '') return '';
  const n = parseInt(x, 10);
  return (!isNaN(n) && n >= 0 && n <= 71 && String(n) === String(x).trim()) ? n : '';
}

function ingresarPaciente(datos, ctx) {
  const errores = validarPayloadIngreso(datos);
  if (errores.length) return err('Validación: ' + errores.join('; '), ERR.VALIDACION);
  ctx = ctx || {};

  return conLock(() => {
    try {
      const idCama = String(datos.idCama || datos.ID_CAMA);
      const cama = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', idCama);
      if (!cama) return err('Cama "' + idCama + '" no encontrada.', ERR.NO_ENCONTRADO);
      if (esVerdadero(cama.OCUPADA)) return err('La cama ' + idCama + ' ya está ocupada.', ERR.VALIDACION);

      const nombre = String(datos.nombre || datos.NOMBRE || '').trim();
      const edad   = datos.edad || datos.EDAD || '';
      const sexo   = datos.sexo || datos.SEXO || '';
      const talla  = datos.talla || datos.TALLA_CM || '';
      let fecha    = datos.fechaIngreso || hoyISO();
      // 📱 MANDA EL CELULAR (Diego, 8-dic-2026): con fecha Y hora declaradas, el momento es
      // exactamente ése. Antes la hora se pegaba a «hoy o ayer» (_tsDesdeHora) sin mirar la
      // fecha, y un ingreso del celular de anoche quedaba con el día equivocado.
      const _hIng  = _horaValida(datos.horaIngreso);
      let tsIng    = (/^\d{4}-\d{2}-\d{2}$/.test(String(datos.fechaIngreso || '')) && _hIng)
        ? String(datos.fechaIngreso) + ' ' + _hIng
        : (_tsDesdeHora(datos.horaIngreso) || _tsAhora());
      // 📅 14-dic-2026: «23:00» escrito pasada la medianoche es de anoche, y la fecha va con su hora.
      if (typeof _tsIngresoNoFuturo_ === 'function') tsIng = _tsIngresoNoFuturo_(tsIng);
      // Otra hora o fecha futura no se adivina: se rechaza antes de escribir.
      const _futuro = tsIng > _tsAhora() ? tsIng : (/^\d{4}-\d{2}-\d{2}$/.test(String(fecha)) && String(fecha) > hoyISO() ? fecha + ' ' + (_hIng || _horaAhora()) : '');
      if (_futuro && typeof _msgIngresoFuturo_ === 'function') return err(_msgIngresoFuturo_(_futuro), ERR.VALIDACION);
      if (String(fecha) > _tsFecha(tsIng)) fecha = _tsFecha(tsIng);
      // El ingreso hecho en el celular deja la marca de arrastre en FECHA_INGRESO: el guardado
      // de la evolución (svc_evoluciones) ya no la pisa; solo 🔐 COORDINACIÓN la corrige, y en
      // su historial aparece «celular» como origen. Un episodio nuevo nunca hereda marcas.
      const corrIng = datos.origen === 'CELULAR'
        ? JSON.stringify([{ c: 'FECHA_INGRESO', a: '', n: tsIng, f: 'CELULAR', ts: _tsAhora() }])
        : '';
      const via    = datos.viaAerea || 'Natural';
      const sop    = datos.soporte || 'Ambiente';

      const esTOT = via === 'TOT', esTQT = via === 'TQT';
      const tieneVA = esTOT || esTQT || via === 'Full Face' || via === 'Oronasal';
      const tieneVM = sop === 'VM' || sop === 'VNI';

      const patientId = Utilities.getUuid();
      const cod = _codUnico(generarCodPaciente(nombre, edad, fecha));

      // Primero se barre lo que el paciente anterior dejó pegado (camas que quedaron sucias antes del 10-dic).
      repoActualizar('CAMAS_ESTADO', 'ID_CAMA', idCama, Object.assign({}, _CAMA_RESTOS_EPISODIO, {
        OCUPADA: true, STATUS_CAMA: 'Ocupada', PATIENT_ID: patientId, COD_PACIENTE: cod,
        NOMBRE: nombre, EDAD: edad, SEXO: sexo, TALLA_CM: talla,
        RUT: _rutNormal(datos.rut || ''),
        COD_HOSPITAL: String(datos.codHospital || '').trim().slice(0, 20), RESIDENTE: String(datos.residente || '').trim().toUpperCase().slice(0, 6),
        PESO_IDEAL_KG: calcularPI(sexo, talla) || '',
        BARTHEL: datos.barthel || '', ECF: datos.ecf || '',
        DIAGNOSTICO: datos.diagnostico || '', DIAG_REM: datos.diagRem || '',
        AISLAMIENTO: esVerdadero(datos.aislamiento), AISL_MICRO: datos.aislMicro || '',
        VIA_AEREA: via, TOT_NUMERO: esTOT ? (datos.totNum || '') : '',
        TOT_CM_LABIO: esTOT ? (datos.totCm || '') : '', TQT_TIPO: esTQT ? (datos.tqtTipo || '') : '',
        TQT_CALIBRE: esTQT ? (datos.tqtCal || '') : '',
        SOPORTE: sop, MODO: datos.modo || 'Sin soporte',
        FECHA_INGRESO: fecha, FECHA_INICIO_VA: tieneVA ? fecha : '', FECHA_INICIO_SOPORTE: tieneVM ? fecha : '',
        // Momento REAL del ingreso (la hora del formulario o la del registro):
        // con él los días cuentan bloques de 24 h reales (ago-2026).
        TS_INGRESO: tsIng,
        TS_INICIO_VA: tieneVA ? tsIng : '',
        TS_INICIO_SOPORTE: tieneVM ? tsIng : '',
        CORRECCIONES_JSON: corrIng,
        APACHE2: _apacheNorm(datos.apache2),
        FASE_JSON: datos.faseJson || '', KTM_NIVEL: datos.ktmNivel || '', KTM_SUSP: false,
        FIRMA_KINE: ctx.firma || datos.firmaKine || '', AUTOR_EMAIL: ctx.email || '',
        ULTIMO_TURNO_KEY: '',
      }));

      _agregarHitoInterno({
        idCama, patientId, fecha, turno: datos.turno || 'Dia', tipo: 'ingreso',
        texto: 'Ingreso a UCI. Dx: ' + (datos.diagnostico || 'Sin especificar'),
        autor: ctx.firma || '', autorEmail: ctx.email || '',
      });

      SpreadsheetApp.flush();
      return ok({ idCama, accion: 'ingreso', patientId, cod, entidad: 'CAMAS_ESTADO' });
    } catch (e) { return err('ingresarPaciente: ' + e.message, ERR.INTERNO, e); }
  });
}

// ── EGRESO / ALTA ──────────────────────────────────────────
/**
 * Interpretación de egreso con cortes configurables desde CONFIG
 * (CORTE_MRC_DAUCI, CORTE_MRC_SEVERA, CORTE_DINAMO_H/M, CORTE_FSS_INDEP).
 */
function _interpEgreso(mrc, fss, dinamo, sexo) {
  const out = { DAUCI: '', MRC_INTERP: '', FSS_INTERP: '', DINAMO_INTERP: '' };
  const m = parseFloat(mrc);
  if (!isNaN(m)) {
    const cDauci = parseFloat(leerConfig('CORTE_MRC_DAUCI', '48'));
    const cSev = parseFloat(leerConfig('CORTE_MRC_SEVERA', '36'));
    out.DAUCI = m < cDauci;
    out.MRC_INTERP = m < cSev ? ('DAUCI severa (<' + cSev + ')')
                  : m < cDauci ? ('DAUCI (<' + cDauci + ')')
                  : ('Sin DAUCI (\u2265' + cDauci + ')');
  }
  const f = parseFloat(fss);
  if (!isNaN(f)) {
    const cInd = parseFloat(leerConfig('CORTE_FSS_INDEP', '27'));
    out.FSS_INTERP = f <= 10 ? 'Dependencia severa'
                   : f <= 20 ? 'Dependencia moderada'
                   : f < cInd ? 'Asistencia mínima'
                   : ('Independencia funcional (\u2265' + cInd + ')');
  }
  const d = parseFloat(dinamo);
  if (!isNaN(d) && (sexo === 'M' || sexo === 'F')) {
    const corte = parseFloat(leerConfig(sexo === 'M' ? 'CORTE_DINAMO_H' : 'CORTE_DINAMO_M', sexo === 'M' ? '11' : '7'));
    out.DINAMO_INTERP = d < corte ? ('DAUCI por dinamometría (<' + corte + ' kg)') : ('Normal (\u2265' + corte + ' kg)');
  }
  return out;
}

function darAltaPaciente(datos, ctx) {
  ctx = ctx || {};
  return conLock(() => {
    try {
      const idCama = String(datos.idCama || datos.ID_CAMA);
      const rc = obtenerCama(idCama);
      if (!rc.ok) return rc;
      const cama = rc.data;
      if (!esVerdadero(cama.OCUPADA)) return err('La cama ' + idCama + ' ya está libre.', ERR.VALIDACION);

      const pid = cama.PATIENT_ID;
      const fechaEgreso = hoyISO();
      // Fila CRUDA de la cama tal como está ANTES de tocar nada (oct-2026):
      // es la instantánea que permite deshacer el egreso del mismo día.
      // `obtenerCama` no sirve: le pega campos calculados (DIAS_VM, TIMELINE…).
      const camaAntes = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', idCama) || {};
      const idArchivo = uid('ARCH');

      // Estadísticas del episodio (por PATIENT_ID, no por cama)
      const evos = pid ? repoLeerTodos('EVOLUCIONES', 'PATIENT_ID', pid) : [];
      let ktrTotal = 0, turnosVM = 0, turnosKTM = 0, turnosKTMC = 0;
      // Días de VM y de vía aérea artificial: se DERIVAN de las evoluciones del
      // episodio (días calendario distintos), no del contador del censo — ese
      // solo vale mientras el paciente SIGUE ventilado, y quien egresa
      // desvinculado archivaba 0 aunque hubiera estado semanas en VM.
      const diasVMset = {}, diasVAset = {};
      let huboExtProg = false, huboReintub = false;
      evos.forEach(e => {
        ktrTotal += parseInt(e.RESP_KTR_CANT) || 0;
        if (e.VENT_SOPORTE === 'VM') turnosVM++;
        if (esVerdadero(e.KTM_REALIZADA))  turnosKTM++;
        if (esVerdadero(e.KTM_SUSPENDIDA)) turnosKTMC++;
        const f = _statISO(e.FECHA);
        if (!f) return;
        if (e.VENT_SOPORTE === 'VM' || e.VENT_SOPORTE_FINAL === 'VM') diasVMset[f] = true;
        const va = String(e.VENT_VIA_AEREA || ''), vaF = String(e.VENT_VIA_AEREA_FINAL || '');
        if (va === 'TOT' || va === 'TQT' || vaF === 'TOT' || vaF === 'TQT') diasVAset[f] = true;
        // Desenlace de vía aérea del episodio (columnas del archivo)
        if (esVerdadero(e.EXT_OCURRIO) && ['protocolo', 'sin_protocolo'].indexOf(String(e.EXT_TIPO || '')) !== -1) huboExtProg = true;
        if (esVerdadero(e.EXT_REINTUB)) huboReintub = true;
      });
      if (pid && repoLeerTodos('REINTUBACIONES', 'PATIENT_ID', pid).length) huboReintub = true;
      // TOTALES DEL EPISODIO (ago-2026, hallazgo de Diego con Ricardo Flores:
      // egresó con MÁS días de VM que de estadía). Contar «días calendario
      // tocados» duplicaba el día de cada transición — el día de la extubación
      // contaba para la VM y también para lo que siguiera. Ahora manda el
      // contador SELLADO de la última evolución, que ya acumula por tramos sin
      // solaparse (VM + VNI + resto = estadía). Los días tocados quedan solo
      // como respaldo para episodios antiguos sin contador sellado.
      const _ultimo = evos.slice().sort(function (a, b) {
        return String(a.TURNO_KEY).localeCompare(String(b.TURNO_KEY));
      }).pop() || {};
      const diasVMTot = (_ultimo.DIAS_VM !== '' && _ultimo.DIAS_VM != null)
        ? Math.max(parseInt(_ultimo.DIAS_VM, 10) || 0, parseInt(cama.DIAS_VM) || 0)
        : Math.max(Object.keys(diasVMset).length, parseInt(cama.DIAS_VM) || 0);
      const diasVATot = (_ultimo.DIAS_VA !== '' && _ultimo.DIAS_VA != null)
        ? Math.max(parseInt(_ultimo.DIAS_VA, 10) || 0, parseInt(cama.DIAS_VA) || 0)
        : Math.max(Object.keys(diasVAset).length, parseInt(cama.DIAS_VA) || 0);

      // Últimas evaluaciones registradas del episodio (si el egreso no las trae)
      const ult = {};
      evos.slice().sort((a, b) => String(a.TURNO_KEY).localeCompare(String(b.TURNO_KEY))).forEach(e => {
        ['EVAL_T_FSS', 'EVAL_T_MRC', 'EVAL_T_DINAMO', 'CPAX_TOTAL'].forEach(k => {
          if (e[k] !== '' && e[k] !== undefined && e[k] !== null) ult[k] = e[k];
        });
      });
      const fssEgr  = datos.fssEgreso   || ult.EVAL_T_FSS    || '';
      const mrcEgr  = datos.mrcSsEgreso || ult.EVAL_T_MRC    || '';
      const dinEgr  = datos.dinamoEgreso|| ult.EVAL_T_DINAMO || '';
      const cpaxEgr = ult.CPAX_TOTAL || '';
      const interp  = _interpEgreso(mrcEgr, fssEgr, dinEgr, cama.SEXO);

      // La fila se ARMA aquí y se INSERTA tras archivar las evoluciones: así
      // nace con su DESEGRESO_JSON completo, sin un segundo viaje a la hoja.
      const filaArchivo = {
        ID_ARCHIVO: idArchivo, PATIENT_ID: pid, CAMA_ORIGEN: idCama, COD_PACIENTE: cama.COD_PACIENTE,
        FECHA_INGRESO: cama.FECHA_INGRESO, TS_INGRESO: cama.TS_INGRESO || '', FECHA_EGRESO: fechaEgreso,
        DIAS_TOTAL: cama.DIA_ESTADIA, DIAS_VM_TOTAL: diasVMTot, DIAS_VA_TOTAL: diasVATot,
        NOMBRE: cama.NOMBRE, EDAD: cama.EDAD, SEXO: cama.SEXO, RUT: cama.RUT || '',
        DIAGNOSTICO: cama.DIAGNOSTICO, DIAG_REM: cama.DIAG_REM,
        MOTIVO_EGRESO: datos.motivoEgreso || '', DESTINO_EGRESO: datos.destinoEgreso || '',
        KTR_TOTAL: ktrTotal, TURNOS_VM: turnosVM, TURNOS_KTM: turnosKTM, TURNOS_KTMC: turnosKTMC,
        // Desenlace de vía aérea DERIVADO del episodio (antes nadie los llenaba
        // y quedaban siempre en falso). El egreso puede forzarlos si los envía.
        EXTUBACION_OK: datos.extubacionOk !== undefined ? esVerdadero(datos.extubacionOk) : (huboExtProg && !huboReintub),
        REINTUBACION: datos.reintubacion !== undefined ? esVerdadero(datos.reintubacion) : huboReintub,
        BARTHEL_INGRESO: cama.BARTHEL, BARTHEL_EGRESO: datos.barthelEgreso || '',
        FSS_EGRESO: fssEgr, MRC_SS_EGRESO: mrcEgr,
        DINAMO_EGRESO: dinEgr, CPAX_EGRESO: cpaxEgr,
        DAUCI: interp.DAUCI, MRC_INTERP: interp.MRC_INTERP,
        FSS_INTERP: interp.FSS_INTERP, DINAMO_INTERP: interp.DINAMO_INTERP,
        FIRMA_RESPONSABLE: ctx.firma || datos.firmaKine || '', AUTOR_EMAIL: ctx.email || '',
        OBSERVACIONES: datos.observaciones || '', TIMELINE_JSON: cama.TIMELINE_JSON || '[]',
        APNEA_JSON: datos.apneaJson || '', BDT_JSON: datos.bdtJson || '', FASE_FINAL: datos.faseFinal || '',
        // APACHE II del episodio; si no se anotó durante la estadía, el egreso
        // lo ofrece como última oportunidad (datos.apache2).
        APACHE2: (cama.APACHE2 !== '' && cama.APACHE2 !== undefined && cama.APACHE2 !== null)
          ? cama.APACHE2 : _apacheNorm(datos.apache2),
      };

      const rHito = _agregarHitoInterno({
        idCama, patientId: pid, fecha: fechaEgreso, turno: datos.turno || 'Dia', tipo: 'egreso',
        texto: 'Alta de UCI. Motivo: ' + (datos.motivoEgreso || 'Sin especificar'),
        autor: ctx.firma || '', autorEmail: ctx.email || '',
      });

      // Partición (D5): mover las evoluciones del episodio al archivo histórico.
      // Regla clínica (Manuel, ago-2026): dado el alta, en la cama NO puede
      // sobrevivir el conteo de horas de prono. Barrer POR CAMA —archivando
      // primero, nunca borrando a secas— cubre dos huecos que el barrido por
      // PATIENT_ID se perdía: el episodio sin PATIENT_ID y las filas huérfanas
      // de un ocupante anterior. Con eso el siguiente paciente ya no puede
      // heredar una pronación abierta ajena.
      // Mismo helper que usa `limpiarCama` (ago-2026), para que las dos vías de
      // cierre de una cama no puedan divergir.
      const evosArchivadas = [];
      _archivarEvolucionesDeCama(idCama, evosArchivadas);

      // Instantánea para «Deshacer egreso» (solo el mismo día). Queda DENTRO
      // de la planilla; nunca se loguea ni viaja al front. Sin NOMBRE ni RUT:
      // ya viven en la propia fila de archivo y el desegreso los toma de ahí
      // (minimización, Ley 19.628). EL ALTA NUNCA FALLA POR LA FOTO: si no se
      // puede serializar o pasa del tope de celda, el alta sigue «sin foto»
      // (no deshacible) y queda dicho en AUDIT_LOG.
      filaArchivo.DESEGRESO_JSON = _fotoDesegreso(camaAntes, evosArchivadas, rHito, idArchivo, idCama, pid, ctx);
      repoInsertar('ARCHIVO_PACIENTES', filaArchivo);

      _limpiarCamaInterno(idCama);
      // 🔧 28-nov-2026 (Diego): «si el paciente egresa, el ventilador queda ahí y eso se declararía como
      // sin uso». Los equipos de la cama NO se mueven con el alta: solo dejan de estar en uso.
      try {
        repoLeerTodos('VENTILADORES').forEach(function (v) {
          if (esVerdadero(v.ACTIVO) && v.UBIC_TIPO === 'CAMA' && String(v.UBIC_DETALLE) === String(idCama) && esVerdadero(v.EN_USO)) {
            repoActualizar('VENTILADORES', 'ID_VM', v.ID_VM, { EN_USO: false });
          }
        });
      } catch (eVm) { Logger.log('Alta: no se pudo dejar sin uso el equipo de la cama ' + idCama + ': ' + eVm); }
      SpreadsheetApp.flush();
      return ok({ idCama, accion: 'alta', fecha: fechaEgreso, patientId: pid, idArchivo: idArchivo, entidad: 'ARCHIVO_PACIENTES' });
    } catch (e) { return err('darAltaPaciente: ' + e.message, ERR.INTERNO, e); }
  });
}

// ── DESHACER EGRESO (mismo día) ────────────────────────────
// Tope de la instantánea: una celda de Sheets admite 50.000 caracteres; con
// margen, para que el insert del ALTA jamás choque contra ese límite.
const DESEGRESO_TOPE = 45000;

/**
 * Serializa la instantánea del alta. Devuelve '' («sin foto») si falla o si
 * excede DESEGRESO_TOPE, y lo deja en AUDIT_LOG nombrando la cama, nunca al
 * paciente. Nada de aquí puede lanzar: el alta no depende de la foto.
 */
function _fotoDesegreso(camaAntes, evosArchivadas, rHito, idArchivo, idCama, pid, ctx) {
  let json = '', motivo = '';
  try {
    const cama = {};
    Object.keys(camaAntes || {}).forEach(function (k) {
      if (k !== 'NOMBRE' && k !== 'RUT') cama[k] = camaAntes[k];
    });
    json = JSON.stringify({
      v: 1, ts: ahoraTS(), cama: cama,
      evos: (evosArchivadas || []).map(function (e) { return { id: String(e.ID_EVOLUCION || ''), pid: String(e.PATIENT_ID || '') }; }),
      idHito: (rHito && rHito.idHito) || '',
    });
    if (json.length > DESEGRESO_TOPE) { motivo = 'instantánea de ' + json.length + ' caracteres (tope ' + DESEGRESO_TOPE + ')'; json = ''; }
  } catch (e) { json = ''; motivo = 'no se pudo serializar: ' + (e && e.message); }
  if (!json) {
    try {
      auditar({
        email: (ctx && ctx.email) || '', firma: (ctx && ctx.firma) || '', accion: 'ALTA_SIN_FOTO',
        entidad: 'ARCHIVO_PACIENTES', idEntidad: idArchivo, patientId: pid || '',
        resumen: ('Alta de la cama ' + idCama + ' guardada SIN instantánea: este egreso NO se podrá deshacer · ' + motivo).slice(0, 500),
      });
    } catch (e2) { /* la auditoría tampoco puede tumbar el alta */ }
  }
  return json;
}

/**
 * Revierte un egreso hecho HOY (fecha calendario, la misma con que se fecha el
 * egreso y lo cuentan REM/indicadores). Pedido del equipo, oct-2026: un alta
 * dada a la cama equivocada dejaba al paciente fuera del censo y su historia en
 * el archivo, sin vuelta atrás desde la app.
 *
 * Solo con la instantánea DESEGRESO_JSON que guarda darAltaPaciente: sin ella
 * la mitad del estado de la cama (vía aérea, filtros, relojes) habría que
 * inventarla, y eso es peor que pedir el rescate a coordinación.
 *
 * datos: { idArchivo, motivo, idCama?, patientId? } — idCama/patientId son
 * solo pistas para reconocer el doble clic cuando la fila ya no existe.
 * Mensajes y auditoría nombran la CAMA, nunca al paciente (Ley 19.628).
 */
function desegresarPaciente(datos, ctx) {
  ctx = ctx || {};
  datos = datos || {};
  return conLock(() => {
    try {
      const motivo = String(datos.motivo || '').trim();
      if (motivo.length < 5) return err('Indica el motivo para deshacer el egreso (mínimo 5 caracteres).', ERR.VALIDACION);
      const idArchivo = String(datos.idArchivo || datos.id || '').trim();
      if (!idArchivo) return err('Falta el identificador del egreso.', ERR.VALIDACION);

      // Lectura FRESCA dentro del lock: es la que decide si ya se revirtió.
      const arch = repoBuscarPorId('ARCHIVO_PACIENTES', 'ID_ARCHIVO', idArchivo);
      if (!arch) {
        // Doble clic: la primera llamada ya borró la fila y devolvió al
        // paciente a su cama. Se responde lo mismo, sin escribir nada.
        const pista = String(datos.patientId || '');
        const camaP = datos.idCama ? repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(datos.idCama)) : null;
        if (pista && camaP && String(camaP.PATIENT_ID || '') === pista && esVerdadero(camaP.OCUPADA)) {
          return ok({ idCama: String(datos.idCama), accion: 'desegreso', patientId: pista, yaRevertido: true, evolucionesRestauradas: 0 });
        }
        return err('Ese egreso ya no está en el archivo.', ERR.NO_ENCONTRADO);
      }

      const idCama = String(arch.CAMA_ORIGEN || '');
      const pid = String(arch.PATIENT_ID || '');
      const fEgr = String(arch.FECHA_EGRESO || '').slice(0, 10);
      if (fEgr !== hoyISO()) {
        const dm = /^\d{4}-\d{2}-\d{2}$/.test(fEgr) ? fEgr.slice(8, 10) + '/' + fEgr.slice(5, 7) : (fEgr || 'sin fecha');
        return err('Solo se puede deshacer un egreso del mismo día (egreso del ' + dm + ').', ERR.VALIDACION);
      }
      let inst = null;
      try { inst = arch.DESEGRESO_JSON ? JSON.parse(arch.DESEGRESO_JSON) : null; } catch (e) { inst = null; }
      if (!inst || !inst.cama) {
        return err('Este egreso no guardó el estado de la cama (es anterior a la función «deshacer egreso» o la instantánea excedía el tope): pide el rescate manual a coordinación.', ERR.VALIDACION);
      }

      const camaAhora = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', idCama);
      if (!camaAhora) return err('La cama ' + idCama + ' ya no existe en el censo.', ERR.NO_ENCONTRADO);
      const pidAhora = String(camaAhora.PATIENT_ID || '');
      // REINTENTO REPARADOR: la cama ya tiene al MISMO episodio pero la fila de
      // archivo sigue viva → una llamada anterior se cortó a medias (la cama
      // se restaura primero y la fila de archivo se borra al final). No se
      // responde «ya revertido» dejando el egreso contado dos veces: se
      // terminan los pasos pendientes, todos idempotentes, sin tocar la cama.
      let reparando = false;
      if (esVerdadero(camaAhora.OCUPADA) || pidAhora) {
        if (pid && pidAhora === pid) reparando = true;
        else return err('La cama ' + idCama + ' ya fue ocupada por otro paciente: no se puede deshacer el egreso.', ERR.VALIDACION);
      }
      // ¿Ya volvió por otro camino a OTRA cama (reingreso con el mismo RUT o
      // el mismo episodio trasladado)? Restaurar duplicaría a la persona.
      const rut = _rutNormal(arch.RUT || '');
      const enOtra = repoLeerTodos('CAMAS_ESTADO').filter(function (c) {
        if (String(c.ID_CAMA) === idCama || !esVerdadero(c.OCUPADA)) return false;
        return (rut && _rutNormal(c.RUT || '') === rut) || (pid && String(c.PATIENT_ID || '') === pid);
      });
      if (enOtra.length) {
        return err('Ese paciente ya está activo en la cama ' + enOtra[0].ID_CAMA + ': no se puede deshacer el egreso.', ERR.VALIDACION);
      }

      // 1 · RESPALDO de la fila de archivo ANTES de mover nada (sin identidad
      // ni instantánea). Va a AUDIT_LOG: una copia completa de la planilla
      // (svc_backup) sería desproporcionada para una fila.
      const resp = {};
      Object.keys(arch).forEach(function (k) {
        if (['NOMBRE', 'RUT', 'DESEGRESO_JSON', 'TIMELINE_JSON'].indexOf(k) === -1) resp[k] = arch[k];
      });
      auditar({
        email: ctx.email || '', firma: ctx.firma || '', accion: 'DESEGRESO_RESPALDO',
        entidad: 'ARCHIVO_PACIENTES', idEntidad: idArchivo, patientId: pid,
        resumen: JSON.stringify(resp).slice(0, 45000),
      });

      // 2 · La cama vuelve a como estaba: solo los campos que el egreso cambió
      // (los intactos no se reescriben, así una fecha cruda no muta a texto).
      // NOMBRE y RUT no viajan en la instantánea: salen de la fila de archivo,
      // que todavía existe (se borra en el último paso). En un reintento
      // reparador la cama YA está restaurada y quizás editada: no se toca.
      if (!reparando) {
        const antes = Object.assign({}, inst.cama);
        if (!('NOMBRE' in inst.cama)) antes.NOMBRE = arch.NOMBRE == null ? '' : arch.NOMBRE;
        if (!('RUT' in inst.cama)) antes.RUT = arch.RUT == null ? '' : arch.RUT;
        const cambios = {};
        Object.keys(antes).forEach(function (k) {
          if (k === 'ID_CAMA' || !COL.CAMAS_ESTADO[k]) return;
          const v = antes[k] == null ? '' : antes[k];
          if (String(camaAhora[k] == null ? '' : camaAhora[k]) !== String(v)) cambios[k] = v;
        });
        if (Object.keys(cambios).length) repoActualizar('CAMAS_ESTADO', 'ID_CAMA', idCama, cambios);
      }

      // 3 · Evoluciones: vuelven EXACTAMENTE las que el alta archivó (ID +
      // PATIENT_ID; las dos columnas se DECLARAN — un campo no pedido llega
      // vacío y el filtro fallaría en silencio). Si una misma clave aparece más
      // de una vez, la recién archivada es la última fila.
      const quiero = {};
      (inst.evos || []).forEach(function (e) { quiero[String(e.id) + '|' + String(e.pid)] = true; });
      const filaPorClave = {};
      if (Object.keys(quiero).length) {
        repoLeerColumnasConFila('EVOLUCIONES_ARCHIVO', ['ID_EVOLUCION', 'PATIENT_ID']).forEach(function (x) {
          const k = String(x.obj.ID_EVOLUCION || '') + '|' + String(x.obj.PATIENT_ID || '');
          if (quiero[k]) filaPorClave[k] = x.fila;
        });
      }
      // Idempotente: una clave que YA está en la hoja viva (reintento tras un
      // corte entre el insert y el borrado) no se vuelve a insertar — solo se
      // retira su copia del archivo. Así nunca hay evolución duplicada.
      const yaVivas = {};
      if (Object.keys(filaPorClave).length) {
        repoLeerColumnasConFila('EVOLUCIONES', ['ID_EVOLUCION', 'PATIENT_ID']).forEach(function (x) {
          yaVivas[String(x.obj.ID_EVOLUCION || '') + '|' + String(x.obj.PATIENT_ID || '')] = true;
        });
      }
      const filas = Object.keys(filaPorClave).map(function (k) { return filaPorClave[k]; }).sort(function (a, b) { return a - b; });
      const aInsertar = Object.keys(filaPorClave).filter(function (k) { return !yaVivas[k]; })
        .map(function (k) { return filaPorClave[k]; }).sort(function (a, b) { return a - b; });
      const evos = aInsertar.map(function (f) { return repoLeerFila('EVOLUCIONES_ARCHIVO', f); });
      if (evos.length) repoInsertarVarios('EVOLUCIONES', evos);
      if (filas.length) repoEliminarFilas('EVOLUCIONES_ARCHIVO', filas);

      // 4 · El hito de egreso, por su ID exacto.
      if (inst.idHito) repoEliminarPorCols('TIMELINE', ['ID_HITO'], function (o) { return String(o.ID_HITO) === String(inst.idHito); });

      // 5 · La fila del archivo: indicadores/REM/stats leen en vivo, así que
      // borrarla revierte el egreso en todos ellos.
      const fArch = repoBuscarFila('ARCHIVO_PACIENTES', 'ID_ARCHIVO', idArchivo);
      if (fArch !== -1) repoEliminarFilas('ARCHIVO_PACIENTES', [fArch]);

      _sincronizarTimelineCama(idCama);
      auditar({
        email: ctx.email || '', firma: ctx.firma || '', accion: 'DESEGRESO',
        entidad: 'CAMAS_ESTADO', idEntidad: idCama, patientId: pid,
        resumen: ('Egreso deshecho · cama ' + idCama + ' · archivo ' + idArchivo + ' · ' + evos.length +
                  ' evolución(es) restaurada(s)' + (reparando ? ' · REINTENTO que completó un desegreso cortado a medias' : '') +
                  ' · motivo: ' + motivo).slice(0, 500),
      });
      SpreadsheetApp.flush();
      return ok({ idCama, accion: 'desegreso', patientId: pid, entidad: 'CAMAS_ESTADO', evolucionesRestauradas: evos.length, reparado: reparando });
    } catch (e) { return err('desegresarPaciente: ' + e.message, ERR.INTERNO, e); }
  });
}

// ── TRASLADO ───────────────────────────────────────────────
/**
 * Re-etiqueta las filas del episodio a su nueva cama: EVOLUCIONES (ID_CAMA e
 * ID_EVOLUCION, cuya clave incluye la cama) y TIMELINE (ID_CAMA). Sin esto el
 * historial "quedaba pegado" a la cama antigua: la replicación del turno
 * previo, el registro del día y el cache de hitos leen por cama y mostraban
 * datos del ocupante anterior tras un traslado.
 */
function _reetiquetarEpisodioACama(patientId, idCamaNueva) {
  if (!patientId) return;
  const pid = String(patientId), nueva = String(idCamaNueva);
  repoActualizarDonde('EVOLUCIONES',
    e => String(e.PATIENT_ID) === pid,
    // v5.99: se cambia SOLO el tramo de la cama; el sufijo «~pid» de una fila
    // nacida en una rotación sin alta viaja intacto (sigue siendo distinta).
    e => ({ ID_CAMA: nueva, ID_EVOLUCION: String(e.ID_EVOLUCION || '').replace(/^CAMA_[^_]+_/, 'CAMA_' + nueva + '_') || ('CAMA_' + nueva + '_' + e.TURNO_KEY) }));
  repoActualizarDonde('TIMELINE',
    h => String(h.PATIENT_ID) === pid,
    () => ({ ID_CAMA: nueva }));
}

// ── TRASLADO: intercambio entre dos camas ocupadas ─────────
function intercambiarCamas(idA, idB, ctx) {
  ctx = ctx || {};
  return conLock(() => {
    try {
      const A = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(idA));
      const B = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(idB));
      if (!A || !B) return err('Cama origen o destino no encontrada.', ERR.NO_ENCONTRADO);

      // Los PATIENT_ID se capturan ANTES de escribir: si la lectura devolvió
      // referencias vivas en vez de fotos, A y B ya tendrían los datos del
      // otro al llegar al reetiquetado (orden-independiente por diseño).
      const pidA = String(A.PATIENT_ID || ''), pidB = String(B.PATIENT_ID || '');
      const campA = Object.assign({}, B); campA.ID_CAMA = String(idA);
      const campB = Object.assign({}, A); campB.ID_CAMA = String(idB);
      repoActualizar('CAMAS_ESTADO', 'ID_CAMA', String(idA), campA);
      repoActualizar('CAMAS_ESTADO', 'ID_CAMA', String(idB), campB);

      // El episodio completo viaja con el paciente (antes de los hitos, para
      // que el cache TIMELINE_JSON se reconstruya con las filas correctas).
      _reetiquetarEpisodioACama(pidA, idB);
      _reetiquetarEpisodioACama(pidB, idA);

      const fecha = hoyISO();
      _agregarHitoInterno({ idCama: idA, patientId: pidB, fecha, turno: 'Dia', tipo: 'general', texto: `Traslado a Cama ${idA} (desde ${idB})`, autor: ctx.firma || '', autorEmail: ctx.email || '' });
      _agregarHitoInterno({ idCama: idB, patientId: pidA, fecha, turno: 'Dia', tipo: 'general', texto: `Traslado a Cama ${idB} (desde ${idA})`, autor: ctx.firma || '', autorEmail: ctx.email || '' });
      SpreadsheetApp.flush();
      return ok({ accion: 'intercambio', camaA: idA, camaB: idB });
    } catch (e) { return err('intercambiarCamas: ' + e.message, ERR.INTERNO, e); }
  });
}

// ── TRASLADO: mover a cama vacía (caso aislamiento) ────────
function moverACamaVacia(idOrigen, idDestino, ctx) {
  ctx = ctx || {};
  return conLock(() => {
    try {
      const O = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(idOrigen));
      const D = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(idDestino));
      if (!O || !D) return err('Cama origen o destino no encontrada.', ERR.NO_ENCONTRADO);
      if (!esVerdadero(O.OCUPADA)) return err('La cama origen está libre.', ERR.VALIDACION);
      if (esVerdadero(D.OCUPADA)) return err('La cama destino no está libre.', ERR.VALIDACION);

      // El PATIENT_ID se captura ANTES de limpiar el origen: el reetiquetado
      // de las evoluciones no debe depender de si la lectura fue foto o
      // referencia viva (orden-independiente por diseño).
      const pidO = String(O.PATIENT_ID || '');
      const camp = Object.assign({}, O); camp.ID_CAMA = String(idDestino);
      repoActualizar('CAMAS_ESTADO', 'ID_CAMA', String(idDestino), camp);
      _limpiarCamaInterno(String(idOrigen));
      _reetiquetarEpisodioACama(pidO, idDestino);

      _agregarHitoInterno({ idCama: idDestino, patientId: pidO, fecha: hoyISO(), turno: 'Dia', tipo: 'general', texto: `Traslado a Cama ${idDestino} (desde ${idOrigen})`, autor: ctx.firma || '', autorEmail: ctx.email || '' });
      SpreadsheetApp.flush();
      return ok({ accion: 'mover_cama_vacia', origen: idOrigen, destino: idDestino, patientId: O.PATIENT_ID });
    } catch (e) { return err('moverACamaVacia: ' + e.message, ERR.INTERNO, e); }
  });
}

// ── LIMPIAR ────────────────────────────────────────────────
/*
 * El archivado por CAMA (`_archivarEvolucionesDeCama`, definido más abajo) es
 * el ÚNICO camino de las dos vías que cierran una cama —el alta y limpiarla—,
 * decisión de Manuel (ago-2026): barrer por PATIENT_ID dejaba vivas las filas
 * huérfanas y los episodios sin identificador, que es justo lo que el siguiente
 * ocupante hereda (incluidas las horas de prono abiertas).
 *
 * OJO — va SEPARADO de `_limpiarCamaInterno` a propósito, y no es un detalle de
 * estilo: ese helper también lo usa el TRASLADO a cama vacía, que limpia el
 * origen y enseguida re-etiqueta las evoluciones a la cama nueva. Si el
 * archivado viviera adentro, un traslado archivaría la historia de un paciente
 * que sigue hospitalizado y el re-etiquetado no encontraría nada que mover.
 * Solo archiva quien de verdad cierra el episodio.
 */

/**
 * Libera una cama. Si tenía paciente, sus evoluciones se ARCHIVAN igual que en
 * el alta (decisión de Diego, ago-2026).
 *
 * EL BUG QUE CIERRA: hasta ahora solo `darAltaPaciente` archivaba, así que una
 * cama limpiada sin alta formal dejaba las evoluciones del ocupante anterior
 * VIVAS en la hoja. Como la pronación abierta se busca por ID_CAMA y no por
 * paciente, el siguiente ocupante heredaba una pronación ajena: en la prueba de
 * Manuel salió «tras 108,5 h en prono» con horas de otra persona.
 *
 * NO se escribe fila en ARCHIVO_PACIENTES: limpiar no es un egreso clínico (no
 * hay motivo, destino ni evaluaciones de alta) e inventar uno contaminaría el
 * REM y los indicadores con un egreso que nadie registró. Lo que se arregla es
 * el arrastre entre pacientes; el episodio queda consultable en el histórico.
 */
function limpiarCama(idCama) {
  return conLock(() => {
    try {
      const id = String(idCama);
      const c = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', id);
      const pid = c ? String(c.PATIENT_ID || '') : '';
      const nombre = c ? String(c.NOMBRE || '') : '';
      // Por CAMA, igual que el alta (regla de Manuel, ago-2026): liberar la
      // cama debe llevarse TODO lo que el siguiente ocupante podría heredar,
      // incluidas las filas huérfanas sin PATIENT_ID.
      const archivadas = _archivarEvolucionesDeCama(id);
      _limpiarCamaInterno(id);
      if (archivadas) {
        auditar({
          accion: 'LIMPIAR_CAMA_ARCHIVA', entidad: 'EVOLUCIONES_ARCHIVO', idEntidad: id,
          patientId: pid,
          resumen: archivadas + ' evolucion(es) de ' + (nombre || pid) +
                   ' archivadas al liberar la cama ' + id + ' sin alta formal',
        });
      }
      SpreadsheetApp.flush();
      return ok({ idCama: id, accion: 'limpiar', archivadas: archivadas });
    } catch (e) { return err('limpiarCama: ' + e.message, ERR.INTERNO, e); }
  });
}

/**
 * 10-dic-2026 (Diego: «la cama 1 libre tiene datos de PIM»): campos del EPISODIO que se agregaron a
 * CAMAS_ESTADO después de la lista del alta y nunca se vaciaban. Quedaban pegados a la cama libre y el
 * paciente siguiente los heredaba (¡incluida la adecuación del esfuerzo terapéutico y los días de vía
 * aérea previos!). Se vacían al dar de alta y otra vez al ingresar (por las camas que ya quedaron sucias).
 * Guardia: build/checks/alta_limpia_todo.js (toda columna de CAMAS_ESTADO se limpia o está en su lista de excepciones).
 */
var _CAMA_RESTOS_EPISODIO = {
  ULT_PS: '', ULT_PIM: '', ULT_PIM_FECHA: '', ULT_MRC_FIRMA: '', ULT_FSS_FIRMA: '', ULT_PIM_FIRMA: '',
  AET_ACTIVA: false, AET_NIVEL: '', AET_FECHA: '', UPOT_ACTIVO: false, UPOT_MEDIDAS: '', UPOT_FECHA: '',
  VA_PREV_DIAS: '', TS_DATOS_VA: '', DISP_CONFIRMADO: '', APACHE2: '',
};

function _limpiarCamaInterno(idCama) {
  const vacio = {
    OCUPADA: false, STATUS_CAMA: 'Libre', PATIENT_ID: '', COD_PACIENTE: '',
    NOMBRE: '', EDAD: '', SEXO: '', TALLA_CM: '', PESO_IDEAL_KG: '', BARTHEL: '', ECF: '', RUT: '', COD_HOSPITAL: '', RESIDENTE: '',
    DIAGNOSTICO: '', DIAG_REM: '', AISLAMIENTO: false, AISL_MICRO: '',
    VIA_AEREA: 'Natural', TOT_NUMERO: '', TOT_CM_LABIO: '', TQT_TIPO: '', TQT_CALIBRE: '',
    SOPORTE: 'Ambiente', MODO: 'Sin soporte',
    FECHA_INGRESO: '', FECHA_INICIO_VA: '', FECHA_INICIO_SOPORTE: '',
    // Los relojes TS_* (v5.19) NUNCA se habian agregado aca: al liberar la
    // cama quedaban con el MOMENTO del paciente anterior y el siguiente los
    // heredaba (la tarjeta cuenta los dias en vivo contra ellos, y el bloque
    // de ingreso de guardarEvolucion solo los escribe `if (!cama.TS_INGRESO)`
    // — con el valor viejo presente, no los tocaba). Encontrado el 4-ago
    // revisando por que un ingreso del dia no mostraba 0 dias.
    TS_INGRESO: '', TS_INICIO_VA: '', TS_INICIO_SOPORTE: '',
    FASE_JSON: '', KTM_NIVEL: '', KTM_SUSP: false, FIRMA_KINE: '', AUTOR_EMAIL: '',
    TEXTO_EVO_DIA: '', TEXTO_EVO_NOCHE: '', ULTIMO_TURNO_KEY: '', TIMELINE_JSON: '',
    KTR_DIA: '', KTM_DIA: '', PROC_DIA: '', FIRMA_DIA: '', KEY_DIA: '',
    KTR_NOCHE: '', PROC_NOCHE: '', FIRMA_NOCHE: '', KEY_NOCHE: '',
    // Estado del episodio (v2): sin esto, el próximo paciente de la cama
    // heredaba arrastres del anterior (evaluaciones, categorías, circuito).
    CHARLSON: '', INGRESO_TIPO: '',
    CAT_KINE: '', CAT_RESP_PJE: '', CAT_MOTOR_PJE: '', CAT_RESP_NIVEL: '', CAT_MOTOR_NIVEL: '',
    ULT_COOP: '', ULT_MRC: '', ULT_MRC_FECHA: '', ULT_FSS: '', ULT_FSS_FECHA: '', ULT_DINAMO: '',
    DISP_HME_FECHA: '', DISP_HEPA_FECHA: '', DISP_TC_FECHA: '', DISP_HUMID_FECHA: '',
    DISP_EDIT_JSON: '',   // el sello de quién escribió los filtros es del episodio que se va
    HISTORIA_ENTREGA: '', HISTORIA_FIRMA: '', HISTORIA_FECHA: '',   // la historia es del episodio que se va
    WEAN_PVE_JSON: '', WEAN_CAND_PVE: false,
    // 2-dic-2026 (Diego): las metas, la fase y el plan, y la vía aérea que trajo el celular, son del episodio que se va.
    METAS_JSON: '', TS_METAS: '', VA_KAPTUS_JSON: '',
    // 8-dic-2026: las marcas de coordinación (y la del celular) son del episodio que se va. Sin
    // esto, el paciente siguiente heredaba la marca y su hora de ingreso quedaba congelada.
    CORRECCIONES_JSON: '',
  };
  Object.keys(_CAMA_RESTOS_EPISODIO).forEach(function (k) { vacio[k] = _CAMA_RESTOS_EPISODIO[k]; });
  repoActualizar('CAMAS_ESTADO', 'ID_CAMA', String(idCama), vacio);
}

/**
 * Limpieza manual desde el editor de Apps Script (pacientes cargados a mano
 * en la hoja que quedaron inconsistentes): deja las camas indicadas Libres.
 * Uso: seleccionar esta función, ejecutar → pide nada; editar la línea de
 * abajo con las camas o llamar limpiarCamasManual('3,5,8') desde la consola.
 */
/**
 * 🧹 Barre los restos del paciente anterior en las camas LIBRES (10-dic-2026). Solo toca camas con
 * OCUPADA = falso y solo los campos de _CAMA_RESTOS_EPISODIO. Se corre una vez desde el editor.
 */
function limpiarRestosCamasLibres() {
  var n = 0;
  repoLeerTodos('CAMAS_ESTADO').forEach(function (c) {
    if (esVerdadero(c.OCUPADA)) return;
    var sucia = Object.keys(_CAMA_RESTOS_EPISODIO).some(function (k) { return c[k] !== '' && c[k] !== null && c[k] !== undefined && c[k] !== false && String(c[k]).toUpperCase() !== 'FALSE'; });
    if (!sucia) return;
    repoActualizar('CAMAS_ESTADO', 'ID_CAMA', String(c.ID_CAMA), _CAMA_RESTOS_EPISODIO); n++;
    console.log('🧹 Cama ' + c.ID_CAMA + ': restos del paciente anterior borrados.');
  });
  console.log(n ? n + ' cama(s) libre(s) limpiadas.' : 'Ninguna cama libre tenía restos.');
}

function limpiarCamasManual(ids) {
  const lista = String(ids || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  if (!lista.length) { console.log('Indica las camas: limpiarCamasManual("3,5,8")'); return; }
  // Esta ruta NO archiva: es una herramienta de reparación y puede correrse con
  // el paciente todavía en la cama, donde borrarle sus evoluciones sería peor
  // que el problema. Pero avisa, porque lo que quede vivo aquí es exactamente lo
  // que el siguiente ocupante puede heredar (incluidas las horas de prono).
  lista.forEach(function (id) {
    const vivas = repoLeerTodos('EVOLUCIONES', 'ID_CAMA', String(id)).length;
    if (vivas) {
      console.log('⚠️  Cama ' + id + ': quedan ' + vivas + ' evoluciones en la hoja viva. '
        + 'Si la cama va a recibir a OTRO paciente, dale el alta al anterior en vez de limpiarla: '
        + 'el alta las archiva y el alta es lo único que borra el conteo de prono.');
    }
    _limpiarCamaInterno(id);
  });
  SpreadsheetApp.flush();
  console.log('✅ Camas limpiadas y liberadas: ' + lista.join(', '));
}

/**
 * Saca de la hoja viva TODAS las evoluciones que queden en una cama, dejándolas
 * antes en EVOLUCIONES_ARCHIVO. Se usa al dar el alta, que es el momento en que
 * la cama deja de pertenecer a un paciente: a partir de ahí ninguna fila suya
 * puede seguir contestando preguntas sobre el ocupante siguiente —la pronación
 * abierta, la evolución previa, los turnos recientes—.
 * NO se llama desde `_limpiarCamaInterno`: el traslado a cama vacía lo usa con
 * el paciente vivo y ahí las filas se reetiquetan, no se archivan.
 * @returns {number} cuántas filas se archivaron.
 */
function _archivarEvolucionesDeCama(idCama, salida) {
  const cama = String(idCama);
  const restantes = repoLeerTodos('EVOLUCIONES', 'ID_CAMA', cama);
  // `salida` (opcional, oct-2026): el alta recibe aquí las filas archivadas
  // para su instantánea de «deshacer egreso». limpiarCama sigue usando el número.
  if (Array.isArray(salida)) restantes.forEach(function (e) { salida.push(e); });
  if (!restantes.length) return 0;
  restantes.forEach(e => repoInsertar('EVOLUCIONES_ARCHIVO', e));
  repoEliminarDonde('EVOLUCIONES', e => String(e.ID_CAMA) === cama);
  return restantes.length;
}

// ── COD_PACIENTE ───────────────────────────────────────────
/** ddmmyy + inicial nombre(may) + primer apellido(min, tope 8) + inicial 2º apellido(min) + edad. */
function generarCodPaciente(nombreCompleto, edad, fechaIngresoISO) {
  const iso = String(fechaIngresoISO || hoyISO()).slice(0, 10);
  const ddmmyy = iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(2, 4);
  const toks = _sinAcentos(String(nombreCompleto || '').trim()).split(/\s+/).filter(Boolean);
  let iniN = '', ap1 = '', ap2i = '';
  if (toks.length >= 3) { iniN = toks[0][0]; ap1 = toks[toks.length - 2]; ap2i = (toks[toks.length - 1][0] || ''); }
  else if (toks.length === 2) { iniN = toks[0][0]; ap1 = toks[1]; }
  else if (toks.length === 1) { iniN = toks[0][0]; }
  const e = String(parseInt(edad) || '').trim();
  return ddmmyy + (iniN || '').toUpperCase() + ap1.toLowerCase().slice(0, 8) + ap2i.toLowerCase() + e;
}

function _sinAcentos(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ñ/g, 'n').replace(/Ñ/g, 'N');
}

/** Evita colisión de COD entre pacientes activos: agrega sufijo -2, -3… */
function _codUnico(cod) {
  const activos = repoLeerTodos('CAMAS_ESTADO').filter(c => esVerdadero(c.OCUPADA)).map(c => String(c.COD_PACIENTE));
  if (activos.indexOf(cod) === -1) return cod;
  let n = 2;
  while (activos.indexOf(cod + '-' + n) !== -1) n++;
  return cod + '-' + n;
}

// ── ARCHIVADOS: pacientes egresados (hoja ARCHIVO_PACIENTES) ───────────────
/**
 * Lista de egresos para la pestaña Archivados, del más reciente al más
 * antiguo. Filtros opcionales: desde/hasta (por FECHA_EGRESO) y q (texto
 * libre sobre nombre/código/diagnóstico). El detalle de evoluciones se pide
 * aparte con GET_HISTORIAL_PACIENTE (lee EVOLUCIONES + EVOLUCIONES_ARCHIVO).
 */
function obtenerArchivados(params) {
  try {
    params = params || {};
    const iso = v => { const s = String(v || ''); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s; };
    const hoyCal = hoyISO();
    let rows = repoLeerTodos('ARCHIVO_PACIENTES').map(a => ({
      id: a.ID_ARCHIVO, patientId: a.PATIENT_ID, cama: String(a.CAMA_ORIGEN || ''), cod: a.COD_PACIENTE,
      nombre: a.NOMBRE, edad: a.EDAD, sexo: a.SEXO, diagnostico: a.DIAGNOSTICO, diagRem: a.DIAG_REM,
      fIngreso: iso(a.FECHA_INGRESO), fEgreso: iso(a.FECHA_EGRESO),
      dias: a.DIAS_TOTAL, diasVM: a.DIAS_VM_TOTAL, diasVA: a.DIAS_VA_TOTAL,
      motivo: a.MOTIVO_EGRESO, destino: a.DESTINO_EGRESO,
      ktr: a.KTR_TOTAL, turnosVM: a.TURNOS_VM, turnosKTM: a.TURNOS_KTM, turnosKTMC: a.TURNOS_KTMC,
      extubOk: esVerdadero(a.EXTUBACION_OK), reintub: esVerdadero(a.REINTUBACION),
      barthelIn: a.BARTHEL_INGRESO, barthelEg: a.BARTHEL_EGRESO,
      mrc: a.MRC_SS_EGRESO, fss: a.FSS_EGRESO, dinamo: a.DINAMO_EGRESO, cpax: a.CPAX_EGRESO,
      dauci: esVerdadero(a.DAUCI), faseFinal: a.FASE_FINAL,
      firma: a.FIRMA_RESPONSABLE, obs: a.OBSERVACIONES,
      // «Deshacer egreso» solo el mismo día calendario y con instantánea. El
      // DESEGRESO_JSON en sí NUNCA viaja al front: solo este booleano.
      deshacible: iso(a.FECHA_EGRESO) === hoyCal && String(a.DESEGRESO_JSON || '') !== '',
    }));
    if (params.desde) rows = rows.filter(r => r.fEgreso >= params.desde);
    if (params.hasta) rows = rows.filter(r => r.fEgreso <= params.hasta);
    if (params.q) {
      const q = String(params.q).toLowerCase();
      rows = rows.filter(r => [r.nombre, r.cod, r.diagnostico, r.diagRem].join(' ').toLowerCase().indexOf(q) !== -1);
    }
    rows.sort((a, b) => String(b.fEgreso).localeCompare(String(a.fEgreso)) || String(b.id).localeCompare(String(a.id)));
    return ok(params.limite ? rows.slice(0, params.limite) : rows);
  } catch (e) { return err('obtenerArchivados: ' + e.message, ERR.INTERNO, e); }
}

/**
 * Planillas históricas de los cierres de año: { '2026': url, … }.
 * El cierre anual (mantenimiento.gs) deja el ID en CONFIG.HISTORICO_AAAA;
 * la URL se arma directo del ID, sin abrir la planilla (cero costo).
 * El cliente la usa para el enlace «Abrir histórico» cuando un episodio
 * trasladado ya no tiene evoluciones en la planilla de trabajo.
 */
function obtenerHistoricos() {
  try {
    const out = {};
    repoLeerTodos('CONFIG').forEach(function (r) {
      const m = String(r.CLAVE || '').match(/^HISTORICO_(\d{4})$/);
      if (m && String(r.VALOR || '').trim()) {
        out[m[1]] = 'https://docs.google.com/spreadsheets/d/' + String(r.VALOR).trim();
      }
    });
    return ok(out);
  } catch (e) { return err('obtenerHistoricos: ' + e.message, ERR.INTERNO, e); }
}

// ── BUSCADOR GLOBAL: pacientes activos + egresados ─────────────────────────
/**
 * Busca por nombre, código, diagnóstico o cama ("cama 10" / "10"), sin
 * distinguir acentos ni mayúsculas. Devuelve activos primero (por cama) y
 * egresados del más reciente al más antiguo, tope 20. El cliente abre el
 * historial del episodio con el patientId del resultado.
 */
function buscarPacientes(q) {
  try {
    const t = _sinAcentos(String(q || '').trim()).toLowerCase();
    if (t.length < 2) return ok([]);
    const iso = v => { const s = String(v || ''); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s; };
    const norm = s => _sinAcentos(String(s || '')).toLowerCase();
    const mCama = t.match(/^(?:cama\s*)?(\d{1,2})$/);

    // ── RUT (ago-2026) ────────────────────────────────────────────────────
    // La columna existía en las dos hojas desde jul-2026 pero el buscador no la
    // miraba: al que solo tenía el RUT a mano no le servía de nada. Se compara
    // NORMALIZADO en ambos lados, así da igual cómo venga escrito (con puntos,
    // sin puntos, con guion o sin él).
    const qRut = /^[\d.]{6,}-?[\dkK]$/.test(String(q || '').trim()) ? _rutNormal(q) : '';

    // ── Palabras sueltas, en cualquier orden (ago-2026) ───────────────────
    // Antes se buscaba la frase entera pegada: «Melo Villagrán» encontraba a
    // Diego Melo Villagrán, pero «Diego Villagrán» no. Ahora se exigen TODAS
    // las palabras, cada una en cualquier parte y en cualquier orden — que es
    // como uno recuerda a un paciente: el nombre y un apellido, no la frase.
    const palabras = t.split(/\s+/).filter(function (p) { return p.length >= 2; });
    const casa = function (heno) {
      const h = norm(heno);
      if (!palabras.length) return h.indexOf(t) !== -1;
      for (let i = 0; i < palabras.length; i++) if (h.indexOf(palabras[i]) === -1) return false;
      return true;
    };
    const coincide = function (o, campoRut) {
      if (qRut && o[campoRut] && _rutNormal(o[campoRut]) === qRut) return true;
      return casa(o.NOMBRE) || casa(o.COD_PACIENTE) || casa(o.DIAGNOSTICO);
    };

    const activos = [];
    repoLeerTodos('CAMAS_ESTADO').forEach(function (c) {
      if (!esVerdadero(c.OCUPADA)) return;
      const hit = (mCama && String(c.ID_CAMA).trim() === mCama[1]) || coincide(c, 'RUT');
      if (hit) activos.push({ tipo: 'activo', patientId: c.PATIENT_ID || '', cama: String(c.ID_CAMA),
        nombre: c.NOMBRE, cod: c.COD_PACIENTE, edad: c.EDAD, dx: c.DIAGNOSTICO,
        fIngreso: iso(c.FECHA_INGRESO), fEgreso: '' });
    });
    const egresados = [];
    repoLeerTodos('ARCHIVO_PACIENTES').forEach(function (a) {
      const hit = (mCama && String(a.CAMA_ORIGEN).trim() === mCama[1]) || coincide(a, 'RUT');
      if (hit) egresados.push({ tipo: 'egresado', patientId: a.PATIENT_ID || '', cama: String(a.CAMA_ORIGEN || ''),
        nombre: a.NOMBRE, cod: a.COD_PACIENTE, edad: a.EDAD, dx: a.DIAGNOSTICO,
        fIngreso: iso(a.FECHA_INGRESO), fEgreso: iso(a.FECHA_EGRESO) });
    });
    activos.sort(function (a, b) { return (parseInt(a.cama) || 0) - (parseInt(b.cama) || 0); });
    egresados.sort(function (a, b) { return String(b.fEgreso).localeCompare(String(a.fEgreso)); });
    return ok(activos.concat(egresados).slice(0, 20));
  } catch (e) { return err('buscarPacientes: ' + e.message, ERR.INTERNO, e); }
}

// ── RUT: identidad de PERSONA (jul-2026, uso interno autorizado) ──────────────
// El PATIENT_ID sigue siendo la llave del EPISODIO; el RUT conecta episodios de
// la misma persona (reingresos, cruce interno con la estadística médica).

/** Normaliza: sin puntos ni espacios, guion antes del dígito, K mayúscula. */
function _rutNormal(rut) {
  const s = String(rut || '').toUpperCase().replace(/[^0-9K]/g, '');
  if (s.length < 2) return '';
  return s.slice(0, -1) + '-' + s.slice(-1);
}

/** Dígito verificador (módulo 11). Vacío se considera válido (RUT es opcional). */
function rutValido(rut) {
  const s = String(rut || '').toUpperCase().replace(/[^0-9K]/g, '');
  if (!s) return true;
  if (s.length < 2) return false;
  const cuerpo = s.slice(0, -1), dv = s.slice(-1);
  if (!/^\d+$/.test(cuerpo)) return false;
  let suma = 0, mult = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += parseInt(cuerpo[i]) * mult;
    mult = mult === 7 ? 2 : mult + 1;
  }
  const resto = 11 - (suma % 11);
  const esperado = resto === 11 ? '0' : (resto === 10 ? 'K' : String(resto));
  return dv === esperado;
}

/** Episodios previos de un RUT (cama activa + archivo), para el aviso de reingreso. */
function episodiosPorRut(rut) {
  const r = _rutNormal(rut);
  if (!r) return ok({ episodios: [] });
  const eps = [];
  repoLeerTodos('CAMAS_ESTADO').forEach(c => {
    if (esVerdadero(c.OCUPADA) && _rutNormal(c.RUT) === r) {
      eps.push({ tipo: 'activo', idCama: String(c.ID_CAMA), fechaIngreso: String(c.FECHA_INGRESO || ''), nombre: String(c.NOMBRE || '') });
    }
  });
  repoLeerTodos('ARCHIVO_PACIENTES').forEach(a => {
    if (_rutNormal(a.RUT) === r) {
      eps.push({ tipo: 'egresado', idCama: String(a.CAMA_ORIGEN || ''), fechaIngreso: String(a.FECHA_INGRESO || ''),
        fechaEgreso: String(a.FECHA_EGRESO || ''), motivo: String(a.MOTIVO_EGRESO || ''), nombre: String(a.NOMBRE || '') });
    }
  });
  eps.sort((a, b) => String(b.fechaIngreso).localeCompare(String(a.fechaIngreso)));
  return ok({ episodios: eps });
}


// ════════════════════════════════════════════════════════════════════
// ── svc_coordinacion.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_coordinacion.gs — Modo Coordinación: buscar y corregir fichas de pacientes.
 *
 * Nace del caso de la cama 10 (ago-2026): un paciente estuvo 28 días y al
 * egresar quedó archivado con UN día de estadía, porque los días se congelan
 * al dar de alta y su fecha de ingreso estaba mal. Corregirlo obligaba a abrir
 * el editor de Apps Script y escribir una función de mantenimiento a mano.
 *
 * Tres personas con clave propia (PRD_MODO_COORDINACION.md, D5): MCC (uso
 * diario), DMV y MFB (respaldo), para que la unidad no dependa de una sola.
 *
 * ── USUARIO DE LOGIN ≠ FIRMA CLÍNICA (19-ago-2026, pedido de Manuel) ───────
 * Lo que se escribe en la puerta es `coord1` / `coord2` / `coord3` — no un
 * nombre ni una sigla. La pantalla de entrada no tiene por qué revelar quién
 * tiene acceso privilegiado con solo mirarla. Adentro, cada usuario resuelve
 * a su firma real (MCC/DMV/MFB), que es la que queda estampada en cada
 * corrección y en AUDIT_LOG — la trazabilidad no se pierde, solo se esconde
 * de la pantalla de login. COORD_USUARIOS es la única tabla que conoce el
 * emparejamiento; el resto del servicio trabaja con lo que corresponda según
 * el momento: `usuario` para todo lo de credenciales, `firma` para todo lo
 * que queda escrito en la ficha del paciente.
 *
 * ── EL CANDADO VIVE AQUÍ, NO EN LA PANTALLA ───────────────────────────────
 * Con AUTH_DEV_MODE=TRUE cualquiera con el enlace llega al dispatcher: esconder
 * la pestaña no protege nada, porque quien conozca el nombre de la acción la
 * llama igual. Por eso CADA acción de escritura vuelve a exigir la sesión.
 *
 * ── LAS CLAVES NO VIVEN EN LA PLANILLA ────────────────────────────────────
 * Se guarda su huella (SHA-256 con sal por persona) en PropertiesService, no en
 * CONFIG: CONFIG es una hoja del Sheet y cualquiera con acceso al archivo la
 * lee — o la exporta sin darse cuenta.
 */

// El único lugar donde vive el emparejamiento usuario→firma. Cambiar esto es
// dar o quitar el acceso, o renombrar quién es quién en la pantalla.
var COORD_USUARIOS = { coord1: 'MCC', coord2: 'DMV', coord3: 'MFB' };

var _COORD_SESION_MIN   = 30;   // minutos de vida de una sesión
var _COORD_MAX_INTENTOS = 3;    // fallidos antes de la espera
var _COORD_ESPERA_MIN   = 15;   // minutos de espera tras agotar los intentos

/** Campos que se pueden corregir. Lista BLANCA: nada fuera de aquí se escribe. */
var COORD_CAMPOS = {
  // fechas semilla — cada una con su marca de hora
  FECHA_INGRESO:        { tipo: 'fecha', ts: 'TS_INGRESO',        etiqueta: 'Fecha de ingreso' },
  FECHA_INICIO_SOPORTE: { tipo: 'fecha', ts: 'TS_INICIO_SOPORTE', etiqueta: 'Inicio de ventilación' },
  FECHA_INICIO_VA:      { tipo: 'fecha', ts: 'TS_INICIO_VA',      etiqueta: 'Inicio de vía aérea' },
  FECHA_EGRESO:         { tipo: 'fecha', soloArchivo: true,       etiqueta: 'Fecha de egreso' },
  // administrativos
  NOMBRE:          { tipo: 'texto',  etiqueta: 'Nombre' },
  RUT:             { tipo: 'rut',    etiqueta: 'RUT' },
  EDAD:            { tipo: 'entero', etiqueta: 'Edad' },
  SEXO:            { tipo: 'texto',  etiqueta: 'Sexo' },
  DIAGNOSTICO:     { tipo: 'texto',  etiqueta: 'Diagnóstico' },
  DIAG_REM:        { tipo: 'texto',  etiqueta: 'Diagnóstico REM' },
  MOTIVO_EGRESO:   { tipo: 'texto',  soloArchivo: true, etiqueta: 'Motivo de egreso' },
  DESTINO_EGRESO:  { tipo: 'texto',  soloArchivo: true, etiqueta: 'Destino de egreso' },
};

/** Normaliza un usuario de login: minúsculas, sin espacios. */
function _coordUsuarioNorm(u) { return String(u || '').toLowerCase().trim(); }

/** Firma clínica de un usuario de login, o '' si no existe. */
function _coordFirmaDe(usuario) { return COORD_USUARIOS[_coordUsuarioNorm(usuario)] || ''; }

// ─────────────────────────────────────────────────────────────────────────────
// CLAVES  (todo aquí se guarda y se busca por USUARIO, nunca por firma — así
// ni las claves internas de PropertiesService dejan un rastro con nombres)
// ─────────────────────────────────────────────────────────────────────────────

/** Huella de una clave. La sal es por persona: dos claves iguales no coinciden. */
function _coordHuella(usuario, clave, sal) {
  const crudo = String(sal) + '|' + _coordUsuarioNorm(usuario) + '|' + String(clave);
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, crudo, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(bytes);
}

function _coordProps() { return PropertiesService.getScriptProperties(); }

/** Escribe la clave de un usuario. Genera una sal nueva en cada cambio. */
function _coordGuardarClave(usuario, clave) {
  const u = _coordUsuarioNorm(usuario);
  const sal = Utilities.getUuid();
  _coordProps().setProperty('coord_sal_' + u, sal);
  _coordProps().setProperty('coord_hash_' + u, _coordHuella(u, clave, sal));
  _coordProps().deleteProperty('coord_fallidos_' + u);
  return true;
}

/** ¿La clave enviada es la de ese usuario? */
function _coordClaveOk(usuario, clave) {
  const u = _coordUsuarioNorm(usuario);
  const sal = _coordProps().getProperty('coord_sal_' + u);
  const hash = _coordProps().getProperty('coord_hash_' + u);
  if (!sal || !hash) return false;
  return _coordHuella(u, clave, sal) === hash;
}

/** Marca temporal de un solo uso: obliga a cambiar la clave al entrar. */
function _coordMarcarTemporal(usuario, esTemporal) {
  const k = 'coord_temp_' + _coordUsuarioNorm(usuario);
  if (esTemporal) _coordProps().setProperty(k, '1'); else _coordProps().deleteProperty(k);
}
function _coordEsTemporal(usuario) {
  return _coordProps().getProperty('coord_temp_' + _coordUsuarioNorm(usuario)) === '1';
}

// ─────────────────────────────────────────────────────────────────────────────
// INTENTOS FALLIDOS Y SESIONES
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Los fallidos se cuentan POR USUARIO, nunca globales: si fueran globales,
 * cualquiera podría dejar afuera a las tres tecleando mal a propósito.
 */
function _coordFallidos(usuario) {
  const v = _coordProps().getProperty('coord_fallidos_' + _coordUsuarioNorm(usuario));
  if (!v) return { n: 0, hasta: 0 };
  try { return JSON.parse(v); } catch (e) { return { n: 0, hasta: 0 }; }
}

function _coordSumarFallido(usuario) {
  const u = _coordUsuarioNorm(usuario);
  const est = _coordFallidos(u);
  est.n = (est.n || 0) + 1;
  if (est.n >= _COORD_MAX_INTENTOS) {
    est.hasta = Date.now() + _COORD_ESPERA_MIN * 60000;
    est.n = 0;
  }
  _coordProps().setProperty('coord_fallidos_' + u, JSON.stringify(est));
  return est;
}

/** Minutos que faltan de espera, o 0 si puede intentar. */
function _coordEsperaRestante(usuario) {
  const est = _coordFallidos(usuario);
  if (!est.hasta || est.hasta <= Date.now()) return 0;
  return Math.ceil((est.hasta - Date.now()) / 60000);
}

/** Abre una sesión atada a un usuario+firma y devuelve su token. */
function _coordAbrirSesion(usuario, firma) {
  const token = Utilities.getUuid();
  const seg = _COORD_SESION_MIN * 60;
  CacheService.getScriptCache().put('coordses_' + token,
    JSON.stringify({ usuario: _coordUsuarioNorm(usuario), firma: String(firma).toUpperCase(), desde: Date.now() }), seg);
  return token;
}

/**
 * Resuelve un token a {usuario, firma}, o null. Renueva la ventana en cada
 * uso: la sesión muere por INACTIVIDAD, no a los 30 minutos de haber entrado.
 */
function coordSesion(token) {
  if (!token) return null;
  const cache = CacheService.getScriptCache();
  const hit = cache.get('coordses_' + token);
  if (!hit) return null;
  let s;
  try { s = JSON.parse(hit); } catch (e) { return null; }
  if (!s || !s.firma || !s.usuario) return null;
  cache.put('coordses_' + token, hit, _COORD_SESION_MIN * 60);
  return s;
}

/** Atajo cuando solo hace falta la firma (lo que usan casi todas las acciones). */
function coordSesionFirma(token) {
  const s = coordSesion(token);
  return s ? s.firma : null;
}

/**
 * Guardia de TODA acción del modo. Devuelve {ok:true, firma, usuario} o una
 * respuesta de error lista para retornar. Es el candado real del que habla
 * la cabecera.
 */
function coordExigirSesion(token) {
  const s = coordSesion(token);
  if (!s) return { ok: false, error: 'Tu sesión de coordinación expiró. Vuelve a entrar con tu clave.', codigo: ERR.NO_AUTORIZADO };
  return { ok: true, firma: s.firma, usuario: s.usuario };
}

// ─────────────────────────────────────────────────────────────────────────────
// ENTRAR / CAMBIAR CLAVE / RESTABLECER
// ─────────────────────────────────────────────────────────────────────────────

function coordEntrar(datos) {
  try {
    const usuario = _coordUsuarioNorm(datos && datos.usuario);
    const clave = String((datos && datos.clave) || '');
    const firma = _coordFirmaDe(usuario);
    // Mismo mensaje siempre, exista o no ese usuario: si «no existe» se
    // dijera distinto de «clave mala», probar nombres serviría para
    // descubrir cuáles son válidos.
    if (!firma) return err('Usuario o clave incorrectos.', ERR.NO_AUTORIZADO);

    const espera = _coordEsperaRestante(usuario);
    if (espera > 0) {
      return err('Demasiados intentos. Vuelve a probar en ' + espera + ' minuto' + (espera === 1 ? '' : 's') + '.', ERR.NO_AUTORIZADO);
    }
    if (!_coordClaveOk(usuario, clave)) {
      _coordSumarFallido(usuario);
      auditar({ email: 'coordinacion', firma: firma, accion: 'COORD_INTENTO_FALLIDO',
        entidad: 'COORDINACION', idEntidad: usuario, patientId: '', resumen: 'clave incorrecta' });
      return err('Usuario o clave incorrectos.', ERR.NO_AUTORIZADO);
    }
    _coordProps().deleteProperty('coord_fallidos_' + usuario);
    const token = _coordAbrirSesion(usuario, firma);
    auditar({ email: 'coordinacion', firma: firma, accion: 'COORD_ENTRADA',
      entidad: 'COORDINACION', idEntidad: usuario, patientId: '', resumen: 'entró al modo coordinación' });
    return ok({ token: token, firma: firma, minutos: _COORD_SESION_MIN, debeCambiarClave: _coordEsTemporal(usuario) });
  } catch (e) { return err('coordEntrar: ' + e.message, ERR.INTERNO, e); }
}

/**
 * CERRAR SESIÓN — la operación simétrica de `_coordAbrirSesion` (20-ago-2026).
 *
 * POR QUÉ EXISTE: el botón «Salir» del panel solo limpiaba variables del
 * NAVEGADOR. El token seguía vivo en el caché hasta 30 minutos de inactividad,
 * así que la tablet del office que quedaba abierta NO se cerraba tocando Salir
 * en otro equipo — y ni siquiera tocándolo en la propia tablet. La sesión da
 * acceso a corregir fechas de cualquier paciente de la unidad: cerrarla tiene
 * que cerrarla de verdad, en el servidor, que es donde vive el candado.
 *
 * Cerrar algo que ya no existe NO es un error: se responde ok igual, para que
 * el front nunca se quede atrapado en una sesión que cree abierta. Lo que sí
 * cambia es que solo se audita cuando había algo que cerrar.
 *
 * Cierra la sesión de ESTE token, o sea el dispositivo donde se tocó. Cerrar
 * todas las de una persona a la vez exigiría un índice de sesiones vivas por
 * usuario, que hoy no existe.
 */
function coordCerrarSesion(datos) {
  try {
    const token = String((datos && datos.token) || '');
    if (!token) return ok({ cerrada: false, motivo: 'sin token' });

    const ses = coordSesion(token);
    if (!ses) return ok({ cerrada: false, motivo: 'la sesión ya no estaba abierta' });

    CacheService.getScriptCache().remove('coordses_' + token);
    auditar({ email: 'coordinacion', firma: ses.firma, accion: 'COORD_SALIDA',
      entidad: 'COORDINACION', idEntidad: ses.usuario, patientId: '',
      resumen: 'cerró la sesión de coordinación' });
    return ok({ cerrada: true, firma: ses.firma });
  } catch (e) { return err('coordCerrarSesion: ' + e.message, ERR.INTERNO, e); }
}

// ─────────────────────────────────────────────────────────────────────────────
// RECUPERAR LA CLAVE POR CORREO  —  ESCRITO Y APAGADO
//
// Está completo y con guardias, pero **no se ejecuta**: el interruptor
// `COORD_RECUPERA_CORREO` nace en FALSE porque Diego rechazó el envío de
// correos y hoy el sistema no manda ninguno. Encenderlo es una decisión suya,
// de un solo valor en CONFIG — no un desarrollo.
//
// Cuando se encienda, sustituye al segundo factor que quedó aplazado (D8): el
// código llega al correo institucional en vez de a una app del teléfono.
//
// ANTES DE ENCENDERLO:
//   1. Llenar la columna EMAIL de MCC, DMV y MFB en la hoja KINESIOLOGOS
//      (la semilla las deja vacías). `coordDiagnosticoCorreo()` lo verifica.
//   2. Poner CONFIG.COORD_RECUPERA_CORREO = TRUE.
//   3. Saber que los correos salen desde la cuenta DUEÑA del proyecto (la de
//      Diego), con la cuota diaria de Apps Script. Para tres personas que
//      olvidan la clave de vez en cuando sobra, pero conviene que él lo sepa.
// ─────────────────────────────────────────────────────────────────────────────

var _COORD_COD_MIN      = 10;   // minutos de vida del código
var _COORD_COD_INTENTOS = 3;    // intentos antes de invalidarlo

/** ¿Está encendida la recuperación por correo? */
function coordRecuperaPorCorreo() {
  return esVerdadero(configVal('COORD_RECUPERA_CORREO', 'FALSE'));
}

/** Correo de una firma, desde KINESIOLOGOS. Vacío si no está cargado. */
function _coordEmailDeFirma(firma) {
  const f = String(firma || '').toUpperCase();
  const kines = repoLeerTodos('KINESIOLOGOS', 'FIRMA', f);
  for (let i = 0; i < kines.length; i++) {
    const mail = String(kines[i].EMAIL || '').trim();
    if (mail) return mail.toLowerCase();
  }
  return '';
}

/** «ma…a@hospital.cl» — para confirmar a cuál se mandó sin publicarlo entero. */
function _coordEmailOculto(mail) {
  const s = String(mail || '');
  const i = s.indexOf('@');
  if (i < 1) return '(correo no registrado)';
  const u = s.slice(0, i), d = s.slice(i);
  if (u.length <= 2) return u.charAt(0) + '…' + d;
  return u.slice(0, 2) + '…' + u.charAt(u.length - 1) + d;
}

/**
 * Estado público de la puerta: qué caminos de recuperación ofrecer.
 * Y desde el 24-ago-2026, con `token`, dice además si ESA sesión sigue viva —
 * es lo que permite que un F5 no cierre lo que el servidor mantiene abierto:
 * el navegador guarda el token en el bolsillo de la pestaña y al arrancar
 * pregunta aquí antes de restaurar el candado. Consultar renueva la ventana
 * de inactividad a propósito: reanudar tras un refresh ES actividad de la
 * persona. Sin token la respuesta es la de siempre.
 */
function coordEstado(datos) {
  try {
    const out = { recuperaCorreo: coordRecuperaPorCorreo() };
    const token = String((datos && datos.token) || '');
    if (token) {
      const s = coordSesion(token);
      out.viva = !!s;
      if (s) { out.firma = s.firma; out.usuario = s.usuario; out.minutos = _COORD_SESION_MIN; }
    }
    return ok(out);
  } catch (e) { return ok({ recuperaCorreo: false, viva: false }); }
}

/**
 * Manda un código de un solo uso al correo de ese usuario.
 * Del código se guarda su HUELLA, nunca el código; y jamás vuelve en la
 * respuesta — si volviera, pedirlo sería suficiente para entrar y el correo
 * no estaría probando nada.
 */
function coordPedirCodigo(datos) {
  try {
    if (!coordRecuperaPorCorreo()) {
      return err('La recuperación por correo está desactivada. Pídele a otra persona de coordinación que te restablezca la clave.', ERR.NO_AUTORIZADO);
    }
    const usuario = _coordUsuarioNorm(datos && datos.usuario);
    const firma = _coordFirmaDe(usuario);
    if (!firma) return err('Usuario o clave incorrectos.', ERR.NO_AUTORIZADO);

    const espera = _coordEsperaRestante(usuario);
    if (espera > 0) return err('Demasiados intentos. Vuelve a probar en ' + espera + ' minuto' + (espera === 1 ? '' : 's') + '.', ERR.NO_AUTORIZADO);

    const mail = _coordEmailDeFirma(firma);
    if (!mail) {
      return err('Ese usuario no tiene correo registrado en KINESIOLOGOS. Pídele a otra persona de coordinación que te restablezca la clave.', ERR.VALIDACION);
    }

    const codigo = _coordCodigo6();
    const sal = Utilities.getUuid();
    CacheService.getScriptCache().put('coordcod_' + usuario,
      JSON.stringify({ h: _coordHuella(usuario, codigo, sal), s: sal, n: 0 }), _COORD_COD_MIN * 60);

    try {
      MailApp.sendEmail({
        to: mail,
        subject: 'RCE-KINE · código para recuperar tu clave',
        body: 'Tu código es ' + codigo + '\n\n' +
              'Sirve una sola vez y vence en ' + _COORD_COD_MIN + ' minutos.\n\n' +
              'Si no pediste este código, ignora el mensaje y avísale a la coordinación: ' +
              'alguien está intentando entrar con tu usuario.\n',
      });
    } catch (e) {
      CacheService.getScriptCache().remove('coordcod_' + usuario);
      console.error('coordPedirCodigo · envío', e);
      return err('No se pudo enviar el correo. Pídele a otra persona de coordinación que te restablezca la clave.', ERR.INTERNO);
    }

    auditar({ email: 'coordinacion', firma: firma, accion: 'COORD_PIDE_CODIGO',
      entidad: 'COORDINACION', idEntidad: usuario, patientId: '', resumen: 'código enviado por correo' });
    return ok({ enviadoA: _coordEmailOculto(mail), minutos: _COORD_COD_MIN });
  } catch (e) { return err('coordPedirCodigo: ' + e.message, ERR.INTERNO, e); }
}

/** Seis dígitos, con el primero distinto de 0 para que no se pierda al dictar. */
function _coordCodigo6() {
  const b = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, Utilities.getUuid());
  let s = '';
  for (let i = 0; i < 6; i++) s += String(Math.abs(b[i]) % 10);
  return (s.charAt(0) === '0' ? '7' : s.charAt(0)) + s.slice(1);
}

/** Con el código válido, la persona fija su clave nueva sin ayuda de nadie. */
function coordRecuperarConCodigo(datos) {
  try {
    if (!coordRecuperaPorCorreo()) {
      return err('La recuperación por correo está desactivada.', ERR.NO_AUTORIZADO);
    }
    const usuario = _coordUsuarioNorm(datos && datos.usuario);
    const codigo = String((datos && datos.codigo) || '').trim();
    const nueva = String((datos && datos.nueva) || '');
    const firma = _coordFirmaDe(usuario);
    if (!firma) return err('Usuario o clave incorrectos.', ERR.NO_AUTORIZADO);
    if (nueva.length < 8) return err('La clave nueva debe tener al menos 8 caracteres.', ERR.VALIDACION);

    const cache = CacheService.getScriptCache();
    const hit = cache.get('coordcod_' + usuario);
    if (!hit) return err('El código venció o no se pidió. Pide uno nuevo.', ERR.NO_AUTORIZADO);
    let est;
    try { est = JSON.parse(hit); } catch (e) { return err('El código venció. Pide uno nuevo.', ERR.NO_AUTORIZADO); }

    if (_coordHuella(usuario, codigo, est.s) !== est.h) {
      est.n = (est.n || 0) + 1;
      if (est.n >= _COORD_COD_INTENTOS) {
        cache.remove('coordcod_' + usuario);
        _coordSumarFallido(usuario);
        auditar({ email: 'coordinacion', firma: firma, accion: 'COORD_CODIGO_AGOTADO',
          entidad: 'COORDINACION', idEntidad: usuario, patientId: '', resumen: 'código invalidado por intentos' });
        return err('Código incorrecto demasiadas veces. Pide uno nuevo.', ERR.NO_AUTORIZADO);
      }
      cache.put('coordcod_' + usuario, JSON.stringify(est), _COORD_COD_MIN * 60);
      return err('Código incorrecto.', ERR.NO_AUTORIZADO);
    }

    cache.remove('coordcod_' + usuario);          // un solo uso, sin excepciones
    _coordGuardarClave(usuario, nueva);
    _coordMarcarTemporal(usuario, false);
    auditar({ email: 'coordinacion', firma: firma, accion: 'COORD_RECUPERA_CLAVE',
      entidad: 'COORDINACION', idEntidad: usuario, patientId: '', resumen: 'recuperó su clave con código por correo' });
    return ok({ firma: firma });
  } catch (e) { return err('coordRecuperarConCodigo: ' + e.message, ERR.INTERNO, e); }
}

/**
 * Chequeo previo a encender el interruptor. Se corre desde el editor: dice si
 * las tres firmas tienen correo y si el envío está permitido — antes de que
 * alguien descubra que no, justo cuando perdió la clave.
 */
function coordDiagnosticoCorreo() {
  const out = ['── Recuperación por correo ──',
    'Interruptor COORD_RECUPERA_CORREO: ' + (coordRecuperaPorCorreo() ? 'ENCENDIDO' : 'apagado')];
  let faltan = 0;
  Object.keys(COORD_USUARIOS).forEach(function (u) {
    const firma = COORD_USUARIOS[u];
    const m = _coordEmailDeFirma(firma);
    if (!m) faltan++;
    out.push('  ' + u + ' (' + firma + '): ' + (m ? m : '⚠️ SIN CORREO en KINESIOLOGOS'));
  });
  try {
    out.push('Correos que quedan hoy en la cuota: ' + MailApp.getRemainingDailyQuota());
  } catch (e) { out.push('⚠️ No se pudo leer la cuota de correo: ' + e.message); }
  if (faltan) out.push('\n⚠️ Faltan ' + faltan + ' correo(s). Con el interruptor encendido, esos usuarios no podrán recuperar su clave por esta vía.');
  console.log(out.join('\n'));
  return out;
}

function coordCambiarClave(datos) {
  try {
    const g = coordExigirSesion(datos && datos.token);
    if (!g.ok) return g;
    const nueva = String((datos && datos.nueva) || '');
    if (nueva.length < 8) return err('La clave nueva debe tener al menos 8 caracteres.', ERR.VALIDACION);
    // Sin sesión temporal hay que confirmar la actual: una sesión olvidada
    // abierta en un box no puede servir para quedarse con la cuenta.
    if (!_coordEsTemporal(g.usuario) && !_coordClaveOk(g.usuario, String((datos && datos.actual) || ''))) {
      return err('La clave actual no coincide.', ERR.NO_AUTORIZADO);
    }
    _coordGuardarClave(g.usuario, nueva);
    _coordMarcarTemporal(g.usuario, false);
    auditar({ email: 'coordinacion', firma: g.firma, accion: 'COORD_CAMBIO_CLAVE',
      entidad: 'COORDINACION', idEntidad: g.usuario, patientId: '', resumen: 'cambió su clave' });
    return ok({ firma: g.firma });
  } catch (e) { return err('coordCambiarClave: ' + e.message, ERR.INTERNO, e); }
}

/**
 * Una de las tres le restablece la clave a otra (D8: sin segundo factor por
 * ahora — se aplazó; el punto de enganche es esta función y solo esta).
 * Devuelve una clave temporal que hay que entregar en persona.
 */
function coordRestablecerClave(datos) {
  try {
    const g = coordExigirSesion(datos && datos.token);
    if (!g.ok) return g;
    const destino = _coordUsuarioNorm(datos && datos.usuario);
    const firmaDestino = _coordFirmaDe(destino);
    if (!firmaDestino) return err('Ese usuario no existe.', ERR.VALIDACION);
    if (destino === g.usuario) return err('Para cambiar tu propia clave usa «Cambiar mi clave».', ERR.VALIDACION);
    const temporal = _coordClaveTemporal();
    _coordGuardarClave(destino, temporal);
    _coordMarcarTemporal(destino, true);
    auditar({ email: 'coordinacion', firma: g.firma, accion: 'COORD_RESTABLECE_CLAVE',
      entidad: 'COORDINACION', idEntidad: destino, patientId: '',
      resumen: g.firma + ' le restableció la clave a ' + firmaDestino + ' (' + destino + ')' });
    return ok({ usuario: destino, firma: firmaDestino, temporal: temporal });
  } catch (e) { return err('coordRestablecerClave: ' + e.message, ERR.INTERNO, e); }
}

/**
 * Clave temporal: 12 caracteres alfanuméricos (pedido de Manuel, 19-ago-2026),
 * agrupados de a 4 para dictarla fácil. Sin I/O/0/1, que se confunden al leer
 * en voz alta. Es de un solo uso: `_coordEsTemporal` obliga a cambiarla en el
 * primer ingreso, con `coordCambiarClave` — la persona la reemplaza por la
 * suya, nadie más vuelve a saberla.
 */
function _coordClaveTemporal() {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';  // sin I, O, 0, 1
  let s = '';
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, Utilities.getUuid());
  for (let i = 0; i < 12; i++) s += abc.charAt(Math.abs(bytes[i]) % abc.length);
  return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8, 12);
}

/**
 * Siembra las tres claves la PRIMERA vez. Se corre desde el editor, una sola
 * vez, y devuelve las claves temporales para entregarlas en persona.
 * Idempotente: no pisa una clave ya puesta.
 */
function coordSembrarClaves() {
  const out = [];
  Object.keys(COORD_USUARIOS).forEach(function (u) {
    const firma = COORD_USUARIOS[u];
    if (_coordProps().getProperty('coord_hash_' + u)) { out.push(u + ' (' + firma + '): ya tiene clave (no se toca)'); return; }
    const t = _coordClaveTemporal();
    _coordGuardarClave(u, t);
    _coordMarcarTemporal(u, true);
    out.push(u + ' (' + firma + '): ' + t + '  (temporal — la cambia al entrar)');
  });
  console.log('── Claves del modo Coordinación ──\n' + out.join('\n') +
    '\n\nEntrégalas EN PERSONA. No las dejes escritas en un chat ni en la planilla.');
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// LA MARCA DE ARRASTRE  (D7 — decisión de Manuel, 18-ago-2026)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Lee las correcciones de una ficha. Formato de cada entrada:
 *   { c: campo, a: valor anterior, n: valor nuevo, f: firma, ts: 'yyyy-MM-dd HH:mm' }
 */
function coordCorrecciones(obj) {
  if (!obj) return [];
  try {
    const j = obj.CORRECCIONES_JSON;
    if (!j) return [];
    const arr = (typeof j === 'string') ? JSON.parse(j) : j;
    return Array.isArray(arr) ? arr : [];
  } catch (e) { return []; }
}

/**
 * ¿Este campo fue corregido por la coordinación?  ← la marca de arrastre.
 *
 * Un campo marcado NO lo pisa el guardado del turno: «normalmente no se
 * modifica, así que no debería poder modificarla» (Manuel, 18-ago-2026).
 * Lo consulta svc_evoluciones antes de reescribir una fecha semilla.
 */
function coordCampoCorregido(obj, campo) {
  const arr = coordCorrecciones(obj);
  for (let i = 0; i < arr.length; i++) if (arr[i] && arr[i].c === campo) return true;
  return false;
}

/**
 * Suelta la marca de un campo. Se usa cuando arranca un TRAMO CLÍNICO NUEVO
 * de verdad — el paciente pasó de VM a VNI, o de TOT a TQT — porque entonces
 * la fecha corregida ya no describe ese tramo y congelarla sería peor que el
 * error original.
 */
function coordSoltarMarca(hoja, colKey, id, obj, campo) {
  const arr = coordCorrecciones(obj).filter(function (x) { return !x || x.c !== campo; });
  const campos = {};
  campos.CORRECCIONES_JSON = arr.length ? JSON.stringify(arr) : '';
  try { repoActualizar(hoja, colKey, id, campos); } catch (e) { console.warn('coordSoltarMarca: ' + e.message); }
  return arr;
}

// ─────────────────────────────────────────────────────────────────────────────
// CORREGIR UNA FICHA
// ─────────────────────────────────────────────────────────────────────────────

/** Ubica al paciente por PATIENT_ID: primero en cama, después en el archivo. */
function _coordUbicar(patientId, idCama) {
  const pid = String(patientId || '').trim();
  if (pid) {
    const camas = repoLeerTodos('CAMAS_ESTADO');
    for (let i = 0; i < camas.length; i++) {
      if (esVerdadero(camas[i].OCUPADA) && String(camas[i].PATIENT_ID || '') === pid) {
        return { tipo: 'activo', hoja: 'CAMAS_ESTADO', colKey: 'ID_CAMA', id: String(camas[i].ID_CAMA), obj: camas[i] };
      }
    }
    const arch = repoLeerTodos('ARCHIVO_PACIENTES');
    for (let j = 0; j < arch.length; j++) {
      if (String(arch[j].PATIENT_ID || '') === pid) {
        return { tipo: 'egresado', hoja: 'ARCHIVO_PACIENTES', colKey: 'ID_ARCHIVO', id: String(arch[j].ID_ARCHIVO), obj: arch[j] };
      }
    }
  }
  if (idCama) {
    const c = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(idCama));
    if (c && esVerdadero(c.OCUPADA)) {
      return { tipo: 'activo', hoja: 'CAMAS_ESTADO', colKey: 'ID_CAMA', id: String(c.ID_CAMA), obj: c };
    }
  }
  return null;
}

/** Valida un valor contra el tipo declarado en COORD_CAMPOS. */
function _coordValidar(campo, meta, valor) {
  const v = String(valor == null ? '' : valor).trim();
  if (meta.tipo === 'fecha') {
    if (v === '') return { ok: true, valor: '' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return { ok: false, error: meta.etiqueta + ': la fecha debe ser AAAA-MM-DD.' };
    const d = new Date(v + 'T12:00:00');
    if (isNaN(d.getTime())) return { ok: false, error: meta.etiqueta + ': esa fecha no existe.' };
    return { ok: true, valor: v };
  }
  if (meta.tipo === 'entero') {
    if (v === '') return { ok: true, valor: '' };
    if (!/^\d{1,3}$/.test(v)) return { ok: false, error: meta.etiqueta + ': debe ser un número entero.' };
    return { ok: true, valor: parseInt(v, 10) };
  }
  if (meta.tipo === 'rut') {
    if (v === '') return { ok: true, valor: '' };   // el RUT es opcional
    if (typeof rutValido === 'function' && !rutValido(v)) {
      return { ok: false, error: 'El RUT no es válido (dígito verificador).' };
    }
    return { ok: true, valor: (typeof _rutNormal === 'function') ? _rutNormal(v) : v };
  }
  return { ok: true, valor: v };
}

/** Hora del par de una fecha semilla, si viene declarada. */
function _coordHoraValida(h) {
  const s = String(h || '').trim();
  return /^\d{2}:\d{2}$/.test(s) ? s : '';
}

/**
 * Recalcula los días que dependen de las fechas. Con `diasEntre` — días de
 * CALENDARIO, como la lista oficial del hospital (BUDA). NO con bloques de
 * 24 h: eso fue la v5.19 y se revirtió en la v5.37 porque despegaba la app del
 * papel que el equipo lee en la reunión.
 *
 * Solo tiene efecto en un EGRESADO: en un activo los días ya se calculan solos
 * cada vez que se miran. En el archivo están congelados desde el alta — y ese
 * congelamiento es justo el origen del caso que motivó todo esto.
 */
function _coordRecalcularDias(ubic, campos) {
  if (ubic.tipo !== 'egresado') return {};
  const a = ubic.obj;
  const ing = campos.FECHA_INGRESO !== undefined ? campos.FECHA_INGRESO : a.FECHA_INGRESO;
  const egr = campos.FECHA_EGRESO  !== undefined ? campos.FECHA_EGRESO  : a.FECHA_EGRESO;
  const iso = function (x) { const s = String(x || ''); return s ? s.slice(0, 10) : ''; };
  const out = {};
  if (iso(ing) && iso(egr)) {
    out.DIAS_TOTAL = diasEntre(iso(ing), iso(egr));
    if (a.DIAS_VM_TOTAL !== '' && a.DIAS_VM_TOTAL != null) {
      // Los días de VM del archivo no guardan su fecha de inicio, así que no se
      // pueden re-derivar: se dejan como están y se dice, en vez de inventar.
      out._avisoVM = true;
    }
  }
  return out;
}

/**
 * Corrige campos de una ficha (activa o archivada).
 *
 * Promesas que cumple, en este orden:
 *   1. sesión viva verificada en el SERVIDOR
 *   2. lista blanca: nada fuera de COORD_CAMPOS se escribe
 *   3. validación por tipo
 *   4. los días siguen a sus fechas
 *   5. sello visible + AUDIT_LOG, con la firma de QUIEN entró
 */
function coordCorregirFicha(datos) {
  // v5.99 (auditoría C1): la corrección reescribe campos de CAMAS_ESTADO, la
  // misma fila que el guardado del turno escribe COMPLETA al final. Sin el
  // candado, una corrección simultánea con un guardado se perdían una a la
  // otra sin ruido. El mismo conLock del guardado los pone en fila.
  return conLock(function () { return _coordCorregirFichaInterno(datos); });
}
function _coordCorregirFichaInterno(datos) {
  try {
    const g = coordExigirSesion(datos && datos.token);
    if (!g.ok) return g;

    const ubic = _coordUbicar(datos && datos.patientId, datos && datos.idCama);
    if (!ubic) return err('No se encontró ese paciente, ni en cama ni en el archivo.', ERR.NO_ENCONTRADO);

    const cambios = (datos && datos.cambios) || {};
    const horas   = (datos && datos.horas) || {};
    const campos = {}, aplicados = [];

    for (const campo in cambios) {
      if (!Object.prototype.hasOwnProperty.call(cambios, campo)) continue;
      const meta = COORD_CAMPOS[campo];
      if (!meta) return err('El campo «' + campo + '» no se puede corregir desde aquí.', ERR.VALIDACION);
      if (meta.soloArchivo && ubic.tipo !== 'egresado') {
        return err(meta.etiqueta + ' solo existe en un paciente que ya egresó.', ERR.VALIDACION);
      }
      const v = _coordValidar(campo, meta, cambios[campo]);
      if (!v.ok) return err(v.error, ERR.VALIDACION);

      const antes = String(ubic.obj[campo] == null ? '' : ubic.obj[campo]);
      const antesN = (meta.tipo === 'fecha') ? antes.slice(0, 10) : antes;
      // Solo la HORA de ingreso también es un cambio (14-dic-2026): de ella depende qué entra a la hospitalización.
      const hAntes = String(ubic.obj.TS_INGRESO || '').slice(11, 16);
      const hNueva = campo === 'FECHA_INGRESO' && v.valor !== '' ? _coordHoraValida(horas[campo]) : '';
      const soloHora = String(v.valor) === antesN && hNueva !== '' && hNueva !== hAntes;
      if (String(v.valor) === antesN && !soloHora) continue;   // sin cambio: no se escribe ni se sella

      campos[campo] = v.valor;
      aplicados.push({ c: campo, a: soloHora ? (antesN + ' ' + hAntes).trim() : antesN, n: String(v.valor) + (soloHora ? ' ' + hNueva : ''), f: g.firma, ts: _tsAhora() });

      // La marca de hora viaja pegada a su fecha: corregir el día y dejar la
      // hora vieja deja el momento a medio corregir.
      if (meta.ts) {
        const h = _coordHoraValida(horas[campo]);
        if (v.valor === '') campos[meta.ts] = '';
        else if (h) campos[meta.ts] = String(v.valor) + ' ' + h;
        else {
          const tsAnt = String(ubic.obj[meta.ts] || '');
          const hAnt = tsAnt.length >= 16 ? tsAnt.slice(11, 16) : '08:00';
          campos[meta.ts] = String(v.valor) + ' ' + hAnt;
        }
        if (ubic.tipo === 'activo' && campo === 'FECHA_INGRESO' && v.valor !== '' && String(campos[meta.ts]) > _tsAhora()) {
          return err('El ingreso no puede quedar en el futuro (' + campos[meta.ts] + '). Revisa la fecha y la hora.', ERR.VALIDACION);
        }
      }
    }

    if (!aplicados.length) return ok({ sinCambios: true, tipo: ubic.tipo });

    // Las fechas nunca pueden quedar al revés, se hayan tocado ahora o antes.
    const fIng = String(campos.FECHA_INGRESO !== undefined ? campos.FECHA_INGRESO : (ubic.obj.FECHA_INGRESO || '')).slice(0, 10);
    const fEgr = String(campos.FECHA_EGRESO  !== undefined ? campos.FECHA_EGRESO  : (ubic.obj.FECHA_EGRESO  || '')).slice(0, 10);
    if (fIng && fEgr && fIng > fEgr) {
      return err('La fecha de ingreso (' + fIng + ') no puede ser posterior a la de egreso (' + fEgr + ').', ERR.VALIDACION);
    }

    const recalc = _coordRecalcularDias(ubic, campos);
    const avisoVM = !!recalc._avisoVM; delete recalc._avisoVM;
    for (const k in recalc) if (Object.prototype.hasOwnProperty.call(recalc, k)) campos[k] = recalc[k];

    // Sello visible + marca de arrastre: la misma columna sirve para las dos.
    // El turno de la evolución de ingreso deja de mandar cuando Coordinación fija el ingreso (14-dic-2026).
    const previas = coordCorrecciones(ubic.obj).filter(function (x) { return campos.FECHA_INGRESO === undefined || !x || x.c !== 'TURNO_INGRESO'; });
    campos.CORRECCIONES_JSON = JSON.stringify(previas.concat(aplicados));

    // 📅 Corregido el ingreso, el espejo de la cama se rehace desde lo propio: lo que había quedado afuera vuelve.
    if (ubic.tipo === 'activo' && campos.FECHA_INGRESO !== undefined && typeof _espejoRecalculado_ === 'function') {
      try {
        Object.assign(campos, _espejoRecalculado_(Object.assign({}, ubic.obj, campos), function () {
          return repoLeerTodos('EVOLUCIONES', 'PATIENT_ID', String(ubic.obj.PATIENT_ID));
        }));
      } catch (e) { console.warn('espejo tras corregir el ingreso:', e.message); }
    }

    repoActualizar(ubic.hoja, ubic.colKey, ubic.id, campos);

    aplicados.forEach(function (x) {
      auditar({ email: 'coordinacion', firma: g.firma, accion: 'COORD_CORRIGE_FICHA',
        entidad: ubic.hoja, idEntidad: ubic.id, patientId: String(ubic.obj.PATIENT_ID || ''),
        resumen: (COORD_CAMPOS[x.c] ? COORD_CAMPOS[x.c].etiqueta : x.c) + ': «' + x.a + '» → «' + x.n + '»' });
    });

    // 📅 14-dic-2026: si la fecha nueva deja mediciones propias fuera de la hospitalización, se dice. No se borra nada.
    let fueraDeRango = 0;
    if ((campos.FECHA_INGRESO !== undefined || campos.FECHA_EGRESO !== undefined) && typeof _evalFueraDelEpisodio_ === 'function') {
      try { fueraDeRango = _evalFueraDelEpisodio_(String(ubic.obj.PATIENT_ID || ''), Object.assign({}, ubic.obj, campos)); }
      catch (e) { console.warn('rango tras corregir la ficha:', e.message); }
    }

    return ok({
      fueraDeRango: fueraDeRango,
      tipo: ubic.tipo, idCama: ubic.tipo === 'activo' ? ubic.id : '',
      patientId: String(ubic.obj.PATIENT_ID || ''),
      corregidos: aplicados.length,
      diasTotal: (recalc.DIAS_TOTAL !== undefined) ? recalc.DIAS_TOTAL : null,
      avisoVM: avisoVM,
      correcciones: previas.concat(aplicados),
      accion: 'corregir_ficha', entidad: ubic.hoja,
    });
  } catch (e) { return err('coordCorregirFicha: ' + e.message, ERR.INTERNO, e); }
}

/** Ficha completa para el panel: valores actuales, qué se puede tocar y el historial. */
function coordFicha(datos) {
  try {
    const g = coordExigirSesion(datos && datos.token);
    if (!g.ok) return g;
    const ubic = _coordUbicar(datos && datos.patientId, datos && datos.idCama);
    if (!ubic) return err('No se encontró ese paciente, ni en cama ni en el archivo.', ERR.NO_ENCONTRADO);

    const o = ubic.obj, campos = [];
    for (const c in COORD_CAMPOS) {
      if (!Object.prototype.hasOwnProperty.call(COORD_CAMPOS, c)) continue;
      const meta = COORD_CAMPOS[c];
      if (meta.soloArchivo && ubic.tipo !== 'egresado') continue;
      const val = o[c] == null ? '' : String(o[c]);
      const tsv = meta.ts ? String(o[meta.ts] || '') : '';
      campos.push({
        campo: c, etiqueta: meta.etiqueta, tipo: meta.tipo,
        valor: (meta.tipo === 'fecha') ? val.slice(0, 10) : val,
        hora: tsv.length >= 16 ? tsv.slice(11, 16) : '',
        corregido: coordCampoCorregido(o, c),
      });
    }
    return ok({
      tipo: ubic.tipo, idCama: ubic.tipo === 'activo' ? ubic.id : String(o.CAMA_ORIGEN || ''),
      patientId: String(o.PATIENT_ID || ''), nombre: String(o.NOMBRE || ''),
      dias: ubic.tipo === 'egresado' ? o.DIAS_TOTAL : null,
      campos: campos, correcciones: coordCorrecciones(o),
    });
  } catch (e) { return err('coordFicha: ' + e.message, ERR.INTERNO, e); }
}


/**
 * 📋 Supervisiones de la pauta 22 (aspiración por circuito cerrado) de un MES (1-dic-2026, Diego). Lo que se aplica en
 * el celular llega como evento SUPERVISION_SUCCION; aquí se junta para armar el documento que se manda a la Jefatura
 * de Enfermería. Solo con sesión de coordinación: son evaluaciones de personas con nombre, y el RUT del paciente solo
 * se usa para completar la hoja (nunca sale en REM, tablero ni otra exportación).
 */
function coordSupervisiones(datos) {
  try {
    // 1-dic-2026 (Diego: «libera para todos, por el momento no tenemos coordinación»): ya no exige la sesión de coordinación.
    const hoy = hoyISO();
    const mes = /^\d{4}-\d{2}$/.test(String((datos && datos.mes) || '')) ? String(datos.mes) : hoy.slice(0, 7);
    // Nombre de cada firma (KINESIOLOGOS) para escribir al supervisor completo.
    const nombres = {};
    try { repoLeerTodos('KINESIOLOGOS').forEach(function (k) { if (k.FIRMA) nombres[String(k.FIRMA).trim().toUpperCase()] = String(k.NOMBRE || '').trim(); }); } catch (e) { /* sin hoja */ }
    // RUT por episodio: cama ocupada y, si ya egresó, el archivo.
    const rutDe = {};
    try { repoLeerTodos('CAMAS_ESTADO').forEach(function (c) { if (c.PATIENT_ID && c.RUT) rutDe[String(c.PATIENT_ID)] = String(c.RUT); }); } catch (e) { /* */ }
    try { repoLeerTodos('ARCHIVO_PACIENTES').forEach(function (a) { if (a.PATIENT_ID && a.RUT && !rutDe[String(a.PATIENT_ID)]) rutDe[String(a.PATIENT_ID)] = String(a.RUT); }); } catch (e) { /* */ }
    const filas = repoLeerTodos('KAPTUS_EVENTOS', 'CODIGO', 'SUPERVISION_SUCCION');
    const items = filas.filter(function (f) { return String(f.ESTADO || '') !== 'anulado' && String(f.HORA || '').slice(0, 7) === mes; })
      .map(function (f) {
        let d = {}; try { d = JSON.parse(f.DATOS_JSON || '{}') || {}; } catch (e) { d = {}; }
        const sup = String(f.FIRMA || '').trim();
        return { id: String(f.ID_EVENTO), fecha: String(f.HORA).slice(0, 10), hora: String(f.HORA).slice(11, 16), cama: String(f.ID_CAMA || ''),
          supervisorFirma: sup, supervisor: nombres[sup.toUpperCase()] || sup, supervisado: String(d.supervisado || ''),
          resp: String(d.resp || ''), rut: rutDe[String(f.PATIENT_ID || '')] || '' };
      }).sort(function (a, b) { return (a.fecha + a.hora).localeCompare(b.fecha + b.hora); });
    return ok({ mes: mes, items: items, accion: 'consulta supervisiones ' + mes, entidad: 'KAPTUS_EVENTOS' });
  } catch (e) { return err('coordSupervisiones: ' + e.message, ERR.INTERNO, e); }
}


// ════════════════════════════════════════════════════════════════════
// ── svc_docs.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_docs.gs — Documentos de la unidad anclados a la portada.
 *
 * Una carpeta de Drive («RCE-KINE — Documentos de la unidad», auto-creada al
 * primer uso con subcarpetas «Imprimibles» y «Protocolos»; su ID queda en
 * CONFIG.DOCS_FOLDER) alimenta el modal 📂 Documentos del Registro Diario.
 * El equipo sube/ordena los archivos directamente en Drive; la app solo LISTA
 * y enlaza (no sube ni borra nada). La lista se cachea 5 minutos.
 */

function _docsCarpeta() {
  const id = leerConfig('DOCS_FOLDER', '');
  if (id) {
    try { return DriveApp.getFolderById(id); }
    catch (e) { /* carpeta borrada o sin acceso: se crea una nueva abajo */ }
  }
  const f = DriveApp.createFolder('RCE-KINE — Documentos de la unidad');
  f.createFolder('Imprimibles');
  f.createFolder('Protocolos');
  escribirConfig('DOCS_FOLDER', f.getId());
  return f;
}

function obtenerDocumentos(refrescar) {
  try {
    const cache = CacheService.getScriptCache();
    if (!refrescar) {
      const c = cache.get('DOCS_LISTA');
      if (c) return ok(JSON.parse(c));
    }
    const raiz = _docsCarpeta();
    const grupos = [];
    const sub = raiz.getFolders();
    while (sub.hasNext()) {
      const s = sub.next();
      grupos.push({ nombre: s.getName(), url: s.getUrl(), archivos: _docsArchivos(s) });
    }
    grupos.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    const sueltos = _docsArchivos(raiz);
    if (sueltos.length) grupos.push({ nombre: 'Otros documentos', url: raiz.getUrl(), archivos: sueltos });
    const data = { carpetaUrl: raiz.getUrl(), grupos: grupos };
    cache.put('DOCS_LISTA', JSON.stringify(data), 300);
    return ok(data);
  } catch (e) { return err('obtenerDocumentos: ' + e.message, ERR.INTERNO, e); }
}

function _docsArchivos(carpeta) {
  const tz = leerConfig('TIMEZONE', 'America/Santiago');
  const out = [];
  const it = carpeta.getFiles();
  while (it.hasNext() && out.length < 100) {
    const f = it.next();
    out.push({
      nombre: f.getName(), url: f.getUrl(), mime: f.getMimeType(),
      actualizado: Utilities.formatDate(f.getLastUpdated(), tz, 'dd-MM-yyyy'),
    });
  }
  out.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return out;
}


// ════════════════════════════════════════════════════════════════════
// ── svc_entrega.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_entrega.gs — Entrega de Turno (handoff) imprimible.
 *
 * Reúne, para las camas seleccionadas, el estado del turno que se entrega
 * (evolución de fecha+turno) + estado de cama + eventos FECHADOS del episodio
 * (intubación, PVE, extubación, reintubación, decanulación, cambios de
 * tubo/cánula), últimas evaluaciones con fecha (arrastre ULT_*), último
 * cultivo, dispositivos de circuito por vencer y alertas — en UNA estructura
 * lista para imprimir. Permite además guardar cada entrega como historial.
 *
 * Eficiencia: 3 lecturas masivas (CAMAS_ESTADO, EVOLUCIONES, PROCEDIMIENTOS)
 * sin importar cuántas camas se elijan.
 */

// Qué NOMBRE_PROC cuenta como estudio microbiológico. Un solo catálogo: lo
// usan la entrega de turno y la hoja impresa (ultimosCultivos).
const _ENT_RE_CULTIVO = /CULTIVO|HISOPADO|PCR|FILMARRAY|MINI ?LAB|CCAET/;

function obtenerEntregaTurno(idCamas, fecha, turno) {
  try {
    if (!idCamas || !idCamas.length) return err('No se seleccionaron camas.', ERR.VALIDACION);
    fecha = _statISO(fecha);
    const turnoKey = fecha + '-' + turno;
    const sel = idCamas.map(String);
    const setSel = {};
    sel.forEach(id => setSel[id] = true);

    // ── Lecturas masivas ──
    const camas = repoLeerTodos('CAMAS_ESTADO');
    const camaPorId = {};
    // 📅 sin las evaluaciones del paciente anterior (14-dic-2026)
    (typeof _espejosVigentes_ === 'function' ? _espejosVigentes_(camas) : camas).forEach(c => camaPorId[String(c.ID_CAMA)] = c);

    // Solo las evoluciones de las camas seleccionadas (lectura por tramos):
    // antes bajaba EVOLUCIONES entera en cada vista de la entrega.
    const evosAll = repoLeerFiltrado('EVOLUCIONES', 'ID_CAMA',
      function (v) { return !!setSel[String(v).trim()]; });
    const evoTurnoPorCama = {};   // evolución del turno que se entrega
    const episodioPorCama = {};   // evoluciones del episodio actual (mismo PATIENT_ID)
    evosAll.forEach(e => {
      const id = String(e.ID_CAMA);
      if (!setSel[id]) return;
      const cama = camaPorId[id];
      /* 🔴 La ficha de la entrega se arma con `evoTurnoPorCama`, que comparaba
         SOLO el turno. El filtro por paciente de dos líneas más abajo alimenta
         `episodioPorCama`, que es otra cosa. Resultado: en una cama que rotó, la
         ficha del ocupante nuevo salía con la evolución del que se fue —
         sedación, parámetros, plan— y quien recibe el turno la lee como propia.
         Misma regla que en el resto del sistema: se descarta solo cuando los dos
         pid existen y son distintos; una fila sin pid no se esconde. */
      const pidC = String((cama && cama.PATIENT_ID) || ''), pidE = String(e.PATIENT_ID || '');
      const ajena = !!pidC && !!pidE && pidC !== pidE;
      if (String(e.TURNO_KEY) === turnoKey && !ajena) evoTurnoPorCama[id] = e;
      if (cama && cama.PATIENT_ID && String(e.PATIENT_ID) === String(cama.PATIENT_ID)) {
        (episodioPorCama[id] = episodioPorCama[id] || []).push(e);
      }
    });
    Object.keys(episodioPorCama).forEach(id =>
      episodioPorCama[id].sort((a, b) => String(a.TURNO_KEY).localeCompare(String(b.TURNO_KEY))));

    // ── Último cultivo/estudio microbiológico por cama (PROCEDIMIENTOS) ──
    const procs = repoLeerTodos('PROCEDIMIENTOS');
    const cultivoPorCama = {};
    procs.forEach(p => {
      const id = String(p.ID_CAMA);
      if (!setSel[id]) return;
      // Igual que arriba: el último cultivo se buscaba por CAMA, así que el
      // ocupante nuevo heredaba el aspirado traqueal del anterior — y con él
      // una decisión de antibióticos que no es suya.
      const pidCu = String((camaPorId[id] && camaPorId[id].PATIENT_ID) || '');
      const pidPr = String(p.PATIENT_ID || '');
      if (pidCu && pidPr && pidCu !== pidPr) return;
      if (!_ENT_RE_CULTIVO.test(String(p.NOMBRE_PROC || '').toUpperCase())) return;
      const iso = _statISO(p.FECHA);
      if (!iso) return;
      if (!cultivoPorCama[id] || iso > cultivoPorCama[id].iso) cultivoPorCama[id] = { iso: iso, nombre: p.NOMBRE_PROC };
    });

    // ── Evolución del turno ANTERIOR, para las camas sin evolución de este ──
    // (Diego, ago-2026): antes esas fichas salían huecas —sedación, SAS,
    // parámetros, plan, todo vacío— y la hoja impresa no servía. Ahora se
    // rellenan con el último turno evolucionado del episodio y la ficha lo
    // AVISA: leer datos de hace 12 h creyéndolos de ahora es peor que el
    // vacío, así que el aviso es parte del arreglo, no un adorno.
    const evoPrevPorCama = {};
    sel.forEach(id => {
      if (evoTurnoPorCama[id]) return;
      const epi = episodioPorCama[id] || [];
      for (let i = epi.length - 1; i >= 0; i--) {
        if (String(epi[i].TURNO_KEY) < turnoKey) { evoPrevPorCama[id] = epi[i]; break; }
      }
    });

    const fichas = sel.map(id => _entFicha(id, camaPorId[id] || {},
      evoTurnoPorCama[id] || null, episodioPorCama[id] || [], cultivoPorCama[id] || null, fecha,
      _fechaEfectivaTurno(fecha, turno), turno, evoPrevPorCama[id] || null));

    const ocupadas = camas.filter(c => esVerdadero(c.OCUPADA)).length;
    const enVM = camas.filter(c => esVerdadero(c.OCUPADA) && String(c.SOPORTE) === 'VM').length;

    return ok({
      fecha: fecha, turno: turno, turnoKey: turnoKey,
      generado: new Date().toISOString(),
      resumen: { ocupadas: ocupadas, enVM: enVM, totalCamas: camas.length, entregadas: fichas.length },
      fichas: fichas,
    });
  } catch (e) { return err('obtenerEntregaTurno: ' + e.message, ERR.INTERNO, e); }
}

/**
 * ultimosCultivos — el último estudio microbiológico de cada episodio, con su
 * resultado, para la HOJA IMPRESA (Diego, 6-sep-2026: «agrégale además en
 * observaciones, pero en la última, la fecha del último cultivo y su
 * resultado»). Mismas reglas que la entrega, en un solo lugar: el catálogo de
 * nombres que cuentan como cultivo y el resultado más reciente escrito en el
 * episodio. Va por PATIENT_ID, así que la cama que cambió de ocupante no puede
 * heredar el aspirado del anterior.
 * @return {{[pid:string]: {fecha:string, nombre:string, resultado:string}}}
 */
function ultimosCultivos(pids) {
  try {
    const lista = (pids || []).map(String).filter(function (x) { return x !== ''; });
    if (!lista.length) return ok({});
    const quiero = {};
    lista.forEach(function (p) { quiero[p] = true; });
    const ult = {};
    repoLeerTodos('PROCEDIMIENTOS').forEach(function (p) {
      const pid = String(p.PATIENT_ID || '');
      if (!pid || !quiero[pid]) return;
      if (!_ENT_RE_CULTIVO.test(String(p.NOMBRE_PROC || '').toUpperCase())) return;
      const iso = _statISO(p.FECHA);
      if (!iso) return;
      if (!ult[pid] || iso > ult[pid].iso) ult[pid] = { iso: iso, nombre: String(p.NOMBRE_PROC || '') };
    });
    if (!Object.keys(ult).length) return ok({});
    // El RESULTADO no vive en PROCEDIMIENTOS sino en la evolución que lo
    // informó: se toma el más reciente del episodio, como en la entrega.
    // 🪤 Se lee con repoLeerFiltrado y NO con repoLeerColumnas: este archivo
    // también escribe (guardarEntrega), y un objeto parcial guardado por error
    // dejaría en blanco las columnas que no se pidieron. La guardia
    // columnas.js vigila exactamente eso, archivo por archivo. Filtrar por
    // PATIENT_ID baja solo las filas de los pacientes presentes, completas.
    const res = {};
    repoLeerFiltrado('EVOLUCIONES', 'PATIENT_ID', function (v) { return !!ult[String(v)]; }).forEach(function (e) {
      const pid = String(e.PATIENT_ID || '');
      if (!pid || !ult[pid]) return;
      const r = String(e.EX_CULT_RESULTADO || '').trim();
      if (!r) return;
      const tk = String(e.TURNO_KEY || '');
      if (!res[pid] || tk > res[pid].tk) res[pid] = { tk: tk, r: r };
    });
    const out = {};
    Object.keys(ult).forEach(function (pid) {
      const iso = ult[pid].iso;
      out[pid] = { fecha: iso.slice(8, 10) + '-' + iso.slice(5, 7), nombre: ult[pid].nombre,
        resultado: res[pid] ? res[pid].r : '' };
    });
    return ok(out);
  } catch (e) { return err('ultimosCultivos: ' + e.message, ERR.INTERNO, e); }
}

/** Ficha de entrega de una cama. */
function _entFicha(id, c, e, episodio, cultivo, fecha, fechaEf, turno, ePrev) {
  // ¿Hay evolución de ESTE turno? Se guarda antes de sustituir por la previa:
  // de aquí salen la franja de aviso y el contador «sin evolución» del
  // encabezado, que NO deben cambiar porque la ficha venga rellenada.
  const tieneEvo = !!e;
  const heredadoDe = (!e && ePrev) ? String(ePrev.TURNO_KEY || '') : '';
  if (!e && ePrev) e = ePrev;   // datos del turno anterior, avisados en la ficha
  const val = (a, b) => (a !== undefined && a !== null && a !== '') ? a : (b !== undefined && b !== null ? b : '');
  const dd = x => { const s = _statISO(x); return s ? s.slice(8, 10) + '-' + s.slice(5, 7) : ''; };

  // ── Eventos FECHADOS del episodio (con hora cuando existe) ──
  const eventos = [];
  // Dos calidades de evento, porque la lista se recorta al final:
  //   `hito` — los que NUNCA se sacrifican: las transiciones de vía aérea y el
  //            RCP. Son pocos por episodio y son su columna vertebral.
  //   `otro` — los repetitivos (PVE, prono/supino, cambios de tubo, traslados),
  //            que sí ceden espacio cuando la lista crece.
  // Hasta ago-2026 la lista se cortaba a los ÚLTIMOS 8 sin distinguir, así que
  // en una estadía larga lo primero que se caía era la intubación del día 1.
  const hito = t => eventos.push({ t: t, fijo: true });
  const otro = t => eventos.push({ t: t, fijo: false });
  // «Cambio de soporte respiratorio» fuera de un procedimiento (Manuel,
  // sep-2026): VMI ↔ VNI ↔ Oxigenoterapia, para episodios que NO están en
  // TQT (la vía TQT tiene su propio relato: Desvinculación de VM, más abajo).
  // El catálogo real de VENT_SOPORTE es {VM, VNI, Oxigenoterapia/OAF,
  // Ambiente} — ver VMAPS en index.html; NO hay que inventar categorías.
  // No existe una hora exacta registrada para este cambio (solo vive por
  // TURNO), así que se muestra fecha + turno, nunca una hora inventada.
  const _SOP_ETIQ = { VM: 'VMI', VNI: 'VNI', 'Oxigenoterapia/OAF': 'Oxigenoterapia', Ambiente: 'Ambiente' };
  let _sopAnterior = null;
  episodio.forEach(ev => {
    const f = dd(ev.FECHA);
    if (esVerdadero(ev.INTUB_OCURRIO)) hito('🫁 Intubación ' + f + (ev.INTUB_HORA ? ' ' + ev.INTUB_HORA : ''));
    if (ev.PVE_VAL === 'si' && ev.PVE_RESULTADO) {
      let mot = '';
      if (ev.PVE_RESULTADO === 'frustra') {
        try { const m = JSON.parse(ev.PVE_FR_MOTIVOS || '[]'); if (m.length) mot = ' (' + m.join(', ') + ')'; } catch (x) {}
      }
      // Tanda 2a: superada sin extubar se dice explícito — la entrega no
      // puede insinuar una extubación que no hubo.
      const sinExt = ev.PVE_RESULTADO === 'superada' && esVerdadero(ev.PVE_SUP_SIN_EXT);
      otro((ev.PVE_RESULTADO === 'superada' ? (sinExt ? '▲ PVE superada sin extubar ' : '▲ PVE superada ') : '▼ PVE frustra ') + f + mot +
        (sinExt && ev.PVE_SUP_SIN_EXT_RAZ ? ' (' + ev.PVE_SUP_SIN_EXT_RAZ + ')' : ''));
    }
    // Negrita (Manuel, sep-2026, 5.86-entrega-bn-negrita): en papel B/N los
    // hitos de vía aérea, prono/supino y cambios de soporte se distinguen por
    // PESO, no por color. El cliente pinta los eventos con innerHTML.
    if (esVerdadero(ev.EXT_OCURRIO)) hito('<b>✂️ Extubación ' + f + (ev.EXT_HORA ? ' ' + ev.EXT_HORA : '') + (ev.EXT_TIPO ? ' (' + ev.EXT_TIPO + ')' : '') + '</b>');
    // Reintubación: evento · hora · CAUSA (Diego, 14-ago-2026). Era el único
    // evento de vía aérea que salía pelado —solo la fecha— y en la ronda se
    // pregunta POR QUÉ falló: poder responder «por mal manejo de secreciones»
    // o «por mala mecánica» sin ir a buscar la ficha es justamente para lo que
    // sirve la entrega. Los tres datos ya se guardaban; solo no se mostraban.
    // El «queda con» NO va aquí por decisión suya: eso es del formulario, con
    // el resto de las transiciones de vía aérea.
    if (esVerdadero(ev.EXT_REINTUB)) {
      hito('<b>⚠️ Reintubación ' + f + (ev.REINTUB_HORA ? ' ' + ev.REINTUB_HORA : '') +
        (ev.EXT_REINTUB_RAZ ? ' · por ' + String(ev.EXT_REINTUB_RAZ).toLowerCase() : '') + '</b>');
    }
    if (esVerdadero(ev.TQT_OCURRIO)) hito('<b>🔪 TQT ' + f + (ev.TQT_HORA ? ' ' + ev.TQT_HORA : '') + (ev.TQT_TECNICA ? ' (' + String(ev.TQT_TECNICA).toLowerCase() + ')' : '') + '</b>');
    if (esVerdadero(ev.DECAN_OCURRIO)) hito('⭕ Decanulación ' + f + (ev.DECAN_HORA ? ' ' + ev.DECAN_HORA : '') + (esVerdadero(ev.DECAN_RECANUL) ? ' → recanulado' : ''));
    if (esVerdadero(ev.PROC_RCP)) {
      const ciclos = String(ev.PROC_RCP_CICLOS || '').trim();
      hito('🚨 RCP ' + f + (ev.PROC_RCP_HORA ? ' ' + ev.PROC_RCP_HORA : '') +
        (ciclos ? ' · ' + ciclos + ' ciclo' + (ciclos === '1' ? '' : 's') : '') +
        (ev.PROC_RCP_DET ? ' — ' + ev.PROC_RCP_DET : ''));
    }
    if (esVerdadero(ev.PROC_PABELLON)) otro('🏥 Traslado a pabellón ' + f);
    if (esVerdadero(ev.PROC_IMAGEN)) otro('🩻 Traslado a imagenología ' + f);
    if (esVerdadero(ev.DESVINC_OCURRIO)) {
      const hrs = String(ev.DESVINC_HORAS || '').replace('.', ',');
      hito('<b>🔌 Desvinculación de VM ' + f + (ev.DESVINC_HORA ? ' ' + ev.DESVINC_HORA : '') +
        (ev.DESVINC_A ? ' → ' + ev.DESVINC_A : '') +
        (esVerdadero(ev.DESVINC_RECONEXION) ? (' · reconectado' + (hrs ? ' tras ' + hrs + ' h' : '')) : ' · SIN reconexión registrada') + '</b>');
    }
    if (esVerdadero(ev.TOT_CAMBIO)) otro('🔄 Cambio de tubo ' + f);
    if (esVerdadero(ev.TQT_CAMBIO)) otro('🔄 Cambio de cánula ' + f);
    // Cambio de soporte fuera de un procedimiento: se compara contra el turno
    // NO-TQT anterior. Mientras la vía es TQT no se compara (es el terreno de
    // Desvinculación) y se resetea, para que al decanular no se arrastre un
    // soporte de hace días como si fuera «el anterior».
    const _viaTurno = String(ev.VENT_VIA_AEREA || '');
    const _sopTurno = String(ev.VENT_SOPORTE || '');
    if (_viaTurno === 'TQT') {
      _sopAnterior = null;
    } else if (_sopTurno) {
      const _yaNarrado = esVerdadero(ev.INTUB_OCURRIO) || esVerdadero(ev.EXT_OCURRIO) ||
        esVerdadero(ev.TQT_OCURRIO) || esVerdadero(ev.DESVINC_OCURRIO);
      if (_sopAnterior && _sopAnterior !== _sopTurno && !_yaNarrado) {
        otro('<b>🔄 Cambio de soporte: ' + (_SOP_ETIQ[_sopAnterior] || _sopAnterior) + ' → ' +
          (_SOP_ETIQ[_sopTurno] || _sopTurno) + ' ' + f + ' · turno ' +
          (ev.TURNO === 'Dia' ? '☀️ Día' : '🌙 Noche') + '</b>');
      }
      _sopAnterior = _sopTurno;
    }
    // Esta lista es de lo que OCURRIÓ en el turno: va el cambio de posición,
    // no el hecho de seguir en la misma (antes se repetía turno a turno).
    // Los episodios anteriores a la separación no traen el campo del evento:
    // ahí manda la posición, como siempre.
    const _pronoEv = (ev.RESP_PRONO_EVENTO === undefined || ev.RESP_PRONO_EVENTO === '')
      ? esVerdadero(ev.RESP_POS_PRONO) : esVerdadero(ev.RESP_PRONO_EVENTO);
    const _supEv = (ev.RESP_SUPINO_EVENTO === undefined || ev.RESP_SUPINO_EVENTO === '')
      ? esVerdadero(ev.RESP_POS_SUPINO) : esVerdadero(ev.RESP_SUPINO_EVENTO);
    if (_pronoEv) otro('<b>🔃 Prono ' + f + (ev.RESP_PRONO_HORA ? ' ' + ev.RESP_PRONO_HORA + ' hrs' : '') + '</b>');
    if (_supEv) {
      const _ph = String(ev.PRONO_HORAS === 0 ? '0' : (ev.PRONO_HORAS || '')).replace('.', ',');
      otro('<b>🔃 Supino ' + f + (ev.RESP_SUPINO_HORA ? ' ' + ev.RESP_SUPINO_HORA + ' hrs' : '') +
        (_ph ? ' · tras ' + _ph + ' h en prono' : '') + '</b>');
    }
  });

  // El corte: la ficha no puede crecer sin fin, pero lo que se descarta son los
  // repetitivos MÁS ANTIGUOS, nunca un evento fijo. Si el episodio tiene más de
  // ocho transiciones de vía aérea, salen todas — el problema de esa ficha no
  // es que sea larga. Se recorre en orden cronológico, así que lo primero que
  // cede es lo más viejo, y el orden de lo que queda no se altera.
  const _ENT_MAX_EVENTOS = 8;
  let _porCeder = Math.max(0, eventos.length - _ENT_MAX_EVENTOS);
  const eventosTxt = [];
  eventos.forEach(function (x) {
    if (_porCeder > 0 && !x.fijo) { _porCeder--; return; }
    eventosTxt.push(x.t);
  });

  // ── Clasificación de weaning desde los PVE del episodio ──
  const pves = {};
  episodio.forEach(ev => {
    if (ev.PVE_VAL === 'si' && ev.PVE_RESULTADO) pves[String(ev.TURNO_KEY)] = ev.PVE_RESULTADO;
  });
  const weaning = _weaningClase(pves, fecha, val(e && e.VENT_SOPORTE, c.SOPORTE));

  // ── Últimas evaluaciones con fecha (arrastre en cama + CPAx del episodio) ──
  const evals = [];
  // 🗂️ La firma viaja con la medición (Diego, 11-sep: «al lado de la fecha
  // podrían salir sus iniciales»). Quién MIDIÓ, no quién entrega.
  const _fir = function (f) { return val(f) !== '' ? ', ' + f : ''; };
  if (val(c.ULT_MRC) !== '') evals.push('MRC-SS ' + c.ULT_MRC + (c.ULT_MRC_FECHA ? ' (' + dd(c.ULT_MRC_FECHA) + _fir(c.ULT_MRC_FIRMA) + ')' : ''));
  if (val(c.ULT_FSS) !== '') evals.push('FSS ' + c.ULT_FSS + (c.ULT_FSS_FECHA ? ' (' + dd(c.ULT_FSS_FECHA) + _fir(c.ULT_FSS_FIRMA) + ')' : ''));
  if (val(c.ULT_DINAMO) !== '') evals.push('Dinamo ' + c.ULT_DINAMO + ' kg');
  let cpax = '', cpaxF = '';
  episodio.forEach(ev => { if (val(ev.CPAX_TOTAL) !== '') { cpax = ev.CPAX_TOTAL; cpaxF = dd(ev.FECHA); } });
  if (cpax !== '') evals.push('CPAx ' + cpax + (cpaxF ? ' (' + cpaxF + ')' : ''));

  // ── Hito motor más alto del episodio (pedido de Diego, ago-2026) ──
  // Cada turno aporta su peldaño: manda el IMS si se registró; sin IMS se
  // traduce el nivel KTM del protocolo, que ya es una escalera de hitos
  // (1-2 en cama · 3 SBC · 4 bípedo · 5 marcha). La fecha es la ÚLTIMA vez
  // que se alcanzó ese peldaño (dice qué tan vigente es la capacidad).
  const hitoMotor = _hitoMotorEpisodio(episodio, dd);

  // ── Suspensión de sedación y de BNM (pedido de Diego, ago-2026): fecha de
  // la ÚLTIMA transición a «sin». Si después lo re-sedan, se recalcula sola —
  // un valor no vacío significa que HOY sigue suspendida. ──
  //
  // 🔴 LA FECHA ES DE LA SEDACIÓN **PROFUNDA** (Diego, ago-2026). Antes la
  // borraba cualquier escalón distinto de «Sin sedación», así que anotar
  // precedex para controlar la agitación —que es lo que corresponde
  // clínicamente— contaba como volver a sedación profunda y la fecha
  // desaparecía de la entrega. Y esa fecha es justamente el antes y el después
  // para evaluar la respuesta a la suspensión de hipnóticos y para interpretar
  // el GCS. Una sedación declarada como VIGIL ya no la toca.
  const _profunda = function (ev) {
    const tipo = String(ev.SED_TIPO || '');
    if (!tipo || tipo === 'Sin sedación') return false;
    return !esVerdadero(ev.SED_VIGIL);
  };
  let sedSusp = '', bnmSusp = '', _sedAntes = false, _bnmAntes = false;
  episodio.forEach(function (ev) {
    const tipo = String(ev.SED_TIPO || '');
    if (_profunda(ev)) { _sedAntes = true; sedSusp = ''; }
    else if (tipo && _sedAntes && !sedSusp) sedSusp = dd(ev.FECHA);
    if (esVerdadero(ev.SED_BNM)) { _bnmAntes = true; bnmSusp = ''; }
    else if (_bnmAntes && !bnmSusp) bnmSusp = dd(ev.FECHA);
  });

  // ── Fase clínica (chips de la barra): la del turno, con respaldo en cama ──
  const fases = (function () {
    try { const a = JSON.parse(String(val(e && e.FASE_JSON, c.FASE_JSON) || '[]')); return Array.isArray(a) ? a.filter(Boolean) : []; }
    catch (x) { return []; }
  })();

  // ── Dispositivos de circuito por vencer (por dispositivo, ya no solo VM) ──
  // Etiqueta = día 0 y `cambio` = etiqueta + frecuencia. Ese cambio se ejecuta
  // en la MADRUGADA de esa fecha, o sea en el turno NOCHE de la víspera: por eso
  // «cambiar» sale cuando han pasado frec-1 días, y «vencido» al llegar a frec
  // sin haberlo cambiado. Se mide contra la fecha del TURNO, no la efectiva.
  // Viaja además la fecha EXACTA del cambio, que es lo que la hoja impresa debe
  // mostrar en vez de contadores de días.
  //
  // ⚠️ 10-ago-2026: esta línea era `dias === frec ? 'cambiar'` y avisaba UNA
  // NOCHE TARDE. El resto del sistema (estadoDispositivos en svc_eventos.gs, la
  // hoja de control de filtros y el chip de la Hoja UCI) ya se había corregido a
  // frec-1 esa madrugada; la entrega de turno se quedó atrás y durante unas
  // horas dos papeles de la misma unidad dijeron fechas distintas del mismo
  // filtro. Si vuelves a tocar la regla, tócala en LOS CUATRO lugares.
  // Cada dispositivo sigue a lo que le da sentido, no todos al soporte VM
  // (Diego, 14-ago-2026): T.Care con la vía aérea artificial (TOT/TQT, esté o
  // no en VM) · HME con el circuito de gas (VM sin humidificación activa, o
  // respirando por HME) · HEPA con el ventilador (solo VM con equipo asignado,
  // y si el equipo lo lleva FIJO —PB/Avea, CONFIG HEPA_FIJO_EQUIPOS— no entra
  // aquí: no vence nunca, su instalación es referencia y no aviso). Espejo de
  // estadoDispositivos (svc_eventos.gs).
  const disp = [];
  const _enVM = String(c.SOPORTE) === 'VM';
  const _vaC = String(c.VIA_AEREA || '');
  const _humidC = !!_statISO(c.DISP_HUMID_FECHA);
  const _ventC = _enVM ? _ventNombreDeCama(c.ID_CAMA) : '';
  [['HME', c.DISP_HME_FECHA, 2, (_enVM && !_humidC) || String(c.MODO) === 'HME'],
   ['HEPA', c.DISP_HEPA_FECHA, 3, _enVM && !!_ventC && !_hepaFijoEquipo(_ventC)],
   ['T.Care', c.DISP_TC_FECHA, 3, _vaC === 'TOT' || _vaC === 'TQT']].forEach(function (d) {
    if (!d[3]) return;
    const iso = _statISO(d[1]); if (!iso) return;
    const dias = diasEntre(iso, fecha);
    const cambio = _sumarDiasISO(iso, d[2]);
    disp.push({ n: d[0], dia: dias + 1, dur: d[2], cambio: dd(cambio),
                estado: dias >= d[2] ? 'vencido' : (dias === d[2] - 1 ? 'cambiar' : 'ok') });
  });

  // ── Alertas ──
  const diasVM = e ? val(e.DIAS_VM, '') : ((String(c.SOPORTE) === 'VM') ? diasEntre(c.FECHA_INICIO_SOPORTE, fecha) : '');
  const diasEst = e ? val(e.DIA_ESTADIA, '') : (c.FECHA_INGRESO ? diasEntre(c.FECHA_INGRESO, fecha) : '');
  const alertas = [];
  if (parseInt(diasVM) >= 14) alertas.push('VM ' + diasVM + 'd');
  if (parseInt(diasEst) >= 21) alertas.push(diasEst + 'd UCI');
  if (esVerdadero(c.KTM_SUSP)) alertas.push('KTM contraindicada');
  const coop = /^cooperador$/i.test(String(c.ULT_COOP || '').trim());
  // El MOTIVO va escrito al lado del chip (Diego, 5-sep-2026: «para saber la
  // razón»; y sobre el origen del motivo: «es sedación/cooperación… decide
  // tú» → se DERIVA de lo ya registrado, sin campo nuevo). Cooperador sin
  // medición = evaluable desde ya (olvido); no cooperador = no evaluable aún.
  if (coop && val(c.ULT_MRC) === '') alertas.push('MRC-SS pendiente — cooperador, evaluable desde ya');
  if (coop && val(c.ULT_FSS) === '') alertas.push('FSS-ICU pendiente — cooperador, evaluable desde ya');
  if (!coop && val(c.ULT_MRC) === '' && val(c.ULT_FSS) === '') {
    const _cp = String(c.ULT_COOP || '').trim();
    alertas.push('MRC/FSS no evaluables aún — ' + (_cp ? 'cooperación: ' + _cp : 'sedación/cooperación sin registrar'));
  }
  // Evaluaciones ENVEJECIDAS (cooperador con valor antiguo): mismo patrón que
  // los dispositivos por vencer, con corte configurable EVAL_DIAS_ALERTA.
  const cutEval = parseInt(leerConfig('EVAL_DIAS_ALERTA', '5')) || 5;
  const _edadEval = function (f) { const iso = _statISO(f); return iso ? diasEntre(iso, fecha) : null; };
  const edadMrc = coop && val(c.ULT_MRC) !== '' ? _edadEval(c.ULT_MRC_FECHA) : null;
  if (edadMrc != null && edadMrc > cutEval) alertas.push('MRC-SS hace ' + edadMrc + 'd');
  const edadFss = coop && val(c.ULT_FSS) !== '' ? _edadEval(c.ULT_FSS_FECHA) : null;
  if (edadFss != null && edadFss > cutEval) alertas.push('FSS-ICU hace ' + edadFss + 'd');
  if (!tieneEvo) alertas.push('Sin evolución de este turno');
  // Pronación EN CURSO: el ciclo puede llevar días y cruzar varios turnos, así
  // que el equipo que entra necesita saber desde cuándo va — no basta con ver
  // «Prono» en la posición del último turno.
  let pronoTS = '';
  episodio.forEach(ev2 => {
    if (esVerdadero(ev2.RESP_PRONO_EVENTO) && ev2.PRONO_INICIO_TS) pronoTS = String(ev2.PRONO_INICIO_TS);
    if (esVerdadero(ev2.RESP_SUPINO_EVENTO)) pronoTS = '';
  });
  let prono = null;
  if (pronoTS) {
    const hEnt = _horasEntreTS(pronoTS, _tsEventoTurno(fecha, turno || (e && e.TURNO) || '', ''));
    // Chip propio, NO alerta: estar en prono es un estado del tratamiento, no
    // un aviso. Sin umbral inventado — las sesiones pueden pasar las 24 h.
    prono = { desde: pronoTS, horas: hEnt };
  }

  // ICU-AW: debilidad adquirida en UCI — MRC-SS <48 en paciente cooperador.
  // Se resuelve sola cuando una medición posterior alcanza ≥48.
  const icuaw = (coop && val(c.ULT_MRC) !== '' && parseInt(c.ULT_MRC) < 48)
    ? { mrc: c.ULT_MRC, fecha: dd(c.ULT_MRC_FECHA) } : null;
  // Candidato a PVE: tamizaje sincronizado en la cama al guardar el último turno.
  const candidatoPve = String(c.SOPORTE) === 'VM' && esVerdadero(c.WEAN_CAND_PVE);
  // ¿Cuántos turnos SEGUIDOS lleva candidato sin que se haga la PVE? Se deriva
  // del episodio (sin columnas nuevas): se camina desde el último turno hacia
  // atrás mientras el turno cumpla tamizaje y no registre PVE. Al superar el
  // corte PVE_TURNOS_ALERTA escala a la sección de alertas.
  let pveRacha = 0;
  if (candidatoPve) {
    for (let i = episodio.length - 1; i >= 0; i--) {
      if (_turnoCandidatoPve(episodio[i])) pveRacha++;
      else break;
    }
    const cutPve = parseInt(leerConfig('PVE_TURNOS_ALERTA', '2')) || 2;
    if (pveRacha >= cutPve) alertas.push('Candidato a PVE hace ' + pveRacha + ' turnos sin PVE');
  }

  return {
    idCama: id,
    ocupada: esVerdadero(c.OCUPADA),
    tieneEvo: tieneEvo,
    heredadoDe: heredadoDe,   // turnoKey del que se copiaron los datos ('' si es de este turno)
    nombre: val(e && e.PAC_NOMBRE, c.NOMBRE),
    edad: val(e && e.PAC_EDAD, c.EDAD),
    sexo: val(e && e.PAC_SEXO, c.SEXO),
    diagnostico: val(e && e.PAC_DIAGNOSTICO, c.DIAGNOSTICO),
    diasEstadia: diasEst, diasVM: diasVM,
    // Fecha de ingreso (ago-2026): la pidió Diego para la cabecera de la
    // versión IMPRESA, donde va junto al diagnóstico llenando el blanco que
    // sobraba a la derecha. En pantalla no se muestra (basta el «Nd UCI»).
    fechaIngreso: String(c.FECHA_INGRESO || '').slice(0, 10),
    viaAerea: val(e && e.VENT_VIA_AEREA, c.VIA_AEREA),
    // N° de tubo/cánula y fijación (opción A de Diego, ago-2026): al recibir
    // el turno sirven para verificar la vía aérea sin abrir el panel.
    totN: val(e && e.VENT_TOT_NUM, c.TOT_NUMERO),
    totCm: val(e && e.VENT_TOT_CM, c.TOT_CM_LABIO),
    tqtN: val(e && e.VENT_TQT_CALIBRE, c.TQT_CALIBRE),
    soporte: val(e && e.VENT_SOPORTE, c.SOPORTE),
    modo: val(e && e.VENT_MODO, c.MODO),
    params: e ? _entParams(e) : '',
    mec: e ? _entMec(e) : '',
    gcs: e ? val(e.SED_GCS_TOT) : '',
    gcsOVM: (e && val(e.SED_GCS_O) !== '' && val(e.SED_GCS_V) !== '' && val(e.SED_GCS_M) !== '')
      ? ('O' + e.SED_GCS_O + '·V' + e.SED_GCS_V + '·M' + e.SED_GCS_M) : '',
    pic: e ? val(e.HEMO_PIC) : '', ppc: e ? val(e.HEMO_PPC) : '',
    fases: fases,
    hitoMotor: hitoMotor,
    sedSusp: sedSusp, bnmSusp: bnmSusp,
    catResp: { pje: val(c.CAT_RESP_PJE), nivel: val(c.CAT_RESP_NIVEL) },
    catMotor: { pje: val(c.CAT_MOTOR_PJE), nivel: val(c.CAT_MOTOR_NIVEL) },
    sedTipo: e ? val(e.SED_TIPO) : '',
    // SAS actual + la meta que se persigue, y los sedantes puestos (ago-2026).
    sas: e ? val(e.SED_SAS) : '',
    sasMeta: e ? val(e.SED_SAS_META) : '',
    sedVigil: e ? esVerdadero(e.SED_VIGIL) : false,
    sedFarmacos: (function () {
      try { const a = JSON.parse((e && e.SED_FARMACOS) || '[]'); return Array.isArray(a) ? a : []; }
      catch (x) { return []; }
    })(),
    bnm: e ? esVerdadero(e.SED_BNM) : false,
    cooperacion: val(e && e.SED_COOPERACION, c.ULT_COOP),
    // El valor guardado ya trae el prefijo 'DVA' ('DVA dosis media'); se quita
    // aquí porque la ficha lo antepone al renderizar (evita 'DVA DVA dosis media').
    dva: e ? String(e.HEMO_DVA || '').replace('Sin requerimientos', '').replace(/^DVA\s*/i, '') : '',
    hemoEstado: e ? val(e.HEMO_ESTADO) : '',
    // Secreciones: reología · características · cantidad, EN ESE ORDEN — el
    // mismo de la narrativa («secreciones fluidas mucosas en escasa cantidad»).
    // 🔴 Hasta ago-2026 esta línea se saltaba RESP_SECR_CAR y la entrega decía
    // «Secreciones fluidas +» sin decir NUNCA si eran mucosas o purulentas, que
    // es justo lo que decide si hay infección. Reportado por Diego. La Hoja UCI
    // tenía el defecto espejo (se saltaba la reología): son tres consumidores
    // de la misma regla y se habían separado sin que nadie lo notara.
    // 'auto' en la cantidad = «tose, moviliza y deglute» (15-ago-2026): no hay
    // reología ni características que mostrar — la frase ES el hallazgo.
    secr: e ? (function () {
      var s = [e.RESP_SECR_REOL, e.RESP_SECR_CAR, e.RESP_SECR_QTY].filter(function (x) { return x; }).join(' ');
      return String(e.RESP_SECR_QTY) === 'auto' ? 'tose, moviliza y deglute' : s;
    })() : '',
    ktmNivel: e ? val(e.KTM_NIVEL_KTR, '') : val(c.KTM_NIVEL, ''),
    ktmRealizada: e ? esVerdadero(e.KTM_REALIZADA) : false,
    ktmSuspendida: e ? esVerdadero(e.KTM_SUSPENDIDA) : esVerdadero(c.KTM_SUSP),
    ktmContra: e ? val(e.KTM_CONTRA_RAZON, val(e.KTM_CONTRA_CAT)) : '',
    // Suspendida DURANTE la sesión por señal de alerta: el motivo debe salir
    // en la entrega (Diego, 4-sep-2026), igual que ya salía en la evolución.
    ktmAlerta: e ? esVerdadero(e.KTM_ALERTA) : false,
    ktmAlertaRaz: e ? val(e.KTM_ALERTA_RAZ, val(e.KTM_ALERTA_CAT)) : '',
    ktr: e ? val(e.RESP_KTR_CANT, '') : '',
    eventos: eventosTxt,
    evals: evals,
    dispositivos: disp,
    alertas: alertas,
    weaning: weaning,
    prono: prono,
    icuaw: icuaw,
    candidatoPve: candidatoPve,
    pveRacha: pveRacha,
    // El RESULTADO del cultivo no viajaba a la entrega (reporte de Álvaro):
    // solo salía el nombre y la fecha. Se toma el más reciente del episodio.
    ultimoCultivo: cultivo ? { fecha: dd(cultivo.iso), nombre: cultivo.nombre, micro: val(c.AISL_MICRO),
      resultado: (function () {
        const filas = (episodio || []).slice()
          .sort(function (a, b) { return String(b.TURNO_KEY).localeCompare(String(a.TURNO_KEY)); });
        if (e && String(e.EX_CULT_RESULTADO || '').trim()) return String(e.EX_CULT_RESULTADO).trim();
        for (let i = 0; i < filas.length; i++) {
          const r = String(filas[i].EX_CULT_RESULTADO || '').trim();
          if (r) return r;
        }
        return '';
      })() } : null,
    plan: e ? val(e.PLAN_PLANES) : '',
    pendientes: e ? (function () { try { return JSON.parse(e.PLAN_PENDIENTES || '[]') || []; } catch (x) { return []; } })() : [],
    nota: e ? val(e.PLAN_NOTA_TURNO) : '',
    firma: val(e && e.PLAN_FIRMA_KINE, c.FIRMA_KINE),
  };
}

/**
 * ¿Este turno cumplía el tamizaje de candidato a PVE sin registrar PVE?
 * MISMOS criterios que _syncCamaDesdeEvolucion (svc_evoluciones.gs): FiO₂ ≤50,
 * PEEP ≤8, SpO₂ ≥90, HDN estable sin DVA altas, sin BNM, en VM. Sirve para
 * derivar la racha de turnos candidato sin PVE desde el episodio.
 */
function _turnoCandidatoPve(e) {
  // 'nc' = no corresponde por causa de base no resuelta: corta la racha igual
  // que una PVE hecha (ago-2026). Si no, el turno que declara «no procede»
  // seguiría sumando a «candidato hace N turnos sin PVE».
  if (String(e.VENT_SOPORTE) !== 'VM' || e.PVE_VAL === 'si' || e.PVE_VAL === 'nc') return false;
  const n = function (x) { return parseFloat(x); };
  const dva = String(e.HEMO_DVA || '');
  return n(e.VENT_FIO2) > 0 && n(e.VENT_FIO2) <= 50 &&
    n(e.VENT_PEEP) > 0 && n(e.VENT_PEEP) <= 8 &&
    n(e.VENT_SPO2) >= 90 &&
    e.HEMO_ESTADO !== 'Inestable' &&
    (dva === '' || /sin requerimientos|dosis bajas/i.test(dva)) &&
    !esVerdadero(e.SED_BNM);
}

/**
 * Clasificación del weaning (Boles et al., ERJ 2007 / estudio WIND 2017) a
 * partir de los PVE del episodio. Solo aplica mientras el paciente sigue en
 * VM (weaning en curso); superado el primer PVE sin frustros = simple (no se
 * alerta). Difícil: ≥1 PVE frustro. Prolongado: ≥3 frustros o >7 días desde
 * el primer PVE.
 * @param {Object} pves {turnoKey: 'superada'|'frustra'}
 * @param {string} fechaRef ISO de referencia (fecha de la entrega)
 * @param {string} soporte soporte actual del paciente
 * @return {?Object} {clase:'dificil'|'prolongado', frustras, dias, primerPve} o null
 */
function _weaningClase(pves, fechaRef, soporte) {
  if (String(soporte) !== 'VM') return null;
  const keys = Object.keys(pves || {}).sort();
  if (!keys.length) return null;
  const primer = keys[0].slice(0, 10);
  const frustras = keys.filter(function (k) { return pves[k] === 'frustra'; }).length;
  const dias = diasEntre(primer, fechaRef);
  const clase = (frustras >= 3 || dias > 7) ? 'prolongado' : (frustras >= 1 ? 'dificil' : '');
  return clase ? { clase: clase, frustras: frustras, dias: dias, primerPve: primer } : null;
}

/** Parámetros ventilatorios clave en texto compacto (solo no vacíos). */
function _entParams(e) {
  const out = [];
  const push = function (lbl, key) {
    const x = e[key];
    if (x !== '' && x !== null && x !== undefined) out.push(lbl + ' ' + x);
  };
  push('FiO₂', 'VENT_FIO2'); push('PEEP', 'VENT_PEEP'); push('PS', 'VENT_PS');
  push('IPAP', 'VENT_IPAP'); push('EPAP', 'VENT_EPAP');
  push('VT', 'VENT_VT'); push('FR', 'VENT_FR'); push('SpO₂', 'VENT_SPO2');
  // Litros y flujo POR SOPORTE (decisión de Diego, ago-2026): los litros solo
  // aportan con naricera o mascarilla simple, el flujo solo con CNAF, y la
  // Venturi (MMV) va SOLO con su FiO₂. En VM ninguno de los dos dice nada y
  // arrastrarlos ensuciaba la línea con restos del soporte anterior.
  const sop = String(e.VENT_SOPORTE || ''), modo = String(e.VENT_MODO || '');
  const esCNAF = sop === 'CNAF' || /^(CNAF|OAF\/CTAF|CTAF)$/i.test(modo);
  // MR = mascarilla de reservorio (antes de ago-2026 se registraba «Mascarilla»)
  if (/^(NRC|Naricera(-NRC)?|MR|Mascarilla)$/i.test(modo)) push('L', 'VENT_LITROS');
  if (esCNAF) push('Flujo', 'VENT_FLUJO');
  return out.join(' · ');
}

/**
 * Mecánica medida y derivados que cambian conductas (opción A de Diego,
 * ago-2026): Pmax · Ppl · DP · Cest · PaFi. AutoPEEP, Ti e I:E quedan en el
 * historial — la entrega es la foto, no la bitácora.
 */
function _entMec(e) {
  const out = [];
  const push = function (lbl, key) {
    const x = e[key];
    if (x !== '' && x !== null && x !== undefined) out.push(lbl + ' ' + x);
  };
  push('Pmax', 'VENT_PMAX'); push('Ppl', 'VENT_PPL');
  push('DP', 'CALC_DP'); push('Cest', 'CALC_CESR'); push('PaFi', 'VENT_PAFI');
  return out.join(' · ');
}

/**
 * Hito motor más alto del episodio. Peldaños: 1 en cama · 2 SBC · 3 bípedo ·
 * 4 marcha. El IMS (0-10) manda cuando se registró; sin IMS se traduce el
 * nivel KTM (1-2 → en cama, 3 → SBC, 4 → bípedo, 5 → marcha). La fecha (y el
 * IMS mostrado) son de la ÚLTIMA vez que se alcanzó el peldaño máximo.
 */
function _hitoMotorEpisodio(episodio, dd) {
  const LBL = ['', 'en cama', 'SBC', 'bípedo', 'marcha'];
  const rankIMS = function (n) { return n >= 6 ? 4 : n >= 4 ? 3 : n >= 3 ? 2 : 1; };
  const rankKTM = function (n) { return n >= 5 ? 4 : n >= 4 ? 3 : n >= 3 ? 2 : 1; };
  let max = 0, fechaMax = '', imsMax = '';
  (episodio || []).forEach(function (ev) {
    const imsRaw = String(ev.EVAL_IMS === 0 ? '0' : (ev.EVAL_IMS || '')).trim();
    const ims = imsRaw === '' ? NaN : parseInt(imsRaw, 10);
    const niv = parseInt(ev.KTM_NIVEL_KTR, 10);
    let r = 0, imsVal = '';
    if (!isNaN(ims)) { r = rankIMS(ims); imsVal = imsRaw; }
    else if (esVerdadero(ev.KTM_REALIZADA) && !isNaN(niv)) r = rankKTM(niv);
    if (r && r >= max) { max = r; fechaMax = dd(ev.FECHA); imsMax = imsVal; }
  });
  return max ? { nivel: LBL[max], ims: imsMax, fecha: fechaMax } : null;
}

/** Guarda una entrega emitida como historial (hoja ENTREGAS_TURNO). */
function guardarEntregaTurno(payload, ctx) {
  return conLock(function () {
    try {
      const r = payload.resumen || {};
      const fila = {
        // El campo se llama ID en el esquema: con ID_ENTREGA la columna
        // quedaba vacía en silencio (el upsert descarta claves desconocidas).
        ID: 'ENT_' + Date.now(),
        TIMESTAMP: ahoraTS(),
        FECHA: payload.fecha || '',
        TURNO: payload.turno || '',
        KINE_ENTREGA: payload.kineEntrega || (ctx && ctx.firma) || '',
        KINE_RECIBE: payload.kineRecibe || '',
        AUTOR_EMAIL: (ctx && ctx.email) || '',
        CAMAS_N: (payload.idCamas || []).length,
        OCUPADAS: r.ocupadas || '',
        EN_VM: r.enVM || '',
        CAMAS_IDS: (payload.idCamas || []).join(','),
        NOTAS: payload.notas || '',
        SNAPSHOT_JSON: String(payload.snapshotJson || '').slice(0, 45000),
      };
      repoInsertar('ENTREGAS_TURNO', fila);
      return ok({ id: fila.ID, entidad: 'ENTREGAS_TURNO' });
    } catch (e) { return err('guardarEntregaTurno: ' + e.message, ERR.INTERNO, e); }
  });
}

/** Historial de entregas (cabeceras, sin el snapshot pesado). */
function obtenerEntregasTurno(limite) {
  try {
    const rows = repoLeerTodos('ENTREGAS_TURNO').map(function (v) {
      return { id: v.ID, timestamp: v.TIMESTAMP, fecha: v.FECHA, turno: v.TURNO,
               kineEntrega: v.KINE_ENTREGA, kineRecibe: v.KINE_RECIBE, camasN: v.CAMAS_N,
               ocupadas: v.OCUPADAS, enVM: v.EN_VM, camasIds: v.CAMAS_IDS, notas: v.NOTAS };
    });
    rows.reverse();
    return ok(limite ? rows.slice(0, limite) : rows);
  } catch (e) { return err('obtenerEntregasTurno: ' + e.message, ERR.INTERNO, e); }
}


// ════════════════════════════════════════════════════════════════════
// ── svc_equipos.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_equipos.gs — Seguimiento de ventiladores de la unidad.
 *
 * Inventario vivo (hoja VENTILADORES: se agregan y dan de baja equipos) +
 * trazabilidad de movimientos (hoja MOVIMIENTOS_VM). Un ventilador está en
 * una CAMA, en BODEGA o en PRESTAMO a otra unidad (Urgencias, UTI, Medicina,
 * Neurología, Cirugía…). Toda escritura pasa por api.gs y queda auditada.
 */

/**
 * Repara ventiladores sin ID_VM (filas cargadas a mano o de versiones viejas):
 * les asigna un ID único. Sin ID, el tablero no puede seleccionarlos ni moverlos
 * (todos los de id vacío se marcaban juntos). Idempotente: corre las veces que
 * quieras. Ejecutar desde el editor de Apps Script.
 */
function repararIdsVentiladores() {
  const rows = repoLeerTodos('VENTILADORES');
  let n = 0;
  rows.forEach(function (x) {
    if (!String(x.ID_VM || '').trim()) {
      const nid = uid('VM');
      // clave de búsqueda: por nombre (única en la práctica) para ubicar la fila
      repoActualizar('VENTILADORES', 'NOMBRE', x.NOMBRE, { ID_VM: nid });
      n++;
    }
  });
  SpreadsheetApp.flush();
  const msg = 'Ventiladores reparados (ID asignado): ' + n;
  console.log(msg);
  return msg;
}

/**
 * Categoría de un equipo (ago-2026, corrección de Diego a un supuesto mío).
 * Los 33 equipos NO son todos «ventiladores»:
 *   VM    · soporte invasivo. Parte de la sala: OCUPA la cama.
 *   VNI   · V60, Carina. Soporte que va al PACIENTE («queda en una cama pero
 *           no vive ahí»), no a la cama.
 *   CNAF  · Airvo 2. Igual que VNI: del paciente.
 *   APOYO · «dispositivos de apoyo»: MR850, capnógrafos, Aerogen. No son
 *           soporte, acompañan.
 * Si la columna viene vacía (equipos cargados antes de esta versión) se
 * DERIVA del modelo/nombre: así el inventario ya cargado se clasifica solo,
 * sin pedirle a nadie que lo reescriba.
 */
function _vmCategoria(x) {
  const guardada = String(x.CATEGORIA || '').trim().toUpperCase();
  if (guardada) return guardada;
  const t = (String(x.MODELO || '') + ' ' + String(x.NOMBRE || '') + ' ' +
             String(x.MARCA || '') + ' ' + String(x.OBS || '')).toUpperCase();
  if (/AIRVO|CNAF|OPTIFLOW/.test(t)) return 'CNAF';
  if (/V60|CARINA|BIPAP|VNI/.test(t)) return 'VNI';
  if (/MR ?850|AEROGEN|CAPN[OÓ]GRAFO|NIHON|DR[AÄ]GER VISTA|HUMIDIFICAD/.test(t)) return 'APOYO';
  return 'VM';
}
/** ¿Este equipo ocupa el casillero de la cama? Solo el VM invasivo. */
function _vmEsDeCama(cat) { return String(cat) === 'VM'; }

function obtenerVentiladores() {
  try {
    const rows = repoLeerTodos('VENTILADORES').map(function (x) {
      const cat = _vmCategoria(x);
      return {
        id: x.ID_VM, nombre: x.NOMBRE, marca: x.MARCA, modelo: x.MODELO,
        serie: x.NUM_SERIE, inventario: x.NUM_INVENTARIO, anio: x.ANIO_ADQ,
        ubicTipo: x.UBIC_TIPO, ubicDetalle: String(x.UBIC_DETALLE || ''),
        fechaUbicacion: _statISO(x.FECHA_UBICACION),
        estado: x.ESTADO || 'Operativo', activo: esVerdadero(x.ACTIVO), obs: x.OBS || '',
        fechaMant: _statISO(x.FECHA_MANT), fechaMantProx: _statISO(x.FECHA_MANT_PROX),
        categoria: cat, deCama: _vmEsDeCama(cat),
        enUso: esVerdadero(x.EN_USO),
      };
    });
    rows.sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre), 'es', { numeric: true }); });
    return ok(rows);
  } catch (e) { return err('obtenerVentiladores: ' + e.message, ERR.INTERNO, e); }
}

/** Etiqueta legible de una ubicación (para el historial de movimientos). */
function _vmUbicLabel(tipo, detalle) {
  if (tipo === 'CAMA') return 'Cama ' + detalle;
  if (tipo === 'PRESTAMO') return 'Préstamo: ' + (detalle || '¿unidad?');
  if (tipo === 'PASILLO') return 'Pasillo';
  if (tipo === 'EQUIPOS') return 'Equipos médicos';
  return 'Bodega';
}

/** Alta o edición de metadatos. El movimiento de ubicación va por moverVentilador. */
function guardarVentilador(d, ctx) {
  return conLock(function () {
    try {
      if (!d.nombre) return err('El ventilador necesita un nombre/código.', ERR.VALIDACION);
      const esNuevo = !d.id;
      const id = d.id || uid('VM');
      const previo = esNuevo ? null : repoBuscarPorId('VENTILADORES', 'ID_VM', id);
      if (!esNuevo && !previo) return err('Ventilador no encontrado: ' + id, ERR.VALIDACION);
      const ubicTipo = d.ubicTipo || (previo && previo.UBIC_TIPO) || 'BODEGA';
      const fila = {
        ID_VM: id, NOMBRE: d.nombre,
        MARCA: d.marca || '', MODELO: d.modelo || '',
        NUM_SERIE: d.serie || '', NUM_INVENTARIO: d.inventario || '',
        ANIO_ADQ: d.anio || '',
        UBIC_TIPO: ubicTipo,
        UBIC_DETALLE: d.ubicDetalle !== undefined ? String(d.ubicDetalle || '') : String((previo && previo.UBIC_DETALLE) || ''),
        FECHA_UBICACION: esNuevo ? (_statISO(d.fecha) || hoyISO()) : (previo ? previo.FECHA_UBICACION : hoyISO()),
        ESTADO: d.estado || (previo && previo.ESTADO) || 'Operativo',
        ACTIVO: true, OBS: d.obs !== undefined ? d.obs : ((previo && previo.OBS) || ''),
        FECHA_MANT: d.fechaMant !== undefined ? (_statISO(d.fechaMant) || '') : String((previo && previo.FECHA_MANT) || ''),
        FECHA_MANT_PROX: d.fechaMantProx !== undefined ? (_statISO(d.fechaMantProx) || '') : String((previo && previo.FECHA_MANT_PROX) || ''),
        TIMESTAMP: ahoraTS(),
      };
      // Categoría: la que venga del formulario o, si no, la que se deduce del
      // modelo. Se PERSISTE para que deje de depender de la deducción — el día
      // que llegue un equipo con nombre raro, basta corregirlo una vez.
      fila.CATEGORIA = String(d.categoria || '').trim().toUpperCase() ||
                       _vmCategoria(Object.assign({}, previo || {}, fila));
      repoUpsert('VENTILADORES', 'ID_VM', id, fila);
      if (esNuevo) {
        repoInsertar('MOVIMIENTOS_VM', {
          ID_MOV: uid('MOV'), ID_VM: id, TIMESTAMP: ahoraTS(),
          FECHA: fila.FECHA_UBICACION, DESDE: 'ALTA EN INVENTARIO',
          HACIA: _vmUbicLabel(fila.UBIC_TIPO, fila.UBIC_DETALLE),
          MOTIVO: d.motivo || 'Ingreso al inventario', FIRMA: (ctx && ctx.firma) || '', AUTOR_EMAIL: (ctx && ctx.email) || '',
        });
      }
      return ok({ id: id, accion: esNuevo ? 'alta' : 'editar', entidad: 'VENTILADORES' });
    } catch (e) { return err('guardarVentilador: ' + e.message, ERR.INTERNO, e); }
  });
}

/** Mueve un ventilador a una cama, a bodega o a préstamo; deja huella en MOVIMIENTOS_VM. */
function moverVentilador(d, ctx) {
  return conLock(function () {
    try {
      const vmx = repoBuscarPorId('VENTILADORES', 'ID_VM', d.idVm);
      if (!vmx) return err('Ventilador no encontrado.', ERR.VALIDACION);
      if (!esVerdadero(vmx.ACTIVO)) return err('El ventilador está dado de baja.', ERR.VALIDACION);
      const tipo = d.tipo;
      if (['CAMA', 'BODEGA', 'PRESTAMO', 'PASILLO', 'EQUIPOS'].indexOf(tipo) === -1) return err('Destino inválido.', ERR.VALIDACION);
      if (tipo === 'CAMA' && !d.detalle) return err('Indica el número de cama.', ERR.VALIDACION);
      if (tipo === 'PRESTAMO' && !d.detalle) return err('Indica la unidad del préstamo.', ERR.VALIDACION);
      const detalle = (tipo === 'CAMA' || tipo === 'PRESTAMO') ? String(d.detalle) : '';
      // Una cama tiene UN SOLO VM invasivo (choca con otro); el resto de
      // categorías (VNI/CNAF/APOYO) «queda en una cama pero no vive ahí» y
      // puede coexistir con el VM y entre sí (ago-2026, corregido de paso: el
      // choque rechazaba CUALQUIER segundo equipo en la cama sin mirar la
      // categoría — habría bloqueado el traslado de una VNI/CNAF a una cama
      // que ya tenía su propio VM).
      if (tipo === 'CAMA' && _vmEsDeCama(_vmCategoria(vmx))) {
        const choque = repoLeerTodos('VENTILADORES').find(function (x) {
          return esVerdadero(x.ACTIVO) && x.UBIC_TIPO === 'CAMA' && String(x.UBIC_DETALLE) === detalle &&
            x.ID_VM !== vmx.ID_VM && _vmEsDeCama(_vmCategoria(x));
        });
        if (choque) return err('La cama ' + detalle + ' ya tiene asignado ' + choque.NOMBRE + '. Muévelo primero.', ERR.VALIDACION);
      }
      const fecha = _statISO(d.fecha) || hoyISO();
      const desde = _vmUbicLabel(vmx.UBIC_TIPO, vmx.UBIC_DETALLE);
      const hacia = _vmUbicLabel(tipo, detalle);
      const upd = {
        UBIC_TIPO: tipo, UBIC_DETALLE: detalle, FECHA_UBICACION: fecha,
        ESTADO: d.estado || vmx.ESTADO || 'Operativo', TIMESTAMP: ahoraTS(),
      };
      // «VM en uso» (lista por cama, sep-2026): un equipo que sale de la cama
      // deja de estar en uso, siempre. Al ENTRAR a una cama solo cambia si
      // quien lo mueve lo dice (d.enUso): la lista lo sugiere mirando si el
      // paciente está en VM; el tablero de arrastre no opina y lo deja como
      // estaba. conLock no es reentrante, así que esto vive aquí y no en una
      // segunda escritura por fuera.
      if (tipo !== 'CAMA') upd.EN_USO = false;
      else if (d.enUso !== undefined) upd.EN_USO = esVerdadero(d.enUso);
      repoActualizar('VENTILADORES', 'ID_VM', d.idVm, upd);
      repoInsertar('MOVIMIENTOS_VM', {
        ID_MOV: uid('MOV'), ID_VM: d.idVm, TIMESTAMP: ahoraTS(), FECHA: fecha,
        DESDE: desde, HACIA: hacia, MOTIVO: d.motivo || '',
        FIRMA: (ctx && ctx.firma) || '', AUTOR_EMAIL: (ctx && ctx.email) || '',
      });
      return ok({ id: d.idVm, accion: 'mover', entidad: 'VENTILADORES', resumen: desde + ' → ' + hacia });
    } catch (e) { return err('moverVentilador: ' + e.message, ERR.INTERNO, e); }
  });
}

/**
 * Mueve VARIOS ventiladores de una vez (reorganización de la unidad, mantención
 * de equipos). Pedido de Diego (ago-2026): confirmar uno por uno era lento.
 *
 * TODO O NADA: primero valida el lote COMPLETO contra el estado FINAL y, si algo
 * no cuadra, no escribe nada y devuelve la lista de problemas. Validar el estado
 * final (y no movimiento a movimiento) permite además INTERCAMBIAR ventiladores
 * entre camas, que uno por uno obligaba a pasar por bodega o pasillo.
 * Cada movimiento deja igual su registro en MOVIMIENTOS_VM.
 */
function moverVentiladoresLote(d, ctx) {
  return conLock(function () {
    try {
      const movs = (d && d.movimientos) || [];
      if (!movs.length) return err('No hay movimientos que aplicar.', ERR.VALIDACION);

      const equipos = repoLeerTodos('VENTILADORES');
      const porId = {};
      equipos.forEach(function (x) { porId[String(x.ID_VM)] = x; });

      // ── 1. Validación previa: nada se escribe hasta que todo el lote cuadre ──
      const problemas = [];
      const vistos = {};
      const normal = [];
      movs.forEach(function (m, i) {
        const n = i + 1;
        const vmx = porId[String(m.idVm)];
        const nom = (vmx && vmx.NOMBRE) || ('movimiento ' + n);
        if (!vmx) { problemas.push('Movimiento ' + n + ': ventilador no encontrado.'); return; }
        if (!esVerdadero(vmx.ACTIVO)) { problemas.push(nom + ': está dado de baja.'); return; }
        if (vistos[String(m.idVm)]) { problemas.push(nom + ': aparece dos veces en la lista.'); return; }
        vistos[String(m.idVm)] = true;
        const tipo = m.tipo;
        if (['CAMA', 'BODEGA', 'PRESTAMO', 'PASILLO', 'EQUIPOS'].indexOf(tipo) === -1) {
          problemas.push(nom + ': destino inválido.'); return;
        }
        if (tipo === 'CAMA' && !m.detalle) { problemas.push(nom + ': falta el número de cama.'); return; }
        if (tipo === 'PRESTAMO' && !m.detalle) { problemas.push(nom + ': falta la unidad del préstamo.'); return; }
        normal.push({
          idVm: String(m.idVm), vmx: vmx, tipo: tipo,
          detalle: (tipo === 'CAMA' || tipo === 'PRESTAMO') ? String(m.detalle) : '',
          motivo: m.motivo || '', fecha: _statISO(m.fecha) || hoyISO(), estado: m.estado || '',
          enUso: m.enUso,
        });
      });

      // Estado FINAL de las camas: las que no se mueven + las del lote.
      // Solo el VM invasivo es exclusivo por cama (igual que moverVentilador);
      // VNI/CNAF/APOYO pueden coexistir con él y entre sí.
      if (!problemas.length) {
        const camaFinal = {};
        equipos.forEach(function (x) {
          if (!esVerdadero(x.ACTIVO) || x.UBIC_TIPO !== 'CAMA' || !_vmEsDeCama(_vmCategoria(x))) return;
          if (vistos[String(x.ID_VM)]) return;          // este se mueve: su cama queda libre
          camaFinal[String(x.UBIC_DETALLE)] = x.NOMBRE || x.ID_VM;
        });
        normal.forEach(function (m) {
          if (m.tipo !== 'CAMA' || !_vmEsDeCama(_vmCategoria(m.vmx))) return;
          const ya = camaFinal[m.detalle];
          if (ya) problemas.push('La cama ' + m.detalle + ' quedaría con dos ventiladores: ' + ya + ' y ' + (m.vmx.NOMBRE || m.idVm) + '.');
          else camaFinal[m.detalle] = m.vmx.NOMBRE || m.idVm;
        });
      }

      if (problemas.length) {
        return err('No se aplicó ningún movimiento:\n· ' + problemas.join('\n· '), ERR.VALIDACION);
      }

      // ── 2. Aplicación: el lote ya está validado por completo ──
      const resumen = [];
      normal.forEach(function (m) {
        const desde = _vmUbicLabel(m.vmx.UBIC_TIPO, m.vmx.UBIC_DETALLE);
        const hacia = _vmUbicLabel(m.tipo, m.detalle);
        const cambios = {
          UBIC_TIPO: m.tipo, UBIC_DETALLE: m.detalle, FECHA_UBICACION: m.fecha,
          ESTADO: m.estado || m.vmx.ESTADO || 'Operativo', TIMESTAMP: ahoraTS(),
        };
        // «VM en uso» (lista por cama): misma regla que moverVentilador — salir
        // de la cama lo apaga siempre; al entrar solo cambia si el que mueve lo
        // dice. Aquí importa porque la lista cambia un ventilador con UN lote
        // (sacar el viejo + meter el nuevo) en vez de dos viajes.
        if (m.tipo !== 'CAMA') cambios.EN_USO = false;
        else if (m.enUso !== undefined) cambios.EN_USO = esVerdadero(m.enUso);
        repoActualizar('VENTILADORES', 'ID_VM', m.idVm, cambios);
        repoInsertar('MOVIMIENTOS_VM', {
          ID_MOV: uid('MOV'), ID_VM: m.idVm, TIMESTAMP: ahoraTS(), FECHA: m.fecha,
          DESDE: desde, HACIA: hacia, MOTIVO: m.motivo,
          FIRMA: (ctx && ctx.firma) || '', AUTOR_EMAIL: (ctx && ctx.email) || '',
        });
        resumen.push((m.vmx.NOMBRE || m.idVm) + ': ' + desde + ' → ' + hacia);
      });
      return ok({ entidad: 'VENTILADORES', accion: 'mover ' + normal.length + ' equipos',
        total: normal.length, detalle: resumen });
    } catch (e) { return err('moverVentiladoresLote: ' + e.message, ERR.INTERNO, e); }
  });
}

/** Baja de inventario (no borra: conserva la trazabilidad). */
function bajaVentilador(d, ctx) {
  return conLock(function () {
    try {
      const vmx = repoBuscarPorId('VENTILADORES', 'ID_VM', d.idVm);
      if (!vmx) return err('Ventilador no encontrado.', ERR.VALIDACION);
      repoActualizar('VENTILADORES', 'ID_VM', d.idVm, {
        ACTIVO: false, ESTADO: 'De baja', UBIC_TIPO: 'BODEGA', UBIC_DETALLE: '',
        FECHA_UBICACION: hoyISO(), TIMESTAMP: ahoraTS(),
      });
      repoInsertar('MOVIMIENTOS_VM', {
        ID_MOV: uid('MOV'), ID_VM: d.idVm, TIMESTAMP: ahoraTS(), FECHA: hoyISO(),
        DESDE: _vmUbicLabel(vmx.UBIC_TIPO, vmx.UBIC_DETALLE), HACIA: 'BAJA DE INVENTARIO',
        MOTIVO: d.motivo || '', FIRMA: (ctx && ctx.firma) || '', AUTOR_EMAIL: (ctx && ctx.email) || '',
      });
      return ok({ id: d.idVm, accion: 'baja', entidad: 'VENTILADORES' });
    } catch (e) { return err('bajaVentilador: ' + e.message, ERR.INTERNO, e); }
  });
}

function obtenerMovimientosVM(idVm, limite) {
  try {
    let rows = repoLeerTodos('MOVIMIENTOS_VM');
    if (idVm) rows = rows.filter(function (m) { return String(m.ID_VM) === String(idVm); });
    rows.sort(function (a, b) { return String(b.TIMESTAMP).localeCompare(String(a.TIMESTAMP)); });
    if (limite) rows = rows.slice(0, limite);
    return ok(rows.map(function (m) {
      return { fecha: _statISO(m.FECHA), desde: m.DESDE, hacia: m.HACIA, motivo: m.MOTIVO || '', firma: m.FIRMA || '' };
    }));
  } catch (e) { return err('obtenerMovimientosVM: ' + e.message, ERR.INTERNO, e); }
}

/**
 * importarDispositivosUCI — carga el inventario real de ventiladores de la UCI
 * (planilla oficial "Lista de dispositivos UCIA"). Idempotente: NO duplica
 * (omite equipos cuyo N° de inventario ya existe; los de inventario en blanco
 * se cotejan por nombre). Correr UNA vez desde el editor de Apps Script.
 */
function importarDispositivosUCI() {
  const SEED = [
    {n:"AVEA 1",ma:"AVEA",inv:"8-24072",es:"Operativo",ac:true,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: Sala"},
    {n:"AVEA 2",ma:"AVEA",inv:"8-24073",es:"De baja",ac:false,ut:"BODEGA",ud:"",fm:"2025-04-03",ob:"Tipo: Sala · Ubic. real: Equipos Médicos · No pasa mantención (calibración de peep) + falta filtro"},
    {n:"AVEA 3",ma:"AVEA",inv:"8-24074",es:"Operativo",ac:true,ut:"CAMA",ud:"8",fm:"2025-04-01",ob:"Tipo: Sala"},
    {n:"MEKICS",ma:"MEKICS",inv:"8-27932",es:"Operativo",ac:true,ut:"PRESTAMO",ud:"Neurocirugía",fm:"2026-04-27",ob:"Tipo: Sala · *Ventilador asignado a Neuro / Cambio celda O2 03/02/2026"},
    {n:"MEKICS",ma:"MEKICS",inv:"8-27926",es:"De baja",ac:false,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: Sala · Ubic. real: Piso Mecánico / EM · Compresor externo (No pasa mant, falta sensor de flujo y membrana)"},
    {n:"MEKICS 12",ma:"MEKICS",inv:"8-28721",es:"Operativo",ac:true,ut:"CAMA",ud:"14",fm:"2026-04-27",ob:"Tipo: Sala · Fallas anteriores: se rompe enchufe / Cambio celda O2 03/02/2026"},
    {n:"MEKICS",ma:"MEKICS",inv:"8-28399",es:"Operativo",ac:true,ut:"PRESTAMO",ud:"UTI",fm:"2026-04-27",ob:"Tipo: Sala · *Ventilador de la UTI / Cambio celda O2 03/02/2026"},
    {n:"MEKICS",ma:"MEKICS",inv:"8-27917",es:"De baja",ac:false,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: Sala · Ubic. real: Piso Mecánico / EM · Compresor externo / Cambio celda O2 03/02/2026"},
    {n:"MEKICS  1",ma:"MEKICS",inv:"8-27409",es:"De baja",ac:false,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: Sala · Ubic. real: Equipos Médicos · Falla sensor de flujo / Cambio celda O2 03/02/2026"},
    {n:"MEKICS  2",ma:"MEKICS",inv:"8-27410",es:"Operativo",ac:true,ut:"PRESTAMO",ud:"Préstamo Ovalle",fm:"",ob:"Tipo: Sala · Ex préstamo a Ovalle, última mantención: 27/04/2026."},
    {n:"MEKICS  3",ma:"MEKICS",inv:"8-27411",es:"Operativo",ac:true,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: Sala · Cambio válvula exhalatoria y sensor de flujo 04/07 // Fallas anteriores: sensor de flujo / 15/05 falla sensor de flujo, marca Vmin muyalto, paciente sedado bien acoplado en VC / Cambio celda O2 03/02/2026"},
    {n:"MEKICS  4",ma:"MEKICS",inv:"8-27412",es:"Operativo",ac:true,ut:"CAMA",ud:"11",fm:"2026-04-27",ob:"Tipo: Sala · Fallos anteriores: pantalla / falla sensor de flujo"},
    {n:"MEKICS  5",ma:"MEKICS",inv:"8-27413",es:"Operativo",ac:true,ut:"CAMA",ud:"1",fm:"2026-04-27",ob:"Tipo: Sala · Cambio celda O2 03/02/2026"},
    {n:"MEKICS  6",ma:"MEKICS",inv:"8-27414",es:"Operativo",ac:true,ut:"CAMA",ud:"6",fm:"2026-04-27",ob:"Tipo: Sala · Fallos anteriores: falta membrana"},
    {n:"MEKICS  7",ma:"MEKICS",inv:"8-27417",es:"De baja",ac:false,ut:"BODEGA",ud:"",fm:"2025-04-01",ob:"Tipo: Sala · Ubic. real: Piso Mecánico / EM · Equipo con compresor externo"},
    {n:"MEKICS  9",ma:"MEKICS",inv:"8-27923",es:"Operativo",ac:true,ut:"CAMA",ud:"13",fm:"2026-04-27",ob:"Tipo: Sala"},
    {n:"MEKICS 10",ma:"MEKICS",inv:"8-28401",es:"Operativo",ac:true,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: Sala · *Cambio sensor de flujo y membrana 03/07/2025 *Falla de flujo 11/07/2025 / Cambio celda O2 03/02/2026"},
    {n:"MEKICS 11",ma:"MEKICS",inv:"8-28402",es:"Operativo",ac:true,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: Sala · *No gatilla en espontáneo / Nominación duplicada: Nº 15"},
    {n:"MEKICS 8",ma:"MEKICS",inv:"8-27920",es:"De baja",ac:false,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: Sala · Ubic. real: Piso Mecánico / EM · Compresor externo"},
    {n:"NEWPORT 1",ma:"NEWPORT",inv:"8-27350",es:"En mantención",ac:true,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: Transporte · Ubic. real: Transporte · Pendiente cambio sensor de oxígeno."},
    {n:"PURITAN BENNETT 1",ma:"PURITAN BENNETT",inv:"8-27544 / 8-27545",es:"Operativo",ac:true,ut:"CAMA",ud:"3",fm:"",ob:"Tipo: Sala · PB 1 y 2 corresponden al mismo VM (mismo N° de serie) / Válvula de seguridad reparada por equipos médicos / Falla 15/05 aparentemente por mal cierre de válvula de seguridad. Mantención preventiva 12/02/26. Cambio de batería, retorna 04/06."},
    {n:"PURITAN BENNETT 2",ma:"PURITAN BENNETT",inv:"8-27546",es:"Operativo",ac:true,ut:"CAMA",ud:"12",fm:"",ob:"Tipo: Sala · Mantención preventiva 12/02/26."},
    {n:"SAVINA 1",ma:"SAVINA",inv:"8-20429",es:"Operativo",ac:true,ut:"CAMA",ud:"9",fm:"2026-04-27",ob:"Tipo: Sala · Esperando respuestos (EM)"},
    {n:"SAVINA 2",ma:"SAVINA",inv:"8-20430",es:"Operativo",ac:true,ut:"CAMA",ud:"7",fm:"2025-04-24",ob:"Tipo: Sala · *Pendiente revisión por equipos médicos"},
    {n:"SAVINA 3",ma:"SAVINA",inv:"8-20431",es:"Operativo",ac:true,ut:"CAMA",ud:"5",fm:"2025-04-25",ob:"Tipo: Sala · Esperando respuestos (EM)"},
    {n:"SAVINA 4",ma:"SAVINA",inv:"8-20432",es:"Operativo",ac:true,ut:"CAMA",ud:"18",fm:"2026-04-27",ob:"Tipo: Sala"},
    {n:"SERVO U 1",ma:"SERVO U",inv:"8-27549",es:"Operativo",ac:true,ut:"CAMA",ud:"17",fm:"2026-04-27",ob:"Tipo: Sala · *Pendiente compra batería interna"},
    {n:"VELA 1",ma:"VELA",inv:"8-15015",es:"De baja",ac:false,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: Sala · Ubic. real: Equipos Médicos · N° Serie AHTO8081 / Pendiente rótulo"},
    {n:"VELA 10",ma:"VELA",inv:"8-24309",es:"Operativo",ac:true,ut:"CAMA",ud:"10",fm:"2026-04-27",ob:"Tipo: Sala"},
    {n:"VELA 11",ma:"VELA",inv:"8-24310",es:"Operativo",ac:true,ut:"CAMA",ud:"16",fm:"2026-04-27",ob:"Tipo: Sala"},
    {n:"VELA 12",ma:"VELA",inv:"8-24311",es:"De baja",ac:false,ut:"BODEGA",ud:"",fm:"",ob:"Tipo: Sala · Ubic. real: Equipos médicos · Dado de baja por EM"},
    {n:"VELA 13",ma:"VELA",inv:"",es:"Operativo",ac:true,ut:"BODEGA",ud:"",fm:"",ob:"*Ya no hay VELA S/N"},
    {n:"VELA 2",ma:"VELA",inv:"8-15053",es:"Operativo",ac:true,ut:"BODEGA",ud:"",fm:"",ob:"*No aparece en inventario"},
    {n:"VELA 3",ma:"VELA",inv:"8-18419",es:"Operativo",ac:true,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: Sala · Ubic. real: Transporte · Fuera de servicio por evaluación mantención 01/04/2025. No pasa mantención 01/04. 2025, se repara y retorna."},
    {n:"VELA 4",ma:"VELA",inv:"8-24075",es:"De baja",ac:false,ut:"BODEGA",ud:"",fm:"2025-04-01",ob:"Tipo: Sala · 06/10: Se envía a EM operativo pero con sonido de turbina muy fuerte. 03/02/26 Dado de baja por equipos médicos."},
    {n:"VELA 5",ma:"VELA",inv:"8-24076",es:"De baja",ac:false,ut:"BODEGA",ud:"",fm:"2025-04-02",ob:"Tipo: Sala · 03/02/26 Falla sensor de flujo, dado de baja por equipos médicos12/02/26"},
    {n:"VELA 6",ma:"VELA",inv:"8-24078",es:"Operativo",ac:true,ut:"BODEGA",ud:"",fm:"",ob:""},
    {n:"VELA 7",ma:"VELA",inv:"8-24079",es:"De baja",ac:false,ut:"BODEGA",ud:"",fm:"",ob:"Tipo: Sala · Ubic. real: Equipos médicos"},
    {n:"VELA 8",ma:"VELA",inv:"8-24080",es:"Operativo",ac:true,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: Sala · Ubic. real: Transporte"},
    {n:"VELA 9",ma:"VELA",inv:"8-24307",es:"Operativo",ac:true,ut:"CAMA",ud:"4",fm:"2026-04-27",ob:"Tipo: Sala · Falla: se apaga y prende luego de multiples intentos / 06/10/25: Conector diamond dañado"},
    {n:"V60 1",ma:"V60",inv:"8-27537",es:"Operativo",ac:true,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: VNI"},
    {n:"V60 2",ma:"V60",inv:"8-27538",es:"Operativo",ac:true,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: VNI"},
    {n:"V60 3",ma:"V60",inv:"8-25587",es:"Operativo",ac:true,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: VNI · *Placa número de inventario: 8-25587, pero Equipos Médicos corrige número en cartel rótulo: 8-25387"},
    {n:"V60 4",ma:"V60",inv:"8-25389",es:"Operativo",ac:true,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: VNI"},
    {n:"Carina UCI Pediátrica",ma:"Carina UCI Pediátrica",inv:"8-16227",es:"Operativo",ac:true,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: Transporte"},
    {n:"PB 980 UCI PED 1",ma:"PB 980 UCI PED",inv:"8-27535",es:"Operativo",ac:true,ut:"CAMA",ud:"2",fm:"2026-04-27",ob:"Tipo: Sala - Préstamo UCIP"},
    {n:"PB 980 UCI PED 2",ma:"PB 980 UCI PED",inv:"8-VMPB01",es:"Operativo",ac:true,ut:"CAMA",ud:"15",fm:"2026-04-27",ob:"Tipo: Sala - Préstamo UCIP"},
    {n:"MEKICS 14",ma:"MEKICS",inv:"8-28400",es:"En mantención",ac:true,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: Sala · Ubic. real: Cama 10 (ocupada en lista) · *Cambio sensor de flujo y membrana 03/07/2025 / Falla sensor de flujo. En espera de repuesto por batería."},
    {n:"MEKICS 15",ma:"MEKICS",inv:"8-28402",es:"Operativo",ac:true,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: Sala · *Cambio sensor de flujo y membrana 03/07/2025"},
    {n:"MEKICS 16",ma:"MEKICS",inv:"8-28722",es:"Operativo",ac:true,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: Sala · *VMI recuperado de Ovalle /  Cambio celda O2 03/02/2026"},
    {n:"MEKICS 17",ma:"MEKICS",inv:"8-27929",es:"Operativo",ac:true,ut:"BODEGA",ud:"",fm:"2026-04-27",ob:"Tipo: Sala · Pendiente rótulo."},
  ];
  const existentes = repoLeerTodos('VENTILADORES');
  const invSet = {}, nomSet = {};
  existentes.forEach(function (x) {
    const inv = String(x.NUM_INVENTARIO || '').trim();
    if (inv) invSet[inv.toLowerCase()] = true;
    nomSet[String(x.NOMBRE || '').trim().toLowerCase()] = true;
  });
  let agregados = 0, omitidos = 0;
  SEED.forEach(function (d) {
    const inv = String(d.inv || '').trim();
    const yaExiste = inv ? invSet[inv.toLowerCase()] : nomSet[String(d.n).trim().toLowerCase()];
    if (yaExiste) { omitidos++; return; }
    const id = uid('VM');
    const fecha = d.fm || hoyISO();
    repoInsertar('VENTILADORES', {
      ID_VM: id, NOMBRE: d.n, MARCA: d.ma || '', MODELO: '',
      NUM_SERIE: '', NUM_INVENTARIO: inv, ANIO_ADQ: '',
      UBIC_TIPO: d.ut, UBIC_DETALLE: d.ud || '',
      FECHA_UBICACION: fecha, ESTADO: d.es, ACTIVO: !!d.ac, OBS: d.ob || '',
      FECHA_MANT: d.fm || '', FECHA_MANT_PROX: '', TIMESTAMP: ahoraTS(),
    });
    repoInsertar('MOVIMIENTOS_VM', {
      ID_MOV: uid('MOV'), ID_VM: id, TIMESTAMP: ahoraTS(), FECHA: fecha,
      DESDE: 'IMPORTACIÓN INICIAL', HACIA: _vmUbicLabel(d.ut, d.ud || ''),
      MOTIVO: 'Carga del inventario oficial UCIA', FIRMA: 'SYS', AUTOR_EMAIL: '',
    });
    if (inv) invSet[inv.toLowerCase()] = true;
    nomSet[String(d.n).trim().toLowerCase()] = true;
    agregados++;
  });
  const msg = 'Importación UCIA: ' + agregados + ' agregados, ' + omitidos + ' ya existían.';
  console.log(msg);
  return msg;
}

/* ══ Historial de FALLAS por equipo (v4) ══
   Descripción OBLIGATORIA + foto OPCIONAL. La foto se comprime en el cliente
   (canvas) y llega en base64; se guarda en Drive (carpeta en CONFIG, creada
   al primer uso) y en la hoja va la URL. TODO-O-NADA: si Drive falla, no se
   escribe la fila. Las fotos no se comparten públicamente. */
function _fallasCarpeta() {
  const id = leerConfig('FALLAS_FOTOS_FOLDER', '');
  if (id) {
    try { return DriveApp.getFolderById(id); }
    catch (e) { /* carpeta borrada o sin acceso: se crea una nueva abajo */ }
  }
  const f = DriveApp.createFolder('RCE-KINE — Fallas de ventiladores');
  escribirConfig('FALLAS_FOTOS_FOLDER', f.getId());
  return f;
}
function registrarFallaVM(d, ctx) {
  ctx = ctx || {};
  return conLock(function () {
    try {
      const idVm = String(d.idVm || '');
      const desc = String(d.descripcion || '').trim();
      if (!idVm) return err('Falta el ventilador.', ERR.VALIDACION);
      if (!desc) return err('La descripción de la falla es obligatoria.', ERR.VALIDACION);
      const vmx = repoBuscarPorId('VENTILADORES', 'ID_VM', idVm);
      if (!vmx) return err('Ventilador no encontrado.', ERR.VALIDACION);

      // Foto: validar en el SERVIDOR (no basta el accept del input)
      let fotoUrl = '';
      if (d.fotoB64) {
        const mime = String(d.fotoMime || '');
        if (mime.indexOf('image/') !== 0) return err('El archivo debe ser una imagen.', ERR.VALIDACION);
        if (String(d.fotoB64).length > 6000000) return err('La foto es demasiado grande incluso comprimida (máx ~4 MB).', ERR.VALIDACION);
        const nombre = 'falla_' + String(vmx.NOMBRE || idVm).replace(/[^\w.-]+/g, '_') + '_' + hoyISO() + '_' + uid('F').slice(-6) + '.jpg';
        const blob = Utilities.newBlob(Utilities.base64Decode(d.fotoB64), mime, nombre);
        fotoUrl = _fallasCarpeta().createFile(blob).getUrl();   // si esto lanza, NO se escribe la fila
      }

      const fila = {
        ID_FALLA: uid('FALLA'), ID_VM: idVm, NOMBRE_VM: String(vmx.NOMBRE || ''),
        TIMESTAMP: ahoraTS(), FECHA: hoyISO(), DESCRIPCION: desc, FOTO_URL: fotoUrl,
        FIRMA: String(ctx.firma || d.firmaKine || ''), AUTOR_EMAIL: String(ctx.email || ''),
      };
      repoInsertar('FALLAS_VM', fila);
      // El equipo queda marcado con falla (estado visible en el inventario y
      // en el tag de la cama); se normaliza a mano al repararlo.
      repoActualizar('VENTILADORES', 'ID_VM', idVm, { ESTADO: 'Con falla' });
      SpreadsheetApp.flush();
      return ok({ entidad: 'FALLAS_VM', id: fila.ID_FALLA, idVm: idVm, fotoUrl: fotoUrl,
        accion: 'falla registrada: ' + String(vmx.NOMBRE || idVm) });
    } catch (e) { return err('registrarFallaVM: ' + e.message, ERR.INTERNO, e); }
  });
}
function obtenerFallasVM(idVm, limite) {
  try {
    const lim = parseInt(limite) || 30;
    const filas = repoLeerTodos('FALLAS_VM', 'ID_VM', String(idVm || ''))
      .sort(function (a, b) { return String(b.TIMESTAMP).localeCompare(String(a.TIMESTAMP)); })
      .slice(0, lim)
      .map(function (x) { return { id: x.ID_FALLA, fecha: _statISO(x.FECHA), desc: String(x.DESCRIPCION || ''),
        foto: String(x.FOTO_URL || ''), firma: String(x.FIRMA || '') }; });
    return ok({ fallas: filas, total: filas.length });
  } catch (e) { return err('obtenerFallasVM: ' + e.message, ERR.INTERNO, e); }
}

// ═══════════════════════════════════════════════════════════════════════════
//  STOCK SIN NUMERAR (ago-2026) — Aerogen Pro-X, capnógrafos.
//  Equipos que la unidad NO puede seguir uno por uno (no tienen número), así
//  que se llevan por CANTIDAD. Cada ajuste (sacar/reponer) deja su fila en
//  MOVIMIENTOS_STOCK con motivo y firma: si mañana faltan dos, el libro dice
//  por qué. No se asignan a camas (sería un dato imposible de verificar).
// ═══════════════════════════════════════════════════════════════════════════
/** Reparto por cama guardado como JSON: {"4":1,"7":2}. Tolera basura. */
function _stkAsig(fila) {
  try {
    const o = typeof fila.ASIGNACION_JSON === 'string'
      ? JSON.parse(fila.ASIGNACION_JSON || '{}') : (fila.ASIGNACION_JSON || {});
    const limpio = {};
    Object.keys(o || {}).forEach(function (k) {
      const n = parseInt(o[k], 10) || 0;
      if (n > 0) limpio[String(k)] = n;
    });
    return limpio;
  } catch (e) { return {}; }
}
function _stkEnUso(asig) {
  return Object.keys(asig).reduce(function (s, k) { return s + (parseInt(asig[k], 10) || 0); }, 0);
}

function obtenerStockEquipos() {
  try {
    const filas = repoLeerTodos('STOCK_EQUIPOS')
      .filter(function (x) { return esVerdadero(x.ACTIVO); })
      .map(function (x) {
        const asig = _stkAsig(x);
        const cant = parseInt(x.CANTIDAD, 10) || 0;
        const enUso = _stkEnUso(asig);
        return { id: String(x.ID_STOCK || ''), nombre: String(x.NOMBRE || ''),
          marca: String(x.MARCA || ''), modelo: String(x.MODELO || ''),
          categoria: String(x.CATEGORIA || ''), cantidad: cant,
          asignacion: asig, enUso: enUso, disponible: Math.max(0, cant - enUso),
          estado: String(x.ESTADO || 'Operativo'), obs: String(x.OBS || '') };
      });
    filas.sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre), 'es', { numeric: true }); });
    // Último ajuste por ítem (para mostrarlo en la tarjeta sin abrir el historial)
    const ult = {};
    repoLeerTodos('MOVIMIENTOS_STOCK').forEach(function (m) {
      const k = String(m.ID_STOCK || '');
      if (!ult[k] || String(m.TIMESTAMP) > String(ult[k].TIMESTAMP)) ult[k] = m;
    });
    filas.forEach(function (f) {
      const m = ult[f.id];
      f.ultimo = m ? { fecha: _statISO(m.FECHA), delta: parseInt(m.DELTA, 10) || 0,
        motivo: String(m.MOTIVO || ''), firma: String(m.FIRMA || '') } : null;
    });
    return ok(filas);
  } catch (e) { return err('obtenerStockEquipos: ' + e.message, ERR.INTERNO, e); }
}

/** Alta o edición de un tipo de equipo sin número (no toca la cantidad si no viene). */
function guardarStockEquipo(d, ctx) {
  return conLock(function () {
    try {
      if (!d.nombre) return err('El equipo necesita un nombre.', ERR.VALIDACION);
      const esNuevo = !d.id;
      const id = d.id || uid('STK');
      const previo = esNuevo ? null : repoBuscarPorId('STOCK_EQUIPOS', 'ID_STOCK', id);
      if (!esNuevo && !previo) return err('Equipo de stock no encontrado: ' + id, ERR.VALIDACION);
      const cant = d.cantidad !== undefined && d.cantidad !== ''
        ? Math.max(0, parseInt(d.cantidad, 10) || 0)
        : (previo ? (parseInt(previo.CANTIDAD, 10) || 0) : 0);
      const fila = {
        ID_STOCK: id, NOMBRE: d.nombre,
        MARCA: d.marca !== undefined ? d.marca : String((previo && previo.MARCA) || ''),
        MODELO: d.modelo !== undefined ? d.modelo : String((previo && previo.MODELO) || ''),
        CATEGORIA: d.categoria !== undefined ? d.categoria : String((previo && previo.CATEGORIA) || ''),
        CANTIDAD: cant,
        ESTADO: d.estado || (previo && previo.ESTADO) || 'Operativo',
        ACTIVO: d.activo !== undefined ? !!d.activo : true,
        OBS: d.obs !== undefined ? d.obs : String((previo && previo.OBS) || ''),
        TIMESTAMP: ahoraTS(),
      };
      repoUpsert('STOCK_EQUIPOS', 'ID_STOCK', id, fila);
      if (esNuevo && cant > 0) {
        repoInsertar('MOVIMIENTOS_STOCK', {
          ID_MOV: uid('MST'), ID_STOCK: id, NOMBRE: fila.NOMBRE, TIMESTAMP: ahoraTS(),
          FECHA: _statISO(d.fecha) || hoyISO(), DELTA: cant, CANTIDAD_FINAL: cant,
          MOTIVO: d.motivo || 'Carga inicial', DETALLE: d.detalle || '',
          FIRMA: (ctx && ctx.firma) || '', AUTOR_EMAIL: (ctx && ctx.email) || '',
        });
      }
      return ok({ id: id, accion: esNuevo ? 'alta' : 'editar', entidad: 'STOCK_EQUIPOS' });
    } catch (e) { return err('guardarStockEquipo: ' + e.message, ERR.INTERNO, e); }
  });
}

/** Saca (delta negativo) o repone (positivo) unidades, con motivo obligatorio. */
function ajustarStockEquipo(d, ctx) {
  return conLock(function () {
    try {
      const item = repoBuscarPorId('STOCK_EQUIPOS', 'ID_STOCK', String(d.id || ''));
      if (!item) return err('Equipo de stock no encontrado.', ERR.VALIDACION);
      const delta = parseInt(d.delta, 10) || 0;
      if (!delta) return err('Indica cuántas unidades sacar o reponer.', ERR.VALIDACION);
      if (!String(d.motivo || '').trim()) return err('El ajuste necesita un motivo.', ERR.VALIDACION);
      const antes = parseInt(item.CANTIDAD, 10) || 0;
      const final = antes + delta;
      if (final < 0) return err('No puedes sacar ' + Math.abs(delta) + ': solo hay ' + antes + '.', ERR.VALIDACION);
      // Lo que está en una cama NO se puede dar de baja sin devolverlo antes.
      const enUso = _stkEnUso(_stkAsig(item));
      if (final < enUso) {
        return err('Hay ' + enUso + ' en camas: devuélvelos antes de sacarlos del inventario (disponibles: ' + (antes - enUso) + ').', ERR.VALIDACION);
      }
      repoActualizar('STOCK_EQUIPOS', 'ID_STOCK', item.ID_STOCK, { CANTIDAD: final, TIMESTAMP: ahoraTS() });
      repoInsertar('MOVIMIENTOS_STOCK', {
        ID_MOV: uid('MST'), ID_STOCK: item.ID_STOCK, NOMBRE: String(item.NOMBRE || ''), TIMESTAMP: ahoraTS(),
        FECHA: _statISO(d.fecha) || hoyISO(), DELTA: delta, CANTIDAD_FINAL: final,
        MOTIVO: String(d.motivo), DETALLE: String(d.detalle || ''),
        FIRMA: (ctx && ctx.firma) || '', AUTOR_EMAIL: (ctx && ctx.email) || '',
      });
      return ok({ id: item.ID_STOCK, antes: antes, cantidad: final, entidad: 'STOCK_EQUIPOS' });
    } catch (e) { return err('ajustarStockEquipo: ' + e.message, ERR.INTERNO, e); }
  });
}

/**
 * Reparto por cama (ago-2026, pedido de Diego: «los que tienen stock igual
 * van a una cama definida»). Sin número no importa CUÁL de los 10 Aerogen
 * está en la cama 7, sino cuántos hay ahí: se mueven unidades entre el pool
 * disponible y cada cama. delta > 0 asigna a la cama; delta < 0 devuelve.
 */
function asignarStockACama(d, ctx) {
  return conLock(function () {
    try {
      const item = repoBuscarPorId('STOCK_EQUIPOS', 'ID_STOCK', String(d.id || ''));
      if (!item) return err('Equipo de stock no encontrado.', ERR.VALIDACION);
      const cama = String(d.idCama || '').trim();
      if (!cama) return err('Indica a qué cama.', ERR.VALIDACION);
      const delta = parseInt(d.delta, 10) || 0;
      if (!delta) return err('Indica cuántas unidades mover.', ERR.VALIDACION);

      const asig = _stkAsig(item);
      const total = parseInt(item.CANTIDAD, 10) || 0;
      const enCama = parseInt(asig[cama], 10) || 0;
      const disponible = total - _stkEnUso(asig);

      if (delta > 0 && delta > disponible) {
        return err('Solo hay ' + disponible + ' disponible(s) para asignar.', ERR.VALIDACION);
      }
      if (delta < 0 && Math.abs(delta) > enCama) {
        return err('La cama ' + cama + ' tiene ' + enCama + '.', ERR.VALIDACION);
      }
      const nuevo = enCama + delta;
      if (nuevo > 0) asig[cama] = nuevo; else delete asig[cama];

      repoActualizar('STOCK_EQUIPOS', 'ID_STOCK', item.ID_STOCK, {
        ASIGNACION_JSON: JSON.stringify(asig), TIMESTAMP: ahoraTS(),
      });
      repoInsertar('MOVIMIENTOS_STOCK', {
        ID_MOV: uid('MST'), ID_STOCK: item.ID_STOCK, NOMBRE: String(item.NOMBRE || ''), TIMESTAMP: ahoraTS(),
        FECHA: _statISO(d.fecha) || hoyISO(), DELTA: 0, CANTIDAD_FINAL: total,
        MOTIVO: delta > 0 ? 'Asignado a cama' : 'Devuelto de cama',
        DETALLE: String(d.detalle || ''),
        DESDE: delta > 0 ? 'Disponible' : ('Cama ' + cama),
        HACIA: delta > 0 ? ('Cama ' + cama) : 'Disponible',
        FIRMA: (ctx && ctx.firma) || '', AUTOR_EMAIL: (ctx && ctx.email) || '',
      });
      return ok({ id: item.ID_STOCK, cama: cama, enCama: nuevo,
        disponible: total - _stkEnUso(asig), entidad: 'STOCK_EQUIPOS' });
    } catch (e) { return err('asignarStockACama: ' + e.message, ERR.INTERNO, e); }
  });
}

/** Historial de ajustes de un tipo de equipo (lo más reciente primero). */
function obtenerMovimientosStock(idStock, limite) {
  try {
    const lim = Math.min(parseInt(limite, 10) || 20, 100);
    const filas = repoLeerTodos('MOVIMIENTOS_STOCK', 'ID_STOCK', String(idStock || ''))
      .sort(function (a, b) { return String(b.TIMESTAMP).localeCompare(String(a.TIMESTAMP)); })
      .slice(0, lim)
      .map(function (x) { return { fecha: _statISO(x.FECHA), delta: parseInt(x.DELTA, 10) || 0,
        final: parseInt(x.CANTIDAD_FINAL, 10) || 0, motivo: String(x.MOTIVO || ''),
        detalle: String(x.DETALLE || ''), firma: String(x.FIRMA || ''),
        desde: String(x.DESDE || ''), hacia: String(x.HACIA || '') }; });
    return ok({ movs: filas, total: filas.length });
  } catch (e) { return err('obtenerMovimientosStock: ' + e.message, ERR.INTERNO, e); }
}

/* ═══════════════════════════════════════════════════════════════════════════
   LISTA DE VENTILADORES POR CAMA (sep-2026, feedback de los colegas vía Diego:
   «el revisar en el móvil los ventiladores se hace engorroso»). Es la hoja de
   papel «Entrega de turno Kinesiología» llevada a la app: una fila por cama,
   VM en uso · equipo · Trachcare · HEPA · HME · observaciones · check.

   Decisiones de Diego (14-sep-2026):
   · A + modo ronda; el tablero de arrastre queda como segunda vista.
   · «Las dos puertas escriben» las fechas de filtro (evolución y esta lista),
     y manda la ÚLTIMA EDICIÓN — no la fecha mayor. La procedencia queda en
     CAMAS_ESTADO.DISP_EDIT_JSON; la regla del guardado vive en svc_evoluciones
     (_dispAplicarUltimaEdicion).
   · El check es por cama y se reinicia cada turno: hoja CHECK_EQUIPOS, de
     solo agregar (marcar = fila 'ok', desmarcar = fila 'anulado').
   · La bodega se desglosa por NOMBRE (lo numerado) y por CANTIDAD (el stock
     sin número: Aerogen, capnógrafos), agrupada VM · VNI · CNAF · APOYO.
   · Una cama puede tener equipo SIN USO, o no tener equipo. Son tres estados.

   Sin nombres ni RUT: la lista habla de camas y equipos, no de personas.
   ═══════════════════════════════════════════════════════════════════════════ */

/** Clave del cliente ↔ catálogo de svc_eventos (allá el Trach Care es 'sonda'). */
const _EQ_FILTROS = [
  { k: 'tc',   ke: 'sonda', campo: 'DISP_TC_FECHA',   nombre: 'Trachcare' },
  { k: 'hepa', ke: 'hepa',  campo: 'DISP_HEPA_FECHA', nombre: 'HEPA' },
  { k: 'hme',  ke: 'hme',   campo: 'DISP_HME_FECHA',  nombre: 'HME' },
];

/** El turno de AHORA según el reloj del servidor y los cortes de CONFIG. El
 *  check se ata a este turno, no al que el cliente tenga elegido en gDate. */
function _eqTurnoAhora() { return turnoLogicoServidor(hoyISO(), _horaAhora()); }

function _eqDispEdit(cama) {
  try { const j = JSON.parse(String((cama && cama.DISP_EDIT_JSON) || '') || '{}'); return (j && typeof j === 'object') ? j : {}; }
  catch (e) { return {}; }
}

/** Estado vigente del check por cama en un turno: la ÚLTIMA fila manda. */
function _eqChecksDelTurno(turnoKey) {
  const ult = {};
  repoLeerTodos('CHECK_EQUIPOS', 'TURNO_KEY', String(turnoKey)).forEach(function (r) {
    const k = String(r.ID_CAMA);
    if (!ult[k] || String(r.TIMESTAMP) > String(ult[k].TIMESTAMP)) ult[k] = r;
  });
  const out = {};
  Object.keys(ult).forEach(function (k) {
    if (String(ult[k].ESTADO) === 'ok') out[k] = { hora: String(ult[k].HORA || ''), firma: String(ult[k].FIRMA || '') };
  });
  return out;
}

function _eqResumen(x) {
  return {
    id: String(x.ID_VM || ''), nombre: String(x.NOMBRE || ''), marca: String(x.MARCA || ''),
    modelo: String(x.MODELO || ''), serie: String(x.NUM_SERIE || ''), categoria: _vmCategoria(x),
    estado: String(x.ESTADO || 'Operativo'), enUso: esVerdadero(x.EN_USO), obs: String(x.OBS || ''),
    ubicTipo: String(x.UBIC_TIPO || ''), ubicDetalle: String(x.UBIC_DETALLE || ''),
    fechaUbicacion: _statISO(x.FECHA_UBICACION), fechaMantProx: _statISO(x.FECHA_MANT_PROX),
  };
}

/**
 * La lista completa, en UN viaje: las N camas con su equipo, su estado de uso,
 * sus filtros con vencimiento (misma regla que la hoja diaria y «Cambios de
 * esta noche»: estadoDispositivos), el check de ESTE turno, y abajo la bodega
 * desglosada, pasillo, equipos médicos y préstamos. `flota` trae los VM
 * invasivos con su ubicación, para el selector por marca.
 */
function obtenerGrillaEquipos() {
  try {
    const n = parseInt(leerConfig('NUM_CAMAS', '18'), 10) || 18;
    const t = _eqTurnoAhora();
    const checks = _eqChecksDelTurno(t.turnoKey);
    const porId = {};
    repoLeerTodos('CAMAS_ESTADO').forEach(function (c) { porId[String(c.ID_CAMA)] = c; });
    const vents = repoLeerTodos('VENTILADORES').filter(function (x) { return esVerdadero(x.ACTIVO); });
    const enCama = {}, otrosCama = {};
    vents.forEach(function (x) {
      if (x.UBIC_TIPO !== 'CAMA' || !x.UBIC_DETALLE) return;
      const id = String(x.UBIC_DETALLE);
      if (_vmEsDeCama(_vmCategoria(x))) enCama[id] = x;
      else (otrosCama[id] = otrosCama[id] || []).push(x);
    });
    if (typeof _ventPorCamaMemo !== 'undefined') _ventPorCamaMemo = null;   // el HEPA fijo mira el equipo de la cama
    const camas = [];
    let revisadas = 0;
    for (let i = 1; i <= n; i++) {
      const id = String(i);
      const c = porId[id] || { ID_CAMA: id };
      const ocupada = esVerdadero(c.OCUPADA);
      const enVM = ocupada && String(c.SOPORTE) === 'VM';
      const vm = enCama[id] ? _eqResumen(enCama[id]) : null;
      const edit = _eqDispEdit(c);
      const est = ocupada ? estadoDispositivos(c, t.fecha) : [];
      const filtros = _EQ_FILTROS.map(function (f) {
        const e = est.filter(function (x) { return x.k === f.ke; })[0] || {};
        return { k: f.k, nombre: f.nombre, fecha: _statISO(c[f.campo]), aplica: !!e.aplica, fija: !!e.fija,
                 vence: !!e.vence, estaNoche: !!e.cambiaEstaNoche, fechaCambio: e.fechaCambio || '',
                 edit: edit[f.k] || null };
      });
      // Tres estados del equipo (Diego: «puede tener VM sin uso o que no exista
      // VM en esa sala») y los cruces que conviene avisar sin bloquear nada.
      let alerta = '';
      if (enVM && !vm) alerta = 'sin_equipo';            // paciente en VM y ninguna máquina asignada
      else if (vm && vm.enUso && !enVM) alerta = 'uso_sin_vm';   // marcado en uso, pero la cama no está en VM
      else if (enVM && vm && !vm.enUso) alerta = 'vm_sin_uso';   // paciente en VM y el equipo dice «sin uso»
      const chk = checks[id] || null;
      if (chk) revisadas++;
      camas.push({ cama: id, ocupada: ocupada, enVM: enVM, viaAerea: String(c.VIA_AEREA || ''),
                   vm: vm, otros: (otrosCama[id] || []).map(_eqResumen), filtros: filtros,
                   check: chk, alerta: alerta });
    }
    // Bodega desglosada por categoría, con NOMBRE (Diego: «no solo cuántos sino cuáles»)
    const bodega = { VM: [], VNI: [], CNAF: [], APOYO: [], stock: [] };
    const pasillo = [], equipos = [], prestamo = [];
    vents.forEach(function (x) {
      const r = _eqResumen(x);
      if (x.UBIC_TIPO === 'CAMA') return;
      if (x.UBIC_TIPO === 'PASILLO') pasillo.push(r);
      else if (x.UBIC_TIPO === 'EQUIPOS') equipos.push(r);
      else if (x.UBIC_TIPO === 'PRESTAMO') prestamo.push(r);
      else (bodega[r.categoria] || bodega.APOYO).push(r);
    });
    const ordNom = function (a, b) { return String(a.nombre).localeCompare(String(b.nombre), 'es', { numeric: true }); };
    ['VM', 'VNI', 'CNAF', 'APOYO'].forEach(function (k) { bodega[k].sort(ordNom); });
    pasillo.sort(ordNom); equipos.sort(ordNom); prestamo.sort(ordNom);
    // Lo sin número va por cantidad: nadie distingue un Aerogen de otro.
    // 🪤 NO se usa obtenerStockEquipos: esa función lee además MOVIMIENTOS_STOCK
    // ENTERA para calcular el «último ajuste» de cada tipo, dato que esta lista
    // no muestra. Era una hoja completa leída en cada carga de la grilla para
    // nada (sep-2026, cazado midiendo por qué la pestaña iba lenta).
    try {
      bodega.stock = repoLeerTodos('STOCK_EQUIPOS')
        .filter(function (x) { return esVerdadero(x.ACTIVO) && !/baja/i.test(String(x.ESTADO || '')); })
        .map(function (x) {
          const asig = _stkAsig(x), cant = parseInt(x.CANTIDAD, 10) || 0, enUso = _stkEnUso(asig);
          return { id: String(x.ID_STOCK || ''), nombre: String(x.NOMBRE || ''), categoria: String(x.CATEGORIA || ''),
                   cantidad: cant, enUso: enUso, disponible: Math.max(0, cant - enUso), asignacion: asig };
        })
        .sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre), 'es', { numeric: true }); });
    } catch (e) { bodega.stock = []; }
    // Flota de VM invasivos para el selector por marca (verde = libre, gris = en otra cama)
    const flota = vents.filter(function (x) { return _vmEsDeCama(_vmCategoria(x)); }).map(_eqResumen)
      .sort(function (a, b) { return (a.marca || '').localeCompare(b.marca || '', 'es') || ordNom(a, b); });
    return ok({ fecha: t.fecha, turno: t.turno, turnoKey: t.turnoKey, hora: _horaAhora(), numCamas: n,
                camas: camas, revisadas: revisadas, bodega: bodega, pasillo: pasillo, equipos: equipos,
                prestamo: prestamo, flota: flota });
  } catch (e) { return err('obtenerGrillaEquipos: ' + e.message, ERR.INTERNO, e); }
}

/** Interruptor «VM en uso». Solo un equipo que está EN una cama puede estar en uso. */
function equipoEnUso(d, ctx) {
  return conLock(function () {
    try {
      const vmx = repoBuscarPorId('VENTILADORES', 'ID_VM', String(d.idVm || ''));
      if (!vmx) return err('Ventilador no encontrado.', ERR.VALIDACION);
      if (!esVerdadero(vmx.ACTIVO)) return err('El ventilador está dado de baja.', ERR.VALIDACION);
      const on = esVerdadero(d.enUso);
      if (on && vmx.UBIC_TIPO !== 'CAMA') return err('Para marcarlo en uso primero asígnalo a una cama.', ERR.VALIDACION);
      repoActualizar('VENTILADORES', 'ID_VM', vmx.ID_VM, { EN_USO: on, TIMESTAMP: ahoraTS() });
      return ok({ id: vmx.ID_VM, entidad: 'VENTILADORES', enUso: on,
                  accion: (on ? 'en uso' : 'sin uso') + ': ' + String(vmx.NOMBRE || vmx.ID_VM) });
    } catch (e) { return err('equipoEnUso: ' + e.message, ERR.INTERNO, e); }
  });
}

/**
 * Fecha de un filtro escrita desde la lista. Es el MISMO dato que escribe la
 * evolución (CAMAS_ESTADO.DISP_*_FECHA): una puerta, no una copia. Deja el
 * sello de procedencia en DISP_EDIT_JSON para que el guardado del turno sepa
 * que esto se editó después de que el colega abrió su panel.
 */
function equipoFiltroFecha(d, ctx) {
  ctx = ctx || {};
  return conLock(function () {
    try {
      const f = _EQ_FILTROS.filter(function (x) { return x.k === String(d.k || ''); })[0];
      if (!f) return err('Filtro desconocido.', ERR.VALIDACION);
      const idCama = String(d.idCama || '');
      const cama = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', idCama);
      if (!cama) return err('Cama no encontrada.', ERR.VALIDACION);
      if (!esVerdadero(cama.OCUPADA)) return err('La cama ' + idCama + ' no tiene paciente: los filtros se registran con el episodio.', ERR.VALIDACION);
      const fecha = String(d.fecha || '').slice(0, 10);
      if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return err('Fecha inválida.', ERR.VALIDACION);
      const edit = _eqDispEdit(cama);
      // Procedencia: 'grilla' (lista del RCE) o 'kaptus' (la ronda o un cambio anotado en el celular).
      edit[f.k] = { ts: ahoraTS(), f: String(ctx.firma || ''), o: String(d.origen || 'grilla') };
      const upd = { DISP_EDIT_JSON: JSON.stringify(edit) };
      upd[f.campo] = fecha;
      repoActualizar('CAMAS_ESTADO', 'ID_CAMA', idCama, upd);
      return ok({ idCama: idCama, entidad: 'CAMAS_ESTADO', k: f.k, fecha: fecha, edit: edit[f.k],
                  accion: f.nombre + ' cama ' + idCama + ': ' + (fecha || 'sin fecha') });
    } catch (e) { return err('equipoFiltroFecha: ' + e.message, ERR.INTERNO, e); }
  });
}

/**
 * Check de la cama en el turno de AHORA. De solo agregar: marcar inserta una
 * fila 'ok', desmarcar inserta una fila 'anulado'. Nada se pisa; el estado
 * vigente es la última fila. Se admite en camas vacías: confirmar «aquí no hay
 * VM» también es revisar.
 */
function equipoCheck(d, ctx) {
  ctx = ctx || {};
  return conLock(function () {
    try {
      const idCama = String(d.idCama || '');
      if (!idCama) return err('Falta la cama.', ERR.VALIDACION);
      const n = parseInt(leerConfig('NUM_CAMAS', '18'), 10) || 18;
      const num = parseInt(idCama, 10);
      if (!(num >= 1 && num <= n)) return err('Cama fuera de rango.', ERR.VALIDACION);
      const marcar = (d.marcar === undefined || d.marcar === null) ? true : esVerdadero(d.marcar);
      const t = _eqTurnoAhora();
      const hora = _horaAhora();
      let detalle = '';
      try { detalle = JSON.stringify(d.detalle || {}); } catch (e) { detalle = '{}'; }
      const fila = {
        ID_CHECK: uid('CHK'), TURNO_KEY: t.turnoKey, FECHA: t.fecha, TURNO: t.turno,
        ID_CAMA: idCama, HORA: hora, FIRMA: String(ctx.firma || ''), AUTOR_EMAIL: String(ctx.email || ''),
        ESTADO: marcar ? 'ok' : 'anulado', DETALLE_JSON: detalle, TIMESTAMP: ahoraTS(),
      };
      repoInsertar('CHECK_EQUIPOS', fila);
      return ok({ idCama: idCama, entidad: 'CHECK_EQUIPOS', id: fila.ID_CHECK, turnoKey: t.turnoKey,
                  check: marcar ? { hora: hora, firma: fila.FIRMA } : null,
                  accion: (marcar ? 'revisada' : 'check anulado') + ' cama ' + idCama });
    } catch (e) { return err('equipoCheck: ' + e.message, ERR.INTERNO, e); }
  });
}

/** Movimientos y fallas de un equipo en UNA sola línea de tiempo (lo más reciente primero). */
function obtenerHistorialEquipo(idVm, limite) {
  try {
    const id = String(idVm || '');
    if (!id) return err('Falta el equipo.', ERR.VALIDACION);
    const lim = parseInt(limite, 10) || 40;
    const items = repoLeerTodos('MOVIMIENTOS_VM', 'ID_VM', id).map(function (m) {
      return { tipo: 'mov', ts: String(m.TIMESTAMP || ''), fecha: _statISO(m.FECHA),
               desde: String(m.DESDE || ''), hacia: String(m.HACIA || ''), motivo: String(m.MOTIVO || ''),
               firma: String(m.FIRMA || '') };
    }).concat(repoLeerTodos('FALLAS_VM', 'ID_VM', id).map(function (f) {
      return { tipo: 'falla', ts: String(f.TIMESTAMP || ''), fecha: _statISO(f.FECHA),
               desc: String(f.DESCRIPCION || ''), foto: String(f.FOTO_URL || ''), firma: String(f.FIRMA || '') };
    }));
    items.sort(function (a, b) { return String(b.ts).localeCompare(String(a.ts)); });
    return ok({ idVm: id, items: items.slice(0, lim), total: items.length });
  } catch (e) { return err('obtenerHistorialEquipo: ' + e.message, ERR.INTERNO, e); }
}


// ════════════════════════════════════════════════════════════════════
// ── svc_evaluaciones.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_evaluaciones.gs — La SERIE FECHADA del episodio y las escalas pre-UCI
 * escritas directo al episodio (rama episodio/turno, 11-sep-2026).
 *
 * POR QUÉ EXISTE. Diego, 10-sep: «al día siguiente otro colega quiere aplicar
 * una ECF pero no sabe dónde, por lo tanto no la aplica y se pierde el dato».
 * Y el 11-sep: «ocupamos el valor del colega pero debemos saber quién firmó».
 * Hasta aquí el episodio arrastraba ULT_MRC + ULT_MRC_FECHA y NINGUNA firma;
 * la serie completa estaba desparramada en filas de turno.
 *
 * DOS COSAS DISTINTAS, a propósito (corrección clínica de Diego, 11-sep):
 *  · ECF, Barthel y Charlson son DATO ÚNICO del episodio (estado pre-UCI).
 *    «Es la que es; si hay corrección se corrige el mismo dato.» → van a
 *    CAMAS_ESTADO tal cual, sin historial: `episodioEscala`.
 *  · MRC, FSS, CPAx, Pimáx… se REPITEN. → hoja EVALUACIONES, una fila por
 *    medición, con fecha y firma; corregir agrega y anula, nunca borra:
 *    `evalRegistrar`.
 *
 * 🔑 La firma es PROCEDENCIA, no propiedad: cualquiera cita el valor para sus
 * fines; la firma solo dice de dónde salió. Y separa dos firmas que antes se
 * colapsaban: quién MIDIÓ y quién EVOLUCIONA hoy citándolo.
 *
 * 🪤 Sin login (AUTH_DEV_MODE) la firma es la DECLARADA en el formulario, no
 * una identidad verificada. Vale lo que vale una firma en el papel de la
 * unidad. Lo resolvería el login real del PRD de la PWA.
 */

// Escalas que llevan historial (serie) y su columna espejo en CAMAS_ESTADO.
const EVAL_SERIE = {
  MRC:       { ult: 'ULT_MRC',    fecha: 'ULT_MRC_FECHA', firma: 'ULT_MRC_FIRMA', col: 'EVAL_T_MRC',    max: 60 },
  FSS:       { ult: 'ULT_FSS',    fecha: 'ULT_FSS_FECHA', firma: 'ULT_FSS_FIRMA', col: 'EVAL_T_FSS',    max: 35 },
  PIM:       { ult: 'ULT_PIM',    fecha: 'ULT_PIM_FECHA', firma: 'ULT_PIM_FIRMA', col: 'EVAL_T_PIM' },
  DINAMO:    { ult: 'ULT_DINAMO', col: 'EVAL_T_DINAMO' },
  CPAX:      { col: 'CPAX_TOTAL', max: 50 },
  PEM:       { col: 'EVAL_T_PEM' },
  FEM:       { col: 'EVAL_T_FEM' },
  ECO:       { col: 'EVAL_T_GROSOR' },
  DEGLUCION: { col: 'EVAL_DEGLUCION' },
  CULTIVO:   {},   // sin espejo en la cama: el «último cultivo» lo sigue leyendo la entrega desde las evoluciones
};
// Dato único del episodio: se corrige encima.
const EPISODIO_ESCALAS = { ECF: 'ECF', BARTHEL: 'BARTHEL', CHARLSON: 'CHARLSON' };

// ── 📅 NINGÚN DATO CLÍNICO FUERA DE LA HOSPITALIZACIÓN (Manuel, 14-dic-2026) ──────────────────────────────
// La Pimáx de cinco camas era del paciente ANTERIOR. Una sola regla de rango para todos: tarjeta, evolución,
// celular, espejo de la cama y Coordinación. Los turnos se comparan como clave «fecha|1» (Dia) / «fecha|2» (Noche).
// Guardia: build/checks/rango_hospitalizacion.js

function _claveTurnoRango_(fecha, turno) { return fecha + '|' + (String(turno) === 'Noche' ? '2' : '1'); }

/**
 * Rango de un episodio (fila de CAMAS_ESTADO o de ARCHIVO_PACIENTES): { desde, hasta } como claves de turno.
 * Piso = el TURNO en que ingresó (02:00 del 5 → Noche del 4). Con solo la fecha, también vale la Noche del día
 * anterior. Si la hora guardada es de OTRO día que la fecha de ingreso (hora puesta sola al guardar), manda lo
 * más temprano. Techo = egreso, o el día de hoy si sigue hospitalizado. Sin fecha de ingreso no hay piso: no se inventa.
 * Un ingreso FUTURO ya guardado no sirve de piso (14-dic-2026), y el turno de la evolución de INGRESO también lo fija.
 */
function _rangoHospitalizacion_(ep) {
  ep = ep || {};
  const esF = function (f) { return /^\d{4}-\d{2}-\d{2}$/.test(f); };
  const iso = function (x) { const f = _statISO(x); return esF(f) ? f : ''; };
  let fIng = iso(ep.FECHA_INGRESO);
  let ts = String(ep.TS_INGRESO || '').slice(0, 16).replace('T', ' ');
  if (fIng > hoyISO()) fIng = '';
  if (ts > hoyISO() + ' ' + _horaAhora()) ts = '';
  const pisos = [];
  if (/^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/.test(ts)) {
    const t = turnoLogicoServidor(ts.slice(0, 10), ts.slice(11, 16));
    pisos.push(_claveTurnoRango_(t.fecha, t.turno));
  }
  if (fIng && (!pisos.length || ts.slice(0, 10) !== fIng)) {
    const ayer = new Date(fIng + 'T12:00:00Z'); ayer.setUTCDate(ayer.getUTCDate() - 1);
    pisos.push(_claveTurnoRango_(ayer.toISOString().slice(0, 10), 'Noche'));
  }
  const tIng = /^(\d{4}-\d{2}-\d{2})-(Dia|Noche)$/.exec(_marcaTurnoIngreso_(ep));
  if (tIng && pisos.length) pisos.push(_claveTurnoRango_(tIng[1], tIng[2]));
  return { desde: pisos.sort()[0] || '', hasta: _claveTurnoRango_(iso(ep.FECHA_EGRESO) || hoyISO(), 'Noche') };
}

/** Turno de la evolución de ingreso, si quedó marcado en la cama por ser anterior a la hora escrita. '' si no. */
function _marcaTurnoIngreso_(ep) {
  if (String((ep && ep.CORRECCIONES_JSON) || '').indexOf('TURNO_INGRESO') === -1) return '';
  const m = coordCorrecciones(ep).filter(function (x) { return x && x.c === 'TURNO_INGRESO'; }).pop();
  return m ? String(m.n || '') : '';
}

/**
 * La evolución de INGRESO del turno Día escrita a las 21:15 con la hora sugerida: el ingreso queda en el turno
 * siguiente y lo medido se rechazaba. La hora declarada no se toca: el turno queda como marca en CORRECCIONES_JSON y
 * baja el piso. Solo el turno INMEDIATAMENTE anterior, y nunca contra una fecha puesta por Coordinación.
 */
function _fijarTurnoIngreso_(cama, fecha, turno, firma) {
  const ts = String(cama.TS_INGRESO || '').slice(0, 16), ini = _tsInicioTurno(fecha, turno);
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(ts) || !ini) return;
  const marcas = coordCorrecciones(cama);
  if (marcas.some(function (x) { return x && x.c === 'FECHA_INGRESO' && x.f !== 'CELULAR'; })) return;
  const t = turnoLogicoServidor(ts.slice(0, 10), ts.slice(11));
  const dif = _horasEntreTS(ini, _tsInicioTurno(t.fecha, t.turno)), clave = fecha + '-' + turno;
  if (dif === '' || dif <= 0 || dif > 14 || _marcaTurnoIngreso_(cama) === clave) return;
  cama.CORRECCIONES_JSON = JSON.stringify(marcas.filter(function (x) { return x && x.c !== 'TURNO_INGRESO'; })
    .concat([{ c: 'TURNO_INGRESO', a: '', n: clave, f: String(firma || ''), ts: _tsAhora() }]));
  cama._marcaIngreso = true;   // la escribe el sync único del final
}

/**
 * El momento de ingreso nunca queda en el futuro. Hasta una hora adelante es redondeo o un reloj corrido y vale «ahora».
 * Solo se pasa al día anterior el caso evidente: de madrugada (antes de que termine la Noche) se escribió una hora de
 * la tarde o la noche, con la fecha de hoy. Cualquier otra hora futura vuelve igual, y quien llama la rechaza
 * (_msgIngresoFuturo_): no se adivina la fecha de ingreso.
 */
function _tsIngresoNoFuturo_(ts) {
  const t = String(ts || '').slice(0, 16), ahora = _tsAhora();
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(t) || t <= ahora) return ts;
  if (_horasEntreTS(ahora, t) <= 1) return ahora;
  const esMadrugada = ahora.slice(11) < _tsInicioTurno(hoyISO(), 'Dia').slice(11);
  return esMadrugada && t.slice(0, 10) === hoyISO() && t.slice(11) >= '12:00' ? _tsDesdeHora(t.slice(11)) : ts;
}

function _msgIngresoFuturo_(ts) {
  const t = String(ts || '');
  return 'La hora de ingreso (' + t.slice(8, 10) + '/' + t.slice(5, 7) + ' a las ' + t.slice(11, 16) + ') queda en el futuro. No se guardó nada. ' +
    'Corrige la fecha o la hora de ingreso; si la fecha está bloqueada, la cambia Coordinación.';
}

/** '' si ese turno está dentro de la hospitalización; 'ANTES' o 'DESPUES' si no. Sin turno se juzga solo el día. */
function _fueraDeHospitalizacion_(ep, fecha, turno) {
  const f = _statISO(fecha);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return '';
  const r = _rangoHospitalizacion_(ep);
  if (r.desde && _claveTurnoRango_(f, turno || 'Noche') < r.desde) return 'ANTES';
  return _claveTurnoRango_(f, turno || 'Dia') > r.hasta ? 'DESPUES' : '';
}

/** El mensaje del rechazo, con las dos fechas a la vista. */
function _msgFueraDeRango_(motivo, ep, fecha, turno, que) {
  const dm = function (x) { const s = String(x || ''); return s.slice(8, 10) + '/' + s.slice(5, 7); };
  const deTurno = ' del turno ' + (String(turno) === 'Noche' ? 'Noche' : 'Día') + ' del ' + dm(_statISO(fecha));
  if (motivo === 'DESPUES') {
    return que + deTurno + ': es posterior ' + (ep.FECHA_EGRESO ? 'al egreso (' + dm(_statISO(ep.FECHA_EGRESO)) + ')' : 'al día de hoy') +
      '. No se guardó nada. Revisa la fecha del turno.';
  }
  const ts = String(ep.TS_INGRESO || '').slice(0, 16);
  const ing = ts.length === 16 ? dm(ts) + ' a las ' + ts.slice(11) : dm(_statISO(ep.FECHA_INGRESO));
  return que + deTurno + ': es anterior al ingreso de este paciente (' + ing + '). No se guardó nada. ' +
    'Revisa la fecha del turno o la hora de ingreso; si la medición es del paciente anterior, no va en esta ficha.';
}

/** Columnas del espejo de la cama que llevan fecha: { fecha: columna que la dice, cols: lo que cae con ella }. */
function _espejosConFecha_() {
  const out = [{ fecha: 'TS_DATOS_VA', momento: true, cols: ['TS_DATOS_VA'] }];
  Object.keys(EVAL_SERIE).forEach(function (k) {
    const d = EVAL_SERIE[k];
    if (d.ult && d.fecha) out.push({ fecha: d.fecha, cols: [d.ult, d.fecha, d.firma] });
  });
  return out;
}

/** Columnas del espejo de una cama OCUPADA con algo fuera de la hospitalización (restos del paciente anterior). */
function _espejoFueraDeRango_(c) {
  if (!c || !esVerdadero(c.OCUPADA)) return [];
  let malas = [];
  _espejosConFecha_().forEach(function (e) {
    let f = String(c[e.fecha] == null ? '' : c[e.fecha]), t = '';
    if (!f) return;
    if (e.momento) {
      if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(f)) return;
      const tl = turnoLogicoServidor(f.slice(0, 10), f.slice(11, 16)); f = tl.fecha; t = tl.turno;
    } else f = c[e.fecha];
    if (_fueraDeHospitalizacion_(c, f, t)) malas = malas.concat(e.cols.filter(function (k) { return c[k] !== '' && c[k] != null; }));
  });
  // Sin fecha (cooperación, PS): solo los escribe una evolución. Si esta hospitalización no tiene ninguna, son ajenos.
  const tk = /^(\d{4}-\d{2}-\d{2})-(\w+)$/.exec(String(c.ULTIMO_TURNO_KEY || ''));
  if (!tk || _fueraDeHospitalizacion_(c, tk[1], tk[2])) {
    malas = malas.concat(['ULT_COOP', 'ULT_PS'].filter(function (k) { return _hayDato_(c[k]); }));
  }
  return malas;
}

function _hayDato_(x) { return x !== '' && x != null; }

/** Función (cama) → ¿tiene una dinamometría PROPIA vigente y en rango? Lee una vez para todas las camas, y solo si se pregunta. */
function _dinamoPropio_() {
  let ev = null, cel = null;
  const mia = function (c, f) { return String(f.PATIENT_ID || '') === String(c.PATIENT_ID || '') && !_fueraDeHospitalizacion_(c, f.FECHA, f.TURNO); };
  const lee = function (hoja, col, val) { try { return repoLeerTodos(hoja, col, val); } catch (e) { return []; } };
  return function (c) {
    if (!ev) ev = lee('EVALUACIONES', 'ESCALA', 'DINAMO').filter(function (f) { return !esVerdadero(f.ANULADA); });
    if (ev.some(function (f) { return mia(c, f); })) return true;
    if (!cel) cel = lee('KAPTUS_EVENTOS', 'CODIGO', 'EVALUACION').filter(function (f) { return String(f.ESTADO || '') !== 'anulado' && _evalDeEvento_(f).escala === 'DINAMO'; });
    return cel.some(function (f) { return mia(c, f); });
  };
}

/** Escala y valor de un evento EVALUACION del celular. */
function _evalDeEvento_(f) {
  let d = {}; try { d = JSON.parse(String(f.DATOS_JSON || '') || '{}') || {}; } catch (e) { d = {}; }
  return { escala: _evalEscala(d.escala), total: String(d.total == null ? '' : d.total).trim() };
}

/** Las camas para MOSTRAR: lo de _espejoVigente_ más la dinamometría sin registro propio (una lectura para todas). */
function _espejosVigentes_(camas) {
  const propio = _dinamoPropio_();
  return camas.map(function (c) {
    c = _espejoVigente_(c);
    if (c && esVerdadero(c.OCUPADA) && c.PATIENT_ID && _hayDato_(c.ULT_DINAMO) && !propio(c)) c = Object.assign({}, c, { ULT_DINAMO: '' });
    return c;
  });
}

/** Espejos SIN fecha que ningún registro propio del episodio respalda. `evos()` da evoluciones (pueden ser de varias camas). */
function _espejoSinRespaldo_(c, evos, propio, cols) {
  if (!c || !c.PATIENT_ID) return [];
  const en = { ULT_DINAMO: 'EVAL_T_DINAMO', ULT_COOP: 'SED_COOPERACION', ULT_PS: 'VENT_PS' };
  return (cols || Object.keys(en)).filter(function (k) {
    if (!_hayDato_(c[k]) || (k === 'ULT_DINAMO' && propio(c))) return false;
    return !evos().some(function (e) {
      return String(e.PATIENT_ID || '') === String(c.PATIENT_ID) && _hayDato_(e[en[k]]) && !_fueraDeHospitalizacion_(c, e.FECHA, e.TURNO);
    });
  });
}

/**
 * El espejo rehecho desde lo PROPIO vigente y en rango (EVALUACIONES y celular; con `evos`, también cooperación y PS).
 * Se usa al corregir el ingreso, para que un dato propio que había quedado afuera vuelva. Solo trae lo que encontró.
 */
function _espejoRecalculado_(c, evos) {
  const pid = String((c && c.PATIENT_ID) || ''), out = {};
  if (!pid) return out;
  const vig = _espejoVigente_(Object.assign({}, c, { OCUPADA: true }));
  let filas = evalDelEpisodio(pid).map(function (e) {
    return { escala: e.ESCALA, TOTAL: e.TOTAL, FECHA: _statISO(e.FECHA), TURNO: e.TURNO, FIRMA: e.FIRMA, t: String(e.TIMESTAMP) };
  });
  try {
    repoLeerTodos('KAPTUS_EVENTOS', 'PATIENT_ID', pid).forEach(function (f) {
      if (String(f.CODIGO) !== 'EVALUACION' || String(f.ESTADO || '') === 'anulado') return;
      const d = _evalDeEvento_(f), def = EVAL_SERIE[d.escala], n = parseFloat(d.total.replace(',', '.'));
      if (!def || !def.ult || !def.fecha || isNaN(n) || n < 0 || (def.max != null && n > def.max)) return;
      filas.push({ escala: d.escala, TOTAL: d.total, FECHA: _statISO(f.FECHA), TURNO: f.TURNO, FIRMA: f.FIRMA, t: String(f.HORA) });
    });
  } catch (e) { /* sin hoja del celular */ }
  const orden = function (f) { return _claveTurnoRango_(f.FECHA, f.TURNO) + '|' + (f.t || ''); };
  const enRango = function (f) { return !_fueraDeHospitalizacion_(c, f.FECHA, f.TURNO); };
  filas = filas.filter(enRango).sort(function (a, b) { return orden(a).localeCompare(orden(b)); });
  Object.keys(EVAL_SERIE).forEach(function (k) {
    const def = EVAL_SERIE[k], u = def.ult && filas.filter(function (f) { return f.escala === k; }).pop();
    if (!u || (def.fecha && String(_statISO(vig[def.fecha]) || '') > u.FECHA)) return;
    out[def.ult] = u.TOTAL;
    if (def.fecha) out[def.fecha] = u.FECHA;
    if (def.firma) out[def.firma] = u.FIRMA || '';
  });
  if (evos) {
    const propias = evos().filter(enRango).sort(function (a, b) { return orden({ FECHA: _statISO(a.FECHA), TURNO: a.TURNO }).localeCompare(orden({ FECHA: _statISO(b.FECHA), TURNO: b.TURNO })); });
    [['ULT_COOP', 'SED_COOPERACION'], ['ULT_PS', 'VENT_PS']].forEach(function (p) {
      const e = propias.filter(function (x) { return _hayDato_(x[p[1]]); }).pop();
      if (e) out[p[0]] = e[p[1]];
    });
  }
  return out;
}

/** La cama con su espejo fuera de rango VACÍO (copia en memoria; leer no escribe). Todo el que use ULT_* pasa por aquí. */
function _espejoVigente_(c) {
  const malas = _espejoFueraDeRango_(c);
  if (!malas.length) return c;
  const limpia = Object.assign({}, c);
  malas.forEach(function (k) { limpia[k] = ''; });
  return limpia;
}

/** Qué mide este formulario (nombres de escala). El resultado de cultivo heredado no cuenta; la toma sí. */
function _evalQueMide_(evo) {
  const out = Object.keys(EVAL_SERIE).filter(function (k) {
    const col = EVAL_SERIE[k].col;
    return col && evo[col] !== '' && evo[col] != null;
  });
  if (esVerdadero(evo.MUE_REALIZADAS)) out.push('CULTIVO');
  return out.map(_evalNombre);
}

/** Cuántas mediciones propias (PC y celular) quedan fuera de la hospitalización con estas fechas. No escribe. */
function _evalFueraDelEpisodio_(pid, ep) {
  if (!pid) return 0;
  let filas = evalDelEpisodio(pid);
  try {
    filas = filas.concat(repoLeerTodos('KAPTUS_EVENTOS', 'PATIENT_ID', String(pid)).filter(function (f) {
      return String(f.CODIGO) === 'EVALUACION' && String(f.ESTADO || '') !== 'anulado';
    }));
  } catch (e) { /* sin hoja del celular */ }
  return filas.filter(function (f) { return _fueraDeHospitalizacion_(ep, f.FECHA, f.TURNO); }).length;
}

/**
 * 🧹 Mantención, desde el editor. Por defecto SOLO LISTA el espejo fuera de rango de las camas ocupadas (número de
 * cama y campo, sin valores ni pacientes). Para limpiar hace falta un segundo paso a propósito: crear la propiedad
 * del script LIMPIAR_ESPEJO_RANGO = CONFIRMO y volver a ejecutarla; la propiedad se gasta en esa corrida. Así el
 * navegador, que podría llamar a esta función, nunca puede limpiar.
 */
function revisarEspejoFueraDeRango() {
  const props = PropertiesService.getScriptProperties();
  const limpiar = String(props.getProperty('LIMPIAR_ESPEJO_RANGO') || '') === 'CONFIRMO';
  if (limpiar) props.deleteProperty('LIMPIAR_ESPEJO_RANGO');
  const correr = function () {
    const lista = [], propio = _dinamoPropio_();
    repoLeerTodos('CAMAS_ESTADO').forEach(function (c) {
      let filas = null;   // las evoluciones de este paciente, solo si hay algo sin fecha que respaldar
      const evos = function () { return filas || (filas = repoLeerTodos('EVOLUCIONES', 'PATIENT_ID', String(c.PATIENT_ID))); };
      const campos = _espejoFueraDeRango_(c);
      if (esVerdadero(c.OCUPADA)) _espejoSinRespaldo_(c, evos, propio).forEach(function (k) { if (campos.indexOf(k) === -1) campos.push(k); });
      if (!campos.length) return;
      const cama = String(c.ID_CAMA);
      lista.push({ cama: cama, campos: campos });
      if (limpiar) {
        const vacio = {}; campos.forEach(function (k) { vacio[k] = ''; });
        repoActualizar('CAMAS_ESTADO', 'ID_CAMA', cama, vacio);
        auditar({ email: '', firma: 'MANTENCION', accion: 'LIMPIAR_ESPEJO_RANGO', entidad: 'CAMAS_ESTADO', idEntidad: cama,
          patientId: '', resumen: 'Cama ' + cama + ': ' + campos.join(', ') });
      }
      console.log((limpiar ? '🧹 Limpiada' : '🔎 Fuera de rango') + ' · cama ' + cama + ': ' + campos.join(', '));
    });
    console.log(!lista.length ? '✅ Ninguna cama ocupada tiene espejo fuera de rango.'
      : lista.length + ' cama(s). ' + (limpiar ? 'Limpieza hecha.' : 'No se escribió nada.'));
    return lista;
  };
  return limpiar ? conLock(correr) : correr();
}

/** El turno de este momento, con los cortes de CONFIG (misma regla que la GSA). */
function _turnoActualSrv() {
  try { return turnoLogicoServidor(hoyISO(), _horaAhora()).turno || 'Dia'; } catch (e) { return 'Dia'; }
}

/** Normaliza el nombre de escala que manda el cliente. */
function _evalEscala(x) {
  const e = String(x || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (e === 'FSSICU') return 'FSS';
  if (e === 'MRCSS') return 'MRC';
  return e;
}

/**
 * evalRegistrar — una medición nueva en la serie del episodio.
 * datos: { idCama, escala, total, items (obj|array|string), firma, fecha?, turno?,
 *          origen? ('tarjeta' por defecto), idEvolucion?, anulaId? }
 * Escribe EVALUACIONES y actualiza el espejo ULT_* de la cama (valor, fecha,
 * firma). Devuelve la fila creada. NO toca EVOLUCIONES: si la medición vino de
 * un turno, ese turno ya escribió su columna por su cuenta.
 */
function evalRegistrar(datos, ctx) {
  ctx = ctx || {};
  return conLock(() => {
    try {
      const r = _evalRegistrarInterno(datos, ctx);
      if (r && r.error) return r;
      SpreadsheetApp.flush();
      return ok(r);
    } catch (e) { return err('evalRegistrar: ' + e.message); }
  });
}

/** Sin lock: para llamar desde guardarEvolucion, que ya lo tiene. */
function _evalRegistrarInterno(datos, ctx) {
  datos = datos || {};
  const idCama = String(datos.idCama || datos.ID_CAMA || '').trim();
  const escala = _evalEscala(datos.escala || datos.ESCALA);
  if (!idCama) return err('Falta la cama.', ERR.VALIDACION);
  if (!EVAL_SERIE[escala]) return err('Escala desconocida: ' + escala, ERR.VALIDACION);
  const total = String(datos.total == null ? (datos.TOTAL == null ? '' : datos.TOTAL) : datos.total).trim();
  if (total === '' && escala !== 'CULTIVO') return err('Falta el valor de ' + escala + '.', ERR.VALIDACION);
  const def = EVAL_SERIE[escala];
  if (def.max != null) {
    const n = parseFloat(String(total).replace(',', '.'));
    if (isNaN(n) || n < 0 || n > def.max) return err(escala + ' fuera de rango (0-' + def.max + '): ' + total, ERR.VALIDACION);
  }
  const cama = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', idCama);
  if (!cama) return err('No existe la cama ' + idCama + '.', ERR.VALIDACION);
  // 🔴 10-dic-2026 (revisión de Manuel, falla 3): EL PACIENTE LO DICE LA CAMA. Antes ganaba el que mandaba la
  // pantalla: una escala quedaba a nombre de otro paciente y, de paso, en la tarjeta de esta cama.
  const _pidCli = String(datos.patientId || datos.PATIENT_ID || '').trim();
  const _pidCam = String(cama.PATIENT_ID || '').trim();
  if (_pidCam && _pidCli && _pidCli !== _pidCam) {
    return err('Esa medición es de un paciente que ya no está en la cama ' + idCama + '. No se guardó. Toca 🔄 y vuelve a abrir la cama.', ERR.VALIDACION);
  }
  const pid = _pidCam || _pidCli;
  if (!pid) return err('La cama ' + idCama + ' no tiene episodio: ingresa al paciente antes de medir.', ERR.VALIDACION);

  // La firma: la que manda el cliente (el select del formulario), si no la
  // del contexto. Corta, como PLAN_FIRMA_KINE: nunca un texto largo.
  let firma = String(datos.firma || datos.FIRMA || ctx.firma || '').trim();
  if (firma.length > 15 || /\n/.test(firma)) firma = '';

  const fecha = String(datos.fecha || datos.FECHA || hoyISO());
  const turno = String(datos.turno || datos.TURNO || _turnoActualSrv());
  let items = datos.items != null ? datos.items : (datos.ITEMS_JSON != null ? datos.ITEMS_JSON : '');
  if (items && typeof items !== 'string') { try { items = JSON.stringify(items); } catch (e) { items = ''; } }

  // 📅 Fuera de la hospitalización no se escribe nada (14-dic-2026). Sin episodio en la cama, manda el archivo.
  let ep = cama;
  if (!_pidCam) { try { ep = repoLeerTodos('ARCHIVO_PACIENTES', 'PATIENT_ID', pid).pop() || {}; } catch (e) { ep = {}; } }
  const _fuera = _fueraDeHospitalizacion_(ep, fecha, turno);
  if (_fuera) return err(_msgFueraDeRango_(_fuera, ep, fecha, turno, _evalNombre(escala)), ERR.VALIDACION);

  // «Corregir» anula la medición anterior: solo si es del MISMO paciente y la MISMA escala, y sigue vigente
  // (10-dic-2026, falla 3). Se revisa ANTES de escribir nada.
  if (datos.anulaId) {
    const _vieja = repoBuscarPorId('EVALUACIONES', 'ID_EVAL', String(datos.anulaId));
    if (!_vieja || String(_vieja.PATIENT_ID || '').trim() !== pid || _evalEscala(_vieja.ESCALA) !== escala || esVerdadero(_vieja.ANULADA)) {
      return err('La medición que se quería corregir no es de este paciente ni de esta escala (o ya estaba corregida). No se guardó nada.', ERR.VALIDACION);
    }
  }

  const fila = {
    ID_EVAL: uid('EVAL'), PATIENT_ID: pid, ID_CAMA: idCama,
    FECHA: fecha, TURNO: turno, ESCALA: escala, TOTAL: total,
    ITEMS_JSON: items || '', FIRMA: firma,
    ORIGEN: String(datos.origen || datos.ORIGEN || 'tarjeta'),
    ID_EVOLUCION: String(datos.idEvolucion || datos.ID_EVOLUCION || ''),
    ANULADA: false, TIMESTAMP: ahoraTS(),
  };
  repoInsertar('EVALUACIONES', fila);

  // Corregir = nueva fila + anular la vieja. Nunca se borra.
  if (datos.anulaId) {
    try { repoActualizar('EVALUACIONES', 'ID_EVAL', String(datos.anulaId), { ANULADA: true }); } catch (e) {}
  }

  // Espejo en la cama: solo si esta medición es la más reciente del episodio
  // (una corrección retroactiva no debe pisar una medición posterior).
  const ult = _evalUltima(pid, escala, ep);
  if (ult && ult.ID_EVAL === fila.ID_EVAL) _evalEspejoCama(idCama, escala, fila);

  // Hito legible, para la línea de tiempo y la tarjeta.
  try {
    _agregarHitoInternoSinSync({
      idCama: idCama, patientId: pid, fecha: fecha, turno: turno, tipo: 'evaluacion',
      texto: '📐 ' + _evalNombre(escala) + ' ' + total + (firma ? ' (' + firma + ')' : ''),
      autor: firma, autorEmail: ctx.email || '',
      // Sin el ID_EVAL (un uid): el hito debe ser DETERMINISTA para que dos
      // guardados iguales dejen la misma línea de tiempo (guardia guardado_viajes).
      datos: { escala: escala, total: total, firma: firma, fecha: fecha },
    });
    _sincronizarTimelineCama(idCama);
  } catch (e) { console.warn('evalRegistrar hito:', e.message); }

  return { entidad: 'EVALUACIONES', accion: 'medicion', escala: escala, total: total, idEval: fila.ID_EVAL, firma: firma, fecha: fecha };
}

function _evalNombre(escala) {
  return ({ MRC: 'MRC-ss', FSS: 'FSS-ICU', CPAX: 'CPAx', PIM: 'Pimáx', PEM: 'PEM', FEM: 'FEM',
            DINAMO: 'Dinamometría', ECO: 'Ecografía', DEGLUCION: 'Deglución', CULTIVO: 'Cultivo' })[escala] || escala;
}

/** Copia valor/fecha/firma de la medición al espejo ULT_* de la cama. */
function _evalEspejoCama(idCama, escala, fila) {
  const def = EVAL_SERIE[escala] || {};
  const campos = {};
  if (def.ult)   campos[def.ult] = fila.TOTAL;
  if (def.fecha) campos[def.fecha] = fila.FECHA;
  if (def.firma) campos[def.firma] = fila.FIRMA || '';
  if (Object.keys(campos).length) repoActualizar('CAMAS_ESTADO', 'ID_CAMA', String(idCama), campos);
}

/** La medición vigente (no anulada, más reciente) de una escala; con `ep`, una fuera de la hospitalización no gana. */
function _evalUltima(pid, escala, ep) {
  const todas = evalDelEpisodio(pid).filter(function (e) {
    return e.ESCALA === escala && !(ep && _fueraDeHospitalizacion_(ep, e.FECHA, e.TURNO));
  });
  return todas.length ? todas[todas.length - 1] : null;
}

/** Todas las mediciones vigentes del episodio, ordenadas por fecha y momento. */
function evalDelEpisodio(pid) {
  if (!pid) return [];
  return repoLeerTodos('EVALUACIONES', 'PATIENT_ID', String(pid))
    .filter(function (e) { return !esVerdadero(e.ANULADA); })
    .sort(function (a, b) {
      const c = String(a.FECHA).localeCompare(String(b.FECHA));
      return c !== 0 ? c : String(a.TIMESTAMP).localeCompare(String(b.TIMESTAMP));
    });
}

/** GET_EVALUACIONES — la serie de una cama (episodio vigente) o de un pid. */
function obtenerEvaluaciones(datos) {
  datos = datos || {};
  let pid = String(datos.patientId || '');
  if (!pid && datos.idCama) {
    const c = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(datos.idCama));
    pid = String((c && c.PATIENT_ID) || '');
  }
  const serie = evalDelEpisodio(pid).map(function (e, i, arr) {
    // El ordinal se DERIVA (1ª, 2ª, 3ª): nunca se guarda. Así «MRC a los 7
    // días» es una alerta y no un candado (Diego, 10-sep).
    const n = arr.slice(0, i + 1).filter(function (x) { return x.ESCALA === e.ESCALA; }).length;
    return { id: e.ID_EVAL, escala: e.ESCALA, total: e.TOTAL, fecha: e.FECHA, turno: e.TURNO,
             firma: e.FIRMA, origen: e.ORIGEN, n: n, items: e.ITEMS_JSON || '' };
  });
  return ok({ patientId: pid, serie: serie });
}

/**
 * episodioEscala — ECF, Barthel o Charlson escritos DIRECTO al episodio desde
 * la tarjeta, sin abrir la evolución. Se corrige encima: no hay historial
 * porque el dato describe el estado PREVIO a la UCI (Diego, 11-sep).
 * datos: { idCama, escala:'ECF'|'BARTHEL'|'CHARLSON', valor, items?, firma? }
 */
function episodioEscala(datos, ctx) {
  ctx = ctx || {};
  datos = datos || {};
  const idCama = String(datos.idCama || '').trim();
  const escala = _evalEscala(datos.escala);
  const col = EPISODIO_ESCALAS[escala];
  if (!idCama) return err('Falta la cama.', ERR.VALIDACION);
  if (!col) return err('Escala del episodio desconocida: ' + escala, ERR.VALIDACION);
  const valor = String(datos.valor == null ? '' : datos.valor).trim();
  if (valor === '') return err('Falta el valor de ' + escala + '.', ERR.VALIDACION);
  const n = parseInt(valor, 10);
  if (escala === 'BARTHEL' && (isNaN(n) || n < 0 || n > 100 || n % 5 !== 0)) return err('Barthel inválido: ' + valor, ERR.VALIDACION);
  if (escala === 'ECF' && (isNaN(n) || n < 1 || n > 9)) return err('ECF fuera de 1-9: ' + valor, ERR.VALIDACION);
  if (escala === 'CHARLSON' && (isNaN(n) || n < 0 || n > 37)) return err('Charlson fuera de 0-37: ' + valor, ERR.VALIDACION);

  return conLock(() => {
    try {
      const cama = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', idCama);
      if (!cama) return err('No existe la cama ' + idCama + '.', ERR.VALIDACION);
      if (!esVerdadero(cama.OCUPADA) || !cama.PATIENT_ID) return err('La cama ' + idCama + ' no tiene paciente ingresado.', ERR.VALIDACION);
      let firma = String(datos.firma || ctx.firma || '').trim();
      if (firma.length > 15 || /\n/.test(firma)) firma = '';
      const antes = String(cama[col] == null ? '' : cama[col]);
      const campos = {}; campos[col] = valor;
      // Los ítems de la calculadora también viven en la cama cuando existen
      // (BARTHEL_JSON/CHARLSON_JSON son de EVOLUCIONES; aquí se guardan en el
      // hito para no abrir columnas nuevas por esto).
      repoActualizar('CAMAS_ESTADO', 'ID_CAMA', idCama, campos);
      let items = datos.items != null ? datos.items : '';
      if (items && typeof items !== 'string') { try { items = JSON.stringify(items); } catch (e) { items = ''; } }
      _agregarHitoInternoSinSync({
        idCama: idCama, patientId: cama.PATIENT_ID, tipo: 'evaluacion',
        texto: '📐 ' + ({ ECF: 'ECF', BARTHEL: 'Barthel', CHARLSON: 'Charlson' })[escala] + ' ' + valor +
               (antes !== '' && antes !== valor ? ' (corrige ' + antes + ')' : '') + (firma ? ' (' + firma + ')' : ''),
        autor: firma, autorEmail: ctx.email || '',
        datos: { escala: escala, valor: valor, antes: antes, firma: firma, items: items || '' },
      });
      _sincronizarTimelineCama(idCama);
      SpreadsheetApp.flush();
      return ok({ entidad: 'CAMAS_ESTADO', accion: 'escala ' + escala, idCama: idCama, valor: valor, antes: antes, firma: firma });
    } catch (e) { return err('episodioEscala: ' + e.message); }
  });
}

/**
 * Enganche desde guardarEvolucion (sin lock): lo que el turno MIDIÓ pasa a la
 * serie con la firma del turno. Solo lo que viene con valor: el turno no
 * hereda evaluaciones (se recargan solo si EVAL_FECHA es hoy), así que un
 * valor presente es una medición de este turno.
 */
function _evalDesdeEvolucion(evo, idCama, idEvolucion, ctx) {
  const firma = String(evo.PLAN_FIRMA_KINE || (ctx && ctx.firma) || '');
  const fecha = String(evo.FECHA || hoyISO());
  const turno = String(evo.TURNO || 'Dia');
  const hechas = [];
  const vale = function (x) { return x !== '' && x != null; };
  let pidCel = String(evo.PATIENT_ID || '');
  if (!pidCel) { try { pidCel = String((repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(idCama)) || {}).PATIENT_ID || ''); } catch (e) { pidCel = ''; } }
  const pares = [
    ['MRC', evo.EVAL_T_MRC, { D: [evo.EVAL_MRC_D1, evo.EVAL_MRC_D2, evo.EVAL_MRC_D3, evo.EVAL_MRC_D4, evo.EVAL_MRC_D5, evo.EVAL_MRC_D6],
                              I: [evo.EVAL_MRC_I1, evo.EVAL_MRC_I2, evo.EVAL_MRC_I3, evo.EVAL_MRC_I4, evo.EVAL_MRC_I5, evo.EVAL_MRC_I6] }],
    ['FSS', evo.EVAL_T_FSS, [evo.EVAL_FSS_IT1, evo.EVAL_FSS_IT2, evo.EVAL_FSS_IT3, evo.EVAL_FSS_IT4, evo.EVAL_FSS_IT5]],
    ['CPAX', evo.CPAX_TOTAL, [evo.CPAX_IT1, evo.CPAX_IT2, evo.CPAX_IT3, evo.CPAX_IT4, evo.CPAX_IT5, evo.CPAX_IT6, evo.CPAX_IT7, evo.CPAX_IT8, evo.CPAX_IT9, evo.CPAX_IT10]],
    ['PIM', evo.EVAL_T_PIM, null], ['PEM', evo.EVAL_T_PEM, null], ['FEM', evo.EVAL_T_FEM, null],
    ['DINAMO', evo.EVAL_T_DINAMO, null],
    ['ECO', evo.EVAL_T_GROSOR, { cuadD: evo.EVAL_T_CUAD_D, cuadI: evo.EVAL_T_CUAD_I, heckmatt: evo.EVAL_T_HECKMATT, fedD: evo.EVAL_T_FED_D, fedI: evo.EVAL_T_FED_I, excD: evo.EVAL_T_EXC_D, excI: evo.EVAL_T_EXC_I, hallazgos: evo.EVAL_T_HALLAZGOS }],
    ['DEGLUCION', evo.EVAL_DEGLUCION, null],
  ];
  pares.forEach(function (p) {
    if (!vale(p[1])) return;
    // ¿Ya está esta misma medición en la serie (re-guardado del mismo turno)?
    const ya = repoLeerTodos('EVALUACIONES', 'ID_EVOLUCION', String(idEvolucion))
      .some(function (e) { return e.ESCALA === p[0] && !esVerdadero(e.ANULADA) && String(e.TOTAL) === String(p[1]); });
    if (ya) return;
    // 10-dic-2026 (Diego: «rescato evolución pero no guardo nuevamente a no ser que sea un cambio en valores»): si es
    // el MISMO valor que se midió en el celular ese día, la medición ya está (es del celular) y no se repite.
    if (_evalYaDelCelular(pidCel, p[0], p[1], fecha)) return;
    const r = _evalRegistrarInterno({ idCama: idCama, escala: p[0], total: p[1], items: p[2], firma: firma,
                                      fecha: fecha, turno: turno, origen: 'turno', idEvolucion: idEvolucion }, ctx);
    if (r && !r.error) hechas.push(p[0]);
  });
  try { if (_cultivoALaSerie(evo, idCama, idEvolucion, firma, fecha, turno, ctx)) hechas.push('CULTIVO'); }
  catch (e) { console.warn('cultivo a la serie:', e.message); }
  return hechas;
}

/** ¿El celular ya midió esta escala con este mismo valor ese día, para este episodio? (evento vigente) */
function _evalYaDelCelular(pid, escala, total, fecha) {
  if (!pid) return false;
  try {
    return repoLeerTodos('KAPTUS_EVENTOS', 'PATIENT_ID', pid).some(function (f) {
      if (String(f.CODIGO) !== 'EVALUACION' || String(f.ESTADO || '') === 'anulado') return false;
      if (String(f.FECHA || '').slice(0, 10) !== String(fecha).slice(0, 10)) return false;
      let d = {}; try { d = JSON.parse(String(f.DATOS_JSON || '') || '{}'); } catch (e) { return false; }
      return _evalEscala(d.escala) === escala && parseFloat(String(d.total).replace(',', '.')) === parseFloat(String(total).replace(',', '.'));
    });
  } catch (e) { return false; }
}

/**
 * 🧫 CULTIVO — «ambas» (Diego, 11-sep-2026): serie fechada Y evento.
 * La TOMA del turno (MUE_REALIZADAS) abre una entrada de la serie con la
 * hora, los tipos, si iba con antibiótico y la firma de quien la tomó, y el
 * resultado en «pendiente». El RESULTADO llega días después en OTRO turno
 * (EX_CULT_RESULTADO, que se hereda): se escribe SOBRE esa entrada, con la
 * fecha y la firma de quien lo anotó — no abre una medición nueva, porque es
 * el mismo cultivo. El evento es el hito 'CULTIVO DE SECRECIONES' que ya
 * deja el procedimiento; aquí solo se le agrega el detalle (DATOS_JSON).
 * Devuelve true si tocó la serie.
 */
function _cultivoALaSerie(evo, idCama, idEvolucion, firma, fecha, turno, ctx) {
  const cama = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(idCama));
  const pid = String((cama && cama.PATIENT_ID) || evo.PATIENT_ID || '');
  if (!pid) return false;
  const parse = function (s) { try { const a = JSON.parse(String(s || '[]')); return Array.isArray(a) ? a.filter(Boolean) : []; } catch (e) { return []; } };
  const res = String(evo.EX_CULT_RESULTADO || '').trim() || parse(evo.MUE_RESULTADOS_JSON).join(', ');
  const serie = evalDelEpisodio(pid).filter(function (e) { return e.ESCALA === 'CULTIVO'; });
  const items = function (base) {
    let o = {}; try { o = JSON.parse(String(base || '{}')) || {}; } catch (e) { o = {}; }
    return o;
  };
  if (esVerdadero(evo.MUE_REALIZADAS)) {
    const det = { tipos: parse(evo.MUE_TIPOS_JSON), hora: String(evo.MUE_HORA_TOMA || ''),
                  conATB: esVerdadero(evo.MUE_CON_ATB), objetivo: String(evo.RESP_CULT_OBJ || '') };
    const mia = serie.filter(function (e) { return String(e.ID_EVOLUCION) === String(idEvolucion); })[0];
    const total = res || 'pendiente';
    if (!mia) {
      const r = _evalRegistrarInterno({ idCama: idCama, escala: 'CULTIVO', total: total, items: det, firma: firma,
                                        fecha: fecha, turno: turno, origen: 'turno', idEvolucion: idEvolucion }, ctx);
      return !(r && r.error);
    }
    // Re-guardado del mismo turno: se corrige encima, no se duplica.
    if (String(mia.TOTAL) !== total || String(mia.ITEMS_JSON || '') !== JSON.stringify(det)) {
      repoActualizar('EVALUACIONES', 'ID_EVAL', String(mia.ID_EVAL), { TOTAL: total, ITEMS_JSON: JSON.stringify(det) });
      return true;
    }
    return false;
  }
  if (!res) return false;
  // Sin toma este turno pero con resultado: es el resultado de la última toma.
  const pend = serie.filter(function (e) { return String(e.TOTAL) === 'pendiente'; }).pop();
  if (pend) {
    const it = items(pend.ITEMS_JSON); it.resultadoFecha = fecha; it.resultadoFirma = firma;
    repoActualizar('EVALUACIONES', 'ID_EVAL', String(pend.ID_EVAL), { TOTAL: res, ITEMS_JSON: JSON.stringify(it) });
    return true;
  }
  // Resultado heredado sin toma registrada (paciente anterior a la serie): una
  // sola entrada, y solo si el último cultivo de la serie no dice ya lo mismo.
  const ult = serie[serie.length - 1];
  if (ult && String(ult.TOTAL) === res) return false;
  const r = _evalRegistrarInterno({ idCama: idCama, escala: 'CULTIVO', total: res, items: { sinToma: true }, firma: firma,
                                    fecha: fecha, turno: turno, origen: 'turno', idEvolucion: idEvolucion }, ctx);
  return !(r && r.error);
}


// ════════════════════════════════════════════════════════════════════
// ── svc_eventos.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_eventos.gs — Eventos rápidos post-evolución + reloj de dispositivos.
 * (jul-2026, acordado con coordinación)
 *
 * «Pasé a las 16:30 y cambié el filtro»: anotar SIN abrir el panel completo.
 * Tipos: procedimiento (catálogo) · cambio de HME/HEPA/sonda de aspiración ·
 * resultado de cultivo · otro. Nada toca el TEXTO de la evolución: va a la
 * línea de tiempo, a la estadística (procedimientos) y al reloj de
 * dispositivos. Cualquier colega puede anotar (firma propia).
 *
 * Reloj de dispositivos (CAMAS_ESTADO.DISP_*_FECHA):
 *  - Frecuencias en CONFIG: HME 2 días · HEPA 3 · sonda 3.
 *  - FECHA EFECTIVA: el turno Noche fecha al día siguiente (el turno del 27
 *    termina el 28 — misma lógica de turnos de la plataforma).
 *  - El reloj parte al conectar a VM (dispositivos asumidos instalados ese
 *    día, DISP_CONFIRMADO=false hasta que el kine acepte o ajuste).
 *  - CADA DISPOSITIVO SIGUE A LO QUE LE DA SENTIDO, no todos al soporte VM
 *    (Diego, 14-ago-2026): el Trach Care va con la VÍA AÉREA artificial
 *    (TOT/TQT, esté o no en VM); el HME va con el circuito de gas (VM sin
 *    humidificación activa, o respirando por HME — modo HME con TOT/TQT); el
 *    HEPA va con el VENTILADOR (solo VM y solo si la cama tiene equipo
 *    asignado — sin ventilador no hay dónde ponerlo).
 *  - HEPA FIJO: los equipos de CONFIG HEPA_FIJO_EQUIPOS (por defecto PB y
 *    Avea) llevan filtro HEPA propio que se mantiene desde su instalación —
 *    la fecha se muestra como referencia y NUNCA entra al ciclo de cambio.
 *    La Vela y el resto siguen con el ciclo normal.
 */

const _EVENTO_DISPS = [
  { k: 'hme',   campo: 'DISP_HME_FECHA',   nombre: 'HME',                 icono: '🌫️', confKey: 'FREC_HME_DIAS',   frecDef: 2 },
  { k: 'hepa',  campo: 'DISP_HEPA_FECHA',  nombre: 'HEPA',                icono: '🛡️', confKey: 'FREC_HEPA_DIAS',  frecDef: 3 },
  { k: 'sonda', campo: 'DISP_TC_FECHA',    nombre: 'Sonda de aspiración', icono: '➿', confKey: 'FREC_SONDA_DIAS', frecDef: 3 },
];

// _fechaEfectivaTurno() se mudó a infra_fechas.gs (ago-2026): es un helper de
// fechas puro y desde que los DÍAS DE ESTADÍA también lo usan lo necesitan
// svc_evoluciones, svc_entrega y mantenimiento_manuel. Dejarlo aquí obligaba a
// cada arnés a cargar svc_eventos entero para poder guardar una evolución.

/**
 * Estado del reloj de una cama respecto de una fecha de referencia.
 *
 * La fecha de ETIQUETA es el día 0 y `fechaCambio` = etiqueta + frecuencia. Ese
 * cambio se ejecuta en la MADRUGADA de esa fecha, o sea en el turno NOCHE de la
 * VÍSPERA: el turno noche del día D trabaja en la madrugada de D+1 — el mismo
 * mecanismo de «fecha efectiva» con que se etiqueta el dispositivo nuevo.
 *
 * 🪤 CORREGIDO EL 10-ago-2026 (reportado por Manuel desde el turno): el aviso
 * salía en el turno noche del día etiqueta+frec, o sea una noche TARDE, y el
 * error se acumulaba ciclo a ciclo. Se ve en la propia secuencia con que se
 * validó la regla anterior: HME cambiado en la noche del 06 → se etiqueta 07
 * (fecha efectiva = la madrugada en que se cambió) → volvía a pedirse la noche
 * del 09, o sea la madrugada del 10. Son TRES días de HME cuando el HME dura
 * DOS. Aquel ejemplo solo miraba el PRIMER ciclo (ingreso el 04 en turno día),
 * donde la etiqueta es un día real y no una madrugada, y ahí no se notaba.
 * La propiedad que hay que conservar: entre dos cambios pasan exactamente
 * `frec` días — la cubre `eventos.js` midiendo el intervalo, no memorizando
 * fechas.
 *   · cambiaEstaNoche: la madrugada que viene es la del cambio (dias===frec-1).
 *   · vence (vencido): esa madrugada pasó sin cambio (dias >= frec).
 *   · venceManana: el cambio es en la madrugada siguiente (dias === frec - 2).
 *   · fechaCambio: la fecha EXACTA del cambio (etiqueta + frec), para que la
 *     interfaz muestre fechas y no contadores de días.
 */
function estadoDispositivos(cama, fechaRef) {
  const ref = String(fechaRef || hoyISO()).slice(0, 10);
  const enVM = String(cama.SOPORTE) === 'VM';
  const va = String(cama.VIA_AEREA || '');
  const humid = !!_statISO(cama.DISP_HUMID_FECHA);
  const modoHME = String(cama.MODO) === 'HME';
  const ventNom = enVM ? _ventNombreDeCama(cama.ID_CAMA) : '';
  const hepaFija = !!ventNom && _hepaFijoEquipo(ventNom);
  return _EVENTO_DISPS.map(d => {
    const fecha = _statISO(cama[d.campo]);
    const frec = parseInt(leerConfig(d.confKey, String(d.frecDef))) || d.frecDef;
    const dias = fecha ? Math.round((new Date(ref) - new Date(fecha)) / 864e5) : null;
    // Regla por dispositivo (Diego, 14-ago-2026 — ver cabecera del archivo).
    let aplica, fija = false;
    if (d.k === 'hepa') { aplica = enVM && !!ventNom && !!fecha; fija = aplica && hepaFija; }
    else if (d.k === 'hme') { aplica = ((enVM && !humid) || modoHME) && !!fecha; }
    else { aplica = (va === 'TOT' || va === 'TQT') && !!fecha; }
    const cicla = aplica && !fija;   // el HEPA fijo se muestra pero no vence
    return {
      k: d.k, nombre: d.nombre, icono: d.icono, fecha: fecha, frec: frec, dias: dias,
      fechaCambio: (fecha && !fija) ? _sumarDiasISO(fecha, frec) : '',
      aplica: aplica, fija: fija,
      cambiaEstaNoche: cicla && dias !== null && dias === frec - 1,
      vence: cicla && dias !== null && dias >= frec,
      venceManana: cicla && dias !== null && dias === frec - 2,
    };
  });
}

/**
 * Nombre del ventilador (categoría VM) asignado a una cama, para la regla del
 * HEPA. Lee VENTILADORES UNA vez por ejecución (memo): la entrega y
 * cambiosEstaNoche recorren la unidad entera y no pueden pagar una lectura por
 * cama. Mismo criterio del censo (svc_camas.gs): ACTIVO, ubicado en CAMA y
 * de categoría VM — el V60/Airvo acompaña al paciente, no ocupa el casillero.
 */
// `var` a propósito: en GAS cada ejecución parte con el memo vacío, y en los
// arneses de las guardias (que cargan este archivo con eval) `var` deja el
// memo alcanzable para resetearlo entre escenarios.
var _ventPorCamaMemo = null;
function _ventNombreDeCama(idCama) {
  if (_ventPorCamaMemo === null) {
    _ventPorCamaMemo = {};
    try {
      repoLeerTodos('VENTILADORES').forEach(function (x) {
        if (!esVerdadero(x.ACTIVO) || x.UBIC_TIPO !== 'CAMA' || !x.UBIC_DETALLE) return;
        if (!_vmEsDeCama(_vmCategoria(x))) return;
        _ventPorCamaMemo[String(x.UBIC_DETALLE)] = String(x.NOMBRE || '');
      });
    } catch (e) { /* sin inventario legible: se comporta como «sin equipo» */ }
  }
  return _ventPorCamaMemo[String(idCama)] || '';
}

/**
 * ¿Este ventilador lleva HEPA FIJO (sin ciclo de cambio)? Se decide por
 * PREFIJO del nombre contra CONFIG HEPA_FIJO_EQUIPOS («PB,Avea» si la fila no
 * existe): así «PB 1», «PB 2», «Avea 1» y «Avea 3» calzan sin enumerarlos, y
 * un equipo nuevo se agrega editando CONFIG, sin tocar código. El espejo del
 * cliente es _hepaFijoEquipo en index.html — si cambias la regla, en ambos.
 */
function _hepaFijoEquipo(nombre) {
  const n = String(nombre || '').trim().toUpperCase();
  if (!n) return false;
  return String(leerConfig('HEPA_FIJO_EQUIPOS', 'PB,Avea')).split(',')
    .map(function (s) { return s.trim().toUpperCase(); })
    .filter(Boolean)
    .some(function (p) { return n.indexOf(p) === 0; });
}

/** fecha ISO + n días, sin pasar por Date del navegador (mediodía UTC evita
 *  que un huso horario corra el día — la causa clásica del desfase). */
function _sumarDiasISO(iso, n) {
  const d = new Date(String(iso).slice(0, 10) + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + (parseInt(n, 10) || 0));
  return d.toISOString().slice(0, 10);
}

/**
 * Qué dispositivos se cambian ESTA NOCHE en toda la unidad (y cuáles quedaron
 * atrasados). fecha = el día D cuyo turno Noche hará los cambios, trabajando en
 * la madrugada de D+1: HME con etiqueta D-1, HEPA y Trach Care con etiqueta D-2.
 * El dispositivo nuevo se etiqueta D+1 (fecha efectiva del turno noche —
 * mecanismo ya existente), y así entre dos cambios pasan exactamente `frec`
 * días. Ver la nota de `estadoDispositivos`: hasta el 10-ago-2026 esto pedía
 * etiqueta D-2 / D-3 y el aviso salía una noche tarde.
 */
function cambiosEstaNoche(fecha) {
  try {
    const ref = String(fecha || hoyISO()).slice(0, 10);
    const camas = [];
    repoLeerTodos('CAMAS_ESTADO').forEach(function (c) {
      if (!esVerdadero(c.OCUPADA)) return;
      const disps = estadoDispositivos(c, ref)
        .filter(function (x) { return x.aplica && (x.cambiaEstaNoche || x.vence); })
        .map(function (x) {
          return { k: x.k, nombre: x.nombre, icono: x.icono, etiqueta: x.fecha,
                   fechaCambio: x.fechaCambio, estado: x.vence ? 'vencido' : 'esta_noche',
                   // el atraso se cuenta desde la madrugada en que tocaba (frec-1)
                   diasAtraso: x.vence ? (x.dias - (x.frec - 1)) : 0 };
        });
      if (disps.length) camas.push({ idCama: String(c.ID_CAMA), nombre: String(c.NOMBRE || ''), dispositivos: disps });
    });
    camas.sort(function (a, b) { return (parseInt(a.idCama) || 0) - (parseInt(b.idCama) || 0); });
    return ok({ fecha: ref, camas: camas });
  } catch (e) { return err('cambiosEstaNoche: ' + e.message, ERR.INTERNO, e); }
}

/**
 * Anexa un evento rápido al turno. datos: { idCama, turnoKey, tipo, hora,
 * detalle, proc (nombre de catálogo si tipo=procedimiento), cultTipo,
 * cultHallazgo (si tipo=cultivo) }.
 */
function anexarEventoRapido(datos, ctx) {
  ctx = ctx || {};
  return conLock(() => {
    try {
      const idCama = String(datos.idCama || '');
      const turnoKey = String(datos.turnoKey || '');
      const tipo = String(datos.tipo || '');
      const hora = String(datos.hora || '').trim();
      const detalle = String(datos.detalle || '').trim();
      if (!idCama || !turnoKey || !tipo) return err('Faltan cama, turno o tipo de evento.', ERR.VALIDACION);
      const m = turnoKey.match(/^(\d{4}-\d{2}-\d{2})-(Dia|Noche)$/);
      if (!m) return err('TURNO_KEY inválido.', ERR.VALIDACION);
      const fecha = m[1], turno = m[2];
      const fechaEf = _fechaEfectivaTurno(fecha, turno);

      const cama = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', idCama);
      const pidCama = String((cama && cama.PATIENT_ID) || '');

      /* 🔴 LA CAMA YA NO AUTORIZA: CLASIFICA. Antes bastaba con que la cama
         estuviera ocupada, y el turno se resolvía por `ID_EVOLUCION`, que
         identifica una CAMA en un turno y no a una persona. En una cama que rotó
         —un paciente egresa y otro ingresa el mismo turno, 39 veces en agosto—
         eso hacía dos daños a la vez: lo anotado para el que egresó aterrizaba en
         la ficha del que entró, y al que egresó no había forma de corregirlo
         porque «su cama no está ocupada».

         🪤 Al localizador se le pasa SOLO el episodio DECLARADO, nunca el de la
         cama. Pasarle el de la cama parecería más servicial y sería el bug: en
         una cama rotada resolvería siempre al ocupante de hoy, en silencio y sin
         ambigüedad aparente. Sin episodio declarado se resuelve por clave, y si
         la clave calza con dos, se rechaza: son dos personas distintas y no hay
         forma de adivinar cuál. */
      const ubic = _ubicarEvolucionDeTurno(String(datos.patientId || ''), turnoKey, idCama);
      if (ubic && ubic.ambigua) {
        // El mensaje NO nombra al otro paciente ni su pid: esto va a un toast en
        // pantalla, no al Logger del editor (Ley 19.628).
        return err('La cama ' + idCama + ' tuvo dos pacientes en ese turno. Abre el turno desde el ' +
          'Registro Diario, sobre la fila del paciente que quieres corregir.', ERR.VALIDACION);
      }
      if (!cama && !ubic) return err('La cama ' + idCama + ' no existe.', ERR.VALIDACION);

      const pidEvo = String((ubic && ubic.obj && ubic.obj.PATIENT_ID) || '');
      /* EN CAMA = la evolución es del ocupante actual. CERRADO = todo lo demás
         (egresado, cama limpiada, cama re-ocupada, trasladada).
         La fila SIN pid pasa como EN CAMA a propósito, misma regla que
         `_mtoRepararAjenas`: bloquearla escondería procedimientos verdaderos de
         camas reparadas a mano. Y NO se le estampa identidad — adoptarla podría
         ser adoptar la del paciente anterior, y eso no se deshace. */
      const enCama = ubic ? (!pidEvo || (!!pidCama && pidEvo === pidCama))
                          : (!!cama && esVerdadero(cama.OCUPADA));
      const pid = ubic ? pidEvo : pidCama;
      // 15 caracteres cortaban «Klgo. Diego Melo» (son 16) y la línea de tiempo
      // mostraba «Klgo. Diego Mel». El límite existe solo para que un valor
      // absurdo no reviente la celda; 60 es el mismo techo que usa la
      // auditoría de firmas en mantenimiento.gs.
      const firma = String(ctx.firma || datos.firma || '').slice(0, 60);
      const hrTxt = hora ? ' ' + hora + ' hrs' : '';

      /* 🔐 EL CANDADO DEL ➕ (decisión de Manuel, 20-ago-2026): corregir el
         PASADO exige clave de coordinación, aunque el botón viva en el
         Registro Diario. Sin esto, la pestaña 🔐 quedaba inútil — lo que
         protege con clave se conseguía por esta puerta sin clave (la V38
         quitó el freno accidental «la cama no está ocupada» para poder
         corregir al paciente correcto, y de rebote dejó el pasado abierto).
         El alcance decidido: pide clave con el episodio CERRADO (egresado,
         cama rotada) o con FECHA PASADA; el ➕ del turno de HOY sobre el
         paciente en cama sigue libre, para no meterle fricción a la ronda —
         y «hoy» incluye la noche en curso, cuya fecha EFECTIVA es hoy (a las
         2 AM la ronda sigue siendo la noche de ayer). El candado vive AQUÍ,
         en el servidor: con AUTH_DEV_MODE=TRUE cualquiera con el enlace
         llega al dispatcher, así que esconder el botón no protege nada. El
         rechazo queda auditado por el dispatcher (ANEXAR_EVENTO_RECHAZADO). */
      const esPasado = fecha !== hoyISO() && fechaEf !== hoyISO();
      let firmaCoord = '';
      if (!enCama || esPasado) {
        const ses = coordExigirSesion(String(datos.coordToken || ''));
        if (!ses.ok) {
          // Con token vencido se explica la sesión; sin token, el camino.
          if (datos.coordToken) return err(ses.error, ERR.NO_AUTORIZADO);
          return err('Corregir un turno pasado —o de un paciente que ya no está en la cama— requiere ' +
            'clave de coordinación: entra en la pestaña 🔐 COORDINACIÓN y vuelve a intentarlo.', ERR.NO_AUTORIZADO);
        }
        firmaCoord = String(ses.firma || '');
      }

      let texto = '', tipoHito = 'evento';
      const disp = _EVENTO_DISPS.find(d => d.k === tipo);

      if (disp) {
        /* 🔴 El reloj `DISP_*_FECHA` vive en CAMAS_ESTADO — una fila que, si el
           episodio está cerrado, HOY es de otra persona. Aplicarlo le reiniciaría
           el reloj al ocupante actual y `cambiosEstaNoche` dejaría de avisar un
           cambio real: el filtro se quedaría puesto de más. Por eso los
           dispositivos son lo único que NO se corrige hacia atrás. */
        if (!enCama) {
          return err('El cambio de ' + disp.nombre + ' no se puede anotar hacia atrás: el reloj del ' +
            'filtro es de la cama ' + idCama + ', que hoy tiene a otro paciente.', ERR.VALIDACION);
        }
        // Cambio de dispositivo → reinicia el reloj con la fecha efectiva.
        repoActualizar('CAMAS_ESTADO', 'ID_CAMA', idCama, (function () {
          const c = {}; c[disp.campo] = fechaEf; c.DISP_CONFIRMADO = true; return c;
        })());
        texto = disp.icono + ' Cambio de ' + disp.nombre + hrTxt + (detalle ? ' — ' + detalle : '');
        tipoHito = 'dispositivo';
      } else if (tipo === 'procedimiento') {
        let nombreProc = String(datos.proc || '').trim();
        if (!nombreProc) return err('Indica el procedimiento del catálogo.', ERR.VALIDACION);
        // El procedimiento debe sumar a la estadística → requiere la evolución del turno.
        // El texto conserva la instrucción que el equipo ya conoce («Primero guarda
        // la evolución…») y le suma la regla nueva: ahora que el ➕ alcanza turnos
        // pasados, hay que decir que un turno no se crea desde aquí.
        if (!ubic) return err('Primero guarda la evolución del turno; luego anexa el procedimiento. ' +
          'Los turnos no se inventan hacia atrás.', ERR.VALIDACION);
        const evo = ubic.obj;

        /* ══ 🔃 EL PRONO Y EL SUPINO NO SON UN PROCEDIMIENTO MÁS ═══════════
           (30-ago-2026, reporte de Manuel desde el turno: anexó «Decúbito
           prono 20:03» en la cama 8 y 24 h después la app no le contaba NI UNA
           hora de prono, ni lo mostraba en el Posicionamiento del historial.)

           El ciclo de prono no vive en PROCEDIMIENTOS: vive en cuatro campos de
           la EVOLUCIÓN (`RESP_POS_PRONO`, `RESP_PRONO_EVENTO`,
           `RESP_PRONO_HORA`, `PRONO_INICIO_TS`), que son los que lee
           `_pronoAbiertoTS` para decir «lleva X horas en prono» y los que lee la
           columna Posicionamiento del historial. El ➕ escribía la fila de la
           estadística y el hito, y no tocaba ninguno de los cuatro: el catálogo
           ofrecía una puerta que no conectaba con el reloj.

           Aquí el anexo de posición hace lo MISMO que marcar la casilla del
           turno —ni más ni menos—, sellando el ciclo con `_pronoSellarCiclo`,
           la única función que sabe la regla (un ciclo puede durar días y lo
           cierra quien supina, sea quien sea y pasen los turnos que pasen).

           🔴 Y la SUPINACIÓN no entra a PROCEDIMIENTOS, misma regla que el
           guardado (`svc_evoluciones.gs`, Bloque C de Diego): un ciclo
           prono→supino es UN evento y ya lo representa la fila del prono. Hasta
           hoy el ➕ sí insertaba las dos, así que anexar el ciclo completo
           contaba dos pronaciones donde hubo una. */
        const clavePos = _procClaveHito(nombreProc);
        const esPos = (clavePos === 'PRONO' || clavePos === 'SUPINO');
        const cicloCampos = {};
        if (esPos) {
          /* No se pisa lo ya registrado: si el turno ya declaró su pronación,
             cambiarle la hora por esta puerta movería un reloj que ya está
             corriendo, en silencio. Se corrige donde se declaró. */
          if (clavePos === 'PRONO' && esVerdadero(evo.RESP_PRONO_EVENTO)) {
            return err('Este turno ya tiene registrada la pronación' +
              (evo.RESP_PRONO_HORA ? ' de las ' + evo.RESP_PRONO_HORA + ' hrs' : '') +
              '. Si la hora no es esa, corrígela en la evolución del turno.', ERR.VALIDACION);
          }
          if (clavePos === 'SUPINO' && esVerdadero(evo.RESP_SUPINO_EVENTO)) {
            return err('Este turno ya tiene registrada la supinación' +
              (evo.RESP_SUPINO_HORA ? ' de las ' + evo.RESP_SUPINO_HORA + ' hrs' : '') +
              '. Si la hora no es esa, corrígela en la evolución del turno.', ERR.VALIDACION);
          }
          // El nombre pasa a la forma canónica del formulario: así el `Set` del
          // próximo guardado lo reconoce como el mismo y no lo cuenta dos veces.
          nombreProc = _procNombreCiclo(clavePos, hora);
          if (clavePos === 'PRONO') {
            cicloCampos.RESP_POS_PRONO = true; cicloCampos.RESP_POS_SUPINO = false;
            cicloCampos.RESP_PRONO_EVENTO = true; cicloCampos.RESP_PRONO_HORA = hora;
          } else {
            cicloCampos.RESP_POS_SUPINO = true; cicloCampos.RESP_POS_PRONO = false;
            cicloCampos.RESP_SUPINO_EVENTO = true; cicloCampos.RESP_SUPINO_HORA = hora;
            // Para el ciclo que se abre y cierra en el MISMO turno: el inicio es
            // el de esta fila. Los de turnos anteriores los busca `_pronoAbiertoTS`.
            cicloCampos.PRONO_INICIO_TS = evo.PRONO_INICIO_TS || '';
          }
          /* 🪤 Las filas se leen de la hoja DONDE ESTÁ la evolución (viva o
             archivo). `_pronoAbiertoTS` mira EVOLUCIONES por omisión, y con un
             episodio cerrado —que el ➕ alcanza con clave de coordinación— ahí
             ya no queda nada: el ciclo se cerraría con las horas en blanco. */
          const evosCiclo = repoLeerTodos(ubic.hoja, 'ID_CAMA', String(evo.ID_CAMA || idCama));
          _pronoSellarCiclo(String(evo.ID_CAMA || idCama), turnoKey, fecha, turno, cicloCampos, evosCiclo);
        }

        let procs = [];
        try { procs = JSON.parse(evo.PROC_JSON || '[]') || []; } catch (e) { procs = []; }
        procs.push(nombreProc);
        /* Se escribe POR NÚMERO DE FILA y en la hoja donde está la evolución
           —viva o archivo—, no por clave: `repoActualizar` escribe en la primera
           coincidencia, que en una cama rotada es la del otro paciente. La fila
           viaja COMPLETA porque `repoEscribirFila` reescribe el renglón entero. */
        repoEscribirFila(ubic.hoja, ubic.fila, Object.assign({}, evo, cicloCampos, {
          PROC_JSON: JSON.stringify(procs), PROC_CANTIDAD: procs.length,
          PROC_RESUMEN: procs.join(', '),
        }));
        if (clavePos !== 'SUPINO') repoInsertar('PROCEDIMIENTOS', {
          // La clave y la cama salen de la EVOLUCIÓN, no del payload: tras un
          // traslado la cama del turno no es la cama de hoy. Y el pid es el del
          // EPISODIO — tomarlo de la cama era lo que fabricaba filas mixtas.
          ID_PROC: uid('PROC'), ID_EVOLUCION: String(evo.ID_EVOLUCION || ''),
          ID_CAMA: String(evo.ID_CAMA || idCama), PATIENT_ID: pidEvo,
          FECHA: fecha, TURNO: turno, TIPO_PROC: 'anexo', NOMBRE_PROC: nombreProc,
          DESCRIPCION: detalle, AUTOR_EMAIL: String(ctx.email || ''), TIMESTAMP: ahoraTS(),
        });
        // En el prono y el supino la hora ya viaja DENTRO del nombre canónico
        // («PRONO 20:03 HRS»): repetirla daría «🔧 PRONO 20:03 HRS 20:03 hrs».
        texto = _hitoAnexoPrefijo(nombreProc) + (esPos ? '' : hrTxt) + (detalle ? ' — ' + detalle : '') + ' (anexo)';
        // 🔴 Hasta ago-2026 este hito nacía con TIPO 'procedimiento', que está
        // en `_TIPOS_HITO_AUTO`: el siguiente guardado de la evolución lo
        // borraba y lo regeneraba como la etiqueta pelada del procedimiento,
        // perdiendo hora, detalle, la marca (anexo) y la firma — sin error, sin
        // aviso y sin que el dato clínico se moviera (la fila de PROCEDIMIENTOS
        // seguía intacta). Con tipo propio sobrevive, y `_timelineDelGuardado`
        // reconoce su prefijo para no escribirle encima.
        tipoHito = 'anexo';
      } else if (tipo === 'cultivo') {
        const cultTipo = String(datos.cultTipo || '').trim();
        if (!cultTipo) return err('Indica el tipo de cultivo.', ERR.VALIDACION);
        const hallazgo = String(datos.cultHallazgo || '').trim();
        texto = '🧫 Cultivo ' + cultTipo + hrTxt + ': ' + (hallazgo || 'resultado pendiente');
        tipoHito = 'cultivo';
      } else if (tipo === 'otro') {
        if (!detalle) return err('Describe el evento.', ERR.VALIDACION);
        texto = '📌 ' + detalle + hrTxt;
      } else {
        return err('Tipo de evento desconocido: "' + tipo + '"', ERR.VALIDACION);
      }

      /* El hito se fecha SIEMPRE en su turno. Con el episodio cerrado va sin
         sincronizar la tarjeta: la tarjeta es del ocupante de HOY y el hito es de
         otro. Desde que `_sincronizarTimelineCama` filtra por paciente, esto ya
         no es un retardo de minutos — el hito ajeno no puede entrar ni cuando la
         sincronización corra después. */
      const hito = {
        idCama: String((ubic && ubic.obj && ubic.obj.ID_CAMA) || idCama),
        patientId: pid, fecha: fecha, turno: turno, tipo: tipoHito,
        texto: texto + (firma ? ' · ' + firma : ''),
        autor: firma, autorEmail: String(ctx.email || ''),
      };
      if (enCama) _agregarHitoInterno(hito); else _agregarHitoInternoSinSync(hito);
      SpreadsheetApp.flush();

      const salida = {
        entidad: 'TIMELINE', idCama: idCama, patientId: pid,
        idEvolucion: String((ubic && ubic.obj && ubic.obj.ID_EVOLUCION) || ''),
        // La autorización queda en la ACCIÓN: el dispatcher la audita tal
        // cual, así AUDIT_LOG dice quién de coordinación abrió el candado.
        accion: 'evento rápido: ' + texto + (firmaCoord ? ' · autorizado por coordinación (' + firmaCoord + ')' : ''),
        texto: texto,
      };
      /* En CERRADO no se lee CAMAS_ESTADO ni se devuelven dispositivos: son del
         ocupante actual y no tienen nada que ver con lo que se acaba de anotar.
         El front lo consume con `if (r && r.dispositivos)`, así que omitirlo es
         seguro. */
      if (enCama) {
        const camaNueva = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', idCama);
        salida.dispositivos = estadoDispositivos(camaNueva, _fechaEfectivaTurno(hoyISO(), turno));
      }
      return ok(salida);
    } catch (e) { return err('anexarEventoRapido: ' + e.message, ERR.INTERNO, e); }
  });
}

/**
 * Anula UN procedimiento anexado con el ➕ (24-ago-2026, pedido de Manuel: el
 * sello tardaba en pintarse, la gente reintentaba y quedaban KTM dobles sin
 * ninguna forma de borrarlas — y la estadística y el REM B.4 cuentan filas de
 * PROCEDIMIENTOS, así que el duplicado inflaba cifras que salen del hospital).
 *
 * Contrato:
 *  · borra SOLO la fila señalada por ID_PROC, y solo si TIPO_PROC='anexo' —
 *    los procedimientos del guardado se corrigen re-guardando la evolución.
 *  · las TRES caras juntas o ninguna: fila de PROCEDIMIENTOS + su hito de
 *    TIMELINE + una instancia del nombre en PROC_JSON de la evolución. Si el
 *    hito no aparece, se rechaza completo: borrar solo la fila dejaría la
 *    línea de tiempo contando lo que la estadística ya no cuenta.
 *  · mismo candado del ➕ (candado_mas.js): fecha pasada o episodio cerrado
 *    exigen sesión de coordinación; el anexo de HOY del paciente en su cama
 *    se borra sin fricción.
 *  · si un flujo borra hitos, TIMELINE_JSON de la cama se reescribe SIEMPRE.
 */
function anularAnexo(datos, ctx) {
  ctx = ctx || {};
  return conLock(() => {
    try {
      const idProc = String((datos && datos.idProc) || '');
      if (!idProc) return err('Falta el identificador del anexo.', ERR.VALIDACION);

      const filaProc = repoBuscarPorId('PROCEDIMIENTOS', 'ID_PROC', idProc);
      if (!filaProc) return err('Ese anexo ya no está en el registro (otro colega pudo haberlo borrado). Actualiza con 🔄.', ERR.VALIDACION);
      if (String(filaProc.TIPO_PROC) !== 'anexo') {
        return err('Solo se pueden borrar procedimientos anexados con el ➕. Los del guardado se corrigen re-guardando la evolución del turno.', ERR.VALIDACION);
      }

      const fecha = _statISO(filaProc.FECHA);
      const turno = String(filaProc.TURNO || '');
      const idCama = String(filaProc.ID_CAMA || '');
      const pidProc = String(filaProc.PATIENT_ID || '');
      const nombre = String(filaProc.NOMBRE_PROC || '');
      const turnoKey = fecha + '-' + turno;

      // La evolución dueña, con la misma maquinaria del ➕ (cama rotada incluida).
      const ubic = _ubicarEvolucionDeTurno(pidProc, turnoKey, idCama);
      if (ubic && ubic.ambigua) {
        return err('La cama ' + idCama + ' tuvo dos pacientes en ese turno y el anexo no distingue cuál. Repórtalo a coordinación.', ERR.VALIDACION);
      }

      const cama = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', idCama);
      const pidCama = String((cama && cama.PATIENT_ID) || '');
      const pidEvo = String((ubic && ubic.obj && ubic.obj.PATIENT_ID) || '');
      const enCama = ubic ? (!pidEvo || (!!pidCama && pidEvo === pidCama))
                          : (!!cama && esVerdadero(cama.OCUPADA) && (!pidProc || pidProc === pidCama));

      // 🔐 Borrar el pasado tiene la MISMA llave que escribirlo (anexarEventoRapido).
      const fechaEf = _fechaEfectivaTurno(fecha, turno);
      const esPasado = fecha !== hoyISO() && fechaEf !== hoyISO();
      let firmaCoord = '';
      if (!enCama || esPasado) {
        const ses = coordExigirSesion(String((datos && datos.coordToken) || ''));
        if (!ses.ok) {
          if (datos && datos.coordToken) return err(ses.error, ERR.NO_AUTORIZADO);
          return err('Borrar un anexo de un turno pasado —o de un paciente que ya no está en la cama— requiere ' +
            'clave de coordinación: entra en la pestaña 🔐 COORDINACIÓN y vuelve a intentarlo.', ERR.NO_AUTORIZADO);
        }
        firmaCoord = String(ses.firma || '');
      }

      /* El hito emparejado se ubica ANTES de borrar nada. El texto nace de
         _hitoAnexoPrefijo(nombre); entre candidatos del mismo nombre (los
         duplicados) gana el de TIMESTAMP más cercano al de la fila — fila e
         hito nacieron en la misma ejecución del ➕. */
      const pref = _hitoAnexoPrefijo(nombre);
      const cand = repoLeerTodosConFila('TIMELINE').filter(function (t) {
        const h = t.obj;
        if (String(h.TIPO) !== 'anexo') return false;
        if (String(h.ID_CAMA) !== idCama || _statISO(h.FECHA) !== fecha || String(h.TURNO) !== turno) return false;
        const hp = String(h.PATIENT_ID || '');
        if (pidProc && hp && hp !== pidProc) return false;
        return String(h.TEXTO || '').indexOf(pref) === 0;
      });
      if (!cand.length) {
        return err('No se encontró el hito de ese anexo en la línea de tiempo, así que NO se borró nada: ' +
          'borrar solo la fila dejaría el registro y la línea de tiempo diciendo cosas distintas. Repórtalo.', ERR.VALIDACION);
      }
      const tsRef = Date.parse(String(filaProc.TIMESTAMP || '')) || 0;
      cand.sort(function (a, b) {
        const da = Math.abs((Date.parse(String(a.obj.TIMESTAMP || '')) || 0) - tsRef);
        const db = Math.abs((Date.parse(String(b.obj.TIMESTAMP || '')) || 0) - tsRef);
        return da - db;
      });
      const hito = cand[0];

      // 1/3 — el hito de la línea de tiempo
      repoEliminarFilas('TIMELINE', [hito.fila]);
      // 2/3 — la fila de la estadística (por identidad, jamás «el más parecido»)
      repoEliminarDonde('PROCEDIMIENTOS', function (r) { return String(r.ID_PROC) === idProc; });
      // 3/3 — una instancia del nombre en la evolución (si un re-guardado ya la
      // depuró con su Set, no hay nada que quitar y no es un error)
      if (ubic && ubic.obj) {
        const evo = ubic.obj;
        let procs = [];
        try { procs = JSON.parse(evo.PROC_JSON || '[]') || []; } catch (e) { procs = []; }
        const i = procs.indexOf(nombre);
        if (i !== -1) procs.splice(i, 1);

        /* 🔃 Y SI LO QUE SE ANULA ES UNA PRONACIÓN, SE APAGA SU RELOJ. Desde
           que el ➕ sella el ciclo (arriba), borrar solo la fila y el hito
           dejaría `PRONO_INICIO_TS` vivo en la evolución: una pronación abierta
           que nadie declaró, contándole horas al paciente y sellándoselas al
           siguiente que supine. Es la familia de la pronación heredada, y aquí
           la abriría el propio botón de deshacer. Corre aunque el nombre ya no
           esté en PROC_JSON (un re-guardado pudo depurarlo con su `Set`). */
        const cicloCampos = {};
        if (_procClaveHito(nombre) === 'PRONO' && esVerdadero(evo.RESP_PRONO_EVENTO)) {
          cicloCampos.RESP_POS_PRONO = false;  cicloCampos.RESP_PRONO_EVENTO = false;
          cicloCampos.RESP_PRONO_HORA = '';    cicloCampos.PRONO_INICIO_TS = '';
        }
        if (i !== -1 || Object.keys(cicloCampos).length) {
          repoEscribirFila(ubic.hoja, ubic.fila, Object.assign({}, evo, cicloCampos, {
            PROC_JSON: JSON.stringify(procs), PROC_CANTIDAD: procs.length,
            PROC_RESUMEN: procs.join(', '),
          }));
        }
      }

      /* El JSON de la tarjeta se reescribe SIEMPRE que un flujo borra hitos. Y
         si la cama quedó sin ninguno, se vacía explícito: la sincronización
         normal no escribe con lista vacía porque siempre corre tras INSERTAR. */
      _sincronizarTimelineCama(idCama);
      if (!repoLeerTodos('TIMELINE', 'ID_CAMA', idCama).length) {
        repoActualizar('CAMAS_ESTADO', 'ID_CAMA', idCama, { TIMELINE_JSON: '[]' });
      }
      SpreadsheetApp.flush();

      return ok({
        entidad: 'PROCEDIMIENTOS', idCama: idCama, patientId: pidProc || pidEvo,
        idEvolucion: String((ubic && ubic.obj && ubic.obj.ID_EVOLUCION) || ''),
        accion: 'anexo anulado: ' + nombre + ' (' + turnoKey + ')' +
                (firmaCoord ? ' · autorizado por coordinación (' + firmaCoord + ')' : ''),
        nombre: nombre,
      });
    } catch (e) { return err('anularAnexo: ' + e.message, ERR.INTERNO, e); }
  });
}

/**
 * Confirma (o ajusta) la instalación asumida de dispositivos al conectar a VM.
 * datos: { idCama, fecha (opcional: corrige la fecha de instalación de los 3) }.
 */
function confirmarDispositivos(datos, ctx) {
  ctx = ctx || {};
  return conLock(() => {
    try {
      const idCama = String(datos.idCama || '');
      const cama = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', idCama);
      if (!cama || !esVerdadero(cama.OCUPADA)) return err('La cama ' + idCama + ' no está ocupada.', ERR.VALIDACION);
      const campos = { DISP_CONFIRMADO: true };
      const fecha = String(datos.fecha || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
        _EVENTO_DISPS.forEach(d => { campos[d.campo] = fecha; });
      }
      repoActualizar('CAMAS_ESTADO', 'ID_CAMA', idCama, campos);
      SpreadsheetApp.flush();
      return ok({ entidad: 'CAMAS_ESTADO', idCama: idCama, accion: 'dispositivos confirmados' + (fecha ? ' (instalados ' + fecha + ')' : '') });
    } catch (e) { return err('confirmarDispositivos: ' + e.message, ERR.INTERNO, e); }
  });
}


// ════════════════════════════════════════════════════════════════════
// ── svc_evoluciones.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_evoluciones.gs — Guardado y lectura de evoluciones.
 * Corazón clínico: una fila por turno, con cálculos, texto, sincronización de la
 * cama, procedimientos y reintubación. La REPLICACIÓN turno a turno (bajar el roce)
 * se sirve con obtenerEvolucionPrevia().
 */

// ═══ ESCRITURA ════════════════════════════════════════════
function guardarEvolucion(datos, ctx) {
  const errs = validarPayloadEvolucion(datos);
  if (errs.length) return err('Validación: ' + errs.join('; '), ERR.VALIDACION);
  ctx = ctx || {};

  return conLock(() => {
    try {
      const idCama = String(datos.ID_CAMA || datos.idCama || '');
      const turnoKey = String(datos.TURNO_KEY || datos.turnoKey || '');
      if (!idCama || !turnoKey) return err('Faltan ID_CAMA o TURNO_KEY.', ERR.VALIDACION);

      // Guardia de firma: PLAN_FIRMA_KINE debe ser una firma corta (iniciales),
      // jamás un texto largo — un dato corrupto aquí contamina el selector de
      // firmas en la interfaz (bug visto en marcha blanca, jul-2026).
      if (String(datos.PLAN_FIRMA_KINE || '').length > 15 || /\n/.test(String(datos.PLAN_FIRMA_KINE || ''))) {
        datos.PLAN_FIRMA_KINE = '';   // mejor sin firma que con basura (la UI la exige de todos modos)
      }

      // Clave HISTÓRICA de la fila: cama + turno. Desde la v5.99 es solo el
      // punto de partida — la fila real la decide _ubicarFilaGuardado, que
      // mira de QUIÉN es cada fila de este turno (ver abajo).
      const idEvolucionBase = 'CAMA_' + idCama + '_' + turnoKey;
      let idEvolucion = idEvolucionBase;
      const p = turnoKey.split('-');
      const fecha = p[0] + '-' + p[1] + '-' + p[2];
      const turno = p[3] || 'Dia';
      // El generador de texto y los cálculos leen FECHA/TURNO del payload:
      // fijarlos ANTES (el cliente solo envía TURNO_KEY). Sin esto, las
      // evoluciones de noche salían tituladas "TURNO DÍA".
      datos.FECHA = fecha;
      datos.TURNO = turno;
      // Lo que el formulario CARGÓ al abrirse (filtros del circuito), leído
      // AHORA y no después: al re-guardar el mismo turno se heredan las claves
      // de la fila anterior y un original viejo no debe colarse por ahí.
      const _dispOrigPayload = _dispOrigDe(datos);

      // La vista previa (cliente) ya generó el texto que el kinesiólogo revisó:
      // se respeta tal cual para que el texto GUARDADO sea IDÉNTICO al de la
      // vista previa (antes divergían por usar dos generadores distintos). Se
      // captura ANTES de la fusión con la fila previa (que podría reinyectar un
      // texto antiguo). Fallback al generador del servidor si no viene (llamadas
      // API sin navegador, como los smoke tests).
      const _textoCliente = String(datos.TEXTO_GENERADO || '').trim();
      // Editor de texto (opción A): el cliente manda además la salida cruda del
      // motor (TEXTO_AUTO) y si hubo edición manual (TEXTO_MANUAL). Se capturan
      // ANTES de la fusión con la fila previa, igual que el texto oficial.
      const _textoAutoCli = String(datos.TEXTO_AUTO || '').trim();
      const _textoManualCli = esVerdadero(datos.TEXTO_MANUAL);
      // Etiqueta de bloque por línea de TEXTO_AUTO (v5.23). Viaja solo desde el
      // navegador: si la evolución entra por API sin cliente, queda vacía y el
      // análisis simplemente no cuenta ese turno.
      const _textoBloquesCli = String(datos.TEXTO_BLOQUES || '').trim();

      // ── Fusión con lo ya guardado ──
      // Los eventos únicos (PVE/extubación, decanulación, intubación,
      // reintubación, cambio de tubo) viajan en el payload SOLO el turno en
      // que se registran; en re-guardados posteriores el cliente omite esas
      // claves y aquí se preservan desde la fila existente. Sin esta fusión,
      // repoUpsert (reescritura de fila completa) borraba los eventos al
      // re-guardar el turno.
      // La fila del turno se ubica UNA vez y la posición se recuerda: la
      // fusión de abajo, los históricos de BDT/apnea y la escritura final
      // hablan todos de ESTA misma fila. Válido porque todo ocurre dentro del
      // mismo lock y nada borra/inserta en EVOLUCIONES antes del upsert.
      // La cama se ubica una vez; su ÚNICA escritura es el sync del final (las
      // que había repartidas por el camino se fusionaron ahí — de paso el
      // guardado quedó todo-o-nada: si algo revienta a mitad, la cama no queda
      // a medio actualizar).
      // 🔴 Se lee ANTES de la fusión (20-ago-2026): la fusión necesita saber de
      // qué episodio es la fila previa, y eso solo lo dice la cama.
      const filaCama = repoBuscarFila('CAMAS_ESTADO', 'ID_CAMA', idCama);
      const cama = filaCama === -1 ? {} : repoLeerFila('CAMAS_ESTADO', filaCama);

      // 🔴 10-dic-2026 (Diego: «la cama 3 quedó con todos los datos personales del paciente de la cama 2»):
      // la evolución de la cama 3 (Noche del 9-dic) llegó con la identidad del paciente de la cama 2 y el
      // guardado la copió a la cama. Si el formulario trae un nombre o RUT que NO es el de esta cama y SÍ es
      // el del paciente de OTRA cama ocupada, no se guarda: el formulario está mezclado. El rechazo queda en
      // AUDIT_LOG (GUARDAR_EVOLUCION_RECHAZADO), así se sabe cuándo y dónde vuelve a pasar.
      {
        const _otra = _identidadDeOtraCama(datos, cama, idCama);
        if (_otra) return err('Los datos personales del formulario (nombre o RUT) son los del paciente de la cama ' + _otra +
          ', no los de la cama ' + idCama + '. No se guardó nada. Cierra el formulario y vuelve a abrir la cama ' + idCama + '.', ERR.VALIDACION);
      }
      // 🔴 10-dic-2026 (revisión de seguridad de Manuel, falla 1): EL PACIENTE LO DICE LA CAMA, no la pantalla.
      // Una pestaña vieja (el paciente ya egresó y entró otro) mandaba el PATIENT_ID del egresado y el guardado
      // se lo devolvía a la cama; un PATIENT_ID de solo espacios desligaba al paciente de su cama. Ahora: si la
      // cama tiene episodio y la pantalla trae OTRO, no se guarda nada. Sin episodio en la cama se mantiene lo
      // de siempre (el de la pantalla, o uno nuevo), ya sin espacios.
      {
        const _pidCli = String(datos.PATIENT_ID == null ? '' : datos.PATIENT_ID).trim();
        const _pidCam = String(cama.PATIENT_ID == null ? '' : cama.PATIENT_ID).trim();
        if (_pidCam && _pidCli && _pidCli !== _pidCam) {
          return err('Este formulario es de un paciente que ya no está en la cama ' + idCama + ' (una pestaña antigua). ' +
            'No se guardó nada. Cierra el formulario, toca 🔄 y vuelve a abrir la cama ' + idCama + '.', ERR.VALIDACION);
        }
        datos.PATIENT_ID = _pidCam || _pidCli;
      }

      // 🗂️ Dos reglas del episodio que necesitan la CAMA para decidir, y por
      // eso no caben en validarPayloadEvolucion (que es puro). Se evalúan
      // sobre el payload TAL COMO LLEGÓ, antes de la fusión.
      {
        // 🪤 Los bancos de prueba antiguos cargan una lista FIJA de archivos y
        // estos dos viven en dominio_validacion / svc_evaluaciones: se preguntan
        // por typeof, como hace notifRegistrar, para que un banco que no los
        // trae siga guardando como siempre.
        const _pidV = String(cama.PATIENT_ID || '');
        let _tieneFSS = (cama.ULT_FSS !== '' && cama.ULT_FSS != null);
        if (!_tieneFSS && _pidV && typeof evalDelEpisodio === 'function') {
          try { _tieneFSS = evalDelEpisodio(_pidV).some(function (e) { return e.ESCALA === 'FSS'; }); } catch (e) {}
        }
        // 1-dic-2026 (Diego): SBC ya no exige FSS-ICU para guardar (validarSBC queda como referencia, sin efecto).
        const _errsEp = (typeof validarTransicionVA === 'function' ? validarTransicionVA(datos, cama) : []);
        if (_errsEp.length) return err('Validación: ' + _errsEp.join('; '), ERR.VALIDACION);
      }

      // Foto del trío de KTM TAL COMO LLEGÓ, antes de que la fusión de abajo
      // le copie encima lo de la fila previa. Sin esta foto es imposible
      // distinguir «el turno no opinó» de «el turno heredó».
      const _payloadKTM = {};
      ['KTM_REALIZADA', 'KTM_SUSPENDIDA', 'KTM_NO_REALIZADA'].forEach(function (k) {
        if (k in datos) _payloadKTM[k] = datos[k];
      });
      const _declPayload = esVerdadero(_payloadKTM.KTM_REALIZADA) ||
        esVerdadero(_payloadKTM.KTM_SUSPENDIDA) || esVerdadero(_payloadKTM.KTM_NO_REALIZADA);

      /* 🔴 LA FILA SE UBICA POR EPISODIO, NO SOLO POR LA CLAVE (v5.99,
         auditoría del 5-sep-2026, hallazgo R1; Diego: «debería crear fila
         nueva»). Con la clave sola, una cama que rota SIN alta dejaba la fila
         del paciente anterior bajo 'CAMA_n_turno', el `_otroEpisodio` de más
         abajo saltaba la fusión… y el upsert final igual caía en ESA fila: la
         evolución del anterior se pisaba entera. Manuel midió 39 camas con dos
         episodios en el mismo turno en agosto. Ahora: si la fila de la clave
         es de OTRA persona, este guardado abre una fila propia con ID aparte
         y la del anterior queda intacta. */
      const _ubic = _ubicarFilaGuardado(idCama, turnoKey, String(cama.PATIENT_ID || ''));
      if (_ubic.ambigua) {
        return err('La cama ' + idCama + ' tiene DOS evoluciones del mismo paciente en el turno ' +
          turnoKey + '. No se guarda sobre ninguna: avisar a coordinación (auditoriaIntegridad).', ERR.VALIDACION);
      }
      const filaEvo = _ubic.fila;
      idEvolucion = _ubic.id;
      const _prev = filaEvo === -1 ? null : repoLeerFila('EVOLUCIONES', filaEvo);
      if (_prev) {
        // 🔴 LA IDENTIDAD NO SE HEREDA (20-ago-2026). La copia de abajo traía
        // TODA clave ausente del payload, `PATIENT_ID` incluido, y cinco líneas
        // más abajo `datos.PATIENT_ID || cama.PATIENT_ID` hacía GANAR al pid
        // heredado. Consecuencia medida en la planilla real: el episodio del
        // ocupante NUEVO quedaba atribuido al paciente ANTERIOR, y
        // `_syncCamaDesdeEvolucion` le escribía ese pid al censo — la cama
        // terminaba con el nombre de uno y el PATIENT_ID de otro, y el
        // historial (que se lee por pid) mezclaba los dos episodios.
        // La clave `CAMA_<n>_<turnoKey>` NO lleva paciente dentro, así que una
        // cama que rota sin archivar deja la fila del anterior bajo la misma
        // clave: por ahí entraba.
        const _pidPrev = String(_prev.PATIENT_ID || '');
        const _pidCama = String(cama.PATIENT_ID || '');
        // «Otro episodio» solo cuando los dos pids existen y difieren. Si
        // alguno falta es una fila legacy o una cama sin ingreso formal: ahí se
        // fusiona como siempre, para no esconder datos verdaderos (misma regla
        // «distinto Y no vacío» de `_mtoRepararAjenas`).
        const _otroEpisodio = !!_pidPrev && !!_pidCama && _pidPrev !== _pidCama;

        if (!_otroEpisodio) {
          Object.keys(_prev).forEach(function (k) {
            // La identidad se decide abajo desde la CAMA, nunca por herencia.
            if (k === 'PATIENT_ID' || k === 'PAC_COD') return;
            if (!(k in datos)) datos[k] = _prev[k];
          });
          // «Si se registró, quedó»: la marca de ingreso del turno JAMÁS se
          // pierde al re-editar. El cliente reabre con el modo ingreso apagado
          // y mandaba ES_INGRESO en falso — eso des-marcaba el ingreso ante el
          // REM (ingresos del mes), la estadística y el hito del historial.
          if (esVerdadero(_prev.ES_INGRESO)) datos.ES_INGRESO = true;
        }
        // Si ES de otro episodio no se hereda NADA: ni identidad ni datos
        // clínicos. Que el turno de este paciente arranque limpio es lo único
        // que no puede atribuirle a nadie lo que no hizo.

        // ── 🔑 LA KTM NO SE PIERDE AL REABRIR EL TURNO (Manuel, 20-ago-2026) ──
        //
        // ESTE ES EL BUG QUE ORIGINÓ TODO EL TRABAJO: «en la ficha de papel
        // escriben KTM con nivel, pero no está registrado en RCE». No es que se
        // olviden de anotarla — el sistema se la BORRA.
        //
        // El formulario neutraliza el trío en CADA reapertura (es deliberado:
        // «KTM — ACCIÓN DIARIA: siempre parte sin estado seleccionado», para que
        // nadie herede sin querer la KTM de ayer) y manda las claves presentes
        // pero vacías. Como la fusión de arriba solo repone lo AUSENTE, un turno
        // con KTM realizada nivel 3 y 2 sesiones quedaba en nivel '' y cantidad
        // '' porque un colega reabrió esa evolución para corregir la FiO₂.
        //
        // Medido en la planilla real el 20-ago: 52 filas con nivel presente y el
        // estado apagado — más que las 36 con KTM realizada. 21 de ellas de día,
        // que son las sospechosas de ser KTM verdaderas que perdieron su estado.
        //
        // La regla, decidida por Manuel: si el payload NO DECLARA NINGÚN estado
        // del trío, el turno no está diciendo «no hubo KTM», está diciendo «de
        // esto no opino» — y entonces se conserva lo que ya había. Es el mismo
        // criterio que ya protege a ES_INGRESO cinco líneas más arriba.
        // Para borrar una KTM hay que declararlo (suspendida o no realizada);
        // el silencio ya no borra.
        // 🪤 La comprobación se hace contra el PAYLOAD ORIGINAL (`_declPayload`,
        // calculado arriba antes de fusionar), no contra `datos` ya fusionado:
        // para entonces el estado previo ya se coló por la copia de lo ausente.
        const _KTM_TRIO = ['KTM_REALIZADA', 'KTM_SUSPENDIDA', 'KTM_NO_REALIZADA'];
        const _KTM_SATELITES = ['KTM_NO_RAZON', 'KTM_NO_COMENTARIO', 'KTM_CONTRA_TIPO',
          'KTM_CONTRA_CAT', 'KTM_CONTRA_RAZON', 'KTM_CONTRA_MANUAL', 'KTM_NIVEL_KTR',
          'KTM_ASISTENCIA', 'KTM_TIEMPO_MIN', 'KTM_CANT'];
        const _declPrev = esVerdadero(_prev.KTM_REALIZADA) ||
                          esVerdadero(_prev.KTM_SUSPENDIDA) || esVerdadero(_prev.KTM_NO_REALIZADA);
        if (!_declPayload && _declPrev) {
          // Silencio: se conserva lo que había, entero.
          _KTM_TRIO.concat(_KTM_SATELITES).forEach(function (k) { datos[k] = _prev[k]; });
        } else if (_declPayload) {
          // Declaración: el trío viaja COMPLETO desde el payload. Los estados
          // que no vengan son FALSOS, no heredados — si no, declarar «no
          // realizada» dejaba también la «realizada» del turno anterior y la
          // fila quedaba con dos estados a la vez.
          // Solo se apaga lo que venía HEREDADO en verdadero: escribir `false`
          // sobre un campo que ya estaba vacío cambiaría la fila sin arreglar
          // nada (y rompe el A/B de `guardado_viajes` por una diferencia que no
          // existe).
          _KTM_TRIO.forEach(function (k) {
            if (!(k in _payloadKTM) && esVerdadero(datos[k])) datos[k] = false;
          });
        }
      }

      // PATIENT_ID — ruta única: se toma de la cama; si no existe (episodio sin
      // ingreso formal) se genera UNA vez (el sync final lo fija en la cama).
      // (10-dic-2026) Ya viene resuelto desde la cama más arriba; `.trim()` por si acaso.
      let patientId = String(datos.PATIENT_ID || cama.PATIENT_ID || '').trim();
      if (!patientId) patientId = Utilities.getUuid();
      datos.PATIENT_ID = patientId;
      // 📱 KTR (Diego, 23-nov-2026): cada control de Kaptus del turno cuenta como una KTR. Si el
      // colega además anotó la KTR en el formulario (quien no usa Kaptus), manda el MAYOR de los dos:
      // así no se cuenta doble ni se pierde lo anotado a mano.
      if (typeof kaptusControlesDelTurno === 'function' && datos.PATIENT_ID) {
        const nK = kaptusControlesDelTurno(String(datos.PATIENT_ID), turnoKey);
        const nF = parseInt(datos.RESP_KTR_CANT, 10) || 0;
        if (nK > nF) datos.RESP_KTR_CANT = nK;
      }

      // COD_PACIENTE — de la cama; si falta, se genera desde el nombre.
      let cod = datos.PAC_COD || cama.COD_PACIENTE || '';
      if (!cod && datos.PAC_NOMBRE) cod = _codUnico(generarCodPaciente(datos.PAC_NOMBRE, datos.PAC_EDAD, fecha));
      datos.PAC_COD = cod;

      // Peso ideal si falta
      if (!datos.PAC_PESO_IDEAL || parseFloat(datos.PAC_PESO_IDEAL) <= 0) {
        datos.PAC_PESO_IDEAL = calcularPI(datos.PAC_SEXO, datos.PAC_TALLA) || '';
      }
      // Cálculos respiratorios
      Object.assign(datos, calcularRespiratorio(datos));

      // ── El episodio se baja UNA sola vez por guardado ───────────────────
      // Cuatro bloques necesitan las evoluciones anteriores de esta cama: los
      // contadores de días (VM/VNI/VA), el histórico de BDT, el de test de
      // apnea y la racha de válvula de fonación de la decanulación. Los cuatro
      // corren dentro del MISMO conLock y ANTES de la única escritura a
      // EVOLUCIONES (el repoUpsert de más abajo), así que las cuatro lecturas
      // devolvían por fuerza filas idénticas — en el turno de una decanulación
      // completa eran SIETE bajadas de la hoja para el mismo dato.
      // No es un caché clínico: nace y muere dentro de esta llamada, y se
      // llena solo cuando alguien de verdad lo pide.
      let _evosCamaMemo = null;
      const _evosCama = function () {
        // 🪤 A PROPÓSITO sin filtrar por PATIENT_ID (v5.99 lo intentó y lo
        // quitó el mismo día; ya se había probado y revertido el 6-ago-2026,
        // ver checks/prono_paciente.js): a un paciente al que se le repara la
        // cama y se re-ingresa le toca un pid NUEVO, y el filtro le escondería
        // sus propios días de VM, su BDT y su prono en curso. Lo que sí cambió
        // en la v5.99 es que la fila del anterior ya no se PISA; que sus filas
        // sigan colgando de la cama lo avisa la campana hasta que alguien dé
        // el alta pendiente.
        if (_evosCamaMemo === null) _evosCamaMemo = repoLeerTodos('EVOLUCIONES', 'ID_CAMA', idCama);
        return _evosCamaMemo;
      };

      // Días de estadía / VM / VA
      // MOMENTO real del ingreso (ago-2026, corregido 5-ago): fecha+turno+hora
      // con _tsEventoTurno (mismo mecanismo del ciclo de prono, v5.33) — así un
      // ingreso de turno Noche pasada la medianoche fecha al día SIGUIENTE, como
      // la lista oficial del hospital (BUDA). No agrega ningún campo: la hora
      // (PAC_HORA_INGRESO / «Hora ingreso» del formulario) ya se pedía; antes
      // solo la usaba TS_INGRESO (con _tsDesdeHora, relativo a AHORA — no al
      // turno) y FECHA_INGRESO caía siempre en la fecha del turno sin mirarla.
      // Las fechas de ingreso se corrigen EN MEMORIA sobre `cama`; a la hoja
      // llegan con el sync único del final (que ya las incluye). Los cálculos
      // de aquí abajo leen cama.FECHA_INGRESO / cama.TS_INGRESO ya corregidos.
      const _hFormIng = _horaValida(datos.PAC_HORA_INGRESO);
      // 📅 FECHA DE INGRESO MANUAL (Diego, 11-sep-2026): el formulario manda
      // PAC_FECHA_INGRESO (transitorio, como PAC_RUT: no es columna de
      // EVOLUCIONES) sugerida con la fecha ACTUAL y editable. Con ella el
      // momento de ingreso es fecha + hora escritas, y no la fecha del turno.
      const _fFormIng = /^\d{4}-\d{2}-\d{2}$/.test(String(datos.PAC_FECHA_INGRESO || '')) ? String(datos.PAC_FECHA_INGRESO) : '';
      // 📅 14-dic-2026: ninguna hora de ingreso queda en el futuro; «23:00» escrito a las 02:30 es de anoche.
      const _noFut = function (ts) { return ts && typeof _tsIngresoNoFuturo_ === 'function' ? _tsIngresoNoFuturo_(ts) : ts; };
      const _ingPrevio = String(cama.TS_INGRESO || '') + '|' + String(cama.FECHA_INGRESO || '');
      const _tsIng = _noFut(_fFormIng ? (_fFormIng + ' ' + (_hFormIng || _horaAhora()))
                               : (_hFormIng ? _tsEventoTurno(fecha, turno, _hFormIng) : ''));
      if (esVerdadero(datos.ES_INGRESO) && _fFormIng && !coordCampoCorregido(cama, 'FECHA_INGRESO')) {
        // El ingreso escribe el momento tal cual lo declaró el colega.
        cama.FECHA_INGRESO = _tsFecha(_tsIng);
        cama.TS_INGRESO = _tsIng;
      }
      if (!cama.FECHA_INGRESO) {
        // Episodio sin fecha de ingreso (paciente cargado sin ingreso formal):
        // se ancla al primer turno evolucionado para que los días no queden '?'.
        cama.FECHA_INGRESO = _tsIng ? _tsFecha(_tsIng) : fecha;
      }
      // 🔧 Las DOS PUERTAS escriben los filtros (Diego, 14-sep-2026) y manda
      // la ÚLTIMA EDICIÓN: si la lista de ventiladores cambió una fecha
      // después de que este panel se abrió y el colega no tocó ese campo, la
      // fecha de la cama es la buena y se corrige AQUÍ, en el payload, para
      // que la fila del turno y la cama digan lo mismo. Ver el porqué de «no
      // la fecha mayor» en la función.
      _dispAplicarUltimaEdicion(datos, cama, _dispOrigPayload);
      if (!cama.TS_INGRESO) {
        cama.TS_INGRESO = _tsIng || _tsAhora();
        // 📅 14-dic-2026: sin hora declarada, «ahora» no puede quedar DESPUÉS del turno que se está escribiendo
        // (dejaría fuera de la hospitalización lo medido en ese mismo turno).
        if (!_tsIng && typeof turnoLogicoServidor === 'function' && _tsInicioTurno(fecha, turno) && turnoLogicoServidor(hoyISO(), _horaAhora()).turnoKey !== turnoKey &&
            cama.TS_INGRESO > _tsInicioTurno(fecha, turno)) cama.TS_INGRESO = _tsInicioTurno(fecha, turno);
      } else if (_hFormIng && _hFormIng !== _tsHora(cama.TS_INGRESO)
                 && !coordCampoCorregido(cama, 'FECHA_INGRESO')) {
        // Corrección a mano: se conserva el día del momento ya guardado.
        //
        // ARRASTRE (D7, ago-2026): si la coordinación ya corrigió la fecha de
        // ingreso, el turno la HEREDA y no la pisa — «normalmente no se
        // modifica, así que no debería poder modificarla» (Manuel, 18-ago).
        // Sin esta guardia, la corrección de un egresado de 28 días duraba
        // hasta que alguien guardara el turno siguiente con otra hora.
        cama.TS_INGRESO = _tsFecha(cama.TS_INGRESO) + ' ' + _hFormIng;
      }
      // También se endereza uno futuro que ya estaba guardado; la fecha va con su hora.
      if (_noFut(cama.TS_INGRESO) !== cama.TS_INGRESO && !coordCorrecciones(cama).some(function (x) { return x && x.c === 'FECHA_INGRESO' && x.f !== 'CELULAR'; })) {
        cama.TS_INGRESO = _noFut(cama.TS_INGRESO);
        if (String(_statISO(cama.FECHA_INGRESO)) > _tsFecha(cama.TS_INGRESO)) cama.FECHA_INGRESO = _tsFecha(cama.TS_INGRESO);
      }
      // Una hora futura que este guardado escribe se rechaza aquí, antes de la primera escritura. Una que ya estaba
      // guardada no frena el turno: no sirve de piso y la corrige Coordinación.
      if (cama.TS_INGRESO > _tsAhora() && typeof _msgIngresoFuturo_ === 'function' &&
          (cama.TS_INGRESO !== _ingPrevio.split('|')[0] || (esVerdadero(datos.ES_INGRESO) && cama.TS_INGRESO === _tsIng))) {
        return err(_msgIngresoFuturo_(cama.TS_INGRESO), ERR.VALIDACION);
      }
      const _escrito = typeof _tsIngresoNoFuturo_ !== 'function' ? '' : _fFormIng && esVerdadero(datos.ES_INGRESO) ? _fFormIng : _statISO(_ingPrevio.split('|')[1]);
      const _avisoIng = _escrito && _tsFecha(cama.TS_INGRESO) < _escrito && _noFut(_escrito + ' ' + _tsHora(cama.TS_INGRESO)) === cama.TS_INGRESO
        ? 'La hora de ingreso es de anoche: quedó el ' + cama.TS_INGRESO.slice(8, 10) + '/' + cama.TS_INGRESO.slice(5, 7) + ' a las ' + _tsHora(cama.TS_INGRESO) + '.' : '';
      if (esVerdadero(datos.ES_INGRESO) && typeof _fijarTurnoIngreso_ === 'function') _fijarTurnoIngreso_(cama, fecha, turno, datos.PLAN_FIRMA_KINE);
      // Cambió el ingreso: lo medido a este paciente que había quedado afuera vuelve al espejo.
      if (_ingPrevio !== '|' && _ingPrevio !== String(cama.TS_INGRESO || '') + '|' + String(cama.FECHA_INGRESO || '') && typeof _espejoRecalculado_ === 'function') {
        Object.assign(cama, _espejoRecalculado_(cama));
      }
      // 📅 14-dic-2026 (Manuel): lo medido fuera de la hospitalización no se guarda. Se revisa AQUÍ, con el ingreso ya
      // corregido y antes de la primera escritura: el formulario queda abierto con todo y dice por qué.
      if (typeof _fueraDeHospitalizacion_ === 'function') {
        const _mide = _evalQueMide_(datos);
        const _fr = _mide.length ? _fueraDeHospitalizacion_(cama, fecha, turno) : '';
        if (_fr) return err(_msgFueraDeRango_(_fr, cama, fecha, turno, _mide.join(', ')), ERR.VALIDACION);
      }
      if (cama.FECHA_INGRESO) {
        // ── DÍAS: EL MISMO NÚMERO QUE LA LISTA OFICIAL (BUDA) ──────────────
        // (ago-2026, decisión de Diego con la «Lista de hospitalizados» a la
        // vista.) La unidad suma UN día de estadía por cada día de CALENDARIO
        // y el día de ingreso es Día 0. Verificado contra la lista del
        // 3-ago-2026: las 17 camas cuadran con `hoy − fecha de ingreso`.
        //
        // OJO — esto REVIERTE los bloques de 24 h de la v5.19. Aquella se
        // construyó sobre un supuesto equivocado (que BUDA contaba por
        // bloques); en realidad cuenta por calendario, así que la app se
        // despegaba hasta en un día del papel que el equipo lee en la reunión.
        // Si alguna vez se quiere volver al tiempo transcurrido real, la hora
        // sigue guardada en TS_INGRESO: es un dato, no se perdió.
        //
        // Se cuenta contra LA FECHA DEL TURNO (regla afinada por Diego,
        // 4-ago 01:00, en pleno turno de noche): la hoja de registro del
        // turno noche del 3 PERTENECE al día 3 — sus días no se adelantan a
        // medianoche; «se actualizan en la mañana, al cambio de turno, y
        // aparece una planilla nueva limpia». La TARJETA DE CAMA, en cambio,
        // es «lo real en vivo» y cuenta contra el reloj (svc_camas/index):
        // que a las 02:00 difieran en 1 es A PROPÓSITO — la cama muestra lo
        // que pasa, el registro es la referencia de fecha del turno.
        // OJO: NO usar _fechaEfectivaTurno aquí (se probó y se revirtió esa
        // misma noche); la fecha efectiva sigue vigente SOLO para los relojes
        // de dispositivos (v5.20) y el fechado de eventos rápidos.
        datos.DIA_ESTADIA = diasEntre(cama.FECHA_INGRESO, fecha);

        // ── VM · VNI · VA: DÍAS POR TRAMOS, ACUMULADOS Y SIN SOLAPARSE ─────
        // (ago-2026, hallazgo de Diego con María del Carmen: su estadística
        // manual sumaba VM 8 + VNI 7 = 15 días en una estadía de 13, porque el
        // día de cada transición se contaba para LOS DOS soportes.)
        //
        // REGLA: cada TRAMO de soporte aporta diasEntre(inicio, fin). El día
        // de la transición pertenece al soporte SALIENTE (el turno que extuba
        // aún estuvo ventilado) y es el Día 0 del entrante. Así los tramos
        // consecutivos SUMAN EXACTO la estadía — imposible el día doble y
        // imposible el día perdido.
        //
        // Cómo se calcula sin recorrer tramos: si el turno TIENE el soporte
        // (estado inicial o final), su valor = BASE + días del tramo abierto,
        // donde BASE es el valor CONGELADO de la última evolución del episodio
        // que terminó SIN ese soporte (= la suma de todos los tramos cerrados).
        // Si el turno NO lo tiene, hereda el valor congelado del turno previo.
        // El congelado emerge solo: al salir del soporte el número queda quieto
        // y al REINGRESAR (reintubación, nueva VNI) los tramos anteriores no se
        // pierden — antes la reintubación reiniciaba el contador a cero.
        const _sopT = datos.VENT_SOPORTE_FINAL || datos.VENT_SOPORTE;
        const _vaT  = datos.VENT_VIA_AEREA_FINAL || datos.VENT_VIA_AEREA;
        const _esVA = function (x) { return x && String(x) !== 'Natural'; };
        // Episodio ANTERIOR a este turno, del más reciente al más antiguo.
        const _epiPrev = _evosCama()
          .filter(function (x) {
            return String(x.PATIENT_ID) === String(patientId) &&
                   String(x.TURNO_KEY || '') < String(turnoKey);
          })
          .sort(function (a, b) { return String(b.TURNO_KEY).localeCompare(String(a.TURNO_KEY)); });
        // ⏱️ VM por bloques de 24 h (Diego, 11-sep-2026): el tramo ABIERTO de
        // la VM se mide desde el momento de inicio del soporte (hora de ingreso
        // si llegó ventilado, hora de intubación si no) hasta la hora en que
        // parte este turno. Los tramos cerrados siguen viniendo del congelado.
        const _tsRefTurno = _tsInicioTurno(fecha, turno);
        const _contadorTramos = function (campo, enS, terminoSinS, fInicioTramo, tsInicioTramo) {
          if (!enS) {   // sin el soporte: hereda el congelado (0 si nunca lo tuvo)
            return _epiPrev.length ? (parseInt(_epiPrev[0][campo], 10) || 0) : 0;
          }
          let base = 0, huboSalida = false;   // tramos cerrados = congelado de la última evolución fuera del soporte
          for (let i = 0; i < _epiPrev.length; i++) {
            if (terminoSinS(_epiPrev[i])) { base = parseInt(_epiPrev[i][campo], 10) || 0; huboSalida = true; break; }
          }
          let ini = fInicioTramo;
          // Nunca salió del soporte en todo el episodio ⇒ el tramo viene desde
          // la PRIMERA evolución, aunque el reloj de la cama se haya
          // re-estampado en el camino (p. ej. TOT → Full Face reestampa la
          // fecha de inicio de VA sin que la vía aérea dejara de ser artificial).
          if (!huboSalida && _epiPrev.length) {
            const f0 = String(_epiPrev[_epiPrev.length - 1].FECHA || '').slice(0, 10);
            if (f0 && (!ini || f0 < ini)) ini = f0;
          }
          if (campo === 'DIAS_VM' && vmPorHoras() && tsInicioTramo && ini === fInicioTramo) {
            return base + diasVMReloj(tsInicioTramo, ini, _tsRefTurno, fecha);
          }
          return base + Math.max(0, diasEntre(ini, fecha) || 0);
        };
        // Inicio del tramo abierto: el reloj de la cama si la cama YA está en
        // ese soporte; si la transición ocurre EN ESTE turno (la cama aún dice
        // el soporte anterior), el tramo parte hoy — Día 0.
        const _finalSop = function (x) { return String(x.VENT_SOPORTE_FINAL || x.VENT_SOPORTE || ''); };
        const _finalVa  = function (x) { return String(x.VENT_VIA_AEREA_FINAL || x.VENT_VIA_AEREA || ''); };
        // Llegó VENTILADO al ingreso (sin intubación en este turno): el tramo
        // parte en el momento de ingreso escrito, que ya está en `cama` (11-sep).
        const _ingVent = esVerdadero(datos.ES_INGRESO) && _ingresoEscrito(datos) && String(datos.VENT_SOPORTE) === 'VM' &&
          !_horaValida(datos.INTUB_HORA) && !_horaValida(datos.REINTUB_HORA) && !!cama.FECHA_INGRESO;
        datos.DIAS_VM = _contadorTramos('DIAS_VM',
          String(datos.VENT_SOPORTE) === 'VM' || String(_sopT) === 'VM',
          function (x) { return _finalSop(x) !== 'VM'; },
          String(cama.SOPORTE) === 'VM' ? cama.FECHA_INICIO_SOPORTE : (_ingVent ? cama.FECHA_INGRESO : fecha),
          String(cama.SOPORTE) === 'VM' ? (cama.TS_INICIO_SOPORTE || '') : (_ingVent ? (cama.TS_INGRESO || '') : ''));
        // VNI manda el SOPORTE registrado, nunca la interfaz: la mascarilla
        // sola (Full Face/Oronasal en oxigenoterapia o CNAF) no es VNI.
        datos.DIAS_VNI = _contadorTramos('DIAS_VNI',
          String(datos.VENT_SOPORTE) === 'VNI' || String(_sopT) === 'VNI',
          function (x) { return _finalSop(x) !== 'VNI'; },
          String(cama.SOPORTE) === 'VNI' ? cama.FECHA_INICIO_SOPORTE : fecha);
        datos.DIAS_VA = _contadorTramos('DIAS_VA',
          _esVA(datos.VENT_VIA_AEREA) || _esVA(_vaT),
          function (x) { return !_esVA(_finalVa(x)); },
          _esVA(cama.VIA_AEREA) ? cama.FECHA_INICIO_VA : fecha);
      }

      // BDT (test de azul) — repetible: cada resultado marcado en el turno se
      // acumula en BDT_JSON del episodio y BDT_ULTIMO refleja el más reciente.
      const bdtRes = esVerdadero(datos.EVAL_T_BDT_POS) ? '+' : (esVerdadero(datos.EVAL_T_BDT_NEG) ? '-' : '');
      if (bdtRes) {
        // Continuidad del histórico: fila de este turno (la que la fusión ya
        // trajo — volver a pedirla era otra bajada de la hoja) o turno previo.
        let base = _prev;
        if (!base || !base.BDT_JSON) {
          const rp = obtenerEvolucionPrevia(idCama, turnoKey, _evosCama());
          if (rp.ok && rp.data) base = rp.data;
        }
        let hist = [];
        try { hist = JSON.parse((base && base.BDT_JSON) || '[]') || []; } catch (e) {}
        // idempotente por turno: reemplaza el registro de este mismo turnoKey
        hist = hist.filter(function (h) { return h && h.turnoKey !== turnoKey; });
        hist.push({ turnoKey: turnoKey, fecha: fecha, resultado: bdtRes });
        datos.BDT_JSON = JSON.stringify(hist);
        datos.BDT_ULTIMO = bdtRes + ' (' + fecha + ')';
      }

      // Test de apnea — repetible (mismo patrón que BDT)
      const apRes = String(datos.APNEA_TEST || '').trim();
      if (apRes) {
        let baseA = _prev;
        if (!baseA || !baseA.APNEA_JSON) {
          const rpa = obtenerEvolucionPrevia(idCama, turnoKey, _evosCama());
          if (rpa.ok && rpa.data) baseA = rpa.data;
        }
        let histA = [];
        try { histA = JSON.parse((baseA && baseA.APNEA_JSON) || '[]') || []; } catch (e) {}
        histA = histA.filter(function (h) { return h && h.turnoKey !== turnoKey; });
        histA.push({ turnoKey: turnoKey, fecha: fecha, resultado: apRes });
        datos.APNEA_JSON = JSON.stringify(histA);
        datos.APNEA_ULTIMO = apRes + ' (' + fecha + ')';
      }

      // Horas con válvula de fonación (para la frase de la decanulación):
      // racha consecutiva de turnos previos + el propio turno si va con válvula.
      if (esVerdadero(datos.DECAN_OCURRIO)) {
        const rp2 = obtenerEvolucionPrevia(idCama, turnoKey, _evosCama());
        let hrs = (rp2.ok && rp2.data && rp2.data._VFON_HORAS) ? rp2.data._VFON_HORAS : 0;
        if (String(datos.VENT_MODO) === 'Válvula de fonación' || esVerdadero(datos.VFON_USADA)) hrs += 12;
        datos._VFON_HORAS = hrs;   // transitorio: no es columna
      }

      // Ciclo de prono: sella el momento real y, al supinar, cierra la cuenta.
      // Le viaja el episodio SOLO si ya se bajó en este guardado (que es lo
      // normal); si no, _pronoSellarCiclo lo pide por su cuenta y únicamente en
      // el caso en que de verdad lo mira (supinación sin pronación del turno).
      _pronoSellarCiclo(idCama, turnoKey, fecha, turno, datos, _evosCamaMemo);

      // ── Normalización del trío de KTM (20-ago-2026) ──────────────────────
      // Se NORMALIZA, no se rechaza: bloquear una evolución por un nivel
      // heredado dejaría al turno sin poder guardar, y de noche sin salida
      // desde la pantalla (la tarjeta está oculta). Ver `validarKTM`.
      //
      // · Nivel sin estado, o con la KTM suspendida / no realizada, es un
      //   FÓSIL: el formulario no limpia `fKTMniv` al cambiar de estado, así
      //   que el número de ayer sobrevive a una KTM que no se hizo. Medido:
      //   52 filas así en la planilla real. Se vacía.
      // · La cantidad se acota aquí porque el servidor no lo hacía en ninguna
      //   parte: por API entraba cualquier número al REM.
      (function () {
        const hecha = esVerdadero(datos.KTM_REALIZADA);
        const otra  = esVerdadero(datos.KTM_SUSPENDIDA) || esVerdadero(datos.KTM_NO_REALIZADA);
        // Solo se toca lo que TIENE contenido: escribir '' sobre un campo que ya
        // estaba vacío cambiaría la fila sin arreglar nada, y hace fallar el A/B
        // de `guardado_viajes` por una diferencia que no existe.
        if (!hecha) {
          if (String(datos.KTM_NIVEL_KTR || '') !== '') datos.KTM_NIVEL_KTR = '';
          if (String(datos.KTM_CANT || '') !== '') datos.KTM_CANT = '';
        } else {
          datos.KTM_CANT = _ktmCantidad(datos.KTM_CANT);
        }
      })();

      // PVE superada SIN extubar (tanda 2a): el candado también en la escritura.
      // Con la marca puesta no puede quedar NADA de extubación en la fila —
      // ni la hora ni el soporte post-extubación—, venga de donde venga.
      if (esVerdadero(datos.PVE_SUP_SIN_EXT)) {
        datos.EXT_OCURRIO = false; datos.EXT_HORA = ''; datos.EXT_TS = ''; datos.EXT_TIPO = '';
        datos.EXT_PE_MODO = ''; datos.EXT_POST_DET = '';
      } else if ('PVE_SUP_SIN_EXT' in datos) {
        datos.PVE_SUP_SIN_EXT_RAZ = '';   // volver a «Sí, se extubó» no deja residuos
      }

      // Texto clínico: el de la PANTALLA (cliente) si vino; si no, se genera.
      datos.TEXTO_GENERADO = _textoCliente || generarTextoEvolucion(datos);
      // Respaldo del motor: si el cliente no lo trae (API sin navegador) y no
      // hubo edición manual, el oficial ES la salida del motor.
      datos.TEXTO_AUTO = _textoAutoCli || (_textoManualCli ? '' : datos.TEXTO_GENERADO);
      datos.TEXTO_MANUAL = _textoManualCli;
      // Las etiquetas solo valen si acompañan al TEXTO_AUTO que las produjo: si
      // este re-guardado no las trae, se descartan las de la fila previa (que
      // corresponden a otra generación) en vez de dejarlas desalineadas.
      datos.TEXTO_BLOQUES = _textoAutoCli ? _textoBloquesCli : '';

      // Procedimientos del turno
      let procs = [];
      if (datos.PROC_JSON) { try { procs = JSON.parse(datos.PROC_JSON) || []; } catch (e) {} }
      if (!Array.isArray(procs)) procs = [];
      if (datos.PROC_RESUMEN === undefined) datos.PROC_RESUMEN = procs.join(', ');
      if (datos.PROC_CANTIDAD === undefined) datos.PROC_CANTIDAD = procs.length;

      // Construir la fila de evolución (metadatos e identidad mandan)
      const evo = Object.assign({}, datos, {
        ID_EVOLUCION: idEvolucion, ID_CAMA: idCama, PATIENT_ID: patientId, COD_PACIENTE: cod,
        TURNO_KEY: turnoKey, FECHA: fecha, TURNO: turno, TIMESTAMP: ahoraTS(),
        AUTOR_EMAIL: ctx.email || '', PLAN_FIRMA_KINE: datos.PLAN_FIRMA_KINE || ctx.firma || '',
      });

      const accion = repoUpsertEnFila('EVOLUCIONES', filaEvo, evo);
      const esNuevo = (accion === 'crear');

      // Hito de ingreso — solo en la primera escritura. Viaja en el MISMO lote
      // que los hitos de procedimientos (una inserción, un solo cache).
      const hitosExtra = [];
      if (esVerdadero(evo.ES_INGRESO) && esNuevo) {
        hitosExtra.push({
          tipo: 'ingreso',
          texto: 'Ingreso UCI. Dx: ' + (evo.PAC_DIAGNOSTICO || evo.PAC_NOMBRE || 'Sin especificar'),
          autor: evo.PLAN_FIRMA_KINE, autorEmail: ctx.email || '',
        });
      }

      // 📌 NOTA DEL TURNO → hito en la línea de tiempo (Diego, 2-sep-2026).
      // La nota YA era el texto libre propio de ese turno: no se hereda al
      // siguiente y entra a la evolución como «Nota: …». Lo único que le
      // faltaba era dejar rastro en el historial, que era el motivo original
      // de los «eventos manuales» — así que no hizo falta un bloque nuevo en
      // el formulario, solo darle salida a lo que ya se escribe.
      // Tipo 'nota': el cliente YA tenía su color reservado (ámbar) y su
      // filtro en la pestaña de eventos; y está en _TIPOS_HITO_AUTO para que
      // al re-guardar se REEMPLACE en vez de duplicarse.
      const _notaTurno = String(evo.PLAN_NOTA_TURNO || '').trim();
      if (_notaTurno) {
        hitosExtra.push({
          tipo: 'nota',
          texto: '📌 Nota: ' + (_notaTurno.length > 220 ? _notaTurno.slice(0, 219) + '…' : _notaTurno),
          autor: evo.PLAN_FIRMA_KINE, autorEmail: ctx.email || '',
        });
        // 📨 Y al buzón (v5.91). El hito de arriba se REEMPLAZA al re-guardar;
        // el buzón es de solo agregar: la nota re-guardada idéntica no se
        // duplica, y la CAMBIADA entra como fila nueva sin pisar la anterior
        // (regla de Diego, 4-sep-2026).
        if (typeof notifRegistrar === 'function') {
          notifRegistrar({ tipo: 'nota', titulo: '📌 Nota del turno — cama ' + idCama,
            detalle: _notaTurno, refCama: idCama, autor: String(evo.PLAN_FIRMA_KINE || ''),
            origenId: String(evo.ID_EVOLUCION || (idCama + '|' + turnoKey)) });
        }
      }

      /* 🗂️ EVENTOS DE VÍA AÉREA COMO FUENTE DE VERDAD (rama episodio/turno,
         11-sep-2026). El hito de cada evento nace del procedimiento, como
         siempre, pero ahora lleva su DETALLE estructurado (hora, tipo, «queda
         con», motivo) en DATOS_JSON: es lo que la casilla EXT_OCURRIO de la
         fila del turno no podía contar. La fila del turno SIGUE escribiendo sus
         columnas (REM, estadística y entrega no cambian de fuente). */
      const _vv = function (k) { return evo[k] == null ? '' : String(evo[k]); };
      const datosPorProc = {};
      if (esVerdadero(evo.EXT_OCURRIO)) {
        const _dx = { evento: 'extubacion', hora: _vv('EXT_HORA'), ts: _vv('EXT_TS'), tipo: _vv('EXT_TIPO'),
          motivo: _vv('EXT_MOTIVO'), pve: _vv('PVE_VAL'), pveResultado: _vv('PVE_RESULTADO'),
          quedaVA: _vv('EXT_PE_VA'), quedaSop: _vv('EXT_PE_SOP'), quedaModo: _vv('EXT_PE_MODO'),
          firma: _vv('PLAN_FIRMA_KINE') };
        ['EXTUBACIÓN C/PROTOCOLO', 'EXTUBACIÓN S/PROTOCOLO', 'AUTOEXTUBACIÓN', 'EXTUBACIÓN ACCIDENTAL'].forEach(function (k) { datosPorProc[k] = _dx; });
      }
      if (esVerdadero(evo.INTUB_OCURRIO)) {
        datosPorProc['INTUBACIÓN'] = { evento: 'intubacion', hora: _vv('INTUB_HORA'), totN: _vv('INTUB_TOT_N'), totCm: _vv('INTUB_TOT_CM'),
          sopPrevio: _vv('INTUB_SOP_PREVIO'), detalle: _vv('INTUB_DET'), firma: _vv('PLAN_FIRMA_KINE') };
      }
      if (esVerdadero(evo.EXT_REINTUB)) {
        datosPorProc['REINTUBACIÓN'] = { evento: 'reintubacion', hora: _vv('REINTUB_HORA'), razon: _vv('EXT_REINTUB_RAZ'), n: _vv('N_REINTUB'),
          totN: _vv('REINTUB_TOT_N'), totCm: _vv('REINTUB_TOT_CM'), modo: _vv('REINTUB_MODO'), firma: _vv('PLAN_FIRMA_KINE') };
      }
      if (esVerdadero(evo.TQT_OCURRIO)) {
        datosPorProc['TQT'] = { evento: 'tqt', hora: _vv('TQT_HORA'), tecnica: _vv('TQT_TECNICA'), tipo: _vv('VENT_TQT_TIPO'),
          calibre: _vv('VENT_TQT_CALIBRE'), detalle: _vv('TQT_DET'), firma: _vv('PLAN_FIRMA_KINE') };
      }
      if (esVerdadero(evo.MUE_REALIZADAS)) {
        let _tipos = []; try { _tipos = JSON.parse(String(evo.MUE_TIPOS_JSON || '[]')) || []; } catch (e) { _tipos = []; }
        datosPorProc['CULTIVO DE SECRECIONES'] = { evento: 'cultivo', hora: _vv('MUE_HORA_TOMA'), tipos: _tipos,
          conATB: esVerdadero(evo.MUE_CON_ATB), objetivo: _vv('RESP_CULT_OBJ'), resultado: _vv('EX_CULT_RESULTADO'), firma: _vv('PLAN_FIRMA_KINE') };
      }
      if (esVerdadero(evo.DECAN_OCURRIO)) {
        datosPorProc['DECANULACIÓN'] = { evento: 'decanulacion', hora: _vv('DECAN_HORA'), tipo: _vv('DECAN_TIPO'),
          quedaDisp: _vv('DECAN_QUEDA_DISP'), quedaFlujo: _vv('DECAN_QUEDA_FLUJO'), quedaSpo2: _vv('DECAN_QUEDA_SPO2'),
          detalle: _vv('DECAN_DET'), firma: _vv('PLAN_FIRMA_KINE') };
      }
      // La salida con RAZÓN ESCRITA: la vía aérea cambió sin evento y el colega
      // explicó por qué. No es una columna de EVOLUCIONES: vive en el hito.
      const _transMotivo = String(datos.TRANS_MOTIVO || '').trim();
      if (_transMotivo && cama && cama.VIA_AEREA) {
        const _vaSale = String(evo.VENT_VIA_AEREA_FINAL || evo.VENT_VIA_AEREA || '');
        if (_vaSale && _vaSale !== String(cama.VIA_AEREA)) {
          hitosExtra.push({ tipo: 'via_aerea',
            texto: '⚠️ Vía aérea ' + cama.VIA_AEREA + ' → ' + _vaSale + ' sin evento declarado: «' +
                   (_transMotivo.length > 160 ? _transMotivo.slice(0, 159) + '…' : _transMotivo) + '»',
            autor: evo.PLAN_FIRMA_KINE, autorEmail: ctx.email || '',
            datos: { evento: 'transicion_sin_evento', de: String(cama.VIA_AEREA), a: _vaSale, motivo: _transMotivo, firma: _vv('PLAN_FIRMA_KINE') } });
        }
      }

      /* 📌 ANOTACIONES DEL TURNO (v5.97, Diego 5-sep-2026): hechos SIN
         estadística que sí se narran — el «Otro» del ➕ pero desde el
         formulario. Cada una deja su hito tipo 'nota' (tipo auto: el
         re-guardado los regenera, no los duplica) y JAMÁS toca
         PROCEDIMIENTOS. */
      try {
        (JSON.parse(String(evo.ANOTACIONES_JSON || '[]')) || []).forEach(function (a) {
          const _t = String((a && a.t) || '').trim(); if (!_t) return;
          const _h = String((a && a.h) || '').trim();
          hitosExtra.push({ tipo: 'nota',
            texto: '📌 ' + (_t.length > 200 ? _t.slice(0, 199) + '…' : _t) + (_h ? ' (' + _h + ')' : ''),
            autor: evo.PLAN_FIRMA_KINE, autorEmail: ctx.email || '' });
        });
      } catch (e) { /* un JSON malo no tumba el guardado */ }

      // Procedimientos (filas) + hitos automáticos
      // UN evento por ciclo prono→supino (ago-2026, Bloque C de Diego): la
      // SUPINACIÓN no entra a PROCEDIMIENTOS — la estadística contaría DOS
      // eventos por un solo ciclo. El ciclo lo representa la fila del PRONO y
      // el total de horas queda sellado en PRONO_HORAS al supinar. La TIMELINE
      // sí recibe el hito de supino (lista completa), porque el historial
      // narra maniobras, no cuenta eventos.
      const procsStats = procs.filter(function (p) { return !/^SUPINACI/i.test(String(p)); });
      _guardarProcedimientosInterno(idEvolucion, idCama, patientId, fecha, turno, procsStats, ctx.email);
      const timelineJson = _timelineDelGuardado(idCama, fecha, turno, procs, evo.PLAN_FIRMA_KINE, ctx.email, patientId, hitosExtra, datosPorProc);

      // Sincronizar el snapshot de la cama: la ÚNICA escritura a CAMAS_ESTADO
      // del guardado (lleva también las fechas de ingreso corregidas arriba y
      // el cache de la línea de tiempo recién armado).
      // Cooperación, PS y dinamometría no tienen fecha: lo que este turno solo HEREDA sigue si hay un registro propio.
      if (typeof _espejoSinRespaldo_ === 'function') {
        const _hereda = [['ULT_DINAMO', 'EVAL_T_DINAMO'], ['ULT_COOP', 'SED_COOPERACION'], ['ULT_PS', 'VENT_PS']]
          .filter(function (p) { return _hayDato_(cama[p[0]]) && !_hayDato_(evo[p[1]]); }).map(function (p) { return p[0]; });
        if (_hereda.length) _espejoSinRespaldo_(cama, _evosCama, _dinamoPropio_(), _hereda).forEach(function (k) { cama[k] = ''; });
      }
      _syncCamaDesdeEvolucion(idCama, cama, evo, turno, turnoKey, fecha, patientId, filaCama, timelineJson);

      // 🗂️ Lo que este turno MIDIÓ pasa a la serie fechada del episodio con la
      // firma del turno (rama episodio/turno). No hereda nada: un valor
      // presente en el payload es una medición de HOY.
      try { if (typeof _evalDesdeEvolucion === 'function') _evalDesdeEvolucion(evo, idCama, idEvolucion, ctx); }
      catch (e) { console.warn('_evalDesdeEvolucion:', e.message); }

      // Reintubación desde el bloque EXT_* (le viaja el lector perezoso del
      // episodio: si el EXT_TS hay que buscarlo hacia atrás, no re-baja la hoja)
      if (esVerdadero(evo.EXT_REINTUB)) {
        try { _registrarReintubacion(evo, idCama, idEvolucion, fecha, turno, ctx, _evosCama); }
        catch (e) { console.warn('_registrarReintubacion:', e.message); }
      }

      SpreadsheetApp.flush();
      // El resumen del AUDIT_LOG dice si la fila nació aparte por una rotación
      // sin alta: es la huella que después busca auditoriaIntegridad().
      const _accion = esNuevo ? (_ubic.ajena ? 'crear (fila aparte: la cama rotó sin alta)' : 'crear') : 'actualizar';
      return ok({ avisoIngreso: _avisoIng, idEvolucion, idCama, patientId, turnoKey, accion: _accion, entidad: 'EVOLUCIONES', TEXTO_GENERADO: evo.TEXTO_GENERADO || '' });
    } catch (e) { return err('guardarEvolucion: ' + e.message, ERR.INTERNO, e); }
  });
}

// Sincroniza CAMAS_ESTADO con el último turno (datos del paciente + snapshot por turno).
// `filaCama` y `timelineJson` (opcionales, Ola 4): con la fila conocida la
// escritura es UN setValues sin relectura — válido porque el guardado corre
// entero dentro del lock y nada mueve filas de CAMAS_ESTADO en el camino.
// Sin ellos (anularEvento) se comporta como siempre: repoActualizar clásico
// y el cache de timeline no se toca.
function _syncCamaDesdeEvolucion(idCama, cama, evo, turno, turnoKey, fecha, patientId, filaCama, timelineJson) {
  // 📅 El espejo no arrastra evaluaciones del paciente anterior ni copia las de un turno fuera de rango (14-dic-2026).
  if (typeof _espejoVigente_ === 'function') {
    cama = _espejoVigente_(Object.assign({}, cama, { OCUPADA: true }));
    if (_fueraDeHospitalizacion_(cama, fecha, turno)) evo = Object.assign({}, evo, { EVAL_T_MRC: '', EVAL_T_FSS: '', EVAL_T_PIM: '', EVAL_T_DINAMO: '' });
  }
  const esIngreso = esVerdadero(evo.ES_INGRESO);
  const val = (a, b) => (a !== undefined && a !== null && a !== '') ? a : (b || '');

  // Estado con el que TERMINA el turno: si hubo un evento de vía aérea, la cama
  // (y el turno siguiente) deben partir de ahí, no del estado previo con el que
  // el paciente llegó al turno. El previo queda guardado en las columnas VENT_*.
  const vaFin  = evo.VENT_VIA_AEREA_FINAL || evo.VENT_VIA_AEREA || '';
  const sopFin = evo.VENT_SOPORTE_FINAL || evo.VENT_SOPORTE || '';
  const modoFin = evo.VENT_MODO_FINAL || evo.VENT_MODO || '';
  // Fecha de inicio de soporte: se reinicia si cambia el tipo (Ambiente↔VM↔VNI).
  const sopNew = sopFin || cama.SOPORTE || 'Ambiente';
  const sopAnt = cama.SOPORTE || '';
  const esVent = (sopNew === 'VM' || sopNew === 'VNI');
  let fechaSoporte, horaSoporte;
  // ARRASTRE (D7): una fecha corregida por la coordinación no la pisa el turno.
  // Pero si CAMBIA el tipo de soporte hay un tramo clínico nuevo de verdad
  // (VM→VNI→VM), y entonces la marca se suelta: congelarla ahí sería peor que
  // el error original, porque el contador arrancaría en una fecha que ya no
  // describe este tramo.
  // Se sueltan EN MEMORIA y viajan en el sync único del final: este guardado
  // ya está medido al viaje (Ola 4) y no admite una escritura suelta más.
  const _sopCorregido = coordCampoCorregido(cama, 'FECHA_INICIO_SOPORTE');
  const _vaCorregidoPrev = coordCampoCorregido(cama, 'FECHA_INICIO_VA');
  let _marcasSueltas = null;
  if (!esVent) { fechaSoporte = cama.FECHA_INICIO_SOPORTE || ''; horaSoporte = cama.TS_INICIO_SOPORTE || ''; }
  else if (_sopCorregido && sopNew === sopAnt) {
    fechaSoporte = cama.FECHA_INICIO_SOPORTE; horaSoporte = cama.TS_INICIO_SOPORTE || '';
  }
  else if (sopNew !== sopAnt || !cama.FECHA_INICIO_SOPORTE) {
    // Arranca (o se reinicia) el contador: se guarda también la HORA para que
    // los días de VM cuenten bloques de 24 h reales. La hora del evento manda
    // (intubación/reintubación/TQT); si no hay, la del registro.
    fechaSoporte = fecha;
    horaSoporte = _tsDesdeHora(_horaValida(evo.INTUB_HORA) || _horaValida(evo.REINTUB_HORA) || _horaValida(evo.TQT_HORA)) || _tsAhora();
    // Llegó ventilado: el reloj de la VM es el momento de INGRESO (fecha y
    // hora escritas), no la fecha del turno ni la hora del registro.
    if (esIngreso && cama.TS_INGRESO && _ingresoEscrito(evo) && !_horaValida(evo.INTUB_HORA) && !_horaValida(evo.REINTUB_HORA) && !_horaValida(evo.TQT_HORA)) {
      fechaSoporte = _tsFecha(cama.TS_INGRESO) || fechaSoporte; horaSoporte = cama.TS_INGRESO;
    }
  } else { fechaSoporte = cama.FECHA_INICIO_SOPORTE; horaSoporte = cama.TS_INICIO_SOPORTE || ''; }

  // Fecha de inicio de vía aérea: se reinicia si cambia el TIPO de vía aérea
  // (condicionante v1 #2 — "cambio de vía aérea recalcula días"). "Vía externa
  // previa" (condicionante #3) pliega los días previos hacia atrás en el ancla,
  // para que el contador arranque contando esos días ya transcurridos.
  // Salida de VM este turno (weaning/extubación): descarta el circuito
  const dejaVM = (sopAnt === 'VM' && sopNew !== 'VM');
  // Humidificación activa ↔ HME son excluyentes: con activa puesta, el filtro
  // HME está retirado del circuito — su fecha se fuerza vacía en la cama (si
  // no, val() haría arrastre desde el episodio y "resucitaría" un filtro que
  // ya no está puesto, igual que dejaVM para el resto del circuito).
  // 🪤 14-ago-2026 (reportado por Diego desde el uso): la humidificación vive
  // en DOS campos del formulario —el checkbox (VENT_H_ACTIVA) y la fecha
  // (DISP_HUMID_FECHA)— y aquí solo mandaba el checkbox. Fechar la
  // humidificación SIN marcar el checkbox dejaba hactOn falso y el HME seguía
  // contando días de un filtro retirado. Ahora manda CUALQUIERA de los dos; y
  // al revés, desmarcarla con la fecha vacía la RETIRA de la cama de verdad
  // (antes val() con '' hacía arrastre y la resucitaba desde el episodio).
  const hactOn = esVerdadero(evo.VENT_H_ACTIVA);
  const humidNueva = String(evo.DISP_HUMID_FECHA || '').slice(0, 10);
  const humidFinal = (hactOn || humidNueva)
    ? (humidNueva || String(cama.DISP_HUMID_FECHA || '').slice(0, 10) || fecha)
    : '';

  // PVE del episodio, acumulados por turnoKey (idempotente al re-guardar un
  // turno: la clave se sobreescribe). De aquí se deriva la clase de weaning.
  let weanPve = {};
  try { weanPve = JSON.parse(cama.WEAN_PVE_JSON || '{}') || {}; } catch (e) { weanPve = {}; }
  if (evo.PVE_VAL === 'si' && evo.PVE_RESULTADO) weanPve[turnoKey] = evo.PVE_RESULTADO;

  // Tamizaje de candidato a PVE con los parámetros de este turno (criterios de
  // screening clásicos, ABC trial). Si el turno ya trae PVE registrado, el
  // tamizaje ya se resolvió y no se marca. Con datos incompletos no se marca
  // (conservador). Tampoco se marca cuando el turno declaró que NO CORRESPONDE
  // ('nc', ago-2026): el paciente cumple los números pero su causa de base no
  // está resuelta, y el kinesiólogo del turno ya lo dijo — insistirle con el
  // badge verde y con la alerta de racha sería ruido.
  let candPve = false;
  if (sopNew === 'VM' && evo.PVE_VAL !== 'si' && evo.PVE_VAL !== 'nc') {
    const _n = x => parseFloat(x);
    const dvaTxt = String(evo.HEMO_DVA || '');
    candPve = _n(evo.VENT_FIO2) > 0 && _n(evo.VENT_FIO2) <= 50 &&
      _n(evo.VENT_PEEP) > 0 && _n(evo.VENT_PEEP) <= 8 &&
      _n(evo.VENT_SPO2) >= 90 &&
      evo.HEMO_ESTADO !== 'Inestable' &&
      (dvaTxt === '' || /sin requerimientos|dosis bajas/i.test(dvaTxt)) &&
      !esVerdadero(evo.SED_BNM);
  }

  const vaNew = vaFin || cama.VIA_AEREA || 'Natural';
  const vaAnt = cama.VIA_AEREA || '';
  const esVA = (vaNew !== 'Natural');
  let fechaVA, horaVA;
  if (!esVA) {
    fechaVA = ''; horaVA = '';
  } else if (_vaCorregidoPrev && vaNew === vaAnt) {
    // ARRASTRE (D7): corregida y sin cambio de vía aérea → se hereda intacta.
    fechaVA = cama.FECHA_INICIO_VA; horaVA = cama.TS_INICIO_VA || '';
  } else if (vaNew !== vaAnt || !cama.FECHA_INICIO_VA) {
    const diasPrev = parseInt(evo.VA_EXTERNO_DIAS) || 0;
    fechaVA = (esVerdadero(evo.VA_EXTERNO) && diasPrev > 0) ? _restarDias(fecha, diasPrev) : fecha;
    horaVA = _tsDesdeHora(_horaValida(evo.INTUB_HORA) || _horaValida(evo.REINTUB_HORA) || _horaValida(evo.TQT_HORA)) || _tsAhora();
    if (esIngreso && cama.TS_INGRESO && _ingresoEscrito(evo) && !esVerdadero(evo.VA_EXTERNO) &&
        !_horaValida(evo.INTUB_HORA) && !_horaValida(evo.REINTUB_HORA) && !_horaValida(evo.TQT_HORA)) {
      fechaVA = _tsFecha(cama.TS_INGRESO) || fechaVA; horaVA = cama.TS_INGRESO;
    }
  } else {
    fechaVA = cama.FECHA_INICIO_VA; horaVA = cama.TS_INICIO_VA || '';
  }

  // ARRASTRE (D7) — soltar las marcas de los tramos que SÍ arrancaron de nuevo.
  // Un cambio de soporte o de vía aérea abre un tramo clínico distinto: la
  // fecha corregida describía el tramo anterior y mantenerla congelada dejaría
  // el contador arrancando donde ya no corresponde.
  if ((_sopCorregido && sopNew !== sopAnt) || (_vaCorregidoPrev && vaNew !== vaAnt)) {
    let _corr = coordCorrecciones(cama);
    if (_sopCorregido && sopNew !== sopAnt) _corr = _corr.filter(function (x) { return !x || x.c !== 'FECHA_INICIO_SOPORTE'; });
    if (_vaCorregidoPrev && vaNew !== vaAnt) _corr = _corr.filter(function (x) { return !x || x.c !== 'FECHA_INICIO_VA'; });
    _marcasSueltas = _corr.length ? JSON.stringify(_corr) : '';
  }

  const campos = {
    OCUPADA: true, STATUS_CAMA: 'Ocupada', PATIENT_ID: patientId, COD_PACIENTE: val(evo.COD_PACIENTE, cama.COD_PACIENTE),
    NOMBRE: val(evo.PAC_NOMBRE, cama.NOMBRE), EDAD: val(evo.PAC_EDAD, cama.EDAD), SEXO: val(evo.PAC_SEXO, cama.SEXO),
    RUT: _rutNormal(val(evo.PAC_RUT, cama.RUT)),   // PAC_RUT es transitorio: el RUT persiste solo en cama/archivo
    // 2-dic-2026: código del paciente del hospital y residente a cargo, transitorios como PAC_RUT (viven en la cama).
    COD_HOSPITAL: String(val(evo.PAC_COD_HOSPITAL, cama.COD_HOSPITAL) || '').trim().slice(0, 20),
    RESIDENTE: String(val(evo.PAC_RESIDENTE, cama.RESIDENTE) || '').trim().toUpperCase().slice(0, 6),
    TALLA_CM: val(evo.PAC_TALLA, cama.TALLA_CM), PESO_IDEAL_KG: val(evo.PAC_PESO_IDEAL, cama.PESO_IDEAL_KG),
    BARTHEL: val(evo.PAC_BARTHEL, cama.BARTHEL), ECF: val(evo.PAC_ECF, cama.ECF),
    DIAGNOSTICO: val(evo.PAC_DIAGNOSTICO, cama.DIAGNOSTICO), DIAG_REM: val(evo.PAC_DIAG_REM, cama.DIAG_REM),
    CHARLSON: val(evo.PAC_CHARLSON, cama.CHARLSON), INGRESO_TIPO: val(evo.PAC_INGRESO_TIPO, cama.INGRESO_TIPO),
    // PAC_APACHE2 viaja transitorio (como PAC_RUT): persiste en la CAMA, no en EVOLUCIONES
    APACHE2: _apacheNorm(val(evo.PAC_APACHE2, cama.APACHE2)),
    AISLAMIENTO: esVerdadero(evo.PAC_AISLAMIENTO), AISL_MICRO: val(evo.PAC_AISL_MICRO, cama.AISL_MICRO),
    VIA_AEREA: val(vaFin, cama.VIA_AEREA) || 'Natural',
    TOT_NUMERO: val(evo.INTUB_TOT_N, val(evo.VENT_TOT_NUM, cama.TOT_NUMERO)),
    TOT_CM_LABIO: val(evo.INTUB_TOT_CM, val(evo.VENT_TOT_CM, cama.TOT_CM_LABIO)),
    TQT_TIPO: val(evo.VENT_TQT_TIPO, cama.TQT_TIPO),
    TQT_CALIBRE: val(evo.VENT_TQT_CALIBRE, cama.TQT_CALIBRE), SOPORTE: sopNew, MODO: val(modoFin, cama.MODO),
    // 30-nov-2026: días de vía aérea previos a la UCI (ida y vuelta con el celular).
    VA_PREV_DIAS: esVerdadero(evo.VA_EXTERNO) ? (parseInt(evo.VA_EXTERNO_DIAS, 10) || 0) : (evo.VA_EXTERNO === undefined ? (cama.VA_PREV_DIAS || '') : 0),
    // y cuándo cambió el RCE el tubo/cánula: solo si este guardado lo cambió.
    TS_DATOS_VA: [['TOT_NUMERO', val(evo.INTUB_TOT_N, val(evo.VENT_TOT_NUM, cama.TOT_NUMERO))], ['TOT_CM_LABIO', val(evo.INTUB_TOT_CM, val(evo.VENT_TOT_CM, cama.TOT_CM_LABIO))],
      ['TQT_TIPO', val(evo.VENT_TQT_TIPO, cama.TQT_TIPO)], ['TQT_CALIBRE', val(evo.VENT_TQT_CALIBRE, cama.TQT_CALIBRE)]]
      .some(function (x) { return String(x[1] || '') !== String(cama[x[0]] || ''); }) ? _tsAhora() : (cama.TS_DATOS_VA || ''),
    FASE_JSON: val(evo.FASE_JSON, cama.FASE_JSON),
    KTM_NIVEL: esVerdadero(evo.KTM_REALIZADA) ? (evo.KTM_NIVEL_KTR || '') : (turno === 'Noche' ? (cama.KTM_NIVEL || '') : ''),
    KTM_SUSP: esVerdadero(evo.KTM_SUSPENDIDA),
    FIRMA_KINE: val(evo.PLAN_FIRMA_KINE, cama.FIRMA_KINE), AUTOR_EMAIL: evo.AUTOR_EMAIL || '',
    CAT_RESP_PJE: val(evo.CAT_RESP_PJE, cama.CAT_RESP_PJE),
    CAT_RESP_NIVEL: val(evo.CAT_RESP_NIVEL, cama.CAT_RESP_NIVEL),
    CAT_MOTOR_PJE: val(evo.CAT_MOTOR_PJE, cama.CAT_MOTOR_PJE),
    CAT_MOTOR_NIVEL: val(evo.CAT_MOTOR_NIVEL, cama.CAT_MOTOR_NIVEL),
    // Arrastre de últimas evaluaciones (matriz motora + badges de la grilla)
    ULT_COOP: val(evo.SED_COOPERACION, cama.ULT_COOP),
    ULT_MRC: val(evo.EVAL_T_MRC, cama.ULT_MRC),
    ULT_MRC_FECHA: val(evo.EVAL_T_MRC, '') !== '' ? fecha : (cama.ULT_MRC_FECHA || ''),
    // 🗂️ La firma viaja con la medición (Diego, 11-sep): quién MIDIÓ, que
    // desde ahora es distinto de quién evoluciona citándolo.
    ULT_MRC_FIRMA: val(evo.EVAL_T_MRC, '') !== '' ? String(evo.PLAN_FIRMA_KINE || '') : (cama.ULT_MRC_FIRMA || ''),
    ULT_FSS: val(evo.EVAL_T_FSS, cama.ULT_FSS),
    ULT_FSS_FECHA: val(evo.EVAL_T_FSS, '') !== '' ? fecha : (cama.ULT_FSS_FECHA || ''),
    ULT_FSS_FIRMA: val(evo.EVAL_T_FSS, '') !== '' ? String(evo.PLAN_FIRMA_KINE || '') : (cama.ULT_FSS_FIRMA || ''),
    // Estado del EPISODIO (rama episodio/turno): AET y procuramiento se leen
    // de la cama y no se heredan turno a turno. Quedan activos hasta que un
    // turno los apague explícitamente (viene false, no vacío).
    AET_ACTIVA: evo.AET_ACTIVA === '' || evo.AET_ACTIVA == null ? esVerdadero(cama.AET_ACTIVA) : esVerdadero(evo.AET_ACTIVA),
    AET_NIVEL: val(evo.AET_NIVEL, cama.AET_NIVEL),
    AET_FECHA: (esVerdadero(evo.AET_ACTIVA) && !esVerdadero(cama.AET_ACTIVA)) ? fecha : (esVerdadero(evo.AET_ACTIVA) || evo.AET_ACTIVA === '' || evo.AET_ACTIVA == null ? (cama.AET_FECHA || '') : ''),
    UPOT_ACTIVO: evo.UPOT_ACTIVO === '' || evo.UPOT_ACTIVO == null ? esVerdadero(cama.UPOT_ACTIVO) : esVerdadero(evo.UPOT_ACTIVO),
    UPOT_MEDIDAS: val(evo.UPOT_MEDIDAS, cama.UPOT_MEDIDAS),
    UPOT_FECHA: (esVerdadero(evo.UPOT_ACTIVO) && !esVerdadero(cama.UPOT_ACTIVO)) ? fecha : (esVerdadero(evo.UPOT_ACTIVO) || evo.UPOT_ACTIVO === '' || evo.UPOT_ACTIVO == null ? (cama.UPOT_FECHA || '') : ''),
    ULT_DINAMO: val(evo.EVAL_T_DINAMO, cama.ULT_DINAMO),
    // Pimometría (v5.93): la presión de soporte y la Pimáx del episodio, para
    // que la campana decida mirando solo la cama.
    ULT_PS: val(evo.VENT_PS, cama.ULT_PS),
    ULT_PIM: val(evo.EVAL_T_PIM, cama.ULT_PIM),
    ULT_PIM_FECHA: val(evo.EVAL_T_PIM, '') !== '' ? fecha : (cama.ULT_PIM_FECHA || ''),
    ULT_PIM_FIRMA: val(evo.EVAL_T_PIM, '') !== '' ? String(evo.PLAN_FIRMA_KINE || '') : (cama.ULT_PIM_FIRMA || ''),
    // Dispositivos del circuito: cada uno sigue a lo que le da sentido, no
    // todos al soporte VM (Diego, 14-ago-2026). Al salir de VM el circuito se
    // descarta, PERO el Trach Care pertenece a la VÍA AÉREA y sobrevive si el
    // paciente queda con TOT/TQT (weaning a CTAF, por ejemplo), y el HME
    // sobrevive si queda respirando POR el HME (modo HME). El HEPA es del
    // ventilador: al salir de VM se limpia siempre. La humidificación activa
    // manda sobre el HME (excluyentes) y sigue al paciente (CNAF humidificada
    // la conserva); una reintubación fecha circuito nuevo desde el cliente
    // (force=true).
    DISP_HME_FECHA: (humidFinal || (dejaVM && modoFin !== 'HME')) ? '' : val(evo.DISP_HME_FECHA, cama.DISP_HME_FECHA),
    DISP_HEPA_FECHA: dejaVM ? '' : val(evo.DISP_HEPA_FECHA, cama.DISP_HEPA_FECHA),
    DISP_TC_FECHA: (dejaVM && vaNew !== 'TOT' && vaNew !== 'TQT') ? '' : val(evo.VENT_FECHA_SONDA, cama.DISP_TC_FECHA),
    DISP_HUMID_FECHA: humidFinal,
    // Sello de procedencia de cada filtro (lista por cama, sep-2026): lo que
    // este turno CAMBIÓ de verdad queda firmado por él; lo que solo arrastró,
    // conserva la firma de quien lo escribió (la evolución anterior o la lista).
    DISP_EDIT_JSON: _dispSelloEdicion(cama, evo, fecha),
    WEAN_PVE_JSON: JSON.stringify(weanPve),
    WEAN_CAND_PVE: candPve,
    ULTIMO_TURNO_KEY: turnoKey,
    FECHA_INGRESO: cama.FECHA_INGRESO || (esIngreso ? fecha : ''),
    FECHA_INICIO_VA: fechaVA,
    FECHA_INICIO_SOPORTE: fechaSoporte,
    TS_INICIO_VA: horaVA,
    TS_INICIO_SOPORTE: horaSoporte,
    TS_INGRESO: cama.TS_INGRESO || '',
  };
  // Solo viaja si un tramo nuevo soltó su marca: si no, ni se menciona la
  // columna y el sello de correcciones queda intacto.
  if (_marcasSueltas !== null) campos.CORRECCIONES_JSON = _marcasSueltas;
  else if (cama._marcaIngreso) campos.CORRECCIONES_JSON = cama.CORRECCIONES_JSON;   // turno de la evolución de ingreso

  // Snapshot por turno (para la tabla de Registro Diario)
  const ktrCant = parseInt(evo.RESP_KTR_CANT) || 0;
  const ktmTurno = esVerdadero(evo.KTM_REALIZADA) ? (evo.KTM_NIVEL_KTR || '') : (esVerdadero(evo.KTM_SUSPENDIDA) ? 'C' : '');
  const procStr = evo.PROC_RESUMEN || '';
  const firmaT = evo.PLAN_FIRMA_KINE || '';
  if (turno === 'Dia') {
    campos.TEXTO_EVO_DIA = evo.TEXTO_GENERADO || ''; campos.KTR_DIA = ktrCant; campos.KTM_DIA = ktmTurno;
    campos.PROC_DIA = procStr; campos.FIRMA_DIA = firmaT; campos.KEY_DIA = turnoKey;
  } else {
    campos.TEXTO_EVO_NOCHE = evo.TEXTO_GENERADO || ''; campos.KTR_NOCHE = ktrCant;
    campos.PROC_NOCHE = procStr; campos.FIRMA_NOCHE = firmaT; campos.KEY_NOCHE = turnoKey;
  }
  if (timelineJson !== undefined && timelineJson !== null) campos.TIMELINE_JSON = timelineJson;
  // 1-dic-2026: la evolución del turno en que el celular cambió la vía aérea ya la registró: se suelta la marca.
  try { const mk = JSON.parse(String(cama.VA_KAPTUS_JSON || '') || 'null'); if (mk && mk.turnoKey === turnoKey) campos.VA_KAPTUS_JSON = ''; } catch (e) { /* marca rota: se ignora */ }
  // 1-dic-2026 (Diego: «fase y plan, ida y vuelta» con el engranaje del celular): si esta evolución cambió la fase
  // o el plan, viajan junto con las metas (METAS_JSON) y el celular los ve; manda el último cambio.
  try {
    if (typeof _metasLeer === 'function') {
      const mm = _metasLeer(cama.METAS_JSON) || {};
      let faseEvo = ''; try { faseEvo = String((JSON.parse(evo.FASE_JSON || '[]') || [])[0] || '').trim(); } catch (e) { faseEvo = ''; }
      const planEvo = String(evo.PLAN_PLANES || '').trim().slice(0, 300);
      let cambia = false;
      if (faseEvo && faseEvo !== (mm.fase || '')) { mm.fase = faseEvo.slice(0, 80); cambia = true; }
      if (planEvo && planEvo !== (mm.plan || '')) { mm.plan = planEvo; cambia = true; }
      if (cambia) { campos.METAS_JSON = JSON.stringify(mm); campos.TS_METAS = _tsAhora().slice(0, 16); }
    }
  } catch (e) { /* nunca tumba el guardado */ }
  if (filaCama !== undefined && filaCama !== null && filaCama > 0) {
    // Merge en memoria sobre la fila leída al inicio del guardado: mismo
    // resultado que repoActualizar (los campos no tocados conservan su valor,
    // null se vuelve ''), sin los dos viajes de volver a ubicar y releer.
    const filaNueva = Object.assign({}, cama);
    Object.keys(campos).forEach(function (k) { filaNueva[k] = (campos[k] == null) ? '' : campos[k]; });
    repoEscribirFila('CAMAS_ESTADO', filaCama, filaNueva);
  } else {
    repoActualizar('CAMAS_ESTADO', 'ID_CAMA', idCama, campos);
  }
}

/**
 * Cuántas veces se ha reintubado cada paciente EN SU EPISODIO EN CURSO.
 *
 * 🔴 La unidad es el EPISODIO, no la extubación. Esto NO es el indicador de
 * fracaso de extubación: allá la unidad es la EXTUBACIÓN (cada una es un
 * intento y cada reintubación ≤48 h es el fracaso de ESE intento), y por eso
 * un paciente extubado tres veces con dos reintubaciones son 3 intentos y 2
 * fracasos. Confundir los dos conteos es exactamente el error que este
 * proyecto ya pagó con «día con VM» y con `sin_condiciones`: dos definiciones
 * conviviendo y el tablero diciendo dos verdades del mismo mes.
 *
 * ⚠️ LÍMITE CONOCIDO: la fila se identifica por TURNO (ID_EVOLUCION +
 * '_REINTUB'), así que dos reintubaciones en el MISMO turno cuentan como una.
 * Es raro —exige extubar y reintubar dos veces en doce horas— y se deja así a
 * propósito: el identificador por turno es lo que hace que re-guardar una
 * evolución no duplique el evento.
 *
 * NO se llama desde obtenerTodasLasCamas a propósito: el censo es camino
 * caliente (corre en cada arranque y cada refresco) y este dato solo se usa al
 * imprimir. Se paga el viaje cuando se aprieta el botón, no siempre.
 *
 * @param  pids  arreglo de PATIENT_ID; si viene vacío devuelve {}.
 * @return {ok:true, data:{ '<pid>': n }} — los pids sin reintubaciones no salen.
 */
function contarReintubaciones(pids) {
  try {
    const lista = (pids || []).map(String).filter(x => x !== '');
    if (!lista.length) return ok({});
    const quiero = {};
    lista.forEach(p => { quiero[p] = true; });
    const conteo = {};
    repoLeerTodos('REINTUBACIONES').forEach(r => {
      const pid = String(r.PATIENT_ID || '');
      if (pid && quiero[pid]) conteo[pid] = (conteo[pid] || 0) + 1;
    });
    return ok(conteo);
  } catch (e) { return err('contarReintubaciones: ' + e.message, ERR.INTERNO, e); }
}

// Registra un evento en la hoja REINTUBACIONES (idempotente por ID_EVOLUCION).
function _registrarReintubacion(evo, idCama, idEvolucion, fecha, turno, ctx, _evosFn) {
  const idReintub = idEvolucion + '_REINTUB';
  const fila = {
    ID_REINTUB: idReintub, PATIENT_ID: evo.PATIENT_ID || '', TIMESTAMP: ahoraTS(), FECHA: fecha, TURNO: turno,
    ID_CAMA: String(idCama), ID_EVOLUCION: idEvolucion, NOMBRE: evo.PAC_NOMBRE || '', COD_PACIENTE: evo.PAC_COD || '',
    DIAGNOSTICO: evo.PAC_DIAGNOSTICO || '', TIPO_DESVINCULACION: evo.EXT_TIPO || '', MOTIVO: evo.EXT_REINTUB_RAZ || '',
    SOPORTE_PREVIO: evo.REINTUB_SOP_PREV || evo.EXT_PE_SOP || '',
    TIEMPO_EXTUBADO: _tiempoExtubado(evo, idCama, fecha, turno, _evosFn),
    HORA_REINTUBACION: evo.REINTUB_HORA || evo.EXT_HORA || '',
    KINESIOLOGO: evo.PLAN_FIRMA_KINE || '', AUTOR_EMAIL: (ctx && ctx.email) || '',
  };
  repoUpsert('REINTUBACIONES', 'ID_REINTUB', idReintub, fila);
}

/**
 * Horas entre la extubación previa del episodio y la reintubación.
 *
 * 🔴 MANDA EL RELOJ, NO EL TURNO (regla de Diego, 14-ago-2026). Este número es
 * el que después permite distinguir una reintubación de una intubación nueva
 * —«no es reintubación sino intubación, por los días»—, así que tiene que ser
 * el tiempo REAL entre los dos momentos.
 *
 * Hasta ago-2026 se calculaba mal por los dos extremos:
 *   · la reintubación se fechaba con la FECHA DEL TURNO, y el turno Noche
 *     pertenece al día anterior hasta las 09:00 ⇒ una reintubación de las
 *     03:00 quedaba **24 h corta**;
 *   · y arriba de eso había un `if (horas < 0) horas += 24`, o sea el síntoma
 *     tapado en el resultado en vez de arreglado en la fecha.
 * Ahora los dos extremos se resuelven con `_tsEventoTurno`, el mismo mecanismo
 * que fecha el ciclo de prono desde la v5.33.
 *
 * NO se usa `EXT_TS` para el momento de la extubación aunque exista: lo arma
 * el navegador con `new Date()`, o sea con el día en que alguien ESCRIBIÓ la
 * evolución, que no tiene por qué ser el día en que se extubó (turno noche,
 * o una evolución corregida al día siguiente). Sirve para el globito de las
 * 48 h, que es un aviso en vivo; no para medir.
 *
 * Devuelve '' si no es computable —falta la hora de la reintubación o no hay
 * extubación registrada en el episodio—. Nunca un número inventado.
 *
 * `_evosFn` (opcional): lector perezoso del episodio ya bajado por quien
 * llama (el guardado), en la misma petición y sin escrituras a EVOLUCIONES
 * entre medio que cambien lo buscado (solo se miran turnos ANTERIORES).
 */
function _tiempoExtubado(evo, idCama, fecha, turno, _evosFn) {
  try {
    const horaRe = evo.REINTUB_HORA || evo.EXT_HORA || '';
    if (!horaRe) return '';
    const tsRe = _tsEventoTurno(fecha, turno, horaRe);

    // (a) La extubación del MISMO turno (reintubación anidada tras la PVE).
    let tsExt = (esVerdadero(evo.EXT_OCURRIO) && evo.EXT_HORA)
      ? _tsEventoTurno(fecha, turno, evo.EXT_HORA) : '';

    // (b) Si no, la extubación más reciente del episodio, con SU fecha y SU
    //     turno. Solo se miran turnos anteriores o el propio.
    if (!tsExt) {
      const evos = (_evosFn ? _evosFn() : repoLeerTodos('EVOLUCIONES', 'ID_CAMA', String(idCama)))
        .filter(function (e) {
          return esVerdadero(e.EXT_OCURRIO) && e.EXT_HORA &&
            String(e.PATIENT_ID) === String(evo.PATIENT_ID || '') &&
            String(e.TURNO_KEY) <= String(evo.TURNO_KEY || '');
        });
      evos.sort(function (a, b) { return String(b.TURNO_KEY).localeCompare(String(a.TURNO_KEY)); });
      if (evos.length) {
        tsExt = _tsEventoTurno(_statISO(evos[0].FECHA), evos[0].TURNO, evos[0].EXT_HORA);
      }
    }
    if (!tsExt) return '';

    const h = _horasEntreTS(tsExt, tsRe);
    return h === '' ? '' : h + ' h';
  } catch (e) { return ''; }
}

// ═══ LECTURA ══════════════════════════════════════════════
/**
 * _ubicarFilaGuardado — en qué fila de EVOLUCIONES se ESCRIBE el turno (v5.99).
 *
 * Es la pareja de escritura de `_ubicarEvolucionDeTurno`: barata a propósito
 * (baja solo las 5 primeras columnas de la hoja viva — ID, cama, pid, cod,
 * turno) porque corre dentro de CADA guardado, y solo mira la hoja viva
 * porque ahí es donde se escribe.
 *
 * Reglas, en orden:
 *   1. Sin filas de esta cama en este turno → fila nueva con la clave base.
 *   2. Con pid en la cama: manda la fila DE ESE pid. Dos filas del mismo pid
 *      en el mismo turno es un duplicado real → `{ambigua:true}` (no se
 *      elige: elegir es el bug).
 *   3. Sin fila del pid pero con una SIN pid (legacy, cama cargada sin
 *      ingreso formal) → se adopta, como siempre se hizo.
 *   4. Todas son de OTRA persona → fila NUEVA con ID propio
 *      ('CAMA_n_turno~' + 8 letras del pid). La del anterior no se toca.
 *   5. Sin pid en la cama (payload viejo, smoke) → la de la clave base, o la
 *      primera: el comportamiento histórico.
 *
 * @return {{fila:number, id:string, nueva:boolean, motivo:string, ajena?:Object}|{ambigua:true}}
 */
function _ubicarFilaGuardado(idCama, turnoKey, pidCama) {
  const base = 'CAMA_' + idCama + '_' + turnoKey;
  const cands = [];
  repoLeerColumnasConFila('EVOLUCIONES', ['ID_EVOLUCION', 'ID_CAMA', 'PATIENT_ID', 'TURNO_KEY']).forEach(function (f) {
    if (String(f.obj.ID_CAMA).trim() !== String(idCama)) return;
    if (String(f.obj.TURNO_KEY).trim() !== String(turnoKey)) return;
    cands.push({ fila: f.fila, id: String(f.obj.ID_EVOLUCION).trim(), pid: String(f.obj.PATIENT_ID || '').trim() });
  });
  if (!cands.length) return { fila: -1, id: base, nueva: true, motivo: 'turno nuevo' };
  const pid = String(pidCama || '').trim();
  if (pid) {
    const mias = cands.filter(function (x) { return x.pid === pid; });
    if (mias.length > 1) return { ambigua: true };
    if (mias.length === 1) return { fila: mias[0].fila, id: mias[0].id, nueva: false, motivo: 'mismo episodio' };
    const legacy = cands.filter(function (x) { return !x.pid; })[0];
    if (legacy) return { fila: legacy.fila, id: legacy.id, nueva: false, motivo: 'fila sin episodio: se adopta' };
    return { fila: -1, id: base + '~' + pid.replace(/-/g, '').slice(0, 8), nueva: true,
      motivo: 'la cama rotó sin alta: fila aparte', ajena: cands[0] };
  }
  const porClave = cands.filter(function (x) { return x.id === base; })[0] || cands[0];
  return { fila: porClave.fila, id: porClave.id, nueva: false, motivo: 'por clave (sin pid en la cama)' };
}

/**
 * _ubicarEvolucionDeTurno — ubica LA fila de un turno por EPISODIO, no por clave.
 *
 * 🔴 POR QUÉ EXISTE. `ID_EVOLUCION = 'CAMA_<n>_<turnoKey>'` identifica una CAMA
 * en un turno, no a una persona. Cuando una cama rota, dos episodios comparten
 * esa clave — **39 veces en agosto-2026**, medido en la planilla real — y
 * `repoBuscarPorId` devuelve la PRIMERA y esconde la otra. Todo lo que resuelve
 * por esa clave (el ➕ del Registro Diario, los procedimientos, la anulación)
 * puede escribirle a la persona equivocada, o negarle la escritura a la correcta
 * mientras su fila está justo debajo, inalcanzable.
 *
 * Devuelve la fila **por número**, nunca la clave: `repoActualizar` escribe en la
 * primera coincidencia, que es exactamente el bug que esto viene a cerrar.
 *
 * 🩤 NO elige cuando no puede: `{ambigua:true}` es una respuesta, no un fallo.
 * Elegir por su cuenta es lo que hace hoy `repoBuscarPorId`.
 *
 * @param  patientId  el episodio. Vacío = payload viejo (API, smoke, medidores).
 * @param  turnoKey   'YYYY-MM-DD-Dia|Noche'
 * @param  idCama     solo se usa para armar la clave cuando no hay patientId
 * @return {{hoja:string, fila:number, obj:Object, vivo:boolean}} la evolución
 *         | {ambigua:true}  calza con más de una y NO se elige
 *         | null            no existe
 */
function _ubicarEvolucionDeTurno(patientId, turnoKey, idCama) {
  const pid = String(patientId == null ? '' : patientId).trim();
  const tk = String(turnoKey == null ? '' : turnoKey).trim();
  if (!tk) return null;
  const HOJAS = ['EVOLUCIONES', 'EVOLUCIONES_ARCHIVO'];

  /* Se baja la hoja ENTERA de una vez, a propósito. Medido en la planilla real
     (8-ago-2026, ocho comparaciones): con 136 filas en EVOLUCIONES y 90 en el
     archivo, UNA lectura completa le gana a pedir columnas sueltas — en Apps
     Script el viaje pesa más que la celda. Y la fila vuelve COMPLETA, que es
     condición para que quien la reciba pueda reescribirla: `_colsExigirCompleto`
     rechaza lo leído a medias. No se cachea nada — dato clínico: se lee, se
     resuelve y se descarta dentro de la misma petición. */

  if (pid) {
    // Con el episodio en la mano se resuelve por él, no por la cama: tras un
    // traslado el `ID_EVOLUCION` de la fila lleva la cama NUEVA.
    for (let i = 0; i < HOJAS.length; i++) {
      const hoja = HOJAS[i];
      const hit = repoLeerTodosConFila(hoja).filter(function (f) {
        return String(f.obj.TURNO_KEY).trim() === tk &&
               String(f.obj.PATIENT_ID).trim() === pid;
      });
      // Dos filas del MISMO episodio en el MISMO turno dentro de una hoja es un
      // duplicado real: no hay criterio para elegir, y elegir es el bug.
      if (hit.length > 1) return { ambigua: true };
      if (hit.length === 1) {
        return { hoja: hoja, fila: hit[0].fila, obj: hit[0].obj, vivo: hoja === 'EVOLUCIONES' };
      }
    }
    /* Entre hojas manda la VIVA — por eso el recorrido empieza por ella. Aquí SÍ
       hay criterio, al revés que abajo: con el pid pedido se sabe que las dos
       filas son del MISMO episodio (hay 1 clave duplicada entre hoja viva y
       archivo en la planilla real), y la viva es la que se sigue editando. Es el
       mismo criterio que ya eligió `obtenerEvosDelDia` para el Registro Diario;
       las dos pantallas no pueden discrepar sobre la misma fila.

       Y con pid pedido NO se cae a una fila de `PATIENT_ID` vacío: adoptarla
       puede ser adoptar la del paciente anterior. Esa decisión es de quien llama,
       que tiene la cama a la vista; el localizador no la toma por él. */
    return null;
  }

  /* Sin pid (payload viejo): se resuelve por clave, pero CONTANDO en las DOS
     hojas. Detectar solo «aparece en las dos» no basta — el duplicado que se
     acumula solo es el de dentro de EVOLUCIONES_ARCHIVO, que archiva conservando
     la clave. Y aquí no se puede aplicar el «manda la viva» de arriba: sin pid no
     hay cómo saber si las dos filas son el mismo episodio o dos personas. */
  const clave = 'CAMA_' + idCama + '_' + tk;
  const halladas = [];
  HOJAS.forEach(function (hoja) {
    repoLeerTodosConFila(hoja).forEach(function (f) {
      if (String(f.obj.ID_EVOLUCION).trim() !== clave) return;
      halladas.push({ hoja: hoja, fila: f.fila, obj: f.obj, vivo: hoja === 'EVOLUCIONES' });
    });
  });
  if (!halladas.length) return null;
  if (halladas.length > 1) return { ambigua: true };
  return halladas[0];
}

function obtenerEvolucion(idCama, turnoKey, patientId) {
  try {
    /* Antes resolvía con `repoBuscarPorId` sobre la clave de la cama, y solo en
       la hoja viva: en una cama rotada devolvía LA PRIMERA —la del otro
       paciente— y de un egresado no devolvía nada. Ahora lo ubica el localizador,
       que mira las dos hojas y AVISA cuando no puede decidir en vez de elegir. */
    const ubic = _ubicarEvolucionDeTurno(String(patientId || ''), turnoKey, idCama);
    if (ubic && ubic.ambigua) {
      return err('La cama ' + idCama + ' tuvo dos pacientes en ese turno: hay que indicar de cuál ' +
        'se está hablando.', ERR.VALIDACION);
    }
    return ok(ubic ? ubic.obj : null);
  } catch (e) { return err('obtenerEvolucion: ' + e.message, ERR.INTERNO, e); }
}

/**
 * Evolución inmediatamente ANTERIOR a un turno (para replicar y bajar el roce).
 * Como turnoKey = "YYYY-MM-DD-Dia|Noche", el orden alfabético coincide con el
 * cronológico (Dia < Noche). Devuelve la más reciente estrictamente anterior.
 *
 * `_evos` (opcional): las evoluciones de la cama que quien llama YA tiene en la
 * mano, de la misma petición y sin ninguna escritura de por medio. No es un
 * caché — nada sobrevive a la petición — sino no volver a pedir lo mismo dos
 * veces seguidas. Sin el parámetro se comporta exactamente como antes.
 */
function obtenerEvolucionPrevia(idCama, turnoKey, _evos) {
  try {
    const evos = _evos || repoLeerTodos('EVOLUCIONES', 'ID_CAMA', String(idCama));
    const objetivo = String(turnoKey);
    let mejor = null, mejorKey = '';
    let mejorDia = null, mejorDiaKey = '';
    evos.forEach(e => {
      const k = String(e.TURNO_KEY || '');
      if (!k || k >= objetivo) return;
      if (k > mejorKey) { mejor = e; mejorKey = k; }
      if (/-Dia$/.test(k) && k > mejorDiaKey) { mejorDia = e; mejorDiaKey = k; }
    });
    // Terapia física (KTM/IMT/EMS) se replica DÍA→DÍA: la Noche intermedia no
    // aporta ese bloque (de noche va oculto y limpio). Si la previa inmediata
    // no es de día, viaja adjunta la última evolución de turno Día.
    if (mejor && mejorDia && mejorDiaKey !== mejorKey) mejor._PREVIA_DIA = mejorDia;
    // Racha de válvula de fonación: turnos CONSECUTIVOS hacia atrás con la
    // válvula como modo (o con uso registrado). ~12 h por turno — alimenta la
    // frase de la decanulación («Cumple ~24 h con válvula de fonación…»).
    if (mejor) {
      const orden = evos.map(e => String(e.TURNO_KEY || '')).filter(k => k && k < objetivo).sort().reverse();
      const porKey = {}; evos.forEach(e => { porKey[String(e.TURNO_KEY || '')] = e; });
      let racha = 0;
      for (let i = 0; i < orden.length; i++) {
        const e2 = porKey[orden[i]];
        if (e2 && (String(e2.VENT_MODO) === 'Válvula de fonación' || String(e2.VENT_MODO_FINAL) === 'Válvula de fonación' || esVerdadero(e2.VFON_USADA))) racha++;
        else break;
      }
      mejor._VFON_HORAS = racha * 12;
    }
    // (Aquí vivía `mejor._PRONO_ABIERTO_TS`, retirado en ago-2026: ningún
    // consumidor lo leía —ni el servidor, ni el index, ni el cohete desplegado—
    // y costaba una bajada COMPLETA de EVOLUCIONES por cada apertura de
    // paciente. La pronación abierta llega al cliente por su vía real: el campo
    // `pronoAbierto` de GET_EVO_TURNO, que sí se consume.)
    return ok(mejor);
  } catch (e) { return err('obtenerEvolucionPrevia: ' + e.message, ERR.INTERNO, e); }
}

/**
 * Turno actual + previa en UNA llamada (evita 2 round-trips seriales al abrir el panel).
 */
function obtenerEvoTurno(idCama, turnoKey, patientId) {
  try {
    // UNA sola bajada del episodio responde las TRES preguntas: el turno
    // actual, la previa y la pronación abierta miran exactamente las mismas
    // filas, y entre una y otra no hay ninguna escritura (esta acción solo
    // lee). El turno actual se deriva del episodio en vez de buscarse aparte:
    // ID_EVOLUCION es 'CAMA_<idCama>_<turnoKey>', así que dentro de las filas
    // de la cama, coincidir en TURNO_KEY ⇔ coincidir en ID_EVOLUCION (misma
    // primera-fila que devolvía la búsqueda por columna).
    /* v5.99: si la cama rotó sin alta, en ESTE turno pueden convivir la fila
       del anterior y la del actual (la del anterior ya no se pisa). El turno
       que se ABRE es el del ocupante actual: el cliente manda su pid (lo tiene
       en la tarjeta, sin viaje extra). Las demás filas de la cama NO se
       filtran por pid, a propósito — la previa y el prono abierto siguen
       leyéndose por cama (decisión del 6-ago-2026, checks/prono_paciente.js:
       filtrar escondía la pronación real de un paciente re-ingresado). */
    const _pidCama = String(patientId || '');
    const evos = repoLeerTodos('EVOLUCIONES', 'ID_CAMA', String(idCama));
    const tk = String(turnoKey);
    let actual = null;
    for (let i = 0; i < evos.length; i++) {
      if (String(evos[i].TURNO_KEY || '') !== tk) continue;
      // Con pid en la cama manda la fila del pid; una sin pid solo si no hay otra.
      if (!actual || (_pidCama && String(evos[i].PATIENT_ID || '') === _pidCama)) actual = evos[i];
      if (_pidCama && String(evos[i].PATIENT_ID || '') === _pidCama) break;
    }
    // La previa viaja SIEMPRE, también cuando el turno ya está guardado: el
    // formulario la usa para mostrar «Antes: X → Y» bajo los campos de estado
    // (vía aérea, soporte, modo, tubo), y al RE-EDITAR es justo cuando importa
    // ver qué cambió respecto del turno anterior. No cuesta una lectura más —
    // recorre el mismo `evos` que ya está en memoria (Ola 1).
    const _rp = obtenerEvolucionPrevia(idCama, turnoKey, evos);
    const previa = (_rp.ok && _rp.data) ? _rp.data : null;
    // La pronación abierta viaja SIEMPRE (también al re-editar un turno ya
    // guardado, donde la supinación puede agregarse recién ahora).
    // 📱 RCE by Kaptus (23-nov-2026, Diego: «la evolución se alimenta del celular»): el ÚLTIMO
    // control de Kaptus de este turno viaja con la evolución; el formulario carga sus valores.
    let kaptus = null;
    const _pidK = _pidCama || String((actual && actual.PATIENT_ID) || '');
    if (_pidK && typeof kaptusControlesDeEpisodio === 'function') {
      const delTurno = kaptusControlesDeEpisodio(_pidK).filter(function (k) { return k.TURNO_KEY === tk && k.ESTADO !== 'anulado'; });
      const u = delTurno[delTurno.length - 1];   // ya vienen ordenados por hora
      // 25-nov-2026 (Diego: «como parte del monitoreo basta con que se rellene 1 vez por turno»):
      // de cada dato manda el ÚLTIMO que se anotó en el turno, no solo lo del último control.
      // Lo que no se anotó en ningún control del turno, no viene.
      const datosTurno = {};
      delTurno.forEach(function (k) { const d = k.datos || {}; Object.keys(d).forEach(function (c) { if (d[c] !== '' && d[c] !== null && d[c] !== undefined) datosTurno[c] = d[c]; }); });
      // Las infusiones NO se juntan: valen las del ÚLTIMO control (si allí ya no está, se suspendió).
      ['HEMO_DVA', 'HEMO_NUM_DVA', 'KAP_DVA_DETALLE', 'KAP_DVA_NIVEL', 'SED_TIPO', 'SED_FARMACOS', 'KAP_SED_DETALLE', 'KAP_OTRAS_DETALLE', 'KAP_VIGILIA'].forEach(function (c) {
        const ud = (u && u.datos) || {};
        if (ud[c] === '' || ud[c] === null || ud[c] === undefined) delete datosTurno[c]; else datosTurno[c] = ud[c];
      });
      if (u) kaptus = { hora: String(u.HORA_TOMA).slice(11, 16), firma: u.FIRMA, datos: datosTurno, nControles: delTurno.length };
      // 30-nov-2026 (Diego): «KTR = número de controles» por defecto; nControles lo trae al formulario.
      // 30-nov-2026 (Diego: «el estado se deduce de la tendencia de los 3 controles»): los 3 últimos controles
      // del episodio hasta este turno, con presión y nivel de DVA. El cliente deduce estable / inestable.
      if (kaptus) {
        const hasta = kaptusControlesDeEpisodio(_pidK).filter(function (k) { return k.ESTADO !== 'anulado' && String(k.TURNO_KEY) <= tk; });
        kaptus.serie = hasta.slice(-3).map(function (k) { const d = k.datos || {};
          return { hora: String(k.HORA_TOMA).slice(11, 16), pas: d.KAP_PAS, pad: d.KAP_PAD, pam: d.KAP_PAM, dva: d.KAP_DVA_NIVEL || '' }; });
      }
      // Los eventos de vía aérea que el celular registró en este turno: el formulario los nombra
      // cuando la vía aérea del celular no es la que trae el RCE.
      if (typeof kaptusEventosDeEpisodio === 'function') {
        const VA = ['INTUBACION', 'EXTUBACION', 'EXTUBACION_ACCIDENTAL', 'AUTOEXTUBACION', 'REINTUBACION', 'TQT', 'DECANULACION', 'FALLA_POST_EXTUB'];
        // Todos los eventos del turno con su detalle: el formulario prellena cada bloque (PVE,
        // extubación, reintubación…). Si hay dos del mismo tipo, el formulario toma el ÚLTIMO.
        const todos = kaptusEventosDeEpisodio(_pidK).filter(function (x) { return x.TURNO_KEY === tk; })
          .map(function (x) { return { id: x.ID_EVENTO, codigo: x.CODIGO, nombre: x.NOMBRE, hora: String(x.HORA).slice(11, 16), fecha: String(x.HORA).slice(0, 10), corregido: !!(x.datos && x.datos._corregido), datos: x.datos || {} }; });
        const evs = todos.filter(function (x) { return VA.indexOf(x.codigo) !== -1; });
        if (todos.length) kaptus = Object.assign(kaptus || { hora: '', firma: '', datos: {} }, { eventosVA: evs, eventos: todos });
      }
    }
    return ok({ actual: actual, previa: previa, pronoAbierto: _pronoAbiertoTS(idCama, turnoKey, evos), kaptus: kaptus });
  } catch (e) { return err('obtenerEvoTurno: ' + e.message, ERR.INTERNO, e); }
}

function obtenerEvolucionesRecientes(idCama, limite) {
  try {
    const evos = repoLeerTodos('EVOLUCIONES', 'ID_CAMA', String(idCama));
    evos.sort((a, b) => String(b.TURNO_KEY).localeCompare(String(a.TURNO_KEY)));
    return ok(limite ? evos.slice(0, limite) : evos);
  } catch (e) { return err('obtenerEvolucionesRecientes: ' + e.message, ERR.INTERNO, e); }
}

/**
 * Evoluciones registradas en una fecha (ambos turnos), versión mínima.
 * Alimenta los dots verdes del grid (EVO_SET) y la vista retrospectiva.
 * @param {string} fecha  'yyyy-MM-dd'
 */
function obtenerEvosDelDia(fecha) {
  try {
    const f = String(fecha || hoyISO()).slice(0, 10);
    // Lectura acotada: solo las filas del día (antes bajaba la hoja completa,
    // 379 columnas × todo el historial, en CADA arranque de la app).
    const delDia = function (k) { return String(k).indexOf(f) === 0; };
    /* 🔴 Se leen las DOS hojas. Al dar el alta, `_archivarEvolucionesDeCama`
       mueve las filas del episodio a EVOLUCIONES_ARCHIVO: leyendo solo la hoja
       viva, el día de cualquier paciente ya egresado desaparecía del Registro
       Diario y la tarjeta caía al ocupante ACTUAL de la cama — otra persona.
       Medido en la planilla real el 20-ago-2026: 365 turnos de 45 episodios,
       el 60,7% del registro de agosto. El REM y los indicadores nunca lo
       sufrieron porque ellos ya leían las dos (svc_rem, svc_stats).
       El costo es una lectura más de la columna TURNO_KEY: un viaje, porque
       `repoLeerFiltrado` baja la clave y después solo los tramos que marcó. */
    const vivas = repoLeerFiltrado('EVOLUCIONES', 'TURNO_KEY', delDia);
    const archivadas = repoLeerFiltrado('EVOLUCIONES_ARCHIVO', 'TURNO_KEY', delDia);
    /* Una fila puede estar en las dos si un archivado quedó a medias (2 casos
       en la planilla real). Manda la viva, que es la que se sigue editando.
       El orden —vivas primero, archivadas después— es estable a propósito: una
       cama puede tener DOS episodios el mismo turno (el que egresa y el que
       ingresa ese día, 39 veces en agosto) y quien lea no puede depender de
       cuál venga antes. */
    const clave = function (e) {
      return String(e.ID_CAMA) + '|' + String(e.TURNO_KEY) + '|' + String(e.PATIENT_ID);
    };
    const yaEsta = {};
    vivas.forEach(function (e) { yaEsta[clave(e)] = true; });
    const evos = vivas
      .concat(archivadas.filter(function (e) { return !yaEsta[clave(e)]; }))
      .map(function (e) {
        return {
          ID_CAMA: String(e.ID_CAMA), TURNO_KEY: String(e.TURNO_KEY),
          // Registro Diario (pestaña 📋): lo hecho en cada turno, por cama
          PAC_NOMBRE: e.PAC_NOMBRE, PAC_EDAD: e.PAC_EDAD, PAC_SEXO: e.PAC_SEXO,
          PAC_DIAGNOSTICO: e.PAC_DIAGNOSTICO, VENT_SOPORTE: e.VENT_SOPORTE,
          DIA_ESTADIA: e.DIA_ESTADIA, DIAS_VM: e.DIAS_VM,
          DIAS_VM_PREVIOS: e.DIAS_VM_PREVIOS, DIAS_VNI_PREVIOS: e.DIAS_VNI_PREVIOS,
          RESP_KTR_CANT: e.RESP_KTR_CANT,
          KTM_REALIZADA: e.KTM_REALIZADA, KTM_SUSPENDIDA: e.KTM_SUSPENDIDA,
          KTM_NIVEL_KTR: e.KTM_NIVEL_KTR,
          PROC_RESUMEN: e.PROC_RESUMEN, PLAN_FIRMA_KINE: e.PLAN_FIRMA_KINE,
          EXT_OCURRIO: e.EXT_OCURRIO, DECAN_OCURRIO: e.DECAN_OCURRIO,
          // Vista retrospectiva de CAMAS: la tarjeta se reconstruye con lo que
          // se registró ESE día, no con el ocupante actual de la cama.
          PATIENT_ID: e.PATIENT_ID, COD_PACIENTE: e.COD_PACIENTE,
          VENT_VIA_AEREA: e.VENT_VIA_AEREA_FINAL || e.VENT_VIA_AEREA || '',
          VENT_MODO: e.VENT_MODO_FINAL || e.VENT_MODO || '',
          KTM_NIVEL: e.KTM_NIVEL_KTR, FASE_JSON: e.FASE_JSON,
        };
      });
    /* Los ANEXOS del día viajan pegados a su evolución (24-ago-2026): el sello
       del ➕ en el Registro Diario lleva una × para borrarlo, y esa × necesita
       la identidad real de la fila (ID_PROC) — nunca «el nombre más parecido».
       Solo TIPO_PROC='anexo': los procedimientos del guardado no se borran
       desde el Registro (se corrigen re-guardando la evolución). Cada anexo se
       consume en UNA evolución: en una cama rotada, el pid decide de quién es,
       y el anexo sin pid (cama reparada a mano) se pega al primero que calce. */
    try {
      const anexos = repoLeerFiltrado('PROCEDIMIENTOS', 'FECHA', function (k) { return _statISO(k) === f; })
        .filter(function (p) { return String(p.TIPO_PROC) === 'anexo'; });
      if (anexos.length) {
        const usado = {};
        evos.forEach(function (e) {
          const propios = [];
          anexos.forEach(function (p, i) {
            if (usado[i]) return;
            if (String(p.ID_CAMA) !== String(e.ID_CAMA)) return;
            if ((_statISO(p.FECHA) + '-' + String(p.TURNO)) !== String(e.TURNO_KEY)) return;
            const pp = String(p.PATIENT_ID || ''), pe = String(e.PATIENT_ID || '');
            if (pp && pe && pp !== pe) return;
            usado[i] = true;
            propios.push({ id: String(p.ID_PROC), nombre: String(p.NOMBRE_PROC || ''), ts: String(p.TIMESTAMP || '') });
          });
          if (propios.length) e.ANEXOS = propios;
        });
      }
    } catch (e2) { /* sin anexos legibles: el Registro sale igual, sin × */ }
    return ok(evos);
  } catch (e) { return err('obtenerEvosDelDia: ' + e.message, ERR.INTERNO, e); }
}

/**
 * ⚡ Historial de TODA LA UNIDAD en un solo viaje (v7.14, 23-nov-2026, Diego: «lo que más me
 * importa es la velocidad»). El historial por paciente lee seis hojas por cada cambio de cama;
 * esto lee cada hoja UNA vez para todos los pacientes en cama, y el navegador lo guarda: pasar
 * de una sábana a otra ya no sale a Google (como Kaptus Estación).
 * Las evoluciones viajan en columnas (nombres una vez + filas) para pesar menos.
 * @return {{ok, data:{porPid:{pid:{hitos,evoluciones,gsa,kaptus,kaptusEventos}}, evoCols:[...], leidoEn}}}
 */
function obtenerHistorialUnidad() {
  try {
    const camas = repoLeerTodos('CAMAS_ESTADO').filter(function (c) { return esVerdadero(c.OCUPADA) && c.PATIENT_ID; });
    const pids = {};
    camas.forEach(function (c) { pids[String(c.PATIENT_ID)] = true; });
    const enPids = function (v) { return pids[String(v).trim()] === true; };
    const porPid = {};
    Object.keys(pids).forEach(function (p) { porPid[p] = { hitos: [], evoluciones: [], gsa: [], kaptus: [], kaptusEventos: [] }; });
    if (!Object.keys(pids).length) return ok({ porPid: porPid, evoCols: [], leidoEn: _tsAhora() });
    const meter = function (lista, campo) {
      lista.forEach(function (f) { const b = porPid[String(f.PATIENT_ID).trim()]; if (b) b[campo].push(f); });
    };
    meter(repoLeerFiltrado('TIMELINE', 'PATIENT_ID', enPids), 'hitos');
    meter(repoLeerFiltrado('EVOLUCIONES', 'PATIENT_ID', enPids), 'evoluciones');
    // El archivo casi nunca tiene filas de un paciente en cama, pero mirarlo cuesta una sola columna.
    meter(repoLeerFiltrado('EVOLUCIONES_ARCHIVO', 'PATIENT_ID', enPids), 'evoluciones');
    try { meter(repoLeerFiltrado('GSA_IMPORTADAS', 'PATIENT_ID', enPids).filter(function (g) { return String(g.ESTADO) === 'ok'; }), 'gsa'); } catch (e) { /* sin hoja de gases */ }
    let kc = [], ke = [];
    try { kc = repoLeerFiltrado('KAPTUS_CONTROLES', 'PATIENT_ID', enPids); } catch (e) { /* sin enlace */ }
    try { ke = repoLeerFiltrado('KAPTUS_EVENTOS', 'PATIENT_ID', enPids); } catch (e) { /* sin enlace */ }
    // Los nombres de columna salen de las propias filas (todas traen las mismas en producción).
    const evoCols = [], visto = {};
    Object.keys(porPid).forEach(function (pid) {
      porPid[pid].evoluciones.forEach(function (e) { Object.keys(e).forEach(function (k) { if (!visto[k]) { visto[k] = true; evoCols.push(k); } }); });
    });
    Object.keys(porPid).forEach(function (pid) {
      const b = porPid[pid];
      b.hitos.sort(function (a, c) { return String(c.TIMESTAMP).localeCompare(String(a.TIMESTAMP)); });
      b.evoluciones.sort(function (a, c) { return String(a.TURNO_KEY).localeCompare(String(c.TURNO_KEY)); });
      b.evoluciones = b.evoluciones.map(function (e) { return evoCols.map(function (k) { return e[k] === undefined ? '' : e[k]; }); });
      b.gsa.sort(function (a, c) { return (String(a.FECHA) + a.HORA).localeCompare(String(c.FECHA) + c.HORA); });
      b.kaptus = (typeof _kaptusControlesDeFilas === 'function') ? _kaptusControlesDeFilas(kc.filter(function (f) { return String(f.PATIENT_ID).trim() === pid; })) : [];
      b.kaptusEventos = (typeof _kaptusEventosDeFilas === 'function') ? _kaptusEventosDeFilas(ke.filter(function (f) { return String(f.PATIENT_ID).trim() === pid; })) : [];
    });
    return ok({ porPid: porPid, evoCols: evoCols, leidoEn: _tsAhora() });
  } catch (e) { return err('obtenerHistorialUnidad: ' + e.message, ERR.INTERNO, e); }
}

/**
 * Historial de un episodio: hitos + evoluciones (activas y archivadas), por PATIENT_ID.
 */
function obtenerHistorialPaciente(idCama, patientId) {
  try {
    if (!patientId) {
      const rc = obtenerCama(idCama);
      if (rc.ok && rc.data.PATIENT_ID) patientId = rc.data.PATIENT_ID;
    }
    let hitos = patientId
      ? repoLeerTodos('TIMELINE', 'PATIENT_ID', patientId)
      : repoLeerTodos('TIMELINE', 'ID_CAMA', String(idCama));
    hitos.sort((a, b) => String(b.TIMESTAMP).localeCompare(String(a.TIMESTAMP)));

    let evos = [];
    if (patientId) {
      evos = repoLeerTodos('EVOLUCIONES', 'PATIENT_ID', patientId)
        .concat(repoLeerTodos('EVOLUCIONES_ARCHIVO', 'PATIENT_ID', patientId));
    } else {
      evos = repoLeerTodos('EVOLUCIONES', 'ID_CAMA', String(idCama));
    }
    evos.sort((a, b) => String(a.TURNO_KEY).localeCompare(String(b.TURNO_KEY)));

    // 🧪 Los gases importados del laboratorio (tanda 2b) viajan con el
    // historial: la hoja diaria los mezcla en su fila GSA.
    const gsa = (typeof gsaDeEpisodio === 'function') ? gsaDeEpisodio(patientId) : [];
    // 📱 Los controles que subió Kaptus (enlace RCE Kaptus): llenan la sábana.
    const kaptus = (typeof kaptusControlesDeEpisodio === 'function') ? kaptusControlesDeEpisodio(patientId) : [];
    // 📱 RCE by Kaptus: los eventos que anotó el teléfono (se ven en la sábana).
    const kaptusEventos = (typeof kaptusEventosDeEpisodio === 'function') ? kaptusEventosDeEpisodio(patientId) : [];
    return ok({ hitos, evoluciones: evos, gsa: gsa, kaptus: kaptus, kaptusEventos: kaptusEventos });
  } catch (e) { return err('obtenerHistorialPaciente: ' + e.message, ERR.INTERNO, e); }
}


/**
 * Anula un evento único ya guardado en un turno (marcado por error):
 * borra sus columnas, lo quita de los procedimientos, recalcula el estado
 * final de VA y los pliegues de contadores, regenera el texto y re-sincroniza
 * la cama (incluidas las fechas de inicio de soporte/VA para que los días
 * no se reinicien). Solo permitido si NO existen evoluciones posteriores del
 * paciente (para no romper la historia construida sobre el evento).
 */
function anularEvento(datos, ctx) {
  const idCama = String(datos.idCama || datos.ID_CAMA || '');
  const turnoKey = String(datos.turnoKey || datos.TURNO_KEY || '');
  const tipo = String(datos.tipo || '');
  if (!idCama || !turnoKey || !tipo) return err('Faltan idCama/turnoKey/tipo.', ERR.VALIDACION);
  // 10-dic-2026 (Diego): anular exige un motivo (de la lista, u «Otro: …»). Queda en AUDIT_LOG con la acción.
  const _motivo = String(datos.motivo || '').trim();
  if (_motivo.length < 4) return err('Elige el motivo de la anulación.', ERR.VALIDACION);

  const GRUPOS = {
    pve_ext: ['PVE_RESULTADO','PVE_FR_MOTIVOS','PVE_SC_RAZON','PVE_SC_DET','PVE_VAL','EXT_OCURRIO','EXT_HORA','EXT_TS','EXT_TIPO','EXT_MOTIVO','EXT_POST_DET','EXT_PE_VA','EXT_PE_SOP','EXT_PE_MODO'],
    reintub: ['REINTUB_TOT_N','REINTUB_TOT_CM','REINTUB_MODO','REINTUB_PARAMS','REINTUB_HORA','REINTUB_SOP_PREV','EXT_REINTUB','EXT_REINTUB_RAZ','REINTUB_SOP_POST','REINTUB_VT','REINTUB_FR','REINTUB_PEEP','REINTUB_FIO2','REINTUB_SPO2','REINTUB_PMAX','REINTUB_PPL','REINTUB_AUTOPEEP','REINTUB_PS','REINTUB_PAFI'],
    intub:   ['INTUB_OCURRIO','INTUB_HORA','INTUB_DET','INTUB_SOP_PREVIO','INTUB_VA_PREVIA','INTUB_MODO_PREVIO','INTUB_VA_POST','INTUB_SOP_POST','INTUB_MODO_POST','INTUB_TOT_N','INTUB_TOT_CM','INTUB_VT','INTUB_FR','INTUB_PEEP','INTUB_FIO2','INTUB_SPO2'],
    decan:   ['DECAN_OCURRIO','DECAN_TIPO','DECAN_QUEDA_DISP','DECAN_QUEDA_FLUJO','DECAN_QUEDA_SPO2','DECAN_DET','DECAN_RECANUL'],
    desvinc: ['DESVINC_OCURRIO','DESVINC_HORA','DESVINC_A','DESVINC_MOTIVO','DESVINC_RECONEXION','DESVINC_HORA_RECON','DESVINC_HORAS','DESVINC_DET'],
    cambio_tot: ['TOT_CAMBIO','TOT_CAMBIO_MOTIVO'],
    cambio_tqt: ['TQT_CAMBIO','TQT_CAMBIO_MOTIVO'],
  };
  const PROCS_QUITAR = {
    pve_ext: ['PVE','EXTUBACIÓN C/PROTOCOLO','EXTUBACIÓN S/PROTOCOLO','AUTOEXTUBACIÓN','EXTUBACIÓN ACCIDENTAL'],
    reintub: ['REINTUBACIÓN'],
    intub:   ['INTUBACIÓN'],
    decan:   ['DECANULACIÓN','RECANULACIÓN'],
    desvinc: ['DESVINCULACIÓN'],
    cambio_tot: ['CAMBIO TOT'],
    cambio_tqt: ['CAMBIO TQT'],
  };
  if (!GRUPOS[tipo]) return err('Tipo de evento desconocido: ' + tipo, ERR.VALIDACION);

  return conLock(function () {
    // 🔴 10-dic-2026 (revisión de Manuel, falla 2): leer la evolución y revisar de quién es DENTRO del candado;
    // antes se hacía afuera y, entre la revisión y la escritura, la cama podía cambiar de paciente.
    const evoR = obtenerEvolucion(idCama, turnoKey, datos.patientId);
    if (!evoR.ok) return evoR;   // p. ej. la cama tuvo dos pacientes ese turno
    if (!evoR.data) return err('No existe evolución para ese turno.', ERR.VALIDACION);
    const evo = evoR.data;

    /* 🔴 CANDADO MÍNIMO. Al final, `anularEvento` llama a `_syncCamaDesdeEvolucion`
       con los datos de la evolución: vía aérea, soporte, modo, fechas de inicio.
       Si esa evolución es de un episodio que ya no ocupa la cama, ese sync le
       reescribe el censo AL OCUPANTE ACTUAL — escribe más lejos que el bug que
       esta tanda vino a cerrar. Anular sobre episodios cerrados es deuda conocida
       y queda fuera (NO3 del PRD); lo que no puede pasar es que toque a un tercero. */
    const _camaAnu = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', idCama);
    const _pidCama = String((_camaAnu && _camaAnu.PATIENT_ID) || '');
    const _pidEvo = String(evo.PATIENT_ID || '');
    if (_pidCama && _pidEvo && _pidCama !== _pidEvo) {
      return err('Esa evolución es de un episodio anterior de la cama ' + idCama + '. Anular desde ' +
        'aquí le reescribiría el estado al paciente que está ahora.', ERR.VALIDACION);
    }

    // Guard: sin evoluciones posteriores del mismo paciente
    const posteriores = repoLeerTodos('EVOLUCIONES', 'PATIENT_ID', evo.PATIENT_ID)
      .filter(function (e) { return String(e.TURNO_KEY) > turnoKey; });
    if (posteriores.length) {
      return err('Solo se puede anular un evento desde la ÚLTIMA evolución del paciente (hay ' +
        posteriores.length + ' turnos posteriores que se construyeron sobre este estado).', ERR.VALIDACION);
    }

    const tipos = [tipo];
    // Anular la extubación arrastra la reintubación anidada del mismo turno
    if (tipo === 'pve_ext' && esVerdadero(evo.EXT_REINTUB)) tipos.push('reintub');
    tipos.forEach(function (t) {
      GRUPOS[t].forEach(function (c) { evo[c] = ''; });
      if (t === 'reintub') {
        repoEliminarDonde('REINTUBACIONES', function (r) { return String(r.ID_REINTUB) === evo.ID_EVOLUCION + '_REINTUB'; });
        evo.N_REINTUB = Math.max(0, (parseInt(evo.N_REINTUB) || 1) - 1);
      }
    });

    // Procedimientos: quitar los del evento
    let procs = [];
    try { procs = JSON.parse(evo.PROC_JSON || '[]') || []; } catch (e) {}
    const quitar = tipos.reduce(function (a, t) { return a.concat(PROCS_QUITAR[t]); }, []);
    procs = procs.filter(function (p) {
      const up = String(p).toUpperCase();
      return !quitar.some(function (q) { return up === q || up.indexOf(q + ' ') === 0; });
    });
    evo.PROC_JSON = JSON.stringify(procs);
    evo.PROC_RESUMEN = procs.join(', ');
    evo.PROC_CANTIDAD = procs.length;

    // Estado final de VA y pliegue de contadores vuelven al estado del turno
    if (tipo !== 'cambio_tot' && tipo !== 'cambio_tqt') {
      evo.VENT_VIA_AEREA_FINAL = evo.VENT_VIA_AEREA;
      evo.VENT_SOPORTE_FINAL = evo.VENT_SOPORTE;
      evo.VENT_MODO_FINAL = evo.VENT_MODO;
      if (tipo === 'pve_ext' || tipo === 'decan') {
        const dvm = parseInt(evo.DIAS_VM) || 0;
        evo.DIAS_VM_PREVIOS = Math.max(0, (parseInt(evo.DIAS_VM_PREVIOS) || 0) - dvm);
      }
    }

    evo.TEXTO_GENERADO = generarTextoEvolucion(evo);
    repoUpsert('EVOLUCIONES', 'ID_EVOLUCION', evo.ID_EVOLUCION, evo);

    // Re-sincronizar la cama y restaurar las fechas de inicio (para que los
    // contadores de días de VM/VA no se reinicien tras la anulación)
    const fecha = _statISO(evo.FECHA);
    const rc = obtenerCama(idCama);
    const cama = rc.ok ? rc.data : {};
    _syncCamaDesdeEvolucion(idCama, cama, evo, evo.TURNO, turnoKey, fecha, evo.PATIENT_ID);
    if (tipo !== 'cambio_tot' && tipo !== 'cambio_tqt') {
      const rest = function (iso, n) {
        const dt = new Date(iso + 'T12:00:00');
        dt.setDate(dt.getDate() - n);
        return Utilities.formatDate(dt, leerConfig('TIMEZONE', 'America/Santiago'), 'yyyy-MM-dd');
      };
      const campos = {};
      const dvm = parseInt(evo.DIAS_VM) || 0, dva = parseInt(evo.DIAS_VA) || 0;
      // ARRASTRE (D7): esta restauración deriva la fecha de inicio RESTANDO los
      // días que traía la evolución. Sobre una fecha corregida por la
      // coordinación eso la deshace en silencio — y era el segundo camino por
      // el que la corrección de un egresado de 28 días se perdía. Aquí no se
      // suelta la marca: anular un evento no abre un tramo clínico nuevo, lo
      // que hace es borrar uno que se había marcado por error.
      const _camaAct = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', idCama) || {};
      if (evo.VENT_SOPORTE === 'VM' && fecha && !coordCampoCorregido(_camaAct, 'FECHA_INICIO_SOPORTE')) campos.FECHA_INICIO_SOPORTE = rest(fecha, dvm);
      if (evo.VENT_VIA_AEREA && evo.VENT_VIA_AEREA !== 'Natural' && fecha && !coordCampoCorregido(_camaAct, 'FECHA_INICIO_VA')) campos.FECHA_INICIO_VA = rest(fecha, dva);
      if (Object.keys(campos).length) repoActualizar('CAMAS_ESTADO', 'ID_CAMA', idCama, campos);
    }

    return ok({
      idEvolucion: evo.ID_EVOLUCION, idCama: idCama, patientId: evo.PATIENT_ID || '',
      turnoKey: turnoKey, accion: 'anular_' + tipos.join('+'), entidad: 'EVOLUCIONES',
      TEXTO_GENERADO: evo.TEXTO_GENERADO || '',
    });
  });
}

// ── Ciclo de prono ──────────────────────────────────────────────────────────
//  Una sesión de prono puede durar VARIOS DÍAS, así que la hora sola no basta:
//  se sella el momento real (fecha del turno resuelta contra la hora escrita —
//  el turno Noche cruza la medianoche) y la cuenta se cierra en la evolución
//  que supina, contra la pronación abierta del episodio. Da igual quién prone y
//  quién supine, ni cuántos turnos pasen en medio.

/**
 * Nombre del procedimiento de un ciclo de posición, en la forma CANÓNICA:
 * «PRONO 20:03 HRS» / «SUPINACIÓN 07:30 HRS» (sin hora, el nombre pelado).
 *
 * 🔴 Este formato NO es decorativo: es EL MISMO que arma `_autoProcs()` en el
 * front (v2/index.html) al marcar la casilla del turno. Coincidir carácter a
 * carácter es lo que hace que el `Set` del guardado deduplique — si el ➕
 * escribiera «PRONO» y el formulario «PRONO 20:03 HRS», la misma pronación
 * entraría DOS VECES a PROCEDIMIENTOS y la estadística contaría dos ciclos.
 * La guardia `prono_desde_el_mas.js` compara las dos formas.
 */
function _procNombreCiclo(clave, hora) {
  const base = (String(clave || '').toUpperCase() === 'SUPINO') ? 'SUPINACIÓN' : 'PRONO';
  const h = String(hora || '').trim();
  return h ? (base + ' ' + h + ' HRS') : base;
}

/** Sella PRONO_INICIO_TS / SUPINO_TS y cierra PRONO_HORAS al supinar. */
function _pronoSellarCiclo(idCama, turnoKey, fecha, turno, datos, _evos) {
  if (esVerdadero(datos.RESP_PRONO_EVENTO)) {
    datos.PRONO_INICIO_TS = _tsEventoTurno(fecha, turno, datos.RESP_PRONO_HORA);
  }
  if (esVerdadero(datos.RESP_SUPINO_EVENTO)) {
    const ts = _tsEventoTurno(fecha, turno, datos.RESP_SUPINO_HORA);
    datos.SUPINO_TS = ts;
    // si se pronó y supinó en el mismo turno, el inicio es el de esta misma fila
    const ini = datos.PRONO_INICIO_TS || _pronoAbiertoTS(idCama, turnoKey, _evos);
    const h = ini ? _horasEntreTS(ini, ts) : '';
    datos.PRONO_HORAS = (h === '' ? '' : h);
  }
}

/** ¿El formulario trajo la fecha de ingreso ESCRITA (campo de la v6.26)? Solo
 *  entonces el momento de ingreso manda sobre los relojes del soporte y de la
 *  vía aérea; un cliente viejo (o un banco de prueba sin el campo) sigue igual. */
function _ingresoEscrito(d) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String((d && d.PAC_FECHA_INGRESO) || ''));
}

/* ── Filtros del circuito: «las dos puertas escriben» (Diego, 14-sep-2026) ──
   Las fechas de Trachcare/HEPA/HME se escriben desde el formulario de
   evolución Y desde la lista de ventiladores por cama, sobre el MISMO dato
   (CAMAS_ESTADO.DISP_*_FECHA). El choque: un colega abre su panel a las 08:00
   (que carga las fechas de la cama), otro corrige el HME desde la lista a las
   08:10, y el primero guarda a las 08:30 sin haber tocado el HME — su panel
   todavía tiene la fecha vieja y la pisaría. Es la misma trampa de la cama 17
   con los días de VM.

   🔴 La regla es «manda la ÚLTIMA EDICIÓN», no «manda la fecha mayor»: si la
   corrección de la lista fue a una fecha MÁS ANTIGUA (la etiqueta real lo
   era), «la mayor manda» conservaría la equivocada y borraría la corrección
   en silencio.

   Cómo se sabe qué tocó el colega: el formulario manda DISP_ORIG_JSON
   (transitorio, como PAC_RUT: no es columna) con lo que CARGÓ al abrirse.
   Campo igual al original = no lo tocó; si además la cama ya no coincide con
   ese original, la cama es más nueva y manda. Un payload viejo sin
   DISP_ORIG_JSON se comporta como siempre. */
const _DISP_PUERTAS = [
  { k: 'hme',  payload: 'DISP_HME_FECHA',  cama: 'DISP_HME_FECHA' },
  { k: 'hepa', payload: 'DISP_HEPA_FECHA', cama: 'DISP_HEPA_FECHA' },
  { k: 'tc',   payload: 'VENT_FECHA_SONDA', cama: 'DISP_TC_FECHA' },
];
function _dispOrigDe(d) {
  try { const j = JSON.parse(String((d && d.DISP_ORIG_JSON) || '') || 'null'); return (j && typeof j === 'object') ? j : null; }
  catch (e) { return null; }
}
/* Normaliza a 'yyyy-MM-dd' sin depender de svc_stats (los arneses de las
   guardias cargan svc_evoluciones solo, y _statISO vive allá). */
function _dispIso(v) {
  if (!v) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return (typeof _statISO === 'function') ? _statISO(v) : v.toISOString().slice(0, 10);
  }
  return String(v).slice(0, 10);
}
/** Devuelve la fecha que debe valer para un filtro: la del payload, salvo que
 *  el colega no la haya tocado y la cama la tenga más nueva. Pura, para la guardia. */
function _dispRespetaEdicion(k, payloadVal, camaVal, orig) {
  if (!orig || !(k in orig)) return payloadVal;
  const o = _dispIso(orig[k]), p = _dispIso(payloadVal), c = _dispIso(camaVal);
  if (p === o && c !== o) return camaVal;
  return payloadVal;
}
/** Corrige EN EL PAYLOAD los filtros que otro editó después de abrir el panel. */
function _dispAplicarUltimaEdicion(datos, cama, orig) {
  if (orig === undefined) orig = _dispOrigDe(datos);
  if (!orig || !cama) return [];
  const corregidos = [];
  _DISP_PUERTAS.forEach(function (p) {
    const antes = datos[p.payload];
    const bueno = _dispRespetaEdicion(p.k, antes, cama[p.cama], orig);
    if (_dispIso(bueno) !== _dispIso(antes)) { datos[p.payload] = _dispIso(bueno); corregidos.push(p.k); }
  });
  return corregidos;
}
/** El sello DISP_EDIT_JSON que le corresponde a la cama tras este guardado. */
function _dispSelloEdicion(cama, evo, fecha) {
  let sello = {};
  try { sello = JSON.parse(String((cama && cama.DISP_EDIT_JSON) || '') || '{}') || {}; } catch (e) { sello = {}; }
  if (typeof sello !== 'object') sello = {};
  _DISP_PUERTAS.forEach(function (p) {
    const nuevo = _dispIso(evo[p.payload]), viejo = _dispIso(cama && cama[p.cama]);
    if (nuevo && nuevo !== viejo) sello[p.k] = { ts: ahoraTS(), f: String(evo.PLAN_FIRMA_KINE || ''), o: 'evolucion', t: String(fecha || '') };
  });
  return JSON.stringify(sello);
}

/**
 * Momento de la pronación ABIERTA del episodio (la última sin supinación
 * posterior), mirando los turnos anteriores a turnoKey. '' si no hay ninguna.
 *
 * `_evos` (opcional): el episodio ya leído por quien llama, en la misma
 * petición y sin escrituras de por medio. Ver obtenerEvolucionPrevia.
 */
function _pronoAbiertoTS(idCama, turnoKey, _evos) {
  try {
    const evos = _evos || repoLeerTodos('EVOLUCIONES', 'ID_CAMA', String(idCama));
    const objetivo = String(turnoKey || '');
    const previas = evos
      .filter(e => { const k = String(e.TURNO_KEY || ''); return k && (!objetivo || k < objetivo); })
      .sort((a, b) => String(a.TURNO_KEY).localeCompare(String(b.TURNO_KEY)));
    let abierto = '';
    previas.forEach(e => {
      if (esVerdadero(e.RESP_PRONO_EVENTO) && e.PRONO_INICIO_TS) abierto = String(e.PRONO_INICIO_TS);
      if (esVerdadero(e.RESP_SUPINO_EVENTO)) abierto = '';
    });
    return abierto;
  } catch (e) { return ''; }
}

/** ¿El nombre o el RUT del formulario son los de OTRA cama ocupada (y no los de esta)? Devuelve esa cama o ''. */
function _identidadDeOtraCama(datos, cama, idCama) {
  const norm = function (x) { return String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim(); };
  const rutN = function (x) { return String(x || '').replace(/[^0-9kK]/g, '').toUpperCase(); };
  const nom = norm(datos && datos.PAC_NOMBRE), rut = rutN(datos && datos.PAC_RUT);
  // Solo la evolución de un paciente que YA está en la cama (un ingreso no: existen los homónimos).
  if (!cama || !esVerdadero(cama.OCUPADA) || esVerdadero(datos && datos.ES_INGRESO)) return '';
  const nomPropio = nom && norm(cama.NOMBRE) && nom !== norm(cama.NOMBRE), rutPropio = rut && rut !== rutN(cama.RUT);
  if (!nomPropio && !rutPropio) return '';
  let otra = '';
  let camas = [];
  try { camas = repoLeerTodos('CAMAS_ESTADO') || []; } catch (e) { return ''; }   // si no se puede revisar, no frena el guardado
  camas.some(function (c) {
    if (String(c.ID_CAMA) === String(idCama) || !esVerdadero(c.OCUPADA)) return false;
    if ((rutPropio && rutN(c.RUT) && rutN(c.RUT) === rut) || (nomPropio && norm(c.NOMBRE) && norm(c.NOMBRE) === nom)) { otra = String(c.ID_CAMA); return true; }
    return false;
  });
  return otra;
}


// ════════════════════════════════════════════════════════════════════
// ── svc_gsa.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_gsa.gs — Los gases y el laboratorio del paciente (hoja GSA_IMPORTADAS).
 *
 * 10-dic-2026 (Diego: «ya tenemos otra forma de pegarlos y agregarlos a cada paciente… no lo usamos, sácalo junto
 * con lo de las 06:30»): se RETIRÓ la importación desde los PDF de Drive (tanda 2b, sep-2026), su bandeja «sin
 * emparejar», el diagnóstico y el disparador de las 06:30. El botón ya había salido de la pantalla en la v7.15.
 * Queda lo que se usa: pegar el laboratorio desde la tarjeta de la cama (GSA_PEGAR) y leerlo para la hoja diaria,
 * la hoja impresa y el historial. Las filas que ya se importaron siguen en la hoja y se siguen leyendo igual.
 *
 * 🪤 El turno se calcula en el SERVIDOR con turnoLogicoServidor (infra_fechas.gs), que lee TURNO_DIA_INICIO /
 * TURNO_NOCHE_INICIO de CONFIG igual que el cliente: un gas de las 04:00 cae en la NOCHE del día anterior.
 * 🔒 Se guarda por PATIENT_ID; ni RUT ni nombre.
 */

/** Qué se lee de cada informe: [columna, expresión que ubica la línea]. */
const _GSA_CAMPOS = [
  ['PH', /^\s*pH\s/],                          // sensible a mayúsculas: «PH Y GASES» es el título
  ['PACO2', /Presi[oó]n\s+CO2/i], ['PAO2', /Presi[oó]n\s+O2/i],
  ['EB', /Exceso de Base/i], ['HCO3', /Bicarbonato/i],
  ['FIO2', /^\s*FIO2\b/i], ['PAFI', /PO2\s*\/\s*FIO2/i],
  ['SATO2', /Saturaci[oó]n de O2/i], ['LACTATO', /^\s*Lactato\b/i],
  ['HB', /^\s*Hemoglobina\b/i], ['HTO', /^\s*Hematocrito\b/i],
  ['PLAQUETAS', /Rcto\.?\s*Plaquetas/i], ['INR', /^\s*INR\b/],
  ['K', /^\s*K\+/], ['NA', /^\s*Na\+/], ['GLICEMIA', /^\s*Glucosa\b/i],
  ['PCR', /Prote[ií]na C Reactiva/i],
];

/** Gases importados de una FECHA de reloj, por PATIENT_ID (para la hoja impresa). */
function gsaDelDia(fecha, pids) {
  try {
    const f = String(fecha || hoyISO()).slice(0, 10);
    const quiero = {};
    (pids || []).forEach(function (p) { if (p) quiero[String(p)] = true; });
    const out = {};
    repoLeerFiltrado('GSA_IMPORTADAS', 'FECHA', function (k) { return String(k).slice(0, 10) === f; }).forEach(function (g) {
      const pid = String(g.PATIENT_ID || '');
      if (!pid || String(g.ESTADO) !== 'ok') return;
      if (Object.keys(quiero).length && !quiero[pid]) return;
      (out[pid] = out[pid] || []).push(g);
    });
    Object.keys(out).forEach(function (pid) { out[pid].sort(function (a, b) { return String(a.HORA).localeCompare(String(b.HORA)); }); });
    return ok(out);
  } catch (e) { return err('gsaDelDia: ' + e.message, ERR.INTERNO, e); }
}

/** Gases importados de un episodio (viajan con el historial → hoja diaria). */
function gsaDeEpisodio(patientId) {
  const pid = String(patientId || '');
  if (!pid) return [];
  try {
    return repoLeerTodos('GSA_IMPORTADAS', 'PATIENT_ID', pid)
      .filter(function (g) { return String(g.ESTADO) === 'ok'; })
      .sort(function (a, b) { return (String(a.FECHA) + a.HORA).localeCompare(String(b.FECHA) + b.HORA); });
  } catch (e) { return []; }
}

/**
 * 🧪 Informe del laboratorio pegado desde la TARJETA de la cama (1-dic-2026, Diego: «pegar la GSA en la misma tarjeta
 * con un ícono de laboratorio; agrega PCR, lactato y leucocitos»). El texto se lee en el navegador y aquí llegan
 * solo los números: va a GSA_IMPORTADAS como un gas emparejado, así sale en la hoja diaria igual que los del PDF.
 */
function gsaPegarCama(datos, ctx) {
  return conLock(function () {
    try {
      const d = datos || {};
      const idCama = String(d.idCama || '');
      const cama = repoLeerTodos('CAMAS_ESTADO', 'ID_CAMA', idCama)[0];
      if (!cama || !esVerdadero(cama.OCUPADA) || !cama.PATIENT_ID) return err('La cama ' + (idCama || '—') + ' no tiene un paciente hospitalizado.', ERR.VALIDACION);
      const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(d.fecha || '')) ? String(d.fecha) : hoyISO();
      const hora = /^\d{2}:\d{2}$/.test(String(d.hora || '')) ? String(d.hora) : _horaAhora();
      const v = d.valores || {};
      const CL = ['PH', 'PACO2', 'PAO2', 'HCO3', 'EB', 'SATO2', 'FIO2', 'PAFI', 'LACTATO', 'HB', 'HTO', 'PLAQUETAS', 'INR', 'K', 'NA', 'GLICEMIA', 'PCR', 'LEUCOCITOS'];
      const fila = {};
      let n = 0;
      CL.forEach(function (k) { const x = Number(v[k]); if (v[k] !== '' && v[k] !== null && v[k] !== undefined && isFinite(x)) { fila[k] = x; n++; } });
      if (!n) return err('No llegó ningún valor del informe.', ERR.VALIDACION);
      // 6-dic-2026 (Diego: «el gas se guardaba dos veces»): el MISMO informe (mismo paciente, fecha, hora y valores)
      // pegado de nuevo no crea otra fila; se responde con la que ya estaba.
      const ya = repoLeerTodos('GSA_IMPORTADAS', 'PATIENT_ID', String(cama.PATIENT_ID)).find(function (g) {
        return String(g.FECHA).slice(0, 10) === fecha && String(g.HORA).slice(0, 5) === hora && String(g.ESTADO) === 'ok' &&
          Object.keys(fila).every(function (k) { return Number(g[k]) === fila[k]; });
      });
      if (ya) return ok({ entidad: 'GSA_IMPORTADAS', accion: 'laboratorio ya guardado cama ' + idCama, id: String(ya.ID_GSA), n: n, repetido: true });
      const tl = turnoLogicoServidor(fecha, hora);
      const quien = (ctx && ctx.firma) ? ctx.firma : 'la unidad';
      const id = 'pegado-' + Utilities.getUuid();
      repoInsertar('GSA_IMPORTADAS', Object.assign({ ID_GSA: id, PATIENT_ID: String(cama.PATIENT_ID), ID_CAMA: idCama, FECHA: fecha, HORA: hora,
        TURNO_KEY: tl.turnoKey, ARCHIVO: 'pegado en el RCE', ARCHIVO_ID: '', PETICION: '', TS_IMPORT: ahoraTS(), ESTADO: 'ok',
        DETALLE: 'pegado desde la tarjeta por ' + quien }, fila));
      return ok({ entidad: 'GSA_IMPORTADAS', accion: 'laboratorio pegado cama ' + idCama, id: id, n: n, turnoKey: tl.turnoKey });
    } catch (e) { return err('gsaPegarCama: ' + e.message, ERR.INTERNO, e); }
  });
}

/**
 * Lo que queda del disparador de las 06:30 (retirado el 10-dic-2026): si en el proyecto sigue instalado, la próxima
 * vez que despierte se BORRA SOLO y no hace nada. Así no hay que acordarse de quitarlo a mano ni llegan correos de
 * «función no encontrada».
 */
function gsaImportarDesdeTrigger() {
  try {
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === 'gsaImportarDesdeTrigger') ScriptApp.deleteTrigger(t);
    });
  } catch (e) { /* sin permiso para ver disparadores: no importa, no hace nada igual */ }
  return { ok: false, error: 'RETIRADO' };
}


// ════════════════════════════════════════════════════════════════════
// ── svc_indicadores.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_indicadores.gs — Tablero de indicadores centinela (jul-2026).
 *
 * Calcula desde el registro diario (EVOLUCIONES + EVOLUCIONES_ARCHIVO +
 * REINTUBACIONES + ARCHIVO_PACIENTES), con numerador y denominador visibles.
 * Definiciones acordadas con la coordinación (alineadas al análisis M. Fuentes):
 *  - Fracaso de extubación: se muestran LOS DOS (Diego, 10-dic-2026): ≤24 h (= precoz, el oficial del celular)
 *    y ≤48 h (precoz <24 h + tardío 24–48 h; `fracaso`/`fracasoPct` siguen siendo el de 48 h). Denominador: extubaciones programadas
 *    (protocolo + fuera de protocolo); autoextubación/accidental van aparte.
 *  - Autoextubaciones por 100 días-VM (meta 1–2; días-VM = paciente-días con VM).
 *  - Fuera de protocolo = EXT_TIPO sin_protocolo o sin_condiciones (meta <25%).
 *  - PVE por 100 paciente-día (PVE_VAL='si').
 *  - Mortalidad SIN ajuste por gravedad (el ajuste se hace fuera, por RUT).
 * La tendencia mensual mezcla los meses de la plataforma con la hoja
 * INDICADORES_HISTORICO (sembrada desde el análisis histórico), marcando fuente.
 */

/**
 * Campos de EVOLUCIONES que este cálculo necesita — 21 de 386 (ago-2026, Ola 3).
 *
 * 🔴 **Si agregas un `e.CAMPO` al cálculo, agrégalo también acá.** Lo que no
 * esté en esta lista se lee como vacío y el indicador que dependa de él baja
 * a 0 sin avisar. `build/checks/columnas.js` compara esta lista contra los
 * campos que el archivo realmente toca y falla si falta alguno; no es una
 * lista de memoria, es una lista verificada.
 */
const _CAMPOS_INDICADORES = [
  'PATIENT_ID', 'FECHA', 'TURNO_KEY',
  'VENT_SOPORTE', 'VENT_SOPORTE_FINAL', 'VENT_VIA_AEREA', 'VENT_CUFF_EST',
  'EXT_OCURRIO', 'EXT_TIPO', 'EXT_HORA', 'EXT_MOTIVO',
  'PVE_VAL', 'TQT_OCURRIO',
  'KTM_REALIZADA', 'KTM_CANT', 'RESP_KTR_CANT',
  'DESVINC_OCURRIO', 'DESVINC_RECONEXION', 'DESVINC_HORAS',
  'VFON_USADA', 'VFON_MIN',
];

function calcularIndicadores(desde, hasta) {
  try {
    desde = String(desde || '').slice(0, 10);
    hasta = String(hasta || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta) || desde > hasta) {
      return err('Rango de fechas inválido.', ERR.VALIDACION);
    }
    const enR = f => { const s = _statISO(f); return s >= desde && s <= hasta; };
    // 📱 Lo mismo por paciente y día, para la lista de diferencias con el celular (no cambia ninguna cifra).
    const EK = {};
    const ek = (cas, pid, fecha) => { const k = String(pid) + '|' + _statISO(fecha), c = (EK[cas] = EK[cas] || {});
      (c[k] = c[k] || { n: 0, pid: String(pid), fecha: _statISO(fecha) }).n++; };

    const todasEvos = repoLeerColumnas('EVOLUCIONES', _CAMPOS_INDICADORES)
      .concat(repoLeerColumnas('EVOLUCIONES_ARCHIVO', _CAMPOS_INDICADORES));
    const evosR = todasEvos.filter(e => enR(e.FECHA));
    const archivo = repoLeerTodos('ARCHIVO_PACIENTES');
    const camas = repoLeerTodos('CAMAS_ESTADO');

    // ── Denominadores base ──
    // **Día con VM = el paciente estuvo en VM en algún momento del turno**,
    // ya sea al empezarlo (`VENT_SOPORTE`) o al cerrarlo (`VENT_SOPORTE_FINAL`).
    // Decisión de Manuel Fuentes, 8-ago-2026, y corrige un error real: hasta hoy
    // este denominador contaba SOLO el soporte de inicio mientras que la VM
    // prolongada y la mediana pre-TQT (más abajo) ya usaban la definición
    // amplia. Con un paciente que entraba en VNI y terminaba en VM el turno no
    // contaba como día-VM, el denominador se quedaba corto y
    // `autoextPor100VM` se disparaba — medido en 100 contra una meta de 1-2.
    // Ahora el tablero usa UNA sola definición; si se cambia, se cambia en los
    // dos sitios (lo exige `checks/indicadores.js`).
    const _esDiaVM = e => String(e.VENT_SOPORTE) === 'VM' || String(e.VENT_SOPORTE_FINAL) === 'VM';
    const pacDias = {}, vmDias = {};
    evosR.forEach(e => {
      const k = String(e.PATIENT_ID) + '|' + _statISO(e.FECHA);
      pacDias[k] = true;
      if (_esDiaVM(e)) vmDias[k] = true;
    });
    const nPacDias = Object.keys(pacDias).length;
    const nVmDias = Object.keys(vmDias).length;
    const diasRango = Math.round((new Date(hasta) - new Date(desde)) / 864e5) + 1;

    // ── Extubaciones del rango ──
    const PROGRAMADAS = { protocolo: 1, sin_protocolo: 1 };
    const FUERA = { sin_protocolo: 1 };
    // «sin_condiciones» era, hasta v4.1, un tipo dentro de «tipo de extubación».
    // Decisión clínica (jul-2026): NO es una extubación — significa que ese turno
    // no se realizó PVE, y ahora se registra con su razón (PVE_SC_RAZON). Se
    // ignora aquí para que ninguna fila histórica lo cuente como extubación.
    const NO_ES_EXTUBACION = { sin_condiciones: 1 };
    const ACCIDENTALES = { autoextubacion: 1, accidental: 1 };
    const extProg = [];
    let nFuera = 0, nAutoext = 0;
    const motivosFuera = {};   // motivo → {total, noche}
    evosR.forEach(e => {
      if (!esVerdadero(e.EXT_OCURRIO)) return;
      const tipo = String(e.EXT_TIPO || '');
      const esNoche = /Noche$/i.test(String(e.TURNO_KEY || ''));
      if (NO_ES_EXTUBACION[tipo]) return;
      if (ACCIDENTALES[tipo]) { nAutoext++; ek('autoextubaciones', e.PATIENT_ID, e.FECHA); return; }
      if (!PROGRAMADAS[tipo]) return;
      extProg.push({ pid: String(e.PATIENT_ID), fecha: _statISO(e.FECHA), hora: String(e.EXT_HORA || '') });
      ek('extubaciones', e.PATIENT_ID, e.FECHA);
      if (FUERA[tipo]) {
        nFuera++; ek('fueraProtocolo', e.PATIENT_ID, e.FECHA);
        const mot = String(e.EXT_MOTIVO || '').trim() || 'Sin motivo registrado';
        const m = motivosFuera[mot] = motivosFuera[mot] || { total: 0, noche: 0 };
        m.total++; if (esNoche) m.noche++;
      }
    });

    // ── Fracaso: reintubación ≤48 h tras la extubación programada ──
    const reintubs = repoLeerTodos('REINTUBACIONES');
    const reintubPorPid = {};
    reintubs.forEach(r => {
      const pid = String(r.PATIENT_ID || '');
      (reintubPorPid[pid] = reintubPorPid[pid] || []).push({ fecha: _statISO(r.FECHA), hora: String(r.HORA_REINTUBACION || '') });
    });
    const horasEntre = (f1, h1, f2, h2) => {
      const dias = Math.round((new Date(f2) - new Date(f1)) / 864e5);
      const m1 = /^\d{1,2}:\d{2}/.test(h1) ? parseInt(h1) * 60 + parseInt(h1.split(':')[1]) : null;
      const m2 = /^\d{1,2}:\d{2}/.test(h2) ? parseInt(h2) * 60 + parseInt(h2.split(':')[1]) : null;
      if (m1 !== null && m2 !== null) return dias * 24 + (m2 - m1) / 60;
      return dias * 24;   // sin horas: aproximación por días (0=mismo día→precoz, 1→24h, 2→48h)
    };
    // El criterio de las 48 h se aplica UNA sola vez por extubación y de aquí
    // salen los dos consumidores: el total del rango y la tendencia mensual.
    // Antes se emparejaba dos veces (aquí y al armar la tendencia) con dos
    // copias del mismo criterio clínico: coincidían por suerte, y si alguien
    // corregía una definición —la ventana, el orden de los candidatos— el
    // tablero podía quedar diciendo dos verdades distintas sobre el mismo mes.
    let nPrecoz = 0, nTardio = 0;
    const porMes = {};   // 'aaaa-mm' → { ext, fra }
    extProg.forEach(x => {
      const m = x.fecha.slice(0, 7);
      const mes = porMes[m] = porMes[m] || { ext: 0, fra: 0 };
      mes.ext++;
      let mejor = null;
      (reintubPorPid[x.pid] || []).forEach(r => {
        if (r.fecha < x.fecha) return;
        const h = horasEntre(x.fecha, x.hora, r.fecha, r.hora);
        if (h >= 0 && h <= 48 && (mejor === null || h < mejor)) mejor = h;
      });
      if (mejor === null) return;
      mes.fra++; ek('fracaso', x.pid, x.fecha);
      if (mejor < 24) { nPrecoz++; ek('fracaso24', x.pid, x.fecha); } else nTardio++;
    });
    const nFracaso = nPrecoz + nTardio;

    // ── PVE, TQT, VM prolongada, atenciones ──
    const nPVE = evosR.filter(e => String(e.PVE_VAL) === 'si').length;
    evosR.forEach(e => { if (String(e.PVE_VAL) === 'si') ek('pve', e.PATIENT_ID, e.FECHA); });
    const reintubsR = reintubs.filter(r => enR(r.FECHA));
    reintubsR.forEach(r => ek('reintubaciones', r.PATIENT_ID, r.FECHA));

    const vmDiasEpisodio = {};   // pid → Set de días con VM (episodio completo)
    todasEvos.forEach(e => {
      if (!_esDiaVM(e)) return;   // misma definición que el denominador de arriba
      const pid = String(e.PATIENT_ID);
      (vmDiasEpisodio[pid] = vmDiasEpisodio[pid] || {})[_statISO(e.FECHA)] = true;
    });
    const diasVMpreTQT = [];
    evosR.forEach(e => {
      if (!esVerdadero(e.TQT_OCURRIO)) return;
      ek('tqt', e.PATIENT_ID, e.FECHA);
      const dias = Object.keys(vmDiasEpisodio[String(e.PATIENT_ID)] || {}).filter(d => d <= _statISO(e.FECHA)).length;
      diasVMpreTQT.push(dias);
    });
    diasVMpreTQT.sort((a, b) => a - b);
    const medianaTQT = diasVMpreTQT.length
      ? (diasVMpreTQT.length % 2 ? diasVMpreTQT[(diasVMpreTQT.length - 1) / 2]
        : (diasVMpreTQT[diasVMpreTQT.length / 2 - 1] + diasVMpreTQT[diasVMpreTQT.length / 2]) / 2)
      : null;

    const pidsVMenRango = {};
    Object.keys(vmDias).forEach(k => { pidsVMenRango[k.split('|')[0]] = true; });
    const nVentilados = Object.keys(pidsVMenRango).length;
    const nVMProlongada = Object.keys(pidsVMenRango)
      .filter(pid => Object.keys(vmDiasEpisodio[pid] || {}).length > 7).length;

    let atenciones = 0;
    evosR.forEach(e => {
      atenciones += Math.max(0, parseInt(e.RESP_KTR_CANT) || 0);
      if (esVerdadero(e.KTM_REALIZADA)) atenciones += Math.min(9, Math.max(1, parseInt(e.KTM_CANT) || 1));
    });

    // ── Desvinculación de VM del paciente traqueostomizado (weaning de TQT) ──
    // Ventanas registradas en el turno: cuántas, cuántas terminaron en
    // reconexión y cuántas horas se acumularon fuera del ventilador.
    let desvincN = 0, desvincRecon = 0, desvincHoras = 0;
    const desvincPacs = {}, desvincDur = [];
    evosR.forEach(e => {
      if (!esVerdadero(e.DESVINC_OCURRIO)) return;
      desvincN++;
      desvincPacs[String(e.PATIENT_ID)] = true;
      if (esVerdadero(e.DESVINC_RECONEXION)) desvincRecon++;
      const h = parseFloat(String(e.DESVINC_HORAS || '').replace(',', '.'));
      if (!isNaN(h) && h > 0) { desvincHoras += h; desvincDur.push(h); }
    });
    desvincDur.sort((a, b) => a - b);
    const desvincMediana = desvincDur.length
      ? (desvincDur.length % 2 ? desvincDur[(desvincDur.length - 1) / 2]
        : Math.round(((desvincDur[desvincDur.length / 2 - 1] + desvincDur[desvincDur.length / 2]) / 2) * 10) / 10)
      : null;

    // Uso de válvula de fonación (intervención de rehabilitación en TQT)
    let vfonTurnos = 0, vfonMin = 0;
    evosR.forEach(e => {
      if (!esVerdadero(e.VFON_USADA)) return;
      vfonTurnos++;
      vfonMin += Math.max(0, parseInt(e.VFON_MIN) || 0);
    });

    // ── Adherencia a la verificación de cuff (paquete de prevención de NAVM) ──
    // Denominador: turnos con vía aérea artificial (donde el protocolo pide
    // verificar 1 vez por turno). Numerador: turnos con el cuff verificado —
    // en rango o ajustado; ambos son verificación efectiva. «Desinflado» sale
    // del denominador: con válvula de fonación no corresponde medir presión.
    let cuffTurnos = 0, cuffVerif = 0, cuffAjuste = 0;
    evosR.forEach(e => {
      const va = String(e.VENT_VIA_AEREA || '');
      if (va !== 'TOT' && va !== 'TQT') return;
      const est = String(e.VENT_CUFF_EST || '');
      if (est === 'desinflado') return;
      cuffTurnos++;
      if (est === 'rango' || est === 'ajuste') cuffVerif++;
      if (est === 'ajuste') cuffAjuste++;
    });

    // ── Reingresos por RUT (histórico completo, no depende del rango) ──
    const episodiosPorRutMap = {};
    archivo.forEach(a => { const r = _rutNormal(a.RUT); if (r) (episodiosPorRutMap[r] = episodiosPorRutMap[r] || []).push(1); });
    camas.forEach(c => { if (esVerdadero(c.OCUPADA)) { const r = _rutNormal(c.RUT); if (r) (episodiosPorRutMap[r] = episodiosPorRutMap[r] || []).push(1); } });
    const ruts = Object.keys(episodiosPorRutMap);
    const nReingresos = ruts.filter(r => episodiosPorRutMap[r].length > 1).length;

    // ── Egresos y mortalidad (sin ajuste) ──
    const egresosR = archivo.filter(a => enR(a.FECHA_EGRESO));
    const nFallecidos = egresosR.filter(a => /fallec/i.test(String(a.MOTIVO_EGRESO || ''))).length;

    // ── Tendencia mensual (histórico sembrado + meses de la plataforma) ──
    const tendencia = [];
    repoLeerTodos('INDICADORES_HISTORICO').forEach(h => {
      const ext = parseInt(h.EXTUBACIONES) || 0;
      tendencia.push({ mes: String(h.MES || ''), fuente: String(h.FUENTE || 'planilla'),
        fracasoPct: ext ? Math.round(1000 * (parseInt(h.REINTUB_48H) || 0) / ext) / 10 : null });
    });
    Object.keys(porMes).sort().forEach(m => {
      tendencia.push({ mes: m, fuente: 'rce', fracasoPct: porMes[m].ext ? Math.round(1000 * porMes[m].fra / porMes[m].ext) / 10 : null });
    });
    tendencia.sort((a, b) => a.mes.localeCompare(b.mes));

    // ── 📱 El celular en paralelo (o como fuente): svc_indicadores_celular.gs ──
    const fuente = typeof _indFuente === 'function' ? _indFuente(desde, hasta) : 'EVOLUCION';
    const CEL = fuente === 'EVOLUCION' ? null : _indicadoresDesdeCelular(desde, hasta);
    const EVO = {
      pacienteDias: nPacDias, diasVM: nVmDias,
      extubaciones: extProg.length, fracaso: nFracaso, fracasoPrecoz: nPrecoz, fracasoTardio: nTardio,
      fracasoPct: extProg.length ? Math.round(1000 * nFracaso / extProg.length) / 10 : null,
      // Diego (10-dic-2026): «deja ambos a las 24 y 48 horas». ≤24 h es el oficial del celular; ≤48 h el de siempre.
      fracaso24: nPrecoz, fracaso24Pct: extProg.length ? Math.round(1000 * nPrecoz / extProg.length) / 10 : null,
      fracaso48: nFracaso, fracaso48Pct: extProg.length ? Math.round(1000 * nFracaso / extProg.length) / 10 : null,
      autoextubaciones: nAutoext,
      autoextPor100VM: nVmDias ? Math.round(100 * 100 * nAutoext / nVmDias) / 100 : null,
      fueraProtocolo: nFuera,
      fueraPct: extProg.length ? Math.round(1000 * nFuera / extProg.length) / 10 : null,
      motivosFuera: motivosFuera,
      pve: nPVE, pvePor100PacDia: nPacDias ? Math.round(100 * 100 * nPVE / nPacDias) / 100 : null,
      tqt: diasVMpreTQT.length, reintubaciones: reintubsR.length,
    };
    const OF = fuente === 'CELULAR' ? CEL.cifras : EVO;

    return ok(Object.assign({
      desde, hasta, diasRango,
      medianaVMpreTQT: medianaTQT,
      ventilados: nVentilados, vmProlongada: nVMProlongada,
      vmProlongadaPct: nVentilados ? Math.round(1000 * nVMProlongada / nVentilados) / 10 : null,
      atenciones: atenciones,
      desvinculaciones: desvincN, desvincPacientes: Object.keys(desvincPacs).length,
      desvincReconexiones: desvincRecon,
      desvincHorasTotal: Math.round(desvincHoras * 10) / 10, desvincMedianaHoras: desvincMediana,
      vfonTurnos: vfonTurnos, vfonMinutos: vfonMin,
      cuffTurnos: cuffTurnos, cuffVerificados: cuffVerif, cuffAjustes: cuffAjuste,
      cuffAdherenciaPct: cuffTurnos ? Math.round(100 * cuffVerif / cuffTurnos) : null,
      atencionesPorPacDia: nPacDias ? Math.round(100 * atenciones / nPacDias) / 100 : null,
      ocupacionProm: diasRango ? Math.round(10 * nPacDias / diasRango) / 10 : null,
      personasConRut: ruts.length, reingresos: nReingresos,
      egresos: egresosR.length, fallecidos: nFallecidos,
      mortalidadPct: egresosR.length ? Math.round(1000 * nFallecidos / egresosR.length) / 10 : null,
      tendencia: tendencia,
      fuente: fuente,
      paralelo: CEL ? { evolucion: EVO, celular: CEL.cifras, avisos: CEL.avisos,
        diferencias: _indDiferencias(EK, CEL.K, CEL.nombres, 200) } : null,
    }, OF));
  } catch (e) { return err('calcularIndicadores: ' + e.message, ERR.INTERNO, e); }
}


// ════════════════════════════════════════════════════════════════════
// ── svc_indicadores_celular.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_indicadores_celular.gs — Indicadores centinela contados desde el celular, en paralelo
 * (10-dic-2026, PRD_REM_DESDE_EL_CELULAR.md, etapa 3).
 *
 * Diego: «todos ocupan el celular»; desde el cambio cuenta SOLO el celular. Mientras dure la
 * marcha en paralelo, el tablero sigue mostrando lo de la evolución y al lado lo mismo leído de
 * KAPTUS_EVENTOS / KAPTUS_CONTROLES, con la lista de diferencias por paciente y día.
 *
 * Usa el MISMO interruptor que el REM: CONFIG.FUENTE_REM (EVOLUCION | PARALELO | CELULAR) y
 * CONFIG.FUENTE_REM_DESDE ('2026-12'). Un rango que termina antes de ese mes sale solo de la
 * evolución; el tablero pasa a la fuente del celular solo si el rango entero cae desde ese mes.
 *
 * Definiciones: las del tablero del RCE (svc_indicadores.gs), traducidas a eventos:
 *  - Extubación programada = evento EXTUBACION. Fuera de protocolo = la que trae `sinPve`.
 *  - Autoextubación = AUTOEXTUBACION + EXTUBACION_ACCIDENTAL.
 *  - Fracaso = primera REINTUBACION del episodio tras la extubación programada, con la hora exacta del
 *    celular; se cuentan LOS DOS (Diego, 10-dic-2026): ≤ 24 h (precoz, el oficial) y ≤ 48 h (precoz + tardío).
 *  - PVE = evento PVE (inicio). TQT = evento TQT. Reintubaciones = eventos REINTUBACION.
 *  - Paciente-días y días-VM: días con al menos un control (con soporte VM para días-VM).
 *  - Lo anulado no cuenta; un registro sin ficha en el RCE (cama de prueba) tampoco.
 */

/** Qué fuente manda para un rango del tablero. */
function _indFuente(desde, hasta) {
  const cfg = function (k, d) { try { return String(leerConfig(k, d) || d).trim(); } catch (e) { return d; } };
  const f = cfg('FUENTE_REM', 'PARALELO').toUpperCase();
  const mesDesde = cfg('FUENTE_REM_DESDE', '2026-12').slice(0, 7);
  if (String(hasta).slice(0, 7) < mesDesde || f === 'EVOLUCION') return 'EVOLUCION';
  if (f === 'CELULAR' && String(desde).slice(0, 7) >= mesDesde) return 'CELULAR';
  return 'PARALELO';
}

/** Minutos desde «AAAA-MM-DD HH:MM» (sin zona: las dos horas son del mismo reloj del servidor). */
function _indMin(ts) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(ts || ''));
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 60000;
}

/**
 * Las cifras del tablero leídas del celular.
 * @return {{cifras:Object, K:Object, avisos:string[], nombres:Object}}
 */
function _indicadoresDesdeCelular(desde, hasta) {
  const leer = function (h) { try { return repoLeerTodos(h); } catch (e) { return []; } };
  const parse = function (x) { if (x && typeof x === 'object') return x; try { return JSON.parse(x || '') || {}; } catch (e) { return {}; } };
  const enR = function (f) { const s = _statISO(f); return s >= desde && s <= hasta; };
  const conocido = {}, nombres = {};
  leer('ARCHIVO_PACIENTES').concat(leer('CAMAS_ESTADO')).forEach(function (a) {
    const pid = String(a.PATIENT_ID || '');
    if (!pid) return;
    conocido[pid] = true;
    if (a.NOMBRE) nombres[pid] = String(a.NOMBRE);
  });
  let sinFicha = 0;
  const vale = function (f) {
    const pid = String(f.PATIENT_ID || '');
    if (String(f.ESTADO || '') === 'anulado' || !pid) return false;
    if (!conocido[pid]) { if (enR(f.FECHA)) sinFicha++; return false; }
    return true;
  };
  const eventos = leer('KAPTUS_EVENTOS').filter(vale)
    .sort(function (a, b) { return String(a.HORA).localeCompare(String(b.HORA)); });
  const controles = leer('KAPTUS_CONTROLES').filter(vale);

  const K = {};
  const add = function (cas, f, porque) {
    const pid = String(f.PATIENT_ID), fecha = _statISO(f.FECHA), k = pid + '|' + fecha;
    const c = (K[cas] = K[cas] || {});
    const x = (c[k] = c[k] || { n: 0, pid: pid, cama: String(f.ID_CAMA || ''), fecha: fecha, porque: [] });
    x.n++;
    if (porque && x.porque.indexOf(porque) === -1) x.porque.push(porque);
  };
  const hh = function (f) { return String(f.HORA || '').slice(11, 16); };

  // ── Denominadores: días con control ──
  const pacDias = {}, vmDias = {};
  controles.forEach(function (f) {
    if (!enR(f.FECHA)) return;
    const k = String(f.PATIENT_ID) + '|' + _statISO(f.FECHA);
    pacDias[k] = true;
    if (String(parse(f.DATOS_JSON).VENT_SOPORTE || '') === 'VM') vmDias[k] = true;
  });
  const nPacDias = Object.keys(pacDias).length, nVmDias = Object.keys(vmDias).length;

  // ── Eventos del rango ──
  let nExt = 0, nFuera = 0, nAutoext = 0, nPVE = 0, nTQT = 0, nReint = 0, nPrecoz = 0, nTardio = 0;
  const motivosFuera = {};
  const reintPorPid = {};
  eventos.forEach(function (f) { if (String(f.CODIGO) === 'REINTUBACION') (reintPorPid[String(f.PATIENT_ID)] = reintPorPid[String(f.PATIENT_ID)] || []).push(f); });
  eventos.forEach(function (f) {
    if (!enR(f.FECHA)) return;
    const cod = String(f.CODIGO || ''), d = parse(f.DATOS_JSON);
    if (cod === 'EXTUBACION') {
      nExt++; add('extubaciones', f, 'extubación ' + hh(f));
      if (d.sinPve) {
        nFuera++; add('fueraProtocolo', f, 'sin PVE: ' + String(d.sinPve));
        const mot = String(d.sinPve).trim() || 'Sin motivo registrado';
        const m = motivosFuera[mot] = motivosFuera[mot] || { total: 0, noche: 0 };
        m.total++; if (/Noche$/i.test(String(f.TURNO_KEY || ''))) m.noche++;
      }
      // Fracaso: la primera reintubación del episodio después de la extubación, si cae en 48 h.
      const t0 = _indMin(f.HORA);
      const r = (reintPorPid[String(f.PATIENT_ID)] || []).filter(function (x) { return String(x.HORA) > String(f.HORA); })[0];
      const t1 = r ? _indMin(r.HORA) : null;
      if (t0 !== null && t1 !== null) {
        const h = (t1 - t0) / 60;
        if (h >= 0 && h <= 48) {
          if (h < 24) nPrecoz++; else nTardio++;
          add('fracaso', f, 'reintubado a las ' + (Math.round(h * 10) / 10) + ' h (' + (h < 24 ? 'precoz' : 'tardío') + ')');
          if (h < 24) add('fracaso24', f, 'reintubado a las ' + (Math.round(h * 10) / 10) + ' h');
        }
      }
    } else if (cod === 'AUTOEXTUBACION' || cod === 'EXTUBACION_ACCIDENTAL') {
      nAutoext++; add('autoextubaciones', f, (cod === 'AUTOEXTUBACION' ? 'autoextubación ' : 'extubación accidental ') + hh(f));
    } else if (cod === 'PVE') {
      nPVE++; add('pve', f, 'PVE ' + hh(f));
    } else if (cod === 'TQT') {
      nTQT++; add('tqt', f, 'traqueostomía ' + hh(f));
    } else if (cod === 'REINTUBACION') {
      nReint++; add('reintubaciones', f, 'reintubación ' + hh(f));
    }
  });
  const nFracaso = nPrecoz + nTardio;
  const avisos = [];
  if (sinFicha) avisos.push(sinFicha + ' registro(s) del celular sin ficha en el RCE (camas de prueba u otro episodio): no cuentan.');
  return {
    cifras: {
      pacienteDias: nPacDias, diasVM: nVmDias,
      extubaciones: nExt, fracaso: nFracaso, fracasoPrecoz: nPrecoz, fracasoTardio: nTardio,
      fracasoPct: nExt ? Math.round(1000 * nFracaso / nExt) / 10 : null,
      fracaso24: nPrecoz, fracaso24Pct: nExt ? Math.round(1000 * nPrecoz / nExt) / 10 : null,
      fracaso48: nFracaso, fracaso48Pct: nExt ? Math.round(1000 * nFracaso / nExt) / 10 : null,
      autoextubaciones: nAutoext,
      autoextPor100VM: nVmDias ? Math.round(100 * 100 * nAutoext / nVmDias) / 100 : null,
      fueraProtocolo: nFuera, fueraPct: nExt ? Math.round(1000 * nFuera / nExt) / 10 : null,
      motivosFuera: motivosFuera,
      pve: nPVE, pvePor100PacDia: nPacDias ? Math.round(100 * 100 * nPVE / nPacDias) / 100 : null,
      tqt: nTQT, reintubaciones: nReint,
    },
    K: K, avisos: avisos, nombres: nombres,
  };
}

var _IND_PARALELO_CASILLAS = [
  ['extubaciones', 'Extubaciones programadas'], ['fueraProtocolo', 'Fuera de protocolo (sin PVE)'],
  ['fracaso24', 'Fracaso (reintubación ≤ 24 h)'], ['fracaso', 'Fracaso (reintubación ≤ 48 h)'],
  ['autoextubaciones', 'Autoextubaciones'],
  ['reintubaciones', 'Reintubaciones'], ['pve', 'PVE'], ['tqt', 'Traqueostomías'],
];

/** Por paciente y día: dónde la evolución y el celular no cuentan lo mismo. Sin RUT. */
function _indDiferencias(evo, cel, nombres, tope) {
  const out = {};
  _IND_PARALELO_CASILLAS.forEach(function (cs) {
    const a = evo[cs[0]] || {}, b = cel[cs[0]] || {}, filas = [], llaves = {};
    Object.keys(a).forEach(function (k) { llaves[k] = true; });
    Object.keys(b).forEach(function (k) { llaves[k] = true; });
    Object.keys(llaves).forEach(function (k) {
      const x = a[k] || { n: 0 }, y = b[k] || { n: 0 };
      if (x.n === y.n) return;
      const ref = y.n ? y : x, pid = ref.pid || x.pid || '';
      filas.push({ cama: ref.cama || x.cama || '', nombre: nombres[pid] || '(sin nombre)', fecha: ref.fecha || x.fecha || '',
        evolucion: x.n, celular: y.n, porque: (y.porque || []).join(' · ') || 'nada en el celular' });
    });
    filas.sort(function (p, q) { return String(p.fecha).localeCompare(String(q.fecha)); });
    out[cs[0]] = { titulo: cs[1], n: filas.length, filas: filas.slice(0, tope || 200), recortada: filas.length > (tope || 200) };
  });
  return out;
}


// ════════════════════════════════════════════════════════════════════
// ── svc_kaptus.gs ──
// ════════════════════════════════════════════════════════════════════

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


// ════════════════════════════════════════════════════════════════════
// ── svc_movil.gs ──
// ════════════════════════════════════════════════════════════════════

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


// ════════════════════════════════════════════════════════════════════
// ── svc_movil_auditoria.gs ──
// ════════════════════════════════════════════════════════════════════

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


// ════════════════════════════════════════════════════════════════════
// ── svc_movil_migracion.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_movil_migracion.gs — Mudanza del celular al RCE (5-dic-2026, Diego: «un solo backend»; «se traen solo los
 * pacientes vigentes… después se deja de utilizar Kaptus»).
 *
 * MODO SIMPLE (Diego, 5-dic: «lo de las llaves puede esperar»): sin traer las llaves de Kaptus. Se crea una llave
 * nueva para los celulares con `movilNuevaLlaveApp()` y cada colega vuelve a crear su contraseña al primer ingreso
 * (la app ya lo pide sola). Si más adelante se quieren conservar las contraseñas, antes de migrar se corre
 * `exportarLlavesParaRce()` en Kaptus (deja la hoja temporal «_llaves_para_rce») y la migración las trae.
 *
 * Se corre UNA vez desde el editor del RCE, SIMULACRO primero:
 *   1. (Opcional) En Kaptus, `exportarLlavesParaRce()`.
 *   2. Aquí, escribir el ID de la planilla de Kaptus en MOVIL_ID_PLANILLA_KAPTUS (abajo), guardar y correr
 *      `movilMigrarSIMULACRO()`. Lee y cuenta; no escribe nada.
 *   3. Correr `movilMigrarCONFIRMAR()`. Crea las hojas MOVIL_*, trae la dotación con sus contraseñas, las llaves y
 *      los registros de los pacientes VIGENTES (con su historial), y borra la hoja temporal de llaves de Kaptus.
 * Los celulares siguen usando su misma llave y sus mismas contraseñas: solo cambia la dirección.
 */
var MOVIL_ID_PLANILLA_KAPTUS = '';   // ← pegar aquí el ID de la planilla de Kaptus (lo que va entre /d/ y /edit en su enlace)

/**
 * El ID de la planilla de Kaptus: el escrito arriba, o el que quedó guardado la vez anterior (8-dic-2026: al pegar un
 * servicios.gs nuevo la variable vuelve a quedar vacía; la Propiedad del script no se pierde).
 */
function _movilIdPlanillaKaptus_() {
  const props = PropertiesService.getScriptProperties();
  const escrito = String(MOVIL_ID_PLANILLA_KAPTUS || '').trim();
  if (escrito) { props.setProperty('MOVIL_ID_PLANILLA_KAPTUS', escrito); return escrito; }
  const guardado = String(props.getProperty('MOVIL_ID_PLANILLA_KAPTUS') || '').trim();
  if (!guardado) throw new Error('Escribe el ID de la planilla de Kaptus en MOVIL_ID_PLANILLA_KAPTUS, guarda y vuelve a correr.');
  return guardado;
}

function movilMigrarSIMULACRO() { return _movilMigrar(false); }
function movilMigrarCONFIRMAR() { return _movilMigrar(true); }

/** Episodios VIGENTES de la planilla de Kaptus: su última versión dice activo. */
function _movilVigentes(hojaEp) {
  const ult = hojaEp.getLastRow();
  const filas = ult < 2 ? [] : hojaEp.getRange(2, 1, ult - 1, 4).getValues();
  const porId = {};
  filas.forEach(function (f) {
    let r = null; try { r = JSON.parse(f[3]); } catch (e) { r = null; }
    const id = String(f[1] || (r && r.episodioId) || (r && r.id) || '');
    if (!id || !r) return;
    const en = String(f[2] || '');
    if (!porId[id] || en >= porId[id].en) porId[id] = { en: en, activo: r.activo !== false };
  });
  const v = {};
  Object.keys(porId).forEach(function (id) { if (porId[id].activo) v[id] = true; });
  return v;
}

function _movilMigrar(escribir) {
  const id = _movilIdPlanillaKaptus_();
  const origen = SpreadsheetApp.openById(id);
  const hoja = function (n) { const h = origen.getSheetByName(n); if (!h) throw new Error('La planilla de Kaptus no tiene la hoja «' + n + '».'); return h; };
  const vig = _movilVigentes(hoja('episodios'));
  const res = { vigentes: Object.keys(vig).length, escrito: false };
  const llavesH = origen.getSheetByName('_llaves_para_rce');   // opcional (modo simple: no está)
  const llaves = {};
  if (llavesH) llavesH.getDataRange().getValues().forEach(function (f) { if (f[0]) llaves[String(f[0])] = String(f[1] || ''); });
  const conPimienta = !!llaves.PIN_PEPPER;
  res.llaves = Object.keys(llaves).filter(function (k) { return llaves[k]; });
  res.contrasenas = conPimienta ? 'se conservan' : 'cada colega crea la suya de nuevo al entrar';

  // Qué se copia de cada hoja: usuarios entera; lo clínico, solo de los vigentes; la referencia, más su fila de verificación.
  const plan = [
    ['usuarios', mov_HOJAS.USUARIOS, function () { return true; }, function (f) {
      // Sin la pimienta de Kaptus, sus contraseñas no sirven aquí: se dejan en blanco y la app pide crear una nueva.
      return conPimienta ? f : f.map(function (x, i) { return i === 1 || i === 2 ? '' : x; });
    }],
    ['episodios', mov_HOJAS.EPISODIOS, function (f) { return vig[String(f[1])]; }],
    ['controles', mov_HOJAS.CONTROLES, function (f) { return vig[String(f[1])]; }],
    ['eventos', mov_HOJAS.EVENTOS, function (f) { return vig[String(f[1])]; }],
    ['apk', mov_HOJAS.APK, function (f) { return vig[String(f[1])]; }],
    ['referencia', mov_HOJAS.REFERENCIA, function (f) { return vig[String(f[1])] || String(f[1]) === mov_ID_VERIFICACION_REFERENCIA; }],
    ['pendientes_rce', mov_HOJAS.PENDIENTES_RCE, function () { return true; }],
  ];
  const copias = plan.map(function (p) {
    const h = origen.getSheetByName(p[0]);
    if (!h || h.getLastRow() < 2) return { de: p[0], a: p[1], filas: [] };
    const datos = h.getRange(2, 1, h.getLastRow() - 1, h.getLastColumn()).getValues();
    const filas = datos.filter(p[2]);
    return { de: p[0], a: p[1], filas: p[3] ? filas.map(p[3]) : filas };
  });
  copias.forEach(function (c) { res[c.a] = c.filas.length; });
  if (!escribir) { Logger.log('SIMULACRO (no se escribió nada): ' + JSON.stringify(res)); return res; }

  // Las llaves primero: inicializar crearía un PIN_PEPPER nuevo y las contraseñas dejarían de servir.
  const props = PropertiesService.getScriptProperties();
  ['APP_TOKEN_HASH', 'APP_TOKEN', 'STATION_TOKEN_HASH', 'STATION_TOKEN', 'PIN_PEPPER', 'DATOS_EPOCA', 'EPISODIOS_BORRADOS'].forEach(function (k) {
    if (llaves[k]) props.setProperty('MOVIL_' + k, llaves[k]);
  });
  mov_inicializarLibro();
  const destino = SpreadsheetApp.getActiveSpreadsheet();
  copias.forEach(function (c) {
    const h = destino.getSheetByName(c.a);
    if (h.getLastRow() > 1) throw new Error('La hoja ' + c.a + ' ya tiene datos: la migración ya se hizo. No se escribió nada más.');
    if (c.filas.length) h.getRange(2, 1, c.filas.length, c.filas[0].length).setValues(c.filas);
  });
  if (llavesH) origen.deleteSheet(llavesH);   // la copia temporal de las llaves no queda dando vueltas
  const sinLlave = !props.getProperty('MOVIL_APP_TOKEN_HASH') && !props.getProperty('MOVIL_APP_TOKEN');
  mov_registrarAuditoria('', 'migracion_desde_kaptus', JSON.stringify(res));
  res.escrito = true;
  Logger.log('CONFIRMAR: ' + JSON.stringify(res) + (sinLlave ? '\nAhora corre movilNuevaLlaveApp() para la llave de los celulares.' : '\nAhora: entregar a los celulares el enlace de configuración con la dirección del RCE.'));
  return res;
}

/**
 * Llave nueva para los celulares (modo simple). La crea, guarda aquí solo su HUELLA y la muestra UNA vez en el
 * registro, con el enlace de configuración listo para completar. Volver a correrla cambia la llave: los celulares
 * configurados con la anterior dejan de entrar hasta recibir el enlace nuevo.
 */
function movilNuevaLlaveApp() {
  const llave = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  const props = PropertiesService.getScriptProperties();
  props.setProperty('MOVIL_APP_TOKEN_HASH', mov_sha256Hex(llave));
  props.deleteProperty('MOVIL_APP_TOKEN');
  // 6-dic-2026: desde el editor, ScriptApp.getService().getUrl() devuelve la dirección /dev (solo sirve al dueño): no
  // se usa. La dirección va escrita a mano: la /exec de la implementación vigente.
  Logger.log('Llave de los celulares (cópiala ahora, no se vuelve a mostrar y NO la compartas en chats ni capturas):\n' + llave +
    '\n\nEnlace para cada celular (reemplaza lo que va entre < >):\nhttps://<dirección de la app>/#config?u=<dirección /exec de la implementación vigente>&a=' + llave);
  mov_registrarAuditoria('', 'llave_app_nueva', '');
  return { ok: true };
}

/**
 * Lo que llegó a Kaptus DESPUÉS de la mudanza (6-dic-2026, Diego: «la sábana del paciente de la cama 10 llega hasta las
 * 1:31 y el último registro fue a las 4:30»): mientras algunos celulares seguían apuntando al servidor viejo, sus
 * registros quedaron en la planilla de Kaptus. Esto copia a las hojas MOVIL_* SOLO lo que falta (por identificador),
 * de los pacientes que están aquí o siguen vigentes allá. Se puede correr las veces que haga falta: no repite nada.
 * Usa el mismo MOVIL_ID_PLANILLA_KAPTUS y el permiso de planillas de la mudanza.
 */
function movilCompletarSIMULACRO() { return _movilCompletar(false); }
function movilCompletarCONFIRMAR() { return _movilCompletar(true); }

function _movilCompletar(escribir) {
  const id = _movilIdPlanillaKaptus_();
  const origen = SpreadsheetApp.openById(id);
  const destino = SpreadsheetApp.getActiveSpreadsheet();
  const epOrigen = origen.getSheetByName('episodios');
  if (!epOrigen) throw new Error('La planilla de Kaptus no tiene la hoja «episodios».');
  // Pacientes que valen: los que ya están en MOVIL_EPISODIOS y los vigentes de Kaptus (un ingreso nuevo allá).
  const vale = _movilVigentes(epOrigen);
  const epDest = destino.getSheetByName(mov_HOJAS.EPISODIOS);
  if (epDest && epDest.getLastRow() > 1) epDest.getRange(2, 2, epDest.getLastRow() - 1, 1).getValues().forEach(function (f) { if (f[0]) vale[String(f[0])] = true; });
  const res = { escrito: false };
  const plan = [['episodios', mov_HOJAS.EPISODIOS], ['controles', mov_HOJAS.CONTROLES], ['eventos', mov_HOJAS.EVENTOS], ['apk', mov_HOJAS.APK], ['referencia', mov_HOJAS.REFERENCIA]];
  const nuevos = plan.map(function (p) {
    const h = origen.getSheetByName(p[0]), d = destino.getSheetByName(p[1]);
    if (!h || !d || h.getLastRow() < 2) return { a: p[1], d: d, filas: [] };
    const ya = {};
    if (d.getLastRow() > 1) d.getRange(2, 1, d.getLastRow() - 1, 1).getValues().forEach(function (f) { ya[String(f[0])] = true; });
    const filas = h.getRange(2, 1, h.getLastRow() - 1, h.getLastColumn()).getValues()
      .filter(function (f) { return f[0] && !ya[String(f[0])] && vale[String(f[1])]; });
    return { a: p[1], d: d, filas: filas };
  });
  // 8-dic-2026 (Diego: «arma la rutina para traer los controles del servidor viejo»):
  //  · lo de una estadía que ya se unió en 🔐 COORDINACIÓN entra directo a la estadía que quedó;
  //  · controles, eventos y APK entran con la columna de fecha = AHORA (el JSON guarda su hora verdadera): los
  //    celulares bajan solo lo de las últimas 24 h según esa columna, y un control viejo con su fecha original no
  //    les llegaría nunca. Las versiones del episodio conservan su fecha: con ella se decide cuál es la última.
  const mapa = movilMapaReasignados_();
  const ahora = new Date().toISOString();
  nuevos.forEach(function (x) {
    x.filas = x.filas.map(function (f) {
      const g = f.slice();
      const a = mapa[String(g[1] || '')];
      if (a) {
        if (x.a === mov_HOJAS.EPISODIOS) return null;
        g[1] = a;
        try { const j = JSON.parse(g[3]); j.episodioId = a; g[3] = JSON.stringify(j); } catch (e) { /* fila sin JSON: va igual */ }
      }
      if (x.a !== mov_HOJAS.EPISODIOS && x.a !== mov_HOJAS.REFERENCIA) g[2] = ahora;
      return g;
    }).filter(function (f) { return f; });
  });
  nuevos.forEach(function (x) { res[x.a] = x.filas.length; });
  if (!escribir) { Logger.log('SIMULACRO (no se escribió nada): ' + JSON.stringify(res)); return res; }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('El servidor está ocupado: vuelve a correrlo en un minuto.');
  try {
    nuevos.forEach(function (x) {
      if (!x.filas.length) return;
      const ancho = Math.min(x.filas[0].length, Math.max(4, x.d.getLastColumn()));
      x.d.getRange(x.d.getLastRow() + 1, 1, x.filas.length, ancho).setValues(x.filas.map(function (f) { return f.slice(0, ancho); }));
    });
  } finally { lock.releaseLock(); }
  res.escrito = true;   // 8-dic-2026: antes se anotaba en la auditoría con «escrito:false» aunque sí se escribió
  mov_registrarAuditoria('', 'completar_desde_kaptus', JSON.stringify(res));
  Logger.log('CONFIRMAR: ' + JSON.stringify(res) + '\nLos celulares lo bajan en su próxima sincronización. A la sábana del RCE ya había llegado desde el servidor viejo.');
  return res;
}

/**
 * ¿El RCE sigue rechazando lo que manda el celular? (8-dic-2026, Diego: «cómo saber ahora si se corrigió lo
 * del rce_rechazo»). SOLO LECTURA. Lee MOVIL_AUDITORIA (las filas «rce_rechazo»), cuenta por motivo y por
 * hora, dice cuándo fue el ÚLTIMO de cada motivo, y si cada id rechazado terminó entrando igual al RCE (el
 * relleno de los celulares lo reenvía) o sigue afuera.
 *   revisarRechazosRce()       → últimas 48 h
 *   revisarRechazosRce(6)      → últimas 6 h (p. ej., desde que se publicó)
 * Cómo leerlo: si después de la hora en que se publicó la versión ya no aparece ANTES_DEL_INGRESO, quedó
 * corregido. CAMA_VACIA (control de una cama que el RCE tiene libre) y PACIENTE_YA_NO_ESTA (de un
 * paciente ya egresado) son rechazos legítimos: avisan que algo no calza, no son el error de la hora.
 */
function revisarRechazosRce(horas) {
  var h = Number(horas) > 0 ? Number(horas) : 48;
  var desde = new Date(Date.now() - h * 3600 * 1000);
  var tz = Session.getScriptTimeZone();
  var loc = function (d) { return Utilities.formatDate(d, tz, 'yyyy-MM-dd HH:mm'); };
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(mov_HOJAS.AUDITORIA);
  if (!hoja || hoja.getLastRow() < 2) { Logger.log('No hay auditoría del celular (MOVIL_AUDITORIA vacía).'); return null; }
  var filas = hoja.getRange(2, 1, hoja.getLastRow() - 1, 4).getValues();
  var porMotivo = {}, porHora = {}, ids = {}, envios = 0;
  filas.forEach(function (f) {
    if (String(f[2]) !== 'rce_rechazo') return;
    var d = f[0] instanceof Date ? f[0] : new Date(String(f[0]));
    if (isNaN(d.getTime()) || d < desde) return;
    var lista = [];
    try { lista = JSON.parse(String(f[3] || '[]')); } catch (e) {
      // La auditoría corta el detalle a 4000 caracteres: si el JSON quedó trunco, se rescata pieza por pieza.
      lista = []; var re = /"id":"([^"]+)","motivo":"([^"]+)"/g, mm;
      while ((mm = re.exec(String(f[3] || ''))) !== null) lista.push({ id: mm[1], motivo: mm[2] });
    }
    envios++;
    lista.forEach(function (x) {
      if (!x || !x.id) return;
      var m = String(x.motivo || '?');
      var pm = porMotivo[m] || (porMotivo[m] = { total: 0, ultimo: null });
      pm.total++; if (!pm.ultimo || d > pm.ultimo) pm.ultimo = d;
      var hk = loc(d).slice(0, 13) + ':00';
      porHora[hk] = porHora[hk] || {}; porHora[hk][m] = (porHora[hk][m] || 0) + 1;
      ids[String(x.id)] = m;
    });
  });
  var enRce = {};
  try { repoLeerTodos('KAPTUS_CONTROLES').forEach(function (r) { enRce[String(r.ID_CONTROL)] = true; }); } catch (e) { /* sin hoja */ }
  try { repoLeerTodos('KAPTUS_EVENTOS').forEach(function (r) { enRce[String(r.ID_EVENTO)] = true; }); } catch (e) { /* sin hoja */ }
  var afuera = {};
  Object.keys(ids).forEach(function (id) { if (!enRce[id]) { var m = ids[id]; afuera[m] = (afuera[m] || 0) + 1; } });

  var L = ['🔎 RECHAZOS DEL RCE · últimas ' + h + ' h (desde ' + loc(desde) + ', ahora ' + loc(new Date()) + ')', ''];
  var motivos = Object.keys(porMotivo);
  if (!motivos.length) {
    L.push('✅ Ningún rechazo en este período.');
  } else {
    L.push('POR MOTIVO (registros distintos rechazados · último · cuántos siguen sin entrar al RCE):');
    motivos.sort().forEach(function (m) {
      var distintos = Object.keys(ids).filter(function (id) { return ids[id] === m; }).length;
      L.push('  · ' + m + ': ' + distintos + ' · último ' + loc(porMotivo[m].ultimo) + ' · ' + (afuera[m] || 0) + ' siguen afuera');
    });
    L.push('', 'POR HORA (para ver si paró después de publicar):');
    Object.keys(porHora).sort().forEach(function (k) {
      L.push('  ' + k + '  ' + Object.keys(porHora[k]).map(function (m) { return m + '×' + porHora[k][m]; }).join('  '));
    });
    L.push('', '(' + envios + ' envíos con algún rechazo. Un mismo registro puede repetirse si un celular lo reenvió.)');
    if (porMotivo.ANTES_DEL_INGRESO) {
      L.push('', 'ANTES_DEL_INGRESO: si el último es ANTERIOR a la hora en que se publicó la 7.20, quedó corregido.');
    }
  }
  Logger.log(L.join('\n'));
  return { porMotivo: porMotivo, afuera: afuera };
}

/**
 * ¿De quién son los registros que el RCE rechaza por ANTES_DEL_INGRESO? (9-dic-2026, Diego: los mismos ids se
 * rechazan cada vez que un celular se sincroniza). SOLO LECTURA: no cambia nada.
 *   revisarAntesDelIngreso()     → rechazos de las últimas 48 h
 *   revisarAntesDelIngreso(6)    → últimas 6 h
 * Para cada paciente del celular dueño de esos registros dice: la cama, cuándo lo ingresó el celular, si está
 * vinculado al RCE, desde y hasta qué hora van los registros rechazados, y qué tiene el RCE en esa cama (ingreso).
 * Cómo leerlo:
 *   · «PACIENTE ANTERIOR SIN ALTA EN EL CELULAR»: el celular sigue con un paciente que el RCE ya cambió por otro.
 *     El rechazo es correcto (protege al paciente nuevo); hay que dar el alta a ese episodio en el celular.
 *   · «MISMO PACIENTE SIN VÍNCULO»: el ingreso del celular y el del RCE calzan; el celular no se vinculó. En el
 *     celular, abrir la cama: pregunta si es el mismo paciente; al vincular, los registros entran solos.
 * Sin nombres ni RUT: solo cama, horas e identificadores cortos.
 */
function revisarAntesDelIngreso(horas) {
  var h = Number(horas) > 0 ? Number(horas) : 48;
  var desde = new Date(Date.now() - h * 3600 * 1000);
  var libro = SpreadsheetApp.getActiveSpreadsheet();
  var leerHoja = function (nombre) { var s = libro.getSheetByName(nombre); return (s && s.getLastRow() > 1) ? s.getRange(2, 1, s.getLastRow() - 1, 4).getValues() : []; };
  // 1. Los ids rechazados por ANTES_DEL_INGRESO.
  var ids = {};
  leerHoja(mov_HOJAS.AUDITORIA).forEach(function (f) {
    if (String(f[2]) !== 'rce_rechazo') return;
    var d = f[0] instanceof Date ? f[0] : new Date(String(f[0]));
    if (isNaN(d.getTime()) || d < desde) return;
    var re = /"id":"([^"]+)"[^}]*?"motivo":"ANTES_DEL_INGRESO"/g, m;
    while ((m = re.exec(String(f[3] || ''))) !== null) ids[m[1]] = (ids[m[1]] || 0) + 1;
  });
  var nIds = Object.keys(ids).length;
  if (!nIds) { Logger.log('✅ Sin rechazos ANTES_DEL_INGRESO en las últimas ' + h + ' h.'); return null; }
  // 2. Dónde están en el celular (controles y eventos) y de qué episodio son.
  var porEp = {}, sinUbicar = 0, ubicados = {};
  [mov_HOJAS.CONTROLES, mov_HOJAS.EVENTOS].forEach(function (hoja) {
    leerHoja(hoja).forEach(function (f) {
      var id = String(f[0]);
      if (!ids[id] || ubicados[id]) return;
      ubicados[id] = true;
      var j = {}; try { j = JSON.parse(String(f[3] || '{}')) || {}; } catch (e) { j = {}; }
      var ep = String(f[1] || j.episodioId || '');
      var hora = String(j.registradoEn || f[2] || '');
      var e = porEp[ep] || (porEp[ep] = { n: 0, desde: '', hasta: '' });
      e.n++;
      if (!e.desde || hora < e.desde) e.desde = hora;
      if (!e.hasta || hora > e.hasta) e.hasta = hora;
    });
  });
  Object.keys(ids).forEach(function (id) { if (!ubicados[id]) sinUbicar++; });
  // 3. Los episodios del celular y la cama del RCE.
  var eps = {};
  leerHoja(mov_HOJAS.EPISODIOS).forEach(function (f) {
    var id = porEp[String(f[0])] ? String(f[0]) : String(f[1]);
    if (!porEp[id]) return;
    var j = {}; try { j = JSON.parse(String(f[3] || '{}')) || {}; } catch (e) { j = {}; }
    eps[id] = j;
  });
  var tz = Session.getScriptTimeZone();
  var loc = function (iso) { var d = new Date(iso); return isNaN(d.getTime()) ? (iso || '—') : Utilities.formatDate(d, tz, 'yyyy-MM-dd HH:mm'); };
  var L = ['🔎 ANTES_DEL_INGRESO · últimas ' + h + ' h · ' + nIds + ' registros distintos', ''];
  Object.keys(porEp).forEach(function (epId) {
    var e = porEp[epId], j = eps[epId] || {};
    var cama = String(j.cama || '').replace(/\D/g, '');
    var est = cama ? (repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', cama) || {}) : {};
    var ingRce = String(est.TS_INGRESO || '').slice(0, 16);
    var ingCel = String(j.ingresadoEn || '');
    var difH = (ingRce && ingCel) ? Math.abs(new Date(ingRce.replace(' ', 'T')).getTime() - new Date(ingCel).getTime()) / 3600000 : null;
    var veredicto = j.activo === false ? 'YA DADO DE ALTA EN EL CELULAR (registros viejos que se reenvían)'
      : (difH !== null && difH <= 36) ? 'MISMO PACIENTE SIN VÍNCULO: en el celular, abrir la cama ' + cama + ' y aceptar el vínculo'
      : 'PACIENTE ANTERIOR SIN ALTA EN EL CELULAR: dar el alta a ese episodio en la cama ' + cama + ' del celular';
    L.push('· Cama ' + (cama || '?') + ' · episodio del celular …' + epId.slice(-6) + (j.pidRce ? ' (vinculado …' + String(j.pidRce).slice(-6) + ')' : ' (SIN vínculo con el RCE)'));
    L.push('    celular: ingreso ' + loc(ingCel) + (j.activo === false ? ' · ya egresado' : ' · activo') + ' · ' + e.n + ' registros rechazados, del ' + loc(e.desde) + ' al ' + loc(e.hasta));
    L.push('    RCE en esa cama: ' + (est.PATIENT_ID ? 'episodio …' + String(est.PATIENT_ID).slice(-6) + ', ingreso ' + (ingRce || '—') : 'vacía'));
    L.push('    → ' + veredicto, '');
  });
  if (sinUbicar) L.push('(' + sinUbicar + ' registros rechazados no están en las hojas del celular de este servidor.)');
  Logger.log(L.join('\n'));
  return porEp;
}

/**
 * ¿Quién está usando ESTE servidor? (9-dic-2026, Diego: «cómo saber quién está en el servidor actual»). SOLO LECTURA.
 *   quienUsaEsteServidor()     → últimos 7 días
 *   quienUsaEsteServidor(2)    → últimos 2 días
 * Por cada persona de la dotación: su último login aquí y cuántos controles y eventos guardó aquí en el período.
 * La app queda con la sesión abierta, así que el login no basta: lo que delata a un celular es lo que GUARDA.
 * Quien registra en la unidad y aquí sale con 0 guardados y sin login, sigue apuntando al servidor viejo (o no ha
 * sincronizado): hay que abrirle el enlace de configuración del servidor nuevo en su celular.
 */
function quienUsaEsteServidor(dias) {
  var d = Number(dias) > 0 ? Number(dias) : 7;
  var desde = Date.now() - d * 86400000;
  var libro = SpreadsheetApp.getActiveSpreadsheet();
  var leer = function (n) { var s = libro.getSheetByName(n); return (s && s.getLastRow() > 1) ? s.getRange(2, 1, s.getLastRow() - 1, 4).getValues() : []; };
  var t = function (x) { var v = x instanceof Date ? x.getTime() : Date.parse(String(x)); return isNaN(v) ? 0 : v; };
  var gente = {};
  var p = function (c) { c = mov_normalizarCorreo(c || ''); if (!c) return null; return gente[c] || (gente[c] = { login: 0, guardados: 0, ultimo: 0 }); };
  leer(mov_HOJAS.AUDITORIA).forEach(function (f) {
    if (String(f[2]) !== 'login' && String(f[2]) !== 'login_huella') return;   // con contraseña o con huella / Face ID
    var g = p(f[1]); if (g) g.login = Math.max(g.login, t(f[0]));
  });
  [mov_HOJAS.CONTROLES, mov_HOJAS.EVENTOS].forEach(function (h) {
    leer(h).forEach(function (f) {
      var j = {}; try { j = JSON.parse(String(f[3] || '{}')) || {}; } catch (e) { j = {}; }
      var cuando = t(j.registradoEn || f[2]);
      if (cuando < desde) return;
      var g = p(j.rutAutor || j.autor || ''); if (!g) return;
      g.guardados++; g.ultimo = Math.max(g.ultimo, cuando);
    });
  });
  var tz = Session.getScriptTimeZone();
  var f = function (ms) { return ms ? Utilities.formatDate(new Date(ms), tz, 'yyyy-MM-dd HH:mm') : '—'; };
  var dot = []; try { dot = mov_leerDotacion(); } catch (e) { dot = []; }
  var L = ['👥 QUIÉN USA ESTE SERVIDOR · últimos ' + d + ' días', ''];
  var activos = [], callados = [];
  dot.forEach(function (u) {
    var g = gente[u.correo] || { login: 0, guardados: 0, ultimo: 0 };
    var linea = '  · ' + u.nombre + ' (' + (u.rol || '—') + ') · último login ' + f(g.login) + ' · ' + g.guardados + ' guardados' + (g.ultimo ? ' (último ' + f(g.ultimo) + ')' : '');
    ((g.guardados || g.login >= desde) ? activos : callados).push(linea);
  });
  L.push('✅ CON ACTIVIDAD AQUÍ (' + activos.length + '):'); L.push.apply(L, activos.length ? activos : ['  (nadie)']);
  L.push('', '⚪ SIN ACTIVIDAD AQUÍ EN EL PERÍODO (' + callados.length + ') — si registraron en la unidad, su celular apunta a otro servidor o no ha sincronizado:');
  L.push.apply(L, callados.length ? callados : ['  (nadie)']);
  Logger.log(L.join('\n'));
  return gente;
}

/**
 * 🔎 ¿En qué guardado cambió la identidad de una cama? (10-dic-2026, Diego: la cama 3 quedó con los datos
 * personales del paciente de la cama 2, con el episodio y los días de la cama 3 intactos.)
 * SOLO LEE. Recorre las evoluciones del EPISODIO que hoy está en `cama` (por PATIENT_ID, en orden de guardado)
 * y dice, por cada una, si el nombre guardado era el del propio paciente o el de la cama `otra`.
 * No imprime nombres ni RUT: solo «propio», «= cama N» u «otro».
 *   revisarIdentidadCama(3, 2)
 */
function revisarIdentidadCama(cama, otra) {
  cama = String(cama || 3); otra = String(otra || 2);
  var norm = function (x) { return String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim(); };
  var C = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', cama), O = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', otra);
  if (!C || !C.PATIENT_ID) { Logger.log('La cama ' + cama + ' no tiene episodio.'); return; }
  var pid = String(C.PATIENT_ID), nomOtra = norm(O && O.NOMBRE);
  Logger.log('Cama ' + cama + ' · episodio ' + pid.slice(0, 8) + ' · ingreso ' + String(C.FECHA_INGRESO || '').slice(0, 10) +
    ' · el nombre de hoy ' + (norm(C.NOMBRE) && norm(C.NOMBRE) === nomOtra ? 'ES IGUAL al de la cama ' + otra : 'es distinto al de la cama ' + otra) +
    ' · RUT ' + (C.RUT && O && O.RUT && String(C.RUT) === String(O.RUT) ? 'IGUAL al de la cama ' + otra : 'distinto o vacío'));
  var filas = repoLeerTodos('EVOLUCIONES')
    .filter(function (e) { return String(e.PATIENT_ID) === pid; })
    .sort(function (a, b) { return String(a.TIMESTAMP).localeCompare(String(b.TIMESTAMP)); });
  var propio = filas.length ? norm(filas[0].PAC_NOMBRE) : '';
  Logger.log(filas.length + ' evoluciones del episodio (la primera fija el nombre «propio»):');
  var antes = null;
  filas.forEach(function (e) {
    var n = norm(e.PAC_NOMBRE);
    var que = !n ? 'vacío' : n === propio ? 'propio' : n === nomOtra ? '= cama ' + otra : 'otro';
    Logger.log((antes !== null && que !== antes ? '⚠️ CAMBIÓ → ' : '   ') + String(e.TURNO_KEY) + ' · guardado ' + String(e.TIMESTAMP).slice(0, 16) +
      ' · cama ' + e.ID_CAMA + ' · firma ' + (e.PLAN_FIRMA_KINE || '?') + ' · nombre ' + que);
    antes = que;
  });
}


// ════════════════════════════════════════════════════════════════════
// ── svc_movil_unir.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_movil_unir.gs — Unir estadías partidas del celular (7-dic-2026).
 *
 * Diego: «alguna función que logre ordenar los controles y fusione en un solo registro histórico los pacientes que
 * perdieron con la migración una continuidad» · «pantalla en el RCE».
 *
 * Con la mudanza al backend único, algunos pacientes quedaron con DOS episodios activos en el celular (el original y
 * un `rce-<pid>`), y los registros se repartieron entre los dos: la PVE en uno, los controles de hoy en otro. El
 * celular cierra solo los repetidos VACÍOS; los que tienen registros en ambos se unen aquí, desde 🔐 COORDINACIÓN.
 *
 * Unir ORIGEN → DESTINO:
 *  · cada control, evento y APK del origen pasa al destino (se reescribe su episodio; nada se borra);
 *  · las versiones del episodio origen salen de MOVIL_EPISODIOS (los celulares nuevos ya no lo ven);
 *  · queda la nota { de, a } en la Propiedad MOVIL_REASIGNADOS: cada celular la recibe al sincronizar y mueve sus
 *    copias locales —incluidas las que aún no subía— al destino, y quita el episodio origen;
 *  · lo que un celular atrasado suba DESPUÉS con el episodio origen se reasigna al llegar (movilReasignar_).
 * Siempre simulacro primero (confirmar:false) y con la sesión de coordinación exigida AQUÍ, no en la pantalla.
 */

var MOVIL_CLAVE_REASIGNADOS = 'MOVIL_REASIGNADOS';

/** { origen: destino } de las uniones hechas. Se sigue la cadena (A→B y luego B→C deja A→C). */
function movilMapaReasignados_() {
  var lista = [];
  try { lista = JSON.parse(PropertiesService.getScriptProperties().getProperty(MOVIL_CLAVE_REASIGNADOS) || '[]'); } catch (e) { lista = []; }
  var mapa = {};
  lista.forEach(function (x) { if (x && x.de && x.a) mapa[String(x.de)] = String(x.a); });
  Object.keys(mapa).forEach(function (k) {
    var a = mapa[k], vistos = {};
    while (mapa[a] && !vistos[a]) { vistos[a] = true; a = mapa[a]; }
    mapa[k] = a;
  });
  return mapa;
}

/** La lista para los celulares (mov_leer): [{ de, a }]. */
function movilListaReasignados_() {
  var m = movilMapaReasignados_();
  return Object.keys(m).map(function (k) { return { de: k, a: m[k] }; });
}

/**
 * Un lote que llega de un celular atrasado: los registros del episodio origen pasan al destino, y las versiones del
 * episodio origen no se vuelven a guardar. Devuelve el lote corregido.
 */
function movilReasignar_(hoja, registros) {
  if (!registros || !registros.length) return registros;
  var mapa = movilMapaReasignados_();
  if (!Object.keys(mapa).length) return registros;
  if (hoja === mov_HOJAS.EPISODIOS) return registros.filter(function (r) { return !(r && mapa[String(r.episodioId || '')]); });
  return registros.map(function (r) {
    var a = r && mapa[String(r.episodioId || '')];
    if (!a) return r;
    var c = JSON.parse(JSON.stringify(r)); c.episodioId = a; return c;
  });
}

/** Episodios del celular (última versión de cada uno), con su JSON. */
function movilEpisodiosConJson_() {
  var hoja = mov_hojaPorNombre(mov_HOJAS.EPISODIOS);
  var ultima = hoja.getLastRow();
  var filas = ultima < 2 ? [] : hoja.getRange(2, 1, ultima - 1, 4).getValues();
  var porId = {};
  for (var i = 0; i < filas.length; i++) {
    var j; try { j = JSON.parse(filas[i][3]); } catch (e) { continue; }
    var id = String(filas[i][1] || j.episodioId || '');
    if (!id) continue;
    var en = String(filas[i][2] || '');
    if (!porId[id] || en >= porId[id].en) porId[id] = { id: id, en: en, j: j };
  }
  return Object.keys(porId).map(function (k) { return porId[k]; });
}

/** Cuántos registros tiene cada episodio en cada hoja, y la hora del último control. */
function movilConteos_() {
  var c = {};
  [['controles', mov_HOJAS.CONTROLES], ['eventos', mov_HOJAS.EVENTOS], ['apk', mov_HOJAS.APK]].forEach(function (p) {
    var hoja = mov_hojaPorNombre(p[1]);
    var ultima = hoja.getLastRow();
    var filas = ultima < 2 ? [] : hoja.getRange(2, 1, ultima - 1, 3).getValues();
    filas.forEach(function (f) {
      var ep = String(f[1] || '');
      if (!ep) return;
      var x = c[ep] || (c[ep] = { controles: 0, eventos: 0, apk: 0, ultimoControl: '' });
      x[p[0]]++;
      if (p[0] === 'controles' && String(f[2] || '') > x.ultimoControl) x.ultimoControl = String(f[2] || '');
    });
  });
  return c;
}

function movilPidDe_(e) {
  var p = String((e.j && e.j.pidRce) || '');
  if (p) return p;
  return e.id.indexOf('rce-') === 0 ? e.id.slice(4) : '';
}

/**
 * COORD_MOVIL_DUPLICADOS: pacientes con más de un episodio ACTIVO en el celular (mismo vínculo con el RCE, o la
 * misma cama). Para cada episodio: cama, ingreso, vía, cuántos registros tiene y su último control.
 */
function coordMovilDuplicados(datos) {
  try {
    var g = coordExigirSesion(datos && datos.token);
    if (!g.ok) return g;
    var activos = movilEpisodiosConJson_().filter(function (e) { return e.j && e.j.activo !== false; });
    var cont = movilConteos_();
    var grupos = {};
    activos.forEach(function (e) {
      var pid = movilPidDe_(e);
      var llave = pid ? 'pid:' + pid : 'cama:' + String(e.j.cama || '');
      (grupos[llave] = grupos[llave] || []).push(e);
    });
    // Un episodio sin vínculo en la cama de un grupo con vínculo, también es del grupo.
    Object.keys(grupos).forEach(function (k) {
      if (k.indexOf('cama:') !== 0) return;
      var cama = k.slice(5);
      var dueno = Object.keys(grupos).filter(function (o) { return o.indexOf('pid:') === 0 && grupos[o].some(function (e) { return String(e.j.cama || '') === cama; }); })[0];
      if (dueno) { grupos[dueno] = grupos[dueno].concat(grupos[k]); delete grupos[k]; }
    });
    var salida = [];
    Object.keys(grupos).forEach(function (k) {
      var eps = grupos[k];
      if (eps.length < 2) return;
      var pid = k.indexOf('pid:') === 0 ? k.slice(4) : '';
      var camaTxt = String(eps[0].j.cama || '');
      var n = parseInt(camaTxt.replace(/\D/g, ''), 10);
      var nombre = '';
      try {
        var ce = isFinite(n) ? repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(n)) : null;
        if (ce && (!pid || String(ce.PATIENT_ID || '') === pid)) nombre = String(ce.NOMBRE || '');
      } catch (e) { nombre = ''; }
      salida.push({
        pid: pid, cama: camaTxt, nombre: nombre,
        episodios: eps.map(function (e) {
          var x = cont[e.id] || { controles: 0, eventos: 0, apk: 0, ultimoControl: '' };
          return { id: e.id, cama: String(e.j.cama || ''), ingreso: String(e.j.ingresadoEn || ''), via: String(e.j.viaAereaActual || ''),
            vinculado: !!movilPidDe_(e), controles: x.controles, eventos: x.eventos, apk: x.apk, ultimoControl: x.ultimoControl };
        }).sort(function (a, b) { return (b.controles + b.eventos + b.apk) - (a.controles + a.eventos + a.apk) || String(a.ingreso).localeCompare(String(b.ingreso)); })
      });
    });
    salida.sort(function (a, b) { return String(a.cama).localeCompare(String(b.cama), 'es', { numeric: true }); });
    return ok({ grupos: salida });
  } catch (e) { return err('coordMovilDuplicados: ' + e.message, ERR.INTERNO, e); }
}

/**
 * La ficha de la estadía que queda (d) con lo más nuevo de la que se va (o): la vía aérea de la que la cambió último;
 * cama, equipos, metas, fase y monitoreo de la versión más reciente; el ingreso más antiguo; el vínculo de cualquiera.
 */
function movilFusionarEpisodio_(d, o) {
  var f = JSON.parse(JSON.stringify(d.j || {}));
  var oj = o.j || {};
  var viaO = String(oj.viaDesde || oj.ingresadoEn || ''), viaD = String(f.viaDesde || f.ingresadoEn || '');
  if (viaO > viaD) ['viaAereaActual', 'calibreVia', 'fijacionCm', 'viaDesde', 'tipoCanula', 'diasViaPrevios', 'diasVM'].forEach(function (k) { if (k in oj) f[k] = oj[k]; else delete f[k]; });
  if (String(o.en || '') > String(d.en || '')) ['cama', 'equipos', 'metas', 'faseClinica', 'monitoreo', 'pendienteEntrega'].forEach(function (k) { if (k in oj) f[k] = oj[k]; });
  if (oj.ingresadoEn && (!f.ingresadoEn || String(oj.ingresadoEn) < String(f.ingresadoEn))) f.ingresadoEn = oj.ingresadoEn;
  if (!f.pidRce && movilPidDe_(o)) f.pidRce = movilPidDe_(o);
  f.activo = true;
  delete f.egreso;
  return f;
}

/**
 * COORD_MOVIL_UNIR { token, origen, destino, confirmar }: pasa todo lo del episodio ORIGEN al DESTINO. Sin
 * `confirmar` es un simulacro: dice cuánto se movería y no escribe nada. Solo une episodios del mismo paciente
 * (mismo vínculo con el RCE) o de la misma cama.
 */
function coordMovilUnir(datos) {
  try {
    var g = coordExigirSesion(datos && datos.token);
    if (!g.ok) return g;
    var origen = String((datos && datos.origen) || ''), destino = String((datos && datos.destino) || '');
    if (!origen || !destino || origen === destino) return err('Elige dos estadías distintas.', ERR.VALIDACION);
    var eps = movilEpisodiosConJson_();
    var o = eps.filter(function (e) { return e.id === origen; })[0], d = eps.filter(function (e) { return e.id === destino; })[0];
    if (!o || !d) return err('Una de las dos estadías ya no está en el celular (¿ya se unió?).', ERR.NO_ENCONTRADO);
    var po = movilPidDe_(o), pd = movilPidDe_(d);
    var mismo = (po && pd && po === pd) || ((!po || !pd) && String(o.j.cama || '') === String(d.j.cama || ''));
    if (!mismo) return err('Esas dos estadías no son del mismo paciente (distinto vínculo con el RCE y distinta cama). No se unen.', ERR.VALIDACION);
    var confirmar = datos && datos.confirmar === true;
    var resumen = { origen: origen, destino: destino, controles: 0, eventos: 0, apk: 0, versionesOrigen: 0, escrito: false };
    var trabajo = function () {
      [['controles', mov_HOJAS.CONTROLES], ['eventos', mov_HOJAS.EVENTOS], ['apk', mov_HOJAS.APK]].forEach(function (p) {
        var hoja = mov_hojaPorNombre(p[1]);
        var ultima = hoja.getLastRow();
        if (ultima < 2) return;
        var rango = hoja.getRange(2, 1, ultima - 1, 4);
        var filas = rango.getValues();
        var cambio = false;
        for (var i = 0; i < filas.length; i++) {
          if (String(filas[i][1]) !== origen) continue;
          resumen[p[0]]++;
          if (!confirmar) continue;
          filas[i][1] = destino;
          try { var j = JSON.parse(filas[i][3]); j.episodioId = destino; filas[i][3] = JSON.stringify(j); } catch (e) { /* celda rota: se deja el texto, la columna ya cambió */ }
          cambio = true;
        }
        if (cambio) rango.setValues(filas);
      });
      var hojaEp = mov_hojaPorNombre(mov_HOJAS.EPISODIOS);
      var ue = hojaEp.getLastRow();
      var filasEp = ue < 2 ? [] : hojaEp.getRange(2, 1, ue - 1, 2).getValues();
      var aBorrar = [];
      for (var k = 0; k < filasEp.length; k++) if (String(filasEp[k][1]) === origen) aBorrar.push(k + 2);
      resumen.versionesOrigen = aBorrar.length;
      if (!confirmar) return;
      mov_borrarFilas_(hojaEp, aBorrar);
      // La que queda toma el estado clínico MÁS RECIENTE de las dos: si la extubación quedó en la otra, la paciente
      // no puede seguir figurando intubada. Va como versión nueva, así cada celular la baja sola.
      var fusion = movilFusionarEpisodio_(d, o);
      var ahoraIso = new Date().toISOString();
      fusion.episodioId = destino; fusion.registradoEn = ahoraIso;
      hojaEp.getRange(hojaEp.getLastRow() + 1, 1, 1, 4).setValues([[destino + '#u' + Date.now(), destino, ahoraIso, JSON.stringify(fusion)]]);
      var props = PropertiesService.getScriptProperties();
      var lista = [];
      try { lista = JSON.parse(props.getProperty(MOVIL_CLAVE_REASIGNADOS) || '[]'); } catch (e) { lista = []; }
      lista.push({ de: origen, a: destino, en: new Date().toISOString(), firma: g.firma });
      props.setProperty(MOVIL_CLAVE_REASIGNADOS, JSON.stringify(lista.slice(-400)));
      resumen.escrito = true;
    };
    if (confirmar) {
      var lock = LockService.getScriptLock();
      if (!lock.tryLock(30000)) return err('El servidor del celular está ocupado: reintenta en un minuto.', ERR.INTERNO);
      try { trabajo(); } finally { lock.releaseLock(); }
      mov_registrarAuditoria('', 'union_estadias', JSON.stringify(resumen));
      auditar({ email: 'coordinacion', firma: g.firma, accion: 'COORD_MOVIL_UNIR', entidad: 'MOVIL', idEntidad: destino, patientId: pd || po || '',
        resumen: g.firma + ' unió la estadía ' + origen + ' en ' + destino + ' (' + resumen.controles + ' controles, ' + resumen.eventos + ' eventos, ' + resumen.apk + ' APK)' });
    } else {
      trabajo();
    }
    return ok(resumen);
  } catch (e) { return err('coordMovilUnir: ' + e.message, ERR.INTERNO, e); }
}


// ════════════════════════════════════════════════════════════════════
// ── svc_notificaciones.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_notificaciones.gs — El buzón 📨 y la campana 🔔 (v5.91, 4-sep-2026).
 *
 * Reparto aprobado por Diego el 4-sep:
 *  · CAMPANA (alertasUnidad): lo que la app DETECTA de los datos y exige
 *    acción. No inventa detección nueva — junta lo que ya se calculaba
 *    regado por las vistas (dispositivos vencidos, evaluaciones envejecidas,
 *    VM sin ventilador, mantención, cierre de año). Es cálculo EN VIVO: no
 *    se guarda ni lleva «leído» — al resolverse, desaparece sola.
 *  · BUZÓN (hoja NOTIFICACIONES): lo que una PERSONA quiere contarle al
 *    equipo. Día uno: notas 📌 del turno + avisos de versión (los
 *    cumpleaños los deriva el cliente del GET_BOOT, no se guardan).
 *
 * 🔴 REGLA DE DIEGO (4-sep, textual: «OJO cómo se registra para después
 * consultar y que la información perdure si se cambia y no pise nada de lo
 * anterior»): la hoja NOTIFICACIONES es DE SOLO AGREGAR. Nada se edita ni
 * se borra desde el código. Si una nota se re-guarda idéntica, no se
 * duplica; si se re-guarda CAMBIADA, se agrega una fila nueva y la versión
 * anterior QUEDA — el historial completo es consultable para siempre.
 * (La TIMELINE reemplaza el hito de la nota al re-guardar; este registro es
 * justamente la memoria que aquello no conserva.)
 */

/** Agrega una notificación al registro. Devuelve el ID o null si era idéntica. */
function notifRegistrar(n) {
  try {
    const tipo = String((n && n.tipo) || '').trim();
    const titulo = String((n && n.titulo) || '').trim();
    if (!tipo || !titulo) return null;
    const detalle = String((n && n.detalle) || '').trim();
    const origen = String((n && n.origenId) || '').trim();
    if (origen) {
      const previas = repoLeerTodos('NOTIFICACIONES')
        .filter(function (x) { return String(x.TIPO) === tipo && String(x.ORIGEN_ID) === origen; });
      // Idéntica a una existente → no se duplica. Distinta → SE AGREGA
      // (y la anterior queda: regla de solo-agregar, nunca pisar).
      if (previas.some(function (x) { return String(x.TITULO) === titulo && String(x.DETALLE) === detalle; })) return null;
    }
    const fila = {
      ID_NOTIF: uid('ntf'), TS: ahoraTS(), FECHA: hoyISO(), TIPO: tipo,
      TITULO: titulo, DETALLE: detalle, REF_CAMA: String((n && n.refCama) || ''),
      AUTOR: String((n && n.autor) || ''), ORIGEN_ID: origen,
    };
    repoInsertar('NOTIFICACIONES', fila);
    return fila.ID_NOTIF;
  } catch (e) { return null; }
}

/** Las últimas notificaciones, de la más nueva a la más vieja. */
function notifListar(datos) {
  try {
    const lim = Math.min(parseInt((datos && datos.limite) || 60, 10) || 60, 200);
    const filas = repoLeerTodos('NOTIFICACIONES')
      .sort(function (a, b) { return String(b.TS).localeCompare(String(a.TS)); })
      .slice(0, lim);
    return ok({ notifs: filas });
  } catch (e) { return err('notifListar: ' + e.message, ERR.INTERNO, e); }
}

/**
 * NOVEDADES — el resumen que lee el EQUIPO cuando la app se actualiza (Diego,
 * 6-sep-2026: «que en las novedades de actualización salga un resumen de la
 * actualización para los colegas, algo simple»).
 *
 * 🔴 CÓMO SE ESCRIBE UNA ENTRADA, que no es un changelog:
 *  1. Va la clave del sello COMPLETO, y resume **todo lo que el equipo verá
 *     distinto al pasar a esa versión**, no solo lo que cambió en ella. El
 *     servidor solo ve el sello que arranca: si se publica saltando de la
 *     6.04 a la 6.11, las entradas del medio NUNCA se registran, así que la
 *     de la 6.11 tiene que contar la tanda entera.
 *  2. En palabras de la unidad, no del código: qué botón apretar y qué pasa.
 *     Nada de nombres de función, hojas ni versiones internas.
 *  3. Pocas líneas. Lo que no cabe en cuatro, no es una novedad: es un
 *     manual, y ese vive en la pestaña de documentación.
 *  4. Una línea por cambio, con su emoji de la interfaz (≤2019: el Chrome del
 *     hospital no dibuja los nuevos).
 * Un sello sin entrada no es un error: sale el aviso escueto de siempre.
 */
// 🗂️ La entrada 7.01 es de la rama paralela episodio/turno + relojes: resume
// LA TANDA COMPLETA que el equipo ve al pasar a ese sello (el servidor solo
// conoce el sello que arranca, no las versiones intermedias).
const NOVEDADES = {
  '7.09-ventiladores-y-piel': [
    '🎨 La app estrena aspecto: botones y barras más claros y legibles. La hoja impresa sale igual que siempre.',
    '🔧 Ventiladores abre en una LISTA por cama (VM en uso · equipo · filtros · check por turno) y tiene «Ronda» para recorrer la unidad con el teléfono.',
    '📅 Las fechas de Trachcare, HEPA y HME se escriben desde la lista o desde la evolución: es el mismo dato y manda la última edición.',
    '📝 Arriba de vía aérea: «¿Qué pasó hoy con la vía aérea?». Se declara el evento primero; las escalas ECF, Barthel y Charlson se miden desde la tarjeta de la cama.',
    '✍️ Cada MRC, FSS y Pimáx queda con fecha e iniciales de quien lo midió; los días de VM se cuentan por bloques de 24 horas.',
    '↩️ Un egreso hecho por error HOY se puede deshacer desde el archivo con «Deshacer egreso».',
    '0️⃣ Un 0 anotado (AutoPEEP, PEEP, PS, EB…) ya se guarda como 0 y no como vacío.',
  ],
  '7.06-ventiladores-rapido': [
    '⚡ La lista de ventiladores ya no hace esperar: al tocar algo la pantalla cambia al instante y el registro se anota por detrás.',
    '↩️ Si el servidor rechaza un cambio, se deshace solo y lo dice. Ya no aparece un «guardado» de golpe, minutos después.',
    '🔁 Cambiar el ventilador de una cama es una sola operación: el que sale va a bodega y el que entra queda puesto, sin pasos intermedios.',
    '➕ En cada fila hay un ＋ para agregar VNI, CNAF o equipos de apoyo a la cama. Conviven con el ventilador, porque van con el paciente.',
    '🚶 La Ronda abre en su propia ventana: elegir equipo, fechar un filtro o ver la ficha se hacen ahí dentro, con «← Volver».',
    '🔒 Sin cambios en la evolución, en las cifras ni en el esquema: no hay que reparar la estructura.',
  ],
  '7.05-ventiladores-por-cama': [
    '🔧 Ventiladores abre en una LISTA por cama, como la hoja de entrega de turno: VM en uso · equipo · filtros · check. Se lee entera en el teléfono.',
    '🚶 Botón «Ronda»: la misma lista una cama a la vez, con botones grandes, para recorrer la unidad con el teléfono en la mano.',
    '✓ El check es por cama y se reinicia cada turno; queda con hora y sigla. Arriba se ve cuántas camas van revisadas.',
    '📅 Las fechas de Trachcare, HEPA y HME se pueden escribir desde la lista o desde la evolución: es el mismo dato, y manda la última edición.',
    '📦 La bodega se muestra por nombre (Vela 2, Vela 3…) y el stock sin número (capnógrafos) por cantidad. Tocar un equipo abre su ficha: mover, falla, historial.',
    '🗺️ El tablero de arrastre sigue existiendo como tercera vista, para mover equipos entre bodega, pasillo y camas.',
    '🔒 Sin cambios en la evolución ni en las cifras: las 396 columnas siguen igual.',
  ],
  '7.02-con-resiembra-plantillas': [
    '📋 Las escalas ECF, Barthel y Charlson se miden desde la tarjeta de la cama, sin abrir la evolución; se ven pendientes mientras falten.',
    '✍️ Cada MRC, FSS y Pimáx queda con fecha y con las iniciales de quien lo midió. El dato lo usa cualquiera; la firma dice de dónde salió.',
    '📝 Arriba del bloque de vía aérea hay una fila nueva: «¿Qué pasó hoy con la vía aérea?». Se declara el evento primero y él fija el tubo.',
    '🔒 La vía aérea ya no se cambia a mano sin evento. Si de verdad no hubo evento, se escribe por qué y queda en la línea de tiempo.',
    '🧍 Para registrar sedente al borde de cama (KTM nivel 3) el paciente tiene que tener al menos un FSS-ICU en el episodio.',
    '📅 Al ingresar un paciente ahora se escriben la FECHA y la HORA de ingreso (vienen sugeridas con el momento actual): de ahí salen los días.',
    '⏱️ Los días de VM se cuentan por bloques de 24 horas desde la hora de ingreso (si llegó ventilado) o desde la hora de intubación.',
    '🖨️ Las hojas impresas traen la fecha y la hora de ingreso, y en la carilla neuromuscular VISAGE ya no sale apilado.',
    '📋 Coordinación puede re-sembrar las plantillas de la unidad: el orden nuevo llega a la planilla que ya las tenía cargadas.',
  ],
  '6.24-mauri-sin-suelo': [
    '🎊 Del 16 al 20 de septiembre don Mauri se pone de huaso: celebra en la pantalla de carga y juega al emboque abajo a la derecha.',
    '🧪 En la tarjeta del paciente hay un botón nuevo con el logo de cobas: copia el RUT y abre el laboratorio, para no tener que teclearlo.',
    '🧪 Los gases de la mañana se copian solos desde los PDF del laboratorio y salen en la hoja del día, sin pasarlos a mano.',
    '📥 El que no se pudo emparejar queda en «Sin emparejar», al lado del botón de importar: se le elige la cama y listo.',
    '🖨️ La hoja del día trae el gas de la mañana, con Hb, Hto y K⁺ en observaciones y el último cultivo con su resultado.',
    '🩺 La auscultación ya no pierde ruidos: si anotas más de uno, la evolución los nombra todos. Antes escribía solo el primero.',
    '📋 Las plantillas de evolución quedan apagadas por ahora: el texto vuelve a ser el de siempre mientras coordinación las termina de armar.',
  ],
};

/** «Se publicó la vX.Y» — el cliente manda su sello en el boot y la primera
 *  vez que el servidor lo ve, queda registrado. Las siguientes, ya existe.
 *  Con resumen escrito (NOVEDADES) el aviso lo lleva; sin él, va escueto. */
function notifVersionVista(version) {
  const v = String(version || '').trim();
  if (!v || v.length > 60) return;
  const lineas = NOVEDADES[v];
  notifRegistrar({ tipo: 'version', origenId: 'v:' + v,
    titulo: lineas ? ('🚀 Novedades de la versión ' + v.split('-')[0]) : ('🚀 Se publicó la versión ' + v),
    detalle: lineas ? lineas.join('\n') : '' });
}

/**
 * La campana: TODAS las alertas activas de la unidad, calculadas en vivo.
 * Formato de cada fila fijado por Diego (4-sep): «HME vencido (fecha en que
 * vence) · cama 7 · rótulo 31-08», con su «Ir a…». nivel: rojo|ambar.
 */
function alertasUnidad(fecha) {
  const ref = String(fecha || hoyISO()).slice(0, 10);
  const dd = function (iso) { return iso ? String(iso).slice(8, 10) + '-' + String(iso).slice(5, 7) : ''; };
  const alertas = [];
  try {
    const camas = repoLeerTodos('CAMAS_ESTADO').filter(function (c) { return esVerdadero(c.OCUPADA); })
      .map(function (c) { return typeof _espejoVigente_ === 'function' ? _espejoVigente_(c) : c; });   // 📅 sin restos del paciente anterior
    const nomDisp = { hme: 'HME', hepa: 'Filtro HEPA', tc: 'Trach Care' };

    camas.forEach(function (c) {
      const idCama = String(c.ID_CAMA);

      // ── Dispositivos VENCIDOS (los «vence hoy» viven en Cambios de esta noche) ──
      estadoDispositivos(c, ref).forEach(function (x) {
        if (!x.aplica || !x.vence) return;
        // «Fecha en que vence» = la noche en que tocaba: etiqueta + frec - 1.
        const vencio = _sumarDiasISO(x.fecha, x.frec - 1);
        alertas.push({ nivel: 'rojo', icono: x.icono || '🏷️', cama: idCama, ir: 'cama',
          titulo: (nomDisp[x.k] || x.nombre) + ' vencido (' + dd(vencio) + ')',
          detalle: 'rótulo ' + dd(x.fecha) });
      });

      // ── Evaluaciones envejecidas: cooperador con MRC/FSS antigua ──
      // Mismo criterio del badge de la tarjeta (>EVAL_DIAS_ALERTA días).
      if (/^cooperador$/i.test(String(c.ULT_COOP || '').trim())) {
        const cut = parseInt(leerConfig('EVAL_DIAS_ALERTA', '5'), 10) || 5;
        // Pendientes de la PRIMERA medición (Diego, 5-sep-2026): cooperador
        // sin MRC/FSS es el olvido real — al no cooperador no se le alerta
        // (no es olvido: no se puede evaluar; su motivo va en tarjeta y
        // entrega, no en la campana).
        [['MRC-ss', c.ULT_MRC], ['FSS-ICU', c.ULT_FSS]].forEach(function (e) {
          if (e[1] !== '' && e[1] != null) return;
          alertas.push({ nivel: 'ambar', icono: '📋', cama: idCama, ir: 'cama',
            titulo: e[0] + ' pendiente',
            detalle: 'paciente cooperador sin medición en el episodio — evaluable desde ya' });
        });
        [['MRC-ss', c.ULT_MRC, c.ULT_MRC_FECHA], ['FSS-ICU', c.ULT_FSS, c.ULT_FSS_FECHA]].forEach(function (e) {
          if (e[1] === '' || e[1] == null || !e[2]) return;
          const f = String(e[2]).slice(0, 10);
          const edad = Math.round((new Date(ref) - new Date(f)) / 864e5);
          if (edad > cut) alertas.push({ nivel: 'ambar', icono: '📋', cama: idCama, ir: 'cama',
            titulo: e[0] + ' sin re-evaluar (hace ' + edad + ' días)',
            detalle: 'última ' + e[1] + ' el ' + dd(f) });
        });
      }

      /* ── Pendiente medir pimometría (Diego, 5-sep-2026): paciente en VM,
         modo espontáneo (CPAP/PS — así se llama aquí, no «PSV»), con soporte
         bajo que no logra bajar más. «Prolongado» tiene DOS caminos, ambos de
         la literatura: destete prolongado (Boles 2007 / WIND: ≥3 PVE
         fracasadas o más de 7 días desde la primera — espejo de _weanClase
         del cliente) o VM larga por días (NAMDRC 2005: ≥21 días, editable en
         CONFIG PIMO_VM_DIAS). El porqué clínico, textual de Diego: «nos
         orienta a saber por qué no se está pudiendo disminuir el soporte y si
         requiere algún tipo de rehabilitación pulmonar». Se apaga sola al
         registrar la Pimáx (fPIM) en el episodio. ── */
      if (String(c.SOPORTE) === 'VM' && String(c.MODO) === 'CPAP/PS' &&
          (c.ULT_PIM === '' || c.ULT_PIM == null)) {
        const ps = parseFloat(c.ULT_PS);
        const psMax = parseFloat(leerConfig('PIMO_PS_MAX', '14')) || 14;
        if (!isNaN(ps) && ps < psMax) {
          const wc = _weanClaseSrv(c.WEAN_PVE_JSON, ref);
          const vmDias = c.FECHA_INICIO_SOPORTE
            ? Math.max(0, Math.round((new Date(ref) - new Date(_statISO(c.FECHA_INICIO_SOPORTE))) / 864e5)) : 0;
          const vmCorte = parseInt(leerConfig('PIMO_VM_DIAS', '21'), 10) || 21;
          const motivo = (wc && wc.clase === 'prolongado')
            ? 'destete prolongado: ' + (wc.frustras >= 3 ? wc.frustras + ' PVE fracasadas' : wc.dias + ' días desde la primera PVE')
            : (vmDias >= vmCorte ? 'VM prolongada: ' + vmDias + ' días' : '');
          if (motivo) alertas.push({ nivel: 'ambar', icono: '🫁', cama: idCama, ir: 'cama',
            titulo: 'Pendiente medir pimometría (soporte ' + ps + ' cmH2O)',
            detalle: motivo + ' — orienta por qué no baja el soporte y si requiere rehabilitación pulmonar' });
        }
      }

      // ── Paciente en VM sin ventilador asignado en el tablero ──
      if (String(c.SOPORTE) === 'VM' && !_ventNombreDeCama(idCama)) {
        alertas.push({ nivel: 'rojo', icono: '🫁', cama: idCama, ir: 'tablero',
          titulo: 'Paciente en VM sin ventilador asignado',
          detalle: 'el tablero de equipos no tiene ninguno en esta cama' });
      }
    });

    // ── Mantención de ventiladores: vencida, o programada dentro de 7 días ──
    repoLeerTodos('VENTILADORES').forEach(function (x) {
      if (!esVerdadero(x.ACTIVO)) return;
      const prox = _statISO(x.FECHA_MANT_PROX);
      if (!prox) return;
      const d = Math.round((new Date(prox) - new Date(ref)) / 864e5);
      if (d < 0) alertas.push({ nivel: 'rojo', icono: '🛠️', cama: '', ir: 'tablero',
        titulo: 'Mantención vencida — ' + String(x.NOMBRE || 'equipo'),
        detalle: 'programada para el ' + dd(prox) + ' (hace ' + Math.abs(d) + ' días)' });
      else if (d <= 7) alertas.push({ nivel: 'ambar', icono: '🛠️', cama: '', ir: 'tablero',
        titulo: 'Mantención por vencer — ' + String(x.NOMBRE || 'equipo'),
        detalle: (d === 0 ? 'programada para HOY' : 'programada para el ' + dd(prox) + ' (en ' + d + ' días)') });
    });

    // ── Cama que rotó SIN alta: quedan evoluciones del anterior en la hoja viva ──
    // (v5.99, auditoría R1). Desde la v5.99 el guardado ya no las pisa, pero
    // siguen colgando de la cama hasta que alguien dé el alta pendiente o
    // corra repararEvolucionesAjenas. Se avisa por cama, con el conteo.
    try {
      const ajenas = {};
      repoLeerColumnasConFila('EVOLUCIONES', ['ID_CAMA', 'PATIENT_ID']).forEach(function (f) {
        const e = f.obj;
        const c = camas.filter(function (x) { return String(x.ID_CAMA) === String(e.ID_CAMA); })[0];
        const pe = String(e.PATIENT_ID || ''), pc = c ? String(c.PATIENT_ID || '') : '';
        if (!c || !pc || !pe || pe === pc) return;
        ajenas[String(e.ID_CAMA)] = (ajenas[String(e.ID_CAMA)] || 0) + 1;
      });
      Object.keys(ajenas).forEach(function (idCama) {
        alertas.push({ nivel: 'ambar', icono: '🛏️', cama: idCama, ir: 'cama',
          titulo: 'Evoluciones de un paciente anterior sin archivar (' + ajenas[idCama] + ')',
          detalle: 'la cama rotó sin dar el alta — dar el alta pendiente o correr repararEvolucionesAjenas' });
      });
    } catch (e) { /* sin esta lectura la campana sigue */ }

    // ── Cierre de año pendiente (26-dic a febrero, si queda por trasladar) ──
    try {
      const ci = (typeof avisoCierreAnio === 'function') ? avisoCierreAnio() : null;
      if (ci) alertas.push({ nivel: 'ambar', icono: '🗓️', cama: '', ir: '',
        titulo: 'Cierre de año pendiente',
        detalle: String(ci.texto || ci.mensaje || 'quedan evoluciones del año anterior por archivar') });
    } catch (e) { /* el aviso nunca tumba la campana */ }

    // Rojas primero, y dentro de cada nivel por cama.
    alertas.sort(function (a, b) {
      if (a.nivel !== b.nivel) return a.nivel === 'rojo' ? -1 : 1;
      return (parseInt(a.cama) || 99) - (parseInt(b.cama) || 99);
    });
  } catch (e) { /* una campana rota no puede tumbar el boot */ }
  return alertas;
}

/** Espejo EXACTO de _weanClase del cliente (index, Boles 2007 / WIND):
 *  prolongado = 3 o más PVE fracasadas, o más de 7 días desde la primera PVE;
 *  difícil = al menos una fracasada. Si cambias la regla, cámbiala en los dos
 *  lados — la guardia buzon_campana fija este espejo. */
function _weanClaseSrv(json, fechaRef) {
  let w = {};
  try { w = JSON.parse(json || '{}') || {}; } catch (e) { return null; }
  const ks = Object.keys(w).sort();
  if (!ks.length) return null;
  const primer = ks[0].slice(0, 10);
  const frustras = ks.filter(function (k) { return w[k] === 'frustra'; }).length;
  const ms = new Date(String(fechaRef).slice(0, 10)) - new Date(primer);
  const d = ms < 0 ? 0 : Math.floor(ms / 864e5);
  const clase = (frustras >= 3 || d > 7) ? 'prolongado' : (frustras >= 1 ? 'dificil' : '');
  return clase ? { clase: clase, frustras: frustras, dias: d, primerPve: primer } : null;
}

/** 📣 Aviso de coordinación al buzón del equipo (v5.96; Diego, 5-sep-2026:
 *  «el aviso de coordinación, el buzón: prográmalo»). El candado vive AQUÍ,
 *  en el servidor: con AUTH_DEV_MODE=TRUE cualquiera con el enlace llega al
 *  dispatcher, así que la acción vuelve a exigir la sesión de coordinación
 *  (misma regla de todas las COORD_*). El registro es de solo agregar. */
function coordAviso(datos) {
  try {
    const ses = coordExigirSesion(String((datos && datos.token) || ''));
    if (!ses.ok) return err(ses.error || 'Publicar un aviso requiere sesión de coordinación: entra en la pestaña 🔐 y vuelve a intentarlo.', ERR.NO_AUTORIZADO);
    const texto = String((datos && datos.texto) || '').trim();
    if (!texto) return err('Escribe el aviso antes de publicarlo.', ERR.VALIDACION);
    if (texto.length > 500) return err('El aviso es muy largo (máximo 500 caracteres).', ERR.VALIDACION);
    const id = notifRegistrar({ tipo: 'coord', titulo: '📣 Aviso de coordinación', detalle: texto, autor: String(ses.firma || '') });
    return id ? ok({ id: id }) : err('No se pudo registrar el aviso.', ERR.INTERNO);
  } catch (e) { return err('coordAviso: ' + e.message, ERR.INTERNO, e); }
}


// ════════════════════════════════════════════════════════════════════
// ── svc_pautas.gs ──
// ════════════════════════════════════════════════════════════════════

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


// ════════════════════════════════════════════════════════════════════
// ── svc_plantillas.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_plantillas.gs — Plantillas de evolución (tanda 3, sep-2026,
 * PRD_PLANTILLAS_EVOLUCION.md). v6.04 (Diego, 6-sep): las plantillas nacen
 * desde el cuadro de texto (📋 y ➕ al seleccionar); comodines por BLOQUE y
 * por DATO; la evolución tipo se aplica sola.
 *
 * Una plantilla es DE UNA PERSONA (su firma) o DE LA UNIDAD, y tiene un CASO
 * que la ofrece (PVE fracasada, reintubación, TQT…). Vive en la hoja
 * PLANTILLAS_EVOLUCION — un catálogo aparte: EVOLUCIONES no cambia (NO2 del
 * PRD). El texto se arma en el CLIENTE con los bloques del motor (genTexto
 * etiqueta cada frase con _B) y viaja al servidor como TEXTO_GENERADO, que
 * el guardado ya respeta tal cual: el dato sigue saliendo del único motor.
 *
 * Reglas que se hacen cumplir AQUÍ (por aquí pasa todo, también lo que no
 * venga del navegador):
 *   · Una plantilla de la UNIDAD la publica solo coordinación (sesión viva
 *     en el servidor, como toda acción COORD_*). NO5: un typo guardado se
 *     replica en cada ficha.
 *   · Comodines SOLO del catálogo: uno desconocido rechaza el guardado
 *     (lección TrakCare: un typo = plantilla rota en silencio).
 *   · Nombre legible y caso obligatorios; cuerpo acotado.
 *   · Nadie borra: se desactiva (ACTIVO=false) y queda en la hoja.
 */

const PLANT_CASOS_SRV = ['general', 'ingreso', 'vm_nc', 'destete_dif', 'pve_frustra', 'pve_sup_sin_ext', 'ext',
  'post_ext', 'reintub', 'intub', 'autoext', 'tqt', 'destete_tqt', 'decan', 'prono', 'rehab', 'sin_nov'];

// 🔴 MISMA LISTA que PLANT_COMODINES del cliente (la guardia las compara).
const PLANT_COMODINES_SRV = ['encabezado', 'dia', 'fase', 'via_aerea', 'soporte', 'parametros',
  'pve', 'pve_n', 'weaning_grado', 'secreciones', 'sedacion', 'hemodinamia', 'neurologico',
  'reintubacion', 'extubacion', 'tqt', 'decanulacion', 'ktm', 'evaluaciones', 'posicion',
  'gases', 'anotaciones', 'plan', 'nota', 'relato',
  'intubacion', 'desvinculacion', 'aislamiento', 'auscultacion', 'cultivos', 'inhalo', 'vfon',
  'imt', 'ems', 'educacion',
  'aet', 'reingreso', 'upot',
  'dia_estadia', 'diagnostico', 'edad',
  'via_aerea_tipo', 'tot_numero', 'tot_cm', 'tqt_numero', 'dias_vm', 'dias_va', 'soporte_tipo',
  'modo', 'vt', 'fr', 'ti', 'pmax', 'pmedia', 'peep', 'ppl', 'autopeep', 'ps', 'fio2', 'spo2',
  'pafi', 'sedacion_escalon', 'sas', 'sas_meta', 'gcs', 'cooperacion', 'hdn', 'dva',
  'secr_tipo', 'secr_cantidad',
  'gcs_o', 'gcs_v', 'gcs_m', 's5q', 'camicu', 'mp', 'ruidos',
  'ph', 'paco2', 'pao2', 'hco3', 'eb', 'lactato', 'sato2', 'mrc', 'fss', 'pimax',
  'dias_tot', 'dias_tqt', 'dva_n', 'ipap', 'epap', 'flujo', 'litros', 'uma'];

const PLANT_NOMBRE_MAX = 40, PLANT_CUERPO_MAX = 4000;

/* 🪤 7-sep-2026, Manuel desde el turno: «la sedoanalgesia, GCS y hemodinamia
   quedó al penúltimo punto, sobre PLAN». EL ORDEN DEL TEXTO VIVE EN DOS SITIOS:
   el motor (genTexto/_B en index.html y su espejo generarTextoEvolucion en
   dominio_texto.gs) Y el cuerpo de cada plantilla de aquí abajo. Desde v6.02 la
   plantilla de la UNIDAD se aplica SOLA, así que es ELLA la que ordena lo que
   lee el turno. Estas semillas ponían el bloque neuro-hemodinámico debajo de la
   vía aérea, el soporte y los parámetros; como _plantRellenar() descarta las
   líneas sin valor, en un turno tranquilo terminaba pegado al Plan.
   Ahora va donde lo pone el motor: justo después del día y la fase.

   🪤 7-sep-2026, DOS LÍNEAS Y NO UNA — decisión clínica de Manuel: el GCS y la
   hemodinamia se ven SIEMPRE. La línea de {sedacion} NO es condicional y no
   puede serlo: el motor la emite en TODO turno, y en uno sin sedoanalgesia
   escribe «Sin sedoanalgesia. GCS 15/15 (O:4, V:5, M:6).» — el Glasgow viaja
   dentro de ella (dominio_texto.gs: sedStr += ` GCS ...`, sin condición).
   Ojo con dónde vive cada dato, porque no es donde parece:
     {sedacion}    = bloque `sed` del motor, que junta sedoanalgesia + GCS +
                     cooperación + CAM-ICU EN UNA SOLA LÍNEA. Por eso {sedacion}
                     NO puede compartir línea con nadie ni volverse condicional:
                     esconderla esconde el GCS de Manuel.
     {hemodinamia} = bloque `hdn`. El motor lo emite siempre.
     {neurologico} = NEUROMONITOREO (PIC, PPC, DVE). NO es el GCS, y viene vacío
                     en casi todos los pacientes.
   Como _plantRellenar() bota la línea cuyos comodines vienen TODOS vacíos, el
   neuromonitoreo viaja acompañado de la hemodinamia: la línea sobrevive por
   {hemodinamia} y el neuromonitoreo se suma solo cuando existe.
   Al tocar este catálogo, correr build/checks/orden_neuro_en_plantillas.js.
   ⚠️ CAMBIAR LA SEMILLA NO CAMBIA LO SEMBRADO: plantillasSembrarUnidad() solo
   escribe si PLANTILLAS_EVOLUCION está vacía. En una unidad que ya las tiene,
   el orden nuevo lo lleva la RE-SIEMBRA del final de este archivo
   (plantillasResembrarSimular → plantillasResembrarAplicarAhora), que respeta
   lo que coordinación haya editado a mano. Y el cuerpo que sale de la semilla
   hay que MOVERLO a PLANTILLAS_UNIDAD_PUBLICADAS, o la re-siembra siguiente
   creerá que lo escribió coordinación y no tocará nada. */
/** Las 17 de la unidad (Diego cerró el catálogo el 2-sep). Se siembran UNA vez. */
const PLANTILLAS_UNIDAD_SEMILLA = [
  ['general', 'Evolución de la unidad', '{encabezado}\n{dia} {fase}\n{sedacion}\n{hemodinamia} {neurologico}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}'],
  ['ingreso', 'Ingreso a la unidad', '{encabezado}\n{dia} {fase}\n{sedacion}\n{hemodinamia} {neurologico}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}'],
  ['vm_nc', 'VM sin destete', '{encabezado}\n{dia} {fase}\n{sedacion}\n{hemodinamia} {neurologico}\n{via_aerea} {soporte}\n{parametros}\n{pve}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}'],
  ['destete_dif', 'Destete diferido', '{encabezado}\n{dia} {fase}\n{sedacion}\n{hemodinamia} {neurologico}\n{via_aerea} {soporte}\n{parametros}\n{pve}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}'],
  ['pve_frustra', 'PVE fracasada', '{encabezado}\n{dia} {fase}\n{sedacion}\n{hemodinamia} {neurologico}\n{pve_n} PVE del episodio, {weaning_grado}.\n{pve}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}'],
  ['pve_sup_sin_ext', 'PVE superada sin extubar', '{encabezado}\n{dia} {fase}\n{sedacion}\n{hemodinamia} {neurologico}\n{pve_n} PVE del episodio, {weaning_grado}.\n{pve}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}'],
  ['ext', 'Extubación', '{encabezado}\n{dia} {fase}\n{sedacion}\n{hemodinamia} {neurologico}\n{pve}\n{extubacion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}'],
  ['post_ext', 'Post-extubación', '{encabezado}\n{dia} {fase}\n{sedacion}\n{hemodinamia} {neurologico}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}'],
  ['reintub', 'Reintubación', '{encabezado}\n{dia} {fase}\n{sedacion}\n{hemodinamia} {neurologico}\n{extubacion}\n{reintubacion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}'],
  ['intub', 'Intubación', '{encabezado}\n{dia} {fase}\n{sedacion}\n{hemodinamia} {neurologico}\n{intubacion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}'],
  ['autoext', 'Autoextubación', '{encabezado}\n{dia} {fase}\n{sedacion}\n{hemodinamia} {neurologico}\n{extubacion}\n{reintubacion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}'],
  ['tqt', 'Traqueostomía', '{encabezado}\n{dia} {fase}\n{sedacion}\n{hemodinamia} {neurologico}\n{tqt}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}'],
  ['destete_tqt', 'Destete por TQT', '{encabezado}\n{dia} {fase}\n{sedacion}\n{hemodinamia} {neurologico}\n{weaning_grado}.\n{via_aerea} {soporte}\n{parametros}\n{pve}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}'],
  ['decan', 'Decanulación', '{encabezado}\n{dia} {fase}\n{sedacion}\n{hemodinamia} {neurologico}\n{decanulacion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}'],
  ['prono', 'Prono', '{encabezado}\n{dia} {fase}\n{sedacion}\n{hemodinamia} {neurologico}\n{posicion}\n{via_aerea} {soporte}\n{parametros}\n{gases}\n{secreciones}\n{ktm} {evaluaciones}\n{anotaciones}\n{nota}\nPlan: {plan}'],
  ['rehab', 'Rehabilitación', '{encabezado}\n{dia} {fase}\n{sedacion}\n{hemodinamia} {neurologico}\n{evaluaciones}\n{ktm}\n{posicion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}'],
  ['sin_nov', 'Sin novedades', '{encabezado}\n{dia} {fase}\n{sedacion}\n{hemodinamia} {neurologico}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{anotaciones}\n{nota}\nPlan: {plan}'],
];

/** Siembra las de la unidad si la hoja está vacía (la llama crearORepararEstructura). */
function plantillasSembrarUnidad() {
  try {
    if (repoLeerTodos('PLANTILLAS_EVOLUCION').length) return 0;
    const filas = PLANTILLAS_UNIDAD_SEMILLA.map(function (t, i) {
      return { ID: 'plu_' + t[0], DUENO: 'UNIDAD', CASO: t[0], NOMBRE: t[1], CUERPO: t[2], ACTIVO: true,
        ORDEN: i + 1, ACTUALIZADO: ahoraTS(), ACTUALIZADO_POR: 'sistema' };
    });
    repoInsertarVarios('PLANTILLAS_EVOLUCION', filas);
    return filas.length;
  } catch (e) { console.warn('plantillasSembrarUnidad: ' + e.message); return 0; }
}

/** Catálogo activo, tal como lo consume la barra (viaja en GET_BOOT). */
function plantillasListar() {
  try {
    return repoLeerTodos('PLANTILLAS_EVOLUCION')
      .filter(function (p) { return esVerdadero(p.ACTIVO); })
      .sort(function (a, b) { return (parseInt(a.ORDEN) || 0) - (parseInt(b.ORDEN) || 0); })
      .map(function (p) {
        return { id: String(p.ID), dueno: String(p.DUENO || ''), caso: String(p.CASO || 'general'),
          nombre: String(p.NOMBRE || ''), cuerpo: String(p.CUERPO || ''), activo: true,
          actualizado: String(p.ACTUALIZADO || ''), por: String(p.ACTUALIZADO_POR || '') };
      });
  } catch (e) { return []; }
}

/** Comodines desconocidos en un cuerpo ('' si todos existen). */
function _plantComodinesMalos(cuerpo) {
  const malos = [];
  String(cuerpo || '').replace(/\{([^{}]*)\}/g, function (m, k) {
    if (PLANT_COMODINES_SRV.indexOf(String(k).trim().toLowerCase()) === -1) malos.push('{' + k + '}');
    return m;
  });
  return malos.join(', ');
}

/**
 * plantillaGuardar — crea o edita. datos: {id?, dueno, caso, nombre, cuerpo, token?}
 * Sin login no hay cómo probar que quien manda «MCC» es MCC: la firma es la
 * misma confianza con la que se firma la evolución. Lo de la UNIDAD sí exige
 * la clave de coordinación.
 */
function plantillaGuardar(datos, ctx) {
  return conLock(function () {
    try {
      datos = datos || {};
      const dueno = String(datos.dueno || '').trim().toUpperCase();
      const caso = String(datos.caso || 'general').trim();
      const nombre = String(datos.nombre || '').trim();
      const cuerpo = String(datos.cuerpo || '').replace(/\r/g, '');
      if (!dueno || dueno.length > 15) return err('Falta la firma dueña de la plantilla.', ERR.VALIDACION);
      if (!nombre) return err('Ponle un nombre a la plantilla.', ERR.VALIDACION);
      if (nombre.length > PLANT_NOMBRE_MAX) return err('El nombre es muy largo (máx. ' + PLANT_NOMBRE_MAX + ').', ERR.VALIDACION);
      if (!cuerpo.trim()) return err('La plantilla está vacía.', ERR.VALIDACION);
      if (cuerpo.length > PLANT_CUERPO_MAX) return err('La plantilla es muy larga (máx. ' + PLANT_CUERPO_MAX + ' caracteres).', ERR.VALIDACION);
      if (PLANT_CASOS_SRV.indexOf(caso) === -1) return err('Caso desconocido: ' + caso, ERR.VALIDACION);
      const malos = _plantComodinesMalos(cuerpo);
      if (malos) return err('Comodín desconocido: ' + malos + '. Los comodines se eligen del menú, no se escriben.', ERR.VALIDACION);
      if (!/\{[a-z0-9_]+\}/i.test(cuerpo)) return err('La plantilla no trae ningún comodín: sería el mismo texto para todos los pacientes.', ERR.VALIDACION);

      let firma = '';
      if (dueno === 'UNIDAD') {
        const g = coordExigirSesion(datos.token);
        if (!g.ok) return g;
        firma = g.firma;
      }
      const id = String(datos.id || '').trim();
      let previa = null;
      if (id) {
        previa = repoBuscarPorId('PLANTILLAS_EVOLUCION', 'ID', id);
        if (!previa) return err('Esa plantilla ya no existe.', ERR.NO_ENCONTRADO);
        // Editar la de OTRO colega no se puede: se copia como propia (lo hace
        // el cliente). Aquí se rechaza por si llega por otra vía.
        if (String(previa.DUENO) !== dueno) return err('No puedes editar la plantilla de otra persona: cópiala como tuya.', ERR.NO_AUTORIZADO);
      }
      const fila = {
        ID: id || uid('pl'), DUENO: dueno, CASO: caso, NOMBRE: nombre, CUERPO: cuerpo, ACTIVO: true,
        ORDEN: previa ? previa.ORDEN : (repoLeerTodos('PLANTILLAS_EVOLUCION').length + 1),
        ACTUALIZADO: ahoraTS(), ACTUALIZADO_POR: firma || dueno,
      };
      repoUpsert('PLANTILLAS_EVOLUCION', 'ID', fila.ID, fila);
      return ok({ id: fila.ID, plantilla: { id: fila.ID, dueno: dueno, caso: caso, nombre: nombre, cuerpo: cuerpo, activo: true,
        actualizado: fila.ACTUALIZADO, por: fila.ACTUALIZADO_POR }, accion: previa ? 'plantilla_editada' : 'plantilla_creada', entidad: 'PLANTILLAS_EVOLUCION' });
    } catch (e) { return err('plantillaGuardar: ' + e.message, ERR.INTERNO, e); }
  });
}

/** Retira una plantilla (ACTIVO=false; nada se borra). La propia, o la de la unidad con clave. */
function plantillaDesactivar(datos) {
  return conLock(function () {
    try {
      datos = datos || {};
      const id = String(datos.id || '').trim();
      const p = id ? repoBuscarPorId('PLANTILLAS_EVOLUCION', 'ID', id) : null;
      if (!p) return err('Esa plantilla no existe.', ERR.NO_ENCONTRADO);
      const dueno = String(datos.dueno || '').trim().toUpperCase();
      if (String(p.DUENO) === 'UNIDAD') {
        const g = coordExigirSesion(datos.token);
        if (!g.ok) return g;
      } else if (String(p.DUENO) !== dueno) {
        return err('Solo el dueño de la plantilla puede retirarla.', ERR.NO_AUTORIZADO);
      }
      repoActualizar('PLANTILLAS_EVOLUCION', 'ID', id, { ACTIVO: false, ACTUALIZADO: ahoraTS(), ACTUALIZADO_POR: dueno || 'coordinacion' });
      return ok({ id: id, accion: 'plantilla_retirada', entidad: 'PLANTILLAS_EVOLUCION' });
    } catch (e) { return err('plantillaDesactivar: ' + e.message, ERR.INTERNO, e); }
  });
}

/* ═══════════════════════════════════════════════════════════════════════════
   RE-SIEMBRA DE LAS PLANTILLAS DE LA UNIDAD (7-sep-2026)
   ═══════════════════════════════════════════════════════════════════════════
   EL PROBLEMA. plantillasSembrarUnidad() solo escribe si PLANTILLAS_EVOLUCION
   está VACÍA. En la unidad ya está sembrada desde v6.02, así que cambiar
   PLANTILLAS_UNIDAD_SEMILLA arriba NO cambia una sola letra de lo que lee el
   turno. El orden nuevo (sedoanalgesia/GCS/hemodinamia arriba, reporte de
   Manuel del 7-sep) necesita una rutina que ACTUALICE lo ya sembrado.

   EL ALCANCE, Y POR QUÉ ES ESE. Una plantilla de la unidad la puede haber
   editado coordinación desde la app, y ese trabajo NO puede perderse en
   silencio (es la misma clase de error que esconder una pronación real). Así
   que la rutina NO reemplaza «todas»: reemplaza solo las que están **intactas
   desde que se sembraron**, y lo demuestra comparando el cuerpo actual contra
   los cuerpos que ESTE repositorio publicó alguna vez
   (PLANTILLAS_UNIDAD_PUBLICADAS, abajo). Si el cuerpo de la hoja no es
   ninguno de ellos, alguien lo escribió a mano: se salta y se informa.

   No se usa ACTUALIZADO_POR='sistema' como prueba de «intacta»: una edición
   que cambie solo el NOMBRE ya lo pisa, y entonces la rutina saltaría una
   plantilla cuyo cuerpo sí había que corregir. El cuerpo se compara con el
   cuerpo — es el dato que se va a sobrescribir.

   LO QUE NO TOCA, POR DISEÑO:
     · Nada cuyo ID no sea 'plu_<caso>' de la semilla → las plantillas
       PERSONALES (DUENO = firma del kine) quedan fuera por construcción, y
       además se verifica DUENO === 'UNIDAD' antes de escribir. La distinción
       existe en el modelo: columna DUENO de PLANTILLAS_EVOLUCION.
     · Las retiradas (ACTIVO=false): reactivarlas sería revertir una decisión
       de coordinación sin que nadie lo pida.
     · NOMBRE, CASO, ORDEN, DUENO, ACTIVO. Solo se escribe CUERPO (más el
       sello ACTUALIZADO/ACTUALIZADO_POR). Menos superficie, menos daño.

   IDEMPOTENTE. Lo que decide es el cuerpo, no una marca ni una fecha: en la
   segunda corrida las 17 ya tienen el cuerpo nuevo, caen en 'al_dia' y no se
   escribe NADA (tampoco se crea respaldo, porque no hay nada que respaldar).

   REVERSIBLE. Antes de la primera escritura copia la hoja entera a
   PLANTILLAS_BAK_<yyyyMMdd_HHmmss> (oculta) y verifica que la copia sea
   idéntica; si el respaldo falla, no escribe nada. plantillasRestaurarDesde()
   vuelve atrás.

   CÓMO SE CORRE (desde el editor de Apps Script, en este orden):
     1) plantillasResembrarSimular()      → no escribe; dice qué haría.
     2) plantillasResembrarAplicarAhora() → respalda y escribe.
     3) plantillasRestaurarDesde('PLANTILLAS_BAK_...')  ← solo si hay que volver.
   Guardia: build/checks/resiembra_plantillas.js                              */

/** Prefijo de las hojas de respaldo. Fuera de ESQUEMA a propósito: son hojas
 *  libres, crearORepararEstructura no las administra y testEsquema no las ve. */
const PLANT_BAK_PREFIJO = 'PLANTILLAS_BAK_';

/**
 * Cuerpos que ESTE repositorio publicó alguna vez para cada caso, distintos
 * del vigente. Una plantilla cuyo cuerpo está aquí nunca fue editada a mano.
 * 🔴 AL CAMBIAR PLANTILLAS_UNIDAD_SEMILLA hay que mover el cuerpo saliente a
 * esta tabla, o la re-siembra siguiente creerá que coordinación lo escribió y
 * saltará las 17. La guardia resiembra_plantillas.js lo comprueba.
 */
const PLANTILLAS_UNIDAD_PUBLICADAS = {
  "general": [
    "{encabezado}\n{dia} {fase}\n{via_aerea} {soporte}\n{parametros}\n{sedacion} {hemodinamia} {neurologico}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{sedacion} {hemodinamia} {neurologico}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
  ],
  "ingreso": [
    "{encabezado}\n{dia} {fase}\n{via_aerea} {soporte}\n{parametros}\n{sedacion} {hemodinamia} {neurologico}\n{secreciones}\n{evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{sedacion} {hemodinamia} {neurologico}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
  ],
  "vm_nc": [
    "{encabezado}\n{dia} {fase}\n{via_aerea} {soporte}\n{parametros}\n{pve}\n{sedacion} {hemodinamia} {neurologico}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{sedacion} {hemodinamia} {neurologico}\n{via_aerea} {soporte}\n{parametros}\n{pve}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
  ],
  "destete_dif": [
    "{encabezado}\n{dia} {fase}\n{via_aerea} {soporte}\n{parametros}\n{pve}\n{sedacion} {hemodinamia}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{sedacion} {hemodinamia}\n{via_aerea} {soporte}\n{parametros}\n{pve}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
  ],
  "pve_frustra": [
    "{encabezado}\n{dia} {fase}\n{pve_n} PVE del episodio, {weaning_grado}.\n{pve}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{sedacion} {hemodinamia}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{sedacion} {hemodinamia}\n{pve_n} PVE del episodio, {weaning_grado}.\n{pve}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
  ],
  "pve_sup_sin_ext": [
    "{encabezado}\n{dia} {fase}\n{pve_n} PVE del episodio, {weaning_grado}.\n{pve}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{sedacion} {hemodinamia}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{sedacion} {hemodinamia}\n{pve_n} PVE del episodio, {weaning_grado}.\n{pve}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
  ],
  "ext": [
    "{encabezado}\n{dia} {fase}\n{pve}\n{extubacion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{sedacion} {hemodinamia} {neurologico}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{sedacion} {hemodinamia} {neurologico}\n{pve}\n{extubacion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
  ],
  "post_ext": [
    "{encabezado}\n{dia} {fase}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{sedacion} {hemodinamia} {neurologico}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{sedacion} {hemodinamia} {neurologico}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
  ],
  "reintub": [
    "{encabezado}\n{dia} {fase}\n{extubacion}\n{reintubacion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{sedacion} {hemodinamia} {neurologico}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{sedacion} {hemodinamia} {neurologico}\n{extubacion}\n{reintubacion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
  ],
  "intub": [
    "{encabezado}\n{dia} {fase}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{sedacion} {hemodinamia} {neurologico}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{intubacion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{sedacion} {hemodinamia} {neurologico}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{sedacion} {hemodinamia} {neurologico}\n{intubacion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
  ],
  "autoext": [
    "{encabezado}\n{dia} {fase}\n{extubacion}\n{reintubacion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{sedacion} {hemodinamia} {neurologico}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{sedacion} {hemodinamia} {neurologico}\n{extubacion}\n{reintubacion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
  ],
  "tqt": [
    "{encabezado}\n{dia} {fase}\n{tqt}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{sedacion} {hemodinamia} {neurologico}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{sedacion} {hemodinamia} {neurologico}\n{tqt}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
  ],
  "destete_tqt": [
    "{encabezado}\n{dia} {fase} {weaning_grado}.\n{via_aerea} {soporte}\n{parametros}\n{pve}\n{secreciones}\n{sedacion} {hemodinamia}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{weaning_grado}.\n{via_aerea} {soporte}\n{parametros}\n{pve}\n{secreciones}\n{sedacion} {hemodinamia}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{sedacion} {hemodinamia}\n{weaning_grado}.\n{via_aerea} {soporte}\n{parametros}\n{pve}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
  ],
  "decan": [
    "{encabezado}\n{dia} {fase}\n{decanulacion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{sedacion} {hemodinamia} {neurologico}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{sedacion} {hemodinamia} {neurologico}\n{decanulacion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{posicion}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
  ],
  "prono": [
    "{encabezado}\n{dia} {fase}\n{posicion}\n{via_aerea} {soporte}\n{parametros}\n{gases}\n{secreciones}\n{sedacion} {hemodinamia} {neurologico}\n{ktm} {evaluaciones}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{sedacion} {hemodinamia} {neurologico}\n{posicion}\n{via_aerea} {soporte}\n{parametros}\n{gases}\n{secreciones}\n{ktm} {evaluaciones}\n{anotaciones}\n{nota}\nPlan: {plan}",
  ],
  "rehab": [
    "{encabezado}\n{dia} {fase}\n{evaluaciones}\n{ktm}\n{posicion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{sedacion} {hemodinamia} {neurologico}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
    "{encabezado}\n{dia} {fase}\n{sedacion} {hemodinamia} {neurologico}\n{evaluaciones}\n{ktm}\n{posicion}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{gases}\n{anotaciones}\n{nota}\nPlan: {plan}",
  ],
  "sin_nov": [
    "{encabezado}\n{dia} {fase}\n{via_aerea} {soporte}\n{parametros}\n{secreciones}\n{ktm} {evaluaciones}\n{anotaciones}\n{nota}\nPlan: {plan}",
  ],

};

/** Comparación de cuerpos: Sheets no toca el texto, pero un \r de copiar y
 *  pegar no puede hacer que una plantilla intacta parezca editada. */
function _plantNorm(t) {
  return String(t == null ? '' : t).replace(/\r/g, '').trim();
}

/**
 * Copia PLANTILLAS_EVOLUCION a una hoja nueva y comprueba que la copia sea
 * idéntica. Devuelve el nombre. Lanza si algo no cuadra: quien llama NO debe
 * escribir si esto falla.
 */
function _plantRespaldar() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const orig = ss.getSheetByName('PLANTILLAS_EVOLUCION');
  if (!orig) throw new Error('No existe la hoja PLANTILLAS_EVOLUCION (corre crearORepararEstructura).');
  const nombre = PLANT_BAK_PREFIJO + Utilities.formatDate(new Date(), _tz(), 'yyyyMMdd_HHmmss');
  if (ss.getSheetByName(nombre)) throw new Error('Ya existe la hoja ' + nombre + ': espera un segundo y repite.');
  const copia = orig.copyTo(ss).setName(nombre);
  const a = orig.getDataRange().getValues(), b = copia.getDataRange().getValues();
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    ss.deleteSheet(copia);
    throw new Error('El respaldo no salió idéntico al original: no se escribió nada.');
  }
  copia.hideSheet();
  return nombre;
}

/**
 * Vuelve atrás: repone por ID lo que guarda una hoja de respaldo.
 * No borra las plantillas creadas después del respaldo (repone, no reemplaza
 * la hoja), y es idempotente: lo que ya coincide no se vuelve a escribir.
 * ⚠️ ACTUALIZADO puede volver sin la hora si Sheets guardó la celda como
 * fecha; es un campo informativo y no cambia qué plantilla se aplica.
 */
function plantillasRestaurarDesde(nombreHoja) {
  return conLock(function () {
    try {
      const nombre = String(nombreHoja || '').trim();
      if (nombre.indexOf(PLANT_BAK_PREFIJO) !== 0) {
        return err('Eso no es un respaldo de plantillas: ' + (nombre || '(vacío)') + '. Debe empezar con ' + PLANT_BAK_PREFIJO, ERR.VALIDACION);
      }
      const h = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombre);
      if (!h) return err('No existe la hoja de respaldo ' + nombre + '.', ERR.NO_ENCONTRADO);
      const fi = FILA_DATOS.PLANTILLAS_EVOLUCION, total = TOTAL_COLS.PLANTILLAS_EVOLUCION, ult = h.getLastRow();
      if (ult < fi) return err('El respaldo ' + nombre + ' no tiene filas.', ERR.VALIDACION);
      const filas = h.getRange(fi, 1, ult - fi + 1, total).getValues();
      const repuestas = [], iguales = [];
      for (let i = 0; i < filas.length; i++) {
        const o = esquemaFilaAObjeto('PLANTILLAS_EVOLUCION', filas[i]);
        const id = String(o.ID || '').trim();
        if (!id) continue;
        const viva = repoBuscarPorId('PLANTILLAS_EVOLUCION', 'ID', id);
        if (viva && _plantNorm(viva.CUERPO) === _plantNorm(o.CUERPO) &&
            String(viva.NOMBRE || '') === String(o.NOMBRE || '') &&
            esVerdadero(viva.ACTIVO) === esVerdadero(o.ACTIVO)) { iguales.push(id); continue; }
        repoUpsert('PLANTILLAS_EVOLUCION', 'ID', id, o);
        repuestas.push(id);
      }
      console.log('↩️ Restauradas desde ' + nombre + ': ' + repuestas.length +
        ' repuestas, ' + iguales.length + ' ya estaban iguales.');
      return ok({ respaldo: nombre, repuestas: repuestas, iguales: iguales.length,
        accion: 'plantillas_restauradas', entidad: 'PLANTILLAS_EVOLUCION' });
    } catch (e) { return err('plantillasRestaurarDesde: ' + e.message, ERR.INTERNO, e); }
  });
}

/**
 * El plan de re-siembra. `aplicar=false` no escribe una sola celda.
 * Devuelve ok({...}) con el detalle de qué se tocó, qué se saltó y por qué.
 */
function _plantResembrar(aplicar) {
  return conLock(function () {
    try {
      const vivas = repoLeerTodos('PLANTILLAS_EVOLUCION');
      if (!vivas.length) {
        return err('La hoja está vacía: esto no es una re-siembra, es una siembra. Corre plantillasSembrarUnidad().', ERR.VALIDACION);
      }
      const porId = {};
      for (let i = 0; i < vivas.length; i++) porId[String(vivas[i].ID || '').trim()] = vivas[i];

      const plan = [];
      PLANTILLAS_UNIDAD_SEMILLA.forEach(function (t) {
        const caso = t[0], nombre = t[1], cuerpo = t[2], id = 'plu_' + caso;
        const p = porId[id];
        if (!p) { plan.push({ id: id, caso: caso, accion: 'sembrar', motivo: 'no está en la hoja', cuerpo: cuerpo, nombre: nombre }); return; }
        if (String(p.DUENO || '').trim().toUpperCase() !== 'UNIDAD') {
          plan.push({ id: id, caso: caso, accion: 'saltar', motivo: 'esa fila ya no es de la unidad (DUENO distinto de UNIDAD)' }); return;
        }
        if (!esVerdadero(p.ACTIVO)) {
          plan.push({ id: id, caso: caso, accion: 'saltar', motivo: 'retirada por coordinación (ACTIVO=false); reactivarla no me toca' }); return;
        }
        const act = _plantNorm(p.CUERPO);
        if (act === _plantNorm(cuerpo)) { plan.push({ id: id, caso: caso, accion: 'al_dia', motivo: 'ya tiene el orden nuevo' }); return; }
        const previos = (PLANTILLAS_UNIDAD_PUBLICADAS[caso] || []).map(_plantNorm);
        if (previos.indexOf(act) === -1) {
          plan.push({ id: id, caso: caso, accion: 'saltar',
            motivo: 'editada a mano: su cuerpo no es ninguno de los ' + previos.length + ' que publicó el repositorio (última edición: ' + (p.ACTUALIZADO || 'sin fecha') + ')' });
          return;
        }
        plan.push({ id: id, caso: caso, accion: 'actualizar', motivo: 'intacta desde que se sembró', cuerpo: cuerpo });
      });

      // Filas plu_* que la semilla ya no contempla: se informan, no se tocan.
      Object.keys(porId).forEach(function (id) {
        if (id.indexOf('plu_') !== 0) return;
        for (let i = 0; i < PLANTILLAS_UNIDAD_SEMILLA.length; i++) {
          if ('plu_' + PLANTILLAS_UNIDAD_SEMILLA[i][0] === id) return;
        }
        plan.push({ id: id, caso: String(porId[id].CASO || ''), accion: 'saltar', motivo: 'no le corresponde ninguna semilla de hoy' });
      });

      const aEscribir = plan.filter(function (x) { return x.accion === 'actualizar' || x.accion === 'sembrar'; });
      let respaldo = '';
      if (aplicar && aEscribir.length) {
        respaldo = _plantRespaldar();      // si esto lanza, no se escribe nada
        const sello = ahoraTS();
        let extra = 0;
        aEscribir.forEach(function (x) {
          if (x.accion === 'sembrar') {
            repoInsertar('PLANTILLAS_EVOLUCION', {
              ID: x.id, DUENO: 'UNIDAD', CASO: x.caso, NOMBRE: x.nombre, CUERPO: x.cuerpo,
              ACTIVO: true, ORDEN: vivas.length + 1 + (extra++), ACTUALIZADO: sello, ACTUALIZADO_POR: 'resiembra' });
          } else {
            repoActualizar('PLANTILLAS_EVOLUCION', 'ID', x.id,
              { CUERPO: x.cuerpo, ACTUALIZADO: sello, ACTUALIZADO_POR: 'resiembra' });
          }
        });
      }

      const lista = function (a) { return plan.filter(function (x) { return x.accion === a; }); };
      const inf = {
        aplicado: !!aplicar, respaldo: respaldo,
        actualizadas: lista('actualizar').map(function (x) { return x.caso; }),
        sembradas: lista('sembrar').map(function (x) { return x.caso; }),
        alDia: lista('al_dia').map(function (x) { return x.caso; }),
        saltadas: lista('saltar').map(function (x) { return { id: x.id, motivo: x.motivo }; }),
      };
      console.log((aplicar ? '📋 RE-SIEMBRA APLICADA' : '📋 SIMULACRO (no se escribió nada)') +
        (respaldo ? ' · respaldo: ' + respaldo : '') +
        '\n   ' + (aplicar ? 'actualizadas' : 'se actualizarían') + ': ' + (inf.actualizadas.join(', ') || 'ninguna') +
        '\n   ' + (aplicar ? 'sembradas' : 'se sembrarían') + ': ' + (inf.sembradas.join(', ') || 'ninguna') +
        '\n   ya al día: ' + (inf.alDia.join(', ') || 'ninguna') +
        '\n   saltadas: ' + (inf.saltadas.length || 'ninguna'));
      inf.saltadas.forEach(function (s) { console.log('   ⏭️ ' + s.id + ' — ' + s.motivo); });
      return ok(inf);
    } catch (e) { return err('_plantResembrar: ' + e.message, ERR.INTERNO, e); }
  });
}

/** Dice qué haría la re-siembra. NO escribe nada. Correr SIEMPRE esta primero. */
function plantillasResembrarSimular() { return _plantResembrar(false); }

/** ⚠️ ESCRIBE. Respalda y actualiza las plantillas de la unidad que estén intactas. */
function plantillasResembrarAplicarAhora() { return _plantResembrar(true); }


// ════════════════════════════════════════════════════════════════════
// ── svc_procedimientos.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_procedimientos.gs — Procedimientos por evolución (una fila por procedimiento).
 * Cada procedimiento es una unidad de actividad atribuible (ver PLAN_PROYECTO §11.0).
 */

// Versión interna SIN lock (se llama desde guardarEvolucion, que ya tiene el lock).
function _guardarProcedimientosInterno(idEvolucion, idCama, patientId, fecha, turno, lista, autorEmail) {
  // Reemplazar los del mismo turno (idempotente al re-guardar la evolución).
  // Por la columna clave, no la hoja entera: PROCEDIMIENTOS acumula el año
  // completo y aquí solo interesan las filas de ESTE turno (ago-2026, Ola 4).
  //
  // 🔴 Y SOLO LOS DE ESTE EPISODIO (20-ago-2026). El borrado miraba únicamente
  // `ID_EVOLUCION`, que es `CAMA_<n>_<turnoKey>` y NO lleva paciente dentro. Si
  // una cama rotaba sin archivar (traslado a cama vacía, limpieza manual), el
  // guardado rutinario del ocupante NUEVO borraba los procedimientos ya
  // registrados del ANTERIOR — dato clínico verdadero, perdido en silencio, por
  // una ruta de interfaz normal. Medido en la planilla real el 20-ago: 12 filas
  // de PROCEDIMIENTOS con un paciente distinto al de su evolución.
  //
  // La regla es «distinto Y no vacío», la misma de `_mtoRepararAjenas`: una fila
  // sin pid (legacy, o cama reparada a mano) se sigue reemplazando como antes,
  // porque esconderla sería el error simétrico — dejar de ver un procedimiento
  // verdadero es tan grave como atribuirlo a quien no es.
  //
  // 🪤 `PATIENT_ID` VA DECLARADO EN LA LISTA DE COLUMNAS, y no es cosmético:
  // `repoEliminarPorCols` solo baja el rango de columnas que se le declara, así
  // que un campo no declarado le llega al predicado como `undefined` — vacío, no
  // roto. La primera versión de este arreglo pasaba solo ['ID_EVOLUCION'] y el
  // filtro nunca disparaba: seguía borrando lo del otro paciente, en silencio y
  // con el código «arreglado». Lo cazó `episodio_no_se_mezcla.js`.
  const _pid = String(patientId || '');
  repoEliminarPorCols('PROCEDIMIENTOS', ['ID_EVOLUCION', 'PATIENT_ID'],
    function (p) {
      if (String(p.ID_EVOLUCION) !== String(idEvolucion)) return false;
      const _pidFila = String(p.PATIENT_ID || '');
      if (_pid && _pidFila && _pidFila !== _pid) return false;   // es de otro: NO se toca
      return true;
    });
  if (!Array.isArray(lista)) return { cantidad: 0 };
  // Nacen juntos, viajan juntos: un solo setValues para todos los del turno.
  const filas = [];
  lista.forEach(nom => {
    const nombre = String(nom || '').trim();
    if (!nombre) return;
    filas.push({
      ID_PROC:      uid('PROC'),
      ID_EVOLUCION: idEvolucion,
      ID_CAMA:      String(idCama),
      PATIENT_ID:   patientId || '',
      FECHA:        fecha,
      TURNO:        turno,
      TIPO_PROC:    _clasificarProcedimiento(nombre),
      NOMBRE_PROC:  nombre,
      DESCRIPCION:  '',
      AUTOR_EMAIL:  autorEmail || '',
      TIMESTAMP:    ahoraTS(),
    });
  });
  repoInsertarVarios('PROCEDIMIENTOS', filas);
  return { cantidad: filas.length };
}

function obtenerProcedimientos(idEvolucion) {
  // 🔴 10-dic-2026 (revisión de Manuel, falla 5): sin evolución, repoLeerTodos no filtra y devolvía la hoja ENTERA.
  if (!String(idEvolucion == null ? '' : idEvolucion).trim()) return err('Falta la evolución.', ERR.VALIDACION);
  try { return ok(repoLeerTodos('PROCEDIMIENTOS', 'ID_EVOLUCION', idEvolucion)); }
  catch (e) { return err('obtenerProcedimientos: ' + e.message, ERR.INTERNO, e); }
}

function _clasificarProcedimiento(nombre) {
  const n = String(nombre).toLowerCase();
  if (n.indexOf('vía aérea') !== -1 || n.indexOf('tot') !== -1 || n.indexOf('tqt') !== -1 || n.indexOf('decanulación') !== -1) return 'via_aerea';
  if (n.indexOf('ktm') !== -1 || n.indexOf('movilización') !== -1 || n.indexOf('marcha') !== -1 ||
      n.indexOf('cicloergo') !== -1 || n.indexOf('verticalización') !== -1 || n.indexOf('rehabilitación') !== -1) return 'kine';
  if (n.indexOf('instalación') !== -1 || n.indexOf('punción') !== -1 || n.indexOf('drenaje') !== -1 ||
      n.indexOf('broncoscop') !== -1 || n.indexOf('sbt') !== -1 || n.indexOf('bdt') !== -1) return 'procedimiento';
  return 'general';
}


// ════════════════════════════════════════════════════════════════════
// ── svc_pulse.gs ──
// ════════════════════════════════════════════════════════════════════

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
    if (cuerpo && cuerpo.accion === 'examenesKaptus') return kaptusExamenes(cuerpo);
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


// ════════════════════════════════════════════════════════════════════
// ── svc_rem.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_rem.gs — REM 28 mensual (Rehabilitación · Kinesiología UCI).
 *
 * Agrega EVOLUCIONES + EVOLUCIONES_ARCHIVO (¡los egresados también cuentan!)
 * + ARCHIVO_PACIENTES + REINTUBACIONES del mes y produce:
 *   1. La hoja REM_28 en la planilla, con las secciones del formulario oficial
 *      (A ingresos/egresos, B.2/B.3/B.4, B.6 y códigos de prestaciones) lista
 *      para transcribir/copiar.
 *   2. Un resumen de texto para revisar en pantalla (pestaña Estadísticas).
 *   3. La fila del mes en ESTADISTICAS_REM (upsert por MES, compatibilidad v1).
 *
 * Reglas acordadas con la coordinación (jul-2026):
 *  - Ingresos = pacientes con ES_INGRESO en el mes; todos con PTI (UCI cerrada).
 *  - Egresos por alta incluye traslados; fallecimiento aparte.
 *  - Eval inicial = ingreso (1/paciente). Eval intermedia = 1 por DÍA con al
 *    menos una escala formal post-ingreso (varias escalas el mismo día = 1).
 *  - Sesiones = cantidad KTR + cantidad KTM (KTM_CANT, default 1 si realizada).
 *  - B.6: Fisioterapia=EMS · Ejercicios terapéuticos=sesiones KTM ·
 *    Terapia respiratoria=KTR+IMT · Educación=EDU_REALIZADA.
 *  - Códigos: 601101/601104/601024/601030 = 1 por paciente ingresado;
 *    102501 = turnos con IMT; 1010922 PTO = 1 por paciente en su PRIMERA
 *    bipedestación (primer turno con KTM nivel 4-5 del episodio);
 *    601171 = intubaciones + reintubaciones + inicios de VNI + cambios de cánula.
 */

const _REM_RANGOS = ['15-19', '20-24', '25-29', '30-34', '35-39', '40-44', '45-49',
  '50-54', '55-59', '60-64', '65-69', '70-74', '75-79', '80+'];

const _REM_DIAGS = ['ACV', 'TEC', 'LM', 'ENM agudas', 'ENM crónicas', 'Otras neurológicas',
  'Sd. Post-UCI', 'COVID-19', 'Enfermedades respiratorias', 'Enfermedades cardíacas',
  'Otras reumatológicas', 'Traumatológicos', 'Otros pre y post quirúrgicos',
  'Oncológicos', 'Genitourinarias', 'Quemados', 'Otros'];

// Escalas que cuentan como "evaluación" (B.2/B.3). La IMS y la deglución quedan
// fuera a propósito: la IMS se registra a diario con la KTM (inflaría el conteo)
// y la deglución es tamizaje, no evaluación kinesiológica formal.
const _REM_EVAL_CAMPOS = ['EVAL_T_MRC', 'EVAL_T_FSS', 'CPAX_TOTAL', 'EVAL_T_DINAMO',
  'EVAL_T_CUAD_D', 'EVAL_T_CUAD_I', 'EVAL_T_FED_D', 'EVAL_T_FED_I', 'EVAL_T_EXC_D',
  'EVAL_T_EXC_I', 'EVAL_T_PIM', 'EVAL_T_PEM', 'EVAL_T_FEM', 'EVAL_T_GROSOR', 'EVAL_T_HECKMATT'];

function _remRango(edad) {
  const e = parseInt(edad);
  if (!(e >= 15)) return '';
  if (e >= 80) return '80+';
  for (let i = 0; i < 13; i++) { const lo = 15 + i * 5; if (e <= lo + 4) return lo + '-' + (lo + 4); }
  return '80+';
}

function _remSexo(s) {
  const x = String(s || '').trim().toUpperCase().charAt(0);
  return x === 'M' ? 'H' : (x === 'F' ? 'M' : '');   // M(asculino)→H(ombre), F(emenino)→M(ujer)
}

/**
 * Palabras que pueden significar un fallecimiento pero NO calzan con el
 * detector oficial (`/fallec/i`), así que hoy caen en «alta». No se cambia la
 * regla —eso sería decidir por la unidad— pero la conciliación las MARCA para
 * revisar, junto a los egresos sin motivo escrito. Diego, 30-ago-2026: «en
 * egresos por fallecimiento también hay discrepancia».
 */
var _REM_EGRESO_DUDOSO = /[óo]bito|deceso|muerte|difunt|paro cardio|\bpcr\b|falleci/i;

/**
 * Conciliación del REM: de qué está hecha cada casilla.
 *
 * 🔴 DE DÓNDE SALE (Diego, 30-ago-2026): «la discrepancia entre REM real y el
 * que genera RCE… da la impresión de no estar considerando los mismos valores
 * para ingresos, procedimientos, lo mismo para evaluaciones intermedias; en
 * extubaciones sin protocolo o egresos por fallecimiento también».
 *
 * La regla de la casa es no tocar una cifra sin saber por qué difiere. Esto NO
 * cambia ningún cálculo: acumula, para cada casilla, la LISTA de filas que la
 * componen —cama, paciente, fecha y el porqué— para poder ponerla al lado del
 * REM de papel y ver cuál sobra o cuál falta. Sin RUT: es la regla del REM y
 * esta vista viaja con él.
 */
function _remDetalle() {
  const d = {};
  return {
    add: function (casilla, fila) { (d[casilla] = d[casilla] || []).push(fila); return fila; },
    /** Ordena cada lista por fecha y recorta: la vista es para comparar, no un volcado. */
    cerrar: function (tope) {
      const out = {};
      Object.keys(d).forEach(function (k) {
        const filas = d[k].slice().sort(function (a, b) { return String(a.fecha).localeCompare(String(b.fecha)); });
        out[k] = { n: filas.length, filas: filas.slice(0, tope || 300), recortada: filas.length > (tope || 300) };
      });
      return out;
    },
  };
}

/* ═══════════════════════════════════════════════════════════════════════════
   📱 REM DESDE EL CELULAR (10-dic-2026, PRD_REM_DESDE_EL_CELULAR.md, etapa 2)
   Diego: «todos ocupan el celular»; desde el cambio cuenta SOLO el celular.
   Diciembre corre EN PARALELO: el REM oficial sigue saliendo de la evolución y
   al lado van las cifras del celular con la lista de diferencias.
   · CONFIG.FUENTE_REM = EVOLUCION | PARALELO | CELULAR (nace PARALELO).
   · CONFIG.FUENTE_REM_DESDE = '2026-12': los meses anteriores salen SIEMPRE de
     la evolución, tal cual (no-objetivo N2).
   Reglas (Diego, 10-dic): 1 control = 1 KTR · KTM = terapia física realizada ·
   EMS, IMT y educación = turnos con ese evento · PTO = primera terapia física
   nivel ≥ 4 del episodio · evaluación intermedia = solo escalas formales (MRC,
   FSS, CPAx, dinamometría), 1 por paciente y día, sin el día del ingreso ·
   601171 = intubación + reintubación + inicio de VNI + cambio de cánula ·
   desvinculación y reconexión NO cuentan · lo anulado no cuenta.
   ═══════════════════════════════════════════════════════════════════════════ */

/** Qué fuente manda en ese mes. */
function _remFuente(prefijo) {
  const cfg = function (k, d) { try { return String(leerConfig(k, d) || d).trim(); } catch (e) { return d; } };
  const f = cfg('FUENTE_REM', 'PARALELO').toUpperCase();
  const desde = cfg('FUENTE_REM_DESDE', '2026-12').slice(0, 7);
  if (String(prefijo) < desde) return 'EVOLUCION';
  return f === 'CELULAR' || f === 'EVOLUCION' ? f : 'PARALELO';
}

/** Acumulador «casilla → llave → cuántas», con cama y fecha para mostrar la llave. */
function _remClaves() {
  const d = {};
  return {
    add: function (casilla, llave, n, info) {
      if (!(n > 0)) return;
      const c = (d[casilla] = d[casilla] || {});
      const x = (c[llave] = c[llave] || { n: 0, pid: '', cama: '', fecha: '', turno: '', porque: [] });
      x.n += n;
      if (info) {
        ['pid', 'cama', 'fecha', 'turno'].forEach(function (k) { if (info[k] && !x[k]) x[k] = String(info[k]); });
        if (info.porque && x.porque.indexOf(info.porque) === -1) x.porque.push(info.porque);
      }
    },
    tabla: function () { return d; },
  };
}

/** Escalas formales que cuentan como evaluación intermedia (Diego, 10-dic: «solo las formales»). */
var _REM_ESCALAS_FORMALES = { MRC: true, MRCSS: true, FSS: true, FSSICU: true, CPAX: true, DINAMO: true, DINAMOMETRIA: true };
function _remEscalaFormal(x) { return _REM_ESCALAS_FORMALES[String(x || '').toUpperCase().replace(/[^A-Z]/g, '')] === true; }

/**
 * Las cifras del REM leídas del celular (KAPTUS_CONTROLES / KAPTUS_EVENTOS) y del episodio.
 * c: { prefijo, enMes, fIngresoPid, pacAttr, cero }
 * Devuelve { of: cifras con el mismo forro que la evolución, K: claves por casilla, avisos: [] }.
 */
function _remDesdeCelular(c) {
  const enMes = c.enMes, cero = c.cero, K = _remClaves(), avisos = [];
  const sumar = function (o, pid, n) {
    const p = c.pacAttr[pid] || {}, rg = _remRango(p.edad), sx = p.sexo;
    o.T += n; if (sx) o[sx] += n; if (rg && sx) o[rg + sx] += n;
  };
  const parse = function (x) { if (x && typeof x === 'object') return x; try { return JSON.parse(x || '') || {}; } catch (e) { return {}; } };
  const leer = function (hoja) { try { return repoLeerTodos(hoja); } catch (e) { return []; } };
  // Solo episodios reales (cama o archivo): un control de las camas de prueba no tiene ficha.
  const conocido = {};
  Object.keys(c.fIngresoPid).forEach(function (pid) { conocido[pid] = true; });
  Object.keys(c.pacAttr).forEach(function (pid) { if (pid) conocido[pid] = true; });
  let sinFicha = 0;
  const vale = function (f) {
    if (String(f.ESTADO || '') === 'anulado') return false;
    const pid = String(f.PATIENT_ID || '');
    if (!pid) return false;
    if (!conocido[pid]) { if (enMes(f.FECHA)) sinFicha++; return false; }
    return true;
  };
  const controles = leer('KAPTUS_CONTROLES').filter(vale);
  const eventos = leer('KAPTUS_EVENTOS').filter(vale);
  const inf = function (f, porque) { return { pid: String(f.PATIENT_ID), cama: String(f.ID_CAMA || ''), fecha: _statISO(f.FECHA), turno: String(f.TURNO || ''), porque: porque }; };
  const llaveT = function (f) { return String(f.PATIENT_ID) + '|' + String(f.TURNO_KEY || ''); };
  const llaveD = function (f) { return String(f.PATIENT_ID) + '|' + _statISO(f.FECHA); };

  // ── Ingresos = episodios con fecha de ingreso en el mes (1 por paciente) · evaluación inicial = ingresos ──
  const ingTotal = cero(), ingPorDiag = {}, evalIni = cero(), diaIngreso = {};
  _REM_DIAGS.forEach(function (d) { ingPorDiag[d] = cero(); });
  Object.keys(c.fIngresoPid).forEach(function (pid) {
    const f = _statISO(c.fIngresoPid[pid]);
    if (!enMes(f)) return;
    const p = c.pacAttr[pid] || {};
    const dg = _REM_DIAGS.indexOf(p.diag) >= 0 ? p.diag : 'Otros';
    sumar(ingTotal, pid, 1); sumar(ingPorDiag[dg], pid, 1); sumar(evalIni, pid, 1);
    diaIngreso[pid + '|' + f] = true;
    K.add('ingresos', pid, 1, { pid: pid, fecha: f, porque: 'fecha de ingreso del episodio' });
  });
  const nIngresos = ingTotal.T;

  // ── Sesiones: cada control vigente = 1 KTR ──
  const sesiones = cero(), pacIMT = {};
  let sumKTR = 0, sumKTM = 0, turnosIMT = 0, turnosEMS = 0, turnosEdu = 0;
  controles.filter(function (f) { return enMes(f.FECHA); }).forEach(function (f) {
    const pid = String(f.PATIENT_ID);
    sumKTR++; sumar(sesiones, pid, 1);
    K.add('ktr', llaveT(f), 1, inf(f, 'control ' + String(f.HORA_TOMA || '').slice(11, 16)));
  });

  // ── Eventos del mes ──
  const yaIMT = {}, yaEMS = {}, yaEdu = {};
  const evMes = eventos.filter(function (f) { return enMes(f.FECHA); });
  evMes.forEach(function (f) {
    const cod = String(f.CODIGO || ''), d = parse(f.DATOS_JSON), pid = String(f.PATIENT_ID), lt = llaveT(f);
    const hora = String(f.HORA || '').slice(11, 16);
    if (cod === 'KTM') {
      if (d.realizada === false) return;
      sumKTM++; sumar(sesiones, pid, 1);
      K.add('ktm', lt, 1, inf(f, 'terapia física ' + hora + (d.nivel ? ' nivel ' + d.nivel : '')));
      if (d.ems === true && !yaEMS[lt]) { yaEMS[lt] = true; turnosEMS++; K.add('ems', lt, 1, inf(f, 'terapia física con EMS ' + hora)); }
    } else if (cod === 'IMT') {
      if (d.realizada === false || yaIMT[lt]) return;
      yaIMT[lt] = true; turnosIMT++; pacIMT[pid] = true; K.add('imt', lt, 1, inf(f, 'IMT ' + hora));
    } else if (cod === 'EDUCACION') {
      if (d.realizada === false || yaEdu[lt]) return;
      yaEdu[lt] = true; turnosEdu++; K.add('educacion', lt, 1, inf(f, 'educación ' + hora));
    }
  });

  // ── Evaluación intermedia: solo escalas formales medidas en el celular ──
  const evalInt = cero(), diasEval = {};
  const evalDia = function (pid, dia, cama, porque) {
    const key = pid + '|' + dia;
    if (diaIngreso[key] || diasEval[key]) return;
    diasEval[key] = true; sumar(evalInt, pid, 1);
    K.add('evalIntermedia', key, 1, { pid: pid, cama: cama, fecha: dia, porque: porque });
  };
  evMes.filter(function (f) { return String(f.CODIGO) === 'EVALUACION'; }).forEach(function (f) {
    const d = parse(f.DATOS_JSON);
    if (_remEscalaFormal(d.escala)) evalDia(String(f.PATIENT_ID), _statISO(f.FECHA), String(f.ID_CAMA || ''), 'escala ' + String(d.escala));
  });
  // 10-dic-2026 (Diego: «se harán desde el celular. Solo cuenta esas»): las escalas de la tarjeta del PC y las del
  // formulario de la evolución (hoja EVALUACIONES) ya NO cuentan aquí; solo las escalas formales del celular.

  // ── PTO: primera terapia física nivel ≥ 4 del episodio (todos los meses), si cae en este ──
  const primera = {};
  eventos.forEach(function (f) {
    if (String(f.CODIGO) !== 'KTM') return;
    const d = parse(f.DATOS_JSON);
    if (d.realizada === false || !(parseInt(d.nivel, 10) >= 4)) return;
    const pid = String(f.PATIENT_ID), h = String(f.HORA || '');
    if (!primera[pid] || h < primera[pid].HORA) primera[pid] = f;
  });
  let nPTO = 0;
  Object.keys(primera).forEach(function (pid) {
    const f = primera[pid];
    if (!enMes(f.FECHA)) return;
    nPTO++; K.add('pto', pid, 1, inf(f, 'primera terapia física nivel ' + parse(f.DATOS_JSON).nivel));
  });

  // ── 601171: intubación + reintubación + cambio de cánula + inicio de VNI ──
  const va = { intub: 0, reintub: 0, vni: 0, canula: 0 };
  const NOMBRE_VA = { INTUBACION: ['intub', 'intubación'], REINTUBACION: ['reintub', 'reintubación'], CAMBIO_CANULA: ['canula', 'cambio de cánula'] };
  evMes.forEach(function (f) {
    const x = NOMBRE_VA[String(f.CODIGO)];
    if (!x) return;
    va[x[0]]++; K.add('asistenciasVA', llaveD(f), 1, inf(f, x[1] + ' ' + String(f.HORA || '').slice(11, 16)));
  });
  // Inicio de VNI: control en soporte VNI cuyo control anterior del episodio no lo estaba. El celular ya traduce
  // S/T o CPAP con TQT a «VM» (no es VNI), así que la regla de la vía (Diego, 10-dic) viene resuelta del celular.
  const porPac = {};
  controles.forEach(function (f) { const pid = String(f.PATIENT_ID); (porPac[pid] = porPac[pid] || []).push(f); });
  Object.keys(porPac).forEach(function (pid) {
    let prev = '';
    porPac[pid].sort(function (a, b) { return String(a.HORA_TOMA).localeCompare(String(b.HORA_TOMA)); }).forEach(function (f) {
      const sop = String(parse(f.DATOS_JSON).VENT_SOPORTE || '');
      if (!sop) return;   // un control sin soporte anotado no corta la racha
      if ((sop === 'VNI' || sop === 'VMNI') && prev !== 'VNI' && prev !== 'VMNI' && enMes(f.FECHA)) {
        va.vni++; K.add('asistenciasVA', llaveD(f), 1, inf(f, 'inicio de VNI ' + String(f.HORA_TOMA || '').slice(11, 16)));
      }
      prev = sop;
    });
  });
  const nAsistVA = va.intub + va.reintub + va.vni + va.canula;

  if (sinFicha) avisos.push(sinFicha + ' registro(s) del celular sin ficha en el RCE (camas de prueba u otro episodio): no cuentan.');
  return {
    of: { ingTotal: ingTotal, ingPorDiag: ingPorDiag, evalIni: evalIni, evalInt: evalInt, sesiones: sesiones,
      sumKTR: sumKTR, sumKTM: sumKTM, turnosIMT: turnosIMT, turnosEMS: turnosEMS, turnosEdu: turnosEdu,
      nPTO: nPTO, nAsistVA: nAsistVA, nIngresos: nIngresos, benefIMT: Object.keys(pacIMT).length, va: va },
    K: K, avisos: avisos,
  };
}

/** Las casillas que se comparan, con su nombre de pantalla. */
var _REM_PARALELO_CASILLAS = [
  ['ingresos', 'Ingresos'], ['evalIntermedia', 'B.3 Evaluación intermedia'], ['ktr', 'KTR (terapia respiratoria)'],
  ['ktm', 'KTM (ejercicios terapéuticos)'], ['ems', 'EMS (fisioterapia)'], ['imt', 'IMT (102501)'],
  ['educacion', 'Educación'], ['pto', 'PTO (1010922)'], ['asistenciasVA', 'Asistencias vía aérea (601171)'],
];

/** Fila por fila: dónde la evolución y el celular no cuentan lo mismo. Sin RUT. */
function _remDiferencias(pc, cel, nom, tope) {
  const out = {};
  _REM_PARALELO_CASILLAS.forEach(function (cs) {
    const a = pc[cs[0]] || {}, b = cel[cs[0]] || {}, filas = [];
    const llaves = {};
    Object.keys(a).forEach(function (k) { llaves[k] = true; });
    Object.keys(b).forEach(function (k) { llaves[k] = true; });
    Object.keys(llaves).forEach(function (k) {
      const x = a[k] || { n: 0 }, y = b[k] || { n: 0 };
      if (x.n === y.n) return;
      const ref = y.n ? y : x;
      filas.push({ cama: ref.cama || x.cama || '', nombre: nom(ref.pid || x.pid || ''), fecha: ref.fecha || x.fecha || '',
        turno: ref.turno || x.turno || '', evolucion: x.n, celular: y.n,
        porque: (y.porque || []).join(' · ') || 'nada en el celular' });
    });
    filas.sort(function (p, q) { return String(p.fecha).localeCompare(String(q.fecha)) || String(p.cama).localeCompare(String(q.cama)); });
    out[cs[0]] = { titulo: cs[1], n: filas.length, filas: filas.slice(0, tope || 300), recortada: filas.length > (tope || 300) };
  });
  return out;
}

function generarREM(anio, mes, ctx) {
  try {
    anio = String(anio || '').trim(); mes = String(mes || '').trim();
    if (!/^\d{4}$/.test(anio) || !/^\d{1,2}$/.test(mes)) return err('Indica año y mes válidos.', ERR.VALIDACION);
    const mm = mes.length === 1 ? '0' + mes : mes;
    const prefijo = anio + '-' + mm;
    const enMes = f => _statISO(f).indexOf(prefijo) === 0;

    // ── Fuentes: episodio completo (activos + archivados) ──
    const todasEvos = repoLeerTodos('EVOLUCIONES').concat(repoLeerTodos('EVOLUCIONES_ARCHIVO'));
    const evoMes = todasEvos.filter(e => enMes(e.FECHA));
    const archivo = repoLeerTodos('ARCHIVO_PACIENTES');
    const camas = repoLeerTodos('CAMAS_ESTADO');

    // Atributos por paciente (edad/sexo/diagnóstico REM): evolución → cama → archivo.
    const pacAttr = {};
    const attr = pid => (pacAttr[pid] = pacAttr[pid] || { edad: '', sexo: '', diag: '' });
    archivo.forEach(a => { if (a.PATIENT_ID) { const p = attr(String(a.PATIENT_ID)); p.edad = a.EDAD; p.sexo = _remSexo(a.SEXO); p.diag = a.DIAG_REM || p.diag; } });
    camas.forEach(c => { if (c.PATIENT_ID) { const p = attr(String(c.PATIENT_ID)); p.edad = c.EDAD; p.sexo = _remSexo(c.SEXO); p.diag = c.DIAG_REM || p.diag; } });
    todasEvos.forEach(e => {
      const p = attr(String(e.PATIENT_ID || ''));
      if (e.PAC_EDAD) p.edad = e.PAC_EDAD;
      if (e.PAC_SEXO) p.sexo = _remSexo(e.PAC_SEXO);
      if (e.PAC_DIAG_REM) p.diag = e.PAC_DIAG_REM;
    });

    // Fecha de ingreso real del episodio: ficha del archivo → cama.
    const fIngresoPid = {};
    archivo.forEach(a => { if (a.PATIENT_ID && a.FECHA_INGRESO) fIngresoPid[String(a.PATIENT_ID)] = a.FECHA_INGRESO; });
    camas.forEach(c => { if (c.PATIENT_ID && c.FECHA_INGRESO) fIngresoPid[String(c.PATIENT_ID)] = c.FECHA_INGRESO; });

    // Nombre por paciente, solo para la conciliación (nunca RUT).
    const nombrePid = {};
    archivo.forEach(a => { if (a.PATIENT_ID && a.NOMBRE) nombrePid[String(a.PATIENT_ID)] = a.NOMBRE; });
    camas.forEach(c => { if (c.PATIENT_ID && c.NOMBRE) nombrePid[String(c.PATIENT_ID)] = c.NOMBRE; });
    todasEvos.forEach(e => { if (e.PATIENT_ID && e.PAC_NOMBRE && !nombrePid[String(e.PATIENT_ID)]) nombrePid[String(e.PATIENT_ID)] = e.PAC_NOMBRE; });
    const _nom = pid => String(nombrePid[String(pid)] || '(sin nombre)');
    const DET = _remDetalle();
    // 📱 Lo mismo, casilla por casilla y con su llave (paciente|turno o paciente|día), para la lista de
    // diferencias del REM en paralelo (PRD_REM_DESDE_EL_CELULAR). No cambia ninguna cifra.
    const PCK = _remClaves();

    // ── Sección A: ingresos del mes ──
    // Un ES_INGRESO cuenta como ingreso DEL MES solo si el episodio empezó dentro
    // del mes. Al arrancar el sistema (1-ago-2026) se marcó ES_INGRESO a todo el
    // censo, incluidos 12 pacientes que ya venían de julio y que julio ya había
    // reportado: contarlos otra vez es doble conteo entre meses.
    // Sin fecha de ingreso conocida SÍ cuenta: se excluye solo con evidencia, para
    // que una ficha incompleta no haga desaparecer un ingreso verdadero.
    const ingresosPids = {};
    const ingresosFuera = {};   // marcados ES_INGRESO pero de un episodio anterior
    evoMes.forEach(e => {
      if (!esVerdadero(e.ES_INGRESO) || !e.PATIENT_ID) return;
      const pid = String(e.PATIENT_ID);
      const fIng = fIngresoPid[pid];
      if (fIng && !enMes(fIng)) { ingresosFuera[pid] = _statISO(fIng); return; }
      ingresosPids[pid] = true;
    });
    Object.keys(ingresosPids).forEach(pid => DET.add('ingresos', {
      cama: '', nombre: _nom(pid), fecha: _statISO(fIngresoPid[pid] || ''),
      porque: fIngresoPid[pid] ? 'ingresó en el mes' : 'sin fecha de ingreso en ficha: se cuenta igual' }));
    // Los excluidos también se muestran: son la diferencia contra el conteo viejo
    // y lo primero que alguien va a querer revisar contra el papel.
    Object.keys(ingresosFuera).forEach(pid => DET.add('ingresosExcluidos', {
      cama: '', nombre: _nom(pid), fecha: ingresosFuera[pid],
      porque: 'marcado como ingreso, pero su episodio empezó antes del mes' }));
    const nIngresos = Object.keys(ingresosPids).length;
    Object.keys(ingresosPids).forEach(pid => PCK.add('ingresos', pid, 1, { pid: pid, fecha: _statISO(fIngresoPid[pid] || '') }));

    // matriz diagnóstico × sexo × rango (+ totales)
    const cero = () => { const o = { T: 0, H: 0, M: 0 }; _REM_RANGOS.forEach(r => { o[r + 'H'] = 0; o[r + 'M'] = 0; }); return o; };
    const ingPorDiag = {}; _REM_DIAGS.forEach(d => ingPorDiag[d] = cero());
    const ingTotal = cero();
    Object.keys(ingresosPids).forEach(pid => {
      const p = pacAttr[pid] || {};
      const dg = _REM_DIAGS.indexOf(p.diag) >= 0 ? p.diag : 'Otros';
      const rg = _remRango(p.edad), sx = p.sexo;
      [ingPorDiag[dg], ingTotal].forEach(o => {
        o.T++;
        if (sx) o[sx]++;
        if (rg && sx) o[rg + sx]++;
      });
    });

    // ── Sección A: egresos del mes ──
    const egresosMes = archivo.filter(a => enMes(a.FECHA_EGRESO));
    const egAlta = cero(), egFallece = cero();
    egresosMes.forEach(a => {
      const motivo = String(a.MOTIVO_EGRESO || '');
      const fallece = /fallec/i.test(motivo);
      const o = fallece ? egFallece : egAlta;   // alta incluye traslados (acuerdo jul-2026)
      const rg = _remRango(a.EDAD), sx = _remSexo(a.SEXO);
      o.T++; if (sx) o[sx]++; if (rg && sx) o[rg + sx]++;
      // 🔎 Lo que la conciliación viene a mostrar: un egreso que NO dice
      // «fallec…» cae en alta, aunque el motivo escrito suene a fallecimiento
      // («óbito», «paro») o esté en blanco. No se cambia la regla; se marca.
      const dudoso = !fallece && (!motivo.trim() || _REM_EGRESO_DUDOSO.test(motivo));
      DET.add(fallece ? 'egresosFallecimiento' : 'egresosAlta', {
        cama: String(a.ID_CAMA || ''), nombre: String(a.NOMBRE || _nom(a.PATIENT_ID)),
        fecha: _statISO(a.FECHA_EGRESO),
        porque: motivo.trim() ? 'motivo: ' + motivo : 'sin motivo escrito',
        revisar: dudoso ? (motivo.trim() ? 'el motivo no dice «fallec…», así que cuenta como ALTA'
                                         : 'sin motivo: cuenta como ALTA') : '' });
    });

    // ── B.2 eval inicial (= ingresos) y B.3 eval intermedia (1 por día evaluado) ──
    const evalIni = cero();
    Object.keys(ingresosPids).forEach(pid => {
      const p = pacAttr[pid] || {}, rg = _remRango(p.edad), sx = p.sexo;
      evalIni.T++; if (sx) evalIni[sx]++; if (rg && sx) evalIni[rg + sx]++;
    });
    // Días de ingreso por paciente, para excluirlos de la intermedia: esa evaluación
    // ya se contó como inicial (B.2). Solo los del episodio que SÍ cuenta como
    // ingreso del mes — al heredado del arranque no se le suma B.2, así que su
    // evaluación de ese día es intermedia y tiene que aparecer en el B.3.
    const diaIngreso = {};
    todasEvos.forEach(e => {
      const pid = String(e.PATIENT_ID);
      if (esVerdadero(e.ES_INGRESO) && ingresosPids[pid]) diaIngreso[pid + '|' + _statISO(e.FECHA)] = true;
    });
    const evalInt = cero(); const diasEvaluados = {};
    evoMes.forEach(e => {
      const pid = String(e.PATIENT_ID || ''), dia = _statISO(e.FECHA), key = pid + '|' + dia;
      if (diaIngreso[key] || diasEvaluados[key]) return;
      const cuales = _REM_EVAL_CAMPOS.filter(c => String(e[c] === undefined ? '' : e[c]).trim() !== '');
      if (!cuales.length) return;
      diasEvaluados[key] = true;
      PCK.add('evalIntermedia', key, 1, { pid: pid, cama: String(e.ID_CAMA || ''), fecha: dia });
      const p = pacAttr[pid] || {}, rg = _remRango(p.edad), sx = p.sexo;
      evalInt.T++; if (sx) evalInt[sx]++; if (rg && sx) evalInt[rg + sx]++;
      // QUÉ medición la hizo contar: si el papel cuenta otra cosa —o cuenta por
      // TURNO y no por día— la diferencia se ve aquí sin adivinar.
      DET.add('evalIntermedia', { cama: String(e.ID_CAMA || ''), nombre: _nom(pid), fecha: dia,
        porque: 'turno ' + String(e.TURNO || '') + ' · ' +
          cuales.map(c => c.replace(/^EVAL_T_/, '').replace('CPAX_TOTAL', 'CPAx')).join(', ') });
    });
    // Los días que NO contaron y por qué: el otro lado de la resta.
    evoMes.forEach(e => {
      const pid = String(e.PATIENT_ID || ''), dia = _statISO(e.FECHA), key = pid + '|' + dia;
      if (!diaIngreso[key]) return;
      const cuales = _REM_EVAL_CAMPOS.filter(c => String(e[c] === undefined ? '' : e[c]).trim() !== '');
      if (!cuales.length) return;
      DET.add('evalIntermediaExcluida', { cama: String(e.ID_CAMA || ''), nombre: _nom(pid), fecha: dia,
        porque: 'es el día del ingreso: su evaluación ya se contó en B.2 (inicial)',
        revisar: 'si en el papel la cuentas también como intermedia, aquí está la diferencia' });
    });

    // ── B.4 sesiones (KTR cantidad + KTM cantidad) y B.6 procedimientos ──
    const sesiones = cero();
    let sumKTR = 0, sumKTM = 0, turnosIMT = 0, turnosEMS = 0, turnosEdu = 0;
    let turnosVM = 0, turnosKTM = 0, turnosKTMC = 0;
    const pacIMT = {}, pacSes = {};
    evoMes.forEach(e => {
      const pid = String(e.PATIENT_ID || '');
      const ktr = Math.max(0, parseInt(e.RESP_KTR_CANT) || 0);
      const ktm = esVerdadero(e.KTM_REALIZADA) ? Math.min(9, Math.max(1, parseInt(e.KTM_CANT) || 1)) : 0;
      if (e.VENT_SOPORTE === 'VM') turnosVM++;
      if (esVerdadero(e.KTM_REALIZADA)) turnosKTM++;
      if (esVerdadero(e.KTM_SUSPENDIDA)) turnosKTMC++;
      if (esVerdadero(e.KTM_IMT)) { turnosIMT++; pacIMT[pid] = true; }
      if (esVerdadero(e.KTM_EMS)) turnosEMS++;
      if (esVerdadero(e.EDU_REALIZADA)) turnosEdu++;
      sumKTR += ktr; sumKTM += ktm;
      { const k = pid + '|' + String(e.TURNO_KEY || ''), inf = { pid: pid, cama: String(e.ID_CAMA || ''), fecha: _statISO(e.FECHA), turno: String(e.TURNO || '') };
        PCK.add('ktr', k, ktr, inf); PCK.add('ktm', k, ktm, inf);
        PCK.add('imt', k, esVerdadero(e.KTM_IMT) ? 1 : 0, inf); PCK.add('ems', k, esVerdadero(e.KTM_EMS) ? 1 : 0, inf);
        PCK.add('educacion', k, esVerdadero(e.EDU_REALIZADA) ? 1 : 0, inf); }
      const n = ktr + ktm;
      if (n > 0) {
        pacSes[pid] = true;
        const p = pacAttr[pid] || {}, rg = _remRango(p.edad), sx = p.sexo;
        sesiones.T += n; if (sx) sesiones[sx] += n; if (rg && sx) sesiones[rg + sx] += n;
      }
    });

    // ── Códigos: PTO (primera bipedestación del episodio dentro del mes) ──
    const primeraBip = {};   // pid → fecha ISO de su primer turno KTM nivel 4-5
    todasEvos.forEach(e => {
      if (!esVerdadero(e.KTM_REALIZADA) || !(parseInt(e.KTM_NIVEL_KTR) >= 4)) return;
      const pid = String(e.PATIENT_ID || ''), f = _statISO(e.FECHA);
      if (!primeraBip[pid] || f < primeraBip[pid]) primeraBip[pid] = f;
    });
    const nPTO = Object.keys(primeraBip).filter(pid => primeraBip[pid].indexOf(prefijo) === 0).length;
    Object.keys(primeraBip).filter(pid => primeraBip[pid].indexOf(prefijo) === 0).forEach(pid => PCK.add('pto', pid, 1, { pid: pid, fecha: primeraBip[pid] }));

    // ── Códigos: 601171 asistencias de vía aérea ──
    const nIntub = evoMes.filter(e => esVerdadero(e.INTUB_OCURRIO)).length;
    const nReintub = repoLeerTodos('REINTUBACIONES').filter(r => enMes(r.FECHA)).length;
    const nCanula = evoMes.filter(e => esVerdadero(e.TQT_CAMBIO)).length;
    evoMes.forEach(e => {
      const pid = String(e.PATIENT_ID || '');
      const _va = { pid: pid, cama: String(e.ID_CAMA || ''), fecha: _statISO(e.FECHA) };
      if (esVerdadero(e.INTUB_OCURRIO)) PCK.add('asistenciasVA', pid + '|' + _va.fecha, 1, _va);
      if (esVerdadero(e.TQT_CAMBIO)) PCK.add('asistenciasVA', pid + '|' + _va.fecha, 1, _va);
      if (esVerdadero(e.INTUB_OCURRIO)) DET.add('asistenciasVA', { cama: String(e.ID_CAMA || ''),
        nombre: _nom(pid), fecha: _statISO(e.FECHA), porque: 'intubación' + (e.INTUB_HORA ? ' ' + e.INTUB_HORA : '') });
      if (esVerdadero(e.TQT_CAMBIO)) DET.add('asistenciasVA', { cama: String(e.ID_CAMA || ''),
        nombre: _nom(pid), fecha: _statISO(e.FECHA), porque: 'cambio de cánula de TQT' });
    });
    repoLeerTodos('REINTUBACIONES').filter(r => enMes(r.FECHA)).forEach(r => PCK.add('asistenciasVA', String(r.PATIENT_ID || '') + '|' + _statISO(r.FECHA), 1,
      { pid: String(r.PATIENT_ID || ''), cama: String(r.ID_CAMA || ''), fecha: _statISO(r.FECHA) }));
    repoLeerTodos('REINTUBACIONES').filter(r => enMes(r.FECHA)).forEach(r => DET.add('asistenciasVA', {
      cama: String(r.ID_CAMA || ''), nombre: _nom(r.PATIENT_ID), fecha: _statISO(r.FECHA),
      porque: 'reintubación' + (r.HORA ? ' ' + r.HORA : '') }));
    // Inicios de VNI: turno en VNI cuyo turno previo del episodio no lo estaba.
    // ⚠️ El valor que guarda el catálogo es 'VNI' (VENT_SOPORTE); 'VMNI' es el
    // nombre del código en el formulario REM, no un valor del sistema. Comparar
    // contra 'VMNI' —como se hacía— dejaba esta parte del 601171 SIEMPRE en 0.
    // Se aceptan los dos por si algún registro viejo trae la sigla larga.
    const _esVNI = s => s === 'VNI' || s === 'VMNI';
    let nVMNIini = 0;
    const porPac = {};
    todasEvos.forEach(e => { const pid = String(e.PATIENT_ID || ''); (porPac[pid] = porPac[pid] || []).push(e); });
    Object.keys(porPac).forEach(pid => {
      const evs = porPac[pid].slice().sort((a, b) => String(a.TURNO_KEY).localeCompare(String(b.TURNO_KEY)));
      let prev = '';
      evs.forEach(e => {
        const sop = String(e.VENT_SOPORTE || '');
        if (_esVNI(sop) && !_esVNI(prev) && enMes(e.FECHA)) {
          nVMNIini++;
          PCK.add('asistenciasVA', pid + '|' + _statISO(e.FECHA), 1, { pid: pid, cama: String(e.ID_CAMA || ''), fecha: _statISO(e.FECHA) });
          DET.add('asistenciasVA', { cama: String(e.ID_CAMA || ''), nombre: _nom(pid),
            fecha: _statISO(e.FECHA), porque: 'inicio de VNI' });
        }
        prev = sop;
      });
    });
    const nAsistVA = nIntub + nReintub + nVMNIini + nCanula;

    // ── 📱 REM desde el celular: en paralelo (diciembre) o como fuente (PRD_REM_DESDE_EL_CELULAR) ──
    const fuente = _remFuente(prefijo);
    const CEL = fuente === 'EVOLUCION' ? null
      : _remDesdeCelular({ prefijo: prefijo, enMes: enMes, fIngresoPid: fIngresoPid, pacAttr: pacAttr, cero: cero });
    const EVO = { ingTotal: ingTotal, ingPorDiag: ingPorDiag, evalIni: evalIni, evalInt: evalInt, sesiones: sesiones,
      sumKTR: sumKTR, sumKTM: sumKTM, turnosIMT: turnosIMT, turnosEMS: turnosEMS, turnosEdu: turnosEdu,
      nPTO: nPTO, nAsistVA: nAsistVA, nIngresos: nIngresos, benefIMT: Object.keys(pacIMT).length,
      va: { intub: nIntub, reintub: nReintub, vni: nVMNIini, canula: nCanula } };
    // OF = lo que va a la hoja oficial, al texto y a ESTADISTICAS_REM. Egresos: los mismos en las dos (el archivo).
    const OF = fuente === 'CELULAR' ? CEL.of : EVO;

    /* ── Fuera del REM, pero pedido en la misma conversación (Diego, 30-ago):
       las EXTUBACIONES —donde «sin condiciones» no cuenta como extubación
       (decisión clínica de jul-2026, y candidata firme a explicar su
       discrepancia)— y las PVE del mes, que él vio en 3. */
    evoMes.forEach(e => {
      const pid = String(e.PATIENT_ID || ''), f = _statISO(e.FECHA), cama = String(e.ID_CAMA || '');
      const tipo = String(e.EXT_TIPO || '');
      if (esVerdadero(e.EXT_OCURRIO)) {
        DET.add('extubaciones', { cama: cama, nombre: _nom(pid), fecha: f,
          porque: (tipo || 'sin tipo declarado') + (e.EXT_HORA ? ' · ' + e.EXT_HORA : '') });
      } else if (tipo === 'sin_condiciones') {
        DET.add('extubacionesNoContadas', { cama: cama, nombre: _nom(pid), fecha: f,
          porque: 'marcada «sin condiciones»',
          revisar: 'por decisión clínica de jul-2026 NO cuenta como extubación' });
      }
      if (String(e.PVE_VAL) === 'si') DET.add('pve', { cama: cama, nombre: _nom(pid), fecha: f,
        porque: 'PVE realizada' + (e.PVE_RESULTADO ? ' · ' + e.PVE_RESULTADO : '') });
    });

    // ── Escribir la hoja REM_28 ──
    const nombreMes = new Date(parseInt(anio), parseInt(mm) - 1, 1)
      .toLocaleString('es-CL', { month: 'long', year: 'numeric' });
    // ── Copia EXACTA del formulario oficial (svc_rem_plantilla.gs) ──
    // La plantilla reproduce el REM 28 de estadística celda a celda (filas 24-190,
    // columnas A-AK): textos, colores, negritas, combinadas y anchos, incluidas las
    // casillas que quedan en 0. Aquí solo se escriben los valores del mes en las
    // posiciones de _REM_POS.
    const M = _REM_TPL_VALS.map(f => f.slice());
    const F0 = _REM_TPL_FILA0;
    const setC = (fila, col, val) => { M[fila - F0][col - 1] = val; };

    // Sección A: D=Ambos, E=H, F=M, G..AH=rangos 15-19…80+ (H/M), AJ=Cerrado (UCI).
    const filaA = (fila, o) => {
      setC(fila, 4, o.T); setC(fila, 5, o.H); setC(fila, 6, o.M);
      _REM_RANGOS.forEach((r, i) => { setC(fila, 7 + i * 2, o[r + 'H']); setC(fila, 8 + i * 2, o[r + 'M']); });
      setC(fila, 36, o.T);
    };
    filaA(_REM_POS.totalIng, OF.ingTotal);
    filaA(_REM_POS.pti, OF.ingTotal);   // atención cerrada: todos los ingresos con PTI
    Object.keys(_REM_POS.diag).forEach(d => filaA(_REM_POS.diag[d], OF.ingPorDiag[d]));
    filaA(_REM_POS.egAlta, egAlta);
    filaA(_REM_POS.egFallece, egFallece);

    // Secciones B.2/B.3/B.4: D=total, rangos 0-4…80+ en E..U (15-19 parte en col H=8),
    // tipo de atención UPC en col Y=25. La fila TOTAL repite a Kinesiología (somos
    // el único profesional que registra en esta plataforma).
    const filaB = (fila, o) => {
      setC(fila, 4, o.T);
      _REM_RANGOS.forEach((r, i) => setC(fila, 8 + i, o[r + 'H'] + o[r + 'M']));
      setC(fila, 25, o.T);
    };
    filaB(_REM_POS.b2Kine, OF.evalIni); filaB(_REM_POS.b2Total, OF.evalIni);
    filaB(_REM_POS.b3Kine, OF.evalInt); filaB(_REM_POS.b3Total, OF.evalInt);
    filaB(_REM_POS.b4Kine, OF.sesiones); filaB(_REM_POS.b4Total, OF.sesiones);

    // B.6 (columna D).
    setC(_REM_POS.b6Fisio, 4, OF.turnosEMS);
    setC(_REM_POS.b6Ejerc, 4, OF.sumKTM);
    setC(_REM_POS.b6Educ, 4, OF.turnosEdu);
    setC(_REM_POS.b6Resp, 4, OF.sumKTR + OF.turnosIMT);
    setC(_REM_POS.b6Total, 4, OF.turnosEMS + OF.sumKTM + OF.turnosEdu + OF.sumKTR + OF.turnosIMT);

    // Códigos: patrón del original → E=actividades, F=G=beneficiarios (MAI),
    // J=atención cerrada=actividades; H/I/K/L quedan en 0 como en el formulario.
    const filaCod = (cod, actividades, beneficiarios) => {
      const fila = _REM_POS.cod[cod];
      setC(fila, 5, actividades); setC(fila, 6, beneficiarios);
      setC(fila, 7, beneficiarios); setC(fila, 10, actividades);
    };
    filaCod('601101', OF.nIngresos, OF.nIngresos);
    filaCod('601104', OF.nIngresos, OF.nIngresos);
    filaCod('601024', OF.nIngresos, OF.nIngresos);
    filaCod('601030', OF.nIngresos, OF.nIngresos);
    filaCod('102501', OF.turnosIMT, OF.benefIMT);
    filaCod('1010922', OF.nPTO, OF.nPTO);
    filaCod('601171', OF.nAsistVA, OF.nAsistVA);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let hoja = ss.getSheetByName('REM_28');
    if (!hoja) hoja = ss.insertSheet('REM_28');
    hoja.clear();
    hoja.getRange(1, 1, hoja.getMaxRows(), hoja.getMaxColumns()).breakApart();
    if (hoja.getMaxColumns() < _REM_TPL_NCOLS) hoja.insertColumnsAfter(hoja.getMaxColumns(), _REM_TPL_NCOLS - hoja.getMaxColumns());
    const D = _REM_TPL_DESTINO;   // el informe comienza en la fila 4
    const filaFin = D + M.length - 1;
    if (hoja.getMaxRows() < filaFin) hoja.insertRowsAfter(hoja.getMaxRows(), filaFin - hoja.getMaxRows());

    // Contenido + formato celda a celda (matrices alineadas con la plantilla).
    const zona = hoja.getRange(D, 1, M.length, _REM_TPL_NCOLS);
    zona.setValues(M);
    zona.setBackgrounds(_REM_TPL_FONDOS.map(s => s.split('').map(ch => _REM_TPL_PALETA[parseInt(ch, 16)] || null)));
    zona.setFontWeights(_REM_TPL_NEGRITAS.map(s => s.split('').map(b => b === '1' ? 'bold' : 'normal')));
    zona.setFontColors(_REM_TPL_LETRAS.map(s => s.split('').map(b => b === '1' ? _REM_TPL_LETRA_AZUL : null)));
    const fam = _REM_TPL_FUENTES_PAL.map(x => x.split('|')[0]);
    const tam = _REM_TPL_FUENTES_PAL.map(x => parseInt(x.split('|')[1]));
    zona.setFontFamilies(_REM_TPL_FUENTES.map(s => s.split('').map(ch => fam[parseInt(ch, 16)])));
    zona.setFontSizes(_REM_TPL_FUENTES.map(s => s.split('').map(ch => tam[parseInt(ch, 16)])));
    zona.setHorizontalAlignments(_REM_TPL_ALINEA.map(s => s.split('').map(ch => ch === 'r' ? 'right' : (ch === 'c' ? 'center' : null))));
    zona.setWraps(_REM_TPL_WRAPS.map(s => s.split('').map(b => b === '1')));

    // Celdas combinadas y bordes (rectángulos relativos extraídos del original).
    _REM_TPL_MERGES.forEach(m => { try { hoja.getRange(D + m[0], m[1] + 1, m[2] - m[0] + 1, m[3] - m[1] + 1).merge(); } catch (ig) {} });
    const rango = m => hoja.getRange(D + m[0], m[1] + 1, m[2] - m[0] + 1, m[3] - m[1] + 1);
    const SM = SpreadsheetApp.BorderStyle.SOLID_MEDIUM, DBL = SpreadsheetApp.BorderStyle.DOUBLE;
    _REM_TPL_BORDES.gris.forEach(m => rango(m).setBorder(true, true, true, true, true, true, '#cccccc', SM));
    const ladoNegro = { top: [true, null, null, null], left: [null, true, null, null], bottom: [null, null, true, null], right: [null, null, null, true] };
    Object.keys(_REM_TPL_BORDES.negro).forEach(lado => {
      const p = ladoNegro[lado];
      _REM_TPL_BORDES.negro[lado].forEach(m => rango(m).setBorder(p[0], p[1], p[2], p[3], null, null, '#000000', SM));
    });
    Object.keys(_REM_TPL_BORDES.doble).forEach(lado => {
      const p = ladoNegro[lado];
      _REM_TPL_BORDES.doble[lado].forEach(m => rango(m).setBorder(p[0], p[1], p[2], p[3], null, null, '#000000', DBL));
    });

    // Anchos de columna y alturas de fila del original (alturas agrupadas por tramos).
    _REM_TPL_ANCHOS.forEach((w, i) => hoja.setColumnWidth(i + 1, w));
    for (let i = 0; i < _REM_TPL_ALTURAS.length;) {
      let j = i;
      while (j + 1 < _REM_TPL_ALTURAS.length && _REM_TPL_ALTURAS[j + 1] === _REM_TPL_ALTURAS[i]) j++;
      hoja.setRowHeights(D + i, j - i + 1, _REM_TPL_ALTURAS[i]);
      i = j + 1;
    }
    hoja.setFrozenRows(0);

    // Cabecera informativa en la zona libre (filas 1-2; el informe parte en la 4).
    hoja.getRange(1, 1).setValue('REM 28 · KINESIOLOGÍA UCI · ' + nombreMes.toUpperCase()).setFontWeight('bold');
    hoja.getRange(2, 1).setValue('Generado ' + ahoraTS() + ' · copia del formulario oficial; las casillas sin actividad quedan en 0.');

    // ── Resumen de pantalla ──
    const L = [];
    L.push('REM 28 · ' + nombreMes.toUpperCase() + (fuente === 'CELULAR' ? ' · desde el celular 📱' : ''));
    L.push('════════════════════════════════════════');
    const lineas = O => [
      ['Ingresos (todos con PTI):        ', O.nIngresos + '  (H ' + O.ingTotal.H + ' · M ' + O.ingTotal.M + ')'],
      ['Egresos por alta:                ', egAlta.T + '   · fallecimiento: ' + egFallece.T],
      ['B.2 Eval. inicial (kine):        ', O.evalIni.T],
      ['B.3 Eval. intermedia (días):     ', O.evalInt.T],
      ['B.4 Sesiones (KTR+KTM):          ', O.sesiones.T + '  (KTR ' + O.sumKTR + ' + KTM ' + O.sumKTM + ')'],
      ['B.6 Fisioterapia (EMS):          ', O.turnosEMS],
      ['B.6 Ejercicios terapéuticos:     ', O.sumKTM],
      ['B.6 Educación usuario/cuidador:  ', O.turnosEdu],
      ['B.6 Terapia respiratoria:        ', (O.sumKTR + O.turnosIMT) + '  (KTR ' + O.sumKTR + ' + IMT ' + O.turnosIMT + ')'],
      ['102501 Reeducación tos (IMT):    ', O.turnosIMT],
      ['1010922 PTO (1ª bipedestación):  ', O.nPTO],
      ['601171 Asistencias vía aérea:    ', O.nAsistVA + '  (' + O.va.intub + ' IOT · ' + O.va.reintub + ' reintub · ' + O.va.vni + ' VNI · ' + O.va.canula + ' cánula)'],
    ];
    lineas(OF).forEach(x => L.push(x[0] + x[1]));
    if (fuente === 'PARALELO') {
      L.push('');
      L.push('📱 EN PARALELO · lo mismo contado desde el CELULAR');
      L.push('────────────────────────────────────────');
      lineas(CEL.of).forEach(x => L.push(x[0] + x[1]));
      L.push('(El REM oficial de este mes sigue saliendo de la evolución; abajo, fila por fila, dónde no cuadran.)');
    }
    if (CEL && CEL.avisos.length) CEL.avisos.forEach(a => L.push('⚠️ ' + a));
    L.push('');
    L.push('✅ Hoja «REM_28» actualizada en la planilla con el detalle por sexo, edad y diagnóstico.');
    const textoREM = L.join('\n');

    // ── Compatibilidad: fila mensual en ESTADISTICAS_REM ──
    const diagRemCount = {}; _REM_DIAGS.forEach(d => { if (OF.ingPorDiag[d].T) diagRemCount[d] = OF.ingPorDiag[d].T; });
    repoUpsert('ESTADISTICAS_REM', 'MES', prefijo, {
      MES: prefijo, INGRESOS: OF.nIngresos, DIAS_CAMA: evoMes.length,
      TURNOS_VM: turnosVM, TURNOS_KTM: turnosKTM, TURNOS_KTMC: turnosKTMC,
      SUM_KTR: OF.sumKTR, KTR_PROM: evoMes.length ? Math.round((OF.sumKTR / evoMes.length) * 100) / 100 : 0,
      DIAG_JSON: JSON.stringify(diagRemCount), TEXTO_REM: textoREM,
      GENERADO_TS: ahoraTS(), GENERADO_POR: (ctx && ctx.email) || '',
    });

    const cifras = O => ({ ingresos: O.nIngresos, egresosAlta: egAlta.T, egresosFallecimiento: egFallece.T,
      evalInicial: O.evalIni.T, evalIntermedia: O.evalInt.T, sesiones: O.sesiones.T,
      sumKTR: O.sumKTR, sumKTM: O.sumKTM, turnosIMT: O.turnosIMT, turnosEMS: O.turnosEMS,
      turnosEdu: O.turnosEdu, pto: O.nPTO, asistenciasVA: O.nAsistVA });
    return ok(Object.assign({
      mesKey: prefijo, textoREM: textoREM, hoja: 'REM_28', fuente: fuente,
      // Conciliación: de qué está hecha cada casilla (no cambia ninguna cifra).
      detalle: DET.cerrar(300),
      // 📱 En paralelo: las dos columnas y, fila por fila, dónde no cuadran.
      paralelo: CEL ? { evolucion: cifras(EVO), celular: cifras(CEL.of), avisos: CEL.avisos,
        diferencias: _remDiferencias(PCK.tabla(), CEL.K.tabla(), _nom, 300) } : null,
    }, cifras(OF)));
  } catch (e) { return err('generarREM: ' + e.message, ERR.INTERNO, e); }
}


// ════════════════════════════════════════════════════════════════════
// ── svc_rem_plantilla.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_rem_plantilla.gs — Plantilla EXACTA del formulario REM 28 oficial.
 * Extraída automáticamente del REM.xlsx de estadística: textos, fondos, negritas,
 * COLOR DE LETRA, TIPOGRAFÍA (familia/tamaño), alineación, ajuste de texto,
 * BORDES por lado y estilo, celdas combinadas, anchos de columna y alturas de
 * fila. El original vive en las filas 24-190 (A-AK); generarREM lo escribe
 * desplazado para que el informe COMIENCE EN LA FILA 4 (_REM_TPL_DESTINO).
 * Las zonas de datos van en 0; _REM_POS mapea dónde escribir el mes.
 * NO editar a mano: se regenera desde el Excel oficial si estadística lo cambia.
 */
const _REM_TPL_FILA0 = 24;
const _REM_TPL_DESTINO = 4;
const _REM_TPL_NCOLS = 37;
const _REM_TPL_VALS = [["","","INGRESOS","TOTAL","","","RANGO ETARIO","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","","","","","15 - 19 años","","20 - 24 años","","25-29 años","","30-34 años","","35 - 39 años","","40 - 44 años","","45- 49 años","","50 - 54 años","","55 - 59 años","","60 - 64 años","","65 - 69 años","","70 - 74 años","","75 - 79 años","","80 y mas años","","Abierta","Cerrado",""],["","","","Ambos Sexos","Hombres","Mujeres","Hombres","Mujeres","Hombres","Mujeres","Hombres","Mujeres","Hombres","Mujeres","Hombres","Mujeres","Hombres","Mujeres","Hombres","Mujeres","Hombres","Mujeres","Hombres","Mujeres","Hombres","Mujeres","Hombres","Mujeres","Hombres","Mujeres","Hombres","Mujeres","Hombres","Mujeres","","UPC","Cuidados Medios y Básicos"],["","","Total ingresos (Nº de personas)",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Ingresos con plan de tratamiento integral (PTI)",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Ataque cerebro vascular (ACV)",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Traumatismo encéfalo craneano (TEC)",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Lesión medular",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Neuromusculares agudas",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Neuromusculares crónicas",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Disrafias espinales",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Otras neurológicas",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Trastornos del Neurodesarrollo",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Parálisis cerebral",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Recién nacido de alto riesgo",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Síndrome POST-UCI",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","COVID-19",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Enfermedades respiratorias",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Enfermedades cardíacas",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Dolor musculoesquelético crónico",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Artritis reumatoidea",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Otras reumatológicas",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Traumatológicos",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Otros pre y post quirúrgicos",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Oncológicos",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Genitourinarias",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Amputación",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Quemados",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Sensoriales auditivos",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Sensoriales visuales",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Trastorno espectro autista",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Otros",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","EGRESOS",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Egresos por alta",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Egresos por abandono",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Egresos por fallecimiento",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Egresos ACV referido a APS",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","Otros",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],["","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","SECCIÓN B.2: EVALUACIÓN INICIAL","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","PROFESIONAL","TOTAL","RANGO ETARIO","","","","","","","","","","","","","","","","","TIPO ATENCIÓN","","","","","","","","","","","","","","",""],["","","","","","","","","","","","","","","","","","","","","","Abierta","","","Cerrada","","","","","","","","","","","",""],["","","","","0 - 4 años","5 - 9 años","10 - 14 años","15 - 19 años","20 - 24 años","25-29 años","30-34 años","35 - 39 años","40 - 44 años","45- 49 años","50 - 54 años","55 - 59 años","60 - 64 años","65 - 69 años","70 - 74 años","75 - 79 años","80 y mas años","Presencial","A Distancia","Domiciliaria","UPC","Cuidados Medios y Básicos","","","","","","","","","","",""],["","","Kinesiólogo/a",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","Terapeuta ocupacional",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","Fonoadiólogo/a",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","Psicólogo/a",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","Trabajador/a Social",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","Ortoprotesista",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","Enfermera/o",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","TOTAL",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","SECCIÓN B.3: EVALUACIÓN INTERMEDIA","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","PROFESIONAL","TOTAL","RANGO ETARIO","","","","","","","","","","","","","","","","","TIPO ATENCIÓN","","","","","","","","","","","","","","",""],["","","","","","","","","","","","","","","","","","","","","","Abierta","","","Cerrada","","","","","","","","","","","",""],["","","","","0 - 4 años","5 - 9 años","10 - 14 años","15 - 19 años","20 - 24 años","25-29 años","30-34 años","35 - 39 años","40 - 44 años","45- 49 años","50 - 54 años","55 - 59 años","60 - 64 años","65 - 69 años","70 - 74 años","75 - 79 años","80 y mas años","Presencial","A Distancia","Domiciliaria","UPC","Cuidados Medios y Básicos","","","","","","","","","","",""],["","","Kinesiólogo/a",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","Terapeuta ocupacional",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","Fonoadiólogo/a",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","Psicólogo/a",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","Ortoprotesista",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","Trabajador/a Social",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","TOTAL",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","SECCIÓN B.4: SESIONES DE REHABILITACIÓN","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","PROFESIONAL","TOTAL","RANGO ETARIO","","","","","","","","","","","","","","","","","TIPO ATENCIÓN","","","","","","","","","","","","","","",""],["","","","","","","","","","","","","","","","","","","","","","Abierta","","","Cerrada","","","","","","","","","","","",""],["","","","","0 - 4 años","5 - 9 años","10 - 14 años","15 - 19 años","20 - 24 años","25-29 años","30-34 años","35 - 39 años","40 - 44 años","45- 49 años","50 - 54 años","55 - 59 años","60 - 64 años","65 - 69 años","70 - 74 años","75 - 79 años","80 y mas años","Presencial","A Distancia","Domiciliaria","UPC","Cuidados Medios y Básicos","","","","","","","","","","",""],["","","Kinesiólogo/a",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","Terapeuta ocupacional",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","Fonoadiólogo/a",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","Psicólogo/a",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","TOTAL",0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"","","","","","","","","","",""],["","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","SECCIÓN B.6: PROCEDIMIENTOS Y ACTIVIDADES","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","TIPO","TOTAL","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Fisioterapia",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Actividad física",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Ejercicios terapéuticos",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Intervención en actividades de la vida diaria, básicas, instrumentales y avanzadas.",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Habilitación y rehabilitación educacional",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Actividades terapéuticas",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Integración sensorial",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Tratamiento compresivo",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Habilitación y rehabilitación socio-laboral",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Adaptación del hogar",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Confección de órtesis y/o adaptaciones",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Reparación de órtesis y/o adaptaciones",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Confección de prótesis",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Reparación de prótesis",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Estimulación cognitiva",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Rehabilitación de la voz, habla y/o lenguaje",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Rehabilitación de la deglución",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Rehabilitación vestibular",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Educación a usuario/a, cuidador/a y/o familiar",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Atención psicoterapéutica",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Orientación y movilidad",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Estimulación sensorial",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Terapia respiratoria y funcional pulmonar",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Rehabilitación auditiva individual",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","Rehabilitación auditiva grupal",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","TOTAL",0,"","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","","","TOTAL","ACTIVIDADES","","","","PROCEDENCIA","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","","","","TOTAL BENEFI-CIARIOS","BENEFICIARIOS","","NO BENEFI-CIARIOS","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","","","","","MAI","MLE","","ATENCION CERRADA","ATENCION ABIERTA","EMERGENCIA","","","","","","","","","","","","","","","","","","","","","","","","",""],["","","","KINESIOLOGIA Y FISIOTERAPIA","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601101,"Evaluación Kinesiológica Integral",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601103,"Atención Kinesiológica Integral en Pacientes hospitalizados",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601104,"Atención Kinesiológica Integral UPC (Intensivo e Intermedio)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601105,"Atención Kinesiológica Integral Ambulatoria",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601106,"Atención Kinesiológica Integral Domiciliaria",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",602001,"Atención integral de terapia ocupacional",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",602002,"Intervención de terapia ocupacional en ayudas técnicas y tecnología asistida",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",602003,"Intervención terapia ocupacional en actividades de la vida diaria, básicas, instrumentales y avanzadas",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",608101,"Telerehabilitación: Evaluación Kinesiológica Integral",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",608102,"Telerehabilitación: Atención Kinesiológica Integral",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",608201,"Telerehabilitación: Atención integral de terapia ocupacional",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",608202,"Telerehabilitación: Intervención de terapia ocupacional en ayudas técnicas y tecnología asistida",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",608203,"Telerehabilitación: Intervención terapia ocupacional en actividades de la vida diaria, básicas, instrumentales y avanzadas",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601001,"Evaluación kinesiológica: muscular, articular, postural, neurológica y funcional (máximo 2 por tratamiento)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601003,"Evaluación Biomecánica instrumental",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601005,"Radiación infrarroja, horno, baño parafina, compresas húmedas, c/u (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601006,"Tanque de Hubbard con ejercicios (hiper o hipo-termal sobre 1.000 lts de capacidad) (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601007,"Turbión, tanque con remolino (hiper o hipotermal,baño de contraste) (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601010,"Terapia por radiación ultravioleta. (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601008,"Laserterapia (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601009,"Onda corta (ultratermia), microondas, c/u (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601011,"Terapia por ondas mecánicas (proc. aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601012,"Analgesia transcutánea (TENS) (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601013,"Estimulación eléctrica (interferencial, diadinámicas, exponenciales, galvánica, faradica, ultraexcitante) (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601014,"Iontoforesis (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601015,"Retroalimentación neuromuscular (miofeedback) (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601016,"Compresión neumática (masaje compresivo) (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601027,"Tracción cervical y/o lumbar (mecánica o manual) (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601017,"Ejercicios respiratorios y procedimientos de kinesiterápia torácica (ventilación pulmonar localizada, estimulación de la tos, bloqueos torácicos, vibraciones, percusiones y tapoteos) (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601028,"Entrenamiento cardiorespiratorio funcional",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601018,"Prueba de esfuerzo o Entrenamiento ergométrico (porc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601019,"Entrenamiento funcional con ayudas técnicas (órtesis, ayudas de desplazamiento, etc.) (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601020,"Entrenamiento protésico extremidades (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601021,"Manipulación osteopática (liberación articular, manipulación vertebral) (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601022,"Masoterapia, por sesión (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601023,"Orientación y entrenamiento de personas con baja visión o con ceguera (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601024,"Reeducación motriz (ejercicios terapéuticos para recuperación muscular, capacidad de trabajo, coordinación, gimnasia ortopédica, reeducación funcional, de marcha) (individual y por sesión, mínimo 30 minutos) (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601025,"Técnicas de facilitación, técnicas de inhibición (Kabat y/o Bobath) (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601026,"Técnicas de relajación (entrenamiento autógeno Schultz - Jacobson o similar) (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601030,"Maniobras permeabilización de la vía aérea (proc.aut.)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601031,"Atención kinesiológica integral, al enfermo hosp. en UTI o Intermedio (máx. 1 diaria)",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601171,"Asistencia en IOT, VMNI, cambio de cánula de traqueostomía",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",601181,"Entrenamiento ortostático en mesa basculante",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",102503,"Evaluación de la deglución",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",102504,"Rehabilitación de la deglución",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",102501,"Reeducación de la tos y respiración en pacientes con traqueostomía",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",102505,"Evaluación de funciones cognitivas",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",102506,"Rehabilitación de funciones cognitivas",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",1010922,"Prueba de tolerancia ortostática",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",1010923,"Rehabilitación vestibular",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",1010924,"Asistencia bloqueo espasticidad",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",1010925,"Punción seca",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",1010926,"Neurodinamia",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",1010927,"Entrenamiento ortésico de gran incapacitado",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",1010928,"Evaluación y rehabilitación en actividades de la vida diaria",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",1010930,"Habilitación y rehabilitación laboral",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",1010931,"Habilitación y rehabilitación educacional",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",1010932,"Integración sensorial",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",1010936,"Estimulación cognitiva grupal",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","",1010938,"Atención integral en demencia",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","","","",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""],["","","","",0,0,0,0,0,0,0,0,"","","","","","","","","","","","","","","","","","","","","","","","",""]];
const _REM_TPL_PALETA = ["","#ffffcc","#ccffff","#ededed","#d6dce4","#d9d9d9","#aeaaaa","#ddebf7"];
const _REM_TPL_FONDOS = ["0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000000000000000000000000000000000000","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000001111111111111111111111111111111","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000111111111111111111111100000000000","0000111111111111111111111100000000000","0000111111111111111111111100000000000","0000111111111111111111111100000000000","0000111111111111111111111100000000000","0000111111111111111111111100000000000","0000111111111111111111111100000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000111111111111111111111100000000000","0000111111111111111111111100000000000","0000111111111111111111111100000000000","0000111111111111111111111100000000000","0000111111111111111111111100000000000","0000111111111111111111111100000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000111111111111111111111100000000000","0000111111111111111111111100000000000","0000111111111111111111111100000000000","0000111111111111111111111100000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0001000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000220003000000000000000000000000000","0000044020000000000000000000000000000","0000004403330000000000000000000000000","0000000000000000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0055667771110000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000"];
const _REM_TPL_NEGRITAS = ["0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0010000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0010000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0010000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0010000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000110001000000000000000000000000000","0000011010000000000000000000000000000","0000001101110000000000000000000000000","0001000000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000"];
const _REM_TPL_LETRAS = ["0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000110000000000000000000000000000000","0000000000000000000000000000000000000","0000000000000000000000000000000000000"];
const _REM_TPL_LETRA_AZUL = '#0070c0';
const _REM_TPL_FUENTES_PAL = ["Calibri|11","Verdana|8","Arial|10","Verdana|9"];
const _REM_TPL_FUENTES = ["0011002000000000000000000000000000000","0000001010101010101010101010101010110","0001111111111111111111111111111111011","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0012222222222222222222222222222222222","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0011111111111111111111111111111111212","0022222222222222222222222222222222222","0032222222222222222222222222222222222","0011100000000000000001000022222222222","0000000000000000000001001022222222222","0000111111111111111111111122222222222","0011111111111111111112221222222222222","0011222222222222222222222222222222222","0011222222222222222222222222222222222","0011222222222222222222222222222222222","0011222222222222222222222222222222222","0011222222222222222222222222222222222","0011222222222222222222222222222222222","0011111111111111111111111122222222222","0032222222222222222222222222222222222","0011100000000000000001000022222222222","0000000000000000000001001022222222222","0000111111111111111111111122222222222","0011111111111111111112221222222222222","0011222222222222222222222222222222222","0011222222222222222222222222222222222","0011222222222222222222222222222222222","0011222222222222222222222222222222222","0011222222222222222222222222222222222","0011111111111111111111111122222222222","0032222222222222222222222222222222222","0011100000000000000001000022222222222","0000000000000000000001001022222222222","0000111111111111111111111122222222222","0011111111111111111112221222222222222","0011222222222222222222222222222222222","0011222222222222222222222222222222222","0011222222222222222222222222222222222","0011111111111111111111111122222222222","0022222222222222222222222222222222222","0032222222222222222222222222222222222","0011222222222222222222222222222222222","0011222222222222222222222222222222222","0012222222222222222222222222222222222","0011222222222222222222222222222222222","0012222222222222222222222222222222222","0012222222222222222222222222222222222","0012222222222222222222222222222222222","0012222222222222222222222222222222222","0012222222222222222222222222222222222","0012222222222222222222222222222222222","0012222222222222222222222222222222222","0012222222222222222222222222222222222","0012222222222222222222222222222222222","0012222222222222222222222222222222222","0012222222222222222222222222222222222","0012222222222222222222222222222222222","0012222222222222222222222222222222222","0012222222222222222222222222222222222","0012222222222222222222222222222222222","0011222222222222222222222222222222222","0012222222222222222222222222222222222","0012222222222222222222222222222222222","0012222222222222222222222222222222222","0011222222222222222222222222222222222","0012222222222222222222222222222222222","0012222222222222222222222222222222222","0011222222222222222222222222222222222","0022222222222222222222222222222222222","0022110001002222222222222222222222222","0022011010002222222222222222222222222","0022001101112222222222222222222222222","0021222222222222222222222222222222222","0011111111112222222222222222222222222","0011111111112222222222222222222222222","0011111111112222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011111111112222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011111111112222222222222222222222222","0011112222222222222222222222222222222","0011111111112222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011111111112222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0011112222222222222222222222222222222","0022000000002222222222222222222222222","0022222222222222222222222222222222222"];
const _REM_TPL_ALINEA = ["ggccggcgggggggggggggggggggggggggggggg","ggggggcgcgcgcgcgcgcgcgcgcgcgcgcgcgccg","gggcccccccccccccccccccccccccccccccgcc","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","ggcgggggggggggggggggggggggggggggggggg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","gggrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrgrg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggcccggggggggggggggggcggggggggggggggg","gggggggggggggggggggggcggcgggggggggggg","ggggccccccccccccccccccccccggggggggggg","gggrrrrrrrrrrrrrrrrrrgggrgggggggggggg","gggrggggggggggggggggggggggggggggggggg","gggrggggggggggggggggggggggggggggggggg","gggrggggggggggggggggggggggggggggggggg","gggrggggggggggggggggggggggggggggggggg","gggrggggggggggggggggggggggggggggggggg","gggrggggggggggggggggggggggggggggggggg","ggcrrrrrrrrrrrrrrrrrrrrrrrggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggcccggggggggggggggggcggggggggggggggg","gggggggggggggggggggggcggcgggggggggggg","ggggccccccccccccccccccccccggggggggggg","gggrrrrrrrrrrrrrrrrrrgggrgggggggggggg","gggrggggggggggggggggggggggggggggggggg","gggrggggggggggggggggggggggggggggggggg","gggrggggggggggggggggggggggggggggggggg","gggrggggggggggggggggggggggggggggggggg","gggrggggggggggggggggggggggggggggggggg","ggcrrrrrrrrrrrrrrrrrrrrrrrggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggcccggggggggggggggggcggggggggggggggg","gggggggggggggggggggggcggcgggggggggggg","ggggccccccccccccccccccccccggggggggggg","gggrrrrrrrrrrrrrrrrrrgggrgggggggggggg","gggrggggggggggggggggggggggggggggggggg","gggrggggggggggggggggggggggggggggggggg","gggrggggggggggggggggggggggggggggggggg","ggcrrrrrrrrrrrrrrrrrrrrrrrggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggccggggggggggggggggggggggggggggggggg","gggrggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","gggrggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","gggrggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","gggrggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggcrggggggggggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggggccgggcggggggggggggggggggggggggggg","gggggccgcgggggggggggggggggggggggggggg","ggggggccgcccggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg","ggcgrrrrrrrrggggggggggggggggggggggggg","ggcgrrrrrrrrggggggggggggggggggggggggg","ggcgrrrrrrrrggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrrrrrrrggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrrrrrrrggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrrrrrrrggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrrrrrrrggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggcgrrggggggggggggggggggggggggggggggg","ggggrrrrrrrrggggggggggggggggggggggggg","ggggggggggggggggggggggggggggggggggggg"];
const _REM_TPL_WRAPS = ["0011001000000000000000000000000000000","0000001010101010101010101010101010110","0001111111111111111111111111111111010","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0001111111111111111111111111111111111","0011100000000000000001000011111111111","0000000000000000000001001011111111111","0000111111111111111111111011111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0001111111111111111111111111111111111","0011100000000000000001000011111111111","0000000000000000000001001011111111111","0000111111111111111111111011111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0001111111111111111111111111111111111","0011100000000000000001000011111111111","0000000000000000000001001011111111111","0000111111111111111111111011111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0001111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0001111111111111111111111111111111111","0001111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0001111111111111111111111111111111111","0011111111111111111111111111111111111","0001111111111111111111111111111111111","0001111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0001111111111111111111111111111111111","0001111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0001111111111111111111111111111111111","0001111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011110001001111111111111111111111111","0011011010001111111111111111111111111","0011001101111111111111111111111111111","0010111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111","0011111111111111111111111111111111111"];
const _REM_TPL_BORDES = {"gris":[[0,6,0,36],[1,34,1,36],[2,3,2,36],[3,2,39,36],[40,26,41,36],[42,4,42,36],[43,2,51,36],[52,26,53,36],[54,4,54,36],[55,2,62,36],[63,26,64,36],[65,4,65,36],[66,2,166,36]],"negro":{"top":[[0,2,0,5],[1,6,1,36],[40,2,40,25],[41,21,41,25],[52,2,52,25],[53,21,53,25],[63,2,63,25],[64,21,64,25]],"bottom":[[0,2,0,3],[0,6,0,36],[1,3,1,34],[2,2,2,36],[31,2,32,36],[37,2,37,36],[39,2,39,25],[40,2,40,4],[40,21,40,25],[41,4,41,25],[42,2,42,25],[49,2,51,25],[52,2,52,4],[52,21,52,25],[53,4,53,25],[54,2,54,25],[60,3,60,25],[61,2,62,25],[63,2,63,4],[63,21,63,25],[64,4,64,25],[65,2,65,25],[69,2,70,25],[72,2,73,3],[98,2,99,3]],"left":[[0,2,1,3],[0,6,1,6],[1,8,1,8],[1,10,1,10],[1,12,1,12],[1,14,1,14],[1,16,1,16],[1,18,1,18],[1,20,1,20],[1,22,1,22],[1,24,1,24],[1,26,1,26],[1,28,1,28],[1,30,1,30],[1,32,1,32],[2,2,37,2],[40,2,41,4],[41,24,41,24],[42,2,42,3],[43,2,50,2],[52,2,53,4],[53,24,53,24],[54,2,54,3],[55,2,61,2],[63,2,64,4],[64,24,64,24],[65,2,65,3],[66,2,70,2],[73,2,99,2]],"right":[[0,2,0,3],[0,5,0,5],[1,2,1,2],[1,5,1,31],[1,35,1,36],[2,2,2,5],[2,7,2,7],[2,9,2,9],[2,11,2,11],[2,13,2,13],[2,15,2,15],[2,17,2,17],[2,19,2,19],[2,21,2,21],[2,23,2,23],[2,25,2,25],[2,27,2,27],[2,29,2,29],[2,31,2,31],[3,2,31,32],[32,2,32,31],[32,33,32,33],[33,2,37,32],[3,36,37,36],[40,25,40,25],[40,2,41,3],[40,21,41,21],[41,23,41,25],[42,2,50,19],[42,23,50,23],[43,25,50,25],[52,25,52,25],[52,2,53,3],[52,21,53,21],[53,23,53,25],[54,21,54,24],[54,2,61,19],[55,21,61,25],[63,25,63,25],[63,2,64,3],[63,21,64,21],[64,23,64,25],[65,21,65,24],[65,2,70,19],[66,21,70,25],[73,2,76,3],[78,3,78,3],[79,2,81,3],[82,3,82,3],[83,2,83,3],[84,3,85,3],[86,2,88,3],[89,3,90,3],[91,2,96,3],[97,3,98,3],[99,2,99,3],[105,5,164,5],[105,8,164,8],[105,11,164,11]]},"doble":{"left":[[1,34,2,34],[40,21,41,21],[52,21,53,21],[63,21,64,21]],"right":[[1,32,1,33],[2,33,31,33],[33,33,37,33],[40,4,40,4],[40,20,50,20],[52,4,52,4],[52,20,61,20],[63,4,63,4],[63,20,70,20]]}};
const _REM_TPL_MERGES = [[1,10,1,11],[63,4,64,20],[1,16,1,17],[1,18,1,19],[0,6,0,36],[102,8,103,8],[63,3,65,3],[1,30,1,31],[1,32,1,33],[1,22,1,23],[52,21,52,25],[52,2,54,2],[40,3,42,3],[102,6,102,7],[52,4,53,20],[40,21,40,25],[102,5,103,5],[63,21,63,25],[63,2,65,2],[1,8,1,9],[101,4,103,4],[1,20,1,21],[0,2,2,2],[64,24,64,25],[1,12,1,13],[1,14,1,15],[1,24,1,25],[40,2,42,2],[1,34,2,34],[41,21,41,23],[1,26,1,27],[1,28,1,29],[41,24,41,25],[53,24,53,25],[101,9,102,11],[40,4,41,20],[1,6,1,7],[1,35,1,36],[0,3,1,5],[52,3,54,3],[64,21,64,23],[101,5,101,8],[53,21,53,23]];
const _REM_TPL_ANCHOS = [64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64,64];
const _REM_TPL_ALTURAS = [21,21,31,59,73,59,59,31,31,45,31,31,59,31,45,31,21,45,31,59,31,45,31,45,21,31,21,21,31,31,45,21,21,31,31,31,59,21,21,21,21,21,31,31,31,31,21,31,31,21,21,21,21,21,31,31,31,31,21,31,31,21,21,21,21,31,31,31,31,21,21,21,21,21,21,31,31,21,21,31,31,31,21,31,21,21,31,31,31,21,21,31,59,45,31,31,59,21,21,21,21,21,21,31,21,45,87,87,59,59,59,101,157,73,73,87,129,185,143,45,115,115,115,59,31,87,59,59,185,31,101,73,87,255,73,87,129,59,101,45,129,283,101,129,73,129,101,73,45,45,101,45,59,45,31,45,31,31,59,87,59,73,31,45,45,21,21];
const _REM_POS = {"totalIng":27,"pti":28,"egAlta":57,"egFallece":59,"b2Kine":67,"b2Total":74,"b3Kine":79,"b3Total":85,"b4Kine":90,"b4Total":94,"b6Fisio":98,"b6Ejerc":100,"b6Educ":116,"b6Resp":120,"b6Total":123,"diag":{"ACV":29,"TEC":30,"LM":31,"ENM agudas":32,"ENM crónicas":33,"Otras neurológicas":35,"Sd. Post-UCI":39,"COVID-19":40,"Enfermedades respiratorias":41,"Enfermedades cardíacas":42,"Otras reumatológicas":45,"Traumatológicos":46,"Otros pre y post quirúrgicos":47,"Oncológicos":48,"Genitourinarias":49,"Quemados":51,"Otros":55},"cod":{"601101":129,"601104":131,"601024":165,"601030":168,"102501":174,"1010922":177,"601171":170}};


// ════════════════════════════════════════════════════════════════════
// ── svc_solo_lectura.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_solo_lectura.gs — Interruptor de SOLO LECTURA para el día del corte a Django
 * (10-dic-2026; encargo de Manuel, diseño de la mudanza §7.1).
 *
 * Mientras está encendido:
 *  · la pantalla del PC sigue mostrando todo, pero ninguna acción que escribe pasa (responde «SOLO_LECTURA»
 *    con un mensaje claro). Pasan solo las lecturas (GET_*) y lo que no toca la planilla clínica.
 *  · el celular recibe «OCUPADO_REINTENTAR» en todo lo que escribe. La app ya lo trata como «reintentar
 *    después» y deja los registros en su cola (src/datos/sync.ts; verificado el 10-dic-2026).
 *    🔴 NO cambiar a «SOLO_LECTURA»: la app marca esos registros como BLOQUEADOS y no los vuelve a mandar.
 *  · la puerta de Pulse responde lo mismo, y el importador de gases de las 06:30 no corre.
 *  · el respaldo diario sigue (copia, no escribe en la planilla).
 *
 * Vive en Propiedades del script (no en CONFIG): encenderlo no escribe en la planilla y no depende de ella.
 * Se maneja SOLO desde el editor:  soloLecturaEncender() · soloLecturaApagar() · soloLecturaEstado().
 */

var _SOLO_LECTURA_PROP = 'RCE_SOLO_LECTURA';

/** ¿Está encendido? (una lectura de Propiedades; si falla, se sigue escribiendo como siempre). */
function rceSoloLectura() {
  try { return PropertiesService.getScriptProperties().getProperty(_SOLO_LECTURA_PROP) === '1'; }
  catch (e) { return false; }
}

/** Desde el editor, a la hora H del corte. */
function soloLecturaEncender() {
  PropertiesService.getScriptProperties().setProperty(_SOLO_LECTURA_PROP, '1');
  Logger.log('🔒 RCE en SOLO LECTURA desde ' + new Date() + '. El PC mira, el celular guarda en su cola. Para volver: soloLecturaApagar().');
}

/** Desde el editor: vuelve a escribir (corte abortado, o vuelta atrás a Apps Script). */
function soloLecturaApagar() {
  PropertiesService.getScriptProperties().deleteProperty(_SOLO_LECTURA_PROP);
  Logger.log('🔓 RCE escribe de nuevo desde ' + new Date() + '. Los celulares mandan su cola solos en el próximo intento.');
}

function soloLecturaEstado() {
  Logger.log(rceSoloLectura() ? '🔒 SOLO LECTURA encendido.' : '🔓 Normal: el RCE escribe.');
}

/** Acciones del PC que no escriben en la planilla clínica. Todo lo demás se frena. */
var _RCE_ACCIONES_LECTURA = {
  WHOAMI: true, COORD_ESTADO: true, COORD_ENTRAR: true, COORD_SALIR: true, COORD_FICHA: true,
  COORD_SUPERVISIONES: true, COORD_ANULADOS: true,
};
function _soloLecturaPermitePC(accion) {
  return /^GET_/.test(String(accion || '')) || _RCE_ACCIONES_LECTURA[accion] === true;
}

/** Acciones del celular que solo leen. */
var _MOV_ACCIONES_LECTURA = {
  login: true, entradaHuella: true, historias: true, inventario: true, examenes: true,
  pautaListar: true, auditoriaLeer: true,
};
function _soloLecturaPermiteMovil(accion) { return _MOV_ACCIONES_LECTURA[accion] === true; }

var _SOLO_LECTURA_MSG = '🔒 El RCE está en solo lectura por unos minutos (cambio de servidor). Puedes mirar todo, ' +
  'pero ahora no se guarda nada: anota lo que ibas a guardar y vuelve a intentarlo en un rato.';


// ════════════════════════════════════════════════════════════════════
// ── svc_stats.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_stats.gs — Estadísticas del período para el dashboard.
 * Agrega EVOLUCIONES + EVOLUCIONES_ARCHIVO + REINTUBACIONES + ARCHIVO_PACIENTES entre dos fechas
 * (inclusive) en una sola pasada por hoja y devuelve SOLO agregados
 * (conteos, promedios y tablas de frecuencia) — nunca filas crudas.
 */

/** Normaliza a 'yyyy-MM-dd' (Sheets puede devolver Date en columnas con formato fecha). */
function _statISO(v) {
  if (!v) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, leerConfig('TIMEZONE', 'America/Santiago'), 'yyyy-MM-dd');
  }
  return String(v).slice(0, 10);
}

/**
 * _ktmMotivo — la etiqueta del motivo por el que NO se hizo la KTM.
 * Una sola fórmula para `obtenerStats` y `datosPivot`: escrita dos veces se
 * desincroniza y la pestaña muestra dos verdades del mismo turno.
 * Devuelve '' cuando la KTM se realizó o no se declaró estado.
 *
 * 🪤 Comprueba el booleano por su cuenta en vez de llamar a `esVerdadero`:
 * `datosPivot` no dependía de ningún global de infraestructura (usa su propio
 * `esT`), y arrastrarle uno rompe su guardia sin que nada esté mal en el dato.
 */
function _ktmMotivo(e) {
  const vv = v => v === true || v === 'TRUE' || v === 'true';
  if (vv(e.KTM_SUSPENDIDA)) {
    return String(e.KTM_CONTRA_RAZON || '').trim()
        || String(e.KTM_CONTRA_CAT || '').trim()
        || 'Contraindicada';
  }
  if (vv(e.KTM_NO_REALIZADA)) {
    return String(e.KTM_NO_RAZON || '').trim() || 'Sin motivo registrado';
  }
  return '';
}

/**
 * Razones de «no realizada» cuyo detalle se desglosa en el subregistro: SOLO
 * «Otro» — la única que no dice nada por sí sola y la única que obliga a
 * escribir el porqué. Del resto no interesa el comentario (decisión de Manuel,
 * 28-ago-2026): «Indicación médica» se probó dentro y quedó fuera, porque la
 * razón ya explica el turno y su detalle no aporta a la estadística mensual.
 *
 * Hoy es la MISMA regla que `_KTM_RAZON_EXIGE_FUNDAMENTO` (dominio_validacion.gs)
 * y `KTM_RAZONES_CON_FUNDAMENTO` (index.html) — se pide el porqué exactamente
 * donde se va a leer. Está copiada y no importada porque **23 guardias cargan
 * este archivo SIN la validación** y una dependencia cruzada las rompería sin que
 * nada esté mal en el dato. La guardia verifica que las tres digan lo mismo.
 */
var _KTM_RAZON_SUBREGISTRO = ['Otro'];

/**
 * Razones de «PVE no realizada» cuyo detalle se desglosa en el subregistro:
 * SOLO «Otra», que es también la única que obliga a escribirlo. Espejo de
 * `_PVE_RAZON_EXIGE_MOTIVO` (dominio_validacion.gs) y `PVE_RAZONES_CON_MOTIVO`
 * (index.html) — se pide el porqué exactamente donde se va a leer. Copiada y no
 * importada por la misma razón que la de KTM: hay guardias que cargan este
 * archivo SIN la validación. La guardia verifica que las tres digan lo mismo.
 */
var _PVE_RAZON_SUBREGISTRO = ['Otra'];

/**
 * Etiqueta de los turnos en que no hubo PVE porque el paciente se extubó igual.
 * NO son un hueco de registro: el evento del turno es la extubación (con su
 * tipo), y por eso el formulario manda `PVE_SC_RAZON` vacío a propósito.
 * Mezclarlos con los que nadie explicó inflaría la barra de «sin motivo» con
 * turnos que sí están explicados.
 */
var _PVE_MOT_EXTUBADO = 'Extubación en el turno (sin PVE)';

/**
 * _pveMotivo — la etiqueta del motivo por el que NO se realizó la PVE.
 * Una sola fórmula para `obtenerStats` y `datosPivot`, por lo mismo que
 * `_ktmMotivo`: escrita dos veces se desincroniza y la pestaña muestra dos
 * verdades del mismo turno. Devuelve '' cuando la PVE se hizo, no corresponde
 * o no se declaró.
 * 🪤 `EXT_TIPO='sin_condiciones'` NO es una extubación (decisión clínica
 * jul-2026): significa justamente que ese turno no hubo PVE, así que esas filas
 * históricas siguen mostrando su razón, no la etiqueta de extubado.
 * 🪤 Comprueba el booleano por su cuenta en vez de llamar a `esVerdadero`:
 * `datosPivot` no depende de ningún global de infraestructura.
 */
function _pveMotivo(e) {
  if (String(e.PVE_VAL || '') !== 'no') return '';
  const vv = v => v === true || v === 'TRUE' || v === 'true';
  if (vv(e.EXT_OCURRIO) && String(e.EXT_TIPO || '') !== 'sin_condiciones') return _PVE_MOT_EXTUBADO;
  return String(e.PVE_SC_RAZON || '').trim() || 'Sin motivo registrado';
}

/**
 * _ktmFundNorm — clave para agrupar fundamentos escritos a mano.
 * Sin esto, «egreso» y «Egreso» salían como dos filas de 2 en vez de una de 4
 * (visto en producción el 28-ago-2026). Se ignoran mayúsculas, tildes y espacios
 * de más; la fila muestra después la variante MÁS ESCRITA, no esta clave.
 */
function _ktmFundNorm(t) {
  return String(t || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function obtenerStats(desde, hasta) {
  desde = _statISO(desde); hasta = _statISO(hasta);
  if (!desde || !hasta) return err('Faltan fechas desde/hasta.', ERR.VALIDACION);
  if (desde > hasta) { const t = desde; desde = hasta; hasta = t; }

  const tally = (obj, k) => { k = String(k || '').trim(); if (!k) return; obj[k] = (obj[k] || 0) + 1; };
  const r1 = x => Math.round(x * 10) / 10;

  // ── EVOLUCIONES + EVOLUCIONES_ARCHIVO ────────────────────────────────────
  // 🔴 Hasta el 28-ago-2026 esta vista leía SOLO la hoja viva, así que un
  // paciente que egresaba DESAPARECÍA de la estadística del mes en que se
  // atendió — mientras los egresos sí se contaban desde ARCHIVO_PACIENTES.
  // O sea: numerador y denominador de universos distintos. Para un corte
  // mensual (que es como se usa la pestaña) eso deja fuera a todos los que se
  // fueron. El REM, los indicadores y `datosPivot` ya leían las dos hojas;
  // esta era la única que no. Sube TODAS las cifras de la pestaña.
  const allEvos = repoLeerTodos('EVOLUCIONES').concat(repoLeerTodos('EVOLUCIONES_ARCHIVO'));
  const evos = allEvos.filter(e => {
    const f = _statISO(e.FECHA); return f && f >= desde && f <= hasta;
  });

  const pacientes = {};   // PATIENT_ID → { rem, vm }
  const vmDiasSet = {};   // 'pid|fecha' → true (días-paciente en VM)
  let dia = 0, noche = 0, ingresos = 0, turnosVM = 0;
  let intub = 0, ext = 0, extProg = 0, autoext = 0, pveSi = 0, pveSup = 0, pveFrus = 0, pveSupSinExt = 0;
  let decan = 0, recanul = 0, cambiosTOT = 0;
  let ktmR = 0, ktmC = 0, ktmN = 0, ktrSes = 0, imtSes = 0, ktmTiempo = 0, ktmTiempoN = 0;
  const ktmNiveles = {}, ktmMotivosNo = {}, procs = {}, catResp = {}, catMotor = {};
  // Subregistro de motivos: separados por estado (contraindicada ≠ no realizada
  // son dos decisiones clínicas distintas y estaban en una misma barra), más el
  // detalle de los «otros» con su fundamento textual. `ktmMotivosNo` se mantiene
  // tal cual — es el agregado de siempre y hay quien lo lee.
  const ktmMotivosContra = {}, ktmMotivosNoReal = {};
  const ktmOtros = {};   // 'grupo|motivo|fundamentoNormalizado' → fila del subregistro
  const _otro = (grupo, motivo, fundamento, mes) => {
    motivo = String(motivo || '').trim() || '(sin motivo)';
    fundamento = String(fundamento || '').trim();
    const k = grupo + '|' + motivo + '|' + _ktmFundNorm(fundamento);
    if (!ktmOtros[k]) ktmOtros[k] = { grupo: grupo, motivo: motivo, fundamento: fundamento, n: 0, meses: {}, _var: {} };
    const f = ktmOtros[k];
    f.n++;
    if (fundamento) f._var[fundamento] = (f._var[fundamento] || 0) + 1;
    if (mes) f.meses[mes] = (f.meses[mes] || 0) + 1;
  };
  // Los que quedaron SIN ninguna razón no son un motivo: son un hueco. Van a su
  // propia línea para no competir en la tabla con fundamentos de verdad — en
  // agosto eran 113 y se comían el resto (reporte de Manuel, 28-ago-2026).
  const ktmSinMotivo = { n: 0, noReal: 0, contra: 0, meses: {} };
  const _sinMotivo = (grupo, mes) => {
    ktmSinMotivo.n++;
    ktmSinMotivo[grupo === 'contra' ? 'contra' : 'noReal']++;
    if (mes) ktmSinMotivo.meses[mes] = (ktmSinMotivo.meses[mes] || 0) + 1;
  };

  // ── PVE no realizada: los mismos tres niveles que la KTM (28-ago-2026) ──
  // Hasta hoy la pestaña contaba las PVE que SÍ se hicieron y su éxito, y de las
  // que no se hicieron no decía absolutamente nada — ni cuántas ni por qué,
  // aunque la razón estaba guardada en la planilla desde jul-2026.
  //   `pveMotivosNo` = la barra (cuántos por cada razón del catálogo)
  //   `pveOtros`     = el desglose de «Otra», que sin su texto no dice nada
  //   `pveSinMotivo` = el hueco, aparte, para que no compita con los motivos
  let pveNo = 0;
  const pveMotivosNo = {};
  const pveOtros = {};   // 'motivo|detalleNormalizado' → fila del subregistro
  const _pveOtro = (motivo, detalle, mes) => {
    motivo = String(motivo || '').trim() || '(sin motivo)';
    detalle = String(detalle || '').trim();
    const k = motivo + '|' + _ktmFundNorm(detalle);
    if (!pveOtros[k]) pveOtros[k] = { motivo: motivo, detalle: detalle, n: 0, meses: {}, _var: {} };
    const f = pveOtros[k];
    f.n++;
    if (detalle) f._var[detalle] = (f._var[detalle] || 0) + 1;
    if (mes) f.meses[mes] = (f.meses[mes] || 0) + 1;
  };
  const pveSinMotivo = { n: 0, meses: {} };
  const _pveSinMotivo = mes => {
    pveSinMotivo.n++;
    if (mes) pveSinMotivo.meses[mes] = (pveSinMotivo.meses[mes] || 0) + 1;
  };
  // Puntaje SOCHIMI → nivel de complejidad (n variables: Baja=n, Media n+1..2n, Alta >2n)
  const catNivel = (p, n) => p <= n ? 'Baja' : (p <= n * 2 ? 'Media' : 'Alta');

  evos.forEach(e => {
    const pid = String(e.PATIENT_ID || e.COD_PACIENTE || 'sin-id');
    const f = _statISO(e.FECHA);
    if (!pacientes[pid]) pacientes[pid] = { rem: '', vm: false };
    if (e.PAC_DIAG_REM) pacientes[pid].rem = e.PAC_DIAG_REM;

    if (String(e.TURNO) === 'Noche') noche++; else dia++;
    if (esVerdadero(e.ES_INGRESO)) ingresos++;
    if (e.VENT_SOPORTE === 'VM') { turnosVM++; vmDiasSet[pid + '|' + f] = true; pacientes[pid].vm = true; }

    // Eventos únicos de vía aérea
    if (esVerdadero(e.INTUB_OCURRIO)) intub++;
    if (esVerdadero(e.EXT_OCURRIO)) {
      ext++;
      if (e.PVE_VAL === 'si') extProg++;
      if (String(e.EXT_TIPO || '').toLowerCase().indexOf('autoext') !== -1) autoext++;
    }
    if (e.PVE_VAL === 'si') pveSi++;
    // Tanda 2a: la superada sin extubar SÍ es una PVE superada (la prueba se
    // superó) y se muestra APARTE para que nadie la lea como extubación.
    if (e.PVE_RESULTADO === 'superada') { pveSup++; if (esVerdadero(e.PVE_SUP_SIN_EXT)) pveSupSinExt++; }
    if (e.PVE_RESULTADO === 'frustra') pveFrus++;
    if (e.PVE_VAL === 'no') {
      pveNo++;
      const pRaz = _pveMotivo(e);
      tally(pveMotivosNo, pRaz);
      if (pRaz === 'Sin motivo registrado') _pveSinMotivo(f.slice(0, 7));
      else if (_PVE_RAZON_SUBREGISTRO.indexOf(pRaz) !== -1) _pveOtro(pRaz, e.PVE_SC_DET, f.slice(0, 7));
    }
    if (esVerdadero(e.DECAN_OCURRIO)) decan++;
    if (esVerdadero(e.DECAN_RECANUL)) recanul++;
    if (esVerdadero(e.TOT_CAMBIO)) cambiosTOT++;

    // Terapia física
    if (esVerdadero(e.KTM_REALIZADA)) {
      ktmR++;
      tally(ktmNiveles, e.KTM_NIVEL_KTR ? 'Nivel ' + e.KTM_NIVEL_KTR : '');
      const t = parseFloat(e.KTM_TIEMPO_MIN); if (t > 0) { ktmTiempo += t; ktmTiempoN++; }
    } else if (esVerdadero(e.KTM_SUSPENDIDA)) {
      ktmC++;
      const cRaz = String(e.KTM_CONTRA_RAZON || '').trim();
      const cMan = String(e.KTM_CONTRA_MANUAL || '').trim();
      const cCat = String(e.KTM_CONTRA_CAT || '').trim();
      const cEtq = _ktmMotivo(e);
      tally(ktmMotivosNo, cEtq);
      tally(ktmMotivosContra, cEtq);
      // «Otros» de la contraindicación: la categoría 'Otra' —que salió del
      // catálogo el 28-ago-2026 pero sigue viva en las filas ya guardadas y en
      // la ruta automática de AET IIIC— y el caso en que se escribió una
      // descripción sin elegir ítem del protocolo.
      if (cEtq === 'Contraindicada') _sinMotivo('contra', f.slice(0, 7));
      else if (cCat === 'Otra' || (!cRaz && cMan)) _otro('contra', cEtq, cMan, f.slice(0, 7));
    } else if (esVerdadero(e.KTM_NO_REALIZADA)) {
      ktmN++;
      const nRaz = _ktmMotivo(e);
      tally(ktmMotivosNo, nRaz);
      tally(ktmMotivosNoReal, nRaz);
      if (nRaz === 'Sin motivo registrado') _sinMotivo('noReal', f.slice(0, 7));
      else if (_KTM_RAZON_SUBREGISTRO.indexOf(nRaz) !== -1) {
        _otro('noReal', nRaz, e.KTM_NO_COMENTARIO, f.slice(0, 7));
      }
    }
    const kt = parseInt(e.RESP_KTR_CANT); if (kt > 0) ktrSes += kt;
    if (esVerdadero(e.KTM_IMT)) imtSes++;
    if (e.PROC_JSON) { try { (JSON.parse(e.PROC_JSON) || []).forEach(p => tally(procs, p)); } catch (x) {} }
    // Nivel guardado con la configuración vigente ese turno; filas anteriores
    // a CAT_MATRICES (solo puntaje) se derivan con el n° de variables default.
    const nR = String(e.CAT_RESP_NIVEL || '').trim();
    const cr = parseInt(e.CAT_RESP_PJE) || 0;
    if (nR) tally(catResp, nR); else if (cr) tally(catResp, catNivel(cr, 5));
    const nM = String(e.CAT_MOTOR_NIVEL || '').trim();
    const cm = parseInt(e.CAT_MOTOR_PJE) || 0;
    if (nM) tally(catMotor, nM); else if (cm) tally(catMotor, catNivel(cm, 4));
  });

  // ── DAUCI ACTUAL: pacientes actualmente ingresados cuya MRC-SS más reciente
  //    indica debilidad. No depende del rango de fechas: es una foto del estado
  //    de hoy. Se filtra por los PATIENT_ID de las camas ocupadas y se toma su
  //    TURNO_KEY más alto, así que da igual que `allEvos` traiga también el
  //    archivo: un episodio archivado no está ocupando cama. ──
  const cDauci = parseFloat(leerConfig('CORTE_MRC_DAUCI', '48')) || 48;
  const cSev = parseFloat(leerConfig('CORTE_MRC_SEVERA', '36')) || 36;
  const activos = {}; // PATIENT_ID → true (camas ocupadas)
  repoLeerTodos('CAMAS_ESTADO').forEach(c => { if (esVerdadero(c.OCUPADA) && c.PATIENT_ID) activos[String(c.PATIENT_ID)] = true; });
  const mrcAct = {};  // PATIENT_ID ingresado → { val, key } (MRC-SS más reciente)
  allEvos.forEach(e => {
    const pid = String(e.PATIENT_ID || '');
    if (!activos[pid]) return;
    const m = parseFloat(e.EVAL_T_MRC);
    if (isNaN(m) || m <= 0) return;
    const kk = String(e.TURNO_KEY || (_statISO(e.FECHA) + '-' + e.TURNO));
    if (!mrcAct[pid] || kk > mrcAct[pid].key) mrcAct[pid] = { val: m, key: kk };
  });
  let mrcEval = 0, mrcDauci = 0, mrcSev = 0;
  Object.keys(mrcAct).forEach(pid => {
    mrcEval++;
    const val = mrcAct[pid].val;
    if (val < cDauci) mrcDauci++;
    if (val < cSev) mrcSev++;
  });
  const ingresadosN = Object.keys(activos).length;

  // Grupo REM: por paciente (último valor registrado), no por evolución
  const rem = {};
  Object.keys(pacientes).forEach(pid => tally(rem, pacientes[pid].rem || 'Sin grupo'));

  // ── REINTUBACIONES del rango (una fila por evento) ──
  let reintubs = 0;
  try {
    reintubs = repoLeerTodos('REINTUBACIONES').filter(r => {
      const f = _statISO(r.FECHA); return f && f >= desde && f <= hasta;
    }).length;
  } catch (x) {}

  // ── Egresos del rango (ARCHIVO_PACIENTES) ──
  const arch = repoLeerTodos('ARCHIVO_PACIENTES').filter(a => {
    const f = _statISO(a.FECHA_EGRESO); return f && f >= desde && f <= hasta;
  });
  const destinos = {}, motivosEgr = {}, mrcInterp = {}, fssInterp = {};
  let diasTot = 0, diasN = 0, dauci = 0;
  let mrcSum = 0, mrcN = 0, fssSum = 0, fssN = 0, cpaxSum = 0, cpaxN = 0;
  arch.forEach(a => {
    tally(destinos, a.DESTINO_EGRESO || 'Sin destino');
    tally(motivosEgr, a.MOTIVO_EGRESO || 'Sin motivo');
    const d = parseFloat(a.DIAS_TOTAL); if (d > 0) { diasTot += d; diasN++; }
    if (esVerdadero(a.DAUCI)) dauci++;
    if (a.MRC_INTERP) tally(mrcInterp, a.MRC_INTERP);
    if (a.FSS_INTERP) tally(fssInterp, a.FSS_INTERP);
    const m = parseFloat(a.MRC_SS_EGRESO); if (m > 0) { mrcSum += m; mrcN++; }
    const fs = parseFloat(a.FSS_EGRESO); if (fs > 0) { fssSum += fs; fssN++; }
    const cp = parseFloat(a.CPAX_EGRESO); if (cp > 0) { cpaxSum += cp; cpaxN++; }
  });

  return ok({
    desde: desde, hasta: hasta,
    evos: { total: evos.length, dia: dia, noche: noche },
    pacientes: {
      atendidos: Object.keys(pacientes).length, ingresos: ingresos, egresos: arch.length,
      ventilados: Object.keys(pacientes).filter(p => pacientes[p].vm).length,
    },
    vm: { turnosVM: turnosVM, diasPacienteVM: Object.keys(vmDiasSet).length },
    eventos: {
      intubaciones: intub, extubaciones: ext, extubProgramadas: extProg, autoextubaciones: autoext,
      reintubaciones: reintubs, tasaReintubPct: ext > 0 ? r1(reintubs / ext * 100) : 0,
      pveRealizadas: pveSi, pveSuperadas: pveSup, pveSupSinExt: pveSupSinExt, pveFrustras: pveFrus,
      pveExitoPct: (pveSup + pveFrus) > 0 ? r1(pveSup / (pveSup + pveFrus) * 100) : 0,
      decanulaciones: decan, recanulaciones: recanul, cambiosTOT: cambiosTOT,
    },
    // ── PVE no realizada, con su porqué (28-ago-2026) ──
    // Mismo trato que la KTM: la barra dice CUÁNTOS por cada razón; el
    // subregistro dice QUÉ se escribió en los «Otra», que es la única razón que
    // por sí sola no informa nada; y el hueco va aparte para no competir con
    // los motivos de verdad.
    pve: {
      noRealizadas: pveNo,
      motivosNo: pveMotivosNo,
      otros: Object.keys(pveOtros).map(function (k) {
        const f = pveOtros[k];
        // La etiqueta es la forma MÁS ESCRITA por el equipo, no la primera que
        // llegó ni la clave normalizada: es la que ellos reconocen.
        const vs = Object.keys(f._var);
        if (vs.length) f.detalle = vs.sort((x, y) => f._var[y] - f._var[x] || x.localeCompare(y))[0];
        f.variantes = vs.length > 1 ? vs.length : 0;   // >0 avisa que se unieron formas distintas
        delete f._var;
        return f;
      }).sort((a, b) => b.n - a.n),
      // Lo que se guardó sin describir el «Otra»: solo puede venir de antes de
      // la regla, porque hoy la pantalla y el servidor lo rechazan.
      sinDetalle: Object.keys(pveOtros).reduce((t, k) => t + (pveOtros[k].detalle ? 0 : pveOtros[k].n), 0),
      sinMotivo: pveSinMotivo,
    },
    ktm: {
      realizada: ktmR, contraindicada: ktmC, noRealizada: ktmN,
      realizadaPct: (ktmR + ktmC + ktmN) > 0 ? r1(ktmR / (ktmR + ktmC + ktmN) * 100) : 0,
      niveles: ktmNiveles, motivosNo: ktmMotivosNo,
      motivosContra: ktmMotivosContra, motivosNoReal: ktmMotivosNoReal,
      // Subregistro de «otros» ordenado por frecuencia, con su fundamento y el
      // desglose por mes. `sinFundamento` es lo que quedó registrado sin el
      // porqué — antes de la regla del 28-ago-2026 se podía guardar así.
      otros: Object.keys(ktmOtros).map(function (k) {
        const f = ktmOtros[k];
        // La etiqueta es la forma MÁS ESCRITA por el equipo, no la primera que
        // llegó ni la clave normalizada: es la que ellos reconocen.
        const vs = Object.keys(f._var);
        if (vs.length) f.fundamento = vs.sort((x, y) => f._var[y] - f._var[x] || x.localeCompare(y))[0];
        f.variantes = vs.length > 1 ? vs.length : 0;   // >0 avisa que se unieron formas distintas
        delete f._var;
        return f;
      }).sort((a, b) => b.n - a.n),
      sinFundamento: Object.keys(ktmOtros).reduce((t, k) => t + (ktmOtros[k].fundamento ? 0 : ktmOtros[k].n), 0),
      sinMotivo: ktmSinMotivo,
      tiempoPromMin: ktmTiempoN > 0 ? r1(ktmTiempo / ktmTiempoN) : 0,
      ktrSesiones: ktrSes, imtSesiones: imtSes,
    },
    procs: procs, rem: rem, catResp: catResp, catMotor: catMotor,
    dauciActual: {
      ingresados: ingresadosN, evaluados: mrcEval, dauci: mrcDauci, severa: mrcSev,
      dauciPct: mrcEval > 0 ? r1(mrcDauci / mrcEval * 100) : 0,
      corte: cDauci, corteSev: cSev,
    },
    egresos: {
      total: arch.length, destinos: destinos, motivos: motivosEgr,
      diasEstadiaProm: diasN > 0 ? r1(diasTot / diasN) : 0,
      dauci: dauci, dauciPct: arch.length > 0 ? r1(dauci / arch.length * 100) : 0,
      mrcProm: mrcN > 0 ? r1(mrcSum / mrcN) : 0, fssProm: fssN > 0 ? r1(fssSum / fssN) : 0,
      cpaxProm: cpaxN > 0 ? r1(cpaxSum / cpaxN) : 0,
      mrcInterp: mrcInterp, fssInterp: fssInterp,
    },
  });
}

/**
 * Datos crudos ANONIMIZADOS para la tabla dinámica (pestaña Estadísticas).
 * Una fila por turno registrado, SOLO campos de lista blanca — jamás nombre
 * ni RUT (regla dura del proyecto). Fechas normalizadas AAAA-MM-DD y tope de
 * filas para no colgar el navegador del hospital.
 */
function datosPivot(desde, hasta) {
  try {
    const d0 = String(desde || '').slice(0, 10), d1 = String(hasta || '').slice(0, 10);
    const LIM = 2500;
    const todas = repoLeerTodos('EVOLUCIONES').concat(repoLeerTodos('EVOLUCIONES_ARCHIVO'))
      .filter(e => { const f = _statISO(e.FECHA); return f && (!d0 || f >= d0) && (!d1 || f <= d1); })
      .sort((a, b) => String(a.TURNO_KEY).localeCompare(String(b.TURNO_KEY)));
    const esT = v => v === true || v === 'TRUE';
    const filas = todas.slice(0, LIM).map(e => {
      const f = _statISO(e.FECHA);
      let fase = ''; try { fase = (JSON.parse(e.FASE_JSON || '[]') || [])[0] || ''; } catch (err) { fase = ''; }
      return {
        FECHA: f, MES: f.slice(0, 7), TURNO: String(e.TURNO || ''), CAMA: String(e.ID_CAMA || ''),
        SEXO: String(e.PAC_SEXO || ''), EDAD: e.PAC_EDAD || '', DIAG_REM: String(e.PAC_DIAG_REM || ''),
        FASE: fase, VIA_AEREA: String(e.VENT_VIA_AEREA || ''), SOPORTE: String(e.VENT_SOPORTE || ''),
        MODO: String(e.VENT_MODO || ''), DIA_ESTADIA: e.DIA_ESTADIA || '',
        KTR: parseInt(e.RESP_KTR_CANT) || 0,
        KTM: esT(e.KTM_REALIZADA) ? 'Sí' : (esT(e.KTM_SUSPENDIDA) ? 'Suspendida' : 'No'),
        KTM_MOTIVO: _ktmMotivo(e),
        NIVEL_KTM: String(e.KTM_NIVEL_KTR || ''), IMT: esT(e.KTM_IMT) ? 'Sí' : 'No',
        EMS: esT(e.KTM_EMS) ? 'Sí' : 'No', IMS: e.EVAL_IMS !== '' && e.EVAL_IMS != null ? String(e.EVAL_IMS) : '',
        PVE: String(e.PVE_VAL || ''), PVE_RESULTADO: String(e.PVE_RESULTADO || ''),
        // El porqué viaja junto al «no», igual que KTM_MOTIVO junto a KTM: quien
        // exporta el pivot para analizar el weaning necesita las dos columnas.
        PVE_MOTIVO: _pveMotivo(e), PVE_DETALLE: String(e.PVE_SC_DET || ''),
        EXTUBACION: esT(e.EXT_OCURRIO) ? String(e.EXT_TIPO || 'sí') : '',
        CUFF: String(e.VENT_CUFF_EST || ''),
        FIO2: e.VENT_FIO2 || '', PEEP: e.VENT_PEEP || '', PAFI: e.VENT_PAFI || '',
        MRC: e.EVAL_T_MRC || '', CPAX: e.CPAX_TOTAL || '',
      };
    });
    return ok({ filas: filas, total: todas.length, truncado: todas.length > LIM });
  } catch (e) { return err('datosPivot: ' + e.message, ERR.INTERNO, e); }
}


// ════════════════════════════════════════════════════════════════════
// ── svc_timeline.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_timeline.gs — Hitos del episodio (TIMELINE) y cache en CAMAS_ESTADO.
 * Patrón: funciones _interno SIN lock (para llamar desde otros servicios que ya
 * tienen el lock) + públicas con lock.
 */

// ── Escritura de hitos ─────────────────────────────────────
function _agregarHitoInternoSinSync(hito) {
  let patId = hito.patientId || '';
  if (!patId && hito.idCama) {
    const c = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(hito.idCama));
    if (c && c.PATIENT_ID) patId = c.PATIENT_ID;
  }
  // Devuelve el ID_HITO (oct-2026): el egreso lo guarda en su instantánea
  // para que «deshacer egreso» borre exactamente ese hito y ningún otro.
  const idHito = uid('HITO');
  repoInsertar('TIMELINE', {
    ID_HITO:     idHito,
    ID_CAMA:     String(hito.idCama || ''),
    PATIENT_ID:  patId,
    FECHA:       hito.fecha || hoyISO(),
    TURNO:       hito.turno || 'Dia',
    TIPO:        hito.tipo  || 'general',
    TEXTO:       hito.texto || '',
    AUTOR:       hito.autor || '',
    AUTOR_EMAIL: hito.autorEmail || '',
    TIMESTAMP:   ahoraTS(),
    // 🗂️ Detalle estructurado del evento (rama episodio/turno): hora, tipo,
    // «queda con», motivo. Vacío en los hitos de siempre; lleno en los que
    // escribe el guardado del turno para cada evento de vía aérea.
    DATOS_JSON:  hito.datos ? (typeof hito.datos === 'string' ? hito.datos : JSON.stringify(hito.datos)) : '',
  });
  return idHito;
}

function _agregarHitoInterno(hito) {
  const idHito = _agregarHitoInternoSinSync(hito);
  _sincronizarTimelineCama(String(hito.idCama));
  return { accion: 'hito_agregado', idHito: idHito };
}

/**
 * Guarda en CAMAS_ESTADO.TIMELINE_JSON los últimos 30 hitos de la cama (cache).
 *
 * 🔴 DEL EPISODIO VIGENTE, no de la cama entera (20-ago-2026). Leía solo por
 * `ID_CAMA`, y `_limpiarCamaInterno` vacía el cache pero NO purga TIMELINE: los
 * hitos del ocupante anterior seguían ahí. Consecuencia doble, y la segunda es
 * la grave: el ingreso y el diagnóstico de OTRA persona aparecían en la tarjeta
 * del paciente actual, y al colarse en el tope de 30 **empujaban fuera hitos
 * verdaderos suyos**. Mostrar el dato ajeno y esconder el propio, a la vez.
 *
 * Si la cama no tiene paciente (censo sin ingreso formal, fila legacy) se cae al
 * comportamiento de siempre: filtrar por cama. Esconder los hitos de una cama
 * así sería el error simétrico.
 */
function _sincronizarTimelineCama(idCama) {
  try {
    const cama = repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', idCama);
    const pid = String((cama && cama.PATIENT_ID) || '');
    let hitos = repoLeerTodos('TIMELINE', 'ID_CAMA', idCama);
    if (pid) {
      // «distinto Y no vacío»: un hito sin paciente puede ser del episodio
      // actual (anexo viejo, cama reparada), así que se conserva.
      hitos = hitos.filter(function (h) {
        const hp = String(h.PATIENT_ID || '');
        return !hp || hp === pid;
      });
    }
    if (!hitos.length) return;
    hitos.sort((a, b) => String(b.TIMESTAMP).localeCompare(String(a.TIMESTAMP)));
    repoActualizar('CAMAS_ESTADO', 'ID_CAMA', idCama, { TIMELINE_JSON: JSON.stringify(hitos.slice(0, 30)) });
  } catch (e) { console.warn('_sincronizarTimelineCama:', e.message); }
}

// ── Público con lock ───────────────────────────────────────
function agregarHito(hito) {
  return conLock(() => {
    try { const r = _agregarHitoInterno(hito); SpreadsheetApp.flush(); return ok(r); }
    catch (e) { return err('agregarHito: ' + e.message, ERR.INTERNO, e); }
  });
}

function obtenerTimeline(idCama) {
  // 🔴 10-dic-2026 (revisión de Manuel, falla 5): sin cama, repoLeerTodos no filtra y devolvía la hoja ENTERA.
  if (!String(idCama == null ? '' : idCama).trim()) return err('Falta la cama.', ERR.VALIDACION);
  try {
    const hitos = repoLeerTodos('TIMELINE', 'ID_CAMA', idCama);
    hitos.sort((a, b) => String(b.TIMESTAMP).localeCompare(String(a.TIMESTAMP)));
    return ok(hitos);
  } catch (e) { return err('obtenerTimeline: ' + e.message, ERR.INTERNO, e); }
}

// ── Hitos automáticos desde procedimientos ─────────────────
const PROC_TO_HITO = {
  // 🪤 La clave DEBE ser el nombre que viaja en PROC_JSON, no el que se lee
  // bonito: hasta ago-2026 decía 'INGRESO UCI' y el formulario manda 'INGRESO'
  // (index, _autoProcs), así que NUNCA calzaba. El ingreso caía al respaldo
  // genérico de la v5.39 y salía como un procedimiento más — morado, junto a
  // los hitos verdes de ingreso que escriben ingresarPaciente y guardarEvolucion.
  // Ese era el «ingreso duplicado» que reportó Diego (14-ago-2026).
  'INGRESO':                { tipo: 'ingreso',      label: 'Ingreso a UCI' },
  'INTUBACIÓN':             { tipo: 'via_aerea',    label: 'Intubación orotraqueal' },
  'PVE':                    { tipo: 'via_aerea',    label: 'PVE (Prueba de Ventilación Espontánea)' },
  'EXTUBACIÓN C/PROTOCOLO': { tipo: 'via_aerea',    label: 'Extubación c/protocolo' },
  'EXTUBACIÓN S/PROTOCOLO': { tipo: 'via_aerea',    label: 'Extubación s/protocolo' },
  'AUTOEXTUBACIÓN':         { tipo: 'via_aerea',    label: 'Autoextubación' },
  'EXTUBACIÓN ACCIDENTAL':  { tipo: 'via_aerea',    label: 'Extubación accidental' },
  'REINTUBACIÓN':           { tipo: 'via_aerea',    label: 'Reintubación' },
  'DESVINCULACIÓN':         { tipo: 'via_aerea',    label: 'Desvinculación de VM' },
  'CAMBIO TOT':             { tipo: 'via_aerea',    label: 'Cambio de TOT' },
  'TQT':                    { tipo: 'via_aerea',    label: 'Traqueostomía' },
  'CAMBIO TQT':             { tipo: 'via_aerea',    label: 'Cambio de TQT' },
  'DECANULACIÓN':           { tipo: 'via_aerea',    label: 'Decanulación' },
  'RECANULACIÓN':           { tipo: 'via_aerea',    label: 'Recanulación' },
  'PRONO':                  { tipo: 'procedimiento', label: 'Decúbito prono' },
  'SUPINO':                 { tipo: 'procedimiento', label: 'Decúbito supino' },
  'IMAGENOLOGÍA':           { tipo: 'procedimiento', label: 'Imagenología' },
  'CULTIVO DE SECRECIONES': { tipo: 'procedimiento', label: 'Cultivo de secreciones' },
  'ECOGRAFÍA':              { tipo: 'procedimiento', label: 'Ecografía' },
  'TEST APNEA':             { tipo: 'procedimiento', label: 'Test de apnea' },
  'PABELLÓN':               { tipo: 'procedimiento', label: 'Traslado a pabellón' },
  'RCP':                    { tipo: 'general',       label: 'Reanimación cardiopulmonar (RCP)' },
  'FALLECE':                { tipo: 'egreso',        label: 'Fallece' },
  // Los cuatro de abajo también los manda `_autoProcs` y tampoco estaban: caían
  // al respaldo genérico y se leían como «procedimiento» sin nombre clínico
  // (14-ago-2026). La recanulación es el caso que importa —es vía aérea— y por
  // eso viaja arriba, junto a la decanulación.
  'ASISTENCIA EN PROCEDIMIENTO MÉDICO': { tipo: 'procedimiento', label: 'Asistencia en procedimiento médico' },
  'EDUCACIÓN A USUARIO/FAMILIA':        { tipo: 'kine',          label: 'Educación a usuario/familia' },
  'EVALUACIÓN INTERMEDIA':              { tipo: 'kine',          label: 'Evaluación kinésica intermedia' },
  'PCR COVID':                          { tipo: 'procedimiento', label: 'PCR COVID' },
  'Hito Motor 1':           { tipo: 'kine', label: 'Hito Motor 1 — Sedestación borde de cama' },
  'Hito Motor 2':           { tipo: 'kine', label: 'Hito Motor 2 — Bipedestación asistida' },
  'Hito Motor 3':           { tipo: 'kine', label: 'Hito Motor 3 — Marcha asistida' },
  'Hito Motor 4':           { tipo: 'kine', label: 'Hito Motor 4 — Marcha autónoma corta' },
  'Hito Motor 5':           { tipo: 'kine', label: 'Hito Motor 5 — Marcha autónoma extendida' },
  'IMT':                    { tipo: 'kine', label: 'IMT (entrenamiento muscular inspiratorio)' },
  'EMS':                    { tipo: 'kine', label: 'Electroestimulación muscular' },
};

// Tipos que el guardado de una evolución BORRA y vuelve a generar desde sus
// procedimientos. Todo lo que no esté aquí sobrevive a un re-guardado — y esa
// es la única protección que tienen los hitos escritos a mano: 'ingreso',
// 'egreso', 'cultivo', 'evento' y 'anexo' están fuera a propósito.
// 'nota' entra aquí (2-sep-2026) para que el hito 📌 de la nota del turno se
// REEMPLACE al re-guardar la evolución: si el colega corrige la nota, el
// historial muestra la corregida y no las dos.
const _TIPOS_HITO_AUTO = ['via_aerea', 'procedimiento', 'kine', 'general', 'nota'];

/**
 * Prefijo del texto con que se escribe el hito de un procedimiento ANEXADO
 * por el botón ➕ (`anexarEventoRapido`).
 *
 * Vive aquí, y no en svc_eventos.gs, porque lo usan los dos lados: el que
 * escribe el hito y el guardado de la evolución, que gracias a él reconoce el
 * hito rico y no le escribe encima la etiqueta pelada. Una sola definición,
 * que es la lección que este proyecto ya pagó tres veces.
 */
function _hitoAnexoPrefijo(nombreProc) { return '🔧 ' + String(nombreProc || ''); }

/**
 * Clave de hito de un procedimiento. Varios se guardan con un dato pegado
 * ('PRONO 19:00 HRS', 'RCP 3 CICLOS') y la búsqueda exacta los dejaba SIN
 * hito: la pronación con hora no aparecía en el historial y la que venía sin
 * hora sí — el hito terminaba en el turno equivocado (ago-2026).
 */
function _procClaveHito(proc) {
  var k = String(proc || '').trim().toUpperCase();
  k = k.replace(/\s+\d{1,2}:\d{2}\s*HRS?$/, '');   // PRONO 19:00 HRS
  k = k.replace(/\s+\d+\s+CICLOS?$/, '');          // RCP 3 CICLOS
  if (k === 'SUPINACIÓN' || k === 'SUPINACION') k = 'SUPINO';
  return k;
}

/**
 * Etiqueta legible para un procedimiento que NO está en PROC_TO_HITO.
 * Se conserva el texto tal como lo eligió el colega (es del catálogo o lo
 * escribió él), solo se arregla el uso de MAYÚSCULAS: la hoja lo guarda todo
 * en alta y en la línea de tiempo se lee mal.
 */
const _SIGLAS_UNIDAD = ('RCP TQT TOT VNI CNAF VM VMI VMNI PCR COVID NAVM HEPA HME SDRA ' +
  'EPOC UCI GSA PVE IMT EMS KTM KTR MRC FSS CPAX APK RHB DVA BNM SAS TEC HIC HSA ' +
  'EPA PAFI FILMARRAY ECMO VAFO NRC OAF BPAP CPAP TAC ECG PIM PEM FEM S5Q').split(' ');
function _procLabelGenerico(proc) {
  const t = String(proc || '').trim();
  if (!t) return '';
  // La hoja guarda los procedimientos EN ALTA y así se leen mal en la línea de
  // tiempo. Se baja dejando la inicial, pero SIN destrozar las siglas de la
  // unidad (RCP, COVID, NAVM…) ni lo que traiga números (TOT 8.0).
  if (t !== t.toUpperCase()) return t;
  return t.split(' ').map(w => {
    const limpio = w.replace(/[^A-ZÁÉÍÓÚÑ0-9]/g, '');
    if (/\d/.test(w) || _SIGLAS_UNIDAD.indexOf(limpio) !== -1) return w;
    return w.charAt(0) + w.slice(1).toLowerCase();
  }).join(' ');
}

/**
 * TODA la línea de tiempo de UN guardado, con una sola pasada por la hoja
 * (ago-2026, Ola 4): borra los hitos auto del turno, inserta los nuevos (los
 * de procedimientos + los extra, p.ej. el de ingreso) y devuelve el
 * TIMELINE_JSON de la cama ya coherente, para que el guardado lo escriba en
 * su ÚNICA escritura a CAMAS_ESTADO. Antes esto eran: bajar TIMELINE entera
 * para borrar, un viaje por hito insertado, y volver a bajar TIMELINE para
 * armar el cache — y si el re-guardado quitaba todos los procedimientos, el
 * cache NI SE TOCABA: la tarjeta de la cama seguía mostrando hitos borrados
 * (bug de datos, arreglado de paso porque el JSON ahora se devuelve SIEMPRE).
 *
 * REGLA de los hitos (ago-2026, reporte de Diego): TODO lo que entra a
 * PROCEDIMIENTOS aparece en la línea de tiempo. La lista PROC_TO_HITO manda
 * para los eventos con ícono y nombre clínico propio; lo demás entra con
 * etiqueta genérica en vez de desaparecer en silencio (la estadística cuenta
 * filas de PROCEDIMIENTOS y la línea de tiempo debe cuadrar con ella).
 *
 * @return {string} TIMELINE_JSON (últimos 30 hitos de la cama)
 */
// `datosPorProc` (rama episodio/turno): detalle estructurado por procedimiento
// de vía aérea —hora, tipo, «queda con»— que viaja a DATOS_JSON del hito que
// ese procedimiento genera. Opcional: sin él, los hitos nacen como siempre.
function _timelineDelGuardado(idCama, fecha, turno, procs, autor, autorEmail, patientId, hitosExtra, datosPorProc) {
  const id = String(idCama);
  // UNA lectura: sirve para decidir qué borrar Y para armar el cache después.
  const todos = repoLeerTodosConFila('TIMELINE');
  // 🔴 El borrado exige TAMBIÉN el episodio (20-ago-2026). Miraba solo
  // cama+fecha+turno, así que el re-guardado de un ocupante borraba los hitos
  // automáticos que otro paciente tuviera en esa misma cama y turno — el caso
  // real de una cama que rota sin archivar. Regla «distinto Y no vacío»: un
  // hito sin paciente se sigue tratando como propio, para no dejar basura
  // inmortal de las camas reparadas a mano.
  const _pidEp = String(patientId || '');
  const esDelTurnoAuto = function (h) {
    if (!(String(h.ID_CAMA) === id && String(h.FECHA) === String(fecha) &&
          h.TURNO === turno && _TIPOS_HITO_AUTO.indexOf(h.TIPO) !== -1)) return false;
    const hp = String(h.PATIENT_ID || '');
    return !_pidEp || !hp || hp === _pidEp;
  };
  repoEliminarFilas('TIMELINE', todos.filter(function (t) { return esDelTurnoAuto(t.obj); })
    .map(function (t) { return t.fila; }));

  // Lo que queda vivo tras el borrado. De aquí salen las DOS comprobaciones de
  // abajo, sin una sola lectura más: la hoja ya está en la mano.
  const sobreviven = todos.map(function (t) { return t.obj; })
    .filter(function (h) { return !esDelTurnoAuto(h); });

  // ── (a) El ingreso se anota UNA vez ────────────────────────────────────
  // Tres sitios lo escriben —`ingresarPaciente`, el bloque de ingreso de
  // `guardarEvolucion` y el procedimiento 'INGRESO'— y ninguno sabía de los
  // otros (Diego, 14-ago-2026: «una de color verde y otro morado»). El tipo
  // 'ingreso' NO está en `_TIPOS_HITO_AUTO`, a propósito: un re-guardado no
  // debe borrar el ingreso. Por eso el que sobra no se limpia después — se
  // evita antes de escribirlo.
  //
  // 🔴 El alcance es lo delicado: TIMELINE **no se limpia al dar el alta**
  // (va con el cierre anual), así que mirar solo la CAMA encontraría el
  // ingreso del ocupante ANTERIOR y le escondería el suyo al paciente nuevo
  // — la trampa de la pronación heredada, otra vez. Con `patientId` se
  // compara el episodio; sin él se cae a la misma cama Y la misma fecha, que
  // cubre el caso reportado (los tres autores disparan el mismo día) sin
  // poder tapar jamás un ingreso verdadero de otro episodio.
  const pid = String(patientId || '');
  const hayIngreso = sobreviven.some(function (h) {
    if (String(h.TIPO) !== 'ingreso') return false;
    if (pid) return String(h.PATIENT_ID || '') === pid;
    return String(h.ID_CAMA) === id && String(h.FECHA) === String(fecha);
  });

  // ── (b) El evento rápido conserva su hito rico ─────────────────────────
  // `anexarEventoRapido` escribe «🔧 EEG 14:00 — control post crisis (anexo)
  // · Klgo. …» Y suma el procedimiento a PROC_JSON. Hasta ago-2026 ese hito
  // nacía con TIPO 'procedimiento' —que SÍ está en `_TIPOS_HITO_AUTO`—, así
  // que el siguiente guardado del turno lo borraba y lo regeneraba como
  // «Eeg»: se perdían hora, detalle, la marca (anexo) y la firma, sin que
  // nada fallara. Ahora nace con TIPO 'anexo' (fuera de la lista, igual que
  // 'cultivo', que por eso nunca se degradó) y aquí se descuenta su
  // procedimiento para no escribirle encima una segunda etiqueta pelada.
  const anexosVivos = {};
  sobreviven.forEach(function (h) {
    if (String(h.TIPO) !== 'anexo') return;
    if (String(h.ID_CAMA) !== id || String(h.FECHA) !== String(fecha) || h.TURNO !== turno) return;
    // Se cuentan, no se marcan: dos anexos del mismo procedimiento en el
    // mismo turno descuentan dos procedimientos, no uno.
    const t = String(h.TEXTO || '');
    anexosVivos[t] = (anexosVivos[t] || 0) + 1;
  });
  const descontarAnexo = function (proc) {
    const pref = _hitoAnexoPrefijo(proc);
    const clave = Object.keys(anexosVivos).find(function (t) {
      return anexosVivos[t] > 0 && t.indexOf(pref) === 0;
    });
    if (!clave) return false;
    anexosVivos[clave]--;
    return true;
  };

  const nuevos = [];
  const agregar = function (hito) {
    nuevos.push({
      ID_HITO: uid('HITO'), ID_CAMA: id, PATIENT_ID: hito.patientId || patientId || '',
      FECHA: hito.fecha || fecha, TURNO: hito.turno || turno, TIPO: hito.tipo || 'general',
      TEXTO: hito.texto || '', AUTOR: hito.autor || autor || '',
      AUTOR_EMAIL: hito.autorEmail || autorEmail || '', TIMESTAMP: ahoraTS(),
      // 🗂️ Detalle estructurado del evento (rama episodio/turno).
      DATOS_JSON: hito.datos ? (typeof hito.datos === 'string' ? hito.datos : JSON.stringify(hito.datos)) : '',
    });
  };
  let ingresoPuesto = hayIngreso;
  const agregarUnico = function (hito) {
    if (String(hito.tipo) === 'ingreso') {
      if (ingresoPuesto) return;
      ingresoPuesto = true;
    }
    agregar(hito);
  };
  (hitosExtra || []).forEach(agregarUnico);
  (Array.isArray(procs) ? procs : []).forEach(function (proc) {
    if (descontarAnexo(proc)) return;   // ya tiene su hito, con hora y detalle
    const map = PROC_TO_HITO[_procClaveHito(proc)] ||
                { tipo: 'procedimiento', label: _procLabelGenerico(proc), generico: true };
    if (!map.label) return;   // procedimiento vacío: nada que anotar
    const _d = datosPorProc && datosPorProc[_procClaveHito(proc)];
    agregarUnico({ tipo: map.tipo, texto: map.label, datos: _d || null });
  });
  repoInsertarVarios('TIMELINE', nuevos);

  // El cache de la cama, desde lo que ya está en la mano: los hitos que
  // sobrevivieron + los recién insertados. Mismo orden y corte que
  // _sincronizarTimelineCama (por TIMESTAMP descendente, últimos 30).
  // 🔴 …y del EPISODIO: si no, los hitos del ocupante anterior entran al cache
  // de la tarjeta y, al ordenarse por TIMESTAMP, empujan fuera del tope de 30
  // hitos verdaderos del paciente actual.
  const cama = todos.filter(function (t) {
      if (String(t.obj.ID_CAMA) !== id || esDelTurnoAuto(t.obj)) return false;
      const hp = String(t.obj.PATIENT_ID || '');
      return !_pidEp || !hp || hp === _pidEp;
    })
    .map(function (t) { return t.obj; })
    .concat(nuevos);
  cama.sort(function (a, b) { return String(b.TIMESTAMP).localeCompare(String(a.TIMESTAMP)); });
  return JSON.stringify(cama.slice(0, 30));
}


// ════════════════════════════════════════════════════════════════════
// ── svc_turnos.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * svc_turnos.gs — Tablero de asignación de turno (v1: "🎨 Asignar turno").
 *
 * Guarda qué kinesiólogos están de turno y qué camas pinta cada uno, por
 * clave de turno ('yyyy-MM-dd-Dia' | 'yyyy-MM-dd-Noche'). Es un dato
 * operativo compartido y efímero → se persiste en ScriptProperties (no
 * requiere hoja ni cambio de esquema). Se conserva un máximo de claves
 * recientes para no crecer sin límite.
 */

var _ASIG_PREFIX = 'ASIG_TURNO_';
var _ASIG_MAX_KEYS = 30; // ~2 semanas de turnos

function _asigKeyValida(key) {
  return /^\d{4}-\d{2}-\d{2}-(Dia|Noche)$/.test(String(key || ''));
}

/** @return {{ok:boolean, data:{team:string[], assign:Object}}} */
function obtenerAsignacionTurno(key) {
  try {
    if (!_asigKeyValida(key)) return err('Clave de turno inválida: ' + key, ERR.VALIDACION);
    const raw = PropertiesService.getScriptProperties().getProperty(_ASIG_PREFIX + key);
    if (!raw) return ok({ team: [], assign: {} });
    let data;
    try { data = JSON.parse(raw); } catch (e) { data = { team: [], assign: {} }; }
    return ok({ team: data.team || [], assign: data.assign || {} });
  } catch (e) { return err('obtenerAsignacionTurno: ' + e.message, ERR.INTERNO, e); }
}

/** datos: { key, data: JSON string {team, assign} } */
function guardarAsignacionTurno(datos) {
  // v5.99 (auditoría C2): dos personas repartiendo camas a la vez se pisaban
  // la propiedad entera (lectura-modificación-escritura sin candado).
  return conLock(function () { return _guardarAsignacionTurnoInterno(datos); });
}
function _guardarAsignacionTurnoInterno(datos) {
  try {
    const key = String((datos && datos.key) || '');
    if (!_asigKeyValida(key)) return err('Clave de turno inválida: ' + key, ERR.VALIDACION);
    let data;
    try { data = JSON.parse(String(datos.data || '{}')); } catch (e) {
      return err('Payload de asignación no es JSON válido', ERR.VALIDACION);
    }
    const limpio = JSON.stringify({
      team: Array.isArray(data.team) ? data.team.slice(0, 6).map(String) : [],
      assign: (data.assign && typeof data.assign === 'object') ? data.assign : {},
    });
    const props = PropertiesService.getScriptProperties();
    props.setProperty(_ASIG_PREFIX + key, limpio);
    _asigPodarViejas(props);
    return ok({ accion: 'asignacion_guardada', key: key });
  } catch (e) { return err('guardarAsignacionTurno: ' + e.message, ERR.INTERNO, e); }
}

/** Borra las claves de asignación más antiguas cuando superan el máximo. */
function _asigPodarViejas(props) {
  const keys = props.getKeys().filter(function (k) { return k.indexOf(_ASIG_PREFIX) === 0; });
  if (keys.length <= _ASIG_MAX_KEYS) return;
  keys.sort(); // orden lexicográfico = cronológico (yyyy-MM-dd)
  keys.slice(0, keys.length - _ASIG_MAX_KEYS).forEach(function (k) { props.deleteProperty(k); });
}

/* ── Sugerencias del equipo (ago-2026, centro de ayuda de la mascota) ──
   Cada colega deja su idea con su firma; la coordinación las revisa en
   Estadísticas y les pone estado. El colega ve las SUYAS con su estado
   (sabe que no cayeron al vacío); el listado completo es de coordinación. */

function guardarSugerencia(datos, ctx) {
  try {
    const texto = String((datos && datos.texto) || '').trim().slice(0, 1000);
    const firma = String((datos && datos.firma) || '').trim();
    if (!texto) return err('Escribe la sugerencia antes de enviar.', ERR.VALIDACION);
    if (!firma) return err('Falta la firma de quien sugiere.', ERR.VALIDACION);
    const fila = {
      ID: 'SUG_' + Date.now(),
      TIMESTAMP: ahoraTS(),
      FIRMA: firma,
      AUTOR_EMAIL: (ctx && ctx.email) || '',
      TEXTO: texto,
      ESTADO: 'nueva',
      NOTA_COORD: '',
    };
    repoInsertar('SUGERENCIAS', fila);
    return ok({ id: fila.ID, entidad: 'SUGERENCIAS', accion: 'sugerencia' });
  } catch (e) { return err('guardarSugerencia: ' + e.message, ERR.INTERNO, e); }
}

function obtenerSugerencias() {
  try {
    const rows = repoLeerTodos('SUGERENCIAS').map(function (s) {
      return { id: s.ID, ts: s.TIMESTAMP, firma: s.FIRMA, texto: s.TEXTO,
               estado: s.ESTADO || 'nueva', nota: s.NOTA_COORD || '' };
    });
    rows.reverse();   // las más nuevas primero
    return ok(rows);
  } catch (e) { return err('obtenerSugerencias: ' + e.message, ERR.INTERNO, e); }
}

const _SUG_ESTADOS = ['nueva', 'considerada', 'aplicada', 'descartada'];
function setSugerenciaEstado(datos) {
  try {
    const id = String((datos && datos.id) || '');
    const estado = String((datos && datos.estado) || '');
    if (_SUG_ESTADOS.indexOf(estado) === -1) return err('Estado desconocido: ' + estado, ERR.VALIDACION);
    const cambios = { ESTADO: estado };
    if (datos && datos.nota !== undefined) cambios.NOTA_COORD = String(datos.nota).slice(0, 500);
    if (!repoActualizar('SUGERENCIAS', 'ID', id, cambios)) return err('Sugerencia no encontrada.', ERR.VALIDACION);
    return ok({ id: id, estado: estado, entidad: 'SUGERENCIAS', accion: 'estado sugerencia' });
  } catch (e) { return err('setSugerenciaEstado: ' + e.message, ERR.INTERNO, e); }
}
