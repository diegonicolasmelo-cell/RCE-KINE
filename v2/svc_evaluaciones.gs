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
