/** SOFTM-DETAIL-LAYOUT START 날짜:20260911 : 주소 복사와 실제 목적지 내비 연결을 두 지도에서 일관되게 제공 */
(() => {
    const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    /** SOFTM-MAP-LINK START 날짜:20260911 : 기관명과 주소를 합친 과도한 검색조건 대신 주소 또는 정확한 좌표를 전달 */
    function externalMaps(c, point) {
        const query = String(c.a || '').trim() || String(c.n || '').trim();
        const valid = point && Number.isFinite(point.lat) && Number.isFinite(point.lng) && point.lat >= 31.43 && point.lat <= 44.35 && point.lng >= 122.37 && point.lng <= 132;
        return {
            naver: `https://map.naver.com/p/search/${encodeURIComponent(query)}`,
            kakao: valid ? `https://map.kakao.com/link/map/${encodeURIComponent(c.n || query)},${point.lat},${point.lng}` : `https://map.kakao.com/link/search/${encodeURIComponent(query)}`
        };
    }
    /** SOFTM-MAP-LINK END */
    function links(c, point, ua = navigator.userAgent) {
        const valid = point && Number.isFinite(point.lat) && Number.isFinite(point.lng) && point.lat >= 31.43 && point.lat <= 44.35 && point.lng >= 122.37 && point.lng <= 132;
        const web = valid ? `https://map.kakao.com/link/to/${encodeURIComponent(c.n)},${point.lat},${point.lng}` : `https://map.naver.com/p/search/${encodeURIComponent(c.a || c.n)}`;
        if (!valid) return { href: web, web, label: '주소로 지도 검색' };
        const query = new URLSearchParams({dlat:point.lat, dlng:point.lng, dname:c.n, appname:'https://dolbomhannun.kr'}).toString(); // SOFTM-DOMAIN-MIGRATION 날짜:20261124 : 외부 길안내에도 새 서비스 주소를 앱 식별자로 전달
        if (/Android/i.test(ua)) return {href:`intent://navigation?${query}#Intent;scheme=nmap;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;package=com.nhn.android.nmap;S.browser_fallback_url=${encodeURIComponent(web)};end`, web, label:'네이버 내비 길안내'};
        if (/iPhone|iPad|iPod/i.test(ua)) return {href:`nmap://navigation?${query}`, web, label:'네이버 내비 길안내'};
        return {href:web, web, label:'길안내'};
    }
    /** SOFTM-CONTACT-INFO START 날짜:20261129 : 주소와 등록 연락처를 같은 기호와 읽을 수 있는 이름으로 표시 */
    const contactIcons = {
        address: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
        phone: '<path d="m5 3 3-1 3 6-2 2a15 15 0 0 0 5 5l2-2 6 3-1 3c-.4 1.3-1.8 2-3.1 1.7C10.2 18.9 4.8 13.4 3.2 6.1 3 4.8 3.7 3.5 5 3Z"/>',
        hours: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
        email: '<rect x="2.5" y="4.5" width="19" height="15" rx="2"/><path d="m3.5 6 8.5 6 8.5-6"/>',
        website: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
        parking: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9.5 17V7.5H13a3 3 0 0 1 0 6H9.5"/>'
    };
    function contactIcon(key) {
        return `<svg class="care-contact-icon" data-icon="${key}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${contactIcons[key]}</svg>`;
    }
    function address(c, point, type = 'daycare') {
        return `<div class="care-detail-address">
            <div class="care-contact-address-line">
                <span class="care-detail-label">${contactIcon('address')}주소</span>
                <div class="care-detail-address-content"><span>${escape(c.a || '주소 미공개')}</span></div>
            </div>
            <div class="care-address-toolbar">${popupButton(c,point)}<button type="button" data-care-address="${escape(c.a || '')}" aria-label="주소 복사" ${c.a?'':'disabled'}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/></svg><span>주소 복사</span></button>${shareButton(c,type)}</div>
            <span class="care-detail-address-status" role="status"></span>
        </div>`;
    }
    /** SOFTM-CONTACT-INFO END */
    /** SOFTM-LIST-NAVIGATION START 날짜:20260911 : 목록에서 목적지 행동을 아이콘과 문구가 함께 있는 버튼으로 바로 인식하도록 제공 */
    function listButton(c, point) {
        const route = links(c, point);
        const external = route.href.startsWith('https:') ? 'target="_blank" rel="noopener"' : '';
        return `<a class="care-list-navigation" href="${escape(route.href)}" data-care-nav data-web-fallback="${escape(route.web)}" aria-label="${escape(c.n)} ${route.label}" title="${route.label}" onclick="event.stopPropagation()" ${external}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m21 3-7 18-3-8-8-3Z"/></svg><span>길안내</span></a>`;
    }
    /** SOFTM-LIST-NAVIGATION END */
    /** SOFTM-POPUP-NAVIGATION START 날짜:20260914 : 아이콘과 문구를 함께 표시해 팝업에서도 길안내 행동을 명확히 식별 */
    function popupButton(c, point) {
        const route = links(c, point);
        const external = route.href.startsWith('https:') ? 'target="_blank" rel="noopener"' : '';
        return `<a class="care-popup-navigation" href="${escape(route.href)}" data-care-nav data-web-fallback="${escape(route.web)}" aria-label="${escape(c.n)} ${route.label}" title="${route.label}" onclick="event.stopPropagation()" ${external}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m21 3-7 18-3-8-8-3Z"/></svg><span>길안내</span></a>`;
    }
    /** SOFTM-POPUP-NAVIGATION END */
    /** SOFTM-INSTITUTION-SHARE START 날짜:20260914 : 검색조건이나 사용자 위치 없이 선택한 기관 상세를 바로 여는 공개 링크만 공유 */
    function institutionUrl(c, type) {
        return `https://dolbomhannun.kr/index.html?${new URLSearchParams({type, institution:String(c.i)})}`; // SOFTM-DOMAIN-MIGRATION 날짜:20261124 : 기관 공유 링크를 새 공식 도메인으로 생성
    }
    function shareButton(c, type) {
        return `<button type="button" class="care-popup-share" data-institution-share="${escape(institutionUrl(c,type))}" data-share-name="${escape(c.n)}" data-share-address="${escape(c.a || '')}" aria-label="${escape(c.n)} 기관 정보 공유"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.7 10.7 6.6-4.2M8.7 13.3l6.6 4.2"/></svg><span aria-live="polite">공유</span></button>`;
    }
    async function shareInstitution(button) {
        if (button.disabled) return;
        button.disabled = true;
        const label=button.querySelector('span');
        const data={title:button.dataset.shareName,url:button.dataset.institutionShare}; // SOFTM-POPUP-SHARE 날짜:20260916 : 공유 앱이 기관명·주소를 URL 뒤에 합쳐 기관기호를 손상하지 않도록 본문 제외
        try {
            if (navigator.share) {
                try { await navigator.share(data); label.textContent='공유 완료'; return; }
                catch(error) { if(error?.name==='AbortError') return; }
            }
            await navigator.clipboard.writeText(data.url);
            label.textContent='복사됨';
        } catch { label.textContent='재시도'; }
        finally { button.disabled=false; setTimeout(()=>{if(button.isConnected)label.textContent='공유';},2500); }
    }
    /** SOFTM-INSTITUTION-SHARE END */
    /** SOFTM-POPUP-SHARE START 날짜:20260916 : 팝업을 보는 중 지도 공유를 눌러도 현재 기관의 직접 링크를 전달 */
    document.addEventListener('click', event => {
        if (!event.target.closest('#shareBtn,.map-share-icon')) return;
        const share = [...document.querySelectorAll('[data-institution-share]')].find(button => button.getClientRects().length && getComputedStyle(button).visibility !== 'hidden');
        if (!share) return;
        event.preventDefault(); event.stopImmediatePropagation();
        void shareInstitution(share);
    }, true);
    /** SOFTM-POPUP-SHARE END */
    document.addEventListener('click', async event => {
        /** SOFTM-INSTITUTION-SHARE START 날짜:20260914 : 공유 조작이 기관 선택이나 팝업 닫기로 전파되지 않도록 처리 */
        const share = event.target.closest('[data-institution-share]');
        if (share) { event.preventDefault(); event.stopPropagation(); await shareInstitution(share); return; }
        /** SOFTM-INSTITUTION-SHARE END */
        const button = event.target.closest('[data-care-address]');
        if (button) {
            event.stopPropagation();
            const status = button.closest('.care-detail-address').querySelector('[role="status"]');
            try { await navigator.clipboard.writeText(button.dataset.careAddress); status.textContent = '주소를 복사했습니다.'; }
            catch { status.textContent = '복사하지 못했습니다. 주소를 길게 눌러 복사해 주세요.'; }
        }
        const nav = event.target.closest('[data-care-nav]');
        if (nav?.getAttribute('href').startsWith('nmap:')) {
            const status = nav.closest('.care-detail-address')?.querySelector('[role="status"]'); // SOFTM-LIST-NAVIGATION 날짜:20260911 : 목록 버튼에는 상세 주소 상태 영역이 없어도 내비 연결을 중단하지 않음
            if (status) {
                status.replaceChildren(document.createTextNode('앱이 열리지 않으면 '));
                const fallback = document.createElement('a'); fallback.href = nav.dataset.webFallback;
                fallback.target = '_blank'; fallback.rel = 'noopener'; fallback.textContent = '웹 길안내'; status.append(fallback);
            }
        }
    });
    /** SOFTM-DETAIL-NAV START 날짜:20261007 : 버튼 영역 없이 스와이프 탐색에 필요한 이웃 기관만 유지 */
    let detailNavigation = null;
    function navigation(c, rows, open) {
        const index = rows.findIndex(row => row.i === c.i);
        detailNavigation = { id: c.i, previous: index > 0 ? rows[index - 1] : null, next: index >= 0 ? rows[index + 1] : null, open };
    }
    /** SOFTM-DETAIL-NAV END */
    /** SOFTM-DETAIL-SWIPE START 날짜:20261007 : 옆 기관의 실제 요약과 손가락을 따라오는 카드로 가로 탐색을 드러냄 */
    function swipeStep(dx, dy, elapsed) {
        if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.6) return null;
        return dx < 0 ? 'next' : 'previous';
    }
    let swipe = null, suppressClickUntil = 0, swipeBusyUntil = 0;
    const swipeHost = target => target.closest?.('#detailSheet');
    function moveCard(host, dx, dragging = false) {
        host.classList.toggle('care-detail-dragging', dragging);
        host.style.translate = `${dx}px 0`;
        document.querySelectorAll('.care-detail-peek').forEach(card => {
            card.classList.toggle('care-detail-dragging', dragging);
            card.style.translate = `${dx}px 0`;
        });
    }
    function syncPeeks() {
        const host = document.querySelector('#detailSheet');
        if (!host) return;
        const visible = !host.hidden && getComputedStyle(host).visibility !== 'hidden' && innerWidth <= 1000;
        const rect = {left:host.offsetLeft, right:host.offsetLeft+host.offsetWidth, top:host.offsetTop, width:host.offsetWidth, height:host.offsetHeight};
        for (const direction of ['previous','next']) {
            let card = document.querySelector(`.care-detail-peek[data-direction="${direction}"]`);
            if (!card) {
                card = document.createElement('aside');
                card.className = 'care-detail-peek'; card.dataset.direction = direction;
                card.setAttribute('aria-hidden','true'); document.body.append(card);
            }
            const row = detailNavigation?.[direction];
            card.hidden = !visible || !row;
            if (!row) continue;
            card.innerHTML = `<small>${direction === 'previous' ? '이전 기관' : '다음 기관'}</small><strong>${escape(row.n)}</strong><p>${escape(row.a || '')}</p>`;
            card.style.width = `${rect.width}px`;
            card.style.height = `${rect.height}px`;
            card.style.top = `${rect.top}px`;
            card.style.left = `${direction === 'previous' ? rect.left - rect.width - 8 : rect.right + 8}px`;
        }
    }
    document.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'touch') return; // SOFTM-TOUCH-SWIPE 날짜:20261210 : PC의 텍스트 드래그가 기관 이동으로 처리되지 않도록 터치 제스처만 허용
        if (swipe || event.isPrimary === false) { if(swipe) moveCard(swipe.host,0); swipe = null; return; }
        const host = swipeHost(event.target);
        if (!host || host.hidden || event.button !== 0 || Date.now() < swipeBusyUntil || !detailNavigation) return;
        if (event.target.closest('button,a,input,select,textarea,[role="tab"],img,video,canvas,.photo-viewer,[data-photo-index]')) return;
        for (let node = event.target; node && node !== host; node = node.parentElement) {
            if (node.scrollWidth > node.clientWidth + 4 && ['auto','scroll'].includes(getComputedStyle(node).overflowX)) return;
        }
        swipe = { pointer:event.pointerId, x:event.clientX, y:event.clientY, time:Date.now(), host, state:detailNavigation };
    }, { passive:true });
    document.addEventListener('pointermove', event => {
        if (!swipe || swipe.pointer !== event.pointerId) return;
        const dx = event.clientX - swipe.x, dy = event.clientY - swipe.y;
        if (!swipe.locked && Math.abs(dy) > 16 && Math.abs(dy) > Math.abs(dx)) { moveCard(swipe.host,0); swipe = null; return; }
        if (!swipe.locked && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)*1.6) {
            swipe.locked = true;
            swipe.host.setPointerCapture?.(event.pointerId);
        }
        if (!swipe.locked) return;
        event.preventDefault();
        const available = swipe.state[dx < 0 ? 'next' : 'previous'];
        moveCard(swipe.host, available ? dx : dx * .2, true);
    }, { passive:false });
    document.addEventListener('pointerup', event => {
        const start = swipe; swipe = null;
        if (!start || start.pointer !== event.pointerId) return;
        const step = swipeStep(event.clientX-start.x,event.clientY-start.y,Date.now()-start.time);
        const target = step && start.state[step];
        if (start.locked) suppressClickUntil = Date.now()+500;
        if (!start.locked || !target || start.host.hidden || start.state !== detailNavigation) { moveCard(start.host,0); return; }
        swipeBusyUntil = Date.now()+800;
        moveCard(start.host,(step === 'next' ? -1 : 1)*(start.host.offsetWidth+8));
        setTimeout(() => {
            moveCard(start.host,0,true);
            if (!start.host.hidden && start.state === detailNavigation) start.state.open(target.i);
            requestAnimationFrame(() => moveCard(start.host,0));
        },180);
    }, { passive:true });
    document.addEventListener('pointercancel', () => { if(swipe) moveCard(swipe.host,0); swipe = null; }, { passive:true });
    document.addEventListener('click', event => {
        if (Date.now() < suppressClickUntil && swipeHost(event.target)) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
    /** SOFTM-DETAIL-SWIPE END */

    /** SOFTM-POPUP-CONTEXT START 날짜:20260924 : 화면 크기와 무관하게 닫기·탭을 찾고 긴 제목 아래 판단 정보를 이어서 읽도록 구성 */
    const sheets = new Map();
    function scroller(node) {
        return node?.closest('.care-detail-scroll') || node?.querySelector('.care-detail-scroll') || node;
    }
    function refresh(sheet) {
        const state = sheets.get(sheet);
        if (!state) return;
        const host = sheet.id === 'detailSheet' ? sheet : sheet.querySelector('.popup');
        if (!host || host.querySelector('.care-detail-scroll')) return;
        const head = host.querySelector('.care-compact-head');
        const body = host.querySelector('.detail-body,.popup-body');
        if (!head || !body) return;
        const scroll = document.createElement('div');
        scroll.className = 'care-detail-scroll';
        host.insertBefore(scroll, head);
        scroll.append(head, body);
        state.savedScroll = null;
        sheet.dataset.detailAtTop = 'true';
        const title = head.querySelector('h3');
        if (title) {
            if (!title.id) title.id = 'careDaycareDetailName';
            sheet.setAttribute('aria-labelledby', title.id);
        }
        scroll.addEventListener('scroll', () => {
            const pastTitle = scroll.scrollTop > head.offsetHeight;
            state.label.textContent = pastTitle ? title?.textContent || '' : ''; // SOFTM-DETAIL-LABEL 날짜:20261210 : 스크롤한 경우에만 기관명 표시
            sheet.dataset.detailAtTop = String(scroll.scrollTop < 12);
            state.label.title = title?.textContent || '기관 정보';
        }, { passive: true });
        for (const name of ['wheel', 'touchstart', 'pointerdown', 'keydown']) scroll.addEventListener(name, () => { state.savedScroll = null; }, { passive: true });
    }
    function beginInstitution(sheet) {
        const state = sheets.get(sheet);
        if (!state) return;
        state.savedScroll = null;
        sheet.dataset.detailAtTop = 'true';
        if (scroller(sheet)) scroller(sheet).scrollTop = 0;
        state.label.textContent = ''; // SOFTM-DETAIL-LABEL 날짜:20261210 : 핵심 정보 안내 제거
    }
    function reset(sheet) {
        beginInstitution(sheet);
        sheets.get(sheet)?.setExpanded(false);
    }
    function isExpanded(sheet) { return sheet?.dataset.detailExpanded === 'true'; }
    function setExpanded(sheet, expanded, {notify=false,source='program'}={}) {
        const state = sheets.get(sheet);
        if (!state || isExpanded(sheet) === Boolean(expanded)) return;
        const scroll = scroller(sheet), before = scroll?.scrollTop || 0;
        if (expanded) state.savedScroll = before;
        state.setExpanded(Boolean(expanded));
        if (scroll) scroll.scrollTop = expanded ? before : state.savedScroll ?? before;
        if (!expanded) state.savedScroll = null;
        if (notify) sheet.dispatchEvent(new CustomEvent('care:detail-expanded-change',{bubbles:true,detail:{expanded:Boolean(expanded),source}}));
    }
    function focus(sheet) {
        const state = sheets.get(sheet);
        if (state && !document.querySelector('dialog[open]')) state.close.focus({ preventScroll: true });
    }
    function installDetailResize() {
        /** SOFTM-DETAIL-PEEK START 날짜:20261007 : 닫기·크기 변경·기관 전환과 양옆 미리보기의 표시 상태를 동기화 */
        const detail = document.querySelector('#detailSheet');
        if (detail) {
            new MutationObserver(() => { if (!swipe) syncPeeks(); }).observe(detail,{attributes:true,attributeFilter:['hidden','style','data-detail-expanded'],childList:true,subtree:true});
            new ResizeObserver(() => { if (!swipe) syncPeeks(); }).observe(detail);
            window.addEventListener('resize',syncPeeks);
        }
        /** SOFTM-DETAIL-PEEK END */
        for (const [selector, closeSelector, contentId] of [
            ['#detailSheet', '#detailClose', 'detailBody'],
            ['.mobile-popup-sheet', '#mobilePopupDismiss', 'mobilePopupContent']
        ]) {
            const sheet = document.querySelector(selector);
            const close = document.querySelector(closeSelector);
            if (!sheet || !close) continue;
            const bar = document.createElement('div');
            bar.className = 'care-detail-toolbar';
            bar.setAttribute('role', 'group');
            bar.setAttribute('aria-label', '기관 상세 화면 조작');
            const label = document.createElement('span');
            label.className = 'care-detail-context';
            label.textContent = ''; // SOFTM-DETAIL-LABEL 날짜:20261210 : 반복 안내 제거
            const toggle = document.createElement('button');
            toggle.type = 'button';
            toggle.className = 'care-detail-resize';
            toggle.setAttribute('aria-controls', contentId);
            /** SOFTM-MOBILE-DETAIL-READING START 날짜:20261129 : 전체 크기와 작은 시트의 전환은 기관명이 긴 화면에서도 독립 조작으로 제공 */
            const resizeText = document.createElement('span');
            toggle.innerHTML = '<svg class="care-detail-size-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="enlarge" d="M15 3h6v6m0-6-7 7M9 21H3v-6m0 6 7-7"/><path class="reduce" d="M21 3l-7 7m0-6v6h6M3 21l7-7m-6 0h6v6"/></svg>';
            toggle.append(resizeText);
            const state = { label, close, savedScroll: null, setExpanded(expanded) {
                sheet.dataset.detailExpanded = String(expanded);
                toggle.setAttribute('aria-expanded', String(expanded));
                resizeText.textContent = '상세';
                const actionLabel = expanded ? '지도 넓게 보기' : '상세 크게 보기';
                toggle.title = actionLabel;
                toggle.setAttribute('aria-label', actionLabel);
            } };
            /** SOFTM-MOBILE-DETAIL-READING END */
            sheets.set(sheet, state);
            toggle.addEventListener('click', event => {
                event.stopPropagation();
                const expanded = sheet.dataset.detailExpanded !== 'true';
                setExpanded(sheet,expanded,{notify:true,source:'button'});
            });
            bar.append(label, toggle, close);
            /** SOFTM-MOBILE-DETAIL-DRAG START 날짜:20261205 : 버튼을 누르기 어려운 모바일에서도 상단 바를 위·아래로 밀어 두 단계 전환 */
            let verticalDrag = null;
            bar.addEventListener('pointerdown', event => {
                if (event.isPrimary === false || event.button !== 0 || event.target.closest('button,a,input,select,textarea')) return;
                verticalDrag = {id:event.pointerId,y:event.clientY};
                bar.setPointerCapture?.(event.pointerId);
            });
            bar.addEventListener('pointerup', event => {
                if (!verticalDrag || verticalDrag.id !== event.pointerId) return;
                const dy = event.clientY - verticalDrag.y; verticalDrag = null;
                if (Math.abs(dy) < 48) return;
                setExpanded(sheet,dy < 0,{notify:true,source:'drag'});
            });
            bar.addEventListener('pointercancel',()=>{verticalDrag=null;});
            /** SOFTM-MOBILE-DETAIL-DRAG END */
            sheet.prepend(bar);
            sheet.setAttribute('role', 'dialog');
            sheet.setAttribute('aria-modal', 'false');
            state.setExpanded(false);
            refresh(sheet);
            if (sheet.id !== 'detailSheet') new MutationObserver(() => refresh(sheet)).observe(document.getElementById(contentId), { childList: true });
        }
    }
    document.addEventListener('keydown', event => {
        if (event.defaultPrevented || document.querySelector('dialog[open]')) return;
        const tab = event.target.closest('[data-detail-view],[data-daycare-tab]');
        if (!tab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        const tabs = [...tab.parentElement.querySelectorAll('button')];
        const index = tabs.indexOf(tab);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        event.preventDefault();
        tabs[next].click();
        tabs[next].focus({ preventScroll: true });
    });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installDetailResize, { once: true });
    else installDetailResize();
    /** SOFTM-POPUP-CONTEXT END */
    window.CareDetailLayout = {swipeStep,scroller, refresh, reset, focus, beginInstitution, navigation, setExpanded, isExpanded, address, contactIcon, listButton, popupButton, shareButton, institutionUrl, links, externalMaps}; // SOFTM-MOBILE-DETAIL 날짜:20261205 : 두 단계 상세 상태를 버튼·드래그·뒤로가기에서 같은 함수로 제어
})();
/** SOFTM-DETAIL-LAYOUT END */
