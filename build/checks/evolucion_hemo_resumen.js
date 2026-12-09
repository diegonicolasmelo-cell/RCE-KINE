// evolucion_hemo_resumen.js — ❤️ Hemodinamia como resumen para confirmar (30-nov-2026) — 🕘 Columna de eventos como línea de tiempo y «＋ Agregar evento» (29-nov-2026).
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

  // Reglas de Diego (30-nov-2026): estado deducido de la tendencia de los 3 últimos controles; la tendencia
  // (HTA, hipotensión…) se quita; PIC/PPC solo en el neurocrítico ventilado y sin DVE.
  const E = await p.evaluate(() => [
    _e2EstadoHemo([{ pam: 58, dva: 'ALTA' }, { pam: 60, dva: 'ALTA' }, { pam: 62, dva: 'ALTA' }]),
    _e2EstadoHemo([{ pam: 55 }, { pam: 120 }, { pam: 80 }]),
    _e2EstadoHemo([{ pam: 105 }, { pam: 110 }, { pam: 112 }]),
    _e2EstadoHemo([{ pas: 120, pad: 70 }, { pas: 118, pad: 72 }])
  ].map(x => x && x.e));
  eq('estado por tendencia: baja pese a DVA alta / oscila / hipertenso estable / normal estable', E, ['Inestable', 'Inestable', 'Estable', 'Estable']);
  await p.evaluate(([previa]) => {
    window._EVO = { actual: null, previa, kaptus: { hora: '10:40',
      datos: { VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', KAP_FC: '104', KAP_PAS: '104', KAP_PAD: '58', KAP_PAM: '73', HEMO_DVA: 'Sí', HEMO_NUM_DVA: 2,
        KAP_DVA_NIVEL: 'ALTA', KAP_DVA_DETALLE: 'Noradrenalina 0,35 mcg/kg/min · Vasopresina 0,03 UI/min' },
      serie: [{ hora: '06:00', pam: 60, dva: 'ALTA' }, { hora: '08:00', pam: 62, dva: 'ALTA' }, { hora: '10:40', pam: 73, dva: 'ALTA' }], eventos: [] } };
    DB = [{ ID_CAMA: '4', OCUPADA: true, PATIENT_ID: 'p4', NOMBRE: 'Prueba', VIA_AEREA: 'TOT', SOPORTE: 'VM' }]; abrirPanel('4', false);
  }, [previa]);
  await p.waitForTimeout(1500);
  const H = await p.evaluate(() => ({ res: $('fcHemo').classList.contains('e2-res'), linea: $('e2HemoRes').innerText.replace(/\s+/g, ' '), est: v('fHEst'),
    tend: !!document.querySelector('.check:has(#cHTrend)')?.getClientRects().length }));
  eq('con datos del celular, hemodinamia es un resumen', H.res, true);
  // 9-dic-2026 (Diego): nunca «dosis baja/media/alta», solo la dosis numérica de cada droga.
  eq('la línea trae cada droga con su dosis (sin nivel) y FC/PA/PAM', [!/dosis (alta|media|baja)/i.test(H.linea), /Noradrenalina 0,35 mcg\/kg\/min · Vasopresina 0,03 UI\/min/.test(H.linea), /FC 104/.test(H.linea)], [true, true, true]);
  eq('el estado se sugiere solo (PAM bajo 65 pese a DVA alta)', [H.est, /Sugerido: inestable/.test(H.linea)], ['Inestable', true]);
  eq('la tendencia ya no se ve', H.tend, false);
  await p.click('#e2HemoRes .e2h-op:text-is("Estable")');
  await p.click('#e2HemoRes .e2h-op:text-is("FA")');
  eq('un toque cambia el estado y marca la arritmia', await p.evaluate(() => [v('fHEst'), v('fArrSel')]), ['Estable', 'FA']);
  // Neuromonitoreo: TEC ventilado sí; extubado no; nunca DVE.
  const NM = await p.evaluate(() => {
    const vis = id => !$(id).classList.contains('hidden');
    $('fRem').value = 'TEC'; $('fRem').dispatchEvent(new Event('change', { bubbles: true }));
    const a = vis('fcNeuro'), dve = !!document.querySelector('.check:has(#cDVE)')?.getClientRects().length;
    $('fRem').value = 'Enfermedades respiratorias'; $('fRem').dispatchEvent(new Event('change', { bubbles: true }));
    return [a, dve, vis('fcNeuro')]; });
  eq('PIC/PPC con REM neurocrítico y ventilado; sin DVE; se va si no es neurocrítico', NM, [true, false, false]);
  eq('sin errores de página', errs, []);
  await b.close();
  console.log(fails.length ? '\n❌ ' + fails.length + ' fallas' : '\n✅ Hemodinamia en resumen: todo en orden');
  process.exit(fails.length ? 1 : 0);
})();
