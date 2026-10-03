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

1. **Que nadie use la cama 4 hasta terminar.** Si alguien ya ingresó a otro paciente
   en la cama 4, la función aborta: avisar antes de seguir.
2. **Sacar la foto previa al egreso** (la fila de la cama no se puede reconstruir sin
   ella: vía aérea, soporte, relojes de días):
   planilla RCE-KINE > Archivo > Historial de versiones > abrir la versión
   inmediatamente **anterior** a la hora del egreso > ⋮ > **Crear una copia**.
   Copiar su ID (entre `/d/` y `/edit`).
   *Plan B:* el respaldo automático de hoy (03-04 AM) de la carpeta `RCE_KINE_backups`
   (puede no tener lo guardado esta mañana; el simulacro lo avisa).
3. Editor de Apps Script > **+ > Script** > nombre `rescate_cama4` > pegar
   `rescate_egreso_cama4.gs` completo. En la línea `const _RESC_FUENTE_ID = '';`
   pegar el ID de la copia. Guardar.
4. Ejecutar **`rescatarEgresoCama4SIMULACRO`**. Leer el registro: debe decir 1 egreso,
   cama libre, 1 hito, cuántas evoluciones vuelven, la foto con vía aérea/soporte, y
   terminar en «Todo calza». Si dice ABORTA, parar y mandar el registro (sin nombres).
   Si dice AVISO de foto atrasada, se puede seguir, pero después hay que re-guardar ese turno.
5. Ejecutar **`rescatarEgresoCama4CONFIRMAR`**. Debe terminar en
   `COMPROBACION: ... duplicados=0 | hitos de egreso=0` y «RESCATE COMPLETO».
   Si se corta a la mitad (tiempo, red), volver a correr CONFIRMAR: es idempotente.
6. Recargar la app: la cama 4 vuelve con el paciente, sus días y su historial. Si hubo
   AVISO, abrir la cama y volver a guardar el turno indicado.
7. **Borrar el archivo `rescate_cama4` del editor** y borrar la copia de la foto de Drive.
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

`node build/rescate-cama4/sim_sintetica.js build/rescate-cama4/rescate_egreso_cama4.gs`
corre la función contra un repositorio en memoria con datos **sintéticos**: caso feliz,
re-corrida (aborta: ya hecho), sin foto (aborta) y cama ocupada por otro (aborta).
