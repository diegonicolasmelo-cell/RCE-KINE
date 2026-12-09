# RCE-KINE v2 — Registro Clínico Electrónico de Kinesiología UCI

Google Apps Script + Google Sheets. Hospital San Pablo de Coquimbo, unidad
de kinesiología UCI. El usuario es **Diego Melo Villagrán** (coordinador de
kinesiólogos, no programador): trabaja en español, actualiza el proyecto
**pegando a mano** los archivos en el editor de Apps Script, y prueba en el
navegador del hospital o de su casa. Trabaja junto a **Kaptus**, la app del
celular (repo `RCE-ALMA`).

> 📓 **Este archivo son las REGLAS VIGENTES y lo que está ABIERTO; se lee entero.**
> El historial —cada versión, qué se midió, qué trampa se pagó— vive en
> `BITACORA.md`. Al cerrar una tanda, la entrada nueva va a la bitácora; aquí solo
> se toca una regla o el «Estado vivo». Si algo de aquí ya se cerró, se mueve a la
> bitácora: este archivo se carga en CADA sesión y su largo se paga en cada una.
> (Limpieza del 5-dic-2026: la versión anterior completa quedó copiada al final de
> `BITACORA.md`.)

## Cómo trabajar con Diego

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
- No agregar funcionalidades que no pidió (p. ej. rechazó el envío de correos).
- **Ramas con nombre que diga qué contienen**, en español (`arreglo-dias-vm`).
  Las ramas pre-asignadas por la sesión se usan igual, pero se le dice en
  palabras qué traen.
- 📱 **PREMISA (Diego, 8-dic-2026): MANDA EL CELULAR.** «El PC está al servicio de lo que captura el celular».
  El celular define el dato y su hora; el PC lo **recibe**, lo muestra y puede **corregirlo a mano**, y esa
  corrección vuelve al celular. Nada del PC (hora de ingreso escrita, guardado de la evolución, reglas por cama)
  rechaza ni reescribe en silencio lo que capturó el celular. Al diseñar o revisar cualquier flujo, preguntarse
  primero: ¿quién manda aquí? Si la respuesta es «el PC», es un pendiente.
- Los eventos de vía aérea se registran **manualmente** por decisión clínica;
  las alertas detectan olvidos, nunca registran solas.
- **Método PRD** (traído por Diego, 14-ago-2026): antes de programar algo grande se
  escribe el PRD — historia con nombre y momento (antes/después), objetivos y
  no-objetivos con id, flujo hoy→mañana, los datos (qué dispara, interruptores,
  candados) con el **inventario de consumidores** (aquí una regla vive en varios
  sitios: servidor, espejo del cliente, imprimible, chip), y pseudo-código; nunca
  código final. Un ajuste = 1 página; lo que toca esquema o varios consumidores,
  PRD completo. Ejemplos: `PRD_*.md` en la raíz.

### 🔴 Cómo se publica (regla vigente)

1. **Publican Diego o Manuel, y quien publica AVISA** (commit, nota o Slack).
2. **Nunca una implementación nueva**: se edita la existente para que la URL no
   cambie. Vigente desde el 29-oct-2026:
   `AKfycbzVAFtSL3RoYfJVpvIGAo7esyHrHU0A-G8zFsznAKTZH9bx1vvqY9BcqRD1t5A9CtF29A`
   (Implementar → Administrar implementaciones → ✏️ → versión nueva). La antigua
   `AKfycbxMKE6_…` quedó sin uso: comparar el ID en el diálogo antes de publicar.
3. `crearORepararEstructura()` se corre **a mano** cuando la entrega cambia el esquema.
4. Cada entrega dice: qué archivos pegar, si hay `crearORepararEstructura()` y cómo
   se publica. Skill `entrega-gas`; el index **siempre en cohete**. Qué pegar no se
   recuerda, se calcula: `node build/que_pegar.js <ref-publicada>` (la referencia de
   lo publicado de verdad, no `main`).
5. 🔴 **Nunca suponer qué está publicado**: preguntárselo a Diego o mirar el editor.
6. 🪤 `mantenimiento_manuel.gs` se borró del editor a propósito (llevaba apellidos):
   no se re-pega aunque `que_pegar.js` o el empaquetador lo pidan.

## Arquitectura

- **Repo = verdad.** `v2/*.gs` + `v2/index.html` (fuente, sin minificar), remoto
  `diegonicolasmelo-cell/RCE-KINE`. En el editor van 9 archivos: los `svc_*.gs`
  viajan fusionados en `servicios.gs` (`build/fusionar_servicios.js`, por glob) y
  `build/paquete_migracion.js` arma el paquete completo. La carpeta
  `V3 colaborativa/` es el espejo que se entrega (guardia `paridad_v3`).
- `api.gs`: dispatcher único `api(accion, datos, token)`; las escrituras pasan por
  `_auditar`. `GET_LOGIN_INFO` es pre-auth.
- `esquema.gs`: **EVOLUCIONES tiene 396 columnas** (`testEsquema` las asserta).
  Columnas nuevas **siempre al final** de su hoja, y avisar
  `crearORepararEstructura()`. CAMAS_ESTADO termina en `COD_HOSPITAL`, `RESIDENTE`
  (2-dic-2026).
- **Identidad**: `PATIENT_ID` = episodio; el RUT = persona, solo en CAMAS_ESTADO y
  ARCHIVO_PACIENTES (`PAC_RUT` viaja transitorio, no se guarda en EVOLUCIONES). El
  RUT jamás sale en REM, tablero ni exportaciones. Los traslados re-estampan el
  episodio (`_reetiquetarEpisodioACama`).
- `AUTH_DEV_MODE=TRUE`: acceso abierto intencional (marcha blanca); login retirado de
  la vista (`LOGIN_UI_ACTIVO=false`), el mecanismo sigue detrás del flag.
- Frontend: `v2/index.html` único (~22.000 líneas). Convención `uiConfirm` (nunca
  `confirm()`), clase `.heredado` para lo que viene del turno anterior.
- **Enlace con Kaptus** (`svc_kaptus.gs`): el servidor de Kaptus reenvía controles y
  eventos del celular a `KAPTUS_CONTROLES` / `KAPTUS_EVENTOS`; el celular manda el
  `pid` y **manda el episodio, no el número de cama**. Vínculo por RUT cuando hay RUT
  en los dos lados. El alta del celular llega como `EGRESO` y el RCE da el alta
  oficial (solo si la cama sigue con ese episodio).

## La saga del boot (léela antes de tocar el arranque o la entrega)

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

## Verificación (skill `verificar`)

**165 guardias** en `build/checks/*.js` (dic-2026); poco más de la mitad usan navegador
(`chromium.launch`) y el resto son Node puro. Se juzgan **SOLO por el código de
salida** (`0` = pasa) — varias imprimen a propósito fallos SIMULADOS para
demostrar que los detectan, así que leer el texto y no el exit code lleva a
«arreglar» código sano.

```bash
node build/verificar.js                  # la batería entera, 4 en paralelo (~70 s)
node build/verificar.js eventos          # solo las que contengan «eventos»
node build/verificar.js --ver arranque   # la salida completa de una
```

**Estado al 2-dic-2026: 164 verdes, 1 roja conocida** (`hoja_registro_dia.js`, depende de las fuentes del servidor de pruebas). Una guardia no fija su propio sello: se fija la línea (`7.x`), no la entrega. El corredor
(`build/verificar.js`, ago-2026) **busca el Chromium de Playwright solo** y se
lo pasa a cada hijo: antes eso se exportaba a mano y era la causa de la mayoría
de las «rojas» —el navegador no estaba y el código estaba sano—. `rendimiento.js`
era la única guardia con la ruta escrita fija y por eso fallaba siempre en el
Mac; ahora lee `CHROMIUM_PATH` como el resto. El corredor **no tiene lista de
rojas conocidas** a propósito: una guardia que falla se arregla o se borra con
su razón escrita.

La lista buena es `ls build/checks/`: enumerarlas aquí es garantía de desfase.

Correr antes de entregar o commitear. Un bug que costó más de un
intercambio merece guardia nueva.

🪤 **Fechas en los bancos de prueba: siempre relativas a hoy, nunca fijas**, y en
las guardias con navegador que midan días, anclar `SHIFT='Dia'` y
`gDate.value = hoy()` (antes de las 9 el turno lógico es la noche anterior). Si una
guardia sale roja de la nada, `git stash` y volver a correrla antes de «arreglar»
código sano. Detalle en BITACORA.

## Buscador del proyecto (skill `rce-kine-rag`)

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

## Estado vivo (8-dic-2026)

**Lo publicado en producción** (8-dic-2026, aviso de Diego): **sello `7.22-modo-edicion`** (trae la 7.20 y la 7.21).
Antes (6-dic): **Versión 91, sello
`7.17-sabana-media-pantalla`**, sobre la implementación «MIGRACION»
(`AKfycbzVAFt…`), verificada en el `/exec` real. La 7.17 está en `develop`; el PR
#20 `develop → main` sigue abierto. La 7.16 (abajo) ya está publicada (Versión 90).

**En `main` y publicado (sello `7.16-eventos-en-linea`, Versión 90)**:
7.15 «RCE by Kaptus» (enlace inmediato, sábana, evolución prellenada desde el
celular) y 7.16 (eventos en línea) + lo de dic-2026: evolución en bloques con
resumen y «Corregir»; **la KTM ya no bloquea el guardado** (ni razón, ni
contraindicación, ni FSS para SBC: `validarKTM`/`validarSBC` quedaron sin uso);
metas por paciente (con fase y plan); 🧪 laboratorio pegado desde la tarjeta;
pestaña **📝 PAUTAS** (pauta 22, **abierta para todos** por ahora, sin
coordinación); historial = **Sábana · 🧪 Exámenes · APK**; la sábana muestra **solo
controles de Kaptus**, lo más nuevo a la izquierda, DVA en dosis y SAS actual; nota
por evento del celular que va al texto; Lista de pacientes (botón 🖨️ al costado de
Camas) con columna R, código del paciente y camas vacías; código paciente y
residente en el ingreso; el egreso limpia metas, fase, plan y vía del celular; Don
Mauri solo en la pantalla de carga. Esquema: `METAS_JSON`, `TS_METAS`,
`VA_KAPTUS_JSON`, `COD_HOSPITAL`, `RESIDENTE` en CAMAS_ESTADO y `LEUCOCITOS` en
GSA_IMPORTADAS ⇒ **`crearORepararEstructura()`** al publicar.

**🚚 Un solo backend — etapa 1 PROGRAMADA (5-dic-2026, rama `backend-unico-celular-en-rce`)**: el servidor de
Kaptus vive ahora dentro del RCE como `v2/svc_movil.gs`, **generado** por `build/movil_desde_kaptus.py` desde
`RCE-ALMA/backend/apps-script/Codigo.gs` (traslado tal cual: prefijo `mov_`, hojas y Propiedades `MOVIL_*`, el
enlace al RCE es una llamada interna a `pulseAtender`). `webapp.gs` deriva al celular los POST con su llave y los
GET con `?token=`/`?recurso=`. La mudanza (`svc_movil_migracion.gs`: `movilMigrarSIMULACRO/CONFIRMAR`) trae la
dotación, las llaves y SOLO los pacientes vigentes; en Kaptus se corre antes `exportarLlavesParaRce()`. Los
celulares cambian solo la dirección (enlace `#config?u=…&a=…`). 🔴 **Desde el 6-dic-2026 `v2/svc_movil.gs` ES
la fuente** (Diego: «RCE-ALMA debe quedar de lado»): se edita directo aquí. `build/movil_desde_kaptus.py` y el
`Codigo.gs` de RCE-ALMA **ya no se usan** — no regenerar (pisaría los cambios hechos aquí). La app del celular se muda
a un repositorio nuevo y limpio (opción A, 6-dic); RCE-ALMA queda archivado.
Guardia `backend_unico.js`. Siguiente: unir `MOVIL_*` con `KAPTUS_*` y la estadística desde ahí (PRD).

**📋 Pautas IAAS · perfil Supervisión (7-dic-2026, rama `pautas-iaas-enfermeria`, SIN publicar)**: `PRD_PAUTAS_IAAS.md`.
`v2/svc_pautas.gs` (hoja `PAUTAS_APLICADAS` que se crea sola, pase de 12 h para roles SUPERVISION/COORDINACION,
el servidor recalcula «Cumple») + `svc_movil.gs` (pase en el login, `pauta*`, Supervisión no escribe nada clínico).
Kaptus: `src/supervision/` con las 21 pautas copiadas del PDF y la hoja impresa sobre la página original. Diego lo
pega **al cambio de turno**; después `supervisionCrearUsuarios()` y las claves en persona. Guardia `pautas_iaas.js`.

**✎ Modo edición de Coordinación (8-dic-2026, sello `7.22-modo-edicion`, PUBLICADO por Diego el 8-dic y en `main`)**:
`PRD_MODO_EDICION_COORDINACION.md` (§7 bis = cómo quedó). Con la clave de Coordinación: ✖ anula controles, eventos y
GSA (desaparecen para quien mira; tachados + «Restaurar» para Coordinación); clic en un valor lo corrige (`_corr` guarda
lo del celular, ✎ visible para todos). Vuelve al celular como `AJUSTE_RCE` (app: `src/core/ajustes-rce.ts`).
Sin columnas nuevas. Guardias `modo_edicion.js` y `modo_edicion_ui.js`.

**🛡️ Auditoría en Kaptus (9-dic-2026, publicada con la 7.23)**: `PRD_AUDITORIA_EN_KAPTUS.md`.
Solo quien tiene «admin» = SÍ en la columna I de la hoja «usuarios» de Kaptus (Diego y Manuel); el servidor lo exige en
cada lectura con el pase del login. Solo mira. Guardia `auditoria_kaptus.js`.

**💉 Dosis numéricas (9-dic-2026, sello `7.23-dosis-numericas`, PUBLICADO por Diego el 9-dic y en `main` de los dos repos;
trae la auditoría, la huella/Face ID en la auditoría, `errorCelular`, `revisarAntesDelIngreso()` y `quienUsaEsteServidor()`)**: nunca «dosis baja/media/alta», solo la dosis; sábana con Sedación/DVA/Otras bombas; texto «HDN estable
con noradrenalina…», «Nitroglicerina en BIC a…», «Sedado con fentanilo… SAS 3». Celular: Precedex 0,2/0,5/0,8/1/1,2/1,5,
nitroglicerina (mcg/min, unidad por confirmar), FiO₂ con ▲▼ (21, 24, 25, 26, 28, 30, 35… 100), `KAP_OTRAS_DETALLE`.
**Regla nueva: todo dato clínico va al celular, al RCE y al texto — skill `dato-clinico-completo`.** Guardia `dosis_numericas.js`.

**🔴 El proyecto grande que viene — `PRD_KAPTUS_FUENTE_UNICA.md`**: Kaptus pasa a ser
la fuente única del registro y el RCE el visor/corrector, con **un solo backend (el
del RCE)**. Decisiones de Diego (4-dic): la atención del REM se cuenta igual que hoy;
el texto oficial se guarda desde el celular y se puede corregir y re-guardar en el
PC, pero el guardado ya no reescribe los datos; de Kaptus se migran solo los
pacientes vigentes y después su servidor se deja de usar; **Diego revisa las cifras
del mes en paralelo**. Pendiente: desde qué mes manda la nueva fuente.

**Abierto, esperando a Diego**
- Poda del bloque de Rehabilitación del modal (4 preguntas: detalles de IMT/EMS, lista
  única de motivos, condicionantes que esconden la KTM).
- Desvinculación de la cama 11 (Camila) que no se vio: revisar con la hora exacta.
- Cuadratura Kaptus ↔ RCE y campos escondidos que se heredan (revisión del 2-dic).
- Plan «Cables sueltos»: https://claude.ai/code/artifact/b9defc45-a2cd-42da-93cf-81730e977056
- Seguridad: confirmar respaldo diario (`instalarTriggerBackup`; el 4-nov avisó «ID
  de carpeta guardado inválido»), que la planilla no esté compartida «con cualquiera
  con el enlace», y poner los repos en privado (el historial de RCE-ALMA tiene RUT
  de funcionarios).
- PRD sin programar: `PRD_PWA_Y_LOGIN_REAL.md` (espera a informática),
  `PRD_PUBLICAR_SIN_PC.md`.
- La rama `fix/la-vni-viaja-al-rem-hospital` de Manuel (REM a destino externo) **no
  se fusiona** sin decisión explícita de Diego.
- Rama `rediseno-formulario-bloques`: prototipo en pausa, no se toca ni se fusiona.

### Reglas clínicas que conviene tener a mano

- ⏱️ **CÓMO SE CUENTAN LOS DÍAS DE VM** (Diego, 7-sep-2026, textual): «se
  cuentan corridos desde la primera intubación **pero son efectivos hasta la
  extubación**; si requiere reintubación **se suma a un total de VM**, pero
  son **días nuevos de VM desde la reintubación**». O sea: total = tramos
  anteriores (`DIAS_VM_PREVIOS`) + tramo vigente (desde el ancla de la cama),
  y la pantalla lo muestra como «VM tot/ep» cuando hubo reintubaciones. Los
  días de ESTADÍA son otro reloj (`FECHA_INGRESO`) y no se detienen nunca.
  Guardia: `pve_no_toca_los_dias` bloque 1c.
- 🫁 **UNA PVE SUPERADA NO SIEMPRE TERMINA EN EXTUBACIÓN** (Diego, 2-sep-2026:
  «sí existe»).   · **La buena noticia**: ningún consumidor cuenta extubaciones por
  `PVE_RESULTADO`; **todos leen `EXT_OCURRIO`** (REM, stats, entrega, tiempo
  extubado). `_extOcurrio()` es el punto único donde vive la suposición.
  · Programado en la v6.00 (`PRD_PVE_SUPERADA_SIN_EXTUBAR.md`): la PVE superada
  puede quedar sin extubación.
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

### Trampas que siguen activas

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

### Modo Coordinación — corregir fichas desde la app (ago-2026)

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

### Rutinas de mantenimiento disponibles (simulacro primero, siempre)

`auditoriaDeUso` (qué funciones se usan y cuáles nunca; solo lectura) ·
`repararEvolucionesAjenasSIMULACRO/CONFIRMAR` · `corregirTiempoExtubadoSIMULACRO/CONFIRMAR`
· `corregirPronosRepetidos` · `resellarDiasSoporte*` · `corregirIngresos*` ·
`archivarAnioHistorico*` · `resetearBaseDeDatos*` · `cargarInventarioInicial` ·
`medirArranque` · `medirGuardado` · `verificarTablero` / `medirTablero` ·
`medirGrilla` (cuánto tarda la lista de ventiladores; solo lectura) ·
`inventarioReconciliarSIMULACRO` / `inventarioReconciliarCONFIRMAR` ·
`plantillasResembrarSimular` / `plantillasResembrarAplicarAhora` /
`plantillasRestaurarDesde`. El detalle de cada una, en `BITACORA.md`.

🪤 **Cambiar `PLANTILLAS_UNIDAD_SEMILLA` no cambia lo que lee el turno**: la
siembra solo escribe con la hoja vacía. Para actualizar está la re-siembra de
`svc_plantillas.gs`; al cambiar la semilla, el cuerpo saliente se MUEVE a
`PLANTILLAS_UNIDAD_PUBLICADAS` (guardia `resiembra_plantillas.js`). Detalle en BITACORA.

### Privacidad — no se negocia

Los datos clínicos reales **no salen a APIs externas** sin anonimización y
aprobación institucional (Ley 19.628). El RUT jamás aparece en REM, tablero ni
exportaciones. En análisis y pipelines, filtrar por `PATIENT_ID`, nunca por
`ID_CAMA` sola — pero **en los lectores del episodio EN VIVO, no**: ahí el pid
puede faltar y filtrar esconde datos verdaderos del paciente que está en la cama.
