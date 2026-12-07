// eventos_celular_al_texto.js — Los eventos del celular entran al texto, en su sección (7-dic-2026).
// Diego: «en la sección que corresponde a cada uno»; suspensiones: «si se suspende y se reinicia, solo lo final,
// y eso no afecta la estadística». PRD_EVENTOS_DEL_CELULAR_AL_TEXTO.md.
//   1. Cada evento sale una vez, en su bloque (TEXTO_BLOQUES) y con su hora.
//   2. SOLO TEXTO: no marca casillas ni cambia la vía aérea (la estadística no se entera).
//   3. Lo marcado en el PC manda: el mismo evento no se repite.
//   4. Sedación/DVA suspendidas y reiniciadas en un control posterior: no se nombra la suspensión.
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
  await p.evaluate(() => { SHIFT = 'Dia'; document.getElementById('gDate').value = hoy(); });
  const previa = { ID_CAMA: '4', PATIENT_ID: 'p4', TURNO_KEY: '2026-08-08-Noche', VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'ACVC', VENT_PEEP: 10 };
  await p.evaluate(([e]) => { window._EVO = e; DB = [{ ID_CAMA: '4', OCUPADA: true, PATIENT_ID: 'p4', NOMBRE: 'Prueba', VIA_AEREA: 'TOT', SOPORTE: 'VM' }]; abrirPanel('4', false); },
    [{ actual: null, previa, kaptus: null }]);
  await p.waitForTimeout(400);

  const ev = (codigo, hora, datos, nombre) => ({ id: codigo + hora, codigo, hora, datos: datos || {}, nombre: nombre || codigo });
  const EVS = [
    ev('SUSPENSION_SEDACION', '08:00'), ev('FIN_BNM', '08:30'), ev('SUSPENSION_DVA', '09:15'),
    ev('CAMBIO_TUBO', '10:00', { calibre: '7.5', fijacionCm: '22', motivo: 'FUGA' }), ev('AJUSTE_TUBO', '10:20', { fijacionCm: '23', motivo: 'CONTROL_RADIOLOGICO' }),
    ev('DESVINCULACION', '11:00'), ev('RECONEXION', '11:40'), ev('ASISTENCIA', '12:00', { procedimiento: 'Fibrobroncoscopía' }),
    ev('IMAGEN', '12:30', { destino: 'TAC de tórax' }), ev('CULTIVO', '13:00', { muestra: 'Aspirado traqueal' }),
    ev('PRONO', '14:00'), ev('EDUCACION', '15:00', { dirigidaA: 'FAMILIA' }),
    ev('FALLA_POST_EXTUB', '16:00', {}, 'Falla post extubación: estridor')
  ];
  const texto = async (k, antes) => p.evaluate(([k, antes]) => {
    _kaptusTurno = k; if (antes) antes.forEach(id => { $(id).checked = true; });
    const t = genTexto(); const lineas = t.split('\n'); const blq = window._TXB_ULT || [];
    const r = { lineas: lineas.map((x, i) => [blq[i], x]).filter(([b]) => /Ev$/.test(b || '')),
      casillas: ['cCambioTOT', 'cDesvinc', 'cDesvincRecon', 'cMue', 'cPronoEv', 'cEduReal', 'cProcImagen', 'cProcAsistMed'].filter(id => $(id) && $(id).checked), va: v('fVA') };
    if (antes) antes.forEach(id => { $(id).checked = false; });
    return r; }, [k, antes || null]);

  const A = await texto({ hora: '07:00', datos: {}, eventos: EVS });
  eq('cada evento en su bloque y con su hora', A.lineas, [
    ['sedEv', 'Se suspende sedación a las 08:00 hrs.'], ['sedEv', 'Se suspende bloqueo neuromuscular a las 08:30 hrs.'],
    ['hdnEv', 'Se suspenden drogas vasoactivas a las 09:15 hrs.'],
    ['vaEv', 'Se realiza cambio de TOT a las 10:00 hrs (N° 7,5, fijación 22 cm) por fuga.'],
    ['vaEv', 'Se ajusta fijación del TOT a 23 cm a las 10:20 hrs por control radiológico.'],
    ['vaEv', 'Se desvincula de VM a las 11:00 hrs.'], ['vaEv', 'Se reconecta a VM a las 11:40 hrs.'],
    ['vaEv', 'Se asiste en fibrobroncoscopía a las 12:00 hrs.'], ['vaEv', 'Traslado a imagenología (TAC de tórax) a las 12:30 hrs.'],
    ['trEv', 'Se toma muestra de aspirado traqueal para cultivo a las 13:00 hrs.'], ['trEv', 'Se prona a las 14:00 hrs.'],
    ['rehEv', 'Se realiza educación a la familia a las 15:00 hrs.'],
    ['extEv', 'Falla post extubación: estridor (16:00 hrs).']
  ]);
  eq('solo texto: ninguna casilla se marca y la vía aérea no cambia', [A.casillas, A.va], [[], 'TOT']);

  const B = await texto({ hora: '07:00', datos: {}, eventos: EVS }, ['cCambioTOT', 'cMue', 'cPronoEv', 'cEduReal', 'cDesvinc', 'cDesvincRecon']);
  eq('lo marcado en el PC manda: no se repite', B.lineas.map(x => x[1].split(' a las')[0]), ['Se suspende sedación', 'Se suspende bloqueo neuromuscular', 'Se suspenden drogas vasoactivas',
    'Se ajusta fijación del TOT a 23 cm', 'Se asiste en fibrobroncoscopía', 'Traslado a imagenología (TAC de tórax)', 'Falla post extubación: estridor (16:00 hrs).']);

  const C = await texto({ hora: '12:00', datos: { KAP_SED_DETALLE: 'Propofol 20 ml/h', KAP_DVA_DETALLE: 'Noradrenalina 0,1 mcg/kg/min' },
    eventos: [ev('SUSPENSION_SEDACION', '08:00'), ev('SUSPENSION_DVA', '09:00'), ev('FIN_BNM', '08:30'), ev('INICIO_BNM', '10:00')] });
  eq('suspendidas y reiniciadas en un control posterior: solo lo final (no se nombra la suspensión)', C.lineas, []);
  const D = await texto({ hora: '07:30', datos: { KAP_SED_DETALLE: 'Propofol 20 ml/h' }, eventos: [ev('SUSPENSION_SEDACION', '08:00')] });
  eq('el control con la droga es ANTERIOR a la suspensión: la suspensión vale', D.lineas, [['sedEv', 'Se suspende sedación a las 08:00 hrs.']]);
  const E = await texto(null);
  eq('sin celular, el texto no cambia', E.lineas, []);
  eq('sin errores de página', errs, []);
  await b.close();
  if (fails.length) { console.log('\n❌ ' + fails.length + ' FALLAS'); process.exit(1); }
  console.log('\n✅ TODO OK');
})().catch(e => { console.error(e); process.exit(1); });
