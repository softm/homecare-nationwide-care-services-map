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
