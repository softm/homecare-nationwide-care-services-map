import {randomInt,createHmac} from 'node:crypto';
import {fail,now,id,sql,equal,sha,rateLimit} from './security.mjs';
import {sendEmail} from './email-service.mjs';

export function normalizeEmail(value){
 const email=String(value||'').trim().toLowerCase();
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
 const target=await sha(email),time=now(),challengeId=id(),code=String(randomInt(1000000)).padStart(6,'0');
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
