// Offline maintenance utility only. Never import into the public Worker router.
import {sql,now,sha,random,hashPassword,fail} from './security.mjs';
export async function recoverAdministratorOffline(db,{userId,expectedRecoveryHash,newPassword}){
 if(!userId||!expectedRecoveryHash)fail('invalid_target','Explicit administrator UUID and credential snapshot required');
 const passwordHash=await hashPassword(newPassword),recoveryCode=random(),next=await sha(recoveryCode),time=now();
 const results=await db.batch([
 sql(db,`UPDATE credentials SET password_hash=?,recovery_hash=? WHERE user_id=? AND recovery_hash=? AND EXISTS(SELECT 1 FROM administrators WHERE user_id=?) AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE user_id=?)`,passwordHash,next,userId,expectedRecoveryHash,userId,userId),
 sql(db,`DELETE FROM sessions WHERE user_id=? AND EXISTS(SELECT 1 FROM credentials WHERE user_id=? AND recovery_hash=?)`,userId,userId,next),
 sql(db,`UPDATE email_challenges SET consumed_at=? WHERE user_id=? AND consumed_at IS NULL AND EXISTS(SELECT 1 FROM credentials WHERE user_id=? AND recovery_hash=?)`,time,userId,userId,next)
 ]);
 if(Number(results[0]?.meta?.changes)!==1)fail('recovery_conflict','Administrator or credential snapshot did not match',409);
 return {userId,recoveryCode};
}
