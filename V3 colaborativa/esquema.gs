/**
 * ============================================================
 *  esquema.gs — FUENTE ÚNICA DE VERDAD del modelo de datos
 *  RCE-KINE v2 · Google Apps Script + Google Sheets
 * ------------------------------------------------------------
 *  Traducción de ESQUEMA.md. Aquí se define CADA hoja y CADA
 *  columna UNA sola vez. De aquí se derivan:
 *    · COL.<HOJA>.<CAMPO>  → índice 1-based
 *    · TOTAL_COLS.<HOJA>   → nº de columnas
 *    · SH.<HOJA>           → nombre de la hoja
 *    · FILA_DATOS.<HOJA>   → primera fila de datos
 *  REGLA DE ORO: prohibido hardcodear índices/totales en otro
 *  archivo. Si cambia una columna, se cambia SOLO acá.
 * ============================================================
 */

// Tipos válidos: 'texto','entero','decimal','bool','fecha','ts','uuid','email','json'
// Los siguientes se fuerzan a formato de celda texto '@' (evita que Sheets
// reinterprete fechas ISO, RUT/códigos, IDs o JSON como número/fecha).
const _TIPOS_TEXTO = ['texto', 'fecha', 'ts', 'uuid', 'email', 'json'];

// ── Columnas de EVOLUCIONES (195). Se reutilizan en EVOLUCIONES_ARCHIVO. ──
const _COLS_EVOLUCIONES = [
  // A. Metadatos e identidad
  ['ID_EVOLUCION','texto'],['ID_CAMA','texto'],['PATIENT_ID','uuid'],['COD_PACIENTE','texto'],
  ['TURNO_KEY','texto'],['FECHA','fecha'],['TURNO','texto'],['ES_INGRESO','bool'],
  ['ES_REINGRESO','bool'],['TIMESTAMP','ts'],['AUTOR_EMAIL','email'],['DIA_ESTADIA','entero'],
  ['DIAS_VM','entero'],['DIAS_VA','entero'],
  // B. Identificación del paciente (snapshot del turno)
  ['PAC_NOMBRE','texto'],['PAC_COD','texto'],['PAC_EDAD','entero'],['PAC_SEXO','texto'],
  ['PAC_TALLA','decimal'],['PAC_PESO_IDEAL','decimal'],['PAC_BARTHEL','entero'],['PAC_ECF','texto'],
  ['PAC_DIAGNOSTICO','texto'],['PAC_DIAG_REM','texto'],['PAC_AISLAMIENTO','bool'],
  ['PAC_AISL_MICRO','texto'],['PAC_AISL_LISTA','json'],
  // C. Fase clínica
  ['FASE_JSON','json'],
  // D. Sedación y conciencia
  ['SED_TIPO','texto'],['SED_SAS','texto'],['SED_S5Q','texto'],['SED_COOPERACION','texto'],
  ['SED_CAM_ICU','texto'],['SED_GCS_O','entero'],['SED_GCS_V','entero'],['SED_GCS_M','entero'],
  ['SED_GCS_TOT','entero'],['SED_BNM','bool'],
  // E. Hemodinamia
  ['HEMO_ESTADO','texto'],['HEMO_DVA','texto'],['HEMO_MULTI_DVA','bool'],['HEMO_NUM_DVA','entero'],
  ['HEMO_TENDENCIA','bool'],['HEMO_TEND_TIPO','texto'],
  // F. Examen físico
  ['EX_MP','texto'],['EX_RUIDOS','texto'],['EX_RUIDOS_LOC','texto'],
  // G. Vía aérea — configuración
  ['VENT_VIA_AEREA','texto'],['VA_EXTERNO','bool'],['VA_EXTERNO_DIAS','entero'],['VENT_TOT_NUM','texto'],
  ['VENT_TOT_CM','texto'],['TOT_FIJACION','texto'],['VENT_TQT_TIPO','texto'],['VENT_TQT_CALIBRE','texto'],
  ['FECHA_INICIO_TQT','fecha'],['VENT_SOPORTE','texto'],['VENT_MODO','texto'],['VENT_ADAPTADO','texto'],
  ['VENT_H_ACTIVA','bool'],
  // H. Contadores por episodio
  ['DIAS_VM_PREVIOS','entero'],['FECHA_INICIO_VM','fecha'],['DIAS_VNI_PREVIOS','entero'],
  ['FECHA_INICIO_VNI','fecha'],['N_REINTUB','entero'],
  // I. Ventilatorio — parámetros
  ['VENT_VT','decimal'],['VENT_FR','decimal'],['VENT_PEEP','decimal'],['VENT_PMAX','decimal'],
  ['VENT_PMEDIA','decimal'],['VENT_PPL','decimal'],['VENT_AUTOPEEP','decimal'],['VENT_PINSP','decimal'],
  ['VENT_PS','decimal'],['VENT_IPAP','decimal'],['VENT_EPAP','decimal'],['VENT_IPAP_MIN','decimal'],
  ['VENT_IPAP_MAX','decimal'],['VENT_VT_ASEG','decimal'],['VENT_FLUJO','decimal'],['VENT_TI','decimal'],
  ['VENT_FIO2','decimal'],['VENT_SPO2','decimal'],['VENT_TEMP','decimal'],['VENT_LITROS','decimal'],
  ['VENT_PMUSC','decimal'],['VENT_P01','decimal'],['VENT_DPOCC','decimal'],['VENT_RISETIME','decimal'],
  ['VENT_CAB_RSS','texto'],['VENT_CAB_RSS_DESC','texto'],
  // J. Valores calculados (derivados)
  ['CALC_ML_KG','texto'],['CALC_VOL_MIN','texto'],['CALC_IE','texto'],['CALC_DP','texto'],
  ['CALC_CESR','texto'],['CALC_TOBIN','texto'],['CALC_IROX','texto'],
  // K. KTM / rehabilitación
  ['KTM_REALIZADA','bool'],['KTM_SUSPENDIDA','bool'],['KTM_NO_REALIZADA','bool'],['KTM_NO_RAZON','texto'],
  ['KTM_NO_COMENTARIO','texto'],['KTM_CONTRA_TIPO','texto'],['KTM_CONTRA_CAT','texto'],
  ['KTM_CONTRA_RAZON','texto'],['KTM_CONTRA_MANUAL','texto'],['KTM_NIVEL_KTR','texto'],
  ['KTM_ASISTENCIA','texto'],['KTM_TIEMPO_MIN','entero'],['KTM_ALERTA','bool'],['KTM_ALERTA_CAT','texto'],
  ['KTM_ALERTA_RAZ','texto'],['KTM_UMA','texto'],['KTM_IMT','bool'],['KTM_IMT_FREQ','texto'],
  ['KTM_IMT_INT','texto'],['KTM_IMT_T','texto'],['KTM_IMT_DES','texto'],
  // L. Terapia respiratoria
  ['RESP_KTR_CANT','entero'],['RESP_SIN_KTR','bool'],['RESP_SOF','bool'],['RESP_SNF','bool'],
  ['RESP_SET','bool'],['RESP_ATOS','bool'],['RESP_INHALO','bool'],['RESP_SECR_QTY','texto'],
  ['RESP_SECR_CAR','texto'],['RESP_SECR_REOL','texto'],['RESP_CULT_FECHAS','texto'],['RESP_CULT_OBJ','texto'],
  // M. Posicionamiento
  ['RESP_POS_SED','bool'],['RESP_POS_DCLD','bool'],['RESP_POS_DCLI','bool'],['RESP_POS_PRONO','bool'],
  ['RESP_POS_SUPINO','bool'],['RESP_POS_LIBRE','texto'],['RESP_PRONO_TS','texto'],['RESP_SUPINO_TS','texto'],
  ['RESP_PRONO_HORA','texto'],['RESP_SUPINO_HORA','texto'],
  // N. PVE
  ['PVE_RESULTADO','texto'],['PVE_FR_MOTIVOS','json'],['PVE_SC_RAZON','texto'],['PVE_VAL','texto'],
  // O. Extubación (EXT_*)
  ['EXT_OCURRIO','bool'],['EXT_HORA','texto'],['EXT_TS','json'],['EXT_TIPO','texto'],['EXT_MOTIVO','texto'],
  ['EXT_POST_DET','texto'],['EXT_REINTUB','bool'],['EXT_REINTUB_RAZ','texto'],['EXT_PE_VA','texto'],
  ['EXT_PE_SOP','texto'],['EXT_PE_MODO','texto'],
  // P. Decanulación
  ['DECAN_OCURRIO','bool'],['DECAN_HORA','texto'],['DECAN_TIPO','texto'],['DECAN_QUEDA_DISP','texto'],['DECAN_QUEDA_FLUJO','texto'],
  ['DECAN_QUEDA_SPO2','texto'],['DECAN_DET','texto'],['DECAN_RECANUL','bool'],
  // Q. Estado final de vía aérea
  ['VENT_VIA_AEREA_FINAL','texto'],['VENT_SOPORTE_FINAL','texto'],['VENT_MODO_FINAL','texto'],
  // R. AET
  ['AET_ACTIVA','bool'],['AET_NIVEL','texto'],
  // S. Muestras microbiológicas
  ['MUE_REALIZADAS','bool'],['MUE_TIPOS_JSON','json'],['MUE_RESULTADOS_JSON','json'],['EX_CULT_RESULTADO','texto'],
  // T. Evaluación funcional por turno (reemplaza EGR_*)
  ['EVAL_FECHA','fecha'],['EVAL_T_REALIZAR','bool'],['EVAL_NIVEL_MOTOR','texto'],['EVAL_T_MRC','entero'],
  ['EVAL_T_DINAMO','decimal'],['EVAL_T_FSS','entero'],['EVAL_T_PIM','decimal'],['EVAL_T_PEM','decimal'],
  ['EVAL_T_FEM','decimal'],['EVAL_T_GROSOR','decimal'],['EVAL_T_HALLAZGOS','texto'],['EVAL_T_PMANT_VA','texto'],
  // U. Test de apnea y test de azul (BDT) — repetibles
  ['APNEA_JSON','json'],['APNEA_ULTIMO','texto'],['BDT_JSON','json'],['BDT_ULTIMO','texto'],
  // V. Procedimientos
  ['PROC_JSON','json'],['PROC_RESUMEN','texto'],['PROC_CANTIDAD','entero'],
  // W. Planes, firma y generado
  ['PLAN_PLANES','texto'],['PLAN_NOTA_TURNO','texto'],['PLAN_FIRMA_KINE','texto'],['TEXTO_GENERADO','texto'],
  // Editor de texto (opción A): TEXTO_GENERADO guarda lo que quedó en pantalla
  // (oficial, editable); TEXTO_AUTO conserva la salida del motor para
  // trazabilidad y refinamiento; TEXTO_MANUAL marca si hubo edición a mano.
  ['TEXTO_AUTO','texto'],['TEXTO_MANUAL','bool'],
  // X. Extensiones post-congelamiento (SIEMPRE al final — nunca insertar al medio,
  // para no desplazar los índices de datos ya escritos).
  ['REINTUB_HORA','texto'],   // hora de la reintubación (independiente de EXT_HORA, que es la de extubación)
  ['INTUB_OCURRIO','bool'],   // intubación NUEVA este turno (paciente sin historial de VM)
  ['INTUB_HORA','texto'],     // hora de la intubación
  ['INTUB_DET','texto'],      // contexto / motivo de la intubación
  // — Contraste documentos unidad (S1–S13, jul-2026) —
  ['REINTUB_SOP_PREV','texto'],   // S3: soporte previo a la reintubación (informe: dispositivos previos)
  ['EVAL_T_CUAD_D','decimal'],['EVAL_T_CUAD_I','decimal'],   // S4: grosor cuádriceps mm der/izq (ecografía)
  ['EVAL_T_HECKMATT','texto'],                                // S4: índice de Heckmatt I-IV
  ['EVAL_T_FED_D','decimal'],['EVAL_T_FED_I','decimal'],      // S4: fracción de engrosamiento diafragmático % (>30% predice éxito weaning)
  ['EVAL_T_EXC_D','decimal'],['EVAL_T_EXC_I','decimal'],      // S4: excursión diafragmática cm (>1.1 predice éxito)
  ['PAC_CHARLSON','entero'],['PAC_INGRESO_TIPO','texto'],     // S5: índice de Charlson; Electivo/Urgencia (hoja RHB)
  ['EXT_VISAGE','entero'],['EXT_SCORE_VA','entero'],          // S7: VISAGE (≥3 éxito) y Score cuidados de VA (<6 adecuado) — neuro
  ['LAB_PH','decimal'],['LAB_PACO2','decimal'],['LAB_PAO2','decimal'],['LAB_HCO3','decimal'],['LAB_LACTATO','decimal'],['LAB_PAFI','decimal'], // S8: GSA
  // HEMO_FC: categórico (Eucárdico/Taquicárdico/Bradicárdico), ya no numérico.
  // HEMO_PA: «PAS/PAD (PAM)» del control del celular (25-nov-2026, RCE by Kaptus); estuvo sin uso
  // desde la v2 y se conservó la posición. HEMO_PAM solo se pide si HEMO_META_PAM está marcado (S9).
  ['HEMO_FC','texto'],['HEMO_PA','texto'],['HEMO_PAM','entero'],['HEMO_PIC','entero'],['HEMO_PPC','entero'],
  ['KTM_BORG','texto'],                                       // S12: percepción de esfuerzo (Borg 0-10)
  ['MUE_HORA_TOMA','texto'],['MUE_CON_ATB','bool'],           // S13: orden CCAET (hora de toma, con antibiótico)
  ['VENT_FECHA_FILTRO','texto'],['VENT_FECHA_SONDA','texto'], // S11: mantención circuito cerrado (persisten turno a turno)
  // — FSS-ICU por ítem, MRC por movimiento y CPAx (opcionales, jul-2026) —
  ['EVAL_FSS_IT1','entero'],['EVAL_FSS_IT2','entero'],['EVAL_FSS_IT3','entero'],['EVAL_FSS_IT4','entero'],['EVAL_FSS_IT5','entero'],
  //   FSS ítems 0-7: girar en cama / supino→sedente / sedente borde / sedente→bípedo / marcha
  ['EVAL_MRC_D1','entero'],['EVAL_MRC_D2','entero'],['EVAL_MRC_D3','entero'],['EVAL_MRC_D4','entero'],['EVAL_MRC_D5','entero'],['EVAL_MRC_D6','entero'],
  ['EVAL_MRC_I1','entero'],['EVAL_MRC_I2','entero'],['EVAL_MRC_I3','entero'],['EVAL_MRC_I4','entero'],['EVAL_MRC_I5','entero'],['EVAL_MRC_I6','entero'],
  //   MRC 0-5 por movimiento (D=derecho, I=izquierdo): 1 abducción hombro, 2 flexión codo,
  //   3 extensión muñeca, 4 flexión cadera, 5 extensión rodilla, 6 dorsiflexión tobillo
  ['CPAX_IT1','entero'],['CPAX_IT2','entero'],['CPAX_IT3','entero'],['CPAX_IT4','entero'],['CPAX_IT5','entero'],
  ['CPAX_IT6','entero'],['CPAX_IT7','entero'],['CPAX_IT8','entero'],['CPAX_IT9','entero'],['CPAX_IT10','entero'],
  //   CPAx 0-5: 1 respiratorio, 2 tos, 3 movilidad en cama, 4 supino→sedente, 5 equilibrio sedente,
  //   6 equilibrio bípedo, 7 sedente→bípedo, 8 transferencia cama→sillón, 9 marcha en el lugar, 10 prensión
  ['CPAX_TOTAL','entero'],    // 0-50; solo se guarda con los 10 ítems completos
  // — Refactor por módulos (jul-2026): auscultación múltiple, insumos, reintubación
  //   con parámetros, deglución, UPOT/test de apnea —
  ['EX_RUIDOS_JSON','json'],      // ruidos agregados adicionales [{tipo,loc},...]
  ['FILTRO_TIPO','texto'],        // HME / HEPA
  ['REINTUB_TOT_N','texto'],['REINTUB_TOT_CM','texto'],['REINTUB_MODO','texto'],['REINTUB_PARAMS','texto'],
  ['EVAL_DEGLUCION','texto'],     // valoración cualitativa de la deglución
  ['APNEA_TEST','texto'],         // test de apnea del turno (Positivo/Negativo) → histórico APNEA_JSON
  ['UPOT_ACTIVO','bool'],['UPOT_MEDIDAS','bool'],  // seguimiento UPOT + medidas de protección de órganos
  // — Ingreso/cooperación, intubación secuencial y cambio de tubo reversible (jul-2026) —
  ['INTUB_SOP_PREVIO','texto'],  // soporte respiratorio previo a la intubación (Ambiente/Naricera-NRC/CNAF/VNI)
  ['TOT_CAMBIO','bool'],         // cambio de tubo este turno (checkbox reversible; cuenta como procedimiento)
  ['DISP_HME_FECHA','texto'],    // dispositivos circuito VM: HME instalado (se cambia en su día 2, por fecha)
  ['DISP_HEPA_FECHA','texto'],   // HEPA instalado (se cambia en su día 3)
  ['DISP_HUMID_FECHA','texto'],  // humidificación activa: fecha de inicio (no vence)
  // DUPLICADO HISTÓRICO: VENT_IPAP_MAX ya existe en la posición 78; esta columna
  // quedó duplicada al agregarse de nuevo en la cola. NO se puede eliminar (las
  // posiciones son fijas: borrarla desalinearía todas las columnas siguientes),
  // así que se renombra a legacy y deja de usarse. El dato vive en la pos. 78.
  ['LEGACY_IPAP_MAX_DUP','decimal'],
  ['TOT_CAMBIO_MOTIVO','texto'], // motivo del cambio de tubo (cuff disfuncional / roto / resistencia / otro)
  ['TQT_CAMBIO','bool'],         // cambio de cánula de TQT este turno (checkbox reversible)
  ['TQT_CAMBIO_MOTIVO','texto'], // motivo del cambio de cánula
  ['TQT_OCURRIO','bool'],        // traqueostomía INSTALADA este turno (evento 🔪)
  ['TQT_HORA','texto'],          // hora del procedimiento
  ['TQT_TECNICA','texto'],       // Percutánea | Quirúrgica
  ['TQT_DET','texto'],           // detalle: operador, complicaciones…
  ['BARTHEL_JSON','json'],       // ítems de la calculadora de Barthel (10 valores)
  ['CHARLSON_JSON','json'],      // ítems de la calculadora de Charlson {it:[índices], edad:bool}
  ['CAT_KINE','entero'],         // LEGACY: categorización K1–K4 (reemplazada por CAT_RESP/MOTOR; ya no se escribe)
  ['CAT_RESP_PJE','entero'],     // categorización respiratoria SOCHIMI (n variables × 1-3 pts según CAT_MATRICES)
  ['CAT_MOTOR_PJE','entero'],    // categorización motora SOCHIMI (n variables × 1-3 pts según CAT_MATRICES)
  ['CAT_RESP_NIVEL','texto'],    // Baja/Media/Alta calculado con la configuración vigente al guardar
  ['CAT_MOTOR_NIVEL','texto'],   // Baja/Media/Alta calculado con la configuración vigente al guardar
  ['KTM_EMS','bool'],            // electroestimulación neuromuscular (terapia física, junto a IMT)
  ['PLAN_PENDIENTES','json'],    // pendientes del turno (chips-recordatorio; NO se replican; van a la entrega)
  ['HEMO_ARRITMIA','bool'],['HEMO_ARRITMIA_TIPO','texto'],  // arritmia (junto a FC) — tipo libre (FA, extrasístoles...)
  ['HEMO_META_PAM','bool'],      // condiciona la captura de HEMO_PAM (sin meta, no se pide)
  // Parámetros de la EMS (terapia física)
  ['KTM_EMS_FREQ','texto'],['KTM_EMS_INT','texto'],['KTM_EMS_PULSO','texto'],
  ['KTM_EMS_T','texto'],['KTM_EMS_GRUPO','texto'],
  // IMS — ICU Mobility Scale 0-10 (reemplaza al hito motor 1-6; EVAL_NIVEL_MOTOR queda legacy)
  ['EVAL_IMS','texto'],
  ['VENT_PAFI','decimal'],  // PaFiO2 (PaO2/FiO2) del turno
  // REM 28 (jul-2026): sesiones individuales y educación
  ['KTM_CANT','entero'],    // N° de sesiones KTM del turno (REM B.4; por defecto 1 si KTM realizada)
  ['EDU_REALIZADA','bool'], // educación a usuario/cuidador/familia (REM B.6; cuenta 1 por turno)
  // Presión de cuff — verificación 1 vez por turno (protocolo de la unidad).
  // Medida del paquete de prevención de NAVM: bajo el mínimo hay microaspiración
  // de secreciones subglóticas; sobre el máximo, isquemia de la mucosa traqueal
  // (IDSA: 20-30 cmH2O). Estado en un toque; el valor solo se pide si hubo ajuste.
  ['VENT_CUFF_EST','texto'],     // '' | 'rango' | 'ajuste' | 'desinflado'
  ['VENT_CUFF_CMH2O','decimal'], // valor encontrado (solo cuando EST='ajuste'),
  // ── v4.2 (jul-2026) — SIEMPRE AL FINAL ──
  // Razón por la que NO se realizó PVE (detalle libre; la categoría va en PVE_SC_RAZON)
  ['PVE_SC_DET','texto'],
  // Gases arteriales del turno (bloque opcional, se despliega con GSA_TOMADA)
  ['GSA_TOMADA','bool'],['GSA_HORA','texto'],['GSA_PH','decimal'],['GSA_PAO2','decimal'],
  ['GSA_PACO2','decimal'],['GSA_HCO3','decimal'],['GSA_EB','decimal'],['GSA_LACTATO','decimal'],
  ['GSA_SAO2','decimal'],['GSA_FIO2','decimal'],['GSA_INTERP','texto'],
  // Desvinculación de VM del paciente traqueostomizado (ventana del turno)
  ['DESVINC_OCURRIO','bool'],['DESVINC_HORA','texto'],['DESVINC_A','texto'],
  ['DESVINC_RECONEXION','bool'],['DESVINC_HORA_RECON','texto'],['DESVINC_HORAS','decimal'],
  ['DESVINC_MOTIVO','texto'],['DESVINC_DET','texto'],
  // Uso de válvula de fonación como intervención de rehabilitación (VA = TQT)
  ['VFON_USADA','bool'],['VFON_MIN','entero'],['VFON_TOL','texto'],['VFON_DET','texto'],
  // ── v4.3 · Estado PREVIO → evento → estado POSTERIOR (cambios de vía aérea) ──
  // El estado previo vive en las columnas VENT_* del turno (no se pisa); aquí
  // queda cómo terminó el paciente tras la intubación / traqueostomía.
  ['INTUB_VA_PREVIA','texto'],['INTUB_MODO_PREVIO','texto'],
  ['INTUB_VA_POST','texto'],['INTUB_SOP_POST','texto'],['INTUB_MODO_POST','texto'],
  ['INTUB_TOT_N','texto'],['INTUB_TOT_CM','texto'],['INTUB_VT','decimal'],['INTUB_FR','decimal'],
  ['INTUB_PEEP','decimal'],['INTUB_FIO2','decimal'],['INTUB_SPO2','decimal'],
  ['TQT_SOP_POST','texto'],['TQT_MODO_POST','texto'],['TQT_PARAMS','texto'],
  // Parámetros ventilatorios COMPLETOS del estado posterior a la intubación
  // (el panel «Queda con» genera el mismo módulo que el bloque del turno)
  ['INTUB_PMAX','decimal'],['INTUB_PPL','decimal'],['INTUB_PMEDIA','decimal'],
  ['INTUB_AUTOPEEP','decimal'],['INTUB_PS','decimal'],['INTUB_PINSP','decimal'],
  ['INTUB_FLUJO','decimal'],['INTUB_TI','decimal'],['INTUB_PAFI','decimal'],
  // Eventos del turno NO derivables (no se arrastran; van a la entrega)
  ['PROC_IMAGEN','bool'],['PROC_PABELLON','bool'],['PROC_ASIST_MED','bool'],
  ['PROC_RCP','bool'],['PROC_RCP_CICLOS','entero'],['PROC_RCP_HORA','texto'],['PROC_RCP_DET','texto'],
  // v4.5 — el módulo ventilatorio completo también en reintubación y TQT
  // (misma regla: el estado previo vive en VENT_*, el posterior aquí)
  ['REINTUB_SOP_POST','texto'],
  ['REINTUB_VT','decimal'],['REINTUB_FR','decimal'],['REINTUB_PEEP','decimal'],['REINTUB_FIO2','decimal'],
  ['REINTUB_SPO2','decimal'],['REINTUB_PMAX','decimal'],['REINTUB_PPL','decimal'],['REINTUB_AUTOPEEP','decimal'],
  ['REINTUB_PS','decimal'],['REINTUB_PAFI','decimal'],
  ['TQT_VT','decimal'],['TQT_FR','decimal'],['TQT_PEEP','decimal'],['TQT_FIO2','decimal'],
  ['TQT_SPO2','decimal'],['TQT_PMAX','decimal'],['TQT_PPL','decimal'],['TQT_PS','decimal'],['TQT_PAFI','decimal'],
  // v5.23 (ago-2026) — trazabilidad del motor de texto. De qué BLOQUE salió cada
  // línea de TEXTO_AUTO (JSON: ["enc","fase","ppres",…], alineado 1:1 con las
  // líneas). Es INVISIBLE para el equipo: no cambia el texto ni la pantalla.
  // Insumo para medir qué bloques conserva cada colega al editar a mano y, más
  // adelante, ofrecerle una evolución a su medida («Mi estilo»).
  // SIEMPRE AL FINAL.
  ['TEXTO_BLOQUES','texto'],
  // La POSICIÓN (RESP_POS_PRONO/SUPINO) dice cómo está el paciente; estas dos
  // dicen que el cambio se hizo ESTE turno y son las únicas que registran el
  // procedimiento. Antes bastaba con marcar la posición y cada turno sumaba una
  // pronación nueva (reporte de Diego, ago-2026). SIEMPRE AL FINAL.
  ['RESP_PRONO_EVENTO','bool'],['RESP_SUPINO_EVENTO','bool'],
  // Ciclo de prono con FECHA REAL: puede durar varios días, así que la hora
  // sola no basta. Se sellan al guardar (fecha efectiva del turno + la hora
  // escrita) y PRONO_HORAS cierra el ciclo en la evolución que supina.
  // SIEMPRE AL FINAL.
  ['PRONO_INICIO_TS','texto'],['SUPINO_TS','texto'],['PRONO_HORAS','decimal'],
  // DÍAS DE VNI del turno (ago-2026). Faltaba: la VM tenía su contador
  // calculado y CONGELADO por el servidor, pero la VNI se recalculaba en el
  // cliente exigiendo que la cama estuviera en VNI en ESE momento — así que
  // al cambiar de soporte el número se caía, y se contaban «días de VNI» a
  // pacientes que solo tenían mascarilla (la detección miraba la interfaz de
  // vía aérea, no el soporte). Ahora es simétrico con DIAS_VM.
  // SIEMPRE AL FINAL.
  ['DIAS_VNI','entero'],
  // SUCCIÓN NASOTRAQUEAL (ago-2026, pedido de Manuel). Cuarta técnica de
  // permeabilización junto a SOF, SNF y SET. Es la del paciente SIN vía aérea
  // artificial — la sonda entra por la nariz y pasa la glotis; con TOT o TQT
  // no existe, ahí la succión es endotraqueal. El formulario la esconde
  // cuando la vía aérea es invasiva, espejo de lo que ya hace SET al revés.
  // SIEMPRE AL FINAL.
  ['RESP_SNT','bool'],
  // SEDACIÓN: el SAS que TIENE el paciente y el que se PERSIGUE (ago-2026).
  // `SED_SAS` pasa a ser oficialmente el ACTUAL —es como ya lo leían las
  // cuatro decisiones automáticas del formulario, así que ningún registro
  // viejo cambia de comportamiento— y la meta viaja aparte. ⚠️ Los registros
  // anteriores a esta versión traen UN número que el equipo llenó de forma
  // dispar (a veces la meta, a veces el actual): son ambiguos por origen y NO
  // se recalculan. Ver PRD_SAS_REAL.md.
  ['SED_SAS_META','texto'],
  // Sedación que NO es profunda (vigil / control de agitación). Existe para
  // que anotarla no cuente como volver a sedación profunda y borre la fecha
  // de suspensión, que es el antes y el después para evaluar la respuesta a
  // la suspensión de hipnóticos y para interpretar el GCS.
  ['SED_VIGIL','bool'],
  // Qué sedantes están puestos (JSON). Cuáles, no cuánto: las dosis viven en
  // la ficha médica.
  ['SED_FARMACOS','texto'],
  // — Neuromonitoreo invasivo (ago-2026, pedido de Manuel desde el turno) —
  // Los dispositivos son ESTADO del paciente, no un evento del turno: se
  // replican del turno anterior como la vía aérea. PIC y PPC (que ya existían
  // en la familia HEMO_) solo se piden cuando hay captor instalado.
  ['NEURO_DVE','bool'],           // derivación ventricular externa instalada
  ['NEURO_DVE_ALTURA','decimal'], // altura de la DVE en cmH2O (solo con DVE)
  ['NEURO_PIC_CAPTOR','bool'],    // captor de PIC: habilita PIC y PPC
  // 📌 Anotaciones del turno (v5.97, Diego 5-sep-2026): hechos SIN estadística
  // que sí se narran en la evolución — JSON [{t:texto, h:hora opcional}].
  // Complementa al «Otro» del ➕ (que solo deja hito) desde el formulario.
  // — SIEMPRE AL FINAL
  ['ANOTACIONES_JSON','json'],
  // PVE superada SIN extubación (tanda 2a, sep-2026, PRD_PVE_SUPERADA_SIN_EXTUBAR):
  // la prueba se superó y el paciente igual quedó en VM, con su razón. — AL FINAL
  ['PVE_SUP_SIN_EXT','bool'],['PVE_SUP_SIN_EXT_RAZ','texto']
];

// ── Definición de todas las hojas ──────────────────────────
const ESQUEMA = {
  CONFIG: { headerRows: 1, cols: [
    ['CLAVE','texto'],['VALOR','texto'],
  ]},
  CATALOGOS: { headerRows: 1, cols: [
    ['TIPO','texto'],['VALOR','texto'],['ORDEN','entero'],['ACTIVO','bool'],
  ]},
  // Matrices de categorización SOCHIMI, editables por la coordinación sin tocar
  // código (como las fases): qué variables componen cada matriz y sus cortes.
  // VARIABLE debe ser un id de la librería del cliente (_CAT_VARS). UMBRAL_2/3 =
  // cortes de 2 y 3 pts en variables numéricas (vacío = default; DINAMO usa 'H/M').
  CAT_MATRICES: { headerRows: 1, cols: [
    ['MATRIZ','texto'],['VARIABLE','texto'],['ACTIVA','bool'],
    ['UMBRAL_2','texto'],['UMBRAL_3','texto'],['ORDEN','entero'],
  ]},
  CAMAS_ESTADO: { headerRows: 2, cols: [
    ['ID_CAMA','texto'],['OCUPADA','bool'],['STATUS_CAMA','texto'],['PATIENT_ID','uuid'],['COD_PACIENTE','texto'],
    ['NOMBRE','texto'],['EDAD','entero'],['SEXO','texto'],['TALLA_CM','decimal'],['PESO_IDEAL_KG','decimal'],
    ['BARTHEL','entero'],['ECF','texto'],['DIAGNOSTICO','texto'],['DIAG_REM','texto'],['AISLAMIENTO','bool'],
    ['AISL_MICRO','texto'],['VIA_AEREA','texto'],['TOT_NUMERO','texto'],['TOT_CM_LABIO','texto'],['TQT_TIPO','texto'],
    ['SOPORTE','texto'],['MODO','texto'],['FECHA_INGRESO','fecha'],['FECHA_INICIO_VA','fecha'],
    ['FECHA_INICIO_SOPORTE','fecha'],['FASE_JSON','json'],['KTM_NIVEL','texto'],['KTM_SUSP','bool'],
    ['FIRMA_KINE','texto'],['AUTOR_EMAIL','email'],['TEXTO_EVO_DIA','texto'],['TEXTO_EVO_NOCHE','texto'],
    ['ULTIMO_TURNO_KEY','texto'],['TIMELINE_JSON','json'],['KTR_DIA','entero'],['KTM_DIA','texto'],
    ['PROC_DIA','texto'],['FIRMA_DIA','texto'],['KEY_DIA','texto'],['KTR_NOCHE','entero'],['PROC_NOCHE','texto'],
    ['FIRMA_NOCHE','texto'],['KEY_NOCHE','texto'],
    ['CHARLSON','entero'],['INGRESO_TIPO','texto'],  // S5 (persisten con el episodio, se cargan al abrir)
    ['CAT_KINE','entero'],  // LEGACY: categorización K1–K4 (ya no se escribe)
    ['CAT_RESP_PJE','entero'],['CAT_MOTOR_PJE','entero'],  // categorización SOCHIMI del último turno (badges R/M en la grilla)
    ['CAT_RESP_NIVEL','texto'],['CAT_MOTOR_NIVEL','texto'],  // nivel Baja/Media/Alta según la config vigente al guardar
    // Últimas evaluaciones del episodio (arrastre para la matriz motora + badges de la grilla)
    ['ULT_COOP','texto'],['ULT_MRC','entero'],['ULT_MRC_FECHA','texto'],
    ['ULT_FSS','entero'],['ULT_FSS_FECHA','texto'],['ULT_DINAMO','decimal'],
    // Dispositivos de circuito VM: fecha de instalación (estado del EPISODIO, no del
    // turno — el panel arrastra desde aquí para que la fecha visualizada no las pise)
    ['DISP_HME_FECHA','texto'],['DISP_HEPA_FECHA','texto'],
    ['DISP_TC_FECHA','texto'],['DISP_HUMID_FECHA','texto'],
    // PVE acumulados del episodio {turnoKey: 'superada'|'frustra'} — la clase de
    // weaning (Boles 2007: difícil/prolongado) se deriva al mostrar, nunca se guarda
    ['WEAN_PVE_JSON','json'],
    // Tamizaje de candidato a PVE con los parámetros del último turno guardado
    // (FiO2≤50, PEEP≤8, SpO2≥90, hemodinamia estable sin DVA altas, sin BNM)
    ['WEAN_CAND_PVE','bool'],
    // Identidad de PERSONA (jul-2026, autorizado uso interno): habilita
    // detección de reingresos y el cruce con la estadística médica. NUNCA
    // sale en REM, tablero ni exportaciones anonimizadas.
    ['RUT','texto'],
    // Reloj de dispositivos (jul-2026): las fechas ya existen arriba
    // (DISP_HME/HEPA/TC/HUMID_FECHA); aquí solo la confirmación de la
    // instalación asumida al conectar a VM (chip «Aceptar» del panel).
    ['DISP_CONFIRMADO','bool'],
    // APACHE II al ingreso (jul-2026, decisión de Diego): lo calcula el médico
    // y el kine lo COPIA de la evolución médica. Opcional (0-71); si no se pudo
    // anotar antes, el egreso lo vuelve a ofrecer. Ajuste por gravedad: hallazgo
    // de M. Fuentes (OR 1,94 por cada 5 puntos). SIEMPRE AL FINAL de la lista.
    ['APACHE2','entero'],
    ['TQT_CALIBRE','texto'],  // calibre de la cánula vigente (v4.6)
    // MOMENTO real del episodio (ago-2026) como 'yyyy-MM-dd HH:mm': el número
    // visible («Día X», días de VM) cuenta BLOQUES DE 24 h desde aquí — un
    // paciente que llegó hace dos horas debe decir Día 0, no Día 1. Va aparte
    // de FECHA_INGRESO porque esa es la fecha del TURNO (la noche del 31
    // pertenece al turno del 31 aunque el reloj marque el 1). Vacío = conteo
    // por días calendario, como antes.  — SIEMPRE AL FINAL
    ['TS_INGRESO','texto'],['TS_INICIO_VA','texto'],['TS_INICIO_SOPORTE','texto'],
    // Correcciones hechas desde el modo Coordinación (ago-2026): JSON con una
    // entrada por corrección {c:campo, a:antes, n:nuevo, f:firma, ts:momento}.
    // Sirve para DOS cosas a la vez: el sello visible en la ficha, y la MARCA
    // DE ARRASTRE — un campo que figura aquí ya no lo pisa el guardado del
    // turno (decisión de Manuel, 18-ago: «normalmente no se modifica, así que
    // no debería poder modificarla»).  — SIEMPRE AL FINAL
    ['CORRECCIONES_JSON','json'],
    // 🫁 Pimometría pendiente (v5.93, Diego 5-sep-2026): la campana necesita
    // saber, MIRANDO SOLO LA CAMA, la última presión de soporte guardada y si
    // la Pimáx ya se midió en el episodio. Arrastre desde el guardado, como
    // los ULT_* de arriba.  — SIEMPRE AL FINAL
    ['ULT_PS','decimal'],['ULT_PIM','decimal'],['ULT_PIM_FECHA','texto'],
    // 🗂️ Rama episodio/turno (11-sep-2026, Diego): «ocupamos el valor del
    // colega pero debemos saber quién firmó». La firma es PROCEDENCIA, no
    // propiedad: dice de dónde salió el dato, no quién puede usarlo. — AL FINAL
    ['ULT_MRC_FIRMA','texto'],['ULT_FSS_FIRMA','texto'],['ULT_PIM_FIRMA','texto'],
    // Estado del EPISODIO que hasta aquí solo vivía en la fila del turno y se
    // heredaba en ámbar cada 12 h (Diego: «durante esa hospitalización se
    // adecuó», no es del turno). Se leen de aquí; no se heredan. — AL FINAL
    ['AET_ACTIVA','bool'],['AET_NIVEL','texto'],['AET_FECHA','texto'],
    ['UPOT_ACTIVO','bool'],['UPOT_MEDIDAS','texto'],['UPOT_FECHA','texto'],
    // 🔧 Lista de ventiladores por cama (sep-2026, Diego: «las dos puertas
    // escriben»). Las fechas de filtro DISP_TC/HEPA/HME_FECHA de arriba se
    // escriben desde la evolución Y desde la pestaña Ventiladores. Aquí queda
    // QUIÉN y CUÁNDO escribió cada una por última vez:
    //   {"hme":{"ts":"2026-09-14 08:12","f":"MCC","o":"grilla"}, "hepa":{…}, "tc":{…}}
    // Sirve para mostrar la procedencia, y para la regla «manda la ÚLTIMA
    // EDICIÓN» del guardado de la evolución (svc_evoluciones, _dispRespetaEdicion).
    // — SIEMPRE AL FINAL
    ['DISP_EDIT_JSON','json'],
    // 📝 Historia para la entrega (RCE by Kaptus, 22-nov-2026, Diego): el
    // resumen que se copia de ALMA para contar el contexto al entregar. Hasta
    // 600 letras, SIN nombre ni RUT (el servicio los reemplaza antes de
    // guardar). Es del EPISODIO: viaja con los traslados y se borra al egreso.
    // El teléfono la ve en la Entrega y no la guarda. — SIEMPRE AL FINAL
    ['HISTORIA_ENTREGA','texto'],['HISTORIA_FIRMA','texto'],['HISTORIA_FECHA','texto'],
    // 🔁 Vía aérea ida y vuelta con el celular (30-nov-2026, Diego: «la idea de la interacción es un ida y
    // vuelta»): los días de vía aérea artificial ANTES de la UCI (se anotan en el PC y se ven en el celular), y
    // CUÁNDO el RCE cambió por última vez el tubo/cánula (N°, cm, calibre, tipo): con eso el celular sabe si la
    // corrección del PC es más nueva que su último evento de tubo. — SIEMPRE AL FINAL
    ['VA_PREV_DIAS','entero'],['TS_DATOS_VA','texto'],
    // 30-nov-2026 (Diego): metas del paciente (engranaje de la tarjeta, aquí o en el celular). Manda la más nueva.
    ['METAS_JSON','texto'],['TS_METAS','texto'],
    // 1-dic-2026: estado de la vía aérea ANTES de un evento del celular (la evolución de ese turno parte de ahí).
    ['VA_KAPTUS_JSON','texto'],
    // 2-dic-2026 (jefatura, vía Diego): código del paciente del hospital (CP; los NN lo tienen aunque no tengan RUT) y el
    // residente a cargo (R1, R2, R3…). Se piden al ingreso y salen en la Lista de pacientes. Como el RUT: no van a REM ni tablero.
    ['COD_HOSPITAL','texto'],['RESIDENTE','texto'],
  ]},
  EVOLUCIONES:         { headerRows: 3, cols: _COLS_EVOLUCIONES },
  EVOLUCIONES_ARCHIVO: { headerRows: 3, cols: _COLS_EVOLUCIONES },
  PROCEDIMIENTOS: { headerRows: 1, cols: [
    ['ID_PROC','texto'],['ID_EVOLUCION','texto'],['ID_CAMA','texto'],['PATIENT_ID','uuid'],['FECHA','fecha'],
    ['TURNO','texto'],['TIPO_PROC','texto'],['NOMBRE_PROC','texto'],['DESCRIPCION','texto'],
    ['AUTOR_EMAIL','email'],['TIMESTAMP','ts'],
  ]},
  TIMELINE: { headerRows: 1, cols: [
    ['ID_HITO','texto'],['ID_CAMA','texto'],['PATIENT_ID','uuid'],['FECHA','fecha'],['TURNO','texto'],
    ['TIPO','texto'],['TEXTO','texto'],['AUTOR','texto'],['AUTOR_EMAIL','email'],['TIMESTAMP','ts'],
    // 🗂️ Rama episodio/turno (sep-2026): el DETALLE estructurado del evento
    // (hora, tipo, con qué queda, motivo). Hasta aquí el hito era solo TEXTO
    // libre; para que el evento sea fuente de verdad —y no una casilla de la
    // fila del turno que se olvida— necesita sus datos al lado.  — AL FINAL
    ['DATOS_JSON','json'],
  ]},
  // (ENTREGAS_TURNO se define más abajo, junto a AUDIT_LOG. Aquí hubo una
  // segunda copia que la de abajo pisaba en silencio — eliminada ago-2026.)
  ARCHIVO_PACIENTES: { headerRows: 1, cols: [
    ['ID_ARCHIVO','texto'],['PATIENT_ID','uuid'],['CAMA_ORIGEN','texto'],['COD_PACIENTE','texto'],
    ['FECHA_INGRESO','fecha'],['FECHA_EGRESO','fecha'],['DIAS_TOTAL','entero'],['DIAS_VM_TOTAL','entero'],
    ['DIAS_VA_TOTAL','entero'],['NOMBRE','texto'],['EDAD','entero'],['SEXO','texto'],['DIAGNOSTICO','texto'],
    ['DIAG_REM','texto'],['MOTIVO_EGRESO','texto'],['DESTINO_EGRESO','texto'],['KTR_TOTAL','entero'],
    ['TURNOS_VM','entero'],['TURNOS_KTM','entero'],['TURNOS_KTMC','entero'],['EXTUBACION_OK','bool'],
    ['REINTUBACION','bool'],['BARTHEL_INGRESO','entero'],['BARTHEL_EGRESO','entero'],['FSS_EGRESO','entero'],
    ['MRC_SS_EGRESO','entero'],['FIRMA_RESPONSABLE','texto'],['AUTOR_EMAIL','email'],['OBSERVACIONES','texto'],
    ['TIMELINE_JSON','json'],['APNEA_JSON','json'],['BDT_JSON','json'],['FASE_FINAL','texto'],
    // Interpretación de egreso (cortes configurables en CONFIG)
    ['DAUCI','bool'],['MRC_INTERP','texto'],['FSS_INTERP','texto'],['DINAMO_INTERP','texto'],
    ['DINAMO_EGRESO','decimal'],['CPAX_EGRESO','entero'],
    ['RUT','texto'],   // identidad de persona (jul-2026) — reingresos y cruce interno
    ['APACHE2','entero'],  // gravedad al ingreso (0-71) — habilita el ajuste por gravedad del análisis externo
    ['TS_INGRESO','texto'],  // momento real del ingreso (ago-2026) — SIEMPRE AL FINAL
    // Correcciones desde el modo Coordinación — mismo formato que en
    // CAMAS_ESTADO. Aquí importa aún más: los días del archivo están
    // CONGELADOS, así que una corrección de fecha los recalcula.  — AL FINAL
    ['CORRECCIONES_JSON','json'],
    // Instantánea para DESHACER un egreso del mismo día (oct-2026): fila
    // completa de CAMAS_ESTADO antes del alta + ids de las evoluciones
    // archivadas + ID_HITO del egreso. La escribe darAltaPaciente y la lee
    // desegresarPaciente; NUNCA viaja al front ni al log.  — AL FINAL
    ['DESEGRESO_JSON','json'],
  ]},
  // ── Ventiladores de la unidad: inventario vivo + trazabilidad de movimientos ──
  VENTILADORES: { headerRows: 1, cols: [
    ['ID_VM','texto'],['NOMBRE','texto'],['MARCA','texto'],['MODELO','texto'],
    ['NUM_SERIE','texto'],['NUM_INVENTARIO','texto'],['ANIO_ADQ','entero'],
    ['UBIC_TIPO','texto'],       // CAMA | BODEGA | PRESTAMO
    ['UBIC_DETALLE','texto'],    // n° de cama, o unidad externa del préstamo
    ['FECHA_UBICACION','texto'], // desde cuándo está en esa ubicación (ISO)
    ['ESTADO','texto'],          // Operativo | En mantención | Con falla | De baja
    ['ACTIVO','bool'],['OBS','texto'],['TIMESTAMP','ts'],
    ['FECHA_MANT','texto'],      // última mantención (ISO)
    ['FECHA_MANT_PROX','texto'], // próxima mantención programada (ISO)
    // CATEGORÍA (ago-2026, corrección de Diego a un supuesto mío): los 33
    // equipos NO son todos «ventiladores». Tres clases distintas:
    //   VM    · soporte invasivo. Es parte de la sala y OCUPA la cama.
    //   VNI   · V60, Carina. Soporte, pero va al PACIENTE — «queda en una
    //           cama pero no vive ahí».
    //   CNAF  · Airvo 2. Igual que VNI: del paciente, no de la cama.
    //   APOYO · «dispositivos de apoyo» (nombre elegido por Diego): MR850,
    //           capnógrafos, Aerogen. NO son soporte, acompañan.
    // Va al final: la reparación reescribe encabezados y meterla al medio
    // desalinearía los datos. Vacía en los equipos ya cargados ⇒ se deriva
    // del modelo con _vmCategoria().
    ['CATEGORIA','texto'],
    // 🔧 «VM en uso» de la hoja de entrega de turno (sep-2026, Diego): un
    // equipo puede estar EN la cama sin estar ventilando (de respaldo, o el
    // paciente ya salió de VM). Es un hecho del EQUIPO y se hereda turno a
    // turno hasta que alguien lo cambie desde la lista por cama; el check del
    // turno es lo que se confirma, no este dato. — SIEMPRE AL FINAL
    ['EN_USO','bool'],
  ]},
  MOVIMIENTOS_VM: { headerRows: 1, cols: [
    ['ID_MOV','texto'],['ID_VM','texto'],['TIMESTAMP','ts'],['FECHA','texto'],
    ['DESDE','texto'],['HACIA','texto'],['MOTIVO','texto'],['FIRMA','texto'],['AUTOR_EMAIL','email'],
  ]},
  // Historial de FALLAS por equipo (v4): descripción obligatoria + foto opcional
  // en Drive (URL). Sirve a equipos médicos: saber por qué falla y cada cuánto.
  FALLAS_VM: { headerRows: 1, cols: [
    ['ID_FALLA','texto'],['ID_VM','texto'],['NOMBRE_VM','texto'],['TIMESTAMP','ts'],['FECHA','fecha'],
    ['DESCRIPCION','texto'],['FOTO_URL','texto'],['FIRMA','texto'],['AUTOR_EMAIL','email'],
  ]},
  // ── Equipos SIN número (ago-2026): Aerogen, capnógrafos. No se pueden
  // seguir uno por uno (nadie distingue un Aerogen de otro), así que se
  // llevan por CANTIDAD y cada ajuste queda trazado en MOVIMIENTOS_STOCK.
  STOCK_EQUIPOS: { headerRows: 1, cols: [
    ['ID_STOCK','texto'],['NOMBRE','texto'],['MARCA','texto'],['MODELO','texto'],
    ['CATEGORIA','texto'],   // Nebulización | Capnografía | Otro
    ['CANTIDAD','entero'],
    ['ESTADO','texto'],      // Operativo | De baja | En mantención
    ['ACTIVO','bool'],['OBS','texto'],['TIMESTAMP','ts'],
    // Reparto por cama: {"4":1,"7":2} — sin número no importa CUÁL, sino
    // cuántos hay en cada cama. El resto del total queda disponible.
    ['ASIGNACION_JSON','json'],
  ]},
  MOVIMIENTOS_STOCK: { headerRows: 1, cols: [
    ['ID_MOV','texto'],['ID_STOCK','texto'],['NOMBRE','texto'],['TIMESTAMP','ts'],['FECHA','texto'],
    ['DELTA','entero'],['CANTIDAD_FINAL','entero'],
    ['MOTIVO','texto'],['DETALLE','texto'],['FIRMA','texto'],['AUTOR_EMAIL','email'],
    ['DESDE','texto'],['HACIA','texto'],   // reparto por cama (asignar/devolver)
  ]},
  KINESIOLOGOS: { headerRows: 1, cols: [
    ['FIRMA','texto'],['NOMBRE','texto'],['EMAIL','email'],['APOYO','bool'],['ACTIVO','bool'],
    ['TRATAMIENTO','texto'],   // Klgo. | Klga. — para la firma del texto clínico (vacío = Klgo.)
    // Cumpleaños (2-sep-2026, pedido de Diego): 'dd-mm' o 'dd/mm'. El AÑO NO
    // se guarda a propósito — para saludar no hace falta la edad de nadie.
    // Va AL FINAL de la lista: la reparación reescribe encabezados y meterla
    // al medio desalinearía las filas que ya están cargadas.
    ['CUMPLE','texto'],
    // 📱 PIN de Pulse (etapa 1 de la fusión, R13 del PRD padre, nov-2026): sal
    // por persona, huella (sal + pimienta en las propiedades del script +
    // iteraciones, la misma de Pulse), fallos seguidos y bloqueo hasta
    // 'yyyy-MM-dd HH:mm'. La pimienta NUNCA va en una hoja. — AL FINAL
    ['PIN_SAL','texto'],['PIN_HUELLA','texto'],['PIN_FALLIDOS','entero'],['PIN_BLOQUEO_HASTA','texto'],
    // PIN temporal entregado por coordinación (9-nov-2026): con TRUE el login
    // no da sesión hasta que la persona lo cambie en definirPin. — AL FINAL
    ['PIN_TEMPORAL','bool'],
  ]},
  ESTADISTICAS_REM: { headerRows: 1, cols: [
    ['MES','texto'],['INGRESOS','entero'],['DIAS_CAMA','entero'],['TURNOS_VM','entero'],['TURNOS_KTM','entero'],
    ['TURNOS_KTMC','entero'],['SUM_KTR','entero'],['KTR_PROM','decimal'],['DIAG_JSON','json'],['TEXTO_REM','texto'],
    ['GENERADO_TS','ts'],['GENERADO_POR','email'],
  ]},
  TURNOS: { headerRows: 1, cols: [
    ['KEY','texto'],['DATA','json'],['TIMESTAMP','ts'],
  ]},
  // Serie mensual para la tendencia del tablero de indicadores. Los meses
  // previos a la marcha blanca se siembran a mano con los agregados validados
  // del análisis de M. Fuentes (FUENTE='planilla'); los meses de la plataforma
  // se calculan solos (no se escriben aquí). Solo cifras agregadas, sin pacientes.
  INDICADORES_HISTORICO: { headerRows: 1, cols: [
    ['MES','texto'],['FUENTE','texto'],['PACIENTE_DIAS','entero'],['DIAS_VM','entero'],
    ['EXTUBACIONES','entero'],['REINTUB_48H','entero'],['REINTUB_24H','entero'],
    ['AUTOEXTUBACIONES','entero'],['FUERA_PROTOCOLO','entero'],['PVE','entero'],
    ['TQT','entero'],['ATENCIONES','entero'],['EGRESOS','entero'],['FALLECIDOS','entero'],['NOTAS','texto'],
  ]},
  REINTUBACIONES: { headerRows: 1, cols: [
    ['ID_REINTUB','texto'],['PATIENT_ID','uuid'],['TIMESTAMP','ts'],['FECHA','fecha'],['TURNO','texto'],
    ['ID_CAMA','texto'],['ID_EVOLUCION','texto'],['NOMBRE','texto'],['COD_PACIENTE','texto'],['DIAGNOSTICO','texto'],
    ['TIPO_DESVINCULACION','texto'],['MOTIVO','texto'],['SOPORTE_PREVIO','texto'],['TIEMPO_EXTUBADO','texto'],
    ['HORA_REINTUBACION','texto'],['KINESIOLOGO','texto'],['AUTOR_EMAIL','email'],
  ]},
  // Historial de entregas de turno emitidas (no afecta datos clínicos).
  // ÚNICA definición vigente: es la que construyó la hoja real (13 columnas,
  // con AUTOR_EMAIL). El identificador se llama ID — el servicio escribe y
  // lee ese nombre; durante un tiempo escribió ID_ENTREGA y la columna
  // quedaba vacía (corregido ago-2026).
  ENTREGAS_TURNO: { headerRows: 1, cols: [
    ['ID','texto'],['TIMESTAMP','ts'],['FECHA','fecha'],['TURNO','texto'],['KINE_ENTREGA','texto'],
    ['KINE_RECIBE','texto'],['AUTOR_EMAIL','email'],['CAMAS_N','entero'],['OCUPADAS','entero'],['EN_VM','entero'],
    ['CAMAS_IDS','texto'],['NOTAS','texto'],['SNAPSHOT_JSON','json'],
  ]},
  // Sugerencias del equipo (ago-2026, centro de ayuda): cada colega deja la
  // suya con su firma desde la mascota; la coordinación las revisa en
  // Estadísticas y les pone estado (nueva/considerada/aplicada/descartada).
  SUGERENCIAS: { headerRows: 1, cols: [
    ['ID','texto'],['TIMESTAMP','ts'],['FIRMA','texto'],['AUTOR_EMAIL','email'],
    ['TEXTO','texto'],['ESTADO','texto'],['NOTA_COORD','texto'],
  ]},
  AUDIT_LOG: { headerRows: 1, cols: [
    ['ID','texto'],['TIMESTAMP','ts'],['USUARIO_EMAIL','email'],['FIRMA','texto'],['ACCION','texto'],
    ['ENTIDAD','texto'],['ID_ENTIDAD','texto'],['PATIENT_ID','uuid'],['RESUMEN','texto'],
  ]},
  IMPORTAR: { headerRows: 1, cols: [
    ['CAMA','texto'],['NOMBRE','texto'],['EDAD','texto'],['SEXO','texto'],['FECHA_INGRESO','texto'],
    ['DIAGNOSTICO','texto'],['DIAG_REM','texto'],['VIA_SOPORTE','texto'],['TALLA','texto'],
  ]},
  // 📨 El buzón (v5.91). 🔴 DE SOLO AGREGAR (regla de Diego, 4-sep-2026):
  // nada se edita ni se borra desde el código — si una nota cambia, se agrega
  // la versión nueva y la anterior queda, consultable para siempre.
  NOTIFICACIONES: { headerRows: 1, cols: [
    ['ID_NOTIF','texto'],['TS','ts'],['FECHA','texto'],['TIPO','texto'],
    ['TITULO','texto'],['DETALLE','texto'],['REF_CAMA','texto'],['AUTOR','texto'],
    ['ORIGEN_ID','texto'],
  ]},
  // 🧪 Gases importados desde los PDF del laboratorio (tanda 2b, sep-2026).
  // Hoja APARTE a propósito: el gas importado no entra a la evolución ni al
  // REM (decisión de Diego, 2-sep) — alimenta la hoja diaria y la impresa.
  // Guarda PATIENT_ID, nunca el RUT ni el nombre del informe.
  GSA_IMPORTADAS: { headerRows: 1, cols: [
    ['ID_GSA','texto'],['PATIENT_ID','uuid'],['ID_CAMA','texto'],['FECHA','texto'],['HORA','texto'],
    ['TURNO_KEY','texto'],['PH','decimal'],['PACO2','decimal'],['PAO2','decimal'],['HCO3','decimal'],
    ['EB','decimal'],['SATO2','decimal'],['FIO2','decimal'],['PAFI','decimal'],['LACTATO','decimal'],
    ['HB','decimal'],['HTO','decimal'],['PLAQUETAS','decimal'],['INR','decimal'],['K','decimal'],
    ['NA','decimal'],['GLICEMIA','decimal'],['PCR','decimal'],
    ['ARCHIVO','texto'],['ARCHIVO_ID','texto'],['PETICION','texto'],['TS_IMPORT','ts'],
    ['ESTADO','texto'],['DETALLE','texto'],
    // 1-dic-2026: leucocitos (pegados desde la tarjeta de la cama).
    ['LEUCOCITOS','decimal'],
  ]},
  // 📋 Plantillas de evolución (tanda 3, sep-2026, PRD_PLANTILLAS_EVOLUCION):
  // catálogo aparte — de una firma o de la UNIDAD, por caso. EVOLUCIONES no
  // cambia por esto. Nada se borra: ACTIVO=false.
  PLANTILLAS_EVOLUCION: { headerRows: 1, cols: [
    ['ID','texto'],['DUENO','texto'],['CASO','texto'],['NOMBRE','texto'],['CUERPO','texto'],
    ['ACTIVO','bool'],['ORDEN','entero'],['ACTUALIZADO','ts'],['ACTUALIZADO_POR','texto'],
  ]},
  // 🗂️ EVALUACIONES — la SERIE FECHADA del episodio (rama episodio/turno,
  // 11-sep-2026). Una fila por medición: MRC, FSS-ICU, CPAx, Pimáx/PEM/FEM,
  // dinamometría, ecografía, deglución, cultivos. Con FECHA y FIRMA reales,
  // para que la evolución de hoy pueda CITAR «MRC 33 del 02-09 (MCC)» en vez
  // de apropiárselo. De SOLO AGREGAR: corregir es una fila nueva y ANULADA en
  // la vieja — la serie nunca borra. ECF, Barthel y Charlson NO van aquí
  // (Diego: «es la que es, previa a la UCI; si hay corrección se corrige el
  // mismo dato»): viven en CAMAS_ESTADO como dato único.
  EVALUACIONES: { headerRows: 1, cols: [
    ['ID_EVAL','texto'],['PATIENT_ID','uuid'],['ID_CAMA','texto'],
    ['FECHA','fecha'],['TURNO','texto'],
    ['ESCALA','texto'],        // MRC · FSS · CPAX · PIM · PEM · FEM · DINAMO · ECO · DEGLUCION · CULTIVO
    ['TOTAL','texto'],         // el número (o el resultado, en cultivos); texto para no perder decimales con coma
    ['ITEMS_JSON','json'],     // los ítems de la escala tal cual se anotaron
    ['FIRMA','texto'],         // quién MIDIÓ (procedencia, no propiedad)
    ['ORIGEN','texto'],        // turno · tarjeta · correccion
    ['ID_EVOLUCION','texto'],  // la fila del turno, si se midió dentro de uno
    ['ANULADA','bool'],
    ['TIMESTAMP','ts'],
  ]},
  // 🔧 Check de equipos por cama y por turno (sep-2026, Diego: «el check es
  // por cama y se reinicia en cada turno»). Reemplaza la columna «Check» y la
  // firma al pie de la hoja de entrega de turno en papel. De SOLO AGREGAR,
  // como NOTIFICACIONES: marcar es una fila, desmarcar es OTRA fila con
  // ESTADO 'anulado'; el estado vigente de una cama en un turno es su ÚLTIMA
  // fila. Se «reinicia» solo porque cada turno tiene su TURNO_KEY: si no hay
  // fila de este turno, la cama no está revisada — nada que borrar a las 9 ni
  // a las 21. Y queda el seguimiento que pidió Diego: qué turno no revisó qué
  // cama. Sin nombre de paciente ni RUT: solo cama, equipo y filtros.
  CHECK_EQUIPOS: { headerRows: 1, cols: [
    ['ID_CHECK','texto'],['TURNO_KEY','texto'],['FECHA','texto'],['TURNO','texto'],
    ['ID_CAMA','texto'],['HORA','texto'],['FIRMA','texto'],['AUTOR_EMAIL','email'],
    ['ESTADO','texto'],        // ok | anulado
    ['DETALLE_JSON','json'],   // foto de lo confirmado: {idVm, nombre, enUso, tc, hepa, hme}
    ['TIMESTAMP','ts'],
  ]},
  // 📱 Controles que sube Kaptus desde el teléfono (enlace «RCE Kaptus»,
  // nov-2026). UNA fila por control, identificada por el ID que puso el
  // teléfono: subir dos veces el mismo control lo REEMPLAZA, no lo duplica
  // (la cola sin señal reintenta). No cuentan para ninguna cifra: llenan la
  // sábana y prellenan el formulario; lo oficial sigue siendo la evolución.
  // Sin nombre ni RUT: cama, episodio, hora de toma, firma y el JSON de datos
  // con los MISMOS nombres de columna de EVOLUCIONES (lista cerrada en
  // svc_kaptus.gs). ESTADO: vigente | revisar (la cama ya tenía otro episodio).
  KAPTUS_CONTROLES: { headerRows: 1, cols: [
    ['ID_CONTROL','texto'],['ID_CAMA','texto'],['PATIENT_ID','texto'],
    ['FECHA','texto'],['TURNO','texto'],['TURNO_KEY','texto'],['HORA_TOMA','texto'],
    ['FIRMA','texto'],['ESTADO','texto'],['DATOS_JSON','json'],['EVENTOS_JSON','json'],
    ['RECIBIDO_EN','ts'],
  ]},
  // 📱 RCE by Kaptus (22-nov-2026): eventos que llegan del teléfono, al tiro.
  // Se ven en la sábana; mientras CONFIG.KAPTUS_EVENTOS_OFICIALES sea FALSE
  // no cuentan para cifras. ESTADO: vigente | anulado. Sin nombre ni RUT.
  KAPTUS_EVENTOS: { headerRows: 1, cols: [
    ['ID_EVENTO','texto'],['ID_CAMA','texto'],['PATIENT_ID','texto'],
    ['FECHA','texto'],['TURNO','texto'],['TURNO_KEY','texto'],['HORA','texto'],
    ['CODIGO','texto'],['FIRMA','texto'],['ESTADO','texto'],['DATOS_JSON','json'],
    ['RECIBIDO_EN','ts'],
  ]},
};

// ── Derivados (generados una sola vez desde ESQUEMA) ───────
const SH = {};          // SH.EVOLUCIONES → 'EVOLUCIONES'
const COL = {};         // COL.EVOLUCIONES.FECHA → 6
const TOTAL_COLS = {};  // TOTAL_COLS.EVOLUCIONES → 195
const FILA_DATOS = {};  // FILA_DATOS.EVOLUCIONES → 4
(function _derivar() {
  Object.keys(ESQUEMA).forEach(hoja => {
    SH[hoja] = hoja;
    const def = ESQUEMA[hoja];
    const m = {};
    def.cols.forEach((c, i) => { m[c[0]] = i + 1; });
    COL[hoja] = m;
    TOTAL_COLS[hoja] = def.cols.length;
    FILA_DATOS[hoja] = def.headerRows + 1;
  });
})();

// ── Conversión fila ↔ objeto (dirigida por esquema) ────────
function esquemaFilaAObjeto(hoja, fila) {
  const cols = ESQUEMA[hoja].cols, obj = {};
  for (let i = 0; i < cols.length; i++) {
    let v = fila[i];
    if (v instanceof Date) v = Utilities.formatDate(v, _tz(), 'yyyy-MM-dd');
    obj[cols[i][0]] = (v === undefined) ? '' : v;
  }
  return obj;
}
function esquemaObjetoAFila(hoja, obj) {
  const cols = ESQUEMA[hoja].cols, fila = new Array(cols.length).fill('');
  for (let i = 0; i < cols.length; i++) {
    const v = obj[cols[i][0]];
    if (v !== undefined && v !== null) fila[i] = v;
  }
  return fila;
}

// ── CONFIG: una sola lectura por ejecución (ago-2026) ───────────────────────
// `leerConfig` bajaba la tabla CONFIG entera CADA vez que se le preguntaba una
// clave, y un solo arranque pregunta 17 veces (12 en _configUI, 4 en camas, 1
// en evoluciones) por una tabla de ~20 filas que no cambia durante la
// petición. En Apps Script cada llamada a la API de Sheets es un viaje de red:
// se pagaban ~50 viajes para leer 17 valores.
//
// El memo vive lo que dura la ejecución. Eso basta y es lo seguro: cada
// petición a la web app es un proceso nuevo, así que nadie puede quedarse con
// una configuración vieja. `escribirConfig` lo invalida para que quien escriba
// y lea seguido dentro de la misma ejecución vea su propio cambio.
// (`_MEMO_OFF`, `_memoApagado()` y `_memoReset()` viven en infra_util.gs, que
// es el archivo que también se carga en el simulador.)
var _CFG_MEMO = null;

/** Tabla CONFIG {clave: valor} de esta petición. */
function _cfgTabla() {
  if (_CFG_MEMO && !_memoApagado()) return _CFG_MEMO;
  const m = {};
  try {
    const h = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('CONFIG');
    if (h && h.getLastRow() >= 2) {
      const vals = h.getRange(2, 1, h.getLastRow() - 1, 2).getValues();
      for (let i = 0; i < vals.length; i++) {
        const k = String(vals[i][0]).trim(), v = String(vals[i][1]).trim();
        // Misma semántica que la lectura anterior: gana la PRIMERA aparición de
        // la clave, y un valor vacío NO cuenta como definido (cae al
        // por-defecto de quien pregunta).
        if (k && v !== '' && !Object.prototype.hasOwnProperty.call(m, k)) m[k] = v;
      }
    }
  } catch (e) {}
  if (!_memoApagado()) _CFG_MEMO = m;
  return m;
}

/** Lee una clave de CONFIG (columna A=clave, B=valor). Devuelve porDefecto si no existe. */
function leerConfig(clave, porDefecto) {
  const m = _cfgTabla();
  return Object.prototype.hasOwnProperty.call(m, clave) ? m[clave] : porDefecto;
}

/** Escribe (o crea) una clave en la hoja CONFIG. */
function escribirConfig(clave, valor) {
  _CFG_MEMO = null;   // lo que se escribe debe verse en la siguiente lectura
  _TZ_MEMO = null;    // TIMEZONE vive en la misma hoja
  const h = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('CONFIG');
  if (!h) throw new Error('No existe la hoja CONFIG (corre crearORepararEstructura).');
  const n = h.getLastRow();
  if (n >= 2) {
    const vals = h.getRange(2, 1, n - 1, 1).getValues();
    for (let i = 0; i < vals.length; i++) {
      if (String(vals[i][0]).trim() === clave) { h.getRange(i + 2, 2).setValue(valor); return; }
    }
  }
  h.appendRow([clave, valor]);
}

/**
 * MODO PRUEBA — abre la app a cualquiera (omite el login de Google).
 * Correr esta función desde el editor de Apps Script. ⚠️ Solo para la marcha
 * blanca; salir con salirModoPrueba() antes de operar con datos reales.
 */
function activarModoPrueba() {
  escribirConfig('AUTH_DEV_MODE', 'TRUE');
  console.warn('✅ MODO PRUEBA ACTIVO — cualquiera puede entrar sin login. Cada kine firma con su sigla.');
  return 'Modo prueba ACTIVADO (AUTH_DEV_MODE=TRUE).';
}

/** Reactiva la autenticación de Google (producción). */
function salirModoPrueba() {
  escribirConfig('AUTH_DEV_MODE', 'FALSE');
  console.warn('🔒 Autenticación de Google REACTIVADA (AUTH_DEV_MODE=FALSE).');
  return 'Modo prueba DESACTIVADO (AUTH_DEV_MODE=FALSE).';
}

// Zona horaria: UNA lectura por petición (ago-2026). Ojo con el alcance: _tz()
// NO es un rincón raro. Está en el camino caliente, porque lo llaman
// `hoyISO()` y `ahoraTS()` (infra_fechas.gs) — o sea CADA TIMESTAMP que se
// escribe: cada evolución, cada hito, cada línea de auditoría. Encima,
// esquemaFilaAObjeto lo pide por CADA celda que venga como fecha (la rama
// `v instanceof Date`): esa vía hoy casi no se dispara porque _forzarTexto
// mantiene las columnas de fecha como texto, pero basta con que UNA celda
// quede con formato de fecha —un pegado, una reparación a mano— para que
// abrir Estadísticas pase de 22 lecturas a miles.
// El memo vive lo que dura la petición: api() lo olvida al entrar
// (_memoReset) y escribirConfig lo invalida al escribir. Guardia: memo_tz.js.
var _TZ_MEMO = null;

function _tz() {
  if (_TZ_MEMO !== null && !_memoApagado()) return _TZ_MEMO;
  // Comparte la tabla ya memoizada de _cfgTabla (ago-2026, Ola 4): antes este
  // memo bajaba la hoja CONFIG por su cuenta, así que una petición que leyera
  // config Y formateara fechas —o sea, casi todas— pagaba la misma lectura dos
  // veces. leerConfig no llama a _tz, así que no hay recursión posible.
  let tz = 'America/Santiago';
  try { tz = String(leerConfig('TIMEZONE', tz) || tz); } catch (e) {}
  if (!_memoApagado()) _TZ_MEMO = tz;
  return tz;
}

// ============================================================
//  CREACIÓN / REPARACIÓN DE LA ESTRUCTURA (idempotente)
// ============================================================
function crearORepararEstructura() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('No hay planilla activa. El proyecto de Apps Script debe estar ' +
      'CONTENIDO en el Google Sheet (abrirlo desde la planilla: Extensiones → Apps Script).');
  }
  const creadas = [];
  // "paso" acompaña cada etapa para que un fallo diga EXACTAMENTE dónde ocurrió
  // (sin esto, el editor solo muestra un error genérico difícil de diagnosticar).
  let paso = 'inicio';
  try {
    Object.keys(ESQUEMA).forEach(hoja => {
      paso = 'hoja ' + hoja;
      const def = ESQUEMA[hoja];
      const total = def.cols.length;
      let h = ss.getSheetByName(hoja);
      if (!h) { h = ss.insertSheet(hoja); creadas.push(hoja); }

      // Asegurar ancho suficiente (migración no destructiva).
      paso = 'hoja ' + hoja + ' (ancho: ' + h.getMaxColumns() + ' → ' + total + ' columnas)';
      if (h.getMaxColumns() < total) {
        h.insertColumnsAfter(h.getMaxColumns(), total - h.getMaxColumns());
      }

      // Escribir encabezados (fila de nombres siempre re-sincronizada).
      paso = 'hoja ' + hoja + ' (encabezados)';
      const nombres = def.cols.map(c => c[0]);
      if (def.headerRows >= 2) {
        // Fila 1: título de la hoja; Fila 2: nombres; resto de headerRows: vacías.
        h.getRange(1, 1).setValue(hoja);
        h.getRange(2, 1, 1, total).setValues([nombres]);
      } else {
        h.getRange(1, 1, 1, total).setValues([nombres]);
      }
      h.setFrozenRows(def.headerRows);

      // Formato texto '@' en columnas sensibles.
      paso = 'hoja ' + hoja + ' (formato de columnas)';
      _forzarTexto(h, def);
    });

    paso = 'datos semilla (_sembrar)';
    _sembrar(ss);
    paso = 'flush final';
    SpreadsheetApp.flush();
  } catch (e) {
    throw new Error('crearORepararEstructura falló en: ' + paso + ' → ' + e.message +
      (e.stack ? '\n' + e.stack : ''));
  }

  const msg = creadas.length
    ? 'Hojas creadas: ' + creadas.join(', ') + '.'
    : 'Todas las hojas existían; estructura verificada.';
  console.log(msg);
  return { ok: true, creadas: creadas, mensaje: msg };
}

function _forzarTexto(h, def) {
  const filaInicio = def.headerRows + 1;
  const nFilas = h.getMaxRows() - filaInicio + 1;
  if (nFilas < 1) return;
  def.cols.forEach((c, i) => {
    if (_TIPOS_TEXTO.indexOf(c[1]) !== -1) {
      h.getRange(filaInicio, i + 1, nFilas, 1).setNumberFormat('@');
    }
  });
}

// ── Datos semilla ──────────────────────────────────────────
function _sembrar(ss) {
  // CONFIG
  const hCfg = ss.getSheetByName('CONFIG');
  const cfgDefaults = [
    ['NUM_CAMAS', '18'],
    ['TIMEZONE', 'America/Santiago'],
    ['ULTIMO_BACKUP', ''],
    ['OAUTH_CLIENT_ID', ''],
    ['BACKUP_MAX_DIARIOS', '30'],
    ['VERSION_ESQUEMA', '2.0'],
    // Modo desarrollo: TRUE = omite la verificación GIS y usa AUTH_DEV_FIRMA.
    // DEBE quedar en FALSE en producción.
    ['AUTH_DEV_MODE', 'FALSE'],
    ['AUTH_DEV_FIRMA', 'DMV'],
    // Modo Coordinación · recuperar la clave por correo (ago-2026).
    // APAGADO a propósito: Diego rechazó el envío de correos y hoy el sistema
    // no manda ninguno. El mecanismo está escrito y probado; encenderlo es
    // poner TRUE aquí, no programar. Antes de encenderlo hay que llenar la
    // columna EMAIL de las tres firmas en KINESIOLOGOS.
    ['COORD_RECUPERA_CORREO', 'FALSE'],
    // 📱 Puerta de Pulse (etapa 1 de la fusión, nov-2026). FALSE = la puerta
    // responde «PUERTA_CERRADA» y RCE-KINE sigue exactamente como hoy. Además
    // de TRUE aquí, hacen falta PULSE_APP_TOKEN y PULSE_PIN_PEPPER en las
    // propiedades del script (los carga Manuel o Diego, nunca una hoja).
    ['PULSE_ACTIVO', 'FALSE'],
    ['TEXTO_CONCISO', 'TRUE'],             // texto de la evolución acotado (28-nov-2026); FALSE = el de antes
    ['KAPTUS_ENLACE_ACTIVO', 'FALSE'],     // RCE by Kaptus: el servidor de Kaptus manda cada control y evento al tiro
    ['KAPTUS_EVENTOS_OFICIALES', 'FALSE'], // los eventos del teléfono cuentan para cifras (todavía no)
    ['FUENTE_REM', 'PARALELO'],        // 📱 REM: EVOLUCION | PARALELO (dic-2026, las dos columnas) | CELULAR
    ['FUENTE_REM_DESDE', '2026-12'],   // meses anteriores: siempre desde la evolución
    ['KAPTUS_NOMBRES_CELULAR', 'TRUE'],    // nombre y edad viajan al celular (solo memoria). FALSE = solo cama
    ['KAPTUS_RUT_CELULAR', 'TRUE'],        // el RUT viaja al celular SOLO para que Synapse y cobas lo copien (solo memoria). FALSE = sin botones
    // Ventanas de turno (hora en que PARTE cada turno; la madrugada previa al
    // inicio del día sigue contando como la noche del día anterior)
    ['TURNO_DIA_INICIO', '9'],
    ['TURNO_NOCHE_INICIO', '21'],
    // Visor de imágenes (2-sep-2026). Vacío = el botón 🩻 no aparece en las
    // tarjetas. Se pone la URL BASE del login, nunca un enlace con token de
    // sesión: ésos caducan. Medido ese día: Synapse manda X-Frame-Options
    // 'sameorigin', así que NO se puede embeber — el botón abre otra pestaña.
    ['SYNAPSE_URL', ''],
    // Laboratorio (LIS del hospital). Vacío = sin botón 🧪 en la tarjeta.
    // 🔴 La dirección NO se escribe aquí: es una IP interna del hospital y este
    // repo es público. La pega Diego en la hoja CONFIG, como la de Synapse.
    ['LIS_URL', ''],
    // Fiestas Patrias: días de septiembre en que la mascota celebra («16-20»).
    // Vacío o mal escrito = se usa el defecto que trae el index.
    ['FIESTAS_PATRIAS', '16-20'],
    // Aviso de fin de turno (PRD guardado obligatorio, O4). 🔴 NO confundir con
    // TURNO_*_INICIO: esas dos son el cambio de turno de la APP (indexan
    // turnoKey, idEvolucion, censo y auditoría). Éstas son la HORA REAL EN QUE
    // SE VA EL EQUIPO, y sirven SOLO para saber cuándo avisar. Calcular el
    // aviso con las de arriba lo sacaría a las 20:45 y 08:45, con la unidad ya
    // vacía. AVISO_FIN_TURNO_MIN en 0 apaga el aviso sin publicar versión.
    ['SALIDA_TURNO_DIA', '20:00'],
    ['SALIDA_TURNO_NOCHE', '08:00'],
    ['AVISO_FIN_TURNO_MIN', '30'],
    ['AVISO_FIN_TURNO_REPETIR', 'FALSE'],
    // Interpretación clínica (cortes ajustables por el equipo sin tocar código)
    ['CPAX_ACTIVO', 'TRUE'],        // FALSE oculta la sección CPAx del panel
    ['CORTE_MRC_DAUCI', '48'],      // MRC-SS < corte = DAUCI
    ['CORTE_MRC_SEVERA', '36'],     // MRC-SS < corte = DAUCI severa
    ['CORTE_DINAMO_H', '11'],       // kg, hombres (Ali 2008)
    ['CORTE_DINAMO_M', '7'],        // kg, mujeres
    ['CORTE_FSS_INDEP', '27'],      // FSS-ICU >= corte = independencia funcional
    ['EVAL_DIAS_ALERTA', '5'],      // días sin re-evaluar MRC/FSS (cooperador) antes de alertar
    // Pimometría pendiente (v5.93): en CPAP/PS con soporte BAJO este valor y
    // destete prolongado (Boles 2007) o VM de PIMO_VM_DIAS días (NAMDRC
    // 2005: 21), la campana pide medir Pimáx. Editables sin tocar código.
    ['GSA_CARPETA_ID', ''],         // carpeta de Drive con los PDF del laboratorio (se crea sola si falta)
    // 📋 Plantillas de evolución para el equipo. FALSE (7-sep-2026, Diego):
    // el texto vuelve al motor de siempre y el editor lo ve solo coordinación
    // mientras arma las plantillas. Se enciende poniendo TRUE aquí.
    ['PLANTILLAS_ACTIVAS', 'FALSE'],
    // 🧩 Modal de evolución en grilla de bloques (25-nov-2026). FALSE vuelve al de dos columnas largas.
    ['EVOLUCION_GRILLA', 'TRUE'],
    ['PIMO_PS_MAX', '14'],
    ['PIMO_VM_DIAS', '21'],
    // ⏱️ Días de VM por bloques de 24 h desde la hora de inicio del soporte
    // (Diego, 11-sep-2026). FALSE = días de calendario como la estadía.
    ['VM_POR_HORAS', 'TRUE'],
    ['PVE_TURNOS_ALERTA', '2'],     // turnos seguidos candidato a PVE sin PVE antes de alertar
    ['FREC_HME_DIAS', '2'],         // días entre cambios de filtro HME
    ['FREC_HEPA_DIAS', '3'],        // días entre cambios de filtro HEPA
    ['FREC_SONDA_DIAS', '3'],       // días entre cambios de sonda de aspiración cerrada
    // Presión de cuff (IDSA 20-30 cmH2O): bajo el mínimo hay microaspiración
    // subglótica —vía principal de la NAVM—; sobre el máximo, isquemia de la
    // mucosa traqueal. Ajustar aquí si el protocolo de la unidad usa otro rango.
    ['CUFF_MIN', '20'],
    ['CUFF_MAX', '30'],
    // Presión transtraqueal con válvula de fonación: ≤PTT_OK vía aérea permeable
    // (la literatura reporta 86% de tolerancia a la válvula con ≤9 cmH2O y 93%
    // con ≤5); sobre PTT_ALERTA sugiere obstrucción alta o cánula sobredimensionada.
    ['PTT_OK', '10'],
    ['PTT_ALERTA', '12'],
    // Carpeta de Drive para las fotos de fallas de ventiladores. Vacío = la
    // app crea «RCE-KINE — Fallas de ventiladores» al primer uso y guarda su
    // ID aquí. Las fotos NO se comparten públicamente: heredan los permisos
    // de la carpeta (visibles para quien tenga acceso al Drive del dueño).
    ['FALLAS_FOTOS_FOLDER', ''],
    // Carpeta de Drive con los documentos de la unidad (imprimibles y
    // protocolos) que lista el modal 📂 Documentos. Vacío = la app crea
    // «RCE-KINE — Documentos de la unidad» (con subcarpetas Imprimibles y
    // Protocolos) al primer uso y guarda su ID aquí.
    ['DOCS_FOLDER', ''],
    // TEMPORAL: permite editar el texto de la vista previa en pantalla (solo
    // demostración; NO se guarda). Poner en FALSE cuando termine el afinamiento.
    ['EDITOR_TEXTO_DEMO', 'TRUE'],
  ];
  const cfgExist = _valoresCol(hCfg, 1, 2);
  cfgDefaults.forEach(kv => { if (cfgExist.indexOf(kv[0]) === -1) hCfg.appendRow(kv); });

  // CATALOGOS — fases clínicas: siembra inicial Y agrega las que falten
  // (idempotente: correr crearORepararEstructura suma fases nuevas sin duplicar;
  //  el orden de los chips se ajusta con la columna ORDEN de la hoja)
  const hCat = ss.getSheetByName('CATALOGOS');
  const fases = ['Reanimación inicial','Protección pulmonar','Neuroprotección',
    'Postoperatorio inmediato','Espera de second look','Weaning','Consolidación de weaning','Rehabilitación',
    'Cuidados postparo'];
  const nCat = hCat.getLastRow();
  const fasesExist = nCat >= 2
    ? hCat.getRange(2, 1, nCat - 1, 2).getValues()
        .filter(function (r) { return String(r[0]).trim() === 'FASE_CLINICA'; })
        .map(function (r) { return String(r[1]).trim(); })
    : [];
  fases.forEach(function (f, i) {
    if (fasesExist.indexOf(f) === -1) hCat.appendRow(['FASE_CLINICA', f, i + 1, true]);
  });

  // CAT_MATRICES — matrices de categorización SOCHIMI (default de la guía 2017;
  // la coordinación puede activar/desactivar variables y ajustar cortes aquí)
  const hCM = ss.getSheetByName('CAT_MATRICES');
  if (hCM && hCM.getLastRow() < 2) {
    const filasCM = [
      // MATRIZ, VARIABLE, ACTIVA, UMBRAL_2, UMBRAL_3, ORDEN
      ['RESP','ASISTENCIA',  true,  '',      '',     1],
      ['RESP','SAFI',        true,  '300',   '150',  2],
      ['RESP','FR',          true,  '20',    '28',   3],
      ['RESP','AUSCULTACION',true,  '',      '',     4],
      ['RESP','SECRECIONES', true,  '',      '',     5],
      ['RESP','VOLMIN',      false, '7',     '12',   6],
      ['RESP','PEEP',        false, '7',     '10',   7],
      ['RESP','FIO2',        false, '31',    '50',   8],
      ['MOTOR','S5Q_COOP',   true,  '',      '',     1],
      ['MOTOR','MRC',        true,  '48',    '36',   2],
      ['MOTOR','FSS',        true,  '20',    '10',   3],
      ['MOTOR','DINAMO',     true,  '30/17', '11/7', 4],
      ['MOTOR','SAS',        false, '4',     '2',    5],
      ['MOTOR','KTM_NIVEL',  false, '4',     '2',    6],
      ['MOTOR','CPAX',       false, '40',    '20',   7],
    ];
    hCM.getRange(2, 1, filasCM.length, 6).setValues(filasCM);
  }

  // KINESIOLOGOS — semilla (EMAIL vacío: se completa antes de producción)
  const hK = ss.getSheetByName('KINESIOLOGOS');
  if (hK.getLastRow() < 2) {
    const seed = [
      ['MOW','Mauricio Ortega Wanders','',false,true],['FGE','Felipe Guerrero Espinoza','',false,true],
      ['NPR','Natalia Parra Rojas','',false,true],['SOG','Sergio Ortiz Gómez','',false,true],
      ['MVA','María Vega Astudillo','',false,true],['AWE','Álvaro Wilson Espinoza','',false,true],
      ['EGT','Eduardo González Tapia','',false,true],['DMV','Diego Melo Villagrán','',false,true],
      ['KGV','Karen González Vásquez','',false,true],['CMF','Carlos Morales Flores','',false,true],
      ['AAG','Andrés Ángel Gómez','',false,true],['MFB','Manuel Fuentes Blanco','',false,true],
      ['ACR','Aline Campos Rivera','',false,true],['RC','Rodrigo Caamaño','',false,true],
      ['MCC','Magdalena Contardo Cisternas','',true,true],
    ];
    hK.getRange(2, 1, seed.length, 5).setValues(seed);
  }

  // PLANTILLAS_EVOLUCION — las 17 de la unidad (tanda 3): solo si está vacía.
  // Ya sembrada, el orden nuevo lo lleva la re-siembra de svc_plantillas.gs.
  if (typeof plantillasSembrarUnidad === 'function') {
    const nP = plantillasSembrarUnidad();
    if (nP) console.log('📋 Plantillas de la unidad sembradas: ' + nP);
  }

  // CAMAS_ESTADO — sembrar NUM_CAMAS camas vacías
  const hCam = ss.getSheetByName('CAMAS_ESTADO');
  const filaDatos = FILA_DATOS.CAMAS_ESTADO;
  if (hCam.getLastRow() < filaDatos) {
    const n = _numCamas(hCfg);
    const total = TOTAL_COLS.CAMAS_ESTADO, c = COL.CAMAS_ESTADO;
    const filas = [];
    for (let i = 1; i <= n; i++) {
      const f = new Array(total).fill('');
      f[c.ID_CAMA - 1] = String(i);
      f[c.OCUPADA - 1] = false;
      f[c.STATUS_CAMA - 1] = 'Libre';
      f[c.VIA_AEREA - 1] = 'Natural';
      f[c.SOPORTE - 1] = 'Ambiente';
      f[c.MODO - 1] = 'Sin soporte';
      filas.push(f);
    }
    hCam.getRange(filaDatos, 1, filas.length, total).setValues(filas);
  }
}

function _valoresCol(h, col, filaInicio) {
  const ult = h.getLastRow();
  if (ult < filaInicio) return [];
  return h.getRange(filaInicio, col, ult - filaInicio + 1, 1).getValues().map(r => String(r[0]));
}
function _numCamas(hCfg) {
  const vals = hCfg.getRange(1, 1, hCfg.getLastRow() || 1, 2).getValues();
  for (const r of vals) if (String(r[0]) === 'NUM_CAMAS') { const n = parseInt(r[1]); if (n > 0) return n; }
  return 18;
}

// ── Autotest del esquema (integridad) ──────────────────────
function testEsquema() {
  const errs = [];
  Object.keys(ESQUEMA).forEach(hoja => {
    const nombres = ESQUEMA[hoja].cols.map(c => c[0]);
    const set = new Set(nombres);
    if (set.size !== nombres.length) errs.push(hoja + ': nombres de columna duplicados');
    if (TOTAL_COLS[hoja] !== nombres.length) errs.push(hoja + ': TOTAL_COLS inconsistente');
  });
  // Salvaguarda contra el borrado accidental de columnas: el número va a mano
  // y HAY QUE SUBIRLO al agregar una (396 = 394 + PVE_SUP_SIN_EXT, PVE_SUP_SIN_EXT_RAZ, sep-2026; antes 394 = 393 + ANOTACIONES_JSON; antes 393 = 390 + NEURO_DVE, NEURO_DVE_ALTURA
  // y NEURO_PIC_CAPTOR, ago-2026; antes 390 = 387 + SED_SAS_META, SED_VIGIL y
  // SED_FARMACOS). Si
  // aparece este ❌ tras sumar una columna, la hoja está bien y lo que falta es
  // actualizar esta línea.
  if (TOTAL_COLS.EVOLUCIONES !== 396) errs.push("EVOLUCIONES != 396 columnas: " + TOTAL_COLS.EVOLUCIONES);
  console.log(errs.length ? '❌ ' + errs.join(' | ') : '✅ Esquema OK (' + Object.keys(ESQUEMA).length + ' hojas)');
  return errs;
}
