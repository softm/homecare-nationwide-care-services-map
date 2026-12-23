// One safe projection is used for the local preview and independently by the Worker.
import {recordQuestions,visitItemsFor,VISIT_LABELS,VISIT_RATINGS,CALL_OUTCOMES} from './care-consultation-model.mjs';

export const familyNotes={call:'방문 전에 기관에 한 번 더 문의해 주세요.',visit:'함께 방문할 날짜를 정해 주세요.',compare:'운영 시간과 비용을 함께 비교해 주세요.'};
const general={ // SOFTM-GUARDIAN6 날짜:20261224 : 공유 시 일반화
 'support.nursing':'지원 범위',
 'support.dressing':'일상생활 지원',
 'shuttle.boarding':'차량 승하차','shuttle.door':'송영 범위','mobility.escort':'실내 이동 지원',
 'mobility.guide':'이동 안내','support.toilet':'화장실 동행','support.meal':'식사 지원',
 'support.fall':'이동 안전','support.memory':'활동 지원','support.night':'야간 지원'
};
const allowed=(map,key)=>typeof key==='string'&&Object.hasOwn(map,key);
export function familyLabel(q){return general[q.id]||q.label;}
const day=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value?value:'';
function publicComparison(c){
 const count=n=>Number.isInteger(n)&&n>=0&&n<=100000?n:null;
 return {grade:typeof c.grade==='string'&&/^[ABCDEN]$/.test(c.grade)?c.grade:'',
 evaluationYear:Number.isInteger(c.evaluationYear)&&c.evaluationYear>=2000&&c.evaluationYear<=2100?c.evaluationYear:null,
 capacity:count(c.capacity),nursing:count(c.nursing),caregivers:count(c.caregivers),designatedDate:day(c.designatedDate),sourceDate:day(c.sourceDate)};
}
export function familyProjection(body){
 const seen=new Set();
 if(!Array.isArray(body.records)||body.records.length<1||body.records.length>3)throw Error('공유할 기관은 1~3곳을 선택해 주세요.');
 const records=body.records.map(row=>{
  const type=row.type,institutionId=row.institutionId;
  const defs=typeof type==='string'?recordQuestions(type):[];
  const key=type+':'+institutionId;
  if(!defs.length||typeof institutionId!=='string'||!/^[a-zA-Z0-9_.:-]{1,256}$/.test(institutionId)||seen.has(key))throw Error('공유 기관을 확인해 주세요.');
  seen.add(key);
  const name=typeof row.name==='string'?row.name.trim().slice(0,120):'';
  if(!name||/[<>\r\n]|\d{2,3}[- .]?\d{3,4}[- .]?\d{4}/.test(name))throw Error('공개 기관명을 확인해 주세요.');
  const record={type,institutionId,name,questions:[],checklist:[]};
  if(body.includeDistance===true&&['1km 이내','1~3km','3~5km','5km 초과'].includes(row.distanceBand))record.distanceBand=row.distanceBand;
  if(row.comparison)record.comparison=publicComparison(row.comparison);
  if(body.includeAnswers===true&&Array.isArray(row.selectedIds)&&Array.isArray(row.results)){
   const selected=new Set(row.selectedIds);
   const results=[];
   for(const q of defs){
    if(!selected.has(q.id))continue;
    const result=row.results.find(r=>r?.id===q.id);
    if(!result||result.outcome==='waiting'&&!q.outcomes.waiting||!allowed(q.private?q.outcomes:CALL_OUTCOMES,result.outcome)||!day(result.date))continue;
    results.push({id:q.id,outcome:result.outcome,date:result.date});
   }
   if(results.length)record.results=results;
  }
  if(body.includeUseCheck===true&&day(row.lastContact))record.lastContact=row.lastContact;
  const v=row.visitEvaluation;
  if(body.includeVisitEvaluation===true&&v&&allowed(VISIT_LABELS,v.state)){
   const items={};
   for(const id of Object.keys(visitItemsFor(type))){
    const rating=v.items?.[id]?.rating;
    if(allowed(VISIT_RATINGS,rating))items[id]={rating};
   }
   record.visitEvaluation={state:v.state,items};
  }
  return record;
 });
 return {familyVersion:2,title:'우리 가족 시설 비교',records,...(body.includeNotes===true&&allowed(familyNotes,body.noteCode)?{noteCode:body.noteCode}:{})};
}
