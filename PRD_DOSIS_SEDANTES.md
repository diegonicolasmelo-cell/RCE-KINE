# PRD — Dosis de sedantes en la evolución (P27)

**Estado:** Borrador, espera el OK de Diego · **Dueño:** Diego Melo Villagrán (decide) · propuesto por Manuel Fuentes · **Creado:** 04-11-2026
**Alcance:** el bloque de sedación del formulario (`#kf`), los dos motores de texto que lo narran, la ficha de la entrega y una columna nueva al final de `EVOLUCIONES`.
**NO toca:** la escala SAS ni sus cortes, el escalón, la casilla «sedación vigil», la fecha de suspensión de sedación profunda, la DVA, el teléfono (esa es la tanda de control de cabecera, `PRD_CONTROL_DE_CABECERA.md`), el REM ni los indicadores.

> 🔴 **Revierte una decisión de Diego.** `PRD_SAS_REAL.md` (14-08-2026, v5.57) dejó escrito «No se registran dosis de fármacos. Se registra cuáles están puestos, no cuánto» (NO1: «eso vive en la ficha médica»). Manuel propone cambiarlo (P27, 04-11-2026). Sin el OK de Diego, este PRD no se programa.

## 1 · Resumen
**Hoy:** el formulario marca **qué** sedantes tiene el paciente (Fentanyl, Propofol, Midazolam, Ketamina, Precedex), pero no **cuánto**; la dosis se busca en la ficha médica o en la bomba.
**Después:** cada sedante se anota con su dosis numérica y su unidad, como la DVA de la maqueta del teléfono v17: un sedante principal y los asociados que hagan falta.

## 2 · La historia
**ANTES.** Son las 21:00 y Manuel recibe la cama 9: SAS 2, meta 3, «sedado con fentanyl, midazolam». Para saber si puede intentar despertarlo tiene que ir a la bomba o a la ficha médica: ¿el midazolam se bajó en la tarde o sigue igual que ayer? La evolución del turno día no lo dice, y la de ayer tampoco. Si el paciente despierta mal, nadie puede reconstruir desde el RCE con qué dosis estaba cuando se evaluó el GCS o se hizo la PVE.
**DESPUÉS.** La evolución dice «Sedado en escalón 3 con SAS 2 (meta 3) con fentanilo 1 mcg/kg/h y midazolam 0,05 mg/kg/h». Manuel ve en la entrega que el turno día bajó el midazolam a la mitad, y la próxima evaluación queda amarrada a la dosis con que se hizo.

## 3 · Objetivos / No-objetivos
- **O1 ·** Cada sedante en uso se registra con dosis numérica y unidad.
- **O2 ·** La evolución (los dos motores, a la par) y la ficha de la entrega muestran sedante + dosis.
- **O3 ·** Lo guardado antes de esta versión se sigue leyendo igual: sedantes sin dosis.
- **NO1 ·** No se calculan dosis por peso, bolos, velocidades de bomba ni conversiones. Se anota el número que el kinesiólogo lee.
- **NO2 ·** La dosis no decide nada: no toca la fecha de suspensión, ni el escalón, ni las reglas del SAS. Esas siguen como las dejó `PRD_SAS_REAL.md`.
- **NO3 ·** La dosis no es obligatoria. Un sedante sin dosis se guarda igual que hoy.
- **NO4 ·** No entra al REM, a indicadores ni a exportaciones.

## 4 · Cómo funciona hoy → cómo va a funcionar
| HOY | DESPUÉS |
|---|---|
| Escalón ≠ «Sin sedación» → aparecen SAS, meta y la casilla vigil con 5 botones «Sedantes en uso». | Igual hasta ahí. Los 5 botones se reemplazan por filas: **Sedante** (lista) + **dosis** (número) + unidad fija según el sedante, y un botón **+ Sedante asociado** (mismo sistema que la DVA de la maqueta v17). |
| Se guarda `SED_FARMACOS` = lista de nombres. | `SED_FARMACOS` se sigue guardando con la lista de nombres (sale de las filas), y las dosis van en una columna nueva. Así los lectores de hoy no cambian. |
| El texto dice «con fentanyl, midazolam». | El texto dice «con fentanilo 1 mcg/kg/h y midazolam 0,05 mg/kg/h»; sin dosis, sale solo el nombre, como hoy. |

## 5 · Los datos
- **Columna nueva, al final de `EVOLUCIONES`:** `SED_DOSIS_JSON` (texto): una entrada por sedante con nombre, dosis y unidad. EVOLUCIONES pasa de 396 a **397** columnas; se sube la cifra de `testEsquema` y hay que correr **`crearORepararEstructura()`**. `EVOLUCIONES_ARCHIVO` lleva la misma columna.
- **`SED_FARMACOS` no cambia de forma** (sigue siendo la lista de nombres): es el candado para que lo viejo y lo nuevo se lean igual.
- **Inventario de consumidores** (medido con `grep` sobre `develop` `f041519`): formulario (`#sedFarmacos` ~3195, `_sedFarmLista`/`_sedFarmSet` ~11326, guardado ~7551, carga `fillForm` ~6300 y réplica `fillFormReplica` ~6531) · narración del cliente (`genTexto`, index ~10196, espejo de `dominio_texto.gs`) · `dominio_texto.gs:89` · ficha de la entrega `svc_entrega.gs:482` y su pintado en el index ~17378 · guardias `sas_real.js` y `neuro_dve_pic.js` (que fija el orden de las columnas). No lo leen: REM, indicadores, hoja UCI, hoja impresa (la casilla SAS/Escalón se llena a mano) ni el resumen ~18248.

## 6 · Reglas, promesas y pendientes
- **R1 ·** La lista de sedantes y su unidad son fijas por sedante; el kinesiólogo solo escribe el número (coma decimal).
- **R2 ·** El primer sedante es el principal; cada «+» agrega un asociado. Sin tope práctico (la maqueta no lo tiene); se propone 4.
- **R3 ·** Los dos motores de texto cambian a la par y una guardia lo comprueba leyendo los dos fuentes (lección de las secreciones).
- **R4 ·** Quitar la sedación (escalón «Sin sedación») vacía sedantes y dosis, como hoy vacía los sedantes.
- **Promesas:** ninguna evolución ya guardada se recalcula · un sedante sin dosis se narra como hoy · la dosis nunca sale con RUT ni nombre, porque viaja en la misma fila de siempre.
- **P01 · ¿Diego acepta revertir NO1 de `PRD_SAS_REAL.md`?** Sin esto, nada se programa. **Diego.**
- **P02 · Catálogo.** El RCE tiene 5 (Fentanyl, Propofol, Midazolam, Ketamina, Precedex); la maqueta v17 tiene 7 (suma Remifentanilo y Morfina, y llama Dexmedetomidina al Precedex). ¿Cuál queda, y con qué nombre se narra? **Diego.**
- **P03 · Unidades.** Las de la maqueta las eligió Claude y nadie las confirmó: fentanilo y dexmedetomidina mcg/kg/h, remifentanilo mcg/kg/min, midazolam, propofol y ketamina mg/kg/h, morfina mg/h. ¿Son las de las bombas de la unidad? **Diego.**
- **P04 · ¿La dosis se hereda al turno siguiente?** Hoy los sedantes se cargan desde la evolución anterior. Propuesta: la dosis también, marcada en ámbar como heredada (como la meta SAS), para que el colega la vea y la corrija. La alternativa es que parta vacía, porque es una medición del turno. **Diego.**
- **P05 · ¿Sedación vigil exige sedante?** Hoy no. Se deja igual salvo que Diego diga otra cosa.

*Este documento fija la estructura, no la implementación. Con P01 a P04 respondidas, se programa contra él (subagente opus, rama nueva desde `develop`).*
