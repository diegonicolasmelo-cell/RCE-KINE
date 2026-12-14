// espera_del_ingreso.js — Lo que el RCE rechaza ANTES_DEL_INGRESO espera y entra SOLO al corregir el ingreso (14-dic-2026).
// Antes salía de la espera y el celular ya lo había borrado de su cola: nadie lo reenviaba. La función real de
// svc_movil.gs contra el RCE simulado (pulseAtender), con hoja y reloj de mentira. Datos inventados.
// Uso: node build/checks/espera_del_ingreso.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const { api, DB, SIM, CONFIG } = require('../sim/sim_srv.js');
const pad = n => String(n).padStart(2, '0');
global.Utilities.formatDate = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
SIM.fecha = '2026-08-05'; SIM.hora = '10:00:00'; CONFIG.NUM_CAMAS = '18';
const fails = [];
const si = (l, c, d) => { console.log((c ? '✅ ' : '❌ ') + l + (d !== undefined ? ': ' + JSON.stringify(d) : '')); if (!c) fails.push(l); };
for (let i = DB.CAMAS_ESTADO.length + 1; i <= 18; i++) DB.CAMAS_ESTADO.push({ ID_CAMA: String(i), OCUPADA: false });
const cama = id => DB.CAMAS_ESTADO.find(c => String(c.ID_CAMA) === String(id));
const pone = (id, pid, ts) => Object.assign(cama(id), { OCUPADA: true, PATIENT_ID: pid, NOMBRE: 'Paciente ' + pid, FECHA_INGRESO: ts.slice(0, 10), TS_INGRESO: ts });
global.PropertiesService.getScriptProperties().setProperty('KAPTUS_SERVIDOR_TOKEN', 'llave'); CONFIG.KAPTUS_ENLACE_ACTIVO = 'TRUE';

const src = fs.readFileSync(path.join(__dirname, '..', '..', 'v2', 'svc_movil.gs'), 'utf8');
const corta = n => { const i = src.indexOf('function ' + n + '('); return i < 0 ? '' : src.slice(i, src.indexOf('\n}\n', i) + 3); };
let reloj = Date.parse('2026-08-05T13:00:00Z'), filas = [], envios = [], log = [], caido = false, escrituras = 0;
class Reloj extends Date { constructor(...a) { if (a.length) super(...a); else super(reloj); } static now() { return reloj; } }
const hoja = {
  getLastRow: () => filas.length + 1, deleteRows: (d, n) => { escrituras++; filas.splice(d - 2, n); },
  getRange: (f, c, n) => ({ getValues: () => filas.slice(f - 2, f - 2 + n).map(x => x.slice()), setValues: v => { escrituras++; v.forEach((x, i) => { filas[f - 2 + i] = x.slice(); }); } }),
};
const ctx = vm.createContext({ Date: Reloj, JSON, Object, String, console, PropertiesService: global.PropertiesService,
  SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => hoja }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  mov_HOJAS: { PENDIENTES_RCE: 'P' }, mov_enlaceRce_: () => ({}), mau_conContexto_: r => r,
  mov_registrarAuditoria: (u, a, d) => log.push([a, d]),
  mov_llamarRce_: (e, items) => { envios.push(items); return caido ? null : global.pulseAtender({ accion: 'desdeKaptus', token: 'llave', items: JSON.parse(JSON.stringify(items)) }); } });
vm.runInContext((src.match(/^var mov_(RCE|ING)_[A-Z_]+ = .*$/gm) || []).join('\n') + '\n' + ['mov_pendientesRce_', 'mov_borrarFilas_', 'mov_esperaElIngreso_', 'mov_paraReintento_', 'mov_reenviarAlRce_'].map(corta).join('\n'), ctx);
const late = (nuevos, min) => { reloj += (min === undefined ? 20 : min) * 60000; return ctx.mov_reenviarAlRce_(nuevos || []); };
const esc = (id, pid, hora, x) => Object.assign({ id, tipo: 'EVENTO', evento: 'EVALUACION', cama: 3, pid, horaToma: hora, autor: '', datos: { escala: 'PIM', total: 50 } }, x);
const enRce = id => (DB.KAPTUS_EVENTOS || []).filter(x => x.ID_EVENTO === id);
const espera = () => filas.map(f => f[0]);
const anot = (a, id) => log.filter(x => x[0] === a && x[1].indexOf('"' + id + '"') !== -1).length;

console.log('\n1 · Rechazado → se corrige el ingreso → entra solo');
pone(3, 'pid-3', '2026-08-05 02:00');
late([esc('ev-esp-001', 'pid-3', '2026-08-04 15:00')]);
si('rechazado con estadía: queda en espera y no en el RCE', espera().join() === 'ev-esp-001' && !enRce('ev-esp-001').length, espera());
si('mientras espera no se anota como rechazo', anot('rce_rechazo', 'ev-esp-001') === 0);
let n = envios.length, w = escrituras;
for (let i = 0; i < 5; i++) late([], 1);
si('cinco latidos seguidos: ni una llamada al RCE ni una escritura', envios.length === n && escrituras === w, [envios.length - n, escrituras - w]);
late([], 20);
si('pasado el plazo reintenta, sigue rechazado y no se duplica en la espera', envios.length === n + 1 && espera().join() === 'ev-esp-001');
Object.assign(cama(3), { FECHA_INGRESO: '2026-08-04', TS_INGRESO: '2026-08-04 14:00' });
late([], 20);
si('corregido el ingreso entra solo, una vez, a su paciente', enRce('ev-esp-001').length === 1 && enRce('ev-esp-001')[0].PATIENT_ID === 'pid-3' && String(cama(3).ULT_PIM) === '50');
si('…y sale de la espera', espera().length === 0);
n = envios.length; late([], 20);
si('sin nada en espera no llama al RCE', envios.length === n);
late([esc('ev-esp-001', 'pid-3', '2026-08-04 15:00')]);
si('un reenvío posterior no duplica', enRce('ev-esp-001').length === 1 && espera().length === 0);

console.log('\n2 · Nunca a otro paciente de la cama');
pone(4, 'pid-4', '2026-08-05 02:00');
late([esc('ev-esp-002', 'pid-4', '2026-08-04 15:00', { cama: 4 })]);
pone(4, 'pid-otro', '2026-08-01 10:00');
late([], 20);
si('se fue y hay otro en la cama: no entra, sale de la espera y queda anotado', !enRce('ev-esp-002').length && !espera().length && anot('rce_rechazo', 'ev-esp-002') === 1, espera());
pone(5, 'pid-5', '2026-08-05 02:00');
late([esc('ev-esp-003', 'pid-5', '2026-08-04 15:00', { cama: 5 })]);
pone(6, 'pid-5', '2026-08-04 10:00'); pone(5, 'pid-nuevo', '2026-08-01 10:00');
late([], 20);
si('cambió de cama y se corrigió el ingreso: entra a la cama donde está él', (enRce('ev-esp-003')[0] || {}).PATIENT_ID === 'pid-5' && String((enRce('ev-esp-003')[0] || {}).ID_CAMA) === '6');

console.log('\n3 · Lo demás, como hoy');
pone(7, 'pid-7', '2026-08-05 02:00');
late([esc('ev-sin-pid', undefined, '2026-08-04 15:00', { cama: 7 })]);
si('sin estadía: no espera y se anota', !espera().length && anot('rce_rechazo', 'ev-sin-pid') === 1);
late([esc('ev-esp-004', 'pid-7', '2026-08-04 15:00', { cama: 7 }), esc('ev-bueno-1', 'pid-7', '2026-08-05 09:00', { cama: 7 })]);
late([esc('ev-bueno-2', 'pid-7', '2026-08-05 09:10', { cama: 7 })], 1);
si('el que espera no frena a los demás ni viaja con ellos antes de tiempo', enRce('ev-bueno-1').length === 1 && enRce('ev-bueno-2').length === 1 && espera().join() === 'ev-esp-004' && envios[envios.length - 1].length === 1);
filas = []; for (let i = 0; i < 250; i++) filas.push(['ev-rel-' + i, new Date(reloj).toISOString(), JSON.stringify(Object.assign(esc('ev-rel-' + i, 'pid-7', '2026-08-04 15:00', { cama: 7 }), { _esperaIngreso: 1 }))]);
late([esc('ev-bueno-3', 'pid-7', '2026-08-05 09:20', { cama: 7 })], 20);
si('con 250 en espera, lo nuevo va primero y el envío no pasa de 200', enRce('ev-bueno-3').length === 1 && envios[envios.length - 1].length === 200 && espera().length === 250, [envios[envios.length - 1].length, espera().length]);
late([], 20);
si('…y entre dos reintentos pasan los 250', new Set(envios.slice(-2).flat().map(x => x.id).filter(x => /^ev-rel-/.test(x))).size === 250);
filas = [];

console.log('\n4 · RCE caído y vencimiento');
caido = true; late([esc('ev-esp-005', 'pid-7', '2026-08-04 15:00', { cama: 7 })]); const creado = (filas[0] || [])[1];
caido = false; late([], 20);
si('el que esperaba por el RCE caído pasa a esperar el ingreso y conserva su antigüedad', espera().join() === 'ev-esp-005' && filas[0][1] === creado);
late([], 6 * 1440);
si('a los 6 días sigue esperando', espera().join() === 'ev-esp-005');
late([], 2 * 1440);
const perd = (log.filter(x => x[0] === 'rce_perdido').pop() || [])[1] || '';
si('pasados 7 días sale y queda anotado con id, tipo y motivo, sin paciente ni valor (H6)', !espera().length && anot('rce_perdido', 'ev-esp-005') === 1 && /EVALUACION/.test(perd) && /ANTES_DEL_INGRESO/.test(perd) && !/pid-7|"total"|"cama"/.test(perd), perd);
const tl = ctx.mov_esperaElIngreso_ || (() => null), q = ctx.mov_paraReintento_ || (() => ({}));
si('traslado, equipos, filtro, ronda, egreso y corrección no esperan (aplicarlos tarde pisaría algo más nuevo)',
  ['TRASLADO', 'EQUIPOS', 'FILTRO', 'RONDA', 'EGRESO', 'CORRECCION'].every(e => tl(esc('x', 'p', 'h', { evento: e }), 'ANTES_DEL_INGRESO') === false));
const qc = q({ id: 'c', tipo: 'CONTROL', equipos: [1], _esperaIngreso: 1 });
si('un control que entra tarde se guarda pero no cambia modo ni equipos de la cama', qc.relleno === true && !('equipos' in qc) && !('_esperaIngreso' in qc));


console.log('\n5 · Correcciones y anulaciones de lo que espera (H4, H5)');
const marca = (id, cod, datos, x) => esc(id, 'pid-9', '2026-08-05 09:30', Object.assign({ evento: cod, cama: 9, datos }, x));
pone(9, 'pid-9', '2026-08-05 02:00'); Object.assign(cama(9), { ULT_PIM: '', ULT_PIM_FECHA: '' });
late([esc('ev-cor-001', 'pid-9', '2026-08-04 15:00', { cama: 9 })]);
late([marca('ev-mar-001', 'CORRECCION', { corrige: 'ev-cor-001', en: '2026-08-04 16:00', motivo: 'prueba' }), marca('ev-mar-002', 'CORRECCION', { corrige: 'ev-cor-001', en: '2026-08-05 08:00', motivo: 'prueba' })], 1);
late([], 20);
si('el que espera entra con la ÚLTIMA hora corregida, también en la tarjeta', (enRce('ev-cor-001')[0] || {}).HORA === '2026-08-05 08:00' && String(cama(9).ULT_PIM) === '50' && !espera().length, [(enRce('ev-cor-001')[0] || {}).HORA, espera()]);
late([marca('ev-mar-003', 'CORRECCION', { corrige: 'ev-cor-002', en: '2026-08-04 10:00', motivo: 'prueba' })]);
late([esc('ev-cor-002', 'pid-9', '2026-08-05 09:00', { cama: 9 })], 1);
si('corrección que llega antes que su evento y lo deja antes del ingreso: no entra, espera', !enRce('ev-cor-002').length && espera().join() === 'ev-cor-002', [(enRce('ev-cor-002')[0] || {}).HORA, espera()]);
Object.assign(cama(9), { FECHA_INGRESO: '2026-08-04', TS_INGRESO: '2026-08-04 09:30' }); late([], 20);
si('…y entra a esa hora al corregir el ingreso', (enRce('ev-cor-002')[0] || {}).HORA === '2026-08-04 10:00' && !espera().length);
pone(9, 'pid-9', '2026-08-05 02:00'); Object.assign(cama(9), { ULT_PIM: '', ULT_PIM_FECHA: '', ULT_PIM_FIRMA: '' });
late([esc('ev-anu-001', 'pid-9', '2026-08-04 15:00', { cama: 9 })]);
late([marca('ev-mar-004', 'ANULACION', { anula: 'ev-anu-001' })], 1);
Object.assign(cama(9), { FECHA_INGRESO: '2026-08-04', TS_INGRESO: '2026-08-04 09:30' }); late([], 20);
si('anulada mientras esperaba: queda anulada y no llega a la tarjeta', (enRce('ev-anu-001')[0] || {}).ESTADO === 'anulado' && !cama(9).ULT_PIM && !espera().length, [(enRce('ev-anu-001')[0] || {}).ESTADO, cama(9).ULT_PIM]);

pone(10, 'pid-10', '2026-08-05 21:15'); SIM.hora = '22:00:00';
cama(10).CORRECCIONES_JSON = JSON.stringify([{ c: 'FECHA_INGRESO', a: '', n: '2026-08-05 21:15', f: 'CELULAR', ts: '2026-08-05 21:15' }]);
late([esc('ev-hora-001', 'pid-10', '2026-08-05 17:00', { cama: 10 })]);
const esp10 = espera().join();
global.coordExigirSesion = () => ({ ok: true, firma: 'MCC' });
api('COORD_CORREGIR', { token: 'x', patientId: 'pid-10', cambios: { FECHA_INGRESO: '2026-08-05' }, horas: { FECHA_INGRESO: '16:00' } }, null);
late([], 20);
si('Coordinación corrige SOLO la hora del ingreso del celular: la evaluación de las 17:00 entra sola (N1)', esp10 === 'ev-hora-001' && enRce('ev-hora-001').length === 1 && String(cama(10).ULT_PIM) === '50' && !espera().length, [esp10, cama(10).TS_INGRESO, espera()]);

if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
console.log('\n✅ Lo rechazado por la hora de ingreso espera y entra solo');
