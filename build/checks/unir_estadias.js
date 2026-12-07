// unir_estadias.js — Unir estadías partidas del celular desde 🔐 COORDINACIÓN (7-dic-2026).
// Con la mudanza, algunos pacientes quedaron con dos episodios activos en Kaptus y los registros repartidos
// (la PVE en uno, los controles de hoy en otro). Se comprueba:
//   1. Sin sesión de coordinación no se lista ni se une nada (el candado vive en el servidor).
//   2. Lista solo pacientes con más de una estadía abierta (mismo vínculo, o sin vínculo en la misma cama).
//   3. El simulacro cuenta y NO escribe.
//   4. Confirmar: los registros pasan al destino (columna y JSON), el origen sale de MOVIL_EPISODIOS, queda la nota
//      para los celulares, y nada se borra.
//   5. Lo que sube después un celular atrasado con el episodio origen va al destino; sus versiones no vuelven.
//   6. No une estadías de pacientes distintos.
const fs = require('fs'), path = require('path'), vm = require('vm');
const v2 = path.join(__dirname, '..', '..', 'v2');
let fallos = 0;
const si = (m, c, d) => { console.log((c ? '✅ ' : '❌ ') + m + (d !== undefined ? ': ' + JSON.stringify(d) : '')); if (!c) fallos++; };

// Planilla en memoria: hojas con filas (la fila 1 es el encabezado).
function hoja(nombre) {
  const filas = [['id', 'episodioId', 'registradoEn', 'json']];
  return {
    nombre, filas,
    getLastRow: () => filas.length,
    getRange: (r, c, nr, nc) => ({
      getValues: () => filas.slice(r - 1, r - 1 + nr).map(f => f.slice(c - 1, c - 1 + nc)),
      setValues: (v) => v.forEach((f, i) => { filas[r - 1 + i] = filas[r - 1 + i] || []; f.forEach((x, j) => { filas[r - 1 + i][c - 1 + j] = x; }); }),
    }),
    deleteRows: (desde, n) => filas.splice(desde - 1, n),
  };
}
const HOJAS = {};
['MOVIL_EPISODIOS', 'MOVIL_CONTROLES', 'MOVIL_EVENTOS', 'MOVIL_APK', 'MOVIL_AUDITORIA'].forEach(n => { HOJAS[n] = hoja(n); });
const PROPS = {};
const auditorias = [];
const ctx = {
  SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: n => HOJAS[n] || null }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => PROPS[k] || null, setProperty: (k, v) => { PROPS[k] = v; } }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  Logger: { log() {} }, console,
  coordExigirSesion: t => (t === 'tk-ok' ? { ok: true, firma: 'DMV' } : { ok: false, error: 'Tu sesión de coordinación expiró.' }),
  repoBuscarPorId: (h, k, id) => (h === 'CAMAS_ESTADO' && id === '4' ? { ID_CAMA: '4', PATIENT_ID: 'pid-4-aaaa-bbbb', NOMBRE: 'Paciente de prueba' } : null),
  auditar: a => auditorias.push(a),
  ok: d => ({ ok: true, data: d }), err: (m, c) => ({ ok: false, error: m, codigo: c }), ERR: { VALIDACION: 'V', NO_ENCONTRADO: 'N', INTERNO: 'I' },
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(v2, 'svc_movil.gs'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(v2, 'svc_movil_unir.gs'), 'utf8'), ctx);
// mov_registrarAuditoria escribe en MOVIL_AUDITORIA; se deja como está.

const ep = (id, cama, extra) => Object.assign({ episodioId: id, registradoEn: '2026-12-01T10:00:00.000Z', cama, activo: true, ingresadoEn: '2026-11-28T11:00:00.000Z', viaAereaActual: 'TET' }, extra || {});
const fila = (h, id, epId, en, obj) => HOJAS[h].filas.push([id, epId, en, JSON.stringify(Object.assign({ id, episodioId: epId, registradoEn: en }, obj || {}))]);
fila('MOVIL_EPISODIOS', 'orig#1', 'orig', '2026-11-28T11:00:00.000Z', ep('orig', 'UCI-04'));
// La extubación quedó registrada en el repetido: su vía es la más nueva.
fila('MOVIL_EPISODIOS', 'rce-pid-4-aaaa-bbbb#1', 'rce-pid-4-aaaa-bbbb', '2026-12-06T12:00:00.000Z', ep('rce-pid-4-aaaa-bbbb', 'UCI-04', { pidRce: 'pid-4-aaaa-bbbb', viaAereaActual: 'NATURAL', viaDesde: '2026-12-04T15:00:00.000Z', ingresadoEn: '2026-12-06T12:00:00.000Z' }));
fila('MOVIL_EPISODIOS', 'otro#1', 'otro', '2026-12-01T10:00:00.000Z', ep('otro', 'UCI-07', { pidRce: 'pid-7' }));
fila('MOVIL_CONTROLES', 'c1', 'orig', '2026-11-29T10:00:00.000Z');
fila('MOVIL_CONTROLES', 'c2', 'orig', '2026-11-30T10:00:00.000Z');
fila('MOVIL_EVENTOS', 'pve', 'orig', '2026-12-04T10:00:00.000Z', { tipo: 'PVE' });
fila('MOVIL_CONTROLES', 'c3', 'rce-pid-4-aaaa-bbbb', '2026-12-06T13:00:00.000Z');
fila('MOVIL_CONTROLES', 'c7', 'otro', '2026-12-06T13:00:00.000Z');
const total = () => ['MOVIL_CONTROLES', 'MOVIL_EVENTOS', 'MOVIL_APK'].reduce((a, h) => a + HOJAS[h].filas.length - 1, 0);
const antes = total();

console.log('1 · candado');
si('sin sesión no lista', vm.runInContext("coordMovilDuplicados({ token: 'x' })", ctx).ok === false);
si('sin sesión no une', vm.runInContext("coordMovilUnir({ token: 'x', origen: 'rce-pid-4-aaaa-bbbb', destino: 'orig', confirmar: true })", ctx).ok === false);

console.log('2 · lista');
const l = vm.runInContext("coordMovilDuplicados({ token: 'tk-ok' })", ctx);
const g = (l.data && l.data.grupos) || [];
si('un solo grupo: la cama 4 con sus dos estadías (la 7 tiene una sola)', g.length === 1 && g[0].cama === 'UCI-04' && g[0].episodios.length === 2, g.map(x => x.cama));
si('…la que tiene más registros primero, con sus conteos', g[0] && g[0].episodios[0].id === 'orig' && g[0].episodios[0].controles === 2 && g[0].episodios[0].eventos === 1 && g[0].episodios[1].controles === 1);
si('…con el nombre del RCE para reconocerla', g[0] && g[0].nombre === 'Paciente de prueba');

console.log('3 · simulacro');
const sim = vm.runInContext("coordMovilUnir({ token: 'tk-ok', origen: 'rce-pid-4-aaaa-bbbb', destino: 'orig', confirmar: false })", ctx);
si('cuenta lo que se movería', sim.ok && sim.data.controles === 1 && sim.data.escrito === false, sim.data);
si('…y no escribe nada', HOJAS.MOVIL_CONTROLES.filas.find(f => f[0] === 'c3')[1] === 'rce-pid-4-aaaa-bbbb' && !PROPS.MOVIL_REASIGNADOS);

console.log('4 · confirmar');
const conf = vm.runInContext("coordMovilUnir({ token: 'tk-ok', origen: 'rce-pid-4-aaaa-bbbb', destino: 'orig', confirmar: true })", ctx);
const c3 = HOJAS.MOVIL_CONTROLES.filas.find(f => f[0] === 'c3');
si('el control pasa al destino (columna y JSON)', conf.ok && c3[1] === 'orig' && JSON.parse(c3[3]).episodioId === 'orig');
si('nada se borra', total() === antes, { antes, despues: total() });
si('la estadía origen sale de MOVIL_EPISODIOS', !HOJAS.MOVIL_EPISODIOS.filas.some(f => f[1] === 'rce-pid-4-aaaa-bbbb'));
const ult = HOJAS.MOVIL_EPISODIOS.filas.filter(f => f[1] === 'orig').map(f => JSON.parse(f[3])).sort((a, b) => String(a.registradoEn).localeCompare(String(b.registradoEn))).pop();
si('la que queda toma la vía más reciente (ya no figura intubada), su ingreso original y el vínculo', ult.viaAereaActual === 'NATURAL' && ult.ingresadoEn === '2026-11-28T11:00:00.000Z' && ult.pidRce === 'pid-4-aaaa-bbbb', ult);
const reas = vm.runInContext('mov_leer("")', ctx).reasignados;
si('los celulares reciben la nota { de, a }', JSON.stringify(reas) === JSON.stringify([{ de: 'rce-pid-4-aaaa-bbbb', a: 'orig' }]), reas);
si('queda en la auditoría con la firma', auditorias.some(a => a.accion === 'COORD_MOVIL_UNIR' && a.firma === 'DMV'));
si('ya no quedan estadías partidas', vm.runInContext("coordMovilDuplicados({ token: 'tk-ok' })", ctx).data.grupos.length === 0);

console.log('5 · celular atrasado');
vm.runInContext("mov_agregarRegistros(mov_HOJAS.CONTROLES, [{ id: 'c9', episodioId: 'rce-pid-4-aaaa-bbbb', registradoEn: '2026-12-07T08:00:00.000Z' }])", ctx);
vm.runInContext("mov_agregarRegistros(mov_HOJAS.EPISODIOS, [{ id: 'rce-pid-4-aaaa-bbbb#2', episodioId: 'rce-pid-4-aaaa-bbbb', registradoEn: '2026-12-07T08:00:00.000Z', cama: 'UCI-04', activo: true }])", ctx);
si('un control que llega tarde con la estadía unida va al destino', HOJAS.MOVIL_CONTROLES.filas.find(f => f[0] === 'c9')[1] === 'orig');
si('…y la estadía unida no vuelve a aparecer', !HOJAS.MOVIL_EPISODIOS.filas.some(f => f[1] === 'rce-pid-4-aaaa-bbbb'));

console.log('6 · pacientes distintos');
const mal = vm.runInContext("coordMovilUnir({ token: 'tk-ok', origen: 'otro', destino: 'orig', confirmar: true })", ctx);
si('no une estadías de pacientes distintos', mal.ok === false && /no son del mismo paciente/.test(mal.error), mal.error);

console.log(fallos ? '\n❌ ' + fallos + ' FALLOS' : '\n✅ unir estadías: en orden');
process.exit(fallos ? 1 : 0);
