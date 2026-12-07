/**
 * svc_movil_unir.gs — Unir estadías partidas del celular (7-dic-2026).
 *
 * Diego: «alguna función que logre ordenar los controles y fusione en un solo registro histórico los pacientes que
 * perdieron con la migración una continuidad» · «pantalla en el RCE».
 *
 * Con la mudanza al backend único, algunos pacientes quedaron con DOS episodios activos en el celular (el original y
 * un `rce-<pid>`), y los registros se repartieron entre los dos: la PVE en uno, los controles de hoy en otro. El
 * celular cierra solo los repetidos VACÍOS; los que tienen registros en ambos se unen aquí, desde 🔐 COORDINACIÓN.
 *
 * Unir ORIGEN → DESTINO:
 *  · cada control, evento y APK del origen pasa al destino (se reescribe su episodio; nada se borra);
 *  · las versiones del episodio origen salen de MOVIL_EPISODIOS (los celulares nuevos ya no lo ven);
 *  · queda la nota { de, a } en la Propiedad MOVIL_REASIGNADOS: cada celular la recibe al sincronizar y mueve sus
 *    copias locales —incluidas las que aún no subía— al destino, y quita el episodio origen;
 *  · lo que un celular atrasado suba DESPUÉS con el episodio origen se reasigna al llegar (movilReasignar_).
 * Siempre simulacro primero (confirmar:false) y con la sesión de coordinación exigida AQUÍ, no en la pantalla.
 */

var MOVIL_CLAVE_REASIGNADOS = 'MOVIL_REASIGNADOS';

/** { origen: destino } de las uniones hechas. Se sigue la cadena (A→B y luego B→C deja A→C). */
function movilMapaReasignados_() {
  var lista = [];
  try { lista = JSON.parse(PropertiesService.getScriptProperties().getProperty(MOVIL_CLAVE_REASIGNADOS) || '[]'); } catch (e) { lista = []; }
  var mapa = {};
  lista.forEach(function (x) { if (x && x.de && x.a) mapa[String(x.de)] = String(x.a); });
  Object.keys(mapa).forEach(function (k) {
    var a = mapa[k], vistos = {};
    while (mapa[a] && !vistos[a]) { vistos[a] = true; a = mapa[a]; }
    mapa[k] = a;
  });
  return mapa;
}

/** La lista para los celulares (mov_leer): [{ de, a }]. */
function movilListaReasignados_() {
  var m = movilMapaReasignados_();
  return Object.keys(m).map(function (k) { return { de: k, a: m[k] }; });
}

/**
 * Un lote que llega de un celular atrasado: los registros del episodio origen pasan al destino, y las versiones del
 * episodio origen no se vuelven a guardar. Devuelve el lote corregido.
 */
function movilReasignar_(hoja, registros) {
  if (!registros || !registros.length) return registros;
  var mapa = movilMapaReasignados_();
  if (!Object.keys(mapa).length) return registros;
  if (hoja === mov_HOJAS.EPISODIOS) return registros.filter(function (r) { return !(r && mapa[String(r.episodioId || '')]); });
  return registros.map(function (r) {
    var a = r && mapa[String(r.episodioId || '')];
    if (!a) return r;
    var c = JSON.parse(JSON.stringify(r)); c.episodioId = a; return c;
  });
}

/** Episodios del celular (última versión de cada uno), con su JSON. */
function movilEpisodiosConJson_() {
  var hoja = mov_hojaPorNombre(mov_HOJAS.EPISODIOS);
  var ultima = hoja.getLastRow();
  var filas = ultima < 2 ? [] : hoja.getRange(2, 1, ultima - 1, 4).getValues();
  var porId = {};
  for (var i = 0; i < filas.length; i++) {
    var j; try { j = JSON.parse(filas[i][3]); } catch (e) { continue; }
    var id = String(filas[i][1] || j.episodioId || '');
    if (!id) continue;
    var en = String(filas[i][2] || '');
    if (!porId[id] || en >= porId[id].en) porId[id] = { id: id, en: en, j: j };
  }
  return Object.keys(porId).map(function (k) { return porId[k]; });
}

/** Cuántos registros tiene cada episodio en cada hoja, y la hora del último control. */
function movilConteos_() {
  var c = {};
  [['controles', mov_HOJAS.CONTROLES], ['eventos', mov_HOJAS.EVENTOS], ['apk', mov_HOJAS.APK]].forEach(function (p) {
    var hoja = mov_hojaPorNombre(p[1]);
    var ultima = hoja.getLastRow();
    var filas = ultima < 2 ? [] : hoja.getRange(2, 1, ultima - 1, 3).getValues();
    filas.forEach(function (f) {
      var ep = String(f[1] || '');
      if (!ep) return;
      var x = c[ep] || (c[ep] = { controles: 0, eventos: 0, apk: 0, ultimoControl: '' });
      x[p[0]]++;
      if (p[0] === 'controles' && String(f[2] || '') > x.ultimoControl) x.ultimoControl = String(f[2] || '');
    });
  });
  return c;
}

function movilPidDe_(e) {
  var p = String((e.j && e.j.pidRce) || '');
  if (p) return p;
  return e.id.indexOf('rce-') === 0 ? e.id.slice(4) : '';
}

/**
 * COORD_MOVIL_DUPLICADOS: pacientes con más de un episodio ACTIVO en el celular (mismo vínculo con el RCE, o la
 * misma cama). Para cada episodio: cama, ingreso, vía, cuántos registros tiene y su último control.
 */
function coordMovilDuplicados(datos) {
  try {
    var g = coordExigirSesion(datos && datos.token);
    if (!g.ok) return g;
    var activos = movilEpisodiosConJson_().filter(function (e) { return e.j && e.j.activo !== false; });
    var cont = movilConteos_();
    var grupos = {};
    activos.forEach(function (e) {
      var pid = movilPidDe_(e);
      var llave = pid ? 'pid:' + pid : 'cama:' + String(e.j.cama || '');
      (grupos[llave] = grupos[llave] || []).push(e);
    });
    // Un episodio sin vínculo en la cama de un grupo con vínculo, también es del grupo.
    Object.keys(grupos).forEach(function (k) {
      if (k.indexOf('cama:') !== 0) return;
      var cama = k.slice(5);
      var dueno = Object.keys(grupos).filter(function (o) { return o.indexOf('pid:') === 0 && grupos[o].some(function (e) { return String(e.j.cama || '') === cama; }); })[0];
      if (dueno) { grupos[dueno] = grupos[dueno].concat(grupos[k]); delete grupos[k]; }
    });
    var salida = [];
    Object.keys(grupos).forEach(function (k) {
      var eps = grupos[k];
      if (eps.length < 2) return;
      var pid = k.indexOf('pid:') === 0 ? k.slice(4) : '';
      var camaTxt = String(eps[0].j.cama || '');
      var n = parseInt(camaTxt.replace(/\D/g, ''), 10);
      var nombre = '';
      try {
        var ce = isFinite(n) ? repoBuscarPorId('CAMAS_ESTADO', 'ID_CAMA', String(n)) : null;
        if (ce && (!pid || String(ce.PATIENT_ID || '') === pid)) nombre = String(ce.NOMBRE || '');
      } catch (e) { nombre = ''; }
      salida.push({
        pid: pid, cama: camaTxt, nombre: nombre,
        episodios: eps.map(function (e) {
          var x = cont[e.id] || { controles: 0, eventos: 0, apk: 0, ultimoControl: '' };
          return { id: e.id, cama: String(e.j.cama || ''), ingreso: String(e.j.ingresadoEn || ''), via: String(e.j.viaAereaActual || ''),
            vinculado: !!movilPidDe_(e), controles: x.controles, eventos: x.eventos, apk: x.apk, ultimoControl: x.ultimoControl };
        }).sort(function (a, b) { return (b.controles + b.eventos + b.apk) - (a.controles + a.eventos + a.apk) || String(a.ingreso).localeCompare(String(b.ingreso)); })
      });
    });
    salida.sort(function (a, b) { return String(a.cama).localeCompare(String(b.cama), 'es', { numeric: true }); });
    return ok({ grupos: salida });
  } catch (e) { return err('coordMovilDuplicados: ' + e.message, ERR.INTERNO, e); }
}

/**
 * La ficha de la estadía que queda (d) con lo más nuevo de la que se va (o): la vía aérea de la que la cambió último;
 * cama, equipos, metas, fase y monitoreo de la versión más reciente; el ingreso más antiguo; el vínculo de cualquiera.
 */
function movilFusionarEpisodio_(d, o) {
  var f = JSON.parse(JSON.stringify(d.j || {}));
  var oj = o.j || {};
  var viaO = String(oj.viaDesde || oj.ingresadoEn || ''), viaD = String(f.viaDesde || f.ingresadoEn || '');
  if (viaO > viaD) ['viaAereaActual', 'calibreVia', 'fijacionCm', 'viaDesde', 'tipoCanula', 'diasViaPrevios', 'diasVM'].forEach(function (k) { if (k in oj) f[k] = oj[k]; else delete f[k]; });
  if (String(o.en || '') > String(d.en || '')) ['cama', 'equipos', 'metas', 'faseClinica', 'monitoreo', 'pendienteEntrega'].forEach(function (k) { if (k in oj) f[k] = oj[k]; });
  if (oj.ingresadoEn && (!f.ingresadoEn || String(oj.ingresadoEn) < String(f.ingresadoEn))) f.ingresadoEn = oj.ingresadoEn;
  if (!f.pidRce && movilPidDe_(o)) f.pidRce = movilPidDe_(o);
  f.activo = true;
  delete f.egreso;
  return f;
}

/**
 * COORD_MOVIL_UNIR { token, origen, destino, confirmar }: pasa todo lo del episodio ORIGEN al DESTINO. Sin
 * `confirmar` es un simulacro: dice cuánto se movería y no escribe nada. Solo une episodios del mismo paciente
 * (mismo vínculo con el RCE) o de la misma cama.
 */
function coordMovilUnir(datos) {
  try {
    var g = coordExigirSesion(datos && datos.token);
    if (!g.ok) return g;
    var origen = String((datos && datos.origen) || ''), destino = String((datos && datos.destino) || '');
    if (!origen || !destino || origen === destino) return err('Elige dos estadías distintas.', ERR.VALIDACION);
    var eps = movilEpisodiosConJson_();
    var o = eps.filter(function (e) { return e.id === origen; })[0], d = eps.filter(function (e) { return e.id === destino; })[0];
    if (!o || !d) return err('Una de las dos estadías ya no está en el celular (¿ya se unió?).', ERR.NO_ENCONTRADO);
    var po = movilPidDe_(o), pd = movilPidDe_(d);
    var mismo = (po && pd && po === pd) || ((!po || !pd) && String(o.j.cama || '') === String(d.j.cama || ''));
    if (!mismo) return err('Esas dos estadías no son del mismo paciente (distinto vínculo con el RCE y distinta cama). No se unen.', ERR.VALIDACION);
    var confirmar = datos && datos.confirmar === true;
    var resumen = { origen: origen, destino: destino, controles: 0, eventos: 0, apk: 0, versionesOrigen: 0, escrito: false };
    var trabajo = function () {
      [['controles', mov_HOJAS.CONTROLES], ['eventos', mov_HOJAS.EVENTOS], ['apk', mov_HOJAS.APK]].forEach(function (p) {
        var hoja = mov_hojaPorNombre(p[1]);
        var ultima = hoja.getLastRow();
        if (ultima < 2) return;
        var rango = hoja.getRange(2, 1, ultima - 1, 4);
        var filas = rango.getValues();
        var cambio = false;
        for (var i = 0; i < filas.length; i++) {
          if (String(filas[i][1]) !== origen) continue;
          resumen[p[0]]++;
          if (!confirmar) continue;
          filas[i][1] = destino;
          try { var j = JSON.parse(filas[i][3]); j.episodioId = destino; filas[i][3] = JSON.stringify(j); } catch (e) { /* celda rota: se deja el texto, la columna ya cambió */ }
          cambio = true;
        }
        if (cambio) rango.setValues(filas);
      });
      var hojaEp = mov_hojaPorNombre(mov_HOJAS.EPISODIOS);
      var ue = hojaEp.getLastRow();
      var filasEp = ue < 2 ? [] : hojaEp.getRange(2, 1, ue - 1, 2).getValues();
      var aBorrar = [];
      for (var k = 0; k < filasEp.length; k++) if (String(filasEp[k][1]) === origen) aBorrar.push(k + 2);
      resumen.versionesOrigen = aBorrar.length;
      if (!confirmar) return;
      mov_borrarFilas_(hojaEp, aBorrar);
      // La que queda toma el estado clínico MÁS RECIENTE de las dos: si la extubación quedó en la otra, la paciente
      // no puede seguir figurando intubada. Va como versión nueva, así cada celular la baja sola.
      var fusion = movilFusionarEpisodio_(d, o);
      var ahoraIso = new Date().toISOString();
      fusion.episodioId = destino; fusion.registradoEn = ahoraIso;
      hojaEp.getRange(hojaEp.getLastRow() + 1, 1, 1, 4).setValues([[destino + '#u' + Date.now(), destino, ahoraIso, JSON.stringify(fusion)]]);
      var props = PropertiesService.getScriptProperties();
      var lista = [];
      try { lista = JSON.parse(props.getProperty(MOVIL_CLAVE_REASIGNADOS) || '[]'); } catch (e) { lista = []; }
      lista.push({ de: origen, a: destino, en: new Date().toISOString(), firma: g.firma });
      props.setProperty(MOVIL_CLAVE_REASIGNADOS, JSON.stringify(lista.slice(-400)));
      resumen.escrito = true;
    };
    if (confirmar) {
      var lock = LockService.getScriptLock();
      if (!lock.tryLock(30000)) return err('El servidor del celular está ocupado: reintenta en un minuto.', ERR.INTERNO);
      try { trabajo(); } finally { lock.releaseLock(); }
      mov_registrarAuditoria('', 'union_estadias', JSON.stringify(resumen));
      auditar({ email: 'coordinacion', firma: g.firma, accion: 'COORD_MOVIL_UNIR', entidad: 'MOVIL', idEntidad: destino, patientId: pd || po || '',
        resumen: g.firma + ' unió la estadía ' + origen + ' en ' + destino + ' (' + resumen.controles + ' controles, ' + resumen.eventos + ' eventos, ' + resumen.apk + ' APK)' });
    } else {
      trabajo();
    }
    return ok(resumen);
  } catch (e) { return err('coordMovilUnir: ' + e.message, ERR.INTERNO, e); }
}
