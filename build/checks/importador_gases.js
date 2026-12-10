// importador_gases.js — El Apps Script chico de gases para Django (herramientas/importador_gases_django.gs;
// encargo de Manuel §3.1, 10-dic-2026). Se prueba con un Drive y un Django de mentira.
//
// LO QUE FIJA: apagado no hace nada; manda {llave, informes} con la entrada primero y «sin emparejar» después (≤ 40);
// un PDF que Drive no convierte va como «error»; mueve cada PDF a donde dice Django y deja quieto el que ya está
// ahí; si Django rechaza, no mueve nada; el registro no lleva nombres de archivo ni texto; la llave y la dirección
// no están escritas en el código.
// Uso: node build/checks/importador_gases.js
const fs = require('fs');
const path = require('path');
const fails = [];
const eq = (l, g, w) => { const okk = String(g) === String(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g) + (okk ? '' : ' (esperado ' + JSON.stringify(w) + ')')); if (!okk) fails.push(l); };
const si = (l, c) => eq(l, !!c, true);
const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'herramientas', 'importador_gases_django.gs'), 'utf8');

function montar(respuestaDjango) {
  const PROPS = { GASES_URL: 'https://django.prueba/salud/rce/gases', GASES_LLAVE: 'llave-de-prueba', GSA_CARPETA_ID: 'entrada', GASES_ACTIVO: '1' };
  const carpetas = {};
  const carpeta = (id) => carpetas[id] = carpetas[id] || { id, files: [], subs: {},
    getId: () => id, getFoldersByName: n => { const sid = id + '/' + n; const has = !!carpetas[sid]; return { hasNext: () => true, next: () => carpeta(sid), _ya: has }; },
    createFolder: n => carpeta(id + '/' + n),
    getFilesByType: () => { const l = carpetas[id].files.slice(); let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; } };
  const archivo = (nombre, en, malo) => { const f = { nombre, malo, padre: en,
    getId: () => 'id-' + nombre, getName: () => nombre,
    getParents: () => ({ hasNext: () => true, next: () => carpeta(f.padre) }),
    moveTo: dest => { carpetas[f.padre].files = carpetas[f.padre].files.filter(x => x !== f); f.padre = dest.getId(); dest.files.push(f); MOV.push(nombre + '→' + dest.getId()); } };
    carpeta(en).files.push(f); return f; };
  const ENVIOS = [], MOV = [], LOG = [];
  const g = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => PROPS[k] || null }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    ScriptApp: { getOAuthToken: () => 'tok' },
    MimeType: { PDF: 'pdf' },
    Logger: { log: x => LOG.push(String(x)) },
    DriveApp: { getFolderById: id => carpeta(id), getFileById: () => ({ setTrashed: () => {} }) },
    UrlFetchApp: { fetch: (url, o) => {
      if (/\/copy$/.test(url)) { const nombre = JSON.parse(o.payload).name.replace('tmp_gsa_', '');
        const malo = /malo/.test(nombre); return { getResponseCode: () => malo ? 500 : 200, getContentText: () => JSON.stringify({ id: 'doc-' + nombre }) }; }
      if (/export/.test(url)) return { getResponseCode: () => 200, getContentText: () => 'Texto del informe con RUT 11.111.111-1 y PaO2 80' };
      ENVIOS.push({ url, cuerpo: JSON.parse(o.payload) });
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify(respuestaDjango(JSON.parse(o.payload))) };
    } },
  };
  const nombres = Object.keys(g);
  const api = new Function(...nombres, SRC + '\n;return { gasesImportarDesdeDisparador, gasesProbarLlave, gasesImportarAhora };')(...nombres.map(n => g[n]));
  return { api, PROPS, ENVIOS, MOV, LOG, archivo, carpetas };
}

// 1 · Corrida normal
const okDjango = c => ({ ok: true, data: { importados: [{}], sinEmparejar: [{}], repetidos: 0, errores: ['x'], reintentados: 0,
  archivos: c.informes.map(i => ({ archivoId: i.archivoId, destino: /gsa1/.test(i.archivo) ? 'copiados' : /gsa2|viejo/.test(i.archivo) ? 'sin emparejar' : '' })) } });
const A = montar(okDjango);
A.archivo('gsa1.pdf', 'entrada'); A.archivo('gsa2.pdf', 'entrada'); A.archivo('malo.pdf', 'entrada');
A.archivo('viejo.pdf', 'entrada/sin emparejar');
const r = A.api.gasesImportarDesdeDisparador();
si('corre y responde ok', r.ok);
eq('un solo envío a Django', A.ENVIOS.length, 1);
const inf = A.ENVIOS[0].cuerpo.informes;
eq('va la llave de Propiedades', A.ENVIOS[0].cuerpo.llave, 'llave-de-prueba');
eq('orden: la entrada y después «sin emparejar»', inf.map(i => i.archivo).join(','), 'gsa1.pdf,gsa2.pdf,malo.pdf,viejo.pdf');
si('el PDF que Drive no convierte va como error, sin texto', inf[2].error && inf[2].texto === undefined);
eq('mueve según Django (el que ya está en «sin emparejar» se queda)', A.MOV.join(' | '), 'gsa1.pdf→entrada/copiados | gsa2.pdf→entrada/sin emparejar');
si('el resumen no lleva nombres ni RUT', !/gsa|11\.111/.test(r.resumen));

// 2 · Apagado
const B = montar(okDjango); B.PROPS.GASES_ACTIVO = ''; B.archivo('gsa1.pdf', 'entrada');
eq('apagado: no manda nada', B.api.gasesImportarDesdeDisparador().error + '/' + B.ENVIOS.length, 'APAGADO/0');

// 3 · Django rechaza: nada se mueve
const C = montar(() => ({ ok: false, error: 'Llave no válida.', codigo: 'NO_AUTORIZADO' })); C.archivo('gsa1.pdf', 'entrada');
const rc = C.api.gasesImportarDesdeDisparador();
eq('rechazo: lo informa', rc.error, 'Llave no válida.');
eq('rechazo: ningún PDF se mueve', C.MOV.length, 0);

// 4 · Probar la llave sin informes
const D = montar(() => ({ ok: false, error: 'Faltan los informes.', codigo: 'VALIDACION' }));
D.api.gasesProbarLlave();
si('probar la llave manda la lista vacía', D.ENVIOS[0] && Array.isArray(D.ENVIOS[0].cuerpo.informes) && D.ENVIOS[0].cuerpo.informes.length === 0);
si('…y lo da por bueno', /sirven/.test(D.LOG.join(' ')));

// 5 · Nada escrito en el código
si('sin llave ni dirección escritas', !/https:\/\/[a-z0-9.-]+\.(cl|com)\//i.test(SRC.replace(/googleapis\.com/g, '')) && !/GASES_LLAVE\s*=\s*['"]/.test(SRC));
si('no toca la planilla', !/SpreadsheetApp/.test(SRC));

if (fails.length) { console.log('\n❌ ' + fails.length + ' fallo(s)'); process.exit(1); }
console.log('\n✅ Importador de gases para Django: listo');
