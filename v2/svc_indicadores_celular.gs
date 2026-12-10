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
