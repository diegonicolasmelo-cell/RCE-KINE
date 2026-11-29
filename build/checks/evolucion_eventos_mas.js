// evolucion_eventos_mas.js — 🕘 Columna de eventos como línea de tiempo y «＋ Agregar evento» (29-nov-2026).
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

  // ── Con eventos del celular ──
  await abrir([{ id: 'a', hora: '09:40', codigo: 'PVE', nombre: 'PVE superada' }, { id: 'b', hora: '13:05', codigo: 'PRONO', nombre: 'Iniciar prono' }]);
  eq('la fila «¿Qué pasó hoy con la vía aérea?» sale cuando el celular trae eventos', await vis('#evVAfila'), false);
  eq('salen los sedantes en uso y la sedación vigil', await vis('#gSedVigil'), false);
  eq('salen las técnicas de aspiración (quedan las secreciones)', [await vis('#cSET'), await vis('#fSecrCar')], [false, true]);
  eq('salen las casillas fijas de eventos (imagenología, pabellón, RCP…)', await vis('#cProcImagen'), false);
  eq('el celular en la línea de tiempo, con su hora', await p.evaluate(() => [...document.querySelectorAll('#e2EvLista .e2-tl-cel .e2-ev-h')].map(x => x.textContent)), ['09:40', '13:05']);
  // 29-nov-2026 (Diego): el ＋ abre una lista PLEGADA; se marcan varios, «Agregar», y después la hora de cada uno.
  await p.click('#e2Mas');
  const L = await p.evaluate(() => ({ grupos: [...document.querySelectorAll('#e2Menu .e2-grupo > summary')].map(x => x.textContent.trim()),
    abiertos: document.querySelectorAll('#e2Menu .e2-grupo[open]').length, btn: $('e2AgregarSel').disabled }));
  eq('el ＋ trae el catálogo del celular, agrupado igual y plegado (nada desplegado de una)', [L.grupos, L.abiertos, L.btn],
    [['Vía aérea', 'Kinesiterapia', 'Posición', 'Procedimientos', 'Críticos', 'Otro'], 0, true]);
  const marcar = async (grupo, nombre) => {
    const g = p.locator('#e2Menu .e2-grupo', { has: p.locator('summary', { hasText: grupo }) });
    if (!(await g.getAttribute('open'))) await g.locator('summary').click();
    await g.locator('label.e2-op', { hasText: nombre }).locator('input').check();
  };
  await marcar('Críticos', 'Paro cardiorrespiratorio');
  await marcar('Procedimientos', 'Toma de cultivo');
  await marcar('Kinesiterapia', 'Terapia física (KTM)');
  await marcar('Otro', 'Otro evento (escribirlo)');
  await marcar('Posición', 'Iniciar prono');
  eq('el botón cuenta los elegidos', await p.textContent('#e2AgregarSel'), 'Agregar 5 eventos');
  await p.click('#e2AgregarSel');
  const fila = (n) => p.locator('#e2Menu .e2-pend-i', { has: p.locator('b', { hasText: n }) });
  await fila('Paro cardiorrespiratorio').locator('input[type=time]').fill('17:45');
  await fila('Paro cardiorrespiratorio').locator('input[type=text]').fill('FV, recupera');
  await fila('Toma de cultivo').locator('input[type=time]').fill('11:20');
  await fila('Toma de cultivo').locator('input[type=text]').fill('Pseudomonas');
  await fila('Terapia física (KTM)').locator('input[type=time]').fill('15:00');
  await fila('Terapia física (KTM)').locator('select').selectOption('3');
  await fila('Otro evento').locator('input[type=time]').fill('14:00');
  await fila('Otro evento').locator('input[placeholder="¿Qué evento?"]').fill('EEG');
  await fila('Otro evento').locator('input[placeholder^="Resultado"]').fill('evaluado por neurología');
  await fila('Iniciar prono').locator('input[type=time]').fill('16:00');
  await p.click('#e2Menu .e2-ok');
  await p.waitForTimeout(300);
  const R = await p.evaluate(() => ({ cultVal: v('fCultVal'), ktmNiv: v('fKTMniv'), cajon: [...document.querySelectorAll('#e2Cajon .e2-caj:not(.hidden)')].map(x => x.id), rcp: $('cProcRCP').checked, rcpHora: v('fRCPhora'), cult: $('cMue').checked, cultHora: v('fCultHora'), prono: $('cPronoEv').checked,
    lista: [...document.querySelectorAll('#e2EvLista li')].map(l => l.querySelector('.e2-ev-h').textContent + ' ' + l.querySelector('.e2-tl-n').textContent), texto: genTexto() }));
  eq('RCP y cultivo quedan en sus campos de siempre (cifras, entrega)', [R.rcp, R.rcpHora, R.cult, R.cultHora], [true, '17:45', true, '11:20']);
eq('29-nov: el ＋ es hora + resultado/nota; el cultivo guarda su resultado y la KTM su nivel', [R.cultVal, R.ktmNiv], ['Pseudomonas', '3']);
  eq('29-nov: la zona queda limpia: sin bloques de detalle (RCP, cultivo, tubo) a la vista', R.cajon.filter(x => x !== 'e2cPos'), []);
  eq('la línea de tiempo queda en orden de hora, sin repetir el prono que ya trajo el celular', R.lista,
    ['09:40 PVE superada', '11:20 Toma de cultivo · Pseudomonas', '13:05 Iniciar prono', '14:00 EEG: evaluado por neurología', '15:00 Terapia física (KTM) nivel 3', '17:45 Paro cardiorrespiratorio: FV, recupera']);
  eq('el texto no repite la KTM y el cultivo dice su resultado (no «pendiente»)', [(R.texto.match(/KTM/g) || []).length, /Se toma muestra para cultivo, resultado: Pseudomonas/.test(R.texto), /resultado pendiente/.test(R.texto)], [1, true, false]);
  eq('los eventos agregados arman el texto con su hora', [/EEG: evaluado por neurología a las 14:00/.test(R.texto), /Paro cardiorrespiratorio: FV, recupera a las 17:45/.test(R.texto), /cultivo/.test(R.texto)], [true, true, true]);
  const Q = await p.evaluate(() => { const li = [...document.querySelectorAll('#e2EvLista li')].find(l => /Paro/.test(l.textContent)); li.querySelector('button[title="Quitar este evento"]').click();
    return { rcp: $('cProcRCP').checked, anots: ANOTS.map(a => a.t) }; });
  eq('quitar el RCP desmarca su casilla y su narración', [Q.rcp, Q.anots.some(t => /Paro/.test(t))], [false, false]);
  const C = await p.evaluate(() => { _e2CorrAbrir(document.querySelector('#e2EvLista .e2-tl-cel .e2-ev-lapiz')); return document.querySelector('#e2EvLista .e2-corr') ? 'abre' : 'no abre'; });
  eq('sin sesión de coordinación, ✎ explica quién corrige la hora y no abre el formulario', C, 'no abre');

  // ── Sin eventos del celular (colega que no usa la app) ──
  await abrir(null);
  eq('sin celular, la fila de vía aérea vuelve para anotar', await vis('#evVAfila'), true);
  eq('y la columna lo dice', await p.evaluate(() => $('e2LadoS').textContent), 'El celular no registró eventos en este turno. Agrégalos con ＋.');

  eq('sin errores de página', errs, []);
  await b.close();
  console.log(fails.length ? '\n❌ ' + fails.length + ' fallas' : '\n✅ Eventos del turno con ＋: todo en orden');
  process.exit(fails.length ? 1 : 0);
})();
