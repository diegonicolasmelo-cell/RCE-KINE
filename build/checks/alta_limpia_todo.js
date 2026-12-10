// alta_limpia_todo.js — Al dar de alta, la cama queda SIN nada del paciente que se fue (10-dic-2026).
// Diego: «la cama 1 libre tiene datos de PIM». Desde septiembre se agregaron columnas del episodio a
// CAMAS_ESTADO (PIM, AET, UPOT, días de vía aérea previos…) y nadie las sumó a la limpieza del alta: el
// paciente siguiente las heredaba. Esta guardia exige que TODA columna de CAMAS_ESTADO se vacíe en el alta
// (o esté en la lista corta de excepciones con su razón) y que el ingreso barra los mismos restos.
// Uso: node build/checks/alta_limpia_todo.js
const fs = require('fs'), path = require('path');
let fallos = 0;
const si = (m, c, d) => { console.log((c ? '✅ ' : '❌ ') + m + (d !== undefined ? ': ' + JSON.stringify(d) : '')); if (!c) fallos++; };
const raiz = path.join(__dirname, '..', '..', 'v2');
const esq = fs.readFileSync(path.join(raiz, 'esquema.gs'), 'utf8');
const ini = esq.indexOf('CAMAS_ESTADO: { headerRows');
const fin = esq.indexOf(']},', ini);
const cols = [...esq.slice(ini, fin).matchAll(/\['([A-Z0-9_]+)',\s*'/g)].map((m) => m[1]);
si('CAMAS_ESTADO tiene sus columnas leídas', cols.length > 80, cols.length);
const EXCEPCIONES = {
  ID_CAMA: 'es la cama, no el paciente',
};
const cam = fs.readFileSync(path.join(raiz, 'svc_camas.gs'), 'utf8');
const lim = cam.slice(cam.indexOf('var _CAMA_RESTOS_EPISODIO'), cam.indexOf('function limpiarRestosCamasLibres'));
const quedan = cols.filter((c) => !EXCEPCIONES[c] && !new RegExp('\\b' + c + '\\s*:').test(lim));
si('el alta vacía todas las columnas del paciente', quedan.length === 0, quedan);
si('el alta suma los restos del episodio', /Object\.keys\(_CAMA_RESTOS_EPISODIO\)\.forEach[\s\S]{0,120}vacio\[k\]/.test(lim));
const ing = cam.slice(cam.indexOf('function ingresarPaciente'), cam.indexOf('_agregarHitoInterno({', cam.indexOf('function ingresarPaciente')));
si('el ingreso barre los restos antes de escribir', /Object\.assign\(\{\}, _CAMA_RESTOS_EPISODIO,/.test(ing));
// Simulación: una cama sucia que se da de alta queda sin ninguno de los restos.
const vm = require('vm');
const escrito = {};
const ctx = { repoActualizar: (h, k, id, o) => Object.assign(escrito, o) };
vm.createContext(ctx);
vm.runInContext(lim, ctx);
ctx._limpiarCamaInterno('1');
const sucios = Object.keys(ctx._CAMA_RESTOS_EPISODIO).filter((k) => !(k in escrito));
si('simulado: una cama dada de alta queda sin PIM, AET, UPOT ni días previos', sucios.length === 0 && escrito.ULT_PIM === '' && escrito.AET_ACTIVA === false && escrito.VA_PREV_DIAS === '', sucios);
process.exit(fallos ? 1 : 0);
