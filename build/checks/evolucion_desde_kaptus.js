// evolucion_desde_kaptus.js — 📱 La evolución del RCE se alimenta del celular (7.15, 23-nov-2026).
// Diego: «en la evolución deberían cambiarse igual los valores para que el texto esté actualizado».
// Eligió la opción automática:
//   1. Servidor: GET_EVO_TURNO manda el ÚLTIMO control de Kaptus del turno (no uno de otro turno,
//      ni uno anulado).
//   2. Turno NUEVO: encima de lo replicado se cargan los valores del celular (parámetros, FiO2,
//      GCS, SAS, «sin DVA») y quedan marcados en verde con la hora.
//   3. La vía aérea y el soporte del celular MANDAN (Diego: «generalmente irá adelante siempre»),
//      pero se aplican después de la foto de llegada: el RCE sigue pidiendo declarar el evento.
//   4. Turno YA GUARDADO: no se pisa nada; aparece «Actualizar con el celular» y al tocarlo carga.
// Uso: node build/checks/evolucion_desde_kaptus.js
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

(async () => {
  const v2 = path.resolve(__dirname, '..', '..', 'v2');
  const fails = [];
  const eq = (l, g, w) => { const okk = JSON.stringify(g) === JSON.stringify(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g)); if (!okk) fails.push(l); };

  /* ══ 1 · SERVIDOR ══ */
  console.log('1 · Servidor — el último control de Kaptus del turno viaja con la evolución');
  {
    const DB = { EVOLUCIONES: [{ ID_EVOLUCION: 'CAMA_4_2026-08-08-Dia', ID_CAMA: '4', PATIENT_ID: 'p4', TURNO_KEY: '2026-08-08-Dia', VENT_MODO: 'CPAP/PS' }] };
    global.repoLeerTodos = (h, c, v) => { let f = (DB[h] || []).slice(); if (c !== undefined) f = f.filter(r => String(r[c]) === String(v)); return f; };
    global.esVerdadero = v => v === true || v === 'TRUE';
    global.ok = d => ({ ok: true, data: d });
    global.err = (m, c) => ({ ok: false, error: m, codigo: c });
    global.ERR = { VALIDACION: 'V', INTERNO: 'I' };
    global._pronoAbiertoTS = () => '';
    global.kaptusControlesDeEpisodio = () => [
      { TURNO_KEY: '2026-08-08-Noche', HORA_TOMA: '2026-08-08 22:00', ESTADO: 'vigente', FIRMA: 'X', datos: { VENT_PEEP: 99 } },
      { TURNO_KEY: '2026-08-09-Dia', HORA_TOMA: '2026-08-09 08:00', ESTADO: 'vigente', FIRMA: 'ABC', datos: { VENT_PEEP: 5, RESP_SECR_QTY: 'moderada', HEMO_DVA: 'Sí', KAP_DVA_DETALLE: 'Noradrenalina 0,1 mcg/kg/min' } },
      { TURNO_KEY: '2026-08-09-Dia', HORA_TOMA: '2026-08-09 10:40', ESTADO: 'vigente', FIRMA: 'ABC', datos: { VENT_PEEP: 7 } },
      { TURNO_KEY: '2026-08-09-Dia', HORA_TOMA: '2026-08-09 13:00', ESTADO: 'anulado', FIRMA: 'ABC', datos: { VENT_PEEP: 50 } }];
    const src = fs.readFileSync(path.join(v2, 'svc_evoluciones.gs'), 'utf8');
    eval(src.replace(/^[\s\S]*?function obtenerEvoTurno/, 'function obtenerEvoTurno').replace(/function obtenerEvolucionesRecientes[\s\S]*$/, ''));
    eval(src.match(/function obtenerEvolucionPrevia[\s\S]*?\n}\n/)[0]);
    const r = obtenerEvoTurno('4', '2026-08-09-Dia', 'p4');
    // 30-nov-2026: la serie de los 3 últimos controles viaja aparte (estado hemodinámico); aquí se miran los datos.
    eq('viajan los 3 últimos controles para el estado hemodinámico', (r.data.kaptus.serie || []).length, 3);
    delete r.data.kaptus.serie;
    eq('de cada dato, el último anotado EN ESTE turno (la secreción de las 08:00 sigue)', r.data.kaptus, { hora: '10:40', firma: 'ABC', datos: { VENT_PEEP: 7, RESP_SECR_QTY: 'moderada' }, nControles: 2 });
    eq('…pero las bombas valen las del ÚLTIMO control: la noradrenalina de las 08:00 ya se suspendió', r.data.kaptus.datos.HEMO_DVA, undefined);
    eq('sin controles en el turno, no trae nada', obtenerEvoTurno('4', '2026-08-10-Dia', 'p4').data.kaptus, null);
  }

  /* ══ 2-4 · CLIENTE ══ */
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => {
    window.google = { script: { run: { withSuccessHandler(okF) { return { withFailureHandler() { return {
      api(a) { setTimeout(() => okF({ ok: true, data: (a === 'GET_CONFIG_UI' ? { NUM_CAMAS: 12, BANNERS: {} } : a === 'GET_EVO_TURNO' ? window._EVO : null) }), 5); }
    }; } }; } } } };
  });
  await p.goto('file://' + path.resolve(v2, 'index.html'));
  await p.waitForTimeout(500);
  const previa = { ID_CAMA: '4', PATIENT_ID: 'p4', TURNO_KEY: '2026-08-08-Noche', VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'ACVC',
    VENT_PEEP: 10, VENT_FIO2: 60, VENT_VT: 450, VENT_FR: 18, SED_SAS: '2', SED_GCS_O: '1', SED_GCS_M: '1', HEMO_DVA: 'DVA dosis media' };
  const kaptus = { hora: '10:40', firma: 'ABC', datos: { VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'CPAP/PS', VENT_PEEP: 6, VENT_PS: 8,
    VENT_FIO2: 35, SED_GCS_O: 3, SED_GCS_M: 6, SED_SAS: 4 } };
  const abrir = async evo => {
    await p.evaluate(e => { window._EVO = e; DB = [{ ID_CAMA: '4', OCUPADA: true, PATIENT_ID: 'p4', NOMBRE: 'Prueba', VIA_AEREA: 'TOT', SOPORTE: 'VM' }]; abrirPanel('4', false); }, evo);
    await p.waitForTimeout(400);
  };

  console.log('\n2 · Turno nuevo: los valores del celular encima de lo replicado');
  await abrir({ actual: null, previa, kaptus });
  const R2 = await p.evaluate(() => ({ modo: v('fModo'), peep: v('r_peep'), fio2: v('r_fio2'), ps: v('r_ps'), sas: v('fSAS'), gcsO: v('fGCSO'), gcsM: v('fGCSM'),
    dva: v('fDVA'), marcados: document.querySelectorAll('.desde-kaptus').length, verde: $('r_peep').classList.contains('desde-kaptus'),
    titulo: $('r_peep').title, aviso: $('spRepInfo').textContent, va: v('fVA'), sop: v('fSop') }));
  eq('el modo cambia (misma vía aérea y soporte)', R2.modo, 'CPAP/PS');
  eq('PEEP, PS y FiO2 del celular', [R2.peep, R2.ps, R2.fio2], ['6', '8', '35']);
  eq('SAS y GCS del celular', [R2.sas, R2.gcsO, R2.gcsM], ['4', '3', '6']);
  eq('sin DVA en el celular ⇒ «Sin requerimientos»', R2.dva, 'Sin requerimientos');
  eq('los campos cargados quedan en verde con la hora', [R2.verde, /10:40/.test(R2.titulo)], [true, true]);
  eq('el encabezado dice que vino del celular', /del celular · control de las 10:40/.test(R2.aviso), true);

  console.log('\n3 · La vía aérea del celular manda (Kaptus va adelante): su evento se anuncia en el RCE');
  await abrir({ actual: null, previa, kaptus: { hora: '11:00', datos: { VENT_VIA_AEREA: 'Natural', VENT_SOPORTE: 'Oxigenoterapia/OAF', VENT_MODO: 'CNAF', VENT_FIO2: 40 },
    eventosVA: [{ codigo: 'EXTUBACION', nombre: 'Extubación', hora: '10:30' }] } });
  const R3 = await p.evaluate(() => ({ va: v('fVA'), sop: v('fSop'), modo: v('fModo'), verde: $('fVA').classList.contains('desde-kaptus'), llegada: _iniVA,
    anunciado: _evVAAnunciado, aviso: $('spRepInfo').textContent, avisos: _avisosTransicion().map(a => a.ev), editable: !$('fVA').disabled }));
  eq('vía aérea, soporte y modo quedan los del celular', [R3.va, R3.sop, R3.modo], ['Natural', 'Oxigenoterapia/OAF', 'CNAF']);
  eq('la extubación queda anunciada en «¿Qué pasó hoy con la vía aérea?»', R3.anunciado, 'ext');
  eq('…la vía aérea queda en verde y se puede corregir en el RCE', [R3.verde, R3.editable], [true, true]);
  eq('la llegada sigue siendo la del RCE', R3.llegada, 'TOT');
  eq('el encabezado nombra el cambio y el evento del celular', /TOT VM → Natural Oxigenoterapia\/OAF \(Extubación 10:30\)/.test(R3.aviso), true);
  eq('al guardar, el RCE pide completar la extubación (PVE o tipo)', R3.avisos, ['ext']);

  console.log('\n3b · Sin evento en el celular, la vía aérea no se mueve: se avisa');
  await abrir({ actual: null, previa, kaptus: { hora: '11:00', datos: { VENT_VIA_AEREA: 'Natural', VENT_SOPORTE: 'CNAF', VENT_FIO2: 40 } } });
  const R3b = await p.evaluate(() => ({ va: v('fVA'), anunciado: _evVAAnunciado, aviso: $('spRepInfo').textContent }));
  eq('la vía aérea sigue la del RCE', [R3b.va, R3b.anunciado], ['TOT', 'nada']);
  eq('…y el encabezado lo dice', /El celular dice Natural CNAF sin evento/.test(R3b.aviso), true);

  console.log('\n5 · Los EVENTOS del celular llenan el bloque PVE · extubación · reintubación');
  const kNat = (evs) => ({ hora: '11:00', datos: { VENT_VIA_AEREA: 'Natural', VENT_SOPORTE: 'Oxigenoterapia/OAF', VENT_MODO: 'CNAF', VENT_FIO2: 40 }, eventos: evs,
    eventosVA: evs.filter(e => /EXTUB|REINTUB/.test(e.codigo)) });
  await abrir({ actual: null, previa, kaptus: kNat([
    { codigo: 'PVE', hora: '09:55', datos: { duracionMin: 30 } }, { codigo: 'PVE_FIN', hora: '10:25', datos: { exitosa: true } },
    { codigo: 'EXTUBACION', nombre: 'Extubación', hora: '10:30', datos: { dispositivo: 'CNAF' } }]) });
  const R5 = await p.evaluate(() => ({ pve: v('fPVEval'), res: document.querySelector('input[name="pveRes"]:checked')?.value, sup: document.querySelector('input[name="pveSupExt"]:checked')?.value,
    hora: v('fExtHora'), ext: _extOcurrio(), avisos: _avisosTransicion().map(a => a.ev), va: v('fVA'), aviso: $('spRepInfo').textContent }));
  eq('PVE superada y extubada a las 10:30', [R5.pve, R5.res, R5.sup, R5.hora, R5.ext], ['si', 'superada', 'si', '10:30', true]);
  eq('la vía aérea queda Natural y el RCE no pide más evento', [R5.va, R5.avisos], ['Natural', []]);
  eq('el encabezado dice qué vino del celular', /Del celular: PVE superada y extubación 10:30/.test(R5.aviso), true);

  await abrir({ actual: null, previa, kaptus: kNat([{ codigo: 'AUTOEXTUBACION', nombre: 'Autoextubación', hora: '03:10', datos: { dispositivo: 'CNAF' } }]) });
  const R5b = await p.evaluate(() => ({ pve: v('fPVEval'), sin: $('cExtSinPve').checked, tipo: document.querySelector('input[name="extTipo"]:checked')?.value, hora: v('fExtHoraNo'), ext: _extOcurrio() }));
  eq('autoextubación: sin PVE, con su tipo y su hora', R5b, { pve: 'no', sin: true, tipo: 'autoextubacion', hora: '03:10', ext: true });

  await abrir({ actual: null, previa, kaptus: { hora: '11:00', datos: { VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM' }, eventos: [{ codigo: 'PVE_NO_REALIZADA', hora: '09:00', datos: { razon: 'Inestabilidad hemodinámica' } }] } });
  eq('PVE no realizada con su razón', await p.evaluate(() => [v('fPVEval'), v('fPveSCraz')]), ['no', 'Inestabilidad hemodinámica']);

  await abrir({ actual: null, previa, kaptus: { hora: '15:00', datos: { VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'ACVC' }, eventos: [
    { codigo: 'PVE_FIN', hora: '10:25', datos: { exitosa: true } }, { codigo: 'EXTUBACION', hora: '10:30', datos: {} },
    { codigo: 'REINTUBACION', hora: '14:00', datos: { via: 'TET', calibre: '7.5', fijacionCm: '22', motivo: 'Edema laríngeo post extubación' } }] } });
  const R5d = await p.evaluate(() => ({ cb: $('cReintub').checked, hora: v('fReintubHoraN1'), raz: v('fReintubRaz'), va: v('fVA'), dialogo: !!document.querySelector('.uiconfirm.on, #uiConfirm.on') }));
  eq('reintubación 14:00 con su motivo, sin cuadro de confirmación', [R5d.cb, R5d.hora, R5d.raz, R5d.dialogo], [true, '14:00', 'Edema laríngeo post extubación', false]);
  eq('…y la vía aérea vuelve a TOT', R5d.va, 'TOT');

  console.log('\n6 · Sedación, presión, FC, secreción, KTM con EMS, IMT y CAM-ICU (25-nov-2026)');
  await abrir({ actual: null, previa, kaptus: { hora: '10:40', datos: { VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', SED_TIPO: 'Escalón 3', SED_FARMACOS: 'Fentanyl, Propofol',
    KAP_PAS: 118, KAP_PAD: 66, KAP_PAM: 83.3, KAP_FC: 112, RESP_SECR_QTY: 'abundante',
    HEMO_DVA: 'Sí', HEMO_NUM_DVA: 2, KAP_DVA_NIVEL: 'ALTA', KAP_DVA_DETALLE: 'Noradrenalina 0,35 mcg/kg/min · Vasopresina 0,03 UI/min', KAP_SED_DETALLE: 'Fentanilo 1,2 mcg/kg/h (esc. 3)' }, eventos: [
    { codigo: 'KTM', hora: '11:00', datos: { realizada: true, nivel: 3, ems: true } }, { codigo: 'IMT', hora: '11:30', datos: {} },
    { codigo: 'EVALUACION', hora: '12:00', datos: { escala: 'CAM_ICU', total: 1 } }] } });
  const R6 = await p.evaluate(() => ({ sed: v('fSed'), farm: _sedFarmLista(), pa: v('fPA') + ' (' + v('fPAMv') + ')', fc: v('fFC'), dva: v('fDVA'), hest: v('fHEst'),
    bombas: $('e2Bombas').textContent, sedantes: ($('e2Sedantes') || {}).textContent || '', qty: v('fSecrQty'), niv: v('fKTMniv'),
    ems: $('cEMS').checked, imt: $('cIMT').checked, cam: v('fCAMICU'), txt: genTexto() }));
  eq('sedación con escalón y fármacos', [R6.sed, R6.farm], ['Escalón 3', ['Fentanyl', 'Propofol']]);
  eq('PA, PAM y FC como números', [R6.pa, R6.fc], ['118/66 (83)', '112']);
  eq('DVA del semáforo (alta) e «Inestable» sugerido', [R6.dva, R6.hest], ['DVA dosis alta', 'Inestable']);
  eq('las bombas con su dosis, en Hemodinamia y en Sedación', [/Noradrenalina 0,35/.test(R6.bombas) && /Vasopresina/.test(R6.bombas), /Fentanilo 1,2/.test(R6.sedantes)], [true, true]);
  eq('cantidad de secreción abundante = +++', R6.qty, '+++');
  eq('KTM nivel 3 con EMS, e IMT', [R6.niv, R6.ems, R6.imt], ['3', true, true]);
  eq('CAM-ICU positivo', R6.cam, 'pos');
  await p.evaluate(() => { $('fHEst').value = 'Estable'; $('fDVA').value = 'Sin requerimientos'; });
  eq('el texto narra la presión y la FC', /PA 118\/66 \(PAM 83\) mmHg, FC 112 lpm/.test(await p.evaluate(() => genTexto())), true);

  console.log('\n4 · Turno ya guardado: no se pisa; se ofrece el botón');
  await abrir({ actual: Object.assign({}, previa, { TURNO_KEY: '2026-08-09-Dia' }), previa, kaptus });
  const R4 = await p.evaluate(() => ({ peep: v('r_peep'), boton: !!$('spRepInfo').querySelector('button'), marcados: document.querySelectorAll('.desde-kaptus').length }));
  eq('lo guardado no cambia', [R4.peep, R4.marcados], ['10', 0]);
  eq('aparece «Actualizar con el celular»', R4.boton, true);
  const R4b = await p.evaluate(() => { _kaptusActualizar(); return { peep: v('r_peep'), dirty: _formDirty }; });
  eq('al tocarlo, carga los valores del celular', R4b, { peep: '6', dirty: true });

  // 28-nov-2026: lo que el celular anotaba y no llegaba (PIC, DVE, asincronía, nota) cae en su casilla.
  const R9 = await p.evaluate(() => {
    if ($('fNota')) $('fNota').value = '';
    _kaptusAlFormulario({ hora: '08:00', firma: 'DMV', datos: { KAP_PIC: 14, KAP_DVE: 'abierta', KAP_DVE_ALT: 15, KAP_ASINCRONICO: true, KAP_OBS: 'Familia avisada' } });
    return { pic: v('fPIC'), dve: $('cDVE') ? $('cDVE').checked : null, alt: v('fDVEalt'), nota: v('fNota'), adapt: $('sAdapt') ? v('sAdapt') : 'sin-select' };
  });
  eq('PIC, DVE, nota y asincronía del celular llegan al formulario', [R9.pic, R9.dve, R9.alt, R9.nota, ['Asincrónico', 'sin-select'].includes(R9.adapt)], ['14', true, '15', 'Familia avisada', true]);

  eq('sin errores de página', errs, []);
  await b.close();
  if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
  console.log('\n✅ La evolución se alimenta del celular: todo en orden');
})().catch(e => { console.error(e); process.exit(1); });
