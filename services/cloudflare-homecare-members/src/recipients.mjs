/** SOFTM-GUARDIAN START 날짜:20261120 : 대상자 정보 소유권·별도 동의를 검증하고 연락 대상을 가입한 보호자로 고정 */
import {EXT_CONSENT,MATCH_CONSENT,MATCH_FIELDS,matchingFields,validateRecipient,CARE_CONSENT_VERSION} from '../../../care-recipient-model.mjs';
import {sql,fail,now,text,jsonBody} from './security.mjs';
export function validateGuardian(name,phone) {
    const guardian={name:text(name,80),phone:text(phone,30)};
    if(!guardian.name || !/^01[016789]-?\d{3,4}-?\d{4}$/.test(guardian.phone))fail('guardian_required','연락받을 보호자의 이름과 휴대폰 번호를 입력해 주세요.');
    return guardian;
}
// SOFTM-GUARDIAN6 START 날짜:20261224 : 구버전에서 표현할 수 없는 필드 보존
function protectedKeys(profile){
    const extra={mobilitySupport:['dressing'],behaviorNeeds:['visitBath','specialist'],careTimeSlots:['day','sunday','temporaryDay','temporaryUnknown']};
    const keys=['longTermGap','nightPlan','servicePreferences'];
    for(const [k,values] of Object.entries(extra))if(profile?.[k]?.some(v=>values.includes(v)))keys.push(k);
    if(profile?.transportNeeds?.includes('boarding')&&profile.transportNeeds.some(v=>['own','unknown'].includes(v)))keys.push('transportNeeds');
    return keys;
}
async function readRecipient(env,user,modern=true) {
    const row=await sql(env.DB,'SELECT * FROM care_recipients WHERE user_id=?',user.id).first();
    const owner=await sql(env.DB,'SELECT name,phone FROM users WHERE id=?',user.id).first();
    const profile=row?JSON.parse(row.payload):null;
    if(profile&&!modern)for(const key of protectedKeys(profile))delete profile[key];
    return {matchingVersion:MATCH_CONSENT,capabilities:[EXT_CONSENT],profile,revision:row?.revision||0,consentVersion:row?.consent_version||'',consentAt:row?.consent_at||null,guardian:{userId:user.id,name:owner.name,phone:owner.phone},contactRecipient:'account-holder'};
}
// Only the server builds this archive from previously validated selections.
function mergePreferences(body,previous){
    const old=previous?.preferredServiceType;
    const prior={...previous};
    const archive={...prior.servicePreferences};
    const next=body.clearMatchingKeys?.includes?.('preferredServiceType')?null:body.preferredServiceType??old;
    if(old!==next && (old||Object.keys(archive).length)){
        const transport=prior.transportNeeds||[];
        if(old)archive[old]={preferredDays:prior.preferredDays,transportNeeds:transport.filter(x=>x!=='boarding')};
        const restored=Object.hasOwn(archive,next)?archive[next]:{};
        delete archive[next];
        delete prior.preferredDays;
        if(restored.preferredDays)prior.preferredDays=restored.preferredDays;
        const merged=[...(restored.transportNeeds||[]),...transport.filter(x=>x==='boarding')];
        if(merged.length)prior.transportNeeds=merged;
        else delete prior.transportNeeds;
    }
    const result=matchingFields(body,prior);
    if(Object.keys(archive).length)result.servicePreferences=archive;
    if((Object.hasOwn(body,'careTimeSlots')||body.clearMatchingKeys?.includes('careTimeSlots')) &&
        previous?.careTimeSlots?.some(x=>['night','all'].includes(x)) &&
        !result.careTimeSlots?.some(x=>['night','all'].includes(x)))delete result.nightPlan;
    return result;
}
export async function recipientRoute(request,env,user) {
    const modern=new URL(request.url).searchParams.get('matching')==='v6';
    if(user.kind!=='personal')fail('personal_only','돌봄 대상자 정보는 일반회원 계정에서 관리합니다.',403);
    if(request.method==='GET')return Response.json({data:await readRecipient(env,user,modern)});
    if(!/^\d+$/.test(request.headers.get('If-Match')||''))fail('revision_required','변경 버전이 필요합니다.',428);
    const revision=Number(request.headers.get('If-Match'));
    if(!request.headers.has('If-Match') || !Number.isSafeInteger(revision) || revision<0)fail('revision_required','대상자 정보를 먼저 불러와 주세요.',428);
    if(request.method==='DELETE') {
        const removed=await sql(env.DB,'DELETE FROM care_recipients WHERE user_id=? AND revision=? RETURNING user_id',user.id,revision).first();
        if(!removed)fail('conflict','대상자 정보가 변경되었습니다. 새로 불러와 주세요.',409);
        return Response.json({data:await readRecipient(env,user,modern)});
    }
    const body=await jsonBody(request,10000);
    let profile;
    try{profile=validateRecipient(body);}catch(e){fail('invalid_recipient',e.message);}
    validateGuardian(user.name,user.phone);
    const extended=Object.hasOwn(body,"clearMatchingKeys")||Object.keys(MATCH_FIELDS).some(key=>Object.hasOwn(body,key));
    if(extended && body.matchingConsent!==MATCH_CONSENT)fail('matching_consent','검색용 돌봄정보 저장 동의를 확인해 주세요.');
    // Never accept another user's payload or revision. The UPDATE below also checks for racing saves.
    const prior=revision ? (await readRecipient(env,user)).profile : null;
    if(extended&&modern&&body.detailConsent!==EXT_CONSENT)fail('detail_consent','추가 항목 저장 동의를 확인해 주세요.');
    if(!modern){
        if(Object.hasOwn(body,'clearMatchingKeys'))fail('unsupported_clear','최신 화면에서 다시 시도해 주세요.');
        for(const key of protectedKeys(prior))if(prior&&Object.hasOwn(prior,key))delete body[key];
    }
    try{
        Object.assign(profile,mergePreferences(body,prior));
        if(!modern&&protectedKeys(profile).some(k=>Object.hasOwn(body,k)))throw Error('추가 항목 저장 동의가 필요합니다.');
    }catch(error){fail('invalid_recipient',error.message);}
    if(extended || prior?.matchingConsent===MATCH_CONSENT){
        profile.matchingConsent=MATCH_CONSENT;
        profile.matchingConsentAt=extended?now():prior.matchingConsentAt;
    }
    if(extended&&modern||prior?.detailConsent===EXT_CONSENT){
        profile.detailConsent=EXT_CONSENT;
        profile.detailConsentAt=extended&&modern?now():prior.detailConsentAt;
    }
    // SOFTM-GUARDIAN6 END
    const time=now();
    // 연락처는 요청 본문의 임의 값 대신 로그인 계정에서만 읽습니다.
    const updateProfile=revision===0?
        sql(env.DB,'INSERT INTO care_recipients(user_id,payload,consent_version,consent_at,revision,updated_at) VALUES(?,?,?,?,1,?) ON CONFLICT(user_id) DO NOTHING',user.id,JSON.stringify(profile),CARE_CONSENT_VERSION,time,time):
        sql(env.DB,'UPDATE care_recipients SET payload=?,consent_version=?,consent_at=?,revision=revision+1,updated_at=? WHERE user_id=? AND revision=?',JSON.stringify(profile),CARE_CONSENT_VERSION,time,time,user.id,revision);
    const results=await env.DB.batch([updateProfile]);
    if(!results[0]?.meta?.changes)fail('conflict','다른 화면에서 대상자 정보가 변경되었습니다. 새로 불러와 주세요.',409);
    return Response.json({data:await readRecipient(env,user,modern)});
}
/** SOFTM-GUARDIAN END */
