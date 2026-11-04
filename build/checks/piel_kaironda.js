/**
 * piel_kaironda.js — Guardia de la forma Kaironda «vidrio claro» (v7.08).
 *
 * Mide PROPIEDADES, no una lista de valores vistos en pantalla:
 * 1. Contraste AA de los pares de texto de la paleta Kaironda (tinta sobre
 *    turquesa, atenuado sobre hielo, blanco sobre turquesa oscuro…).
 * 2. La forma está activa por defecto y es una capa APAGABLE: quitar
 *    data-forma devuelve la piel institucional (cromo #04345E, pestañas
 *    #0058A0, sin Manrope ni vidrio).
 * 3. Las superficies de datos (tarjetas de cama, tablas) son opacas y sin
 *    backdrop-filter; el vidrio vive en pocos contenedores y NUNCA en algo
 *    que se repita (una tarjeta por cama).
 * 4. Los semáforos clínicos no cambian (--danger, --warn).
 * 5. Respaldo sin backdrop-filter (@supports not …) con fondos sólidos,
 *    prefers-reduced-transparency apaga el vidrio, y la impresión sale sin
 *    vidrio, sin luces de fondo y con la piel institucional.
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright-core');

const lum = hex => {
  const c = hex.replace('#', '');
  const f = i => { let v = parseInt(c.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(0) + 0.7152 * f(2) + 0.0722 * f(4);
};
const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
const fails = [];
const eq = (l, g, w) => { const okk = String(g) === String(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + g + (okk ? '' : ' (esperado ' + w + ')')); if (!okk) fails.push(l); };

const INDEX = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '..', '..', 'v2', 'index.html');
const SRC = fs.readFileSync(INDEX, 'utf8');

// ── 1. Contraste AA (≥ 4.5:1) de los pares de la paleta ──
// Los extremos del degradado del botón primario se miden los DOS: el texto
// tinta tiene que leerse en la parte más oscura del turquesa.
// Vidrio liquido: el turquesa es translucido, asi que cada tono se compone sobre
// la tarjeta BLANCA que tiene detras (peor caso para el texto tinta es el tono
// mas cargado). Solo la capa de color; el brillo superior aclara, no oscurece.
const _mPrim = SRC.match(/#btnGuardar\{color:#0B3B36;[^}]*?linear-gradient\(180deg,([^)]+\)),([^)]+\))\)/);
const _sobreBlanco = t => { const m = t.match(/rgba\((\d+),(\d+),(\d+),([\d.]+)\)/); if (!m) return null;
  const a = +m[4]; return '#' + [1, 2, 3].map(i => Math.round(+m[i] * a + 255 * (1 - a)).toString(16).padStart(2, '0')).join(''); };
const PRIM = _mPrim ? _mPrim.slice(1).map(_sobreBlanco).filter(Boolean) : [];
eq('el botón primario declara su degradado translúcido de 2 tonos', PRIM.length, 2);
[
  ['tinta sobre hielo (texto de la app)', '#122C34', '#F4F8F7'],
  ['atenuado sobre tarjeta blanca', '#526b70', '#ffffff'],
  ['atenuado sobre hielo', '#526b70', '#F4F8F7'],
  ['pestaña inactiva sobre vidrio', '#46605f', '#e8f3f0'],
  ['tinta sobre turquesa', '#122C34', '#14B8A6'],
  ['taupe sobre porcelana (extremo oscuro)', '#5f574d', '#efedeb'],
  ['--ok (Egr.) sobre porcelana', '#1E7B3C', '#efedeb'],
  ...PRIM.map((c, i) => ['tinta turquesa sobre botón primario, tono ' + (i + 1), '#0B3B36', c]),
  ['blanco sobre turquesa oscuro (--primary)', '#ffffff', '#0F766E'],
  ['turquesa oscuro como texto sobre hielo', '#0F766E', '#F4F8F7'],
  ['blanco sobre cabecera tinta', '#ffffff', '#122C34'],
  ['blanco sobre cabecera (extremo del degradado)', '#ffffff', '#123c42'],
  ['blanco sobre --ok', '#ffffff', '#1E7B3C'],
  ['chip verde', '#1E7B3C', '#e9f5ec'],
  ['chip turquesa (--n-blue)', '#0b6158', '#dcf3ef'],
  ['chip ámbar', '#7a5000', '#fdf1d8'],
  ['chip gris', '#46605f', '#edf3f2'],
  ['botón deshabilitado', '#3d5559', '#c9d6d4'],
].forEach(([nombre, fg, bg]) => {
  const r = Math.round(ratio(fg, bg) * 100) / 100;
  eq('AA ' + nombre + ' (' + r + ':1)', r >= 4.5, true);
});

// ── 2. Estático: la capa vive dentro de @media screen y trae sus respaldos ──
const a = SRC.indexOf('/* ── FORMA KAIRONDA'), z = SRC.indexOf('</style>', a);
const BLOQUE = a > -1 ? SRC.slice(a, z) : '';
eq('el bloque de la forma existe', a > -1, true);
eq('todo el aspecto va dentro de @media screen (la impresión no lo ve)', /@media screen\{/.test(BLOQUE), true);
eq('trae el respaldo @supports not (backdrop-filter)', /@supports not \(\(backdrop-filter:blur\(1px\)\)/.test(BLOQUE), true);
eq('respeta prefers-reduced-transparency', /prefers-reduced-transparency:reduce/.test(BLOQUE), true);
eq('respeta prefers-reduced-motion', /prefers-reduced-motion:reduce/.test(BLOQUE), true);
eq('Manrope incrustada (3 pesos woff2 en base64)', (BLOQUE.match(/font-family:Manrope;font-style:normal;font-weight:(400|600|800);font-display:swap;src:url\(data:font\/woff2;base64,/g) || []).length, 3);
eq('ningún backdrop-filter en piezas de la tarjeta de cama', /\.(bcard|bhdr|bbody|bfoot)[^{]*\{[^}]*backdrop-filter/.test(BLOQUE), false);

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', e => { console.log('❌ error JS: ' + e.message); fails.push('js'); });
  await p.addInitScript(() => {
    const CAMAS = []; for (let i = 1; i <= 12; i++) CAMAS.push({ ID_CAMA: String(i), OCUPADA: i <= 8,
      NOMBRE: 'Demo ' + i, EDAD: 60 + i, SEXO: 'M', DIAGNOSTICO: 'Dx ' + i, VIA_AEREA: i % 3 ? 'TOT' : 'Natural',
      SOPORTE: i % 3 ? 'VM' : 'CNAF', MODO: 'ACVC' });
    window.google = { script: { run: { withSuccessHandler(ok) { return { withFailureHandler() { return {
      api(a) { const R = { GET_CONFIG_UI: { NUM_CAMAS: 12, BANNERS: {} }, GET_TODAS_CAMAS: CAMAS, GET_CATALOGO: ['Weaning'],
        GET_ASIGNACION_TURNO: { team: [], assign: {} }, GET_EVOS_DEL_DIA: [],
        GET_BOOT: { yo: { email: '', firma: 'DEV', dev: true }, config: { NUM_CAMAS: 12, BANNERS: {} }, fases: ['Weaning'], camas: CAMAS, evos: [], asignacion: { team: [], assign: {} } } };
        setTimeout(() => ok({ ok: true, data: R[a] !== undefined ? R[a] : null }), 5); }
    }; } }; } } } };
  });
  await p.goto('file://' + INDEX);
  await p.waitForTimeout(1200);

  const medir = () => p.evaluate(() => {
    const cs = (s, pseudo) => { const e = document.querySelector(s); return e ? getComputedStyle(e, pseudo || null) : null; };
    const bf = s => { const c = cs(s); return c ? (c.backdropFilter || c.webkitBackdropFilter || 'none') : 'sin-elemento'; };
    const r = {};
    r.forma = document.documentElement.getAttribute('data-forma');
    r.piel = document.documentElement.getAttribute('data-piel');
    r.hdrBg = cs('.hdr').backgroundColor; r.hdrImg = cs('.hdr').backgroundImage;
    r.tabsBg = cs('.tabs').backgroundColor; r.tabsBf = bf('.tabs');
    r.font = cs('body').fontFamily;
    r.bodyAntes = cs('body', '::before').content;
    r.camas = document.querySelectorAll('#bedGrid .bcard').length;
    r.bbody = [...document.querySelectorAll('#bedGrid .bcard.occ .bbody')].map(e => getComputedStyle(e).backgroundColor);
    r.tbl = cs('.tbl-scroll') ? cs('.tbl-scroll').backgroundColor : 'rgb(255, 255, 255)';
    // Todo lo que hoy pinta vidrio: cuántos y si alguno vive dentro de una cama
    const vid = [...document.querySelectorAll('body *')].filter(e => { const c = getComputedStyle(e); const v = c.backdropFilter || c.webkitBackdropFilter; return v && v !== 'none'; });
    // Identidad estable de cada elemento: su posición en el documento.
    const todos = [...document.querySelectorAll('body *')];
    r.vid = vid.map(e => todos.indexOf(e));
    r.vidSel = vid.map(e => e.tagName + '.' + String(e.className).split(' ')[0]);
    r.vidrioEnCama = vid.some(e => e.closest('.bcard'));
    r.danger = getComputedStyle(document.documentElement).getPropertyValue('--danger').trim();
    r.warn = getComputedStyle(document.documentElement).getPropertyValue('--warn').trim();
    r.btnColor = cs('#btnGuardar').color;
    r.btnImg = cs('#btnGuardar').backgroundImage;
    r.manrope = document.fonts.check('800 16px Manrope');
    r.losa = cs('#tcG', '::after').pointerEvents + '|' + cs('#tcG', '::after').zIndex;
    // .hbtn fuera de la cabecera (fila de eventos de via aerea): porcelana opaca con letra oscura
    r.evvaBg = cs('.ev-va') ? cs('.ev-va').backgroundImage : 'sin-elemento';
    r.evvaTx = cs('.ev-va') ? cs('.ev-va').color : 'sin-elemento';
    r.hdrHbtnBg = cs('.hdr .hbtn').backgroundColor;
    return r;
  });

  const ON = await medir();
  eq('forma Kaironda activa por defecto', ON.forma, 'kaironda');
  eq('sobre la piel institucional', ON.piel, 'inst');
  eq('letra Manrope en la app', /^Manrope/.test(ON.font), true);
  eq('Manrope cargada (800)', ON.manrope, true);
  eq('cabecera tinta en degradado', /linear-gradient\(\d+deg, rgb\(18, 44, 52\)/.test(ON.hdrImg), true);
  eq('barra de pestañas con vidrio (blur)', /blur\(/.test(ON.tabsBf), true);
  eq('luces del entorno detrás de todo', ON.bodyAntes !== 'none', true);
  eq('camas dibujadas', ON.camas, 12);
  eq('tarjetas de cama ocupadas OPACAS y blancas', ON.bbody.length > 0 && ON.bbody.every(c => c === 'rgb(255, 255, 255)'), true);
  eq('tablas opacas', ON.tbl, 'rgb(255, 255, 255)');
  eq('ningún vidrio dentro de una tarjeta de cama', ON.vidrioEnCama, false);
  eq('semáforo --danger intacto', ON.danger, '#C62828');
  eq('semáforo --warn intacto', ON.warn, '#C47A09');
  eq('botón primario: texto tinta turquesa', ON.btnColor, 'rgb(11, 59, 54)');
  eq('botón primario: turquesa TRANSLÚCIDO (vidrio líquido)', /rgba\(20, 184, 166, 0\.\d+\)/.test(ON.btnImg), true);
  eq('losa decorativa sin clics y detrás del contenido', ON.losa, 'none|0');
  eq('hbtn fuera de la cabecera: porcelana opaca (no vidrio translúcido)', /linear-gradient\(rgb\(253, 253, 252\), rgb\(239, 237, 235\)\)/.test(ON.evvaBg), true);
  eq('hbtn fuera de la cabecera: letra taupe oscura', ON.evvaTx, 'rgb(95, 87, 77)');
  eq('hbtn de la cabecera sigue de vidrio', /^rgba\(/.test(ON.hdrHbtnBg), true);

  // ── Un diálogo ABIERTO sí lleva vidrio (cerrado, no: ver arriba) ──
  const DLG = await p.evaluate(async () => {
    uiConfirm({ titulo: 'Prueba', mensaje: 'x' }); await new Promise(r => setTimeout(r, 120));
    const c = getComputedStyle(document.getElementById('ucCard'));
    const v = c.backdropFilter || 'none';
    document.getElementById('ucCancel').click(); await new Promise(r => setTimeout(r, 120));
    return v;
  });
  eq('diálogo abierto con vidrio (blur)', /blur\(/.test(DLG), true);

  // ── Respaldo sin backdrop-filter: se lee la regla @supports del CSSOM ──
  const SUP = await p.evaluate(() => {
    for (const sh of document.styleSheets) for (const r of sh.cssRules) {
      const scan = rr => { for (const x of rr.cssRules || []) {
        if (x.constructor.name === 'CSSSupportsRule' && /not/.test(x.conditionText) && /backdrop-filter/.test(x.conditionText))
          return [...x.cssRules].map(y => y.selectorText + '{' + y.style.background + '}');
        const s = scan(x); if (s) return s; } return null; };
      const s = scan(r.cssRules ? r : { cssRules: [r] }); if (s) return s;
    }
    return [];
  });
  const solido = sel => SUP.some(t => t.includes(sel) && /\{(#[0-9a-f]{6}|rgb\(\d+, \d+, \d+\))\}/i.test(t));
  eq('sin backdrop-filter: pestañas con fondo sólido', solido('.tabs'), true);
  eq('sin backdrop-filter: diálogo con fondo sólido', solido('.uc-card'), true);
  eq('sin backdrop-filter: barra de guardar sólida', solido('.act-bar'), true);

  // ── Transparencia reducida (emulada por CDP) ──
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
  const RT = await p.evaluate(() => { const c = getComputedStyle(document.querySelector('.tabs')); return (c.backdropFilter || 'none') + '|' + c.backgroundImage; });
  eq('transparencia reducida: pestañas sin vidrio y sólidas', RT, 'none|none');
  await cdp.send('Emulation.setEmulatedMedia', { features: [] });

  // ── Impresión: sin vidrio, sin luces, con la piel institucional ──
  await p.emulateMedia({ media: 'print' });
  const PR = await p.evaluate(() => {
    const vid = [...document.querySelectorAll('.tabs,.hdr,.act-bar,.uc-card,.tlmodal,.mnav,.tc-wrap')].filter(e => { const c = getComputedStyle(e); return (c.backdropFilter || 'none') !== 'none'; });
    return { vid: vid.length, antes: getComputedStyle(document.body, '::before').content,
      sombra: getComputedStyle(document.querySelector('.tc-wrap.on')).boxShadow,
      tabs: getComputedStyle(document.querySelector('.tabs')).backgroundColor };
  });
  eq('impresión: ningún vidrio de la capa', PR.vid, 0);
  eq('impresión: sin luces de fondo', PR.antes, 'none');
  eq('impresión: el contenedor no lleva sombra', PR.sombra, 'none');
  eq('impresión: pestañas con el color institucional', PR.tabs, 'rgb(0, 88, 160)');
  await p.emulateMedia({ media: 'screen' });

  // ── Apagar la capa: vuelve la piel institucional intacta ──
  await p.evaluate(() => document.documentElement.removeAttribute('data-forma'));
  const OFF = await medir();
  eq('sin data-forma: cromo institucional #04345E', OFF.hdrBg, 'rgb(4, 52, 94)');
  eq('sin data-forma: pestañas azul San Pablo', OFF.tabsBg, 'rgb(0, 88, 160)');
  eq('sin data-forma: sin vidrio en pestañas', OFF.tabsBf, 'none');
  eq('sin data-forma: sin Manrope', /Manrope/.test(OFF.font), false);
  eq('sin data-forma: sin luces de fondo', OFF.bodyAntes, 'none');
  // La capa agrega vidrio solo a POCOS contenedores, y ninguno repetido: un
  // selector con blur que aparece más de una vez sería una tarjeta o una fila.
  const nuevos = ON.vid.map((x, i) => [x, ON.vidSel[i]]).filter(([x]) => OFF.vid.indexOf(x) < 0);
  console.log('   vidrio que agrega la capa: ' + nuevos.map(x => x[1]).join(' · '));
  eq('la capa agrega vidrio a pocos contenedores (<= 6)', nuevos.length > 0 && nuevos.length <= 6, true);
  const rep = nuevos.map(x => x[1]).filter((s, i, a) => a.indexOf(s) !== i);
  eq('ningún contenedor con vidrio se repite', rep.length, 0);
  eq('sin data-forma: carpeta manila de vuelta', OFF.bbody.every(c => c !== 'rgb(255, 255, 255)'), true);

  await b.close();
  console.log(fails.length ? ('❌ ' + fails.length + ' FALLOS') : '✅ TODO OK');
  process.exit(fails.length ? 1 : 0);
})();
