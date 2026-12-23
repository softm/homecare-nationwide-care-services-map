/** SOFTM-GUARDIAN START 날짜:20261120 : 보호자 계정과 돌봄 대상자를 구분하고 공개 근거가 있는 조건만 연결 */
export const RELATIONSHIPS = {parent:'부모님',spouse:'배우자',child:'자녀',sibling:'형제·자매',family:'그 밖의 가족',self:'본인',other:'기타'};
export const SEXES = {female:'여성',male:'남성',unspecified:'선택하지 않음'};
export const MOBILITY = {independent:'혼자 이동할 수 있어요',assisted:'이동할 때 도움이 필요해요',wheelchair:'휠체어를 이용해요',bedridden:'누워 지내는 시간이 많아요',unspecified:'아직 확인 중이에요'};
export const CARE_NEEDS = {daily:'일상생활 도움',cognitive:'인지 활동·기억력 지원',dementia:'치매 돌봄',rehabilitation:'재활 지원',nursing:'간호 지원',meals:'식사 도움'};
/** SOFTM-PERSONAL-COST START 날짜:20261121 : 등급 미확인을 보존하고 별도 동의한 비용 조건만 보호자 계정에 저장 */
export const CARE_GRADES = {'':'아직 모르거나 신청 전이에요','1':'1등급','2':'2등급','3':'3등급','4':'4등급','5':'5등급',cognitive:'인지지원등급'};
export const CARE_BURDENS = {'':'아직 확인하지 않았어요',general:'일반 본인부담',reduced40:'본인부담금 40% 감경',reduced60:'본인부담금 60% 감경',exempt:'본인부담금 면제'};
export const CARE_CONSENT_VERSION = 'care-recipient-20261121-cost';
/** SOFTM-PERSONAL-COST END */
export function validateRecipient(value) {
    if(!value || typeof value!=='object' || Array.isArray(value) || typeof value.relationship!=='string' || typeof value.sex!=='string' || typeof value.mobility!=='string' || !Object.hasOwn(RELATIONSHIPS,value.relationship) || !Object.hasOwn(SEXES,value.sex) || !Object.hasOwn(MOBILITY,value.mobility)) throw new Error('대상자와의 관계·성별·이동 상태를 확인해 주세요.');
    if(!Array.isArray(value.careNeeds) || value.careNeeds.length>Object.keys(CARE_NEEDS).length || value.careNeeds.some(key=>typeof key!=='string'||!Object.hasOwn(CARE_NEEDS,key))) throw new Error('필요한 돌봄 항목을 확인해 주세요.');
    const allowed=value.relationship==='self'?['self']:['subject-consent','legal-representative'];
    if(!allowed.includes(value.authority) || value.healthConsent!==true) throw new Error('대상자 본인의 동의 또는 법정대리 권한과 돌봄 상태의 별도 수집·이용 동의를 확인해 주세요.');
    /** SOFTM-PERSONAL-COST START 날짜:20261121 : 기존 미입력 대상자를 유지하며 임의 등급·감경과 배열 입력을 거부 */
    const grade=value.grade??'',burden=value.burden??'';
    if(typeof grade!=='string'||!Object.hasOwn(CARE_GRADES,grade)||typeof burden!=='string'||!Object.hasOwn(CARE_BURDENS,burden))throw new Error('장기요양등급과 본인부담 유형을 확인해 주세요.');
    return {relationship:value.relationship,sex:value.sex,mobility:value.mobility,careNeeds:[...new Set(value.careNeeds)],authority:value.authority,grade,burden};
    /** SOFTM-PERSONAL-COST END */
}
export function recipientSummary(profile) {
    if(!profile)return '돌봄 대상자 정보를 아직 입력하지 않았어요.';
    return [RELATIONSHIPS[profile.relationship],profile.sex!=='unspecified'?SEXES[profile.sex]:'',MOBILITY[profile.mobility],...(profile.careNeeds||[]).map(key=>CARE_NEEDS[key])].filter(Boolean).join(' · ');
}
export function recipientMatching(profile,type) {
    if(!profile)return {criteria:[],questions:[]};
    const needs=new Set(profile.careNeeds),criteria=[];
    if(type!=='nursing-hospital') {
        if(needs.has('cognitive'))criteria.push('feature:cognitive');
        if(needs.has('dementia'))criteria.push('feature:dementia');
    }
    // 확인되지 않은 간호·재활·빈자리나 성별별 생활공간으로 후보를 임의 제외하지 않습니다.
    const questions=['이용 안내·일정 변경·상담 회신을 가입한 보호자에게 연락해 주실 수 있나요?'];
    if(profile.sex!=='unspecified')questions.push('성별에 맞는 생활공간과 돌봄 지원을 이용할 수 있나요?');
    if(['assisted','wheelchair','bedridden'].includes(profile.mobility))questions.push('이동·승하차·체위 변경에 도움이 필요한 경우 어떤 지원을 받을 수 있나요?');
    if(needs.has('daily'))questions.push('세면·옷 갈아입기·화장실 이용 등 일상생활 도움은 어떻게 제공하나요?');
    if(needs.has('rehabilitation'))questions.push('재활 지원 프로그램과 담당 인력, 실제 이용 조건을 확인할 수 있나요?');
    if(needs.has('nursing'))questions.push('필요한 간호 지원의 범위와 시간대별 담당 인력을 확인할 수 있나요?');
    if(needs.has('meals'))questions.push('식사 도움과 식이 조절이 필요한 경우 어떤 지원을 받을 수 있나요?');
    if(type==='nursing-hospital' && (needs.has('dementia')||needs.has('cognitive')))questions.push('인지·치매 돌봄이 필요한 경우 입원 조건과 지원 범위를 확인할 수 있나요?');
    return {criteria,questions};
}
/** SOFTM-GUARDIAN END */

// Optional matching fields. Omitted fields are unanswered, never inferred as "no".
export const MATCH_CONSENT='care-matching-20261224';
// SOFTM-GUARDIAN6 START 날짜:20261224 : 같은 입력 계약을 기본 폼·맞춤찾기·Worker에 적용
export const EXT_CONSENT='guardian-details-v6';
export const MATCH_FIELDS={
    sensoryNeeds:['시각과 인지',{vision:'시야 불편',direction:'길 찾기 어려움',memory:'기억력',none:'없음'}],
    mobilitySupport:['이동 지원',{arm:'실내 부축',toilet:'화장실 동행',walker:'보행기',fall:'낙상',equipment:'이동 보조용품 문의',dressing:'옷 갈아입기'}],
    behaviorNeeds:['추가 지원',{bath:'목욕 도움',visitBath:'방문목욕 희망',specialist:'전담 돌봄 희망',nursing:'전문 간호',cognitive:'인지활동',hospital:'입원 치료 문의'}],
    mealSupport:['식사',{assist:'식사 보조'}],
    livingArrangement:['생활 환경',{family:'가족과 거주',alone:'혼자 거주',limited:'집에서 장기 돌봄 곤란',unknown:'잘 모르겠어요'},'single'],
    careTimeSlots:['가족이 돌보기 어려운 시간',{day:'낮 시간',sunday:'일요일 낮',temporaryDay:'며칠간 낮만',temporaryUnknown:'며칠간 (숙박 미정)',weekday:'평일 낮',saturday:'토요일 낮',night:'야간',all:'종일',temporary:'일시적 숙박',unknown:'잘 모르겠어요'}],
    longTermGap:['집에서 장기 돌봄이 어려운가요?',{yes:'어려워요',no:'가능해요',unknown:'미정'},'single'],
    nightPlan:['밤에 어떤 도움이 필요한가요?',{visit:'집으로 방문',stay:'일시 숙박',residential:'장기 입소',unknown:'미정'},'single'],
    preferredDays:['희망 요일',{1:'월',2:'화',3:'수',4:'목',5:'금',6:'토',7:'일'}],
    transportNeeds:['차량 이용',{ride:'송영 필수',boarding:'승하차 도움',own:'직접 이동',unknown:'미정'}],
    preferredSetting:['어디서 돌봄을 받고 싶으세요?',{center:'센터에서',home:'집에서',residential:'장기 입소',either:'상관없음',unknown:'잘 모르겠어요'},'single'],
    outing:['낮에 외출할 수 있나요?',{yes:'외출 가능',assisted:'도움이 있으면 가능',hard:'외출 어려움',unknown:'잘 모르겠어요'},'single'],
    gradeStatus:['등급 확인',{pending:'신청 중',unknown:'모름'},'single'],
    eligibleBenefits:['인정받은 급여 종류',{home:'재가급여',facility:'시설급여',unknown:'잘 모르겠어요'}],
    preferredServiceType:['희망 서비스',{daycare:'주야간보호',facility:'요양원·공동생활가정','home-care':'방문요양','home-bath':'방문목욕','home-nursing':'방문간호','short-stay':'단기보호','welfare-equipment':'복지용구',dementia:'치매전담형','nursing-hospital':'요양병원'},'single']
};
export function matchingFields(input,previous={}){
    const result={};
    for(const [key,[label,options,kind]] of Object.entries(MATCH_FIELDS)){
        if(!Object.hasOwn(input,key)){
            if(Object.hasOwn(previous,key))result[key]=previous[key];
            continue;
        }
        const value=input[key];
        const valid=x=>(key==='preferredDays'?Number.isInteger(x):typeof x==='string')&&Object.hasOwn(options,x);
        if(kind==='single'){
            if(!valid(value))throw new Error(label+' 항목을 확인해 주세요.');
            result[key]=value;
        }else{
            if(!Array.isArray(value)||value.length>Object.keys(options).length||!value.every(valid))throw new Error(label+' 항목을 확인해 주세요.');
            const unique=[...new Set(value)];
            const has=x=>unique.includes(x);
            const conflict=key==='transportNeeds'?['own','unknown','ride'].filter(has).length>1:
                unique.length>1&&(has('none')||has('unknown'));
            if(conflict||key==='careTimeSlots'&&unique.filter(x=>x.startsWith('temporary')).length>1)throw new Error(label+' 선택이 서로 맞지 않습니다.');
            result[key]=key!=='careTimeSlots'?unique:unique.filter(t=>
                !(has('all')&&['day','weekday','saturday','sunday','night'].includes(t))&&
                !(has('day')&&['weekday','saturday','sunday'].includes(t)));

        }
    }
    const clear=input.clearMatchingKeys??[];
    if(!Array.isArray(clear)||clear.length>Object.keys(MATCH_FIELDS).length)throw Error('초기화 항목을 확인해 주세요.');
    for(const key of clear){
        if(typeof key!=='string'||!Object.hasOwn(MATCH_FIELDS,key)||Object.hasOwn(input,key))throw Error('중복되거나 잘못된 초기화 항목입니다.');
        delete result[key];
    }
    if(input.grade)delete result.gradeStatus;
    return result;
}

// SOFTM-GUARDIAN6 END
