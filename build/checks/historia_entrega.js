// historia_entrega.js — Guardia de la «Historia para la entrega» (RCE by Kaptus,
// 22-nov-2026). Fija las reglas que decidió Diego:
//   1. Se guarda SIN nombre ni RUT: el RCE los reemplaza por «Paciente».
//   2. Hasta 600 letras y con firma; texto vacío la borra.
//   3. Es del episodio: viaja en el traslado a cama vacía y se borra al egreso.
//   4. La puerta para Kaptus exige la llave del enlace y el interruptor, y solo
//      entrega camas ocupadas con historia.
// Uso: node build/checks/historia_entrega.js
const { api, DB, SIM, CONFIG } = require('../sim/sim_srv.js');

const fails = [];
const eq = (l, g, w) => { const okk = JSON.stringify(g) === JSON.stringify(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g)); if (!okk) { fails.push(l); console.log('   esperado: ' + JSON.stringify(w)); } };
const si = (l, c, d) => { console.log((c ? '✅' : '❌') + ' ' + l + (d !== undefined ? ': ' + JSON.stringify(d) : '')); if (!c) fails.push(l); };

const pad = n => String(n).padStart(2, '0');
const _h = new Date();
SIM.fecha = _h.getFullYear() + '-' + pad(_h.getMonth() + 1) + '-' + pad(_h.getDate());
SIM.hora = '10:00:00';
global.Utilities.formatDate = (d, tz, f) => {
  if (f !== 'yyyy-MM-dd') throw new Error('sim: formatDate ' + f);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
};
CONFIG.NUM_CAMAS = '18';
for (let i = DB.CAMAS_ESTADO.length + 1; i <= 18; i++) DB.CAMAS_ESTADO.push({ ID_CAMA: String(i), OCUPADA: false });
const cama = id => DB.CAMAS_ESTADO.find(c => String(c.ID_CAMA) === String(id));
Object.assign(cama(5), { OCUPADA: true, PATIENT_ID: 'pid-5', NOMBRE: 'Juan Ficticio Soto', RUT: '11.111.111-1', VIA_AEREA: 'TOT', SOPORTE: 'VM' });
Object.assign(cama(6), { OCUPADA: false, PATIENT_ID: '' });
const G = d => api('GUARDAR_HISTORIA_ENTREGA', d, null);

console.log('\n1 · Sin nombre ni RUT');
let r = G({ idCama: '5', firma: 'mcc', texto: 'Juan Ficticio Soto, 11.111.111-1, 64 años.\n- HTA, DM2\n- Juan ingresa por neumonía grave' });
si('guarda', r.ok, r.error);
const t = cama(5).HISTORIA_ENTREGA;
si('sin el nombre', !/Juan|Ficticio|Soto/i.test(t), t);
si('sin el RUT', !/11\.111\.111/.test(t), t);
si('dice «Paciente»', /Paciente/.test(t), t);
si('conserva el punteo', /\n- HTA, DM2/.test(t), t);
eq('firma en mayúsculas', cama(5).HISTORIA_FIRMA, 'MCC');
eq('fecha de hoy', cama(5).HISTORIA_FECHA, SIM.fecha);

console.log('\n2 · Tope, firma y borrar');
eq('más de 600 letras se rechaza', G({ idCama: '5', firma: 'MCC', texto: 'x'.repeat(601) }).ok, false);
eq('sin firma se rechaza', G({ idCama: '5', firma: '', texto: 'algo' }).ok, false);
eq('cama vacía se rechaza', G({ idCama: '6', firma: 'MCC', texto: 'algo' }).ok, false);

console.log('\n3 · La puerta para Kaptus');
const P = c => global.pulseAtender(c);
const PROPS = global.PropertiesService.getScriptProperties();
eq('sin llave, apagada', P({ accion: 'historiasEntrega', token: 'x', camas: [5] }).error, 'ENLACE_APAGADO');
PROPS.setProperty('KAPTUS_SERVIDOR_TOKEN', 'llave-enlace');
CONFIG.KAPTUS_ENLACE_ACTIVO = 'TRUE';
eq('llave equivocada', P({ accion: 'historiasEntrega', token: 'otra', camas: [5] }).error, 'TOKEN_INVALIDO');
r = P({ accion: 'historiasEntrega', token: 'llave-enlace', camas: [5, 6, 7] });
eq('solo la cama ocupada con historia', (r.historias || []).map(h => h.cama), [5]);
si('sin nombre ni RUT en lo que sale', !/Juan|11\.111/.test(JSON.stringify(r)));

console.log('\n4 · Del episodio: traslado y egreso');
r = api('MOVER_CAMA_VACIA', { idOrigen: '5', idDestino: '6' }, null);
if (!r || r.ok === false) r = global.moverACamaVacia('5', '6', {});
si('el traslado funcionó', r && r.ok !== false, r && r.error);
si('la historia viaja con el paciente', /Paciente/.test(cama(6).HISTORIA_ENTREGA || ''), cama(6).HISTORIA_ENTREGA);
eq('la cama de origen queda sin historia', cama(5).HISTORIA_ENTREGA || '', '');
global._limpiarCamaInterno('6');
eq('al liberar la cama se borra', cama(6).HISTORIA_ENTREGA || '', '');

console.log('\n5 · Aviso de datos personales (en la pantalla del RCE)');
{
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'v2', 'index.html'), 'utf8');
  const i = src.indexOf('const _HIST_PERSONALES'), j = src.indexOf('async function historiaGuardar');
  si('el aviso existe en la pantalla', i > 0 && j > i);
  const detectar = new Function(src.slice(i, j) + '; return historiaDatosPersonales;')();
  eq('dirección y teléfono', detectar('Vive en calle Los Aromos 123, fono 912345678'), ['dirección o lugar donde vive', 'teléfono']);
  eq('familiar con nombre (forma directa)', detectar('Lo visita su hija Carla'), ['nombre de un familiar']);
  eq('previsión y ficha', detectar('Fonasa B. Ficha 445566'), ['previsión', 'número de ficha']);
  eq('una historia clínica no avisa', detectar('64 años, HTA y DM2. Neumonía grave, SDRA moderado, prono desde el 18-11.'), []);
}

if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
console.log('\n✅ Historia para la entrega: todo en orden');
