/** SOFTM-LOCATION-TEST START 날짜:20260905 : 모바일 권한·시간 초과·재시도·늦은 위치 응답을 실제 지도 연결과 함께 검사 */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import '../care-location.js';
import '../map-experience.js';
const api = globalThis.CareLocation;
const point = { lat: 37.48, lng: 126.86 };
function device(outcomes) {
    const calls = [];
    return { calls, isSecureContext: true, navigator: { geolocation: { getCurrentPosition(success, error, options) {
        calls.push(options); const next = outcomes.shift();
        if (typeof next === 'function') next(success, error);
        else if (next?.code) error(next);
        else success({ coords: { latitude: next.lat, longitude: next.lng } });
    } } } };
}
test('일반 정확도로 먼저 확인하고 응답 지연·신호 오류일 때 한 번만 다시 요청', async () => {
    const fast = device([point]); assert.deepEqual(await api.requestPosition(fast), point);
    assert.equal(fast.calls.length, 1); assert.equal(fast.calls[0].enableHighAccuracy, false);
    for (const code of [2, 3]) {
        const env = device([{ code }, point]); assert.deepEqual(await api.requestPosition(env), point);
        assert.equal(env.calls.length, 2); assert.equal(env.calls[1].enableHighAccuracy, true);
        assert.deepEqual(env.calls.map(call => call.timeout), [5000, 10000]);
        assert.deepEqual(env.calls.map(call => call.maximumAge), [60000, 0]);
    }
});
test('권한 거절은 반복 요청하지 않으며 최종 지연·신호 실패와 구분', async () => {
    for (const [code, reason, count] of [[1, 'denied', 1], [2, 'unavailable', 2], [3, 'timeout', 2]]) {
        const env = device([{ code }, { code }]);
        await assert.rejects(api.requestPosition(env), error => error.reason === reason);
        assert.equal(env.calls.length, count);
        assert.equal(api.info({ code }).reason, reason);
        if (code !== 1) assert.doesNotMatch(api.info({ code }).title, /권한|차단/);
    }
});
test('HTTPS·브라우저 미지원·화면 정책 차단은 GPS 요청 전에 구분', async () => {
    const insecure = device([point]); insecure.isSecureContext = false;
    await assert.rejects(api.requestPosition(insecure), error => error.reason === 'insecure'); assert.equal(insecure.calls.length, 0);
    await assert.rejects(api.requestPosition({}), error => error.reason === 'unsupported');
    const policy = device([point]); policy.document = { permissionsPolicy: { allowsFeature: () => false } };
    await assert.rejects(api.requestPosition(policy), error => error.reason === 'policy'); assert.equal(policy.calls.length, 0);
});
test('취소한 검색은 후속 위치 요청을 시작하지 않음', async () => {
    const env = device([{ code: 3 }]);
    await assert.rejects(api.requestPosition(env, { isCurrent: () => false }), error => error.reason === 'timeout');
    assert.equal(env.calls.length, 1);
});
/** SOFTM-LOCATION-WEBVIEW START 날짜:20261206 : WebView의 prompt·권한 조회 미지원도 실제 저정밀 위치 성공 여부로 판단 */
test('첫 화면 위치 확인은 저정밀 실패 뒤 짧은 정밀 재시도로 공급자 준비 지연을 복구한다', async () => {
    const granted=device([{code:3},point]);granted.navigator.permissions={query:async()=>({state:'granted'})};
    assert.deepEqual(await api.requestPosition(granted,{quick:true}),point);
    assert.deepEqual(granted.calls,[
        {enableHighAccuracy:false,timeout:5000,maximumAge:300000},
        {enableHighAccuracy:true,timeout:7000,maximumAge:0}
    ]);
    const prompt=device([point]);prompt.navigator.permissions={query:async()=>({state:'prompt'})};
    assert.deepEqual(await api.requestPosition(prompt,{quick:true}),point);assert.equal(prompt.calls.length,1);
    const unsupported=device([point]);
    assert.deepEqual(await api.requestPosition(unsupported,{quick:true}),point);assert.equal(unsupported.calls.length,1);
    const denied=device([point]);denied.navigator.permissions={query:async()=>({state:'denied'})};
    await assert.rejects(api.requestPosition(denied,{quick:true}),error=>error.reason==='denied');assert.equal(denied.calls.length,0);
});
test('사용자가 직접 요청하면 저정밀 5초와 고정밀 10초 안에서 끝낸다', async () => {
    const env=device([{code:3},{code:3}]);env.navigator.permissions={query:async()=>({state:'granted'})};
    await assert.rejects(api.requestPosition(env),error=>error.reason==='timeout');
    assert.deepEqual(env.calls.map(call=>[call.enableHighAccuracy,call.timeout,call.maximumAge]),[[false,5000,60000],[true,10000,0]]);
});
test('지도와 맞춤찾기는 단축된 위치 확인 자산을 함께 불러온다', () => {
    for (const file of ['index.html','care-analysis.html']) {
        const source=readFileSync(new URL('../'+file,import.meta.url),'utf8');
        assert.match(source,/care-location\.js\?v=20261214-retry1/);
        assert.doesNotMatch(source,/care-location\.js\?v=20261202-permission1/);
    }
});
/** SOFTM-LOCATION-WEBVIEW END */
/** SOFTM-LOCATION-NO-SCROLL START 날짜:20260914 : 모바일 권한 안내가 모든 기기 카드를 쌓아 내부 스크롤로 돌아가지 않도록 검사 */
test('위치 권한 안내는 기기별 한 경로만 표시하고 모달 내부 스크롤을 사용하지 않음', () => {
    const source = readFileSync(new URL('../care-location.js', import.meta.url), 'utf8');
    const styles = readFileSync(new URL('../map-experience.css', import.meta.url), 'utf8');
    assert.match(source, /dataset\.locationHelpTab/);
    assert.match(source, /hidden = !active/);
    assert.match(styles, /dialog\.care-location-notice \{[^}]*overflow:hidden/);
    assert.doesNotMatch(styles, /dialog\.care-location-notice \{[^}]*overflow:auto/);
});
/** SOFTM-LOCATION-NO-SCROLL END */
test('방문 출발지 취소와 다시 시도 시 오류·이전 위치를 남기지 않음', async () => {
    let rejectPosition;
    const env = device([(success, error) => { rejectPosition = error; }, point]);
    const origin = globalThis.CareMapExperience.createOrigin({ locate: options => api.requestPosition(env, options), describe: async () => '확인한 출발지' });
    const pending = origin.locate(); origin.cancel(); rejectPosition({ code: 3 }); await pending;
    assert.equal(env.calls.length, 1); assert.equal(origin.state().origin, null);
    await origin.locate(); assert.equal(origin.state().phase, 'ready');
    assert.deepEqual(origin.state().origin.point, point); assert.equal(origin.state().reason, '');
});
test('두 지도가 공용 위치 요청을 연결하고 실패 후 버튼·지도·재시도를 복구', async () => {
    for (const filename of ['index.html']) {
        const source = readFileSync(new URL('../' + filename, import.meta.url), 'utf8');
        assert.match(source, /care-location\.js\?v=/); assert.doesNotMatch(source, /navigator\.geolocation\.getCurrentPosition/);
        const start = source.indexOf('async function useCurrentLocation(');
        const code = source.slice(start, source.indexOf('/** SOFTM-LOCATION END */', start));
        for (const stale of [false, true]) {
            let notice = null, loading = false, resolveRequest;
            const button = { disabled: false, classList: { add() {}, remove() {} }, setAttribute() {}, removeAttribute() {} };
            const context = { mapReady: true, $: () => button, console,
                beginCareQuery: () => ({ current: () => !stale }), beginDaycareSearch: () => ({ isCurrent: () => !stale }),
                CareMapExperience: { isBasketMap: () => false },
                CareLocation: { info: api.info, hideNotice() {}, showNotice(error, retry) { notice = { error, retry }; }, request: () => new Promise((resolve, reject) => { resolveRequest = reject; }) },
                showLoading() { loading = true; }, hideLoading() { loading = false; }, showMapProgress() { loading = true; }, hideMapProgress() { loading = false; }, setStatus() {}, setMapStatus() {}
            };
            vm.createContext(context); vm.runInContext(code, context);
            const pending = context.useCurrentLocation(false); assert.equal(button.disabled, true);
            resolveRequest(Object.assign(new Error('timeout'), { reason: 'timeout' })); await pending;
            assert.equal(button.disabled, false);
            if (stale) assert.equal(notice, null);
            else { assert.equal(loading, false); assert.equal(notice.error.reason, 'timeout'); assert.equal(typeof notice.retry, 'function'); }
        }
    }
});
test('통합 지도 현재 위치 성공은 해당 좌표와 주변 조회를 유지하고 전국 범위로 맞추지 않음', async () => {
    const source = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const start = source.indexOf('async function useCurrentLocation('), baseStart = source.indexOf('function setBase(');
    const code = source.slice(baseStart, source.indexOf('\n', baseStart)) + '\n' + source.slice(start, source.indexOf('/** SOFTM-LOCATION END */', start));
    let searched = 0, requested = 0, fitted = 0, centered = null, zoom = null;
    const button = { disabled: false, setAttribute() {}, removeAttribute() {} };
    class LatLng { constructor(lat, lng) { this.lat = lat; this.lng = lng; } }
    const context = { mapReady: true, DATA: [], baseMarker: null, skipIdleUntil: 0, $: () => button,
        initialLocationViewport: null, refreshTimer: null, careViewportKey: () => 'national', clearTimeout() {}, // SOFTM-LOCATION-PREVIEW 날짜:20260913 : 첫 화면 조회 보류를 포함해 위치 성공 경로를 회귀검사
        CareLocation: { request: async options => { requested++; assert.equal(options.isCurrent(), true);assert.equal(options.quick,true); return point; }, hideNotice() {} },
        beginCareQuery: () => ({ current: () => true }), hideLoading() {}, showLoading() {}, setStatus() {}, cachedCoord() {}, hav() {},
        window: { naver: { maps: { LatLng, Point: class {}, Marker: class {} } } },
        map: { setCenter(value) { centered = value; }, setZoom(value) { zoom = value; }, fitBounds() { fitted++; } },
        setTimeout(callback) { callback(); }, async refreshFromMap(query) { assert.equal(query.current(), true); searched++; }
    };
    vm.createContext(context); vm.runInContext(code, context); await context.useCurrentLocation(true);
    assert.equal(requested, 1); assert.deepEqual({ lat: centered.lat, lng: centered.lng }, point); assert.equal(zoom, 14);
    assert.equal(searched, 1); assert.equal(fitted, 0); assert.equal(button.disabled, false);
});
/** SOFTM-LOCATION-TEST END */

/** SOFTM-LOCATION-STARTUP START 날짜:20260924 : 진입 경로와 무관한 권한 요청·중복 방지·재시도 회귀 검사 */
function startupDevice(state, queryFails = false) {
    let calls = 0, resolve, reject;
    const context = { navigator: { permissions: { query: async () => {
        if (queryFails) throw new Error('unsupported');
        return { state };
    } }, geolocation: { getCurrentPosition(success, failure) { calls++; resolve = success; reject = failure; } } }, isSecureContext: true };
    vm.createContext(context);
    vm.runInContext(readFileSync(new URL('../care-location.js', import.meta.url), 'utf8'), context);
    return { api: context.CareLocation, calls: () => calls, succeed: () => resolve({ coords: { latitude: point.lat, longitude: point.lng } }), deny: () => reject({ code: 1 }) };
}
test('미결정 권한은 페이지 진입 시 요청하며 동시 지도 요청은 하나로 합침', async () => {
    const env = startupDevice('prompt');
    const initial = env.api.requestInitialPermission();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(env.calls(), 1);
    const map = env.api.request();
    assert.equal(env.calls(), 1);
    env.succeed();
    assert.equal((await initial).lat, point.lat);
    assert.equal((await map).lng, point.lng);
});
test('허용·차단 상태는 초기 권한 요청을 추가하지 않음', async () => {
    for (const state of ['granted', 'denied']) {
        const env = startupDevice(state);
        assert.equal(await env.api.requestInitialPermission(), null);
        assert.equal(env.calls(), 0);
    }
});
test('권한 조회 미지원도 위치 요청으로 대체하고 거절 후 수동 재시도 가능', async () => {
    const env = startupDevice(undefined, true);
    const initial = env.api.requestInitialPermission();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(env.calls(), 1);
    env.deny(); await assert.rejects(initial, error => error.reason === 'denied');
    const retry = env.api.request(); assert.equal(env.calls(), 2);
    env.succeed(); await retry;
});
test('모든 첫 진입은 권한을 자동 요청하지 않고 명시적 위치 버튼을 기다림', () => { // SOFTM-LOCATION-EXPLICIT 날짜:20261126 : 예고 없는 권한 팝업을 제거
    for (const file of ['index.html']) {
        const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
        assert.match(source, /<script defer src="care-location-startup.js\?v=/);
    }
    const source = readFileSync(new URL('../care-location-startup.js', import.meta.url), 'utf8');
    /** SOFTM-LOCATION-EXPLICIT START 날짜:20261126 : 목록·지도 모두 사용자 행동 전에 권한 요청을 시작하지 않음 */
    for (const mode of [undefined, 'map', 'list']) {
        let requests = 0;
        const window = { CareLocation: { requestInitialPermission() { requests++; return Promise.resolve(point); } } };
        if (mode) window.CareListMode = { isList: () => mode === 'list' };
        vm.runInNewContext(source, { window });
        assert.equal(requests, 0);
    }
    /** SOFTM-LOCATION-EXPLICIT END */
    assert.doesNotMatch(source, /setCenter|setZoom|useCurrentLocation|location\.search/);
});
/** SOFTM-LOCATION-STARTUP END */

/** SOFTM-MAP-ENTRY-LOCATION START 날짜:20260930 : 목록에서 지도로 넘긴 위치 요청의 재시도와 모든 소비자가 취소된 요청의 종료를 구분 */
function sharedRequestDevice(outcomes) {
    const context = device(outcomes);
    vm.createContext(context);
    vm.runInContext(readFileSync(new URL('../care-location.js', import.meta.url), 'utf8'), context);
    return { api: context.CareLocation, calls: context.calls };
}
test('목록 요청 취소 뒤 활성 지도 요청이 공유하면 지연·신호 오류를 고정밀로 재시도한다', async () => {
    for (const code of [2, 3]) {
        let fail, listCurrent = true;
        const env = sharedRequestDevice([(success, failure) => { fail = failure; }, point]);
        const list = env.api.request({ isCurrent: () => listCurrent });
        listCurrent = false;
        const map = env.api.request({ isCurrent: () => true });
        assert.equal(list, map);
        fail({ code });
        assert.equal((await map).lat, point.lat);
        assert.equal(env.calls.length, 2);
        assert.equal(env.calls[0].enableHighAccuracy, false);
        assert.equal(env.calls[1].enableHighAccuracy, true);
    }
});
test('공유한 목록·지도 요청이 모두 취소되면 지연·신호 오류를 재시도하지 않는다', async () => {
    for (const code of [2, 3]) {
        let fail, listCurrent = true, mapCurrent = true;
        const env = sharedRequestDevice([(success, failure) => { fail = failure; }]);
        const list = env.api.request({ isCurrent: () => listCurrent });
        const map = env.api.request({ isCurrent: () => mapCurrent });
        assert.equal(list, map);
        listCurrent = false; mapCurrent = false;
        const rejected = assert.rejects(map, error => error.reason === (code === 2 ? 'unavailable' : 'timeout'));
        fail({ code }); await rejected;
        assert.equal(env.calls.length, 1);
    }
});
test('공유 요청에 취소 조건을 지정하지 않은 소비자는 활성 상태로 유지한다', async () => {
    let fail;
    const env = sharedRequestDevice([(success, failure) => { fail = failure; }, point]);
    const cancelled = env.api.request({ isCurrent: () => false });
    const active = env.api.request();
    assert.equal(cancelled, active);
    fail({ code: 3 });
    assert.equal((await active).lng, point.lng);
    assert.equal(env.calls.length, 2);
});
test('완료·실패한 요청의 활성 소비자는 다음 취소 요청의 재시도를 되살리지 않는다', async () => {
    for (const firstOutcome of [point, { code: 1 }]) {
        let fail;
        const env = sharedRequestDevice([firstOutcome, (success, failure) => { fail = failure; }]);
        const first = env.api.request();
        if (firstOutcome.code) await assert.rejects(first, error => error.reason === 'denied');
        else await first;
        const next = env.api.request({ isCurrent: () => false });
        assert.notEqual(next, first);
        const rejected = assert.rejects(next, error => error.reason === 'timeout');
        fail({ code: 3 }); await rejected;
        assert.equal(env.calls.length, 2);
    }
});
/** SOFTM-MAP-ENTRY-LOCATION END */

/** SOFTM-LOCATION-FOLLOW START 날짜:20260924 : 권한 응답과 지도 준비 순서가 바뀌어도 허용 좌표를 한 번 전달 */
for (const readyFirst of [true, false]) test(`초기 권한 허용 후 좌표 전달: 지도 준비 우선=${readyFirst}`, async () => {
    const env = startupDevice('prompt');
    const points = [];
    if (readyFirst) env.api.connectInitialPosition(point => points.push(point));
    const pending = env.api.requestInitialPermission();
    await new Promise(resolve => setImmediate(resolve));
    env.succeed(); await pending;
    if (!readyFirst) env.api.connectInitialPosition(point => points.push(point));
    await new Promise(resolve => setImmediate(resolve));
    env.api.connectInitialPosition(point => points.push(point));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(points.length, 1); assert.equal(points[0].lat, point.lat);
    assert.equal(env.calls(), 1);
});
test('거절은 현재 위치 이동을 실행하지 않음', async () => {
    const env = startupDevice('prompt'); let moves = 0;
    env.api.connectInitialPosition(() => { moves++; });
    const pending = env.api.requestInitialPermission();
    await new Promise(resolve => setImmediate(resolve)); env.deny();
    await assert.rejects(pending); assert.equal(moves, 0);
});
/** SOFTM-LOCATION-FOLLOW END */
