---
name: dato-clinico-completo
description: Lista de pasos para agregar o cambiar un dato clínico en Kaptus (celular) y Kaptus RCE (PC), como una droga nueva (p. ej. nitroglicerina en BIC con su dosis), un signo vital, un parámetro del ventilador, una escala o un evento. Usar SIEMPRE que Diego pida un parámetro, criterio, droga, evento o campo clínico nuevo, o que cambie cómo se muestra o se nombra uno existente. Regla de Diego (9-dic-2026): todo cambio clínico llega a TRES lugares, que son el celular, el RCE y el texto de la evolución.
---

# Un dato clínico llega a los tres lugares

Regla de Diego (9-dic-2026): «todo cambio que sea clínico, sea un signo vital, un evento,
lo que sea, va al celular, al RCE y al texto».

- **Manda el celular** (premisa del 8-dic): el celular define el dato y su hora.
- El PC (Kaptus RCE) lo recibe, lo muestra en la sábana y en la evolución, y Coordinación puede corregirlo.
- **El texto no se guarda: se construye** («construir evolución») con lo que hay. Por eso, un dato que no
  llega al texto no existe para quien copia la evolución a ALMA.

Un dato a medio cablear es el bug más caro de este proyecto: se anota en el celular y nadie lo ve. Por
ejemplo, amiodarona y BNM se anotaban y jamás viajaban al RCE, hasta el 9-dic-2026.

## Recorrido obligatorio (en este orden)

Repos: la app del celular es `RCE-ALMA` (React/TS) y el PC es `rce-kine` (Apps Script).
Ninguna casilla se salta en silencio: si una no aplica, se dice por qué en la entrega.

### 1 · Celular (RCE-ALMA)
- [ ] **Catálogo**: `src/core/catalogos.ts` (infusiones en `INFUSIONES`, parámetros en
      `CAMPOS_POR_MODALIDAD`/`RANGOS`) y el tipo en `src/core/tipos.ts` (`IdInfusion`, etc.).
      Unidad, paso de ▲▼ y botones rápidos. Si la unidad clínica no la confirmó, poner
      `unidadConfirmada: false` y **decírselo a Diego**.
- [ ] **Pantalla de captura**: `src/celular/ControlSimple.tsx` (la hoja del control) y, si aplica,
      `TabControl.tsx`/`InfusionesEnCurso.tsx` (listas de grupos `GRUPOS`/`GRUPOS_INF`).
- [ ] **Viaje al RCE**: `src/core/para-rce.ts` arma los `datos` del control. Las bombas van con su dosis
      vía `bomba()` en `KAP_DVA_DETALLE`, `KAP_SED_DETALLE` o `KAP_OTRAS_DETALLE`. Un campo nuevo lleva su
      clave `KAP_*` o la del RCE.
- [ ] **Texto del celular**: `src/core/texto-evolucion.ts` (la nota para ALMA). Tiene que decir lo mismo
      que el texto del PC.
- [ ] **Pruebas**: `npx tsc --noEmit -p . && npx vitest run`, con una prueba nueva que nombre el dato.

### 2 · Servidor del RCE (rce-kine, `v2/*.gs`)
- [ ] **Lista blanca**: `v2/svc_kaptus.gs`. Una clave que no está ahí **se descarta sin aviso**
      al recibir el control.
- [ ] Si es una bomba (vale lo del ÚLTIMO control, no se junta con los anteriores): la lista de
      infusiones en `v2/svc_evoluciones.gs` (busca `'KAP_SED_DETALLE', 'KAP_OTRAS_DETALLE'`).
- [ ] **Texto del servidor**: `v2/dominio_texto.gs`, espejo de `genTexto` del cliente. Tiene que quedar en paridad.
- [ ] Columna nueva en una hoja: **siempre al final**, y la entrega avisa `crearORepararEstructura()`.

### 3 · Pantalla del RCE (`v2/index.html`)
- [ ] **Sábana**: una fila en `SAB_FILAS` (grupo, etiqueta, lector). Si Coordinación debe poder corregirla,
      va también en `SAB_EDITA`.
- [ ] **Evolución prellenada**: `_kaptusAlFormulario` (busca `// DVA: sin DVA en el celular`) y los
      resúmenes `_e2HemoResumen` / `_e2NeuroResumen` / `_kaptusBombas`.
- [ ] **Texto del cliente**: `genTexto` (busca `_kapBombasTexto`). Redacción de Diego:
      - Drogas con su dosis y sin decir «droga vasoactiva»: «HDN estable con noradrenalina 0,1 mcg/kg/min y vasopresina 0,03 UI/min».
      - Otras bombas: «Nitroglicerina en BIC a 20 mcg/min». BIC = bomba de infusión continua.
      - Sedación: «Sedado con fentanilo 1,2 mcg/kg/h y propofol 2 mg/kg/h, SAS 3».
      - **Nunca** «dosis baja/media/alta»: solo la dosis numérica.
      - Coma decimal, siglas intactas, lo vacío no se escribe.
- [ ] Otros consumidores de la misma regla: entrega de turno (`svc_entrega.gs`), hoja imprimible
      (`HJ_F`), REM y estadística. Encontrarlos con `grep -rn "<CLAVE>" v2/`.

### 4 · Cierre
- [ ] Guardia en `build/checks/` que pruebe el recorrido (ver `dosis_numericas.js` como modelo).
- [ ] `node build/verificar.js` completo.
- [ ] Sello nuevo y entrega con la skill `entrega-gas`: servicios.gs, el index en cohete, si hay
      `crearORepararEstructura()`, y cómo se publica.
- [ ] En Kaptus el despliegue es el push a `main`, solo con permiso de Diego. Después hay que cerrar y
      reabrir la app.
- [ ] Decirle a Diego en palabras dónde aparece el dato en cada uno de los tres lugares.
