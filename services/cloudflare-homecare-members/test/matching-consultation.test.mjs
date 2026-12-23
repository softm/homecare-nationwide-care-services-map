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
