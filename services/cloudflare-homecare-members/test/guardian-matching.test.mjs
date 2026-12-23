import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {recipientRoute} from '../src/recipients.mjs';
import {EXT_CONSENT,MATCH_CONSENT,matchingFields} from '../../../care-recipient-model.mjs';

const user={id:'one',name:'테스트',phone:'01000000000',kind:'personal'};
const base={relationship:'parent',sex:'unspecified',mobility:'assisted',careNeeds:['daily'],authority:'subject-consent',healthConsent:true};
function fixture(){
    const db=new DatabaseSync(':memory:');
    db.exec("CREATE TABLE users(id TEXT,name TEXT,phone TEXT); INSERT INTO users VALUES('one','A',''),('two','B',''); CREATE TABLE care_recipients(user_id TEXT PRIMARY KEY,payload TEXT,consent_version TEXT,consent_at INTEGER,revision INTEGER,updated_at INTEGER)");
    const DB={prepare:q=>({bind:(...values)=>({first:()=>db.prepare(q).get(...values),run:()=>({meta:db.prepare(q).run(...values)})})}),batch:items=>items.map(x=>x.run())};
    return async(body,rev=0,owner=user,modern=false)=>{
        const req=new Request('https://example.invalid/api/me/care-recipient'+(modern?'?matching=v6':''),{method:body?'PUT':'GET',headers:{'Content-Type':'application/json','If-Match':String(rev)},body:JSON.stringify(body)});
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
// SOFTM-GUARDIAN6 START 날짜:20261224 : 기존·신규 API 사이 왕복 저장
test('v6 protects new fields from old clients, consent, clear and conflict',async()=>{
 const request=fixture(),v6=(body,rev)=>request(body,rev,user,true);
 const common={...base,matchingConsent:MATCH_CONSENT,detailConsent:EXT_CONSENT};
 const added={mobilitySupport:['arm','dressing'],careTimeSlots:['sunday'],transportNeeds:['own','boarding'],longTermGap:'yes',nightPlan:'visit'};
 await assert.rejects(v6({...common,...added,detailConsent:''},0),{status:400});
 const first=await v6({...common,...added},0);
 assert.ok(first.capabilities.includes(EXT_CONSENT));
 assert.equal((await request()).profile.mobilitySupport,undefined);
 await request({...base,mobilitySupport:['toilet'],matchingConsent:MATCH_CONSENT,burden:'reduced40'},1);
 const preserved=(await v6()).profile;
 for(const [k,value] of Object.entries(added))assert.deepEqual(preserved[k],value);
 assert.equal(preserved.detailConsentAt,first.profile.detailConsentAt);
 assert.equal(preserved.burden,'reduced40');
 await assert.rejects(v6({...common,clearMatchingKeys:['mobility']},2),{status:400});
 await assert.rejects(v6({...common,nightPlan:'visit',clearMatchingKeys:['nightPlan']},2),{status:400});
 await assert.rejects(v6({...common,clearMatchingKeys:['nightPlan']},1),{status:409});
 assert.equal((await v6({...common,clearMatchingKeys:['nightPlan']},2)).profile.nightPlan,undefined);
});
// SOFTM-GUARDIAN6 END

test('service switch isolates days and ride, shares boarding, clears inactive nights',async()=>{
 const request=fixture();
 const put=async(rev,fields)=>(await request({...base,matchingConsent:MATCH_CONSENT,detailConsent:EXT_CONSENT,...fields},rev,user,true)).profile;
 await put(0,{preferredServiceType:'daycare',preferredDays:[1,3],transportNeeds:['ride','boarding'],careTimeSlots:['night'],nightPlan:'visit'});
 const home=await put(1,{preferredServiceType:'home-care',careTimeSlots:['weekday']});
 assert.equal(home.preferredDays,undefined);
 assert.equal(home.nightPlan,undefined);
 assert.deepEqual(home.transportNeeds,['boarding']);
 assert.equal((await request()).profile.servicePreferences,undefined);
 await put(2,{preferredDays:[5],servicePreferences:{daycare:{preferredDays:[7]}}});
 await request(base,3);
 const center=await put(4,{preferredServiceType:'daycare'});
 assert.deepEqual(center.preferredDays,[1,3]);
 assert.deepEqual(center.transportNeeds,['ride','boarding']);
 assert.deepEqual((await put(5,{preferredServiceType:'home-care'})).preferredDays,[5]);
});

test('normalized slots keep temporary choices and reject unknown with other slots',()=>{
 assert.deepEqual(matchingFields({careTimeSlots:['weekday','night','all','temporary']}).careTimeSlots,['all','temporary']);
 assert.deepEqual(matchingFields({careTimeSlots:['day','sunday','night']}).careTimeSlots,['day','night']);
 assert.throws(()=>matchingFields({careTimeSlots:['unknown','all']}));
});
