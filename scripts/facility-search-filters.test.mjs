import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import test from 'node:test';

import '../advanced-search.js';

const api = globalThis.CareAdvancedSearch;
const index = JSON.parse(gunzipSync(fs.readFileSync(new URL('../data/nhis/facility-filter-index.json.gz', import.meta.url))));
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('요양시설 상세검색 인덱스는 공개 상세자료의 실제 조건만 제공한다', () => {
  // Live collection changes counts. The --check step compares the entire
  // index with current source documents; here verify its schema and totals.
  const features = [
    'facility-waitlist', 'facility-male-majority', 'facility-female-majority',
    'program-cognitive-function', 'program-cognitive-stimulation',
    'program-reality-orientation', 'program-exercise-assistance',
    'program-exercise-therapy', 'program-music', 'program-family',
    'facility-dining-wash',
  ];
  assert.deepEqual(index.features, features);
  assert.deepEqual(Object.keys(index.totals).sort(), [...features].sort());
  assert.equal(index.recordCount, Object.keys(index.records).length);
  const facilityRows = JSON.parse(gunzipSync(fs.readFileSync(new URL('../data/care/facility.json.gz', import.meta.url))));
  const institutionIds = new Set(facilityRows.map(row => String(row.i)));
  for (const [id, mask] of Object.entries(index.records)) {
    assert.ok(institutionIds.has(id), `unknown institution: ${id}`);
    assert.ok(Number.isInteger(mask) && mask > 0 && mask < (1 << features.length), id);
  }
  for (const key of ['genderCurrent', 'waitlist', 'programs']) {
    const count = index.coverage[key] ?? 0;
    assert.ok(Number.isInteger(count) && count >= 0 && count <= institutionIds.size, key);
  }
  for (const [key, total] of Object.entries(index.totals)) {
    const bit = 1 << index.features.indexOf(key);
    assert.equal(Object.values(index.records).filter(mask => mask & bit).length, total, key);
  }
});

test('평가영역·인력·정원 조건은 누락을 합격으로 바꾸지 않는다', () => {
  const model = api.createMatcher({ features: [], records: {} }, 'facility', index);
  const row = { i: 'fixture', z: 30, rn: 1, na: 0, pt: 1, ot: 0, ev: { operation2025: 80, respect2025: 79.99, service2025: 90, result2025: 88 } };
  assert.equal(model.hasFeature(row, 'facility-quality-operation'), true);
  assert.equal(model.hasFeature(row, 'facility-quality-respect'), false);
  assert.equal(model.hasFeature(row, 'facility-staff-nursing'), true);
  assert.equal(model.hasFeature({ ...row, staffMissing: true }, 'facility-staff-nursing'), false);
  assert.equal(model.hasFeature(row, 'facility-size-small'), true);
  assert.equal(model.hasFeature({ ...row, z: 31 }, 'facility-size-medium'), true);
  assert.equal(model.hasFeature({ ...row, z: 100 }, 'facility-size-large'), true);
  assert.equal(model.hasFeature({ i: 'missing', ev: {} }, 'facility-quality-operation'), false);
});

test('품질·인력은 선택조건 모두, 프로그램·규모는 하나 이상을 적용한다', () => {
  const facts = {
    features: ['program-cognitive-function', 'program-music'],
    records: { cognitive: 1, music: 2, both: 3 },
  };
  const model = api.createMatcher({ features: [], records: {} }, 'facility', facts);
  const base = { z: 20, rn: 1, na: 0, pt: 0, ot: 0, ev: { operation2025: 90, respect2025: 70 } };
  let state = { ...api.emptyState(), features: ['facility-quality-operation', 'facility-quality-respect'] };
  assert.equal(model.matches({ ...base, i: 'both' }, state), false);
  assert.equal(model.matches({ ...base, i: 'both', ev: { operation2025: 90, respect2025: 85 } }, state), true);
  state = { ...api.emptyState(), features: ['program-cognitive-function', 'program-music'] };
  assert.deepEqual(['cognitive', 'music', 'both', 'none'].filter(i => model.matches({ ...base, i }, state)), ['cognitive', 'music', 'both']);
  state = { ...api.emptyState(), features: ['facility-size-small', 'facility-size-large'] };
  assert.equal(model.matches({ ...base, i: 'none', z: 20 }, state), true);
  assert.equal(model.matches({ ...base, i: 'none', z: 50 }, state), false);
});

test('요양시설에만 근거가 있는 조건을 노출하고 공유 링크로 복원한다', () => {
  const groups = api.groupsFor('facility');
  for (const id of ['facility-quality', 'facility-staff', 'facility-programs', 'facility-size', 'facility-waiting', 'facility-gender', 'facility-living']) {
    assert.ok(groups.some(group => group.id === id), id);
  }
  assert.equal(api.groupsFor('daycare').some(group => group.id.startsWith('facility-')), false);
  const params = new URLSearchParams();
  const state = { ...api.emptyState(), features: ['facility-quality-operation', 'facility-waitlist', 'program-music'] };
  api.writeState(params, state);
  assert.deepEqual(api.readState(params, 'facility'), state);
  assert.deepEqual(api.readState(params, 'daycare').features, []);
  assert.doesNotMatch(JSON.stringify(groups), /파트너 시설|요양보호사 충분|1인실이 있는 시설|방문간호가 가능한 시설/);
});

test('배포 화면은 새 요양시설 조건 인덱스를 지연 로드한다', () => {
  const source = fs.readFileSync(new URL('../advanced-search.js', import.meta.url), 'utf8');
  assert.match(source, /facility-filter-index\.json\.gz/);
  assert.match(source, /type === 'facility' \? loadFacilityIndex\(\)/);
  assert.match(source, /facility-quality-operation/);
  assert.match(source, /공단 공개 프로그램명/);
  assert.match(html, /advanced-search\.js\?v=20261205-facility-filters1/);
  assert.match(html, /advanced-search\.css\?v=20261205-facility-filters1/);
});
