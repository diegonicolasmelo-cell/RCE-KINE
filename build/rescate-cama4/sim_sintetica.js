// Simulacion SINTETICA con repo en memoria (sin datos reales).
const fs=require('fs');
const src=fs.readFileSync(process.argv[2],'utf8');
function mk(withFuente, ocupadaPorOtro, opt){opt=opt||{};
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
S.ARCHIVO_PACIENTES=[{ID_ARCHIVO:'ARCH-OLD',PATIENT_ID:'P-VIEJO',CAMA_ORIGEN:'4',FECHA_EGRESO:'2026-09-20'},{ID_ARCHIVO:'ARCH_1791038576844_RA6C9',PATIENT_ID:'a0a93936-b993-457d-b417-85bbb146d2d6',CAMA_ORIGEN:4,COD_PACIENTE:'COD',FECHA_INGRESO:'2026-09-28',TS_INGRESO:'2026-09-28 10:00',FECHA_EGRESO:'2026-10-03',MOTIVO_EGRESO:'Alta'}];
S.TIMELINE=[{ID_HITO:'H1',ID_CAMA:'4',PATIENT_ID:'a0a93936-b993-457d-b417-85bbb146d2d6',FECHA:'2026-09-28',TIPO:'ingreso'},{ID_HITO:'H2',ID_CAMA:'4',PATIENT_ID:'a0a93936-b993-457d-b417-85bbb146d2d6',FECHA:'2026-10-03',TIPO:'egreso'}];
if(opt.fechaVacia)S.ARCHIVO_PACIENTES[1].FECHA_EGRESO='';
if(opt.otroPid){S.ARCHIVO_PACIENTES[1].PATIENT_ID='P-AJENO';S.ARCHIVO_PACIENTES[1].FECHA_EGRESO='';}
S.EVOLUCIONES=[{ID_EVOLUCION:'E-OTRO',ID_CAMA:'3',PATIENT_ID:'P-OTRO'}];
S.EVOLUCIONES_ARCHIVO=[{ID_EVOLUCION:'E-V1',ID_CAMA:'4',PATIENT_ID:'P-VIEJO'},{ID_EVOLUCION:'E1',ID_CAMA:'4',PATIENT_ID:'a0a93936-b993-457d-b417-85bbb146d2d6',TURNO_KEY:'2026-10-02_N'},{ID_EVOLUCION:'E2',ID_CAMA:'4',PATIENT_ID:'a0a93936-b993-457d-b417-85bbb146d2d6',TURNO_KEY:'2026-10-03_D',VENT_VIA_AEREA_FINAL:'TOT',VENT_SOPORTE_FINAL:'VM'},{ID_EVOLUCION:'E-HUER',ID_CAMA:'4',PATIENT_ID:'',TURNO_KEY:'2026-10-01_N'},{ID_EVOLUCION:'E-HUER2',ID_CAMA:'4',PATIENT_ID:'',TURNO_KEY:'2026-08-01_D'}];
S.AUDIT_LOG=[{ID:'A1',TIMESTAMP:'2026-10-03 11:00:00',ACCION:'DAR_ALTA',PATIENT_ID:'a0a93936-b993-457d-b417-85bbb146d2d6'}];
const row=(h,o)=>ESQUEMA[h].cols.map(c=>o[c[0]]===undefined?'':o[c[0]]);
const fuenteRows=[['TITULO'],ESQUEMA.CAMAS_ESTADO.cols.map(c=>c[0]),row('CAMAS_ESTADO',{ID_CAMA:'4',OCUPADA:true,PATIENT_ID:'a0a93936-b993-457d-b417-85bbb146d2d6',COD_PACIENTE:'COD',FECHA_INGRESO:'2026-09-28',TS_INGRESO:'2026-09-28 10:00',VIA_AEREA:'TOT',SOPORTE:'VM',ULTIMO_TURNO_KEY:'2026-10-03_D'})];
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
const assert=require('assert');
function chk(c,msg){ if(!c){ console.error('FALLA: '+msg); process.exit(1);} console.log('ok - '+msg); }
const snap=m=>JSON.stringify([m.S(),m.resp]);

// Caso 0: SIMULACRO no escribe nada y lista las huerfanas dentro del episodio
let m0=mk(true); const antes=snap(m0); const outSim=m0.sim(); console.log('--SIM--\n'+outSim);
chk(snap(m0)===antes,'SIMULACRO no modifica ninguna hoja ni crea RESPALDO_REVERSION ni audita');
chk(/Todo calza/.test(outSim),'SIMULACRO termina en Todo calza');
chk(/2 en total, 1 dentro del episodio/.test(outSim),'SIMULACRO cuenta huerfanas (2 total, 1 en rango)');
chk(/TURNO_KEY 2026-10-01_N/.test(outSim)&&!/2026-08-01_D/.test(outSim),'SIMULACRO lista solo el TURNO_KEY en rango');

// Caso 1: feliz
let m=mk(true); const outConf=m.conf(); console.log('--CONF--\n'+outConf);
let S=m.S();
chk(/RESCATE COMPLETO/.test(outConf),'CONFIRMAR termina en RESCATE COMPLETO');
chk(S.ARCHIVO_PACIENTES.map(a=>a.ID_ARCHIVO).join()==='ARCH-OLD','solo se borra la fila ARCH-1 del egreso');
chk(S.EVOLUCIONES.map(e=>e.ID_EVOLUCION).sort().join()==='E-OTRO,E1,E2','vuelven E1 y E2 a EVOLUCIONES');
chk(S.EVOLUCIONES_ARCHIVO.map(e=>e.ID_EVOLUCION).sort().join()==='E-HUER,E-HUER2,E-V1','archivo conserva ocupante anterior y huerfanas (no se mueven)');
chk(S.TIMELINE.map(t=>t.ID_HITO).join()==='H1','se borra solo el hito de egreso');
chk(S.CAMAS_ESTADO[1].PATIENT_ID==='a0a93936-b993-457d-b417-85bbb146d2d6'&&S.CAMAS_ESTADO[1].OCUPADA===true&&S.CAMAS_ESTADO[1].VIA_AEREA==='TOT'&&S.CAMAS_ESTADO[1].SOPORTE==='VM','cama 4 repuesta con episodio, via aerea y soporte');
chk(S.CAMAS_ESTADO[0].PATIENT_ID==='P-OTRO','cama 3 intacta');
chk(S.AUDIT_LOG.some(a=>a.ACCION==='REVERTIR_EGRESO_ERROR')&&S.AUDIT_LOG.some(a=>a.ACCION==='DAR_ALTA'),'AUDIT_LOG conserva DAR_ALTA y agrega REVERTIR_EGRESO_ERROR');
chk(m.resp.length>0,'RESPALDO_REVERSION con filas');

// Caso 2: re-corrida
const snapAntes=JSON.stringify(m.S());
const out2=m.conf(); console.log('--RE-CORRIDA--\n'+out2);
chk(/ABORTA/.test(out2)&&/rescate esta hecho/.test(out2),'re-corrida aborta: ya hecho');
chk(JSON.stringify(m.S())===snapAntes,'re-corrida no cambia nada');

// Caso 3: sin foto
const m3=mk(false); const a3=snap(m3); const out3=m3.conf(); console.log('--SIN FUENTE--\n'+out3);
chk(/ABORTA/.test(out3)&&/Falta la foto/.test(out3),'sin foto aborta');
chk(snap(m3)===a3,'sin foto no escribe nada');

// Caso 4: cama ocupada por otro
const m4=mk(true,'P-NUEVO'); const a4=snap(m4); const out4=m4.conf(); console.log('--CAMA OCUPADA POR OTRO--\n'+out4);
chk(/ABORTA/.test(out4)&&/OTRO episodio/.test(out4),'cama ocupada por otro aborta');
chk(snap(m4)===a4,'cama ocupada: no escribe nada');

// Caso 5: FECHA_EGRESO vacia + mismo PID -> rescate completo
const m5=mk(true,false,{fechaVacia:true}); const sim5=m5.sim(); const out5=m5.conf(); console.log('--FECHA VACIA--\n'+sim5+'\n'+out5);
chk(/Todo calza/.test(sim5)&&/1 dentro del episodio/.test(sim5),'fecha vacia: SIMULACRO calza y cuenta huerfanas con hasta=fecha');
chk(/RESCATE COMPLETO/.test(out5),'fecha vacia: CONFIRMAR termina en RESCATE COMPLETO');
const S5=m5.S();
chk(S5.ARCHIVO_PACIENTES.map(a=>a.ID_ARCHIVO).join()==='ARCH-OLD','fecha vacia: se borra la fila del egreso');
chk(S5.EVOLUCIONES.map(e=>e.ID_EVOLUCION).sort().join()==='E-OTRO,E1,E2','fecha vacia: vuelven E1 y E2');
chk(S5.TIMELINE.map(t=>t.ID_HITO).join()==='H1','fecha vacia: se borra el hito de egreso por PID/tipo/fecha del alta');
chk(S5.CAMAS_ESTADO[1].PATIENT_ID==='a0a93936-b993-457d-b417-85bbb146d2d6'&&S5.CAMAS_ESTADO[1].OCUPADA===true,'fecha vacia: cama 4 repuesta');

// Caso 6: otro PID en la cama 4 con fecha vacia -> no lo toma
const m6=mk(true,false,{otroPid:true}); const a6=snap(m6); const out6=m6.conf(); console.log('--OTRO PID FECHA VACIA--\n'+out6);
chk(/ABORTA/.test(out6)&&/0 egresos/.test(out6),'otro PID con fecha vacia: no lo toma (0 egresos)');
chk(snap(m6)===a6,'otro PID con fecha vacia: no escribe nada');
console.log('TODOS LOS ASSERTS OK');
