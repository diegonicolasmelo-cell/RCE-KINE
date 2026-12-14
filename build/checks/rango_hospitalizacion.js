// rango_hospitalizacion.js — NINGÚN DATO CLÍNICO FUERA DE LA HOSPITALIZACIÓN (Manuel, 14-dic-2026).
// La Pimáx de cinco camas era del paciente anterior. Piso = el TURNO en que ingresó (02:00 del 5 → Noche del 4);
// con solo la fecha, también la Noche del día anterior. Techo = egreso u hoy. Sin fecha de ingreso no se bloquea.
// Por la puerta real (api / pulseAtender), con datos inventados. Uso: node build/checks/rango_hospitalizacion.js
const fs = require('fs'), path = require('path');
const { api, DB, SIM, CONFIG } = require('../sim/sim_srv.js');
const pad = n => String(n).padStart(2, '0');
global.Utilities.formatDate = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
SIM.fecha = '2026-08-05'; SIM.hora = '10:00:00';
const fails = [];
const si = (l, c, d) => { console.log((c ? '✅ ' : '❌ ') + l + (d !== undefined ? ': ' + JSON.stringify(d) : '')); if (!c) fails.push(l); };
CONFIG.NUM_CAMAS = '18';
for (let i = DB.CAMAS_ESTADO.length + 1; i <= 18; i++) DB.CAMAS_ESTADO.push({ ID_CAMA: String(i), OCUPADA: false });
const cama = id => DB.CAMAS_ESTADO.find(c => String(c.ID_CAMA) === String(id));
const pone = (id, x) => Object.assign(cama(id), { OCUPADA: true, PATIENT_ID: 'pid-' + id, NOMBRE: 'Paciente ' + id, VIA_AEREA: 'TOT', SOPORTE: 'VM', MODO: 'CPAP/PS' }, x);
const evals = pid => (DB.EVALUACIONES || []).filter(e => e.PATIENT_ID === pid && e.ANULADA !== true);
const mide = (id, escala, total, fecha, turno, x) => api('EVAL_REGISTRAR', Object.assign({ idCama: String(id), escala, total, fecha, turno, firma: 'DMV' }, x), null);
const VAL = { MRC: '40', FSS: '20', PIM: '35', DINAMO: '18', CPAX: '25', PEM: '50', FEM: '200', ECO: '3', DEGLUCION: 'Normal' };
const foto = () => JSON.stringify([DB.CAMAS_ESTADO, DB.EVALUACIONES || [], DB.EVOLUCIONES, DB.TIMELINE || []]);

console.log('\n1 · Tarjeta, ingreso a las 02:00 del 5 (piso: Noche del 4)');
pone(1, { FECHA_INGRESO: '2026-08-05', TS_INGRESO: '2026-08-05 02:00' });
Object.keys(VAL).forEach(k => {
  const antes = foto();
  const r = mide(1, k, VAL[k], '2026-08-04', 'Dia');
  si(k + ' del Día del 4: se rechaza y no escribe nada', !r.ok && /anterior al ingreso/.test(r.error || '') && foto() === antes, r.error);
  si(k + ' de la Noche del 4: entra', mide(1, k, VAL[k], '2026-08-04', 'Noche').ok === true);
  si(k + ' del mismo día: entra', mide(1, k, VAL[k], '2026-08-05', 'Dia').ok === true);
});
let antes = foto();
let r = mide(1, 'MRC', '50', '2026-08-03', 'Noche', { anulaId: evals('pid-1').filter(e => e.ESCALA === 'MRC').pop().ID_EVAL });
si('«Corregir» hacia antes del ingreso: se rechaza y la medición vieja sigue vigente', !r.ok && foto() === antes);
si('fecha de mañana: se rechaza', !mide(1, 'MRC', '50', '2026-08-06', 'Dia').ok);
SIM.hora = '03:00:00';
si('de madrugada, la tarjeta sin fecha (hoy + turno Noche) entra', api('EVAL_REGISTRAR', { idCama: '1', escala: 'MRC', total: '41', firma: 'DMV' }, null).ok === true);
SIM.hora = '10:00:00';

console.log('\n2 · Solo fecha de ingreso, sin fecha, y hora puesta en otro día');
pone(2, { FECHA_INGRESO: '2026-08-05', TS_INGRESO: '' });
si('solo fecha: la Noche del día anterior pasa', mide(2, 'PIM', '30', '2026-08-04', 'Noche').ok === true);
si('solo fecha: el Día del día anterior no', !mide(2, 'PIM', '31', '2026-08-04', 'Dia').ok);
pone(3, { FECHA_INGRESO: '', TS_INGRESO: '' });
si('sin fecha de ingreso no se bloquea', mide(3, 'PIM', '30', '2026-07-20', 'Dia').ok === true);
pone(4, { FECHA_INGRESO: '2026-07-20', TS_INGRESO: '2026-08-05 09:30' });
si('hora de otro día que la fecha de ingreso: manda lo más temprano', mide(4, 'PIM', '30', '2026-08-01', 'Dia').ok === true);

console.log('\n3 · Después del egreso');
DB.ARCHIVO_PACIENTES = (DB.ARCHIVO_PACIENTES || []).concat([{ ID_ARCHIVO: 'a1', PATIENT_ID: 'pid-egr', FECHA_INGRESO: '2026-07-20', TS_INGRESO: '2026-07-20 10:00', FECHA_EGRESO: '2026-07-30' }]);
r = mide(5, 'MRC', '40', '2026-07-31', 'Dia', { patientId: 'pid-egr' });
si('egresado, al día siguiente del egreso: se rechaza', !r.ok && /posterior al egreso/.test(r.error || ''), r.error);
si('egresado, el mismo día del egreso: entra', mide(5, 'MRC', '40', '2026-07-30', 'Dia', { patientId: 'pid-egr' }).ok === true);

console.log('\n4 · La cama con la Pimáx del paciente anterior');
const sucia = { FECHA_INGRESO: '2026-08-03', TS_INGRESO: '2026-08-03 15:00', ULT_PIM: 22, ULT_PIM_FECHA: '2026-07-28', ULT_PIM_FIRMA: 'XXX',
  ULT_MRC: 30, ULT_MRC_FECHA: '2026-08-04', ULT_MRC_FIRMA: 'DMV', ULT_PS: 8, TS_DATOS_VA: '2026-07-29 10:00',
  FECHA_INICIO_SOPORTE: '2026-07-01', ULT_COOP: 'Cooperador' };
pone(6, sucia);
const t6 = (api('GET_TODAS_CAMAS', {}, null).data || []).find(c => String(c.ID_CAMA) === '6') || {};
si('tablero: la PIM ajena no se muestra', t6.ULT_PIM === '' && t6.ULT_PIM_FECHA === '' && t6.ULT_PIM_FIRMA === '', [t6.ULT_PIM, t6.ULT_PIM_FECHA]);
si('tablero: la MRC propia sí', String(t6.ULT_MRC) === '30');
const c6 = global.obtenerCama('6').data;
si('abrir la cama: tampoco', c6.ULT_PIM === '' && c6.TS_DATOS_VA === '');
si('censo del celular: TS_DATOS_VA del anterior no viaja', global._kaptusCenso([6])[0].tsDatosVa === '');
si('leer no escribe', cama(6).ULT_PIM === 22 && cama(6).ULT_PIM_FECHA === '2026-07-28' && cama(6).TS_DATOS_VA === '2026-07-29 10:00');
const src = f => fs.readFileSync(path.join(__dirname, '..', '..', 'v2', f), 'utf8');
['svc_camas.gs', 'svc_entrega.gs', 'svc_auditoria.gs', 'svc_notificaciones.gs', 'svc_kaptus.gs', 'svc_evoluciones.gs'].forEach(f =>
  si(f + ' lee el espejo por _espejoVigente_', /_espejoVigente_\(/.test(src(f))));
si('una PIM nueva sí se ve', mide(6, 'PIM', '45', '2026-08-04', 'Dia').ok === true && String(global.obtenerCama('6').data.ULT_PIM) === '45');
// Una fila propia FUERA de rango (fecha futura, de antes de esta regla) no gana ni bloquea.
DB.EVALUACIONES.push({ ID_EVAL: 'raro', PATIENT_ID: 'pid-6', ID_CAMA: '6', FECHA: '2026-09-01', TURNO: 'Dia', ESCALA: 'PIM', TOTAL: '9', ANULADA: false, TIMESTAMP: '2026-08-01 10:00:00' });
mide(6, 'PIM', '46', '2026-08-05', 'Dia');
si('una medición fuera de rango no bloquea el espejo de la nueva', String(cama(6).ULT_PIM) === '46', cama(6).ULT_PIM);

console.log('\n5 · Evolución');
const evo = (id, fecha, turno, x) => Object.assign({ idCama: String(id), turnoKey: fecha + '-' + turno, FECHA: fecha, TURNO: turno, PAC_NOMBRE: 'Paciente ' + id,
  VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'CPAP/PS', VENT_PS: 8, VENT_FR: 16, VENT_PEEP: 8, VENT_FIO2: 50, SED_TIPO: 'Escalón 2', SED_SAS: '2',
  HEMO_ESTADO: 'Estable', PLAN_PLANES: 'Protección pulmonar', PLAN_FIRMA_KINE: 'DMV' }, x);
pone(7, { FECHA_INGRESO: '2026-08-05', TS_INGRESO: '2026-08-05 02:00', ULT_PIM: 22, ULT_PIM_FECHA: '2026-07-28', ULT_PIM_FIRMA: 'XXX' });
antes = foto();
r = api('GUARDAR_EVOLUCION', evo(7, '2026-08-04', 'Dia', { EVAL_T_PIM: 40 }), null);
si('con una PIM de antes del ingreso: se rechaza, lo dice y no escribe nada', !r.ok && /Pimáx.*anterior al ingreso/.test(r.error || '') && foto() === antes, r.error);
r = api('GUARDAR_EVOLUCION', evo(7, '2026-08-04', 'Dia', { MUE_REALIZADAS: true }), null);
si('con una toma de cultivo de antes del ingreso: igual', !r.ok && /Cultivo/.test(r.error || ''));
r = api('GUARDAR_EVOLUCION', evo(7, '2026-08-04', 'Noche'), null);
si('la Noche del ingreso, sin medir: guarda', r.ok === true, r.error);
si('…y no arrastra la PIM del anterior', String(cama(7).ULT_PIM || '') === '', cama(7).ULT_PIM);
r = api('GUARDAR_EVOLUCION', evo(7, '2026-08-05', 'Dia', { EVAL_T_PIM: 40 }), null);
si('la PIM del turno entra a la serie y a la cama', r.ok === true && String(cama(7).ULT_PIM) === '40' && evals('pid-7').length === 1, r.error);
Object.assign(cama(8), { OCUPADA: true, PATIENT_ID: 'pid-8', NOMBRE: 'Paciente 8', FECHA_INGRESO: '', TS_INGRESO: '' });
SIM.hora = '22:30:00';
r = api('GUARDAR_EVOLUCION', evo(8, '2026-08-05', 'Dia', { EVAL_T_MRC: 44 }), null);
si('sin fecha de ingreso, el turno Día escrito a las 22:30 no pierde su MRC', r.ok === true && evals('pid-8').length === 1 && String(cama(8).ULT_MRC) === '44', [r.error, cama(8).TS_INGRESO]);
SIM.hora = '10:00:00';

console.log('\n6 · Celular');
DB.KINESIOLOGOS = (DB.KINESIOLOGOS || []).concat([{ FIRMA: 'DMV', NOMBRE: 'Kine de prueba', EMAIL: 'kine.prueba@demo.cl', ACTIVO: true }]);
global.PropertiesService.getScriptProperties().setProperty('KAPTUS_SERVIDOR_TOKEN', 'llave'); CONFIG.KAPTUS_ENLACE_ACTIVO = 'TRUE';
const manda = items => global.pulseAtender({ accion: 'desdeKaptus', token: 'llave', items });
const ev = (id, hora, codigo, datos, x) => Object.assign({ id, tipo: 'EVENTO', evento: codigo, cama: 9, pid: 'pid-9', horaToma: hora, autor: 'kine.prueba@demo.cl', datos }, x);
pone(9, { FECHA_INGRESO: '2026-08-05', TS_INGRESO: '2026-08-05 02:00', ULT_PIM: 22, ULT_PIM_FECHA: '2026-08-20' });
const mot = x => ((x.rechazados || [])[0] || {}).motivo || '';
const kev = id => (DB.KAPTUS_EVENTOS || []).find(x => x.ID_EVENTO === id);
si('escala del Día del 4 con la estadía: ANTES_DEL_INGRESO y sin fila', mot(manda([ev('ev-pim-001', '2026-08-04 15:00', 'EVALUACION', { escala: 'PIM', total: 50 })])) === 'ANTES_DEL_INGRESO' && !kev('ev-pim-001'));
si('escala de la Noche del 4 (23:00, ingreso escrito 02:00): entra', (manda([ev('ev-pim-002', '2026-08-04 23:00', 'EVALUACION', { escala: 'PIM', total: 51 })]).recibidos || [])[0] === 'ev-pim-002');
si('…y gana al resto fuera de rango de la cama', String(cama(9).ULT_PIM) === '51', cama(9).ULT_PIM);
si('corregir su hora a antes del ingreso: se rechaza y no la mueve', mot(manda([ev('ev-corr-01', '2026-08-05 09:00', 'CORRECCION', { corrige: 'ev-pim-002', en: '2026-08-04 10:00' })])) === 'ANTES_DEL_INGRESO' && kev('ev-pim-002').HORA === '2026-08-04 23:00');
si('reenvío de la que ya entró: se confirma', (manda([ev('ev-pim-002', '2026-08-04 23:00', 'EVALUACION', { escala: 'PIM', total: 51 })]).recibidos || [])[0] === 'ev-pim-002');
Object.assign(cama(9), { TS_INGRESO: '2026-08-04 14:00', FECHA_INGRESO: '2026-08-04' });
si('corregida la hora de ingreso, el reenvío de la rechazada entra', (manda([ev('ev-pim-001', '2026-08-04 15:00', 'EVALUACION', { escala: 'PIM', total: 50 })]).recibidos || [])[0] === 'ev-pim-001');

console.log('\n7 · Coordinación y mantención');
global.coordExigirSesion = () => ({ ok: true, firma: 'MCC' });
pone(10, { FECHA_INGRESO: '2026-08-01', TS_INGRESO: '2026-08-01 10:00' });
mide(10, 'MRC', '40', '2026-08-02', 'Dia'); mide(10, 'FSS', '20', '2026-08-04', 'Dia');
const n10 = evals('pid-10').length;
r = api('COORD_CORREGIR', { token: 'x', patientId: 'pid-10', cambios: { FECHA_INGRESO: '2026-08-03' }, horas: { FECHA_INGRESO: '10:00' } }, null);
si('correr el ingreso avisa cuántas quedan fuera y no borra nada', r.ok && r.data.fueraDeRango === 1 && evals('pid-10').length === n10, r.ok ? r.data.fueraDeRango : r.error);
si('la pantalla muestra ese aviso', /r\.fueraDeRango/.test(src('index.html')));
if (typeof global.revisarEspejoFueraDeRango !== 'function') si('existe la rutina de mantención', false);
else {
  pone(11, sucia); pone(12, Object.assign({}, sucia, { OCUPADA: false }));
  antes = JSON.stringify(DB.CAMAS_ESTADO);
  const l = global.revisarEspejoFueraDeRango(), l11 = l.find(x => x.cama === '11') || {};
  si('lista cama y campos, sin escribir', JSON.stringify(DB.CAMAS_ESTADO) === antes && (l11.campos || []).join() === 'TS_DATOS_VA,ULT_PIM,ULT_PIM_FECHA,ULT_PIM_FIRMA', l11);
  si('la cama libre no entra (la barre limpiarRestosCamasLibres)', !l.some(x => x.cama === '12'));
  const props = global.PropertiesService.getScriptProperties();
  if (!props.deleteProperty) props.deleteProperty = k => props.setProperty(k, '');
  props.setProperty('LIMPIAR_ESPEJO_RANGO', 'CONFIRMO');
  global.revisarEspejoFueraDeRango();
  const aud = DB.AUDIT_LOG.filter(a => a.accion === 'LIMPIAR_ESPEJO_RANGO' && a.idEntidad === '11');
  si('con el segundo paso limpia solo lo ajeno y deja auditoría sin paciente', cama(11).ULT_PIM === '' && cama(11).ULT_MRC === 30 && aud.length === 1 && !/pid-|Paciente/.test(JSON.stringify(aud)), aud[0]);
  si('el permiso se gasta en una corrida', String(props.getProperty('LIMPIAR_ESPEJO_RANGO') || '') === '');
}

if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
console.log('\n✅ Nada fuera de la hospitalización');
