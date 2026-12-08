// sabana_media_pantalla.js — Guardia de la Sábana a MEDIA PANTALLA (6-dic-2026, pedido de Manuel):
// el kinesiólogo acopla el RCE a la mitad del monitor y ALMA a la otra, y traspasa los datos.
// Mide PROPIEDADES, no valores vistos en pantalla:
//   · a 640 / 683 (1366÷2) / 960 (1920÷2) la PÁGINA no se desplaza de lado ni el historial de alto:
//     el único desplazamiento es el de la tabla, en su propia caja;
//   · al moverse por la tabla, la columna «Parámetro», la fila de horas y la banda de grupo no se van;
//   · un clic en la hora copia la columna como «Parámetro: valor», SIN perder ningún dato verdadero
//     (cada celda con dato está en la copia, la que va fuera de rango también) y sin basura (K, ⚠, «--»);
//   · a pantalla completa (1920) la caja de la tabla no cambia: sin alto máximo ni desplazamiento vertical propio.
// Datos SINTÉTICOS, fechas relativas a hoy. Uso: node build/checks/sabana_media_pantalla.js (requiere playwright-core)
const { chromium } = require('playwright-core');
const path = require('path');

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  const fails = []; const eq = (l, g, w) => { const okk = JSON.stringify(g) === JSON.stringify(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g)); if (!okk) fails.push(l); };
  for (const [W, H] of [[640, 520], [683, 540], [960, 520], [1920, 1000]]) {
    const p = await b.newPage({ viewport: { width: W, height: H } });
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => {
      window.google = { script: { run: { withSuccessHandler(ok) { return { withFailureHandler() { return {
        api(a) { setTimeout(() => ok({ ok: true, data: (a === 'GET_CONFIG_UI' ? { NUM_CAMAS: 12, BANNERS: {} } :
          a === 'GET_HISTORIAL_PACIENTE' ? (window._HIST || { hitos: [], evoluciones: [], gsa: [], kaptus: [] }) : null) }), 5); }
      }; } }; } } } };
    });
    await p.goto('file://' + path.resolve(__dirname, '..', '..', 'v2', 'index.html'));
    await p.waitForTimeout(400);
    await p.evaluate(() => {
      SHIFT = 'Dia'; document.getElementById('gDate').value = hoy();
      _turnoLogico = () => ({ fecha: hoy(), turno: 'Dia' });
      const f = n => { const d = new Date(hoy() + 'T12:00:00'); d.setDate(d.getDate() - n);
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
      const kap = []; let i = 0;
      for (const [dia, tur, horas] of [[f(1), 'Dia', ['08:30', '11:00', '14:00', '17:30']], [f(1), 'Noche', ['20:30', '00:00', '04:00', '07:00']], [f(0), 'Dia', ['08:30', '10:40', '12:00', '14:00', '16:00', '18:00']]]) {
        horas.forEach(h => { i++;
          kap.push({ ID_CONTROL: 'k' + i, ID_CAMA: '3', TURNO_KEY: dia + '-' + tur, HORA_TOMA: dia + ' ' + h, FIRMA: 'ABC', ESTADO: 'vigente',
            datos: { VENT_VIA_AEREA: i < 12 ? 'TOT' : 'Natural', VENT_SOPORTE: i < 12 ? 'VM' : 'CNAF', VENT_MODO: i < 12 ? 'CPAP/PS' : '', VENT_PEEP: i < 12 ? 6 + (i % 3) : '',
              VENT_PS: i < 12 ? 8 : '', VENT_FIO2: 30 + (i % 4) * 5, SED_GCS_TOT: 10 + (i % 5), KAP_FC: i === 14 ? 132 : 88 + i * 2, KAP_PAS: 110 + i, KAP_PAD: 60, KAP_PAM: 76,
              VENT_SPO2: 94 - (i % 6), VENT_FR: 18 + (i % 9), VENT_PMAX: 24 + (i % 5), VENT_PMEDIA: 11, VENT_PPL: 20 + (i % 4), CALC_CESR: 38 + i, CALC_IE: '1:2', SED_SAS: 3 },
            eventos: i === 14 ? [{ tipo: 'EXTUBACION', hora: h }] : [] }); });
      }
      DB = [1, 2, 3, 5].map(n => ({ ID_CAMA: String(n), OCUPADA: true, DIAGNOSTICO: '' }));
      window._HIST = { hitos: [], gsa: [], evoluciones: [], kaptus: kap };
      SAB_RANGO = 'estadia'; abrirTL('3', 'sab');
    });
    await p.waitForTimeout(300);
    const M = await p.evaluate(() => {
      const de = document.documentElement, body = document.getElementById('tlBody'), sc = body.querySelector('.sab-scroll');
      const r = el => el.getBoundingClientRect();
      const out = { pagina: de.scrollWidth <= de.clientWidth, historialSinScroll: body.scrollHeight - body.clientHeight <= 1,
        maxAlto: getComputedStyle(sc).maxHeight, tablaMasAncha: sc.scrollWidth > sc.clientWidth };
      sc.scrollLeft = 400; sc.scrollTop = 400;
      const box = r(sc), t = sc.querySelector('table');
      const lbl = [...t.tBodies[0].rows].filter(x => !x.classList.contains('sab-g')).map(x => x.cells[0]).find(c => r(c).top > box.top + 40 && r(c).bottom < box.bottom);
      const hora = t.tHead.rows[1].cells[3], gl = t.querySelector('tr.sab-g .sab-gl');
      out.etiquetaAlBorde = lbl ? Math.abs(r(lbl).left - box.left) <= 2 : 'sin fila visible';
      out.desplazoVertical = sc.scrollTop > 0;
      out.horaArriba = r(hora).top >= box.top - 1 && r(hora).top <= box.top + 40;
      out.grupoVisible = !!gl && r(gl).left >= box.left && r(gl).left <= box.left + 20;
      return out;
    });
    // Copiar la columna más nueva (la de la FC 132 fuera de rango y la extubación).
    await p.evaluate(() => { const sc = document.querySelector('#tlBody .sab-scroll'); sc.scrollLeft = 0; sc.scrollTop = 0;
      window._COPIA = null; const o = document.execCommand.bind(document);
      document.execCommand = c => { if (c === 'copy') { window._COPIA = document.activeElement.value; return true; } return o(c); }; });
    const col = 1;   // 18:00 de hoy, la más nueva (a la izquierda): FC 132 y la extubación
    await p.click(`#tlBody table.sab-t thead tr:not(.sab-dias) th:nth-child(${col + 1})`);
    await p.waitForTimeout(80);
    const C = await p.evaluate(c => {
      const t = document.querySelector('#tlBody table.sab-t'), copia = window._COPIA || '';
      const lineas = copia.split('\n');
      // Lo que la pantalla muestra en esa columna (dato verdadero), leído celda por celda.
      const datos = [...t.tBodies[0].rows].filter(x => !x.classList.contains('sab-g') && x.cells.length > c).map(x => {
        const k = x.cells[c].cloneNode(true); k.querySelectorAll('.sab-tri,.sab-f,.sab-ev').forEach(e => e.remove());
        return [x.cells[0].textContent.trim(), k.textContent.trim()]; }).filter(([, v]) => v && v !== '--');
      return { faltan: datos.filter(([l, v]) => lineas.indexOf(l + ': ' + v) === -1).map(x => x.join(': ')),
        sobran: lineas.slice(1).length - datos.length, basura: /⚠|\bK\b|: --|: –/.test(lineas.slice(1).join('\n')),
        titulo: /18:00/.test(lineas[0]) && /Extubación/.test(lineas[0]), fc: lineas.indexOf('Frec. cardiaca: 132') !== -1 };
    }, col);
    if (W < 1100) {
      eq(`${W}px: la página no se desplaza de lado`, M.pagina, true);
      eq(`${W}px: el historial no tiene una segunda barra vertical (solo la tabla se desplaza)`, M.historialSinScroll, true);
      eq(`${W}px: hay más columnas que ancho (el escenario prueba algo)`, M.tablaMasAncha, true);
      eq(`${W}px: la tabla se desplaza en vertical dentro de su caja`, M.desplazoVertical, true);
      eq(`${W}px: «Parámetro» se queda pegado a la izquierda`, M.etiquetaAlBorde, true);
      eq(`${W}px: la fila de horas se queda arriba`, M.horaArriba, true);
      eq(`${W}px: la banda de grupo se queda a la vista`, M.grupoVisible, true);
    } else {
      eq('1920px (pantalla completa): la caja de la tabla no cambia (sin alto máximo)', M.maxAlto, 'none');
      eq('1920px: la página no se desplaza de lado', M.pagina, true);
    }
    eq(`${W}px: copiar la columna no pierde ningún dato que la pantalla muestra`, C.faltan, []);
    eq(`${W}px: …ni agrega líneas que no están`, C.sobran, 0);
    eq(`${W}px: …sin K, ⚠ ni «--»`, C.basura, false);
    eq(`${W}px: …encabezada con la hora y el evento`, C.titulo, true);
    eq(`${W}px: …y el valor fuera de rango va (sin la marca)`, C.fc, true);
    eq(`${W}px: sin errores de página`, errs, []);
    await p.close();
  }
  await b.close();
  if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
  console.log('\n✅ sábana a media pantalla OK');
})().catch(e => { console.error(e); process.exit(1); });
