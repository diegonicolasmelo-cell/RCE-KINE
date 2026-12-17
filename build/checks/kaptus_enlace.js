// kaptus_enlace.js — Guardia de «RCE by Kaptus», enlace inmediato servidor a
// servidor (svc_kaptus.gs → kaptusDesdeServidor, 22-nov-2026).
//   1. Apagado por defecto: sin llave o con CONFIG.KAPTUS_ENLACE_ACTIVO=FALSE no entra nada.
//   2. La llave es la del enlace (KAPTUS_SERVIDOR_TOKEN), no la del teléfono, y la
//      puerta de Pulse cerrada no lo frena.
//   3. La CAMA decide el episodio; cama vacía o control anterior al ingreso ⇒ rechazo.
//   4. La firma sale del correo (KINESIOLOGOS.EMAIL); correo ajeno firma «KAPTUS».
//   5. Controles a KAPTUS_CONTROLES, eventos a KAPTUS_EVENTOS; reenviar no duplica.
//   6. Ni nombre ni RUT; no toca EVOLUCIONES ni CAMAS_ESTADO; el historial trae los eventos.
// Fechas RELATIVAS a hoy. Uso: node build/checks/kaptus_enlace.js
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
CONFIG.PULSE_ACTIVO = 'FALSE';
for (let i = DB.CAMAS_ESTADO.length + 1; i <= 18; i++) DB.CAMAS_ESTADO.push({ ID_CAMA: String(i), OCUPADA: false });
const cama = id => DB.CAMAS_ESTADO.find(c => String(c.ID_CAMA) === String(id));
Object.assign(cama(3), { OCUPADA: true, PATIENT_ID: 'pid-3', VIA_AEREA: 'TOT', SOPORTE: 'VM', FECHA_INGRESO: hace(2), TS_INGRESO: hace(2) + ' 15:00' });
Object.assign(cama(4), { OCUPADA: false, PATIENT_ID: '' });
DB.KINESIOLOGOS = DB.KINESIOLOGOS || [];
DB.KINESIOLOGOS.push({ FIRMA: 'DMV', NOMBRE: 'Kine de prueba', EMAIL: 'kine.prueba@demo.cl', ACTIVO: true });

const item = (id, extra) => Object.assign({ id, tipo: 'CONTROL', cama: 3, horaToma: SIM.fecha + ' 09:30', autor: 'kine.prueba@demo.cl',
  datos: { VENT_SOPORTE: 'VM', VENT_MODO: 'CPAP/PS', VENT_PEEP: 6, KAP_FC: 98 } }, extra || {});
const manda = (items, token) => P({ accion: 'desdeKaptus', token: token === undefined ? 'llave-enlace' : token, items });

console.log('\n1 · Apagado por defecto');
eq('sin llave no entra', manda([item('ctl-a0001')]).error, 'ENLACE_APAGADO');
PROPS.setProperty('KAPTUS_SERVIDOR_TOKEN', 'llave-enlace');
eq('con llave pero CONFIG en FALSE, tampoco', manda([item('ctl-a0001')]).error, 'ENLACE_APAGADO');
CONFIG.KAPTUS_ENLACE_ACTIVO = 'TRUE';

console.log('\n2 · La llave del enlace (y Pulse cerrado no lo frena)');
eq('llave equivocada', manda([item('ctl-a0001')], 'otra').error, 'TOKEN_INVALIDO');
eq('lista vacía = prueba del enlace', manda([]).enlace, 'listo');
const evo0 = JSON.stringify(DB.EVOLUCIONES), cam0 = JSON.stringify(DB.CAMAS_ESTADO);
let r = manda([item('ctl-a0001')]);
eq('con la llave y Pulse cerrado, entra', r.recibidos, ['ctl-a0001']);

console.log('\n3 · La cama decide el episodio');
let f = (DB.KAPTUS_CONTROLES || []).find(x => x.ID_CONTROL === 'ctl-a0001') || {};
eq('el control queda con el episodio de la cama', f.PATIENT_ID, 'pid-3');
eq('…y su turno desde la hora de toma', f.TURNO_KEY, SIM.fecha + '-Dia');
eq('cama vacía se rechaza', manda([item('ctl-a0002', { cama: 4 })]).rechazados[0].motivo, 'CAMA_VACIA');
eq('antes del ingreso de quien está ahora, se rechaza', manda([item('ctl-a0003', { horaToma: hace(2) + ' 10:00' })]).rechazados[0].motivo, 'ANTES_DEL_INGRESO');
eq('antes del ingreso pero con la estadía de la cama (vínculo por RUT): entra', manda([item('ctl-a0003p', { horaToma: hace(2) + ' 10:00', pid: 'pid-3' })]).recibidos, ['ctl-a0003p']);
eq('…y queda con la hora del celular', (DB.KAPTUS_CONTROLES.find(x => x.ID_CONTROL === 'ctl-a0003p') || {}).HORA_TOMA, hace(2) + ' 10:00');
eq('con la estadía de OTRO paciente que ya no está: se rechaza', manda([item('ctl-a0003q', { horaToma: hace(2) + ' 10:00', pid: 'pid-otro' })]).rechazados[0].motivo, 'PACIENTE_YA_NO_ESTA');
eq('hora futura se rechaza', manda([item('ctl-a0004', { horaToma: SIM.fecha + ' 23:00' })]).rechazados[0].motivo, 'HORA_FUTURA');

console.log('\n4 · Firma desde el correo');
eq('correo de la dotación → su firma', f.FIRMA, 'DMV');
manda([item('ctl-a0005', { autor: 'interno@uls.cl' })]);
eq('correo ajeno → KAPTUS', (DB.KAPTUS_CONTROLES.find(x => x.ID_CONTROL === 'ctl-a0005') || {}).FIRMA, 'KAPTUS');
// 25-nov-2026: sin correo en KINESIOLOGOS, manda la firma por iniciales que trae Kaptus… si existe en el RCE.
manda([item('ctl-a0005b', { autor: 'sin.correo@demo.cl', firma: 'dmv' })]);
eq('correo sin cargar pero iniciales de la dotación → esa firma', (DB.KAPTUS_CONTROLES.find(x => x.ID_CONTROL === 'ctl-a0005b') || {}).FIRMA, 'DMV');
manda([item('ctl-a0005c', { autor: 'sin.correo@demo.cl', firma: 'ZZZ' })]);
eq('iniciales que no existen en el RCE → KAPTUS', (DB.KAPTUS_CONTROLES.find(x => x.ID_CONTROL === 'ctl-a0005c') || {}).FIRMA, 'KAPTUS');

console.log('\n5 · Eventos y reenvío');
r = manda([{ id: 'ev-a0001', tipo: 'EVENTO', evento: 'EXTUBACION', cama: 3, horaToma: SIM.fecha + ' 09:40', autor: 'kine.prueba@demo.cl', datos: { dispositivo: 'CNAF', hora: '09:40', nombre: 'NOMBRE FICTICIO' } }]);
eq('el evento entra', r.recibidos, ['ev-a0001']);
const fe = (DB.KAPTUS_EVENTOS || []).find(x => x.ID_EVENTO === 'ev-a0001') || {};
eq('…a KAPTUS_EVENTOS con su código', fe.CODIGO, 'EXTUBACION');
eq('…sin la llave «nombre»', JSON.parse(fe.DATOS_JSON || '{}').nombre, undefined);
eq('evento fuera del catálogo se rechaza', manda([{ id: 'ev-a0002', tipo: 'EVENTO', evento: 'CAMBIO_FILTRO', cama: 3, horaToma: SIM.fecha + ' 09:41', autor: '' }]).rechazados[0].motivo, 'EVENTO_DESCONOCIDO');
manda([item('ctl-a0001'), { id: 'ev-a0001', tipo: 'EVENTO', evento: 'EXTUBACION', cama: 3, horaToma: SIM.fecha + ' 09:40', autor: '' }]);
eq('reenviar no duplica controles', DB.KAPTUS_CONTROLES.filter(x => x.ID_CONTROL === 'ctl-a0001').length, 1);
eq('reenviar no duplica eventos', DB.KAPTUS_EVENTOS.filter(x => x.ID_EVENTO === 'ev-a0001').length, 1);

console.log('\n6 · Privacidad y alcance');
si('ni nombre ni RUT en las hojas', !/NOMBRE FICTICIO|12\.345\.678/.test(JSON.stringify(DB.KAPTUS_CONTROLES) + JSON.stringify(DB.KAPTUS_EVENTOS)));
si('no toca EVOLUCIONES', JSON.stringify(DB.EVOLUCIONES) === evo0);
si('no toca CAMAS_ESTADO', JSON.stringify(DB.CAMAS_ESTADO) === cam0);
const h = api('GET_HISTORIAL_PACIENTE', { patientId: 'pid-3' }, null);
const hd = (h && h.data) || {};
eq('el historial trae los eventos del teléfono', (hd.kaptusEventos || []).map(x => x.CODIGO), ['EXTUBACION']);
manda([{ id: 'ev-a0003', tipo: 'EVENTO', evento: 'NOTA', cama: 3, horaToma: SIM.fecha + ' 08:15', autor: '', datos: { descripcion: 'Electroencefalograma', hora: '08:15' } }]);
const h2 = (api('GET_HISTORIAL_PACIENTE', { patientId: 'pid-3' }, null).data || {}).kaptusEventos || [];
eq('un evento libre se ve en la sábana con su texto', (h2.find(x => x.CODIGO === 'NOTA') || {}).NOMBRE, 'Electroencefalograma');

console.log('\n7 · Cambio de cama desde el celular');
Object.assign(cama(8), { OCUPADA: true, PATIENT_ID: 'pid-8', VIA_AEREA: 'TOT', TS_INGRESO: hace(1) + ' 08:00' });
Object.assign(cama(9), { OCUPADA: false, PATIENT_ID: '' });
const tras = id => ({ id, tipo: 'EVENTO', evento: 'TRASLADO', cama: 9, horaToma: SIM.fecha + ' 09:50', autor: 'kine.prueba@demo.cl', datos: { desde: 'UCI-08', hasta: 'UCI-09' } });
r = manda([tras('ev-tr001'), item('ctl-tr001', { cama: 9, horaToma: SIM.fecha + ' 09:55' })]);
eq('el traslado y el control que viene detrás entran', r.recibidos, ['ev-tr001', 'ctl-tr001']);
eq('el paciente quedó en la cama 9', cama(9).PATIENT_ID, 'pid-8');
eq('la cama 8 quedó libre', String(cama(8).OCUPADA), 'false');
eq('el control quedó con su paciente', (DB.KAPTUS_CONTROLES.find(x => x.ID_CONTROL === 'ctl-tr001') || {}).PATIENT_ID, 'pid-8');
r = manda([tras('ev-tr001')]);
eq('reenviar el mismo traslado no hace nada raro', r.recibidos, ['ev-tr001']);
eq('…y el paciente sigue en la 9', cama(9).PATIENT_ID, 'pid-8');
Object.assign(cama(10), { OCUPADA: true, PATIENT_ID: 'pid-10' });
r = manda([{ ...tras('ev-tr002'), datos: { desde: 'UCI-09', hasta: 'UCI-10' } }]);
eq('a una cama ocupada no se mueve', r.rechazados[0] && r.rechazados[0].motivo, 'TRASLADO_DESTINO_OCUPADA');
eq('…y nadie se movió', [cama(9).PATIENT_ID, cama(10).PATIENT_ID], ['pid-8', 'pid-10']);

console.log('\n8 · Camas de prueba (19 y 20 = «Cama de prueba 1/2» en Kaptus)');
DB.CAMAS_ESTADO.push({ ID_CAMA: '19', OCUPADA: true, PATIENT_ID: 'pid-19' });
r = manda([item('ctl-pr001', { cama: 19 })]);
eq('un control de la cama de prueba 1 entra', r.recibidos, ['ctl-pr001']);
eq('la cama 21 no existe: se rechaza', manda([item('ctl-pr002', { cama: 21 })]).rechazados[0].motivo, 'CAMA_INVALIDA');

console.log('\n9 · Equipos de la sala: Kaptus alimenta, el RCE muestra');
DB.VENTILADORES = DB.VENTILADORES || [];
DB.MOVIMIENTOS_VM = DB.MOVIMIENTOS_VM || [];
DB.VENTILADORES.push(
  { ID_VM: 'vm-sav2', NOMBRE: 'Savina 2', MODELO: 'Savina', ACTIVO: true, UBIC_TIPO: 'BODEGA', UBIC_DETALLE: '', ESTADO: 'Operativo', EN_USO: false },
  { ID_VM: 'vm-mek12', NOMBRE: 'Mek 12', ACTIVO: true, UBIC_TIPO: 'CAMA', UBIC_DETALLE: '3', ESTADO: 'Operativo', EN_USO: true },
  { ID_VM: 'vm-v601', NOMBRE: 'V60 Nº1', MODELO: 'V60', ACTIVO: true, UBIC_TIPO: 'BODEGA', UBIC_DETALLE: '', ESTADO: 'Operativo', OBS: 'VNI', EN_USO: false });
const vm = id => DB.VENTILADORES.find(x => x.ID_VM === id);
r = manda([item('ctl-eq001', { horaToma: SIM.fecha + ' 09:58', equipos: [{ equipo: 'Savina 2', enUso: true }, { equipo: 'V60 1', enUso: false }, { equipo: 'Vela 99', enUso: false }] })]);
eq('el control entra igual', r.recibidos, ['ctl-eq001']);
eq('el Savina 2 queda en la cama 3, en uso', [vm('vm-sav2').UBIC_TIPO, vm('vm-sav2').UBIC_DETALLE, String(vm('vm-sav2').EN_USO)], ['CAMA', '3', 'true']);
eq('el V60 «1» de Kaptus es el «V60 Nº1» del RCE, y queda en la sala sin uso', [vm('vm-v601').UBIC_TIPO, vm('vm-v601').UBIC_DETALLE], ['CAMA', '3']);
eq('el Mek 12 que el RCE tenía en la cama 3 pasa al pasillo', vm('vm-mek12').UBIC_TIPO, 'PASILLO');
si('avisa del equipo que no está en el inventario', (r.avisosEquipos || []).some(a => /Vela 99/.test(a)), r.avisosEquipos);
const movs0 = DB.MOVIMIENTOS_VM.length;
manda([item('ctl-eq002', { horaToma: SIM.fecha + ' 09:59', equipos: [{ equipo: 'Savina 2', enUso: true }, { equipo: 'V60 1', enUso: false }] })]);
eq('si nada cambió, no se mueve nada', DB.MOVIMIENTOS_VM.length, movs0);
manda([item('ctl-eq003', { horaToma: SIM.fecha + ' 10:00', equipos: [] })]);
eq('una lista vacía no saca a nadie', vm('vm-sav2').UBIC_DETALLE, '3');

console.log('\n10 · La ronda del celular: fecha de etiqueta y cama revisada');
DB.CHECK_EQUIPOS = DB.CHECK_EQUIPOS || [];
const ayer2 = hace(2);
r = manda([
  { id: 'ev-fi001', tipo: 'EVENTO', evento: 'FILTRO', cama: 3, horaToma: SIM.fecha + ' 09:30', autor: 'kine.prueba@demo.cl', datos: { k: 'hme', fecha: ayer2 } },
  { id: 'ev-ro001', tipo: 'EVENTO', evento: 'RONDA', cama: 3, horaToma: SIM.fecha + ' 09:31', autor: 'kine.prueba@demo.cl', datos: { hallazgos: 'Filtro HME vencido' } }]);
eq('los dos entran', r.recibidos, ['ev-fi001', 'ev-ro001']);
eq('la fecha de etiqueta del HME pasa a la cama', cama(3).DISP_HME_FECHA, ayer2);
eq('…con procedencia Kaptus', JSON.parse(cama(3).DISP_EDIT_JSON || '{}').hme.o, 'kaptus');
const chk = DB.CHECK_EQUIPOS.filter(x => String(x.ID_CAMA) === '3').pop() || {};
eq('la cama queda revisada en el turno, con la firma de quien hizo la ronda', [chk.ESTADO, chk.FIRMA], ['ok', 'DMV']);

console.log('\n11 · Lo que ya llegó, o el relleno de lo anterior, no vuelve a mover nada');
const hmeAntes = cama(3).DISP_HME_FECHA;
r = manda([{ id: 'ev-fi002', tipo: 'EVENTO', evento: 'FILTRO', cama: 3, horaToma: SIM.fecha + ' 09:40', autor: 'kine.prueba@demo.cl', relleno: true, datos: { k: 'hme', fecha: hace(9) } }]);
eq('el relleno se guarda', r.recibidos, ['ev-fi002']);
eq('…pero no pisa la fecha de etiqueta', cama(3).DISP_HME_FECHA, hmeAntes);
cama(3).DISP_HME_FECHA = hace(1);
r = manda([{ id: 'ev-fi001', tipo: 'EVENTO', evento: 'FILTRO', cama: 3, horaToma: SIM.fecha + ' 09:30', autor: 'kine.prueba@demo.cl', datos: { k: 'hme', fecha: hace(2) } }]);
eq('un filtro que ya había llegado no se vuelve a aplicar', cama(3).DISP_HME_FECHA, hace(1));
r = manda([{ ...tras('ev-tr003'), relleno: true, datos: { desde: 'UCI-09', hasta: 'UCI-11' } }]);
eq('un traslado de relleno no mueve al paciente', cama(9).PATIENT_ID, 'pid-8');

console.log('\n12 · Suspensión de sedación y de BNM (automáticas al guardar el control en Kaptus)');
r = manda([
  { id: 'ct-auto01-sed', tipo: 'EVENTO', evento: 'SUSPENSION_SEDACION', cama: 3, horaToma: SIM.fecha + ' 10:05', autor: 'kine.prueba@demo.cl', datos: { hora: '10:05', farmacos: 'Fentanilo, Propofol' } },
  { id: 'ct-auto01-bnm', tipo: 'EVENTO', evento: 'FIN_BNM', cama: 3, horaToma: SIM.fecha + ' 10:05', autor: 'kine.prueba@demo.cl', datos: { hora: '10:05' } },
  { id: 'ct-auto01-dva', tipo: 'EVENTO', evento: 'SUSPENSION_DVA', cama: 3, horaToma: SIM.fecha + ' 10:05', autor: 'kine.prueba@demo.cl', datos: { hora: '10:05', farmacos: 'Noradrenalina' } }]);
eq('las tres entran (no son eventos desconocidos)', r.recibidos, ['ct-auto01-sed', 'ct-auto01-bnm', 'ct-auto01-dva']);
eq('quedan en KAPTUS_EVENTOS con su código', DB.KAPTUS_EVENTOS.filter(x => /^ct-auto01/.test(x.ID_EVENTO)).map(x => x.CODIGO), ['SUSPENSION_SEDACION', 'FIN_BNM', 'SUSPENSION_DVA']);

console.log('\n13 · Un valor imposible no entra a la sábana (Vt 26: era la FR)');
r = manda([item('ctl-rg001', { datos: { VENT_VT: 26, VENT_FR: 22, VENT_FIO2: 35 } })]);
eq('el control entra', r.recibidos, ['ctl-rg001']);
const dRg = JSON.parse((DB.KAPTUS_CONTROLES.find(x => x.ID_CONTROL === 'ctl-rg001') || {}).DATOS_JSON || '{}');
eq('sin el Vt imposible, con el resto', [dRg.VENT_VT, dRg.VENT_FR, dRg.VENT_FIO2], [undefined, 22, 35]);

console.log('\n15 · Coordinación anula un evento del celular (25-nov-2026)');
manda([{ id: 'ev-reint-mal', tipo: 'EVENTO', evento: 'REINTUBACION', cama: 3, horaToma: SIM.fecha + ' 09:50', autor: 'kine.prueba@demo.cl', datos: { hora: '09:50' } }]);
eq('la reintubación entra y se lee', global.kaptusEventosDeEpisodio('pid-3').some(e => e.CODIGO === 'REINTUBACION' || e.codigo === 'REINTUBACION'), true);
r = manda([{ id: 'ev-anula-1', tipo: 'EVENTO', evento: 'ANULACION', cama: 3, horaToma: SIM.fecha + ' 09:55', autor: 'kine.prueba@demo.cl', datos: { anula: 'ev-reint-mal', motivo: 'anotada por error' } }]);
eq('la anulación entra', r.recibidos, ['ev-anula-1']);
eq('el evento queda anulado y ya no se lee (ni la marca)', [DB.KAPTUS_EVENTOS.find(x => x.ID_EVENTO === 'ev-reint-mal').ESTADO,
  global.kaptusEventosDeEpisodio('pid-3').some(e => /ev-reint-mal|ev-anula-1/.test(JSON.stringify(e)))], ['anulado', false]);

console.log('\n16 · Ubicar equipos sin paciente: cama libre, bodega, equipos médicos (25-nov-2026)');
eq('sin llave no', P({ accion: 'ubicarEquipos', token: 'x', movimientos: [] }).error, 'TOKEN_INVALIDO');
r = P({ accion: 'ubicarEquipos', token: 'llave-enlace', autor: 'kine.prueba@demo.cl', movimientos: [{ equipo: 'Mek 12', tipo: 'CAMA', detalle: 4 }] });
eq('el Mek 12 queda en la cama 4 (libre), sin uso', [r.ok, vm('vm-mek12').UBIC_TIPO, String(vm('vm-mek12').UBIC_DETALLE), String(vm('vm-mek12').EN_USO)], [true, 'CAMA', '4', 'false']);
r = P({ accion: 'ubicarEquipos', token: 'llave-enlace', autor: 'kine.prueba@demo.cl', movimientos: [{ equipo: 'Mek 12', tipo: 'EQUIPOS' }, { equipo: 'Vela 99', tipo: 'BODEGA' }] });
eq('a equipos médicos; un nombre que no existe se avisa', [vm('vm-mek12').UBIC_TIPO, r.avisos.length], ['EQUIPOS', 1]);

console.log('\n16b · Préstamo con su unidad, n.º de serie y «está aquí» desde el celular (28-nov-2026)');
r = P({ accion: 'ubicarEquipos', token: 'llave-enlace', autor: 'kine.prueba@demo.cl', movimientos: [{ equipo: 'Mek 12', tipo: 'PRESTAMO', detalle: 'Intermedio' }] });
eq('prestado a Intermedio', [vm('vm-mek12').UBIC_TIPO, vm('vm-mek12').UBIC_DETALLE], ['PRESTAMO', 'Intermedio']);
eq('sin llave no hay ficha', P({ accion: 'fichaEquipo', token: 'x', equipo: 'Mek 12' }).error, 'TOKEN_INVALIDO');
r = P({ accion: 'fichaEquipo', token: 'llave-enlace', autor: 'kine.prueba@demo.cl', equipo: 'mek 12', serie: 'SV-12345' });
eq('el n.º de serie queda en el RCE', [r.ok, vm('vm-mek12').NUM_SERIE], [true, 'SV-12345']);
eq('un equipo que no está en el stock no se crea', P({ accion: 'fichaEquipo', token: 'llave-enlace', equipo: 'Vela 99', serie: 'X' }).error, 'EQUIPO_NO_EXISTE');
eq('una serie con caracteres raros se rechaza', P({ accion: 'fichaEquipo', token: 'llave-enlace', equipo: 'Mek 12', serie: '<b>' }).error, 'SERIE_INVALIDA');
const movAntes = (DB.MOVIMIENTOS_VM || []).length;
r = P({ accion: 'fichaEquipo', token: 'llave-enlace', autor: 'kine.prueba@demo.cl', equipo: 'Mek 12', confirmar: true });
const conf = (DB.MOVIMIENTOS_VM || []).slice(-1)[0] || {};
eq('«está aquí» deja constancia sin mover nada', [r.confirmado, (DB.MOVIMIENTOS_VM || []).length - movAntes, conf.MOTIVO, conf.DESDE === conf.HACIA, vm('vm-mek12').UBIC_TIPO], [true, 1, 'Confirmado en Kaptus', true, 'PRESTAMO']);
const invP = P({ accion: 'inventarioEquipos', token: 'llave-enlace' });
const mekInv = (invP.equipos || []).find(e => e.nombre === 'Mek 12') || {};
eq('el inventario del celular trae la unidad del préstamo y la serie', [mekInv.detalle, mekInv.serie], ['Intermedio', 'SV-12345']);

console.log('\n14 · El inventario del RCE para la sala del celular (25-nov-2026)');
eq('sin llave no se entrega', P({ accion: 'inventarioEquipos', token: 'otra' }).error, 'TOKEN_INVALIDO');
const inv = P({ accion: 'inventarioEquipos', token: 'llave-enlace' });
eq('responde con los equipos activos y su ubicación', inv.ok && inv.equipos.length > 0 && inv.equipos.every(e => e.nombre && e.categoria && e.ubicacion), true);
eq('sin datos de pacientes', /PATIENT|NOMBRE_PAC|RUT/i.test(JSON.stringify(inv)), false);

console.log('\n17 · Mis camas de Kaptus pintan el reparto del turno del RCE (25-nov-2026)');
const asig = k => JSON.parse(PROPS.getProperty('ASIG_TURNO_' + k) || '{}');
const kTurno = global.turnoLogicoServidor(SIM.fecha, '10:00').turnoKey;
eq('sin llave no', P({ accion: 'misCamas', token: 'x', camas: [1] }).error, 'TOKEN_INVALIDO');
eq('una firma que no existe no pinta nada', P({ accion: 'misCamas', token: 'llave-enlace', autor: 'nadie@demo.cl', firma: 'ZZZ', camas: [1] }).error, 'FIRMA_DESCONOCIDA');
PROPS.setProperty('ASIG_TURNO_' + kTurno, JSON.stringify({ team: ['MCC'], assign: { '2': 'MCC', '9': 'MCC' } }));
r = P({ accion: 'misCamas', token: 'llave-enlace', autor: 'kine.prueba@demo.cl', camas: [1, 2, 3, 99] });
eq('pinta sus camas en el turno en curso (y la 99 no existe)', [r.ok, r.firma, r.turno, JSON.stringify(r.camas)], [true, 'DMV', kTurno, '[1,2,3]']);
eq('…suma la firma al equipo y la cama 2 cambia de dueño; la 9 de MCC queda', [asig(kTurno).team.join(','), asig(kTurno).assign['2'], asig(kTurno).assign['9']], ['MCC,DMV', 'DMV', 'MCC']);
P({ accion: 'misCamas', token: 'llave-enlace', autor: 'kine.prueba@demo.cl', camas: [3, 4] });
eq('elegir de nuevo le quita las que soltó', JSON.stringify(Object.keys(asig(kTurno).assign).filter(c => asig(kTurno).assign[c] === 'DMV').sort()), '["3","4"]');
// 8-dic-2026 (Diego: «los turnos cambian a las 08:00 y a las 20:00»): quien elige antes del arranque lógico
// (9 / 21) pero ya en la hora previa al cambio real queda en el turno QUE VIENE, no en el que termina.
const TR = (hh) => global._turnoParaReparto(SIM.fecha, hh).turnoKey;
eq('reparto: 06:30 sigue en la noche · 07:00 y 08:15 ya son el día · 10:00 día', [TR('06:30'), TR('07:00'), TR('08:15'), TR('10:00')],
  [hace(1) + '-Noche', SIM.fecha + '-Dia', SIM.fecha + '-Dia', SIM.fecha + '-Dia']);
eq('reparto: 18:30 sigue en el día · 19:00 y 20:30 ya son la noche · 23:00 noche', [TR('18:30'), TR('19:00'), TR('20:30'), TR('23:00')],
  [SIM.fecha + '-Dia', SIM.fecha + '-Noche', SIM.fecha + '-Noche', SIM.fecha + '-Noche']);
SIM.hora = '08:15:00';
r = P({ accion: 'misCamas', token: 'llave-enlace', autor: 'kine.prueba@demo.cl', camas: [5] });
eq('elegir camas a las 08:15 las pinta en el turno de DÍA (antes quedaban en la noche anterior)', [r.turno, asig(SIM.fecha + '-Dia').assign['5']], [SIM.fecha + '-Dia', 'DMV']);
SIM.hora = '10:00:00';
eq('la dotación de la hoja viaja sin correos', /@/.test(JSON.stringify(global.equipoDeLaHoja())) || !global.equipoDeLaHoja().some(k => k.f === 'DMV'), false);

console.log('\n18 · La historia se escribe (o dicta) desde el celular (26-nov-2026)');
const H = (extra) => P(Object.assign({ accion: 'guardarHistoria', token: 'llave-enlace', autor: 'kine.prueba@demo.cl', cama: 3 }, extra));
eq('sin llave no', P({ accion: 'guardarHistoria', token: 'x', cama: 3, texto: 'a' }).error, 'TOKEN_INVALIDO');
eq('vacía no borra la historia', H({ texto: '   ' }).error, 'HISTORIA_VACIA');
eq('cama sin paciente se rechaza', H({ cama: 4, texto: 'Ingresa por neumonía.' }).error, 'CAMA_VACIA');
eq('más de 20000 letras se rechaza', H({ texto: 'x'.repeat(20001) }).error, 'HISTORIA_LARGA');
r = H({ texto: 'Ingresa por neumonía grave, RUT 12.345.678-5. Intubado el 23-10.' });
eq('se guarda con la firma de quien la dictó y sin el RUT', [r.ok, r.firma, /12\.345/.test(r.texto), cama(3).HISTORIA_FIRMA], [true, 'DMV', false, 'DMV']);
eq('…y es la misma que lee la entrega', P({ accion: 'historiasEntrega', token: 'llave-enlace', camas: [3] }).historias[0].texto, r.texto);

console.log('\n19 · Coordinación corrige la hora de un evento, en el RCE o en el celular (26-nov-2026)');
manda([{ id: 'ev-supino-1', tipo: 'EVENTO', evento: 'SUPINO', cama: 3, horaToma: SIM.fecha + ' 09:20', autor: 'kine.prueba@demo.cl', datos: { hora: '09:20' } }]);
eq('sin sesión de coordinación no se corrige', api('COORD_CORREGIR_EVENTO', { token: 'falso', idEvento: 'ev-supino-1', hora: '07:30', motivo: 'no se anotó' }, null).ok, false);
global._coordGuardarClave('coord2', 'clave-de-prueba-x');
const TKc = api('COORD_ENTRAR', { usuario: 'coord2', clave: 'clave-de-prueba-x' }, null).data.token;
eq('sin motivo no', api('COORD_CORREGIR_EVENTO', { token: TKc, idEvento: 'ev-supino-1', hora: '07:30', motivo: '' }, null).ok, false);
eq('en el futuro no', api('COORD_CORREGIR_EVENTO', { token: TKc, idEvento: 'ev-supino-1', hora: '23:59', motivo: 'prueba de futuro' }, null).ok, false);
r = api('COORD_CORREGIR_EVENTO', { token: TKc, idEvento: 'ev-supino-1', hora: '07:30', motivo: 'se supinó antes, no se anotó' }, null);
const fs1 = DB.KAPTUS_EVENTOS.find(x => x.ID_EVENTO === 'ev-supino-1');
eq('la copia del RCE toma la hora nueva y guarda la original', [r.ok, String(fs1.HORA).slice(11, 16), JSON.parse(fs1.DATOS_JSON)._horaOriginal.slice(11, 16)], [true, '07:30', '09:20']);
eq('la sábana la lee con la hora nueva y la marca no se ve', global.kaptusEventosDeEpisodio('pid-3').filter(e => /ev-supino-1|corr/.test(e.ID_EVENTO)).map(e => e.ID_EVENTO + ' ' + e.HORA.slice(11, 16)), ['ev-supino-1 07:30']);
let cs = P({ accion: 'correccionesEventos', token: 'llave-enlace', desde: '' });
eq('Kaptus la recoge: solo ids, hora y motivo', [cs.ok, cs.correcciones.length, cs.correcciones[0].corrige, cs.correcciones[0].en.slice(11)], [true, 1, 'ev-supino-1', '07:30']);
eq('…pidiéndola desde su sello vuelve la misma (Kaptus la descarta por id)', P({ accion: 'correccionesEventos', token: 'llave-enlace', desde: cs.correcciones[0].recibido }).correcciones.map(c => c.id), [cs.correcciones[0].id]);
manda([{ id: 'ev-corr-cel', tipo: 'EVENTO', evento: 'CORRECCION', cama: 3, horaToma: SIM.fecha + ' 09:40', autor: 'kine.prueba@demo.cl', datos: { corrige: 'ev-supino-1', en: SIM.fecha + ' 07:45', motivo: 'corregido en el celular' } }]);
eq('la corrección hecha en el celular también llega a la copia del RCE', String(DB.KAPTUS_EVENTOS.find(x => x.ID_EVENTO === 'ev-supino-1').HORA).slice(11, 16), '07:45');
eq('…y no se le devuelve a Kaptus', P({ accion: 'correccionesEventos', token: 'llave-enlace', desde: cs.correcciones[0].recibido }).correcciones.length, 1);

console.log('\n20 · Coordinación anula un evento desde el RCE (28-nov-2026)');
manda([{ id: 'ev-prono-mal', tipo: 'EVENTO', evento: 'PRONO', cama: 3, horaToma: SIM.fecha + ' 08:10', autor: 'kine.prueba@demo.cl', datos: { hora: '08:10' } }]);
eq('sin motivo no', api('COORD_CORREGIR_EVENTO', { token: TKc, idEvento: 'ev-prono-mal', anular: true, motivo: '' }, null).ok, false);
r = api('COORD_CORREGIR_EVENTO', { token: TKc, idEvento: 'ev-prono-mal', anular: true, motivo: 'prono anotado en la cama equivocada' }, null);
eq('queda anulado y la sábana ya no lo lee', [r.ok, DB.KAPTUS_EVENTOS.find(x => x.ID_EVENTO === 'ev-prono-mal').ESTADO, global.kaptusEventosDeEpisodio('pid-3').some(e => e.ID_EVENTO === 'ev-prono-mal')], [true, 'anulado', false]);
const an = P({ accion: 'correccionesEventos', token: 'llave-enlace', desde: '' }).correcciones.filter(c => c.anula);
eq('…y Kaptus la recoge como anulación', [an.length, an[0] && an[0].corrige], [1, 'ev-prono-mal']);

console.log('\n21 · La revisión externa del enlace (28-nov-2026): reenvíos, orden de llegada y episodio');
const ev = (id, evento, cama, hora, datos) => ({ id, tipo: 'EVENTO', evento, cama, horaToma: SIM.fecha + ' ' + hora, autor: 'kine.prueba@demo.cl', datos: datos || {} });
const fila = id => DB.KAPTUS_EVENTOS.find(x => x.ID_EVENTO === id) || {};
manda([ev('ev-r-001', 'PRONO', 3, '06:00'), ev('ev-r-anul', 'ANULACION', 3, '06:05', { anula: 'ev-r-001', motivo: 'anotado por error' })]);
eq('anulado…', fila('ev-r-001').ESTADO, 'anulado');
r = manda([ev('ev-r-001', 'PRONO', 3, '06:00')]);
eq('…y un reenvío del original NO lo revive (se confirma sin reescribir)', [r.recibidos, fila('ev-r-001').ESTADO], [['ev-r-001'], 'anulado']);
manda([ev('ev-r-002', 'SUPINO', 3, '07:00')]);
api('COORD_CORREGIR_EVENTO', { token: TKc, idEvento: 'ev-r-002', hora: '06:40', motivo: 'se supinó antes' }, null);
manda([ev('ev-r-002', 'SUPINO', 3, '07:00')]);
eq('una corrección de hora tampoco se pierde con un reenvío', String(fila('ev-r-002').HORA).slice(11, 16), '06:40');
manda([ev('ev-r-anul2', 'ANULACION', 3, '07:10', { anula: 'ev-r-003', motivo: 'llegó antes' })]);
manda([ev('ev-r-003', 'PRONO', 3, '07:05')]);
eq('la anulación que llega ANTES que su evento lo anula cuando el evento aparece', fila('ev-r-003').ESTADO, 'anulado');
manda([ev('ev-r-anul3', 'ANULACION', 3, '07:20', { anula: 'ev-r-004', motivo: 'mismo lote' }), ev('ev-r-004', 'PRONO', 3, '07:15')]);
eq('…también en el mismo lote, con la anulación primero', fila('ev-r-004').ESTADO, 'anulado');
manda([ev('ev-r-corr', 'CORRECCION', 3, '07:30', { corrige: 'ev-r-005', en: SIM.fecha + ' 07:00', motivo: 'llegó antes' })]);
manda([ev('ev-r-005', 'SUPINO', 3, '07:25')]);
eq('la corrección que llega antes también se aplica al llegar el evento', String(fila('ev-r-005').HORA).slice(11, 16), '07:00');
Object.assign(cama(6), { OCUPADA: true, PATIENT_ID: 'pid-6', VIA_AEREA: 'TOT', SOPORTE: 'VM', FECHA_INGRESO: hace(2), TS_INGRESO: hace(2) + ' 10:00' });
manda([ev('ev-r-006', 'PRONO', 3, '07:40')]);
manda([ev('ev-r-anul6', 'ANULACION', 6, '07:45', { anula: 'ev-r-006', motivo: 'otro paciente' })]);
eq('una anulación de OTRO paciente no anula nada', fila('ev-r-006').ESTADO, 'vigente');
const hme6 = cama(6).DISP_HME_FECHA;
r = manda([ev('ev-r-fut', 'FILTRO', 6, '23:59', { k: 'hme', fecha: hace(0) })]);
eq('un filtro con hora futura se rechaza y NO alcanza a tocar la cama', [r.rechazados.length, cama(6).DISP_HME_FECHA], [1, hme6]);

console.log('\n22 · La pauta APK del celular (28-nov-2026): llega como evento APK, con nombre según el resultado');
r = manda([ev('apk-r-001', 'APK', 3, '08:00', { marcas: '1,1,0,1,1,1,NA,NA', siglas: 'DM', resultado: 'NO_CUMPLE', fecha: SIM.fecha, hora: '08:00' })]);
eq('se recibe', r.recibidos, ['apk-r-001']);
eq('las marcas quedan guardadas tal cual', JSON.parse(fila('apk-r-001').DATOS_JSON || '{}').marcas, '1,1,0,1,1,1,NA,NA');
const apkSab = _kaptusEventosDeFilas([fila('apk-r-001')])[0] || {};
eq('la sábana la nombra «APK no cumple»', apkSab.NOMBRE, 'APK no cumple');

console.log('\n23 · Ingreso desde el celular (28-nov-2026): cama libre se ingresa; ocupada solo se completa');
Object.assign(cama(11), { OCUPADA: false, PATIENT_ID: '', NOMBRE: '', RUT: '', EDAD: '', SEXO: '', DIAGNOSTICO: '' });
eq('sin llave no', P({ accion: 'ingresoKaptus', token: 'x', cama: 11 }).error, 'TOKEN_INVALIDO');
eq('un RUT con dígito verificador malo se rechaza', P({ accion: 'ingresoKaptus', token: 'llave-enlace', cama: 11, rut: '12.345.678-0' }).error, 'RUT_INVALIDO');
// 13-dic-2026 (Diego: «que sea obligatorio» el RUT): sin RUT ni código la cama libre no se abre.
eq('cama libre sin RUT ni código: no se ingresa', [P({ accion: 'ingresoKaptus', token: 'llave-enlace', cama: 11, ts: SIM.fecha + ' 08:30', via: 'TOT' }).error, String(cama(11).OCUPADA)], ['FALTA_IDENTIFICACION', 'false']);
eq('cama libre con «NN» por código: tampoco', [P({ accion: 'ingresoKaptus', token: 'llave-enlace', cama: 11, codHospital: 'NN', ts: SIM.fecha + ' 08:30', via: 'TOT' }).error, String(cama(11).OCUPADA)], ['FALTA_IDENTIFICACION', 'false']);
r = P({ accion: 'ingresoKaptus', token: 'llave-enlace', autor: 'kine.prueba@demo.cl', cama: 11, codHospital: 'CP-0011', ts: SIM.fecha + ' 08:30', via: 'TOT', soporte: 'VM', modo: 'ACVC', sexo: 'F', talla: 160, edad: 64, calibre: '7.5', fijacionCm: '22' });
eq('cama libre: queda ingresada, con nombre provisorio', [r.ok, r.estado, String(cama(11).OCUPADA), cama(11).NOMBRE, cama(11).VIA_AEREA, cama(11).SOPORTE, String(cama(11).EDAD)], [true, 'ingresado', 'true', 'Sin nombre · cama 11', 'TOT', 'VM', '64']);
r = P({ accion: 'ingresoKaptus', token: 'llave-enlace', autor: 'kine.prueba@demo.cl', cama: 11, nombre: 'Paciente Ficticia', rut: '11.111.111-1', diagnostico: 'Neumonía' });
eq('ocupada: completa el nombre provisorio, el RUT y el diagnóstico', [r.estado, cama(11).NOMBRE, cama(11).RUT, cama(11).DIAGNOSTICO], ['completado', 'Paciente Ficticia', '11.111.111-1', 'Neumonía']);
r = P({ accion: 'ingresoKaptus', token: 'llave-enlace', autor: 'kine.prueba@demo.cl', cama: 11, nombre: 'Otro Nombre', rut: '11.111.111-1' });
eq('con otro episodio (pid) la cama ocupada no se toca', P({ accion: 'ingresoKaptus', token: 'llave-enlace', cama: 11, pid: 'otro-pid-123', nombre: 'X' }).error, 'OTRO_PACIENTE_EN_CAMA');
eq('sin vínculo y con un ingreso de hace días: es otro paciente', P({ accion: 'ingresoKaptus', token: 'llave-enlace', cama: 11, ts: hace(-5) + ' 08:30', rut: '22.222.222-2' }).error, 'OTRO_PACIENTE_EN_CAMA');
eq('un nombre real distinto NO se pisa: se avisa', [r.estado, cama(11).NOMBRE, cama(11).RUT, r.avisos.length], ['sin_cambios', 'Paciente Ficticia', '11.111.111-1', 1]);
// 2-dic-2026 (Diego: «vinculemos a través del RUT»): con RUT en los dos lados manda el RUT, no la hora ni el episodio.
r = P({ accion: 'ingresoKaptus', token: 'llave-enlace', cama: 11, ts: hace(-5) + ' 08:30', pid: 'otro-pid-123', rut: '11.111.111-1' });
eq('mismo RUT: es el mismo paciente aunque la hora y el episodio no calcen (devuelve el episodio de la cama)', [r.ok, r.estado, r.pid === String(cama(11).PATIENT_ID)], [true, 'sin_cambios', true]);
eq('otro RUT: es otro paciente aunque la hora calce', P({ accion: 'ingresoKaptus', token: 'llave-enlace', cama: 11, rut: '22.222.222-2' }).error, 'OTRO_PACIENTE_EN_CAMA');
eq('el mismo RUT escrito sin puntos ni guion también es el mismo', P({ accion: 'ingresoKaptus', token: 'llave-enlace', cama: 11, ts: hace(-5) + ' 08:30', rut: '111111111' }).ok, true);
// 13-dic-2026 (Diego: «en NN se pide código paciente o número de ficha»): sin RUT, el código hace lo del RUT.
Object.assign(cama(11), { RUT: '', COD_HOSPITAL: 'CP-4821' });
r = P({ accion: 'ingresoKaptus', token: 'llave-enlace', cama: 11, ts: hace(-5) + ' 08:30', pid: 'otro-pid-123', codHospital: 'cp 4821' });
eq('NN con el mismo código (escrito distinto): es el mismo paciente aunque la hora y el episodio no calcen', [r.ok, r.pid === String(cama(11).PATIENT_ID)], [true, true]);
eq('NN con otro código: es otro paciente aunque la hora calce', P({ accion: 'ingresoKaptus', token: 'llave-enlace', cama: 11, codHospital: 'CP-9999' }).error, 'OTRO_PACIENTE_EN_CAMA');
// 16-dic-2026: «NN» no identifica, y un código débil no une ni separa a nadie.
Object.assign(cama(11), { RUT: '', COD_HOSPITAL: 'NN' });
eq('dos «NN» no son el mismo paciente por llamarse NN', P({ accion: 'ingresoKaptus', token: 'llave-enlace', cama: 11, ts: hace(-5) + ' 08:30', pid: 'otro-pid-123', codHospital: 'nn' }).error, 'OTRO_PACIENTE_EN_CAMA');
Object.assign(cama(11), { COD_HOSPITAL: 'CP-4821' });
r = P({ accion: 'ingresoKaptus', token: 'llave-enlace', cama: 11, pid: String(cama(11).PATIENT_ID), codHospital: 'FICHA 9876' });
eq('el episodio ya vinculado con otro código (ficha): se avisa y no se pisa', [r.ok, r.avisos.length, cama(11).COD_HOSPITAL], [true, 1, 'CP-4821']);
eq('mismo código con otro nombre real y otro episodio: es otro paciente', P({ accion: 'ingresoKaptus', token: 'llave-enlace', cama: 11, pid: 'otro-pid-123', codHospital: 'CP-4821', nombre: 'Otra Persona Inventada' }).error, 'OTRO_PACIENTE_EN_CAMA');
eq('con RUT en los dos lados manda el RUT, no el código', (Object.assign(cama(11), { RUT: '11.111.111-1' }), P({ accion: 'ingresoKaptus', token: 'llave-enlace', cama: 11, rut: '11.111.111-1', codHospital: 'CP-9999' }).ok), true);

console.log('\n24 · El ventilador no se va de la cama sin que nadie lo mueva (28-nov-2026)');
Object.assign(cama(6), { OCUPADA: true, PATIENT_ID: 'pid-6', VIA_AEREA: 'Natural', SOPORTE: 'Oxigenoterapia/OAF', TS_INGRESO: hace(2) + ' 10:00' });
DB.VENTILADORES.push({ ID_VM: 'vm-vela5', NOMBRE: 'Vela 5', MODELO: 'Vela', ACTIVO: true, UBIC_TIPO: 'CAMA', UBIC_DETALLE: '6', ESTADO: 'Operativo', EN_USO: true },
  { ID_VM: 'vm-sav7', NOMBRE: 'Savina 7', MODELO: 'Savina', ACTIVO: true, UBIC_TIPO: 'BODEGA', UBIC_DETALLE: '', ESTADO: 'Operativo', EN_USO: false });
manda([item('ctl-vm-nat1', { cama: 6, horaToma: SIM.fecha + ' 08:10', equipos: [{ equipo: 'V60 Nº1', enUso: true }] })]);
eq('un paciente cuya lista no trae el VM NO lo saca de la cama: queda sin uso', [vm('vm-vela5').UBIC_TIPO, vm('vm-vela5').UBIC_DETALLE, String(vm('vm-vela5').EN_USO)], ['CAMA', '6', 'false']);
manda([item('ctl-vm-nat2', { cama: 6, horaToma: SIM.fecha + ' 08:20', equipos: [{ equipo: 'Savina 7', enUso: true }] })]);
eq('si entra OTRO VM a la cama, el anterior sale (se cambió)', [vm('vm-sav7').UBIC_DETALLE, vm('vm-vela5').UBIC_TIPO], ['6', 'PASILLO']);
// mantenimiento.gs no lo carga el simulador: se trae solo esta rutina (está al final del archivo).
{ const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'v2', 'mantenimiento.gs'), 'utf8');
  (0, eval)(src.slice(src.indexOf('function ventiladoresSinCamaSIMULACRO'))); }
const repVm = global.ventiladoresSinCamaSIMULACRO();
si('la rutina de revisión corre en simulacro y nombra las camas', /cama 6 \(ocupada\): Savina 7 en uso/.test(repVm), repVm.split('\n').slice(0, 8).join(' | '));

console.log('\n24b · El dato del celular va al PACIENTE, no al número de cama (1-dic-2026)');
Object.assign(cama(13), { OCUPADA: true, PATIENT_ID: 'pid-A13', VIA_AEREA: 'TOT', SOPORTE: 'VM', TS_INGRESO: hace(2) + ' 10:00' });
Object.assign(cama(14), { OCUPADA: true, PATIENT_ID: 'pid-B14', VIA_AEREA: 'TOT', SOPORTE: 'VM', TS_INGRESO: hace(2) + ' 10:00' });
// B estaba en la 13 en el celular, pero en el RCE ya lo movieron a la 14.
let rp = manda([item('ctl-pid-01', { cama: 13, pid: 'pid-B14', horaToma: SIM.fecha + ' 09:40' })]);
const fp = (DB.KAPTUS_CONTROLES || []).find(x => x.ID_CONTROL === 'ctl-pid-01') || {};
eq('se guarda en la cama donde está HOY ese paciente', [fp.ID_CAMA, fp.PATIENT_ID], ['14', 'pid-B14']);
rp = manda([item('ctl-pid-02', { cama: 13, pid: 'pid-ZZZ', horaToma: SIM.fecha + ' 09:41' })]);
eq('si ya no está en la unidad se rechaza (no se le anota a quien ocupa la cama)', [(rp.rechazados || []).map(r => r.motivo), !(DB.KAPTUS_CONTROLES || []).some(x => x.ID_CONTROL === 'ctl-pid-02')], [['PACIENTE_YA_NO_ESTA'], true]);
rp = manda([item('ctl-pid-03', { cama: 13, horaToma: SIM.fecha + ' 09:42' })]);
eq('sin episodio (celular viejo) sigue como antes: por cama', ((DB.KAPTUS_CONTROLES || []).find(x => x.ID_CONTROL === 'ctl-pid-03') || {}).PATIENT_ID, 'pid-A13');
rp = manda([{ id: 'ev-tras-pid', tipo: 'EVENTO', evento: 'TRASLADO', cama: 13, pid: 'pid-B14', horaToma: SIM.fecha + ' 09:43', autor: 'kine.prueba@demo.cl', datos: { desde: 'UCI-13', hasta: 'UCI-15' } }]);
eq('un cambio de cama con datos viejos no mueve a OTRO paciente', [cama(13).PATIENT_ID, String(cama(15).OCUPADA)], ['pid-A13', 'false']);
Object.assign(cama(13), { OCUPADA: false, PATIENT_ID: '' }); Object.assign(cama(14), { OCUPADA: false, PATIENT_ID: '' });

console.log('\n24c · La vía aérea del celular cambia la cama del RCE al tiro (1-dic-2026)');
Object.assign(cama(16), { OCUPADA: true, PATIENT_ID: 'pid-C16', VIA_AEREA: 'Natural', SOPORTE: 'Oxigenoterapia/OAF', MODO: 'CNAF',
  FECHA_INICIO_VA: '', TS_INICIO_VA: '', FECHA_INICIO_SOPORTE: hace(1), TS_INICIO_SOPORTE: hace(1) + ' 10:00', TS_INGRESO: hace(3) + ' 10:00', VA_KAPTUS_JSON: '' });
manda([{ id: 'ev-reint-16', tipo: 'EVENTO', evento: 'REINTUBACION', cama: 16, pid: 'pid-C16', horaToma: SIM.fecha + ' 09:05', autor: 'kine.prueba@demo.cl',
  datos: { via: 'TET', calibre: '7.5', fijacionCm: '22', vaFin: 'TOT', sopFin: 'VM', modoFin: '' } }]);
eq('reintubación del celular: la cama queda TOT · VM con la hora del evento', [cama(16).VIA_AEREA, cama(16).SOPORTE, cama(16).TS_INICIO_VA, cama(16).TS_INICIO_SOPORTE, cama(16).TOT_NUMERO], ['TOT', 'VM', SIM.fecha + ' 09:05', SIM.fecha + ' 09:05', '7.5']);
const mk16 = JSON.parse(cama(16).VA_KAPTUS_JSON || 'null') || {};
eq('y guarda cómo estaba (la evolución de ese turno parte de ahí)', [(mk16.antes || {}).VIA_AEREA, (mk16.antes || {}).MODO], ['Natural', 'CNAF']);
manda([item('ctl-modo-16', { cama: 16, pid: 'pid-C16', horaToma: SIM.fecha + ' 09:20', datos: { VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'CPAP/PS' } })]);
eq('el control siguiente pone el modo (CPAP/PS)', cama(16).MODO, 'CPAP/PS');
manda([{ id: 'ev-ext-vieja', tipo: 'EVENTO', evento: 'EXTUBACION', cama: 16, pid: 'pid-C16', horaToma: SIM.fecha + ' 08:00', autor: 'kine.prueba@demo.cl', datos: { vaFin: 'Natural', sopFin: 'Oxigenoterapia/OAF', modoFin: 'CNAF' } }]);
eq('un evento MÁS VIEJO que lo de la cama no la pisa', cama(16).VIA_AEREA, 'TOT');
Object.assign(cama(16), { OCUPADA: false, PATIENT_ID: '' });

console.log('\n24d · Pauta 22 de succión: llega, no sale en la sábana y solo Coordinación la ve (1-dic-2026)');
Object.assign(cama(17), { OCUPADA: true, PATIENT_ID: 'pid-D17', RUT: '16.666.666-6', VIA_AEREA: 'TOT', SOPORTE: 'VM', TS_INGRESO: hace(3) + ' 10:00' });
manda([{ id: 'ev-sup-17', tipo: 'EVENTO', evento: 'SUPERVISION_SUCCION', cama: 17, pid: 'pid-D17', horaToma: SIM.fecha + ' 09:50', autor: 'kine.prueba@demo.cl',
  datos: { supervisado: 'MFB', resp: '1,1,0,1,1,1,1', cumple: false } }]);
eq('la supervisión se guarda como evento de la cama', ((DB.KAPTUS_EVENTOS || []).find(x => x.ID_EVENTO === 'ev-sup-17') || {}).CODIGO, 'SUPERVISION_SUCCION');
eq('no sale en las vistas del paciente (sábana, historial)', global.kaptusEventosDeEpisodio('pid-D17').length, 0);
{ const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'v2', 'svc_coordinacion.gs'), 'utf8');
  global.coordExigirSesion = t => t === 'COORD_OK' ? { ok: true, firma: 'MCC', usuario: 'coord1' } : { ok: false, error: 'sin sesión' };
  (0, eval)(src.slice(src.indexOf('function coordSupervisiones'))); }
eq('abierto para todo el equipo (sin sesión de Coordinación)', global.coordSupervisiones({ token: 'malo', mes: SIM.fecha.slice(0, 7) }).ok, true);
{ const r = global.coordSupervisiones({ token: 'COORD_OK', mes: SIM.fecha.slice(0, 7) }); const x = (r.data || {}).items || [];
  eq('Coordinación la ve por mes, con el RUT del paciente y lo marcado', [x.length, x[0] && x[0].rut, x[0] && x[0].supervisado, x[0] && x[0].resp], [1, '16.666.666-6', 'MFB', '1,1,0,1,1,1,1']);
  eq('otro mes: nada', ((global.coordSupervisiones({ token: 'COORD_OK', mes: '2001-01' }).data || {}).items || []).length, 0); }
Object.assign(cama(17), { OCUPADA: false, PATIENT_ID: '' });

console.log('\n25 · Lo del RCE se refleja en el celular y el alta del celular llega al RCE (28-nov-2026)');
r = P({ accion: 'historiasEntrega', token: 'llave-enlace', camas: [11, 12] });
const c11 = (r.censo || []).find(x => x.cama === 11) || {};
eq('el censo trae la cama 11 ocupada con su episodio, vía aérea y hora de ingreso', [c11.ocupada, !!c11.pid, c11.va, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(c11.ingreso)], [true, true, 'TOT', true]);
Object.assign(cama(11), { DISP_HME_FECHA: hace(1) });
const c11f = ((P({ accion: 'historiasEntrega', token: 'llave-enlace', camas: [11] }).censo || [])[0] || {}).filtros || {};
eq('el censo trae la fecha de etiqueta del HME editada en el RCE', c11f.hme, hace(1));
si('el censo no trae nombre ni RUT', !/Paciente Ficticia|11\.111/.test(JSON.stringify(r.censo)));
// 30-nov-2026 (ida y vuelta de la vía aérea): días previos a la UCI, tipo de cánula y cuándo el RCE cambió el tubo.
eq('el censo trae días previos y la marca del tubo', ['vaPrevDias' in c11, 'tsDatosVa' in c11, 'tqtTipo' in c11], [true, true, true]);
// 30-nov-2026 · Metas por paciente: del RCE (engranaje) y del celular (evento METAS); manda la más nueva.
{ const g = global.guardarMetasCama({ idCama: '11', metas: { pamMin: 65, spo2Min: 88, spo2Max: 92, otra: 'RUT 11.111.111-1' } });
  eq('el engranaje del RCE guarda las metas (sin texto con RUT)', [g.ok, JSON.parse(cama(11).METAS_JSON).pamMin, 'otra' in JSON.parse(cama(11).METAS_JSON)], [true, 65, false]);
  global._metasACama('11', cama(11).PATIENT_ID, { pamMin: 80, en: 'x' }, '2000-01-01 00:00');
  eq('una meta VIEJA del celular no pisa la del RCE', JSON.parse(cama(11).METAS_JSON).pamMin, 65);
  global._metasACama('11', cama(11).PATIENT_ID, { pamMin: 80, protPulm: true }, '2999-01-01 00:00');
  eq('una más nueva del celular sí', [JSON.parse(cama(11).METAS_JSON).pamMin, JSON.parse(cama(11).METAS_JSON).protPulm], [80, true]);
  global._metasACama('11', cama(11).PATIENT_ID, { pamMin: 80, protPulm: true, fase: 'Weaning', plan: 'PVE mañana' }, '2999-02-01 00:00');
  eq('1-dic: la fase y el plan del celular viajan con las metas; la fase pasa a ser la del paciente', [JSON.parse(cama(11).METAS_JSON).plan, cama(11).FASE_JSON], ['PVE mañana', '["Weaning"]']);
  global._metasACama('11', 'otro-pid', { pamMin: 50 }, '2999-12-01 00:00');
  eq('de otro episodio no toca nada', JSON.parse(cama(11).METAS_JSON).pamMin, 80);
  const cm = ((P({ accion: 'historiasEntrega', token: 'llave-enlace', camas: [11] }).censo || [])[0] || {});
  eq('el censo lleva las metas y su hora al celular', [cm.metas && cm.metas.pamMin, cm.tsMetas, cm.metas && cm.metas.fase], [80, '2999-02-01 00:00', 'Weaning']); }
eq('una cama libre va como libre', ((r.censo || []).find(x => x.cama === 12) || {}).ocupada, false);
eq('el alta sin el episodio correcto no toca nada', P({ accion: 'egresoKaptus', token: 'llave-enlace', cama: 11, pid: 'otro-pid-999', destino: 'Medicina' }).estado, 'ya_estaba');
eq('…y la cama sigue ocupada', String(cama(11).OCUPADA), 'true');
r = P({ accion: 'egresoKaptus', token: 'llave-enlace', autor: 'kine.prueba@demo.cl', cama: 11, pid: c11.pid, destino: 'Medicina' });
eq('con el mismo episodio, el alta del celular egresa en el RCE', [r.ok, r.estado, String(cama(11).OCUPADA)], [true, 'egresado', 'false']);

console.log('\n26 · Un evento se llama igual en los dos lados (28-nov-2026)');
Object.assign(cama(12), { OCUPADA: true, PATIENT_ID: 'pid-12', VIA_AEREA: 'TOT', SOPORTE: 'VM', TS_INGRESO: hace(1) + ' 10:00' });
manda([ev('ev-texto-1', 'PRONO', 12, '09:00', { texto: 'Inicio de ciclo de prono' }), ev('ev-texto-2', 'SUPINO', 12, '09:30')]);
const evs12 = global.kaptusEventosDeEpisodio('pid-12');
eq('con la frase del celular, el RCE la usa tal cual; sin ella, el mismo vocabulario', evs12.map(e => e.NOMBRE), ['Inicio de ciclo de prono', 'Supinación']);

console.log('\n27 · Cargar el stock desde la bodega (28-nov-2026)');
r = P({ accion: 'altaEquipo', token: 'llave-enlace', autor: 'kine.prueba@demo.cl', nombre: 'Vela 9', categoria: 'VM', modelo: 'Vela' });
const v9 = DB.VENTILADORES.find(x => x.NOMBRE === 'Vela 9') || {};
eq('se crea en bodega', [r.estado, v9.UBIC_TIPO, String(v9.ACTIVO)], ['creado', 'BODEGA', 'true']);
eq('el mismo nombre no se duplica', [P({ accion: 'altaEquipo', token: 'llave-enlace', nombre: 'vela 9', categoria: 'VM' }).estado, DB.VENTILADORES.filter(x => x.NOMBRE === 'Vela 9').length], ['ya_existe', 1]);
eq('una categoría rara se rechaza', P({ accion: 'altaEquipo', token: 'llave-enlace', nombre: 'X 1', categoria: 'OTRA' }).error, 'CATEGORIA_INVALIDA');

console.log('\n30 · El alta dada en el celular la archiva el RCE (2-dic-2026)');
Object.assign(cama(7), { OCUPADA: true, PATIENT_ID: 'pid-7', NOMBRE: 'Paciente Siete', VIA_AEREA: 'Natural', SOPORTE: 'Ambiente', FECHA_INGRESO: hace(3), TS_INGRESO: hace(3) + ' 10:00',
  METAS_JSON: '{"fase":"Weaning","plan":"PVE mañana"}', TS_METAS: hace(1) + ' 10:00', HISTORIA_ENTREGA: 'Historia del 7', VA_KAPTUS_JSON: '{"x":1}' });
const archAntes = (DB.ARCHIVO_PACIENTES || []).length;
r = manda([item('alta-otro-pid-1', { tipo: 'EVENTO', evento: 'EGRESO', cama: 7, pid: 'pid-OTRO', horaToma: SIM.fecha + ' 09:50', datos: { motivo: 'ALTA', destino: 'Medicina' } })]);
eq('un egreso de OTRO episodio no egresa a quien está en la cama', String(cama(7).OCUPADA), 'true');
r = manda([item('alta-pid7-0001', { tipo: 'EVENTO', evento: 'EGRESO', cama: 7, pid: 'pid-7', horaToma: SIM.fecha + ' 09:55', datos: { motivo: 'ALTA', destino: 'Medicina' } })]);
eq('el egreso del celular libera la cama en el RCE', String(cama(7).OCUPADA), 'false');
eq('…y archiva el episodio (Archivados)', (DB.ARCHIVO_PACIENTES || []).length, archAntes + 1);
const arch7 = (DB.ARCHIVO_PACIENTES || []).find(a => a.PATIENT_ID === 'pid-7') || {};
eq('…con el motivo y el destino del celular', [arch7.MOTIVO_EGRESO, arch7.DESTINO_EGRESO], ['Traslado a sala', 'Medicina']);
eq('…y borra historia, metas, fase, plan y la vía del celular', [cama(7).HISTORIA_ENTREGA, cama(7).METAS_JSON, cama(7).TS_METAS, cama(7).VA_KAPTUS_JSON], ['', '', '', '']);
eq('el egreso no queda como evento en la sábana', (DB.KAPTUS_EVENTOS || []).filter(x => x.CODIGO === 'EGRESO').length, 0);

console.log('\n31 · Perfil médico (6-dic-2026): R del episodio en el censo y exámenes por episodio');
Object.assign(cama(9), { OCUPADA: true, PATIENT_ID: 'pid-9-aaaa', VIA_AEREA: 'TOT', SOPORTE: 'VM', FECHA_INGRESO: hace(2), TS_INGRESO: hace(2) + ' 10:00', RESIDENTE: 'r2' });
Object.assign(cama(10), { OCUPADA: true, PATIENT_ID: 'pid-10-bbbb', VIA_AEREA: 'Natural', SOPORTE: 'Ambiente', FECHA_INGRESO: hace(2), TS_INGRESO: hace(2) + ' 10:00', RESIDENTE: '' });
const cen = P({ accion: 'historiasEntrega', token: 'llave-enlace', camas: [9, 10] }).censo || [];
eq('el censo trae el R de cada episodio (normalizado) y vacío si no hay', cen.map(c => c.residente), ['R2', '']);
DB.GSA_IMPORTADAS = DB.GSA_IMPORTADAS || [];
DB.GSA_IMPORTADAS.push({ ID_GSA: 'g-9-1', PATIENT_ID: 'pid-9-aaaa', ID_CAMA: '9', FECHA: hace(1), HORA: '04:10', ESTADO: 'ok', PH: 7.31, PAO2: 80, HB: 9.1 },
  { ID_GSA: 'pegado-x', PATIENT_ID: 'pid-9-aaaa', ID_CAMA: '9', FECHA: hace(0), HORA: '06:00', ESTADO: 'ok', PCR: 120, LEUCOCITOS: 14.2 },
  { ID_GSA: 'g-otro', PATIENT_ID: 'pid-anterior-de-la-9', ID_CAMA: '9', FECHA: hace(5), HORA: '04:00', ESTADO: 'ok', PH: 7.2 },
  { ID_GSA: 'g-pend', PATIENT_ID: 'pid-9-aaaa', ID_CAMA: '9', FECHA: hace(0), HORA: '05:00', ESTADO: 'sin_emparejar', PH: 7.0 });
const ex = P({ accion: 'examenesKaptus', token: 'llave-enlace', pid: 'pid-9-aaaa' });
eq('exámenes por EPISODIO: solo los suyos, sin los del paciente anterior de esa cama ni los sin emparejar', (ex.tomas || []).map(t => t.origen + ':' + JSON.stringify(t.v)), ['lab:{"ph":7.31,"pao2":80,"hb":9.1}', 'pegado:{"leuco":14.2,"pcr":120}']);
eq('sin la llave del enlace no hay exámenes', P({ accion: 'examenesKaptus', token: 'x', pid: 'pid-9-aaaa' }).error, 'TOKEN_INVALIDO');
eq('un pid raro se rechaza', P({ accion: 'examenesKaptus', token: 'llave-enlace', pid: '<x>' }).error, 'SIN_VINCULO');

console.log('\n32 · Manda el celular (8-dic-2026): la hora de ingreso del celular no la pisa la evolución del PC');
Object.assign(cama(12), { OCUPADA: false, PATIENT_ID: '', NOMBRE: '', RUT: '', CORRECCIONES_JSON: '' });
r = P({ accion: 'ingresoKaptus', token: 'llave-enlace', autor: 'kine.prueba@demo.cl', cama: 12, codHospital: 'CP-0012', ts: hace(1) + ' 08:00', via: 'TOT', soporte: 'VM', modo: 'ACVC' });
eq('ingreso de AYER 08:00 desde el celular: fecha y hora EXACTAS (no «hoy 08:00»)', [r.estado, cama(12).FECHA_INGRESO, cama(12).TS_INGRESO, cama(12).TS_INICIO_SOPORTE], ['ingresado', hace(1), hace(1) + ' 08:00', hace(1) + ' 08:00']);
const mk12 = JSON.parse(cama(12).CORRECCIONES_JSON || '[]');
eq('queda la marca del celular', mk12.map(x => x.c + ':' + x.f + ':' + x.n), ['FECHA_INGRESO:CELULAR:' + hace(1) + ' 08:00']);
r = api('GUARDAR_EVOLUCION', { ID_CAMA: '12', PATIENT_ID: cama(12).PATIENT_ID, TURNO_KEY: SIM.fecha + '-Dia', PLAN_FIRMA_KINE: 'DMV', ES_INGRESO: true,
  PAC_NOMBRE: 'Paciente Celular', PAC_FECHA_INGRESO: SIM.fecha, PAC_HORA_INGRESO: '10:00', VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'ACVC' }, null);
eq('la evolución de ingreso del PC («hoy 10:00») NO pisa la hora del celular', [cama(12).FECHA_INGRESO, cama(12).TS_INGRESO], [hace(1), hace(1) + ' 08:00']);
r = manda([item('ctl-cel-12', { cama: 12, pid: cama(12).PATIENT_ID, horaToma: hace(1) + ' 09:00' })]);
eq('…y el control de ayer 09:00 entra', (DB.KAPTUS_CONTROLES || []).some(x => x.ID_CONTROL === 'ctl-cel-12' || x.ID === 'ctl-cel-12' || JSON.stringify(x).indexOf('ctl-cel-12') !== -1), true);
global._limpiarCamaInterno('12');
eq('al liberar la cama la marca se va con el episodio', cama(12).CORRECCIONES_JSON, '');
Object.assign(cama(13), { OCUPADA: false, PATIENT_ID: '', CORRECCIONES_JSON: '[{"c":"FECHA_INGRESO","a":"","n":"x","f":"MCC","ts":"x"}]' });
r = P({ accion: 'ingresoKaptus', token: 'llave-enlace', autor: 'kine.prueba@demo.cl', cama: 13, codHospital: 'CP-0013', via: 'Natural' });
eq('sin hora del celular no hay marca, ni la heredada del paciente anterior (el PC escribe la suya)', [r.estado, cama(13).CORRECCIONES_JSON], ['ingresado', '']);

if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
console.log('\n✅ Enlace RCE by Kaptus: todo en orden');
