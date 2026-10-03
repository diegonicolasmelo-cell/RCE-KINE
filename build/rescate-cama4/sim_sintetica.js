// Simulacion SINTETICA con repo en memoria (sin datos reales).
const fs=require('fs');
const src=fs.readFileSync(process.argv[2],'utf8');
function mk(withFuente, ocupadaPorOtro){
const S={}; const ESQUEMA={
 CAMAS_ESTADO:{cols:[['ID_CAMA'],['OCUPADA'],['PATIENT_ID'],['COD_PACIENTE'],['FECHA_INGRESO'],['TS_INGRESO'],['VIA_AEREA'],['SOPORTE'],['ULTIMO_TURNO_KEY'],['TIMELINE_JSON']]},
 ARCHIVO_PACIENTES:{cols:[['ID_ARCHIVO'],['PATIENT_ID'],['CAMA_ORIGEN'],['COD_PACIENTE'],['FECHA_INGRESO'],['TS_INGRESO'],['FECHA_EGRESO'],['MOTIVO_EGRESO']]},
 TIMELINE:{cols:[['ID_HITO'],['ID_CAMA'],['PATIENT_ID'],['FECHA'],['TIPO'],['TIMESTAMP']]},
 EVOLUCIONES:{cols:[['ID_EVOLUCION'],['ID_CAMA'],['PATIENT_ID'],['TURNO_KEY'],['VENT_VIA_AEREA_FINAL'],['VENT_SOPORTE_FINAL']]},
 AUDIT_LOG:{cols:[['ID'],['TIMESTAMP'],['ACCION'],['PATIENT_ID'],['RESUMEN']]},
};
ESQUEMA.EVOLUCIONES_ARCHIVO=ESQUEMA.EVOLUCIONES;
const T={},C={},F={};Object.keys(ESQUEMA).forEach(h=>{T[h]=ESQUEMA[h].cols.length;F[h]=3;C[h]={};ESQUEMA[h].cols.forEach((c,i)=>C[h][c[0]]=i+1);S[h]=[];});
S.CAMAS_ESTADO=[{ID_CAMA:'3',OCUPADA:true,PATIENT_ID:'P-OTRO'},{ID_CAMA:'4',OCUPADA:!!ocupadaPorOtro,PATIENT_ID:ocupadaPorOtro||'',TIMELINE_JSON:''}];
S.ARCHIVO_PACIENTES=[{ID_ARCHIVO:'ARCH-OLD',PATIENT_ID:'P-VIEJO',CAMA_ORIGEN:'4',FECHA_EGRESO:'2026-09-20'},{ID_ARCHIVO:'ARCH-1',PATIENT_ID:'P-X',CAMA_ORIGEN:4,COD_PACIENTE:'COD',FECHA_INGRESO:'2026-09-28',TS_INGRESO:'2026-09-28 10:00',FECHA_EGRESO:'2026-10-03',MOTIVO_EGRESO:'Alta'}];
S.TIMELINE=[{ID_HITO:'H1',ID_CAMA:'4',PATIENT_ID:'P-X',FECHA:'2026-09-28',TIPO:'ingreso'},{ID_HITO:'H2',ID_CAMA:'4',PATIENT_ID:'P-X',FECHA:'2026-10-03',TIPO:'egreso'}];
S.EVOLUCIONES=[{ID_EVOLUCION:'E-OTRO',ID_CAMA:'3',PATIENT_ID:'P-OTRO'}];
S.EVOLUCIONES_ARCHIVO=[{ID_EVOLUCION:'E-V1',ID_CAMA:'4',PATIENT_ID:'P-VIEJO'},{ID_EVOLUCION:'E1',ID_CAMA:'4',PATIENT_ID:'P-X',TURNO_KEY:'2026-10-02_N'},{ID_EVOLUCION:'E2',ID_CAMA:'4',PATIENT_ID:'P-X',TURNO_KEY:'2026-10-03_D',VENT_VIA_AEREA_FINAL:'TOT',VENT_SOPORTE_FINAL:'VM'},{ID_EVOLUCION:'E-HUER',ID_CAMA:'4',PATIENT_ID:''}];
S.AUDIT_LOG=[{ID:'A1',TIMESTAMP:'2026-10-03 11:00:00',ACCION:'DAR_ALTA',PATIENT_ID:'P-X'}];
const row=(h,o)=>ESQUEMA[h].cols.map(c=>o[c[0]]===undefined?'':o[c[0]]);
const fuenteRows=[['TITULO'],ESQUEMA.CAMAS_ESTADO.cols.map(c=>c[0]),row('CAMAS_ESTADO',{ID_CAMA:'4',OCUPADA:true,PATIENT_ID:'P-X',COD_PACIENTE:'COD',FECHA_INGRESO:'2026-09-28',TS_INGRESO:'2026-09-28 10:00',VIA_AEREA:'TOT',SOPORTE:'VM',ULTIMO_TURNO_KEY:'2026-10-03_D'})];
const respaldo=[];
const env={ESQUEMA,TOTAL_COLS:T,COL:C,FILA_DATOS:F,Logger:{log:()=>{}},
 repoLeerTodos:(h,k,v)=>S[h].filter(o=>k==null||String(o[k]).trim()===String(v).trim()).map(o=>Object.assign({},...ESQUEMA[h].cols.map(c=>({[c[0]]:o[c[0]]===undefined?'':o[c[0]]})))),
 repoBuscarPorId:(h,k,id)=>{const o=S[h].find(o=>String(o[k]).trim()===String(id));return o?Object.assign({},o):null;},
 repoActualizar:(h,k,id,campos)=>{const o=S[h].find(o=>String(o[k]).trim()===String(id));if(!o)return false;Object.assign(o,campos);return true;},
 repoInsertarVarios:(h,objs)=>{objs.forEach(o=>S[h].push(Object.assign({},o)));return objs.length;},
 repoEliminarDonde:(h,fn)=>{const n=S[h].length;S[h]=S[h].filter(o=>!fn(Object.assign({},o)));return n-S[h].length;},
 esquemaFilaAObjeto:(h,r)=>{const o={};ESQUEMA[h].cols.forEach((c,i)=>o[c[0]]=r[i]===undefined?'':r[i]);return o;},
 esquemaObjetoAFila:row, esVerdadero:v=>v===true||String(v).toUpperCase()==='TRUE',
 _statISO:v=>v?String(v).slice(0,10):'', ahoraTS:()=>'2026-10-03 15:00:00',
 conLock:fn=>fn(), backupDiario:()=>({ok:true,data:{nombre:'bk'}}), listarBackups:()=>({ok:true,data:[]}),
 auditar:a=>S.AUDIT_LOG.push({ID:'A2',ACCION:a.accion,PATIENT_ID:a.patientId,RESUMEN:a.resumen}),
 _sincronizarTimelineCama:()=>{}, _repoAsegurarFilas:()=>{},
 SpreadsheetApp:{flush(){},getActiveSpreadsheet:()=>({getId:()=>'VIVA',getSheetByName:n=>n==='RESPALDO_REVERSION'&&respaldo.sheet,insertSheet:()=>{respaldo.sheet=mkSheet(respaldo);return respaldo.sheet;}}),
  openById:id=>({getName:()=>'copia-previa',getSheetByName:()=>({getLastColumn:()=>T.CAMAS_ESTADO,getLastRow:()=>3,getRange:(r,c,nr,nc)=>({getValues:()=>fuenteRows.slice(r-1,r-1+nr).map(x=>{const y=x.slice();while(y.length<nc)y.push('');return y;})})})})}};
function mkSheet(arr){return {getLastRow:()=>arr.length,getMaxColumns:()=>500,insertColumnsAfter(){},getRange:(r,c,nr,nc)=>({setValues:v=>{v.forEach((x,i)=>arr[r-1+i]=x)},getValues:()=>arr.slice(r-1,r-1+nr).map(x=>x.slice(0,nc))})};}
const code=src.replace("const _RESC_FUENTE_ID = '';","const _RESC_FUENTE_ID = '"+(withFuente?'COPIA':'')+"';")+'\n;return {sim:rescatarEgresoCama4SIMULACRO,conf:rescatarEgresoCama4CONFIRMAR,};';
const r=new Function(...Object.keys(env),code)(...Object.values(env)); r.resp=respaldo; r.S=()=>S; return r;}
let m=mk(true); console.log('--SIM--\n'+m.sim()); console.log('--CONF--\n'+m.conf());
const S=m.S(); console.log('ARCH',S.ARCHIVO_PACIENTES.map(a=>a.ID_ARCHIVO),'EVO',S.EVOLUCIONES.map(e=>e.ID_EVOLUCION),'EVOARCH',S.EVOLUCIONES_ARCHIVO.map(e=>e.ID_EVOLUCION),'TL',S.TIMELINE.map(t=>t.ID_HITO),'CAMA4',JSON.stringify(S.CAMAS_ESTADO[1]),'respaldo filas',m.resp.length);
console.log('--RE-CORRIDA--\n'+m.conf());
console.log('--SIN FUENTE--\n'+mk(false).conf());
console.log('--CAMA OCUPADA POR OTRO--\n'+mk(true,'P-NUEVO').conf());
