# Ajuste · Los eventos del celular entran al texto, en su sección (1 página)

> 7-dic-2026 · Diego: «en la sección que corresponde a cada uno». Parte de `PRD_KAPTUS_FUENTE_UNICA.md` §9 bis
> (el texto es una plantilla para pegar en ALMA y ya no se guarda).

**Historia.** *Antes:* la kine registra en el celular «18:30 cambio de tubo» y «20:00 toma de cultivo». En el PC los
ve en la columna «Eventos del turno», pero el texto no los nombra: los escribe de nuevo a mano o se pierden de la
evolución que pega en ALMA. *Después:* el texto ya trae «Se realiza cambio de TOT…» en Vía aérea y «Se toma cultivo
de secreciones» en Terapia respiratoria, con su hora.

**Objetivos.** O1 cada evento clínico del celular aparece en la sección del texto donde ya se narra ese mismo evento
cuando se marca en el PC. O2 lo marcado en el PC manda (igual que hoy con la PVE y la KTM). O3 con su hora.
**No-objetivos.** N1 no cambia cómo se cuentan los eventos (REM, estadística): solo el texto. N2 no se agregan
secciones nuevas. N3 los movimientos de equipos, ronda, filtros y cambios de cama siguen fuera (como en la sábana).

**Cómo.** Hoy `_kaptusEventosAlFormulario` (index.html) ya llena desde el celular la PVE, extubación, reintubación,
KTM, IMT, EMS, AET, GSA, S5Q, CAM-ICU y el tubo. Se suma el resto, llenando **los mismos campos** que usa el
＋ Agregar evento; así el texto sale solo, con la redacción que ya existe.

| Evento del celular | Campo que se llena | Sección del texto |
|---|---|---|
| Intubación | `cIntubO` + hora | Vía aérea |
| Cambio de tubo / de cánula / ajuste de fijación | `cCambioTOT` + motivo | Vía aérea |
| Traqueostomía | `cTqtO` + hora | Vía aérea |
| Decanulación | `cDecanOcurrio` | Vía aérea |
| Desvinculación / reconexión | `cDesvinc` + hora | Ventilación |
| Toma de cultivo | `cMue` (cultivo de secreciones) | Terapia respiratoria |
| Prono / supinación | `cPronoEv` / `cSupinoEv` + hora | Terapia respiratoria (posición) |
| Educación a la familia | `cEduReal` | Rehabilitación |
| Paro (PCR) | `cProcRCP` + hora | Eventos de vía aérea (RCP) |
| Suspensión de sedación / de BNM | — | **¿Neuro y sedación?** (pregunta 1) |
| Suspensión de DVA | — | **¿Hemodinamia?** (pregunta 1) |
| Traslado a imagen, asistencia a procedimiento, falla post extubación | — | **pregunta 2** |
| Nota libre del celular | ya va como anotación con hora | Anotaciones (sin cambio) |

**Inventario de consumidores.** Solo el cliente: `_kaptusEventosAlFormulario` y, por los campos, `genTexto`. El
servidor, el REM y la estadística no cambian (leen el evento, no el texto). Guardia nueva: un turno con cada evento
del celular → cada frase en su sección, y lo ya marcado en el PC no se pisa.

**Respuestas de Diego (7-dic) y cómo quedó programado.**
1. Suspensión de sedación, de BNM y de DVA: **sí, con frase propia** («Se suspende sedación a las 08:00 hrs.»). Si
   se suspende y se reinicia, **solo lo final**: si un control del celular posterior a la suspensión trae otra vez
   la droga (o un inicio de BNM posterior), la suspensión no se nombra. «Eso no afecta la estadística.»
2. Traslado a imagen, asistencia a procedimiento y falla post extubación: **sí van al texto** (imagen y asistencia
   en Vía aérea; la falla post extubación junto a la extubación, con la frase del celular).

**Cambio de diseño al programar (SOLO TEXTO).** La tabla de arriba proponía llenar los campos del formulario. Al
revisar: marcar intubación, TQT o decanulación desde el celular **cambia la vía aérea y los relojes de días**, y la
regla es que eso se registra a mano; y marcar casillas como imagen o asistencia **las cuenta en las cifras**. Por
eso `_kapTextoEventos(grupo)` solo **agrega frases** en su bloque (`sedEv`, `hdnEv`, `vaEv`, `trEv`, `rehEv`,
`extEv`, también en el texto conciso): ninguna casilla, ningún reloj, ninguna cifra. Si el mismo evento está marcado
en el PC, se usa la frase del PC. La intubación y el paro **no viajan** del celular al RCE (`eventoRceDe` no los
envía): quedan fuera hasta que se envíen. Guardia `eventos_celular_al_texto.js`. Sello `7.18-eventos-al-texto`.
