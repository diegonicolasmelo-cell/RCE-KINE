# PRD — Dosis de sedantes: se anotan en el teléfono, el RCE no cambia (P27)

**Estado:** Borrador, espera el OK de Diego · **Dueño:** Diego Melo Villagrán (decide) · propuesto por Manuel Fuentes · **Creado:** 04-11-2026 · **Revisado:** 04-11-2026 (P01 respondida por Manuel: reversión parcial)
**Alcance:** la fila de Sedación del teléfono (control de cabecera) y la hoja `CONTROLES`, donde queda guardada la dosis. Es un PRD hijo de `PRD_CONTROL_DE_CABECERA.md` y entra en su tanda.
**NO toca:** el formulario de evolución (`#kf`), `EVOLUCIONES` y sus 396 columnas, los dos motores de texto, la entrega, la hoja UCI, la hoja impresa, el REM ni los indicadores. No hace falta correr `crearORepararEstructura()` por este PRD.

> **Reversión parcial de una decisión de Diego.** `PRD_SAS_REAL.md` (14-08-2026, v5.57) dice: «No se registran dosis de fármacos. Se registra cuáles están puestos, no cuánto». Manuel propone (04-11-2026) que **en el RCE eso siga igual**: la evolución guarda cuáles sedantes hay, no cuánto. La dosis se anota **solo en el teléfono**, para interpretar mejor el control (SAS, GCS, S5Q) que se hizo con esa dosis. Lo aprueba Diego.

## 1 · Resumen
**Hoy:** la dosis de sedación no se anota en ninguna parte del RCE. Hay que ir a la bomba o a la ficha médica.
**Después:** el kinesiólogo anota sedante y dosis en cada control del teléfono. Queda guardado con ese control, y la evolución del RCE sigue como hoy.

## 2 · La historia
**ANTES.** Son las 03:00 y Manuel controla la cama 9 junto a la cama: SAS 2. En la hoja anota el SAS, pero no con qué sedación estaba. A las 07:00 el SAS es 4 y nadie puede decir si el paciente despertó solo o porque bajaron el midazolam a las 05:00. El dato estaba en la bomba, y la bomba ya cambió.
**DESPUÉS.** En cada control, Manuel elige en el teléfono «Midazolam» y escribe 0,05 (la unidad la pone el teléfono), y agrega el fentanilo como sedante asociado. A las 07:00 el registro muestra los dos controles uno al lado del otro: SAS 2 con midazolam 0,05 · SAS 4 con midazolam 0,025. La evolución que escribe al final del turno sigue diciendo «con fentanyl, midazolam», como hoy.

## 3 · Objetivos / No-objetivos
- **O1 ·** Cada control del teléfono puede llevar un sedante principal con su dosis y los sedantes asociados que hagan falta.
- **O2 ·** La dosis queda guardada con su control en `CONTROLES`, con la misma hora y el mismo autor que el SAS y el GCS de ese control.
- **O3 ·** El RCE no cambia de forma. Lo que el teléfono le pasa a la evolución son solo los **nombres** de los sedantes (`SED_FARMACOS`), que es lo que el RCE ya guarda.
- **NO1 ·** La dosis no entra en `EVOLUCIONES`, ni en el texto de la evolución, ni en la entrega. En el RCE sigue vigente el NO1 de `PRD_SAS_REAL.md`.
- **NO2 ·** No se calculan dosis por peso, bolos ni conversiones. Se anota el número que se lee en la bomba.
- **NO3 ·** La dosis no decide nada. No toca el escalón, la casilla «sedación vigil» ni la fecha de suspensión de sedación profunda.
- **NO4 ·** La dosis no es obligatoria. Un control sin dosis se guarda igual.

## 4 · Cómo funciona hoy → cómo va a funcionar
| HOY | DESPUÉS |
|---|---|
| El teléfono es una maqueta (v17). Ya trae la fila Sedación: lista de sedantes, dosis y «Sedante asociado», pero no guarda nada en el RCE. | La misma fila se guarda en `CONTROLES` con su control. |
| La evolución marca a mano los sedantes en «Sedantes en uso». | El teléfono rellena «Sedantes en uso» con los nombres cuando calzan con el catálogo del RCE (R9 del PRD padre). Lo que no calza no se adivina y se marca a mano. |
| La dosis no existe en ninguna parte. | La dosis vive en `CONTROLES`, una por control. |

## 5 · Los datos
- **`CONTROLES`** (hoja nueva del PRD padre): suma las casillas de sedante y dosis, como los casilleros de DVA (R34). Se guardan como texto, tal como se escribieron. Sin nombre ni RUT.
- **`EVOLUCIONES`:** sin columnas nuevas. `SED_FARMACOS` sigue siendo la lista de nombres.
- **Traducción de nombres** del teléfono al RCE: Fentanilo → Fentanyl · Dexmedetomidina → Precedex (es su principio activo: el mismo fármaco, Manuel 04-11-2026). Midazolam, Propofol y Ketamina se llaman igual. Morfina **no existe** en el catálogo del RCE (ver P02).
- **Consumidores en el RCE:** ninguno nuevo. Los que ya leen `SED_FARMACOS` (`dominio_texto.gs:89`, `genTexto` index ~10196, `svc_entrega.gs:482`, index ~17378) reciben lo mismo de siempre.

## 6 · Reglas, promesas y pendientes
- **R1 ·** La unidad es fija por sedante y la pone el teléfono. El kinesiólogo escribe solo el número, con coma decimal.
- **R2 ·** El primer sedante es el principal y cada «+» agrega un asociado.
- **R3 ·** Cuando la evolución recibe sedantes desde el teléfono, toma los del **último** control del turno.
- **R4 · Cada control parte de 0** (Manuel, 04-11-2026). Sedante y dosis no se heredan del control anterior ni del turno anterior: si no se escriben, ese control queda sin sedación anotada.
- **Promesas:** ninguna evolución cambia, ni las guardadas ni las nuevas · la batería del RCE no se toca por este PRD · la dosis nunca sale con nombre ni RUT.
- ✅ **P01 · Revertir NO1 de `PRD_SAS_REAL.md`.** Respondida por Manuel (04-11-2026): **parcialmente**. La dosis va en el teléfono; el RCE guarda sus datos como hoy. Falta el OK de **Diego**.
- **P02 · Catálogo.** En parte respondida por Manuel (04-11-2026). **Remifentanilo sale del teléfono**, porque no se usa en la UCI. **Dexmedetomidina y Precedex son el mismo fármaco**: el teléfono dice Dexmedetomidina y la evolución marca Precedex. Queda abierta **Morfina**: ¿se agrega al RCE o sale del teléfono? Mientras no se decida, el teléfono la anota con dosis y la evolución no la marca. **Diego.**
- **P03 · Unidades del teléfono.** Las eligió Claude; Manuel las está revisando (04-11-2026): fentanilo y dexmedetomidina mcg/kg/h, midazolam, propofol y ketamina mg/kg/h, morfina mg/h. ¿Son las de las bombas de la unidad? **Diego.**
- **P04 · ¿El RCE muestra la dosis?** Es solo lectura, junto a «Sedantes en uso» y tomada del último control, para interpretar el SAS al evolucionar. Se mostraría sin guardarla en la evolución. Si se quiere, va en la vista de controles del PRD padre, no en el formulario. **Diego.**

*Este documento fija la estructura, no la implementación. Se programa dentro de la tanda de control de cabecera, cuando Diego dé el OK.*
