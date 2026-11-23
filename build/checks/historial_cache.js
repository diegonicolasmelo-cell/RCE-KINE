// historial_cache.js — 💾 La sábana de la unidad guardada en el navegador (7.15, 23-nov-2026).
// Diego: «dale con caché en el navegador». Medido en la unidad: 7 s y 2 MB en cada apertura.
//   1. Lo que trae el servidor queda guardado en IndexedDB con el turno vigente.
//   2. Al abrir de nuevo (memoria vacía), la copia del MISMO turno se usa al tiro.
//   3. Una copia de OTRO turno no se usa y se borra (dura hasta el cambio de turno).
//   4. Si llegó la fresca antes que la copia, la copia no la pisa.
// Uso: node build/checks/historial_cache.js (requiere playwright-core)
const { chromium } = require('playwright-core');
const path = require('path');

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  const p = await b.newPage({ viewport: { width: 1300, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => {
    window.google = { script: { run: { withSuccessHandler(ok) { return { withFailureHandler() { return {
      api(a) {
        setTimeout(() => ok({ ok: true, data: (a === 'GET_CONFIG_UI' ? { NUM_CAMAS: 12, BANNERS: {} } :
          a === 'GET_HISTORIAL_UNIDAD' ? (window._UNIDAD || { porPid: {}, evoCols: [] }) : null) }), 5);
      }
    }; } }; } } } };
  });
  await p.goto('file://' + path.resolve(__dirname, '..', '..', 'v2', 'index.html'));
  await p.waitForTimeout(500);
  const fails = []; const eq = (l, g, w) => { const okk = JSON.stringify(g) === JSON.stringify(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g)); if (!okk) fails.push(l); };

  const R = await p.evaluate(async () => {
    const r = {};
    // Turno fijo (trampa del 12-sep: el turno lógico depende de la hora).
    window._turnoLogico = () => ({ fecha: hoy(), turno: 'Dia' });
    const espera = () => new Promise(res => histUnidadCargar(res));
    const unidad = (fio2) => ({ evoCols: ['ID_CAMA', 'PATIENT_ID', 'TURNO_KEY', 'VENT_FIO2'],
      porPid: { p3: { hitos: [], gsa: [], kaptus: [], kaptusEventos: [], evoluciones: [['3', 'p3', hoy() + '-Dia', fio2]] } } });
    // 1 · la fresca se guarda en el disco
    window._UNIDAD = unidad(35);
    await espera();
    await new Promise(res => setTimeout(res, 100));
    const v = await _huDisco('leer');
    r.guardada = !!v && v.turnoKey === hoy() + '-Dia';
    r.sinNombre = !/NOMBRE|RUT/.test(JSON.stringify(v || {}));
    // 2 · memoria vacía (como al abrir de nuevo): la copia de este turno se usa al tiro
    _HU.t = 0; _HU.porPid = {};
    r.usada = await histUnidadDesdeDisco();
    r.fio2 = ((_HU.porPid.p3 || {}).evoluciones || [])[0]?.VENT_FIO2;
    r.marcadaDeDisco = _HU.deDisco;
    // 4 · si la fresca ya llegó, la copia no la pisa
    window._UNIDAD = unidad(50);
    await espera();
    r.noPisa = await histUnidadDesdeDisco();
    r.fio2Fresca = ((_HU.porPid.p3 || {}).evoluciones || [])[0]?.VENT_FIO2;
    // 3 · cambia el turno: la copia vieja no se usa y se borra
    window._turnoLogico = () => ({ fecha: hoy(), turno: 'Noche' });
    _HU.t = 0; _HU.porPid = {};
    r.otroTurno = await histUnidadDesdeDisco();
    r.borrada = (await _huDisco('leer')) === undefined;
    return r;
  });
  eq('lo que trae el servidor queda en el navegador con el turno vigente', R.guardada, true);
  eq('la copia no lleva nombre ni RUT', R.sinNombre, true);
  eq('al abrir de nuevo, la copia del mismo turno se usa al tiro', [R.usada, R.fio2, R.marcadaDeDisco], [true, 35, true]);
  eq('si la fresca ya llegó, la copia no la pisa', [R.noPisa, R.fio2Fresca], [false, 50]);
  eq('una copia de otro turno no se usa…', R.otroTurno, false);
  eq('…y se borra', R.borrada, true);
  eq('sin errores de página', errs, []);
  await b.close();
  if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
  console.log('\n✅ Caché del historial en el navegador: todo en orden');
})().catch(e => { console.error(e); process.exit(1); });
