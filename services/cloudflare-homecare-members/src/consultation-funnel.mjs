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
