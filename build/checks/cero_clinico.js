// cero_clinico.js — Un 0 escrito en un campo donde el 0 es un valor clínico no
// se puede guardar como nulo (nov-2026). `guardar()` armaba 73 campos con
// `parseFloat(x)||null`, y ese || convierte el 0 en null: AutoPEEP 0, PEEP 0
// (ZEEP), PS 0 (CPAP puro) o EB 0 no llegaban nunca a la planilla, sin aviso.
//
// Se manda el guardado de verdad (puente simulado, se mira lo que viaja) y se
// exige: el 0 viaja como 0 · vacío sigue siendo null · un 0 sin sentido clínico
// (VT, FR, FiO₂) sigue como estaba · la hoja UCI muestra el 0 ya guardado.
//
// Uso: node build/checks/cero_clinico.js (requiere playwright-core)
const { chromium } = require('playwright-core');
const path = require('path');
const IDX = path.resolve(__dirname, '..', '..', 'v2', 'index.html');

// Columna → control del formulario. Si se agrega un campo donde el 0 vale, va aquí.
const CERO_VALE = {
  VENT_PEEP: 'r_peep', VENT_PS: 'r_ps', VENT_EPAP: 'r_epap', VENT_AUTOPEEP: 'r_autopeep',
  VENT_P01: 'r_p01', VENT_DPOCC: 'r_dpocc', VENT_PMUSC: 'r_pmusc',
  HEMO_PIC: 'fPIC', HEMO_PPC: 'fPPC', NEURO_DVE_ALTURA: 'fDVEalt',
  EVAL_T_FED_D: 'fFedD', EVAL_T_FED_I: 'fFedI', EVAL_T_EXC_D: 'fExcD', EVAL_T_EXC_I: 'fExcI',
  GSA_EB: 'fGsaEb',
  INTUB_PEEP: 'pi_peep', INTUB_AUTOPEEP: 'pi_autopeep', INTUB_PS: 'pi_ps',
  TQT_PEEP: 'pt_peep', TQT_PS: 'pt_ps',
  REINTUB_PEEP: 'pr_peep', REINTUB_AUTOPEEP: 'pr_autopeep', REINTUB_PS: 'pr_ps',
};
const CERO_NO_VALE = { VENT_VT: 'r_vt', VENT_FR: 'r_fr', VENT_FIO2: 'r_fio2', VENT_SPO2: 'r_spo2', GSA_PH: 'fGsaPh' };

(async () => {
  const fails = [];
  const eq = (l, g, w) => { const ok = String(g) === String(w); console.log((ok ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g)); if (!ok) fails.push(l); };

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

  // Guarda con cada control de `valores` puesto al valor pedido y devuelve lo que viajó.
  const viaja = valores => p.evaluate(async valores => {
    localStorage.clear();
    window.toast = () => {};
    window.gs = (a, d, ok) => ok([]);
    let datos = null;
    window.api = (a, d) => { if (a === 'GUARDAR_EVOLUCION') datos = d; return Promise.resolve({}); };
    $('sp').classList.add('on'); $('cBed').value = '11'; $('cIng').value = 'false';
    const f = $('fFirma'); f.innerHTML = '<option value="KIN">KIN</option>'; f.value = 'KIN';
    // 25-nov-2026: la hemodinamia nace vacía y se pide al guardar (acuerdo 6.1 de NEXT), como la firma.
    document.getElementById('fHEst').value = 'Estable'; document.getElementById('fDVA').value = 'Sin requerimientos';
    const va = $('fVA'); va.value = [...va.options].map(o => o.value).filter(Boolean)[0];
    // Los paneles de evento se dibujan según la vía aérea: aquí basta que el control exista.
    Object.entries(valores).forEach(([id, val]) => {
      let e = $(id);
      if (!e) { e = document.createElement('input'); e.id = id; e.type = 'number'; e.style.display = 'none'; $('kf').appendChild(e); }
      e.disabled = false; e.value = val;
    });
    ['cGSA', 'cIntubO', 'cTqtO', 'cReintubT'].forEach(id => { const c = $(id); if (c) c.checked = true; });
    $('fReintubHoraT').value = '10:00';   // sin hora la reintubación no deja guardar
    _formDirty = true;
    guardar();
    await new Promise(r => setTimeout(r, 60));
    return datos;
  }, valores);

  const ids = o => Object.values(o);
  const todos = (ks, val) => Object.fromEntries(ids(ks).map(id => [id, val]));

  const d0 = await viaja(todos(CERO_VALE, '0'));
  eq('el guardado llegó al servidor', !!d0, true);
  for (const col of Object.keys(CERO_VALE)) eq(col + ' = 0 viaja como 0', d0 && d0[col], 0);

  const dV = await viaja(todos(CERO_VALE, ''));
  for (const col of Object.keys(CERO_VALE)) eq(col + ' vacío NO se vuelve 0', dV && dV[col] === 0, false);

  const dN = await viaja({ fGsaEb: '-3.5', r_autopeep: '2' });
  eq('un EB negativo se conserva', dN && dN.GSA_EB, -3.5);
  eq('un AutoPEEP 2 se conserva', dN && dN.VENT_AUTOPEEP, 2);

  const dI = await viaja(todos(CERO_NO_VALE, '0'));
  for (const col of Object.keys(CERO_NO_VALE)) eq(col + ' = 0 sigue sin guardarse (no es un valor clínico)', dI && dI[col], null);

  // El dato guardado también tiene que verse en la hoja UCI, o el 0 sigue perdido para quien la lee.
  const hoja = await p.evaluate(() => ({
    apeep: HJ_F.apeep.f({ VENT_AUTOPEEP: 0 }),
    apeepVacio: HJ_F.apeep.f({ VENT_AUTOPEEP: '' }),
    peep: HJ_F.peep.f({ VENT_PEEP: 0, VENT_EPAP: '' }),
    epap: HJ_F.peep.f({ VENT_PEEP: '', VENT_EPAP: 8 }),
    ps: HJ_F.ps.f({ VENT_PS: 0, VENT_IPAP: '' }),
    ipap: HJ_F.ps.f({ VENT_PS: '', VENT_IPAP: 14 }),
    spark: HJ_F.peep.spark({ VENT_PEEP: 0, VENT_EPAP: '' }),
    eco: HJ_F.eco.f({ EVAL_T_GROSOR: '', EVAL_T_FED_D: 0 }),
  }));
  // El pintor hace `fila.f(e)||''`: un 0 numérico también se perdería ahí, por eso el ||.
  eq('hoja UCI: AutoPEEP 0 se muestra', hoja.apeep || '', '0');
  eq('hoja UCI: AutoPEEP vacío sigue vacío', hoja.apeepVacio, '');
  eq('hoja UCI: PEEP 0 se muestra', hoja.peep || '', '0');
  eq('hoja UCI: sin PEEP sigue saliendo el EPAP', hoja.epap, 8);
  eq('hoja UCI: PS 0 se muestra', hoja.ps || '', '0');
  eq('hoja UCI: sin PS sigue saliendo el IPAP', hoja.ipap, 14);
  eq('hoja UCI: la curva de PEEP recibe el 0', hoja.spark, 0);
  eq('hoja UCI: FED 0 se muestra', hoja.eco, 'FED 0%');

  eq('sin errores de página', errs.join(' | '), '');
  await b.close();
  if (fails.length) { console.log('\n❌ ' + fails.length + ' falla(s)'); process.exit(1); }
  console.log('\n✅ cero_clinico OK');
})().catch(e => { console.error(e); process.exit(1); });
