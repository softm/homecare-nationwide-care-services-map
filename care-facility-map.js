/** SOFTM-FACILITY-DETAIL-MAP START 날짜:20261205 : 전체 상세에서 네이버 지도와 기관 위치 마커를 직접 표시 */
(function (root) {
  'use strict';

  const SDK_URL = 'https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=etfcybk8vf&submodules=geocoder';
  let sdkTask;

  function validPoint(value) {
    const lat = Number(value?.lat), lng = Number(value?.lng);
    return Number.isFinite(lat) && Number.isFinite(lng) && lat >= 32 && lat <= 39.5 && lng >= 124 && lng <= 132;
  }

  function cacheKeys(type, row) {
    return type === 'daycare' ? [`daycareCoord:${row.i}`, `careCoord:${row.i}`] : [`careCoord:${row.i}`];
  }

  function readCachedPoint(type, row) {
    if (validPoint(row?._coord)) return row._coord;
    for (const key of cacheKeys(type, row)) {
      try {
        const value = JSON.parse(root.localStorage?.getItem(key) || 'null');
        if (validPoint(value)) return value;
      } catch {}
    }
    return null;
  }

  function savePoint(type, row, point) {
    if (!validPoint(point)) return;
    row._coord = point;
    for (const key of cacheKeys(type, row)) {
      try { root.localStorage?.setItem(key, JSON.stringify(point)); } catch {}
    }
  }

  function sdkReady() {
    return Boolean(root.naver?.maps?.Map && root.naver?.maps?.Marker && root.naver?.maps?.Service?.geocode);
  }

  function loadSdk() {
    if (sdkReady()) return Promise.resolve();
    if (sdkTask) return sdkTask;
    sdkTask = /** @type {Promise<void>} */ (new Promise((resolve, reject) => {
      const deadline = Date.now() + 12000;
      let script = /** @type {HTMLScriptElement|null} */ (root.document.querySelector('script[data-care-facility-map-sdk]'));
      const check = () => {
        if (sdkReady()) { resolve(undefined); return; }
        if (Date.now() >= deadline) { reject(new Error('네이버 지도를 불러오지 못했습니다.')); return; }
        root.setTimeout(check, 100);
      };
      if (!script) {
        const created = /** @type {HTMLScriptElement} */ (root.document.createElement('script'));
        created.src = SDK_URL;
        created.async = true;
        created.referrerPolicy = 'origin';
        created.dataset.careFacilityMapSdk = 'true';
        created.onerror = () => reject(new Error('네이버 지도 연결에 실패했습니다.'));
        root.document.head.append(created);
        script = created;
      }
      check();
    }).catch(error => { sdkTask = null; throw error; }));
    return sdkTask;
  }

  function geocode(row) {
    if (!row?.a) return Promise.resolve(null);
    return new Promise(resolve => {
      root.naver.maps.Service.geocode({ query: row.a }, (status, response) => {
        if (status !== root.naver.maps.Service.Status.OK) { resolve(null); return; }
        const address = response?.v2?.addresses?.[0], point = address ? { lat: Number(address.y), lng: Number(address.x) } : null;
        resolve(validPoint(point) ? point : null);
      });
    });
  }

  async function mount({ host, row, type }) {
    if (!host || !row) return null;
    host.innerHTML = '<div class="hc-facility-map-canvas" data-facility-map-canvas role="img"></div><p class="hc-facility-map-status" data-facility-map-status role="status">네이버 지도에서 기관 위치를 확인하고 있습니다.</p>';
    const canvas = host.querySelector('[data-facility-map-canvas]'), status = host.querySelector('[data-facility-map-status]');
    canvas.setAttribute('aria-label', `${row.n} 위치 지도`);
    try {
      await loadSdk();
      const point = readCachedPoint(type, row) || await geocode(row);
      if (!point) throw new Error('기관 좌표를 확인하지 못했습니다.');
      savePoint(type, row, point);
      const position = new root.naver.maps.LatLng(point.lat, point.lng);
      const map = new root.naver.maps.Map(canvas, {
        center: position,
        zoom: 16,
        minZoom: 7,
        maxZoom: 20,
        mapTypeId: root.naver.maps.MapTypeId.NORMAL,
        zoomControl: true,
        zoomControlOptions: { position: root.naver.maps.Position.RIGHT_BOTTOM },
        scrollWheel: false,
        pinchZoom: true,
        draggable: true
      });
      const marker = new root.naver.maps.Marker({
        map,
        position,
        title: row.n,
        zIndex: 1000,
        icon: {
          content: '<div class="hc-facility-map-marker"><span>기관 위치</span></div>',
          anchor: new root.naver.maps.Point(38, 43)
        }
      });
      host.dataset.mapReady = 'true';
      status.textContent = `${row.n} 위치를 네이버 지도에 표시했습니다.`;
      return { map, marker, point };
    } catch (error) {
      host.dataset.mapError = 'true';
      canvas.hidden = true;
      status.textContent = `${error.message} 아래 버튼으로 네이버 지도 검색을 이용해 주세요.`;
      return null;
    }
  }

  root.CareFacilityMap = Object.freeze({ mount, validPoint, readCachedPoint });
})(typeof window !== 'undefined' ? window : globalThis);
/** SOFTM-FACILITY-DETAIL-MAP END */
