// regresion_ui.js — Regresión de UI en Chromium: VA replicada robusta,
// fase clínica con «sin cambios» y tablero VM con ids vacíos.
// Uso: node build/checks/regresion_ui.js (requiere playwright-core)
const { chromium } = require('playwright-core');
const path = require('path');

(async () => {
  const b = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH||'/opt/pw-browsers/chromium' });
  const p = await b.newPage({ viewport:{width:1100,height:900} });
  const errs=[]; p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{if(m.type()==='error')errs.push('c:'+m.text());});
  await p.addInitScript(()=>{
    window._ll=[];
    window.google={script:{run:{withSuccessHandler(ok){return{withFailureHandler(){return{
      api(a,d){ window._ll.push({a,d}); setTimeout(()=>ok({ok:true,data:(a==='GET_CONFIG_UI'?{NUM_CAMAS:12,BANNERS:{}}:null)}),5); }
    };}};}}}};
  });
  await p.goto('file://'+path.resolve(__dirname,'..','..','v2','index.html'));
  await p.waitForTimeout(500);
  const fails=[]; const eq=(l,g,w)=>{const okk=String(g)===String(w);console.log((okk?'✅':'❌')+' '+l+': '+JSON.stringify(g));if(!okk)fails.push(l);};

  // ── BUG 2: VA robusta ──
  // 🔴 REGLA CAMBIADA EL 7-sep-2026 (reporte de Diego, cama 17). Hasta la
  // v6.13 este bloque exigía que un valor válido del turno anterior se
  // replicara SIEMPRE, incluso pisando la vía aérea de la cama. Eso ERA el
  // bug: con una fila previa terminada en «Natural», el formulario se abría
  // sin tubo aunque la cama dijera TOT, y al guardar el servidor borraba
  // FECHA_INICIO_VA — días de VM y de TOT a 0. Ahora MANDA LA CAMA, que es el
  // estado vigente; el turno anterior es una foto que puede haber envejecido.
  // Lo que NO cambió: un valor con basura nunca borra la selección.
  // La regla completa vive en checks/pve_no_toca_los_dias.js.
  const VA = await p.evaluate(()=>{
    $('sp').classList.add('on'); $('kf').reset(); $('cIng').value='false'; $('cBed').value='3';
    const r={};
    // a) la cama SIN vía aérea: ahí sí sirve la del turno anterior
    DB=[{ID_CAMA:'3',VIA_AEREA:'',SOPORTE:'',MODO:''}];
    $('fVA').value=''; fillFormReplica({VENT_VIA_AEREA:'TOT',VENT_SOPORTE:'VM',VENT_MODO:'CPAP/PS'}); r.sinCama=$('fVA').value;
    // b) la cama CON vía aérea y el turno anterior con otra → manda la cama
    DB=[{ID_CAMA:'3',VIA_AEREA:'TQT',SOPORTE:'VM',MODO:'CPAP/PS'}];
    $('fVA').value='TQT'; fillFormReplica({VENT_VIA_AEREA:'TOT',VENT_SOPORTE:'VM',VENT_MODO:'CPAP/PS'}); r.mandaCama=$('fVA').value;
    // c) el caso que rompió la cama 17: el turno anterior terminó extubado
    $('fVA').value='TQT'; fillFormReplica({VENT_VIA_AEREA:'TQT',VENT_SOPORTE:'VM',VENT_VIA_AEREA_FINAL:'Natural',VENT_SOPORTE_FINAL:'Ambiente'});
    r.exFinal=$('fVA').value; r.exSop=$('fSop').value;
    // d) valor inválido → conserva lo que había (TQT de la cama)
    $('fVA').value='TQT'; fillFormReplica({VENT_VIA_AEREA:'xxx',VENT_SOPORTE:'VM'}); r.invalido=$('fVA').value;
    return r;
  });
  eq('sin vía aérea en la cama, se replica la del turno anterior', VA.sinCama, 'TOT');
  eq('★ con vía aérea en la cama, MANDA LA CAMA', VA.mandaCama, 'TQT');
  eq('★ un turno anterior terminado en «Natural» no destuba a la cama', VA.exFinal, 'TQT');
  eq('★ …ni le baja el soporte', VA.exSop, 'VM');
  eq('VA basura → NO borra la selección previa', VA.invalido, 'TQT');

  // fillForm (turno guardado) con VA vacía → cae a la cama
  const VF = await p.evaluate(()=>{
    $('kf').reset(); $('cBed').value='3'; DB=[{ID_CAMA:'3',VIA_AEREA:'TQT',SOPORTE:'VM',MODO:'CPAP/PS'}];
    $('fVA').value=''; fillForm({VENT_VIA_AEREA:'',VENT_SOPORTE:''}); return $('fVA').value;
  });
  eq('turno guardado con VA vacía → usa la VA de la cama', VF, 'TQT');

  // ── BUG 3: Fase "sin cambios" ──
  const FA = await p.evaluate(()=>{
    FASES=['Weaning','Rehabilitación','Neuroprotección'];
    $('kf').reset(); $('cBed').value='3';
    fillFormReplica({FASE_JSON:'["Weaning"]',VENT_VIA_AEREA:'TQT',VENT_SOPORTE:'VM'});
    const her=_faseHeredada, amber=document.getElementById('faseChips').classList.contains('fase-heredada') && (document.getElementById('faseSel')||{}).value==='Weaning',   // v7.15: lista desplegable
      conf=!!document.querySelector('#faseChips .fase-chip-conf');
    return {her,amber,conf};
  });
  eq('fase replicada → heredada (ámbar)', FA.her && FA.amber, true);
  eq('aparece chip "✓ Sin cambios"', FA.conf, true);
  const FC = await p.evaluate(()=>{ confirmarFaseHeredada();
    return { her:_faseHeredada, amber:!!document.querySelector('#faseChips .fase-chip.her'), conf:!!document.querySelector('#faseChips .fase-chip-conf') }; });
  eq('confirmar quita el ámbar y el chip', !FC.her && !FC.amber && !FC.conf, true);
  const FT = await p.evaluate(()=>{ fillFormReplica({FASE_JSON:'["Weaning"]'}); const antes=_faseHeredada;
    toggleFase('Rehabilitación'); return { antes, despues:_faseHeredada, sel:FASES_SEL.has('Rehabilitación') }; });
  eq('cambiar una fase también confirma (quita heredada)', FT.antes && !FT.despues && FT.sel, true);

  // ── BUG 4: los procedimientos son del turno — la réplica NO los arrastra ──
  const PR = await p.evaluate(()=>{
    $('kf').reset(); $('cBed').value='3'; DB=[{ID_CAMA:'3',VIA_AEREA:'TOT',SOPORTE:'VM'}];
    PROCS=['VIEJO'];
    fillFormReplica({PROC_JSON:'["IMT","INGRESO","ECOGRAFÍA"]',VENT_VIA_AEREA:'TOT',VENT_SOPORTE:'VM'});
    return { n:PROCS.length, chips:document.querySelectorAll('#procChips .chip, #procChips .proc-chip').length };
  });
  eq('réplica: chips manuales parten vacíos (nada arrastrado)', PR.n, 0);

  // ── BUG 5: terapia física replica DÍA→DÍA (la noche parte limpia) ──
  const TF = await p.evaluate(()=>{
    $('kf').reset(); $('cBed').value='3'; DB=[{ID_CAMA:'3',VIA_AEREA:'TOT',SOPORTE:'VM'}];
    const r={};
    // Noche: aunque la previa traiga IMT/EMS, el bloque parte limpio (sin fantasma)
    SHIFT='Noche';
    fillFormReplica({KTM_IMT:'TRUE',KTM_EMS:'TRUE',KTM_REALIZADA:'TRUE',KTM_NIVEL_KTR:'3',VENT_VIA_AEREA:'TOT',VENT_SOPORTE:'VM'});
    r.nocheIMT=$('cIMT').checked; r.nocheEMS=$('cEMS').checked;
    r.nocheKTMr=$('cKTMr').checked; r.nocheOculto=$('fcKtmCard').classList.contains('hidden');
    // Día con previa Noche: la pauta llega desde la última evolución de DÍA adjunta
    SHIFT='Dia'; $('kf').reset();
    fillFormReplica({KTM_IMT:false,KTM_REALIZADA:false,VENT_VIA_AEREA:'TOT',VENT_SOPORTE:'VM',
      _PREVIA_DIA:{KTM_IMT:'TRUE',KTM_IMT_FREQ:'3',KTM_REALIZADA:'TRUE',KTM_NIVEL_KTR:'2'}});
    r.diaIMT=$('cIMT').checked; r.diaFreq=v('fIMTfreq'); r.diaKTMr=$('cKTMr').checked;
    return r;
  });
  eq('noche: IMT/EMS NO se arrastran (sin sesión fantasma)', !TF.nocheIMT && !TF.nocheEMS, true);
  eq('noche: KTM forzada a "no realizada" y tarjeta oculta', !TF.nocheKTMr && TF.nocheOculto, true);
  // 1-dic-2026 (Diego): «la KTM siempre parte en blanco»: de día tampoco se hereda la pauta del turno anterior.
  eq('día: la KTM parte en BLANCO (no hereda estado ni pauta del turno anterior)', [TF.diaIMT, TF.diaKTMr, TF.diaFreq], [false, false, '']);

  // ── CUFF: verificación por turno, sin roce y sin réplica ──
  const CU = await p.evaluate(()=>{
    $('kf').reset(); $('cBed').value='3'; DB=[{ID_CAMA:'3',VIA_AEREA:'TOT',SOPORTE:'VM'}];
    window.CFG={NUM_CAMAS:12,BANNERS:{},CUFF_MIN:20,CUFF_MAX:30,PTT_OK:10,PTT_ALERTA:12};
    const r={};
    // Gate: sin vía aérea artificial no existe la fila
    $('fVA').value='Natural'; cuffGate(); r.natural=$('dCuff').classList.contains('hidden');
    $('fVA').value='TOT'; cuffGate(); r.tot=!$('dCuff').classList.contains('hidden');
    r.meta=$('cuffMeta').textContent;
    // Un toque marca; solo «ajusté» pide número
    setCuff('rango');
    r.estRango=$('fCuffEst').value; r.pideValor=!$('dCuffVal').classList.contains('hidden');
    setCuff('ajuste');
    r.estAjuste=$('fCuffEst').value; r.pideAjuste=!$('dCuffVal').classList.contains('hidden');
    $('fCuffVal').value='16';
    setCuff('rango'); r.limpiaValor=$('fCuffVal').value;
    // No se replica del turno anterior
    setCuff('rango');
    fillFormReplica({VENT_CUFF_EST:'rango',VENT_CUFF_CMH2O:'24',VENT_VIA_AEREA:'TOT',VENT_SOPORTE:'VM'});
    r.trasReplica=$('fCuffEst').value;
    // Semáforo de la presión transtraqueal
    const ptt=x=>{ $('fPVA').value=x; interpPTT(); return $('pttChip').className.replace('disp-chip ',''); };
    r.ptt8=ptt(8); r.ptt11=ptt(11); r.ptt18=ptt(18);
    return r;
  });
  eq('cuff: oculto sin vía aérea artificial', CU.natural, true);
  eq('cuff: visible con TOT', CU.tot, true);
  eq('cuff: rango leído de CONFIG', CU.meta, '20-30 cmH₂O');
  eq('cuff: «en rango» NO pide número (cero roce)', CU.estRango==='rango' && !CU.pideValor, true);
  eq('cuff: solo «ajusté» pide el valor', CU.estAjuste==='ajuste' && CU.pideAjuste, true);
  eq('cuff: al volver a «en rango» se limpia el valor', CU.limpiaValor, '');
  eq('cuff: NO se replica del turno anterior', CU.trasReplica, '');
  eq('P. transtraqueal ≤10 → permeable', CU.ptt8, 'disp-ok');
  eq('P. transtraqueal 11-12 → límite', CU.ptt11, 'disp-warn');
  eq('P. transtraqueal >12 → sugiere obstrucción', CU.ptt18, 'disp-bad');

  // ── BUG 6 (v4): ingreso con VA Natural que se intuba EL MISMO TURNO ──
  const IN = await p.evaluate(()=>{
    $('kf').reset(); $('cBed').value='5'; $('cIng').value='true';
    DB=[{ID_CAMA:'5',OCUPADA:true}];
    // estado limpio de episodio (en la app lo hace abrirPanel)
    _vmHistFlag=false; _diasVMPrevios=0; _diasVMEpisodio=0; _nReintub=0;
    _diasTOTBase=0; _diasTQTBase=0; _vaAnterior=''; _vaAntesIntub='';
    const r={};
    // (i) natural todo el turno: la sección de intubación está DISPONIBLE
    $('fVA').value='Natural'; cascadeVA(); updateVAUI();
    r.natural={ intub:!$('dIntubSec').classList.contains('hidden'),
      ext:$('dExtSec').classList.contains('hidden'), rein:$('dReintubSec').classList.contains('hidden'),
      decan:$('dDecanSec').classList.contains('hidden'), tqt:$('dTqtSec').classList.contains('hidden') };
    // (ii) natural → IOT el mismo turno. v4.3: la intubación YA NO pisa la
    // terapia ventilatoria de arriba (ese estado previo es lo que justifica el
    // procedimiento); el evento trae su propio panel «queda con».
    $('fSop').value='Oxigenoterapia/OAF'; cascadeSop();
    $('fModo').value='CNAF'; renderParams();
    $('cIntubO').checked=true; hIntub();
    $('fIntubHora').value='14:20'; $('fIntubDet').value='shock séptico';
    $('poIntubModo').value='ACVC';
    r.iot={ va:v('fVA'), sop:v('fSop'), det:!$('dIntubDet').classList.contains('hidden'),
            vaFin:(v('poIntubVA')||'TOT'), sopFin:(v('poIntubSop')||'VM'), sopPrev:v('fIntubSopPrevio') };
    r.procs=_autoProcs();
    r.texto=(genTexto()||'').replace(/\s+/g,' ');
    // (v) doble IOT por error → desmarcar restaura la llegada
    $('cIntubO').checked=false; hIntub();
    r.desmarca={ va:v('fVA'), procs:_autoProcs() };
    $('fSop').value='Ambiente'; cascadeSop();
    // (iii) ya intubado al ingreso: sin sección de intubación…
    $('fVA').value='TOT'; cascadeVA(); updateVAUI();
    r.llegaTubo=$('dIntubSec').classList.contains('hidden');
    // (iv) …pero SÍ puede extubarse desde el MISMO formulario de ingreso
    //      (v5.14, pedido de Diego) y también anotar TQT; reintubación sigue
    //      fuera (exige historial de VM del episodio).
    r.llegaTuboExt={ ext:!$('dExtSec').classList.contains('hidden'),
      tqt:!$('dTqtSec').classList.contains('hidden'),
      rein:$('dReintubSec').classList.contains('hidden') };
    $('fVA').value='TQT'; cascadeVA(); updateVAUI();
    r.llegaTqtDecan=!$('dDecanSec').classList.contains('hidden');
    $('fVA').value='TOT'; cascadeVA(); updateVAUI();
    $('cIng').value='false';
    return r;
  });
  eq('ingreso natural: sección intubación DISPONIBLE', IN.natural.intub, true);
  eq('ingreso natural: ext/reintub/decan/TQT ocultas (no aplican a VA natural)', IN.natural.ext && IN.natural.rein && IN.natural.decan && IN.natural.tqt, true);
  eq('llega intubado: puede EXTUBARSE desde el formulario de ingreso', IN.llegaTubo && IN.llegaTuboExt.ext, true);
  eq('llega intubado: también puede anotar TQT; reintubación sigue oculta', IN.llegaTuboExt.tqt && IN.llegaTuboExt.rein, true);
  eq('llega traqueostomizado: puede DECANULARSE desde el ingreso', IN.llegaTqtDecan, true);
  eq('marcar IOT NO pisa la terapia ventilatoria previa (Natural + O2)',
     IN.iot.va==='Natural' && IN.iot.sop==='Oxigenoterapia/OAF' && IN.iot.det, true);
  eq('…y el estado posterior del evento es TOT + VM', IN.iot.vaFin==='TOT' && IN.iot.sopFin==='VM', true);
  eq('el soporte previo se deduce del bloque de arriba', IN.iot.sopPrev, 'CNAF');
  eq('se registran AMBOS eventos (INGRESO + INTUBACIÓN)', IN.procs.includes('INGRESO') && IN.procs.includes('INTUBACIÓN'), true);
  eq('el texto narra la transición con el soporte previo',
     /INGRESO/.test(IN.texto) && /Previo en CNAF, paciente requiere intubación orotraqueal a las 14:20 hrs en contexto de shock séptico/.test(IN.texto), true);
  eq('desmarcar IOT restaura la llegada (VA Natural, sin evento)', IN.desmarca.va==='Natural' && !IN.desmarca.procs.includes('INTUBACIÓN'), true);
  eq('llega YA intubado → sin sección de intubación', IN.llegaTubo, true);

  // ── BUG 1: tablero VM con ids vacíos ──
  const VM = await p.evaluate(()=>{
    window.CFG={NUM_CAMAS:12,BANNERS:{}};
    DB=[]; VM_ALL=[
      { id:'v1', nombre:'AVEA 1', activo:true, ubicTipo:'BODEGA', ubicDetalle:'', estado:'Operativo' },
      { id:'',   nombre:'AVEA 2', activo:true, ubicTipo:'BODEGA', ubicDetalle:'', estado:'Operativo' },
      { id:'',   nombre:'AVEA 3', activo:true, ubicTipo:'BODEGA', ubicDetalle:'', estado:'Operativo' },
    ];
    setTab('V'); vmRender();
    // tocar AVEA 2 (id vacío) NO debe seleccionar a nadie
    const chipsSinId=document.querySelectorAll('#vmBody .vmz-chip.vmz-noid').length;
    vmzChipTap({stopPropagation(){}}, '');
    const marcadosTrasTapVacio=document.querySelectorAll('#vmBody .vmz-chip.sel').length;
    // tocar AVEA 1 (id válido) marca SOLO uno
    vmzChipTap({stopPropagation(){}}, 'v1'); vmRender();
    const marcadosTrasTapValido=document.querySelectorAll('#vmBody .vmz-chip.sel').length;
    return { chipsSinId, marcadosTrasTapVacio, marcadosTrasTapValido };
  });
  eq('los equipos sin id se marcan como no-arrastrables (2)', VM.chipsSinId, 2);
  eq('tocar un equipo sin id NO selecciona a nadie', VM.marcadosTrasTapVacio, 0);
  eq('tocar un equipo con id selecciona SOLO uno', VM.marcadosTrasTapValido, 1);

  console.log(errs.length?('\nERRORES JS:\n'+errs.join('\n')):'\nsin errores JS');
  await b.close();
  console.log(fails.length?('❌ '+fails.length+' FALLOS'):'✅ TODO OK');
  process.exit(fails.length||errs.length?1:0);
})();
