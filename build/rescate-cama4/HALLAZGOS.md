# Rescate del egreso por error de la cama 4 (3-oct-2026): hallazgos

Base: `develop` @ 0c6d338 (v7.04). Código leído directamente en `v2/` (el índice
del RAG es del 7-sep y puede estar atrasado). Ningún dato de paciente en este archivo.

## Qué hace el egreso (botón «Confirmar egreso» → `gs('DAR_ALTA')`)

Cadena: `index.html:_ejecutarEgreso` → `api.gs:api` caso `DAR_ALTA` →
`api.gs:_auditar` → `svc_camas.gs:darAltaPaciente` (todo dentro de `conLock`).

| # | Efecto | Hoja | Dónde |
|---|--------|------|-------|
| 1 | Inserta UNA fila de resumen del episodio (`ID_ARCHIVO=ARCH-…`, `FECHA_EGRESO=hoyISO()`, `CAMA_ORIGEN`, días, KTR, desenlace de vía aérea, identidad, `TIMELINE_JSON` de la cama) | ARCHIVO_PACIENTES | `svc_camas.gs:darAltaPaciente` (`repoInsertar`) |
| 2 | Inserta un hito `TIPO='egreso'` («Alta de UCI. Motivo: …») y re-sincroniza el cache de hitos de la cama | TIMELINE (+ CAMAS_ESTADO.TIMELINE_JSON) | `svc_timeline.gs:_agregarHitoInterno` → `_sincronizarTimelineCama` |
| 3 | COPIA a EVOLUCIONES_ARCHIVO **todas** las evoluciones con `ID_CAMA` de la cama (barrido por cama: incluye huérfanas sin PATIENT_ID) y las BORRA de la hoja viva | EVOLUCIONES → EVOLUCIONES_ARCHIVO | `svc_camas.gs:_archivarEvolucionesDeCama` |
| 4 | Vacía la fila de la cama: OCUPADA=false, Libre, identidad, vía aérea, soporte, fechas y relojes `TS_*`, textos del turno, categorías, `ULT_*`, `DISP_*`, `WEAN_*`, `TIMELINE_JSON` | CAMAS_ESTADO | `svc_camas.gs:_limpiarCamaInterno` |
| 5 | Traza `ACCION='DAR_ALTA'`, entidad ARCHIVO_PACIENTES, idEntidad=cama, PATIENT_ID | AUDIT_LOG | `api.gs:_auditar` → `infra_log.gs:auditar` |

**No toca:** REINTUBACIONES, PROCEDIMIENTOS, EVALUACIONES, GSA, ENTREGAS_TURNO,
INDICADORES_HISTORICO (ningún .gs lo escribe), REM (solo al generarlo a mano).
**No hay caché de datos clínicos** que limpiar (CacheService solo en auth/docs/coordinación).

## Lo que NO se puede reconstruir desde el archivo

`_limpiarCamaInterno` borra estado de la cama que ARCHIVO_PACIENTES no guarda:
VIA_AEREA, TOT_*, TQT_*, SOPORTE, MODO, FECHA_INICIO_VA/SOPORTE, **TS_INGRESO /
TS_INICIO_VA / TS_INICIO_SOPORTE** (relojes de días de estadía/VA/VM), FASE_JSON,
KTM_*, textos y claves del turno, CAT_*, ULT_*, DISP_* (fechas de filtros),
WEAN_*, CHARLSON, INGRESO_TIPO, TALLA, PESO_IDEAL, ECF, AISLAMIENTO.
=> La fila de la cama debe venir de una **foto previa al egreso**: una copia de
la planilla hecha desde *Historial de versiones* (exacta) o el respaldo diario
automático de las 03-04 AM (`svc_backup.gs:backupDiario`, carpeta `RCE_KINE_backups`).

## Por qué NO reingresar desde la app

`ingresarPaciente` crea un PATIENT_ID nuevo: episodio partido en dos, días de
estadía/VM vuelven a 0, cuenta 1 ingreso + 1 egreso falsos en los indicadores, y
al egresar de verdad habría dos filas del mismo RUT en ARCHIVO_PACIENTES →
**reingreso falso** (`svc_indicadores.gs`, `episodiosPorRut`).

## Observación lateral (sin verificar, fuera de alcance)

`_limpiarCamaInterno` no vacía APACHE2, DISP_CONFIRMADO, CORRECCIONES_JSON,
ULT_PS, ULT_PIM*, ULT_*_FIRMA, AET_*, UPOT_* (están en el esquema de CAMAS_ESTADO
pero no en `vacio`). Probable herencia al siguiente ocupante; no comprobado en
la app. Queda propuesto como tarea aparte.
