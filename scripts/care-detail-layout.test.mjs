/** SOFTM-DETAIL-LAYOUT START 날짜:20260911 : 내비 목적지 좌표와 입력 이스케이프를 검증해 잘못된 기관 연결을 방지 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const context={window:{},document:{readyState:"loading",addEventListener(){}},navigator:{userAgent:'desktop'},URLSearchParams}; // SOFTM-DETAIL-SWIPE 날짜:20261005 : 순수 기능 검사에서는 실제 DOM 초기화를 대기시킴
const detailLayoutCss=readFileSync(new URL('../care-detail-layout.css',import.meta.url),'utf8');
const decisionSummaryCss=readFileSync(new URL('../care-decision-summary.css',import.meta.url),'utf8');
const detailLayoutJs=readFileSync(new URL('../care-detail-layout.js',import.meta.url),'utf8');
const mapHtml=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const facilityStateJs=readFileSync(new URL('../care-facility-state.js',import.meta.url),'utf8');
vm.runInNewContext(detailLayoutJs,context);
const {links,address}=context.window.CareDetailLayout;
const c={n:'센터 & 분원',a:'서울시 테스트로 3'},point={lat:37.5,lng:127.1};
test('모바일 내비는 목적지 좌표와 이름을 전달한다',()=>{
 const ios=new URL(links(c,point,'iPhone').href);
 assert.equal(ios.protocol,'nmap:');assert.equal(ios.hostname,'navigation');assert.equal(ios.searchParams.get('dlat'),'37.5');assert.equal(ios.searchParams.get('dlng'),'127.1');assert.equal(ios.searchParams.get('dname'),c.n);
 const android=links(c,point,'Android').href;
 assert.match(android,/^intent:\/\/navigation/);assert.match(android,/package=com.nhn.android.nmap/);assert.match(android,/S.browser_fallback_url=/);
});
test('좌표 없음 또는 잘못된 좌표는 내비 좌표를 추정하지 않는다',()=>{
 for(const value of [null,{lat:0,lng:0},{lat:NaN,lng:127}]){
  const route=links(c,value,'Android');assert.match(route.href,/^https:\/\/map.naver.com\/p\/search\//);assert.equal(route.label,'주소로 지도 검색');
 }
});
test('PC 길안내도 이름 검색 대신 목적지 좌표를 지정한다',()=>{assert.match(links(c,point,'desktop').href,/,37.5,127.1$/)});
test('주소와 기관명에 HTML이 있어도 실행되는 마크업을 만들지 않는다',()=>{
 const html=address({n:'<img src=x onerror=alert(1)>',a:'"><script>alert(1)</script>'},point);
 assert.ok(!html.includes('<script>'));assert.ok(!html.includes('<img'));assert.match(html,/data-care-address="&quot;&gt;&lt;script&gt;/);
});
/** SOFTM-DETAIL-LAYOUT END */

/** SOFTM-MAP-LINK START 날짜:20260911 : 주소·명칭 결합 재발과 좌표 없는 기관의 연결 오류를 방지 */
test('외부 지도는 주소만 검색하고 카카오는 확인 좌표를 바로 연다',()=>{
 const result=context.window.CareDetailLayout.externalMaps(c,point);
 assert.equal(decodeURIComponent(new URL(result.naver).pathname),'/p/search/'+c.a);
 assert.equal(decodeURIComponent(new URL(result.kakao).pathname),'/link/map/'+c.n+',37.5,127.1');
});
test('좌표 미확인은 주소, 주소 누락은 기관명 하나만 검색한다',()=>{
 for(const p of [null,{lat:NaN,lng:127},{lat:0,lng:0}]){
  const result=context.window.CareDetailLayout.externalMaps(c,p);
  assert.equal(decodeURIComponent(new URL(result.kakao).pathname),'/link/search/'+c.a);
 }
 const result=context.window.CareDetailLayout.externalMaps({n:'센터 & 분원',a:'  '},null);
 assert.equal(decodeURIComponent(new URL(result.naver).pathname),'/p/search/센터 & 분원');
 assert.equal(decodeURIComponent(new URL(result.kakao).pathname),'/link/search/센터 & 분원');
});
/** SOFTM-MAP-LINK END */

/** SOFTM-INSTITUTION-SHARE START 날짜:20260914 : 공유가 사용자 위치·검색조건을 유출하지 않고 기관을 정확히 지정하는지 확인 */
test('기관 공유 링크는 공개 도메인의 유형과 기관기호만 포함한다',()=>{
 const layout=context.window.CareDetailLayout;
 const url=new URL(layout.institutionUrl({i:'A&12',n:'기관'},'home-care'));
 assert.equal(url.origin,'https://dolbomhannun.kr');
 assert.equal(url.pathname,'/index.html');
 assert.deepEqual([...url.searchParams.keys()],['type','institution']);
 assert.equal(url.searchParams.get('institution'),'A&12');
 assert.equal(url.searchParams.get('type'),'home-care');
 const html=layout.shareButton({i:'1',n:'"><img src=x>',a:'"주소'},'daycare');
 assert.ok(!html.includes('<img'));assert.match(html,/data-share-name="&quot;&gt;&lt;img/);
});
/** SOFTM-INSTITUTION-SHARE END */

/** SOFTM-INSTITUTION-SHARE-FALLBACK START 날짜:20260914 : 공유 취소를 실패로 처리하거나 복사 실패를 성공으로 알리는 회귀 방지 */
test('기관 공유는 기본 공유창 취소를 존중하고 실패 시 링크 복사를 시도한다',async()=>{
 for(const mode of ['copy','native-fail','cancel','copy-fail']){
  let click,copied='';const label={textContent:'공유'};
  const button={disabled:false,isConnected:true,dataset:{shareName:'기관',shareAddress:'공개 주소',institutionShare:'https://dolbomhannun.kr/?institution=1'},querySelector:()=>label};
  const navigator={clipboard:{writeText:async value=>{if(mode==='copy-fail')throw Error();copied=value;}}};
  if(mode==='native-fail'||mode==='cancel')navigator.share=async()=>{const error=Error();error.name=mode==='cancel'?'AbortError':'NotAllowedError';throw error;};
  const sandbox={window:{},navigator,URLSearchParams,setTimeout(){},document:{readyState:'loading',addEventListener:(name,fn,capture)=>{if(name==='click'&&!capture)click=fn;}} /* SOFTM-DETAIL-SWIPE 날짜:20261005 : 공유 검사는 다른 제스처 이벤트와 분리 */};
  vm.runInNewContext(readFileSync(new URL('../care-detail-layout.js',import.meta.url),'utf8'),sandbox);
  await click({target:{closest:()=>button},preventDefault(){},stopPropagation(){}});
  assert.equal(button.disabled,false);
  assert.equal(copied,mode==='cancel'||mode==='copy-fail'?'':button.dataset.institutionShare);
  assert.equal(label.textContent,mode==='cancel'?'공유':mode==='copy-fail'?'재시도':'복사됨');
 }
});
/** SOFTM-INSTITUTION-SHARE-FALLBACK END */

/** SOFTM-POPUP-SHARE START 날짜:20260916 : 지도 공유가 열린 팝업을 우선하고 닫힌 팝업은 조회 공유를 유지하는지 검사 */
test('팝업 상태의 지도 공유는 기관 URL만 전달하고 일반 지도 공유는 가로채지 않는다',async()=>{
 const listeners=[];let payload,stopped=false;
 const label={textContent:'공유'};
 const button={disabled:false,isConnected:true,dataset:{shareName:'기관',shareAddress:'주소',institutionShare:'https://dolbomhannun.kr/?type=facility&institution=14119001002'},querySelector:()=>label,getClientRects:()=>[{}]};
 const sandbox={window:{},URLSearchParams,setTimeout(){},getComputedStyle:()=>({visibility:'visible'}),navigator:{share:async data=>{payload=data}},document:{readyState:'loading',addEventListener:(name,fn,capture)=>listeners.push({fn,capture}) /* SOFTM-DETAIL-SWIPE 날짜:20261005 : 실제 DOM 초기화 없이 공유 핸들러만 검사 */,querySelectorAll:()=>[button]}};
 vm.runInNewContext(readFileSync(new URL('../care-detail-layout.js',import.meta.url),'utf8'),sandbox);
 const handler=listeners.find(item=>item.capture).fn;
 handler({target:{closest:()=>true},preventDefault(){},stopImmediatePropagation(){stopped=true}});
 await Promise.resolve();await Promise.resolve();
 assert.equal(stopped,true);assert.equal(payload.url,button.dataset.institutionShare);assert.equal('text' in payload,false);
 stopped=false;button.getClientRects=()=>[];
 handler({target:{closest:()=>true},preventDefault(){},stopImmediatePropagation(){stopped=true}});
 assert.equal(stopped,false);
});
/** SOFTM-POPUP-SHARE END */

/** SOFTM-DETAIL-SWIPE START 날짜:20261007 : 세로 읽기·짧은 탭을 보호하며 천천히 끈 가로 드래그도 이동 */
test('좌우로 충분히 민 경우만 이전·다음 기관으로 이동한다', () => {
 const step=context.window.CareDetailLayout.swipeStep;
 assert.equal(step(-100,10,250),'next');
 assert.equal(step(100,-10,250),'previous');
 for (const [x,y,time] of [[30,0,100],[70,90,300],[80,60,300]]) assert.equal(step(x,y,time),null);
 assert.equal(step(-64,0,900),'next');
 assert.equal(step(100,0,2000),'previous');
});
test('스와이프 기관 전환은 열린 팝업을 숨기지 않고 내부 내용만 교체한다',()=>{
 const start=mapHtml.indexOf('function openDetailFromSwipe('),end=mapHtml.indexOf('function focusCenter(',start);
 const source=mapHtml.slice(start,end);
 assert.ok(start>=0&&end>start);
 assert.match(source,/openDetail\(c\)/);
 assert.match(source,/CareMapExperience\.beginDetail/);
 assert.doesNotMatch(source,/detailSheet[^\n]*(?:hidden|visibility)|closeDetail\(|focusCenter\(/);
 assert.match(mapHtml,/CareDetailLayout\.navigation\(c,[^\n]+,openDetailFromSwipe\)/);
 assert.doesNotMatch(mapHtml,/CareDetailLayout\.navigation\(c,[^\n]+,focusCenter\)/);
});
/** SOFTM-DETAIL-SWIPE END */

/** SOFTM-DETAIL-HEIGHT START 날짜:20261012 : 모바일 기본 상세 팝업 높이와 캐시 버전을 검증 */
test('모바일 기본 상세 팝업은 확장 전에도 지도와 함께 더 크게 표시한다',()=>{
 assert.match(detailLayoutCss,/body\.care-map-page :is\(#detailSheet,\.mobile-popup-sheet\) \{ height:70dvh; max-height:70dvh;/);
 assert.match(detailLayoutCss,/data-detail-expanded="true"\] \{ height:88dvh; max-height:88dvh; width:100%; \}/);
 assert.match(detailLayoutCss,/@media\(max-width:1000px\)\{[\s\S]*?#detailSheet\[data-detail-expanded="false"\][\s\S]*?height:60dvh;max-height:60dvh;/);
 assert.match(detailLayoutCss,/#detailSheet\[data-detail-expanded="true"\]\{[\s\S]*?top:max\(8px,env\(safe-area-inset-top\)\);[\s\S]*?height:auto;max-height:none/);
 assert.match(detailLayoutCss,/SOFTM-OFFICIAL-TABS START 날짜:20261012/);

});
/** SOFTM-DETAIL-HEIGHT END */

/** SOFTM-FACILITY-STATE START 날짜:20261206 : 팝업과 독립 상세가 최상단·급여·섹션·사진 상태를 같은 주소로 주고받는지 검증 */
test('기관 상세 공통 상태는 대표사진 최상단과 선택 급여·섹션·사진 위치를 보존한다',()=>{
 const location=new URL('https://dolbomhannun.kr/index.html?type=daycare'),replaced=[];
 const sandbox={globalThis:{},URL,location,history:{state:{source:'test'},replaceState(state,title,url){replaced.push({state,url:String(url)});}}};
 vm.runInNewContext(facilityStateJs,sandbox);
 const state=sandbox.globalThis.CareFacilityState,row={t:'daycare,home-care',tn:'주야간보호 · 방문요양'};
 assert.deepEqual(Array.from(state.serviceChoices(row),item=>({...item})),[{code:'daycare',label:'주야간보호'},{code:'home-care',label:'방문요양'}]);
 assert.equal(state.selectedService(row,'home-care'),'home-care');
 assert.equal(state.selectedService(row,'unknown'),'daycare');
 const url=state.detailUrl({base:'care-facility.html',type:'daycare',id:'24119000037',service:'home-care',section:'photos',photoIndex:3});
 assert.equal(url.pathname,'/care-facility.html');assert.equal(url.searchParams.get('service'),'home-care');assert.equal(url.searchParams.get('section'),'photos');assert.equal(url.searchParams.get('photo'),'3');assert.equal(url.hash,'#facility-photos');
 const read=state.read(url);assert.equal(read.section,'photos');assert.equal(read.photoIndex,3);
 const top=state.detailUrl({base:'care-facility.html',type:'daycare',id:'24119000037',section:'top'});assert.equal(top.searchParams.get('section'),'top');assert.equal(top.hash,'');assert.equal(state.read(top).section,'top');
 assert.equal(state.section('#facility-top'),'top');
 state.replace({section:'facility',photoIndex:2});assert.match(replaced[0].url,/section=facility/);assert.match(replaced[0].url,/photo=2/);
});
/** SOFTM-FACILITY-STATE END */

/** SOFTM-CONTACT-INFO START 날짜:20261129 : 원본 문구·연락 동작과 정보가 적은 기관의 표시를 보호 */
const contactContext = { CareDetailLayout: context.window.CareDetailLayout, URL, location: new URL('https://dolbomhannun.kr/') };
const fieldFunctions = mapHtml.slice(mapHtml.indexOf('function basicField('), mapHtml.indexOf('async function loadBasicInfo('));
vm.runInNewContext([
 mapHtml.match(/^const \$=.*\besc=.*$/m)[0],
 mapHtml.match(/^function safeExternalUrl\(.*$/m)[0],
 fieldFunctions
].join('\n'), contactContext);

test('주소·연락 항목은 기호와 이름, 원문 값과 동작을 함께 제공한다', () => {
 const fields = { 주소: c.a, 전화번호: '02-123-4567', 운영시간: '월–금 09:00–18:00\n토요일 문의', 이메일주소: 'desk@example.org', '홈페이지 주소': 'https://example.org/시설?x=1&y=2', 주차시설: '지하 2층 <7면>' };
 const html = contactContext.basicInfoHtml({ fields });
 for (const [key,label] of [['phone','전화번호'],['hours','운영시간'],['email','이메일'],['website','홈페이지'],['parking','주차 안내']]) {
  assert.ok(html.includes(`data-icon="${key}"`));
  assert.ok(html.includes(`</svg>${label}</dt>`));
 }
 assert.equal((html.match(/aria-hidden="true" focusable="false"/g) || []).length, 5);
 assert.equal((html.match(/<dd>/g) || []).length, 5);
 assert.match(html, /href="tel:021234567">02-123-4567<\/a>/);
 assert.match(html, /href="mailto:desk@example.org">desk@example.org<\/a>/);
 assert.ok(html.includes('href="' + new URL(fields['홈페이지 주소']).href.replace('&', '&amp;') + '" target="_blank" rel="noopener"'));
 assert.ok(html.includes('https://example.org/시설?x=1&amp;y=2</a>'));
 assert.ok(html.includes(fields.운영시간));
 assert.ok(html.includes('지하 2층 &lt;7면&gt;'));
 assert.ok(!html.includes(c.a), '공단 연락자료의 주소는 상단 주소 행과 중복 표시하지 않음');
 const addr = address(c, point);
 assert.match(addr, /data-icon="address".*aria-hidden="true".*주소<\/span>/);
 assert.match(addr, /care-detail-address-content"><span>서울시 테스트로 3<\/span>/);
 for (const action of ['data-care-nav', 'data-care-address=', 'data-institution-share=']) assert.equal(addr.split(action).length, 2);
 assert.match(address({ n:'주소 없는 기관' }, null), /주소 미공개/);
});
test('누락·부분 수집·등록한 링크 형식에 따라 유효한 연락 방법만 연결한다', () => {
 const render = contactContext.basicInfoHtml;
 assert.doesNotMatch(render({fields:{'홈페이지 주소':'없음','이메일주소':'  '}}), /basic-live-grid|<a /);
 assert.match(render({partial:true, fields:{주소:c.a}}), /준비 중/);
 const partial = render({partial:true, fields:{운영시간:'평일만'}});
 assert.match(partial, /평일만/);
 assert.match(partial, /준비 중/);
 assert.match(render({fields:{'홈페이지 주소':'care.example.org/visit'}}), /href="https:\/\/care\.example\.org\/visit"/);
 assert.doesNotMatch(render({fields:{'홈페이지 주소':'<menu>','전화번호':'문의','이메일주소':'없음'}}), /href=|<menu>/);
 assert.match(mapHtml,/care-detail-layout\.css\?v=20261211-popup-scroll1/);
 assert.match(mapHtml,/care-detail-layout\.js\?v=20261211-error-report1/);
 assert.ok(mapHtml.indexOf('care-detail-group care-detail-evidence') < mapHtml.indexOf('care-detail-group care-detail-contact'));
});
/** SOFTM-CONTACT-INFO END */

/** SOFTM-DETAIL-PAGE-ENTRY START 날짜:20261202 : 지도 팝업은 요약 맥락을 유지하고 전체 상세와 사진 보기로 직접 연결 */
test('지도 팝업은 선택 급여·사진 위치를 대표사진 최상단의 전체 상세 주소에 전달한다',()=>{
 assert.match(mapHtml,/function fullDetailUrl\(c,view='top'\)/);
 assert.match(mapHtml,/CareFacilityState\?\.detailUrl\(\{base:'care-facility\.html',type:TYPE,id:String\(c\.i\),service:officialType\(c\),section,photoIndex:detailPhotoIndex\}\)/);
 assert.match(mapHtml,/view==='photos'\?'photos'/);
 assert.match(mapHtml,/view==='top'\?'top'/);
 assert.match(mapHtml,/data-detail-page-entry/);
 assert.match(mapHtml,/전체 상세/);
 assert.match(mapHtml,/id="detailFullPage" href="care-facility\.html">전체 상세<\/a>/);
 assert.match(mapHtml,/fullPage\.href=fullDetailUrl\(c\)/);
 assert.match(mapHtml,/fullPage\.setAttribute\('aria-label',`\$\{c\.n\} 전체 상세 보기`\)/);
 assert.doesNotMatch(mapHtml,/사진과 전체 정보를 한 페이지에서 확인하세요|전체 상세 페이지에서 정보를 이어서 확인하세요/);
 assert.match(mapHtml,/void mountDetailPageEntry\(c\)/);
 assert.match(mapHtml,/care-detail-top-summary"><div id="detailDecision"><\/div><div class="care-detail-page-entry"[^>]*data-detail-page-entry><\/div><\/div>/);
 assert.equal((mapHtml.match(/class="care-detail-page-entry"/g)||[]).length,1);
 assert.match(detailLayoutCss,/SOFTM-POPUP-REFERENCE-CARD START 날짜:20261206/);
 assert.match(detailLayoutCss,/\.care-detail-top-summary\{[\s\S]*?grid-template-columns:minmax\(0,1fr\)/);
 assert.match(detailLayoutCss,/\.care-detail-page-entry\{[\s\S]*?border-top:1px solid #e7e0d6/);
 assert.match(detailLayoutCss,/\.care-detail-page-entry:empty\{display:none\}/);
 assert.match(detailLayoutCss,/\.care-popup-hero\{[^}]*aspect-ratio:16\/9/);
 assert.match(detailLayoutCss,/\.care-popup-hero-track img\{[^}]*object-fit:cover/);
 assert.match(detailLayoutCss,/is-controls-dimmed/);
 assert.match(detailLayoutCss,/@media\(max-width:420px\)\{[\s\S]*?\.care-detail-top-summary\{grid-template-columns:minmax\(0,1fr\)/);
 assert.doesNotMatch(mapHtml,/care-detail-page-actions/);
});
test('상세 팝업을 연 채 지도 배율을 바꾸면 현재 팝업과 선택 마커를 유지한다',()=>{
 assert.match(mapHtml,/function scheduleRefresh\(\)\{[^\n]*if\(activeDetail\)return/);
 assert.match(mapHtml,/enabled:\(\)=>!CareListMode\.isList\(\)&&mapReady&&!activeDetail/);
});
/** SOFTM-DETAIL-PAGE-ENTRY END */

/** SOFTM-POPUP-CLEAN START 날짜:20261206 : 상단 중복 행동을 제거하고 기관명·핵심정보 순서를 고정 */
test('상세 상단은 유형·기관명·주소·핵심지표 순으로 한 번씩 렌더링한다',()=>{
 const service=mapHtml.indexOf('id="detailServiceRow"'),name=mapHtml.indexOf('id="detailName"'),location=mapHtml.indexOf('id="detailLocation"'),decision=mapHtml.indexOf('id="detailDecision"'),photo=mapHtml.indexOf('data-detail-page-entry'),action=mapHtml.indexOf('id="detailBasketAction"'),body=mapHtml.indexOf('id="detailBody"');
 assert.ok(service>=0&&service<name&&name<location&&location<decision&&decision<photo&&photo<action&&action<body);
 assert.match(mapHtml,/care-detail-name-bar"><h3 class="care-detail-name-row" id="detailName"><\/h3><a class="care-detail-full-link" id="detailFullPage"[^>]*>전체 상세<\/a>/);
 assert.doesNotMatch(detailLayoutJs,/textContent = '핵심 정보'/); // SOFTM-DETAIL-LABEL 날짜:20261210 : 반복 안내 문구 제거 확인
 assert.match(mapHtml,/id="detailBasketAction" hidden aria-hidden="true"/);
 assert.doesNotMatch(mapHtml,/care-detail-action-row/);
 assert.match(detailLayoutCss,/\.care-detail-name-row \{[\s\S]*?flex: 1 1 auto;[\s\S]*?word-break: keep-all;[\s\S]*?overflow-wrap: anywhere;/);
 assert.doesNotMatch(detailLayoutCss,/\.care-detail-name-row \{[^}]*text-overflow: ellipsis;/);
 assert.match(detailLayoutCss,/\.care-detail-name-bar \{[\s\S]*?display: flex;[\s\S]*?align-items: flex-start;/);
 assert.match(detailLayoutCss,/\.care-detail-full-link \{[\s\S]*?flex: none;[\s\S]*?white-space: nowrap;/);
 assert.match(mapHtml,/care-detail-layout\.css\?v=20261211-popup-scroll1/);
 assert.match(mapHtml,/care-detail-layout\.js\?v=20261211-error-report1/);
 assert.match(mapHtml,/CareDecisionSummary\.renderReview\(c,TYPE,\{source:[^\n]+hideReview:true/);
 assert.doesNotMatch(mapHtml,/detailDecision'\)\.insertAdjacentHTML\('beforeend',[^\n]+data-service-facts-id/);
 assert.match(mapHtml,/care-decision-summary\.css\?v=20261206-score-emphasis1/);
 assert.match(decisionSummaryCss,/\.care-decision-score-value \{[^}]*font-size: 19px;[^}]*font-weight: 850;/);
 assert.match(detailLayoutCss,/@container care-summary-reading[\s\S]*?\.care-decision-score-value \{ font-size:1rem; font-weight:850; \}/);
 assert.match(mapHtml,/care-decision-summary\.js\?v=[\w-]+/);
 assert.match(mapHtml,/care-facility-badges\.js\?v=20261206-badge-unify1/);
 assert.match(mapHtml,/CareFacilityBadges\?\.typeLabel/);
 assert.match(mapHtml,/class="care-detail-service-single hc-facility-badge hc-facility-badge-type"/);
 assert.match(mapHtml,/function carePopupNeighborhood\(address\)/);
 assert.match(mapHtml,/function carePopupDistance\(value\)/);
 assert.match(mapHtml,/detailLocation'\)\.textContent=\[c\.a\|\|'주소 확인 필요',carePopupDistance\(c\._distance\)\]/);
 assert.match(detailLayoutCss,/\.care-detail-location-line\{[^}]*color:#7b7872;[^}]*font-size:12px;/);
 assert.match(decisionSummaryCss,/\.care-decision-highlight-grid \{[\s\S]*?grid-template-columns: repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(decisionSummaryCss,/\.care-decision-highlight-vacancy \{ background: #fce8da; \}/);
 assert.match(decisionSummaryCss,/\.care-decision-highlight-vacancy dd b \{ color: #b8431d; \}/);
 assert.match(decisionSummaryCss,/\.care-decision-highlight-vacancy dd span \{ color: #4f4842; font-size: 17px; font-weight: 700; \}/);
 assert.match(decisionSummaryCss,/@media\(max-width:360px\)[^\n]*\.care-decision-highlight-vacancy dd span\{font-size:16px\}/);
 assert.match(detailLayoutCss,/\.care-detail-top-summary:has\(\.care-decision-highlight-grid\) \.care-detail-page-entry\{order:2\}/);
 assert.match(detailLayoutCss,/\.care-detail-top-summary:has\(\.care-decision-highlight-grid\) \.care-decision-summary>\.care-decision-grid\{order:3\}/);
});
/** SOFTM-POPUP-CLEAN END */

/** SOFTM-POPUP-ACTION-DOCK START 날짜:20261206 : 하단 행동 세 개와 비교함 상태 표현을 첨부 화면 기준으로 고정 */
test('상세 하단은 전화·길찾기·비교함을 표시하고 비교함 상태를 즉시 구분한다',()=>{
 assert.match(mapHtml,/id="detailActionDock" aria-label="기관 주요 행동"/);
 assert.match(mapHtml,/button\.textContent=saved\?'− 빼기':'\+ 담기'/);
 assert.match(mapHtml,/button\.setAttribute\('aria-pressed',String\(saved\)\)/);
 assert.match(detailLayoutCss,/\[data-popup-fixed-compare\]\{border-color:#176c58;background:#176c58;color:#fff\}/);
 assert.match(detailLayoutCss,/\[data-popup-fixed-compare\]\[aria-pressed="true"\]\{border-color:#eee7dc;background:#eee7dc;color:#41423f\}/);
 assert.match(detailLayoutCss,/#detailPhone\{color:#1646d8\}/);
});
/** SOFTM-POPUP-ACTION-DOCK END */

/** SOFTM-DETAIL-EVALUATION-META START 날짜:20261204 : 평가 출처성 정보는 핵심 수치 뒤의 작은 보조정보로 표시 */
test('평가 대상·연도·확인일은 핵심 수치 뒤에 간결하게 배치한다',()=>{
 const evidence=mapHtml.slice(mapHtml.indexOf('let basic=`<section class="care-detail-group care-detail-evidence"'),mapHtml.indexOf('<section class="care-detail-group care-detail-contact"'));
 assert.ok(evidence.indexOf('${metrics}')>=0&&evidence.indexOf('${metrics}')<evidence.indexOf('${evaluationMeta}'));
 assert.match(mapHtml,/const evaluationMeta=hospital\?'':`<p class="care-detail-evaluation-meta"><span>\$\{evaluation\}<\/span><\/p>`/);
 assert.doesNotMatch(evidence,/<h3>|<strong>평가자료<\/strong>/);
 assert.match(detailLayoutCss,/\.care-detail-evaluation-meta\{[^}]*display:flex;[^}]*margin:8px 0 0;[^}]*padding:0 2px;[^}]*font-size:11px;/);
 assert.match(detailLayoutCss,/\.care-detail-fact-strip\{[\s\S]*?grid-template-columns:repeat\(auto-fit,minmax\(92px,1fr\)\)/);
});
/** SOFTM-DETAIL-EVALUATION-META END */

/** SOFTM-DETAIL-TOOLBAR-ACTIONS START 날짜:20261204 : 팝업 조작은 우측의 얇은 바로 모으고 중복 지역 문구를 제거 */
test('팝업 확장·닫기 조작은 오른쪽 끝에 압축하고 중복 지역 문구를 만들지 않는다',()=>{
 assert.match(detailLayoutCss,/\.care-detail-toolbar \{[^}]*justify-content:flex-end;[^}]*min-height:48px;[^}]*padding:2px 6px;/);
 assert.match(detailLayoutCss,/\.care-detail-toolbar \.care-detail-resize \{[^}]*min-width:44px;[^}]*height:44px;[^}]*margin-left:auto;/);
 assert.match(detailLayoutCss,/@media \(max-width: 1000px\) \{[\s\S]*?#detailSheet \.care-detail-toolbar \{[\s\S]*?position: absolute;[\s\S]*?top: 6px;[\s\S]*?right: 6px;[\s\S]*?min-height: 40px;[\s\S]*?background: transparent;/);
 assert.match(detailLayoutCss,/#detailSheet \.care-detail-context \{ display: block; \}/);
 assert.match(detailLayoutCss,/#detailSheet #detailBasketAction\[hidden\]\{display:none!important\}/);
 assert.doesNotMatch(detailLayoutCss,/\.care-detail-action-row/);
 assert.doesNotMatch(mapHtml,/id="detailRegion"|\$\('detailRegion'\)/);
 assert.doesNotMatch(detailLayoutJs,/#detailRegion|care-detail-identity/);
});
/** SOFTM-DETAIL-TOOLBAR-ACTIONS END */

/** SOFTM-DETAIL-INFO-TABS START 날짜:20261204 : 공단 상세 탭의 접근성 연결과 기관 기본정보 묶음 배치를 회귀검사 */
const officialFieldsContext={URL,location:new URL('https://dolbomhannun.kr/')};
const officialFieldsSource=mapHtml.slice(mapHtml.indexOf('const OFFICIAL_FIELD_GROUPS='),mapHtml.indexOf('function officialTableHtml('));
vm.runInNewContext([mapHtml.match(/^const \$=.*\besc=.*$/m)[0],officialFieldsSource].join('\n'),officialFieldsContext);

test('공단 기관 기본정보는 연락·방문·등록·안전 묶음 순서로 배치한다',()=>{
 const html=officialFieldsContext.officialFieldsHtml({
  '전문인배상책임보험':'Y','지정일자':'2023.07.01','교통편':'지하철역에서 도보 5분','전화번호':'032-348-7866','운영시간':'24시간 연중무휴','주차시설':'지하주차장','제공서비스':'노인요양시설','홈페이지 주소':'https://example.org/info'
 });
 const positions=['연락·운영','방문 안내','등록·서비스','안전·보험'].map(label=>html.indexOf(label));
 assert.ok(positions.every(position=>position>=0));
 assert.deepEqual([...positions].sort((a,b)=>a-b),positions);
 assert.equal((html.match(/class="official-info-group /g)||[]).length,4);
 assert.match(html,/<dl class="official-field-grid">/);
 assert.match(html,/<dt>전화번호<\/dt><dd><a class="official-value-action" href="tel:0323487866">/);
 assert.match(html,/official-status is-positive">가입·제공/);
});

test('홈페이지는 실제 외부 주소만 연결하고 안내 문구는 원문으로 표시한다',()=>{
 const render=officialFieldsContext.officialFieldsHtml;
 assert.match(render({'홈페이지 주소':'care.example.org/visit'}),/href="https:\/\/care\.example\.org\/visit"/);
 const plain=render({'홈페이지 주소':'준비중(블로그 운영 ilove230701.)'});
 assert.doesNotMatch(plain,/href=/);
 assert.match(plain,/준비중\(블로그 운영 ilove230701\.\)/);
});

test('확장 상세는 7개 가로 섹션과 공단 세부자료를 연결한다',()=>{
 assert.match(mapHtml,/const POPUP_FAMILY_SECTIONS=\[\['summary-content','요약'\],\['care','이용\/인력'\],\['facility','시설'\],\['program-cost','프로그램\/비용'\],\['location','위치'\],\['public','공단자료'\],\['photos','사진'\]\]/);
 assert.match(mapHtml,/data-popup-family-tab=/);
 assert.match(mapHtml,/data-popup-family-section=/);
 assert.match(mapHtml,/function bindPopupFamilyTabs\(c\)/);
 assert.match(mapHtml,/IntersectionObserver\(entries=>/);
 assert.match(mapHtml,/id="officialTab\$\{x\.tab\}"[^>]+aria-controls="officialPanel"[^>]+tabindex=/);
 assert.match(mapHtml,/function bindTabKeyboard\(tablist,selector\)/);
 for(const key of ['ArrowRight','ArrowLeft','Home','End'])assert.match(mapHtml,new RegExp(`key==='${key}'`));
 assert.match(mapHtml,/button\.tabIndex=active\?0:-1/);
 assert.match(mapHtml,/function revealOfficialTab\(button\)/);
 assert.match(mapHtml,/tabs\.scrollTo\(\{left:/);
 assert.match(mapHtml,/revealOfficialTab\(activeButton\)/);
 assert.doesNotMatch(mapHtml,/activeButton\?\.scrollIntoView/);
 assert.match(mapHtml,/loadPopupFamilySection\(c,id\)/);
 assert.match(mapHtml,/requestIdleCallback/);
 assert.match(detailLayoutCss,/\.care-popup-family-tabs\{[^}]*overflow-x:auto/);
 assert.match(detailLayoutCss,/\.care-popup-family-tabs button\[aria-current="true"\]/);
 assert.doesNotMatch(detailLayoutCss,/data-detail-expanded="false"\][^\n]*care-popup-family-tabs[^\n]*display:none/);
 assert.match(detailLayoutJs,/resizeText\.textContent = '상세'/);
 assert.match(detailLayoutJs,/expanded \? '지도 넓게 보기' : '상세 크게 보기'/);
 assert.match(detailLayoutCss,/SOFTM-DETAIL-INFO-TABS START 날짜:20261204/);
 assert.match(detailLayoutCss,/\.detail-main-tab\.active \{[\s\S]*?background: #00594f;/);
 assert.match(detailLayoutCss,/\.official-tab\.active::after \{ background: #00675c; \}/);
 assert.match(detailLayoutCss,/\.official-info-groups \{[\s\S]*?grid-template-columns: repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(detailLayoutCss,/\.official-panel \{[\s\S]*?container: official-panel \/ inline-size;/);
 assert.match(detailLayoutCss,/@container official-panel \(max-width: 32rem\) \{[\s\S]*?\.official-info-groups \{ grid-template-columns: minmax\(0,1fr\); gap: 10px; \}/);
 assert.match(detailLayoutCss,/@container official-panel \(max-width: 24rem\) \{[\s\S]*?\.official-field \{ grid-template-columns: minmax\(0,1fr\); gap: 4px; \}/);
 assert.match(detailLayoutCss,/@media \(max-width: 640px\) \{[\s\S]*?\.official-info-groups \{ grid-template-columns: minmax\(0,1fr\)/);
});
/** SOFTM-DETAIL-INFO-TABS END */
