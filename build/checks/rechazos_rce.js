// rechazos_rce.js — revisarRechazosRce (8-dic-2026): la rutina de SOLO LECTURA que dice si el RCE sigue
// rechazando lo del celular. Banco con la auditoría simulada: cuenta por motivo, da el último, separa lo
// que entró después (relleno) de lo que sigue afuera, rescata un detalle cortado a 4000 y respeta la ventana.
// Uso: node build/checks/rechazos_rce.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'v2', 'svc_movil_migracion.gs'), 'utf8');
const fails = [];
const si = (l, c, d) => { console.log((c ? '✅ ' : '❌ ') + l + (d !== undefined ? ': ' + JSON.stringify(d) : '')); if (!c) fails.push(l); };
const hace = h => new Date(Date.now() - h * 3600e3).toISOString();
const filas = [
  [hace(30), '', 'rce_rechazo', JSON.stringify([{ id: 'c1', motivo: 'ANTES_DEL_INGRESO' }, { id: 'c2', motivo: 'ANTES_DEL_INGRESO' }])],
  [hace(5), '', 'rce_rechazo', JSON.stringify([{ id: 'c3', motivo: 'CAMA_VACIA' }])],
  [hace(4), '', 'login', 'x'],
  [hace(2), '', 'rce_rechazo', '[{"id":"c4","motivo":"ANTES_DEL_INGRESO"},{"id":"c5","motivo":"PACIENTE_YA_NO_ESTA"},{"id":"c6","mot'],
  [hace(100), '', 'rce_rechazo', JSON.stringify([{ id: 'viejo', motivo: 'ANTES_DEL_INGRESO' }])],
];
let log = '';
const ctx = vm.createContext({
  Logger: { log: t => { log = t; } }, Session: { getScriptTimeZone: () => 'UTC' },
  Utilities: { formatDate: d => d.toISOString().slice(0, 16).replace('T', ' ') },
  SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => ({ getLastRow: () => filas.length + 1, getRange: () => ({ getValues: () => filas }) }) }) },
  mov_HOJAS: { AUDITORIA: 'MOVIL_AUDITORIA' },
  repoLeerTodos: h => (h === 'KAPTUS_CONTROLES' ? [{ ID_CONTROL: 'c1' }] : []),
});
vm.runInContext(src.slice(src.indexOf('function revisarRechazosRce')), ctx);
let r = vm.runInContext('revisarRechazosRce()', ctx);
si('48 h: ANTES_DEL_INGRESO cuenta 3 (c1, c2 y c4 rescatado del JSON cortado), sin el de hace 100 h', r.porMotivo.ANTES_DEL_INGRESO.total === 3, r.porMotivo.ANTES_DEL_INGRESO.total);
si('c1 entró después al RCE: de ANTES_DEL_INGRESO siguen afuera 2', r.afuera.ANTES_DEL_INGRESO === 2, r.afuera);
si('separa los motivos legítimos', r.porMotivo.CAMA_VACIA.total === 1 && r.porMotivo.PACIENTE_YA_NO_ESTA.total === 1);
si('el informe da el último de cada motivo', /ANTES_DEL_INGRESO: 3 · último /.test(log), log.split('\n').find(l => /ANTES_DEL/.test(l)));
r = vm.runInContext('revisarRechazosRce(3)', ctx);
si('3 h: solo el envío de hace 2 h', Object.keys(r.porMotivo).sort().join() === 'ANTES_DEL_INGRESO,PACIENTE_YA_NO_ESTA' && r.porMotivo.ANTES_DEL_INGRESO.total === 1);
filas.length = 0; filas.push([hace(1), '', 'login', 'x']);
vm.runInContext('revisarRechazosRce(6)', ctx);
si('sin rechazos lo dice claro', /Ningún rechazo/.test(log));
if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
console.log('\n✅ revisarRechazosRce cuenta bien');
