# PRD · Pautas de supervisión IAAS en Kaptus (perfil Supervisión · Enfermería)

**Estado:** borrador para Diego · 7-dic-2026 · nada programado todavía.
**Mockup:** https://claude.ai/artifact/XCtbXPcoMe5kkyqFBjheZV
**Documento fuente:** «Pautas de supervisión PCIAAS V 0.6» (36 páginas). El número de cada pauta **es su página** (el cuadradito de arriba).

---

## 1. La historia

**Hoy.** La enfermera jefa de la UCIA (o quien la subroga) recorre la unidad con las pautas en papel.
Supervisa a una persona o a un paciente, marca Sí / No / N/A en una columna de la hoja y la guarda.
A fin de mes alguien cuenta a mano cuántas columnas cumplen, pauta por pauta, y lo informa.
Las hojas se pierden, se manchan y el conteo toma horas.

**Mañana.** Con el celular en la mano entra a Kaptus con su usuario y su clave. Toca «Aplicar pauta»,
elige, por ejemplo, la pág. 10 «Retiro de EPP», escribe o elige a quién supervisa, marca los requisitos y toca
«Guardar y otro» para seguir con el siguiente funcionario. En la oficina abre Kaptus en el
Chrome del computador y ve el tablero del mes ya calculado, el archivo ordenado por fecha y las hojas
**idénticas al papel** (logos, colores y tipografía), listas para imprimir.
Si un paciente se autoextuba, ve el aviso en la campana.

## 2. Objetivos y no-objetivos

| id | Objetivo |
|---|---|
| O1 | Aplicar cualquiera de las **21 pautas** desde Kaptus, en el celular o en el computador. |
| O2 | **Una sola pantalla de entrada** para todos: el usuario y la clave deciden a dónde llega cada uno (kinesiología, médico, supervisión o coordinación). |
| O3 | Un perfil **Supervisión** con **dos usuarios: Jefatura y Subrogancia**, cada uno con su clave. Cada pauta queda firmada por quien la aplicó. |
| O4 | **Tablero del mes** (en celular y escritorio): aplicadas (a), cumplen (b), % b/a por pauta, por estamento y los requisitos que más fallan. |
| O5 | **Archivo** ordenado por mes y fecha, con la hoja de cada pauta. |
| O6 | **Hoja impresa fiel** a la PCIAAS v0.6, rellena con lo registrado (como hoy la del piloto, pág. 26). |
| O7 | **Campana** dentro de Kaptus con las **autoextubaciones** que registra kinesiología. |
| O8 | **Coordinación** (Magdalena, Diego y Manuel), con clave personal, ve todo: también las evaluaciones, para mantenimiento y seguimiento. Enfermería ya lo aceptó. |

| id | No-objetivo (por ahora) |
|---|---|
| N1 | **Sugerir pautas según los dispositivos del paciente**: no tenemos ese dato (CVC, CUP, DVE). Todas las pautas quedan disponibles para todos los pacientes. |
| N2 | **Notificación «push»** con el celular bloqueado: queda para una etapa posterior. |
| N3 | **Metas fijas**: dependen de la jefatura; el tablero muestra cifras sin semáforo de meta. |
| N4 | **Lista completa del personal**: por ahora el supervisado se escribe a mano. La lista viene en la etapa 4. |
| N5 | Que las pautas aparezcan en la evolución del paciente, la sábana, el REM o el texto clínico. **Son registros de calidad, no clínicos.** |
| N6 | Correos o mensajes automáticos (Diego rechazó el envío de correos). |

## 3. Decisiones tomadas (Diego, 7-dic-2026)

1. Todas las pautas para todos los pacientes; no se sugiere nada por dispositivo.
2. Al terminar una pauta: **«Guardar»** (vuelve al inicio) y **«Guardar y otro»** (misma pauta, en blanco).
3. Un mismo perfil **Supervisión** con **dos claves: Jefatura y Subrogancia**.
4. La misma entrada para todos; el usuario define el destino.
5. Aviso de autoextubación **solo en la campana** de Kaptus. El «push» queda para después.
6. Coordinación (MCC, DMV, MFB) ve todo.
7. Lo «indicación» que se pidió agregar son las pautas de **indicación de CVC (pág. 21) y de CUP (pág. 22)**, más los **5 momentos (pág. 5)**.
8. No hay meta fija.

## 4. Las 21 pautas (catálogo)

«Sujeto» indica qué pide la pantalla antes de los requisitos.

| Grupo | Pág. | Pauta | Sujeto |
|---|---|---|---|
| Precauciones estándar | 5 | 5 momentos de higiene de manos | persona |
| | 6 | Técnica de higiene de manos | persona |
| | 8 | Material cortopunzante | persona |
| | 9 | Instalación de EPP | persona |
| | 10 | Retiro de EPP | persona |
| | 11 | Antisépticos y desinfectantes | **producto** (alcohol, clorhexidina…) |
| Aislamientos | 12 | Por contacto | persona |
| | 13 | Vía aérea | persona |
| | 14 | Gotitas | persona |
| CUP | 17 | Bundle de instalación | persona + cama |
| | 18 | Mantención | persona + cama |
| | 22 | Indicación y mantención | cama |
| CVC | 19 | Bundle de inserción | persona + cama · **operador médico escrito a mano** |
| | 20 | Mantención | persona + cama |
| | 21 | Indicación y mantención | cama |
| DVE | 23 | Mantención de DVE | persona + cama |
| NAVM | 25 | Paciente en VM | cama |
| | 26 | Aspiración circuito cerrado *(el piloto actual)* | persona + cama |
| | 27 | Limpieza de cavidad oral | persona + cama |
| Ambiente | 30 | Saneamiento básico | persona |
| | 34 | Aseos por *C. difficile* | persona + cama |

⚠️ El mockup decía «20». Con lo que pidió Jarol (18) más las páginas 5, 21 y 22 son **21**.

**El catálogo es un dato, no código repetido.** Una sola tabla versionada (`PCIAAS v0.6`), con estos campos por pauta:
- id, página, título y grupo;
- sujeto;
- campos extra (producto, operador);
- requisitos, cada uno con su texto exacto y si admite N/A;
- cuántas columnas trae la hoja de papel.

Todo lo demás (pantalla, tablero, hoja impresa) lee de ahí. Si la PCIAAS cambia a v0.7, se agrega la versión nueva y lo
aplicado antes sigue imprimiéndose con su versión.

**Regla de «Cumple»:** cumple si todos los requisitos que aplican están en **Sí** (N/A no cuenta). Es la misma regla del piloto
(pág. 26). → *Confirmar con Jarol que en todas las pautas es así.*

## 5. Quién entra y a dónde

**Las dos cuentas de Supervisión** (Diego, 7-dic): **Jefatura** = EU Pamela Rojas (jefa de enfermería UCI) y
**Subrogancia** = Jarol González. Sus nombres van en la columna `nombre` de la hoja `usuarios` (de ahí sale el
«SUPERVISOR» de la hoja impresa), no en el código.

Hoy Kaptus ya tiene **una sola entrada**: usuario + contraseña (o huella), contra la hoja «usuarios» del
servidor (correo, sal, hashPin, nombre, turno, rol). Según el rol ya manda al médico a «camas» y al kinesiólogo a «elegir camas».
El rol `COORDINACION` **ya existe**. Solo falta uno.

| Rol | Quién | Llega a |
|---|---|---|
| KINE_CLINICO / INTERNO | kinesiólogos | elegir sus camas → controles (sin cambios) |
| MEDICO | residentes | todas las camas, solo lectura (sin cambios) |
| **SUPERVISION** *(nuevo)* | 2 filas: «Jefatura UCIA» y «Subrogancia UCIA» | inicio de Supervisión: aplicar pauta, tablero, archivo y campana |
| COORDINACION | Magdalena, Diego, Manuel | lo de kinesiología + un acceso a Supervisión (tablero, archivo y aplicar) |

- Se entra escribiendo **«Jefatura»** o **«Subrogancia»**. Kaptus ya acepta el nombre en vez del correo, así que el correo
  de esas dos filas puede ser uno interno de relleno.
- Las dos filas de Supervisión **no ven camas para registrar**. Solo pueden elegir una cama dentro de una pauta.

### 🔴 El candado tiene que vivir en el SERVIDOR

Hoy el servidor del celular solo comprueba la **llave de la unidad**, que tienen todos los celulares. Después del login no
queda ninguna sesión en el servidor. Si las pautas se protegieran solo escondiendo botones, **cualquier celular de
kinesiología podría pedirlas**, y son evaluaciones de personas. Es la misma lección del modo Coordinación del RCE.

- `mov_login` pasa a entregar un **pase**: una ficha al azar que el servidor guarda con el correo, el rol y un vencimiento
  de 12 horas.
- Toda acción `PAUTA_*` exige **llave + pase**, y el pase tiene que ser de rol SUPERVISION o COORDINACION.
  Sin eso se rechaza.
- El resto de Kaptus no cambia (no se exige pase a kinesiología en esta etapa).

### 🔴 Primer ingreso de cuentas compartidas

Hoy, en el primer ingreso, la contraseña que alguien escribe **queda como la suya**. En una cuenta compartida, el
primero que llegue se quedaría con la clave. Por eso:
- las dos claves de Supervisión se **siembran desde el editor** (`pautasSembrarClaves()`, como `coordSembrarClaves`);
- se entregan **en persona**;
- se cambian en el primer uso.

## 6. Los datos

### Hoja nueva `PAUTAS_APLICADAS` (en la planilla del RCE)

Una fila es **una observación**, es decir, una columna de la hoja de papel.

| Columna | Qué es |
|---|---|
| ID_PAUTA_APL | id único (lo crea el celular; así no se duplica si reintenta) |
| TS_REGISTRO | cuándo se guardó |
| FECHA | fecha de la observación (por defecto hoy) |
| PAUTA_ID · PAUTA_VERSION · PAGINA | qué pauta y de qué versión |
| APLICO | quién la aplicó: «Jefatura», «Subrogancia» o el correo de coordinación |
| SUPERVISADO | nombre escrito a mano (o el elegido de la lista cuando exista) |
| ESTAMENTO | Enfermería · TENS · Kinesiología · Médico · Auxiliar · Médico becado · Fonoaudiología · Terapia ocupacional · Nutricionista |
| ID_CAMA · PATIENT_ID | solo en pautas de cama (el episodio, **nunca el RUT**) |
| PRODUCTO | solo en la pág. 11 |
| OPERADOR | solo en la pág. 19 (médico que instala, escrito a mano) |
| RESPUESTAS_JSON | `["S","N","NA",…]` en el orden del catálogo |
| CUMPLE | SÍ / NO (calculado en el servidor, no se confía en el celular) |
| OBSERVACION | texto libre corto |
| ESTADO · ANULADA_POR · TS_ANULACION | para anular sin borrar |

- Es una hoja **aparte de los eventos del paciente**. Así nunca se cuela en la sábana, el REM, la entrega ni las estadísticas
  clínicas (N5).
- La hoja se crea con `crearORepararEstructura()`.
- **El RUT no se guarda.** Si la hoja de papel pide el RUT o el número de ficha del paciente, la hoja impresa lo busca **al
  imprimir**, en CAMAS_ESTADO o ARCHIVO_PACIENTES, por el PATIENT_ID. Solo aparece en esa hoja impresa, como hoy en el piloto.
- **Anular:** quien la aplicó puede anularla dentro de 24 h. Coordinación puede anular siempre. Nada se borra.

### El piloto actual (pág. 26, `SUPERVISION_SUCCION`)

Hoy los kinesiólogos aplican la pág. 26 como **evento del paciente**, y el RCE la muestra en la pestaña 📝 PAUTAS.
- El tablero y el archivo leen **las dos fuentes**: las filas nuevas y los eventos `SUPERVISION_SUCCION` antiguos.
  Así no se pierde nada.
- **Resuelto (Diego, 7-dic):** la pág. 26 la aplican **los kinesiólogos y los enfermeros jefes**. Se mantiene el evento
  del celular de los kines y además Supervisión la aplica desde su vista; el tablero suma las dos.

### La campana de Supervisión

- Muestra los eventos `AUTOEXTUBACION` (no anulados) de las **últimas 24 h**: «Autoextubación · Cama N · hora · lo
  registró kinesiología». **Sin el nombre del paciente.**
- «Enterado» la apaga en ese equipo.
- Reutiliza el mecanismo de la campana de los médicos (`avisosMedico`), con su propia lista de eventos.
  Agregar otro evento después es una línea.

## 7. Flujo hoy → mañana

| Paso | Hoy (papel) | Mañana (Kaptus) |
|---|---|---|
| Entrar | — | usuario + clave → inicio de Supervisión |
| Elegir pauta | buscar la hoja en la carpeta | «Aplicar pauta» → lista de 21 por grupo, con la página |
| Supervisar | marcar la columna con lápiz | Sí / No / N/A grandes; «Cumple» se calcula solo |
| Siguiente persona | otra columna | «Guardar y otro» |
| Fin de mes | contar a mano y escribir el informe | tablero ya calculado; «Imprimir hojas del mes» |
| Archivo | carpeta física | archivo por mes, filtros por pauta y por quién aplicó |

## 8. Inventario de consumidores (dónde vive cada regla)

| Lugar | Qué toca |
|---|---|
| **Kaptus · Login** | ruta por rol: SUPERVISION → inicio de Supervisión; guardar el **pase** |
| **Kaptus · dotación** (`core/dotacion.ts`) | reconocer el rol `SUPERVISION` en la hoja «usuarios» |
| **Kaptus · catálogo** (`core/pautas-catalogo.ts`, nuevo) | las 21 pautas con sus requisitos exactos; regla de «Cumple» |
| **Kaptus · Supervisión** (nuevo) | Inicio · Elegir · Aplicar · Tablero · Archivo · Hoja |
| **Kaptus · campana** (`Inicio.tsx`) | avisos de Supervisión (autoextubación) |
| **Servidor** (`v2/svc_movil.gs`) | pase en `mov_login`; `PAUTA_GUARDAR`, `PAUTA_LISTAR`, `PAUTA_ANULAR` con candado de rol; `CUMPLE` recalculado |
| **RCE · esquema** (`v2/esquema.gs`) | hoja `PAUTAS_APLICADAS`: se crea sola en `svc_pautas.gs` (`pau_hoja`), sin `crearORepararEstructura()` |
| **RCE · 📝 PAUTAS** (`index.html`, `coordSupervisiones`) | **Se queda abierta para todos por ahora** (Diego, 7-dic); cuando exista Coordinación en Kaptus/RCE, pasa a pedir esa clave. |
| **Hoja impresa** | copia fiel por pauta, con logos y colores originales sacados del PDF y las N columnas que trae el papel |
| **Auditoría** | cada guardado, anulación y login de Supervisión queda en la auditoría del servidor |

## 9. Pseudo-código

```
// Servidor
mov_login(usuario, clave):
  si clave correcta:
    pase = azar(32); guardar pase → {correo, rol, vence: ahora + 12 h}
    devolver {ok, correo, rol, pase}

exigirSupervision(pase):
  s = leer pase; si no existe o venció → rechazar "SESION"
  si s.rol no está en {SUPERVISION, COORDINACION} → rechazar "SIN_PERMISO"
  devolver s

PAUTA_GUARDAR(datos, pase):
  s = exigirSupervision(pase)
  p = catalogo[datos.pautaId][datos.version]; si no existe → rechazar
  validar: sujeto pedido presente; respuestas.length == p.requisitos.length; N/A solo donde se admite
  si ya existe ID_PAUTA_APL → devolver ok (reintento)
  cumple = todos(respuestas que no son NA) == "S"
  agregar fila con APLICO = s.nombre; auditar

PAUTA_LISTAR(mes, pase):
  exigirSupervision(pase)
  filas = PAUTAS_APLICADAS del mes (vigentes) + SUPERVISION_SUCCION del mes (convertidas)
  devolver filas   // el tablero se calcula en el celular a partir de esto

// Kaptus
alEntrar(rol): SUPERVISION → vista "supervision"; resto igual que hoy
Aplicar.guardar(otro):
  enviar PAUTA_GUARDAR (con cola si no hay señal, como los controles)
  si otro → limpiar supervisado y respuestas, mantener pauta; si no → volver al inicio
Tablero(filas): agrupar por pauta / estamento / requisito → a, b, b/a
```

## 10. Etapas

| Etapa | Qué trae | Prueba de que funciona |
|---|---|---|
| **1** | rol SUPERVISION + pase + candado; catálogo de las 21; aplicar; hoja `PAUTAS_APLICADAS`; hoja impresa fiel de cada pauta | Jarol aplica en el celular y ve la hoja igual al papel |
| **2** | tablero (celular y escritorio) + archivo por mes + imprimir el mes | el conteo de un mes coincide con el que hacen a mano |
| **3** | campana de autoextubación; acceso de Coordinación a Supervisión; decisión sobre 📝 PAUTAS del RCE | una autoextubación de prueba aparece en la campana |
| **4** *(después)* | lista del personal (cargada por la jefatura); «push» | — |

Cada etapa con sus guardias: candado del servidor (sin pase o con rol de kinesiología → rechazado),
regla de «Cumple», catálogo completo contra el PDF (21 pautas, número de requisitos) y la hoja impresa en el navegador.

## 11. Riesgos y trampas

- **Textos de los requisitos:** hay que transcribirlos **exactos** del PDF, pauta por pauta, y que Jarol los revise
  antes de la etapa 1. Un requisito mal copiado invalida la hoja.
- **Cuenta compartida en un celular personal:** si Jefatura deja la sesión abierta en un celular que comparte,
  otro podría aplicar a su nombre. El pase vence en 12 h y hay un botón «Salir».
- **Evaluaciones de personas:** el nombre del supervisado y su resultado **solo** se ven en Supervisión y Coordinación.
  No van a exportaciones de la unidad ni a capturas para chat.
- **Sin señal:** las pautas usan la misma cola de envío que los controles; se ve «pendiente» hasta que suben.
- **Versión del PDF:** si llega la v0.7, se agrega como versión nueva; lo antiguo sigue imprimiéndose con la v0.6.

## 12. Preguntas resueltas (Diego, 7-dic-2026)

1. **📝 PAUTAS del RCE:** queda abierta para todos por ahora; se cierra con Coordinación cuando exista.
2. **Pág. 26 (aspiración):** la aplican los kinesiólogos y los enfermeros jefes.
3. **«Cumple»:** todos los requisitos que aplican en Sí (N/A no cuenta) — «creo que sí»; confirmar con Jarol al usarla.
4. **Datos del paciente en la hoja:** los que pide cada hoja de la misma guía (p. ej. «RUT o CP del paciente»). Se
   elige la cama; en la hoja sale el código del paciente (o el RUT si no hay código), resuelto al imprimir: **no se
   guarda el RUT en `PAUTAS_APLICADAS`**.
5. **Estamentos:** Enfermería · TENS · Kinesiología · Médico · Auxiliar · Médico becado · Fonoaudiología ·
   Terapia ocupacional · Nutricionista.

## 13. Estado (7-dic-2026)

- **Programado, sin publicar** (Diego pega al cambio de turno; hay colegas trabajando):
  - RCE: `v2/svc_pautas.gs` (nuevo) + `v2/svc_movil.gs` (pase en el login, `pautaGuardar/Listar/Anular`, candado
    de escritura clínica para Supervisión). Guardia `pautas_iaas.js`. **No hace falta `crearORepararEstructura()`**:
    la hoja `PAUTAS_APLICADAS` se crea sola en el primer guardado.
  - Kaptus: `src/supervision/` (catálogo de las 21, aplicar, tablero, hojas impresas), fondos `public/pautas/`,
    prueba `e2e/supervision.cjs`.
- **Después de publicar:** correr `supervisionCrearUsuarios()` una vez desde el editor; las claves temporales se
  entregan **en persona** (Jefatura y Subrogancia).
- La hoja impresa toma los fondos del sitio de la app (GitHub Pages): hasta que Kaptus se publique allí, desde la
  copia servida por Apps Script la hoja sale sin el papel de fondo.
