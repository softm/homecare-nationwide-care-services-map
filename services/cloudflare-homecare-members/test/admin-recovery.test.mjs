import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {environment,client} from './helpers.mjs';
import {hashPassword,now,random,sha,verifyPassword} from '../src/security.mjs';
import {recoverAdministratorOffline} from '../src/admin-recovery.mjs';

/** SOFTM-ADMIN-RECOVERY START 날짜:20261216 : 운영자 복구의 멤버십·CAS·세션·챌린지 무효화와 공개 경로 권한 회수를 검증 */
test('offline administrator recovery requires membership and an exact credential snapshot',async()=>{
 const env=environment();
 env.DB.db.exec(readFileSync(new URL('../migrations/0090_email_auth.sql',import.meta.url),'utf8'));
 const userId='offline-admin',time=now(),oldRecoveryHash=await sha(random());
 env.DB.db.prepare("INSERT INTO users(id,username,kind,onboarding,created_at,updated_at) VALUES(?,'offline-admin','personal','complete',?,?)").run(userId,time,time);
 env.DB.db.prepare('INSERT INTO credentials(user_id,password_hash,recovery_hash) VALUES(?,?,?)').run(userId,'existing-password-hash',oldRecoveryHash);
 env.DB.db.prepare('INSERT INTO sessions(token_hash,user_id,csrf,expires_at,authenticated_at) VALUES(?,?,?,?,?)').run('session-hash',userId,'csrf',time+3600,time);
 env.DB.db.prepare("INSERT INTO email_challenges(id,user_id,email,purpose,code_hash,created_at,expires_at,credential_snapshot) VALUES('pending',?,'admin@example.test','reset','otp-hash',?,?,?)").run(userId,time,time+300,oldRecoveryHash);

 await assert.rejects(recoverAdministratorOffline(env.DB,{userId,expectedRecoveryHash:oldRecoveryHash,newPassword:'fresh-admin-password'}),{code:'recovery_conflict'});
 env.DB.db.prepare('INSERT INTO administrators(user_id,created_at) VALUES(?,?)').run(userId,time);
 const recovered=await recoverAdministratorOffline(env.DB,{userId,expectedRecoveryHash:oldRecoveryHash,newPassword:'fresh-admin-password'});
 assert.equal(recovered.userId,userId);
 const credentials=env.DB.db.prepare('SELECT * FROM credentials WHERE user_id=?').get(userId);
 assert.notEqual(credentials.recovery_hash,oldRecoveryHash);
 assert.equal(await verifyPassword('fresh-admin-password',credentials.password_hash),true);
 assert.equal(credentials.recovery_hash,await sha(recovered.recoveryCode));
 assert.equal(env.DB.db.prepare('SELECT count(*) n FROM sessions WHERE user_id=?').get(userId).n,0);
 assert.ok(env.DB.db.prepare("SELECT consumed_at FROM email_challenges WHERE id='pending'").get().consumed_at>0);
 await assert.rejects(recoverAdministratorOffline(env.DB,{userId,expectedRecoveryHash:oldRecoveryHash,newPassword:'another-admin-password'}),{code:'recovery_conflict'});
});

test('revoked personal administrator cannot use legacy recovery or change-password writes',async()=>{
 const env=environment(),c=client(env);
 const signup=await c.signup('institution','personal-admin');
 const userId=signup.body.data.user.id,originalPasswordHash=env.DB.db.prepare('SELECT password_hash FROM credentials WHERE user_id=?').get(userId).password_hash;
 env.DB.db.prepare("UPDATE users SET kind='personal' WHERE id=?").run(userId);
 env.DB.db.prepare('INSERT INTO administrators(user_id,created_at) VALUES(?,?)').run(userId,now());

 const batch=env.DB.batch.bind(env.DB);
 env.DB.batch=async statements=>{env.DB.db.prepare('DELETE FROM administrators WHERE user_id=?').run(userId);return batch(statements);};
 const passwordChange=await c.call('/api/auth/password',{method:'POST',body:{currentPassword:'long-password-for-test',password:'new-admin-password-123'}});
 assert.equal(passwordChange.status,403);
 assert.equal(env.DB.db.prepare('SELECT password_hash FROM credentials WHERE user_id=?').get(userId).password_hash,originalPasswordHash);
 env.DB.db.prepare('INSERT INTO administrators(user_id,created_at) VALUES(?,?)').run(userId,now());
 env.DB.batch=async statements=>{env.DB.db.prepare('DELETE FROM administrators WHERE user_id=?').run(userId);return batch(statements);};
 const recovery=await c.call('/api/auth/recover',{method:'POST',body:{username:'personal-admin',recoveryCode:signup.body.data.recoveryCode,password:'new-admin-password-123'}});
 assert.equal(recovery.status,409);
 assert.equal(env.DB.db.prepare('SELECT password_hash FROM credentials WHERE user_id=?').get(userId).password_hash,originalPasswordHash);
 env.DB.batch=batch;
});
/** SOFTM-ADMIN-RECOVERY END */
