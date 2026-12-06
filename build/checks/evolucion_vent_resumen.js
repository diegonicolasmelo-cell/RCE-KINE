// evolucion_vent_resumen.js — 🌬️ Ventilación como resumen para confirmar (30-nov-2026) — 🕘 Columna de eventos como línea de tiempo y «＋ Agregar evento» (29-nov-2026).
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

  // Reglas de Diego (30-nov-2026): tres líneas; ΔP y Cest solo en modo controlado y sincrónico; la GSA del celular
  // (con la PaFi ANOTADA) llena sus casillas; la desvinculación es evento, no casillas del bloque.
  const abrirCon = (datos, eventos) => p.evaluate(([previa, datos, eventos]) => {
    window._EVO = { actual: null, previa, kaptus: { hora: '10:40', datos, eventos } };
    DB = [{ ID_CAMA: '4', OCUPADA: true, PATIENT_ID: 'p4', NOMBRE: 'Prueba', VIA_AEREA: 'TOT', SOPORTE: 'VM' }]; abrirPanel('4', false);
  }, [previa, datos, eventos]);
  await abrirCon({ VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'ACVC', VENT_VT: 380, VENT_FR: 24, VENT_PEEP: 6, VENT_FIO2: 40, VENT_SPO2: 92, VENT_PMAX: 30, VENT_PPL: 25, CALC_DP: 13, CALC_CESR: 29, CALC_VOL_MIN: 10.6, CALC_ML_KG: 5.2 },
    [{ id: 'g', hora: '04:00', codigo: 'EVALUACION', nombre: 'GSA', datos: { escala: 'GSA', total: 195, gsa_ph: 7.32, gsa_pao2: 78, gsa_paco2: 48, gsa_pafi: 195 } }]);
  await p.waitForTimeout(1500);
  const A = await p.evaluate(() => ({ res: $('fcVent2').classList.contains('e2-res'), t: $('e2VentRes').innerText.replace(/\s+/g, ' '), pafi: v('r_pafi'), gsa: $('cGSA').checked, ph: v('fGsaPh'),
    desv: !!$('dDesvincSec') && getComputedStyle($('dDesvincSec')).display }));
  eq('ventilación es un resumen con datos del celular', A.res, true);
  eq('controlado y sincrónico: ΔP y Cest', [/VM · ACVC/.test(A.t), /ΔP 13/.test(A.t), /Cest 29/.test(A.t), /VT 380/.test(A.t)], [true, true, true, true]);
  eq('la GSA del celular llena sus casillas y la PaFi anotada', [A.gsa, A.ph, A.pafi, /PaFi 195/.test(A.t)], [true, '7.32', '195', true]);
  eq('la desvinculación no es casilla del bloque', A.desv, 'none');
  await abrirCon({ VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'CPAP/PS', VENT_PS: 10, VENT_PEEP: 8, VENT_FR: 26, VENT_FIO2: 35, VENT_PMAX: 18, CALC_DP: 9, CALC_CESR: 40, CALC_TOBIN: 62 }, []);
  await p.waitForTimeout(1500);
  const B = await p.evaluate(() => $('e2VentRes').innerText.replace(/\s+/g, ' '));
  eq('CPAP/PS: sin ΔP ni Cest (no hay meseta), con Tobin', [/ΔP/.test(B), /Cest/.test(B), /Tobin 62/.test(B)], [false, false, true]);
  // 6-dic-2026 (Manuel, cama 17): en CTAF el Vol. min no se evalúa; aunque el celular lo traiga de otro control, no sale.
  // Y el flujo del alto flujo llena «Flujo L/m» (VENT_FLUJO).
  await p.evaluate(() => {
    window._EVO = { actual: null, previa: { ID_CAMA: '4', PATIENT_ID: 'p4', TURNO_KEY: '2026-08-08-Noche', VENT_VIA_AEREA: 'TQT', VENT_SOPORTE: 'Oxigenoterapia/OAF', VENT_MODO: 'CTAF' },
      kaptus: { hora: '10:40', datos: { VENT_VIA_AEREA: 'TQT', VENT_SOPORTE: 'Oxigenoterapia/OAF', VENT_MODO: 'CTAF', VENT_FLUJO: 50, VENT_FIO2: 40, VENT_FR: 22, CALC_VOL_MIN: 9, CALC_TOBIN: 55 }, eventos: [] } };
    DB = [{ ID_CAMA: '4', OCUPADA: true, PATIENT_ID: 'p4', NOMBRE: 'Prueba', VIA_AEREA: 'TQT', SOPORTE: 'Oxigenoterapia/OAF' }]; abrirPanel('4', false);
  });
  await p.waitForTimeout(1500);
  const C = await p.evaluate(() => ({ t: $('e2VentRes').innerText.replace(/\s+/g, ' '), flujo: v('r_flujo') }));
  eq('CTAF: con flujo, sin Vol. min ni Tobin', [/CTAF/.test(C.t), /Flujo 50/.test(C.t), C.flujo, /Vol\. min/.test(C.t), /Tobin/.test(C.t)], [true, true, '50', false, false]);
  eq('sin errores de página', errs, []);
  await b.close();
  console.log(fails.length ? '\n❌ ' + fails.length + ' fallas' : '\n✅ Ventilación en resumen: todo en orden');
  process.exit(fails.length ? 1 : 0);
})();
