import test from 'node:test';
import assert from 'node:assert/strict';
import {environment,client} from './helpers.mjs';
import {recoverAdministratorOffline} from '../src/admin-recovery.mjs';
import {hashPassword,now,random,sha,verifyPassword} from '../src/security.mjs';

/** SOFTM-ADMIN-RECOVERY-TEST START 날짜:20261216 : 오프라인 복구의 운영자 범위·동시성·계정 보존을 검증 */
test('오프라인 복구는 기존 관리자 자격증명만 교체하고 세션·미사용 OTP를 폐기한다',async()=>{
 const env=environment(),c=client(env),account=await c.social('offline-admin'),userId=account.body.data.user.id;
 env.DB.db.prepare('INSERT INTO administrators VALUES(?,?)').run(userId,now());
 env.DB.db.prepare('INSERT INTO credentials(user_id,password_hash,recovery_hash) VALUES(?,?,?)').run(userId,await hashPassword('old-admin-password'),await sha(random()));
 const before=env.DB.db.prepare('SELECT id,kind,name,phone FROM users WHERE id=?').get(userId);
 const recoveryHash=env.DB.db.prepare('SELECT recovery_hash FROM credentials WHERE user_id=?').get(userId).recovery_hash;
 env.DB.db.prepare("INSERT INTO email_challenges(id,user_id,username,email,purpose,code_hash,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?)").run(random(),userId,'offline-admin','admin@example.test','reset','opaque-hash',now(),now()+300);
 const result=await recoverAdministratorOffline(env.DB,{userId,expectedRecoveryHash:recoveryHash,newPassword:'temporary-admin-password'});
 assert.equal(result.userId,userId);
 assert.equal(await verifyPassword('temporary-admin-password',env.DB.db.prepare('SELECT password_hash FROM credentials WHERE user_id=?').get(userId).password_hash),true);
 assert.equal(env.DB.db.prepare('SELECT recovery_hash FROM credentials WHERE user_id=?').get(userId).recovery_hash,await sha(result.recoveryCode));
 assert.equal(env.DB.db.prepare('SELECT count(*) n FROM sessions WHERE user_id=?').get(userId).n,0);
 assert.equal(env.DB.db.prepare('SELECT count(*) n FROM email_challenges WHERE user_id=? AND consumed_at IS NULL').get(userId).n,0);
 assert.deepEqual(env.DB.db.prepare('SELECT id,kind,name,phone FROM users WHERE id=?').get(userId),before);
 assert.equal(env.DB.db.prepare('SELECT count(*) n FROM administrators WHERE user_id=?').get(userId).n,1);
});

test('관리자 UUID·현재 credential snapshot·삭제 상태가 바뀌면 오프라인 복구를 거부한다',async()=>{
 const env=environment(),c=client(env),account=await c.social('offline-guard'),userId=account.body.data.user.id;
 env.DB.db.prepare('INSERT INTO administrators VALUES(?,?)').run(userId,now());
 const recoveryHash=await sha(random());
 env.DB.db.prepare('INSERT INTO credentials(user_id,password_hash,recovery_hash) VALUES(?,?,?)').run(userId,await hashPassword('old-admin-password'),recoveryHash);
 const member=await c.social('not-admin');
 const unchanged=env.DB.db.prepare('SELECT password_hash,recovery_hash FROM credentials WHERE user_id=?').get(userId);
 await assert.rejects(recoverAdministratorOffline(env.DB,{userId:member.body.data.user.id,expectedRecoveryHash:recoveryHash,newPassword:'temporary-admin-password'}),{code:'recovery_conflict'});
 await assert.rejects(recoverAdministratorOffline(env.DB,{userId,expectedRecoveryHash:await sha(random()),newPassword:'temporary-admin-password'}),{code:'recovery_conflict'});
 env.DB.db.prepare('INSERT INTO deletion_jobs(user_id,account_delete,created_at) VALUES(?,0,?)').run(userId,now());
 await assert.rejects(recoverAdministratorOffline(env.DB,{userId,expectedRecoveryHash:recoveryHash,newPassword:'temporary-admin-password'}),{code:'recovery_conflict'});
 assert.deepEqual(env.DB.db.prepare('SELECT password_hash,recovery_hash FROM credentials WHERE user_id=?').get(userId),unchanged);
 assert.equal(env.DB.db.prepare('SELECT count(*) n FROM administrators WHERE user_id=?').get(userId).n,1);
});
test('권한 회수와 동시에 시작한 비밀번호 변경·복구는 개인 관리자 자격증명을 바꾸지 않는다',async()=>{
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
/** SOFTM-ADMIN-RECOVERY-TEST END */
