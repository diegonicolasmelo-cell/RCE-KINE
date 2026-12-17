// bitacora_sin_huecos.js — Guardia de AUDIT_LOG sin filas en blanco (13-dic-2026).
//
// 🪤 Por qué existe: Manuel encontró 5.748 filas en blanco en AUDIT_LOG, en tramos
// de 18 y 19. `auditar` escribe DESPUÉS de que el servicio soltó `conLock`, así que
// dos ejecuciones pueden escribir a la vez. Con repoInsertar las dos leen la misma
// última fila y la misma cantidad de filas de la hoja; si las dos la agrandan, la
// segunda inserta sus 20 filas vacías en el MEDIO (después de una fila que ya no es
// la última) y deja un hueco de 19. Esta guardia reproduce ese choque con una hoja
// simulada y comprueba que `auditar` ya no lo produce: usa repoAgregarAlFinal
// (appendRow, que Sheets hace de una vez).
//
// Uso: node build/checks/bitacora_sin_huecos.js
const fs = require('fs');
const path = require('path');
const v2 = path.join(__dirname, '..', '..', 'v2');
const fails = [];
const si = (l, cond, detalle) => {
  console.log((cond ? '✅' : '❌') + ' ' + l + (cond || !detalle ? '' : ' — ' + detalle));
  if (!cond) fails.push(l);
};

/** Hoja simulada con filas físicas: insertRowsAfter mete filas vacías donde se le dice. */
function hojaSimulada(filasConDatos, filasFisicas) {
  const h = {
    filas: [['ID', 'TIMESTAMP']].concat(Array.from({ length: filasConDatos - 1 }, (_, i) => ['AUD_' + i, 't'])),
    fisicas: filasFisicas,
    vieja: null, // lo que «ve» otra ejecución que leyó antes del cambio
    getLastRow() {
      if (h.vieja) return h.vieja.ultima;
      let u = h.filas.length;
      while (u > 0 && (!h.filas[u - 1] || h.filas[u - 1].every(c => c === '' || c == null))) u--;
      return u;
    },
    getMaxRows() { return h.vieja ? h.vieja.max : h.fisicas; },
    insertRowsAfter(despues, n) {
      while (h.filas.length < despues) h.filas.push([]);
      h.filas.splice(despues, 0, ...Array.from({ length: n }, () => []));
      h.fisicas += n;
    },
    getRange(fila, col, nf) {
      return { setValues(vals) { for (let i = 0; i < nf; i++) { while (h.filas.length < fila + i) h.filas.push([]); h.filas[fila - 1 + i] = vals[i].slice(); } } };
    },
    appendRow(v) {
      const u = (h.vieja = null, h.getLastRow());
      if (u + 1 > h.fisicas) h.fisicas = u + 1;
      h.filas.splice(u, 0, v.slice());
    },
  };
  return h;
}
const huecos = h => {
  const u = h.getLastRow();
  let n = 0;
  for (let i = 1; i < u; i++) if (!h.filas[i] || h.filas[i].every(c => c === '' || c == null)) n++;
  return n;
};

// El código real de repo.gs (las tres funciones) y de infra_log.gs, sobre la hoja simulada.
const repo = fs.readFileSync(path.join(v2, 'repo.gs'), 'utf8');
const trozo = nombre => {
  const i = repo.indexOf('function ' + nombre + '(');
  if (i === -1) throw new Error('No está ' + nombre + ' en repo.gs');
  let j = repo.indexOf('\n}\n', i);
  return repo.slice(i, j + 2);
};
let HOJA = null;
global.FILA_DATOS = { AUDIT_LOG: 2 };
global.TOTAL_COLS = { AUDIT_LOG: 2 };
global._hoja = () => HOJA;
global._colsExigirCompleto = () => {};
global.esquemaObjetoAFila = (hoja, o) => [o.ID, o.TIMESTAMP];
global.ahoraTS = () => '2026-12-13 10:00:00';
eval(['_repoAsegurarFilas', 'repoInsertar', 'repoAgregarAlFinal'].map(trozo).join('\n'));
eval(fs.readFileSync(path.join(v2, 'infra_log.gs'), 'utf8'));
global.repoInsertar = repoInsertar; global.repoAgregarAlFinal = repoAgregarAlFinal;

/* 1 · El choque de antes, con repoInsertar: la hoja está llena hasta su última fila física. */
HOJA = hojaSimulada(100, 100);
const antes = { ultima: HOJA.getLastRow(), max: HOJA.getMaxRows() };
repoInsertar('AUDIT_LOG', { ID: 'A', TIMESTAMP: 't' });             // ejecución A: agranda y escribe
HOJA.vieja = antes;                                                   // ejecución B leyó antes que A
repoInsertar('AUDIT_LOG', { ID: 'B', TIMESTAMP: 't' });
HOJA.vieja = null;
si('el choque de antes se reproduce: deja 19 filas en blanco en el medio', huecos(HOJA) === 19, 'huecos: ' + huecos(HOJA));

/* 1b · El mismo choque cuando sobran filas físicas (19 de cada 20 veces): no deja blancos, pero B pisa a A. */
HOJA = hojaSimulada(100, 120);
repoInsertar('AUDIT_LOG', { ID: 'A', TIMESTAMP: 't' });
HOJA.vieja = { ultima: 100, max: 120 };
repoInsertar('AUDIT_LOG', { ID: 'B', TIMESTAMP: 't' });
HOJA.vieja = null;
si('el choque de antes, sin agrandar la hoja: la segunda línea pisa a la primera',
  huecos(HOJA) === 0 && HOJA.getLastRow() === 101 && HOJA.filas[100][0] === 'B', 'última fila: ' + HOJA.getLastRow());
HOJA = hojaSimulada(100, 120);
auditar({ accion: 'A' });
HOJA.vieja = { ultima: 100, max: 120 };
auditar({ accion: 'B' });
si('auditar con appendRow, sin agrandar la hoja: quedan las dos', HOJA.getLastRow() === 102, 'última fila: ' + HOJA.getLastRow());

/* 2 · auditar ahora: las dos escrituras quedan seguidas, sin huecos. */
HOJA = hojaSimulada(100, 100);
auditar({ accion: 'A' });
HOJA.vieja = { ultima: 100, max: 100 };
auditar({ accion: 'B' });
si('auditar con appendRow: ninguna fila en blanco', huecos(HOJA) === 0, 'huecos: ' + huecos(HOJA));
si('auditar con appendRow: las dos filas quedan (ninguna pisada)', HOJA.getLastRow() === 102, 'última fila: ' + HOJA.getLastRow());

/* 3 · Sin appendRow (bancos de prueba) se cae a repoInsertar y sigue escribiendo. */
HOJA = hojaSimulada(5, 50);
delete HOJA.appendRow;
auditar({ accion: 'C' });
si('sin appendRow, auditar sigue escribiendo con repoInsertar', HOJA.getLastRow() === 6, 'última fila: ' + HOJA.getLastRow());

console.log(fails.length ? '\n❌ ' + fails.length + ' FALLOS' : '\n✅ TODO OK');
process.exit(fails.length ? 1 : 0);
