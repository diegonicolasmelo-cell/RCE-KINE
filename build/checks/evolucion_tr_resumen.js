// evolucion_tr_resumen.js — 🫁 Terapia respiratoria en resumen (30-nov-2026, Diego): KTR = controles del turno,
// tos/flujo pico/deglución del celular en la línea y el texto, sin inhaloterapia ni posicionamiento.
const path = require('path');
const { chromium } = require('playwright-core');
const fails = []; const eq = (l, g, w) => { const okk = JSON.stringify(g) === JSON.stringify(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g)); if (!okk) fails.push(l); };
const INFORME = (rut, pet, fechaHora, extra) => `
                         SERVICIO DE SALUD COQUIMBO
                          LABORATORIO CLINICO
                                                                     Nº Petición  : ${pet}
  Nombre          : PACIENTE , DE PRUEBA                    Procedencia                      : HOSP. UCI
   Nº RUT             :  ${rut}                                     Fecha de Ingreso              :  ${fechaHora}
  Edad                :  49
 QUIMICA SANGUINEA
  Proteina C Reactiva                       *  175.0                      mg/l         0.0 - 5.0           Inmunoturbidimétrico
 HEMATOLOGÍA
  Hemoglobina                               **  ${extra.hb}${extra.hb}                            g/dlg/dl         14.014.0 -- 17.517.5         ColorimetríaColorimetría
  Hematocrito                                **  20.220.2            %%           38.038.0 -- 52.052.0        ImpedanciaImpedancia
  Rcto. Plaquetas                           *  ${extra.plaq}                        x10³/µL     150 - 450         Impedancia
 PRUEBAS DE COAGULACIÓN
 INR                                     1.07
 PH Y GASES EN SANGRE
  Analizador RapidPoint 500          Muestra: Sangre Heparina
 Gases Arteriales                                    -
 pH                                           *  7.482                                7.350 - 7.450      Potenciometría
  Presión CO2                               *  31.6                 mm/Hg      35.0 - 45.0        Potenciometría modificada
  Exceso de Base                          0.8                   mmoL/L      -2.0 - 3.0
  Bicarbonato                             25.1                  mmoL/L     21.0 - 28.0
  Presión O2                             93.70                mm/Hg      80.00 - 100.00    Medida amperométrica
  FIO2                                   40.00
 PO2 / FIO2                              2.34                mmHg/%                      Calculado Automático
 COOXIMETRIA
  Saturacion de O2                          *  98.1            %           97.0 - 98.0
 OTROS PARAMETROS
 Na+                                   142.00                  mmol/L     135.00 - 145.00    Potenciometría
 K+                                     ${extra.k}                    mmol/L      3.50 - 5.00        Potenciometría
  Glucosa                                     *  141.00                    mg/dl       70.00 - 110.00     Glucosa oxidada
  Lactato                                      *  0.70                    mmol/L      1.00 - 1.80
* Valor fuera de Rangos de Referencia
Fecha de Informe:   04/09/2026   04:41:48
`;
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
  // 📋 Pegar el informe del laboratorio (30-nov-2026): solo gases y valores importantes; el texto crudo se borra.
  await p.evaluate((t) => { labPegarAbrir(); const ta = $('labTxt'); ta.value = t; labLeer(); }, INFORME('11111111-1', '9040527', '04/09/2026  03:40:04', { hb: '6.8', plaq: '55', k: '3.20' }));
  const L = await p.evaluate(() => ({ crudo: $('labTxt').value, tabla: $('labRes').innerText, rut: /11111111/.test(document.body.innerHTML) }));
  eq('el texto pegado (con nombre y RUT) se borra al leerlo', [L.crudo, L.rut, /PACIENTE/.test(L.tabla)], ['', false, false]);
  eq('lee los gases con su hora', [/pH\s*7,482/.test(L.tabla), /PaFi\s*234/.test(L.tabla), /03:40/.test(L.tabla), /K⁺\s*3,2/.test(L.tabla), /Hb\s*6,8/.test(L.tabla)], [true, true, true, true, true]);
  const U = await p.evaluate(() => { labUsar(); return { gsa: $('cGSA').checked, ph: v('fGsaPh'), hora: v('fGsaHora'), pafi: v('r_pafi'), lab: (ANOTS.find(a => a.k === 'lab') || {}).t }; });
  eq('«Usar» llena la GSA, la PaFi y deja Hb/K como anotación', [U.gsa, U.ph, U.hora, U.pafi, /Hb 6,8/.test(U.lab), /K 3,2/.test(U.lab)], [true, '7.482', '03:40', '234', true, true]);
  // 30-nov-2026: válvula de fonación (P ocluida, corte 12; test de azul) y KTM rápida del celular con su descripción.
  await p.evaluate((previa) => {
    window._EVO = { actual: null, previa, kaptus: { hora: '10:40', nControles: 1, datos: { VENT_VIA_AEREA: 'TQT', VENT_MODO: 'Válvula de fonación', KAP_POCL: 14, KAP_TEST_AZUL: 'negativo' },
      eventos: [{ id: 'k', hora: '11:00', codigo: 'KTM', nombre: 'KTM nivel 3', datos: { realizada: true, estado: 'REALIZADA', nivel: 3, borg: 4, minutos: 20, asistencia: 'Mínima', ims: 3 } }] } };
    DB = [{ ID_CAMA: '4', OCUPADA: true, PATIENT_ID: 'p4', NOMBRE: 'Prueba', VIA_AEREA: 'TQT', SOPORTE: 'Ambiente' }]; abrirPanel('4', false);
  }, previa);
  await p.waitForTimeout(1500);
  const V = await p.evaluate(() => ({ t: $('e2TRRes').innerText.replace(/\s+/g, ' '), vfon: $('cVfon').checked, niv: v('fKTMniv'), borg: v('fBorg'), min: v('fKTMt'), asis: v('fKTMasis'), cant: v('fKtmCant') }));
  eq('válvula: P ocluida 14 = no tolera, y el test de azul', [/P vía aérea ocluida 14 cmH₂O \(no tolera\)/.test(V.t), /Test de azul negativo/.test(V.t), V.vfon], [true, true, true]);
  eq('KTM del celular con su descripción y N° de sesiones', [V.niv, V.borg, V.min, V.asis, V.cant], ['3', '4', '20', 'Mínima', '1']);
  const KR = await p.evaluate(() => ({ res: $('fcKtmCard').classList.contains('e2-res'), t: ($('e2KtmRes') || {}).innerText || '' }));
  eq('1-dic: Rehabilitación con la misma estética (resumen + Corregir)', [KR.res, /KTM nivel 3/.test(KR.t), /Borg 4/.test(KR.t), /Corregir/.test(KR.t)], [true, true, true, true]);
  const AP = await p.evaluate(() => { TL_KAPTUS_EV = [{ CODIGO: 'APK', HORA: '2026-11-30 08:10', FIRMA: 'X', datos: { resultado: 'CUMPLE', marcas: 'a,b,c', siglas: 'DMV' } },
    { CODIGO: 'APK', HORA: '2026-11-30 20:15', datos: { resultado: 'NO_CUMPLE', marcas: 'a', siglas: 'MCC', descripcion: 'PAM baja' } }];
    const d = document.createElement('div'); d.innerHTML = apkListaHTML(); return [...d.querySelectorAll('.apk-t tbody tr')].map(r => [...r.cells].map(c => c.textContent).join(' ')); });
  const AD = await p.evaluate(() => { const d = document.createElement('div'); d.innerHTML = apkListaHTML(); return [d.querySelectorAll('.apk-doc img').length, /PAUTA DE COTEJO/.test(d.textContent)]; });
  eq('1-dic: la pestaña APK muestra el documento oficial con sus 2 logos', AD, [2, true]);
  eq('1-dic: APK por cama, cada documento con su firma (lo más nuevo arriba)', AP, ['30-11-2026 20:15 ✕ No cumple 1 MCC PAM baja', '30-11-2026 08:10 ✓ Cumple 3 DMV ']);
  // 30-nov-2026 · Fase y AET: el evento contradice la fase heredada → aviso con sugerencia; la AET del celular marca el grupo.
  await p.evaluate((previa) => {
    window._EVO = { actual: null, previa: Object.assign({}, previa, { FASE_JSON: '["Consolidación de weaning"]' }), kaptus: { hora: '13:10', datos: { VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM' },
      eventos: [{ id: 'r', hora: '13:05', codigo: 'REINTUBACION', nombre: 'Reintubación', datos: {} }, { id: 'a', hora: '13:20', codigo: 'AET', nombre: 'AET', datos: { grupo: 'IIIC' } }] } };
    DB = [{ ID_CAMA: '4', OCUPADA: true, PATIENT_ID: 'p4', NOMBRE: 'Prueba', VIA_AEREA: 'TOT', SOPORTE: 'VM' }]; abrirPanel('4', false);
  }, previa);
  await p.waitForTimeout(1500);
  const F = await p.evaluate(() => ({ av: ($('e2FaseAv') || {}).innerText || '', aet: $('cAET').checked, g: v('fAETnivel'), ktmVis: (() => { const e = $('fcKtmCard'); return !!e && e.getClientRects().length > 0 && !e.classList.contains('hidden'); })() }));
  eq('la reintubación sugiere «Protección pulmonar»', /Protección pulmonar/.test(F.av), true);
  eq('la AET del celular marca el grupo IIIC (sin KTM)', [F.aet, F.g, /Grupo IIIC/.test(F.av)], [true, 'IIIC', true]);
  await p.evaluate(() => { const b = [...document.querySelectorAll('#e2FaseAv button')].find(x => x.textContent === 'Cambiar'); b.click(); });
  eq('«Cambiar» pone la fase sugerida y el aviso se va', await p.evaluate(() => [[...FASES_SEL][0], /¿Cambiar/.test($('e2FaseAv').innerText)]), ['Protección pulmonar', false]);
  // 30-nov-2026 · Para el próximo turno: lo anotado al recibir llega a «Anotaciones del turno» y la firma es la del celular.
  await p.evaluate((previa) => {
    window._EVO = { actual: null, previa, kaptus: { hora: '10:40', firma: 'MCC', datos: { VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM' },
      eventos: [{ id: 'n', hora: '15:30', codigo: 'NOTA_ENTREGA', nombre: 'Anotado al recibir', datos: { descripcion: 'Vomitó mucho en la tarde' } }] } };
    DB = [{ ID_CAMA: '4', OCUPADA: true, PATIENT_ID: 'p4', NOMBRE: 'Prueba', VIA_AEREA: 'TOT', SOPORTE: 'VM' }]; abrirPanel('4', false);
    const f = $('fFirma'); if (f && ![...f.options].some(o => /MCC/.test(o.value))) f.add(new Option('MCC', 'MCC'));
  }, previa);
  await p.waitForTimeout(1500);
  const N = await p.evaluate(() => ({ an: (ANOTS || []).map(a => a.t), tl: [...document.querySelectorAll('#e2EvLista li')].map(l => l.querySelector('.e2-tl-n').textContent), texto: genTexto() }));
  eq('lo anotado al recibir llega a Anotaciones del turno (sin duplicarse como evento del celular)', [N.an, N.tl.length], [['Vomitó mucho en la tarde'], 1]);
  eq('y se narra en el texto, limpio (sin etiquetas de origen)', [/Vomitó mucho en la tarde/.test(N.texto), /celular|escrito a mano/i.test(N.texto)], [true, false]);
  // 11-dic-2026 (Diego, «eventual TQT» de Carlos): sin la hora en que se escribió; con la fecha en que se anotó. Y si ya
  // estaba guardada con la hora (formato viejo), al rescatar se corrige sola.
  const NT = await p.evaluate(() => {
    ANOTS = [{ t: 'Eventual TQT', h: '09:40' }];
    window._EVO = { actual: null, previa: null, kaptus: { hora: '10:40', firma: 'MCC', datos: { VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM' },
      eventos: [{ id: 'n2', hora: '09:40', fecha: '2026-12-11', codigo: 'NOTA_ENTREGA', nombre: 'Anotado al recibir', datos: { descripcion: 'Eventual TQT' } }] } };
    try { _kaptusEventosAlFormulario(window._EVO.kaptus); } catch (e) { return { err: e.message }; }
    return { an: ANOTS.map(a => a.t + '|' + (a.h || '')), texto: genTexto() };
  });
  eq('el prellenado del celular se puede llamar', NT.err || '', '');
  if (!NT.err) {
    eq('★ nota del celular: texto + fecha en que se anotó, sin hora (y la vieja con hora se corrige)', NT.an, ['Eventual TQT, anotado el 11/12|']);
    eq('★ el texto dice «Eventual TQT, anotado el 11/12.» y nunca «a las 09:40»', [/Eventual TQT, anotado el 11\/12\./.test(NT.texto), /Eventual TQT a las/.test(NT.texto)], [true, false]);
  }
  // 1-dic-2026 · La KTM parte en blanco aunque el turno anterior la haya dejado con nivel, IMT y motivos.
  const KB = await p.evaluate(() => { SHIFT = 'Dia'; $('kf').reset();
    fillFormReplica({ KTM_REALIZADA: 'TRUE', KTM_NIVEL_KTR: '3', KTM_ASISTENCIA: 'Mínima', KTM_IMT: 'TRUE', KTM_NO_RAZON: 'Paciente no coopera', KTM_ALERTA: 'TRUE', VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', _PREVIA_DIA: { KTM_REALIZADA: 'TRUE', KTM_NIVEL_KTR: '3' } });
    return [$('bKTMr').classList.contains('on'), $('bKTMs').classList.contains('on'), $('bKTMn').classList.contains('on'), v('fKTMniv'), v('fKTMasis'), $('cIMT').checked, $('cKTMalert').checked, v('fKtmCant')]; });
  eq('1-dic: la KTM parte en blanco (estado, nivel, asistencia, IMT y alerta)', KB, [false, false, false, '', '', false, false, '1']);
  // 1-dic-2026 · Pauta 22 de succión: documento fiel con 4 evaluaciones por carilla, «Cumple» y cuadro final calculados.
  const SP = await p.evaluate(() => { const it = [
    { supervisor: 'Ana Prueba', fecha: '2026-11-30', resp: '1,1,1,1,1,1,1', supervisado: 'DMV', rut: '11.111.111-1' },
    { supervisor: 'Ana Prueba', fecha: '2026-11-30', resp: '1,1,0,1,1,1,1', supervisado: 'MFB', rut: '22.222.222-2' },
    { supervisor: 'Ana Prueba', fecha: '2026-12-01', resp: '1,1,1,1,1,1,1', supervisado: 'MCC', rut: '33.333.333-3' },
    { supervisor: 'Ana Prueba', fecha: '2026-12-01', resp: '1,1,1,1,1,1,1', supervisado: 'DMV', rut: '44.444.444-4' },
    { supervisor: 'Ana Prueba', fecha: '2026-12-02', resp: '0,1,1,1,1,1,1', supervisado: 'MFB', rut: '55.555.555-5' }];
    const d = document.createElement('div'); d.innerHTML = supHojasHTML(it, '2026-12');
    const tab = [...d.querySelectorAll('.sx-t td:last-child')].map(x => x.textContent);
    return { hojas: d.querySelectorAll('section.sx').length, titulo: /22\. PAUTA DE SUPERVISIÓN/.test(d.textContent), logos: d.querySelectorAll('.sx-h img').length, tab,
      cumple1: [...d.querySelectorAll('section.sx')[0].querySelectorAll('tr.sx-r')].pop().innerText.replace(/\s+/g, ' ').trim(), req: d.querySelectorAll('section.sx')[0].querySelectorAll('.sx-q').length }; });
  eq('1-dic · pauta 22: 5 evaluaciones = 2 carillas, con título y 2 logos', [SP.hojas, SP.titulo, SP.logos], [2, true, 4]);
  eq('1-dic · pauta 22: el cuadro final lo calcula solo (5 aplicadas, 3 cumplen, 2 no, 60 %)', SP.tab, ['5', '3', '2', '60']);
  // 1-dic-2026 · Fase y plan fijados con el engranaje (celular o RCE) llegan a la evolución.
  await p.evaluate((previa) => {
    window._EVO = { actual: null, previa: Object.assign({}, previa, { FASE_JSON: '["Weaning"]' }), kaptus: null };
    DB = [{ ID_CAMA: '4', OCUPADA: true, PATIENT_ID: 'p4', NOMBRE: 'Prueba', VIA_AEREA: 'TOT', SOPORTE: 'VM', METAS_JSON: '{"fase":"Rehabilitación","plan":"Sedente en sillón mañana"}' }]; abrirPanel('4', false);
  }, previa);
  await p.waitForTimeout(1500);
  const FP = await p.evaluate(() => ({ plan: v('fPlanes'), av: ($('e2FaseAv') || {}).innerText || '' }));
  eq('el plan de las metas llena el plan y la fase avisa el cambio', [FP.plan, /Rehabilitación/.test(FP.av)], ['Sedente en sillón mañana', true]);
  // 1-dic-2026 · La cama ya cambió a TOT por la reintubación del celular, pero la evolución de ESE turno abre con
  // el estado de llegada (CNAF) y registra la reintubación (la cifra oficial no se pierde). Al cerrar, la cama vuelve.
  const RI = await p.evaluate((previa) => {
    const tk = (v('gDate') || hoy()) + '-' + SHIFT;
    window._EVO = { actual: null, previa: Object.assign({}, previa, { VENT_VIA_AEREA: 'Natural', VENT_SOPORTE: 'Oxigenoterapia/OAF', VENT_MODO: 'CNAF' }),
      kaptus: { hora: '09:20', datos: { VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'CPAP/PS' },
        eventosVA: [{ id: 'r', codigo: 'REINTUBACION', nombre: 'Reintubación', hora: '09:05', datos: { via: 'TET' } }],
        eventos: [{ id: 'r', codigo: 'REINTUBACION', nombre: 'Reintubación', hora: '09:05', datos: { via: 'TET' } }] } };
    DB = [{ ID_CAMA: '4', OCUPADA: true, PATIENT_ID: 'p4', NOMBRE: 'Prueba', VIA_AEREA: 'TOT', SOPORTE: 'VM', MODO: 'CPAP/PS',
      VA_KAPTUS_JSON: JSON.stringify({ turnoKey: tk, antes: { VIA_AEREA: 'Natural', SOPORTE: 'Oxigenoterapia/OAF', MODO: 'CNAF', FECHA_INICIO_VA: '', TS_INICIO_VA: '' } }) }];
    abrirPanel('4', false);
    return new Promise(r => setTimeout(() => { const decl = typeof _eventoVADeclarado === 'function' ? _eventoVADeclarado() : '';
      const dentro = DB[0].VIA_AEREA; _vaKapRestaurar(); r({ decl, va: v('fVA'), dentro, despues: DB[0].VIA_AEREA }); }, 1500));
  }, previa);
  eq('reintubación del celular: la evolución parte de la LLEGADA (CNAF), el celular la lleva a TOT, y al cerrar la cama vuelve a TOT', [RI.dentro, RI.va, RI.despues], ['Natural', 'TOT', 'TOT']);
  // 30-nov-2026 · Metas en la tarjeta de la cama del RCE: engranaje + chips.
  const MT = await p.evaluate(async () => {
    const c = { ID_CAMA: '4', OCUPADA: true, PATIENT_ID: 'p4', METAS_JSON: '' }; DB = [c];
    const sinMetas = _metasChipsHTML(c), boton = /Metas del paciente/.test(_metasBotonHTML(c));
    metasAbrir('4'); $('mt_pamMin').value = '65'; $('mt_spo2Min').value = '88'; $('mt_spo2Max').value = '92'; $('mt_protPulm').checked = true;
    metasGuardar('4'); await new Promise(r => setTimeout(r, 50));
    return { sinMetas, boton, json: JSON.parse(c.METAS_JSON), chips: _metasChipsHTML(c).replace(/<[^>]+>/g, '|') };
  });
  const PT = await p.evaluate(() => { const c = { ID_CAMA: '4', OCUPADA: true, METAS_JSON: '{"pamMin":65,"spo2Min":88,"spo2Max":92}', METAS_ULT: { hora: '10:40', pam: 72, spo2: 97 } };
    const d = document.createElement('div'); d.innerHTML = _metasChipsHTML(c); return [...d.querySelectorAll('.meta-chip')].map(x => x.className.replace('meta-chip', '').trim() + ':' + x.textContent); });
  eq('en el RCE se pintan con el último control del celular', PT, ['ok:PAM ≥ 65 · 72', 'mal:SpO₂ 88–92 · 97']);
  eq('engranaje en la tarjeta y sin metas no hay chips', [MT.boton, MT.sinMetas], [true, '']);
  eq('al guardar quedan en la cama y se ven como chips', [MT.json.pamMin, MT.json.spo2Max, MT.json.protPulm, /PAM ≥ 65/.test(MT.chips), /SpO₂ 88–92/.test(MT.chips)], [65, 92, true, true, true]);
  eq('sin errores de página', errs, []);
  await b.close();
  console.log(fails.length ? '\n❌ ' + fails.length + ' fallas' : '\n✅ Terapia respiratoria en resumen: todo en orden');
  process.exit(fails.length ? 1 : 0);
})();
