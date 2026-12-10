/** SOFTM-STITCH-CONTROLS START 날짜:20260915 : 시안의 필터 해제·전화·비교 요약을 기존 상태와 정적 자료에 연결 */
(function (root) {
    'use strict';
    async function copyPhone(value) {
        if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(value);
        const field = document.createElement('textarea'); field.value = value; field.setAttribute('readonly', ''); field.style.position = 'fixed'; field.style.opacity = '0';
        document.body.append(field); field.select();
        try { if (!document.execCommand('copy')) throw new Error('copy failed'); }
        finally { field.remove(); }
    }
    function mount(options) {
        if (document.querySelector('.stitch-compare-tray')) return;
        const filters = document.querySelector('.filters');
        const summary = document.createElement('div');
        summary.className = 'stitch-filter-summary';
        summary.setAttribute('aria-label', '적용 중인 검색조건');
        filters.append(summary);
        /** SOFTM-FILTER-DESIGN START 날짜:20260916 : 기본 검색과 상세조건을 분리하고 실제 조건 묶음 수·태그·초기화를 같은 상태에서 표시 */
        const toggle = filters.querySelector('.care-mobile-filter-toggle');
        const grid = filters.querySelector('.filter-grid');
        const toolbar = document.createElement('div'); toolbar.className = 'stitch-filter-toolbar';
        const reset = document.createElement('button'); reset.type = 'button'; reset.className = 'stitch-reset'; reset.textContent = '↻ 조건 초기화'; reset.hidden = true; // SOFTM-RESET-VISIBILITY 날짜:20261118 : 조건을 집계하기 전 초기화 버튼이 잠깐 노출되지 않도록 기본 숨김
        toolbar.append(reset); summary.before(toolbar);
        const icon = document.createElement('span'); icon.className = 'stitch-filter-icon'; icon.setAttribute('aria-hidden', 'true');
        icon.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16M8 3v6M16 9v6M10 15v6"/></svg>';
        toggle.prepend(icon);
        const desktop = matchMedia('(min-width:1001px)');
        /** SOFTM-LOCATION-TOOLBAR START 날짜:20260930 : 목록에서는 위치 찾기와 상세필터를 같은 행으로 묶고 지도 복귀 시 기존 배치를 복원 */
        /** SOFTM-PC-FILTER-ACTIONS START 날짜:20261118 : PC 지도 분할 화면에서는 상세필터를 검색어·조회와 같은 행에 두고 목록 전용 모드만 위치 도구막대를 유지 */
        const placeToggle = () => { if (document.body.dataset.careMode === 'list') toolbar.prepend(toggle); else grid.append(toggle); };
        /** SOFTM-PC-FILTER-ACTIONS END */
        desktop.addEventListener('change', placeToggle); placeToggle();
        requestAnimationFrame(placeToggle); // SOFTM-PC-FILTER-ACTIONS 날짜:20261118 : 뒤이어 복원되는 최종 지도·목록 모드로 상세필터 위치를 한 번 더 동기화
        new MutationObserver(placeToggle).observe(document.body, { attributes: true, attributeFilter: ['data-care-mode'] });
        /** SOFTM-LOCATION-TOOLBAR END */
        reset.onclick = () => {
            const groups = new Set([...filters.querySelectorAll('[data-filter].active:not([data-value="all"])')].map(node => node.dataset.filter));
            for (const key of groups) filters.querySelector(`[data-filter="${key}"][data-value="all"]`)?.click();
            if (filters.querySelector('.advanced-selected [data-remove]')) filters.querySelector('.advanced-reset')?.click();
        };
        const syncFilters = () => {
            summary.replaceChildren();
            const groups = new Map();
            for (const source of filters.querySelectorAll('[data-filter].active:not([data-value="all"])')) {
                const key = source.dataset.filter;
                if (!groups.has(key)) groups.set(key, []);
                groups.get(key).push(source);
            }
            const conditions = [...groups].map(([key, sources]) => ({
                label: sources.map(node => node.textContent.trim()).join(' / '),
                remove: () => filters.querySelector(`[data-filter="${key}"][data-value="all"]`)?.click()
            }));
            for (const source of filters.querySelectorAll('.advanced-selected [data-remove]')) {
                conditions.push({label: source.textContent.trim().replace(/×$/, '').trim(), remove: () => source.click()});
            }
            for (const condition of conditions) {
                const chip = document.createElement('button'); chip.type = 'button';
                chip.textContent = condition.label + ' ×'; chip.setAttribute('aria-label', condition.label + ' 조건 해제');
                chip.onclick = condition.remove; summary.append(chip);
            }
            toggle.dataset.filterCount = String(conditions.length);
            toggle.dispatchEvent(new Event('care-filter-count'));
            reset.disabled = !conditions.length;
            reset.hidden = !conditions.length; // SOFTM-RESET-VISIBILITY 날짜:20261118 : 실제 기본·상세조건이 있을 때만 전체 초기화 행동 표시
            filters.classList.toggle('has-active-filter-conditions', conditions.length > 0); // SOFTM-RESULT-GAP 날짜:20261118 : 조건 없는 빈 도구 행만 결과 위 공간에서 제외
            summary.hidden = !conditions.length;
            document.body.style.setProperty('--stitch-filter-summary-height', `${summary.hidden ? 0 : summary.getBoundingClientRect().height}px`);
        };
        const resize = new ResizeObserver(() => document.body.style.setProperty('--stitch-filter-summary-height', `${summary.hidden ? 0 : summary.getBoundingClientRect().height}px`));
        resize.observe(summary);
        new MutationObserver(syncFilters).observe(document.getElementById('filterLines'), {subtree:true, attributes:true, attributeFilter:['class']});
        new MutationObserver(syncFilters).observe(document.getElementById('advancedSearch'), {subtree:true, childList:true});
        syncFilters();
        /** SOFTM-FILTER-DESIGN END */
        const tray = document.createElement('section'); tray.className = 'stitch-compare-tray'; tray.setAttribute('aria-label', '비교함 요약');
        tray.innerHTML = '<button type="button" class="care-tray-saved" data-stitch-saved><strong></strong><span class="care-tray-institutions"></span></button><button type="button" data-route-edit>방문 경로</button><button type="button" data-basket-open>비교하기</button><button type="button" data-basket-clear aria-label="비교함 모두 비우기">비우기</button>';
        document.body.append(tray);
        // SOFTM-TRAY-DISMISS 날짜:20261210 : 닫기는 저장 자료를 지우지 않고 요약 트레이만 숨김
        let dismissedBasket = null;
        const dismiss=document.createElement('button');dismiss.type='button';dismiss.className='care-tray-close';dismiss.textContent='×';dismiss.setAttribute('aria-label','비교함 요약 닫기');tray.append(dismiss);
        const restore=document.createElement('button');restore.type='button';restore.className='care-tray-restore';restore.hidden=true;restore.textContent='비교 요약 열기';restore.setAttribute('aria-label','닫은 비교함 요약 다시 열기');document.body.append(restore);
        dismiss.onclick=()=>{dismissedBasket=JSON.stringify(root.CareMapExperience.rows().map(row=>String(row.i)));syncBasket();restore.focus({preventScroll:true});};
        restore.onclick=()=>{dismissedBasket=null;syncBasket();dismiss.focus({preventScroll:true});};
        // 목록의 실측 위치를 사용해 지도 분할·전체 목록·창 크기 변경을 함께 반영한다.
        const resultPanel=document.querySelector('.results');
        const alignTray=()=>{
            const rect=resultPanel?.getBoundingClientRect();
            if(!rect||!rect.width)return;
            const width=Math.max(0,Math.min(760,rect.width-24));
            tray.style.setProperty('--care-tray-left',`${rect.left+(rect.width-width)/2}px`);
            tray.style.setProperty('--care-tray-width',`${width}px`);
            tray.classList.toggle('care-tray-narrow',Math.min(width,innerWidth-16)<540);
        };
        const scheduleTray=()=>requestAnimationFrame(alignTray);
        if(resultPanel)new ResizeObserver(scheduleTray).observe(resultPanel);
        new MutationObserver(scheduleTray).observe(document.body,{attributes:true,attributeFilter:['data-care-mode','data-care-sheet','class']});
        root.addEventListener('resize',scheduleTray);alignTray();

        /** SOFTM-GUIDED-COMPARE START 날짜:20261119 : 화면 하단 요약 버튼도 실제 담은 기관 패널의 검증된 비교·비우기 동작을 재사용 */
        // 비교·방문 경로는 map-experience의 공통 클릭 처리기로 한 번만 실행한다.

        /** SOFTM-GUIDED-COMPARE END */
        /** SOFTM-COMPARE-SAVED START 날짜:20261007 : 비교 안내와 비교표에서 담은 기관 목록으로 곧바로 돌아가도록 같은 작업 전환 사용 */
        document.querySelectorAll('[data-stitch-saved]').forEach(button => {
            button.onclick = () => {
                if (!document.getElementById('compareLayer').hidden) document.getElementById('compareClose').click();
                document.getElementById('careSavedTab').click();
                requestAnimationFrame(() => document.querySelector('#careSavedPanel .care-saved-heading h2')?.focus({ preventScroll: true }));
            };
        });
        /** SOFTM-COMPARE-SAVED END */
        const shortcut = document.createElement('button'); shortcut.type = 'button'; shortcut.className = 'stitch-saved-shortcut'; shortcut.dataset.workspace = 'saved';
        document.querySelector('.select-tools').append(shortcut);
        const syncBasket = () => {
            const rows = root.CareMapExperience.rows();
            tray.hidden = !rows.length || document.body.dataset.careWorkspace !== 'search' || dismissedBasket===JSON.stringify(rows.map(row=>String(row.i)));
            restore.hidden=!rows.length||document.body.dataset.careWorkspace!=='search'||!tray.hidden;
            restore.textContent=`비교 요약 ${rows.length}곳 열기`;
            tray.querySelector('strong').textContent = `비교함 ${rows.length}곳`;
            document.body.classList.toggle('has-care-comparison-tray',!tray.hidden);
            const chips=tray.querySelector('.care-tray-institutions');chips.replaceChildren();
            for(const row of rows){
                const chip=document.createElement('span');chip.className='care-tray-institution';chip.title=row.n;
                const badge=document.createElement('span');badge.className='care-tray-grade';badge.textContent=/^[A-E]$/.test(row.g)?row.g:'♥';badge.setAttribute('aria-hidden','true');
                const name=document.createElement('span');name.className='care-tray-name';name.textContent=row.n;
                chip.append(badge,name);chips.append(chip);
            }
            tray.querySelector('[data-stitch-saved]').setAttribute('aria-label',`담은 기관 ${rows.length}곳 보기: ${rows.map(row=>row.n).join(', ')}`);
            tray.querySelector('[data-basket-open]').textContent = '비교하기'; tray.querySelector('[data-basket-open]').disabled = rows.length < 2; // SOFTM-GUIDED-COMPARE 날짜:20261119 : 여러 후보 중 세 곳 비교 진입 조건을 고정 트레이에서도 동일하게 표시
            shortcut.textContent = `담은 비교함 ${rows.length}곳 보기`;
        };
        new MutationObserver(syncBasket).observe(document.querySelector('#careSavedTab [data-saved-count]'), {childList:true, subtree:true, characterData:true});
        new MutationObserver(syncBasket).observe(document.body, {attributes:true, attributeFilter:['data-care-workspace']});
        syncBasket();
        /** SOFTM-PHONE-ONE-TAP START 날짜:20261126 : 카드에 번호를 먼저 표시하고 한 번의 선택으로 시스템 전화 화면을 열도록 실제 tel 링크로 교체 */
        const listHost = document.getElementById('list');
        async function hydratePhone(button) {
            if (!button?.isConnected || button.dataset.phoneLoading === 'true') return null;
            button.dataset.phoneLoading = 'true'; button.disabled = true;
            const output = button.closest('.row')?.querySelector('[data-phone-result]');
            try {
                const phone = String(await options.phone(button.dataset.stitchPhone) || '').trim();
                if (!button.isConnected) return null;
                const number = phone.replace(/[^0-9+]/g, '');
                if (number.length < 8) {
                    button.textContent = '전화번호 미공개'; button.setAttribute('aria-label', '공개된 전화번호 없음');
                    if (output) { output.hidden = false; output.textContent = '공개된 전화번호가 없습니다. 기관 상세에서 공단 원문을 확인해 주세요.'; }
                    return null;
                }
                const link = document.createElement('a');
                link.className = button.className; link.dataset.stitchPhoneLink = button.dataset.stitchPhone;
                link.href = `tel:${number}`; link.textContent = phone;
                link.setAttribute('aria-label', `${phone}로 전화하기`); link.title = `${phone}로 전화하기`;
                if (output) { output.hidden = true; output.replaceChildren(); }
                button.replaceWith(link); return link;
            } catch (_) {
                if (button.isConnected) { button.disabled = false; button.textContent = '전화번호 다시 확인'; button.setAttribute('aria-label', '전화번호 다시 확인'); }
                if (output) { output.hidden = false; output.textContent = '전화번호를 불러오지 못했습니다. 다시 확인해 주세요.'; }
                return null;
            } finally { if (button.isConnected) { button.disabled = false; delete button.dataset.phoneLoading; } }
        }
        const hydratePhones = () => listHost.querySelectorAll('[data-stitch-phone]').forEach(button => { void hydratePhone(button); });
        new MutationObserver(hydratePhones).observe(listHost, { childList: true, subtree: true });
        hydratePhones();
        listHost.addEventListener('click', async event => {
            const link = event.target.closest('[data-stitch-phone-link]');
            if (link) { root.dispatchEvent(new CustomEvent('care:phone-click', { detail: { institutionId: link.dataset.stitchPhoneLink } })); return; }
            const button = event.target.closest('[data-stitch-phone]');
            if (!button || button.disabled) return;
            event.preventDefault(); const hydrated = await hydratePhone(button); if (hydrated) root.location.href = hydrated.href;
        });
        /** SOFTM-PHONE-ONE-TAP END */
    }
    root.StitchControls = Object.freeze({mount});
})(globalThis);
/** SOFTM-STITCH-CONTROLS END */
