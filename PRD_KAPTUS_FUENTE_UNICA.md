# PRD · Kaptus como fuente única y el RCE como visor

**Estado:** borrador para revisar con Diego (4-dic-2026) · **Dueño:** Diego Melo · **Programa:** Claude, con Manuel
**Tamaño:** funcionalidad grande (cambia de dónde sale el dato oficial). Se hace por etapas, cada una con vuelta atrás.

**Alcance:** el celular (Kaptus) escribe directo en la base del RCE, en tablas propias de registros; la estadística,
el REM, la sábana y la evolución leen de ahí. El servidor propio de Kaptus se apaga al final.
**Fuera de alcance:** login real del PC (PRD_PWA_Y_LOGIN_REAL), cambiar las reglas clínicas, cambiar el REM,
rediseñar las pantallas del celular, mover la base fuera de la planilla.

---

## 1 · Resumen

**Hoy:** la misma app vive en dos servidores y dos planillas. El celular guarda en la suya y reenvía una copia al RCE;
la estadística cuenta desde la evolución que se guarda en el PC.
**Después:** un solo servidor y una sola base. Lo que se anota en el celular es el registro oficial; el PC lo muestra,
lo corrige si hace falta y arma el texto.

## 2 · La historia

**ANTES.** Es la noche del martes. Camila, kinesióloga de turno, extuba a la paciente de la cama 11 a las 18:30 y lo
anota en el celular. A las 22:00 abre el RCE para la evolución: el modal le pregunta «¿es el mismo paciente?» porque
la hora de ingreso no calza; el texto trae la historia de quien estuvo antes en esa cama y la fase del turno anterior;
al guardar, el RCE tarda y dice «no se pudo guardar». La paciente de la cama 4 se fue de alta en la tarde: alguien le
dio el alta en el celular, pero en el RCE la cama sigue ocupada. Al día siguiente la estadística no muestra la
extubación de la cama 11, porque la evolución nunca quedó guardada. Los colegas dicen, con razón, que el sistema no es
confiable.

**DESPUÉS.** Camila anota la extubación a las 18:30 en el celular y queda registrada en ese momento, con su firma y su
hora, en la base única: ya cuenta para la estadística. A las 22:00 abre el RCE y ve el turno de la cama 11 armado con
lo que se registró en el turno: sin preguntas de vínculo (el celular y el PC hablan del mismo episodio), sin historia
ajena, sin nada heredado que nadie evaluó. Corrige la hora de un control y agrega una nota; guarda en un segundo,
porque guarda solo lo que cambió. El alta de la cama 4, dada en el celular, liberó la cama en todas partes.

## 3 · Objetivos y no-objetivos

| Id | Objetivo |
|----|----------|
| O1 | Un solo registro oficial: lo que se anota en el celular es lo que cuenta en la estadística y el REM. |
| O2 | El celular y el PC trabajan sobre el mismo **episodio** (PATIENT_ID): se acaba el «¿es el mismo paciente?». |
| O3 | Guardar nunca depende de una fila de 400 columnas: cada registro es pequeño y se guarda solo. |
| O4 | Nada heredado se guarda como si fuera del turno: lo del turno es lo registrado en el turno. |
| O5 | Alta, ingreso y traslado se hacen una vez y valen en todas partes. |
| O6 | Toda corrección queda con quién, cuándo y qué había antes. |
| O7 | Sin celular (un colega sin teléfono o Kaptus caído) se puede registrar desde el PC, en el mismo formato. |

| Id | No-objetivo |
|----|-------------|
| N1 | No se cambian las reglas clínicas ni las definiciones del REM (solo de dónde se leen). |
| N2 | No se borra ni reescribe la historia ya guardada en EVOLUCIONES: queda como archivo y sigue sirviendo para años anteriores. |
| N3 | No se hace en una sola entrega: cada etapa corre en paralelo con la anterior hasta que cuadre. |
| N4 | No se mueve la base fuera de Google Sheets ni se agrega otro servidor. |
| N5 | El RUT no viaja nunca al celular salvo para mostrarlo en memoria, como hoy; no sale en REM ni exportaciones. |

## 4 · El flujo, dos veces

**Hoy**
```
Celular ──► servidor Kaptus ──► planilla Kaptus
                    │ (reenvío, puede quedar «en espera»)
                    ▼
              servidor RCE ──► KAPTUS_CONTROLES / KAPTUS_EVENTOS ──► sábana
PC (modal 396 columnas) ──► EVOLUCIONES ──► estadística · REM · entrega · egreso
```
Vínculo entre los dos: por número de cama y hora de ingreso (de ahí las preguntas y los cruces de paciente).

**Mañana**
```
Celular ──┐
          ├──► servidor RCE (un solo canal, con sesión propia) ──► REGISTROS (controles · eventos · evaluaciones)
PC ───────┘        (corrige / agrega / respaldo sin celular)                │
                                                                          ▼
                     estadística · REM · sábana · entrega · texto de la evolución · egreso
```
Vínculo: el episodio (PATIENT_ID) desde el ingreso. El RUT solo sirve para encontrar el episodio, nunca se guarda en el celular.

## 5 · Los datos

**Qué se registra (tablas, en la planilla del RCE):** las que ya existen, `KAPTUS_CONTROLES` y `KAPTUS_EVENTOS`, pasan
a ser las oficiales (renombradas o no, se decide al programar). Cada fila: id único, PATIENT_ID, cama, hora real,
turno, firma, datos, estado (vigente / anulado / corregido) y su rastro de correcciones.

**Qué dispara cada cosa**
- Un control o un evento del celular se escribe al llegar (o al recuperar señal, con su hora real).
- Un evento de vía aérea cambia el estado de la cama (ya ocurre hoy).
- El alta, el ingreso y el traslado escriben en la cama y en los registros a la vez.
- El PC escribe solo correcciones y agregados, en los mismos registros.

**Interruptores (CONFIG)**
- `FUENTE_ESTADISTICA`: `RCE` (hoy) · `PARALELO` (las dos cifras lado a lado) · `KAPTUS`. Se cambia sin pegar código.
- `KAPTUS_DIRECTO`: el celular escribe en el RCE además de su servidor (etapa 1) o solo en el RCE (etapa 4).

**Candados (lo que evita hacerlo dos veces o mal)**
- Id único por registro: reenviar no duplica (ya funciona así).
- Un registro de otro episodio no se aplica nunca a quien está en la cama (ya funciona así para el alta).
- Todas las escrituras pasan por el mismo bloqueo del servidor.
- El canal del celular exige su sesión siempre, aunque el PC siga en acceso abierto.

**Inventario de consumidores: lo que hoy cuenta desde EVOLUCIONES y habrá que mover o cuadrar**

| Archivo | Qué hace | Lecturas de EVOLUCIONES |
|---------|----------|---|
| svc_rem.gs | REM mensual (atenciones, VM, VNI, egresos) | 1 |
| svc_indicadores.gs | Indicadores centinela (fracaso de extubación, autoextubación, PVE) | 1 |
| svc_stats.gs | Pestaña Estadísticas | 2 |
| svc_camas.gs | Egreso: días de VM y de vía aérea, desenlace de extubación, archivo | 7 |
| svc_entrega.gs | Hoja de entrega de turno | 2 |
| svc_evoluciones.gs | Guardado, previa, relojes, contadores, historial | 20 |
| svc_notificaciones.gs | Campana de alertas | 1 |
| svc_auditoria.gs | Auditoría de integridad | 1 |
| svc_pulse.gs / svc_kaptus.gs | Canal del teléfono y enlace | 1 + 1 |
| mantenimiento.gs | Rutinas de reparación | 15 |

**Lo que el celular aún no captura y hoy viene solo del RCE** (se completa antes de cambiar la fuente):
conteo de KTR por turno para el REM · detalle completo de la PVE · datos del egreso (Barthel, APACHE II, MRC/FSS de
egreso) · fase clínica y plan (hoy viajan con las metas) · texto oficial de la evolución (Kaptus ya tiene motor de
texto) · cultivos con resultado · anotaciones del turno. La lista exacta se cierra en la etapa 0.

## 6 · Pseudo-código (el acuerdo)

```
CUANDO llega un registro del celular
  ¿trae sesión válida?            NO → se rechaza, no se escribe nada
  ¿el episodio sigue activo?      NO → se rechaza («el paciente ya no está»)
  ¿ese id ya está guardado?       SÍ → se confirma y no se reescribe
  ENTONCES se escribe con su hora real, su firma y su episodio
           y si es de vía aérea, alta, ingreso o traslado, la cama cambia en el mismo paso

CUANDO el PC corrige
  ENTONCES se escribe la corrección sobre ESE registro con quién, cuándo y el valor anterior
           (nunca se borra: se anula o se corrige)

CUANDO se pide la estadística de un mes
  SI FUENTE_ESTADISTICA = PARALELO → se calculan las dos y se listan las diferencias por cama y turno
  SI = KAPTUS → se cuenta desde los registros; los meses anteriores al cambio siguen saliendo de EVOLUCIONES

CUANDO el PC abre la evolución de un turno
  ENTONCES muestra SOLO lo registrado en ese turno (sin heredar del turno anterior),
           con «Corregir» y «Agregar», y arma el texto desde esos registros
```

**Promesas**
- Un dato que no se registró en el turno no aparece como si se hubiera medido en el turno.
- Un registro nunca se aplica a otro paciente.
- Ninguna cifra cambia de fuente sin haber corrido un mes en paralelo y cuadrado.
- Si algo sale mal, se vuelve a `FUENTE_ESTADISTICA = RCE` sin perder nada.

## 7 · Etapas

| Etapa | Qué | Cómo se sabe que funcionó | Vuelta atrás |
|---|---|---|---|
| 0 | Lista cerrada de lo que le falta al celular y de cada consumidor | Diego revisa la lista | — |
| 1 | El celular escribe directo en el RCE **y** en su servidor (doble escritura) | 2 semanas sin diferencias entre las dos copias | Se apaga `KAPTUS_DIRECTO` |
| 2 | Usuarios y sesión del celular dentro del RCE, con seguridad propia | Todos los colegas entran; el médico sigue de solo lectura | Vuelven al servidor de Kaptus |
| 3 | Eventos (extubación, reintubación, PVE, TQT, prono) desde los registros, **en paralelo** | Un mes con las dos cifras iguales o con cada diferencia explicada | `FUENTE_ESTADISTICA = RCE` |
| 4 | Atenciones y KTR desde los controles, en paralelo | Ídem, contra el REM de papel | Ídem |
| 5 | El modal del PC pasa a «revisar y corregir», sin herencia | Los colegas evolucionan sin rescatar nada a mano | Se reactiva el modal actual |
| 6 | Se apaga el servidor de Kaptus; su planilla queda de solo lectura | Una semana sin tráfico | Se reenciende |

## 8 · Cómo responde a los reclamos de los colegas

| Reclamo | Causa hoy | Qué lo resuelve |
|---|---|---|
| «No guarda» | El modal guarda una fila de casi 400 columnas en un solo viaje | Registros pequeños, uno a uno (O3) |
| «No reconoce la cama» | Dos servidores se emparejan por cama y hora | Un solo episodio desde el ingreso (O2) |
| «Egresé en el celular y quedó en el RCE» | El alta vivía en dos lados (parchado el 2-dic) | Una sola alta (O5) |
| «El texto traía la historia de otro paciente» | La historia y las metas estaban por cama y no se limpiaban (parchado el 2-dic) | Todo cuelga del episodio |
| «Cosas heredadas» | El modal copia el turno anterior al abrir | El turno muestra solo lo registrado en el turno (O4) |

Ojo: el último reclamo **no** lo resuelve tener un solo servidor; lo resuelve la etapa 5 (el PC como visor sin herencia).

## 9 · Decisiones de Diego (4-dic-2026)

1. **Atención del REM:** se cuenta igual que en el RCE, porque los dos guardan lo mismo. La regla del REM no cambia;
   solo cambia de dónde se lee.
2. **Texto oficial:** se guarda el texto, pero **el guardado ya no vuelve a escribir los datos**, porque los datos ya
   quedaron registrados desde el celular. O sea, «guardar la evolución» = guardar el texto (y lo que se corrigió),
   nunca una copia de todo el turno.
   *(Interpretado de su mensaje: «el texto oficial lo guarda… pero no guarda los datos ya que ya está guardado desde el
   celular». Confirmar si el texto se guarda desde el celular o desde el PC.)*
3. **Lo registrado en Kaptus:** se traen **solo los pacientes vigentes**, con su historial de controles y eventos, para
   que no pierdan su sábana. Los pacientes nuevos y los controles nuevos van directo a la base única. Después el
   servidor y la planilla de Kaptus **se dejan de usar**.

**Consecuencias para las etapas:**
- La etapa 1 (doble escritura) se acorta: basta con probar unos días que el canal directo funciona y luego migrar a
  los vigentes de una vez.
- La etapa 6 ya no es «planilla de Kaptus de solo lectura»: se deja de usar. Antes de apagarla se guarda una copia de
  respaldo en Drive (por si hay que consultar a un egresado anterior).
- Los egresados que solo están en la planilla de Kaptus no se migran: su registro oficial es el del RCE de ese momento.

## 9 bis · Decisiones de Diego (7-dic-2026): el texto ya no se guarda

Reemplaza el punto 2 de arriba.

1. **El texto de la evolución no se almacena.** Lo que importa guardar es el **dato** (para la estadística), y ese ya
   queda registrado desde el celular. Kaptus RCE arma el texto en pantalla **como plantilla**: el kine lo copia, lo
   corrige si quiere y lo pega en ALMA. **El texto corregido a mano queda solo en ALMA** (el registro legal), y eso
   está bien (respuesta 1: «sí»).
2. **Falta para que la plantilla sirva:** que el texto incorpore **los eventos del turno** (los del celular).
3. **Lo ya guardado se queda como está:** el texto de los días anteriores no se toca. Más adelante se puede **sacar y
   respaldar** (copia en Drive) para no guardar lo que ya no se usa. Las columnas de texto no se borran del esquema
   (regla: columnas solo al final, nunca se quitan); quedan vacías desde el cambio.
4. **Regenerar un día pasado:** posible desde los datos de ese día, pero con la plantilla **vigente** (cambia: el
   28-nov se acortó con `TEXTO_CONCISO`). Debe salir marcado «reconstruido con la plantilla actual», nunca como el
   original.
5. **Qué se gana:** hojas más livianas y todo lo que lee EVOLUCIONES más rápido (guardado, estadística, REM). **El
   arranque NO se acelera por esto**: la lectura de «evoluciones del día» sirve para saber qué camas están evolucionadas
   y lo heredado; solo desaparece cuando la estadística lea desde la base única.

### Mediciones (7-dic-2026)

Banco local (`build/medir_guardado.js`, hojas en memoria con el volumen de ago-2026): `GET_BOOT` hace **11 viajes** a
la planilla, y en Apps Script cada viaje tiene un costo fijo. Se repiten: **CAMAS_ESTADO dos veces** (camas y
campana), **KINESIOLOGOS dos**, **CATALOGOS dos**, y la campana suma una lectura de dos columnas de EVOLUCIONES. El
buzón agrega una lectura de la hoja NOTIFICACIONES **entera**, que crece sin límite. Quitando las repeticiones el
arranque bajaría a ~7 viajes **sin sacar nada** de la pantalla. Los milisegundos reales los dan, en la planilla,
`medirArranqueDetalle()` (cada parte por separado, mediana de 3) y `medirPesoHojas()` (cuánto de EVOLUCIONES es
texto). Ambas son de solo lectura.

## 9 ter · Decisiones de Diego (8-dic-2026): el celular registra, el PC redacta

1. **El registro legal es ALMA.** La evolución del RCE es solo el **motor de texto** (plantilla): arma el relato con lo
   que ya registró el celular. Usarla es opcional; quien no la use igual dejó el RCE alimentado.
2. **El REM se cuenta con lo registrado en el celular** (no con la evolución guardada). Hay que planificarlo bien:
   qué registro del celular cuenta como atención, de quién, en qué turno. Es lo primero de la etapa de captura.
3. **Si nadie escribe texto**: se puede mostrar uno genérico, pero **no se guarda**.
4. **Rehabilitación y evaluaciones (KTM, MRC, FSS, Barthel, etc.): todo desde el celular.** El PC puede modificarlas,
   pero el dato nace en el celular; la modificación del PC queda como **evento** (corrección con autor y hora) y vuelve
   al celular.
5. Orden: primero lo ya entregado (7.20, hora del celular), después planificar bien la captura (este PRD).

## 10 · Preguntas que quedan

1. ¿Desde qué mes se quiere que la estadística salga de la base única? (Los meses anteriores siguen saliendo de EVOLUCIONES.)
2. Manuel también publica: ¿quién revisa las diferencias del mes en paralelo?
3. ~~¿Dónde se guarda el texto oficial?~~ Resuelto el 7-dic: no se guarda (ver 9 bis).
