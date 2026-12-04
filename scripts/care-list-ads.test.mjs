/** SOFTM-LIST-ANCHOR-ADS-TEST START 날짜:20260930 : 숨긴 광고의 불필요한 요청과 모드·규격 전환 때 중복 로딩 및 목록 가림을 방지 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../care-list-ads.js', import.meta.url), 'utf8');
function setup({ list = true, collapsed = false, desktop = true, unit = 'DAN-testAnchorUnit', mode = 'hybrid', width = desktop ? 1000 : 360, wrongSize = false, enabled = true, hidden = false } = {}) {
    const listeners = {}, timers = new Set(), storage = new Map([['careListAd:collapsed:v1', collapsed ? '1' : '0']]);
    function element(tag = 'div') {
        const styles = new Map();
        return { tagName: tag, dataset: {}, attributes: {}, children: [], hidden: false, clientWidth: width,
            style: { setProperty(name, value) { styles.set(name, value); }, getPropertyValue(name) { return styles.get(name) || ''; } },
            appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
            remove() { if (this.parentNode) this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1); },
            setAttribute(name, value) { this.attributes[name] = value; },
            addEventListener(name, callback) { this[name] = callback; },
            getBoundingClientRect() { return { height: this.hidden ? 0 : this.dataset.expanded === 'true' ? desktop ? 143 : 153 : 28 }; },
            querySelector(selector) {
                for (const child of this.children) {
                    if (selector === child.tagName || selector === `#${child.id}` || selector === `.${child.className}`) return child;
                    const descendant = child.querySelector(selector);
                    if (descendant) return descendant;
                }
                return null;
            }
        };
    }
    const body = element('body');
    body.dataset.careMode = list ? 'list' : 'map';
    const media = { matches: desktop, addEventListener(name, callback) { listeners.media = callback; } };
    const scope = { CARE_LIST_AD_CONFIG: { mode, enabled, kakao: {
        script: 'https://example.invalid/ad.js', desktop: { unit, width: 728, height: wrongSize ? 250 : 90 }, mobile: { unit, width: 320, height: wrongSize ? 250 : 100 }
    } }, document: { body, hidden, createElement: element, addEventListener(name, callback) { listeners[name] = callback; } },
    matchMedia: () => media, addEventListener(name, callback) { listeners[name] = callback; },
    setTimeout(callback) { timers.add(callback); return callback; }, clearTimeout(callback) { timers.delete(callback); },
    sessionStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) }
    };
    scope.window = scope;
    vm.runInNewContext(source, scope);
    scope.CareListAds.mount();
    const zone = body.querySelector('#careListAdZone'), host = body.querySelector('#careListAdHost');
    const scripts = () => body.children.filter(child => child.tagName === 'script');
    return { scope, body, zone, host, media, listeners, timers, storage, scripts, element,
        fallback: host.querySelector('.care-list-ad-house'), handle: zone.querySelector('.care-list-ad-toggle'),
        mode(value) { body.dataset.careMode = value; scope.CareListAds.sync(); } };
}

test('목록·지도에서 접힘·비활성 탭은 요청하지 않고 첫 실제 펼침에서만 요청한다', () => {
    const state = setup({ list: false, collapsed: true });
    assert.equal(state.scripts().length, 0);
    assert.equal(state.zone.hidden, false); // SOFTM-MAP-ANCHOR-ADS 날짜:20260930 : 지도에서도 접힌 손잡이는 유지
    assert.equal(state.body.style.getPropertyValue('--care-list-ad-space'), '28px');
    state.mode('list');
    assert.equal(state.scripts().length, 0);
    assert.equal(state.body.style.getPropertyValue('--care-list-ad-space'), '28px');
    state.handle.click();
    assert.equal(state.scripts().length, 1);
    assert.equal(state.handle.attributes['aria-expanded'], 'true');
    assert.equal(state.body.style.getPropertyValue('--care-list-ad-space'), '143px');
    state.scope.CareListAds.mount();
    state.handle.click();
    state.handle.click();
    state.mode('map');
    state.mode('list');
    state.listeners.resize();
    assert.equal(state.scripts().length, 1);
    assert.equal(state.body.children.filter(child => child.id === 'careListAdZone').length, 1);
    const inactive = setup({ hidden: true });
    assert.equal(inactive.scripts().length, 0);
    inactive.scope.document.hidden = false;
    inactive.listeners.visibilitychange();
    assert.equal(inactive.scripts().length, 1);
});

test('접힘 상태는 세션에 남고 빈 ID·잘못된 규격·좁은 폭·직접 안내는 광고 없이 문의를 제공한다', () => {
    const state = setup({ collapsed: true });
    assert.equal(state.handle.attributes['aria-expanded'], 'false');
    state.handle.click();
    assert.equal(state.storage.get('careListAd:collapsed:v1'), '0');
    state.handle.click();
    assert.equal(state.storage.get('careListAd:collapsed:v1'), '1');
    for (const options of [{ unit: '' }, { unit: 'invalid' }, { wrongSize: true }, { desktop: false, width: 280 }, { mode: 'direct' }]) {
        const candidate = setup(options);
        assert.equal(candidate.scripts().length, 0);
        assert.equal(candidate.fallback.hidden, false);
        assert.equal(candidate.host.dataset.state, 'direct');
    }
    for (const options of [{ mode: 'off' }, { enabled: false }]) {
        const candidate = setup(options);
        assert.equal(candidate.zone.hidden, true);
        assert.equal(candidate.scripts().length, 0);
        assert.equal(candidate.body.style.getPropertyValue('--care-list-ad-space'), '0px');
    }
});

test('PC·모바일 원래 규격과 공용 요청 큐 중복 방지 표시를 사용한다', () => {
    for (const desktop of [true, false]) {
        const state = setup({ desktop });
        const ad = state.host.querySelector('ins');
        assert.equal(ad.dataset.adWidth, desktop ? '728' : '320');
        assert.equal(ad.dataset.adHeight, desktop ? '90' : '100');
        assert.equal(ad.dataset.adUnit, 'DAN-testAnchorUnit');
        assert.equal(ad.dataset.adfitReady, '1');
        assert.equal(state.fallback.hidden, true);
        assert.equal(state.body.style.getPropertyValue('--care-list-ad-space'), desktop ? '143px' : '153px');
    }
});

test('NOAD·스크립트 오류·미로딩은 해당 광고를 정리하고 재요청 없이 문의로 복귀한다', () => {
    for (const failure of ['noad', 'script', 'timeout']) {
        const state = setup();
        const ad = state.host.querySelector('ins');
        state.scope.careListAnchorAdFailed({});
        assert.equal(state.fallback.hidden, true);
        if (failure === 'noad') state.scope.careListAnchorAdFailed(ad);
        if (failure === 'script') state.scripts()[0].onerror();
        if (failure === 'timeout') [...state.timers][0]();
        assert.equal(state.fallback.hidden, false);
        assert.equal(state.host.querySelector('ins'), null);
        state.scope.CareListAds.sync();
        state.handle.click();
        state.handle.click();
        assert.equal(state.scripts().length, 1);
    }
});

test('정상 iframe은 유지하고 화면 회전·폭 부족 때에는 축소나 중복 요청 없이 문의로 돌아간다', () => {
    const state = setup();
    state.host.querySelector('.care-list-ad-mount').appendChild(state.element('iframe'));
    [...state.timers][0]();
    assert.equal(state.fallback.hidden, true);
    state.media.matches = false;
    state.listeners.media();
    assert.equal(state.fallback.hidden, false);
    assert.equal(state.scripts().length, 1);
    const narrow = setup({ desktop: false });
    narrow.host.clientWidth = 280;
    narrow.listeners.resize();
    assert.equal(narrow.fallback.hidden, false);
    assert.equal(narrow.scripts().length, 1);
});
/** SOFTM-LIST-AD-READING-TEST START 날짜:20260930 : 읽기 단계의 임시 접힘·수동 선택·원래 세션 복원을 실제 표시와 광고 요청으로 검증 */
test('읽기 진입은 광고를 접어 공간을 반환하고 복귀할 때 원래 사용자 선택을 복원한다', () => {
    for (const desktop of [true, false]) {
        for (const collapsed of [true, false]) {
            const state = setup({ desktop, collapsed });
            const panel = state.zone.querySelector('#careListAdPanel');
            const previousStorage = state.storage.get('careListAd:collapsed:v1');
            const previousRequests = state.scripts().length;
            state.scope.CareListAds.setReading(true);
            assert.equal(panel.hidden, true);
            assert.equal(state.zone.dataset.expanded, 'false');
            assert.equal(state.handle.attributes['aria-expanded'], 'false');
            assert.equal(state.handle.textContent, '광고 펼치기');
            assert.equal(state.body.style.getPropertyValue('--care-list-ad-space'), '28px');
            assert.equal(state.storage.get('careListAd:collapsed:v1'), previousStorage);
            state.scope.CareListAds.setReading(false);
            assert.equal(panel.hidden, collapsed);
            assert.equal(state.handle.attributes['aria-expanded'], String(!collapsed));
            assert.equal(state.handle.textContent, collapsed ? '광고 펼치기' : '광고 접기');
            assert.equal(state.body.style.getPropertyValue('--care-list-ad-space'), collapsed ? '28px' : desktop ? '143px' : '153px');
            assert.equal(state.storage.get('careListAd:collapsed:v1'), previousStorage);
            assert.equal(state.scripts().length, previousRequests);
        }
    }
});

test('읽기 중 수동 펼침은 반복 스크롤·화면 갱신에도 유지되고 다음 읽기 진입은 다시 접힌다', () => {
    const state = setup({ collapsed: true, desktop: false });
    state.scope.CareListAds.setReading(true);
    state.handle.click();
    assert.equal(state.handle.attributes['aria-expanded'], 'true');
    assert.equal(state.body.style.getPropertyValue('--care-list-ad-space'), '153px');
    assert.equal(state.scripts().length, 1);
    state.scope.CareListAds.setReading(true);
    state.listeners.resize();
    state.scope.CareListAds.sync();
    assert.equal(state.handle.attributes['aria-expanded'], 'true');
    assert.equal(state.storage.get('careListAd:collapsed:v1'), '1');
    state.handle.click();
    state.scope.CareListAds.setReading(true);
    assert.equal(state.handle.attributes['aria-expanded'], 'false');
    state.handle.click();
    state.scope.CareListAds.setReading(false);
    assert.equal(state.handle.attributes['aria-expanded'], 'false', '읽기 임시 펼침 후에도 원래 접힘 선택으로 복귀한다');
    state.scope.CareListAds.setExpanded(true);
    state.scope.CareListAds.setReading(true);
    assert.equal(state.handle.attributes['aria-expanded'], 'false');
    assert.equal(state.storage.get('careListAd:collapsed:v1'), '0');
    assert.equal(state.scripts().length, 1, '같은 광고를 다시 요청하지 않는다');
});

test('읽기 단계에서 숨은 페이지가 활성화되어도 요청하지 않고 지도 전환 후 기존 선택을 복원한다', () => {
    const state = setup({ hidden: true });
    state.scope.CareListAds.setReading(true);
    state.scope.document.hidden = false;
    state.listeners.visibilitychange();
    assert.equal(state.scripts().length, 0);
    state.mode('map');
    state.scope.CareListAds.setReading(false);
    assert.equal(state.body.style.getPropertyValue('--care-list-ad-space'), '143px'); // SOFTM-MAP-ANCHOR-ADS 날짜:20260930 : 지도 복귀는 원래 펼침으로 요청
    assert.equal(state.scripts().length, 1);
    state.mode('list');
    assert.equal(state.handle.attributes['aria-expanded'], 'true');
    assert.equal(state.body.style.getPropertyValue('--care-list-ad-space'), '143px');
    assert.equal(state.scripts().length, 1);
});
/** SOFTM-LIST-AD-READING-TEST END */
/** SOFTM-LIST-ANCHOR-PAGE-TEST START 날짜:20260930 : 실제 페이지의 광고 생성·정리를 실행해 목록 전환 중 숨은 광고와 반복 단위가 남는 회귀를 방지 */
const page = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const adStart = page.indexOf('function careAdConfig()');
const adEnd = page.indexOf('async function loadCategoryData()', adStart);
assert.ok(adStart >= 0 && adEnd > adStart, '페이지 광고 함수 영역을 찾을 수 있어야 한다');
const pageAdSource = page.slice(adStart, adEnd);
const configSource = fs.readFileSync(new URL('../nationwide-care-ad-config.js', import.meta.url), 'utf8');
const anchorConfigSource = fs.readFileSync(new URL('../care-list-ad-config.js', import.meta.url), 'utf8');

function setupPage({ list = true, desktop = true, userAgent = '', dialogWidth = 360, welcomeEnabled = true } = {}) {
    const hosts = new Map(), destroyed = [], clearedTimers = [], timers = [], scripts = [];
    const storage = new Map(), bridgeCalls = [];
    let bridgeStatus = 'ready';
    function host() {
        let html = '', ads = [];
        const paragraph = { textContent: '' };
        const listeners = new Map(), attributes = new Map();
        return { hidden: false, open: false, textContent: '', clientWidth: dialogWidth,
            setAttribute(name, value) { attributes.set(name, String(value)); },
            getAttribute(name) { return attributes.get(name); },
            click() { this.onclick?.(); listeners.get('click')?.(); },
            get innerHTML() { return html; },
            set innerHTML(value) {
                html = value;
                ads = [...value.matchAll(/<ins\b[^>]*data-ad-unit="([^"]+)"[^>]*>/g)].map(match => ({
                    dataset: { adUnit: match[1] }, style: {}, removed: false, frame: null,
                    querySelector(selector) { return selector === 'iframe' ? this.frame : null; }
                }));
            },
            querySelectorAll(selector) {
                if (selector === 'ins.kakao_ad_area') return ads.filter(ad => !ad.removed);
                if (selector === 'ins.kakao_ad_area:not([data-adfit-ready])') return ads.filter(ad => !ad.removed && !ad.dataset.adfitReady);
                if (selector === '.list-ad-slot') return ads.filter(ad => !ad.removed).map(ad => ({ remove() { ad.removed = true; } }));
                return [];
            },
            querySelector(selector) {
                if (selector === 'p') return paragraph;
                if (selector === 'ins') return ads[0];
                if (selector === 'iframe') return ads.find(ad => ad.frame)?.frame || null;
                return this.querySelectorAll(selector)[0] || null;
            },
            replaceChildren() { this.innerHTML = ''; },
            showModal() { this.open = true; },
            close() { this.open = false; listeners.get('close')?.(); },
            addEventListener(name, callback) { listeners.set(name, callback); }
        };
    }
    for (const id of ['list', 'careAdBanner', 'careAdBannerHost', 'careListTopAd', 'careListTopAdHost', 'welcomeAdHost', 'welcomeAdDialog', 'welcomeAdClose', 'welcomeAdStatus', 'welcomeAdStatusToggle', 'careCompareAdHost', 'careRouteAdHost']) hosts.set(id, host());
    hosts.get('welcomeAdStatus').hidden = true;
    const visibilityEvents = new EventTarget();
    const viewportEvents = new EventTarget();
    const document = {
        hidden: false,
        addEventListener: visibilityEvents.addEventListener.bind(visibilityEvents),
        removeEventListener: visibilityEvents.removeEventListener.bind(visibilityEvents),
        dispatchEvent: visibilityEvents.dispatchEvent.bind(visibilityEvents),
        head: { appendChild(script) { scripts.push(script); }, append(script) { scripts.push(script); } },
        createElement: tagName => ({ tagName, remove() {} }),
        querySelectorAll: selector => [...hosts.values()].flatMap(node => node.querySelectorAll(selector)),
        querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    };
    const scope = { document, navigator: { userAgent },
        addEventListener: viewportEvents.addEventListener.bind(viewportEvents),
        removeEventListener: viewportEvents.removeEventListener.bind(viewportEvents),
        dispatchEvent: viewportEvents.dispatchEvent.bind(viewportEvents), $: id => hosts.get(id), esc: value => String(value || ''),
        prompt(message, operation) {
            assert.equal(message, 'DOLBOM_WELCOME_ADFIT');
            bridgeCalls.push(operation);
            return bridgeStatus;
        },
        CareListMode: { isList: () => list }, matchMedia: query => ({ matches: query.includes('max-width') ? !desktop : desktop }),
        location: { href: 'https://dolbomhannun.kr/index.html' }, URL,
        setTimeout(callback, delay) { const handle = () => callback(); handle.delay = delay; timers.push(handle); return handle; }, clearTimeout(value) { clearedTimers.push(value); },
        adRefreshTimer: 'pending-ad-refresh', adfit: { destroy: unit => destroyed.push(unit) },
        sessionStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) }
    };
    scope.window = scope;
    vm.runInNewContext(configSource + '\n' + pageAdSource, scope);
    scope.CARE_AD_CONFIG.placements.welcome = welcomeEnabled;
    return { scope, hosts, destroyed, clearedTimers, timers, scripts, bridgeCalls,
        setBridgeStatus(value) { bridgeStatus = value; },
        runDue(limit) { timers.filter(timer => timer.delay <= limit && !clearedTimers.includes(timer)).forEach(timer => { clearedTimers.push(timer); timer(); }); },
        mode(value) { list = value === 'list'; }, units: id => hosts.get(id).querySelectorAll('ins.kakao_ad_area').map(ad => ad.dataset.adUnit) };
}

test('실제 목록 광고는 6번째만 AdFit을 유지하고 12·18·24번째는 제휴 안내로 제한한다', () => {
    for (const desktop of [true, false]) {
        const state = setupPage({ desktop });
        const first = state.scope.listAdHtml(5, 30);
        assert.match(first, /class="kakao_ad_area"/);
        assert.ok(first.includes(state.scope.CARE_AD_CONFIG.kakao.listUnits[0].unit));
        for (const position of [12, 18, 24]) {
            const html = state.scope.listAdHtml(position - 1, 30);
            assert.match(html, /class="partner-list-ad"/);
            assert.doesNotMatch(html, /kakao_ad_area|data-ad-unit/);
        }
        const html = Array.from({ length: 30 }, (_, index) => state.scope.listAdHtml(index, 30)).join('');
        assert.equal((html.match(/class="kakao_ad_area"/g) || []).length, 1);
        assert.match(state.scope.listAdHtml(2, 3), /class="kakao_ad_area"/, '짧은 목록은 마지막 기관 뒤 기존 광고를 유지한다');
    }
});

test('실제 지도 목록은 기존 6·12·18·24번째의 화면별 발급 단위를 유지한다', () => {
    for (const desktop of [true, false]) {
        const state = setupPage({ list: false, desktop });
        const config = state.scope.CARE_AD_CONFIG.kakao;
        assert.ok(state.scope.listAdHtml(5, 30).includes(config.listUnits[0].unit));
        for (const position of [12, 18, 24]) {
            const html = state.scope.listAdHtml(position - 1, 30);
            assert.ok(html.includes(config.listPositions[position][desktop ? 'desktop' : 'mobile'].unit));
            assert.match(html, /class="partner-list-ad"/);
        }
    }
});

test('실제 초기화는 목록에서 숨은 상단·환영 광고 요청을 생략하고 지도에서는 다시 연결한다', () => {
    const state = setupPage();
    state.scope.initCareAds();
    state.scope.initExpandedCareAds();
    state.scope.initWelcomeAd();
    state.runDue(100);
    assert.equal(state.scripts.length, 0);
    assert.equal(state.hosts.get('careAdBanner').hidden, true);
    assert.equal(state.hosts.get('careListTopAd').hidden, true);
    assert.equal(state.hosts.get('welcomeAdDialog').open, false, '명시한 목록은 지도용 환영창으로 가로막지 않는다');
    state.mode('map');
    state.scope.initCareAds();
    state.scope.initExpandedCareAds();
    state.scope.initWelcomeAd();
    state.runDue(100);
    assert.equal(state.scripts.length, 1, '한 페이지의 웹 지면을 하나의 스크립트 호출로 함께 처리한다');
    const config = state.scope.CARE_AD_CONFIG.kakao;
    assert.deepEqual(state.units('careAdBannerHost'), [config.desktop.unit]);
    assert.deepEqual(state.units('careListTopAdHost'), [config.listTop.desktop.unit]);
    assert.deepEqual(state.units('welcomeAdHost'), [config.welcome.mobile.unit]);
});

/** SOFTM-OPTIONAL-ADS START 날짜:20261204 : 운영 설정에서 환영 팝업과 하단 고정 광고를 보존한 채 숨기는지 검증 */
test('운영 광고 설정은 환영 팝업과 하단 고정 광고를 기본 비노출로 둔다', () => {
    const scope = { window: {}, navigator: { userAgent: '' } };
    scope.window = scope;
    vm.runInNewContext(configSource + '\n' + anchorConfigSource, scope);
    assert.equal(scope.CARE_AD_CONFIG.placements.welcome, false);
    assert.equal(scope.CARE_LIST_AD_CONFIG.enabled, false);
    assert.ok(scope.CARE_AD_CONFIG.kakao.welcome.mobile.unit, '나중에 다시 사용할 환영 광고 단위는 보존합니다.');
    assert.ok(scope.CARE_LIST_AD_CONFIG.kakao.mobile.unit, '나중에 다시 사용할 하단 광고 단위는 보존합니다.');

    const pageState = setupPage({ list: false, welcomeEnabled: false });
    pageState.scope.initWelcomeAd();
    pageState.runDue(100);
    assert.equal(pageState.hosts.get('welcomeAdDialog').open, false);
    assert.deepEqual(pageState.units('welcomeAdHost'), []);
    assert.deepEqual(pageState.scripts, []);
});
/** SOFTM-OPTIONAL-ADS END */

/** SOFTM-WELCOME-MAP START 날짜:20261129 : 기존·새 앱 WebView와 브라우저 배너 결과를 실제 초기화 코드로 검증 */
test('기관 유형이 정해진 지도는 데이터 다운로드 전에 환영 배너를 열 수 있다', () => {
    const boot = page.slice(page.indexOf('async function boot()'), page.indexOf('boot().catch'));
    const welcome = boot.indexOf('initWelcomeAd()');
    assert.ok(welcome > boot.indexOf('bootUnselected();return;'));
    assert.ok(welcome < boot.indexOf('await CareData.manifest()'));
});
const androidWebView = 'Mozilla/5.0 (Linux; Android 14; SM-S; wv) AppleWebKit/537.36 Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36';
const registeredApp = androidWebView + ' AdMobNative/1 DolbomWelcomeAdFit/1';
const mobileBrowser = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36';

const nativeAgents = [androidWebView, androidWebView + ' AdMobNative/1', 'Mobile AdMobNative/1', registeredApp + ' DolbomApp/14'];

function assertWelcomeSlotHidden(state) {
    const host = state.hosts.get('welcomeAdHost');
    assert.equal(host.hidden, true);
    assert.equal(host.innerHTML, '');
    assert.deepEqual(state.units('welcomeAdHost'), []);
}

test('기존 Android 앱은 공식 지도의 환영창에만 발급된 320×100 AdFit 단위를 한 번 요청한다', () => {
    for (const href of ['https://dolbomhannun.kr/index.html?type=daycare', 'https://homecare.designboard.net/']) {
        for (const userAgent of nativeAgents) {
            const state = setupPage({ list: false, desktop: false, userAgent });
            state.scope.location.href = href;
            const config = state.scope.CARE_AD_CONFIG;
            state.scope.initWelcomeAd();
            assert.equal(state.hosts.get('welcomeAdDialog').open, true);
            state.scope.initCareAds();
            state.scope.initExpandedCareAds();
            state.scope.renderConfiguredAd(state.hosts.get('careCompareAdHost'), 'compare');
            state.scope.renderConfiguredAd(state.hosts.get('careRouteAdHost'), 'route');
            state.scope.initWelcomeAd();
            state.scope.dispatchEvent(new Event('resize'));
            state.runDue(100);
            assert.equal(state.scripts.length, 1);
            assert.equal(state.scripts[0].src, config.kakao.script);
            const unit = config.kakao.welcome.mobile.unit;
            assert.deepEqual(state.units('welcomeAdHost'), [unit]);
            const host = state.hosts.get('welcomeAdHost');
            assert.match(host.innerHTML, /data-ad-width="320"/);
            assert.match(host.innerHTML, /data-ad-height="100"/);
            assert.doesNotMatch(host.innerHTML, /data-partner-inquiry|제휴 문의/);
            const toggle = state.hosts.get('welcomeAdStatusToggle'), status = state.hosts.get('welcomeAdStatus');
            assert.equal(status.hidden, true);
            toggle.click();
            assert.equal(status.hidden, false);
            assert.equal(toggle.getAttribute('aria-expanded'), 'true');
            assert.match(status.textContent, /카카오|애드핏|AdFit/);
            for (const id of ['careAdBannerHost', 'careListTopAdHost', 'careCompareAdHost', 'careRouteAdHost']) {
                assert.deepEqual(state.units(id), []);
            }
            assert.doesNotMatch(state.scope.listAdHtml(5, 30), /kakao_ad_area/);
            state.hosts.get('welcomeAdClose').click();
            state.scope.initWelcomeAd();
            state.runDue(15000);
            assert.equal(state.hosts.get('welcomeAdDialog').open, false);
            assertWelcomeSlotHidden(state);
            assert.deepEqual(state.destroyed, [unit]);
            assert.deepEqual(state.bridgeCalls, userAgent.startsWith(registeredApp) ? ['open', 'close'] : []);
            assert.equal(state.scripts.length, 1);
        }
    }
});

test('Android의 환영 광고 예외는 공식 HTTPS 지도에서만 적용된다', () => {
    for (const href of ['https://example.org/index.html', 'https://dolbomhannun.kr.example.org/', 'http://dolbomhannun.kr/',
        'https://dolbomhannun.kr:444/', 'https://dolbomhannun.kr/other.html']) {
        const state = setupPage({ list: false, userAgent: registeredApp });
        state.scope.location.href = href;
        state.scope.initWelcomeAd();
        state.runDue(15000);
        assertWelcomeSlotHidden(state);
        assert.deepEqual(state.scripts, []);
        assert.deepEqual(state.bridgeCalls, []);
    }
});

test('직접광고 모드·광고 중지·미설정은 환영 광고와 제휴 대체 카드를 모두 숨긴다', () => {
    for (const userAgent of [mobileBrowser, androidWebView, registeredApp]) {
        for (const variant of ['direct', 'off', 'disabled', 'missing-unit']) {
            const state = setupPage({ list: false, userAgent });
            const config = state.scope.CARE_AD_CONFIG;
            if (variant === 'disabled') config.enabled = false;
            else if (variant === 'missing-unit') config.kakao.welcome.mobile.unit = '';
            else config.mode = variant;
            state.scope.initWelcomeAd();
            state.runDue(15000);
            assertWelcomeSlotHidden(state);
            assert.deepEqual(state.scripts, []);
            assert.deepEqual(state.bridgeCalls, []);
        }
    }
});

test('모바일 웹과 앱은 지도가 보이고 배너 너비가 확보되면 한 번만 요청한다', () => {
    for (const userAgent of [mobileBrowser, androidWebView, registeredApp]) {
        const state = setupPage({ list: false, desktop: false, userAgent, dialogWidth: 280 });
        const doc = state.scope.document;
        doc.hidden = true;
        state.scope.initWelcomeAd();
        state.runDue(100);
        assertWelcomeSlotHidden(state);
        assert.deepEqual(state.scripts, []);
        doc.hidden = false;
        doc.dispatchEvent(new Event('visibilitychange'));
        state.runDue(100);
        assert.deepEqual(state.scripts, []);
        state.hosts.get('welcomeAdDialog').clientWidth = 320;
        state.scope.dispatchEvent(new Event('resize'));
        state.scope.dispatchEvent(new Event('resize'));
        state.runDue(100);
        assert.equal(state.scripts.length, 1);
        assert.deepEqual(state.units('welcomeAdHost'), [state.scope.CARE_AD_CONFIG.kakao.welcome.mobile.unit]);
        assert.deepEqual(state.bridgeCalls, userAgent === registeredApp ? ['open'] : []);
    }
});

test('웹과 Android 환영창은 유료 광고가 정상 수신되면 유지하고 미게재·오류·시간 초과에는 빈 지면을 접는다', () => {
    for (const userAgent of [mobileBrowser, androidWebView, registeredApp]) {
        for (const [mode, fallback] of [['hybrid', true], ['hybrid', false], ['kakao', true]]) {
            for (const outcome of ['noad', 'script-error', 'timeout', 'zero-size-frame', 'filled-callback', 'rendered-frame']) {
                const state = setupPage({ list: false, desktop: false, userAgent });
                const config = state.scope.CARE_AD_CONFIG;
                config.mode = mode;
                config.fallbackToDirect = fallback;
                state.scope.initWelcomeAd();
                state.runDue(100);
                const host = state.hosts.get('welcomeAdHost');
                const ad = host.querySelector('ins');
                assert.ok(ad);
                assert.equal(state.scripts.length, 1);
                state.scope.careWelcomeAdFailed({});
                assert.equal(host.querySelector('ins'), ad);
                if (outcome !== 'script-error') state.scripts[0].onload();
                if (outcome === 'noad') state.scope.careWelcomeAdFailed(ad);
                if (outcome === 'script-error') state.scripts[0].onerror();
                if (['noad', 'script-error'].includes(outcome)) assertWelcomeSlotHidden(state);
                if (outcome === 'filled-callback') state.scope.careWelcomeAdLoaded(ad);
                if (outcome.endsWith('frame')) {
                    const height = outcome === 'rendered-frame' ? 100 : 0;
                    ad.frame = { getBoundingClientRect: () => ({ width: 320, height }) };
                }
                state.runDue(30000);
                state.scope.dispatchEvent(new Event('resize'));
                state.scope.document.dispatchEvent(new Event('visibilitychange'));
                state.runDue(30000);
                assert.equal(state.scripts.length, 1);
                const filled = outcome === 'filled-callback' || outcome === 'rendered-frame';
                const expectedBridgeCalls = filled ? ['open'] : ['open', 'close'];
                assert.deepEqual(state.bridgeCalls, userAgent === registeredApp ? expectedBridgeCalls : []);
                if (filled) {
                    assert.equal(host.hidden, false);
                    assert.equal(host.querySelector('ins'), ad);
                    assert.doesNotMatch(host.innerHTML, /data-partner-inquiry|제휴 문의/);
                    assert.deepEqual(state.destroyed, []);
                } else {
                    assertWelcomeSlotHidden(state);
                    assert.deepEqual(state.destroyed, [ad.dataset.adUnit], outcome);
                }
            }
        }
    }
});

test('광고 허가를 요구하는 앱은 준비를 기다리고 사용 중지나 팝업 닫기를 존중한다', () => {
    for (const transition of ['ready', 'off', 'close']) {
        const state = setupPage({ list: false, userAgent: registeredApp });
        state.setBridgeStatus('pending');
        state.scope.initWelcomeAd();
        assert.deepEqual(state.bridgeCalls, ['open']);
        assert.deepEqual(state.scripts, []);
        if (transition === 'close') state.hosts.get('welcomeAdDialog').close();
        state.setBridgeStatus(transition === 'off' ? 'off' : 'ready');
        state.runDue(4000);
        state.runDue(100);
        if (transition === 'ready') {
            assert.deepEqual(state.bridgeCalls, ['open', 'open']);
            assert.equal(state.scripts.length, 1);
            state.hosts.get('welcomeAdDialog').close();
            assert.deepEqual(state.bridgeCalls, ['open', 'open', 'close']);
        } else {
            assertWelcomeSlotHidden(state);
            assert.deepEqual(state.scripts, []);
            assert.deepEqual(state.bridgeCalls, transition === 'off' ? ['open', 'open'] : ['open']);
        }
    }
});

test('SDK가 로드된 뒤 응답을 기다리는 동안 환영 배너 단위를 유지한다', () => {
    for (const userAgent of [mobileBrowser, androidWebView, registeredApp]) {
        const state = setupPage({ list: false, userAgent });
        state.scope.initWelcomeAd();
        state.runDue(100);
        state.runDue(15000);
        assert.equal(state.units('welcomeAdHost').length, 1);
        const downloadTimer = state.timers.find(timer => timer.delay === 30000 && !state.clearedTimers.includes(timer));
        state.scripts[0].onload();
        if (downloadTimer) assert.ok(state.clearedTimers.includes(downloadTimer));
        state.runDue(29000);
        assert.equal(state.units('welcomeAdHost').length, 1);
        state.runDue(30000);
        assertWelcomeSlotHidden(state);
    }
});

test('앱을 백그라운드로 보내거나 환영창을 닫아도 배너는 중복 요청되지 않는다', () => {
    for (const userAgent of [androidWebView, registeredApp]) {
        const state = setupPage({ list: false, userAgent });
        state.scope.initWelcomeAd();
        state.runDue(100);
        const doc = state.scope.document;
        doc.hidden = true;
        doc.dispatchEvent(new Event('visibilitychange'));
        assertWelcomeSlotHidden(state);
        doc.hidden = false;
        doc.dispatchEvent(new Event('visibilitychange'));
        state.hosts.get('welcomeAdDialog').close();
        state.runDue(30000);
        assert.equal(state.scripts.length, 1);
        assert.equal(state.destroyed.length, 1);
        assert.deepEqual(state.bridgeCalls, userAgent === registeredApp ? ['open', 'close'] : []);
    }
});

test('기관 상세·바구니·사진 및 목록 링크는 환영창 없이 열린다', () => {
    for (const userAgent of [mobileBrowser, androidWebView, registeredApp]) {
        for (const path of ['?institution=123', '?basket=1', '?photoInstitution=1', '#basket=1', '?mode=list']) {
            const state = setupPage({ list: path === '?mode=list', userAgent });
            state.scope.location.href += path;
            state.scope.initWelcomeAd();
            state.runDue(1000);
            assert.equal(state.hosts.get('welcomeAdDialog').open, false, path);
            assert.deepEqual(state.scripts, []);
            assert.deepEqual(state.bridgeCalls, []);
        }
    }
});

test('목록 전환으로 닫은 환영창은 늦은 응답이나 화면 변화로 다시 열리지 않는다', () => {
    for (const userAgent of [mobileBrowser, androidWebView, registeredApp]) {
        const state = setupPage({ list: false, userAgent });
        state.scope.initWelcomeAd();
        state.runDue(100);
        const ad = state.hosts.get('welcomeAdHost').querySelector('ins');
        const failed = state.scope.careWelcomeAdFailed;
        const loaded = state.scope.careWelcomeAdLoaded;
        state.mode('list');
        state.scope.clearMapOnlyCareAds();
        if (ad) { failed(ad); loaded(ad); }
        state.scope.dispatchEvent(new Event('resize'));
        state.scope.document.dispatchEvent(new Event('visibilitychange'));
        state.runDue(15000);
        assert.equal(state.hosts.get('welcomeAdDialog').open, false);
        assert.equal(state.hosts.get('welcomeAdHost').innerHTML, '');
        assert.equal(state.scripts.length, 1);
        assert.deepEqual(state.destroyed, ad ? [ad.dataset.adUnit] : []);
        assert.deepEqual(state.bridgeCalls, userAgent === registeredApp ? ['open', 'close'] : []);
    }
});
/** SOFTM-WELCOME-MAP END */
test('실제 모드 정리는 이전 목록·숨은 호스트를 파괴하되 비교·경로는 보존하고 늦은 fallback도 차단한다', () => {
    const state = setupPage({ list: false });
    state.scope.initCareAds();
    state.scope.initExpandedCareAds();
    state.scope.initWelcomeAd();
    state.scope.renderConfiguredAd(state.hosts.get('careCompareAdHost'), 'compare');
    state.scope.renderConfiguredAd(state.hosts.get('careRouteAdHost'), 'route');
    state.hosts.get('list').innerHTML = [6, 12, 18, 24].map(position => state.scope.listAdHtml(position - 1, 30)).join('');
    const config = state.scope.CARE_AD_CONFIG.kakao;
    state.mode('list');
    state.scope.clearMapOnlyCareAds();
    assert.ok(state.clearedTimers.includes('pending-ad-refresh'));
    assert.equal(state.destroyed.length, 7);
    assert.equal(new Set(state.destroyed).size, 7);
    for (const id of ['list', 'careAdBannerHost', 'careListTopAdHost', 'welcomeAdHost']) assert.deepEqual(state.units(id), []);
    assert.deepEqual(state.units('careCompareAdHost'), [config.compare.desktop.unit]);
    assert.deepEqual(state.units('careRouteAdHost'), [config.route.desktop.unit]);
    assert.equal(state.hosts.get('careAdBanner').hidden, true);
    assert.equal(state.hosts.get('careListTopAd').hidden, true);
    state.timers.forEach(callback => callback());
    assert.equal(state.hosts.get('careAdBannerHost').innerHTML, '', '이전 지도 fallback이 정리한 상단을 복원하지 않는다');
    state.hosts.get('list').innerHTML = Array.from({ length: 30 }, (_, index) => state.scope.listAdHtml(index, 30)).join('');
    assert.equal(state.units('list').length + state.units('careCompareAdHost').length + state.units('careRouteAdHost').length + 1, 4, '하단 광고 한 자리를 포함해 최대 네 개다');
});
test('빠른 지도 왕복과 배너 재연결은 이전 미노출 타이머를 취소해 새 광고를 덮지 않는다', () => {
    const state = setupPage({ list: false });
    state.scope.initCareAds();
    const previous = state.timers.at(-1);
    state.mode('list');
    state.scope.clearMapOnlyCareAds();
    assert.ok(state.clearedTimers.includes(previous));
    state.mode('map');
    state.scope.initCareAds();
    const next = state.timers.at(-1);
    assert.notEqual(next, previous);
    state.scope.initCareAds();
    assert.ok(state.clearedTimers.includes(next));
    assert.equal(state.units('careAdBannerHost').length, 1);
});
/** SOFTM-LIST-ANCHOR-PAGE-TEST END */
/** SOFTM-LIST-ANCHOR-ADS-TEST END */

/** SOFTM-MAP-ANCHOR-ADS-TEST START 날짜:20260930 : 지도 직접 진입·모드 왕복·문의 출처와 목록 임시 접힘의 분리를 검증 */
test('PC·모바일 지도 광고는 접기·펼치기·목록 왕복에도 한 개만 요청하고 문의 출처를 갱신한다', () => {
    for (const desktop of [true, false]) {
        const state = setup({ list: false, desktop });
        const inquiry = state.host.querySelector('.care-list-ad-inquiry');
        assert.equal(state.zone.hidden, false);
        assert.equal(state.scripts().length, 1);
        assert.equal(inquiry.dataset.partnerPlacement, '지도모드 하단 고정');
        state.handle.click();
        assert.equal(state.body.style.getPropertyValue('--care-list-ad-space'), '28px');
        state.mode('list');
        assert.equal(state.handle.attributes['aria-expanded'], 'false');
        assert.equal(inquiry.dataset.partnerPlacement, '목록모드 하단 고정');
        state.handle.click();
        state.scope.CareListAds.setReading(true);
        state.mode('map');
        assert.equal(state.handle.attributes['aria-expanded'], 'true');
        state.handle.click();
        assert.equal(state.storage.get('careListAd:collapsed:v1'), '1');
        state.handle.click();
        assert.equal(state.storage.get('careListAd:collapsed:v1'), '0');
        assert.equal(state.scripts().length, 1);
    }
});
/** SOFTM-MAP-ANCHOR-ADS-TEST END */

/** SOFTM-MOBILE-FOCUS START 날짜:20261003 : 전체 지도 임시 접힘·수동 펼침·복귀가 광고 요청과 세션 선호를 보존하는지 검증 */
test('전체 지도는 광고를 임시로 접고 수동 펼침과 원래 선호를 각각 유지한다', () => {
    const state = setup({ list:false });
    const original = state.storage.get('careListAd:collapsed:v1');
    const requests = state.scripts().length;
    state.scope.CareListAds.setFocus(true);
    assert.equal(state.zone.dataset.expanded, 'false');
    state.handle.click();
    assert.equal(state.zone.dataset.expanded, 'true');
    state.scope.CareListAds.setFocus(true);
    assert.equal(state.zone.dataset.expanded, 'true');
    state.handle.click();
    state.scope.CareListAds.setFocus(false);
    assert.equal(state.zone.dataset.expanded, 'true');
    assert.equal(state.storage.get('careListAd:collapsed:v1'), original);
    assert.equal(state.scripts().length, requests);
    const collapsed = setup({ list:false, collapsed:true });
    collapsed.scope.CareListAds.setFocus(true);
    collapsed.handle.click();
    collapsed.scope.CareListAds.setFocus(false);
    assert.equal(collapsed.zone.dataset.expanded, 'false');
    assert.equal(collapsed.storage.get('careListAd:collapsed:v1'), '1');
});
/** SOFTM-MOBILE-FOCUS END */

/** SOFTM-ANCHOR-REAL-AD-TEST START 날짜:20261007 : 실제 광고의 지연 수신과 미노출 뒤 화면 공간 복원을 검증 */
test('광고 전용 하단은 NOAD·오류·시간 초과·잘못된 설정에서 제휴 안내 없이 공간을 반환한다', () => {
    for (const failure of ['noad', 'script', 'timeout', 'invalid']) {
        const state = setup({ mode: 'kakao', unit: failure === 'invalid' ? '' : 'DAN-testAnchorUnit' });
        const ad = state.host.querySelector('ins');
        assert.equal(state.fallback.hidden, true);
        if (failure === 'noad') state.scope.careListAnchorAdFailed(ad);
        if (failure === 'script') state.scripts()[0].onerror();
        if (failure === 'timeout') [...state.timers][0]();
        state.mode('map');
        state.scope.CareListAds.setExpanded(true);
        assert.equal(state.zone.hidden, true);
        assert.equal(state.fallback.hidden, true);
        assert.equal(state.body.style.getPropertyValue('--care-list-ad-space'), '0px');
        assert.equal(state.host.querySelector('ins'), null);
        assert.equal(state.scripts().length, failure === 'invalid' ? 0 : 1);
    }
});
test('SDK 다운로드 후 응답 대기를 새로 시작하고 정상 수신하면 제거 타이머를 취소한다', () => {
    const state = setup({ mode: 'kakao' });
    const downloadTimer = [...state.timers][0];
    state.scripts()[0].onload();
    assert.equal(state.timers.has(downloadTimer), false);
    assert.equal(state.timers.size, 1);
    state.scope.careListAnchorAdLoaded({});
    assert.equal(state.timers.size, 1);
    const ad = state.host.querySelector('ins');
    state.scope.careListAnchorAdLoaded(ad);
    assert.equal(state.timers.size, 0);
    state.scripts()[0].onload();
    assert.equal(state.timers.size, 0, '완료 콜백이 먼저 도착해도 타이머를 다시 만들지 않는다');
    state.mode('map');
    assert.equal(state.zone.hidden, false);
    assert.equal(state.host.querySelector('ins'), ad);
    assert.equal(state.scripts().length, 1);
});
/** SOFTM-ANCHOR-REAL-AD-TEST END */
