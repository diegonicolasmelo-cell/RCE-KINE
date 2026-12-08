// modo_edicion_ui.js — La pantalla del modo edición de Coordinación (8-dic-2026, PRD_MODO_EDICION_COORDINACION.md).
//   · Sin la clave de Coordinación no hay botón de edición ni ✖, pero la marca ✎ de lo corregido la ve TODO el mundo.
//   · Con la clave: ✖ en cada columna (control o evento); el motivo es de un toque y «Anular» no se habilita sin él;
//     lo anulado se ve tachado con «↺ Restaurar» (solo Coordinación).
//   · Clic en un valor: la casilla en su lugar; Enter manda SOLO lo que cambió; Esc no manda nada. Las listas
//     (Modo, Sec. bronquiales) ofrecen las opciones del catálogo.
//   · La vía aérea y el soporte no se editan. Copiar una columna no arrastra ✖ ni ✎.
//   · Exámenes: ✖ en cada toma del laboratorio y aviso «igual a otra» en los gases repetidos.
// Datos SINTÉTICOS. Uso: node build/checks/modo_edicion_ui.js (requiere playwright-core)
const { chromium } = require('playwright-core');
const path = require('path');

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  const fails = []; const eq = (l, g, w) => { const okk = JSON.stringify(g) === JSON.stringify(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g)); if (!okk) fails.push(l); };
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => {
    window._CALLS = [];
    window.google = { script: { run: { withSuccessHandler(ok) { return { withFailureHandler() { return {
      api(a, d) { window._CALLS.push([a, d]); const r = window._RESP && window._RESP[a];
        setTimeout(() => ok({ ok: true, data: (a === 'GET_CONFIG_UI' ? { NUM_CAMAS: 12, BANNERS: {} } :
          a === 'GET_HISTORIAL_PACIENTE' ? window._HIST : typeof r === 'function' ? r(d) : (r || null)) }), 5); }
    }; } }; } } } };
  });
  await p.goto('file://' + path.resolve(__dirname, '..', '..', 'v2', 'index.html'));
  await p.waitForTimeout(400);
  await p.evaluate(() => {
    SHIFT = 'Dia'; document.getElementById('gDate').value = hoy();
    _turnoLogico = () => ({ fecha: hoy(), turno: 'Dia' });
    const d = (h, extra) => Object.assign({ VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'ACVC', VENT_VT: 450, VENT_FR: 18, VENT_PEEP: 8, VENT_FIO2: 40,
      KAP_FC: 90, KAP_PAS: 120, KAP_PAD: 60, KAP_PAM: 80, VENT_SPO2: 95, RESP_SECR_QTY: 'escasa' }, extra || {});
    const k = (id, h, extra) => ({ ID_CONTROL: id, ID_CAMA: '7', TURNO_KEY: hoy() + '-Dia', HORA_TOMA: hoy() + ' ' + h, FIRMA: 'LCS', ESTADO: 'vigente', datos: d(h, extra), eventos: [] });
    window._K = [k('c1', '08:10', { KAP_FC: 88 }), k('c2', '09:00', { VENT_FIO2: 35, _corr: { VENT_FIO2: { a: 400, f: 'MCC', ts: hoy() + ' 09:40' } } }), k('c3', '10:00')];
    window._HIST = { hitos: [], evoluciones: [], gsa: [
      { ID_GSA: 'g1', FECHA: hoy(), HORA: '04:10', PH: 7.31, PACO2: 48, ESTADO: 'ok' }, { ID_GSA: 'g2', FECHA: hoy(), HORA: '04:10', PH: 7.31, PACO2: 48, ESTADO: 'ok' },
      { ID_GSA: 'g3', FECHA: hoy(), HORA: '06:00', PH: 7.36, PACO2: 42, ESTADO: 'ok' }],
      kaptus: window._K.slice(), kaptusEventos: [{ ID_EVENTO: 'e1', CODIGO: 'KTM', NOMBRE: 'KTM nivel 2', HORA: hoy() + ' 09:30', TURNO_KEY: hoy() + '-Dia', FIRMA: 'LCS', datos: {} }] };
    DB = [{ ID_CAMA: '7', OCUPADA: true, PATIENT_ID: 'pid-7', DIAGNOSTICO: '' }];
    COORD_TK = '';
    SAB_RANGO = '24h'; abrirTL('7', 'sab');
  });
  await p.waitForTimeout(250);
  const vistaColega = await p.evaluate(() => ({ boton: !!document.querySelector('.ed-tgl'), x: document.querySelectorAll('.sab-x').length,
    lapiz: [...document.querySelectorAll('#tlBody td .sab-corr')].map(s => s.closest('tr').dataset.et),
    tit: (document.querySelector('#tlBody td .sab-corr') || {}).parentElement?.title || '' }));
  eq('sin clave: no hay botón de edición', vistaColega.boton, false);
  eq('sin clave: no hay ✖', vistaColega.x, 0);
  eq('sin clave: la marca ✎ de lo corregido SÍ se ve', vistaColega.lapiz, ['FiO₂']);
  eq('…y dice quién, cuándo y qué decía el celular', /Corregido por MCC .* el celular decía 400/.test(vistaColega.tit), true);

  // Coordinación entra
  await p.evaluate(() => { COORD_TK = 'tk-prueba'; window._RESP = { COORD_ANULADOS: { controles: [], eventos: [], gsa: [] } }; renderTL(); });
  await p.click('.ed-tgl'); await p.waitForTimeout(120);
  const ed = await p.evaluate(() => ({ x: document.querySelectorAll('#tlBody thead .sab-x').length, edt: document.querySelectorAll('#tlBody td.sab-edt').length,
    filasEdt: [...new Set([...document.querySelectorAll('#tlBody td.sab-edt')].map(t => t.parentElement.dataset.et))],
    pidio: window._CALLS.filter(c => c[0] === 'COORD_ANULADOS').map(c => c[1].pid) }));
  eq('con clave: ✖ en las 3 columnas de control y en la del evento', ed.x, 4);
  eq('pide lo anulado del episodio', ed.pidio, ['pid-7']);
  eq('la vía aérea y el soporte no se editan', ed.filasEdt.filter(e => /Vía aérea|Soporte/.test(e)), []);
  eq('el modo y las secreciones sí (con lista)', ['Modo', 'Sec. bronquiales'].every(e => ed.filasEdt.includes(e)), true);

  // ✖ sobre el control de las 08:10 (la columna más a la derecha de los controles)
  await p.evaluate(() => { const b = [...document.querySelectorAll('#tlBody thead .sab-x')].find(x => /'c1'/.test(x.getAttribute('onclick'))); b.click(); });
  await p.waitForTimeout(60);
  const mot = await p.evaluate(() => ({ abre: !!document.querySelector('.ed-mot'), sub: document.querySelector('.ed-mot-s').textContent, deshab: document.querySelector('.ed-si').disabled }));
  eq('el motivo se abre con el control nombrado', [mot.abre, /08:10/.test(mot.sub)], [true, true]);
  eq('«Anular» no se habilita sin motivo', mot.deshab, true);
  await p.evaluate(() => { [...document.querySelectorAll('.ed-mot-chips button')].find(b => b.textContent === 'Duplicado').click(); });
  await p.evaluate(() => {
    window._HIST = Object.assign({}, window._HIST, { kaptus: window._K.filter(x => x.ID_CONTROL !== 'c1') });
    window._RESP.COORD_ANULAR_CONTROL = { estado: 'anulado' };
    window._RESP.COORD_ANULADOS = { controles: [Object.assign({}, window._K[0], { ESTADO: 'anulado', anul: { motivo: 'Duplicado', firma: 'MCC', en: hoy() + ' 08:41:00' } })], eventos: [], gsa: [] };
    document.querySelector('.ed-si').click(); });
  await p.waitForTimeout(250);
  const tras = await p.evaluate(() => ({ llamada: window._CALLS.filter(c => c[0] === 'COORD_ANULAR_CONTROL').map(c => [c[1].idControl, c[1].motivo, c[1].token]),
    tachada: [...document.querySelectorAll('#tlBody thead th.sab-anul')].map(t => t.textContent.replace(/\s+/g, ' ').trim()),
    rest: document.querySelectorAll('#tlBody .sab-rest').length }));
  eq('manda la anulación con el motivo y la clave', tras.llamada, [['c1', 'Duplicado', 'tk-prueba']]);
  eq('Coordinación la ve tachada, con motivo, firma y «Restaurar»', [tras.tachada.length === 1 && /Anulado · Duplicado · MCC 08:41/.test(tras.tachada[0]), tras.rest], [true, 1]);

  // Editar la FC del control de las 10:00 como en una planilla
  const celda = await p.evaluate(() => { const tr = document.querySelector('#tlBody tr[data-et="Frec. cardiaca"]');
    const td = [...tr.querySelectorAll('td.sab-edt')].find(t => _SAB_COLS_ED[+t.dataset.ed].id === 'c3'); td.id = 'tdPrueba'; return !!td; });
  eq('la celda de la FC es editable', celda, true);
  await p.click('#tdPrueba'); await p.waitForTimeout(50);
  await p.keyboard.press('Escape'); await p.waitForTimeout(50);
  eq('Esc no manda nada', await p.evaluate(() => window._CALLS.filter(c => c[0] === 'COORD_CORREGIR_VALOR').length), 0);
  await p.click('#tdPrueba'); await p.waitForTimeout(50);
  await p.evaluate(() => { window._RESP.COORD_CORREGIR_VALOR = d => ({ control: Object.assign({}, window._K[2], { datos: Object.assign({}, window._K[2].datos, { KAP_FC: 92, _corr: { KAP_FC: { a: 90, f: 'MCC', ts: hoy() + ' 10:30' } } }) }) }); });
  await p.fill('#tdPrueba input.ed-in', '92'); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
  const val = await p.evaluate(() => ({ llamada: window._CALLS.filter(c => c[0] === 'COORD_CORREGIR_VALOR').map(c => [c[1].idControl, c[1].cambios]),
    lapices: [...document.querySelectorAll('#tlBody td .sab-corr')].map(s => s.closest('tr').dataset.et).sort() }));
  eq('Enter manda solo lo que cambió', val.llamada, [['c3', { KAP_FC: '92' }]]);
  eq('la celda corregida queda con ✎', val.lapices, ['FiO₂', 'Frec. cardiaca']);

  // La lista del modo trae el catálogo del RCE para TOT + VM
  const modos = await p.evaluate(() => { const tr = document.querySelector('#tlBody tr[data-et="Modo"]'); const td = tr.querySelector('td.sab-edt'); _edCelda(td);
    const o = [...td.querySelectorAll('select option')].map(x => x.value); return o; });
  eq('el modo se elige del catálogo (TOT · VM)', modos, ['ACVC', 'ACPC', 'CPAP/PS']);
  await p.keyboard.press('Escape');

  // Copiar una columna no arrastra ✖ ni ✎
  await p.evaluate(() => { window._COPIA = null; const o = document.execCommand.bind(document);
    document.execCommand = c => { if (c === 'copy') { window._COPIA = document.activeElement.value; return true; } return o(c); }; });
  await p.evaluate(() => { const th = [...document.querySelectorAll('#tlBody thead tr:not(.sab-dias) th.sab-copia')].find(t => /10:00/.test(t.textContent)); th.click(); });
  await p.waitForTimeout(80);
  const copia = await p.evaluate(() => window._COPIA || '');
  eq('la copia trae el valor corregido sin ✎ ni ✖', [/Frec\. cardiaca: 92(\n|$)/.test(copia), /[✎✖]/.test(copia)], [true, false]);

  // Exámenes
  await p.evaluate(() => { TL_TAB = 'exa'; renderTL(); });
  await p.waitForTimeout(80);
  const ex = await p.evaluate(() => ({ x: document.querySelectorAll('#tlBody thead .sab-x').length, igual: document.querySelectorAll('#tlBody thead .sab-rev').length }));
  eq('Exámenes: ✖ en cada toma del laboratorio', ex.x, 3);
  eq('Exámenes: «igual a otra» en los dos gases repetidos', ex.igual, 2);

  // Apagar: vuelve la vista de quien mira
  await p.evaluate(() => { TL_TAB = 'sab'; renderTL(); });
  await p.click('.ed-tgl'); await p.waitForTimeout(80);
  eq('al apagar, lo anulado desaparece y no quedan ✖', await p.evaluate(() => [document.querySelectorAll('#tlBody .sab-anul').length, document.querySelectorAll('#tlBody .sab-x').length]), [0, 0]);
  eq('sin errores de página', errs, []);
  await b.close();
  if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
  console.log('\n✅ modo edición (pantalla) OK');
})().catch(e => { console.error(e); process.exit(1); });
