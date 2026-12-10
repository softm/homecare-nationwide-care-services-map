/** SOFTM-GUIDED-COMPARE START 날짜:20261119 : 여러 후보는 보관하되 실제 선택은 세 곳에 집중하고 지도와 맞춤분석이 같은 공개정보 해석을 사용 */
(function (root) {
    'use strict';

    const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
    const numeric = value => value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
    const institutionTypes = new Set(['facility', 'daycare', 'short-stay', 'dementia']);
    const staffTypes = new Set(['facility', 'daycare', 'home-care', 'home-nursing', 'home-bath', 'short-stay', 'dementia']);

    function createSelection(storage, type, maximum = 3) {
        const key = `careCompareActive:v1:${type}`;
        let ids = [];
        try {
            const saved = JSON.parse(storage?.getItem(key) || '[]');
            if (Array.isArray(saved)) ids = [...new Set(saved.map(String))].slice(0, maximum);
        } catch {}
        const save = () => { try { storage?.setItem(key, JSON.stringify(ids)); } catch {} };
        const availableIds = values => [...new Set(values.map(value => String(value?.i ?? value)).filter(Boolean))];
        return {
            ids: () => [...ids],
            sync(values, fill = true) {
                const available = availableIds(values), allowed = new Set(available);
                ids = ids.filter(id => allowed.has(id)).slice(0, maximum);
                if (fill) for (const id of available) if (ids.length < maximum && !ids.includes(id)) ids.push(id);
                save();
                return [...ids];
            },
            toggle(value, values) {
                const id = String(value), available = new Set(availableIds(values));
                if (!available.has(id)) return { changed: false, reason: 'missing', ids: [...ids] };
                if (ids.includes(id)) {
                    ids = ids.filter(item => item !== id); save();
                    return { changed: true, ids: [...ids] };
                }
                if (ids.length >= maximum) return { changed: false, reason: 'limit', ids: [...ids] };
                ids = [...ids, id]; save();
                return { changed: true, ids: [...ids] };
            },
            clear() { ids = []; save(); }
        };
    }

    function evaluation(row, type, source) {
        if (type === 'nursing-hospital' || source === 'hira') return { value: '심평원 개설현황', note: '장기요양기관 평가와 다른 자료', tone: 'neutral' };
        const grade = row.g || row.ev?.grade, year = row.ey || row.ev?.year;
        if (/^[A-E]$/.test(grade || '')) return { value: `${grade}등급`, note: year ? `${year}년 기관 평가` : '평가연도 미확인', tone: 'confirmed' };
        if (grade === 'N') return { value: '신설·미평가', note: '낮은 평가를 뜻하지 않음', tone: 'neutral' };
        return { value: '미확인', note: '낮은 평가를 뜻하지 않음', tone: 'unknown' };
    }

    function metricsFor(type, source = 'nhis') {
        const metrics = [{ key: 'distance', label: '기준지 거리', help: '직선거리' }];
        if (type !== 'nursing-hospital' && source !== 'hira') metrics.push({ key: 'evaluation', label: '공공 평가', help: '평가연도 함께 확인' });
        if (institutionTypes.has(type)) metrics.push({ key: 'capacity', label: '공개 정원', help: '시설 수용 규모' }); // SOFTM-CAPACITY-NOTE 날짜:20261205 : 부정형 남은자리 안내 대신 정원이 뜻하는 시설 규모를 설명
        if (staffTypes.has(type)) metrics.push({ key: 'nursing', label: '간호 인력', help: '공개 인력 현황' }, { key: 'caregiver', label: '요양보호사', help: '공개 인력 현황' });
        metrics.push({ key: 'designated', label: type === 'nursing-hospital' ? '개설일' : '지정·개설일', help: '공개자료 기준' });
        if (type === 'welfare-equipment') metrics.push({ key: 'availability', label: '품목·배송', help: '재고와 배송지역' });
        else if (type === 'nursing-hospital') metrics.push({ key: 'availability', label: '입원 가능 여부', help: '병실·진료 확인' });
        // SOFTM-COMPARE-CLEAN 날짜:20261210 : 모든 기관에 같은 확인 문구를 반복하는 이용 가능 여부 행 제거
        metrics.unshift({ key: 'cost', label: '월 예상 본인부담금', help: '이용 조건에 따른 비용 예측' });
        return metrics;
    }

    function metricValue(row, metric, options = {}) {
        const { type, source } = options;
        if (metric.key === 'distance') {
            const distance = numeric(row._distance);
            return distance === null ? { value: '미확인', note: '기준 위치 필요', tone: 'unknown' } : { value: `${distance.toFixed(1)}km`, note: '실제 이동시간 별도 확인', tone: 'confirmed' };
        }
        if (metric.key === 'evaluation') return evaluation(row, type, source);
        // SOFTM-COMPARE-DETAIL 날짜:20261210 : 공단 원점수와 확인된 특성만 비교에 사용
        if(metric.key.startsWith('domain:')){const item=root.CareDecisionSummary?.evaluationDomainItems(row.ev||{}).find(item=>item.label===metric.key.slice(7));return item?{value:`${item.value}점`,note:'공단 영역별 평가',tone:'confirmed'}:{value:'미확인',note:'',tone:'unknown'};}
        if(metric.key==='traits'){const items=root.CareFacilityBadges?.characteristics(row,type)||[];return {value:items.map(item=>item.label).join(' · ')||'미확인',note:'공개자료 기준',tone:items.length?'confirmed':'unknown'};}
        if(metric.key==='vacancy')return {value:'확인 중',note:'공개 정원·현원 기준',tone:'unknown'};
        if (metric.key === 'capacity') {
            const capacity = numeric(row.z);
            return capacity !== null && capacity > 0 ? { value: `${capacity}명`, note: '시설 수용 규모', tone: 'confirmed' } : { value: '미확인', note: '기관에 확인', tone: 'unknown' }; // SOFTM-CAPACITY-NOTE 날짜:20261205 : 정원 카드의 반복 경고를 실제 지표 의미로 교체
        }
        if (metric.key === 'nursing') {
            if (row.staffMissing) return { value: '일부 미확인', note: '기관에 현재 배치 확인', tone: 'unknown' };
            const registered = numeric(row.rn), assistant = numeric(row.na);
            if (registered === null && assistant === null) return { value: '미확인', note: '기관에 현재 배치 확인', tone: 'unknown' }; // SOFTM-STAFF-UNKNOWN 날짜:20261120 : 간호 인력 두 항목이 모두 비어 있을 때 0명으로 추정하지 않음
            const count = (registered || 0) + (assistant || 0);
            return { value: `${count}명`, note: '공개 인력 현황', tone: 'confirmed' };
        }
        if (metric.key === 'caregiver') {
            if (row.staffMissing) return { value: '일부 미확인', note: '기관에 현재 배치 확인', tone: 'unknown' };
            const count = numeric(row.cw);
            return count === null ? { value: '미확인', note: '기관에 현재 배치 확인', tone: 'unknown' } : { value: `${count}명`, note: '공개 인력 현황', tone: 'confirmed' };
        }
        if (metric.key === 'designated') return row.d ? { value: String(row.d), note: '공개자료 표시일', tone: 'confirmed' } : { value: '미확인', note: '기관에 확인', tone: 'unknown' };
        if (metric.key === 'availability') return { value: '기관 확인 필요', note: type === 'welfare-equipment' ? '재고·배송은 실시간 정보 아님' : '공개 정원은 남은자리가 아님', tone: 'verify' };
        if (metric.key === 'cost') return { value: '계산 조건 확인', note: '장기요양등급·이용량에 따른 예상액', tone: 'verify' }; // SOFTM-PERSONAL-COST 날짜:20261121 : 등급을 임의 추정하지 않고 공통 계산 조건 입력으로 안내
        return { value: '미확인', note: '', tone: 'unknown' };
    }

    function render(options = {}) {
        const allRows = Array.isArray(options.allRows) ? options.allRows : [], active = new Set((options.activeIds || []).map(String));
        const rows = (Array.isArray(options.rows) ? options.rows : []).slice(0, 3), count = Math.max(rows.length, 1);
        const type = options.type || 'daycare', source = options.source || (type === 'nursing-hospital' ? 'hira' : 'nhis');
        /** SOFTM-DETAIL-COMMON-SUMMARY START 날짜:20261204 : 독립 상세 상단으로 옮긴 핵심 지표가 정보 본문에서 반복되지 않도록 호출 화면이 제외 항목을 지정 */
        const omittedMetrics = new Set(Array.isArray(options.omitMetrics) ? options.omitMetrics : []);
        const metrics = metricsFor(type, source).filter(metric => !omittedMetrics.has(metric.key)), selectedCriteria = Array.isArray(options.selectedCriteria) ? options.selectedCriteria.filter(Boolean) : [];
        /** SOFTM-DETAIL-COMMON-SUMMARY END */
        if(options.single!==true&&!omittedMetrics.has('vacancy')&&institutionTypes.has(type))metrics.push({key:'vacancy',label:'남은자리',help:'공개 정원 − 현원 · 실제 이용은 기관 확인'});
        const domains=[...new Set(rows.flatMap(row=>(root.CareDecisionSummary?.evaluationDomainItems(row.ev||{})||[]).map(item=>item.label)))];
        if(options.single!==true)domains.forEach(label=>metrics.push({key:`domain:${label}`,label,help:'공단 영역별 평가'}));
        if(options.single!==true&&!omittedMetrics.has('traits')&&rows.some(row=>root.CareFacilityBadges?.characteristics(row,type)?.length))metrics.push({key:'traits',label:'특성',help:'공개자료 기준'});
        const policy = root.CareCompareEvidence?.build?.(rows, { source, sourceDate: options.sourceDate });
        const picker = allRows.length ? `<section class="care-compare-picker" aria-labelledby="careComparePickerTitle"><div><strong id="careComparePickerTitle">비교할 시설 선택</strong><span>${allRows.length}곳 보관 · 최대 3곳 비교</span></div><div class="care-compare-picker-list">${allRows.map(row => `<button type="button" data-comparison-select="${escape(row.i)}" aria-pressed="${active.has(String(row.i))}">${escape(row.n)}</button>`).join('')}</div></section>` : '';
        const minimumRows = options.single === true ? 1 : 2; // SOFTM-MEMBERS 날짜:20261120 : 단일 기관 상세에서도 공개 지표를 동일하게 표시
        const empty = rows.length < minimumRows ? `<div class="care-compare-empty" role="status"><strong>시설을 2곳 이상 선택해 주세요.</strong><p>보관한 후보는 그대로 두고 한 번에 최대 3곳을 비교할 수 있습니다.</p></div>` : '';
        const heads = rows.length >= minimumRows ? `<div class="care-compare-matrix care-compare-head-row" style="--care-compare-count:${count}" role="row"><div class="care-compare-label" role="columnheader">비교 지표</div>${rows.map((row, index) => `<article class="care-compare-facility" role="columnheader"><span>${index + 1}</span><h3>${escape(row.n)}</h3><p>${escape(row.a || '주소 미확인')}</p>${options.single === true ? '' : `<button type="button" data-comparison-detail="${escape(row.i)}">상세 보기</button>`}</article>`).join('')}</div>` : ''; // SOFTM-INDEPENDENT-DETAIL 날짜:20261122 : 독립 상세화면 안에서 다시 지도 상세로 빠지는 중복 버튼을 제거
        // SOFTM-KEY 날짜:20261121 : 같은 순서의 최신 운영정보를 지도·맞춤·단독 상세 비교표에서 공유
        const serviceRows=''; // SOFTM-COMPARE-CLEAN 날짜:20261210 : 미확인 운영정보는 상세·상담에서 확인하고 비교표의 반복 행 제거
        /** SOFTM-COMPARE-CORE-FIRST START 날짜:20261122 : 기관 선택 직후 거리·평가·정원·인력을 먼저 읽고 운영정보·비용은 뒤에서 확인 */
        // SOFTM-COMPARE-BEST 날짜:20261210 : 같은 평가연도·평가기준의 점수와 확인된 직선거리만 강조
        const isBest=(row,metric)=>{
            if(rows.length<2)return false;
            let values;
            if(metric.key==='distance')values=rows.map(item=>numeric(item._distance));
            else if(metric.key==='evaluation'&&policy?.canRankEvaluation)values=rows.map(item=>({A:5,B:4,C:3,D:2,E:1}[item.g||item.ev?.grade]??null));
            else if(metric.key.startsWith('domain:')&&policy?.canRankEvaluation&&new Set(rows.map(item=>item.ev?.criteriaVersion||'legacy')).size===1)values=rows.map(item=>root.CareDecisionSummary?.evaluationDomainItems(item.ev||{}).find(value=>value.label===metric.key.slice(7))?.value??null);
            else return false;
            if(values.some(value=>value===null)||new Set(values).size<2)return false;
            return values[rows.indexOf(row)]===(metric.key==='distance'?Math.min(...values):Math.max(...values));
        };
        const metricRow = metric => `<div class="care-compare-matrix care-compare-metric-row" data-compare-metric="${escape(metric.key)}" style="--care-compare-count:${count}" role="row"><div class="care-compare-label" role="rowheader"><strong>${escape(metric.label)}</strong><span>${escape(metric.help)}</span></div>${rows.map((row, index) => { const value = metricValue(row, metric, { type, source }); return `<div class="care-compare-value${isBest(row,metric)?' is-best':''}" ${metric.key === 'cost' ? `data-cost-index="${index}"` : ''} data-tone="${value.tone}" role="cell"><strong ${metric.key==='evaluation'?`class="care-compare-grade" data-grade="${/^[A-E]$/.test(row.g||row.ev?.grade)?row.g||row.ev.grade:'U'}"`:''}>${escape(value.value)}</strong><span>${escape(value.note)}</span></div>`; }).join('')}</div>`;
        const primaryKeys = new Set(['distance', 'evaluation', 'capacity', 'nursing', 'caregiver', 'designated']);
        const primaryRows = rows.length >= minimumRows ? metrics.filter(metric => primaryKeys.has(metric.key)).map(metricRow).join('') : '';
        const followupRows = rows.length >= minimumRows ? metrics.filter(metric => !primaryKeys.has(metric.key)).map(metricRow).join('') : '';
        const body = `${primaryRows}${serviceRows}${followupRows}`;
        /** SOFTM-COMPARE-CORE-FIRST END */
        const evidence = policy ? root.CareCompareEvidence.render(policy) : `<p>자료 출처와 기준일을 함께 확인하세요.</p>`;
        return `<section class="care-compare-workspace" data-single="${options.single===true}" aria-label="선택 시설 비교">${picker}<div class="care-compare-layout"><div class="care-compare-main" role="table">${empty}${heads}${body}</div></div></section>`;
    }

    /** SOFTM-PERSONAL-COST START 날짜:20261121 : 기존 지도·맞춤·회원 비교표가 같은 계산 모듈을 사용 */
    async function mountCosts(host, options) {
        const workspace=host.querySelector('.care-compare-workspace');
        // SOFTM-COMPARE-REPORT 날짜:20261210 : 현재 비교값을 그대로 읽을 수 있는 인쇄·PDF 보고서
        if(workspace&&workspace.dataset.single!=='true'&&!workspace.querySelector('[data-compare-report]')){
            const report=document.createElement('button');report.type='button';report.dataset.compareReport='';report.textContent='보고서';workspace.prepend(report);
            report.onclick=()=>{
                const popup=window.open('','_blank');if(!popup)return;popup.opener=null;const doc=popup.document;doc.title='돌봄한눈 비교 보고서';
                for(const link of document.querySelectorAll('link[rel=stylesheet]')){const copy=link.cloneNode();copy.href=link.href;doc.head.append(copy);}
                const clone=workspace.cloneNode(true);clone.querySelectorAll('.care-compare-picker,button,.care-compare-cost').forEach(node=>node.remove());
                for(const input of clone.querySelectorAll('input,select'))input.replaceWith(document.createTextNode(input.value));
                const title=doc.createElement('h1');title.textContent='돌봄한눈 비교 보고서';const print=doc.createElement('button');print.textContent='PDF로 저장 / 인쇄';print.onclick=()=>popup.print();
                const style=doc.createElement('style');style.textContent='body{padding:20px}.care-compare-main{overflow:visible}.care-compare-matrix{min-width:0}@media print{button{display:none}@page{size:A4 landscape;margin:12mm}}';doc.head.append(style);doc.body.append(title,print,clone);
            };
        }

        // SOFTM-COMPARE-VACANCY 날짜:20261210 : 인덱스에 없는 값을 0으로 만들지 않음
        if(workspace?.querySelector('[data-compare-metric="vacancy"]'))void Promise.resolve(root.NhisStaticData||import('./nhis-static-data.js').then(()=>root.NhisStaticData)).then(api=>api.vacancies()).then(data=>{
            if(!workspace.isConnected)return;
            workspace.querySelectorAll('[data-compare-metric="vacancy"] .care-compare-value').forEach((cell,index)=>{const row=options.rows[index],key=`${row.i}:${String(row.t||'').split(',')[0].toUpperCase()}`,value=data.vacant?.[key];cell.querySelector('strong').textContent=typeof value==='number'&&Number.isFinite(value)?`${value}명`:'미확인';});
        }).catch(()=>{workspace.querySelectorAll('[data-compare-metric="vacancy"] .care-compare-value strong').forEach(node=>node.textContent='미확인');});
        // SOFTM-KEY 날짜:20261121 : 동적 비교표에 공통 공개정보 로더와 집계를 연결
        void import('./care-service-facts.mjs?v=20261121-facts1').then(m=>{m.hydrateFacts(workspace||host);if(options.type==='daycare'&&options.rows.length>1)options.rows.forEach(row=>m.trackPilot('compare',String(row.i)));});
        try { const costs = await import('./care-comparison-cost.mjs?v=20261122-core-first1'); if(workspace?.isConnected&&host.querySelector('.care-compare-workspace')===workspace)await costs.mount(host, options); } // SOFTM-COMPARE-CORE-FIRST 날짜:20261122 : 비용 입력 위치 변경 모듈 캐시 갱신
        catch { host.querySelectorAll('[data-cost-index]').forEach(cell => { cell.querySelector('strong').textContent='계산기 연결 필요'; cell.querySelector('span').innerHTML='<a href="care-cost.html">월 예상 비용 계산기로 이동 →</a>'; }); }
    }
    root.CareComparisonWorkspace = Object.freeze({ createSelection, metricsFor, metricValue, render, mountCosts });
    /** SOFTM-PERSONAL-COST END */
})(typeof window === 'undefined' ? globalThis : window);
/** SOFTM-GUIDED-COMPARE END */
// SOFTM-REMAINING-SLOTS 날짜:20261206 : 공개자료의 남은자리 명칭과 최신 자산을 화면 전반에서 일치
