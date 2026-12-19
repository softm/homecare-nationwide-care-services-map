import {guestOwner} from './share-activity.mjs';
import {cleanRecord,preserveConsultationFields} from './workspace.mjs';
import {sql,now,fail,rateLimit} from './security.mjs';
export async function guestRecords(request,env,body){
 const owner=await guestOwner(request);await rateLimit(request,env,'guest-records',240);
 if(request.method==='GET'){const row=await sql(env.DB,'SELECT * FROM guest_records WHERE owner_hash=? AND expires_at>?',owner,now()).first();return {records:row?JSON.parse(row.payload):[],revision:row?.revision||0};}
 if(!Array.isArray(body.records)||body.records.length>200)fail('invalid_records','상담 기록은 최대 200건 저장할 수 있습니다.');
 let rows=body.records.map(cleanRecord);if(new Set(rows.map(r=>r.key)).size!==rows.length)fail('invalid_records','중복 상담 기록입니다.');
 const revision=Number(request.headers.get('If-Match'));if(!request.headers.has('If-Match')||!Number.isSafeInteger(revision)||revision<0)fail('revision_required','저장 버전을 확인해 주세요.',409);
 const time=now();
 if(revision>0){
  const previous=await sql(env.DB,'SELECT payload FROM guest_records WHERE owner_hash=? AND revision=? AND expires_at>?',owner,revision,time).first();
  if(previous)rows=preserveConsultationFields(JSON.parse(previous.payload).map(cleanRecord),rows);
 }
 const payload=JSON.stringify(rows);
 if(new TextEncoder().encode(payload).length>500000)fail('workspace_too_large','저장 용량을 초과했습니다.',413);
 await sql(env.DB,'DELETE FROM guest_records WHERE owner_hash=? AND expires_at<=?',owner,time).run();
 const row=revision===0?await sql(env.DB,'INSERT INTO guest_records(owner_hash,payload,revision,updated_at,expires_at) VALUES(?,?,1,?,?) ON CONFLICT(owner_hash) DO NOTHING RETURNING revision',owner,payload,time,time+90*86400).first():await sql(env.DB,'UPDATE guest_records SET payload=?,revision=revision+1,updated_at=?,expires_at=? WHERE owner_hash=? AND revision=? RETURNING revision',payload,time,time+90*86400,owner,revision).first();
 if(!row)fail('revision_conflict','다른 화면에서 기록이 변경되었습니다. 다시 불러온 뒤 저장해 주세요.',409);
 return {revision:row.revision};
}
