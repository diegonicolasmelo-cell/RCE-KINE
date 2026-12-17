# BITÁCORA — RCE-KINE

Historial del proyecto, versión por versión: qué se cambió, por qué, qué se
midió y con qué trampa se tropezó en el camino.

**Esto NO son las reglas vigentes.** Las reglas —cómo se trabaja con Diego,
la arquitectura, cómo se publica, la saga del boot, la verificación— viven en
`CLAUDE.md`, que se lee entero en cada sesión. Este archivo se consulta cuando
hace falta el detalle: por qué se decidió algo, qué se midió, o qué pasó la
última vez que alguien tocó esta parte.

Se separó de `CLAUDE.md` el 14-ago-2026, cuando el archivo llegó a 233 mil
caracteres y superó el límite que carga la herramienta: leído a medias, no
servía para lo único que existe. Nada se perdió — lo que sigue es idéntico a
lo que estaba, movido tal cual.

👉 **Lo más rápido para encontrar algo aquí no es leerlo: es el buscador del
proyecto** (`rag_buscar.py`), que lo tiene indizado junto al código.

---

## 7.34-rut-obligatorio (16-dic-2026) — RUT obligatorio al ingresar; en NN, código o ficha · LISTA PARA PEGAR

Pedido de Diego (13 y 16-dic): lo mismo que ya rige en Kaptus Django, sumado encima de la 7.33 (PR #25).
- Desde el celular, una cama libre no se abre sin RUT válido o, en NN, código o ficha con algún número
  (`FALTA_IDENTIFICACION`). El formulario del PC tampoco guarda un ingreso sin eso. Lo ya ingresado no cambia.
- En cama ocupada, sin RUT en los dos lados, se compara el código. 🪤 El borrador unía a dos «NN» seguidos: ahora el código
  compara solo con tres cifras o más (`_kaptusCodCompara`). Guardia `kaptus_enlace.js`.
- Se pegan `index` y `servicios`. Sin `crearORepararEstructura()`. Antes se publica la app del celular (RCE-ALMA #11).

## 7.33-talla-identificacion (16-dic-2026) — La talla se corrige en la ventana ✏️ Identificación · PUBLICADA el 16-dic-2026, 07:47 (Versión 103)

Pedido de Manuel: el nombre, el RUT y la edad se corregían en ✏️, pero la talla no (ni el campo ni `guardarIdentificacion`).
- Campo **Talla (cm)** (100 a 230) en la ventana; vacío no cambia nada. El servidor guarda `TALLA_CM` y recalcula
  `PESO_IDEAL_KG` (Devine) si cambia la talla o el sexo. Kaptus no manda talla: no le cambia nada.
- 🪤 Re-editar un turno ya guardado traía la talla vieja de esa evolución y, al guardar, deshacía la corrección: ahora el
  formulario toma la talla de la cama. Guardia `historia_entrega.js` (6 pruebas nuevas). PR #27 y release #28.

## 7.32-rango-hospitalizacion (14-dic-2026) — Ninguna evaluación fuera de la hospitalización · PUBLICADA el 14-dic-2026, 16:55

Pedido de Manuel: la Pimáx de cinco camas era del paciente anterior (la 7.31 limpia al alta y al ingreso, pero quien ya
estaba ingresado conservó el resto). Una sola regla (`_rangoHospitalizacion_`, svc_evaluaciones): piso = el TURNO del
ingreso (02:00 del 5 → Noche del 4), techo = egreso u hoy; sin fecha de ingreso no se bloquea.
- Tarjeta, evolución y escala del celular fuera de rango: se rechazan sin escribir nada. Al leer la cama, un `ULT_*` con
  fecha fuera de rango (y `TS_DATOS_VA`) cuenta como vacío. Coordinación avisa si la fecha nueva deja mediciones afuera.
- `revisarEspejoFueraDeRango()` lista; limpia solo con la propiedad `LIMPIAR_ESPEJO_RANGO = CONFIRMO` (se gasta sola).
- 🪤 Sin hora declarada, `TS_INGRESO` quedaba en «ahora», después del turno que se escribía: ahora no pasa del turno.
- 🪤 Un `ANTES_DEL_INGRESO` salía de `pendientes_rce` y nadie lo reenviaba. Con estadía (`pid`) ahora espera ahí, se
  reintenta cada 15 min y entra solo al corregir el ingreso; a los 7 días se anota `rce_perdido`. Guardia `espera_del_ingreso.js`.
- 🪤 Revisión adversarial: «23:00» escrito a las 02:30 dejaba `TS_INGRESO` en el futuro y, como piso, bloqueaba el turno
  siguiente. De madrugada, una hora de la tarde o noche es de anoche (con aviso); hasta 1 h adelante vale «ahora»; cualquier
  otra futura se rechaza. Coordinación puede corregir SOLO la hora de ingreso (antes decía «nada que cambiar»), y al corregir el ingreso el espejo se rehace desde lo propio.
- `ULT_DINAMO`, `ULT_COOP` y `ULT_PS` no tienen fecha: valen solo con un registro propio. El tablero hace a lo más dos lecturas
  para todas las camas y solo si hay dinamometría; cooperación y PS se comprueban del todo al guardar y en la mantención.
- La evolución de INGRESO del turno recién terminado baja el piso con la marca `TURNO_INGRESO` (CORRECCIONES_JSON); la hora no se toca.
- Celular: vale la última hora corregida aunque la marca llegue antes, y lo anulado en espera no llega a la tarjeta.
- Guardia `rango_hospitalizacion.js`. Se pegan `index` y `servicios`. Sin `crearORepararEstructura()`.

## Auditoría en Kaptus · clave una vez · Supervisión con la cara de Kaptus · horizontal (8 y 9-dic-2026)

Sin cambio de sello del index (no se toca el index). Servidor: `servicios.gs`. Sin `crearORepararEstructura()`.

- **Pautas: la clave se pide una vez por celular** (publicado 8-dic). Pase de 90 días; Salir no lo borra; volver a
  correr `supervisionCrearUsuarios` cambia las claves y corta los pases (`pau_revocarPases`).
- **Supervisión con la misma cabecera, panel lateral (día/noche, color) y barra inferior** que kine y médico (app).
  Trampa: `.sup-barra` ya existía (barra de progreso del tablero) → la barra de navegación es `.sup-nav-inf`.
- **Consulta por cama en horizontal** (app): toma toda la pantalla, cabecera y pestañas en una fila.
- **🛡️ Auditoría en Kaptus** (`PRD_AUDITORIA_EN_KAPTUS.md`, `v2/svc_movil_auditoria.gs`, app `src/auditoria/`):
  solo columna **«admin»** (I) de `MOVIL_USUARIOS`; el login de un admin entrega el pase y `mau_sesion` vuelve a
  mirar «admin» en cada lectura. Lee 7 días desde el final de cada hoja: auditoría del celular, `MOVIL_PENDIENTES_RCE`,
  `AUDIT_LOG` y `KAPTUS_EVENTOS` (desvinculaciones/reconexiones de VM que sí llegaron). Los rechazos `rce_rechazo`
  ahora se anotan con cama, tipo, evento, hora y firma (`mau_conContexto_`), nunca con los datos. Abrirla deja
  `auditoria_vista`. Guardia `auditoria_kaptus.js`.

## 7.17-sabana-media-pantalla (6-dic-2026) — La Sábana a media pantalla para traspasar a ALMA · PUBLICADA (Versión 91)

Solo cambia el index (PR #19 → `develop`, PR #20 `develop → main` abierto, sin mergear). Sin `.gs`, sin esquema,
sin `crearORepararEstructura()`.

- La Sábana del Historial cabe en media pantalla (640-960 px): la página no se desplaza de lado, solo la tabla
  en su propia caja; «Parámetro», la fila de horas y la banda de grupo quedan fijas.
- Clic en una hora → copia esa columna como «Parámetro: valor», una línea por parámetro, sin K, ⚠ ni «--».
- «Significado de los códigos» parte cerrado. Guardia nueva: `build/checks/sabana_media_pantalla.js`.
- 🚀 **Publicada el 6-dic-2026 como Versión 91** sobre la implementación vigente «MIGRACION»
  (`AKfycbzVAFt…`, antes Versión 90 con la 7.16). Verificada en el `/exec` real:
  «Cargando RCE-KINE (7.17-sabana-media-pantalla)». Checklist del PR #20 corrido: 167 verdes · 0 rojas.
- 🪤 **`AKfycbxMKE6_…` sigue sin uso** (Versión 58, sirve la 6.22): el playbook `entrega-gas` aún apuntaba ahí.
  Antes de publicar, comparar el ID del diálogo con el de `CLAUDE.md`. Hay además otras implementaciones
  activas («MIGRACIÓN» V89 y tres «Sin título»): no se tocan.
- 🪤 En el editor, `servicios.gs` difiere del repo solo por el ID de la planilla de Kaptus pegado en
  `MOVIL_ID_PLANILLA_KAPTUS` (configuración, no código): no es deriva.

## 7.16-eventos-en-linea (29-nov-2026) — Los eventos del turno como línea de tiempo, y un modal más limpio

Diego eligió la opción B del mockup (https://claude.ai/artifact/KFjEcHmcATKtYPTUQA3cfP) y la afinó por voz.
Solo cambia el index: sin esquema, sin servidor.

- **Columna izquierda = línea de tiempo del turno.** Arriba lo del celular con su hora (fija; ✎ la corrige
  coordinación, como se decidió el 26-nov; sin sesión, ✎ explica cómo). Un solo **«＋ Agregar evento»** con el
  MISMO catálogo del celular (vía aérea, kinesiterapia, posición, procedimientos, críticos, otro), hora y detalle.
- 🔑 **Cero rutas nuevas de datos**: lo que se agrega con el ＋ cae en los campos de siempre — RCP, cultivo, cambio de
  tubo, prono/supino, traslados, KTM, IMT, vía aérea (abre su detalle) — o, si no tiene campo propio, como
  **anotación narrada** (`ANOTS`, que ya va al texto y a la historia). RCP, traslados y asistencia marcan su casilla
  (cifras, entrega) **y** una anotación ligada (`k`) que los narra con su hora; se quitan juntos.
- **Cajón**: los bloques con detalle propio (RCP, cultivo con técnica y resultado, cambio de tubo, posición) se
  mudaron a la columna y se ven solo cuando su evento está. 🪤 Algunos bloques se arman **después** del armado de la
  grilla: la mudanza (`_e2Mudar`) es idempotente y se repite cada segundo hasta que todo quedó en su lugar.
- **Fuera del modal**: sedantes en uso y sedación vigil (`#gSedVigil`), técnicas de aspiración (basta anotar las
  secreciones), las casillas fijas de eventos y las anotaciones sueltas (ahora son eventos del ＋). Todo sigue en el
  DOM: el guardado, el prellenado y la narración no cambian.
- **Fila «¿Qué pasó hoy con la vía aérea?»**: sale SOLO si el turno trae eventos del celular (clase `e2-con-cel`).
  Sin celular vuelve, para quien no usa la app (Diego dirá después qué hacer con ellos).
- **No se repite** como evento agregado lo que el celular ya trajo (prono, cultivo, cambio de tubo, RCP, traslados).
- **Armonía**: la grilla pasó de filas con huecos a dos pilas (`#e2PilaA`: neuro, vía aérea, terapia respiratoria;
  `#e2PilaB`: hemodinamia, ventilación, rehabilitación). Las etiquetas de origen buscan también dentro de las pilas.
  🪤 La franja de prono vive ahora en el cajón: con el paciente en prono el bloque se abre solo (la guardia
  `prono_horas_a_la_vista` lo cazó).
- **Kaptus**: en la monitorización, mientras el paciente está en prono, sale «Posición: Prono desde HH:MM · X h» con
  «Supinar», que registra el evento SUPINACION.
- Guardias: `evolucion_eventos_mas.js` (nueva) y `evolucion_grilla.js` (al día con las pilas). Batería 159/160 (la
  roja es `hoja_registro_dia`, fuentes de esta máquina; igual sin el cambio).

- **Historia de la entrega como texto libre** (mismo día, Diego: «mil palabras es muy poco, que sea texto libre, y
  poder navegar con scroll»): el tope pasa de 1000 a 20 000 letras en los cuatro lados (RCE `HIST_MAX`, servidor
  `HISTORIA_MAX`, celular `HISTORIA_MAX`); 20 000 solo protege la celda de la planilla (50 000). El contador dice
  «N letras» sin tope a la vista. El modal del RCE es más ancho y su cuerpo hace scroll; el cuadro de texto crece
  hasta 60 % de la pantalla y desde ahí se recorre. Se pega también **servicios** (cambió `svc_kaptus.gs`).

- **Zona de eventos limpia** (mismo día, Diego: «debe estar limpia de cualquier rastro anterior… una casilla de
  horario, procedimiento, horario y resultado, o una nota… la kine motora también como evento»): el ＋ pide
  siempre lo mismo — hora · resultado o nota — y la KTM además su nivel. Los bloques de detalle (RCP, cultivo,
  cambio de tubo) ya no se ven en la columna: el ＋ llena sus campos por detrás. Solo la vía aérea y la PVE abren
  su detalle propio (motivo, con qué queda: lo exigen las cifras). Queda a la vista la franja de posición
  únicamente mientras el paciente ESTÁ en prono (sus horas son estado, no formulario).
  · Cultivo con resultado ya escrito: el texto dice «Se toma muestra para cultivo, resultado: X» y no «resultado
    pendiente» + «Resultado de cultivo: X».
  · KTM del ＋: la narra el bloque de Rehabilitación (no se repite); en la línea de tiempo queda con su hora
    (marca local `_e2Ktm`, de la sesión).
- **Kaptus · avisos de filtro con «Cambiar»**: en la campana, un aviso de HME/TrachCare/HEPA (vencido, por vencer
  o hallado en la ronda) dice «Cambiar ›» en vez de «Monitorizar ›»; abre «Cambiado hoy · etiqueta dd-mm» (un
  toque, con la fecha de HOY) o «Se cambió otro día». Registra el mismo evento que Eventos y el aviso se va solo.

- **Sábana: solo lo clínico, con colores, como la hoja de papel** (mismo día, Diego: «los cambios del ventilador no
  son importantes para el clínico… KTM nivel 1, nivel 2… las KTM en azul, el cultivo en verde, lo crítico con la
  línea roja… fondo blanco, letras negras y la separación con un gris tenue»):
  · Fuera de la sábana (RCE y celular): cambios de equipos, ronda, cambio de cama y filtros. El rastro de los
    equipos queda en la ronda y en el inventario del RCE (bodega).
  · Colores (`_sabCat` en el RCE, `categoriaHito` en el celular): **rojo** vía aérea (intubación, extubación,
    reintubación, autoextubación, decanulación, TQT), prono/supino, paro, traslados y falla post extubación ·
    **azul** KTM (con su nivel), IMT y educación · **verde** cultivo · **ámbar** PVE y desvinculación · **gris** lo
    demás. Con varios eventos en una columna manda el más importante.
  · En el celular, la columna ahora también rotula prono/supino, KTM, cultivo, traslado, paro y asistencias (antes
    solo vía aérea); salen de «Otros eventos».
  · Fondo blanco, letra negra y grilla gris tenue en filas y columnas (también de noche: es la hoja).
  · 🪤 Bug viejo que destapó el prono: la PRIMERA columna de controles tenía `position:static` (para anular el
    sticky de la primera columna) y su rótulo vertical quedaba suelto en la esquina de la pantalla. Ahora es
    `relative`, y la prueba de punta a punta verifica que el rótulo quede pegado a su columna.

- **＋ en dos pasos** (mismo día, Diego: «no me gustaría que apareciera todo desplegado de una… el más me abre una lista
  desplegable, selecciono más de uno, los agrego y luego les pongo horario»): el ＋ abre la lista **plegada por
  grupo** con casillas; el botón cuenta los elegidos («Agregar 3 eventos»); después cada uno pide su hora (la de
  ahora, editable) y resultado o nota (KTM: nivel; «Otro»: el nombre). «Listo» los aplica todos con `_e2Aplicar`
  (la vía aérea al final, para que su detalle quede abierto encima).

- **Neuro y sedación, primer bloque depurado** (mismo día; Diego eligió en el mockup
  https://claude.ai/artifact/Jf4WgpZz3SeXDo8ttA1NV4 «A, S5Q vuelve al celular, UPOT como evento, borra meta SAS»):
  · **Resumen para confirmar** (`_e2NeuroResumen`): si el bloque vino del celular se ve una línea — sedación, SAS,
    BNM, GCS con O/V/M, CAM-ICU, S5Q — y la cooperación (calculada, solo lectura). «Corregir» abre los campos de
    siempre; «Ver resumen» vuelve. Si falta el S5Q, su casillero queda a la vista. Sin datos del celular, el bloque
    es el formulario de siempre.
  · **S5Q en el celular**: evaluación de la pestaña «Conciencia» (antes «Delirio») con las 5 órdenes; ≥3 coopera.
    Llega al RCE como el CAM-ICU (evento EVALUACION) y llena `fS5Q` (<3 / ≥3).
  · **UPOT**: evento del ＋ (Críticos), con el test de apnea; marca `cUPOT`/`cUPOTmed` y se narra. La tarjeta
    aparte sale del modal en grilla.
  · **Meta SAS fuera**: no se carga ni se guarda (`SED_SAS_META:''`); la columna queda en la hoja (sin esquema).
    `sas_real.js` actualizada a la regla nueva.
  · Guardia nueva `evolucion_neuro_resumen.js`.

- **Neuro, segunda vuelta (30-nov-2026)**: el escalón es de CADA sedante según su dosis (Diego: «escalón 3
  fentanilo, escalón 2 propofol, SAS X» con las dosis debajo), leído de `KAP_SED_DETALLE`; sin sedantes no va el SAS
  sino «Conciencia: Vigil / Somnoliento…» (`KAP_VIGILIA`, nuevo: el celular lo manda; agregado a la lista blanca de
  `svc_kaptus.gs` y a lo que vale «del último control» en `svc_evoluciones.gs`). Interruptor **«Evolucionar con: Lo
  del celular / Formulario completo»** arriba de la grilla, recordado por navegador (`rceVistaEvo`): para quien
  prefiere el RCE de siempre. Por ahora afecta a neuro; cada bloque que se depure lo respetará.

- **Hemodinamia depurada (30-nov-2026)**, decisiones de Diego sobre el mockup https://claude.ai/artifact/KkAFzzmsd1EVR2Ez5GBvKu:
  · **Resumen para confirmar** (`_e2HemoResumen`, respeta «Formulario completo»): nivel de DVA y cada droga con su
    dosis, FC/PA/PAM, y abajo en botones el **estado** y la **arritmia**.
  · **Estado deducido de la tendencia de los 3 últimos controles** (`_e2EstadoHemo`; el servidor manda
    `kaptus.serie` con PAS/PAD/PAM y nivel de DVA): inestable si PAM <65 pese a DVA media/alta, si la PAM oscila ≥25
    o cruza <65 y >110, o si es <60; si no, estable (también hipertenso con rangos parejos). Es sugerencia: un toque
    la cambia y no se vuelve a pisar.
  · **Tendencia** (HTA, hipotensión, taqui, bradi) **fuera**: sale de los parámetros.
  · **Neuromonitoreo**: PIC/PPC solo en el **neurocrítico ventilado** (grupo REM ACV/TEC/LM/otras neurológicas, o
    el diagnóstico/fase de siempre) **y** con TOT/TQT en VM; al extubarse se va. **DVE fuera** (no la monitorea kine).
  · **Meta PAM**: queda solo en «Formulario completo». Diego propuso metas por paciente configurables en la tarjeta
    (Meta PAM y otras): pendiente de mockup.
  · Guardias: `evolucion_hemo_resumen.js` (nueva); `neuro_dve_pic.js` y `evolucion_desde_kaptus.js` al día.

- **Vía aérea depurada, ida y vuelta con el celular (30-nov-2026)**, decisiones de Diego sobre
  https://claude.ai/artifact/6tGypzmL8Q6fYDKSwSpXew:
  · **Resumen** (`_e2VAResumen`): «TOT 8,0 · 25 cm arcada dental · día N» o «TQT 8,0 · tipo · día N», y «+N días de
    vía aérea artificial antes de la UCI». «Corregir» abre lo de siempre; queda el botón de detalle (PVE/extubación).
  · **TOT N° y cm, calibre y tipo de cánula vienen del celular** (`KAP_TOT_N/CM`, `KAP_TQT_N/TIPO`, en la lista
    blanca) y llenan los campos vacíos; lo escrito en el PC manda.
  · **Vuelta al celular**: CAMAS_ESTADO suma al final `VA_PREV_DIAS` y `TS_DATOS_VA` (⇒ `crearORepararEstructura()`).
    El guardado estampa `TS_DATOS_VA` solo si cambió el tubo/cánula. El censo manda `tqtTipo`, `vaPrevDias` y
    `tsDatosVa`; el celular aplica la corrección (acción `DATOS_VIA`, sin evento clínico) solo si es MÁS NUEVA que
    su último evento de tubo (cambio de tubo/cánula, ajuste, reintubación, TQT) — así una corrección vieja no pisa
    un cambio de tubo reciente. Los días previos vienen siempre del PC y la tarjeta los muestra («+3 d previos»).
  · **Cánulas** (todas con balón): ID 6,5 a 8,5 y tipo convencional, con puerto subglótico, XL proximal, XL distal,
    ajustable — en el celular (TQT y cambio de cánula) y en el RCE (sin el 6,0).
  · **Cuff fuera** por ahora: vuelve con la pauta de prevención de NAVM que hará coordinación.

- **Ventilación depurada (30-nov-2026)**, decisiones de Diego sobre https://claude.ai/artifact/9G6hzxcVEHScGJwhn8MWea:
  · **Resumen** (`_e2VentResumen`): soporte · modo · sincronía; los parámetros que usa el modo; la mecánica. **ΔP y
    Cest solo en modo controlado (ACVC/ACPC) y sincrónico** (en CPAP/PS no hay meseta); Tobin fuera del controlado.
  · **Gasometría**: evaluación nueva del celular (pestaña «Gases»: pH, PaO₂, PaCO₂, HCO₃, EB, lactato, SaO₂, FiO₂ y
    **PaFi anotada, no calculada** — basta la PaFi). Viaja con sus valores (`gsa_*`) y llena la GSA y `r_pafi` si
    están vacías. En el RCE también entra con el ＋ («Gasometría arterial», abre sus casillas).
  · **Desvinculación / reconexión**: solo como evento (columna y ＋); `#dDesvincSec` fuera del bloque. En el celular
    ya se genera al cambiar el modo en la monitorización o desde Eventos.
  · Guardia nueva `evolucion_vent_resumen.js`.

## 7.15 · vigésimo cuarto ajuste del 28-nov-2026 — Confirmar desde afuera y equipos nuevos en bodega

Diego aprobó el mockup «confirmar desde afuera» y pidió programarlo, más un «＋» en Bodega para cargar equipos nuevos.

- **Casilla por tarjeta** (Kaptus, ronda): un toque registra «sigue igual» (`RONDA_EQUIPOS` con los filtros por
  cambiar como hallazgos) sin entrar a la cama. Tocar el resto de la tarjeta sigue entrando a cambiar el equipo.
  Si ya está confirmada, la casilla avisa en vez de desmarcar: la ronda es un registro, no se borra.
- **Botón del sector**: «✓ Confirmar las N que siguen igual (Adelante)» → «Adelante revisado completo».
- Sale el texto largo de arriba; queda «N/18 revisadas en este turno».
- **Mover con aviso**: solo si el equipo viene de otra cama o de un préstamo pregunta «X está en Cama Y. ¿Moverlo a
  Cama Z?». Al programarlo, la prueba nueva cazó un error viejo: `mover()` guardaba primero el destino y después el
  origen, y el celular dejaba el equipo movido en PASILLO. Ahora va primero el origen.
- **Bodega «＋ Equipo nuevo»**: la grilla de modelos 8 bits → número (S/N) → «Agregar a bodega». Viaja por
  `altaEquipo` (Kaptus `Codigo.gs` → `svc_pulse` → `kaptusAltaEquipo` en `svc_kaptus.gs`), que valida nombre y
  categoría (VM/VNI/CNAF/APOYO), devuelve `ya_existe` si el nombre ya está y si no lo crea en BODEGA con
  `guardarVentilador`. El médico (solo lectura) no puede. Guardia: `kaptus_enlace.js` §27.
- 🪤 **La consulta en vivo se salta refrescos cuando se guardan varias rondas seguidas**: el botón del sector dejaba
  3 de 6 casillas sin marcar aunque las seis rondas estaban en la base. La ronda recién guardada ahora se suma al
  tiro en la pantalla (`onRegistrado` → `recientes` en `RondaCel`, sin duplicar). La prueba de punta a punta exige
  que no quede ninguna casilla sin marcar.
- Se pega: **RCE servicios** (por `altaEquipo`) y **Kaptus Codigo.gs + index**. Sin cambio de esquema.

## 7.15 · vigésimo tercer ajuste del 28-nov-2026 — El evento baja en vertical por la columna

Diego: «los eventos anotados en la sábana escritos de forma vertical, atravesando las casillas y no en una
sola, para que el horario no se desplace».

- En las dos sábanas (RCE y Kaptus, también la vista del médico), el nombre del evento ya no se escribe
  sobre la hora: baja en VERTICAL por una franja al borde izquierdo de su columna, junto a la línea roja,
  atravesando las casillas. La columna mide lo mismo que las demás y la hora no se corre.
- Kaptus (`SabanaVista`): la franja toma el alto del cuerpo de la tabla (`--alto-cuerpo`, medido después
  de cada pintado). Se quitó una regla vieja que la cortaba en 140 px.
- RCE (`.sab-t .sab-ev`): solo con estilos, con un tope del 60 % de la pantalla. Las bandas de grupo
  («MONITORIZACIÓN»…) dejaron de ser celdas fijas a la izquierda: iban a todo el ancho y tapaban el evento.
- Ronda (ajuste aparte): se retiró la pantalla fija porque «Vence hoy» quedaba montado sobre los
  ventiladores. Volvió el diseño anterior; se queda el deslizamiento lateral entre sectores.
- Prueba de punta a punta: la columna con evento mide lo mismo que las otras y el texto baja más de 100 px.

## 7.15 · vigésimo segundo ajuste del 28-nov-2026 — Ronda fija, mismos nombres y filtros de vuelta

- **Ronda (Kaptus)**: los ventiladores primero y la pantalla fija (no se desplaza). Se desliza a los lados
  para cambiar de sector: Adelante, Medio, Atrás, Bodega, Equipos médicos, Préstamos y Stock. «Vence hoy
  en la unidad» queda debajo, SIEMPRE plegado; al abrirlo se desplaza por dentro. Solo se desplaza lo que
  no cabe (bodega, stock).
- **Un evento se llama igual en los dos lados**: Kaptus manda la frase que muestra (`datos.texto`, la de
  `describirEvento`) y el RCE la usa tal cual en la lista de eventos y en la evolución. En el título de la
  columna de la sábana va el nombre CORTO, igual que en la sábana del celular, y la frase completa al pasar
  el mouse. La lista del RCE para eventos viejos usa el vocabulario del celular («Inicio de ciclo de
  prono», «Supinación», «Traslado de cama», «Toma de cultivo»…).
- **Filtros RCE → celular** (el hueco que quedaba del reflejo): el censo trae `DISP_HME/TC/HEPA_FECHA`.
  Si la fecha del RCE es más nueva que la última del celular, se anota allá como cambio de filtro con
  `origen: "RCE"`: no se devuelve, y el id es fijo por cama, elemento y fecha, así que no se duplica.
- **Guardia `rendimiento` dependía de la hora**: cerca del cambio de turno la app pide la lista de fin
  de turno (un segundo GET_BOOT). Ahora fija el reloj del navegador a media mañana (`p.clock.setFixedTime`).

## 7.15 · vigésimo primer ajuste del 28-nov-2026 — Limpieza («eliminar basura digital») y camas Tester

Diego aprobó los cuatro puntos («Concedido»).

- **Kaptus estación → solo administración**: llaves y enlace de los celulares, clave de la unidad y
  respaldo de las hojas APK. Se borraron el Tablero, la Entrega del PC, Para ALMA, Estadística,
  Indicadores, REM 28, Archivados y sus piezas: Detalle, TarjetaCama, Traslado, Ingreso, CompletarIdentidad,
  FechaIngreso, PanelPve y la exportación del REM a Excel. Todo eso vive en el RCE; el médico tiene su
  vista. En el núcleo se borraron `rem28`, `rem-mensual` y `riesgo`, que nadie usaba. La ficha de entrega
  pasó a `src/celular/fichaEntrega.ts`. Las pruebas de punta a punta que usaban el PC como puesto de
  control hacen lo mismo desde el celular: quedaron 50, todas verdes.
- **RCE**: 29 documentos `.md` de la raíz pasaron a `docs/archivo/` (con un LEEME). En la raíz quedan las
  reglas, la bitácora, el manual, la guía de colaboración, la instalación y los PRD pendientes. Las
  carpetas `legacy/` y `scratchpad/` se borraron del repositorio (siguen en el historial de git).
  `V3 colaborativa/` se queda: es el flujo de Manuel.
- **Las 6 guardias rojas de siempre**: 5 eran del entorno o habían quedado viejas, y se arreglaron:
  · `desvinculacion` y `smartevo_rescates` buscaban Playwright en una ruta fija;
  · `panel_no_pisa_datos` tenía escrita la ruta `/home/user/RCE-KINE`;
  · `tablero` y `guardado_viajes` necesitan el historial completo de git; además `guardado_viajes` ahora
    descuenta el campo `kaptus`, que es nuevo a propósito y tiene sus propias guardias, y nombra qué
    campo difiere cuando falla.
  · `hoja_registro_dia` sigue en rojo SOLO en el contenedor de la nube: falla igual con el código del
    4-nov (la fuente de este entorno mide la fila en 15 px). No se tocó.
- **Camas Tester (Álvaro)**: columna nueva `tester` en la hoja «usuarios» de Kaptus. Con TRUE, esa
  persona ve las 2 camas de prueba, y en «¿Cuáles son tus camas hoy?» los atajos dicen «Adelante 01–06 ·
  Medio 07–12 · Atrás 13–18 · Tester · Ninguna». Lo que haga en esas camas llega al RCE (camas 19 y 20).

## 7.15 · vigésimo ajuste del 28-nov-2026 — Lo que se hace en un lado se refleja en el otro

Diego: «cosas que yo hago en el RCE deberían reflejarse en Kaptus, y cosas que hago en Kaptus deberían
reflejarse en el RCE. La diferencia es la evolución y los signos vitales, donde el colega corrobora».

**Inventario (lo que faltaba)**: del celular al RCE viajaba casi todo, salvo el alta. Del RCE al celular
faltaban el ingreso, el alta, el cambio de cama y la vía aérea.

- **Vínculo entre episodios**: el episodio de Kaptus guarda `pidRce`, el PATIENT_ID del RCE, que es un
  id al azar. Se fija al ingresar desde el celular (el RCE lo devuelve), o solo cuando las horas de
  ingreso calzan (± 36 h). Si no calzan, la tarjeta pregunta «¿Es el mismo?». Nunca se adivina.
- **RCE → celular** (`censo` en `historiasEntrega`, cada 3 min; regla pura `reflejoDelRce` en
  `src/core/reflejo-rce.ts`, que se aplica en `src/celular/reflejoRce.ts`):
  · ingreso en el RCE → se crea el episodio `rce-<pid>`, con el mismo id en todos los teléfonos (no se
    duplica) y sin recrearlo si ya existió;
  · alta en el RCE → alta en el celular;
  · cambio de cama en el RCE → el episodio pasa a esa cama;
  · cambio de vía aérea en el RCE → se toma si es MÁS RECIENTE que el último cambio del celular
    (`viaDesde`). Uno viejo no pisa.
  · Lo aplica solo un perfil que escribe, no el médico.
- **Celular → RCE**: el alta del celular da de alta en el RCE (`egresoKaptus`), solo con el MISMO
  episodio. Las mediciones de egreso quedan en blanco y el RCE las ofrece después.
- **Ingreso desde el celular a una cama ocupada**: solo completa si es el mismo paciente (pid, o
  ingreso ± 36 h). Si no, responde `OTRO_PACIENTE_EN_CAMA`, para no pegarle la identidad del que llegó a
  un paciente que nadie egresó.
- **Fuera, por diseño**: la evolución y los signos vitales. El celular prellena y el colega corrobora
  en el RCE.
- **Pendiente de la misma familia**: la fecha de los filtros editada en el RCE todavía no vuelve al
  celular (del celular al RCE sí viaja).
- Guardias: `kaptus_enlace.js` §23 y §25. En Kaptus: `reflejo-rce.test.ts` y `reenvio-rce.test.ts`.

## 7.15 · decimonoveno ajuste del 28-nov-2026 — El ventilador no se va de la cama sin que nadie lo mueva

Diego: «hay 3 camas que aparecen sin ventilador… ¿se declaró, o egresaron y el ventilador se borró? Los
pacientes egresan y no se llevan su ventilador… si el paciente egresa, el ventilador queda ahí y eso se
declararía como sin uso».

- **La falla**: cada control del celular trae la lista de equipos de la sala, y el RCE mandaba al
  PASILLO todo VM de esa cama que no viniera en la lista. Un paciente con vía aérea natural no lleva el VM
  en su lista, porque el celular lo filtra (`equiposParaVia`). Bastaba un paciente así en una cama con VM
  para que el RCE lo sacara de la cama (motivo «Kaptus: ya no está en la sala»).
- **Arreglo (`_kaptusAplicarEquipos`)**: un VM que no viene en la lista **queda en la cama, SIN USO**.
  Solo sale al pasillo si entra OTRO VM a esa cama: se cambió, y el RCE admite uno solo por cama.
  VNI y CNAF siguen igual: son del paciente, no de la cama.
- **El alta** (`darAltaPaciente`) ya no movía equipos. Ahora además los deja **sin uso**.
- **Kaptus**: la tarjeta de la sala suma el VM que el RCE tiene en la cama aunque el paciente no lo use
  (`salaConVmDelRce`). Ya no dice «sin ventilador» si el ventilador está ahí.
- **Cambio de cama**: el VM puede ir con el paciente (lo declarado en el celular). El intercambio
  17 ↔ 7 se declara moviendo cada VM.
- **Para saber qué pasó en la planilla real**: `ventiladoresSinCamaSIMULACRO()` (mantenimiento) dice
  cama por cama qué VM tiene. Para las que no tienen, muestra el último movimiento que sacó un VM de ahí:
  cuándo, hacia dónde, el motivo y la firma. Si el motivo es el de la falla y el VM sigue en el pasillo,
  `ventiladoresSinCamaCONFIRMAR()` lo devuelve a su cama, sin uso. Lo declarado a mano no se toca.
- Guardia: `kaptus_enlace.js` §24.

## 7.15 · decimoctavo ajuste del 28-nov-2026 — El ingreso desde el celular abre la cama en el RCE

Diego: «que haga el ingreso desde el celular y no tenga que depender de un computador… tengo que tener
opciones para completar el ingreso desde cualquier dispositivo, desde cualquier lado» (punto 2, «sí»).

- **Antes**: el ingreso del celular quedaba solo en Kaptus. El RCE rechazaba sus controles por
  `CAMA_VACIA` hasta que alguien ingresara al paciente en el PC.
- **Ahora**: al ingresar en el celular, Kaptus manda al RCE la hora real del ingreso, la vía aérea con su
  tubo, el soporte del equipo EN USO, el sexo, la talla y la edad. Nombre, RUT y diagnóstico van si se
  escribieron (son opcionales). Acción `ingresoKaptus` (`kaptusIngreso`):
  · **cama libre** → `ingresarPaciente`, igual que el formulario del PC. Sin nombre queda «Sin nombre ·
    cama N», y el primer nombre real lo reemplaza;
  · **cama ocupada** → solo **completa** lo que falta. Un nombre o RUT real distinto **no se pisa** (puede
    ser otro paciente): se avisa para corregirlo en el RCE.
- En la tarjeta de la cama, «Completar en el RCE (nombre, RUT) ›» aparece mientras falte el nombre o el
  RUT. Sirve también si el ingreso no llegó por falta de señal.
- **Privacidad**: el servidor de Kaptus solo reenvía (`ingresoHaciaRce`). No guarda nada en hojas ni en el
  registro, y valida la forma del RUT. El RCE valida el dígito verificador. El médico no puede ingresar
  (`SOLO_LECTURA`). En el celular, el RUT vive solo en memoria.
- Guardias: `kaptus_enlace.js` §23. En Kaptus: `reenvio-rce.test.ts` y la prueba de punta a punta del ingreso.
- Sin cambio de esquema.

## 7.15 · decimoséptimo ajuste del 28-nov-2026 — Stock de equipos: cargar depósitos, ficha con n.º de serie y S/N

Diego: «dame la posibilidad de cargar la bodega de VM de forma manual, los prestados, etc. … un botón de S/N
porque tenemos un VM sin número y un detalle de cada ventilador con número de serie para agregarlo manual.
Desde ahora con el stock definido: no ser que demos de baja o compren nuevos, es solo mover de un lado a otro
y confirmar dónde están».

- **El stock se define en el RCE** (hoja VENTILADORES, «＋ Agregar ventilador» y su ficha). El celular NUNCA
  crea equipos: solo mueve y confirma.
- **Kaptus · sala**: en Bodega, Equipos médicos y Préstamos hay «＋ Agregar a…» que trae equipos del stock.
  Si están en la sala de un paciente los saca de ahí (salvo el que está dando soporte). El préstamo pide
  la unidad (UBIC_DETALLE).
- **Pestaña «Stock»**: todo el inventario por tipo, con el n.º de serie y dónde está. Tocar uno abre su
  **ficha**, donde se escribe el n.º de serie y se pulsa «✓ Está aquí · confirmar». La confirmación queda
  en MOVIMIENTOS_VM con DESDE = HACIA y el motivo «Confirmado en Kaptus».
- **RCE**: acción nueva `fichaEquipo` (`kaptusFichaEquipo`). El inventario manda también `detalle`,
  `serie`, `marca` y `modelo`. **Sin cambio de esquema.**
- **S/N**: en el teclado del número hay una tecla «S/N». En el celular el equipo es `numero = 0`
  (`SIN_NUMERO`) y se nombra «Modelo S/N». En el RCE ese ventilador debe llamarse igual, p. ej. «Savina S/N».
- Guardia: `kaptus_enlace.js` §16b.

## 7.15 · decimosexto ajuste del 28-nov-2026 — Kaptus para el médico: escritorio en el PC y sábana en el celular

Diego aprobó el mockup («con eso está perfecto»). Todo en Kaptus (RCE-ALMA); el RCE no cambia.

- **Un solo enlace y una sola cuenta**: el médico entra con el enlace de los celulares y su correo. En
  pantalla ancha (≥ 900 px) ve **Kaptus de escritorio** (`src/medico/MedicoPc.tsx`); en el teléfono, la app.
  Las cuentas son filas de la hoja «usuarios» con rol MÉDICO (puede haber varias, p. ej.
  medicos@ucihsp.cl). La contraseña la inventa cada uno en el primer ingreso, escribiéndola dos veces
  (el login ya lo hacía así).
- **PC**: la unidad en tarjetas (vía aérea, FC, SpO2, modo, FiO2, PEEP, APK, alertas) con filtros y
  buscador; cada paciente con la lista de camas a la izquierda (↑ ↓ para cambiar), RUT, edad, fecha de
  ingreso, Synapse y cobas (cobas solo responde en la red del hospital), la sábana completa
  (`SabanaVista`) y la APK del episodio con impresión de la hoja oficial. Sin evoluciones.
- **Celular del médico**: sin la pestaña Controles; «Sábana» como botón principal de cada tarjeta, con
  Synapse arriba de la sábana; RUT, edad y fecha de ingreso en la tarjeta. cobas no va en el celular.
- La lista del día y los resúmenes de cama viven en `src/celular/listaDia.ts` (los usan el celular y el PC).
- Lo que no entra todavía: la clave de la unidad, el cifrado y los enlaces de la estación quedan para la
  etapa de anonimización (Diego).

## 7.15 · decimoquinto ajuste del 28-nov-2026 — Synapse y cobas en el celular, con el RUT del RCE

Diego, textual: «sí, cobas y Synapse copian el RUT que alimentamos al RCE». Es el sí explícito que
faltaba para que el RUT llegara al celular.

- **Cómo viaja**: en `historiasEntrega` (la misma lectura que trae nombre y edad), en un campo propio
  `pacientes[].rut`, **solo si es un RUT válido** (`rutValido`) y **solo si CONFIG tiene SYNAPSE_URL o
  LIS_URL**. Las dos direcciones viajan aparte (`enlaces`), así que siguen sin estar escritas en el código.
  Interruptor `CONFIG.KAPTUS_RUT_CELULAR` (TRUE por defecto; FALSE = sin botones y sin RUT).
- **Lo que NO cambia**: la historia sigue saliendo sin RUT (`_historiaAnonima`), el servidor de Kaptus
  no lo guarda (lo deja pasar solo con forma de RUT y en su campo), el teléfono lo tiene solo en memoria
  (zustand sin persistencia) y no se muestra en la tarjeta. La lista del día del médico no lo lleva.
- **En la tarjeta de cada cama** (todos los perfiles, igual que en el RCE): botones «Synapse» y «cobas»
  que copian el RUT y abren la página. 🪤 Copiar ANTES de abrir la pestaña, la misma lección del 4-sep.
- Guardias: `historia_entrega.js` (con y sin direcciones, con el interruptor apagado) y en Kaptus
  `reenvio-rce.test.ts` (RUT sin forma de RUT y una dirección `javascript:` no pasan).

## 7.15 · decimocuarto ajuste del 28-nov-2026 — La APK en ambos y la lista del día del médico

Diego: «el médico jefe solo mira el APK, anota en un papel y manda un correo»; «el APK… en ambos».

- **La APK viaja al RCE como evento `APK`** (`KAPTUS_EVENTOS.APK`). Kaptus la traduce en
  `apkParaRce` (para-rce.ts): marcas en el orden del papel separadas por coma («1,1,0,NA,…»),
  siglas, resultado y la observación como descripción. Va también en el relleno. **Sin cambio de
  esquema**: vive en KAPTUS_EVENTOS como cualquier evento del teléfono, así que no hay que correr
  `crearORepararEstructura()` por esto.
- En la sábana se llama «APK cumple» / «APK no cumple». En el modal de evolución NO aparece en la lista
  de eventos para corroborar (no es un evento clínico): queda en `fuera`.
- **La hoja APK del historial sale llena** (`_apkColumnasKaptus`): fecha y hora en la fila de fecha,
  1 / 0 / N/A por fila (el 0 en negrita, la hoja es en blanco y negro), siglas al final, y más de 10
  pautas → otra hoja. Sin pautas del celular sale en blanco como siempre. Guardia `hoja_apk.js`.
- **Kaptus, perfil médico**: «Lista del día para imprimir» (una fila por cama ocupada: nombre si el RCE
  lo mandó, día, vía aérea, último control, APK, alertas y una columna «Notas» en blanco para escribir a
  mano; sin RUT) y la píldora APK de cada cama abre la pauta del episodio. Las dos se ven en un visor con
  «Imprimir» (`VisorHoja.tsx`).
- 🪤 Synapse/cobas en la vista del médico siguen SIN hacer: necesitan el RUT en el celular, y eso espera
  el sí explícito de Diego.

## 7.15 · decimotercer ajuste del 28-nov-2026 — Kaptus: extubar desde el selector de modo

- Diego: «colegas no encuentran dónde registrar la extubación… al cambiar el modo, si aparece naricera,
  multivent o cualquier dispositivo de vía aérea natural, puedo poner la extubación directamente ahí, y queda
  de forma inmediata una monitorización». Con TOT, el selector de modo trae el grupo «Extubar · queda con vía
  aérea natural». Al elegir uno:
  · **Con protocolo** → abre la PVE (la prueba y sus controles se registran ahí).
  · **Sin protocolo** = programada fuera de protocolo, con los motivos del protocolo de weaning (VM < 24 h, AET,
    ventilación domiciliaria…; aclarado por Diego: no es la autoextubación ni la accidental, que siguen en
    Eventos). Obligatorio el motivo; hora real opcional.
  · Al guardar: evento EXTUBACION_PROGRAMADA con su motivo → el control queda con vía aérea natural, ligado al
    evento, y además cuenta como el control INMEDIATO de la vigilancia post extubación (REEVAL_POST_EXTUB
    «EXTUB»); los de 30, 60 y 120 min siguen en la PVE.
- e2e de Kaptus: +1 (guardado completo), y la del selector de modo ajustada a la regla nueva.
- 🔜 Pendiente de su respuesta: que el control inmediato que se anota en la pantalla de la PVE también quede
  como un control normal (hoy no deja «monitorización»).

## 7.15 · duodécimo ajuste del 28-nov-2026 — lo que anota el celular es lo que llega al RCE

- Cruce campo por campo del control de Kaptus contra lo que acepta el RCE (`KAPTUS_CAMPOS`) y lo que
  prellena el formulario. **No viajaban**: PIC y EtCO₂ (el RCE ya los aceptaba, Kaptus no los mandaba),
  DVE y su altura, tos, flujo pico de tos, deglución de secreciones, asincronía, IPAP máx. y la
  observación del control. Ahora viajan (`para-rce.ts`) y el RCE los acepta. Al formulario llegan PIC (con su
  captor), DVE y su altura, interacción P-VM, IPAP máx. y la nota (solo si está vacía). Tos, flujo pico, deglución y
  EtCO₂ quedan en la sábana: el formulario del RCE no tiene casilla equivalente (la «deglución» del RCE es
  otra evaluación).
- 🪤 Marcar la DVE repinta el neuromonitoreo (`hNeuroDisp`) y borraba una PIC sin captor: la PIC del
  celular marca el captor y se aplica después de la DVE.
- Guardias: para-rce.test (+1), evolucion_desde_kaptus (+1).
- Decisión de Diego: Kaptus de estación se deja de lado; las herramientas son el RCE (PC) y Kaptus (celular).

## 7.15 · undécimo ajuste del 28-nov-2026 — el enlace aguanta reenvíos, desorden y fallas (revisión externa)

Diego trajo un informe de revisión hecho con ChatGPT (26-nov). Se verificó contra el código vigente: los
hallazgos centrales eran ciertos. Arreglado:
- **Receptor del RCE** (`kaptusDesdeServidor`): ① lo que ya está guardado NO se reescribe —un reenvío
  confirma y nada más— (antes revivía una anulación y borraba una corrección de hora); ② anulaciones y
  correcciones que llegan ANTES que su evento quedan como marca y se aplican cuando el evento aparece,
  también en el mismo lote; ③ solo se aplican dentro del MISMO episodio; ④ se valida ANTES de cualquier
  efecto (equipos, filtros, ronda): un ítem rechazado no toca la cama. kaptus_enlace §21 (8 pruebas que
  fallan con el código anterior).
- **Puente de Kaptus** (`reenviarAlRce_`): nunca más de 200 por envío; solo sale de la espera lo que el RCE
  nombra como recibido o rechazado; lo no confirmado queda esperando; candado 30 s y auditoría con ids si
  falla; lo vencido a los 7 días queda en la auditoría con su contenido. reenvio-rce.test.ts (+2).
- 🔵 No se hizo (anotado): pruebas de concurrencia real, bandeja de salida completa en el teléfono, y el
  episodio estable en cada ítem (hoy la cama decide el episodio al recibir; los traslados ya re-estampan).
- Decisión de Diego sobre identidad guardada en RCE-ALMA `docs/DECISION-IDENTIDAD-Y-ANONIMIZACION.md`.
- 🪤 `aviso_error_al_centro` se puso roja una vez en la batería completa y verde sola: es sensible a la carga.

## 7.15 · décimo ajuste del 28-nov-2026 — Diego: «apruebo todo lo que sugieras»

- **Texto conciso** (`_textoConciso`, capa final de `genTexto` en el navegador; interruptor
  `CONFIG.TEXTO_CONCISO`, TRUE por defecto en `_configUI`; FALSE = el de antes sin pegar). Reordena y acorta lo
  que ya escribió el motor usando las etiquetas de bloque: días → evento de vía aérea → fase → contexto →
  sedación/HDN → vía aérea y ventilación → KTR (+/++/+++) y cultivo → KTM → PVE → anotaciones, nota, plan.
  Las seis decisiones del mockup: «crítico crónico, en VM prolongada» desde 21 días de VM · «en rango de
  protección pulmonar» solo con ml/kg ≤ 8, Ppl ≤ 30 y ΔP ≤ 15 · GCS solo el total · antes de extubar la
  consolidación se narra «weaning» · el encabezado se queda · secreciones +/++/+++. KTM y PVE no realizadas por
  lo mismo van en una frase; la reintubación del turno saca la fase. 🪤 El texto del SERVIDOR
  (`generarTextoEvolucion`, solo respaldo si el navegador no manda texto) sigue con la redacción de antes.
  Guardia `texto_conciso.js`; las 25 guardias del texto corren con el interruptor apagado y no cambian.
- **Anular desde el RCE** (coordinación): «Anular» junto al ✎ en la lista de eventos; `COORD_CORREGIR_EVENTO`
  con `anular:true` marca la copia y deja una marca que Kaptus recoge como `ANULACION_EVENTO` (`origen:"RCE"`,
  no se devuelve). La casilla sigue siendo solo para corroborar: sacar un evento de las cifras es de
  coordinación (regla de Diego del 26-nov). kaptus_enlace §20.
- **Resumen para confirmar** (mockup A): cada bloque del modal en grilla lleva su etiqueta de origen
  (`_e2Origen`): «Celular HH:MM», «Corregido aquí» (cambio a mano —evento confiable— de un campo
  `desde-kaptus`) o «Falta» (plan vacío). evolucion_grilla.
- 🔴 **NO se programó el botón «Dictar» de Chrome en el PC** pese al «apruebo todo»: manda el audio clínico a
  Google, y eso pide aprobación institucional (Ley 19.628), no un visto bueno general. En el PC dicta Windows+H;
  en el celular, el micrófono del teclado.
- Sin columnas nuevas. RCE: index + servicios + api + esquema (solo la semilla de CONFIG; no hace falta
  `crearORepararEstructura()`). Kaptus: los dos.

## 7.15 · noveno ajuste del 26/28-nov-2026 — corregir la hora de eventos, notas al recibir, I:E y pendientes

- **Ajuste del tubo ya no pide monitorización** (Kaptus `TIPOS_CON_CONTROL` / `CON_CONTROL`). HME, TrachCare y
  HEPA ya no la pedían; queda probado.
- **Coordinación corrige la HORA de cualquier evento**, en el RCE (✎ en la lista de eventos del modal, solo con
  sesión 🔐; `COORD_CORREGIR_EVENTO` exige la sesión en el servidor) o en el celular («Corregir hora» junto a
  «Anular»). Todo de solo agregar: evento `CORRECCION_EVENTO` en Kaptus y fila CORRECCION oculta en
  KAPTUS_EVENTOS; la copia del RCE toma la hora nueva y guarda `_horaOriginal`. Kaptus aplica la última
  corrección en `sinAnulados` → prono, VM y filtros recalculan. Lo corregido en el RCE lo recoge el servidor de
  Kaptus en `leer()` (`traerCorreccionesRce_`, como mucho 1 vez/min, cursor `RCE_CORR_DESDE`) y entra como un
  evento más; no se le devuelve al RCE (`origen: "RCE"`).
- **Notas de quien recibe** en la tarjeta de la Entrega (`NOTA_ENTREGA`, últimas 14 h, sin cifras, no va al RCE;
  el médico solo las lee).
- **I:E**: «1 :» grande al lado de la casilla; se prellena del control anterior si FR, Vt, flujo, TI (y presión
  en PCV) son los mismos (`ieDelAnterior`); si después cambian, el que puso la app se borra.
- **Canasta**: sin tachado en la ficha para ALMA. **Rehabilitación** no desaparece de la grilla: de noche, con BNM
  o AET IIIC dice el motivo (`_ktmMotivoVer`).
- **Texto** (servidor y cliente): «A la espera de pabellón» (toda fase «Espera de …»), sin «(día ?)» cuando falta
  el dato, y los fármacos entre paréntesis después del SAS (adiós «con SAS 3 con fentanilo»).
- 🪤 El «control en grande» del e2e mide el alto de la ficha para ALMA: cambiar el botón por un div le sumó 2 px
  en 360×640. Se arregló con `overflow:hidden` en `.fa-par`.
- Sin esquema. RCE: index + servicios + api + dominio. Kaptus: los dos.

## 7.15 · octavo ajuste del 26-nov-2026 — la historia se escribe (o dicta) desde el celular

- Diego: «no me refiero a escribir la evolución, me refiero a escribir el ingreso, la historia clínica» y
  «se puede dictar en cualquier momento; de hecho es mejor después, porque uno está preocupado más de
  controlar que de la historia».
- Kaptus: en la Entrega, la cara de atrás de cada tarjeta trae «Escribir o dictar la historia» / «Editar
  historia» (el médico no lo ve). El dictado es el micrófono del teclado del teléfono: no hay botón propio ni
  audio que pase por nosotros. Tope 1000 letras.
- Viaja `guardarHistoria` → Codigo.gs `historiaHaciaRce` (borra RUT, no guarda nada) → RCE
  `kaptusGuardarHistoria`, que usa el MISMO `guardarHistoriaEntrega` del PC (candado, tope, limpieza de
  nombre y RUT). Manda la última que se guarda, venga de donde venga; un texto vacío NO borra.
- Guardias: `kaptus_enlace.js` §18 y e2e de Kaptus (escribir, no gira la tarjeta, médico sin botón).
- Sin esquema. Se pega **servicios** del RCE y los dos de Kaptus.

## 7.15 · séptimo ajuste del 25-nov-2026 — la dotación sale de la hoja y «mis camas» de Kaptus pinta el reparto

- **Escarlett no aparecía** («ya agregué el correo y su nombre a usuarios»). Dos causas: «usuarios» es la hoja
  de KAPTUS, no la del RCE; y aunque la hubiera puesto en KINESIOLOGOS, **la lista de firmas del RCE vivía escrita
  en el index** (`Turnos.ROSTER`) y la hoja no la tocaba. Ahora GET_BOOT trae `equipo` (`equipoDeLaHoja()`: firma,
  nombre, tratamiento, apoyo, activo — sin correos ni cumpleaños) y `Turnos.rosterAplicar` lo suma a la lista
  del index: la hoja manda en nombre, ACTIVO=FALSE saca, sin dotación queda la lista de siempre.
  🔴 Para que alguien aparezca: fila en **KINESIOLOGOS del RCE** con FIRMA y ACTIVO=TRUE (y EMAIL, para que lo que
  anote en Kaptus salga con su firma).
- **Mis camas** (Diego: «si yo selecciono mis camas en Kaptus, debería seleccionar mis camas en RCE»). Al elegir
  camas (y al ingresar una desde el celular) Kaptus avisa `misCamas` → RCE `kaptusMisCamas`: en el turno lógico en
  curso suma la firma al equipo, le quita las que soltó y le da las elegidas (manda la última elección; tope 6
  firmas). El tablero del RCE relee el reparto cada minuto sin pisar lo que se acaba de pintar a mano (15 s).
  Firma por correo y, si no, por iniciales; una firma que no existe no pinta nada.
- Guardias: `dotacion_hoja.js` (nueva) y `kaptus_enlace.js` §17. El simulador aprendió `getKeys`.
- Sin esquema. Se pegan **index, servicios y api** del RCE y los dos de Kaptus.

## 7.15 · sexto ajuste del 25-nov-2026 — modal en el orden de Diego, bombas y eventos al costado

- **Orden** (Diego): arriba **Fase + AET**; Neuro y sedación | Hemodinamia; **Vía aérea | Ventilación**
  (la posición pasa a Ventilación); **Terapia respiratoria | Rehabilitación** (IMT/EMS adentro);
  **Pendientes y plan**. A la **izquierda**, los **eventos del turno** del celular con hora y casilla para
  corroborar, y debajo «Agregar evento» (los no derivables: imagen, pabellón, procedimiento, RCP, otro).
- **Hemodinamia**: FC, PA (PAS/PAD) y PAM como **números** (HEMO_FC ya no es «Eucárdico…»: no lo leía
  nadie; HEMO_PA guarda «PAS/PAD (PAM)»). Meta PAM abierta (vacía = sin meta). Arritmia en **lista**.
  Sin «multi-DVA / cuántas»: el celular manda las **bombas con su dosis** (`KAP_DVA_DETALLE`,
  `KAP_SED_DETALLE`) y el nivel del semáforo (`KAP_DVA_NIVEL`); dosis alta sugiere «Inestable».
  🪤 Las infusiones **no se juntan** entre controles del turno: valen las del ÚLTIMO (si ahí ya no
  está, se suspendió). Los dos motores narran «PA x/y (PAM z) mmHg, FC n lpm».
- **Meta SAS** fuera de la vista (importa el SAS actual).
- **Anular eventos del celular**: acción `ANULACION` marca el evento de KAPTUS_EVENTOS «anulado»
  (la sábana y el prellenado ya los ignoraban). **Ubicar equipos sin paciente**: `ubicarEquipos`
  (cama libre, bodega, EQUIPOS, préstamo). Guardia `kaptus_enlace` §15–16.

## 7.15 · quinto ajuste del 25-nov-2026 — ficha fuera, detalle de vía aérea desplegable, inventario para Kaptus

- **Ficha fuera del formulario** (Diego: «déjalo solo en la tarjeta de la cama»): fuera de un ingreso se
  esconden la fila de la ficha y los días; los días pasan a **relojes** arriba (`_e2Relojes`, los mismos
  campos de siempre). Identificación: el ✏️ de la tarjeta; escalas: la franja; fechas: Coordinación.
- **Detalle de vía aérea desplegable** («se cliquea y se despliega sin correr nada»): `#fcResp` es un
  panel que se abre ENCIMA (botón en «Paciente y vía aérea», al anunciar un evento, o cuando el guardado
  lleva a un campo de adentro: `focus`/`scrollIntoView` envueltos). 🪤 Cerrado NO puede ser
  `display:none`: las validaciones preguntan `offsetParent` y se saltaban el motivo de la PVE
  (`pve_otra_pantalla` lo cazó). Cerrado queda armado fuera de la pantalla. La **posición** (prono con sus
  horas) sale del panel al bloque de vía aérea: `prono_horas_a_la_vista` exige verla sin abrir nada.
- **Inventario para Kaptus** (`kaptusInventarioEquipos`, acción `inventarioEquipos` con la llave del
  enlace): la sala del celular elige los equipos reales. Causa del «no puedo guardar los VM»: el RCE
  descartaba los nombres del catálogo de Kaptus que no existen en VENTILADORES. Guardia `kaptus_enlace` §14.

## 7.15 · cuarto ajuste del 25-nov-2026 — el modal REDISEÑADO (vista #evo2)

Diego vio la grilla y dijo «no me gusta cómo se ve; rediséñalo más que adaptar lo que está; el tour del
costado izquierdo sácalo». Ahora `_evo2Armar()` arma una vista nueva (`#evo2`, solo en PC) con bloques
propios y títulos sin emoji: Paciente y vía aérea · Neuro y sedación | Hemodinamia · (UPOT | Neurología)
· Eventos y procedimientos de vía aérea · Ventilación · Secreciones y KTR | IMT y EMS · Rehabilitación ·
Eventos del turno · Cierre del turno. Los controles de siempre se MUDAN adentro con su id (así reglas,
cascadas, prellenado del celular y guardado no cambian); el estilo los lleva a cuadrícula pareja.
El riel «Secciones» se esconde. 🪤 La ventilación se mudó a su propio bloque y `via_aerea_previo` cazó
que la TQT quedaba DESPUÉS del módulo ventilatorio (regla de la v5.1): los eventos de vía aérea van
antes. En el celular (≤740 px) no se arma: queda su acordeón. `rendimiento.js` está rojo a esta hora
también sin estos cambios (depende del reloj), anotado para revisarlo aparte.

## 7.15 · tercer ajuste del 25-nov-2026 — el modal de evolución en grilla

Diego: «todavía no se ve en grilla». El modal ya tenía dos columnas largas (`.sp-2col`); con
`CONFIG.EVOLUCION_GRILLA` (TRUE por defecto, FALSE vuelve al de antes sin pegar nada) las columnas se
deshacen (`display:contents`) y las tarjetas van de a dos en grilla: Sedación | Hemodinamia, UPOT |
Neurología, y a lo ancho General, Respiratorio, Eventos, Rehabilitación e IMT/EMS. La **auscultación
se esconde** («elimina auscultación») y en un turno nuevo NO se arrastra del anterior: escondida, nadie
la miró hoy y el texto la habría narrado igual. Es solo presentación: ningún campo sale del
formulario. Guardia `evolucion_grilla.js` (fija SHIFT='Dia': de noche la rehabilitación se esconde).
Pendiente del mockup: los renglones compactos por bloque y el cierre en 3 cajas.

## 7.15 · segundo ajuste del 25-nov-2026 — firma de Kaptus e historia

- **«¿Por qué la sábana dice KAPTUS y no mi nombre?»**: el RCE busca el correo de Kaptus en
  `KINESIOLOGOS.EMAIL`, que nació vacío en la semilla. Ahora el servidor de Kaptus manda además la
  firma por iniciales de su dotación (nombre + dos apellidos: DMV) y el RCE la usa **solo si existe**
  en KINESIOLOGOS (`_kaptusFirmaDe`). 🪤 Tres firmas del RCE no calzan con el nombre de Kaptus (MVA,
  ACR, RC): para esas hay que escribir el correo en la planilla. Lo ya guardado como KAPTUS no se
  corrige (la fila no guardó el correo).
- **Historia**: tope a **1000 letras** (Diego). 🪤 El contador decía 6000 pero `historiaGuardar` seguía
  cortando en 600: era lo que él veía. Y **la firma no se pide**: queda la del colega asignado a la
  cama en el turno (`Turnos.firmaDeCama`), si no la del formulario o la última usada en ese PC.
- Escarlett Tabilo entra al equipo: es una fila en KINESIOLOGOS (dato de la planilla, no del código).

## 7.15 · ajuste del 25-nov-2026 — la evolución toma del celular todo lo que se anotó en el turno

Diego fijó la regla: **«todo debería venir del celular; si no viene es porque no se anotó»**, y el
PC es el momento de completarlo. Se revisó qué faltaba en el puente y se cerró:

- **De cada dato, el último anotado en el turno** (`obtenerEvoTurno`): antes viajaba solo el último
  control. «Como parte del monitoreo basta con que se rellene 1 vez por turno»: la secreción de las
  08:00 sigue valiendo aunque el control de las 10:40 no la traiga.
- **Sedación**: el celular manda `SED_TIPO` («Sin sedación» / «Escalón N» con el más alto / «Fuera de
  escalón» si hay dosis libre) y `SED_FARMACOS` con los nombres de los botones del RCE (lorazepam no
  existe allá y no se manda). Le importa más el SAS actual que la meta: la meta no se pide.
- **PA y FC**: `HEMO_PA` (columna que estaba sin uso desde la v2) guarda «PAS/PAD (PAM)»; campo nuevo
  `fPA` junto a FC. La FC del celular elige Bradi/Eu/Taquicárdico. Los dos motores narran «PA 118/66
  (PAM 83) mmHg» tras la HDN.
- **Cantidad de secreción**: escasa/moderada/abundante = +/++/+++.
- **KTM con EMS, IMT y CAM-ICU** desde los eventos: CAM-ICU pasó a ser **evaluación** en Kaptus (pestaña
  «Delirio», los 4 rasgos), IMT es evento, EMS va dentro del evento KTM.
- **DVA**: sin anotar en el celular = no tiene (decisión de Diego). Se queda como estaba.
- **Auscultación**: Diego la saca del rediseño del modal (queda secreción y cantidad). No se tocó el
  formulario actual: se aplica cuando se programe el modal nuevo.
- Sin columnas nuevas (EVOLUCIONES sigue en 396). Guardias: `evolucion_desde_kaptus` §1 y §6,
  `hemodinamia_se_pide`.

## v7.12 → v7.15 (22/23-nov-2026) — RCE by Kaptus: enlace inmediato, historia para la entrega, sábana rápida y RCE más sobrio

Rama `enlace-kaptus`, sin publicar. Enlace probado por Diego en su copia: `probarEnlaceRce()` → «listo».

- **7.12 · Enlace inmediato.** `desdeKaptus` (svc_kaptus): el servidor de Kaptus reenvía cada control y evento al
  guardarse. Llave `KAPTUS_SERVIDOR_TOKEN` (la genera `kaptusGenerarLlaveEnlace()`), interruptor
  `CONFIG.KAPTUS_ENLACE_ACTIVO`. La cama decide el episodio; firma por `KINESIOLOGOS.EMAIL`. Hoja `KAPTUS_EVENTOS`.
  Eventos libres de Kaptus llegan como `NOTA`.
- **7.13 · Historia para la entrega.** CAMAS_ESTADO suma `HISTORIA_ENTREGA/FIRMA/FECHA` (al final). Botón 📝 en la
  tarjeta; ≤600 letras; el servidor cambia nombre y RUT por «Paciente»; aviso si trae dirección, teléfono, familiar,
  previsión o ficha. Viaja con el traslado y se borra al egreso. Puerta `historiasEntrega` para Kaptus (que no la
  guarda). Diego descartó guardarla en un PC del hospital: no se alcanza desde Google ni es más anónimo.
- **7.14 · Sábana rápida.** 🔑 Por qué Kaptus Estación vuela: baja los datos una vez y no vuelve a preguntar. El RCE
  hacía 6 lecturas de hoja por cada cambio de cama. `GET_HISTORIAL_UNIDAD` trae a todos los pacientes en cama en un
  viaje (evoluciones en columnas) y el navegador lo guarda en memoria (`_HU`): cambiar de cama no sale a Google.
  `medirHistorial()` para medir en la planilla real. 🪤 CTAF mostraba solo FR/SpO₂/UMA: el modo pasó de «OAF/CTAF» a
  «CTAF» en ago-2026 y nadie actualizó las listas — guardia `ctaf_campos.js`. Evento `TRASLADO` de Kaptus mueve al
  paciente en el RCE antes de procesar los controles que vienen detrás.
- **7.15 · RCE sobrio (pedido de Diego del 23-nov).** Historial = solo Sábana (24 h por defecto · Estadía · Por turno),
  barra arriba y abajo, arrastre con el mouse, ⚠ fuera de rango (rangos de Diego: FC<50/>120, PAM<65, SpO₂<90,
  FR>30, FiO₂>60, PEEP>12, Pplat>30, ΔP>15, Tobin>105), Imprimir = 24 h + eventos de la estadía. Registro: Documentos,
  Listado de pacientes (censo fresco) y Hojas del día. Entrega sin selección, con el turno LÓGICO. Ventiladores solo
  tablero. Tarjeta sin ECF/Barthel/Charlson. Fuera mascota, festividades y tutorial (CSS + funciones en no-op; el
  código queda). Formulario: fase como lista desplegable, pendiente en texto libre (viaja al celular con el plan), sin
  Nota del turno, «Eventos del turno», KTR = mayor entre controles de Kaptus del turno y lo anotado. ✏️ de la tarjeta
  abre solo la identificación (`GUARDAR_IDENTIFICACION`). Camas de prueba 19/20 = «Cama de prueba 1/2».
  Archivados se queda como pestaña (Diego lo consulta con el equipo).
- Guardias retiradas con razón: `equipos_lista_ui` (la lista/ronda pasa al celular), `fiestas_patrias` y `tutorial`
  (funciones apagadas). Ajustadas: `sabana`, `hoja_uci` (pinta la hoja directo: sus lectores HJ_F siguen vivos en la
  Sábana), `episodio_turno`, `lista_y_filtros`, `nota_synapse_cumple`, `reporte_colega`, `rendimiento`,
  `regresion_ui`, `ficha_y_antes`. Batería: 146 verdes, las mismas 6 rojas previas.
- **7.15 · Ronda de equipos desde el celular (23-nov).** Kaptus manda dos eventos nuevos: `FILTRO` (la fecha
  que se VE en la etiqueta: `{k:'hme'|'tc'|'hepa', fecha}`) y `RONDA` (cama revisada, con los hallazgos). El RCE los
  aplica ANTES del candado de Pulse, como los traslados y los equipos: `equipoFiltroFecha` con `origen:'kaptus'`
  (manda la última edición, el sello `DISP_EDIT_JSON` dice de dónde vino) y `equipoCheck` (la cama queda revisada en
  `CHECK_EQUIPOS` con la firma de quien pasó la ronda). Cada uno va en su `try`: una cama de prueba fuera de
  `NUM_CAMAS` o un dato raro no tumba el lote. Guardia `kaptus_enlace.js` §10. Solo cambia `servicios`.
- **7.15 · Sin navegar fechas ni turnos (23-nov, Diego: «al ver la sábana entendemos cuánto tiempo ha
  pasado… si queremos ver qué paciente estaba tal fecha está Registro»).** La barra muestra el turno
  vigente (`#turnoTxt`) y cambia sola con el reloj. ◀ ▶, la fecha y el interruptor Día/Noche quedan
  ESCONDIDOS en la página, no borrados: medio index lee `gDate` y `SHIFT`. 🪤 Costo dicho a Diego: ya
  no se puede escribir a mano la evolución de un turno ya cerrado (el «registro atrasado» del
  interruptor). Se devuelve quitando la clase `hidden`. Guardia `movil.js` adaptada.
- **7.15 · Lo que Kaptus registró ANTES del enlace no llegaba a la sábana (23-nov).** El servidor de
  Kaptus reenvía solo lo que se sube después de encender el enlace. Ahora cada celular manda, una
  sola vez, los controles y eventos de los pacientes en cama marcados `relleno:true`. El RCE los
  GUARDA y no los APLICA: lo marcado como relleno, o un id que ya está en `KAPTUS_CONTROLES` o
  `KAPTUS_EVENTOS`, no mueve camas, equipos ni filtros (repetir un traslado viejo movería al paciente
  de nuevo). Traslados, equipos, filtros y rondas viejos ni siquiera viajan en el relleno. Guardia
  `kaptus_enlace.js` §11.
- **7.15 · Caché de la sábana en el navegador (23-nov).** `medirHistorial()` en la unidad: 18 camas,
  4,8 s promedio por paciente (casi 4 s aunque tenga 2 evoluciones: lo caro es abrir las hojas),
  unidad completa 7 s y 2 MB, pagados en CADA apertura porque `_HU` vivía en la memoria de la
  pestaña. Se ofreció la caché en Google (CacheService, nada en el PC); Diego eligió el navegador.
  La respuesta de `GET_HISTORIAL_UNIDAD` se guarda tal cual en IndexedDB (`rce-cache`/`historial`)
  con el día calendario; al arrancar se usa si es del MISMO día y por detrás llega la fresca. 🔒 Dura UN
  DÍA y vence a las 00:00 (Diego, 23-nov: «de noche los computadores con internet corren más
  rápido»; primero había quedado hasta el cambio de turno): otro día ⇒ se borra sin usarse, y con el
  RCE abierto un reloj de un minuto la borra al pasar la medianoche.
- **7.15 · Suspensión de sedación y de BNM, automáticas (23-nov, Diego: «que sea automático cuando
  se guarda el control»).** Las decide Kaptus al guardar: compara el control con el VIGENTE anterior
  del episodio (los corregidos los reemplaza su corrección); si antes había sedantes y ahora
  ninguno ⇒ `SUSPENSION_SEDACION` (con los fármacos), si antes había BNM y ahora no ⇒ `FIN_BNM`.
  Bajar la dosis o cambiar de sedante no es suspensión, y una corrección no genera nada. El RCE solo
  tenía que conocer los dos códigos (`KAPTUS_EVENTOS` y `_SAB_EV_KAPTUS`): sin eso los rechazaba
  como `EVENTO_DESCONOCIDO`. Guardia `kaptus_enlace.js` §12.
  · Mismo día, Diego: «puede ser lo mismo con las DVA» ⇒ `SUSPENSION_DVA` con vasopresores E inótropos
  (como ya los agrupa `dvaDe` del texto de Kaptus). En el texto de la evolución NO se narra como
  evento: la línea de hemodinamia ya dice «se suspende noradrenalina durante el turno».
- **7.15 · La evolución del RCE se alimenta del celular (23-nov, Diego: «en la evolución deberían
  cambiarse igual los valores para que el texto esté actualizado»; eligió «automático»).** Hasta
  aquí los controles de Kaptus solo llenaban la sábana: el formulario replicaba el turno anterior y
  el texto salía con esos valores. Ahora `GET_EVO_TURNO` manda `kaptus` = el ÚLTIMO control vigente
  de Kaptus del turno, y `_kaptusAlFormulario` lo carga encima de la réplica: parámetros, FiO2,
  SpO2, GCS, SAS, secreciones (si el valor existe tal cual en la lista) y «Sin requerimientos» de
  DVA cuando el celular no trae ninguna (la dosis no la sabe). Cada campo queda `.desde-kaptus`
  (verde, con la hora). 🔒 Vía aérea y soporte NO (cambian solo con su evento); el modo solo con la
  misma vía aérea y soporte. Turno ya guardado: no se pisa, aparece «📱 Actualizar con el celular».
  🪤 Los parámetros son `type=number`: el decimal va con PUNTO aunque la planilla guarde coma.
  Se carga ANTES de `_snapIniEstado`, para que las cascadas no lo tomen como cambio. Guardia
  `evolucion_desde_kaptus.js`.
  · Mismo día, Diego: «debe sincronizar a la vía aérea actual… generalmente irá adelante siempre
  [Kaptus]… hay que dar la opción de modificarlo en el RCE». Se dio vuelta el 🔒 de arriba: la vía
  aérea y el soporte del celular MANDAN, pero se aplican DESPUÉS de la foto de llegada y por la
  puerta de la 7.00 — el evento de vía aérea que el celular registró en el turno (`kaptus.eventosVA`,
  con su código) se ANUNCIA en «¿Qué pasó hoy con la vía aérea?» (`setEventoVA`), que desbloquea
  la vía aérea y abre su bloque. El RCE sigue exigiendo el detalle (PVE o tipo de extubación) antes
  de guardar: así `EXT_OCURRIO` y los relojes no se pierden. Sin evento en el celular la vía aérea
  NO se mueve (línea fina 7.00) y el encabezado lo avisa. 🪤 El CNAF del RCE es soporte
  «Oxigenoterapia/OAF» + modo «CNAF», no soporte «CNAF».
- **7.15 · Nombre y edad al celular, y perfil «Médico UCI» (24-nov).** Diego: «dejemos que todos vean
  el nombre por mientras… luego lo adaptamos a privacidad porque no está funcionando como debería»;
  el médico ve nombre y edad. `kaptusHistoriasEntrega` devuelve además `pacientes:[{cama, nombre,
  edad}]` de las camas ocupadas pedidas. NUNCA el RUT; la historia sigue anonimizada aparte. El
  servidor de Kaptus los pasa sin guardarlos y el teléfono los tiene solo en memoria. Interruptor
  `CONFIG.KAPTUS_NOMBRES_CELULAR` (TRUE por defecto en el código; FALSE = solo cama, sin pegar
  nada). El perfil médico vive en Kaptus (rol MEDICO en la hoja `usuarios`); el RCE no cambia por
  él. 🔴 A los médicos NO se les pasa el enlace del RCE: no pide clave. Guardia
  `historia_entrega.js` §3 adaptada.
- **7.15 · Historia de la entrega sin tope de 600 (24-nov, Diego: «se hace muy corto»).**
  `HISTORIA_MAX` = 6000, solo como resguardo ante un documento pegado entero; el contador ya no
  muestra un límite. En el celular, una historia larga se desplaza dentro de su recuadro.
- **Reglas de filtros dictadas por Diego (24-nov), ANOTADAS y SIN programar (está leyendo la
  propuesta):** HEPA es del VENTILADOR (rama espiratoria): sin ventilador en uso, o desvinculado,
  no hay HEPA. PB 840, PB 980 y AVEA usan uno por estadía (`HEPA_FIJO_EQUIPOS`); el resto, 72 h.
  HME = humidificación pasiva, 48 h, con TOT o TQT ventilado o no; con humidificación activa (MR850,
  o CTAF = Airvo 2 por TQT) no hay HME. TrachCare 72 h siempre con vía aérea artificial. Día 0 al
  ingresar o al instalar la vía aérea; botón «Cambiar» con fecha ESCRITA A MANO. 🔑 La fecha de la
  etiqueta corta a las 20:00 (de 20:00 a 19:59 va la fecha del día siguiente); el turno del RCE
  sigue a las 21:00 a propósito (margen para terminar de evolucionar) — son dos relojes distintos.
- **7.15 · Prellenado de los eventos del celular en la evolución (24-nov, Diego: «completo el registro
  y los eventos en mi celular, voy al RCE, abro la evolución y ya va a estar completado»).**
  `GET_EVO_TURNO` manda `kaptus.eventos` = TODOS los eventos de Kaptus del turno con su detalle.
  `_kaptusEventosAlFormulario` llena el bloque PVE · extubación · reintubación como si el colega
  hiciera los clics: PVE sí/no, superada/fracasada, superada sin extubar con su razón, extubación con
  su hora, sin PVE con su tipo (sin protocolo / autoextubación / accidental) y su motivo, PVE no
  realizada con su razón, y reintubación con hora y motivo (sin el cuadro de confirmación: ya la
  confirmó quien la registró). Reglas: si hay dos del mismo tipo manda el ÚLTIMO (Diego: «difícil
  que pase, pero se tomaría lo último»); NADA se pisa (con la PVE ya declarada, el celular no toca el
  bloque); se aplica DESPUÉS de `_snapIniEstado`, así que el guardado sigue exigiendo lo que el
  celular no sabe (modo de la PE, detalle de «Otra»…). 🪤 Los motivos de extubación sin PVE no
  calzan: Kaptus tiene AET y ventilación domiciliaria, que el RCE no tiene (van como «Otro» con el
  texto) y el RCE tiene «Post pabellón» y «Dependiente de presión positiva», que Kaptus no tiene.
  🔑 Sin duplicados: la extubación cuenta UNA vez, por la evolución del RCE (`EXT_OCURRIO`); la de
  `KAPTUS_EVENTOS` no suma a cifras mientras `KAPTUS_EVENTOS_OFICIALES` sea FALSE. Si algún día se
  enciende, hay que deduplicar antes. Guardia `evolucion_desde_kaptus.js` §5.
- **7.15 · Valores imposibles fuera de la sábana (24-nov, Diego: «una colega puso el volumen
  corriente en la frecuencia… Vt 26»).** Kaptus ya no deja guardar un valor fuera de rango; el RCE
  (`_KAPTUS_RANGOS` en `_kaptusLimpiarDatos`) es la segunda red para un celular con versión vieja:
  el dato imposible no entra, el resto del control sí. Guardia `kaptus_enlace.js` §13.
- **7.15 · Dos acuerdos de KINE-RCE-NEXT traídos al RCE (25-nov, Diego: «parte con eso»).**
  ① **Razones de «PVE no realizada» = Protocolo de Destete, en dos niveles** (acuerdo 2.5 de NEXT):
  «No aplica el protocolo» (AET · VMI menor a 24 horas · VM domiciliaria, vale el episodio) y
  «Criterio de la evaluación diaria» (8 razones, vale hoy), más «Otra» con motivo. Misma lista y
  mismos textos en Kaptus (`RAZONES_PVE_NO_REALIZADA_GRUPOS`). Las razones viejas quedan en las filas
  guardadas y en la estadística (se agrupa por texto); el formulario no las recarga al reabrir.
  Salieron de la pantalla: «Sin condiciones ventilatorias», «Sedación profunda / BNM», «Compromiso
  de conciencia», «Secreciones abundantes», «Indicación médica de mantener soporte» y «Procedimiento
  o pabellón programado» (van por «Otra» si hacen falta). Los motivos de extubación SIN PVE se
  unificaron SUMANDO, sin quitar: el RCE ganó AET y VM domiciliaria; Kaptus ganó «Dependiente de
  presión positiva» y «Post pabellón». Guardias `pve_otra_motivo`, `pve_otra_pantalla` y `v42`
  actualizadas con la razón escrita.
  ② **La hemodinamia se pide; ya no se afirma sola** (acuerdo 6.1 de NEXT): `fHEst` y `fDVA` nacen
  vacíos, `guardar()` los exige como la firma y el aviso lleva al campo; los DOS motores de texto
  dejaron de usar «Estable» por defecto (sin estado no hay línea de HDN). 16 guardias que guardaban
  sin hemodinamia la llenan ahora junto a la firma. Guardia nueva `hemodinamia_se_pide.js` (vista
  roja contra el código viejo). Si el navegador no deja guardar, todo sigue como antes. Guardia `historial_cache.js`.

## v7.11-sabana-kaptus (18-nov-2026) — enlace RCE Kaptus: la puerta de Manuel, la subida de controles y la Sábana

Rama `enlace-kaptus`, salida de `modal-sin-filtros` (trae la 7.10). Sin publicar: Diego la prueba primero.

- **Etapa 1 de Manuel, traída de `rce-kine-unificado`** sin cambios: `svc_pulse.gs` (puerta `doPost`: login con PIN por funcionario, lectura de camas), `COORD_PIN_RESTABLECER`, columnas `PIN_*` al final de KINESIOLOGOS y `CONFIG.PULSE_ACTIVO` (nace FALSE: la puerta responde «PUERTA_CERRADA» y el RCE queda igual). Guardia `pulse_lectura.js` (de Manuel).
- **Etapa 2: `subirControles`** (`svc_kaptus.gs`). Hoja nueva `KAPTUS_CONTROLES`, una fila por control con el ID del teléfono (reintentar no duplica; solo el autor reemplaza). El turno sale de la HORA DE TOMA. Una hora de gracia tras el corte, solo para lo tomado antes del corte (Diego, 17-nov). Lista cerrada de datos con los nombres de EVOLUCIONES (+ `KAP_FC`, `KAP_PAS/PAD/PAM`, que el RCE no guarda como valor); un RUT se vacía. Episodio distinto al de la cama ⇒ `ESTADO='revisar'`. No toca EVOLUCIONES ni CAMAS_ESTADO ni ninguna cifra. Guardia `kaptus_subida.js`.
- **La Sábana** (pestaña del Historial + botón 🗒️ en la tarjeta de la cama). Decisiones de Diego del 18-nov: flechas ← → por TODAS las camas ocupadas; la evolución del RCE se muestra SIEMPRE, con «editar» que la abre (un turno pasado viaja la vista a ese día, como el ◀ ▶); rango Turno / 24 h / Estadía. Las filas usan los lectores de `HJ_F` (Hoja UCI): un dato, una regla. Sin Kaptus, una columna por evolución. Guardia `sabana.js`.
- 🪤 `localeCompare` ordena la puntuación ANTES de los dígitos: la evolución («~») quedaba primera. Se compara por código.
- 🪤 `hoja_uci.js` fijaba «Resumen es la primera pestaña»; ahora la primera es la Sábana y ⏱️ sigue abriendo en Resumen.
- **Pendiente**: la franja dentro del modal («Traer último control» / «Traer resumen del turno») y, del lado de Kaptus, mandar los controles con este contrato.
- Se pegan: index (cohete) + servicios + api + esquema + webapp + mantenimiento, y `crearORepararEstructura()`.

## v7.10-modal-sin-filtros (18-nov-2026) — la tarjeta de filtros sale del modal y queda reservada

**Pedido de Diego:** «saca la hoja de filtros completa… déjala reservada; después la agregamos en otro lado». La tarjeta 🧰 Dispositivos (HME, HEPA, Trach Care y humidificación activa) ya no se ve en el modal de evolución.

- **Solo pantalla.** La clase `reservada` (`display:none!important`) la esconde siempre; la lógica de «aplica / no aplica» sigue corriendo y las casillas siguen en el HTML, así que el guardado manda las mismas fechas, el fechado automático al conectar a VM sigue y la hoja impresa, la campana y «Cambios de esta noche» no cambian. Las fechas se editan en Ventiladores → lista.
- 🪤 **La humidificación activa queda sin puerta en pantalla**: conserva el valor heredado de la cama, pero nadie puede marcarla ni desmarcarla hasta que la tarjeta vuelva a algún lado. Se le avisó a Diego.
- Devolverla = quitar `reservada` del `div#fcDisp`. Guardia `filtros_reservados.js`.
- Solo index (cohete). Sin esquema.

## Publicación 7.09 (4-nov-2026) — Versión 66 en la implementación que usa el equipo

Manuel: «haz el deploy en appscript, quiero verlo». Desde `main` (bd88b6c, PR #12):
- **Respaldo previo**: los 14 modelos del editor se copiaron fuera del repo (el editor estaba en 7.05). Además se corrió `backupDiario()` → `RCE_KINE_backup_2026-11-04_16-12`. Avisó «ID de carpeta guardado inválido, creando nueva»: puede que el respaldo diario no estuviera corriendo (R3). Sin verificar.
- **Pegado** por servidor local + `fetch` + `setValue()`: index (2.393.453), servicios (590.707), api (22.499), esquema (63.711) y mantenimiento (103.022) caracteres UTF-16, con editor = archivo en los cinco.
- `crearORepararEstructura()`: «Todas las hojas existían». `cuadrarEncabezados()`: las 28 hojas «ya estaba cuadrada», `testEsquema: []`.
- 🪤 **Había DOS implementaciones web.** La documentada (`AKfycbxMKE6…`) estaba en la V58, con el sello 6.22. La 7.05 se había publicado el 29-oct en una implementación NUEVA (`AKfycbzVAFt…`, V65), y por esa entra el equipo. Se publicó solo en ella → **Versión 66**, y la vieja quedó sin tocar. Moraleja: antes de publicar, pedir con `curl` el `/exec` de CADA implementación activa; el sello del editor no dice dónde está el equipo.
- El clic final de «Implementar» lo dio Manuel: el modo auto lo bloquea («Production Deploy»).

## v7.09-ventiladores-y-piel (4-nov-2026) — la rama de ventiladores se une a develop

Manuel: «Fusionar ventiladores». El editor de Apps Script tiene pegado el código
de `ventiladores-por-cama` (3 commits sobre `0c6d338`, la base 7.04: hoja de
entrega en el teléfono, inventario real y capnógrafos de las camas 5 y 16), que
nunca llegó a `develop`/`main`. `develop` traía por su lado 7.06 desegreso, 7.07
ceros clínicos y 7.08 piel Kaironda. Sin unirlas, publicar `develop` habría
BORRADO los ventiladores del editor, y pegar la rama habría dejado fuera las
tres de develop. Rama `feature/fusion-ventiladores-con-develop`, merge
`--no-ff` de `origin/ventiladores-por-cama` sobre `origin/develop`.

**Conflictos y cómo se resolvieron (nada se perdió de ningún lado):**
- **Sello**: las dos ramas usaban números que chocaban — ventiladores se llama
  `7.05`/`7.06-ventiladores-rapido` y develop tiene su propia `7.06` (desegreso).
  Sello único nuevo **`7.09-ventiladores-y-piel`** en el meta, el watchdog
  `[index …]` y `VERSION` del empaquetador.
- `build/checks/aviso_error_al_centro.js`: las dos ramas habían arreglado la
  misma guardia que fijaba «7.04-» literal. Se quedó la de develop (compara el
  meta con `VERSION` del empaquetador): es más estricta que «empieza con 7.».
- `BITACORA.md` y `CLAUDE.md`: se concatenaron los dos lados.
- **Esquema: sin choque.** Develop agrega `DESEGRESO_JSON` al final de
  ARCHIVO_PACIENTES; ventiladores agrega `DISP_EDIT_JSON` al final de
  CAMAS_ESTADO, `EN_USO` al final de VENTILADORES y la hoja `CHECK_EQUIPOS`.
  Hojas distintas, cada una al final. EVOLUCIONES sigue en 396 (`testEsquema`
  sin tocar). La foto del desegreso es la fila completa de CAMAS_ESTADO, así
  que ya incluye `DISP_EDIT_JSON`.
- **NOVEDADES** del buzón: entrada nueva `7.09-ventiladores-y-piel` que cuenta
  la tanda entera que verá el equipo (el `/exec` seguía en una 6.x: el servidor
  solo registra el sello que arranca).
- **Piel Kaironda sobre las pantallas de ventiladores**: revisado con captura
  a 360 px y 1280 px (lista, ronda). Legible; los nombres de equipo siguen en
  monoespaciada a propósito (regla `.eq-*` de ventiladores, más específica que
  el `:where` de la capa). Sin cambios de CSS.
- Espejo `V3 colaborativa/` regenerado (copias + `fusionar_servicios` +
  `empaquetar_cohete`); `paridad_v3` verde.

**Batería:** **146 verdes · 1 roja de 147** (la roja es `panel_no_pisa_datos`,
ruta fija `/home/user/RCE-KINE`, conocida). La primera corrida dio además
`ayuda.js` roja («los 4 pasos siguientes enfocan la tarjeta de práctica: 2»):
verde sola en `develop` y en `ventiladores-por-cama` (worktrees aparte) y verde
3 de 4 veces sola en la fusión ⇒ intermitente por tiempo. La guardia esperaba
400 ms fijos a un anillo con transición y scroll suave; ahora espera a que el
anillo quede quieto (tope 2 s). Misma propiedad, sin depender de la carga. Las
guardias de ventiladores (`equipos_grilla`, `equipos_lista_ui`,
`filtros_ultima_edicion`, `inventario_reconciliar`) verdes. `arranque.js` sobre
el cohete de la entrega: verde.

**Qué se pega** (`node build/que_pegar.js origin/ventiladores-por-cama`, o sea
contra lo que tiene el editor): **index (cohete) + servicios + api + esquema +
mantenimiento**. Después, `crearORepararEstructura()` (crea `DESEGRESO_JSON`;
si los ventiladores aún no la habían corrido, también `CHECK_EQUIPOS`,
`DISP_EDIT_JSON` y `EN_USO`) y luego `cuadrarEncabezados()`. Publicar editando la
implementación EXISTENTE.

## v7.08-piel-kaironda (4-nov-2026) — forma y paleta de Kaironda, «A · Vidrio claro»

Manuel eligió sobre un mockup la variante «A · Vidrio claro» de la forma de
Kaironda; a mitad del trabajo amplió el pedido: «dale los colores de kaironda».
Rama `feature/piel-kaironda-vidrio` (desde `develop` 7.07). **No publicada, sin
fusionar.** Solo cambia `index.html`: **sin cambio de esquema**.

- **Capa apagable**: `html[data-piel="inst"][data-forma="kaironda"]`. El
  arranque pone `data-forma`; quitar ese atributo devuelve la piel San Pablo
  intacta (no se borró ni reescribió ninguna regla suya). Todo el aspecto vive
  dentro de `@media screen`: **la impresión B/N sale idéntica** a la de antes.
- **Paleta Kaironda**: tinta #122C34 (texto, cabecera, texto del botón
  primario), turquesa #14B8A6 (botón primario, foco, pestaña activa), hielo
  #F4F8F7 (fondo), ámbar #F2B544 (filete de la cabecera). `--primary` quedó en
  turquesa OSCURO #0F766E y no en #14B8A6: la app lo usa en decenas de lugares
  como fondo con texto BLANCO, y blanco sobre #14B8A6 da 2,5:1. El turquesa
  claro va donde el texto es tinta (botón primario, «Evolución», guardar).
  `--ok` pasó de #0F8A5F a #1E7B3C (verde pasto) para no confundirse con el
  turquesa. **`--danger`, `--warn` y los chips de alerta no se tocaron.**
- **Forma**: Manrope 400/600/800 incrustada en base64 (woff2, ~120 KB; licencia
  OFL en `licencias/Manrope-OFL.txt`), títulos 800 con tracking negativo,
  microetiquetas 10,5 px/700/.1em, cifras tabulares (fuera Courier en métricas;
  se quedaron en monoespaciada el informe REM y los códigos de fecha, donde la
  columna es la función). Radios 12 / 22 / 6 / 26, sombras de tres capas, botón
  primario turquesa con texto tinta y brillo interior, foco con halo turquesa.
- **Vidrio**: `backdrop-filter` SOLO en la barra de pestañas, la barra de
  guardar del panel, la barra móvil y los diálogos ABIERTOS (`.tlmodal.on`,
  `.uc-ovl.on .uc-card`). El contenedor de cada pestaña es vidrio SIN blur: detrás
  solo hay degradados suaves y desenfocarlos no cambia nada visible. Las luces
  del fondo son un `body::before` fijo (no `background-attachment:fixed`, que
  repinta en cada scroll). Tarjetas de cama, tablas, formularios y hoja UCI
  son blancas y opacas; la carpeta de la cama se conserva (pestaña + hoja
  asomando cuando el turno está evolucionado, ahora en turquesa pálido).
- Respaldos: `@supports not (backdrop-filter)` → fondos sólidos;
  `prefers-reduced-transparency` apaga el vidrio; `prefers-reduced-motion`
  quita el levantado de los botones.

**Medido** (Chromium con CPU ×4 para imitar el PC del hospital, 18 camas, 3
corridas; script fuera del repo): `renderGrid` 20,5 → 22,7 ms promedio; cuadro
de scroll 16,7 → 17,1 ms promedio, p95 18,2 → 18,8 ms. `rendimiento.js` verde
antes y después. Index fuente 1.687.206 → 1.827.966 bytes; cohete de
`V3 colaborativa` 2.140.168 → 2.327.587.

Guardia nueva `piel_kaironda.js` (contraste AA de 18 pares, capa activa por
defecto y apagable, camas y tablas opacas, vidrio solo en contenedores que no se
repiten, respaldo `@supports`, transparencia reducida emulada por CDP,
impresión sin vidrio). `piel.js` ahora mide el cromo institucional con la capa
quitada.

**Trampas que aparecieron**
- 🪤 **Manrope estira la hoja impresa**: la fila del papel oficial mide 14 px y
  con Manrope pasó a 16, y la hoja dejó de caber en una carilla
  (`hoja_registro_dia` lo cazó). Los contenedores imprimibles (`[id$="Print"]`)
  quedan fuera de la regla de la letra.
- 🪤 **Un blur en una clase compartida se multiplica**: `.tlmodal` la usan ~20
  diálogos que viven en el documento con opacidad 0. Con blur en la clase eran
  ~25 capas nuevas; la guardia lo detectó al contar elementos con vidrio que se
  repiten. El blur va solo en el estado abierto.
- 🪤 **Un fondo solo de degradado engaña a las guardias de contraste**:
  `coordinacion_contraste` lee `background-color`, que con un `linear-gradient`
  puro es transparente, y midió el texto del diálogo contra el velo oscuro
  (1:1). Todo vidrio lleva además un color de fondo sólido debajo.
- 🪤 El sello se subió (meta, `[index …]` y `VERSION` del cohete), así que
  `paridad_v3` exigió regenerar el espejo `V3 colaborativa/index.html`.

## v7.07-cero-clinico (2-nov-2026) — un 0 escrito ya no se guarda como vacío

Salió de una prueba con datos ficticios para el control de cabecera: un AutoPEEP
de 0 llegaba vacío a la planilla. Causa: `guardar()` arma 73 campos con
`n=x=>parseFloat(x)||null`, y ese `||` convierte el 0 en null, sin aviso.

- **Se creó `n0` y se aplicó SOLO a 23 campos donde el 0 es clínico**: PEEP, PS,
  EPAP, AutoPEEP, P0.1, ΔPocc, Pmusc (más PEEP/AutoPEEP/PS de los paneles de
  intubación, TQT y reintubación), PIC, PPC, altura de DVE, EB, FED y excursión
  diafragmática. Los otros 50 (VT, FR, FiO₂, pH, grosor de cuádriceps…) siguen
  igual a propósito: ahí un 0 es un error de tipeo, y guardarlo ensuciaría los
  promedios. **La lista la tiene que revisar clínica**; está en la guardia.
- **La hoja UCI también escondía el 0** (`e.X||''`, y su pintor hace
  `f(e)||''`): PEEP, PS, AutoPEEP y FED pasan por `_hj0`, que lo devuelve como
  texto.
- **Sin cambiar, a propósito**: el texto de la evolución sigue sin narrar
  «AutoPEEP 0» en los parámetros (`_np()?` y `peep>0`): es redacción y la decide
  Diego. `svc_stats.gs:431` también muestra vacío el PEEP 0.
- **Consecuencia**: con PS 0 guardado, `ULT_PS` pasa a 0 y puede encender la
  campana de pimometría («soporte 0»). Antes quedaba el PS anterior.
- 🔴 **Lo ya guardado no se puede reparar solo**: en esas filas el 0 quedó como
  celda vacía, igual que «no medido». Guardia: `cero_clinico.js`.

---

## v7.03-guardado-obligatorio (13-sep-2026) — la v7.02 y el guardado obligatorio, en la misma rama

Manuel: «fusionar y subir todo, para no borrar o romper nada». Había dos ramas
vivas que **no se incluían entre sí**, las dos tocando `v2/index.html`:

| Rama | Sello | Qué traía |
|---|---|---|
| `origin/develop` (11e35be) | 6.27-guardado-obligatorio | Las cinco tandas del PRD de guardado obligatorio: modal de cierre de tres acciones, confirmación con hora, fallo de guardado visible, borrador local por cama+turno, **cero minimizar**, aviso modal de fin de turno y la oferta de anotar el evento de vía aérea olvidado. |
| `origin/v7-episodio-turno-con-relojes` (90d4e61) | 7.02-con-resiembra-plantillas | Episodio y turno separados (hoja `EVALUACIONES` como serie fechada con firma, `DATOS_JSON` en TIMELINE, AET/UPOT como estado del episodio), los relojes (VM por bloques de 24 h, fecha y hora de ingreso escritas y en las hojas impresas) y la re-siembra de las plantillas de la unidad. Es lo que está **en el editor sin publicar**. |

Pegar una sola en el editor habría borrado la otra en silencio — la misma
trampa que llevó a la fusión `1ea41e6` (v7.01) hace dos días.

**Conflictos: solo cuatro archivos.** `api.gs`, `esquema.gs`,
`svc_evoluciones.gs`, `mantenimiento.gs` y los demás se fusionaron solos.

1. **El sello, en los cuatro sitios** → `7.03-guardado-obligatorio` (meta del
   `<head>`, watchdog del boot, `build/empaquetar_cohete.js` y el espejo, que
   lo recibe al regenerarse).
2. **`_mostrarTransAviso()`** — el conflicto de verdad. `develop` había
   reescrito el cuerpo para pintar los avisos como `{ev,t}` con botón «📝
   Anotar ahora» / «Ir al bloque»; la v7 había añadido el cuadro del motivo
   obligatorio y cambiaba la etiqueta del botón. Se conservan **las dos**: el
   cuerpo nuevo más el `toggle` del `#transMotivoBox`, y una etiqueta que une
   las tres reglas — «Guardar con motivo» si la vía aérea cambió sin evento,
   «Guardar igual» si solo quedan heredados sin revisar, «✅ Guardar» sin
   avisos. 🪤 La v7 buscaba el botón con `querySelector('.btn-r')` y `develop`
   ya le había puesto `id`: se usa el `id`.
3. **BITACORA.md** — los dos bloques de entradas, ninguno pisado.
4. **`V3 colaborativa/index.html`** es generado: regenerado con
   `node build/empaquetar_cohete.js`. 🪤 `V3 colaborativa/servicios.gs`
   **también** es generado y venía atrasado desde la rama v7 (`paridad_v3`
   estaba roja allí): regenerado con `node build/fusionar_servicios.js`.

**Lo que se comprobó y NO hubo que adaptar** (la pregunta era si la v7 había
movido el concepto de turno bajo los pies del guardado obligatorio):

- `turnoKey` sigue siendo `` `fecha-SHIFT` `` en los seis sitios donde se arma,
  e `idEvolucion` sigue siendo `CAMA_<id>_<turnoKey>`. La llave del borrador
  local (`_borradorLlave`) y el «cama ocupada sin evolución» del aviso siguen
  coherentes: la separación episodio/turno movió DATOS al episodio, no el
  índice del turno.
- El candado del aviso sigue en `sessionStorage` por slot de turno, y las horas
  salen de `SALIDA_TURNO_*`, nunca de `_horasTurno()`.
- La v7 **no** reintrodujo el minimizar (única aparición en `v2/`: el
  comentario que explica que ya no existe).
- `TOTAL_COLS.EVOLUCIONES` sigue en 396: las nueve columnas nuevas de la v7
  (`ULT_*_FIRMA`, `AET_*`, `UPOT_*`) entran en `CAMAS_ESTADO`.

**Dos guardias adaptadas** — ninguna medía mal, medían la forma vieja de la
misma propiedad:

- `episodio_turno.js` corría el regex sobre el aviso, que ahora es objeto
  `{ev,t}`: daba `[object Object]` y `false`. Lee el texto venga como objeto o
  como string.
- `transicion_ofrece_evento.js` tenía como escenario justo un cambio de vía
  aérea sin evento (TOT → Natural), donde la v7 exige motivo escrito. El aviso
  sigue sin ser un candado, pero cuesta una razón: la guardia ahora mide las
  dos mitades —sin motivo no guarda; con motivo guarda **y el motivo viaja al
  hito**— en vez de dar por hecho que «Guardar igual» es un clic.

**Batería, las tres corridas del mismo día (13-sep-2026, turno Día):**

| Rama | Guardias | Verdes | Rojas |
|---|---|---|---|
| `origin/develop` 6.27 | 136 | 134 | `panel_no_pisa_datos`, `pve_no_toca_los_dias` |
| `origin/v7…` 7.02 | 127 | 123 | las dos de arriba + `paridad_v3` + `vm_por_horas` |
| **la fusión 7.03** | **139** | **136** | `panel_no_pisa_datos`, `pve_no_toca_los_dias`, `vm_por_horas` |

Ninguna roja nueva, y `paridad_v3` pasó de roja a verde. Las 139 son la unión
exacta de los dos lados (`git ls-tree` de `build/checks`: no se perdió ningún
archivo de guardia). Las tres rojas son heredadas y ya conocidas:
`panel_no_pisa_datos` tiene la ruta cableada a `/home/user/RCE-KINE`,
`pve_no_toca_los_dias` mide con `VM_POR_HORAS` apagado y `vm_por_horas` espera
15 días de estadía donde el formulario muestra 14. **Las tres vienen así de sus
ramas de origen; no las arregló ni las rompió esta fusión.**

---

## v6.27-guardado-obligatorio (13-sep-2026) — las cinco tandas, portadas a develop 6.24

Las cinco tandas del PRD de guardado obligatorio se habían escrito sobre la
**5.86**, la versión que estaba publicada cuando arrancó el trabajo. Mientras
tanto `develop` avanzó **137 commits hasta la 6.24** (unas 5.000 líneas de
diferencia solo en `v2/`). Fusionar esa rama tal cual habría revertido parte de
lo que Diego integró en el medio, así que se porta: rama nueva
`feature/guardado-obligatorio-v2` desde `origin/develop`, un `cherry-pick` por
tanda, en orden.

### Los tres conflictos reales (y cómo se resolvieron)

1. **El sello de versión** (tanda 1, dos sitios de `v2/index.html`): se queda el
   de develop y se sube al final del porte, una sola vez. Un sello por tanda es
   ruido que después nadie sabe leer.
2. **La maquinaria del minimizar** (tanda 2): develop 6.19
   («nada-se-pisa-sin-guardar») había **ampliado el snapshot de `_snapPanel`**
   con estado nuevo del panel, justo el bloque que la tanda 2 borra entero. Se
   borró igual: era todo maquinaria del minimizar, y el grep de cierre
   (`_minStack`, `minTray`, `.mbtn`, `_restaurarMin`) da **cero**.
3. **Las cuatro claves de CONFIG** (tanda 3, `v2/esquema.gs`): develop había
   sumado `SYNAPSE_URL`, `LIS_URL` y `FIESTAS_PATRIAS` en el mismo punto de la
   lista semilla. Son añadidos independientes: **se conservan las dos listas**,
   no se pisó ninguna.

El espejo `V3 colaborativa/index.html` conflictuó en las cinco tandas y en las
cinco se resolvió igual —quedarse con el de develop— porque es **generado**:
se rehace al cierre con `node build/empaquetar_cohete.js`. `api.gs` y
`esquema.gs` de V3 son copia literal de los de `v2` y se resincronizan a mano.

### Lo que se comprobó además del `cherry-pick`

La tanda 4 cambió la forma de `_avisosTransicion()` (de strings a `{ev, t}`).
Un consumidor nuevo en develop con la forma vieja habría roto el aviso **sin
que la batería lo dijera**: se buscaron todos: los dos únicos sitios que la
consumen pasan por `_avisosPreGuardado()`. Nada más la toca.

El PRD viene en su propio commit, ya con las correcciones que le hizo la tanda
3b («de alta en el día» en los cuatro sitios y la tabla de desvíos al final de
§9).

### Batería: 134 verdes · 2 rojas de 136 (132 s)

Las **12 guardias nuevas de las tandas están las 12 verdes**. Las dos rojas
**son de develop y no las trajo el porte** — se reprodujeron corriéndolas contra
`origin/develop` limpio (2c882e2), sin una sola línea de las tandas encima:

- `panel_no_pisa_datos.js` — línea 38: `path.join('/home/user/RCE-KINE/v2',
  'index.html')`. Una **ruta absoluta de otra máquina** cableada en la guardia:
  en el Mac de Manuel es `ERR_FILE_NOT_FOUND` y no puede pasar nunca.
- `pve_no_toca_los_dias.js` — dos aserciones clínicas caídas («el campo muestra
  total/episodio, no solo el tramo vigente»). Falla idéntico en develop limpio.

Ninguna de las dos se tocó: arreglarlas es decidir qué debe mostrar el campo de
días, y eso es una tanda con su propia verificación, no un apaño de porte.

**Nada de esto se publicó.** Producción sigue sirviendo la 6.22.

## v5.87-guardado-obligatorio · tandas 1 y 2 del PRD (13-sep-2026)

Implementación de `PRD_GUARDADO_OBLIGATORIO.md` (aprobado por Manuel el 13-sep),
tandas 1 y 2 de 4. Rama `feature/guardado-obligatorio`, un commit por tanda.
**Sin cambio de esquema** (todo es cliente: `crearORepararEstructura()` NO hace
falta). Sello a **5.87-guardado-obligatorio** en los cuatro sitios de siempre
(meta, watchdog, `empaquetar_cohete.js` y el espejo de V3 colaborativa).

- **Tanda 1 · la salida de reemplazo.** Cerrar con cambios sin guardar abre un
  **modal propio de tres acciones** —«Guardar y cerrar» (por defecto, con el
  foco), «Seguir editando», «Cerrar y conservar borrador»— y **ninguna pierde lo
  escrito**. Se cayó «Cerrar y descartar» y con ella la doble confirmación: ya no
  hay pérdida que confirmar (decisión 4 de Manuel). Se aprovechó que `uiConfirm`
  ya tenía tercer botón (`alterno` → `'alt'`); lo único que se le agregó es la
  opción `cancelar` para rotular su botón de cancelar («Seguir editando»).
- **Tanda 1 · la franja del botón 💾 ahora dice qué pasó.** `✓ Guardado hh:mm`
  al guardar bien y `❌ NO se guardó · Reintentar` al fallar, las dos
  **persistentes** (el toast de 3,2 s se SUMA, no se reemplaza). `Reintentar`
  remanda los MISMOS datos en **un** viaje: `guardar()` se reorganizó en un
  `_enviar()` (intento + su reintento automático de 3 s) que el botón vuelve a
  correr, así que el manual no se suma al automático ni duplica el viaje.
  🪤 **Decisión de implementación:** la franja nueva es un span HERMANO
  (`#gEstadoGuardado`) en la misma barra, NO el `#gSinGuardar` existente. El PRD
  decía «reusar esa franja», pero `sin_guardar.js` mide el texto de `#gSinGuardar`
  y NO1 exige que esa franja y el aviso de los 10 min queden intactos: con dos
  elementos hermanos, «⚠️ Sin guardar» y el estado del último guardado conviven
  sin pisarse y la guardia de Diego siguió verde sin tocarla.
- **Tanda 1 · borrador local (O7).** Llave `CAMA_<idCama>_<turnoKey>` en
  `localStorage`. Se escribe al cerrar conservando **y también al fallar el
  guardado** (si el equipo se apaga justo después, lo escrito vuelve); se
  restaura solo al reabrir esa cama en ese turno con la franja `Borrador sin
  guardar recuperado hh:mm` + la firma que lo dejó, deja `_formDirty` en `true`,
  muere al guardar bien, y los de turnos pasados se purgan en `bootApp()`.
  🔒 **No guarda nombre, RUT, edad ni diagnóstico libre** (lista
  `_BORR_SIN_IDENTIDAD`): el PC de la unidad es compartido y `localStorage` es
  del navegador, no de la persona (Ley 19.628). Un borrador **no es una
  evolución**: no escribe en EVOLUCIONES ni saca la cama de ninguna lista.
  🪤 A propósito **no** se reusó el snapshot del minimizar: guardaba el
  `innerHTML` entero del panel (con el nombre del paciente dentro) y las ~20
  variables de estado clínico. El borrador serializa campos **por id** y solo lo
  que la persona escribió; lo clínico heredado se vuelve a leer fresco al abrir.
  🪤 `SHIFT` vale `'Dia'`/`'Noche'`, no una inicial: la primera versión del
  patrón de purga (`-[A-Z]+$`) no reconocía sus propias llaves. Lo cazó la
  guardia al imprimir la llave real `CAMA_6_2026-09-13-Dia`.
- **Tanda 2 · el minimizar ya no existe** (O1), los 16 puntos del inventario del
  PRD: CSS `#minTray`/`.min-pill`/`.mbtn`, el `<div id="minTray">`, el botón `−`,
  la rehidratación dentro de `abrirPanel`, `_minStack`, `_renderMinTray`,
  `_snapPanel`, `_restaurarMin` (40 líneas), `minimizarPanel`,
  `restaurarDesdeMin`, la limpieza del stack en `cerrarPanel`, el `beforeunload`
  (queda solo `_formDirty && #sp.on`) y los cuatro comentarios que lo
  describían. `grep -i minimiz` en `v2/index.html` devuelve una sola línea: el
  comentario que explica por qué el `beforeunload` mira una sola condición.
  🪤 **Un punto 17 que el inventario no traía**: el tutorial (`#btnGuardar`)
  le enseñaba al equipo «si te interrumpen, «− Minimizar» conserva el borrador».
  Es **texto en pantalla**, no un comentario, y habría quedado enseñando un
  botón inexistente. Reescrito para nombrar «Cerrar y conservar borrador».
- **Guardias nuevas (§7):** `cierre_tres_acciones.js`, `confirma_guardado.js`,
  `fallo_guardado_visible.js`, `borrador_local.js` (tanda 1) y
  `sin_minimizar.js`, `beforeunload_sin_stack.js` (tanda 2). Las de fallo y
  confirmación corren el **guardado de verdad** con `api` simulada —incluido el
  reintento automático de 3 s— en vez de mirar el DOM; `borrador_local.js`
  siembra un paciente sintético con nombre y RUT y falla si aparecen en el
  borrador. Batería: **115 verdes, 0 rojas** (109 previas + 6). Ninguna guardia
  existente hubo que ajustar: `sin_guardar.js`, `panel_ux.js`, `movil_panel.js`,
  `guardado_viajes.js`, `regresion_ui.js` y `tutorial.js` —las que el PRD
  anticipaba rojas— pasaron sin cambios.
- **Pendiente: tandas 3 y 4.** El pop-up modal de fin de turno con sus cuatro
  claves de CONFIG (`SALIDA_TURNO_DIA`, `SALIDA_TURNO_NOCHE`,
  `AVISO_FIN_TURNO_MIN`, `AVISO_FIN_TURNO_REPETIR`) y la recuperación vía
  `_avisoGapTurnos()`; y ofrecer registrar el evento de vía aérea olvidado sobre
  `_avisosTransicion()`. Nada de las tandas 1-2 los condiciona.

---

## v5.87-guardado-obligatorio · tanda 3 del PRD · aviso de fin de turno (13-sep-2026)

Tercera de las cuatro tandas de `PRD_GUARDADO_OBLIGATORIO.md` (O4 y O6), misma
rama `feature/guardado-obligatorio`, **el sello NO sube**: sigue en
`5.87-guardado-obligatorio`, porque las tres tandas van a publicarse juntas.

**Sí hay cambio de esquema**, y es lo primero que hay que decir: entran cuatro
filas nuevas a la hoja **CONFIG**. En producción no existen hasta que alguien
corra **`crearORepararEstructura()`**; mientras tanto el front usa exactamente
los mismos valores como respaldo, así que el aviso funciona igual desde el
minuto uno. Las filas a agregar (clave · valor):

| Clave | Valor |
|---|---|
| `SALIDA_TURNO_DIA` | `20:00` |
| `SALIDA_TURNO_NOCHE` | `08:00` |
| `AVISO_FIN_TURNO_MIN` | `30` |
| `AVISO_FIN_TURNO_REPETIR` | `FALSE` |

`AVISO_FIN_TURNO_MIN = 0` **apaga el aviso** sin tocar código ni publicar una
versión: es el interruptor de emergencia que pidió el PRD.

### 🪤 La hora de salida del equipo NO es el cambio de turno de la app

Es la trampa central de esta tanda y por eso queda escrita aquí además de en el
PRD. `TURNO_DIA_INICIO` (9) y `TURNO_NOCHE_INICIO` (21) **indexan el registro**:
`turnoKey`, `idEvolucion`, censo, auditoría, `_horasTurno()`. El equipo, en
cambio, se va a las **20:00** y a las **08:00**. Calcular el aviso desde
`_horasTurno()` lo habría sacado a las **20:45 y 08:45**, con la unidad ya
vacía. Por eso el bloque `_aft*` **no menciona** `_horasTurno()` ni
`TURNO_*_INICIO` en ninguna línea, y la guardia lo mide como propiedad: mover
`TURNO_*_INICIO` no puede correr el aviso ni un minuto, mover `SALIDA_*` sí.
`_turnoLogico()` se usa solo para saber **qué** turno está activo, que es otra
pregunta. Consecuencia que hay que tener clara: entre las 20:00 y las 20:59 lo
que se guarde **sigue contando para el turno día**; el aviso solo mira el reloj.

### Qué se agregó

- `v2/esquema.gs` — las cuatro filas semilla, junto a las ventanas de turno y
  con el comentario que las separa de ellas.
- `v2/api.gs` `_configUI()` — las expone al cliente. `AVISO_FIN_TURNO_MIN` se
  lee con un `isNaN`, **no** con `|| 30`: ese `||` habría convertido el
  apagado (`0`) en treinta minutos, que es lo contrario de lo pedido.
- `v2/index.html` — modal propio `#aftOvl` (velo, centrado, `role=alertdialog`),
  CSS `.aft-*` con la lista en scroll propio para que **nunca** recorte camas, y
  el bloque `_aftCfg / _aftMinutosParaSalida / _aftPendientesDe / _aftAltas /
  _aftLista / _aftPintar / _aftMostrar / _aftCerrar / _aftAbrir / _aftTick /
  _aftIniciar`. Un tick por minuto desde `window.onload`.
- **Bloqueante de verdad**: el handler global de Escape tiene una salida
  temprana para `#aftOvl` y el velo no lleva `click`. Sale con «Ya lo vi» o
  abriendo una cama — y cierra **aunque queden camas pendientes**: un diálogo
  del que no se puede escapar, en una UCI, tapa la pantalla justo cuando alguien
  necesita mirar un dato.
- **Candado** `avisoFinTurno:<turnoKey>` en `sessionStorage` (no `localStorage`):
  un reinicio a mitad de turno **debe** poder volver a avisar, porque
  probablemente se llevó un borrador.
- **Datos frescos**: pinta al instante con `DB`/`EVOS_DIA` y corrige con **una**
  llamada `GET_BOOT` del momento. Si el servidor no responde, el aviso sale
  igual y **lo dice** («lista según el último refresco»). Nada se cachea.

### Dos desvíos respecto del PRD, y por qué

1. **«(de alta hh:mm)» quedó en «de alta en el día».** `ARCHIVO_PACIENTES`
   guarda `FECHA_EGRESO` pero **no la hora** del egreso: no existe el dato, y
   escribir una hora inventada en un papel que se lleva a la ronda es
   exactamente lo que este proyecto no hace. El pie del modal dice que el
   registro no guarda la hora y que el clínico revise si corresponde evolucionar
   —que es lo que el PRD pide de todos modos, «que decida al ojo»—. Guardar la
   hora de egreso es un cambio de columna (y de `testEsquema()`): queda
   propuesto, no hecho.
2. **Las altas piden una segunda llamada.** El PRD decidió «una llamada fresca».
   Una cama dada de alta ya no está en el censo, así que sus datos no vienen en
   `GET_BOOT`: se agrega un `GET_ARCHIVADOS` **best-effort** del día —si falla,
   el aviso sale igual con el resto—. De esa ficha solo viajan **cama y código**:
   el `nombre` que trae la respuesta se descarta en el cliente.

`_avisoGapTurnos()` **no se tocó**: ya está llamada al abrir una cama
(`index.html` 5137 y 5145) y es la recuperación del PRD para el caso «nadie
tenía la app abierta a esa hora».

### 🔒 Privacidad (Ley 19.628)

El modal muestra `Cama N` y el **código interno del episodio** (`P-00x`). Nunca
nombre, RUT ni diagnóstico — tampoco en consola, y la marca del candado lleva
solo el `turnoKey`. La guardia lo prueba con pacientes **sintéticos** de nombre
y RUT conocidos, sembrados en las **dos** fuentes de la lista (censo y fichas
archivadas).

### Guardias

Tres nuevas, **vistas fallar primero** contra el código sin el cambio (0 verdes
· 3 rojas con `v2/` en stash) y verdes después:

- `aviso_fin_turno.js` — el reloj va **fijo** (14-sep-2026 a la hora que toque,
  `_aftTick(ahora)` acepta la fecha inyectada). Mide la propiedad, no la lista:
  sale a 19:30 y 07:30, **no** a 20:45 ni 08:45, se mueve con `SALIDA_*` y con
  `AVISO_FIN_TURNO_MIN`, se apaga con `0`, no se mueve con `TURNO_*_INICIO`, y
  las tres horas no están escritas a mano en la lógica (solo como respaldo con
  nombre `AFT_*_DEF`).
- `aviso_fin_turno_modal.js` — modal sobre velo, una fila y un «Abrir» por cama,
  lista con scroll propio, **no** se cierra con Escape ni con clic fuera, no se
  desvanece a los 4 s, y «Ya lo vi» cierra con seis camas pendientes.
- `aviso_fin_turno_privacidad.js` — ni nombre, ni RUT (con y sin puntos), ni
  diagnóstico, ni en el modal ni en la consola ni en la traza.

**Batería completa: 118 verdes, 0 rojas.** Pendiente: la tanda 4 (ofrecer
registrar el evento olvidado, la que toca TIMELINE y días de VM).

---

## v5.87-guardado-obligatorio · tanda 4 del PRD · anotar el evento olvidado (13-sep-2026)

O5 del `PRD_GUARDADO_OBLIGATORIO.md`. `_avisosTransicion()` ya detectaba que el
estado de vía aérea o de soporte cambió sin que nadie anotara el evento, y ahí
moría: informaba y no ofrecía nada. Lo que entra es la **acción**, no la
detección — ninguna inferencia clínica nueva (regla dura 1 del PRD §5).

**Sello NO sube: sigue en 5.87-guardado-obligatorio.**
**No cambia el esquema: `crearORepararEstructura()` NO hace falta por esta tanda.**
(Sí la sigue necesitando la tanda 3, que sembró cuatro claves de CONFIG.)

### 🔴 El hallazgo que decidió todo el diseño: esto NO escribe en TIMELINE

El PRD dice «el hito entra en TIMELINE con la hora real». Escribirlo directo
**no funciona**, y la razón está en `svc_timeline.gs`:

```js
const _TIPOS_HITO_AUTO = ['via_aerea', 'procedimiento', 'kine', 'general'];
```

`_timelineDelGuardado()` **borra y regenera** todos los hitos de esos tipos para
cama+fecha+turno en CADA guardado. Un hito escrito a mano con
`agregarHito({tipo:'via_aerea'})` lo borraría el guardado que viene justo detrás
— y nadie se enteraría, porque el aviso ya se habría apagado. Encima, los
indicadores que importan aquí (REINTUBACIONES, fracaso de extubación, días de
VM) **no se calculan desde TIMELINE** sino desde las columnas de EVOLUCIONES
(`EXT_*`, `INTUB_*`, `TQT_*`, `DECAN_*`).

Por eso la oferta rellena **los mismos campos del formulario** que llenaría el
kinesiólogo a mano: casilla del evento + hora real. El hito llega a TIMELINE por
el camino canónico (`_autoProcs` → PROCEDIMIENTOS → `PROC_TO_HITO`) con la hora
que escribió la persona, y ninguna fórmula de indicador cambia. **Cero rutas de
escritura nuevas al servidor.** Es un desvío de la letra del PRD y cumple su
intención: se anota lo que faltaba, con la hora verdadera.

### Qué se ofrece anotar, qué solo lleva al bloque, y por qué

| Transición | Qué hace el botón | Razón |
|---|---|---|
| TOT → TQT sin traqueostomía | **Anota** con hora real | `_autoProcs` empuja `'TQT'` sin depender de `fVA`; no toca `EXT_*`, `N_REINTUB` ni `DIAS_VM_PREVIOS` |
| VM → no VM (en TQT) sin desvinculación | **Anota** con hora real | `_autoProcs` pide `fVA==='TQT'`, que es justo la condición del aviso; no entra en la cadena de `VENT_SOPORTE_FINAL` |
| TOT → sin vía aérea sin extubación | Lleva al bloque | Exige elegir la rama de PVE **y** el tipo (c/protocolo, s/protocolo, accidental, autoextubación). Eso lo decide el clínico; elegirlo por él es la inferencia que la regla 1 prohíbe. Además mueve el denominador de fracaso de extubación (`svc_indicadores.gs:242`) y el `_tiempoExtubado` |
| sin vía aérea → TOT sin intubación | Lleva al bloque | El aviso dice «no hay intubación **ni reintubación**»: **no las distingue**. Marcar `cIntubO` por cuenta propia escondería una reintubación real → REINTUBACIONES subcontada. Es exactamente «¿qué dato VERDADERO deja de verse?» |
| TQT → sin vía aérea sin decanulación | Lleva al bloque | 🪤 ver abajo |

### 🪤 Trampa nueva: la decanulación se apagaría sin dejar hito

`_autoProcs` (v2/index.html ~6192) tiene esta guarda:

```js
if(v('fVA')==='TQT' && $('cDecanOcurrio')?.checked) auto.push('DECANULACIÓN');
```

Pero el aviso de decanulación salta justo cuando `_iniVA==='TQT'` y **`fVA` ya
NO es TQT**. O sea: marcar `cDecanOcurrio` **apaga el aviso** (que solo mira la
casilla) y **no deja ni procedimiento ni hito**. `DECAN_OCURRIO` se guardaría en
`true` sin su procedimiento — incoherente. Arreglar ese gate cambia lo que se
cuenta para todos los turnos y no se puede verificar con esta batería, así que
queda **anotado como pendiente**, no improvisado dentro de esta tanda.

### 🪤 Trampa nueva: marcar la TQT podía escribir «VM» donde no lo había

Al marcar `cTqtO`, `VENT_SOPORTE_FINAL` (v2/index.html ~6918) pasa a
`v('poTqtSop')||'VM'`. Con el bloque recién abierto, `poTqtSop` está vacío → se
guardaría **VM** aunque el paciente quedara traqueostomizado en oxigenoterapia.
Una falsedad, y justo en el dato de días de VM. Por eso la oferta **espeja**
`poTqtSop`/`poTqtModo` desde `fSop`/`fModo`: no inventa nada, copia el estado
final que el kine ya registró arriba en el mismo formulario.

### La hora: dos candados, ninguno negociable

`_transHoraValida(hhmm, ahora)`:
- **no puede ser futura** — un evento que todavía no ocurrió;
- **tiene que caer dentro del turno que se está guardando** (regla 2 del PRD).
  Ventana del turno día `[TURNO_DIA_INICIO, TURNO_NOCHE_INICIO)`; la del turno
  noche cruza la medianoche, y su madrugada pertenece al día siguiente a la
  fecha del turno.

Una hora rechazada **no deja rastro**: no marca la casilla, no escribe la hora,
muestra el motivo y el aviso sigue en pie. `ahora` se puede inyectar porque el
escenario depende del calendario y las guardias fijan el reloj.

### Lo demás

- `_avisosPreGuardado()` es ahora la **única** fábrica de la lista de avisos
  previos al guardado: la usan `guardar()` y el repintado que hace
  `transOfRegistrar` al anotar un evento. Sin eso, anotar la traqueostomía
  habría borrado de la lista el aviso de valores heredados, que no tiene nada
  que ver — la trampa de «la misma regla en más de un sitio».
- Rechazar la oferta **guarda igual**: el aviso nunca fue un candado y sigue sin
  serlo (regla 3 del PRD).
- Privacidad: el aviso solo nombra estados clínicos (TOT, TQT, VM). Ni nombre ni
  RUT, y la guardia lo prueba sembrando un paciente sintético con RUT
  11.111.111-1.

### Desvío de alcance respecto del encargo

El encargo pedía además detección **al abrir un paciente**. No es posible con
este mecanismo y no es un olvido: `_iniVA`/`_iniSop` guardan el estado con que
se ABRIÓ el panel, así que al abrir no hay discordancia por definición — la
transición solo existe cuando el kine ya cambió el estado. La detección vive
donde el PRD §6 la pone: en el camino de guardado.

### Guardias nuevas (vistas fallar primero contra el código sin el cambio)

- `build/checks/transicion_ofrece_evento.js` — las cinco transiciones de la
  tabla del PRD §5 se detectan **y todas traen acción**; anotar deja el evento
  como lo dejaría el kine y apaga su aviso; los tres que no se autocompletan
  siguen sin autocompletarse; rechazar guarda igual; sin nombre ni RUT.
  Contra el código sin el cambio: 5 fallos.
- `build/checks/transicion_hora_retroactiva.js` — con el **reloj fijado**: se
  acepta lo pasado y dentro del turno, se rechaza lo futuro y lo de otro turno
  (turno día y turno noche con su cruce de medianoche), y una hora rechazada no
  deja rastro en el formulario. Contra el código sin el cambio: excepción (la
  función no existía).

**Batería completa: 120 guardias, 120 verdes, 0 rojas.** Espejo
`V3 colaborativa/index.html` regenerado con `build/empaquetar_cohete.js`.

### Pendientes que deja esta tanda

1. **El gate de `DECANULACIÓN` en `_autoProcs`** (arriba). Mientras siga así,
   una decanulación marcada con la vía aérea ya en Natural guarda
   `DECAN_OCURRIO=true` sin procedimiento ni hito.
2. **Extubación e intubación con oferta completa.** Necesitan que la oferta
   incluya el tipo (y, en la intubación, distinguir intubación de reintubación)
   y una verificación de punta a punta de REINTUBACIONES y fracaso de
   extubación, que esta batería no cubre.
3. 🪤 **`EXT_TS` se arma con `new Date()`** (v2/index.html ~6877): toma el día de
   HOY y solo le cambia hora y minutos. Al guardar un turno con fecha pasada, el
   sello de la extubación queda con la fecha equivocada. Es previo a esta tanda y
   fuera de su alcance, pero está a la vista y toca `_tiempoExtubado`.

---

## v5.87-guardado-obligatorio · tanda 3b · el fallo de las altas se dice (13-sep-2026)

Dos correcciones que salieron de la revisión independiente de la tanda 3. **Sello NO sube.
No cambia el esquema: `crearORepararEstructura()` NO hace falta por esta tanda** (la tanda 3
sí la sigue necesitando, por sus cuatro claves de CONFIG).

### 🔴 Un aviso que dice «no queda nadie» sin haber podido mirar

`_aftAltas()` pedía las altas del día con `GET_ARCHIVADOS` y terminaba en:

```js
}).catch(()=>cb([]));
```

Si esa llamada no respondía, el modal salía **limpio**: sin altas, sin una palabra, y —lo
grave— **se cerraba solo** cuando no quedaba ninguna otra cama pendiente, porque la lista
venía vacía. Alguien que lee eso a las 19:30 se va para la casa creyendo que el turno está
cerrado. Y lo que justamente no se pudo mirar son las camas que **egresaron hoy sin
evolucionar**: las que ya no están en el censo y que nadie va a ver por casualidad.

Es el mismo género de error que la reversión del 6-ago: verde en pantalla, dato verdadero
escondido. La pregunta simétrica —«¿qué dato VERDADERO deja de verse?»— lo caza en un
segundo, y la guardia de la tanda 3 no la hacía.

Ahora el callback lleva un segundo parámetro que dice que la verificación falló,
`_aftLista` lo propaga, y el modal:

- muestra al pie `⚠️ No se pudieron verificar las altas del día: puede faltar alguna cama
  que egresó sin evolucionar.` (constante `_AFT_PIE_ALTAS_FALLO`: un solo texto, un solo
  sitio, que es lo que la guardia exige);
- **se abre igual aunque la lista quede vacía**, porque «no queda nadie» sería mentira.

Sin datos de paciente, como todo lo demás del aviso.

Guardia nueva: `build/checks/aviso_fin_turno_altas_fallo.js`, con el reloj FIJADO. Simula
`GET_ARCHIVADOS` caído y exige la línea, con camas pendientes y sin ellas; comprueba que
con el servidor sano **no** se inventa la advertencia, y que el camino de error tampoco
filtra nombre ni RUT. Contra el código sin el arreglo: 4 fallos.

### El PRD decía «(de alta hh:mm)» y el registro no guarda la hora

`ARCHIVO_PACIENTES` tiene `FECHA_EGRESO` y nada más. La tanda 3 ya había puesto «de alta en
el día» en el código, pero el PRD seguía pidiendo la hora en cuatro sitios (§5 línea ~241,
§6 pseudo-código, checklist de la tanda 3 y la decisión 6 de §9). Los cuatro corregidos, y
al final de §9 entra una tabla de **desvíos de implementación** con este y con el de
TIMELINE de la tanda 4.

> Nota de método: el PRD se cierra diciendo que los hallazgos van a la bitácora y no a él.
> Se hizo la excepción a propósito y está escrita ahí: cuando la implementación demuestra
> que algo **no se puede cumplir como está escrito**, dejarlo intacto convierte al PRD en
> una especificación que contradice al producto, y en seis meses alguien le va a creer al
> papel. Se corrige el hecho; el porqué se queda aquí.

**Pendiente propuesto: guardar la hora de egreso.** Hoy no existe en ninguna hoja. Con ella
la marca podría volver a ser `(de alta hh:mm)`. Es una columna nueva al final de
`ARCHIVO_PACIENTES`, subir el total de `testEsquema()` y correr
`crearORepararEstructura()` — su propia tanda, y toca a quien da el alta, no al aviso.

**Batería completa: 121 guardias, 121 verdes, 0 rojas** (exit code 0). Espejo
`V3 colaborativa/index.html` regenerado.

---

## v6.26-ingreso-manual-vm-horas (11-sep-2026) — la fecha de ingreso se escribe, y la VM se cuenta por horas

Diego, 11-sep: «la fecha de ingreso y los días de VM últimamente no coinciden
con el otro programa… necesito que los días se contabilicen con la fecha de
ingreso registrada de forma manual, fecha y hora; la sugerencia es la fecha
actual, no la del turno… los días de VM se cuentan respecto a las horas de VM:
hora de ingreso si vienen ventilados, o fecha y hora de intubación». A la
pregunta «¿la estadía sigue por calendario y solo la VM pasa a horas ÷ 24?»
respondió **«1 sí»**, y después «luego programa la hoja». Rama
`ingreso-manual-y-vm-por-horas` salida de `develop`. **Sin fusionar hasta que
la pruebe.**

### Lo que hace

- **Fecha y hora de ingreso escritas.** El bloque de ingreso tiene un campo
  nuevo «Fecha ingreso» junto a «Hora ingreso». Al abrir un INGRESO se sugieren
  **hoy y la hora actual** (no la fecha del turno) y se corrigen a mano si el
  paciente llegó antes. Viajan como `PAC_FECHA_INGRESO` (transitorio, como
  `PAC_RUT`: no es columna de EVOLUCIONES, las 396 siguen) y el servidor escribe
  `FECHA_INGRESO` y `TS_INGRESO` con ese momento. En una evolución posterior la
  fecha se muestra bloqueada: corregirla es de 🔐 COORDINACIÓN.
- **Llegó ventilado ⇒ el reloj de la VM (y de la vía aérea) es ese mismo
  momento**, no la fecha del turno ni la hora del registro. Intubado en la
  unidad ⇒ la hora de intubación, como ya era.
- **Días de VM por bloques completos de 24 h** (`diasVMReloj`, espejo
  `diasVMCli`): censo/tarjeta contra AHORA; el contador del turno contra la hora
  en que PARTE el turno (CONFIG `TURNO_DIA_INICIO`/`TURNO_NOCHE_INICIO`), para
  que el número de la hoja del turno sea estable y coincida con «se actualiza al
  cambio de turno». Los tramos cerrados siguen viniendo del congelado
  (reintubación no reinicia). **La estadía sigue por calendario** (BUDA).
- **Interruptor `CONFIG.VM_POR_HORAS`** (nace TRUE): en FALSE vuelve todo a
  calendario sin pegar nada. Sin hora guardada (episodios anteriores a la v5.19),
  calendario.
- `tablaRelojes()` en mantenimiento (y como archivo suelto `relojes.gs` para
  pegar hoy en producción): por cama, ingreso con hora, estadía por calendario y
  por 24 h, inicio de VM con hora, VM por calendario y por 24 h. Sin nombres ni
  RUT. Es la tabla que Diego pidió para cotejar con el otro programa.
- `revisarRelojesCama` / `_relojesDeLaUnidad` muestran la VM con la regla
  vigente y, entre paréntesis, la de calendario.

- **La hora de ingreso sale en TODAS las hojas impresas** (Diego: «que la hoja
  igual incluya la hora de ingreso»): la diaria por paciente (INGRESO dd/mm/aa
  hh:mm en el encabezado, v6.25), la **lista del día** (celda INGRESO antes de
  DÍAS) y la **hoja de rehabilitación** (línea «Ingreso:» en la cabecera).
  Helper único `_ingresoTxt(c)`; sin hora guardada, solo la fecha.

### Consecuencias que hay que decirle

- **VM + VNI ya no suman exacto la estadía** (la garantía de la v5.35 con la
  historia de DELTA): la VM va por horas y la VNI y la estadía por calendario.
  Un paciente intubado ayer a las 14:00 marca **0** días de VM en el turno de
  hoy (19 h) y 1 recién mañana. El día de la transición ya no «pertenece» a
  ningún soporte: se cuentan horas.
- El REM y el archivo (`DIAS_VM_TOTAL`) leen el contador sellado de la última
  evolución, así que **la estadística de VM también baja hasta un día por
  episodio**. Los episodios ya archivados no cambian.
- Nada de esto se recalcula hacia atrás: las camas que hoy están en VM
  cambian de número al pegar (contra la hora que ya tenían guardada), y las que
  no tienen hora siguen por calendario.

### Guardias

- Nueva **`vm_por_horas.js`**: servidor (ingreso escrito, llegó ventilado,
  intubado en la unidad, censo, sin hora, interruptor apagado) y navegador
  (sugerencia hoy + ahora, bloqueo en evolución, tarjeta «VM 14d» y no 15,
  formulario 14 y estadía 15).
- `dias_estadia` y `dias_soporte` documentan la regla por CALENDARIO: corren
  con `VM_POR_HORAS=FALSE` (nota al inicio). `vm_no_es_vni` mira el texto nuevo.
- 🪤 `SHIFT` sale del reloj real: una guardia con navegador que cuente contra
  la hora de inicio del turno fija `SHIFT='Dia'`, o de noche cambia sola.
- 🪤 El simulador ya trae las camas sembradas: un banco que «agrega» la cama 9
  deja dos y el censo devuelve la vacía. Se actualiza con `repoActualizar`.
- 🪤 `guardado_viajes` compara contra un árbol base: el reloj de ingreso solo
  manda cuando el formulario trajo `PAC_FECHA_INGRESO` (`_ingresoEscrito`), así
  un cliente viejo o un banco sin el campo se comporta igual que antes.
## v6.25-hoja-ingreso-carilla2 (11-sep-2026) — la hoja trae con qué recalcular a mano

Diego, 11-sep: «la fecha de ingreso y los días de VM últimamente no coinciden
con el otro programa… a la hoja debemos agregar al encabezado la fecha de
ingreso, así si está erróneo podemos hacer un cálculo manual, como
contrarreferencia. Otro cambio: la sección posterior, donde escalas como
VISAGE aparecen apiladas fuera de formato». Rama
`hoja-fecha-ingreso-y-carilla2` salida de `develop`, solo index. **Sin fusionar
hasta que él vea las capturas.**

- **Encabezado**: celda nueva **INGRESO** con `dd/mm/aa hh:mm` (de
  `FECHA_INGRESO` + la hora de `TS_INGRESO`), entre RUT y DÍAS. Si el contador
  de días saliera mal, el papel trae la fecha para recalcular.
- **Carilla 2, última tabla** (evaluaciones adicionales de fuerza muscular ·
  evaluaciones neurológicos/neuroquirúrgicos: VISAGE, scores de vía aérea):
  tenía un `colgroup` de **10 columnas** y filas de **5 celdas**, así que
  ocupaba media página con las celdas apiladas. Ahora son 5 columnas
  (32/16/4/32/16 %), dos bloques a lo ancho, separador sin borde (`.rk-nb`).
  Es el pendiente «carilla 2 apilada» que dejó anotado el 9-sep.
- Guardia `hoja_registro_dia.js`: INGRESO en el encabezado; la tabla tiene 5
  columnas, cada fila cubre las 5 (sumando colspan) y ocupa ≥ 90 % del ancho.
  🪤 Dentro de `#rkPrint` oculto, `getBoundingClientRect` da 0: medir con
  `offsetWidth` contra el padre, o leer el estilo.
- **Lo de los relojes NO se programó**: quedó medido en CLAUDE.md («Esperando
  decisión») con las tres preguntas — el pedido de contar la VM por horas
  choca con su decisión del 4-ago de contar por calendario como BUDA (v5.35).
## v7.02-con-resiembra-plantillas (12-sep-2026) — y el último trabajo de Manuel adentro

Diego, al recibir la v7.01: «en la fusión también incluiste el trabajo de
Manuel… inclúyelo también para que quede integrada». Se midió rama por rama
**por contenido**, no por nombre — el detalle está en la tabla de CLAUDE.md.

- ✅ **Fusionada `feature/resiembra-plantillas`** (7-sep, Manuel): su último
  trabajo. `_plantResembrar` + `plantillasResembrarSimular()` /
  `plantillasResembrarAplicarAhora()` en `svc_plantillas.gs`, para que el orden
  nuevo de las 17 plantillas llegue a una planilla que YA las tenía sembradas.
  Guardia `resiembra_plantillas.js`. **Sin conflictos**: la v7.01 no había
  tocado `svc_plantillas.gs`.
- ✅ **Lo demás de Manuel ya estaba dentro** y se verificó uno por uno: la
  entrega en blanco y negro (traspasada en la v6.06) y el memo de CONFIG de la
  Ola 1 (`_CFG_MEMO`). Aparecían como «commits sin equivalente» solo porque en
  su momento se reescribieron en vez de cherry-pickearse.
- 🔴 **`fix/la-vni-viaja-al-rem-hospital` sigue FUERA, a propósito**: manda el
  REM del mes a un destino externo y trae una maqueta con pacientes ficticios.
  No se fusiona bajo el paraguas de «incluir lo de Manuel» — es una decisión de
  privacidad que Diego tiene que tomar sabiendo qué hace.
- Sello **`7.02-con-resiembra-plantillas`**, `NOVEDADES` con la línea de la
  resiembra. **Batería: 127 verdes.**

🪤 **Cómo se mide si una rama ya está dentro**: `git log --cherry-pick
--right-only A...B` compara por PARCHE, no por identificador. Sin eso, una rama
cuyo contenido se traspasó a mano parece pendiente para siempre y se fusiona dos
veces.

---

## v7.01-episodio-turno-y-relojes (12-sep-2026) — las dos tandas en una sola entrega

Diego, tras aprobar la v7.00 en su planilla de prueba: «ahora sí quiero
probarlo en la oficial… ¿copio y pego los script y luego hago otra
implementación?». Se le respondió que **implementación nueva NO** (su propia
regla del 14-ago: se edita la existente o la unidad queda partida en dos) y que
en la oficial se puede probar SIN publicar, usando `/dev`, que sirve lo último
guardado y **solo al dueño del proyecto**. Eligió: «fusiona y luego publico en
dev».

- **Rama `v7-episodio-turno-con-relojes`**, salida de `separacion-episodio-turno`
  con `ingreso-manual-y-vm-por-horas` fusionada dentro. Las dos habían salido de
  `develop` y tocaban los MISMOS seis archivos de `v2/`, y ninguna incluía a la
  otra: pegar una sola habría borrado la otra en silencio.
- **Sello `7.01-episodio-turno-y-relojes`.** `NOVEDADES` queda con UNA entrada
  que resume la tanda completa (el servidor solo conoce el sello que arranca).
- Conflictos reales: solo el sello (index, empaquetador) y el catálogo de
  novedades. `api.gs`, `esquema.gs`, `mantenimiento.gs` y `svc_evoluciones.gs`
  se fusionaron solos — las dos tandas tocaban partes distintas de cada uno.
- **Batería: 126 verdes** (las 124 de develop + `episodio_turno` + `vm_por_horas`).

### 🪤 La trampa de la madrugada (vale para cualquier guardia futura)

Tras la fusión salieron TRES rojas —`episodio_turno`, `vm_por_horas` y
`pve_no_toca_los_dias`— todas con el número **exactamente uno menos**. No era
la fusión: eran las **02:00 en el contenedor**. La app cuenta contra `gDate`
(la fecha del TURNO) y antes de las 9 el turno lógico es «Noche del día
anterior», así que `gDate` iba un día atrás mientras los bancos se armaban con
`hoy()`. Las mismas guardias estaban verdes a las 18:00 del día anterior.
**Arreglo**: anclar `SHIFT='Dia'` y `gDate=hoy()` al cargar el index. Es la
hermana de la trampa de las fechas fijas del 9-sep, pero por hora del día.

Y una decisión de alcance: **`pve_no_toca_los_dias` mide con el interruptor
`VM_POR_HORAS` apagado**, como `dias_estadia` y `dias_soporte`. Lo que esa
guardia fija es que la PVE no mueve los contadores, no cómo se cuentan; la
cuenta por bloques de 24 h tiene la suya.

---

## v7.00-episodio-y-turno (11-sep-2026) — la rama paralela: cuatro casas para el dato

> ✅ **12-sep-2026 · Diego la instaló en su planilla nueva, la revisó y la
> aprobó**: «revisé y está bueno, me gustó; igual podría pulirse pero por ahora
> bien». Falta que diga qué pulir. **No pidió fusionar**: la rama sigue aparte.
> 🪤 Al instalarla, la app arrancó con «No se pudo verificar la conexión con el
> servidor» estando el servidor sano: era la IMPLEMENTACIÓN sirviendo una
> versión anterior al pegado, no el código. De ahí salió
> `herramientas/diagnostico.gs`.

Diego respondió los «cables sueltos» en bloque y dio la orden: «PROGRAMA todo
lo demás, ya que esto irá por rama paralela; lo que haré es iniciar otro Sheet
con otro nombre… al final dame el paquete de documentos para subir e
implementar en el nuevo archivo». Rama **`separacion-episodio-turno`**, salida
de `develop`. **No se fusiona ni se pega en producción sin su OK.** El paquete
completo (12 archivos para un proyecto de Apps Script nuevo) y el paso a paso
están en `INSTALAR_PLANILLA_NUEVA.md`; el plan, en `PRD_EPISODIO_Y_TURNO.md`.

### Qué trae

- **Esquema, aditivo**: hoja nueva **EVALUACIONES** (ID_EVAL · PATIENT_ID ·
  ID_CAMA · FECHA · TURNO · ESCALA · TOTAL · ITEMS_JSON · FIRMA · ORIGEN ·
  ID_EVOLUCION · ANULADA · TIMESTAMP); `DATOS_JSON` al final de TIMELINE;
  `ULT_MRC_FIRMA / ULT_FSS_FIRMA / ULT_PIM_FIRMA`, `AET_ACTIVA/NIVEL/FECHA` y
  `UPOT_ACTIVO/MEDIDAS/FECHA` al final de CAMAS_ESTADO. **EVOLUCIONES sigue en
  396 columnas** y `testEsquema` lo sigue asegurando: los 27 archivos que leen
  `EXT_OCURRIO` no se tocaron.
- **`svc_evaluaciones.gs`** (nuevo): `EPISODIO_ESCALA` (ECF, Barthel, Charlson
  → CAMAS_ESTADO, se corrige encima, hito «📐 ECF 4 (corrige 5) (MCC)»),
  `EVAL_REGISTRAR` (serie con firma desde la tarjeta), `GET_EVALUACIONES`
  (ordinal DERIVADO: 1ª, 2ª…), y `_evalDesdeEvolucion`: lo que un turno mide
  (MRC, FSS, CPAx, PIM, PEM, FEM, dinamo, eco, deglución) entra a la serie con
  la firma DEL TURNO, sin duplicar al re-guardar.
- **Cultivos «ambas»** (`_cultivoALaSerie`): la toma abre la entrada
  («pendiente», hora, tipos, ATB, firma de quien tomó); el resultado que llega
  en OTRO turno se escribe sobre esa entrada con `resultadoFecha/Firma`; el
  hito «Cultivo de secreciones» lleva el detalle.
- **SBC exige FSS** (`validarSBC`, cliente + servidor): KTM nivel 3 sin ningún
  FSS-ICU del episodio no guarda; el mensaje manda a medirlo ahí mismo.
- **Vía aérea solo por evento** (`validarTransicionVA` + fila «¿Qué pasó hoy
  con la vía aérea?» sobre el bloque, línea fina que bloquea el select, y el
  modal ⚠️ que ya no tiene «Guardar igual»: pide **motivo escrito**,
  `TRANS_MOTIVO`, que viaja al hito `via_aerea` y NO a EVOLUCIONES).
- **Hitos con detalle**: extubación, intubación, reintubación, TQT,
  decanulación y cultivo escriben `DATOS_JSON` (hora, tipo, «queda con»…).
- **Auditoría, huella F**: `auditoriaIntegridad()` recorre EVOLUCIONES +
  EVOLUCIONES_ARCHIVO y lista cada turno cuya vía aérea cambió sin casilla de
  evento — el caso de la cama 13.
- **Cliente**: chips de escalas en la tarjeta (📋 pendiente / valor), medir
  ECF/MRC/FSS/CPAx desde la tarjeta sin abrir la evolución («💾 Guardar en el
  episodio»), badge `MRC 36 · 02-09 · MCC`, banner del episodio arriba del
  formulario (nombre, día, VA, escalas, AET/UPOT), y AET/UPOT leídos de la
  cama en vez de heredados. La entrega imprime `MRC-SS 36 (02-09, MCC)`.
- Sello `7.00-episodio-y-turno`; `NOVEDADES` con el resumen para el equipo.

### Lo que se midió y se corrigió por el camino

- 🔴 **Corrección a lo que le dije a Diego el 11-sep**: afirmé que la fila
  heredada «ya afirma MRC 33, evaluado hoy, firmado por mí». Al programar se
  midió que `fillFormReplica` **no hereda las evaluaciones** (solo las recarga
  si `EVAL_FECHA` es hoy). El hueco real era la FIRMA y la SERIE, no una foto
  retocada. Va dicho en la entrega.
- 🪤 **`function guardar()` es propiedad no configurable de `window`**: en una
  guardia se puede pisar por asignación, pero `delete` no la devuelve. Guardar
  la real aparte y restaurarla.
- 🪤 **El simulador tiene el reloj fijo en julio** (`hoyISO()`); una guardia
  con navegador arma sus fechas con el `hoy()` del navegador, o «hace 1 día»
  son meses y el badge cambia de rama («hace 73d» en vez de la fecha).
- 🪤 **`auditoriaIntegridad` evaluada fuera del simulador necesita `Logger` y
  `ERR`** definidos antes, o el catch del final es el que revienta.
- 🪤 El anuncio de la extubación vive en la fila pero su casilla en el bloque
  PVE: `_evVAAnunciado` recuerda lo anunciado mientras se completa; se
  reinicia al abrir el panel.
- 🪤 La guardia del buzón lee **la primera clave de `NOVEDADES`** con una
  regex: un comentario entre la llave y la clave la deja ciega.
- Guardia nueva **`episodio_turno.js`** (esquema · servidor con simulador ·
  navegador; fechas relativas). Batería: **125 verdes, 0 rojas**.
- Ajustes de bancos: `ktm_no_se_pierde`, `guardado_viajes` (KTM 3 con FSS;
  TIMELINE comparada al ancho base y sin hitos `evaluacion`), `coordinacion`
  (tramo VNI con `TRANS_MOTIVO`), `reset` (EVALUACIONES se vacía).

### Fuera de esta tanda, a propósito

PWA + login real (espera a informática y cuatro decisiones de Diego),
laboratorio en CSV/TXT («omite por ahora»), y el reordenamiento completo del
modal (tanda ④ del camino por casas).

---

## v6.24-mauri-sin-suelo (9-sep-2026) — el huaso estaba parado sobre un ladrillo beige

Diego pidió **el mockup de la mascota de abajo**. Al capturar el botón real de
la app —no un dibujo, el `#tutBtn` de `v2/index.html` en Chromium— apareció un
defecto que la pantalla de carga escondía: **los doce cuadros del emboque traían
el suelo de arena del video**, y ese suelo es OPACO.

### Por qué no se había visto

En la pantalla de carga el dibujo va grande y sobre fondo claro: la arena pasa
por sombra. En el botón de la esquina son 62 px sobre una tarjeta —a veces sobre
el azul de una portada— y se veía un **ladrillo beige de borde duro** flotando
bajo los pies. Servi y las nueve poses de Mauri son transparentes; este cuadro
era el único que no.

Es el hermano de la trampa de la v6.23 («el fondo transparente venía PINTADO»):
ahí el generador había pintado el cuadriculado, acá el video traía piso dibujado.
**Quitar el cuadriculado no quita el suelo** — son dos cosas distintas y hubo que
mirarlas por separado.

### Cómo se recortó

Relleno por inundación desde el borde de abajo sobre los tonos cálidos de la
arena (R>G>B, claro), más los restos pálidos en la franja inferior, y **los
bolsones encerrados entre las piernas** —que no tocan ningún borde y por eso la
primera pasada los dejó como manchas blancas entre los zapatos—. Los zapatos y
el poncho quedan intactos porque son oscuros o no cálidos.

De regalo el archivo **bajó**: 8,1 KB → 6,1 KB por cuadro (los 12 del emboque
pasaron de 97 a 74 KB), porque la arena era lo más pesado de comprimir.

🪤 **La pantalla de carga NO tenía el problema**: sus doce cuadros ya venían
limpios. Se verificó cuadro por cuadro antes de tocarlos, en vez de aplicar el
recorte a ciegas a los 24.

### La guardia, y la primera versión que estaba mal

`fiestas_patrias.js` bloque **6b**. La primera redacción medía «¿hay algo opaco
en la fila de abajo?» y se puso roja con la pantalla de carga —**por los
ZAPATOS**, que llegan al borde y está bien que lleguen—. O sea la guardia tenía
razón en gritar y yo tenía mal la pregunta.

Lo que delata a un suelo no es que haya algo abajo: es que **cruza todo el
ancho**. Medido, no supuesto: con suelo la fila de abajo iba al **100 %**; sin
él la esquina marca **0 %** y los pies de la carga llegan a **26 %**. El corte
quedó en **60 %**, con margen para los dos lados. Poder de detección
comprobado: se volvieron a inyectar los cuadros viejos y la guardia se puso
roja (exit 1); restaurados, verde.

### Lo que se pega

Solo **index** (cohete) y **servicios** (por el aviso de novedades, que ahora
cuelga del sello 6.24). Sin cambio de esquema: **no hay que correr
`crearORepararEstructura()`** por esta versión.

🔴 Si la v6.23 no se pegó todavía —que es el caso—, **se pega esta en su lugar**:
trae todo lo de la 6.23 con los cuadros corregidos. Dos archivos distintos no
pueden llevar el mismo sello, por eso subió el número.

---

## v6.23-mauri-dieciochero (9-sep-2026) — los dos videos de Diego, convertidos a cuadros

Diego mandó **dos videos** de don Mauri de huaso: uno jugando al emboque y otro
con un terremoto en la mano. Su decisión: **12 cuadros a 5 por segundo**, el
terremoto en la pantalla de carga y el emboque en la mascota de abajo a la
derecha.

### El video no entraba, y por cuánto

| | |
|---|---|
| Cada video | **2,61 MB** · 8 s · 720×1280 · 24 fps · con audio |
| Metido en el index | crece a texto (+33%) y el cohete lo vuelve a convertir (+33%) |
| El archivo a pegar | pasaba de **1,78 MB a 6,4 MB** — 3,6 veces |

Convertido a **12 cuadros** por video, recortado y a la altura en que de verdad
se muestra: **177 KB los dos juntos** (104 KB la carga a 190 px, 73 KB la
esquina a 150 px). Es la misma técnica de las nueve poses de `MAURI`.

### 🪤 El «fondo transparente» venía PINTADO

Diego le pidió al generador fondo transparente y el archivo llegó con el
**cuadriculado dibujado dentro de la imagen**. Usado así, la pantalla de carga
habría mostrado los cuadritos.

Se recortó de verdad, y el detalle importa: **el cuadriculado son dos tonos
alternados; el blanco de los ojos es un solo tono**. Borrar «todo lo claro y
gris» dejaba a Mauri sin ojos. La regla que quedó: se borra la región solo si
adentro conviven los dos tonos, más todo lo que toca el borde.

### 🪤 La bandera 🇨🇱 no existe en Windows

No es cosa de que el emoji sea nuevo: **Windows nunca incluyó las banderas de
país** y Chrome dibuja las dos letras («CL»). Las banderitas que caen y la
guirnalda van en **SVG dibujado a mano**, como el ícono de cobas.

### 🪤 Y la que casi se escapa: MANDA SERVI

Al mirar la primera captura salía **Servi**, no Mauri: la mayoría del equipo
nunca cambió la mascota y `html[data-masc="servi"] .masc-persona{display:none}`
escondía justo la imagen que se estaba animando. **La celebración no la habría
visto casi nadie.** Ahora, durante la ventana, `.f18` destapa a Mauri por encima
de esa preferencia — cinco días al año, y pasado el 20 vuelve solo la elección
de cada uno. Sin esa captura esto se publica y no lo ve nadie.

### Cómo decide

- **`esFiestasPatrias(d)` recibe la fecha** para poder probarla: si dependiera
  del calendario, la guardia se ejecutaría de verdad una vez al año. Es la
  lección de esta misma mañana, aplicada de entrada.
- Ventana por defecto **16 al 20 de septiembre**, movible desde
  `CONFIG.FIESTAS_PATRIAS`. El defecto vive en el cliente porque **la pantalla
  de carga se pinta antes de que llegue la configuración**; lo que diga CONFIG
  queda anotado en el navegador y manda desde la carga siguiente (misma idea que
  el cumpleaños). Un valor mal escrito cae al defecto, no apaga la fiesta.
- **Gana el cumpleaños.** El 18 lo celebra todo el país y vuelve cada año; el
  cumpleaños es de una persona. Se invierte cambiando una condición.
- **A diferencia del cumpleaños, no hay que esperar al servidor**: el computador
  ya sabe qué día es, así que la primera carga ya celebra.
- Con «reducir movimiento» **no anima**: deja un cuadro quieto.

Guardia nueva `fiestas_patrias.js` (7 bloques, con la fecha inventada).
Batería: **124 verdes, 0 rojas**.

---

## v6.22-icono-cobas (9-sep-2026) — el botón del laboratorio lleva la marca que el equipo reconoce

Diego mandó la captura del ícono del escritorio: **el laboratorio es cobas**
(Roche). El tubo de ensayo dibujado en la v6.21 era genérico; el logo verde es
lo que el equipo ya identifica de un vistazo, así que el botón lo usa.

- Dibujado a mano en SVG, como la «A» de Synapse — **no emoji** (el Chrome del
  hospital no dibuja los posteriores a 2019) y **no imagen pegada** (engordaría
  el index sin necesidad).
- 🪤 **Costó dos pasadas de proporción**: a tamaño real la palabra se salía del
  marco y el ® se montaba sobre la «s». Ampliado ×6 se vio al tiro. La regla que
  queda: **un ícono con texto adentro se mira ampliado antes de darlo por
  bueno** — a 17 px «se ve bien» cualquier cosa. El ® se eliminó: a ese tamaño
  no aporta y era justo lo que chocaba.
- Lo que identifica al botón a 17 px es **el marco verde redondeado**, no la
  palabra. Si algún día hace falta más grande, se suben LOS DOS íconos a la vez
  (este y el de Synapse), nunca uno solo.
- Guardia: los dos botones tienen que ser SVG (si alguien los cambia por un
  emoji «para simplificar», sale roja) y el del laboratorio tiene que decir
  cobas.

Batería: **123 verdes, 0 rojas**.

---

## v6.21-atajo-laboratorio (9-sep-2026) — el botón del laboratorio, y dos guardias que se caían solas con el calendario

### 1. El hallazgo que originó el botón

Diego, desde su turno del 8-sep: **«me ahorré el clic del RUT con el botón de
Synapse… solo seleccionaba el ícono del paciente que quería revisar, con la otra
plataforma abierta, y así acceder de forma más expedita.»**

O sea usó el botón de Synapse **para otra cosa**: le importaba el RUT copiado, no
Synapse. El valor de ese botón nunca fue abrir el visor — fue **no teclear el
RUT**. De ahí sale este: el mismo atajo, apuntando al destino que de verdad usa.

- `🧪` en la tarjeta de la cama, al lado del de Synapse. Copia el RUT y abre el
  laboratorio. La dirección vive en **`CONFIG.LIS_URL`**; vacía, no hay botón.
- 🔴 **La dirección NO está en el repo**: es una IP interna del hospital y el
  repo sigue siendo público. Nace vacía en `esquema.gs` y la pega Diego en la
  planilla, igual que la de Synapse. **La guardia lo verifica de forma estática**
  (que `LIS_URL` nazca vacía y que no haya ninguna IP privada escrita ahí).
- El ícono es **SVG dibujado a mano**, no emoji, por la misma razón que la «A»
  de Synapse: un emoji nuevo sale como cuadrado en el Chrome del hospital.

🪤 **MEDIDO EN EL HOSPITAL, NO SUPUESTO (9-sep)**: el LIS solo se usaba en
Firefox porque así quedó instalado en los escritorios; **nunca lo habían
intentado en Chrome**. Diego lo probó y **carga — pero tuvo que instalar una
extensión**. Consecuencia de diseño: en un PC sin esa extensión la pestaña puede
no servir, así que **el copiado tiene que ocurrir pase lo que pase**. Por eso
aquí el orden importa el doble, y es el mismo que se pagó caro con Synapse el
4-sep: `window.open` consume la activación transitoria del clic y
`execCommand('copy')` después de eso devuelve `false` **en silencio**. Se copia
PRIMERO, siempre. El portapapeles de Windows es uno solo, así que copiar en
Chrome y pegar en Firefox funciona igual.

### 2. 🪤 Dos guardias se estaban poniendo rojas SOLAS al cambiar el día

Al correr la batería aparecieron dos rojas que **no tenían nada que ver con el
cambio**. Se comprobó con `git stash`: ya fallaban antes de tocar una línea.

La causa es la misma en las dos: **el banco de pruebas anclaba fechas fijas y la
app cuenta los días contra HOY.**

- `pve_no_toca_los_dias` clavaba el tramo en `'2026-08-25'` y esperaba `'16/13'`.
  Dos días después la app decía `'18/15'` — correctamente.
- `plantillas_evolucion` clavaba las dos PVE en septiembre y `_weanClase` mide
  «días desde la 1ª PVE» contra hoy: al pasar de 7 días el weaning dejó de ser
  *difícil* y pasó a *prolongado*, sin que nadie tocara nada.

**Las dos se arreglaron anclando con `hace(n)`** en vez de fechas escritas a
mano. La regla queda escrita en las dos cabeceras: *una guardia que se cae sola
por el calendario es peor que no tenerla, porque enseña a ignorar el rojo.*
Vale para cualquier guardia futura que toque días, fechas o relojes.

Batería: **123 verdes, 0 rojas**.

---

## v6.20-auscultacion-y-comodines (8-sep-2026) — la auscultación no pierde ruidos; y los bloques se pueden reescribir

Diego trajo dos cosas del turno: **«Álvaro me dijo que hay campos del texto
narrativo que no se están replicando, como la auscultación»** y, después de ver
el taller, **«no puedo personalizarlo, aparece el bloque completo — quiero
cambiar por ejemplo sedoanalgesia por sedado»**.

### 1. La auscultación narraba UN ruido de los que se anotaban

El formulario tiene un bloque «+ ruido» que deja anotar varios ruidos agregados
y los guarda en `EX_RUIDOS_JSON`. **El texto nunca los leyó**: `genTexto()` y su
espejo `generarTextoEvolucion()` miraban solo `EX_RUIDOS`/`EX_RUIDOS_LOC`, o sea
el del select. Quien anotaba crépitos bibasales *y* sibilancias difusas leía uno
solo en su propia evolución — y eso viajaba a la ficha del hospital.

- Fuente única nueva en el cliente: **`_auscRuidos()`** (junto a
  `ruidosExtraJSON`), que junta el del select con los del bloque, descarta los
  «Sin ruidos agregados» y devuelve `{con, sin, txt}` ya redactado con «y» antes
  del último. La usan `genTexto()` y el comodín `{ruidos}`.
- El servidor hace lo mismo leyendo `EX_RUIDOS_JSON` (paridad palabra por
  palabra: la guardia compara los dos motores).
- 🪤 **De paso salió un segundo error, más viejo**: con «Sin ruidos agregados» y
  SIN murmullo declarado, el servidor escribía `, sin ruidos agregados.` — con
  la coma suelta y sin la palabra «Auscultación», porque `exStr` partía vacío.
  Ahora los dos motores escriben `Auscultación: sin ruidos agregados.`
- Guardia nueva **`auscultacion_ruidos.js`**. Se comprobó su poder de detección:
  con el bug de vuelta (narrar solo `_auscCon[0]`) sale roja en dos bloques.

### 2. Tres bloques más que ninguna plantilla podía nombrar

Misma trampa que los diez de la v6.11, y no se habían visto: el motor escribe
`aet` (adecuación del esfuerzo terapéutico), `reing` (reingreso a UCI) y `upot`
(seguimiento por UPOT, test de apnea, medidas de protección de órganos), pero
ninguno estaba en `PLANT_ALIAS` ni en las listas de permitidos. Escribirlos
**rechazaba la plantilla entera**, así que la de Ingreso no podía nombrar el
reingreso. Ahora son `{aet}`, `{reingreso}` y `{upot}`, con su nombre legible en
`TXB_NOMBRE`.

### 3. Un bloque no se puede editar — para eso están los datos sueltos

Es la petición de Diego. Un comodín de **bloque** trae la frase que escribe el
motor y no se puede tocar por dentro; para redactarla con palabras propias hay
que reemplazarlo por una línea escrita a mano con comodines de **dato**. El
problema era que de esos casi no había: `{sedacion}` no tenía con qué armarse
(faltaban GCS por partes, S5Q y CAM-ICU) y la auscultación, los gases y las
evaluaciones no tenían **ninguno**.

Se agregaron **25 comodines de dato**: `gcs_o` `gcs_v` `gcs_m` `s5q` `camicu`
`mp` `ruidos` `ph` `paco2` `pao2` `hco3` `eb` `lactato` `sato2` `mrc` `fss`
`pimax` `dias_tot` `dias_tqt` `dva_n` `ipap` `epap` `flujo` `litros` `uma`.
Con ellos `{sedacion}` se reemplaza por
`Sedado en escalón {sedacion_escalon}, SAS {sas}. GCS {gcs} (O:{gcs_o}, V:{gcs_v}, M:{gcs_m}).`
— las palabras las pone el colega, el dato lo sigue poniendo el formulario.

- 🪤 **El S5Q se guarda como clave, no como texto** (`lt3`/`gte3`): el comodín
  tiene que traducirlo igual que el motor o la plantilla escribiría «S5Q gte3»
  en la ficha. Vale para cualquier dato futuro que salga de un select con
  `value` distinto del rótulo — el CAM-ICU es el otro caso (`pos`/`neg`/`ne`).
- Diez bloques quedaron con receta (día, sedación, hemodinamia, vía aérea,
  soporte, parámetros, auscultación, secreciones, gases, evaluaciones). Los
  demás son narrativa pura y **hoy no se pueden reescribir**: KTM,
  posicionamiento, cultivos, inhaloterapia, IMT, EMS, educación y los eventos.
  Fabricarles datos es trabajo por bloque, y se hace cuando Diego diga cuáles.
- Total: **38 comodines de bloque + 57 de dato = 95**.

### 4. Falsa alarma que conviene tener escrita: el 🫁

Yo mismo marqué en el taller que los íconos de «VM sin destete» e «Intubación»
usaban un emoji de 2020 y saldrían como cuadrado. **Estaba equivocado y no se
cambió nada**: ese emoji está en unos 25 lugares visibles de la app desde hace
meses —el título «🫁 Respiratorio» del formulario, el tablero de ventiladores,
la línea de tiempo, la entrega, la campana— y Diego nunca reportó cuadrados. La
regla de «nada posterior a 2019» sirve para elegir un ícono NUEVO; no es motivo
para barrer uno que el terreno ya probó. Lo que falló fue no mirar dónde más se
usaba antes de declararlo roto.

### El taller de evoluciones tipo

`https://claude.ai/code/artifact/2ca6d76b-8246-46f6-9638-c99cf0f8dd5a` — los 95
comodines con qué escribe cada uno, los 17 casos con la plantilla que hay hoy,
vista previa con la regla real de armado (`_plantRellenar`) sobre dos pacientes
inventados, y la receta «escrito a mano» de los diez bloques que la tienen, con
botón para meterla. Guarda solo lo que se escribe (capacidad `db`), así que lo
que Diego arme ahí se lee después y se lleva a `svc_plantillas.gs`.

Batería: **123 verdes, 0 rojas** (122 + `auscultacion_ruidos`).

---

## v6.19-nada-se-pisa-sin-guardar (7-sep-2026) — las ocho cascadas se deshacen; 0 de 99

Diego, decidiendo sobre el informe de las ocho cascadas: **«que restaure lo que
había al abrir el panel. Aunque entiendo que es solo en caso de error, entonces
que se restaure a lo que había al abrir el panel.»**

- **Deshacer simétrico, con una regla sola**: si el control vuelve al valor con
  el que se ABRIÓ el panel, lo que su cascada escribió vuelve también. Mientras
  el control esté en otro valor, **la cascada manda** — no se toca lo que
  alguien decidió a conciencia; esto es para el manotazo.
- La mecánica no vive dentro de cada manejador: hay una tabla `_CASCADAS`
  (disparador → campos que toca) y un oyente en el FORMULARIO. Al burbujear
  corre DESPUÉS del `onchange` propio del control, que es cuando hay que mirar
  si quedó algo por devolver. Agregar una cascada nueva es una línea en la
  tabla, no un `if` escondido en otra función.
- Cubre: `fVA`→Glasgow verbal (el «1T» del intubado), `cBNM`→Glasgow, S5Q,
  cooperación, KTM contraindicada **y el estado de la KTM**, `fSAS` y los tres
  Glasgow→la cadena de cooperación, `cHAct`→la fecha del filtro HME, y los
  tres modos por defecto de los paneles «queda con». Sobrevive a minimizar.
- **Resultado medido: 0 de 99 controles dejan rastro** (eran 9).
- Guardia nueva **`panel_no_pisa_datos.js`**: la misma prueba, permanente.
  Falla si un control nuevo —o un cambio en uno viejo— vuelve a modificar
  datos sin guardar. Es la red que faltaba: hasta hoy esta familia de errores
  solo se descubría en el hospital, con un paciente real de por medio.
  Batería **122 guardias**, todas verdes.
- Sin esquema; se pegan **index + servicios + api + esquema + mantenimiento**.

## v6.18-deshacer-por-el-blanco (7-sep-2026) — se probaron los 99 controles del panel, uno por uno

Diego: «quedé bastante preocupado con los datos que se pierden durante la
estadía… me gustaría que lo que se modifica no cambie nada hasta guardar, me
refiero a lo que pasó con los días de VM al cambiar vía aérea. ¿Eso podría
pasar con otros campos? Revísalo».

**Método**: en vez de leer código, se probó. Un arnés abre el panel con una
cama realista y, para CADA control con manejador (99), lo cambia, lo devuelve
a su valor original y compara una foto completa —todos los campos del
formulario más 16 variables internas (contadores, anclas, fases,
procedimientos)—. Cualquier diferencia tras cambiar y volver es un dato que se
modificó sin guardar. El panel se reabre entre control y control para que el
daño de uno no contamine al siguiente. Herramienta en el scratchpad
(`probar_controles.js`); vale la pena volver a correrla al tocar el panel.

**Resultado: 9 de 99 controles dejaban rastro.** Uno era un bug de la misma
familia del reportado y se arregla aquí; los otros ocho son cascadas clínicas
que actúan bien pero **no se deshacen**, y quedan para decidir con Diego.

- 🔴 **ARREGLADO — `fVA` pasando por la opción EN BLANCO.** El deshacer de la
  v6.16 vivía dentro del guardia `if(_vaAnterior && _vaAnterior!==va …)`. Al
  pasar por la opción vacía del select, `_vaAnterior` quedaba en `''` —
  falsy— y **el camino de vuelta no entraba al bloque**: los contadores
  seguían congelados (`_diasVMEpisodio 9 → 0`, `_diasVMPrevios 0 → 9`). O sea
  el arreglo de ayer cubría el camino corto y no el que pasa por el blanco.
  Ahora el deshacer se comprueba antes y por su cuenta: basta con volver al
  valor de llegada sin ningún evento declarado. Guardia `pve_no_toca_los_dias`
  bloque 1b, con el camino del blanco.
- **PENDIENTES DE DECISIÓN (informe a Diego)**, todos del mismo patrón —la
  cascada se aplica y no se revierte—:
  · `fVA` → `fGCSV` (con TOT la V del Glasgow es «1T»; al volver queda «5»).
  · `cBNM` → GCS O:1 M:1, S5Q «lt3», «No cooperador», KTM contraindicada
    Absoluta/BNM. Desmarcarlo no restaura nada: el paciente queda marcado no
    cooperador y con contraindicación absoluta que nadie escribió.
  · `fSAS`, `fGCSM`, `fS5Q` → la misma cadena de cooperación (`autoCoopera`).
  · `cHAct` (humidificación activa) → BORRA la fecha del filtro HME y
    desmarcarlo no la repone.
  · `cTqtO`, `cIntubO`, `poReintubSop` → dejan el modo del panel «queda con»
    en ACVC (bajo riesgo: solo pesa si el evento se declara).
- 🪤 Lección de método: el primer arreglo de una familia rara vez la cierra.
  Probar los 99 controles costó una tarde y encontró el hueco que la lectura
  del código no vio.

## auditoriaDeUso (7-sep-2026) — qué funciones se usan de verdad

Diego, camino a depurar pestañas y estadística: «siento que tenemos muchas
funciones que no están siendo exploradas, entonces podríamos centralizar y
acotar». Se decidió medirlo en vez de decidirlo por impresión.

- `auditoriaDeUso()` en mantenimiento.gs, de SOLO lectura: cuenta las acciones
  de AUDIT_LOG en total y en los últimos 30 días, ordenadas de más a menos, y
  lista las que NUNCA se usaron comparando contra el catálogo `AUDIT_ACCIONES`
  (las 30 acciones de escritura del dispatcher + las de coordinación).
- 🔴 **Lo que NO mide, escrito en el propio informe**: el registro guarda lo
  que se ESCRIBE, no lo que se MIRA. Las 19 acciones `GET_*` no dejan huella a
  propósito —nadie quiere un registro de quién abrió qué pantalla—, así que
  esto **no dice qué pestañas se visitan**. Para eso manda el criterio del
  equipo. Decirlo evita la conclusión falsa de «nadie usa Estadísticas».
- 🔒 No sale ningún dato de paciente: solo nombres de acción y cuentas. Los
  correos y las firmas del registro NO se leen — la pregunta es qué se usa, no
  quién lo usa.
- 🪤 Al mapear la cobertura, el primer grep dijo «solo 5 acciones auditadas»:
  el `_auditar` va en la línea SIGUIENTE al `case`, y el patrón de una línea no
  lo veía. Son 30. Vale para cualquier auditoría futura sobre api.gs.
- Solo toca `mantenimiento.gs`; **no cambia el sello** (el index no se toca) y
  viaja con la entrega de la v6.17.

## v6.17-los-tramos-de-vm-se-suman (7-sep-2026) — el total de VM se perdía al turno siguiente

Diego, al preguntarle cómo cuenta la unidad: «los días de VM se cuentan
corridos desde la primera intubación **pero son efectivos hasta la
extubación**; si requiere reintubación **se suma a un total de VM**, pero son
**días nuevos de VM desde la reintubación**».

- Esa regla ya estaba programada: al extubar, los días del tramo se pliegan a
  `DIAS_VM_PREVIOS`; al reintubar, `FECHA_INICIO_VM` arranca de nuevo; y la
  pantalla muestra «VM tot/ep» con total y tramo vigente. **No hacía falta
  ningún PRD ni modelo nuevo.**
- 🔴 **Pero el total se perdía.** `fillForm` (reabrir el turno propio) sí
  restauraba `DIAS_VM_PREVIOS` y `N_REINTUB`; **`fillFormReplica` no**. En el
  PRIMER turno nuevo tras una reintubación, `fillCama` los dejaba en 0, nadie
  los reponía, y el guardado escribía 0: los tramos anteriores desaparecían en
  silencio. Medido con la guardia: un paciente con 3 días previos + 13 del
  tramo mostraba **«13»** en vez de **«16/13»**, y la etiqueta «VM tot/ep»
  desaparecía. El error se comía un tramo entero de VM por episodio
  reintubado — y eso va al REM.
- **ARREGLO**: `fillFormReplica` repone los tres acumuladores del turno
  anterior (`DIAS_VM_PREVIOS`, `DIAS_VNI_PREVIOS`, `N_REINTUB`). El tramo
  vigente NO se toca: manda el ancla de la cama (regla de la v6.14).
- Guardia `pve_no_toca_los_dias` bloque 1c, con la regla de Diego citada.
  **Verificada su capacidad de detección**: sin el arreglo se pone roja en los
  tres asserts.
- 🪤 Al escribir la guardia puse «6/3» de memoria y salió «16/13»: la cama del
  arnés lleva 13 días de tramo, no 3. Era la expectativa la equivocada, no el
  código — conviene leer el número antes de acusar.
- Batería 121 verdes. Sin esquema; se pegan **index + servicios + api +
  esquema + mantenimiento**.

## v6.16-deshacer-el-manotazo (7-sep-2026) — equivocarse en el select ya no destruye los días

PRD dictado por Diego, con su historia:

> «Diego evoluciona a sus pacientes a cargo. Me equivoco y modifico la vía
> aérea pero no confirmo nada. Al terminar de evolucionar se da cuenta de que
> se reiniciaron los días de vía aérea y no se pueden corregir, lo que causa
> confusión y frustración en el equipo, además de datos falsos.
> **Cómo debería ser**: Diego se equivoca en vía aérea pero corrige de nuevo
> de Natural a TOT; por suerte aún no guarda y no se modificó nada. Los datos
> son cercanos a la realidad.»

- **CAUSA**: `cascadeVA` mutaba los contadores EN EL ACTO y de forma
  irreversible. TOT→Natural hacía `_diasVMPrevios += _diasVMEpisodio;
  _diasVMEpisodio = 0`, y el camino de vuelta Natural→TOT caía en la rama
  «primera intubación», que pone `_diasTOTBase = 0`. Medido con la guardia:
  **13 días de TOT quedaban en 0** sin haber guardado nada. Ese estado
  destrozado era además lo que viajaba después al servidor.
- **ARREGLO**: `_snapIniEstado()` —que ya existía y se llama en los cuatro
  caminos de apertura del panel— ahora guarda también los contadores. Si el
  select vuelve al valor con el que se ABRIÓ el panel y **no hay ningún evento
  declarado** (intubación, TQT, decanulación, extubación, reintubación,
  desvinculación), se restaura el estado de llegada tal cual y no se toca nada
  más. Con un evento declarado manda el evento: eso ya no es un manotazo, es
  el registro clínico. El deshacer sobrevive a minimizar el panel.
- **Sirve para cualquier camino**, no solo Natural→TOT: la guardia prueba
  TOT→TQT→Natural→TOT y también vuelve intacto.
- 🪤 La primera versión restauraba con `eval(k+'=…')` sobre las claves del
  snapshot. Se reescribió con asignaciones explícitas: en un archivo que se
  pega a mano, un `eval` es una trampa esperando.
- Guardia `pve_no_toca_los_dias` bloque 1b, con la historia de Diego escrita
  arriba. **Verificada su capacidad de detección**: sin el arreglo se pone
  roja con los 13 días en 0.
- Batería 121 verdes. Sin esquema; se pegan **index + servicios + api +
  esquema + mantenimiento** (los cuatro últimos vienen de la v6.15).

## v6.15-plantillas-solo-coordinacion (7-sep-2026) — las plantillas se apagan para el equipo

Diego: «en el editor de plantillas no salen todos los campos y tuvimos un
error con eso, por lo que por mientras te solicito volver al estilo de
evolución anterior a la plantilla, y que la plantilla esté solo habilitada
para el perfil del coordinador… una vez se arme la plantilla recién volver a
implementarla, ya que tuvimos problemas de experiencia de usuario negativas».

- **Interruptor en CONFIG: `PLANTILLAS_ACTIVAS`, FALSE por defecto.** Viaja
  en `_configUI()` y el cliente lo lee en `_plantHabilitadas()`. Encender es
  poner TRUE en la planilla: no se pega nada. Y si vuelve a molestar, se
  apaga igual de rápido.
- **Apagado = el motor de siempre, byte a byte.** `_plantActiva()` devuelve
  null y `_textoSalida()` es `genTexto()`. Es exactamente la promesa 1 de la
  tanda 3 («sin catálogo cargado, producción no cambia»): el motor nunca se
  fue, las plantillas solo lo envolvían. El 📋 y el ➕ desaparecen para el
  equipo; `plantElegir` no aplica nada aunque alguien lo llame.
- **Con sesión de COORDINACIÓN (🔐) el 📋 vuelve, pero solo como puerta del
  EDITOR**: menú reducido a «Nueva plantilla» y «Mis plantillas», sin nada
  que aplicar; el texto de coordinación también sigue siendo el motor. Así
  arman y previsualizan las de la unidad sin tocar ninguna evolución. Entrar
  y salir de la sesión repinta el 📋.
- **Los comodines del editor son TODOS**: la guardia cuenta los chips del
  menú contra `PLANT_COMODINES` (67, con los diez que faltaban desde la
  v6.11). Falta que Diego diga QUÉ campo no salía: si era uno de los diez, ya
  está; si es otra cosa, es el siguiente arreglo.
- Las plantillas personales que ya se crearon **no se pierden**: quedan en
  PLANTILLAS_EVOLUCION y vuelven a aplicarse al encender.
- NOVEDADES del buzón: la línea de plantillas ahora dice que quedan apagadas
  mientras coordinación las termina.
- Guardia `plantillas_evolucion` bloque 7 (diez asserts: motor exacto, sin
  📋 ni ➕ para el equipo, elegir a mano no aplica, coordinación ve el editor
  con todos los comodines y sin menú de aplicar, al salir se esconde, y el
  interruptor sembrado en CONFIG). El arnés de los bloques anteriores enciende
  el interruptor explícitamente. Batería 121 verdes. Sin cambio de esquema
  (la fila CONFIG nace con el próximo `crearORepararEstructura()`; hasta
  entonces manda el valor por defecto, FALSE).

## v6.14-manda-la-cama (7-sep-2026) — la cama 17 amaneció con los días en 0

Diego, desde el uso: «Aline evolucionó al paciente de la cama 17, registró
PVE/extubación: **no** —PERO NO EXTUBÓ— y le reinició los días de VM y de TOT
a 0. Recuerda que PVE no significa extubar, por lo que no debe tocar los
días». Y después: «el texto narrativo lo relata como día 0 pero días en la
unidad aparecen 10; tuvimos que añadir a mano los 6 días (3+3 previos)».

- **La PVE no tuvo nada que ver.** Se reprodujo el «No» sobre el formulario
  real: `_extOcurrio()` queda en falso, la vía aérea sigue en TOT, el soporte
  en VM y los contadores no se mueven. Fue el turno en que le tocó guardar,
  no la causa.
- 🔴 **CAUSA REAL**: `fillFormReplica` —el relleno del turno HEREDADO— copiaba
  el estado FINAL del turno anterior **por encima de la cama**. Con una fila
  previa que terminaba en «Natural / Ambiente», el formulario se abría
  diciendo que el paciente ya no tenía tubo, **aunque la cama decía TOT**. Y
  como los contadores se pintan desde la CAMA, seguían mostrando sus días:
  nada se veía raro en pantalla. Al guardar, el servidor comparaba
  `vaNew='Natural'` contra `vaAnt='TOT'`, concluía cambio de vía aérea,
  borraba FECHA_INICIO_VA y bajaba el soporte a Ambiente. Días de VM y de TOT
  a 0 — y los días de estadía intactos, porque esos cuelgan de FECHA_INGRESO,
  que nadie tocó. Eso explica exactamente los dos números que vio Diego.
- **ARREGLO — manda la cama.** La cama es el estado vigente: la actualiza cada
  guardado y cada corrección de coordinación. La fila del turno anterior es
  una foto que puede haber envejecido. Ahora el estado final heredado solo se
  usa cuando la cama no tiene vía aérea, y el soporte y el modo se replican
  únicamente si ambas coinciden en la vía aérea. Si discrepan, no se toca
  nada. `fillForm` (reabrir el turno PROPIO) no cambia: ahí el final sí es de
  ese turno.
- 🪤 **`regresion_ui.js` estaba fijando el bug**: exigía que un valor válido
  del turno anterior se replicara SIEMPRE, incluso pisando la cama. Se
  reescribió ese bloque con la razón escrita — una guardia que consagra un
  comportamiento equivocado es peor que no tenerla.
- Guardia nueva **`pve_no_toca_los_dias.js`** con la regla de Diego: ninguna
  variante de PVE (no · no corresponde · fracasada · superada sin extubar)
  mueve FECHA_INICIO_VA ni FECHA_INICIO_SOPORTE, ni en el formulario ni en el
  servidor; el turno anterior no destuba a la cama; y una extubación
  DECLARADA sí cambia el estado (se protege del accidente, no del registro
  verdadero). **Verificada su capacidad de detección**: sin el arreglo, se
  pone roja en los dos asserts del bloque 2.
- **`revisarRelojesCama`** en mantenimiento.gs, de SOLO lectura: imprime las
  tres anclas de una cama con sus días, las correcciones de coordinación y el
  recorrido de sus últimos diez turnos con la vía aérea y el soporte de cada
  uno. El turno donde el ancla saltó a su propia fecha es el que rompió la
  cuenta.
  🪤 **El botón ▶ del editor NO pasa argumentos** (lo preguntó Diego al tiro:
  «¿dónde corro revisar cama 17?»). Por eso SIN argumento la función revisa
  TODAS las camas ocupadas, marca las sospechosas —vía aérea puesta cuyo reloj
  arrancó DESPUÉS del ingreso sin que ningún turno declarara intubación, TQT o
  reintubación: la huella exacta del error— e **imprime el detalle de cada una
  ahí mismo**. Se elige en la lista, se aprieta ▶ y no hay que escribir nada.
  Sirve además para saber si el error alcanzó a otras camas en silencio.
- Batería **120 guardias, todas verdes**. Sin esquema; se pegan **index +
  servicios + api + mantenimiento**.

## v6.13-carga-de-cumpleanos (7-sep-2026) — la pantalla de carga celebra, y el que anuncia se ve

Diego: «cuando alguien esté de cumpleaños la pantalla de carga igual tendrá a
Don Mauri cumpleañero, pero **tu imagen celebrando**, que estaba muy buena, y
además agrégale confeti 🎊; y el que anuncia quién es, la imagen que yo te
pasé, pero **en una escala más grande porque se ve muy pequeño**».

- Quedan las DOS versiones, cada una donde luce: la **pantalla de carga** usa
  la pose `festejo` con gorro y globos compuestos encima —el montaje de la
  v5.90— más confeti cayendo sobre todo el telón; el **botón que anuncia**
  sigue con la ilustración propia de Diego (`cumple`, v5.98) y pasa de 62 a
  **92 px** (72 en el celular).
- 🪤 **El cumpleaños lo sabe el servidor y llega con el boot, o sea DESPUÉS de
  que la pantalla de carga ya se pintó.** No se puede saber antes sin inventar.
  Solución: el día queda anotado en el navegador (`rce_cumple_dia`), así que
  la primera carga del día en un computador sale sobria y todas las siguientes
  salen de fiesta. No se adivina nada — solo se recuerda lo que el servidor ya
  dijo, y la marca se borra sola cuando el cumpleaños pasa.
- El confeti son ocho 🎊 (emoji de 2010, que el Chrome del hospital sí dibuja)
  con retardo y duración propios para que caigan desordenados; se apagan
  enteros con «reducir movimiento» del sistema.
- El globo del saludo sube de 80 a 112 px: con la mascota crecida le quedaba
  encima.
- 🪤 Al probarlo: `mauriEstado()` sale por la puerta de atrás si
  `mascActual()!=='persona'`, y eso lee **localStorage**, no el atributo
  `data-masc`. Un arnés que solo pone el atributo mide la pose equivocada.
- Guardia `nota_synapse_cumple`: telón sobrio sin cumpleaños, pose festejo
  con él, gorro y confeti presentes, las ocho piezas con retardos distintos,
  el emoji correcto, el crecimiento 62→92, el día anotado y su borrado.
  Batería 119 verdes. Sin esquema; se pegan **index + servicios + api**.

## v6.12-novedades-para-el-equipo (6-sep-2026) — el buzón cuenta qué cambió, en palabras de la unidad

Diego: «que en las novedades de actualización salga un resumen de la
actualización para los colegas, algo simple».

- Hasta hoy el aviso decía «🚀 Se publicó la versión 6.11-comodines-que-
  faltaban» y nada más: el sello es lenguaje de programador y no le dice
  nada al que entra a evolucionar. Ahora hay un **catálogo `NOVEDADES`** en
  `svc_notificaciones.gs`, del sello a unas pocas líneas escritas para el
  equipo, y el aviso las lleva como detalle: «🚀 Novedades de la versión
  6.12» + qué botón apretar y qué pasa.
- 🔴 **La regla al escribir una entrada** (queda en el comentario del
  catálogo, porque es lo que se olvida): resume **todo lo que el equipo verá
  distinto al pasar a esa versión**, no lo que cambió en ella. El servidor
  solo ve el sello que ARRANCA: publicando de la 6.04 a la 6.12, las
  entradas del medio nunca se registran. La de la 6.12 cuenta la tanda
  entera (gases importados, bandeja, hoja del día, plantillas).
- Un sello **sin** entrada no es un error: sale el aviso escueto de siempre.
  Nada se inventa.
- El detalle se guardaba en una sola línea porque el buzón lo pintaba sin
  respetar los saltos: `white-space:pre-line` en la tarjeta, que de paso
  arregla las notas 📌 de varias líneas.
- Se respeta la regla de solo-agregar: mismo `origenId` `v:<sello>`, así que
  re-arrancar no duplica; si el resumen se corrige, entra fila nueva y la
  anterior queda.
- Guardia `buzon_campana` bloque 2b: que el sello con resumen lo lleve, que
  el título traiga solo el número, que venga en varias líneas, que **no haya
  jerga de programador** ni emojis posteriores a 2019, que ninguna línea pase
  de 170 caracteres, que no se duplique y que la pantalla respete los saltos.
  Batería 119 verdes. Sin esquema; se pegan **index + servicios + api**.

## v6.11-comodines-que-faltaban (6-sep-2026) — revisando las 17 de la unidad apareció un candado invisible

Diego: «revisemos la evolución tipo desde acá para dejar las de coordinación
listas». Se renderizaron las 17 semillas **con la app real** (motor de texto +
`_plantRellenar`) sobre un paciente de prueba, una por caso, y eso destapó
dos cosas que ninguna lectura del código habría mostrado:

- 🔴 **Diez bloques que el motor escribe y ninguna plantilla podía nombrar**:
  `intubacion`, `desvinculacion`, `aislamiento`, `auscultacion`, `cultivos`,
  `inhalo`, `vfon`, `imt`, `ems`, `educacion`. Están en `PLANT_ALIAS` —o sea
  `_plantDatos()` YA les daba valor— pero faltaban en `PLANT_COMODINES` y en
  `PLANT_COMODINES_SRV`, que son la lista autorizada: escribir
  `{intubacion}` hacía que `plantillaGuardar` rechazara la plantilla por
  «comodín desconocido». El código medio lo sabía: `PLANT_COM_EVENTO` ya
  nombraba `intubacion` y `desvinculacion`. Añadidos a las dos listas, **en
  el mismo orden** (la guardia las compara posición por posición).
- **Consecuencia visible del candado**: la plantilla de **Intubación** no
  podía nombrar su propio evento, así que el relato se inyectaba antes del
  «Plan:» y la intubación salía al FINAL, después de los gases. Corregida: la
  semilla ahora dice `{intubacion}` en el tercer renglón.
- **Destete por TQT**: la línea era `{dia} {fase} {weaning_grado}.` y con
  `{fase}` vacío quedaba «…adquirida en la comunidad. weaning difícil» —
  minúscula pegada a un punto, porque la mayúscula solo se aplica al primer
  carácter de cada renglón. El grado pasa a su propia frase.
- Página de revisión publicada con las 17 (texto generado + estructura):
  `https://claude.ai/code/artifact/6bfc0c67-d807-4cc8-a234-f2fe6d28d85b`
- 🪤 **Método que vale la pena repetir**: leer una plantilla no dice nada;
  hay que RENDERIZARLA. El escenario de prueba también engaña — la primera
  corrida decía que Reintubación y Prono no narraban su evento, y era el dato
  falso (una reintubación sin extubación previa, un prono sin la posición
  marcada). Antes de acusar a la plantilla, revisar el escenario.
- **Esperando decisión de Diego** (en la página): si «Sin novedades» debe
  incluir HDN y neurológico; si el orden distinto de Rehabilitación y Prono
  le sirve; y en qué plantillas quiere los cultivos y el aislamiento, que
  recién ahora se pueden nombrar.
- Batería 119 verdes. Sin esquema. Se pegan **index + servicios + api**.
  🔴 Las semillas solo se escriben en una hoja PLANTILLAS_EVOLUCION **vacía**:
  si ya se sembró, las dos corregidas se editan desde «Mis plantillas» (o se
  borra la hoja y se vuelve a correr `crearORepararEstructura()`).

## v6.10-cultivo-en-la-hoja (6-sep-2026) — el último cultivo, en la última fila de observaciones

Diego, viendo el mockup de las cuatro camas: **«agrégale además en
observaciones, pero en la última, la fecha del último cultivo y su
resultado»**.

- `ultimosCultivos(pids)` en `svc_entrega.gs` (acción `GET_ULT_CULTIVOS`):
  devuelve por episodio el último estudio microbiológico con su fecha, su
  nombre y el resultado más reciente escrito en el episodio
  (`EX_CULT_RESULTADO`). El catálogo de nombres que cuentan como cultivo
  dejó de estar escrito dos veces: ahora es `_ENT_RE_CULTIVO`, que comparten
  la entrega de turno y la hoja.
- Va por **PATIENT_ID**, así que la cama que cambió de ocupante no hereda el
  aspirado del anterior — la misma trampa que la entrega ya había pagado.
- En la hoja ocupa la **última celda de observaciones** (la fila de PCT):
  «Cultivo de secreciones 02-09: **Klebsiella pneumoniae BLEE**». **Sin
  asterisco a propósito**: en esta hoja el asterisco significa «lo copió la
  máquina desde el PDF del laboratorio», y el cultivo lo escribe la unidad.
  Con la muestra tomada y el informe sin llegar dice «resultado pendiente»,
  que también es información.
- Sale **aunque no haya gas importado**: son datos distintos y viajan por
  caminos distintos.
- 🪤 La primera versión leía EVOLUCIONES con `repoLeerColumnas` y `columnas.js`
  se puso roja con razón: **`svc_entrega.gs` también escribe**, y un objeto
  parcial guardado por error dejaría en blanco las columnas que no se
  pidieron. Se cambió a `repoLeerFiltrado` por PATIENT_ID: filas completas,
  solo las de los pacientes presentes.
- El viaje se suma a los dos que ya hacía la impresión (reintubaciones y
  gases) y los tres van **en paralelo**: la hoja no espera tres veces. Si
  alguno falla, su casilla sale en blanco y la hoja igual se imprime.
- Guardia `gsa_importada` bloque 5: la celda, la negrita, el «pendiente», el
  sin-asterisco, que sale sin gas y que sin cultivo queda en blanco.
  Batería 119 verdes. Sin esquema; se pegan **index + servicios + api**.
- 📌 **Anotado por Diego para lo siguiente**: «la parte posterior sale
  apilada, no en el formato correcto» — la carilla 2 (neuromuscular) de la
  hoja impresa. Sin diseñar todavía.

## v6.09-lab-en-observaciones (6-sep-2026) — la hoja impresa vuelve a sus filas; Hb, Hto y K⁺ a observaciones

Diego, al confirmar el flujo de los gases: **«lo que me importa es GSA a la
columna definida. Hto y Hb en observaciones. K⁺ igual.»** Cambia la decisión
del 2-sep («Hb y Hto en fila propia», que la v6.01 había programado tras
medir que cabía): la hoja impresa **vuelve a las filas del formulario
oficial** (pH · PaCO₂ · PaO₂ · HCO₃ · EB · SatO₂ · PaFi · Lactato · PCR ·
PCT) y **Hb, Hto y K⁺ van SIEMPRE en la columna de observaciones**, en
negrita con flecha cuando se salen del corte. Plaquetas, INR y glicemia
siguen apareciendo solo alterados, como estaba. Solo index; guardia
`gsa_importada` bloque 5 ajustada. Y quedó confirmado el flujo tal como él lo
describió: PDF a la carpeta → GSA_IMPORTADAS por RUT → a la hoja cuando se
imprime (o desde la bandeja 📥 si el RUT no calzó).

## v6.08-bandeja-de-gases (6-sep-2026) — «si la info está en la base, ¿no es más fácil emparejar desde ahí?»

Diego, al leer el arreglo de la v6.07: **«pero si la info está en base de
datos, ¿no es más fácil emparejar desde ahí a la hoja de registro?»**. Tiene
razón a medias, y la mitad que tiene razón valía una versión.

- **Lo que SÍ está en la fila sin emparejar**: los valores del examen, la
  petición, el nombre del archivo y —si el parser las leyó— la fecha y la
  hora. O sea el trabajo caro (leer el PDF) ya está hecho: **no hay que
  volver al PDF para nada**.
- **Lo que NO está, y por eso la app no puede sola**: el RUT y el nombre. La
  regla dura del PRD dice que sin certeza no se guarda identidad, así que la
  fila es un examen sin dueño. La máquina ya hizo su intento y falló; no hay
  un segundo dato con el que reintentar. **Lo que falta lo pone una
  persona** — y eso es exactamente lo que faltaba construir: el PRD ya decía
  «el archivo queda en una bandeja para hacerlo a mano», pero la bandeja
  nunca se hizo.
- **La bandeja (📥 Sin emparejar, al lado del 🧪)**: lista cada examen con
  sus valores a la vista (para reconocerlo), por qué no se emparejó, un
  selector de cama, y fecha y hora si el informe no las traía. Dos clics y el
  gas queda en el paciente: aparece en la hoja diaria y en la impresa. Se
  abre sola después de importar si algo quedó pendiente.
- **La ayuda que sí se puede dar sin adivinar**: Diego nombra los PDF por
  cama («gsa7.pdf» = cama 7, dato suyo del 6-sep). El número del nombre se
  ofrece como **sugerencia** —preseleccionada, con el nombre de quien está en
  esa cama— pero **nunca se aplica sola**: un PDF mal nombrado pondría un gas
  en la cama equivocada, que es justo lo que la regla dura evita.
- **🗂️ Descartar** para el informe que no es de la unidad: no borra, marca la
  fila `descartado` con quién y por qué, y saca el PDF de la bandeja.
- Todo pasa por `conLock` y por `_auditar`; la fila que no vale se descarta,
  nunca se borra; y la bandeja **no devuelve RUT ni nombre del paciente**
  (assert en la guardia).
- 🪤 El arnés de la guardia no tenía `repoActualizar` (solo `repoActualizarDonde`):
  sin ese shim la asignación fallaba en silencio dentro del try. Añadido.
- Guardia `gsa_importada.js` bloque 3c: sugerencia por nombre, los rechazos
  (sin cama, cama vacía, id inexistente, ya asignado), el turno calculado con
  la misma regla, el PDF a «copiados», la privacidad, y **la prueba que
  importa: después de asignar, `gsaDelDia` ya lo entrega para la hoja
  diaria**. Batería 119 verdes. Sin cambio de esquema: se pegan **index +
  servicios + api**.

## v6.07-gases-texto-de-drive (6-sep-2026) — el gas se importaba pero no llegaba a la hoja diaria

Diego, después de probar el importador en el hospital: «ya las importa a la
base de datos sin embargo no las pasa a la hoja diaria, me da la impresión
que es porque falta que rescate el id y la hora».

- **Diagnóstico** (sin poder correr Drive desde aquí; el síntoma calza
  exacto). El parser de la v6.01 leía el informe **línea por línea**: la
  etiqueta y su valor tenían que caer en el mismo renglón. Eso era verdad en
  la capa de texto del PDF (con la que se probó, `pymupdf`), pero el servidor
  saca el texto con la **conversión PDF→Documento de Drive**, que no respeta
  las columnas: «Fecha de Ingreso :» queda en un renglón y «04/09/2026
  03:41:37» en otro. Sin fecha → sin hora → «sin fecha de toma» → la fila se
  escribe SIN PATIENT_ID (`sin_emparejar`), y la hoja diaria busca por
  PATIENT_ID. Exactamente «falta el id y la hora».
- **Arreglo**: `gsaParsear` busca cada etiqueta en el texto ENTERO (bandera
  `m`) y toma el valor de la VENTANA que sigue, saltos de línea incluidos;
  la regla de corte no cambia (una palabra antes del número = no hay valor,
  así un examen vacío no se roba el número del siguiente). La hora puede
  venir pegada a la fecha, en el renglón siguiente, o no venir: entonces vale
  la del «Fecha de Informe» (queda dicho en DETALLE: «hora tomada del
  informe»; solo decide el turno).
- **Reintento solo**: cada corrida recorre también la bandeja «sin
  emparejar». Si ahora empareja (el parser arreglado, o el RUT que se
  registró en la cama después), se importa, la fila vieja queda marcada
  `reintentado` (no se borra) y el PDF pasa a «copiados». Si sigue sin
  emparejar, no se anota otra fila. O sea: **con pegar servicios, la próxima
  corrida (botón 🧪 o las 06:30) recupera los PDF que ya fallaron**.
- **`gsaDiagnostico()`** para el editor: toma el primer PDF de la entrada (o
  de «sin emparejar»), lo convierte por el mismo camino y escribe en el
  registro qué entendió (RUT tapado, petición, fecha, hora, valores,
  episodio) y los primeros 40 renglones del texto que devolvió Drive. Es la
  forma de ver el formato real sin adivinar.
- El DETALLE de un RUT válido que no empareja ahora dice qué revisar («ninguna
  cama ocupada ni egreso lo tiene registrado… revisar el RUT en la ficha de
  la cama»): es la otra causa posible del mismo síntoma, y Diego la lee en
  la hoja.
- Guardia `gsa_importada.js`: bloque 1b (texto partido por renglones como lo
  devuelve Drive, hora en renglón aparte, hora del informe, examen vacío) y
  3b (reintento de la bandeja). Batería 119 verdes. Sin esquema. Se pegan
  **index + servicios** (el index solo por el sello).

## v6.06-entrega-bn-de-manuel (6-sep-2026) — lo que Manuel publicó el 2-sep y la tanda pisó

Diego, antes de fusionar: «revisa lo que hizo Manuel antes de que
comenzáramos a trabajar para no pisar su progreso». Se revisaron TODAS las
ramas remotas contra `main` y contra `filtros-vence-hoy`:

- `manuel/velocidad-arranque` → ya en main por contenido (4f27572). Nada.
- `entrega-blanco-negro-linea-tiempo` (Manuel, 1–2 sep, sello
  **5.86-entrega-bn-negrita**, «ya publicada en producción» según su commit
  94c52ee) → **NO estaba en main ni en develop**, y la tanda v5.86→v6.05 se
  publicó encima: en el hospital corría SIN su trabajo. Su mitad del 30-ago
  (texto congelado, Preview retirado, conciliación del REM) sí la traía la
  rama porque nació del mismo tronco; lo que faltaba y se traspasó a mano:
  · `svc_entrega.gs`: **negrita** en Extubación · Reintubación · TQT ·
    Desvinculación · Prono · Supino, y el evento nuevo **«🔄 Cambio de
    soporte: VNI → Oxigenoterapia fecha · turno»** para episodios no-TQT
    (`_SOP_ETIQ`, `_sopAnterior` se resetea en TQT, `_yaNarrado` evita
    duplicar el cambio cuando ya lo cuenta una intubación/extubación/TQT/
    desvinculación). El conteo de bloques de 12 h lo quitó él mismo
    (68299af): no se trae.
  · `index.html`: el bloque `@media print` **BLANCO Y NEGRO** de la entrega
    (todo el texto negro, chips con borde, franja «sin evolución» invertida,
    ficha heredada con borde discontinuo, `<b>` rojo → subrayado).
    🪤 **Su regla del chip de cama (fondo negro, número blanco) NO se trajo**:
    es exactamente el «cuadro negro» que Diego reportó el 4-sep y que la
    v5.92 dejó blanco con borde. Las dos reglas viven en el mismo bloque; la
    de la v5.92 manda y el comentario lo explica.
  · `build/medir_entrega.js`: `construirEventos(i, carga)` con los eventos en
    `<b>`, para que el presupuesto de hojas mida el costo real de la negrita.
  Su patch no aplicaba limpio (la v6.00 cambió el contexto de la PVE en
  `_entFicha`): se aplicó por reemplazo exacto de cada línea.
- `fix/la-vni-viaja-al-rem-hospital` (22–25 ago) → **queda SIN fusionar, a
  propósito**. Los inicios de VNI en el 601171 ya están en main; lo que
  sobra son 8 archivos que nadie documentó en CLAUDE ni en la bitácora:
  `svc_rem_puente.gs` (el REM del mes «viaja solo» a otra planilla, «REM
  Hospital»), `demo_datos.gs` (559 líneas de pacientes ficticios),
  `build/paquete_maqueta.js` y las guardias `puente_rem.js` /
  `maqueta_demo.js`. Es una integración con un destino externo que Diego no
  ha aprobado: se le pregunta a él y a Manuel antes de tocarla.
- Rama `prototipo-plantillas-evolucion`: sigue sin fusionar, por regla.

Fusión: `filtros-vence-hoy` → `develop` (`--no-ff`) → `main` (`--no-ff`),
pedido explícito de Diego («fusiona la rama una vez que compruebes qué hizo»).
Sin cambio de esquema. Batería: **119 verdes, 0 rojas**; espejo regenerado.
Se pegan **index + servicios** (la v6.05 del ícono va incluida).

## v6.04-plantillas-desde-el-texto (6-sep-2026) — los chips no sirvieron; la plantilla nace en el cuadro de texto

Diego probó los chips de la v6.02 en el hospital: «se me hace enredado…
me gustaría que fuera como TrakCare: en la esquina inferior derecha un
símbolo de plantilla, e incluso al seleccionar texto, abajo a la izquierda,
un signo más en un cuadro verde para crear nueva plantilla… que la
plantilla se adapte a los comodines… será solo narrativa… una evolución
tipo general y una personalizada anclada a la firma, además personalizadas
según situación». Pidió feedback sin condescendencia y mockup
(`https://claude.ai/code/artifact/04cd98f0-06cc-419f-9895-aa6f2d6f9a79`) y
dijo **sí a las cuatro decisiones**:
① comodines por DATO y por BLOQUE, los dos en el menú · ② la evolución tipo
se aplica SOLA al abrir la cama · ③ las de la unidad las publica solo
coordinación con clave · ④ las frases fijas se permiten, con aviso ámbar.

**Lo que cambió** (index + servicios; la hoja PLANTILLAS_EVOLUCION, el
servicio, la semilla y la guardia de la v6.02 se conservan):
- **Se quitó la barra de chips.** Las dos puertas viven en el cuadro de texto:
  el 📋 abajo a la derecha (con cuántas tengo y cuál está en uso) y el ➕
  verde abajo a la izquierda, que aparece mientras hay texto seleccionado.
- **Quién gana, sola**: mía·situación → mía·general → unidad·situación →
  unidad·general → motor libre. La situación la detecta el formulario
  (`_plantCaso`). Si la plantilla no nombra los eventos, el relato del turno
  (PVE, extubación, reintubación, TQT, decanulación…) entra solo antes del
  Plan (`{relato}`).
- **Des-rellenar** (`_plantDesrellenar`): las frases seleccionadas se
  convierten en plantilla. Por BLOQUE, una frase idéntica a una del motor se
  vuelve el comodín de su bloque (la etiqueta `_B` de `_TXB_ULT`). Por DATO,
  cada valor del formulario que aparece en la frase pasa a su comodín, con
  su contexto (`pre`/`post` en `PLANT_DATOS`): «SAS 1 (meta 1)» → «SAS {sas}
  (meta {sas_meta})». Lo escrito a mano queda FIJO y el editor lo lista en
  ámbar («saldrá igual en todos tus pacientes»).
- 31 comodines por dato nuevos (`PLANT_DATOS`: vt, fr, peep, fio2, spo2,
  pafi, dias_vm, diagnostico, sas, gcs, hdn, secr_tipo…) + `{relato}`.
  🪤 Un comodín por dato NO puede llamarse igual que uno por bloque:
  `via_aerea` pisaba la frase del motor con «TOT» — se llama `via_aerea_tipo`.
  🪤 `fio2`/`spo2` llevan dígito: las expresiones `[a-z_]+` los dejaban con
  llaves; ahora `[a-z0-9_]+` en cliente, servidor y guardia.
- Servidor: `PLANT_COMODINES_SRV` = la lista del cliente (56); por eso se
  pega también **servicios**.

**🪤 La interacción P-VM se arrastraba como asincrónica** (Diego, mismo
mensaje: «en el texto queda mal»). Dos rendijas: el selector `sAdapt` vive
dentro de `renderParams` y se re-dibujaba con el valor de la cama ANTERIOR
abierta en la sesión; y `fillFormReplica` lo heredaba del turno anterior.
Ahora parte vacío al abrir cualquier cama y NO se replica (solo `fillForm`,
al reabrir un turno guardado, lo recupera). Guardia
`interaccion_no_se_arrastra.js`.

- Batería: **119 verdes**. Se pegan index + servicios; sin cambio de esquema.

## v6.03-tooltip-y-rx (6-sep-2026) — dos detalles vistos en el hospital

Diego pegó la v6.02, corrió `crearORepararEstructura()` y probó en el
Chrome del hospital. Dos observaciones, las dos solo index:

- **Tooltip del badge «MRC/FSS no evaluables aún»**: «está bien… pero
  muestra el tooltip acotado: Sin medir: Motivo». Ahora dice
  `Sin medir: No cooperador` (la cooperación registrada) o «Sin medir:
  cooperación sin registrar».
- 🪤 **El emoji 🩻 sale como un cuadrado en el hospital.** Es Emoji 14
  (2021) y la fuente de Windows 10 no lo trae. El botón de Synapse pasó a un
  **SVG propio** (`_RX_SVG`, un recuadro con «Rx») que se dibuja igual en
  cualquier equipo; el checkbox de traslado a imagenología y el diálogo usan
  🖼️ (Emoji 1.0). Regla para el futuro: **no usar emojis posteriores a 2019
  en la interfaz** — el equipo del hospital corre Windows 10.
- Batería: 118 verdes.

## v6.02-plantillas-de-evolucion (6-sep-2026) — la tanda 3 llega a producción, en modo chips

Diego, 5-sep: «la selección de plantilla… como chips, por mientras». Se portó
el prototipo de la rama `prototipo-plantillas-evolucion` (solo el modo chips;
el modo «evolución tipo + relato» queda en esa rama como banco) a la línea de
producción, con persistencia real.

- **Hoja nueva `PLANTILLAS_EVOLUCION`** (26ª): ID · DUENO (firma o `UNIDAD`) ·
  CASO · NOMBRE · CUERPO · ACTIVO · ORDEN · ACTUALIZADO · ACTUALIZADO_POR.
  EVOLUCIONES no cambia por esto (NO2 del PRD). El reset la CONSERVA (es
  configuración). `crearORepararEstructura()` siembra las **13 de la unidad**
  (más «general» y «PVE superada sin extubar» del PRD hermano) solo si la hoja
  está vacía.
- **`svc_plantillas.gs`**: `plantillasListar` (viaja en GET_BOOT),
  `plantillaGuardar` y `plantillaDesactivar`. Reglas del servidor: una de la
  UNIDAD exige sesión de coordinación viva (`coordExigirSesion`, como toda
  COORD_*); comodín desconocido rechaza el guardado; nombre ≤ 40, cuerpo ≤
  4000, caso del catálogo; editar la de otro se rechaza (el cliente la copia
  como propia); nada se borra, se retira (ACTIVO=false).
- **Cliente**: barra bajo la fase clínica (fila «Evento del turno» + fila
  «Plantilla»), el caso se deduce del formulario (reintubación > TQT >
  decanulación > PVE superada sin extubar > extubación/autoextubación > PVE
  fracasada > VM sin destete > destete diferido > ingreso > prono > destete
  por TQT > rehabilitación), la sugerida va en ámbar y se fija al tocarla;
  catálogo en tres estantes (colega de la cama → unidad → otros); «Motor
  libre» vuelve al texto de siempre. Los comodines son los BLOQUES del motor
  (`_B` / TXB): el dato sigue saliendo del único motor y `TEXTO_GENERADO`
  viaja tal cual (paridad). Regla madre intacta: sobre texto tocado o guardado
  se pregunta con `uiConfirm`.
- **Editor con dos puertas** (Diego, 4-sep): el ✏️ de la barra y «⚙️ Mis
  plantillas…» al final del catálogo. Nadie parte en blanco (esqueleto con
  comodines o copia de la sugerida); comodines SOLO por menú (un typo se ve en
  rojo en la vista previa y no sale al servidor); **vista previa obligatoria**
  con el paciente abierto; la de la unidad sin clave se abre como «copiar como
  mía»; 🗂️ Retirar para las propias.
- 🪤 Al portar: un `const` declarado dentro de `eval()` no sale al módulo de la
  guardia (las listas del servidor se leen del fuente por regex); y
  `abrirPanel` pide GET_EVO_TURNO cuya respuesta corre `aplicarFirmaTurno` y
  deja la firma en '' — en el arnés la firma se fija DESPUÉS de esperar.
- Guardia `plantillas_evolucion.js` (servidor + paridad de listas cliente↔
  servidor + pantalla). **Cambia esquema** (hoja nueva) ⇒ el MISMO
  `crearORepararEstructura()` de la tanda.

## v6.01-gases-del-laboratorio (6-sep-2026) — el gas de la mañana llega solo desde el PDF

La historia del PRD (Diego, 2-sep): gases a las 04:00, resultado a las 06:00,
hoja impresa a las 07:00… y los valores pasados a mano a las 10:00. El 6-sep
mandó **cuatro PDF reales** del laboratorio (gsa1 = cama 1, etc.) y confirmó
que **no exporta CSV**. Medido con los PDF: **traen capa de texto** (no hace
falta OCR), y el texto repite los glifos de los valores en negrita («9.99.9»
por 9,9 — los críticos, marcados «**»).

- **Hoja nueva `GSA_IMPORTADAS`** (25ª): PATIENT_ID · cama · FECHA/HORA de la
  toma · TURNO_KEY · pH · PaCO₂ · PaO₂ · HCO₃ · EB · SatO₂ · FiO₂ · PaFi ·
  lactato · Hb · Hto · plaquetas · INR · K⁺ · Na⁺ · glicemia · PCR · archivo ·
  petición · ESTADO (`ok` / `sin_emparejar`). **Guarda PATIENT_ID, nunca el
  RUT ni el nombre del informe.** El reset la vacía.
- **`svc_gsa.gs`**: carpeta de Drive `RCE-KINE — Gases del laboratorio`
  (CONFIG `GSA_CARPETA_ID`, se crea sola); PDF→texto con la **API de Drive**
  (copiar como Documento + exportar texto plano, con el alcance `drive` que el
  proyecto YA tiene: sin servicios avanzados ni permisos nuevos);
  `gsaParsear` tolerante al orden (RUT, Nº petición, «Fecha de Ingreso» =
  fecha/hora de la toma, valores; PaFi 2.34 mmHg/% → 234; `_gsaDesdoblar`
  parte «14.314.3» y NO parte «55»); emparejamiento por RUT contra la cama
  ocupada o el egresado cuya estadía contiene la fecha (`_gsaEpisodioPorRut`,
  con `rutValido` como verificador gratis); **regla dura**: sin certeza no se
  escribe en nadie; petición repetida no se importa dos veces; el PDF se MUEVE
  a `copiados` o `sin emparejar` (nunca se borra); resumen al buzón (tipo
  `gsa`, 🧪).
- **`turnoLogicoServidor`** en `infra_fechas.gs`: espejo de `_turnoLogico`
  del cliente con los mismos cortes de CONFIG (04:00 → NOCHE del día
  anterior). La guardia compara los dos lados, también con cortes cambiados.
- **Disparador** `instalarTriggerGSA()` (06:30 aprox., diario) + botón
  **🧪 Importar gases** en la barra de Registro (acción `GSA_IMPORTAR`,
  auditada) para la noche que los PDF lleguen tarde.
- **Hoja impresa** (`rkHojaHTML`): el gas de la mañana en la **1ª columna** de
  laboratorio con **asterisco** (= vino del lab), **negrita + flecha ↑↓** para
  lo fuera de rango (se imprime en B/N), **Hb y Hto en fila propia**, y en
  observaciones solo lo alterado (Plaq · K⁺ · INR · Glic). Cortes de Diego:
  Hb < 7 · Plaq < 100 · K⁺ < 3,5 o > 5,5 · pH < 7,30 o > 7,50 · PaCO₂ > 50 ·
  PaFi < 200; **supuestos míos**: INR > 1,5 · glicemia < 70 o > 180. Los
  gases viajan con `GET_REINTUB_N` al imprimir (`GET_GSA_DIA`, misma espera).
- **Hoja diaria** (historial): `GET_HISTORIAL_PACIENTE` trae `gsa`; la fila
  GSA **mezcla** el gas importado (chip 🧪 lab + hora) en la columna del turno
  aunque ese turno no tenga evolución todavía, y una fila nueva «Hb / Hto /
  Plaq / K⁺».
- **Nada entra a la evolución ni al REM** (decisión de Diego). Guardia
  `gsa_importada.js` con un informe sintético en el formato real (datos
  inventados). **Cambia esquema** ⇒ `crearORepararEstructura()`.
- Pendiente de terreno: la conversión de Drive puede ordenar el texto
  distinto que la lectura local; el parser es tolerante, pero el primer PDF
  real que se importe en producción hay que mirarlo (buzón + hoja).

## v6.00-pve-superada-sin-extubar (6-sep-2026) — tanda 2a, el PRD aprobado

- Rama «superada» con **«¿Se extubó?»** (Sí por defecto = todo como hoy; No →
  razón obligatoria: pabellón/procedimiento programado · indicación médica ·
  sin condiciones de vía aérea · se difiere · Otra con detalle) y se esconde
  hora, soporte PE, evaluación post y reintubación anidada.
- **El candado**: `_extOcurrio()` y `_extTipo()` dejan de asumir «superada =
  extubado»; el servidor valida (`validarPVE`: razón obligatoria, «Otra» con
  detalle, no puede venir EXT_OCURRIO a la vez, solo sobre superada) y el
  guardado **limpia** hora/tipo/PE/post si viene la marca; sin la marca la
  razón se vacía (promesa 3).
- Dos columnas al final de EVOLUCIONES: `PVE_SUP_SIN_EXT`, `PVE_SUP_SIN_EXT_RAZ`
  ⇒ **396 columnas** (`testEsquema` y `neuro_dve_pic` actualizadas).
- Texto en paridad: «Se realiza PVE con resultado superado. No se extuba por
  {razón}; mantiene ventilación mecánica.» · entrega: «▲ PVE superada sin
  extubar (razón)» · hoja UCI: chip «✓ superada · sin extubar» · hitos ·
  estadística: la PVE cuenta como superada y `pveSupSinExt` se muestra aparte
  («N superadas (M sin extubar)») — `tablero.js` la declara en NUEVOS.
- Guardia `pve_superada_sin_extubar.js` (promesas 1-4 del PRD).

## v5.99-guardado-por-episodio (6-sep-2026) — el arreglo R1: nada se pisa

Diego (6-sep): «respecto al punto de pérdida por sobreescritura creo que
debería crear fila nueva». Y de paso dio la pista de fondo: «quizás deba ser
obligatorio pedir el RUT y así crear eventos ligados a ese ID y no a la cama».

- **`_ubicarFilaGuardado`** (svc_evoluciones): baja solo las 5 columnas de
  identidad de la hoja viva (`repoLeerColumnasConFila`, primitiva nueva en
  repo.gs, marcada parcial) y decide: turno nuevo → clave base; fila del
  mismo pid → esa; fila sin pid (legacy) → se adopta; **todas de OTRA
  persona → fila NUEVA con ID `CAMA_n_turno~<8 del pid>`**, la del anterior
  queda idéntica; dos filas del mismo pid → `ambigua` (no se elige: error).
  `guardarEvolucion` ya no usa `repoBuscarFila` por clave.
- `GET_EVO_TURNO` recibe el `patientId` de la tarjeta (sin viaje extra: el
  guard `guardado_viajes` lo habría contado) y abre la fila del ocupante
  actual. El traslado conserva el sufijo. El AUDIT_LOG deja «crear (fila
  aparte: la cama rotó sin alta)».
- 🪤 **Lo que NO se hizo, a propósito**: filtrar por pid los lectores por cama
  (previa, prono abierto, contadores). Se implementó y se quitó el mismo día
  porque `prono_paciente.js` documenta que ya se probó y revirtió el 6-ago:
  a un paciente re-ingresado tras reparar la cama le toca un pid NUEVO y el
  filtro le esconde sus propios datos. Lo que sigue colgando del anterior lo
  avisa ahora la **campana** («Evoluciones de un paciente anterior sin
  archivar (N) · dar el alta pendiente o correr repararEvolucionesAjenas»).
- **Candados C1/C2**: `coordCorregirFicha` y `guardarAsignacionTurno` van en
  `conLock`.
- **`auditoriaIntegridad()`** (mantenimiento, SOLO lectura): A claves
  repetidas · B camas con filas ajenas · C episodios cuyo primer guardado en
  la cama fue «actualizar» (sospecha de sobreescritura pre-v5.99, desde
  AUDIT_LOG) y cuántas filas aparte abrió la v5.99 · D cama+turno con dos
  episodios · E episodios archivados sin evoluciones. Sin nombres ni RUT.
- Guardia `guardado_por_episodio.js`; `episodio_no_se_mezcla` y
  `prono_paciente` actualizadas al modelo de filas (la del anterior intacta).
  Ocho guardias sumaron el doble de `repoLeerColumnasConFila`.
- 🪤 Manuel ya había medido el problema (20-ago: «39 veces en agosto») y
  escrito `_ubicarEvolucionDeTurno` para las LECTURAS y el ➕; el guardado
  seguía por clave. Esto cierra ese lado.

## v5.98-mauri-cumple-diego (6-sep-2026) — la pose cumpleañera es suya

Diego mandó su ilustración (gorro de fiesta y torta «Happy Birthday»).
Recortada, escalada a 71×170 y en WebP (6 KB) reemplaza al montaje de la
v5.90. Solo index. Cumpleaños: la lista va en `KINESIOLOGOS.CUMPLE` (dd-mm),
directo en la planilla — nunca en el código; Rodrigo queda pendiente.

## Auditoría del guardado (5-sep-2026) — «lo guardado no se puede perder ni sobreescribir»

Diego cerró la tanda pidiendo una revisión completa de código y base de
datos, con la regla que le importa clara: «lo guardado no se puede perder ni
sobreescribir con otra acción que no sea guardar», porque a fin de mes se
hace la estadística. Condición explícita: **«no programes nada, solo
audita»** — así que aquí no hay ni una línea de código nueva, solo hallazgos.

Informe completo publicado (tema claro):
`https://claude.ai/code/artifact/9446deef-c67e-464f-9fc0-21b79e38bb5a`

**Los tres hallazgos rojos:**

- **R1 — La rotación de cama SIN dar el alta pisa la evolución del paciente
  anterior.** La clave de la fila de EVOLUCIONES es cama+turno: si un
  paciente sale y otro entra a la misma cama EN EL MISMO TURNO sin pasar por
  «Dar alta», el guardado del nuevo cae en la MISMA fila. `_otroEpisodio`
  (svc_evoluciones.gs:104-106) detecta el cambio de episodio y con razón NO
  fusiona los datos viejos… pero la escritura (`repoUpsertEnFila`, :434)
  sigue apuntando a esa fila y la sobreescribe entera. La evolución anterior
  se pierde de forma permanente (solo queda el backup diario de Drive). El
  flujo correcto —alta primero— no tiene el problema: el alta archiva y
  limpia. Es exactamente la clase de pérdida que Diego describe.
- **R2 — El punto 9 (reabrir desmarca botones)** borra al re-guardar los
  seis botones no heredables (SOF/SNF/SNT/SET/asistencia de tos/inhalo) si
  no se re-marcan a mano. Verificado con grep: NINGÚN consumidor de
  estadística ni REM los lee — la pérdida es solo documental (texto de la
  evolución). Diego ya lo decidió el 5-sep («déjalo como Manuel»): riesgo
  aceptado, queda escrito para que no sorprenda.
- **R3 — La superficie de pérdida más grande no es el código: es la planilla
  abierta.** Con `AUTH_DEV_MODE=TRUE` y la hoja compartida, cualquiera con
  acceso puede editar celdas a mano sin pasar por `_auditar`. Y el backup
  diario de Drive (svc_backup.gs) SOLO corre si `instalarTriggerBackup` se
  ejecutó una vez desde el editor — desde esta sesión no se puede verificar
  si el disparador está instalado. **Verificarlo es el pendiente nº1 antes
  de la estadística.**

**Los cuatro ámbar (carreras sin candado):** C1 `coordCorregirFicha` escribe
CAMAS_ESTADO sin `conLock` (una corrección de coordinación simultánea con un
guardado puede perderse una a la otra); C2 `guardarAsignacionTurno` igual;
C3 `notifVersionVista` escribe durante GET_BOOT sin candado (peor caso: aviso
de versión duplicado, benigno); C4 no existe guardia que ate «campos que se
neutralizan al reabrir» con «protecciones de la fusión» — si mañana un campo
neutralizado SÍ alimenta estadística, nada avisa.

**Lo que se verificó y protege BIEN** (para no arreglar lo sano): la fusión
«lo presente pisa, lo ausente se hereda» con sus protecciones (trío KTM,
ES_INGRESO, identidad jamás heredada); `_colsExigirCompleto` (una lectura
parcial no se puede escribir de vuelta); borrado de tramos de abajo hacia
arriba; regla de congelado del texto (v5.85); buzón de SOLO agregar;
AUDIT_LOG en cada escritura del dispatcher; el guardado del cliente reintenta
y al abrir un turno SIEMPRE pide `GET_EVO_TURNO` fresco (el caché de 60 s es
solo para pintar la grilla).

**Checklist pre-estadística** (①-⑦, en el informe): verificar el disparador
del backup → `auditoriaCalidad()` → los cuatro simulacros de mantenimiento →
conciliación REM contra el papel de agosto (faltan las cifras) → recordar que
`obtenerStats` solo ve activos → contar filas KTM pre-20-ago sin estado →
publicar la v5.97 ANTES de generar cifras.

**Mejoras propuestas M1-M5, NINGUNA programada** (las decide Diego): M1
arreglar R1 (que `_otroEpisodio` archive/aparte en vez de pisar) · M2
candados en C1/C2 · M3 la guardia de C4 · M4 una `auditoriaIntegridad()` que
busque huellas de R1 en los datos ya guardados · M5 medición retroactiva de
cuántas veces pasó R1 desde el 1-ago.

## v5.97-anotaciones-turno (5-sep-2026) — el «Otro» de Manuel, pero dentro de la evolución

Diego afinó su punto 8 del brainstorm hasta esto: «agregar información que no
sume a estadística, como el Otro de Manuel, pero que aparezca en la evolución
para anotarla — es complementario a lo de Manuel pero en el módulo
evolución». Decisiones suyas: hora OPCIONAL y el bloque ENCIMA de la Nota.

**Bloque «📌 Anotaciones del turno»** al final del formulario: texto + hora
opcional + «Agregar», se apilan (máx 8, 200 caracteres c/u, con ✕ para
quitar). Cada anotación:
- **Se narra en la evolución** antes de la Nota: «EEG realizado a las
  14:00.» / sin hora «Evaluado por neurología.» — cliente (`genTexto`, con
  etiqueta de bloque `anotacion` alineada 1:1) y servidor (`dominio_texto`)
  en paridad exacta.
- **Deja su hito 📌** tipo `nota` (tipo auto: el re-guardado regenera, no
  duplica).
- **JAMÁS toca PROCEDIMIENTOS**: constancia pura, cero estadística.
- No es heredable (como la Nota): cada turno anota lo suyo. El refresco del
  texto respeta la regla madre v5.85 (nunca pisa texto tocado/congelado).

Reparto final del punto 8: el ➕ de Manuel sigue para anotar SIN abrir el
formulario (no entra al texto); esto para cuando ya estás evolucionando y
quieres que salga en lo que se copia a BUDA/TrakCare.

- **Cambia esquema**: `ANOTACIONES_JSON` al FINAL de EVOLUCIONES (⇒ 394
  columnas; `testEsquema` y la guardia `neuro_dve_pic` actualizados) — el
  mismo `crearORepararEstructura()` de la tanda lo cubre.
- Guardia nueva **`anotaciones_turno.js`** (18 asserts: paridad de texto,
  hitos, orden, bloques, no-PROCEDIMIENTOS). **114 verdes.**
- Entrega: index + servicios + esquema + **dominio** (primera vez en la
  tanda: cambió `dominio_texto.gs`).
- 🪤 Del reinicio del contenedor: el clon nuevo venía SHALLOW y sin
  node_modules — `tablero`/`guardado_viajes` fallaban por historia git
  faltante, no por código. `git fetch --unshallow` + reinstalar
  playwright-core los devolvió a verde.

## v5.96-aviso-coordinacion (5-sep-2026) — el 📣 de coordinación llega al buzón, y las decisiones de la ronda

Diego cerró tres cosas por dictado:
- **Plantillas: la selección es POR CHIPS, «por mientras»** — la evolución
  tipo automática queda en el banco. La tanda 3 quedó desbloqueada.
- **El aviso de coordinación: «prográmalo»** → esta versión.
- **«Dile a Manuel que no programe nada»** → NOTA_PARA_MANUEL.md reescrita
  (la tanda vive en `filtros-vence-hoy`; fusionar cuando esté probada) y
  copiada a `develop` para que la vea sin buscarla.

**Lo programado**: tarjeta «📣 Aviso al equipo» al final del panel 🔐 (solo
visible con sesión) → acción `COORD_AVISO` que **exige la sesión de
coordinación EN EL SERVIDOR** (regla de todas las COORD_*: con
AUTH_DEV_MODE=TRUE esconder el botón no protege nada) → entra al buzón como
tipo `coord` con la FIRMA de quien avisa, registro de solo agregar, máx 500
caracteres. El buzón lo pinta con 📣. Guardia 3d en `buzon_campana.js`
(rechazo sin sesión sin tocar el registro, rechazo sin texto, firma en la
fila). **113 verdes.** index + servicios + api; sin esquema nuevo.

Pendiente de la ronda: los puntos 8 y 9 del brainstorm se le citaron
textuales (no los recordaba); OJO: su comentario del 8 describe cómo CREE
que funciona (hito = solo narrativa), pero hoy los manuales SÍ suman a la
estadística — el punto es separarlos. Espera su decisión.

## v5.95-fss-ne (5-sep-2026) — el «no evaluable» del FSS-ICU, según el manual

Diego citó de memoria la regla del manual del FSS-ICU y pidió verificarla.
**Verificada en la fuente oficial (improvelto.com, grupo de Needham; la
versión chilena es de González-Seguel/Merino-Osorio et al.)**: un ítem no
realizable por causa DISTINTA a debilidad **no se puntúa** (el 0 es solo
debilidad real); con **hasta 2** ítems así, a cada uno se le imputa el
**promedio de los puntuados**; con **más de 2, el total no se calcula**.

- Cada uno de los 5 ítems (`fFssIt1..5`) gana la opción **«NE — No evaluable
  por causa distinta a debilidad»**; el 0 conserva su texto de debilidad.
- `sumFSS` aplica la regla: 5 puntuados = suma directa · ≤2 NE = promedio
  imputado (redondeado: EVAL_T_FSS es columna entera) con mensaje que lo
  explica · >2 NE = total vacío y «NO calculable» · ítems sin declarar =
  parcial. Antes sumaba a secas: el colega debía mentir un 0 o perder la
  evaluación completa.
- El «NE» viaja literal en EVAL_FSS_IT* (el desglose de la Hoja UCI lo
  muestra tal cual; el sugeridor de CPAx ya ignoraba lo no numérico).
- Guardia nueva `fss_ne.js` (aritmética completa en Chromium);
  `escalas_desc` actualizada («declarado» ahora es puntaje o NE).
  **113 verdes.** Solo index — cierra el pendiente «FSS-ICU no evaluado».

## v5.94-mrc-fss-motivo (5-sep-2026) — el porqué de las evaluaciones que faltan, derivado de la cooperación

Diego cerró la pregunta de diseño con «es sedación/cooperación… no sé dónde
anotarlo, decide tú». Decisión tomada: **el motivo se DERIVA de la
cooperación ya registrada (`ULT_COOP`), sin campo nuevo ni tecleo extra** —
la app ya sabía la razón, solo no la contaba.

Dos estados, tres lugares:
- **Cooperador sin MRC/FSS** (el olvido real): 🔔 campana «MRC-ss pendiente ·
  paciente cooperador sin medición en el episodio — evaluable desde ya»;
  tarjeta: el badge «📋 MRC pend.» gana tooltip con ese motivo; entrega: el
  chip pasa a «MRC-SS pendiente — cooperador, evaluable desde ya».
- **NO cooperador sin mediciones** (estado, no olvido): SIN campana (las
  alertas detectan olvidos, regla de la casa); tarjeta: badge gris nuevo
  «📋 MRC/FSS no evaluables aún» con tooltip «última cooperación registrada:
  X» (o «sedación/cooperación sin registrar aún»); entrega: chip
  «MRC/FSS no evaluables aún — cooperación: X».

- Sin cambio de esquema (todo sale de ULT_COOP/ULT_MRC/ULT_FSS que ya
  viajaban a la cama). Guardia: sección 3c de `buzon_campana.js`.
  **112 verdes.**

## v5.93-pimometria (5-sep-2026) — «Pendiente medir pimometría» en la campana

Diego respondió las preguntas de su dictado (Pimáx «se registra en PIM» —
existe: `EVAL_T_PIM`, campo `fPIM` con interpretación) y pidió revisar la
literatura sobre «VM prolongada» porque no recordaba el corte.

**Lo revisado**: son DOS definiciones distintas. **VM prolongada** = ≥21 días
consecutivos de VM por ≥6 h/día (consenso NAMDRC 2005, Chest). **Destete
prolongado** = más de 7 días desde la primera PVE o ≥3 PVE fracasadas
(Boles 2007 ERS/ATS; el estudio WIND lo refina). El «>7 días» que Diego
recordaba es el del DESTETE — exactamente la clase `prolongado` que
`_weanClase` ya calcula en el cliente. La alerta usa AMBOS caminos.

**La regla programada** (en `alertasUnidad`): paciente en VM + modo
**CPAP/PS** + última presión de soporte **menor a PIMO_PS_MAX** (CONFIG,
defecto 14) + (**destete prolongado** por Boles o **VM ≥ PIMO_VM_DIAS**
días, CONFIG, defecto 21 por NAMDRC) + **sin Pimáx en el episodio** →
ámbar «Pendiente medir pimometría (soporte N cmH2O)» con el motivo y su
«Ir a la cama». Se apaga sola al registrar la Pimáx en el formulario.

- Cambio de esquema: CAMAS_ESTADO suma **ULT_PS · ULT_PIM · ULT_PIM_FECHA**
  al FINAL (arrastre en el guardado junto a los ULT_*) y CONFIG suma
  PIMO_PS_MAX y PIMO_VM_DIAS ⇒ el mismo `crearORepararEstructura()` de la
  v5.91 lo cubre.
- **`_weanClaseSrv`** en svc_notificaciones = espejo EXACTO de `_weanClase`
  del cliente; la guardia compara la regla en los dos lados.
- Guardia: sección 3b de `buzon_campana.js` (los dos caminos, el apagado con
  Pimáx, el soporte no-bajo, y el espejo). **112 verdes.**
- Pendiente hermano SIN programar (falta decisión de Diego): MRC/FSS
  pendientes con MOTIVO visible — de dónde sale el motivo.

## v5.92-ktm-motivo-cama-bn (4-sep-2026) — el motivo de la suspensión en sesión y el cuadro negro del papel

Dos pedidos de Diego antes de irse a descansar:

- 🖨️ **«La cama se ve negra al imprimir la entrega»**: el chip de la cama es
  número blanco sobre azul oscuro (`--pdark`); en pantalla y celular se ve
  bien, pero comprimido en el papel B/N el fondo se traga el número y sale un
  cuadro negro. En `@media print` el chip se INVIERTE: fondo blanco, número
  negro, borde de 1,5 px. Misma regla de la unidad que la GSA: la impresora
  es blanco y negro.
- ⚠️ **La suspensión de KTM EN SESIÓN exige su motivo** («se inició y se
  suspendió por X… hacer obligatorio el campo y que salga en entrega y
  evolución»). Antes el criterio era opcional (el texto decía «sin
  especificar») y la entrega NO lo mostraba (solo mostraba la
  contraindicación previa, no la suspensión en sesión):
  · `guardar()` bloquea con toast + scroll si `cKTMalert` está marcada sin
    `fKTMalertRaz` — mismo patrón que las otras obligatorias; el riel y el
    chip del celular lo anuncian («criterio de la suspensión de KTM en
    sesión»).
  · La ficha de entrega suma `ktmAlerta`/`ktmAlertaRaz` (svc_entrega) y el
    cliente pinta «⚠️ KTM suspendida en sesión (motivo)».
  · La evolución ya lo narraba (`dominio_texto` 555): con el campo
    obligatorio, el «sin especificar» queda solo para filas históricas.
- Guardia nueva **`ktm_suspension_motivo.js`** (bloqueo real en Chromium +
  las tres piezas en las fuentes + el chip invertido). **112 verdes.**
- Entrega: index + servicios (api/esquema/mantenimiento sin cambios desde la
  v5.91, pero viajan de nuevo con nombre v592 para que la mañana sea UN solo
  juego de archivos).

## v5.91-buzon-campana (4-sep-2026) — la campana 🔔 y el buzón 📨 llegan a la barra

Diego aprobó el mockup («me parece, programa el buzón y la campana») con dos
precisiones: el formato de alerta — **«HME vencido (fecha en que vence) ·
cama 7 · rótulo 31-08»**, así en cada caso — y su OJO textual: «cómo se
registra para después consultar y que la información perdure si se cambia y
no pise nada de lo anterior».

- **Campana (`alertasUnidad`, servidor)**: cálculo EN VIVO, sin estado de
  leído — junta dispositivos VENCIDOS (por coincidencia de etiqueta),
  MRC/FSS envejecidas en cooperador (>EVAL_DIAS_ALERTA), VM sin ventilador
  asignado, mantención vencida o a ≤7 días, y el cierre de año. Rojas
  primero; cada fila con su «Ir a la cama / al tablero».
- **Buzón (hoja `NOTIFICACIONES`, la 24ª)**: 🔴 **DE SOLO AGREGAR** — la
  respuesta al OJO de Diego. `notifRegistrar` no duplica la nota re-guardada
  idéntica y agrega la CAMBIADA como fila nueva (la anterior queda,
  consultable para siempre; la TIMELINE en cambio reemplaza su hito). Día
  uno aprobado: notas 📌 (enganchadas al guardado), avisos de versión (el
  cliente manda su sello en el boot; se registra la primera vez que el
  servidor lo ve) y cumpleaños (derivados del boot, no se guardan).
- **Cliente**: 🔔📨 en `.hbar-actions` con número rojo pintado desde el
  boot; dos modales estilo «Cambios de esta noche»; leído/no-leído POR
  NAVEGADOR (localStorage, tope 400) — el punto azul se congela al ABRIR el
  panel para no borrarse en la cara del que mira (trampa cazada por la
  guardia: el refresco del servidor repintaba y la primera pintada ya había
  marcado leído).
- 🪤 En móvil el buscador dependía de que el resto de la fila lo empujara a
  su fila propia; los dos botones nuevos cambiaban el empujón. Ahora
  `flex:1 1 100%` explícito (guardia `movil.js` lo cazó).
- `NOTIFICACIONES` clasificada en `_RESET_VACIAR` (guardia `reset.js`).
- Guardia nueva **`buzon_campana.js`** (16 asserts, servidor + Chromium).
  **111 verdes, 0 rojas.**
- Entrega: index + servicios + api + esquema + mantenimiento, y
  **`crearORepararEstructura()`** por la hoja nueva. Nuevo servicio
  `svc_notificaciones.gs` (17 svc; la fusión lo toma sola por glob).

## v5.90-mauri-cumple (4-sep-2026) — la pose cumpleañera entra a la app

Diego aprobó la propuesta («el visto bueno a Don Mauri cumpleañero»). La pose
NO es un dibujo nuevo: es su propia ilustración `festejo` con gorro de fiesta,
pompón, confeti y serpentinas compuestos encima (PIL; el PNG de trabajo y el
script quedaron en el scratchpad de la sesión).

- Novena pose **`cumple`** en `MAURI` (WebP 5,7 KB, recortada, transparente).
- `mauriEstado`: si hay cumpleaños, la pose de fiesta manda sobre el sofá
  (día) y el sueño (noche). `cumpleAplicar` refresca la pose al llegar o
  pasar el cumpleaños.
- El emoji-gorro 🎉 del botón queda SOLO para Servi
  (`html[data-masc="persona"] #tutBtn.cumple .cump-deco{display:none}`):
  Don Mauri trae el gorro dibujado.
- Guardia `nota_synapse_cumple`: cuatro asserts nuevos (pose puesta, emoji
  oculto con persona, vuelta a la normalidad, Servi conserva su emoji).
  **110 verdes.** Solo index.

## v5.89-synapse-copia (4-sep-2026) — el botón 🩻 sí copia el RUT: el orden del clic

Diego probó en el hospital: «entro bien a Synapse pero no copia el RUT». La
causa: `abrirSynapse` abría la pestaña PRIMERO y copiaba después — y Chrome
le da al clic una **activación transitoria de un solo uso que `window.open`
CONSUME**, así que `execCommand('copy')` llegaba sin permiso y devolvía
false en silencio (por eso salía el diálogo de «copia el RUT a mano»).

- Arreglo de dos líneas: **copiar PRIMERO, abrir después**. `execCommand` no
  gasta la activación, así que la pestaña se abre igual en el mismo clic sin
  que el bloqueador de emergentes la tome por sospechosa. Comentario 🪤 en el
  código: NO invertir el orden.
- Guardia `nota_synapse_cumple.js` reforzada: instrumenta `execCommand` y
  `window.open` y **exige la secuencia copy→open** — el orden ya no puede
  volver a invertirse sin ponerse roja. 110 verdes.
- Solo index; sin esquema.

## v5.88-vence-hoy-hojas (4-sep-2026) — «Vencen hoy» en la hoja diaria impresa y en el modal, y el gorro de Don Mauri

Diego mandó el diseño exacto tras ver el modal en producción. Dos consumidores
más adoptan la declaración por coincidencia de etiqueta (la cuenta sigue
siendo la de siempre, frec-1, estadoDispositivos):

- **Hoja diaria impresa (`rkHojaHTML`)**: el título del bloque de filtros pasa
  a «FECHAS FILTROS Y SONDA… (Vencen hoy: HME dd-mm · Trachcare dd-mm · HEPA
  dd-mm)» y cada etiqueta se imprime con **asterisco + (Cambiar)** cuando
  coincide o quedó atrás — «más simple, sin tanto rodeo»: la fecha futura de
  cambio YA NO se imprime. El vencido dice «(Cambiar HOY — atrasado)» sin
  fecha pasada (regla v5.60b intacta). El asterisco es la marca que sobrevive
  al blanco y negro, la misma convención del diseño de la GSA.
- **Modal «Cambios de esta noche» (`cnRender`)**: abre declarando «🏷️ Vencen
  hoy: …» y la lista sigue tal cual.
- Nuevas piezas: `_venceHoyTexto` (la declaración, leyendo `_FL_DEF`/CONFIG),
  `_rkEtiqueta` (el asterisco), `_rkCambioTag` simplificado.
- Guardias `hoja_registro_dia` y `dispositivos_reglas` re-escritas a la
  semántica nueva. **110 verdes, 0 rojas.** Solo index, sin esquema.
- 🎂 **Don Mauri cumpleañero**: NO se redibujó — se tomó la pose `festejo`
  (ilustración del propio Diego) y se le compuso encima gorro de fiesta con
  franjas, pompón, confeti y serpentinas (PIL, +30 px de lienzo arriba).
  Enviada como PNG para su visto bueno; NO integrada aún a `MAURI` (espera
  su aprobación o su propio dibujo).

## v5.87-filtros-vence-hoy (4-sep-2026) — el chip de filtros declara la coincidencia y deja de avisar tarde

Diego dictó un PRD desde su rutina real de supervisión: él sabe qué FECHAS DE
ETIQUETA caducan hoy (hoy 03 vence el HME del 02 y el Trach Care/HEPA del 01;
lo nuevo se etiqueta 04, la madrugada) y recorre el libro buscando
coincidencias. Pidió que el apartado de filtros del formulario hable así —
«no me interesa con qué fecha debería quedar… se ha prestado para confusión»
— y eligió la opción B del mockup (solo cambia la frase de cada chip).

**Al programarla apareció un bug real**: la corrección del 10-ago (el cambio
se ejecuta en la madrugada de `etiqueta+frec`, o sea el aviso sale con
`frec-1` días cumplidos) alcanzó a estadoDispositivos, la entrega, la hoja de
control de filtros y la Hoja UCI — pero `calcInsumosDias` (el chip del
formulario) era un QUINTO consumidor que nadie contó: seguía con `d===dur` y
anunciaba «Cambiar ESTA NOCHE» una noche tarde, contradiciendo al panel
«Cambios de esta noche» de la misma pantalla. La guardia `disp_fecha.js`
cementaba la cuenta vieja con sus asserts. Probable raíz de la confusión que
Diego reportaba.

- Chip nuevo: `Al día — le queda(n) N noche(s)` · `🏷️ VENCE HOY (etiqueta
  dd-mm)` en `frec-1` · `🏷️ VENCIDO — cambiar hoy (etiqueta dd-mm, debió
  anoche / hace N noches)` (sigue liderando con la acción, regla v5.60b).
- La resta ya no usa `dias()` (tiene piso en 0): la noche que instala el
  circuito etiqueta MAÑANA y el conteo debe partir de −1. Resta cruda con
  mediodía Z, como `_flEstado`.
- Guardias: `disp_fecha.js` re-escrita a la semántica corregida,
  `dispositivos_reglas.js` y `hepa_fijo_y_orden_texto.js` alineadas.
  **110 verdes, 0 rojas.**
- Sin cambio de esquema ni de servidor: solo index. La entrega reemplaza a la
  de la v5.86 si aún no se pegó (mismos 3 .gs + este index).

## ✅ EN PRODUCCIÓN: Versión 37, sello 5.65-coordinacion (20-ago-2026, 15:27)

Misma implementación `AKfycbxMKE6…`. Verificada contra el `/exec` real
(`Cargando RCE-KINE (5.65-coordinacion)`, HTTP 200) **y decodificando los 93 trozos
del base64 del cohete publicado**, para probar que el arreglo viaja de verdad dentro
y no solo que el sello subió. Batería 80/80, 0 errores en el registro de ejecuciones.

### 🔴 Los campos de coordinación eran invisibles, y la guardia dijo que no

Manuel mandó una captura de la ficha: las etiquetas se leían, los **valores** no.
La causa:

```css
.datein{ background:rgba(255,255,255,.12); color:#f2f2f7; }
```

`.datein` nació para la **barra oscura** del dashboard —texto casi blanco sobre fondo
oscuro, ahí se lee perfecto—. Pero la **puerta de coordinación**, la **ficha** y los
**diálogos de clave** (`.uc-card`) son fondo BLANCO. Ese mismo texto daba **1,12:1**.

Traducido a lo que le pasaba a una persona: **escribía su usuario y su clave sin ver
lo que escribía**, y al abrir una ficha no veía ni una fecha de las que venía a
corregir. Magdalena entró el 20-ago y cambió su clave a las 13:05 con esos campos.

### 🪤 Y la lección real: la guardia de contraste dio VERDE con esto en pantalla

`coordinacion_contraste.js` se escribió esa misma tarde, midió 16 textos, dio verde y
con eso se publicó la V36. Tenía **dos agujeros**:

1. **Medía solo NODOS DE TEXTO.** Un `<input value="…">` no tiene ninguno ⇒ la guardia
   era ciega a todos los campos de formulario… que es exactamente de lo que está hecha
   la pantalla donde se corrigen fichas.
2. **Montaba una ficha INVENTADA** (`innerHTML` con markup a mano) en vez de llamar a
   `coordPintarFicha`. Medía una maqueta, no la pantalla.

Reescrita: llama a la función real que pinta la ficha, monta el diálogo de clave con
`coordCambiarClavePedir`, y mide **valor, placeholder y campo vacío** de cada input,
además del texto. Pasó de 16 elementos medidos a **45**, y contra el código publicado
se pone **roja con 9 hallazgos a 1,12:1** — la prueba de que ahora sirve.

👉 Es la regla de siempre de este proyecto, otra vez y en su forma más pura: **verde no
es correcto**. Una guardia que no reproduce la pantalla real solo se mide a sí misma.
Antes de creerle a una guardia nueva, hay que verla FALLAR contra el bug que dice cazar.

**El arreglo** no toca `.datein` global (en la barra oscura está bien): re-tematiza solo
donde el fondo es claro — `#coordPuerta`, `#coordFicha` y `.uc-card` — con fondo blanco,
texto normal, placeholder legible y el icono del calendario sin invertir. De paso,
`.uc-det` (el bloque donde los diálogos ponen sus instrucciones, incluidas las etiquetas
de los campos de clave) pasó de `#94a3b8` (2,45:1) a `#475569`.

🔶 Queda anotado: `--muted` tiene el mismo problema de contraste en el resto de la app.
No se tocó global porque afecta a todas las vistas y merece su propia tanda.

---

## Versión 36, sello 5.64-coordinacion (20-ago-2026, 15:07) — reemplazada por la V37

Publicada sobre la implementación existente — mismo ID `AKfycbxMKE6…`, la URL del
equipo no cambió. Verificada contra el `/exec` real: HTTP 200 y
`Cargando RCE-KINE (5.64-coordinacion)`. Batería **80/80**.

**1 · Cerrar sesión cerraba solo la pantalla.** `coordSalir()` ponía `COORD_TK=null`
en el navegador y nada más: el token seguía vivo en `CacheService` hasta 30 minutos
de inactividad. O sea que la tablet del office que quedaba abierta en la pestaña que
puede corregir fechas de cualquier paciente **no se cerraba** — ni tocando «Salir» en
otro equipo, ni tocándolo en ella misma. Ahora hay `coordCerrarSesion` (acción
`COORD_SALIR`), simétrica de `_coordAbrirSesion`: borra la clave del caché y audita
`COORD_SALIDA` con la firma de quien tenía la sesión. Cerrar algo ya cerrado responde
ok igual —si fuera error, el front podría quedar atrapado en una sesión que cree
abierta— pero solo audita cuando había algo que cerrar. Cierra el dispositivo donde se
toca; cerrar todas las sesiones de una persona exigiría un índice de sesiones vivas
que hoy no existe.

**2 · El panel no se leía, y se midió en vez de opinarlo.** Reporte de Manuel: «tiene
texto que no se ve o se ve muy claro». Medido en Chromium sobre el index real:

- `.pivot-empty` → **2,30:1** (mínimo legible 4,5:1). No es decorativo: es la ÚNICA
  instrucción que ve quien acaba de entrar («Escribe al menos dos letras, o un RUT»).
- `.dpset` → **4,27:1**, y ahí vivía el botón de cerrar sesión, gris y sin icono entre
  dos botones que sí tenían emoji.
- Con la ficha montada aparecieron dos más: `.sub-sec-title` 4,18:1 y `.ficha-chip` 4,47:1.

Guardia nueva `coordinacion_contraste.js`: monta la pestaña entera —puerta, panel y
ficha— y exige WCAG AA (4,5:1, o 3:1 para texto grande) a **cada** texto, calculando el
fondo efectivo subiendo por los padres hasta el primero opaco. Un color se aclara de
nuevo sin que nadie lo note, porque en la pantalla del que lo escribe casi siempre se ve.

🔶 `--muted` tiene el MISMO problema fuera de esta pestaña. Se acotó a `#tcC` a
propósito: cambiarlo global toca todas las vistas y merece su propia tanda.

**3 · 🔴 La Versión 35 se publicó SIN el arreglo v5.61 de Diego.** Al comparar el editor
contra el repo antes de pegar, `dominio.gs` difería en 484 caracteres — y nadie lo había
tocado desde entonces. La causa: la V35 se publicó sin pegar `dominio.gs`, así que
producción llevaba **4 días** sin «el candado de *tose, moviliza y deglute* iba al revés»
(corrección clínica de Diego del 16-ago: ese estado es para el paciente SIN vía aérea
artificial, porque con TOT/TQT las secreciones se aspiran y se ven). **Es exactamente la
trampa de la Versión 24**, que se llamó «ola 4 manuel+bodega dividida» y no llevaba la
bodega. Diego lo cree publicado desde el 16-ago.

👉 Lección, otra vez: **comparar el editor contra el repo archivo por archivo ANTES de
publicar**, por longitud UTF-16. Un −1 es solo el `\n` final que el editor recorta;
cualquier otra diferencia es código que falta.

**Cómo se pegó.** Cuatro archivos (`index`, `api`, `servicios`, `dominio`) por **servidor
HTTP local con CORS + `fetch()`** hacia `monaco.editor.getModels()`, nunca por
portapapeles. Verificado por archivo: longitud exacta contra el origen, primeros y
últimos 40 caracteres, y conteo de acentos. `servicios.gs` conserva sus **1.752** acentos
— es el mismo archivo que el 19-ago llegó corrupto con `pbcopy` (377 KB → 366 KB,
`Diagnóstico` → `Diagnostico`, sin que se note a ojo).

**Lo que NO se pegó:** `mantenimiento_manuel.gs`, borrado del editor ese mismo día
(llevaba 17 apellidos de pacientes reales). 🪤 `que_pegar.js` lo va a seguir pidiendo
porque compara contra `main` y no sabe que se borró a propósito.

---

## Versión 35, sello 5.63-coordinacion (19-ago-2026, 11:18) — reemplazada por la V36

Publicó Manuel, con Diego avisado antes de empezar. Se editó la implementación
EXISTENTE (mismo ID `AKfycbxMKE6…`), así que la URL del equipo no cambió.
Verificado con `fetch` al `/exec` real: sirve `5.63-coordinacion`.

Pegados 4 archivos (calculados con `que_pegar.js`, no de memoria): `index`,
`servicios`, `api`, `esquema`. Después `crearORepararEstructura()` →
«Todas las hojas existían; estructura verificada», y `coordSembrarClaves()`
(lo corrió Manuel: las temporales salen por el registro de ejecución y no
deben pasar por el chat).

**⚠️ EL PORTAPAPELES CORROMPE LOS ACENTOS EN ARCHIVOS GRANDES.** Al copiar
`servicios.gs` (377 KB) con `pbcopy`, llegaron 366 KB: `Diagnóstico` →
`Diagnostico`, `única` → `nica`. El `cmp` contra el original falla en el
byte 21. **No se detecta a ojo** — el archivo «se ve bien» pegado. Lo que
funcionó: servir los archivos desde un **HTTP local con CORS** y traerlos con
`fetch()` + `monaco.editor.getModels()` desde la consola del editor, y después
verificar cada modelo (longitud, primeros/últimos 60 caracteres, y que los
acentos siguieran ahí). El cohete del index sí sobrevive al portapapeles
porque es ASCII puro — por eso el formato cohete existe.

🪤 Se confirmaron dos trampas ya documentadas: **hay tres proyectos llamados
«RCE KINE 3.0»** (se eligió comparando el ID de implementación carácter por
carácter, no por la fecha ni el nombre); y **el selector de funciones ejecutó
la anterior** en vez de la elegida — sin daño porque `crearORepararEstructura`
es idempotente, pero confirma que hay que leer el log antes de creerle a una
ejecución.

---

## Usuario de login ≠ firma clínica, claves de 12 (19-ago-2026)

Manuel, sobre la marcha: «cuando estemos ahí, usuarios serán coord1/coord2/coord3»
y «dame una combinación alfanumérica de 12 dígitos cambiable después por el
usuario». Dos cambios al modo Coordinación, antes de la primera entrega:

- **La puerta pide `coord1/coord2/coord3`, no MCC/DMV/MFB.** `COORD_USUARIOS`
  en `svc_coordinacion.gs` es la única tabla que conoce el emparejamiento
  (coord1→MCC, coord2→DMV, coord3→MFB). Todo lo de credenciales (claves,
  intentos fallidos, sesión) se guarda y busca por USUARIO; todo lo de
  trazabilidad (correcciones, AUDIT_LOG) sigue firmando con la FIRMA real —
  se separaron las dos identidades a propósito, no por accidente de nombres.
  El selector de nombres reales en la puerta se reemplazó por un campo de
  texto; hay guardia (`coordinacion_ui.js`) que confirma que el HTML servido
  **no menciona ningún nombre ni sigla clínica** antes de entrar.
- **Claves temporales de 12 caracteres alfanuméricos**, agrupadas 4-4-4
  (antes 10). Se cambian al primer ingreso, como siempre.
- **Botón «Restablecer otra»** en el panel: existía la función del lado del
  servidor desde el 18-ago pero no tenía UI. Ahora cualquiera de las tres
  puede generarle una temporal a otra sin salir de la pantalla.

Batería: 79/79 (misma cuenta — se reescribieron los tests existentes, no se
sumaron guardias nuevas).

## Modo Coordinación — buscar y corregir fichas (18/19-ago-2026)

Rama `feature/modo-coordinacion-buscador-y-correcciones`, desde `develop`.
PRD: `PRD_MODO_COORDINACION.md`. **Batería: 78/78 verdes** (76 previas + 2
nuevas). **Sin publicar** — espera el visto bueno de Diego.

**De dónde sale.** El paciente de la cama 10 estuvo 28 días y al egresar quedó
archivado con **UN día de estadía**: los días se congelan al dar de alta
(`svc_camas.gs`, `DIAS_TOTAL: cama.DIA_ESTADIA`) y su fecha de ingreso estaba
mal. Corregirlo obligaba a abrir el editor de Apps Script y escribir una
función de mantenimiento a mano — para cambiar una fecha.

**Qué trae.**

1. **Tres usuarios con clave propia** (`svc_coordinacion.gs`): `MCC` (Magdalena,
   uso diario), `DMV` y `MFB` (respaldo). Tres, para que la unidad no dependa de
   una persona. La huella de la clave (SHA-256 con sal por persona) vive en
   `PropertiesService`, **no en CONFIG**: CONFIG es una hoja de la planilla y
   cualquiera con acceso al archivo la lee, o la exporta sin querer.
2. **Pestaña 🔐 COORDINACIÓN**: buscador + ficha editable con el historial de
   correcciones a la vista.
3. **El buscador acepta RUT y palabras sueltas** — esto lo gana TODO el equipo,
   no solo la coordinación. Antes «Melo Villagrán» encontraba a Diego pero
   «Diego Villagrán» no, y el RUT no se buscaba pese a estar en las dos hojas.
4. **Corregir una fecha de un egresado recalcula sus días** con `diasEntre`
   (calendario, regla BUDA) — **no** con bloques de 24 h, que es la regla que
   se revirtió en la v5.37.

**🪤 Lo que encontró el inventario de consumidores, y por qué existe esa sección.**
Antes de escribir una línea, el método pide listar quién más toca el dato. Salió
que `svc_evoluciones.gs` **reescribe las fechas semilla en el guardado normal**:
la hora de ingreso desde el formulario (`:137`) y `anularEvento` restando los
días de la evolución (`:903`). Sin eso, la corrección de un egresado de 28 días
**duraba hasta que alguien guardara el turno de esa noche**. Es el error de los
filtros otra vez, cazado en papel en vez de en producción.

**La marca de arrastre (D7, decisión de Manuel).** «Normalmente no se modifica,
así que no debería poder modificarla»: una fecha corregida queda marcada en
`CORRECCIONES_JSON` y el turno la **hereda sin poder cambiarla**. Pero se suelta
cuando arranca un **tramo clínico nuevo de verdad** (VM→VNI, TOT→TQT), porque
ahí la fecha corregida ya no describe ese tramo y congelarla sería peor que el
error original. La misma columna sirve para las dos cosas: el sello visible y
la marca.

**🪤 Trampas del camino.**
- `node --check` **rechaza la extensión `.gs`** y devuelve un error de módulo
  que se lee como éxito si uno encadena `&&`. Hay que copiar a `.js` primero.
- El `CacheService` del simulador **devolvía `null` siempre**: no era un caché,
  era su ausencia. Las sesiones viven ahí, así que ninguna guardia habría podido
  probar que expiran. Ahora tiene memoria real con TTL. Igual `computeDigest`,
  que no existía: con un digest de mentira, «la clave no se guarda» pasaba en
  verde sin probar nada.
- **Diez guardias arman su propia lista de `.gs`**, así que un `svc_*` nuevo del
  que dependa `svc_evoluciones` las pone rojas a todas.
- `guardado_viajes.js` es un A/B contra un commit fijo y corre el
  `medir_guardado.js` de HOY contra el árbol de ENTONCES: los archivos que aún
  no existían allá se saltan, no revientan. Y su descuento de columnas nuevas
  solo cubría `EVOLUCIONES`; ahora también `CAMAS_ESTADO`. Ojo: hay que
  **quitar** la celda con `splice`, no rellenarla — rellenarla la hace más
  distinta, no menos. Las filas se unen con `\x01`, no con cadena vacía.

**Pendiente antes de publicar:** correr `coordSembrarClaves()` UNA vez desde el
editor y entregar las temporales en persona.

**Recuperación por correo: escrita y APAGADA** (19-ago, pedido de Manuel «déjalo
listo si fuéramos a cambiar las contraseñas a correo»). Está completa —código de
6 dígitos de un solo uso, con vencimiento, límite de intentos, correo ofuscado
en pantalla y traza en `AUDIT_LOG`— detrás de `CONFIG.COORD_RECUPERA_CORREO`,
que nace en `FALSE`. Encenderla es cambiar ese valor; queda como decisión de
Diego, que fue quien rechazó los correos. `coordDiagnosticoCorreo()` chequea
correos y cuota antes de encender.
🪤 Lo que más importaba probar no era que funcione encendida sino que **apagada
no mande absolutamente nada**: una funcionalidad «lista para encender» que igual
manda correos no está apagada, está suelta. La guardia lo verifica en los dos
estados, y también que el código **nunca vuelve en la respuesta** —si volviera,
pedirlo bastaría para entrar y el correo no probaría nada— ni queda escrito en
`AUDIT_LOG`. El `MailApp` del simulador se agregó para eso.

De paso, arreglo suelto: el apellido de Magdalena estaba escrito **«Contando»**
en `esquema.gs` y en `index.html`, y ese nombre alimenta la firma del texto
clínico — cada evolución suya salía con el apellido mal. Corregido a
**«Contardo»**. Falta verificar cómo está en la hoja `KINESIOLOGOS` real: la
semilla solo se aplica si la hoja está vacía.

---

## Estado y pendientes (julio 2026)

- **CUATRO PEDIDOS DE TERRENO DE MANUEL (9-ago-2026, rama
  `mejoras-de-terreno-snt-pve-copiar-entrega`).** Index + `esquema.gs` +
  `dominio_texto.gs` + `svc_evoluciones.gs` + `svc_entrega.gs`.
  ✅ **EN PRODUCCIÓN: Versión 26 del 9-ago-2026, 23:33**, creada editando la
  implementación existente (mismo ID, la URL del equipo no cambió), con
  `cuadrarEncabezados()` ya corrido → **✅ Esquema OK (23 hojas)**.
  🪤 Al correrlo saltó `❌ EVOLUCIONES != 386 columnas: 387`: **el total de
  columnas está ESCRITO A MANO en `testEsquema()`** y hay que subirlo con cada
  columna nueva (la planilla estaba bien; ya quedó en 387).
  1. **SNT — succión nasotraqueal.** Cuarta técnica de permeabilización junto a
     SOF/SNF/SET, con columna nueva **al final** del esquema (regla de la casa)
     y narrativa en los dos generadores (cliente y `dominio_texto.gs`). Se
     **esconde y se desmarca con TOT o TQT**: la sonda entra por la nariz y
     pasa la glotis, así que con vía aérea artificial no existe — es el espejo
     exacto de lo que ya hacía SET al revés (`_updateSinKTR`). Decisión de
     Manuel, no supuesto: se le preguntó antes de programar.
  2. **🚫 «No corresponde» en Extubación/PVE** (`PVE_VAL='nc'`, sin columna
     nueva). Tercer botón del toggle para el paciente que sigue en VM porque su
     causa de base no está resuelta: no procede ni PVE ni extubación. Apaga las
     dos ramas y las limpia, satisface la declaración obligatoria, narra «No
     procede PVE ni extubación en este turno: causa de base no resuelta», y
     **corta el tamizaje y la racha de candidato a PVE** (`svc_evoluciones` no
     marca `WEAN_CAND_PVE`; `_turnoCandidatoPve` lo trata como turno resuelto).
     Vale **solo para ese turno** — el siguiente vuelve a preguntar, para que
     nadie se olvide de reactivarlo cuando la causa se resuelva. Cuidado al
     tocar consumidores de `PVE_VAL`: 'nc' NO es evento (`_renderEvStrip`,
     `_evoEventoGuardado`) ni PVE hecha (Hoja UCI: chip «No corresponde»;
     tabla del historial: «NC»).
  3. **Copiar texto ya no marca la evolución como modificada.** El formulario
     tenía un listener de clic que ponía `_formDirty=true` en **cualquier**
     `<button>` de `#kf` — nació para los chips, que no emiten `input`/`change`
     — y la barra de acciones vive dentro del mismo form: copiar el texto para
     pegarlo en el BUDA dejaba el turno «sin guardar» y pedía guardar de nuevo.
     Ahora se salta los botones con **`data-nodirty`** (copiar, preview,
     guardar, cerrar). Es un atributo y no una lista en el JS a propósito: el
     que agregue un botón decide en el mismo lugar donde lo escribe.
  4. **La entrega de turno se imprime VERTICAL** (pedido: «1 o 2 hojas»). El
     `@page` **global** pasó a `portrait` —manda también con Ctrl+P, que es
     como imprime medio equipo— y lo que necesita ancho, el historial, inyecta
     el suyo (`_imprimirApaisado`, antes era al revés). **Medido, no estimado**
     (`build/medir_entrega.js`, 17 camas, la entrega real montada en Chromium):
     carga normal **2,42 hojas apaisadas → 1,89 verticales**; carga alta 2,50 →
     2,22 (o sea 3 hojas en un día malo, y así se dijo). El ahorro no vino de
     achicar letra sino del interlineado, de la franja del plan (etiqueta y
     pendientes **en línea**) y del encabezado/pie del documento, que se comían
     271 px sin un solo dato de paciente. **De paso se arregló el diagnóstico**:
     con la cabecera forzada a una línea se comprimía a 32 px —0 con muchos
     chips—, o sea gastaba renglón sin decir nada; ahora pide un tercio del
     ancho y si no lo tiene baja de línea y se lee entero.
  - Guardias: `entrega_impresion.js` ampliada (orientación del papel, dx
    legible, y **cuenta hojas de verdad** con el escenario de
    `medir_entrega.js` en vez de proyectar con regla de tres).
    `guardado_viajes.js` se hizo **tolerante a columnas nacidas después de la
    ola**: deriva la lista comparando el esquema de los dos árboles y las
    descuenta — si no, cada campo nuevo la haría fallar por una diferencia
    ajena a lo que vigila. `dias_vni` ya no exige que `DIAS_VNI` cierre la
    lista de columnas (detrás va RESP_SNT); `hojas_dia`, `panel_ux` y
    `reporte_colega` se ajustaron al id del `<style>` de orientación y al nuevo
    texto del aviso. Batería: **62 de 63** (la roja es `rendimiento.js`, de ruta
    fija, como siempre).
  - **Conocido y DEJADO ASÍ por decisión de Manuel (9-ago-2026)**: al reabrir
    una evolución guardada, `fillForm` desmarca SOF/SNF/SET/A.Tos/inhalo aunque
    su propio comentario diga que «carga exactamente lo que se registró» — si
    alguien reabre el turno para corregir otra cosa y guarda, esas marcas **se
    borran de la planilla**. Se le reportó con el detalle y respondió «deja
    como está el punto de las succiones». No tocarlo sin pedírselo de nuevo (el
    mismo patrón afecta al bloque KTM, que sí pesa en el REM).

- **DOS HOJAS PARA LA RONDA (9-ago-2026, pedido de Manuel; misma rama).** Las
  revisó **en maqueta antes de montarse** — pidió verlas primero, y de esa
  revisión salieron la columna de ventilador, las 18 camas y el cambio de la
  casilla al lugar de la firma. Solo index.
  1. **🖨️ Lista del día — REEMPLAZA a «Hojas del día»** en la pestaña Registro
     (decisión suya, explícita). Antes ese botón sacaba la hoja de registro
     completa de CADA paciente: 17 pacientes = **34 carillas**. Ahora sale UNA
     hoja vertical con todos los presentes, con la misma franja de
     identificación del formato oficial (cama · edad · nombre · RUT · días ·
     fecha), el diagnóstico debajo y las escalas **que estén registradas** —
     APACHE II, Barthel, Charlson, FSS-ICU, MRC-ss; la que nadie midió no
     aparece, no se inventa un «—». La hoja de registro oficial NO se perdió:
     se imprime por paciente desde su historial (`imprimirHojaUCIpaciente`,
     botón «🖨️ Hoja de registro», junto a Hoja PVE/APK/RHB). Medido: 17
     pacientes = **0,79 hojas**.
  2. **🖨️ Filtros** — la hoja de la ronda de la noche: HME, HEPA y Trach Care
     de **las 18 camas** (no solo las ocupadas: así se ve dónde hay
     ventiladores libres), con el **equipo de cada sala** y si está EN USO o
     DISPONIBLE, la fecha de cambio de cada filtro, los vencidos marcados con
     su atraso y una **casilla por filtro que toque cambiar** ese día — la
     casilla quedó donde estaba la columna de firma, que se eliminó. Medido:
     18 camas = **0,70 hojas**.
  - Detalles que costaron una vuelta: el cliente **replica la regla del
    servidor** (`estadoDispositivos`: etiqueta = día 0, cambio en el turno
    NOCHE del día etiqueta+frecuencia) y lee las frecuencias de `CFG` — si se
    calculara distinto, la hoja contradiría al modal «Cambios de esta noche».
    Un ventilador **con falla que además está ventilando** muestra las dos
    cosas («EN USO · FALLA»): al principio el estado tapaba el uso y eso
    escondía justo el caso que hay que mirar. Y `white-space:nowrap` en la
    marca desbordaba sobre la columna vecina: la solución fue **acortar el
    texto** («VENCIDO (3d)»), no forzar la línea.
  - Guardia: `checks/lista_y_filtros.js` (39 asserts, incluidas las cuentas de
    hojas al ancho real del A4 vertical). `hojas_dia.js` pasó a verificar la
    hoja de registro **desde el historial**.

- **LA FECHA DE UN PAPEL ES LA DEL RELOJ, NO LA DEL TURNO (10-ago-2026,
  reportado en terreno por Manuel: imprimió la lista a la 1 AM del 10 y salió
  fechada el 9).** No era un huso horario. `gDate` guarda la fecha del **turno
  lógico**, y `_turnoLogico()` la deja en el DÍA ANTERIOR entre las 00:00 y las
  09:00 **a propósito**: la noche del 9 se sigue escribiendo hasta las 9 de la
  mañana del 10 (ventana de gracia para la evolución atrasada). Eso es correcto
  para el registro clínico y es un error para el papel que se lleva en la mano.
  - **`_fechaPapel()`** (index) devuelve la fecha del calendario, y la usan la
    **lista del día** y la **hoja de registro por paciente**: las dos llevan a
    los pacientes que están presentes AHORA. Se recalcula en cada clic, así que
    una app abierta desde ayer imprime bien igual. La lista además estampa la
    **hora** («FECHA 10/08/2026 · 02:30 h»), que avisa qué tan fresca es la hoja
    que anda dando vueltas por la unidad.
  - **La excepción es el control de filtros**, que sigue fechándose con el
    turno: ahí la fecha decide *qué filtro toca cambiar*, y a las 2 AM la ronda
    en curso es todavía la noche del día anterior — la misma fecha que muestra
    «Cambios de esta noche». Para que no se lea como un día atrasado, su
    encabezado pasó de «FECHA …» a **«NOCHE DEL …»**.
  - Al mirar la vista previa apareció un defecto **que no tiene que ver con la
    fecha**: la columna RUT de la lista tenía **96 px** y un RUT real
    («22.222.222-2») se partía en dos líneas — los datos de prueba de la guardia
    eran RUT cortos («1-9») y por eso nunca se vio. Subida a **112 px**; el
    nombre, que es la única columna flexible, absorbe la diferencia. Al probar
    un imprimible, usa datos **del largo real**, no los mínimos.
  - 🪤 **La guardia dependía del día en que se corriera:** sus asserts estaban
    escritos contra el 09-08 y pasaban porque se escribió ese día (había un
    `const FECHA` declarado y sin usar — la intención estaba, la ejecución no).
    Hoy `lista_y_filtros.js` **fija el reloj** con un `Date` de clase derivada
    en `addInitScript` (10-ago-2026 02:30, dentro de la ventana de gracia), que
    es el escenario exacto del bug. Uno de los asserts nuevos comprueba que el
    turno lógico **sigue** en la noche del 9: el arreglo es del papel, no de la
    regla clínica.

- **EL CAMBIO DE FILTROS SE AVISABA UNA NOCHE TARDE (10-ago-2026, reportado por
  Manuel desde el turno; `svc_eventos.gs` + index).** Dijo que el HME etiquetado
  el 08 y el HEPA/Trach Care del 07 debían cambiarse en la madrugada del 10 —
  o sea en el turno noche del 09— y la app no los marcaba. Tenía razón, y la
  prueba estaba en la propia guardia de validación de la regla anterior: HME
  cambiado en la noche del 06 → se etiqueta **07** (fecha efectiva = la
  madrugada en que se cambió) → volvía a pedirse la noche del 09 = madrugada del
  10. **Tres días de HME cuando el HME dura dos.** El ejemplo con que se validó
  aquella regla (ingreso el 04 en turno día → noches del 06 y 07) solo miraba el
  PRIMER ciclo, donde la etiqueta es un día real y no una madrugada; ahí la
  diferencia no se veía.
  - Regla vigente: `fechaCambio` = etiqueta + frecuencia **se ejecuta en la
    madrugada de esa fecha**, o sea en el turno noche de la víspera →
    `cambiaEstaNoche` es `dias === frec-1`, `vence` es `dias >= frec` y el
    atraso se cuenta desde `frec-1`. Espejado en `_flEstado` (index) y alineado
    con `_hjDisp`, el chip de la Hoja UCI, **que ya usaba `frec-1`**: llevaba
    semanas contradiciendo al servidor sin que nadie lo notara.
  - Textos: la hoja dice «ESTA NOCHE» en vez de «CAMBIAR HOY» (la usan de
    madrugada y «hoy» se leía como la víspera) y encabeza con «Ronda de la
    madrugada del dd-mm»; el modal agrega «· madrugada del dd-mm».
  - 🪤 **La guardia memorizaba fechas y por eso dejó pasar el error.**
    `eventos.js` ahora encadena los ciclos y mide **el intervalo entre dos
    cambios del mismo dispositivo** (2 días el HME, 3 el HEPA/TC), que es la
    propiedad que de verdad importa. Un solo ciclo se ve bien y miente.
  - ⚠️ Esto **invierte en un día** lo que se publicó el 7-ago con el visto bueno
    de Diego: su ejemplo pasa de «noches del 06 y 07» a «noches del 05 y 06».
    Avisarle antes de publicar.
  - 🔴 **Y LA CORRECCIÓN LLEGÓ A TRES DE LOS CUATRO LUGARES.** Unas horas
    después, buscando con el RAG recién construido, apareció que
    `svc_entrega.gs` —**la entrega de turno**, el papel que se pasan los
    kinesiólogos— seguía con `dias === frec ? 'cambiar'`, o sea avisando una
    noche tarde, mientras `estadoDispositivos`, `_flEstado` y `_hjDisp` ya iban
    en `frec-1`. Dos papeles de la misma unidad dando fechas distintas del mismo
    filtro es exactamente lo que hace que el equipo deje de creerle a los dos.
    Corregido a `dias >= frec ? 'vencido' : (dias === frec-1 ? 'cambiar' : 'ok')`,
    con `disp_fecha.js` reescrita: sus asserts codificaban la regla vieja como
    «SEMÁNTICA VALIDADA POR DIEGO» y ahora, además de las fechas, **miden el
    intervalo entre dos cambios encadenados**.
    👉 **Lección para la próxima regla clínica: búscala en TODAS partes antes de
    tocarla.** Una regla de este sistema vive típicamente en cuatro sitios
    —servidor, espejo del cliente, imprimible y chip— y el RAG los encuentra en
    un comando.
    ✅ **EN PRODUCCIÓN: Versión 28 del 10-ago-2026, 3:00, sello `5.48-terreno`**
    (verificado con `fetch` al `/exec`: 200 y el sello nuevo), sobre la misma
    implementación de siempre. Se pegaron **DOS** archivos —`index.html` y
    `servicios.gs`—; `dominio.gs` no cambió en esta tanda y **no** hizo falta
    `cuadrarEncabezados()`. Avisado a Diego en `#mejoras-rce`.
    🪤 **Al pegar por Monaco, elegir el modelo por su URI, no por su contenido.**
    Buscar «el modelo que contenga `obtenerEntregaTurno`» devolvió `api.gs`
    —el dispatcher también nombra esa función— y le escribió encima el
    `servicios.gs` entero. No llegó a guardarse, pero el modo de fallo es real y
    silencioso: la comprobación que lo cazó fue **comparar las 13 longitudes
    UTF-16 del editor contra el paquete, archivo por archivo, antes de ⌘S**.

- **LA COLUMNA SOPORTE DICE CUÁL OXIGENOTERAPIA (10-ago-2026, pedido de Manuel;
  solo index).** «Oxigenoterapia/OAF» a secas no sirve en la ronda. El dato ya
  existía en `VENT_MODO` —el formulario lo pide— y la grilla lo tiraba: ahora la
  etiqueta pasa a **«O2 · NRC»** (CNAF, NRC, MMV, mascarilla; con vía aérea
  artificial, HME o tubo en T) y el nombre largo queda en el tooltip. Si no hay
  modo registrado **no se inventa**: queda el genérico. VM y VNI no se tocan —
  el pedido era la oxigenoterapia. Se lee igual que el soporte: manda la
  evolución del turno, si no el estado de la cama (`c.MODO`).
  - **Y «Mascarilla» pasó a llamarse «MR» (mascarilla de reservorio)**, que es
    como la nombra la unidad; decisión de Manuel al preguntarle. El renombre va
    en el catálogo `VMAPS`, en los selects de modo post-extubación y de soporte
    previo a la reintubación, y en `_PE_META`. Tres capas para que nada se
    rompa: **valor** guardado = `MR`; **etiqueta** del desplegable = «MR
    (reservorio)» vía `_MODO_ETIQ`; y **nombre largo** dentro de la evolución
    vía `_MODO_LARGO` (espejado en `dominio_texto.gs`) — «por MR» no le dice
    nada a quien lee la ficha desde fuera de la unidad, «por mascarilla de
    reservorio» sí. Ojo: `_MODO_LARGO` expande **solo MR**. Al principio expandí
    también NRC y MMV y `via_aerea_previo.js` se puso roja: la narrativa ya
    tenía esas siglas fijadas («Previo en naricera-NRC»). La guardia hizo su
    trabajo — expandir de más es cambiar textos que nadie pidió cambiar. Las evoluciones anteriores guardaron `Mascarilla` y se
    siguen leyendo en todos los consumidores y en la grilla.
    NO se tocó el select de dispositivo post-decanulación (`fDecanQueda`): ahí
    «Mascarilla de oxígeno» es otro vocabulario y no implica reservorio.
  Guardia nueva: `checks/tabla_soporte.js` (13 asserts).

- **VELOCIDAD · LA CONFIGURACIÓN SE LEE UNA VEZ POR PETICIÓN (ago-2026, sin
  cambio de index — NO exige `crearORepararEstructura()`).** Propuesto por
  Manuel Fuentes trayendo el método de otro sistema Apps Script + Sheets (la
  agenda de Colitas): medir por capas antes de tocar, y después demostrar que
  acelerar no cambió ningún dato.
  1. `leerConfig` bajaba la tabla CONFIG **entera cada vez que se le preguntaba
     una clave**, y un arranque pregunta **17 veces** (12 en `_configUI`, 4 en
     camas, 1 en evoluciones) por una tabla de ~20 filas. Ahora hay un memo por
     petición (`_cfgTabla` en esquema.gs): **17 lecturas → 1**.
  2. `configVal` (infra_util.gs) usaba su propio camino por `repoLeerTodos` y
     corre en el de autenticación, o sea en **todas** las llamadas al servidor,
     no solo al arrancar. Ahora comparte el mismo memo.
  3. `catalogo()` y `catMatrices()` igual (GET_BOOT pide fases y matrices).
  4. El memo se olvida en `api()` al entrar y en cada escritura de CONFIG o de
     catálogos ⇒ nadie puede leer configuración vieja. El reseteo en `api()` no
     es decorativo: en producción cada petición es un proceso nuevo, pero **el
     simulador atiende muchas peticiones en un mismo proceso de Node** y sin él
     una prueba vería la configuración de la anterior.
  5. `medirArranque()` (mantenimiento.gs, correr desde el editor) cronometra
     GET_BOOT por capas CON y SIN memo y compara las dos respuestas: si
     difieren en algo, lo dice. Mide con el orden desfavorable al memo a
     propósito (las lecturas quedan tibias del lado de Google).
  6. Guardia: `checks/memo_config.js` (11 asserts: equivalencia de valores
     —incluidas las rarezas de clave duplicada y valor vacío—, 17→1 lecturas,
     e invalidación).
  - **Descartado con evidencia, no por opinión**: el arranque del cliente ya
    hace **un solo viaje** (GET_BOOT, v5.21) y `avisoCierreAnio()` sale por su
    guarda de ventana fuera de dic-feb. **NO se copió de la agenda el caché
    largo con precalentador**: allá el dato es una cita y aquí es un paciente
    en UCI — cachear camas o evoluciones por horas es un riesgo clínico. Solo
    se memoriza lo que no es clínico: CONFIG, CATALOGOS, CAT_MATRICES.
  - **MEDIDO EN EL PROYECTO REAL (5-ago-2026 23:56)**: `GET_BOOT` **3.823 ms →
    1.253 ms** (−2.570 ms, **67%**); solo la configuración **2.717 ms → 345 ms**.
    «Respuesta idéntica con y sin memo: **SÍ ✓**». Referencia sin/con memo:
    camas 294/290 · evoluciones 478/660 · fases 83/138 · matrices 78/0 — esas
    partes varían por ruido de red en ambos sentidos; la que cambia de verdad es
    la config. La medición corrió CON memo primero y SIN memo después, o sea con
    el orden que favorece al comportamiento antiguo: la ganancia real no es menor
    que la medida.
  - **TRAMPA NUEVA (misma sesión)**: el selector de funciones del editor
    **ejecutó la función ANTERIOR** (`cuadrarEncabezados`) aunque la barra ya
    mostraba `medirArranque`; el segundo Ejecutar sí corrió la elegida. Es el
    mismo desfase documentado en la agenda de Colitas. **Antes de creerle a una
    ejecución, leer el registro y confirmar que la salida es la de la función que
    se eligió** — en esa lista conviven `resetearBaseDeDatosCONFIRMAR` y
    `archivarAnioHistoricoCONFIRMAR`. (Aquí no hubo daño: `cuadrarEncabezados`
    es idempotente y el registro dice «ya estaba cuadrada» en las 23 hojas,
    «todas las hojas existían» y `testEsquema: []`.)
  - PUBLICADO: **Versión 21** del 6-ago-2026 1:24, con el mismo ID de
    implementación (la URL del equipo no cambia).
- **OLA 1 · EL EPISODIO SE BAJA UNA SOLA VEZ (6-ago-2026, solo `.gs`, sin tocar
  `index.html` ni rearmar el cohete).** Segunda mitad del trabajo de velocidad:
  el arranque ya estaba resuelto, faltaban los tres flujos que se usan todo el
  día. El diagnóstico no era «algoritmo lento» sino **la misma pregunta repetida
  dentro de una misma acción**.
  1. **`_PRONO_ABIERTO_TS` retirado** (`svc_evoluciones.gs`). Campo transitorio
     que costaba una bajada COMPLETA de EVOLUCIONES por apertura y **no lo leía
     nadie**: 0 usos en los `.gs`, 0 en `index.html` y 0 en el cohete desplegado
     (decodificado íntegro a 960.583 bytes, donde `pronoAbierto` sí sale 5
     veces). Es la ÚNICA respuesta que cambia en toda la Ola 1.
  2. **El episodio viaja por parámetro.** `obtenerEvolucionPrevia(idCama,
     turnoKey, _evos)` y `_pronoAbiertoTS(idCama, turnoKey, _evos)` aceptan las
     evoluciones ya leídas; `obtenerEvoTurno` las lee UNA vez y se las pasa a
     las dos. Antes eran tres bajadas idénticas de la misma hoja, en el mismo
     segundo, dentro de la misma acción.
  3. **`_tz()` memoizado** (`esquema.gs`, `_TZ_MEMO`), invalidado por
     `escribirConfig` y `_memoReset`. **Ojo con el alcance, que es el más ancho
     de los cinco**: `_tz()` no es un rincón raro, lo llaman `hoyISO()` y
     `ahoraTS()` (`infra_fechas.gs`), o sea **cada TIMESTAMP que se escribe** —
     cada evolución, cada hito, cada línea de auditoría. Aparte está la vía de
     `esquemaFilaAObjeto`, que lo pide por cada celda `Date`: esa hoy casi no se
     dispara (`_forzarTexto` mantiene las fechas como texto), pero basta UNA
     celda con formato de fecha para que una pantalla salte a miles de lecturas.
     Medido: 200 filas con celda `Date` pasan de **200 lecturas de CONFIG a 1**,
     con valor idéntico en los casos borde (clave ausente, vacía, duplicada,
     tras escribir, tras resetear). Guardia: `checks/memo_tz.js`.
  4. **`patientId` viaja a los hitos** (`svc_timeline.gs:146`). Sin él,
     `_agregarHitoInternoSinSync` volvía a CAMAS_ESTADO por CADA procedimiento
     del turno a buscar un dato que el guardado ya tenía en la mano.
  5. **Una sola lectura del episodio por guardado** (`_evosCama()`, perezoso y
     local a la invocación). Lo usan el cálculo de días, el histórico de BDT, el
     de test de apnea y la decanulación: los cuatro corren dentro del MISMO
     `conLock` y ANTES del único `repoUpsert`, así que devolvían por fuerza lo
     mismo. **Esto no es cachear datos clínicos** (que sigue prohibido): nada
     sobrevive a la petición.
  - **MEDIDO** (arnés con `repo.gs` y `esquema.gs` reales sobre un
    `SpreadsheetApp` instrumentado; 18 camas, 10 días, 364 filas × 386 columnas):

    | Flujo | Viajes | Celdas |
    |---|---|---|
    | Abrir paciente (turno nuevo) | 11 → **5** (−55%) | 398.638 → **133.120** (−67%) |
    | Abrir paciente (re-editar) | 6 → 6 | sin cambio |
    | Guardar normal | 19 → 19 | sin cambio |
    | Guardar protocolo de decanulación | 40 → **22** (−45%) | 931.357 → **134.803** (−86%) |
    | Guardar con 3 procedimientos | 46 → **37** (−20%) | sin cambio |

    **Los segundos NO están medidos** en estos flujos: lo medido son viajes y
    celdas. Decir «tanto más rápido» sería inventar.
  - **EQUIVALENCIA DEMOSTRADA, no supuesta**: arnés A/B que corre la versión
    anterior y la nueva sobre 12 escenarios clínicos y compara respuesta *y*
    secuela (fila guardada, cama, hitos). **10 de 12 idénticos**; los 2 restantes
    difieren exactamente en el campo retirado a propósito. Las **53 guardias**
    del proyecto pasan, incluida `prono.js` (39 asserts).
  - Guardia nueva: `checks/memo_episodio.js` — fija que el episodio se lea UNA
    vez al abrir y al guardar, que el campo muerto no vuelva (busca la
    asignación, no el nombre: el comentario que lo explica debe poder
    mencionarlo), que los hitos lleven el paciente puesto, y que **la petición
    siguiente vea lo que otro colega acaba de escribir**.
  - Para correr las guardias con navegador en un Mac:
    `export CHROMIUM_PATH="$HOME/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"`.
    Ojo: `checks/rendimiento.js` tiene la ruta `/opt/pw-browsers/chromium`
    **fija** y no lee esa variable — es el único que hay que parchear a mano.
  - **REVISIÓN ADVERSARIAL (11 revisores independientes, encargo de REFUTAR):
    0 refutaciones de 10.** Cada uno montó su propio arnés A/B contra el commit
    anterior; entre ellos sumaron >3.500 escenarios aleatorios comparando la
    base entera (EVOLUCIONES, CAMAS_ESTADO, TIMELINE, PROCEDIMIENTOS,
    REINTUBACIONES) con **0 diferencias**. Lo que dejaron anotado:
    1. ⚠️ **`medirArranque()` ya no es comparable con la cifra del 5-ago.** Su
       `limpiar` ahora apaga también `_TZ_MEMO`, así que la pasada «sin memo»
       mezcla los dos cambios y la línea base es más lenta que la que se midió.
       **No volver a citar el 67% como si saliera de la misma medición.**
    2. ⚠️ **El simulador es ciego a esto por construcción.** `sim_srv.js:26-29`
       devuelve las filas VIVAS de su base, mientras producción arma objetos
       nuevos por lectura (`repo.gs` + `esquemaFilaAObjeto`). O sea: las 33
       guardias de navegador pasarían igual con o sin la Ola 1, y el aliasing no
       se puede cazar ahí. Por eso `memo_episodio.js` lo audita a mano
       (bloque 5) en vez de confiar en el simulador.
    3. El repo REAL (`repoLeerFiltrado`, con su troceado por tramos y el
       fallback del bloque completo) **no lo ejercita ninguna guardia**: las
       cifras de viajes salen del arnés de medición, no de una guardia. Si
       alguien rompe el troceado, las guardias siguen verdes.
- ⚠️ **`obtenerStats` SOLO VE PACIENTES ACTIVOS — y NO se pierde ningún dato
  (verificado a fondo el 6-ago-2026, no hay nada que arreglar).**
  `obtenerStats(desde, hasta)` filtra por fecha pero lee únicamente
  `EVOLUCIONES`, sin `EVOLUCIONES_ARCHIVO` (su comentario lo asume: «todas =
  episodios activos; al egresar se archivan»). O sea que un paciente dado de alta
  dentro del rango no suma en **esa** vista.
  **La cadena de custodia del dato está intacta**, que era la pregunta que
  importaba:
  1. El alta **copia antes de borrar** (`repoInsertar` en el archivo → recién
     después `repoEliminarDonde`), nunca al revés.
  2. Las dos hojas tienen **las mismas 386 columnas**: al archivar no se pierde
     ni un campo.
  3. **Casi todo lee las dos hojas**: `calcularIndicadores` (`svc_indicadores.gs:27`),
     el **REM** (`svc_rem.gs:63`), `datosPivot` (`svc_stats.gs:194`) y
     `obtenerHistorialPaciente` (`svc_evoluciones.gs:659`). La única excepción es
     `obtenerStats`.
  4. Lo único que borra del archivo es el **cierre anual**
     (`archivarAnioHistoricoCONFIRMAR`), que copia a otra planilla, cuenta las
     filas copiadas y **si no cuadran no borra nada** (`mantenimiento.gs:444`).
  Conclusión de Manuel: mientras los datos queden guardados, no se toca. Anotado
  por si algún día una cifra de esa pestaña parece baja: no faltan datos, es que
  esa vista mira solo a los que siguen en la unidad.

- 🔴 **HALLAZGO PREEXISTENTE (6-ago-2026): DOS DEFINICIONES DE «DÍA CON VM» EN
  `calcularIndicadores`, y una infla un indicador centinela.**
  - `svc_indicadores.gs:37` usa `VENT_SOPORTE === 'VM'` (**estrecho**) y alimenta
    `diasVM`, `ventilados`, `vmProlongadaPct` y el **denominador de
    `autoextPor100VM`**.
  - `svc_indicadores.gs:114` usa `VENT_SOPORTE !== 'VM' && VENT_SOPORTE_FINAL !== 'VM'`
    (**ancho**) y alimenta `vmProlongada` y `medianaVMpreTQT`.
  - `VENT_SOPORTE_FINAL` es columna viva (`esquema.gs:89`), la escribe
    `svc_evoluciones.gs:764` en los eventos de vía aérea, y `svc_camas.gs:207`
    usa el criterio ancho: **el raro es el estrecho**.
  - Efecto medido con un paciente cuyo soporte TERMINA en VM: el mismo payload
    dice «el traqueostomizado llevaba 10 días de VM» y a la vez «hubo 1 día-VM y
    ningún paciente con VM prolongada»; y **`autoextPor100VM` salió 100 contra
    una meta de 1–2 (~11× inflado)** porque el denominador pierde días-VM reales.
  - **Arreglarlo exige decidir cuál criterio es el clínicamente correcto** — eso
    es de Manuel y Diego, no de quien pase por el código. Anotado también en la
    cabecera de `checks/tablero.js`, cuyo fixture no tiene ni una fila con
    `VENT_SOPORTE_FINAL` y por eso no puede verlo.

- 🔴 **HALLAZGO PREEXISTENTE, NO de la Ola 1: LA PRONACIÓN HEREDADA — un
  paciente puede ver las horas de prono del ocupante anterior de su cama.**
  Riesgo asistencial, no cosmético: la app dice «lleva X horas en prono» de otra
  persona, y eso puede inducir a supinar antes de tiempo o a buscar lesiones por
  presión que no existen. Dos revisores lo reprodujeron por separado («tras
  108,5 h en prono», horas de otro paciente).
  - **La causa son TRES lectores que filtran solo por `ID_CAMA`**, no uno:
    `obtenerEvolucionPrevia` (`svc_evoluciones.gs:536`),
    `obtenerEvolucionesRecientes` (`:597`) y `_pronoAbiertoTS` (`:811`). Si en
    EVOLUCIONES quedan filas de un episodio terminado en esa cama, se las comen
    como propias.
  - **Y `_limpiarCamaInterno` (`svc_camas.gs:376`) deja esas filas vivas**: vacía
    CAMAS_ESTADO campo por campo pero **no toca EVOLUCIONES** (0 menciones en la
    función).
  - **RENDIJAS REALMENTE ALCANZABLES** (verificadas, para no re-investigarlas):
    1. **`limpiarCamasManual('3,5,8')`** (`svc_camas.gs:412`), que se corre a
       mano desde el editor: llama a `_limpiarCamaInterno` y **no archiva nada**.
       Es la vía más probable de las que ya ocurrieron.
    2. **Alta de un episodio SIN `PATIENT_ID`.** `darAltaPaciente` archiva y
       borra dentro de un `if (pid)` (`svc_camas.gs:278-280`): sin pid, el alta
       ocurre y las evoluciones **se quedan para siempre** en la hoja viva.
    3. `LIMPIAR_CAMA` por la API (`api.gs:86`). Ojo: **no se dispara desde la
       interfaz** — 0 menciones en `v2/index.html`.
  - **RUTAS SANAS, ya verificadas (no volver a auditarlas):** `darAltaPaciente`
    con pid archiva a EVOLUCIONES_ARCHIVO y borra por `PATIENT_ID`;
    `moverACamaVacia` reetiqueta el episodio (`_reetiquetarEpisodioACama`);
    `_mtoLimpiarPaciente` (`mantenimiento_manuel.gs:332`) borra por `PATIENT_ID`
    en las seis hojas de `_MTO_HOJAS_PACIENTE` (EVOLUCIONES,
    EVOLUCIONES_ARCHIVO, PROCEDIMIENTOS, TIMELINE, REINTUBACIONES,
    ARCHIVO_PACIENTES) **antes** de llamar a `_limpiarCamaInterno`; y `_epiPrev`
    del guardado sí filtra por `PATIENT_ID`, así que los días de VM/VNI/VA están
    a salvo.
  - **NINGUNA GUARDIA CUBRE LA HERENCIA.** `prono.js` tiene 39 asserts y **cero
    menciones de `PATIENT_ID`** (todos son de estado-vs-evento); `cama_limpia.js`
    solo mira las columnas de CAMAS_ESTADO, no EVOLUCIONES. Es exactamente el
    caso de «bug que costó más de un intercambio ⇒ guardia nueva».
  - 🧪 **FILTRAR POR `PATIENT_ID` SE PROBÓ EL 6-AGO Y SE REVIRTIÓ. No volver a
    intentarlo sin leer esto.** Se implementó (filtro por paciente en los tres
    lectores, con `_delEpisodio`/`_pacienteDeCama`), pasó su guardia nueva y pasó
    las 54 guardias del harness. Aun así **se revirtió**, porque tres revisores
    independientes reprodujeron el daño:
    1. **Oculta pronaciones VERDADERAS del mismo paciente.** `ingresarPaciente`
       genera un `PATIENT_ID` nuevo SIEMPRE. Si a un paciente pronado se le
       repara la cama con `limpiarCamasManual` y se le re-ingresa —el uso para el
       que esa herramienta existe—, sus propias evoluciones conservan el pid
       viejo: `pronoAbierto` pasa de `2026-08-01 19:00` a `""`, la previa a
       `null`, y un ciclo real de 36,5 h no queda registrado en ninguna parte.
       Basta **una sola fila anónima** para lo mismo; que las hay lo asume el
       propio código en `mantenimiento.gs:524` (`f.PATIENT_ID || f.ID_CAMA`).
    2. **El riesgo es simétrico, y este lado es peor.** Mostrar horas ajenas es
       malo; ocultar que un paciente lleva 36 h prono decide igual de mal cuándo
       supinar y dónde buscar lesiones por presión.
    3. **Hay un CUARTO lector, y es el que escribe**: `obtenerEvolucion`
       (`svc_evoluciones.gs:525`) busca por `ID_EVOLUCION = CAMA_<cama>_<turnoKey>`,
       sin paciente, y `guardarEvolucion` fusiona esa fila en el payload. Si la
       cama rota **dentro del mismo turno** (alta 10:00, ingreso 14:00), le
       inyecta al nuevo el pid del anterior. Filtrar en los tres lectores no toca
       esto.
    - Moraleja de método: **el harness en verde no valida un cambio clínico.** La
      guardia la escribió quien hizo el cambio, y solo medía la ausencia de la
      herencia — nunca lo que se perdía por el camino.
  - ✅ **CERRADO POR EL ALTA (6-ago-2026), con la regla clínica que dio Manuel:**
    «cada vez que se da de alta al paciente debe eliminarse el conteo de horas de
    prono; lo mismo si se marca el supino». Se atacó la CAUSA, no los lectores:
    - `darAltaPaciente` llama ahora a **`_archivarEvolucionesDeCama(idCama)`**
      después del bloque `if (pid)`. Archiva a `EVOLUCIONES_ARCHIVO` y saca de la
      hoja viva **todas** las filas de esa cama — las del episodio sin
      `PATIENT_ID` y las huérfanas de un ocupante anterior. Nada se borra sin
      archivar antes. Con eso el siguiente ocupante ya no puede heredar nada.
    - La otra mitad de la regla **ya se cumplía**: `_pronoAbiertoTS` cierra el
      ciclo en cuanto ve `RESP_SUPINO_EVENTO` (`svc_evoluciones.gs:821`).
    - `_archivarEvolucionesDeCama` **NO** se llama desde `_limpiarCamaInterno`, a
      propósito: `moverACamaVacia` lo usa con el paciente vivo y ahí las filas se
      reetiquetan. Fijado en el bloque 10c de la guardia (el traslado archiva 0).
  - ⚠️ **Lo que sigue abierto: `limpiarCamasManual`.** No archiva, y es correcto
    que no lo haga: es una herramienta de reparación que puede correrse con el
    paciente todavía en la cama, y ahí archivarle sus evoluciones lo dejaría sin
    historia en pantalla. Ahora **avisa por consola** cuántas filas vivas deja y
    recomienda dar el alta si la cama va a recibir a otro paciente. Los bloques
    1, 2 y 9 de `checks/prono_paciente.js` miden esa ruta con su número (87 h).
  - ✅ **LA RESACA YA TIENE RUTINA (10-ago-2026, `mantenimiento.gs`, solo
    servidor).** El archivado por cama impide que se ensucie de aquí en
    adelante, pero no limpia lo que quedó de antes: camas cuya hoja viva mezcla
    filas de DOS pacientes. `repararEvolucionesAjenasSIMULACRO()` /
    `...CONFIRMAR()` archivan a EVOLUCIONES_ARCHIVO **solo lo inequívoco**:
    filas con `PATIENT_ID` distinto y no vacío al del ocupante, o cualquier fila
    en cama LIBRE. **Las filas sin `PATIENT_ID` no se tocan jamás** —y tampoco
    las de una cama ocupada cuyo censo perdió el pid—: solo se informan al final
    del registro. Es la lección de la reversión del 6-ago escrita en código; el
    pid se regenera al re-ingresar, así que archivar una fila anónima puede
    borrarle la historia al paciente que está en la cama. Respalda antes de
    tocar nada (si el respaldo falla, cancela entero), copia al archivo ANTES de
    borrar y deja `REPARAR_EVOS_AJENAS` en AUDIT_LOG. Idempotente. Guardia
    `checks/reparar_ajenas.js` (26 asserts, **verificada fallando**: al
    archivar también las filas anónimas se ponen 6 en rojo).
  - Ojo: **deroga la premisa «la hoja viva solo tiene el episodio en curso»**,
    que aparece escrita como verificada en revisiones anteriores y que sigue
    guiando a quien escriba un pipeline. Regla que la reemplaza, con su límite:
    **en análisis y pipelines, filtrar por `PATIENT_ID`, nunca por `ID_CAMA`
    sola. En los lectores del episodio EN VIVO, no**: ahí el pid puede faltar o
    haber sido regenerado, y filtrar esconde datos verdaderos del paciente que
    está en la cama.
  - ✅ **PUBLICADA: Versión 22 del 6-ago-2026 7:50**, mismo ID de
    implementación. Verificado en el registro de Ejecuciones: `doGet` y `api`
    de la Versión 22, **todas «Completada», cero errores**, con el turno de la
    mañana usándola.
  - 🪤 **TRAMPA (costó un susto):** el editor de Apps Script abierto desde una
    sesión anterior muestra el contenido que tenía **en memoria**, no lo
    guardado. Al verificar un pegado, **recargar la pestaña primero** (mejor
    ⌘⇧R): sin recargar parecía que los archivos no tenían los cambios, y tras
    recargar estaban todos. Y el screenshot del navegador **no pinta el iframe
    de la app** aunque funcione: la app «en blanco» se descarta mirando el
    registro de Ejecuciones, no la captura.
  - **Ola 2: MEDIDA Y DESCARTADA (6-ago-2026). No reabrirla sin datos nuevos.**
    Fusionar `GET_STATS`+`GET_INDICADORES` no se hace, y el motivo es medición:
    las dos mitades ya salen **en paralelo** desde el front, así que el reloj es
    el de la más lenta; y la más lenta (indicadores) cuesta **~7×** lo que cuesta
    stats. Fusionar multiplicaría por 7 el tiempo hasta el primer dato pintado
    para ahorrar 4 viajes que coinciden una vez por sesión. Tampoco había
    lecturas duplicadas *dentro* de cada función (indicadores baja 6 hojas una
    vez cada una; stats, 4). Lo que sí salió de ahí: el criterio de las 48 h
    estaba escrito **dos veces** en `calcularIndicadores` y coincidían por
    suerte; ahora se empareja una sola vez.
- 🔴 **UNA SOLA DEFINICIÓN DE «DÍA CON VM» (8-ago-2026). CAMBIA NÚMEROS QUE EL
  EQUIPO YA VEÍA — avisar antes de pegar.** En `calcularIndicadores` convivían
  dos: el denominador de *autoextubaciones por 100 días-VM* contaba solo el
  soporte de INICIO del turno (`VENT_SOPORTE`), mientras que *VM prolongada* y
  la *mediana pre-TQT* ya contaban también el de CIERRE (`VENT_SOPORTE_FINAL`).
  Con un paciente que entraba en VNI y terminaba conectado, ese turno no contaba
  como día-VM: el denominador se quedaba corto y la tasa se disparaba — **medida
  en 100 contra una meta de 1–2, unas 11 veces**.
  - **Decisión clínica de Manuel Fuentes:** día con VM = **el paciente estuvo en
    VM en algún momento del turno**, al empezarlo o al cerrarlo. Queda como
    `_esDiaVM(e)`, usada por los dos sitios; ya no hay dos verdades.
  - **Qué se mueve:** `diasVM`, `ventilados`, `autoextPor100VM` y
    `vmProlongadaPct` (por su denominador). Los valores nuevos son más altos en
    el denominador y por tanto **las tasas bajan**. No es que antes estuvieran
    mal contados los eventos: estaba mal el universo contra el que se dividían.
  - Guardia: `checks/indicadores.js` gana un paciente P4 que entra en VNI y
    termina en VM, con dos asserts (`diasVM = 12`, `ventilados = 4`). Probado que
    protegen: con la definición vieja los dos fallan.
- **OLA 3 · EL TABLERO DEJA DE BAJAR 386 COLUMNAS PARA USAR 21 (8-ago-2026,
  solo `.gs`, sin tocar `index.html`).** Sobre la 5.45. Sale de la Ola 2: si
  indicadores es lo más caro del sistema, el problema no es cuántas veces se
  llama sino **cuánto baja cada vez**.
  1. **Lo medido:** `calcularIndicadores` usa **21 de las 386 columnas** de
     EVOLUCIONES y las bajaba enteras, dos veces (viva + `EVOLUCIONES_ARCHIVO`).
     El costo crece con el historial acumulado **aunque el rango consultado sea
     de un mes**: 2.000 filas ya son 0,77 M de celdas por pantalla.
  2. **`repoLeerColumnas(hoja, campos)`** (repo.gs) baja solo esas columnas,
     agrupadas en como mucho `_COLS_MAX_TRAMOS` bloques contiguos. El techo de
     viajes es lo importante: cada `getRange().getValues()` es un viaje de red
     con costo fijo, así que «pedir solo lo justo» puede salir **más caro** que
     bajar la fila entera. Con las 21 columnas: 1 viaje → 324 columnas, 6 → 85,
     10 → 29; la curva se aplana pasados los 10. Cae a la lectura completa si la
     hoja es chica (≤40.000 celdas) o si igual habría que bajar más de media
     fila.
  3. **`_CAMPOS_INDICADORES`** se declara junto al cálculo, no dentro del repo:
     la lista es parte de la definición del indicador.
  4. ⚠️ **La letra chica, que es lo peligroso: el campo que no se pide llega
     VACÍO, no llega roto.** Un campo olvidado no rompe nada — deja el indicador
     en 0 y nadie se entera. Contra eso hay **tres redes distintas**, y ninguna
     sobra porque cada una falla donde la otra no llega:
     - **La lista sale del código.** `checks/columnas.js` la deriva del propio
       fuente y falla si a la declarada le falta alguno, en vez de confiar en la
       memoria de quien la escribió.
     - **Lo leído a medias no se puede guardar.** Los objetos que devuelve
       `repoLeerColumnas` van marcados (`_PARCIAL`, no enumerable: no sale en
       `JSON.stringify` ni en `Object.keys`, y `esquemaObjetoAFila` recorre el
       esquema, así que no cambia ni un dato) y `repoInsertar`, `repoUpsert`,
       `repoActualizar` y `repoActualizarDonde` los **rechazan con error**. Ese
       es el daño de verdad: 21 columnas leídas y 365 en blanco, guardadas tal
       cual, **borrarían** esas 365. Hoy nadie escribe desde el tablero —lo
       comprueba el punto 9 de la guardia, con lista blanca de archivos— y esto
       existe para que siga siendo verdad sin que nadie tenga que acordarse.
     - **Auditoría con datos reales.** Con `_COLS_AUDIT` encendido, cada fila
       viaja en un `Proxy` que registra los accesos a campos **no declarados**,
       aunque hoy lleguen con valor por caer dentro del bloque de un vecino:
       justo esos son los que se romperían mañana en silencio.
  5. La guardia además **se prueba a sí misma**: quita un campo de la lista y
     exige que el resultado cambie. Anota su propio límite: 10 de los 21 campos
     viajan dentro del bloque de un vecino, así que el A/B **no puede verlos** —
     a esos los cubre la lista derivada del fuente, no la comparación.
  6. Los dobles de `repoLeerColumnas` en `checks/indicadores.js`, `checks/v42.js`
     y `sim/sim_srv.js` **recortan de verdad**: si un cálculo usa un campo que
     no declaró, el número sale mal en la simulación en vez de salir mal en la
     UCI.
  - 🔴 **EL REM NO SE TOCÓ, Y NO POR PEREZA.** `construirREM` usa 18 columnas y
    ganaría más (21×), pero tiene una trampa que ningún análisis de `e.CAMPO`
    puede ver: `_REM_EVAL_CAMPOS` (svc_rem.gs:37) son **15 nombres de columna
    leídos por variable** (`e[c]`), y son justo los que deciden la evaluación
    intermedia del formulario oficial. Olvidarlos dejaría la casilla B.3 del REM
    en 0 sin que nada fallara. Si algún día se hace: declarar
    `_CAMPOS_REM.concat(_REM_EVAL_CAMPOS)` y extender la guardia; el punto 2 de
    `checks/columnas.js` ya sabe reconocer ese patrón.
  - 🔴 **MEDIDA EN LA PLANILLA REAL Y APAGADA. `_COLS_OFF = true`.** Dos
    corridas independientes (8-ago-2026, 18:32 y 18:47) — los datos son el
    resultado de verdad de esta ola:
    | GET_INDICADORES | corrida 1 | corrida 2 |
    |---|---|---|
    | **hoja entera** | **1.465 ms** | **1.545 ms** |
    | hasta 1 lectura | 1.626 (+11%) | 1.898 (+23%) |
    | hasta 3 lecturas | 2.670 (+82%) | 1.688 (+9%) |
    | hasta 6 lecturas | 1.670 (+14%) | 2.382 (+54%) |
    | hasta 10 lecturas | 2.239 (+53%) | 2.839 (+84%) |
    - **Leer la hoja entera ganó las ocho comparaciones.** El ahorro de celdas
      es real (13× medido en Node) pero **en Apps Script el viaje pesa más que
      la celda**, y a este volumen no alcanza a pagarse.
    - **Repetir la medición es lo que la vuelve sólida:** entre las dos corridas
      **el orden de los techos se dio vuelta** (el 3 pasó de peor a mejor, el 6
      al revés) ⇒ las diferencias *entre techos* son ruido de red. Lo que no se
      movió es que la lectura entera gana siempre, y con el tiempo más estable.
      Una sola corrida habría dejado elegir «el mejor techo» sobre puro ruido.
    - **El volumen es la clave, y desmiente la premisa de la que nació la ola:**
      EVOLUCIONES tiene **136 filas** y EVOLUCIONES_ARCHIVO **90** — son
      **87.236 celdas por tablero, no millones**. La lectura por columnas sí se
      activó (136 × 386 = 52.496 > el umbral de 40.000), así que la comparación
      fue real; simplemente no hay bastante dato todavía para que gane. De paso:
      **el tablero no está lento** (1.465 ms), o sea que el problema que esto
      venía a resolver aún no ha llegado.
    - Los números traen ruido —el techo 3 no puede ser peor que el 6— pero
      ninguna corrida quedó por debajo de leer entero.
    - **El código se queda apagado, no se borra**: tiene interruptor, medidor,
      9 bloques de guardia y esta medición anotada. El día que la hoja crezca de
      verdad, `medirTablero()` vuelve a decidir. Si se reactiva, **subir antes
      el umbral de 40.000 celdas**: a 52.496 ya perdía.
    - Lo que **sí queda encendido** y no depende de esto: el blindaje de
      escritura contra registros parciales y la definición única de día-VM.
  - ⏳ **LAS DOS FUNCIONES QUE HAY QUE CORRER EN LA PLANILLA ANTES DE ENCENDERLA
    (fueron las que dieron el veredicto de arriba)**, en este orden:
    1. **`verificarTablero()`** — la que decide si los datos están bien. Con los
       datos REALES, compara el tablero por columnas contra el tablero entero
       **indicador por indicador**, en dos rangos (mes en curso y año completo,
       porque un rango vacío sale «idéntico» sin haber probado nada); revisa
       **cada 0 uno por uno** —un 0 puede ser verdad (no hubo autoextubaciones)
       o ser el síntoma, y la única forma de distinguirlo es que valga 0 en los
       dos caminos—; y lista los campos tocados sin declarar. Veredicto de una
       línea: se puede dejar puesta, o no.
    2. **`medirTablero()`** — la que decide si vale la pena. Corre el tablero
       leyendo entero y con techos de 1, 3, 6 y 10 lecturas por hoja y dice cuál
       ganó. **Si ninguno le gana a leer la hoja entera, lo correcto es poner
       `_COLS_OFF = true` y anotarlo, no dejar el código puesto por si acaso.**
    Lo medido en Node sobre 400 filas sintéticas —154.617 → 34.217 celdas, 4,5×
    menos, a cambio de 10 viajes más— **resultó ser el lado equivocado de la
    balanza**: las celdas ahorradas no pagaron los viajes. Contar celdas en Node
    predijo mal el reloj en Apps Script; por eso la regla es medir en la
    planilla y no declarar segundos que no se midieron ahí.
  - 🪤 **`_auditar` YA EXISTÍA en `api.gs`** — es el envoltorio que escribe la
    traza de auditoría de cada acción. La primera versión de la auditoría de
    columnas se llamaba igual y **la habría pisado en silencio**, porque en Apps
    Script todos los archivos comparten un único espacio global. Lo cazó
    `checks/paquete.js` al fusionar. Por eso la familia nueva lleva prefijo:
    `_colsTramos`, `_colsMarcar`, `_colsAuditar`, `_colsEsParcial`,
    `_colsExigirCompleto`. **Antes de nombrar una función nueva en este
    proyecto, `grep -rn "function nombre" v2/`.**
  - Batería: 56 guardias, la nueva incluida (9 bloques: lista derivada del
    fuente, accesos dinámicos, A/B, mutación, hoja chica, extremos del
    agrupador, escritura bloqueada, auditoría y lista blanca de usuarios). La
    simulación de punta a punta da **exactamente lo mismo que antes del cambio**
    (16/26 turnos, 8/8 egresos, 3/7 eventos, cero errores JS), comparada contra
    un worktree en `59ef890`.

- **OLA 4 — EL GUARDADO Y EL CAMBIO DE PACIENTE CON LA MITAD DE LOS VIAJES
  (8-ago-2026, rama `guardado-con-menos-viajes`, solo `.gs`).** La Ola 1 dejó
  dicho «guardar normal y re-editar no cambian»; esta ola va justo ahí. El
  costo no estaba en EVOLUCIONES sino alrededor: la fila del turno se buscaba
  hasta TRES veces (fusión, histórico de BDT, test de apnea), CAMAS_ESTADO se
  escribía hasta CINCO veces por guardado (PATIENT_ID, 2 fechas de ingreso,
  sync del turno, cache de timeline — cada una busca fila, relee y escribe),
  PROCEDIMIENTOS y TIMELINE se bajaban ENTERAS para reemplazar los 2-4
  registros de un turno (costo que crecía con el año acumulado), cada
  hito/procedimiento pagaba su propio viaje de inserción, `_tz()` bajaba la
  hoja CONFIG aparte del memo de `leerConfig`, y en producción CADA llamada
  autenticada bajaba KINESIOLOGOS para resolver la misma firma.
  - **Viajes medidos con `build/medir_guardado.js`** (repo.gs + esquema.gs
    REALES sobre hojas simuladas que cuentan getValues/setValues/deleteRows,
    con el volumen real: 136 evos + 90 archivo + 12/18 camas):
    | acción | antes | ahora |
    |---|---|---|
    | guardar turno nuevo (2 procs) | 24 | **13** |
    | re-guardar el mismo turno | 30 | **17** |
    | guardado de ingreso | 39 | **13** |
    | decanulación (BDT+apnea+4 procs) | 30 | **13** |
    | reintubación | 26 | **14** |
    | abrir paciente (GET_EVO_TURNO) | 4 | **3** |
    | reabrir turno guardado | 5 | **3** |
    | + cada llamada autenticada (prod) | +2 | **+0** (caché 5 min) |
    ✅ **Y LOS SEGUNDOS, MEDIDOS EN LA PLANILLA REAL (8-ago-2026, 20:09 y
    20:17, `medirGuardado` sobre la cama de prueba 21, antes y después de
    pegar):**
    | ms reales | antes | después |
    |---|---|---|
    | abrir paciente (GET_EVO_TURNO) | 1.414 / 1.373 | **470 / 479** |
    | guardar evolución (crear) | 6.483 | **3.364** |
    | re-guardar el mismo turno | 7.682 | **3.389** |
    Guardar bajó de ~7 s a ~3,4 s y abrir de ~1,4 s a ~0,5 s. Protocolo usado:
    pegar SOLO mantenimiento_manuel → `medirGuardadoEnCamaPrueba()` (= antes)
    → pegar repo/esquema/infra/servicios → correr de nuevo (= después). El
    medidor solo escribe en camas de prueba (valida `_esCamaPrueba`), restaura
    la cama al terminar, y las camas de prueba se retiraron después con la
    rutina quitarCamasPrueba (0 filas de historia tocadas). Pegado verificado
    carácter a carácter contra el repo vía el modelo de Monaco (longitud
    UTF-16: los emojis cuentan doble — un +1 ahí no es corrupción). SIN
    versión nueva: publicar es decisión de Diego.
  - **Cómo quedó el guardado**: la fila del turno se ubica UNA vez
    (`repoBuscarFila` + `repoLeerFila`) y esa misma sirve para la fusión, BDT,
    apnea y el upsert final (`repoUpsertEnFila` — válido porque todo corre en
    el mismo lock y nada mueve filas de EVOLUCIONES entre medio); las fechas
    de ingreso se corrigen EN MEMORIA y viajan en el ÚNICO sync a CAMAS_ESTADO
    del final (`repoEscribirFila`: fila completa desde el objeto leído, sin
    releer — todas las hojas van en formato texto `@`, la ida-vuelta es sin
    pérdida); los procedimientos se reemplazan leyendo SOLO su columna clave
    (`repoEliminarPorCols`) y se insertan en UN setValues
    (`repoInsertarVarios`); la línea de tiempo del guardado es UNA pasada
    (`_timelineDelGuardado`): lee TIMELINE una vez, borra los hitos auto del
    turno por tramos (`repoEliminarFilas`), inserta el lote (hito de ingreso
    incluido) y devuelve el TIMELINE_JSON coherente que viaja en el sync
    único.
  - **Dos bugs reales cazados de paso:**
    1. **El cache de timeline quedaba con HITOS FANTASMA**: si un re-guardado
       quitaba todos los procedimientos, `_crearHitosDesdeProcedimientos`
       borraba los hitos y retornaba SIN resincronizar TIMELINE_JSON — la
       tarjeta de la cama (obtenerTodasLasCamas lo parsea a `c.TIMELINE`)
       seguía mostrando hitos borrados. Ahora el JSON se devuelve SIEMPRE.
    2. **El borde de las filas físicas**: `repoInsertar` hacía getRange más
       allá de `getMaxRows()` cuando la hoja se quedaba sin filas — y las
       hojas de crecimiento (AUDIT_LOG suma una fila por CADA escritura)
       iban directo a ese tope. En PROCEDIMIENTOS/TIMELINE tumbaba el guardado
       entero; en AUDIT_LOG ni siquiera eso: su try/catch se lo traga y la
       traza de auditoría SE PIERDE EN SILENCIO. `_repoAsegurarFilas` expande
       antes de escribir. (La guardia lo prueba con la hoja al borde: en el
       código anterior revienta, ahora expande.)
  - **firmaDeEmail con caché de 5 min POR EMAIL** (CacheService): la lista del
    staff es configuración, no dato clínico. El trade-off dicho entero:
    desactivar a un kinesiólogo tarda hasta 5 min en propagarse al bloqueo de
    escritura. Solo se cachea el HALLAZGO: dar de alta a alguien nuevo
    funciona al instante.
  - **Guardia `checks/guardado_viajes.js`** (A/B contra worktree en
    `e664f3e`, reloj y uid congelados): respuestas de la API IDÉNTICAS en los
    8 escenarios, EVOLUCIONES byte a byte, TIMELINE/PROCEDIMIENTOS como
    conjunto (los ids autogenerados y el orden físico cambian de mecanismo),
    menos viajes con techo anotado, y los DOS controles negativos (el cache
    fantasma existe en el base; el borde revienta en el base). 🪤 El banco
    emite ~3 MB de JSON por stdout: SIN `process.exit()` tras el write —
    sobre un pipe el exit trunca a 64 KB (nos pasó).
  - **Lo que NO se tocó, y por qué**: el retry automático del front (v5.25) ya
    era seguro — repoUpsert/procs/hitos son idempotentes por turno y el hito
    de ingreso solo se crea en `accion==='crear'`; `recargarSilencioso()`
    (GET_TODAS_CAMAS + GET_EVOS_DEL_DIA tras guardar) corre en background sin
    bloquear al kine y tocarlo exigía index.html — fuera del alcance de una
    ola solo-servidor.
- 🔴 **EL FRONT DESPLEGADO ESTÁ EN 5.22, NO EN 5.43 (descubierto 6-ago-2026).**
  El `index.html` del proyecto es, **por dentro**, `5.22-cierre` — no es la
  etiqueta desfasada. Verificado decodificando el base64 del cargador desde el
  propio editor (`monaco.editor.getModels()`):

  | | Proyecto (producción) | Repo |
  |---|---|---|
  | Versión declarada y real | 5.22-cierre | 5.43-cierres |
  | Carga útil | 779.883 bytes | 960.583 bytes |
  | `pronoAbierto` | **0** | 5 |
  | `TEXTO_BLOQUES` | **0** | sí |

  Consecuencias: (a) todo el trabajo de interfaz de 5.23→5.43 está en el repo y
  **no** en lo que usa el equipo; (b) hoy corre un **servidor 5.43 con un front
  5.22**, combinación que **ninguna guardia cubre** — las guardias se corren
  siempre contra `v2/index.html`; (c) de rebote, confirma que retirar
  `_PRONO_ABIERTO_TS` es inocuo, porque este front ni siquiera tiene
  `pronoAbierto`. No se sabe cuándo ni cómo se degradó; puede haber sido un
  pegado propio. Consultado a Diego en #mejoras-rce el 6-ago; **no pegar el
  cohete 5.43 hasta que responda**.
- **v5.34–v5.36 · GENERADOR DE TEXTO VIVO + DÍAS COMO BUDA (4-ago-2026,
  cohete v5.36-noche; sin cambio de esquema).** Ronda nacida de reportes de
  Diego en uso real. TRES lecciones caras:
  1. **v5.34 · Los chips no regeneraban el texto.** Reporte: marcó «KTM
     nivel 1» y la evolución siguió diciendo «KTM contraindicada» (la réplica
     del turno anterior). Causa: `_rtxtLive` colgaba de 'input'/'change' del
     form, pero estado/nivel KTM, asistencia, cuff e IMS son
     `<button type="button">` — un botón NO emite esos eventos (mismo tropiezo
     del riel v5.25). Arreglo: listener 'click' delegado en #kf que cubre
     cualquier chip presente o futuro. Además **aviso de desfase al guardar**:
     con edición manual la regeneración queda en pausa por diseño, así que
     antes de guardar se comparan BLOQUE a BLOQUE (etiquetas TEXTO_BLOQUES de
     v5.23) el texto base de la edición vs el que saldría del motor; si no
     calzan, uiConfirm muestra «el texto dice / registraste» y decide el
     colega. Guardia `checks/texto_vivo.js` (11 asserts, verificada fallando
     contra el index anterior).
  2. **v5.35 · LOS DÍAS SE CUENTAN COMO LA LISTA OFICIAL (BUDA): días de
     CALENDARIO, ingreso = Día 0.** Diego mandó FOTO de la «Lista de
     hospitalizados UCI» del 3-ago (sistema BUDA): las 17 camas cuadran con
     `hoy − fecha ingreso`. Esto REVIERTE los bloques de 24 h de v5.19, que
     se construyó sobre un supuesto FALSO mío (que BUDA contaba por bloques).
     TS_INGRESO se sigue guardando (dato válido; ya no decide el número).
     `dias24`→`diasCal` en el index. Y **DIAS_VM/VA se CONGELAN al extubar**
     («se para el día que se extuba») en vez de caer a 0: el turno que extuba
     SÍ suma; el valor congelado se toma del turno anterior (no existe campo
     de fin de soporte — anotado como mejora). Guardia `checks/dias_estadia.js`
     asserta las 17 camas de la lista real (reemplaza a dias24.js).
  3. **v5.36→v5.37 · CAMA = EN VIVO · REGISTRO = LA HOJA DEL TURNO (regla
     DEFINITIVA, afinada por Diego a la 01:00 en pleno turno de noche).**
     Diego preguntó «¿a esta hora ya es otro día?» y en v5.36 respondí
     empujando la evolución de la Noche al día siguiente (fecha efectiva).
     **REVERTIDO ESA MISMA NOCHE**: la regla real tiene DOS vistas a
     propósito — la TARJETA DE CAMA cuenta contra el reloj REAL («en camas
     veo lo que pasa, lo real en vivo»: a las 00:01 ya dice el día nuevo), y
     el REGISTRO/evolución cuenta contra LA FECHA DEL TURNO (la hoja de la
     noche del 3 PERTENECE al 3; «los días se actualizan en la mañana al
     cambio de turno y aparece una planilla nueva limpia» — referencia de
     fecha de los procedimientos). Que difieran en 1 durante la madrugada es
     INTENCIONAL. NO volver a fechar los días con `_fechaEfectivaTurno`: esa
     función sigue vigente SOLO para dispositivos (v5.20) y eventos rápidos.
     De paso se MUDÓ de svc_eventos.gs a infra_fechas.gs (helper puro;
     dejarla allá obligaba a cada arnés a cargar svc_eventos —
     via_aerea_previo dejó de guardar y lo cazó la batería); checks/eventos.js
     la stubea para no pisar sus relojes. Guardia: bloque 3 de
     dias_estadia.js asserta las DOS vistas y la diferencia intencional.
  - **CORRECCIÓN DE FECHAS REALES (`mantenimiento_manuel.gs`, estado 4-ago)**:
    el simulacro de Diego (00:40) reveló que Manuel YA CONFIRMÓ su tanda
    vieja ⇒ 9 camas con fecha escrita, **5 equivocadas por ±1 día** (8, 9,
    13, 15, 18; el registro diario anota la noche bajo el día en que EMPIEZA,
    BUDA no). La tabla `_MTO_FECHAS` quedó con las fechas de la LISTA OFICIAL
    y **guardia POR NOMBRE** (`nom`: fragmento del apellido; cama con otro
    nombre = rotó = se salta — reemplaza a la guardia por fecha-de-carga, que
    murió cuando la tanda vieja escribió fechas). Las camas 11/14/16/17 van
    igual con fecha idéntica: su re-sellado quedó con la regla vieja. El
    re-sellado usa fecha efectiva y CONSERVA los DIAS_VM históricos si el
    reloj de VM no viene en los campos (extubadas 9/15 — antes los borraba a
    0). Camas 7 y 10 egresaron el 4-ago: NO se persiguen (decisión de Diego,
    período de aprendizaje). En cama 7 ahora está la señora trasladada DESDE
    la 3 (fecha 22-jul viajó con ella). PENDIENTE: Diego corre
    SIMULACRO→pega registro→CONFIRMAR.
  - **Diego ROMPIÓ el editor** pegando archivos sueltos del repo
    (dominio_texto → `_firmaCache` duplicado): en producción son 9 .gs
    fusionados. `/exec` NUNCA se cayó (sirve la versión publicada — la regla
    es no tocar «Nueva versión» hasta que `/dev` cargue). Camino de
    recuperación: `build/RCE-KINE_completo_v536.zip` (paquete verificado).
- **v5.38 · ENTREGA ANCHA EN DOS PISOS + DIAGNÓSTICO EN VEZ DEL CÓDIGO
  (4-ago-2026, cohete v5.38-entrega; sin cambio de esquema).**
  1. **Entrega rediseñada al mockup C** (`scratchpad/mockup_entrega_ancho.html`,
     elegido por Diego entre 3): cada paciente ocupa el ancho COMPLETO de la
     hoja. Barra de identidad (cama · nombre · edad/sexo/días · chips ·
     **diagnóstico**) + piso 1 «cómo está AHORA» (vía aérea y soporte ·
     parámetros · neuro/HDN · secreciones y circuito) + piso 2 «qué pasó y qué
     sigue» (eventos del episodio · rehabilitación y evaluaciones · plan).
     Antes eran 2 columnas de tarjetas angostas: se perdía media hoja de ancho
     y eventos/plan quedaban espachurrados. `.ent-fichas` a 1 columna también
     en `@media print`.
  2. **La ficha SIN evolución muestra el turno ANTERIOR** (petición de Diego:
     antes salía hueca — ~15 campos vacíos — y la hoja impresa no servía).
     `obtenerEntregaTurno` calcula `evoPrevPorCama` (última del episodio con
     TURNO_KEY < turnoKey) y `_entFicha` la usa como respaldo. CLAVE: `tieneEvo`
     se captura ANTES de sustituir, así el contador «sin evolución» del
     encabezado y la alerta NO cambian; viaja `heredadoDe` (turnoKey) y la
     ficha lleva franja ámbar «se muestran los datos del turno anterior
     (02-08 · Noche)» + borde ámbar (el rojo queda para la que no tiene NADA).
     El aviso es PARTE del arreglo: leer datos de hace 12 h creyéndolos de
     ahora es peor que la hoja vacía.
  3. **Diagnóstico reemplaza al COD_PACIENTE** en la tarjeta de cama (`.bdx`,
     recortado a 46 car. con el completo en el tooltip) y en la cabecera del
     panel (`#spCod`). El código SIGUE en egreso y archivados, que es donde
     cumple su función (cruce anonimizado).
  - Guardia `checks/entrega_ancha.js` (23 asserts: servicio + layout + que el
    código no desapareció del egreso).

- **v5.39 · LÍNEA DE TIEMPO COMPLETA + BANDA DE FASE (4-ago-2026, cohete
  v5.39-timeline; sin cambio de esquema).**
  1. **BUG: los procedimientos se perdían EN SILENCIO.**
     `_crearHitosDesdeProcedimientos` traducía con la lista fija PROC_TO_HITO y
     hacía `if (!map) return` — desaparecían asistencia en procedimiento
     médico, educación a usuario, evaluación intermedia, recanulación, PCR
     COVID y TODO lo que el colega agregara a mano del catálogo. Como la
     estadística cuenta filas de PROCEDIMIENTOS y la timeline contaba solo lo
     traducido, **las dos nunca cuadraban**. Ahora hay respaldo genérico
     (`_procLabelGenerico`): los conocidos conservan su nombre clínico, el
     resto entra con etiqueta legible. Regla: lo que entra a PROCEDIMIENTOS
     entra a TIMELINE — no pueden volver a discrepar ni con procedimientos
     futuros. `_SIGLAS_UNIDAD` evita destrozar RCP/COVID/NAVM al bajar de
     mayúsculas (la hoja los guarda en alta).
  2. **El riel del historial también se alimentaba de una lista propia**
     (`_tlEventosSlot`, solo eventos de vía aérea de la evolución): ahora suma
     los hitos de TIMELINE con tipo procedimiento/kine/general/nota (los
     `via_aerea` se excluyen porque ya vienen con su ícono y se duplicarían) y
     ordena por fecha.
  3. **Banda de FASE CLÍNICA** bajo el riel (`_tlBandaFase`): agrupa turnos
     consecutivos con la misma fase en tramos de ancho proporcional a su
     duración, para leer en qué fase estaba el paciente cuando ocurrió cada
     evento (p. ej. que la TQT fue en weaning). Sin fases registradas no se
     dibuja.
  - Guardia `checks/timeline_completa.js` (18 asserts, incluido un
    procedimiento inventado que nadie mapeó nunca).

- **v5.40 · VM · VNI · CNAF · DISPOSITIVOS DE APOYO (4-ago-2026, cohete
  v5.40-equipos; EXIGE `crearORepararEstructura()` — VENTILADORES con
  `CATEGORIA`).** Corrección de Diego a un supuesto mío: los 33 equipos NO son
  todos «ventiladores».
  · **VM** = soporte invasivo, parte de la sala, OCUPA la cama.
  · **VNI** (V60, **Carina**) y **CNAF** (Airvo 2) = soporte del PACIENTE
    («queda en una cama pero no vive ahí»), NO de la cama.
  · **APOYO** = «dispositivos de apoyo», nombre elegido por Diego (MR850,
    capnógrafos, Aerogen): no son soporte, acompañan.
  1. Columna `CATEGORIA` al final de VENTILADORES. Los equipos ya cargados la
     traen vacía y `_vmCategoria()` la DERIVA del modelo/nombre/obs, así el
     inventario se clasifica solo sin reescribirlo; `guardarVentilador` la
     persiste para que deje de depender de la deducción.
  2. **Arreglado el problema conocido desde la carga del inventario real**:
     `obtenerTodasLasCamas` metía TODOS los equipos de la cama en un único
     `VM_TAG` y el último pisaba a los anteriores — las camas con VM +
     V60/Airvo mostraban uno solo. Ahora solo el VM ocupa el casillero
     (`_vmEsDeCama`) y el resto viaja en `EQUIPOS_PACIENTE` con chip propio
     (`.eqtag`, punteado, uno por categoría).
  3. **REGRESIÓN CAZADA POR LA BATERÍA**: al hacer que la tarjeta cuente
     contra el reloj real (v5.37) se rompió la vista RETROSPECTIVA, que debe
     mostrar los días de la fecha que se mira. Se distingue con `c._RETRO`
     (`retro_camas.js` lo delató). El COD_PACIENTE salió de esa guardia:
     ahora asserta el diagnóstico.
  - Guardia `checks/equipos_categoria.js` (17 asserts).

- **v5.41 · DÍAS DE VNI: POR SOPORTE Y CONGELADOS (4-ago-2026, cohete
  v5.41-vni; EXIGE `crearORepararEstructura()` — EVOLUCIONES **386 columnas**
  con `DIAS_VNI`).** Reporte de Diego: «varios pacientes que precisamente no
  estuvieron con VNI» mostraban días, «y otro que sí tiene lleva menos». DOS
  defectos distintos:
  1. `_esVNIDb` decidía que había VNI mirando la **INTERFAZ** de vía aérea
     (`Full Face`/`Oronasal`) en vez del SOPORTE. Esas mascarillas también se
     usan en oxigenoterapia y CNAF ⇒ a esos pacientes se les contaban días de
     VNI, y encima desde `FECHA_INICIO_VA` (su ingreso) por el respaldo
     `FECHA_INICIO_SOPORTE||FECHA_INICIO_VA`. Ahora: `c.SOPORTE==='VNI'` y se
     cuenta solo desde el inicio del soporte.
  2. **Asimetría de fondo**: la VM tenía `DIAS_VM` calculado y CONGELADO por
     el servidor; la VNI NO tenía columna y el cliente la recalculaba
     exigiendo `c.SOPORTE==='VNI'` en ESE instante ⇒ al cambiar de soporte el
     número se caía. Columna nueva `DIAS_VNI` (al final) + cálculo en
     `guardarEvolucion` idéntico al de la VM, con el mismo congelado al salir
     de VNI. La grilla del registro lee el contador del servidor.
  - Guardia `checks/dias_vni.js` (14 asserts: mascarilla en oxigenoterapia y
    CNAF ⇒ 0, el de VNI cuenta desde el soporte y no desde el ingreso, y
    queda congelado dos turnos después de salir).
  - NO se tocó la línea equivalente de la VM (que conserva el respaldo a
    `FECHA_INICIO_VA` en el display del formulario): su valor autoritativo es
    `DIAS_VM` del servidor y no es lo reportado.

- **CELULAR · DIAGNÓSTICO MEDIDO Y FORMA ELEGIDA (10-ago-2026, mockup en
  `scratchpad/mockup_movil.html`; NO programado aún).** Diego: «hoy está difícil
  utilizar». Medido sobre la app real a 390×844, no estimado:
  · el **encabezado ocupa 270 px, el 32% de la pantalla**, antes del primer dato;
  · la tarjeta **Respiratorio abierta mide 1.325 px con 133 campos** dentro;
  · las **once secciones del acordeón se ven idénticas** (sin resumen ni estado):
    hay que abrirlas a ciegas;
  · el **nombre del paciente no aparece** en ninguna parte del panel;
  · el riel con los ✓ está **oculto bajo 1.100 px**, o sea nunca en un teléfono.
  Propuesta: encabezado en una fila (270 → 46 px), cabecera con el paciente,
  **resumen + estado por sección** (mismo criterio del riel del escritorio) y
  números en grilla de tres.
  ✅ **Diego eligió la OPCIÓN B** para la sección grande: Respiratorio se parte en
  **sub-bloques dentro del acordeón**, no en pantalla completa. Menos cambio para
  el equipo. Nada de esto toca lo que se guarda: mismas columnas, mismo guardado.

- **v5.58 · FSS-ICU Y MRC CON LA DESCRIPCIÓN A LA VISTA (14-ago-2026, cohete
  v5.58-escalas; SOLO index, sin cambio de esquema — NO exige
  `crearORepararEstructura()`).** Punto 5 del brainstorm de Diego. No es
  cosmética: **toda la confiabilidad interobservador publicada de las dos
  escalas se midió con evaluadores usando las definiciones operacionales
  estandarizadas**, así que un equipo que puntúa de memoria está usando una
  escala distinta de la que se validó — y con turnos rotando, ése es el
  escenario donde la concordancia se cae.
  - **FSS-ICU · versión chilena DE BOLSILLO** (PocketCard 28.08.18 —
    González-Seguel, Camus-Molina, Guimarães, Needham, Zanni y el grupo OACIS
    de Johns Hopkins), que mandó Diego. Cada opción se lee completa
    («4 — Asistencia mínima: realiza ≥75%») y los ítems **1 a 4 comparten
    escala**; la **marcha tiene la suya**, con distancias. Más un recuadro con
    las reglas de puntuación: se puntúa la sesión y no lo visto antes; la
    asistencia de equipos del evaluador no cuenta; lo completado con tecle o
    grúa por debilidad puntúa 0; la marcha es la mayor distancia sin descanso
    sentado y en silla de ruedas el máximo es 6; y la actividad no realizada
    **por una razón distinta a la debilidad no se puntúa** —hasta 2 se les
    asigna el promedio de las realizadas, con más de 2 el total NO se puede
    calcular—.
  - ✅ **EL ORDEN DE LOS ÍTEMS ES EL DE LA UNIDAD, NO EL DEL DOCUMENTO LARGO.**
    Al comparar salió que el documento oficial pone «sedente a bípedo» de 3 y
    «mantenerse sentado» de 4, al revés que la app. Diego: «el FSS-ICU es como
    sale en nuestra plataforma». Se deja como está — el total es la suma, así
    que el orden no mueve ningún número.
  - **MRC: la escala va como LEYENDA ÚNICA**, no repetida en los 12
    casilleros (peso del index y, sobre todo, doce copias que se
    desincronizan al primer cambio). ⚠️ Es la graduación estándar 0-5: Diego
    no encontró una traducción oficial de la unidad («es la comúnmente
    usada»), así que si el protocolo local dice otra cosa **se cambia en un
    solo lugar**.
  - 🔴 **El modo de fallo que la guardia existe para impedir**: el VALOR
    guardado sigue siendo el NÚMERO (`<option value="4">4 — …</option>`). Si
    alguien escribe la descripción sin `value`, la planilla empieza a guardar
    la frase entera y se rompen el total, la interpretación y el histórico.
    `checks/escalas_desc.js` lo asserta opción por opción.
  - ⏳ **Pendiente anotado, no programado**: la regla oficial del promedio /
    «no se puede calcular» está a la VISTA pero `sumFSS` sigue sumando a secas,
    y el `0` de la app no distingue «incapaz por debilidad» de «no evaluado».
    Programarlo exige decidir con Diego cómo se declara el «no evaluado».
  - Batería: **74 verdes**.

- **v5.57 · EL SAS QUE TIENE Y EL SAS QUE SE PERSIGUE + LA ETIQUETA DE
  CATEGORIZACIÓN FUERA DE LA VISTA (14-ago-2026, cohete v5.57-sas; index +
  `esquema.gs` + `dominio_texto.gs` + `svc_entrega.gs` — ⚠️ **EXIGE
  `crearORepararEstructura()`**, EVOLUCIONES pasa a **390 columnas**).**
  Segundo trabajo con el método PRD (`PRD_SAS_REAL.md`). Historia de Diego:
  paciente en SAS 6 con meta 4, y un solo casillero donde escribirlo.
  - 🔴 **EL PROBLEMA ERA MAYOR QUE LA ENTREGA.** El campo se narraba como
    «meta SAS» y **CUATRO decisiones automáticas lo leían como el estado del
    paciente**: el GCS automático con SAS 1, el límite de KTM al nivel 1, el
    gate de S5Q/CAM-ICU bajo SAS 3 y la matriz SOCHIMI. Escribiendo el real la
    evolución mentía sobre el objetivo; escribiendo la meta, la app le abría el
    S5Q y el CAM-ICU a un paciente agitado y lo puntuaba de bajo riesgo. **No
    había número correcto.**
  - **Reparto elegido, y por qué es el barato**: `SED_SAS` pasa a ser
    oficialmente el **ACTUAL** —que es como esas cuatro decisiones ya lo
    leían, o sea **sin tocar ninguna** y sin que ningún registro viejo cambie
    de comportamiento— y la meta viaja en `SED_SAS_META`. Lo único que cambia
    es la narración: «Sedado en escalón 2 con SAS 6 (meta 4)».
  - ⚠️ **Los registros anteriores traen un número AMBIGUO POR ORIGEN.** Diego:
    «el equipo ha sido dispar, a veces la meta a veces lo actual». No se
    recalculan y no se puede. Anotado junto a la columna en `esquema.gs` para
    que nadie lo interprete de más en un análisis futuro.
  - **La fecha de suspensión es de la sedación PROFUNDA.** Se calculaba con
    «¿el escalón es distinto de *Sin sedación*?», así que anotar precedex para
    controlar la agitación contaba como volver a sedación profunda y la fecha
    —el antes y el después para evaluar la respuesta a la suspensión de
    hipnóticos y para interpretar el GCS— **desaparecía de la entrega**. Ahora
    la casilla **`SED_VIGIL`** («😌 Sedación vigil / control de agitación»,
    opción más sencilla, elegida por Diego) la deja intacta. La etiqueta pasó a
    «💤 Sedación **profunda** suspendida el dd-mm», que dice lo que mide.
  - **`SED_FARMACOS`**: fentanyl · propofol · midazolam · ketamina · precedex,
    varios a la vez. **Cuáles, no cuánto** — las dosis viven en la ficha médica.
  - 🪤 **Corrección al propio PRD**: proponía que el SAS actual NO se replicara
    al turno siguiente. Al implementarlo resultó que **ya se replica** y que
    está en `_HER_CAMPOS` desde antes, o sea con la marca ámbar «viene del turno
    anterior» — la protección exacta que yo quería inventar. Se dejó como
    estaba; la meta se sumó a esa misma lista (Diego: «se replica, es de cambio
    diario»).
  - **⏸️ LA ETIQUETA DE CATEGORIZACIÓN, RETIRADA DE LA VISTA** (pedido suyo en
    la misma ronda: «por ahora sigue categorizando pero saca de todos los
    lugares la etiqueta de categorización respiratoria y motora»). El cálculo,
    las columnas y la serie agregada de Estadísticas **siguen intactos**; se
    apaga el chip en las TRES vistas clínicas: tarjeta de cama, panel de
    evolución y ficha de la entrega. Interruptor único
    **`_CAT_ETIQUETA_VISIBLE`** para que reponerla sea una línea. El gráfico de
    Estadísticas se conserva a propósito: es donde se mira la serie para decidir
    si vuelve.
  - Guardias nuevas: `checks/sas_real.js` (la historia turno a turno, con
    **control negativo**: con sedación profunda al día 5 la fecha SÍ se borra) y
    `checks/cat_etiqueta.js` (los tres lugares consultan el interruptor —
    quitar dos de tres es el modo de fallo de esta casa).
  - 🪤 **`guardado_viajes.js` se puso roja, y el arreglo enseña algo.** Es un
    A/B contra un commit fijo y comparaba **el texto de la evolución** byte a
    byte; como la línea de sedación sale en TODAS, los 8 escenarios difirieron.
    La narrativa se reescribe cada vez que Diego pide una frase distinta y tiene
    sus propias guardias, así que ahora se **descuenta** del byte a byte —igual
    que ya se hacía con la evolución previa de GET_EVO_TURNO— y el cambio se
    **verifica aparte** (bloque 4b: el base narraba «para meta SAS», hoy narra
    «con SAS», y el resto de la narrativa quedó palabra por palabra). Descontar
    sin comprobar habría dejado un punto ciego.
    OJO: CAMAS_ESTADO guarda una COPIA del texto (`TEXTO_EVO_DIA`/`_NOCHE`) para
    pintar la tarjeta sin releer EVOLUCIONES — por eso la roja aparecía también
    ahí y no solo en EVOLUCIONES.
  - Batería: **73 verdes**.

- **v5.56 · LA DESVINCULACIÓN DEJA AL PACIENTE DONDE QUEDÓ (14-ago-2026, cohete
  v5.56-desvinc; SOLO index, sin cambio de esquema — NO exige
  `crearORepararEstructura()`).** Punto 1 del brainstorm de Diego, y **el
  primer trabajo escrito con el método PRD** (`PRD_DESVINCULACION.md` en la
  raíz, con la historia, el inventario de consumidores y las decisiones).
  - **La causa no era un cálculo malo: era una pregunta que nadie hacía.** La
    cascada que decide `VENT_*_FINAL` (index ~6288) pregunta por intubación,
    TQT, extubación y decanulación — y **no por la desvinculación**. Por eso la
    cama seguía en «VM · CPAP/PS» con el paciente ya en alto flujo, y el turno
    siguiente lo replicaba.
  - **El dato ya se capturaba**: `DESVINC_A` es un desplegable desde la v4.2 y
    solo servía para narrar. Por eso salió **sin campos nuevos, sin columnas
    nuevas y sin tocar el servidor** — la estimación previa (un día + esquema)
    estaba equivocada y el PRD la corrigió antes de programar.
  - **Vocabulario, decidido por Diego**: el alto flujo por traqueostomía se
    llama **CTAF** (cánula traqueal de alto flujo); CNAF es la nasal y OAF el
    término general. `OAF/CTAF` pasó a `CTAF` en el catálogo de la TQT. La
    **válvula de fonación va con o sin O2 adicional** ⇒ son dos destinos y dan
    soportes distintos (Oxigenoterapia vs Ambiente). «TQT con naricera/máscara»
    **salió del desplegable**: «no tiene mucho sentido; el paso previo a la
    decanulación es el O2 adicional por válvula de fonación».
  - **Los días de VM: cero cambios de código.** Su regla —«si requiere
    reconexión se retoma esos días y empieza a sumar; los siguientes suman al
    previo y no se cuentan desde 0»— **ES** la regla de tramos de la v5.42.
    Faltaba solo que la desvinculación cerrara el tramo. ⚠️ Él contó «6 días»
    de forma inclusiva; la app usa Día 0 = día de conexión (convención BUDA,
    v5.35) y muestra 5 en ese mismo episodio. Anotado en la guardia.
  - 🔴 **HALLAZGO PREEXISTENTE DESTAPADO AL RENOMBRAR: `poblar` descartaba un
    valor guardado que ya no estuviera en el catálogo.** Al reabrir una
    evolución antigua el select se iba a la primera opción y el re-guardado
    escribía ésa — o sea **renombrar una opción le borraba el dato a los
    registros viejos, en silencio**. Era un riesgo vivo desde «Mascarilla» →
    «MR» (v5.40), no lo introdujo esta tanda. Ahora el valor guardado se
    conserva como opción, marcado «(registro anterior)».
  - 🪤 Hubo que sumar `cDesvinc` a `algunEvento` en `_podarEventosPayload`: sin
    eso, reabrir el turno para corregir la firma borraba los `VENT_*_FINAL` y
    la cama volvía a decir VM. Mismo modo de fallo que la TQT en la v4.6.
  - Guardia nueva `checks/desvinculacion.js` (5 bloques: catálogo y
    desplegable, el rescate de valores viejos, la cascada y la poda, el
    traductor corriendo en Chromium con la historia de Diego, y el ejemplo de
    los días de VM turno a turno). Batería: **71 verdes**.

- **v5.55 · UN HECHO, UN HITO — Y EL HITO NO SE DEGRADA SOLO (14-ago-2026,
  cohete v5.55-hitos; index + `svc_timeline.gs` + `svc_eventos.gs` +
  `svc_entrega.gs` + `svc_evoluciones.gs` + `dominio_texto.gs` +
  `mantenimiento.gs`, sin cambio de esquema — NO exige
  `crearORepararEstructura()`).** Nace del reporte de Diego «el ingreso en el
  timeline se duplica, una de color verde y otro color morado». No se
  duplicaba: se escribía **TRES veces**, desde tres sitios que no se conocían.
  1. **EL INGRESO TENÍA TRES AUTORES.** `ingresarPaciente`
     (`svc_camas.gs:134`) y el bloque de ingreso de `guardarEvolucion`
     (`svc_evoluciones.gs:319`) escriben cada uno su hito `tipo:'ingreso'`
     (verde, `DOT_COLORS.ingreso` = #059669), y encima el procedimiento
     `'INGRESO'` salía **morado**: el mapa `PROC_TO_HITO` tenía la clave
     `'INGRESO UCI'` y el formulario manda `'INGRESO'` (`_autoProcs`,
     index:5595), así que **nunca calzaba** y caía al respaldo genérico de la
     v5.39 como «un procedimiento más». Y como `'ingreso'` NO está en
     `_TIPOS_HITO_AUTO` —correcto: un re-guardado no debe borrar el ingreso—
     nadie limpiaba el sobrante.
     · Arreglo: la clave pasa a `'INGRESO'` y `_timelineDelGuardado`
       **comprueba antes de escribir** si el episodio ya tiene su hito de
       ingreso, sobre los datos que ya leyó (cero viajes nuevos).
     · 🔴 **El alcance de esa comprobación es lo delicado**: TIMELINE **no se
       limpia al dar el alta** (va con el cierre anual), así que mirar solo la
       CAMA encontraría el ingreso del ocupante ANTERIOR y le escondería el
       suyo al paciente nuevo — la trampa de la pronación heredada, y aquí
       peor, porque borraría un hecho. Con `PATIENT_ID` se compara el
       episodio; **sin pid** se cae a misma cama Y misma fecha, que cubre el
       caso reportado sin poder tapar jamás un ingreso verdadero.
  2. **CINCO PROCEDIMIENTOS NO TENÍAN NOMBRE CLÍNICO** y salían morados como
     genéricos: asistencia en procedimiento médico, educación a usuario/
     familia, evaluación intermedia, PCR COVID y **RECANULACIÓN** —esta
     última es vía aérea y se leía igual que un traslado a imagenología—.
     De paso, `DOT_COLORS` **no tenía color para `via_aerea` ni `kine`**: los
     dos caían al celeste de 'general', o sea la intubación se veía igual que
     una nota. Repuestos con los valores del CSS `.dot-*`.
  3. **EL EVENTO RÁPIDO PERDÍA SU DETALLE AL RE-GUARDAR EL TURNO.**
     `anexarEventoRapido` escribía «🔧 EEG 14:00 — control post crisis
     (anexo) · Klgo. …» con `tipo:'procedimiento'`, que SÍ está en
     `_TIPOS_HITO_AUTO`: el siguiente guardado lo borraba y lo regeneraba
     como «Eeg» —sin hora, sin detalle, sin la marca (anexo) y sin firma—.
     Ningún error, ningún dato clínico movido (la fila de PROCEDIMIENTOS
     queda intacta): solo el registro diciendo menos. Ahora nace con tipo
     propio `'anexo'` (fuera de la lista, igual que `'cultivo'`, que por eso
     nunca se degradó) y el guardado **descuenta su procedimiento** por el
     prefijo compartido `_hitoAnexoPrefijo` —que vive en `svc_timeline.gs`
     junto a `_TIPOS_HITO_AUTO` a propósito: lo usan el que escribe y el que
     regenera, y una sola definición es la lección ya pagada tres veces—.
  4. **LA FIRMA DE LOS EVENTOS RÁPIDOS SE CORTABA EN 15 CARACTERES**
     (`svc_eventos.gs:134`): «Klgo. Diego Melo» son 16 y en la línea de
     tiempo salía «Klgo. Diego Mel». A 60, el mismo techo de la auditoría.
  - 🪤 **`checks/eventos.js` se puso roja al mover el prefijo**: carga solo
    `svc_stats` + `svc_eventos` a propósito (svc_timeline traería su
    `_agregarHitoInterno` real y pisaría el espía del arnés). Lleva su stub,
    documentado, y quien vigila que los dos digan lo mismo es
    `hitos_unicos.js`, que usa el de verdad.

- **v5.55 · LA REINTUBACIÓN DICE HORA Y CAUSA, Y EL TIEMPO EXTUBADO SE MIDE
  CON EL RELOJ (14-ago-2026, misma tanda).** Sale del reporte de la cama 7:
  «una paciente con VNI que se intubó y en la entrega no salía la fecha de
  intubación». La primera hipótesis —el recorte de eventos— **la mató Diego
  con un dato**: «la intubación fue reciente e igualmente no aparecía». Un
  evento reciente va al final de la lista, no al principio.
  - **La causa real**: `INTUB_OCURRIO` es, textualmente en `esquema.gs:111`,
    «intubación NUEVA este turno (**paciente sin historial de VM**)», y
    `index:9075-9076` lo aplica sin excepción: con vía aérea no invasiva, si
    hubo VM alguna vez en el episodio **el bloque de intubación no aparece**
    y en su lugar sale el de reintubación. Una vez que hubo VM, todo lo que
    venga después es reintubación para siempre.
  - ✅ **DECISIÓN DE DIEGO (14-ago)**: se **queda como reintubación**, sin
    tocar la clasificación. Lo que se pidió es que quede anotada con **hora**,
    **cómo quedó** y **causa**, «considerando las horas de VM; después en un
    análisis posterior podemos discriminar si es una o la otra». Y para la
    ENTREGA, explícitamente: **evento · hora · causa**; el «cómo queda» es del
    formulario, con el resto de las transiciones de vía aérea, y **no va**.
    Razón suya: «pueden preguntar por qué falló y uno puede decir por manejo
    de secreciones o por mala mecánica».
  - **Lo que ya se guardaba y solo no se mostraba**: hora, razón, soporte
    previo, el panel «Queda con» (v4.5) y la columna `TIEMPO_EXTUBADO` de
    REINTUBACIONES, que la app **calcula sola** desde hace meses.
  - 🔴 **PERO EL TIEMPO EXTUBADO ESTABA MAL POR LOS DOS EXTREMOS.**
    `_tiempoExtubado` fechaba la reintubación con la **FECHA DEL TURNO**, y el
    turno Noche pertenece al día anterior hasta las 09:00 ⇒ una reintubación
    de las 03:00 quedaba **24 h corta**. Y encima había un
    `if (horas < 0) horas += 24`: el síntoma tapado en el resultado en vez de
    arreglado en la fecha. Ahora los dos extremos se resuelven con
    **`_tsEventoTurno`** (el mismo mecanismo del ciclo de prono, v5.33) y el
    parche desapareció. Ejemplo fijado en la guardia: extubación el 09 en
    turno Día a las 20:00 y reintubación a las 03:00 del turno Noche del 09
    —que en el reloj es la madrugada del 10— son **7 h**, no 17.
    · **NO se usa `EXT_TS`** aunque exista: lo arma el navegador con
      `new Date()`, o sea con el día en que alguien ESCRIBIÓ la evolución, que
      no tiene por qué ser el día en que se extubó. Sirve para el globito de
      las 48 h, que es un aviso en vivo; no para medir.
  - **La hora pasa a ser OBLIGATORIA al marcar reintubación**
    (`_reintubHoraFalta`, en `guardar()` y en `#gFalta`/el acordeón móvil):
    sin ella `_tiempoExtubado` devuelve '' y el análisis posterior no existe.
    Las tres ramas tienen su propio campo (`fReintubHoraN1/N2/T`) y se decide
    con las mismas condiciones de `_extReintub`, para no pedirle la hora a una
    casilla que quedó marcada en una rama que ya no aplica.
  - 🔴 **EL «QUEDA CON» SE NARRABA EN PANTALLA Y NO EN LO ARCHIVADO.** El
    cliente lo dice en sus TRES ramas (`_reintubEquipoTxt`) y `dominio_texto.gs`
    **en ninguna**: el colega leía «…se reintuba a las 03:20 con TOT N° 8.0 a
    22 cm, quedando en modo ACVC» y lo guardado cortaba en la hora. Es el
    patrón de las secreciones otra vez. Se agregó el espejo en el servidor,
    **sin tocar el fraseo** de las ramas (que difiere del cliente desde antes:
    eso es otra cosa y nadie pidió cambiar textos).
  - **La entrega deja de recortar los eventos de vía aérea.** El corte a los
    últimos 8 (`svc_entrega.gs`) no distinguía, así que en una estadía larga
    lo primero que se caía era la intubación del día 1. Ahora los eventos
    **fijos** —intubación, extubación, reintubación, TQT, decanulación,
    desvinculación y RCP— no se sacrifican nunca y ceden espacio los
    repetitivos más antiguos (PVE, prono/supino, cambios de tubo, traslados).
    No era la causa de la cama 7, pero es un defecto real por su cuenta.
  - **`corregirTiempoExtubadoSIMULACRO()` / `...CONFIRMAR()`**
    (`mantenimiento.gs`): recalculan lo ya escrito con el reloj real, leyendo
    EVOLUCIONES **y** EVOLUCIONES_ARCHIVO (los episodios cerrados también).
    Respalda antes, y **lo que no se puede calcular no se toca y se lista** —
    sin hora de reintubación o sin extubación registrada—. Idempotente.
  - Guardia nueva `checks/hitos_unicos.js` (6 bloques, **verificada fallando:
    33 asserts en rojo** contra el commit anterior). Deriva la lista de
    procedimientos del FUENTE del formulario, así que el próximo que nadie
    mapee la pone roja en vez de aparecer sin nombre. Batería: **70 verdes**.
    🪤 Al escribirla: `Utilities` no es opcional en el arnés —`_restarDias` lo
    usa y su try/catch devuelve la fecha SIN TOCAR cuando falla, así que sin
    stub el corrimiento del turno Noche desaparece en silencio y los asserts
    de horas dan el número equivocado con cara de correcto—. Y un
    `global.Utilities = {formatDate: () => '2026-08-13'}` copiado de otra
    guardia lo pisaba tres bloques más abajo.
  - 👉 **Método, para la próxima**: la explicación de la cama 7 que yo tenía
    era coherente y estaba equivocada. La tumbó **un dato de terreno de Diego
    en una línea**. Antes de dar por buena una causa, preguntar el dato que la
    puede matar.

- 🧠 **BRAINSTORM DE TERRENO — 6 HALLAZGOS DE DIEGO (11-ago-2026). ANOTADOS,
  *NO* PROGRAMADOS NI ANALIZADOS** (pedido explícito suyo: «no programes ni
  analices nada, haré un brainstorming»). Quedan aquí en sus palabras para
  retomarlos cuando él lo decida.
  1. ✅ **La desvinculación debería tener «estado previo → cómo queda», como la
     extubación.** **RESUELTO en la v5.56** — ver el bloque de arriba y
     `PRD_DESVINCULACION.md`. El turno anterior le entregó un paciente **desvinculado y
     aún sin reconexión**, porque evolucionó favorablemente. Sale la hora de
     desvinculación y todo el detalle de la VM, pero **como estado actual no
     salía la cánula de alto flujo sino CPAP/PS todavía**; recién al evolucionar
     él pudo cambiarlo a CNAF por TQT. Su lectura: la desvinculación debería
     aplicar el último estado y funcionar como el mecanismo de intubación /
     extubación / reintubación — **estado previo y cómo queda**.
  2. ✅ **Entrega de turno: una intubación que no quedó registrada (CAMA 7).**
     Una paciente que tenía VNI y se intubó: en la entrega **no salía la fecha
     de intubación**. Venía de haber sido extubada a VNI y, tras días de VNI,
     se intubó. 🔴 **No es reintubación sino intubación, por los días** que
     pasaron. **ABORDADO en la v5.55** con la decisión que tomó él: se queda
     como reintubación, pero con hora y causa en la entrega y con el tiempo
     extubado bien medido para poder discriminar después. Ver más arriba.
  3. ✅ **Meta SAS ≠ SAS real.** **RESUELTO en la v5.57** — ver el bloque de
     arriba y `PRD_SAS_REAL.md`. Conviene agregar, **además de la meta SAS, el SAS
     actual** — aplica sobre todo a los pacientes difíciles de sedar — y que
     **en la entrega salga el SAS real**.
  4. ✅ **La sedación vigil con precedex ensucia la interpretación.**
     **RESUELTO en la v5.57**: casilla de sedación vigil (no reinicia la fecha
     de suspensión) + lista de sedantes. En estricto
     rigor es sedación y persigue un SAS, pero **lo que se persigue clínicamente
     es saber cuándo se despertó o cuándo se suspendió la sedación profunda,
     porque eso marca un antes y un después** para evaluar la respuesta a la
     suspensión de hipnóticos, opiáceos y sedantes y para evaluar el GCS.
     Quizás convenga agregar **combinación de sedantes**: fentanyl · propofol ·
     midazolam · ketamina · precedex.
  5. ✅ **FSS-ICU (y MRC) con descripción a la vista.** **RESUELTO en la
     v5.58** con la versión chilena de bolsillo que mandó Diego. Hoy solo aparecen números;
     existe la versión **con descripción** de cada ítem. Quizás se pueda evaluar
     mejor con **feedback visual de qué se trata cada puntaje**: tener la info al
     lado refresca la memoria y apoya el recuerdo.
  6. **Las bases calefactoras de humidificación activa MR850 son STOCK y son
     APOYO, y hoy no están determinadas así.** Son 5 (si no se equivoca).
  7. ✅ **El INGRESO aparece DUPLICADO en la línea de tiempo**, una vez en verde
     y otra en morado. **RESUELTO en la v5.55**: eran TRES autores, no dos, y
     el morado venía de una clave mal escrita en `PROC_TO_HITO`. Ver el bloque
     de la v5.55 más arriba.
  8. **Separar «marca un hito» de «cuenta en la estadística».** Hoy los eventos
     y procedimientos manuales del turno van a la línea de tiempo *y* a la
     estadística. Diego propone que algunos puedan ser **solo hito**, para
     dejar constancia de algo que pasó sin que sume en los números. Sus
     ejemplos, tal como los dio:
     · **Ingreso a UCI** y **PCR** → se marcan **y sí van a estadística**;
     · **EEG** → **no va a ninguna parte**, pero lo puede agregar para saber
       que ocurrió;
     · **Pabellón** → **sí va**, y encima quiere poder **agregarle a mano el
       detalle**: «craniectomía descompresiva».

  9. 🔴 **AL REABRIR UNA EVOLUCIÓN YA GUARDADA SE DESMARCAN LOS BOTONES QUE NO
     SE HEREDAN (14-ago-2026, reportado por Diego desde el uso).** Sus palabras:
     «en los pacientes que estamos evolucionando en el modal de evolución, una
     vez que guardamos la evolución del día y necesitamos registrar algo más,
     los botones que son seleccionables y no heredables se desmarcan; por lo
     que al re-guardar esa evolución no conserva los botones no heredables.
     Requiero algún ajuste u otra vía para que se pueda hacer esta acción».
     · O sea: el turno se guarda bien la primera vez, pero **reabrirlo para
       agregar algo cuesta lo que ya estaba marcado** en esos botones. El
       colega no pierde el turno entero: pierde justo las marcas que no se
       replican solas.
     · ⚠️ **NO ES NUEVO Y YA ESTÁ DOCUMENTADO EN ESTA BITÁCORA**: es el mismo
       comportamiento que se le reportó a Manuel el 9-ago-2026 con el detalle
       (`fillForm` desmarca SOF/SNF/SET/A.Tos/inhalo al reabrir, y el mismo
       patrón afecta al bloque KTM, que sí pesa en el REM). Él respondió «deja
       como está el punto de las succiones» y quedó anotado como conocido y
       aceptado. **Que ahora lo reporte Diego desde el terreno reabre esa
       decisión**: son dos personas distintas tropezando con lo mismo, y la
       segunda es el dueño del proyecto.
     · Queda en el brainstorm, **sin programar ni analizar** (pedido explícito
       suyo). Cuando lo retome, es candidato claro a PRD: hay que decidir qué
       botones deben conservarse al reabrir y cuáles no, y eso es una regla
       clínica —no todos son iguales: una succión ocurrida es un hecho, y una
       casilla de estado puede no serlo—.

- **v5.54 · EL VENTILADOR EN LA HOJA + EL TABLERO USABLE EN EL CELULAR
  (11-ago-2026, cohete v5.54-ventilador; solo index, sin cambio de esquema —
  NO exige `crearORepararEstructura()`).** Tres pedidos de Diego en una ronda.
  1. **El ventilador va en la esquina superior derecha de la hoja de registro**,
     sobre el encabezado: el que llega a la ronda ve de una qué equipo tiene ese
     paciente sin abrir la app. Manda el VM de la CAMA (`VM_TAG`) y debajo, en
     letra chica, los equipos del PACIENTE (VNI, CNAF, apoyo), porque esos
     acompañan a la persona y no a la sala. El estado de falla sale en rojo.
     🔴 **Sin ningún equipo NO se dibuja la caja**: un recuadro vacío en el
     papel se lee como «falta anotarlo».
  2. **🔴 EN EL CELULAR LA GRILLA DE CAMAS TAPABA TODO EL RESTO DEL TABLERO**
     («en móvil no se ve otros servicios»). Con 18 camas a dos por fila, el
     pasillo, la bodega, los equipos en mantención y los préstamos quedaban a
     más de una pantalla de scroll. **Medido: «Otro servicio» estaba a 1.428 px
     y ahora está a 924 — 504 px menos.** Bajo 760 px se muestran solo las
     camas CON equipo, y un botón despliega las 18 para cuando hay que soltar
     algo en una vacía. El estado es de la vista: cada repintado vuelve a lo
     compacto.
  3. **Los dispositivos de apoyo (stock sin numerar) dejan de vivir
     desplegados** bajo el tablero y se pliegan dentro de «📋 Tarjetas y
     gestión», que ahora los nombra en su resumen. 🪤 Al moverlo quedaban DOS
     `#stkBody` (el del marcado estático y el nuevo): se eliminó el viejo y
     `stkRender` sale sin pintar si el contenedor todavía no existe, porque
     ahora lo crea `vmRender`.
  - 🪤 **`offsetParent` MIENTE dentro de un `<details>` cerrado** — Chrome usa
    `content-visibility`, no `display:none`. Es la misma trampa de la v5.31 y
    volvió a aparecer al verificar que el stock quedara plegado: hay que
    preguntar por `closest('details:not([open])')` o los asserts pasan solos.
  - Guardias: bloque 5d de `checks/hoja_registro_dia.js` (el ventilador, la
    falla en rojo, y que sin equipo no haya caja) y bloque móvil nuevo en
    `checks/tablero_equipos.js` (las camas vacías escondidas, el botón que las
    despliega, los 400+ px de ahorro y el stock plegado). Batería: **69 verdes**.

- 🔴 **v5.53 · LAS SECRECIONES SE DESCRIBÍAN DISTINTO EN CADA VISTA (11-ago-2026,
  cohete v5.53-secreciones; index + `svc_entrega.gs`, sin cambio de esquema —
  NO exige `crearORepararEstructura()`).** Reportado por Diego: «secreciones no
  sale las características mucosas etc». La misma regla vivía en TRES
  consumidores y **cada uno perdía un campo DISTINTO**:
  | | reología | características | cantidad |
  |---|:---:|:---:|:---:|
  | texto de la evolución | ✅ | ✅ | ✅ |
  | **entrega de turno** | ✅ | ❌ | ✅ |
  | **Hoja UCI (historial)** | ❌ | ✅ | ✅ |
  - **Por qué era invisible**: como cada vista perdía un campo distinto, ninguna
    salía vacía. La entrega decía «Secreciones fluidas +» sin decir NUNCA si
    eran mucosas o purulentas —que es justo lo que orienta a infección— y la
    Hoja UCI decía las características pero no si eran adherentes.
  - Las tres pasan a **reología · características · cantidad**, el mismo orden
    de la narrativa («secreciones fluidas mucosas en escasa cantidad»).
  - **Es el patrón que este proyecto ya pagó dos veces**: la fecha de los
    filtros vivía en cuatro lugares y uno se quedó atrás (10-ago), y «día con
    VM» tenía dos definiciones conviviendo. 👉 **Antes de tocar una regla
    clínica, buscarla en TODAS partes** — acá el `grep` de las tres columnas
    bastó para destapar los dos sitios.
  - Guardia nueva `checks/secreciones.js`: **no comprueba un texto, comprueba
    que los tres consumidores nombren las tres columnas leyendo el fuente**, en
    el mismo orden, y que el catálogo de 9 características y 3 reologías siga
    completo. Verificada fallando: al revertir la entrega se pone roja en 2.
    Batería: **69 verdes**.

- **v5.52 · LA HOJA CUENTA LAS REINTUBACIONES DEL EPISODIO (11-ago-2026, cohete
  v5.52-reintub; index + `svc_evoluciones.gs` + `api.gs`, sin cambio de esquema
  — NO exige `crearORepararEstructura()`).** La v5.51 dejaba esa casilla vacía
  porque la app guardaba SI hubo reintubación, no cuántas. Diego pidió el
  número y preguntó cómo contarlo cuando hay más de una. **La respuesta es que
  son DOS conteos distintos y no hay que mezclarlos:**
  · **La casilla del papel** es del **EPISODIO**: cuántas veces se reintubó a
    ese paciente en esta estadía. `contarReintubaciones(pids)` filtra la hoja
    REINTUBACIONES por `PATIENT_ID` — ya había **una fila por evento**, así que
    no hizo falta ni una columna nueva.
  · **El indicador de fracaso de extubación** tiene como unidad la
    **EXTUBACIÓN**, no el paciente: cada extubación programada es un intento y
    cada reintubación ≤48 h es el fracaso de ESE intento
    (`svc_indicadores.gs:124`). Un paciente extubado tres veces con dos
    reintubaciones son **3 intentos y 2 fracasos**, y su tasa es 67%, no 200%.
    🔴 Ese código NO se tocó y no debe tocarse para «hacerlo calzar» con la
    casilla: son preguntas distintas. Es el mismo error que ya se pagó con
    «día con VM» y con `sin_condiciones` —dos definiciones del mismo número
    conviviendo— y por eso quedó escrito en los dos lados.
  - **No se cuenta en el censo, a propósito.** `obtenerTodasLasCamas` corre en
    cada arranque y cada refresco, y este dato solo se usa al imprimir: va por
    su propia acción `GET_REINTUB_N`, que se paga al apretar el botón. Si esa
    llamada falla, **la impresión NO se cancela**: la hoja sale con la casilla
    en blanco, igual que antes.
  - **Cero no se imprime.** La casilla vacía significa «no ha habido»; un 0
    impreso se lee como «alguien ya lo verificó», y eso es afirmar algo que la
    hoja no sabe.
  - ⚠️ **LÍMITE CONOCIDO, dejado así con razón**: la fila de REINTUBACIONES se
    identifica por TURNO (`ID_EVOLUCION + '_REINTUB'`), así que **dos
    reintubaciones en el MISMO turno cuentan como una**. Exige extubar y
    reintubar dos veces en doce horas. Cambiarlo obliga a otro identificador y
    con eso se pierde la idempotencia que hace que re-guardar una evolución no
    duplique el evento — que es un riesgo mucho más frecuente. Consultado a
    Diego.
  - **VERIFICADO CONTRA EL CÓDIGO REAL, no razonado**: un paciente reintubado
    DOS veces en el mismo episodio (extuba 03 → reintuba 04 a las 22 h; extuba
    08 → reintuba 09 a las 35 h; extuba 14 y se va bien) da **casilla 2** ·
    **3 extubaciones** · **2 fracasos** (1 precoz, 1 tardío) · **66,7%**.
  - Guardias: bloques 5, 5b y 5c de `checks/hoja_registro_dia.js` (el conteo
    llega, el 0 no se imprime, y el servidor caído no cancela la impresión), y
    el bloque `dosEnElMismoPaciente` de `checks/indicadores.js`, que fija los
    cuatro números de arriba para que nadie «haga calzar» los dos conteos.

- **v5.51 · LA HOJA DE REGISTRO SALE CON EL PACIENTE YA ESCRITO (11-ago-2026,
  cohete v5.51-hojaregistro; solo index, sin cambio de esquema — NO exige
  `crearORepararEstructura()`).** Pedido de Diego: «fusiona el encabezado
  individual por paciente con la hoja de registro y así evitamos tener que
  hacerla». Mata el ritual de fotocopiar hojas en blanco y escribirles la
  identificación a mano. Botón **🖨️ Hojas del día** en el Registro Diario,
  junto a «Lista del día» y «Filtros».
  1. **La franja ya era la misma.** Hoja de registro y lista del día comparten
     cama·edad·nombre·RUT·días·fecha desde la v5.27; lo único que le faltaba a
     la hoja era la **línea de diagnóstico con las escalas medidas** (las que
     nadie midió no aparecen, igual que en la lista de Manuel).
  2. **Se prellena lo que la app ya sabe**: volumen tidal ajustado a talla (las
     CUATRO multiplicaciones que se hacían a mano cada día; peso ideal por la
     misma fórmula de Devine del resto de la app), calibre del tubo, cm de
     fijación, días de VA y de VM, y las fechas de los tres filtros.
     🔴 **La casilla de reintubaciones se deja VACÍA a propósito**: la app
     guarda SI hubo, no CUÁNTAS, e inventar un número sería peor que el hueco.
  3. **Sombreado en TOT o TQT** según la vía aérea del paciente (pedido de
     Diego): se ve por dónde va sin leer el número.
  4. **Solo la carilla 1** en la tanda del día (decisión de Diego): la
     neuromuscular es DIURNA y no se llena todos los días para todos. La hoja
     COMPLETA sigue saliendo del historial — `rkHojaHTML(c, fecha, soloCarilla1)`.
     17 pacientes = 17 carillas.
  - 🔴 **LA GEOMETRÍA SE MIDIÓ EN EL PDF OFICIAL A 200 dpi, no se estimó**, y
    destapó cuatro infidelidades que venían de la conversión del docx de la
    v5.27 y que nadie había notado en un año:
    · **la banda de turnos NO lleva recuadro gris** — en el papel es texto en
      negrita suelto sobre la tabla;
    · **la letra estaba en 7,2 pt** cuando el original ronda los **8,4**;
    · **faltaban el encabezado y el pie institucionales** (Hospital San Pablo,
      Unidad de Paciente Crítico Adulto, «Departamento de Calidad y Seguridad
      del Paciente» y los logos). Repuestos SIN peso nuevo: esos logos ya
      viajaban en el index para la Hoja APK;
    · **el laboratorio tenía DOS títulos** —«LABORATORIO» y «PROCEDIMIENTOS Y
      OBSERVACIONES»— y una zona ancha de escritura con línea por fila; la
      conversión los había fundido en una grilla pareja de 5 columnas. Repuesto
      y, por pedido de Diego, con **6 casillas de gases** (el papel traía 4) y
      el bloque de observaciones de 354 px.
  - 🪤 **EL ALTO DE FILA ES 14 px Y NO SE SUBE.** Cuando Diego pidió más espacio
    para soporte ventilatorio y auscultación lo subí a 20, y eso **estiró el
    bloque de vía aérea** —que comparte esas filas— hasta volverlo cuadrado
    (1,5:1) cuando en el papel es **2,5:1**. Él lo cazó a ojo. El espacio que
    hacía falta era de **ancho**: la etiqueta pasó de 56 a 127 px. Regla para la
    próxima: en esta hoja el aire se gana ensanchando la etiqueta, jamás
    subiendo la fila.
  - **Cuadratura**: las cuatro tablas comparten la etiqueta (16,6%) y el 83,4%
    restante va en 9 columnas, que se dividen en **tres grupos de 3** — por eso
    TURNO DÍA, TURNO NOCHE y VÍA AÉREA miden exactamente lo mismo y sus bordes
    caen sobre bordes de columna de los bloques de abajo. La banda dejó de ser
    un div flex de tres tercios (que solo coincidía por casualidad) y es una
    **fila de la misma tabla**, así que se alinea por construcción.
    Horario de atención quedó en **4 y 4** por decisión de Diego (el papel trae
    4 en el día y 5 en la noche).
  - Queda en **2,2:1** contra el 2,5:1 del papel: igualarlo exige darle más
    ancho a vía aérea y ahí se pierde la cuadratura. Diego eligió la cuadratura.
  - Guardia `checks/hoja_registro_dia.js` (11 bloques, incluidas la geometría
    medida y que la hoja **cabe en una carilla** con nombre y diagnóstico
    largos). 🪤 Al escribirla: `#rkPrint` vive oculto y solo se revela en
    `@media print` — hay que destaparlo antes de medir o todo da 0 y los
    asserts pasan solos. Batería: **68 verdes**.

- **v5.50 · EL PANEL EN EL CELULAR (10-ago-2026, cohete v5.50-celular; solo
  index, sin cambio de esquema — NO exige `crearORepararEstructura()`).** La
  opción B, programada. Todo vive bajo 740 px; en el escritorio no cambia nada
  (allá manda el riel lateral, que dice lo mismo con más espacio).
  1. **Cabecera del paciente** (`#mPac`, sticky): cama, nombre y el estado
     clínico del turno (VA · soporte · modo) + días + fecha/turno. Antes el
     panel decía «CAMA 4» y **el nombre no aparecía en ninguna parte**.
  2. **El acordeón dice qué hay adentro.** Cada `.fcard` lleva estado
     (`✓ con datos · ! falta algo obligatorio · — sin registrar`) y un resumen
     de lo registrado. Los obligatorios son **los mismos del riel**, pero se
     ubican por `contains(elemento)` en vez de por el título de la tarjeta —
     un título se cambia y nadie se acuerda del riel.
     - 🔴 **El resumen se DERIVA del formulario, no se escribe a mano.** Un
       texto por sección se desactualiza en silencio en cuanto alguien agrega
       un campo; esto siempre muestra lo que hay.
     - 🪤 **Error cometido y corregido al escribirlo**: la primera versión
       usaba `offsetParent` para saber si un campo cuenta, y con la tarjeta
       PLEGADA todos los campos son invisibles ⇒ el encabezado decía «sin
       registrar» encima de datos que sí estaban. `_mOculto()` distingue los
       tres mecanismos de plegado (`.fcard-body`, `.msub-b`, `.pre-uci`) de un
       gate de verdad (`.hidden` o `display:none` puestos a mano).
  3. **Respiratorio en tres sub-bloques** (💨 Ventilación · ✂️ Eventos de vía
     aérea · 🫁 Manejo respiratorio), cada uno con su estado y su resumen.
     Ventilación arranca abierta; los otros dos plegados.
     - 🔴 **Se agrupa POR RANGOS CONTIGUOS y no se mueve ni un bloque de
       sitio.** El orden de la sábana es una decisión clínica tomada —la TQT
       antes del módulo ventilatorio (v5.1), el prono al inicio de la terapia
       (v5.44)— así que reordenar «para que quede más ordenado» sería deshacer
       eso sin que nadie lo pidiera. Los cortes se declaran por ID (`M_SUBS`),
       no por posición: un bloque nuevo cae solo en el grupo que le toca.
     - El envoltorio **no pisa los gates**: ellos esconden el bloque de adentro
       (`dVentBloque`), el plegado esconde el de afuera.
  4. Medido: el encabezado de la tarjeta Respiratorio pasó de **113 a 76 px**
     (el título largo se llevaba una línea entera y dejaba el ✓ y la flecha
     solos en la suya; `flex:1 1 0` en vez de `auto` lo arregla — con
     `flex-wrap` un ítem que no cabe se va a la línea siguiente en vez de
     encogerse).
  - Guardia `checks/movil_panel.js` (8 bloques, celular + escritorio).
    Batería: **67 verdes**.
  - ⏸️ **NO se tocó el encabezado de la app** (las tres filas que ocupan 270 px)
    aunque el mockup lo proponía: esa maqueta es la **opción C que Diego eligió
    en v5.13** entre tres, y `movil.js` la asserta entera. Cambiarla es
    deshacer una decisión suya — hay que preguntarle primero.
  - ⏸️ Pendiente de la misma ronda: los campos numéricos en grilla de tres
    (~el doble por pantalla). Exige tocar el marcado que comparte `renderParams`
    con el escritorio; se dejó para después de que el equipo pruebe esto.

- **v5.49 · REDISEÑO SUAVE DE LA SÁBANA: LA FICHA SE PLIEGA Y LOS CAMPOS DICEN
  CÓMO ESTABAN (10-ago-2026, cohete v5.49-ficha; sin cambio de esquema — NO
  exige `crearORepararEstructura()`).** Los dos primeros puntos de los tres que
  pidió Diego para traer del prototipo lo que sirve sin tocar lo que funciona
  («sacar las mejores funcionalidades del rediseño a lo que ya tenemos»). El
  tercero —guardado por bloques— quedó **explícitamente fuera por decisión suya**
  tras el análisis (ver más abajo).
  1. **«Antes: X → Y» bajo los campos de ESTADO.** El ámbar de `.heredado` cubre
     las MEDICIONES y deja fuera a propósito vía aérea, soporte, modo y tubo
     («son hechos que persisten entre turnos, no mediciones»). El ejemplo que dio
     Diego —modo CPAP/PS → ACVC— es justo uno de los excluidos: **esto no duplica
     el ámbar, cubre el hueco que deja**. Mientras el valor se mantiene la línea
     dice «Antes: CPAP/PS»; al cambiar pasa a «CPAP/PS → ACVC» resaltado.
     `_ANTES_CAMPOS` son SEIS (`fVA`, `fSop`, `fModo`, `fTOTn`, `fTOTcm`,
     `fTQTn`) y la guardia fija que **ninguno esté además en `_HER_CAMPOS`**:
     un campo con las dos marcas confunde en vez de avisar.
     - **Sin evolución previa no se dibuja NADA** (primer turno del episodio,
       ingreso): inventar un «antes» sería peor que callar.
     - Es la red que habría delatado el incidente de la cama 16 (un GCS de una
       paciente cooperadora arrastrado a otra que llegó intubada y sedada).
     - ⚠️ **Cambio de servidor**: `obtenerEvoTurno` devuelve la previa
       **SIEMPRE**, no solo cuando el turno no existe — al re-editar es cuando
       más se mira qué cambió. **No cuesta una lectura más**: recorre el mismo
       `evos` que la Ola 1 ya deja en memoria (medido: reabrir sigue en 3
       viajes). `guardado_viajes.js` cazó la diferencia en el A/B y ahora la
       **verifica aparte** en vez de disimularla (control: el base mandaba
       `previa: null`).
     - Trampa que NO mordió pero está fijada: `poblar()` cambia las OPCIONES de
       los selects al cascadear, no el elemento, así que el span hermano
       sobrevive. Si alguien reemplaza el contenedor, la guardia se pone roja.
  2. **La ficha del episodio se pliega** («solo la primera vez se ingresa la
     info más a detalle y luego queda solo lo clínico»). Las evaluaciones
     pre-UCI de 📊 General —hora de ingreso, Barthel, Charlson, APACHE II,
     ECF— viven ahora en `#fPreUci` y se resumen en una línea con el nombre y
     los puntajes. **Día Estadía y AET quedan fuera**: el primero se mira todos
     los turnos y el segundo se decide DURANTE la estadía.
     - 🔴 **Lo peligroso, y por eso hay dos asserts con estrella**: plegar es
       `display:none`, **no** sacar del DOM. Los campos siguen en el formulario
       y su valor viaja igual al guardar. Si alguien los quitara, guardar un
       turno **borraría los datos del paciente**. `display:contents` cuando está
       abierto deja la maqueta idéntica a antes de envolverlos.
     - En un INGRESO nunca se pliega, y sin datos tampoco (un resumen vacío
       ocupa lo mismo que los campos y no dice nada).
  3. **✏️ en la tarjeta de cama** (opción A de las dos que se ofrecieron; el pie
     ya tenía cuatro botones). Abre el panel con la ficha desplegada —
     `abrirPanel(id, esIng, verFicha)`. **Tapa un agujero que nadie había
     reportado**: `abrirPanel` hace `esIng ? show('fcId') : hide('fcId')`, así
     que pasado el ingreso **no existía ninguna vía para corregir un nombre mal
     escrito, un RUT o el diagnóstico** hasta el egreso. El mismo control
     destapa 👤 Identificación.
     - 🪤 `.pname` tenía `overflow:hidden` + elipsis: el botón quedaba dentro y
       un nombre largo se lo comía. Ahora el nombre va en su propio `<span>` que
       trunca y el ✏️ es hermano suyo con `flex-shrink:0` — **lo cazó la propia
       guardia**, que primero salió roja por el `flex-shrink` por defecto.
  - Guardia `checks/ficha_y_antes.js` (10 bloques, servidor + cliente).
    Batería: **66 verdes**.
  - 🚫 **GUARDADO POR BLOQUES: ANALIZADO Y NO PROGRAMADO (decisión de Diego,
    10-ago-2026).** Se midió antes de opinar y el veredicto es que **no es
    imposible pero hoy no paga**:
    · La mitad del mecanismo YA existe: `guardarEvolucion` rellena desde la fila
      previa todo lo que el payload no trae (`if (!(k in datos))`), o sea que
      escribir un payload parcial sin borrar el resto ya funciona.
    · Lo caro es otra cosa: **el sistema no tiene el concepto de «turno a
      medias»**. El REM cuenta cada fila de EVOLUCIONES como día-cama
      (`DIAS_CAMA: evoMes.length`, svc_rem) y los indicadores como paciente-día;
      además la grilla, la entrega y la alerta de «faltan evoluciones» leen
      «existe» como «hecha». Un bloque guardado y nunca terminado ya suma.
    · Habría que mapear las 387 columnas a diez bloques, y ese mapa **falla en
      silencio**: la columna nueva que nadie mapee no se guarda nunca desde los
      botones de bloque, sin error.
    · **Sería más lento**: guardar cuesta ~3,4 s medidos (Ola 4); ocho bloques
      por separado son ~27 s contra 3,4. Escribir menos columnas no ahorra nada
      — eso ya lo demostró la Ola 3.
    · Las obligatorias **cruzan bloques**: la firma vive en Planes y la vía aérea
      en Respiratorio, así que guardar «solo la ventilación» exigiría relajarlas
      y empezarían a existir evoluciones sin firma.
    · Y lo que decide: **el navegador siempre tiene el formulario completo
      cargado** (no es como el prototipo, donde cada bloque es otra pantalla),
      así que mandar un pedazo no protege nada que el guardado completo no
      proteja ya. Lo único que agrega el parcial es poder guardar ANTES de tener
      el turno completo — que es a la vez el beneficio y el riesgo.
    · Donde sí tendría futuro es **en el celular**, y eso es rediseño de la
      captura, no un botón. Reabrir solo con datos nuevos de uso.

- **v5.46 · AFINADO DE TERRENO: 12 PUNTOS DE DIEGO EN UNA RONDA (9-ago-2026,
  cohete v5.46-afinado; sin cambio de esquema — NO exige
  `crearORepararEstructura()`).** Todos decididos por Diego tras uso real:
  1. **Entrega limpia**: cooperación FUERA de la ficha (SAS/GCS la dicen
     mejor); litros SOLO con naricera/mascarilla simple; flujo SOLO con CNAF;
     Venturi (MMV) solo FiO₂ (`_entParams` mira soporte y modo). GSA y cuff
     siguen fuera por decisión, no por olvido.
  2. **Bodega en CUATRO divisiones** VMI·VNI·CNAF·APOYO proporcionales al
     número de equipos; las tarjetas de gestión repiten esa distribución;
     «Equipos médicos» y «Otro servicio» comparten fila (`.vmz-fila2`).
  3. **Stock arrastrable**: los chips de Aerogen/capnógrafos viven en la
     división APOYO con su ×disponible y se ARRASTRAN — soltar en una cama
     descuenta 1 (`ASIGNAR_STOCK`), devolver a bodega repone, cama→cama
     encadena las dos. Payload de drag `STK|id|camaOrigen`. Se aplica al
     soltar SIN modal (es conteo reversible; los equipos con nombre siguen
     confirmando). La guardia stock.js pasó de «NO se arrastra» a la regla
     nueva.
  4. **Prono/supino SOLO con VM** (`_gatePronoStrip`): el prono vigil es
     excepcional y sin evidencia hoy; queda el texto libre para ese caso.
     Ocultar NO borra lo marcado.
  5. **Interacción P-VM parte VACÍA** («--»): nada se narra ni se inhabilita
     (Ppl/AutoPEEP) sin elección; elegir Asincrónico sigue bloqueando. Mata el
     «amanecen asincrónicos» de la réplica.
  6. **KTM de noche NO APLICA**: el gate nocturno ponía «no realizada» y cada
     evolución nocturna narraba «KTM no realizada.» — ahora estado NEUTRO
     (`setKTMstate('')`), payload `KTM_NO_REALIZADA=''` con SHIFT Noche, ni
     frase ni estadística (la manual nunca tuvo casilla nocturna).
  7. **«Sin secreciones» evaluado SE NARRA** (botón «−», mismo criterio de la
     UMA (−)); el no-registro sigue mudo; el placeholder de características ya
     no dice «Sin secreciones» (confundía placeholder con hallazgo).
  8. **Días de VM congelados en el formulario**: `_diasVMSellado/_diasVNISellado`
     (de la evolución previa/reeditada) respaldan el campo cuando el soporte no
     está vigente — la extubada mostraba vacío porque el contador vivo daba 0 y
     pisaba el sellado de tramos (v5.42). La grilla ya estaba bien.
  9. **CPAP (VNI) narra su presión única** «CPAP 8 cmH₂O» en ambos motores —
     la línea IPAP/EPAP daba «IPAP ?/?» porque la presión vive en la columna
     del PEEP.
  10. **Auscultación sin oxímoron**: se decide con el VALOR del select y sin
     mayúsculas (cliente miraba chips de otro widget; servidor comparaba
     'sin…' vs 'Sin…') — ya no sale «con Sin ruidos agregados».
  11. **Aviso de desfase → opción B**: mensaje de UNA línea («N partes
     quedaron contando otra cosa»), «Guardar mi texto tal como está» sigue
     primario, y el detalle bloque a bloque queda PLEGADO en «🔍 Ver
     diferencias» con scroll propio. La columna TEXTO_BLOQUES no se tocó.
  12. Guardias: nueva `checks/afinado.js` (30 asserts servidor+cliente) +
     `tablero_equipos.js` a 4 divisiones + `stock.js` a la regla nueva.
     Batería: **62 guardias verdes**.
- **v5.45 · LA ENTREGA CON LOS DATOS QUE FALTABAN (8-ago-2026, cohete
  v5.45-datos; sin cambio de esquema — NO exige `crearORepararEstructura()`).**
  Reporte de Diego: «hay datos importantes que no aparecen en la entrega,
  como el GCS o la mecánica ventilatoria». Se levantó el inventario completo
  (registrado vs mostrado), mockup con 2 opciones y Diego eligió la **A
  (integrada)**: todo entra a los casilleros existentes sin mover la grilla.
  1. **Neuro·HDN**: GCS con desglose `GCS 8T (O2·V1T·M5)`; PIC/PPC solo si
     existen; **«💤 Sedación suspendida el dd-mm»** y «BNM suspendido el
     dd-mm» — fecha de la ÚLTIMA transición sedado→sin (recorre el episodio;
     si lo re-sedan desaparece sola: valor no vacío = HOY sigue suspendida).
  2. **Parámetros**: segunda línea con la mecánica medida `Pmax · Ppl · DP ·
     Cest · PaFi` (`_entMec`; AutoPEEP/Ti/I:E quedan en el historial).
     OJO: la Cest es la columna **CALC_CESR** (no CALC_CEST).
  3. **Vía aérea**: `TOT N° 8.0 · 22 cm` / `TQT N° X` (respaldo en cama).
  4. **Barra**: chip morado `⚕ fase` (FASE_JSON del turno, respaldo cama).
  5. **HITO MOTOR MÁS ALTO** (`_hitoMotorEpisodio`, ejemplo textual de Diego:
     01-08 en cama analítico · 02 SBC · 03 en cama ⇒ «SBC (02-08)»): manda el
     **IMS** si se registró; sin IMS se traduce el **nivel KTM** (1-2 en cama ·
     3 SBC · 4 bípedo · 5 marcha; IMS: 0-2 · 3 · 4-5 · 6-10). Fecha = **última
     vez que se alcanzó** (decisión de Diego: dice qué tan vigente es la
     capacidad). Va primero en Rehabilitación, al lado del KTM de HOY ⇒ el
     retroceso se ve al tiro. Matiz avisado: el nivel KTM dice qué se TRABAJÓ,
     no siempre qué se logró — con IMS anotado se corrige solo (empujón
     natural para llenar el IMS).
  - Sirve HACIA ATRÁS (columnas que ya existían). Guardia
    `checks/entrega_datos.js` (24 asserts, servicio + render, con el ejemplo
    fecha a fecha). Batería: **56 guardias verdes**. Pendiente conversado y
    NO programado: GSA y cuff quedan fuera de la entrega (criterio: son de
    historial); candidatos a sacar (cooperación, litros/flujo con VM) sin
    decidir.
- **v5.44 · BLOQUES A/B/C DE DIEGO: FECHAS DE DISPOSITIVOS, MOTOR DE TEXTO Y
  PRONO JUNTO A LA TQT (7-ago-2026, cohete v5.44-terreno; sin cambio de
  esquema — NO exige `crearORepararEstructura()`).** Ronda pedida por Diego con
  los reportes de un colega (Álvaro) y el desfase de dispositivos visto en
  terreno. Servidor publicado primero (aprobado por Diego), front después.
  1. **Bloque A · dispositivos por FECHA DE ETIQUETA**: etiqueta = día 0; el
     cambio se hace en el turno **NOCHE** del día etiqueta+frec (HME 2 días,
     HEPA y Trach Care 3 — la TC va como el HEPA, confirmado con el ejemplo).
     El chip del formulario y la entrega muestran la **fecha exacta** de
     cambio (dd-mm), no días; `vencido` recién con dias>frec — la regla vieja
     («instalación = día 1» + fecha efectiva) avisaba un día ANTES: ese era el
     desfase. `_sumarDiasISO` suma a mediodía UTC (mata el corrimiento de
     huso). `cambiosEstaNoche()` + API `GET_CAMBIOS_NOCHE` + botón/modal 🌙 en
     el Registro Diario. La medición usa la fecha del TURNO (no la efectiva);
     el dispositivo nuevo instalado de noche se etiqueta D+1 (mecanismo de
     fecha efectiva que ya existía). VALIDADO fecha a fecha con el ejemplo de
     Diego (ingreso 04/08 → noches del 06 y 07) en `eventos.js` sección 6b.
  2. **Bloque B · motor de texto (cliente y servidor a la par)**: meta PAM
     inmediatamente tras la HDN («HDN estable c/DVA en dosis bajas para meta
     PAM 65 mmHg» — JAMÁS llegaba al texto); escalón SIEMPRE con su SAS
     (la rama BNM se lo comía); fases «En proceso de weaning/rehabilitación/
     reanimación» y «A la espera de second look» (`_faseIntro` espejado);
     TOT «N° 8.0 a 22 cm de arcada dental» (fijación ESTANDARIZADA: el select
     pasó a hidden fijo, la norma va en la etiqueta del campo); la no-PVE se
     narra con su razón («Decisión médica» incluida — eso era la «decisión
     médica» del reporte, aclarado por Diego); resultado de cultivo viaja a
     la entrega; **firma y «Posicionamiento:» FUERA del generador** (la firma
     del registro sigue en su columna). **Obligatorias nuevas en guardar() +
     #gFalta**: con TOT hay que declarar PVE sí/no; KTM no realizada exige
     razón; contraindicada exige protocolo o descripción.
  3. **Bloque C · prono/supino junto a la TQT**: franja 🔃 propia al inicio de
     Terapia ventilatoria (mismos IDs de v5.32 ⇒ fillForm/payload/globitos
     intactos: solo se movió el marcado); el colapsable 📐 queda con sedente/
     DCL/texto libre y ya no se narra. Un ciclo prono→supino = **UN evento**
     en estadística (guardarEvolucion filtra SUPINACIÓN de PROCEDIMIENTOS;
     el timeline conserva ambos hitos); el texto narra «Se prona a las X hrs»
     / «Paciente continúa en prono» / «Se supina …, tras Y h en prono».
  - Guardia nueva `checks/reporte_colega.js` (28 asserts: los formatos, la
    franja, las obligatorias y el modal 🌙). Actualizadas a la regla nueva:
    `disp_fecha`, `texto_bloques`, `panel_ux`, `via_aerea_previo`, `eventos`.
    Batería completa: **55 guardias verdes**.
- **v5.43 · CUATRO CIERRES DE USO REAL: INGRESO NOCTURNO, PVE, EQUIPOS AL
  TRASLADAR Y AVISO DE GUARDADO (4-ago-2026, cohete v5.43-cierres; sin cambio
  de esquema).** Cuatro reportes de Diego de la misma ronda de uso real,
  todos con la misma raíz: la app usaba días de CALENDARIO donde hacía falta
  HORA real, y algunas validaciones automáticas terminaban BLOQUEANDO el
  criterio clínico en vez de solo informarlo.
  1. **Fecha de ingreso real en turno Noche** (reabre lo cerrado "sin cambio"
     en v5.42): `FECHA_INGRESO`/`TS_INGRESO` en `guardarEvolucion` (bloque de
     ingreso) ahora resuelven fecha+turno+hora con `_tsEventoTurno` (el mismo
     mecanismo del ciclo de prono, v5.33) en vez de fijar siempre la fecha del
     turno. Un ingreso de turno Noche con hora escrita <12:00 fecha al día
     SIGUIENTE, como BUDA; con hora de la tarde/noche se queda en el día del
     turno. No agrega ningún campo: usa la «Hora ingreso» que ya existía.
     Guardia nueva `checks/ingreso_noche.js` (12 asserts).
  2. **El gate de PVE informa, no bloquea**: el botón "Sí" de PVE se ocultaba/
     deshabilitaba con `DIAS_VM<1` (días de calendario) — bloqueó a una colega
     que por horas REALES sí cumplía protocolo. Ahora el botón queda SIEMPRE
     disponible; junto al bloque se informan las horas reales de VM
     (`TS_INICIO_SOPORTE` + `_horasEntreTS`, mismo mecanismo del prono) sin
     decidir por el clínico — si están bajo 24 h y de todos modos se marca
     "Sí", sigue existiendo la vía "fuera de protocolo" al declarar el tipo de
     extubación, igual que siempre. Guardia nueva `checks/pve_horas.js`.
  3. **Al trasladar un paciente, la app pregunta por sus equipos**: traslado
     (`INTERCAMBIAR_CAMAS`/`MOVER_A_CAMA_VACIA`) y movimiento de VENTILADORES
     eran dos acciones totalmente desconectadas — caso real: María Ramírez se
     trasladó de la 3 a la 7 con Airvo+V60+PB1 y nadie los movió a mano. El
     diálogo de `mover()` ahora ofrece una casilla por equipo de la cama de
     ORIGEN («¿viaja con el paciente?»): el VM invasivo parte SIN marcar
     (suele quedarse, es el de la sala), VNI/CNAF/APOYO parten MARCADOS
     (acompañan al paciente) — solo el default, se puede cambiar. Al confirmar
     se encadena `MOVER_VENTILADORES_LOTE` con los marcados. Requirió exponer
     `ID_VM` en el censo (`VM_TAG_ID` + `EQUIPOS_PACIENTE[].id` en
     `obtenerTodasLasCamas`). **BUG relacionado encontrado y corregido de
     paso**: `moverVentilador`/`moverVentiladoresLote` rechazaban CUALQUIER
     segundo equipo en una cama sin mirar la categoría — habría bloqueado
     mover el VNI/CNAF de María a la cama 7, que ya tenía su propio VM (el
     Savina). Ahora solo el VM invasivo es exclusivo por cama (`_vmEsDeCama`);
     VNI/CNAF/APOYO coexisten con él y entre sí, como ya asumía el tablero
     desde v5.40. Guardia nueva `checks/traslado_equipos.js` (con el
     escenario real de María).
  4. **Aviso de "sin guardar" reforzado**: reporte de Diego con Eduardo — el
     texto y la firma de una evolución se vieron generarse en pantalla (el
     texto vivo de v5.34 no pide botón) pero la evolución nunca quedó en
     EVOLUCIONES. `_formDirty` + el aviso al cerrar el panel + `beforeunload`
     YA existían, pero un cierre que no los dispara (equipo apagado, navegador
     cerrado a la fuerza) se los salta enteros. **Decisión tomada con Diego**:
     NO volver a un botón manual de "Generar texto" — reabriría el bug que
     v5.34 cerró (los chips no regeneraban el texto). En vez de eso: franja
     fija junto a 💾 Guardar Evolución («⚠️ Sin guardar») visible TODO el
     tiempo que el panel tiene cambios sin guardar (no solo al salir) +
     recordatorio único si pasan 10 min sin guardar. `genTexto()`/`_rtxtLive`
     intactos. Guardia nueva `checks/sin_guardar.js`.
  - De paso, arreglado un path roto en `checks/rendimiento.js` (resolvía
    relativo al directorio de ejecución en vez de al archivo — fallaba fuera
    de `build/`), sin relación con lo de arriba.

- **EL TEXTO REDACTADO A MANO SE PERDÍA AL GUARDAR (4-ago-2026).** Reporte de
  Diego: «el texto se reinicia al momento de guardar y no queda el texto
  editado a mano». REPRODUCIDO en Chromium: la culpa era del **aviso de
  desfase de v5.34** (mío). El aviso está bien pensado — compara bloque a
  bloque lo retocado contra lo registrado y «decide el colega» — pero
  `uiConfirm` es BINARIO, así que las salidas reales eran «🔄 Actualizar el
  texto y guardar» (REGENERA, borra lo escrito) o Cancelar (no guarda nada):
  **el único camino que guardaba destruía la redacción**, y el botón se leía
  como el de guardar. El colega perdía su evolución por apretar lo que parecía
  correcto.
  - Arreglo: `uiConfirm` acepta una **tercera salida opcional** (`alterno`,
    resuelve con `'alt'`; sin ese parámetro nada cambia para los ~20 diálogos
    que ya la usan). El aviso ahora ofrece **conservar** (primaria) ·
    regenerar · volver. REGLA: lo escrito a mano jamás se descarta sin que
    alguien lo elija explícitamente.
  - Guardia `checks/texto_manual.js` (21 asserts, las cuatro salidas + el
    flujo sin retoques), verificada fallando contra el index anterior.
  - LECCIÓN: un aviso que sirve para «decidir» necesita tantas salidas como
    decisiones haya. Con dos botones para tres caminos, el que falta es
    siempre el que el usuario quería.

- **EL RELOJ DEL SOPORTE ES OTRA FECHA QUE LA DE INGRESO (4-ago-2026).**
  Diego reporta que María Inelda (cama 2) muestra 3 días de VM con estadía 6.
  Reproducido con el código real: su `FECHA_INGRESO` estaba BIEN (29-jul, de
  ahí la estadía correcta) pero su `FECHA_INICIO_SOPORTE` apuntaba a su
  PRIMERA EVOLUCIÓN EN LA APP (1-ago) — `diasEntre(1-ago, 4-ago) = 3`.
  - **NO era un caso aislado**: el simulacro delató que las OCHO camas
    pre-app mostraban exactamente `VM 3` (2, 4, 6, 11, 13, 14, 16 y 17), y el
    re-sellado las devuelve a 6, 6, 8, 8, 7, 4, 11 y 10 — que es EXACTO lo
    que dice la lista oficial. Diego solo había notado dos.
  - **LECCIÓN**: que el ingreso calce con la lista oficial NO significa que el
    reloj del soporte esté bien. Son dos fechas independientes y los días de
    VM/VNI/VA cuelgan de la segunda. En la tanda anterior se dio por buena la
    cama 2 mirando solo el ingreso: ese fue el error.
  - `corregirIngresosCONFIRMAR()` re-sella las evoluciones él mismo (el
    `resellarDiasSoporte*` es el otro mecanismo, por tramos). Es idempotente:
    solo toca las filas que difieren.
  - **BUG aparte, corregido**: `_limpiarCamaInterno` nunca limpió
    `TS_INGRESO`/`TS_INICIO_VA`/`TS_INICIO_SOPORTE` (columnas de v5.19) ⇒ el
    paciente siguiente de la cama heredaba los relojes del anterior. Guardia
    `checks/cama_limpia.js`, genérica sobre el esquema: exige que TODA columna
    `FECHA_*` o `TS_*` quede vacía al liberar.
  - **BUG aparte, corregido**: la grilla del Registro Diario pintaba los días
    de soporte con `${dvm||'-'}` y en JS el 0 es FALSO ⇒ el **Día 0** (ingresa
    y se intuba el mismo día — Rosa, 4-ago) salía como raya mientras la
    estadía, dos líneas más abajo, sí mostraba 0 (usaba `!==''`). Ahora hay
    número si el soporte está vigente o alcanzó a acumular días, y la raya
    queda para quien NUNCA lo tuvo (0 ≠ no aplica). Guardia
    `checks/dia_cero.js`. PENDIENTE menor: la Hoja UCI tiene el mismo patrón
    (`n||''`) en la fila «Días de VM» — no se tocó, consultar a Diego.

- **REPORTES DE UN COLEGA SOBRE LA EVOLUCIÓN — SIN ABORDAR (6-ago-2026).**
  Diego los trae de un colega del equipo; quedan anotados, NO programados. Al
  lado de cada uno, lo que dice el código HOY (verificado, no supuesto):
  1. **«Meta PAM no se refleja en evolución»** — CONFIRMADO: `dominio_texto.gs`
     no menciona PAM ni `HEMO_META_PAM` en ninguna línea (0 apariciones). El
     dato se captura en el formulario pero jamás llega al texto.
  2. **«Decisión médica no se incluye»** — el campo NO EXISTE en el esquema
     (`grep` sin resultados en los .gs). Es funcionalidad nueva, no un bug:
     antes de programar hay que definir qué es «decisión médica» para el
     registro kinésico y si se anota como texto libre o catálogo.
  3. **«Tampoco reología»** — a REVISAR: `dominio_texto.gs:372` SÍ lee
     `RESP_SECR_REOL` y lo arma en «secreciones {reología} {carácter} en
     {cantidad}». Puede ser que el colega no lo viera porque la frase entera
     se omite cuando `qty === '-'`, o porque no llenó el campo. Reproducir
     antes de tocar nada.
  4. **«No es necesario incluir la firma al copiar al BUDA»** — la firma sale
     al final del texto («Klgo./Klga. Nombre Apellido», v3). Al pegar en BUDA
     estorba. OJO antes de sacarla: la firma en el texto fue pedida en su
     momento y es parte del registro clínico. Posible salida: un botón
     «copiar sin firma» en vez de quitarla del texto.
  5. **«¿Se calcula SaFi y no PaFi?»** — las DOS existen y son cosas
     distintas: PaFi está en el texto y en el formulario (11 usos en el
     index), SaFi vive SOLO en la matriz de categorización SOCHIMI
     (`index:11921`, `SAFI:{nombre:'Oxigenación (SAFI)'}`) porque esa matriz
     usa SpO₂/FiO₂ cuando no hay gases. No es un error: son dos usos
     distintos. Conviene explicárselo al equipo antes que cambiar código.
  6. **«El SAS no se refleja en evolución»** — a REVISAR: `dominio_texto.gs:41`
     lee `SED_SAS` y lo usa en la frase de sedación, pero SOLO en algunas
     ramas (con BNM, o «fuera de escalón»). Si el paciente está en un escalón
     normal, el número de SAS no aparece. Ahí está probablemente el reporte.
  - PENDIENTE: confirmar con el colega los casos 3 y 6 (¿en qué paciente lo
    vio?) antes de programar, y decidir con Diego los casos 1, 2 y 4.

- **OLA 1 DE MANUEL FUSIONADA A MAIN (6-ago-2026).** La alarma inicial
  («trabajó sobre la v5.22») resultó FALSA en lo que importa: sus ramas
  (`manuel/velocidad-arranque` y la definitiva
  `manuel/velocidad-y-entrega-turno`) parten del ÚLTIMO commit nuestro —
  hizo fetch antes de trabajar, como acordó. Lo del «5.22» era el contador
  de implementaciones de Google (Versión 22) Y un hallazgo suyo real: el
  index PEGADO en el proyecto de Apps Script era, por contenido, el cohete
  v5.22-cierre mientras el servidor iba en 5.43 — por eso Diego «no veía» la
  caja de sugerencias (nació en v5.28). No era código perdido: era un front
  viejo pegado. Diego repegó el 5.43 y quedó al día.
  - **Qué trae la Ola 1** (solo servidor, JAMÁS toca index.html): CONFIG y
    catálogos se leen UNA vez por petición (`_cfgTabla`/`_CAT_MEMO` con
    `_memoReset()` al entrar a `api()` — en GAS cada petición es proceso
    nuevo; el reseteo existe para el simulador); `_tz()` memorizada (está en
    el camino de CADA timestamp); el episodio de una cama se baja UNA vez por
    guardado (`_evosCama()` en guardarEvolucion, viaja como parámetro
    opcional `_evos` a obtenerEvolucionPrevia/_pronoAbiertoTS — sin él se
    comportan igual que antes); `obtenerEvoTurno` baja el episodio una vez en
    lugar de tres; retirado `_PRONO_ABIERTO_TS` de obtenerEvolucionPrevia
    (verificado: NADIE lo leía; la vía real es `pronoAbierto` de
    GET_EVO_TURNO); `patientId` viaja a `_crearHitosDesdeProcedimientos`.
    Medido por él EN PRODUCCIÓN: GET_BOOT 3.823→1.253 ms (−67%), respuesta
    idéntica antes/después. `medirArranque()` en mantenimiento.gs cronometra
    con/sin memo (orden deliberado: el SIN memo corre segundo, con caché de
    Google tibio — la comparación es conservadora).
  - Guardias suyas: `memo_config.js`, `memo_tz.js`, `memo_episodio.js`. La
    batería completa (56) pasa sobre la fusión.
  - ✅ **CERRADO (8-ago-2026, decisión de Manuel adoptada por Diego)**: era el
    pendiente de la pronación heredada — al liberar una cama las evoluciones no
    se archivaban y `_pronoAbiertoTS` busca por CAMA, así que el ocupante
    siguiente heredaba una pronación abierta ajena («tras 108,5 h en prono» con
    horas de otra persona). Salida elegida: **archivar POR CAMA**
    (`_archivarEvolucionesDeCama`), único camino tanto del alta como de
    `limpiarCama`. Barrer por PATIENT_ID —el intento anterior— dejaba vivas las
    filas huérfanas y los episodios sin identificador, que es justo lo que se
    hereda; y filtrar en los lectores escondía pronaciones verdaderas del propio
    paciente. `limpiarCamasManual` sigue SIN archivar a propósito (es
    reparación, puede correrse con el paciente en la cama) pero ahora avisa
    cuántas filas vivas deja.
  - Reglas de convivencia que SÍ funcionaron: fetch antes de trabajar, avisar
    por #mejoras-rce antes de pegar, una sola persona publica.
    ⚠️ **«Una sola persona publica» quedó DEROGADO el 14-ago-2026** por Diego:
    publican Manuel o él, y lo que sostiene la convivencia pasó a ser el
    **aviso** (repo o Slack). Ver la regla vigente al inicio de este archivo.

- **PRONO / POSICIONAMIENTO / HSA — DISEÑO EN CURSO, NO PROGRAMADO (ago-2026).**
  Nace del caso de Caterina (cama 4): María José prona a las 19:00 del 2-ago
  y en la noche Mauricio, para reflejar que seguía en prono, vuelve a tildar
  la casilla ⇒ **PRONO duplicado** en PROCEDIMIENTOS. Causa de fondo: «📐
  Posicionamiento» es un bloque **colapsable que arranca cerrado**, lejos, tras
  el examen físico — se pasa por alto, y quien lo abre tarde tilda de más.
  Mockups: `scratchpad/mockup_prono_bloqueado.html` (estado bloqueado) y
  `scratchpad/mockup_prono_ventilatorio.html` (ubicación nueva + BNM).
  - **Prono/supino se MUEVEN al inicio de Terapia ventilatoria** (donde la
    vista ya está), con bloques horarios. El turno que solo CONTINÚA no tilda
    nada: franja bloqueada «En prono desde … (X h)» + botón único «Supinar»,
    que pide la hora y cierra el ciclo. Así el procedimiento no se puede
    duplicar y los turnos intermedios narran «continúa en prono», no un evento.
  - **RAZÓN CLÍNICA (dicha por Diego, corrige un supuesto mío)**: esto se
    ordena por la **escalera terapéutica del SDRA**. **NO todo BNM lleva a
    prono** — «a veces con BNM basta» ⇒ el BNM **PREGUNTA** la posición, jamás
    la asume (mi mockup decía «con bloqueo casi siempre se prona»: FALSO, hay
    que corregir ese texto). Y **el prono SIN BNM existe pero es EXCEPCIONAL**
    (quemadura de espalda, escaras sacras gigantes) ⇒ la vía discreta y
    siempre disponible para registrarlo se queda: es la excepción, no el
    camino principal, pero sin ella se pierde registro.
  - **El resto del posicionamiento se DESARMA (decisiones cerradas por Diego,
    ago-2026)** — el bloque «📐 Posicionamiento» desaparece como tal:
    · **Cabecera en GRADOS, 30-45°** → al bloque de **PREVENCIÓN DE NAVM**
      (es parte del paquete). Reemplaza al posicionamiento como dato de NAVM.
    · **«Sedente >45°»** → NO va a NAVM: **es parte de TERAPIA FÍSICA**
      (dicho por Diego), así que se muda al bloque de rehabilitación/KTM.
    · **DCL D / DCL I** → **SE ELIMINAN las casillas**: «que lo hagan manual
      porque eso es muy puntual». Quedan para el texto libre, no como campo
      propio. Las columnas `RESP_POS_DCLD`/`RESP_POS_DCLI` NO se borran del
      esquema (romperían los registros ya guardados): solo dejan de pedirse.
  - **NUEVO · PROTOCOLO HSA EN EL BLOQUE KTM**: para diagnóstico de hemorragia
    subaracnoidea, KTM debe anexar el protocolo HSA con **inclinaciones
    progresivas de cabecera hasta la verticalización** (está en el protocolo de
    kinesioterapia motora de la unidad). FALTA que Diego mande el documento:
    sin los pasos reales (grados de cada etapa, criterios para avanzar y para
    detener — vasoespasmo, PIC, deterioro neurológico) no se puede programar.
    Ya existe infraestructura reutilizable: `#fcNeuro` (index) se muestra solo
    si el Dx contiene HSA/ACV/TEC/Meningioma/Politrauma, «Hemorragia
    subaracnoidea» ya está en el catálogo de diagnósticos y «verticalización»
    ya clasifica como procedimiento `kine` en svc_procedimientos.
  - PENDIENTE de la misma conversación: Caterina se supinó el **3-ago ~16:00**
    (⇒ 21 h en prono) y falta registrarlo; y está ofrecido correr
    `corregirPronosRepetidos()` en SIMULACRO para el duplicado de esa noche.

- **v5.42 · DÍAS DE SOPORTE POR TRAMOS: ACUMULADOS Y SIN SOLAPARSE
  (4-ago-2026, cohete v5.42-tramos; sin cambio de esquema — usa la DIAS_VNI
  de v5.41).** Hallazgo de Diego con la historia REAL de María del Carmen
  (cama 3→7: intubada 22-jul → extubación c/protocolo A VNI 23-jul →
  reintubación 25-jul → extubación ACCIDENTAL a VNI 30-jul hasta hoy): su
  estadística manual sumaba VM 8 + VNI 7 = 15 días en una estadía de 13
  («días falsos» — el día de cada transición contaba PARA LOS DOS soportes).
  Y Ricardo Flores egresó con MÁS días de VM que de estadía.
  - **REGLA DEFINITIVA**: cada TRAMO aporta `diasEntre(inicio, fin)`; el día
    de la transición pertenece al soporte SALIENTE (el turno que extuba aún
    estuvo ventilado) y es el Día 0 del entrante ⇒ los tramos consecutivos
    SUMAN EXACTO la estadía (María: VM 6 + VNI 7 = 13 ✓; al 5-ago VNI 8,
    el número que dio Diego). Una reintubación NO reinicia la cuenta.
  - `_contadorTramos` en guardarEvolucion: si el turno TIENE el soporte
    (inicial o final), valor = BASE (congelado de la última evolución del
    episodio que terminó SIN él = tramos cerrados) + días del tramo abierto
    (desde el reloj de la cama; si la transición es EN este turno, desde hoy;
    si NUNCA salió del soporte, desde la PRIMERA evolución — el reloj puede
    haberse re-estampado a mitad de tramo, p.ej. TOT→Full Face). Si NO lo
    tiene, hereda el congelado. Reemplaza a `_congelado`.
  - **Egreso**: DIAS_VM_TOTAL/DIAS_VA_TOTAL archivan el TOTAL SELLADO de la
    última evolución (los «días calendario tocados» quedan de respaldo para
    episodios sin sellar) — era lo que hacía VM > estadía en Ricardo.
  - **Grilla del registro**: lee DIAS_VM/DIAS_VNI sellados SIN sumar la
    mochila `_PREVIOS` del cliente (la duplicaría; quedó obsoleta).
  - **`resellarDiasSoporteSIMULACRO/CONFIRMAR`** en mantenimiento_manuel:
    recorre las evoluciones de cada cama ocupada en orden y re-sella los tres
    contadores por tramos (idempotente). Es lo que corrige a María, Morelia y
    Eugenia. PENDIENTE: Diego lo corre.
  - **Ingreso nocturno — CERRADO SIN CAMBIO (decisión de Diego, 5-ago)**: el
    desfase de Ricardo vs BUDA lo atribuye a la carga forzada de la marcha
    blanca, no a los ingresos reales. NO se toca FECHA_INGRESO. Caso residual
    conocido: un ingreso REAL registrado pasada la medianoche (turno Noche)
    quedará fechado con el día del turno y BUDA lo fechará al siguiente; el
    colega puede corregirlo eligiendo la fecha en el formulario de ingreso.
    Si se repite en la práctica, reabrir la conversación.
  - **Regla de la transición — CONFIRMADA por Diego (5-ago)**: el día de la
    transición pertenece al soporte SALIENTE. La planilla manual actualizaba
    días A MANO al cierre del turno de día: turnos sin actualizar ⇒ días
    perdidos, o corregidos de más. Es la clase de error que el RCE elimina
    por diseño (los días se DERIVAN de fechas y eventos registrados, nunca
    se digitan).
  - **REVERSIÓN Morelia (cama 9, 5-ago) — CORRIGE lo anterior**: la primera
    lectura de esta ronda daba por buena la fecha de ingreso 30-jul del
    listado BUDA y atribuía el "VM debería ser 3, no el 2 de la planilla" a
    un error humano de actualización manual. Diego investigó más: Morelia
    ingresó el **31-jul a las 23:00** (hora real); BUDA muestra 30-jul por
    SU PROPIO error de tipeo. Prueba: cama 8 (Alberto, ingreso ~07:00 del
    1-ago) y cama 9 llegaron con solo 8 h de diferencia real, pero con el
    30-jul de BUDA el listado las separa por 2 días de calendario en vez de
    1 — la fecha de BUDA no cuadra ni con su propio vecino de cama. Con el
    31-jul corregido (`mantenimiento_manuel.gs`, `_MTO_FECHAS` + hora real
    vía el nuevo campo `hora` por entrada), la regla de tramos da
    estadía=5 y **VM=2 (31-jul→2-ago)** — EXACTAMENTE lo que decía la
    planilla manual desde el principio. Necesitó sembrarse en
    `_MTO_SEED_TRAMOS` (mismo mecanismo de Francisca/María): sin el sembrado,
    el re-sellado ancla el tramo a la primera evolución de Morelia EN LA APP
    (1-ago) en vez de su ingreso real (31-jul), y daba VM=1 en vez de 2.
    Sección 5 de `checks/dias_soporte.js` (4 asserts nuevos).
  - Guardia `checks/dias_soporte.js` (24 asserts: la historia de María turno a
    turno, el re-sellado idempotente y el egreso de Ricardo).

  - **PENDIENTES**: capnógrafos/Aerogen aún dentro de la pestaña Ventiladores
    (Diego los quiere en su propia sección de «dispositivos de apoyo» — el
    dato ya está clasificado, falta la vista). SUGERENCIAS de los colegas SIN
    LEER (Drive MCP pide aprobación; Diego las pegará cuando se acumulen).
    Segunda tanda de corrección de fechas (camas 1, 2 y 7) pendiente de que
    Diego confirme los inicios de VM derivados: Francisca 21-jul y la señora
    trasladada de la 3 a la 7, 26-jul.

- **v5.33 · HORAS EN PRONO CON FECHA REAL + VIAJAN A LA ENTREGA (ago-2026,
  cohete v5.33-ciclo; EXIGE `crearORepararEstructura()`, EVOLUCIONES **385
  columnas**).** Pregunta de Diego sobre la v5.32: «¿supino igual tiene su hora
  asignada, para el cálculo de cuántas horas estuvo en prono?». Sí la tenía y se
  guardaba, pero el ÚNICO cálculo era un globito al pasar el cursor y estaba
  roto de tres formas: (a) contaba con el reloj del CLIC, no con la hora
  escrita; (b) el marcador era del navegador, así que si pronaba un turno y
  supinaba otro NUNCA aparecía; (c) no se guardaba en ninguna parte.
  Regla clínica que dio Diego: **una sesión de prono PUEDE durar más de 24 h**.
  1. Columnas nuevas `PRONO_INICIO_TS`, `SUPINO_TS` (ambas 'yyyy-MM-dd HH:mm')
     y `PRONO_HORAS` (decimal, al final). El servidor SELLA el momento real al
     guardar y `_pronoSellarCiclo` cierra la cuenta en la evolución que supina.
  2. **`_tsEventoTurno(fecha, turno, hora)`** en infra_fechas: resuelve la fecha
     real contra la hora ESCRITA. El turno Noche cruza la medianoche — 22:00 es
     del día del turno, 03:00 ya es del siguiente. NO sirve
     `_fechaEfectivaTurno` a secas (empuja todo al día siguiente: correcto para
     el reloj de dispositivos, incorrecto para una hora del anochecer).
     `_msDeTS` parsea a mano (no depender del parser de cada motor) y
     `_horasEntreTS` da 1 decimal; delta negativo ⇒ '' (jamás horas inventadas).
  3. **`_pronoAbiertoTS(idCama, turnoKey, _evos)`**: recorre el episodio en
     orden y deja la última pronación SIN supinación posterior. Da igual quién
     prone y quién supine, ni cuántos turnos y días pasen en medio. Viaja al
     cliente como `pronoAbierto` en GET_EVO_TURNO (también al RE-EDITAR, donde
     la supinación puede agregarse recién ahora). El tercer parámetro es el
     episodio ya leído por quien llama, para no bajar la hoja dos veces en la
     misma petición; sin él se comporta igual que siempre.
     ⚠️ Hasta ago-2026 `obtenerEvolucionPrevia` adjuntaba además un
     `_PRONO_ABIERTO_TS` transitorio (patrón `_VFON_HORAS`). **Se retiró**: no
     lo leía nadie —ni el servidor, ni el index, ni el cohete desplegado— y
     costaba una bajada completa de EVOLUCIONES por apertura de paciente.
  4. Texto (cliente y servidor a la par): «Se supina a las 07:30 hrs, **tras
     36,5 h en prono**». Los globitos ⏱ ahora dicen «Lleva X h en prono (desde
     01-08 19:00)» y «Ciclo de prono cerrado: X h», calculados igual.
  5. **Entrega de turno** (pedido explícito): la supinación lleva «· tras X h en
     prono» y el paciente que SIGUE prono trae chip propio
     `🔃 En prono 36,5 h (desde 01-08 19:00)` — chip, **no alerta**: estar en
     prono es tratamiento, no aviso, y no se inventó ningún umbral de horas.
  - 17 asserts nuevos en `checks/prono.js` (36 en total).
  - LÍMITE CONOCIDO: prono y supino son EXCLUYENTES en la posición (describen
    cómo queda el paciente), así que un ciclo que empieza y termina DENTRO del
    mismo turno no puede declararse por formulario — el servidor sí lo calcula
    si llegan ambos eventos por API. Avisado a Diego; si el equipo lo necesita,
    sale con un campo de hora de prono visible al supinar.

- **v5.32 · POSICIÓN = ESTADO, PRONACIÓN = EVENTO (ago-2026, cohete
  v5.32-prono; EXIGE `crearORepararEstructura()`, EVOLUCIONES **382
  columnas**).** Reporte de Diego: la paciente de la cama 4 se pronó UNA vez a
  las 19:00 (turno de María José) y apareció una segunda pronación en el turno
  siguiente. NO fue error de tipeo: la casilla «Prono» hacía las dos cosas —
  describir la posición y registrar el procedimiento — así que el colega que
  describía el estado sumaba una pronación inexistente. Es el mismo error de
  fondo que v4.3 corrigió en la vía aérea; el posicionamiento se había quedado
  con el diseño viejo.
  1. Columnas nuevas `RESP_PRONO_EVENTO` / `RESP_SUPINO_EVENTO` (al final) +
     casillas ámbar «Se prona/supina este turno» dentro del despliegue de la
     hora. `_autoProcs` exige **posición Y evento**; la posición sola no
     registra nada. Al desmarcar la posición se apaga el evento, y prono ⇄
     supino se excluyen con todo y evento.
  2. **BUG GRAVE encontrado de paso**: `fillForm` NUNCA restauró el bloque de
     posicionamiento ⇒ re-editar una evolución lo devolvía VACÍO y al guardar
     se **perdía la posición registrada**. Restaurados estado, evento, horas,
     texto libre y los timestamps (sin reiniciar `_pronoTs`: el reloj de horas
     en prono es del episodio, no de esta apertura del panel).
  3. **Hitos del historial**: `PROC_TO_HITO` se buscaba por texto EXACTO, así
     que `PRONO 19:00 HRS` no generaba hito y el `PRONO` pelado sí — el hito
     caía en el turno equivocado. `_procClaveHito()` recorta la hora pegada y
     los ciclos del RCP y traduce SUPINACIÓN→SUPINO.
  4. Entrega de turno: la lista de eventos usa el EVENTO (con respaldo a la
     posición para los episodios anteriores al cambio), ya no repite «🔃 Prono»
     turno a turno.
  5. **Corrección de lo ya guardado** (elegida por Diego):
     `corregirPronosRepetidos()` = SIMULACRO y
     `corregirPronosRepetidosCONFIRMAR()` = real, en `mantenimiento.gs`.
     Criterio conservador: solo saca el procedimiento cuando el turno anterior
     YA estaba en esa posición **y** el registro viene SIN hora (el que pronó
     de verdad anotó la hora). Respalda primero y si el respaldo falla CANCELA;
     limpia PROC_JSON/RESUMEN/CANTIDAD, la fila de PROCEDIMIENTOS y el hito.
     El texto clínico y la posición quedan INTACTOS.
  - Guardia `checks/prono.js` (19 asserts, servidor + formulario), verificada
    contra el index anterior (falla).
  - PENDIENTE menor: hoy la posición NO se replica al turno siguiente (cada
    colega la vuelve a marcar). Con la separación ya sería inofensivo
    replicarla, pero se dejó como está por el precedente del cuff («heredarlo
    daría por hecha una medición que nadie hizo»). Consultar a Diego si el
    equipo lo pide.

- **v5.31 · EL ANILLO DEL TUTORIAL DESPLIEGA LO PLEGADO (ago-2026, cohete
  v5.31-foco).** Reporte de Diego con captura: en el recorrido de equipos el
  anillo caía sobre un recuadro vacío. La tarjeta del 🎓 VM DE PRUEBA vive
  dentro de «📋 Tarjetas y gestión», un `<details>` que arranca PLEGADO.
  1. **TRAMPA (nueva, anotar)**: Chrome le da `getBoundingClientRect()` con
     tamaño Y `offsetParent` no nulo a lo que está dentro de un `<details>`
     cerrado (usa `content-visibility`, no `display:none`) ⇒ ni el rect ni
     `offsetParent` delataban que la tarjeta era invisible, y el `selAlt` del
     paso nunca entraba. **Para saber si algo se ve de verdad hay que
     preguntar por `closest('details:not([open])')`.**
  2. `_tutRevelar(el)` sube por los ancestros y abre los `<details>` cerrados
     antes de medir; `_tutVisible(el)` reemplaza al `!el.offsetParent` suelto.
     Vale para cualquier paso futuro, no solo este.
  3. El paso «📦 Varios de una vez» apuntaba a `#vmCola`, que solo existe con
     movimientos pendientes ⇒ su `selAlt` era `#tcV` (anillo alrededor de la
     pestaña entera). Ahora cae en la tarjeta de práctica.
  - 3 asserts nuevos en `checks/ayuda.js` (ningún paso enfoca con el bloque
    plegado, los 4 pasos caen en la tarjeta, el anillo nunca sale de la
    pantalla). Verificado que con el index anterior FALLAN.

- **v5.30 · DON MAURI EN REPOSO: SILLÓN DE DÍA, BOSTEZO DE NOCHE (ago-2026,
  cohete v5.30-reposo).** Pedido de Diego al ver v5.29: «de día descansa en la
  esquina sentado en el sofá y de noche se duerme de pie y bosteza; el resto
  altérnalo en cualquier parte del recorrido».
  1. **Dos poses estaban MAL BAUTIZADAS** al recortarlas: la que llamé
     `piensa` es en realidad un BOSTEZO y `cafe` es el hombre sentado en el
     SILLÓN con un café. Renombradas a `bosteza` y `sofa` — el nombre de la
     pose es la única documentación de qué dibujo es cuál.
  2. `mauriEstado()` (espejo de `serviEstado`) manda en el botón de la
     esquina: turno DÍA ⇒ `sofa` fijo; turno NOCHE ⇒ `duerme` ⇄ `bosteza`
     cada `MAURI_BOSTEZO_MS`=7 s. La alternancia se apaga con
     `prefers-reduced-motion` y al volver al día (`clearInterval` primero,
     así el temporizador nunca se duplica). Se re-evalúa en `mascAplicar` y
     en `refrescarVista` (junto a Servi). NO usa el temporizador de
     inactividad de Servi: Diego lo pidió por TURNO, no por inactividad.
  3. Recorrido: `MAURI_RECORRIDO=['tablet','idea','confirma']` rota por
     índice de paso; el paso final con `_tutI>0` sigue siendo `festejo`. Las
     poses de reposo NO entran al recorrido (viven en la esquina).
  4. `error` (el facepalm) tiene un uso REAL: el watchdog de los 8 s la pone
     en la mascota de la pantalla de carga cuando la app no arrancó. Va
     dentro de su propio try + `typeof mauriPose==='function'` (el watchdog
     es defensivo por diseño: no puede romperse si el resto no cargó).
  - 6 asserts nuevos en `checks/tutorial.js` (día sillón, noche dormido, el
    bostezo entra SOLO tras 7 s, vuelve a dormirse, de día no se mueve, y el
    recorrido no usa poses de reposo).

- **v5.29 · DON MAURI, LA MASCOTA KINESIÓLOGA (ago-2026, cohete v5.29-mauri).**
  Diego mandó DOS láminas dibujadas con poses de un kinesiólogo y las bautizó
  **«Don Mauri»**. Reemplaza por completo a la «persona antigua» (la mascota
  genérica que venía desde v4.9), que se ELIMINÓ del index.
  1. **8 poses recortadas** de las láminas con `scratchpad/mauri/recortar.py`
     (segmentación por componentes conexos + quita de fondo, sombra de piso y
     bolsas blancas encerradas): `tablet` (📋 mostrando información, la pose
     por defecto), `confirma` (👍), `duerme` (😴), `error` (😡), `festejo`
     (🎉), `piensa` (🤔), `idea` (💡) y `cafe` (☕ procesando).
     TRAMPA: el filtro de residuos por componente conexo (≥260 px) se comía
     el ✓ azul de la pose «confirma» ⇒ bajado a 95 px.
  2. **Formato WebP 140 px calidad 85**, no PNG: 50,0 KB las 8 poses contra
     149 KB en PNG cuantizado, y el tamaño MÁXIMO en que se muestran es
     104 px (medido) ⇒ 140 px basta y sobra. Verificado antes de incrustar
     que Chromium renderiza data-URI WebP («✅ 104x140»). Viven en el objeto
     `MAURI` del index; `mauriSrc(p)` arma el data-URI y `mauriPose(sel,p)`
     cambia la pose de un `<img>`.
  3. **Pose por contexto** en `_tutColocar`: paso final de un recorrido con
     `_tutI>0` ⇒ `festejo`; recorrido de equipos ⇒ `confirma`; paso impar del
     esencial ⇒ `idea`; el resto ⇒ `tablet`. El botón flotante va con
     `tablet` y la pantalla de carga con `cafe`.
  4. **Servi conserva 5 poses** (decisión de Diego, «dejar a las dos para ver
     cuál tiene mayor aceptación»): saludo, dormido, duda, idea y celebración.
     Se BORRARON la de la jeringa (`sg-alerta`) y la del guante. La regla CSS
     `#tutGlobo.rec-evo` dejaba a Servi sin ninguna pose al irse la jeringa:
     ahora solo apaga `sg-idea` y queda la duda.
  5. Balance de peso medido: −14,9 KB (jeringa 5,9 + persona antigua 9,0) y
     +50,0 KB de Don Mauri ⇒ index 0,88 → 0,95 MB, cohete 1.225 KB.
  - `MASC_NOMBRE='Servi U'` + `MASC_NOMBRE_P='Don Mauri'`; el saludo de la
    primera vez elige el nombre según `mascActual()`.
  - Guardia `checks/tutorial.js` actualizada (acepta `data:image/webp`, ya no
    exige la jeringa).

- **v5.28 · CENTRO DE AYUDA + VM DE PRÁCTICA (ago-2026, cohete v5.28-ayuda).**
  Reporte de Diego: el equipo «no entiende algunos movimientos» y él era el
  intermediario de todas las dudas. La mascota YA NO lanza el recorrido:
  abre un MENÚ (#ayudaMod) con 5 opciones.
  1. Recorridos: esencial · evolucionar · **Mover ventiladores y equipos**
     (nuevo, 5 pasos). Este último siembra el **🎓 VM DE PRUEBA**
     (`_tutDemoVM`): existe SOLO en el navegador (window._TUT_EQ hace que
     sobreviva a vmCargar), toda acción sobre él se SIMULA — `vmMoverOk` y
     `vmColaAplicar` interceptan id 'TUT_DEMO' y el servidor jamás recibe
     nada; vmBaja lo retira local; desaparece al recargar. Petición textual
     de Diego: «un VM de prueba para que al mover no afecte el inventario
     real».
  2. **FAQ con buscador** (AYUDA_FAQS, 9 preguntas redactadas del uso real,
     2 enlazan a recorridos). Viven en el index: se editan sin estructura.
  3. **Sugerencias**: hoja nueva SUGERENCIAS (⇒ 20 hojas, EXIGE
     `crearORepararEstructura()`), servicio en svc_turnos
     (guardar/obtener/setEstado, estados nueva/considerada/aplicada/
     descartada), API GET_SUGERENCIAS + GUARDAR_SUGERENCIA +
     SET_SUGERENCIA_ESTADO (auditadas). El colega deja la suya con firma
     del ROSTER y ve las PROPIAS con su estado; la coordinación revisa el
     listado completo en **Estadísticas** (#sugCoordBox, decisión de Diego:
     no listado abierto). Clasificada en _RESET_VACIAR.
  4. **Mascota animada: EN MEMORIA, NO HACER** (Diego: «aún no hagas nada»).
     Idea: dejar SOLO al kinesiólogo animado (flotar/parpadear/saludar);
     demo en scratchpad/mockup_centro_ayuda.html.
  - Guardia `checks/ayuda.js` (30 asserts, servicio + cliente + demo VM sin
    llamadas al servidor); `checks/tutorial.js` pasó a exigir TRES recorridos.

- **v5.27 · HOJAS DEL DÍA + HOJA PVE (ago-2026, cohete v5.27-hojas).** Mata
  el ritual diario: imprimir la «Lista de hospitalizados», RECORTAR la franja
  de cada paciente con tijera, pegarla en la hoja de registro y fechar a mano.
  1. **🖨️ Hojas del día** (barra del Registro Diario, junto a 📂): UNA hoja
     por paciente hospitalizado (2 carillas), con la franja prellenada —
     cama · edad · nombre · RUT · días (bloques 24 h) · fecha. «Lo rescatable
     de la lista» según Diego: entre cama y f. ingreso SIN ficha clínica.
     La grilla EN BLANCO (se llena a mano en el turno). Sin selector de camas
     (V1 imprime todas las ocupadas).
  2. La hoja es el **docx oficial V0.2 con protocolo weaning** convertido con
     python-docx (fusiones exactas) a plantillas `RK_PG1/RK_PG2` en el index;
     la tabla «Evaluaciones adicionales» venía ANIDADA y se rescató del
     conversor regex; la fila DAUCI perdía su etiqueta al resolver fusiones
     (reparada a mano). LibreOffice NO pudo abrir el docx («source file could
     not be loaded») — la referencia visual fue la FOTO del papel real.
  3. **🖨️ Hoja PVE** en el historial (junto a RHB y APK): fiel al PDF
     oficial (PVE 1/2/3 inicio·30 min, DOS reevaluaciones post extubación,
     logos extraídos del PDF). Prellena nombre y SOLO el RUT si existe
     (decisión de Diego).
  4. **`_imprimirVertical(clase)`**: estas hojas son verticales y el @page
     global es apaisado ⇒ se inyecta `#pgVertical` (@page portrait, gana por
     cascada) y se retira tras afterprint. Patrón reutilizable.
  5. Guardia `checks/hojas_dia.js` (25 asserts). Deuda anotada: los tics de
     los turnos en la carilla 1 quedan como zonas fusionadas (el equipo
     escribe la hora a mano igual que en el papel); Diego afinará contra la
     versión de imprenta con el piloto.

- **v5.26 · HOJA APK FIEL AL FORMATO OFICIAL (ago-2026, cohete v5.26-apk).**
  Diego mandó el PDF real (APK 1.2, 2017): «Pauta de cotejo preparación del
  paciente para ejecución de KTR» — «debe ser fiel reflejo».
  1. `apkHojaHTML(rut, nombre, cama)` + `imprimirHojaAPK()` en el index,
     patrón calcado de la Hoja RHB (#apkPrint + body.print-apk + afterprint).
     Botón **🖨️ Hoja APK** junto a 🖨️ Hoja RHB en el historial.
  2. FIEL: logos del PDF extraídos con pdfimages e incrustados (11 KB),
     título exacto, 10 columnas Fecha, las 9 actividades con texto exacto
     (5 con asterisco), nota «1= SI 0= NO o N/A». Grilla EN BLANCO.
  3. Prellenado SOLO Ficha o RUN (RUT de la cama, decisión de Diego: el RUT
     SÍ va impreso porque la hoja va a la ficha física) y Servicio (UCI).
     El NOMBRE no entra a la pauta (el formato oficial no lo trae): va en la
     línea chica de generación al pie. Sin RUT ⇒ raya para llenar a mano.
  4. Guardia `checks/hoja_apk.js` (20 asserts). El PDF original quedó en
     los uploads de la sesión; los logos extraídos en scratchpad.
  - PENDIENTE: si el piloto gusta, sumar hoja diaria y de rehabilitación al
    mismo mecanismo (la RHB YA existe desde antes: `imprimirHojaRHB`).

- **v5.25 · PANEL DE PRUEBA + ENLACE AL HISTÓRICO (ago-2026, cohete
  v5.25-panel).** Tras la auditoría pedida por Diego («busca vacíos, dame
  feedback»). Decisiones de esa ronda: histórico = **opción A** (enlace, no
  pestaña ni llamada remota); riel «no me convence tanto pero aplícalo para
  probarlo en real — esta versión no la compartiré aún» ⇒ es VERSIÓN DE
  PRUEBA para Diego; fecha para activar identidad real: «definiremos fecha»
  (pendiente); cierre por lotes + TIMELINE al histórico: propuesta aceptada,
  programar en ronda tranquila ANTES de dic-2026 (el primer cierre real es
  ene-2027 y hoy copia todo en un solo setValues).
  1. **Riel de secciones** (`#spRiel`, solo ≥1100 px; el móvil conserva su
     acordeón): índice armado de las `.fcard` visibles con ✓ verde si la
     sección tiene datos; INFORMATIVO, no agrega obligaciones. `rielRender`
     delegado en document (input/change en #kf, sobrevive a innerHTML);
     réplicas/cargas programáticas no disparan eventos ⇒ `_rielDeb()` al
     inicio de `fillFormReplica` + doble setTimeout en `abrirPanel`.
  2. **`#gFalta`** sobre la act-bar: «Falta: firma y vía aérea» EN VIVO (la
     act-bar ya era sticky — el mockup de «guardar a la vista» ya existía).
  3. **Reintento automático del guardado**: `guardar()` pasó de gs() a api()
     con retry — 1 fallo ⇒ botón «⏳ Reintentando…» + segundo intento a los
     3 s; el upsert por turno lo hace inocuo. Sesión expirada NO reintenta
     (va a mostrarLogin).
  4. **Histórico opción A**: `obtenerHistoricos()` en svc_camas (CONFIG
     HISTORICO_AAAA → URL armada del ID, sin abrir la planilla) + API
     `GET_HISTORICOS`; en el detalle del archivado sin evoluciones y con año
     cerrado aparece el banner «📚 … Abrir Histórico AAAA ↗».
  - Guardia `checks/panel_ux.js` (16 asserts: riel, gFalta, reintento con
    red que parpadea, banner solo en año cerrado).

- **v5.24 · AUDITORÍA: LECTURAS ACOTADAS + ENTREGAS_TURNO ÚNICA (ago-2026,
  sin cambio de index).** Hallazgos de la revisión completa:
  1. `repoLeerTodos` CON FILTRO ahora delega en `repoLeerFiltrado` (todas
     las columnas de filtro son texto ⇒ el valor crudo calza). Optimiza
     panel/historial/egreso/eventos sin tocar llamadores; la entrega además
     filtra por camas seleccionadas. OJO: las evoluciones YA se particionan
     al egreso (EVOLUCIONES chica, EVOLUCIONES_ARCHIVO crece) — el susto de
     «diciembre lento» era menor; los que sí crecen son historial de
     archivados e indicadores/REM (jefatura, se dejaron con lectura completa).
  2. ENTREGAS_TURNO estaba DOS veces en esquema.gs (la 2ª pisaba a la 1ª).
     Se borró la copia muerta y salió el BUG: el servicio escribía
     `ID_ENTREGA` pero la hoja real se llama `ID` ⇒ el identificador quedaba
     vacío y AUTOR_EMAIL nunca se escribía. Corregido servicio (no esquema:
     la definición vigente es la que construyó la hoja — sin reparación).
  3. La SIMULACIÓN venía sin `repoLeerFiltrado` desde v5.21 y los fallos de
     `obtenerEvosDelDia` quedaban como avisos silenciosos ⇒ sim_srv.js y
     disp_fecha.js ahora lo proveen en memoria.
  - AUDITORÍA (informe entregado): AUTH_DEV_MODE sigue TRUE (fecha por
    definir); TIMELINE nunca se limpia (va con el cierre por lotes);
    consultar el histórico = opción A; peso del index (1 MB por visita, no
    cacheable) ACEPTADO — no tocar el empaquetado base64.

- **v5.23 · ETIQUETA DE BLOQUE DEL MOTOR DE TEXTO (ago-2026, cohete
  v5.23-bloques).** Primer paso de «Mi estilo» (evolución personalizada).
  Diego anticipa pedir un análisis de las evoluciones ORIGINALES vs EDITADAS
  por colega para reconocer patrones de escritura («Mauricio saca la fase
  clínica y I:E/Pmax/Pmedia y se queda con PD, Ppl, Cest, FiO2; Eduardo casi
  no deja nada del texto generado»). Para que ese análisis sea EXACTO y no
  aproximado, hay que saber de qué bloque salió cada frase — y eso **solo
  sirve hacia adelante**, por eso se implementó ya.
  1. Columna nueva `TEXTO_BLOQUES` en EVOLUCIONES (⇒ **380 columnas**, EXIGE
     `crearORepararEstructura()`; el assert de `testEsquema` pasó a 380).
     Guarda `["enc","fase","ppres",…]` alineado **1:1 con las líneas** de
     TEXTO_AUTO. En el servidor se descarta si el re-guardado no trae
     TEXTO_AUTO (etiquetas de otra generación quedarían desalineadas).
  2. Cliente: `_B(k)` marca el bloque en curso y `_txbLista()` devuelve un
     arreglo cuyo `push` registra la etiqueta; al cerrar `genTexto` se filtran
     frases y etiquetas EN PARALELO y quedan en `window._TXB_ULT`. Bloques:
     enc · aisl · aet · fase · upot · reing · dia · sed · hdn · neuro ·
     vaCambio · va · tqt · sop · pvol · ppres · poxi · param · reintub ·
     intub · desvinc · vfon · gsa · decan · ausc · ktr · cult · inhalo · pos ·
     ktm · imt · ems · edu · evalf · pve · ext · plan · nota · firma.
     Los parámetros van en TRES bloques (volúmenes · presiones y mecánica ·
     oxigenación) justamente para poder apagar «presiones» sin perder la
     oxigenación; `param` es la línea única de VNI/CNAF/oxigenoterapia.
  3. **INVISIBLE por decisión de Diego** («no quiero generar más roce si ellos
     no lo ven»): el texto en pantalla no cambia ni una coma — verificado
     comparando `genTexto()` del index anterior vs el nuevo en 6 escenarios
     (VM controlada, PSV+PVE+extubación, VNI, CNAF, TQT con desvinculación,
     ambiente): **texto idéntico**.
  4. Guardia `checks/texto_bloques.js` (28 asserts): alineación, cero
     etiquetas vacías, cero saltos de línea internos (romperían la
     alineación), cada etiqueta corresponde a su contenido, plan≠nota y los
     tres bloques de parámetros separados.
  - **«MI ESTILO» — DISEÑO CERRADO CON DIEGO, NO PROGRAMADO** (mockup en
    `scratchpad/mockup_mi_estilo.html`). Cuando haya material (≈20-30
    evoluciones editadas por persona):
    · El clínico ve **UN BOTÓN y nada más** — jamás la pantalla de casillas
      (Diego: «no quiero complicarle más la visual»). La pantalla de casillas
      + la tabla de retención viven en **Estadísticas**, solo coordinación.
    · El botón **aparece cuando ya aprendió**, no antes. Aviso corto la
      primera vez; si el resultado no gusta, el colega edita a mano y el
      botón vuelve a aprender.
    · **El texto NACE COMPLETO** y él aprieta el botón para dejar lo que
      habitualmente deja; después edita el resto. Nunca nace podado (si el
      motor deja de narrar algo sin que lo note, se pierde registro).
    · Regla de Diego: «todo se puede modificar mientras guarde información
      fidedigna» ⇒ **fijos** solo los bloques que narran algo OCURRIDO ese
      turno (intub, reintub, tqt, ext, decan, desvinc, pve, RCP) + enc y
      firma. Todo lo demás, opcional.
    · Apagar un bloque **saca la frase, no borra el dato**: REM, indicadores,
      Hoja UCI y entrega leen columnas, no la narración.
    · **El análisis va CON NOMBRE**, el equipo está en conocimiento y su fin
      es personalizar, no evaluar (dicho por Diego, ago-2026). Corre DENTRO
      de la app: ningún texto clínico sale a APIs externas (Ley 19.628).
    · **Cada uno edita SOLO SU estilo** (Diego, ago-2026: «la evolución es
      personal»). Ni la coordinación edita el de otro; desde Estadísticas se
      VE la tabla de retención de cada uno, pero no se toca su configuración.
  - PENDIENTE menor: si la coordinación fija además un mínimo común que nadie
    pueda apagar. Por la regla anterior el default es **NO** — el único piso
    son los bloques fijos de eventos ocurridos; confirmar con Diego al
    programarlo.

- **v5.22 · CIERRE DE AÑO: TRASLADO AL HISTÓRICO + AVISO (ago-2026, cohete
  v5.22-cierre).** Sheets admite 10 M de celdas y EVOLUCIONES tiene 379
  columnas ⇒ un año lleno ≈ 5 M. En `mantenimiento.gs`:
  `archivarAnioHistorico(anio)` = SIMULACRO y
  `archivarAnioHistoricoCONFIRMAR(anio)` = traslado real a una planilla nueva
  «RCE-KINE — Histórico AAAA» (su ID queda en CONFIG.HISTORICO_AAAA; se
  reutiliza si ya existe). Respalda primero y si el respaldo falla CANCELA;
  copia, VERIFICA el conteo y recién entonces borra.
  - **REGLA DURA de Diego**: los pacientes hospitalizados NO se tocan. El
    traslado va por **EPISODIO EGRESADO** (ARCHIVO_PACIENTES.FECHA_EGRESO del
    año) y mueve su historia COMPLETA, así el que ingresó en diciembre y
    egresó en enero viaja entero en el cierre del año en que se fue.
  - Se queda en la planilla de trabajo: ARCHIVO_PACIENTES (resumen de cada
    egreso ⇒ REM, indicadores y reingresos por RUT siguen funcionando).
  - **Aviso automático**: `avisoCierreAnio()` viaja en GET_BOOT y el cliente
    muestra el banner `#cierreAviso` entre el 26-dic y febrero mientras
    queden evoluciones del año anterior sin trasladar; «Recordar en 7 días»
    lo pospone (localStorage) y `CONFIG.CIERRE_AAAA` lo apaga para siempre.
  - Guardia `checks/cierre_anio.js` (24 asserts, incluido el paciente que
    cruza el año y el hospitalizado intocable).

- **v5.21 · VELOCIDAD: PINTADO INSTANTÁNEO + LECTURA ACOTADA (ago-2026,
  cohete v5.21-veloz).** Pedido de Diego junto con volver la pantalla de
  carga a la pose que saluda (la del guante tenía los dedos transparentes;
  mandará un modelo nuevo). Medido con arnés propio (latencia simulada de
  350 ms por viaje):
  1. **Una llamada menos al arrancar**: `GET_BOOT` devuelve `ahora` (reloj del
     servidor) y `chequearReloj(ts)` ya no gasta un viaje en GET_FECHA_HOY
     (que se conserva para servidores antiguos).
  2. **Pintado instantáneo** (`_bootPintarCache`/`_bootGuardar`): el censo de
     la última carga se guarda en **sessionStorage** (NO localStorage: los
     datos clínicos se van al cerrar la pestaña, nada queda en el equipo del
     hospital) y se pinta antes de que responda el servidor, con el aviso
     `#bootAct` «actualizando…». Recargar dentro del turno: **729 → 292 ms**.
  3. **`repoLeerFiltrado`** (repo.gs): lee una sola columna para ubicar las
     filas y luego SOLO los tramos contiguos que las contienen (une huecos
     ≤25 filas; si quedan >8 tramos colapsa a un bloque). `obtenerEvosDelDia`
     lo usa: antes bajaba EVOLUCIONES entera (379 columnas × todo el
     historial) en CADA arranque — con 1.200 filas, **96% menos celdas**.
  4. Medido: navegación entre pestañas 2-34 ms (ya cacheaba por pestaña) y el
     panel de evolución usa UNA llamada combinada — ahí no había que tocar.
  5. Guardia: bloque nuevo en `checks/rendimiento.js` (sin GET_FECHA_HOY,
     caché de sesión presente, aviso oculto con datos frescos).

- **v5.20 · LOS RELOJES DE DISPOSITIVOS USAN LA FECHA EFECTIVA (ago-2026,
  cohete v5.20-disp).** Reporte de Diego: «si es noche del 31 se anota con la
  fecha del día siguiente (01), por lo que tendrían 1 día y no 2». La fecha
  efectiva (turno Noche → día siguiente) YA existía en el servidor para los
  eventos rápidos (`_fechaEfectivaTurno`), pero el FORMULARIO fechaba y
  contaba con la fecha del turno. Ahora:
  1. Cliente: `_fechaEfTurno(fecha, turno)` nuevo; lo usan
     `autoFechasDispositivos` (al fechar HME/HEPA/Trach Care y la
     humidificación activa) y `calcInsumosDias` (el «Día X/Y» de cada uno).
  2. Servidor: `obtenerEntregaTurno` pasa la fecha efectiva a `_entFicha`
     (parámetro nuevo `fechaEf`), así la alerta de recambio de la entrega
     cuenta igual que el formulario.
  3. Guardia `checks/disp_fecha.js` (13 asserts, servidor + cliente): el
     circuito instalado la noche del 31 se fecha el 1-ago y esa misma noche
     va en su día 1; la noche del 1-ago pasa a día 2 y avisa el cambio.

- **v5.19 · EL NÚMERO QUE SE VE AFUERA ES EL REAL: DÍAS POR BLOQUES DE 24 h
  (ago-2026, cohete v5.19-dias).** Reclamo de Diego el día 2 de uso: «si en
  una reunión los médicos preguntan cuántos días lleva y decimos uno, pero
  llegó hace un par de horas, no tiene concordancia con lo clínico».
  1. Columnas nuevas `TS_INGRESO`, `TS_INICIO_VA`, `TS_INICIO_SOPORTE` en
     CAMAS_ESTADO y `TS_INGRESO` en ARCHIVO_PACIENTES (⇒ EXIGE
     `crearORepararEstructura()`): guardan el **momento real**
     'yyyy-MM-dd HH:mm', APARTE de FECHA_INGRESO, que sigue siendo la fecha
     del TURNO (la noche del 31 es turno del 31 aunque el reloj marque el 1)
     — por eso el REM/estadística no se mueven.
  2. `diasBloques24(ts, fechaCal, hasta, hora)` cuenta bloques de 24 h; SIN
     ts cae al conteo por días calendario (episodios ya registrados intactos).
     Las evoluciones usan `refTurno()` (Día→15:00, Noche→03:00 del día
     siguiente): referencia determinista, re-editar NO cambia los días. El
     tablero/registro/ficha recalculan EN VIVO contra el reloj (`dias24` en
     el cliente).
  3. `_tsDesdeHora` resuelve la hora escrita a mano como la ocurrencia MÁS
     RECIENTE (anotar 02:00 a las 05:00 = hace 3 h). Campo **«Hora ingreso»**
     junto a Día Estadía (viaja como `PAC_HORA_INGRESO`), editable.
  4. TRAMPA: `_horaAhora` DEBE derivar de `ahoraTS()` — el arnés de simulación
     prohíbe `Utilities.formatDate` (reloj simulado). Y los arneses que solo
     stubean fechas necesitan cargar los helpers reales de `infra_fechas.gs`
     (bloque agregado en apache/fallas_vm/v42/via_aerea_previo).
  5. Guardia nueva `checks/dias24.js` (26 asserts, incluido el caso real del
     ingreso de las 02:00 en el turno «31·Noche»). Los pacientes ya
     ingresados SIN TS siguen contando por días calendario hasta que se les
     escriba la hora en el formulario.

- **v5.18 · EL STOCK TAMBIÉN VA A UNA CAMA + VARIOS EQUIPOS POR CASILLERO
  (ago-2026, cohete v5.18-camas).** Corrección de Diego a mi supuesto: «los
  dispositivos que tienen stock igual van a una cama definida». Sin número no
  importa CUÁL de los 10 Aerogen, sino cuántos hay en esa cama:
  1. `STOCK_EQUIPOS.ASIGNACION_JSON` (mapa cama→cantidad, al final) +
     `MOVIMIENTOS_STOCK.DESDE/HACIA` (al final) ⇒ EXIGE
     `crearORepararEstructura()`. `asignarStockACama` mueve unidades entre el
     pool disponible y cada cama (delta ±), valida ambos extremos y deja fila
     con DESDE/HACIA y DELTA 0 (el total no cambia). API `ASIGNAR_STOCK`.
     `ajustarStockEquipo` ahora RECHAZA dar de baja lo que está en camas.
  2. El casillero del tablero apila **TODOS** los equipos de la cama (antes
     `porCama` guardaba uno solo y los demás desaparecían: con el inventario
     real las camas 3, 5, 8, 10 y 12 tienen VM + V60/Airvo) y suma los chips
     de stock (`.vmz-stk`, punteados, NO arrastrables — se tocan para
     repartir). TRAMPA: `vmRender` corre antes de que llegue `GET_STOCK`, así
     que `stkCargar` repinta el tablero al recibirlo (vmRender no vuelve a
     pedir stock ⇒ sin ciclo).
  3. Las tarjetas muestran **disponibles / total**, en qué camas está y
     «🛏️ A una cama». Guardia `checks/stock.js` ampliada (53 asserts).
  - PENDIENTE de la misma conversación: el rediseño del tablero que le
    mockupeé (ficha del equipo plegada bajo el tablero + selección múltiple
    para mover varios) sigue SIN confirmar por Diego.

- **v5.17 · STOCK SIN NUMERAR (ago-2026, cohete v5.17-stock).** Aerogen Pro-X
  (10) y capnógrafos (5 Nihon Kohden en uso · 4 Dräger DE BAJA por decisión de
  Diego) NO tienen número: seguirlos uno por uno obligaría a inventar nombres
  falsos. Se llevan por **CANTIDAD** en hojas nuevas `STOCK_EQUIPOS` +
  `MOVIMIENTOS_STOCK` (⇒ EXIGE `crearORepararEstructura()`), clasificadas en
  `_RESET_VACIAR`. Servicios en svc_equipos.gs (obtener/guardar/ajustar/movs)
  + API GET_STOCK · GET_MOVS_STOCK · GUARDAR_STOCK · AJUSTAR_STOCK. UI: sección
  «🧮 Stock sin numerar» bajo el tablero de la pestaña Ventiladores, con
  ➖ Sacar / ➕ Reponer (cantidad + motivo OBLIGATORIO + detalle; el cliente y
  el servidor rechazan sacar más de lo que hay) y 📜 Historial. NO se asignan a
  camas (dato imposible de verificar sin número). `cargarInventarioInicial()`
  los siembra junto a los 33 equipos con nombre. Guardia: `checks/stock.js`
  (33 asserts, servicio + UI).

- **INVENTARIO REAL CARGABLE (ago-2026)**: `cargarInventarioInicial()` en
  `mantenimiento.gs` traspasa el libro de VM en papel del 31-07: 18 VM en
  cama (Avea 1/3, Vela 9, PB 1/2/980, Savina 1/2/4, Servo U, Mek
  4/5/6/9/10/12/15/16), 5 de bodega con nombre PROVISORIO, V60 Nº1-4,
  Airvo2 Nº1-4 (Nº1 en préstamo UTI; son los «CNAF Nº» del papel), Carina y
  MR850. Idempotente por NOMBRE; usa guardarVentilador (deja ALTA EN
  INVENTARIO en MOVIMIENTOS_VM). OJO: varias camas tienen VM+V60/Airvo a la
  vez y el tablero muestra UN chip por cama (los demás quedan en tarjetas) —
  se resolverá con el rediseño del tablero aprobado en mockup. Pendiente de
  Diego: números reales de bodega, series, inventarios, cantidad de Aerogen.

- **v5.15/v5.16 · SERVI INFLA EL GUANTE EN LA CARGA (ago-2026, cohete
  v5.16-guante — el v5.15 se re-emitió tras el reclamo «sin sombras y
  recorte al mínimo»: la limpieza definitiva conserva SOLO la pieza
  conectada más grande, que mata toda sombra suelta sin cajas de riesgo,
  y la hebra oscura pegada a la rueda se borró por coordenadas).** Pose nueva de Diego (llegó como archivo al SEGUNDO
  intento) para la pantalla de carga, con texto «Cargando unidad…» (antes
  «Cargando la unidad...»). Limpieza con DOS trampas nuevas resueltas:
  el tope de tamaño en las bolsas encerradas (100–9000 px a escala 700)
  protege el GUANTE BLANCO gigante de ser perforado, y la sombra difusa
  exigió tres pasadas (criterio gris neutro + retazos sueltos sat<25 +
  franja inferior lum>172). El botón/globos siguen con sus poses.

- **v5.14 · EXTUBAR DESDE EL INGRESO + «SI SE REGISTRÓ, QUEDÓ» (ago-2026,
  cohete v5.14-ingreso, DÍA DEL LANZAMIENTO).** Pedido de Diego: un paciente
  que llega intubado debe poder extubarse en el MISMO formulario de ingreso
  (reabrir para anotar «es roce que el equipo va a notar»).
  1. El gate del ingreso ya NO oculta extubación/decanulación/TQT — deciden
     las reglas por vía aérea, como en cualquier turno. La reintubación
     conserva su condición propia (historial de VM del episodio).
  2. BUG DE LANZAMIENTO corregido: al RE-EDITAR una evolución de ingreso, el
     cliente (cIng=false) mandaba ES_INGRESO=false y el upsert lo pisaba ⇒ el
     paciente dejaba de contar como ingreso en REM/estadística y perdía el
     hito 🏥 del historial. Ahora `guardarEvolucion` preserva la marca desde
     la fila previa (junto a la fusión de eventos ya existente). El
     procedimiento INGRESO ya sobrevivía vía PROC_JSON→PROCS.
  3. Guardias: bloque nuevo en `regresion_ui.js` (llega intubado ⇒ extubable
     desde el ingreso; llega TQT ⇒ decanulable) y Parte 1b de
     `via_aerea_previo.js` (re-edición conserva ES_INGRESO + extubación
     agregada). CONTEXTO temporal decidido el 1-ago: día de ingreso = Día 0
     (igual que el sistema del hospital, que cuenta bloques de 24 h) — regla
     que sostiene la extubación «<24 h de VM» fuera de protocolo; NO cambiar.

- **v5.13 · ENCABEZADO MÓVIL «BARRA MÍNIMA» + AVISO RETRO CORTO (ago-2026,
  cohete v5.13-movil).** Diego mandó captura: en el celular el encabezado caía
  en dos columnas chuecas con el ▶ huérfano en su propia fila. Le di 3
  maquetas (`scratchpad/mockup_movil.html`) y eligió la **opción C**:
  1. ≤740px: `.hbar` pasa a `display:contents` (sus hijos se ordenan junto al
     logo dentro de `.hdr` en flex-wrap) ⇒ fila 1 = logo 28px EN LÍNEA + marca
     + reloj + contadores; fila 2 = `.hnav` nuevo (◀ fecha ▶ + turno) a todo
     el ancho; fila 3 = buscador + 🔄 + 🤖. El turno queda SOLO con íconos
     (`.stxt` oculto; los textos «DÍA/NOCHE» ahora van en spans .stxt).
     TRAMPA: la regla móvil vive ANTES de la `.stgl` base en el CSS ⇒ usar
     `.hnav .stgl` (más especificidad) o pierde. El desktop no cambió.
  2. Aviso retrospectivo CORTO (pedido de Diego): «Estás viendo {fecha} ·
     Turno {X}» — se fue el «Vista retrospectiva — … lo que se evolucionó».
  3. Guardia: bloque HDR en `checks/movil.js` (10 asserts, incluido
     «nada se desborda de la pantalla»).

- **v5.12 · CELEBRACIÓN E IDEA EN EL TUTORIAL (ago-2026, cohete
  v5.12-fiesta).** Las dos poses que faltaban llegaron como archivo (al
  SEGUNDO intento — la trampa de siempre: pegadas al chat NO llegan los
  píxeles, hay que pedirlas como adjunto).
  1. **Celebración con confeti**: Diego la mandó con TEXTOS pegados
     («Tutorial Paso 6: Éxito» etc.) y pidió obviarlos — se borran por cajas
     (negro/gris neutro con dilatación; el confeti se protege por saturación,
     y una pasada extra mata el halo de «Completado.»). Esa pose necesitó
     además el criterio de fondo **gris neutro pálido** (lum>203, sat<16)
     porque la sombra y la neblina de las estelas dejaban parches.
  2. En el globo: `.sg-idea` y `.sg-exito` se suman a duda/alerta. Clases de
     `#tutGlobo` puestas en `_tutColocar` (tras el guard de vigencia):
     **rec-fin** = paso `fin` con `_tutI>0` (el aviso «sin pacientes» es paso
     único final y NO celebra) → confeti al cerrar AMBOS recorridos;
     **rec-idea** = esencial, paso impar, no final → duda/idea alternan.
     `tutCerrar` limpia rec-evo/rec-idea/rec-fin.
  3. Guardia: bloque POSES de `checks/tutorial.js` reescrito (8 asserts).

- **v5.11 · ASINCRONÍA P-VM (ago-2026, cohete v5.11-asinc).** Regla clínica de
  Diego: «si es asincrónico no se puede medir Ppl ni PD; AutoPEEP no es
  fidedigno». Con `sAdapt='Asincrónico'` (solo existe en ACVC/ACPC), `hAdapt()`
  inhabilita `r_ppl` y `r_autopeep` con nota ámbar explicativa; DP y Cest caen
  solos (derivan de Ppl). Al cambiar el selector A MANO se limpian los campos;
  la re-aplicación programática (réplica/carga, tras `renderParams`) inhabilita
  SIN borrar. BUG preexistente corregido de paso: `calcResp` dejaba DP/Cest
  PEGADOS al valor viejo al borrar la Ppl (ahora vuelven a '--').
  Guardia: `checks/asincronia.js`.
  PENDIENTE de esa ronda: Diego mandó DOS poses nuevas (celebración con
  confeti para el final del tutorial y «idea» con ampolleta) pero llegaron
  como vista previa, NO como archivo — pedidas de nuevo (misma trampa que
  v5.2: al tercer intento llegan como archivo). Al recibirlas: limpieza de
  `limpiar_servi2.py`, quitar los TEXTOS pegados de la de confeti (títulos
  «¡Éxito!» etc., Diego pidió obviarlos), celebración en el paso final
  (`fin:true`) de ambos recorridos y la de idea alternando en los globos.

- **v5.10 · SERVI LIMPIO + POSES POR CONTEXTO + PASO ARCHIVADOS (ago-2026,
  cohete v5.10-poses).** Reclamo de Diego: «se le sigue viendo una zona blanca
  debajo de los corrugados» y «que el brillo se elimine».
  1. **Limpieza profunda** (`scratchpad/limpiar_servi2.py`): el fondo ahora
     incluye el aura celeste pálida (se distingue de la sombra gris porque en
     el aura azul > rojo) y se vacían las **bolsas blancas ENCERRADAS** (blanco
     casi puro no conectado al borde, ≥60 px — el umbral respeta los reflejos
     chicos del dibujo). Los globos de diálogo de las poses quedan con relleno
     transparente (efecto aceptable). Cuantización 160 colores SIN dither
     (el dither inflaba el PNG al triple): 4 poses ≈ 21 KB.
  2. **Poses duda (?) y alerta (jeringa)** integradas al tutorial: el globo
     lleva las DOS incrustadas (`.sg-duda` / `.sg-alerta`) y la clase
     `rec-evo` de `#tutGlobo` (puesta en `tutAbrir`, limpiada en `tutCerrar`)
     elige: **duda en el recorrido esencial, jeringa en el de evolución**
     (también en el aviso «sin pacientes», que es del recorrido clínico).
     Botón y carga siguen con ON/OFF de siempre.
  3. **Paso 🗃️ Archivados** agregado al recorrido esencial (tab 'A', entre
     entrega y ventiladores) ⇒ **12 pasos**. Guardia `checks/tutorial.js`
     actualizada (12 pasos, paso 10 = Archivados, bloque POSES).
  - El reporte de Diego «el tutorial no incluye ventiladores/evolución/
    historial» era **index desactualizado en su deployment** (existen desde
    v5.7): verificar el sello con Ctrl+F «5.10-poses» tras pegar y «Nueva
    versión».

- En marcha blanca con DATOS DE PRUEBA; **implementación real el 1-ago-2026**
  (ahí se afina el registro con uso real). Deployment: cohete **v5.58-escalas**
  (antes v5.57-sas, v5.56-desvinc, v5.55-hitos, v5.54-ventilador, v5.45-datos, v5.44-terreno, v5.43-cierres, v5.42-tramos, v5.41-vni, v5.40-equipos, v5.39-timeline, v5.38-entrega,
  v5.37-vivo). Exige `crearORepararEstructura()` (VENTILADORES con `CATEGORIA` +
  EVOLUCIONES 386 columnas con `DIAS_VNI` + hoja
  SUGERENCIAS ⇒ 20 hojas + CAMAS_ESTADO con `TQT_CALIBRE` + CONFIG con
  `DOCS_FOLDER`).
- **v4.7 · DOCUMENTOS DE LA UNIDAD + RESPALDO HABILITADO (jul-2026, cohete
  v4.7-docs).**
  1. **📂 Documentos**: botón en la barra del Registro Diario → modal que
     lista una carpeta de Drive («RCE-KINE — Documentos de la unidad»,
     auto-creada con subcarpetas Imprimibles y Protocolos; ID en
     `CONFIG.DOCS_FOLDER`). La app solo LISTA y enlaza (subir/quitar se hace
     en Drive); cache servidor 5 min + botón 🔄. `svc_docs.gs` + API
     `GET_DOCUMENTOS` (lectura). Guardia: `checks/docs.js`.
  2. **Respaldo automático DESBLOQUEADO**: `svc_backup.gs` ya existía
     (diario 03:00, rotación `BACKUP_MAX_DIARIOS`=30, restauración por
     copia) pero el manifiesto no traía el scope `script.scriptapp` y el
     instalador fallaba. Scope agregado a `appsscript.json` ⇒ el próximo
     pegado EXIGE RE-AUTORIZAR y correr `instalarTriggerBackup()` UNA VEZ
     desde el editor (y otra vez tras migrar de cuenta).
  3. **Tutorial anclado — APLICADO en v4.8 (jul-2026, cohete v4.8-tutorial)**:
     Diego eligió «solo el botón ❓» (SIN tarjeta de bienvenida automática).
     Botón ❓ flotante (abajo-derecha; en móvil sube sobre la barra y también
     va en la hoja «Más») + recorrido de 8 globos (`TUT_PASOS` en index) con
     anillo-foco (spotlight por box-shadow) que cambia de pestaña por paso y
     regresa a CAMAS al cerrar; ancla inexistente ⇒ globo centrado con velo.
     Solo lee la UI, no toca datos. El recorrido NO entra al formulario de
     evolución (posible 2ª parte si Diego la pide). Guardia:
     `checks/tutorial.js` (ojo: el anillo anima 0,25 s — en arneses comparar
     `style.left`, no el rect en tránsito).
- **v4.9 · MASCOTA + IDENTIDAD VISUAL (jul-2026, cohete v4.9-mascota).**
  Diego mandó un personaje propio (dos poses) y el logo del hospital en alta.
  Todas las imágenes viajan **incrustadas en base64 dentro del index** (nada
  de URLs externas: la red del hospital no siempre deja salir).
  - **La mascota reemplaza al ❓**: botón flotante SUELTO (sin círculo, con
    sombra y flotación `tutBob`; respeta `prefers-reduced-motion`), la pose
    con tablet acompaña los globos del recorrido (`#tutGlobo` pasó a flex:
    `.tg-masc` + `.tg-cont`; bajo 560 px la mascota se oculta y el texto toma
    todo el ancho) y también aparece en la pantalla de carga.
  - **Saludo de la primera vez** (`#tutHola`, decisión de Diego): burbuja
    junto a la mascota a los 1,8 s de cargar, SIN velo ni ventana (no
    interrumpe), se cierra sola a los 14 s, con la ✕ o al abrir el tutorial;
    `localStorage.rce_tut_saludo` evita que vuelva a salir.
  - **`MASC_NOMBRE`** (constante en index, vacía por defecto): al escribir un
    nombre, el saludo pasa a «Soy X y te muestro la app…». PENDIENTE: Diego
    aún no bautiza la mascota.
  - **Identidad**: logo del encabezado reemplazado por el HD (135×96, piel
    institucional) y **marca de agua** `--marca-agua` en `.tc-wrap:before`
    (opacidad .05, grayscale; .07 sin filtro en piel institucional). No se
    imprime y se oculta bajo 740 px.
  - Peso: +12 KB de imágenes (mascotas 9 KB, logo 2,7 KB, marca 8,8 KB) ⇒
    cohete 897 KB. Las imágenes que llegan con damero pintado (PNG «falso
    transparente») se limpian por saturación: `scratchpad/limpiar_logo.py`.
  - BUG CORREGIDO de v4.8: cerrar el recorrido dentro de los 120 ms del
    cambio de paso reventaba (`_tutColocar` leía `TUT_PASOS[-1]`); ahora
    descarta el posicionamiento obsoleto.
- **PAQUETE DE MIGRACIÓN (jul-2026)**: `build/paquete_migracion.js` genera el
  proyecto COMPLETO listo para pegar en un Apps Script nuevo — layout de
  producción **9 .gs** (`esquema`, `repo`, `infra` = los 6 infra_*, `dominio`
  = los 3 dominio_*, `servicios` = los 15 svc_*, `api`, `webapp`,
  `mantenimiento`, `spike`) + `index` cohete + `spike_gis` + manifiesto.
  Guardia `checks/paquete.js`: las 145 funciones del repo presentes, sin
  duplicados, todos los .gs compilan, doGet/crearORepararEstructura/
  instalarTriggerBackup/obtenerDocumentos presentes y scopes del manifiesto.
  Guía paso a paso para Diego: `scratchpad/GUIA_MIGRACION.md` (11 pasos).
  TRAMPA propia: un comentario de bloque con `infra_*/` cierra el comentario
  antes de tiempo (`*/`) y rompe el archivo.
- **v5.5 · MOVIMIENTOS DE VENTILADORES EN LOTE (ago-2026, cohete
  v5.5-lotevm).** Diego: confirmar uno por uno era lento cuando hay mantención
  y se reorganizan varios equipos.
  - Cliente: `VM_COLA` acumula movimientos («➕ A la lista» en el modal, que
    conserva «🔁 Mover ahora» para el caso simple); barra `#vmCola` fija abajo
    con los pendientes, quitar uno, vaciar y «✅ Aplicar todos». Re-agregar el
    mismo equipo ACTUALIZA su destino en vez de duplicarlo.
  - Servidor `moverVentiladoresLote` + API `MOVER_VENTILADORES_LOTE`: **TODO O
    NADA**, valida el lote completo antes de escribir (equipo existe/activo,
    destino válido, detalle obligatorio en CAMA/PRÉSTAMO, sin repetidos) y el
    choque de camas lo evalúa sobre el **estado FINAL** — por eso el lote
    permite **INTERCAMBIAR ventiladores entre camas**, imposible de a uno
    (obligaba a pasar por pasillo/bodega y ensuciaba el libro con 3 registros).
    Cada movimiento sigue dejando su fila en MOVIMIENTOS_VM.
  - Guardia: `checks/vm_lote.js` (servicio con repo simulado: lote válido,
    intercambio, 7 casos de rechazo verificando que NO se movió nada; + UI).
- **v5.4 · ENCABEZADO COMPACTO, PIEL ÚNICA Y MOVER A CAMA VACÍA (ago-2026,
  cohete v5.4-compacto).**
  1. **BUG CORREGIDO — mover un paciente a una cama VACÍA era imposible**: la
     tarjeta libre solo ofrecía «+ Ingresar Paciente», así que tras tocar ⇄ no
     había dónde completar el movimiento (el cliente ya sabía elegir entre
     `INTERCAMBIAR_CAMAS` y `MOVER_A_CAMA_VACIA`; faltaba el botón). Ahora,
     con un movimiento en curso, CADA tarjeta ofrece su acción: origen =
     «✕ Cancelar», libre = «🛏️ Mover aquí», ocupada = «⇄ Intercambiar».
     Lenguaje unificado a «mover paciente» (para el equipo no son dos cosas
     distintas). Guardia: `checks/mover_camas.js`.
  2. **Encabezado en UNA sola franja** (~65 px, antes dos filas): logo a la
     izquierda ocupando el alto (46-50 px) y a continuación reloj, camas,
     fecha, turno, buscador y acciones. `.hdr` pasó a `flex-nowrap` con la
     `.hbar` desplazable; bajo 900 px vuelve a envolver.
  3. **PIEL ÚNICA — Notion RETIRADA de la app** (pedido de Diego): `data-piel`
     se fija en `'inst'`, se eliminaron `pielToggle`, el botón 🎨 y la entrada
     de la hoja «Más». El CSS de la piel Notion sigue en el index como base de
     tokens: para volver a ofrecer las dos basta reponer el alternador y leer
     `localStorage.RCE_PIEL`. Guardia `checks/piel.js` reescrita.
- **v5.3 · MASCOTA SELECCIONABLE + IDENTIDAD MÁS PRESENTE (ago-2026, cohete
  v5.3-mascota).** Pedido de Diego: «es 1 o la otra», con **Servi por
  defecto**.
  - `html[data-masc]` («servi» | «persona») decide cuál se ve; se guarda en
    `localStorage.rce_mascota` y se aplica ANTES del primer pintado (en
    `window.onload`, para que no parpadee). Las dos viven dentro de `#tutBtn`
    (clases `.masc-servi` / `.masc-persona`), y lo mismo en el globo del
    recorrido y en la pantalla de carga. Servi va quieto; la persona flota.
  - Se cambia con el botón **🤖/🧑** de la barra (junto a 🎨, ambos en una
    fila) o desde la hoja «Más» del móvil.
  - **Marca de agua PROTAGÓNICA**: `.tc-wrap:before` pasó a `position:fixed`
    centrada en pantalla (`min(760px,64vw)`), opacidad .06 (.09 en piel
    institucional). Antes iba chica y pegada a la derecha.
  - **Logo** del encabezado 34 → **50 px** (38 en móvil); **reloj** a 1,22rem
    en blanco y **fecha** a .98rem/38 px de alto.
  - Guardia: bloque v5.3 en `checks/tutorial.js` (incluye identidad visual).
- **v5.2 · SERVI + FIJACIÓN DEL TOT LIBRE (ago-2026, cohete v5.2-servi).**
  1. **Servi U, el ventilador de la unidad**: segunda mascota. En v5.6 el SVG
     dibujado se reemplazó por **las ilustraciones de Diego** (llegaron al
     tercer intento, como archivo): dos poses PNG incrustadas en base64
     (~10 KB), SIN retocar — él pidió dejar la marca del equipo tal cual y
     llamarla **«Servi U»** (`MASC_NOMBRE`). Quedan sin usar dos poses más
     (duda y alerta) por si se necesitan. Va
     **QUIETO** (sin `tutBob`) a la izquierda del botón de la mascota, con dos
     poses: `#serviOn` (despierto) y `#serviOff` (dormido, con zZZ). **Duerme
     en turno NOCHE y tras 4 min sin actividad** (`serviEstado`, re-evaluado en
     `refrescarVista`); se oculta bajo 420 px. Sin marcas comerciales: dice
     «Servi» en vez de Servo-u y no lleva MAQUET (decisión de Diego).
  2. **La FIJACIÓN del TOT ya no se congela**: `_lockTOT` bloquea solo
     `fTOTn` (otro calibre = tubo nuevo = procedimiento); `fTOTcm` queda
     SIEMPRE editable porque el tubo se reposiciona en cualquier turno.
     Deshacer «cambio de tubo» restaura solo el número, no la fijación.
     `fillCama` ahora también bloquea el calibre heredado de la cama (antes
     quedaba editable sin declarar el cambio). Guardia: bloque v5.2 en
     `checks/via_aerea_previo.js` y de Servi en `checks/tutorial.js`.
  - CERRADO: el reporte de «no se puede intubar desde el ingreso» era un error
    de uso — el flujo funciona (confirmado por Diego, ago-2026).
- **v5.1 · LA TQT SE DECIDE ANTES DE LA TERAPIA VENTILATORIA (ago-2026,
  cohete v5.1-tqt).** Pedido de Diego: el día de la TQT había que llenar los
  parámetros DOS veces (el módulo de arriba y el «Queda con»). Ahora el bloque
  🔪 Traqueostomía va **primero** dentro de la sección y, al marcar «Ocurrió
  TQT este turno», `_gateVentPorTqt()` oculta `#dVentBloque` (encabezado con
  soporte/modo + `paramsBox`) y deja un aviso de dónde quedó registrada la
  ventilación. Lo replicado del turno anterior NO se borra: se guarda como
  estado previo, solo deja de pedirse (coherente con el texto de v4.6, que ya
  omitía el previo en la TQT). El gate se re-evalúa en `updateVAUI` y en
  `fillForm`, y si la vía aérea deja de admitir TQT el módulo reaparece
  aunque el check siga marcado. Guardia: bloque v5.1 en
  `checks/via_aerea_previo.js`.
- **RESETEO PARA EL INICIO REAL — v5.0 (ago-2026, cohete v5.0-reinicio).**
  Diego DESCARTÓ migrar de cuenta: se queda en su planilla y la deja en cero.
  `mantenimiento.gs` trae dos funciones, a propósito separadas:
  `resetearBaseDeDatos()` = SIMULACRO (informa filas por hoja, no toca nada) y
  `resetearBaseDeDatosCONFIRMAR()` = borrado real. El borrado **respalda
  primero** (`backupDiario`) y si el respaldo falla CANCELA (todo o nada);
  al final limpia caché, re-siembra camas libres y deja constancia en
  AUDIT_LOG (`RESETEO_INICIAL`).
  - VACÍA (`_RESET_VACIAR`): EVOLUCIONES, EVOLUCIONES_ARCHIVO, PROCEDIMIENTOS,
    TIMELINE, ENTREGAS_TURNO, ARCHIVO_PACIENTES, REINTUBACIONES, **VENTILADORES**
    (decisión de Diego: carga el stock real), MOVIMIENTOS_VM, FALLAS_VM,
    ESTADISTICAS_REM, TURNOS, AUDIT_LOG, IMPORTAR.
  - CONSERVA (`_RESET_CONSERVAR`): CONFIG, CATALOGOS, CAT_MATRICES,
    KINESIOLOGOS, INDICADORES_HISTORICO (serie de Manuel).
  - Guardia `checks/reset.js`: el simulacro no toca nada, sin respaldo no
    borra, encabezados intactos, idempotente y **toda hoja del esquema
    clasificada** (si se agrega una hoja nueva y no se clasifica, falla).
  - OJO: el esquema define `ENTREGAS_TURNO` DOS VECES (líneas ~304 y ~375);
    la segunda pisa a la primera. Revisar cuál es la buena antes de tocarla.
- **MIGRACIÓN AL CORREO DE KINESIOLOGÍA — DESCARTADA (ago-2026)**: Diego
  decidió quedarse en su cuenta. El paquete y la guía siguen sirviendo si
  algún día se retoma.
- **(histórico) MIGRACIÓN AL CORREO DE KINESIOLOGÍA**:
  hacerla JUNTO con la limpieza pre-1-ago (sin datos que migrar): desde la
  cuenta de la unidad crear planilla nueva → Apps Script → pegar los 9
  archivos + manifiesto → `crearORepararEstructura()` → autorizar →
  implementar como app web (nueva URL /exec para el equipo) → cargar
  ventiladores reales → `instalarTriggerBackup()`. Las carpetas de Drive
  (respaldos, documentos, fotos de fallas) se auto-crean bajo la cuenta
  nueva. La implementación vieja de Diego no se traslada: se avisa la URL
  nueva.
- **ANTES DEL 1-AGO (pedido de Diego, jul-2026)**: (1) LIMPIAR todos los
  archivados y los pacientes actuales — son datos INVENTADOS de la marcha
  blanca; el período de prueba real parte de cero. (2) Ordenar la hoja
  VENTILADORES dejando SOLO los equipos que realmente existen en la unidad.
  (3) Evaluar un TUTORIAL anclado a la página principal (idea aprobada en
  concepto; proponer mockup antes de código).
- **Réplicas por turno** (reglas ganadas a punta de bugs, jul-2026):
  los PROCEDIMIENTOS son del turno — la réplica parte SIEMPRE con la lista
  manual vacía (el PROC_JSON guardado une manuales+automáticos; arrastrarlo
  duplicaba INGRESO/IMT y sumaba doble en estadística). TERAPIA FÍSICA
  (KTM/IMT/EMS) se replica **DÍA→DÍA**: de noche el bloque va oculto por el
  gate y parte LIMPIO (si replicara se guardaban sesiones IMT fantasma que
  nadie ve); el servidor adjunta `_PREVIA_DIA` en obtenerEvolucionPrevia y
  el cliente usa esa fila para el bloque (`_tf` en fillFormReplica).
  Guardias: BUG 4 y BUG 5 en `checks/regresion_ui.js`.
  MEJORA EVENTUAL (pedir confirmación a Diego si surge la necesidad):
  permitir anotar IMT/EMS nocturno — hoy es «jamás», pero él anticipa que
  podría necesitarse; sería mostrar el bloque de noche desmarcado.
- **Eventos rápidos + reloj de dispositivos** (jul-2026): botón ➕ en la
  fila del Registro Diario y en la tarjeta de cama abre un popover (estilo
  lista de Sheets) para anotar DESPUÉS de evolucionar: procedimiento del
  catálogo (exige evolución guardada; suma a PROC_JSON y PROCEDIMIENTOS
  como `TIPO_PROC:'anexo'`), cambio de HME/HEPA/sonda (resetea el reloj
  con la FECHA EFECTIVA: turno Noche fecha al día siguiente), resultado de
  cultivo (sin sugerir aislamiento) y otro. Nada toca el TEXTO: va a
  timeline + estadística. Cualquier colega firma (select del roster).
  Reloj: parte al conectar VM con `DISP_CONFIRMADO=false`; franja «✓
  Aceptar» en el panel corrobora (o se ajustan las fechas y se guarda).
  `svc_eventos.gs` (API `ANEXAR_EVENTO`/`CONFIRMAR_DISPOSITIVOS`) +
  guardias `checks/eventos.js` (servicio) y `checks/eventos_ui.js` (UI).
- **Firma en texto clínico** (jul-2026): «Klgo./Klga. Nombre Apellido» —
  cliente `Turnos.firmaTexto()` (ROSTER con campo `t`), servidor
  `_firmaTextoClinico()` (hoja KINESIOLOGOS, columna TRATAMIENTO nueva;
  llenar «Klga.» para las colegas tras reparar estructura).
- **Estadísticas**: centinelas protagonistas — `indBox` al tope de la
  pestaña, desplegado y auto-calculado (año en curso) al entrar; REM y
  auditoría quedan como secundarios (son para jefatura).
- **Cuff y presión transtraqueal** (jul-2026): el cuff se verifica **1 vez
  por turno** (protocolo de la unidad) con chips de UN TOQUE
  (`✓ En rango · ⚠ Ajusté · ○ Desinflado`) que solo aparecen con VA
  artificial; el número se pide SOLO al ajustar (Diego: «que no agregue más
  roce a evolucionar»). No se replica: heredarlo daría por hecha una
  medición que nadie hizo. Columnas `VENT_CUFF_EST`/`VENT_CUFF_CMH2O`;
  rango en CONFIG (`CUFF_MIN`/`CUFF_MAX`, IDSA 20-30). Indicador nuevo en el
  tablero: adherencia = verificados/turnos con VA artificial (los
  «desinflado» salen del denominador: con válvula de fonación no
  corresponde medir). **`EVAL_T_PMANT_VA` NO es cuff**: es la presión
  transtraqueal con válvula de fonación (permeabilidad de vía aérea /
  cánula sobredimensionada); semáforo con cortes `PTT_OK`=10 y
  `PTT_ALERTA`=12 en CONFIG — Diego los revisará contra el protocolo de la
  unidad (literatura: ≤10 permeable; 86% de tolerancia con ≤9, 93% con ≤5).
- **REM 28**: `svc_rem.gs` agrega los totales; falta el formulario oficial
  de estadística (Diego lo enviará) para mapear la salida celda a celda.
- **Motor de texto**: `TEXTO_AUTO` vs `TEXTO_MANUAL` se guardan por turno;
  tras semanas de uso, comparar y refinar el motor con los patrones de
  edición reales.
- **Versión móvil**: LISTA (jul-2026): barra inferior + hoja «Más», acordeón
  en evolución, web instalable; guardia `checks/movil.js`. Pulir con feedback
  de uso real del equipo.
- **Tablero de indicadores centinela** (jul-2026): en Estadísticas; fracaso
  de extubación ≤48 h (precoz <24 h / tardío 24-48 h, meta <20%),
  autoextubaciones/100 días-VM (1-2), fuera de protocolo (<25%) con motivos
  por turno, PVE/100 pac-día, mediana VM pre-TQT, reingresos por RUT,
  mortalidad SIN ajuste (el ajuste por APACHE II se hace fuera, cruzado por
  RUT, anonimizado). `svc_indicadores.gs` + guardia `checks/indicadores.js`.
- **APACHE II — CERRADO (jul-2026, cohete v4.1-apache).** Decisión de Diego:
  «lo robaremos de la evolución médica; agrégalo al egreso como opción si no
  se pudo anotar antes». Campo opcional 0-71 junto a Charlson (datos del
  paciente); viaja TRANSITORIO como PAC_APACHE2 (patrón PAC_RUT — NO es
  columna de EVOLUCIONES) y persiste en CAMAS_ESTADO.APACHE2 →
  ARCHIVO_PACIENTES.APACHE2 al egresar. El egreso lo ofrece SOLO si está
  vacío (si existe, lo informa); el valor de la cama manda sobre el tardío.
  `_apacheNorm` en svc_camas: entero 0-71 o vacío (inválido → vacío, jamás
  basura). Exigió `crearORepararEstructura()`. Guardia: `checks/apache.js`.
- **PAQUETE v4.2 — APLICADO (jul-2026, cohete v4.2-clinico).** Decisiones de
  Diego sobre los hallazgos de la simulación (EVOLUCIONES pasa a **328 col**;
  exige `crearORepararEstructura()`). Guardia: `checks/v42.js`.
  1. A1 CORREGIDO: `DIAS_VM_TOTAL`/`DIAS_VA_TOTAL` del archivo se DERIVAN de las
     evoluciones del episodio (días calendario distintos con VM / con TOT-TQT);
     el contador del censo solo gana si es mayor (egresa ventilado).
  2. A3 CORREGIDO: `EXTUBACION_OK`/`REINTUBACION` se derivan del episodio
     (extubación programada sin reintubación / alguna reintubación). El egreso
     puede forzarlos si los envía.
  3. **A2 — «sin condiciones de PVE» JAMÁS es extubación** (regla dura): salió
     de los tipos de extubación y ahora es «no se realizó PVE» **con razón
     obligatoria de catálogo** (`PVE_SC_RAZON` + `PVE_SC_DET`). La extubación
     sin PVE se declara aparte (`cExtSinPve`) y solo entonces se elige tipo
     (sin protocolo / autoextubación / accidental). Indicadores: `sin_condiciones`
     se ignora siempre; una extubación con <24 h de VM se registra como «sin
     protocolo» con motivo «≤ 24 h de VM». **AVISAR A MANUEL**: su serie
     histórica contaba `sin_condiciones` como programada — hay que recalcular.
  4. A4 SIN CAMBIO (decisión de Diego): PVE superada ⇒ extubación automática.
  5. Módulo «TERAPIA FÍSICA» renombrado a **REHABILITACIÓN**; dentro, uso de
     **válvula de fonación** (minutos + tolerancia + observación, gate TQT →
     `VFON_*`). Además es MODO ventilatorio de TQT en Oxigenoterapia **y en
     Ambiente** (TQT ahora admite soporte Ambiente). Tubo T/HME aceptan FiO2.
  6. **GSA** opcional (casilla que despliega, patrón SmartEvo): pH, PaO2, PaCO2,
     HCO3, EB, lactato, SaO2, FiO2 + hora; interpreta el trastorno ácido-base y
     calcula PaFi (rellena `r_pafi` si está vacío). No se replica.
  7. **DESVINCULACIÓN de VM (TQT)** en Terapia ventilatoria, después de la
     terapia: hora + a qué queda + motivo, casilla de reconexión con hora y
     **delta de horas** (cruza medianoche). Genera hito `DESVINCULACIÓN`, va a
     la entrega de turno, a la Hoja UCI y a indicadores (`desvinculaciones`,
     `desvincReconexiones`, `desvincHorasTotal`, `desvincMedianaHoras`).
     Anulable como evento (`desvinc`).
  Trampa reconfirmada: `fPVEval` es hidden ⇒ `form.reset()` NO lo limpia (lo
  limpia abrirPanel); en arneses hay que vaciarlo antes de togglear.
- **v4.3 · ESTADO PREVIO → EVENTO → ESTADO POSTERIOR (jul-2026, cohete
  v4.3-viaaerea).** REGLA CLÍNICA DURA pedida por Diego: un procedimiento que
  cambia la vía aérea **jamás pisa la Terapia ventilatoria de arriba** —
  describir cómo estaba el paciente para ser intubado es parte esencial del
  registro. El bloque superior queda como PREVIO y el evento despliega su
  propio panel «Queda con» (VA + soporte + modo + N° tubo/fijación +
  VT/FR/PEEP/FiO2/SpO2 + hora). Aplica a INTUBACIÓN y TQT (extubación y
  decanulación ya lo tenían con «Soporte PE» / «Queda con»).
  - `hIntub()` YA NO cambia `fVA`/`fSop` (antes sí: era el error).
  - El **soporte previo se deduce** (`_sopPrevioAuto`): VNI / CNAF /
    Naricera-NRC / Ambiente. `fIntubSopPrevio` pasó a hidden.
  - Columnas nuevas (EVOLUCIONES **343**): `INTUB_VA_PREVIA`,
    `INTUB_MODO_PREVIO`, `INTUB_VA_POST`, `INTUB_SOP_POST`, `INTUB_MODO_POST`,
    `INTUB_TOT_N/CM`, `INTUB_VT/FR/PEEP/FIO2/SPO2`, `TQT_SOP_POST`,
    `TQT_MODO_POST`, `TQT_PARAMS`.
  - **C1 CERRADO**: `_syncCamaDesdeEvolucion` sincroniza la cama con el estado
    FINAL (vía aérea, soporte, modo, N° de tubo y fechas de inicio), y
    `DIAS_VM`/`DIAS_VA` del turno se calculan con el final (un turno que
    intuba cuenta como día de VM). Indicadores idem (`VENT_SOPORTE_FINAL`).
  - Texto en orden clínico: cómo estaba → «Previo en VNI, paciente requiere
    intubación orotraqueal a las 02:10 hrs…» → «Queda con TOT N° 8.0 fijado a
    22 cm, conectado a VM en modo ACVC. Vt 400 ml…».
  - `_lcIni` (cliente y servidor) baja SOLO la inicial y **respeta siglas**
    (VNI, CNAF, NRC no se convierten en «vNI»).
  - Guardia: `checks/via_aerea_previo.js`; BUG 6 de `regresion_ui.js`
    actualizado a la regla nueva.
- **v4.4 · MÓDULO COMPLETO EN EL EVENTO + EVENTOS NO DERIVABLES (jul-2026,
  cohete v4.4-modulo).** EVOLUCIONES **359 columnas**.
  1. El panel «Queda con» de la intubación despliega el **módulo ventilatorio
     COMPLETO** (Ppl, Pmedia, AutoPEEP, flujo, Ti, PaFi + derivados vol.min,
     I:E, DP, Cest, ml/kg). `renderParams(o)` y `calcResp(el)` quedaron
     PARAMETRIZADOS por prefijo: bloque del turno `r_`/`l_`, panel posterior
     `pi_`/`pl_` (el prefijo se deduce del input que dispara el cálculo).
     Columnas `INTUB_PMAX/PPL/PMEDIA/AUTOPEEP/PS/PINSP/FLUJO/TI/PAFI`.
  2. **Los dispositivos reaparecen** al quedar en VM: `_gateDispositivos()`
     mira el estado FINAL. TRAMPA PAGADA: refrescar el gate llamando a
     `renderParams()` completo BORRABA los parámetros previos de arriba (el
     innerHTML se reconstruye) — por eso el gate vive en su propia función.
  3. **FilmArray** sumado a las técnicas de cultivo (`name="mtest"`).
  4. **Procedimientos no derivables** = casillas de un toque: traslado a
     imagenología, traslado a pabellón, asistencia en procedimiento médico y
     **RCP con n° de ciclos + hora + detalle** (`PROC_IMAGEN`, `PROC_PABELLON`,
     `PROC_ASIST_MED`, `PROC_RCP`, `PROC_RCP_CICLOS/HORA/DET`). Son eventos del
     día: NO se arrastran. El RCP va al texto, al timeline y **a la entrega de
     turno** (también pabellón e imagenología). EMS y educación al usuario
     SALIERON de la lista manual: ya se derivan de sus casillas
     (`cEMS`, `cEduReal` → «EDUCACIÓN A USUARIO/FAMILIA»).
  Guardia: `checks/via_aerea_previo.js` (extendida).
- **v4.5 · MÓDULO COMPLETO EN TODAS LAS TRANSICIONES (jul-2026, cohete
  v4.5-transiciones).** EVOLUCIONES **379 columnas**.
  - **Reintubación**: los 3 juegos de campos en texto libre (sufijos N1/N2/T)
    se reemplazaron por UN panel «Queda con» (`dReintubQueda`, prefijo `pr_`)
    que se **mueve por DOM** a la rama activa (`_panelReintub(destinoId)`).
    Columnas `REINTUB_SOP_POST` + VT/FR/PEEP/FIO2/SPO2/PMAX/PPL/AUTOPEEP/PS/PAFI.
  - **TQT**: el campo de parámetros en texto libre pasó a módulo completo
    (`pt_`), con columnas TQT_VT/FR/PEEP/FIO2/SPO2/PMAX/PPL/PS/PAFI, y el texto
    narra «Queda conectado a VM en modo …» (cliente y servidor).
  - `renderParams(o)` conoce los 3 paneles posteriores por prefijo
    (`pi_`/`pr_`/`pt_`); `calcResp(el)` deduce el suyo del input.
  - `_paramsTxt(P,L)` arma el resumen legible (incluye derivados) y lo usan
    intubación, reintubación y TQT.
  - BUG DE TEXTO CORREGIDO: `_vmReintTxt()` describía el equipo de la
    reintubación leyendo los parámetros de ARRIBA (estado previo) y quedaba
    DUPLICADO con el panel nuevo → función eliminada.
  - Orden clínico en el texto: la reintubación también se narra DESPUÉS del
    bloque ventilatorio (como la intubación).
  - Extubación y decanulación conservan sus paneles (post no invasivo, ya
    tenían parámetros por modo).
  - `TEXTOS_MUESTRARIO.md`: los 26 textos de la simulación, para revisión.
- **v4.6 · NARRATIVA DE TRANSICIONES + PULIDOS (jul-2026, cohete
  v4.6-narrativa).** Decisiones de Diego tras revisar los textos:
  - **TQT es evento, no estado** (`cTqtO`/`TQT_OCURRIO`): con la VA en TOT se
    muestra `dTqtSec`; el panel «Queda con» suma cánula (`poTqtN`/`poTqtTipo`).
    El texto OMITE el estado ventilatorio previo (a diferencia de
    intubación/extubación/decanulación, donde el previo importa): «Tras N días
    de VM, se realiza traqueostomía … con cánula N° X …, queda en VM/HME».
    TRAMPA: `_podarEventosPayload` consideraba activo el evento TQT solo con
    `fVA==='TQT'` — con la regla del previo la VA sigue en TOT y podaba
    `TQT_OCURRIO` (el indicador de TQT daba 0). Corregido: TOT o TQT.
  - **Decanulación con racha de válvula**: `_VFON_HORAS` transitorio (12 h por
    turno consecutivo con válvula de fonación; servidor lo adjunta en
    `obtenerEvolucionPrevia` y lo recalcula al guardar con `DECAN_OCURRIO`;
    cliente `window._vfonHoras`). Texto: «Cumple ~X h con válvula de fonación,
    por lo que se realiza decanulación…» («registra tolerancia por turnos»).
  - **UMA negativa registrable**: opción `(-)` («sin uso de musculaturas
    accesorias, evaluado») — distinta de no registrado.
  - **Sin preselecciones**: `fTOTn`/`fTQTn` parten en «--» y `fTOTcm` en
    placeholder (antes 8.0/22 preseleccionados = D3). Para que la réplica no
    quede vacía, `fillCama` baja el tubo/cánula VIGENTE de la cama
    (`TOT_NUMERO`/`TOT_CM_LABIO`/`TQT_CALIBRE`/`TQT_TIPO`); columna nueva
    `TQT_CALIBRE` en CAMAS_ESTADO (al final) sincronizada desde
    `VENT_TQT_CALIBRE`. `EVAL_FECHA` usa la fecha del turno (D4).
  - **Pulidos de redacción** (cliente y servidor a la par): «fallido por …»
    (antes «desde lo»), razones de KTM narradas natural («por ingreso
    reciente», «por falta de equipo o tiempo disponible»), espacio en
    «GCS X (O:…», cláusula de no-PVE al FINAL de la frase de VMI, «Parámetros:»
    en vez de «TV:», KTM sin «nivel ?», PaFiO2 en ASCII en el texto del cliente
    (la guardia v42 asserta la grafía).
- **SIMULACIÓN E2E (jul-2026)** — arnés `build/sim/`: cliente real (index en
  Chromium) + servidor real (.gs en Node, hojas en memoria, reloj simulado
  `SIM.fecha`); `node build/sim/sim_e2e.js` corre 8 pacientes ingreso→egreso.
  Hallazgos en `INFORME_SIMULACION.md` (13, PENDIENTES DE DECISIÓN de Diego);
  los graves: DIAS_VM_TOTAL/DIAS_VA_TOTAL=0 en ARCHIVO si no egresa ventilado
  (A1), doble semántica de `sin_condiciones` formulario vs indicadores/Manuel
  (A2), EXTUBACION_OK/REINTUBACION del archivo siempre false (A3), PVE
  superada fuerza extubación (A4), modo «Válvula de fonación» inexistente
  (B1), Tubo T/HME sin FiO2 (B2), la cama no refleja el estado *_FINAL tras
  extubar/decanular (C1), TOT 8.0/22 preseleccionados (D3), EVAL_FECHA en UTC
  real (D4). **A1, A2, A3, B1, B2 y B3 ya CORREGIDOS en v4.2**; quedan
  PENDIENTES: D1-D5 (pulidos de texto y formulario) y A4 cerrado sin cambio.
  **C1 CERRADO en v4.3** junto con la regla de estado previo → posterior.
- **PAQUETE v4 — APLICADO (jul-2026, cohete v4.0-paquete).** Lo que quedó:
  1. BUG ingreso Natural→IOT mismo turno CORREGIDO: el gate del ingreso ya
     no oculta `dIntubSec` (solo reintub/ext/decan/tqt); texto cliente con
     «Previo en …» (paridad con servidor); `_autoProcs` registra INGRESO +
     INTUBACIÓN. Guardia: BUG 6 en `checks/regresion_ui.js` (ojo: el arnés
     arrastra contadores VM entre tests — resetear `_vmHistFlag` etc.).
  2. HISTORIAL: pestañas **Resumen (inicial) → Hoja UCI**; Seguimiento
     eliminado de la vista pero su diseño vive en `tlImprimir()` (#tlPrint +
     `@media print`, botón 🖨️ — ventana de impresión del navegador, permite
     guardar PDF). Modal `#tlp` a PANTALLA COMPLETA (overrides solo en #tlp,
     NO en `.tlmodal`: la clase la comparten ~12 modales) y cierra SOLO con
     la X (ni backdrop ni Escape). Resumen con evoluciones PLEGADAS
     (`<details class="tlr-fold">`, solo la última open; cabecera fecha +
     turno + fase + firma). Toggle «tendencia por día» eliminado.
     Guardia: bloque v4 en `checks/hoja_uci.js`.
  3. REGISTRO DIARIO: ➕ junto al nombre del paciente (celda `.tc-n`); el
     popover elige turno Día/Noche (`evSetTurno`, preselección por SHIFT) y
     el motivo queda a la vista. Guardia: `checks/eventos_ui.js`.
  4. ESTADÍSTICAS en orden Indicadores → General → **Tabla dinámica** → REM
     → Control de calidad. Pivot 100% vanilla: servidor `datosPivot()` en
     svc_stats.gs (LISTA BLANCA sin nombre/RUT/PATIENT_ID, tope 2.500,
     MES derivado) + API `GET_PIVOT`; cliente pivCargar/pivRender
     (conteo/suma/promedio, coma decimal, límite 80×32). Guardia:
     `checks/pivot.js`.
  5. VENTILADORES: fallas por equipo — `registrarFallaVM`/`obtenerFallasVM`
     en svc_equipos.gs (descripción OBLIGATORIA, foto opcional base64→Drive
     TODO-O-NADA, mime validado en servidor, deja ESTADO='Con falla'), hoja
     FALLAS_VM + seed `FALLAS_FOTOS_FOLDER` (la carpeta se crea sola al
     primer uso y persiste su ID; el scope Drive YA estaba en
     appsscript.json ⇒ no exigió re-autorización). Foto comprimida en
     cliente (canvas 1280 px JPEG 0,8). CAMAS: tag `.vmtag` del ventilador
     asignado (cruce en servidor en obtenerTodasLasCamas, una sola lectura),
     rojo si «Con falla», clic → pestaña Ventiladores. Guardia:
     `checks/fallas_vm.js`.
  DECISIONES POR DEFECTO (avisadas a Diego, puede pedir cambio): impresión =
  ventana del navegador (sirve como PDF); fotos de fallas en carpeta Drive
  auto-creada del dueño, sin compartir público; sin migración de registros
  históricos del bug de vía aérea (eran datos de prueba).
- **MANUEL FUENTES = GESTOR DEL CAMBIO (ago-2026)**: Diego lo incorporó con
  autorización de edición y el repositorio compartido. Mitiga la dependencia
  de una sola persona (hallazgo de la auditoría). Puede correr respaldos,
  cierre anual y pegados. La identidad real (AUTH_DEV_MODE=FALSE) sigue
  «para luego», sin fecha.
- **En el tintero** (iniciativa de Klgo. Manuel Fuentes, coordinar y sumar):
  sembrar INDICADORES_HISTORICO con su tabla mensual 2025-2026 (solo
  agregados) cuando la envíe, y la exportación anonimizada paciente-día
  para su pipeline de análisis (sin nombre ni RUT).
- **Stock de cánulas TQT** (aprobado en concepto, NO implementar aún):
  descuento automático por número+tipo al guardar TQT instalada o cambio de
  cánula (paciente que llega traqueostomizado NO descuenta), libro de
  movimientos + reposición manual + alerta de stock bajo, patrón del módulo
  de ventiladores. Falta que Diego mande: inventario actual, si el cambio
  puede variar de calibre, flujo de reposición y umbrales de alerta.
  Mockup antes de código.
- Privacidad: datos clínicos reales NO salen a APIs externas sin
  anonimización + aprobación institucional (Ley 19.628).

- **v5.59 · LA HOJA DIARIA CON SUS DOS CARAS (14-ago-2026, cohete
  v5.59-hoja2caras; SOLO index — NO exige `crearORepararEstructura()`).**
  Ronda de terreno de Diego tras publicar él mismo la v5.58.
  - **«VT AJUSTADO A TALLA»**: el título largo del volumen tidal partía la
    fila y desfasaba el bloque. Abreviado, medido en la guardia.
  - **La fecha de cambio de cada dispositivo, impresa**: junto a la etiqueta
    va la fecha que se le ESCRIBE al dispositivo nuevo («hoy en la noche
    cambian los HME del 13 y se les pone fecha del 15»). La cuenta es LA MISMA
    de `_flEstado`/`estadoDispositivos` (cambio = etiqueta + frecuencia) — se
    reusó, no se re-escribió, para que la hoja impresa no contradiga jamás al
    modal «Cambios de esta noche» ni a la entrega. A diferencia de la hoja de
    filtros de la unidad, aquí NO se exige soporte VM: la hoja imprime la
    etiqueta siempre, y una etiqueta sin su cambio sería media verdad.
  - **El nombre largo ya no parte la línea**: la letra baja por tramos (11 →
    9.5 → 8.5 → 7.5pt) hasta caber. La guardia lo mide con un nombre de 50
    caracteres, no lo supone.
  - ⏪ **LA CARILLA 2 VUELVE A LA TANDA DEL DÍA** («me gustaría incluir la
    parte posterior de la hoja que ocupa mi unidad»— revierte el «solo
    carilla 1» de la v5.51). Es la RK_PG2 de siempre (MRC-ss, FSS-ICU,
    protocolo de weaning/PVE, del docx v5.27) más lo nuevo: **la última
    medición de MRC y FSS-ICU impresa con su fecha** («44/60 (10-08)»),
    desde ULT_MRC/ULT_FSS de la cama. Sin medición: «—», nunca un número
    inventado. Toast: «N pacientes × 2 carillas».
  - 🪤 Las carillas 2 CORRIERON LOS ÍNDICES de la guardia
    (`hoja_registro_dia.js`): página [1] pasó a ser el reverso de la cama 4 y
    ocho asserts quedaron mirando la página equivocada. El arreglo bueno no
    fue re-numerar sino FILTRAR (solo carillas con «NOMBRE DE PACIENTE»):
    los bloques son por PACIENTE, no por página. Bloque 12 nuevo con los
    cuatro pedidos. Batería: **75 verdes**.

- 📮 **LAS SUGERENCIAS DEL EQUIPO, AUDITADAS CONTRA EL CÓDIGO (14-ago-2026).**
  Diego pegó las 24 filas del buzón (19 únicas; firman MCC, SOG, AWE, CMF y
  DMV). Veredicto verificado, no supuesto:
  - **Ya resueltas (6)**: motivo de KTM obligatorio (v5.46) · el ciclo de los
    dispositivos (rehecho el 10-ago) · días de VM/VAA «desfasados» (convención
    día 0 = conexión, BUDA, v5.35-42) · el texto editado que se refrescaba al
    guardar (4-ago) · estadía 0 con VM 1 (era pre-tramos, resellado corrido) ·
    **«mostrar qué SAS tuvo y no la meta» (AWE) = la v5.57 tal cual** — el
    terreno pidió lo mismo que Diego, validación independiente del cambio.
  - 🔴 **DOS RAÍCES REALES CONFIRMADAS**, ambas de la partición al archivo:
    (1) `obtenerEvosDelDia` lee SOLO la hoja viva ⇒ **el registro retrospectivo
    pierde a los egresados** (MCC: cama 7 estaba el 2-ago, egresó el 3, y
    desapareció del registro del 2). (2) La estadística tampoco los ve (la
    trampa documentada de `obtenerStats`) ⇒ **dos reportes de KTM marcada que
    «no aparece»** (2-ago y 11-ago). No se pierde ningún dato: se deja de
    MOSTRAR. Arreglo candidato: leer también EVOLUCIONES_ARCHIVO cuando la
    fecha consultada es pasada.
  - **Familia del punto 9 del brainstorm**: «al modificar los dispositivos
    pide de nuevo la PVE» (AWE) — otro caso de los botones que se desmarcan al
    reabrir. Se suma al PRD de ese punto.
  - **Candidatos nuevos**: checkbox «tiene un solo apellido» (MCC) · DVE en
    neuro (CMF — falta definición clínica: ¿presencia, altura, débito?) ·
    pendientes al texto de la evolución (AWE — hoy van SOLO a la entrega, por
    diseño; decidir si pertenecen al texto clínico) · procedimientos
    post-egreso (MCC — toca episodio cerrado y estadística, regla de Diego) ·
    revisar el cálculo de PaFi vs GSA (AWE — reproducir primero).
  - **Seguridad (AWE, 4 sugerencias)**: usuario/contraseña EXISTE completo
    detrás de `LOGIN_UI_ACTIVO` (encenderlo es decisión, no desarrollo) · el
    CSV «para evitar la nube» no la evita (los datos viven en Sheets; respaldo
    diario y archivo anual ya existen) · data masking: el RUT ya jamás sale en
    REM/tablero/exportaciones y el episodio viaja por PATIENT_ID · `.env` no
    aplica a Apps Script y no hay credenciales en el código.

## v5.60-dispositivos (14-ago-2026) — cada dispositivo sigue a lo que le da sentido

- 🛡️ **HEPA FIJO EN PB Y AVEA** (hallazgo de Diego: «no ocupan HEPA
  intercambiable cada 3 días — se mantiene desde su instalación»). Sus tres
  respuestas de borde: la fecha de instalación se muestra como referencia sin
  cambio · la Vela SÍ sigue con el ciclo · la cama sin ventilador asignado no
  aplica HEPA («podría ser HME si está con TQT o tubo a HME, y con vía aérea
  artificial podría tener Trach Care»).
- **La regla quedó en UNA función por lado**: `_hepaFijoEquipo` (servidor en
  `svc_eventos.gs`, espejo en el index) decide por PREFIJO del nombre del
  ventilador contra **CONFIG `HEPA_FIJO_EQUIPOS`** (por defecto `PB,Avea` —
  no hace falta crear la fila; si Diego la crea, manda la suya, editable sin
  código como las frecuencias). El ventilador de la cama lo resuelve
  `_ventNombreDeCama` (memo: UNA lectura de VENTILADORES por ejecución,
  mismo criterio del censo — categoría VM, ubicado en CAMA).
- **Y cada dispositivo dejó de colgar del soporte VM**: HEPA = del
  VENTILADOR (solo VM con equipo asignado; fijo ⇒ referencia sin ciclo) ·
  HME = del CIRCUITO (VM sin humidificación activa, o respirando por HME —
  modo HME con TOT/TQT aunque no haya VM) · Trach Care = de la VÍA AÉREA
  artificial (TOT/TQT, esté o no en VM — el decanulando a CTAF ahora SÍ
  aparece en la ronda y en la entrega; antes salía de todos los radares al
  salir de VM). Consumidores tocados: `estadoDispositivos` + ronda nocturna,
  entrega de turno, hoja de control de filtros (celda «FIJA (del equipo)» y
  leyenda), hoja diaria impresa («→ fija (no se cambia)»), chips del
  formulario, tarjeta Dispositivos visible también con TQT/tubo a HME sin VM,
  y el sync al salir de VM (el Trach Care sobrevive si queda TOT/TQT, el HME
  si queda a modo HME, el HEPA se descarta siempre).
- 🪤 **EL BUG DE LA HUMIDIFICACIÓN ACTIVA** (reporte de Diego: «al instalarla
  no borra la fecha del HME y sigue manteniendo la fecha de cambio»; su
  «cambio de hepa» del final era el HME). La causa fue ESTADO REDUNDANTE: la
  humidificación vive en un checkbox (`VENT_H_ACTIVA`) y en una fecha
  (`DISP_HUMID_FECHA`), y el retiro del HME solo escuchaba al checkbox —
  fechar sin marcar dejaba el filtro retirado pidiendo cambio. Arreglo por
  los dos lados: en el cliente, escribir la fecha marca el checkbox (y
  borrarla lo desmarca — `humidFechaManual`); en el servidor, `humidFinal`
  obedece a CUALQUIERA de los dos, y desmarcarla con fecha vacía la retira
  DE VERDAD (antes `val('')` la resucitaba desde el episodio). La Hoja UCI
  tampoco muestra ya reloj de HME en turnos con humidificación activa.
- **Guardia nueva `dispositivos_reglas.js`** (verificada por mutación: 27
  fallos contra la v5.59): las reglas por dispositivo, la ronda que ignora el
  HEPA fijo, el bug de la humidificación de punta a punta (guardado real),
  extubación vs weaning por TQT, la entrega, y el espejo del cliente.
  Arneses ajustados: `eventos.js` (inventario con Vela + vía aérea en las
  camas), `disp_fecha.js` (ídem) y `entrega_ancha.js` (stubs). Batería: **76
  verdes, 0 rojas**.
- **Sin cambio de esquema**: NO hay que correr `crearORepararEstructura()`.
  Entrega calculada con `que_pegar` contra la v5.58 publicada: dominio +
  index (cohete v5.60) + servicios.
- Límite conocido y aceptado: la fila HEPA de la Hoja UCI (historial) muestra
  el ciclo también para días en que el paciente estuvo en un PB/Avea — el
  historial no guarda qué ventilador había cada día. Es lectura retrospectiva,
  no alerta; se anota por si algún día molesta.
- **v5.60b, mismo día (precisión de Diego sobre los vencidos)**: «si se cambia
  a 3 días y han pasado 5, la fecha del cambio sería la de HOY — la fecha se
  corre, no se le pone la de antes de ayer». El reloj real ya hacía lo
  correcto (el dispositivo nuevo se fecha con el día real del cambio, vía
  fecha efectiva); lo que mentía era lo MOSTRADO: la hoja diaria imprimía
  «→ cambio: 10-08» tres días después. Ahora un vencido lidera con la acción
  en los cuatro lugares: hoja diaria «→ cambiar HOY (venció el dd-mm)» ·
  chip del formulario «VENCIDO — cambiar hoy (debió el dd-mm)» · entrega
  «VENCIDO — cambiar hoy (debió el dd-mm)» · modal «VENCIDO — cambiar ESTA
  NOCHE (debió el dd-mm, hace N días)». La fecha teórica pasada queda como
  dato, nunca como plan. Sección 7 de `dispositivos_reglas.js`.
  🪤 Del arreglo salió una trampa de arnés: el bloque 12 de
  `hoja_registro_dia.js` medía las fechas de cambio sobre la tanda sembrada,
  que se imprime con el RELOJ REAL — con el tag dependiente del día, la
  guardia cambiaba de opinión según el día en que corriera. Las fechas ahora
  se miden en un render de fecha fija (11-08).

## v5.61-smartevo (15-ago-2026) — lo bueno del SmartEvo, sin sus vicios

- Diego trajo el **SmartEvoGen v10** (el generador de texto que usaba el
  equipo antes de la plataforma) y pidió comparar y «hacer algo mejor uniendo
  criterios». El diagnóstico completo quedó en la conversación; lo esencial:
  varias de sus gracias YA estaban (catálogo de contraindicaciones de KTM,
  tendencia HD, PIM/PEM con interpretación, cálculos automáticos), y sus
  vicios NO se trajeron — su «coherencia clínica» corrige datos sola con
  toast (aquí lo incoherente no se puede elegir, VMAPS), mezcla vía aérea con
  soporte, todos los días van digitados a mano, y su GCS bloquea V=1 con tubo
  (lo nuestro es 1T). Dato curioso: la frase que un colega recordaba («tose,
  moviliza y deglute») NO está en el v10 — dice «Secreciones: No se
  observan» — pero el concepto valía oro y se adoptó.
- **Rescate 1 · El tercer estado de secreciones** (redacción textual de
  Diego): «tose, moviliza y deglute secreciones». Valor `'auto'` en
  RESP_SECR_QTY (sin cambio de esquema), botón «tose y deglute» junto al −,
  **solo con vía aérea artificial** (TOT/TQT; si la vía deja de ser
  artificial, se desmarca y esconde solo). Marcado apaga características y
  reología (no hay nada aspirado que caracterizar). Decisión de Diego: NO
  aplicar el rescate 4 (descripciones en el GCS). Los CUATRO consumidores en
  paridad: narrativa servidor y cliente (frase en la línea KTR o sola),
  entrega de turno y Hoja UCI (traducen 'auto' a la frase, nunca la palabra
  pelada). `secreciones.js` sección 5 vigila la paridad.
- **Rescate 2 · FiO₂ como fracción se convierte sola** al salir del campo
  (0.5→50, 0,21→21, 1→100; 55 no se toca), con toast. Delegado al documento
  (los parámetros se reconstruyen con innerHTML) sobre cualquier id con
  «fio2». Solo convierte fracciones: un valor fuera de rango se sigue
  frenando al guardar — no se inventan datos.
- **Rescate 3 · La rueda del mouse no mueve números**: sobre un campo
  numérico enfocado, la rueda lo desenfoca en vez de cambiarle el valor.
- **Guardia nueva `smartevo_rescates.js`** (navegador, verificada por
  mutación): candado de vía aérea de punta a punta, apagado y reactivación de
  características, conversiones de FiO₂ y el desenfoque por rueda.
  🪤 Trampas de arnés pagadas: un `type=number` RECHAZA la asignación de
  «0,21» por script (la coma se prueba en un input de texto propio del
  arnés), y fPIM no recibe foco dentro de su `<details>` cerrado.
  Batería: **77 verdes, 0 rojas**.
- Pendientes del SmartEvo que quedaron ANOTADOS y no programados: editor
  grande para textos largos en celular (rescate 5) y Blue Dye / presión VA al
  egreso con TQT (rescate 6, amarrado al protocolo de decanulación que Diego
  aún no manda).
- Sin cambio de esquema. Entrega calculada contra la v5.58 publicada:
  dominio + index (cohete v5.61) + servicios — la v5.61 CONTIENE a la v5.59
  y la v5.60.
- 🔴 **CORRECCIÓN DE DIEGO EL MISMO DÍA (v5.61, antes de pegar)**: el candado
  del tercer estado iba AL REVÉS. «Tose, moviliza y deglute» es precisamente
  para cuando NO hay vía aérea artificial — con TOT/TQT las secreciones se
  aspiran y se ven, y ahí van cantidad y características. Su mensaje original
  («est**n**aplica solo **son** vía aérea artificial») se había leído como
  «con» siendo «sin». Invertido en el botón, en hSecrAutoVis (con TOT/TQT se
  esconde y se desmarca solo) y en las dos guardias; la narración no cambió.
  Lección para la próxima: ante un mensaje con tecleo ambiguo en una regla
  clínica, confirmar la dirección ANTES de programarla — la lógica clínica
  (¿quién puede deglutir sus secreciones? el que no tiene cuff inflado) habría
  delatado la lectura equivocada.

## v5.62-guardado (15-ago-2026) — guardar sin fricción

- Reporte de Diego desde el uso: el botón de guardado quedaba ARRIBA del
  texto (leyendo/editando el texto había que devolverse a buscarlo) y el
  cuadro de comparación del texto editado detenía cada guardado. Pidió botón
  grande abajo o al costado y «que solo guarde antes de progresar». Se
  implementó la recomendación A+1+2:
- **A · La botonera se movió AL FINAL del formulario** (después del texto) y
  sigue pegada abajo (sticky): el botón queda a la vista SIEMPRE, incluso
  leyendo o editando el texto — que era exactamente donde desaparecía, porque
  el sticky se despega al pasar su posición natural y el texto vivía después.
  El botón además creció (52px). En celular, mismo comportamiento.
- **1 · Guardar guarda AL TIRO, sin preguntar.** El cuadro de desfase de tres
  salidas (v5.34→v5.4x) SALIÓ: se guarda exactamente lo que está en pantalla
  — lo escrito a mano jamás se pierde, que era la invariante por la que ese
  cuadro nació — y el desfase texto↔formulario se avisa con un toast que NO
  bloquea (con el conteo de partes distintas y el recordatorio de 🔄
  Regenerar). Regenerar sigue pidiendo confirmación: ese SÍ destruye la
  redacción. Las cifras clínicas nunca corrieron riesgo: viven en columnas.
- **2 · Después de guardar ya no te arrastra al texto**: éxito por toast, el
  texto queda disponible arriba de la barra por si hay que copiarlo, y
  ✖ Cerrar aparece en la misma barra para pasar al siguiente paciente.
- Guardias: `texto_manual.js` REESCRITA para la regla nueva (guarda sin
  cuadro + toast de aviso + Regenerar con confirmación + geometría de la
  barra: después del texto, sticky, botón ≥50px) y `afinado.js` actualizada
  (fijaba el cuadro viejo «Ver diferencias»; ahora fija que NO vuelva).
  Batería: **77 verdes, 0 rojas**.
- Solo cambió el index (sin esquema, sin .gs). La v5.62 CONTIENE a la v5.59,
  v5.60 y v5.61.

## PR #4 de Manuel ejecutado: Modo Coordinación + episodio (21-ago-2026)

- Diego pidió revisar el repo y **ejecutar el pull request de Manuel** (a él
  se le acabaron los tokens; su documento detallado es el cuerpo del PR).
  Revisado y fusionado a `main` (merge `9da4806`), con la revisión de
  seguridad hecha antes: claves con huella SHA-256 y sal por persona en
  `PropertiesService` (nunca en CONFIG ni en la planilla) · sesiones con
  token en caché que `COORD_SALIR` borra de verdad en el servidor · la
  recuperación por correo **rechaza ANTES de tocar nada** con
  `COORD_RECUPERA_CORREO=FALSE` (la decisión de encenderla sigue siendo de
  Diego) · los apellidos reales ya no están en `mantenimiento_manuel.gs` ·
  la puerta no revela firmas ni nombres.
- 🪤 **Una roja de arnés, no de código**: `coordinacion_ui.js` nació con la
  ruta FIJA del Mac de Manuel (`/Users/manuelfuentes/…`) apuntando a un
  `build/index_cohete.html` que no viaja en el repo — en cualquier otra
  máquina moría con ERR_FILE_NOT_FOUND antes del primer assert. La misma
  clase de trampa que las 37 rutas fijas de Chromium (ago-2026). Arreglada a
  ruta relativa sobre `v2/index.html` (patrón de `coordinacion_contraste.js`)
  y subida a la rama del PR antes de fusionar. Batería tras el arreglo:
  **88 verdes, 0 rojas** (Manuel sumó 11 guardias).
- **Producción quedó documentada por Manuel en SU bitácora** (arriba):
  Versión 37 = sello 5.65-coordinacion, publicada el 20-ago con verificación
  del pegado archivo por archivo. Lo fusionado deja además pendiente de
  publicar la tanda **5.66-episodio** (sin cambio de esquema respecto de la
  V37; entrega = api + dominio + index + servicios contra `66ae8c5`).

## v5.67-candado (21-ago-2026) — el pasado tiene llave, la ronda no

- Diego compartió el **traspaso de Manuel** («Traspaso RCE-KINE», artifact).
  Dos correcciones de estado que salen de ahí: **producción es la Versión 38,
  sello 5.66-episodio** (no la V37 que decía la entrada de ayer — el traspaso
  es posterior a la bitácora del repo), y `develop` quedó como la rama de
  trabajo del equipo (rama por cambio → merge --no-ff a develop → PR a main).
  El `/exec` no se pudo medir desde esta sesión (el proxy bloquea
  script.google.com): la cifra viene del traspaso, que la midió.
- **El candado del ➕** — el único pendiente «quien programe» con la decisión
  ya tomada por Manuel (20-ago): el ➕ del Registro Diario dejaba corregir el
  pasado sin clave, y la pestaña 🔐 quedaba inútil (la V38 quitó el freno
  accidental «la cama no está ocupada» y de rebote abrió el pasado). Ahora
  `anexarEventoRapido` exige **sesión de coordinación** cuando el episodio
  está CERRADO o la fecha es PASADA; el turno de HOY sobre el paciente en
  cama sigue libre — y «hoy» incluye la noche en curso por FECHA EFECTIVA (a
  las 2 AM la ronda sigue siendo la noche de ayer: sin esto, la ronda
  nocturna habría pagado la fricción que la decisión dice evitar). El token
  (`COORD_TK`) viaja desde `evGuardar`; sin sesión, el toast dice el camino.
  El rechazo ya queda auditado por el dispatcher (`ANEXAR_EVENTO_RECHAZADO`,
  de la tanda de Manuel) y la autorización queda en la acción auditada
  («autorizado por coordinación (MCC)»). `anularEvento` NO se tocó: ya trae
  su candado mínimo y el resto es deuda declarada del PRD de procedimientos
  pasados (NO3).
- **Método aplicado tal como lo dejó escrito Manuel**: la guardia
  `candado_mas.js` se escribió PRIMERO y se vio ROJA (9 fallos) contra el
  código sin candado — y esa corrida además cazó un índice malo en el propio
  fixture. `evento_paciente.js` se parchó: sus correcciones del pasado ahora
  viajan con la llave puesta (stub del contrato `coordExigirSesion`); la
  libertad del día a día la mide `candado_mas.js` sección 1.
- 🪤 **Trampa de arnés nueva, verificada**: el eval directo declara `hoyISO`
  (de infra_fechas.gs) en el ámbito del MÓDULO de la guardia, así que
  `global.hoyISO = stub` queda SOMBREADO y las funciones eval-uadas siguen
  leyendo el reloj real — la guardia daba distinto según el día. El arreglo
  es reasignar la LIGADURA (`hoyISO = () => …`, sin `global.`) después de los
  eval. Ojo: varias guardias viejas usan solo `global.hoyISO` y no les dolió
  porque sus rutas no leían el reloj — es una bomba de tiempo conocida.
- También se arregló `coordinacion_ui.js` (ruta fija del Mac de Manuel →
  relativa, detalle en la entrada del PR #4). Batería: **89 verdes, 0
  rojas**. Entrega contra la V38 publicada (`1bccc30`): **index + servicios**.
  Sin cambio de esquema.

## v5.85-texto-propio-y-rem (30-ago-2026) — tandas A y B de los siete puntos

Diego levantó siete puntos desde el turno. Dos ya los había resuelto Manuel y se
descartaron sin tocar nada (ver abajo); de los otros cinco, se ejecutan hoy las
tandas A y B que él aprobó tras el mockup.

- **A · El texto es de quien lo escribe** (punto 1: «el texto guardado se guarda
  tal cual… en ocasiones se vuelve a hacer click y se reinicia»). CAUSA: el
  texto se regeneraba EN VIVO con cada cambio del formulario, y para decidir si
  podía hacerlo comparaba LETRA POR LETRA lo de pantalla contra lo último del
  motor. Dos fugas: (1) un turno YA GUARDADO sin marca manual volvía como
  «texto del generador» y el primer clic lo reescribía entero — ahí se perdía
  lo escrito; (2) si la edición volvía a coincidir con lo generado, el sistema
  concluía que no habías editado y retomaba el control.
  Regla nueva, sin comparaciones: **tocarlo una vez —o que el turno ya esté
  guardado— lo CONGELA**, y nada vuelve a reescribirlo (ni casillas, ni el
  guardado, ni reabrirlo mañana). Dos banderas separadas a propósito:
  `_textoManual` (lo escribió una persona, badge visible) y `_textoCongelado`
  (nadie lo regenera solo) — un guardado sin retoques tampoco puede
  reescribirse, pero marcarlo «editado a mano» sería mentir. Un panel nuevo
  vuelve a estar en vivo: congelar de más obligaría a escribir todo a mano.
  **👁️ Preview salió de la barra** («solamente existirá botón de guardar»); el
  texto está siempre a la vista y 🔄 Regenerar sigue con confirmación.
  Guardia `texto_congelado.js`, vista ROJA primero (9 fallos).
- **A · «Deterioro» en vez de «Alteración» del nivel de consciencia** (punto 5).
  Un solo lugar; las evoluciones viejas se siguen viendo por `poblar()` con su
  «(registro anterior)», el mismo trato de 'Mascarilla'→'MR'.
- **B · Conciliación del REM** (puntos 3 y 4: «la discrepancia entre REM real y
  el que genera RCE»). **No cambia NINGUNA cifra**: abre cada casilla y lista
  las filas que la componen —cama, paciente, fecha y el porqué— para ponerla al
  lado del papel. Y marca ⚠️ lo que el sistema clasificó de una forma que
  podría no ser la que espera la unidad: el egreso cuyo motivo suena a
  fallecimiento pero no dice «fallec…» (**«Óbito» cuenta como ALTA**), el que
  no tiene motivo escrito, la evaluación del día de ingreso (ya contada en
  B.2), la extubación «sin condiciones» (que por decisión de jul-2026 no cuenta
  como extubación), y los marcados ES_INGRESO cuyo episodio empezó otro mes.
  Se detallan además las asistencias de vía aérea (601171) y las PVE.
  🔒 Sin RUT: la regla del REM vale también para su conciliación, y hay assert.
  Guardia `rem_conciliacion.js` con un mes de prueba que reproduce los cinco
  casos reportados.
  🪤 Arnés: la plantilla oficial encadena una docena de métodos de rango
  (`merge`, `breakApart`, `setBorder`…) y usa constantes de estilo. Enumerarlos
  a mano dejaba la guardia rota con cada método nuevo: se resolvió con un
  `Proxy` que acepta cualquier llamada y se devuelve a sí mismo.
- **Descartados sin tocar código, porque Manuel ya los había arreglado**: los
  ingresos del REM (5.76: agosto pasó de 72 a ~59 — el arranque marcó como
  ingreso a 13 pacientes que venían de julio) y, muy probablemente, el «PVE = 3»
  (5.77: hasta esa versión Estadísticas leía SOLO la hoja viva, así que todo
  egresado desaparecía del mes con sus PVE). Queda pendiente que Diego
  confirme el PVE con la versión publicada y mande las cifras del REM de papel.
- **Anotado para la tanda C** (decisión ya tomada por Diego, 30-ago): el evento
  manual **entra también al texto de la evolución**, no solo a la línea de
  tiempo.
- Batería: **109 verdes, 0 rojas**. Espejo «V3 colaborativa» regenerado (la
  guardia `paridad_v3` de Manuel lo pidió, y funcionó). Sin cambio de esquema.


- **Arreglo posterior (misma tanda):** `.hbtn` también vive sobre superficies claras (fila «¿Qué pasó hoy con la vía aérea?», MRC/FSS/CPAx, botones de impresión del historial). El vidrio translúcido de la cabecera los dejaba en letra blanca sobre fondo claro, ilegibles. Ahora el vidrio queda solo en `.hdr .hbtn` y afuera son sólidos tinta (#1f4a54) con letra blanca. La guardia `piel_kaironda` lo vigila y se comprobó roja sin el arreglo y verde con él.

- **Verdes en vidrio líquido (Manuel, 4-nov):** `.btn-p`, `.bevo` y `#btnGuardar` pasan de turquesa sólido a turquesa translúcido (alfa .34–.50) con lámina de brillo superior y filo blanco; `.datein.turno-hoy` igual sobre la cabecera. Blur solo en `#btnGuardar` (en `.bevo` se repetiría por cama y detrás hay tarjeta opaca). Respaldo opaco #9fe3d9 con transparencia reducida o sin backdrop-filter. La guardia compone cada tono sobre blanco y mide AA con tinta: 12,3 / 10,1 / 8,6.

- **Botón verde según referencia (Manuel, 4-nov):** liquidglassdesign.com «glass green button». `.btn-p`, `.bevo`, `#btnGuardar` = pastilla, verde salvia translúcido, filo #2F5A38 + aro interior menta con luz de borde abajo, sombra verdosa suave, texto #0F3B1C. AA 8,9 / 8,2 compuesto sobre blanco. En la corrida completa `hoja_registro_dia` salió roja con la máquina cargada (492 s vs ~150); sola y por el corredor, verde.

- **Botón pasado a turquesa (Manuel, 4-nov):** misma forma de la referencia, tonos Kaironda: relleno rgba(20,184,166,.30→.38), filo #0B5E55, aro interior claro, texto #0B3B36 (AA 9,4 / 8,3). Batería 142 verdes · 1 roja (panel_no_pisa_datos, ruta fija).

- **Botones secundarios con emoji en «porcelana» (Manuel, 4-nov; ref. liquidglassdesign.com «the details are absolutely insane»):** `.btn-r`, `.btl`, `.balt` y `.hbtn` fuera de la cabecera = pastilla blanca mate, aro blanco + surco gris INSET (no cambian el tamaño), sombra solo abajo, letra #5f574d grabada (AA 6,1; Egr. verde 4,55). `.bevo` pasa a pastilla. La cabecera sigue de vidrio. Batería 142 verdes · 1 roja (panel_no_pisa_datos, ruta fija).

## v7.06-ventiladores-rapido (14-sep-2026) — sacarle la espera a la lista, y el inventario de verdad

Diego probó la v7.05 y devolvió tres cosas. La primera y la más dura, textual:
**«la velocidad en la que se ejecutan los cambios está muy lento y de golpe me
apareció que había guardado correctamente»**. Después: «la ronda debería abrir
un modal para que la pantalla quede estática y funcione como algo aparte» y
**«¿cómo incorporo un VNI o CNAF u otro dispositivo? No me permite la
posibilidad»**. Y al final mandó el inventario real de la unidad.

### 1 · La velocidad: el error era de diseño, no de red

Medido antes de tocar nada: **cada viaje a Apps Script son ~1-1,5 s** (la cifra
está escrita desde hace meses en el comentario de GET_BOOT, `api.gs:51`). O sea
el viaje no se puede hacer más rápido — lo que se podía sacar era la **espera**.
La v7.05 hacía tres cosas mal, y las tres se sumaban:

| Qué hacía | Qué costaba |
|---|---|
| El interruptor «VM en uso» esperaba la respuesta para moverse | 1-1,5 s mirando una pantalla que no reacciona |
| Después de cada escritura recargaba la grilla ENTERA | otro viaje, y el repintado borraba lo que el colega estuviera mirando |
| Cambiar de ventilador eran TRES viajes (sacar · meter · recargar) | 3-4,5 s, y el «guardado correctamente» llegando cuando ya se había ido a otra cama |

Eso último es exactamente lo que describió: el aviso «de golpe» no era un error,
era el eco de una operación que había empezado mucho antes.

**Lo que se hizo**: la pantalla cambia AL TOCAR y la escritura va por detrás
(`_eqGuardar`). Si el servidor rechaza, **el cambio se deshace solo y se dice
por qué** — un cambio que se pierde en silencio sería peor que la espera que se
está sacando. Mientras hay algo anotándose se ve un testigo discreto
«guardando…» en la barra, no un modal que bloquee.

🔑 **Lo que hizo posible todo lo demás**: la ubicación de cada equipo pasó a
vivir en **UN solo sitio del cliente** (`EQ.eq`, indexado por id). Las camas, la
bodega, el pasillo y el selector se **derivan** de ahí. Mover un equipo es
cambiar un campo, no sincronizar cinco listas — y por eso deshacer es una
clausura de tres líneas (`_eqMoverLocal` devuelve cómo volver atrás).

Y **cambiar de ventilador es UN viaje**: el que sale y el que entra van en el
mismo `MOVER_VENTILADORES_LOTE`, que el servidor ya validaba entero antes de
escribir nada (todo o nada). Esa puerta existía desde agosto para los
intercambios del tablero; acá se aprovechó tal cual.

**En el servidor** se sacaron dos costos que no servían a nadie:
`obtenerGrillaEquipos` leía **MOVIMIENTOS_STOCK entera** a través de
`obtenerStockEquipos`, solo para calcular un «último ajuste» que esta lista no
muestra — una hoja completa en cada carga, para nada; y
`moverVentiladoresLote` no aceptaba `enUso`, así que el cambio de ventilador
necesitaba un viaje extra para dejar el nuevo marcado en uso.

`medirGrilla()` en mantenimiento mide el viaje de verdad en la planilla de la
unidad, por si algún día hay que volver a mirarlo.

### 2 · La ronda, en su propia ventana

Antes se pintaba dentro de la página. Ahora es un modal (`#eqRondaMod`), y —esto
es lo que costó pensar— **los paneles de elegir equipo, fechar un filtro y ver
la ficha se pintan DENTRO de esa misma ventana**, con «← Volver a la cama».
Apilar un modal encima de otro en un teléfono de 360 px deja al colega sin
saber qué × cierra qué.

### 3 · VNI, CNAF y apoyo desde la lista — un hueco que quedó abierto

Diego tenía razón: la v7.05 solo ofrecía `flota`, que son los **VM invasivos**.
Los demás dispositivos existían en la bodega y se veían en la fila si ya estaban
puestos, pero **no había forma de agregar uno**. Ahora cada fila trae un **＋**
y el selector, bajo las marcas de ventilador, ofrece «Otros dispositivos del
paciente» — que **conviven** con el ventilador y no tocan el interruptor «en
uso», porque van con el PACIENTE y no con la cama (regla de agosto). Lo que no
tiene número (capnógrafos, bases calefactoras) se reparte por cantidad.

### 4 · El inventario real — `inventarioReconciliarSIMULACRO/CONFIRMAR`

Diego mandó lo que hay hoy: **20 equipos en sala y 6 en bodega** (los dictó por
voz y la lista traía **tres nombres repetidos** —Mek 17, Mek 15, Savina 3—: son
23 menciones, 20 equipos), más **9 capnógrafos y 4 bases calefactoras**. La
planilla seguía con la carga inicial del 31-07, que ya no calzaba.

- 🔴 **NADA SE BORRA.** Lo que sobra queda `ACTIVO=false`, con su historial de
  movimientos y sus fallas intactos — que es lo que sirve para reclamar una
  mantención. Borrar la fila deja huérfanos los movimientos que la nombran.
- 🪤 **Los Puritan Bennett se llaman «PB 1» y «PB 2», no «Puritan Bennet 1».**
  `CONFIG.HEPA_FIJO_EQUIPOS` trae `PB,Avea` y compara por **prefijo del nombre**:
  con el nombre largo el HEPA fijo de esos equipos deja de reconocerse y la app
  empieza a pedirles cambio de filtro cada 3 días. **El nombre no es cosmético,
  es una regla clínica escrita en CONFIG.** Guardia que lo fija.
- 🪤 **Los 20 de sala quedan en PASILLO, no en camas.** Diego dio los nombres,
  no en qué cama está cada uno; ponerlos en camas inventadas haría que el
  tablero mienta. En Pasillo se ven todos juntos, y cada cama en VM muestra su
  «⚠️ paciente en VM sin ventilador asignado» hasta que alguien lo coloque —
  que ahora es un toque. El aviso no es un defecto: es el recordatorio.
- ✅ **Cierra el punto 6 del brainstorm de terreno** (MR850): la que estaba
  cargada con nombre propio se da de baja y pasa a stock por cantidad (4). El
  mismo equipo no puede estar contado dos veces.
- **Capnógrafos: la duda la cerró Diego en el momento** (14-sep, textual):
  «aún no se usan y ocupé 2, uno en la cama 5 y otro en la 16, pero Nihon no
  Dräger, así que en teoría no se ocupan». O sea la planilla suma 9 (5 Nihon
  Kohden + 4 Dräger) y calza; **los 2 puestos son de la partida Nihon** y **los
  4 Dräger se quedan «De baja», como estaban** — no había nada que corregir.
  La reconciliación deja el reparto sembrado (cama 5 y cama 16, 3 libres).
  🪤 **Pero solo si nadie repartió todavía**: si el equipo ya movió alguno desde
  la lista, manda lo que ellos anotaron y la constante no toca nada. Una
  constante escrita hoy no puede pisar el terreno de mañana.
- Es **idempotente**: correrla dos veces no duplica, no mueve y no anota nada.

### Guardias

Nueva `inventario_reconciliar.js` (7 bloques, servidor real en el simulador).
`equipos_lista_ui.js` creció de 8 a 12 bloques: la ronda en su ventana, la
pantalla cambiando antes de que conteste el servidor (con el servidor tardando
400 ms a propósito y midiendo que la pantalla responde en menos de 100), el
rechazo que se deshace, los dispositivos agregables y el cambio en un viaje.
**144 verdes, 0 rojas.**

🪤 **Al escribir la guardia del rechazo**: con el servidor simulado contestando
en 5 ms, «la pantalla se movió» no se puede medir — para cuando se mira, ya se
deshizo. El retraso del simulador tuvo que hacerse regulable (`__retraso`). Una
guardia que mide una carrera necesita poder frenar al otro corredor.

🪤 **Y el banco de la guardia con navegador tuvo que arreglarse**: sus «otros»
de una cama no llevaban `ubicTipo`/`ubicDetalle`. Con la v7.05 daba igual (el
cliente usaba `c.otros` tal cual); con la v7.06 el cliente DERIVA la ubicación,
así que un banco sin ese campo probaba otra cosa. El servidor siempre los mandó
(`_eqResumen`): el banco estaba incompleto, no el código.

---

## v7.05-ventiladores-por-cama (14-sep-2026) — la hoja de entrega de turno, en el teléfono

Rama `ventiladores-por-cama`, salida de `develop` **en 7.04** (Manuel fusionó el
13-sep la v7.02 de episodio/turno con el guardado obligatorio 6.27 → 7.03, y el
cuadro de error al centro → 7.04; esta rama parte de ahí). **Sin fusionar hasta
que Diego la pruebe.**

**El pedido.** Feedback de los colegas, transmitido por Diego: «el drag and
drop es buena idea, sin embargo el revisar en el móvil los ventiladores se hace
engorroso y no es tan amigable». Trajo la hoja de papel «Entrega de turno
Kinesiología» (cama · VM en uso · dispositivo · Trashcare · HEPA · HME ·
observaciones · check; abajo capnógrafos, estadística, novedades, firmas y la
bodega por marca con columnas TL/TN) y pidió que la app la reemplazara. Se le
mandaron tres propuestas con mockup
(`https://claude.ai/code/artifact/6d8579bf-4a4e-456c-b16b-768c1b0a9d43`) y
decidió: **A + modo ronda · las dos puertas escriben · check por cama que se
reinicia cada turno · bodega desglosada por nombre**, y «considera que puede
tener VM sin uso o que no exista VM en esa sala».

**Lo medido antes de proponer.** Bajo 560 px el tablero ponía las 18 camas en
fichas de a dos por fila: la forma no bajaba al teléfono. Las fechas de filtro
ya vivían por cama (`DISP_TC/HEPA/HME_FECHA`) y el vencimiento ya se calculaba
(`estadoDispositivos`); movimientos, préstamo, salida a equipos médicos
(`EQUIPOS` ya era destino válido) y fallas con foto **ya estaban programados**:
el trabajo era de acceso, no de motor.

**Qué trae.**
- **Esquema (27 hojas):** hoja nueva `CHECK_EQUIPOS` de solo agregar (marcar =
  fila `ok`, desmarcar = fila `anulado`; el estado vigente es la última fila del
  `TURNO_KEY`), `VENTILADORES.EN_USO` y `CAMAS_ESTADO.DISP_EDIT_JSON` (quién y
  cuándo escribió cada filtro). EVOLUCIONES sigue en 396. ⇒
  `crearORepararEstructura()`. El reset vacía también `CHECK_EQUIPOS`.
- **Servidor** (`svc_equipos.gs`): `obtenerGrillaEquipos` en un viaje (N camas
  con equipo, uso, filtros con vencimiento por la MISMA regla de la hoja diaria,
  check del turno de AHORA según el reloj del servidor, bodega por categoría con
  nombre + stock por cantidad, pasillo/equipos médicos/préstamo, flota para el
  selector), `equipoEnUso` (solo en cama), `equipoFiltroFecha` (mismo dato de la
  cama + sello), `equipoCheck`, `obtenerHistorialEquipo` (movimientos + fallas en
  una línea). `moverVentilador` acepta `enUso` y apaga el uso al salir de la cama.
- **Cliente:** vistas Lista (por defecto) · Ronda · Tablero; fila por cama en
  dos renglones (interruptor · equipo · check / filtros con rótulo); ámbar =
  vencido (el destacador naranjo del papel; en B/N negrita y ↑); selector de
  ventilador por marca (verde libre · gris en otra cama · punteado fuera de la
  unidad · «el de ahora» · sacar a bodega); ficha del equipo con Mover · Falla ·
  Cambiar · Editar y el historial unificado; firma con que se revisa, recordada
  en el navegador; contador «revisadas n/18».
- 🔴 **«Las dos puertas escriben; manda la ÚLTIMA EDICIÓN»** — y no «la fecha
  mayor», como propuse primero: si la lista corrige a una fecha MÁS ANTIGUA
  (la etiqueta real lo era), «la mayor manda» conservaría la equivocada. El
  formulario manda `DISP_ORIG_JSON` (transitorio, como `PAC_RUT`) con lo que
  cargó al abrirse; `_dispAplicarUltimaEdicion` corrige EN EL PAYLOAD lo que
  otro editó después y el colega no tocó, para que fila y cama digan lo mismo;
  `_dispSelloEdicion` firma solo lo que el turno cambió de verdad. Un cliente
  viejo sin el JSON se comporta como siempre.

**Guardias nuevas (143 en total, 143 verdes):** `equipos_grilla.js` (servidor
real en el simulador: tres estados, cruces, vencimiento, bodega, check que se
reinicia sin borrar, madrugada, uso, sello, historial), `filtros_ultima_edicion.js`
(la regla pura y de punta a punta: la evolución no pisa lo que la lista
corrigió, y sí escribe lo que el colega tocó) y `equipos_lista_ui.js` (a
360 px: sin desborde, estados, ámbar, check con firma, bodega, selector, ficha,
ronda, tablero).

**Trampas pagadas.**
- 🪤 `conLock` **no es reentrante** (`tryLock` dentro de otro `tryLock` devuelve
  «Sistema ocupado»): por eso `enUso` viaja dentro de `moverVentilador` y no en
  una segunda escritura.
- 🪤 Al **re-guardar el mismo turno** el servidor hereda TODAS las claves de la
  fila anterior; en el simulador la fila conserva claves que no son columna, así
  que un `DISP_ORIG_JSON` viejo se colaba. El original se lee ANTES de esa
  herencia (`_dispOrigPayload`).
- 🪤 El simulador hace que `Utilities.formatDate` **lance** y `_restarDias` lo
  atrapa devolviendo la misma fecha: `turnoLogicoServidor` queda mudo a las
  02:30. La guardia repone una resta real (como `gsa_importada.js`).
- 🪤 Una guardia que **fija su propio sello** (`/^7\.04-/`) se pone roja con la
  versión siguiente: `aviso_error_al_centro.js` pasó a exigir «línea 7.x».
- 🪤 El **tutorial** enseña el tablero (`[data-vm="TUT_DEMO"]`): `_tutDemoVM`
  cambia la vista a Tablero para esa sesión sin tocar la preferencia guardada.
- 🪤 `_dispIso` no depende de `_statISO` (svc_stats): los arneses que cargan
  `svc_evoluciones.gs` solo se caían con «_statISO is not defined».
- `stock.js` y `equipos_categoria.js` se ajustaron: la primera elige el tablero
  antes de medir sus tarjetas; la segunda fijaba «CATEGORIA es la última
  columna» y ahora fija el ORDEN de llegada (EN_USO después).

**Entrega:** index (cohete) + servicios + api + esquema + mantenimiento, y
`crearORepararEstructura()`. Espejo «V3 colaborativa» regenerado; `paridad_v3`
verde. Al publicarla, avisar al equipo: la pestaña cambia de rutina.


---

## 🗄️ Foto del CLAUDE.md al 5-dic-2026, antes de la limpieza

Se copió entera para que nada se pierda: el CLAUDE.md quedó con las reglas vigentes y lo abierto (de 118 mil a 21 mil caracteres). Lo que estaba en «Estado vivo», «Esperando decisión» y «Anotado y NO programado» vive desde ahora aquí.

### RCE-KINE v2 — Registro Clínico Electrónico de Kinesiología UCI

Google Apps Script + Google Sheets. Hospital San Pablo de Coquimbo, unidad
de kinesiología UCI. El usuario es **Diego Melo Villagrán** (coordinador de
kinesiólogos, no programador): trabaja en español, actualiza el proyecto
**pegando a mano** los archivos en el editor de Apps Script, y prueba en el
navegador del hospital o de su casa.

> 📓 **El historial vive en `BITACORA.md`** — cada versión, qué se midió y con
> qué trampa se tropezó. Se separó de aquí el 14-ago-2026, cuando este archivo
> llegó a 233 mil caracteres y superó el límite que carga la herramienta:
> leído a medias no servía para lo único que existe. **Este archivo son las
> REGLAS VIGENTES y se lee entero**; la bitácora se consulta cuando hace falta
> el porqué de algo. Lo más rápido para buscar ahí no es leerla, es el RAG.
>
> **Al cerrar una tanda, la entrada nueva va a `BITACORA.md`**, no aquí. En
> este archivo solo se toca lo que cambia una regla o el «Estado vivo» del
> final.

#### Cómo trabajar con Diego

- Todo en **español**. Explicar sin jerga; él decide, tú propones opciones
  ANTES de tocar código cuando el cambio es de diseño/UX ("dame opciones").
- **Cada entrega de archivos** debe decir: qué archivos pegar, si hay que
  correr `crearORepararEstructura()`, y cómo se publica (ver la regla de abajo;
  usar la skill `entrega-gas`; el index SIEMPRE en formato cohete).
- ☀️ **TODO mockup, artefacto o HTML que se le entregue va en TEMA CLARO**
  (pedido de Diego, 2-sep-2026: «desde ahora en adelante todos los mockup y HTML
  generados que sean con el tema claro o del día»). **Cómo se hace**: definir la
  paleta clara en el `:root` pelado y **no escribir** los bloques
  `@media (prefers-color-scheme: dark)` ni `:root[data-theme="dark"]` — así el
  artefacto no sigue el tema del que lo abre. El `body` **siempre** con
  `background` explícito desde un token; si no, el fondo lo pone el visor y la
  página se ve oscura igual. Vale también para lo que se publique como
  documento (PRD, planes, resúmenes), no solo para los mockups de pantallas.
- 🪤 **Emojis en la interfaz: nada posterior a 2019.** El Chrome del hospital
  corre en Windows 10 y su fuente no trae los emojis nuevos: 🩻 (2021) salió
  como un cuadrado (6-sep-2026). Para íconos nuevos, SVG propio o un emoji
  viejo (🖼️, 📋).
  · 🔴 **La regla es para ELEGIR un ícono nuevo, no para barrer los que ya
  están.** El 8-sep di por roto el 🫁 (2020) solo por la fecha; está en unos 25
  lugares visibles desde hace meses —«🫁 Respiratorio» del formulario, tablero
  de ventiladores, línea de tiempo, entrega, campana— y Diego nunca reportó
  cuadrados. **No se cambió nada.** Antes de declarar roto un emoji que ya vive
  en producción: `grep -rn` para ver dónde más está, y preguntarle a Diego si
  lo ve. El terreno manda sobre la tabla de versiones.

##### 🔴 CÓMO SE PUBLICA — regla vigente (14-ago-2026, la cambió Diego)

Esto **reemplaza** a la regla anterior («una sola persona publica»), que quedó
obsoleta y sigue citada más abajo en el bloque de la Ola 1 de Manuel.

1. **Publican DOS personas: Manuel o Diego.** Ya no es una sola.
2. **Quien publica AVISA**, sin excepción: en el repo (commit o nota) o por
   Claude → Slack. El aviso es la mitad de la regla, no un extra — con dos
   personas publicando, lo que evita el choque es que quede escrito.
3. **NO se crea una implementación nueva.** Se **gestiona la implementación
   existente**, apuntándola a la versión correcta, para que la URL del equipo
   NO cambie. **La implementación vigente (desde el 29-oct-2026) es:**
   `AKfycbzVAFtSL3RoYfJVpvIGAo7esyHrHU0A-G8zFsznAKTZH9bx1vvqY9BcqRD1t5A9CtF29A`
   (o sea `https://script.google.com/macros/s/AKfycbzVAFt…/exec`; el equipo
   entra por ella, lo confirmó Manuel en Ejecuciones el 4-nov). La creó alguien
   el 29-oct-2026 con la Versión 65 (no se sabe quién). 🪤 La que estaba
   documentada antes, `AKfycbxMKE6_C6-aU77BRKm-GczD5jIYDIC400hMJxoIL5BUNyxUJzuHL-Ax-HuXaX9BavqVzg`,
   **quedó en la Versión 58 (sello 6.22-icono-cobas) y sin uso**: no se publica
   ahí. Antes de publicar, comparar el ID carácter por carácter en el diálogo.
   En el editor: Implementar → Administrar implementaciones → ✏️ sobre ESA
   implementación → versión nueva. Crear una implementación aparte genera otra
   URL y parte a la unidad en dos.
4. `crearORepararEstructura()` **no se puede automatizar**: cuando la entrega
   cambia el esquema, alguien la corre a mano desde el editor.
- No agregar funcionalidades que no pidió (p. ej. rechazó envío de correos).
- **Ramas de GitHub con nombre identificador** (pedido de Diego, ago-2026):
  toda rama nueva debe decir QUÉ contiene, en español y legible para él
  (p. ej. `v544-dispositivos-texto-prono`, `arreglo-dias-vm`), nunca nombres
  genéricos o al azar. Así distingue de un vistazo qué código hay en cada una
  y no se repite la confusión de las ramas viejas. Las ramas que una sesión
  trae pre-asignadas con nombre automático se usan igual (no se pueden
  renombrar), pero al avisarle a Diego siempre decirle en palabras qué trae.
- Los eventos de vía aérea (intubación, extubación, TQT, decanulación) se
  registran **manualmente** por decisión clínica; las alertas solo detectan
  olvidos, nunca automatizan el registro.
- **Rama `rediseno-formulario-bloques` = prototipo PARALELO del formulario.
  ⏸️ EN PAUSA desde el 10-ago-2026 por decisión de Diego** («el rediseño
  empezó pero se dejará para después»): **no trabajar en ella salvo que él lo
  pida**. Carpeta `rediseño/`, evolución por bloques con guardado
  independiente, proyecto de Apps Script APARTE con hojas propias. Diego lo
  pidió «encarecidamente paralelo, jamás lo principal»: esa rama **NO se
  fusiona a main** y nada suyo toca `v2/`. Leer su `OBSERVACIONES.md` antes
  de retomarla (la forma se explora allá; el fondo clínico viene de `v2/`).
  - Estado al pausar: **v0.5**. v0.2 arquetipo de Claude Design adaptado a
    las reglas reales (traía catálogos inventados: extubación «sin
    condiciones», sedación sin escalones, GCS sin T…); v0.3 **ficha del
    episodio separada** (datos personales + pre-UCI en hoja propia, el turno
    viaja sin nombre) y **evaluaciones fechadas** en vez de columnas del
    turno; v0.4 tres temas (**Tinta** por defecto de día, Noche automático en
    turno noche); v0.5 eventos con «queda con», GSA interpretado,
    desvinculación con delta y circuito por fecha de etiqueta.
  - 🪤 **TRAMPA VERIFICADA AL INTENTAR PROBARLO (10-ago)**: Diego copió la
    planilla de producción (con sus scripts) para usarla de banco de pruebas.
    **NO se puede pegar el rediseño junto a los 9 .gs de producción**: en
    Apps Script el espacio de nombres es único y chocan `doGet` (decide qué
    app se sirve) y sobre todo **`_hoja`** — la de `repo.gs` LANZA ERROR si
    la hoja no existe y la del rediseño la CREA, así que pisarla haría que
    producción fabrique hojas vacías sin sus 386 columnas en silencio. El
    proyecto del prototipo debe tener SOLO sus 3 archivos.
  - Pendiente único de captura: decanulación con racha de válvula de fonación
    (exige historial de varios turnos reales).

#### Método PRD — «Escribe tu maldito PRD» (14-ago-2026, traído por Diego)

Diego mandó el PDF del método y pidió dejarlo en memoria. Es una forma de
**escribir la estructura ANTES de promptear**: el documento fija el
razonamiento y recién después se pide «implementa al 100% @mi-prd.md».

- **Qué contiene un PRD**: la historia (antes y después) · hoy → mañana ·
  las tablas y entidades que se tocan · pseudo-código · la explicación de
  los cambios.
- **Qué NUNCA contiene**: código final, la implementación exacta, pantallas
  terminadas, configuración.
- **Todo empieza con una historia**, contable en palabras y sin tecnicismos.
  No «escuchar el cambio de estado, agendar la tarea»; sí «Marta cerró su
  compra un viernes a las 6 y nadie la llamó». La historia dice **quién es
  el usuario, cómo lo usa, cuál es el dolor y qué experiencia quiere vivir**;
  todo lo demás existe para hacerla realidad. Si la historia no convence, el
  resto no importa.
- **El tamaño lo decide el cambio**: un ajuste = 1 página · una
  funcionalidad = 3-8 · una funcionalidad grande = 10+ · un producto nuevo =
  varios PRDs anidados (cada uno con su propia historia; ninguno carga con
  todo el peso).
- **Anatomía, en orden**: 0 encabezado (estado · dueño · alcance, y qué
  queda FUERA) · 1 resumen hoy/después en dos líneas · 2 la historia
  (ANTES/DESPUÉS, con nombre y momento) · 3 objetivos y **no-objetivos** con
  identificador, que las secciones siguientes citan y que frenan el «ya que
  estamos…» · 4 el flujo dibujado dos veces (cómo funciona hoy → cómo va a
  funcionar) · 5 los datos (qué dispara, qué interruptores hay, qué candado
  evita hacerlo dos veces) · 6 pseudo-código como acuerdo (CUANDO… ¿guardas?
  → ENTONCES…, más las promesas).
- **La única regla dura**: el PRD fija la estructura en pseudo-código y
  explicaciones, **nunca en código final**. «Si la estructura está bien en
  papel, el código es la parte fácil; si está mal, ningún código la arregla.»

**Cómo aterriza EN ESTE proyecto** (lectura propia, para no aplicarlo a
ciegas):
- La mitad del método ya se practica sin nombrarla: los mockups antes de
  programar (hoja de registro, celular, entrega), las decisiones clínicas
  cerradas con Diego antes de tocar código, y esta bitácora como memoria del
  porqué. Lo que **falta** son los pasos 4-5-6 escritos ANTES: el flujo
  hoy→mañana, el plano de datos y el pseudo-código.
- 🔴 **Adaptación obligatoria**: aquí el trabajo típico no es software nuevo
  sino **cambiar una regla clínica que ya vive en cuatro sitios** (servidor,
  espejo del cliente, imprimible y chip). Un PRD que no traiga el
  **inventario de consumidores** en su sección «los datos» repite el error de
  los filtros, del «día con VM» y de las secreciones. El RAG los encuentra en
  un comando: ése es el insumo de esa sección.
- **Dónde habría cambiado el resultado**: la reversión del filtro por
  `PATIENT_ID` (6-ago) se implementó, pasó su guardia y pasó las 54 de la
  batería — y se revirtió porque escondía pronaciones verdaderas. Un PRD con
  la historia («qué le pasa al paciente al que se le repara la cama y se
  re-ingresa») y con no-objetivos lo habría cazado en papel, gratis.
- **Dónde NO habría servido**: la cama 7 (14-ago). La causa no salió de
  ningún documento sino de un dato de terreno de Diego en una línea.
- **Cuándo se paga**: la mayoría de lo que pide Diego son ajustes de 1
  página. El PRD completo vale la pena en lo que toca esquema y consumidores
  repartidos — la desvinculación con estado posterior, el SAS real, el
  rediseño de captura en el celular.
- El PDF original **no quedó guardado en el repo** (el copiado no se pudo
  aprobar en esa sesión); si hace falta tenerlo a mano, pedírselo de nuevo.

#### Arquitectura

- **Repo = verdad.** `v2/*.gs` + `v2/index.html` (fuente, sin minificar).
  Remoto: `git@github.com:diegonicolasmelo-cell/RCE-KINE.git`. **El acceso es
  por SSH**, con la clave dedicada `~/.ssh/github_rce` declarada en
  `~/.ssh/config` (`Host github.com` → `IdentityFile`, `IdentitiesOnly yes`).
  No hay token de por medio: si `git push` pide usuario y contraseña, el
  problema es esa configuración, no las credenciales.
  El proyecto GAS de producción usa un layout de 9 .gs: los 19 `svc_*.gs`
  (de 35 `.gs` en `v2/`) viajan fusionados como `servicios.gs`
  (`build/fusionar_servicios.js`, que los toma por glob: la cifra sube sola al
  agregar un servicio).
- `api.gs`: dispatcher único `api(accion, datos, token)`; escrituras pasan
  por `_auditar`. `GET_LOGIN_INFO` es pre-auth (público).
- `esquema.gs`: 27 hojas (24 NOTIFICACIONES —buzón, de SOLO agregar—, 25 GSA_IMPORTADAS —gases del laboratorio, sin RUT—, 26 PLANTILLAS_EVOLUCION —catálogo, se conserva en el reset—, 27 EVALUACIONES —serie fechada con firma—, y desde la v7.05 CHECK_EQUIPOS —check de equipos por cama y turno, de solo agregar—); **EVOLUCIONES tiene 396 columnas** y `testEsquema`
  las asserta — al agregar columnas, SIEMPRE al final de la lista (la
  reparación reescribe encabezados: insertar al medio desalinea los datos)
  y avisar que hay que correr `crearORepararEstructura()`.
- **RUT** (uso interno autorizado): identidad de PERSONA en CAMAS_ESTADO y
  ARCHIVO_PACIENTES; PATIENT_ID sigue siendo el episodio. PAC_RUT viaja
  transitorio en el guardado (no se persiste en EVOLUCIONES). El RUT jamás
  sale en REM, tablero ni exportaciones.
- Identidad de paciente = `PATIENT_ID` (episodio); los traslados re-estampan
  EVOLUCIONES y TIMELINE (`_reetiquetarEpisodioACama`).
- `AUTH_DEV_MODE=TRUE` en CONFIG: acceso abierto intencional (marcha
  blanca). **Login/demo RETIRADOS DE LA VISTA** (jul-2026, pedido de Diego):
  `LOGIN_UI_ACTIVO=false` en index oculta la devbar y reemplaza el overlay
  GIS por un mensaje neutro de reconexión. Para REINCORPORAR cuando Diego lo
  pida: poner `LOGIN_UI_ACTIVO=true` (todo el mecanismo GIS + GET_LOGIN_INFO
  sigue intacto detrás del flag) y, para exigir identidad real, además
  AUTH_DEV_MODE=FALSE en CONFIG + OAUTH_CLIENT_ID configurado.
- Frontend: `v2/index.html` único (~13.000 líneas fuente). Piel estilo
  Notion (variables `--n-*`, portadas `.tbanner` por pestaña). Convención
  **`uiConfirm`** (jamás `confirm()` nativo). Módulos heredados del turno
  anterior usan la clase `.heredado` + chip «✓ Sin cambios» por bloque.

#### La saga del boot (léela antes de tocar el arranque o la entrega)

Días de fallos con `Uncaught SyntaxError: Invalid regular expression:
missing / @userCodeAppPanel...`. Lo aprendido, pagado caro:

1. La línea del error pertenece al **bootstrap de Google**, no a nuestro
   archivo (misma línea 1842 con dos contenidos distintos lo demostró).
2. Google re-procesa el HTML servido con un parser más estricto que Chrome:
   los `<`/`>` **crudos** en markup (p.ej. `VM < 24 h` en un comentario, o
   `value="PAS > 180"`) lo tumban. Guardia: `build/checks/convenciones.js`.
3. La solución definitiva es el **cohete** (`build/empaquetar_cohete.js`):
   cargador ASCII puro + app en base64 → Google nunca ve el HTML real.
   Costo medido: ~50 ms una vez por carga. El index NUNCA se entrega crudo.
4. `createTemplateFromFile` (plantillas) también rompía el arranque: el
   `doGet` usa `createHtmlOutputFromFile` y así debe quedarse.
5. **`/exec` sirve la versión desplegada** (requiere «Nueva versión» tras
   cada pegado); `/dev` sirve lo recién guardado pero solo para el dueño.
6. El sello de versión (`meta rce-version` + `[index X.Y]` en el watchdog)
   existe para saber siempre qué archivo produjo un error. Mantenerlo al día.
7. Cuidado propio: al generar literales con caracteres invisibles, este
   modelo puede emitir U+2028 real en vez del escape → romper con el mismo
   error. Escribir ` ` con printf/escapes, nunca literal.

#### Verificación (skill `verificar`)

**144 guardias** en `build/checks/*.js` (14-sep-2026); poco más de la mitad usan navegador
(`chromium.launch`) y el resto son Node puro. Se juzgan **SOLO por el código de
salida** (`0` = pasa) — varias imprimen a propósito fallos SIMULADOS para
demostrar que los detectan, así que leer el texto y no el exit code lleva a
«arreglar» código sano.

```bash
node build/verificar.js                  # la batería entera, 4 en paralelo (~70 s)
node build/verificar.js eventos          # solo las que contengan «eventos»
node build/verificar.js --ver arranque   # la salida completa de una
```

**Estado al 14-sep-2026: 144 verdes, 0 rojas** (rama `ventiladores-por-cama`, v7.06, sobre develop 7.04). 🪤 **Una guardia no fija su propio sello**: `aviso_error_al_centro.js` exigía `/^7\.04-/` y se puso roja sola con la versión siguiente — se fija la línea (`7.x`), no la entrega. El corredor
(`build/verificar.js`, ago-2026) **busca el Chromium de Playwright solo** y se
lo pasa a cada hijo: antes eso se exportaba a mano y era la causa de la mayoría
de las «rojas» —el navegador no estaba y el código estaba sano—. `rendimiento.js`
era la única guardia con la ruta escrita fija y por eso fallaba siempre en el
Mac; ahora lee `CHROMIUM_PATH` como el resto. El corredor **no tiene lista de
rojas conocidas** a propósito: una guardia que falla se arregla o se borra con
su razón escrita.

Las cabeceras: `convenciones.js` (estáticas), `arranque.js` (boot real en
Chromium con puente simulado; acepta ruta del cohete como argumento),
`integridad.js`, `regresion_ui.js`, `movil.js`, `piel.js`, `rem.js`,
`indicadores.js`, `eventos.js`, `eventos_ui.js`, `docs.js`, `tutorial.js`,
`paquete.js`, `reset.js`, `mover_camas.js`, `vm_lote.js`, `retro_camas.js`,
`camas_prueba.js`, `entrega_impresion.js`, `memo_config.js`, `memo_tz.js`,
`memo_episodio.js`, `rendimiento.js` (bucles de repintado con la unidad llena),
`texto_bloques.js` (la etiqueta de bloque no altera el texto visible),
`asincronia.js` (Ppl/AutoPEEP inhabilitados con paciente asincrónico).
Enumerar aquí las 89 es garantía de desfase: la lista buena es `ls
build/checks/`.

Correr antes de entregar o commitear. Un bug que costó más de un
intercambio merece guardia nueva.

🪤 **FECHAS EN LOS BANCOS DE PRUEBA: SIEMPRE RELATIVAS, NUNCA FIJAS**
(9-sep-2026). Dos guardias se pusieron rojas solas al cambiar el día:
`pve_no_toca_los_dias` anclaba el tramo en un `'2026-08-25'` escrito a mano y
esperaba «16/13» —dos días después la app decía «18/15», correctamente—, y
`plantillas_evolucion` clavaba las PVE en septiembre, así que al pasar de 7 días
el weaning dejó de ser *difícil* y pasó a *prolongado* sin que nadie tocara
nada. Las dos se arreglaron con un `hace(n)` local. **Una guardia que se cae
sola por el calendario es peor que no tenerla: enseña a ignorar el rojo.** Al
escribir cualquier banco que toque días, fechas o relojes, anclar contra hoy.
Y ante una roja inesperada: `git stash` y volver a correrla antes de «arreglar»
código sano.

🪤 **Y NO SOLO EL CALENDARIO: TAMBIÉN LA HORA** (12-sep-2026). Tres guardias con
navegador se pusieron rojas de madrugada con el código sano. Causa: la app
cuenta los días contra **`gDate`, la fecha del TURNO**, no contra `hoy()`, y
antes de las 9 el turno lógico es «Noche del día anterior» ⇒ `gDate` queda un
día atrás mientras el banco de prueba se arma con `hoy()`. Un día de desfase,
que a las 18:00 no aparece. **Toda guardia con navegador que mida días ancla las
dos cosas** justo después de cargar el index:
`SHIFT='Dia'` y `document.getElementById('gDate').value = hoy()`.
La pista que lo delata: el número sale **exactamente uno menos** de lo
esperado, y en varias guardias a la vez.

#### Buscador del proyecto (skill `rce-kine-rag`)

`v2/index.html` pasa de las 10.000 líneas y este archivo de las 1.500: abrir
cualquiera de los dos «para ver cómo se hace X» quema media sesión y encima
suele devolver la parte equivocada. Hay un índice SQLite FTS5 **troceado por
función** sobre los `.gs`, el index, las guardias, esta bitácora, las skills
y la memoria:

```bash
python3 ~/Documents/RCE-KINE-rag/rag_buscar.py "vencimiento de filtros HME"
python3 ~/Documents/RCE-KINE-rag/rag_buscar.py "fechaEfectivaTurno" --tipo función
python3 ~/Documents/RCE-KINE-rag/rag_index.py        # reindexar tras cada tanda
```

Vive **fuera del repo** para no ensuciar el proyecto de Diego con herramientas
que no le sirven. Aborta el indexado si aparece un RUT fuera de su lista blanca
de RUT de ejemplo. Su mejor uso no es buscar texto sino **encontrar todos los
lugares donde vive una misma regla** antes de cambiarla — así apareció que la
entrega de turno se había quedado con la regla vieja de los filtros.

#### Hoja UCI (historial · jul-2026)

Primera pestaña del historial: reproduce **la hoja de registro kinésico de la
unidad** (el papel que el equipo lee hace años) día a día, con columnas
`fecha → DÍA | NOCHE`. Se arma **en el cliente** desde `TL_EVOS` (el historial
ya trae vivas + archivadas); no hubo cambios de servidor.

- **Segmentos** (`hjSetSeg`): Todo · Ventilatorio · **Weaning** · Neuromuscular ·
  Dispositivos y NAVM · Eventos. El weaning va **dentro de Ventilatorio** y
  además como bloque propio (en «Todo» no se duplica). Las filas **ancla**
  (fase, soporte, firma) sobreviven a todos los filtros.
- Rango 7/14/toda la estadía, colapso de filas sin datos, columna de
  TENDENCIA con curva, cruz de lectura al pasar el cursor y «▸ ver» que abre
  el desglose de MRC-ss y FSS-ICU.
- El bloque **NAVM** reúne el paquete de prevención: días de VM, cuff,
  cabecera, Trachcare, HEPA, HME, humidificación y cultivo.
- Filas definidas en `HJ_F` (cómo se lee cada dato) y bloques en `HJ_BLOQUES`.
- **Trampas ya pagadas**: las clases de franja necesitan prefijo `hjb-` porque
  `.mon`, `.nm`, `.ev` YA existen en la app y pisaban el estilo; y los
  decimales se guardan con coma («5,9»), así que `parseFloat` directo los
  truncaba — usar `_hjNum`. Guardia: `checks/hoja_uci.js`.


#### Estado vivo (14-ago-2026)

Lo que está abierto. **El historial completo —cada versión, qué se midió y con
qué trampa se tropezó— vive en `BITACORA.md`**, que se consulta cuando hace
falta el detalle. Este índice existe para saber QUÉ está abierto; el porqué
está allá.

##### Dónde está el código

- 🕘 **7.16-eventos-en-linea (29-nov-2026): rama `enlace-kaptus`, sin publicar.** Solo index. Columna de eventos
  como línea de tiempo con «＋» (catálogo del celular), modal sin sedantes/vigil/técnicas/casillas fijas, fila de vía
  aérea solo sin celular, grilla en dos pilas. Detalle en BITACORA 7.16.
- 🔗 **7.15 · RCE by Kaptus (25-nov-2026): FUSIONADO a develop y main, pendiente de PUBLICAR.** Rama
  `enlace-kaptus`. Contra lo publicado (V66, 7.09) se pegan 7 archivos: index (cohete) + servicios + api +
  esquema + mantenimiento + webapp + dominio, y se corre `crearORepararEstructura()`. Paquete en
  `entrega-7.15/` con `ENLAZAR_KAPTUS_Y_RCE.md`. Trae: enlace inmediato con Kaptus, historia de la
  entrega, sábana única con caché en el navegador, evolución prellenada desde el celular (controles,
  vía aérea, PVE/extubación/reintubación), razones de la PVE del Protocolo de Destete en dos niveles,
  hemodinamia obligatoria, nombre y edad al celular, ronda y filtros. Detalle en BITACORA 7.12→7.15.

- 🧺 **CANASTA «PARA HACER TODOS JUNTOS» (Diego, 25-nov-2026: «dejarlo en la memoria para que lo hagas
  después todos juntos»).** No se programa suelto: se junta y se hace en una sola tanda cuando él lo pida.
  · ✅ HECHO (28-nov): sin tachado en la ficha para ALMA; la hora de un evento la corrige COORDINACIÓN desde
    la lista del modal (✎) o desde el celular — ver BITACORA «noveno ajuste».
  · ✅ (28-nov) Sacar un evento de las cifras = «Anular» de coordinación en esa lista (la casilla solo corrobora).
  · ❓ Su mensaje empezaba con «la función…» cortado: preguntarle si había OTRA función para la canasta.
- 🗣️ **DEVOLUCIÓN DE DIEGO AL MODAL EN GRILLA (25-nov-2026, voz) — esperando que elija, NO programado.**
  · ✅✅ (28-nov, «apruebo todo lo que sugieras») TODO PROGRAMADO: texto conciso (`CONFIG.TEXTO_CONCISO`), etiquetas
    de origen por bloque (resumen para confirmar) y Rehabilitación con motivo — BITACORA «décimo ajuste».
    Lo único NO hecho: el botón «Dictar» de Chrome en el PC (audio a Google = aprobación institucional).
  · **Kinemotora «no sale»**: no es un olvido de la grilla. `aplicarGatesEval()` esconde `#fcKtmCard`
    de NOCHE (regla de ago-2026: de noche la KTM no aplica) y con BNM o AET IIIC. En la grilla el
    bloque «Rehabilitación» desaparece entero y parece que falta. Propuesto: que el bloque siempre
    esté y diga por qué no se registra.
  · **Vía aérea**: «no le vamos a dar mucha utilidad». Su visión: **el RCE es un complemento de Kaptus
    que RESCATA lo anotado en el día, lo presenta ordenado y fácil de leer, y deja hacer pequeñas
    correcciones** (el control fue a las 6 y a las 7 cambió algo; un cultivo de imprevisto que no se
    anotó en el celular). Hoy la sábana de evolución lo enreda: no sabe qué lleva cada cosa, qué
    modificar ni si se guardó lo que anotó. Esto pide una vista «resumen para confirmar».
  · **Texto de la evolución**: más conciso, sin conectores de relleno. Su orden: condición y días
    (crítico crónico, VM prolongada, N días UCI y VM / primer día, diagnóstico, contexto) → sedación
    (SAS, neuroprotección) → ventilación (modo, adaptación, protección pulmonar) → parámetros → KTR+set y
    secreciones → cultivo → rehabilitación y PVE en una frase («se realiza PVE, sin extubación por
    indicación médica» / «se realiza PVE, procediendo a extubación a las HH:MM» / «no se realiza KTM ni
    PVE por cuadro clínico no resuelto»). Fases: `_faseIntro` (dominio_texto.gs ~647 + espejo en el
    index) cae en «En fase de …» para lo que no conoce («espera de pabellón» → debe ser «A la espera de
    pabellón»); y la fase heredada choca con el evento del turno (consolidación de weaning + reintubación).
- 🚀 **PUBLICADO 7.09 (4-nov-2026, Versión 66)**: publicado por Manuel (el clic de «Implementar» lo dio él; lo preparó Claude) sobre la implementación `AKfycbzVAFt…`. Sello `7.09-ventiladores-y-piel` verificado en el `/exec`. Se pegaron 5 archivos (index, servicios, api, esquema, mantenimiento), y se corrieron `crearORepararEstructura()` y `cuadrarEncabezados()` (`testEsquema: []`). Antes se corrió `backupDiario()`, que creó `RCE_KINE_backup_2026-11-04_16-12`. Avisó «ID de carpeta guardado inválido»: revisar si el respaldo automático estaba corriendo.
- 🔗 **7.09 · Ventiladores + develop (4-nov-2026, rama `feature/fusion-ventiladores-con-develop`, PR a develop, sin publicar)**: une `ventiladores-por-cama` (lo que tiene pegado el editor) con 7.06 desegreso, 7.07 ceros y 7.08 piel. Sello único `7.09-ventiladores-y-piel`. Se pegan index + servicios + api + esquema + mantenimiento, luego `crearORepararEstructura()` y `cuadrarEncabezados()`. Detalle en BITACORA v7.09.
- 🎨 **7.08 · Piel Kaironda «vidrio claro» (4-nov-2026, rama `feature/piel-kaironda-vidrio`, sin fusionar ni publicar)**: capa apagable `data-forma="kaironda"` sobre la piel inst, forma y paleta de Kaironda; solo index, sin esquema. Detalle en BITACORA v7.08; guardia `piel_kaironda.js`.
- 🔴 **`develop` YA TRAE LA LÍNEA 7 (medido el 14-sep-2026):** Manuel fusionó el
  13-sep la v7.02 (episodio/turno) con el guardado obligatorio 6.27 → **7.03**, y
  el cuadro de error al centro → **7.04** (`0c6d338`). O sea el párrafo de abajo
  sobre «rama paralela sin fusionar» quedó **superado**: lo que Diego prueba en
  `/dev` de la oficial es la línea 7 y develop la contiene. Lo que sigue sin
  saberse es qué versión está PUBLICADA en `/exec` (preguntar o mirar el editor).
- 🚧 **Rama `ventiladores-por-cama` — v7.05 PROGRAMADA (14-sep-2026), salida de
  develop 7.04, SIN fusionar hasta que Diego la pruebe.** La pestaña Ventiladores
  abre en una LISTA por cama (la hoja de entrega de turno en papel), con modo
  Ronda y el tablero de arrastre como tercera vista; check por cama y turno
  (hoja `CHECK_EQUIPOS`), «VM en uso» del equipo (`VENTILADORES.EN_USO`), y las
  fechas de filtro editables desde la lista con la regla **«manda la última
  edición»** (`DISP_EDIT_JSON` + `DISP_ORIG_JSON` transitorio). Se pegan index +
  servicios + api + esquema + mantenimiento y se corre `crearORepararEstructura()`.
  Detalle y trampas en BITACORA v7.05. Decisiones de Diego del 14-sep: A + ronda ·
  las dos puertas escriben · check se reinicia cada turno · bodega por nombre ·
  «puede tener VM sin uso o no existir VM en esa sala».
  · 🆕 **La misma rama trae ahora la v7.06 (14-sep), con lo que Diego devolvió al
    probarla**: ① **velocidad** —«está muy lento y de golpe me apareció que había
    guardado correctamente»: la pantalla cambia AL TOCAR y la escritura va por
    detrás (`_eqGuardar`), si el servidor rechaza se deshace y se dice, nada
    recarga la grilla entera, y cambiar de ventilador es UN viaje
    (`MOVER_VENTILADORES_LOTE`)—; ② la **ronda en su propio modal**, con elegir,
    fechar y ficha DENTRO y «← Volver»; ③ **VNI, CNAF y apoyo agregables** desde
    el ＋ de cada fila (iban con el paciente, no con la cama); ④ el **inventario
    real** de la unidad en `inventarioReconciliarSIMULACRO/CONFIRMAR`.
    🔑 Lo que lo sostiene: la ubicación de cada equipo vive en UN solo sitio del
    cliente (`EQ.eq`) y camas, bodega y selector se DERIVAN de ahí.
    · 🪤 **Los Puritan Bennett se llaman «PB 1»/«PB 2», nunca «Puritan Bennet 1»**:
    `CONFIG.HEPA_FIJO_EQUIPOS` compara por PREFIJO del nombre, así que el nombre
    largo hace que la app les pida cambio de HEPA cada 3 días.
    · 🪤 **La reconciliación deja los 20 de sala en PASILLO**, no en camas: Diego
    dio los nombres, no las camas. El «⚠️ paciente en VM sin ventilador» que sale
    en cada cama ventilada es el recordatorio, no un defecto.
    · v7.06 **NO cambia esquema**: se pegan index + servicios + api + mantenimiento,
    sin `crearORepararEstructura()` (la v7.05 sí lo pide, si aún no se corrió).
- 🚧 **Rama paralela `separacion-episodio-turno` — v7.00 PROGRAMADA (11-sep),
  esperando que Diego la instale en SU planilla nueva.** Paquete de 12
  archivos + paso a paso en `INSTALAR_PLANILLA_NUEVA.md`; detalle en
  BITACORA v7.00; plan en `PRD_EPISODIO_Y_TURNO.md`. **NO se fusiona a
  develop/main ni se pega en producción sin su OK.** Si él reporta algo de
  esa planilla, el código es el de esa rama, no el de `develop`.

🔴 **NUNCA suponer qué está publicado: preguntárselo a Diego o mirar el editor.**
El 14-ago yo di por publicada la v5.48 (lo decía la bitácora) y en realidad
corría la **v5.50**; encima `main` iba en la v5.54. Con las dos cifras malas, la
entrega que armé se calculó contra la referencia equivocada y salió incompleta
DOS veces seguidas. La cifra de abajo se actualiza cuando alguien publica —
si tiene más de unos días, se confirma antes de usarla.

- **Publicado en producción**: **Versión 38, sello 5.66-episodio** (fuente:
  el traspaso de Manuel del 20-ago, posterior a su bitácora que decía V37; el
  /exec no se pudo medir desde la sesión del 21-ago porque el proxy bloquea
  script.google.com). Incluye v5.59–v5.62, Modo Coordinación y la tanda del
  episodio; `crearORepararEstructura()` y `coordSembrarClaves()` ya corridos.
- **Pegado y con `crearORepararEstructura()` corrido (Diego, 6-sep 04:24)**:
  la v6.04 completa (index + servicios, 6-sep 08:58; el ➕ funciona en el
  hospital). **Pendiente de pegar: index + servicios de la v6.07** (trae el
  ícono de Synapse de la v6.05, el traspaso de la entrega en blanco y negro
  de Manuel de la v6.06 — su 5.86-entrega-bn-negrita estaba publicada y la
  tanda la pisó — y el arreglo del importador de gases de la v6.07: el texto
  que devuelve Drive parte etiqueta y valor en renglones distintos y el
  parser línea a línea perdía fecha, hora y PATIENT_ID; ahora reintenta solo
  la bandeja «sin emparejar» y hay `gsaDiagnostico()` para ver el texto real
  desde el editor) y **la bandeja 📥 de la v6.08** para emparejar a mano lo
  que la máquina no pudo, desde los valores que YA están en la base (se pega
  también **api**) y **la v6.09** (Hb, Hto y K⁺ a observaciones de la hoja
  impresa, que vuelve a las filas oficiales) y **la v6.10** (el último cultivo
  del episodio con su resultado, en la última fila de observaciones; ver
  BITACORA v6.10…v6.06) y **la v6.11** (revisión de las 17 plantillas de la
  unidad: diez comodines que el motor escribía y ninguna plantilla podía
  nombrar —`{intubacion}` entre ellos— más dos semillas corregidas;
  revisión publicada en
  `https://claude.ai/code/artifact/6bfc0c67-d807-4cc8-a234-f2fe6d28d85b`,
  con tres preguntas abiertas para Diego) y **la v6.12** (el aviso de versión
  del buzón lleva un resumen escrito para el equipo: catálogo `NOVEDADES` en
  `svc_notificaciones.gs` — la entrada resume LA TANDA que el equipo verá al
  pasar a ese sello, no solo esa versión, porque el servidor solo ve el sello
  que arranca) y **la v6.13** (la pantalla de carga celebra con la pose
  festejo, gorro y confeti 🎊 cuando alguien cumple —el día se recuerda en el
  navegador porque el boot llega después de pintarla— y el botón que anuncia
  crece de 62 a 92 px) y **la v6.14** (la cama 17 con los días de VM y TOT en
  0: el turno heredado copiaba el estado final del turno anterior por encima
  de la cama y la «destubaba» en silencio; ahora MANDA LA CAMA. Guardia nueva
  `pve_no_toca_los_dias` con la regla de Diego —ninguna PVE toca los relojes—
  y `revisarRelojesCama(n)` en mantenimiento para diagnosticar una cama) y
  **la v6.15** (🔴 **plantillas APAGADAS para el equipo** por pedido de
  Diego —«tuvimos problemas de experiencia de usuario negativas»—: interruptor
  `CONFIG.PLANTILLAS_ACTIVAS`, FALSE por defecto; el texto es el motor de
  siempre y el editor 📋 lo ve solo coordinación con sesión 🔐, para armar
  las 17 de la unidad. Se enciende poniendo TRUE en la planilla, sin pegar) y
  **la v6.16** (equivocarse en el select de vía aérea y volver atrás ya no
  destruye los contadores: `_snapIniEstado` guarda el estado de llegada y
  `cascadeVA` lo restaura si no hay evento declarado; PRD de Diego en
  BITACORA v6.16) y **la v6.17** (el total de VM se perdía al turno siguiente:
  `fillFormReplica` no reponía DIAS_VM_PREVIOS ni N_REINTUB, así que un
  episodio reintubado perdía su tramo anterior en silencio —«13» en vez de
  «16/13»— y eso viajaba al REM) y **la v6.18** (se probaron los 99 controles
  del panel uno por uno: `fVA` seguía perdiendo los contadores si el select
  pasaba por la opción EN BLANCO —`_vaAnterior` quedaba falsy y el deshacer no
  entraba—; 8 cascadas clínicas más no se revierten y esperan decisión de
  Diego, ver BITACORA v6.18) y **la v6.20** (lo que reportó Álvaro: la auscultación
  narraba UN ruido de los varios que se anotan —`EX_RUIDOS_JSON` se guardaba y
  nunca se leía—, en los dos motores; de paso «sin ruidos agregados» sin
  murmullo ya no sale con coma suelta. Además `{aet}`, `{reingreso}` y `{upot}`
  pasan a ser comodines —tres bloques huérfanos más, como los diez de la
  v6.11— y entran **25 comodines de dato** para poder REESCRIBIR un bloque con
  palabras propias, que es lo que pidió Diego: «quiero cambiar sedoanalgesia
  por sedado». Taller con los 95 comodines y las recetas:
  `https://claude.ai/code/artifact/2ca6d76b-8246-46f6-9638-c99cf0f8dd5a`.
  Guardia `auscultacion_ruidos`) y **la v6.19** (esas ocho se deshacen: si el
  control vuelve al valor con que se abrió el panel, lo que su cascada
  escribió vuelve también —tabla `_CASCADAS` + oyente en el formulario—;
  medido 0 de 99, y guardia nueva `panel_no_pisa_datos` que lo vigila). 🔜 **Pendiente que dejó anotado Diego**: la carilla
  2 de la hoja impresa (neuromuscular) «sale apilada, no en el formato
  correcto» — sin diseñar. **Fusionado el 6-sep**: `filtros-vence-hoy` →
  `develop` → `main`. 🔴 La rama `fix/la-vni-viaja-al-rem-hospital` de Manuel
  (puente «REM Hospital» + maqueta de pacientes ficticios) quedó SIN fusionar
  a propósito: destino externo no aprobado por Diego. Historia de la v6.04: index + servicios
  (plantillas desde el cuadro de texto, sin barra de chips; interacción P-VM
  que no se arrastra; incluye el tooltip acotado y el ícono Rx de la v6.03).
  Sin cambio de esquema. Lo que sigue describe la tanda entera:
  **v6.02-plantillas-de-evolucion** (6-sep, rama
  `filtros-vence-hoy`, que INCLUYE v6.01…v5.86). 🔴 **Se pegan 8 archivos**
  (`node build/que_pegar.js origin/main`): index (cohete) + servicios + api +
  esquema + dominio + infra + repo + mantenimiento, y UN
  `crearORepararEstructura()` (EVOLUCIONES 396 columnas; hojas
  GSA_IMPORTADAS y PLANTILLAS_EVOLUCION con sus semillas). Después, desde el
  editor: `instalarTriggerGSA()` (crea la carpeta de Drive de los PDF y el
  disparador de las 06:30) y, cuando quiera medir la marcha blanca,
  `auditoriaIntegridad()` (solo lectura). La v5.99 arregla el R1 de la
  auditoría (la cama que rota sin alta ya no pisa la evolución del
  anterior), la v6.00 es la PVE superada sin extubar (PRD), la v6.01 la
  importación del gas de la mañana desde los PDF del laboratorio y la v6.02
  las plantillas de evolución en modo chips. Detalle de cada una en
  BITACORA. Lo que sigue es la historia previa de la tanda:
  la v5.97 (5-sep). La v5.97 agrega las
  «📌 Anotaciones del turno» (constancia sin estadística, narradas en la
  evolución antes de la Nota; hora opcional) y **cambia esquema**
  (EVOLUCIONES suma ANOTACIONES_JSON al final ⇒ 394 columnas) — el MISMO
  crearORepararEstructura() de la tanda lo cubre; se pega también
  **dominio** (cambió dominio_texto). La v5.96 agrega el aviso
  📣 de coordinación al buzón (index + servicios + api, sin esquema nuevo) y
  actualiza NOTA_PARA_MANUEL.md (Diego: «dile a Manuel que no programe nada
  hasta fusionar»). La v5.95 agrega el «NE»
  del FSS-ICU según el manual oficial (hasta 2 se promedian, con más no hay
  total; guardia fss_ne — solo index). La v5.94 deriva el MOTIVO
  de las MRC/FSS que faltan desde la cooperación registrada (campana solo al
  cooperador sin medir; tooltip en tarjeta; motivo escrito en la entrega —
  sin esquema). La v5.93 agrega la alerta
  «Pendiente medir pimometría» a la campana y **cambia esquema** (CAMAS_ESTADO
  suma ULT_PS/ULT_PIM/ULT_PIM_FECHA al final + CONFIG PIMO_PS_MAX=14 y
  PIMO_VM_DIAS=21) — el MISMO crearORepararEstructura() de la v5.91 lo
  cubre. La v5.92 imprime el chip
  de la cama de la entrega invertido (cuadro negro en papel B/N) y hace
  OBLIGATORIO el criterio de la suspensión de KTM en sesión, que ahora sale
  también en la ficha de entrega (guardia ktm_suspension_motivo). La v5.91
  **cambia esquema** (hoja NOTIFICACIONES) ⇒
  `crearORepararEstructura()`, y toca servicios + api + esquema +
  mantenimiento + index: se pegan LOS CINCO.
  La v5.88 lleva «Vencen hoy» a la hoja diaria impresa y al modal; la v5.89
  arregla el botón 🩻 (copiar ANTES de window.open: la apertura consume la
  activación del clic y la copia fallaba en silencio — guardia que fija el
  orden en nota_synapse_cumple.js). Diego YA publicó la tanda anterior
  (probó Synapse en el hospital el 4-sep): esta entrega es solo el index. La v5.86 **cambia esquema**
  (KINESIOLOGOS.CUMPLE + CONFIG.SYNAPSE_URL) ⇒ `crearORepararEstructura()`;
  la v5.87 es solo index. Si la v5.86 aún no se pegó, se pega TODO junto con
  el index de la 5.87 (index + servicios + api + esquema); si ya se pegó,
  solo el index. Lo anterior pendiente (v5.67-candado) quedó incluido en
  entregas previas — confirmar contra el editor, nunca suponer.
- **Flujo de ramas vigente (traspaso de Manuel)**: rama nueva por cambio
  salida de `develop` (nombre en español) → `git merge --no-ff -m` a
  `develop` (el `-m` NO es opcional: sin él el merge queda colgado a medias)
  → PR develop→main. `git push -u origin HEAD` siempre, y
  `git branch --show-current` antes de commitear (dos sesiones sobre la
  misma carpeta ya se pisaron).
- 🪤 `mantenimiento_manuel.gs` **se borró del editor a propósito** (llevaba
  apellidos reales; ya purgado también en el repo). `que_pegar.js` puede
  volver a pedirlo: NO se re-pega salvo decisión explícita.
- Marcha blanca con datos reales desde el 1-ago-2026.

##### 🔴 Antes de armar una entrega: `node build/que_pegar.js <ref-publicada>`

El repo tiene 35 `.gs` y el editor 9, así que **qué archivos pegar no se
recuerda: se calcula**. La herramienta agrupa los cambios por archivo del
editor y avisa si cambió el esquema. Se le pasa **la referencia de lo que está
publicado de verdad** (`e48dcf4` para la v5.50), no `main` — main puede ir
adelante de producción, que es exactamente lo que pasó el 14-ago.

##### 🔍 Auditoría del guardado (5-sep-2026) — leerla antes de tocar el guardado o de hacer la estadística

Diego pidió revisar cómo se guarda la información («lo guardado no se puede
perder ni sobreescribir con otra acción que no sea guardar»; «no programes
nada, solo audita»). El detalle vive en `BITACORA.md` (entrada «Auditoría del
guardado») y el informe publicado en
`https://claude.ai/code/artifact/9446deef-c67e-464f-9fc0-21b79e38bb5a`.
Lo que hay que tener presente:

- ✅ **R1 ARREGLADO en la v5.99** (6-sep; Diego: «debería crear fila
  nueva»): `_ubicarFilaGuardado` ubica la fila por episodio y, si la de la
  clave es de otra persona, abre una fila aparte (`CAMA_n_turno~pid`). La del
  anterior queda intacta; la campana avisa las filas que siguen colgando de
  la cama. 🪤 Los lectores por cama (previa, prono, contadores) siguen SIN
  filtrar por pid a propósito (decisión del 6-ago, `checks/prono_paciente.js`).
  Pendiente de fondo que dejó Diego: «obligatorio pedir el RUT y ligar los
  eventos a ese ID y no a la cama» — es el camino para que un re-ingreso no
  estrene pid; no está programado.
- 🔴 **R3**: el backup diario solo corre si `instalarTriggerBackup` se
  ejecutó una vez — verificar el disparador es el pendiente nº1 antes de la
  estadística de fin de mes.
- ✅ C1/C2 cerrados en la v5.99: `coordCorregirFicha` y
  `guardarAsignacionTurno` corren en `conLock`. ✅ M4: `auditoriaIntegridad()`
  (mantenimiento.gs, solo lectura) busca las huellas A-E; correrla antes de
  la estadística y leer el registro. M3 (guardia neutralización↔fusión) y M5
  quedan abiertos.
- El checklist pre-estadística (①-⑦) está en el informe; incluye la
  conciliación REM (faltan las cifras de papel de agosto) y publicar la
  tanda (hoy v6.02) antes de generar cifras.

##### 🗺️ El plan de todo lo pendiente, en una página

🔌 **VIGENTE — «Cables sueltos» (11-sep-2026), el mejor punto de entrada para
retomar**: `https://claude.ai/code/artifact/b9defc45-a2cd-42da-93cf-81730e977056`
Diego lo pidió «para ir atando cables». **29 pendientes ordenados por quién los
destraba**: 7 solo él · 4 para informática · 11 decisiones suyas · 3 acordados y
listos para programar · 4 en el banco. Arriba, las tres de la semana: verificar
el respaldo, publicar la v6.24 y mirar la cama 13.
· 🪤 **Cable rescatado del plan viejo que NO estaba en esta memoria**: el 2-sep
quedó anotado que **la planilla estaba compartida como «cualquiera con el
enlace»** —y ahí viven los RUT—. No se sabe si Diego ya lo cambió; quedó en la
página como «confirmar». No dejar que se pierda otra vez.

⬛ **SUPERADO — el plan del 2-sep** queda como foto histórica de ese día (su
tanda 1, 2 y 3 ya están hechas):
`https://claude.ai/code/artifact/f12ae3e1-ea58-4e88-af4e-954d51017aa6`

- ✅ **Tanda 1**: Synapse (v5.89) + cumpleaños (v5.86/v5.90/v5.98) hechos; los
  eventos manuales se resolvieron como «📌 Anotaciones del turno» (v5.97) y la
  barra de eventos vive dentro de las plantillas (v6.02).
- ✅ **Tanda 2** (6-sep): PVE superada sin extubar (v6.00) + gases importados
  (v6.01). Un solo `crearORepararEstructura()`.
- ⏸️ **Tanda 3** (6-sep): plantillas de evolución. Los chips (v6.02) NO le
  sirvieron a Diego; la **v6.04** las lleva al cuadro de texto (📋 abajo a la
  derecha, ➕ verde al seleccionar frases, se aplica sola, comodines por dato
  y por bloque). Detalle y trampas en BITACORA v6.04.
  🔴 **APAGADAS PARA EL EQUIPO desde la v6.15 (7-sep, Diego: «volver al
  sistema anterior tal cual… la plantilla solo la verá coordinación»)**:
  `CONFIG.PLANTILLAS_ACTIVAS=FALSE`. El texto es el motor de siempre; el 📋
  solo aparece con sesión de coordinación y solo como EDITOR. Se reactivan
  para todos poniendo TRUE en CONFIG cuando las 17 de la unidad estén listas
  y revisadas (la página de revisión de la v6.11 sirve para eso). Pendiente:
  Diego debe decir QUÉ campo «no salía» en el editor.
- 🎂 **Cumpleaños: CERRADO** (Diego, 6-sep: «cierra los cumpleaños con
  Rodrigo pendiente»; el 6-sep mandó la fecha que faltaba). La lista se
  escribe directo en `KINESIOLOGOS.CUMPLE` (dd-mm) y **la escribe Diego en la
  planilla**: son datos personales de los funcionarios y este repo es
  público, así que ninguna fecha se anota aquí ni en el código — ni siquiera
  «de paso» al cerrar un pendiente.
- 🔒 Seguridad (Diego, 6-sep): la clave de Synapse la maneja el hospital (no
  depende de nosotros); **pendiente poner el repo en privado** (lo hace Diego
  en GitHub: Settings → General → Danger zone → Change visibility).

##### 🚧 RAMA PARALELA `separacion-episodio-turno` — decisiones de Diego del 11-sep-2026 (voz)

Diego respondió los cables en bloque y dio la orden: **«PROGRAMA todo lo demás,
ya que esto irá por rama paralela; lo que haré es iniciar otro Sheet con otro
nombre… es importante que esté en paralelo la rama, para no afectar el trabajo
de nadie más; luego los archivos los pego en Script. Al final dame el paquete
de documentos para subir e implementar en el nuevo archivo.»** Y: «actúa en
loop hasta terminar; si se acaba Fable sigue con el modelo siguiente».
· 🔴 **Esto NO toca producción**: rama nueva salida de `develop`, y Diego crea
UNA PLANILLA NUEVA con su propio proyecto de Apps Script donde pega los 9
archivos completos. Sus mitigaciones responden a las contras del 11-sep
(sin riesgo a la marcha blanca, sin «dos verdades» en producción, el equipo
no reaprende hasta que él decida). **No se fusiona a develop/main sin su OK.**
· **Decisiones cerradas por él (textual)**:
  - 2.1 extensión de Chrome del LIS: «se puede instalar en cualquiera» → cerrado.
  - 2.2 laboratorio CSV/TXT: «omite el laboratorio por ahora y déjalo pendiente».
  - 2.3 enlace directo Synapse: «ok» → cerrado como está.
  - 2.4 PWA + login real: «hay que hacerlo pero de forma que no afecte al uso
    diario, quizás una rama paralela y progresar con el login y PWA». ⚠️ Sigue
    bloqueado por informática (correo institucional) y decisiones suyas; NO
    entra en esta tanda — ver la nota al final.
  - 3 «arranca las escalas» → T1 en marcha.
  - **SBC exige FSS-ICU**: «del episodio, al menos 1; eso quiere decir: lo
    evalué, después lo traté» → basta UN FSS en el episodio (no por turno).
    Bloqueo suave: cliente y servidor rechazan SBC sin FSS, y el mensaje
    manda a medirlo ahí mismo (el FSS está en el mismo formulario).
  - **Panel de extubación**: «mejor que anuncie a la entrada para evitar
    problemas» → fila «¿Qué pasó hoy con la vía aérea?» arriba; el TEXTO
    sigue cronológico como su ejemplo (no lo cambió).
  - **Línea fina de ventilación y cultivos: «ambas»** → parámetros = turno;
    vía aérea y soporte = episodio y solo los cambia un evento. Cultivos =
    serie fechada (como se propuso) y además hito en la línea de tiempo.
· 🔑 **ESTRATEGIA TÉCNICA: migración ADITIVA, no destructiva.** Las 396
columnas de EVOLUCIONES no se tocan (testEsquema las asserta). Se agregan
fuentes nuevas —hoja `EVALUACIONES` (serie fechada con firma), `DATOS_JSON`
en `TIMELINE`, `ULT_*_FIRMA` en CAMAS_ESTADO— y el turno SIGUE escribiendo
sus columnas cuando el dato se mide EN ese turno (eso es verdad). Lo que se
corta es la HERENCIA de evaluaciones al turno siguiente (la foto retocada).
Los 27 archivos que leen EXT_OCURRIO no se reescriben: la fila de eventos
del panel ESCRIBE esas mismas casillas, y además el hito estructurado. Así
la batería sigue verde y cada consumidor migra cuando toque.
· ✅✅ **PROBADA POR DIEGO EN SU PLANILLA NUEVA Y APROBADA (12-sep-2026,
textual): «revisé y está bueno, me gustó; igual podría pulirse pero por
ahora bien».** O sea la v7.00 pasó la prueba de terreno. **NO dijo que se
fusione**: sigue sin fusionar a develop/main hasta que él lo pida.
🔜 **Pendiente suyo**: decir QUÉ pulir — no dio detalle y no se le sacó
lista para no interrumpirlo. Preguntárselo cuando retome.
· 🪤 **Al instalarla tropezó con el DESPLIEGUE, no con el código** (11-sep):
la app mostraba «No se pudo verificar la conexión con el servidor» con el
servidor sano. Ese mensaje es el overlay de `mostrarLogin()` con
`LOGIN_UI_ACTIVO=false`, y sale cuando GET_BOOT **y** WHOAMI fallan — o sea
cuando `/exec` sirve una versión desplegada anterior al pegado. Herramienta
nueva `herramientas/diagnostico.gs` (autocontenida, se pega como archivo
suelto y funciona aunque falten archivos): revisa planilla vinculada,
archivos del editor, hojas, CONFIG, un WHOAMI real y la publicación, e
imprime **la URL que Apps Script sirve de verdad** para compararla con la
que se tiene abierta. Se resolvió sin tocar código.
· ✅ **HECHO (11-sep-2026, sello `7.00-episodio-y-turno`)**: T1-T7 completas,
guardia `episodio_turno.js`, 125 verdes. Paquete y paso a paso en
`INSTALAR_PLANILLA_NUEVA.md`. Lo que trae, en BITACORA v7.00.
· 🔴 **Corrección que hay que decirle a Diego (ya va en la entrega)**: la fila
heredada NO afirmaba «MRC 33 evaluado hoy» — `fillFormReplica` no hereda las
evaluaciones (solo las recarga si `EVAL_FECHA` es hoy). Lo que faltaba de
verdad era la firma y la serie. No repetir la afirmación de la «foto retocada».
· 🪤 Para probar guardias con navegador: `function guardar()` no se puede
`delete` de `window` (guardar la real aparte); el simulador tiene el reloj en
julio (las fechas del navegador se arman con SU `hoy()`); y el catálogo
`NOVEDADES` no admite comentarios entre la llave y la primera clave.

##### 🧩 QUÉ TRABAJO DE MANUEL ESTÁ DENTRO (medido el 12-sep-2026, lo preguntó Diego)

Diego pidió que la fusión «incluya también el último trabajo de Manuel». Se
midió rama por rama **por contenido** (`git log --cherry-pick --right-only`),
no por nombre:

| Rama de Manuel | Estado |
|---|---|
| `feature/resiembra-plantillas` (7-sep) | ✅ **FUSIONADA el 12-sep** en `v7-episodio-turno-con-relojes`. Es su último trabajo: `_plantResembrar` + `plantillasResembrarSimular/AplicarAhora` en `svc_plantillas.gs`, y la guardia `resiembra_plantillas.js`. |
| `entrega-blanco-negro-linea-tiempo` (2-sep) | ✅ **Ya estaba**: su contenido se traspasó en la v6.06 (la negrita vive en `svc_entrega.gs:206+`). Los commits figuran «sin equivalente» porque el traspaso se reescribió, no se cherry-pickeó — **no hay nada que fusionar**. |
| `manuel/velocidad-arranque` (6-ago) | ✅ **Ya estaba**: el memo de CONFIG es `_CFG_MEMO`/`_memoReset` (esquema ~629) con su guardia `memo_config.js`. |
| `manuel/tablero-lee-solo-sus-columnas`, `manuel/velocidad-y-entrega-turno`, `fix/vni-en-el-601171`, `fix/orden-texto-evolucion` | ✅ Sin nada pendiente. |
| 🔴 `fix/la-vni-viaja-al-rem-hospital` (25-ago) | ❌ **NO fusionada, a propósito.** Manda el REM del mes a un destino EXTERNO («REM Hospital») y trae una maqueta con pacientes ficticios. Destino externo **no aprobado por Diego**: sacar datos clínicos fuera exige su decisión explícita (Ley 19.628). **No se fusiona por «incluir lo de Manuel»: hay que preguntárselo nombrando qué hace.** |

##### Esperando decisión de Diego

- ✅ ⏱️ **FECHA DE INGRESO ESCRITA (fecha + hora, sugerida = AHORA) Y DÍAS DE VM
  POR BLOQUES DE 24 h — PROGRAMADO en la v6.26 (11-sep-2026), rama
  `ingreso-manual-y-vm-por-horas` salida de `develop` (incluye la v6.25 de la
  hoja), SIN fusionar hasta que Diego la pruebe.** Pedido textual: «la fecha de
  ingreso y días de VM no están coincidiendo con el otro programa… que se
  contabilicen con la fecha de ingreso registrada de forma manual, fecha y hora…
  la sugerencia es la fecha ACTUAL, no la del turno… los días de VM se cuentan
  respecto a las horas de VM: hora de ingreso si vienen ventilados, o fecha y
  hora de intubación». Respondió **«1 sí»** (la ESTADÍA sigue por calendario
  como BUDA; solo la VM pasa a horas ÷ 24) y «luego programa la hoja».
  · **Regla vigente**: `diasVMReloj` (servidor) / `diasVMCli` (index) = bloques
  completos de 24 h desde `TS_INICIO_SOPORTE` (ingreso si llegó ventilado,
  intubación si no) hasta AHORA en la tarjeta y hasta la hora en que PARTE el
  turno en la hoja del turno (`_tsInicioTurno`, CONFIG). Sin hora guardada ⇒
  calendario. **Interruptor `CONFIG.VM_POR_HORAS`** (TRUE; FALSE = calendario
  sin pegar nada). El campo «Fecha ingreso» viaja como `PAC_FECHA_INGRESO`,
  transitorio como `PAC_RUT` (EVOLUCIONES sigue en 396); el reloj de ingreso
  solo manda cuando ese campo vino (`_ingresoEscrito`).
  · 🔴 **Consecuencias que se le dijeron**: VM + VNI ya no suman exacto la
  estadía (la garantía de la v5.35 queda solo con el interruptor en FALSE, y
  así la prueban `dias_estadia` y `dias_soporte`); un intubado ayer a las 14:00
  marca 0 hoy; el REM/`DIAS_VM_TOTAL` baja hasta un día por episodio. Los
  archivados no cambian.
  · **Dato pendiente**: la tabla de relojes de producción. `tablaRelojes()`
  (mantenimiento, y `relojes.gs` suelto para pegar hoy) imprime por cama las dos
  fechas y los dos conteos, sin nombres ni RUT; Diego la copia y se coteja con
  el otro programa. La pregunta ② (cómo cuenta la VM «el otro programa») sigue
  sin respuesta explícita: si la tabla no cuadra, es lo primero que mirar.
  · 🪤 Guardia `vm_por_horas.js`. Trampas: `SHIFT` sale del reloj real (fijar
  `'Dia'` en bancos con navegador); el simulador trae camas sembradas
  (`repoActualizar`, no `push`); `guardado_viajes` compara contra un árbol
  base, por eso el reloj de ingreso está gateado al campo nuevo.

- 🔴 ✂️ **EL PANEL DEBERÍA ANUNCIAR EL EVENTO PRIMERO — caso real de terreno
  (Diego, 9-sep-2026).** «Un paciente que estaba para extubar se extubó, pero se
  le cambió la vía aérea y no se le hizo PVE ni pasó por Extubación, lo que
  ensuciaría mucho los resultados.» Pidió ideas; **no se programó nada**.
  · 🪤 **LO QUE HAY QUE SABER ANTES DE DISEÑAR: la app YA DETECTA ese caso, y
  lo deja pasar igual.** `_avisosTransicion()` (index ~6485) compara la vía
  aérea de llegada con la de salida y levanta textual: «Venía con TOT y quedó
  con —, pero no hay extubación registrada». El modal ⚠️ dice **«Nada se
  bloquea: puedes guardar igual»** y trae el botón **«Guardar igual»**
  (`transAvisoGuardar`, ~6511). O sea el problema **no es de detección: es que
  la salida cuesta un clic y no pide ninguna razón.**
  · 🔴 **Y el aviso vive SOLO en el cliente.** El servidor no revisa la
  transición: `dominio_validacion.gs` valida la PVE y el tipo de extubación,
  pero nadie compara la vía aérea de entrada con la de salida. Una fila así
  entra a la base sin que el servidor se entere.
  · **Por qué ensucia de verdad, medido en el código**: todos los consumidores
  cuentan la extubación por **`EXT_OCURRIO`** (REM, estadística, entrega,
  tiempo extubado) — con la casilla sin marcar, **para las cifras esa
  extubación nunca ocurrió**. Y además **no se cierra el tramo de VM**:
  `DIAS_VM_PREVIOS` solo se sella cuando `_extOcurrio()` es verdadero (index
  ~6875), así que los relojes siguen corriendo sobre un paciente ya extubado.
  Son dos contaminaciones distintas de un mismo olvido.
  · 🔑 **CONEXIÓN QUE NO HAY QUE PERDER: esto ES la tanda D**, que quedó
  detenida en el mockup (ver más abajo) porque **«la barra de plantillas absorbe
  la fila de eventos»**. Pero las plantillas quedaron **APAGADAS para el equipo
  en la v6.15** (`PLANTILLAS_ACTIVAS=FALSE`), o sea **lo que iba a tapar este
  hueco está desactivado**: por eso el hueco sigue abierto. Su opción **D2
  (tres celdas previo → evento → queda con)** es casi exactamente lo que Diego
  está describiendo ahora, incluido el «queda con…» de su ejemplo.
  · 📖 **Su ejemplo de texto, textual (9-sep)**: «paciente en proceso de
  Weaning, cuadro agudo resuelto, sin sedación, GCS 11, HDN estable; hoy con
  mínimo soporte ventilatorio y en condiciones de realizar PVE, por lo que se
  realiza sin incidentes; posterior a eso se progresa a extubación programada
  según protocolo; evoluciona favorablemente hasta el momento. Queda con… todo
  deglución…».
  · ❓ **Lo que hay que separar al diseñarlo, porque su mensaje mezcla las dos
  cosas**: el **PANEL** anuncia el evento de entrada (primero «¿qué pasó con la
  vía aérea?», después el detalle), pero el **TEXTO** de su ejemplo va en orden
  CRONOLÓGICO y nombra la extubación al medio, no al principio. Confirmarle
  cuál quiere en cada lado antes de programar: son dos cambios independientes y
  el texto ya lo arma `genTexto` en ese orden.
  · 🔜 **Pendiente de dato, no de diseño**: preguntarle **qué cama/paciente
  fue**, porque esa evolución ya guardada sigue con `EXT_OCURRIO` en falso y
  con el tramo de VM abierto. Hay que repararla **antes de la estadística de fin
  de mes**, y de paso ver si hay más casos así (`auditoriaIntegridad()` no busca
  esta huella hoy — sería huella nueva).

- 🔴 📋 **LAS ESCALAS PRE-UCI NO SE APLICAN PORQUE NO SE VEN — PRD dictado por
  Diego (10-sep-2026).** Su historia, textual: el kinesiólogo recibe un ingreso
  y llena todo; **al día siguiente otro colega quiere aplicar una ECF «pero no
  sabe dónde, por lo tanto no lo aplica y se pierde el dato»**, y así hasta que
  el paciente egresa «y nunca se supo cuál era la escala clínica de fragilidad
  que el paciente traía». Lo llamó **«requisito diferenciador respecto a la
  planilla vieja»**. Pidió ideas; **no se programó nada**.
  · **Las escalas son tres y ya existen**: **Barthel** (`fBarthel`), **ECF** =
  escala clínica de fragilidad (`fEcf`) y **Charlson** (`fCharlson`), las tres
  con su calculadora 🧮 (`abrirEscala`). 🪤 Al dictar por voz «ECF» sale
  transcrito como **«cartel»** y «FCIQ»; es la misma escala.
  · 🔴 **EL PLIEGUE LO PIDIÓ ÉL, y ahora cobra.** El bloque `#fPreUci` está
  plegado desde ago-2026 por pedido suyo — el comentario del código lo dice:
  «se llenan UNA vez al ingreso y después solo estorban arriba del formulario».
  Se resume en `#fichaChip` («✏️ Editar ficha»). O sea **no es un olvido de
  diseño: es un intercambio que se dio vuelta** — plegado dejó de estorbar y
  pasó a costar el dato. Decirlo así cuando se retome, sin buscar culpable.
  · 🔑 **EL HALLAZGO QUE DESTRABA TODO: las tres escalas YA SON DEL EPISODIO,
  no del turno.** `BARTHEL`, `ECF` y `CHARLSON` son columnas de **CAMAS_ESTADO**
  (esquema ~315 y ~323, con el comentario «persisten con el episodio, se cargan
  al abrir»); en la evolución viajan como `PAC_BARTHEL`/`PAC_ECF`/`PAC_CHARLSON`.
  **Consecuencia**: medir una ECF **no necesita el modal de evolución** — el dato
  ya tiene su casa fuera del turno. Un botón en la tarjeta de la cama (donde ya
  viven Synapse y cobas) puede escribirla directo al episodio. Eso responde solo
  su problema 2.
  · **Lo que pidió en pantalla**: al ingresar, un módulo individual (nombre, RUT)
  y después el modal; arriba **una franja/banner a lo ancho** con los datos
  personales (y quizá los días de VM); y las escalas pre-UCI **detrás de un
  botón con ícono propio** que despliega al hacer clic — «un ícono diferenciador
  de ECF o de Barthel». 🪤 `#fPreUci` usa `display:contents`, así que **mover
  esos campos es cambio de presentación, no de datos**: siguen en el formulario
  y su valor viaja igual.
  · 🗂️ **DIEGO LO AMPLIÓ EL 10-sep A LA SEPARACIÓN EPISODIO / TURNO (voz)**:
  «hay datos que van al episodio y otros que son la evolución diaria… son dos
  cosas completamente distintas». Barthel, ECF y Charlson se miden **una vez**
  (pueden diferirse días). MRC, FSS-ICU, CPAx y Pimáx **se repiten** —«a los 7
  días debería volver a medir MRC»— y propuso columnas «MRC 1, MRC 2, MRC 3»
  ligadas al episodio, no al turno, **sin fecha fija** porque «hay veces que hay
  cambio clínico y uno lo puede evaluar antes». La **AET** también «podría ir
  al episodio, porque durante esa hospitalización se adecuó». Al turno le
  quedan «conciencia, hemodinámica, parámetros ventilatorios». Su motivación,
  textual: «se han perdido datos y eso me tiene bastante preocupado… ejemplo,
  las PVE y las extubaciones… ojalá poder solucionarle el problema al usuario,
  que sea mucho más intuitivo». Pidió **una tabla** de qué va a cada modal y
  el feedback de ventajas. 🪤 Por voz: «cartel» = ECF, «Richardson» = Charlson,
  «FC cinco / FS ESIQ» = FSS-ICU, «CPACS PIMP» = CPAx y PIM.
  · 📄 **La tabla está publicada, familia por familia con las columnas reales**:
  `https://claude.ai/code/artifact/271fd6dd-2be1-46fc-a6b8-5156ac997e00`.
  Tesis: **no son dos casas sino cuatro** — episodio (una vez) · **serie
  fechada** (N veces, cada una con fecha y firma) · **evento** (un hecho a una
  hora) · turno (cómo está hoy). Cuenta gruesa: ~un tercio de las 396 columnas
  no pertenece al turno; es justo lo que hoy se hereda en ámbar cada 12 h.
  · 🔑 **La conexión con sus pérdidas**: PVE, extubación, TQT, prono y decanulación
  son EVENTOS guardados como casillas de la fila del turno — por eso solo
  existen si el turno los marca (la cama 13). Como evento del episodio (el
  `TIMELINE` ya existe), la vía aérea solo cambia por evento y el REM y el reloj
  leen de ahí. Y las escalas como serie fechada hacen que el dato que falta **se
  vea faltando** (ícono pendiente), que es la única forma de que se mida.
  · **Sobre «MRC 1/2/3»**: recomendado guardar la FECHA y derivar el ordinal
  (1ª, 2ª, 3ª): sin tope, los 7 días son alerta y no candado
  (`EVAL_DIAS_ALERTA` ya existe), y la hoja UCI, la tarjeta y el «de egreso»
  del archivo salen de la misma lista. `ULT_MRC/ULT_MRC_FECHA/ULT_FSS/ULT_PIM`
  ya son «la última de la serie»: la serie es la generalización, no un invento.
  · 🔴 **ESTO ES LA RAMA `rediseno-formulario-bloques` v0.3** («ficha del
  episodio separada» + «evaluaciones fechadas en vez de columnas del turno»),
  pausada por Diego el 10-ago. La misma conclusión llegando por el terreno.
  Camino recomendado: **no el big-bang de la rama, sino por tandas, una casa a
  la vez**, cada una con su `crearORepararEstructura()` y su inventario de
  consumidores — ① series + banner con íconos (cierra ECF/Barthel/MRC-7-días,
  no toca ventilación) · ② eventos como fuente de verdad (cierra la cama 13; ES
  la tanda D y necesita sus respuestas del 2-sep) · ③ estado del episodio
  fuera del turno (cierra el ámbar) · ④ recién ahí reordenar el modal.
  · ❓ **Tres preguntas abiertas para pasar de la tabla al PRD**: si la línea
  fina de ventilación está bien (parámetros = turno; vía aérea y soporte =
  episodio y solo los cambia un evento — es lo más invasivo); cultivos como
  serie o como evento; y si se parte por la tanda ①.
  · ✅ **ACORDADO EL 11-sep — LA FIRMA VIAJA CON LA MEDICIÓN («dale»)**. Diego:
  «ocupamos el valor del colega pero debemos saber quién firmó… al lado de la
  fecha podrían salir sus iniciales, pero el dato lo ocupa cualquiera para sus
  fines». **Medido: hoy falta.** El episodio arrastra `ULT_MRC`+`ULT_MRC_FECHA`,
  `ULT_FSS`+`ULT_FSS_FECHA`, `ULT_PIM`+`ULT_PIM_FECHA` — **ninguna columna de
  quién**; la entrega imprime `MRC-SS 36 (02-09)` (`svc_entrega.gs:295`). La
  firma existe pero se queda en la fila de la evolución (`PLAN_FIRMA_KINE`):
  recuperable buceando, invisible donde se usa el dato. Queda
  `MRC-ss 36 · 02-09 · MCC`. **Sumado a la tanda de las escalas.**
  · 🔑 **REGLA QUE FIJÓ DIEGO: la firma es PROCEDENCIA, NO PROPIEDAD.** No
  restringe quién puede usar el valor —cualquiera lo cita para sus fines, que
  es lo correcto clínicamente—, solo dice de dónde salió. Y separa **dos firmas
  que hoy se colapsan en una**: quién MIDIÓ (MCC, 02-09) y quién EVOLUCIONA hoy
  citándolo. 🪤 Sin login, esas iniciales son la firma DECLARADA en el
  formulario, no una identidad verificada (lo resolvería el PRD de la PWA).
  · ✅ **Y EL PUNTO 4 (el registro firmado) SE CAYÓ — se da vuelta, 11-sep.**
  Diego lo rebatió con clínica («el paciente tenía un MRC de 33 de hace varios
  turnos; ese número es el que tengo y el que me sirve») y el código le da la
  razón: `EVAL_FECHA: v('gDate')||hoy()` (index ~7011) graba **la fecha del
  TURNO, no la de la evaluación**, así que hoy la fila heredada ya afirma «MRC
  33, evaluado hoy, firmado por mí» cuando se midió hace cinco turnos y otra
  persona. **La foto firmada YA está retocada y la serie es la que la arregla**:
  el valor queda una vez con su fecha y firma reales y la evolución lo CITA.
  Lo único que queda de la objeción lo cubre la regla madre (una corrección no
  reescribe el texto de una evolución vieja).
  · 🔴 **CORRECCIÓN CLÍNICA DE DIEGO QUE CAMBIA EL MODELO (11-sep): la ECF, el
  Barthel y el Charlson NO son serie.** «La escala clínica de fragilidad no va a
  cambiar durante la estadía, es la que es, porque es previa a la UCI; si hay
  alguna corrección se corrige el mismo dato, no sería un dato nuevo.» O sea son
  **dato único corregible del episodio** (estado pre-UCI), y solo MRC, FSS,
  CPAx, Pimáx y mecánica respiratoria llevan historial fechado. Yo las tenía
  como serie en la tabla: **estaba mal** — habría dejado tres ECF del mismo
  paciente sin saber cuál vale. El criterio de si algo lleva historial es
  clínico, no técnico.
  · ✅ **Y SU PREGUNTA CLAVE RESPONDIDA: el vínculo es el EPISODIO, y ya existe.**
  La hoja `TIMELINE` ya tiene `ID_HITO · ID_CAMA · **PATIENT_ID** · FECHA ·
  TURNO · TIPO · TEXTO · AUTOR · AUTOR_EMAIL · TIMESTAMP`, y
  `_reetiquetarEpisodioACama` ya la re-estampa en los traslados: la amarra está
  probada. **Lo que falta no es el vínculo sino el DETALLE** — hoy el hito
  guarda TEXTO libre; para ser fuente de verdad necesita los datos
  estructurados al lado (hora, tipo, con qué queda, motivo). Es una columna
  nueva en esa hoja, no una hoja nueva. 🪤 `PATIENT_ID` amarra dentro de UN
  episodio: un re-ingreso estrena pid, así que unir a la PERSONA entre
  episodios es el RUT — el pendiente que él mismo dejó en la auditoría.
  · ❓ **SU PROBLEMA 2, RESPONDIDO CON PRECISIÓN** («si uno quiere solo hacer ECF
  igual abre el modal completo y puede causar pérdida de información respecto a
  la evolución anterior»). Verificado: **la evolución anterior NO se puede
  pisar** — `fillFormReplica` solo PRE-LLENA el turno de hoy desde la previa, y
  el guardado escribe en la fila del turno actual. Pero hay **dos riesgos reales
  y son otros**:
    ① **Turno nuevo**: abrir y guardar solo para anotar una escala **fabrica una
    evolución completa que nadie evaluó** — todo lo heredado (sedación,
    hemodinamia, ventilación) se guarda como si fuera de hoy. No se pierde el
    ayer: se inventa el hoy, que para la estadística es peor.
    ② **Reabrir una evolución YA GUARDADA**: los botones no heredables se
    desmarcan y hay que re-marcarlos a mano. 🔴 **Eso choca con el punto 9, que
    él mismo cerró el 5-sep con «déjalo como Manuel»** — y una escala es
    justamente el motivo por el que alguien reabriría una evolución guardada.
    **Al retomar esto hay que reabrir el punto 9 con él.**

- ✅ 🔔 **Buzón + campana: PROGRAMADOS en la v5.91** (4-sep; Diego aprobó el
  mockup y fijó el formato de alerta «HME vencido (fecha en que vence) ·
  cama 7 · rótulo 31-08» y la regla del registro: de SOLO AGREGAR, nada se
  pisa — hoja NOTIFICACIONES + guardia buzon_campana). Esperando su prueba
  en la mañana. Pendiente del área: el «aviso de coordinación» desde 🔐.
  Historia original:
- 🔔 **Buzón de notificaciones + campana de alertas en la barra superior**
  (pedido de Diego, 4-sep-2026). ✅ **Reparto APROBADO por Diego el 4-sep**
  («okye me parece»): la **campana** agrega lo
  que la app YA calcula regado por las vistas (HME/Trach Care vencidos,
  evaluaciones envejecidas >EVAL_DIAS_ALERTA, VM en cama sin ventilador
  ~13901, mantención por vencer ~13729, cierre de año) — se limpia sola al
  resolverse porque es cálculo en vivo, sin estado de leído; el **buzón**
  lleva lo humano (notas 📌 del turno, cumpleaños, avisos de coordinación,
  «se publicó vX.Y») con leído/no-leído POR NAVEGADOR (localStorage; no hay
  login, así que no puede ser por persona). Nada sale por correo. ✅ **Día uno
  APROBADO por Diego (4-sep)**: notas 📌 + cumpleaños + avisos de versión.
  ✅ **El «aviso de coordinación» quedó PROGRAMADO en la v5.96** (5-sep,
  «prográmalo»): tarjeta 📣 en el panel 🔐 con sesión activa → COORD_AVISO
  (exige la sesión EN EL SERVIDOR, como toda COORD_*) → tipo `coord` en el
  buzón con la firma; guardia 3d en buzon_campana. **Siguiente paso: mockup de la barra con campana y buzón**
  (enviado, esperando su OK visual antes de programar).

- ✅ 🏷️ **Filtros: declarar LO QUE VENCE HOY — RESUELTO en la v5.87** (4-sep,
  Diego eligió la opción B del mockup). Al programarla apareció que el chip
  del formulario (`calcInsumosDias`) era un QUINTO consumidor que la
  corrección del 10-ago no alcanzó: avisaba una noche TARDE (`d===dur` en vez
  de `frec-1`), contradiciendo al panel «Cambios de esta noche» — probable
  raíz de la confusión. Detalle en BITACORA v5.87; guardias `disp_fecha`,
  `dispositivos_reglas` y `hepa_fijo_y_orden_texto` alineadas. Historia
  original del pedido:
  (pedido de Diego, 4-sep-2026, con PRD dictado). Su rutina real: él sabe
  qué FECHAS DE ETIQUETA caducan hoy y recorre el libro buscando
  coincidencias — hoy 03-09 vence el HME etiquetado 02-09 (día 2) y el
  Trach Care/HEPA etiquetado 01-09 (día 3); lo nuevo se etiqueta 04-09
  porque el cambio es en la madrugada del día siguiente. **La aritmética de
  su ejemplo CUADRA con las reglas vigentes de la app** (HME día 2, Trach
  Care/HEPA día 3, cambio nocturno): no cambia ninguna regla, cambia la
  REDACCIÓN. Textual: «no me interesa con qué fecha debería quedar… se ha
  prestado para confusión». En el apartado de filtros del formulario, en
  vez de proyectar la fecha futura de cambio («Cambio: 04-09»), declarar la
  coincidencia como en el libro: «vence hoy lo etiquetado el 02-09». El
  panel «Cambios de esta noche» (GET_CAMBIOS_NOCHE) ya hace la lista por
  cama y se mantiene. Mockup/opciones enviadas, esperando su elección.

- ✅ 🎂 **Pose cumpleañera de Don Mauri: APROBADA e INTEGRADA en la v5.90**
  (4-sep). Es la pose `festejo` de Diego con gorro/confeti compuestos encima
  — novena pose `cumple` en `MAURI`; con la mascota persona reemplaza al
  emoji-gorro (que queda solo para Servi). Guardia en nota_synapse_cumple.

- 🔴 **Tandas C y D (eventos manuales + reintubación) — DETENIDAS EN EL
  MOCKUP esperando 4 respuestas** (2-sep-2026; Diego pidió «recuérdamelo
  después», estaba en capacitación). Mockup publicado:
  `https://claude.ai/code/artifact/52e36ecd-92dc-404e-9ce0-3b212be81f70`.
  Ya decidido por él: A+B ejecutadas (texto tal cual + REM conciliación,
  v5.85 en `develop`/`main`), y **el evento manual SÍ entra en el texto de
  la evolución**. Falta que elija: ① Tanda C: ¿C1 bloque «📌 Eventos del
  turno» (recomendada) o C2 botón al costado? ② Tanda D: ¿D1 fila de pills
  bajo Vía aérea (recomendada), D2 tres celdas previo→evento→queda, o D3
  casilla mínima? ③ Alcance de D: ¿la fila reemplaza también
  intubación/extubación o SOLO reintubación? ✅ La ④ ya la respondió
  (4-sep-2026): **el catálogo de motivos de `fReintubRaz` está bien como
  está**. Ojo: la barra de plantillas absorbe la fila de eventos de la
  tanda D, así que ② y ③ probablemente mueren con ella — confirmarlo al
  programar. Con lo que falte se programa (guardias
  nuevas para ambas tandas; las columnas REINTUB_* y el tiempo extubado se
  conservan tal cual). Pendiente hermano: cifras del REM de papel de agosto
  para correr la conciliación.
- 🖋️ **CÓMO SE VEN LAS PLANTILLAS EN TRAKCARE — detalle de terreno de Diego
  (2-sep-2026), para cuando se retome el diseño de la selección**: el ícono de
  plantillas está en la **esquina inferior derecha del cuadro de texto**; ahí
  aparecen todas, codificadas. Para **agregar una nueva se SELECCIONA texto**,
  lo que habilita un **botón verde en la esquina inferior izquierda** que
  permite personalizarla. Su idea propia encima: que lo que la app ya sabe
  **aparezca como sugerencia al dejar un espacio para autocompletar**.
  · **La otra opción que él plantea**: que salga la evolución personalizada (o
  la de la unidad por defecto) y que **abajo se pueda formatear con el formato
  personalizado por evento**, ya que viene con información prellenada.
  · 🔴 **«Esto es lo que más me está complicando por ahora — déjalo para el
  último.»** O sea: el CATÁLOGO de plantillas por caso se puede ir armando,
  pero **CÓMO SE SELECCIONAN es la tarea abierta** y no se programa hasta que
  él lo cierre.
- 🆕 **Plantillas de evolución tipo TrakCare** (2-sep-2026, idea de Diego
  desde una capacitación). **Diego ya eligió: la B** (plantilla personal con
  comodines) **fusionada con la A** — «plantillas personalizadas desplegadas
  por caso… eso igual es personalizado». O sea A y B dejan de ser dos
  caminos: una plantilla es **de una persona Y tiene un caso que la ofrece**.
  Mockup con la evaluación de TrakCare y el diseño:
  `https://claude.ai/code/artifact/f812cb92-ac90-4950-bc5c-e91188b378d0`.
  Sus dos casos, textuales: ① **barra de chips arriba, «al estilo donde
  están las fases»**, para elegir evento o plantilla — el evento/fase
  **pre-selecciona** la plantilla (esto **absorbe la fila de eventos de la
  tanda D**); ② **la cama asignada a un colega evoluciona con la plantilla
  que él definió** — la cañería ya existe: el tablero de turno reparte
  camas→firma y el formulario abre con esa firma (`renderFases`/Turnos,
  index ~11711 y ~10312). Regla de oro que él fijó: **«el formulario aporta
  datos que son rellenables, lo demás es narrativa»** — el comodín se
  rellena solo, a diferencia de TrakCare.
  · 🔍 **Lo que se aprendió mirando el TrakCare real** (fotos del ambiente
  UAT, módulo `epr.CannedText`): es una biblioteca de textos enlatados con
  **huecos literales que el médico rellena a mano** («Paciente se reintuba a
  las **x** hrs por **motivo**»); **inserta crudo al cursor** (quedó
  `holaPaciente se reintuba…`, sin espacio ni mayúscula); alcance por
  usuario («Guardado por / Guardado para: Usuario»), lo que confirma los dos
  estantes; códigos crípticos por iniciales (`RHMAB1`, `iUEH`, `LGM1`) y
  lista paginada sin filtro; y **los typos guardados se replican** en cada
  ficha («embaazada», «compromispo», «anamanesis»). De ahí salen cinco
  no-objetivos y sus guardias futuras.
  · **Cerrado el 2-sep**: varias plantillas **por caso Y por colega**; el
  catálogo **se filtra al seleccionar la cama** (primero las del colega
  asignado, luego las de la unidad, y las **de otros colegas al final** —
  se pueden usar igual); usar la plantilla de otro NO cambia la firma.
  · 🔴 **Corrección clínica de Diego**: «el proceso de weaning es un proceso
  largo, **no siempre define extubar**». O sea **la fase es del PACIENTE**
  (dura semanas, se hereda) **y el caso de la plantilla es del TURNO**. Un
  caso «Weaning» a secas estaba mal. Catálogo propuesto de 13 casos anclado
  a lo que el formulario YA registra: VM sin destete (`PVE_VAL='nc'`) ·
  Destete diferido (`PVE_VAL='no'` + una de las 9 razones de `fPveSCraz`) ·
  PVE fracasada (`PVE_RESULTADO='frustra'`) · Extubación (`'superada'`) ·
  Post-extubación · Reintubación · TQT · Destete por TQT · Decanulación ·
  Ingreso · Prono · Rehabilitación · Sin novedades.
  · 🔑 **Decisión de diseño para que el catálogo no explote**: el grado del
  destete NO abre casos nuevos, viaja como comodín `{weaning_grado}`. La
  app ya lo calcula en **`_weanClase`** (index ~4513): *difícil* = ≥1 PVE
  fracasada, *prolongado* = ≥3 fracasos o >7 días desde la 1ª PVE; hoy solo
  pinta la tarjeta de cama.
  · ✅ **TODO CERRADO por Diego el 2-sep**: el catálogo de 13 casos está
  bien (si faltan, avisa después) · **«PVE superada sin extubar» SÍ existe**
  (ver la regla clínica más abajo) · cada colega edita las suyas y hay **un
  juego de la unidad** de respaldo «por si alguien no quiere», editable
  **solo por coordinación** · **la barra SÍ reemplaza la fila de eventos de
  la tanda D** («así anunciamos de entrada qué plantilla utilizaremos por
  defecto»).
  · ✅ **Confirmado por Diego el 4-sep-2026**: los motivos de «PVE superada
  sin extubar» del PRD **están bien**, y el catálogo de motivos de
  reintubación actual también. Esas dos preguntas quedan cerradas.
  · ✅ **Cerrado por Diego el 4-sep-2026 — el EDITOR de plantillas tiene DOS
  puertas** (eligió la opción 1): un ícono en el cuadro de texto de la
  evolución (como TrakCare, abre con el caso actual preseleccionado) Y una
  sección «Mis plantillas» para gestionarlas todas. Reglas de configuración
  propuestas y aceptadas con esa elección: nadie parte de página en blanco
  (duplicar la de la unidad/colega, o «guardar esta evolución como
  plantilla»); comodines SOLO por menú, jamás tipeados (typo = plantilla
  rota en silencio, lección TrakCare) y un comodín desconocido rechaza el
  guardado; vista previa obligatoria con paciente de ejemplo; nombre
  legible + caso obligatorio; la primera carga son las 13 de la unidad ya
  redactadas. ✅ **La SELECCIÓN quedó decidida el 5-sep: BARRA DE CHIPS,
  «por mientras»** («la selección de plantilla… como chips, por mientras, y
  después lo vemos con posterioridad») — la tanda 3 quedó desbloqueada; la
  evolución-tipo automática queda en el banco para revisarla después.
  · 📄 **Los dos PRD ya están escritos y esperan su visto bueno**:
  `PRD_PLANTILLAS_EVOLUCION.md` y `PRD_PVE_SUPERADA_SIN_EXTUBAR.md` (con
  historia, no-objetivos, flujo hoy→mañana, inventario de consumidores y
  pseudo-código). Leerlos ANTES de programar nada de esto. Versión leíble
  publicada: `https://claude.ai/code/artifact/b2d465e8-b327-4632-a631-48af529f8631`.
  · 🖥️ **Mockup de las 5 pantallas** con la piel real del formulario (barra
  de chips, catálogo por cama, texto resultante, la pregunta «¿se extubó?»
  y el editor de plantillas):
  `https://claude.ai/code/artifact/3cb8491a-cc2b-4a74-bad3-a343b9998722`.
  · 🧪 **PROTOTIPO EN VIVO en la rama `prototipo-plantillas-evolucion`**
  (2-sep; Diego: «verlo en vivo pero que no tope nada de lo hecho por
  Manuel… mejor es editarlo con una construcción»). **NO se fusiona a
  develop ni a main hasta que él lo apruebe; NO se pega en el editor.**
  Página de prueba (la app real + puente simulado + 4 camas de mentira, sin
  RUT): `https://claude.ai/code/artifact/c0d501cf-6c88-4880-9a37-4c34ae7a935c`
  — se regenera con `node build/prototipo_plantillas.js <salida.html>`.
  Trae la barra (evento + plantilla, con interruptor a una sola fila por su
  duda «mucho chip, mucha información»), el catálogo por cama en tres
  estantes, la sugerencia en ámbar, el editor de plantillas y la regla
  madre (con texto tocado o guardado se pregunta antes). **Los comodines
  son los bloques del motor** (`_B()` de `genTexto`): el dato sigue
  saliendo del único motor, que es lo que sostiene la paridad. Sin catálogo
  cargado la barra no existe: producción no cambia. Batería en la rama:
  108 verdes; `paridad_v3` roja A PROPÓSITO (el espejo de producción no se
  regenera en un prototipo). 🪤 El modo de presión de soporte se llama
  **`CPAP/PS`** en la app, no «PSV»: un dato de prueba con «PSV» deja los
  parámetros vacíos sin avisar.
  · Regla madre intocable: nada pisa texto tocado o guardado (v5.85). Sin
  cambio de esquema en EVOLUCIONES: hoja-catálogo aparte. **La opción C
  (frases rápidas) queda en el banco**, no descartada.
- ✅ **HEPA fijo en PB y Avea: RESUELTO en la v5.60** (14-ago, con las tres
  respuestas de Diego: instalación como referencia sin cambio · la Vela sigue
  con ciclo · sin ventilador no aplica HEPA). La regla vive en
  `_hepaFijoEquipo` + `_dispAplicaCama` contra CONFIG `HEPA_FIJO_EQUIPOS`
  (defecto `PB,Avea`, por prefijo, editable sin código). Detalle en la
  bitácora; guardia `dispositivos_reglas.js`.

- ✅ **FSS-ICU · el «no evaluado»: RESUELTO en la v5.95** (5-sep; Diego citó
  el manual y la fuente oficial —improvelto.com— lo confirma). Opción «NE»
  por ítem; hasta 2 NE se imputan con el promedio (redondeado), con más de 2
  el total no se calcula; el 0 queda solo para debilidad real. La RAZÓN del
  NE no se anota (el manual no la exige); si algún día se quiere, es campo
  nuevo. Guardia fss_ne.js.
- ✅ **MR850 (punto 6 del brainstorm): SON 4, categoría APOYO** (Diego,
  14-ago) — 1 en la cama 2 y 3 en bodega. Falta solo la acción de DATOS en el
  tablero: dar de baja la única cargada con nombre propio y crear el stock por
  cantidad con su reparto (el stock sin numerar existe desde la v5.17 y va a
  camas desde la v5.18).
- **`PRD_PUBLICAR_SIN_PC.md`** — cuatro decisiones, la primera es dónde vive la
  credencial de Google (alcanza al Drive, o sea a la planilla con los RUT).
- 📲 **`PRD_PWA_Y_LOGIN_REAL.md`** (8-sep-2026, lo pidió Diego) — servir la
  pantalla desde un sitio propio para que se instale como app, dejar Apps Script
  solo entregando datos, y exigir identidad real de Google para escribir. **NO
  programado**: espera dos respuestas de informática (¿el hospital permite un
  dominio externo? ¿hay correo institucional?) y cuatro decisiones de Diego.
  Publicado: `https://claude.ai/code/artifact/6fadea55-7e67-43d9-ae49-3cdd7455e1b6`.
  🔑 Lo que hay que tener claro antes de retomarlo: **la base de datos NO se
  mueve** —sigue en la planilla y Apps Script sigue siendo el único que la
  abre—; lo único que cambia es quién sirve la pantalla. El transporte del
  cliente vive en UN solo sitio (`api(accion,datos)`, index ~4736: cuatro
  menciones de `google.script.run` en 13.000 líneas), así que el costo real son
  **las 73 guardias con navegador** que simulan ese puente. Y el riesgo nuevo es
  el reintento: una llamada por internet puede escribir dos veces, así que toda
  escritura necesita número de petición. **PWA sin login real no se hace: son la
  misma tanda.**
- **MRC**: la leyenda usa la graduación estándar. Si el protocolo de la unidad
  tiene otra redacción, se cambia en un solo lugar.

##### Anotado y NO programado (pedido explícito de Diego)

- ✅ 📋 **MRC/FSS pendientes con MOTIVO: PROGRAMADO en la v5.94** (5-sep;
  Diego: «es sedación/cooperación… decide tú dónde»). El motivo se DERIVA de
  `ULT_COOP`, sin campo nuevo: cooperador sin medir = campana + tooltip +
  motivo en la entrega («evaluable desde ya»); no cooperador = badge gris
  «no evaluables aún» con la cooperación registrada, SIN campana (no es
  olvido). Detalle en BITACORA v5.94. Sigue abierto el pendiente HERMANO del
  FSS-ICU «no evaluado» (distinguir «incapaz por debilidad» = 0 real de «no
  se pudo evaluar», con la regla del promedio hasta 2 ítems).
- ✅ 🫁 **Pimometría pendiente: PROGRAMADA en la v5.93** (5-sep). Regla:
  VM + CPAP/PS + soporte bajo PIMO_PS_MAX (CONFIG, 14) + (destete prolongado
  por Boles 2007 —espejo `_weanClaseSrv` de `_weanClase`— o VM ≥
  PIMO_VM_DIAS días, CONFIG, 21 por NAMDRC 2005) + sin Pimáx del episodio
  (`ULT_PIM`, arrastre nuevo en CAMAS_ESTADO). Se apaga al registrar fPIM.
  Literatura revisada a pedido de Diego: VM prolongada = ≥21 días (NAMDRC);
  destete prolongado = >7 días desde la 1ª PVE o ≥3 fracasadas (Boles/WIND)
  — su «>7 días» era el del destete. Detalle en BITACORA v5.93.

- 🔴 🧍 **SBC EXIGE FSS-ICU — regla clínica de Diego (9-sep-2026, textual):
  «PARA REGISTRAR SBC DEBE TENER NECESARIAMENTE FSSICU».** Anotada a pedido
  suyo **para programarla después**: no se tocó código.
  · **Qué es cada cosa, confirmado en el código**: SBC es el **nivel 3 de KTM**
  (`KTM_NIV_DESC['3']` = «Sedente al borde de cama (SBC)», index ~12374), y el
  **ítem 3 del FSS-ICU se llama igual** («Sedente borde cama», `fFssIt3`,
  index ~4590). O sea la regla no une dos cosas distintas: dice que si el
  colega declara que el paciente se sentó al borde de la cama, esa misma
  actividad tiene que quedar puntuada en la escala.
  · **Dónde vive el dato hoy**: el nivel es `fKTMniv` → `KTM_NIVEL_KTR`
  (EVOLUCIONES) y `KTM_NIVEL` (CAMAS_ESTADO, que lo arrastra); el FSS son los
  cinco `fFssIt1..5` → `sumFSS()` → `fFSS` → `EVAL_T_FSS` (entero).
  · 🔴 **Inventario de consumidores** (la sección «los datos» del PRD; sin esto
  se repite el error de los filtros): formulario (catálogo ~12369, `setKTMniv`
  ~12380, `sumFSS` ~13941, lectura del nivel ~16141) · texto narrativo
  (`dominio_texto.gs:514` narra el nivel, `:584` narra el FSS) · **hito motor de
  la entrega** (`svc_entrega.gs:621-634`, donde el peldaño SBC sale del nivel
  KTM) · hoja UCI (`_HJ_FSS_ACT` ~8817, fila `fss` ~8673) · egreso
  (`svc_camas.gs:235-239`, que arrastra el FSS al alta) · indicadores
  (`esquema.gs:878`, MOTOR/KTM_NIVEL).
  · 🪤 **`fKTMniv` YA tiene una cascada encima**: con SAS 1 se limpia si no es
  '1' (index ~13496). Cualquier validación nueva tiene que convivir con la
  tabla `_CASCADAS` de la v6.19 (que deshace lo que una cascada escribió si el
  control vuelve a su valor de origen), o se pisan entre las dos.
  · ❓ **Las dos preguntas que hay que hacerle a Diego ANTES de programar** —no
  se le preguntaron ahora porque pidió dejarlo anotado—: ① ¿el FSS tiene que ser
  **del mismo turno**, o basta el **del episodio** aunque sea de días atrás? El
  FSS-ICU no se mide todos los turnos, así que exigirlo por turno cambia mucho
  el trabajo del colega. ② ¿**bloquea el guardado** o solo **avisa** (campana,
  como la pimometría y las MRC/FSS pendientes)? Su «necesariamente» suena a
  bloqueo, pero eso hay que confirmarlo antes de escribirlo.
  · 🪤 Si se programa como bloqueo, el candado va **en el servidor además del
  cliente** — como toda regla de este proyecto, el espejo del cliente solo
  guía, no protege.

- 🧠 **Brainstorm de terreno** — 9 puntos, en `BITACORA.md`. Resueltos el 1, 2,
  3, 4, 5 y 7. **Abierto: solo el 6** (MR850, acción de datos). El 9 quedó
  CERRADO el 5-sep («déjalo como Manuel») y **el 8 quedó RESUELTO en la
  v5.97**: Diego lo afinó a «información que no sume a estadística pero que
  aparezca en la evolución» → bloque 📌 Anotaciones del turno (BITACORA
  v5.97). El ➕ de Manuel queda intacto para anotar sin abrir el formulario. OJO con el
  8: su comentario de voz («marcar un hito no cuenta en las estadísticas, es
  historia narrativa») describe cómo CREE que funciona — pero HOY los eventos
  y procedimientos manuales SÍ van a la estadística además del hito; el punto
  8 es justamente poder separarlos. Aclarado en el mensaje, esperando su
  decisión con los puntos a la vista.
- ✅ **Punto 9 · CERRADO por Diego el 5-sep-2026: «déjalo como Manuel»** — se
  mantiene la decisión de Manuel del 9-ago: al reabrir una evolución guardada
  los botones no heredables se desmarcan y se re-marcan a mano si hace falta.
  No se programa nada. (Si vuelve a molestar en el uso, se retoma como PRD
  con la pregunta de qué botones conservar.)
- **Prono / posicionamiento / HSA** — diseño conversado, falta que Diego mande
  el protocolo HSA de la unidad para poder programarlo.
- **Stock de cánulas TQT** — aprobado en concepto, faltan inventario y umbrales.
- **Mi estilo** (evolución personalizada por colega) — diseño cerrado, esperando
  material: ~20-30 evoluciones editadas por persona. ⚠️ **Lo reemplaza el
  `PRD_PLANTILLAS_EVOLUCION.md`**: con plantillas declaradas por cada uno ya no
  hace falta juntar ese material.
- **Guardado por bloques** — analizado y descartado por ahora, con los números
  en la bitácora. Reabrir solo con datos nuevos de uso.

**Pedidos nuevos del 2-sep-2026 (solo anotados, sin diseño ni código):**

- 🖼️ **Enlazar Synapse para ver imágenes.** Synapse (el visor de imágenes) **no
  aparece en ninguna parte del proyecto**: es integración nueva, no un ajuste.
  Lo que Diego confirmó el 2-sep: **se usa en Chrome**, es una instancia
  **alojada fuera del hospital** (`sscssl.synapsetimed.cl`), y **exige su propio
  usuario y contraseña** con una pantalla de inicio de sesión tipo STS.
  🔴 **Las credenciales NO se guardan en este repo ni en el código** (el repo es
  público y el historial no se borra). Hoy se entra con **una cuenta compartida
  del servicio**, lo que además significa que no queda registro de quién miró
  qué: es decisión de Diego y de informática, no del proyecto.
  · 🪤 **MEDIDO, NO SUPUESTO — SYNAPSE NO SE PUEDE EMBEBER** (2-sep-2026).
  Diego preguntó si se podía verlo dentro de la app. Se le mandó una página de
  prueba con un iframe y la corrió en el Chrome del hospital. La consola:
  `Refused to display 'https://sscssl.synapsetimed.cl/' in a frame because it
  set 'X-Frame-Options' to 'sameorigin'`. O sea **solo se deja mostrar dentro de
  su propio dominio**: no es configuración nuestra ni permiso que se pueda
  pedir, lo decide su servidor. Explica además por qué BUDA lo ABRE en vez de
  incrustarlo. **No volver a proponer iframe, «SPA» ni visor embebido.**
  · 💡 Aclaración que hubo que hacerle: **el RCE ya ES una SPA** (un solo
  index.html con pestañas que cambian sin recargar). Ese término no da la
  capacidad de mostrar otro sitio adentro; lo que haría falta es un iframe, y
  está bloqueado.
  · **Consecuencias de diseño, ya firmes**: lo realista es un botón que abre
  Synapse en otra pestaña. Y el enlace que se usa a mano lleva un **token de
  sesión** en la dirección — pero Diego verificó (4-sep) que **al caducar
  redirige solo al inicio de sesión**: «es un click más pero vale la pena».
  O sea el enlace con token TAMBIÉN sirve como enlace fijo; para
  `CONFIG.SYNAPSE_URL` da lo mismo cuál se pegue, la URL base sigue siendo
  la más limpia.
  · ✅ **HALLAZGO DE TERRENO (8-sep-2026, Diego lo usó en su turno): el botón de
  Synapse YA SIRVE COMO COPIADOR DE RUT PARA CUALQUIER OTRO SISTEMA.** «Me
  ahorré el clic del RUT con el botón de Synapse… solo seleccionaba el ícono del
  paciente que quería revisar, con la otra plataforma abierta, y así acceder de
  forma más expedita.» O sea el valor no estaba en abrir Synapse: estaba en
  **copiar el RUT**, y eso vale para el LIS, para BUDA o para lo que sea.
  · 🔜 **Fricción que quedó a la vista**: hoy, para copiar el RUT hay que abrir
  una pestaña de Synapse **aunque no se quiera**. Falta un atajo que SOLO copie.
  Sin programar: esperando que Diego elija (botón aparte vs. lista de atajos en
  CONFIG, cada uno con nombre y URL; URL vacía = solo copia).

- ✅ 🧪 **LIS del laboratorio (cobas): PROGRAMADO en la v6.21, con su logo en la
  v6.22** (9-sep-2026). Botón con la marca de **cobas** en la tarjeta de la
  cama, al lado del de Synapse: copia el RUT y abre el laboratorio. El ícono va
  dibujado a mano en SVG, como la «A» de Synapse. 🪤 **Un ícono con texto
  adentro se mira AMPLIADO antes de darlo por bueno**: a 17 px «se ve bien»
  cualquier cosa, y en la primera pasada la palabra se salía del marco. 🔴 **La dirección NO se escribe en este repo** (es una IP interna
  del hospital y el repo sigue siendo público): vive en **`CONFIG.LIS_URL`**, que
  nace vacía en `esquema.gs` — sin ella, no hay botón. La guardia lo verifica de
  forma estática, para que nadie la escriba «de paso».
  · 🪤 **MEDIDO EN EL HOSPITAL (9-sep)**: solo lo usaban en Firefox porque así
  quedó en los escritorios, y **nunca lo habían intentado en Chrome**. Diego lo
  probó y **carga — pero tuvo que instalar una extensión**. O sea el botón
  funciona en SU equipo; en un PC sin esa extensión la pestaña puede no servir.
  **Falta preguntarle a informática si esa extensión se puede desplegar en los
  PC de la unidad, y cuál es** (una extensión con permisos amplios también lee
  las páginas que el colega abre, incluida esta app con datos de pacientes: es
  decisión de ellos, no del proyecto).
  · **Por eso el copiado va PRIMERO, siempre**: aunque la pestaña falle, el RUT
  queda en el portapapeles y se pega en el Firefox de al lado. El portapapeles de
  Windows es uno solo. Es la misma trampa del 4-sep con Synapse: `window.open`
  consume la activación del clic y el copiado posterior falla en silencio.
  · **Una página web no puede elegir en qué navegador se abre un enlace**:
  `firefox://` no es estándar y un manejador propio en cada PC es proyecto de
  informática. Si el LIS terminara siendo solo-Firefox, el botón igual sirve
  para copiar.
  · 🔴 **Y un límite de arquitectura que conviene tener escrito**: el servidor
  **NUNCA va a poder leer del LIS**. Es una IP interna del hospital y nuestro
  servidor corre en los computadores de Google, fuera de esa red — solo el
  NAVEGADOR de un PC del hospital llega ahí. Por eso los gases se importan desde
  una carpeta de Drive y no del LIS, **y eso no cambia con la PWA**: la PWA mueve
  la pantalla, no el servidor.

  · **Truco sin código que da el «verlos juntos»**: abrir Synapse en una segunda
  ventana de Chrome y usar ⊞ Win + ← / ⊞ Win + → para dejarlos lado a lado.
  · 🔑 **CÓMO FUNCIONA HOY, contado por Diego (2-sep)**: Synapse **ya está
  integrado en BUDA**. Hace clic en «Imaginología» y **entra directo, sin pedir
  usuario ni contraseña** (probablemente SSO o por IP del hospital). Lo único
  que NO hace es **copiar el RUT**: eso lo teclea a mano cada vez. Su pedido es
  «lo más similar a eso».
  · ✅ **La parte que SÍ se puede hacer, y es justo el paso que él repite**:
  **copiar el RUT al portapapeles con un clic**. La app ya copia al
  portapapeles en dos lugares (`copiar()` con `execCommand`, y el informe REM
  con `navigator.clipboard`), así que la técnica está probada aquí dentro.
  Flujo propuesto: ícono 🩻 en la tarjeta del paciente → **copia el RUT** y
  **abre Synapse en otra pestaña** → él pega. Chrome ya tiene guardada la
  credencial. 🔴 El RUT viaja al portapapeles del propio equipo, **nunca en la
  URL ni a ninguna exportación**: la regla se respeta.
  · **Lo que falta preguntar a informática o al proveedor**: si la instancia
  admite enlace directo al paciente o al estudio (Synapse suele tener uno con
  parámetro) y con qué identificador. Con eso el clic llevaría directo a las
  imágenes; sin eso, el flujo de arriba ya ahorra el tecleo. 🔴 Si ese parámetro
  fuera el RUT, **no va en la dirección**: el RUT no sale de la app.
- 🩸 **La GSA arterial se copie sola a la hoja de registro diaria.** 🪤 Precisión
  verificada: la fila de GSA **YA EXISTE** en la hoja diaria (`gsa` en `HJ_F`,
  index ~7939, se pinta con `GSA_TOMADA`) y el formulario ya guarda pH, PaO₂,
  PaCO₂, HCO₃, EB, lactato, SaO₂, FiO₂ e interpretación. Lo que falta **no es la
  fila: es la captura automática**.
  · **Formato confirmado por Diego (2-sep): se descarga del sistema en PDF**, y
  se puede dejar en una carpeta o un lugar fijo.
  · 🔴 **Preguntar ANTES de programar el camino difícil**: ¿el sistema exporta
  también **CSV, TXT o HL7**? Apps Script no lee PDF; habría que convertirlo con
  el OCR de Drive y sacar los valores con expresiones, que se rompe en silencio
  el día que cambie el formato del informe. Un CSV hace el trabajo diez veces
  más confiable. Los analizadores de gases habituales exportan texto.
  · **Confirmado por Diego (2-sep): el informe de GSA trae NOMBRE y RUT.** Con
  eso el emparejamiento deja de ser una adivinanza, y **la cañería ya está
  escrita**: `episodiosPorRut()` (`svc_camas.gs:676`) busca un RUT en
  CAMAS_ESTADO (camas ocupadas) **y** en ARCHIVO_PACIENTES (egresados) y
  devuelve el episodio; se escribió para el aviso de reingreso y sirve igual
  aquí. Normaliza con `_rutNormal()` (quita puntos y guión, K mayúscula), así
  que el formato con que venga en el PDF no importa.
  · 🔑 **`rutValido()` (módulo 11) es un verificador de OCR gratis**: si la
  lectura del PDF equivoca un dígito del RUT, el dígito verificador lo caza casi
  siempre. Convierte el campo más peligroso del parseo en el más seguro — si el
  RUT no valida, el archivo va directo a «sin emparejar» y no se escribe nada.
  · **El RUT se usa para emparejar y NO se escribe** en EVOLUCIONES: la regla
  del `PAC_RUT` transitorio ya existe y aplica igual. El PDF sí es dato
  identificable (nombre + RUT), así que su carpeta de Drive va restringida.
  · **Confirmado por Diego (2-sep): el informe trae la fecha cronológica de la
  toma y su horario.** Con eso el turno se calcula solo y **la regla ya está
  escrita**: `_turnoLogico(now)` (index ~4543) convierte un momento en
  `{fecha, turno}` y ya resuelve el cruce de medianoche — antes de las 9 es
  turno **Noche del día anterior**. Lee los cortes de CONFIG
  (`TURNO_DIA_INICIO`=9, `TURNO_NOCHE_INICIO`=21), o sea que si la unidad
  cambia los horarios no hay que tocar código.
  🪤 Pero `_turnoLogico` **vive solo en el cliente**; la importación de la GSA
  corre en el SERVIDOR (rutina que lee Drive), así que hay que llevar esa misma
  regla a `infra_fechas.gs` — **leyendo la CONFIG, no con el 9 y el 21
  escritos a mano**, o el día que Diego cambie el horario los gases se irán al
  turno equivocado en silencio. Guardia obligatoria: los dos lados dan el mismo
  turno para la misma hora.
  · ✅ **Alcance cerrado por Diego (2-sep): SOLO el gas de la mañana.** «El resto
  se escribe a mano; es para optimizar la mañana.» Eso mata la pregunta de los
  varios gases por turno (queda uno, el de la mañana) y convierte esto en una
  **rutina que corre una vez al día**, no en un vigilante permanente.
  · ✅ **Decisión de Diego (2-sep): el gas importado NO entra a la evolución.
  «Iría solo a la hoja diaria, por el momento.»** Es la decisión que más riesgo
  saca del proyecto: no toca EVOLUCIONES (ni sus 386 columnas), no toca el REM
  ni las estadísticas, no puede pisar un registro firmado, y **desaparece la
  trampa del corte de turno** —el gas de las 07:00 ya no tiene que elegir
  evolución, solo columna en la hoja—.
  · 🪤 **Pero la hoja diaria no tiene de dónde leerlo hoy.** Se arma **en el
  cliente desde `TL_EVOS`**, o sea desde las evoluciones: la fila `gsa` (`HJ_F`,
  index ~7877) lee `e.GSA_TOMADA`. Si el dato no entra a la evolución, hace
  falta **una fuente aparte**: hoja nueva tipo `GSA_IMPORTADAS`
  (PATIENT_ID · fecha · hora · pH · PaO₂ · PaCO₂ · HCO₃ · EB · lactato · SaO₂ ·
  FiO₂ · archivo de origen) que viaje al cliente junto al historial y que la
  fila `gsa` **mezcle** con lo que ya venga de la evolución. Esto sí es cambio
  de servidor — la hoja UCI hasta hoy no tenía ninguno.
  · **Cómo conviven los dos gases del día**: el de la mañana llega importado y
  el resto los escribe el colega a mano en su evolución. Los dos caen en la
  columna DÍA, así que la celda tiene que poder mostrar más de uno, con su hora
  y marcando cuál vino del laboratorio.
  · **Consecuencia que Diego debe tener clara**: al no entrar a la evolución, el
  gas importado **no se narra en el texto** (`dominio_texto.gs:369` solo mira
  `GSA_TOMADA` de la fila del turno) ni aparece en la entrega. Se ve en la hoja
  diaria y nada más — que es exactamente lo que pidió, y por eso dijo «por el
  momento». Guardar los valores completos en la hoja nueva deja la puerta
  abierta a alimentar la evolución después sin volver a importar nada.
  · **Recomendación sobre el borrado**: Diego pidió que el archivo «se borre
  después de copiar». Propuesta a discutir: **no borrar, mover** a una
  subcarpeta «copiados» con retención corta. Con un dato clínico mal copiado y
  el original borrado no hay a qué volver ni cómo auditar.
  · **Regla dura del emparejamiento**: si no se puede emparejar con certeza,
  **no se escribe nada** y el archivo queda en una bandeja «sin emparejar» para
  hacerlo a mano. Un gas en la cama equivocada es peor que un gas que falta.
  · 📖 **LA HISTORIA DEL PRD, dictada por Diego (2-sep)**: está de turno noche.
  Los gases se toman a las **04:00**, el resultado llega a las **06:00** y la
  hoja se imprime a las **07:00** — pero la GSA, la Hb, el Hto y otros valores
  para la rehabilitación se pasan **a mano**, y eso termina a las **10:00**.
  «Ya se perdieron horas valiosas para corregir algún valor alterado o plantear
  la posibilidad de rehabilitación.» Después: descarga los PDF, los archiva, y a
  las 07:00 la hoja sale impresa con todo — identifica errores y deja el plan al
  colega entrante. 🔑 **El valor no es ahorrar tecleo: son tres horas de
  anticipación clínica.**
  · 🆕 **NO es solo la GSA.** Diego nombró **Hb, Hto y «otros valores importantes
  para la rhb», que hoy van en la columna de comentarios**. La hoja impresa
  (`rkHojaHTML`) ya tiene el bloque LABORATORIO con filas GSA: pH · PaCO₂ · PaO₂ ·
  HCO₃ · EB · SatO₂ · PaFi · Lactato · PCR · PCT, **seis columnas de horario en
  blanco** y la columna ancha «Procedimientos y observaciones». Hb/Hto/plaquetas
  **no tienen fila**: por eso van en observaciones.
  · 🖼️ **Mockup sobre la hoja real**:
  `https://claude.ai/code/artifact/c33c487d-948c-4187-9eb6-1cc98efe61e4`
  — el gas de las 04:00 ocupa la 1ª columna (las otras 5 quedan para los gases
  del día, a mano), los valores de laboratorio van en observaciones, y lo
  importado se marca con `°` y sombreado suave para distinguir lo que copió una
  máquina de lo que escribió una persona.
  · **Turno**: el gas de las 04:00 cae en la columna **NOCHE**, que es cuando se
  toma y quién está de turno. No hay conflicto con la evolución porque el dato
  no entra ahí.
  · ✅ **Cerrado por Diego (2-sep)**: **Hb y Hto en fila propia** («no sé si
  calza» → 📏 **medido: sí calza**. La carilla útil es 1093 px y la hoja usa
  **914 px** con cualquier paciente —TOT, TQT o natural, nombre corto o largo—,
  o sea sobran **179 px = 12 filas** de 14 px; con Hb y Hto quedan 942 px y aún
  sobran 10 filas). **Plaquetas y K⁺ NO llevan fila fija**: aparecen en
  observaciones **solo cuando están alterados**. La lista de valores para la
  rehabilitación (Hb · Hto · Plaquetas · INR · K⁺ · Glicemia) quedó confirmada.
  · 🖨️ **CERRADO (2-sep) y ojo con esto: LA HOJA SE IMPRIME EN BLANCO Y NEGRO.**
  Diego lo dijo al ver el mockup, y tumba cualquier diseño que dependa del color
  —el rojo de «alterado» tampoco se veía—. Las marcas que sí salen en la
  impresora: **asterisco** para lo que vino del laboratorio y **negrita + flecha
  ↑↓** para lo que está fuera de rango (la flecha además dice hacia dónde, que
  el color no decía). Vale para cualquier cosa que se diseñe sobre la hoja
  impresa, no solo para la GSA.
  · ✅ **Cortes confirmados**: **Hb < 7** (lo corrigió Diego; yo había propuesto
  8) · Plaquetas <100.000 · K⁺ <3,5 o >5,5 · pH <7,30 o >7,50 · PaCO₂ >50 ·
  PaFi <200.
  · **Estado del formato**: Diego confirma que **el sistema exporta en PDF** y no
  sabe si ofrece otra opción; preguntó qué era un CSV. Queda explicado en el
  mockup, con dónde mirar («Exportar / Descargar como / Guardar como») y la
  pregunta para informática. **Mientras no se sepa, el diseño asume PDF.**
  · Falta todavía **un PDF de ejemplo real** (anonimizado o con paciente de
  prueba) para saber qué se puede sacar de él.
- ✅ 🎊 **FIESTAS PATRIAS: PROGRAMADO en la v6.23, cuadros corregidos en la v6.24** (9-sep-2026). Diego mandó dos
  videos de Mauri de huaso; se convirtieron a **12 cuadros a 5/s** cada uno
  (terremoto → pantalla de carga, emboque → mascota de la esquina). Ventana
  **16-20 de septiembre**, movible desde `CONFIG.FIESTAS_PATRIAS`.
  · 🪤 **Un video NO entra en el index**: 2,6 MB pasan a 6,4 MB en el archivo que
  se pega. Cualquier animación futura va como CUADROS (~8 KB c/u), nunca como
  video. El pipeline quedó descrito en BITACORA v6.23.
  · 🪤 **«Fondo transparente» de un generador puede venir PINTADO** como
  cuadriculado. Al recortarlo, distinguir los dos tonos alternados del blanco
  liso de los ojos, o el personaje queda sin cara.
  · 🪤 **Y la que casi se escapa: la mayoría del equipo tiene SERVI**, y el CSS
  esconde `.masc-persona`. Cualquier cosa que se le haga a Mauri hay que
  MIRARLA renderizada, o se publica algo que no ve nadie. Durante la ventana
  `.f18` destapa a Mauri por encima de esa preferencia.
  · 🪤 **Quitar el cuadriculado NO quita el suelo: son dos cosas** (v6.24). Los
  doce cuadros del emboque venían con el piso de ARENA del video, opaco. En la
  pantalla de carga pasaba por sombra; en el botón de 62 px era un ladrillo
  beige de borde duro sobre la tarjeta. Apareció al capturar el botón REAL para
  un mockup, no leyendo el código. Los de la pantalla de carga estaban limpios:
  se verificó cuadro por cuadro antes de recortar los 24 a ciegas.
  · 🪤 **Y cómo se mide un suelo: por el ANCHO, no por «hay algo abajo»** — los
  zapatos llegan al borde y está bien. Medido: con suelo la fila de abajo va al
  100 %, sin él la esquina marca 0 % y los pies de la carga 26 %. Corte en 60 %.
  La primera versión de esa guardia se puso roja por los zapatos: la guardia
  tenía razón en gritar, la pregunta estaba mal escrita.
  · La fecha se le pasa a `esFiestasPatrias(d)` para poder probarla sin esperar
  a septiembre. Guardia `fiestas_patrias.js` (bloque 6b para el suelo).
- 🎂 **Cumpleaños de los funcionarios en la mascota virtual.** La mascota ya
  existe: es **Servi**, seleccionable entre Servi y el kinesiólogo (`mascToggle`,
  index ~1681), y hoy solo hace el tutorial y los globos.
  · ✅ **Diseño contado por Diego (2-sep)**: el día del cumpleaños la mascota
  aparece **con gorro y globos** — el cambio visual es el anzuelo, «la gente se
  va a interesar visualmente y va a hacerle clic»— y al tocarla sale un **globo
  de diálogo**: «Hoy está de cumpleaños tal», que se puede cerrar. Su intención,
  textual: **«darle un toque mucho más humano y más cercano a la plataforma»**.
  · Falta decidir: dónde vive la lista (natural: una columna nueva en
  `KINESIOLOGOS`, como el `EMAIL` que ya está ahí) y qué pasa si hay **dos
  cumpleaños el mismo día**.
  🔴 Son datos personales de los funcionarios: van en la planilla, nunca
  escritos en el código, y no salen a ninguna exportación.
- 💭 **Que la mascota recuerde situaciones.** Idea abierta y sin definir todavía
  qué es «una situación»: hitos de la unidad, cosas que pasaron con un paciente,
  o logros del equipo. **Antes de diseñar hay que preguntarle a Diego qué tiene
  en la cabeza**, porque «recordar situaciones de pacientes» y «recordar
  situaciones del equipo» son dos productos distintos — y el primero toca datos
  clínicos.

##### Reglas clínicas que conviene tener a mano

- ⏱️ **CÓMO SE CUENTAN LOS DÍAS DE VM** (Diego, 7-sep-2026, textual): «se
  cuentan corridos desde la primera intubación **pero son efectivos hasta la
  extubación**; si requiere reintubación **se suma a un total de VM**, pero
  son **días nuevos de VM desde la reintubación**». O sea: total = tramos
  anteriores (`DIAS_VM_PREVIOS`) + tramo vigente (desde el ancla de la cama),
  y la pantalla lo muestra como «VM tot/ep» cuando hubo reintubaciones. Los
  días de ESTADÍA son otro reloj (`FECHA_INGRESO`) y no se detienen nunca.
  Guardia: `pve_no_toca_los_dias` bloque 1c.
- 🫁 **UNA PVE SUPERADA NO SIEMPRE TERMINA EN EXTUBACIÓN** (Diego, 2-sep-2026:
  «sí existe»). El formulario **hoy asume que sí**: al marcar «superada» pide la
  hora de extubación y `_extOcurrio()` (index ~11390) devuelve verdadero. Eso
  obliga al colega a mentir —inventar una hora, marcar «fracasada», o dejar la
  PVE en «No» y perder la prueba—. Es un hueco en una matriz por lo demás
  completa: el caso espejo, «extubación SIN PVE», ya existe (`cExtSinPve`).
  · **La buena noticia**: ningún consumidor cuenta extubaciones por
  `PVE_RESULTADO`; **todos leen `EXT_OCURRIO`** (REM, stats, entrega, tiempo
  extubado). `_extOcurrio()` es el punto único donde vive la suposición.
  · Arreglo escrito en `PRD_PVE_SUPERADA_SIN_EXTUBAR.md` (2 columnas nuevas al
  final de EVOLUCIONES ⇒ **exige `crearORepararEstructura()`**). **No programado
  todavía.**
- 🌀 **El weaning es un proceso largo y la fase NO es el caso** (Diego,
  2-sep-2026: «el proceso de weaning es un proceso largo, no siempre define
  extubar»). La **fase clínica es del PACIENTE** y dura semanas (se hereda); lo
  que hay que escribir **hoy** es del TURNO. Un paciente puede pasar veinte días
  en fase Weaning con turnos «no corresponde» → «PVE fracasada» → «TQT» →
  «destete por TQT». Vale para cualquier cosa que se diseñe sobre el destete, no
  solo para las plantillas.

- 🫁 **«VM» ES SIEMPRE VENTILACIÓN MECÁNICA INVASIVA.** La VNI es ventilación
  mecánica en lo clínico, pero **aquí cuenta aparte y jamás suma a los días de
  VM** (confirmado con Diego el 14-ago: «VM solo es VMI, para que no se
  confundan los conceptos»). Auditado en los siete consumidores que cuentan —
  contador de tramos, indicadores, archivo del episodio, REM, tarjeta de cama y
  las dos rutinas de resellado— y fijado por `checks/vm_no_es_vni.js`.
  · **La garantía real no es la guardia, es el catálogo**: `Full Face` y
    `Oronasal` solo ofrecen el soporte `VNI`, y `VM` solo se ofrece con TOT o
    TQT. Marcar VNI como VM no está prohibido: **no se puede**.
  · VM y VNI SÍ comparten una cosa, y está bien: el reloj
    `FECHA_INICIO_SOPORTE` que se estampa al ingresar. Es el reloj del soporte
    ventilatorio, no un contador de días — y el tramo de VM solo arranca de ese
    reloj cuando la cama YA está en VM.
  · Y manda el SOPORTE registrado, nunca la interfaz: una Full Face puesta con
    oxigenoterapia o CNAF no es VNI (v5.41).

##### Trampas que siguen activas

- **`limpiarCamasManual` no archiva**, a propósito: es reparación y puede
  correrse con el paciente en la cama. Avisa por consola cuántas filas vivas
  deja. Si la cama va a recibir a otro paciente, hay que dar el alta.
- **`obtenerStats` solo ve pacientes activos** — no falta ningún dato (la
  cadena de custodia se verificó entera), pero si una cifra de esa pestaña
  parece baja, es que esa vista mira solo a los que siguen en la unidad.
- **El selector de funciones del editor puede ejecutar la función ANTERIOR.**
  Antes de creerle a una ejecución, leer el registro y confirmar que la salida
  es de la función que se eligió — en esa lista conviven `resetearBaseDeDatos…`
  y `archivarAnioHistorico…`.
- **El editor abierto de una sesión anterior muestra lo que tenía en memoria.**
  Al verificar un pegado, recargar la pestaña primero (⌘⇧R).
- **`offsetParent` miente dentro de un `<details>` cerrado** (Chrome usa
  `content-visibility`): para saber si algo se ve, preguntar por
  `closest('details:not([open])')`.
- **Antes de nombrar una función nueva**: `grep -rn "function nombre" v2/`.
  Apps Script comparte un único espacio global y una colisión pisa en silencio.

##### Modo Coordinación — corregir fichas desde la app (ago-2026)

Tres personas con clave propia (`COORD_FIRMAS` en `svc_coordinacion.gs`): `MCC`
(Magdalena, uso diario), `DMV` y `MFB` (respaldo). Corrigen fechas semilla y
datos administrativos de cualquier paciente, en cama o egresado, desde la
pestaña 🔐 COORDINACIÓN — sin abrir el editor.

- **El candado vive en el SERVIDOR, en cada acción.** Con `AUTH_DEV_MODE=TRUE`
  cualquiera con el enlace llega al dispatcher: esconder la pestaña no protege
  nada. Toda acción `COORD_*` vuelve a exigir la sesión dentro del servicio.
- **Las claves NO van a CONFIG**: su huella vive en `PropertiesService`. CONFIG
  es una hoja de la planilla y se lee —o se exporta— sin querer.
- **`CORRECCIONES_JSON` (CAMAS_ESTADO y ARCHIVO_PACIENTES) es el sello visible
  Y la marca de arrastre.** Una fecha que figura ahí **el guardado del turno no
  la pisa** (decisión de Manuel, 18-ago). Se suelta sola cuando cambia el TIPO
  de soporte o de vía aérea, porque eso abre un tramo clínico nuevo.
  ⚠️ Al tocar cualquier fecha semilla en `svc_evoluciones.gs`, preguntar
  primero por `coordCampoCorregido()`.
- **Los días se recalculan con `diasEntre`** (calendario, BUDA), nunca con
  bloques de 24 h. Solo hace falta en el ARCHIVO: ahí están congelados.
- Antes de usarlo: correr **`coordSembrarClaves()`** una vez desde el editor y
  entregar las temporales en persona. Si alguien pierde la clave, otra de las
  tres se la restablece.
- **Recuperar la clave por CORREO: escrito y APAGADO.** El interruptor es
  `CONFIG.COORD_RECUPERA_CORREO` (nace en `FALSE` porque Diego rechazó el envío
  de correos y el sistema no manda ninguno). Encenderlo es cambiar ese valor,
  no programar. **Antes de encenderlo**: llenar la columna `EMAIL` de las tres
  firmas en `KINESIOLOGOS` y correr **`coordDiagnosticoCorreo()`**, que verifica
  los correos y la cuota. Los correos saldrían desde la cuenta dueña del
  proyecto. Apagado, `COORD_PEDIR_CODIGO` y `COORD_RECUPERAR` rechazan y **no
  se manda nada** — hay guardia que lo prueba en los dos estados.

##### Rutinas de mantenimiento disponibles (simulacro primero, siempre)

`auditoriaDeUso` (qué funciones se usan y cuáles nunca; solo lectura) ·
`repararEvolucionesAjenasSIMULACRO/CONFIRMAR` · `corregirTiempoExtubadoSIMULACRO/CONFIRMAR`
· `corregirPronosRepetidos` · `resellarDiasSoporte*` · `corregirIngresos*` ·
`archivarAnioHistorico*` · `resetearBaseDeDatos*` · `cargarInventarioInicial` ·
`medirArranque` · `medirGuardado` · `verificarTablero` / `medirTablero` ·
`medirGrilla` (cuánto tarda la lista de ventiladores; solo lectura) ·
`inventarioReconciliarSIMULACRO` / `inventarioReconciliarCONFIRMAR` ·
`plantillasResembrarSimular` / `plantillasResembrarAplicarAhora` /
`plantillasRestaurarDesde`. El detalle de cada una, en `BITACORA.md`.

🪤 **Cambiar `PLANTILLAS_UNIDAD_SEMILLA` NO cambia lo que lee el turno**
(7-sep-2026). `plantillasSembrarUnidad()` escribe **solo si
`PLANTILLAS_EVOLUCION` está vacía**, y en la unidad está sembrada desde v6.02:
el orden nuevo del texto se quedó en el repositorio sin llegar a nadie. Para eso
está la **re-siembra** de `svc_plantillas.gs`. Lo que hay que saber al tocarla:

- No reemplaza «todas»: solo las plantillas de la unidad cuyo cuerpo **sigue
  siendo uno de los que este repositorio publicó** (`PLANTILLAS_UNIDAD_PUBLICADAS`).
  Lo que coordinación editó a mano se salta y se informa — perderlo en silencio
  es la misma clase de error que esconder una pronación real.
- 🔴 **Al cambiar la semilla hay que MOVER el cuerpo saliente a
  `PLANTILLAS_UNIDAD_PUBLICADAS`.** Si no, la re-siembra siguiente creerá que
  coordinación lo escribió y no tocará ni una. La guardia
  `checks/resiembra_plantillas.js` lo comprueba.
- Respalda la hoja entera en `PLANTILLAS_BAK_<yyyyMMdd_HHmmss>` (oculta, fuera
  de ESQUEMA: `testEsquema` y `cuadrarEncabezados` no la ven) **antes** de la
  primera escritura, y no escribe nada si el respaldo falla.
- Idempotente por el cuerpo, no por una marca: la segunda corrida no escribe.
- Nunca toca las plantillas **personales** (`DUENO` ≠ `UNIDAD`) ni las retiradas
  (`ACTIVO=false`).

##### Privacidad — no se negocia

Los datos clínicos reales **no salen a APIs externas** sin anonimización y
aprobación institucional (Ley 19.628). El RUT jamás aparece en REM, tablero ni
exportaciones. En análisis y pipelines, filtrar por `PATIENT_ID`, nunca por
`ID_CAMA` sola — pero **en los lectores del episodio EN VIVO, no**: ahí el pid
puede faltar y filtrar esconde datos verdaderos del paciente que está en la cama.


---

## 🚚 Un solo backend · etapa 1: el servidor del celular dentro del RCE (5-dic-2026)

Diego: «migrar el backend de Kaptus a un solo backend, el del RCE, en la hoja kine versión 3.0… me urge». Se eligió el
**traslado tal cual** antes que reescribir: `build/movil_desde_kaptus.py` convierte el `Codigo.gs` de Kaptus en
`v2/svc_movil.gs` con un lexer mínimo (no toca strings, comentarios ni regex): prefijo `mov_` a las 78 funciones y
variables de primer nivel (chocaban `login`, `leer`, `HOJAS`…), hojas `MOVIL_*`, Propiedades `MOVIL_*`, y
`UrlFetchApp` → `mov_UrlFetchLocal`, que entrega a `pulseAtender` en memoria cuando el destino es `LOCAL`.
`mov_enlaceRce_` devuelve `{url:'LOCAL', token: KAPTUS_SERVIDOR_TOKEN}`: todo pasa por las mismas validaciones del
enlace. `cargarDotacion` NO se traslada: traía correos y nombres del equipo escritos (el repo es público).

Puerta (`webapp.gs`): POST con la llave del celular (huella `MOVIL_APP_TOKEN_HASH`) o `registrarLlaves` → `movilPost`;
lo demás a Pulse. GET con `token`/`recurso` → `movilGet`; sin ellos, el index del RCE.

🪤 Las contraseñas de los colegas dependen de la «pimienta» (`PIN_PEPPER`) del proyecto de Kaptus: la migración copia
las llaves ANTES de `mov_inicializarLibro()`, que si no crearía una nueva y dejaría todas las contraseñas inválidas.
Las Propiedades no se pueden leer entre proyectos: `exportarLlavesParaRce()` (se pega en Kaptus) las deja en una hoja
oculta temporal que la migración lee y borra.

Guardia `backend_unico.js` (choques de nombres, privacidad, puerta, enlace interno, orden de la migración).

## 6-dic-2026 · Perfil médico en Kaptus (rama `backend-unico-celular-en-rce`)
- `_kaptusCenso` manda `residente` (R1/R2/R3 validado; vacío si no hay, nunca se inventa).
- `kaptusExamenes` (acción `examenesKaptus` por el enlace): exámenes **por episodio** (pid),
  de GSA_IMPORTADAS en estado ok + GSA_TOMADA de EVOLUCIONES; nunca los del paciente anterior
  de la misma cama. Guardia `kaptus_enlace.js` bloque 31.
- `svc_movil.gs` regenerado: el servidor del celular rechaza controles/episodios del médico y
  APACHE II/SOFA/Charlson hechos por no médicos (desde el corte 7-dic-2026).

## 8-dic-2026 · 7.20-hora-del-celular — manda la hora del celular; el PC refresca solo

- **La hora de ingreso del celular ya no la pisa el PC.** El ingreso desde Kaptus (`kaptusIngreso` →
  `ingresarPaciente`) guarda fecha + hora EXACTAS (antes `_tsDesdeHora` pegaba la hora a «hoy o ayer» y
  perdía el día) y deja en `CORRECCIONES_JSON` la marca `{c:'FECHA_INGRESO', f:'CELULAR'}`. Con esa marca
  el guardado de la evolución de ingreso (que sugería «hoy + ahora») ya no reescribe `TS_INGRESO`; solo
  🔐 COORDINACIÓN la corrige, y allí se rotula «📱 del celular». En el formulario la fecha/hora se ve
  bloqueada. Un ingreso hecho solo en el PC sigue mandando con su hora.
- Trampa encontrada de paso: `_limpiarCamaInterno` **no limpiaba `CORRECCIONES_JSON`**: el paciente
  siguiente heredaba las marcas del anterior y su hora quedaba congelada. Ahora se limpia, y el ingreso
  escribe la suya.
- **«Se demoró en aparecer»**: el ingreso llega al RCE al instante (llamada interna), pero el PC no volvía a
  pedir la lista de camas hasta tocar 🔄/guardar/recargar. Ahora `_autoCamas` la pide cada 90 s y al volver
  a la pestaña, en silencio, sin panel/ventana abierta y solo en el turno de hoy; avisa «🛏️ Ingreso nuevo».
- Guardias: `kaptus_enlace` §32 (roja sin el arreglo), `camas_se_refrescan.js` (nueva).

## 8-dic-2026 (tarde) · reparto con los cambios de turno reales + revisarRechazosRce

- **Mis camas del celular a la hora del cambio**: los turnos cambian a las 08:00 y 20:00, pero el turno lógico
  del RCE arranca 9/21 (gracia). Quien elegía sus camas a las 8:15 quedaba pintado en la noche anterior.
  `_turnoParaReparto` (svc_kaptus): desde una hora antes del cambio real (07:00/19:00) hasta el arranque
  lógico, las camas van al turno que viene. CONFIG opcional `TURNO_CAMBIO_DIA`/`_NOCHE` (8/20 por defecto).
- Otras causas encontradas y NO programadas aún (esperan a Diego): el celular con sesión abierta no vuelve a
  preguntar ni avisar sus camas; una firma sin EMAIL en KINESIOLOGOS e iniciales que no calzan falla en silencio.
- **`revisarRechazosRce(horas)`** (svc_movil_migracion, solo lectura): lee MOVIL_AUDITORIA, cuenta los
  rce_rechazo por motivo y por hora, el último de cada uno y cuántos siguen sin entrar al RCE.
- Guardias: `kaptus_enlace` §17 (reparto 07/08:15/19/20:30), `rechazos_rce.js` (nueva).

## 8-dic-2026 (noche) · 7.21-registro-navega

- 📋 REGISTRO tiene sus propios ◀ ▶, calendario y «Hoy» (pedido de Diego). Mueven `gDate` solo mientras se
  mira Registro; al salir de la pestaña `setTab` llama `volverAHoy()`, así el resto de la app sigue en el
  turno vigente (regla 7.15). ▶ no pasa del día vigente. Guardia `registro_navegar.js`.
- Decisiones de Diego para el modo edición de Coordinación (PRD pendiente): lo anulado DESAPARECE para quien
  solo mira; editan SOLO las 3 firmas (MCC, DMV, MFB); la hora del control NO se edita, solo sus valores.

## 8-dic-2026 (noche) · 7.22-modo-edicion — Coordinación edita sobre la sábana

Diego: «para el perfil de coordinación… cancelar monitorizaciones con una x… eliminar gsa duplicada… cambiar valores
numéricos como en un excel… esto genera una marca para el resto que solo ve». PRD `PRD_MODO_EDICION_COORDINACION.md`
(aprobado entero: «de acuerdo con las 4, parte por la etapa 1 y continúa hasta terminar»).

- Las cuatro etapas en una tanda: anular (controles, eventos, GSA), editar números, listas (Modo, secreciones) y la
  vuelta al celular (`AJUSTE_RCE`). Detalle de cómo quedó en §7 bis del PRD.
- 🪤 **El toque doble escondido**: la sábana muestra una sola de dos copias idénticas. Anular o corregir la visible
  hacía aparecer la gemela con los valores viejos («no funcionó»). Se anulan juntas (`_coordGemelos`).
- 🪤 **Atenciones de más**: `kaptusControlesDelTurno` contaba las copias del toque doble como dos KTR. Ahora cuenta
  con la misma regla de la sábana.
- 🪤 La sábana pintaba los controles anulados (nadie los anulaba aún, por eso no se vio): ahora el servidor ni los manda.
- Sin columnas nuevas ⇒ sin `crearORepararEstructura()`. Guardias `modo_edicion.js`, `modo_edicion_ui.js`.
