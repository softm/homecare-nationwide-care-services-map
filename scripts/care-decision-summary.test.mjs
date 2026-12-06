/** SOFTM-DECISION-SUMMARY START 날짜:20260924 : 판단 요약에서 급여에 맞지 않는 지표와 미확인 자료의 단정 표시를 방지 */
import assert from 'node:assert/strict';
import '../care-facility-badges.js';
import '../care-decision-summary.js';
const { render, review, renderReview } = globalThis.CareDecisionSummary;
const base = { g: 'A', ey: 2023, z: 49, cw: 9, rn: 2, na: 1, d: '2019-09-03' };
const daycare = render(base, 'daycare');
assert.match(daycare, /A등급/);
assert.match(daycare, /2023년 평가/);
assert.match(daycare, /등록 정원/);
const daycareWithVacancy = render(base, 'daycare', { vacancy: 4 });
assert.match(daycareWithVacancy, /등록 정원[\s\S]*49명[\s\S]*남은자리[\s\S]*4명/);
assert.match(daycareWithVacancy, /care-decision-capacity/);
assert.match(daycareWithVacancy, /care-decision-vacancy/);
assert.doesNotMatch(render(base, 'daycare', { vacancy: 0 }), /care-decision-vacancy/);
assert.doesNotMatch(render(base, 'home-care', { vacancy: 4 }), /care-decision-vacancy/);
const daycareWithCost = render(base, 'daycare', { cost: { amount: '19만7천원' } });
assert.match(daycareWithCost, /care-decision-cell care-list-cost/);
assert.match(daycareWithCost, /<dt>월 예상금액<\/dt><dd><span>약<\/span> <b>19만7천원<\/b><\/dd>/);
assert.equal((daycareWithCost.match(/care-decision-cell/g) || []).length, 4);
assert.doesNotMatch(render(base, 'daycare', { cost: null }), /care-list-cost|월 예상금액/);
assert.doesNotMatch(daycare, /잔여 자리가 아닙니다/); // SOFTM-DECISION-NOTE 날짜:20261012 : 상세 상단에서 정원 주의 문구를 제거한 상태를 검증
assert.doesNotMatch(render(base, 'home-care'), /등록 정원/);
assert.match(render({ ...base, staffMissing: true }, 'home-care'), /9명 확인/);
assert.match(render({ staffMissing: true }, 'daycare'), /미확인/);
const nursing = render(base, 'home-nursing');
assert.match(nursing, /3명/);
assert.match(nursing, /간호사·간호조무사 합계/);
assert.doesNotMatch(nursing, /요양보호사|등록 정원/);
assert.doesNotMatch(render(base, 'welfare-equipment'), /정원|요양보호사|근무인원/);
const hospital = render(base, 'nursing-hospital');
assert.match(hospital, /심평원 개설현황/);
assert.match(hospital, /2019.09.03/);
assert.doesNotMatch(hospital, /공단 평가|정원|요양보호사/);
assert.doesNotMatch(render({ g: '<img src=x>', ey: '<script>', d: '<img>' }, 'daycare'), /<img|<script>/);
assert.match(render({ g: 'B', ev: { year: 2024 } }, 'home-care'), /2024년 평가/);
assert.doesNotMatch(render({ ...base, t: 'C01' }, 'dementia'), /등록 정원/);
assert.match(render({ ...base, t: 'B03,H31' }, 'dementia'), /등록 정원/);
assert.equal(globalThis.CareDecisionSummary.staffText({cw:0}, 'cw'), '0명');
assert.equal(globalThis.CareDecisionSummary.staffText({cw:0,staffMissing:true}, 'cw'), '미확인');
assert.equal(globalThis.CareDecisionSummary.staffText({}, 'cw'), '미확인');
/** SOFTM-LIST-SCORE START 날짜:20261129 : 0점·소수·미공개·병원의 평가 값이 상세와 밝힌 근거에 맞는지 검사 */
const { evaluationScore } = globalThis.CareDecisionSummary;
const listFacts = (es, type = 'facility') => render({ ...base, es }, type, { showListScore:true });
for (const [es, expected] of [[0,'0.00점'],[93.75,'93.75점'],[91.4,'91.40점'],[100,'100.00점']]) {
    assert.equal(evaluationScore({ es }), expected);
    assert.ok(listFacts(es).includes(`A등급<span class="care-list-evaluation-score"> · ${expected}</span>`));
    assert.ok(renderReview({ ...base, es }, 'facility').includes(`<span class="care-decision-score-value">${expected}</span>`));
}
for (const es of [undefined,null,'',false,'93.75',NaN,Infinity,-1,101]) {
    assert.equal(evaluationScore({ es }), null);
    assert.match(listFacts(es), /총점 미공개/);
}
assert.doesNotMatch(listFacts(90, 'nursing-hospital'), /등급|총점|90\.00점/);
assert.doesNotMatch(render({ ...base, es:93.75 }, 'facility'), /care-list-evaluation-score/);
assert.doesNotMatch(renderReview({ ...base, es:93.75 }, 'facility'), /care-list-evaluation-score/);
/** SOFTM-LIST-SCORE END */
console.log('care-decision-summary: 유형별 판단 요약 검증 통과');
/** SOFTM-DECISION-SUMMARY END */

/** SOFTM-DETAIL-REVIEW START 날짜:20261118 : 공개 강점·기관 확인·실제 누락을 오해 없이 분류하는지 검증 */
const reviewed = review(base, 'daycare');
assert.match(JSON.stringify(reviewed.confirmed), /A등급/);
assert.match(JSON.stringify(reviewed.confirmed), /간호사 2명|물리·작업치료사/);
assert.doesNotMatch(JSON.stringify(reviewed.confirmed), /충분|추천|이용 가능|자리 있음|보장/);
assert.match(JSON.stringify(reviewed.verify), /송영/);
assert.doesNotMatch(JSON.stringify(reviewed.confirmed), /등록 정원/);
assert.equal(review({ ...base, g: 'C' }, 'daycare').confirmed.some(item => item.label === '공단 평가'), false);
assert.match(JSON.stringify(review({ ...base, ey: null }, 'daycare').unknown), /평가연도/);
assert.match(JSON.stringify(review({ ...base, staffMissing: true }, 'daycare').unknown), /요양보호사/);
assert.doesNotMatch(JSON.stringify(review({ ...base, cw: 0, rn: 0, pt: 0, ot: 0 }, 'home-care').unknown), /요양보호사/);
assert.doesNotMatch(JSON.stringify(review({ ...base, t: 'B03,C01' }, 'daycare').confirmed), /등록 인력/);
assert.match(JSON.stringify(review({ ...base, t: 'B03,C01' }, 'daycare').verify), /급여별 인력/);
assert.doesNotMatch(JSON.stringify((({ confirmed, unknown }) => ({ confirmed, unknown }))(review(base, 'welfare-equipment'))), /등록 정원|등록 인력|요양보호사/);
assert.doesNotMatch(JSON.stringify((({ confirmed, unknown }) => ({ confirmed, unknown }))(review(base, 'nursing-hospital'))), /공단 평가|등록 정원|요양보호사/);
assert.match(review(base, 'welfare-equipment').note, /현재 품목 재고/);
assert.match(review(base, 'nursing-hospital').note, /현재 입원 가능 여부/);
assert.match(review(base, 'home-care').note, /실제 배정 가능한 인력/);
assert.match(JSON.stringify(review({ ...base, d: '' }, 'nursing-hospital').unknown), /개설일/);
for (const type of ['facility', 'daycare', 'short-stay', 'dementia', 'home-care', 'home-bath', 'home-nursing', 'welfare-equipment', 'nursing-hospital']) {
    assert.ok(review(base, type).verify.length >= 2, `${type}: 기관 확인 질문 제공`);
}
const reviewHtml = renderReview({ ...base, n: '<img>' }, 'daycare', { source: '<script>', sourceDate: '<2026>' });
/** SOFTM-DETAIL-ESSENTIALS START 날짜:20261121 : 중복과 빈 상태는 없애도 실제 누락·유형별 질문·인력·출처는 잃지 않음 */
assert.equal((reviewHtml.match(/A등급/g) || []).length, 1, '평가등급은 핵심 수치에 한 번만 표시');
assert.doesNotMatch(reviewHtml, /확인된 강점|3가지|care-review-empty|care-review-missing|care-review-row/);
assert.match(reviewHtml, /추가 등록 인력.*간호사 2명/s);
assert.match(reviewHtml, /<details class="care-review-questions"><summary>/, '상담 질문은 기본 접힘');
assert.match(reviewHtml, /3개 항목/);
const hiddenReviewHtml = renderReview(base, 'daycare', { hideReview: true });
assert.doesNotMatch(hiddenReviewHtml, /care-decision-review|상담할 때 확인하기|검색자료 기준/);
assert.match(hiddenReviewHtml, /care-decision-grid/);
assert.match(renderReview(base, 'daycare', { hideReview: true, vacancy: 2 }), /남은자리[\s\S]*?>2<\/b><span>\/ 정원 49명[\s\S]*?이용 가능 여부는 기관 확인/);
assert.match(renderReview(base, 'daycare', { hideReview: true, vacancy: 0 }), /등록 정원[\s\S]*?>49<\/b><span>명/);
const missingReview = renderReview({ ...base, staffMissing: true, ey: null }, 'daycare');
assert.match(missingReview, /care-review-missing.*공개자료 미확인.*평가연도 · 요양보호사/s);
assert.doesNotMatch(renderReview({ ...base, cw: 0, rn: 0, pt: 0, ot: 0 }, 'home-care'), /care-review-missing|추가 등록 인력/);
const multipleReview = renderReview({ ...base, t: 'B03,C01' }, 'daycare');
assert.doesNotMatch(multipleReview, /추가 등록 인력/);
assert.match(multipleReview, /4개 항목.*급여별 인력/s);
for (const type of ['facility', 'daycare', 'short-stay', 'dementia', 'home-care', 'home-bath', 'home-nursing', 'welfare-equipment', 'nursing-hospital']) {
 const html = renderReview(base, type);
 assert.doesNotMatch(html, /확인된 강점|강점 항목이 없|미확인 항목 없음|care-decision-note/, `${type}: 빈 상태와 중복 해설 제거`);
 for (const question of review(base, type).verify) assert.ok(html.includes(question.detail), `${type}: 상담 질문 유지`);
}
assert.doesNotMatch(renderReview(base, 'nursing-hospital'), /공단 평가|요양보호사|추가 등록 인력|care-review-missing/);
assert.match(renderReview({ ...base, d: '' }, 'nursing-hospital'), /care-review-missing.*개설일/s);
assert.doesNotMatch(renderReview(base, 'welfare-equipment'), /추가 등록 인력|등록 정원|요양보호사/);
/** SOFTM-DETAIL-ESSENTIALS END */
assert.doesNotMatch(reviewHtml, /<script>|<2026>/);
assert.match(reviewHtml, /&lt;script&gt;.*&lt;2026&gt;/s);
console.log('care-decision-summary: 상세 선택 확인 요약 검증 통과');
/** SOFTM-DETAIL-REVIEW END */

/** SOFTM-METRIC-SEMANTICS START 날짜:20261206 : 남은자리와 실제 공석을 구분해 공단 평가 옆에 표시 */
for (const score of [0, 86.35, 100]) {
 const html = renderReview({ ...base, es: score }, 'daycare', { vacancy:19 });
 assert.match(html, /care-decision-highlight-grid/);
 assert.match(html, /<dt>남은자리<\/dt>[\s\S]*?>19<\/b><span>\/ 정원 49명<\/span>[\s\S]*?이용 가능 여부는 기관 확인/);
 assert.match(html, /<dt>공단 평가<\/dt>/);
 assert.match(html, /care-decision-grade[^>]*aria-label="A등급"[^>]*>A<\/b>/);
 assert.match(html, /care-decision-score-value/);
 assert.ok(html.includes(score.toFixed(2) + '점'));
 assert.doesNotMatch(html, /<meter/);
 assert.doesNotMatch(html, /공단 평가등급|평가총점/);
 assert.ok(html.indexOf('공단 평가') < html.indexOf('남은자리'));
}
for (const score of [null, undefined, -1, 101, NaN]) {
 const html = renderReview({ ...base, es: score }, 'daycare');
 assert.match(html, /공단 평가[\s\S]*?aria-label="A등급"/);
 assert.doesNotMatch(html, /총점 미공개/);
 assert.doesNotMatch(html, /<meter/);
}
const unknownVacancy = renderReview(base, 'daycare', { vacancy:null, hideReview:true });
assert.match(unknownVacancy, /등록 정원[\s\S]*?>49<\/b><span>명/);
assert.doesNotMatch(unknownVacancy, /남은자리|기관 확인|미확인/);
const confirmedOnly = renderReview({ z:28, cw:4 }, 'daycare', { vacancy:null, hideReview:true });
assert.match(confirmedOnly, /care-decision-highlight-single[\s\S]*?<dt>등록 정원<\/dt>[\s\S]*?>28<\/b><span>명/);
assert.doesNotMatch(confirmedOnly, /공단 평가|남은자리|기관 확인|총점 미공개|수집 자료 기준/);
assert.doesNotMatch(renderReview({ cw:4 }, 'home-care', { hideReview:true }), /care-decision-highlight-grid|공단 평가|미확인/);
assert.doesNotMatch(renderReview({ ...base, es: 86.35 }, 'nursing-hospital'), /공단 평가|평가총점|<meter/);
/** SOFTM-POPUP-REFERENCE-CARD END */

/** SOFTM-POPUP-DOMAIN-SCORES START 날짜:20261206 : 개편 전후 공개 평가영역을 추정 없이 원점수 막대로 표시 */
const legacyDomains = renderReview({ ...base, ev: { criteriaVersion:'legacy', operation:96, safety:93, rights:95, process:94.5, result:97, operation2025:null, respect2025:null, service2025:null, result2025:null } }, 'daycare', { hideReview:true });
for (const [label,value] of [['운영','96'],['환경','93'],['권리','95'],['급여 과정','94.5'],['급여 결과','97']]) {
 assert.match(legacyDomains,new RegExp(`aria-label="${label} ${value}점"`));
 assert.match(legacyDomains,new RegExp(`aria-valuenow="${value}"`));
}
assert.equal((legacyDomains.match(/role="progressbar"/g)||[]).length,5);
const revisedDomains = renderReview({ ...base, ev: { criteriaVersion:'2025', operation2025:91, respect2025:92, service2025:93, result2025:94, safety:99 } }, 'daycare', { hideReview:true });
for (const label of ['운영','존중','서비스','결과']) assert.match(revisedDomains,new RegExp(`aria-label="${label} `));
assert.equal((revisedDomains.match(/role="progressbar"/g)||[]).length,4);
assert.doesNotMatch(revisedDomains,/환경 99점/);
const zeroDomain = renderReview({ ...base, ev: { criteriaVersion:'legacy', operation:0 } }, 'daycare', { hideReview:true });
assert.match(zeroDomain,/aria-label="운영 0점"/);
assert.doesNotMatch(renderReview({ ...base, ev: { operation:-1, safety:101, rights:'미공개' } }, 'daycare', { hideReview:true }),/care-evaluation-domains/);
assert.doesNotMatch(renderReview({ ...base, ev: { operation:90 } }, 'nursing-hospital', { hideReview:true }),/care-evaluation-domains/);
/** SOFTM-POPUP-DOMAIN-SCORES END */

/** SOFTM-SERVICE-ROW START 날짜:20261204 : 공단 제공기관 등록을 넓은 펼침 없이 확인 배지로만 표시하는 범위를 검증 */
const cognitive = { id: 'cognitive', label: '인지활동형 프로그램 제공기관', services: [{ key: 'cognitive-daycare', label: '주야간보호' }] };
const featureReport = { sourceDate: '20260904', items: [
 cognitive,
 { id: 'dementia', label: '치매전담형 장기요양기관', services: [{ key: 'dementia-daycare', label: '주야간보호 내 치매전담실' }] },
 { id: 'integrated', label: '통합재가서비스', services: [{ key: 'integrated-daycare', label: '주야간보호형' }, { key: 'integrated-home', label: '가정방문형' }] }
] };
function featureBadges(html) {
 const match = html.match(/<div\b[^>]*\bclass="care-detail-features"[^>]*>([\s\S]*?)<\/div>/);
 assert.ok(match, '확인된 제공 서비스를 배지 묶음으로 표시');
 assert.doesNotMatch(match[0], /<details|<summary|care-feature-content/);
 return match[1];
}
const single = featureBadges(renderReview(base, 'daycare', { hideReview: true, features: { ...featureReport, items: [cognitive] } }));
assert.match(single, /data-feature-id="cognitive"/);
assert.match(single, />인지활동형 프로그램 제공<\/span>/);
assert.match(single, /인지활동형 프로그램 제공기관 · 주야간보호 · 공단 특화자료 기준 2026-09-04 · 현재 운영은 기관 확인/);
const featuresHtml = renderReview(base, 'daycare', { features: featureReport, sourceDate: '2026-09-30' });
assert.match(featuresHtml, /care-decision-grid.*care-detail-features.*care-decision-review/s, '핵심 수치 바로 뒤에 제공 서비스 배치');
const multiple = featureBadges(featuresHtml);
assert.equal((multiple.match(/class="hc-facility-badge hc-facility-badge-trait care-feature-badge"/g)||[]).length,3);
assert.match(multiple, />인지활동형 프로그램 제공<\/span>/);
assert.match(multiple, />통합재가서비스 제공<\/span>/);
assert.doesNotMatch(multiple,/\stitle=/);
assert.match(multiple,/aria-label="인지활동형 프로그램 제공기관/);
assert.doesNotMatch(multiple, /외 2개|제공 서비스/);
for (const item of featureReport.items) {
 assert.ok(multiple.includes(item.label), item.label);
 for (const service of item.services) assert.ok(multiple.includes(service.label), service.label);
}
assert.match(featuresHtml, /검색자료 기준 2026-09-30/);
assert.doesNotMatch(renderReview(base, 'daycare', { features: { items: [] } }), /care-detail-features|특화 없음|미제공/);
assert.doesNotMatch(renderReview(base, 'daycare'), /care-detail-features/);
assert.doesNotMatch(renderReview(base, 'nursing-hospital', { features: featureReport }), /care-detail-features|치매전담/);
const escaped = featureBadges(renderReview(base, 'daycare', { features: { sourceDate: '<date>', items: [{ label: '<label>', services: [{ label: '<type>' }] }] } }));
assert.doesNotMatch(escaped, /<label>|<type>|<date>/);
assert.match(escaped, /&lt;label&gt;/);
assert.match(escaped, /&lt;type&gt;/);
assert.match(escaped, /&lt;date&gt;/);
console.log('care-decision-summary: 제공 서비스 확인 배지·자료 설명 검증 통과');
/** SOFTM-SERVICE-ROW END */

/** SOFTM-MARKER-INSIGHT-TEST START 날짜:20260930 : 근접 지도에서 유형에 맞는 판단 근거와 수집 누락을 일관되게 안내하도록 검증 */
const { markerLines } = globalThis.CareDecisionSummary;
const near = { ...base, ey: 2024 };
for (const type of ['facility', 'daycare', 'short-stay']) {
    assert.deepEqual(markerLines(near, type), [
        '공단 A등급 · 2024년 평가',
        '등록 정원 49명 · 요양보호사 9명'
    ], `${type}: 정원은 잔여 자리가 아닌 등록 정원으로 표시`);
}
for (const type of ['home-care', 'home-bath']) {
    assert.deepEqual(markerLines(near, type), ['공단 A등급 · 2024년 평가', '요양보호사 9명']);
    assert.deepEqual(markerLines({ ...near, staffMissing: true }, type), ['공단 A등급 · 2024년 평가', '요양보호사 9명 확인']);
    assert.match(markerLines({ ...near, cw: 0, staffMissing: true }, type)[1], /요양보호사 미확인/);
    assert.match(markerLines({ ...near, cw: null }, type)[1], /요양보호사 미확인/);
    assert.match(markerLines({ ...near, cw: 0 }, type)[1], /요양보호사 0명/);
    assert.doesNotMatch(markerLines(near, type).join(' '), /정원|잔여|이용 가능/);
}
assert.deepEqual(markerLines(near, 'home-nursing'), ['공단 A등급 · 2024년 평가', '간호인력 3명']);
assert.equal(markerLines({ ...near, staffMissing: true }, 'home-nursing')[1], '간호인력 3명 확인');
assert.equal(markerLines({ ...near, rn: null }, 'home-nursing')[1], '간호인력 1명 확인');
assert.equal(markerLines({ ...near, rn: 0, na: 0, staffMissing: true }, 'home-nursing')[1], '간호인력 미확인');
assert.doesNotMatch(markerLines(near, 'home-nursing').join(' '), /요양보호사|정원/);
assert.deepEqual(markerLines(near, 'welfare-equipment'), ['공단 A등급 · 2024년 평가', '장기요양 복지용구 · 지정 2019년']);
assert.equal(markerLines({ ...near, d: '' }, 'welfare-equipment')[1], '장기요양 복지용구 · 지정연도 미확인');
assert.doesNotMatch(markerLines(near, 'welfare-equipment').join(' '), /정원|인력|요양보호사/);
assert.deepEqual(markerLines(near, 'nursing-hospital'), ['요양병원 · 의료기관', '개설 2019.09.03 · 심평원']);
assert.deepEqual(markerLines({ ...near, d: '', z: 0, cw: 0, rn: 0, na: 0 }, 'nursing-hospital'), ['요양병원 · 의료기관', '개설일 미확인 · 심평원']);
assert.doesNotMatch(markerLines(near, 'nursing-hospital').join(' '), /공단|등급|평가|정원|인력|요양보호사|0명/);
assert.equal(markerLines({ ...near, t: 'B03,H31' }, 'dementia')[1], '등록 정원 49명 · 요양보호사 9명');
assert.equal(markerLines({ ...near, t: 'C01' }, 'dementia')[1], '요양보호사 9명');
assert.equal(markerLines({ ...near, g: '' }, 'daycare')[0], '공단 평가 미확인');
assert.equal(markerLines({ g: 'B', ev: { year: 2025 } }, 'home-care')[0], '공단 B등급 · 2025년 평가');
assert.match(markerLines({ staffMissing: true }, 'daycare')[1], /등록 정원 미확인.*요양보호사 미확인/);
assert.doesNotMatch(markerLines({ staffMissing: true }, 'daycare').join(' '), /0명|undefined|null|NaN/);
console.log('care-decision-summary: 9개 유형 근접 마커 판단정보 검증 통과');
/** SOFTM-MARKER-INSIGHT-TEST END */
// SOFTM-REMAINING-SLOTS 날짜:20261206 : 공개자료의 남은자리 명칭과 최신 자산을 화면 전반에서 일치
