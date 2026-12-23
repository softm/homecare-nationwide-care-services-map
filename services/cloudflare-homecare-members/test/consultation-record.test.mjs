import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanRecord,cleanWorkspace,preserveConsultationFields,shareSnapshot} from '../src/workspace.mjs';
const call={id:'00000000-0000-4000-8000-000000000001',confirmedDate:'2026-01-01',createdAt:1,updatedAt:1,conditions:{needs:'개인 돌봄 조건'},answers:{fees:{outcome:'unknown',answer:'월 28만원'}},notes:'비공개 상담 메모'};
const record={type:'daycare',institutionId:'123',name:'기관',notes:'기존 메모',questions:[{id:'q:1',text:'기존 질문',answer:'기존 답변',checked:true}],checklist:[{id:'space',text:'생활공간',checked:true}],callHistory:[call]};
test('workspace JSON에 신규 필드와 레거시 답변을 함께 보존한다',()=>{
 const r=cleanWorkspace({v:1,consultations:[record]}).consultations[0];
 assert.equal(r.callHistory[0].answers.fees.answer,'월 28만원');
 assert.equal(r.questions[0].answer,'기존 답변');
 assert.equal(r.notes,'기존 메모');assert.equal(r.checklist[0].checked,true);
});
test('이전 버전의 PUT은 신규 이력을 지우지 않는다',()=>{
 const old=cleanRecord(record);const incoming=cleanRecord({...record,callHistory:undefined,notes:'수정'});
 const [next]=preserveConsultationFields([old],[incoming]);
 assert.deepEqual(next.callHistory,old.callHistory);assert.equal(next.notes,'수정');
});
test('동일 ID의 다른 이력은 409를 반환하고 자동 수정하지 않는다',()=>{
 const a=cleanRecord(record),b=cleanRecord({...record,callHistory:[{...call,notes:'다른 메모'}]});
 assert.throws(()=>preserveConsultationFields([a],[b]),e=>e.status===409);
});
test('기존 공유는 모든 신규 개인 상담 필드를 제외한다',()=>{
 const shared=shareSnapshot({records:[record],includeAnswers:true,includeUseCheck:true,includeNotes:true});
 assert.equal(shared.records[0].callHistory,undefined);
 assert.ok(!JSON.stringify(shared).includes('개인 돌봄 조건'));assert.ok(!JSON.stringify(shared).includes('비공개 상담 메모'));
});
test('허용 목록 검증과 중복 ID 검증을 서버에서도 수행한다',()=>{
 assert.throws(()=>cleanRecord({...record,callHistory:[call,call]}),e=>e.code==='invalid_consultation');
 assert.throws(()=>cleanRecord({...record,callHistory:[{...call,answers:{invalid:{outcome:'possible',answer:'x'}}}]}),e=>e.code==='invalid_consultation');
});
import {cleanConsultationFields,mergeConsultationFields,consultationHistory,latestConsultation,shareLatestConsultation,cleanVisitDetail,shareVisitEvaluation} from '../../../care-consultation-model.mjs';
const makeCall=n=>({...call,id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),createdAt:n,updatedAt:n});
test('정정은 기존 이력을 보존하며 최신 결과에만 반영된다',()=>{
 const old=call,corrected={...makeCall(2),supersedes:old.id,answers:{fees:{outcome:'possible',answer:'30만원'}}};
 const merged=mergeConsultationFields('daycare',{callHistory:[old]},{callHistory:[old,corrected]});
 const record={type:'daycare',...merged};assert.equal(consultationHistory(record).length,2);assert.equal(latestConsultation(record).id,corrected.id);
 assert.throws(()=>cleanConsultationFields('daycare',{callHistory:[corrected]}));
 assert.throws(()=>cleanConsultationFields('daycare',{callHistory:[old,corrected,{...makeCall(3),supersedes:old.id}]}));
 const shared=shareLatestConsultation(record);assert.equal(shared.answers.fees.answer,undefined);assert.equal(shared.conditions,undefined);assert.equal(shared.id,undefined);assert.equal(shareLatestConsultation(record,true).answers.fees.answer,'30만원');
});
test('방문 평가의 일자 검증과 공유 범위',()=>{
 const visit={state:'completed',completedAt:'2026-01-01',items:{space:{rating:'good',note:'개인 메모'}},notes:'비공개',updatedAt:10};
 assert.throws(()=>cleanVisitDetail({...visit,completedAt:''}));assert.throws(()=>cleanVisitDetail({...visit,state:'scheduled',scheduledAt:'2026-02-30T09:00'}));
 assert.deepEqual(shareVisitEvaluation({visitDetail:visit}),{state:'completed',items:{space:{rating:'good'}}});
 const merged=mergeConsultationFields('daycare',{visitDetail:visit},{visitDetail:{...visit,updatedAt:9,notes:'오래된 기기'}});assert.equal(merged.visitDetail.notes,'비공개');
});
test('확정된 초안을 재전송해도 다시 나타나지 않는다',()=>{
 const item=call;assert.equal(mergeConsultationFields('daycare',{callHistory:[item],callDraft:null},{callDraft:item}).callDraft,null);
});

test('구형 공유는 원문을 제외하고 선택한 결과와 방문 평가만 공개한다',()=>{
 const value={...record,visitDetail:{state:'completed',completedAt:'2026-01-01',items:{space:{rating:'good',note:'내 방문 메모'}},notes:'비공개 방문 메모',updatedAt:2}};
 const base=shareSnapshot({records:[value]}).records[0];assert.equal(base.latestConsultation,undefined);assert.equal(base.visitEvaluation,undefined);
 const results=shareSnapshot({records:[value],includeUseCheck:true,includeVisitEvaluation:true}).records[0];assert.equal(results.latestConsultation.answers.fees.answer,undefined);assert.deepEqual(results.visitEvaluation,{state:'completed',items:{space:{rating:'good'}}});
 const answers=shareSnapshot({records:[value],includeUseCheck:true,includeAnswers:true}).records[0];assert.equal(answers.latestConsultation.answers.fees.answer,undefined);assert.doesNotMatch(JSON.stringify(answers),/월 28만원|기존 질문|기존 답변|기존 메모/);assert.equal(answers.latestConsultation.conditions,undefined);assert.equal(answers.latestConsultation.notes,undefined);
});

test('구조화 상담 비용·대기·신규 항목은 검증 및 선택 공유된다',()=>{
 const v={...record,callHistory:[{...call,answers:{
  fees:{outcome:'confirmed',answer:'월 비용',details:{amount:0,unit:'month',included:'식비'}},
  availability:{outcome:'conditional',details:{waitAmount:2,waitUnit:'week'}},
  meal:{outcome:'not_applicable'}
 }}]};
 const clean=cleanRecord(v);
 assert.equal(clean.callHistory[0].answers.fees.details.amount,0);
 assert.equal(clean.callHistory[0].answers.meal.outcome,'not_applicable');
 const saved=preserveConsultationFields([clean],[cleanRecord({...v,callHistory:undefined})])[0];
 assert.deepEqual(saved.callHistory,clean.callHistory);
 const base=shareSnapshot({records:[v],includeUseCheck:true}).records[0];
 assert.equal(base.latestConsultation.answers.fees.details,undefined);
 const chosen=shareSnapshot({records:[v],includeUseCheck:true,includeAnswers:true}).records[0];
 assert.deepEqual(chosen.latestConsultation.answers.fees.details,{amount:0,unit:'month'});
 assert.deepEqual(chosen.latestConsultation.answers.availability.details,{waitAmount:2,waitUnit:'week'});
 assert.doesNotMatch(JSON.stringify(chosen),/식비|월 비용/);
 assert.throws(()=>cleanRecord({...v,callHistory:[{...call,answers:{fees:{outcome:'confirmed',details:{amount:-1}}}}]}),e=>e.code==='invalid_consultation');
 assert.throws(()=>cleanRecord({...v,callHistory:[{...call,answers:{fees:{outcome:'confirmed',details:{phone:'01012345678'}}}}]}),e=>e.code==='invalid_consultation');
});
test('기관별 방문 평가 신규 ID와 기존 평가를 함께 보존',()=>{
 const v={...record,visitDetail:{state:'completed',completedAt:'2026-01-01',items:{space:{rating:'good'},program_room:{rating:'fair'}},updatedAt:3}};
 assert.equal(cleanRecord(v).visitDetail.items.program_room.rating,'fair');
 assert.equal(shareSnapshot({records:[v],includeVisitEvaluation:true}).records[0].visitEvaluation.items.program_room.rating,'fair');
 assert.throws(()=>cleanRecord({...v,type:'home-care'}),e=>e.code==='invalid_consultation');
});
