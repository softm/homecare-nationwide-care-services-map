import test from 'node:test';
import assert from 'node:assert/strict';
import {environment,client} from './helpers.mjs';
import worker from '../src/index.mjs';
import {random,now} from '../src/security.mjs';
import {cleanConsultations,CONSULTATION_CONSENT} from '../src/consultations.mjs';
const body=()=>({requestId:crypto.randomUUID(),receiptToken:random(),institutionId:'34119000931',institutionName:'테스트 기관',institutionType:'daycare',applicantName:'테스트 신청인',guardianName:'보호자',phone:'010-1234-5678',region:'부천',elderInfo:'어머니, 82세',message:'송영 문의',topics:['송영'],consent:true,consentVersion:CONSULTATION_CONSENT});
const post=(c,data)=>c.call('/api/consultation-requests',{method:'POST',body:data});
const notification=(c,data,action,status)=>c.call('/api/consultation-requests/notification',{method:'POST',body:{requestId:data.requestId,receiptToken:data.receiptToken,action,status}});
test('guest persists before mail, idempotent save and single notification claim',async()=>{
 const env=environment(),c=client(env),data=body();assert.equal((await post(c,data)).status,201);assert.equal((await post(c,data)).status,201);
 assert.equal(env.DB.db.prepare('SELECT count(*) AS n FROM consultation_requests').get().n,1);
 const saved=env.DB.db.prepare('SELECT * FROM consultation_requests').get();assert.equal(saved.user_id,null);assert.notEqual(saved.receipt_hash,data.receiptToken);assert.equal(JSON.parse(saved.payload).phone,'01012345678');
 const grants=await Promise.all([notification(c,data,'start'),notification(c,data,'start')]);assert.equal(grants.filter(x=>x.body.data.sendAllowed).length,1);
 await notification(c,data,'finish','reported_sent');assert.equal((await notification(c,data,'start')).body.data.sendAllowed,false);
 assert.equal((await post(c,{...data,message:'changed'})).status,409);
});
test('required consent, valid categories and phone, bounded strings, honeypot',async()=>{
 for(const patch of [{consent:false},{phone:'abc'},{institutionType:'invalid'},{applicantName:''},{message:'x'.repeat(2001)},{website:'bot'},{topics:['invented']},{receiptToken:'invalid'}]){const env=environment();assert.equal((await post(client(env),{...body(),...patch})).status,400);assert.equal(env.DB.db.prepare('SELECT count(*) AS n FROM consultation_requests').get().n,0);}
 const env=environment();assert.equal((await post(client(env),{...body(),institutionType:'home-care'})).status,201);
});
test('foreign origin, wrong receipt and non-admin cannot read PII',async()=>{
 const env=environment(),c=client(env),data=body();assert.equal((await c.call('/api/consultation-requests',{method:'POST',body:data,headers:{Origin:'https://evil.test'}})).status,403);await post(c,data);
 assert.equal((await notification(c,{...data,receiptToken:random()},'start')).status,404);
 assert.equal((await c.call('/api/admin/consultation-requests')).status,401);
 const session=await c.social();assert.equal((await c.call('/api/admin/consultation-requests')).status,403);
 env.DB.db.prepare('INSERT INTO administrators(user_id,created_at) VALUES(?,?)').run(session.body.data.user.id,now());assert.equal((await c.call('/api/admin/consultation-requests')).body.data[0].payload.applicantName,data.applicantName);
});
test('logged-in ownership cannot be forged; csrf and account deletion apply',async()=>{
 const env=environment(),c=client(env),session=await c.social(),data={...body(),userId:'forged'};
 const denied=await worker.fetch(new Request(env.API_ORIGIN+'/api/consultation-requests',{method:'POST',headers:{Origin:env.WEB_ORIGIN,Cookie:c.cookie,'Content-Type':'application/json'},body:JSON.stringify(data)}),env);assert.equal(denied.status,403);
 assert.equal((await post(c,data)).status,201);assert.equal(env.DB.db.prepare('SELECT user_id FROM consultation_requests').get().user_id,session.body.data.user.id);
 env.DB.db.prepare('DELETE FROM users WHERE id=?').run(session.body.data.user.id);assert.equal(env.DB.db.prepare('SELECT count(*) AS n FROM consultation_requests').get().n,0);
});
test('explicit failures can retry three times; unknown delivery never auto-resends; retention',async()=>{
 const env=environment(),c=client(env),data=body();await post(c,data);
 for(let i=0;i<3;i++){assert.equal((await notification(c,data,'start')).body.data.sendAllowed,true);await notification(c,data,'finish','failed');}
 assert.equal((await notification(c,data,'start')).body.data.sendAllowed,false);
 const other=body();await post(c,other);await notification(c,other,'start');env.DB.db.prepare('UPDATE consultation_requests SET notification_updated_at=? WHERE id=?').run(now()-400,other.requestId);await cleanConsultations(env);assert.equal((await notification(c,other,'start')).body.data.notificationStatus,'unknown');
 env.DB.db.prepare('UPDATE consultation_requests SET expires_at=?').run(now()-1);await cleanConsultations(env);assert.equal(env.DB.db.prepare('SELECT count(*) AS n FROM consultation_requests').get().n,0);
});
