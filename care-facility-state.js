/** SOFTM-FACILITY-STATE START 날짜:20261205 : 지도 팝업과 독립 상세의 기관·급여·섹션·사진 상태를 같은 URL 계약으로 유지 */
(() => {
    const sections = ['top','summary-content','care','facility','program-cost','location','public','photos'];
    const clean = value => String(value ?? '').trim();
    const section = value => { const normalized=clean(value).replace(/^#/,'').replace(/^facility-/,'');return sections.includes(normalized)?normalized:'summary-content'; };
    const photo = value => Math.max(0, Number.parseInt(value,10) || 0);
    function serviceChoices(row = {}) {
        const codes = clean(row.t).split(',').map(clean).filter(Boolean);
        const labels = clean(row.tn).split(' · ').map(clean);
        return codes.map((code,index) => ({code,label:labels[index] || code}));
    }
    function selectedService(row, requested) {
        const choices = serviceChoices(row);
        return choices.some(item => item.code === requested) ? requested : (choices[0]?.code || '');
    }
    function read(input = location.href) {
        const url = input instanceof URL ? new URL(input) : new URL(input, location.href);
        return {
            type: clean(url.searchParams.get('type')),
            id: clean(url.searchParams.get('id') || url.searchParams.get('institution')),
            service: clean(url.searchParams.get('service')),
            section: section(url.searchParams.get('section') || url.hash),
            photoIndex: photo(url.searchParams.get('photo'))
        };
    }
    function detailUrl({base='care-facility.html',type,id,service='',section:sectionName='summary-content',photoIndex=0} = {}) {
        const url = new URL(base, location.href);
        url.search = '';
        url.hash = '';
        if (type) url.searchParams.set('type',type);
        if (id) url.searchParams.set('id',id);
        if (service) url.searchParams.set('service',service);
        const normalized = section(sectionName);
        if (normalized !== 'summary-content') url.searchParams.set('section',normalized);
        if (photo(photoIndex)) url.searchParams.set('photo',String(photo(photoIndex)));
        url.hash = normalized === 'top' ? '' : `facility-${normalized}`;
        return url;
    }
    function replace(next = {}) {
        const current = read(location.href);
        const url = detailUrl({...current,...next,base:location.href});
        history.replaceState(history.state,'',url);
        return url;
    }
    globalThis.CareFacilityState = Object.freeze({sections,section,photo,serviceChoices,selectedService,read,detailUrl,replace});
})();
/** SOFTM-FACILITY-STATE END */
