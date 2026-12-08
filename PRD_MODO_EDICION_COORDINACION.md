# PRD · Modo edición de Coordinación sobre la sábana

> 8-dic-2026 · pedido de Diego · estado: **PROGRAMADO entero (etapas 1 a 4), sello `7.22-modo-edicion`, SIN publicar**.
> Diego aprobó las 4 respuestas de §8 tal como se propusieron («de acuerdo con las 4»).
> Decisiones ya tomadas por Diego (8-dic): lo anulado **desaparece** para quien solo mira; editan **solo las 3
> firmas** de Coordinación (MCC, DMV, MFB); la **hora** de un control **no** se edita, solo sus valores. Premisa
> vigente: **manda el celular** — el PC corrige y la corrección vuelve al celular.

## 1 · Resumen

Coordinación entra con su usuario y clave (lo que ya existe en 🔐 COORDINACIÓN) y, sobre las **mismas pantallas
del RCE** (no una copia aparte), enciende **✎ Modo edición**. En la sábana puede: anular un control o un evento con
una **✖** en su esquina superior derecha, anular un **GSA duplicado** con la ✖ de su tarjeta, cambiar un **número**
haciendo clic en la celda (como en Excel) y cambiar un campo **de opciones** con una lista desplegable. Nada se
borra: todo queda como **evento de corrección** con quién, cuándo, qué había antes y por qué, y vuelve al celular.

## 2 · La historia

**Antes (hoy).** Martes 08:40. Magdalena (MCC) revisa la cama 7 y encuentra: el control de las 03:10 dos veces
(doble toque), una FiO₂ de **400** en el de las 05:00, una «Extubación» que era de la cama 8, y el mismo GSA
importado dos veces. No puede hacer nada desde la app: le escribe a Diego, que abre la planilla y edita celdas a
mano — sin rastro de quién cambió qué, y el celular sigue mostrando lo malo.

**Después.** Magdalena abre 🔐 COORDINACIÓN, entra con su clave y vuelve a la sábana de la cama 7: arriba aparece
el interruptor **✎ Modo edición**. Lo enciende. ✖ en el control repetido → elige «Duplicado» → la columna queda
tachada para ella y **desaparece** para los colegas. Clic en «400» → escribe 40 → Enter: la celda queda con una
marca ✎ que todos ven («corregido por MCC · antes 400»). ✖ en la Extubación → «Paciente equivocado». ✖ en el GSA
repetido. En 2 minutos, sin Diego y sin planilla; los celulares reciben lo mismo en su siguiente sincronía.

## 3 · Objetivos y no-objetivos

| id | Objetivo |
|---|---|
| O1 | Anular un **control** del celular (✖ en su columna). Desaparece para quien mira; Coordinación lo ve tachado y puede **restaurarlo**. |
| O2 | Anular un **evento** del celular (✖ en su columna de evento). Reusa la anulación que ya existe (`COORD_CORREGIR_EVENTO` con `anular`). |
| O3 | Anular un **GSA** (duplicado o mal asignado) con la ✖ de su tarjeta en 🧪 Exámenes, esté emparejado o no. |
| O4 | Editar un **valor numérico** de un control haciendo clic en la celda; Enter guarda, Esc cancela. Mismos límites que el celular. |
| O5 | Editar un **campo de opciones** con lista desplegable que ofrece las mismas opciones del celular. |
| O6 | Todo cambio deja **marca**: el valor corregido lleva ✎ visible para todos (al pasar el mouse: quién, cuándo, valor anterior). |
| O7 | La corrección **vuelve al celular** (manda el celular: el PC corrige y avisa). |
| O8 | Solo **MCC, DMV y MFB**, con sesión vigente; el servidor lo exige en **cada** acción. |

| id | No-objetivo |
|---|---|
| NO1 | Editar la **hora** de un control (decisión de Diego). Si la hora está mal, se anula y se registra de nuevo en el celular. |
| NO2 | Borrar físicamente nada. Anular ≠ borrar. |
| NO3 | Editar el texto de la evolución (es plantilla; el registro legal es ALMA). |
| NO4 | Crear controles nuevos desde el PC. |
| NO5 | Otros perfiles (Supervisión, kines, médicos) — solo miran. |
| NO6 | Tocar el flujo de la PVE (pedido de Diego: «déjala como está»). |
| NO7 | Abrir/cerrar tramos clínicos (días de VM) editando un control: los tramos los mueven los **eventos** (intubación, extubación). Ver §8-1. |

## 4 · El flujo, dos veces

**Hoy:** dato malo → aviso por WhatsApp → Diego abre la planilla → edita la celda → nadie sabe qué cambió → el
celular sigue con el dato malo.

**Mañana:** dato malo → Coordinación enciende ✎ → ✖ o clic en la celda → el servidor valida sesión y firma, guarda
la corrección como evento y actualiza la copia → la sábana se repinta (para todos) → el servidor del celular la
recoge (canal `correccionesEventos`, ampliado) → los teléfonos la aplican en su próxima sincronía.

## 5 · Los datos

**Sin columnas nuevas.** Todo cabe en lo que existe:

- **KAPTUS_CONTROLES.ESTADO** suma el valor `anulado` (hoy: `vigente` | `revisar`).
- **KAPTUS_CONTROLES.DATOS_JSON** guarda el valor **corregido** en su campo y, dentro del mismo JSON, la llave
  reservada `_corr`: `{ "VENT_FIO2": { "a": 400, "f": "MCC", "ts": "2026-12-09 08:41" } }` (valor anterior, firma,
  hora). Así **todos los lectores** ven el valor bueno sin cambiar, y la marca viaja con el dato.
- **KAPTUS_EVENTOS** registra cada acción como marca (con `ESTADO: 'anulado'` para que no se pinte, igual que hoy
  `ANULACION` y `CORRECCION`): `CODIGO` = `ANULA_CONTROL` | `RESTAURA_CONTROL` | `CORRIGE_VALOR`, `DATOS_JSON` =
  `{ control, campo?, antes?, despues?, motivo? }`. Es la bitácora y lo que recoge el celular.
- **GSA_IMPORTADAS.ESTADO** suma `anulado` (hoy: `ok`, `sin_emparejar`, `descartado`); `DETALLE` dice quién y por qué.

**Qué se edita (propuesta, ver §8-1):**

| Tipo | Campos |
|---|---|
| Número | FC, PAS, PAD, PAM, SpO₂, Glasgow, SAS, Vol. tidal, Frecuencia, PEEP/EPAP, PS/IPAP, P. máxima, P. media, P. plateau, Compliance, Auto PEEP, Vol. minuto, FiO₂ |
| Lista | Modo, Sec. bronquiales |
| **No** se edita | Hora · Vía aérea · Soporte (los mueven los eventos) · **derivados** (ml/kg, ΔP, Tobin, I:E: se recalculan solos) · DVA (texto con dosis; se anula el control si está mal) |

**Interruptores y candados**
- Interruptor de pantalla: **✎ Modo edición** — solo aparece con sesión de Coordinación abierta; se apaga solo al
  cerrar la sesión o por inactividad (el reloj de 30 min que ya existe).
- Candado en el servidor: cada acción `COORD_*` llama a `coordExigirSesion(token)` y comprueba que la firma esté en
  `COORD_FIRMAS` (MCC, DMV, MFB).
- Límites: los mismos del celular (FiO₂ 21–100, SpO₂ 50–100, FC 20–250, PEEP 0–30…); fuera de rango se rechaza.
- **Un reenvío del celular no revive lo anulado:** el RCE ya ignora un id repetido; la guardia lo fija.

**Inventario de consumidores** (todo lo que lee controles o GSA y debe respetar `anulado` y `_corr`):

| Consumidor | Qué cambia |
|---|---|
| Sábana del PC (`sabanaColumnas`, `_sabTablaHTML`) | Saca `anulado` (salvo en modo edición: tachado + «↺ restaurar»); pinta ✎ en celdas con `_corr`. |
| Imprimible de la sábana | Saca `anulado`; el ✎ sale como «*». |
| Texto/plantilla prellenada desde controles | Saca `anulado`; usa el valor corregido. |
| Alertas fuera de rango (⚠) | Se recalculan con el valor corregido. |
| Lectura del celular / historial (`_kaptusControlesDeFilas`, `historiasEntrega`) | Saca `anulado`. |
| 🧪 Exámenes PC y `examenesKaptus` (celular) | Sacan GSA `anulado`. |
| REM / estadística (futura, desde el celular — PRD fuente única) | Debe nacer ignorando `anulado`. |
| App del celular | Nuevos eventos `ANULACION_CONTROL` / `CORRECCION_VALOR` (origen RCE) que su sábana y su texto aplican. |

## 6 · Pseudo-código (el acuerdo, no el código final)

```
COORD_ANULAR_CONTROL { token, idControl, motivo, restaurar? }
  g = coordExigirSesion(token); si no g.ok → rechazo
  si g.firma ∉ {MCC, DMV, MFB} → rechazo
  fila = KAPTUS_CONTROLES[idControl]; si no existe → NO_ENCONTRADO
  si !restaurar y motivo vacío → «elige un motivo»
  fila.ESTADO = restaurar ? 'vigente' : 'anulado'
  KAPTUS_EVENTOS += marca { CODIGO: restaurar ? RESTAURA_CONTROL : ANULA_CONTROL, control, motivo, firma, ESTADO:'anulado' }
  auditar

COORD_CORREGIR_VALOR { token, idControl, campo, valor }
  (mismo candado)
  si campo ∉ CAMPOS_EDITABLES → rechazo          // nunca la hora, la vía aérea, el soporte ni un derivado
  si número: valor fuera de LIMITES[campo] → rechazo
  si lista: valor ∉ OPCIONES[campo] → rechazo
  d = JSON(fila.DATOS_JSON)
  antes = d[campo]; si antes == valor → nada
  d._corr[campo] = { a: d._corr[campo]?.a ?? antes, f: firma, ts: ahora }   // «antes» = el ORIGINAL del celular
  d[campo] = valor; recalcular derivados (ΔP, ml/kg, Tobin…)
  fila.DATOS_JSON = d
  KAPTUS_EVENTOS += marca { CODIGO: CORRIGE_VALOR, control, campo, antes, despues: valor, firma }

COORD_ANULAR_GSA { token, idGsa, motivo }   → GSA.ESTADO = 'anulado', DETALLE = 'anulado por F: motivo'

correccionesEventos (lo que ya recoge el servidor del celular)  += ANULA_CONTROL, RESTAURA_CONTROL, CORRIGE_VALOR
```

## 7 · Etapas

1. **Anular** (O1, O2, O3, O6, O8): la ✖ en controles, eventos y GSA; desaparece para quien mira; tachado +
   restaurar para Coordinación. Guardias: el candado (otra firma / sin sesión → rechazo), el reenvío no revive.
2. **Editar números** (O4): clic en la celda, límites, marca ✎, derivados recalculados.
3. **Listas** (O5): Modo y Sec. bronquiales.
4. **Vuelta al celular** (O7): los tres eventos nuevos en la app (RCE-ALMA): su sábana y su texto los aplican.

Cada etapa se entrega por separado (servicios.gs + index en cohete). **Sin `crearORepararEstructura()`**: no hay
columnas nuevas.

## 7 bis · Cómo quedó programado (8-dic-2026)

- **Servidor** (`svc_kaptus.gs`, sección «MODO EDICIÓN»): `COORD_ANULAR_CONTROL` (con `restaurar`), `COORD_RESTAURAR_EVENTO`,
  `COORD_ANULAR_GSA` (con `restaurar`), `COORD_CORREGIR_VALOR`, `COORD_ANULADOS`. Anular un evento sigue siendo
  `COORD_CORREGIR_EVENTO` con `anular:true`. Cada acción exige la sesión de Coordinación en el servidor.
- **Lo anulado no viaja a quien mira**: `_kaptusControlesDeFilas` lo deja fuera salvo que se pida (`COORD_ANULADOS`).
  El toque doble del celular (copias idénticas) se anula junto; y cuenta **una** atención en el turno (antes, dos).
- **Valores**: lista cerrada `COORD_VALORES_EDITABLES` con los rangos del celular; `_corr` guarda lo que mandó el
  celular; ΔP, PAM, ml/kg, vol. minuto y Tobin se recalculan; volver al valor original quita la marca.
- **Reenvíos**: el relleno del enlace ya no reescribía nada; la subida vieja (`subirControles`) ahora tampoco revive
  lo anulado ni pisa `_corr`.
- **GSA**: `ESTADO` anulado + `DETALLE` con «anulado por FIRMA fecha: motivo» (se agrega, no se reemplaza).
- **Celular**: `correccionesEventos` manda `objeto`, `restaura`, `valores`; `svc_movil.gs` los convierte en el evento
  nuevo `AJUSTE_RCE` (uno solo, con `accion` ANULA · RESTAURA · VALORES, en vez de tres tipos); la app lo aplica en
  `src/core/ajustes-rce.ts` (controles anulados fuera, valores corregidos, evento restaurado vuelve).
- **PC**: botón «✎ Modo edición» en Sábana y Exámenes (solo con la clave); ✖ y «↺ Restaurar» en el encabezado; motivo
  de un toque; clic en la celda = casilla en su lugar; «Por turno» no edita. ✎ con quién/cuándo/qué decía para todos.
- Guardias: `modo_edicion.js` (servidor) y `modo_edicion_ui.js` (pantalla); app: `ajustes-rce.test.ts`.

## 8 · Preguntas para Diego (respondidas: «de acuerdo con las 4»)

1. **Vía aérea y Soporte** dentro de un control: propongo **no** editarlos (los cambian los eventos de intubación /
   extubación / desvinculación, que mueven los días de VM). Si un control dice «TOT» y era «Natural», se anula ese
   control. ¿De acuerdo?
2. **Restaurar** lo anulado (por si se anuló por error): propongo que sí, solo Coordinación. ¿De acuerdo?
3. **Motivo al anular**: una lista de un toque — Duplicado · Paciente equivocado · Error de digitación · Otro
   (con texto). ¿Obligatorio?
4. La marca **✎ del valor corregido la ven todos** (no solo Coordinación). ¿Así?
