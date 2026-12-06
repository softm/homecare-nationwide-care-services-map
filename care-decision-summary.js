/** SOFTM-DECISION-SUMMARY START 날짜:20260924 : 기관 선택에 필요한 근거만 유형별로 드러내고 등록 현황을 실제 이용 가능성으로 오인하지 않도록 구분 */
(() => {
    const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
    const count = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
    const date = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value).replaceAll('-', '.') : '미확인';
    function staffText(c, key) {
        const value = count(c[key]);
        return value === null || (c.staffMissing && value === 0) ? '미확인' : `${value}명${c.staffMissing ? ' 확인' : ''}`;
    }
    const capacityType = (c, type) => ['facility', 'daycare', 'short-stay'].includes(type) || (type === 'dementia' && String(c.t || '').split(',').some(code => /^(?:[BC]0[34]|A0[1-5]|S41|[GHIM][3-9][1-9])$/.test(code.trim())));
    /** SOFTM-MARKER-INSIGHTS START 날짜:20260930 : 지도와 상세가 같은 유형별 지표와 누락 기준을 사용하도록 요약 근거를 공유 */
    function summary(c, type) {
        const cells = [];
        const add = (label, value, detail = '') => cells.push({ label, value, detail });
        let note = '';
        if (type === 'nursing-hospital') {
            add('기관 구분', '요양병원', '의료기관');
            add('개설일', date(c.d), '심평원 개설현황');
        } else {
            const grade = /^[A-E]$/.test(String(c.g || '')) ? c.g : null;
            const year = /^\d{4}$/.test(String(c.ey || c.ev?.year || '')) ? String(c.ey || c.ev.year) : '';
            add('공단 평가', grade ? `${grade}등급` : '미확인', grade ? (year ? `${year}년 평가` : '평가연도 미확인') : '수집 자료 기준');
            const hasCapacity = capacityType(c, type);
            if (hasCapacity) {
                const capacity = count(c.z);
                add('등록 정원', capacity > 0 ? `${capacity}명` : '미확인');
            }
            if (type !== 'welfare-equipment') {
                const nursing = type === 'home-nursing';
                const first = count(nursing ? c.rn : c.cw);
                const second = nursing ? count(c.na) : 0;
                const partial = !!c.staffMissing || first === null || second === null;
                const total = (first ?? 0) + (second ?? 0);
                add(nursing ? '간호인력' : '요양보호사', partial ? (total > 0 ? `${total}명 확인` : '미확인') : `${total}명`, nursing ? '간호사·간호조무사 합계' : partial ? '일부 자료 미확인' : '수집 인력 기준');
                note = hasCapacity ? '' : '수집 인력 현황입니다. 실제 서비스 가능 여부·근무인원은 기관에 문의하세요.'; // SOFTM-DECISION-NOTE 날짜:20261012 : 상세 팝업 상단에서 정원 주의 문구가 공간을 차지하지 않도록 제거
            }
        }
        return { cells, note };
    }
    /** SOFTM-DETAIL-REVIEW START 날짜:20261118 : 공개자료의 강점·누락과 현재 기관에 물어볼 내용을 단정 없이 분리 */
    function verification(type) {
        if (type === 'daycare') return [
            { label: '송영', detail: '우리 집까지 가능한 범위와 시간' },
            { label: '이용', detail: '가능한 요일·시간과 현재 대기 절차' },
            { label: '비용', detail: '본인부담·비급여를 포함한 예상 총액' }
        ];
        if (['home-care', 'home-bath', 'home-nursing'].includes(type)) return [
            { label: '방문', detail: '우리 주소로 방문 가능한 요일과 시간' },
            { label: '인력', detail: '희망 시간대에 실제 배정 가능한 담당 인력' },
            { label: '비용', detail: '본인부담과 추가 비용을 포함한 예상 금액' }
        ];
        if (type === 'welfare-equipment') return [
            { label: '품목', detail: '현재 재고와 대여·구입 가능 여부' },
            { label: '관리', detail: '배송·설치·회수·A/S 조건' },
            { label: '비용', detail: '급여 적용 여부와 실제 본인부담금' }
        ];
        if (type === 'nursing-hospital') return [
            { label: '입원', detail: '필요한 진료·병실의 현재 가능 여부와 대기' },
            { label: '간병', detail: '간병 방식과 보호자 부담 범위' },
            { label: '비용', detail: '간병·비급여를 포함한 예상 총액' }
        ];
        return [
            { label: '이용', detail: '현재 자리와 대기 절차' },
            { label: '근무', detail: '이용 시간대의 실제 근무 인원과 담당 방식' },
            { label: '비용', detail: '본인부담·비급여를 포함한 예상 총액' }
        ];
    }
    function review(c, type) {
        const confirmed = [], unknown = [], rawGrade = c.g || c.ev?.grade || '', grade = /^[A-E]$/.test(String(rawGrade)) ? String(rawGrade) : '';
        const year = /^\d{4}$/.test(String(c.ey || c.ev?.year || '')) ? String(c.ey || c.ev.year) : '';
        const multipleServices = String(c.t || '').split(',').filter(Boolean).length > 1;
        if (type === 'nursing-hospital') {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(String(c.d || ''))) unknown.push({ label: '개설일', detail: '심평원 공개자료에서 미확인' });
        } else {
            if (['A', 'B'].includes(grade)) confirmed.push({ label: '공단 평가', detail: `${grade}등급${year ? ` · ${year}년 평가` : ''}` });
            if (!grade) unknown.push({ label: '공단 평가', detail: '평가등급 미확인' });
            else if (!year) unknown.push({ label: '평가연도', detail: `${grade}등급의 평가연도 미확인` });
            if (capacityType(c, type) && !(count(c.z) > 0)) unknown.push({ label: '등록 정원', detail: '공개자료에서 미확인' });
            if (type !== 'welfare-equipment') {
                const nursing = type === 'home-nursing', primary = count(c[nursing ? 'rn' : 'cw']), secondary = nursing ? count(c.na) : 0;
                if (c.staffMissing || primary === null || secondary === null) unknown.push({ label: nursing ? '간호인력' : '요양보호사', detail: '일부 또는 전체 인원 미확인' });
                if (!multipleServices && !c.staffMissing) {
                    if (count(c.rn) > 0) confirmed.push({ label: '등록 인력', detail: `간호사 ${count(c.rn)}명` });
                    const rehab = (count(c.pt) ?? 0) + (count(c.ot) ?? 0);
                    if (rehab > 0) confirmed.push({ label: '등록 인력', detail: `물리·작업치료사 합계 ${rehab}명` });
                }
            }
        }
        const verify = verification(type);
        if (multipleServices && !['welfare-equipment', 'nursing-hospital'].includes(type)) verify.unshift({ label: '급여별 인력', detail: '복수 급여 합계가 아닌 실제 배치 인원' });
        const note = type === 'nursing-hospital'
            ? '개설일은 현재 입원 가능 여부를 뜻하지 않습니다.'
            : type === 'welfare-equipment'
                ? '공개 등록정보는 현재 품목 재고·대여 가능 여부를 뜻하지 않습니다.'
                : ['home-care', 'home-bath', 'home-nursing'].includes(type)
                    ? '등록 인력은 희망 시간대에 실제 배정 가능한 인력을 뜻하지 않습니다.'
                    : '등록 정원은 남은자리, 등록 인력은 실제 근무조를 뜻하지 않습니다.';
        return { confirmed, verify, unknown, note };
    }
    /** SOFTM-DETAIL-SPECIALTIES START 날짜:20261204 : 공단 등록 여부만 의미하는 서비스를 실제 운영 상세처럼 넓게 펼치지 않고 확인된 항목만 배지로 표시 */
    function featureBadgeLabel(item) {
        return globalThis.CareFacilityBadges?.featureLabel(item)
            || String(item.label || '').replace(/\s*제공기관$/, ' 제공').replace(/\s*장기요양기관$/, '');
    }
    function renderFeatures(report) {
        if (!report?.items?.length) return '';
        const sourceDate = String(report.sourceDate || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
        const badges = report.items.map(item => {
            const types = item.services.map(service => service.label).join(' · ');
            const guide = `${item.label}${types && types !== item.label ? ` · ${types}` : ''} · 공단 특화자료 기준 ${sourceDate || '미확인'} · 현재 운영은 기관 확인`;
            return `<span class="hc-facility-badge hc-facility-badge-trait care-feature-badge" data-feature-id="${escape(item.id || '')}" aria-label="${escape(guide)}">${escape(featureBadgeLabel(item))}</span>`;
        }).join('');
        return `<div class="care-detail-features" aria-label="공단 등록 제공 서비스">${badges}</div>`;
    }
    /** SOFTM-POPUP-DOMAIN-SCORES START 날짜:20261206 : 공단 평가영역 원점수를 100점 막대와 숫자로 함께 표시 */
    function evaluationDomainItems(evaluation = {}) {
        const valid = value => value !== null && value !== undefined && value !== '' && value !== false && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 100;
        const revised = evaluation.criteriaVersion === '2025' || ['operation2025', 'respect2025', 'service2025', 'result2025'].some(key => valid(evaluation[key]));
        const source = revised
            ? [['운영', evaluation.operation2025], ['존중', evaluation.respect2025], ['서비스', evaluation.service2025], ['결과', evaluation.result2025]]
            : [['운영', evaluation.operation], ['환경', evaluation.safety], ['권리', evaluation.rights], ['급여 과정', evaluation.process], ['급여 결과', evaluation.result]];
        return source.filter(([, value]) => valid(value)).map(([label, value]) => ({ label, value: Number(value) }));
    }
    function renderEvaluationDomains(evaluation) {
        const items = evaluationDomainItems(evaluation);
        if (!items.length) return '';
        const score = value => Number.isInteger(value) ? String(value) : value.toFixed(1);
        const rows = items.map(({ label, value }) => `<div class="care-evaluation-domain-row"><span>${escape(label)}</span><span class="care-evaluation-domain-track" role="progressbar" aria-label="${escape(label)} ${score(value)}점" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${value}"><i style="--care-evaluation-score:${value}%"></i></span><b>${score(value)}</b></div>`).join('');
        return `<section class="care-evaluation-domains" aria-label="영역별 평가"><header><b>영역별 평가</b><span>100점 만점</span></header><div>${rows}</div></section>`;
    }
    /** SOFTM-POPUP-DOMAIN-SCORES END */
    /** SOFTM-DETAIL-SPECIALTIES END */
    /** SOFTM-DETAIL-ESSENTIALS START 날짜:20261121 : 반복 평가·빈 상태 상자를 없애고 실제 누락과 펼쳐볼 상담 질문만 표시 */
    function renderReview(c, type, context = {}) {
        const data = review(c, type);
        const item = value => `<li><b>${escape(value.label)}</b><span>${escape(value.detail)}</span></li>`;
        const staff = data.confirmed.filter(value => value.label === '등록 인력').map(value => value.detail);
        const missing = [...new Set(data.unknown.map(value => value.label))];
        const source = context.source || (type === 'nursing-hospital' ? '건강보험심사평가원 요양기관 개설현황' : '국민건강보험공단 공개 수집 자료');
        const sourceDate = context.sourceDate || '미확인';
        const summary = `${render(c, type, { showNote: false, showEvaluation: true, vacancy: context.vacancy })}${type === 'nursing-hospital' ? '' : `${renderEvaluationDomains(c.ev)}${renderFeatures(context.features)}`}`; // SOFTM-POPUP-DOMAIN-SCORES 날짜:20261206 : 지도 팝업 핵심 수치 아래에 실제 공개된 영역 점수만 표시
        if (context.hideReview) return summary;
        return `${summary}<section class="care-decision-review" aria-label="추가 확인 정보">${staff.length ? `<p class="care-review-staff"><b>추가 등록 인력</b><span>${staff.map(escape).join(' · ')}</span></p>` : ''}${missing.length ? `<p class="care-review-missing"><b>공개자료 미확인</b><span>${missing.map(escape).join(' · ')}</span></p>` : ''}<details class="care-review-questions"><summary><span>상담할 때 확인하기</span><span class="care-review-count">${data.verify.length}개 항목</span></summary><ul>${data.verify.map(item).join('')}</ul><p class="care-review-note">${escape(data.note)}</p></details><p class="care-review-source">${escape(source)}<span>검색자료 기준 ${escape(sourceDate)}</span></p></section>`; // SOFTM-DETAIL-REVIEW-REMOVE 날짜:20261128 : 지도 상세에서는 상담 질문·출처 묶음을 숨기고 핵심 수치와 특화만 유지
    }
    /** SOFTM-DETAIL-ESSENTIALS END */
    /** SOFTM-DETAIL-REVIEW END */
    function markerLines(c, type) {
        const { cells } = summary(c, type);
        if (type === 'nursing-hospital') {
            return ['요양병원 · 의료기관', `${cells[1].value === '미확인' ? '개설일 미확인' : `개설 ${cells[1].value}`} · 심평원`];
        }
        const evaluation = cells[0];
        const first = evaluation.value === '미확인' ? '공단 평가 미확인' : `공단 ${evaluation.value} · ${evaluation.detail}`;
        const second = cells.slice(1).map(cell => `${cell.label} ${cell.value}`).join(' · ');
        const year = /^\d{4}-\d{2}-\d{2}$/.test(String(c.d || '')) ? `지정 ${String(c.d).slice(0,4)}년` : '지정연도 미확인';
        return [first, second || `장기요양 복지용구 · ${year}`];
    }
    /** SOFTM-LIST-SCORE START 날짜:20261129 : 목록과 상세는 공단 원본의 유효한 0~100점만 동일한 정밀도로 표시 */
    function evaluationScore(c) {
        return Number.isFinite(c.es) && c.es >= 0 && c.es <= 100 ? c.es.toFixed(2) + '점' : null;
    }
    /** SOFTM-LIST-SCORE END */
    /** SOFTM-DETAIL-EVALUATION START 날짜:20261205 : 좁은 팝업에서는 공단 등급과 총점을 한 평가 항목으로 합쳐 사진·정원 정보를 더 빠르게 확인 */
    function render(c, type, { showNote = true, showEvaluation = false, showListScore = false, vacancy = null, cost = null } = {}) {
        const { cells, note } = summary(c, type);
        let evaluation = '';
        if (showEvaluation && type !== 'nursing-hospital') {
            const grade = cells.shift();
            const score = evaluationScore(c); // SOFTM-LIST-SCORE 날짜:20261129 : 상세와 목록이 같은 총점 판정을 사용
            const capacityIndex = cells.findIndex(cell => cell.label === '등록 정원');
            const capacityCell = capacityIndex >= 0 ? cells.splice(capacityIndex, 1)[0] : null;
            const capacity = count(c.z);
            const vacancyValue = Number.isFinite(Number(vacancy)) && Number(vacancy) > 0 ? Math.trunc(Number(vacancy)) : null;
            const gradeValue = /^[A-E]$/.test(String(c.g || '')) ? String(c.g) : null;
            const evaluationMeta = /^\d{4}$/.test(String(c.ey || c.ev?.year || '')) ? `${c.ey || c.ev.year}년 평가` : '';
            const evaluationCard = gradeValue || score ? `<div class="care-decision-highlight care-decision-highlight-evaluation"><dt>공단 평가</dt><dd>${gradeValue ? `<b class="care-decision-grade" aria-label="${escape(gradeValue)}등급">${escape(gradeValue)}</b>` : ''}${score ? `<span class="care-decision-score-value">${score}</span>` : ''}</dd>${evaluationMeta ? `<span class="care-decision-highlight-meta">${escape(evaluationMeta)}</span>` : ''}</div>` : '';
            const vacancyCard = capacityCell && capacity > 0 ? vacancyValue === null
                ? `<div class="care-decision-highlight care-decision-highlight-capacity"><dt>등록 정원</dt><dd><b>${capacity.toLocaleString()}</b><span>명</span></dd></div>`
                : `<div class="care-decision-highlight care-decision-highlight-vacancy"><dt>남은자리</dt><dd><b>${vacancyValue.toLocaleString()}</b><span>/ 정원 ${capacity.toLocaleString()}명</span></dd><span class="care-decision-highlight-meta">공개 정원−현원 기준 · 이용 가능 여부는 기관 확인</span></div>` : '';
            const highlightCards = `${evaluationCard}${vacancyCard}`;
            evaluation = highlightCards ? `<dl class="care-decision-highlight-grid${evaluationCard && vacancyCard ? '' : ' care-decision-highlight-single'}">${highlightCards}</dl>` : '';
        }
        /** SOFTM-LIST-SCORE START 날짜:20261129 : 독립 목록의 등급 셀에 총점을 두고 요양병원·상세·기타 요약 지표에는 추가하지 않음 */
        const html = cells.map(({ label, value, detail }) => {
            const score = showListScore && label === '공단 평가'
                ? `<span class="care-list-evaluation-score"> · ${evaluationScore(c) ?? '총점 미공개'}</span>` : '';
            const vacancyValue = label === '등록 정원' && Number.isFinite(Number(vacancy)) && Number(vacancy) > 0 ? Math.trunc(Number(vacancy)) : null;
            const vacancyHtml = vacancyValue === null ? '' : `<span class="care-decision-vacancy" title="공단 공개 정원에서 공개 현원을 뺀 남은자리입니다. 이용 가능 여부는 기관에 확인해 주세요." aria-label="공단 공개 남은자리 ${vacancyValue.toLocaleString()}명. 이용 가능 여부는 기관 확인"><span>남은자리</span><b>${vacancyValue.toLocaleString()}명</b></span>`;
            return `<div class="care-decision-cell"><dt>${escape(label)}</dt><dd${vacancyHtml?' class="care-decision-capacity"':''}>${escape(value)}${score}${vacancyHtml}</dd>${detail ? `<span class="care-decision-context">${escape(detail)}</span>` : ''}</div>`;
        }).join('');
        /** SOFTM-LIST-SCORE END */
        const costHtml = cost?.amount ? `<div class="care-decision-cell care-list-cost" aria-label="월 예상 본인부담금 약 ${escape(cost.amount)}"><dt>월 예상금액</dt><dd><span>약</span> <b>${escape(cost.amount)}</b></dd></div>` : '';
        const facts = cells.length || costHtml ? `<dl class="care-decision-grid" style="--care-decision-columns:${cells.length + (costHtml ? 1 : 0)}">${html}${costHtml}</dl>` : '';
        return `<section class="care-decision-summary" aria-label="기관 판단 요약">${evaluation}${facts}${showNote && note ? `<p class="care-decision-note">${escape(note)}</p>` : ''}</section>`;
    }
    /** SOFTM-DETAIL-EVALUATION END */
    globalThis.CareDecisionSummary = { summary, render, review, renderReview, staffText, markerLines, evaluationScore, evaluationDomainItems, renderEvaluationDomains }; // SOFTM-POPUP-DOMAIN-SCORES 날짜:20261206 : 평가영역 표시와 검증이 같은 원점수 판정을 공유
    /** SOFTM-MARKER-INSIGHTS END */
})();
/** SOFTM-DECISION-SUMMARY END */
// SOFTM-REMAINING-SLOTS 날짜:20261206 : 공개자료의 남은자리 명칭과 최신 자산을 화면 전반에서 일치
