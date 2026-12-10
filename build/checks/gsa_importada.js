// gsa_importada.js — LOS GASES Y EL LABORATORIO DEL PACIENTE (hoja GSA_IMPORTADAS).
//
// Nació en la tanda 2b (sep-2026) como importador de los PDF del laboratorio con disparador a las 06:30. El
// 10-dic-2026 Diego lo retiró («ya tenemos otra forma de pegarlos y agregarlos a cada paciente… no lo usamos,
// sácalo junto con lo de las 06:30»). Desde entonces se fija:
//  0. Que la importación por PDF, su bandeja y su disparador NO vuelvan; y que el disparador que siga instalado
//     en producción se borre solo la próxima vez que despierte.
//  1. Pegar el laboratorio desde la tarjeta de la cama (GSA_PEGAR): por PATIENT_ID, sin repetir el mismo informe.
//  2. El turno del gas lo calcula el SERVIDOR con la misma regla y los mismos cortes de CONFIG que el cliente:
//     04:00 → NOCHE del día anterior.
//  3. La hoja impresa marca lo del laboratorio con asterisco y lo alterado en negrita con flecha (B/N).
//  4. La hoja diaria mezcla el gas en la columna del turno que le corresponde, aunque no tenga evolución.
// Datos inventados — ni un RUT ni un nombre real.
//
// Uso: node build/checks/gsa_importada.js (requiere playwright-core)
const fs = require('fs');
const path = require('path');
const v2 = path.join(__dirname, '..', '..', 'v2');
const fails = [];
const eq = (l, g, w) => { const okk = JSON.stringify(g) === JSON.stringify(w); console.log((okk ? '✅' : '❌') + ' ' + l + ': ' + JSON.stringify(g) + (okk ? '' : ' (esperado ' + JSON.stringify(w) + ')')); if (!okk) fails.push(l); };
const si = (l, c) => eq(l, !!c, true);
const lee = f => fs.readFileSync(path.join(v2, f), 'utf8');

/* ── Arnés del servidor ── */
global.esVerdadero = x => x === true || x === 'TRUE' || x === 'true';
const CFG = { TURNO_DIA_INICIO: '9', TURNO_NOCHE_INICIO: '21' };
global.leerConfig = (k, d) => (k in CFG && CFG[k] !== '') ? CFG[k] : d;
global.escribirConfig = (k, v) => { CFG[k] = v; };
global.ok = d => ({ ok: true, data: d }); global.err = (m, c, e) => ({ ok: false, error: m + (e ? ' ' + e.stack : ''), codigo: c });
global.ERR = { VALIDACION: 'V', INTERNO: 'I' };
global._tz = () => 'America/Santiago';
global.Utilities = { getUuid: () => 'u-' + Math.random().toString(36).slice(2), formatDate: (d, tz, f) => { const p = n => ('0' + n).slice(-2); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + (f.indexOf('HH') > -1 ? ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':00' : ''); } };
global.conLock = fn => fn();
let _u = 0; global.uid = p => p + '_' + (++_u);
global.ahoraTS = () => '2026-09-04 06:31:00'; global.hoyISO = () => '2026-09-04';
global.Logger = { log: () => {} }; global.console = console;
const DB = { GSA_IMPORTADAS: [], CAMAS_ESTADO: [], ARCHIVO_PACIENTES: [], NOTIFICACIONES: [], AUDIT_LOG: [] };
global.repoLeerTodos = (h, k, val) => (DB[h] || []).filter(r => k === undefined || String(r[k]) === String(val)).map(r => Object.assign({}, r));
global.repoLeerFiltrado = (h, k, pred) => (DB[h] || []).filter(r => pred(r[k])).map(r => Object.assign({}, r));
global.repoInsertar = (h, o) => { (DB[h] = DB[h] || []).push(Object.assign({}, o)); return o; };
global.repoActualizar = (h, k, id, campos) => { const r = (DB[h] || []).find(x => String(x[k]) === String(id)); if (!r) return false; Object.assign(r, campos); return true; };
global.repoActualizarDonde = (h, fn, mut) => { let n = 0; (DB[h] || []).forEach(r => { if (fn(r)) { Object.assign(r, mut(r) || {}); n++; } }); return n; };
const NOTIFS = []; global.notifRegistrar = n => { NOTIFS.push(n); return 'n'; };
global.auditar = a => { DB.AUDIT_LOG.push(a); };
// _rutNormal / rutValido son las reales de svc_camas.gs (se recortan del fuente)
const camasSrc = lee('svc_camas.gs');
const corta = (src, nombre) => { const i = src.indexOf('function ' + nombre + '('); const j = src.indexOf('\n}\n', i); return src.slice(i, j + 3); };
eval(corta(camasSrc, '_rutNormal') + '\n' + corta(camasSrc, 'rutValido'));
eval(corta(lee('infra_fechas.gs'), '_restarDias') + '\n' + corta(lee('infra_fechas.gs'), 'turnoLogicoServidor'));

// El disparador viejo de las 06:30, todavía instalado en el proyecto de mentira.
const TRIGS = [{ getHandlerFunction: () => 'gsaImportarDesdeTrigger', id: 'viejo' }, { getHandlerFunction: () => 'respaldoDiario', id: 'otro' }];
global.ScriptApp = { getProjectTriggers: () => TRIGS.slice(), deleteTrigger: t => { const i = TRIGS.indexOf(t); if (i > -1) TRIGS.splice(i, 1); } };
eval(lee('svc_gsa.gs'));

/* ══ 0 · LA IMPORTACIÓN POR PDF SE FUE ════════════════════════════════════ */
console.log('0 · La importación por PDF y el disparador de las 06:30 están retirados');
const gsaSrc = lee('svc_gsa.gs'), apiSrc = lee('api.gs'), idxSrc = lee('index.html');
['gsaParsear', 'gsaImportarPendientes', 'gsaPendientes', 'gsaAsignar', 'gsaDescartar', 'instalarTriggerGSA', 'gsaDiagnostico', 'gsaImportarAhora', '_gsaTextoDePdf']
  .forEach(f => si('svc_gsa.gs ya no tiene ' + f, !new RegExp('function ' + f + '\\(').test(gsaSrc)));
si('svc_gsa.gs ya no usa Drive ni UrlFetch', !/DriveApp|UrlFetchApp/.test(gsaSrc));
['GSA_IMPORTAR', 'GET_GSA_PENDIENTES', 'GSA_ASIGNAR', 'GSA_DESCARTAR'].forEach(a => si('el dispatcher ya no expone ' + a, !new RegExp("case '" + a + "'").test(apiSrc)));
si('la pantalla ya no llama a la importación ni abre la bandeja', !/GSA_IMPORTAR|GET_GSA_PENDIENTES|gsaBandeja|id="gsaMod"/.test(idxSrc));
const rT = gsaImportarDesdeTrigger();
eq('★ el disparador viejo, al despertar, no hace nada', rT.ok, false);
eq('★ …y se borra solo (los demás disparadores quedan)', TRIGS.map(t => t.id), ['otro']);
global.ScriptApp = { getProjectTriggers: () => { throw new Error('sin permiso'); } };
eq('sin permiso para ver disparadores tampoco se cae', gsaImportarDesdeTrigger().ok, false);

/* ══ 1 · PEGAR EL LABORATORIO DESDE LA TARJETA ════════════════════════════ */
console.log('\n1 · Pegar el laboratorio desde la tarjeta de la cama');
DB.CAMAS_ESTADO.push({ ID_CAMA: '8', OCUPADA: true, PATIENT_ID: 'pid-cama8', NOMBRE: 'W' });
{
{ const r = gsaPegarCama({ idCama: '8', fecha: '2026-09-04', hora: '04:10', valores: { PH: 7.41, PCR: 120, LACTATO: 1.2, LEUCOCITOS: 14.2 } }, { firma: 'DMV' });
  const g = DB.GSA_IMPORTADAS.find(x => x.ID_GSA === (r.data || {}).id) || {};
  if (!r.ok) console.log('ERR', JSON.stringify(r));
  eq('pegado en la tarjeta: queda emparejado al paciente con PCR, lactato y leucocitos', [r.ok, g.PATIENT_ID, g.ESTADO, g.PCR, g.LACTATO, g.LEUCOCITOS], [true, 'pid-cama8', 'ok', 120, 1.2, 14.2]);
  si('a una cama vacía no se pega', !gsaPegarCama({ idCama: '12', valores: { PH: 7.4 } }, {}).ok);
  // 6-dic-2026 (Diego: «el gas se guardaba dos veces»): pegar de nuevo el MISMO informe no crea otra fila.
  const antes = DB.GSA_IMPORTADAS.length;
  const r2 = gsaPegarCama({ idCama: '8', fecha: '2026-09-04', hora: '04:10', valores: { PH: 7.41, PCR: 120, LACTATO: 1.2, LEUCOCITOS: 14.2 } }, { firma: 'DMV' });
  eq('el mismo informe pegado dos veces: una sola fila, y avisa que ya estaba', [DB.GSA_IMPORTADAS.length - antes, r2.ok, (r2.data || {}).repetido, (r2.data || {}).id], [0, true, true, (r.data || {}).id]);
  const r3 = gsaPegarCama({ idCama: '8', fecha: '2026-09-04', hora: '10:30', valores: { PH: 7.38 } }, { firma: 'DMV' });
  eq('otro gas (otra hora) sí se guarda', [DB.GSA_IMPORTADAS.length - antes, !!(r3.data || {}).repetido], [1, false]); }
}
si('★ lo pegado no guarda RUT ni nombre', !DB.GSA_IMPORTADAS.some(g => 'RUT' in g || 'NOMBRE' in g));
DB.GSA_IMPORTADAS.push({ ID_GSA: 'g_viejo_ok', ESTADO: 'ok', PATIENT_ID: 'pid-cama1', FECHA: '2026-09-04', HORA: '03:40', TURNO_KEY: '2026-09-03-Noche', PH: 7.482 });
DB.GSA_IMPORTADAS.push({ ID_GSA: 'g_viejo_sin', ESTADO: 'sin_emparejar', PATIENT_ID: '', FECHA: '2026-09-04', HORA: '05:00', PH: 7.4 });
const dia = gsaDelDia('2026-09-04', ['pid-cama1', 'pid-cama8']).data;
eq('★ las filas que YA se habían importado se siguen leyendo (gsaDelDia por pid)', Object.keys(dia).sort(), ['pid-cama1', 'pid-cama8']);
eq('gsaDeEpisodio devuelve solo lo emparejado', gsaDeEpisodio('pid-cama1').length, 1);

/* ══ 2 · EL TURNO: SERVIDOR = CLIENTE ═════════════════════════════════════ */
console.log('\n2 · El turno del gas se calcula igual en el servidor y en el cliente');
const idx = lee('index.html');
const cli = corta(idx, '_horasTurno') + '\n' + corta(idx, '_turnoLogico');
const turnoCliente = (fecha, hora, cfg) => {
  const ctx = { window: { CFG: cfg }, pad: n => ('0' + n).slice(-2) };
  const fn = new Function('window', 'pad', cli + '\nreturn _turnoLogico;')(ctx.window, ctx.pad);
  const [y, m, d] = fecha.split('-').map(Number); const [hh, mm] = hora.split(':').map(Number);
  const r = fn(new Date(y, m - 1, d, hh, mm)); return r.fecha + '-' + r.turno;
};
[['2026-09-04', '03:40'], ['2026-09-04', '08:59'], ['2026-09-04', '09:00'], ['2026-09-04', '20:59'], ['2026-09-04', '21:00'], ['2026-09-01', '00:10']].forEach(([f, h]) => {
  eq('  ' + f + ' ' + h + ' · servidor = cliente', turnoLogicoServidor(f, h).turnoKey, turnoCliente(f, h, { TURNO_DIA_INICIO: 9, TURNO_NOCHE_INICIO: 21 }));
});
eq('★ 04:00 cae en la NOCHE del día anterior', turnoLogicoServidor('2026-09-04', '03:40').turnoKey, '2026-09-03-Noche');
CFG.TURNO_DIA_INICIO = '8'; CFG.TURNO_NOCHE_INICIO = '20';
eq('★ si la unidad cambia los cortes en CONFIG, los dos lados se mueven juntos (08:30)',
  turnoLogicoServidor('2026-09-04', '08:30').turnoKey, turnoCliente('2026-09-04', '08:30', { TURNO_DIA_INICIO: 8, TURNO_NOCHE_INICIO: 20 }));
CFG.TURNO_DIA_INICIO = '9'; CFG.TURNO_NOCHE_INICIO = '21';

/* ══ 4 · ESQUEMA, API, RESET ══════════════════════════════════════════════ */
console.log('\n4 · Esquema, dispatcher y reset');
const esq = lee('esquema.gs'), api = lee('api.gs'), mto = lee('mantenimiento.gs');
si('la hoja GSA_IMPORTADAS existe y guarda PATIENT_ID (no RUT)', /GSA_IMPORTADAS: \{ headerRows: 1/.test(esq) && !/GSA_IMPORTADAS[\s\S]{0,900}?\['RUT'/.test(esq));
si('el dispatcher expone GET_GSA_DIA y GSA_PEGAR (auditado)', /case 'GET_GSA_DIA'/.test(api) && /case 'GSA_PEGAR':\s*return _auditar/.test(api));
si('el reset vacía GSA_IMPORTADAS', /'GSA_IMPORTADAS'/.test(mto.match(/const _RESET_VACIAR = \[[\s\S]*?\];/)[0]));
si('el historial manda los gases del episodio', /gsa: gsa/.test(lee('svc_evoluciones.gs')));

const { chromium } = require('playwright-core');
(async () => {
  console.log('\n5 · Hoja impresa (B/N) y hoja diaria');
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  const p = await b.newPage({ viewport: { width: 1300, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => {
    window.google = { script: { run: { withSuccessHandler(okF) { return { withFailureHandler() { return {
      api(a) { setTimeout(() => okF({ ok: true, data: (a === 'GET_CONFIG_UI' ? { NUM_CAMAS: 12, BANNERS: {} } : null) }), 5); }
    }; } }; } } } };
  });
  await p.goto('file://' + path.join(v2, 'index.html'));
  await p.waitForTimeout(500);
  const R = await p.evaluate(() => {
    const c = { OCUPADA: 'TRUE', ID_CAMA: '1', PATIENT_ID: 'pid-cama1', NOMBRE: 'PRUEBA', FECHA_INGRESO: '2026-09-01', VIA_AEREA: 'TOT' };
    // El último cultivo va en la ÚLTIMA fila de observaciones (Diego, 6-sep).
    window.RK_CULT = { 'pid-cama1': { fecha: '02-09', nombre: 'Cultivo de secreciones', resultado: 'Klebsiella pneumoniae BLEE' } };
    window.GSA_DIA = { 'pid-cama1': [{ HORA: '03:40', PH: 7.482, PACO2: 31.6, PAO2: 93.7, HCO3: 25.1, EB: 0.8, SATO2: 98.1, FIO2: 40, PAFI: 234, LACTATO: 0.7, HB: 6.8, HTO: 20.2, PLAQUETAS: 55, INR: 1.07, K: 3.2, GLICEMIA: 141, PCR: 175 }] };
    const html = rkHojaHTML(c, '2026-09-04', true);
    window.GSA_DIA = {};
    const vacia = rkHojaHTML(c, '2026-09-04', true);        // sin gas, pero CON cultivo
    window.RK_CULT = { 'pid-cama1': { fecha: '05-09', nombre: 'Hisopado nasal', resultado: '' } };
    const pendiente = rkHojaHTML(c, '2026-09-04', true);
    window.RK_CULT = {};
    const sinCultivo = rkHojaHTML(c, '2026-09-04', true);
    // Hoja diaria: un turno con gas y sin evolución + un turno con las dos
    TL_EVOS = [{ TURNO_KEY: '2026-09-04-Dia', FECHA: '2026-09-04', TURNO: 'Dia', GSA_TOMADA: true, GSA_HORA: '14:00', GSA_PH: 7.4, VENT_SOPORTE: 'VM' }];
    TL_GSA = [{ TURNO_KEY: '2026-09-03-Noche', FECHA: '2026-09-04', HORA: '03:40', PH: 7.482, PACO2: 31.6, PAO2: 93.7, PAFI: 234, HB: 6.8, HTO: 20.2, PLAQUETAS: 55, K: 3.2 },
              { TURNO_KEY: '2026-09-04-Dia', FECHA: '2026-09-04', HORA: '10:30', PH: 7.35, PACO2: 44, PAO2: 80, PAFI: 200 }];
    HJ_SEG = 'todo'; HJ_RANGO = 99; HJ_VACIAS = false;
    const hoja = hojaUCI();
    return { html, vacia, pendiente, sinCultivo, hoja };
  });
  si('★ el pH va con asterisco y en NEGRITA con flecha ↑ (7,48 > 7,50? no: 7,482 → sin flecha)', /<td class="rk-c rk-lab">7,48\*<\/td>/.test(R.html));
  si('★ la hoja tiene SOLO las filas del formulario oficial: sin fila Hb ni Hto (Diego, 6-sep)', !/<td class="rk-c">Hb<\/td>/.test(R.html) && !/<td class="rk-c">Hto<\/td>/.test(R.html));
  si('la hora del gas va en la 1ª columna con asterisco', /<td class="rk-c rk-lab">03:40\*<\/td>/.test(R.html));
  si('PaFi 234 sin flecha (≥ 200)', /<td class="rk-c rk-lab">234\*<\/td>/.test(R.html));
  si('★ observaciones: Hb (6,8↓ negrita), Hto y K⁺ SIEMPRE; plaquetas solo por alteradas; ni INR ni glicemia normales',
    /Lab 03:40\*: <b>Hb 6,8↓<\/b> · Hto 20,2 · <b>K⁺ 3,2↓<\/b> · <b>Plaq 55↓<\/b>/.test(R.html) && !/Glic/.test(R.html) && !/INR 1,07/.test(R.html));
  si('sin gases importados la hoja sale como antes (laboratorio en blanco, sin marcadores)', !/\{\{L_/.test(R.vacia) && !/\*<\/td>/.test(R.vacia));
  si('★ el último cultivo va en la ÚLTIMA fila de observaciones, con su fecha y resultado en negrita (Diego, 6-sep)',
    /<td class="rk-c">PCT<\/td>[\s\S]{0,260}?Cultivo de secreciones 02-09: <b>Klebsiella pneumoniae BLEE<\/b>/.test(R.html));
  si('★ …y SIN asterisco: no lo copió el laboratorio, lo escribió la unidad', !/Cultivo de secreciones 02-09\*/.test(R.html));
  si('★ el cultivo sale aunque NO haya gas importado (son datos distintos)', /Cultivo de secreciones 02-09/.test(R.vacia));
  si('★ una muestra tomada sin informe todavía dice «pendiente» (avisa que está en curso)', /Hisopado nasal 05-09: resultado pendiente/.test(R.pendiente));
  si('sin cultivo del episodio la celda queda en blanco', !/resultado pendiente|Cultivo de secreciones/.test(R.sinCultivo) && !/\{\{L_/.test(R.sinCultivo));
  si('ningún marcador {{L_…}} quedó sin reemplazar', !/\{\{L_/.test(R.html));
  si('★ la hoja diaria muestra el gas del lab en la NOCHE del 3 aunque ese turno no tenga evolución', /🧪 lab 03:40/.test(R.hoja) && /03-sep/.test(R.hoja));
  si('…y en el DÍA del 4 conviven el gas del colega (14:00) y el del lab (10:30)', /pH 7,4/.test(R.hoja) && /🧪 lab 10:30/.test(R.hoja));
  si('…con Hb/Hto/Plaq/K⁺ en su fila', /Hb 6,8 · Hto 20,2 · Plaq 55 · K⁺ 3,2/.test(R.hoja));
  eq('sin errores de página', errs.length, 0);
  await b.close();
  console.log(fails.length ? '\n❌ ' + fails.length + ' FALLOS:\n' + fails.map(f => '  - ' + f).join('\n') : '\n✅ gsa_importada: todo verde');
  process.exit(fails.length ? 1 : 0);
})();
