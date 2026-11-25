// kaptus_subida.js — Guardia del enlace «RCE Kaptus», etapa 2: el teléfono
// sube sus controles (svc_kaptus.gs, por la puerta de svc_pulse.gs).
//
// Fija las reglas que decidió Diego o salieron de la revisión del PRD de fusión:
//   1. Sin sesión no se sube nada; con sesión, los controles quedan en
//      KAPTUS_CONTROLES con la firma de la SESIÓN (no la que diga el teléfono).
//   2. Subir dos veces el mismo control lo reemplaza (no duplica), y otra firma
//      no puede reemplazarlo.
//   3. El turno sale de la HORA DE TOMA (04:00 → noche del día anterior).
//   4. Gracia de una hora tras el corte, solo para lo tomado antes del corte.
//   5. Lista cerrada de datos: lo que no está se descarta; un RUT se vacía.
//   6. Episodio distinto al de la cama → se guarda como «revisar».
//   7. No toca EVOLUCIONES ni CAMAS_ESTADO, y el historial devuelve los controles.
// Fechas RELATIVAS a hoy. Uso: node build/checks/kaptus_subida.js
const { api, DB, SIM, CONFIG } = require('../sim/sim_srv.js');

const fails = [];
const eq = (l, g, w) => { const okk = String(g) === String(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g)); if (!okk) { fails.push(l); console.log('   esperado: ' + JSON.stringify(w)); } };
const si = (l, c, d) => { console.log((c ? '✅' : '❌') + ' ' + l + (d !== undefined ? ': ' + JSON.stringify(d) : '')); if (!c) fails.push(l); };

const pad = n => String(n).padStart(2, '0');
const _h = new Date();
SIM.fecha = _h.getFullYear() + '-' + pad(_h.getMonth() + 1) + '-' + pad(_h.getDate());
SIM.hora = '10:00:00';
const hace = n => { const d = new Date(SIM.fecha + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
global.Utilities.formatDate = (d, tz, f) => {
  if (f !== 'yyyy-MM-dd') throw new Error('sim: formatDate ' + f);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
};
const PROPS = global.PropertiesService.getScriptProperties();
const P = c => global.pulseAtender(c);

CONFIG.NUM_CAMAS = '18';
CONFIG.PULSE_ACTIVO = 'TRUE';
PROPS.setProperty('PULSE_APP_TOKEN', 'tok-app-prueba');
PROPS.setProperty('PULSE_PIN_PEPPER', 'pimienta-de-prueba');
const T = 'tok-app-prueba';
for (let i = DB.CAMAS_ESTADO.length + 1; i <= 18; i++) DB.CAMAS_ESTADO.push({ ID_CAMA: String(i), OCUPADA: false });
const cama = id => DB.CAMAS_ESTADO.find(c => String(c.ID_CAMA) === String(id));
Object.assign(cama(3), { OCUPADA: true, PATIENT_ID: 'pid-3', VIA_AEREA: 'TOT', SOPORTE: 'VM', MODO: 'CPAP/PS', FECHA_INGRESO: hace(6) });

// Sesiones de dos firmas, por el camino real (PIN temporal de coordinación).
global._coordGuardarClave('coord1', 'clave-prueba-coord1');
const tkC = api('COORD_ENTRAR', { usuario: 'coord1', clave: 'clave-prueba-coord1' }, null).data.token;
const sesionDe = (firma, pin) => {
  const tmp = api('COORD_PIN_RESTABLECER', { token: tkC, firma }, null).data.pinTemporal;
  P({ token: T, accion: 'definirPin', usuario: firma, pinActual: tmp, pinNuevo: pin });
  return P({ token: T, accion: 'login', usuario: firma, pin }).sesion;
};
const sD = sesionDe('DMV', '246813');
const sOtra = sesionDe('CSR', '135792');
si('hay sesiones de prueba', !!sD && !!sOtra);

const evo0 = JSON.stringify(DB.EVOLUCIONES), cam0 = JSON.stringify(DB.CAMAS_ESTADO);
const ctrl = (id, hora, extra) => Object.assign({ id, cama: 3, patientId: 'pid-3', horaToma: SIM.fecha + ' ' + hora,
  datos: { VENT_SOPORTE: 'VM', VENT_MODO: 'CPAP/PS', VENT_PEEP: 6, VENT_PS: 8, VENT_FIO2: 30, SED_GCS_TOT: 10, KAP_FC: 98 },
  eventos: [] }, extra || {});
const sube = (ses, controles) => P({ token: T, accion: 'subirControles', sesion: ses, controles });

/* 1 · sesión y firma */
console.log('\n1 · Sesión y firma');
eq('sin sesión no se sube', sube('inventada.x', [ctrl('ctl-0001', '09:30')]).error, 'SESION_VENCIDA');
eq('token de app equivocado', P({ token: 'otro', accion: 'subirControles', sesion: sD, controles: [ctrl('ctl-0001', '09:30')] }).error, 'TOKEN_INVALIDO');
let r = sube(sD, [ctrl('ctl-0001', '09:30', { firma: 'XXX' })]);
eq('con sesión se recibe', JSON.stringify(r.recibidos), '["ctl-0001"]');
let f = DB.KAPTUS_CONTROLES.find(x => x.ID_CONTROL === 'ctl-0001');
eq('la firma es la de la sesión, no la que manda el teléfono', f.FIRMA, 'DMV');
eq('turno calculado desde la hora de toma (09:30 → día)', f.TURNO_KEY, SIM.fecha + '-Dia');
eq('estado vigente: el episodio es el de la cama', f.ESTADO, 'vigente');

/* 2 · reintento y autor */
console.log('\n2 · Reintento y autor');
r = sube(sD, [ctrl('ctl-0001', '09:30', { datos: { VENT_PEEP: 8 } })]);
eq('el mismo control dos veces queda UNA fila', DB.KAPTUS_CONTROLES.filter(x => x.ID_CONTROL === 'ctl-0001').length, 1);
eq('…con los datos nuevos', JSON.parse(DB.KAPTUS_CONTROLES.find(x => x.ID_CONTROL === 'ctl-0001').DATOS_JSON).VENT_PEEP, 8);
r = sube(sOtra, [ctrl('ctl-0001', '09:30')]);
eq('otra firma no puede reemplazarlo', r.rechazados[0] && r.rechazados[0].motivo, 'DE_OTRA_FIRMA');

/* 3 · turno de madrugada */
console.log('\n3 · Turno desde la hora de toma');
SIM.hora = '05:00:00';
const sMad = sesionDe('MFB', '975310');
r = sube(sMad, [ctrl('ctl-0004', '04:00')]);
eq('un control de las 04:00 es de la NOCHE del día anterior', DB.KAPTUS_CONTROLES.find(x => x.ID_CONTROL === 'ctl-0004').TURNO_KEY, hace(1) + '-Noche');
eq('una hora futura se rechaza', sube(sMad, [ctrl('ctl-0005', '07:00')]).rechazados[0].motivo, 'HORA_FUTURA');

/* 4 · gracia del corte */
console.log('\n4 · Una hora de gracia después del corte');
SIM.hora = '09:40:00';   // la sesión de la madrugada venció a las 09:00
r = sube(sMad, [ctrl('ctl-0006', '08:50'), ctrl('ctl-0007', '09:20')]);
eq('lo tomado ANTES del corte entra en la gracia', JSON.stringify(r.recibidos), '["ctl-0006"]');
eq('lo tomado DESPUÉS del corte, no', r.rechazados[0] && r.rechazados[0].motivo, 'SESION_VENCIDA');
SIM.hora = '10:05:00';
eq('pasada la hora de gracia, la sesión ya no sirve', sube(sMad, [ctrl('ctl-0008', '08:55')]).error, 'SESION_VENCIDA');

/* 5 · lista cerrada */
console.log('\n5 · Solo los datos de la lista, nunca un RUT');
r = sube(sD, [ctrl('ctl-0009', '10:00', { datos: { VENT_MODO: '12.345.678-5', PAC_NOMBRE: 'NOMBRE FICTICIO', VENT_FR: 18, OTRA: 'x', HEMO_DVA: { a: 1 } },
  eventos: [{ tipo: 'extubacion', hora: '09:55' }, { tipo: 'INVENTADO', hora: '09:00' }] })]);
const d9 = JSON.parse(DB.KAPTUS_CONTROLES.find(x => x.ID_CONTROL === 'ctl-0009').DATOS_JSON);
eq('queda solo lo permitido', JSON.stringify(d9), '{"VENT_FR":18}');
si('ni nombre ni RUT en la hoja', !/NOMBRE FICTICIO|12\.345\.678/.test(JSON.stringify(DB.KAPTUS_CONTROLES)));
eq('eventos: solo los del catálogo', DB.KAPTUS_CONTROLES.find(x => x.ID_CONTROL === 'ctl-0009').EVENTOS_JSON, '[{"tipo":"EXTUBACION","hora":"09:55"}]');
eq('cama fuera de rango', sube(sD, [ctrl('ctl-0010', '10:00', { cama: 40 })]).rechazados[0].motivo, 'CAMA_INVALIDA');
eq('ID con caracteres raros', sube(sD, [ctrl('ctl 11;', '10:00')]).rechazados[0].motivo, 'ID_INVALIDO');

/* 6 · episodio distinto */
console.log('\n6 · Episodio que ya no ocupa la cama');
sube(sD, [ctrl('ctl-0012', '10:00', { patientId: 'pid-viejo' })]);
eq('se guarda como «revisar», no se pierde', DB.KAPTUS_CONTROLES.find(x => x.ID_CONTROL === 'ctl-0012').ESTADO, 'revisar');

/* 7 · no toca lo oficial, y llega al historial */
console.log('\n7 · Lo oficial no cambia; el historial lo trae');
si('EVOLUCIONES no cambió', JSON.stringify(DB.EVOLUCIONES) === evo0);
si('CAMAS_ESTADO no cambió', JSON.stringify(DB.CAMAS_ESTADO) === cam0);
const h = api('GET_HISTORIAL_PACIENTE', { idCama: '3' }, null);
const k = (h.data && h.data.kaptus) || [];
eq('el historial trae los controles del episodio, por hora', k.map(x => x.ID_CONTROL).join(','), 'ctl-0004,ctl-0006,ctl-0001,ctl-0009');
eq('…con sus datos ya leídos', k[2].datos.VENT_PEEP, 8);

if (fails.length) { console.log('\n❌ ' + fails.length + ' FALLOS'); process.exit(1); }
console.log('\n✅ kaptus_subida: todo en orden');
