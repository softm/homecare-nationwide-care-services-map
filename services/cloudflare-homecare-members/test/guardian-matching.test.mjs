import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {recipientRoute} from '../src/recipients.mjs';
import {MATCH_CONSENT,matchingFields} from '../../../care-recipient-model.mjs';

const user={id:'one',name:'테스트',phone:'01000000000',kind:'personal'};
const base={relationship:'parent',sex:'unspecified',mobility:'assisted',careNeeds:['daily'],authority:'subject-consent',healthConsent:true};
function fixture(){
    const db=new DatabaseSync(':memory:');
    db.exec("CREATE TABLE users(id TEXT,name TEXT,phone TEXT); INSERT INTO users VALUES('one','A',''),('two','B',''); CREATE TABLE care_recipients(user_id TEXT PRIMARY KEY,payload TEXT,consent_version TEXT,consent_at INTEGER,revision INTEGER,updated_at INTEGER)");
    const DB={prepare:q=>({bind:(...values)=>({first:()=>db.prepare(q).get(...values),run:()=>({meta:db.prepare(q).run(...values)})})}),batch:items=>items.map(x=>x.run())};
    return async(body,rev=0,owner=user)=>{
        const req=new Request('https://example.invalid/api/me/care-recipient',{method:body?'PUT':'GET',headers:{'Content-Type':'application/json','If-Match':String(rev)},body:JSON.stringify(body)});
        return (await (await recipientRoute(req,{DB},owner)).json()).data;
    };
}
test('legacy writes preserve extension, explicit clearing and stale revisions',async()=>{
    const call=fixture();
    await call(base);
    const extended={...base,matchingConsent:MATCH_CONSENT,preferredDays:[6,6],transportNeeds:['ride'],outing:'assisted'};
    assert.deepEqual((await call(extended,1)).profile.preferredDays,[6]);
    assert.equal((await call(base,2)).profile.outing,'assisted');
    await assert.rejects(call(base,2),{status:409});
    assert.deepEqual((await call({...extended,preferredDays:[]},3)).profile.preferredDays,[]);
    assert.equal((await call(undefined,0,{...user,id:'two'})).profile,null);
    await assert.rejects(call(base,4,{...user,kind:'institution'}),{status:403});
});
test('consent, authority, versions and enum validation',async()=>{
    const call=fixture();
    for(const input of [{healthConsent:false},{authority:'self'},{outing:'hard'}])await assert.rejects(call({...base,...input}),{status:400});
    await assert.rejects(call(base,''),{status:428});
    for(const input of [{preferredDays:[0]},{preferredDays:['6']},{preferredDays:Array(8).fill(1)},{transportNeeds:['own','ride']},{outing:'invalid'},{sensoryNeeds:['vision','none']},{preferredServiceType:[]}])assert.throws(()=>matchingFields(input));
    assert.equal((await call()).revision,0);
});
