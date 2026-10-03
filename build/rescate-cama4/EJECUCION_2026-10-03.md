# Ejecución del rescate de la cama 4 — 3-oct-2026 (bitácora, sin datos personales)

Operador: subagente rce-kine-operador, Chrome de Manuel (Claude in Chrome). Hora de inicio: 17:26 (date).
Estado al cierre: **detenido en el Paso 2, antes de crear la copia. NADA se escribió en producción**
(ni archivo de script, ni copia de Drive, ni simulacro, ni CONFIRMAR). Cierre por umbral de contexto (120k).

## Paso 0 — OK
Editor `1MCWmlR4…C-6` (proyecto «RCE KINE 3.0», contenedor = planilla «RCE KINE VERSION 3.0»,
ID `14YkAbeK-FcyL5lxFZGgvy5tn8xQLJ8SFBeNE681uDKs`). En los 13 modelos del editor hay UNA definición de:
`backupDiario`, `_sincronizarTimelineCama`, `const ESQUEMA`, y también de todo lo demás que el script usa
(conLock, repoLeerTodos(hoja,filtroKey,filtroVal), repoBuscarPorId, repoActualizar, repoInsertarVarios,
repoEliminarDonde, _statISO, esVerdadero, listarBackups, esquemaFilaAObjeto, esquemaObjetoAFila, auditar,
ahoraTS, _repoAsegurarFilas, COL, TOTAL_COLS, FILA_DATOS). Ningún nombre `_resc*` ni `rescatar*` existe:
sin choque de nombres.

## Paso 1 — OK
CAMAS_ESTADO cama 4 (lectura gviz, solo columnas ID_CAMA/OCUPADA/PATIENT_ID/ULTIMO_TURNO_KEY):
OCUPADA=FALSE, PATIENT_ID vacío. Cama libre.

## Paso 2 — a medias
AUDIT_LOG, DAR_ALTA de la cama 4 (solo columnas TIMESTAMP/ACCION/ENTIDAD/ID_ENTIDAD/PATIENT_ID):
- **2026-10-03 11:43:02**, PATIENT_ID `a0a93936-b993-457d-b417-85bbb146d2d6`  ← el egreso por error.
- Ojo: hubo otro DAR_ALTA de la cama 4 el 2026-10-02 18:42:06 (otro PATIENT_ID, `f57e8eef…`): ocupante
  anterior. Relevante para decidir las huérfanas (paso 5).
Historial de versiones de hoy: 17:19 (actual), 16:49, grupo 11:43 (con 11:36 y 11:35 dentro), 6:38, 5:23.
La versión candidata es **3-oct 11:36** (la de 11:43 es del mismo minuto del egreso: se descarta).
La vista de 11:36 en CAMAS_ESTADO dice «No hay cambios en esta hoja en esta revisión» (normal: solo indica
que esa revisión no tocó CAMAS_ESTADO). Al hacer clic en el nombre se abrió el campo de renombrar; se canceló
con Escape sin cambiar el texto (sigue «3 de octubre, 11:36»). **No se creó la copia.**

## Lo que falta (en orden)
1. En el panel de historial, ⋮ de «3 de octubre, 11:36» > Crear una copia; anotar el ID.
2. Paso 3: archivo de script `rescate_cama4`, pegar el .gs, ID en `_RESC_FUENTE_ID`, guardar con el botón.
3. Paso 4 SIMULACRO (selector = rescatarEgresoCama4SIMULACRO) y leer el registro; el simulacro confirma que en
   la foto la cama 4 tiene el PATIENT_ID `a0a93936…` ocupándola; si no, aborta solo.
4. Paso 5 huérfanas: reportar, no mover. 5. CONFIRMAR solo si «Todo calza». 6. Recargar app. 7. No borrar nada.

---
## Corrida 2 (operador, 3-oct-2026 17:32)
### Paso 2 — copia creada (OK)
Historial > ⋮ de «3 de octubre, 11:36» > Hacer una copia (Mi unidad, SIN compartir; el diálogo avisó que también
copia el script adjunto, esperado). Copia: «Copia de RCE KINE VERSION 3.0 - 3 de octubre, 11:36»,
ID `1BJZjdvY32dnRJuCnlr1DtbjObyI1NUlOtGZXHJtShCo`. No se restauró ni renombró ninguna versión.
### Paso 3 — script pegado y guardado (OK)
Editor > + > Apps Script > nombre `rescate_cama4` (modelo `file:///editor-1/file_13.js`; el contenido por defecto era
`myFunction` vacío). Pegado con `fetch` desde servidor local (127.0.0.1:8766, ya apagado) + `model.setValue`:
21.452 caracteres en el editor = 21.452 del archivo, `igual: true`, 401 líneas de Monaco (400 + línea vacía final),
cola idéntica a la del .gs, `_RESC_FUENTE_ID` = ID de la copia (comprobado por `includes`), el ID de la planilla viva
NO aparece. Guardado con el botón «Guardar proyecto en Drive»: encabezado pasó de «Guardando…» a la nube (~25 s).
El selector de funciones quedó en `rescatarEgresoCama4SIMUL…` (truncado en pantalla; no se verificó el nombre completo).
### Paso 4 — NO ejecutado
Cierre en punto seguro por umbral de contexto del subagente (>100k). No se pulsó ▶, no hubo pedido de permisos,
no hay Registro de ejecución que transcribir. Nada borrado, nada restaurado, CONFIRMAR no corrido.
Siguiente corrida: abrir el editor, desplegar el selector y confirmar EXACTO `rescatarEgresoCama4SIMULACRO` → ▶ →
leer Registro (si pide autorización de Google, la acepta Manuel).

---
## Corrida 3 (operador, 3-oct-2026 ~17:36) — Paso 4 SIMULACRO ejecutado
Selector confirmado por comparación exacta de texto = `rescatarEgresoCama4SIMULACRO` (28 caracteres, no contiene CONFIRMAR).
▶ pulsado una vez. Sin diálogo de autorización de Google. Registro de ejecución completo:
1. 17:36:45 Aviso — Se ha iniciado la ejecución
2. 17:36:45 Información — === SIMULACRO (no se escribe nada) ===
3. 17:36:45 Información — cama 4 - egreso del 2026-10-03
4. 17:36:47 Información — **ABORTA sin cambiar nada: 0 egresos de la cama 4 el 2026-10-03 en ARCHIVO_PACIENTES.**
5. 17:36:47 Aviso — Se ha completado la ejecución
Veredicto: **ABORTA** (el filtro de rescatar...gs línea ~85 exige CAMA_ORIGEN == '4' y _statISO(FECHA_EGRESO) == '2026-10-03' en la hoja ARCHIVO_PACIENTES de la planilla donde corre el script; dio 0 filas).
Observación SIN verificar: causa probable = formato de CAMA_ORIGEN/FECHA_EGRESO en la fila real (p. ej. «Cama 4», fecha como texto/zona horaria) o que el script esté ligado a otra planilla; no se comprobó.
No se leyeron evoluciones, hitos, foto ni huérfanas (el script aborta antes). Nada escrito, CONFIRMAR no corrido.

---
## Diagnóstico aborto (solo lectura, 3-oct-2026 ~18:00)
Método: gviz de solo lectura sobre la planilla viva (14YkAbeK…), columnas no identitarias. Nada escrito.
- **La fila SÍ existe** en ARCHIVO_PACIENTES (140 filas): ID_ARCHIVO `ARCH_1791038576844_RA6C9`, PATIENT_ID `a0a93936-b993-457d-b417-85bbb146d2d6` (texto), CAMA_ORIGEN `4` (texto), FECHA_INGRESO `2026-10-02` (texto), MOTIVO `Traslado a sala`, DIAS_TOTAL 1.
- **FECHA_EGRESO está VACÍA** (columna F, texto). Por eso `_statISO('')` = '' y el filtro (línea 85) da 0 filas.
- Referencia del egreso previo de la cama 4 (2-oct): `ARCH_1790977316204_DPX8Z`, CAMA_ORIGEN `4`, FECHA_EGRESO `2026-10-02` (texto yyyy-MM-dd). Formato normal: el filtro habría calzado ahí.
- **Causa**: AUDIT_LOG `AUD_1791055598262_O438L` (2026-10-03 16:26:38, usuario `coordinacion`, firma MFB, `COORD_CORRIGE_FICHA`, ID_ENTIDAD = el ARCH_… de arriba): «Fecha de egreso: «2026-10-03» → «»». El mismo cambio está en CORRECCIONES_JSON de la fila. O sea, el DAR_ALTA de las 11:43:02 (EGT, ID_ENTIDAD 4) escribió bien 2026-10-03 y una corrección de coordinación lo BORRÓ 5 h después, antes del simulacro (17:36). No es problema de formato ni de zona horaria ni de planilla equivocada.
- Estado actual: CAMAS_ESTADO cama 4 = Libre, sin PATIENT_ID; el paciente no figura en ninguna otra cama. Una cama 12 tuvo otro DAR_ALTA a las 17:19:29 (MFB, otro PATIENT_ID): fuera de alcance, solo se anota.
- **Pregunta abierta para Manuel/Diego**: ¿la corrección de 16:26 fue intencional? Y ojo, FECHA_EGRESO vacía deja al egreso fuera de indicadores por fecha; restaurarla al rescatar es parte del arreglo.
### Cambio mínimo propuesto (NO aplicado)
Identificar el egreso por PATIENT_ID + cama (no por fecha), y usar la fecha fija si FECHA_EGRESO viene vacía:
```diff
-const _RESC_FECHA = '2026-10-03';
+const _RESC_FECHA = '2026-10-03';
+const _RESC_PID   = 'a0a93936-b993-457d-b417-85bbb146d2d6'; // verificado vs AUDIT_LOG DAR_ALTA 11:43:02
@@ línea 84-86
-    return String(a.CAMA_ORIGEN).trim() === cama && _statISO(a.FECHA_EGRESO) === fecha;
+    const fe = _statISO(a.FECHA_EGRESO);   // vacia si coordinacion la borro (16:26)
+    return String(a.CAMA_ORIGEN).trim() === cama && String(a.PATIENT_ID).trim() === _RESC_PID &&
+           (fe === fecha || fe === '');
@@ línea 157
-  const desde = _statISO(arch.FECHA_INGRESO), hasta = _statISO(arch.FECHA_EGRESO);
+  const desde = _statISO(arch.FECHA_INGRESO), hasta = _statISO(arch.FECHA_EGRESO) || fecha;
```
Al borrar el archivo (línea ~324) la fila se elimina igual, así que la fecha vacía no se arrastra. Pendiente: correr de nuevo SIMULACRO tras pegar, y re-verificar con sim_sintetica.js que el caso FECHA_EGRESO vacía queda cubierto.

---
## Corrida 4 — SIMULACRO con el script 97465d0 (3-oct-2026, 17:46)
Script pegado en el editor (407 lineas, 21.901 caracteres en el repo; en el editor 21.945 = 21.901 + 44 del ID) con `_RESC_FUENTE_ID` = ID de la copia de las 11:36 (44 caracteres, empieza con `1BJZjd`, igual al de la pestana de la copia). Guardado (icono de nube sin "Guardando"). Servidor temporal de pegado apagado. Funcion ejecutada: `rescatarEgresoCama4SIMULACRO` (verificada por texto exacto antes de ▶). No se corrio CONFIRMAR.

Registro de ejecucion (sin nombres ni RUT):
```
17:46:04 Aviso        Se ha iniciado la ejecución
17:46:05 Información  === SIMULACRO (no se escribe nada) ===
17:46:05 Información  cama 4 - egreso del 2026-10-03
17:46:06 Información  egreso: ARCH_1791038576844_RA6C9 - PATIENT_ID a0a93936-b993-457d-b417-85bbb146d2d6 - motivo: Traslado a sala
17:46:06 Información  cama 4: libre (como la dejo el egreso).
17:46:06 Información  TIMELINE: 1 hito de egreso a borrar (HITO_1791038577074_29AXU)
17:46:08 Información  EVOLUCIONES_ARCHIVO: 2 del episodio (2 vuelven a EVOLUCIONES, 0 ya estaban y solo se quitan del archivo)
17:46:08 Información  EVOLUCIONES (viva): 0 del episodio antes del rescate
17:46:11 Información  HUERFANAS (cama 4 sin PATIENT_ID en EVOLUCIONES_ARCHIVO): 0 en total, 0 dentro del episodio (2026-10-02 a 2026-10-03). CONFIRMAR NO las mueve.
17:46:11 Información  ABORTA sin cambiar nada: no se pudo abrir la foto: Specified permissions are not sufficient to call SpreadsheetApp.openById. Required permissions: https://www.googleapis.com/auth/spreadsheets
17:46:11 Aviso        Se ha completado la ejecución
```
**Veredicto: ABORTA (sin escribir nada).** Lo que ya funciona con el script nuevo: encuentra el egreso pese a la FECHA_EGRESO vacia (PATIENT_ID + cama), 1 hito, 2 evoluciones del archivo vuelven, 0 viva, 0 huerfanas. **Bloqueo nuevo**: el manifiesto (appsscript.json) tiene `spreadsheets.currentonly`, que no permite `SpreadsheetApp.openById` sobre la copia; hace falta el scope `https://www.googleapis.com/auth/spreadsheets`, lo que obliga a que Google pida reautorizar. No se toco el manifiesto ni se autorizo nada: decision de Manuel. Sin la foto, no se verifico via aerea/soporte ni relojes.

---
## Cambio de metodo (3-oct-2026, tras Corrida 4)
openById no esta permitido (manifiesto solo spreadsheets.currentonly; Manuel decidio no ampliarlo). El script ahora lee la foto de la pestana FOTO_CAMAS de la planilla viva (copiada a mano desde CAMAS_ESTADO de la copia de las 11:36). CONFIRMAR no la borra: la borra Manuel en el paso 8. Ver PROCEDIMIENTO.md.
