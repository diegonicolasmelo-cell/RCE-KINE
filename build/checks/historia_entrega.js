// historia_entrega.js — Guardia de la «Historia para la entrega» (RCE by Kaptus,
// 22-nov-2026). Fija las reglas que decidió Diego:
//   1. Se guarda SIN nombre ni RUT: el RCE los reemplaza por «Paciente».
//   2. Texto libre: hasta 20 000 letras (29-nov-2026, «mil es muy poco»); la firma no se pide (la pone el PC); texto vacío la borra.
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
{ const antes = cama(5).HISTORIA_ENTREGA;
  eq('5000 letras se aceptan (texto libre, ya no hay tope de 1000)', G({ idCama: '5', firma: 'MCC', texto: 'x'.repeat(5000) }).ok, true);
  cama(5).HISTORIA_ENTREGA = antes; }
eq('más de 20000 se rechaza (protege la celda)', G({ idCama: '5', firma: 'MCC', texto: 'x'.repeat(20001) }).ok, false);
{ const antes = cama(5).HISTORIA_ENTREGA, fAntes = cama(5).HISTORIA_FIRMA;
  eq('sin firma se guarda igual (no se pide)', G({ idCama: '5', firma: '', texto: 'algo' }).ok, true);
  cama(5).HISTORIA_ENTREGA = antes; cama(5).HISTORIA_FIRMA = fAntes; }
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
si('la historia sale sin nombre ni RUT', !/Juan|11\.111/.test(JSON.stringify(r.historias)));
// 24-nov-2026 (Diego: «dejemos que todos vean el nombre por mientras»): nombre y edad van APARTE,
// nunca el RUT, y se apagan con CONFIG.KAPTUS_NOMBRES_CELULAR = FALSE.
Object.assign(cama(5), { NOMBRE: 'Juan Ficticio Soto', EDAD: 64, RUT: '11.111.111-1' });
r = P({ accion: 'historiasEntrega', token: 'llave-enlace', camas: [5, 6] });
eq('nombre y edad de la cama ocupada', r.pacientes, [{ cama: 5, nombre: 'Juan Ficticio Soto', edad: 64 }]);
si('sin Synapse ni cobas configurados, el RUT no sale', !/11\.111/.test(JSON.stringify(r)));
// 28-nov-2026 (Diego: «cobas y Synapse copian el RUT que alimentamos al RCE»): con una de las dos direcciones
// en CONFIG, el RUT viaja en su campo, NUNCA en la historia, y se apaga con CONFIG.KAPTUS_RUT_CELULAR.
CONFIG.SYNAPSE_URL = 'https://visor.ejemplo/';
r = P({ accion: 'historiasEntrega', token: 'llave-enlace', camas: [5, 6] });
eq('con Synapse, el RUT va en su campo', r.pacientes, [{ cama: 5, nombre: 'Juan Ficticio Soto', edad: 64, rut: '11.111.111-1' }]);
eq('y las direcciones viajan con él', r.enlaces, { synapse: 'https://visor.ejemplo/', lis: '' });
si('la historia sigue sin el RUT', !/11\.111/.test(JSON.stringify(r.historias)));
CONFIG.KAPTUS_RUT_CELULAR = 'FALSE';
r = P({ accion: 'historiasEntrega', token: 'llave-enlace', camas: [5] });
si('con KAPTUS_RUT_CELULAR apagado, el RUT no sale', !/11\.111/.test(JSON.stringify(r)) && !r.enlaces);
CONFIG.KAPTUS_RUT_CELULAR = 'TRUE'; CONFIG.SYNAPSE_URL = '';
CONFIG.KAPTUS_NOMBRES_CELULAR = 'FALSE';
eq('con el interruptor apagado, sin nombres', P({ accion: 'historiasEntrega', token: 'llave-enlace', camas: [5] }).pacientes, []);
CONFIG.KAPTUS_NOMBRES_CELULAR = 'TRUE';

console.log('\n3b · El pendiente y el plan de la última evolución viajan con la historia');
DB.EVOLUCIONES = DB.EVOLUCIONES || [];
DB.EVOLUCIONES.push({ ID_EVOLUCION: 'e1', ID_CAMA: '5', PATIENT_ID: 'pid-5', TURNO_KEY: SIM.fecha + '-Dia', PLAN_PENDIENTES: JSON.stringify(['Rx tórax control 18:00', 'Llamar a Juan']), PLAN_PLANES: 'Progresar PS a 6' });
r = P({ accion: 'historiasEntrega', token: 'llave-enlace', camas: [5] });
const h5 = (r.historias || [])[0] || {};
eq('trae los pendientes (sin el nombre)', h5.pendientes, ['Rx tórax control 18:00', 'Llamar a Paciente']);
eq('trae el plan', h5.plan, 'Progresar PS a 6');

console.log('\n3c · Identificación sin abrir el formulario (v7.15)');
const evoAntes = JSON.stringify(DB.EVOLUCIONES);
r = api('GUARDAR_IDENTIFICACION', { idCama: '5', nombre: 'Juana Prueba Real', rut: '', edad: '70', sexo: 'F', diagnostico: 'Neumonía' }, null);
si('guarda', r.ok, r.error);
eq('cambia solo la identificación de la cama', [cama(5).NOMBRE, cama(5).EDAD, cama(5).SEXO, cama(5).DIAGNOSTICO], ['Juana Prueba Real', 70, 'F', 'Neumonía']);
si('no toca ninguna evolución', JSON.stringify(DB.EVOLUCIONES) === evoAntes);
eq('un RUT inválido se rechaza', api('GUARDAR_IDENTIFICACION', { idCama: '5', nombre: 'X', rut: '12.345.678-0' }, null).ok, false);
eq('sin nombre se rechaza', api('GUARDAR_IDENTIFICACION', { idCama: '5', nombre: '' }, null).ok, false);
// 16-dic-2026: la talla también se corrige aquí, y con ella el peso ideal (Devine).
r = api('GUARDAR_IDENTIFICACION', { idCama: '5', nombre: 'Juana Prueba Real', edad: '70', sexo: 'F', diagnostico: 'Neumonía', talla: '160' }, null);
si('corrige la talla', r.ok, r.error);
eq('talla y peso ideal en la cama', [cama(5).TALLA_CM, cama(5).PESO_IDEAL_KG], [160, 52.4]);
eq('la respuesta trae talla y peso ideal', [r.data.talla, r.data.pesoIdeal], [160, 52.4]);
r = api('GUARDAR_IDENTIFICACION', { idCama: '5', nombre: 'Juana Prueba Real', sexo: 'M', diagnostico: 'Neumonía', talla: '' }, null);
eq('talla vacía no la borra; cambiar el sexo recalcula el peso ideal', [cama(5).TALLA_CM, cama(5).PESO_IDEAL_KG], [160, 56.9]);
eq('una talla fuera de rango se rechaza', api('GUARDAR_IDENTIFICACION', { idCama: '5', nombre: 'X', talla: '17' }, null).ok, false);
eq('la talla rechazada no se escribe', cama(5).TALLA_CM, 160);

console.log('\n3d · KTR: cada control de Kaptus del turno cuenta como una');
DB.KAPTUS_CONTROLES = DB.KAPTUS_CONTROLES || [];
// Cada control con su hora (8-dic-2026: dos copias idénticas del toque doble cuentan una sola atención).
['k1', 'k2', 'k3', 'k4'].forEach((id, i) => DB.KAPTUS_CONTROLES.push({ ID_CONTROL: id, PATIENT_ID: 'pid-5', TURNO_KEY: SIM.fecha + '-Dia', HORA_TOMA: SIM.fecha + ' 1' + i + ':00', ESTADO: 'vigente' }));
DB.KAPTUS_CONTROLES.push({ ID_CONTROL: 'k5', PATIENT_ID: 'pid-5', TURNO_KEY: SIM.fecha + '-Noche', ESTADO: 'vigente' });
eq('4 controles en el turno de día', global.kaptusControlesDelTurno('pid-5', SIM.fecha + '-Dia'), 4);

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
