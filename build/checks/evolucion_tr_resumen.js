// evolucion_tr_resumen.js — 🫁 Terapia respiratoria en resumen (30-nov-2026, Diego): KTR = controles del turno,
// tos/flujo pico/deglución del celular en la línea y el texto, sin inhaloterapia ni posicionamiento.
const path = require('path');
const { chromium } = require('playwright-core');
const fails = []; const eq = (l, g, w) => { const okk = JSON.stringify(g) === JSON.stringify(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g)); if (!okk) fails.push(l); };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => {
    window.google = { script: { run: { withSuccessHandler(okF) { return { withFailureHandler() { return {
      api(a) { setTimeout(() => okF({ ok: true, data: (a === 'GET_CONFIG_UI' ? { NUM_CAMAS: 12, BANNERS: {} } : a === 'GET_EVO_TURNO' ? window._EVO : null) }), 5); }
    }; } }; } } } };
  });
  await p.goto('file://' + path.resolve(__dirname, '..', '..', 'v2', 'index.html'));
  await p.waitForTimeout(500);
  // Turno de día y fecha de hoy fijos (la hora real cambia el turno lógico).
  await p.evaluate(() => { window.vis0 = id => { const e = document.getElementById(id); return !!e && e.getClientRects().length > 0; }; SHIFT = 'Dia'; document.getElementById('gDate').value = hoy(); });
  const previa = { ID_CAMA: '4', PATIENT_ID: 'p4', TURNO_KEY: '2026-08-08-Noche', VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'ACVC', VENT_PEEP: 10 };
  const abrir = async (eventos) => {
    await p.evaluate(([previa, eventos]) => {
      window._EVO = { actual: null, previa, kaptus: eventos ? { hora: '10:40', datos: { VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM' }, eventos } : null };
      DB = [{ ID_CAMA: '4', OCUPADA: true, PATIENT_ID: 'p4', NOMBRE: 'Prueba', VIA_AEREA: 'TOT', SOPORTE: 'VM' }]; abrirPanel('4', false);
    }, [previa, eventos]);
    await p.waitForTimeout(1300);
  };
  const vis = (sel) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; }, sel);

  const abrirCon = (datos, n) => p.evaluate(([previa, datos, n]) => {
    window._EVO = { actual: null, previa, kaptus: { hora: '10:40', datos, eventos: [], nControles: n } };
    DB = [{ ID_CAMA: '4', OCUPADA: true, PATIENT_ID: 'p4', NOMBRE: 'Prueba', VIA_AEREA: 'TOT', SOPORTE: 'VM' }]; abrirPanel('4', false);
  }, [previa, datos, n]);
  await abrirCon({ RESP_SECR_CAR: 'Mucopurulentas', RESP_SECR_REOL: 'espesa', RESP_SECR_QTY: 'moderada', KAP_TOS: 'deficiente', KAP_PFT: 140, KAP_DEGLUCION: 'ausente' }, 3);
  await p.waitForTimeout(1500);
  const A = await p.evaluate(() => ({ res: $('fcSecr2').classList.contains('e2-res'), t: $('e2TRRes').innerText.replace(/\s+/g, ' '), ktr: v('fKTRcnt'),
    inh: vis0('cInhalo'), pos: vis0('bPosToggle'), texto: genTexto() }));
  eq('terapia respiratoria es un resumen', A.res, true);
  eq('KTR por defecto = n de controles', [A.ktr, /KTR 3/.test(A.t)], ['3', true]);
  eq('tos, flujo pico y deglución en la línea', [/Tos deficiente/.test(A.t), /Flujo pico de tos 140 L\/min/.test(A.t), /Deglución ausente/.test(A.t)], [true, true, true]);
  eq('y en el texto', /Tos deficiente, flujo pico de tos 140 L\/min, deglución ausente\./.test(A.texto), true);
  eq('sin inhaloterapia ni posicionamiento', [A.inh, A.pos], [false, false]);
  await abrirCon({ RESP_SECR_CAR: 'Mucosas', RESP_SECR_QTY: 'auto', KAP_TOS: 'eficiente', KAP_DEGLUCION: 'presente' }, 1);
  await p.waitForTimeout(1500);
  const B = await p.evaluate(() => $('e2TRRes').innerText.replace(/\s+/g, ' '));
  eq('«tose, moviliza y deglute» del celular', /Tose, moviliza y deglute/.test(B), true);
  eq('sin errores de página', errs, []);
  await b.close();
  console.log(fails.length ? '\n❌ ' + fails.length + ' fallas' : '\n✅ Terapia respiratoria en resumen: todo en orden');
  process.exit(fails.length ? 1 : 0);
})();
