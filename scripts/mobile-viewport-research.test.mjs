/** SOFTM-VIEWPORT-RESEARCH START 날짜:20260909 : 짧은 광고 목록과 내부 이동 직후 사용자 확대의 누락·중복을 회귀 검사 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import '../map-experience.js';
function setup() {
    let job, searches = 0, preparations = 0, enabled = true; const reasons = [];
    const clock = { setTimeout(fn) { job = fn; return 1; }, clearTimeout() { job = null; } };
    const controller = CareMapExperience.createZoomResearch({ enabled: () => enabled, prepare: reason => { preparations++; reasons.push(`prepare:${reason}`); }, search: reason => { searches++; reasons.push(`search:${reason}`); } }, clock);
    return { controller, flush() { const fn = job; job = null; fn?.(); }, counts: () => ({ searches, preparations, reasons }), disable() { enabled = false; } };
}
test('내부 확대에는 검색하지 않고 바로 뒤 사용자 확대는 대기 중이어도 조회한다', () => {
    const s = setup(); s.controller.zoom(); s.flush(); assert.equal(s.counts().searches, 0);
    s.controller.gesture(); s.controller.zoom(); assert.equal(s.controller.pending(), true);
    s.controller.idle(); s.flush(); assert.equal(s.counts().searches, 1); assert.equal(s.controller.pending(), false);
});
test('연속 확대와 idle은 마지막 범위 한 번만 조회하고 취소·담은 기관 전환은 중단한다', () => {
    const s = setup(); s.controller.gesture();
    for (let i = 0; i < 5; i++) { s.controller.zoom(); s.controller.idle(); }
    s.flush(); assert.equal(s.counts().searches, 1);
    s.controller.zoom(); s.controller.cancel(); s.flush(); assert.equal(s.counts().searches, 1);
    s.controller.gesture(); s.controller.zoom(); s.disable(); s.flush(); assert.equal(s.counts().searches, 1);
});
test('핀치 중 dragstart가 섞여도 확대 의도를 보존해 마지막 영역을 조회한다', () => {
    const s = setup(); s.controller.gesture(); s.controller.drag(); s.controller.zoom();
    s.controller.idle(); s.flush(); assert.equal(s.counts().searches, 1);
});
test('이 지역 재검색은 사용자 줌 없이 즉시 실행하고 예약된 조회를 대체한다', () => {
    const s = setup(); s.controller.research(); assert.equal(s.counts().searches, 1); assert.deepEqual(s.counts().reasons,['prepare:manual','search:manual']);
    s.controller.gesture(); s.controller.zoom(); s.controller.research(); s.flush(); assert.equal(s.counts().searches, 2);
});
test('자동 확대 조회와 명시적인 이 지역 재검색 사유를 구분한다',()=>{const s=setup();s.controller.gesture();s.controller.zoom();s.flush();assert.deepEqual(s.counts().reasons,['prepare:zoom','prepare:zoom','search:zoom']);}); // SOFTM-REGION-SCOPE 날짜:20261128 : 지역 조건을 해제할 수 있는 명시 재검색을 자동 확대와 구분
test('검색어를 비운 명시 조회는 지도 이동 대기를 해제하고 같은 요청으로 목록까지 갱신한다',()=>{
    const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
    assert.match(html,/if\(explicit&&empty&&mapReady\)\{[\s\S]*?clearTimeout\(refreshTimer\);skipIdleUntil=0;[\s\S]*?const query=beginCareQuery\(\);outcome=await refreshFromMap\(query,\{force:true\}\)/);
    assert.match(html,/async function refreshFromMap\(query,\{force=false\}=\{\}\)/);
    assert.match(html,/\(!force&&Date\.now\(\)<skipIdleUntil\)/);
    assert.match(html,/areaRows=rankedCandidates\.slice\(\);careMatchRows=areaRows\.slice\(\);resultCount=areaRows\.length;selected=new Set\(areaRows\.map\(c=>c\.i\)\);\s*await renderList\(query\)/);
    assert.match(html,/await renderList\(query\);if\(!query\.current\(\)\)return \{cancelled:true\}/);
}); // SOFTM-SEARCH-CLEAR-LIST 날짜:20261205 : 검색어 초기화 뒤 마커만 바뀌고 목록이 남는 회귀를 차단
test('행정구역 조회는 자동 화면 조회를 막고 명시 재검색에서만 외곽선과 범위 잠금을 해제한다',()=>{
    const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
    assert.match(html,/careRegionSearchScope\)\{hideLoading\(\);setStatus/);
    assert.match(html,/reason==='manual'\)\{clearRegionSearchScope\(\);CareRegionEntry\.markManual\('viewport'\)\}/);
    assert.match(html,/activateRegionSearchScope\(province,city\);fitRegionSearchScope\(scope\)/);
    assert.match(html,/shouldTightenRegionFit\(box,map\.getBounds\(\)\)[\s\S]*map\.setZoom\(map\.getZoom\(\)\+1\)/);
    assert.match(html,/loadMarkers\(filtered,\{fit:false,regionText:`지역 조건 · \$\{scope\.label\}`/);
    assert.match(html,/region-outlines\.js\?v=20261128-region-scope1/);
    assert.match(html,/new window\.naver\.maps\.Polygon\(\{map,paths:\[points\],fillColor:'#00c8ff',fillOpacity:\.14/);
    assert.match(html,/strokeColor:'#071a2d',strokeOpacity:\.78,strokeWeight:11/);
    assert.match(html,/strokeColor:'#ffffff',strokeOpacity:\.98,strokeWeight:7/);
    assert.match(html,/strokeColor:'#00d9ff',strokeOpacity:1,strokeWeight:3/);
});
for (const name of ['index.html']) {
    test(`${name}: 1~5건은 끝에 한 광고, 6·12·18건은 기존 슬롯 유지`, () => {
        const html = fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
        const start = html.indexOf('function listAdHtml('), end = html.indexOf('/** SOFTM-LIST-AD-RESTORE END */', start);
        const config = { placements: { listNative: true, listAfter: 6, listRepeat: 6 }, kakao: { list: { unit: 'unit', width: 320, height: 100 } } };
        let mode = 'hybrid';
        const context = { AD_CONFIG: config, careAdConfig: () => config, careAdMode: () => mode, adMode: () => mode, configuredListAds: () => [config.kakao.list], kakaoIns: () => 'KAKAO', esc: x => x, activeDirectAd: () => ({}), directAds: () => [{}], directAdHtml: () => 'DIRECT', page: 1 };
        context.CareListMode = { isList: () => false }; // SOFTM-LIST-ANCHOR-ADS 날짜:20260930 : 기존 지도 지면 회귀는 목록모드와 구분된 상태로 검사
        vm.createContext(context); vm.runInContext(html.slice(start, end), context);
        for (const total of [1, 2, 3, 4, 5, 6, 12, 18]) {
            const slots = Array.from({ length: total }, (_, i) => context.listAdHtml(i, total)).map((ad, i) => ad ? i + 1 : 0).filter(Boolean);
            assert.deepEqual(slots, total < 6 ? [total] : Array.from({ length: Math.floor(total / 6) }, (_, i) => (i + 1) * 6));
        }
        mode = 'off'; assert.equal(context.listAdHtml(2, 3), '');
        mode = 'kakao'; assert.equal(context.listAdHtml(11, 12), '');
        mode = 'direct'; assert.equal(context.listAdHtml(2, 3), 'DIRECT');
    });
}
/** SOFTM-VIEWPORT-RESEARCH END */
/** SOFTM-SHORT-LIST-AD START 날짜:20260909 : 이미 표시된 광고와 교체된 이전 목록을 건드리지 않고 미노출 슬롯만 대체 */
test('광고 미노출만 제휴 배너로 대체하고 표시 광고·이전 목록은 유지한다', () => {
    const code = fs.readFileSync(new URL('../map-experience.js', import.meta.url), 'utf8');
    const jobs = [], context = { root: { setTimeout(fn) { jobs.push(fn); } } };
    vm.createContext(context); vm.runInContext(code.slice(code.indexOf('    function ensureListAdFallback'), code.indexOf('    function createZoomResearch')), context);
    const empty = { isConnected: true, querySelector: () => null, innerHTML: 'empty' };
    const shown = { isConnected: true, querySelector: () => ({}), innerHTML: 'ad' };
    const detached = { isConnected: false, querySelector: () => null, innerHTML: 'old' };
    context.ensureListAdFallback({ querySelectorAll: () => [empty, shown, detached] }, () => 'partner');
    jobs.forEach(fn => fn());
    assert.deepEqual([empty.innerHTML, shown.innerHTML, detached.innerHTML], ['partner', 'ad', 'old']);
});
/** SOFTM-AD-DEDUP START 날짜:20261007 : 반복 지면 미노출 시 제휴 두 장과 정상 광고 삭제를 함께 방지 */
test('인접한 제휴 배너가 있으면 미노출 슬롯만 제거한다', () => {
    const code = fs.readFileSync(new URL('../map-experience.js', import.meta.url), 'utf8');
    const jobs = [], context = { root: { setTimeout(fn) { jobs.push(fn); } } };
    vm.createContext(context); vm.runInContext(code.slice(code.indexOf('    function ensureListAdFallback'), code.indexOf('    function createZoomResearch')), context);
    const partner = { matches: () => true };
    const empty = { isConnected: true, previousElementSibling: partner, querySelector: () => null, remove() { this.removed = true; } };
    const shown = { isConnected: true, previousElementSibling: partner, querySelector: () => ({}), remove() { this.removed = true; } };
    context.ensureListAdFallback({ querySelectorAll: () => [empty, shown] }, () => { throw new Error('중복 제휴 생성'); });
    jobs.forEach(fn => fn());
    assert.equal(empty.removed, true);
    assert.equal(shown.removed, undefined);
});
/** SOFTM-AD-DEDUP END */
/** SOFTM-SHORT-LIST-AD END */
/** SOFTM-SEARCH-LIST-SCROLL START 날짜:20260910 : 빠른 끝 스크롤과 광고 간격에서도 가시 기관 강조가 남는지 회귀 검사 */
function searchListPicker() {
    const code = fs.readFileSync(new URL('../map-experience.js', import.meta.url), 'utf8');
    const start = code.indexOf('    function pickSearchScrollRow');
    const end = code.indexOf('    /** SOFTM-SEARCH-LIST-SCROLL END */', start);
    const context = {};
    vm.createContext(context);
    vm.runInContext(code.slice(start, end), context);
    return context.pickSearchScrollRow;
}
const fakeRow = (name, top, bottom) => ({ name, getBoundingClientRect: () => ({ top, bottom }) });
test('기관 목록을 광고 뒤 맨 끝으로 한 번에 내려도 마지막으로 보이는 기관을 강조한다', () => {
    const pick = searchListPicker();
    const rows = [fakeRow('첫 기관', -10, 210), fakeRow('둘째 기관', 210, 431), fakeRow('마지막 기관', 431, 631)];
    const row = pick(rows, { top: 589, bottom: 786 }, { scrollTop: 599, clientHeight: 197, scrollHeight: 796 });
    assert.equal(row.name, '마지막 기관');
    const fractionalEnd = pick(rows, { top: 589, bottom: 786 }, { scrollTop: 597.5, clientHeight: 197, scrollHeight: 796 });
    assert.equal(fractionalEnd.name, '마지막 기관');
});
test('기관 목록의 일반 스크롤과 맨 위에서는 현재 기준선 기관과 첫 기관을 선택한다', () => {
    const pick = searchListPicker();
    const rows = [fakeRow('첫 기관', 100, 250), fakeRow('둘째 기관', 250, 400), fakeRow('셋째 기관', 400, 550)];
    assert.equal(pick(rows, { top: 200, bottom: 500 }, { scrollTop: 120, clientHeight: 300, scrollHeight: 900 }).name, '둘째 기관');
    assert.equal(pick(rows, { top: 100, bottom: 500 }, { scrollTop: 0, clientHeight: 400, scrollHeight: 900 }).name, '첫 기관');
});
test('기관이 보이지 않는 중간 광고 구간에서는 이전 강조를 바꾸지 않는다', () => {
    const pick = searchListPicker();
    const rows = [fakeRow('위 기관', 10, 90), fakeRow('아래 기관', 510, 650)];
    assert.equal(pick(rows, { top: 200, bottom: 500 }, { scrollTop: 300, clientHeight: 300, scrollHeight: 1000 }), null);
});
/** SOFTM-SEARCH-LIST-SCROLL END */

/** SOFTM-MOBILE-CAROUSEL START 날짜:20261004 : 가로 스크롤의 중앙 기관·광고·끝 카드 선택을 검증 */
test('가로 목록은 세로 위치가 0이어도 가장 넓게 보이는 기관을 선택한다', () => {
    const pick = searchListPicker();
    const card = (name, left, right) => ({ name, getBoundingClientRect: () => ({ left, right, top: 0, bottom: 200 }) });
    const rows = [card('첫 기관', -300, 20), card('둘째 기관', 30, 350), card('셋째 기관', 360, 680)];
    assert.equal(pick(rows, { left: 0, right: 390 }, { scrollTop: 0, scrollLeft: 330 }, true).name, '둘째 기관');
    assert.equal(pick([card('앞 기관', -350, -30), card('뒤 기관', 400, 720)], { left: 0, right: 390 }, { scrollLeft: 500 }, true), null);
    assert.equal(pick([card('앞 기관', -300, 20), card('마지막 기관', 30, 350)], { left: 0, right: 390 }, { scrollLeft: 900 }, true).name, '마지막 기관');
});
/** SOFTM-MOBILE-CAROUSEL END */
