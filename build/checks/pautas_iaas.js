// pautas_iaas.js — Pautas de supervisión IAAS (PCIAAS v0.6) desde Kaptus (PRD_PAUTAS_IAAS.md, 7-dic-2026).
// 🔴 El candado vive en el SERVIDOR: la llave de la unidad la tienen todos los celulares, así que para las
// pautas (evaluaciones de personas) se exige además el PASE del login, y solo de Supervisión o Coordinación.
//   1. El login de Supervisión/Coordinación entrega un pase; el de kinesiología no.
//   2. Sin pase, con pase inventado o con el rol quitado: se rechaza.
//   3. «Cumple» lo calcula el servidor (todos los que aplican en Sí; N/A no cuenta), no el celular.
//   4. Respuestas incompletas, N/A donde el papel no lo tiene o pauta desconocida: se rechaza.
//   5. Reintento con el mismo id no duplica. El RUT no se guarda; la «RUT o CP» sale solo al listar.
//   6. Anular: quien la aplicó (24 h) o Coordinación; nunca otra persona.
//   7. El catálogo del servidor tiene las 21 pautas con los mismos requisitos que el papel.
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const v2 = path.join(__dirname, '..', '..', 'v2');
let fallos = 0;
const si = (m, c, d) => { console.log((c ? '✅ ' : '❌ ') + m + (d !== undefined ? ': ' + JSON.stringify(d) : '')); if (!c) fallos++; };

// ── Planilla falsa ──
const HOJAS = {};
function hoja(nombre, filas) {
  const h = {
    filas: filas || [],
    getDataRange() { return { getValues: () => h.filas.map(f => f.slice()) }; },
    getLastRow() { return h.filas.length; },
    appendRow(f) { h.filas.push(f.slice()); },
    setFrozenRows() {},
    getRange(r, c, nr, nc) {
      nr = nr || 1; nc = nc || 1;
      return {
        getValues: () => h.filas.slice(r - 1, r - 1 + nr).map(f => f.slice(c - 1, c - 1 + nc)),
        setValues: v => v.forEach((fila, i) => fila.forEach((x, j) => { h.filas[r - 1 + i][c - 1 + j] = x; })),
        setValue: x => { h.filas[r - 1][c - 1] = x; },
      };
    },
  };
  HOJAS[nombre] = h;
  return h;
}
const SAL = 's';
const PROPS = { MOVIL_APP_TOKEN_HASH: crypto.createHash('sha256').update('llave-app').digest('hex'), MOVIL_PIN_PEPPER: 'p' };
let uuid = 0;
const ctx = {
  PropertiesService: { getScriptProperties: () => ({
    getProperty: k => (k in PROPS ? PROPS[k] : null), setProperty: (k, v) => { PROPS[k] = String(v); },
    deleteProperty: k => { delete PROPS[k]; }, getProperties: () => Object.assign({}, PROPS),
  }) },
  Utilities: {
    DigestAlgorithm: { SHA_256: 'sha256' },
    computeDigest: (a, t) => [...crypto.createHash('sha256').update(String(t)).digest()].map(b => (b > 127 ? b - 256 : b)),
    base64Encode: b => Buffer.from(b.map(x => (x < 0 ? x + 256 : x))).toString('base64'),
    getUuid: () => crypto.randomUUID ? crypto.randomUUID() : 'u-' + (++uuid) + '-' + Math.random(),
    formatDate: (d, tz, f) => (f === 'yyyy-MM' ? d.toISOString().slice(0, 7) : d.toISOString().slice(0, 10)),
  },
  Session: { getScriptTimeZone: () => 'America/Santiago' },
  SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: n => HOJAS[n] || null, insertSheet: n => hoja(n, []) }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ texto: t, setMimeType() { return this; } }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
  Logger: { log() {} }, console,
  // RCE: cama 4 con un episodio; un egresado en el archivo.
  repoBuscarPorId: (h, k, v) => (h === 'CAMAS_ESTADO' && String(v) === '4' ? { ID_CAMA: '4', PATIENT_ID: 'EP-4', RUT: '11111111-1', COD_HOSPITAL: '' } : null),
  repoLeerTodos: (h) => (h === 'CAMAS_ESTADO' ? [{ ID_CAMA: '4', PATIENT_ID: 'EP-4', RUT: '11111111-1', COD_HOSPITAL: 'CP-77' }]
    : h === 'ARCHIVO_PACIENTES' ? [] : h === 'KAPTUS_EVENTOS' ? [] : []),
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(v2, 'svc_movil.gs'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(v2, 'svc_pautas.gs'), 'utf8'), ctx);

const hash = pin => vm.runInContext('mov_hashPin(' + JSON.stringify(pin) + ',' + JSON.stringify(SAL) + ')', ctx);
hoja('MOVIL_USUARIOS', [
  ['correo', 'sal', 'hashPin', 'nombre', 'turno', 'rol', 'museo', 'tester'],
  ['jefatura@supervision.ucia', SAL, hash('JEFA11'), 'Jefatura UCIA', '', 'SUPERVISION', '', ''],
  ['subrogancia@supervision.ucia', SAL, hash('SUBRO2'), 'Subrogancia UCIA', '', 'SUPERVISION', '', ''],
  ['coord@demo.upc', SAL, hash('COORD3'), 'Coordinación Demo', 'T1', 'COORDINACION', '', ''],
  ['kine@demo.upc', SAL, hash('KINE44'), 'Kine Demo', 'T1', 'KINE_CLINICO', '', ''],
]);
hoja('MOVIL_AUDITORIA', [['registradoEn', 'usuario', 'accion', 'detalle']]);
const post = b => JSON.parse(vm.runInContext('mov_rcePost(' + JSON.stringify(JSON.stringify(Object.assign({ token: 'llave-app' }, b))) + ')', ctx));

// 1 · login
const lj = post({ accion: 'login', correo: 'jefatura@supervision.ucia', pin: 'JEFA11' });
const ls = post({ accion: 'login', correo: 'subrogancia@supervision.ucia', pin: 'SUBRO2' });
const lc = post({ accion: 'login', correo: 'coord@demo.upc', pin: 'COORD3' });
const lk = post({ accion: 'login', correo: 'kine@demo.upc', pin: 'KINE44' });
si('Supervisión recibe pase al entrar', lj.ok && typeof lj.pase === 'string' && lj.pase.length >= 40 && !!lj.paseVence);
si('Coordinación recibe pase al entrar', lc.ok && !!lc.pase);
si('Kinesiología NO recibe pase', lk.ok && !lk.pase);
si('el pase no se guarda tal cual en las Propiedades (solo su huella)', !Object.values(PROPS).some(v => String(v).includes(lj.pase)) && !Object.keys(PROPS).some(k => k.includes(lj.pase)));

// 2 · candado
const reg = (extra) => Object.assign({ id: 'pauta-0001', pagina: 26, fecha: '2026-12-07', supervisado: 'M.R.', estamento: 'TENS', cama: 4, respuestas: ['S', 'S', 'S', 'S', 'S', 'S', 'S'] }, extra || {});
si('sin pase: rechazado', post({ accion: 'pautaGuardar', registro: reg() }).error === 'SESION_PAUTAS');
si('con pase inventado: rechazado', post({ accion: 'pautaGuardar', pase: 'x'.repeat(64), registro: reg() }).error === 'SESION_PAUTAS');
si('listar sin pase: rechazado', post({ accion: 'pautaListar', mes: '2026-12' }).error === 'SESION_PAUTAS');
si('sin la llave de la unidad: rechazado antes de todo', JSON.parse(vm.runInContext('mov_rcePost(' + JSON.stringify(JSON.stringify({ token: 'otra', accion: 'pautaListar', pase: lj.pase })) + ')', ctx)).error === 'TOKEN_INVALIDO');

// 3 y 4 · guardar
const g1 = post({ accion: 'pautaGuardar', pase: lj.pase, registro: reg({ cumple: 'NO' }) });
si('guardar con pase de Supervisión', g1.ok === true && g1.cumple === 'SI', g1);
si('reintento con el mismo id no duplica', post({ accion: 'pautaGuardar', pase: lj.pase, registro: reg() }).repetida === true && HOJAS.PAUTAS_APLICADAS.filas.length === 2);
const g2 = post({ accion: 'pautaGuardar', pase: lj.pase, registro: reg({ id: 'pauta-0002', respuestas: ['S', 'N', 'S', 'S', 'S', 'S', 'S'] }) });
si('un requisito en No ⇒ no cumple', g2.ok && g2.cumple === 'NO');
const g3 = post({ accion: 'pautaGuardar', pase: ls.pase, registro: { id: 'pauta-0003', pagina: 10, fecha: '2026-12-07', supervisado: 'C.T.', estamento: 'Enfermería', respuestas: ['S', 'NA', 'S', 'S', 'NA', 'S', 'S', 'S'] } });
si('N/A no cuenta: el resto en Sí ⇒ cumple (pág. 10, Retiro EPP)', g3.ok && g3.cumple === 'SI', g3);
si('N/A donde el papel no lo tiene: rechazado', post({ accion: 'pautaGuardar', pase: lj.pase, registro: reg({ id: 'pauta-0004', respuestas: ['S', 'NA', 'S', 'S', 'S', 'S', 'S'] }) }).error === 'RESPUESTA_INVALIDA');
si('respuestas incompletas: rechazado', post({ accion: 'pautaGuardar', pase: lj.pase, registro: reg({ id: 'pauta-0005', respuestas: ['S', 'S'] }) }).error === 'RESPUESTAS_INCOMPLETAS');
si('pauta que no está en el catálogo: rechazada', post({ accion: 'pautaGuardar', pase: lj.pase, registro: reg({ id: 'pauta-0006', pagina: 15 }) }).error === 'PAUTA_DESCONOCIDA');
si('pauta de paciente sin cama: rechazada', post({ accion: 'pautaGuardar', pase: lj.pase, registro: reg({ id: 'pauta-0007', cama: '' }) }).error === 'FALTA_CAMA');
const fila = HOJAS.PAUTAS_APLICADAS.filas[1].join('|');
si('la fila guarda cama y episodio, nunca el RUT', fila.includes('|4|EP-4|') && !fila.includes('11111111'));
si('la fila queda firmada por quien entró', HOJAS.PAUTAS_APLICADAS.filas[1].includes('Jefatura UCIA') && HOJAS.PAUTAS_APLICADAS.filas[3].includes('Subrogancia UCIA'));

// listar
const li = post({ accion: 'pautaListar', pase: lc.pase, mes: '2026-12' });
si('Coordinación ve todas las pautas del mes', li.ok && li.items.length === 3, li.items && li.items.length);
si('la «RUT o CP» sale al listar (prefiere el código del paciente)', li.items[0].paciente === 'CP-77');

// 6 · anular
si('otra persona de Supervisión no puede anular lo ajeno', post({ accion: 'pautaAnular', pase: ls.pase, id: 'pauta-0001' }).error === 'NO_PUEDE_ANULAR');
si('quien la aplicó la anula dentro de 24 h', post({ accion: 'pautaAnular', pase: lj.pase, id: 'pauta-0001' }).ok === true);
si('Coordinación puede anular', post({ accion: 'pautaAnular', pase: lc.pase, id: 'pauta-0003' }).ok === true);
si('anular no borra: queda marcada', HOJAS.PAUTAS_APLICADAS.filas.length === 4 && HOJAS.PAUTAS_APLICADAS.filas[1].includes('anulada'));

// 2b · rol quitado
HOJAS.MOVIL_USUARIOS.filas[2][5] = 'KINE_CLINICO';
si('si coordinación le quita el rol, su pase deja de servir', post({ accion: 'pautaListar', pase: ls.pase, mes: '2026-12' }).error === 'SESION_PAUTAS');

// 7 · catálogo (requisitos por página, idénticos a PCIAAS v0.6)
const ESPERADO = { 5: 5, 6: 8, 8: 4, 9: 5, 10: 8, 11: 4, 12: 4, 13: 6, 14: 6, 17: 8, 18: 7, 19: 7, 20: 8, 21: 2, 22: 2, 23: 8, 25: 7, 26: 7, 27: 8, 30: 8, 34: 13 };
const CAT = JSON.parse(vm.runInContext('JSON.stringify(pau_CATALOGO)', ctx));
si('el catálogo tiene las 21 pautas', Object.keys(CAT).length === 21, Object.keys(CAT));
si('requisitos por pauta como en el papel', Object.entries(ESPERADO).every(([p, n]) => CAT[p] && CAT[p].req === n));
si('N/A solo en las págs. 5, 8, 9, 10, 13, 14 y 23', Object.entries(CAT).filter(([, c]) => c.na).map(([p]) => Number(p)).join(',') === '5,8,9,10,13,14,23');

// Supervisión no sube nada clínico (como el médico: el candado está en el servidor)
const rech = JSON.parse(vm.runInContext('JSON.stringify(mov_rechazoPorPerfil_(' + JSON.stringify({ eventos: [{ tipo: 'AUTOEXTUBACION', rutAutor: 'jefatura@supervision.ucia' }] }) + '))', ctx));
si('un evento clínico firmado por Supervisión se rechaza', rech && rech.error === 'SOLO_LECTURA', rech);
const nada = JSON.parse(vm.runInContext('JSON.stringify(mov_rechazoPorPerfil_(' + JSON.stringify({ eventos: [{ tipo: 'AUTOEXTUBACION', rutAutor: 'kine@demo.upc' }] }) + '))', ctx));
si('el mismo evento firmado por kinesiología pasa', nada === null);

// privacidad del archivo
const src = fs.readFileSync(path.join(v2, 'svc_pautas.gs'), 'utf8');
si('sin RUT ni correos personales escritos en el servidor de pautas', !/\b\d{1,2}\.\d{3}\.\d{3}-[\dkK]\b/.test(src) && !/@(gmail|hotmail|yahoo|outlook)\./i.test(src));

console.log(fallos ? '\n❌ ' + fallos + ' falla(s)' : '\n✅ pautas IAAS: candado, cumple y catálogo en orden');
process.exit(fallos ? 1 : 0);
