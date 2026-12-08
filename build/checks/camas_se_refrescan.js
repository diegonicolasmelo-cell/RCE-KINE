// camas_se_refrescan.js — El PC refresca solo la lista de camas (8-dic-2026).
// «Cuando se ingresa un paciente desde el celular, ¿cuánto se demora en aparecer en el RCE?»:
// el ingreso llega al instante, pero el PC no volvía a pedir las camas hasta que alguien tocaba
// 🔄. Se prueba _autoCamas con el DOM y la API simulados: repinta si algo cambió, avisa la cama
// nueva, y NO toca nada con un panel abierto, con la pestaña escondida o mirando otro turno.
// Uso: node build/checks/camas_se_refrescan.js
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'v2', 'index.html'), 'utf8');
const ini = src.indexOf('let _autoCamasUlt'), fin = src.indexOf("document.addEventListener('visibilitychange', () => { if (!document.hidden) _autoCamas(true); });");
if (ini < 0 || fin < 0) { console.log('❌ no se encontró el bloque del refresco automático'); process.exit(1); }
const bloque = src.slice(ini, fin).replace(/setInterval\([^\n]*\n/, '');

const fails = [];
const si = (l, c) => { console.log((c ? '✅ ' : '❌ ') + l); if (!c) fails.push(l); };
let abierto = false, hidden = false, turnoHoy = true, respuesta = [], pintadas = 0, toasts = [], llamadas = 0;
const ctx = {
  DB: [{ ID_CAMA: '1', OCUPADA: true, PATIENT_ID: 'a' }, { ID_CAMA: '2', OCUPADA: false, PATIENT_ID: '' }],
  document: { get hidden() { return hidden; }, querySelector: () => (abierto ? {} : null) },
  $: () => ({ classList: { contains: () => turnoHoy } }),
  api: () => { llamadas++; return Promise.resolve(respuesta); },
  loadEvoSet: cb => cb(), renderGrid: () => { pintadas++; }, renderTabla: () => {}, ATAB: 'G',
  toast: m => toasts.push(m), Date,
};
const f = new Function(...Object.keys(ctx), bloque + '\nreturn { _autoCamas, reset: () => { _autoCamasUlt = 0; }, db: () => DB };');
const M = f(...Object.values(ctx));
const tic = async (alVolver) => { M.reset(); M._autoCamas(alVolver); await new Promise(r => setTimeout(r, 5)); };

(async () => {
  respuesta = JSON.parse(JSON.stringify(ctx.DB));
  await tic(false);
  si('sin cambios: pregunta pero no repinta', llamadas === 1 && pintadas === 0);
  respuesta = [{ ID_CAMA: '1', OCUPADA: true, PATIENT_ID: 'a' }, { ID_CAMA: '2', OCUPADA: true, PATIENT_ID: 'b' }];
  await tic(false);
  si('ingreso desde el celular: repinta y avisa la cama nueva', pintadas === 1 && /cama 2/.test(toasts.join()) && M.db()[1].PATIENT_ID === 'b');
  respuesta = [{ ID_CAMA: '1', OCUPADA: true, PATIENT_ID: 'a' }, { ID_CAMA: '2', OCUPADA: true, PATIENT_ID: 'c' }];
  abierto = true; await tic(false);
  si('con un panel o ventana abierta no pregunta ni toca nada', llamadas === 2 && M.db()[1].PATIENT_ID === 'b');
  abierto = false; hidden = true; await tic(true);
  si('con la pestaña escondida tampoco', llamadas === 2);
  hidden = false; turnoHoy = false; await tic(true);
  si('mirando un turno pasado tampoco', llamadas === 2);
  turnoHoy = true; await tic(true);
  si('al volver a la pestaña se pone al día', llamadas === 3 && M.db()[1].PATIENT_ID === 'c');
  if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
  console.log('\n✅ La lista de camas se refresca sola');
})();
