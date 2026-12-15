import test from 'node:test';import assert from 'node:assert/strict';
import {environment,client} from './helpers.mjs';import {random,now} from '../src/security.mjs';
const note={type:'daycare',institutionId:'24119001185',name:'테스트 기관',phone:'021234567',status:'preparing',notes:'비공개 메모',questions:[{id:'q1',text:'비용?',answer:'개인 답변',checked:true}],checklist:[],updatedAt:1};
const head=()=>({'X-Care-Guest':random()});
test('anonymous shares persist, separate owners, canonical URLs, unique visit events and revocation',async()=>{
 const env=environment(),a=client(env),b=client(env),h=head();
 const created=await a.call('/api/activity/shares',{method:'POST',headers:h,body:{kind:'detail',type:'daycare',ids:[note.institutionId],title:note.name,url:'https://evil.test',address:'private'}});assert.equal(created.status,201);
 const data=created.body.data;assert.match(data.url,/homecare.test\/care-facility.html\?type=daycare&id=24119001185&sid=/);assert.ok(!data.url.includes('private'));
 assert.equal((await b.call('/api/activity/shares',{headers:head()})).body.data.length,0);
 assert.equal((await b.call('/api/activity/shares/'+data.id,{method:'DELETE',headers:head()})).status,404);
 const visit={id:data.id,eventId:crypto.randomUUID(),visitor:random()};for(let i=0;i<2;i++)assert.equal((await b.call('/api/activity/visit',{method:'POST',body:visit})).status,200);
 const history=await a.call('/api/activity/shares',{headers:h});assert.equal(history.body.data[0].visits,1);assert.equal(env.DB.db.prepare('SELECT COUNT(*) n FROM share_visits').get().n,1);
 assert.equal((await a.call('/api/activity/shares/'+data.id,{method:'PATCH',headers:h,body:{delivery:'copied'}})).status,200);
 await a.call('/api/activity/shares/'+data.id,{method:'DELETE',headers:h});assert.equal((await b.call('/api/activity/visit',{method:'POST',body:visit})).status,404);
});
test('guest family sharing explicitly includes selected private fields only, token required and expires',async()=>{
 const env=environment(),c=client(env),h=head();const body={kind:'family',title:'가족',records:[note]};
 let created=(await c.call('/api/activity/shares',{method:'POST',headers:h,body})).body.data;
 let result=await c.call('/api/shared',{method:'POST',body:{token:created.url.split('#')[1],eventId:crypto.randomUUID(),visitor:random()}});assert.equal(result.status,200);assert.equal(result.body.data.records[0].notes,undefined);assert.equal(result.body.data.records[0].phone,undefined);assert.equal(result.body.data.records[0].questions[0].answer,undefined);
 assert.equal((await c.call('/api/activity/visit',{method:'POST',body:{id:created.id,eventId:crypto.randomUUID(),visitor:random()}})).status,404);
 created=(await c.call('/api/activity/shares',{method:'POST',headers:h,body:{...body,includeNotes:true,includeAnswers:true}})).body.data;
 result=await c.call('/api/shared',{method:'POST',body:{token:created.url.split('#')[1]}});assert.equal(result.body.data.records[0].notes,note.notes);assert.equal(result.body.data.records[0].questions[0].answer,'개인 답변');
 env.DB.db.prepare('UPDATE share_activity SET expires_at=? WHERE id=?').run(now()-1,created.id);assert.equal((await c.call('/api/shared',{method:'POST',body:{token:created.url.split('#')[1]}})).status,404);
});
test('guest notes persist, isolate owners, reject stale revision and allow deletion snapshot',async()=>{
 const env=environment(),c=client(env),h=head();assert.equal((await c.call('/api/guest/records')).status,401);
 let r=await c.call('/api/guest/records',{method:'PUT',headers:{...h,'If-Match':'0'},body:{records:[note]}});assert.equal(r.status,200);assert.equal(r.body.data.revision,1);
 r=await c.call('/api/guest/records',{headers:h});assert.equal(r.body.data.records[0].notes,note.notes);
 assert.equal((await c.call('/api/guest/records',{headers:head()})).body.data.records.length,0);
 assert.equal((await c.call('/api/guest/records',{method:'PUT',headers:{...h,'If-Match':'0'},body:{records:[]}})).status,409);
 assert.equal((await c.call('/api/guest/records',{method:'PUT',headers:{...h,'If-Match':'1'},body:{records:[]}})).status,200);
 assert.equal((await c.call('/api/guest/records',{headers:h})).body.data.records.length,0);
});
test('signed in ownership overrides forged guest key and refuses invalid origin',async()=>{
 const env=environment(),c=client(env),d=client(env),h=head();await c.social('alice');await d.social('bob');
 const created=await c.call('/api/activity/shares',{method:'POST',headers:h,body:{kind:'basket',type:'daycare',ids:[note.institutionId]}});assert.equal(created.status,201);
 assert.equal((await d.call('/api/activity/shares',{headers:h})).body.data.length,0);
 assert.equal((await c.call('/api/activity/shares',{method:'POST',headers:{...h,Origin:'https://evil.test'},body:{kind:'basket',type:'daycare',ids:[note.institutionId]}})).status,403);
 assert.equal((await client(env).call('/api/activity/shares',{headers:h})).body.data.length,0);
});
test('legacy family links remain manageable and expired account cookies allow guest capabilities',async()=>{
 const env=environment(),c=client(env);await c.social('legacy');
 const old=await c.call('/api/me/shares',{method:'POST',body:{title:'기존 공유',records:[note]}});assert.equal(old.status,201);
 const history=await c.call('/api/activity/shares');assert.equal(history.body.data[0].legacy,true);
 assert.equal((await c.call('/api/activity/shares/'+old.body.data.id,{method:'DELETE'})).status,200);
 assert.equal((await c.call('/api/shared',{method:'POST',body:{token:old.body.data.url.split('#')[1]}})).status,404);
 env.DB.db.prepare('DELETE FROM sessions').run();const h=head();
 assert.equal((await c.call('/api/activity/shares',{method:'POST',headers:h,body:{kind:'detail',type:'daycare',ids:[note.institutionId]}})).status,201);
 assert.equal((await c.call('/api/guest/records',{method:'PUT',headers:{...h,'If-Match':'0'},body:{records:[note]}})).status,200);
});

test('owner detail and reissue preserve original family link and revoke all aliases',async()=>{
 const env=environment(),c=client(env),h=head(),other=head();
 const created=(await c.call('/api/activity/shares',{method:'POST',headers:h,body:{kind:'family',title:'가족',records:[note]}})).body.data;
 const path='/api/activity/shares/'+created.id;
 assert.equal((await c.call(path,{headers:other})).status,404);
 assert.equal((await c.call(path+'/reissue',{method:'POST',headers:other,body:{}})).status,404);
 const detail=await c.call(path,{headers:h});assert.equal(detail.status,200);assert.equal(detail.body.data.payload.records[0].name,note.name);
 const alias=await c.call(path+'/reissue',{method:'POST',headers:h,body:{}});assert.equal(alias.status,201);
 assert.notEqual(alias.body.data.url,created.url);
 for(const url of [created.url,alias.body.data.url])assert.equal((await c.call('/api/shared',{method:'POST',body:{token:url.split('#')[1]}})).status,200);
 await c.call(path,{method:'DELETE',headers:h});
 for(const url of [created.url,alias.body.data.url])assert.equal((await c.call('/api/shared',{method:'POST',body:{token:url.split('#')[1]}})).status,404);
 assert.equal((await c.call(path+'/reissue',{method:'POST',headers:h,body:{}})).status,404);
});

test('verified guest owner visits are excluded while other visitors count',async()=>{
 const env=environment(),c=client(env),h=head();
 const created=(await c.call('/api/activity/shares',{method:'POST',headers:h,body:{kind:'detail',type:'daycare',ids:[note.institutionId]}})).body.data;
 for(const headers of [h,head()])assert.equal((await c.call('/api/activity/visit',{method:'POST',headers,body:{id:created.id,eventId:crypto.randomUUID(),visitor:random()}})).status,200);
 assert.equal((await c.call('/api/activity/shares',{headers:h})).body.data[0].visits,1);
});
test('authenticated owner family views do not count',async()=>{
 const env=environment(),c=client(env),d=client(env);await c.social('owner-visit');await d.social('other-visit');
 const created=(await c.call('/api/activity/shares',{method:'POST',body:{kind:'family',records:[note]}})).body.data;
 for(const viewer of [c,d])assert.equal((await viewer.call('/api/shared',{method:'POST',body:{token:created.url.split('#')[1],eventId:crypto.randomUUID(),visitor:random()}})).status,200);
 assert.equal((await c.call('/api/activity/shares')).body.data[0].visits,1);
});

test('legacy reissue retains original token and inherits revocation',async()=>{
 const env=environment(),c=client(env),d=client(env);await c.social('legacy-alias-owner');await d.social('legacy-alias-other');
 const old=(await c.call('/api/me/shares',{method:'POST',body:{title:'기존 공유',records:[note]}})).body.data;
 const path='/api/activity/shares/'+old.id;
 assert.equal((await d.call(path)).status,404);
 assert.equal((await d.call(path+'/reissue',{method:'POST',body:{}})).status,404);
 assert.equal((await c.call(path)).body.data.legacy,true);
 const alias=await c.call(path+'/reissue',{method:'POST',body:{}});assert.equal(alias.status,201);
 for(const url of [old.url,alias.body.data.url])assert.equal((await d.call('/api/shared',{method:'POST',body:{token:url.split('#')[1]}})).status,200);
 await c.call(path,{method:'DELETE'});
 for(const url of [old.url,alias.body.data.url])assert.equal((await d.call('/api/shared',{method:'POST',body:{token:url.split('#')[1]}})).status,404);
});
