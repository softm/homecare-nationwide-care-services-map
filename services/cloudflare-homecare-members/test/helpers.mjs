import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../src/index.mjs';
import {now,random,TERMS} from '../src/security.mjs';
export class D1 {
 constructor(){this.db=new DatabaseSync(':memory:');this.db.exec('PRAGMA foreign_keys=ON');}
 prepare(query){const db=this.db;let args=[];const statement={query,get args(){return args;},bind(...values){args=values;return statement;},async first(){return db.prepare(query).get(...args)||null;},async all(){return {results:db.prepare(query).all(...args)};},async run(){
 if(/\bRETURNING\b/i.test(query)){
  const results=db.prepare(query).all(...args);
  return {results,meta:{changes:results.length}};
 }
 const result=db.prepare(query).run(...args);return {meta:{changes:Number(result.changes)}};}};return statement;}
 async batch(statements){this.db.exec('BEGIN');try{const results=[];for(const statement of statements)results.push(await statement.run());this.db.exec('COMMIT');return results;}catch(e){this.db.exec('ROLLBACK');throw e;}}
}
// SOFTM-GUARDIAN 날짜:20261120 : 운영과 같은 대상자 스키마·연락처 제약을 시험 DB에도 적용
export function environment(){
 const DB=new D1(),INSTITUTIONS_DB=new D1(),objects=new Map(),commonSessions=new Map();
 for(const migration of ['0001_members.sql','0002_care_recipient.sql','0003_common_account.sql','0004_consultation_requests.sql','0005_consultation_inbox.sql','0006_share_activity.sql','0007_share_management.sql']){
  DB.db.exec(readFileSync(new URL(`../migrations/${migration}`,import.meta.url),'utf8'));
 }
 /** SOFTM-EMAIL-FIXTURE START 날짜:20261216 : 메일 인증 API를 실제 SQLite 마이그레이션 제약으로 검증 */
 DB.db.exec(readFileSync(new URL('../migrations/0090_email_auth.sql',import.meta.url),'utf8'));
 DB.db.exec(readFileSync(new URL('../migrations/0091_member_town.sql',import.meta.url),'utf8'));
 DB.db.exec(readFileSync(new URL('../migrations/0092_consultation_funnel.sql',import.meta.url),'utf8'));
 DB.db.exec(readFileSync(new URL('../migrations/0093_social_visits.sql',import.meta.url),'utf8'));
 /** SOFTM-EMAIL-FIXTURE END */
 INSTITUTIONS_DB.db.exec(readFileSync(new URL('../../cloudflare-homecare/migrations/0001_initial.sql',import.meta.url),'utf8'));
 INSTITUTIONS_DB.db.exec(readFileSync(new URL('../../cloudflare-homecare/migrations/0006_member_registration.sql',import.meta.url),'utf8'));
 INSTITUTIONS_DB.db.exec(readFileSync(new URL('../../cloudflare-homecare/migrations/0007_service_facts.sql',import.meta.url),'utf8'));/* SOFTM-KEY 날짜:20261121 : 항목별 운영정보 마이그레이션까지 실제 SQLite 적용 */
 INSTITUTIONS_DB.db.exec(readFileSync(new URL('../../cloudflare-homecare/migrations/0008_available_slots_gender.sql',import.meta.url),'utf8'));
 INSTITUTIONS_DB.db.exec(readFileSync(new URL('../../cloudflare-homecare/migrations/0009_operator_publication.sql',import.meta.url),'utf8'));
 return {DB,INSTITUTIONS_DB,WEB_ORIGIN:'https://homecare.test',API_ORIGIN:'https://api.homecare.test',ENVIRONMENT:'test',SHARE_URL_SECRET:random(),objects,commonSessions,COMMON_ACCOUNT:{async fetch(request){const url=new URL(request.url);if(url.pathname==='/health')return Response.json({providers:{google:true,kakao:false,naver:false},naverPublic:false});if(url.pathname==='/api/apps/homecare/session'){const token=request.headers.get('Authorization')?.replace(/^Bearer /,'')||'',uid=commonSessions.get(token);return uid?Response.json({uid,site:'homecare'}):Response.json({error:'authentication-required'},{status:401});}return Response.json({error:'not-found'},{status:404});}},DOCUMENTS:{async put(key,bytes,options){objects.set(key,{bytes,options});},async get(key){const o=objects.get(key);return o?{body:o.bytes}:null;},async delete(key){objects.delete(key);}}}; // SOFTM-SHARE-LINK-REUSE 날짜:20261216 : 테스트마다 독립된 256비트 링크 HMAC 키 사용
}
export function client(env){let cookie='',csrf='';return {get cookie(){return cookie;},get csrf(){return csrf;},async call(path,{method='GET',body,headers={}}={}){const h=new Headers({Origin:env.WEB_ORIGIN,...headers});if(cookie)h.set('Cookie',cookie);if(csrf)h.set('X-CSRF-Token',csrf);if(body&&!(body instanceof FormData)){h.set('Content-Type','application/json');body=JSON.stringify(body);}const response=await worker.fetch(new Request(env.API_ORIGIN+path,{method,headers:h,body}),env);const set=response.headers.get('Set-Cookie');if(set)cookie=set.split(';')[0];const value=await response.json().catch(()=>null);if(value?.data?.csrf)csrf=value.data.csrf;return {status:response.status,body:value,headers:response.headers};},async signup(kind='institution',username='tester'){return this.call('/api/auth/signup',{method:'POST',body:{kind,username,password:'long-password-for-test',terms:true}});},async social(username='social-user',{onboarding='complete',profile=true}={}){const accessToken=random(),commonUid=`common-${username}`;env.commonSessions.set(accessToken,commonUid);let result=await this.call('/api/auth/common',{method:'POST',body:{accessToken}});if(result.status===200&&onboarding==='complete'){const time=now();env.DB.db.prepare("UPDATE users SET onboarding='complete',name=?,phone=?,province=?,city=?,terms_version=?,updated_at=? WHERE id=?").run(profile?username:'',profile?'010-1234-5678':'',profile?'경기도':'',profile?'부천시':'',TERMS,time,result.body.data.user.id);result=await this.call('/api/auth/session');}return result;}};}
export const institutionBody={institutionType:'daycare',source:'nhis',institutionId:'24215000294',institutionName:'테스트 기관',address:'경기도 부천시 테스트로 1',businessNumber:'1234567890',representative:'대표자',contactName:'담당자',contactPhone:'010-1234-5678',contactEmail:'test@example.com'};
export async function pendingRegistration(c,draft){const result=draft??await c.call('/api/registrations',{method:'POST',body:institutionBody});const form=new FormData();form.append('document',new File(['%PDF-1.4 test'], '사업자등록증.pdf',{type:'application/pdf'}));const upload=await c.call(`/api/registrations/${result.body.data.id}/document`,{method:'POST',body:form});return c.call(`/api/registrations/${result.body.data.id}/submit`,{method:'POST',body:{revision:upload.body.data.revision,consent:true}});}
