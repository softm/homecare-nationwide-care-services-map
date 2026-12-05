/** SOFTM-FACILITY-BADGES START 날짜:20261205 : 전체 상세 상단에 실제 돌봄 유형과 공공자료로 확인된 특성만 구분해 표시 */
(function (root) {
    'use strict';

    const TYPE_FALLBACKS = Object.freeze({
        facility: '요양원', daycare: '주·야간보호', 'home-care': '방문요양',
        'home-nursing': '방문간호', 'home-bath': '방문목욕', 'short-stay': '단기보호',
        'welfare-equipment': '복지용구', dementia: '치매전담형', 'nursing-hospital': '요양병원'
    });
    const FEATURE_LABELS = Object.freeze({
        dementia: '치매전담형', cognitive: '인지활동형 프로그램',
        first: '최초 치매수급자 방문간호', respite: '가족휴가제 급여 제공',
        integrated: '통합재가서비스', pilot: '단기보호 시범사업'
    });
    const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
    const normalizedName = row => String(row?.tn || '').replace(/[\s·ㆍ]/g, '');

    function typeLabel(row, type) {
        const name = normalizedName(row);
        if (/공동생활가정/.test(name)) return '공동생활가정';
        if (/주.?야간보호/.test(name)) return '주·야간보호';
        if (/방문요양/.test(name)) return '방문요양';
        if (/방문간호/.test(name)) return '방문간호';
        if (/방문목욕/.test(name)) return '방문목욕';
        if (/단기보호/.test(name)) return '단기보호';
        if (/복지용구/.test(name)) return '복지용구';
        if (/요양병원/.test(name)) return '요양병원';
        if (/노인요양시설|요양시설/.test(name)) return '요양원';
        return TYPE_FALLBACKS[type] || '돌봄기관';
    }

    function characteristics(row, type, confirmedItems = []) {
        const items = confirmedItems.map(item => ({ key: `service-${item.id}`, label: FEATURE_LABELS[item.id] || item.label }));
        const name = normalizedName(row);
        if (/치매전담/.test(name)) items.unshift({ key: 'service-dementia', label: '치매전담형' });
        const residential = type === 'facility' || type === 'dementia' && !/주.?야간보호/.test(name);
        if (residential) {
            const capacity = Number(row?.z);
            if (capacity > 0) {
                const size = capacity <= 30 ? '소규모' : capacity < 100 ? '중규모' : '대규모';
                items.push({ key: 'capacity-size', label: `${size} · 정원 ${capacity.toLocaleString()}명` });
            }
            if (!row?.staffMissing && Number(row?.rn || 0) + Number(row?.na || 0) > 0) items.push({ key: 'staff-nursing', label: '간호인력 배치' });
            if (!row?.staffMissing && Number(row?.pt || 0) + Number(row?.ot || 0) > 0) items.push({ key: 'staff-rehab', label: '재활인력 배치' });
        }
        return [...new Map(items.filter(item => item.label).map(item => [item.key, item])).values()].slice(0, 6);
    }

    function render(host, row, type, items, sourceDate) {
        const label = typeLabel(row, type);
        const sourceType = row?.tn || label;
        const datedSource = sourceDate ? ` · 기준 ${sourceDate}` : '';
        const traitTitle = value => `${value} · 국민건강보험공단 공개자료${datedSource} · 현재 운영·근무·이용 가능 여부는 기관 확인 필요`;
        host.innerHTML = `<section class="hc-facility-badges" aria-label="돌봄 유형 및 특성정보"><div class="hc-facility-badge-row" aria-label="돌봄 유형"><span class="hc-facility-badge-label" aria-hidden="true">돌봄 유형</span><span class="hc-facility-badge hc-facility-badge-type" title="공단 공개 급여종류: ${escape(sourceType)}">${escape(label)}</span></div><div class="hc-facility-badge-row hc-facility-characteristics" aria-label="공공자료에서 확인된 특성정보" ${items.length ? '' : 'hidden'}><span class="hc-facility-badge-label" aria-hidden="true">특성정보</span>${items.map(item => `<span class="hc-facility-badge hc-facility-badge-trait" title="${escape(traitTitle(item.label))}">${escape(item.label)}</span>`).join('')}</div></section>`;
    }

    async function mount({ host, row, type, sourceDate = '' }) {
        if (!host) return;
        render(host, row, type, characteristics(row, type), sourceDate);
        if (type === 'nursing-hospital' || !root.CareAdvancedSearch) return;
        try {
            const index = await root.CareAdvancedSearch.loadIndex();
            const confirmed = root.CareAdvancedSearch.confirmedFeatures(row, type, index);
            render(host, row, type, characteristics(row, type, confirmed.items), confirmed.sourceDate || sourceDate);
        } catch (_) {
            // 유형·정원·인력처럼 현재 목록에서 확인 가능한 뱃지는 유지하고, 확인하지 못한 특성은 추정하지 않는다.
        }
    }

    root.CareFacilityBadges = Object.freeze({ typeLabel, characteristics, mount });
})(globalThis);
/** SOFTM-FACILITY-BADGES END */
