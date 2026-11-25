// historial_unidad.js — ⚡ El historial de la unidad en un solo viaje (v7.14, 23-nov-2026).
//   1. GET_HISTORIAL_UNIDAD trae a cada paciente en cama, con lo MISMO que el historial por
//      paciente (hitos, evoluciones, gases, controles y eventos de Kaptus).
//   2. No trae a quien ya no está en una cama.
//   3. Las evoluciones viajan en columnas y se rearman iguales.
// Uso: node build/checks/historial_unidad.js
const { api, DB, SIM } = require('../sim/sim_srv.js');
const fails = [];
const si = (l, c, d) => { console.log((c ? '✅' : '❌') + ' ' + l + (d !== undefined ? ': ' + JSON.stringify(d) : '')); if (!c) fails.push(l); };
const pad = n => String(n).padStart(2, '0');
const _h = new Date();
SIM.fecha = _h.getFullYear() + '-' + pad(_h.getMonth() + 1) + '-' + pad(_h.getDate());

// Banco: dos pacientes en cama con evoluciones e hitos, y uno ya egresado (solo en el archivo).
for (let i = DB.CAMAS_ESTADO.length + 1; i <= 6; i++) DB.CAMAS_ESTADO.push({ ID_CAMA: String(i), OCUPADA: false });
const cam = id => DB.CAMAS_ESTADO.find(c => String(c.ID_CAMA) === String(id));
Object.assign(cam(2), { OCUPADA: true, PATIENT_ID: 'pid-a', NOMBRE: 'Prueba A' });
Object.assign(cam(4), { OCUPADA: true, PATIENT_ID: 'pid-b', NOMBRE: 'Prueba B' });
const hace = n => { const x = new Date(SIM.fecha + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() - n); return x.toISOString().slice(0, 10); };
DB.EVOLUCIONES = DB.EVOLUCIONES || []; DB.TIMELINE = DB.TIMELINE || []; DB.EVOLUCIONES_ARCHIVO = DB.EVOLUCIONES_ARCHIVO || [];
[['pid-a', '2', 2], ['pid-a', '2', 1], ['pid-b', '4', 1], ['pid-a', '2', 0]].forEach(([pid, cama, n], i) => {
  DB.EVOLUCIONES.push({ ID_EVOLUCION: 'ev-' + i, ID_CAMA: cama, PATIENT_ID: pid, FECHA: hace(n), TURNO: 'Dia', TURNO_KEY: hace(n) + '-Dia', VENT_PEEP: 5 + i, VENT_FIO2: 30 });
});
DB.TIMELINE.push({ ID_HITO: 'h1', ID_CAMA: '2', PATIENT_ID: 'pid-a', FECHA: hace(2), TURNO: 'Dia', TIPO: 'general', TEXTO: 'Ingreso', TIMESTAMP: hace(2) + ' 10:00' });
DB.EVOLUCIONES_ARCHIVO.push({ ID_EVOLUCION: 'ev-viejo', ID_CAMA: '3', PATIENT_ID: 'pid-egresado', FECHA: hace(9), TURNO_KEY: hace(9) + '-Dia' });
const ocupadas = DB.CAMAS_ESTADO.filter(c => (c.OCUPADA === true || c.OCUPADA === 'TRUE') && c.PATIENT_ID);
si('el simulador trae camas ocupadas', ocupadas.length > 0, ocupadas.length);
const u = api('GET_HISTORIAL_UNIDAD', {}, null);
si('responde', u && u.ok, u && u.error);
const d = u.data || {};
const cols = d.evoCols || [];
const rearmar = fila => { const o = {}; cols.forEach((k, i) => { o[k] = fila[i]; }); return o; };
ocupadas.forEach(c => {
  const pid = String(c.PATIENT_ID);
  const b = (d.porPid || {})[pid];
  si('cama ' + c.ID_CAMA + ' está en la unidad', !!b);
  if (!b) return;
  const uno = api('GET_HISTORIAL_PACIENTE', { idCama: String(c.ID_CAMA), patientId: pid }, null).data || {};
  const ev = b.evoluciones.map(rearmar);
  si('cama ' + c.ID_CAMA + ': mismas evoluciones', JSON.stringify(ev.map(e => e.ID_EVOLUCION)) === JSON.stringify((uno.evoluciones || []).map(e => e.ID_EVOLUCION)), [ev.length, (uno.evoluciones || []).length]);
  si('cama ' + c.ID_CAMA + ': mismo contenido de la última evolución', JSON.stringify(ev[ev.length - 1] || null) === JSON.stringify(Object.assign({}, ...cols.map(k => ({ [k]: ((uno.evoluciones || [])[ev.length - 1] || {})[k] === undefined ? '' : ((uno.evoluciones || [])[ev.length - 1] || {})[k] }))) || null) || ev.length === 0);
  si('cama ' + c.ID_CAMA + ': mismos hitos', (b.hitos || []).length === (uno.hitos || []).length, [(b.hitos || []).length, (uno.hitos || []).length]);
});
const pidsUnidad = Object.keys(d.porPid || {});
si('solo pacientes en cama', pidsUnidad.every(p => ocupadas.some(c => String(c.PATIENT_ID) === p)), pidsUnidad.length);
if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
console.log('\n✅ Historial de la unidad: todo en orden');
