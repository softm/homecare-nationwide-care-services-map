/** SOFTM-NAV-MENU START 날짜:20260914 : 보조 탐색 도구를 검색 결과 밖으로 모으고 기존 기능의 클릭 처리를 재사용 */
(function () {
    'use strict';
    const trigger = document.createElement('button');
    trigger.type = 'button'; trigger.className = 'care-menu-trigger';
    trigger.setAttribute('aria-label', '전체 메뉴 열기'); trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-controls', 'careNavigationMenu'); trigger.setAttribute('aria-expanded', 'false');
    trigger.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
    const menu = document.createElement('dialog'); menu.id = 'careNavigationMenu'; menu.className = 'care-navigation-menu';
    menu.setAttribute('aria-labelledby', 'careNavigationTitle');
    menu.innerHTML = '<header><h2 id="careNavigationTitle">돌봄한눈 메뉴</h2><button type="button" aria-label="전체 메뉴 닫기">×</button></header><nav aria-label="보조 탐색"><h3>더 살펴보기</h3></nav>';
    const entries = [
        ['맞춤찾기', '내 상황에 맞는 기관 조건을 선택해요', '.care-match-start', '✓'], // SOFTM-MENU-CONSISTENCY 날짜:20261210 : 상단 메뉴와 같은 이름 사용
        ['사진 찾기', '기관 사진을 살펴보고 비교해요', '.care-photo-map-entry', '▧'], // SOFTM-PHOTO-DIRECT 날짜:20260930 : 지도 선행 없이 사진을 볼 수 있는 실제 동선으로 안내
        ['담은기관', '담은 기관을 확인해요', '.hc-nav a[href^="care-saved.html"]', '▣'], // SOFTM-MENU-SAVED 날짜:20261210 : 중복 분석 진입점 대신 담은 기관 연결
        ['수요·공급 지도', '돌봄기관이 부족할 가능성이 큰 지역을 살펴봐요', 'a[href="care-gap-map.html"]', '▦'], // SOFTM-CARE-GAP-ENTRY 날짜:20261123 : 모바일에서도 숨겨진 헤더 링크를 공용 메뉴로 연결
        ['이용 안내', '현재 돌봄 유형의 이용 방법을 확인해요', '.care-context-links .care-context-guide', '?'],
        ['서비스 소개', '돌봄한눈과 자료 출처를 알아봐요', '.care-context-links a[href="about.html"]', 'ⓘ']
    ];
    function close(restore = true) { menu.close(); trigger.setAttribute('aria-expanded', 'false'); if (restore) trigger.focus({ preventScroll: true }); }
    for (const [label, description, selector, icon] of entries) {
        const button = document.createElement('button'); button.type = 'button'; button.dataset.menuTarget = selector;
        button.innerHTML = `<span class="care-menu-icon" aria-hidden="true">${icon}</span><span><strong>${label}</strong><small>${description}</small></span><span aria-hidden="true">›</span>`;
        button.onclick = () => { const target = document.querySelector(selector); if (!target) return; close(false); target.click(); const message = document.querySelector('.care-photo-map-status')?.textContent; if (selector === '.care-photo-map-entry' && message) { menu.querySelector('[role="status"]').textContent = message; menu.showModal(); trigger.setAttribute('aria-expanded', 'true'); } };
        menu.querySelector('nav').append(button);
    }
    /** SOFTM-PRIVACY-LINK START 날짜:20261001 : 앱 안에서도 개인정보 안내에 상시 접근 */
    const privacy = document.createElement('a'); privacy.href = 'privacy.html';
    privacy.textContent = '개인정보처리방침'; privacy.style.cssText = 'display:block;padding:16px;color:inherit';
    menu.querySelector('nav').append(privacy);
    /** SOFTM-PRIVACY-LINK END */
    trigger.onclick = () => {
        for (const button of menu.querySelectorAll('[data-menu-target]')) button.disabled = !document.querySelector(button.dataset.menuTarget);
        menu.showModal(); trigger.setAttribute('aria-expanded', 'true');
    };
    menu.querySelector('header button').onclick = () => close();
    menu.addEventListener('cancel', event => { event.preventDefault(); close(); });
    menu.addEventListener('click', event => { if (event.target === menu) { const r = menu.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close(); } });
    new MutationObserver(() => { if (menu.open) for (const button of menu.querySelectorAll('[data-menu-target]')) button.disabled = !document.querySelector(button.dataset.menuTarget); }).observe(document.body, { childList: true, subtree: true });
    menu.addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation(); });
    const status = document.createElement('p'); status.setAttribute('role', 'status'); menu.append(status);
    /** SOFTM-MENU-LEFT START 날짜:20260915 : 키보드 탐색도 화면의 햄버거·로고 순서와 일치 */
    const header = document.querySelector('.stitch-app-header');
    if (header) header.prepend(trigger); else document.body.append(trigger);
    document.body.append(menu); document.body.classList.add('care-has-navigation');
    /** SOFTM-MENU-LEFT END */
})();
/** SOFTM-NAV-MENU END */
