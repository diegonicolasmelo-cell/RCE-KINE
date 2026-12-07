/**
 * Traslado por lotes desde la planilla histórica de Kaptus al libro de RCE.
 * Se ejecuta EN EL EDITOR del RCE, inicialmente en una copia de prueba.
 * Nunca reenvía controles antiguos a la cama actual: preserva el dato nativo.
 * No imprime contenido clínico ni llaves en el registro.
 */
var KAPTUS_MIGRACION_HOJAS = {
  episodios: ['id', 'episodioId', 'registradoEn', 'json'],
  controles: ['id', 'episodioId', 'registradoEn', 'json'],
  eventos: ['id', 'episodioId', 'registradoEn', 'json'],
  apk: ['id', 'episodioId', 'registradoEn', 'json'],
  referencia: ['id', 'episodioId', 'registradoEn', 'dato'],
  usuarios: ['correo', 'sal', 'hashPin', 'nombre', 'turno', 'rol', 'museo', 'tester']
};

/** Ejecutar en la COPIA DE PRUEBA. La llave se muestra una sola vez al propietario. */
function kaptusPrepararBackendPrueba() {
  KaptusNativo.inicializarLibro();
  var token = KaptusNativo.crearLlaveMovil();
  Logger.log('Llave de la PWA móvil (guárdala fuera del repositorio): ' + token);
  return { hojas: Object.keys(KaptusNativo.hojas).length, llaveCreada: true };
}

/**
 * Propiedades del script anterior, suministradas por su propietario desde el
 * editor. Nunca registrar ni devolver secretos. Se hace antes de migrar usuarios.
 * `borrados` es el JSON literal de EPISODIOS_BORRADOS (o [] si no existe).
 */
function kaptusConfigurarContinuidad(pepper, epoca, borrados, confirmar) {
  if (typeof pepper !== 'string' || !pepper.trim()) throw new Error('Falta PIN_PEPPER del script anterior.');
  var ids;
  try { ids = JSON.parse(String(borrados || '[]')); } catch (e) { throw new Error('EPISODIOS_BORRADOS no es JSON válido.'); }
  if (!Array.isArray(ids) || ids.length > 500 || ids.some(function (x) { return typeof x !== 'string'; }))
    throw new Error('EPISODIOS_BORRADOS debe ser una lista de IDs.');
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(KaptusNativo.hojas.USUARIOS);
  if (hoja && hoja.getLastRow() > 1) throw new Error('Configura la continuidad antes de migrar usuarios.');
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('KN_CONTINUIDAD_CONFIGURADA')) throw new Error('La continuidad ya se configuró.');
  if (confirmar !== true) return { listo: true, borrados: ids.length, escrito: false };
  p.setProperty('KN_PIN_PEPPER', pepper);
  if (epoca) p.setProperty('KN_DATOS_EPOCA', String(epoca));
  p.setProperty('KN_EPISODIOS_BORRADOS', JSON.stringify(ids));
  p.setProperty('KN_CONTINUIDAD_CONFIGURADA', 'TRUE');
  return { listo: true, borrados: ids.length, escrito: true };
}

/** Sólo conteos; sirve para localizar la planilla de origen sin leer historiales. */
function kaptusMigracionResumen(origenId) {
  var ctx = _kaptusMigracionLibros(origenId);
  var out = { origen: ctx.origen.getName(), destino: ctx.destino.getName(), hojas: {} };
  Object.keys(KAPTUS_MIGRACION_HOJAS).forEach(function (nombre) {
    var a = ctx.origen.getSheetByName(nombre);
    var b = ctx.destino.getSheetByName(KaptusNativo.hojas[nombre.toUpperCase()]);
    out.hojas[nombre] = { origen: a ? Math.max(0, a.getLastRow() - 1) : null,
      destino: b ? Math.max(0, b.getLastRow() - 1) : null };
  });
  var p = ctx.origen.getSheetByName('pendientes_rce');
  out.pendientesOrigen = p ? Math.max(0, p.getLastRow() - 1) : null;
  return out;
}

function _kaptusMigracionLibros(origenId) {
  var id = String(origenId || '').trim();
  if (!/^[A-Za-z0-9_-]{25,}$/.test(id)) throw new Error('Indica el ID de la planilla de origen.');
  var destino = SpreadsheetApp.getActiveSpreadsheet();
  if (destino.getId() === id) throw new Error('La planilla de origen no puede ser la de destino.');
  return { origen: SpreadsheetApp.openById(id), destino: destino };
}

/**
 * Primero confirmar=false. Después, en una COPIA DE PRUEBA, confirmar=true.
 * Cada llamada mueve como máximo 200 filas, desde la fila indicada (2 al inicio).
 * Repetir la misma llamada es seguro; nunca reescribe un ID existente.
 * Los PIN se conservan sólo si la propiedad PIN_PEPPER original ya fue copiada
 * de forma privada mediante kaptusConfigurarContinuidad.
 */
function kaptusMigrarLote(origenId, nombre, desdeFila, limite, confirmar) {
  if (!Object.prototype.hasOwnProperty.call(KAPTUS_MIGRACION_HOJAS, nombre)) throw new Error('Hoja no permitida.');
  var ctx = _kaptusMigracionLibros(origenId);
  var source = ctx.origen.getSheetByName(nombre);
  var target = ctx.destino.getSheetByName(KaptusNativo.hojas[nombre.toUpperCase()]);
  if (!source || !target) throw new Error('Falta una hoja: ejecuta KaptusNativo.inicializarLibro() en el destino.');
  if (nombre === 'usuarios' && PropertiesService.getScriptProperties().getProperty('KN_CONTINUIDAD_CONFIGURADA') !== 'TRUE')
    throw new Error('Antes de migrar usuarios configura la continuidad del PIN y los borrados.');
  var expected = KAPTUS_MIGRACION_HOJAS[nombre];
  var head = source.getRange(1, 1, 1, expected.length).getValues()[0].map(String);
  var destHead = target.getRange(1, 1, 1, expected.length).getValues()[0].map(String);
  // La planilla KAPTUS csv existente tiene vacía la celda G1 de usuarios,
  // aunque G contiene el valor opcional museo. El destino lleva el encabezado.
  if (nombre === 'usuarios' && head[6] === '') head[6] = 'museo';
  if (head.join('|') !== expected.join('|') || destHead.join('|') !== expected.join('|')) throw new Error('Encabezados incompatibles en ' + nombre + '.');
  var fila = Math.max(2, Math.floor(Number(desdeFila) || 2));
  var n = Math.min(200, Math.max(1, Math.floor(Number(limite) || 100)));
  var hasta = Math.min(source.getLastRow(), fila + n - 1);
  var informe = { hoja: nombre, desde: fila, hasta: hasta, siguiente: hasta + 1,
    totalOrigen: Math.max(0, source.getLastRow() - 1), nuevos: 0, existentes: 0, conflictos: 0, invalidos: 0, escrito: false };
  if (hasta < fila) return informe;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Destino ocupado: reintenta.');
  try {
    var actuales = {};
    if (target.getLastRow() > 1) {
      var previos = target.getRange(2, 1, target.getLastRow() - 1, expected.length).getValues();
      previos.forEach(function (r) { actuales[String(r[0])] = r.map(String).join('\u001f'); });
    }
    var lote = source.getRange(fila, 1, hasta - fila + 1, expected.length).getValues();
    var nuevos = [];
    lote.forEach(function (raw) {
      var id = String(raw[0] || '').trim();
      if (!id) { informe.invalidos++; return; }
      var row = raw.map(String);
      if (nombre !== 'usuarios') {
        try {
          var payload = JSON.parse(row[3]);
          if (!payload || String(payload.episodioId || '') !== row[1]) throw new Error('episodioId');
        } catch (e) { informe.invalidos++; return; }
      }
      var firma = row.join('\u001f');
      if (Object.prototype.hasOwnProperty.call(actuales, id)) {
        if (actuales[id] === firma) informe.existentes++; else informe.conflictos++;
        return;
      }
      actuales[id] = firma;
      nuevos.push(row);
    });
    informe.nuevos = nuevos.length;
    if (confirmar === true && (informe.conflictos || informe.invalidos)) {
      throw new Error('Lote no escrito: hay ' + informe.conflictos + ' conflictos y ' + informe.invalidos + ' filas inválidas.');
    }
    if (confirmar === true && nuevos.length) {
      target.getRange(target.getLastRow() + 1, 1, nuevos.length, expected.length).setValues(nuevos);
      SpreadsheetApp.flush();
      informe.escrito = true;
    }
    // No continuar automáticamente si hubo conflictos o filas ilegibles.
    return informe;
  } finally { lock.releaseLock(); }
}

/** Conciliación final de los seis conjuntos, sin mostrar contenido clínico. */
function kaptusMigracionVerificar(origenId) {
  var ctx = _kaptusMigracionLibros(origenId);
  var salida = { completo: true, hojas: {} };
  Object.keys(KAPTUS_MIGRACION_HOJAS).forEach(function (nombre) {
    var a = ctx.origen.getSheetByName(nombre);
    var b = ctx.destino.getSheetByName(KaptusNativo.hojas[nombre.toUpperCase()]);
    var cols = KAPTUS_MIGRACION_HOJAS[nombre].length;
    if (!a || !b) { salida.hojas[nombre] = { faltaHoja: true }; salida.completo = false; return; }
    var src = a.getLastRow() > 1 ? a.getRange(2, 1, a.getLastRow() - 1, cols).getValues() : [];
    var dst = b.getLastRow() > 1 ? b.getRange(2, 1, b.getLastRow() - 1, cols).getValues() : [];
    var mapa = {}, origenIds = {}, repetidos = 0, conflictosDestino = 0, repetidosOrigen = 0,
      conflictosOrigen = 0, faltantes = 0, distintos = 0;
    dst.forEach(function (row) {
      var id = String(row[0]);
      var firma = row.map(String).join('\u001f');
      if (Object.prototype.hasOwnProperty.call(mapa, id)) {
        if (mapa[id] === firma) repetidos++;
        else conflictosDestino++;
      }
      mapa[id] = firma;
    });
    src.forEach(function (row) {
      var id = String(row[0]);
      var firma = row.map(String).join('\u001f');
      if (Object.prototype.hasOwnProperty.call(origenIds, id)) {
        if (origenIds[id] === firma) repetidosOrigen++;
        else conflictosOrigen++;
      }
      origenIds[id] = firma;
      if (!Object.prototype.hasOwnProperty.call(mapa, id)) faltantes++;
      else if (mapa[id] !== firma) distintos++;
    });
    salida.hojas[nombre] = { origen: src.length, destino: dst.length,
      duplicadosIdenticosOrigen: repetidosOrigen, conflictosOrigen: conflictosOrigen,
      faltantes: faltantes, distintos: distintos,
      duplicadosIdenticosDestino: repetidos, conflictosDestino: conflictosDestino };
    if (faltantes || distintos || conflictosDestino || conflictosOrigen) salida.completo = false;
  });
  return salida;
}

/** Cola anterior: sólo coteja IDs y PATIENT_ID, no la reenvía ni la borra. */
function kaptusConciliarPendientes(origenId) {
  var ctx = _kaptusMigracionLibros(origenId);
  var hoja = ctx.origen.getSheetByName('pendientes_rce');
  if (!hoja) throw new Error('No existe pendientes_rce en Kaptus anterior.');
  var ids = { CONTROL: {}, EVENTO: {} };
  [['CONTROL', 'KAPTUS_CONTROLES', 'ID_CONTROL'], ['EVENTO', 'KAPTUS_EVENTOS', 'ID_EVENTO']].forEach(function (p) {
    repoLeerTodos(p[1]).forEach(function (r) { if (r[p[2]]) ids[p[0]][String(r[p[2]])] = String(r.PATIENT_ID || ''); });
  });
  var out = { total:0, yaRecibidos:0, faltantes:0, contradictorios:0, invalidos:0 };
  if (hoja.getLastRow() < 2) return out;
  hoja.getRange(2, 1, hoja.getLastRow() - 1, 3).getValues().forEach(function (r) {
    out.total++;
    try {
      var item = JSON.parse(String(r[2] || ''));
      if (!item || !ids[item.tipo] || String(r[0]) !== String(item.id)) { out.invalidos++; return; }
      var pid = ids[item.tipo][String(item.id)];
      if (pid === undefined) out.faltantes++;
      else if (item.pid && String(item.pid) !== pid) out.contradictorios++;
      else out.yaRecibidos++;
    } catch (e) { out.invalidos++; }
  });
  return out;
}
