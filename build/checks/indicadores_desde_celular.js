// indicadores_desde_celular.js — Extubaciones, PVE, reintubación y fracaso desde el celular, en paralelo
// (PRD_REM_DESDE_EL_CELULAR, etapa 3; Diego, 10-dic-2026).
//
// LO QUE FIJA, con un mes inventado (diciembre 2026):
//   · cada indicador del celular: extubación programada (evento EXTUBACION), fuera de protocolo (`sinPve`),
//     fracaso = primera reintubación dentro de 48 h con la hora exacta (precoz < 24 h / tardío 24-48 h),
//     autoextubación (+ accidental), PVE, TQT, reintubaciones, paciente-días y días-VM desde los controles;
//   · lo anulado y lo de una cama sin ficha no cuentan;
//   · el interruptor: PARALELO deja las tarjetas en la evolución; CELULAR las cambia solo si el rango entero
//     cae desde FUENTE_REM_DESDE; un rango anterior sale solo de la evolución;
//   · la lista de diferencias por paciente y día, sin RUT.
// Uso: node build/checks/indicadores_desde_celular.js
const fs = require('fs');
const path = require('path');
const v2 = path.join(__dirname, '..', '..', 'v2');
const fails = [];
const eq = (l, g, w) => { const okk = String(g) === String(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g) + (okk ? '' : ' (esperado ' + JSON.stringify(w) + ')')); if (!okk) fails.push(l); };
const si = (l, c) => eq(l, !!c, true);

const DB = {};
const CFG = {};
global.repoLeerTodos = h => (DB[h] || []).map(o => Object.assign({}, o));
global.repoLeerColumnas = (h, campos) => (DB[h] || []).map(o => { const r = {}; campos.forEach(c => { r[c] = o[c] === undefined ? '' : o[c]; }); return r; });
global.esVerdadero = v => v === true || v === 'TRUE' || v === 'true';
global.leerConfig = (k, d) => (k in CFG ? CFG[k] : d);
global.ok = d => ({ ok: true, data: d });
global.err = (m, c) => ({ ok: false, error: m, codigo: c });
global.ERR = { VALIDACION: 'VALIDACION', INTERNO: 'INTERNO' };
global._rutNormal = rut => String(rut || '').replace(/[^0-9kK]/g, '');
eval(['svc_stats.gs', 'svc_indicadores.gs', 'svc_indicadores_celular.gs'].map(f => fs.readFileSync(path.join(v2, f), 'utf8')).join('\n;\n'));

DB.CAMAS_ESTADO = [{ ID_CAMA: '3', PATIENT_ID: 'pA', NOMBRE: 'Ana Prueba', RUT: '11.111.111-1', OCUPADA: true }];
DB.ARCHIVO_PACIENTES = [{ PATIENT_ID: 'pB', ID_CAMA: '5', NOMBRE: 'Beto Prueba', RUT: '22.222.222-2', FECHA_EGRESO: '2026-12-20', MOTIVO_EGRESO: 'Alta' }];
let n = 0;
const ev = (pid, cama, ts, cod, datos, extra) => Object.assign({ ID_EVENTO: 'e' + (++n), ID_CAMA: cama, PATIENT_ID: pid,
  FECHA: ts.slice(0, 10), TURNO: 'Dia', TURNO_KEY: ts.slice(0, 10) + '-Dia', HORA: ts, CODIGO: cod, ESTADO: 'vigente',
  DATOS_JSON: JSON.stringify(datos || {}) }, extra || {});
const ctl = (pid, ts, sop) => ({ ID_CONTROL: 'c' + (++n), PATIENT_ID: pid, ID_CAMA: '3', FECHA: ts.slice(0, 10), HORA_TOMA: ts,
  ESTADO: 'vigente', DATOS_JSON: JSON.stringify({ VENT_SOPORTE: sop }) });
DB.KAPTUS_EVENTOS = [
  ev('pA', '3', '2026-12-03 10:00', 'PVE', { duracionMin: 30 }),
  ev('pA', '3', '2026-12-03 11:00', 'EXTUBACION', {}),
  ev('pA', '3', '2026-12-03 21:00', 'REINTUBACION', {}),                          // 10 h ⇒ precoz
  ev('pB', '5', '2026-12-05 09:00', 'EXTUBACION', { sinPve: 'DECISION_MEDICA' }), // fuera de protocolo
  ev('pB', '5', '2026-12-06 15:00', 'REINTUBACION', {}),                          // 30 h ⇒ tardío
  ev('pB', '5', '2026-12-08 09:00', 'EXTUBACION', {}),
  ev('pB', '5', '2026-12-10 12:00', 'REINTUBACION', {}),                          // 51 h ⇒ no es fracaso
  ev('pA', '3', '2026-12-12 04:00', 'AUTOEXTUBACION', {}),
  ev('pA', '3', '2026-12-13 04:00', 'EXTUBACION_ACCIDENTAL', {}),
  ev('pA', '3', '2026-12-14 10:00', 'TQT', {}),
  ev('pA', '3', '2026-12-15 10:00', 'PVE', {}, { ESTADO: 'anulado' }),            // anulado
  ev('pZ', '13', '2026-12-15 10:00', 'EXTUBACION', {}),                           // cama de prueba, sin ficha
];
DB.KAPTUS_CONTROLES = [ctl('pA', '2026-12-03 08:00', 'VM'), ctl('pA', '2026-12-04 08:00', 'O2'), ctl('pB', '2026-12-05 08:00', 'VM')];
DB.EVOLUCIONES = [
  { PATIENT_ID: 'pA', FECHA: '2026-12-03', TURNO_KEY: '2026-12-03-Dia', VENT_SOPORTE: 'VM', EXT_OCURRIO: true, EXT_TIPO: 'protocolo', EXT_HORA: '11:00', PVE_VAL: 'si' },
];
DB.EVOLUCIONES_ARCHIVO = [];
DB.REINTUBACIONES = [{ PATIENT_ID: 'pA', FECHA: '2026-12-03', HORA_REINTUBACION: '21:00' }];
DB.INDICADORES_HISTORICO = [];

const r = calcularIndicadores('2026-12-01', '2026-12-31');
si('responde ok', r.ok);
const d = r.data || {}, c = (d.paralelo || {}).celular || {};
eq('fuente por defecto', d.fuente, 'PARALELO');
eq('celular · extubaciones programadas (sin la de la cama de prueba)', c.extubaciones, 3);
eq('celular · fuera de protocolo', c.fueraProtocolo, 1);
eq('celular · fracaso ≤ 48 h', c.fracaso, 2);
eq('celular · precoz / tardío', c.fracasoPrecoz + '/' + c.fracasoTardio, '1/1');
eq('celular · fracaso %', c.fracasoPct, 66.7);
eq('★ celular · fracaso ≤ 24 h y ≤ 48 h, los dos (Diego, 10-dic)', [c.fracaso24, c.fracaso24Pct, c.fracaso48, c.fracaso48Pct], [1, 33.3, 2, 66.7]);
eq('★ evolución · también los dos', [d.fracaso24, d.fracaso48], [d.fracasoPrecoz, d.fracaso]);
eq('celular · autoextubaciones (+ accidental)', c.autoextubaciones, 2);
eq('celular · reintubaciones', c.reintubaciones, 3);
eq('celular · PVE (sin la anulada)', c.pve, 1);
eq('celular · TQT', c.tqt, 1);
eq('celular · paciente-días / días-VM', c.pacienteDias + '/' + c.diasVM, '3/2');
eq('evolución · extubaciones', d.paralelo.evolucion.extubaciones, 1);
eq('PARALELO: las tarjetas siguen en la evolución', d.extubaciones, 1);
si('aviso de registros sin ficha', (d.paralelo.avisos || []).some(a => /sin ficha/.test(a)));
const dx = ((d.paralelo.diferencias || {}).extubaciones || {}).filas || [];
eq('diferencias de extubación: 05-dic y 08-dic de Beto', dx.map(f => f.fecha + ':' + f.evolucion + '/' + f.celular).join(','), '2026-12-05:0/1,2026-12-08:0/1');
eq('…con nombre', (dx[0] || {}).nombre, 'Beto Prueba');
si('ningún RUT en el paralelo', !/\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]/.test(JSON.stringify(d.paralelo)));

CFG.FUENTE_REM = 'CELULAR';
const r2 = calcularIndicadores('2026-12-01', '2026-12-31').data || {};
eq('CELULAR: las tarjetas salen del celular', r2.extubaciones + '/' + r2.fracaso, '3/2');
const r3 = calcularIndicadores('2026-11-01', '2026-12-31').data || {};
eq('CELULAR con un rango que empieza antes: queda en paralelo', r3.fuente, 'PARALELO');
const r4 = calcularIndicadores('2026-11-01', '2026-11-30').data || {};
eq('rango anterior a diciembre: solo la evolución', r4.fuente + '/' + r4.paralelo, 'EVOLUCION/null');

const ui = fs.readFileSync(path.join(v2, 'index.html'), 'utf8');
si('el tablero muestra el paralelo', /function indParalelo\(/.test(ui) && /h\+=indParalelo\(d\);/.test(ui));

if (fails.length) { console.log('\n❌ ' + fails.length + ' fallo(s)'); process.exit(1); }
console.log('\n✅ Indicadores desde el celular: todo cuadra');
