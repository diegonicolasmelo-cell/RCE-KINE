"""Envuelve el backend de Kaptus para alojarlo en el Apps Script de RCE-KINE.

Uso local (no lee pacientes):
    python build/generar_kaptus_nativo.py ../RCE-ALMA/backend/apps-script/Codigo.gs

La copia queda aislada en una clausura: no redefine doGet, doPost, HOJAS ni
funciones globales de RCE. Todas sus hojas y propiedades llevan prefijo KN_.
"""

from pathlib import Path
import argparse
import re


HOJAS = {
    'episodios': 'KN_EPISODIOS',
    'controles': 'KN_CONTROLES',
    'eventos': 'KN_EVENTOS',
    'apk': 'KN_APK',
    'usuarios': 'KN_USUARIOS',
    'referencia': 'KN_REFERENCIA',
    'auditoria': 'KN_AUDITORIA',
    'pendientes_rce': 'KN_PENDIENTES_RCE',
}


def generar(src: str) -> str:
    for antes, despues in HOJAS.items():
        src = src.replace(f'{antes.upper()}: "{antes}"', f'{antes.upper()}: "{despues}"')
    if any(f'{antes.upper()}: "{despues}"' not in src for antes, despues in HOJAS.items()):
        raise ValueError('Cambió el catálogo HOJAS de Kaptus: revisar antes de generar.')
    src, n = re.subn(r'PropertiesService\.getScriptProperties\(\)', 'propiedadesKaptus_()', src)
    if n < 10:
        raise ValueError('Cambió el acceso a propiedades de Kaptus: revisar antes de generar.')
    src, n = re.subn(r'UrlFetchApp\.fetch\(enlace\.url,', 'peticionRceLocal_(enlace,', src)
    if n < 8:
        raise ValueError('Cambió el transporte al RCE: revisar antes de generar.')
    enlace = '''function enlaceRce_() {
  var token = PropertiesService.getScriptProperties().getProperty('KAPTUS_SERVIDOR_TOKEN');
  return token ? { url: 'LOCAL', token: token } : null;
}'''
    src, n = re.subn(r'function enlaceRce_\(\) \{[\s\S]*?\n\}', enlace, src, count=1)
    if n != 1:
        raise ValueError('No se encontró enlaceRce_ en el backend original.')
    pre = '''/**
 * Backend nativo de Kaptus, aislado dentro de RCE-KINE.
 * Se genera desde RCE-ALMA/backend/apps-script/Codigo.gs; no editar a mano.
 * Hojas y propiedades KN_ separan los datos de las tablas y llaves del RCE.
 */
var KaptusNativo = (function () {
  function propiedadesKaptus_() {
    var p = PropertiesService.getScriptProperties();
    return {
      getProperty: function (k) { return p.getProperty('KN_' + k); },
      setProperty: function (k, v) { return p.setProperty('KN_' + k, v); },
      deleteProperty: function (k) { return p.deleteProperty('KN_' + k); }
    };
  }
  // Las acciones de inventario, historias y sincronización llaman a RCE en
  // este MISMO proyecto. No hacen una petición HTTP al propio /exec.
  function peticionRceLocal_(enlace, opciones) {
    var cuerpo = JSON.parse(opciones.payload || '{}');
    var respuesta = pulseAtender(cuerpo);
    return { getResponseCode: function () { return 200; },
      getContentText: function () { return JSON.stringify(respuesta); } };
  }
'''
    post = '''
  return {
    procesarPost: procesarPost,
    procesarGet: procesarGet,
    inicializarLibro: inicializarLibro,
    limpiarPaciente: function (episodioId, confirmar) { return limpiarPaciente_(episodioId, confirmar === true); },
    limpiarTodoSimulacro: limpiarTodoSIMULACRO,
    crearLlaveMovil: function () {
      var p = propiedadesKaptus_();
      if (p.getProperty('APP_TOKEN_HASH') || p.getProperty('APP_TOKEN')) throw new Error('Kaptus ya tiene una llave. No se rotó.');
      var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
      p.setProperty('APP_TOKEN_HASH', sha256Hex(token));
      return token;
    },
    hojas: HOJAS,
    columnasUsuarios: COLUMNAS_USUARIOS
  };
})();
'''
    # El empaquetador detecta funciones globales por ^function. Marcar con
    # sangría el código interno deja claro que doGet/doPost son locales.
    src_aislado = '\n'.join('  ' + linea for linea in src.splitlines()) + '\n'
    return pre + src_aislado + post


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('codigo', type=Path)
    args = ap.parse_args()
    destino = Path(__file__).resolve().parent.parent / 'v2/svc_kaptus_nativo.gs'
    destino.write_text(generar(args.codigo.read_text(encoding='utf-8')), encoding='utf-8')
    print(f'Generado {destino} ({destino.stat().st_size} bytes)')


if __name__ == '__main__':
    main()
