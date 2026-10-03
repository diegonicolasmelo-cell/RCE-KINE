// desegreso.js — «Deshacer egreso» del MISMO día (oct-2026).
//
// QUÉ MIDE: propiedades, no líneas. Carga los .gs REALES (esquema, repo,
// timeline, camas, auditoría) sobre una planilla falsa en memoria con la misma
// geometría que la real (filas de encabezado, columnas del esquema, borrado de
// filas), con el reloj FIJO — el escenario depende del calendario.
//   a · ida y vuelta: ingreso + evoluciones (una con prono abierto) + alta +
//       desegreso → la fila de la cama queda IDÉNTICA, celda por celda, las
//       mismas evoluciones vuelven a la hoja viva y salen del archivo, no queda
//       fila en ARCHIVO_PACIENTES ni hito de egreso, y AUDIT_LOG trae la traza.
//   b · egreso de AYER → rechazo y la planilla no cambia.
//   c · cama reocupada por otro paciente → rechazo y no cambia nada.
//   d · doble clic → la 2ª llamada no escribe nada ni duplica evoluciones.
//   e · egreso sin instantánea (anterior a la función) → rechazo.
//   f · ningún mensaje de error ni resumen de AUDIT_LOG lleva nombre ni RUT.
//   h · instantánea sobre el tope (la planilla falsa rechaza celdas de más de
//       50.000 caracteres, como Sheets) → el ALTA sale bien, queda «sin foto»,
//       no deshacible, y AUDIT_LOG lo dice nombrando la cama.
//   i · la instantánea no lleva NOMBRE ni RUT y aun así el desegreso los
//       devuelve a la cama (desde la fila de archivo).
//   j · corte a medias en cada paso de borrado → el reintento termina el
//       trabajo: sin fila de archivo, sin hito, cada evolución UNA vez.
// Datos 100% sintéticos.
//
// Uso: node build/checks/desegreso.js
const fs = require('fs');
const path = require('path');
const v2dir = path.join(__dirname, '..', '..', 'v2');
const v2 = f => fs.readFileSync(path.join(v2dir, f), 'utf8');

const fails = [];
const eq = (l, g, w) => {
  const okk = String(g) === String(w);
  console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g) + (okk ? '' : ' (esperado ' + JSON.stringify(w) + ')'));
  if (!okk) fails.push(l);
};
const si = (l, c, det) => { console.log((c ? '✅' : '❌') + ' ' + l + (det ? ': ' + det : '')); if (!c) fails.push(l); };

/* ── Planilla falsa: filas reales bajo N filas de encabezado ─────────────── */
let HOJAS = {};
let ESQ = null; // se completa tras cargar esquema.gs
// Inyector de fallos: la próxima eliminación de filas en FALLA.hoja lanza.
let FALLA = null;
const borrar = (nombre, fn) => {
  if (FALLA && FALLA.hoja === nombre) { FALLA = null; throw new Error('corte simulado en ' + nombre); }
  fn();
};
const TOPE_CELDA = 50000; // límite real de Google Sheets por celda
function hoja(nombre) {
  if (!HOJAS[nombre]) {
    if (!ESQ || !ESQ[nombre]) return null;
    HOJAS[nombre] = { enc: ESQ[nombre].headerRows, filas: [] };
  }
  const H = HOJAS[nombre];
  return {
    getLastRow: () => H.enc + H.filas.length,
    getMaxRows: () => H.enc + H.filas.length + 1000,
    insertRowsAfter: () => {},
    deleteRow: r => borrar(nombre, () => { H.filas.splice(r - H.enc - 1, 1); }),
    deleteRows: (r, n) => borrar(nombre, () => { H.filas.splice(r - H.enc - 1, n); }),
    getRange: (fila, col, nF, nC) => ({
      getValues: () => {
        const out = [];
        for (let i = 0; i < (nF || 1); i++) {
          const src = H.filas[fila - H.enc - 1 + i] || [];
          const row = [];
          for (let j = 0; j < (nC || 1); j++) { const v = src[col - 1 + j]; row.push(v === undefined ? '' : v); }
          out.push(row);
        }
        return out;
      },
      setValues: vals => {
        vals.forEach(row => row.forEach(v => {
          if (typeof v === 'string' && v.length > TOPE_CELDA) throw new Error('Tu entrada contiene más de ' + TOPE_CELDA + ' caracteres en una sola celda.');
        }));
        vals.forEach((row, i) => {
          const k = fila - H.enc - 1 + i;
          while (H.filas.length <= k) H.filas.push([]);
          const dst = H.filas[k];
          row.forEach((v, j) => { dst[col - 1 + j] = v; });
        });
      },
      setNumberFormat: () => {},
    }),
  };
}

const RELOJ = { hoy: '2026-10-03', ts: '2026-10-03 10:00:00' };
let _uuid = 0;
const sandbox = {
  SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: n => hoja(n) }), flush: () => {} },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
  Utilities: { getUuid: () => 'uuid-' + (++_uuid), formatDate: d => d.toISOString().slice(0, 10) },
  CacheService: { getScriptCache: () => ({ get: () => null, put: () => {}, remove: () => {}, removeAll: () => {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) },
  Logger: { log: () => {} },
  console: { log: () => {}, warn: () => {}, error: () => {}, info: () => {} },
  RELOJ,
};
const archivos = ['infra_util.gs', 'infra_respuesta.gs', 'infra_lock.gs', 'esquema.gs', 'repo.gs', 'infra_fechas.gs',
  'infra_log.gs', 'dominio_calculos.gs', 'dominio_validacion.gs', 'svc_timeline.gs', 'svc_stats.gs', 'svc_camas.gs'];
const fuente = archivos.map(v2).join('\n;\n') + `
;hoyISO = function () { return RELOJ.hoy; };
ahoraTS = function () { return RELOJ.ts; };
return { ESQUEMA, COL, ingresarPaciente, darAltaPaciente, desegresarPaciente, obtenerArchivados,
  repoInsertar, repoActualizar, repoLeerTodos, repoBuscarPorId };`;
const S = new Function(...Object.keys(sandbox), fuente)(...Object.values(sandbox));
ESQ = S.ESQUEMA;

const NOMBRE = 'Zzprueba Sintetico Uno', RUT = '11111111-1';
const NOMBRE2 = 'Yyprueba Sintetico Dos', RUT2 = '22222222-2';
const CTX = { firma: 'KSINT', email: 'k@prueba.test' };
const MENSAJES = [];   // todo texto que ve una persona: para la propiedad f

function reset(hoy) {
  HOJAS = {}; _uuid = 0;
  RELOJ.hoy = hoy || '2026-10-03'; RELOJ.ts = RELOJ.hoy + ' 10:00:00';
  ['3', '5', '8'].forEach(id => S.repoInsertar('CAMAS_ESTADO', { ID_CAMA: id, OCUPADA: false, STATUS_CAMA: 'Libre' }));
}
const foto = () => JSON.stringify(HOJAS);
const filaCama = id => {
  const H = HOJAS.CAMAS_ESTADO, k = S.COL.CAMAS_ESTADO.ID_CAMA - 1;
  return JSON.stringify((H.filas.find(f => String(f[k]) === String(id)) || []).map(v => v === undefined ? '' : v));
};
const n = h => (HOJAS[h] ? HOJAS[h].filas.length : 0);
const reg = r => { if (r && !r.ok) MENSAJES.push(String(r.error || '')); return r; };

/** Ingreso + estado clínico rico + 3 evoluciones. Devuelve el patientId. */
function internar(idCama, nombre, rut) {
  const r = S.ingresarPaciente({ idCama, nombre, rut, edad: 61, sexo: 'F', talla: 160, diagnostico: 'IRA sintetica',
    viaAerea: 'TOT', soporte: 'VM', modo: 'VCV', firmaKine: 'KSINT' }, CTX);
  si('ingreso de prueba ok (cama ' + idCama + ')', r.ok, r.ok ? '' : r.error);
  const pid = r.data.patientId;
  S.repoActualizar('CAMAS_ESTADO', 'ID_CAMA', idCama, { DISP_HME_FECHA: '2026-10-02', WEAN_PVE_JSON: '{"pve":1}',
    TOT_NUMERO: '7.5', TEXTO_EVO_DIA: 'texto del turno', ULTIMO_TURNO_KEY: '2026-10-03-Dia' });
  [['2026-10-02-Dia', {}], ['2026-10-02-Noche', { RESP_PRONO_EVENTO: true, PRONO_INICIO_TS: '2026-10-02 21:00' }],
   ['2026-10-03-Dia', { VENT_SOPORTE: 'VM' }]].forEach(([tk, extra]) => {
    S.repoInsertar('EVOLUCIONES', Object.assign({ ID_EVOLUCION: 'CAMA_' + idCama + '_' + tk, ID_CAMA: idCama,
      PATIENT_ID: pid, TURNO_KEY: tk, FECHA: tk.slice(0, 10) }, extra));
  });
  return pid;
}
const alta = idCama => {
  const r = S.darAltaPaciente({ idCama, motivoEgreso: 'Traslado a sala', destinoEgreso: 'Medicina', firmaKine: 'KSINT' }, CTX);
  si('alta de prueba ok (cama ' + idCama + ')', r.ok, r.ok ? '' : r.error);
  return r.data.idArchivo;
};

/* ══ a · Ida y vuelta ═══════════════════════════════════════════════════ */
console.log('a · ingreso + evoluciones + alta + desegreso deja todo como estaba');
reset();
// Un ocupante ANTERIOR de la cama 3 dejó en el archivo una evolución con el
// MISMO ID_EVOLUCION: el desegreso no puede devolver esa (es de otra persona).
S.repoInsertar('EVOLUCIONES_ARCHIVO', { ID_EVOLUCION: 'CAMA_3_2026-10-02-Dia', ID_CAMA: '3', PATIENT_ID: 'pid-anterior', TURNO_KEY: '2026-10-02-Dia' });
const pidA = internar('3', NOMBRE, RUT);
const camaAntes = filaCama('3');
const evosAntes = JSON.stringify(HOJAS.EVOLUCIONES.filas);
const hitosAntes = n('TIMELINE');
const idArch = alta('3');
si('el alta dejó instantánea DESEGRESO_JSON', !!(S.repoBuscarPorId('ARCHIVO_PACIENTES', 'ID_ARCHIVO', idArch) || {}).DESEGRESO_JSON);
eq('tras el alta, la cama está libre', S.repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', '3').OCUPADA, false);
eq('tras el alta, 0 evoluciones vivas', n('EVOLUCIONES'), 0);
const lista = S.obtenerArchivados({}).data;
eq('la lista marca el egreso de hoy como deshacible', lista[0].deshacible, true);
si('la lista NO manda la instantánea al front', !JSON.stringify(lista).includes('DESEGRESO') && !('DESEGRESO_JSON' in lista[0]));
const auditAntes = n('AUDIT_LOG');
const rA = reg(S.desegresarPaciente({ idArchivo: idArch, motivo: 'alta a la cama equivocada', idCama: '3', patientId: pidA }, CTX));
si('el desegreso responde ok', rA.ok, rA.ok ? '' : rA.error);
eq('informa 3 evoluciones restauradas', rA.ok && rA.data.evolucionesRestauradas, 3);
eq('fila de CAMAS_ESTADO idéntica a antes del alta (celda por celda)', filaCama('3'), camaAntes);
eq('mismas evoluciones en la hoja viva (celda por celda)', JSON.stringify(HOJAS.EVOLUCIONES.filas), evosAntes);
eq('…y ya no están en EVOLUCIONES_ARCHIVO (solo queda la del ocupante anterior)', n('EVOLUCIONES_ARCHIVO'), 1);
eq('la del ocupante anterior NO se movió', S.repoLeerTodos('EVOLUCIONES_ARCHIVO')[0].PATIENT_ID, 'pid-anterior');
si('la evolución con prono abierto volvió', S.repoLeerTodos('EVOLUCIONES', 'ID_CAMA', '3').some(e => e.PRONO_INICIO_TS === '2026-10-02 21:00'));
eq('sin fila en ARCHIVO_PACIENTES', n('ARCHIVO_PACIENTES'), 0);
eq('sin hito de egreso', S.repoLeerTodos('TIMELINE').filter(h => h.TIPO === 'egreso').length, 0);
eq('los demás hitos siguen', n('TIMELINE'), hitosAntes);
const trazas = S.repoLeerTodos('AUDIT_LOG').slice(auditAntes);
si('AUDIT_LOG trae DESEGRESO con firma y motivo', trazas.some(t => t.ACCION === 'DESEGRESO' && t.FIRMA === 'KSINT' && /cama equivocada/.test(t.RESUMEN)));
si('AUDIT_LOG trae el RESPALDO de la fila de archivo', trazas.some(t => t.ACCION === 'DESEGRESO_RESPALDO' && t.RESUMEN.includes(idArch)));

/* ══ d · Doble clic ═════════════════════════════════════════════════════ */
console.log('\nd · la segunda llamada no escribe nada');
const fD = foto();
const rD = reg(S.desegresarPaciente({ idArchivo: idArch, motivo: 'alta a la cama equivocada', idCama: '3', patientId: pidA }, CTX));
si('la 2ª responde ok «ya revertido»', rD.ok && rD.data.yaRevertido === true, JSON.stringify(rD));
si('la planilla no cambió (ni AUDIT_LOG)', foto() === fD);
eq('las evoluciones no se duplicaron', n('EVOLUCIONES'), 3);
const rD2 = reg(S.desegresarPaciente({ idArchivo: idArch, motivo: 'alta a la cama equivocada' }, CTX));
si('sin pistas: rechazo claro y tampoco escribe', !rD2.ok && foto() === fD, rD2.error);

/* ══ b · Egreso de AYER ════════════════════════════════════════════════ */
console.log('\nb · un egreso de ayer no se deshace');
reset('2026-10-02');
internar('3', NOMBRE, RUT);
const idB = alta('3');
RELOJ.hoy = '2026-10-03'; RELOJ.ts = '2026-10-03 00:10:00';
eq('la lista ya no lo ofrece', S.obtenerArchivados({}).data[0].deshacible, false);
const fB = foto();
const rB = reg(S.desegresarPaciente({ idArchivo: idB, motivo: 'intento al dia siguiente' }, CTX));
si('rechazo', !rB.ok && rB.codigo === 'VALIDACION', rB.error);
si('el mensaje dice la fecha del egreso', /mismo día.*02\/10/.test(rB.error || ''), rB.error);
si('nada cambió', foto() === fB);

/* ══ c · Cama reocupada ════════════════════════════════════════════════ */
console.log('\nc · la cama ya tiene a otro paciente');
reset();
internar('3', NOMBRE, RUT);
const idC = alta('3');
internar('3', NOMBRE2, RUT2);
const fC = foto();
const rC = reg(S.desegresarPaciente({ idArchivo: idC, motivo: 'intento con cama ocupada' }, CTX));
si('rechazo', !rC.ok && rC.codigo === 'VALIDACION', rC.error);
si('el mensaje nombra la cama', /cama 3 ya fue ocupada/.test(rC.error || ''), rC.error);
si('nada cambió', foto() === fC);

/* ══ c2 · Mismo RUT activo en OTRA cama ════════════════════════════════ */
console.log('\nc2 · la persona ya reingresó en otra cama');
reset();
internar('3', NOMBRE, RUT);
const idC2 = alta('3');
internar('5', NOMBRE, RUT);
const fC2 = foto();
const rC2 = reg(S.desegresarPaciente({ idArchivo: idC2, motivo: 'intento con reingreso' }, CTX));
si('rechazo', !rC2.ok && rC2.codigo === 'VALIDACION', rC2.error);
si('nada cambió', foto() === fC2);

/* ══ e · Sin instantánea ═══════════════════════════════════════════════ */
console.log('\ne · egreso anterior a la función (sin DESEGRESO_JSON)');
reset();
internar('3', NOMBRE, RUT);
const idE = alta('3');
S.repoActualizar('ARCHIVO_PACIENTES', 'ID_ARCHIVO', idE, { DESEGRESO_JSON: '' });
eq('la lista no lo ofrece', S.obtenerArchivados({}).data[0].deshacible, false);
const fE = foto();
const rE = reg(S.desegresarPaciente({ idArchivo: idE, motivo: 'egreso viejo' }, CTX));
si('rechazo con mensaje de rescate manual', !rE.ok && /rescate manual/.test(rE.error || ''), rE.error);
si('nada cambió', foto() === fE);
const rM = reg(S.desegresarPaciente({ idArchivo: idE, motivo: 'abc' }, CTX));
si('motivo corto → rechazo', !rM.ok && rM.codigo === 'VALIDACION', rM.error);

/* ══ f · Privacidad ════════════════════════════════════════════════════ */
console.log('\nf · ni nombre ni RUT en mensajes ni en la auditoría');
// Se vuelve a correr la ida y vuelta para tener su AUDIT_LOG completo.
reset();
const pidF = internar('3', NOMBRE, RUT);
const idF = alta('3');
reg(S.desegresarPaciente({ idArchivo: idF, motivo: 'revision de privacidad', idCama: '3', patientId: pidF }, CTX));
const textos = MENSAJES.concat(S.repoLeerTodos('AUDIT_LOG').map(a => String(a.RESUMEN)));
const fuga = textos.filter(t => [NOMBRE, NOMBRE2, RUT, RUT2, '11111111', '22222222', 'Zzprueba', 'Yyprueba'].some(x => t.includes(x)));
si('ningún texto lleva nombre/RUT sintético (' + textos.length + ' revisados)', fuga.length === 0, fuga.join(' | ').slice(0, 200));

/* ══ h · Instantánea sobre el tope ═════════════════════════════════════ */
console.log('\nh · instantánea que no cabe en una celda: el alta sale igual, sin foto');
reset();
const pidH = internar('3', NOMBRE, RUT);
S.repoActualizar('CAMAS_ESTADO', 'ID_CAMA', '3', { TEXTO_EVO_DIA: 'x'.repeat(49000) });
const auditH = n('AUDIT_LOG');
const rH = S.darAltaPaciente({ idCama: '3', motivoEgreso: 'Traslado a sala', destinoEgreso: 'Medicina', firmaKine: 'KSINT' }, CTX);
si('el ALTA responde ok aunque la foto no quepa', rH.ok, rH.ok ? '' : rH.error);
const archH = rH.ok ? S.repoBuscarPorId('ARCHIVO_PACIENTES', 'ID_ARCHIVO', rH.data.idArchivo) : null;
si('la fila de archivo existe', !!archH);
eq('…con DESEGRESO_JSON vacío («sin foto»)', archH && archH.DESEGRESO_JSON, '');
eq('la cama quedó libre (alta completa)', S.repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', '3').OCUPADA, false);
eq('la lista NO lo ofrece como deshacible', (S.obtenerArchivados({}).data[0] || {}).deshacible, false);
const sinFoto = S.repoLeerTodos('AUDIT_LOG').slice(auditH).filter(t => t.ACCION === 'ALTA_SIN_FOTO');
si('AUDIT_LOG trae ALTA_SIN_FOTO que nombra la cama y dice que no se podrá deshacer',
  sinFoto.length === 1 && /cama 3/.test(sinFoto[0].RESUMEN) && /NO se podrá deshacer/.test(sinFoto[0].RESUMEN), JSON.stringify(sinFoto.map(t => t.RESUMEN)));
const rH2 = rH.ok ? reg(S.desegresarPaciente({ idArchivo: rH.data.idArchivo, motivo: 'intento sin foto', idCama: '3', patientId: pidH }, CTX)) : { ok: true };
si('deshacerlo → rechazo con rescate manual', !rH2.ok && /rescate manual/.test(rH2.error || ''), rH2.error);
// Una foto que SÍ cabe sigue guardándose (el tope no apaga la función).
reset();
internar('3', NOMBRE, RUT);
S.repoActualizar('CAMAS_ESTADO', 'ID_CAMA', '3', { TEXTO_EVO_DIA: 'x'.repeat(30000) });
const idH3 = alta('3');
si('foto grande pero bajo el tope → se guarda', String((S.repoBuscarPorId('ARCHIVO_PACIENTES', 'ID_ARCHIVO', idH3) || {}).DESEGRESO_JSON || '').length > 30000);

/* ══ i · Instantánea sin NOMBRE ni RUT ══════════════════════════════════ */
console.log('\ni · la foto no duplica la identidad y el desegreso la devuelve igual');
reset();
const pidI = internar('5', NOMBRE, RUT);
const camaI = filaCama('5');
const idI = alta('5');
const fotoI = String((S.repoBuscarPorId('ARCHIVO_PACIENTES', 'ID_ARCHIVO', idI) || {}).DESEGRESO_JSON || '');
let instI = {}; try { instI = JSON.parse(fotoI); } catch (e) {}
si('la foto tiene cama pero sin claves NOMBRE/RUT', !!instI.cama && !('NOMBRE' in instI.cama) && !('RUT' in instI.cama), Object.keys(instI.cama || {}).filter(k => /NOMBRE|RUT/.test(k)).join(','));
si('el texto de la foto no contiene nombre ni RUT', !fotoI.includes(NOMBRE) && !fotoI.includes(RUT) && !fotoI.includes('11111111'));
const rI = reg(S.desegresarPaciente({ idArchivo: idI, motivo: 'alta a la cama equivocada', idCama: '5', patientId: pidI }, CTX));
si('desegreso ok', rI.ok, rI.ok ? '' : rI.error);
const cI = S.repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', '5');
eq('NOMBRE vuelve a la cama', cI.NOMBRE, NOMBRE);
eq('RUT vuelve a la cama', cI.RUT, RUT);
eq('fila de la cama idéntica a antes del alta', filaCama('5'), camaI);

/* ══ j · Corte a medias + reintento ════════════════════════════════════ */
console.log('\nj · un desegreso cortado a medias se repara al reintentar, sin doble conteo');
['EVOLUCIONES_ARCHIVO', 'TIMELINE', 'ARCHIVO_PACIENTES'].forEach(hojaCorte => {
  reset();
  const pidJ = internar('8', NOMBRE, RUT);
  const camaJ = filaCama('8');
  const evosJ = JSON.stringify(HOJAS.EVOLUCIONES.filas);
  const idJ = alta('8');
  FALLA = { hoja: hojaCorte };
  const r1 = S.desegresarPaciente({ idArchivo: idJ, motivo: 'alta a la cama equivocada', idCama: '8', patientId: pidJ }, CTX);
  si('[' + hojaCorte + '] la 1ª llamada se corta (fallo simulado)', !r1.ok && FALLA === null, JSON.stringify(r1).slice(0, 120));
  FALLA = null;
  const r2 = reg(S.desegresarPaciente({ idArchivo: idJ, motivo: 'alta a la cama equivocada', idCama: '8', patientId: pidJ }, CTX));
  si('[' + hojaCorte + '] el reintento responde ok y NO como «ya revertido»', r2.ok && !r2.data.yaRevertido, JSON.stringify(r2).slice(0, 160));
  eq('[' + hojaCorte + '] sin fila en ARCHIVO_PACIENTES', n('ARCHIVO_PACIENTES'), 0);
  eq('[' + hojaCorte + '] sin hito de egreso', S.repoLeerTodos('TIMELINE').filter(h => h.TIPO === 'egreso').length, 0);
  eq('[' + hojaCorte + '] cada evolución UNA vez en la hoja viva', JSON.stringify(HOJAS.EVOLUCIONES.filas), evosJ);
  eq('[' + hojaCorte + '] nada quedó en EVOLUCIONES_ARCHIVO', n('EVOLUCIONES_ARCHIVO'), 0);
  eq('[' + hojaCorte + '] cama idéntica a antes del alta', filaCama('8'), camaJ);
  const r3 = reg(S.desegresarPaciente({ idArchivo: idJ, motivo: 'alta a la cama equivocada', idCama: '8', patientId: pidJ }, CTX));
  si('[' + hojaCorte + '] un 3er clic ya es «ya revertido»', r3.ok && r3.data.yaRevertido === true);
});

/* ══ g · Front: el botón sigue a `deshacible === true` y nada más ═════════ */
// Se ejecutan arcRender y arcDeshacer REALES de v2/index.html en un vm con
// dobles mínimos ($, uiConfirm, gs, toast). Propiedad: hay botón en una fila
// si y solo si deshacible es exactamente true (no 'true', ni 1, ni ausente),
// el clic no abre el detalle (stopPropagation), se apaga al primer clic y
// manda {idArchivo, idCama, patientId, motivo}; con error se vuelve a encender.
console.log('\ng · front: botón «Deshacer egreso» en la lista de archivados');
{
  const vm = require('vm');
  const html = fs.readFileSync(path.join(v2dir, 'index.html'), 'utf8');
  const fnSrc = n => {
    const m = html.match(new RegExp('(?:async )?function ' + n + '\\('));
    if (!m) return '';
    const fin = html.indexOf('\n}\n', m.index);
    return fin < 0 ? '' : html.slice(m.index, fin + 2);
  };
  const srcR = fnSrc('arcRender'), srcD = fnSrc('arcDeshacer');
  si('arcRender y arcDeshacer existen en index.html', !!srcR && !!srcD);
  const DOM = {};
  const el = id => (DOM[id] = DOM[id] || { innerHTML: '', value: '', focus() {} });
  const LLAM = { gs: [], toast: [], recargar: 0, arcCargar: 0, confirm: [] };
  let respConfirm = true, motivoTxt = '', gsModo = 'pendiente', gsPend = null;
  const ctxF = {
    $: el, v: () => '', ARC_VIEW: [], setTimeout: f => f(),
    _arcF: s => s ? String(s).slice(0, 10).split('-').reverse().join('-') : '—',
    toast: m => LLAM.toast.push(m), recargar: () => LLAM.recargar++, arcCargar: () => LLAM.arcCargar++,
    uiConfirm: o => { LLAM.confirm.push(o); el('desegMotivo').value = motivoTxt; return Promise.resolve(respConfirm); },
    gs: (acc, d, okf, failf) => { LLAM.gs.push({ acc, d }); gsPend = { okf, failf }; },
  };
  vm.createContext(ctxF);
  vm.runInContext(srcR + '\n' + srcD + '\n;this.arcRender=arcRender;this.arcDeshacer=arcDeshacer;', ctxF);
  const fila = (k, desh) => ({ id: 'ARCH_' + k, cama: String(k), patientId: 'PID_' + k, nombre: NOMBRE, cod: 'C' + k, fEgreso: '2026-10-03', deshacible: desh });
  const casos = [true, false, 'true', 1, undefined, null, true];
  ctxF.ARC_VIEW = casos.map((d, k) => fila(k + 1, d));
  ctxF.arcRender();
  const filasHtml = el('arcBody').innerHTML.split('<tr onclick=').slice(1);
  const conBoton = filasHtml.map(h => /arcDeshacer\(/.test(h));
  eq('filas con botón = filas con deshacible===true', JSON.stringify(conBoton), JSON.stringify(casos.map(d => d === true)));
  si('todo botón corta la propagación al detalle', filasHtml.filter(h => /arcDeshacer\(/.test(h)).every(h => /event\.stopPropagation\(\);arcDeshacer\(/.test(h)));

  const tick = () => new Promise(r => setImmediate(r));
  (async () => {
    // Flujo feliz + doble clic.
    const btn = { disabled: false, textContent: '' };
    motivoTxt = 'egreso en cama equivocada'; respConfirm = true;
    const p1 = ctxF.arcDeshacer(0, btn); const p2 = ctxF.arcDeshacer(0, btn);
    await p1; await p2; await tick();
    eq('doble clic → un solo envío', LLAM.gs.length, 1);
    si('el botón queda apagado mientras viaja', btn.disabled === true);
    const g0 = LLAM.gs[0] || { d: {} };
    eq('ruta', g0.acc, 'DESEGRESAR');
    eq('payload', JSON.stringify(g0.d), JSON.stringify({ idArchivo: 'ARCH_1', idCama: '1', patientId: 'PID_1', motivo: 'egreso en cama equivocada' }));
    const cf = LLAM.confirm[0] || {};
    const txtConf = String(cf.mensaje || '') + String(cf.detalle || '') + String(cf.titulo || '');
    si('la confirmación nombra la cama y no al paciente', /cama 1\b/.test(txtConf) && !txtConf.includes(NOMBRE) && !txtConf.includes(RUT));
    si('la confirmación advierte «no escriba nombre ni RUT»', /no escriba nombre ni RUT/i.test(txtConf));
    gsPend.okf({ evolucionesRestauradas: 2 });
    si('al responder: toast + recargar() + arcCargar()', LLAM.toast.length === 1 && LLAM.recargar === 1 && LLAM.arcCargar === 1);
    // Error → se vuelve a encender.
    const btn2 = { disabled: false, textContent: '' };
    await ctxF.arcDeshacer(6, btn2); gsPend.failf('La cama 7 está ocupada');
    si('con error el botón se rehabilita y avisa', btn2.disabled === false && /No se pudo/.test(LLAM.toast[LLAM.toast.length - 1] || ''));
    // Cancelar, motivo corto o fila no deshacible → nada viaja.
    const n0 = LLAM.gs.length;
    const btn3 = { disabled: false }; respConfirm = false; await ctxF.arcDeshacer(0, btn3);
    si('cancelar → no envía y re-enciende', LLAM.gs.length === n0 && btn3.disabled === false);
    const btn4 = { disabled: false }; respConfirm = true; motivoTxt = '  ab '; await ctxF.arcDeshacer(0, btn4);
    si('motivo vacío/corto → no envía', LLAM.gs.length === n0 && btn4.disabled === false);
    motivoTxt = 'motivo suficiente'; await ctxF.arcDeshacer(2, { disabled: false });
    si('fila con deshacible \'true\' (texto) → no envía', LLAM.gs.length === n0);

    console.log(fails.length ? `\n❌ ${fails.length} FALLOS: ${fails.join(' · ')}` : '\n✅ desegreso OK');
    process.exit(fails.length ? 1 : 0);
  })().catch(e => { console.log('❌ excepción en g: ' + e.message); process.exit(1); });
}
/* (el cierre con exit code vive dentro del bloque asíncrono de g) */
