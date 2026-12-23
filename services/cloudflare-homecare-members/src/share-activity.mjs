import {fail,now,sha,sql,id,random,text,rateLimit} from './security.mjs';
import {TYPES,shareSnapshot} from './workspace.mjs';
const proof=/^[A-Za-z0-9_-]{43}$/;
const shareUrlSecretPattern=/^[A-Za-z0-9_-]{43}$/; // SOFTM-SHARE-LINK-REUSE 날짜:20261216 : 256비트 링크 키 형식을 강제
export async function guestOwner(request){const raw=request.headers.get('X-Care-Guest');if(!proof.test(raw||''))fail('guest_required','이 브라우저의 저장 권한을 확인해 주세요.',401);return sha('guest:'+raw);}
async function owner(request,user){return user?{uid:user.id,guest:null}:{uid:null,guest:await guestOwner(request)};}
/** SOFTM-SHARE-LINK-REUSE START 날짜:20261216 : 토큰 원문을 저장하지 않고 기존 공유 URL을 안정적으로 재사용 */
async function stableFamilyToken(env,sid){
 const secret=env.SHARE_URL_SECRET;
 if(typeof secret!=='string'||!shareUrlSecretPattern.test(secret))fail('share_url_unavailable','공유 링크 보안 설정을 확인해 주세요.',503);
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signature=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(`care-share:v1:${sid}`));
 return Buffer.from(signature).toString('base64url');
}
async function familyShareUrls(env,rows,legacy=false){
 const active=rows.filter(row=>!row.revoked_at&&row.expires_at>now());
 if(!active.length)return new Map();
 if(active.some(row=>!row.payload))fail('share_unavailable','공유 내용을 확인할 수 없습니다.',503);
 const tokens=await Promise.all(active.map(async row=>({row,token:await stableFamilyToken(env,row.id)})));
 const createdAt=now();
 const statements=tokens.map(async ({row,token})=>{
  const hash=await sha(token);
  if(legacy)return sql(env.DB,`INSERT OR IGNORE INTO legacy_share_tokens(token_hash,share_id,created_at)
   SELECT ?,id,? FROM shares WHERE id=? AND revoked_at IS NULL AND expires_at>? AND payload IS NOT NULL`,hash,createdAt,row.id,createdAt);
  if(row.token_hash===hash)return null;
  return sql(env.DB,`INSERT OR IGNORE INTO share_activity_tokens(token_hash,share_id,created_at)
   SELECT ?,id,? FROM share_activity WHERE id=? AND kind='family' AND revoked_at IS NULL AND expires_at>? AND payload IS NOT NULL`,hash,createdAt,row.id,createdAt);
 });
 const prepared=await Promise.all(statements);
 const writes=prepared.filter(Boolean);
 if(writes.length)await env.DB.batch(writes);
 return new Map(tokens.map(({row,token})=>[row.id,`${env.WEB_ORIGIN}/care-share.html#${token}`]));
}
/** SOFTM-SHARE-LINK-REUSE END */
/** SOFTM-SHARE-METADATA-FALLBACK START 날짜:20261216 : 키 설정 오류만 링크 생성을 생략하고 다른 오류는 유지 */
async function availableFamilyShareUrls(env,rows,legacy=false){
 try{return {urls:await familyShareUrls(env,rows,legacy),unavailable:false};}
 catch(error){if(error?.code!=='share_url_unavailable')throw error;return {urls:new Map(),unavailable:true};}
}
/** SOFTM-SHARE-METADATA-FALLBACK END */
function target(body){
 if(!TYPES.includes(body.type))fail('invalid_type','기관 유형을 확인해 주세요.');
 const ids=body.ids;if(!Array.isArray(ids)||!ids.length||ids.length>200||ids.some(v=>typeof v!=='string'||!/^[A-Za-z0-9_=-]{1,160}$/.test(v)))fail('invalid_ids','공유할 기관을 확인해 주세요.');
 if(body.kind==='detail'&&ids.length!==1)fail('invalid_ids','기관 한 곳을 선택해 주세요.');
 return body.kind==='detail'?'care-facility.html?'+new URLSearchParams({type:body.type,id:ids[0]}):'index.html?'+new URLSearchParams({type:body.type,basket:'v1.'+[...new Set(ids)].join(',')});
}
/** SOFTM-SHARE-LINK-REUSE START 날짜:20261216 : 생성·조회·재발급이 같은 검증된 URL을 제공 */
export async function createShare(request,env,user,body){
 await rateLimit(request,env,'activity-create',60);const o=await owner(request,user);
 if(!['detail','basket','family'].includes(body.kind))fail('invalid_kind','공유 종류를 확인해 주세요.');
 const sid=id(),secret=body.kind==='family'?await stableFamilyToken(env,sid):null,time=now(),path=body.kind==='family'?'':target(body),payload=body.kind==='family'?JSON.stringify(shareSnapshot(body)):null;
 await sql(env.DB,'INSERT INTO share_activity(id,user_id,guest_hash,kind,title,target,payload,token_hash,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?)',sid,o.uid,o.guest,body.kind,text(body.title,100)||'돌봄한눈 공유',path,payload,secret?await sha(secret):null,time,time+(secret?7:90)*86400).run();
 return {id:sid,url:secret?`${env.WEB_ORIGIN}/care-share.html#${secret}`:`${env.WEB_ORIGIN}/${path}&sid=${sid}`,expiresAt:time+(secret?7:90)*86400};
}
export async function listShares(request,env,user){
 const o=await owner(request,user),activity=(await sql(env.DB,`SELECT a.id,a.kind,a.title,a.target,a.payload,a.token_hash,a.delivery,a.created_at,a.expires_at,a.revoked_at,COUNT(v.event_id) visits,MAX(v.visited_at) viewed_at FROM share_activity a LEFT JOIN share_visits v ON v.share_id=a.id WHERE (a.user_id=? OR a.guest_hash=?) GROUP BY a.id ORDER BY a.created_at DESC LIMIT 200`,o.uid,o.guest).all()).results;
 /** SOFTM-SHARE-METADATA-FALLBACK START 날짜:20261216 : 활성 가족 링크만 URL unavailable로 표시하고 기존 메타데이터는 유지 */
 const {urls:activityUrls,unavailable:activityUrlsUnavailable}=await availableFamilyShareUrls(env,activity.filter(row=>row.kind==='family'));
 const items=activity.map(({payload,token_hash,...row})=>({...row,url:row.kind==='family'?activityUrls.get(row.id)||null:!row.revoked_at&&row.expires_at>now()?`${env.WEB_ORIGIN}/${row.target}&sid=${row.id}`:null,...(row.kind==='family'&&activityUrlsUnavailable&&!row.revoked_at&&row.expires_at>now()?{urlStatus:'unavailable'}:{})}));
 if(user){const old=(await sql(env.DB,'SELECT id,payload,created_at,expires_at,viewed_at,revoked_at,retained_title FROM shares WHERE user_id=?',user.id).all()).results;const {urls:oldUrls,unavailable:oldUrlsUnavailable}=await availableFamilyShareUrls(env,old,true);for(const row of old){const payload=row.payload?JSON.parse(row.payload):{};items.push({id:row.id,kind:'family',title:row.retained_title||payload.title||'가족 공유',url:oldUrls.get(row.id)||null,...(oldUrlsUnavailable&&!row.revoked_at&&row.expires_at>now()?{urlStatus:'unavailable'}:{}),revoked_at:row.revoked_at,delivery:'prepared',created_at:row.created_at,expires_at:row.expires_at,viewed_at:row.viewed_at,visits:null,legacy:true});}}
 /** SOFTM-SHARE-METADATA-FALLBACK END */
 return items.sort((a,b)=>b.created_at-a.created_at).slice(0,200);
}

export async function getShare(request,env,user,sid){
 const o=await owner(request,user);
 const row=await sql(env.DB,'SELECT id,kind,title,target,payload,token_hash,created_at,expires_at,revoked_at FROM share_activity WHERE id=? AND (user_id=? OR guest_hash=?)',sid,o.uid,o.guest).first();
 if(!row){
  const legacy=user?await sql(env.DB,'SELECT id,payload,created_at,expires_at,viewed_at,revoked_at,retained_title FROM shares WHERE id=? AND user_id=?',sid,user.id).first():null;
  if(!legacy)fail('not_found','공유 기록을 찾지 못했습니다.',404);
  const payload=legacy.payload?JSON.parse(legacy.payload):{};
  /** SOFTM-SHARE-METADATA-FALLBACK START 날짜:20261216 : 기존 계정 링크 이력도 키 오류로 숨기지 않음 */
  const {urls,unavailable}=await availableFamilyShareUrls(env,[legacy],true);
  const url=urls.get(sid)||null;
  return {...legacy,kind:'family',title:legacy.retained_title||payload.title||'가족 공유',payload,url,...(unavailable&&!legacy.revoked_at&&legacy.expires_at>now()?{urlStatus:'unavailable'}:{}),legacy:true};
  /** SOFTM-SHARE-METADATA-FALLBACK END */
 }
 /** SOFTM-SHARE-METADATA-FALLBACK START 날짜:20261216 : 소유권·활성 확인 후 키 오류만 URL 상태로 반환 */
 const familyUrls=row.kind==='family'?await availableFamilyShareUrls(env,[row]):null;
 const url=row.kind==='family'?familyUrls.urls.get(sid)||null:!row.revoked_at&&row.expires_at>now()?`${env.WEB_ORIGIN}/${row.target}&sid=${row.id}`:null;
 const {token_hash,...details}=row;
 return {...details,payload:row.payload?JSON.parse(row.payload):null,url,...(familyUrls?.unavailable&&!row.revoked_at&&row.expires_at>now()?{urlStatus:'unavailable'}:{})};
 /** SOFTM-SHARE-METADATA-FALLBACK END */
}
export async function reissueShare(request,env,user,sid){
 await rateLimit(request,env,'activity-reissue',30);
 const row=await getShare(request,env,user,sid);
 if(row.revoked_at||row.expires_at<=now())fail('share_expired','공유가 만료되었거나 중단되었습니다.',404);
 if(row.urlStatus==='unavailable')fail('share_url_unavailable','공유 링크 보안 설정을 확인해 주세요.',503); // SOFTM-SHARE-METADATA-FALLBACK 날짜:20261216 : 재발급은 키가 없으면 URL 생성 없이 실패 폐쇄
 return {id:sid,url:row.url,expiresAt:row.expires_at};
}
/** SOFTM-SHARE-LINK-REUSE END */

export async function changeShare(request,env,user,sid,body){
 const o=await owner(request,user),row=await sql(env.DB,'SELECT id FROM share_activity WHERE id=? AND (user_id=? OR guest_hash=?)',sid,o.uid,o.guest).first();if(!row){if(user&&request.method==='DELETE'&&await sql(env.DB,'SELECT id FROM shares WHERE id=? AND user_id=?',sid,user.id).first()){await sql(env.DB,"UPDATE shares SET revoked_at=COALESCE(revoked_at,?),retained_title=COALESCE(retained_title,json_extract(payload,'$.title')),payload='{}' WHERE id=? AND user_id=?",now(),sid,user.id).run();return {saved:true};}fail('not_found','공유 기록을 찾지 못했습니다.',404);}
 if(request.method==='DELETE')await sql(env.DB,'UPDATE share_activity SET revoked_at=?,payload=NULL WHERE id=?',now(),sid).run();
 else {if(!['shared','copied','cancelled','failed'].includes(body.delivery))fail('invalid_delivery','공유 상태를 확인해 주세요.');await sql(env.DB,'UPDATE share_activity SET delivery=? WHERE id=?',body.delivery,sid).run();}
 return {saved:true};
}
async function logVisit(env,row,body,request,user){
 if(user&&row.user_id===user.id)return;
 const guest=request.headers.get('X-Care-Guest');
 if(row.guest_hash&&proof.test(guest||'')&&row.guest_hash===await sha('guest:'+guest))return;
 if(!/^[a-f0-9-]{36}$/i.test(body.eventId||'')||!proof.test(body.visitor||''))fail('invalid_visit','방문 정보를 확인해 주세요.');
 await sql(env.DB,'INSERT INTO share_visits(share_id,event_id,visitor_hash,visited_at) VALUES(?,?,?,?) ON CONFLICT(share_id,event_id) DO NOTHING',row.id,body.eventId,await sha(row.id+':'+body.visitor),now()).run();
}
export async function visitShare(request,env,body,user=null){await rateLimit(request,env,'activity-visit',180);const row=await sql(env.DB,"SELECT * FROM share_activity WHERE id=? AND kind!='family' AND revoked_at IS NULL AND expires_at>?",text(body.id,80),now()).first();if(!row)fail('share_expired','공유 기록이 만료되었거나 중단되었습니다.',404);await logVisit(env,row,body,request,user);return {recorded:true};}
export async function resolveFamily(request,env,body,user=null){
 if(!proof.test(body.token||''))return null;
 const hash=await sha(body.token);
 const row=await sql(env.DB,"SELECT a.* FROM share_activity a WHERE a.kind='family' AND (a.token_hash=? OR a.id=(SELECT share_id FROM share_activity_tokens WHERE token_hash=?))",hash,hash).first();if(!row)return null;
 if(row.revoked_at||row.expires_at<=now())fail('share_expired','공유가 만료되었거나 중단되었습니다.',404);
 if(body.eventId)await logVisit(env,row,body,request,user);
 return {...JSON.parse(row.payload),expiresAt:row.expires_at};
}
export async function cleanActivity(env){await env.DB.batch([sql(env.DB,'UPDATE share_activity SET payload=NULL WHERE expires_at<=? AND payload IS NOT NULL',now()),sql(env.DB,'DELETE FROM guest_records WHERE expires_at<=?',now())]);}
