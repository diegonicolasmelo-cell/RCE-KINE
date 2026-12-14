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
