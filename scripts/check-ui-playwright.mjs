/** SOFTM-LAYOUT-AUDIT START 날짜:20261121 : 사용자 Chrome과 실제 회원자료를 건드리지 않고 Playwright로 모든 화면 유형을 점검 */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { gunzipSync } from 'node:zlib';
import {verifyPersonalCost} from './check-personal-cost-playwright.mjs'; // SOFTM-PERSONAL-COST 날짜:20261121 : 공통 비용 조작과 계정 전환 검사
import {verifyMarkerDetail} from './check-marker-detail-playwright.mjs'; // SOFTM-MARKER-DETAIL-SWITCH 날짜:20261121 : 실제 마커 연속 클릭으로 상세 전환 검사
import {verifyAnalysisBulk} from './check-analysis-bulk-playwright.mjs'; // SOFTM-BULK-CANDIDATES 날짜:20261122 : 일괄 담기·바로 비교를 실제 클릭과 상태 보존으로 검증
import {verifyDetailSpecialties} from './check-detail-specialties-playwright.mjs'; // SOFTM-DETAIL-SPECIALTIES 날짜:20261121 : 실제 공단 특화자료를 상세 기본 노출과 연결해 검사
import { verifySavedMarkers } from './check-saved-markers-playwright.mjs'; // SOFTM-SAVED-MARKER 날짜:20261121 : 공용 숨김 브라우저·쓰기 차단 조건에서 마커 담기 상태도 검증
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=fileURLToPath(new URL('../',import.meta.url)).replace(/\/$/,'');
const mode=process.env.AUDIT_MODE||'checkout';
assert.ok(['live','checkout'].includes(mode),'AUDIT_MODE must be live or checkout');
const out=resolve(process.env.AUDIT_OUTPUT||resolve(tmpdir(),`homecare-ui-${Date.now()}`),process.env.AUDIT_LABEL||mode);
const site=process.env.AUDIT_SITE||'https://dolbomhannun.kr';
const rows=JSON.parse(gunzipSync(await readFile(root+'/data/care/daycare.json.gz'))).slice(0,3);
const costRows=Object.fromEntries(['facility','home-care'].map(type=>[type,JSON.parse(gunzipSync(readFileSync(root+'/data/care/'+type+'.json.gz'))).find(row=>String(row.t).split(',').includes(type==='facility'?'A03':'B01'))])); // SOFTM-PERSONAL-COST 날짜:20261121 : 공식 일반 급여가 있는 시설·방문요양 입력 확인
const record={key:`daycare:${rows[0].i}`,type:'daycare',institutionId:rows[0].i,name:rows[0].n,address:rows[0].a,phone:'',status:'scheduled',visitAt:'2026-11-25T14:00',updatedAt:1795212000000,questions:[{id:'q:1',text:'현재 이용 가능한 자리와 대기기간은 어떻게 되나요?',answer:'화면 검증용 예시 답변입니다.',checked:true},{id:'q:2',text:'추가 비용과 식사비는 얼마인가요?',answer:'',checked:false}],notes:'화면 검증용 예시 메모',checklist:[{id:'space',text:'생활공간·이동 동선 확인',checked:false},{id:'staff',text:'담당 인력과 응급 대응 확인',checked:true}]};
const registration={id:'layout-registration',institution_type:'daycare',institution_name:'화면 검증용 주간보호센터',institution_id:'manual:layout-institution',source:'manual',address:'화면 검증용 주소 · 실제 기관 아님',business_number:'0000000000',representative:'검증용 대표자',contact_name:'검증용 담당자',contact_phone:'01000000000',contact_email:'layout@example.invalid',status:'pending',revision:1,hasDocument:true,document_name:'화면 검증용.pdf',review_reason:''};
const agreement={status:'accepted',version:'homecare-pilot-20261118-v1',confirmations:{freePilot:true,noPayment:true,contentAuthority:true}};
const institution={id:'manual:layout-institution',name:'화면 검증용 주간보호센터',status:'draft',contentRevision:1,profile:{displayName:'화면 검증용 주간보호센터',summary:'직접 등록한 운영 정보와 사진을 확인하는 검증용 자료입니다.',phone:'01000000000',email:'layout@example.invalid',website:'',address:'화면 검증용 주소 · 실제 기관 아님',operatingHours:{note:'평일 09:00–18:00'},transportation:'기관에 문의해 주세요.',capacity:30,availableSlots:2},programs:[{id:'p1',title:'인지 활동',schedule:'주 3회',description:'화면 검증용 프로그램',active:true}],photos:[{id:'photo-layout',altText:'화면 검증용 사진',caption:'검증용 이미지',isCover:true,published:true,previewPath:'/api/institutions/manual%3Alayout-institution/photos/photo-layout/content'}],pilotAgreement:agreement};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=','base64');
const cases=[
 {name:'signup-institution',url:'care-account.html?view=signup&kind=institution'},
 {name:'login',url:'care-account.html'},
 {name:'login-institution',url:'care-account.html?kind=institution'},
 {name:'password-recovery',url:'care-account.html?view=recover'},
 {name:'my-account',url:'care-account.html',user:'personal'},
 {name:'my-institution-account',url:'care-account.html',user:'institution'},
 {name:'social-completion',url:'care-account.html?view=complete',user:'social'},
 {name:'account-delete-dialog',url:'care-account.html',user:'personal',action:'delete-dialog'},
 {name:'account-storage-dialog',url:'care-account.html',user:'personal',action:'storage-dialog'},
 {name:'institution-join-anonymous',url:'institution-signup.html'},
 {name:'institution-join-form',url:'institution-signup.html',user:'institution-pending'},
 {name:'institution-join-pending',url:'institution-signup.html',user:'institution-pending',registration:'pending'},
 {name:'institution-join-approved',url:'institution-signup.html',user:'institution',registration:'approved'},
 {name:'institution-join-correction',url:'institution-signup.html',user:'institution-pending',registration:'needs_info',action:'edit-registration'},
 {name:'institution-review',url:'institution-review.html',user:'admin'},
 {name:'institution-review-unauthorized',url:'institution-review.html'},
 {name:'institution-portal-anonymous',url:'institution-portal.html'},
 {name:'institution-agreement',url:'institution-portal.html',user:'institution',agreement:false},
 {name:'institution-profile',url:'institution-portal.html',user:'institution'},
 {name:'institution-photos',url:'institution-portal.html',user:'institution',action:'photos'},
 {name:'institution-statistics',url:'institution-portal.html',user:'institution',action:'stats'},
 {name:'report-map-image',url:'index.html?type=daycare&mode=map',action:'report-map-image'},
 {name:'map-default-sort',url:'index.html?type=daycare&mode=map',action:'default-sort'},
 {name:'saved-empty',url:'care-saved.html'},
 {name:'saved-filled',url:'care-saved.html',seed:true},
 {name:'saved-list',url:'care-saved.html?type=daycare&mode=list',seed:true},
 ...['map','list'].map(mode=>({name:`tray-restore-${mode}`,url:`index.html?type=daycare&mode=${mode}`,action:'tray-restore',seed:true})),
 ...['map','list'].map(mode=>({name:`layout-saved-${mode}`,url:`index.html?type=daycare&mode=${mode}&workspace=saved`,action:'saved-layout',seed:true,mode})),
 {name:'pwa-first',url:'index.html?type=daycare&mode=map',action:'pwa-first'},
 {name:'care-setup',url:'care-account.html?view=care-setup&return=care-compare.html',user:'personal'}, // SOFTM-PERSONAL-COST 날짜:20261121 : 가입 후 건너뛰기 가능한 등급 입력 화면
 ...['facility','home-care'].map(type=>({name:`cost-${type}`,url:`care-facility.html?type=${type}&id=${costRows[type].i}`,costType:type})),
 {name:'cost-profile',url:'care-compare.html',seed:true,user:'personal',recipient:true},
 {name:'comparison',url:'care-compare.html',seed:true},
 {name:'report-download-options',action:'report-download-options',url:'index.html?type=daycare&mode=list&workspace=saved',seed:true},
 {name:'list-default-location',action:'list-default-location',url:'index.html?type=daycare&mode=list'},
 {name:'list-default-location-denied',action:'list-default-location-denied',url:'index.html?type=daycare&mode=list'},
 {name:'popup-scroll-sync',action:'popup-scroll-sync',url:`index.html?type=daycare&mode=map&institution=${rows[0].i}`},
 ...['map','list'].map(mode=>({name:`direct-saved-return-${mode}`,action:'saved-direct-return',url:`index.html?type=daycare&mode=${mode}&workspace=saved`})),
 {name:'search-state-return',action:'search-state-return',url:'index.html?type=daycare&mode=list&lat=37.5663&lng=126.9018&z=14'},
 {name:'facility-photo-open',action:'facility-photo-open',url:`care-facility.html?type=daycare&id=${rows[0].i}`},
 {name:'facility-share',action:'facility-share',url:`care-facility.html?type=daycare&id=${rows[0].i}`},
 {name:'facility',url:`care-facility.html?type=daycare&id=${rows[0].i}`},
 {name:'records-empty',url:'care-records.html'},
 {name:'records-filled',url:'care-records.html',seed:true,user:'personal'},
 {name:'record-detail',url:`care-record.html?key=${encodeURIComponent(record.key)}`,seed:true,user:'personal'},
 {name:'share-dialog',url:`care-record.html?key=${encodeURIComponent(record.key)}`,seed:true,user:'personal',action:'share-dialog'},
 {name:'share-management',url:'care-share.html?manage=1',seed:true,user:'personal'},
 {name:'shared-record',url:'care-share.html#layout-fixture',seed:true,user:'personal'},
 {name:'analysis',url:'care-analysis.html'},
 {name:'analysis-choices',url:'care-analysis.html',action:'condition-choices'}, // SOFTM-ANALYSIS-GUIDE 날짜:20261121 : 실제 유형 카드·조건 펼침·키보드·재방문 상태를 검증
 {name:'analysis-no-conditions',url:'care-analysis.html',action:'no-conditions'}, // SOFTM-EMPTY-CONDITIONS 날짜:20261121 : 빈 조건 확인과 취소·키보드 복귀를 실제 조작으로 검증
 {name:'analysis-bulk',url:'care-analysis.html',action:'bulk-candidates',bulkFixtures:true}, // SOFTM-BULK-CANDIDATES 날짜:20261122 : 최신 정보 필터 가상 응답과 공개 검색 결과로 0·1·2·다수 후보 검증
 ...['candidates','compare','prepare'].map(action=>({name:`analysis-${action}`,url:'care-analysis.html',action:`analysis-${action}`})),
 ...['facility','home-care','home-nursing','home-bath','short-stay','welfare-equipment','dementia','nursing-hospital'].map(type=>({name:`analysis-candidates-${type}`,url:'care-analysis.html',action:'analysis-candidates',type})), // SOFTM-CANDIDATE-FACTS 날짜:20261121 : 유형마다 다른 정원·인력·비용·병원 지표를 실제 화면에서 확인
 {name:'analysis-candidates-conditions',url:'care-analysis.html',action:'analysis-candidates',preferences:['evaluation-ab','photos']}, // SOFTM-CANDIDATE-FACTS 날짜:20261121 : 선택 조건의 확인·다름·미확인 표기와 펼친 질문을 확인
 ...['service-guide','about','care-cost','care-photos','data-status','privacy','terms','advertise','partner-profile-sample'].map(name=>({name,url:name+'.html'})),
 ...['daycare','nursing-home','nursing-hospital','home-care','home-nursing','home-bath','short-stay-care','welfare-equipment','dementia-care'].map(name=>({name:name+'-landing',url:name+'-map.html'})),
 {name:'auth-callback-error',url:'auth-callback.html'},
 {name:'legacy-map-redirect',url:'nationwide-care-services-map.html'},
 {name:'legacy-daycare-redirect',url:'nationwide-daycare-map.html'},
 {name:'legacy-gwangmyeong',url:'gwangmyeong-daycare-center-map.html'},
 {name:'region-province',url:'regions/gyeonggi-daycare.html'},
 {name:'region-city',url:'regions/seoul-마포구-daycare.html'},
 {name:'map-picker',url:'index.html',action:'fresh-type'}, // SOFTM-FIRST-TYPE 날짜:20261129 : 저장한 유형이 없는 첫 화면에서 실제 선택까지 확인
 {name:'map-list-types',url:'index.html?type=home-bath&mode=list',action:'map-list-types'}, // SOFTM-TYPE-LIST-SCROLL 날짜:20261124 : 목록 화면에서 마지막 유형까지 실제 스크롤·선택 검증
 {name:'map-daycare',url:'index.html?type=daycare'},
 {name:'match-unified',url:'index.html?type=daycare&mode=map',action:'match-unified'},
 {name:'map-facility',url:'index.html?type=facility'},
 {name:'map-hospital',url:'index.html?type=nursing-hospital'},
 ...['daycare','facility','nursing-hospital'].map(type=>({name:`map-detail-switch-${type}`,url:`index.html?type=${type}&lat=37.5663&lng=126.9018&z=14`,action:'map-detail-switch'})),
 ...['daycare','facility','nursing-hospital'].map(type=>({name:`map-saved-markers-${type}`,url:`index.html?type=${type}&lat=37.5663&lng=126.9018&z=14`,action:'map-saved-markers'})), // SOFTM-SAVED-MARKER 날짜:20261121 : 공단 시설·재가·병원을 같은 공개 지도 위치와 담기 시나리오로 검증
 ...['menu','types','filter','advanced','match-1','match-2','match-3','saved','compare','detail','list','full'].map(action=>({name:`map-${action}`,url:action==='detail'?`index.html?type=daycare&mode=map&institution=${rows[0].i}`:'index.html?type=daycare',institution:action==='detail'?rows[0].i:undefined,action:`map-${action}`,seed:['saved','compare'].includes(action)})), // SOFTM-DETAIL-SAVE 날짜:20261210 : 전체 상세 링크와 구분해 실제 지도 팝업 진입을 검증
 ...['facility','home-nursing','welfare-equipment','nursing-hospital'].map(type=>({name:`map-detail-${type}`,url:`index.html?type=${type}&share=map&lat=37.5663&lng=126.9018&z=13`,action:'map-detail'})), // SOFTM-DETAIL-ESSENTIALS 날짜:20261121 : 유형별 지도 상세에서 핵심 정보와 조작을 검증
 /** SOFTM-DETAIL-SPECIALTIES START 날짜:20261129 : 실제 서비스 1·2·4개와 미등재·자료 실패·병원 사례를 검증 */
 {name:'map-specialties-one',url:'index.html?mode=list&type=daycare&institution=25115000420',institution:'25115000420',action:'map-detail',specialties:['인지활동형 프로그램 제공기관']},
 {name:'map-specialties-two',url:'index.html?mode=list&type=daycare&institution=21141000342',institution:'21141000342',action:'map-detail',specialties:['치매전담형 장기요양기관','인지활동형 프로그램 제공기관']},
 {name:'map-specialties-multiple',url:'index.html?mode=list&type=daycare&institution=21168000177',institution:'21168000177',action:'map-detail',specialties:['치매전담형 장기요양기관','인지활동형 프로그램 제공기관','통합재가서비스','주야간보호기관 내 단기보호 시범사업']},
 {name:'map-specialties-none',url:'index.html?mode=list&type=daycare&institution=21144000257',institution:'21144000257',action:'map-detail',specialties:[]},
 {name:'map-specialties-unavailable',url:'index.html?mode=list&type=daycare&institution=21141000342',institution:'21141000342',action:'map-detail',specialties:[],featureError:true},
 {name:'map-specialties-hospital',url:'index.html?mode=list&type=nursing-hospital',action:'map-detail',specialties:[]},
 /** SOFTM-DETAIL-SPECIALTIES END */
 {name:'installation-guide',url:'care-account.html',action:'install'},
];
let selected=cases.filter(c=>!process.env.AUDIT_FILTER||new RegExp(process.env.AUDIT_FILTER).test(c.name));
const widths=(process.env.AUDIT_WIDTHS||'320,390,768,1024,1440').split(',').map(Number);
const mime={'.html':'text/html;charset=utf-8','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.webp':'image/webp','.ico':'image/x-icon','.gz':'application/gzip','.webmanifest':'application/manifest+json'};
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH}:{})});
const results=[];
/** SOFTM-TYPE-GRID START 날짜:20261129 : 첫 화면과 지도·목록 버튼에서 같은 기관명·아이콘·링크의 2열 선택창을 검증 */
async function verifyTypeGrid(page, selectedType) {
 const picker=page.getByRole('dialog',{name:'돌봄 유형 선택',exact:true});
 await picker.waitFor({state:'visible'});
 assert.equal(await page.locator('dialog:modal').count(),1,'유형 대화상자가 한 개 열림');
 const ids=['facility','daycare','home-care','home-nursing','home-bath','short-stay','welfare-equipment','dementia','nursing-hospital'];
 const links=picker.locator('.care-type-scroll > a[data-type]');
 const items=await links.evaluateAll(nodes=>nodes.map(node=>({
  id:node.dataset.type, target:new URL(node.href).searchParams.get('type'),
  icon:!!node.querySelector('svg'), active:node.getAttribute('aria-current')==='true'
 })));
 assert.deepEqual(items.map(item=>item.id),ids,'기존 지도 유형 순서');
 assert.ok(items.every(item=>item.target===item.id&&item.icon),'모든 항목에 유형 링크와 아이콘이 있음');
 assert.deepEqual(items.filter(item=>item.active).map(item=>item.id),selectedType?[selectedType]:[],'현재 유형 표시');
 const cols=await picker.locator('.care-type-scroll').evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').length);
 assert.equal(cols,2,'기존 2열 배치');
 return picker;
}
/** SOFTM-TYPE-GRID END */
async function run(c,width){
 const context=await browser.newContext({viewport:{width,height:Number(process.env.AUDIT_HEIGHT)||(width<600?844:960)},locale:'ko-KR',serviceWorkers:'block',geolocation:c.type==='short-stay'?{latitude:37.536,longitude:127.067}:{latitude:37.5663,longitude:126.9018},permissions:['geolocation'],reducedMotion:'reduce'}); // SOFTM-CANDIDATE-FACTS 날짜:20261121 : 단기보호는 공개 기관이 있는 광진구에서 실제 카드 검증
 if(c.action!=='pwa-first')await context.addInitScript(()=>localStorage.setItem('hannunPwaGuideSeen:v1','1')); // SOFTM-REPORT-AUDIT 날짜:20261211 : 기능 회귀 검사는 설치 안내를 읽은 기존 사용자 조건

 if(c.action==='list-default-location-denied')await context.clearPermissions();
 const page=await context.newPage();page.setDefaultTimeout(12000);
 const errors=[];page.on('pageerror',e=>errors.push(String(e.message).slice(0,240)));
 await context.addInitScript(({seed,rows,record,user,freshType})=>{
  if(!freshType)localStorage.setItem('hannun-pwa-install-dismissed','1');
  if(seed){sessionStorage.setItem('careCompare:v1:daycare',JSON.stringify(rows.map(r=>String(r.i))));sessionStorage.setItem('careCompareActive:v1:daycare',JSON.stringify(rows.map(r=>String(r.i))));sessionStorage.setItem('careMemberRecords:v1',JSON.stringify([record]));}
  if(user)sessionStorage.setItem('careWorkspaceOwner','layout-user');
 },{seed:c.seed,rows,record,user:c.user,freshType:c.action==='fresh-type'});
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.hostname==='api.dolbomhannun.kr'){
   // 가상 응답은 레이아웃 전용이며 실제 서버 가입·심사·쓰기 요청을 만들지 않는다.
   const headers={'Access-Control-Allow-Origin':site,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'Content-Type,X-CSRF-Token,If-Match','Content-Type':'application/json'};
   const send=(data,status=200)=>route.fulfill({status,headers,body:JSON.stringify(status>=400?{error:{code:'layout_denied',message:'화면 검증용 로그인 안내'}}:{data})});
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
   if(u.pathname==='/api/auth/providers')return send([{provider:'google',enabled:true,status:'ready'},{provider:'kakao',enabled:false,status:'preparing'},{provider:'naver',enabled:false,status:'review'}]);
   if(!c.user)return send(null,401);
   const inst=c.user.startsWith('institution');
   if(u.pathname==='/api/auth/session')return send({user:{id:'layout-user',username:inst?'layout_user':null,kind:inst?'institution':'personal',onboarding:['institution-pending','social'].includes(c.user)?'pending':'complete',name:'화면 검증용 회원',phone:'01000000000',province:'서울특별시',city:'마포구',notifications:true},csrf:'layout-only-not-a-token',isAdmin:c.user==='admin'});
   if(u.pathname==='/api/me/care-recipient')return send({profile:c.recipient?{relationship:'parent',sex:'female',mobility:'unspecified',careNeeds:[],grade:'3',burden:'reduced60',authority:'subject-consent'}:null,revision:c.recipient?1:0,guardian:{userId:'layout-user',name:'화면 검증용 보호자',phone:'01000000000'}});
   if(u.pathname==='/api/me/workspace')return send({workspace:null,revision:0});
   if(u.pathname==='/api/registrations')return send(c.registration?[{...registration,status:c.registration}]:[]);
   if(u.pathname==='/api/admin/registrations')return send([registration]);
   if(u.pathname==='/api/me/shares')return send([{id:'layout-share',created_at:1795212000,expires_at:1795816800,viewed_at:null}]);
   if(u.pathname==='/api/shared')return send({title:'가족 공유 화면 검증',expiresAt:1795816800,records:[record]});
   const item={...institution,pilotAgreement:c.agreement===false?{...agreement,status:'not_accepted'}:agreement};
   if(u.pathname==='/api/institutions/me')return send({institutions:[{...item,role:'owner',membership:{role:'owner',status:'approved'}}],pendingClaims:[]});
   if(u.pathname.endsWith('/content'))return route.fulfill({status:200,contentType:'image/png',body:png});
   if(u.pathname.endsWith('/stats'))return send({range:{from:'2026-11-01',to:'2026-11-21'},totals:{detail_view:12,phone_click:3,inquiry_click:2,directions_click:4},daily:[]});
   if(u.pathname.startsWith('/api/institutions/'))return send(item);
   return send(null,404);
  }
  if(!['GET','HEAD','OPTIONS'].includes(req.method()))return route.abort();
  if(c.featureError&&u.origin===site&&u.pathname==='/data/nhis/search-index.json.gz')return route.fulfill({status:503,body:'Specialty data unavailable for UI verification'}); // SOFTM-DETAIL-SPECIALTIES 날짜:20261121 : 특화자료 실패도 기존 기관 상세는 정상 열림
  if(mode==='checkout'&&u.origin===site){
   const path=resolve(root,decodeURIComponent(u.pathname==='/'?'/index.html':u.pathname).slice(1));
   if(!path.startsWith(root+'/'))return route.abort();
   try{if((await stat(path)).isFile())return route.fulfill({path,contentType:mime[extname(path)]||'application/octet-stream'});}catch{}
   return route.fulfill({status:404,body:'Missing local resource'});
  }
  return route.continue();
 });
 const result={name:c.name,width,mode,fixture:Boolean(c.user||c.seed||c.featureError||c.bulkFixtures),url:c.url.split('#')[0]}; // SOFTM-BULK-CANDIDATES 날짜:20261122 : 최신 이용정보 필터의 가상 응답도 검증 기록에서 구분
 try{
  const response=await page.goto(site+'/'+c.url,{waitUntil:'domcontentloaded',timeout:30000});result.http=response?.status();
  await page.locator('#hcStartup,#hannunStartup').waitFor({state:'detached',timeout:18000}).catch(()=>{});
  await page.evaluate(()=>document.fonts.ready);
  await page.waitForTimeout(c.name.startsWith('map-')?4500:500);
  if(await page.locator('#welcomeAdDialog[open]').count())await page.locator('#welcomeAdClose').click();
  // SOFTM-SAVED-MAP 날짜:20261210 : 기존 주소의 목록·지도 진입, 저장자료 보존과 주요 기능 접근 검사
  if(c.action==='match-unified'){
   const more=page.locator('[data-mobile-focus=more]');if(await more.isVisible())await more.click();else await page.locator('.care-menu-trigger').click();await page.locator('[data-menu-target=".care-match-start"]').click();
   const frame=page.frameLocator('#careMatchDialog iframe');await frame.locator('#analysisAddress').waitFor();await frame.locator('#analysisAddress').fill('서울특별시 중구 세종대로 110');await frame.locator('#analysisRadius').selectOption('5');assert.equal(await frame.locator('#analysisRadius').inputValue(),'5');assert.ok(await frame.locator('#analysisLocate').isVisible());await page.screenshot({path:`${out}/match-unified-open-${width}.png`});await page.locator('#careMatchDialog [data-match-close]').click();assert.equal(await page.locator('#careMatchDialog[open]').count(),0);
  }
  if(c.action==='tray-restore'){
   const tray=page.locator('.stitch-compare-tray'),restore=page.locator('.care-tray-restore');await tray.waitFor({state:'visible'});await tray.locator('.care-tray-close').click();assert.ok(await tray.isHidden());await restore.waitFor({state:'visible'});assert.equal(await restore.textContent(),'비교함 열기');assert.ok((await restore.boundingBox()).height>=52);await page.screenshot({path:`${out}/tray-restore-button-${width}.png`});await restore.click();assert.ok(await tray.isVisible());assert.ok(await restore.isHidden());assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('careCompare:v1:daycare')).length),3);assert.equal(await page.locator('.hc-nav a').first().textContent(),'시설찾기');
  }
  if(c.action==='saved-direct-return'){
   await page.waitForFunction(()=>document.body.dataset.careWorkspace==='saved');await page.waitForTimeout(2500);
   assert.equal(await page.locator('.care-saved-heading > [data-workspace="search"]').count(),0);
   await page.locator('.hc-nav a').first().click();
   await page.waitForFunction(()=>document.querySelectorAll('#list .row').length>0,{},{timeout:30000});
   assert.equal(await page.locator('body').getAttribute('data-care-workspace'),'search');
   await page.screenshot({path:`${out}/${c.name}-${width}-results.png`});
  }
  if(c.action==='report-download-options'){
   await page.waitForFunction(()=>document.body.dataset.careWorkspace==='saved');
   const button=page.locator('[data-route-report]');assert.ok(await button.isVisible());assert.ok(await button.isEnabled());await button.click();
   async function checkDownloads(){
    const dialog=page.locator('.care-report-dialog');await dialog.waitFor();
    for(const format of ['png','pdf']){const pending=page.waitForEvent('download');await dialog.locator(`[data-format="${format}"]`).click();const file=await pending;assert.ok(file.suggestedFilename().endsWith('.'+format));await file.saveAs(`${out}/report-${width}-${Date.now()}.${format}`);}
    const box=await dialog.boundingBox(),close=await dialog.locator('[data-close]').boundingBox();assert.ok(Math.abs((close.x+close.width/2)-(box.x+box.width/2))<3);await dialog.locator('[data-close]').click();
   }
   await checkDownloads();assert.ok(await button.isEnabled());
   const positions=await page.locator('.care-saved-actions>button').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().top));assert.equal(positions.length,3);assert.ok(Math.max(...positions)-Math.min(...positions)<2);assert.equal(await button.evaluate(n=>getComputedStyle(n,'::before').display),'none');
   await page.locator('.care-saved-actions [data-basket-open]').click();await page.locator('[data-compare-report]').waitFor();await page.locator('[data-compare-report]').click();await checkDownloads();
   await page.goBack();await page.waitForFunction(()=>document.body.dataset.careWorkspace==='saved');
   while(await page.locator('#careSavedItems [data-care-basket]').count())await page.locator('#careSavedItems [data-care-basket]').first().click();
   assert.ok(await page.locator('.care-saved-actions [data-basket-open]').isVisible());assert.ok(await page.locator('.care-saved-actions [data-basket-open]').isDisabled());assert.ok(await page.locator('.care-saved-actions [data-route-edit]').isDisabled());

  }
  if(c.action==='list-default-location'){
   await page.waitForFunction(()=>document.querySelector('#city').value&&document.querySelectorAll('#list .row').length>0,null,{timeout:30000});assert.equal(await page.locator('#sort').inputValue(),'distance');assert.ok((await page.locator('#province').inputValue()).includes('서울'));
  }
  if(c.action==='list-default-location-denied'){
   await page.locator('#list .row').first().waitFor({timeout:30000});assert.equal(await page.locator('#city').inputValue(),'');
  }
  if(c.action==='search-state-return'){
   await page.locator('#list .row').first().waitFor();
   const before=await page.locator('#list').innerHTML();await page.evaluate(()=>window.__searchStateToken='preserved');
   await page.locator('.hc-nav a').nth(1).click();await page.waitForTimeout(300);assert.equal(await page.locator('body').getAttribute('data-care-workspace'),'saved');
   await page.locator('.hc-nav a').first().click();await page.waitForTimeout(300);
   assert.equal(await page.evaluate(()=>window.__searchStateToken),'preserved');assert.equal(await page.locator('#list').innerHTML(),before);
  }
  if(c.action==='popup-scroll-sync'){
   const sheet=page.locator('#detailSheet');await sheet.waitFor({state:'visible'});
   if(width<=1000)await page.evaluate(()=>CareDetailLayout.setExpanded(document.getElementById('detailSheet'),true));
   assert.ok(await page.locator('[data-popup-family-section="photos"]').isVisible());
   for(const id of ['facility','program-cost','photos']){
    await page.locator(`[data-popup-family-section="${id}"]`).evaluate(el=>el.scrollIntoView({block:'start'}));await page.waitForTimeout(1600);
    await page.locator(`[data-popup-family-section="${id}"]`).evaluate(el=>el.scrollIntoView({block:'start'}));await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-popup-family-tab][aria-current="true"]').getAttribute('data-popup-family-tab'),id);
   }
   const title=await page.locator('#detailSheet .care-detail-context').boundingBox(),box=await sheet.boundingBox();assert.ok(title.x>=box.x&&title.x+title.width<=box.x+box.width);assert.ok((await page.locator('#detailSheet .care-detail-context').textContent()).length>0);
   await page.screenshot({path:`${out}/popup-scroll-sync-${width}.png`});
  }
  if(c.action==='facility-photo-open'){
   const photo=page.locator('.hc-family-hero-slide[aria-hidden=false] [data-photo-viewer]');await photo.waitFor();await photo.click();await page.locator('.photo-viewer[open]').waitFor();await page.locator('.photo-viewer-close').click();
   await photo.scrollIntoViewIfNeeded();const box=await photo.boundingBox();await page.mouse.move(box.x+box.width*.75,box.y+box.height*.5);await page.mouse.down();await page.mouse.move(box.x+box.width*.2,box.y+box.height*.5,{steps:12});await page.mouse.up();assert.equal(await page.locator('.photo-viewer[open]').count(),0);assert.ok((await page.locator('.hc-family-hero-count').textContent()).startsWith('2/'));
   await page.locator('.hc-family-hero-slide[aria-hidden=false] [data-photo-viewer]').click();await page.locator('.photo-viewer[open]').waitFor();await page.locator('.photo-viewer-close').click();
  }
  if(c.action==='facility-share'){
   const share=page.locator('[data-share-facility]');await share.waitFor();await share.scrollIntoViewIfNeeded();const button=await share.boundingBox(),card=await page.locator('.hc-family-identity').boundingBox();
   assert.ok(button.width>=44&&button.height>=44);if(width<=760){assert.ok(Math.abs(button.y-card.y-10)<=2);assert.ok(Math.abs(card.x+card.width-button.x-button.width-10)<=2);}
   const style=await share.locator('svg').evaluate(svg=>({stroke:getComputedStyle(svg).stroke,width:svg.getBoundingClientRect().width,height:svg.getBoundingClientRect().height}));assert.equal(style.stroke,'rgb(23, 108, 88)');assert.ok(style.width>=21&&style.height>=21);
   await page.locator('.hc-family-identity').screenshot({path:`${out}/facility-share-${width}.png`});
   await page.evaluate(()=>Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{window.testFacilityShare=data;}}));await share.click();assert.ok(await page.evaluate(()=>window.testFacilityShare?.url===location.href));
  }
  if(c.action==='report-map-image'){
   await page.waitForFunction(()=>typeof map!=='undefined'&&mapReady&&[...document.querySelectorAll('#naverMap img')].some(i=>i.naturalWidth>=256));
   const image=await page.evaluate(async()=>{
    const b=map.getBounds(),sw=b.getSW(),ne=b.getNE(),point=(x,y)=>({lng:sw.lng()+(ne.lng()-sw.lng())*x,lat:sw.lat()+(ne.lat()-sw.lat())*y});
    const origin=point(.2,.25),stop=point(.8,.75),mid=point(.4,.6);
    window.reportTestResult={origin:{label:'보고서 검증 출발지',point:origin},stops:[{id:'test',name:'보고서 검증 방문지',point:stop}],path:[[origin.lng,origin.lat],[mid.lng,mid.lat],[stop.lng,stop.lat]],distance:2200,duration:600000};
    const canvas=await CareRouteReport.routeMap(window.reportTestResult,{map});const g=canvas.getContext('2d'),colors=new Set();for(let y=60;y<550;y+=11)for(let x=60;x<900;x+=11)colors.add([...g.getImageData(x,y,1,1).data].join(','));if(colors.size<100)throw new Error('지도 배경 이미지 색상 부족');
    CareRouteReport.open(window.reportTestResult,[],{map});return canvas.toDataURL('image/png');
   });await writeFile(`${out}/report-map-${width}.png`,Buffer.from(image.split(',')[1],'base64'));
   for(const format of ['png','pdf']){const [download]=await Promise.all([page.waitForEvent('download'),page.locator(`.care-report-dialog [data-format=${format}]`).click()]);await download.saveAs(`${out}/report-${width}.${format}`);assert.ok((await stat(`${out}/report-${width}.${format}`)).size>30000);}
   await page.locator('.care-report-dialog [data-close]').click();
  }
  if(c.action==='default-sort'){if(width<=1000){await page.locator('[data-mobile-focus=list]').click();await page.getByRole('button',{name:'전체 목록 보기',exact:false}).click();}await page.locator('.care-sort-trigger').waitFor({state:width<=1000?'attached':'visible'});assert.equal(await page.locator('#sort').inputValue(),'rating');assert.equal(await page.locator('.care-sort-trigger').textContent(),'기본 정렬 : 공단 평가점수순 ⌄');}
  if(c.action==='saved-layout'){
   await page.waitForFunction(()=>document.body.dataset.careWorkspace==='saved');
   assert.ok(await page.locator('#careSavedPanel [data-basket-clear]>span').isHidden());
   assert.equal(await page.locator('#careSavedItems .row').count(),3);assert.equal(await page.locator('#careSavedItems .care-basket-button').first().textContent(),'✓');assert.equal(await page.locator('#careSavedItems .care-basket-button').first().getAttribute('aria-pressed'),'true');if(c.mode==='list')assert.equal(await page.locator('#careSavedItems .stitch-detail').count(),0);if(width>1000){assert.equal(await page.locator('.care-saved-heading>div>p').count(),0);const clear=await page.locator('#careSavedPanel [data-basket-clear]').boundingBox(),share=await page.locator('.care-basket-share-button').boundingBox();assert.ok(share.x>clear.x&&Math.abs(share.y-clear.y)<3);assert.ok(await page.locator('#careSavedPanel [data-basket-clear] svg').isVisible());}
   if(c.mode==='list')for(const view of ['cards','rows','compact']){await page.locator('#careSavedPanel [data-list-view="'+view+'"]').click();assert.equal(await page.locator('body').getAttribute('data-care-list-view'),view);assert.equal(await page.locator('#careSavedItems .row').count(),3);assert.equal(await page.locator('#careListViewToolbar [aria-pressed=true]').getAttribute('data-list-view'),view);await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await page.screenshot({path:`${out}/saved-${view}-${width}.png`});assert.equal(await page.locator('body').getAttribute('data-care-list-view'),view);}
   if(c.mode==='map'){await page.screenshot({path:`${out}/saved-map-cards-${width}.png`});await page.locator('#careSavedItems .care-basket-button').first().click();assert.equal(await page.locator('#careSavedItems .row').count(),2);}
   assert.equal(new URL(await page.locator('.hc-nav a').first().getAttribute('href'),page.url()).searchParams.get('mode'),c.mode);
   assert.ok(await page.locator('.hc-nav a').first().isVisible());assert.equal(await page.locator('.hc-nav-toggle').count(),0);await page.locator('.hc-nav a').first().click();await page.waitForFunction(()=>document.body.dataset.careWorkspace==='search');assert.equal(await page.locator('body').getAttribute('data-care-mode'),c.mode);
   if(c.mode==='list'){assert.equal(await page.locator('#careListViewToolbar [aria-pressed=true]').getAttribute('data-list-view'),'compact');assert.ok(await page.locator('.hc-nav a').nth(1).isVisible());await page.locator('.hc-nav a').nth(1).click();await page.waitForFunction(()=>document.body.dataset.careWorkspace==='saved');assert.equal(await page.locator('#careSavedPanel [data-list-view=compact]').getAttribute('aria-pressed'),'true');await page.locator('#careSavedItems [data-care-basket]').first().click();assert.equal(await page.locator('#careSavedItems .row').count(),2);}
  }
  if(c.action==='pwa-first'){assert.equal(await page.locator('#hannun-pwa-dialog[open]').count(),0);const result=await page.evaluate(()=>{const event=new Event('beforeinstallprompt',{cancelable:true});window.dispatchEvent(event);return event.defaultPrevented;});assert.equal(result,false,'브라우저 기본 설치 안내를 차단하지 않음');}
  if(c.name.startsWith('saved-')){
   await page.waitForFunction(()=>document.body.dataset.careWorkspace==='saved',null,{timeout:20000});
   assert.equal(new URL(page.url()).searchParams.get('mode'),c.name==='saved-list'?'list':'map');
   assert.equal(await page.locator('.hc-nav a[aria-current=page]').textContent(),'담은기관');
   assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('careCompare:v1:daycare')||'[]').length),c.seed?3:0);
   if(c.seed){await page.locator('#careSavedPanel [data-route-edit]').waitFor({state:'visible'});await page.locator('#careSavedPanel [data-basket-open]').first().click();if(c.name==='saved-list')await page.waitForURL('**/care-compare.html?**');else await page.locator('#compareLayer').waitFor({state:'visible'});}
   else await page.locator('#careSavedPanel .care-saved-empty').waitFor({state:'visible'});
   if(c.name==='saved-filled'&&width===1440){
    // SOFTM-REPORT-MAP-AUDIT 날짜:20261211 : 테스트 경로로 실제 타일이 포함된 PDF 산출 확인
    await page.locator('#compareClose').click();await page.waitForTimeout(2000);result.sourceMap=await page.locator('#naverMap').evaluate(node=>[...node.querySelectorAll('img')].slice(0,3).map(image=>({src:image.src,complete:image.complete,width:image.naturalWidth,opacity:getComputedStyle(image).opacity})));
    const reportPromise=page.waitForEvent('popup');
    await page.evaluate(()=>{const center=map.getCenter(),point={lat:center.lat(),lng:center.lng()},end={lat:point.lat+.003,lng:point.lng+.003};const testLine=new naver.maps.Polyline({map,path:[new naver.maps.LatLng(point.lat,point.lng),new naver.maps.LatLng(end.lat,end.lng)],strokeColor:'#175cb5',strokeWeight:6});CareRouteReport.printReport({origin:{label:'검증용 출발',point},stops:[{name:'검증용 도착',point:end}],distance:500,duration:120000},[]);testLine.setMap(null);});
    const report=await reportPromise;await report.waitForLoadState();await report.waitForFunction(()=>[...document.images].some(image=>image.complete&&image.naturalWidth>100)||[...document.querySelectorAll('canvas')].some(canvas=>canvas.width>100),null,{timeout:20000}).catch(()=>{});result.reportMap=await report.evaluate(()=>({images:[...document.images].slice(0,3).map(image=>({complete:image.complete,width:image.naturalWidth,src:image.src})),canvases:document.querySelectorAll('canvas').length,backgrounds:[...document.querySelectorAll('*')].filter(node=>getComputedStyle(node).backgroundImage.includes('url(')).length}));await report.pdf({path:`${out}/route-report.pdf`,landscape:true,printBackground:true});await report.screenshot({path:`${out}/route-report.png`});await report.close();
   }
   result.savedEntry='saved map and data preserved';
  }
  /** SOFTM-BRAND-LOGO START 날짜:20261122 : 화면별 공통 헤더가 투명 배경 새 로고를 실제로 불러오는지 검증 */
  const expectedBrand='dolbom-hannun-icon-20261122-tight.png'; // SOFTM-BRAND-TIGHT 날짜:20261122 : CSS 크기 확대 없이 내부 여백을 줄인 자산을 검증
  if(c.name==='map-daycare')assert.ok((await page.locator('.stitch-brand-icon').getAttribute('src')).endsWith(expectedBrand),'지도 헤더 새 로고');
  if(c.name==='analysis')assert.ok((await page.locator('.analysis-brand-mark').getAttribute('src')).endsWith(expectedBrand),'맞춤찾기 헤더 새 로고');
  if(c.name==='institution-profile')assert.ok((await page.locator('.portal-brand img').getAttribute('src')).endsWith(expectedBrand),'기관 관리 헤더 새 로고');
  if(c.name==='facility')assert.ok((await page.locator('.hc-brand-icon').getAttribute('src')).endsWith(expectedBrand),'독립 상세 헤더 새 로고');
  /** SOFTM-BRAND-LOGO END */
  /** SOFTM-FIRST-TYPE START 날짜:20261129 : 설치 직후 유형 창의 실제 노출과 포커스, 지도 전환과 유형 저장까지 확인 */
  if(c.action==='fresh-type'){
   const picker=await verifyTypeGrid(page); // SOFTM-TYPE-GRID 날짜:20261129 : 처음에도 기존 지도 선택창을 사용
   assert.equal(await page.evaluate(()=>localStorage.getItem('careCategory:v1')),null);
   assert.ok(await picker.evaluate(el=>el.contains(document.activeElement)),'첫 유형 창이 키보드 포커스를 받음');
   assert.deepEqual(errors,[],'유형 선택 전 스크립트 오류 없음');
   assert.equal(await page.locator('body').getAttribute('data-care-mode'),'map');
   if(width<=1000)await picker.locator('[data-close]').click();else await page.keyboard.press('Escape');
   await page.waitForURL(url=>url.searchParams.get('type')==='daycare',{waitUntil:'domcontentloaded'});
   assert.equal(await page.evaluate(()=>localStorage.getItem('careCategory:v1')),'daycare');
   assert.equal(await page.locator('body').getAttribute('data-care-mode'),'map','유형을 선택해도 지도 유지');
   assert.equal(await picker.count(),0,'선택한 유형의 화면은 선택창을 다시 열지 않음');
   // SOFTM-TYPE-GRID START 날짜:20261129 : 주소에 유형이 없는 재방문에서는 저장한 선택을 사용하고 선택창을 다시 띄우지 않음
   await page.goto(site+'/index.html',{waitUntil:'domcontentloaded'});
   await page.waitForURL(url=>url.searchParams.get('type')==='daycare');
   await page.locator('[data-type-menu=daycare][aria-current=true]').waitFor({state:'attached'});
   assert.equal(await picker.count(),0,'저장한 유형이 있는 재방문');
   // SOFTM-TYPE-GRID END
  }
  /** SOFTM-FIRST-TYPE END */
  if(c.name==='signup-institution'){
   assert.equal(await page.locator('input[name=kind][value=institution]').getAttribute('type'),'hidden','기관 가입 유형 고정');
   assert.equal(await page.locator('input[name=kind][value=personal]').count(),0,'개인 아이디 가입 제거');
   await page.getByRole('heading',{name:'기관·기업회원 가입'}).waitFor();
  }
  if(c.name==='login'){
   assert.deepEqual(await page.locator('[data-social]').evaluateAll(nodes=>nodes.map(node=>node.dataset.social)),['google','kakao','naver'],'개인 SNS 로그인 우선 순서');
   assert.deepEqual(await page.locator('[data-social]').evaluateAll(nodes=>nodes.map(node=>({state:node.dataset.state,disabled:node.disabled}))),[{state:'ready',disabled:false},{state:'preparing',disabled:true},{state:'review',disabled:true}],'SNS 공개 상태별 활성화');
   const tabs=page.getByRole('tab');
   assert.equal(await tabs.count(),2,'회원 유형 탭 두 개');
   assert.equal(await tabs.nth(0).getAttribute('aria-selected'),'true','보호자 기본 탭');
   assert.equal(await page.locator('#institutionLoginPanel').isHidden(),true,'기관 로그인 기본 숨김');
   await tabs.nth(1).press('Enter');
   assert.equal(await page.locator('#institutionLoginPanel input[name=username]').isVisible(),true,'기관 탭 로그인 표시');
   assert.equal(new URL(page.url()).searchParams.get('kind'),'institution','기관 탭 주소 유지');
   assert.equal(await page.locator('#institutionLoginPanel a[href*="view=signup"]').count(),1,'기관회원 가입 연결');
   await tabs.nth(1).press('Home');
   assert.equal(await tabs.nth(0).getAttribute('aria-selected'),'true','Home 키로 보호자 탭 이동');
  }
  if(c.name==='login-institution'){
   assert.equal(await page.getByRole('tab',{name:'기관·기업회원'}).getAttribute('aria-selected'),'true','기관 링크는 기관 탭 직접 선택');
   assert.equal(await page.locator('#institutionLoginPanel input[name=username]').isVisible(),true,'기관 직접 링크 로그인 표시');
   assert.equal(await page.locator('#personalLoginPanel').isHidden(),true,'기관 직접 링크에서 보호자 패널 숨김');
  }
  if(c.name==='comparison'){
   assert.equal(await page.locator('.care-compare-guide').count(),0);
   await page.locator('[data-compare-report]').waitFor();const popupPromise=page.waitForEvent('popup');await page.locator('[data-compare-report]').click();const report=await popupPromise;await report.waitForLoadState();assert.ok(await report.locator('.care-compare-main').count());await report.screenshot({path:`${out}/comparison-report-${width}.png`});await report.close();
  }
  if(c.action==='map-detail-switch')result.markerDetail=await verifyMarkerDetail(page,{out,name:c.name,width}); // SOFTM-MARKER-DETAIL-SWITCH 날짜:20261121 : 별도 숨김 브라우저에서 즉시 교체와 지도 유지 검증
  if(c.action==='delete-dialog')await page.locator('[data-delete=account]').click();
  if(c.action==='storage-dialog')await page.locator('[data-storage-open]').first().click();
  if(c.action==='edit-registration')await page.locator('[data-edit]').click();
  if(c.action==='photos')await page.locator('#photosTab').click();
  if(c.action==='stats')await page.locator('#statsTab').click();
  if(c.action==='share-dialog')await page.locator('#shareRecord').click();
  if(c.action==='install')await page.locator('.hannun-pwa-install').click();
  /** SOFTM-ANALYSIS-GUIDE START 날짜:20261121 : 실제 사용자 조작으로 선택과 다음 단계 안내가 연결되는지 확인 */
  if(c.name.startsWith('analysis')){
   assert.equal(await page.locator('#analysisTypeChoices input[type=radio]').count(),9,'9개 돌봄 유형 표시');
   assert.equal(await page.locator('.analysis-preferences').getAttribute('open'),'','조건 기본 펼침');
   assert.ok((await page.locator('.hc-brand-icon').getAttribute('src')).endsWith(expectedBrand),'지도와 같은 대표 아이콘'); // SOFTM-BRAND-LOGO 날짜:20261122 : 새 투명 배경 로고를 공통 헤더에서 검증
   await page.locator('.analysis-recipient-button').first().click({trial:true});
  }
  if(c.action==='condition-choices'){
   await page.locator('[name=careTypeChoice][value=facility]').check();
   assert.equal(await page.locator('#analysisType').inputValue(),'facility');
   await page.locator('.analysis-preferences>summary').click();
   await page.locator('[name=careTypeChoice][value=home-nursing]').check();
   assert.ok(await page.locator('.analysis-preferences').evaluate(e=>e.open),'유형 변경 시 조건 펼침');
   await page.locator('[name=careTypeChoice][value=nursing-hospital]').check();
   assert.equal(await page.locator('#analysisCriteria input').count(),0,'의료기관에 돌봄기관 조건 미적용');
   assert.equal(await page.locator('#analysisPreferenceCount').innerText(),'위치로 확인');
   await page.locator('[name=careTypeChoice]:checked').press('ArrowRight');
   assert.equal(await page.locator('#analysisType').inputValue(),'daycare','키보드 유형 선택');
   const choice=page.locator('#analysisCriteria input').first();await choice.check();
   const label=await choice.locator('..').innerText();
   assert.ok((await page.locator('#analysisSummaryCriteria').innerText()).includes(label),'선택 조건 요약 연결');
   await page.reload({waitUntil:'domcontentloaded'});await page.locator('#analysisTypeChoices input:checked').waitFor();
   assert.equal(await page.locator('#analysisCriteria input:checked').count(),1,'재방문 조건 복원');
   assert.equal(await page.locator('#analysisPreferenceCount').innerText(),'1개 선택','복원한 선택 개수');
  }
  /** SOFTM-ANALYSIS-GUIDE END */
  if(c.action?.startsWith('map-')){
   if(c.action==='map-saved-markers')result.savedMarkers=await verifySavedMarkers(page,{out,name:c.name,width}); // SOFTM-SAVED-MARKER 날짜:20261121 : 담기·해제·복원·배율에 따른 실제 표시와 기존 선택 보존 확인
   const more=page.locator('[data-mobile-focus=more]');
   const openMenu=async()=>{if(await more.isVisible())await more.click();else await page.locator('.care-menu-trigger').click();};
   if(c.action==='map-menu')await openMenu();
   if(c.action==='map-types'){
    const mobile=page.locator('[data-mobile-focus=type]');
    await (await mobile.isVisible()?mobile:page.locator('.care-type-toggle')).click();
    await verifyTypeGrid(page,'daycare'); // SOFTM-TYPE-GRID 날짜:20261129 : 지도 위 버튼도 같은 창을 엶
   }
   if(c.action==='map-list-types'){
    await page.locator('.care-type-toggle').click();
    const panel=await verifyTypeGrid(page,'home-bath'),last=panel.locator('[data-type="nursing-hospital"]'); // SOFTM-TYPE-GRID 날짜:20261129 : 목록의 유형 변경도 같은 창을 엶
    // SOFTM-MOBILE-POPUP START 날짜:20261129 : 이미 한 화면에 맞는 경우와 본문을 내려야 하는 경우 모두 마지막 유형과 고정 닫기 접근을 검사
    const scroller=panel.locator('.care-type-scroll');
    const before=await scroller.evaluate(node=>node.scrollTop);
    const needsScroll=await last.evaluate(node=>node.getBoundingClientRect().bottom>node.closest('.care-type-scroll').getBoundingClientRect().bottom);
    await last.scrollIntoViewIfNeeded();
    if(needsScroll)assert.ok(await scroller.evaluate(node=>node.scrollTop)>before,'마지막 유형까지 본문 스크롤');
    await panel.locator('[data-close]').click({trial:true});
    // SOFTM-MOBILE-POPUP END
    await last.click({trial:true});
    assert.ok(await last.isVisible(),'마지막 유형을 화면에서 선택 가능');
   }
   if(['map-filter','map-advanced'].includes(c.action)){
    const mobile=page.locator('[data-mobile-focus=filter]');
    await (await mobile.isVisible()?mobile:page.locator('.care-mobile-filter-toggle')).click();
    if(c.action==='map-advanced'){
     await page.locator('.care-extra-filters>summary').click();
     const choice=page.locator('.advanced-option input').first();
     await choice.check();assert.equal(await choice.isChecked(),true,'상세조건 선택');
    }
   }
   if(c.action.startsWith('map-match-')){
    await openMenu();await page.locator('[data-menu-target=".care-match-start"]').click();
    await page.frameLocator('#careMatchDialog iframe').locator('#analysisAddress').waitFor();
   }
   if(['map-saved','map-compare'].includes(c.action)){
    const mobile=page.locator('[data-mobile-focus=saved]');
    await (await mobile.isVisible()?mobile:page.locator('#careSavedTab')).click();
    if(c.action==='map-compare')await page.locator('#careSavedPanel [data-basket-open]').click();
   }
   if(c.action==='map-detail'){
    /** SOFTM-DETAIL-SPECIALTIES START 날짜:20261121 : 기관 공유 링크는 실제 자동 상세를 기다리고 일반 진입은 목록에서 열기 */
    if(!c.institution){
     const list=page.locator('[data-mobile-focus=list]');
     if(await list.isVisible())await list.click();
     await page.locator('#list .row .care-result-heading').first().click();
    }
    /** SOFTM-DETAIL-SPECIALTIES END */
    await page.locator('#detailSheet').waitFor({state:'visible',timeout:15000});
    // SOFTM-DETAIL-SAVE 날짜:20261210 : 모바일/PC의 실제 담기·빼기 왕복과 전화 링크 보존
    // SOFTM-REPORT-PHOTOS 날짜:20261210 : 대표사진의 실제 클릭 확대·다음 사진·닫기 검증
    const hero=page.locator('[data-popup-hero] [data-photo-viewer]').first();
    if(await hero.count()){
     await hero.click();await page.locator('.photo-viewer[open]').waitFor();
     const next=page.locator('.photo-viewer-next');if(await next.isVisible()){await next.click();assert.match(await page.locator('.photo-viewer-counter').textContent(),/^2 \/ /);}
     await page.locator('.photo-viewer-close').click();assert.ok(await page.locator('#detailSheet').isVisible());
    }
    const save=page.locator('[data-popup-fixed-compare]');
    const before=await save.getAttribute('aria-pressed'),phone=await page.locator('#detailPhone').getAttribute('href');
    await save.click();assert.notEqual(await save.getAttribute('aria-pressed'),before);
    await page.screenshot({path:`${out}/${c.name}-${width}-saved.png`,animations:'disabled'});
    await save.click();assert.equal(await save.getAttribute('aria-pressed'),before);
    assert.equal(await page.locator('#detailPhone').getAttribute('href'),phone);
    assert.ok(!(await page.locator('.care-detail-context').textContent()).includes('핵심 정보'));
    /** SOFTM-DETAIL-ESSENTIALS START 날짜:20261129 : 지도에서는 핵심 지표와 접을 수 있는 서비스 행을 검증 */
    const review=page.locator('#detailDecision');
    if(!['welfare-equipment','nursing-hospital'].includes(new URL(page.url()).searchParams.get('type')))await review.locator('.care-decision-grid').first().waitFor({state:'visible'});
    assert.ok((await page.locator('#detailName').textContent()).trim(),'기관 상세 이름 표시');
    assert.equal(await review.locator('.care-decision-review').count(),0,'지도 상세의 상담 묶음은 숨김');
    if(c.specialties)result.specialties=await verifyDetailSpecialties(page,{expected:c.specialties,out,name:c.name,width});
    await page.locator('#detailSheet').screenshot({path:`${out}/${c.name}-${width}-summary.png`,animations:'disabled'}); // SOFTM-DETAIL-SAVE 날짜:20261210 : display:contents 요약 래퍼 대신 실제 팝업 박스를 기록
    /** SOFTM-DETAIL-ESSENTIALS END */
    await page.locator('#detailSheet .care-detail-toolbar button').last().click({trial:true});
    for(const button of await page.locator('#detailSheet .care-detail-footer button').all())if(await button.isVisible()&&await button.isEnabled())await button.click({trial:true});
   }
   if(c.action==='map-list'){
    if(await page.locator('[data-mobile-focus=search]').isVisible()){await page.locator('[data-mobile-focus=search]').click();await page.locator('[data-mobile-focus=exit]').click();}
    await page.locator('.care-mode-toggle [data-care-mode-choice=list]').click();
   }
   if(c.action==='map-full'){
    const mobile=page.locator('[data-mobile-focus=fullscreen]');
    await (await mobile.isVisible()?mobile:page.locator('.care-focus-entry')).click();
   }
  }
  /** SOFTM-EMPTY-CONDITIONS START 날짜:20261121 : 검색 전 확인에서 취소하거나 반복해서 열어도 입력과 단계가 유지되는지 확인 */
  if(c.action==='no-conditions'){
   const address=page.locator('#analysisAddress'),dialog=page.locator('#analysisNoConditions'),run=page.locator('#analysisRun');
   assert.equal(await dialog.locator('[value=search]').textContent(),'찾기'); // SOFTM-SEARCH-LABEL 날짜:20261122 : 요청한 찾기 버튼 문구 확인
   await page.waitForFunction(()=>document.querySelector('#analysisAddress').value.length>0,{},{timeout:20000});
   const value=await address.inputValue();
   await page.locator('.analysis-preferences>summary').click();
   await run.click();await dialog.waitFor({state:'visible'});
   assert.equal(await page.locator('body').getAttribute('data-analysis-step'),'conditions','확인 전 단계 유지');
   assert.ok(await page.locator('#analysisResults').isHidden(),'확인 전 검색 미실행');
   assert.equal(await page.evaluate(()=>document.activeElement?.value),'edit','조건 선택 버튼 기본 초점');
   await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
   await page.waitForFunction(()=>document.querySelector('.analysis-preferences').open&&document.activeElement===document.querySelector('#analysisCriteria input'));
   assert.ok(await page.locator('.analysis-preferences').evaluate(e=>e.open),'Esc 뒤 조건 펼침');
   assert.ok(await page.evaluate(()=>document.activeElement===document.querySelector('#analysisCriteria input')),'Esc 뒤 조건 초점');
   assert.ok(await page.locator('#analysisResults').isHidden(),'Esc 뒤 검색 미실행');
   await run.click();await dialog.waitFor({state:'visible'});
   await dialog.locator('[value=edit]').click();await dialog.waitFor({state:'hidden'});
   await page.waitForFunction(()=>document.activeElement===document.querySelector('#analysisCriteria input'));
   assert.equal(await address.inputValue(),value,'조건 선택 복귀 시 주소 보존');
   assert.ok(await page.locator('#analysisResults').isHidden(),'조건 선택 복귀 시 검색 미실행');
   await address.focus();await address.press('Enter');await dialog.waitFor({state:'visible'});
   assert.equal(await page.locator('#analysisCriteria input:checked').count(),0,'임의 조건 선택 없음');
   await dialog.locator('[value=search]').click({trial:true});
   await dialog.screenshot({path:out+`/${c.name}-${width}-dialog.png`,animations:'disabled'});
  }
  /** SOFTM-EMPTY-CONDITIONS END */
  if(c.action==='bulk-candidates')result.bulk=await verifyAnalysisBulk(page,{out,width}); // SOFTM-BULK-CANDIDATES 날짜:20261122 : 입력 화면 검사 뒤 회원·기관 자료 쓰기 없이 일괄 동작 검사
  if(c.action?.startsWith('analysis-')){
   await page.locator('#analysisAddress').waitFor();
   await page.waitForFunction(()=>document.querySelector('#analysisAddress').value.length>0,{},{timeout:20000});
   if(c.type)await page.locator(`[name=careTypeChoice][value="${c.type}"]`).check(); // SOFTM-CANDIDATE-FACTS 날짜:20261121 : 실제 라디오 선택과 검색 결과를 연결
   for(const criterion of c.preferences||[])await page.locator(`#analysisCriteria input[value="${criterion}"]`).check(); // SOFTM-CANDIDATE-FACTS 날짜:20261121 : 조건을 실제로 선택한 뒤 후보 표시를 검증
   await page.locator('#analysisRun').click();
   /** SOFTM-EMPTY-CONDITIONS START 날짜:20261121 : 빈 조건은 명시적인 진행 선택 뒤 검색하고 조건 선택·의료기관 검색은 바로 진행 */
   const confirmation=page.locator('#analysisNoConditions');
   if(!c.preferences?.length&&c.type!=='nursing-hospital'){
    await confirmation.waitFor({state:'visible'});
    assert.ok(await page.locator('#analysisResults').isHidden(),'찾기 선택 전 검색 미실행'); // SOFTM-SEARCH-LABEL 날짜:20261122 : 변경된 실행 문구로 검증 안내 일치
    await confirmation.locator('[value=search]').click();
   }else assert.ok(await confirmation.isHidden(),'선택한 조건 또는 조건 없는 유형은 바로 검색');
   /** SOFTM-EMPTY-CONDITIONS END */
   await page.locator('[data-analysis-save]').first().waitFor({timeout:45000});
   if(c.preferences?.length){
    assert.equal(await page.locator('[data-analysis-view=confirmed]').getAttribute('aria-pressed'),'true','선택 조건 충족 후보를 기본 표시');
    assert.equal(await page.locator('.analysis-condition-matches [data-status]:not([data-status=confirmed])').count(),0,'조건과 다르거나 미확인인 후보 기본 제외');
   } // SOFTM-STRICT-CONDITION-FILTER 날짜:20261122 : 선택 조건이 배지 안내가 아니라 실제 기본 필터인지 검증
   /** SOFTM-CANDIDATE-FACTS START 날짜:20261121 : 공용 목록 값과 실제 표시·글자 크기·질문 펼침·담기 해제가 일치하는지 확인 */
   const card=page.locator('.analysis-card').first();
   /** SOFTM-CARD-TOP-ACTIONS START 날짜:20261122 : 상세·사진이 긴 카드 끝이 아닌 상단에 있고 독립 상세화면으로 이동하는지 검증 */
   const topActions=card.locator('.analysis-card-heading .analysis-card-top-actions');
   assert.equal(await topActions.count(),1,'카드 상단 행동 영역');
   const detailHref=await topActions.getByRole('link',{name:'기관 상세'}).getAttribute('href');
   assert.equal(new URL(detailHref,page.url()).pathname.split('/').pop(),'care-facility.html','독립 기관 상세 화면 연결');
   assert.ok(new URL(detailHref,page.url()).searchParams.get('id'),'기관 식별자 전달');
   assert.equal(await card.locator('.analysis-card-body :is(a,button)').filter({hasText:/^기관 상세$|^사진 보기$/}).count(),0,'상세·사진 하단 중복 제거');
   /** SOFTM-CARD-TOP-ACTIONS END */
   result.candidateFacts=await page.evaluate(async type=>{
    const cards=[...document.querySelectorAll('.analysis-card')], rows=await CareData.category(type);
    return cards.slice(0,3).map(card=>{
     const row=rows.find(row=>String(row.i)===card.dataset.institutionId),expected=CareDecisionSummary.summary(row,type).cells;
     const cells=[...card.querySelectorAll('.analysis-key-facts>div')].map(cell=>({label:cell.querySelector('dt').textContent,value:cell.querySelector('dd').textContent,detail:cell.querySelector('small').textContent}));
     const cost=CareCostPreview.build(type,row);
     return {id:row.i,cells,expected,cost:cost?.amount||null,costText:card.querySelector('.analysis-candidate-cost').textContent,headingSize:parseFloat(getComputedStyle(card.querySelector('h3')).fontSize),valueSize:parseFloat(getComputedStyle(card.querySelector('dd')).fontSize),addressSize:parseFloat(getComputedStyle(card.querySelector('.analysis-card-address')).fontSize)};
    });
   },c.type||'daycare');
   for(const card of result.candidateFacts){
    assert.equal(card.cells[0].label,'기준지 거리');
    for(const expected of card.expected){const actual=card.cells.find(cell=>cell.label===expected.label);assert.equal(actual?.value,expected.value,expected.label+' 공용 목록 수치');if(expected.detail)assert.equal(actual.detail,expected.detail);}
    assert.ok(card.headingSize>=22&&card.valueSize>=24&&card.addressSize>=16,'이름·지표·주소 최소 가독성');
    if(card.cost){assert.ok(card.costText.includes(card.cost),'목록과 같은 비용 계산');assert.match(card.costText,/공통 조건 예시/);assert.match(card.costText,/비급여 별도/);}
    else assert.match(card.costText,/기관 확인 필요/);
    if(c.type==='nursing-hospital')assert.ok(!card.cells.some(cell=>/공단 평가|정원|요양보호사/.test(cell.label)),'병원에 장기요양 지표 미적용');
   }
   const questions=card.locator('.analysis-card-questions');
   await questions.locator('summary').click();assert.ok(await questions.evaluate(e=>e.open),'질문 펼침');assert.ok(await questions.locator('li').count()>0);
   await questions.locator('summary').click();assert.ok(!await questions.evaluate(e=>e.open),'질문 접기');
   const save=card.locator('[data-analysis-save]');
   await save.click();assert.equal(await save.getAttribute('aria-pressed'),'true');assert.ok(await card.evaluate(e=>e.classList.contains('is-saved')),'담은 카드 구분');
   await save.click();assert.equal(await save.getAttribute('aria-pressed'),'false');assert.ok(!await card.evaluate(e=>e.classList.contains('is-saved')),'담기 해제');
   if(c.preferences){assert.equal(await card.locator('.analysis-condition-matches li').count(),c.preferences.length,'선택 조건별 상태');await questions.locator('summary').click();}
   await card.screenshot({path:out+`/${c.name}-${width}-card.png`,animations:'disabled',style:'#analysisCompareTray,.hc-header,.hc-nav{visibility:hidden}'});
   /** SOFTM-CANDIDATE-FACTS END */
   if(c.action!=='analysis-candidates'){
    const buttons=page.locator('[data-analysis-save]');
    await buttons.nth(0).click();await buttons.nth(1).click();
    await page.locator('#analysisCompareTray [data-analysis-go=compare]').click();
    /** SOFTM-MOBILE-COMPARE START 날짜:20261124 : 비교 클릭 직후 표 시작점 이동·하단 바 제거·모바일 가로 잘림을 실제 화면에서 검증 */
    if(c.action==='analysis-compare'){
     await page.waitForFunction(()=>{const panel=document.querySelector('[data-analysis-panel="compare"]');return panel&&!panel.hidden&&panel.getBoundingClientRect().top<innerHeight;});
     const compareLayout=await page.evaluate(()=>{const panel=document.querySelector('[data-analysis-panel="compare"]'),tray=document.querySelector('#analysisCompareTray'),main=panel.querySelector('.care-compare-main'),heading=panel.querySelector('h2').getBoundingClientRect();return {headingVisible:heading.top>=0&&heading.top<innerHeight,trayHidden:getComputedStyle(tray).display==='none',fits:main.scrollWidth<=main.clientWidth+1};});
     assert.equal(compareLayout.headingVisible,true,'비교 제목으로 화면 이동');assert.equal(compareLayout.trayHidden,true,'비교 중 하단 바 숨김');if(width<=640)assert.equal(compareLayout.fits,true,'모바일 비교표 가로 잘림 없음');
    }
    /** SOFTM-MOBILE-COMPARE END */
    if(c.action==='analysis-prepare')await page.locator('[data-analysis-panel=compare] [data-analysis-go=prepare]').click();
   }
  }
  // SOFTM-MOBILE-MODE-TOGGLE 날짜:20261206 : 모바일에서도 실제 버튼으로 지도·목록 왕복과 유형 보존 검증
  if(c.name==='map-daycare'){
   for(const target of ['map','list','map']){
    await page.locator(`[data-care-mode-choice="${target}"]`).click();
    await page.waitForFunction(value=>document.body.dataset.careMode===value,target);
    assert.equal(await page.locator(`[data-care-mode-choice="${target}"]`).getAttribute('aria-pressed'),'true');
    assert.equal(new URL(page.url()).searchParams.get('type'),'daycare');
   }
   await page.locator('[data-care-mode-choice="list"]').click({trial:true});
   if(width<=1000)assert.ok(await page.evaluate(()=>{const toggle=document.querySelector('.care-mode-toggle').getBoundingClientRect();return [...document.querySelectorAll('.care-mobile-focus-side button')].every(button=>{const r=button.getBoundingClientRect();return !r.width||toggle.right<=r.left||toggle.left>=r.right||toggle.bottom<=r.top||toggle.top>=r.bottom;});}),'모드 토글과 우측 지도 도구가 겹치지 않음');
   result.modeToggle='map-list-map passed';
  }
  await page.waitForTimeout(150);
  // SOFTM-PERSONAL-COST 날짜:20261121 : 네 진입점에서 같은 비용 입력과 금액 갱신 확인
  if(['comparison','facility','cost-profile','analysis-compare','map-compare'].includes(c.name)||c.costType)result.personalCost=await verifyPersonalCost(page,{profile:!!c.recipient,type:c.costType||'daycare'});
  if(c.name==='care-setup'){await page.locator('#careRecipient [name=grade]').waitFor();assert.equal(await page.locator('#careRecipient [name=grade]').inputValue(),'');await page.getByRole('link',{name:'지금은 건너뛰고 시작하기'}).click({trial:true});}
  await page.evaluate(()=>{document.activeElement?.blur();scrollTo({top:0,behavior:'instant'});});
  result.metrics=await page.evaluate(()=>{
   const visible=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true});};
   const name=e=>e.id?'#'+e.id:e.tagName.toLowerCase()+'.'+String(e.className).split(' ').slice(0,2).join('.');
   const over=[...document.querySelectorAll('main *,form *,header *,nav *,footer *')].filter(visible).filter(e=>{let a=e.parentElement;while(a){if(['auto','scroll','hidden','clip'].includes(getComputedStyle(a).overflowX))return false;a=a.parentElement;}const r=e.getBoundingClientRect();return r.right>innerWidth+2||r.left< -2;}).slice(0,14).map(e=>({el:name(e),width:Math.round(e.getBoundingClientRect().width),right:Math.round(e.getBoundingClientRect().right)}));
   const checks=[...document.querySelectorAll('input[type=checkbox],input[type=radio]')].filter(visible).map(e=>{const r=e.getBoundingClientRect();return {type:e.type,name:e.name,width:Math.round(r.width),height:Math.round(r.height)};});
   const nav=document.querySelector('.hc-nav'),brand=document.querySelector('.hc-brand,.stitch-brand'),account=document.querySelector('.hc-account-link');
   const overlap=(a,b)=>{if(!a||!b||!visible(a)||!visible(b))return false;const x=a.getBoundingClientRect(),y=b.getBoundingClientRect();return Math.min(x.right,y.right)-Math.max(x.left,y.left)>2&&Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top)>2;};
   const modal=[...document.querySelectorAll('dialog[open],#compareLayer:not([hidden]),.detail-sheet:not([hidden])')].find(visible);
   const blockedControls=modal?[]:[...document.querySelectorAll('.hc-nav a,.hc-account-link,#careSavedPanel [data-basket-open],#careSavedPanel [data-route-edit],.care-filter-panel-close')].filter(visible).filter(e=>{
    const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
    if(x<0||x>innerWidth||y<0||y>innerHeight||e.disabled)return false;
    const hit=document.elementFromPoint(x,y);return hit&&!e.contains(hit);
   }).map(name);
   const install=document.querySelector('body.hc-page .hannun-pwa-install,body.analysis-page .hannun-pwa-install');
   return {scrollWidth:document.documentElement.scrollWidth,viewport:innerWidth,overflow:over,choices:checks,heading:document.querySelector('h1')?.textContent?.trim(),navigationOverlap:overlap(nav,brand)||overlap(nav,account)||overlap(nav,document.querySelector('.care-type-header')),blockedControls,installationInFlow:!install||getComputedStyle(install).position==='static',bodyTextLength:document.body.innerText.length,brokenImages:[...document.images].filter(e=>visible(e)&&e.complete&&e.naturalWidth===0).length};
  });
  result.errors=errors;
  result.issues=[];
  if(result.http!==200)result.issues.push('http');
  if(result.metrics.scrollWidth>width+2)result.issues.push('page-overflow');
  if(result.metrics.choices.some(c=>c.width>28||c.height>28))result.issues.push('oversized-choice');
  if(result.metrics.navigationOverlap)result.issues.push('navigation-overlap');
  if(result.metrics.blockedControls.length)result.issues.push('blocked-control');
  if(!result.metrics.installationInFlow)result.issues.push('floating-form-installation');
  if(errors.length)result.issues.push('page-error');
  if(result.metrics.bodyTextLength<60)result.issues.push('empty-page');
  if(result.metrics.brokenImages)result.issues.push('broken-image');
  if([390,1440].includes(width)||result.issues.length||process.env.AUDIT_SCREENSHOTS==='all'){result.screenshot=`${c.name}-${width}.png`;await page.screenshot({path:out+'/'+result.screenshot,fullPage:true,animations:'disabled',timeout:15000});}
 }catch(e){result.issues=['audit-error'];result.error=String(e.message).slice(0,1600);result.screenshot=`${c.name}-${width}-error.png`;await page.screenshot({path:out+'/'+result.screenshot,fullPage:true,timeout:15000}).catch(()=>{});}
 results.push(result);
 console.log(JSON.stringify({name:c.name,width,issues:result.issues,...(result.error?{error:result.error}:{})}));
 await context.close();
 await writeFile(out+'/report.json',JSON.stringify(results,null,2));
}
try{for(const width of widths)for(let i=0;i<selected.length;i+=2)await Promise.all(selected.slice(i,i+2).map(c=>run(c,width)));}
finally{await browser.close();}
console.log(JSON.stringify({report:out+'/report.json',cases:results.length,issues:results.filter(r=>r.issues.length).length}));
process.exitCode=results.some(r=>r.issues.length)?1:0;
/** SOFTM-LAYOUT-AUDIT END */
