// identidad_cruzada.js — Una evolución no puede copiar a su cama los datos personales del paciente de OTRA cama
// (10-dic-2026). Diego: la cama 3 quedó con nombre, RUT y demás del paciente de la cama 2; el guardado de la Noche
// del 9-dic de la cama 3 llegó con la identidad de la cama 2. El servidor ahora rechaza ese guardado. Datos FICTICIOS.
// Uso: node build/checks/identidad_cruzada.js
const fs = require('fs'), path = require('path'), vm = require('vm');
let fallos = 0;
const si = (m, c, d) => { console.log((c ? '✅ ' : '❌ ') + m + (d !== undefined ? ': ' + JSON.stringify(d) : '')); if (!c) fallos++; };
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'v2', 'svc_evoluciones.gs'), 'utf8');
const ini = src.indexOf('function _identidadDeOtraCama');
si('la función existe', ini > 0);
const fin = src.indexOf('\n}\n', ini) + 3;
const CAMAS = [
  { ID_CAMA: '2', OCUPADA: true, NOMBRE: 'Juan Prueba Uno', RUT: '11.111.111-1' },
  { ID_CAMA: '3', OCUPADA: true, NOMBRE: 'Ana Prueba Dos', RUT: '22.222.222-2' },
  { ID_CAMA: '4', OCUPADA: false, NOMBRE: 'Pedro Ya Egresado', RUT: '33.333.333-3' },
];
const ctx = { repoLeerTodos: () => CAMAS, esVerdadero: (x) => x === true || String(x).toUpperCase() === 'TRUE' };
vm.createContext(ctx);
vm.runInContext(src.slice(ini, fin), ctx);
const f = (d) => ctx._identidadDeOtraCama(d, CAMAS[1], '3');
si('el nombre de la cama 2 en la evolución de la cama 3 se rechaza', f({ PAC_NOMBRE: 'juan  prueba uno', PAC_RUT: '' }) === '2');
si('el RUT de la cama 2 (otro formato) se rechaza', f({ PAC_NOMBRE: 'Ana Prueba Dos', PAC_RUT: '111111111' }) === '2');
si('los datos propios pasan', f({ PAC_NOMBRE: 'Ana Prueba Dos', PAC_RUT: '22.222.222-2' }) === '');
si('corregir el nombre a uno nuevo pasa', f({ PAC_NOMBRE: 'Ana María Prueba Dos', PAC_RUT: '' }) === '');
si('el nombre de un paciente ya egresado no cuenta', f({ PAC_NOMBRE: 'Pedro Ya Egresado' }) === '');
const g = src.slice(src.indexOf('function guardarEvolucion'), src.indexOf('function guardarEvolucion') + 9000);
si('guardarEvolucion lo pregunta y rechaza como VALIDACION', /_identidadDeOtraCama\(datos, cama, idCama\)[\s\S]{0,300}ERR\.VALIDACION/.test(g));

// ── El navegador: abrir la cama 2 y, antes de que cargue, la 3 (lo que pasó el 9-dic) ──
(async () => {
  const { chromium } = require('playwright-core');
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
  await p.addInitScript(() => {
    window._DEL = { 2: 5, 3: 5 };
    window.google = { script: { run: { withSuccessHandler(okF) { return { withFailureHandler() { return {
      api(a, d) { const cama = d && d.idCama; const r = a === 'GET_CONFIG_UI' ? { NUM_CAMAS: 12, BANNERS: {} } : a === 'GET_EVO_TURNO' ? window._EVO[cama] : null;
        setTimeout(() => okF({ ok: true, data: r }), a === 'GET_EVO_TURNO' ? (window._DEL[cama] || 5) : 5); }
    }; } }; } } } };
  });
  await p.goto('file://' + path.resolve(__dirname, '..', '..', 'v2', 'index.html'));
  await p.waitForTimeout(600);
  const R = await p.evaluate(async () => {
    DB = [{ ID_CAMA: '2', OCUPADA: true, PATIENT_ID: 'p2', NOMBRE: 'Juan Prueba Uno', RUT: '11.111.111-1', EDAD: 70, SEXO: 'M', DIAGNOSTICO: 'dx dos', VIA_AEREA: 'TOT', SOPORTE: 'VM' },
          { ID_CAMA: '3', OCUPADA: true, PATIENT_ID: 'p3', NOMBRE: 'Ana Prueba Dos', RUT: '', EDAD: '', SEXO: 'F', DIAGNOSTICO: '', VIA_AEREA: 'TOT', SOPORTE: 'VM' }];
    const pv = (c, pid) => ({ ID_CAMA: c, PATIENT_ID: pid, TURNO_KEY: '2026-12-09-Dia', VENT_VIA_AEREA: 'TOT', VENT_SOPORTE: 'VM', VENT_MODO: 'ACVC' });
    window._EVO = { 2: { actual: { ...pv('2', 'p2'), PAC_NOMBRE: 'Juan Prueba Uno', PAC_EDAD: 70 }, previa: pv('2', 'p2') }, 3: { actual: null, previa: pv('3', 'p3') } };
    window._DEL = { 2: 300, 3: 5 };
    abrirPanel('2', false); abrirPanel('3', false);
    await new Promise((r) => setTimeout(r, 700));
    return { cama: $('cBed').value, nom: v('fNombre'), rut: v('fRut'), edad: v('fEdad'), sexo: v('fSexo'), dx: v('fDx'), cargando: $('lov').style.display };
  });
  si('la respuesta atrasada de la cama 2 no llena el formulario de la cama 3', R.cama === '3' && R.nom === 'Ana Prueba Dos' && R.rut === '' && R.edad === '' && R.sexo === 'F' && R.dx === '', R);
  si('…y el «Cargando» se apaga igual', R.cargando === 'none', R.cargando);
  await b.close();
  process.exit(fallos ? 1 : 0);
})();
