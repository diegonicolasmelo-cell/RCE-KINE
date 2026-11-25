// ctaf_campos.js — El alto flujo por TQT (CTAF) usa los mismos campos que la CNAF (v7.14).
// En ago-2026 el modo pasó de «OAF/CTAF» a «CTAF», pero el formulario, el texto, el ROX y la
// entrega siguieron buscando el nombre viejo: el CTAF mostraba solo FR, SpO₂ y UMA (Diego,
// 23-nov-2026). Toda lista que nombre «OAF/CTAF» tiene que nombrar también «CTAF».
// Uso: node build/checks/ctaf_campos.js
const fs = require('fs'), path = require('path');
const v2 = path.join(__dirname, '..', '..', 'v2');
const fails = [];
fs.readdirSync(v2).filter(f => /\.(gs|html)$/.test(f)).forEach(f => {
  fs.readFileSync(path.join(v2, f), 'utf8').split('\n').forEach((l, i) => {
    if (/^\s*(\/\/|\*|\(v\d)/.test(l) || /«OAF\/CTAF»/.test(l)) return;
    if (/OAF\\?\/CTAF/.test(l) && !/['"|(]CTAF['")|]/.test(l.replace(/OAF\\?\/CTAF/g, ''))) fails.push(f + ':' + (i + 1) + '  ' + l.trim().slice(0, 110));
  });
});
if (fails.length) { console.log('❌ Listas con «OAF/CTAF» sin «CTAF»:\n  ' + fails.join('\n  ')); process.exit(1); }
console.log('✅ CTAF: el formulario, el texto, el ROX y la entrega lo tratan como alto flujo');
