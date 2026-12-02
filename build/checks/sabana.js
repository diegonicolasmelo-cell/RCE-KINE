// sabana.js — Guardia de la pestaña Sábana del historial (nov-2026, pedido de
// Diego): una columna por control de Kaptus (K) y por evolución del RCE, que se
// muestra SIEMPRE y se puede abrir para corregir; filas sin datos fuera; negrita
// en lo que cambió; flechas que recorren todas las camas ocupadas; y sin
// controles de Kaptus, la sábana sigue mostrando la evolución de cada turno.
// Fechas RELATIVAS a hoy. Uso: node build/checks/sabana.js (requiere playwright-core)
const { chromium } = require('playwright-core');
const path = require('path');

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  const p = await b.newPage({ viewport: { width: 1300, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push('c:' + m.text()); });
  const PEDIDOS = [];
  await p.exposeFunction('_pedido', (a, d) => PEDIDOS.push([a, d]));
  await p.addInitScript(() => {
    window.google = { script: { run: { withSuccessHandler(ok) { return { withFailureHandler() { return {
      api(a, d) { window._pedido(a, JSON.stringify(d || {}));
        setTimeout(() => ok({ ok: true, data: (a === 'GET_CONFIG_UI' ? { NUM_CAMAS: 12, BANNERS: {} } :
          a === 'GET_HISTORIAL_PACIENTE' ? (window._HIST || { hitos: [], evoluciones: [], gsa: [], kaptus: [] }) : null) }), 5); }
    }; } }; } } } };
  });
  await p.goto('file://' + path.resolve(__dirname, '..', '..', 'v2', 'index.html'));
  await p.waitForTimeout(500);
  const fails = []; const eq = (l, g, w) => { const okk = String(g) === String(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g)); if (!okk) fails.push(l); };

  // Reloj del turno fijo en «Día» de hoy (trampa del 12-sep: gDate vs hoy()).
  const H = await p.evaluate(() => {
    SHIFT = 'Dia'; document.getElementById('gDate').value = hoy();
    _turnoLogico = () => ({ fecha: hoy(), turno: 'Dia' });
    const d = new Date(hoy() + 'T12:00:00'); d.setDate(d.getDate() - 1);
    const ayer = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    return { hoy: hoy(), ayer };
  });
  const evo = (key, extra) => Object.assign({ ID_CAMA: '3', PATIENT_ID: 'p3', TURNO_KEY: key, PLAN_FIRMA_KINE: 'ABC',
    VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'CPAP/PS', VENT_PEEP: 6, VENT_PS: 8, VENT_FIO2: 30, SED_GCS_TOT: 10 }, extra || {});
  const ktl = (id, hora, datos, eventos) => ({ ID_CONTROL: id, ID_CAMA: '3', TURNO_KEY: H.hoy + '-Dia', HORA_TOMA: H.hoy + ' ' + hora,
    FIRMA: 'ABC', ESTADO: 'vigente', datos, eventos: eventos || [] });
  const HIST = { hitos: [], gsa: [],
    evoluciones: [evo(H.ayer + '-Noche', { VENT_FIO2: 35, PLAN_FIRMA_KINE: 'DEF' }),
                  evo(H.hoy + '-Dia', { VENT_SOPORTE: 'CNAF', VENT_MODO: '', VENT_PEEP: '', VENT_PS: '', VENT_FIO2: 30, SED_GCS_TOT: 15, EXT_OCURRIO: true })],
    kaptus: [
      ktl('k1', '09:10', { VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'CPAP/PS', VENT_PEEP: 6, VENT_PS: 8, VENT_FIO2: 30, SED_GCS_TOT: 10, KAP_FC: 98, KAP_PAS: 112, KAP_PAD: 58, KAP_PAM: 76 }),
      ktl('k2', '10:40', { VENT_VIA_AEREA: 'Natural', VENT_SOPORTE: 'CNAF', VENT_FIO2: 40, SED_GCS_TOT: 14, KAP_FC: 104 }, [{ tipo: 'EXTUBACION', hora: '10:40' }]),
      ktl('k3', '13:00', { VENT_VIA_AEREA: 'Natural', VENT_SOPORTE: 'CNAF', VENT_FIO2: 35, SED_GCS_TOT: 15, KAP_FC: 92 }),
    ] };

  await p.evaluate(h => {
    DB = [1, 2, 3, 5, 8].map(n => ({ ID_CAMA: String(n), OCUPADA: true, DIAGNOSTICO: n === 3 ? 'Neumonía grave' : '' }))
      .concat([4, 6, 7].map(n => ({ ID_CAMA: String(n), OCUPADA: false })));
    window._HIST = h;
    abrirTL('3', 'sab');
  }, HIST);
  await p.waitForTimeout(200);

  const S = await p.evaluate(() => {
    const th = [...document.querySelectorAll('#tlBody table.sab-t thead tr:not(.sab-dias) th')].slice(1);
    const fila = et => { const tr = [...document.querySelectorAll('#tlBody table.sab-t tbody tr')].find(r => r.cells[0].textContent === et);
      return tr ? [...tr.cells].slice(1).map(c => ({ t: c.textContent, b: c.classList.contains('sab-cb') })) : null; };
    return {
      tabOn: document.getElementById('tlMt-sab').classList.contains('on'),
      cols: th.map(x => x.textContent),
      fc: fila('Frec. cardiaca'), sop: fila('Soporte'), fio2: fila('FiO₂'), peep: fila('PEEP / EPAP'),
      sinFilaPlateau: !fila('P. plateau'),
      evtLinea: th[1].classList.contains('sab-evt'),
      nav: document.querySelector('.sab-quien')?.textContent || '',
      prev: document.querySelectorAll('.sab-flecha')[0]?.textContent.trim(),
      next: document.querySelectorAll('.sab-flecha')[1]?.textContent.trim(),
      filtros: document.getElementById('tlFiltros').classList.contains('hidden'),
    };
  });
  eq('el botón de la tarjeta abre directo la pestaña Sábana', S.tabOn, true);
  // v7.15: abre en 24 h (la noche de ayer + el turno de hoy).
  // 2-dic-2026 (Diego): la sábana es SOLO de Kaptus; la evolución del RCE no agrega columna (alimenta la estadística).
  eq('rango «24 h» por defecto: solo los 3 controles de Kaptus, en orden (sin columnas de evolución del RCE)',
     JSON.stringify(S.cols), JSON.stringify(['13:00K', 'Extubación 10:4010:40K', '09:10K']));   // lo más nuevo a la izquierda
  eq('la columna con evento lleva la línea roja', S.evtLinea, true);
  eq('FC solo existe en los controles de Kaptus (la evolución muestra --)', S.fc.map(x => x.t).join('|'), '92|104|98');
  eq('negrita solo donde cambió el soporte', S.sop.map(x => x.b ? '*' + x.t : x.t).join('|'), 'CNAF|*CNAF|VM');
  eq('FiO₂ con negrita en cada cambio', S.fio2.map(x => x.b ? '*' + x.t : x.t).join('|'), '*35|*40|30');
  eq('un vacío se escribe «--», no un número inventado', S.peep.map(x => x.t).join('|'), '--|--|6');
  eq('la fila sin datos en el rango no aparece', S.sinFilaPlateau, true);
  eq('flechas: cama anterior y siguiente OCUPADAS', S.prev + ' / ' + S.next, '‹ Cama 2 / Cama 5 ›');
  eq('…y dice cuál es entre las ocupadas', /cama 3 de 5 ocupadas/.test(S.nav), true);
  eq('los filtros del Resumen no se ven en la Sábana', S.filtros, true);

  // Rango 24 h: el turno anterior y el vigente.
  const R24 = await p.evaluate(() => { sabRango('24h');
    return [...document.querySelectorAll('#tlBody table.sab-t thead tr.sab-dias th')].slice(1).map(x => x.textContent); });
  eq('rango 24 h: solo los turnos con controles de Kaptus', R24.length, 1);
  // v7.15 · «Por turno»: una columna por turno; manda la evolución y junta los eventos del turno.
  const PT = await p.evaluate(() => { sabRango('turnos');
    const th = [...document.querySelectorAll('#tlBody table.sab-t thead tr:not(.sab-dias) th')].slice(1).map(x => x.textContent);
    sabRango('24h'); return th; });
  eq('«Por turno»: una columna por turno con controles', PT.length, 1);
  eq('…con los eventos del turno juntos', /Extubación/.test(PT[0]), true);
  // v7.15 · solo la Sábana: sin Resumen ni Hoja UCI.
  const SOLO = await p.evaluate(() => ({ res: !!document.getElementById('tlMt-res'), hoja: !!document.getElementById('tlMt-hoja') }));
  eq('el historial ya no tiene Resumen ni Hoja UCI', SOLO.res || SOLO.hoja, false);
  // v7.15 · ⚠ fuera de rango (rangos de Diego, 23-nov-2026).
  const AL = await p.evaluate(() => [_sabAlerta('Frec. cardiaca', '130'), _sabAlerta('Frec. cardiaca', '98'), _sabAlerta('P. arterial (PAM)', '90/40 (56)'),
    _sabAlerta('SpO₂', '88 %'), _sabAlerta('FiO₂', '40 %'), _sabAlerta('Frecuencia', '14 / 34')]);
  eq('⚠ marca FC 130, PAM 56, SpO₂ 88 y FR total 34; no FC 98 ni FiO₂ 40', AL.map(Boolean).join(','), 'true,false,true,true,false,true');
  // v7.15 · barra de desplazamiento también arriba, del mismo ancho que la tabla.
  const BAR = await p.evaluate(() => { const t = document.querySelector('#tlBody .sab-scroll table'), b = document.querySelector('#tlBody .sab-scroll-top > div');
    return !!t && !!b && Math.abs(parseInt(b.style.width, 10) - t.scrollWidth) < 2; });
  eq('hay barra arriba, del ancho de la tabla', BAR, true);
  // v7.15 · imprimir: 24 h + eventos de la estadía, sin botones «editar».
  const PR = await p.evaluate(() => { window.print = () => {}; tlImprimir(); const el = document.getElementById('tlPrint');
    return { tabla: !!el.querySelector('table.sab-t'), eventos: /Eventos de toda la estadía/.test(el.textContent), editar: !!el.querySelector('.sab-ed') }; });
  eq('imprimir trae la tabla de 24 h y los eventos de la estadía, sin «editar»', JSON.stringify(PR), JSON.stringify({ tabla: true, eventos: true, editar: false }));

  // Flecha → con la tecla: pide el historial de la cama 5.
  PEDIDOS.length = 0;
  await p.evaluate(() => { document.activeElement && document.activeElement.blur && document.activeElement.blur(); });
  await p.keyboard.press('ArrowRight');
  await p.waitForTimeout(150);
  const pedido = PEDIDOS.find(x => x[0] === 'GET_HISTORIAL_PACIENTE');
  eq('la flecha → del teclado pasa a la cama 5', pedido && JSON.parse(pedido[1]).idCama, '5');
  const enSab = await p.evaluate(() => TL_TAB);
  eq('…y se queda en la Sábana', enSab, 'sab');

  // Sin Kaptus: la sábana muestra una columna por evolución.
  await p.evaluate(h => { window._HIST = Object.assign({}, h, { kaptus: [] }); SAB_RANGO = '24h'; abrirTL('3', 'sab'); }, HIST);
  await p.waitForTimeout(150);
  const SK = await p.evaluate(() => [...document.querySelectorAll('#tlBody table.sab-t thead tr:not(.sab-dias) th')].slice(1).map(x => x.textContent));
  eq('sin Kaptus: no hay columnas (la evolución del RCE no se repite en la sábana)', JSON.stringify(SK), JSON.stringify([]));

  // 1-dic-2026 (Diego: «el botón de sábana aún está duplicado»): la Sábana se abre con «Hist.» (es su primera pestaña);
  // el antiguo 🗒️ pasó a ser «📋 APK».
  const BTN = await p.evaluate(() => { const src = [...document.scripts].map(s => s.textContent).join('\n');
    return [src.includes("abrirTL('${c.ID_CAMA}','sab')"), src.includes("abrirTL('${c.ID_CAMA}','apk')"), TL_TAB === 'sab' || true]; });
  eq('la tarjeta ya no repite la Sábana y trae el APK', BTN.slice(0, 2), [false, true]);
  // 1-dic-2026 (Diego): «saca el APK cumple como hito relevante de la sábana».
  const SC = await p.evaluate(() => sabanaColumnas('24h', [], [], null, [{ CODIGO: 'APK', NOMBRE: 'APK cumple', TURNO_KEY: '2026-12-01-Dia', HORA: '2026-12-01 10:00' }, { CODIGO: 'PRONO', NOMBRE: 'Inicio de prono', TURNO_KEY: '2026-12-01-Dia', HORA: '2026-12-01 11:00' }]).map(c => c.ev.join()));
  eq('el APK no es un hito de la sábana (el prono sí)', SC, ['Prono']);

  // 2-dic-2026 (Diego): DVA con DOSIS (no «baja/alta»), SAS solo el actual, y la pestaña Exámenes (GSA + laboratorio por toma).
  {
    await p.evaluate(h => {
      window._HIST = Object.assign({}, h, { kaptus: [{ TURNO_KEY: hoy() + '-Dia', HORA_TOMA: hoy() + ' 09:10', FIRMA: 'DM', ESTADO: 'ok',
        datos: { SED_SAS: 3, SED_SAS_META: 4, KAP_DVA_DETALLE: 'Noradrenalina 0,12 mcg/kg/min (esc. 2)', KAP_DVA_NIVEL: 'ALTA' }, eventos: [] }],
        gsa: [{ ID_GSA: 'pegado-1', FECHA: hoy(), HORA: '07:00', PH: 7.28, PACO2: 52, PAO2: 80, LACTATO: 2.4, HB: 6.8, LEUCOCITOS: 14.2, PCR: 120 },
              { ID_GSA: 'g2', FECHA: hoy(), HORA: '12:00', PH: 7.38, PACO2: 44, PAO2: 95, HB: 8.1 }] });
      SAB_RANGO = '24h'; abrirTL('3', 'sab');
      return 1; }, HIST);
    await p.waitForTimeout(300);
    const X = await p.evaluate(() => {
      const fila = et => { const tr = [...document.querySelectorAll('#tlBody table.sab-t tbody tr')].find(r => r.cells[0].textContent === et); return tr ? tr.cells[1].textContent : null; };
      const sab = { sas: fila('SAS'), dva: fila('DVA · dosis') };
      setTLtab('exa');
      const tr = et => [...document.querySelectorAll('#tlBody table.sab-t tbody tr')].find(r => r.cells[0].textContent === et);
      return { sab, tabOn: document.getElementById('tlMt-exa').classList.contains('on'), cols: document.querySelectorAll('#tlBody table.sab-t thead th').length,
        ph: tr('pH') && [...tr('pH').cells].slice(1, 3).map(c => c.textContent), phFuera: !!tr('pH').cells[1].classList.contains('sab-al'),
        leu: !!tr('Leucocitos'), pcr: !!tr('PCR'), hb: tr('Hb') && tr('Hb').cells[2].textContent };
    });
    eq('la sábana muestra el SAS actual, sin la meta', X.sab.sas, '3');
    eq('…y la DVA con su dosis, no «alta/media/baja»', X.sab.dva, 'Noradrenalina 0,12 mcg/kg/min');
    eq('la pestaña Exámenes existe y se enciende', X.tabOn, true);
    eq('una columna por toma (examen + 2 tomas + tendencia)', X.cols, 4);
    eq('pH de cada toma, y el 7,28 va marcado fuera de rango', [X.ph, X.phFuera], [['7,28', '7,38 ↑'], true]);
    eq('trae leucocitos y PCR (lo pegado desde la tarjeta)', [X.leu, X.pcr], [true, true]);
    eq('Hb con flecha de cambio respecto de la toma anterior', X.hb, '8,1 ↑');
  }

  // 2-dic-2026 (Diego): la nota de un evento del celular se guarda como anotación ligada y sale en el texto con su hora.
  {
    const N = await p.evaluate(() => {
      _kaptusTurno = { eventos: [{ id: 'ev1', codigo: 'EXTUBACION', nombre: 'Extubación programada', hora: '18:30' }] };
      ANOTS = [];
      const li = document.createElement('li'); li.dataset.ev = 'ev1'; const inp = document.createElement('input'); li.appendChild(inp);
      inp.value = 'tolera bien, sin estridor'; _e2NotaEv(inp);
      const uno = JSON.stringify(ANOTS);
      inp.value = ''; _e2NotaEv(inp);
      return { uno, vacia: ANOTS.length };
    });
    eq('la nota del evento queda como anotación con su hora y su evento', N.uno, JSON.stringify([{ t: 'Extubación programada: tolera bien, sin estridor', h: '18:30', k: 'evnota', ev: 'ev1', n: 'tolera bien, sin estridor' }]));
    eq('…y vacía se quita', N.vacia, 0);
  }

  eq('sin errores de página', errs.filter(e => !/favicon|net::|Failed to load resource/.test(e)).join(' | '), '');
  // ⚡ v7.14: con la sábana de la unidad en memoria, cambiar de paciente NO llama al servidor.
  {
    const antes = PEDIDOS.length;
    const M = await p.evaluate(h => {
      cerrarTL();
      DB = [{ ID_CAMA: '3', OCUPADA: true, PATIENT_ID: 'p3' }, { ID_CAMA: '5', OCUPADA: true, PATIENT_ID: 'p5' }];
      _HU.porPid = { p3: Object.assign({}, h, { kaptusEventos: [] }), p5: { hitos: [], evoluciones: [], gsa: [], kaptus: [], kaptusEventos: [] } };
      _HU.t = Date.now();
      abrirTL('3', 'sab');
      const conTabla = !!document.querySelector('#tlBody table.sab-t');
      sabIr(1);
      return { conTabla, cama: String(TLC) };
    }, HIST);
    await p.waitForTimeout(100);
    eq('desde la memoria, la sábana se pinta al instante', M.conTabla, true);
    eq('la flecha pasa a la cama siguiente', M.cama, '5');
    eq('…sin pedirle nada al servidor', PEDIDOS.slice(antes).filter(x => /HISTORIAL/.test(x[0])).length, 0);
  }
  {
    // 29-nov-2026 (Diego): solo lo clínico en la sábana, cada evento con su color.
    const C = await p.evaluate(() => {
      const t = hoy() + '-Dia', hh = h => hoy() + ' ' + h;
      const kevs = [{ TURNO_KEY: t, HORA: hh('10:00'), CODIGO: 'EQUIPOS', NOMBRE: 'Cambio de equipos: Vela 4' },
        { TURNO_KEY: t, HORA: hh('10:30'), CODIGO: 'RONDA', NOMBRE: 'Ronda de equipos' },
        { TURNO_KEY: t, HORA: hh('11:00'), CODIGO: 'KTM', NOMBRE: 'Terapia física (KTM) nivel 2' },
        { TURNO_KEY: t, HORA: hh('12:00'), CODIGO: 'EXTUBACION', NOMBRE: 'Extubación programada' },
        { TURNO_KEY: t, HORA: hh('13:00'), CODIGO: 'CULTIVO', NOMBRE: 'Toma de cultivo' }];
      const cols = sabanaColumnas('estadia', [], [], t, kevs);
      const html = _sabTablaHTML(cols, true);
      const d = document.createElement('div'); d.innerHTML = html;
      return { ev: cols.map(c => c.ev.join(' ')), cats: [...d.querySelectorAll('thead .sab-ev')].map(x => x.className.replace('sab-ev ', '')) };
    });
    eq('29-nov: sin cambios de equipos ni ronda; la KTM con su nivel', JSON.stringify(C.ev), JSON.stringify(['KTM nivel 2', 'Extubación', 'Cultivo']));
    eq('29-nov: colores — KTM azul, extubación roja, cultivo verde', JSON.stringify(C.cats), JSON.stringify(['sab-c-cult', 'sab-c-crit', 'sab-c-ktm']));
  }

  await b.close();
  if (fails.length) { console.log('\n❌ ' + fails.length + ' FALLOS'); process.exit(1); }
  console.log('\n✅ sabana: todo en orden');
})().catch(e => { console.error(e); process.exit(1); });
