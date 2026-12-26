import {submitted} from './consultation-funnel.mjs';
import {INSTITUTION_CONSENT} from './consultation-inbox.mjs';
import {fail,now,sha,equal,sql,rateLimit} from './security.mjs';

export const CONSULTATION_CONSENT='consultation-20261214';
export const TYPES=['daycare','facility','home-care','home-nursing','home-bath','short-stay','welfare-equipment','dementia','nursing-hospital'];
function field(value,name,max,required=false){
 if(value==null&&!required)return '';
 if(typeof value!=='string'||value.trim().length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))fail('invalid_consultation',`${name}을 확인해 주세요.`);
 const result=value.trim();if(required&&!result)fail('invalid_consultation',`${name}을 입력해 주세요.`);return result;
}
function credentials(body){
 if(!/^[a-f0-9-]{36}$/i.test(body.requestId||'')||!/^[A-Za-z0-9_-]{43}$/.test(body.receiptToken||''))fail('invalid_receipt','접수 정보를 확인해 주세요.');
 return {id:body.requestId,token:body.receiptToken};
}
export function cleanConsultation(body){
 if(body.consent!==true||![CONSULTATION_CONSENT,INSTITUTION_CONSENT].includes(body.consentVersion))fail('consent_required','상담 접수를 위한 개인정보 처리에 동의해 주세요.');
 if(body.website)fail('invalid_consultation','요청을 확인해 주세요.');
 if(body.consentVersion===INSTITUTION_CONSENT&&body.institutionConsent!==true)fail('institution_consent_required','선택한 기관에 상담 내용을 제공하는 데 동의해 주세요.');
 const p={institutionId:field(body.institutionId,'기관번호',80,true),institutionName:field(body.institutionName,'기관명',160,true),institutionType:field(body.institutionType,'기관 유형',40,true),applicantName:field(body.applicantName,'신청인 이름',80,true),guardianName:field(body.guardianName,'보호자 이름',80),phone:field(body.phone,'연락처',30,true).replace(/[ -]/g,''),region:field(body.region,'지역',100),elderInfo:field(body.elderInfo,'어르신 정보',120),message:field(body.message,'문의 내용',2000)};
 // Institution context is supplied by the visitor, not an institution verification.
 if(!/^(?:[\w-]+|(?:hira|manual):[A-Za-z0-9_-]+)$/.test(p.institutionId)||!TYPES.includes(p.institutionType)||!/^0\d{8,10}$/.test(p.phone))fail('invalid_consultation','기관 정보와 연락처를 확인해 주세요.');
 const topics=body.topics??[];if(!Array.isArray(topics)||topics.length>4||topics.some(x=>!['이용 가능 여부','비용','송영','방문 상담'].includes(x)))fail('invalid_consultation','상담 주제를 확인해 주세요.');
 p.topics=[...new Set(topics)].sort();if(body.consentVersion===INSTITUTION_CONSENT)p.institutionConsent=true;return p;
}
const receipt=row=>({id:row.id,accepted:true,notificationStatus:row.notification_status});
async function owned(env,body){const c=credentials(body),row=await sql(env.DB,'SELECT * FROM consultation_requests WHERE id=? AND expires_at>?',c.id,now()).first();if(!row||!equal(row.receipt_hash,await sha(c.token)))fail('receipt_not_found','접수 정보를 확인할 수 없습니다.',404);return row;}
export async function saveConsultation(request,env,user,body){
 await rateLimit(request,env,'consultation',10);
 const c=credentials(body),payload=JSON.stringify(cleanConsultation(body)),hash=await sha(payload),secret=await sha(c.token),time=now();
 const tasks=[sql(env.DB,'INSERT INTO consultation_requests(id,user_id,receipt_hash,payload_hash,payload,consent_version,created_at,expires_at,notification_updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING',c.id,user?.id||null,secret,hash,payload,body.consentVersion,time,time+90*86400,time)];
 if(body.consentVersion===INSTITUTION_CONSENT)tasks.push(sql(env.DB,"INSERT INTO consultation_inbox(request_id,institution_id,consent_version,updated_at) SELECT id,json_extract(payload,'$.institutionId'),consent_version,? FROM consultation_requests WHERE id=? AND receipt_hash=? AND payload_hash=? AND consent_version=? ON CONFLICT(request_id) DO NOTHING",time,c.id,secret,hash,INSTITUTION_CONSENT));
 await env.DB.batch(tasks);
 const row=await owned(env,body);
 if(row.payload_hash!==hash||row.user_id!==(user?.id||null))fail('receipt_conflict','이미 접수된 내용입니다. 새 상담은 창을 다시 열어 주세요.',409);
 if(body.attempt)await submitted(env,body.attempt,row,body.institutionType,TYPES).catch(()=>console.warn('consultation metric unavailable'));
 return receipt(row);
}
export async function consultationNotification(request,env,body,action){
 await rateLimit(request,env,'consultation-notification',60);const row=await owned(env,body);
 if(action==='start'){
  const result=await sql(env.DB,"UPDATE consultation_requests SET notification_status='sending',notification_attempts=notification_attempts+1,notification_updated_at=? WHERE id=? AND notification_status IN ('pending','failed') AND notification_attempts<3",now(),row.id).run();
  return {...receipt(await owned(env,body)),sendAllowed:Number(result.meta?.changes)===1};
 }
 if(!['reported_sent','failed','unknown'].includes(body.status))fail('invalid_notification','발송 상태를 확인해 주세요.');
 // This is explicitly a browser report, never a verified delivery receipt.
 await sql(env.DB,"UPDATE consultation_requests SET notification_status=?,notification_updated_at=? WHERE id=? AND notification_status='sending'",body.status,now(),row.id).run();
 return receipt(await owned(env,body));
}
export async function listConsultations(env){return (await sql(env.DB,'SELECT id,user_id,payload,created_at,notification_status,notification_attempts FROM consultation_requests WHERE expires_at>? ORDER BY created_at DESC LIMIT 100',now()).all()).results.map(row=>({...row,payload:JSON.parse(row.payload)}));}
export async function cleanConsultations(env){await env.DB.batch([sql(env.DB,'DELETE FROM social_visits WHERE started<?',now()-90*86400),sql(env.DB,'DELETE FROM consultation_attempts WHERE opened_at<?',now()-90*86400),sql(env.DB,'DELETE FROM consultation_requests WHERE expires_at<=?',now()),sql(env.DB,"UPDATE consultation_requests SET notification_status='unknown',notification_updated_at=? WHERE notification_status='sending' AND notification_updated_at<?",now(),now()-300)]);}

// Requester access is independent of the institution inbox. A signed-in owner
// uses the authenticated session; a guest proves possession of the receipt.
const requesterSelect="SELECT r.*,b.status AS inbox_status,b.updated_at AS inbox_updated_at FROM consultation_requests r LEFT JOIN consultation_inbox b ON b.request_id=r.id";
function requesterMeta(row){
 const p=JSON.parse(row.payload);
 return {id:row.id,institutionId:p.institutionId,institutionName:p.institutionName,institutionType:p.institutionType,createdAt:row.created_at,expiresAt:row.expires_at,institutionRequested:row.inbox_status!=null,inboxStatus:row.inbox_status||null};
}
const requesterDetail=row=>({...requesterMeta(row),revision:row.payload_hash,payload:JSON.parse(row.payload)});
async function requesterOwned(env,user,body){
 if(!/^[a-f0-9-]{36}$/i.test(body.requestId||''))fail('receipt_not_found','접수 정보를 확인할 수 없습니다.',404);
 let row;
 if(user)row=await sql(env.DB,requesterSelect+' WHERE r.id=? AND r.user_id=? AND r.expires_at>?',body.requestId,user.id,now()).first();
 else {
  const c=credentials(body);
  row=await sql(env.DB,requesterSelect+' WHERE r.id=? AND r.user_id IS NULL AND r.receipt_hash=? AND r.expires_at>?',c.id,await sha(c.token),now()).first();
 }
 if(!row)fail('receipt_not_found','접수 정보를 확인할 수 없습니다.',404);
 return row;
}
export async function requesterConsultations(request,env,user,body){
 await rateLimit(request,env,'consultation-mine',120);
 if(user)return (await sql(env.DB,requesterSelect+' WHERE r.user_id=? AND r.expires_at>? ORDER BY r.created_at DESC LIMIT 200',user.id,now()).all()).results.map(requesterMeta);
 if(!Array.isArray(body.receipts)||body.receipts.length>100)fail('invalid_receipt','접수 정보를 확인해 주세요.');
 const unique=new Map(body.receipts.map(value=>{const c=credentials(value||{});return [c.id,c];}));
 const entries=[...unique.values()],rows=[];
 for(let i=0;i<entries.length;i+=20){
  const queries=await Promise.all(entries.slice(i,i+20).map(async c=>sql(env.DB,requesterSelect+' WHERE r.id=? AND r.user_id IS NULL AND r.receipt_hash=? AND r.expires_at>?',c.id,await sha(c.token),now())));
  if(queries.length)for(const result of await env.DB.batch(queries))rows.push(...(result.results||[]));
 }
 return rows.sort((a,b)=>b.created_at-a.created_at).map(requesterMeta);
}
export async function requesterConsultationDetail(request,env,user,body){
 await rateLimit(request,env,'consultation-mine-detail',120);
 return requesterDetail(await requesterOwned(env,user,body));
}
export async function updateRequesterConsultation(request,env,user,body){
 await rateLimit(request,env,'consultation-mine-update',30);
 const row=await requesterOwned(env,user,body),previous=JSON.parse(row.payload);
 if(body.revision!==row.payload_hash)fail('revision_conflict','상담 내용이 변경되었습니다. 다시 열어 주세요.',409);
 // Institution identity, original consent and retention are immutable.
 const payload=JSON.stringify(cleanConsultation({
  ...previous,applicantName:body.applicantName,guardianName:body.guardianName,phone:body.phone,region:body.region,elderInfo:body.elderInfo,message:body.message,topics:body.topics,
  consent:true,consentVersion:row.consent_version,institutionConsent:previous.institutionConsent===true
 })),hash=await sha(payload),time=now();
 if(hash===row.payload_hash)return requesterDetail(row);
 const result=await env.DB.batch([
  sql(env.DB,'UPDATE consultation_requests SET payload=?,payload_hash=? WHERE id=? AND payload_hash=? AND expires_at>?',payload,hash,row.id,row.payload_hash,time),
  sql(env.DB,"UPDATE consultation_inbox SET status='new',updated_at=? WHERE request_id=? AND EXISTS(SELECT 1 FROM consultation_requests WHERE id=? AND payload_hash=? AND expires_at>?)",time,row.id,row.id,hash,time)
 ]);
 if(!result[0].meta?.changes)fail('revision_conflict','상담 내용이 변경되었습니다. 다시 열어 주세요.',409);
 return requesterDetail(await requesterOwned(env,user,body));
}
