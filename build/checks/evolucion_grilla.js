// evolucion_grilla.js — 🧩 El modal de evolución en grilla (25-nov-2026, CONFIG.EVOLUCION_GRILLA).
// Mockup aprobado por Diego («me gustó 2 columnas»):
//   1. Sedación y Hemodinamia lado a lado; Respiratorio, Eventos y Rehabilitación a lo ancho.
//   2. La auscultación no se ve («elimina auscultación») y en un turno NUEVO no se arrastra.
//   3. Con EVOLUCION_GRILLA=FALSE vuelve el modal de antes.
// Uso: node build/checks/evolucion_grilla.js [captura.png]
const path = require('path');
const { chromium } = require('playwright-core');
const fails = []; const eq = (l, g, w) => { const okk = JSON.stringify(g) === JSON.stringify(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g)); if (!okk) fails.push(l); };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => {
    window.google = { script: { run: { withSuccessHandler(okF) { return { withFailureHandler() { return {
      api(a) { setTimeout(() => okF({ ok: true, data: (a === 'GET_CONFIG_UI' ? { NUM_CAMAS: 12, BANNERS: {} } : a === 'GET_EVO_TURNO' ? window._EVO : null) }), 5); }
    }; } }; } } } };
  });
  await p.goto('file://' + path.resolve(__dirname, '..', '..', 'v2', 'index.html'));
  await p.waitForTimeout(500);
  // Turno de día fijo: de noche la rehabilitación se esconde (y la hora real cambia el resultado).
  await p.evaluate(() => { SHIFT = 'Dia'; document.getElementById('gDate').value = hoy(); });
  const previa = { ID_CAMA: '4', PATIENT_ID: 'p4', TURNO_KEY: '2026-08-08-Noche', VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'ACVC', VENT_PEEP: 10, EX_MP: 'Disminuido', EX_RUIDOS: 'Crépitos' };
  const abrir = async (cfg) => {
    await p.evaluate(([e, c]) => { window.CFG = Object.assign(window.CFG || {}, c); window._EVO = e;
      DB = [{ ID_CAMA: '4', OCUPADA: true, PATIENT_ID: 'p4', NOMBRE: 'Prueba', VIA_AEREA: 'TOT', SOPORTE: 'VM' }]; abrirPanel('4', false); },
    [{ actual: null, previa, kaptus: { hora: '10:40', datos: { VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_PEEP: 6 } } }, cfg]);
    await p.waitForTimeout(400);
  };
  await abrir({});
  const R = await p.evaluate(() => { const r = id => $(id).getBoundingClientRect(), g = $('evo2').getBoundingClientRect();
    return { clase: $('kf').classList.contains('evo-grilla'), mismaFila: Math.abs(r('fcSed').top - r('fcHemo').top) < 2 && r('fcSed').left < r('fcHemo').left,
      respAncho: $('e2PilaA').contains($('fcGen')) && $('e2PilaB').contains($('fcVent2')) && r('fcGen').left < r('fcVent2').left, ktmAncho: $('e2PilaA').contains($('fcSecr2')) && $('e2PilaB').contains($('fcKtmCard')), ausc: getComputedStyle($('fcAusc')).display,
      mp: v('fMPVal'), ruidos: v('fRuidosVal'), peep: v('r_peep'), riel: getComputedStyle($('spRiel')).display,
      ventEnBloque: !!$('fcVent2').contains($('paramsBox')), secr: !!$('fcSecr2').contains($('fSecrQty')),
      titulos: [...document.querySelectorAll('#evo2 > .fcard:not(.hidden) > .fcard-hdr .fcard-title, #evo2 > .e2-pila > .fcard:not(.hidden) > .fcard-hdr .fcard-title')].map(t => t.textContent) }; });
  eq('la grilla está encendida por defecto', R.clase, true);
  eq('Sedación y Hemodinamia lado a lado', R.mismaFila, true);
  eq('29-nov: dos pilas parejas sin huecos (vía aérea y terapia resp. a la izquierda; ventilación y rehabilitación a la derecha)', [R.respAncho, R.ktmAncho], [true, true]);
  eq('vista nueva: ventilación y secreciones en bloques propios', [R.ventEnBloque, R.secr], [true, true]);
  eq('sin el índice «Secciones» del costado', R.riel, 'none');
  eq('los bloques en el orden de Diego, sin emojis', R.titulos, ['Fase', 'Eventos y procedimientos de vía aérea', 'Neuro y sedación', 'Vía aérea', 'Terapia respiratoria', 'Hemodinamia', 'Ventilación', 'Rehabilitación', 'Pendientes y plan']);
  eq('la auscultación no se ve…', R.ausc, 'none');
  eq('…y en turno nuevo no se arrastra del anterior', [R.mp, R.ruidos], ['', '']);
  eq('lo del celular sigue llegando', R.peep, '6');
  const R3 = await p.evaluate(async () => { const vis = el => !!el && el.getClientRects().length > 0;
    const r = { ficha: vis($('fichaChip')), dias: vis($('fDias')), relojes: /Estadía/.test($('e2Relojes').textContent) || $('e2Relojes').textContent === '' , panelCerrado: !$('fcResp').classList.contains('e2-abierto') };
    $('e2VAbtn').click(); r.abre = $('fcResp').classList.contains('e2-abierto') && getComputedStyle($('fcResp')).position === 'fixed';
    _e2VA(false); $('cTqtO').focus(); r.focoAbre = $('fcResp').classList.contains('e2-abierto'); _e2VA(false);
    setEventoVA('ext'); r.eventoAbre = $('fcResp').classList.contains('e2-abierto'); setEventoVA('nada'); _e2VA(false);
    return r; });
  eq('la ficha y los días salen del formulario', [R3.ficha, R3.dias], [false, false]);
  const R4 = await p.evaluate(() => ({ lado: !!$('e2Lado') && $('e2Lado').contains($('fcEvTurno')), imtEnKtm: $('fcKtmCard').contains($('fcImtBox')),
    faseArriba: $('fcFase').contains($('faseChips')) && $('fcFase').contains($('cAET')), prono: $('e2cPos').contains($('dPronoStrip')) }));
  eq('los eventos del turno a la izquierda; IMT/EMS en Rehabilitación; fase y AET arriba; la posición es un evento (cajón de la columna)', R4, { lado: true, imtEnKtm: true, faseArriba: true, prono: true });
  eq('el detalle de vía aérea parte cerrado y se despliega ENCIMA al tocarlo', [R3.panelCerrado, R3.abre], [true, true]);
  eq('se abre solo si el guardado lleva a un campo de adentro, o al anunciar un evento', [R3.focoAbre, R3.eventoAbre], [true, true]);
  if (process.argv[2]) await p.screenshot({ path: process.argv[2], fullPage: false });
  // Con FALSE no se arma (se prueba en una página nueva: la vista se arma una vez por carga).
  const p2 = await b.newPage({ viewport: { width: 1400, height: 950 } });
  await p2.addInitScript(() => { window.google = { script: { run: { withSuccessHandler(okF) { return { withFailureHandler() { return {
    api(a) { setTimeout(() => okF({ ok: true, data: (a === 'GET_CONFIG_UI' ? { NUM_CAMAS: 12, BANNERS: {}, EVOLUCION_GRILLA: false } : a === 'GET_EVO_TURNO' ? { actual: null, previa: null } : null) }), 5); }
  }; } }; } } } }; });
  await p2.goto('file://' + path.resolve(__dirname, '..', '..', 'v2', 'index.html'));
  await p2.waitForTimeout(500);
  const R2 = await p2.evaluate(() => { window.CFG = Object.assign(window.CFG || {}, { EVOLUCION_GRILLA: false });
    DB = [{ ID_CAMA: '4', OCUPADA: true, PATIENT_ID: 'p4', NOMBRE: 'Prueba', VIA_AEREA: 'TOT', SOPORTE: 'VM' }]; abrirPanel('4', false);
    return [!!$('evo2'), $('kf').classList.contains('evo-grilla')]; });
  eq('con EVOLUCION_GRILLA=FALSE queda el modal de antes', R2, [false, false]);
  // ✅ Resumen para confirmar (28-nov-2026): cada bloque dice de dónde salió lo que muestra.
  const R9 = await p.evaluate(() => {
    if ($('fPlanes')) $('fPlanes').value = '';
    _kaptusTurno = { hora: '06:10', eventos: [] };
    $('r_peep').classList.add('desde-kaptus'); _e2Origen();
    const chip = id => { const c = $(id) && ($(id).closest('#evo2 > .e2-pila > .fcard') || $(id).closest('#evo2 > .fcard')); const x = c && c.querySelector('.e2-origen'); return x ? x.textContent : ''; };
    const a = [chip('r_peep'), chip('fPlanes')];
    $('r_peep').classList.add('kap-editado'); _e2Origen();
    a.push(chip('r_peep'));
    $('r_peep').classList.remove('desde-kaptus', 'kap-editado'); _e2Origen();
    a.push(chip('r_peep'));
    return a;
  });
  eq('etiquetas de origen: Celular, Falta, Corregido aquí y nada', R9, ['Celular 06:10', 'Falta', 'Corregido aquí', '']);
  eq('sin errores de página', errs, []);
  await b.close();
  if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
  console.log('\n✅ El modal en grilla: todo en orden');
})().catch(e => { console.error(e); process.exit(1); });
