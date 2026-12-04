/**
 * webapp.gs — Punto de entrada único de la Web App.
 * doGet sirve la app (index). Con ?page=spike sirve el spike de GIS.
 */
function doGet(e) {
  // La PWA móvil de Kaptus comparte este Apps Script, pero recibe JSON y no el
  // HTML de la estación. El canal explícito evita confundir su GET con RCE.
  if (e && e.parameter && e.parameter.canal === 'kaptus-movil-v2') {
    let r;
    try { r = KaptusNativo.procesarGet(e.parameter); }
    catch (x) { console.error('Kaptus GET', x); r = { ok: false, error: 'ERROR_INTERNO' }; }
    return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
  }
  const page = (e && e.parameter && e.parameter.page) || '';
  if (page === 'spike') return _paginaSpike();
  // v2.1: index se sirve como ARCHIVO PLANO (sin plantilla ni scriptlets).
  // La compilación de plantillas demostró romper el arranque en el bootstrap
  // de Google (/dev): el OAUTH_CLIENT_ID ahora se pide en runtime con la
  // acción pública GET_LOGIN_INFO, así el HTML viaja intacto byte a byte.
  // Los meta de web-app permiten que «Agregar a pantalla de inicio» abra la
  // plataforma a pantalla completa, como una app instalada (versión móvil).
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('RCE-KINE · UCI')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
    .addMetaTag('mobile-web-app-capable', 'yes')
    .addMetaTag('apple-mobile-web-app-capable', 'yes');
}

/**
 * doPost — la puerta de Pulse (etapa 1 de la fusión, P02 del PRD padre).
 * Solo la usa Pulse: la app de RCE-KINE entra por google.script.run y no pasa
 * por aquí. Con CONFIG.PULSE_ACTIVO en FALSE responde «PUERTA_CERRADA» y nada
 * más. El detalle está en svc_pulse.gs y en docs/CONTRATO_PUERTA_PULSE.md.
 */
function doPost(e) {
  return pulsePuerta(e);
}
