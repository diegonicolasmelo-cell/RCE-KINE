# Desegresar mismo día — hallazgos y diseño (3-oct-2026)

Worktree: hospital/rce-kine-desegresar, rama feature/desegresar-mismo-dia desde origin/develop 0c6d338 (front 7.04).
Repo real: ~/Documents/Claude Code/hospital/rce-kine (NO ~/Documents/RCE-KINE). RAG: ~/Documents/Claude Code/infra/rag-rce-kine.
Slack #mejoras-rce: NO leído (sin herramienta slack en esta sesión).

## Contrato
Terminado = (1) servidor `desegresarPaciente(datos, ctx)` + ruta api 'DESEGRESAR' auditada; (2) darAltaPaciente guarda instantánea;
(3) botón en la lista de egresados solo si fEgreso===hoy, confirmación con cama (sin RUT/nombre); (4) guardias nuevas: solo mismo día,
cama ocupada → aborta, idempotencia/doble clic, ida y vuelta restaura todo; (5) batería completa exit 0; (6) rama pusheada + PR feature→develop
+ paquete pegable. Fuera de alcance: rescate de la cama 4 de hoy (otra rama: fix/rescate-egreso-cama4), publicar, mergear.

## Efectos del egreso (darAltaPaciente, v2/svc_camas.gs:180)
1. INSERT ARCHIVO_PACIENTES (ID_ARCHIVO=uid('ARCH'), FECHA_EGRESO=hoyISO() calendario, TIMELINE_JSON=cama.TIMELINE_JSON previo).
2. INSERT TIMELINE hito tipo 'egreso' (via _agregarHitoInterno → también sincroniza TIMELINE_JSON de la cama).
3. _archivarEvolucionesDeCama: copia TODAS las EVOLUCIONES con ID_CAMA (incl. huérfanas sin PID) a EVOLUCIONES_ARCHIVO y las borra de la viva.
4. _limpiarCamaInterno: vacía ~70 campos de CAMAS_ESTADO (vía aérea, soporte, modo, TS_*, DISP_*_FECHA filtros, WEAN_PVE_JSON, CAT_*, ULT_*, TEXTO_EVO_*, KEY_*, etc.).
5. api.gs:96 _auditar → AUDIT_LOG (DAR_ALTA).
Indicadores/REM/stats/GSA leen ARCHIVO_PACIENTES en vivo (svc_indicadores:49, svc_rem:104, svc_stats:302, svc_gsa:214) → borrar la fila revierte los indicadores. No hay caché.

## Decisiones
- **Ventana "mismo día" = FECHA_EGRESO === hoyISO()** (fecha calendario con TZ de CONFIG): es la convención con la que el propio egreso se fecha y con la que lo cuentan REM/indicadores. No se usa turnoLogico: el egreso no se fecha por turno. Borde aceptado: egreso 23:50 no se puede deshacer 00:10.
- **La mitad del estado de la cama (CAMAS_ESTADO) NO está en ARCHIVO_PACIENTES** → sin instantánea no hay reversa fiel. darAltaPaciente pasa a guardar `DESEGRESO_JSON` (columna nueva en ARCHIVO_PACIENTES): fila completa de la cama + IDs de evoluciones archivadas + ID del hito + TS. Egresos SIN instantánea (todos los anteriores, incl. cama 4 de hoy) → se rechazan con mensaje claro (no se reconstruye a medias: inventaría filtros/vía aérea).
- Reversa: cama libre y sin PATIENT_ID (si no → aborta "reocupada"); mismo RUT activo en otra cama → aborta; restaura fila de la cama; devuelve evoluciones archivadas (por ID_EVOLUCION+PATIENT_ID) a EVOLUCIONES; borra hito egreso por ID_HITO; borra fila ARCHIVO_PACIENTES; re-sincroniza TIMELINE_JSON; AUDIT_LOG DESEGRESO con quién/cuándo/motivo + respaldo JSON de la fila de archivo (sin RUT en el resumen).
- Idempotencia: dentro de conLock se relee la fila de ARCHIVO por ID_ARCHIVO; si ya no existe → ok({yaRevertido}) o err claro; doble clic → el 2º encuentra la cama ocupada por el mismo pid → responde "ya desegresado" sin escribir.
- Nueva columna → testEsquema total +1 y hace falta cuadrarEncabezados().

## Implementación
- Paso 0 (lectura): testEsquema() solo fija EVOLUCIONES=396 a mano; ARCHIVO_PACIENTES no tiene conteo fijo → nada que subir ahí (ver Desvíos). svc_backup.gs = copia completa de la planilla a Drive (pesado) → respaldo vía auditar('DESEGRESO_RESPALDO').
- esquemaFilaAObjeto convierte Date→'yyyy-MM-dd'; repoActualizar preserva valores crudos de columnas no tocadas → restaurar SOLO campos que difieren de la instantánea (no reescribir fechas intactas).
- _archivarEvolucionesDeCama: se agrega 2º parámetro opcional (array de salida) para no romper limpiarCama (usa el número).
- Paso 1-3 hechos: esquema (DESEGRESO_JSON al final de ARCHIVO_PACIENTES), svc_timeline (_agregarHitoInternoSinSync devuelve idHito; _agregarHitoInterno {accion,idHito}), svc_camas (darAlta arma filaArchivo, la inserta tras archivar con DESEGRESO_JSON; devuelve idArchivo; desegresarPaciente nueva; obtenerArchivados.deshacible), api.gs case DESEGRESAR + smoke testFlujoCamas, mantenimiento.gs AUDIT_ACCIONES += DESEGRESAR. No hay tabla de roles.
- Paso 5 HECHO (3-oct-2026): build/checks/desegreso.js VERDE (exit 0, 0 ❌; escenarios a,d,b,c,c2,e,f). Arreglo: se agregó 'svc_stats.gs' a `archivos` (ahí vive _statISO).
- Mutación: sin la validación de fecha (svc_camas.gs:355 → `false &&`) → b ROJO (3 fallos, exit 1); sin la validación de cama reocupada (:368 → `if (false)`) → c ROJO (3 fallos, exit 1). Ambas revertidas (cmp idéntico al respaldo). Nota: con la mutación 2, d sigue verde (la 2ª llamada sale por NO_ENCONTRADO antes de llegar a esa rama).
- Espejo V3 colaborativa regenerado (api/esquema/mantenimiento copiados 1:1 + fusionar_servicios.js) → paridad_v3 verde.
- Batería: 140/141 verdes, exit 1. Única roja: panel_no_pisa_datos.js, PREEXISTENTE (ruta fija file:///home/user/RCE-KINE; también roja sobre HEAD 0c6d338 limpio). ayuda.js salió roja 1 vez en la 1ª corrida en paralelo y verde 3/3 sola y en la 2ª corrida: probable inestabilidad por carga, sin verificar.
- node_modules: symlink build/node_modules → ../rce-kine/build/node_modules (NO commiteado).
- Commit + push de la rama feature/desegresar-mismo-dia (sin PR, sin merge).
- PENDIENTE: front index.html (botón en arcRender, uiConfirm + motivo, stopPropagation, deshabilitar al clic, toast+recargar()+arcCargar()); sello VERSION en build/empaquetar_cohete.js; batería completa node build/verificar.js; paquete entrega-gas.

## Desvíos
- testEsquema() solo fija a mano EVOLUCIONES=396; ARCHIVO_PACIENTES no tiene conteo → no se subió nada (EVOLUCIONES/EVOLUCIONES_ARCHIVO no cambian).
- Doble clic con la fila ya borrada: datos no traen CAMA_ORIGEN → desegresarPaciente acepta pistas opcionales {idCama, patientId} (el front debe mandarlas desde la fila de la lista); sin pistas → NO_ENCONTRADO sin escribir.
- Restauración de la cama: solo los campos que difieren de la instantánea (no reescribe fechas crudas intactas).
- Respaldo: auditar('DESEGRESO_RESPALDO') con la fila sin NOMBRE/RUT/DESEGRESO_JSON/TIMELINE_JSON, cortado a 45.000 chars; svc_backup (copia de planilla entera) descartado por desproporcionado.
- El motivo (texto libre del usuario) va al RESUMEN de AUDIT_LOG 'DESEGRESO' (lo pidió el diseño); el front debe advertir "sin nombre ni RUT".
- Extra: también se rechaza si el mismo PATIENT_ID está activo en otra cama (además del RUT).

## Front y cierre (3-oct-2026, 2ª sesión)
- index.html: arcRender agrega columna con botón «↩️ Deshacer egreso» solo si `deshacible===true` (stopPropagation); `arcDeshacer(i,btn)` nueva: se apaga al 1er clic, uiConfirm con la cama (sin nombre/RUT) + textarea de motivo (≥5) + aviso «No escriba nombre ni RUT», manda {idArchivo:a.id,idCama,patientId,motivo} a DESEGRESAR; ok → toast + recargar() + arcCargar(); error → re-enciende, toast sin afirmar «no se cambió nada» (si se cortó la red el servidor pudo alcanzar) y refresca la lista.
- desegreso.js escenario g (front, vm con arcRender/arcDeshacer reales). Mutaciones: `a.deshacible?` → g ROJO; sin `btn.disabled=true` → g ROJO (doble clic = 2 envíos). Revertidas.
- Sello 7.05-deshacer-egreso-mismo-dia en empaquetar_cohete.js y en el meta rce-version; espejo V3 regenerado.
- aviso_error_al_centro.js fijaba /^7\.04-/ → ahora compara el meta contra VERSION del empaquetador (propiedad).
- Batería: 140/141, exit 1; única roja panel_no_pisa_datos.js (preexistente, ruta fija). ayuda.js verde.
- que_pegar contra origin/develop: api, esquema, index, mantenimiento, servicios + crearORepararEstructura() (cambió esquema) y cuadrarEncabezados().
