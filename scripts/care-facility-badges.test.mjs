import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../care-facility-badges.js', import.meta.url), 'utf8');
const context = { console };
context.globalThis = context;
vm.runInNewContext(source, context);
const badges = context.CareFacilityBadges;

assert.equal(badges.typeLabel({ tn: '노인요양시설(개정법)' }, 'facility'), '요양원');
assert.equal(badges.typeLabel({ tn: '노인요양공동생활가정' }, 'facility'), '공동생활가정');
assert.equal(badges.typeLabel({ tn: '재가노인복지시설 주야간보호' }, 'daycare'), '주·야간보호');
assert.equal(badges.typeLabel({}, 'home-care'), '방문요양');
assert.equal(badges.featureLabel({ id: 'cognitive', label: '인지활동형 프로그램 제공기관' }), '인지활동형 프로그램 제공');
assert.equal(badges.featureLabel({ id: 'integrated', label: '통합재가서비스' }), '통합재가서비스 제공');

const traits = badges.characteristics({ tn: '노인요양시설 내 치매전담실', z: 46, rn: 1, na: 2, pt: 1, ot: 0, staffMissing: false }, 'facility', [
    { id: 'dementia', label: '치매전담형 장기요양기관' },
    { id: 'respite', label: '장기요양 가족휴가제 급여 제공기관' }
]);
assert.deepEqual(Array.from(traits, item => item.label), ['치매전담형', '가족휴가제 급여 제공', '중규모 · 정원 46명', '간호인력 배치', '재활인력 배치']);
assert.ok(traits.length <= 6);
assert.equal(traits.some(item => /자리|이용 가능/.test(item.label)), false);
assert.deepEqual(Array.from(badges.characteristics({ staffMissing: true }, 'facility')), []);

const html = readFileSync(new URL('../care-facility.html', import.meta.url), 'utf8');
assert.ok(html.indexOf('advanced-search.js?v=20261205-facility-badges1') < html.indexOf('care-facility-badges.js?v=20261206-badge-unify1'));
assert.match(html, /care-service\.css\?v=20261206-detail-actions2/);
assert.match(html, /care-pages\.mjs\?v=20261206-staff-count1/); // SOFTM-REGRESSION 날짜:20261210 : 현재 인력 수 표시 자산 버전과 일치
const pages = readFileSync(new URL('../care-pages.mjs', import.meta.url), 'utf8');
assert.match(pages, /data-facility-badges/);
assert.match(pages, /CareFacilityBadges\?\.mount/);
const headingSource = pages.slice(pages.indexOf('function heading'), pages.indexOf('async function selectedRows'));
const commonSummarySource = pages.slice(pages.indexOf('function facilityCommonSummary'), pages.indexOf('/** SOFTM-DETAIL-COMMON-SUMMARY END'));
assert.doesNotMatch(headingSource, /data-facility-badges/);
assert.match(commonSummarySource, /hc-facility-common-head"><div class="hc-facility-badge-slot" data-facility-badges><\/div><span class="hc-facility-code">기관기호/);
assert.ok(pages.indexOf('content.innerHTML=`${facilityCommonSummary(row') < pages.indexOf("CareFacilityBadges?.mount({host:content.querySelector('[data-facility-badges]')"));
const css = readFileSync(new URL('../care-service.css', import.meta.url), 'utf8');
assert.match(css, /\.hc-facility-badge-type/);
assert.match(css, /\.hc-facility-badge-trait/);
assert.match(css, /\.hc-facility-common-head \.hc-facility-badges\{margin-top:0\}/);
assert.doesNotMatch(css, /\.hc-facility-badge-label/);

const host = { innerHTML: '' };
await badges.mount({
    host,
    row: { tn: '재가노인복지시설 주야간보호' },
    type: 'daycare',
    sourceDate: '2026-09-30'
});
assert.match(host.innerHTML, /주·야간보호/);
assert.doesNotMatch(host.innerHTML, />돌봄 유형</);
assert.doesNotMatch(host.innerHTML, />특성정보</);
assert.equal((host.innerHTML.match(/hc-facility-badges/g) || []).length, 1);
assert.equal((host.innerHTML.match(/hc-facility-badge-row/g) || []).length, 0);

console.log('care facility badges tests passed');
