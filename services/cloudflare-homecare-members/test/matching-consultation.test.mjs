import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanRecord,preserveConsultationFields,shareSnapshot} from '../src/workspace.mjs';
import {lastAnswers} from '../../../care-consultation-model.mjs';
const old={type:'daycare',institutionId:'123',name:'테스트',questions:[{id:'q:기존',text:'기존',checked:true,answer:'기존 답변'}]};
const call=(i,answers)=>({id:'12345678-1234-1234-1234-'+String(i).padStart(12,'0'),confirmedDate:'2026-06-01',createdAt:i,updatedAt:i,answers});
const a=call(1,{'support.toilet':{outcome:'conditional',answer:'비공개 메모'},'shuttle.boarding':{outcome:'possible'}});
const b=call(2,{schedule:{outcome:'possible'}});
test('typed details stay private across legacy updates and sharing',()=>{
 const entry=cleanRecord({...old,callHistory:[a,b]});
 const [next]=preserveConsultationFields([entry],[cleanRecord(old)]);
 assert.equal(next.questions[0].answer,'기존 답변');
 assert.equal(next.questions[0].checked,true);
 assert.equal(lastAnswers(next).get('support.toilet').answer.outcome,'conditional');
 assert.equal(next.callHistory.length,2);
 const shared=shareSnapshot({records:[{...entry,callHistory:[a]}],includeUseCheck:true,includeAnswers:true,includeNotes:true});
 assert.doesNotMatch(JSON.stringify(shared),/support\.toilet|비공개 메모|shuttle\.boarding/);
});
test('reject unknown, mismatched and invalid detail outcomes, retain prior call on conflict',()=>{
 for(const [type,key,outcome] of [['facility','shuttle.boarding','possible'],['daycare','support.other','possible'],['daycare','support.toilet','confirmed']]){
  assert.throws(()=>cleanRecord({...old,type,callHistory:[call(3,{[key]:{outcome}})]}),{code:'invalid_consultation'});
 }
 const first=cleanRecord({...old,callHistory:[a]});
 assert.throws(()=>preserveConsultationFields([first],[cleanRecord({...old,callHistory:[{...a,notes:'changed'}]})]),{status:409});
 assert.equal(first.callHistory[0].notes,'');
});

test('legacy creation never publishes question, checklist, note or answer text',()=>{
 for(const include of [true,false]){
  const entry={...old,notes:'비밀',checklist:[{id:'old',text:'비밀',checked:true}],callHistory:[call(1,{schedule:{outcome:'possible',answer:'비밀'}})]};
  const snapshot=shareSnapshot({records:[entry],includeNotes:include,includeUseCheck:include,includeAnswers:include});
  assert.doesNotMatch(JSON.stringify(snapshot),/기존|비밀/);
  assert.equal(snapshot.records[0].questions[0].checked,true);
 }
});

test('private nursing, Saturday hours and waiting round trip without widening other outcomes',()=>{
 const answers={'support.nursing':{outcome:'conditional',answer:'비밀'},'schedule.saturday':{outcome:'possible',details:{start:'08:00',end:'17:00'}},'availability.saturday':{outcome:'waiting'}};
 const record=cleanRecord({...old,callHistory:[call(5,answers)]});
 const saved=record.callHistory[0].answers;
 assert.equal(saved['schedule.saturday'].details.start,'08:00');
 assert.equal(saved['availability.saturday'].outcome,'waiting');
 assert.equal(saved['support.nursing'].answer,'비밀');
 assert.throws(()=>cleanRecord({...old,callHistory:[call(6,{schedule:{outcome:'waiting'}})]}));
 assert.doesNotMatch(JSON.stringify(shareSnapshot({records:[record],includeAnswers:true,includeUseCheck:true})),/비밀|nursing|08:00/);
});

test('weekday availability is private; previous answer remains dated after unknown',()=>{
 const key='availability.sunday';
 const data=cleanRecord({...old,callHistory:[call(1,{[key]:{outcome:'waiting'}}),call(2,{[key]:{outcome:'unknown',answer:'다음에 확인'}})]});
 const latest=lastAnswers(data).get(key);
 assert.equal(latest.answer.outcome,'unknown');
 assert.equal(latest.previous.outcome,'waiting');
 assert.throws(()=>cleanRecord({...old,type:'home-care',callHistory:[call(1,{[key]:{outcome:'possible'}})]}));
});
