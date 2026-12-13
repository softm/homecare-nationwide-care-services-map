import test from 'node:test';import assert from 'node:assert/strict';
import {environment,client} from './helpers.mjs';import {random,now} from '../src/security.mjs';
import {INSTITUTION_CONSENT} from '../src/consultation-inbox.mjs';
const institutionId='34119000931';
const body=(id=institutionId)=>({requestId:crypto.randomUUID(),receiptToken:random(),institutionId:id,institutionName:'테스트 기관',institutionType:'daycare',applicantName:'신청인',phone:'01012345678',message:'테스트 상담',topics:[],consent:true,consentVersion:INSTITUTION_CONSENT,institutionConsent:true});
async function member(env,name='owner',id=institutionId,role='owner',status='approved'){
 const c=client(env),result=await c.signup('institution',name),uid=result.body.data.user.id;
 env.DB.db.prepare("UPDATE users SET onboarding='complete' WHERE id=?").run(uid);
 env.INSTITUTIONS_DB.db.prepare("INSERT OR IGNORE INTO institutions(id,name) VALUES(?,?)").run(id,'테스트 기관');
 env.INSTITUTIONS_DB.db.prepare('INSERT INTO institution_memberships(institution_id,user_id,role,status) VALUES(?,?,?,?)').run(id,uid,role,status);return {c,uid};
}
const save=(env,b)=>client(env).call('/api/consultation-requests',{method:'POST',body:b});
const route=id=>'/api/institution-inbox/'+id;
test('only new institution consent creates inbox; legacy cannot be backfilled by replay',async()=>{
 const env=environment(),old={...body(),consentVersion:'consultation-20261214'};
 assert.equal((await save(env,old)).status,201);assert.equal(env.DB.db.prepare('SELECT count(*) n FROM consultation_inbox').get().n,0);
 assert.equal((await save(env,{...old,consentVersion:INSTITUTION_CONSENT})).status,409);
 assert.equal(env.DB.db.prepare('SELECT count(*) n FROM consultation_inbox').get().n,0);
 assert.equal((await save(env,{...body(),institutionConsent:false})).status,400);
 const b=body();assert.equal((await save(env,b)).status,201);await save(env,b);assert.equal(env.DB.db.prepare('SELECT count(*) n FROM consultation_inbox').get().n,1);
});
test('guest, personal, pending, viewer, revoked and other institutions cannot access private consultation',async()=>{
 const env=environment();await save(env,body());assert.equal((await client(env).call(route(institutionId))).status,401);
 const person=client(env);await person.social();assert.equal((await person.call(route(institutionId))).status,403);
 for(const [role,status]of [['owner','pending'],['viewer','approved'],['owner','revoked']]){const {c}=await member(env,role+status,institutionId,role,status);assert.equal((await c.call(route(institutionId))).status,403);}
 const other=await member(env,'other','34119000000');assert.equal((await other.c.call(route(institutionId))).status,403);
 const {c}=await member(env);const found=await c.call(route(institutionId));assert.equal(found.status,200);assert.equal(found.body.data.items[0].payload.applicantName,'신청인');assert.equal(found.body.data.items[0].receipt_hash,undefined);
 env.INSTITUTIONS_DB.db.prepare("UPDATE institutions SET status='suspended' WHERE id=?").run(institutionId);assert.equal((await c.call(route(institutionId))).status,403);
});
test('read state and institution identity are enforced; receiver is per member and sms is unavailable',async()=>{
 const env=environment(),b=body();await save(env,b);const {c,uid}=await member(env),other=await member(env,'other','34119000000');
 const patch={method:'PATCH',body:{status:'completed'}};
 assert.equal((await other.c.call(route('34119000000')+'/'+b.requestId,patch)).status,404);
 assert.equal((await c.call(route(institutionId)+'/'+b.requestId,patch)).status,200);
 assert.equal((await c.call('/api/institution-inbox')).body.data[0].unread,0);
 const settings=route(institutionId)+'/receivers';assert.equal((await c.call(settings,{method:'PUT',body:{phone:'01012345678',smsEnabled:true}})).status,409);
 assert.equal((await c.call(settings,{method:'PUT',body:{phone:'01012345678',smsEnabled:false}})).status,200);
 const editor=await member(env,'editor',institutionId,'editor');assert.equal((await editor.c.call(settings)).body.data.phone,'');
 env.DB.db.prepare('DELETE FROM users WHERE id=?').run(uid);assert.equal(env.DB.db.prepare('SELECT count(*) n FROM consultation_receivers').get().n,0);
});
test('expired rows disappear from counts and lists; stable cursor pagination and payload escaping boundary',async()=>{
 const env=environment(),{c}=await member(env),b=body();b.applicantName='<img src=x onerror=alert(1)>';await save(env,b);
 const data=(await c.call(route(institutionId))).body.data;assert.equal(data.items[0].payload.applicantName,b.applicantName);
 assert.equal((await c.call(route(institutionId)+'?before='+data.items[0].seq)).body.data.items.length,0);
 assert.equal((await c.call(route(institutionId)+'?before=bad')).status,400);
 env.DB.db.prepare('UPDATE consultation_requests SET expires_at=?').run(now()-1);assert.equal((await c.call(route(institutionId))).body.data.items.length,0);assert.equal((await c.call('/api/institution-inbox')).body.data[0].unread,0);
});
