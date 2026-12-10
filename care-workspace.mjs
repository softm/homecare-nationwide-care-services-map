/** SOFTM-MEMBERS START 날짜:20261120 : 기존 지도 담기 키와 신규 상담 기록을 같은 작업공간으로 연결 */
export const LABELS={daycare:'주·야간보호센터',facility:'요양원·공동생활가정','home-care':'방문요양센터','home-nursing':'방문간호센터','home-bath':'방문목욕기관','short-stay':'단기보호센터','welfare-equipment':'복지용구사업소',dementia:'치매전담형 기관','nursing-hospital':'요양병원'};
export const TYPES=Object.keys(LABELS);
const store=()=>{try{return globalThis.sessionStorage;}catch{return null;}};
export function read(key,fallback){try{return JSON.parse(store()?.getItem(key)||'null')??fallback;}catch{return fallback;}}
export function write(key,value){const s=store();if(!s)throw new Error('브라우저 저장소를 사용할 수 없습니다.');s.setItem(key,JSON.stringify(value));globalThis.dispatchEvent?.(new CustomEvent('care:workspace-change'));}
/** SOFTM-SAVED-FLAGS 날짜:20261210 : 기관별 상태와 기존 지도 저장 키 호환 */
const stateKey=type=>`careSavedState:v2:${type}`;
const removedBasketIds=type=>new Set(read(`careCompareRemoved:v1:${type}`,[]).map(String));
const legacySaved=type=>[...new Set(read(`careCompare:v1:${type}`,[]).map(String))].filter(id=>!removedBasketIds(type).has(id));
const legacyActive=type=>read(`careCompareActive:v1:${type}`,[]).map(String).filter(id=>legacySaved(type).includes(id)).slice(0,3);
export function savedStates(type){
 const saved=new Set(legacySaved(type)),active=new Set(legacyActive(type)),removed=removedBasketIds(type);
 const initialized=store()?.getItem(stateKey(type))!==null;
 const previous=read(stateKey(type),[]),map=new Map(previous.map(r=>[String(r.institutionId),r]));
 const ids=new Set([...map.keys(),...saved,...removed]);
 const next=[...ids].map(institutionId=>{
  const old=map.get(institutionId),isSaved=saved.has(institutionId),isCompare=isSaved&&active.has(institutionId);
  const changed=old&&(old.isSaved!==isSaved||old.isCompare!==isCompare);
  return {institutionId,isSaved,isCompare,createdAt:old?old.createdAt??null:initialized&&isSaved?Date.now():null,updatedAt:changed?Math.max(Date.now(),(old.updatedAt??0)+1):old?old.updatedAt??null:initialized?Date.now():null};
 });
 store()?.setItem(stateKey(type),JSON.stringify(next));return next;
}
function persistStates(type,rows){
 const s=store();if(!s)throw new Error('브라우저 저장소를 사용할 수 없습니다.');
 s.setItem(stateKey(type),JSON.stringify(rows));
 s.setItem(`careCompareRemoved:v1:${type}`,JSON.stringify(rows.filter(r=>!r.isSaved).map(r=>r.institutionId)));
 s.setItem(`careCompare:v1:${type}`,JSON.stringify(rows.filter(r=>r.isSaved).map(r=>r.institutionId)));
 s.setItem(`careCompareActive:v1:${type}`,JSON.stringify(rows.filter(r=>r.isSaved&&r.isCompare).map(r=>r.institutionId)));
 globalThis.dispatchEvent?.(new CustomEvent('care:workspace-change'));
}
export const basketIds=type=>savedStates(type).filter(r=>r.isSaved).map(r=>r.institutionId);
export const activeIds=type=>savedStates(type).filter(r=>r.isSaved&&r.isCompare).map(r=>r.institutionId).slice(0,3);
export function setBasket(type,ids){
 const next=new Set(ids.map(String)),rows=savedStates(type),known=new Set(rows.map(r=>r.institutionId)),now=Date.now();
 for(const r of rows){const isSaved=next.has(r.institutionId);if(r.isSaved!==isSaved){r.isSaved=isSaved;r.isCompare=false;r.updatedAt=Math.max(now,(r.updatedAt??0)+1);}}
 for(const institutionId of next)if(!known.has(institutionId))rows.push({institutionId,isSaved:true,isCompare:false,createdAt:now,updatedAt:now});
 persistStates(type,rows);
}
export function toggleActive(type,id){
 id=String(id);const rows=savedStates(type),row=rows.find(r=>r.institutionId===id&&r.isSaved);
 if(!row)throw new Error('담은 기관만 비교할 수 있습니다.');
 if(!row.isCompare&&rows.filter(r=>r.isSaved&&r.isCompare).length>=3)throw new Error('한 번에 최대 3곳까지 비교할 수 있습니다.');
 row.isCompare=!row.isCompare;row.updatedAt=Math.max(Date.now(),(row.updatedAt??0)+1);persistStates(type,rows);
}
export const conditions=()=>read('careUnifiedConditions:v1',null);
export function saveConditions(value){write('careUnifiedConditions:v1',value);write('careMatch:v1',{active:true,type:value.type,preferences:value.preferences||[]});}
export const records=()=>read('careMemberRecords:v1',[]);
export function questionId(text){return `q:${text.trim().normalize('NFC')}`;}
export function saveRecord(record){const all=records(),index=all.findIndex(r=>r.key===record.key),next={...record,updatedAt:Date.now()};if(index>=0)all[index]=next;else all.push(next);write('careMemberRecords:v1',all);return next;}
/** SOFTM-FAMILY-COMPARE-SHARE START 날짜:20261124 : 가족 공유에는 개인 위치·비용 대신 공공 비교지표만 보존 */
const number=value=>value===null||value===undefined||value===''||!Number.isFinite(Number(value))?null:Number(value);
export function publicComparison(row,context={}){
 const grade=/^[A-E]$/.test(row.g||row.ev?.grade||'')?String(row.g||row.ev?.grade):row.g==='N'||row.ev?.grade==='N'?'N':'';
 const year=number(row.ey||row.ev?.year),capacity=number(row.z),registered=number(row.rn),assistant=number(row.na),caregivers=number(row.cw);
 const nursing=row.staffMissing||registered===null&&assistant===null?null:(registered||0)+(assistant||0);
 return {grade,evaluationYear:Number.isInteger(year)&&year>=2000&&year<=2100?year:null,capacity:Number.isInteger(capacity)&&capacity>=0?capacity:null,nursing:Number.isInteger(nursing)&&nursing>=0?nursing:null,caregivers:row.staffMissing?null:Number.isInteger(caregivers)&&caregivers>=0?caregivers:null,designatedDate:/^\d{4}-\d{2}-\d{2}$/.test(row.d||'')?row.d:'',sourceDate:String(context.sourceDate||'').slice(0,40)};
}
export function ensureRecord(type,row,questions=[],context={}){
 if(!TYPES.includes(type)||row?.i===undefined||row.i===null||!String(row.i).trim())throw new Error('상담 기관을 확인해 주세요.');
 const key=`${type}:${row.i}`,existing=records().find(r=>r.key===key);
 const defaults=['현재 입소·이용 가능한 자리와 대기 기간은 어떻게 되나요?','본인부담금과 비급여를 포함한 실제 월 비용은 얼마인가요?','필요한 돌봄을 제공하는 인력과 야간 대응을 확인할 수 있나요?','가족 방문과 상담은 어떻게 진행되나요?'];
 const list=[...new Set([...questions,...defaults])].map(text=>({id:questionId(text),text,answer:'',checked:false}));
 const comparison=publicComparison(row,{sourceDate:context.sourceDate||existing?.comparison?.sourceDate||''});
 if(existing){const previous=new Map(existing.questions.map(q=>[q.id,q]));const additions=list.filter(q=>!previous.has(q.id)),changed=JSON.stringify(existing.comparison)!==JSON.stringify(comparison);if(!additions.length&&!changed)return existing;existing.questions.push(...additions);existing.comparison=comparison;return saveRecord(existing);}
 return saveRecord({key,type,institutionId:String(row.i),name:row.n||'',address:row.a||'',phone:row.phone||'',status:'preparing',visitAt:'',questions:list,comparison,notes:'',checklist:[['space','생활공간·이동 동선 확인'],['hygiene','청결·식사 환경 확인'],['staff','담당 인력과 응급 대응 확인'],['cost','계약서·비용 항목 확인']].map(([id,text])=>({id,text,checked:false}))});
}
export function prepareConsultations(type,rows,context={}){return [...new Map(rows.map(row=>[String(row.i),row])).values()].map(row=>ensureRecord(type,row,[],context));}
/** SOFTM-FAMILY-COMPARE-SHARE END */
/** SOFTM-SAVED-FLAGS 날짜:20261210 : 서버 스냅샷에 삭제 상태까지 보존 */
function snapshotStates(value,type){
 if(Array.isArray(value?.savedStates?.[type]))return value.savedStates[type].map(r=>({...r}));
 const active=new Set((value?.activeCompare?.[type]||[]).map(String));
 return [...new Set((value?.baskets?.[type]||[]).map(String))].map(institutionId=>({institutionId,isSaved:true,isCompare:active.has(institutionId),createdAt:null,updatedAt:null}));
}
function projectStates(value,states){
 return {...value,savedStates:states,baskets:Object.fromEntries(TYPES.map(t=>[t,states[t].filter(r=>r.isSaved).map(r=>r.institutionId)])),activeCompare:Object.fromEntries(TYPES.map(t=>[t,states[t].filter(r=>r.isSaved&&r.isCompare).map(r=>r.institutionId).slice(0,3)]))};
}
export function snapshot(){return projectStates({v:1,conditions:conditions(),consultations:records()},Object.fromEntries(TYPES.map(t=>[t,savedStates(t)])));}
export function applySnapshot(value){if(value?.v!==1)throw new Error('저장본 형식을 확인해 주세요.');for(const type of TYPES)persistStates(type,snapshotStates(value,type));write('careMemberRecords:v1',value.consultations||[]);if(value.conditions)saveConditions(value.conditions);else {store()?.removeItem('careUnifiedConditions:v1');store()?.removeItem('careMatch:v1');}}
export function mergeSnapshots(remote,local){
 const states={};
 for(const type of TYPES){
  const map=new Map(snapshotStates(remote,type).map(r=>[r.institutionId,r]));
  for(const row of snapshotStates(local,type)){
   const previous=map.get(row.institutionId);
   if(!previous||(row.updatedAt??0)>(previous.updatedAt??0)||((row.updatedAt??0)===(previous.updatedAt??0)&&(!row.isSaved||(!row.isCompare&&previous.isSaved===row.isSaved))))map.set(row.institutionId,row);
  }
  const rows=[...map.values()],selected=rows.filter(r=>r.isSaved&&r.isCompare).sort((a,b)=>(b.updatedAt??0)-(a.updatedAt??0));
  for(const row of selected.slice(3))map.set(row.institutionId,{...row,isCompare:false});
  states[type]=[...map.values()];
 }
 const map=new Map((remote?.consultations||[]).map(r=>[r.key,r]));for(const record of local.consultations)map.set(record.key,record);
 return projectStates({...local,conditions:local.conditions||remote?.conditions||null,consultations:[...map.values()]},states);
}
export function clearWorkspace(){const s=store();if(!s)return;for(let i=s.length-1;i>=0;i--){const key=s.key(i);if(/^(careSavedState:|careCompare:|careCompareRemoved:|careCompareActive:|careConsultation:|careMember|careUnifiedConditions:|careMatch:|careAnalysisDraft:|careInstitutionDraft:|careOAuthProof$)/.test(key))s.removeItem(key);}globalThis.dispatchEvent?.(new CustomEvent('care:workspace-change'));}
export function switchOwner(userId){const s=store();if(!s)return;const previous=s.getItem('careWorkspaceOwner');if(previous&&previous!==userId)clearWorkspace();if(userId)s.setItem('careWorkspaceOwner',userId);else s.removeItem('careWorkspaceOwner');}
/** SOFTM-MEMBERS END */
