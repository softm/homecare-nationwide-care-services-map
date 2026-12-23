import {randomInt,createHmac} from 'node:crypto';
import {fail,now,id,sql,equal,sha,rateLimit,hashPassword,random} from './security.mjs';
import {sendEmail} from './email-service.mjs';

export function normalizeEmail(value){
 if(typeof value!=='string'||!value.trim())fail('invalid_email','이메일을 입력해 주세요.');
 const email=value.trim().toLowerCase();
 if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail('invalid_email','이메일 주소를 확인해 주세요.');
 return email;
}
export function codeDigest(env,challengeId,code){
 if(typeof env.EMAIL_OTP_HMAC_KEY!=='string'||env.EMAIL_OTP_HMAC_KEY.length<32)fail('email_unavailable','이메일 인증을 사용할 수 없습니다.',503);
 return createHmac('sha256',env.EMAIL_OTP_HMAC_KEY).update(JSON.stringify([challengeId,code])).digest('hex');
}
export async function issueEmailChallenge(request,env,{purpose,email,userId=null,username=null,credentialSnapshot=null}){
 if(env.EMAIL_ENABLED!=='true')fail('email_unavailable','이메일 인증을 사용할 수 없습니다.',503);
 if(!['signup','enroll','reset'].includes(purpose))throw Error('invalid purpose');
 email=normalizeEmail(email);
 await rateLimit(request,env,'email-issue',5);
 if(purpose!=='reset'&&await sql(env.DB,'SELECT 1 FROM member_emails WHERE lower(trim(email))=? LIMIT 1',email).first()){
  fail('email_already_registered','이미 등록된 이메일입니다. 다른 이메일을 입력해 주세요.',409);
 }
 const time=now(),challengeId=id(),code=String(randomInt(1000000)).padStart(6,'0');
 const digest=codeDigest(env,challengeId,code);
 const row=await sql(env.DB,`INSERT INTO email_challenges(id,user_id,username,email,purpose,code_hash,created_at,expires_at,credential_snapshot)
 SELECT ?,?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM email_challenges WHERE email=? AND created_at>?) AND (SELECT count(*) FROM email_challenges WHERE email=? AND created_at>?)<5 RETURNING id`,challengeId,userId,username,email,purpose,digest,time,time+300,credentialSnapshot,email,time-60,email,time-3600).first();
 if(!row)fail('rate_limited','잠시 후 다시 요청해 주세요.',429);
 try{await sendEmail(env,{to:email,subject:'돌봄한눈 이메일 인증번호',text:'인증번호: '+code+' (5분 이내 사용). 요청하지 않았다면 무시하세요.'});}
 catch{await sql(env.DB,'UPDATE email_challenges SET consumed_at=? WHERE id=?',now(),challengeId).run();fail('email_delivery_failed','이메일을 발송하지 못했습니다.',503);}
 return {challengeId,expiresIn:300};
}
// Verification reserves an attempt atomically. Caller must consume the challenge
// in the same transaction as the protected mutation, with an expiry and binding guard.
export async function verifyEmailChallenge(request,env,{challengeId,code,purpose,userId=null}){
 await rateLimit(request,env,'email-verify',20);
 if(!/^[0-9]{6}$/.test(String(code||'')))fail('invalid_code','인증번호를 확인해 주세요.',400);
 const row=await sql(env.DB,`UPDATE email_challenges SET attempts=attempts+1 WHERE id=? AND purpose=? AND user_id IS ? AND consumed_at IS NULL AND expires_at>? AND attempts<5 RETURNING *`,String(challengeId||''),purpose,userId,now()).first();
 if(!row||!equal(row.code_hash,codeDigest(env,row.id,String(code))))fail('invalid_code','인증번호를 확인해 주세요.',400);
 return row;
}

// Convert a successfully verified reset OTP into a short-lived, one-time grant.
export async function verifyResetOtp(request,env,{challengeId,code,userId}){
 if(!userId)fail('invalid_code','인증번호를 확인해 주세요.');
 const row=await verifyEmailChallenge(request,env,{challengeId,code,purpose:'reset',userId});
 const time=now(),grant=random();
 const updated=await sql(env.DB,`UPDATE email_challenges SET code_hash=? WHERE id=? AND user_id=? AND purpose='reset' AND code_hash=? AND consumed_at IS NULL AND expires_at>? AND EXISTS(SELECT 1 FROM credentials WHERE user_id=? AND recovery_hash=email_challenges.credential_snapshot) AND EXISTS(SELECT 1 FROM member_emails WHERE user_id=? AND email=email_challenges.email AND verified_at>0) AND EXISTS(SELECT 1 FROM users u WHERE u.id=email_challenges.user_id AND (u.kind='institution' OR EXISTS(SELECT 1 FROM administrators a WHERE a.user_id=u.id))) AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE user_id=?) RETURNING expires_at`,codeDigest(env,row.id,grant),row.id,userId,row.code_hash,time,userId,userId,userId).first();
 if(!updated)fail('invalid_code','인증번호를 다시 요청해 주세요.');
 return {verified:true,verificationToken:grant,expiresIn:updated.expires_at-time};
}
// Signup and email enrollment verify the OTP without creating or modifying an account.
export async function verifyAccountEmailOtp(request,env,{challengeId,code,purpose,userId=null,username,email,credentialSnapshot=null}){
 if(!['signup','enroll'].includes(purpose)||(purpose==='enroll'&&!userId))fail('invalid_code','인증번호를 확인해 주세요.');
 const row=await verifyEmailChallenge(request,env,{challengeId,code,purpose,userId});
 if(row.username!==username||row.email!==email||row.credential_snapshot!==credentialSnapshot)fail('invalid_code','인증번호를 확인해 주세요.');
 const time=now(),grant=random();
 const updated=await sql(env.DB,`UPDATE email_challenges SET code_hash=? WHERE id=? AND user_id IS ? AND purpose=? AND code_hash=? AND consumed_at IS NULL AND expires_at>? AND NOT EXISTS(SELECT 1 FROM member_emails WHERE lower(trim(email))=email_challenges.email AND user_id IS NOT email_challenges.user_id) AND (purpose='signup' OR (EXISTS(SELECT 1 FROM credentials WHERE user_id=email_challenges.user_id AND recovery_hash=email_challenges.credential_snapshot) AND EXISTS(SELECT 1 FROM users u WHERE u.id=email_challenges.user_id AND (u.kind='institution' OR EXISTS(SELECT 1 FROM administrators a WHERE a.user_id=u.id))) AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE user_id=email_challenges.user_id))) RETURNING expires_at`,codeDigest(env,row.id,grant),row.id,userId,purpose,row.code_hash,time).first();
 if(!updated)fail('invalid_code','인증번호를 다시 요청해 주세요.');
 return {verified:true,verificationToken:grant,expiresIn:updated.expires_at-time};
}
export async function readVerifiedEmailGrant(request,env,{challengeId,verificationToken,purpose,userId=null}){
 await rateLimit(request,env,'email-verify-grant',20);
 if(!['signup','enroll','reset'].includes(purpose)||(purpose!=='signup'&&!userId)||typeof verificationToken!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(verificationToken))fail('invalid_code','인증번호를 다시 확인해 주세요.');
 const row=await sql(env.DB,"SELECT * FROM email_challenges WHERE id=? AND user_id IS ? AND purpose=? AND consumed_at IS NULL AND expires_at>?",String(challengeId||''),userId,purpose,now()).first();
 if(!row||!equal(row.code_hash,codeDigest(env,row.id,verificationToken)))fail('invalid_code','인증번호를 다시 확인해 주세요.');
 return row;
}
export async function readResetGrant(request,env,fields){
 return readVerifiedEmailGrant(request,env,{...fields,purpose:'reset'});
}

// Only a previously verified account email can authorize a reset.
// The credential snapshot is the existing recovery hash, not a plaintext secret.
export async function resetVerifiedPassword(env,row,newPassword){
 if(env.EMAIL_ENABLED!=='true'||row.purpose!=='reset'||!row.user_id||!row.credential_snapshot)fail('invalid_code','인증번호를 확인해 주세요.');
 const passwordHash=await hashPassword(newPassword),recoveryCode=random(),recoveryHash=await sha(recoveryCode);
 const marker=await sha(random()),time=now(),uid=row.user_id;
 // D1 batch is transactional. The random marker ties every subsequent mutation
 // to this invocation's successful compare-and-swap, including concurrent requests.
 const results=await env.DB.batch([
  sql(env.DB,`UPDATE email_challenges SET consumed_at=?,code_hash=? WHERE id=? AND user_id=? AND purpose='reset' AND code_hash=? AND consumed_at IS NULL AND expires_at>? AND credential_snapshot=? AND EXISTS(SELECT 1 FROM credentials WHERE user_id=? AND recovery_hash=?) AND EXISTS(SELECT 1 FROM member_emails WHERE user_id=? AND email=? AND verified_at>0) AND EXISTS(SELECT 1 FROM users u WHERE u.id=email_challenges.user_id AND (u.kind='institution' OR EXISTS(SELECT 1 FROM administrators a WHERE a.user_id=u.id))) AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE user_id=?)`,time,marker,row.id,uid,row.code_hash,time,row.credential_snapshot,uid,row.credential_snapshot,uid,row.email,uid),
  sql(env.DB,`UPDATE credentials SET password_hash=?,recovery_hash=? WHERE user_id=? AND EXISTS(SELECT 1 FROM email_challenges WHERE id=? AND user_id=? AND code_hash=? AND consumed_at=?)`,passwordHash,recoveryHash,uid,row.id,uid,marker,time),
  sql(env.DB,`DELETE FROM sessions WHERE user_id=? AND EXISTS(SELECT 1 FROM email_challenges WHERE id=? AND user_id=? AND code_hash=? AND consumed_at=?)`,uid,row.id,uid,marker,time),
  sql(env.DB,`UPDATE email_challenges SET consumed_at=? WHERE user_id=? AND consumed_at IS NULL AND EXISTS(SELECT 1 FROM email_challenges WHERE id=? AND user_id=? AND code_hash=? AND consumed_at=?)`,time,uid,row.id,uid,marker,time)
 ]);
 if(Number(results[0]?.meta?.changes)!==1||Number(results[1]?.meta?.changes)!==1)fail('invalid_code','인증번호를 다시 요청해 주세요.',409);
 return {recoveryCode};
}
