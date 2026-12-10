// paciente_desde_la_cama.js — EL PACIENTE LO DICE LA CAMA, NO LA PANTALLA (10-dic-2026).
// Revisión de seguridad de Manuel (mudanza a Django): el servidor confiaba en el paciente que mandaba la
// pantalla. Comprobado con este mismo banco antes del arreglo:
//   1 · GUARDAR_EVOLUCION desde una pestaña vieja (el paciente ya egresó y entró otro) devolvía a la cama el
//       PATIENT_ID y el nombre del egresado; un PATIENT_ID de solo espacios desligaba al paciente de su cama.
//   2 · ANULAR_EVENTO ya rechazaba el episodio ajeno, pero revisaba FUERA del candado (ahora dentro).
//   3 · EVAL_REGISTRAR guardaba la escala a nombre del paciente que mandara la pantalla (y la pintaba en la
//       tarjeta de esta cama); `anulaId` anulaba la medición de cualquier paciente.
//   5 · GET_TIMELINE / GET_PROCEDIMIENTOS sin cama: en producción repoLeerTodos con filtro `undefined` NO
//       filtra y devolvía la hoja entera (el simulador filtra distinto: por eso se prueba el rechazo).
// La 4 (Coordinación escribe sobre egresados) queda igual: es una decisión (Manuel, 20-ago; Diego, 10-dic).
// Datos inventados. Uso: node build/checks/paciente_desde_la_cama.js
const fs = require('fs'), path = require('path');
const { api, DB, SIM } = require('../sim/sim_srv.js');
SIM.fecha = '2026-08-01'; SIM.hora = '10:00:00';
const TK = '2026-08-01-Dia';
const fails = [];
const si = (l, c) => { console.log((c ? '✅ ' : '❌ ') + l); if (!c) fails.push(l); };
const cama = id => DB.CAMAS_ESTADO.find(c => String(c.ID_CAMA) === String(id)) || {};
const evo = (idCama, nombre, extra) => Object.assign({ idCama, turnoKey: TK, FECHA: '2026-08-01', TURNO: 'Dia',
  PAC_NOMBRE: nombre, VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'ACVC', VENT_VT: 450, VENT_FR: 16,
  VENT_PEEP: 8, VENT_FIO2: 50, SED_TIPO: 'Escalón 2', SED_SAS: '2', HEMO_ESTADO: 'Estable',
  PLAN_PLANES: 'Protección pulmonar', PLAN_FIRMA_KINE: 'DMV' }, extra || {});
const ing = (c, n) => api('INGRESAR_PACIENTE', { idCama: c, nombre: n, edad: 60, sexo: 'M', diagnostico: 'NAC',
  fechaIngreso: '2026-08-01', viaAerea: 'TOT', soporte: 'VM', modo: 'ACVC', firmaKine: 'DMV' }, null);

console.log('\n1 · Guardar evolución');
ing('6', 'Paciente Alfa'); const A = cama('6').PATIENT_ID;
api('GUARDAR_EVOLUCION', evo('6', 'Paciente Alfa'), null);
api('DAR_ALTA', { idCama: '6', motivoEgreso: 'Traslado a sala', fechaEgreso: '2026-08-01', firma: 'DMV' }, null);
ing('6', 'Paciente Bravo'); const B = cama('6').PATIENT_ID;
let r = api('GUARDAR_EVOLUCION', evo('6', 'Paciente Alfa', { PATIENT_ID: A }), null);
si('pestaña vieja (paciente egresado) se rechaza', !r.ok && /pestaña antigua/.test(r.error || ''));
si('la cama sigue con Bravo (código y nombre)', cama('6').PATIENT_ID === B && cama('6').NOMBRE === 'Paciente Bravo');
r = api('GUARDAR_EVOLUCION', evo('6', 'Paciente Bravo', { PATIENT_ID: B }), null);
si('con el paciente correcto se guarda', r.ok === true);
r = api('GUARDAR_EVOLUCION', evo('6', 'Paciente Bravo', { RESP_KTR_CANT: 1 }), null);
si('sin PATIENT_ID (lo normal) se guarda con el de la cama', r.ok === true && cama('6').PATIENT_ID === B);
ing('7', 'Paciente Charlie'); const C = cama('7').PATIENT_ID;
r = api('GUARDAR_EVOLUCION', evo('7', 'Paciente Charlie', { PATIENT_ID: '   ' }), null);
si('PATIENT_ID de solo espacios: guarda y la cama NO se desliga', r.ok === true && cama('7').PATIENT_ID === C);

console.log('\n2 · Anular evento');
r = api('ANULAR_EVENTO', { idCama: '6', turnoKey: '2026-07-31-Noche', tipo: 'intub', patientId: A }, null);
si('anular sobre otro paciente/turno inexistente no escribe', !r.ok);
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'v2', 'svc_evoluciones.gs'), 'utf8');
const fAnu = src.slice(src.indexOf('function anularEvento('), src.indexOf('tipos.forEach(function (t)', src.indexOf('function anularEvento(')));
si('la evolución se lee DENTRO del candado', fAnu.indexOf('return conLock(') > -1 && fAnu.indexOf('return conLock(') < fAnu.indexOf('obtenerEvolucion('));

console.log('\n3 · Registrar escala');
ing('8', 'Paciente Delta'); const D = cama('8').PATIENT_ID;
const nEval = () => (DB.EVALUACIONES || []).length;
let antes = nEval();
r = api('EVAL_REGISTRAR', { idCama: '8', escala: 'MRC', total: '30', patientId: A, firma: 'DMV' }, null);
si('escala con el paciente de otro se rechaza y no escribe', !r.ok && nEval() === antes);
r = api('EVAL_REGISTRAR', { idCama: '8', escala: 'MRC', total: '40', firma: 'DMV' }, null);
si('escala normal se guarda a nombre de Delta', r.ok && (DB.EVALUACIONES || []).slice(-1)[0].PATIENT_ID === D);
const idD = r.data && r.data.idEval;
ing('9', 'Paciente Eco');
antes = nEval();
r = api('EVAL_REGISTRAR', { idCama: '9', escala: 'MRC', total: '10', firma: 'DMV', anulaId: idD }, null);
si('anular la MRC de otro paciente se rechaza y no escribe', !r.ok && nEval() === antes &&
  !(DB.EVALUACIONES.find(e => e.ID_EVAL === idD) || {}).ANULADA);
r = api('EVAL_REGISTRAR', { idCama: '8', escala: 'FSS', total: '10', firma: 'DMV', anulaId: idD }, null);
si('anular con OTRA escala se rechaza', !r.ok);
r = api('EVAL_REGISTRAR', { idCama: '8', escala: 'MRC', total: '44', firma: 'DMV', anulaId: idD }, null);
si('corregir la propia (mismo paciente y escala) funciona', r.ok && DB.EVALUACIONES.find(e => e.ID_EVAL === idD).ANULADA === true);

console.log('\n5 · Lecturas sin cama');
r = api('GET_TIMELINE', {}, null);
si('GET_TIMELINE sin cama se rechaza', !r.ok);
r = api('GET_TIMELINE', { idCama: '   ' }, null);
si('GET_TIMELINE con cama en blanco se rechaza', !r.ok);
r = api('GET_TIMELINE', { idCama: '6' }, null);
si('GET_TIMELINE con cama funciona', r.ok === true);
r = api('GET_PROCEDIMIENTOS', {}, null);
si('GET_PROCEDIMIENTOS sin evolución se rechaza', !r.ok);

if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
console.log('\n✅ El paciente lo dice la cama');
