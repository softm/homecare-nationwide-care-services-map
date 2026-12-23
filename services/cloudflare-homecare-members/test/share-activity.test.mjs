import test from 'node:test';import assert from 'node:assert/strict';
import {environment,client} from './helpers.mjs';import {random,now,sha} from '../src/security.mjs'; // SOFTM-SHARE-LINK-REUSE 날짜:20261216 : 구형 토큰 호환 해시를 시험에 재현
const note={type:'daycare',institutionId:'24119001185',name:'테스트 기관',phone:'021234567',status:'preparing',notes:'비공개 메모',questions:[{id:'q1',text:'비용?',answer:'개인 답변',checked:true}],checklist:[],updatedAt:1};
const head=()=>({'X-Care-Guest':random()});
test('anonymous shares persist, separate owners, canonical URLs, unique visit events and revocation',async()=>{
 const env=environment(),a=client(env),b=client(env),h=head();
 const created=await a.call('/api/activity/shares',{method:'POST',headers:h,body:{kind:'detail',type:'daycare',ids:[note.institutionId],title:note.name,url:'https://evil.test',address:'private'}});assert.equal(created.status,201);
 const data=created.body.data;assert.match(data.url,/homecare.test\/care-facility.html\?type=daycare&id=24119001185&sid=/);assert.ok(!data.url.includes('private'));
 assert.equal((await a.call('/api/activity/shares',{headers:h})).body.data[0].url,data.url); // SOFTM-SHARE-LINK-REUSE 날짜:20261216 : 목록도 생성한 URL을 그대로 제공
 assert.equal((await b.call('/api/activity/shares',{headers:head()})).body.data.length,0);
 assert.equal((await b.call('/api/activity/shares/'+data.id,{method:'DELETE',headers:head()})).status,404);
 const visit={id:data.id,eventId:crypto.randomUUID(),visitor:random()};for(let i=0;i<2;i++)assert.equal((await b.call('/api/activity/visit',{method:'POST',body:visit})).status,200);
 const history=await a.call('/api/activity/shares',{headers:h});assert.equal(history.body.data[0].visits,1);assert.equal(env.DB.db.prepare('SELECT COUNT(*) n FROM share_visits').get().n,1);
 assert.equal((await a.call('/api/activity/shares/'+data.id,{method:'PATCH',headers:h,body:{delivery:'copied'}})).status,200);
 await a.call('/api/activity/shares/'+data.id,{method:'DELETE',headers:h});assert.equal((await b.call('/api/activity/visit',{method:'POST',body:visit})).status,404);
});
test('guest family sharing excludes raw notes and answers even with legacy flags, token required and expires',async()=>{
 const env=environment(),c=client(env),h=head();const body={kind:'family',title:'가족',records:[note]};
 let created=(await c.call('/api/activity/shares',{method:'POST',headers:h,body})).body.data;
 let result=await c.call('/api/shared',{method:'POST',body:{token:created.url.split('#')[1],eventId:crypto.randomUUID(),visitor:random()}});assert.equal(result.status,200);assert.equal(result.body.data.records[0].notes,undefined);assert.equal(result.body.data.records[0].phone,undefined);assert.equal(result.body.data.records[0].questions[0].answer,undefined);
 assert.equal((await c.call('/api/activity/visit',{method:'POST',body:{id:created.id,eventId:crypto.randomUUID(),visitor:random()}})).status,404);
 created=(await c.call('/api/activity/shares',{method:'POST',headers:h,body:{...body,includeNotes:true,includeAnswers:true}})).body.data;
 result=await c.call('/api/shared',{method:'POST',body:{token:created.url.split('#')[1]}});assert.equal(result.status,200);
 assert.equal(result.body.data.records[0].notes,undefined);
 assert.deepEqual(result.body.data.records[0].questions[0],{text:'상담 질문 1',checked:true});
 assert.doesNotMatch(JSON.stringify(result.body.data),/비공개 메모|개인 답변|비용\?/);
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

/** SOFTM-SHARE-LINK-REUSE START 날짜:20261216 : 소유자 검증 후 목록·상세·동시 재발급에서 동일 링크를 재사용 */
test('owner detail, list and concurrent reissue reuse a stable family link and revoke it',async()=>{
 const env=environment(),c=client(env),h=head(),other=head();
 const created=(await c.call('/api/activity/shares',{method:'POST',headers:h,body:{kind:'family',title:'가족',records:[note]}})).body.data;
 const path='/api/activity/shares/'+created.id;
 assert.equal((await c.call(path,{headers:other})).status,404);
 assert.equal((await c.call(path+'/reissue',{method:'POST',headers:other,body:{}})).status,404);
 const detail=await c.call(path,{headers:h});assert.equal(detail.status,200);assert.equal(detail.body.data.payload.records[0].name,note.name);assert.equal(detail.body.data.url,created.url);
 const listed=(await c.call('/api/activity/shares',{headers:h})).body.data.find(item=>item.id===created.id);assert.equal(listed.url,created.url);assert.equal('payload' in listed,false);
 const aliases=await Promise.all(Array.from({length:5},()=>c.call(path+'/reissue',{method:'POST',headers:h,body:{}})));
 assert.ok(aliases.every(alias=>alias.status===201&&alias.body.data.url===created.url));
 const stored=env.DB.db.prepare('SELECT token_hash FROM share_activity WHERE id=?').get(created.id).token_hash;
 assert.match(stored,/^[a-f0-9]{64}$/);assert.notEqual(stored,created.url.split('#')[1]);
 assert.equal(env.DB.db.prepare('SELECT COUNT(*) AS total FROM share_activity_tokens WHERE share_id=?').get(created.id).total,0);
 for(const url of [created.url,...aliases.map(alias=>alias.body.data.url)])assert.equal((await c.call('/api/shared',{method:'POST',body:{token:url.split('#')[1]}})).status,200);
 await c.call(path,{method:'DELETE',headers:h});
 assert.equal((await c.call(path,{headers:h})).body.data.url,null);
 for(const url of [created.url,...aliases.map(alias=>alias.body.data.url)])assert.equal((await c.call('/api/shared',{method:'POST',body:{token:url.split('#')[1]}})).status,404);
 assert.equal((await c.call(path+'/reissue',{method:'POST',headers:h,body:{}})).status,404);
});
/** SOFTM-SHARE-LINK-REUSE END */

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

/** SOFTM-SHARE-LINK-REUSE START 날짜:20261216 : 기존 랜덤 토큰 링크를 보존하면서 복원 가능한 별칭은 중복 생성하지 않음 */
test('legacy reissue preserves the original link and reuses its stable alias',async()=>{
 const env=environment(),c=client(env),d=client(env);await c.social('legacy-alias-owner');await d.social('legacy-alias-other');
 const old=(await c.call('/api/me/shares',{method:'POST',body:{title:'기존 공유',records:[note]}})).body.data;
 const path='/api/activity/shares/'+old.id;
 assert.equal((await d.call(path)).status,404);
 assert.equal((await d.call(path+'/reissue',{method:'POST',body:{}})).status,404);
 const detail=await c.call(path);assert.equal(detail.body.data.legacy,true);assert.ok(detail.body.data.url);
 const listed=(await c.call('/api/activity/shares')).body.data.find(item=>item.id===old.id);assert.equal(listed.url,detail.body.data.url);
 const aliases=await Promise.all(Array.from({length:4},()=>c.call(path+'/reissue',{method:'POST',body:{}})));
 assert.ok(aliases.every(alias=>alias.status===201&&alias.body.data.url===detail.body.data.url));
 assert.equal(env.DB.db.prepare('SELECT COUNT(*) AS total FROM legacy_share_tokens WHERE share_id=?').get(old.id).total,1);
 for(const url of [old.url,detail.body.data.url])assert.equal((await d.call('/api/shared',{method:'POST',body:{token:url.split('#')[1]}})).status,200);
 await c.call(path,{method:'DELETE'});
 assert.equal((await c.call(path)).body.data.url,null);
 for(const url of [old.url,detail.body.data.url])assert.equal((await d.call('/api/shared',{method:'POST',body:{token:url.split('#')[1]}})).status,404);
});
/** SOFTM-SHARE-LINK-REUSE END */

/** SOFTM-SHARE-LINK-REUSE START 날짜:20261216 : 기존 활동 토큰 유효성·만료 차단과 비밀키 누락의 실패 폐쇄를 검증 */
test('legacy activity tokens remain valid beside the stable family URL',async()=>{
 const env=environment(),c=client(env),h=head();
 const created=(await c.call('/api/activity/shares',{method:'POST',headers:h,body:{kind:'family',records:[note]}})).body.data;
 const oldToken=random(),oldUrl=`${env.WEB_ORIGIN}/care-share.html#${oldToken}`;
 env.DB.db.prepare('UPDATE share_activity SET token_hash=? WHERE id=?').run(await sha(oldToken),created.id);
 const detail=(await c.call('/api/activity/shares/'+created.id,{headers:h})).body.data;
 const reissued=(await c.call('/api/activity/shares/'+created.id+'/reissue',{method:'POST',headers:h,body:{}})).body.data;
 assert.equal(reissued.url,detail.url);assert.notEqual(reissued.url,oldUrl);
 for(const token of [oldToken,reissued.url.split('#')[1]])assert.equal((await c.call('/api/shared',{method:'POST',body:{token}})).status,200);
});

/** SOFTM-SHARE-LINK-REUSE START 날짜:20261216 : 키 교체 뒤 기존 링크와 신규 안정 링크를 모두 유지 */
test('key rotation preserves old family links and reuses the new stable URL',async()=>{
 const env=environment(),c=client(env),h=head();
 const created=(await c.call('/api/activity/shares',{method:'POST',headers:h,body:{kind:'family',records:[note]}})).body.data;
 const oldToken=created.url.split('#')[1];env.SHARE_URL_SECRET=random();
 const detail=(await c.call('/api/activity/shares/'+created.id,{headers:h})).body.data;
 const reissued=(await c.call('/api/activity/shares/'+created.id+'/reissue',{method:'POST',headers:h,body:{}})).body.data;
 assert.equal(detail.url,reissued.url);assert.notEqual(detail.url,created.url);
 for(const token of [oldToken,detail.url.split('#')[1]])assert.equal((await c.call('/api/shared',{method:'POST',body:{token}})).status,200);
 assert.equal(env.DB.db.prepare('SELECT COUNT(*) AS total FROM share_activity_tokens WHERE share_id=?').get(created.id).total,1);
});
/** SOFTM-SHARE-LINK-REUSE END */

test('expired family shares expose no URL and cannot be reissued',async()=>{
 const env=environment(),c=client(env),h=head();
 const created=(await c.call('/api/activity/shares',{method:'POST',headers:h,body:{kind:'family',records:[note]}})).body.data;
 env.DB.db.prepare('UPDATE share_activity SET expires_at=? WHERE id=?').run(now()-1,created.id);
 assert.equal((await c.call('/api/activity/shares/'+created.id,{headers:h})).body.data.url,null);
 assert.equal((await c.call('/api/activity/shares/'+created.id+'/reissue',{method:'POST',headers:h,body:{}})).status,404);
});

test('family link creation fails closed without a valid HMAC secret',async()=>{
 const env=environment(),c=client(env),h=head();env.SHARE_URL_SECRET='missing-or-invalid';
 const result=await c.call('/api/activity/shares',{method:'POST',headers:h,body:{kind:'family',records:[note]}});
 assert.equal(result.status,503);assert.equal(env.DB.db.prepare('SELECT COUNT(*) AS total FROM share_activity').get().total,0);
});
/** SOFTM-SHARE-LINK-REUSE END */

/** SOFTM-SHARE-METADATA-FALLBACK START 날짜:20261216 : 키 부재에도 소유자 이력은 유지하고 쓰기 작업은 변경 없이 실패 */
test('missing family URL secret preserves owner metadata and leaves create and reissue fail-closed',async()=>{
 const env=environment(),c=client(env),h=head();
 const created=(await c.call('/api/activity/shares',{method:'POST',headers:h,body:{kind:'family',records:[note]}})).body.data;
 const path='/api/activity/shares/'+created.id;
 const before=env.DB.db.prepare('SELECT id,token_hash,payload,expires_at,revoked_at FROM share_activity WHERE id=?').get(created.id);
 const aliasCount=env.DB.db.prepare('SELECT COUNT(*) AS total FROM share_activity_tokens WHERE share_id=?').get(created.id).total;
 const activityCount=env.DB.db.prepare('SELECT COUNT(*) AS total FROM share_activity').get().total;
 delete env.SHARE_URL_SECRET;

 const listing=await c.call('/api/activity/shares',{headers:h});
 assert.equal(listing.status,200);
 const item=listing.body.data.find(entry=>entry.id===created.id);
 assert.equal(item.url,null);assert.equal(item.urlStatus,'unavailable');assert.equal('payload' in item,false);
 const detail=await c.call(path,{headers:h});
 assert.equal(detail.status,200);assert.equal(detail.body.data.url,null);assert.equal(detail.body.data.urlStatus,'unavailable');
 assert.equal(detail.body.data.payload.records[0].name,note.name);

 const reissued=await c.call(path+'/reissue',{method:'POST',headers:h,body:{}});
 assert.equal(reissued.status,503);assert.equal(reissued.body.error.code,'share_url_unavailable');
 const attemptedCreate=await c.call('/api/activity/shares',{method:'POST',headers:h,body:{kind:'family',records:[note]}});
 assert.equal(attemptedCreate.status,503);assert.equal(attemptedCreate.body.error.code,'share_url_unavailable');
 assert.deepEqual(env.DB.db.prepare('SELECT id,token_hash,payload,expires_at,revoked_at FROM share_activity WHERE id=?').get(created.id),before);
 assert.equal(env.DB.db.prepare('SELECT COUNT(*) AS total FROM share_activity_tokens WHERE share_id=?').get(created.id).total,aliasCount);
 assert.equal(env.DB.db.prepare('SELECT COUNT(*) AS total FROM share_activity').get().total,activityCount);
});
test('missing family URL secret preserves legacy share metadata and original link',async()=>{
 const env=environment(),c=client(env);await c.social('metadata-fallback-legacy');
 const created=(await c.call('/api/me/shares',{method:'POST',body:{title:'기존 가족 공유',records:[note]}})).body.data;
 const before=env.DB.db.prepare('SELECT id,token_hash,payload,expires_at,revoked_at FROM shares WHERE id=?').get(created.id);
 delete env.SHARE_URL_SECRET;

 const listing=await c.call('/api/activity/shares');
 const item=listing.body.data.find(entry=>entry.id===created.id);
 assert.equal(item.url,null);assert.equal(item.urlStatus,'unavailable');assert.equal(item.legacy,true);
 const detail=await c.call('/api/activity/shares/'+created.id);
 assert.equal(detail.status,200);assert.equal(detail.body.data.url,null);assert.equal(detail.body.data.urlStatus,'unavailable');
 assert.equal(detail.body.data.payload.records[0].name,note.name);
 const reissued=await c.call('/api/activity/shares/'+created.id+'/reissue',{method:'POST',body:{}});
 assert.equal(reissued.status,503);assert.equal(reissued.body.error.code,'share_url_unavailable');
 assert.equal((await c.call('/api/shared',{method:'POST',body:{token:created.url.split('#')[1]}})).status,200);
 assert.deepEqual(env.DB.db.prepare('SELECT id,token_hash,payload,expires_at,revoked_at FROM shares WHERE id=?').get(created.id),before);
 assert.equal(env.DB.db.prepare('SELECT COUNT(*) AS total FROM legacy_share_tokens WHERE share_id=?').get(created.id).total,0);
});
test('metadata fallback does not hide unrelated family data errors',async()=>{
 const env=environment(),c=client(env),h=head();
 const created=(await c.call('/api/activity/shares',{method:'POST',headers:h,body:{kind:'family',records:[note]}})).body.data;
 delete env.SHARE_URL_SECRET;
 env.DB.db.prepare('UPDATE share_activity SET payload=NULL WHERE id=?').run(created.id);
 const result=await c.call('/api/activity/shares',{headers:h});
 assert.equal(result.status,503);assert.equal(result.body.error.code,'share_unavailable');
});
/** SOFTM-SHARE-METADATA-FALLBACK END */
