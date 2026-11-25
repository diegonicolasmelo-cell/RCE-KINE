// firmas_globales.js — `fillFirmaSelect` vive DENTRO del módulo Turnos (no es global).
// Llamarlo directo desde fuera falla en silencio (va dentro de try/catch) y el selector de firma
// queda vacío: le pasó a la ventana 📝 de la historia para la entrega (reporte de Diego,
// 23-nov-2026: «me pide que ocupe una firma y no lo puedo seleccionar»). Fuera del módulo se usa
// `Turnos.fillFirmaSelect` o `_llenarFirmas`.
// Uso: node build/checks/firmas_globales.js
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'v2', 'index.html'), 'utf8');
const ini = src.indexOf('window.Turnos = (function');
const fin = src.indexOf('})();', ini);
if (ini < 0 || fin < 0) { console.log('❌ no encontré el módulo Turnos'); process.exit(1); }
const fuera = (src.slice(0, ini) + '\n' + src.slice(fin)).split('\n')
  .map((l, i) => [i + 1, l]).filter(([, l]) => /(^|[^.\w])fillFirmaSelect\(/.test(l) && !/^\s*(\/\/|\*)/.test(l));
if (fuera.length) { console.log('❌ fillFirmaSelect llamado fuera del módulo Turnos:\n  ' + fuera.map(([n, l]) => l.trim().slice(0, 120)).join('\n  ')); process.exit(1); }
console.log('✅ las firmas se llenan siempre por Turnos.fillFirmaSelect o _llenarFirmas');
