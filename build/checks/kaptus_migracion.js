// Datos sintéticos: el test nunca abre una planilla ni usa datos de pacientes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Hoja {
  constructor(nombre, filas = []) { this.nombre = nombre; this.filas = filas.map(x => x.slice()); }
  getLastRow() { return this.filas.length; }
  setFrozenRows() {}
  appendRow(fila) { this.filas.push(fila.slice()); }
  getDataRange() { return this.getRange(1, 1, this.filas.length, this.filas[0]?.length || 1); }
  getRange(f, c, n, m) {
    return {
      getValues: () => Array.from({ length: n }, (_, i) =>
        Array.from({ length: m }, (_, j) => this.filas[f + i - 1]?.[c + j - 1] ?? '')),
      setValues: (rs) => rs.forEach((row, i) => {
        const pos = f + i - 1;
        if (!this.filas[pos]) this.filas[pos] = [];
        row.forEach((v, j) => { this.filas[pos][c + j - 1] = v; });
      })
    };
  }
}

class Libro {
  constructor(id, nombre) { this.id = id; this.nombre = nombre; this.hojas = {}; }
  getId() { return this.id; }
  getName() { return this.nombre; }
  getSheetByName(n) { return this.hojas[n] || null; }
  insertSheet(n) { return (this.hojas[n] = new Hoja(n)); }
}

const origen = new Libro('origen-1234567890123456789012345', 'Kaptus anterior');
const destino = new Libro('destino-1234567890123456789012345', 'RCE prueba');
const pp = new Map();
const props = {
  getProperty: k => pp.get(k) ?? null,
  setProperty: (k, v) => pp.set(k, String(v)),
  deleteProperty: k => pp.delete(k)
};
const ctx = vm.createContext({
  SpreadsheetApp: { getActiveSpreadsheet: () => destino, openById: id => {
    if (id !== origen.id) throw new Error('No existe origen');
    return origen;
  }, flush() {} },
  PropertiesService: { getScriptProperties: () => props },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  Utilities: { getUuid: () => 'uuid-ficticio', formatDate: (d) => d.toISOString().slice(0, 16).replace('T', ' '),
    DigestAlgorithm: { SHA_256: 'SHA_256' }, computeDigest: (_, s) => [...require('node:crypto').createHash('sha256').update(s).digest()].map(b => b > 127 ? b - 256 : b) },
  Logger: { log() {} }, console
});
const v2 = path.join(__dirname, '..', '..', 'v2');
vm.runInContext(fs.readFileSync(path.join(v2, 'svc_kaptus_nativo.gs'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(v2, 'svc_kaptus_migracion.gs'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(v2, 'svc_kaptus_historial.gs'), 'utf8'), ctx);

assert.equal(ctx.doPost, undefined, 'El backend encapsulado no pisa doPost de RCE');
assert.equal(ctx.KaptusNativo.hojas.EVENTOS, 'KN_EVENTOS');
ctx.KaptusNativo.inicializarLibro();
assert.equal(pp.has('KN_PIN_PEPPER'), true);
assert.equal(pp.has('PIN_PEPPER'), false, 'Las propiedades de Kaptus no pisan las de RCE');

const raw = { id: 'historial-control-01', episodioId: 'ep-antiguo', registradoEn: '2026-11-25T09:00:00Z', fc: 92 };
origen.hojas.controles = new Hoja('controles', [
  ['id', 'episodioId', 'registradoEn', 'json'],
  [raw.id, raw.episodioId, raw.registradoEn, JSON.stringify(raw)]
]);
origen.hojas.usuarios = new Hoja('usuarios', [
  ['correo', 'sal', 'hashPin', 'nombre', 'turno', 'rol', '', 'tester'],
  ['colega@example.test', 'sal-vieja', 'hash-viejo', 'Colega Ficticio', 'T1', 'KINE_CLINICO', '', '']
]);
assert.throws(() => ctx.kaptusMigrarLote(origen.id, 'usuarios', 2, 100, true), /continuidad del PIN/);
assert.equal(ctx.kaptusConfigurarContinuidad('pepper-antiguo', '2026-11-01T00:00:00Z', '["ep-borrado"]', false).escrito, false);
assert.equal(ctx.kaptusConfigurarContinuidad('pepper-antiguo', '2026-11-01T00:00:00Z', '["ep-borrado"]', true).escrito, true);
assert.equal(pp.get('KN_PIN_PEPPER'), 'pepper-antiguo');
assert.equal(pp.get('KN_EPISODIOS_BORRADOS'), '["ep-borrado"]');
assert.equal(pp.get('KN_DATOS_EPOCA'), '2026-11-01T00:00:00Z');
assert.throws(() => ctx.kaptusConfigurarContinuidad('otro', '', '[]', true), /ya se configuró/);
const simulado = ctx.kaptusMigrarLote(origen.id, 'controles', 2, 100, false);
assert.equal(simulado.nuevos, 1);
assert.equal(destino.hojas.KN_CONTROLES.getLastRow(), 1, 'Simular no escribe');
const escrito = ctx.kaptusMigrarLote(origen.id, 'controles', 2, 100, true);
assert.equal(escrito.escrito, true);
assert.equal(destino.hojas.KN_CONTROLES.filas[1][3], JSON.stringify(raw));
const repetido = ctx.kaptusMigrarLote(origen.id, 'controles', 2, 100, true);
assert.equal(repetido.existentes, 1);
assert.equal(destino.hojas.KN_CONTROLES.getLastRow(), 2, 'No duplica el ID');

const usuario = ctx.kaptusMigrarLote(origen.id, 'usuarios', 2, 100, true);
assert.equal(usuario.nuevos, 1);
assert.equal(destino.hojas.KN_USUARIOS.filas[1][1], 'sal-vieja');
assert.equal(destino.hojas.KN_USUARIOS.filas[1][2], 'hash-viejo');
assert.equal(ctx.kaptusMigracionVerificar(origen.id).hojas.controles.faltantes, 0);
origen.hojas.controles.filas.push(origen.hojas.controles.filas[1].slice());
assert.equal(ctx.kaptusMigracionVerificar(origen.id).hojas.controles.duplicadosIdenticosOrigen, 1);
destino.hojas.KN_CONTROLES.filas.push(destino.hojas.KN_CONTROLES.filas[1].slice());
assert.equal(ctx.kaptusMigracionVerificar(origen.id).hojas.controles.duplicadosIdenticosDestino, 1);
destino.hojas.KN_CONTROLES.filas.pop();
origen.hojas.controles.filas.pop();

origen.hojas.controles.filas[1][3] = JSON.stringify({ ...raw, fc: 120 });
assert.equal(ctx.kaptusMigracionVerificar(origen.id).hojas.controles.distintos, 1);
const conflicto = ctx.kaptusMigrarLote(origen.id, 'controles', 2, 100, false);
assert.equal(conflicto.conflictos, 1);
assert.throws(() => ctx.kaptusMigrarLote(origen.id, 'controles', 2, 100, true), /Lote no escrito/);
assert.equal(destino.hojas.KN_CONTROLES.filas[1][3], JSON.stringify(raw));
assert.throws(() => ctx.kaptusMigrarLote(destino.id, 'controles', 2, 100, true), /origen no puede/);

// La API de Kaptus responde dentro del nuevo libro y deduplica los reintentos.
pp.set('KN_APP_TOKEN', 'token-de-prueba');
const otro = { id: 'control-nuevo-01', episodioId: 'ep-nuevo', registradoEn: '2026-12-04T10:00:00Z' };
const lote = { accion: 'sincronizar', token: 'token-de-prueba', episodios: [], controles: [otro], eventos: [], apk: [] };
assert.equal(ctx.KaptusNativo.procesarPost(lote).controles.insertados, 1);
assert.equal(ctx.KaptusNativo.procesarPost(lote).controles.duplicados, 1);
assert.equal(ctx.KaptusNativo.procesarGet({ token: 'token-de-prueba' }).controles.length, 2);
assert.equal(ctx.KaptusNativo.procesarGet({ token: 'malo' }).error, 'TOKEN_INVALIDO');
vm.runInContext(fs.readFileSync(path.join(v2, 'svc_pulse.gs'), 'utf8'), ctx);
ctx.ContentService = { MimeType: { JSON: 'json' }, createTextOutput: s => ({ value: JSON.parse(s), setMimeType() { return this; } }) };
ctx.HtmlService = { createHtmlOutputFromFile: () => ({ setTitle() { return this; }, addMetaTag() { return this; } }) };
vm.runInContext(fs.readFileSync(path.join(v2, 'webapp.gs'), 'utf8'), ctx);
assert.equal(ctx.pulseAtender({ ...lote, canal: 'kaptus-movil-v2' }).controles.duplicados, 1);
assert.equal(ctx.doPost({ postData: { contents: JSON.stringify({ ...lote, canal: 'kaptus-movil-v2' }) } }).value.ok, true);
assert.equal(ctx.doGet({ parameter: { canal: 'kaptus-movil-v2', token: 'token-de-prueba' } }).value.controles.length, 2);
assert.equal(ctx.doGet({ parameter: {} }).value, undefined, 'RCE todavía sirve su HTML');

// El historial se proyecta sólo si se comprueba el vínculo de episodio; no
// vuelve a reproducir el ingreso, los equipos ni el estado de la cama.
const ep = { id: 'ep-vinculado#1', episodioId: 'ep-vinculado', registradoEn: '2026-12-01T09:00:00Z',
  cama: 'UCI-03', ingresadoEn: '2026-11-30T09:00:00Z', pidRce: 'pid-ficticio' };
const ctrl = { id: 'control-vinculado', episodioId: 'ep-vinculado', registradoEn: '2026-12-01T10:00:00Z',
  viaAerea: 'NATURAL', ventilacion: { modalidad: 'O2_NARICERA', flujo: 2 }, fc: 90, pas: 110, pad: 70, spo2: 96 };
const ext = { id: 'evento-extubacion', episodioId: 'ep-vinculado', tipo: 'EXTUBACION_PROGRAMADA',
  registradoEn: '2026-12-01T10:15:00Z' };
const corr = { id: 'evento-correccion', episodioId: 'ep-vinculado', tipo: 'CORRECCION_EVENTO',
  corrigeId: ext.id, en: '2026-12-01T10:30:00Z', registradoEn: '2026-12-01T11:00:00Z' };
const apk = { id: 'apk-vinculada', episodioId: 'ep-vinculado', fecha: '2026-12-01', hora: '10:45',
  registradoEn: '2026-12-01T10:45:00Z', resultado: 'CUMPLE', marcas: [1, 0, 'NA'], versionPauta: '22' };
assert.equal(ctx.KaptusNativo.procesarPost({ ...lote, episodios: [ep], controles: [ctrl], eventos: [ext, corr], apk: [apk] }).ok, true);
// La planilla real trae duplicados exactos; la proyección no los considera conflicto.
const ctrlRow = destino.hojas.KN_CONTROLES.filas.find(r => r[0] === ctrl.id);
destino.hojas.KN_CONTROLES.filas.push(ctrlRow.slice());
const extRow = destino.hojas.KN_EVENTOS.filas.find(r => r[0] === ext.id);
destino.hojas.KN_EVENTOS.filas.push(extRow.slice());
const apkRow = destino.hojas.KN_APK.filas.find(r => r[0] === apk.id);
destino.hojas.KN_APK.filas.push(apkRow.slice());
const proyeccion = { KAPTUS_CONTROLES: [], KAPTUS_EVENTOS: [] };
ctx.repoLeerTodos = nombre => nombre === 'CAMAS_ESTADO' ? [{ PATIENT_ID: 'pid-ficticio' }] : proyeccion[nombre] || [];
ctx.repoInsertarVarios = (nombre, filas) => { proyeccion[nombre].push(...filas); };
ctx._kaptusLimpiarDatos = datos => datos;
ctx._kaptusFirmaDe = () => 'TEST';
ctx._kaptusFirmasPorCorreo = () => ({});
ctx._tsAhora = () => '2026-12-04 12:00';
ctx.turnoLogicoServidor = d => ({ fecha: d, turno: 'Dia', turnoKey: d + '-Dia' });
ctx.conLock = f => f();
assert.throws(() => ctx.kaptusIntegrarHistorial('ep-vinculado', 'otro-pid', true), /contradictorio/);
assert.equal(ctx.kaptusIntegrarHistorial('ep-vinculado', '', false).controlesNuevos, 1);
assert.equal(proyeccion.KAPTUS_CONTROLES.length, 0);
assert.equal(ctx.kaptusIntegrarHistorial('ep-vinculado', '', true).controlesNuevos, 1);
assert.equal(proyeccion.KAPTUS_CONTROLES[0].DATOS_JSON.includes('"VENT_MODO":"NRC"'), true);
assert.equal(proyeccion.KAPTUS_EVENTOS.find(e => e.ID_EVENTO === ext.id).CODIGO, 'EXTUBACION');
assert.equal(proyeccion.KAPTUS_EVENTOS.find(e => e.ID_EVENTO === ext.id).HORA, '2026-12-01 10:30');
assert.equal(proyeccion.KAPTUS_EVENTOS.find(e => e.ID_EVENTO === apk.id).CODIGO, 'APK');
assert.equal(proyeccion.KAPTUS_EVENTOS.filter(e => e.ID_EVENTO === apk.id).length, 1);
origen.hojas.pendientes_rce = new Hoja('pendientes_rce', [
  ['id', 'creado', 'json'],
  [ext.id, '2026-12-01', JSON.stringify({ id: ext.id, tipo: 'EVENTO', pid: 'pid-ficticio' })],
  ['falta-control', '2026-12-01', JSON.stringify({ id: 'falta-control', tipo: 'CONTROL' })]
]);
assert.equal(ctx.kaptusConciliarPendientes(origen.id).yaRecibidos, 1);
assert.equal(ctx.kaptusConciliarPendientes(origen.id).faltantes, 1);
assert.equal(ctx.kaptusIntegrarHistorial('ep-vinculado', '', true).controlesNuevos, 0);
const epSinPid = { ...ep, id: 'ep-sin-pid#1', episodioId: 'ep-sin-pid', pidRce: undefined };
const ctrlSinPid = { ...ctrl, id: 'control-sin-pid', episodioId: 'ep-sin-pid' };
assert.equal(ctx.KaptusNativo.procesarPost({ ...lote, episodios: [epSinPid], controles: [ctrlSinPid], eventos: [] }).ok, true);
proyeccion.KAPTUS_CONTROLES.push({ ID_CONTROL: ctrlSinPid.id, PATIENT_ID: 'pid-ficticio' });
const pendientes = ctx.kaptusHistorialPendiente();
assert.equal(pendientes.candidatosUnicos, 1);
assert.equal(pendientes.porRevisar.find(x => x.episodioKaptus === 'ep-sin-pid').coincidenciasExactas, 1);
proyeccion.KAPTUS_CONTROLES[0].PATIENT_ID = 'otro-pid';
assert.equal(ctx.kaptusIntegrarHistorial('ep-vinculado', '', false).conflictos, 2);
assert.throws(() => ctx.kaptusIntegrarHistorial('ep-vinculado', '', true), /conflictos de PATIENT_ID/);
console.log('OK: backend aislado, historial idempotente, conflictos, continuidad PIN y API móvil');
