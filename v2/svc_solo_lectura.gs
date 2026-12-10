/**
 * svc_solo_lectura.gs — Interruptor de SOLO LECTURA para el día del corte a Django
 * (10-dic-2026; encargo de Manuel, diseño de la mudanza §7.1).
 *
 * Mientras está encendido:
 *  · la pantalla del PC sigue mostrando todo, pero ninguna acción que escribe pasa (responde «SOLO_LECTURA»
 *    con un mensaje claro). Pasan solo las lecturas (GET_*) y lo que no toca la planilla clínica.
 *  · el celular recibe «OCUPADO_REINTENTAR» en todo lo que escribe. La app ya lo trata como «reintentar
 *    después» y deja los registros en su cola (src/datos/sync.ts; verificado el 10-dic-2026).
 *    🔴 NO cambiar a «SOLO_LECTURA»: la app marca esos registros como BLOQUEADOS y no los vuelve a mandar.
 *  · la puerta de Pulse responde lo mismo, y el importador de gases de las 06:30 no corre.
 *  · el respaldo diario sigue (copia, no escribe en la planilla).
 *
 * Vive en Propiedades del script (no en CONFIG): encenderlo no escribe en la planilla y no depende de ella.
 * Se maneja SOLO desde el editor:  soloLecturaEncender() · soloLecturaApagar() · soloLecturaEstado().
 */

var _SOLO_LECTURA_PROP = 'RCE_SOLO_LECTURA';

/** ¿Está encendido? (una lectura de Propiedades; si falla, se sigue escribiendo como siempre). */
function rceSoloLectura() {
  try { return PropertiesService.getScriptProperties().getProperty(_SOLO_LECTURA_PROP) === '1'; }
  catch (e) { return false; }
}

/** Desde el editor, a la hora H del corte. */
function soloLecturaEncender() {
  PropertiesService.getScriptProperties().setProperty(_SOLO_LECTURA_PROP, '1');
  Logger.log('🔒 RCE en SOLO LECTURA desde ' + new Date() + '. El PC mira, el celular guarda en su cola. Para volver: soloLecturaApagar().');
}

/** Desde el editor: vuelve a escribir (corte abortado, o vuelta atrás a Apps Script). */
function soloLecturaApagar() {
  PropertiesService.getScriptProperties().deleteProperty(_SOLO_LECTURA_PROP);
  Logger.log('🔓 RCE escribe de nuevo desde ' + new Date() + '. Los celulares mandan su cola solos en el próximo intento.');
}

function soloLecturaEstado() {
  Logger.log(rceSoloLectura() ? '🔒 SOLO LECTURA encendido.' : '🔓 Normal: el RCE escribe.');
}

/** Acciones del PC que no escriben en la planilla clínica. Todo lo demás se frena. */
var _RCE_ACCIONES_LECTURA = {
  WHOAMI: true, COORD_ESTADO: true, COORD_ENTRAR: true, COORD_SALIR: true, COORD_FICHA: true,
  COORD_SUPERVISIONES: true, COORD_ANULADOS: true,
};
function _soloLecturaPermitePC(accion) {
  return /^GET_/.test(String(accion || '')) || _RCE_ACCIONES_LECTURA[accion] === true;
}

/** Acciones del celular que solo leen. */
var _MOV_ACCIONES_LECTURA = {
  login: true, entradaHuella: true, historias: true, inventario: true, examenes: true,
  pautaListar: true, auditoriaLeer: true,
};
function _soloLecturaPermiteMovil(accion) { return _MOV_ACCIONES_LECTURA[accion] === true; }

var _SOLO_LECTURA_MSG = '🔒 El RCE está en solo lectura por unos minutos (cambio de servidor). Puedes mirar todo, ' +
  'pero ahora no se guarda nada: anota lo que ibas a guardar y vuelve a intentarlo en un rato.';
