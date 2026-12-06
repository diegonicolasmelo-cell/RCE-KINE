"""
movil_desde_kaptus.py — Traslado TAL CUAL del servidor de Kaptus al proyecto del RCE (5-dic-2026, Diego:
«migrar el backend de Kaptus a un solo backend, el del RCE»). Toma backend/apps-script/Codigo.gs del repo
RCE-ALMA y genera v2/svc_movil.gs:
  · toda función y variable de primer nivel lleva el prefijo `mov_` (en Apps Script el espacio de nombres es
    único: «login», «leer», «HOJAS» chocarían con el RCE);
  · las hojas pasan a llamarse MOVIL_* dentro de la planilla del RCE;
  · las Propiedades del script llevan el prefijo MOVIL_ (no se pisan con las del RCE);
  · las llamadas al RCE por internet (UrlFetchApp) pasan a ser llamadas internas a pulseAtender.
Uso: python3 build/movil_desde_kaptus.py <ruta a Codigo.gs> [salida]
"""
import re, sys

# 6-dic-2026: RETIRADO. v2/svc_movil.gs es la fuente y se edita directo; regenerar pisaría esos cambios.
if '--forzar-regenerar' not in sys.argv:
    sys.exit('RETIRADO (6-dic-2026): v2/svc_movil.gs se edita directo. Ver CLAUDE.md, «Un solo backend».')
sys.argv = [a for a in sys.argv if a != '--forzar-regenerar']

src = open(sys.argv[1], encoding='utf-8').read()
out_path = sys.argv[2] if len(sys.argv) > 2 else 'v2/svc_movil.gs'

# --- lexer mínimo: separa código de strings, comentarios y regex -------------------------
def tokens(s):
    i, n, out, prev = 0, len(s), [], ''
    while i < n:
        c = s[i]
        if s.startswith('//', i):
            j = s.find('\n', i); j = n if j < 0 else j
            out.append(('com', s[i:j])); i = j; continue
        if s.startswith('/*', i):
            j = s.find('*/', i + 2) + 2
            out.append(('com', s[i:j])); i = j; continue
        if c in '"\'`':
            j = i + 1
            while s[j] != c:
                j += 2 if s[j] == '\\' else 1
            out.append(('str', s[i:j + 1])); i = j + 1; prev = 'x'; continue
        if c == '/' and (prev == '' or prev in '(,=:[!&|?{};+-*%<>~^' or re.search(r'\b(return|typeof|case)\s*$', s[max(0, i - 8):i])):
            j = i + 1; cls = False
            while True:
                if s[j] == '\\': j += 2; continue
                if s[j] == '[': cls = True
                elif s[j] == ']': cls = False
                elif s[j] == '/' and not cls: break
                j += 1
            j += 1
            while j < n and s[j].isalpha(): j += 1
            out.append(('re', s[i:j])); i = j; prev = 'x'; continue
        m = re.match(r'[A-Za-z_$][\w$]*', s[i:])
        if m:
            out.append(('id', m.group(0))); i += len(m.group(0)); prev = 'x'; continue
        out.append(('p', c))
        if not c.isspace(): prev = c
        i += 1
    return out

top = set(re.findall(r'(?m)^function\s+([A-Za-z_$][\w$]*)', src)) | set(re.findall(r'(?m)^var\s+([A-Za-z_$][\w$]*)', src))
PROPS = ['APP_TOKEN_HASH', 'APP_TOKEN', 'STATION_TOKEN_HASH', 'STATION_TOKEN', 'REGISTRO_LLAVES_HASTA', 'PIN_PEPPER',
         'RCE_URL', 'RCE_TOKEN', 'RCE_CORR_DESDE', 'EPISODIOS_BORRADOS', 'DATOS_EPOCA']
HOJAS = {'episodios': 'MOVIL_EPISODIOS', 'controles': 'MOVIL_CONTROLES', 'eventos': 'MOVIL_EVENTOS', 'apk': 'MOVIL_APK',
         'usuarios': 'MOVIL_USUARIOS', 'referencia': 'MOVIL_REFERENCIA', 'auditoria': 'MOVIL_AUDITORIA',
         'pendientes_rce': 'MOVIL_PENDIENTES_RCE'}

toks = tokens(src)
res = []
for k, (t, v) in enumerate(toks):
    if t == 'id' and v in top:
        # no es acceso a propiedad (x.v) ni clave de objeto ({ v: ... })
        j = k - 1
        while j >= 0 and toks[j][0] == 'p' and toks[j][1].isspace(): j -= 1
        prevp = toks[j][1] if j >= 0 else ''
        j2 = k + 1
        while j2 < len(toks) and toks[j2][0] == 'p' and toks[j2][1].isspace(): j2 += 1
        nextp = toks[j2][1] if j2 < len(toks) else ''
        es_clave = nextp == ':' and prevp in ('{', ',')
        if prevp != '.' and not es_clave:
            v = 'mov_' + v
    elif t == 'id' and v == 'UrlFetchApp':
        v = 'mov_UrlFetchLocal'
    elif t == 'str' and v[1:-1] in PROPS:
        v = v[0] + 'MOVIL_' + v[1:-1] + v[-1]
    res.append(v)
out = ''.join(res)

# Sin datos personales del equipo en el código (el repo es público): la dotación vive en la hoja MOVIL_USUARIOS y se
# trae con la migración. cargarDotacion (que traía correos y nombres escritos) no se traslada.
out = re.sub(r'\n/\*\*(?:(?!\*/).)*?\*/\nfunction mov_cargarDotacion\(\) \{.*?\n\}\n', '\n', out, flags=re.S)
assert 'mov_cargarDotacion' not in out and '@gmail' not in out and '@hotmail' not in out, 'quedaron datos del equipo'

out = out.replace('cargar la dotacion con cargarDotacion()', 'traer la dotacion con movilMigrarCONFIRMAR()')

# Las hojas, dentro del objeto HOJAS
for a, b in HOJAS.items():
    out = out.replace('%s: "%s"' % (a.upper(), a), '%s: "%s"' % (a.upper(), b))

# El enlace al RCE ya no es por internet: es este mismo proyecto.
viejo = re.search(r'function mov_enlaceRce_\(\) \{.*?\n\}', out, re.S).group(0)
out = out.replace(viejo, '''function mov_enlaceRce_() {
  // Un solo backend (5-dic-2026): el «RCE» es este mismo proyecto. La llave es la del enlace (KAPTUS_SERVIDOR_TOKEN),
  // así que todo pasa por las mismas validaciones de svc_kaptus.gs. Con el enlace apagado, igual que antes.
  var token = PropertiesService.getScriptProperties().getProperty("KAPTUS_SERVIDOR_TOKEN");
  if (!token || (typeof kaptusEnlaceActivo === "function" && !kaptusEnlaceActivo())) return null;
  return { url: "LOCAL", token: token };
}''')

cab = '''/**
 * svc_movil.gs — EL SERVIDOR DEL CELULAR (Kaptus) DENTRO DEL RCE (5-dic-2026, Diego: «un solo backend»).
 *
 * ⚠️ ARCHIVO GENERADO por build/movil_desde_kaptus.py desde backend/apps-script/Codigo.gs (repo RCE-ALMA).
 * Es un TRASLADO TAL CUAL: misma lógica, con
 *   · prefijo mov_ en todo lo de primer nivel (el espacio de nombres de Apps Script es único);
 *   · hojas MOVIL_* en la planilla del RCE y Propiedades MOVIL_* (no se pisan con las del RCE);
 *   · las llamadas al RCE ya no salen por internet: mov_UrlFetchLocal entrega el pedido a pulseAtender.
 * La puerta: webapp.gs → doPost/doGet. Un pedido es del celular si trae la llave de la app (MOVIL_APP_TOKEN*)
 * o es de lectura (?token=… / ?recurso=…). Lo demás sigue a Pulse como siempre.
 * Etapa siguiente (PRD_KAPTUS_FUENTE_UNICA.md): unir MOVIL_* con KAPTUS_* y que la estadística lea de aquí.
 */

/** El «UrlFetchApp» del enlace: el RCE está en este mismo proyecto, así que se le entrega el pedido en memoria. */
var mov_UrlFetchLocal = {
  fetch: function (url, opciones) {
    if (url !== "LOCAL") return UrlFetchApp.fetch(url, opciones);
    var cuerpo = null;
    try { cuerpo = JSON.parse((opciones && opciones.payload) || "null"); } catch (e) { cuerpo = null; }
    var r;
    try { r = pulseAtender(cuerpo); } catch (e) { r = { ok: false, error: "ERROR_INTERNO", detalle: String(e && e.message || e) }; }
    var texto = JSON.stringify(r);
    return { getResponseCode: function () { return 200; }, getContentText: function () { return texto; } };
  }
};

/** ¿Este POST es del celular? Trae la llave de la app del celular. */
function movilEsDelCelular(cuerpo) {
  if (!cuerpo || typeof cuerpo !== "object") return false;
  if (cuerpo.accion === "registrarLlaves") return true;
  return mov_tokenValido(cuerpo.token) || mov_tokenEstacionValido(cuerpo.token);
}

/** La puerta del celular, para webapp.gs. */
function movilPost(cuerpo) {
  try { return mov_respuesta(mov_procesarPost(cuerpo)); }
  catch (err) { return mov_respuesta({ ok: false, error: "ERROR_INTERNO", detalle: String(err) }); }
}
function movilGet(p) {
  try { return mov_respuesta(mov_procesarGet(p || {})); }
  catch (err) { return mov_respuesta({ ok: false, error: "ERROR_INTERNO", detalle: String(err) }); }
}

'''
# El encabezado original (comentario inicial) se conserva después.
open(out_path, 'w', encoding='utf-8').write(cab + out)
print('ok', out_path, len(cab + out), 'renombrados:', len(top))
