/**
 * infra_auth.gs — Identidad y autorización (Google Sign-In, D1b).
 *
 * El frontend obtiene un ID token (JWT) vía Google Identity Services y lo
 * envía en cada request. Aquí se VERIFICA contra Google (endpoint tokeninfo),
 * se comprueba que el `aud` sea nuestro OAUTH_CLIENT_ID y que el email esté
 * verificado, y se resuelve la firma clínica (1:1) desde KINESIOLOGOS.
 *
 * Con cuentas personales `Session.getActiveUser()` no es fiable; por eso NO se usa.
 */

/**
 * Verifica un ID token de GIS. Devuelve {email, name, exp} si es válido, o null.
 * Cachea el resultado hasta poco antes de expirar para no re-verificar cada request.
 */
function verificarToken(idToken) {
  if (!idToken) return null;
  const cache = CacheService.getScriptCache();
  const ckey = 'gis_' + Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idToken));
  const hit = cache.get(ckey);
  if (hit) return JSON.parse(hit);

  const url = 'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken);
  let resp;
  try { resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true }); }
  catch (e) { console.warn('verificarToken fetch:', e.message); return null; }
  if (resp.getResponseCode() !== 200) return null;

  let c;
  try { c = JSON.parse(resp.getContentText()); } catch (e) { return null; }

  const clientId = configVal('OAUTH_CLIENT_ID');
  if (!clientId || String(c.aud) !== String(clientId)) return null;
  if (String(c.email_verified) !== 'true' && c.email_verified !== true) return null;
  if (!c.email) return null;

  const claims = { email: String(c.email).toLowerCase(), name: c.name || '', exp: parseInt(c.exp) || 0 };
  const ttl = Math.max(0, Math.min(3600, claims.exp - Math.floor(Date.now() / 1000) - 30));
  if (ttl > 10) cache.put(ckey, JSON.stringify(claims), ttl);
  return claims;
}

/**
 * Firma clínica activa asociada a un email (1:1), o null.
 *
 * Con caché corto (ago-2026, Ola 4): en producción CADA llamada autenticada
 * —cada apertura de paciente, cada guardado, cada refresco del grid— bajaba
 * la hoja KINESIOLOGOS para resolver la misma firma. La lista del staff es
 * configuración (como CONFIG/CATALOGOS), no dato clínico, y cambia un puñado
 * de veces al año; se cachea 5 minutos POR EMAIL.
 *
 * El costo del trade-off, dicho entero: desactivar a un kinesiólogo en la
 * hoja tarda hasta 5 min en propagarse al bloqueo de escritura (su firma
 * sigue resolviendo desde el caché). Solo se cachea el HALLAZGO — un email
 * sin firma se re-consulta siempre, así que dar de alta a alguien nuevo
 * funciona al instante.
 */
var _FIRMA_CACHE_TTL = 300;   // segundos
function firmaDeEmail(email) {
  if (!email) return null;
  const mail = String(email).toLowerCase();
  let cache = null;
  try {
    cache = CacheService.getScriptCache();
    const hit = cache.get('firma_' + mail);
    if (hit) return hit;
  } catch (e) { /* sin caché se resuelve igual, solo más lento */ }
  const kines = repoLeerTodos('KINESIOLOGOS', 'EMAIL', mail)
    .filter(k => esVerdadero(k.ACTIVO));
  const firma = kines.length ? String(kines[0].FIRMA) : null;
  if (firma && cache) {
    try { cache.put('firma_' + mail, firma, _FIRMA_CACHE_TTL); } catch (e) {}
  }
  return firma;
}

/**
 * Autoriza una acción de escritura.
 * @param {string} idToken        token GIS enviado por el cliente
 * @param {string} [firmaDeclarada]  firma que el formulario quiere estampar
 * @return {{ok:true,email,firma,nombre} | {ok:false,error,codigo}}
 */
function autorizar(idToken, firmaDeclarada) {
  // ── MODO DESARROLLO ──────────────────────────────────────────────
  // Permite construir/probar la app SIN que GIS funcione todavía.
  // Se activa con CONFIG.AUTH_DEV_MODE = TRUE. ⚠️ Poner FALSE en producción.
  if (esVerdadero(configVal('AUTH_DEV_MODE'))) {
    // Modo prueba: entra cualquiera. Se respeta la firma que cada kinesiólogo
    // declara (para que su evolución quede firmada con SU sigla); si no declara
    // ninguna, cae a AUTH_DEV_FIRMA y luego a 'DEV'.
    const firmaDev = (firmaDeclarada && String(firmaDeclarada).trim()) || configVal('AUTH_DEV_FIRMA') || 'DEV';
    console.warn('AUTH_DEV_MODE activo — identidad simulada: ' + firmaDev);
    return { ok: true, email: 'dev@local', firma: String(firmaDev), nombre: 'Modo prueba', dev: true };
  }
  // ── PRODUCCIÓN (GIS real) ────────────────────────────────────────
  const claims = verificarToken(idToken);
  if (!claims) return { ok: false, error: 'Sesión no válida. Inicia sesión con Google.', codigo: ERR.NO_AUTORIZADO };

  const firma = firmaDeEmail(claims.email);
  if (!firma) return { ok: false, error: 'Tu correo (' + claims.email + ') no está registrado como kinesiólogo.', codigo: ERR.NO_AUTORIZADO };

  const decl = firmaDeclarada ? String(firmaDeclarada).trim() : '';
  if (decl && decl !== firma) {
    return { ok: false, error: 'No puedes firmar como ' + decl + ': tu firma es ' + firma + '.', codigo: ERR.NO_AUTORIZADO };
  }
  return { ok: true, email: claims.email, firma: firma, nombre: claims.name };
}

/* ═══════════════════════════════════════════════════════════════════════
 * CIERRE DE FUNCIONES SUELTAS (PRD de acceso, paso 0b · nov-2026)
 *
 * En Apps Script, `google.script.run.<nombre>()` puede llamar a CUALQUIER
 * función global cuyo nombre no termine en «_». Con la app abierta a
 * cualquiera, eso dejaba 200+ funciones (lecturas completas, resets,
 * mantenimiento) a un clic de la consola del navegador, saltándose `api`.
 *
 * Aquí, al terminar de cargar cada archivo, cada función global queda
 * envuelta en una guardia: la PRIMERA llamada de una ejecución solo entra
 * si es una puerta de la lista (`api`, `doGet`, los disparadores…) o si
 * quien ejecuta es el dueño del proyecto (el editor). Una vez dentro, las
 * llamadas internas pasan sin costo.
 *
 * Interruptor de emergencia: poner RCE_CERRAR_FUNCIONES = false y guardar.
 * En el simulador de pruebas (sin ScriptApp) no hace nada.
 * ═══════════════════════════════════════════════════════════════════════ */
var RCE_CERRAR_FUNCIONES = true;
var _RCE_ENTRADA_LIBRE_ = {
  api: 1, doGet: 1, doPost: 1,
  backupDiario: 1, gsaImportarDesdeTrigger: 1,
  onOpen: 1, onEdit: 1, onInstall: 1
};
var _rceDentro_ = false;

function _esDuenoDelProyecto_() {
  try {
    var activo = Session.getActiveUser().getEmail();
    return !!activo && activo === Session.getEffectiveUser().getEmail();
  } catch (e) { return false; }
}

function _protegerFunciones_(g) {
  g = g || (typeof globalThis !== 'undefined' ? globalThis : this);
  if (!RCE_CERRAR_FUNCIONES) return 0;
  if (typeof ScriptApp === 'undefined' || !ScriptApp || typeof ScriptApp.getScriptId !== 'function') return 0;
  var n = 0;
  Object.keys(g).forEach(function (nombre) {
    var f = g[nombre];
    if (typeof f !== 'function' || /_$/.test(nombre) || f.__rceProtegida) return;
    var libre = !!_RCE_ENTRADA_LIBRE_[nombre];
    var envuelta = function () {
      if (!_rceDentro_) {
        if (!libre && !_esDuenoDelProyecto_()) {
          throw new Error('Acceso denegado: «' + nombre + '» solo se ejecuta desde el editor.');
        }
        _rceDentro_ = true;
      }
      return f.apply(this, arguments);
    };
    envuelta.__rceProtegida = true;
    try { g[nombre] = envuelta; n++; } catch (e) { /* propiedad no escribible: se deja */ }
  });
  return n;
}

// Cierre de funciones sueltas (ver infra_auth.gs). Debe ser la última línea.
if (typeof _protegerFunciones_ === 'function') _protegerFunciones_();
