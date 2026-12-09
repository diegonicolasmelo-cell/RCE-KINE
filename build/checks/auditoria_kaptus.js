// auditoria_kaptus.js — 🛡️ Auditoría en Kaptus (PRD_AUDITORIA_EN_KAPTUS.md, 9-dic-2026).
//   1. Solo «admin» (columna I de «usuarios») con el pase del login; quitar la marca corta el acceso al instante.
//   2. Lo que no llegó al RCE, los rechazos de vínculo cama ↔ paciente, lo en espera, claves, cambios y VM.
//   3. Nunca sale un RUT ni el contenido clínico. Solo los últimos 7 días.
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
    getLastColumn() { return Math.max(0, ...h.filas.map(f => f.length)); },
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
vm.runInContext(fs.readFileSync(path.join(v2, 'svc_movil_auditoria.gs'), 'utf8'), ctx);


const hash = pin => vm.runInContext('mov_hashPin(' + JSON.stringify(pin) + ',' + JSON.stringify(SAL) + ')', ctx);
hoja('MOVIL_USUARIOS', [
  ['correo', 'sal', 'hashPin', 'nombre', 'turno', 'rol', 'museo', 'tester', 'admin'],
  ['admin@demo.upc', SAL, hash('ADMIN1'), 'Admin Demo', 'T1', 'KINE_CLINICO', '', 'SI', 'SÍ'],
  ['kine@demo.upc', SAL, hash('KINE44'), 'Kine Demo', 'T1', 'KINE_CLINICO', '', 'SI', ''],
  ['jefatura@supervision.ucia', SAL, hash('JEFA11'), 'Jefatura UCIA', '', 'SUPERVISION', '', ''],
]);
const iso = (dias, h) => new Date(Date.now() - dias * 86400000 - (h || 0) * 3600000).toISOString();
const SECRETO = 'texto clínico que no debe salir';
hoja('MOVIL_AUDITORIA', [
  ['registradoEn', 'usuario', 'accion', 'detalle'],
  [iso(10), '', 'rce_rechazo', JSON.stringify([{ id: 'viejo', motivo: 'CAMA_VACIA', cama: '3' }])],
  [iso(2), '', 'rce_rechazo', JSON.stringify([{ id: 'ev-desv', motivo: 'PACIENTE_YA_NO_ESTA', cama: '11', tipo: 'EVENTO', evento: 'DESVINCULACION', hora: '2026-12-07T14:32', firma: 'CMG' },
    { id: 'ctl-fut', motivo: 'HORA_FUTURA', cama: '5', tipo: 'CONTROL', hora: '2026-12-08T09:00' }])],
  [iso(1), '', 'rce_rechazo', JSON.stringify([{ id: 'formato-viejo', motivo: 'CAMA_VACIA' }])],
  [iso(1), '', 'rce_perdido', '1 items con mas de 7 dias sin entregarse: ' + JSON.stringify([{ id: 'perd-1', cama: 7, tipo: 'EVENTO', evento: 'RECONEXION', horaToma: '2026-12-01T08:00', rut: '11111111-1', datos: { nota: SECRETO } }])],
  [iso(0, 3), 'kine@demo.upc', 'login_fallido', ''],
  [iso(0, 2), '', 'limpieza_paciente', 'cama 4'],
]);
hoja('MOVIL_PENDIENTES_RCE', [['id', 'creado', 'json'], ['esp-1', iso(0, 5), JSON.stringify({ id: 'esp-1', cama: 9, tipo: 'CONTROL', horaToma: '2026-12-09T07:00', datos: { nota: SECRETO } })]]);
hoja('AUDIT_LOG', [['ID', 'TIMESTAMP', 'USUARIO_EMAIL', 'FIRMA', 'ACCION', 'ENTIDAD', 'ID_ENTIDAD', 'PATIENT_ID', 'RESUMEN'],
  ['A1', iso(1).slice(0, 19).replace('T', ' '), 'x@y', 'MCC', 'COORD_ANULAR_CONTROL', 'KAPTUS', 'ctl-9', 'EP-4', 'Anula control (duplicado)'],
  ['A2', iso(9).slice(0, 19).replace('T', ' '), 'x@y', 'MCC', 'COORD_ANULAR_CONTROL', 'KAPTUS', 'ctl-8', 'EP-4', 'viejo']]);
hoja('KAPTUS_EVENTOS', [['ID_EVENTO', 'ID_CAMA', 'PATIENT_ID', 'FECHA', 'TURNO', 'TURNO_KEY', 'HORA', 'CODIGO', 'FIRMA', 'ESTADO', 'DATOS_JSON', 'RECIBIDO_EN'],
  ['e1', '11', 'EP-11', '2026-12-08', 'Dia', '', '10:15', 'DESVINCULACION', 'CMG', '', JSON.stringify({ nota: SECRETO }), iso(1)],
  ['e2', '11', 'EP-11', '2026-12-08', 'Dia', '', '10:00', 'ASPIRACION', 'CMG', '', '{}', iso(1)]]);

const post = b => JSON.parse(vm.runInContext('mov_rcePost(' + JSON.stringify(JSON.stringify(Object.assign({ token: 'llave-app' }, b))) + ')', ctx));

// 1 · login y candado
const la = post({ accion: 'login', correo: 'admin@demo.upc', pin: 'ADMIN1' });
const lk = post({ accion: 'login', correo: 'kine@demo.upc', pin: 'KINE44' });
const lj = post({ accion: 'login', correo: 'jefatura@supervision.ucia', pin: 'JEFA11' });
si('admin (kine) recibe pase al entrar', la.ok && !!la.pase);
si('kine sin admin NO recibe pase', lk.ok && !lk.pase);
si('la dotación entrega «admin»', vm.runInContext('mov_leerDotacion()', ctx).find(p => p.correo === 'admin@demo.upc').admin === true);
si('sin pase: rechazado', post({ accion: 'auditoriaLeer' }).error === 'NO_AUTORIZADO');
si('pase inventado: rechazado', post({ accion: 'auditoriaLeer', pase: 'x'.repeat(64) }).error === 'NO_AUTORIZADO');
si('pase de Supervisión (no admin): rechazado', post({ accion: 'auditoriaLeer', pase: lj.pase }).error === 'NO_AUTORIZADO');
si('sin la llave de la unidad: rechazado', JSON.parse(vm.runInContext('mov_rcePost(' + JSON.stringify(JSON.stringify({ token: 'otra', accion: 'auditoriaLeer', pase: la.pase })) + ')', ctx)).error === 'TOKEN_INVALIDO');
const r = post({ accion: 'auditoriaLeer', pase: la.pase });
si('admin: lee la auditoría', r.ok === true && r.dias === 7, r.error);
si('abrirla queda anotado', HOJAS.MOVIL_AUDITORIA.filas.some(f => f[2] === 'auditoria_vista' && f[1] === 'admin@demo.upc'));

// 2 · clasificación
si('vínculo: el evento de desvinculación rechazado por paciente que ya no está', r.vinculo.some(x => x.id === 'ev-desv' && x.cama === '11' && x.evento === 'DESVINCULACION' && x.motivo === 'PACIENTE_YA_NO_ESTA'));
si('vínculo: formato viejo (sin cama) también entra', r.vinculo.some(x => x.id === 'formato-viejo'));
si('no llegó: hora futura', r.noLlego.some(x => x.id === 'ctl-fut' && x.motivo === 'HORA_FUTURA'));
si('no llegó: lo vencido en la espera, con su cama y tipo', r.noLlego.some(x => x.id === 'perd-1' && x.motivo === 'VENCIDO' && x.cama === '7' && x.evento === 'RECONEXION'));
si('más de 7 días: fuera', !JSON.stringify(r).includes('"viejo"') && !r.cambios.some(x => x.entidad === 'ctl-8'));
si('en espera', r.enEspera.length === 1 && r.enEspera[0].cama === '9');
si('claves mal escritas', r.claves.length === 1 && r.claves[0].quien === 'kine@demo.upc');
si('cambios: Coordinación y limpiezas', r.cambios.some(x => x.accion === 'COORD_ANULAR_CONTROL') && r.cambios.some(x => x.accion === 'limpieza_paciente'));
si('VM: la desvinculación que sí llegó (y no otros eventos)', r.vm.length === 1 && r.vm[0].codigo === 'DESVINCULACION' && r.vm[0].cama === '11');
si('registro: celular y RCE, lo más nuevo primero', r.registro.some(x => x.fuente === 'rce') && r.registro.some(x => x.fuente === 'celular') && r.registro[0].ts >= r.registro[r.registro.length - 1].ts);

// 3 · privacidad
const todo = JSON.stringify(r);
si('no sale el RUT', !todo.includes('11111111-1'));
si('no sale el contenido clínico', !todo.includes(SECRETO));

// 4 · quitar «admin» corta el acceso al instante
HOJAS.MOVIL_USUARIOS.filas[1][8] = '';
si('sin «admin» en la hoja: el mismo pase ya no sirve', post({ accion: 'auditoriaLeer', pase: la.pase }).error === 'NO_AUTORIZADO');

// 5 · el rechazo se anota con su contexto
const ctxRech = vm.runInContext('mau_conContexto_([{id:"a1",motivo:"CAMA_VACIA"}], [{id:"a1",cama:4,tipo:"EVENTO",evento:"DESVINCULACION",horaToma:"2026-12-09T10:00",firma:"DMV",datos:{nota:"x"}}])', ctx);
si('el rechazo guarda cama, tipo y hora, sin los datos', ctxRech[0].cama === '4' && ctxRech[0].evento === 'DESVINCULACION' && ctxRech[0].motivo === 'CAMA_VACIA' && !('datos' in ctxRech[0]));

// 6 · Supervisión solo mira (Manuel, 9-dic): no ingresa, no da de alta, no registra equipos
const soloLee = c => vm.runInContext('mov_autorSoloLectura_({ eventos: [{ autor: ' + JSON.stringify(c) + ' }] })', ctx);
si('Supervisión: ingreso, alta y equipos quedan en solo lectura', soloLee('jefatura@supervision.ucia') === 'jefatura@supervision.ucia');
si('un kine sí puede ingresar, dar de alta y registrar equipos', soloLee('kine@demo.upc') === '');

// 7 · La entrada con huella o Face ID queda anotada (9-dic-2026, Diego: «claridad de quién entra»)
const audAntes = JSON.stringify(HOJAS.MOVIL_AUDITORIA || []);
const eh = post({ accion: 'entradaHuella', correo: 'kine@demo.upc' });
si('entrar con huella responde ok', eh.ok === true, eh);
si('y queda «login_huella» en la auditoría', /login_huella/.test(JSON.stringify(HOJAS.MOVIL_AUDITORIA || [])) && JSON.stringify(HOJAS.MOVIL_AUDITORIA || []) !== audAntes);
const ehx = post({ accion: 'entradaHuella', correo: 'nadie@demo.upc' });
si('quien no está en «usuarios» no se anota', ehx.ok === false && ehx.error === 'USUARIO_NO_ENCONTRADO', ehx);
si('sin la llave de la app no entra', (function () { try { return JSON.parse(vm.runInContext('mov_rcePost(' + JSON.stringify(JSON.stringify({ accion: 'entradaHuella', correo: 'kine@demo.upc', token: 'falsa' })) + ')', ctx)).ok !== true; } catch (e) { return true; } })());
const ec = post({ accion: 'errorCelular', correo: 'kine@demo.upc', detalle: 'guardar_control: SIN_ESPACIO 12345678' });
si('un error del celular queda en la auditoría, sin números largos', ec.ok === true && /error_celular/.test(JSON.stringify(HOJAS.MOVIL_AUDITORIA)) && !/12345678/.test(JSON.stringify(HOJAS.MOVIL_AUDITORIA)), ec);

if (fallos) { console.log('\n❌ ' + fallos + ' fallo(s)'); process.exit(1); }
console.log('\n✅ auditoría en Kaptus: candado, clasificación y privacidad');
