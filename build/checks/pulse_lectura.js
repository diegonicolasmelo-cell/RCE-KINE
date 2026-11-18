// pulse_lectura.js — Guardia de la puerta de Pulse (etapa 1 de la fusión).
//
// Contrato: docs/PRD_ETAPA1_PULSE_LECTURA.md y R13 del PRD padre. Prueba:
//   1. Con CONFIG.PULSE_ACTIVO=FALSE la puerta no responde nada útil (y doPost
//      no toca el doGet que sirve la app).
//   2. Sin sesión, con sesión inventada o vencida (corte de turno), no hay lectura.
//   3. Cinco fallos seguidos bloquean esa firma 15 minutos; el inactivo no entra.
//   4. Ninguna respuesta trae NOMBRE, RUT, escalas ni filtros, y la lista
//      permitida rechaza ENTERA una respuesta contaminada.
//   5. Días de VM y de estadía = los de la tarjeta (GET_TODAS_CAMAS).
//   6. misCamas trae solo las camas de la firma de la sesión.
//   7. TOT_CM_LABIO vacío fuera del TOT.
//   9. La hoja de cada cama (PRD §5.1, mockup v8): sale del turno vigente con
//      el MISMO pid (o una sin pid de ese turno); si no hay, de la última del
//      episodio; NUNCA de otro pid; la fila ambigua no se elige; ningún texto
//      libre, ni DIAGNOSTICO, ni categoría (FC, S5Q, DVA, escalón) como valor;
//      los valores coinciden con la fila de EVOLUCIONES; un RUT colado en
//      AISL_MICRO o VENT_MODO vacía solo ese campo.
// Fechas RELATIVAS a hoy. Uso: node build/checks/pulse_lectura.js
const fs = require('fs');
const path = require('path');
const { api, DB, SIM, CONFIG } = require('../sim/sim_srv.js');

const fails = [];
const eq = (l, g, w) => { const okk = String(g) === String(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g)); if (!okk) { fails.push(l); console.log('   esperado: ' + JSON.stringify(w)); } };
const si = (l, c, d) => { console.log((c ? '✅' : '❌') + ' ' + l + (d !== undefined ? ': ' + JSON.stringify(d) : '')); if (!c) fails.push(l); };

// Reloj: hoy real del sistema, a las 10:00 (turno Día).
const pad = n => String(n).padStart(2, '0');
const _h = new Date();
SIM.fecha = _h.getFullYear() + '-' + pad(_h.getMonth() + 1) + '-' + pad(_h.getDate());
SIM.hora = '10:00:00';
const hace = n => { const d = new Date(SIM.fecha + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
// El simulador prohíbe formatDate; _restarDias (turno de madrugada) lo usa.
global.Utilities.formatDate = (d, tz, f) => {
  if (f !== 'yyyy-MM-dd') throw new Error('sim: formatDate ' + f);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
};
const PROPS = global.PropertiesService.getScriptProperties();
const esV = v => v === true || String(v).toUpperCase() === 'TRUE';
const P = c => global.pulseAtender(c);

// Banco: 18 camas, pacientes ficticios (sin RUT real: los de ejemplo de las guardias).
CONFIG.NUM_CAMAS = '18';
for (let i = DB.CAMAS_ESTADO.length + 1; i <= 18; i++) DB.CAMAS_ESTADO.push({ ID_CAMA: String(i), OCUPADA: false });
const cama = id => DB.CAMAS_ESTADO.find(c => String(c.ID_CAMA) === String(id));
Object.assign(cama(7), { OCUPADA: true, PATIENT_ID: 'pid-7', COD_PACIENTE: 'COD7', NOMBRE: 'PACIENTE FICTICIO SIETE', RUT: '11111111-1',
  EDAD: 67, SEXO: 'M', DIAGNOSTICO: 'Neumonía grave', AISLAMIENTO: true, AISL_MICRO: 'KPC', VIA_AEREA: 'TOT', TOT_NUMERO: '7.5',
  TOT_CM_LABIO: '22', SOPORTE: 'VM', MODO: 'CPAP/PS', FECHA_INGRESO: hace(8), FECHA_INICIO_SOPORTE: hace(6), TS_INGRESO: hace(8) + ' 14:00',
  TS_INICIO_SOPORTE: hace(6) + ' 11:30', BARTHEL: 80, ECF: '4', ULT_MRC: 36, DISP_HME_FECHA: hace(1) });
Object.assign(cama(8), { OCUPADA: true, PATIENT_ID: 'pid-8', NOMBRE: 'PACIENTE FICTICIO OCHO', RUT: '22222222-2', EDAD: 54, SEXO: 'F',
  DIAGNOSTICO: 'Postoperatorio', AISLAMIENTO: false, AISL_MICRO: 'resto viejo', VIA_AEREA: 'Natural', TOT_CM_LABIO: '21', SOPORTE: 'Oxigenoterapia',
  MODO: 'Naricera', FECHA_INGRESO: hace(2), TS_INGRESO: hace(2) + ' 09:00' });
Object.assign(cama(9), { OCUPADA: true, PATIENT_ID: 'pid-9', NOMBRE: 'PACIENTE FICTICIO NUEVE', EDAD: 71, SEXO: 'M', DIAGNOSTICO: 'EPOC',
  VIA_AEREA: 'TQT', TOT_CM_LABIO: '23', SOPORTE: 'VM', MODO: 'ACVC', FECHA_INGRESO: hace(20), FECHA_INICIO_SOPORTE: hace(15), TS_INICIO_SOPORTE: '' });
DB.KINESIOLOGOS.push({ FIRMA: 'XNA', NOMBRE: 'Inactivo Ficticio', ACTIVO: false });

/* 1 · Apagada ════════════════════════════════════════════════════════════ */
console.log('\n1 · Con PULSE_ACTIVO=FALSE la puerta no responde nada útil');
PROPS.setProperty('PULSE_APP_TOKEN', 'tok-app-prueba');
PROPS.setProperty('PULSE_PIN_PEPPER', 'pimienta-de-prueba');
let r = P({ token: 'tok-app-prueba', accion: 'login', usuario: 'DMV', pin: '1234' });
eq('sin la clave en CONFIG = cerrada', r.error, 'PUERTA_CERRADA');
CONFIG.PULSE_ACTIVO = 'FALSE';
r = P({ token: 'tok-app-prueba', accion: 'definirPin', usuario: 'DMV', pinNuevo: '1234' });
eq('FALSE = cerrada', r.error, 'PUERTA_CERRADA');
eq('…y respondió solo eso', Object.keys(r).join(','), 'ok,error');
si('…y no definió ningún PIN', !DB.KINESIOLOGOS.some(k => k.PIN_HUELLA));
// doPost real, con un ContentService de mentira
global.ContentService = { MimeType: { JSON: 'json' }, createTextOutput: t => ({ t, setMimeType() { return this; } }) };
(0, eval)(fs.readFileSync(path.join(__dirname, '..', '..', 'v2', 'webapp.gs'), 'utf8'));
const out = global.doPost({ postData: { contents: JSON.stringify({ token: 'tok-app-prueba', accion: 'lectura' }) } });
eq('doPost apagado → JSON PUERTA_CERRADA', JSON.parse(out.t).error, 'PUERTA_CERRADA');
const web = fs.readFileSync(path.join(__dirname, '..', '..', 'v2', 'webapp.gs'), 'utf8');
si('doGet sigue sirviendo el index con createHtmlOutputFromFile', /function doGet[\s\S]*createHtmlOutputFromFile\('index'\)/.test(web) && !/pulse/i.test(web.split('doPost')[0]));

CONFIG.PULSE_ACTIVO = 'TRUE';
PROPS.deleteProperty('PULSE_PIN_PEPPER');
eq('encendida pero sin pimienta = cerrada', P({ token: 'tok-app-prueba', accion: 'lectura' }).error, 'PUERTA_CERRADA');
PROPS.setProperty('PULSE_PIN_PEPPER', 'pimienta-de-prueba');
eq('token de app equivocado', P({ token: 'otro', accion: 'lectura' }).error, 'TOKEN_INVALIDO');
const T = 'tok-app-prueba';

/* 2 · PIN y sesión ═══════════════════════════════════════════════════════ */
console.log('\n2 · PIN: primero sin previo, luego exige el actual; sin sesión no hay lectura');
eq('login sin PIN definido', P({ token: T, accion: 'login', usuario: 'DMV', pin: '1234' }).error, 'PIN_NO_DEFINIDO');
eq('PIN demasiado corto', P({ token: T, accion: 'definirPin', usuario: 'DMV', pinNuevo: '12' }).error, 'PIN_INVALIDO');
console.log('\n2a · El primer PIN ya no se fija solo: coordinación entrega un temporal');
eq('definirPin sobre una firma SIN PIN se rechaza', P({ token: T, accion: 'definirPin', usuario: 'dmv', pinNuevo: '4321' }).error, 'PIN_NO_DEFINIDO');
si('…y no escribió huella', !DB.KINESIOLOGOS.find(k => k.FIRMA === 'DMV').PIN_HUELLA);
global._coordGuardarClave('coord1', 'clave-prueba-coord1');
const tkC = api('COORD_ENTRAR', { usuario: 'coord1', clave: 'clave-prueba-coord1' }, null).data.token;
eq('restablecer sin sesión de coordinación', api('COORD_PIN_RESTABLECER', { token: 'inventado', firma: 'DMV' }, null).codigo, 'NO_AUTORIZADO');
const temporal = firma => { const x = api('COORD_PIN_RESTABLECER', { token: tkC, firma }, null); return x.ok ? x.data.pinTemporal : null; };
const tmpD = temporal('DMV');
si('coordinación recibe el PIN temporal UNA vez', /^\d{6}$/.test(String(tmpD)), tmpD);
const kT = DB.KINESIOLOGOS.find(k => k.FIRMA === 'DMV');
si('se guarda solo su huella, con la marca de cambio', kT.PIN_HUELLA && esV(kT.PIN_TEMPORAL) && !JSON.stringify(DB).includes(String(tmpD)) && !JSON.stringify(PROPS).includes(String(tmpD)));
si('el temporal no queda en AUDIT_LOG', !JSON.stringify(DB.AUDIT_LOG).includes(String(tmpD)));
r = P({ token: T, accion: 'login', usuario: 'DMV', pin: tmpD });
eq('login con el temporal NO entrega sesión', r.error, 'PIN_DEBE_CAMBIARSE');
si('…ni trae sesión', !r.sesion);
eq('el temporal no sirve de PIN nuevo', P({ token: T, accion: 'definirPin', usuario: 'DMV', pinActual: tmpD, pinNuevo: tmpD }).error, 'PIN_INVALIDO');
eq('definirPin con el temporal como actual', P({ token: T, accion: 'definirPin', usuario: 'dmv', pinActual: tmpD, pinNuevo: '4321' }).ok, true);
si('…y la marca de cambio se apaga', !esV(DB.KINESIOLOGOS.find(k => k.FIRMA === 'DMV').PIN_TEMPORAL));
const prepararPin = (firma, pin) => P({ token: T, accion: 'definirPin', usuario: firma, pinActual: temporal(firma), pinNuevo: pin });
const kD = DB.KINESIOLOGOS.find(k => k.FIRMA === 'DMV');
si('la hoja guarda sal + huella, nunca el PIN', kD.PIN_SAL && kD.PIN_HUELLA && !JSON.stringify(DB.KINESIOLOGOS).includes('4321'));
si('la pimienta no está en ninguna hoja', !JSON.stringify(DB).includes('pimienta-de-prueba'));
eq('cambiarlo sin el actual se rechaza', P({ token: T, accion: 'definirPin', usuario: 'DMV', pinActual: '0000', pinNuevo: '5555' }).error, 'PIN_ACTUAL_INCORRECTO');
eq('…con el actual, sí', P({ token: T, accion: 'definirPin', usuario: 'DMV', pinActual: '4321', pinNuevo: '2468' }).ok, true);
eq('el inactivo no entra', P({ token: T, accion: 'definirPin', usuario: 'XNA', pinNuevo: '1111' }).error, 'CREDENCIALES_INVALIDAS');
eq('lectura sin sesión', P({ token: T, accion: 'lectura' }).error, 'SESION_INVALIDA');
eq('lectura con sesión inventada', P({ token: T, accion: 'lectura', sesion: 'DMV.inventada' }).error, 'SESION_INVALIDA');
r = P({ token: T, accion: 'login', usuario: 'DMV', pin: '2468' });
eq('login correcto', r.ok, true);
eq('vence en el próximo corte (CONFIG TURNO_NOCHE_INICIO)', r.vence, SIM.fecha + ' 21:00');
eq('turno vigente', r.turnoKey, SIM.fecha + '-Dia');
const SES = r.sesion;
si('el token de sesión no queda guardado tal cual', !JSON.stringify(PROPS).includes(SES) && !Object.values(DB).some(h => JSON.stringify(h).includes(SES)));
CONFIG.TURNO_NOCHE_INICIO = '20';
eq('si la unidad cambia el corte, el vencimiento lo sigue', P({ token: T, accion: 'login', usuario: 'DMV', pin: '2468' }).vence, SIM.fecha + ' 20:00');
delete CONFIG.TURNO_NOCHE_INICIO;
SIM.hora = '20:59:00';
eq('a las 20:59 la sesión vale', P({ token: T, accion: 'lectura', sesion: SES }).ok, true);
SIM.hora = '21:00:00';
eq('a las 21:00 (corte) vence', P({ token: T, accion: 'lectura', sesion: SES }).error, 'SESION_INVALIDA');
SIM.hora = '03:00:00';
r = P({ token: T, accion: 'login', usuario: 'DMV', pin: '2468' });
eq('de madrugada el turno es la Noche de ayer', r.turnoKey, hace(1) + '-Noche');
eq('…y vence hoy al inicio del Día', r.vence, SIM.fecha + ' 09:00');
SIM.hora = '10:00:00';

/* 3 · Bloqueo ═════════════════════════════════════════════════════════════ */
console.log('\n3 · Cinco fallos seguidos bloquean 15 minutos, cada intento auditado');
prepararPin('MFB', '9753');
console.log('\n3a · Los fallos con el temporal cuentan igual');
const tmpX = temporal('CSR');
for (let i = 1; i <= 4; i++) P({ token: T, accion: 'login', usuario: 'CSR', pin: '000000' });
eq('5º fallo contra el temporal bloquea', P({ token: T, accion: 'definirPin', usuario: 'CSR', pinActual: '000000', pinNuevo: '8642' }).error, 'USUARIO_BLOQUEADO');
eq('bloqueado, ni el temporal correcto sirve', P({ token: T, accion: 'login', usuario: 'CSR', pin: tmpX }).error, 'USUARIO_BLOQUEADO');
global.repoActualizar('KINESIOLOGOS', 'FIRMA', 'CSR', { PIN_BLOQUEO_HASTA: '', PIN_FALLIDOS: 0 });   // fin del bloqueo, para seguir
const audAntes = DB.AUDIT_LOG.length;
for (let i = 1; i <= 4; i++) eq('fallo ' + i, P({ token: T, accion: 'login', usuario: 'MFB', pin: '0000' }).error, 'CREDENCIALES_INVALIDAS');
r = P({ token: T, accion: 'login', usuario: 'MFB', pin: '0000' });
eq('el 5º bloquea', r.error, 'USUARIO_BLOQUEADO');
eq('…15 minutos', r.minutos, 15);
eq('bloqueado, ni el PIN correcto entra', P({ token: T, accion: 'login', usuario: 'MFB', pin: '9753' }).error, 'USUARIO_BLOQUEADO');
eq('…ni definirPin sirve de atajo', P({ token: T, accion: 'definirPin', usuario: 'MFB', pinActual: '9753', pinNuevo: '1111' }).error, 'USUARIO_BLOQUEADO');
eq('otra firma no queda bloqueada', P({ token: T, accion: 'login', usuario: 'DMV', pin: '2468' }).ok, true);
const auds = DB.AUDIT_LOG.slice(audAntes);
eq('cada intento de MFB quedó en AUDIT_LOG (5 fallos + 2 bloqueados)', auds.filter(a => a.firma === 'MFB' && /^PULSE_(LOGIN|PIN)/.test(a.accion)).length, 7);
SIM.hora = '10:16:00';
eq('pasados 15 minutos, el PIN correcto entra', P({ token: T, accion: 'login', usuario: 'MFB', pin: '9753' }).ok, true);
SIM.hora = '10:00:00';

/* 4-7 · Lectura ═══════════════════════════════════════════════════════════ */
console.log('\n4 · La lectura: solo la lista permitida');
const sesD = P({ token: T, accion: 'login', usuario: 'DMV', pin: '2468' }).sesion;
// El tablero se escribe como lo deja guardarAsignacionTurno (el sim no tiene getKeys para la poda).
PROPS.setProperty('ASIG_TURNO_' + SIM.fecha + '-Dia', JSON.stringify({ team: ['DMV', 'MFB'], assign: { 7: 'DMV', 8: 'dmv', 9: 'MFB', 10: 'MFB' } }));
PROPS.setProperty('ASIG_TURNO_' + hace(1) + '-Noche', JSON.stringify({ team: ['DMV'], assign: { 1: 'DMV', 2: 'DMV' } }));
const audL = DB.AUDIT_LOG.length;
const L = P({ token: T, accion: 'lectura', sesion: sesD });
eq('lectura ok', L.ok, true);
eq('18 camas', L.camas && L.camas.length, 18);
eq('hora de la lectura', L.leidoEn, SIM.fecha + ' 10:00');
eq('origen', L.origen, 'RCE');
const txt = JSON.stringify(L);
['NOMBRE', 'RUT', 'COD_PACIENTE', 'DIAGNOSTICO', 'Neumonía', 'Postoperatorio', 'BARTHEL', 'ECF', 'ULT_MRC', 'DISP_HME_FECHA', 'TOT_NUMERO', 'TIMELINE', 'FICTICIO', '11111111', '22222222']
  .forEach(x => si('no baja ' + x, !txt.includes(x)));
si('cada cama trae solo campos permitidos', L.camas.every(c => Object.keys(c).every(k => global.PULSE_CAMPOS_CAMA.includes(k))));
eq('la lectura quedó auditada con la firma', DB.AUDIT_LOG.slice(audL).filter(a => a.accion === 'PULSE_LECTURA' && a.firma === 'DMV').length, 1);
const c7 = L.camas[6], c8 = L.camas[7], c9 = L.camas[8], c3 = L.camas[2];
eq('cama libre', JSON.stringify([c3.CAMA, c3.OCUPADA, c3.PATIENT_ID, c3.DIAS_VM]), JSON.stringify([3, false, '', '']));
eq('cama 7 aislamiento + micro', c7.AISLAMIENTO + '/' + c7.AISL_MICRO, 'true/KPC');
eq('cama 8 sin aislamiento no arrastra micro', c8.AISL_MICRO, '');

console.log('\n5 · Los mismos días que la tarjeta');
const tarjeta = api('GET_TODAS_CAMAS', {}, null).data;
[7, 8, 9].forEach(n => {
  const t = tarjeta.find(c => String(c.ID_CAMA) === String(n)), p = L.camas[n - 1];
  eq('cama ' + n + ' estadía = tarjeta', p.DIAS_ESTADIA, t.DIA_ESTADIA);
  eq('cama ' + n + ' VM = tarjeta', p.DIAS_VM, t.SOPORTE === 'VM' ? t.DIAS_VM : '');
});
eq('cama 7 estadía por calendario', c7.DIAS_ESTADIA, 8);
eq('cama 7 VM por bloques de 24 h (inicio 11:30, son las 10:00)', c7.DIAS_VM, 5);
eq('cama 9 VM sin hora → calendario', c9.DIAS_VM, 15);
eq('cama 8 sin VM → vacío', c8.DIAS_VM, '');

console.log('\n6 · misCamas: solo las de la firma de la sesión, del turno vigente');
eq('DMV a las 10:00', JSON.stringify(L.misCamas), '[7,8]');
const sesM = P({ token: T, accion: 'login', usuario: 'MFB', pin: '9753' }).sesion;
eq('MFB', JSON.stringify(P({ token: T, accion: 'lectura', sesion: sesM }).misCamas), '[9,10]');
const sesC = (prepararPin('CSR', '8642'), P({ token: T, accion: 'login', usuario: 'CSR', pin: '8642' }).sesion);
eq('firma sin camas en el tablero → lista vacía', JSON.stringify(P({ token: T, accion: 'lectura', sesion: sesC }).misCamas), '[]');
SIM.hora = '03:00:00';
const sesN = P({ token: T, accion: 'login', usuario: 'DMV', pin: '2468' }).sesion;
eq('de madrugada manda el tablero de la Noche de ayer', JSON.stringify(P({ token: T, accion: 'lectura', sesion: sesN }).misCamas), '[1,2]');
SIM.hora = '10:00:00';

console.log('\n7 · TOT_CM_LABIO solo con TOT');
eq('cama 7 (TOT)', c7.TOT_CM_LABIO, '22');
eq('cama 8 (Natural, con resto viejo)', c8.TOT_CM_LABIO, '');
eq('cama 9 (TQT)', c9.TOT_CM_LABIO, '');

console.log('\n4b · Una fila contaminada rechaza la respuesta ENTERA');
const sucia = JSON.parse(JSON.stringify(L)); sucia.camas[6].NOMBRE = 'X';
si('campo NOMBRE → rechazo', global.pulseValidarLectura(sucia) !== '', global.pulseValidarLectura(sucia));
const sucia2 = JSON.parse(JSON.stringify(L)); sucia2.camas[7].DIAGNOSTICO = 'trae rut 12.345.678-5';
si('valor con forma de RUT → rechazo', global.pulseValidarLectura(sucia2) !== '');
const sucia3 = JSON.parse(JSON.stringify(L)); sucia3.extra = 1;
si('clave de primer nivel extra → rechazo', global.pulseValidarLectura(sucia3) !== '');
si('la limpia pasa', global.pulseValidarLectura(L) === '', global.pulseValidarLectura(L));
console.log('\n4c · Un RUT colado en un texto vacía SOLO ese campo de esa cama');
cama(8).MODO = 'RUT anotado 12.345.678-5';
cama(7).AISL_MICRO = 'ver 11111111-1';
r = P({ token: T, accion: 'lectura', sesion: sesD });
eq('la lectura sigue', r.ok, true);
si('…sin el RUT en ninguna parte', !JSON.stringify(r).includes('12.345.678') && !JSON.stringify(r).includes('11111111'));
eq('cama 8: MODO vaciado', r.camas && r.camas[7].MODO, '');
eq('cama 8 lleva la marca', r.camas && r.camas[7].REVISAR_EN_RCE, true);
eq('cama 8 conserva lo demás', r.camas && r.camas[7].SOPORTE, 'Oxigenoterapia');
eq('cama 7: AISL_MICRO vaciado, su marca', r.camas && (r.camas[6].AISL_MICRO + '/' + r.camas[6].REVISAR_EN_RCE), '/true');
eq('cama 9 sin marca', r.camas && r.camas[8].REVISAR_EN_RCE, false);
const audR = DB.AUDIT_LOG.filter(a => a.accion === 'PULSE_LECTURA_CAMPO_VACIADO');
eq('quedó auditado (uno por campo)', audR.length, 2);
si('…nombrando cama y campo, sin el RUT', audR.some(a => /cama 8.*MODO/.test(a.resumen)) && !JSON.stringify(audR).includes('12.345.678'));
si('el diagnóstico ya no baja ni vacío', r.camas.every(c => !('DIAGNOSTICO' in c)));
cama(8).MODO = 'Naricera'; cama(7).AISL_MICRO = 'KPC';
cama(7).OCUPADA = false;
eq('se lee fresco: un egreso se ve en la lectura siguiente', P({ token: T, accion: 'lectura', sesion: sesD }).camas[6].OCUPADA, false);
cama(7).OCUPADA = true;

/* 9 · La hoja de cada cama ═══════════════════════════════════════════════ */
console.log('\n9 · La hoja: qué evolución, qué campos, nunca de otro paciente');
const HOY = SIM.fecha + '-Dia';
const LIBRE = { TEXTO_GENERADO: 'TEXTO LIBRE SECRETO', TEXTO_MANUAL: 'MANUAL SECRETO', TEXTO_AUTO: 'AUTO SECRETO',
  PLAN_NOTA_TURNO: 'NOTA SECRETA', PLAN_PLANES: 'PLAN SECRETO', ANOTACIONES_JSON: '[{"t":"ANOTACION SECRETA"}]',
  PAC_DIAGNOSTICO: 'DIAG SECRETO', PVE_MOTIVO: 'MOTIVO SECRETO', TOT_NUMERO: '7.5', DISP_HME_FECHA: hace(1),
  HEMO_FC: 'Taquicárdico', SED_S5Q: '<3', HEMO_DVA: 'DVA dosis media', SED_TIPO: 'Escalón 3', HEMO_PAM: '65', HEMO_META_PAM: true };
const evo = (o) => Object.assign({ ID_EVOLUCION: 'CAMA_' + o.ID_CAMA + '_' + o.TURNO_KEY + (o.sufijo || ''), TIMESTAMP: '' }, LIBRE, o);
const E7 = evo({ ID_CAMA: '7', PATIENT_ID: 'pid-7', TURNO_KEY: HOY, TIMESTAMP: SIM.fecha + ' 10:15', PLAN_FIRMA_KINE: 'dmv',
  VENT_VIA_AEREA: 'TOT', SED_GCS_TOT: 6, SED_GCS_O: 1, SED_GCS_V: '1T', SED_GCS_M: 4, SED_SAS: '2',
  SED_FARMACOS: '["Fentanyl","Midazolam","Sedante Inventado","11111111-1"," Propofol "]', VENT_SOPORTE: 'VM', VENT_MODO: 'ACVC', VENT_VT: 450, VENT_TI: 0.9, VENT_FR: 18,
  VENT_PEEP: 10, VENT_PMAX: 27, VENT_PMEDIA: 14, VENT_PPL: 22, CALC_DP: '12', CALC_CESR: '38', VENT_AUTOPEEP: 0,
  CALC_IE: '1:2,7', CALC_VOL_MIN: '8,1', VENT_FIO2: 45, VENT_SPO2: 95, HEMO_PIC: 14, HEMO_PPC: 62 });
DB.EVOLUCIONES.push(
  E7,
  // La cama 7 rotó sin alta: la fila del paciente anterior, mismo turno, otro pid.
  evo({ ID_CAMA: '7', PATIENT_ID: 'pid-anterior', TURNO_KEY: HOY, sufijo: '~ant', TIMESTAMP: SIM.fecha + ' 09:30', PLAN_FIRMA_KINE: 'MFB', VENT_PEEP: 99, VENT_MODO: 'CPAP' }),
  evo({ ID_CAMA: '7', PATIENT_ID: 'pid-7', TURNO_KEY: hace(1) + '-Noche', VENT_PEEP: 8 }),
  // Cama 8: sin evolución hoy. La última del episodio es la de ayer Día; la de
  // anoche es sin pid y otra de un pid viejo: ninguna de las dos se adopta.
  evo({ ID_CAMA: '8', PATIENT_ID: 'pid-8', TURNO_KEY: hace(2) + '-Noche', VENT_LITROS: 4 }),
  evo({ ID_CAMA: '8', PATIENT_ID: 'pid-8', TURNO_KEY: hace(1) + '-Dia', TIMESTAMP: hace(1) + ' 07:55', PLAN_FIRMA_KINE: 'ZZZ',
    VENT_SOPORTE: 'Oxigenoterapia/OAF', VENT_MODO: 'NRC', VENT_LITROS: 2, SED_FARMACOS: '["Otro Inventado"]', VENT_FR: 20, VENT_SPO2: 94, SED_GCS_TOT: 15, HEMO_DVA: 'Sin requerimientos' }),
  evo({ ID_CAMA: '8', PATIENT_ID: '', TURNO_KEY: hace(1) + '-Noche', VENT_LITROS: 77 }),
  evo({ ID_CAMA: '8', PATIENT_ID: 'pid-viejo', TURNO_KEY: hace(1) + '-Noche', sufijo: '~v', VENT_LITROS: 66 }),
  // Cama 9: dos filas del mismo pid en el turno vigente = ambigua.
  evo({ ID_CAMA: '9', PATIENT_ID: 'pid-9', TURNO_KEY: HOY, VENT_PEEP: 5 }),
  evo({ ID_CAMA: '9', PATIENT_ID: 'pid-9', TURNO_KEY: HOY, sufijo: '~dup', VENT_PEEP: 6 }),
  // Cama 11: una sola fila SIN pid en el turno vigente = se adopta. Trae un RUT colado en el modo.
  evo({ ID_CAMA: '11', PATIENT_ID: '', TURNO_KEY: HOY, VENT_SOPORTE: 'VM', VENT_MODO: 'ver 12.345.678-5', VENT_PEEP: 7, PLAN_FIRMA_KINE: 'CSR' }),
  // Cama 13: sin fila hoy y DOS del mismo pid en su último turno = ambigua también hacia atrás.
  evo({ ID_CAMA: '13', PATIENT_ID: 'pid-13', TURNO_KEY: hace(1) + '-Noche', VENT_PEEP: 12 }),
  evo({ ID_CAMA: '13', PATIENT_ID: 'pid-13', TURNO_KEY: hace(1) + '-Noche', sufijo: '~dup', VENT_PEEP: 13 }),
  // Cama 12: solo hay una fila de OTRO pid hoy y nada del suyo.
  evo({ ID_CAMA: '12', PATIENT_ID: 'pid-otro', TURNO_KEY: HOY, VENT_PEEP: 55 }),
);
Object.assign(cama(10), { OCUPADA: true, PATIENT_ID: 'pid-10', EDAD: 49, SEXO: 'F', VIA_AEREA: 'Natural', SOPORTE: 'Oxigenoterapia', MODO: 'MMV', FECHA_INGRESO: SIM.fecha });
Object.assign(cama(11), { OCUPADA: true, PATIENT_ID: 'pid-11', EDAD: 60, SEXO: 'M', VIA_AEREA: 'TOT', SOPORTE: 'VM', MODO: 'CPAP/PS', FECHA_INGRESO: hace(3) });
Object.assign(cama(13), { OCUPADA: true, PATIENT_ID: 'pid-13', EDAD: 55, SEXO: 'F', VIA_AEREA: 'TOT', SOPORTE: 'VM', MODO: 'ACVC', FECHA_INGRESO: hace(5) });
Object.assign(cama(12), { OCUPADA: true, PATIENT_ID: 'pid-12', EDAD: 73, SEXO: 'M', VIA_AEREA: 'TQT', SOPORTE: 'VM', MODO: 'CPAP/PS', FECHA_INGRESO: hace(18) });
// Espía: qué columnas de EVOLUCIONES se piden.
const _rlc = global.repoLeerColumnas, pedidas = [];
global.repoLeerColumnas = (h, campos) => { if (h === 'EVOLUCIONES') pedidas.push.apply(pedidas, campos || ['*TODAS*']); return _rlc(h, campos); };
const audV = DB.AUDIT_LOG.filter(a => a.accion === 'PULSE_LECTURA_CAMPO_VACIADO').length;
const H = P({ token: T, accion: 'lectura', sesion: sesD });
global.repoLeerColumnas = _rlc;
eq('lectura con hojas ok', H.ok, true);
eq('la respuesta pasa la lista permitida', global.pulseValidarLectura(H), '');
const h7 = H.camas[6], h8 = H.camas[7], h9 = H.camas[8], h10 = H.camas[9], h11 = H.camas[10], h12 = H.camas[11];

console.log('\n9a · Se piden solo las columnas de la hoja: ningún texto libre');
si('EVOLUCIONES se pidió por columnas, no entera', pedidas.length > 0 && !pedidas.includes('*TODAS*'), pedidas.length);
const RE_LIBRE = /TEXTO|NOTA|PLAN_PLANES|ANOTACIONES|DIAGNOSTICO|_DET$|_MOTIVO$|_RAZON$|_COMENTARIO$|^DISP_|TOT_NUMERO|^NOMBRE$|^RUT$|^PAC_/;
si('…y ninguna es texto libre, diagnóstico ni identidad', !pedidas.some(c => RE_LIBRE.test(c)), pedidas.filter(c => RE_LIBRE.test(c)));
si('…ni categoría (HEMO_FC, SED_S5Q, SED_TIPO, HEMO_PAM)', !pedidas.some(c => /^(HEMO_FC|SED_S5Q|SED_TIPO|HEMO_PAM|HEMO_META_PAM)$/.test(c)));
const txtH = JSON.stringify(H);
['SECRET', 'ANOTACION', 'Taquicárdico', 'Eucárdico', 'DVA dosis', 'Sin requerimientos', 'Escalón', '"<3"', '7.5', 'DIAGNOSTICO']
  .forEach(x => si('no baja ' + x, !txtH.includes(x)));
si('ningún valor de la hoja es una categoría', H.camas.every(c => Object.keys(c).filter(k => /^HOJA_/.test(k))
  .every(k => !/(cárdico|dosis (baja|media|alta)|Escalón|^[<≥>]\s*3$|requerimientos)/i.test(String(c[k])))));
si('cada cama trae solo campos permitidos y primitivos', H.camas.every(c => Object.keys(c).every(k => global.PULSE_CAMPOS_CAMA.includes(k) && (c[k] === null || typeof c[k] !== 'object'))));

console.log('\n9b · Cama 7: la del turno vigente, del MISMO pid (no la del paciente anterior)');
eq('estado', h7.HOJA_ESTADO, 'vigente');
eq('turno', h7.HOJA_TURNO_KEY, HOY);
eq('hora de guardado', h7.HOJA_TIMESTAMP, SIM.fecha + ' 10:15');
eq('PEEP = la de su fila (no 99 del anterior, no 8 de anoche)', h7.HOJA_PEEP, 10);
eq('firma normalizada y válida', h7.HOJA_FIRMA, 'DMV');
eq('Glasgow en números, sin la T', [h7.HOJA_GCS_TOT, h7.HOJA_GCS_O, h7.HOJA_GCS_V, h7.HOJA_GCS_M].join(','), '6,1,1,4');
eq('sedantes: solo nombres del catálogo, sin dosis (lo inventado y el RUT se descartan)', h7.HOJA_SED_FARMACOS, 'Fentanyl · Midazolam · Propofol');
si('…ni el nombre inventado ni el RUT bajan', !txtH.includes('Inventado') && !txtH.includes('11111111'));
{
  const idx = fs.readFileSync(path.join(__dirname, '..', '..', 'v2', 'index.html'), 'utf8');
  const caja = (idx.match(/id="sedFarmacos"[\s\S]*?<\/div>/) || [''])[0];
  const enIndex = [...caja.matchAll(/data-f="([^"]+)"/g)].map(m => m[1]).sort();
  eq('el catálogo del servidor = los botones data-f del index', JSON.stringify(global._PULSE_SED_CATALOGO.slice().sort()), JSON.stringify(enIndex));
}
eq('DVA: solo la presencia', h7.HOJA_CON_DVA, true);
const mapa = { HOJA_SAS: 'SED_SAS', HOJA_SOPORTE: 'VENT_SOPORTE', HOJA_MODO: 'VENT_MODO', HOJA_VT: 'VENT_VT', HOJA_TI: 'VENT_TI',
  HOJA_FR: 'VENT_FR', HOJA_PMAX: 'VENT_PMAX', HOJA_PMEDIA: 'VENT_PMEDIA', HOJA_PPL: 'VENT_PPL', HOJA_DP: 'CALC_DP', HOJA_CESR: 'CALC_CESR',
  HOJA_AUTOPEEP: 'VENT_AUTOPEEP', HOJA_IE: 'CALC_IE', HOJA_VOL_MIN: 'CALC_VOL_MIN', HOJA_FIO2: 'VENT_FIO2', HOJA_SPO2: 'VENT_SPO2',
  HOJA_PIC: 'HEMO_PIC', HOJA_PPC: 'HEMO_PPC', HOJA_VIA_AEREA: 'VENT_VIA_AEREA' };
const difs = Object.keys(mapa).filter(k => String(h7[k]) !== String(E7[mapa[k]]));
eq('los valores de la hoja = la fila de EVOLUCIONES', difs.join(','), '');
eq('lo que la fila no trae, vacío (no rellenado)', [h7.HOJA_PS, h7.HOJA_LITROS, h7.HOJA_EPAP].join('|'), '||');

console.log('\n9c · Cama 8: sin evolución hoy → la última del MISMO episodio');
eq('estado', h8.HOJA_ESTADO, 'anterior');
eq('turno: ayer Día (no la sin pid de anoche, no la del pid viejo)', h8.HOJA_TURNO_KEY, hace(1) + '-Dia');
eq('litros de esa fila (no 77 ni 66)', h8.HOJA_LITROS, 2);
eq('firma que no está en KINESIOLOGOS → vacía', h8.HOJA_FIRMA, '');
eq('sin DVA → false, sin la categoría', h8.HOJA_CON_DVA, false);
eq('un sedante fuera del catálogo, solo, no baja', h8.HOJA_SED_FARMACOS + '|' + h8.REVISAR_EN_RCE, '|false');

console.log('\n9d · Cama 9: dos filas del mismo pid en el turno → no se elige ninguna');
eq('estado', h9.HOJA_ESTADO, 'ambigua');
eq('marca revisar en RCE', h9.REVISAR_EN_RCE, true);
eq('sin valores', [h9.HOJA_PEEP, h9.HOJA_TURNO_KEY].join('|'), '|');

eq('cama 13: dos del mismo pid en su último turno → ambigua', H.camas[12].HOJA_ESTADO + '|' + H.camas[12].HOJA_PEEP + '|' + H.camas[12].REVISAR_EN_RCE, 'ambigua||true');

console.log('\n9e · Cama 10: episodio sin ninguna evolución');
eq('estado', h10.HOJA_ESTADO, 'sin_evolucion');
eq('cabecera y barra igual bajan', [h10.EDAD, h10.VIA_AEREA, h10.MODO].join('|'), '49|Natural|MMV');

console.log('\n9f · Cama 11: la única fila sin pid del turno se adopta; el RUT colado en VENT_MODO vacía solo ese campo');
eq('estado', h11.HOJA_ESTADO, 'vigente');
eq('HOJA_MODO vaciado', h11.HOJA_MODO, '');
eq('…lo demás sigue', h11.HOJA_PEEP + '/' + h11.HOJA_SOPORTE + '/' + h11.HOJA_FIRMA, '7/VM/CSR');
eq('…con la marca', h11.REVISAR_EN_RCE, true);
si('…auditado sin el valor', DB.AUDIT_LOG.filter(a => a.accion === 'PULSE_LECTURA_CAMPO_VACIADO').length === audV + 1
  && DB.AUDIT_LOG.some(a => /cama 11 · HOJA_MODO/.test(a.resumen)) && !JSON.stringify(DB.AUDIT_LOG).includes('12.345.678'));

console.log('\n9g · Cama 12: solo hay la fila de OTRO pid → nunca se muestra');
eq('estado', h12.HOJA_ESTADO, 'sin_evolucion');
eq('ningún valor del otro paciente', h12.HOJA_PEEP, '');
si('el PEEP 55 / 99 del otro pid no aparece en ninguna cama', H.camas.every(c => c.HOJA_PEEP !== 55 && c.HOJA_PEEP !== 99));

console.log('\n9h · Las camas libres bajan sin hoja');
eq('cama 3', H.camas[2].HOJA_ESTADO + '|' + H.camas[2].HOJA_PEEP, '|');

console.log('\n9i · Apagada, ni la hoja sale');
CONFIG.PULSE_ACTIVO = 'FALSE';
eq('lectura con la puerta en FALSE', JSON.stringify(P({ token: T, accion: 'lectura', sesion: sesD })), JSON.stringify({ ok: false, error: 'PUERTA_CERRADA' }));
CONFIG.PULSE_ACTIVO = 'TRUE';

console.log('\n8 · Inactivo a mitad de turno pierde la sesión; coordinación restablece');
DB.KINESIOLOGOS.find(k => k.FIRMA === 'CSR').ACTIVO = false;
eq('sesión de una firma desactivada', P({ token: T, accion: 'lectura', sesion: sesC }).error, 'SESION_INVALIDA');
DB.KINESIOLOGOS.find(k => k.FIRMA === 'CSR').ACTIVO = true;
r = api('COORD_PIN_RESTABLECER', { token: tkC, firma: 'DMV' }, null);
eq('con sesión de coordinación, ok', r.ok, true);
eq('las sesiones abiertas de DMV mueren', P({ token: T, accion: 'lectura', sesion: sesD }).error, 'SESION_INVALIDA');
eq('el PIN viejo de DMV ya no entra', P({ token: T, accion: 'login', usuario: 'DMV', pin: '2468' }).error, 'CREDENCIALES_INVALIDAS');
eq('…y su temporal nuevo pide cambiarse', P({ token: T, accion: 'login', usuario: 'DMV', pin: r.data.pinTemporal }).error, 'PIN_DEBE_CAMBIARSE');
si('quedó auditado con la firma de coordinación', DB.AUDIT_LOG.some(a => a.accion === 'COORD_PIN_RESTABLECER' && a.firma === 'MCC'));

console.log('\n' + (fails.length ? '❌ ' + fails.length + ' fallo(s): ' + fails.join(' | ') : '✅ pulse_lectura: todo en verde'));
process.exit(fails.length ? 1 : 0);
