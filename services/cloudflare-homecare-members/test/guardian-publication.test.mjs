import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {changeFacts,publicFacts,managedFacts} from '../../homecare-service-facts.mjs';
import {shareSnapshot} from '../src/workspace.mjs';
import {factState,FRESH_SECONDS} from '../../../care-service-facts-model.mjs';

const id='12345678901',user={id:'owner'};
function setup(){
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE institutions(id TEXT,name TEXT,status TEXT);
 CREATE TABLE service_pilot(institution_id TEXT,enabled INTEGER,revision INTEGER,joined_at INTEGER);
 CREATE TABLE pilot_agreements(institution_id TEXT,status TEXT);
 CREATE TABLE member_registrations(institution_id TEXT,user_id TEXT,institution_type TEXT,status TEXT);
 CREATE TABLE institution_memberships(institution_id TEXT,user_id TEXT,role TEXT,status TEXT);
 CREATE TABLE service_facts(institution_id TEXT,item_key TEXT,draft_json TEXT,live_json TEXT,revision INTEGER CHECK(revision>0),updated_at INTEGER);
 CREATE TABLE service_fact_audit(id INTEGER PRIMARY KEY,institution_id TEXT,item_key TEXT,actor_id TEXT,action TEXT,revision INTEGER,snapshot_json TEXT,reason TEXT,support_minutes INTEGER,occurred_at INTEGER);
 INSERT INTO institutions VALUES('${id}','가상센터','active');
 INSERT INTO service_pilot VALUES('${id}',1,1,1);
 INSERT INTO pilot_agreements VALUES('${id}','accepted');
 INSERT INTO member_registrations VALUES('${id}','owner','daycare','approved');
 INSERT INTO institution_memberships VALUES('${id}','owner','owner','approved'),('${id}','reader','viewer','approved');
 INSERT INTO service_facts VALUES('${id}','support','{"value":{"details":"기존 설명"}}',null,1,1);`);
 return {exec:q=>db.exec(q),prepare:q=>({bind:(...a)=>({first:()=>db.prepare(q).get(...a),all:()=>({results:db.prepare(q).all(...a)}),run:()=>db.prepare(q).run(...a)})}),batch:items=>items.map(x=>x.run())};
}
const body=(revision,action='draft',condition='평일 오전')=>({supportVersion:1,action,items:[{key:'support',revision,value:{details:'기존 설명',capabilities:{'shuttle.boarding':{state:'conditional',condition},'mobility.escort':{state:'possible'},'support.toilet':{state:'unavailable'}}}}]});
test('draft, publish, stale, revision, old client, withdrawal and suspended pilot',async()=>{
 const db=setup();
 assert.equal((await managedFacts(db,id,user)).institutionName,'가상센터');
 await assert.rejects(changeFacts(db,id,user,body(1,'draft',' ')),{code:'invalid_service_fact'});
 await changeFacts(db,id,user,body(1));
 assert.deepEqual((await publicFacts(db,[id]))[0].facts,{});
 await assert.rejects(changeFacts(db,id,user,body(1,'confirm')),{status:409});
 await changeFacts(db,id,user,body(2,'confirm'));
 const fact=(await publicFacts(db,[id]))[0].facts.support;
 assert.equal(fact.value.capabilities['shuttle.boarding'].condition,'평일 오전');
 assert.equal(fact.value.details,'기존 설명');
 assert.equal(factState(fact,fact.confirmedAt+FRESH_SECONDS),'stale');
 const old=body(3);delete old.items[0].value.capabilities;
 const saved=await changeFacts(db,id,user,old);
 assert.deepEqual(saved.items.support.draft.value.capabilities,fact.value.capabilities);
 await assert.rejects(changeFacts(db,id,user,{...body(4,'confirm'),supportVersion:undefined}),{status:409});
 const clear=body(4);clear.items[0].value.details='';
 for(const key of Object.keys(clear.items[0].value.capabilities))clear.items[0].value.capabilities[key]={state:'unknown'};
 await changeFacts(db,id,user,clear);
 assert.equal((await publicFacts(db,[id]))[0].facts.support.value.details,'기존 설명');
 await changeFacts(db,id,user,body(5,'confirm'));
 assert.equal((await publicFacts(db,[id]))[0].facts.support.value.capabilities['mobility.escort'].state,'unknown');
 db.exec('UPDATE service_pilot SET enabled=0');
 assert.deepEqual(await publicFacts(db,[id]),[]);
 await assert.rejects(changeFacts(db,id,user,body(6)),{status:403});
});
test('no cross-account edits, admin needs reason, withdrawn consent blocks publishing',async()=>{
 const db=setup();
 for(const who of ['reader','other'])await assert.rejects(changeFacts(db,id,{id:who},body(1)),{status:403});
 await assert.rejects(changeFacts(db,id,user,body(1),true),{code:'reason_required'});
 await changeFacts(db,id,user,{...body(1),reason:'시범 통화'},true);
 await changeFacts(db,id,user,{...body(2,'confirm'),reason:'재확인'},true);
 assert.equal((await publicFacts(db,[id]))[0].facts.support.source,'operator_phone');
 db.exec("UPDATE pilot_agreements SET status='revoked'");
 assert.deepEqual(await publicFacts(db,[id]),[]);
 await assert.rejects(changeFacts(db,id,user,body(3)),{status:403});
});
test('family selection emits only opt-in structured outcomes; forged fields and free text never leave',()=>{
 const record={type:'daycare',institutionId:id,name:'가상센터',notes:'비밀',address:'비밀',profile:{condition:'비밀'},questions:[{text:'비밀'}],
  selectedIds:['shuttle.boarding','forged'],results:['shuttle.boarding','support.toilet','forged'].map(id=>({id,outcome:'possible',date:'2026-02-02',answer:'비밀'}))};
 const body={familyVersion:2,title:'비밀',records:[record],includeNotes:true,noteCode:'비밀'};
 assert.equal(shareSnapshot(body).records[0].results,undefined);
 const snapshot=shareSnapshot({...body,includeAnswers:true});
 assert.deepEqual(snapshot.records[0].results,[{id:'shuttle.boarding',outcome:'possible',date:'2026-02-02'}]);
 assert.doesNotMatch(JSON.stringify(snapshot),/비밀|support.toilet|forged/);
 assert.throws(()=>shareSnapshot({...body,records:Array(4).fill(record)}),{code:'share_limit'});
 assert.throws(()=>shareSnapshot({...body,records:[record,record]}));
});

test('only opted-in distance bands survive, never raw location',()=>{
 const record={type:'daycare',institutionId:'101',name:'센터',distanceBand:'1~3km',address:'주소',lat:37};
 const project=(includeDistance,row=record)=>shareSnapshot({familyVersion:2,includeDistance,records:[row]}).records[0];
 assert.equal(project(false).distanceBand,undefined);
 assert.equal(project(true).distanceBand,'1~3km');
 assert.equal(project(true,{...record,distanceBand:'주소'}).distanceBand,undefined);
 assert.equal(project(true).lat,undefined);
});
