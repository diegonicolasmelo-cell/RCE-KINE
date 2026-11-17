// funciones_cerradas.js — Guardia del cierre de funciones sueltas (paso 0b del
// PRD de acceso, nov-2026).
//
// Por qué existe. `google.script.run.<nombre>()` llama a CUALQUIER función
// global que no termine en «_». Con la app abierta a cualquiera, eso dejaba
// funciones como `obtenerTodasLasCamas` o `resetearBaseDeDatosCONFIRMAR` a un
// clic de la consola del navegador. `_protegerFunciones_` (infra_auth.gs) las
// envuelve: solo entran por la puerta (`api`, `doGet`, disparadores) o el
// dueño desde el editor.
//
// Fija: (1) cada .gs termina llamando al cierre (si un archivo nuevo lo olvida,
// sus funciones quedan sueltas); (2) todo disparador que la app instala está en
// la lista de puertas; (3) el manifiesto trae el permiso para saber quién
// ejecuta; (4) en un Apps Script simulado, una llamada directa se rechaza y la
// puerta y el dueño pasan; (5) en el simulador de pruebas no hace nada.
// Uso: node build/checks/funciones_cerradas.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const v2 = path.join(__dirname, '..', '..', 'v2');
const fails = [];
const si = (l, ok) => { console.log((ok ? '✅ ' : '❌ ') + l); if (!ok) fails.push(l); };

// 1 · todos los .gs terminan con la llamada
const gs = fs.readdirSync(v2).filter(f => f.endsWith('.gs'));
const sinCierre = gs.filter(f => {
  const lineas = fs.readFileSync(path.join(v2, f), 'utf8').trim().split('\n');
  return !/^if \(typeof _protegerFunciones_ === 'function'\) _protegerFunciones_\(\);$/.test(lineas[lineas.length - 1].trim());
});
si('los ' + gs.length + ' .gs terminan llamando al cierre' + (sinCierre.length ? ' — faltan: ' + sinCierre.join(', ') : ''), sinCierre.length === 0);

// 2 · los disparadores que instala la app son puertas
const auth = fs.readFileSync(path.join(v2, 'infra_auth.gs'), 'utf8');
const libres = (auth.match(/_RCE_ENTRADA_LIBRE_ = \{([\s\S]*?)\}/) || [])[1] || '';
const todo = gs.map(f => fs.readFileSync(path.join(v2, f), 'utf8')).join('\n');
const disparadores = [...todo.matchAll(/newTrigger\('([^']+)'\)/g)].map(m => m[1]);
si('hay disparadores que revisar (' + disparadores.join(', ') + ')', disparadores.length >= 2);
disparadores.forEach(d => si('el disparador «' + d + '» está en la lista de puertas', new RegExp('\\b' + d + '\\s*:').test(libres)));
['api', 'doGet'].forEach(p => si('la puerta «' + p + '» existe como función', new RegExp('^function ' + p + '\\s*\\(', 'm').test(todo)));

// 3 · el manifiesto
const man = JSON.parse(fs.readFileSync(path.join(v2, 'appsscript.json'), 'utf8'));
si('el manifiesto pide userinfo.email (sin él, el dueño no se reconoce y el editor queda bloqueado)',
  (man.oauthScopes || []).includes('https://www.googleapis.com/auth/userinfo.email'));

// 4 · comportamiento en un Apps Script simulado
function cargar(conScriptApp, activo, efectivo) {
  const ctx = {
    console,
    Session: { getActiveUser: () => ({ getEmail: () => activo }), getEffectiveUser: () => ({ getEmail: () => efectivo }) },
  };
  if (conScriptApp) ctx.ScriptApp = { getScriptId: () => 'x' };
  vm.createContext(ctx);
  vm.runInContext(auth, ctx);
  vm.runInContext(`
    function api(a) { return 'api:' + leerTodo(); }
    function leerTodo() { return 'datos'; }
    function backupDiario() { return 'respaldo'; }
    function ayudante_() { return 'interno'; }
    _protegerFunciones_();`, ctx);
  return ctx;
}
const intenta = (ctx, cod) => { try { return vm.runInContext(cod, ctx); } catch (e) { return 'ERROR:' + e.message; } };

let c = cargar(true, '', 'dueno@x');
si('visitante anónimo: llamada directa a leerTodo() se rechaza', /^ERROR:Acceso denegado/.test(intenta(c, 'leerTodo()')));
c = cargar(true, '', 'dueno@x');
si('visitante anónimo: api() entra y llama a leerTodo() por dentro', intenta(c, 'api()') === 'api:datos');
c = cargar(true, '', 'dueno@x');
si('disparador sin usuario: backupDiario() entra', intenta(c, 'backupDiario()') === 'respaldo');
c = cargar(true, '', 'dueno@x');
si('las funciones con «_» final no se envuelven', intenta(c, 'ayudante_.__rceProtegida') === undefined && intenta(c, 'ayudante_()') === 'interno');
c = cargar(true, 'otro@x', 'dueno@x');
si('otra cuenta Google: leerTodo() se rechaza', /^ERROR:Acceso denegado/.test(intenta(c, 'leerTodo()')));
c = cargar(true, 'dueno@x', 'dueno@x');
si('el dueño desde el editor: leerTodo() entra', intenta(c, 'leerTodo()') === 'datos');
c = cargar(true, '', 'dueno@x');
const w1 = intenta(c, 'leerTodo');
intenta(c, '_protegerFunciones_()');
si('correr el cierre dos veces no envuelve dos veces', intenta(c, 'leerTodo') === w1 && /^ERROR/.test(intenta(c, 'leerTodo()')) && intenta(c, 'api()') === 'api:datos');
c = cargar(false, '', 'dueno@x');
si('sin ScriptApp (simulador de pruebas) no se cierra nada', intenta(c, 'leerTodo()') === 'datos');

// interruptor
const ctxOff = { console, ScriptApp: { getScriptId: () => 'x' }, Session: { getActiveUser: () => ({ getEmail: () => '' }), getEffectiveUser: () => ({ getEmail: () => 'd' }) } };
vm.createContext(ctxOff);
vm.runInContext(auth.replace('var RCE_CERRAR_FUNCIONES = true;', 'var RCE_CERRAR_FUNCIONES = false;'), ctxOff);
vm.runInContext('function leerTodo(){return "datos";} _protegerFunciones_();', ctxOff);
si('con el interruptor en false no se cierra nada', intenta(ctxOff, 'leerTodo()') === 'datos');

if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
console.log('\n✅ funciones_cerradas: todo en orden');
