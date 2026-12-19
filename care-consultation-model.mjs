/** SOFTM-KEY START 날짜:20261121 : 보호자의 확인 결과는 공개 운영정보와 분리하여 선택적으로만 공유 */
import {FACT_KEYS} from './care-service-facts-model.mjs';
export const OUTCOMES={unknown:'확인 못함',possible:'가능하다고 안내받음',conditional:'조건부 가능',unavailable:'어려움'};
const text=(v,max)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,max).trim():'';
export function cleanUseConditions(v={}){return {days:[...new Set((Array.isArray(v.days)?v.days:[]).filter(d=>Number.isInteger(d)&&d>=1&&d<=7))].sort(),start:/^([01]\d|2[0-3]):[0-5]\d$/.test(v.start)?v.start:'',end:/^([01]\d|2[0-3]):[0-5]\d$/.test(v.end)?v.end:'',needs:text(v.needs,500)};}
export function cleanUseCheck(v){if(!v||typeof v!=='object')return null;const parsed=/^\d{4}-\d{2}-\d{2}$/.test(v.confirmedDate)?new Date(v.confirmedDate+'T00:00:00Z'):null;if(!parsed||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==v.confirmedDate||v.confirmedDate>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Seoul'}))return null;return {confirmedDate:v.confirmedDate,conditions:cleanUseConditions(v.conditions),outcomes:Object.fromEntries(FACT_KEYS.map(key=>[key,Object.hasOwn(OUTCOMES,v.outcomes?.[key])?v.outcomes[key]:'unknown'])),visit:['none','scheduled','completed'].includes(v.visit)?v.visit:'none'};}
export function conditionsChanged(check,current){return Boolean(check)&&JSON.stringify(cleanUseConditions(check.conditions))!==JSON.stringify(cleanUseConditions(current));}
export function shareUseCheck(value){const check=cleanUseCheck(value);return check?{confirmedDate:check.confirmedDate,outcomes:check.outcomes,visit:check.visit}:null;}
/** SOFTM-KEY END */

// Private guardian consultation fields. Never add these keys to public FACT_KEYS.
const QUESTION_DEFINITIONS={
 daycare:[['schedule','이용 요일·시간'],['availability','이용 가능 자리·대기'],['shuttle','차량 송영'],['fees','실제 월 이용 비용'],['support','필요한 돌봄 지원']],
 facility:[['availability','입소 가능·대기'],['fees','실제 월 이용 비용'],['support','돌봄·야간·응급 대응'],['visiting','면회·외출'],['admission','계약·입소 준비']],
 'home-care':[['schedule','방문 요일·시간'],['staff','요양보호사 배정·교체'],['support','제공 가능 업무·지원'],['fees','실제 이용 비용']],
 'home-nursing':[['schedule','방문 일정'],['staff','간호 인력·제공 범위'],['admission','의뢰서·필요 절차'],['fees','실제 이용 비용']],
 'home-bath':[['schedule','방문 일정'],['bath','차량·가정 내 목욕'],['support','필요 준비·지원'],['fees','실제 이용 비용']],
 'short-stay':[['schedule','단기 이용 일정'],['availability','이용 가능 자리·대기'],['duration','이용 기간'],['support','숙박·돌봄·응급 대응'],['fees','실제 이용 비용']],
 'welfare-equipment':[['availability','품목·재고'],['rental','대여·구매'],['delivery','설치·배송·회수'],['fees','실제 이용 비용']],
 dementia:[['availability','이용 가능 여부'],['support','치매전담 조건·프로그램'],['schedule','이용 일정'],['fees','실제 이용 비용']],
 'nursing-hospital':[['availability','입원 가능·대기'],['admission','입원 절차'],['support','진료·간병·재활 지원'],['fees','실제 이용 비용']]
};
export function consultationQuestions(type){return (Object.hasOwn(QUESTION_DEFINITIONS,type)?QUESTION_DEFINITIONS[type]:[]).map(([id,label])=>({id,label}));}
export const MAX_CALL_HISTORY=20;
const invalid=()=>{throw new Error('상담 기록의 형식이나 개수를 확인해 주세요.');};
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const validId=v=>typeof v==='string'&&/^(?:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}|legacy-\d{4}-\d{2}-\d{2})$/i.test(v);
const timestamp=v=>Number.isSafeInteger(v)&&v>=0?v:invalid();
const boundedText=(v,max)=>{if(typeof v!=='string'||v.length>max)invalid();return text(v,max);};
function validDate(v){return Boolean(cleanUseCheck({confirmedDate:v}));}
export function cleanCall(type,value,{draft=false}={}){
 if(!object(value)||!validId(value.id)||!validDate(value.confirmedDate)||!object(value.answers))invalid();
 const keys=new Set(consultationQuestions(type).map(q=>q.id));
 const answers={};
 for(const [key,entry] of Object.entries(value.answers)){
  if(!keys.has(key)||!object(entry)||!Object.hasOwn(OUTCOMES,entry.outcome))invalid();
  answers[key]={outcome:entry.outcome,answer:boundedText(entry.answer??'',1000)};
 }
 if(!draft&&!Object.values(answers).some(a=>a.outcome!=='unknown'||a.answer))invalid();
 if(value.conditions!==undefined&&!object(value.conditions))invalid();
 if(value.supersedes!==undefined&&(!validId(value.supersedes)||value.supersedes===value.id))invalid();
 const conditions=cleanUseConditions(value.conditions);
 if(conditions.start&&conditions.end&&conditions.start>=conditions.end)invalid();
 const createdAt=timestamp(value.createdAt),updatedAt=timestamp(value.updatedAt);
 if(updatedAt<createdAt)invalid();
 return {id:value.id,...(value.supersedes?{supersedes:value.supersedes}:{}),confirmedDate:value.confirmedDate,createdAt,updatedAt,conditions,answers,notes:boundedText(value.notes??'',2000)};
}
export function cleanConsultationFields(type,value){
 const result={};
 if(value.callHistory!==undefined){
  if(!Array.isArray(value.callHistory)||value.callHistory.length>MAX_CALL_HISTORY)invalid();
  result.callHistory=value.callHistory.map(item=>cleanCall(type,item));
  if(new Set(result.callHistory.map(item=>item.id)).size!==result.callHistory.length)invalid();
 }
 if(result.callHistory)validateCorrections(result.callHistory);
 if(value.visitDetail!==undefined)result.visitDetail=cleanVisitDetail(value.visitDetail);
 if(value.callDraft!==undefined)result.callDraft=value.callDraft===null?null:cleanCall(type,value.callDraft,{draft:true});
 return result;
}
// History entries have stable IDs; concurrent edits to the same ID must not silently overwrite.
export function mergeConsultationFields(type,previous={},incoming={}){
 const before=cleanConsultationFields(type,previous),after=cleanConsultationFields(type,incoming),result={...before,...after};
 if(before.callHistory||after.callHistory){
  const byId=new Map((before.callHistory||[]).map(entry=>[entry.id,entry]));
  for(const entry of after.callHistory||[]){
   const old=byId.get(entry.id);
   if(old&&JSON.stringify(old)!==JSON.stringify(entry))invalid();
   byId.set(entry.id,entry);
  }
  result.callHistory=[...byId.values()].sort((a,b)=>b.confirmedDate.localeCompare(a.confirmedDate)||b.createdAt-a.createdAt||a.id.localeCompare(b.id));
  if(result.callHistory.length>MAX_CALL_HISTORY)invalid();
  validateCorrections(result.callHistory);
 }
 if(before.visitDetail&&after.visitDetail){
  if(before.visitDetail.updatedAt===after.visitDetail.updatedAt&&JSON.stringify(before.visitDetail)!==JSON.stringify(after.visitDetail))invalid();
  if(before.visitDetail.updatedAt>after.visitDetail.updatedAt)result.visitDetail=before.visitDetail;
 }
 const committed=new Set((result.callHistory||[]).map(call=>call.id));
 const pending=[before.callDraft,after.callDraft].filter(d=>d&&!committed.has(d.id));
 if(pending.length===2&&pending[0].id!==pending[1].id)invalid();
 if(result.callDraft&&committed.has(result.callDraft.id))result.callDraft=null;
 if(before.callDraft&&after.callDraft&&pending.length===2){
  if(pending[0].updatedAt===pending[1].updatedAt&&JSON.stringify(pending[0])!==JSON.stringify(pending[1]))invalid();
  result.callDraft=pending.sort((a,b)=>b.updatedAt-a.updatedAt)[0];
 }
 return result;
}
// Legacy results remain in their original fields. Only dated, answered daycare checks can
// be projected as history; never invent an answer or a call date for an old memo.
export function legacyCall(record){
 if(record?.type!=='daycare')return null;
 const check=cleanUseCheck(record.useCheck);
 if(!check||!Object.values(check.outcomes).some(v=>v!=='unknown'))return null;
 return cleanCall('daycare',{id:'legacy-'+check.confirmedDate,confirmedDate:check.confirmedDate,createdAt:0,updatedAt:0,conditions:check.conditions,answers:Object.fromEntries(Object.entries(check.outcomes).map(([id,outcome])=>[id,{outcome,answer:''}])),notes:''});
}

export const VISIT_LABELS={none:'미정',scheduled:'방문 예정',completed:'방문 완료',cancelled:'방문 취소'};
export const VISIT_ITEMS={space:'생활공간·이동 동선',hygiene:'청결·식사 환경',staff:'담당 인력·응급 대응',cost:'계약·비용 안내'};
export const VISIT_RATINGS={unknown:'미평가',good:'만족',fair:'보통',poor:'미흡'};
function validLocalDateTime(v){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(v))return false;
 const date=new Date(v+'Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,16)===v;
}
export function cleanVisitDetail(v){
 if(!object(v)||!Object.hasOwn(VISIT_LABELS,v.state)||!object(v.items))invalid();
 const scheduledAt=v.scheduledAt??'',completedAt=v.completedAt??'';
 if((scheduledAt&&!validLocalDateTime(scheduledAt))||(v.state==='scheduled'&&!scheduledAt)||(completedAt&&!validDate(completedAt))||(v.state==='completed'&&!completedAt))invalid();
 const items={};
 for(const [key,item] of Object.entries(v.items)){
  if(!Object.hasOwn(VISIT_ITEMS,key)||!object(item)||!Object.hasOwn(VISIT_RATINGS,item.rating))invalid();
  items[key]={rating:item.rating,note:boundedText(item.note??'',1000)};
 }
 return {state:v.state,scheduledAt,completedAt,items,notes:boundedText(v.notes??'',2000),updatedAt:timestamp(v.updatedAt)};
}
export function visitForRecord(record){
 if(record.visitDetail)return cleanVisitDetail(record.visitDetail);
 const state=record.useCheck?.visit==='completed'?'completed':record.visitAt?'scheduled':'none';
 // Legacy completion has no actual visit date; keep it as a legacy display, not a fabricated date.
 return {state,scheduledAt:record.visitAt||'',completedAt:'',items:{},notes:'',updatedAt:0};
}
function validateCorrections(history){
 const byId=new Map(history.map(c=>[c.id,c])),targets=new Set();
 for(const call of history)if(call.supersedes){
  const source=byId.get(call.supersedes);
  if(!source||source.createdAt>=call.createdAt||targets.has(call.supersedes))invalid();
  targets.add(call.supersedes);
 }
}
export function consultationHistory(record){
 const history=[...(record.callHistory||[])],legacy=legacyCall(record);
 if(legacy&&!history.some(c=>c.id===legacy.id))history.push(legacy);
 return history.sort((a,b)=>b.confirmedDate.localeCompare(a.confirmedDate)||b.createdAt-a.createdAt||a.id.localeCompare(b.id));
}
export function latestConsultation(record){
 const history=consultationHistory(record),superseded=new Set(history.map(c=>c.supersedes).filter(Boolean));
 return history.find(c=>!superseded.has(c.id))||null;
}
// The caller must opt in. No conditions, IDs, notes, draft, raw visit dates or personal settings.
export function shareLatestConsultation(record,includeAnswers=false){
 const call=latestConsultation(record);
 if(!call)return null;
 return {confirmedDate:call.confirmedDate,answers:Object.fromEntries(Object.entries(call.answers).map(([id,a])=>[id,{outcome:a.outcome,...(includeAnswers?{answer:a.answer}:{})}]))};
}
export function shareVisitEvaluation(record){
 if(!record.visitDetail)return null;
 const v=cleanVisitDetail(record.visitDetail);
 return {state:v.state,items:Object.fromEntries(Object.entries(v.items).map(([key,item])=>[key,{rating:item.rating}]))};
}
