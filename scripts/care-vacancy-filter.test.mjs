import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import test from 'node:test';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const loader = fs.readFileSync(new URL('../nhis-static-data.js', import.meta.url), 'utf8');
const mapExperience = fs.readFileSync(new URL('../map-experience.css', import.meta.url), 'utf8');
const mapFocus = fs.readFileSync(new URL('../care-map-focus.css', import.meta.url), 'utf8');
const index = JSON.parse(gunzipSync(fs.readFileSync(new URL('../data/nhis/vacancy-index.json.gz', import.meta.url))));

test('top map-all checkbox is replaced with a vacancy search switch', () => {
  assert.doesNotMatch(html, /id="selectAll"|지도 모두 표시/);
  assert.match(html, /id="vacancyOnly"[^>]*role="switch"/);
  assert.match(html, /공단 공개자료 기준 예상 빈자리/);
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

test('map and list cards show only confirmed positive vacancy values', () => {
  assert.match(html, /function careListVacancyHtml\(row\)/);
  assert.match(html, /Number\(vacancyIndex\?\.vacant\?\.\[vacancyKey\(row\)\]\)/);
  assert.match(html, /!Number\.isFinite\(value\)\|\|value<=0/);
  assert.match(html, /\$\{careListVacancyHtml\(c\)\}/);
  assert.match(html, /title="공단 공개 정원·현원 기준이며 실제 이용 가능 여부는 기관 확인이 필요합니다\."/);
  assert.match(html, /await prepareVacancyCards\(\)/);
  assert.match(mapExperience, /\.care-result-vacancy/);
  assert.match(mapExperience, /display:inline-flex/);
  assert.match(mapExperience, /border-radius:999px/);
  assert.doesNotMatch(mapExperience, /\.care-result-vacancy[^\n]*grid-template-columns/);
  assert.doesNotMatch(html, /<small>공개 정원·현원 기준 · 기관 확인<\/small>/);
});
