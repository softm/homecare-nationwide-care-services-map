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
// Preserve every legacy ID and label. New question IDs are additive and never reinterpret old answers.
export const CALL_OUTCOMES={...OUTCOMES,waiting:'대기',confirmed:'확인함',not_applicable:'미해당'};
const yesNo={unknown:'미확인',possible:'가능',conditional:'조건부 가능',unavailable:'어려움',not_applicable:'미해당'};
const factual={unknown:'미확인',confirmed:'확인함',not_applicable:'미해당'};
export const SERVICE_KINDS={daycare:'주야간보호',facility:'요양원·공동생활가정','home-care':'방문요양'};
const units={month:'월',day:'일',visit:'회',hour:'시간',total:'전체 기간'};
const waitingUnits={day:'일',week:'주',month:'개월'};
const fields={
 fees:[{id:'amount',label:'안내받은 본인부담금(원)',kind:'number',max:1000000000},{id:'unit',label:'비용 기준',kind:'select',options:units},{id:'included',label:'포함 비용(식비·간병비 등)',kind:'text'}],
 wait:[{id:'waitAmount',label:'대기 기간',kind:'number',max:3650},{id:'waitUnit',label:'대기 단위',kind:'select',options:waitingUnits},{id:'availableDate',label:'이용 가능일',kind:'date'}],
 schedule:[{id:'days',label:'가능 요일·공휴일',kind:'text'},{id:'start',label:'시작 시간',kind:'time'},{id:'end',label:'종료 시간',kind:'time'}],
 service:[{id:'serviceKind',label:'상담하는 급여 유형',kind:'select',options:SERVICE_KINDS}]
};
const ADDITIONAL_DEFINITIONS={
 daycare:[['meal','식사·간식·식이조절',1],['program','재활·신체활동 프로그램',1],['emergency','응급상황 대응',1],['cognition','인지·치매 프로그램'],['medication','복약 관리'],['mobility','휠체어·거동 불편 돌봄'],['weekend','토요일·공휴일·연장 운영'],['family_updates','보호자 생활 알림'],['trial','체험 이용·사전 방문']],
 facility:[['night','야간 돌봄 및 인력',1],['emergency','응급상황 대응·병원 이송',1],['nursing','간호 인력·건강관리',1],['meal','식사·식이조절'],['program','재활·신체활동'],['cognition','인지·치매 프로그램'],['mobility','치매·와상 돌봄'],['room','침실 인원·병상'],['family_updates','보호자 생활 알림'],['termination','퇴소·계약 해지']],
 'home-care':[['staff_wait','요양보호사 배정 대기',1],['weekend','주말·공휴일·야간 방문',1],['replacement','대체·변경 인력',1],['emergency','응급상황 대응',1],['meal_help','식사 준비·청소·동행'],['mobility','치매·거동 불편 돌봄'],['family_updates','방문 기록·보호자 알림']],
 'home-nursing':[['regular','정기 방문 가능 여부',1],['emergency','응급상황 대응',1],['procedure','제공 가능한 간호 업무'],['replacement','담당자 변경·대체']],
 'home-bath':[['duration','목욕 소요시간',1],['staff','담당 인원',1],['mobility','거동 불편·와상 지원'],['equipment','목욕 장비·안전 관리']],
 'short-stay':[['night','야간 돌봄',1],['meal','식사·식이조절',1],['emergency','응급상황 대응',1],['extension','연장 이용 가능 여부'],['shuttle','차량 송영'],['termination','예약 취소']],
 'welfare-equipment':[['product','제품 모델·규격',1],['benefit','급여 적용 여부',1],['delivery_time','배송 예상 기간'],['repair','고장·교체·반납']],
 dementia:[['service_type','실제 이용 서비스 유형',1],['staff','치매전담 인력',1],['cognition','치매 맞춤 프로그램',1],['mobility','특별 돌봄 범위'],['dementia_shuttle','차량 송영',0,'daycare'],['dementia_night','야간 돌봄',0,'facility'],['dementia_visiting','면회·외출',0,'facility'],['dementia_staff','요양보호사 배정·교체',0,'home-care'],['dementia_weekend','주말·공휴일 방문',0,'home-care']],
 'nursing-hospital':[['caregiver','간병 방식·간병비',1],['rehab','재활치료',1],['room','병실 형태·병상',1],['emergency','응급상황 대응'],['visiting','면회'],['discharge','퇴원·전원 계획']]
};
const factualIds=new Set(['fees','service_type','program','cognition','meal','night','emergency','nursing','staff','room','duration','equipment','product','delivery_time','caregiver','rehab','admission','termination','discharge','procedure','family_updates']);
export function consultationQuestions(type){
 const original=Object.hasOwn(QUESTION_DEFINITIONS,type)?QUESTION_DEFINITIONS[type]:[];
 const additions=Object.hasOwn(ADDITIONAL_DEFINITIONS,type)?ADDITIONAL_DEFINITIONS[type]:[];
 return [...original.map(([id,label])=>[id,label,1]),...additions].map(([id,label,core,appliesTo])=>{
  const kind=id==='fees'?'fees':id==='staff_wait'||(id==='availability'&&type!=='welfare-equipment')?'wait':id==='schedule'?'schedule':id==='service_type'?'service':'';
  return {id,label,core:Boolean(core),...(appliesTo?{appliesTo}:{}),kind,fields:fields[kind]||[],outcomes:factualIds.has(id)?factual:yesNo};
 });
}
// These IDs are private consultation details. Parent answers never imply a child outcome.
export const serviceDays=['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
const followUps=[
 ...serviceDays.flatMap((key,i)=>{
  if(i===5)return [];
  const day='월화수목금토일'[i]+'요일';
  return [
   ['schedule.'+key,day+' 운영',day+'에 운영하거나 방문하나요?',['daycare','home-care','home-nursing','home-bath']],
   ['availability.'+key,day+' 자리',day+'에 실제 이용할 수 있는 자리가 있나요?',['daycare']]
  ];
 }),
 ['shuttle.boarding','승하차 도움','집 앞에서 차에 오르내릴 때 부축해 주실 수 있나요?',['daycare']],
 ['shuttle.door','집 앞 송영','집 앞에서 승차하고 귀가할 수 있나요?',['daycare']],
 ['schedule.saturday','토요일 운영','토요일에 운영하거나 방문하나요?',['daycare','home-care','home-bath','home-nursing']],
 ['availability.saturday','토요일 자리','토요일에 실제 이용할 수 있는 자리가 있나요?',['daycare']],
 ['mobility.escort','실내 부축','실내에서 걸을 때 옆에서 부축해 주시나요?'],
 ['mobility.guide','이동 안내','이동할 때 장애물이나 방향을 안내해 주시나요?'],
 // SOFTM-GUARDIAN6 날짜:20261224 : 옷 갈아입기 지원을 통화 이력에서 독립 관리
 ['support.nursing','간호 지원 범위','필요한 간호를 제공하거나 방문간호와 연계할 수 있나요?',['daycare','home-care','short-stay','dementia','nursing-hospital']],
 ['support.dressing','옷 갈아입기','옷을 갈아입을 때 도와주시나요?'],
 ['support.toilet','화장실 동행','화장실까지 이동할 때 직원이 함께해 주시나요?'],
 ['support.meal','식사 보조','식사 중 필요한 도움을 받을 수 있나요?'],
 ['support.fall','낙상 예방','이동 중 넘어지지 않도록 도와주실 수 있나요?'],
 ['support.memory','인지활동 지원','인지활동 지원을 현재 이용할 수 있나요?'],
 ['support.night','야간 지원','야간에 도움을 받을 수 있나요?'],
 ['staff.assignment','담당자 배정','원하는 시간에 담당자 배정이 가능한가요?',['home-care','home-nursing']],
 ['schedule.morning','오전 방문','오전에 방문할 수 있나요?',['home-care','home-nursing','home-bath']],
 ['schedule.afternoon','오후 방문','오후에 방문할 수 있나요?',['home-care','home-nursing','home-bath']],
 ['schedule.evening','저녁 방문','저녁에 방문할 수 있나요?',['home-care','home-nursing','home-bath']]
];
const isDayQuestion=(id,kind)=>serviceDays.some(day=>id===kind+'.'+day);
export function detailQuestions(type){
 if(!Object.hasOwn(QUESTION_DEFINITIONS,type))return [];
 return followUps.filter(([,,,types])=>types?types.includes(type):!['welfare-equipment','home-bath','home-nursing'].includes(type))
 .map(([id,label,prompt])=>({id,label,prompt,core:false,private:true,
    fields:isDayQuestion(id,'schedule')?fields.schedule.slice(1):[],kind:isDayQuestion(id,'schedule')?'schedule':'',
    outcomes:{...(isDayQuestion(id,'availability')?{waiting:'대기'}:{}),unknown:'미확인',possible:'가능',conditional:'조건부',unavailable:'불가능'}}));
}
export function recordQuestions(type){
 return [...consultationQuestions(type),...detailQuestions(type)];
}
// A later call about a different question must not erase an earlier answer.
export function lastAnswers(record){
 const calls=consultationHistory(record),replaced=new Set(calls.map(c=>c.supersedes).filter(Boolean)),answers=new Map();
 for(const call of calls){
  if(replaced.has(call.id))continue;
  for(const [id,answer] of Object.entries(call.answers)){
   if(!answers.has(id))answers.set(id,{answer,date:call.confirmedDate});
   else {
    const latest=answers.get(id);
    if(latest.answer.outcome==='unknown'&&!latest.previous&&!['unknown','not_applicable'].includes(answer.outcome))
     latest.previous={outcome:answer.outcome,date:call.confirmedDate};
   }
  }
 }
 return answers;
}
export function applicableQuestions(type,answers={}){
 const selected=answers.service_type?.details?.serviceKind;
 return consultationQuestions(type).filter(q=>!q.appliesTo||q.appliesTo===selected);
}
export function isAnswered(a){
 return Boolean(a&&((a.outcome&&a.outcome!=='unknown')||a.answer||Object.keys(a.details||{}).some(k=>!['unit','waitUnit'].includes(k))));
}
export function consultationProgress(record,call=latestConsultation(record)){
 const answers=call?.answers||{};
 const core=applicableQuestions(record.type,answers).filter(q=>q.core);
 const required=core.filter(q=>answers[q.id]?.outcome!=='not_applicable');
 return {checked:required.filter(q=>isAnswered(answers[q.id])).length,total:required.length,notApplicable:core.length-required.length,additional:applicableQuestions(record.type,answers).filter(q=>!q.core&&isAnswered(answers[q.id])).length};
}
export function formatConsultationAnswer(q,a){
 if(!a)return '';
 const d=a.details||{},parts=[];
 if(q?.kind==='fees'&&d.amount!==undefined)parts.push(d.amount.toLocaleString('ko-KR')+'원 / '+(units[d.unit]||'단위 미확인'));
 if(q?.kind==='fees'&&d.included)parts.push('포함: '+d.included);
 if(q?.kind==='wait'&&d.waitAmount!==undefined)parts.push('대기 '+d.waitAmount+(waitingUnits[d.waitUnit]||' (단위 미확인)'));
 if(q?.kind==='wait'&&d.availableDate)parts.push('가능일 '+d.availableDate);
 if(q?.kind==='schedule'){if(d.days)parts.push(d.days);if(d.start||d.end)parts.push((d.start||'미확인')+'~'+(d.end||'미확인'));}
 if(q?.kind==='service'&&d.serviceKind)parts.push(SERVICE_KINDS[d.serviceKind]);
 if(a.answer)parts.push(a.answer);
 return parts.join(' · ');
}
export const MAX_CALL_HISTORY=20;
const invalid=()=>{throw new Error('상담 기록의 형식이나 개수를 확인해 주세요.');};
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const validId=v=>typeof v==='string'&&/^(?:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}|legacy-\d{4}-\d{2}-\d{2})$/i.test(v);
const timestamp=v=>Number.isSafeInteger(v)&&v>=0?v:invalid();
const boundedText=(v,max)=>{if(typeof v!=='string'||v.length>max)invalid();return text(v,max);};
function validDate(v){return Boolean(cleanUseCheck({confirmedDate:v}));}
function cleanAnswerDetails(q,value){
 if(value===undefined)return {};
 if(!object(value))invalid();
 const out={},allowed=new Map(q.fields.map(f=>[f.id,f]));
 for(const [k,v] of Object.entries(value)){
  const f=allowed.get(k);if(!f)invalid();
  if(f.kind==='number'){if(!Number.isSafeInteger(v)||v<0||v>f.max)invalid();}
  else if(f.kind==='select'){if(typeof v!=='string'||!Object.hasOwn(f.options,v))invalid();}
  else if(f.kind==='time'){if(typeof v!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))invalid();}
  else if(f.kind==='date'){if(typeof v!=='string'||!validLocalDateTime(v+'T00:00'))invalid();}
  else if(f.kind==='text'){out[k]=boundedText(v,300);if(!out[k])delete out[k];continue;}
  out[k]=v;
 }
 return out;
}
export function cleanCall(type,value,{draft=false}={}){
 if(!object(value)||!validId(value.id)||!validDate(value.confirmedDate)||!object(value.answers))invalid();
 const keys=new Map(recordQuestions(type).map(q=>[q.id,q]));
 const answers={};
 for(const [key,entry] of Object.entries(value.answers)){
  if(!keys.has(key)||!object(entry)||!Object.hasOwn(CALL_OUTCOMES,entry.outcome))invalid();
  if(entry.outcome==='waiting'&&!isDayQuestion(key,'availability'))invalid();
  if(keys.get(key).private&&!Object.hasOwn(keys.get(key).outcomes,entry.outcome))invalid();
  const details=cleanAnswerDetails(keys.get(key),entry.details);
  answers[key]={outcome:entry.outcome,answer:boundedText(entry.answer??'',1000),...(Object.keys(details).length?{details}:{})};
 }
 if(!draft&&!Object.values(answers).some(isAnswered))invalid();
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
 if(value.visitDetail!==undefined)result.visitDetail=cleanVisitDetail(value.visitDetail,type);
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
const EXTRA_VISIT_ITEMS={
 daycare:{program_room:'프로그램·활동 환경',shuttle_safety:'송영 승하차 안전'},
 facility:{night_staff:'야간 돌봄 안내',bedroom:'침실·공용 공간'},
 'home-care':{staff_match:'요양보호사 상담·배정',service_scope:'제공 서비스 설명'},
 'home-nursing':{nursing_scope:'간호 제공 범위·안내'},
 'home-bath':{bath_safety:'목욕 장비·안전 안내'},
 'short-stay':{overnight:'숙박·야간 돌봄'},
 'welfare-equipment':{product_demo:'제품 시연·사용 설명'},
 dementia:{cognition_env:'치매 맞춤 환경·프로그램'},
 'nursing-hospital':{caregiving:'간병·재활 안내',bedroom:'병실·공용 공간'}
};
const allVisitItems={...VISIT_ITEMS,...Object.assign({},...Object.values(EXTRA_VISIT_ITEMS))};
export function visitItemsFor(type){return {...VISIT_ITEMS,...(Object.hasOwn(EXTRA_VISIT_ITEMS,type)?EXTRA_VISIT_ITEMS[type]:{})};}
export const VISIT_RATINGS={unknown:'미평가',good:'만족',fair:'보통',poor:'미흡'};
function validLocalDateTime(v){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(v))return false;
 const date=new Date(v+'Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,16)===v;
}
export function cleanVisitDetail(v,type){
 if(!object(v)||!Object.hasOwn(VISIT_LABELS,v.state)||!object(v.items))invalid();
 const scheduledAt=v.scheduledAt??'',completedAt=v.completedAt??'';
 if((scheduledAt&&!validLocalDateTime(scheduledAt))||(v.state==='scheduled'&&!scheduledAt)||(completedAt&&!validDate(completedAt))||(v.state==='completed'&&!completedAt))invalid();
 const items={};
 for(const [key,item] of Object.entries(v.items)){
  if(!Object.hasOwn(type?visitItemsFor(type):allVisitItems,key)||!object(item)||!Object.hasOwn(VISIT_RATINGS,item.rating))invalid();
  items[key]={rating:item.rating,note:boundedText(item.note??'',1000)};
 }
 return {state:v.state,scheduledAt,completedAt,items,notes:boundedText(v.notes??'',2000),updatedAt:timestamp(v.updatedAt)};
}
export function visitForRecord(record){
 if(record.visitDetail)return cleanVisitDetail(record.visitDetail,record.type);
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
 return {confirmedDate:call.confirmedDate,answers:Object.fromEntries(Object.entries(call.answers).filter(([id])=>!id.includes('.')).map(([id,a])=>[id,{outcome:a.outcome,...(includeAnswers?{answer:a.answer,...(a.details?{details:a.details}:{})}:{})}]))};
}
export function shareVisitEvaluation(record){
 if(!record.visitDetail)return null;
 const v=cleanVisitDetail(record.visitDetail,record.type);
 return {state:v.state,items:Object.fromEntries(Object.entries(v.items).map(([key,item])=>[key,{rating:item.rating}]))};
}
