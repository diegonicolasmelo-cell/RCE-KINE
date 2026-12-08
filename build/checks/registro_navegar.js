// registro_navegar.js — La pestaña 📋 REGISTRO se navega entre días (8-dic-2026, Diego: «necesito que
// registro esa pestaña se pueda navegar entre días»). Desde la 7.15 la app vive siempre en el turno vigente
// y el ◀ ▶ del encabezado quedó escondido; Registro tiene ahora sus propios ◀ ▶, calendario y «Hoy»:
//   1. ◀ retrocede un día y la tabla pide las evoluciones de ESA fecha.
//   2. ▶ no pasa del día vigente (deshabilitado en hoy) y «Hoy» solo aparece mirando otro día.
//   3. El calendario salta a una fecha; una fecha futura vuelve a hoy.
//   4. Al SALIR de Registro la app vuelve sola al turno vigente (Camas no queda en un día pasado).
// Fechas relativas a la propia app. Uso: node build/checks/registro_navegar.js [ruta.html]
const path = require('path');
const { chromium } = require('playwright-core');
const ARCHIVO = path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'v2', 'index.html'));
const fails = [];
const si = (l, c, d) => { console.log((c ? '✅' : '❌') + ' ' + l + (d !== undefined ? ': ' + JSON.stringify(d) : '')); if (!c) fails.push(l); };

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  const pg = await b.newPage({ viewport: { width: 1500, height: 900 } });
  const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.goto('file://' + ARCHIVO);
  await pg.waitForTimeout(2000);
  await pg.evaluate(() => {
    const o = document.getElementById('loginOvl'); if (o) o.style.display = 'none';
    window._pedidas = [];
    window.gs = (a, d, okc) => { if (a === 'GET_EVOS_DEL_DIA') window._pedidas.push(d && d.fecha); okc && okc([]); };
    window.api = (a, d) => { if (a === 'GET_EVOS_DEL_DIA') window._pedidas.push(d && d.fecha); return Promise.resolve([]); };
    DB = [{ ID_CAMA: '1', OCUPADA: false }];
    const t = _turnoLogico(); _aplicarTurno(t.fecha, t.turno);
    setTab('P');
  });
  await pg.waitForTimeout(300);
  const estado = () => pg.evaluate(() => ({ g: v('gDate'), hoyT: _turnoLogico().fecha, vivo: $('gDate').classList.contains('turno-hoy'),
    rf: $('regFecha').value, sigOff: $('regSig').disabled, hoyVis: $('regHoy').style.display !== 'none', tab: ATAB }));
  const menos = (f, n) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };

  let e = await estado();
  const H = e.hoyT;
  si('en hoy: ▶ deshabilitado y sin botón «Hoy»', e.rf === H && e.sigOff && !e.hoyVis, e);
  await pg.click('#regSig', { force: true }); e = await estado();
  si('▶ en hoy no lleva al futuro', e.g === H && e.vivo, e.g);
  await pg.click('#regAnt'); await pg.waitForTimeout(200); e = await estado();
  si('◀ retrocede un día, con ▶ y «Hoy» disponibles', e.g === menos(H, 1) && !e.vivo && !e.sigOff && e.hoyVis && e.rf === menos(H, 1), e);
  const ped = await pg.evaluate(() => window._pedidas.slice());
  si('…y la tabla pide las evoluciones de esa fecha', ped.indexOf(menos(H, 1)) !== -1, ped);
  await pg.click('#regAnt'); await pg.click('#regSig'); await pg.waitForTimeout(200); e = await estado();
  si('◀ ◀ ▶ deja en ayer', e.g === menos(H, 1), e.g);
  await pg.evaluate(f => { $('regFecha').value = f; regIrA(f); }, menos(H, 10)); await pg.waitForTimeout(200); e = await estado();
  si('el calendario salta a una fecha', e.g === menos(H, 10) && /\d/.test(await pg.textContent('#tblFecha')), e.g);
  await pg.evaluate(() => regIrA('2999-01-01')); e = await estado();
  si('una fecha futura vuelve a hoy', e.g === H && e.vivo, e.g);
  await pg.click('#regAnt'); await pg.waitForTimeout(100);
  await pg.click('#regHoy'); e = await estado();
  si('«Hoy» vuelve al turno vigente', e.g === H && e.vivo, e.g);
  await pg.click('#regAnt'); await pg.waitForTimeout(100);
  await pg.evaluate(() => setTab('G')); e = await estado();
  si('al salir de Registro la app vuelve sola al turno vigente', e.tab === 'G' && e.g === H && e.vivo, e);
  si('sin errores JS', errs.length === 0, errs);
  await b.close();
  if (fails.length) { console.log('\n❌ ' + fails.length + ' fallas'); process.exit(1); }
  console.log('\n✅ Registro se navega entre días');
})();
