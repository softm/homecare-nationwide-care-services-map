import {randomBytes} from 'node:crypto';
import {existsSync,lstatSync,realpathSync} from 'node:fs';
import {basename,extname,resolve,sep} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createInterface} from 'node:readline/promises';
import {pathToFileURL} from 'node:url';
import {recoverAdministratorOffline} from '../src/admin-recovery.mjs';
import {fail} from '../src/security.mjs';

/** SOFTM-ADMIN-RECOVERY-TOOL START 날짜:20261216 : 복구 실행을 명시적인 오프라인 사본과 운영자 확인에만 한정 */
export function validateOfflineBackupPath(filePath){
 if(typeof filePath!=='string'||!filePath.trim())fail('offline_backup_required','오프라인 백업 파일 경로가 필요합니다.');
 const input=resolve(filePath);
 if(!existsSync(input)||lstatSync(input).isSymbolicLink())fail('offline_backup_required','기존 로컬 백업 파일만 사용할 수 있습니다.');
 const target=realpathSync(input);
 const segments=target.split(sep);
 if(segments.includes('.wrangler')||!lstatSync(target).isFile()||!['.db','.sqlite'].includes(extname(target).toLowerCase())||!/(offline|backup)/i.test(basename(target)))fail('offline_backup_required','offline 또는 backup 이름이 있는 로컬 SQLite 사본만 사용할 수 있습니다.');
 return target;
}

export class OfflineD1 {
 constructor(database){this.database=database;}
 prepare(query){
  const database=this.database;let args=[];
  const statement={
   bind(...values){args=values;return statement;},
   async first(){return database.prepare(query).get(...args)||null;},
   async all(){return {results:database.prepare(query).all(...args)};},
   async run(){const result=database.prepare(query).run(...args);return {meta:{changes:Number(result.changes)}};}
  };
  return statement;
 }
 async batch(statements){
  this.database.exec('BEGIN IMMEDIATE');
  try{
   const results=[];
   for(const statement of statements)results.push(await statement.run());
   this.database.exec('COMMIT');
   return results;
  }catch(error){
   this.database.exec('ROLLBACK');
   throw error;
  }
 }
}

export function openOfflineDatabase(filePath){
 const path=validateOfflineBackupPath(filePath),database=new DatabaseSync(path);
 database.exec('PRAGMA foreign_keys=ON');
 const tables=new Set(database.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row=>row.name));
 for(const table of ['users','credentials','administrators','email_challenges','deletion_jobs']){
  if(!tables.has(table)){database.close();fail('offline_schema_incomplete','회원 D1 스키마 백업이 아닙니다.');}
 }
 return {db:new OfflineD1(database),close:()=>database.close()};
}

export async function recoverOfflineAdministrator(db,{userId,newPassword}){
 const target=await db.prepare('SELECT u.id,u.username,u.kind FROM users u JOIN administrators a ON a.user_id=u.id WHERE u.id=?').bind(userId).first();
 if(!target)fail('invalid_target','확인된 관리자 UUID를 찾을 수 없습니다.');
 const credential=await db.prepare('SELECT recovery_hash FROM credentials WHERE user_id=?').bind(userId).first();
 if(!credential)fail('invalid_target','기존 관리자 자격증명을 찾을 수 없습니다.');
 return recoverAdministratorOffline(db,{userId,expectedRecoveryHash:credential.recovery_hash,newPassword});
}

async function main(){
 if(!process.stdin.isTTY||!process.stdout.isTTY)fail('interactive_terminal_required','비대화형 입력·출력에서는 복구를 실행하지 않습니다.');
 if(process.env.CLOUDFLARE_API_TOKEN||process.env.CLOUDFLARE_API_KEY)fail('cloud_credentials_present','Cloudflare 자격증명이 설정된 셸에서는 복구를 실행하지 않습니다.');
 const [option,filePath,...extra]=process.argv.slice(2);
 if(option!=='--offline-db'||!filePath||extra.length)fail('offline_backup_required','사용법: node scripts/recover-administrator-offline.mjs --offline-db <offline-backup.sqlite>');
 const opened=openOfflineDatabase(filePath),terminal=createInterface({input:process.stdin,output:process.stdout});
 try{
  const approval=String(await terminal.question('승인 티켓 번호: ')).trim();
  if(!approval||approval.length>100||/[\r\n]/.test(approval))fail('approval_required','승인 티켓 번호를 확인해 주세요.');
  const userId=String(await terminal.question('기존 관리자 UUID: ')).trim();
  if(!/^[a-f0-9-]{36}$/i.test(userId))fail('invalid_target','관리자 UUID를 확인해 주세요.');
  const target=await opened.db.prepare('SELECT u.username,u.kind FROM users u JOIN administrators a ON a.user_id=u.id WHERE u.id=?').bind(userId).first();
  if(!target)fail('invalid_target','확인된 관리자 UUID를 찾을 수 없습니다.');
  console.log(`대상 UUID: ${userId} · 계정 유형: ${target.kind} · 사용자명: ${target.username||'없음'}`);
  const confirmation=String(await terminal.question(`본인 확인과 승인을 마쳤다면 RECOVER ${userId} 입력: `)).trim();
  if(confirmation!==`RECOVER ${userId}`)fail('confirmation_required','대상 확인 문구가 일치하지 않습니다.');
  const temporaryPassword=randomBytes(24).toString('base64url');
  const result=await recoverOfflineAdministrator(opened.db,{userId,newPassword:temporaryPassword});
  console.log(`승인 티켓: ${approval}`);
  console.log(`임시 비밀번호: ${temporaryPassword}`);
  console.log(`새 복구 코드: ${result.recoveryCode}`);
  console.log('두 값을 검증된 관리자에게 별도 보안 채널로 전달하고, 이 터미널 기록은 보존하지 마세요.');
 }finally{
  terminal.close();
  opened.close();
 }
}
/** SOFTM-ADMIN-RECOVERY-TOOL END */

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 main().catch(error=>{
  console.error(error?.code||'offline_recovery_failed',error?.status?error.message:'오프라인 관리자 복구를 완료하지 못했습니다.');
  process.exitCode=1;
 });
}
