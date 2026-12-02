// lista_pacientes.js — Lista de pacientes del día (2-dic-2026, pedido de la jefatura vía Diego): columna R (residente a
// cargo), código del paciente del hospital, camas vacías en su lugar y en blanco, espacio arriba para R1/R2/R3, y sin la
// fecha por fila (va arriba de la hoja). Además: código y residente se piden en el ingreso y se guardan en la cama.
const fs = require('fs'), path = require('path');
const v2 = path.join(__dirname, '..', '..', 'v2');
const idx = fs.readFileSync(path.join(v2, 'index.html'), 'utf8');
let fallos = 0;
const si = (m, c) => { console.log((c ? '✅ ' : '❌ ') + m); if (!c) fallos++; };
const a = idx.indexOf('function listaDelDiaHTML('), b = idx.indexOf('/** 🖨️ Listado de pacientes (v7.15)', a);
global._LD_ESCALAS = []; global._escSt = s => String(s == null ? '' : s).replace(/[<>&"]/g, '');
global._ingresoTxt = c => c.FECHA_INGRESO || ''; global._isoDia = x => x; global.diasCal = () => 3;
(0, eval)(idx.slice(a, b));
const h = listaDelDiaHTML([
  { ID_CAMA: '2', OCUPADA: false },
  { ID_CAMA: '1', OCUPADA: true, NOMBRE: 'Paciente Ficticio', EDAD: 70, RUT: '11.111.111-1', COD_HOSPITAL: 'CP-123', RESIDENTE: 'R2', DIAGNOSTICO: 'NAC' },
], '2026-12-02', '08:00');
si('arriba: espacio para asignar R1, R2 y R3', /ld-res/.test(h) && /<b>R1<\/b>/.test(h) && /<b>R3<\/b>/.test(h));
si('por paciente: su residente a cargo (R2) en la columna R', />R2</.test(h));
si('trae el código del paciente', /CÓD\. PACIENTE/.test(h) && /CP-123/.test(h));
si('la cama vacía queda en su lugar, en blanco', /ld-vacia/.test(h) && h.indexOf('ld-vacia') > h.indexOf('CP-123'));
si('ya no hay fecha por fila (solo arriba)', (h.match(/02\/12\/2026/g) || []).length === 1 && !/<b>FECHA<\/b>/.test(h));
si('el conteo de pacientes no suma las camas vacías', /1 pacientes/.test(h));
// Ingreso e identificación
si('el ingreso pide código paciente y residente', /id="fCodHosp"/.test(idx) && /id="fResidente"/.test(idx) && /PAC_COD_HOSPITAL:v\('fCodHosp'\)/.test(idx) && /PAC_RESIDENTE:v\('fResidente'\)/.test(idx));
si('la identificación los corrige', /id="idCod"/.test(idx) && /id="idRes"/.test(idx) && /codHospital:String\(v\('idCod'\)/.test(idx));
const esq = fs.readFileSync(path.join(v2, 'esquema.gs'), 'utf8'), ev = fs.readFileSync(path.join(v2, 'svc_evoluciones.gs'), 'utf8'), cam = fs.readFileSync(path.join(v2, 'svc_camas.gs'), 'utf8');
si('CAMAS_ESTADO tiene COD_HOSPITAL y RESIDENTE', /\['COD_HOSPITAL','texto'\],\['RESIDENTE','texto'\]/.test(esq));
si('el guardado los deja en la cama', /COD_HOSPITAL: String\(val\(evo\.PAC_COD_HOSPITAL/.test(ev) && /RESIDENTE: String\(val\(evo\.PAC_RESIDENTE/.test(ev));
si('al liberar la cama se borran (no los hereda el siguiente)', /COD_HOSPITAL: '', RESIDENTE: ''/.test(cam));
console.log(fallos ? '\n❌ ' + fallos + ' FALLOS' : '\n✅ lista de pacientes OK');
process.exit(fallos ? 1 : 0);
