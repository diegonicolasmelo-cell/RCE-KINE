/**
 * svc_movil_migracion.gs — Mudanza del celular al RCE (5-dic-2026, Diego: «un solo backend»; «se traen solo los
 * pacientes vigentes… después se deja de utilizar Kaptus»).
 *
 * MODO SIMPLE (Diego, 5-dic: «lo de las llaves puede esperar»): sin traer las llaves de Kaptus. Se crea una llave
 * nueva para los celulares con `movilNuevaLlaveApp()` y cada colega vuelve a crear su contraseña al primer ingreso
 * (la app ya lo pide sola). Si más adelante se quieren conservar las contraseñas, antes de migrar se corre
 * `exportarLlavesParaRce()` en Kaptus (deja la hoja temporal «_llaves_para_rce») y la migración las trae.
 *
 * Se corre UNA vez desde el editor del RCE, SIMULACRO primero:
 *   1. (Opcional) En Kaptus, `exportarLlavesParaRce()`.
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
  const llavesH = origen.getSheetByName('_llaves_para_rce');   // opcional (modo simple: no está)
  const llaves = {};
  if (llavesH) llavesH.getDataRange().getValues().forEach(function (f) { if (f[0]) llaves[String(f[0])] = String(f[1] || ''); });
  const conPimienta = !!llaves.PIN_PEPPER;
  res.llaves = Object.keys(llaves).filter(function (k) { return llaves[k]; });
  res.contrasenas = conPimienta ? 'se conservan' : 'cada colega crea la suya de nuevo al entrar';

  // Qué se copia de cada hoja: usuarios entera; lo clínico, solo de los vigentes; la referencia, más su fila de verificación.
  const plan = [
    ['usuarios', mov_HOJAS.USUARIOS, function () { return true; }, function (f) {
      // Sin la pimienta de Kaptus, sus contraseñas no sirven aquí: se dejan en blanco y la app pide crear una nueva.
      return conPimienta ? f : f.map(function (x, i) { return i === 1 || i === 2 ? '' : x; });
    }],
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
    const filas = datos.filter(p[2]);
    return { de: p[0], a: p[1], filas: p[3] ? filas.map(p[3]) : filas };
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
  if (llavesH) origen.deleteSheet(llavesH);   // la copia temporal de las llaves no queda dando vueltas
  const sinLlave = !props.getProperty('MOVIL_APP_TOKEN_HASH') && !props.getProperty('MOVIL_APP_TOKEN');
  mov_registrarAuditoria('', 'migracion_desde_kaptus', JSON.stringify(res));
  res.escrito = true;
  Logger.log('CONFIRMAR: ' + JSON.stringify(res) + (sinLlave ? '\nAhora corre movilNuevaLlaveApp() para la llave de los celulares.' : '\nAhora: entregar a los celulares el enlace de configuración con la dirección del RCE.'));
  return res;
}

/**
 * Llave nueva para los celulares (modo simple). La crea, guarda aquí solo su HUELLA y la muestra UNA vez en el
 * registro, con el enlace de configuración listo para completar. Volver a correrla cambia la llave: los celulares
 * configurados con la anterior dejan de entrar hasta recibir el enlace nuevo.
 */
function movilNuevaLlaveApp() {
  const llave = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  const props = PropertiesService.getScriptProperties();
  props.setProperty('MOVIL_APP_TOKEN_HASH', mov_sha256Hex(llave));
  props.deleteProperty('MOVIL_APP_TOKEN');
  // 6-dic-2026: desde el editor, ScriptApp.getService().getUrl() devuelve la dirección /dev (solo sirve al dueño): no
  // se usa. La dirección va escrita a mano: la /exec de la implementación vigente.
  Logger.log('Llave de los celulares (cópiala ahora, no se vuelve a mostrar y NO la compartas en chats ni capturas):\n' + llave +
    '\n\nEnlace para cada celular (reemplaza lo que va entre < >):\nhttps://<dirección de la app>/#config?u=<dirección /exec de la implementación vigente>&a=' + llave);
  mov_registrarAuditoria('', 'llave_app_nueva', '');
  return { ok: true };
}
