import {familyProjection} from '../../../care-family-projection.mjs';
import {cleanUseConditions,cleanUseCheck,shareUseCheck,cleanConsultationFields,mergeConsultationFields,shareLatestConsultation,shareVisitEvaluation} from '../../../care-consultation-model.mjs'; // SOFTM-KEY 날짜:20261121 : 비공개 통화 조건·결과를 허용 필드로만 동기화
/** SOFTM-MEMBERS START 날짜:20261120 : 사용자 기록과 공유에 허용한 필드만 저장하여 인증·위치 캐시의 유입을 차단 */
import { fail, text } from './security.mjs';
export const TYPES=['daycare','facility','home-care','home-nursing','home-bath','short-stay','welfare-equipment','dementia','nursing-hospital'];
const strings=(values,max=Infinity)=>{if(!Array.isArray(values))return [];if(values.length>max||values.some(v=>typeof v!=='string'||!v.length||v.length>256))fail('invalid_list','저장 항목의 형식이나 개수를 확인해 주세요.');return [...new Set(values)];};
const multiline=(value,max)=>typeof value==='string'?value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').trim().slice(0,max):'';
/** SOFTM-FAMILY-COMPARE-SHARE START 날짜:20261124 : 공유 가능한 공개 비교지표를 서버에서 다시 허용목록으로 정리 */
const count=value=>value!==null&&value!==undefined&&value!==''&&Number.isInteger(Number(value))&&Number(value)>=0&&Number(value)<=100000?Number(value):null;
function cleanComparison(value){
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const grade=/^[A-E]$/.test(value.grade||'')?value.grade:value.grade==='N'?'N':'';
 const evaluationYear=Number.isInteger(Number(value.evaluationYear))&&Number(value.evaluationYear)>=2000&&Number(value.evaluationYear)<=2100?Number(value.evaluationYear):null;
 return {grade,evaluationYear,capacity:count(value.capacity),nursing:count(value.nursing),caregivers:count(value.caregivers),designatedDate:/^\d{4}-\d{2}-\d{2}$/.test(value.designatedDate||'')?value.designatedDate:'',sourceDate:text(value.sourceDate,40)};
}
/** SOFTM-FAMILY-COMPARE-SHARE END */
export function cleanRecord(value) {
 if(!value||!TYPES.includes(value.type)||!text(value.institutionId,256))fail('invalid_record','상담 기관을 확인해 주세요.');
 const questions=(Array.isArray(value.questions)?value.questions:[]).slice(0,60).map(q=>({id:text(q.id,512),text:text(q.text,500),answer:multiline(q.answer,2000),checked:q.checked===true})).filter(q=>q.id&&q.text);
 const checklist=(Array.isArray(value.checklist)?value.checklist:[]).slice(0,30).map(q=>({id:text(q.id,80),text:text(q.text,300),checked:q.checked===true})).filter(q=>q.id&&q.text);
 const comparison=cleanComparison(value.comparison);
 let consultationFields;try{consultationFields=cleanConsultationFields(value.type,value);}catch{fail('invalid_consultation','상담 기록의 형식이나 개수를 확인해 주세요.');}
 return {key:`${value.type}:${text(value.institutionId,256)}`,type:value.type,institutionId:text(value.institutionId,256),name:text(value.name,120),address:text(value.address,200),phone:text(value.phone,40),status:['preparing','contacted','scheduled','completed'].includes(value.status)?value.status:'preparing',visitAt:/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value.visitAt)?value.visitAt:'',questions,checklist,...(comparison?{comparison}:{}),...(value.useConditions?{useConditions:cleanUseConditions(value.useConditions)}:{}),...(value.useCheck?{useCheck:cleanUseCheck(value.useCheck)}:{}),...consultationFields,notes:multiline(value.notes,5000),updatedAt:Number.isSafeInteger(value.updatedAt)?value.updatedAt:0};
}
// Keep extensions on legacy-client PUTs at the matching optimistic revision.
export function preserveConsultationFields(previous,incoming){
 const byKey=new Map(previous.map(r=>[r.key,r]));
 return incoming.map(r=>{
  const old=byKey.get(r.key);
  if(!old)return r;
  try{return {...r,...mergeConsultationFields(r.type,old,r)};}
  catch{fail('consultation_conflict','기존 상담 이력과 충돌했습니다. 다시 확인해 주세요.',409);}
 });
}
export function cleanWorkspace(value) {
 if(value?.v!==1)fail('invalid_workspace','저장 형식을 확인해 주세요.');
 const baskets={},activeCompare={};
 for(const type of TYPES) { baskets[type]=strings(value.baskets?.[type]); activeCompare[type]=strings(value.activeCompare?.[type],3).filter(id=>baskets[type].includes(id)); }
 const conditions=value.conditions&&typeof value.conditions==='object'?{type:TYPES.includes(value.conditions.type)?value.conditions.type:'daycare',address:text(value.conditions.address,160),radius:[1,3,5,10].includes(Number(value.conditions.radius))?Number(value.conditions.radius):3,preferences:strings(value.conditions.preferences,20),province:text(value.conditions.province,40),city:text(value.conditions.city,40)}:null;
 const consultations=(Array.isArray(value.consultations)?value.consultations:[]).map(cleanRecord);
 if(new Set(consultations.map(r=>r.key)).size!==consultations.length)fail('duplicate_records','같은 기관의 상담 기록이 중복되었습니다.');
 // SOFTM-SAVED-FLAGS 날짜:20261210 : 기존 배열과 신규 기관별 상태를 함께 검증
 const savedStates={};
 for(const type of TYPES){
  const incoming=value.savedStates?.[type];
  if(incoming!==undefined&&!Array.isArray(incoming))fail('invalid_saved_states','담기 상태 형식을 확인해 주세요.');
  const map=new Map();
  const timestamp=v=>v===null||v===undefined?null:Number.isSafeInteger(v)&&v>=0?v:fail('invalid_saved_timestamp','담기 상태 시각을 확인해 주세요.');
  for(const row of incoming||[]){
   if(!row||typeof row.institutionId!=='string'||!row.institutionId.length||row.institutionId.length>256||typeof row.isSaved!=='boolean'||typeof row.isCompare!=='boolean'||(!row.isSaved&&row.isCompare)||map.has(row.institutionId))fail('invalid_saved_state','기관별 담기 상태를 확인해 주세요.');
   map.set(row.institutionId,{institutionId:row.institutionId,isSaved:row.isSaved,isCompare:row.isCompare,createdAt:timestamp(row.createdAt),updatedAt:timestamp(row.updatedAt)});
  }
  if(incoming===undefined){
   for(const institutionId of baskets[type])map.set(institutionId,{institutionId,isSaved:true,isCompare:activeCompare[type].includes(institutionId),createdAt:null,updatedAt:null});
  }else{
   const rows=[...map.values()];
   if(rows.filter(r=>r.isCompare).length>3)fail('invalid_saved_state','한 번에 최대 3곳까지 비교할 수 있습니다.');
   baskets[type]=rows.filter(r=>r.isSaved).map(r=>r.institutionId);
   activeCompare[type]=rows.filter(r=>r.isCompare).map(r=>r.institutionId);
  }
  savedStates[type]=[...map.values()];
 }
 return {v:1,baskets,activeCompare,savedStates,conditions,consultations};
}
// Only validated amounts and units may accompany explicitly selected legacy outcomes.
function legacyOutcomes(record,includeDetails){
 const summary=shareLatestConsultation(record,includeDetails);
 if(!summary||!includeDetails)return summary;
 for(const [id,answer] of Object.entries(summary.answers)){
  delete answer.answer;
  const keys=id==='fees'?['amount','unit']:['availability','staff_wait'].includes(id)?['waitAmount','waitUnit']:[];
  const details=Object.fromEntries(keys.filter(key=>Object.hasOwn(answer.details||{},key)).map(key=>[key,answer.details[key]]));
  if(Object.keys(details).length)answer.details=details;
  else delete answer.details;
 }
 return summary;
}
export function shareSnapshot(value) {
 if(value.records?.length>3)fail('share_limit','한 번에 3곳까지 공유할 수 있습니다.');
 if(value.familyVersion!==undefined){
  if(value.familyVersion!==2)fail('invalid_family_version','공유 버전을 확인해 주세요.');
  try{return familyProjection(value);}catch{fail('invalid_family_selection','공유할 기관과 항목을 확인해 주세요.');}
 }
 const records=(Array.isArray(value.records)?value.records:[]).map(cleanRecord);
 if(!records.length)fail('empty_share','공유할 상담 기록을 선택해 주세요.');
 return {title:text(value.title,100)||'우리 가족 시설 비교',records:records.map(r=>({type:r.type,institutionId:r.institutionId,name:r.name,status:r.status,...(r.comparison?{comparison:r.comparison}:{}),// Legacy free text can include private care needs. Preserve only progress.
 questions:r.questions.map((q,i)=>({text:'상담 질문 '+(i+1),checked:q.checked})),
 checklist:r.checklist.map((q,i)=>({text:'확인 항목 '+(i+1),checked:q.checked})),...(value.includeUseCheck===true&&r.useCheck?{useCheck:shareUseCheck(r.useCheck)}:{}),...(value.includeUseCheck===true&&r.callHistory?.length?{latestConsultation:legacyOutcomes(r,value.includeAnswers===true)}:{}),...(value.includeVisitEvaluation===true&&r.visitDetail?{visitEvaluation:shareVisitEvaluation(r)}:{})}))};
}
/** SOFTM-MEMBERS END */
