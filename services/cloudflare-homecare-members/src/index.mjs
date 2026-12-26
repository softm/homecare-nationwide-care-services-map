import {opened,funnel,socialVisit,socialReport} from './consultation-funnel.mjs';
import {issueEmailChallenge,verifyEmailChallenge,resetVerifiedPassword,normalizeEmail,verifyResetOtp,readResetGrant,verifyAccountEmailOtp,readVerifiedEmailGrant} from './email-auth.mjs';
import {createShare,listShares,getShare,reissueShare,changeShare,visitShare,resolveFamily,cleanActivity} from './share-activity.mjs';
import {guestRecords} from './guest-records.mjs';
import {inboxInstitutions,inboxList,updateInbox,receiverSettings} from './consultation-inbox.mjs';
import {TYPES as consultationTypes,saveConsultation,consultationNotification,listConsultations,cleanConsultations,requesterConsultations,requesterConsultationDetail,updateRequesterConsultation} from './consultations.mjs';
import {managedFacts,changeFacts,enrollPilot,pilotDashboard,publicFacts} from '../../homecare-service-facts.mjs'; // SOFTM-KEY 날짜:20261121 : 기존 회원 인증에 시범운영 항목 권한 연결
/** SOFTM-MEMBERS START 날짜:20261120 : 돌봄한눈 전용 인증·회원 기록·기관 가입 API */
import { fail, now, random, id, sha, challenge, equal, password, username, hashPassword, verifyPassword, text, cookie, token, allowedOrigin, requireOrigin, jsonBody, sql, publicUser, profile, rateLimit, TERMS } from './security.mjs';
import { cleanWorkspace, shareSnapshot, preserveConsultationFields } from './workspace.mjs';
import { listRegistrations,listAdminInstitutionRegistrations, saveRegistration, uploadDocument, submitRegistration, reviewRegistration, cancelRegistrationApproval, ownedRegistration, downloadDocument } from './registrations.mjs';
import { fileStorage } from '../../homecare-storage/file-storage.mjs'; // SOFTM-SUPABASE-STORAGE 날짜:20261121 : 저장소 변경 후에도 개인정보 삭제 재시도를 보존

import {recipientRoute,validateGuardian} from './recipients.mjs'; // SOFTM-GUARDIAN 날짜:20261120 : 대상자와 보호자 연락처의 소유권을 같은 세션으로 검증

const AGE=7*24*3600;
const COMMON_ACCOUNT_ORIGIN='https://softm-hannun-account.softm.workers.dev';
const output=(data,status=200,headers={})=>Response.json({data},{status,headers});
const statementChanges=result=>Number(result?.meta?.changes||0);
async function commonAccountFetch(env,path,init={}) {
 if(!env.COMMON_ACCOUNT?.fetch)fail('service_unavailable','한눈 계정 서비스에 연결하지 못했습니다.',503);
 const headers=new Headers(init.headers);headers.set('Origin',env.WEB_ORIGIN);
 return env.COMMON_ACCOUNT.fetch(new Request(`${COMMON_ACCOUNT_ORIGIN}${path}`,{...init,headers}));
}
async function providerPublicStates(env) {
 try {
  const response=await commonAccountFetch(env,'/health'),health=await response.json();
  if(!response.ok)throw Error('account health unavailable');
  return ['google','kakao','naver'].map(provider=>{const enabled=health.providers?.[provider]===true;return {provider,enabled,status:enabled?'ready':provider==='naver'?'review':'preparing'};});
 } catch {return ['google','kakao','naver'].map(provider=>({provider,enabled:false,status:provider==='naver'?'review':'preparing'}));}
}
async function newSession(env,userId) {
 const raw=random(),csrf=random();
 await sql(env.DB,'INSERT INTO sessions(token_hash,user_id,csrf,expires_at,authenticated_at) VALUES(?,?,?,?,?)',await sha(raw),userId,csrf,now()+AGE,now()).run();
 return {raw,csrf};
}
const PREVIEW_HEADER='X-Care-Admin-Preview';
const previewBearer=(adminHash,key)=>challenge('institution-preview:'+adminHash+':'+key);
async function sessionToken(request,env){
 const raw=token(request,env),key=request.headers.get(PREVIEW_HEADER);
 if(key!==null){
  if(!/^[\w-]{43}$/.test(key)||!/^[\w-]{43}$/.test(raw))fail('authentication_required','임시 로그인이 만료되었습니다.',401);
  const adminHash=await sha(raw);
  const operator=await sql(env.DB,"SELECT s.user_id FROM sessions s JOIN administrators a ON a.user_id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND s.authenticated_at>0 AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE user_id=s.user_id)",adminHash,now()).first();
  if(!operator)fail('authentication_required','관리자 로그인이 만료되었습니다.',401);
  return previewBearer(adminHash,key);
 }
 if(new URL(request.url).hostname==='account.internal')return request.headers.get('Authorization')?.replace(/^Bearer /i,'')||raw;
 return raw;
}
async function session(request,env,{complete=false,csrf=false}={}) {
 const raw=await sessionToken(request,env);
 if(!/^[\w-]{43}$/.test(raw))fail('authentication_required','로그인이 필요합니다.',401);
 const row=await sql(env.DB,'SELECT u.*,s.csrf,s.authenticated_at,s.token_hash FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?',await sha(raw),now()).first();
 if(!row||(request.headers.has(PREVIEW_HEADER)&&row.authenticated_at!==0))fail('authentication_required','로그인이 만료되었습니다. 다시 로그인해 주세요.',401);
 if(row.authenticated_at===0&&(row.kind!=='institution'||await sql(env.DB,'SELECT user_id FROM administrators WHERE user_id=?',row.id).first()))fail('authentication_required','임시 로그인이 종료되었습니다.',401);
 if(await sql(env.DB,'SELECT user_id FROM deletion_jobs WHERE user_id=?',row.id).first())fail('deletion_pending','자료 삭제를 처리하고 있습니다.',423);
 if(row.kind==='institution'&&row.onboarding==='pending'&&await sql(env.INSTITUTIONS_DB,"SELECT id FROM member_registrations WHERE user_id=? AND status IN('pending','approved') AND document_key IS NOT NULL LIMIT 1",row.id).first()){
  await sql(env.DB,"UPDATE users SET onboarding='complete',updated_at=? WHERE id=?",now(),row.id).run();row.onboarding='complete';
 }
 // Repair earlier institution signups whose contact name was saved only in the registration.
 if(row.kind==='institution'&&!String(row.name||'').trim()){
  const registration=await sql(env.INSTITUTIONS_DB,"SELECT contact_name FROM member_registrations WHERE user_id=? AND status IN ('pending','approved','needs_info','rejected') AND TRIM(COALESCE(contact_name,''))<>'' ORDER BY CASE WHEN status='approved' THEN 0 ELSE 1 END,updated_at DESC LIMIT 1",row.id).first();
  if(registration?.contact_name){const saved=await sql(env.DB,"UPDATE users SET name=?,updated_at=? WHERE id=? AND TRIM(COALESCE(name,''))='' RETURNING name",registration.contact_name,now(),row.id).first();if(saved)row.name=saved.name;}
 }
 if(complete&&row.onboarding!=='complete')fail('onboarding_required','추가 회원정보를 완료해 주세요.',403);
 if(csrf&&!equal(request.headers.get('X-CSRF-Token'),row.csrf))fail('csrf_invalid','화면을 새로 열고 다시 시도해 주세요.',403);
 return row;
}
async function admin(request,env,mutate=false) {
 const user=await session(request,env,{complete:true,csrf:mutate});
 if(user.authenticated_at===0||!await sql(env.DB,'SELECT user_id FROM administrators WHERE user_id=?',user.id).first())fail('forbidden','운영자 권한이 필요합니다.',403);
 if(mutate&&now()-user.authenticated_at>600)fail('reauth_required','심사를 처리하려면 다시 로그인해 주세요.',403);
 return user;
}
async function sessionResponse(env,user,status=200,oldToken='') {
 const s=await newSession(env,user.id);
 if(oldToken)await sql(env.DB,'DELETE FROM sessions WHERE token_hash=?',oldToken).run();
 return output({user:publicUser(user),csrf:s.csrf},status,{'Set-Cookie':cookie(env,s.raw,AGE)});
}
async function signupEmailRequest(request,env){
 if(env.EMAIL_ENABLED!=='true')fail('email_unavailable','이메일 인증을 사용할 수 없습니다.',503);
 await rateLimit(request,env,'signup-email',5);
 const body=await jsonBody(request,10000),login=username(body.username);
 if(body.kind!=='institution'||body.terms!==true)fail('invalid_signup','가입 정보를 확인해 주세요.');
 return output(await issueEmailChallenge(request,env,{purpose:'signup',email:body.email,username:login}));
}
async function signupEmailVerify(request,env){
 if(env.EMAIL_ENABLED!=='true')fail('email_unavailable','이메일 인증을 사용할 수 없습니다.',503);
 await rateLimit(request,env,'signup-email-verify',15);
 const body=await jsonBody(request,10000),login=username(body.username),email=normalizeEmail(body.email);
 if(body.kind!=='institution'||body.terms!==true)fail('invalid_signup','가입 정보를 확인해 주세요.');
 return output(await verifyAccountEmailOtp(request,env,{challengeId:body.challengeId,code:body.code,purpose:'signup',username:login,email}));
}
async function signup(request,env) {
 await rateLimit(request,env,'signup',8);
 const body=await jsonBody(request,10000),login=username(body.username);
 if(body.kind!=='institution')fail('institution_account_required','개인회원은 Google·카카오·네이버로 로그인해 주세요.',403);
 if(body.terms!==true)fail('terms_required','필수 약관 동의를 확인해 주세요.');
 const emailRequired=env.EMAIL_ENABLED==='true';
 const row=emailRequired?(Object.hasOwn(body,'verificationToken')?await readVerifiedEmailGrant(request,env,{challengeId:body.challengeId,verificationToken:body.verificationToken,purpose:'signup'}):await verifyEmailChallenge(request,env,{challengeId:body.challengeId,code:body.code,purpose:'signup'})):null;
 if(row&&(row.username!==login||row.email!==normalizeEmail(body.email)))fail('invalid_code','가입 정보와 인증번호를 확인해 주세요.');
 const hash=await hashPassword(body.password),recovery=random(),uid=id(),time=now(),recoveryHash=await sha(recovery);
 try {
 if(row){
 const marker=await sha(random());
 const results=await env.DB.batch([
 sql(env.DB,`UPDATE email_challenges SET consumed_at=?,code_hash=? WHERE id=? AND purpose='signup' AND user_id IS NULL AND username=? AND email=? AND code_hash=? AND consumed_at IS NULL AND expires_at>? AND NOT EXISTS(SELECT 1 FROM member_emails WHERE lower(trim(email))=email_challenges.email)`,time,marker,row.id,login,row.email,row.code_hash,time),
 sql(env.DB,`INSERT INTO users(id,username,kind,onboarding,terms_version,created_at,updated_at) SELECT ?,?,'institution','pending',?,?,? WHERE EXISTS(SELECT 1 FROM email_challenges WHERE id=? AND code_hash=? AND consumed_at=?)`,uid,login,TERMS,time,time,row.id,marker,time),
 sql(env.DB,`INSERT INTO credentials(user_id,password_hash,recovery_hash) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM users WHERE id=?)`,uid,hash,recoveryHash,uid),
 sql(env.DB,`INSERT INTO member_emails(user_id,email,verified_at,updated_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM users WHERE id=?)`,uid,row.email,time,time,uid)
 ]);
 if(results.some(result=>Number(result?.meta?.changes)!==1))fail('invalid_code','인증번호를 다시 요청해 주세요.',409);
 }else await env.DB.batch([
  sql(env.DB,"INSERT INTO users(id,username,kind,onboarding,terms_version,created_at,updated_at) VALUES(?,?,'institution','pending',?,?,?)",uid,login,TERMS,time,time),
  sql(env.DB,'INSERT INTO credentials(user_id,password_hash,recovery_hash) VALUES(?,?,?)',uid,hash,recoveryHash)
 ]);
 } catch(e) { if(String(e).includes('UNIQUE'))fail('username_taken','이미 사용 중인 아이디입니다.',409);throw e; }
 const user=await sql(env.DB,'SELECT * FROM users WHERE id=?',uid).first(),s=await newSession(env,uid);
 return output({user:publicUser(user),csrf:s.csrf,recoveryCode:recovery},201,{'Set-Cookie':cookie(env,s.raw,AGE)});
}
async function login(request,env) {
 await rateLimit(request,env,'login',20); const body=await jsonBody(request,10000);
 const login=username(body.username);
 await rateLimit(request,env,`login:${await sha(login)}`,8);
 const user=await sql(env.DB,"SELECT u.*,c.password_hash FROM users u JOIN credentials c ON c.user_id=u.id WHERE u.username=? AND (u.kind='institution' OR EXISTS (SELECT 1 FROM administrators a WHERE a.user_id=u.id))",login).first();
 // 존재하지 않는 아이디에도 같은 비용을 적용해 계정 존재 여부를 응답 시간으로 노출하지 않습니다.
 const dummy='scrypt$16384$8$5$0123456789abcdef0123456789abcdef$'+'0'.repeat(128);
 if(!await verifyPassword(body.password,user?.password_hash||dummy)||!user)fail('login_failed','아이디 또는 비밀번호를 확인해 주세요.',401);
 return sessionResponse(env,user,200,token(request,env)?await sha(token(request,env)):'');
}
/** SOFTM-AUTHZ-ATOMIC START 날짜:20261216 : 개인 관리자 권한 회수와 복구코드 변경 사이의 경쟁을 방지 */
async function recovery(request,env) {
 await rateLimit(request,env,'recovery',6);const body=await jsonBody(request,10000);
 const user=await sql(env.DB,"SELECT u.id,c.recovery_hash FROM users u JOIN credentials c ON c.user_id=u.id WHERE u.username=? AND (u.kind='institution' OR EXISTS (SELECT 1 FROM administrators a WHERE a.user_id=u.id)) AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE user_id=u.id)",username(body.username)).first();
 if(!user||!equal(await sha(String(body.recoveryCode||'')),user.recovery_hash))fail('recovery_failed','아이디와 복구코드를 확인해 주세요.',401);
 const next=random(),nextHash=await sha(next),hash=await hashPassword(body.password);
 const results=await env.DB.batch([
 sql(env.DB,`UPDATE credentials SET password_hash=?,recovery_hash=? WHERE user_id=? AND recovery_hash=? AND EXISTS(SELECT 1 FROM users u WHERE u.id=credentials.user_id AND (u.kind='institution' OR EXISTS(SELECT 1 FROM administrators a WHERE a.user_id=u.id))) AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE user_id=?)`,hash,nextHash,user.id,user.recovery_hash,user.id),
 sql(env.DB,'DELETE FROM sessions WHERE user_id=? AND EXISTS(SELECT 1 FROM credentials WHERE user_id=? AND recovery_hash=?)',user.id,user.id,nextHash)
 ]);
 if(Number(results[0]?.meta?.changes)!==1)fail('recovery_failed','아이디와 복구코드를 확인해 주세요.',409);
 return output({recoveryCode:next},200,{'Set-Cookie':cookie(env)});
}
/** SOFTM-AUTHZ-ATOMIC END */
async function emailEnroll(request,env,action='request'){
 if(env.EMAIL_ENABLED!=='true')fail('email_unavailable','이메일 인증을 사용할 수 없습니다.',503);
 const user=await session(request,env,{csrf:true});
 if(user.authenticated_at===0)fail('forbidden','임시 로그인에서는 계정 보안 정보를 변경할 수 없습니다.',403);
 if(user.kind!=='institution'&&!await sql(env.DB,'SELECT user_id FROM administrators WHERE user_id=?',user.id).first())fail('institution_account_required','이메일 인증 권한이 없습니다.',403);
 await rateLimit(request,env,'email-enroll',10);
 const body=await jsonBody(request,10000),credential=await sql(env.DB,'SELECT password_hash,recovery_hash FROM credentials WHERE user_id=?',user.id).first();
 if(!credential||!await verifyPassword(body.currentPassword,credential.password_hash))fail('invalid_password','현재 비밀번호를 확인해 주세요.',401);
 if(action==='request')return output(await issueEmailChallenge(request,env,{purpose:'enroll',email:body.email,userId:user.id,username:user.username,credentialSnapshot:credential.recovery_hash}));
 if(action==='verify')return output(await verifyAccountEmailOtp(request,env,{challengeId:body.challengeId,code:body.code,purpose:'enroll',userId:user.id,username:user.username,email:normalizeEmail(body.email),credentialSnapshot:credential.recovery_hash}));
 const row=Object.hasOwn(body,'verificationToken')?await readVerifiedEmailGrant(request,env,{challengeId:body.challengeId,verificationToken:body.verificationToken,purpose:'enroll',userId:user.id}):await verifyEmailChallenge(request,env,{challengeId:body.challengeId,code:body.code,purpose:'enroll',userId:user.id});
 if(Object.hasOwn(body,'verificationToken')&&row.email!==normalizeEmail(body.email))fail('invalid_code','인증번호를 확인해 주세요.');
 const time=now(),marker=await sha(random());
 const results=await env.DB.batch([
 sql(env.DB,`UPDATE email_challenges SET consumed_at=?,code_hash=? WHERE id=? AND user_id=? AND purpose='enroll' AND code_hash=? AND consumed_at IS NULL AND expires_at>? AND credential_snapshot=? AND EXISTS(SELECT 1 FROM credentials WHERE user_id=? AND recovery_hash=?) AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND user_id=? AND expires_at>?) AND EXISTS(SELECT 1 FROM users u WHERE u.id=email_challenges.user_id AND (u.kind='institution' OR EXISTS(SELECT 1 FROM administrators a WHERE a.user_id=u.id))) AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE user_id=?) AND NOT EXISTS(SELECT 1 FROM member_emails WHERE lower(trim(email))=email_challenges.email AND user_id<>email_challenges.user_id)`,time,marker,row.id,user.id,row.code_hash,time,credential.recovery_hash,user.id,credential.recovery_hash,user.token_hash,user.id,time,user.id),
 sql(env.DB,`INSERT INTO member_emails(user_id,email,verified_at,updated_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM email_challenges WHERE id=? AND user_id=? AND code_hash=? AND consumed_at=?) ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,verified_at=excluded.verified_at,updated_at=excluded.updated_at`,user.id,row.email,time,time,row.id,user.id,marker,time),
 sql(env.DB,`UPDATE email_challenges SET consumed_at=? WHERE user_id=? AND consumed_at IS NULL AND EXISTS(SELECT 1 FROM email_challenges WHERE id=? AND user_id=? AND code_hash=? AND consumed_at=?)`,time,user.id,row.id,user.id,marker,time)
 ]);
 if(Number(results[0]?.meta?.changes)!==1||Number(results[1]?.meta?.changes)!==1)fail('invalid_code','인증번호를 다시 요청해 주세요.',409);
 return output({email:row.email,verified:true});
}
async function emailResetRequest(request,env){
 if(env.EMAIL_ENABLED!=='true')fail('email_unavailable','이메일 인증을 사용할 수 없습니다.',503);
 await rateLimit(request,env,'email-reset-request',5);
 const body=await jsonBody(request,10000),login=username(body.username),email=normalizeEmail(body.email);
 const user=await sql(env.DB,"SELECT u.id,c.recovery_hash FROM users u JOIN credentials c ON c.user_id=u.id JOIN member_emails e ON e.user_id=u.id WHERE u.username=? AND (u.kind='institution' OR EXISTS (SELECT 1 FROM administrators a WHERE a.user_id=u.id)) AND e.email=? AND e.verified_at>0 AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE user_id=u.id)",login,email).first();
 if(!user)fail('reset_identity_mismatch','입력하신 아이디와 이메일 정보를 확인해 주세요.',400);
 return output(await issueEmailChallenge(request,env,{purpose:'reset',email,userId:user.id,username:login,credentialSnapshot:user.recovery_hash}));
}
async function emailResetVerify(request,env){
 if(env.EMAIL_ENABLED!=='true')fail('email_unavailable','이메일 인증을 사용할 수 없습니다.',503);
 await rateLimit(request,env,'email-reset-verify',15);
 const body=await jsonBody(request,10000),login=username(body.username);
 const user=await sql(env.DB,"SELECT u.id FROM users u WHERE u.username=? AND (u.kind='institution' OR EXISTS (SELECT 1 FROM administrators a WHERE a.user_id=u.id))",login).first();
 return output(await verifyResetOtp(request,env,{challengeId:body.challengeId,code:body.code,userId:user?.id||null}));
}
async function emailResetConfirm(request,env){
 if(env.EMAIL_ENABLED!=='true')fail('email_unavailable','이메일 인증을 사용할 수 없습니다.',503);
 await rateLimit(request,env,'email-reset-confirm',15);
 const body=await jsonBody(request,10000),login=username(body.username);
 const user=await sql(env.DB,"SELECT u.id FROM users u WHERE u.username=? AND (u.kind='institution' OR EXISTS (SELECT 1 FROM administrators a WHERE a.user_id=u.id))",login).first();
 const row=Object.hasOwn(body,'verificationToken')?await readResetGrant(request,env,{challengeId:body.challengeId,verificationToken:body.verificationToken,userId:user?.id||null}):await verifyEmailChallenge(request,env,{challengeId:body.challengeId,code:body.code,purpose:'reset',userId:user?.id||null});
 const result=await resetVerifiedPassword(env,row,body.password);
 return output(result,200,{'Set-Cookie':cookie(env)});
}
async function commonAccountLogin(request,env) {
 await rateLimit(request,env,'common-account',20);const body=await jsonBody(request,10000),accessToken=String(body.accessToken||'');
 if(!/^[\w-]{43}$/.test(accessToken))fail('invalid_account_token','한눈 계정 로그인을 다시 진행해 주세요.',401);
 const response=await commonAccountFetch(env,'/api/apps/homecare/session',{headers:{Authorization:`Bearer ${accessToken}`,'X-Homecare-Naver-Signup':'1'}});
 const remote=await response.json().catch(()=>null),commonUid=remote?.uid;
 if(!response.ok||remote?.site!=='homecare'||typeof commonUid!=='string'||!commonUid||commonUid.length>128)fail('invalid_account_token','한눈 계정 로그인이 만료되었습니다. 다시 로그인해 주세요.',401);
 let linked=await sql(env.DB,'SELECT user_id FROM common_accounts WHERE common_uid=?',commonUid).first();
 if(!linked){
  const userId=id(),time=now();
  try {await env.DB.batch([
   sql(env.DB,"INSERT INTO users(id,kind,onboarding,created_at,updated_at) VALUES(?,'personal','pending',?,?)",userId,time,time),
   sql(env.DB,'INSERT INTO common_accounts(common_uid,user_id,linked_at) VALUES(?,?,?)',commonUid,userId,time)
  ]);linked={user_id:userId};}
  catch(e){linked=await sql(env.DB,'SELECT user_id FROM common_accounts WHERE common_uid=?',commonUid).first();if(!linked)throw e;}
 }
 let user=await sql(env.DB,'SELECT * FROM users WHERE id=?',linked.user_id).first();
 if(!user||user.kind!=='personal')fail('institution_password_only','기관회원은 아이디로 로그인해 주세요.',403);
 // Only the authenticated common Worker may supply the hint (never the request body).
 // Pending, empty names can be filled; completed accounts and edits are never overwritten.
 const naverName=text(remote.naverSignupName,80);
 if(naverName&&user.onboarding==='pending'&&!user.name){
  const filled=await sql(env.DB,"UPDATE users SET name=?,updated_at=? WHERE id=? AND kind='personal' AND onboarding='pending' AND COALESCE(name,'')='' RETURNING *",naverName,now(),user.id).first();
  user=filled||await sql(env.DB,'SELECT * FROM users WHERE id=?',user.id).first();
 }
 return sessionResponse(env,user);
}
async function workspace(request,env,user) {
 if(request.method==='GET'){const row=await sql(env.DB,'SELECT * FROM workspaces WHERE user_id=?',user.id).first();return output({workspace:row?JSON.parse(row.payload):null,revision:row?.revision||0});}
 const expected=Number(request.headers.get('If-Match'));
 if(!request.headers.has('If-Match')||!Number.isSafeInteger(expected)||expected<0)fail('revision_required','저장본을 먼저 확인해 주세요.',428);
 const incoming=await jsonBody(request),value=cleanWorkspace(incoming);
 // Older clients submit only ID arrays. Preserve existing metadata and tombstones at the matching revision.
 if(expected>0){
  const previous=await sql(env.DB,'SELECT payload FROM workspaces WHERE user_id=? AND revision=?',user.id,expected).first();
  if(previous){
   const prior=cleanWorkspace(JSON.parse(previous.payload));
   value.consultations=preserveConsultationFields(prior.consultations,value.consultations);
   for(const type of Object.keys(value.savedStates)){
    if(Array.isArray(incoming.savedStates?.[type]))continue;
    const next=new Map(value.savedStates[type].map(r=>[r.institutionId,r]));
    for(const old of prior.savedStates[type]){
     const row=next.get(old.institutionId),isSaved=!!row,isCompare=!!row?.isCompare;
     next.set(old.institutionId,{...old,isSaved,isCompare,updatedAt:old.isSaved!==isSaved||old.isCompare!==isCompare?Math.max(Date.now(),(old.updatedAt??0)+1):old.updatedAt});
    }
    for(const row of next.values())if(!prior.savedStates[type].some(old=>old.institutionId===row.institutionId)){row.createdAt=Date.now();row.updatedAt=row.createdAt;}
    value.savedStates[type]=[...next.values()];
   }
  }
 }
 const payload=JSON.stringify(value);
 if(new TextEncoder().encode(payload).length>500000)fail('workspace_too_large','저장 용량을 초과했습니다.',413);
 const row=expected===0?await sql(env.DB,'INSERT INTO workspaces(user_id,payload,revision,updated_at) VALUES(?,?,1,?) ON CONFLICT(user_id) DO NOTHING RETURNING revision',user.id,payload,now()).first():await sql(env.DB,'UPDATE workspaces SET payload=?,revision=revision+1,updated_at=? WHERE user_id=? AND revision=? RETURNING revision',payload,now(),user.id,expected).first();
 if(!row)fail('conflict','다른 기기에서 저장한 자료가 있습니다. 저장본을 확인해 주세요.',409);
 return output({revision:row.revision});
}
export async function completeDeletion(env,userId,accountDelete) {
 // R2 삭제 실패는 완료로 보고하지 않고 작업을 남겨 예약 실행에서 재시도합니다.
 const docs=await sql(env.INSTITUTIONS_DB,'SELECT document_key FROM member_registrations WHERE user_id=? AND document_key IS NOT NULL',userId).all();
 for(const row of docs.results)await fileStorage(env,'DOCUMENTS').delete(row.document_key); // SOFTM-SUPABASE-STORAGE 날짜:20261121 : 선택한 저장소의 실제 삭제 성공 확인
 const pending=await sql(env.INSTITUTIONS_DB,'SELECT r2_key FROM member_document_deletions WHERE user_id=?',userId).all();
 for(const row of pending.results)await fileStorage(env,'DOCUMENTS').delete(row.r2_key); // SOFTM-SUPABASE-STORAGE 날짜:20261121 : 기존 삭제 대기열의 키를 그대로 사용
 const tasks=[sql(env.INSTITUTIONS_DB,'DELETE FROM registration_events WHERE registration_id IN(SELECT id FROM member_registrations WHERE user_id=?) OR actor_id=?',userId,userId),sql(env.INSTITUTIONS_DB,'DELETE FROM member_registrations WHERE user_id=?',userId),sql(env.INSTITUTIONS_DB,'DELETE FROM member_document_deletions WHERE user_id=?',userId)];
 if(accountDelete)tasks.push(sql(env.INSTITUTIONS_DB,"UPDATE institution_memberships SET status='revoked',updated_at=datetime('now') WHERE user_id=?",userId));
 await env.INSTITUTIONS_DB.batch(tasks);
 await env.DB.batch([sql(env.DB,'DELETE FROM share_activity WHERE user_id=?',userId),sql(env.DB,'DELETE FROM shares WHERE user_id=?',userId),sql(env.DB,'DELETE FROM workspaces WHERE user_id=?',userId),sql(env.DB,'DELETE FROM care_recipients WHERE user_id=?',userId),sql(env.DB,'DELETE FROM consultation_receivers WHERE user_id=?',userId),sql(env.DB,'DELETE FROM sessions WHERE user_id=?',userId),...(accountDelete?[sql(env.DB,'DELETE FROM users WHERE id=?',userId)]:[]),sql(env.DB,'DELETE FROM deletion_jobs WHERE user_id=?',userId)]);
}
async function requestDeletion(request,env,user,accountDelete) {
 const body=await jsonBody(request,10000);
 if(body.confirm!==(accountDelete?'회원 탈퇴':'내 보관소 삭제'))fail('confirmation_required','확인 문구를 정확히 입력해 주세요.');
 if(now()-user.authenticated_at>600)fail('reauth_required','삭제하려면 다시 로그인해 주세요.',403);
 await sql(env.DB,'INSERT INTO deletion_jobs(user_id,account_delete,created_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET account_delete=excluded.account_delete',user.id,Number(accountDelete),now()).run();
 await completeDeletion(env,user.id,accountDelete);
 return output({deleted:true},200,{'Set-Cookie':cookie(env)});
}
// 운영자 전용: 목록의 접수번호로 실제 기관회원 계정을 찾고 관리자·다른 종류의 계정을 보호합니다.
async function adminInstitutionMember(env,operator,rid) {
 const registration=await ownedRegistration(env,operator,rid,true);
 const member=await sql(env.DB,"SELECT u.* FROM users u WHERE u.id=? AND u.kind='institution' AND NOT EXISTS(SELECT 1 FROM administrators a WHERE a.user_id=u.id)",registration.user_id).first();
 if(!member||member.id===operator.id)fail('not_found','관리 가능한 기관회원을 찾지 못했습니다.',404);
 return {member,registration};
}
async function adminMemberDetails(env,member) {
 const email=await sql(env.DB,'SELECT email FROM member_emails WHERE user_id=?',member.id).first();
 return {...publicUser(member),email:email?.email||''};
}
// 운영자 임시 로그인: 관리자 쿠키를 유지하고 새 창 전용 세션을 발급합니다.
async function switchInstitutionMember(request,env,operator,rid) {
 const {member,registration}=await adminInstitutionMember(env,operator,rid);
 const body=await jsonBody(request,10000);
 if(body.userId!==member.id||body.confirm!=='기관회원 로그인')fail('confirmation_required','기관회원 로그인 확인이 필요합니다.');
 if(await sql(env.DB,'SELECT user_id FROM deletion_jobs WHERE user_id=?',member.id).first())fail('deletion_pending','삭제 처리 중인 계정입니다.',423);
 const time=now(),age=15*60,raw=random(),csrf=random(),hash=await sha(await previewBearer(operator.token_hash,raw));
 // 등록된 기관과 실제 계정의 연결을 사용하며 운영자 ID를 심사 이력에 남깁니다.
 await sql(env.INSTITUTIONS_DB,"INSERT INTO registration_events(registration_id,actor_id,action,reason,created_at) VALUES(?,?,'admin_member_login','운영자 임시 로그인 요청',?)",registration.id,operator.id,time).run();
 const result=await sql(env.DB,"INSERT INTO sessions(token_hash,user_id,csrf,expires_at,authenticated_at) SELECT ?,u.id,?,?,0 FROM users u WHERE u.id=? AND u.kind='institution' AND NOT EXISTS(SELECT 1 FROM administrators WHERE user_id=u.id) AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE user_id=u.id) AND EXISTS(SELECT 1 FROM sessions s JOIN administrators a ON a.user_id=s.user_id WHERE s.token_hash=? AND s.user_id=? AND s.expires_at>? AND s.authenticated_at>=?)",hash,csrf,time+age,member.id,operator.token_hash,operator.id,time,time-600).run();
 if(statementChanges(result)!==1)fail('conflict','기관회원 또는 관리자 세션 상태가 변경되었습니다. 다시 로그인해 주세요.',409);
 return output({user:publicUser(member),csrf,isAdmin:false,adminPreview:true,previewKey:raw});
}
async function manageInstitutionMember(request,env,operator,rid) {
 const {member}=await adminInstitutionMember(env,operator,rid);
 if(request.method==='GET')return output(await adminMemberDetails(env,member));
 const body=await jsonBody(request,10000);
 if(body.userId!==member.id)fail('conflict','회원정보가 변경되었습니다. 다시 확인해 주세요.',409);
 if(request.method==='PATCH'){
  const name=text(body.name,80),phone=text(body.phone,30),province=text(body.province,30),city=text(body.city,40),town=Object.hasOwn(body,'town')?text(body.town,80):(province===member.province&&city===member.city?member.town||'':'');
  if(!name||(phone&&!/^0[0-9 -]{8,14}$/.test(phone))||Boolean(province)!==Boolean(city)||(town&&!city))fail('profile_required','담당자 이름·휴대전화·관심지역을 확인해 주세요.');
  const updated=await sql(env.DB,"UPDATE users SET name=?,phone=?,province=?,city=?,town=?,updated_at=? WHERE id=? AND kind='institution' AND NOT EXISTS(SELECT 1 FROM administrators WHERE user_id=?) AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE user_id=?) RETURNING *",name,phone,province,city,town,now(),member.id,member.id,member.id).first();
  if(!updated)fail('conflict','회원 상태가 변경되었습니다.',409);
  return output(await adminMemberDetails(env,updated));
 }
 if(body.confirm!=='회원삭제')fail('confirmation_required','회원삭제 확인이 필요합니다.');
 await sql(env.DB,"INSERT INTO deletion_jobs(user_id,account_delete,created_at) SELECT id,1,? FROM users WHERE id=? AND kind='institution' AND NOT EXISTS(SELECT 1 FROM administrators WHERE user_id=?) ON CONFLICT(user_id) DO UPDATE SET account_delete=1",now(),member.id,member.id).run();
 const job=await sql(env.DB,'SELECT user_id FROM deletion_jobs WHERE user_id=? AND account_delete=1',member.id).first();
 if(!job)fail('conflict','회원 상태가 변경되었습니다.',409);
 await completeDeletion(env,member.id,true);
 return output({deleted:true});
}
async function activitySession(request,env,mutate){if(!token(request,env))return null;try{return await session(request,env,{csrf:mutate});}catch(e){if(e.code==='authentication_required')return null;throw e;}}
async function route(request,env) {
 const url=new URL(request.url),path=url.pathname,mutate=!['GET','HEAD','OPTIONS'].includes(request.method);
 if(path==='/health')return output({service:'homecare-members',status:'ok',billingEnabled:false});
 if(request.method==='OPTIONS')return new Response(null,{status:204});
 if(mutate)requireOrigin(request,env);
 const origin=request.headers.get('Origin');if(origin&&!allowedOrigin(origin,env))fail('origin_denied','허용되지 않은 출처입니다.',403);
 if(request.headers.has(PREVIEW_HEADER)&&((path.startsWith('/api/auth/')&&mutate&&path!=='/api/auth/logout')||(request.method==='DELETE'&&['/api/me/account','/api/me/vault'].includes(path))))fail('forbidden','임시 로그인에서는 로그인·계정 보안 설정을 변경할 수 없습니다.',403);
 if(path==='/api/social-visits'&&request.method==='POST'){
  if(token(request,env))await session(request,env,{csrf:true});
  return output(await socialVisit(request,env,await jsonBody(request,160)));
 }
 if(path==='/api/admin/social-funnel'&&request.method==='GET'){
  await admin(request,env);
  return output(await socialReport(env,url.searchParams));
 }
 if(path==='/api/consultation-requests/open'&&request.method==='POST'){
  if(token(request,env))await session(request,env,{csrf:true});
  return output(await opened(request,env,await jsonBody(request,512),consultationTypes));
 }
 if(path==='/api/admin/consultation-funnel'&&request.method==='GET'){
  await admin(request,env);
  return output(await funnel(env,url.searchParams,consultationTypes));
 }
 if(path==='/api/consultation-requests'&&request.method==='POST'){const user=token(request,env)?await session(request,env,{csrf:true}):null;return output(await saveConsultation(request,env,user,await jsonBody(request,14000)),201);}
 if(path==='/api/consultation-requests/notification'&&request.method==='POST'){if(token(request,env))await session(request,env,{csrf:true});const body=await jsonBody(request,1000);if(!['start','finish'].includes(body.action))fail('invalid_notification','요청을 확인해 주세요.');return output(await consultationNotification(request,env,body,body.action));}
 if(path==='/api/consultation-requests/mine'&&request.method==='POST'){const user=token(request,env)?await session(request,env,{csrf:true}):null;return output(await requesterConsultations(request,env,user,await jsonBody(request,20000)));}
 if(path==='/api/consultation-requests/mine/detail'&&request.method==='POST'){const user=token(request,env)?await session(request,env,{csrf:true}):null;return output(await requesterConsultationDetail(request,env,user,await jsonBody(request,1000)));}
 if(path==='/api/consultation-requests/mine/update'&&request.method==='PATCH'){const user=token(request,env)?await session(request,env,{csrf:true}):null;return output(await updateRequesterConsultation(request,env,user,await jsonBody(request,14000)));}
 if(path==='/api/admin/consultation-requests'&&request.method==='GET'){await admin(request,env);return output(await listConsultations(env));}
 // Share activity uses the existing account session or a separate guest capability.
 if(path.startsWith('/api/activity/shares')){
  const user=await activitySession(request,env,mutate);
  if(path==='/api/activity/shares'&&request.method==='GET')return output(await listShares(request,env,user));
  if(path==='/api/activity/shares'&&request.method==='POST')return output(await createShare(request,env,user,await jsonBody(request)),201);
  const shareId=path.match(/^\/api\/activity\/shares\/([a-f0-9-]{36})$/i)?.[1];
  if(shareId&&request.method==='GET')return output(await getShare(request,env,user,shareId));
  const reissueId=path.match(/^\/api\/activity\/shares\/([a-f0-9-]{36})\/reissue$/i)?.[1];
  if(reissueId&&request.method==='POST')return output(await reissueShare(request,env,user,reissueId),201);
  if(shareId&&['PATCH','DELETE'].includes(request.method))return output(await changeShare(request,env,user,shareId,request.method==='PATCH'?await jsonBody(request,1000):{}));
 }
 if(path==='/api/activity/visit'&&request.method==='POST')return output(await visitShare(request,env,await jsonBody(request,1000),await activitySession(request,env,false)));
 if(path==='/api/guest/records'&&['GET','PUT'].includes(request.method)){
  await activitySession(request,env,mutate);
  return output(await guestRecords(request,env,mutate?await jsonBody(request):null));
 }
 if(path==='/api/auth/providers'&&request.method==='GET')return output(await providerPublicStates(env));
 if(path==='/api/auth/email/signup/verify'&&request.method==='POST')return signupEmailVerify(request,env);
 if(path==='/api/auth/email/signup/request'&&request.method==='POST')return signupEmailRequest(request,env);
 if(path==='/api/auth/signup'&&request.method==='POST')return signup(request,env);
 if(path==='/api/auth/login'&&request.method==='POST')return login(request,env);
 if(path==='/api/auth/recover'&&request.method==='POST')return recovery(request,env);
 if(path==='/api/auth/email'&&request.method==='GET'){
  const user=await session(request,env);
  if(env.EMAIL_ENABLED!=='true')return output({enabled:false,email:null,verified:false});
  const row=await sql(env.DB,'SELECT email,verified_at FROM member_emails WHERE user_id=?',user.id).first();
  return output({enabled:user.kind==='institution'||Boolean(await sql(env.DB,'SELECT user_id FROM administrators WHERE user_id=?',user.id).first()),email:row?.email||null,verified:Boolean(row?.verified_at)});
 }
 if(path==='/api/auth/email/enroll/request'&&request.method==='POST')return emailEnroll(request,env);
 if(path==='/api/auth/email/enroll/verify'&&request.method==='POST')return emailEnroll(request,env,'verify');
 if(path==='/api/auth/email/enroll/confirm'&&request.method==='POST')return emailEnroll(request,env,'confirm');
 if(path==='/api/auth/email/reset/request'&&request.method==='POST')return emailResetRequest(request,env);
 if(path==='/api/auth/email/reset/verify'&&request.method==='POST')return emailResetVerify(request,env);
 if(path==='/api/auth/email/reset/confirm'&&request.method==='POST')return emailResetConfirm(request,env);
 if(path==='/api/auth/common'&&request.method==='POST')return commonAccountLogin(request,env);
 let match;
 if(path==='/api/apps/homecare/session'&&request.method==='GET') {const user=await session(request,env,{complete:true});return output({user:{id:user.id,site:'homecare'},site:'homecare',isAdmin:url.hostname==='account.internal'&&user.authenticated_at!==0&&Boolean(await sql(env.DB,'SELECT user_id FROM administrators WHERE user_id=?',user.id).first())});}
 if(path==='/api/auth/session'&&request.method==='GET') {const user=await session(request,env);return output({user:publicUser(user),csrf:user.csrf,adminPreview:user.authenticated_at===0,isAdmin:Boolean(user.authenticated_at!==0&&await sql(env.DB,'SELECT user_id FROM administrators WHERE user_id=?',user.id).first())});}
 if(path==='/api/auth/logout'&&request.method==='POST') {const user=await session(request,env,{csrf:true});await sql(env.DB,'DELETE FROM sessions WHERE token_hash=?',user.token_hash).run();return output({loggedOut:true},200,request.headers.has(PREVIEW_HEADER)?{}:{'Set-Cookie':cookie(env)});}
 if(path==='/api/auth/complete'&&request.method==='POST') {const user=await session(request,env,{csrf:true}),body=await jsonBody(request,10000);if(user.kind!=='personal'||body.terms!==true)fail('invalid_onboarding','가입 정보를 확인해 주세요.');const p=profile(body);await sql(env.DB,"UPDATE users SET name=?,phone=?,province=?,city=?,town=?,onboarding='complete',terms_version=?,updated_at=? WHERE id=?",p.name,p.phone,p.province,p.city,p.town,TERMS,now(),user.id).run();return sessionResponse(env,await sql(env.DB,'SELECT * FROM users WHERE id=?',user.id).first(),200,user.token_hash);}
 /** SOFTM-AUTHZ-ATOMIC START 날짜:20261216 : 권한이 회수된 개인 관리자의 비밀번호 변경을 쓰기 트랜잭션에서 재검증 */
 if(path==='/api/auth/password'&&request.method==='POST') {
  const user=await session(request,env,{csrf:true});
  if(user.authenticated_at===0)fail('forbidden','임시 로그인에서는 계정 보안 정보를 변경할 수 없습니다.',403);
  if(user.kind!=='institution'&&!await sql(env.DB,'SELECT user_id FROM administrators WHERE user_id=?',user.id).first())fail('institution_account_required','비밀번호 변경 권한이 없습니다.',403);
  const body=await jsonBody(request,10000),c=await sql(env.DB,'SELECT * FROM credentials WHERE user_id=?',user.id).first();
  if(!c||!await verifyPassword(body.currentPassword,c.password_hash))fail('invalid_password','현재 비밀번호를 확인해 주세요.',401);
  const recoveryCode=random(),recoveryHash=await sha(recoveryCode),passwordHash=await hashPassword(body.password),time=now();
  const results=await env.DB.batch([
   sql(env.DB,`UPDATE credentials SET password_hash=?,recovery_hash=? WHERE user_id=? AND password_hash=? AND EXISTS(SELECT 1 FROM users u WHERE u.id=credentials.user_id AND (u.kind='institution' OR EXISTS(SELECT 1 FROM administrators a WHERE a.user_id=u.id))) AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND user_id=? AND expires_at>?) AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE user_id=?)`,passwordHash,recoveryHash,user.id,c.password_hash,user.token_hash,user.id,time,user.id),
   sql(env.DB,'DELETE FROM sessions WHERE user_id=? AND EXISTS(SELECT 1 FROM credentials WHERE user_id=? AND password_hash=? AND recovery_hash=?)',user.id,user.id,passwordHash,recoveryHash)
  ]);
  if(Number(results[0]?.meta?.changes)!==1)fail('institution_account_required','비밀번호 변경 권한이 없습니다.',403);
  const s=await newSession(env,user.id);return output({recoveryCode,csrf:s.csrf,user:publicUser(user)},200,{'Set-Cookie':cookie(env,s.raw,AGE)});
 }
 /** SOFTM-AUTHZ-ATOMIC END */
 if(path==='/api/me/profile'&&request.method==='PATCH') {const user=await session(request,env,{complete:true,csrf:true}),body=await jsonBody(request,10000);if(!user.username)profile(body);const province=text(body.province,30),city=text(body.city,40),town=Object.hasOwn(body,'town')?text(body.town,80):(province===user.province&&city===user.city?user.town||'':'');if(Boolean(province)!==Boolean(city)||(town&&!city))fail('region_incomplete','관심지역을 확인해 주세요.');if(await sql(env.DB,'SELECT user_id FROM care_recipients WHERE user_id=?',user.id).first())validateGuardian(body.name,body.phone);await sql(env.DB,'UPDATE users SET name=?,phone=?,province=?,city=?,town=?,notifications=?,updated_at=? WHERE id=?',text(body.name,80),text(body.phone,30),province,city,town,body.notifications===false?0:1,now(),user.id).run();return output(publicUser(await sql(env.DB,'SELECT * FROM users WHERE id=?',user.id).first()));}
 // SOFTM-GUARDIAN 날짜:20261120 : 상담 연락처는 대상자가 아니라 가입한 보호자 계정에서 조회
 if(path==='/api/me/care-recipient'&&['GET','PUT','DELETE'].includes(request.method))return recipientRoute(request,env,await session(request,env,{complete:true,csrf:mutate}));
 if(path==='/api/me/workspace'&&['GET','PUT'].includes(request.method))return workspace(request,env,await session(request,env,{complete:true,csrf:mutate}));
 if(['/api/me/vault','/api/me/account'].includes(path)&&request.method==='DELETE')return requestDeletion(request,env,await session(request,env,{csrf:true}),path.endsWith('/account'));
 if(path==='/api/me/shares'&&request.method==='GET') {const user=await session(request,env,{complete:true});return output((await sql(env.DB,'SELECT id,expires_at,created_at,viewed_at FROM shares WHERE user_id=? AND revoked_at IS NULL ORDER BY created_at DESC',user.id).all()).results);}
 if(path==='/api/me/shares'&&request.method==='POST') {const user=await session(request,env,{complete:true,csrf:true}),body=await jsonBody(request),snapshot=shareSnapshot(body),secret=random(),sid=id();await sql(env.DB,'INSERT INTO shares(id,token_hash,user_id,payload,expires_at,created_at) VALUES(?,?,?,?,?,?)',sid,await sha(secret),user.id,JSON.stringify(snapshot),now()+AGE,now()).run();return output({id:sid,url:`${env.WEB_ORIGIN}/care-share.html#${secret}`,expiresAt:now()+AGE},201);}
 if((match=path.match(/^\/api\/me\/shares\/([\w-]+)$/))&&request.method==='DELETE') {const user=await session(request,env,{complete:true,csrf:true});await sql(env.DB,"UPDATE shares SET revoked_at=COALESCE(revoked_at,?),retained_title=COALESCE(retained_title,json_extract(payload,'$.title')),payload='{}' WHERE id=? AND user_id=?",now(),match[1],user.id).run();return output({revoked:true});}
 if(path==='/api/shared'&&request.method==='POST') {await rateLimit(request,env,'share',60);const body=await jsonBody(request,10000),viewer=await activitySession(request,env,false),activity=await resolveFamily(request,env,body,viewer);if(activity)return output(activity);const hash=await sha(String(body.token||''));const row=await sql(env.DB,'SELECT s.* FROM shares s WHERE (s.token_hash=? OR s.id=(SELECT share_id FROM legacy_share_tokens WHERE token_hash=?)) AND s.revoked_at IS NULL AND s.expires_at>?',hash,hash,now()).first();if(!row)fail('share_expired','공유가 만료되었거나 중단되었습니다.',404);if(!viewer||viewer.id!==row.user_id)await sql(env.DB,'UPDATE shares SET viewed_at=? WHERE id=?',now(),row.id).run();return output({...JSON.parse(row.payload),expiresAt:row.expires_at});}
 if(path==='/api/registrations'&&['GET','POST'].includes(request.method)){const user=await session(request,env,{csrf:mutate});if(user.kind!=='institution')fail('institution_account_required','기관회원으로 로그인해 주세요.',403);return output(request.method==='GET'?await listRegistrations(env,user):await saveRegistration(env,user,await jsonBody(request,15000)));}
 if((match=path.match(/^\/api\/registrations\/([\w-]+)\/(document|submit)$/))) {const user=await session(request,env,{csrf:mutate});if(match[2]==='document'&&request.method==='POST')return output(await uploadDocument(request,env,user,match[1]));if(match[2]==='document'&&request.method==='GET')return downloadDocument(env,user,match[1]);if(match[2]==='submit'&&request.method==='POST')return output(await submitRegistration(env,user,match[1],await jsonBody(request,10000)));}
 if(path==='/api/admin/registrations'&&request.method==='GET')return output(await listRegistrations(env,await admin(request,env),true,url.searchParams.get('id')||''));
 if((match=path.match(/^\/api\/admin\/institution-members\/([\w-]+)\/preview$/))&&request.method==='POST')return switchInstitutionMember(request,env,await admin(request,env,true),match[1]);
 if((match=path.match(/^\/api\/admin\/institution-members\/([\w-]+)$/))&&['GET','PATCH','DELETE'].includes(request.method))return manageInstitutionMember(request,env,await admin(request,env,mutate),match[1]);
 if((match=path.match(/^\/api\/admin\/registrations\/([\w-]+)\/cancel-approval$/))&&request.method==='POST'){const operator=await admin(request,env,true);await adminInstitutionMember(env,operator,match[1]);return output(await cancelRegistrationApproval(env,operator,match[1],await jsonBody(request,10000)));}
 if(path==='/api/admin/registered-institutions'&&request.method==='GET'){await admin(request,env);return output(await listAdminInstitutionRegistrations(env,url));}
 if((match=path.match(/^\/api\/admin\/registrations\/([\w-]+)\/(document|review)$/))) {const user=await admin(request,env,mutate);if(match[2]==='document'&&request.method==='GET')return downloadDocument(env,user,match[1],true);if(match[2]==='review'&&request.method==='POST')return output(await reviewRegistration(env,user,match[1],await jsonBody(request,10000)));}
 // SOFTM-KEY START 날짜:20261121 : 운영자 재인증·담당자 CSRF를 거친 항목별 운영정보 API
 if(path==='/api/public/service-facts'&&request.method==='GET')return output(await publicFacts(env.INSTITUTIONS_DB,url.searchParams.has('ids')?url.searchParams.get('ids').split(','):undefined));
 // SOFTM-KEY 날짜:20261121 : 공개 기관·집계 요청도 API 도메인에서 기관 Worker로 전달하며 계정 자격증명은 제거
 if((request.method==='GET'&&/^\/api\/public\/institutions\/[^/]+(?:\/photos\/[^/]+)?$/.test(path))||(request.method==='POST'&&['/api/public/events','/api/public/pilot-events'].includes(path))){
  if(!env.INSTITUTIONS?.fetch)fail('service_unavailable','기관 서비스에 연결하지 못했습니다.',503);
  const headers=new Headers(request.headers);for(const name of ['Cookie','Authorization','X-CSRF-Token','Host',PREVIEW_HEADER])headers.delete(name);
  return env.INSTITUTIONS.fetch(new Request(`https://institution.internal${path}${url.search}`,{method:request.method,headers,...(mutate?{body:request.body,duplex:'half'}:{})}));
 }
 if(path==='/api/admin/service-pilot'&&request.method==='GET'){await admin(request,env);return output(await pilotDashboard(env.INSTITUTIONS_DB));}
 if((match=path.match(/^\/api\/(institutions|admin\/institutions)\/(\d{11})\/(service-facts|service-pilot)$/))){
  const operator=match[1].startsWith('admin'),user=operator?await admin(request,env,mutate):await session(request,env,{complete:true,csrf:mutate});
  if(!operator&&user.kind!=='institution')fail('forbidden','기관회원으로 로그인해 주세요.',403);
  if(match[3]==='service-pilot'&&operator&&request.method==='PUT')return output(await enrollPilot(env.INSTITUTIONS_DB,match[2],user,await jsonBody(request,10000)));
  if(match[3]==='service-facts'&&request.method==='GET')return output(await managedFacts(env.INSTITUTIONS_DB,match[2],user,operator));
  if(match[3]==='service-facts'&&request.method==='PUT')return output(await changeFacts(env.INSTITUTIONS_DB,match[2],user,await jsonBody(request,20000),operator));
 }
 // SOFTM-KEY END
 if(path==='/api/institution-inbox'&&request.method==='GET')return output(await inboxInstitutions(env,await session(request,env,{complete:true})));
 if((match=path.match(/^\/api\/institution-inbox\/([^/]+)(?:\/(receivers|[a-f0-9-]{36}))?$/i))){
  const user=await session(request,env,{complete:true,csrf:mutate}),institutionId=decodeURIComponent(match[1]);
  if(!match[2]&&request.method==='GET')return output(await inboxList(env,user,institutionId,url));
  if(match[2]==='receivers'&&['GET','PUT'].includes(request.method))return output(await receiverSettings(env,user,institutionId,mutate?await jsonBody(request,2000):null));
  if(match[2]&&request.method==='PATCH')return output(await updateInbox(env,user,institutionId,match[2],await jsonBody(request,1000)));
 }
 // Admin-only content management without creating accounts, memberships or agreements.
 if((match=path.match(/^\/api\/admin\/institution-content\/([^/]+)(.*)$/))){
  const operator=await admin(request,env,mutate),institutionId=decodeURIComponent(match[1]),suffix=match[2];
  if(!/^(?:\d{11}|(?:hira|manual):[A-Za-z0-9_-]{1,360})$/.test(institutionId))fail('invalid_institution','기관번호를 확인해 주세요.');
  const allowed=(!suffix&&['GET','POST'].includes(request.method))||(suffix==='/profile'&&request.method==='PUT')||(suffix==='/photos'&&request.method==='POST')||( /^\/photos\/[^/]+$/.test(suffix)&&['PATCH','DELETE'].includes(request.method))||(/^\/photos\/[^/]+\/content$/.test(suffix)&&request.method==='GET')||(suffix==='/submit'&&request.method==='POST')||(suffix==='/stats'&&request.method==='GET');
  if(!allowed)fail('not_found','지원하지 않는 기관 관리 기능입니다.',404);
  if(!env.INSTITUTIONS?.fetch)fail('service_unavailable','기관 서비스에 연결하지 못했습니다.',503);
  const headers=new Headers(request.headers);
  headers.set('Authorization',`Bearer ${await sessionToken(request,env)}`);headers.set('X-Care-Institution-Admin',institutionId);headers.delete('Cookie');headers.delete(PREVIEW_HEADER);
  const target=suffix?`/api/institutions/${encodeURIComponent(institutionId)}${suffix}`:`/api/admin/institution-content/${encodeURIComponent(institutionId)}`;
  return env.INSTITUTIONS.fetch(new Request(`https://institution.internal${target}${url.search}`,{method:request.method,headers,...(mutate?{body:request.body,duplex:'half'}:{})}));
 }
 if(path.startsWith('/api/institutions/')) {const user=await session(request,env,{complete:true,csrf:mutate});if(user.kind!=='institution')fail('institution_account_required','기관회원으로 로그인해 주세요.',403);if(path==='/api/institutions/claim')fail('registration_required','기관 가입 화면에서 증빙과 함께 신청해 주세요.',403);if(!env.INSTITUTIONS)fail('service_unavailable','기관 서비스에 연결하지 못했습니다.',503);const headers=new Headers(request.headers);headers.set('Authorization',`Bearer ${await sessionToken(request,env)}`);headers.delete('Cookie');headers.delete(PREVIEW_HEADER);headers.delete('X-Care-Institution-Admin');return env.INSTITUTIONS.fetch(new Request(`https://institution.internal${path}${url.search}`,{method:request.method,headers,body:mutate?request.body:undefined,duplex:'half'}));}
 fail('not_found','요청한 기능을 찾지 못했습니다.',404);
}
export async function handleRequest(request,env) {
 /** SOFTM-GUARDIAN START 날짜:20261120 : 동시 변경에 대한 DB 연락처 제약도 재입력 가능한 오류로 안내 */
 let response;
 try {response=await route(request,env);}
 catch(e){
  const constraint=String(e).includes('institution_already_managed'),guardian=String(e).includes('guardian_contact_required');
  response=Response.json({error:{code:guardian?'guardian_required':constraint?'institution_already_managed':e.code||'server_error',message:guardian?'연락받을 보호자의 이름과 휴대폰 번호를 먼저 저장해 주세요.':constraint?'이미 다른 담당자가 관리하는 기관입니다. 기존 권한을 확인해 주세요.':e.status?e.message:'요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'}},{status:guardian?400:constraint?409:e.status||500});
 }
 /** SOFTM-GUARDIAN END */
 const headers=new Headers(response.headers),origin=request.headers.get('Origin');
 headers.set('Cache-Control','no-store');headers.set('X-Content-Type-Options','nosniff');headers.set('Referrer-Policy','no-referrer');headers.set('Vary','Origin');
 if(origin&&allowedOrigin(origin,env)){headers.set('Access-Control-Allow-Origin',origin);headers.set('Access-Control-Allow-Credentials','true');headers.set('Access-Control-Allow-Headers','Content-Type, X-CSRF-Token, If-Match, X-Care-Guest, X-Care-Admin-Preview');headers.set('Access-Control-Allow-Methods','GET, POST, PUT, PATCH, DELETE, OPTIONS');}
 return new Response(response.body,{status:response.status,headers});
}
export async function handleScheduled(env) {
 await cleanConsultations(env);
 await cleanActivity(env);
 await env.DB.batch([sql(env.DB,'DELETE FROM sessions WHERE expires_at<?',now()),sql(env.DB,'DELETE FROM oauth_states WHERE expires_at<?',now()),sql(env.DB,'DELETE FROM auth_codes WHERE expires_at<?',now()),sql(env.DB,"UPDATE shares SET retained_title=COALESCE(retained_title,json_extract(payload,'$.title')),payload='{}' WHERE expires_at<? AND payload!='{}'",now()),sql(env.DB,'DELETE FROM rate_limits WHERE expires_at<?',now())]);
 for(const job of (await sql(env.DB,'SELECT * FROM deletion_jobs LIMIT 20').all()).results){try{await completeDeletion(env,job.user_id,Boolean(job.account_delete));}catch{ /* 다음 실행에서 재시도하며 개인정보를 로그에 남기지 않습니다. */ }}
 for(const job of (await sql(env.INSTITUTIONS_DB,'SELECT * FROM member_document_deletions LIMIT 50').all()).results){try{await fileStorage(env,'DOCUMENTS').delete(job.r2_key);await sql(env.INSTITUTIONS_DB,'DELETE FROM member_document_deletions WHERE r2_key=?',job.r2_key).run();}catch{}} // SOFTM-SUPABASE-STORAGE 날짜:20261121 : 저장소 장애 시 대기열을 남겨 다음 실행에서 재시도
}
export default {fetch:handleRequest,scheduled:(_controller,env,ctx)=>ctx.waitUntil(handleScheduled(env))};
/** SOFTM-MEMBERS END */
