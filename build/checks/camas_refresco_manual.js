// camas_refresco_manual.js — El PC NO le pide nada al servidor por su cuenta (10-dic-2026).
// Reemplaza a camas_se_refrescan.js (8-dic), que probaba el refresco automático de camas: Diego
// lo retiró («volver a lo manual… más práctico y liviano») porque cada PC abierto pedía las camas
// cada 90 s y el reparto cada 60 s, peleando el mismo candado del servidor que los celulares.
// Aquí se fija: (1) ningún setInterval ni «volver a la pestaña» llama al servidor para camas o
// reparto; (2) 🔄 recargar() trae camas, avisa la cama nueva y relee el reparto.
// Uso: node build/checks/camas_refresco_manual.js
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'v2', 'index.html'), 'utf8');
const fails = [];
const si = (l, c) => { console.log((c ? '✅ ' : '❌ ') + l); if (!c) fails.push(l); };

// 1) sin relojes que llamen al servidor por camas o reparto
const relojes = src.match(/setInterval\([^\n]*/g) || [];
si('ningún setInterval refresca camas (_autoCamas / GET_TODAS_CAMAS / recargar)',
  !relojes.some(l => /_autoCamas|GET_TODAS_CAMAS|recargar\b/.test(l)));
si('ningún setInterval relee el reparto (refrescarAsignacion)', !relojes.some(l => /refrescarAsignacion/.test(l)));
const vis = src.match(/addEventListener\('visibilitychange'[^\n]*/g) || [];
si('volver a la pestaña no pide camas', !vis.some(l => /_autoCamas|GET_TODAS_CAMAS|recargar\b/.test(l)));

// 2) recargar(): trae camas, avisa cama nueva, relee el reparto
const ini = src.indexOf('function recargar() {'), fin = src.indexOf('function recargarSilencioso()');
if (ini < 0 || fin < 0) { console.log('❌ no se encontró recargar()'); process.exit(1); }
const ver = src.indexOf('function esVerdaderoCli');
const helper = src.slice(ver, src.indexOf('\n', ver));
let respuesta = [], toasts = [], asig = 0;
const ctx = {
  DB: [{ ID_CAMA: '1', OCUPADA: true, PATIENT_ID: 'a' }, { ID_CAMA: '2', OCUPADA: false, PATIENT_ID: '' }],
  loading: () => {}, _evosCache: {}, gs: (a, d, ok) => { if (a === 'GET_TODAS_CAMAS') ok(respuesta); },
  loadEvoSet: cb => cb(), renderGrid: () => {}, renderTabla: () => {}, ATAB: 'G',
  toast: m => toasts.push(m), window: { Turnos: { refrescarAsignacion: () => { asig++; } } },
};
ctx.Turnos = ctx.window.Turnos;
const f = new Function(...Object.keys(ctx), helper + '\n' + src.slice(ini, fin) + '\nreturn { recargar, db: () => DB };');
const M = f(...Object.values(ctx));
respuesta = [{ ID_CAMA: '1', OCUPADA: true, PATIENT_ID: 'a' }, { ID_CAMA: '2', OCUPADA: true, PATIENT_ID: 'b' }];
M.recargar();
si('🔄 trae las camas', M.db()[1].PATIENT_ID === 'b');
si('🔄 avisa el ingreso nuevo (cama 2)', /Ingreso nuevo: cama 2/.test(toasts.join()));
si('🔄 relee el reparto de Kaptus', asig === 1);
toasts = []; M.recargar();
si('🔄 sin cambios: «Datos actualizados»', /Datos actualizados/.test(toasts.join()));

if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
console.log('\n✅ El PC refresca solo a mano (🔄)');
