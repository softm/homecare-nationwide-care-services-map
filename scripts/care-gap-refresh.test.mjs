/** SOFTM-CARE-GAP-REFRESH 날짜:20261225 : 수집 후 공급 집계 회귀검사 (API 키·실수집 불필요) */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { refreshInstitutionCounts } from './build-care-gap-map.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const snapshot = JSON.parse(await readFile(path.join(root, 'data/care-gap/regions.json'), 'utf8'));
const manifest = JSON.parse(await readFile(path.join(root, 'data/care/manifest.json'), 'utf8'));
const types = Object.keys(snapshot.meta.types).filter(type => type !== 'all');
const careDir = path.join(root, 'data/care');
const fixtureDate = manifest.facility.sourceDate === '2099-01-01' ? '2099-01-02' : '2099-01-01';

async function fixture(t) {
    const dir = await mkdtemp(path.join(tmpdir(), 'care-gap-refresh-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const copy = structuredClone(manifest);
    for (const type of types) {
        await writeFile(path.join(dir, copy[type].file), await readFile(path.join(careDir, copy[type].file)));
    }
    return { dir, copy };
}

async function rowsFor(dir, meta) {
    return JSON.parse(gunzipSync(await readFile(path.join(dir, meta.file))));
}

async function putRows(dir, meta, rows) {
    await writeFile(path.join(dir, meta.file), gzipSync(JSON.stringify(rows)));
    meta.count = rows.length;
}

const total = (collection, type) => collection.features.reduce((sum, feature) => sum + feature.properties.counts[type], 0);

test('기존 수집 자료는 기관 집계·기준일·revision까지 재생성해도 동일하다', async () => {
    assert.deepEqual(await refreshInstitutionCounts(snapshot, manifest, careDir), snapshot);
});

test('실패 로그의 시설 74곳 추가를 재현하고 기존 수요 자료와 경계를 보존한다', async t => {
    const { dir, copy } = await fixture(t);
    const rows = await rowsFor(dir, copy.facility);
    const existing = new Set(rows.map(row => String(row.i)));
    let candidate = 1;
    for (let n = 0; n < 74; n++) {
        while (existing.has(String(candidate).padStart(11, '0'))) candidate++;
        const id = String(candidate++).padStart(11, '0');
        existing.add(id);
        rows.push({ ...rows[0], i: id });
    }
    await putRows(dir, copy.facility, rows);
    for (const type of types) copy[type].sourceDate = fixtureDate;
    const refreshed = await refreshInstitutionCounts(snapshot, copy, dir);
    assert.equal(total(refreshed, 'facility'), manifest.facility.count + 74);
    assert.equal(total(refreshed, 'all'), total(snapshot, 'all') + 74);
    assert.equal(refreshed.meta.institutionDate, fixtureDate);
    assert.notEqual(refreshed.meta.revision, snapshot.meta.revision);
    assert.equal(refreshed.meta.sources.find(source => source.url === 'https://dolbomhannun.kr/data-status.html').date, fixtureDate);
    for (const key of ['populationDate', 'recognitionDate', 'boundaryDate']) assert.equal(refreshed.meta[key], snapshot.meta[key]);
    for (const [i, feature] of refreshed.features.entries()) {
        const previous = snapshot.features[i];
        const { counts, ...properties } = feature.properties;
        const { counts: oldCounts, ...oldProperties } = previous.properties;
        assert.deepEqual(properties, oldProperties);
        assert.deepEqual(feature.geometry, previous.geometry);
    }
    assert.deepEqual(await refreshInstitutionCounts(refreshed, copy, dir), refreshed);
});

test('총 기관 수가 같아도 지역 이동을 감지한다', async t => {
    const { dir, copy } = await fixture(t);
    const rows = await rowsFor(dir, copy.facility);
    const origin = rows[0];
    const target = rows.find(row => row.p !== origin.p);
    rows[0] = { ...origin, p: target.p, c: target.c, a: target.a };
    await putRows(dir, copy.facility, rows);
    const refreshed = await refreshInstitutionCounts(snapshot, copy, dir);
    assert.equal(total(refreshed, 'facility'), total(snapshot, 'facility'));
    assert.notDeepEqual(refreshed.features.map(f => f.properties.counts), snapshot.features.map(f => f.properties.counts));
    assert.notEqual(refreshed.meta.revision, snapshot.meta.revision);
});

test('지역 누락, 매니페스트 수 불일치 및 기준일 충돌은 공개 전에 실패한다', async t => {
    const { dir, copy } = await fixture(t);
    const rows = await rowsFor(dir, copy.facility);
    await putRows(dir, copy.facility, [{ ...rows[0], p: '미확인', c: '미확인' }, ...rows.slice(1)]);
    await assert.rejects(refreshInstitutionCounts(snapshot, copy, dir), /기관 지역 미연결/);
    await putRows(dir, copy.facility, rows);
    copy.facility.count++;
    await assert.rejects(refreshInstitutionCounts(snapshot, copy, dir), /facility 기관 수 불일치/);
    copy.facility.count--;
    copy.facility.sourceDate = fixtureDate;
    await assert.rejects(refreshInstitutionCounts(snapshot, copy, dir), /기관 기준일/);
});

test('생성 단계는 지도 목록 생성 이후에 실행되며 기본 검증에도 포함된다', async () => {
    const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
    const pipeline = pkg.scripts.build.split(' && ');
    const index = pipeline.indexOf('node scripts/build-care-gap-map.mjs --refresh-institutions');
    assert.ok(index > pipeline.indexOf('python3 scripts/build_nationwide_care_services.py'));
    assert.ok(index >= 0);
    assert.match(pkg.scripts.check, /scripts\/care-gap-refresh\.test\.mjs/);
    assert.match(pkg.scripts.check, /build-care-gap-map\.mjs --check/);
});
