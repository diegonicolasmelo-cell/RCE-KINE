// texto_conciso.js — El texto de la evolución acotado (28-nov-2026, Diego aprobó el mockup «hoy vs
// propuesto»: «más acotado, sin tanto rodeo»). Capa final de genTexto detrás de CONFIG.TEXTO_CONCISO.
//   1. Apagado (CFG sin la llave), el texto es el de siempre byte a byte.
//   2. Orden: condición y días → evento de vía aérea → fase → sedación → ventilación → KTR → KTM → PVE → plan.
//   3. VM ≥ 21 días: «crítico crónico, en VM prolongada». GCS solo el total. Secreciones + / ++ / +++.
//   4. PVE en una frase; KTM y PVE no realizadas por lo mismo se juntan; la reintubación saca la fase.
//   5. «Protección pulmonar» solo con ml/kg ≤ 8, Ppl ≤ 30 y ΔP ≤ 15. Etiquetas alineadas 1:1.
// Datos FICTICIOS. Uso: node build/checks/texto_conciso.js
const path = require('path');
const { chromium } = require('playwright-core');
(async () => {
  const fails = [];
  const eq = (l, g, w) => { const ok = JSON.stringify(g) === JSON.stringify(w); console.log((ok ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g)); if (!ok) { fails.push(l); console.log('   esperado: ' + JSON.stringify(w)); } };
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => { window.google = { script: { run: { withSuccessHandler(okF) { return { withFailureHandler() { return { api(a) { setTimeout(() => okF({ ok: true, data: (a === 'GET_CONFIG_UI' ? { NUM_CAMAS: 12, BANNERS: {} } : null) }), 5); } }; } }; } } } }; });
  await p.goto('file://' + path.resolve(__dirname, '..', '..', 'v2', 'index.html'));
  await p.waitForTimeout(500);
  const R = await p.evaluate(() => {
    const r = {};
    const T = (pares, c) => _textoConciso(pares.map(x => x[1]), pares.map(x => x[0]), Object.assign({ esIng: false, sop: 'VM', modo: 'CPAP/PS', controlada: false, dias: 33, dVM: 33, dx: 'neumonía grave' }, c || {}));
    const a = T([
      ['enc', 'KINESIOLOGÍA TURNO DÍA'], ['fase', 'En proceso de weaning.'],
      ['dia', 'Paciente con 33 días de estadía en UCI en contexto de neumonía grave.'],
      ['sed', 'Sedado en escalón 1 con SAS 3 (fentanilo). GCS 11T (O:4, V:1T, M:6).'], ['hdn', 'HDN estable s/DVA.'],
      ['va', 'VAA mediante TOT N° 7.5 a 22 cm de arcada dental (día 33).'],
      ['sop', 'Ventila espontáneo en modo CPAP/PS (día 33 de VM), con adecuada interacción P-VM.'],
      ['pvol', 'Parámetros: Vti 420 ml, PS 14 cmH2O, FR 18 rpm.'], ['ppres', 'PEEP 8 cmH2O.'], ['poxi', 'FiO2 30%.'],
      ['pve', 'Se realiza PVE con resultado superado. No se extuba por indicación médica; mantiene ventilación mecánica.'],
      ['ktr', 'KTR + SET, secreciones mucosas en moderada cantidad: Se toma muestra para cultivo de secreciones, resultado pendiente.'],
      ['ktm', 'Se realiza KTM nivel 2.'], ['plan', 'Plan: nueva PVE mañana'],
    ]);
    r.a = a.lineas; r.aAlineado = a.lineas.length === a.bloques.length && a.bloques.every(Boolean);
    const bb = T([
      ['enc', 'KINESIOLOGÍA TURNO DÍA — INGRESO'], ['dia', 'Paciente ingresa a UCI con diagnóstico de estatus epiléptico.'],
      ['fase', 'En neuroprotección.'],
      ['sop', 'En VMI, modo ACVC (día 0 de VM), con adecuada interacción P-VM.'],
      ['pve', 'No procede PVE ni extubación en este turno: causa de base no resuelta. Mantiene soporte ventilatorio.'],
      ['ktm', 'KTM no realizada por cuadro clínico no resuelto.'],
    ], { esIng: true, modo: 'ACVC', controlada: true, dias: 0, dVM: 0, mlkg: 6.5, ppl: 20, dp: 12 });
    r.b = bb.lineas;
    const c = T([
      ['enc', 'KINESIOLOGÍA TURNO DÍA'], ['fase', 'En proceso de consolidación de weaning.'],
      ['dia', 'Paciente en 9no día de estadía en UCI.'],
      ['reintub', 'Evolucionando con falla respiratoria por lo que se reintuba a las 14:20 hrs.'],
      ['sop', 'En VMI, modo ACVC (día 1 de VM), sin realización de PVE en este turno por reintubación reciente.'],
    ], { modo: 'ACVC', controlada: true, dias: 9, dVM: 1, mlkg: 9, ppl: 20 });
    r.c = c.lineas;
    const d = T([['fase', 'En proceso de consolidación de weaning.'], ['pve', 'Se realiza PVE con resultado superado, progresando a extubación a las 10:30 hrs.'], ['ext', 'Paciente queda con CNAF.']], { dias: 6, dVM: 6 });
    r.d = d.lineas;
    // De punta a punta: apagado = el de siempre; encendido = la capa nueva.
    $('kf').reset(); $('cBed').value = '3'; DB = [{ ID_CAMA: '3' }]; SHIFT = 'Dia'; FASES_SEL = new Set(['Weaning']);
    $('fDx').value = 'Neumonía grave'; $('fDias').value = '33'; $('fSed').value = 'Escalón 1'; $('fSAS').value = '3';
    $('fHEst').value = 'Estable'; $('fDVA').value = 'Sin requerimientos';
    $('fVA').value = 'TOT'; cascadeVA(); $('fSop').value = 'VM'; cascadeSop(); $('fModo').value = 'CPAP/PS'; renderParams(); if ($('fDiasVM')) $('fDiasVM').value = '33';
    window.CFG = {}; r.apagado = genTexto();
    window.CFG = { TEXTO_CONCISO: true }; r.encendido = genTexto(); r.encTxt = r.encendido; r.encBloques = (window._TXB_ULT || []).length === r.encendido.split('\n').length;
    window.CFG = {};
    return r;
  });
  eq('A · orden y frases', R.a, [
    'KINESIOLOGÍA TURNO DÍA',
    'Paciente crítico crónico, en VM prolongada: 33 días de estadía en UCI y 33 de VM. Dx: neumonía grave.',
    'En proceso de weaning.',
    'Sedado para SAS 3 (escalón 1, fentanilo). GCS 11T.',
    'HDN estable s/DVA.',
    'VAA mediante TOT N° 7.5 a 22 cm de arcada dental (día 33).',
    'Ventila en espontáneo, CPAP + PS, con buena adaptación.',
    'Parámetros: Vti 420 ml, PS 14 cmH2O, FR 18 rpm.', 'PEEP 8 cmH2O.', 'FiO2 30%.',
    'Se realiza KTR + SET, secreciones mucosas ++. Se toma muestra para cultivo de secreciones, pendiente resultado.',
    'Se realiza KTM nivel 2.',
    'Se realiza PVE, sin extubación por indicación médica.',
    'Plan: nueva PVE mañana']);
  eq('…etiquetas alineadas', R.aAlineado, true);
  eq('B · ingreso: controlada con protección pulmonar; KTM y PVE juntas', R.b, [
    'KINESIOLOGÍA TURNO DÍA — INGRESO', 'Paciente ingresa a UCI con diagnóstico de estatus epiléptico.', 'En neuroprotección.',
    'Ventilado en modalidad controlada (ACVC) (día 0 de VM), con buena adaptación, en rango de protección pulmonar.',
    'No se realiza KTM ni PVE por cuadro clínico no resuelto.']);
  eq('C · reintubación: sin fase, el evento arriba, la PVE aparte y sin «protección» (ml/kg 9)', R.c, [
    'KINESIOLOGÍA TURNO DÍA', 'Paciente en 9no día de estadía en UCI.',
    'Evolucionando con falla respiratoria por lo que se reintuba a las 14:20 hrs.',
    'Ventilado en modalidad controlada (ACVC) (día 1 de VM).', 'No se realiza PVE por reintubación reciente.']);
  eq('D · se extubó: la consolidación sí calza; «Queda con»', R.d, ['En proceso de consolidación de weaning.', 'Se realiza PVE, procediendo a extubación a las 10:30.', 'Queda con CNAF.']);
  eq('apagado: el texto de siempre (sin «crítico crónico»)', /crítico crónico/.test(R.apagado), false);
  eq('encendido: la capa actúa en genTexto', /crítico crónico/.test(R.encendido) && /Sedado para SAS 3/.test(R.encendido), true);
  eq('…y las etiquetas siguen 1:1', R.encBloques, true);
  eq('sin errores de página', errs, []);
  await b.close();
  if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
  console.log('\n✅ Texto conciso en orden');
})().catch(e => { console.error(e); process.exit(1); });
