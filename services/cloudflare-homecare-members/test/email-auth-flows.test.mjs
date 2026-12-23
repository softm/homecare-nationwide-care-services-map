import test from 'node:test';
import assert from 'node:assert/strict';
import {environment,client} from './helpers.mjs';
import {hashPassword,now,random,sha,verifyPassword} from '../src/security.mjs';

const email='Admin.Example@example.test';
const normalizedEmail='admin.example@example.test';
const password='existing-admin-password';
const savedWorkspace={v:1,baskets:{daycare:['24215000294']},activeCompare:{daycare:[]},consultations:[]};

function assertMismatch(result){
 assert.equal(result.status,400);
 assert.equal(result.body.error.code,'reset_identity_mismatch');
 assert.equal(result.body.error.message,'입력하신 아이디와 이메일 정보를 확인해 주세요.');
 assert.equal(result.body.data,undefined);
}

function enableEmail(env){
 env.EMAIL_ENABLED='true';
 env.EMAIL_OTP_HMAC_KEY='email-test-hmac-key-'.repeat(3);
 env.RESEND_API_KEY='test-placeholder';
 env.EMAIL_FROM='돌봄한눈 <no-reply@example.test>';
}

function mockEmail(t,{fail=false}={}){
 const messages=[];let shouldFail=fail;
 t.mock.method(globalThis,'fetch',async(url,request)=>{
  assert.equal(url,'https://api.resend.com/emails');
  const body=JSON.parse(request.body);
  const code=body.text.match(/인증번호:\s*(\d{6})/)?.[1];
  assert.ok(code,'mail contains a six-digit OTP');
  messages.push({to:body.to[0],code});
  return shouldFail?new Response('private provider error',{status:503}):Response.json({id:`mock-${messages.length}`});
 });
 messages.failNext=()=>{shouldFail=true;};
 return messages;
}

async function createEmailAdmin(env){
 const c=client(env);
 const response=await c.social('email-admin');
 const userId=response.body.data.user.id;
 env.DB.db.prepare('INSERT INTO administrators VALUES(?,?)').run(userId,now());
 env.DB.db.prepare('UPDATE users SET username=? WHERE id=?').run('emailadmin',userId);
 env.DB.db.prepare('INSERT INTO credentials(user_id,password_hash,recovery_hash) VALUES(?,?,?)').run(userId,await hashPassword(password),await sha(random()));
 return {c,userId};
}

async function requestEnrollment(c,messages,address=email){
 const request=await c.call('/api/auth/email/enroll/request',{method:'POST',body:{email:address,currentPassword:password}});
 assert.equal(request.status,200);
 const message=messages.at(-1);
 assert.equal(message.to,address.trim().toLowerCase());
 return {challengeId:request.body.data.challengeId,code:message.code};
}

/** SOFTM-EMAIL-FLOW-TEST START 날짜:20261216 : 공개 API 경계와 이메일 OTP 상태를 실제 Worker 경로로 검증 */
test('가입 이메일 OTP를 검증하기 전 계정을 만들지 않고 기존 가입 약관·기관 정책을 유지한다',async t=>{
 const env=environment();enableEmail(env);const messages=mockEmail(t),c=client(env);
 const request=await c.call('/api/auth/email/signup/request',{method:'POST',body:{kind:'institution',terms:true,username:'newinstitution',email}});
 assert.equal(request.status,200);
 assert.equal(messages[0].to,normalizedEmail);
 const challenge=env.DB.db.prepare('SELECT * FROM email_challenges WHERE id=?').get(request.body.data.challengeId);
 assert.notEqual(challenge.code_hash,messages[0].code);
 assert.equal(env.DB.db.prepare('SELECT count(*) n FROM users').get().n,0);
 const signup=await c.call('/api/auth/signup',{method:'POST',body:{kind:'institution',terms:true,username:'newinstitution',password:'long-password-for-test',email,challengeId:challenge.id,code:messages[0].code}});
 assert.equal(signup.status,201);
 assert.equal(signup.body.data.user.kind,'institution');
 const stored=env.DB.db.prepare('SELECT * FROM member_emails WHERE user_id=?').get(signup.body.data.user.id);
 assert.equal(stored.email,normalizedEmail);
 assert.ok(stored.verified_at>0);
 env.DB.db.prepare('UPDATE email_challenges SET created_at=? WHERE email=?').run(now()-61,normalizedEmail);
 const changedEmail='changed-institution@example.test';
 const enrollment=await c.call('/api/auth/email/enroll/request',{method:'POST',body:{email:changedEmail,currentPassword:'long-password-for-test'}});
 assert.equal(enrollment.status,200);
 const enrollmentCode=messages.at(-1).code;
 assert.equal((await c.call('/api/auth/email/enroll/confirm',{method:'POST',body:{challengeId:enrollment.body.data.challengeId,code:enrollmentCode,currentPassword:'long-password-for-test'}})).status,200);
 env.DB.db.prepare('UPDATE email_challenges SET created_at=? WHERE email=?').run(now()-61,changedEmail);
 const resetRequest=await c.call('/api/auth/email/reset/request',{method:'POST',body:{username:'newinstitution',email:changedEmail}});
 assert.equal(resetRequest.status,200);
 const resetCode=messages.at(-1).code;
 assert.equal((await c.call('/api/auth/email/reset/confirm',{method:'POST',body:{username:'newinstitution',challengeId:resetRequest.body.data.challengeId,code:resetCode,password:'changed-institution-password'}})).status,200);
 assert.equal((await c.call('/api/auth/login',{method:'POST',body:{username:'newinstitution',password:'changed-institution-password'}})).status,200);
 assert.equal((await c.call('/api/auth/signup',{method:'POST',body:{kind:'institution',terms:true,username:'anotherinstitution',password:'long-password-for-test',email,challengeId:challenge.id,code:messages[0].code}})).status,400);
 assert.equal(env.DB.db.prepare('SELECT count(*) n FROM users').get().n,1);
});

test('개인 SNS 관리자는 같은 이메일 API를 사용하고 비관리 개인 SNS 계정에는 권한을 주지 않는다',async t=>{
 const env=environment();enableEmail(env);const messages=mockEmail(t),{c,userId}=await createEmailAdmin(env);
 const status=await c.call('/api/auth/email');
 assert.deepEqual(status.body.data,{enabled:true,email:null,verified:false});
 const challenge=await requestEnrollment(c,messages);
 const confirmed=await c.call('/api/auth/email/enroll/confirm',{method:'POST',body:{...challenge,currentPassword:password}});
 assert.equal(confirmed.status,200);
 assert.deepEqual(confirmed.body.data,{email:normalizedEmail,verified:true});
 const personal=client(env);await personal.social('regular-person');
 const denied=await personal.call('/api/auth/email/enroll/request',{method:'POST',body:{email:'other@example.test',currentPassword:password}});
 assert.equal(denied.status,403);
 assert.equal(env.DB.db.prepare('SELECT count(*) n FROM member_emails').get().n,1);
 assert.equal(messages.length,1);
 assert.equal(env.DB.db.prepare('SELECT id FROM users WHERE id=?').get(userId).id,userId);
});

test('등록된 이메일만 같은 계정을 재설정하고 모든 세션을 폐기하되 기존 회원·SNS 자료는 보존한다',async t=>{
 const env=environment();enableEmail(env);const messages=mockEmail(t),{c,userId}=await createEmailAdmin(env);
 assert.equal((await c.call('/api/me/workspace',{method:'PUT',body:savedWorkspace,headers:{'If-Match':'0'}})).status,200);
 const storedWorkspace=(await c.call('/api/me/workspace')).body.data.workspace;
 const enroll=await requestEnrollment(c,messages);
 assert.equal((await c.call('/api/auth/email/enroll/confirm',{method:'POST',body:{...enroll,currentPassword:password}})).status,200);
 env.DB.db.prepare('UPDATE email_challenges SET created_at=? WHERE email=?').run(now()-61,normalizedEmail);
 const second=client(env);
 assert.equal((await second.call('/api/auth/login',{method:'POST',body:{username:'emailadmin',password}})).status,200);
 const unknown=await second.call('/api/auth/email/reset/request',{method:'POST',body:{username:'missing-user',email:normalizedEmail}});
 const wrongEmail=await second.call('/api/auth/email/reset/request',{method:'POST',body:{username:'emailadmin',email:'wrong@example.test'}});
 assertMismatch(unknown);assertMismatch(wrongEmail);
 assert.equal(messages.length,1);
 const request=await second.call('/api/auth/email/reset/request',{method:'POST',body:{username:'emailadmin',email:email}});
 assert.equal(request.status,200);
 assert.equal(messages.length,2);
 assert.equal(messages.at(-1).to,normalizedEmail);
 const reset=await second.call('/api/auth/email/reset/confirm',{method:'POST',body:{username:'emailadmin',challengeId:request.body.data.challengeId,code:messages.at(-1).code,password:'reset-admin-password'}});
 assert.equal(reset.status,200);
 assert.ok(reset.body.data.recoveryCode);
 assert.equal((await c.call('/api/auth/session')).status,401);
 assert.equal((await second.call('/api/auth/session')).status,401);
 const user=env.DB.db.prepare('SELECT id,kind,name,phone,province,city FROM users WHERE id=?').get(userId);
 assert.equal(user.id,userId);assert.equal(user.kind,'personal');assert.equal(user.name,'email-admin');
 assert.equal(env.DB.db.prepare('SELECT user_id FROM common_accounts WHERE user_id=?').get(userId).user_id,userId);
 assert.deepEqual((await client(env).call('/api/auth/login',{method:'POST',body:{username:'emailadmin',password:'reset-admin-password'}})).body.data.user.id,userId);
 const sns=client(env);
 assert.equal((await sns.social('email-admin')).body.data.user.id,userId);
 assert.deepEqual((await sns.call('/api/me/workspace')).body.data.workspace,storedWorkspace);
 assert.equal(env.DB.db.prepare('SELECT email FROM member_emails WHERE user_id=?').get(userId).email,normalizedEmail);
});

test('이메일 확인 전 만료와 확인 코드 재사용을 거부한다',async t=>{
 const env=environment();enableEmail(env);const messages=mockEmail(t),{c}=await createEmailAdmin(env);
 const expired=await requestEnrollment(c,messages);
 env.DB.db.prepare('UPDATE email_challenges SET expires_at=0 WHERE id=?').run(expired.challengeId);
 assert.equal((await c.call('/api/auth/email/enroll/confirm',{method:'POST',body:{...expired,currentPassword:password}})).status,400);
 const active=await requestEnrollment(c,messages,'second@example.test');
 assert.equal((await c.call('/api/auth/email/enroll/confirm',{method:'POST',body:{...active,currentPassword:password}})).status,200);
 assert.equal((await c.call('/api/auth/email/enroll/confirm',{method:'POST',body:{...active,currentPassword:password}})).status,400);
 assert.equal(env.DB.db.prepare('SELECT email FROM member_emails').get().email,'second@example.test');
});

test('OTP 오답은 다섯 번으로 제한하고 횟수 초과 후 정답도 거부한다',async t=>{
 const env=environment();enableEmail(env);const messages=mockEmail(t),{c}=await createEmailAdmin(env);
 const challenge=await requestEnrollment(c,messages);
 const wrongCode=challenge.code==='000000'?'000001':'000000';
 for(let attempt=0;attempt<5;attempt++){
  assert.equal((await c.call('/api/auth/email/enroll/confirm',{method:'POST',body:{challengeId:challenge.challengeId,code:wrongCode,currentPassword:password}})).status,400);
 }
 assert.equal(env.DB.db.prepare('SELECT attempts FROM email_challenges WHERE id=?').get(challenge.challengeId).attempts,5);
 assert.equal((await c.call('/api/auth/email/enroll/confirm',{method:'POST',body:{...challenge,currentPassword:password}})).status,400);
 assert.equal(env.DB.db.prepare('SELECT count(*) n FROM member_emails').get().n,0);
});

test('관리자 권한 회수와 Resend 실패는 인증 완료를 허용하지 않고 실패 시 인증 요청 ID를 반환하지 않는다',async t=>{
 const env=environment();enableEmail(env);const messages=mockEmail(t),{c,userId}=await createEmailAdmin(env);
 const pending=await requestEnrollment(c,messages);
 const batch=env.DB.batch.bind(env.DB);
 env.DB.batch=async statements=>{
  env.DB.db.prepare('DELETE FROM administrators WHERE user_id=?').run(userId);
  return batch(statements);
 };
 assert.equal((await c.call('/api/auth/email/enroll/confirm',{method:'POST',body:{...pending,currentPassword:password}})).status,409);
 env.DB.batch=batch;
 assert.equal(env.DB.db.prepare('SELECT count(*) n FROM member_emails').get().n,0);

 env.DB.db.prepare('INSERT INTO administrators VALUES(?,?)').run(userId,now());
 const institution=client(env);
 env.DB.db.prepare('INSERT INTO member_emails(user_id,email,verified_at,updated_at) VALUES(?,?,?,?)').run(userId,'verified@example.test',now(),now());
 messages.failNext();
 const unknown=await institution.call('/api/auth/email/reset/request',{method:'POST',body:{username:'missing-user',email:'verified@example.test'}});
 const failure=await institution.call('/api/auth/email/reset/request',{method:'POST',body:{username:'emailadmin',email:'verified@example.test'}});
 assertMismatch(unknown);
 assert.equal(failure.status,503);
 assert.equal(failure.body.error.code,'email_delivery_failed');
 assert.equal(failure.body.data,undefined);
 assert.equal(messages.length,2);
 assert.ok(env.DB.db.prepare('SELECT consumed_at FROM email_challenges WHERE email=?').get('verified@example.test').consumed_at);
 assert.equal((await institution.call('/api/auth/email/reset/confirm',{method:'POST',body:{username:'emailadmin',challengeId:env.DB.db.prepare('SELECT id FROM email_challenges WHERE email=?').get('verified@example.test').id,code:messages.at(-1).code,password:'reset-admin-password'}})).status,400);
});

test('관리자 권한이 재설정 확인 전에 회수되면 암호를 바꾸지 않는다',async t=>{
 const env=environment();enableEmail(env);const messages=mockEmail(t),{c,userId}=await createEmailAdmin(env);
 env.DB.db.prepare('INSERT INTO member_emails(user_id,email,verified_at,updated_at) VALUES(?,?,?,?)').run(userId,normalizedEmail,now(),now());
 const request=await c.call('/api/auth/email/reset/request',{method:'POST',body:{username:'emailadmin',email:normalizedEmail}});
 const sentCode=messages.at(-1).code;
 const batch=env.DB.batch.bind(env.DB);
 env.DB.batch=async statements=>{
  env.DB.db.prepare('DELETE FROM administrators WHERE user_id=?').run(userId);
  return batch(statements);
 };
 const result=await c.call('/api/auth/email/reset/confirm',{method:'POST',body:{username:'emailadmin',challengeId:request.body.data.challengeId,code:sentCode,password:'unauthorized-reset-password'}});
 env.DB.batch=batch;
 assert.equal(result.status,409);
 assert.equal(env.DB.db.prepare('SELECT email FROM member_emails WHERE user_id=?').get(userId).email,normalizedEmail);
 assert.equal(await verifyPassword(password,env.DB.db.prepare('SELECT password_hash FROM credentials WHERE user_id=?').get(userId).password_hash),true);
 assert.equal(env.DB.db.prepare('SELECT count(*) n FROM sessions WHERE user_id=?').get(userId).n,1);
});

test('동시에 같은 OTP를 제출해도 계정 이메일 변경은 한 번만 성공한다',async t=>{
 const env=environment();enableEmail(env);const messages=mockEmail(t),{c}=await createEmailAdmin(env);
 const challenge=await requestEnrollment(c,messages);
 const payload={method:'POST',body:{...challenge,currentPassword:password}};
 const [first,second]=await Promise.all([
  c.call('/api/auth/email/enroll/confirm',payload),
  c.call('/api/auth/email/enroll/confirm',payload)
 ]);
 assert.equal([first,second].filter(result=>result.status===200).length,1);
 assert.equal([first,second].filter(result=>result.status!==200).length,1);
 assert.equal(env.DB.db.prepare('SELECT count(*) n FROM member_emails').get().n,1);
 assert.equal(env.DB.db.prepare('SELECT consumed_at FROM email_challenges WHERE id=?').get(challenge.challengeId).consumed_at>0,true);
});
/** SOFTM-EMAIL-FLOW-TEST END */

test('invalid and duplicate addresses never reach Resend; reset rejects mismatches',async t=>{
 const env=environment(),owner=client(env),other=client(env);
 const a=await owner.signup('institution','owner-account'),b=await other.signup('institution','other-account');
 assert.equal(a.status,201);assert.equal(b.status,201);
 const uid=a.body.data.user.id,address='shared@example.test';
 env.DB.db.prepare('INSERT INTO member_emails VALUES(?,?,?,?)').run(uid,address,now(),now());
 enableEmail(env);const messages=mockEmail(t);
 const request=(path,body,ip='test')=>other.call(path,{method:'POST',body,headers:{'CF-Connecting-IP':ip}});
 const signupBody={kind:'institution',terms:true,username:'new-account'};
 for(const [i,email] of [undefined,'','   ','bad@domain',{},'a@@example.test'].entries()){
  for(const [path,body] of [
   ['/api/auth/email/signup/request',{...signupBody,email}],
   ['/api/auth/email/reset/request',{username:'owner-account',email}],
   ['/api/auth/email/enroll/request',{email,currentPassword:'long-password-for-test'}]
  ]){
   const response=await request(path,body,'invalid-'+i);
   assert.equal(response.status,400);assert.equal(response.body.error.code,'invalid_email');
  }
 }
 const duplicate=await request('/api/auth/email/signup/request',{...signupBody,email:' SHARED@example.test '});
 const enroll=await request('/api/auth/email/enroll/request',{email:address,currentPassword:'long-password-for-test'});
 const wrong=await request('/api/auth/email/reset/request',{username:'other-account',email:address});
 const missing=await request('/api/auth/email/reset/request',{username:'owner-account',email:'missing@example.test'});
 assertMismatch(wrong);assertMismatch(missing);
 const own=await owner.call('/api/auth/email/enroll/request',{method:'POST',body:{email:address,currentPassword:'long-password-for-test'}});
 for(const r of [duplicate,enroll,own]){
  assert.equal(r.status,409);
  assert.equal(r.body.error.code,'email_already_registered');
  assert.equal(r.body.data,undefined);
 }
 assert.equal(messages.length,0);
 assert.equal(env.DB.db.prepare('SELECT count(*) n FROM email_challenges WHERE email=?').get(address).n,0);
});

test('ownership is rechecked atomically when signup or enrollment OTP is confirmed',async t=>{
 const env=environment(),owner=client(env),other=client(env);
 const a=await owner.signup('institution','owner-race'),b=await other.signup('institution','other-race');
 const uid=a.body.data.user.id,otherId=b.body.data.user.id;
 enableEmail(env);const messages=mockEmail(t);
 const signupBody={kind:'institution',terms:true,username:'new-race',email:'race-signup@example.test'};
 const signup=await other.call('/api/auth/email/signup/request',{method:'POST',body:signupBody});
 assert.equal(signup.status,200);
 const enroll=await other.call('/api/auth/email/enroll/request',{method:'POST',body:{email:'race-enroll@example.test',currentPassword:'long-password-for-test'}});
 assert.equal(enroll.status,200);assert.equal(messages.length,2);
 env.DB.db.prepare('INSERT INTO member_emails VALUES(?,?,?,?)').run(uid,signupBody.email,now(),now());
 const blockedSignup=await other.call('/api/auth/signup',{method:'POST',body:{...signupBody,password:'long-password-for-test',challengeId:signup.body.data.challengeId,code:messages[0].code}});
 assert.equal(blockedSignup.status,409);
 assert.equal(env.DB.db.prepare('SELECT count(*) n FROM users').get().n,2);
 env.DB.db.prepare('UPDATE member_emails SET email=? WHERE user_id=?').run('race-enroll@example.test',uid);
 const blockedEnroll=await other.call('/api/auth/email/enroll/confirm',{method:'POST',body:{currentPassword:'long-password-for-test',challengeId:enroll.body.data.challengeId,code:messages[1].code}});
 assert.equal(blockedEnroll.status,409);
 assert.equal(env.DB.db.prepare('SELECT email FROM member_emails WHERE user_id=?').get(otherId),undefined);
 assert.equal(env.DB.db.prepare('SELECT email FROM member_emails WHERE user_id=?').get(uid).email,'race-enroll@example.test');
});

test('reset verification unlock grant is single-use and does not change credentials until final confirmation',async t=>{
 const env=environment(),c=client(env),other=client(env);
 const a=await c.signup('institution','reset-step-user'),b=await other.signup('institution','reset-other-user');
 const uid=a.body.data.user.id;
 env.DB.db.prepare('INSERT INTO member_emails VALUES(?,?,?,?)').run(uid,'reset-step@example.test',now(),now());
 enableEmail(env);const messages=mockEmail(t);
 const call=(route,body)=>c.call('/api/auth/email/reset/'+route,{method:'POST',body});
 const req=await call('request',{username:'reset-step-user',email:'reset-step@example.test'});
 assert.equal(req.status,200);
 const challengeId=req.body.data.challengeId,username='reset-step-user',code=messages[0].code;
 const original=env.DB.db.prepare('SELECT password_hash FROM credentials WHERE user_id=?').get(uid).password_hash;
 const wrong=code==='000000'?'000001':'000000';
 for(let i=0;i<4;i++)assert.equal((await call('verify',{username,challengeId,code:wrong})).status,400);
 const verified=await call('verify',{username,challengeId,code});
 assert.equal(verified.status,200);assert.equal(verified.body.data.verified,true);
 const verificationToken=verified.body.data.verificationToken;assert.match(verificationToken,/^[A-Za-z0-9_-]{43}$/);
 assert.equal(env.DB.db.prepare('SELECT password_hash FROM credentials WHERE user_id=?').get(uid).password_hash,original);
 assert.equal(env.DB.db.prepare('SELECT attempts FROM email_challenges WHERE id=?').get(challengeId).attempts,5);
 const payload={username,challengeId,verificationToken,password:'changed-pass-123'};
 assert.equal((await call('confirm',{...payload,username:'reset-other-user'})).status,400);
 assert.equal((await call('confirm',{...payload,verificationToken:'x'.repeat(43)})).status,400);
 assert.equal((await call('confirm',{username,challengeId,code,password:'changed-pass-123'})).status,400);
 assert.equal((await call('confirm',payload)).status,200);
 assert.equal((await call('confirm',payload)).status,400);
 assert.equal(await verifyPassword('changed-pass-123',env.DB.db.prepare('SELECT password_hash FROM credentials WHERE user_id=?').get(uid).password_hash),true);
});
test('reset verification grant expires and is invalidated by a credential change',async t=>{
 const env=environment(),c=client(env);
 const a=await c.signup('institution','reset-expire-user'),uid=a.body.data.user.id;
 env.DB.db.prepare('INSERT INTO member_emails VALUES(?,?,?,?)').run(uid,'reset-expire@example.test',now(),now());
 enableEmail(env);const messages=mockEmail(t);
 const call=(route,body)=>c.call('/api/auth/email/reset/'+route,{method:'POST',body});
 const username='reset-expire-user',email='reset-expire@example.test';
 for(const scenario of ['expired','credential-changed']){
  const request=await call('request',{username,email}),challengeId=request.body.data.challengeId;
  const verified=await call('verify',{username,challengeId,code:messages.at(-1).code});
  assert.equal(verified.status,200);
  if(scenario==='expired')env.DB.db.prepare('UPDATE email_challenges SET expires_at=0,created_at=? WHERE id=?').run(now()-61,challengeId);
  else env.DB.db.prepare('UPDATE credentials SET recovery_hash=? WHERE user_id=?').run('changed-recovery-hash',uid);
  const result=await call('confirm',{username,challengeId,verificationToken:verified.body.data.verificationToken,password:'changed-pass-123'});
  assert.ok([400,409].includes(result.status));assert.equal(await verifyPassword('long-password-for-test',env.DB.db.prepare('SELECT password_hash FROM credentials WHERE user_id=?').get(uid).password_hash),true);
 }
});

test('signup OTP verification grants password entry without creating an account and remains one-time',async t=>{
 const env=environment(),c=client(env);enableEmail(env);const messages=mockEmail(t);
 const fields={kind:'institution',terms:true,username:'signup-gate',email:'signup-gate@example.test'};
 const req=await c.call('/api/auth/email/signup/request',{method:'POST',body:fields});assert.equal(req.status,200);
 const challengeId=req.body.data.challengeId,code=messages[0].code;
 const verify=body=>c.call('/api/auth/email/signup/verify',{method:'POST',body:{...fields,challengeId,...body}});
 const wrong=code==='000000'?'000001':'000000';
 assert.equal((await verify({code:wrong})).status,400);
 const good=await verify({code});assert.equal(good.status,200);assert.equal(good.body.data.verified,true);
 assert.equal(env.DB.db.prepare('SELECT count(*) n FROM users').get().n,0);
 const payload={...fields,password:'long-password-for-test',challengeId,verificationToken:good.body.data.verificationToken};
 const complete=body=>c.call('/api/auth/signup',{method:'POST',body});
 assert.equal((await complete({...payload,email:'wrong@example.test'})).status,400);
 assert.equal((await complete({...payload,verificationToken:'x'.repeat(43)})).status,400);
 assert.equal((await complete(payload)).status,201);
 assert.equal((await complete(payload)).status,400);
 assert.equal(env.DB.db.prepare('SELECT count(*) n FROM users').get().n,1);
});

test('email enrollment OTP verification does not save address until final action; grant is bound to account and address',async t=>{
 const env=environment(),c=client(env),other=client(env);
 const a=await c.signup('institution','enroll-gate'),b=await other.signup('institution','enroll-other-gate');
 const uid=a.body.data.user.id,original='original@example.test';
 env.DB.db.prepare('INSERT INTO member_emails VALUES(?,?,?,?)').run(uid,original,now(),now());
 enableEmail(env);const messages=mockEmail(t);
 const fields={email:'new-enroll@example.test',currentPassword:'long-password-for-test'};
 const call=(route,body,who=c)=>who.call('/api/auth/email/enroll/'+route,{method:'POST',body});
 const req=await call('request',fields);assert.equal(req.status,200);
 const challengeId=req.body.data.challengeId,code=messages[0].code,wrong=code==='000000'?'000001':'000000';
 assert.equal((await call('verify',{...fields,challengeId,code:wrong})).status,400);
 const good=await call('verify',{...fields,challengeId,code});assert.equal(good.status,200);assert.equal(good.body.data.verified,true);
 assert.equal(env.DB.db.prepare('SELECT email FROM member_emails WHERE user_id=?').get(uid).email,original);
 const payload={...fields,challengeId,verificationToken:good.body.data.verificationToken};
 assert.equal((await call('confirm',payload,other)).status,400);
 assert.equal((await call('confirm',{...payload,email:'wrong@example.test'})).status,400);
 assert.equal((await call('confirm',payload)).status,200);
 assert.equal((await call('confirm',payload)).status,400);
 assert.equal(env.DB.db.prepare('SELECT email FROM member_emails WHERE user_id=?').get(uid).email,fields.email);
 assert.equal(env.DB.db.prepare('SELECT email FROM member_emails WHERE user_id=?').get(b.body.data.user.id),undefined);
});
