/** SOFTM-FACILITY-DETAIL-MAP 날짜:20261205 : 전체 상세 네이버 지도 좌표 복원·마커·실패 대체 안내 검증 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../care-facility-map.js', import.meta.url), 'utf8');

function environment({ cachedPoint = null, geocodedPoint = null } = {}) {
  const maps = [], markers = [], events = [], values = new Map(), location = { href: '' };
  if (cachedPoint) values.set('careCoord:1', JSON.stringify(cachedPoint));
  const canvas = { hidden: false, attributes: {}, setAttribute(name, value) { this.attributes[name] = value; } };
  const status = { textContent: '' };
  const host = {
    dataset: {}, innerHTML: '',
    querySelector(selector) { return selector.includes('canvas') ? canvas : status; }
  };
  class LatLng { constructor(lat, lng) { this.lat = lat; this.lng = lng; } }
  class MapView { constructor(node, options) { maps.push({ node, options }); } }
  class Marker { constructor(options) { markers.push(options); } }
  class Point { constructor(x, y) { this.x = x; this.y = y; } }
  const service = {
    Status: { OK: 'OK' },
    geocode(_request, done) {
      if (!geocodedPoint) { done('ERROR', {}); return; }
      done('OK', { v2: { addresses: [{ y: String(geocodedPoint.lat), x: String(geocodedPoint.lng) }] } });
    }
  };
  const context = vm.createContext({
    document: { querySelector: () => null, createElement: () => ({}), head: { append() {} } },
    localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
    naver: { maps: { Map: MapView, Marker, Service: service, LatLng, Point, Event: { addListener(target, name, handler) { events.push({ target, name, handler }); } }, MapTypeId: { NORMAL: 'normal' }, Position: { RIGHT_BOTTOM: 'right-bottom' } } },
    location,
    CareDecisionSummary: { markerLines: row => [`공단 ${row.g || '평가 미확인'}등급 · 평가총점 ${Number.isFinite(row.es) ? row.es.toFixed(2) + '점' : '미공개'}`, '등록 정원 40명 · 요양보호사 5명'] },
    setTimeout: callback => callback(), console
  });
  vm.runInContext(source, context);
  return { api: context.CareFacilityMap, host, canvas, status, maps, markers, events, location, values };
}

test('저장된 기관 좌표에 검색 지도와 같은 등급색·평가점수·기관명 마커를 표시한다', async () => {
  const env = environment({ cachedPoint: { lat: 37.5, lng: 127.03 } });
  const result = await env.api.mount({ host: env.host, row: { i: '1', n: '한눈센터', a: '서울시', g: 'B', es: 86.35 }, type: 'facility' });
  assert.equal(env.maps.length, 1);
  assert.equal(env.markers.length, 1);
  assert.equal(env.markers[0].title, '한눈센터');
  assert.match(env.markers[0].icon.content, /care-named-marker/);
  assert.match(env.markers[0].icon.content, /marker-name care-label-visible care-label-context/);
  assert.match(env.markers[0].icon.content, /map-marker grade-B/);
  assert.match(env.markers[0].icon.content, /한눈센터/);
  assert.match(env.markers[0].icon.content, /공단 B등급/);
  assert.match(env.markers[0].icon.content, />86\.3</);
  assert.deepEqual({ x: env.markers[0].icon.anchor.x, y: env.markers[0].icon.anchor.y }, { x: 16, y: 29 });
  assert.deepEqual({ lat: result.point.lat, lng: result.point.lng }, { lat: 37.5, lng: 127.03 });
  assert.equal(env.host.dataset.mapReady, 'true');
  assert.match(env.status.textContent, /네이버 지도에 표시/);
});

test('평가 미확인 마커는 낮은 등급으로 만들지 않고 지도 화면과 같은 신설·미확인 기준을 쓴다', () => {
  const env = environment();
  const recent = env.api.markerIcon({ i: '2', n: '<신설센터>', d: '2024-01-01' }, 'daycare');
  const unknown = env.api.markerIcon({ i: '3', n: '미평가센터', d: '2020-01-01' }, 'daycare');
  assert.match(recent.content, /map-marker grade-U/);
  assert.match(recent.content, />신설</);
  assert.match(recent.content, /&lt;신설센터&gt;/);
  assert.match(unknown.content, />—</);
  assert.doesNotMatch(unknown.content, /grade-[A-E]/);
});

test('기관 마커를 누르면 같은 기관이 선택된 전체 지도로 이동한다', async () => {
  const env = environment({ cachedPoint: { lat: 37.5, lng: 127.03 } });
  const mapUrl = 'index.html?type=daycare&institution=1&browse=nearby';
  await env.api.mount({ host: env.host, row: { i: '1', n: '한눈센터', a: '서울시' }, type: 'daycare', mapUrl });
  assert.equal(env.markers[0].clickable, true);
  assert.equal(env.markers[0].cursor, 'pointer');
  assert.equal(env.events.length, 1);
  assert.equal(env.events[0].name, 'click');
  env.events[0].handler();
  assert.equal(env.location.href, mapUrl);
  assert.equal(env.host.dataset.mapLink, mapUrl);
  assert.match(env.canvas.attributes['aria-label'], /마커를 누르면 전체 지도/);
  assert.match(env.status.textContent, /마커를 누르면 전체 지도/);
});

test('저장 좌표가 없으면 주소를 좌표로 변환하고 실패 시 외부 지도 안내를 유지한다', async () => {
  const success = environment({ geocodedPoint: { lat: 35.18, lng: 129.07 } });
  const result = await success.api.mount({ host: success.host, row: { i: '1', n: '부산센터', a: '부산시' }, type: 'home-care' });
  assert.deepEqual({ lat: result.point.lat, lng: result.point.lng }, { lat: 35.18, lng: 129.07 });
  assert.equal(JSON.parse(success.values.get('careCoord:1')).lat, 35.18);

  const failure = environment();
  assert.equal(await failure.api.mount({ host: failure.host, row: { i: '1', n: '미확인센터', a: '주소 미확인' }, type: 'facility' }), null);
  assert.equal(failure.canvas.hidden, true);
  assert.equal(failure.host.dataset.mapError, 'true');
  assert.match(failure.status.textContent, /아래 버튼으로 네이버 지도 검색/);
});
