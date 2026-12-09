# PRD · Auditoría en Kaptus (solo administradores)

> Estado: **PROGRAMADO** (9-dic-2026), sin publicar. Ver §8.

## 1. La historia

**Hoy.** Diego se entera de que «la desvinculación de la cama 11 no se vio en el RCE» porque una kinesióloga se lo
comenta. Para saber qué pasó tiene que abrir la planilla, buscar la hoja de auditoría del celular, leer filas con
textos técnicos (`rce_rechazo`, `rce_perdido`…) y cruzar a mano con las horas. Muchas veces no queda claro.

**Mañana.** Diego o Manuel abren Kaptus → panel lateral → **🛡️ Auditoría**. La primera pantalla dice en castellano:
«Cama 11 · Desvinculación 14:32 · registrada en el celular, **no llegó al RCE** · motivo: la cama tenía otro
paciente». Lo ven en el celular, en el momento, sin abrir la planilla.

## 2. Objetivos y no-objetivos

| id | Objetivo |
|---|---|
| O1 | Ver los **datos del celular que no llegaron al RCE** (rechazados, en espera, perdidos) con cama, hora, qué era y por qué. |
| O2 | Ver los **problemas de vínculo cama ↔ paciente**: registros que el RCE rechazó porque el episodio del celular ya no es el de la cama, traslados y egresos que dejaron registros huérfanos. |
| O3 | Ver lo demás que hoy pasa en silencio: claves mal escritas repetidas, correcciones y anulaciones de Coordinación, limpiezas y cambios de llaves. |
| O4 | Solo Diego y Manuel (permiso **admin**), con el candado en el servidor. |

| id | No-objetivo |
|---|---|
| N1 | Corregir, reenviar o borrar desde la auditoría (en esta etapa **solo se mira**). |
| N2 | Mostrar RUT o nombre del paciente (solo cama y código de episodio). |
| N3 | Reemplazar la auditoría de calidad del PC (`svc_auditoria.gs`: huecos, transiciones, PVE…). |
| N4 | Saber cuántos datos esperan **dentro** de cada celular (el servidor no lo sabe; ver §7). |

## 3. Flujo

Kaptus → panel lateral → **🛡️ Auditoría** (solo si «admin») → pestañas:

1. **Problemas** (lo que abre primero), últimos 7 días, lo más nuevo arriba:
   - ⚠️ **No llegó al RCE**: cama · hora · qué era (control, evento + tipo) · motivo en palabras · quién lo registró.
   - 🔗 **Vínculo cama ↔ paciente**: rechazos por episodio distinto, registros de un paciente ya egresado o trasladado.
   - ⏳ **En espera**: lo que el servidor del celular aún no logra entregar al RCE (y desde cuándo).
   - 🔒 **Claves**: 3 o más intentos fallidos seguidos de una misma cuenta.
2. **Cambios**: correcciones y anulaciones de Coordinación (qué, quién, cuándo), limpiezas y cambios de llaves.
3. **Registro**: todo, con filtros por fecha, persona y tipo (para investigar un caso puntual).

Cada fila con un «Ver detalle» que muestra el contenido técnico (para mandármelo cuando haya que arreglar algo).

## 4. Los datos

**Fuentes (ya existen, no hay columnas nuevas):**
- Hoja de auditoría del celular (`mov_registrarAuditoria`): `rce_rechazo`, `rce_perdido`, `rce_sin_candado`,
  `rechazo_identidad`, `login_fallido`, `limpieza_*`, `llaves_registradas`.
- Hoja `pendientes_rce` (lo que espera entrega al RCE).
- `AUDIT_LOG` del RCE (guardados y **rechazos** del PC, `COORD_*`).
- `KAPTUS_EVENTOS` / `KAPTUS_CONTROLES` para traducir un id a «cama · hora · tipo».

**Interruptor:** columna nueva **«admin»** en la hoja «usuarios» de Kaptus (como «museo» y «tester»). SÍ en las filas
de Diego y Manuel. Es una columna de la hoja de usuarios, no de EVOLUCIONES ⇒ se crea sola, sin
`crearORepararEstructura()`.

**Candado:** cada consulta `auditoriaLeer` vuelve a mirar «admin» en la hoja (como el pase de las pautas). Abrir la
auditoría también queda anotado (`auditoria_vista`, quién y cuándo).

**Lo que falta registrar hoy (para O2):** el RCE rechaza un registro del celular por episodio distinto, pero el motivo
viaja dentro de `rce_rechazo` como texto técnico. Hay que guardar el motivo con nombre (`EPISODIO_DISTINTO`,
`CAMA_VACIA`, `EGRESADO`…) para poder decirlo en palabras.

**Inventario de consumidores** (dónde vive la regla «qué es un problema»):
| Dónde | Qué hace |
|---|---|
| `svc_movil.gs` · `mov_auditoriaLeer` (nuevo) | Lee las fuentes, últimos 7 días, desde el final de cada hoja; arma Problemas/Cambios/Registro. |
| `svc_movil.gs` · `mov_leerDotacion` | Entrega «admin» a la app. |
| `svc_kaptus.gs` · respuesta de `pulseAtender` | Motivo del rechazo con nombre. |
| Kaptus · `dotacion.ts` | Lee «admin». |
| Kaptus · `PanelCuenta` | Fila 🛡️ Auditoría solo si admin. |
| Kaptus · `src/auditoria/` (nuevo) | Las tres pestañas. |

## 5. Pseudo-código

```
mov_auditoriaLeer(correo, desde):
  u = mov_filaUsuario(correo); si !u.admin → NO_AUTORIZADO
  anotar("auditoria_vista", correo)
  filas = leerUltimas(hojaAuditoriaCelular, 7 días) + leerUltimas(AUDIT_LOG, 7 días) + pendientes_rce
  para cada fila:
    rce_rechazo / rce_perdido → por cada id: buscar cama, hora y tipo → "No llegó al RCE" (+ motivo en palabras)
    rechazo por episodio      → "Vínculo cama ↔ paciente"
    pendientes_rce            → "En espera desde…"
    login_fallido ×3 seguidos → "Claves"
    COORD_* / limpieza / llaves → "Cambios"
  devolver {problemas, cambios, registro}   // sin RUT ni nombres de pacientes
```

## 6. Respuestas de Diego (9-dic-2026)

1. «Desvinculación de camas» son **las dos**: el registro del celular que se desconecta de la cama del RCE (otro
   paciente, traslado, egreso) **y** los eventos de desvinculación de VM anotados en el celular que no aparecieron.
2. **7 días** hacia atrás.
3. Admin: **Diego y Manuel**. Álvaro, solo **tester** (columna «tester» de la hoja «usuarios»).

## 7. Etapa 2 (después)

- Que cada celular avise al sincronizar cuántos datos tiene sin subir y desde cuándo → «Celulares con datos atascados».
- Botón «Reintentar entrega» para lo que está en espera.
- Aviso en la campana del admin cuando aparece un problema nuevo.

## 8. Cómo quedó (9-dic-2026)

- Servidor: `v2/svc_movil_auditoria.gs` (`mau_leer`, `mau_sesion`, `mau_conContexto_`); `svc_movil.gs`: columna
  «admin» (I), pase al login de un admin, acción `auditoriaLeer`, rechazos anotados con contexto.
- App: `src/auditoria/` (Problemas · Cambios · Registro), fila 🛡️ en el panel lateral solo si «admin». Si el celular
  no tiene pase (entró con huella antes de esto), pide la clave una vez.
- Lo de antes de hoy: los `rce_rechazo` viejos no traen cama ni tipo; se muestran como «Cama ?» con su motivo.
- Guardia: `build/checks/auditoria_kaptus.js` (candado, clasificación, 7 días, sin RUT ni contenido clínico).
