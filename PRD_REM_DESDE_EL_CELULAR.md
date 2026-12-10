# PRD · El REM y la estadística se cuentan desde el celular

10-dic-2026 · Autor: Claude con Diego · Estado: **borrador para Diego** · Amplía las etapas 3 y 4 de
`PRD_KAPTUS_FUENTE_UNICA.md` (decisión del 8-dic: «el REM se cuenta con lo registrado en el celular»).

## 1 · La historia

**ANTES (hoy).** Es el 31 de diciembre. Diego genera el REM y la cifra de KTR sale corta: dos colegas anotaron todos
sus controles en el celular, pero esa noche no abrieron el formulario del PC, y el REM solo cuenta la evolución
guardada. La intubación de la cama 5 tampoco aparece: en el celular no existe ese evento. Diego cuadra a mano contra
el papel.

**DESPUÉS.** Cada control, terapia, IMT, educación, escala y evento de vía aérea registrado en el celular **ya
cuenta**, con su hora y su episodio. En diciembre, la pestaña del REM muestra dos columnas, «hoy (evolución)» y
«desde el celular», y debajo cada diferencia por cama y turno. Cuando un mes cuadra, Diego cambia un interruptor y
el REM sale solo del celular. La intubación quedó registrada porque, al pasar el control de mascarilla a ACVC, el
celular preguntó «¿hubo intubación?».

## 2 · Objetivos y no-objetivos

| Id | Objetivo |
|----|----------|
| O1 | Cada casilla del REM 28 se calcula desde los registros del celular (`KAPTUS_CONTROLES`, `KAPTUS_EVENTOS`) y del episodio (ingreso y egreso). |
| O2 | Diciembre 2026 corre **en paralelo**: dos columnas y la lista de diferencias. El cambio de fuente es un interruptor en CONFIG, sin pegar código. |
| O3 | La pestaña de estadística (extubaciones, PVE, reintubaciones, fracaso) también lee los eventos del celular, en paralelo. |
| O4 | Evento **Intubación** en el celular: se pregunta al detectar el paso de vía natural a TET; no se registra solo. Llega al RCE y al texto. |
| O5 | Anular, en cualquier lugar, pide un **motivo de una lista**. Lo anulado no cuenta. |
| O6 | El REM lo generan solo los coordinadores: DMV, MFB y MCC (con su clave de Coordinación). |

| Id | No-objetivo |
|----|-------------|
| N1 | No cambian las definiciones del REM (las de jul-2026); solo de dónde se leen. |
| N2 | Los meses anteriores a la fuente nueva siguen saliendo de EVOLUCIONES, tal cual. |
| N3 | No se suma lo del PC y lo del celular: desde el cambio **cuenta solo el celular** (todos lo usan). |
| N4 | No se toca el formulario del PC ni el texto de la evolución (es plantilla, 9 bis). |

## 3 · Reglas de conteo (Diego, 10-dic-2026)

| Casilla del REM | Desde el celular |
|---|---|
| Ingresos / evaluación inicial | Episodios con **fecha de ingreso** en el mes (CAMAS_ESTADO + ARCHIVO_PACIENTES). 1 por paciente. |
| Egresos alta / fallecido | ARCHIVO_PACIENTES, igual que hoy. |
| Evaluación intermedia | Días con al menos una escala del celular (`EVALUACION_PUNTUAL`: MRC, FSS, CPAx, dinamometría…) o de `EVALUACIONES`, sin contar el día del ingreso. 1 por paciente y día. |
| Sesiones KTR · terapia respiratoria | **Cada control vigente = 1 KTR.** 3 controles distintos en un turno = 3 KTR. |
| Sesiones KTM · ejercicios terapéuticos | Cada `TERAPIA_FISICA` realizada = 1 sesión. |
| Fisioterapia (EMS) | `TERAPIA_FISICA` realizada con EMS. |
| IMT · código 102501 | Turnos con evento `IMT`. Terapia respiratoria = KTR + IMT. |
| Educación | Eventos `EDUCACION`. |
| PTO 1010922 | Primera `TERAPIA_FISICA` de nivel 4–5 del episodio, si cae en el mes. |
| 601171 asistencia de vía aérea | `INTUBACION` (nuevo) + `REINTUBACION` + inicios de VNI + `CAMBIO_CANULA`. |

**Inicio de VNI (se deduce, no se anota):** un control con **vía natural** y modo `VNI_ST` o `VNI_CPAP`, cuando el
control anterior del episodio no estaba en VNI (por ejemplo, de aire ambiente, naricera, mascarilla o CNAF a ST).
**Con TQT no es VNI:** ST, AVAPS o CPAP sobre la traqueostomía es ventilación por vía aérea artificial en otro modo,
no un inicio de VNI. Manda la vía del control, no el nombre del modo (misma regla del 14-ago: «VM es solo VMI; la VNI
cuenta aparte»).

**Intubación (se anota, el celular solo pregunta):** si el control anterior del episodio tenía vía natural (con
cualquier modo) y el nuevo tiene TET, el celular pregunta «¿Hubo intubación?» y ofrece el evento con la hora del
control. Si la persona dice que no, no se registra nada. La reintubación sigue siendo su propio evento.

**Qué no cuenta:** controles y eventos anulados; los de otro episodio; los rechazados por «paciente ya no está» o
«antes del ingreso».

**Anular con motivo de lista** (celular, ✖ del PC y «anular evento» del formulario): Error de digitación ·
Paciente equivocado · Duplicado · No ocurrió (anotado por adelantado) · Otro (con texto obligatorio).

## 4 · Los datos

- **Interruptores (CONFIG):** `FUENTE_REM` = `EVOLUCION` (hoy) · `PARALELO` · `CELULAR`; `KAPTUS_EVENTOS_OFICIALES`
  (ya existe, FALSE) para la estadística. Diciembre arranca en `PARALELO`.
- **Esquema:** sin columnas nuevas en el RCE (los eventos ya llegan a `KAPTUS_EVENTOS` con su `CODIGO`). El evento
  `INTUBACION` es un código más.
- **Candados:** el REM exige la clave de Coordinación en el servidor; solo se cuentan filas con `PATIENT_ID` del
  episodio y estado vigente; el id único del celular evita contar dos veces un reenvío.

**Inventario de consumidores** (dónde vive cada regla y hay que tocar):

| Dónde | Qué |
|---|---|
| `v2/svc_rem.gs` | Segunda columna y lista de diferencias; `FUENTE_REM`; exige Coordinación |
| `v2/svc_stats.gs`, `v2/svc_indicadores.gs` | Extubaciones, PVE, reintubación y fracaso desde los eventos, en paralelo |
| `v2/svc_kaptus.gs` | Traducir `INTUBACION`; motivo de lista al anular desde el PC |
| `v2/svc_evoluciones.gs` (`anularEvento`) | Pedir el motivo de la lista |
| `v2/index.html` | REM con dos columnas; selector de motivo en «anular evento»; texto con la intubación |
| Celular `src/core/tipos.ts`, `eventos.ts`, `para-rce.ts`, `texto-evolucion.ts` | Evento `INTUBACION`; pregunta al pasar de vía natural a TET; motivo de lista al anular |
| Celular `src/core/estadistica.ts` | Si su pestaña cuenta lo mismo, usa las mismas reglas |
| Django (Manuel) | Porta la versión «desde el celular»; ya no hace falta portar el conteo desde la evolución |

## 5 · Pseudo-código

```
REM(mes):
  exigir sesión de Coordinación (DMV, MFB o MCC)
  oficial  = contarDesdeEvolucion(mes)          # lo de hoy, sin cambios
  celular  = contarDesdeCelular(mes)            # reglas de la sección 3
  si FUENTE_REM = PARALELO → mostrar las dos columnas y diferencias(oficial, celular) por cama y turno
  si FUENTE_REM = CELULAR  → mostrar celular (y, si el mes es anterior al cambio, oficial)

contarDesdeCelular(mes):
  controles = KAPTUS_CONTROLES vigentes del mes con episodio
  eventos   = KAPTUS_EVENTOS vigentes del mes con episodio, sin los anulados
  KTR       = cantidad de controles
  KTM       = eventos TERAPIA_FISICA realizada
  inicioVNI = controles con vía natural y modo VNI cuyo control anterior del episodio no era VNI
  601171    = INTUBACION + REINTUBACION + inicioVNI + CAMBIO_CANULA
  …resto según la tabla

AL GUARDAR UN CONTROL EN EL CELULAR:
  si anterior.via = NATURAL y nuevo.via = TET → preguntar «¿Hubo intubación?» (sí → evento INTUBACION a esa hora)
```

## 6 · Etapas

| Etapa | Qué | Cómo se sabe |
|---|---|---|
| 1 | Celular: evento Intubación con su pregunta; motivo de lista al anular | Pruebas del celular; llega al RCE y al texto |
| 2 | RCE: REM en paralelo (diciembre) y exige Coordinación; motivo de lista en el PC | Guardia nueva con un mes inventado: cada casilla cuadra con lo registrado |
| 3 | Estadística en paralelo | Ídem |
| 4 | Diego revisa diciembre contra el papel y cambia `FUENTE_REM` a `CELULAR` | Diferencias explicadas |

## 7 · Preguntas que quedan

1. ¿La **evaluación intermedia** cuenta todas las escalas del celular o solo las formales (MRC, FSS, CPAx,
   dinamometría)? Propuesta: solo las formales, como hoy.
2. **Desvinculación y reconexión** (que el celular ya deduce) ¿cuentan en algún lado del REM? Propuesta: no, igual que hoy.
