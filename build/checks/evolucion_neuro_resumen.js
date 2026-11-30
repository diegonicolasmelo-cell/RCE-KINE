// evolucion_neuro_resumen.js (base copiada de evolucion_eventos_mas.js) — 🕘 Columna de eventos como línea de tiempo y «＋ Agregar evento» (29-nov-2026).
// Pedido de Diego (opción B del mockup):
//   1. La columna muestra los eventos del celular con su hora (fija; ✎ la corrige coordinación).
//   2. Un solo ＋ con el MISMO catálogo del celular, con hora y detalle. Lo agregado queda en los campos de
//      siempre (RCP, cultivo, prono, traslados…) o como anotación narrada: va al texto y a la historia.
//   3. Salen del modal: sedantes en uso / sedación vigil, técnicas de aspiración, las casillas fijas de eventos.
//      La fila «¿Qué pasó hoy con la vía aérea?» sale SOLO cuando el turno trae eventos del celular.
//   4. Lo que el celular ya trae no se repite como evento agregado.
// Uso: node build/checks/evolucion_eventos_mas.js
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
  await p.evaluate(() => { SHIFT = 'Dia'; document.getElementById('gDate').value = hoy(); });
  const previa = { ID_CAMA: '4', PATIENT_ID: 'p4', TURNO_KEY: '2026-08-08-Noche', VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'ACVC', VENT_PEEP: 10 };
  const abrir = async (eventos) => {
    await p.evaluate(([previa, eventos]) => {
      window._EVO = { actual: null, previa, kaptus: eventos ? { hora: '10:40', datos: { VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM' }, eventos } : null };
      DB = [{ ID_CAMA: '4', OCUPADA: true, PATIENT_ID: 'p4', NOMBRE: 'Prueba', VIA_AEREA: 'TOT', SOPORTE: 'VM' }]; abrirPanel('4', false);
    }, [previa, eventos]);
    await p.waitForTimeout(1300);
  };
  const vis = (sel) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; }, sel);

  // 29-nov-2026 (Diego): neuro y sedación como resumen para confirmar (opción A), el S5Q desde el celular,
  // UPOT como evento del ＋ y la meta SAS fuera.
  await p.evaluate(([previa]) => {
    window._EVO = { actual: null, previa, kaptus: { hora: '10:40',
      datos: { VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', SED_TIPO: 'Escalón 3', SED_SAS: '2', SED_GCS_O: '2', SED_GCS_V: '1T', SED_GCS_M: '5', KAP_SED_DETALLE: 'Fentanilo 100 mcg/h (esc. 3) · Propofol 20 ml/h (esc. 2)' },
      eventos: [{ id: 's', hora: '09:20', codigo: 'EVALUACION', nombre: 'S5Q', datos: { escala: 'S5Q', total: 1 } },
                { id: 'c', hora: '09:15', codigo: 'EVALUACION', nombre: 'CAM-ICU', datos: { escala: 'CAM_ICU', total: null } }] } };
    DB = [{ ID_CAMA: '4', OCUPADA: true, PATIENT_ID: 'p4', NOMBRE: 'Prueba', VIA_AEREA: 'TOT', SOPORTE: 'VM' }]; abrirPanel('4', false);
  }, [previa]);
  await p.waitForTimeout(1500);
  const N = await p.evaluate(() => ({ res: $('fcSed').classList.contains('e2-res'), linea: $('e2NeuroRes').innerText.replace(/\s+/g, ' '),
    sedVisible: !!$('fSed').getClientRects().length, s5q: v('fS5Q'), meta: getComputedStyle($('gSASmeta')).display }));
  eq('con datos del celular, el bloque es un resumen (los campos no se ven)', [N.res, N.sedVisible], [true, false]);
  eq('el S5Q llega del celular (1/5 ⇒ <3)', N.s5q, 'lt3');
  eq('la línea dice lo que trajo el celular', [/SAS 2/.test(N.linea), /S5Q <3/.test(N.linea), /Cooperación/.test(N.linea)], [true, true, true]);
  eq('30-nov: el escalón es de cada sedante, con las dosis debajo', [/Escalón 3 Fentanilo · Escalón 2 Propofol/.test(N.linea), /Fentanilo 100 mcg\/h · Propofol 20 ml\/h/.test(N.linea)], [true, true]);
  eq('la meta SAS ya no existe en pantalla', N.meta, 'none');
  // 30-nov: sin sedantes no va el SAS sino la conciencia que anotó el celular.
  const V = await p.evaluate(() => { const d = _kaptusTurno.datos, antes = { ...d }; d.KAP_SED_DETALLE = ''; d.KAP_VIGILIA = 'Somnoliento / Sopor superficial';
    const sed = $('fSed').value; $('fSed').value = 'Sin sedación'; _e2NeuroResumen(); const t = $('e2NeuroRes').innerText.replace(/\s+/g, ' ');
    Object.assign(d, antes); $('fSed').value = sed; _e2NeuroResumen(); return t; });
  eq('sin sedantes: «Sin sedación · Conciencia: Somnoliento…», sin SAS', [/Sin sedación/.test(V), /Conciencia: Somnoliento/.test(V), /SAS/.test(V)], [true, true, false]);
  // 30-nov: cada quien elige cómo evolucionar (se recuerda en el navegador).
  await p.click('#e2Vista button:has-text("Formulario completo")');
  eq('«Formulario completo» muestra los campos de siempre', await p.evaluate(() => !$('fcSed').classList.contains('e2-res') && !!$('fSed').getClientRects().length), true);
  await p.click('#e2Vista button:has-text("Lo del celular")');
  eq('«Lo del celular» vuelve al resumen', await p.evaluate(() => $('fcSed').classList.contains('e2-res')), true);
  await p.click('#e2NeuroRes .e2nr-btn');
  eq('«Corregir» abre los campos de siempre', await p.evaluate(() => !!$('fSed').getClientRects().length && !$('fcSed').classList.contains('e2-res')), true);
  // UPOT como evento del ＋
  await p.click('#e2Mas');
  const g = p.locator('#e2Menu .e2-grupo', { has: p.locator('summary', { hasText: 'Críticos' }) });
  await g.locator('summary').click();
  await g.locator('label.e2-op', { hasText: 'Seguimiento por UPOT' }).locator('input').check();
  await p.click('#e2AgregarSel');
  await p.locator('#e2Menu .e2-pend-i select').selectOption('Negativo');
  await p.click('#e2Menu .e2-ok'); await p.waitForTimeout(300);
  const U = await p.evaluate(() => ({ upot: $('cUPOT').checked, apnea: v('fApneaTest'), tarjeta: getComputedStyle($('fcUpot')).display,
    lista: [...document.querySelectorAll('#e2EvLista .e2-tl-n')].map(x => x.textContent).join(' | ') }));
  eq('UPOT queda en sus campos, con el test de apnea, y su tarjeta ya no se ve', [U.upot, U.apnea, U.tarjeta], [true, 'Negativo', 'none']);
  eq('y se ve en la línea de tiempo', /Seguimiento por UPOT, test de apnea negativo/.test(U.lista), true);
  eq('sin errores de página', errs, []);
  await b.close();
  console.log(fails.length ? '\n❌ ' + fails.length + ' fallas' : '\n✅ Neuro en resumen, S5Q, UPOT y meta SAS: todo en orden');
  process.exit(fails.length ? 1 : 0);
})();
