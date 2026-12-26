import {fail,now,sql,rateLimit} from './security.mjs';

const placements=['popup-card','popup-dock','full-card','full-dock'];
const provinces='서울 부산 대구 인천 광주 대전 울산 세종 경기 강원 충북 충남 전북 전남 경북 경남 제주 기타'.split(' ');
function valid(event,types){
 return typeof event?.id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(event.id)
  &&placements.includes(event.placement)&&types.includes(event.type)&&provinces.includes(event.province);
}
export async function opened(request,env,event,types){
 if(!valid(event,types))fail('invalid_attempt','상담 통계 항목을 확인해 주세요.');
 await rateLimit(request,env,'consultation-open',100);
 await sql(env.DB,`INSERT INTO consultation_attempts(attempt_id,placement,institution_type,province,opened_at)
 VALUES(?,?,?,?,?) ON CONFLICT(attempt_id) DO NOTHING`,event.id,event.placement,event.type,event.province,now()).run();
 await attribute(env,event);
 return {ok:true};
}
// A delayed or blocked open event must not lose an accepted submission.
// Only attach after the receipt and its owner have been validated.
export async function submitted(env,event,row,type,types){
 if(!valid(event,types)||event.type!==type)return;
 await sql(env.DB,`INSERT INTO consultation_attempts(attempt_id,placement,institution_type,province,opened_at,request_id,submitted_at)
 VALUES(?,?,?,?,?,?,?) ON CONFLICT(attempt_id) DO UPDATE SET request_id=excluded.request_id,submitted_at=excluded.submitted_at,
 opened_at=min(opened_at,excluded.opened_at)
 WHERE request_id IS NULL AND institution_type=excluded.institution_type AND placement=excluded.placement AND province=excluded.province
 ON CONFLICT(request_id) DO NOTHING`,event.id,event.placement,event.type,event.province,row.created_at,row.id,row.created_at).run();
 await attribute(env,event,row.id);
}
export async function funnel(env,params,types){
 const days=Number(params.get('days')??30),province=params.get('province')||'',type=params.get('type')||'';
 if(![7,30,90].includes(days)||(province&&!provinces.includes(province))||(type&&!types.includes(type)))fail('invalid_filter','조회 조건을 확인해 주세요.');
 const end=now(),start=Math.floor((end+32400)/86400)*86400-32400-(days-1)*86400;
 const {results}=await sql(env.DB,`SELECT placement,count(*) AS opened,count(submitted_at) AS submitted,count(completed_at) AS completed
 FROM consultation_attempts WHERE opened_at BETWEEN ? AND ? AND (?='' OR province=?) AND (?='' OR institution_type=?)
 GROUP BY placement`,start,end,province,province,type,type).all();
 return {start,end,provinces,types,rows:placements.map(placement=>results.find(r=>r.placement===placement)??{placement,opened:0,submitted:0,completed:0})};
}

const visitId=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
export async function socialVisit(request,env,body){
 if(!visitId(body?.id)||typeof body.code!=='string'||!/^(fb|th|bs|ig|yt|tt|pi)(0[1-9]|1[0-4])$/.test(body.code))
  fail('invalid_visit','유입 코드를 확인해 주세요.');
 await rateLimit(request,env,'social-visit',150);
 await sql(env.DB,'INSERT OR IGNORE INTO social_visits(visit_id,code,started) VALUES(?,?,?)',body.id,body.code,now()).run();
 return {ok:true};
}

async function attribute(env,event,receipt=null){
 if(!visitId(event.visitId))return;
 // Only the original attempt can be attributed. A retried receipt must match.
 await sql(env.DB,`INSERT OR IGNORE INTO social_attempts(attempt_id,visit_id)
 SELECT a.attempt_id,v.visit_id FROM consultation_attempts a JOIN social_visits v
 ON a.opened_at BETWEEN v.started-5 AND v.started+1800
 WHERE a.attempt_id=? AND v.visit_id=? AND a.placement=? AND a.province=? AND a.institution_type=?
 AND (a.request_id IS NULL OR a.request_id=?)`,event.id,event.visitId,event.placement,event.province,event.type,receipt).run();
}

export async function socialReport(env,params){
 const days=Number(params.get('days')??30);
 if(![1,7,30,90].includes(days))fail('invalid_filter','기간을 확인해 주세요.');
 const end=now(),start=Math.floor((end+32400)/86400)*86400-32400-(days-1)*86400;
 const {results}=await sql(env.DB,`SELECT code,count(DISTINCT v.visit_id) visits,
 count(DISTINCT s.visit_id) opened,
 count(DISTINCT CASE WHEN a.submitted_at IS NOT NULL THEN v.visit_id END) submitted,
 count(DISTINCT CASE WHEN a.completed_at IS NOT NULL THEN v.visit_id END) completed
 FROM social_visits v LEFT JOIN social_attempts s ON v.visit_id=s.visit_id
 LEFT JOIN consultation_attempts a ON a.attempt_id=s.attempt_id
 WHERE started BETWEEN ? AND ? GROUP BY code ORDER BY code`,start,end).all();
 return {start,end,rows:results};
}
