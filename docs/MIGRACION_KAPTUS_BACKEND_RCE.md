# Migración del backend de Kaptus al RCE KINE

Estado: código preparado en rama de prueba; copia privada de ensayo preparada. Sin Apps Script de ensayo instalado, sin despliegue ni cambio del backend de producción.

## Estado del ensayo privado

Las pestañas históricas están copiadas en el libro de prueba y se conciliaron las filas nuevas observadas durante el ensayo. El proyecto Apps Script creado para la copia sigue vacío; falta instalar el paquete y ejecutar la verificación funcional. Ningún historial se ha proyectado todavía a una ficha RCE, y la PWA no apunta al ensayo. Mantener los identificadores de los libros, permisos, cifras clínicas y resultados de conciliación individual fuera del repositorio.

Antes de cualquier corte, repetir la conciliación de filas nuevas y la verificación completa por ID y contenido en un periodo sin nuevas escrituras.

## Destino y alcance

La PWA móvil de Kaptus usa el `doGet`/`doPost` del Apps Script de RCE KINE con el canal `kaptus-movil-v2`. El backend nativo queda encapsulado en `KaptusNativo`; sus hojas y propiedades tienen prefijo `KN_`. El RCE conserva su entrada web y Pulse. Los controles nuevos llegan al mismo libro nativo y se reflejan en las tablas `KAPTUS_*` del RCE mediante una llamada interna. GitHub Pages solo muestra la ruta móvil al construir con `VITE_KAPTUS_SOLO_MOVIL=true`.

La migración guarda los registros únicos originales de `episodios`, `controles`, `eventos`, `apk` y `referencia` (cifrada) sin alterar sus identificadores. Los duplicados idénticos se detectan y consolidan por ID. `usuarios` conserva las huellas PIN solo después de trasladar de forma privada `PIN_PEPPER`. Ningún control histórico actualiza `CAMAS_ESTADO` al importarse. La proyección retrospectiva de controles, eventos y pautas APK a la sábana RCE requiere verificar un `PATIENT_ID` por episodio; no se infiere identidad por cama y hora.

## Ensayo en una copia

1. Obtener el ID de la **planilla original de Kaptus**, distinta de la planilla del RCE. Confirmar hojas, encabezados y propietario. Crear copia de prueba del libro RCE y un Apps Script de prueba asociado; no tocar la implementación `/exec` actual.
2. Generar `svc_kaptus_nativo.gs` desde el commit del backend Kaptus que se va a migrar: `python3 build/generar_kaptus_nativo.py ../RCE-ALMA/backend/apps-script/Codigo.gs`. Construir el paquete RCE con `node build/paquete_migracion.js`; llevar el paquete a la copia de prueba.
3. Ejecutar `kaptusPrepararBackendPrueba()`. Guardar la llave móvil solo en un canal privado de configuración; no ponerla en el repositorio ni en informes. En el editor del script **anterior** leer `PIN_PEPPER`, `DATOS_EPOCA` y `EPISODIOS_BORRADOS`. Ejecutar `kaptusConfigurarContinuidad(pepper, epoca, borrados, false)` y, tras revisar, repetir con `true`. No registrar ni compartir `pepper`.
4. Ejecutar `kaptusMigracionResumen(origenId)` y para cada hoja `kaptusMigrarLote(origenId, nombre, 2, 100, false)`. Revisar `conflictos` e `invalidos`. Repetir con `true` solo en copia de prueba y avanzar con `siguiente` hasta `totalOrigen + 1`. Importar primero las cinco hojas clínicas; `usuarios` se habilita después de la continuidad. La hoja real `usuarios` tiene G1 en blanco: el importador acepta esa variante y conserva G como `museo` en el destino. Repetir lotes es idempotente por ID.
5. Ejecutar `kaptusMigracionVerificar(origenId)`; exigir `completo: true`. El informe distingue duplicados **idénticos** del origen de conflictos; por eso origen y destino pueden tener distinto número de filas, aunque todos los IDs y contenidos únicos coincidan. Ejecutar `kaptusConciliarPendientes(origenId)` y exigir cero faltantes, contradictorios e inválidos. Comprobar inicio de sesión de prueba con PIN existente, lectura, subida duplicada, corrección/extubación, PWA móvil y que el RCE siga sirviendo su vista normal. Probar reversión apuntando un dispositivo de prueba al enlace antiguo.
6. Para cada episodio histórico, ejecutar `kaptusHistorialPendiente()` y comprobar el vínculo con `PATIENT_ID` del RCE. El informe propone candidatos cuando un **ID exacto** de control/evento ya figura en RCE, pero pueden estar mal asociados en el enlace anterior: revisar con la ficha clínica antes de confirmar. Ejecutar `kaptusIntegrarHistorial(episodioId, pidRevisado, false)` y después `true` únicamente si la identificación y conteos son correctos. Si no existe ese paciente en RCE, conservar su expediente `KN_*` y resolver su vínculo de manera explícita: no asociarlo a otro ocupante de la cama.

## Corte real, solo después del ensayo

- Confirmar que **todos** los móviles sincronizaron al servidor anterior y que no quedan colas locales bloqueadas. Conciliar `pendientes_rce` del backend viejo por ID y paciente: algunas entradas pueden persistir en esa cola aun cuando RCE ya las tiene. No reenviarlas ni repetir efectos de cama. Conservar copia inalterada de ambos libros y del script original.
- Abrir una ventana de corte sin registros nuevos en Kaptus viejo. Repetir la migración por lotes con las filas añadidas desde el ensayo y ejecutar la conciliación sobre el origen ya detenido. Nunca copiar la cola `pendientes_rce` como si fueran controles nuevos: puede repetir efectos sobre camas; resolverla en el enlace antiguo.
- Configurar en el RCE el token interno `KAPTUS_SERVIDOR_TOKEN` y `KAPTUS_ENLACE_ACTIVO=TRUE` tras verificar el enlace de prueba. Crear un despliegue `/exec` nuevo del RCE y distribuir en privado su URL y llave de PWA. No publicar ni fusionar la PWA móvil hasta comprobar ese despliegue. No cerrar ni borrar el backend viejo durante la observación.
- Verificar conteos del origen/destino, login con PIN antiguo, registro de control, lectura en otro dispositivo, historial, extubación y cama activa correcta. Si falla, volver a configurar dispositivos hacia el servidor viejo; antes de escribir en ambos lados, conciliar lo anotado durante la prueba para evitar bifurcaciones.

## Límites observables

- La proyección histórica a `KAPTUS_CONTROLES`/`KAPTUS_EVENTOS` usa un subconjunto de campos y eventos; el JSON original completo permanece en `KN_*`. Episodios sin `PATIENT_ID` comprobable todavía requieren vínculo manual para verse bajo un paciente RCE.
- `referencia` conserva bloques cifrados; descifrarlos requiere la contraseña original de la estación. No se traslada texto de identidad a hojas clínicas.
- La auditoría vieja permanece en el respaldo del servidor antiguo. No se copian secretos ni logs de auditoría por esta rutina. Antes de apagar ese servidor, definir custodia del respaldo.
- El backend sigue siendo Google Apps Script y Sheets; se unifica el proyecto y libro, no se cambia a una base de datos independiente.
