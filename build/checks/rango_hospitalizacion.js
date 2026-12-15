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
  si(f + ' lee el espejo por _espejoVigente_', /_espejos?Vigentes?_\(/.test(src(f))));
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
  si('lista cama y campos, sin escribir', JSON.stringify(DB.CAMAS_ESTADO) === antes && (l11.campos || []).join() === 'TS_DATOS_VA,ULT_PIM,ULT_PIM_FECHA,ULT_PIM_FIRMA,ULT_COOP,ULT_PS', l11);
  si('la cama libre no entra (la barre limpiarRestosCamasLibres)', !l.some(x => x.cama === '12'));
  const props = global.PropertiesService.getScriptProperties();
  if (!props.deleteProperty) props.deleteProperty = k => props.setProperty(k, '');
  props.setProperty('LIMPIAR_ESPEJO_RANGO', 'CONFIRMO');
  global.revisarEspejoFueraDeRango();
  const aud = DB.AUDIT_LOG.filter(a => a.accion === 'LIMPIAR_ESPEJO_RANGO' && a.idEntidad === '11');
  si('con el segundo paso limpia solo lo ajeno y deja auditoría sin paciente', cama(11).ULT_PIM === '' && cama(11).ULT_MRC === 30 && aud.length === 1 && !/pid-|Paciente/.test(JSON.stringify(aud)), aud[0]);
  si('el permiso se gasta en una corrida', String(props.getProperty('LIMPIAR_ESPEJO_RANGO') || '') === '');
}


console.log('\n8 · La hora de ingreso nunca queda en el futuro, y lo propio vuelve (revisión H1)');
const tab = id => (api('GET_TODAS_CAMAS', {}, null).data || []).find(c => String(c.ID_CAMA) === String(id)) || {};
const libre = id => Object.keys(cama(id)).forEach(k => { if (k !== 'ID_CAMA') cama(id)[k] = k === 'OCUPADA' ? false : ''; });
const ING = { ES_INGRESO: true, PAC_FECHA_INGRESO: '2026-08-05', PAC_HORA_INGRESO: '23:00' };
for (const k of [13, 14, 15, 16, 17, 18]) libre(k);
SIM.hora = '02:30:00';
pone(13, { FECHA_INGRESO: '', TS_INGRESO: '' });
r = api('GUARDAR_EVOLUCION', evo(13, '2026-08-04', 'Noche', Object.assign({ EVAL_T_MRC: 44 }, ING)), null);
si('«23:00» escrita a las 02:30: es del día anterior, con su fecha y con aviso', r.ok && /anoche/.test(r.data.avisoIngreso) && cama(13).TS_INGRESO === '2026-08-04 23:00' && cama(13).FECHA_INGRESO === '2026-08-04', [r.error, cama(13).TS_INGRESO, cama(13).FECHA_INGRESO]);
SIM.hora = '11:00:00';
si('…y el Día siguiente no se bloquea', mide(13, 'FSS', '20', '2026-08-05', 'Dia').ok === true && String(cama(13).ULT_MRC) === '44');
SIM.hora = '02:30:00';
pone(14, { FECHA_INGRESO: '2026-08-05', TS_INGRESO: '2026-08-05 02:10', ULT_MRC: '' });
mide(14, 'MRC', '44', '2026-08-04', 'Noche');
r = api('GUARDAR_EVOLUCION', evo(14, '2026-08-04', 'Noche', { PAC_HORA_INGRESO: '23:00' }), null);
si('cambio de hora a 23:00 pasada la medianoche: día anterior, y la MRC propia sigue', r.ok && cama(14).TS_INGRESO === '2026-08-04 23:00' && String(cama(14).ULT_MRC) === '44', [r.error, cama(14).TS_INGRESO, cama(14).ULT_MRC]);
Object.assign(cama(14), { FECHA_INGRESO: '2026-08-05', TS_INGRESO: '2026-08-05 02:10' });
r = api('GUARDAR_EVOLUCION', evo(14, '2026-08-04', 'Noche', { PAC_HORA_INGRESO: '02:45' }), null);
si('minutos adelante (reloj corrido) no resta un día', r.ok && cama(14).TS_INGRESO === '2026-08-05 02:30', cama(14).TS_INGRESO);
SIM.hora = '11:00:00';
pone(15, { FECHA_INGRESO: '2026-08-05', TS_INGRESO: '2026-08-05 23:00' });
si('un ingreso futuro YA guardado no sirve de piso: la FSS del Día entra', mide(15, 'FSS', '20', '2026-08-05', 'Dia').ok === true);
r = api('GUARDAR_EVOLUCION', evo(15, '2026-08-05', 'Dia', { EVAL_T_MRC: 41 }), null);
si('…la evolución también, y de día no se adivina otra fecha', r.ok && cama(15).TS_INGRESO === '2026-08-05 23:00' && cama(15).FECHA_INGRESO === '2026-08-05' && String(cama(15).ULT_MRC) === '41', [r.error, cama(15).TS_INGRESO]);
antes = foto();
r = api('GUARDAR_EVOLUCION', evo(15, '2026-08-05', 'Dia', { ES_INGRESO: true, PAC_FECHA_INGRESO: '2026-08-05', PAC_HORA_INGRESO: '14:00' }), null);
si('a las 11:00, «14:00» se rechaza con su mensaje y sin escribir nada (N2)', !r.ok && /queda en el futuro/.test(r.error || '') && foto() === antes, r.error);
r = api('GUARDAR_EVOLUCION', evo(15, '2026-08-05', 'Dia', { ES_INGRESO: true, PAC_FECHA_INGRESO: '2026-08-07', PAC_HORA_INGRESO: '10:00' }), null);
si('pasado mañana: igual', !r.ok && /queda en el futuro/.test(r.error || '') && foto() === antes, r.error);
libre(16);
const ing16 = h => api('INGRESAR_PACIENTE', { idCama: '16', nombre: 'Prueba Dieciseis', edad: 50, sexo: 'M', talla: 170, diagnostico: 'x', fechaIngreso: '2026-08-05', horaIngreso: h, firmaKine: 'DMV' }, null);
r = ing16('14:00');
si('ingreso directo a una hora futura: se rechaza y la cama sigue libre', !r.ok && /queda en el futuro/.test(r.error || '') && cama(16).OCUPADA === false, r.error);
SIM.hora = '02:30:00';
r = ing16('08:00');
si('de madrugada, «08:00» tampoco es de ayer: se rechaza', !r.ok && cama(16).OCUPADA === false, r.error);
r = ing16('23:00');
si('ingreso directo: tampoco queda en el futuro', r.ok && cama(16).TS_INGRESO === '2026-08-04 23:00' && cama(16).FECHA_INGRESO === '2026-08-04', [r.error, cama(16).TS_INGRESO]);
SIM.hora = '11:00:00';
pone(17, { FECHA_INGRESO: '2026-08-04', TS_INGRESO: '2026-08-04 10:00' });
mide(17, 'MRC', '44', '2026-08-04', 'Dia'); mide(17, 'DINAMO', '18', '2026-08-04', 'Dia');
manda([ev('ev-h1-001', '2026-08-04 12:00', 'EVALUACION', { escala: 'PIM', total: 33 }, { cama: 17, pid: 'pid-17' })]);
Object.assign(cama(17), { FECHA_INGRESO: '2026-08-05', TS_INGRESO: '2026-08-05 09:30', ULT_MRC: '', ULT_MRC_FECHA: '', ULT_MRC_FIRMA: '', ULT_PIM: '', ULT_PIM_FECHA: '', ULT_DINAMO: '' });
const corrige = (pid, f, h) => api('COORD_CORREGIR', { token: 'x', patientId: pid, cambios: { FECHA_INGRESO: f }, horas: { FECHA_INGRESO: h } }, null);
r = corrige('pid-17', '2026-08-04', '10:00');
si('corregido el ingreso en Coordinación, vuelven MRC, dinamometría y la PIM del celular', r.ok && String(cama(17).ULT_MRC) === '44' && cama(17).ULT_MRC_FECHA === '2026-08-04' && String(cama(17).ULT_DINAMO) === '18' && String(cama(17).ULT_PIM) === '33', [cama(17).ULT_MRC, cama(17).ULT_DINAMO, cama(17).ULT_PIM]);
si('Coordinación no puede dejarlo en el futuro', !corrige('pid-17', '2026-08-05', '23:00').ok && cama(17).TS_INGRESO === '2026-08-04 10:00');
let nAud = DB.AUDIT_LOG.length; antes = JSON.stringify(cama(17));
r = corrige('pid-17', '2026-08-04', '10:00');
si('misma fecha y misma hora: nada que cambiar', r.ok && r.data.sinCambios === true && JSON.stringify(cama(17)) === antes && DB.AUDIT_LOG.length === nAud);
r = corrige('pid-17', '2026-08-04', '22:00');
const m17 = JSON.parse(cama(17).CORRECCIONES_JSON || '[]').pop() || {};
si('SOLO la hora: se corrige con marca, auditoría y aviso de lo que queda fuera (N1)', r.ok && cama(17).TS_INGRESO === '2026-08-04 22:00' && m17.c === 'FECHA_INGRESO' && m17.a === '2026-08-04 10:00' && m17.n === '2026-08-04 22:00' &&
  DB.AUDIT_LOG.length === nAud + 1 && r.data.fueraDeRango === 3, [cama(17).TS_INGRESO, m17, r.ok && r.data.fueraDeRango]);
Object.assign(cama(17), { ULT_MRC: '', ULT_MRC_FECHA: '' });
r = corrige('pid-17', '2026-08-04', '10:30');
si('…y al volverla atrás, el espejo se rehace', r.ok && String(cama(17).ULT_MRC) === '44', cama(17).ULT_MRC);
si('la pantalla manda la corrección de solo la hora y nombra TURNO_INGRESO', /c\.campo==='FECHA_INGRESO' && h\.value!==/.test(src('index.html')) && /TURNO_INGRESO:/.test(src('index.html')));

console.log('\n9 · Espejos sin fecha (H2)');
pone(18, { FECHA_INGRESO: '2026-08-04', TS_INGRESO: '2026-08-04 10:00', ULT_DINAMO: 31, ULT_COOP: 'Cooperador', ULT_PS: 8, ULTIMO_TURNO_KEY: '' });
si('dinamometría, cooperación y PS del anterior: no se muestran', tab(18).ULT_DINAMO === '' && tab(18).ULT_COOP === '' && tab(18).ULT_PS === '' && global.obtenerCama('18').data.ULT_DINAMO === '', [tab(18).ULT_DINAMO, tab(18).ULT_COOP, tab(18).ULT_PS]);
si('…ni en la entrega', !/Dinamo 31/.test(JSON.stringify(global.obtenerEntregaTurno(['18'], '2026-08-05', 'Dia'))));
si('…y leer no escribe', cama(18).ULT_DINAMO === 31 && cama(18).ULT_PS === 8);
let l18 = (global.revisarEspejoFueraDeRango().find(x => x.cama === '18') || {}).campos || [];
si('la mantención los lista', ['ULT_COOP', 'ULT_DINAMO', 'ULT_PS'].every(k => l18.indexOf(k) !== -1), l18);
cama(18).ULTIMO_TURNO_KEY = '2026-08-04-Dia';
l18 = (global.revisarEspejoFueraDeRango().find(x => x.cama === '18') || {}).campos || [];
si('con un turno propio que no los midió, la mantención igual los lista', l18.length === 3, l18);
r = api('GUARDAR_EVOLUCION', evo(18, '2026-08-05', 'Dia', { VENT_PS: '', VENT_MODO: 'ACVC' }), null);
si('al guardar, lo heredado sin registro propio se vacía', r.ok && !cama(18).ULT_DINAMO && !cama(18).ULT_COOP && !cama(18).ULT_PS, [r.error, cama(18).ULT_DINAMO, cama(18).ULT_COOP, cama(18).ULT_PS]);
mide(18, 'DINAMO', '19', '2026-08-05', 'Dia');
api('GUARDAR_EVOLUCION', evo(18, '2026-08-05', 'Dia', { SED_COOPERACION: 'Cooperador', VENT_PS: 9 }), null);
SIM.hora = '22:00:00';
r = api('GUARDAR_EVOLUCION', evo(18, '2026-08-05', 'Noche', { VENT_PS: '', VENT_MODO: 'ACVC' }), null);
si('lo propio se sigue heredando y mostrando', r.ok && String(tab(18).ULT_DINAMO) === '19' && tab(18).ULT_COOP === 'Cooperador' && String(tab(18).ULT_PS) === '9', [tab(18).ULT_DINAMO, tab(18).ULT_COOP, tab(18).ULT_PS]);
const leerDe = global.repoLeerTodos; let nEv = 0;
pone(17, { ULT_DINAMO: 18 });
global.repoLeerTodos = function (h) { if (h === 'EVALUACIONES') nEv++; return leerDe.apply(null, arguments); };
tab(18); global.repoLeerTodos = leerDe;
si('el tablero lee la serie a lo más una vez para todas las camas', nEv <= 1, nEv);

console.log('\n10 · El turno de la evolución de ingreso fija el piso (H3)');
SIM.hora = '21:15:00';
const ING2 = { ES_INGRESO: true, PAC_FECHA_INGRESO: '2026-08-05', PAC_HORA_INGRESO: '21:15', EVAL_T_MRC: 37 };
libre(13); pone(13, { PATIENT_ID: 'pid-13b', FECHA_INGRESO: '', TS_INGRESO: '' });
r = api('GUARDAR_EVOLUCION', evo(13, '2026-08-05', 'Dia', ING2), null);
si('ingreso del Día escrito a las 21:15 con su MRC: guarda, sin tocar la hora', r.ok && evals('pid-13b').length === 1 && String(tab(13).ULT_MRC) === '37' && cama(13).TS_INGRESO === '2026-08-05 21:15', [r.error, cama(13).TS_INGRESO]);
si('…la tarjeta de ese Día entra', mide(13, 'FSS', '20', '2026-08-05', 'Dia').ok === true);
si('…y la de la Noche anterior no', !mide(13, 'FSS', '21', '2026-08-04', 'Noche').ok);
r = corrige('pid-13b', '2026-08-04', '22:00');
si('si Coordinación fija el ingreso, manda Coordinación', r.ok && !/TURNO_INGRESO/.test(cama(13).CORRECCIONES_JSON) && !mide(13, 'FSS', '21', '2026-08-04', 'Dia').ok);
libre(14); pone(14, { PATIENT_ID: 'pid-14b', FECHA_INGRESO: '', TS_INGRESO: '' });
r = api('GUARDAR_EVOLUCION', evo(14, '2026-08-04', 'Dia', ING2), null);
si('un turno de más atrás no baja el piso', !r.ok && /anterior al ingreso/.test(r.error || ''), r.error);
r = api('GUARDAR_EVOLUCION', evo(14, '2026-08-05', 'Noche', ING2), null);
si('el turno normal guarda y no deja marca ni aviso', r.ok && !r.data.avisoIngreso && !/TURNO_INGRESO/.test(String(cama(14).CORRECCIONES_JSON || '')), r.error);

console.log('\n11 · Desegreso y reingreso');
const alta = id => api('DAR_ALTA', { idCama: String(id), motivoEgreso: 'Traslado a sala', destinoEgreso: 'Medicina', firmaKine: 'DMV', turno: 'Noche' }, null);
mide(14, 'DINAMO', '22', '2026-08-05', 'Noche');
r = alta(14); const arch14 = DB.ARCHIVO_PACIENTES.find(a => a.PATIENT_ID === 'pid-14b') || {};
si('alta: la cama queda sin espejo', r.ok && !cama(14).ULT_MRC && !cama(14).ULT_DINAMO, r.error);
// Lo único que el simulador no trae: el mapa de columnas.
global.COL = { CAMAS_ESTADO: new Proxy({}, { get: () => 1 }) };
r = global.desegresarPaciente({ idArchivo: arch14.ID_ARCHIVO, motivo: 'alta a la cama equivocada' }, { firma: 'DMV' });
si('desegreso: vuelven sus mediciones y sigue pudiendo medir', r.ok && String(tab(14).ULT_MRC) === '37' && String(tab(14).ULT_DINAMO) === '22' && mide(14, 'FSS', '20', '2026-08-05', 'Noche').ok, [r.error, tab(14).ULT_MRC, tab(14).ULT_DINAMO]);
alta(14); Object.assign(cama(14), { ULT_DINAMO: 22, ULT_PIM: 50, ULT_PIM_FECHA: '2026-07-30' });
r = api('INGRESAR_PACIENTE', { idCama: '14', nombre: 'Prueba Catorce', edad: 50, sexo: 'M', talla: 170, diagnostico: 'x', fechaIngreso: '2026-08-05', horaIngreso: '22:00', firmaKine: 'DMV' }, null);
Object.assign(cama(14), { ULT_DINAMO: 22 });
si('reingreso: episodio nuevo, sin lo del anterior aunque sea la misma persona', r.ok && cama(14).PATIENT_ID !== 'pid-14b' && !tab(14).ULT_DINAMO && !tab(14).ULT_PIM, [r.error, tab(14).ULT_DINAMO]);
si('reingreso: lo del Día, del episodio anterior, no entra', !mide(14, 'MRC', '40', '2026-08-05', 'Dia').ok);
SIM.hora = '10:00:00';

if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
console.log('\n✅ Nada fuera de la hospitalización');
