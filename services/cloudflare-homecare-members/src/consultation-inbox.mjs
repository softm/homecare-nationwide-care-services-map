import {fail,now,sql} from './security.mjs';
export const INSTITUTION_CONSENT='institution-consultation-20261214';
// TODO(user 2026-12-14): connect an SMS provider and verify ownership before enabling delivery.
export const smsReady=()=>false;
export async function approvedInstitutions(env,user){
 if(user.kind!=='institution')fail('institution_account_required','기관회원으로 로그인해 주세요.',403);
 return (await sql(env.INSTITUTIONS_DB,"SELECT i.id,i.name,m.role FROM institution_memberships m JOIN institutions i ON i.id=m.institution_id WHERE m.user_id=? AND m.status='approved' AND m.role IN ('owner','editor') AND i.status<>'suspended'",user.id).all()).results;
}
export async function inboxAccess(env,user,institutionId){
 const found=(await approvedInstitutions(env,user)).find(x=>x.id===institutionId);
 if(!found)fail('institution_access_denied','승인된 기관 담당자만 상담을 확인할 수 있습니다.',403);return found;
}
export async function inboxInstitutions(env,user){
 const institutions=await approvedInstitutions(env,user);
 return Promise.all(institutions.map(async i=>({...i,...await sql(env.DB,"SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN b.status='new' THEN 1 ELSE 0 END),0) AS unread,COALESCE(MAX(b.seq),0) AS latestSeq FROM consultation_inbox b JOIN consultation_requests r ON r.id=b.request_id WHERE b.institution_id=? AND r.expires_at>?",i.id,now()).first()})));
}
export async function inboxList(env,user,institutionId,url){
 await inboxAccess(env,user,institutionId);
 const before=Number(url.searchParams.get('before')||Number.MAX_SAFE_INTEGER),state=url.searchParams.get('status')||'all';
 if(!Number.isSafeInteger(before)||before<1||!['all','new','read','in_progress','completed'].includes(state))fail('invalid_filter','조회 조건을 확인해 주세요.');
 const rows=(await sql(env.DB,"SELECT b.seq,b.status,b.updated_at,r.id,r.payload,r.created_at FROM consultation_inbox b JOIN consultation_requests r ON r.id=b.request_id WHERE b.institution_id=? AND r.expires_at>? AND b.seq<? AND (?='all' OR b.status=?) ORDER BY b.seq DESC LIMIT 51",institutionId,now(),before,state,state).all()).results;
 const hasMore=rows.length>50,items=rows.slice(0,50).map(r=>({...r,payload:JSON.parse(r.payload)}));return {items,nextBefore:hasMore?items.at(-1).seq:null};
}
export async function updateInbox(env,user,institutionId,requestId,body){
 await inboxAccess(env,user,institutionId);
 if(!['read','in_progress','completed'].includes(body.status))fail('invalid_status','상담 상태를 확인해 주세요.');
 const result=await sql(env.DB,'UPDATE consultation_inbox SET status=?,updated_at=? WHERE request_id=? AND institution_id=? AND request_id IN(SELECT id FROM consultation_requests WHERE expires_at>?)',body.status,now(),requestId,institutionId,now()).run();
 if(!result.meta?.changes)fail('not_found','상담을 찾을 수 없습니다.',404);return {id:requestId,status:body.status};
}
const receiver=async(env,user,id)=>await sql(env.DB,'SELECT * FROM consultation_receivers WHERE institution_id=? AND user_id=?',id,user.id).first();
const publicReceiver=row=>({phone:row?.phone||'',smsEnabled:false,smsReady:false});
export async function receiverSettings(env,user,id,body){
 await inboxAccess(env,user,id);
 if(body){
  const phone=String(body.phone||'').replace(/[ -]/g,'');if(phone&&!/^010\d{8}$/.test(phone))fail('invalid_phone','수신 휴대폰 번호를 확인해 주세요.');
  if(body.smsEnabled===true)fail('sms_not_ready','문자 알림은 준비 중입니다.',409);
  await sql(env.DB,"INSERT INTO consultation_receivers(institution_id,user_id,phone,updated_at) VALUES(?,?,?,?) ON CONFLICT(institution_id,user_id) DO UPDATE SET phone=excluded.phone,updated_at=excluded.updated_at",id,user.id,phone,now()).run();
 }
 return publicReceiver(await receiver(env,user,id));
}
