/**
 * importador_gases_django.gs — El Apps Script CHICO de los gases del laboratorio para la etapa Django
 * (10-dic-2026; encargo de Manuel §3.1, diseño de la mudanza 6.6 y 6.8, LEEME del servidor «Familia 2j»).
 *
 * ⚠️ NO se pega en el RCE. Es un proyecto de Apps Script APARTE, de la cuenta de Diego (la dueña de la carpeta
 * de Drive donde llegan los PDF). Hace solo esto:
 *   1. junta los PDF de la carpeta de entrada y después los de «sin emparejar» (a lo más 40, como el RCE);
 *   2. les saca el texto igual que hoy (copia como Documento de Google → texto plano → bota la copia);
 *   3. los manda a Django:  POST <GASES_URL>  { llave, informes: [{archivo, archivoId, texto | error}] };
 *   4. mueve cada PDF a la carpeta que Django le dice (archivos[].destino: «copiados», «sin emparejar» o '').
 * No lee ni escribe la planilla, no guarda el texto (trae nombre y RUT) y no lo escribe en el registro.
 *
 * Propiedades del script (Configuración del proyecto → Propiedades del script). NINGUNA va escrita en el código:
 *   GASES_URL       la dirección de la puerta de Django (la da Manuel; termina en /rce/gases)
 *   GASES_LLAVE     la llave del importador: Manuel la copia del archivo, Diego la pega. Nunca al chat ni al repo.
 *   GSA_CARPETA_ID  el ID de la carpeta de entrada: el MISMO que tiene hoy CONFIG.GSA_CARPETA_ID del RCE.
 *   GASES_ACTIVO    «1» para que corra. Sin eso no hace nada: se puede dejar instalado antes del corte.
 *
 * El día del corte:  el RCE queda en solo lectura (su importador de las 06:30 ya no corre) → poner
 * GASES_ACTIVO = 1 aquí. Vuelta atrás: GASES_ACTIVO vacío aquí y soloLecturaApagar() en el RCE.
 *
 * Desde el editor:  gasesInstalarDisparador() una vez · gasesProbarLlave() · gasesImportarAhora().
 */

var GASES_MAX_POR_CORRIDA = 40;
var GASES_TOPE_TEXTO = 50000;   // el tope de la puerta de Django (TOPE_TEXTO)
var GASES_SUB_COPIADOS = 'copiados';
var GASES_SUB_SIN = 'sin emparejar';

function _gasesProp(k) { return String(PropertiesService.getScriptProperties().getProperty(k) || '').trim(); }

/** El disparador diario de las 06:30 (como el del RCE). Se puede correr varias veces: no duplica. */
function gasesInstalarDisparador() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'gasesImportarDesdeDisparador') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('gasesImportarDesdeDisparador').timeBased().everyDays(1).atHour(6).nearMinute(30).create();
  Logger.log('⏰ Instalado: todos los días a las 06:30. Corre solo con GASES_ACTIVO = 1.');
}

function gasesImportarDesdeDisparador() {
  if (_gasesProp('GASES_ACTIVO') !== '1') return { ok: false, error: 'APAGADO' };
  return gasesImportar_();
}

/** A mano, desde el editor (también respeta GASES_ACTIVO). */
function gasesImportarAhora() {
  const r = gasesImportarDesdeDisparador();
  Logger.log(r.ok ? ('✅ ' + r.resumen) : ('❌ ' + r.error));
  return r;
}

/**
 * Comprueba la dirección y la llave SIN mandar ningún informe: la puerta revisa la llave antes que la lista.
 * «Faltan los informes» = la llave sirve. «Llave no válida» / «PUERTA_CERRADA» = hablar con Manuel.
 */
function gasesProbarLlave() {
  const r = _gasesPost({ llave: _gasesProp('GASES_LLAVE'), informes: [] });
  if (r.codigo === 'VALIDACION') Logger.log('✅ La dirección y la llave sirven (la puerta pidió informes, que es lo esperado).');
  else Logger.log('❌ ' + (r.error || 'sin respuesta') + (r.codigo ? ' (' + r.codigo + ')' : ''));
  return r;
}

function _gasesPost(cuerpo) {
  const url = _gasesProp('GASES_URL');
  if (!/^https:\/\//.test(url)) return { ok: false, error: 'Falta GASES_URL (https://…/rce/gases) en Propiedades del script.' };
  if (!cuerpo.llave) return { ok: false, error: 'Falta GASES_LLAVE en Propiedades del script.' };
  let resp;
  try {
    resp = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', payload: JSON.stringify(cuerpo),
      muteHttpExceptions: true, followRedirects: false });
  } catch (e) { return { ok: false, error: 'Sin conexión con Django: ' + String(e && e.message || e).slice(0, 120) }; }
  if (resp.getResponseCode() !== 200) return { ok: false, error: 'Django respondió HTTP ' + resp.getResponseCode() };
  try { return JSON.parse(resp.getContentText('UTF-8')); }
  catch (e) { return { ok: false, error: 'La respuesta de Django no es JSON.' }; }
}

function _gasesSub(carpeta, nombre) {
  const it = carpeta.getFoldersByName(nombre);
  return it.hasNext() ? it.next() : carpeta.createFolder(nombre);
}

/** El mismo camino que el RCE (svc_gsa.gs, _gsaTextoDePdf): sin servicios avanzados ni permisos nuevos. */
function _gasesTextoDePdf(file) {
  const token = ScriptApp.getOAuthToken();
  const r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(file.getId()) + '/copy', {
    method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({ name: 'tmp_gsa_' + file.getName(), mimeType: 'application/vnd.google-apps.document' }),
    muteHttpExceptions: true,
  });
  if (r.getResponseCode() >= 300) throw new Error('Drive no pudo convertir el PDF (' + r.getResponseCode() + ')');
  const docId = JSON.parse(r.getContentText()).id;
  try {
    const t = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(docId) + '/export?mimeType=text%2Fplain', {
      headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true,
    });
    if (t.getResponseCode() >= 300) throw new Error('Drive no pudo exportar el texto (' + t.getResponseCode() + ')');
    return t.getContentText('UTF-8');
  } finally {
    try { DriveApp.getFileById(docId).setTrashed(true); } catch (e) { /* la copia temporal no importa */ }
  }
}

function gasesImportar_() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { ok: false, error: 'Otra corrida en curso.' };
  try {
    const idCarpeta = _gasesProp('GSA_CARPETA_ID');
    if (!idCarpeta) return { ok: false, error: 'Falta GSA_CARPETA_ID en Propiedades del script.' };
    const carpeta = DriveApp.getFolderById(idCarpeta);
    const copiados = _gasesSub(carpeta, GASES_SUB_COPIADOS), sinEmp = _gasesSub(carpeta, GASES_SUB_SIN);
    // Primero la entrada y después «sin emparejar» (el reintento), como el RCE.
    const cola = [];
    [carpeta, sinEmp].forEach(function (c) {
      const it = c.getFilesByType(MimeType.PDF);
      while (it.hasNext() && cola.length < GASES_MAX_POR_CORRIDA) cola.push(it.next());
    });
    if (!cola.length) return { ok: true, resumen: 'sin PDF nuevos' };
    const porId = {};
    const informes = cola.map(function (f) {
      porId[f.getId()] = f;
      const base = { archivo: String(f.getName()).slice(0, 300), archivoId: f.getId() };
      try {
        const texto = _gasesTextoDePdf(f);
        if (texto.length > GASES_TOPE_TEXTO) return Object.assign(base, { error: 'El texto del PDF es demasiado largo para un informe de gases.' });
        return Object.assign(base, { texto: texto });
      } catch (e) { return Object.assign(base, { error: String(e && e.message || e).slice(0, 300) }); }
    });
    const r = _gasesPost({ llave: _gasesProp('GASES_LLAVE'), informes: informes });
    if (!r || r.ok !== true) return { ok: false, error: (r && r.error) || 'sin respuesta' };   // nada se mueve
    const d = r.data || {};
    let movidos = 0;
    (d.archivos || []).forEach(function (a) {
      const f = porId[String(a.archivoId)];
      const destino = a.destino === GASES_SUB_COPIADOS ? copiados : a.destino === GASES_SUB_SIN ? sinEmp : null;
      if (!f || !destino) return;
      const yaEsta = f.getParents().hasNext() && f.getParents().next().getId() === destino.getId();
      if (!yaEsta) { f.moveTo(destino); movidos++; }
    });
    // Al registro solo van cifras: los nombres de archivo y el texto pueden traer identidad.
    return { ok: true, resumen: (d.importados || []).length + ' importados · ' + (d.sinEmparejar || []).length +
      ' sin emparejar · ' + (d.repetidos || 0) + ' repetidos · ' + (d.errores || []).length + ' con error · ' + movidos + ' PDF movidos' };
  } finally { lock.releaseLock(); }
}
