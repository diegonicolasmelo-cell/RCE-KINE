// relleno_viejo.js — El relleno de pacientes que ya se fueron no se anota como «rce_rechazo» (9-dic-2026).
// Diego: «aún me sale el rce_rechazo». Cada celular reenvía una vez lo que tiene guardado; lo de pacientes ya
// egresados el RCE no lo acepta (correcto). Eso no es un problema y no ensucia la auditoría. Lo de HOY que no
// entra (sin la marca de relleno) se sigue anotando siempre. Datos FICTICIOS. Uso: node build/checks/relleno_viejo.js
const fs = require('fs'), path = require('path'), vm = require('vm');
let fallos = 0;
const si = (m, c, d) => { console.log((c ? '✅ ' : '❌ ') + m + (d !== undefined ? ': ' + JSON.stringify(d) : '')); if (!c) fallos++; };
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'v2', 'svc_movil.gs'), 'utf8');
const ini = src.indexOf('function mov_reenviarAlRce_');
const fin = src.indexOf('\nfunction ', ini + 10);
const log = [];
const ctx = {
  SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => ({ getLastRow: () => 1, getRange: () => ({ setValues() {} }) }) }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  mov_HOJAS: { PENDIENTES_RCE: 'P' }, mov_RCE_MAX_POR_ENVIO: 150, mov_RCE_MAX_DIAS_PENDIENTE: 7,
  mov_enlaceRce_: () => ({}), mov_pendientesRce_: () => [], mov_borrarFilas_: () => {},
  mov_esperaElIngreso_: () => false,   // la espera tiene su guardia: espera_del_ingreso.js
  mau_conContexto_: (r) => r,
  mov_registrarAuditoria: (u, a, d) => log.push([a, d]),
  RESP: null, mov_llamarRce_: () => ctx.RESP,
};
vm.createContext(ctx);
vm.runInContext(src.slice(ini, fin), ctx);
const items = [{ id: 'v1', relleno: true }, { id: 'v2', relleno: true }, { id: 'h1' }, { id: 'v3', relleno: true }];
ctx.RESP = { ok: true, recibidos: [], rechazados: [{ id: 'v1', motivo: 'PACIENTE_YA_NO_ESTA' }, { id: 'v2', motivo: 'ANTES_DEL_INGRESO' }, { id: 'h1', motivo: 'ANTES_DEL_INGRESO' }, { id: 'v3', motivo: 'HORA_INVALIDA' }] };
const r = ctx.mov_reenviarAlRce_(items);
const anotado = log.filter(x => x[0] === 'rce_rechazo').map(x => x[1]).join('');
si('responde entregado con los 4 rechazos', r.estado === 'entregado' && r.rechazados === 4, r);
si('el relleno de pacientes que ya se fueron NO se anota', !/"v1"|"v2"/.test(anotado), anotado);
si('lo de hoy que no entró SÍ se anota', /"h1"/.test(anotado));
si('un relleno con otro problema (hora inválida) SÍ se anota', /"v3"/.test(anotado));
if (fallos) { console.log('\n❌ ' + fallos + ' fallo(s)'); process.exit(1); }
console.log('\n✅ relleno viejo sin ruido');
