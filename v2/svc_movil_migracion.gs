/**
 * svc_movil_migracion.gs — Mudanza del celular al RCE (5-dic-2026, Diego: «un solo backend»; «se traen solo los
 * pacientes vigentes… después se deja de utilizar Kaptus»).
 *
 * Se corre UNA vez desde el editor del RCE, SIMULACRO primero:
 *   1. En el proyecto de Kaptus, pegar y correr `exportarLlavesParaRce()` (archivo aparte de la entrega): deja sus
 *      llaves en una hoja temporal «_llaves_para_rce» de la planilla de Kaptus.
 *   2. Aquí, escribir el ID de la planilla de Kaptus en MOVIL_ID_PLANILLA_KAPTUS (abajo), guardar y correr
 *      `movilMigrarSIMULACRO()`. Lee y cuenta; no escribe nada.
 *   3. Correr `movilMigrarCONFIRMAR()`. Crea las hojas MOVIL_*, trae la dotación con sus contraseñas, las llaves y
 *      los registros de los pacientes VIGENTES (con su historial), y borra la hoja temporal de llaves de Kaptus.
 * Los celulares siguen usando su misma llave y sus mismas contraseñas: solo cambia la dirección.
 */
var MOVIL_ID_PLANILLA_KAPTUS = '';   // ← pegar aquí el ID de la planilla de Kaptus (lo que va entre /d/ y /edit en su enlace)

function movilMigrarSIMULACRO() { return _movilMigrar(false); }
function movilMigrarCONFIRMAR() { return _movilMigrar(true); }

/** Episodios VIGENTES de la planilla de Kaptus: su última versión dice activo. */
function _movilVigentes(hojaEp) {
  const ult = hojaEp.getLastRow();
  const filas = ult < 2 ? [] : hojaEp.getRange(2, 1, ult - 1, 4).getValues();
  const porId = {};
  filas.forEach(function (f) {
    let r = null; try { r = JSON.parse(f[3]); } catch (e) { r = null; }
    const id = String(f[1] || (r && r.episodioId) || (r && r.id) || '');
    if (!id || !r) return;
    const en = String(f[2] || '');
    if (!porId[id] || en >= porId[id].en) porId[id] = { en: en, activo: r.activo !== false };
  });
  const v = {};
  Object.keys(porId).forEach(function (id) { if (porId[id].activo) v[id] = true; });
  return v;
}

function _movilMigrar(escribir) {
  const id = String(MOVIL_ID_PLANILLA_KAPTUS || '').trim();
  if (!id) throw new Error('Escribe el ID de la planilla de Kaptus en MOVIL_ID_PLANILLA_KAPTUS, guarda y vuelve a correr.');
  const origen = SpreadsheetApp.openById(id);
  const hoja = function (n) { const h = origen.getSheetByName(n); if (!h) throw new Error('La planilla de Kaptus no tiene la hoja «' + n + '».'); return h; };
  const vig = _movilVigentes(hoja('episodios'));
  const res = { vigentes: Object.keys(vig).length, escrito: false };
  const llavesH = origen.getSheetByName('_llaves_para_rce');
  if (!llavesH) throw new Error('Falta la hoja «_llaves_para_rce»: corre primero exportarLlavesParaRce() en el proyecto de Kaptus.');
  const llaves = {};
  llavesH.getDataRange().getValues().forEach(function (f) { if (f[0]) llaves[String(f[0])] = String(f[1] || ''); });
  res.llaves = Object.keys(llaves).filter(function (k) { return llaves[k]; });

  // Qué se copia de cada hoja: usuarios entera; lo clínico, solo de los vigentes; la referencia, más su fila de verificación.
  const plan = [
    ['usuarios', mov_HOJAS.USUARIOS, function () { return true; }],
    ['episodios', mov_HOJAS.EPISODIOS, function (f) { return vig[String(f[1])]; }],
    ['controles', mov_HOJAS.CONTROLES, function (f) { return vig[String(f[1])]; }],
    ['eventos', mov_HOJAS.EVENTOS, function (f) { return vig[String(f[1])]; }],
    ['apk', mov_HOJAS.APK, function (f) { return vig[String(f[1])]; }],
    ['referencia', mov_HOJAS.REFERENCIA, function (f) { return vig[String(f[1])] || String(f[1]) === mov_ID_VERIFICACION_REFERENCIA; }],
    ['pendientes_rce', mov_HOJAS.PENDIENTES_RCE, function () { return true; }],
  ];
  const copias = plan.map(function (p) {
    const h = origen.getSheetByName(p[0]);
    if (!h || h.getLastRow() < 2) return { de: p[0], a: p[1], filas: [] };
    const datos = h.getRange(2, 1, h.getLastRow() - 1, h.getLastColumn()).getValues();
    return { de: p[0], a: p[1], filas: datos.filter(p[2]) };
  });
  copias.forEach(function (c) { res[c.a] = c.filas.length; });
  if (!escribir) { Logger.log('SIMULACRO (no se escribió nada): ' + JSON.stringify(res)); return res; }

  // Las llaves primero: inicializar crearía un PIN_PEPPER nuevo y las contraseñas dejarían de servir.
  const props = PropertiesService.getScriptProperties();
  ['APP_TOKEN_HASH', 'APP_TOKEN', 'STATION_TOKEN_HASH', 'STATION_TOKEN', 'PIN_PEPPER', 'DATOS_EPOCA', 'EPISODIOS_BORRADOS'].forEach(function (k) {
    if (llaves[k]) props.setProperty('MOVIL_' + k, llaves[k]);
  });
  mov_inicializarLibro();
  const destino = SpreadsheetApp.getActiveSpreadsheet();
  copias.forEach(function (c) {
    const h = destino.getSheetByName(c.a);
    if (h.getLastRow() > 1) throw new Error('La hoja ' + c.a + ' ya tiene datos: la migración ya se hizo. No se escribió nada más.');
    if (c.filas.length) h.getRange(2, 1, c.filas.length, c.filas[0].length).setValues(c.filas);
  });
  origen.deleteSheet(llavesH);   // la copia temporal de las llaves no queda dando vueltas
  mov_registrarAuditoria('', 'migracion_desde_kaptus', JSON.stringify(res));
  res.escrito = true;
  Logger.log('CONFIRMAR: ' + JSON.stringify(res) + '\nAhora: entregar a los celulares el enlace de configuración con la dirección del RCE.');
  return res;
}
