/**
 * svc_gsa.gs — Los gases y el laboratorio del paciente (hoja GSA_IMPORTADAS).
 *
 * 10-dic-2026 (Diego: «ya tenemos otra forma de pegarlos y agregarlos a cada paciente… no lo usamos, sácalo junto
 * con lo de las 06:30»): se RETIRÓ la importación desde los PDF de Drive (tanda 2b, sep-2026), su bandeja «sin
 * emparejar», el diagnóstico y el disparador de las 06:30. El botón ya había salido de la pantalla en la v7.15.
 * Queda lo que se usa: pegar el laboratorio desde la tarjeta de la cama (GSA_PEGAR) y leerlo para la hoja diaria,
 * la hoja impresa y el historial. Las filas que ya se importaron siguen en la hoja y se siguen leyendo igual.
 *
 * 🪤 El turno se calcula en el SERVIDOR con turnoLogicoServidor (infra_fechas.gs), que lee TURNO_DIA_INICIO /
 * TURNO_NOCHE_INICIO de CONFIG igual que el cliente: un gas de las 04:00 cae en la NOCHE del día anterior.
 * 🔒 Se guarda por PATIENT_ID; ni RUT ni nombre.
 */

/** Qué se lee de cada informe: [columna, expresión que ubica la línea]. */
const _GSA_CAMPOS = [
  ['PH', /^\s*pH\s/],                          // sensible a mayúsculas: «PH Y GASES» es el título
  ['PACO2', /Presi[oó]n\s+CO2/i], ['PAO2', /Presi[oó]n\s+O2/i],
  ['EB', /Exceso de Base/i], ['HCO3', /Bicarbonato/i],
  ['FIO2', /^\s*FIO2\b/i], ['PAFI', /PO2\s*\/\s*FIO2/i],
  ['SATO2', /Saturaci[oó]n de O2/i], ['LACTATO', /^\s*Lactato\b/i],
  ['HB', /^\s*Hemoglobina\b/i], ['HTO', /^\s*Hematocrito\b/i],
  ['PLAQUETAS', /Rcto\.?\s*Plaquetas/i], ['INR', /^\s*INR\b/],
  ['K', /^\s*K\+/], ['NA', /^\s*Na\+/], ['GLICEMIA', /^\s*Glucosa\b/i],
  ['PCR', /Prote[ií]na C Reactiva/i],
];

/** Gases importados de una FECHA de reloj, por PATIENT_ID (para la hoja impresa). */
function gsaDelDia(fecha, pids) {
  try {
    const f = String(fecha || hoyISO()).slice(0, 10);
    const quiero = {};
    (pids || []).forEach(function (p) { if (p) quiero[String(p)] = true; });
    const out = {};
    repoLeerFiltrado('GSA_IMPORTADAS', 'FECHA', function (k) { return String(k).slice(0, 10) === f; }).forEach(function (g) {
      const pid = String(g.PATIENT_ID || '');
      if (!pid || String(g.ESTADO) !== 'ok') return;
      if (Object.keys(quiero).length && !quiero[pid]) return;
      (out[pid] = out[pid] || []).push(g);
    });
    Object.keys(out).forEach(function (pid) { out[pid].sort(function (a, b) { return String(a.HORA).localeCompare(String(b.HORA)); }); });
    return ok(out);
  } catch (e) { return err('gsaDelDia: ' + e.message, ERR.INTERNO, e); }
}

/** Gases importados de un episodio (viajan con el historial → hoja diaria). */
function gsaDeEpisodio(patientId) {
  const pid = String(patientId || '');
  if (!pid) return [];
  try {
    return repoLeerTodos('GSA_IMPORTADAS', 'PATIENT_ID', pid)
      .filter(function (g) { return String(g.ESTADO) === 'ok'; })
      .sort(function (a, b) { return (String(a.FECHA) + a.HORA).localeCompare(String(b.FECHA) + b.HORA); });
  } catch (e) { return []; }
}

/**
 * 🧪 Informe del laboratorio pegado desde la TARJETA de la cama (1-dic-2026, Diego: «pegar la GSA en la misma tarjeta
 * con un ícono de laboratorio; agrega PCR, lactato y leucocitos»). El texto se lee en el navegador y aquí llegan
 * solo los números: va a GSA_IMPORTADAS como un gas emparejado, así sale en la hoja diaria igual que los del PDF.
 */
function gsaPegarCama(datos, ctx) {
  return conLock(function () {
    try {
      const d = datos || {};
      const idCama = String(d.idCama || '');
      const cama = repoLeerTodos('CAMAS_ESTADO', 'ID_CAMA', idCama)[0];
      if (!cama || !esVerdadero(cama.OCUPADA) || !cama.PATIENT_ID) return err('La cama ' + (idCama || '—') + ' no tiene un paciente hospitalizado.', ERR.VALIDACION);
      const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(d.fecha || '')) ? String(d.fecha) : hoyISO();
      const hora = /^\d{2}:\d{2}$/.test(String(d.hora || '')) ? String(d.hora) : _horaAhora();
      const v = d.valores || {};
      const CL = ['PH', 'PACO2', 'PAO2', 'HCO3', 'EB', 'SATO2', 'FIO2', 'PAFI', 'LACTATO', 'HB', 'HTO', 'PLAQUETAS', 'INR', 'K', 'NA', 'GLICEMIA', 'PCR', 'LEUCOCITOS'];
      const fila = {};
      let n = 0;
      CL.forEach(function (k) { const x = Number(v[k]); if (v[k] !== '' && v[k] !== null && v[k] !== undefined && isFinite(x)) { fila[k] = x; n++; } });
      if (!n) return err('No llegó ningún valor del informe.', ERR.VALIDACION);
      // 6-dic-2026 (Diego: «el gas se guardaba dos veces»): el MISMO informe (mismo paciente, fecha, hora y valores)
      // pegado de nuevo no crea otra fila; se responde con la que ya estaba.
      const ya = repoLeerTodos('GSA_IMPORTADAS', 'PATIENT_ID', String(cama.PATIENT_ID)).find(function (g) {
        return String(g.FECHA).slice(0, 10) === fecha && String(g.HORA).slice(0, 5) === hora && String(g.ESTADO) === 'ok' &&
          Object.keys(fila).every(function (k) { return Number(g[k]) === fila[k]; });
      });
      if (ya) return ok({ entidad: 'GSA_IMPORTADAS', accion: 'laboratorio ya guardado cama ' + idCama, id: String(ya.ID_GSA), n: n, repetido: true });
      const tl = turnoLogicoServidor(fecha, hora);
      const quien = (ctx && ctx.firma) ? ctx.firma : 'la unidad';
      const id = 'pegado-' + Utilities.getUuid();
      repoInsertar('GSA_IMPORTADAS', Object.assign({ ID_GSA: id, PATIENT_ID: String(cama.PATIENT_ID), ID_CAMA: idCama, FECHA: fecha, HORA: hora,
        TURNO_KEY: tl.turnoKey, ARCHIVO: 'pegado en el RCE', ARCHIVO_ID: '', PETICION: '', TS_IMPORT: ahoraTS(), ESTADO: 'ok',
        DETALLE: 'pegado desde la tarjeta por ' + quien }, fila));
      return ok({ entidad: 'GSA_IMPORTADAS', accion: 'laboratorio pegado cama ' + idCama, id: id, n: n, turnoKey: tl.turnoKey });
    } catch (e) { return err('gsaPegarCama: ' + e.message, ERR.INTERNO, e); }
  });
}

/**
 * Lo que queda del disparador de las 06:30 (retirado el 10-dic-2026): si en el proyecto sigue instalado, la próxima
 * vez que despierte se BORRA SOLO y no hace nada. Así no hay que acordarse de quitarlo a mano ni llegan correos de
 * «función no encontrada».
 */
function gsaImportarDesdeTrigger() {
  try {
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === 'gsaImportarDesdeTrigger') ScriptApp.deleteTrigger(t);
    });
  } catch (e) { /* sin permiso para ver disparadores: no importa, no hace nada igual */ }
  return { ok: false, error: 'RETIRADO' };
}
