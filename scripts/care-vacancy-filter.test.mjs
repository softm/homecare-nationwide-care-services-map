import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import test from 'node:test';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const loader = fs.readFileSync(new URL('../nhis-static-data.js', import.meta.url), 'utf8');
const mapExperience = fs.readFileSync(new URL('../map-experience.css', import.meta.url), 'utf8');
const decisionSummary = fs.readFileSync(new URL('../care-decision-summary.css', import.meta.url), 'utf8');
const mapFocus = fs.readFileSync(new URL('../care-map-focus.css', import.meta.url), 'utf8');
const index = JSON.parse(gunzipSync(fs.readFileSync(new URL('../data/nhis/vacancy-index.json.gz', import.meta.url))));

test('top map-all checkbox is replaced with a capacity headroom switch', () => {
  assert.doesNotMatch(html, /id="selectAll"|지도 모두 표시/);
  assert.match(html, /id="vacancyOnly"[^>]*role="switch"/);
  assert.match(html, /남은자리/);
  assert.match(html, /공개 정원보다 공개 현원이 적은 기관만 조회합니다/);
  assert.match(html, /이용 가능 여부는 기관에 확인/);
  assert.doesNotMatch(mapExperience, /results > \.select-tools,[^\n]+route-note/);
  assert.match(mapFocus, /:not\(#vacancyTools\):not\(#list\)/);
});

test('vacancy filtering excludes missing and zero vacancy records', () => {
  assert.match(html, /function hasPublishedVacancy\(row\)/);
  assert.match(html, /Number\(vacancyIndex\?\.vacant\?\.\[vacancyKey\(row\)\]\)>0/);
  assert.match(html, /!vacancyOnly\|\|hasPublishedVacancy\(c\)/);
  assert.equal(index.vacant['11174000422:A03'], 3);
  assert.equal(index.vacant['11174000422:G31'], undefined);
  assert.ok(Object.values(index.vacant).every(value => Number(value) > 0));
});

test('vacancy index is loaded lazily and preserved in filter URLs', () => {
  assert.match(loader, /vacancies\(\)\{return fetchGzipJson\('vacancy-index\.json\.gz'/);
  assert.match(html, /CareAdvancedSearch\.updateFilterUrl\(\{vacancy:vacancyOnly\?'1':''\}\)/);
  assert.match(html, /url\.searchParams\.set\('vacancy','1'\)/);
  assert.match(html, /params\.get\('vacancy'\)==='1'/);
});

test('map and list cards distinguish calculated headroom from actual vacancies', () => {
  assert.match(html, /function careListVacancyValue\(row\)/);
  assert.match(html, /Number\(vacancyIndex\?\.vacant\?\.\[vacancyKey\(row\)\]\)/);
  assert.match(html, /Number\.isFinite\(value\)&&value>0\?value:null/);
  assert.match(html, /vacancy:careListVacancyValue\(c\)/);
  assert.match(html, /renderReview\(c,TYPE,\{[^\n]*vacancy:careListVacancyValue\(c\),hideReview:true\}\)/);
  assert.doesNotMatch(html, /\$\{careListVacancyHtml\(c\)\}/);
  assert.match(html, /await prepareVacancyCards\(\)/);
  assert.match(decisionSummary, /\.care-decision-vacancy/);
  assert.match(decisionSummary, /\.care-decision-capacity/);
  assert.match(fs.readFileSync(new URL('../care-decision-summary.js', import.meta.url), 'utf8'), /남은자리[\s\S]*이용 가능 여부는 기관 확인/);
  assert.doesNotMatch(mapExperience, /\.care-result-vacancy/);
});

test('Hyomyeong public figures keep occupants, headroom, and staff totals separate', () => {
  const detail = JSON.parse(gunzipSync(fs.readFileSync(new URL('../data/nhis/details/24/24119001267.json.gz', import.meta.url))));
  const current = Number(detail.capacity.current.male) + Number(detail.capacity.current.female);
  const headroom = Number(detail.capacity.capacity) - current;
  const staffTotal = Object.values(detail.staff).reduce((sum, value) => sum + (Number(value) || 0), 0);
  assert.deepEqual({ capacity: detail.capacity.capacity, current, male: detail.capacity.current.male, female: detail.capacity.current.female, headroom, staffTotal }, { capacity: 33, current: 25, male: 11, female: 14, headroom: 8, staffTotal: 11 });
  const pages = fs.readFileSync(new URL('../care-pages.mjs', import.meta.url), 'utf8');
  assert.match(pages, /종사자 수[\s\S]*공단 인력현황 종사자 합계/);
  assert.match(pages, /남은자리[\s\S]*이용 가능 여부는 기관 확인/);
});
// SOFTM-REMAINING-SLOTS 날짜:20261206 : 공개자료의 남은자리 명칭과 최신 자산을 화면 전반에서 일치
