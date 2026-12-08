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

/**
 * El ID de la planilla de Kaptus: el escrito arriba, o el que quedó guardado la vez anterior (8-dic-2026: al pegar un
 * servicios.gs nuevo la variable vuelve a quedar vacía; la Propiedad del script no se pierde).
 */
function _movilIdPlanillaKaptus_() {
  const props = PropertiesService.getScriptProperties();
  const escrito = String(MOVIL_ID_PLANILLA_KAPTUS || '').trim();
  if (escrito) { props.setProperty('MOVIL_ID_PLANILLA_KAPTUS', escrito); return escrito; }
  const guardado = String(props.getProperty('MOVIL_ID_PLANILLA_KAPTUS') || '').trim();
  if (!guardado) throw new Error('Escribe el ID de la planilla de Kaptus en MOVIL_ID_PLANILLA_KAPTUS, guarda y vuelve a correr.');
  return guardado;
}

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
  const id = _movilIdPlanillaKaptus_();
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

/**
 * Lo que llegó a Kaptus DESPUÉS de la mudanza (6-dic-2026, Diego: «la sábana del paciente de la cama 10 llega hasta las
 * 1:31 y el último registro fue a las 4:30»): mientras algunos celulares seguían apuntando al servidor viejo, sus
 * registros quedaron en la planilla de Kaptus. Esto copia a las hojas MOVIL_* SOLO lo que falta (por identificador),
 * de los pacientes que están aquí o siguen vigentes allá. Se puede correr las veces que haga falta: no repite nada.
 * Usa el mismo MOVIL_ID_PLANILLA_KAPTUS y el permiso de planillas de la mudanza.
 */
function movilCompletarSIMULACRO() { return _movilCompletar(false); }
function movilCompletarCONFIRMAR() { return _movilCompletar(true); }

function _movilCompletar(escribir) {
  const id = _movilIdPlanillaKaptus_();
  const origen = SpreadsheetApp.openById(id);
  const destino = SpreadsheetApp.getActiveSpreadsheet();
  const epOrigen = origen.getSheetByName('episodios');
  if (!epOrigen) throw new Error('La planilla de Kaptus no tiene la hoja «episodios».');
  // Pacientes que valen: los que ya están en MOVIL_EPISODIOS y los vigentes de Kaptus (un ingreso nuevo allá).
  const vale = _movilVigentes(epOrigen);
  const epDest = destino.getSheetByName(mov_HOJAS.EPISODIOS);
  if (epDest && epDest.getLastRow() > 1) epDest.getRange(2, 2, epDest.getLastRow() - 1, 1).getValues().forEach(function (f) { if (f[0]) vale[String(f[0])] = true; });
  const res = { escrito: false };
  const plan = [['episodios', mov_HOJAS.EPISODIOS], ['controles', mov_HOJAS.CONTROLES], ['eventos', mov_HOJAS.EVENTOS], ['apk', mov_HOJAS.APK], ['referencia', mov_HOJAS.REFERENCIA]];
  const nuevos = plan.map(function (p) {
    const h = origen.getSheetByName(p[0]), d = destino.getSheetByName(p[1]);
    if (!h || !d || h.getLastRow() < 2) return { a: p[1], d: d, filas: [] };
    const ya = {};
    if (d.getLastRow() > 1) d.getRange(2, 1, d.getLastRow() - 1, 1).getValues().forEach(function (f) { ya[String(f[0])] = true; });
    const filas = h.getRange(2, 1, h.getLastRow() - 1, h.getLastColumn()).getValues()
      .filter(function (f) { return f[0] && !ya[String(f[0])] && vale[String(f[1])]; });
    return { a: p[1], d: d, filas: filas };
  });
  // 8-dic-2026 (Diego: «arma la rutina para traer los controles del servidor viejo»):
  //  · lo de una estadía que ya se unió en 🔐 COORDINACIÓN entra directo a la estadía que quedó;
  //  · controles, eventos y APK entran con la columna de fecha = AHORA (el JSON guarda su hora verdadera): los
  //    celulares bajan solo lo de las últimas 24 h según esa columna, y un control viejo con su fecha original no
  //    les llegaría nunca. Las versiones del episodio conservan su fecha: con ella se decide cuál es la última.
  const mapa = movilMapaReasignados_();
  const ahora = new Date().toISOString();
  nuevos.forEach(function (x) {
    x.filas = x.filas.map(function (f) {
      const g = f.slice();
      const a = mapa[String(g[1] || '')];
      if (a) {
        if (x.a === mov_HOJAS.EPISODIOS) return null;
        g[1] = a;
        try { const j = JSON.parse(g[3]); j.episodioId = a; g[3] = JSON.stringify(j); } catch (e) { /* fila sin JSON: va igual */ }
      }
      if (x.a !== mov_HOJAS.EPISODIOS && x.a !== mov_HOJAS.REFERENCIA) g[2] = ahora;
      return g;
    }).filter(function (f) { return f; });
  });
  nuevos.forEach(function (x) { res[x.a] = x.filas.length; });
  if (!escribir) { Logger.log('SIMULACRO (no se escribió nada): ' + JSON.stringify(res)); return res; }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('El servidor está ocupado: vuelve a correrlo en un minuto.');
  try {
    nuevos.forEach(function (x) {
      if (!x.filas.length) return;
      const ancho = Math.min(x.filas[0].length, Math.max(4, x.d.getLastColumn()));
      x.d.getRange(x.d.getLastRow() + 1, 1, x.filas.length, ancho).setValues(x.filas.map(function (f) { return f.slice(0, ancho); }));
    });
  } finally { lock.releaseLock(); }
  res.escrito = true;   // 8-dic-2026: antes se anotaba en la auditoría con «escrito:false» aunque sí se escribió
  mov_registrarAuditoria('', 'completar_desde_kaptus', JSON.stringify(res));
  Logger.log('CONFIRMAR: ' + JSON.stringify(res) + '\nLos celulares lo bajan en su próxima sincronización. A la sábana del RCE ya había llegado desde el servidor viejo.');
  return res;
}

/**
 * ¿El RCE sigue rechazando lo que manda el celular? (8-dic-2026, Diego: «cómo saber ahora si se corrigió lo
 * del rce_rechazo»). SOLO LECTURA. Lee MOVIL_AUDITORIA (las filas «rce_rechazo»), cuenta por motivo y por
 * hora, dice cuándo fue el ÚLTIMO de cada motivo, y si cada id rechazado terminó entrando igual al RCE (el
 * relleno de los celulares lo reenvía) o sigue afuera.
 *   revisarRechazosRce()       → últimas 48 h
 *   revisarRechazosRce(6)      → últimas 6 h (p. ej., desde que se publicó)
 * Cómo leerlo: si después de la hora en que se publicó la versión ya no aparece ANTES_DEL_INGRESO, quedó
 * corregido. CAMA_VACIA (control de una cama que el RCE tiene libre) y PACIENTE_YA_NO_ESTA (de un
 * paciente ya egresado) son rechazos legítimos: avisan que algo no calza, no son el error de la hora.
 */
function revisarRechazosRce(horas) {
  var h = Number(horas) > 0 ? Number(horas) : 48;
  var desde = new Date(Date.now() - h * 3600 * 1000);
  var tz = Session.getScriptTimeZone();
  var loc = function (d) { return Utilities.formatDate(d, tz, 'yyyy-MM-dd HH:mm'); };
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(mov_HOJAS.AUDITORIA);
  if (!hoja || hoja.getLastRow() < 2) { Logger.log('No hay auditoría del celular (MOVIL_AUDITORIA vacía).'); return null; }
  var filas = hoja.getRange(2, 1, hoja.getLastRow() - 1, 4).getValues();
  var porMotivo = {}, porHora = {}, ids = {}, envios = 0;
  filas.forEach(function (f) {
    if (String(f[2]) !== 'rce_rechazo') return;
    var d = f[0] instanceof Date ? f[0] : new Date(String(f[0]));
    if (isNaN(d.getTime()) || d < desde) return;
    var lista = [];
    try { lista = JSON.parse(String(f[3] || '[]')); } catch (e) {
      // La auditoría corta el detalle a 4000 caracteres: si el JSON quedó trunco, se rescata pieza por pieza.
      lista = []; var re = /"id":"([^"]+)","motivo":"([^"]+)"/g, mm;
      while ((mm = re.exec(String(f[3] || ''))) !== null) lista.push({ id: mm[1], motivo: mm[2] });
    }
    envios++;
    lista.forEach(function (x) {
      if (!x || !x.id) return;
      var m = String(x.motivo || '?');
      var pm = porMotivo[m] || (porMotivo[m] = { total: 0, ultimo: null });
      pm.total++; if (!pm.ultimo || d > pm.ultimo) pm.ultimo = d;
      var hk = loc(d).slice(0, 13) + ':00';
      porHora[hk] = porHora[hk] || {}; porHora[hk][m] = (porHora[hk][m] || 0) + 1;
      ids[String(x.id)] = m;
    });
  });
  var enRce = {};
  try { repoLeerTodos('KAPTUS_CONTROLES').forEach(function (r) { enRce[String(r.ID_CONTROL)] = true; }); } catch (e) { /* sin hoja */ }
  try { repoLeerTodos('KAPTUS_EVENTOS').forEach(function (r) { enRce[String(r.ID_EVENTO)] = true; }); } catch (e) { /* sin hoja */ }
  var afuera = {};
  Object.keys(ids).forEach(function (id) { if (!enRce[id]) { var m = ids[id]; afuera[m] = (afuera[m] || 0) + 1; } });

  var L = ['🔎 RECHAZOS DEL RCE · últimas ' + h + ' h (desde ' + loc(desde) + ', ahora ' + loc(new Date()) + ')', ''];
  var motivos = Object.keys(porMotivo);
  if (!motivos.length) {
    L.push('✅ Ningún rechazo en este período.');
  } else {
    L.push('POR MOTIVO (registros distintos rechazados · último · cuántos siguen sin entrar al RCE):');
    motivos.sort().forEach(function (m) {
      var distintos = Object.keys(ids).filter(function (id) { return ids[id] === m; }).length;
      L.push('  · ' + m + ': ' + distintos + ' · último ' + loc(porMotivo[m].ultimo) + ' · ' + (afuera[m] || 0) + ' siguen afuera');
    });
    L.push('', 'POR HORA (para ver si paró después de publicar):');
    Object.keys(porHora).sort().forEach(function (k) {
      L.push('  ' + k + '  ' + Object.keys(porHora[k]).map(function (m) { return m + '×' + porHora[k][m]; }).join('  '));
    });
    L.push('', '(' + envios + ' envíos con algún rechazo. Un mismo registro puede repetirse si un celular lo reenvió.)');
    if (porMotivo.ANTES_DEL_INGRESO) {
      L.push('', 'ANTES_DEL_INGRESO: si el último es ANTERIOR a la hora en que se publicó la 7.20, quedó corregido.');
    }
  }
  Logger.log(L.join('\n'));
  return { porMotivo: porMotivo, afuera: afuera };
}
