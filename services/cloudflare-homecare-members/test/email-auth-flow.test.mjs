import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {environment,client} from './helpers.mjs';
import {now} from '../src/security.mjs';

/** SOFTM-EMAIL-AUTH-FLOW START 날짜:20261216 : 실제 API 경계에서 OTP 발송·이메일 소유증명·재설정 재사용 방지를 검증 */
test('Resend OTP verifies enrollment and reset while an email change invalidates old challenges',async()=>{
 const env=environment();
 env.DB.db.exec(readFileSync(new URL('../migrations/0090_email_auth.sql',import.meta.url),'utf8'));
 env.EMAIL_ENABLED='true';env.EMAIL_OTP_HMAC_KEY='test-only-otp-key-0123456789abcdef';
 env.RESEND_API_KEY='test-placeholder';env.EMAIL_FROM='Test <noreply@example.invalid>';
 const sent=[];
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{
  assert.equal(url,'https://api.resend.com/emails');
  const message=JSON.parse(options.body),match=message.text.match(/\b([0-9]{6})\b/);
  assert.ok(match);sent.push({to:message.to[0],code:match[1]});
  return Response.json({id:`mock-${sent.length}`});
 };
 try{
  const c=client(env),signupEmail='first@example.test';
  const requested=await c.call('/api/auth/email/signup/request',{method:'POST',body:{kind:'institution',terms:true,username:'email-user',email:signupEmail}});
  assert.equal(requested.status,200);assert.equal(requested.body.data.expiresIn,300);
  const signupChallenge=env.DB.db.prepare('SELECT * FROM email_challenges WHERE id=?').get(requested.body.data.challengeId);
  assert.equal(signupChallenge.code_hash.length,64);assert.notEqual(signupChallenge.code_hash,sent[0].code);
  assert.equal(signupChallenge.expires_at-signupChallenge.created_at,300);
  assert.equal(JSON.stringify(requested.body).includes(sent[0].code),false);
  const signup=await c.call('/api/auth/signup',{method:'POST',body:{kind:'institution',terms:true,username:'email-user',email:signupEmail,password:'long-password-for-test',challengeId:requested.body.data.challengeId,code:sent[0].code}});
  assert.equal(signup.status,201);
  assert.ok(env.DB.db.prepare('SELECT consumed_at FROM email_challenges WHERE id=?').get(requested.body.data.challengeId).consumed_at>0);
  assert.deepEqual((await c.call('/api/auth/email')).body.data,{enabled:true,email:signupEmail,verified:true});

  env.DB.db.prepare('UPDATE email_challenges SET created_at=? WHERE id=?').run(now()-61,requested.body.data.challengeId);
  const staleReset=await c.call('/api/auth/email/reset/request',{method:'POST',body:{username:'email-user',email:signupEmail}});
  assert.equal(staleReset.status,200);assert.equal(staleReset.body.data.expiresIn,300);
  const staleCode=sent[1].code;
  const enroll=await c.call('/api/auth/email/enroll/request',{method:'POST',body:{email:'next@example.test',currentPassword:'long-password-for-test'}});
  assert.equal(enroll.status,200);assert.equal(enroll.body.data.expiresIn,300);
  const confirmed=await c.call('/api/auth/email/enroll/confirm',{method:'POST',body:{currentPassword:'long-password-for-test',challengeId:enroll.body.data.challengeId,code:sent[2].code}});
  assert.deepEqual(confirmed.body.data,{email:'next@example.test',verified:true});
  assert.equal(env.DB.db.prepare('SELECT consumed_at FROM email_challenges WHERE id=?').get(staleReset.body.data.challengeId).consumed_at>0,true);
  const staleConfirmation=await c.call('/api/auth/email/reset/confirm',{method:'POST',body:{username:'email-user',challengeId:staleReset.body.data.challengeId,code:staleCode,password:'changed-password-123'}});
  assert.equal(staleConfirmation.status,400);assert.equal(staleConfirmation.body.error.code,'invalid_code');

  env.DB.db.prepare('UPDATE email_challenges SET created_at=? WHERE id=?').run(now()-61,enroll.body.data.challengeId);
  const exhausted=await c.call('/api/auth/email/reset/request',{method:'POST',body:{username:'email-user',email:'next@example.test'}});
  const wrongCode=sent[3].code==='000000'?'000001':'000000';
  for(let attempt=0;attempt<5;attempt++){
   const rejected=await c.call('/api/auth/email/reset/confirm',{method:'POST',body:{username:'email-user',challengeId:exhausted.body.data.challengeId,code:wrongCode,password:'changed-password-123'}});
   assert.equal(rejected.status,400);
  }
  const exhaustedChallenge=env.DB.db.prepare('SELECT attempts FROM email_challenges WHERE id=?').get(exhausted.body.data.challengeId);
  assert.equal(exhaustedChallenge.attempts,5);
  const exhaustedConfirmation=await c.call('/api/auth/email/reset/confirm',{method:'POST',body:{username:'email-user',challengeId:exhausted.body.data.challengeId,code:sent[3].code,password:'changed-password-123'}});
  assert.equal(exhaustedConfirmation.status,400);assert.equal(exhaustedConfirmation.body.error.code,'invalid_code');
  env.DB.db.prepare('UPDATE email_challenges SET created_at=? WHERE id=?').run(now()-61,exhausted.body.data.challengeId);
  const reset=await c.call('/api/auth/email/reset/request',{method:'POST',body:{username:'email-user',email:'next@example.test'}});
  assert.equal(reset.status,200);assert.equal(reset.body.data.expiresIn,300);
  const unknown=await c.call('/api/auth/email/reset/request',{method:'POST',body:{username:'missing-user',email:'next@example.test'}});
  assert.deepEqual(Object.keys(unknown.body.data).sort(),['challengeId','expiresIn']);
  assert.equal(unknown.body.data.expiresIn,reset.body.data.expiresIn);
  const challenge=env.DB.db.prepare('SELECT * FROM email_challenges WHERE id=?').get(reset.body.data.challengeId);
  assert.equal(challenge.code_hash.length,64);assert.notEqual(challenge.code_hash,sent[4].code);
  const changed=await c.call('/api/auth/email/reset/confirm',{method:'POST',body:{username:'email-user',challengeId:reset.body.data.challengeId,code:sent[4].code,password:'changed-password-123'}});
  assert.equal(changed.status,200);assert.ok(changed.body.data.recoveryCode);
  assert.equal((await c.call('/api/auth/session')).status,401);
  assert.equal((await c.call('/api/auth/login',{method:'POST',body:{username:'email-user',password:'long-password-for-test'}})).status,401);
  assert.equal((await c.call('/api/auth/login',{method:'POST',body:{username:'email-user',password:'changed-password-123'}})).status,200);
 }finally{globalThis.fetch=originalFetch;}
});

test('email reset rechecks a personal administrator membership in its final transaction',async()=>{
 const env=environment();
 env.DB.db.exec(readFileSync(new URL('../migrations/0090_email_auth.sql',import.meta.url),'utf8'));
 const c=client(env),signup=await c.signup('institution','personal-admin');
 env.EMAIL_ENABLED='true';env.EMAIL_OTP_HMAC_KEY='test-only-otp-key-0123456789abcdef';
 env.RESEND_API_KEY='test-placeholder';env.EMAIL_FROM='Test <noreply@example.invalid>';
 const originalFetch=globalThis.fetch;
 let code='';
 globalThis.fetch=async(_url,options)=>{
  code=JSON.parse(options.body).text.match(/\b([0-9]{6})\b/)?.[1]||'';
  return Response.json({id:'mock-admin-reset'});
 };
 try{
  const userId=signup.body.data.user.id;
  env.DB.db.prepare("UPDATE users SET kind='personal' WHERE id=?").run(userId);
  env.DB.db.prepare('INSERT INTO administrators(user_id,created_at) VALUES(?,?)').run(userId,now());
  env.DB.db.prepare('INSERT INTO member_emails(user_id,email,verified_at,updated_at) VALUES(?,?,?,?)').run(userId,'admin@example.test',now(),now());
  const originalPasswordHash=env.DB.db.prepare('SELECT password_hash FROM credentials WHERE user_id=?').get(userId).password_hash;
  const request=await c.call('/api/auth/email/reset/request',{method:'POST',body:{username:'personal-admin',email:'admin@example.test'}});
  assert.equal(request.status,200);assert.match(code,/^[0-9]{6}$/);
  const batch=env.DB.batch.bind(env.DB);
  env.DB.batch=async statements=>{env.DB.db.prepare('DELETE FROM administrators WHERE user_id=?').run(userId);return batch(statements);};
  const confirmed=await c.call('/api/auth/email/reset/confirm',{method:'POST',body:{username:'personal-admin',challengeId:request.body.data.challengeId,code,password:'new-admin-password-123'}});
  assert.equal(confirmed.status,409);assert.equal(confirmed.body.error.code,'invalid_code');
  assert.equal(env.DB.db.prepare('SELECT password_hash FROM credentials WHERE user_id=?').get(userId).password_hash,originalPasswordHash);
 }finally{globalThis.fetch=originalFetch;}
});

test('successful administrator email reset preserves UUID, personal type, membership, and profile',async()=>{
 const env=environment();
 env.DB.db.exec(readFileSync(new URL('../migrations/0090_email_auth.sql',import.meta.url),'utf8'));
 const c=client(env),signup=await c.signup('institution','preserved-admin'),userId=signup.body.data.user.id,time=now();
 env.DB.db.prepare("UPDATE users SET kind='personal',onboarding='complete',name='관리자',phone='010-1234-5678',province='경기도',city='부천시',terms_version='accepted',updated_at=? WHERE id=?").run(time,userId);
 env.DB.db.prepare('INSERT INTO administrators(user_id,created_at) VALUES(?,?)').run(userId,time);
 env.DB.db.prepare('INSERT INTO member_emails(user_id,email,verified_at,updated_at) VALUES(?,?,?,?)').run(userId,'preserved-admin@example.test',time,time);
 const beforeUser=env.DB.db.prepare('SELECT id,username,kind,onboarding,name,phone,province,city,terms_version FROM users WHERE id=?').get(userId);
 const beforeCredential=env.DB.db.prepare('SELECT * FROM credentials WHERE user_id=?').get(userId);
 env.EMAIL_ENABLED='true';env.EMAIL_OTP_HMAC_KEY='test-only-otp-key-0123456789abcdef';
 env.RESEND_API_KEY='test-placeholder';env.EMAIL_FROM='Test <noreply@example.invalid>';
 const originalFetch=globalThis.fetch;
 let code='';
 globalThis.fetch=async(_url,options)=>{
  code=JSON.parse(options.body).text.match(/\b([0-9]{6})\b/)?.[1]||'';
  return Response.json({id:'mock-preserved-admin-reset'});
 };
 try{
  const requested=await c.call('/api/auth/email/reset/request',{method:'POST',body:{username:'preserved-admin',email:'preserved-admin@example.test'}});
  const reset=await c.call('/api/auth/email/reset/confirm',{method:'POST',body:{username:'preserved-admin',challengeId:requested.body.data.challengeId,code,password:'updated-admin-password-123'}});
  assert.equal(reset.status,200);
  assert.deepEqual(env.DB.db.prepare('SELECT id,username,kind,onboarding,name,phone,province,city,terms_version FROM users WHERE id=?').get(userId),beforeUser);
  assert.equal(env.DB.db.prepare('SELECT user_id FROM administrators WHERE user_id=?').get(userId).user_id,userId);
  assert.equal(env.DB.db.prepare('SELECT count(*) n FROM users').get().n,1);
  const afterCredential=env.DB.db.prepare('SELECT * FROM credentials WHERE user_id=?').get(userId);
  assert.equal(afterCredential.user_id,beforeCredential.user_id);
  assert.notEqual(afterCredential.password_hash,beforeCredential.password_hash);
  assert.notEqual(afterCredential.recovery_hash,beforeCredential.recovery_hash);
  assert.equal(env.DB.db.prepare('SELECT count(*) n FROM sessions WHERE user_id=?').get(userId).n,0);
  assert.equal((await c.call('/api/auth/login',{method:'POST',body:{username:'preserved-admin',password:'updated-admin-password-123'}})).status,200);
 }finally{globalThis.fetch=originalFetch;}
});
/** SOFTM-EMAIL-AUTH-FLOW END */
