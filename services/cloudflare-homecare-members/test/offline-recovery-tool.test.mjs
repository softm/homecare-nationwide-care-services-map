import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {id,now,random,sha,hashPassword,verifyPassword} from '../src/security.mjs';
import {openOfflineDatabase,recoverOfflineAdministrator,validateOfflineBackupPath} from '../scripts/recover-administrator-offline.mjs';

/** SOFTM-ADMIN-RECOVERY-TOOL-TEST START 날짜:20261216 : 복구 도구가 검증한 로컬 SQLite 사본에서만 동작하는지 확인 */
test('오프라인 백업 도구는 임시 SQLite 사본에서 관리자 자격증명만 복구한다',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'homecare-offline-recovery-'));
 try{
  const file=join(directory,'members-offline-backup.sqlite');
  const fixture=new DatabaseSync(file);
  for(const name of ['0001_members.sql','0002_care_recipient.sql','0003_common_account.sql','0004_consultation_requests.sql','0005_consultation_inbox.sql','0006_share_activity.sql','0007_share_management.sql','0090_email_auth.sql']){
   fixture.exec(readFileSync(new URL(`../migrations/${name}`,import.meta.url),'utf8'));
  }
  const userId=id(),time=now(),oldPasswordHash=await hashPassword('old-admin-password');
  fixture.prepare("INSERT INTO users(id,username,kind,onboarding,created_at,updated_at) VALUES(?,'offline-admin','personal','complete',?,?)").run(userId,time,time);
  fixture.prepare('INSERT INTO administrators(user_id,created_at) VALUES(?,?)').run(userId,time);
  fixture.prepare('INSERT INTO credentials(user_id,password_hash,recovery_hash) VALUES(?,?,?)').run(userId,oldPasswordHash,await sha(random()));
  fixture.prepare('INSERT INTO sessions(token_hash,user_id,csrf,expires_at,authenticated_at) VALUES(?,?,?,?,?)').run(await sha(random()),userId,random(),time+3600,time);
  fixture.prepare("INSERT INTO email_challenges(id,user_id,username,email,purpose,code_hash,created_at,expires_at) VALUES(?,?,'offline-admin','admin@example.test','reset','opaque',?,?)").run(random(),userId,time,time+300);
  fixture.close();

  assert.equal(validateOfflineBackupPath(file),realpathSync(file));
  const offline=openOfflineDatabase(file);
  try{
   const recovered=await recoverOfflineAdministrator(offline.db,{userId,newPassword:'temporary-admin-password'});
   const credential=await offline.db.prepare('SELECT password_hash,recovery_hash FROM credentials WHERE user_id=?').bind(userId).first();
   assert.equal(await verifyPassword('temporary-admin-password',credential.password_hash),true);
   assert.equal(credential.recovery_hash,await sha(recovered.recoveryCode));
   assert.equal((await offline.db.prepare('SELECT count(*) n FROM sessions WHERE user_id=?').bind(userId).first()).n,0);
   assert.ok((await offline.db.prepare('SELECT consumed_at FROM email_challenges WHERE user_id=?').bind(userId).first()).consumed_at);
   assert.equal((await offline.db.prepare('SELECT count(*) n FROM administrators WHERE user_id=?').bind(userId).first()).n,1);
  }finally{offline.close();}
 }finally{rmSync(directory,{recursive:true,force:true});}
});

test('복구 도구는 일반 DB 파일명과 Wrangler 로컬 상태 경로를 거부한다',()=>{
 const directory=mkdtempSync(join(tmpdir(),'homecare-offline-path-'));
 try{
  const ordinary=join(directory,'members.sqlite'),wranglerDirectory=join(directory,'.wrangler');
  mkdirSync(wranglerDirectory);
  const wrangler=join(wranglerDirectory,'members-offline-backup.sqlite');
  const ordinaryDb=new DatabaseSync(ordinary);ordinaryDb.close();
  const wranglerDb=new DatabaseSync(wrangler);wranglerDb.close();
  assert.throws(()=>validateOfflineBackupPath(ordinary),{code:'offline_backup_required'});
  assert.throws(()=>validateOfflineBackupPath(wrangler),{code:'offline_backup_required'});
 }finally{rmSync(directory,{recursive:true,force:true});}
});
/** SOFTM-ADMIN-RECOVERY-TOOL-TEST END */
