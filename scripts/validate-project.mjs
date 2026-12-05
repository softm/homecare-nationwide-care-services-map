import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { gunzipSync } from 'node:zlib'; // SOFTM-DATA-UNIFIED 날짜:20260904 : 실제 배포하는 JSON 압축 자료를 검사
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getRegionalSeoPages } from './build-regional-seo.mjs'; // SOFTM-SEO-REGIONAL-CHECK 날짜:20260904 : 실제 데이터로 생성한 지역 목록만 검색 대표에 포함하도록 검사

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
execFileSync(process.execPath, ['--test', path.join(root, 'scripts/care-region-entry.test.mjs')], { stdio: 'inherit' }); // SOFTM-REGION-ENTRY 날짜:20260913 : 최근 지역의 유효기간·기록 의도를 전체 검사에 포함
execFileSync(process.execPath, ['--test', path.join(root, 'scripts/care-map-focus.test.mjs')], { stdio: 'inherit' }); // SOFTM-MAP-FOCUS 날짜:20260914 : 탭과 드래그 구분을 기본 검사에 포함
const fail = message => { throw new Error(message); };
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const exists = relative => fs.existsSync(path.join(root, relative));
execFileSync(process.execPath, ['--test', path.join(root, 'scripts/saved-scroll.test.mjs')], { stdio: 'inherit' }); // SOFTM-SAVED-SCROLL 날짜:20260910 : 담은 목록의 스크롤 선택과 작업 분리를 회귀검사
execFileSync(process.execPath, ['--test', path.join(root, 'scripts/route-simulation-blink.test.mjs')], { stdio: 'inherit' }); // SOFTM-SIMULATION-BLINK 날짜:20260911 : 목적지 깜빡임과 재생·일시정지·완료·종료의 상태를 함께 검증
execFileSync(process.execPath, ['--test', path.join(root, 'scripts/region-spacing.test.mjs')], { stdio: 'inherit' }); // SOFTM-REGION-SPACING 날짜:20260904 : 지역 확대와 외곽 기관 전체 보기의 누락·과확대 회귀를 검사
execFileSync(process.execPath, ['--test', path.join(root, 'scripts/map-share-state.test.mjs')], { stdio: 'inherit' }); // SOFTM-SHARE-COMPACT 날짜:20260905 : 긴 공유 주소의 인증 실패와 선택·조건 복원 누락을 정기 검사
execFileSync(process.execPath, ['--test', path.join(root, 'scripts/viewport-regions.test.mjs')], { stdio: 'inherit' }); // SOFTM-VIEWPORT-REGIONS 날짜:20260904 : 정기 검사에서 모든 기관 지역 연결과 화면영역 누락 회귀를 함께 확인
execFileSync(process.execPath, ['--test', path.join(root, 'scripts/brand-identity.test.mjs')], { stdio: 'inherit' }); // SOFTM-BRAND-IDENTITY 날짜:20260904 : 서비스 소개와 홈페이지·유형 안내의 연결이 누락되는 회귀를 함께 확인

function localScripts(htmlFile) {
  const html = read(htmlFile);
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  for (const match of scripts) {
    const attrs = match[1] || '';
    const src = (attrs.match(/\bsrc=["']([^"']+)["']/i) || [])[1];
    if (src && !/^(?:https?:)?\/\//i.test(src)) {
      const relative = src.split(/[?#]/)[0];
      if (!exists(relative)) fail(`${htmlFile}: 로컬 스크립트 누락 ${relative}`);
    }
    const type = (attrs.match(/\btype=["']([^"']+)["']/i) || [])[1] || '';
    if (!src && !/json/i.test(type) && match[2].trim()) new vm.Script(match[2], { filename: htmlFile });
  }
}

function runFiles(files, initial = {}) {
  const context = vm.createContext({ window: { ...initial } });
  for (const file of files) new vm.Script(read(file), { filename: file }).runInContext(context);
  return context.window;
}

/** SOFTM-SEO-LANDING START 날짜:20260903 : 검색 대표 페이지와 실제 지도 유형의 연결 관계를 한 곳에서 검증 */
const categoryLandingPages = {
  facility: 'nursing-home-map.html',
  daycare: 'daycare-map.html', // SOFTM-DAYCARE-LANDING 날짜:20260904 : 주야간보호도 공통 안내를 거치는 진입 경로를 검증
  'home-care': 'home-care-map.html',
  'home-nursing': 'home-nursing-map.html',
  'home-bath': 'home-bath-map.html',
  'short-stay': 'short-stay-care-map.html',
  'welfare-equipment': 'welfare-equipment-map.html', // SOFTM-CARE-CATEGORIES 날짜:20260904 : 복지용구도 안내·지도·사이트맵·광고 공통 경로를 검증
  dementia: 'dementia-care-map.html',
  'nursing-hospital': 'nursing-hospital-map.html'
};
const indexCategories = Object.keys(categoryLandingPages);
const landingPages = [...new Set(Object.values(categoryLandingPages))];
const longTermCareLandingPages = landingPages.filter(page => page !== categoryLandingPages['nursing-hospital']); // SOFTM-LTC-KEYWORD 날짜:20260914 : 요양병원을 장기요양기관 찾기 구문 검사 대상에서 제외
/** SOFTM-SEO-LANDING END */

for (const html of ['index.html', 'index.html', 'gwangmyeong-daycare-center-map.html', ...landingPages]) localScripts(html); // SOFTM-DAYCARE-REDIRECT 날짜:20260924 : 전용 지도 제거 후 통합 지도와 안내 화면만 검사
localScripts('about.html'); // SOFTM-BRAND-IDENTITY 날짜:20260904 : 신규 소개 문서의 로컬 참조·스크립트 오류도 검사
localScripts('service-guide.html'); // SOFTM-SEAMLESS-JOURNEY 날짜:20261119 : 전체 4단계 여정의 고정 안내 주소와 공용 스타일 의존성을 검사
localScripts('data-status.html'); // SOFTM-DATA-STATUS 날짜:20260910 : 수집 현황 페이지의 정적 의존성이 배포에서 빠지지 않도록 검사
localScripts('care-cost.html'); // SOFTM-CARE-COST-CHECK 날짜:20260904 : 공통 비용 화면의 스크립트와 공식 요금 계산 경계도 배포 전에 확인
localScripts('care-gap-map.html'); // SOFTM-CARE-GAP 날짜:20261123 : 수요·공급 지도에 필요한 로컬 모듈이 배포에서 빠지지 않도록 검사
execFileSync(process.execPath, ['--test', path.join(root, 'scripts/care-cost.test.mjs')], { stdio: 'inherit' }); // SOFTM-CARE-COST-CHECK 날짜:20260904 : 감경·면제·한도·등급 조건의 예산 회귀를 정기 검사에 포함

execFileSync(process.execPath, ['--test', path.join(root, 'scripts/care-basket.test.mjs')], { stdio: 'inherit' }); // SOFTM-BASKET-TEST 날짜:20260904 : 비교함 순서·검색 복귀·늦은 경로 취소를 정기 검사에 포함
execFileSync(process.execPath, ['--test', path.join(root, 'scripts/care-location.test.mjs')], { stdio: 'inherit' }); // SOFTM-LOCATION 날짜:20260905 : 모바일 권한·신호 실패 구분과 재시도·취소 회귀를 정기 검사에 포함

/** SOFTM-ROOT-MAP START 날짜:20260925 : 실제 홈페이지는 통합 지도이므로 유형 안내의 지도 연결만 검사한다. */
const indexSource = read('index.html');
for (const category of indexCategories) {
  const landingPage = categoryLandingPages[category];
  const mapPage = `index.html?type=${category}`;
  const landing = read(landingPage);
  if (!landing.includes(`href="${mapPage}"`) || landing.includes('href="nationwide-daycare-map.html"')) fail(`${landingPage}: ${category} 통합 지도 연결 불일치`);
  if (!landing.includes(`data-care-category="${category}"`)) fail(`${landingPage}: 제휴 문의 기관 유형 누락`);
  if ((landing.match(/id="categoryAdZone"/g) || []).length !== 1 || !landing.includes('category-landing-ads.js') || !landing.includes('category-landing-ad-config.js')) fail(`${landingPage}: 2단계 전용 광고 영역·설정 누락`);
  if (category !== 'daycare' && (!landing.includes('href="daycare-map.html"') || landing.includes('href="nationwide-daycare-map.html"'))) fail(`${landingPage}: 주야간보호 안내 진입 누락`);
}
const careManifest = JSON.parse(read('data/care/manifest.json'));
/** SOFTM-ROOT-MAP END */
/** SOFTM-SEO-FACILITY-CHECK START 날짜:20260907 : 요양원 대표 페이지가 핵심 검색 과제와 실제 비교·해석 내용을 함께 유지하도록 검증 */
const facilityLanding = read('nursing-home-map.html');
if (!facilityLanding.includes(`<title>전국 요양원 ${careManifest.facility.count.toLocaleString('ko-KR')}곳 찾기·비교`) || !facilityLanding.includes('<h1 id="page-title">전국 요양원 찾기·비교</h1>')) fail('nursing-home-map.html: 전국 요양원 찾기 대표 제목 불일치');
const facilityHead = facilityLanding.match(/<!-- \/\*\* SOFTM-SEO-FACILITY-INTENT START[\s\S]*?<!-- \/\*\* SOFTM-SEO-FACILITY-INTENT END \*\/ -->/)?.[0] || '';
const facilityHeadCounts = [...facilityHead.matchAll(/(?<![\d,])([\d,]+)곳/g)].map(match => Number(match[1].replaceAll(',', '')));
if (facilityHeadCounts.length !== 5 || facilityHeadCounts.some(count => count !== careManifest.facility.count)) fail('nursing-home-map.html: 검색 메타 기관 수가 매니페스트와 다릅니다.');
for (const required of ['요양원 찾기에서 먼저 비교할 네 가지', '요양원 찾기 자주 묻는 질문', '평가정보 미확인은 낮은 등급을 뜻하나요?', '요양원과 요양병원은 무엇이 다른가요?', '기관 수는 공단 수집목록의 기관기호 기준입니다.']) {
  if (!facilityLanding.includes(required)) fail(`nursing-home-map.html: 검색 의도 안내 누락 ${required}`);
}
/** SOFTM-SEO-FACILITY-CHECK END */
/** SOFTM-LTC-KEYWORD START 날짜:20260925 : 검색 대표는 유형 안내 페이지가 맡고 실제 홈페이지는 지도 도구로 유지한다. */
for (const htmlFile of longTermCareLandingPages) {
  const source = read(htmlFile);
  const description = source.match(/<meta\s+name="description"\s+content="([^"]*)"/)?.[1] || '';
  const ogDescription = source.match(/<meta\s+property="og:description"\s+content="([^"]*)"/)?.[1] || '';
  const twitterDescription = source.match(/<meta\s+name="twitter:description"\s+content="([^"]*)"/)?.[1] || '';
  const firstEyebrow = source.match(/<p\s+class="eyebrow">([^<]*)<\/p>/)?.[1] || '';
  const structured = [...source.matchAll(/<script\s+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]));
  if (![description, ogDescription, twitterDescription, firstEyebrow, JSON.stringify(structured)].every(value => value.includes('장기요양기관 찾기'))) fail(`${htmlFile}: 장기요양기관 찾기 설명 신호 누락`);
  if (!source.includes('<meta name="dcterms.modified" content="2026-09-14">')) fail(`${htmlFile}: 장기요양기관 찾기 변경일 누락`);
}
for (const htmlFile of landingPages) {
  if (/<meta\s+name=["']keywords["']/i.test(read(htmlFile))) fail(`${htmlFile}: 검색효과 없는 meta keywords 사용`);
}
const nursingHospitalSource = read(categoryLandingPages['nursing-hospital']);
const nursingHospitalHead = nursingHospitalSource.match(/<head>[\s\S]*?<\/head>/)?.[0] || '';
const nursingHospitalEyebrow = nursingHospitalSource.match(/<p\s+class="eyebrow">([^<]*)<\/p>/)?.[1] || '';
if (nursingHospitalHead.includes('장기요양기관') || nursingHospitalEyebrow.includes('장기요양기관')) fail('nursing-hospital-map.html: 요양병원을 장기요양기관으로 표현함');
/** SOFTM-NURSING-ORGANIZATION-TITLE START 날짜:20260930 : 요청한 요양기관 대표 제목이 검색 메타와 화면에서 다시 요양병원 제목으로 돌아가지 않도록 검사 */
const nursingOrganizationTitle = '전국 요양기관 찾기·위치 비교';
const nursingHospitalTitleSignals = [
  nursingHospitalSource.match(/<title>([^<]*)<\/title>/)?.[1] || '',
  nursingHospitalSource.match(/<meta\s+name="description"\s+content="([^"]*)"/)?.[1] || '',
  nursingHospitalSource.match(/<meta\s+property="og:title"\s+content="([^"]*)"/)?.[1] || '',
  nursingHospitalSource.match(/<meta\s+property="og:description"\s+content="([^"]*)"/)?.[1] || '',
  nursingHospitalSource.match(/<meta\s+name="twitter:title"\s+content="([^"]*)"/)?.[1] || '',
  nursingHospitalSource.match(/<meta\s+name="twitter:description"\s+content="([^"]*)"/)?.[1] || '',
  nursingHospitalSource.match(/<h1\s+id="page-title">([^<]*)<\/h1>/)?.[1] || ''
];
const nursingHospitalStructured = [...nursingHospitalSource.matchAll(/<script\s+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]));
if (!nursingHospitalTitleSignals.every(value => value.includes(nursingOrganizationTitle))) fail('nursing-hospital-map.html: 요양기관 대표 제목 신호 불일치');
if (!nursingHospitalStructured.some(item => item['@type'] === 'CollectionPage' && item.name === nursingOrganizationTitle && item.description?.includes(nursingOrganizationTitle))) fail('nursing-hospital-map.html: 요양기관 구조화 데이터 제목 불일치');
if (!nursingHospitalSource.includes('<meta name="dcterms.modified" content="2026-09-30">')) fail('nursing-hospital-map.html: 요양기관 대표 제목 변경일 누락');
/** SOFTM-NURSING-ORGANIZATION-TITLE END */
/** SOFTM-LTC-KEYWORD END */
/** SOFTM-LANDING-ADS START 날짜:20260904 : 안내 광고가 기존 수익 슬롯을 재사용하거나 잘못된 크기로 요청되지 않도록 검증 */
const landingAdConfig = runFiles(['category-landing-ad-config.js']).CATEGORY_LANDING_AD_CONFIG;
const existingAdUnits = [...read('nationwide-care-ad-config.js').matchAll(/unit:\s*['"]([^'"]+)['"]/g)].map(match => match[1]); // SOFTM-ROOT-MAP 날짜:20260925 : 실제 지도 설정만 기존 광고 단위로 검사한다.
for (const [device, width, height] of [['desktop', 728, 90], ['mobile', 320, 100]]) {
  const slot = landingAdConfig.kakao[device];
  if (slot.width !== width || slot.height !== height) fail(`안내 ${device} 광고 크기 불일치`);
  if (slot.unit && existingAdUnits.includes(slot.unit)) fail(`안내 ${device} 광고에 인덱스·지도 광고 단위 재사용`);
}
/** SOFTM-LANDING-ADS END */

/** SOFTM-SEO-LANDING-CHECK START 날짜:20260903 : 공개 도메인·브랜드·검색 대표 페이지와 지도 도구의 색인 경계가 다시 섞이지 않도록 자동 검증 */
const publicOrigin = 'https://dolbomhannun.kr'; // SOFTM-DOMAIN-MIGRATION 날짜:20261124 : 전체 프로젝트의 대표 URL을 새 공식 도메인으로 검증
if (read('CNAME').trim() !== new URL(publicOrigin).hostname) fail('CNAME과 검색 대표 Origin이 다릅니다.');
const robotsSource = read('robots.txt');
const sitemapDirectives = [...robotsSource.matchAll(/^Sitemap:\s*(\S+)/gim)].map(match => match[1]);
if (sitemapDirectives.length !== 1 || sitemapDirectives[0] !== `${publicOrigin}/sitemap.xml`) fail('robots.txt는 공개 도메인의 단일 sitemap.xml만 안내해야 합니다.');
const sitemapSource = read('sitemap.xml');
/** SOFTM-LTC-KEYWORD START 날짜:20260914 : 장기요양기관 찾기 구문을 변경한 9개 대표 URL의 수정일과 사이트맵 신호를 함께 검증 */
for (const [htmlFile, publicUrl] of [['index.html', `${publicOrigin}/`], ...longTermCareLandingPages.map(htmlFile => [htmlFile, `${publicOrigin}/${htmlFile}`])]) {
  const declared = read(htmlFile).match(/<meta name="dcterms\.modified" content="(\d{4}-\d{2}-\d{2})">/)?.[1];
  const entry = [...sitemapSource.matchAll(/<url>[\s\S]*?<\/url>/g)].map(match => match[0]).find(value => value.includes(`<loc>${publicUrl}</loc>`));
  if (!declared || !entry?.includes(`<lastmod>${declared}</lastmod>`)) fail(`${htmlFile}: 선언 수정일과 사이트맵 lastmod가 다릅니다.`);
}
/** SOFTM-LTC-KEYWORD END */
const sitemapUrls = [...sitemapSource.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1].replaceAll('&amp;', '&'));
const expectedSitemapUrls = [
  `${publicOrigin}/`,
  `${publicOrigin}/care-gap-map.html`, // SOFTM-CARE-GAP 날짜:20261123 : 수요·공급 지도의 고정 공개 주소를 검색 대표 목록에 포함
  `${publicOrigin}/service-guide.html`, // SOFTM-SEAMLESS-JOURNEY 날짜:20261119 : 전체 이용 여정의 고정 주소와 사이트맵 수정일을 유지
  `${publicOrigin}/about.html`, // SOFTM-BRAND-IDENTITY 날짜:20260904 : 유형 안내 외에 독립 서비스의 소개 문서도 검색 대표 목록에 포함
  `${publicOrigin}/data-status.html`, // SOFTM-DATA-STATUS 날짜:20260910 : 공개 수집 현황의 대표 주소가 사이트맵에서 누락되지 않도록 검사
  `${publicOrigin}/care-cost.html`, // SOFTM-CARE-COST-CHECK 날짜:20260904 : 비용 안내는 개인 입력이 없는 단일 대표 주소만 색인
  `${publicOrigin}/advertise.html`, // SOFTM-B2B-REVENUE 날짜:20260917 : 신규 사업자 상품의 검색 대표 주소를 허용
  ...landingPages.map(page => `${publicOrigin}/${page}`),
  ...getRegionalSeoPages(root).pages.map(page => page.url) // SOFTM-SEO-REGIONAL-CHECK 날짜:20260904 : 지역별 실기관 페이지의 누락과 임의 주소 추가를 함께 차단
];
if (sitemapUrls.length !== expectedSitemapUrls.length || expectedSitemapUrls.some(url => !sitemapUrls.includes(url))) fail('sitemap.xml 공개 페이지 목록이 누락되거나 불필요한 URL을 포함합니다.');
const indexablePages = [['index.html', `${publicOrigin}/`], ['about.html', `${publicOrigin}/about.html`], ...landingPages.map(page => [page, `${publicOrigin}/${page}`])]; // SOFTM-BRAND-IDENTITY 날짜:20260904 : 소개 문서의 색인 허용·대표 주소·브랜드 메타도 같은 기준으로 검사
indexablePages.push(['service-guide.html', `${publicOrigin}/service-guide.html`]); // SOFTM-SEAMLESS-JOURNEY 날짜:20261119 : 4단계 안내 페이지의 canonical·OG·구조화 데이터를 유지
indexablePages.push(['data-status.html', `${publicOrigin}/data-status.html`]); // SOFTM-DATA-STATUS 날짜:20260910 : 현황 페이지의 공개 대표 주소와 구조화 데이터를 함께 검사
indexablePages.push(['care-cost.html', `${publicOrigin}/care-cost.html`]); // SOFTM-CARE-COST-CHECK 날짜:20260904 : 비용 안내의 브랜드·대표 주소·구조화 데이터도 함께 검사
indexablePages.push(['advertise.html', `${publicOrigin}/advertise.html`]); // SOFTM-B2B-REVENUE 날짜:20260917 : 상품 안내도 검색 대표 메타를 검증
indexablePages.push(['care-gap-map.html', `${publicOrigin}/care-gap-map.html`]); // SOFTM-CARE-GAP 날짜:20261123 : 수요·공급 지도의 canonical·OG·구조화 데이터를 함께 검사
for (const [htmlFile, canonical] of indexablePages) {
  const source = read(htmlFile);
  if (!source.includes('<meta name="robots" content="index,follow')) fail(`${htmlFile}: 검색 허용 robots 메타 누락`);
  if (!source.includes('rel="canonical"') || !source.includes(`href="${canonical}"`)) fail(`${htmlFile}: 공개 도메인 canonical 누락`);
  if (!source.includes(`content="${canonical}"`)) fail(`${htmlFile}: 공개 도메인 OG URL 누락`);
  if (!source.includes('property="og:site_name" content="돌봄한눈"')) fail(`${htmlFile}: 돌봄한눈 사이트명 누락`);
  const jsonLdBlocks = [...source.matchAll(/<script\s+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];
  if (!jsonLdBlocks.length) fail(`${htmlFile}: JSON-LD 구조화 데이터 누락`);
  for (const block of jsonLdBlocks) JSON.parse(block[1]);
}
const careMapSource = read('index.html');
if (!careMapSource.includes('<meta name="robots" content="index,follow')) fail('전국 요양 지도는 검색 등록을 허용하는 index,follow 메타를 유지해야 합니다.'); // SOFTM-SEO-INDEX 날짜:20260904 : 지도 검색 등록을 차단했던 noindex 설정이 다시 적용되지 않도록 검사
if (!careMapSource.includes('const LANDING_URLS=') || !careMapSource.includes('canonicalUrl=new URL(LANDING_URLS[TYPE]')) fail('전국 요양 지도와 검색 대표 페이지의 유형별 canonical 연결 누락');
for (const [category, landingPage] of Object.entries(categoryLandingPages)) {
  if (!careMapSource.includes(`${category}:'${landingPage}'`) && !careMapSource.includes(`'${category}':'${landingPage}'`)) fail(`전국 요양 지도: ${category} 검색 대표 페이지 연결 누락`);
}
const directionsSource = read('services/firebase-api/directions-core.js'); // SOFTM-CLOUDFLARE-DIRECTIONS 날짜:20261206 : 호환 구현도 공식 Origin 계약을 유지
if (!directionsSource.includes(`"${publicOrigin}"`)) fail('길찾기 API의 공식 공개 Origin 허용 누락');
if (!careMapSource.includes('https://juyuhannun-directions.softm.workers.dev/directions')) fail('전국 요양 지도: 공용 Cloudflare 길찾기 주소 누락');
if (careMapSource.includes('asia-northeast3-softm-hannun-api.cloudfunctions.net/directions')) fail('전국 요양 지도: 결제 중단된 Firebase 길찾기 주소가 남아 있습니다.');
if (careMapSource.includes('daycare-directions-proxy.vercel.app')) fail('전국 요양 지도: 폐기한 Vercel 길찾기 주소가 남아 있습니다.');
// SOFTM-CLOUDFLARE-ACCOUNT 날짜:20261117 : 공통 계정 모듈 의존성은 검색 대표 주소와 구분하며 기존 대표 Origin 검사는 유지
if (['index.html', ...landingPages, 'robots.txt', 'sitemap.xml'].some(file => read(file).replace(/https:\/\/softm\.github\.io\/shared\/platform\/v1\/cloudflare-site-boot\.mjs\?site=homecare(?:&amp;|&)v=20261117-cf-1/g,'').includes('https://softm.github.io'))) fail('검색 설정에 예전 GitHub Pages 대표 주소가 남아 있습니다.'); // SOFTM-MEMBERS 날짜:20261120 : 명시적인 이전 보관소 복원 모듈만 대표 주소 검사에서 제외
/** SOFTM-SEO-LANDING-CHECK END */

/** SOFTM-GEOCODER-CHECK START 날짜:20260902 : 서버 주소 API 재유입과 SDK·캐시 응답 형식 회귀를 자동 검증 */
for (const html of ['index.html']) {
  const source = read(html);
  if (/\/api\/(?:geocode|reverse-geocode)\b/.test(source)) fail(`${html}: 제거한 주소 변환 서버 API 호출이 남아 있습니다.`);
  if (!source.includes('naver-geocoder.js')) fail(`${html}: 공용 주소 변환 모듈 누락`);
  const sdkUrls = source.match(/https:\/\/oapi\.map\.naver\.com\/openapi\/v3\/maps\.js\?[^'"\s]+/g) || [];
  if (sdkUrls.length !== 1) fail(`${html}: 네이버 Maps JavaScript SDK는 한 번만 로드해야 합니다.`);
  const sdkUrl = sdkUrls[0] || '';
  if (!/[?&]ncpKeyId=etfcybk8vf(?:&|$)/.test(sdkUrl)) fail(`${html}: Geocoding 권한이 연결된 네이버 Maps API Key ID가 아닙니다.`); // SOFTM-MAPS-KEY 날짜:20260902 : 잘못된 구형 Client ID가 다시 배포되지 않도록 신규 Key ID를 고정 검증
  if (!/[?&]submodules=[^&]*\bgeocoder\b/.test(sdkUrl)) fail(`${html}: 네이버 SDK geocoder 서브모듈 누락`);
}
if (exists('services/firebase-api/geocode.js') || exists('services/firebase-api/reverse-geocode.js')) fail('삭제 대상 주소 변환 서버 API 파일이 남아 있습니다.');

/** SOFTM-NHIS-DETAIL-FALLBACK-CHECK START 날짜:20260903 : 상세 수집 진행 중에도 두 지도에서 공단 기준자료가 오류 대신 표시되도록 검사 */
const careSource = read('index.html');
const nhisLoaderSource = read('nhis-static-data.js');
if (!careSource.includes('officialSummaryTabData') || !careSource.includes('공단 기준자료 우선 표시')) fail('전국 요양 공단 상세 기준자료 대체 표시 누락');
if (!nhisLoaderSource.includes("collected('detail'") || !nhisLoaderSource.includes('code?(details[code]||null)')) fail('공단 상세 수집목록 검사 또는 급여코드 오조회 방지 누락');
if (!nhisLoaderSource.includes('.json.gz') || !nhisLoaderSource.includes("new DecompressionStream('gzip')")) fail('공단 상세 gzip 경로 또는 브라우저 압축 해제 로직 누락'); // SOFTM-NHIS-GZIP 날짜:20260903 : 비압축 상세가 다시 배포되어 GitHub Pages 용량을 초과하지 않도록 검사
/** SOFTM-NHIS-DETAIL-FALLBACK-CHECK END */

async function verifyGeocoderModule() {
  const storage = new Map();
  let geocodeCalls = 0;
  let reverseCalls = 0;
  class LatLng {
    constructor(lat, lng) { this.latitude = lat; this.longitude = lng; }
    lat() { return this.latitude; }
    lng() { return this.longitude; }
  }
  const service = {
    Status: { OK: 'OK' },
    OrderType: { ROAD_ADDR: 'roadaddr', ADDR: 'addr' },
    geocode({ query }, callback) {
      geocodeCalls += 1;
      callback('OK', { v2: { addresses: query.includes('광명시') ? [{ x: '126.848121', y: '37.481552' }] : [] } });
    },
    reverseGeocode({ coords, orders }, callback) {
      reverseCalls += 1;
      if (orders !== 'roadaddr,addr') fail('공용 역주소 변환 orders 오류');
      const wardBoundary = coords.lng() < 126.8;
      const region = wardBoundary
        ? { area1: { name: '경기도' }, area2: { name: '부천시' }, area3: { name: '소사구' }, area4: { name: '소사본동' } }
        : { area1: { name: '경기도' }, area2: { name: '광명시' }, area3: { name: '광명동' }, area4: { name: '' } };
      callback('OK', { v2: { results: [
        { name: 'roadaddr', region, land: { name: wardBoundary ? '경인로' : '오리로', number1: '1034', number2: '1' } },
        { name: 'addr', region, land: { name: '', number1: '158', number2: '123' } }
      ] } });
    }
  };
  const browserWindow = {
    localStorage: {
      getItem(key) { return storage.has(key) ? storage.get(key) : null; },
      setItem(key, value) { storage.set(key, value); }
    },
    naver: { maps: { Service: service, LatLng } }
  };
  const context = vm.createContext({ window: browserWindow, console });
  new vm.Script(read('naver-geocoder.js'), { filename: 'naver-geocoder.js' }).runInContext(context);
  const api = browserWindow.NaverGeocoder;
  const [first, duplicate] = await Promise.all([
    api.geocodeAddress('경기도 광명시 오리로 1034-1'),
    api.geocodeAddress('  경기도  광명시  오리로  1034-1  ')
  ]);
  if (!first || first.lat !== 37.481552 || first.lng !== 126.848121) fail('공용 주소 변환 x/y 숫자 변환 오류');
  if (duplicate.lat !== first.lat || duplicate.lng !== first.lng || geocodeCalls !== 1) fail('공용 주소 변환 캐시·중복 요청 제거 오류');
  const gwangmyeong = await api.reverseGeocode(first.lat, first.lng);
  if (gwangmyeong.province !== '경기도' || gwangmyeong.city !== '광명시' || gwangmyeong.district !== '광명동') fail('광명시 역주소 지역 추출 오류');
  if (gwangmyeong.roadAddress !== '경기도 광명시 오리로 1034-1' || !gwangmyeong.jibunAddress) fail('도로명·지번주소 구성 오류');
  const cachedReverse = await api.reverseGeocode(first.lat + 0.000001, first.lng + 0.000001);
  if (cachedReverse.city !== '광명시' || reverseCalls !== 1) fail('역주소 반올림 캐시 오류');
  const sosa = await api.reverseGeocode(37.48, 126.79);
  if (sosa.city !== '부천시 소사구' || sosa.district !== '소사본동') fail('소사구 경계지역 정규화 오류');
}
await verifyGeocoderModule();
/** SOFTM-GEOCODER-CHECK END */

/** SOFTM-DATA-UNIFIED START 날짜:20260904 : JS 실행 결과 대신 수집 JSON 기반 검색 자료와 실제 공용 로더를 검증 */
const manifest = JSON.parse(read('data/care/manifest.json'));
const categoryRows = {};
for (const [category, meta] of Object.entries(manifest)) {
  const file = `data/care/${meta.file}`;
  if (!exists(file)) fail(`${category}: 검색 자료 누락 ${file}`);
  const rows = JSON.parse(gunzipSync(fs.readFileSync(path.join(root, file))));
  categoryRows[category] = rows;
  if (rows.length !== meta.count) fail(`${category}: ${rows.length}곳, 매니페스트 ${meta.count}곳`);
  if (rows.filter(row => row.g).length !== meta.evaluationCount) fail(`${category}: 평가 연결 수 불일치`);
  if (new Set(rows.map(row => row.i)).size !== rows.length) fail(`${category}: 기관기호 중복`);
}
const careDaycare = categoryRows.daycare;
const loaderContext = vm.createContext({ window: {}, document: { baseURI: 'https://example.test/' }, URL, Blob, Response, TextDecoder, DecompressionStream, Uint8Array,
  fetch: async url => { const file = path.join(root, new URL(url).pathname); return new Response(fs.readFileSync(file)); }
});
vm.runInContext(read('care-data.js'), loaderContext);
const daycare = await loaderContext.window.CareData.category('daycare');
const evaluations = Object.fromEntries(daycare.filter(row => row.ev).map(row => [row.i, row.ev]));
for (const file of ['index.html', 'index.html']) {
  if (!read(file).includes('care-data.js')) fail(`${file}: 수집 JSON 공용 로더 누락`);
  if (/nationwide-(?:care-data|care-manifest|daycare-data|daycare-evaluations)/.test(read(file))) fail(`${file}: 폐기한 기관 데이터 JS 참조`);
}
if (exists('nationwide-care-data') || exists('nationwide-care-manifest.js') || exists('nationwide-daycare-evaluations.js') || fs.readdirSync(root).some(file => /^nationwide-daycare-data-.*\.js$/.test(file))) fail('이전 기관 데이터 JS가 다시 생성되었습니다.');
execFileSync('python3', [path.join(root, 'scripts/test_care_data.py')], { stdio: 'inherit' });
/** SOFTM-ADVANCED-SEARCH START 날짜:20260904 : 공단 검색 인덱스의 누락·조건 조합·공유 복원을 정기 검사에 포함 */
execFileSync(process.execPath, ['--test', path.join(root, 'scripts/advanced-search.test.mjs')], { stdio: 'inherit' });
execFileSync(process.execPath, ['--test', path.join(root, 'scripts/care-popup-geometry.test.mjs'), path.join(root, 'scripts/care-decision-summary.test.mjs'), path.join(root, 'scripts/map-marker-labels.test.mjs'), path.join(root, 'scripts/map-marker-placement.test.mjs')], { stdio: 'inherit' }); // SOFTM-MARKER-PLACEMENT 날짜:20260930 : 확대 정보·대체 이름표 배치·같은 좌표 기관의 누락 방지를 기본 검증에 포함
// SOFTM-DAYCARE-REDIRECT 날짜:20260924 : 제거한 전용 지도 조회 흐름 전용 회귀검사는 통합 지도 검사로 대체
execFileSync('python3', ['-m', 'unittest', 'discover', '-s', path.join(root, 'scripts'), '-p', 'test_nhis_search.py'], { stdio: 'inherit' });
/** SOFTM-ADVANCED-SEARCH END */
execFileSync(process.execPath, ['--test', path.join(root, 'scripts/care-data.test.mjs')], { stdio: 'inherit' });
/** SOFTM-DATA-UNIFIED END */

/** SOFTM-CARE-CATEGORIES START 날짜:20260904 : 기관 수가 맞아도 특정 급여·치매전담 기관이 잘못 분류되는 회귀를 차단 */
if (Object.keys(manifest).length !== indexCategories.length || indexCategories.some(category => !manifest[category])) fail('안내 페이지와 데이터 카테고리 불일치');
if (!categoryRows.facility.length || !categoryRows['welfare-equipment'].length) fail('요양시설 또는 복지용구 자료가 비어 있습니다.'); // SOFTM-DATA-UNIFIED 날짜:20260904 : 기관 수는 과거 엑셀 상수 대신 현재 수집목록과 대조
if (categoryRows['welfare-equipment'].some(row => row.t.split(',').some(code => !['B06', 'C06'].includes(code)))) fail('복지용구에 다른 급여가 혼입되었습니다.');
for (const record of categoryRows.dementia) {
  for (const code of record.t.split(',')) {
    const parent = /^[HI]/.test(code) ? 'daycare' : 'facility';
    if (!categoryRows[parent].some(row => row.i === record.i && row.t.split(',').includes(code))) fail(`${record.i}: 치매전담 ${code}가 기본 ${parent}에서 누락되었습니다.`);
  }
}
if (!indexSource.includes('요양원·공동생활가정') || !indexSource.includes('치매전담형') || !indexSource.includes('요양병원(의료기관)')) fail('실제 급여 범위를 설명하는 카테고리 명칭 누락');
/** SOFTM-CARE-CATEGORIES END */


for (const file of ['nationwide-care-ad-config.js', 'partner-inquiry-config.js', 'partner-inquiry.js']) new vm.Script(read(file), { filename: file }); // SOFTM-DAYCARE-REDIRECT 날짜:20260924 : 전용 광고 설정 제거 후 통합 지도 광고·문의 설정만 검사
for (const file of ['naver-geocoder.js', 'nhis-static-data.js', 'services/firebase-api/index.js', 'services/firebase-api/directions-core.js']) { // SOFTM-FIREBASE-DIRECTIONS 날짜:20261026 : 정적 데이터와 공용 Firebase 길찾기 진입점·핵심 핸들러를 함께 검사
  execFileSync(process.execPath, ['--check', path.join(root, file)], { stdio: 'pipe' });
}

console.log(`검사 완료: 주야간보호 ${daycare.length.toLocaleString()}곳 · 평가 ${Object.keys(evaluations).length.toLocaleString()}곳 · 전국 요양 ${Object.keys(manifest).length}개 유형`);
