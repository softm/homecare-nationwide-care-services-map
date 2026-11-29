/** SOFTM-TYPE-ENTRY START 날짜:20260911 : URL 우선순위·직접 선택 저장·유형 변경 조건·과거 공유 호환성을 검증 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm'; // SOFTM-LIST-MODE 날짜:20260930 : 유형 선택의 지도 전달 여부를 코드 문자열 대신 실제 동작으로 검증
import '../care-category-picker.js';
const api=globalThis.CareCategoryPicker;
test('explicit links beat saved choice without modifying it',()=>{
 const storage={getItem:()=> 'facility',setItem(){throw Error('must not save')}};
 assert.equal(api.resolve('https://example.test/?type=daycare',storage),'daycare');
 assert.equal(api.resolve('https://example.test/',storage),'facility');
 assert.equal(api.resolve('https://example.test/',{getItem:()=> 'invalid'}),null);
 assert.equal(api.resolve('https://example.test/',{getItem(){throw Error('blocked')}}),null);
 assert.equal(api.resolve('https://example.test/?institution=123',storage),'daycare');
});
test('only supported explicit selections are remembered',()=>{
 const calls=[];const storage={setItem:(...args)=>calls.push(args)};
 api.save(storage,'home-care');api.save(storage,'invalid');
 assert.deepEqual(calls,[['careCategory:v1','home-care']]);
 assert.doesNotThrow(()=>api.save({setItem(){throw Error('blocked')}},'daycare'));
});
/** SOFTM-TYPE-MENU-TEXT START 날짜:20260911 : 상단 메뉴가 생활 상황 문구 대신 요청한 기관 카테고리명을 유지하는지 검증 */
test('상단 유형 메뉴는 주야간보호를 포함한 기관 카테고리명을 표시한다',()=>{
 assert.equal(api.menuLabel('daycare'),'주야간보호');
 assert.equal(api.menuLabel('home-care'),'방문요양');
 assert.equal(api.menuLabel('facility'),'요양원·공동생활가정');
 assert.equal(api.menuLabel('nursing-hospital'),'요양병원(의료기관)');
 assert.deepEqual(api.menuOrder.slice(0,3),['facility','daycare','home-care']);
 const css=readFileSync(new URL('../care-category-picker.css',import.meta.url),'utf8');
 assert.match(css,/\.care-type-menu\{[^}]*justify-content:flex-start/);
 assert.match(css,/\.care-type-menu-item\{[^}]*padding:8px 12px[^}]*font-size:14px/);
 assert.match(css,/@media\(max-width:1000px\)\{[^\n]*\.care-type-menu-item\{font-size:13px;min-height:0;padding:9px 12px\}/);
 const source=readFileSync(new URL('../care-category-picker.js',import.meta.url),'utf8');
 assert.doesNotMatch(source,/menu\.scrollLeft=/);
});
/** SOFTM-TYPE-MENU-TEXT END */
test('category changes retain region and map but clear incompatible constraints',()=>{
 const value='https://example.test/index.html?type=daycare&p=서울&c=강남구&cap=30&staff=nurse&grades=A&scores=high&conf=high&institution=123&basket=v1.123#careSavedPanel';
 const url=api.destination(value,'nursing-hospital',{center:{lat:37.5,lng:127},zoom:14,filters:{q:'검색'}});
 assert.equal(url.searchParams.get('type'),'nursing-hospital');assert.equal(url.searchParams.get('p'),'서울');assert.equal(url.searchParams.get('c'),'강남구');assert.equal(url.searchParams.get('q'),'검색');assert.equal(url.searchParams.get('lat'),'37.5');assert.equal(url.searchParams.get('z'),'14');
 for(const key of ['cap','staff','grades','scores','conf','institution','basket'])assert.equal(url.searchParams.has(key),false);
 assert.equal(url.hash,'');assert.throws(()=>api.destination(value,'invalid'));
});
test('유형 선택 카드는 스크립트 오류가 나도 이동 가능한 실제 링크를 제공한다',()=>{
 const source=readFileSync(new URL('../care-category-picker.js',import.meta.url),'utf8');
 const index=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.match(source,/document\.createElement\('a'\)/);
 assert.match(source,/button\.href=destination\(location\.href,id\)\.href/);
 assert.match(source,/selectType\(id\);event\.preventDefault\(\)/);
 // SOFTM-FIRST-TYPE 날짜:20261129 : 설치된 브라우저에서도 첫 유형 창의 입력·레이아웃·모드 선택 자산을 함께 갱신
 assert.match(index,/care-category-picker\.js\?v=20261129-first-type1/);
 assert.match(index,/care-category-picker\.css\?v=20261129-first-type1/);
 assert.match(index,/care-list-mode\.js\?v=20261129-first-type1/);
});
/** SOFTM-QUICK-START-REMOVE START 날짜:20261126 : 기존 검색·위치 영역과 중복되는 첫 방문 안내 카드를 다시 만들지 않는지 검증 */
test('모바일 첫 방문은 중복 위치 안내 카드를 표시하지 않는다',()=>{
 const index=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const css=readFileSync(new URL('../care-list-mode.css',import.meta.url),'utf8');
 const source=readFileSync(new URL('../care-category-picker.js',import.meta.url),'utf8');
 assert.doesNotMatch(index,/care-quick-start|data-quick-location|data-quick-region/);
 assert.doesNotMatch(css,/care-quick-start/);
 assert.doesNotMatch(source,/현재 위치로 찾기를 누른 뒤 필요한 돌봄을 선택해 주세요/);
});
/** SOFTM-QUICK-START-REMOVE END */
/** SOFTM-TYPE-REVIEW-GUIDE-REMOVE START 날짜:20261128 : 유형 선택 상단의 반복 기관 판단 안내가 제거됐는지 검증 */
test('유형 선택 상단은 반복되는 기관 판단 안내를 표시하지 않는다',()=>{
 const source=readFileSync(new URL('../care-category-picker.js',import.meta.url),'utf8');
 assert.doesNotMatch(source,/기관을 이렇게 살펴보세요|care-type-review-guide|기관을 살펴보는 세 가지 기준/);
});
/** SOFTM-TYPE-REVIEW-GUIDE-REMOVE END */
/** SOFTM-TYPE-GUIDE-COMPACT START 날짜:20261126 : 안내 링크가 제목 옆 버튼으로 배치되고 이전 문구가 제거되는지 검증 */
test('이용 흐름 링크는 간결한 유형 선택 제목 옆 버튼으로 표시한다',()=>{
 const source=readFileSync(new URL('../care-category-picker.js',import.meta.url),'utf8');
 const css=readFileSync(new URL('../care-seamless-journey.css',import.meta.url),'utf8');
 assert.match(source,/care-seamless-entry-head"><strong>돌봄 유형을 선택해 주세요<\/strong><a class="care-seamless-entry-link"/);
 assert.doesNotMatch(source,/돌봄 유형을 먼저 선택해 주세요/);
 assert.doesNotMatch(source,/선택하면 가까운 기관을 찾는 지도·목록으로 바로 이동합니다/);
 assert.match(css,/\.care-seamless-entry-head \{[^}]*justify-content: space-between/);
 assert.match(css,/\.care-seamless-entry-link \{[\s\S]*?border: 1px solid/);
});
/** SOFTM-TYPE-GUIDE-COMPACT END */
/** SOFTM-TYPE-LIST-SCROLL START 날짜:20261124 : 짧은 목록 화면에서 방문목욕 아래 유형도 자체 스크롤로 접근 가능한지 정적 검증 */
test('목록 유형 패널은 남은 화면 높이를 사용하고 마지막 유형까지 자체 스크롤한다',()=>{
 const css=readFileSync(new URL('../care-category-picker.css',import.meta.url),'utf8');
 const source=readFileSync(new URL('../care-category-picker.js',import.meta.url),'utf8');
 assert.match(css,/\[data-care-mode="list"\] \.care-type-panel\{[\s\S]*height:var\(--care-type-list-space/);
 assert.match(css,/overflow-y:auto!important/);
 assert.match(css,/position:fixed;[\s\S]*touch-action:pan-y/);
 assert.match(css,/padding-bottom:calc\(28px \+ env\(safe-area-inset-bottom\)\)/);
 assert.match(source,/root\.visualViewport\?\.height\|\|root\.innerHeight/);
 assert.match(source,/--care-type-list-space/);
 assert.match(source,/--care-type-list-left/);
 assert.match(source,/function open\(\)[\s\S]*positionPanel\(\);resize\(\)/);
});
/** SOFTM-TYPE-LIST-SCROLL END */
test('첫 유형 선택은 손대지 않은 전국 지도를 넘기지 않고 일반 진입은 현재 위치를 우선한다',()=>{
 const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const picker=source.slice(source.indexOf('function mountCategoryPicker()'),source.indexOf('function bootUnselected()'));
 /** SOFTM-LIST-MODE START 날짜:20260930 : 목록은 지도 좌표를 전달하지 않고 기존 지도 최초 선택 정책은 유지 */
 const context={TYPE:null,neutralViewportChosen:false,map:{id:'map'},mapReady:false,listMode:false,CareCategoryPicker:{mount:config=>config}};
 context.CareListMode={isList:()=>context.listMode};
 vm.createContext(context);vm.runInContext(picker,context);context.mountCategoryPicker();
 assert.equal(context.categoryPicker.getMap(),null);
 context.neutralViewportChosen=true;assert.equal(context.categoryPicker.getMap(),context.map);
 context.neutralViewportChosen=false;context.TYPE='daycare';assert.equal(context.categoryPicker.getMap(),context.map);
 context.listMode=true;assert.equal(context.categoryPicker.getMap(),null);
 /** SOFTM-LIST-MODE END */
 const init=source.slice(source.indexOf('function initNaver()'),source.indexOf('/** SOFTM-TYPE-MAP END */'));
 const basket=init.indexOf('CareBasketShare.hasLink'),photo=init.indexOf('initialPhotoEntry'),shared=init.indexOf('hasSharedView&&'),region=init.indexOf("$('q').value.trim()"),current=init.indexOf('else void useCurrentLocation(true)');
 assert.ok(basket>=0&&basket<photo&&photo<shared&&shared<region&&region<current);
 assert.doesNotMatch(init,/else void refreshFromMap\(\)/);
});
/** SOFTM-FIRST-TYPE START 날짜:20261129 : 최초 유형 선택이 기기 화면 폭이나 위치·지도 SDK에 의존하지 않게 검증 */
test('저장한 유형이 없는 목록과 지도는 첫 진입에 선택창을 한 번 연다', () => {
 const html = readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const boot = html.slice(html.indexOf('function mountCategoryPicker()'), html.indexOf('/** SOFTM-TYPE-ENTRY END */', html.indexOf('function bootUnselected()')));
 for (const listMode of [true, false]) {
  const events = [], elements = new Map();
  const context = {
   TYPE: null, params: new URLSearchParams(), mapReady: false, hideLoading() {}, initCareListMode() { events.push('controls'); },
   CareListMode: { isList: () => listMode },
   CareCategoryPicker: { mount(options) {
    const picker = { open() { events.push('picker'); } };
    if (!options.type && !options.deferInitialOpen) picker.open();
    return picker;
   } },
   loadNaver() { events.push('sdk'); },
   $: id => {
    if (!elements.has(id)) elements.set(id, { addEventListener() {} });
    return elements.get(id);
   }
  };
  vm.createContext(context);
  vm.runInContext(boot, context);
  context.bootUnselected();
  assert.equal(events.filter(event => event === 'picker').length, 1);
  assert.ok(events.indexOf('controls') < events.indexOf('picker'), '모드 조작부를 초기화한 뒤 유형을 선택');
  if (listMode) assert.ok(!events.includes('sdk'), '목록의 첫 선택에 지도 SDK를 요구하지 않음');
 }
});
test('유형 선택 링크는 현재 지도·목록 모드와 검색어를 보존한다', () => {
 for (const mode of ['map','list']) {
  const url = api.destination('https://dolbomhannun.kr/?mode='+mode+'&q=기관','home-care');
  assert.equal(url.searchParams.get('mode'), mode);
  assert.equal(url.searchParams.get('q'), '기관');
  assert.equal(url.searchParams.get('type'), 'home-care');
 }
});
/** SOFTM-FIRST-TYPE END */
/** SOFTM-TYPE-ENTRY END */
