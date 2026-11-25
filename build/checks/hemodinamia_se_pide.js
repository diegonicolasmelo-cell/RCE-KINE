// hemodinamia_se_pide.js — 🫀 La hemodinamia se pide; ya no se afirma sola (25-nov-2026).
// Acuerdo 6.1 de KINE-RCE-NEXT, traído al RCE (Diego: «HDN pedir antes de avanzar»).
// Antes el estado nacía «Estable» y las DVA «Sin requerimientos», sin opción vacía, y los DOS motores
// de texto decían «si no viene estado, usa Estable»: una evolución que nadie revisó afirmaba
// «HDN estable s/DVA». Ahora:
//   1. Los dos campos nacen VACÍOS.
//   2. Sin ellos no se guarda, y el aviso lleva al campo.
//   3. Ni el texto del servidor ni el del navegador inventan la línea de HDN sin estado.
//   4. Una fila vieja con estado sigue narrándose igual.
// Uso: node build/checks/hemodinamia_se_pide.js
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');
const v2 = path.join(__dirname, '..', '..', 'v2');
const fails = [];
const eq = (l, g, w) => { const okk = JSON.stringify(g) === JSON.stringify(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g) + (okk ? '' : ' (esperado ' + JSON.stringify(w) + ')')); if (!okk) fails.push(l); };

console.log('1 · Servidor: sin estado no hay línea de HDN');
global.esVerdadero = x => x === true || x === 'TRUE' || x === 'true';
eval(fs.readFileSync(path.join(v2, 'dominio_texto.gs'), 'utf8'));
eq('sin HEMO_ESTADO no dice «HDN»', /HDN/.test(generarTextoEvolucion({ HEMO_DVA: '' })), false);
eq('una fila vieja con estado se narra igual', /HDN estable s\/DVA\./.test(generarTextoEvolucion({ HEMO_ESTADO: 'Estable', HEMO_DVA: 'Sin requerimientos' })), true);
eq('la presión del celular se narra con su PAM', /HDN estable s\/DVA, PA 118\/66 \(PAM 83\) mmHg\./.test(generarTextoEvolucion({ HEMO_ESTADO: 'Estable', HEMO_DVA: 'Sin requerimientos', HEMO_PA: '118/66 (83)' })), true);
eq('inestable con DVA, también', /HDN inestable c\/DVA en dosis medias/.test(generarTextoEvolucion({ HEMO_ESTADO: 'Inestable', HEMO_DVA: 'DVA dosis media' })), true);

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => {
    window.google = { script: { run: { withSuccessHandler(okF) { return { withFailureHandler() { return {
      api(a) { setTimeout(() => okF({ ok: true, data: (a === 'GET_CONFIG_UI' ? { NUM_CAMAS: 12, BANNERS: {} } : null) }), 5); }
    }; } }; } } } };
  });
  await p.goto('file://' + path.join(v2, 'index.html'));
  await p.waitForTimeout(500);
  const R = await p.evaluate(() => {
    const r = {};
    $('kf').reset(); $('cBed').value = '4'; $('cIng').value = 'false';
    $('ovl').classList.add('on'); $('sp').classList.add('on');
    r.nace = [v('fHEst'), v('fDVA')];
    r.textoSin = /HDN/.test(genTexto());
    const f = $('fFirma'); f.innerHTML = '<option value="KIN">KIN</option>'; f.value = 'KIN';
    $('fVA').value = 'TOT';
    const toasts = []; const _t = window.toast; window.toast = (m) => toasts.push(m);
    let viajes = 0; const _gs = window.gs; window.gs = () => { viajes++; };
    guardar();
    r.bloquea = [viajes, toasts.some((m) => /Falta el estado hemodinámico/.test(m)), document.activeElement && document.activeElement.id];
    $('fHEst').value = 'Estable'; toasts.length = 0; guardar();
    r.pideDva = toasts.some((m) => /Faltan las DVA/.test(m));
    $('fDVA').value = 'Sin requerimientos';
    r.textoCon = /HDN estable s\/DVA\./.test(genTexto());
    window.toast = _t; window.gs = _gs;
    return r;
  });
  console.log('\n2 · Navegador');
  eq('estado y DVA nacen vacíos', R.nace, ['', '']);
  eq('sin estado, el texto no dice «HDN»', R.textoSin, false);
  eq('sin estado no se guarda, lo dice y lleva al campo', R.bloquea, [0, true, 'fHEst']);
  eq('con estado y sin DVA, pide las DVA', R.pideDva, true);
  eq('con los dos, el texto lo narra', R.textoCon, true);
  eq('sin errores de página', errs, []);
  await b.close();
  if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
  console.log('\n✅ La hemodinamia se pide: todo en orden');
})().catch(e => { console.error(e); process.exit(1); });
