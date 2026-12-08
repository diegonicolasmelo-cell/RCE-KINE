// backend_unico.js — Un solo backend (5-dic-2026, Diego: «migrar el backend de Kaptus al del RCE»).
// El servidor del celular vive en v2/svc_movil.gs (traslado tal cual, generado por build/movil_desde_kaptus.py):
//   1. Ningún nombre de primer nivel choca con el RCE (Apps Script tiene un solo espacio de nombres).
//   2. Sin datos personales del equipo ni RUT escritos en el código (el repo es público).
//   3. La puerta: un POST con la llave del celular va a svc_movil; lo demás sigue a Pulse. Las lecturas ?token= van al celular.
//   4. El enlace con el RCE ya no sale por internet: se entrega a pulseAtender en memoria, con la llave del enlace.
//   5. Hojas y Propiedades con prefijo MOVIL_ (no pisan las del RCE).
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const v2 = path.join(__dirname, '..', '..', 'v2');
let fallos = 0;
const si = (m, c, d) => { console.log((c ? '✅ ' : '❌ ') + m + (d !== undefined ? ': ' + JSON.stringify(d) : '')); if (!c) fallos++; };

// 1 · nombres de primer nivel
const nombres = {};
fs.readdirSync(v2).filter(f => f.endsWith('.gs')).forEach(f => {
  const s = fs.readFileSync(path.join(v2, f), 'utf8');
  for (const m of s.matchAll(/^(?:function|var|const|let)\s+([A-Za-z_$][\w$]*)/gm)) (nombres[m[1]] = nombres[m[1]] || []).push(f);
});
const chocan = Object.entries(nombres).filter(([n, fs2]) => fs2.length > 1 && fs2.some(f => /svc_movil/.test(f)));
si('ningún nombre del servidor del celular choca con el RCE', chocan.length === 0, chocan.slice(0, 5));

// 2 · privacidad
const mov = fs.readFileSync(path.join(v2, 'svc_movil.gs'), 'utf8');
si('sin correos del equipo escritos en el código', !/@(gmail|hotmail|yahoo|outlook)\./i.test(mov));
si('sin RUT con dígito verificador escrito', !/\b\d{1,2}\.\d{3}\.\d{3}-[\dkK]\b/.test(mov));
si('sin cargarDotacion (la dotación se migra desde la hoja)', !/function mov_cargarDotacion/.test(mov));

// 5 · hojas y propiedades
si('las hojas del celular llevan prefijo MOVIL_', /EPISODIOS: "MOVIL_EPISODIOS"/.test(mov) && /USUARIOS: "MOVIL_USUARIOS"/.test(mov));
const props = [...mov.matchAll(/Property\("([A-Z_]+)"/g)].map(m => m[1]);
si('toda Propiedad del celular lleva prefijo MOVIL_ (salvo la llave del enlace del RCE)', props.every(p => p.startsWith('MOVIL_') || p === 'KAPTUS_SERVIDOR_TOKEN'), [...new Set(props)].filter(p => !p.startsWith('MOVIL_')));

// 3 y 4 · en un sandbox
const PROPS = { MOVIL_APP_TOKEN_HASH: crypto.createHash('sha256').update('llave-app').digest('hex'), KAPTUS_SERVIDOR_TOKEN: 'llave-enlace' };
const pedidos = [];
const ctx = {
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => PROPS[k] || null, setProperty: (k, v) => { PROPS[k] = v; } }) },
  Utilities: { DigestAlgorithm: { SHA_256: 'sha256' }, computeDigest: (a, t) => [...crypto.createHash('sha256').update(String(t)).digest()].map(b => (b > 127 ? b - 256 : b)), getUuid: () => 'u' },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ texto: t, setMimeType() { return this; } }) },
  UrlFetchApp: { fetch: () => { throw new Error('no debe salir por internet'); } },
  LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
  Logger: { log() {} }, console,
  pulseAtender: c => { pedidos.push(c); return { ok: true, eco: c && c.accion }; },
  pulsePuerta: () => ({ texto: '"PULSE"' }),
  kaptusEnlaceActivo: () => true,
};
vm.createContext(ctx);
vm.runInContext(mov, ctx);
vm.runInContext(fs.readFileSync(path.join(v2, 'webapp.gs'), 'utf8'), ctx);
const enl = vm.runInContext('mov_enlaceRce_()', ctx);
si('el enlace con el RCE es interno, con la llave del enlace', enl && enl.url === 'LOCAL' && enl.token === 'llave-enlace', enl);
const r = JSON.parse(vm.runInContext("mov_UrlFetchLocal.fetch('LOCAL', { payload: JSON.stringify({ accion: 'inventarioEquipos', token: 'llave-enlace' }) }).getContentText()", ctx));
si('lo que antes salía por internet llega a pulseAtender en memoria', r.ok === true && r.eco === 'inventarioEquipos' && pedidos.length === 1);
si('un POST con la llave del celular es del celular', vm.runInContext("movilEsDelCelular({ accion: 'sincronizar', token: 'llave-app' })", ctx) === true);
si('un POST de Pulse o del enlace no lo es', vm.runInContext("movilEsDelCelular({ accion: 'misCamas', token: 'llave-enlace' }) || movilEsDelCelular({ accion: 'login', usuario: 'x' }) || movilEsDelCelular(null)", ctx) === false);
const post = b => vm.runInContext('doPost(' + JSON.stringify({ postData: { contents: JSON.stringify(b) } }) + ')', ctx).texto;
si('doPost: la llave equivocada no entra al celular (va a Pulse)', post({ accion: 'sincronizar', token: 'otra' }) === '"PULSE"');
si('doPost: con la llave del celular responde el servidor del celular', /"ok"/.test(post({ accion: 'nada', token: 'llave-app' })) && post({ accion: 'nada', token: 'llave-app' }) !== '"PULSE"');
const web = fs.readFileSync(path.join(v2, 'webapp.gs'), 'utf8');
si('doGet: las lecturas con ?token= o ?recurso= van al celular; sin ellas, la app del RCE', /if \(\(_p\.token \|\| _p\.recurso\) && typeof movilGet === 'function'\) return movilGet\(_p\)/.test(web) && /createHtmlOutputFromFile\('index'\)/.test(web));
// migración
const mig = fs.readFileSync(path.join(v2, 'svc_movil_migracion.gs'), 'utf8');
si('la migración tiene simulacro y trae solo los vigentes', /function movilMigrarSIMULACRO/.test(mig) && /_movilVigentes/.test(mig));
si('…y pone las llaves ANTES de crear las hojas (si no, las contraseñas dejan de servir)', mig.indexOf("props.setProperty('MOVIL_' + k") < mig.indexOf('mov_inicializarLibro();'));
si('…y no deja un ID de planilla escrito en el código', /var MOVIL_ID_PLANILLA_KAPTUS = '';/.test(mig));
si('modo simple: sin llaves de Kaptus, las contraseñas quedan en blanco (la app pide crear una) y hay llave nueva', /conPimienta \? f : f\.map/.test(mig) && /function movilNuevaLlaveApp/.test(mig) && /if \(llavesH\) origen\.deleteSheet/.test(mig));

si('completar desde Kaptus: con simulacro, solo lo que falta (por identificador) y sin repetir', /function movilCompletarSIMULACRO/.test(mig) && /!ya\[String\(f\[0\]\)\]/.test(mig));
si('completar: lo traído entra con fecha de hoy (si no, los celulares no lo bajan) y a la estadía unida', /g\[2\] = ahora/.test(mig) && /movilMapaReasignados_\(\)/.test(mig));
console.log(fallos ? '\n❌ ' + fallos + ' FALLOS' : '\n✅ un solo backend: en orden');
process.exit(fallos ? 1 : 0);
