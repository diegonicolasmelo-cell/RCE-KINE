// solo_lectura.js — El interruptor de SOLO LECTURA para el día del corte a Django (10-dic-2026; diseño §7.1).
//
// LO QUE FIJA:
//   · apagado, el RCE escribe como siempre;
//   · encendido, el PC lee (GET_*, sesión de coordinación) pero NINGUNA acción que escribe pasa, y la planilla no
//     cambia; se apaga y vuelve a escribir;
//   · el celular recibe OCUPADO_REINTENTAR (la app lo deja en su cola) y NUNCA «SOLO_LECTURA» (la app lo bloquea
//     para siempre: src/datos/sync.ts);
//   · la puerta de Pulse y el importador de gases también se frenan.
// Uso: node build/checks/solo_lectura.js
const fs = require('fs');
const path = require('path');
const v2 = path.join(__dirname, '..', '..', 'v2');
const fails = [];
const eq = (l, g, w) => { const okk = String(g) === String(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g) + (okk ? '' : ' (esperado ' + JSON.stringify(w) + ')')); if (!okk) fails.push(l); };
const si = (l, c) => eq(l, !!c, true);

const { api, DB } = require('../sim/sim_srv.js');
global.Logger = { log: () => {} };
(0, eval)(fs.readFileSync(path.join(v2, 'svc_solo_lectura.gs'), 'utf8'));

const huella = () => JSON.stringify(DB.CAMAS_ESTADO) + JSON.stringify(DB.EVOLUCIONES || []);
const ingreso = n => api('INGRESAR_PACIENTE', { idCama: String(n), NOMBRE: 'Paciente Prueba ' + n, RUT: '', EDAD: 50, SEXO: 'M',
  DIAGNOSTICO: 'Prueba', FECHA_INGRESO: '2026-07-01', HORA_INGRESO: '10:00', PLAN_FIRMA_KINE: 'DMV' });

eq('apagado: el estado lo dice', rceSoloLectura(), false);
const r0 = ingreso(1);
si('apagado: se puede ingresar', r0.ok);

soloLecturaEncender();
eq('encendido', rceSoloLectura(), true);
const antes = huella();
const r1 = ingreso(2);
eq('encendido: ingresar se frena', r1.ok, false);
eq('…con el código SOLO_LECTURA', r1.codigo, 'SOLO_LECTURA');
si('…y un mensaje que se entiende', /solo lectura/.test(r1.error || ''));
['GUARDAR_EVOLUCION', 'DAR_ALTA', 'LIMPIAR_CAMA', 'ANULAR_EVENTO', 'EVAL_REGISTRAR', 'GENERAR_REM', 'COORD_CORREGIR', 'GSA_IMPORTAR', 'SET_ASIGNACION_TURNO']
  .forEach(a => eq('encendido: ' + a + ' se frena', (api(a, { idCama: '1' }) || {}).codigo, 'SOLO_LECTURA'));
eq('encendido: la planilla no cambió', huella() === antes, true);
const lect = api('GET_TODAS_CAMAS', {});
si('encendido: GET_TODAS_CAMAS sigue leyendo', lect.ok && (lect.data || []).some(c => String(c.ID_CAMA) === '1'));
si('encendido: la sesión de coordinación no se frena', (api('COORD_ESTADO', {}) || {}).codigo !== 'SOLO_LECTURA');

soloLecturaApagar();
eq('apagado otra vez', rceSoloLectura(), false);
si('apagado: vuelve a escribir', ingreso(2).ok);

/* ── El celular, Pulse y los gases (lectura del código) ── */
const mov = fs.readFileSync(path.join(v2, 'svc_movil.gs'), 'utf8');
const bloque = (mov.match(/if \(typeof rceSoloLectura === "function"[\s\S]{0,200}?\}/) || [''])[0];
si('celular: lo que escribe recibe OCUPADO_REINTENTAR', /OCUPADO_REINTENTAR/.test(bloque) && /_soloLecturaPermiteMovil/.test(bloque));
si('celular: nunca SOLO_LECTURA (la app lo bloquearía para siempre)', !/SOLO_LECTURA"/.test(bloque));
si('celular: el freno va antes del switch de acciones', mov.indexOf(bloque) < mov.indexOf('switch (cuerpo.accion)'));
eq('celular: sincronizar no es lectura', _soloLecturaPermiteMovil('sincronizar'), false);
eq('celular: ingresoRce no es lectura', _soloLecturaPermiteMovil('ingresoRce'), false);
eq('celular: login sí pasa (para mirar)', _soloLecturaPermiteMovil('login'), true);
const web = fs.readFileSync(path.join(v2, 'webapp.gs'), 'utf8');
si('Pulse: la puerta se frena', /rceSoloLectura\(\)\)[\s\S]{0,200}OCUPADO_REINTENTAR[\s\S]{0,200}return pulsePuerta/.test(web));
const gsa = fs.readFileSync(path.join(v2, 'svc_gsa.gs'), 'utf8');
si('gases: el disparador de las 06:30 no corre', /function gsaImportarDesdeTrigger\(\) \{\s*\/\/[^\n]*\n\s*if \(typeof rceSoloLectura === 'function' && rceSoloLectura\(\)\) return/.test(gsa));
const app = fs.existsSync('/home/user/RCE-ALMA/src/datos/sync.ts') ? fs.readFileSync('/home/user/RCE-ALMA/src/datos/sync.ts', 'utf8') : '';
if (app) si('app: OCUPADO_REINTENTAR no está entre los que bloquean', !/r\.error === "OCUPADO_REINTENTAR"/.test(app));

if (fails.length) { console.log('\n❌ ' + fails.length + ' fallo(s)'); process.exit(1); }
console.log('\n✅ Solo lectura: frena todo lo que escribe y nada más');
