// filtros_reservados.js — La tarjeta de filtros (HME, HEPA, Trach Care,
// humidificación) sale del modal de evolución y queda RESERVADA (Diego,
// 18-nov-2026: «sácala completa y déjala reservada; después la agregamos en
// otro lado»). Fija: la tarjeta sigue en el HTML (sus casillas viajan en el
// guardado y el fechado automático las usa) pero escondida siempre, y lo que
// lee las fechas no se tocó.
// Uso: node build/checks/filtros_reservados.js
const fs = require('fs');
const path = require('path');
const idx = fs.readFileSync(path.join(__dirname, '..', '..', 'v2', 'index.html'), 'utf8');
const fails = [];
const si = (l, ok) => { console.log((ok ? '✅ ' : '❌ ') + l); if (!ok) fails.push(l); };
si('la tarjeta fcDisp lleva la clase «reservada»', /<div class="[^"]*\breservada\b[^"]*" id="fcDisp">/.test(idx));
si('«reservada» esconde con !important (gana a la lógica que la muestra con VM)', /\.fcard\.reservada\{display:none!important;?\}/.test(idx));
['fFecHME', 'fFecHEPA', 'fFecSonda', 'cHAct', 'fFecHumid'].forEach(id =>
  si('la casilla ' + id + ' sigue existiendo (el guardado la lee)', idx.includes('id="' + id + '"')));
si('el guardado sigue mandando las fechas', /DISP_HME_FECHA:v\('fFecHME'\)/.test(idx));
if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
console.log('\n✅ filtros_reservados: todo en orden');
