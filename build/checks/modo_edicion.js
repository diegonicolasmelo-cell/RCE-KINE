// modo_edicion.js — Modo edición de Coordinación sobre la sábana (8-dic-2026, PRD_MODO_EDICION_COORDINACION.md).
//   1. El candado vive en el servidor: sin la sesión de Coordinación no se anula ni se corrige nada.
//   2. Anular un control lo saca de lo que ve todo el mundo (historial, turno); Coordinación lo ve en COORD_ANULADOS
//      con su motivo; restaurar lo devuelve al estado que tenía. Motivo obligatorio.
//   3. La copia idéntica escondida (toque doble) se anula junto con la que se ve.
//   4. Corregir un valor: rango, lista cerrada, el valor del celular queda en _corr, lo derivado se recalcula y
//      volver al valor original quita la marca. Vía aérea, soporte y hora no se corrigen.
//   5. Un reenvío del celular (relleno o subida vieja) no revive lo anulado ni pisa lo corregido.
//   6. GSA: se anula solo lo que se ve, sale del historial y vuelve con «Restaurar».
//   7. Las marcas salen hacia Kaptus (correccionesEventos) con objeto, restaura y valores; el servidor del
//      celular las convierte en AJUSTE_RCE con el episodio del control.
// Fechas RELATIVAS a hoy. Uso: node build/checks/modo_edicion.js
const { api, DB, SIM, CONFIG } = require('../sim/sim_srv.js');

const fails = [];
const eq = (l, g, w) => { const okk = JSON.stringify(g) === JSON.stringify(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g)); if (!okk) { fails.push(l); console.log('   esperado: ' + JSON.stringify(w)); } };
const si = (l, c, d) => { console.log((c ? '✅' : '❌') + ' ' + l + (d !== undefined ? ': ' + JSON.stringify(d) : '')); if (!c) fails.push(l); };

const pad = n => String(n).padStart(2, '0');
const _h = new Date();
SIM.fecha = _h.getFullYear() + '-' + pad(_h.getMonth() + 1) + '-' + pad(_h.getDate());
SIM.hora = '10:00:00';
const hace = n => { const d = new Date(SIM.fecha + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const PROPS = global.PropertiesService.getScriptProperties();
const P = c => global.pulseAtender(c);

CONFIG.NUM_CAMAS = '18';
CONFIG.PULSE_ACTIVO = 'FALSE';
for (let i = DB.CAMAS_ESTADO.length + 1; i <= 18; i++) DB.CAMAS_ESTADO.push({ ID_CAMA: String(i), OCUPADA: false });
const cama = id => DB.CAMAS_ESTADO.find(c => String(c.ID_CAMA) === String(id));
Object.assign(cama(5), { OCUPADA: true, PATIENT_ID: 'pid-5', VIA_AEREA: 'TOT', SOPORTE: 'VM', FECHA_INGRESO: hace(2), TS_INGRESO: hace(2) + ' 15:00' });
DB.KINESIOLOGOS = DB.KINESIOLOGOS || [];
DB.KINESIOLOGOS.push({ FIRMA: 'JPR', NOMBRE: 'Kine de prueba', EMAIL: 'kine.edicion@demo.cl', ACTIVO: true });
PROPS.setProperty('KAPTUS_SERVIDOR_TOKEN', 'llave-enlace');
CONFIG.KAPTUS_ENLACE_ACTIVO = 'TRUE';

const datosBase = { VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'ACVC', VENT_VT: 400, VENT_FR: 18, VENT_PEEP: 8, VENT_PPL: 22,
  VENT_FIO2: 400 > 100 ? 40 : 40, KAP_FC: 400 > 300 ? 96 : 96, KAP_PAS: 120, KAP_PAD: 60, KAP_PAM: 80, CALC_ML_KG: 6.2, CALC_DP: 14, CALC_VOL_MIN: 7.2, RESP_SECR_QTY: 'escasa' };
const item = (id, hora, datos) => ({ id, tipo: 'CONTROL', cama: 5, pid: 'pid-5', horaToma: SIM.fecha + ' ' + hora, autor: 'kine.edicion@demo.cl', datos: Object.assign({}, datosBase, datos || {}) });
const manda = items => P({ accion: 'desdeKaptus', token: 'llave-enlace', items });
manda([item('ctl-e0001', '08:10'), item('ctl-e0002', '09:00'), item('ctl-e0003', '09:00'),   // 2 y 3: toque doble (idénticos)
  { id: 'ev-e-ktm1', tipo: 'EVENTO', evento: 'KTM', cama: 5, pid: 'pid-5', horaToma: SIM.fecha + ' 09:20', autor: 'kine.edicion@demo.cl', datos: { hora: '09:20' } }]);
const hist = () => api('GET_HISTORIAL_PACIENTE', { idCama: '5' }, null).data;
eq('el historial muestra 2 controles (el toque doble se ve una vez)', hist().kaptus.map(k => k.ID_CONTROL), ['ctl-e0001', 'ctl-e0002']);

console.log('\n1 · Sin la sesión de Coordinación, nada');
['COORD_ANULAR_CONTROL', 'COORD_CORREGIR_VALOR', 'COORD_ANULAR_GSA', 'COORD_RESTAURAR_EVENTO', 'COORD_ANULADOS'].forEach(a =>
  eq(a + ' con token falso', api(a, { token: 'falso', idControl: 'ctl-e0001', idGsa: 'x', idEvento: 'ev-e-ktm1', pid: 'pid-5', motivo: 'Duplicado', cambios: { KAP_FC: 90 } }, null).ok, false));
global._coordGuardarClave('coord1', 'clave-de-prueba-x');
const TK = api('COORD_ENTRAR', { usuario: 'coord1', clave: 'clave-de-prueba-x' }, null).data.token;
si('Coordinación entra', !!TK);

console.log('\n2 · Anular y restaurar un control');
eq('sin motivo no', api('COORD_ANULAR_CONTROL', { token: TK, idControl: 'ctl-e0001', motivo: '' }, null).ok, false);
let r = api('COORD_ANULAR_CONTROL', { token: TK, idControl: 'ctl-e0001', motivo: 'Paciente equivocado' }, null);
eq('anulado', r.data && r.data.estado, 'anulado');
eq('desaparece del historial', hist().kaptus.map(k => k.ID_CONTROL), ['ctl-e0002']);
eq('…y de las atenciones del turno (el toque doble cuenta una)', global.kaptusControlesDelTurno('pid-5', SIM.fecha + '-Dia'), 1);
let an = api('COORD_ANULADOS', { token: TK, pid: 'pid-5' }, null).data;
eq('Coordinación lo ve en la lista de anulados, con motivo y firma', an.controles.map(c => [c.ID_CONTROL, c.anul && c.anul.motivo, c.anul && c.anul.firma]), [['ctl-e0001', 'Paciente equivocado', 'MCC']]);
r = api('COORD_ANULAR_CONTROL', { token: TK, idControl: 'ctl-e0001', restaurar: true }, null);
eq('restaurado vuelve a «vigente»', r.data && r.data.estado, 'vigente');
eq('vuelve al historial', hist().kaptus.map(k => k.ID_CONTROL), ['ctl-e0001', 'ctl-e0002']);

console.log('\n3 · El toque doble se anula entero');
api('COORD_ANULAR_CONTROL', { token: TK, idControl: 'ctl-e0002', motivo: 'Duplicado' }, null);
eq('ni la gemela escondida aparece', hist().kaptus.map(k => k.ID_CONTROL), ['ctl-e0001']);
eq('las dos quedan anuladas', ['ctl-e0002', 'ctl-e0003'].map(id => DB.KAPTUS_CONTROLES.find(x => x.ID_CONTROL === id).ESTADO), ['anulado', 'anulado']);
api('COORD_ANULAR_CONTROL', { token: TK, idControl: 'ctl-e0002', restaurar: true }, null);

console.log('\n4 · Corregir valores como en una planilla');
const corr = c => api('COORD_CORREGIR_VALOR', { token: TK, idControl: 'ctl-e0001', cambios: c }, null);
eq('fuera de rango no', corr({ KAP_FC: 400 }).ok, false);
eq('la vía aérea no se corrige aquí', corr({ VENT_VIA_AEREA: 'TQT' }).ok, false);
eq('el soporte tampoco', corr({ VENT_SOPORTE: 'VNI' }).ok, false);
eq('secreciones fuera de la lista no', corr({ RESP_SECR_QTY: 'muchas' }).ok, false);
r = corr({ KAP_FC: 88, VENT_PPL: 26, VENT_VT: 500, KAP_PAD: 66, RESP_SECR_QTY: 'abundante' });
eq('corregido', r.ok, true);
let d = DB.KAPTUS_CONTROLES.find(x => x.ID_CONTROL === 'ctl-e0001'); d = JSON.parse(d.DATOS_JSON);
eq('valores nuevos', [d.KAP_FC, d.VENT_PPL, d.VENT_VT, d.RESP_SECR_QTY], [88, 26, 500, 'abundante']);
eq('el valor del celular queda guardado', [d._corr.KAP_FC.a, d._corr.VENT_VT.a, d._corr.KAP_FC.f], [96, 400, 'MCC']);
eq('ΔP recalculada (26 − 8)', d.CALC_DP, 18);
eq('PAM recalculada ((120 + 2·66)/3)', d.KAP_PAM, 84);
eq('ml/kg escalado (6,2 · 500/400)', d.CALC_ML_KG, 7.8);
eq('vol. minuto recalculado (18 · 500)', d.CALC_VOL_MIN, 9);
r = corr({ KAP_FC: 96 });
d = JSON.parse(DB.KAPTUS_CONTROLES.find(x => x.ID_CONTROL === 'ctl-e0001').DATOS_JSON);
si('volver al valor del celular quita su marca (las otras quedan)', !d._corr.KAP_FC && !!d._corr.VENT_VT, Object.keys(d._corr));
eq('el historial trae la marca para pintar ✎', Object.keys(hist().kaptus.find(k => k.ID_CONTROL === 'ctl-e0001').datos._corr).sort(), ['KAP_PAD', 'RESP_SECR_QTY', 'VENT_PPL', 'VENT_VT']);
eq('un control anulado no se corrige', (api('COORD_ANULAR_CONTROL', { token: TK, idControl: 'ctl-e0002', motivo: 'Duplicado' }, null),
  api('COORD_CORREGIR_VALOR', { token: TK, idControl: 'ctl-e0002', cambios: { KAP_FC: 90 } }, null).ok), false);

console.log('\n5 · Un reenvío no revive ni pisa');
manda([Object.assign(item('ctl-e0001', '08:10'), { relleno: true }), Object.assign(item('ctl-e0002', '09:00'), { relleno: true })]);
d = JSON.parse(DB.KAPTUS_CONTROLES.find(x => x.ID_CONTROL === 'ctl-e0001').DATOS_JSON);
eq('el relleno no pisa la corrección', d.VENT_VT, 500);
eq('el relleno no revive el anulado', DB.KAPTUS_CONTROLES.find(x => x.ID_CONTROL === 'ctl-e0002').ESTADO, 'anulado');

console.log('\n6 · Eventos: anular y restaurar');
api('COORD_CORREGIR_EVENTO', { token: TK, idEvento: 'ev-e-ktm1', anular: true, motivo: 'Error de digitación' }, null);
eq('el evento sale del historial', hist().kaptusEventos.map(x => x.ID_EVENTO), []);
an = api('COORD_ANULADOS', { token: TK, pid: 'pid-5' }, null).data;
eq('Coordinación lo ve anulado (sin las marcas)', an.eventos.map(x => [x.ID_EVENTO, x.anul && x.anul.motivo]), [['ev-e-ktm1', 'Error de digitación']]);
eq('restaurar', api('COORD_RESTAURAR_EVENTO', { token: TK, idEvento: 'ev-e-ktm1' }, null).ok, true);
eq('vuelve al historial', hist().kaptusEventos.map(x => x.ID_EVENTO), ['ev-e-ktm1']);
const marca = DB.KAPTUS_EVENTOS.find(x => x.CODIGO === 'CORRECCION');
eq('una marca no se restaura', api('COORD_RESTAURAR_EVENTO', { token: TK, idEvento: marca.ID_EVENTO }, null).ok, false);

console.log('\n7 · GSA duplicado');
DB.GSA_IMPORTADAS = DB.GSA_IMPORTADAS || [];
DB.GSA_IMPORTADAS.push({ ID_GSA: 'gsa-e1', PATIENT_ID: 'pid-5', ID_CAMA: '5', FECHA: SIM.fecha, HORA: '04:10', PH: 7.31, ESTADO: 'ok', DETALLE: '' },
  { ID_GSA: 'gsa-e2', PATIENT_ID: 'pid-5', ID_CAMA: '5', FECHA: SIM.fecha, HORA: '04:10', PH: 7.31, ESTADO: 'ok', DETALLE: 'lab' },
  { ID_GSA: 'gsa-e3', PATIENT_ID: 'pid-5', ID_CAMA: '5', FECHA: SIM.fecha, HORA: '05:10', PH: 7.33, ESTADO: 'descartado', DETALLE: '' });
eq('sin motivo no', api('COORD_ANULAR_GSA', { token: TK, idGsa: 'gsa-e2', motivo: '' }, null).ok, false);
eq('lo descartado no se anula (no se está mostrando)', api('COORD_ANULAR_GSA', { token: TK, idGsa: 'gsa-e3', motivo: 'Duplicado' }, null).ok, false);
eq('anular', api('COORD_ANULAR_GSA', { token: TK, idGsa: 'gsa-e2', motivo: 'Duplicado' }, null).ok, true);
const gsaU = () => api('GET_HISTORIAL_UNIDAD', {}, null).data.porPid['pid-5'].gsa.map(g => g.ID_GSA).sort();   // (el simulador no carga svc_gsa: se mira el historial de la unidad)
eq('sale del historial', gsaU(), ['gsa-e1']);
const g2 = DB.GSA_IMPORTADAS.find(g => g.ID_GSA === 'gsa-e2');
si('el detalle dice quién y por qué (sin perder lo que decía)', /^lab · anulado por MCC .*: Duplicado$/.test(g2.DETALLE), g2.DETALLE);
eq('Coordinación lo ve en anulados', api('COORD_ANULADOS', { token: TK, pid: 'pid-5' }, null).data.gsa.map(g => g.ID_GSA), ['gsa-e2']);
eq('restaurar', api('COORD_ANULAR_GSA', { token: TK, idGsa: 'gsa-e2', restaurar: true }, null).data.estado, 'ok');
eq('vuelve', gsaU(), ['gsa-e1', 'gsa-e2']);

console.log('\n8 · Hacia el celular');
const feed = P({ accion: 'correccionesEventos', token: 'llave-enlace', desde: '' });
const deCtl = (feed.correcciones || []).filter(c => c.objeto === 'control' && c.corrige === 'ctl-e0001');
si('anular, restaurar y corregir valores del control salen hacia Kaptus', deCtl.some(c => c.anula) && deCtl.some(c => c.restaura) && deCtl.some(c => c.valores), deCtl.map(c => c.anula ? 'anula' : c.restaura ? 'restaura' : 'valores'));
const val = deCtl.find(c => c.valores);
eq('los valores viajan con los nombres del RCE', JSON.parse(val.valores).VENT_VT, 500);
const evr = (feed.correcciones || []).find(c => c.objeto === 'evento' && c.restaura === true);
eq('la restauración del evento también', evr && evr.corrige, 'ev-e-ktm1');
// El servidor del celular (svc_movil): la misma conversión que hará con la hoja MOVIL_*.
const fsm = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'v2', 'svc_movil.gs'), 'utf8');
si('svc_movil busca el episodio de un control en MOVIL_CONTROLES', /c && c\.objeto === "control"[\s\S]{0,200}mov_HOJAS\.CONTROLES/.test(fsm));
si('svc_movil arma AJUSTE_RCE con ANULA, RESTAURA y VALORES', /tipo: "AJUSTE_RCE"/.test(fsm) && /"VALORES" : \(c\.restaura === true \? "RESTAURA" : "ANULA"\)/.test(fsm));

console.log('\n' + (fails.length ? '❌ ' + fails.length + ' fallas: ' + fails.join(' | ') : '✅ modo edición: todo en orden'));
process.exit(fails.length ? 1 : 0);
