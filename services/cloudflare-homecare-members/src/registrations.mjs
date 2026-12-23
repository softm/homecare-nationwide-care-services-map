/** SOFTM-MEMBERS START 날짜:20261120 : 기관 가입·비공개 증빙·운영자 심사를 기존 기관 멤버십에 연결 */
import { fail, text, sql, now, id, boundedBody } from './security.mjs';
import {sendEmail} from './email-service.mjs';
import { TYPES } from './workspace.mjs';
import { fileStorage } from '../../homecare-storage/file-storage.mjs'; // SOFTM-SUPABASE-STORAGE 날짜:20261121 : 증빙 소유권 검사는 유지하고 파일 연결만 교체
export const MAX_DOCUMENT=10*1024*1024;
export function canonicalInstitution(source,raw,existingId) {
 if(source==='manual')return existingId?.startsWith('manual:')?existingId:`manual:${id()}`;
 if(source==='nhis'&&/^\d{11}$/.test(raw))return raw;
 if(source==='hira'&&typeof raw==='string'&&raw.length>5&&raw.length<=256)return `hira:${Buffer.from(raw).toString('base64url')}`;
 fail('invalid_institution','기관 목록에서 등록할 기관을 선택해 주세요.');
}
export function registrationFields(body,old) {
 const fields={institution_type:text(body.institutionType,30),source:text(body.source,10),institution_name:text(body.institutionName,120),address:text(body.address,200),business_number:String(body.businessNumber||'').replace(/\D/g,''),representative:text(body.representative,80),contact_name:text(body.contactName,80),contact_phone:text(body.contactPhone,30),contact_email:text(body.contactEmail,200)};
 if(!TYPES.includes(fields.institution_type)||!['nhis','hira','manual'].includes(fields.source)||!fields.institution_name||!fields.address||!/^\d{10}$/.test(fields.business_number)||!fields.representative||!fields.contact_name||!/^0[0-9 -]{8,14}$/.test(fields.contact_phone)||!/^\S+@\S+\.\S+$/.test(fields.contact_email))fail('registration_required','기관 유형·기관·주소·사업자등록번호·대표자·담당자 연락처를 모두 입력해 주세요.');
 fields.institution_id=canonicalInstitution(fields.source,body.institutionId,old?.institution_id);
 return fields;
}
const publicRegistration=row=>{const {document_key,...safe}=row;return {...safe,hasDocument:Boolean(document_key)};};
async function adminRegistrationRows(env,rows){
 const ids=[...new Set(rows.map(row=>row.user_id))],users=new Map();
 for(let i=0;i<ids.length;i+=50){
  const chunk=ids.slice(i,i+50);
  const result=await sql(env.DB,`SELECT id,username,name FROM users WHERE id IN (${chunk.map(()=>'?').join(',')})`,...chunk).all();
  for(const u of result.results)users.set(u.id,u);
 }
 return rows.map(row=>({...publicRegistration(row),username:users.get(row.user_id)?.username||'',memberName:users.get(row.user_id)?.name||''}));
}
export async function listRegistrations(env,user,admin=false,registrationId='') {
 const rows=await (admin?(registrationId?sql(env.INSTITUTIONS_DB,'SELECT * FROM member_registrations WHERE id=?',registrationId):sql(env.INSTITUTIONS_DB,'SELECT * FROM member_registrations ORDER BY updated_at DESC LIMIT 100')):sql(env.INSTITUTIONS_DB,'SELECT * FROM member_registrations WHERE user_id=? ORDER BY updated_at DESC,id DESC',user.id)).all();
 return admin?await adminRegistrationRows(env,rows.results):rows.results.map(publicRegistration);
}
export async function listAdminInstitutionRegistrations(env,url){
 const state=url.searchParams.get('status')||'all',q=String(url.searchParams.get('q')||'').trim().slice(0,100),offset=Number(url.searchParams.get('offset')||0);
 if(!['all','draft','pending','needs_info','approved','rejected'].includes(state)||!Number.isSafeInteger(offset)||offset<0||offset>100000)fail('invalid_filter','조회 조건을 확인해 주세요.');
 const query='%'+q+'%';
 const rows=(await sql(env.INSTITUTIONS_DB,"SELECT * FROM member_registrations WHERE (?='all' OR status=?) AND (?='' OR institution_name LIKE ? OR institution_id LIKE ? OR address LIKE ? OR contact_name LIKE ?) ORDER BY updated_at DESC,id DESC LIMIT 51 OFFSET ?",state,state,q,query,query,query,query,offset).all()).results;
 return {items:await adminRegistrationRows(env,rows.slice(0,50)),nextOffset:rows.length>50?offset+50:null};
}
export async function saveRegistration(env,user,body) {
 if(user.kind!=='institution')fail('institution_account_required','기관회원으로 로그인해 주세요.',403);
 const old=body.id?await sql(env.INSTITUTIONS_DB,'SELECT * FROM member_registrations WHERE id=? AND user_id=?',body.id,user.id).first():null;
 if(body.id&&!old)fail('not_found','신청을 찾지 못했습니다.',404);
 if(old&&['pending','approved'].includes(old.status))fail('review_in_progress','제출한 신청은 심사 결과를 확인한 후 수정할 수 있습니다.',409);
 if(old&&Number(body.revision)!==old.revision)fail('conflict','신청 내용이 변경되었습니다. 새로 불러와 주세요.',409);
 const fields=registrationFields(body,old),rid=old?.id||id(),time=now();
 // Keep the membership key unique per account even for two simultaneous submissions.
 const duplicate="EXISTS(SELECT 1 FROM member_registrations WHERE user_id=? AND id<>? AND (institution_id=? OR (source='manual' AND ?='manual' AND business_number=? AND institution_name=? AND address=?)))";
 const key=[user.id,rid,fields.institution_id,fields.source,fields.business_number,fields.institution_name,fields.address];
 const alreadyRegistered=()=>fail('duplicate_registration','이미 신청한 기관입니다. 기관별 심사 현황에서 확인해 주세요.',409);
 if(old) {
  const sameInstitution=fields.institution_id===old.institution_id;
  const result=await sql(env.INSTITUTIONS_DB,`UPDATE member_registrations SET ${Object.keys(fields).map(k=>`${k}=?`).join(',')},status='draft',revision=revision+1,updated_at=?,document_key=?,document_type=?,document_name=? WHERE id=? AND revision=? AND NOT ${duplicate} RETURNING id`,...Object.values(fields),time,sameInstitution?old.document_key:null,sameInstitution?old.document_type:null,sameInstitution?old.document_name:null,rid,old.revision,...key).first();
  if(!result&&(await sql(env.INSTITUTIONS_DB,`SELECT ${duplicate} AS found`,...key).first()).found)alreadyRegistered();
  if(!result)fail('conflict','다른 화면에서 신청이 변경되었습니다.',409);
  if(!sameInstitution&&old.document_key)await sql(env.INSTITUTIONS_DB,'INSERT OR IGNORE INTO member_document_deletions(r2_key,user_id) VALUES(?,?)',old.document_key,user.id).run();
 } else {
  const pending=await sql(env.INSTITUTIONS_DB,"SELECT COUNT(*) AS count FROM member_registrations WHERE user_id=? AND status<>'approved'",user.id).first();
  if(pending.count>=5)fail('registration_limit','진행 중인 신청을 먼저 완료해 주세요.',409);
  const inserted=await sql(env.INSTITUTIONS_DB,`INSERT INTO member_registrations(id,user_id,${Object.keys(fields).join(',')},created_at,updated_at) SELECT ${Array(Object.keys(fields).length+4).fill('?').join(',')} WHERE NOT ${duplicate} RETURNING id`,rid,user.id,...Object.values(fields),time,time,...key).first();
  if(!inserted)alreadyRegistered();
 }
 return publicRegistration(await sql(env.INSTITUTIONS_DB,'SELECT * FROM member_registrations WHERE id=?',rid).first());
}
export async function ownedRegistration(env,user,rid,admin=false) {
 const row=await sql(env.INSTITUTIONS_DB,'SELECT * FROM member_registrations WHERE id=?',rid).first();
 if(!row||(!admin&&row.user_id!==user.id))fail('not_found','신청을 찾지 못했습니다.',404);
 return row;
}
export function documentType(bytes) {
 if(bytes[0]===0x25&&bytes[1]===0x50&&bytes[2]===0x44&&bytes[3]===0x46&&bytes[4]===0x2d)return 'application/pdf';
 if(bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff)return 'image/jpeg';
 if([137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n))return 'image/png';
 fail('invalid_document','사업자등록증은 PDF·JPG·PNG 파일로 첨부해 주세요.',415);
}
export async function uploadDocument(request,env,user,rid) {
 const row=await ownedRegistration(env,user,rid);
 if(!['draft','needs_info','rejected'].includes(row.status))fail('locked','심사 중인 증빙은 변경할 수 없습니다.',409);
 if(Number(request.headers.get('Content-Length'))>MAX_DOCUMENT+16384)fail('too_large','증빙은 10MB 이하로 첨부해 주세요.',413);
 const bytesBody=await boundedBody(request,MAX_DOCUMENT+16384);
 let form;try{form=await new Response(bytesBody,{headers:{'Content-Type':request.headers.get('Content-Type')||''}}).formData();}catch{fail('invalid_document','첨부파일 형식을 확인해 주세요.');}
 const file=form.get('document');
 if(!file||typeof file.arrayBuffer!=='function'||!file.size||file.size>MAX_DOCUMENT)fail('invalid_document','10MB 이하의 사업자등록증을 첨부해 주세요.');
 const bytes=new Uint8Array(await file.arrayBuffer()),type=documentType(bytes),key=`registrations/${user.id}/${rid}/${id()}`;
 await fileStorage(env,'DOCUMENTS').put(key,bytes,{httpMetadata:{contentType:type}}); // SOFTM-SUPABASE-STORAGE 날짜:20261121 : 준비 완료 전 업로드 차단과 비공개 버킷 검사
 try {
  const result=await sql(env.INSTITUTIONS_DB,"UPDATE member_registrations SET document_key=?,document_type=?,document_name=?,revision=revision+1,updated_at=? WHERE id=? AND revision=? AND status IN('draft','needs_info','rejected') RETURNING id",key,type,text(file.name,120),now(),rid,row.revision).first();
  if(!result)fail('conflict','신청 내용이 변경되었습니다. 파일을 다시 첨부해 주세요.',409);
 }catch(error){await sql(env.INSTITUTIONS_DB,'INSERT OR IGNORE INTO member_document_deletions(r2_key,user_id) VALUES(?,?)',key,user.id).run();throw error;}
 if(row.document_key)await sql(env.INSTITUTIONS_DB,'INSERT OR IGNORE INTO member_document_deletions(r2_key,user_id) VALUES(?,?)',row.document_key,user.id).run();
 return publicRegistration(await ownedRegistration(env,user,rid));
}
export async function submitRegistration(env,user,rid,body) {
 const row=await ownedRegistration(env,user,rid);
 const province=text(body.province,30),city=text(body.city,40),town=text(body.town,80),hasRegion=user.onboarding!=='complete'&&Object.hasOwn(body,'province');
 if(hasRegion&&(Boolean(province)!==Boolean(city)||(town&&!city)))fail('region_incomplete','관심지역을 확인해 주세요.');
 if(user.kind!=='institution'||!row.document_key||body.consent!==true)fail('submission_required','사업자등록증 첨부와 정보 확인 동의가 필요합니다.');
 // 기관 DB 반영 후 회원 DB 연결이 끊겼다면 같은 신청의 재시도로 가입 완료를 복구합니다.
 if(['pending','approved'].includes(row.status)){
  await sql(env.DB,"UPDATE users SET onboarding='complete',name=CASE WHEN TRIM(COALESCE(name,''))='' THEN ? ELSE name END,province=CASE WHEN ? THEN ? ELSE province END,city=CASE WHEN ? THEN ? ELSE city END,town=CASE WHEN ? THEN ? ELSE town END,updated_at=? WHERE id=?",row.contact_name,Number(hasRegion),province,Number(hasRegion),city,Number(hasRegion),town,now(),user.id).run();
  return publicRegistration(row);
 }
 const result=await sql(env.INSTITUTIONS_DB,"UPDATE member_registrations SET status='pending',review_reason='',revision=revision+1,updated_at=? WHERE id=? AND revision=? AND status IN('draft','needs_info','rejected') RETURNING id",now(),rid,Number(body.revision)).first();
 if(!result)fail('conflict','신청 상태가 변경되었습니다. 다시 확인해 주세요.',409);
 await sql(env.DB,"UPDATE users SET onboarding='complete',name=CASE WHEN TRIM(COALESCE(name,''))='' THEN ? ELSE name END,province=CASE WHEN ? THEN ? ELSE province END,city=CASE WHEN ? THEN ? ELSE city END,town=CASE WHEN ? THEN ? ELSE town END,updated_at=? WHERE id=?",row.contact_name,Number(hasRegion),province,Number(hasRegion),city,Number(hasRegion),town,now(),user.id).run();
 const submitted=await ownedRegistration(env,user,rid);
 let approvalNotification='failed';
 try{
  await sendEmail(env,{to:'softm@nate.com',subject:'[돌봄한눈] 기관 가입 승인 요청',text:`기관 가입 심사가 필요합니다.\n기관명: ${submitted.institution_name}\n접수번호: ${rid}\n심사 화면: https://dolbomhannun.kr/institution-review.html`});
  approvalNotification='sent';
 }catch{/* Submission remains valid even if email delivery fails. */}
 return {...publicRegistration(submitted),approvalNotification};
}
export async function reviewRegistration(env,reviewer,rid,body) {
 if(!['approved','needs_info','rejected'].includes(body.status)||!text(body.reason,1000))fail('review_required','처리 결과와 사유를 입력해 주세요.');
 const result=await sql(env.INSTITUTIONS_DB,"UPDATE member_registrations SET status=?,review_reason=?,reviewed_by=?,revision=revision+1,updated_at=? WHERE id=? AND revision=? AND status='pending' RETURNING *",body.status,text(body.reason,1000),reviewer.id,now(),rid,Number(body.revision)).first();
 if(!result)fail('conflict','다른 담당자가 처리했거나 신청이 변경되었습니다.',409);
 return publicRegistration(result);
}
// 승인취소와 해당 회원의 기관 권한 회수를 같은 기관 DB 트랜잭션으로 처리합니다.
export async function cancelRegistrationApproval(env,reviewer,rid,body) {
 const row=await ownedRegistration(env,reviewer,rid,true),revision=Number(body.revision),reason=text(body.reason,1000);
 if(!reason)fail('review_required','승인취소 사유를 입력해 주세요.');
 if(row.status!=='approved'||row.revision!==revision)fail('conflict','신청 상태가 변경되었습니다. 다시 확인해 주세요.',409);
 const result=await env.INSTITUTIONS_DB.batch([
  sql(env.INSTITUTIONS_DB,"UPDATE institution_memberships SET status='revoked',updated_at=datetime('now') WHERE institution_id=? AND user_id=? AND status='approved' AND EXISTS(SELECT 1 FROM member_registrations WHERE id=? AND revision=? AND status='approved') AND NOT EXISTS(SELECT 1 FROM member_registrations WHERE id<>? AND institution_id=? AND user_id=? AND status='approved')",row.institution_id,row.user_id,rid,revision,rid,row.institution_id,row.user_id),
  sql(env.INSTITUTIONS_DB,"UPDATE member_registrations SET status='pending',review_reason=?,reviewed_by=?,revision=revision+1,updated_at=? WHERE id=? AND revision=? AND status='approved' RETURNING *",reason,reviewer.id,now(),rid,revision),
  sql(env.INSTITUTIONS_DB,"INSERT INTO registration_events(registration_id,actor_id,action,reason,created_at) SELECT id,?,'approval_cancelled',?,updated_at FROM member_registrations WHERE id=? AND revision=? AND status='pending' AND reviewed_by=? AND changes()=1",reviewer.id,reason,rid,revision+1,reviewer.id)
 ]);
 if(!result[1].results?.length)fail('conflict','신청 상태가 변경되었습니다. 다시 확인해 주세요.',409);
 return publicRegistration(result[1].results[0]);
}
export async function downloadDocument(env,user,rid,admin=false) {
 const row=await ownedRegistration(env,user,rid,admin);
 const object=row.document_key?await fileStorage(env,'DOCUMENTS').get(row.document_key):null; // SOFTM-SUPABASE-STORAGE 날짜:20261121 : 권한 확인 후 서버 경유로만 증빙 조회
 if(!object)fail('document_not_found','첨부한 증빙을 찾지 못했습니다.',404);
 return new Response(object.body,{headers:{'Content-Type':row.document_type,'Content-Disposition':`attachment; filename="business-document.${row.document_type==='application/pdf'?'pdf':row.document_type==='image/png'?'png':'jpg'}"`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
/** SOFTM-MEMBERS END */
