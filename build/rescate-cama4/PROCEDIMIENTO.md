# Rescate del egreso por error, cama 4 (3-oct-2026): procedimiento para Manuel

**Nada de esto se ha ejecutado contra producción.** Requiere tu OK y aviso a Diego.
No hace falta crear una versión nueva de la implementación (el editor corre el código
guardado; la URL `/exec` no cambia). **No hace falta `cuadrarEncabezados()`**: no se
agregan columnas a ninguna hoja del esquema (la hoja `RESPALDO_REVERSION` es nueva y
queda fuera del esquema).

## Por qué una función y no pasos a mano

El egreso tocó 4 hojas (ver `HALLAZGOS.md`) y movió N filas de 195 columnas de
EVOLUCIONES_ARCHIVO a EVOLUCIONES. A mano, a mitad de turno, es fácil mover una fila
de otro episodio (el archivo de la cama 4 tiene filas de ocupantes anteriores y
huérfanas), dejar una duplicada o perder una. La función filtra por PATIENT_ID,
respalda antes, repone antes de borrar, comprueba al final y aborta ante cualquier
ambigüedad.

## Pasos

**Paso 0. Confirmar que producción tiene el código que el script necesita.**
El rescate llama a `backupDiario`, `_sincronizarTimelineCama` y `ESQUEMA`. Si la versión
publicada es muy antigua, alguna no existe y el script falla a mitad.
En el editor de Apps Script, abrir cada archivo de la lista de la izquierda
(`servicios.gs`, `esquema.gs`, `infra.gs`...) y pulsar **Ctrl+F** (Cmd+F en Mac), pegar el nombre
y ver que aparezca una **definición**, no solo un uso:
`function backupDiario`, `function _sincronizarTimelineCama` y `const ESQUEMA`
(si no la encuentras con esa forma, busca `ESQUEMA =`). Las tres deben aparecer.
Si falta alguna: **parar** y avisar a Diego; no seguir.

1. **Que nadie use la cama 4 hasta terminar.** Si alguien ya ingresó a otro paciente
   en la cama 4, la función aborta: avisar antes de seguir.

2. **Averiguar la hora del egreso y sacar la foto previa.** La fila de la cama no se puede
   reconstruir sin la foto (vía aérea, soporte, relojes de días).
   - *Hora del egreso:* abrir la hoja **AUDIT_LOG** de la planilla, filtrar la columna
     `ACCION` por `DAR_ALTA` y buscar la fila de hoy (03-oct-2026) de la cama 4 (columna
     `ID_ENTIDAD` = 4, o el `PATIENT_ID` que el simulacro mostrará). Anotar su
     **`TIMESTAMP`**: esa es la hora exacta del egreso por error.
   - *Elegir la versión:* planilla RCE-KINE > Archivo > Historial de versiones > Ver el
     historial de versiones. En el panel derecho cada versión tiene fecha y hora. Elegir la
     **más reciente cuya hora sea ANTERIOR al `TIMESTAMP` anotado** (si hay duda, una más
     antigua es segura, pero puede traer la cama atrasada: el simulacro avisará). Con esa
     versión abierta: ⋮ junto a ella > **Crear una copia** (la copia de las 11:36).
   - *Pasar la foto a la planilla viva (sin permisos nuevos):* en la copia, clic derecho en la
     pestaña **CAMAS_ESTADO** > **Copiar en** > **Hoja de cálculo existente** > elegir la planilla
     viva > Insertar. Abrir la viva: aparece «Copia de CAMAS_ESTADO»; clic derecho > **Cambiar
     nombre** > exactamente **`FOTO_CAMAS`** (mayúsculas, sin espacios). El script lee esa
     pestaña con la planilla activa; no usa IDs ni Drive. Si no existe, aborta explicando esto.
   - *Plan B:* repetir lo mismo con una copia del respaldo automático de hoy (03-04 AM) de la
     carpeta `RCE_KINE_backups` (puede no tener lo guardado esta mañana; el simulacro lo avisa).

3. Editor de Apps Script > **+ > Script** > nombre `rescate_cama4` > pegar
   `rescate_egreso_cama4.gs` completo (no hay nada que editar dentro). **Guardar** (Ctrl+S).

4. **Ejecutar el simulacro.** En la barra superior del editor hay un **selector de funciones**
   (menú desplegable a la izquierda del botón ▶ Ejecutar). **Cuidado: el selector puede quedar
   en la última función que corriste o en otra distinta (incluso en una que escribe).**
   Antes de cada ▶, leer en voz alta el nombre que muestra el selector: para este paso debe
   decir exactamente **`rescatarEgresoCama4SIMULACRO`**. Si dice otra cosa, abrir el selector y
   elegirla. Recién entonces ▶ Ejecutar.
   - *Dónde ver el registro:* abajo en el editor, panel **Registro de ejecución** (si no se
     ve, menú **Ver > Registros de ejecución**, o el ícono de «Ejecuciones» en la barra
     izquierda). Esperar a que diga «Ejecución finalizada».
   - Debe decir: 1 egreso, cama libre, 1 hito, cuántas evoluciones vuelven, la foto con vía
     aérea/soporte, el bloque HUERFANAS y terminar en «Todo calza». Si dice ABORTA, parar y
     mandar el registro (sin nombres). Si dice AVISO de foto atrasada, se puede seguir, pero
     después hay que re-guardar ese turno.

5. **Revisar las evoluciones huérfanas de la cama 4 (decisión a mano, antes de CONFIRMAR).**
   El egreso archivó evoluciones de la cama 4 que **no tienen `PATIENT_ID`**. CONFIRMAR **no**
   las mueve (podrían ser de otro ocupante). El bloque HUERFANAS del simulacro lista las que
   tienen `TURNO_KEY` dentro del episodio (fechas de ingreso a egreso del paciente).
   - *Cómo identificarlas sin exponer RUT:* abrir la hoja **EVOLUCIONES_ARCHIVO**, filtrar
     `ID_CAMA` = 4 y `PATIENT_ID` vacío, y ubicar solo las filas cuyo `TURNO_KEY` aparece en
     el registro. Mirar **solo** las columnas `TURNO_KEY`, `ID_CAMA`, `PATIENT_ID` y la
     firma/turno; no abrir ni copiar columnas de identidad (nombre, RUT) y no pegarlas en
     ningún chat.
   - *Decidir:* comparar su `TURNO_KEY` con los turnos del paciente (los de las evoluciones
     que sí vuelven). Si un turno huérfano cae en un día/turno **sin** otra evolución del
     paciente y la cama 4 era suya esos días, probablemente es suyo (puede ser una pronación o
     una atención previa que se perdería). Si el mismo turno ya tiene evolución del paciente,
     o hay un ocupante anterior en esas fechas, **no** es suyo.
   - *Si se decide devolverlas:* se hace **después** de CONFIRMAR (paso 7): copiar la fila a
     EVOLUCIONES, escribir en `PATIENT_ID` el del episodio (lo muestra el registro) y recién
     entonces borrar la fila de EVOLUCIONES_ARCHIVO. Si hay dudas, dejarlas y avisar a Diego.
   - Anotar la decisión (qué `TURNO_KEY`, devueltas o no) antes de seguir.

6. **Ejecutar CONFIRMAR.** Mismo cuidado con el selector: debe decir exactamente
   **`rescatarEgresoCama4CONFIRMAR`** (no el SIMULACRO ni ninguna otra) antes de ▶. Leer el
   registro en el mismo panel. Debe terminar en
   `COMPROBACION: ... duplicados=0 | hitos de egreso=0` y «RESCATE COMPLETO».
   Si se corta a la mitad (tiempo, red), volver a correr CONFIRMAR: es idempotente.

7. Recargar la app: la cama 4 vuelve con el paciente, sus días y su historial. Si hubo
   AVISO, abrir la cama y volver a guardar el turno indicado. Aquí se ejecuta lo decidido
   en el paso 5 sobre las huérfanas.

8. **Borrar el archivo `rescate_cama4` del editor** y borrar la pestaña **`FOTO_CAMAS`** de la planilla viva (CONFIRMAR no la borra: lleva la
   identidad del paciente) y la copia de las 11:36 de Drive.
   La hoja `RESPALDO_REVERSION` queda en la planilla (contiene identidad del paciente:
   no exportarla ni compartirla; se puede borrar cuando Diego lo confirme).

## Por qué no deja duplicados ni altera indicadores

- **Egresos del día/mes:** salen de ARCHIVO_PACIENTES por FECHA_EGRESO. La fila falsa
  se borra → el egreso deja de contarse. Ningún otro egreso se toca (filtro por ID_ARCHIVO).
- **Días de estadía / VA / VM:** los relojes `TS_INGRESO`, `TS_INICIO_VA`,
  `TS_INICIO_SOPORTE` vuelven exactos desde la foto → el conteo sigue desde el inicio
  real, no desde hoy. El contador sellado DIAS_VM de cada evolución no se toca.
- **Atenciones / turnos VM / KTM:** salen de EVOLUCIONES ∪ EVOLUCIONES_ARCHIVO. Cada
  evolución queda en UNA sola de las dos (se inserta en la viva, se comprueba que esté,
  y solo entonces se quita del archivo). La comprobación final exige 0 en el archivo,
  0 ID_EVOLUCION repetidos y vivas = antes + repuestas.
- **Ingresos y reingresos:** se conserva el mismo PATIENT_ID y el hito de ingreso
  original → no hay ingreso nuevo ni, al egresar de verdad, un reingreso falso por RUT.
- **Lo que NO se toca:** AUDIT_LOG (queda DAR_ALTA y se agrega REVERTIR_EGRESO_ERROR),
  REINTUBACIONES, PROCEDIMIENTOS, EVALUACIONES, GSA, evoluciones de otros episodios y
  las huérfanas sin PATIENT_ID que el barrido archivó a propósito.

## Riesgos que quedan

- Una **entrega de turno** guardada entre el egreso y el rescate muestra la cama 4 libre:
  es documento histórico, no se corrige.
- Si **ya se generó el REM de octubre** después del egreso, regenerarlo.
- Si la foto es del respaldo de las 03 AM, lo guardado esta mañana en la ficha de la cama
  (filtros, evaluaciones, textos del turno) puede volver atrasado hasta el próximo guardado.
- El script toma el candado del sistema mientras corre (~1 min, por la copia de respaldo):
  quien guarde en ese momento verá «Sistema ocupado, reintenta».

## Evidencia

`node sim_sintetica.js rescate_egreso_cama4.gs` (ejecutado desde `build/rescate-cama4/`)
corre la función contra un repositorio en memoria con datos **sintéticos** y verifica con
asserts (sale con código 1 si algo falla): SIMULACRO sin escrituras y con huérfanas listadas,
caso feliz, re-corrida (aborta: ya hecho), falta la pestaña FOTO_CAMAS (aborta sin escribir) y cama ocupada por otro (aborta).
