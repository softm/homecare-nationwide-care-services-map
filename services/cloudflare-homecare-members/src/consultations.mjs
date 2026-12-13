import {INSTITUTION_CONSENT} from './consultation-inbox.mjs';
import {fail,now,sha,equal,sql,rateLimit} from './security.mjs';

export const CONSULTATION_CONSENT='consultation-20261214';
const TYPES=['daycare','facility','home-care','home-nursing','home-bath','short-stay','welfare-equipment','dementia','nursing-hospital'];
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
export async function cleanConsultations(env){await env.DB.batch([sql(env.DB,'DELETE FROM consultation_requests WHERE expires_at<=?',now()),sql(env.DB,"UPDATE consultation_requests SET notification_status='unknown',notification_updated_at=? WHERE notification_status='sending' AND notification_updated_at<?",now(),now()-300)]);}
