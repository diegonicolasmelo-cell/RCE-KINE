// dotacion_hoja.js — La lista de firmas del RCE sale de la hoja KINESIOLOGOS
// (25-nov-2026, Diego: «aún no logro agregar a Escarlett Tabilo y ya agregué el
// correo y su nombre»). Hasta la 7.15 la lista vivía solo en el index: una fila
// nueva en la hoja no aparecía en ninguna parte.
//   1. Una firma nueva de la hoja aparece en las listas (antes de las de apoyo).
//   2. ACTIVO=FALSE la saca; el nombre de la hoja manda sobre el del index.
//   3. Sin la dotación (servidor antiguo) queda la lista del index tal cual.
// Datos FICTICIOS. Uso: node build/checks/dotacion_hoja.js
const { chromium } = require('playwright-core');
const path = require('path');
const IDX = path.resolve(__dirname, '..', '..', 'v2', 'index.html');

(async () => {
  const fails = [];
  const eq = (l, g, w) => { const ok = JSON.stringify(g) === JSON.stringify(w); console.log((ok ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g)); if (!ok) { fails.push(l); console.log('   esperado: ' + JSON.stringify(w)); } };
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => {
    window.google = { script: { run: { withSuccessHandler(ok) { return { withFailureHandler() { return {
      api(a) { setTimeout(() => ok({ ok: true, data: (a === 'GET_CONFIG_UI' ? { NUM_CAMAS: 12, BANNERS: {} } : []) }), 5); }
    }; } }; } } } };
  });
  await p.goto('file://' + IDX);
  await p.waitForTimeout(500);

  const r = await p.evaluate(() => {
    const antes = Turnos.ROSTER.map(x => x.f).join(',');
    Turnos.rosterAplicar([]);   // servidor antiguo: nada cambia
    const igual = Turnos.ROSTER.map(x => x.f).join(',') === antes;
    Turnos.rosterAplicar([
      { f: 'xyz', n: 'Persona Nueva Ficticia', t: 'Klga.', aux: false, activo: true },
      { f: 'MOW', n: 'Nombre Corregido Ficticio', t: '', aux: false, activo: true },
      { f: 'SOG', n: 'Quien Ya No Está', t: '', aux: false, activo: false },
    ]);
    const sel = document.createElement('select'); Turnos.fillFirmaSelect(sel, '');
    const iX = Turnos.ROSTER.findIndex(x => x.f === 'XYZ'), iAux = Turnos.ROSTER.findIndex(x => x.aux);
    return {
      igual, enLista: [...sel.options].some(o => o.value === 'XYZ' && /Persona Nueva Ficticia/.test(o.textContent)),
      antesDeApoyo: iX >= 0 && (iAux < 0 || iX < iAux), texto: Turnos.firmaTexto('XYZ'),
      mow: Turnos.firmaTexto('MOW'), sinSog: !Turnos.ROSTER.some(x => x.f === 'SOG'),
    };
  });
  eq('sin dotación del servidor, la lista del index queda igual', r.igual, true);
  eq('la firma nueva de la hoja aparece en la lista de firmas', r.enLista, true);
  eq('…antes de las de apoyo', r.antesDeApoyo, true);
  eq('…y firma el texto con su tratamiento', r.texto, 'Klga. Persona Nueva Ficticia');
  eq('el nombre de la hoja manda (y conserva el tratamiento del index)', r.mow, 'Klgo. Nombre Corregido Ficticio');
  eq('ACTIVO=FALSE la saca de la lista', r.sinSog, true);
  eq('el arranque aplica la dotación del GET_BOOT', /Turnos\.rosterAplicar\(b\.equipo\)/.test(require('fs').readFileSync(IDX, 'utf8')), true);
  eq('sin errores de página', errs, []);
  await b.close();
  if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
  console.log('\n✅ La dotación sale de la hoja KINESIOLOGOS');
})().catch(e => { console.error(e); process.exit(1); });
