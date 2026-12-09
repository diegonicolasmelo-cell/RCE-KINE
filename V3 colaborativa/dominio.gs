/**
 * dominio.gs — fusión de 3 archivos del repo (dominio_calculos.gs, dominio_validacion.gs, dominio_texto.gs).
 * En Apps Script todos los archivos comparten un mismo espacio global:
 * la fusión es organizativa, el código es idéntico.
 */


// ════════════════════════════════════════════════════════════════════
// ── dominio_calculos.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * dominio_calculos.gs — Cálculos clínicos PUROS (sin acceso a Sheets).
 * Portados desde v1 sin cambios de fórmula. Testeables aislados.
 */

/** Peso ideal (kg) por sexo y talla (cm). Fórmula de Devine. */
function calcularPI(sexo, tallaCm) {
  const t = parseFloat(tallaCm);
  if (!t || t <= 0 || !sexo) return 0;
  const base = String(sexo).toUpperCase() === 'M' ? 50 : 45.5;
  return Math.round((base + 0.91 * (t - 152.4)) * 10) / 10;
}

/**
 * Cálculos respiratorios derivados de una evolución.
 * @param {Object} evo  objeto con campos ventilatorios, PAC_PESO_IDEAL y VENT_MODO
 * @return {Object} { CALC_ML_KG, CALC_VOL_MIN, CALC_IE, CALC_DP, CALC_CESR, CALC_TOBIN, CALC_IROX }
 */
function calcularRespiratorio(evo) {
  const n = v => parseFloat(v) || 0;
  const vt   = n(evo.VENT_VT);
  const fr   = n(evo.VENT_FR);
  const peep = n(evo.VENT_PEEP);
  const ppl  = n(evo.VENT_PPL);
  const flujo = n(evo.VENT_FLUJO);
  const ti   = n(evo.VENT_TI);
  const fio2 = n(evo.VENT_FIO2);
  const spo2 = n(evo.VENT_SPO2);
  const pi   = n(evo.PAC_PESO_IDEAL);
  const modo = evo.VENT_MODO || '';
  const calc = {};

  if (vt > 0 && pi > 0) calc.CALC_ML_KG = Math.round((vt / pi) * 10) / 10;
  if (vt > 0 && fr > 0) calc.CALC_VOL_MIN = Math.round((vt * fr / 1000) * 100) / 100;
  if (['ACVC', 'ACPC'].indexOf(modo) !== -1 && flujo > 0 && fr > 0 && ti > 0) {
    const te = 60 / fr - ti;
    if (te > 0) calc.CALC_IE = '1:' + (Math.round((te / ti) * 10) / 10);
  }
  // Mecánica con PEEP total (PEEP + AutoPEEP): DP = Ppl − PEEPtot; Cest = VT/DP
  const peepTot = peep + n(evo.VENT_AUTOPEEP);
  if (ppl > 0 && peep >= 0) calc.CALC_DP = Math.round((ppl - peepTot) * 10) / 10;
  if (vt > 0 && ppl > 0 && (ppl - peepTot) > 0) calc.CALC_CESR = Math.round((vt / (ppl - peepTot)) * 10) / 10;
  if (['CPAP/PS', 'CFLEX', 'S/T'].indexOf(modo) !== -1 && fr > 0 && vt > 0) {
    calc.CALC_TOBIN = Math.round((fr / (vt / 1000)) * 10) / 10;
  }
  if (['CNAF', 'OAF/CTAF', 'CTAF'].indexOf(modo) !== -1 && spo2 > 0 && fio2 > 0 && fr > 0) {
    // ROX estándar: SpO2 / FiO2 (fracción) / FR — corte clásico 4.88
    calc.CALC_IROX = Math.round(((spo2 / (fio2 / 100)) / fr) * 100) / 100;
  }
  return calc;
}


// ════════════════════════════════════════════════════════════════════
// ── dominio_validacion.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * dominio_validacion.gs — Validación de payloads PURA (sin Sheets).
 * Devuelve array de mensajes de error (vacío = OK). Se corre ANTES del lock.
 * Acepta tanto claves de esquema (PAC_EDAD…) como alias del cliente (idCama…).
 */

function validarPayloadEvolucion(d) {
  const errs = [];
  if (!d) return ['Payload vacío'];

  if (!d.ID_CAMA && !d.idCama) errs.push('Falta ID_CAMA');
  if (!d.TURNO_KEY && !d.turnoKey) errs.push('Falta TURNO_KEY');
  if (!d.PLAN_FIRMA_KINE || String(d.PLAN_FIRMA_KINE).trim() === '') errs.push('Falta firma del kinesiólogo');

  // En INGRESO (crea el episodio) el nombre es obligatorio
  const esIngreso = d.ES_INGRESO === true || String(d.ES_INGRESO) === 'true';
  if (esIngreso && (!d.PAC_NOMBRE || String(d.PAC_NOMBRE).trim() === '')) {
    errs.push('Falta nombre del paciente (ingreso)');
  }

  _rango(errs, d.PAC_EDAD, 'Edad', 15, 110, true);
  _rango(errs, d.PAC_TALLA, 'Talla (cm)', 100, 230, false);
  _rango(errs, d.VENT_FIO2, 'FiO₂ (%)', 21, 100, false);
  _rango(errs, d.VENT_SPO2, 'SpO₂ (%)', 0, 100, false);
  _rango(errs, d.VENT_VT, 'VT (ml)', 50, 1500, false);
  _rango(errs, d.VENT_FR, 'FR (rpm)', 4, 60, false);
  _rango(errs, d.PAC_BARTHEL, 'Barthel', 0, 100, true);

  if (d.VENT_PEEP) {
    const p = parseFloat(d.VENT_PEEP);
    if (!isNaN(p) && p > 30) errs.push('PEEP > 30 cmH₂O — verificar: ' + d.VENT_PEEP);
  }
  // 1-dic-2026 (Diego): la KTM ya no bloquea el guardado (validarKTM queda como referencia, sin efecto). Lo que manda el
  // celular se guarda tal cual y se corrige desde el computador.
  validarPVE(d).forEach(function (m) { errs.push(m); });
  return errs;
}

/**
 * validarKTM — las reglas del trío de KTM, EN EL SERVIDOR (20-ago-2026).
 *
 * 🔴 POR QUÉ EXISTE. Estas reglas vivían SOLO en el navegador (`guardar()`, con
 * un toast y un `return`). Cualquier ruta que no pase por ese formulario se las
 * salta — y el botón ➕ del Registro Diario, que es por donde va a entrar la
 * corrección retroactiva, no pasa por ahí. Una regla clínica que solo vive en la
 * pantalla no es una regla: es una sugerencia.
 *
 * 🪤 LO QUE DELIBERADAMENTE **NO** SE VALIDA AQUÍ, y por qué. Cada una de estas
 * se probó y rompía el camino de todos los días:
 *
 *  · «REALIZADA exige nivel»: el formulario arranca en estado `'r'` con el nivel
 *    vacío, y `aplicarGatesEval` BORRA el nivel cuando SAS = 1. Exigirlo aquí
 *    bloquearía el guardado normal. El nivel se exige en la ruta de corrección
 *    del ➕, que es donde alguien está declarando una KTM a conciencia.
 *  · «nivel o razón sin ningún estado»: de noche la KTM no aplica, el estado se
 *    apaga y el nivel se HEREDA de la cama sin que nadie lo limpie, con la
 *    tarjeta oculta. Rechazar eso bloquearía **toda evolución nocturna** de un
 *    paciente con KTM de día, y sin forma de destrabarlo desde la pantalla. El
 *    nivel huérfano se NORMALIZA al guardar, no se rechaza.
 *  · «'' distinto de false»: ningún lector del sistema los distingue
 *    (`esVerdadero` trata igual los dos). Perder la evolución entera por esa
 *    diferencia sería cobrar carísimo algo que nadie honra.
 *
 * Y lo que SÍ se valida además del trío (28-ago-2026): la razón «Otro» de la
 * KTM no realizada exige su fundamento. Se puede exigir sin romper nada porque,
 * a diferencia del nivel, «Otro» no se hereda ni lo escribe ningún automatismo:
 * lo elige una persona en el turno, en la misma pantalla donde está el campo.
 *
 * Devuelve un array de mensajes (vacío = OK).
 */
/**
 * Razones de «KTM no realizada» que exigen fundamento escrito: SOLO «Otro».
 * «Indicación médica» se evaluó y quedó fuera (decisión de Manuel, 28-ago-2026):
 * es legítima y frecuente, y obligar ahí le cobra un trámite al turno en un caso
 * que se entiende. Tampoco entra al subregistro — se pide el porqué exactamente
 * donde se va a leer, así que esta lista y `_KTM_RAZON_SUBREGISTRO` (svc_stats.gs)
 * dicen hoy lo mismo.
 * Espejo exacto de `KTM_RAZONES_CON_FUNDAMENTO` en index.html: si las dos se
 * separan, el turno ve un campo opcional que el servidor va a rechazar y no hay
 * forma de destrabarlo desde la pantalla. La guardia vigila la paridad.
 */
var _KTM_RAZON_EXIGE_FUNDAMENTO = ['Otro'];

function validarKTM(d) {
  const errs = [];
  if (!d) return errs;
  const vv = function (x) { return x === true || String(x) === 'true'; };
  const r = vv(d.KTM_REALIZADA), s = vv(d.KTM_SUSPENDIDA), n = vv(d.KTM_NO_REALIZADA);
  if (!r && !s && !n) return errs;   // nada declarado: no hay nada que validar

  // Exclusividad. Imposible desde la pantalla (`setKTMstate` es excluyente),
  // alcanzable por API.
  if ((r && s) || (r && n) || (s && n)) {
    errs.push('KTM: solo puede estar en UNO de los tres estados (realizada, suspendida o no realizada).');
  }

  // De noche la KTM no aplica: la estadística manual nunca tuvo casilla
  // nocturna, y el REM cuenta sesiones sin filtrar turno. Confirmado con la
  // planilla real (20-ago-2026): las 36 KTM realizadas son TODAS de día.
  const turno = String(d.TURNO || d.turno || '');
  if (turno === 'Noche') {
    errs.push('KTM: en turno noche la kinesiterapia motora no aplica; no se declara estado.');
  }

  if (n && !String(d.KTM_NO_RAZON || '').trim()) {
    errs.push('KTM: indica la razón por la que NO se realizó.');
  }
  // Las razones que no se explican solas exigen el porqué: sin él la KTM queda
  // declarada con un motivo hueco y así entra al subregistro mensual. Va en el
  // SERVIDOR y no solo en la pantalla porque el ➕ del Registro Diario
  // (corrección retroactiva) no pasa por `guardar()`. (28-ago-2026, Manuel.)
  //   · «Otro» no dice nada por definición, y es la única que obliga.
  // Las otras seis se explican solas y no se les cobra un campo más — incluida
  // «Indicación médica», que absorbió a «Decisión médica» (eran la misma razón
  // escrita de dos formas) pero NO exige fundamento.
  if (n && _KTM_RAZON_EXIGE_FUNDAMENTO.indexOf(String(d.KTM_NO_RAZON || '').trim()) !== -1
        && !String(d.KTM_NO_COMENTARIO || '').trim()) {
    errs.push('KTM: «' + String(d.KTM_NO_RAZON).trim() + '» necesita que escribas el fundamento.');
  }
  if (s && !String(d.KTM_CONTRA_RAZON || '').trim() && !String(d.KTM_CONTRA_MANUAL || '').trim()) {
    errs.push('KTM: indica la razón de la contraindicación.');
  }
  return errs;
}

/**
 * validarPVE — la razón de una PVE NO realizada, EN EL SERVIDOR
 * (28-ago-2026, pedido de Manuel).
 *
 * 🔴 POR QUÉ EXISTE. `PVE_SC_RAZON` no se validaba en NINGUNA parte: ni en la
 * pantalla ni aquí. El HTML declaraba «No se realizó PVE: SIEMPRE con razón» en
 * un comentario y el campo de al lado decía «Detalle (opcional)». Resultado: se
 * podía cerrar el turno con la PVE marcada en «No» y sin decir por qué, y ese
 * porqué —el dato del weaning de ese turno— ya no se recuperaba. Igual que con
 * la KTM, la regla va en el servidor porque el ➕ del Registro Diario
 * (corrección retroactiva) no pasa por `guardar()`.
 *
 * 🪤 LO QUE DELIBERADAMENTE **NO** SE VALIDA, y por qué:
 *
 *  · **Nada cuando `PVE_VAL` no viene en el payload.** `_podarEventosPayload`
 *    borra el grupo PVE completo cuando la rama no está activa en el formulario,
 *    y entonces el servidor PRESERVA lo ya guardado. Exigir sobre una clave
 *    ausente rechazaría el re-guardado de cualquier turno viejo —los que se
 *    guardaron antes de esta regla, sin razón— y no habría forma de destrabarlo
 *    desde la pantalla, porque la rama PVE no se repuebla al reabrir el turno.
 *    Las filas históricas sin razón se corrigen abriendo esa evolución, no
 *    bloqueando la siguiente.
 *  · **Nada cuando hubo extubación sin PVE.** Ahí el formulario manda razón y
 *    detalle VACÍOS a propósito (el evento es la extubación, con su tipo), así
 *    que exigirlos trabaría un turno por un campo que el propio cliente
 *    descarta.
 *
 * Devuelve un array de mensajes (vacío = OK).
 */
/**
 * Razones de «PVE no realizada» que exigen escribir cuál: SOLO «Otra», la única
 * del catálogo que por definición no dice nada. Las otras ocho se explican solas
 * y conservan el detalle opcional — misma decisión que con «Indicación médica»
 * en la KTM: no cobrarle un trámite al turno en un caso que ya se entiende.
 * Espejo exacto de `PVE_RAZONES_CON_MOTIVO` en index.html y de
 * `_PVE_RAZON_SUBREGISTRO` en svc_stats.gs: si se separan, el turno ve un campo
 * opcional que el servidor va a rechazar y no hay forma de destrabarlo desde la
 * pantalla. La guardia vigila que las tres digan lo mismo.
 */
var _PVE_RAZON_EXIGE_MOTIVO = ['Otra'];

function validarPVE(d) {
  const errs = [];
  if (!d) return errs;
  const vv = function (x) { return x === true || String(x) === 'true' || String(x) === 'TRUE'; };
  // PVE superada SIN extubar (tanda 2a): la razón es obligatoria y la
  // extubación no puede venir marcada a la vez (el candado del PRD, en el
  // servidor: por aquí pasa también el ➕ del Registro Diario).
  if (String(d.PVE_VAL || '') === 'si' && vv(d.PVE_SUP_SIN_EXT)) {
    if (String(d.PVE_RESULTADO || '') !== 'superada') errs.push('PVE: «no se extubó» solo aplica a una PVE superada.');
    if (!String(d.PVE_SUP_SIN_EXT_RAZ || '').trim()) errs.push('PVE superada sin extubar: indica por qué no se extubó.');
    if (/^Otra$/i.test(String(d.PVE_SUP_SIN_EXT_RAZ || '').trim())) errs.push('PVE superada sin extubar: «Otra» necesita que describas el motivo.');
    if (vv(d.EXT_OCURRIO)) errs.push('PVE superada sin extubar: no puede venir marcada una extubación en el mismo turno.');
    return errs;
  }
  if (String(d.PVE_VAL || '') !== 'no') return errs;   // ausente o 'si'/'nc': nada que validar
  // Extubación sin PVE: el evento del turno es otro y el formulario manda los
  // PVE_SC_* vacíos a propósito.
  // 🪤 Salvo `sin_condiciones`, que NO es una extubación (decisión clínica
  // jul-2026): significa justamente que no hubo PVE, así que ahí la razón sí se
  // exige. La condición es CARÁCTER POR CARÁCTER la de `_pveMotivo`
  // (svc_stats.gs): si se separan, la estadística mostraría la razón de una fila
  // que la validación nunca obligó a escribir. La guardia vigila las dos.
  if (vv(d.EXT_OCURRIO) && String(d.EXT_TIPO || '') !== 'sin_condiciones') return errs;

  const raz = String(d.PVE_SC_RAZON || '').trim();
  if (!raz) {
    errs.push('PVE: indica por qué NO se realizó la prueba de ventilación espontánea.');
    return errs;                                       // sin razón, el motivo no tiene de qué colgar
  }
  if (_PVE_RAZON_EXIGE_MOTIVO.indexOf(raz) !== -1 && !String(d.PVE_SC_DET || '').trim()) {
    errs.push('PVE: «' + raz + '» necesita que describas el motivo.');
  }
  return errs;
}

/**
 * _ktmCantidad — la cantidad de sesiones, acotada a 1..9.
 *
 * Existe para que la fórmula deje de estar copiada. Estaba escrita a mano en el
 * front (`index.html`, al armar el payload) y repetida en el REM; el servidor no
 * la acotaba en ninguna parte, así que por API entraba cualquier número.
 */
function _ktmCantidad(v) {
  const n = parseInt(v, 10);
  return String(Math.min(9, Math.max(1, isNaN(n) ? 1 : n)));
}

function validarPayloadIngreso(d) {
  const errs = [];
  if (!d) return ['Payload vacío'];
  if (!d.idCama && !d.ID_CAMA) errs.push('Falta idCama');
  const nombre = d.nombre || d.NOMBRE || d.PAC_NOMBRE;
  if (!nombre || String(nombre).trim() === '') errs.push('Falta nombre del paciente');
  const firma = d.firmaKine || d.PLAN_FIRMA_KINE || d.FIRMA_KINE;
  if (!firma || String(firma).trim() === '') errs.push('Falta firma del kinesiólogo');
  _rango(errs, d.edad || d.EDAD, 'Edad', 15, 110, true);
  _rango(errs, d.talla || d.TALLA_CM, 'Talla (cm)', 100, 230, false);
  return errs;
}

/** Valida rango si el valor viene (no vacío). entero=true fuerza int. */
function _rango(errs, val, etiqueta, min, max, entero) {
  if (val === undefined || val === null || val === '') return;
  const num = entero ? parseInt(val) : parseFloat(val);
  if (isNaN(num) || num < min || num > max) {
    errs.push(etiqueta + ' fuera de rango (' + min + '-' + max + '): ' + val);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
//  🗂️ Rama episodio/turno (11-sep-2026) — dos reglas que viven en el
//  SERVIDOR además del cliente. Puras: reciben lo que necesitan y no leen la
//  planilla, para poder probarlas en Node como el resto de este archivo.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * validarSBC — «PARA REGISTRAR SBC DEBE TENER NECESARIAMENTE FSS-ICU» (Diego,
 * 9-sep), afinado el 11-sep: «del episodio, al menos 1; eso quiere decir: lo
 * evalué, después lo traté». SBC es el nivel 3 de KTM (sedente al borde de la
 * cama) y el ítem 3 del FSS-ICU es esa misma actividad: si el paciente se
 * sentó al borde de la cama, la escala tiene que existir.
 * @param d        payload del turno
 * @param tieneFSS true si el episodio YA tiene al menos un FSS (serie o ULT_FSS)
 */
function validarSBC(d, tieneFSS) {
  const errs = [];
  if (!d) return errs;
  const vv = function (x) { return x === true || String(x) === 'true'; };
  if (!vv(d.KTM_REALIZADA)) return errs;
  if (String(d.KTM_NIVEL_KTR || '') !== '3') return errs;
  const fssHoy = d.EVAL_T_FSS !== '' && d.EVAL_T_FSS != null;
  if (fssHoy || tieneFSS) return errs;
  errs.push('SBC (KTM nivel 3) exige al menos un FSS-ICU en el episodio: mídelo en Evaluaciones y vuelve a guardar.');
  return errs;
}

/**
 * validarTransicionVA — la vía aérea NO cambia sin un evento declarado
 * (línea fina: parámetros = turno; vía aérea y soporte = episodio). Es el
 * espejo en el servidor de `_avisosTransicion()` del cliente, que hasta aquí
 * avisaba y dejaba pasar con «Guardar igual» — así se perdió la extubación de
 * la cama 13. La salida sigue existiendo, pero cuesta una razón escrita
 * (TRANS_MOTIVO), que viaja al hito y no a EVOLUCIONES.
 * @param d      payload del turno
 * @param cama   fila de CAMAS_ESTADO tal como estaba ANTES de este guardado
 */
function validarTransicionVA(d, cama) {
  const errs = [];
  if (!d || !cama) return errs;
  const vv = function (x) { return x === true || String(x) === 'true'; };
  if (vv(d.ES_INGRESO)) return errs;                    // al ingresar no hay transición
  const ini = String(cama.VIA_AEREA || '').trim();
  if (!ini || !cama.PATIENT_ID) return errs;            // cama sin episodio: no hay «venía con»
  const va = String(d.VENT_VIA_AEREA_FINAL || d.VENT_VIA_AEREA || '').trim();
  if (!va || va === ini) return errs;
  // Con CUALQUIER evento de vía aérea declarado, el cambio tiene explicación:
  // la regla es «no cambia sin evento», no «el evento tiene que ser exactamente
  // este». Si el colega declaró decanulación donde correspondía extubación, el
  // cliente lo avisa; el servidor no rechaza un turno que sí declaró.
  if (vv(d.EXT_OCURRIO) || vv(d.INTUB_OCURRIO) || vv(d.EXT_REINTUB) || vv(d.TQT_OCURRIO) || vv(d.DECAN_OCURRIO)) return errs;
  const inv = function (x) { return x === 'TOT' || x === 'TQT'; };
  const motivo = String(d.TRANS_MOTIVO || '').trim();
  const falta = function (msg) { if (motivo.length >= 5) return; errs.push(msg); };
  if (ini === 'TOT' && va === 'TQT' && !vv(d.TQT_OCURRIO))
    falta('Venía con TOT y queda con TQT, pero no hay traqueostomía registrada. Decláralo en «¿Qué pasó hoy con la vía aérea?» o escribe por qué.');
  if (ini === 'TOT' && !inv(va) && !vv(d.EXT_OCURRIO))
    falta('Venía con TOT y queda con ' + va + ', pero no hay extubación registrada. Decláralo en «¿Qué pasó hoy con la vía aérea?» o escribe por qué.');
  if (ini === 'TQT' && !inv(va) && !vv(d.DECAN_OCURRIO))
    falta('Venía con TQT y queda con ' + va + ', pero no hay decanulación registrada. Decláralo en «¿Qué pasó hoy con la vía aérea?» o escribe por qué.');
  if (!inv(ini) && inv(va) && !vv(d.INTUB_OCURRIO) && !vv(d.EXT_REINTUB) && !vv(d.TQT_OCURRIO))
    falta('Venía con ' + ini + ' y queda con ' + va + ', pero no hay intubación ni reintubación registrada. Decláralo en «¿Qué pasó hoy con la vía aérea?» o escribe por qué.');
  return errs;
}


// ════════════════════════════════════════════════════════════════════
// ── dominio_texto.gs ──
// ════════════════════════════════════════════════════════════════════

/**
 * dominio_texto.gs — Generador de texto clínico PURO.
 * Portado desde v1 (se conserva la estética/salida, D8), adaptado a nombres v2:
 *   EX_RUIDOS_MAN→EX_RUIDOS_LOC · EX_SECR_CANT/TIPO→RESP_SECR_QTY/CAR ·
 *   VENT_POST_EXT(_VAL)→EXT_OCURRIO/EXT_POST_DET. Se agrega la fase clínica (FASE_JSON).
 */
/** Minúscula SOLO en la inicial: conserva siglas («BNM», «VNI») y nombres propios. */
function _lcIni(s) {
  s = String(s || ''); if (!s) return '';
  // Las siglas se respetan: «VNI», «CNAF», «Naricera-NRC» no pasan a «vNI»
  const t = s.split(/[\s\/-]/)[0];
  if (t.length > 1 && t === t.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(t)) return s;
  return s.charAt(0).toLowerCase() + s.slice(1);
}

/**
 * «Queda con» de la reintubación — espejo exacto de `_reintubEquipoTxt` del
 * cliente (index.html), que ya lo narraba en sus TRES ramas.
 *
 * 🔴 El servidor no lo decía en NINGUNA (detectado 14-ago-2026). O sea que el
 * colega leía en pantalla «…se reintuba a las 03:20 con TOT N° 8.0 a 22 cm,
 * quedando en modo ACVC (Vt 420 ml…)» y lo que quedaba ARCHIVADO en la
 * evolución cortaba en «…a las 03:20.». El estado posterior es parte del
 * registro desde la v4.3 —estado previo → evento → estado posterior— y la
 * reintubación era la única transición que lo perdía al guardarse.
 *
 * Es el mismo patrón que ya se pagó con las secreciones y con la fecha de los
 * filtros: dos generadores de la misma frase que se van separando. Si alguien
 * toca uno, tiene que tocar el otro; la guardia lo vigila leyendo el fuente.
 */
function _reintubEquipoTxt(d) {
  const val = k => String((d && d[k]) || '').trim();
  const tn = val('REINTUB_TOT_N'), cm = val('REINTUB_TOT_CM');
  const mo = val('REINTUB_MODO'), pa = val('REINTUB_PARAMS');
  let t = '';
  if (tn) t += ` con TOT N° ${tn}${cm ? ' a ' + cm + ' cm' : ''}`;
  if (mo) t += `, quedando en modo ${mo}${pa ? ' (' + pa + ')' : ''}`;
  else if (pa) t += `, quedando con ${pa}`;
  return t;
}

function generarTextoEvolucion(d) {
  const v  = k => (d[k] !== undefined && d[k] !== null && d[k] !== '') ? String(d[k]) : null;
  const vn = k => parseFloat(d[k]) || 0;
  const txt = [];

  // 1. Encabezado
  const esIngreso = esVerdadero(d.ES_INGRESO);
  const turnoLabel = d.TURNO === 'Noche' ? 'TURNO NOCHE' : 'TURNO DÍA';
  txt.push(esIngreso ? `KINESIOLOGÍA ${turnoLabel} — INGRESO` : `KINESIOLOGÍA ${turnoLabel}`);

  // 2. Diagnóstico
  const dx = v('PAC_DIAGNOSTICO');
  if (esIngreso) {
    txt.push(`Paciente ingresa a UCI${dx ? ' con diagnóstico de ' + dx : ''}.`);
  } else {
    const dias = v('DIA_ESTADIA') || '?';
    txt.push(`Paciente en día ${dias} de estadía en UCI${dx ? '. Dx: ' + dx : ''}.`);
  }

  // 2b. Fase clínica (nuevo)
  const fases = _parseFases(d.FASE_JSON);
  if (fases.length) txt.push(fases.map(_faseIntro).join(' '));

  // 3. Sedación / GCS
  const sed = v('SED_TIPO') || 'Sin sedación';
  const sas = v('SED_SAS');
  const gcsO = v('SED_GCS_O') || '?', gcsV = v('SED_GCS_V') || '?', gcsM = v('SED_GCS_M') || '?';
  const gcsTot = v('SED_GCS_TOT') || '?';
  const s5q = v('SED_S5Q'), coop = v('SED_COOPERACION');
  const bnm = esVerdadero(d.SED_BNM);
  const va = v('VENT_VIA_AEREA') || 'Natural';
  const intubado = va === 'TOT' || va === 'TQT';

  // El escalón SIEMPRE se narra si existe, con su SAS (ago-2026, reporte de
  // Álvaro vía Diego): la rama de BNM se comía el escalón y el SAS solo salía
  // en dos ramas. Con BNM el escalón va igual — el bloqueo no borra la pauta.
  // SAS ACTUAL y META son cosas distintas (ago-2026, PRD_SAS_REAL.md). Hasta
  // esta versión había un solo número y se narraba como meta: con un paciente
  // en SAS 6 y meta 4 no había forma de escribir la verdad. Espejo exacto del
  // cliente — si se cambia uno hay que cambiar el otro (lección de las
  // secreciones), y la guardia lo comprueba leyendo los dos fuentes.
  const meta = v('SED_SAS_META');
  const sasTxt = sas ? ` con SAS ${sas}${meta ? ` (meta ${meta})` : ''}` : (meta ? ` para meta SAS ${meta}` : '');
  const escTxt = (sed && sed !== 'Sin sedación') ? (sed === 'Fuera de escalón' ? 'fuera de escalón' : `en ${sed.toLowerCase()}`) : '';
  // La sedación vigil se nombra: es la que NO cuenta como sedación profunda.
  const vigilTxt = esVerdadero(d.SED_VIGIL) ? ' vigil (control de agitación)' : '';
  let farm = [];
  try { farm = JSON.parse(d.SED_FARMACOS || '[]') || []; } catch (e) { farm = []; }
  const farmTxt = farm.length ? (sasTxt ? ` (${farm.map(function (x) { return String(x).toLowerCase(); }).join(', ')})` : ` con ${farm.map(function (x) { return String(x).toLowerCase(); }).join(', ')}`) : '';
  // 9-dic-2026 (Diego): con las dosis del celular, «Sedado con fentanilo 1,2 mcg/kg/h y propofol 2 mg/kg/h, SAS 3».
  // Espejo del cliente (genTexto) — mantener en paridad.
  const sedDos = (sed && sed !== 'Sin sedación') ? _textoBombasKaptus(d.KAP_SED_DETALLE) : [];
  const sasDos = sas ? `, SAS ${sas}${meta ? ` (meta ${meta})` : ''}` : (meta ? `, meta SAS ${meta}` : '');
  let sedStr = sedDos.length ? (bnm ? `Sedado con ${_textoYLista(sedDos)}+BNM${sasDos || ', meta SAS 1'}.` : `Sedado${vigilTxt} con ${_textoYLista(sedDos)}${sasDos}.`)
             : bnm ? `Sedado${escTxt ? ' ' + escTxt : ''}+BNM${sasTxt || ' para meta SAS 1'}${farmTxt}.`
             : (sed === 'Sin sedación') ? 'Sin sedoanalgesia.'
             : `Sedado${vigilTxt} ${escTxt}${sasTxt}${farmTxt}.`;
  // GCS: el total (SED_GCS_TOT="11T") y la verbal (SED_GCS_V="1T") ya vienen con
  // "T" desde el cliente en intubado; /15 solo para paciente sin VA artificial.
  sedStr += ` GCS ${gcsTot}${intubado ? '' : '/15'} (O:${gcsO}, V:${gcsV}, M:${gcsM})`;
  const s5qTxt = s5q === 'lt3' ? '<3' : (s5q === 'gte3' ? '≥3' : s5q);
  if (s5q)  sedStr += `, S5Q ${s5qTxt}/5`;
  // Cooperación: solo si NO está profundamente sedado (SAS ≠ 1-2 o GCS > 7).
  const _sasN = parseInt(sas, 10), _gcsN = parseInt(gcsTot, 10);
  if (coop && ((!isNaN(_sasN) && _sasN !== 1 && _sasN !== 2) || (!isNaN(_gcsN) && _gcsN > 7))) sedStr += `, ${coop}`;
  sedStr += '.';
  if (bnm) sedStr += ' Bajo BNM.';
  txt.push(sedStr);

  // 4. Hemodinamia
  // 25-nov-2026 (acuerdo 6.1 de NEXT): sin estado hemodinámico NO hay línea de HDN. Antes se
  // inventaba «estable» y una evolución que nadie revisó afirmaba que el paciente estaba estable.
  // Espejo del cliente (genTexto) — mantener en paridad.
  const hEst = v('HEMO_ESTADO');
  const dva  = v('HEMO_DVA');
  const mDVA = esVerdadero(d.HEMO_MULTI_DVA), nDVA = v('HEMO_NUM_DVA');
  const tend = esVerdadero(d.HEMO_TENDENCIA), tendT = v('HEMO_TEND_TIPO');
  // Formato pedido por Diego (ago-2026): «HDN estable c/DVA en dosis bajas
  // para meta PAM 65» — corto, y la meta PAM (que JAMÁS llegaba al texto,
  // reporte de Álvaro) inmediatamente después de la HDN.
  let hemoStr = `HDN ${hEst === 'Estable' ? 'estable' : 'inestable'}`;
  // 9-dic-2026 (Diego): cada droga con su dosis, sin «droga vasoactiva» ni «dosis baja/media/alta».
  const dvaDos = (dva && dva !== 'Sin requerimientos' && dva !== 'sin DVA') ? _textoBombasKaptus(d.KAP_DVA_DETALLE) : [];
  if (!dva || dva === 'Sin requerimientos' || dva === 'sin DVA') hemoStr += ' s/DVA';
  else if (dvaDos.length) hemoStr += ' con ' + _textoYLista(dvaDos);
  else {
    hemoStr += ' c/DVA';
    if (mDVA && nDVA) hemoStr += ` (${nDVA} drogas en paralelo)`;
  }
  if (esVerdadero(d.HEMO_META_PAM) && v('HEMO_PAM')) hemoStr += ` para meta PAM ${v('HEMO_PAM')} mmHg`;
  if (v('HEMO_PA')) hemoStr += `, PA ${String(v('HEMO_PA')).replace(/\((\d+)\)/, '(PAM $1)')} mmHg`;
  if (/^\d+$/.test(String(v('HEMO_FC') || '').trim())) hemoStr += `, FC ${String(v('HEMO_FC')).trim()} lpm`;
  if (tend && tendT) hemoStr += `, con tendencia a ${tendT}`;
  if (hEst) txt.push(hemoStr + '.');
  const bic = _textoBombasKaptus(d.KAP_OTRAS_DETALLE).map(function (x) { return x.replace(/^(\S+)\s+/, '$1 en BIC a '); });
  if (bic.length) { const t = _textoYLista(bic); txt.push(t.charAt(0).toUpperCase() + t.slice(1) + '.'); }
  const pic = vn('HEMO_PIC'), ppc = vn('HEMO_PPC');
  if (pic > 0 || ppc > 0) {
    const nm = [];
    if (pic > 0) nm.push(`PIC ${pic} mmHg`);
    if (ppc > 0) nm.push(`PPC ${ppc} mmHg`);
    txt.push('Neuromonitoreo: ' + nm.join(', ') + '.');
  }
  // DVE: la sigla se expande porque la evolución la lee también un médico fuera
  // de la UCI. Espejo del cliente (index.html) — mantener en paridad.
  if (esVerdadero(d.NEURO_DVE)) {
    const dveAlt = vn('NEURO_DVE_ALTURA');
    txt.push('Derivación ventricular externa (DVE)' + (dveAlt > 0 ? ` a ${dveAlt} cmH2O` : '') + '.');
  }

  // 5. Vía aérea
  const diasVA = v('DIAS_VA');
  const totN = v('VENT_TOT_NUM'), totCm = v('VENT_TOT_CM'), tqtT = v('VENT_TQT_TIPO');
  const conMotivo = m => { m = String(m || '').trim(); if (!m) return ''; const ml = m.toLowerCase(); return (ml.indexOf('por ') === 0 || ml.indexOf('para ') === 0) ? ' ' + ml : ' por ' + ml; };
  if (va === 'TOT' && esVerdadero(d.TOT_CAMBIO)) {
    txt.push(`Se realiza cambio de TOT${conMotivo(v('TOT_CAMBIO_MOTIVO'))}.`);
  }
  if (va === 'TQT' && esVerdadero(d.TQT_CAMBIO)) {
    txt.push(`Se realiza cambio de cánula de TQT${conMotivo(v('TQT_CAMBIO_MOTIVO'))}.`);
  }
  if (va === 'TOT') {
    // Redacción y norma estandarizadas (ago-2026, Diego): «a X cm de arcada
    // dental» — el punto de fijación es norma de la unidad, no una elección.
    const desc = (totN || totCm) ? ` N° ${totN || '?'} a ${totCm || '?'} cm de arcada dental` : '';
    txt.push(`VAA mediante TOT${desc}${diasVA ? ` (día ${diasVA})` : ''}${esVerdadero(d.TOT_CAMBIO) ? ' (tubo nuevo)' : ''}.`);
  } else if (va === 'TQT' && !esVerdadero(d.TQT_OCURRIO)) {
    const tqtN = v('VENT_TQT_CALIBRE');
    const desc = (tqtN ? ` N° ${tqtN}` : '') + (tqtT ? ` tipo ${tqtT}` : '');
    txt.push(`VAA mediante TQT${desc}${diasVA ? ` (día ${diasVA})` : ''}${esVerdadero(d.TQT_CAMBIO) ? ' (cánula nueva)' : ''}.`);
  } else if (va === 'Full Face' || va === 'Oronasal') {
    txt.push(`Paciente con máscara ${va} de VNI.`);
  }
  // TQT instalada ESTE turno: puede venir de TOT o Natural. La justificación
  // son los DÍAS DE VM; el previo se guarda pero no se narra, y la ventilación
  // actual la describe el «Queda con».
  if (esVerdadero(d.TQT_OCURRIO)) {
    const tqtN = v('VENT_TQT_CALIBRE');
    const tec = String(v('TQT_TECNICA') || '').toLowerCase();
    const hq = v('TQT_HORA');
    const det = String(v('TQT_DET') || '').trim();
    const dvmN = parseInt(d.DIAS_VM);
    const tras = (!isNaN(dvmN) && dvmN > 0) ? `Tras ${dvmN} día${dvmN === 1 ? '' : 's'} de VM, se` : 'Se';
    txt.push(`${tras} realiza traqueostomía${tec ? ' ' + tec : ''}${hq ? ' a las ' + hq + ' hrs' : ''}, con cánula N° ${tqtN || '?'}${tqtT ? ' ' + String(tqtT).toLowerCase() : ''}${det ? ' (' + det + ')' : ''}.`);
    const tSop = v('TQT_SOP_POST'), tModo = v('TQT_MODO_POST'), tPar = v('TQT_PARAMS');
    if (tSop || tModo) {
      let q = tSop === 'VM' ? `Queda conectado a VM${tModo ? ' en modo ' + tModo : ''}`
            : `Queda en ${tSop || 'oxigenoterapia'}${tModo ? ', ' + _lcIni(tModo) : ''}`;
      txt.push(q + (tPar ? `. ${tPar}` : '') + '.');
    }
  }

  // 6. Parámetros ventilatorios
  const sop = v('VENT_SOPORTE') || 'Ambiente';
  const modo = v('VENT_MODO') || '';
  const diasSop = v('DIAS_VM');
  const vt = vn('VENT_VT'), fr = vn('VENT_FR'), peep = vn('VENT_PEEP');
  const pmax = vn('VENT_PMAX'), fio2 = vn('VENT_FIO2'), spo2 = vn('VENT_SPO2');
  const mlkg = vn('CALC_ML_KG'), vm = vn('CALC_VOL_MIN'), dp = vn('CALC_DP');
  const ipap = vn('VENT_IPAP'), epap = vn('VENT_EPAP'), ps = vn('VENT_PS');
  const flujo = vn('VENT_FLUJO'), irox = vn('CALC_IROX'), tobin = vn('CALC_TOBIN');
  const hact = esVerdadero(d.VENT_H_ACTIVA);
  const pafi = vn('VENT_PAFI');

  let ventStr = '';
  if (esVerdadero(d.TQT_OCURRIO)) {
    // TQT este turno: el estado ventilatorio previo se omite del texto
  } else if (sop === 'VM') {
    // Intro + parámetros en 3 líneas: volúmenes/frecuencia · presiones/mecánica · oxigenación
    const pinsp = vn('VENT_PINSP'), pmedia = vn('VENT_PMEDIA'), ppl = vn('VENT_PPL');
    const autopeep = vn('VENT_AUTOPEEP'), cesr = vn('CALC_CESR'), ie = v('CALC_IE'), ti = vn('VENT_TI');
    let intro = `En VMI, modo ${modo || '?'}${diasSop ? ` (día ${diasSop} de VM)` : ''}`;
    if (d.VENT_ADAPTADO !== undefined && d.VENT_ADAPTADO !== null && d.VENT_ADAPTADO !== '') {
      intro += `, con ${esVerdadero(d.VENT_ADAPTADO) ? 'adecuada' : 'inadecuada'} interacción P-VM`;
    }
    if (hact) intro += ', con humidificación activa';
    txt.push(intro + '.');
    const j = a => a.filter(Boolean).join(', ');
    const l1 = j([
      vt > 0 ? `Vti ${vt} ml${mlkg > 0 ? ` (${mlkg} ml/kg PI)` : ''}` : null,
      ps > 0 ? `PS ${ps} cmH₂O` : null,
      pinsp > 0 ? `Pinsp ${pinsp} cmH₂O` : null,
      fr > 0 ? `FR ${fr} rpm` : null,
      vm > 0 ? `VM ${vm} L/min` : null,
      flujo > 0 ? `Flujo ${flujo} L/min` : null,
      ti > 0 ? `Ti ${ti} s` : null,
      ie ? `I:E ${ie}` : null,
      tobin > 0 ? `Índice de Tobin ${tobin}` : null,
    ]);
    const l2 = j([
      pmax > 0 ? `Pmax ${pmax} cmH₂O` : null,
      pmedia > 0 ? `Pmedia ${pmedia} cmH₂O` : null,
      peep > 0 ? `PEEP ${peep} cmH₂O` : null,
      ppl > 0 ? `Ppl ${ppl} cmH₂O` : null,
      autopeep > 0 ? `AutoPEEP ${autopeep} cmH₂O` : null,
      dp > 0 ? `DP ${dp} cmH₂O` : null,
      cesr > 0 ? `Cesr ${cesr} ml/cmH₂O` : null,
    ]);
    const umaVM = v('KTM_UMA');
    const l3 = j([
      fio2 > 0 ? `FiO₂ ${fio2}%` : null,
      spo2 > 0 ? `SpO₂ ${spo2}%` : null,
      pafi > 0 ? `PaFiO₂ ${pafi}` : null,
      umaVM ? `UMA ${umaVM}` : null,
    ]);
    if (l1) txt.push(`Parámetros: ${l1}.`);
    if (l2) txt.push(l2 + '.');
    if (l3) txt.push(l3 + '.');
  } else if (sop === 'VNI') {
    const ipapMax = vn('VENT_IPAP_MAX');
    // Modo CPAP: la presión única viaja en la columna del PEEP — narrar
    // IPAP/EPAP dejaba «IPAP ?/? cmH₂O» (reporte de Diego, ago-2026).
    if (modo === 'CPAP') ventStr = `En VNI modo CPAP, CPAP ${peep > 0 ? peep : '?'} cmH₂O`;
    else ventStr = `En VNI modo ${modo}, IPAP ${ipap > 0 ? ipap : '?'}${ipapMax > 0 ? '–' + ipapMax : ''}/${epap > 0 ? epap : '?'} cmH₂O`;
    if (vt > 0) ventStr += `, VT ${vt} ml`;
    if (fio2 > 0) ventStr += `, FiO₂ ${fio2}%`;
    if (spo2 > 0) ventStr += `, SpO₂ ${spo2}%`;
    if (pafi > 0) ventStr += `, PaFiO₂ ${pafi}`;
    txt.push(ventStr + '.');
  } else if (modo === 'CNAF' || modo === 'OAF/CTAF' || modo === 'CTAF' || sop === 'CNAF') {
    // v2: CNAF/OAF es un MODO bajo soporte 'Oxigenoterapia/OAF' (sop==='CNAF' cubre filas v1)
    const temp = vn('VENT_TEMP'), umaC = v('KTM_UMA');
    txt.push(`Ventila espontáneo con apoyo de ${modo || 'CNAF'}${hact ? ' con humidificación activa' : ''}.`);
    const pb = [
      flujo > 0 ? `Flujo ${flujo} L/min` : null,
      temp > 0 ? `T° ${temp}°C` : null,
      fio2 > 0 ? `FiO2 ${fio2}%` : null,
      fr > 0 ? `FR ${fr} rpm` : null,
      umaC ? `UMA ${umaC}` : null,
      spo2 > 0 ? `SpO2 ${spo2}%` : null,
      irox > 0 ? `índice ROX ${irox}` : null,
    ].filter(Boolean).join(', ');
    if (pb) txt.push(`Parámetros: ${pb}.`);
  } else if (sop === 'Oxigenoterapia/OAF' || sop === 'Oxigenoterapia') {
    // Naricera/MMV/MR — y HME/Tubo T/válvula de fonación en TQT sin VM
    const litros = vn('VENT_LITROS'), umaO = v('KTM_UMA');
    // La sigla se expande: la evolución la leen también fuera de la unidad, y
    // «por MR» no dice nada. «Mascarilla» sigue mapeada por las evoluciones
    // anteriores a ago-2026, cuando MR se llamaba así. Espejo de _MODO_LARGO
    // en el cliente (index.html) — mantener en paridad.
    const _MODO_LARGO = { 'MR': 'mascarilla de reservorio', 'Mascarilla': 'mascarilla de reservorio' };
    const dev = (modo && modo !== 'Sin soporte') ? (_MODO_LARGO[modo] || modo) : '';
    if (modo === 'Válvula de fonación') {
      txt.push(`Ventila espontáneo con válvula de fonación${(litros > 0 || fio2 > 0) ? ' y O2 adicional' : ''}.`);
    } else {
      txt.push(`Ventila espontáneo con FiO2 adicional${dev ? ' por ' + dev : ''}.`);
    }
    const pb = [
      litros > 0 ? `${litros} Lpm` : null,
      fio2 > 0 ? `FiO2 ${fio2}%` : null,
      fr > 0 ? `FR ${fr} rpm` : null,
      umaO ? `UMA ${umaO}` : null,
      spo2 > 0 ? `SpO2 ${spo2}%` : null,
    ].filter(Boolean).join(', ');
    if (pb) txt.push(`Oxigenoterapia: ${pb}.`);
  } else {
    const umaA = v('KTM_UMA');
    const vfon = (modo === 'Válvula de fonación') ? ' con válvula de fonación' : '';
    const partes = [
      fr > 0 ? `FR ${fr} rpm` : null,
      umaA ? `UMA ${umaA}` : null,
      spo2 > 0 ? `SpO2 ${spo2}%` : null,
    ].filter(Boolean);
    txt.push(`Ventila espontáneo${vfon} sin O2 adicional${partes.length ? ', ' + partes.join(', ') : ''}.`);
  }

  // PVE / extubación — narrativa clínica (paridad con el preview del cliente)
  (function () {
    const pveVal = v('PVE_VAL'), pveRes = v('PVE_RESULTADO');
    const extH = v('EXT_HORA'), extTipo = v('EXT_TIPO'), extMot = v('EXT_MOTIVO');
    const postDet = v('EXT_POST_DET'), peModo = v('EXT_PE_MODO');
    const horaTxt = extH ? ` a las ${extH} hrs` : '';
    const queda = () => {
      if (peModo) txt.push(`Paciente queda con ${peModo === 'Ambiente' ? 'vía aérea natural sin soporte' : peModo}${postDet ? '. ' + postDet : ''}.`);
      else if (postDet) txt.push(postDet + '.');
    };
    // NO CORRESPONDE (ago-2026, pedido de Manuel): el paciente sigue en VM
    // porque la causa que lo llevó ahí no está resuelta, así que no procede ni
    // PVE ni extubación. No es lo mismo que «no se hizo»: aquí la prueba
    // todavía no está sobre la mesa, y por eso el turno no cuenta como
    // candidato a PVE ni suma a la racha de la alerta.
    if (pveVal === 'nc') {
      txt.push('No procede PVE ni extubación en este turno: causa de base no resuelta. Mantiene soporte ventilatorio.');
      return;
    }
    if (pveVal === 'si') {
      if (pveRes === 'superada' && esVerdadero(d.PVE_SUP_SIN_EXT)) {
        // Tanda 2a (PRD_PVE_SUPERADA_SIN_EXTUBAR): la prueba se superó y NO se
        // extubó. Paridad con genTexto del cliente.
        const sr = v('PVE_SUP_SIN_EXT_RAZ');
        txt.push(`Se realiza PVE con resultado superado. No se extuba${sr ? ' por ' + _lcIni(sr) : ''}; mantiene ventilación mecánica.`);
      } else if (pveRes === 'superada') {
        txt.push(`Se realiza PVE con resultado superado, progresando a extubación${horaTxt}.`);
        if (esVerdadero(d.EXT_REINTUB)) {
          const rz = v('EXT_REINTUB_RAZ'), rh = v('REINTUB_HORA');
          txt.push(`Sin embargo, paciente evoluciona con ${(rz || 'falla respiratoria').toLowerCase()} por lo que se reintuba${rh ? ' a las ' + rh + ' hrs' : ''}${_reintubEquipoTxt(d)}.`);
        } else queda();
      } else if (pveRes === 'frustra') {
        let mots = [];
        try { mots = JSON.parse(d.PVE_FR_MOTIVOS || '[]') || []; } catch (e) {}
        const mstr = mots.length ? mots.join(', ') : 'aspectos clínicos';
        txt.push(`Se realiza PVE según protocolo con resultado fallido por ${mstr}. Paciente continúa con soporte ventilatorio.`);
      } else txt.push('Se realiza PVE según protocolo.');
    } else if (pveVal === 'no' && !esVerdadero(d.EXT_OCURRIO)) {
      // Paridad con el cliente (ago-2026): la razón de NO hacer PVE —
      // «Decisión médica» entre ellas — no llegaba al texto del servidor.
      const scR = v('PVE_SC_RAZON'), scD = v('PVE_SC_DET');
      txt.push(`No se realiza PVE en este turno${scR ? ' por ' + _lcIni(scR) : ''}${scD ? ' (' + scD + ')' : ''}. Mantiene soporte ventilatorio.`);
    } else if (esVerdadero(d.EXT_OCURRIO)) {
      let e2 = extTipo === 'autoextubacion' ? `Paciente se autoextuba${horaTxt}`
             : extTipo === 'accidental' ? `Extubación accidental${horaTxt}`
             : `Se realiza extubación${extTipo === 'sin_protocolo' ? ' sin protocolo' : ''}${horaTxt}`;
      if (extMot) e2 += `. ${extMot}`;
      txt.push(e2 + '.');
      if (esVerdadero(d.EXT_REINTUB)) {
        const rz = v('EXT_REINTUB_RAZ'), rh = v('REINTUB_HORA');
        txt.push(`Posteriormente requiere reintubación${rh ? ' a las ' + rh + ' hrs' : ''}${rz ? ' por ' + rz.toLowerCase() : ''}${_reintubEquipoTxt(d)}.`);
      } else queda();
    }
  })();

  // RCP del turno (evento no derivable): va al texto, a la entrega y al timeline
  if (esVerdadero(d.PROC_RCP)) {
    const ciclos = v('PROC_RCP_CICLOS'), hr = v('PROC_RCP_HORA'), det = v('PROC_RCP_DET');
    txt.push(`Se realiza reanimación cardiopulmonar${hr ? ' a las ' + hr + ' hrs' : ''}${ciclos ? `, ${ciclos} ciclo${ciclos === '1' ? '' : 's'}` : ''}${det ? '. ' + det : ''}.`);
  }
  // Desvinculación de VM (TQT) — paridad con el preview del cliente
  if (esVerdadero(d.DESVINC_OCURRIO)) {
    const dh = v('DESVINC_HORA'), da = v('DESVINC_A'), dm = v('DESVINC_MOTIVO');
    let t1 = `Se desvincula de ventilación mecánica${dh ? ' a las ' + dh + ' hrs' : ''}${da ? ', quedando con ' + da : ''}`;
    if (dm) t1 += ` (${_lcIni(dm)})`;
    txt.push(t1 + '.');
    if (esVerdadero(d.DESVINC_RECONEXION)) {
      const hrs = String(d.DESVINC_HORAS || '').replace('.', ',');
      txt.push(`Se reconecta a VM${v('DESVINC_HORA_RECON') ? ' a las ' + v('DESVINC_HORA_RECON') + ' hrs' : ''}${hrs ? `, completando ${hrs} h de desvinculación` : ''}.`);
    } else {
      txt.push('Continúa desvinculado de VM al término del turno.');
    }
    if (v('DESVINC_DET')) txt.push(v('DESVINC_DET') + '.');
  }
  // Válvula de fonación — uso del turno (Rehabilitación)
  if (esVerdadero(d.VFON_USADA)) {
    let t2 = `Se instala válvula de fonación${v('VFON_MIN') ? ' por ' + v('VFON_MIN') + ' minutos' : ''}`;
    if (v('VFON_TOL')) t2 += `, con tolerancia ${_lcIni(v('VFON_TOL'))}`;
    if (v('VFON_DET')) t2 += `. ${v('VFON_DET')}`;
    txt.push(t2 + '.');
  }
  // Gases arteriales del turno (bloque opcional)
  if (esVerdadero(d.GSA_TOMADA)) {
    const g = (k, lbl, u) => { const x = v(k); return x ? `${lbl} ${String(x).replace('.', ',')}${u || ''}` : null; };
    const gp = [g('GSA_PH', 'pH'), g('GSA_PAO2', 'PaO2', ' mmHg'), g('GSA_PACO2', 'PaCO2', ' mmHg'),
                g('GSA_HCO3', 'HCO3', ' mEq/L'), g('GSA_EB', 'EB'), g('GSA_LACTATO', 'lactato', ' mmol/L'),
                g('GSA_SAO2', 'SaO2', '%')].filter(Boolean).join(', ');
    if (gp) txt.push(`GSA${v('GSA_HORA') ? ' de las ' + v('GSA_HORA') + ' hrs' : ''}: ${gp}.${v('GSA_INTERP') ? ' ' + v('GSA_INTERP') + '.' : ''}`);
  }

  // Decanulación (evento del turno, VA=TQT)
  if (esVerdadero(d.DECAN_OCURRIO)) {
    const dt = v('DECAN_TIPO');
    const dtTxt = dt === 'protocolo' ? ' según protocolo' : dt === 'sin_protocolo' ? ' sin protocolo' : dt === 'accidental' ? ' accidental' : '';
    const dh = v('DECAN_HORA');
    const vfh = parseInt(d._VFON_HORAS) || 0;
    const cumple = vfh >= 12 ? `Cumple ~${vfh} h con válvula de fonación, por lo que se` : 'Se';
    let t2 = `${cumple} realiza decanulación${dtTxt}${dh ? ' a las ' + dh + ' hrs' : ''}`;
    if (esVerdadero(d.DECAN_RECANUL)) t2 += ', sin embargo paciente requiere recanulación';
    else {
      const dq = v('DECAN_QUEDA_DISP'), df = v('DECAN_QUEDA_FLUJO'), ds = v('DECAN_QUEDA_SPO2');
      if (dq) t2 += `, quedando con ${dq}${df ? ' ' + df : ''}${ds ? `, SpO2 ${ds}%` : ''}`;
    }
    const dd = v('DECAN_DET');
    if (dd) t2 += `. ${dd}`;
    txt.push(t2 + '.');
  }

  // Reintubación sin extubación este turno (VA venía no invasiva)
  if (esVerdadero(d.EXT_REINTUB) && !esVerdadero(d.EXT_OCURRIO)) {
    const rh = v('REINTUB_HORA'), rz = v('EXT_REINTUB_RAZ');
    txt.push(`Paciente requirió reintubación${rh ? ' a las ' + rh + ' hrs' : ''}${rz ? ' por ' + rz.toLowerCase() : ''}${_reintubEquipoTxt(d)}.`);
  }
  // Intubación nueva este turno (sin historial de VM)
  if (esVerdadero(d.INTUB_OCURRIO)) {
    const ih = v('INTUB_HORA'), idt = v('INTUB_DET'), isp = v('INTUB_SOP_PREVIO');
    const prevTxt = isp ? `Previo en ${_lcIni(isp)}, p` : 'P';
    txt.push(`${prevTxt}aciente requiere intubación orotraqueal${ih ? ' a las ' + ih + ' hrs' : ''}${idt ? ' en contexto de ' + idt : ''}.`);
    // Cómo QUEDA tras el procedimiento (el estado previo vive en las VENT_*)
    const pva = v('INTUB_VA_POST') || 'TOT', psop = v('INTUB_SOP_POST') || 'VM', pmodo = v('INTUB_MODO_POST');
    const ptn = v('INTUB_TOT_N'), ptc = v('INTUB_TOT_CM');
    if (pva || psop || pmodo) {
      let q = `Queda con ${pva === 'TQT' ? 'TQT' : 'TOT'}${ptn ? ' N° ' + ptn : ''}${ptc ? ' a ' + ptc + ' cm de arcada dental' : ''}`;
      q += psop === 'VM' ? `, conectado a VM${pmodo ? ' en modo ' + pmodo : ''}` : (pmodo ? ', en ' + pmodo : '');
      const pp = [v('INTUB_VT') ? `Vt ${v('INTUB_VT')} ml` : null, v('INTUB_FR') ? `FR ${v('INTUB_FR')} rpm` : null,
                  v('INTUB_PINSP') ? `Pinsp ${v('INTUB_PINSP')} cmH2O` : null,
                  v('INTUB_PS') ? `PS ${v('INTUB_PS')} cmH2O` : null,
                  v('INTUB_PMAX') ? `Pmax ${v('INTUB_PMAX')} cmH2O` : null,
                  v('INTUB_PPL') ? `Ppl ${v('INTUB_PPL')} cmH2O` : null,
                  v('INTUB_PEEP') ? `PEEP ${v('INTUB_PEEP')} cmH2O` : null,
                  v('INTUB_AUTOPEEP') ? `AutoPEEP ${v('INTUB_AUTOPEEP')} cmH2O` : null,
                  v('INTUB_FIO2') ? `FiO2 ${v('INTUB_FIO2')}%` : null,
                  v('INTUB_SPO2') ? `SpO2 ${v('INTUB_SPO2')}%` : null,
                  v('INTUB_PAFI') ? `PaFiO2 ${v('INTUB_PAFI')}` : null].filter(Boolean).join(', ');
      txt.push(q + (pp ? `. ${pp}` : '') + '.');
    }
  }

  // 7. Auscultación (las secreciones van en la línea de KTR, como el preview)
  const mp = v('EX_MP'), ruidos = v('EX_RUIDOS'), ruidosLoc = v('EX_RUIDOS_LOC');
  /* 🪤 8-sep-2026 (Álvaro): los ruidos agregados ADICIONALES
     (EX_RUIDOS_JSON) se guardaban y no se narraban nunca — el texto nombraba
     solo el del select. Se listan todos; «sin ruidos agregados» solo si no
     quedó ninguno. Misma redacción que genTexto() en index.html (paridad). */
  const rsAusc = [{ tipo: ruidos || '', loc: ruidosLoc || '' }];
  try { (JSON.parse(v('EX_RUIDOS_JSON') || '[]') || []).forEach(function (r) { rsAusc.push(r); }); } catch (e) {}
  const rsCon = rsAusc.filter(function (r) { return r.tipo && !/^sin ruidos/i.test(r.tipo); });
  const rsSin = rsAusc.some(function (r) { return /^sin ruidos/i.test(r.tipo || ''); });
  let exStr = '';
  if (mp) {
    const mpTxt = mp === 'Presente Bilateral' ? 'MP(+) bilateral'
                : /^Abolido/i.test(mp) ? 'MP(−) ' + mp.replace(/^Abolido\s*/i, 'abolido ')
                : 'MP(+), ' + mp;
    exStr += `Auscultación: ${mpTxt}`;
  }
  if (rsCon.length) {
    const lst = rsCon.map(function (r) {
      return (r.tipo === 'Otro' && r.loc) ? String(r.loc) : (String(r.tipo) + (r.loc ? ' ' + r.loc : ''));
    });
    exStr += (mp ? ', con ' : 'Auscultación: ') +
      (lst.length > 1 ? lst.slice(0, -1).join(', ') + ' y ' + lst[lst.length - 1] : lst[0]);
  } else if (rsSin) {
    exStr += mp ? ', sin ruidos agregados' : 'Auscultación: sin ruidos agregados';
  }
  if (exStr) txt.push(exStr + '.');

  // 7b. KTR / manejo respiratorio (paridad con el preview del cliente)
  (function () {
    if (esVerdadero(d.RESP_SIN_KTR)) { txt.push('Sin requerimientos de KTR en turno.'); return; }
    const perm = [];
    if (esVerdadero(d.RESP_SET)) perm.push('SET');
    if (esVerdadero(d.RESP_SOF)) perm.push('SOF');
    if (esVerdadero(d.RESP_SNF)) perm.push('SNF');
    if (esVerdadero(d.RESP_SNT)) perm.push('SNT');
    if (esVerdadero(d.RESP_ATOS)) perm.push('asistencia de tos');
    const reol = v('RESP_SECR_REOL'), car = v('RESP_SECR_CAR'), qty = v('RESP_SECR_QTY');
    const qtyTxt = { '+': 'escasa cantidad', '++': 'moderada cantidad', '+++': 'abundante cantidad' }[qty] || '';
    // La reología DESCRITA siempre se narra (ago-2026, reporte de Álvaro):
    // antes la frase entera dependía de la cantidad, y una reología sin
    // cantidad marcada desaparecía del texto. Y el «−» explícito SE NARRA
    // como «sin secreciones» (Diego, ago-2026, mismo criterio de la UMA (−)):
    // evaluar y no encontrar nada es un hallazgo, no una omisión. Solo el
    // no-registro ('') queda en silencio.
    // Y 'auto' (15-ago-2026, rescatado del SmartEvo, redacción de Diego): hay
    // secreciones pero NO se aspiran — el paciente las tose, moviliza y
    // deglute. Solo se ofrece SIN vía aérea artificial (con TOT/TQT se aspira
    // y se ve); sin nada aspirado, no hay reología ni características que
    // narrar.
    const secrParts = [];
    if (qty !== '-' && qty !== 'auto') {
      if (reol) secrParts.push(reol.toLowerCase());
      if (car) secrParts.push(car.toLowerCase());
      if (qtyTxt) secrParts.push('en ' + qtyTxt);
    }
    const secrTxt = secrParts.length ? `, secreciones ${secrParts.join(' ')}`
      : (qty === '-' ? ', sin secreciones' : (qty === 'auto' ? ', tose, moviliza y deglute secreciones' : ''));
    if (v('EX_CULT_RESULTADO')) txt.push('Resultado de cultivo: ' + v('EX_CULT_RESULTADO') + '.');
    let linea = '';
    if (perm.length) linea = `KTR + ${perm.join(' + ')}${secrTxt}`;
    else if (secrParts.length) linea = `Secreciones ${secrParts.join(' ')}`;
    else if (qty === '-') linea = 'Sin secreciones';
    else if (qty === 'auto') linea = 'Tose, moviliza y deglute secreciones';
    if (linea) txt.push(linea + '.');
    if (esVerdadero(d.RESP_INHALO)) txt.push('Se administra inhaloterapia según indicación médica (SOS).');
    // «Posicionamiento:» SALIÓ del generador (ago-2026, Bloque C de Diego):
    // sedente/DCL/texto libre ya no se narran (las columnas siguen guardándose).
    // El prono y el supino se narran SOLOS, como eventos con su hora.
    if (esVerdadero(d.RESP_POS_PRONO) && esVerdadero(d.RESP_PRONO_EVENTO)) {
      txt.push(v('RESP_PRONO_HORA') ? `Se prona a las ${v('RESP_PRONO_HORA')} hrs.` : 'Se prona en este turno.');
    } else if (esVerdadero(d.RESP_POS_PRONO)) {
      txt.push('Paciente continúa en prono.');
    }
    if (esVerdadero(d.RESP_POS_SUPINO) && esVerdadero(d.RESP_SUPINO_EVENTO)) {
      // El ciclo de prono puede durar varios días: al supinar se narra cuánto duró.
      const ph = String(d.PRONO_HORAS === 0 ? '0' : (d.PRONO_HORAS || '')).replace('.', ',');
      const cierre = ph ? `, tras ${ph} h en prono` : '';
      txt.push(v('RESP_SUPINO_HORA') ? `Se supina a las ${v('RESP_SUPINO_HORA')} hrs${cierre}.` : `Se supina en este turno${cierre}.`);
    }
  })();

  // 8. KTM
  const ktmR = esVerdadero(d.KTM_REALIZADA), ktmS = esVerdadero(d.KTM_SUSPENDIDA);
  const nivel = v('KTM_NIVEL_KTR'), tiempo = v('KTM_TIEMPO_MIN');
  const uma = v('KTM_UMA');
  if (ktmR) {
    const ktmCant = Math.min(9, Math.max(1, parseInt(v('KTM_CANT')) || 1));
    const nivTxt = nivel ? ` nivel ${nivel}` : '';
    let ktmStr = ktmCant > 1 ? `Se realizan ${ktmCant} sesiones de KTM${nivTxt}` : `Se realiza KTM${nivTxt}`;
    if (v('KTM_ASISTENCIA')) ktmStr += ` con asistencia ${v('KTM_ASISTENCIA').toLowerCase()}`;
    if (tiempo) ktmStr += ` durante ${tiempo} minutos`;
    if (uma) ktmStr += `. UMA ${uma}`;
    txt.push(ktmStr + '.');
  } else if (ktmS) {
    // Espejo del cliente (genTexto). El ítem del catálogo y la observación son
    // DOS datos: estaban unidos por un `||` y la observación se perdía en
    // cuanto había ítem (22-ago-2026, reportado por Manuel). Antes este motor
    // además redactaba distinto que el cliente («KTM no realizada.
    // Contraindicación absoluta: …»), así que los dos textos del mismo turno no
    // coincidían; ahora dicen lo mismo.
    const item = v('KTM_CONTRA_RAZON'), obsC = String(v('KTM_CONTRA_MANUAL') || '').trim();
    let ktmC = item ? `KTM contraindicada por ${_lcIni(item)}.` : 'KTM contraindicada.';
    if (obsC) ktmC += ` ${(obsC.charAt(0).toUpperCase() + obsC.slice(1)).replace(/\s*\.\s*$/, '')}.`;
    txt.push(ktmC);
  } else if (esVerdadero(d.KTM_NO_REALIZADA)) {
    const nr = v('KTM_NO_RAZON'), nc = String(v('KTM_NO_COMENTARIO') || '').trim();
    // «Otro» es una etiqueta de catálogo, no una razón: «KTM no realizada por
    // otro» no le dice nada a quien lee la ficha desde fuera de la unidad. Desde
    // el 28-ago-2026 esa opción siempre trae su fundamento escrito, así que el
    // texto lo narra a él y se salta la etiqueta. Paridad con `genTexto()`.
    let s2;
    if (nr === 'Otro' && nc) {
      s2 = `KTM no realizada: ${nc}`;
    } else {
      s2 = 'KTM no realizada';
      // Las razones son etiquetas del catálogo; en el texto se narran natural
      if (nr) s2 += ` por ${({ 'Motivo ingreso': 'ingreso reciente', 'Sin equipo o tiempo disponible': 'falta de equipo o tiempo disponible' })[nr] || nr.toLowerCase()}`;
      if (nc) s2 += `. ${nc}`;
    }
    txt.push(s2.replace(/\s*\.\s*$/, '') + '.');
  }
  // IMT / EMS — paridad con el preview del cliente (genTexto)
  if (esVerdadero(d.KTM_IMT)) {
    let imt = 'Se realiza IMT';
    if (v('KTM_IMT_FREQ')) imt += ` ${v('KTM_IMT_FREQ')} series`;
    if (v('KTM_IMT_INT')) imt += ` al ${v('KTM_IMT_INT')}% de PiMáx`;
    if (v('KTM_IMT_T')) imt += ` por ${v('KTM_IMT_T')} min`;
    if (v('KTM_IMT_DES')) imt += `, descanso ${v('KTM_IMT_DES')} seg entre series`;
    txt.push(imt + '.');
  }
  if (esVerdadero(d.KTM_EMS)) {
    let ems = 'Se realiza electroestimulación neuromuscular (EMS)';
    if (v('KTM_EMS_GRUPO')) ems += ` en ${v('KTM_EMS_GRUPO').toLowerCase()}`;
    const emsP = [v('KTM_EMS_FREQ') ? `${v('KTM_EMS_FREQ')} Hz` : '',
                  v('KTM_EMS_INT') ? `${v('KTM_EMS_INT')} mA` : '',
                  v('KTM_EMS_PULSO') ? `ancho de pulso ${v('KTM_EMS_PULSO')} µs` : ''].filter(Boolean);
    if (emsP.length) ems += ` (${emsP.join(', ')})`;
    if (v('KTM_EMS_T')) ems += ` por ${v('KTM_EMS_T')} min`;
    txt.push(ems + '.');
  }
  if (esVerdadero(d.KTM_ALERTA)) {
    txt.push(`KTM suspendida durante la sesión por señal de alerta ${(v('KTM_ALERTA_CAT') || '').toLowerCase()}: ${v('KTM_ALERTA_RAZ') || 'sin especificar'}.`);
  }
  if (esVerdadero(d.EDU_REALIZADA)) txt.push('Se realiza educación a usuario/cuidador/familia.');

  // 9. Procedimientos: NO se imprimen como lista cruda (van narrados en el texto);
  // PROC_JSON/PROC_RESUMEN quedan solo para la BD y la estadística.

  // Evaluaciones funcionales del turno
  (function () {
    const ev = [];
    if (v('EVAL_T_MRC')) ev.push(`MRC-ss ${v('EVAL_T_MRC')}/60`);
    if (v('EVAL_T_DINAMO')) ev.push(`Dinamometría ${v('EVAL_T_DINAMO')} kg`);
    if (v('EVAL_T_FSS')) ev.push(`FSS-ICU ${v('EVAL_T_FSS')}/35`);
    if (v('CPAX_TOTAL')) ev.push(`CPAx ${v('CPAX_TOTAL')}/50`);
    if (v('EVAL_T_PIM')) ev.push(`PIM ${v('EVAL_T_PIM')} cmH₂O`);
    if (v('EVAL_T_PEM')) ev.push(`PEM ${v('EVAL_T_PEM')} cmH₂O`);
    if (v('EVAL_T_FEM')) ev.push(`FEM ${v('EVAL_T_FEM')} L/min`);
    if (v('EVAL_T_GROSOR')) ev.push(`Grosor diafragmático ${v('EVAL_T_GROSOR')} mm`);
    if (v('EVAL_T_HALLAZGOS')) ev.push(`Ecografía: ${v('EVAL_T_HALLAZGOS')}`);
    if (v('EVAL_T_CUAD_D') || v('EVAL_T_CUAD_I')) ev.push(`Grosor cuádriceps D/I ${v('EVAL_T_CUAD_D') || '—'}/${v('EVAL_T_CUAD_I') || '—'} mm`);
    if (v('EVAL_DEGLUCION')) ev.push(`Deglución: ${v('EVAL_DEGLUCION')}`);
    if (v('EVAL_IMS')) ev.push(`IMS ${v('EVAL_IMS')}/10`);
    else if (v('EVAL_NIVEL_MOTOR')) ev.push(`Hito motor ${v('EVAL_NIVEL_MOTOR')}/6`); // legacy
    if (ev.length) txt.push('Evaluaciones funcionales: ' + ev.join('; ') + '.');
  })();

  // UPOT (procuramiento)
  if (esVerdadero(d.UPOT_ACTIVO)) {
    let u = 'Paciente en seguimiento por UPOT, con sospecha de muerte cerebral';
    const ap = v('APNEA_TEST');
    if (ap) u += `. Test de apnea ${ap.toLowerCase()}`;
    if (esVerdadero(d.UPOT_MEDIDAS)) u += '. Se mantienen medidas de protección de órganos';
    txt.push(u + '.');
  }

  // 10. Muestras
  if (esVerdadero(d.MUE_REALIZADAS)) {
    const tiposStr = v('MUE_TIPOS_JSON');
    let mueStr = `Se obtienen muestras microbiológicas`;
    if (tiposStr) { try { const t = JSON.parse(tiposStr); if (t.length) mueStr += ` (${t.join(', ')})`; } catch (e) {} }
    txt.push(mueStr + '.');
  }

  // 11. Planes y firma
  const planes = v('PLAN_PLANES'), nota = v('PLAN_NOTA_TURNO'), firma = v('PLAN_FIRMA_KINE');
  // 📌 Anotaciones del turno (v5.97): hechos sin estadística, narrados antes
  // de la Nota. Espejo EXACTO del cliente (genTexto) — mantener en paridad.
  try {
    (JSON.parse(String(v('ANOTACIONES_JSON') || '[]')) || []).forEach(function (a) {
      const _t = String((a && a.t) || '').trim(); if (!_t) return;
      const _h = String((a && a.h) || '').trim();
      txt.push(_t + (_h ? ` a las ${_h}` : '') + '.');
    });
  } catch (e) { /* JSON malo: la evolución sale sin anotaciones */ }
  // Observaciones ANTES del plan (22-ago-2026, pedido de Manuel): el plan es lo
  // pendiente para el turno siguiente y cierra el texto. Espejo del cliente.
  if (nota)   txt.push(`Nota: ${nota}`);
  if (planes) txt.push(`Plan: ${planes}`);
  // La firma SALIÓ del texto generado (ago-2026, decisión de Diego): al copiar
  // al BUDA estorbaba. La autoría NO se pierde: queda en PLAN_FIRMA_KINE y en
  // la auditoría. _firmaTextoClinico se conserva (la usa la entrega de turno).

  return txt.filter(Boolean).join('\n');
}

/**
 * Inicio propio por fase clínica (ago-2026, pedido de Diego): las fases que
 * son un PROCESO van con «En proceso de …»; second look es una ESPERA y las
 * demás son un estado. Una fase nueva del catálogo cae al genérico «En fase
 * de …» hasta que se le defina inicio.
 */
function _faseIntro(fase) {
  const f = String(fase || '').toLowerCase();
  if (/second look/.test(f)) return 'A la espera de second look.';
  // 26-nov-2026 (Diego): «no es en fase de espera de pabellón, es a la espera de pabellón». Espejo del cliente.
  if (/^espera de /.test(f)) return `A la espera de ${f.replace(/^espera de /, '')}.`;
  if (/reanimaci|weaning|rehabilitaci/.test(f)) return `En proceso de ${f}.`;
  if (/protecci|neuroprotecci|postoperatorio|postparo/.test(f)) return `En ${f}.`;
  return `En fase de ${f}.`;
}

function _parseFases(faseJson) {
  if (!faseJson) return [];
  try { const a = JSON.parse(faseJson); return Array.isArray(a) ? a.filter(Boolean) : []; }
  catch (e) { return []; }
}

/**
 * Firma → «Klgo./Klga. Nombre Apellido» para el texto clínico (jul-2026).
 * Resuelve desde KINESIOLOGOS (NOMBRE + TRATAMIENTO, default Klgo.);
 * si la firma no está en el roster, cae a «Klgo. <firma>».
 */
let _firmaCache = null;
function _firmaTextoClinico(firma) {
  const f = String(firma || '').trim();
  if (!f) return '';
  try {
    if (!_firmaCache) {
      _firmaCache = {};
      repoLeerTodos('KINESIOLOGOS').forEach(k => {
        if (k.FIRMA) _firmaCache[String(k.FIRMA).trim()] =
          (String(k.TRATAMIENTO || '').trim() || 'Klgo.') + ' ' + String(k.NOMBRE || '').trim();
      });
    }
    return _firmaCache[f] || ('Klgo. ' + f);
  } catch (e) { return 'Klgo. ' + f; }
}


/** Las bombas del celular para el texto (9-dic-2026): «Fentanilo 1,2 mcg/kg/h (esc. 2) · Propofol 2 mg/kg/h»
 *  → ['fentanilo 1,2 mcg/kg/h', 'propofol 2 mg/kg/h']. Espejo de _kapBombasTexto (index.html). */
function _textoBombasKaptus(x) {
  return String(x || '').split(' · ').map(function (s) { return s.replace(/\s*\(esc\.\s*\d\)\s*$/, '').trim(); })
    .filter(Boolean).map(function (s) { return s.charAt(0).toLowerCase() + s.slice(1); });
}
/** «a», «a y b», «a, b y c». */
function _textoYLista(xs) { return xs.length <= 1 ? (xs[0] || '') : xs.slice(0, -1).join(', ') + ' y ' + xs[xs.length - 1]; }
