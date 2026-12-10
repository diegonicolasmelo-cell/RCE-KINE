// intubacion_ingreso_motivo.js — tres pedidos de Diego del 10-dic-2026.
//   1 · La intubación del celular (código INTUBACION) prellena el bloque «Intubación» del formulario; antes
//       llegaba como REINTUBACION y prellenaba una reintubación que no fue.
//   2 · Registro Diario: el paciente que ingresó en ese turno lleva la etiqueta verde «+ Ingreso» (el egreso
//       es la fila roja «✕ Egreso»). Un ingreso de madrugada es de la noche del día anterior.
//   3 · Anular un evento exige motivo (lista tipificada, igual a la del celular).
// Uso: node build/checks/intubacion_ingreso_motivo.js
const fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(raiz, 'v2', 'index.html'), 'utf8');
const fails = [];
const si = (l, c) => { console.log((c ? '✅ ' : '❌ ') + l); if (!c) fails.push(l); };

// 1 · prellenado de la intubación
const ini = html.indexOf('function _kaptusEventosAlFormulario(');
const cuerpo = html.slice(ini, html.indexOf('\n}\n', ini));
si('el formulario busca el código INTUBACION del celular', /ult\(\['INTUBACION'\]\)/.test(cuerpo) && /\$\('cIntubO'\)/.test(cuerpo));
si('la reintubación sigue leyendo solo REINTUBACION', /reint=ult\(\['REINTUBACION'\]\)/.test(cuerpo));
si('el formulario tiene el bloque de intubación', /id="cIntubO"/.test(html) && /id="fIntubHora"/.test(html));

// 2 · etiqueta de ingreso
const fi = html.indexOf('function _regIngresoEnFecha(');
const fuente = html.slice(fi, html.indexOf('\n}\n', fi) + 2);
const tl = html.slice(html.indexOf('function _turnoLogico('), html.indexOf('\n}\n', html.indexOf('function _turnoLogico(')) + 2);
const f = new Function('_horasTurno', 'pad', tl + fuente + '\nreturn _regIngresoEnFecha;')(() => ({ dia: 8, noche: 20 }), n => String(n).padStart(2, '0'));
const cama = (o) => Object.assign({ OCUPADA: true, PATIENT_ID: 'p1' }, o);
si('ingreso de día en la fecha: sí', f(cama({ TS_INGRESO: '2026-12-10 11:30', FECHA_INGRESO: '2026-12-10' }), null, null, '2026-12-10', true));
si('ingreso a las 03:00 del 11: es de la noche del 10', f(cama({ TS_INGRESO: '2026-12-11 03:00', FECHA_INGRESO: '2026-12-11' }), null, null, '2026-12-10', true));
si('...y no del 11', !f(cama({ TS_INGRESO: '2026-12-11 03:00', FECHA_INGRESO: '2026-12-11' }), null, null, '2026-12-11', true));
si('ingresó otro día: no', !f(cama({ TS_INGRESO: '2026-12-08 11:00', FECHA_INGRESO: '2026-12-08' }), null, null, '2026-12-10', true));
si('evolución marcada como ingreso: sí', f(cama({ FECHA_INGRESO: '2026-12-01' }), { ES_INGRESO: 'TRUE' }, null, '2026-12-10', true));
si('la evolución del día es de OTRO paciente: no', !f(cama({ TS_INGRESO: '2026-12-10 11:30' }), { PATIENT_ID: 'otro' }, null, '2026-12-10', true));
si('cama libre: no', !f(cama({ TS_INGRESO: '2026-12-10 11:30' }), null, null, '2026-12-10', false));
si('la etiqueta es verde y dice «+ Ingreso»', /\.ing-tag\{[^}]*#dcfce7[^}]*#166534/.test(html) && /class="ing-tag"[^>]*>\+ Ingreso</.test(html));

// 3 · motivo al anular
const { api } = require('../sim/sim_srv.js');
const r = api('ANULAR_EVENTO', { idCama: '1', turnoKey: '2026-12-10-Dia', tipo: 'intub' }, null);
si('ANULAR_EVENTO sin motivo se rechaza', !r.ok && /motivo/.test(r.error || ''));
si('el formulario manda el motivo', /gs\('ANULAR_EVENTO',\{idCama:id,turnoKey:tkey,tipo:tipo,motivo:motivo\}/.test(html));
si('la lista del PC es la del celular', /const ED_MOTIVOS=\['Error de digitación','Paciente equivocado','Duplicado','No ocurrió \(anotado por adelantado\)'\]/.test(html));

if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
console.log('\n✅ Intubación, ingreso en verde y motivo al anular');
