// rem_desde_celular.js — El REM contado desde el celular, en paralelo (PRD_REM_DESDE_EL_CELULAR, etapa 2).
//
// Diego (10-dic-2026): «todos ocupan el celular»; desde el cambio cuenta SOLO el celular, y diciembre
// corre EN PARALELO (dos columnas y la lista de diferencias). Reglas: 1 control = 1 KTR · KTM = terapia
// física realizada · EMS/IMT/educación = turnos con ese evento · PTO = primera terapia física nivel ≥ 4 ·
// evaluación intermedia = solo escalas formales, sin el día del ingreso · 601171 = intubación +
// reintubación + inicio de VNI + cambio de cánula · desvinculación no cuenta · lo anulado no cuenta.
//
// LO QUE FIJA: cada casilla del celular con un mes inventado; el interruptor FUENTE_REM (PARALELO deja
// lo oficial en la evolución; CELULAR lo cambia; un mes anterior a FUENTE_REM_DESDE sale siempre de la
// evolución); la lista de diferencias; sin RUT; y que GENERAR_REM exige la clave de Coordinación.
//
// Uso: node build/checks/rem_desde_celular.js
const fs = require('fs');
const path = require('path');
const v2 = path.join(__dirname, '..', '..', 'v2');
const fails = [];
const eq = (l, g, w) => { const okk = String(g) === String(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g) + (okk ? '' : ' (esperado ' + JSON.stringify(w) + ')')); if (!okk) fails.push(l); };
const si = (l, c) => eq(l, !!c, true);

const DB = { EVOLUCIONES: [], EVOLUCIONES_ARCHIVO: [], ARCHIVO_PACIENTES: [], CAMAS_ESTADO: [], REINTUBACIONES: [],
  ESTADISTICAS_REM: [], KAPTUS_CONTROLES: [], KAPTUS_EVENTOS: [], EVALUACIONES: [] };
const CFG = {};
global.leerConfig = (k, d) => (k in CFG ? CFG[k] : d);
global.repoLeerTodos = (h, k, v) => (DB[h] || []).filter(r => k === undefined || String(r[k]) === String(v)).map(r => Object.assign({}, r));
global.repoUpsert = (h, c, id, o) => { (DB[h] = DB[h] || []).push(o); return 'crear'; };
global.esVerdadero = v => v === true || v === 'TRUE' || v === 'true';
global.ahoraTS = () => '2026-12-31 10:00';
global._statISO = v => String(v || '').slice(0, 10);
global.ok = d => ({ ok: true, data: d });
global.err = (m, c) => ({ ok: false, error: m, codigo: c });
global.ERR = { VALIDACION: 'V', INTERNO: 'I' };
global.Logger = { log: () => {} };
const rangoFalso = new Proxy({}, { get: () => () => rangoFalso });
const hojaFalsa = new Proxy({}, { get: (t, k) => k === 'getRange' ? () => rangoFalso : k === 'getMaxRows' ? () => 300 : k === 'getMaxColumns' ? () => 40 : () => hojaFalsa });
const constantes = new Proxy({}, { get: (t, k) => String(k) });
global.SpreadsheetApp = new Proxy({ getActiveSpreadsheet: () => ({ getSheetByName: () => hojaFalsa, insertSheet: () => hojaFalsa }) },
  { get: (t, k) => (k in t ? t[k] : constantes) });
eval(['svc_rem_plantilla.gs', 'svc_rem.gs'].map(f => fs.readFileSync(path.join(v2, f), 'utf8')).join('\n;\n'));

/* ── El mes inventado: diciembre 2026 ── */
DB.CAMAS_ESTADO = [{ ID_CAMA: '3', PATIENT_ID: 'pA', NOMBRE: 'Ana Prueba', RUT: '11.111.111-1', EDAD: 60, SEXO: 'F', FECHA_INGRESO: '2026-12-02' }];
DB.ARCHIVO_PACIENTES = [{ PATIENT_ID: 'pB', ID_CAMA: '5', NOMBRE: 'Beto Prueba', EDAD: 70, SEXO: 'M',
  FECHA_INGRESO: '2026-11-20', FECHA_EGRESO: '2026-12-10', MOTIVO_EGRESO: 'Alta a sala' }];
let n = 0;
const ctl = (pid, cama, ts, soporte, extra) => Object.assign({ ID_CONTROL: 'c' + (++n), ID_CAMA: cama, PATIENT_ID: pid,
  FECHA: ts.slice(0, 10), TURNO: 'Dia', TURNO_KEY: ts.slice(0, 10) + '-Dia', HORA_TOMA: ts, ESTADO: 'vigente',
  DATOS_JSON: JSON.stringify({ VENT_SOPORTE: soporte }) }, extra || {});
const ev = (pid, cama, ts, cod, datos, extra) => Object.assign({ ID_EVENTO: 'e' + (++n), ID_CAMA: cama, PATIENT_ID: pid,
  FECHA: ts.slice(0, 10), TURNO: 'Dia', TURNO_KEY: ts.slice(0, 10) + '-Dia', HORA: ts, CODIGO: cod, ESTADO: 'vigente',
  DATOS_JSON: JSON.stringify(datos || {}) }, extra || {});
DB.KAPTUS_CONTROLES = [
  ctl('pA', '3', '2026-12-03 09:00', 'O2'), ctl('pA', '3', '2026-12-03 12:00', 'VNI'), ctl('pA', '3', '2026-12-03 15:00', 'VNI'),
  ctl('pA', '3', '2026-12-03 16:00', 'VNI', { ESTADO: 'anulado' }),                 // anulado: no cuenta
  ctl('pB', '5', '2026-12-04 10:00', 'VM'), ctl('pB', '5', '2026-12-04 14:00', 'VM'),   // S/T con TQT = VM: no es VNI
  ctl('pZ', '13', '2026-12-04 10:00', 'VNI'),                                         // cama de prueba, sin ficha
];
DB.KAPTUS_EVENTOS = [
  ev('pA', '3', '2026-12-03 10:00', 'KTM', { realizada: true, nivel: 2 }),
  ev('pA', '3', '2026-12-05 10:00', 'KTM', { realizada: true, nivel: 4, ems: true }),
  ev('pA', '3', '2026-12-06 10:00', 'KTM', { realizada: false, razon: 'inestable' }),   // no realizada
  ev('pB', '5', '2026-11-25 10:00', 'KTM', { realizada: true, nivel: 5 }),             // PTO de noviembre
  ev('pB', '5', '2026-12-06 10:00', 'KTM', { realizada: true, nivel: 4 }),             // ⇒ no es su primera
  ev('pA', '3', '2026-12-03 11:00', 'IMT', {}), ev('pA', '3', '2026-12-03 13:00', 'IMT', {}),   // mismo turno: 1
  ev('pA', '3', '2026-12-04 11:00', 'EDUCACION', {}),
  ev('pA', '3', '2026-12-02 18:00', 'EVALUACION', { escala: 'MRC_SS', total: 40 }),  // día del ingreso
  ev('pA', '3', '2026-12-04 10:00', 'EVALUACION', { escala: 'CPAX', total: 20 }),
  ev('pA', '3', '2026-12-05 10:00', 'EVALUACION', { escala: 'VISAGE', total: 3 }),   // no formal
  ev('pA', '3', '2026-12-07 10:00', 'EVALUACION', { escala: 'FSS_ICU', total: 9 }, { ESTADO: 'anulado' }),
  ev('pA', '3', '2026-12-07 22:00', 'INTUBACION', { calibre: '7.5' }),
  ev('pB', '5', '2026-12-08 03:00', 'REINTUBACION', {}),
  ev('pB', '5', '2026-12-09 10:00', 'CAMBIO_CANULA', {}),
  ev('pB', '5', '2026-12-09 12:00', 'DESVINCULACION', {}),                           // no cuenta
];
DB.EVALUACIONES = [{ PATIENT_ID: 'pB', ID_CAMA: '5', FECHA: '2026-12-05', ESCALA: 'DINAMO', TOTAL: '12', ORIGEN: 'tarjeta', ANULADA: false },
  { PATIENT_ID: 'pB', ID_CAMA: '5', FECHA: '2026-12-06', ESCALA: 'MRC', TOTAL: '40', ORIGEN: 'turno', ANULADA: false }];  // de la evolución
DB.EVOLUCIONES = [
  { PATIENT_ID: 'pA', ID_CAMA: '3', FECHA: '2026-12-02', TURNO: 'Noche', TURNO_KEY: '2026-12-02-Noche', ES_INGRESO: true, PAC_NOMBRE: 'Ana Prueba' },
  { PATIENT_ID: 'pA', ID_CAMA: '3', FECHA: '2026-12-03', TURNO: 'Dia', TURNO_KEY: '2026-12-03-Dia', RESP_KTR_CANT: 2, KTM_REALIZADA: true, KTM_IMT: true },
];

const r = generarREM('2026', '12', { email: 'x@y.cl' });
si('generarREM responde ok', r.ok);
const d = r.data || {};
eq('fuente por defecto en diciembre', d.fuente, 'PARALELO');
const c = (d.paralelo || {}).celular || {};
eq('celular · ingresos (fecha de ingreso en el mes)', c.ingresos, 1);
eq('celular · evaluación inicial = ingresos', c.evalInicial, 1);
eq('★ celular · eval. intermedia: SOLO escalas del celular (CPAx); ni la tarjeta del PC ni la evolución (Diego, 10-dic), sin día de ingreso, VISAGE ni anulada', c.evalIntermedia, 1);
eq('celular · KTR = 1 por control vigente (sin anulado ni cama de prueba)', c.sumKTR, 5);
eq('celular · KTM = terapias físicas realizadas', c.sumKTM, 3);
eq('celular · EMS', c.turnosEMS, 1);
eq('celular · IMT por turno', c.turnosIMT, 1);
eq('celular · educación', c.turnosEdu, 1);
eq('celular · sesiones = KTR + KTM', c.sesiones, 8);
eq('celular · PTO (solo la primera del episodio)', c.pto, 1);
eq('celular · 601171 = IOT + reintub + cánula + inicio VNI (sin desvinculación; con TQT no es VNI)', c.asistenciasVA, 4);
eq('celular · egresos por alta (archivo, igual que hoy)', c.egresosAlta, 1);
const e = (d.paralelo || {}).evolucion || {};
eq('evolución · KTR', e.sumKTR, 2);
eq('PARALELO: lo oficial sigue siendo la evolución', d.sumKTR, 2);
si('texto con la columna del celular', /EN PARALELO/.test(d.textoREM || ''));
si('aviso: registros sin ficha no cuentan', ((d.paralelo || {}).avisos || []).some(a => /sin ficha/.test(a)));
const dk = (((d.paralelo || {}).diferencias || {}).ktr || {}).filas || [];
const f3 = dk.filter(x => x.fecha === '2026-12-03')[0] || {};
eq('diferencia KTR del 03: evolución 2 · celular 3', f3.evolucion + '/' + f3.celular, '2/3');
eq('diferencia con nombre (sin RUT)', f3.nombre, 'Ana Prueba');
si('ningún RUT en lo que devuelve', !/\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]/.test(JSON.stringify(d)));

CFG.FUENTE_REM = 'CELULAR';
const r2 = generarREM('2026', '12', { email: 'x@y.cl' }).data || {};
eq('CELULAR: lo oficial es el celular', r2.sumKTR, 5);
si('CELULAR: el texto lo dice', /desde el celular/.test(r2.textoREM || ''));
const r3 = generarREM('2026', '11', { email: 'x@y.cl' }).data || {};
eq('mes anterior a FUENTE_REM_DESDE: siempre la evolución', r3.fuente, 'EVOLUCION');
eq('…y sin columna del celular', r3.paralelo, null);

/* ── Solo Coordinación genera el REM ── */
const api = fs.readFileSync(path.join(v2, 'api.gs'), 'utf8');
const caso = (api.match(/case 'GENERAR_REM':[\s\S]{0,400}?generarREM\(/) || [''])[0];
si('GENERAR_REM exige la sesión de Coordinación', /coordExigirSesion\(datos && datos\.coordToken\)/.test(caso) && /if \(!_sc\.ok\) return _sc;/.test(caso));
si('el token no queda en la auditoría', !/_auditar\([^;]*generarREM[^;]*, datos\);/.test(caso));
const ui = fs.readFileSync(path.join(v2, 'index.html'), 'utf8');
si('la pantalla manda coordToken', /gs\('GENERAR_REM',\{anio,mes,coordToken:tk\}/.test(ui));
si('la pantalla muestra las dos columnas', /function remParalelo\(/.test(ui) && /id="remParalelo"/.test(ui));
const esq = fs.readFileSync(path.join(v2, 'esquema.gs'), 'utf8');
si('CONFIG nace con FUENTE_REM = PARALELO desde 2026-12', /\['FUENTE_REM', 'PARALELO'\]/.test(esq) && /\['FUENTE_REM_DESDE', '2026-12'\]/.test(esq));

/* ── La tarjeta del PC solo MUESTRA la escala; se mide en el celular (Diego, 10-dic-2026) ── */
{
  const idx = fs.readFileSync(path.join(v2, 'index.html'), 'utf8');
  si('la tarjeta ya no abre la medición al tocar MRC / FSS', !/onclick="event\.stopPropagation\(\);medirDesdeTarjeta\(/.test(idx));
  const kap = fs.readFileSync(path.join(v2, 'svc_kaptus.gs'), 'utf8'), evs = fs.readFileSync(path.join(v2, 'svc_evaluaciones.gs'), 'utf8');
  const corta = (src, nombre) => { const i = src.indexOf('function ' + nombre + '('); const j = src.indexOf('\n}\n', i); return src.slice(i, j + 3); };
  si('el evento EVALUACION del celular pasa a la tarjeta', /cod === 'EVALUACION' && !it\.relleno && !yaAnulado\) {[\s\S]{0,120}_kaptusEscalaACama\(/.test(kap));
  const T = {}; global.repoBuscarPorId = (h, k, id) => (h === 'CAMAS_ESTADO' && T[id]) ? Object.assign({}, T[id]) : null;
  global.repoActualizar = (h, k, id, campos) => { Object.assign(T[id], campos); return true; };
  const ser = evs.slice(evs.indexOf('const EVAL_SERIE'), evs.indexOf('};', evs.indexOf('const EVAL_SERIE')) + 2).replace('const EVAL_SERIE', 'global.EVAL_SERIE');
  global._fueraDeHospitalizacion_ = () => ''; global._espejoVigente_ = c => c;   // el rango tiene su guardia: rango_hospitalizacion.js
  eval(ser); eval(corta(evs, '_evalEscala') + corta(evs, '_evalEspejoCama') + corta(kap, '_kaptusEscalaACama')
    .replace('function _kaptusEscalaACama', 'global._kaptusEscalaACama = function') );
  global._evalEscala = _evalEscala; global._evalEspejoCama = _evalEspejoCama;
  T['4'] = { ID_CAMA: '4', PATIENT_ID: 'pQ', ULT_MRC: '30', ULT_MRC_FECHA: '2026-12-05', ULT_MRC_FIRMA: 'XX' };
  si('★ MRC del celular → la tarjeta muestra su valor, fecha y firma',
    _kaptusEscalaACama('4', 'pQ', { escala: 'MRC_SS', total: 44 }, '2026-12-08', 'AB') && T['4'].ULT_MRC === '44' && T['4'].ULT_MRC_FECHA === '2026-12-08' && T['4'].ULT_MRC_FIRMA === 'AB');
  si('FSS_ICU también', _kaptusEscalaACama('4', 'pQ', { escala: 'FSS_ICU', total: 20 }, '2026-12-08', 'AB') && T['4'].ULT_FSS === '20');
  si('una medición más VIEJA no pisa la nueva', !_kaptusEscalaACama('4', 'pQ', { escala: 'MRC_SS', total: 10 }, '2026-12-01', 'CD') && T['4'].ULT_MRC === '44');
  si('de otro episodio no entra', !_kaptusEscalaACama('4', 'pOTRO', { escala: 'MRC_SS', total: 50 }, '2026-12-09', 'CD') && T['4'].ULT_MRC === '44');
  si('fuera de rango no entra', !_kaptusEscalaACama('4', 'pQ', { escala: 'MRC_SS', total: 75 }, '2026-12-09', 'CD'));
  si('una escala sin valor en la tarjeta (VISAGE) no toca nada', !_kaptusEscalaACama('4', 'pQ', { escala: 'VISAGE', total: 3 }, '2026-12-09', 'CD'));

  // Se puede corregir desde el PC; re-guardar sin cambiar el valor no repite la medición (Diego, 10-dic).
  si('la evolución rescatada trae MRC y FSS del celular', /\['MRC_SS','fMRC','MRC-ss','interpMRC'\],\['FSS_ICU','fFSS','FSS-ICU','interpFSS'\]/.test(idx));
  si('al guardar la evolución se pregunta si el celular ya la tiene', /if \(_evalYaDelCelular\(pidCel, p\[0\], p\[1\], fecha\)\) return;/.test(evs));
  eval(corta(evs, '_evalYaDelCelular').replace('function _evalYaDelCelular', 'global._evalYaDelCelular = function'));
  const EVK = [{ CODIGO: 'EVALUACION', PATIENT_ID: 'pQ', FECHA: '2026-12-08', ESTADO: 'vigente', DATOS_JSON: JSON.stringify({ escala: 'MRC_SS', total: 44 }) },
               { CODIGO: 'EVALUACION', PATIENT_ID: 'pQ', FECHA: '2026-12-08', ESTADO: 'anulado', DATOS_JSON: JSON.stringify({ escala: 'FSS_ICU', total: 20 }) }];
  global.repoLeerTodos = (h, k, val) => h === 'KAPTUS_EVENTOS' ? EVK.filter(r => String(r[k]) === String(val)) : [];
  si('★ mismo valor que el celular ese día → no se vuelve a registrar', _evalYaDelCelular('pQ', 'MRC', '44', '2026-12-08'));
  si('★ valor CAMBIADO en el PC → sí se registra (es una corrección)', !_evalYaDelCelular('pQ', 'MRC', '46', '2026-12-08'));
  si('otro día → sí se registra', !_evalYaDelCelular('pQ', 'MRC', '44', '2026-12-09'));
  si('si el celular la anuló, la del PC sí se registra', !_evalYaDelCelular('pQ', 'FSS', '20', '2026-12-08'));
}

if (fails.length) { console.log('\n❌ ' + fails.length + ' fallo(s)'); process.exit(1); }
console.log('\n✅ REM desde el celular: todo cuadra');
