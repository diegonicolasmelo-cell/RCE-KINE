// dosis_numericas.js — Las bombas con su dosis numérica en los tres lugares (9-dic-2026).
// Diego: «no quiero que aparezca dosis media, alta, baja; solo la dosis numérica» y «todo cambio clínico va
// al celular, al RCE y al texto». Skill: .claude/skills/dato-clinico-completo.
//   1. El servidor acepta KAP_OTRAS_DETALLE (amiodarona, nitroglicerina, BNM) y la trata como bomba (último control).
//   2. La sábana tiene «Sedación · dosis», «DVA · dosis» y «Otras bombas», sin el escalón ni el nivel.
//   3. El texto (cliente y servidor, en paridad): «HDN estable con noradrenalina 0,1 mcg/kg/min y vasopresina…»,
//      «Nitroglicerina en BIC a 20 mcg/min», «Sedado con fentanilo 1,2 mcg/kg/h y propofol 2 mg/kg/h, SAS 3».
//   4. Ningún texto ni resumen dice «dosis baja/media/alta».
// Datos FICTICIOS. Uso: node build/checks/dosis_numericas.js
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');
const v2 = path.join(__dirname, '..', '..', 'v2');
const fails = [];
const eq = (l, g, w) => { const ok = JSON.stringify(g) === JSON.stringify(w); console.log((ok ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g) + (ok ? '' : ' (esperado ' + JSON.stringify(w) + ')')); if (!ok) fails.push(l); };
const leer = f => fs.readFileSync(path.join(v2, f), 'utf8');

console.log('1 · Servidor');
eq('svc_kaptus acepta KAP_OTRAS_DETALLE', /'KAP_OTRAS_DETALLE'/.test(leer('svc_kaptus.gs')), true);
eq('svc_evoluciones la trata como bomba (vale el último control)', /'KAP_SED_DETALLE', 'KAP_OTRAS_DETALLE', 'KAP_VIGILIA'\]\.forEach/.test(leer('svc_evoluciones.gs')), true);
global.esVerdadero = x => x === true || x === 'TRUE' || x === 'true';
eval(leer('dominio_texto.gs'));
const FIC = { SED_TIPO: 'Escalón 2', SED_SAS: '3', HEMO_ESTADO: 'Estable', HEMO_DVA: 'DVA dosis alta', HEMO_NUM_DVA: 2,
  KAP_SED_DETALLE: 'Fentanilo 1,2 mcg/kg/h (esc. 2) · Propofol 2 mg/kg/h', KAP_DVA_DETALLE: 'Noradrenalina 0,35 mcg/kg/min · Vasopresina 0,03 UI/min',
  KAP_OTRAS_DETALLE: 'Amiodarona 30 mg/h · Nitroglicerina 20 mcg/min' };
const tS = generarTextoEvolucion(FIC);
eq('servidor: sedación con dosis', /Sedado con fentanilo 1,2 mcg\/kg\/h y propofol 2 mg\/kg\/h, SAS 3\./.test(tS), true);
eq('servidor: HDN con cada droga', /HDN estable con noradrenalina 0,35 mcg\/kg\/min y vasopresina 0,03 UI\/min\./.test(tS), true);
eq('servidor: otras en BIC', /Amiodarona en BIC a 30 mg\/h y nitroglicerina en BIC a 20 mcg\/min\./.test(tS), true);
eq('servidor: sin nivel ni «droga vasoactiva»', /dosis (alta|media|baja)|droga vasoactiva/i.test(tS), false);

(async () => {
  console.log('2 · Pantalla y texto del cliente');
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => { window.google = { script: { run: { withSuccessHandler(okF) { return { withFailureHandler() { return { api(a) { setTimeout(() => okF({ ok: true, data: (a === 'GET_CONFIG_UI' ? { NUM_CAMAS: 12, BANNERS: {} } : null) }), 5); } }; } }; } } } }; });
  await p.goto('file://' + path.join(v2, 'index.html'));
  await p.waitForTimeout(500);
  const R = await p.evaluate((FIC) => {
    const r = {};
    const fila = et => (SAB_FILAS.find(x => x[1] === et) || [])[2];
    r.filas = ['Sedación · dosis', 'DVA · dosis', 'Otras bombas'].map(et => fila(et) ? fila(et)(FIC) : null);
    r.dvaVacia = fila('DVA · dosis')({ HEMO_DVA: 'DVA dosis media' });
    _kaptusTurno = { hora: '10:00', datos: FIC };
    $('fVA').value = 'TOT'; cascadeVA();
    $('fSed').value = 'Escalón 2'; if (typeof hSed === 'function') hSed();
    if ($('fSAS')) $('fSAS').value = '3';
    $('fHEst').value = 'Estable'; $('fDVA').value = 'DVA dosis alta';
    r.txt = genTexto();
    return r;
  }, FIC);
  eq('sábana: las tres filas con dosis y sin escalón', R.filas, ['Fentanilo 1,2 mcg/kg/h · Propofol 2 mg/kg/h', 'Noradrenalina 0,35 mcg/kg/min · Vasopresina 0,03 UI/min', 'Amiodarona 30 mg/h · Nitroglicerina 20 mcg/min']);
  eq('sábana: sin dosis no inventa el nivel', R.dvaVacia, '');
  eq('cliente: sedación con dosis', /Sedado con fentanilo 1,2 mcg\/kg\/h y propofol 2 mg\/kg\/h, SAS 3\./.test(R.txt), true);
  eq('cliente: HDN con cada droga', /HDN estable con noradrenalina 0,35 mcg\/kg\/min y vasopresina 0,03 UI\/min\./.test(R.txt), true);
  eq('cliente: otras en BIC', /Amiodarona en BIC a 30 mg\/h y nitroglicerina en BIC a 20 mcg\/min\./.test(R.txt), true);
  eq('cliente: sin nivel ni «droga vasoactiva»', /dosis (alta|media|baja)|droga vasoactiva/i.test(R.txt), false);
  eq('sin errores de página', errs, []);
  await b.close();
  console.log(fails.length ? '❌ ' + fails.length + ' fallas' : '✅ todo bien');
  process.exit(fails.length ? 1 : 0);
})();
