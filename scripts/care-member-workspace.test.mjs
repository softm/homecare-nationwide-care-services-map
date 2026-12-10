/** SOFTM-MEMBERS 날짜:20261120 : 계정 교체·자료 보존·단일 기관 비교·세션 응답 경쟁 검증 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as workspace from '../care-workspace.mjs';
import { mapTabUrl,synchronizeWorkspace } from '../care-shell.mjs';
import {memberInstitutionId} from '../institution-content.js';
// SOFTM-MAP-TAB-TYPE 날짜:20261129 : 지도 탭의 임의 기본값이 첫 유형 선택이나 재방문 선택 복원을 가로막지 않는지 검증
test('지도 찾기 탭은 유효한 명시적 유형만 전달한다', () => {
 for (const type of [null, '', 'unknown']) assert.equal(mapTabUrl(type), 'index.html');
 for (const type of workspace.TYPES) assert.equal(mapTabUrl(type), `index.html?type=${type}`);
 for(const mode of ['list','map'])assert.equal(mapTabUrl('daycare',mode),`index.html?type=daycare&mode=${mode}`);
});
test('공통 메뉴는 지도 찾기 다음에 담은 기관과 맞춤 찾기를 표시한다',()=>{
 const shell=readFileSync(new URL('../care-shell.mjs',import.meta.url),'utf8');
 const map=shell.indexOf("['map',mapTabUrl(type),'시설찾기']");
 const saved=shell.indexOf("['saved',`care-saved.html?type=${encodeURIComponent(type||'daycare')}&mode=list`,'담은기관']");
 const match=shell.indexOf("['match',`care-analysis.html?type=${encodeURIComponent(type||'daycare')}`,'맞춤찾기']");
 const records=shell.indexOf("['records','care-records.html','상담기록']");
 assert.ok(map>=0&&map<saved&&saved<match&&match<records);
}); // SOFTM-NAV-ORDER 날짜:20261206 : 담은 기관을 맞춤 찾기보다 먼저 표시
const reset=()=>{const data=new Map();globalThis.sessionStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k),key:i=>[...data.keys()][i],get length(){return data.size;}};return data;};
test('새 기기에서 합쳐 저장해도 서버 조건을 잃지 않고 빈 저장본을 불러오면 이전 지도 조건도 해제한다',()=>{const data=reset();workspace.saveConditions({type:'daycare',preferences:['evaluation-ab']});const remote=workspace.snapshot();workspace.clearWorkspace();assert.deepEqual(workspace.mergeSnapshots(remote,workspace.snapshot()).conditions,remote.conditions);workspace.saveConditions({type:'facility',preferences:['photos']});workspace.applySnapshot({...remote,conditions:null});assert.equal(workspace.conditions(),null);assert.equal(data.has('careMatch:v1'),false);});
test('기존 지도 키를 사용하고 담은 후보는 유지하면서 비교 선택만 3곳으로 제한한다',()=>{reset();workspace.setBasket('daycare',['1','2','3','4']);for(const id of ['1','2','3'])workspace.toggleActive('daycare',id);assert.throws(()=>workspace.toggleActive('daycare','4'),/3곳/);assert.equal(workspace.basketIds('daycare').length,4);workspace.setBasket('daycare',['2','3','4']);assert.deepEqual(workspace.activeIds('daycare'),['2','3']);});
test('삭제한 기관은 서버의 이전 저장본을 다시 병합하고 적용해도 살아나지 않는다',()=>{const data=reset();workspace.setBasket('daycare',['1','2']);workspace.setBasket('daycare',['1']);assert.deepEqual(JSON.parse(data.get('careCompareRemoved:v1:daycare')),['2']);const remote={...workspace.snapshot(),baskets:{daycare:['1','2']},activeCompare:{daycare:['2']}};const merged=workspace.mergeSnapshots(remote,workspace.snapshot());assert.deepEqual(merged.baskets.daycare,['1']);assert.deepEqual(merged.activeCompare.daycare,[]);workspace.applySnapshot(merged);assert.deepEqual(workspace.basketIds('daycare'),['1']);workspace.setBasket('daycare',['1','2']);assert.deepEqual(workspace.basketIds('daycare'),['1','2']);assert.deepEqual(JSON.parse(data.get('careCompareRemoved:v1:daycare')),[]);});
test('상담을 다시 열어도 답변·최근 수정 시각을 바꾸지 않고 기관 초안은 계정 전환 시 삭제한다',()=>{const data=reset();const row={i:'1',n:'기관'};const record=workspace.ensureRecord('daycare',row);record.questions[0].answer='답변';record.updatedAt=123;workspace.write('careMemberRecords:v1',[record]);assert.equal(workspace.ensureRecord('daycare',row).updatedAt,123);assert.equal(workspace.records()[0].questions[0].answer,'답변');workspace.switchOwner('a');workspace.write('careInstitutionDraft:a',{businessNumber:'개인 자료'});workspace.switchOwner('b');assert.equal(data.has('careInstitutionDraft:a'),false);assert.deepEqual(workspace.records(),[]);});
test('가족 공유용 기관 기록은 공공 비교지표만 만들고 주소·거리·예상비용은 복제하지 않는다',()=>{reset();const row={i:'1',n:'기관',a:'비공개 주소',g:'A',ey:2024,z:49,rn:1,na:2,cw:9,d:'2019-10-21',distance:1.4,estimatedCost:190000};const record=workspace.ensureRecord('daycare',row,[],{sourceDate:'2026-09-30'});assert.deepEqual(record.comparison,{grade:'A',evaluationYear:2024,capacity:49,nursing:3,caregivers:9,designatedDate:'2019-10-21',sourceDate:'2026-09-30'});assert.equal(record.comparison.address,undefined);assert.equal(record.comparison.distance,undefined);assert.equal(record.comparison.estimatedCost,undefined);const missing=workspace.publicComparison({i:'2',n:'미확인',staffMissing:true,cw:0});assert.equal(missing.nursing,null);assert.equal(missing.caregivers,null);});
test('단일 기관 상세는 비교할 다른 기관 없이 실제 평가 지표를 표시한다',()=>{const context=vm.createContext({});vm.runInContext(readFileSync(new URL('../care-comparison-workspace.js',import.meta.url),'utf8'),context);const row={i:'1',n:'기관',g:'A',ey:2024};const single=context.CareComparisonWorkspace.render({rows:[row],single:true});assert.match(single,/2024년/);assert.match(single,/공공 평가/);assert.doesNotMatch(single,/시설을 2곳 이상/);assert.match(context.CareComparisonWorkspace.render({rows:[row]}),/시설을 2곳 이상/);});
test('병원 원문 식별자는 서버와 동일한 출처 포함 키가 되고 공단 번호는 그대로 유지한다',()=>{assert.equal(memberInstitutionId('24215000294','daycare'),'24215000294');const raw='병원+/=identifier';assert.equal(memberInstitutionId(raw,'nursing-hospital'),'hira:'+Buffer.from(raw).toString('base64url'));assert.equal(memberInstitutionId(raw,'daycare'),'');});
test('중복 세션 조회를 하나로 합치고 늦은 401 응답이 새 로그인을 지우지 않는다',async t=>{const original=globalThis.fetch; t.after(()=>globalThis.fetch=original);let finish,calls=0;globalThis.fetch=()=>{calls++;return new Promise(resolve=>finish=resolve)};const m=await import('../care-member-api.mjs');const first=m.refreshSession(),second=m.refreshSession();assert.equal(first,second);assert.equal(calls,1);const signedIn={user:{id:'new-user'},csrf:'new-csrf'};m.acceptSession(signedIn);finish(Response.json({error:{message:'만료'}},{status:401}));assert.deepEqual(await first,signedIn);assert.deepEqual(m.currentSession(),signedIn);});
test('로그인 전 담은 기관은 첫 로그인에 병합하고 이후 담기·해제는 계정에 자동 반영한다',async t=>{
 const original=globalThis.fetch;t.after(()=>globalThis.fetch=original);reset();workspace.setBasket('daycare',['local']);
 let remote={v:1,baskets:{daycare:['remote']},activeCompare:{},conditions:null,consultations:[]},revision=2,lastSaved=null;
 globalThis.fetch=async(url,options={})=>{const request=new URL(url);if(request.pathname!=='/api/me/workspace')throw new Error(`unexpected request ${request.pathname}`);if((options.method||'GET')==='GET')return Response.json({data:{workspace:remote,revision}});assert.equal(new Headers(options.headers).get('If-Match'),String(revision));lastSaved=JSON.parse(options.body);remote=lastSaved;revision++;return Response.json({data:{revision}});};
 const member=await import('../care-member-api.mjs');member.acceptSession({user:{id:'auto-save-user',onboarding:'complete'},csrf:'csrf'});await synchronizeWorkspace();assert.deepEqual(lastSaved.baskets.daycare,['remote','local']);
 workspace.setBasket('daycare',['local']);await synchronizeWorkspace();assert.deepEqual(lastSaved.baskets.daycare,['local']);member.acceptSession(null);
});

/** SOFTM-MEMBER-TABS START 날짜:20261205 : 보호자 SNS와 기관 아이디 인증의 탭 경계를 고정 */
test('보호자는 SNS 기본 탭을 쓰고 기관회원은 아이디 가입·복구 탭을 사용한다',()=>{
 const source=readFileSync(new URL('../care-account.mjs',import.meta.url),'utf8');
 const html=readFileSync(new URL('../care-account.html',import.meta.url),'utf8');
 const css=readFileSync(new URL('../care-service.css',import.meta.url),'utf8');
 assert.match(source,/\[\['google','Google','G'\],\['kakao','카카오','●'\],\['naver','네이버','N'\]\]/);
 assert.match(source,/role="tablist" aria-label="회원 유형 선택"/);
 assert.match(source,/data-member-tab="personal"/);
 assert.match(source,/data-member-tab="institution"/);
 assert.match(source,/params\.get\('kind'\)==='institution'/);
 assert.match(source,/api\('\/api\/auth\/providers'\)/);
 assert.match(source,/input type="hidden" name="kind" value="institution"/);
 assert.doesNotMatch(source,/name="kind" value="personal"/);
 assert.match(source,/user\.kind==='institution'&&user\.username/);
 assert.match(html,/care-account\.mjs\?v=20261206-android-auth1/);
 const memberApi=readFileSync(new URL('../care-member-api.mjs',import.meta.url),'utf8');
 assert.match(memberApi,/site:'homecare'/);
 assert.match(memberApi,/\/api\/connect\/exchange/);
 assert.match(memberApi,/\/api\/auth\/common/);
 assert.match(memberApi,/navigator\.userAgent\.includes\('AdMobNative\/1'\)/);
 assert.match(memberApi,/transport:'android'/);
 assert.match(memberApi,/careNativeAuth:v1/);
 assert.match(memberApi,/resumeNativeSocial/);
 assert.match(source,/resumeNativeSocial\(\)\|\|await refreshSession\(\)/);
 assert.match(html,/care-service\.css\?v=20261211-nav-always1/);
 assert.match(css,/SOFTM-MEMBER-TABS START 날짜:20261205/);
});
/** SOFTM-ACCOUNT-SPLIT END */

/** SOFTM-PUBLIC-FIRST START 날짜:20261126 : 회원 API 응답이 늦어도 공개 기관 화면 렌더링을 기다리지 않는지 정적 검증 */
test('공개 기관 화면은 회원 세션을 기다리지 않고 먼저 렌더링한다',()=>{
 const source=readFileSync(new URL('../care-pages.mjs',import.meta.url),'utf8');
 assert.match(source,/const publicRender=render\(\);void refreshSession\(\)\.catch\(\(\)=>\{\}\);await publicRender/);
 assert.doesNotMatch(source,/await refreshSession\(\)/);
});
test('담은 기관 화면은 별도 계정 저장 버튼을 요구하지 않는다',()=>{
 const source=readFileSync(new URL('../care-pages.mjs',import.meta.url),'utf8');
 const html=readFileSync(new URL('../care-facility.html',import.meta.url),'utf8');
 assert.doesNotMatch(source,/function heading[^\n]+data-storage-open/);
 assert.match(html,/care-pages\.mjs\?v=20261211-photo-click1/);
});
test('단일 기관 상세 헤더는 로고 옆에 이전 화면 복귀 버튼을 제공한다',()=>{
 const shell=readFileSync(new URL('../care-shell.mjs',import.meta.url),'utf8');
 const pages=readFileSync(new URL('../care-pages.mjs',import.meta.url),'utf8');
 const html=readFileSync(new URL('../care-facility.html',import.meta.url),'utf8');
 const css=readFileSync(new URL('../care-service.css',import.meta.url),'utf8');
 assert.match(shell,/file==='care-facility\.html'\?[\s\S]*?class="hc-detail-back"[\s\S]*?aria-label="이전 화면으로 돌아가기"/);
 assert.match(shell,/document\.referrer[\s\S]*?new URL\(document\.referrer\)\.origin!==location\.origin[\s\S]*?history\.back\(\)/);
 assert.match(shell,/href="\$\{mapTabUrl\(type\)\}"/);
 assert.match(css,/\.hc-header-brand-group\{[^}]*display:flex[^}]*align-items:center/);
 assert.match(css,/\.hc-detail-back\{[^}]*width:40px[^}]*height:40px[^}]*border-radius:50%/);
 assert.match(html,/care-service\.css\?v=20261211-nav-always1/);
 assert.match(pages,/\.\/care-shell\.mjs\?v=20261211-search-state1/);
});
/** SOFTM-PUBLIC-FIRST END */

/** SOFTM-DETAIL-VIEW-MODE START 날짜:20261202 : 독립 상세가 기존 정보와 공단 사진을 토글하고 사진 직접 링크를 복원 */
if(false){ // 이전 정보·사진 2분할 상세 회귀검사는 7개 묶음 탭 상세로 대체됨.
test('전체 기관 상세는 정보·사진 보기를 전환하고 사진 주소로 직접 열 수 있다',()=>{
 const source=readFileSync(new URL('../care-pages.mjs',import.meta.url),'utf8');
 const html=readFileSync(new URL('../care-facility.html',import.meta.url),'utf8');
 const css=readFileSync(new URL('../care-service.css',import.meta.url),'utf8');
 assert.match(source,/data-facility-view="info"/);
 assert.match(source,/data-facility-view="photos"/);
 assert.match(source,/data-facility-panel="photos"/);
 assert.match(source,/globalThis\.NhisStaticData\.photos\(row\.i\)/);
 assert.match(source,/url\.searchParams\.set\('view','photos'\)/);
 assert.match(source,/const selected=view==='photos'/);
 assert.match(source,/if\(replace\)document\.querySelector\('\.hc-detail-view-toggle'\)\?\.scrollIntoView/);
 assert.match(source,/setFacilityView\(row,new URLSearchParams\(location\.search\)\.get\('view'\),\{replace:false\}\)/);
 assert.match(source,/const manifest=await CareData\.manifest\(\),isNhis=manifest\[type\]\.source==='nhis'/);
 assert.doesNotMatch(source,/지도와 상세 공개정보/);
 assert.match(html,/nhis-static-data\.js\?v=20261205-evaluation-history1/);
 assert.match(html,/photo-viewer\.js\?v=20261211-error-report1/);
 assert.match(html,/care-pages\.mjs\?v=20261211-photo-click1/);
 assert.match(html,/care-service\.css\?v=20261205-facility-badges-inside1/); // SOFTM-FACILITY-BADGES-IN-COMMON 날짜:20261205 : 유형·특성 뱃지의 기본정보 카드 내부 배치 캐시 버전 검증
 assert.match(css,/SOFTM-DETAIL-VIEW-MODE START 날짜:20261202/);
 assert.match(css,/\.hc-facility-photo:first-child\{grid-column:span 2;grid-row:span 2\}/);
});
/** SOFTM-DETAIL-VIEW-MODE END */

/** SOFTM-DETAIL-COMMON-SUMMARY START 날짜:20261204 : 정보·사진 보기가 같은 핵심 기관정보를 유지하고 정보 본문은 중복 지표를 제외 */
test('기관 기본정보는 정보·사진 패널 밖에 한 번만 표시한다',()=>{
 const source=readFileSync(new URL('../care-pages.mjs',import.meta.url),'utf8');
 const comparison=readFileSync(new URL('../care-comparison-workspace.js',import.meta.url),'utf8');
 const html=readFileSync(new URL('../care-facility.html',import.meta.url),'utf8');
 const css=readFileSync(new URL('../care-service.css',import.meta.url),'utf8');
 const renderStart=source.indexOf('content.innerHTML=`${facilityCommonSummary(row');
 const summaryIndex=source.indexOf('facilityCommonSummary(row',renderStart);
 const toggleIndex=source.indexOf('hc-detail-view-toggle',renderStart);
 const infoPanelIndex=source.indexOf('data-facility-panel="info"');
 const photoPanelIndex=source.indexOf('data-facility-panel="photos"');
 assert.ok(renderStart>=0&&summaryIndex<toggleIndex&&toggleIndex<infoPanelIndex&&toggleIndex<photoPanelIndex);
 assert.match(source,/facilityCommonMetricKeys=new Set\(\['evaluation','capacity','nursing','caregiver','designated'\]\)/);
 assert.match(comparison,/const omittedMetrics = new Set/);
 assert.match(comparison,/metricsFor\(type, source\)\.filter\(metric => !omittedMetrics\.has\(metric\.key\)\)/);
 assert.doesNotMatch(source,/single:true,type,source:manifest\[type\]\.source/);
 assert.match(html,/care-service\.css\?v=20261205-facility-badges-inside1/);
 assert.match(html,/care-pages\.mjs\?v=20261211-photo-click1/);
 const commonSummary=source.slice(source.indexOf('function facilityCommonSummary'),source.indexOf('/** SOFTM-DETAIL-COMMON-SUMMARY END'));
 assert.doesNotMatch(commonSummary,/hc-kicker/);
 assert.match(commonSummary,/hc-facility-common-head"><div class="hc-facility-badge-slot" data-facility-badges><\/div><span class="hc-facility-code">기관기호/);
 assert.match(css,/\.hc-facility-common-head\{[^}]*justify-content:space-between/);
 assert.match(css,/\.hc-facility-common-head \.hc-facility-badges\{margin-top:0\}/);
 assert.doesNotMatch(css,/\.hc-facility-common-head \.hc-kicker/);
 assert.match(source,/data-facility-common-evaluation/);
 assert.match(source,/data-facility-evaluation-score/);
 assert.match(source,/data-facility-evaluation-toggle/);
 assert.match(source,/aria-controls="facilityEvaluationDetails"/);
 assert.match(source,/data-facility-evaluation-panel/);
 assert.match(source,/function bindFacilityEvaluationDisclosure\(scope=content\)/);
 assert.match(source,/function mountFacilityEvaluationDetails\(host,row,payload\)/);
 assert.match(source,/updateFacilityCommonEvaluation\(host,evaluation,row\)/);
 assert.match(source,/const apply=evaluation=>\{detail\.innerHTML=evaluationDetailHtml\(evaluation,row\);updateFacilityCommonEvaluation/);
 assert.match(source,/rawScore=hasEvaluation\?current\.score:row\.es/);
 assert.doesNotMatch(source,/current\.score\?\?row\.es/);
 assert.match(css,/\.hc-facility-common-evaluation dd/);
 assert.match(css,/\.hc-facility-evaluation-toggle/);
 assert.match(css,/button\.hc-facility-evaluation-toggle\{[^}]*border:1px solid #83c9b8[^}]*background:#eff9f5/);
 assert.match(css,/button\.hc-facility-evaluation-toggle\[aria-expanded=true\]\{[^}]*background:#08745b[^}]*color:#fff/);
 assert.match(css,/\.hc-facility-common-evaluation-panel/);
 assert.match(css,/@media\(max-width:760px\)[^\n]*\.hc-facility-common-grid dd span\{display:inline\}/);
 assert.match(css,/SOFTM-DETAIL-COMMON-SUMMARY START 날짜:20261204/);
});
/** SOFTM-DETAIL-COMMON-SUMMARY END */

/** SOFTM-FULL-DETAIL-INFO START 날짜:20261205 : 독립 상세가 비교표보다 기관 상세정보를 먼저 표시하고 미확인 질문을 압축 */
test('전체 상세는 공단 상세정보를 항목별로 표시하고 방문 확인을 별도 영역으로 분리한다',()=>{
 const source=readFileSync(new URL('../care-pages.mjs',import.meta.url),'utf8');
 const css=readFileSync(new URL('../care-service.css',import.meta.url),'utf8');
 assert.match(source,/globalThis\.NhisStaticData\.detail\(row\.i/);
 for(const text of ['기관 상세정보','연락·운영·방문','정원·현원','평가','인력','시설','비급여','프로그램','방문·상담 전 확인','공개자료만으로 확정할 수 없는 내용'])assert.match(source,new RegExp(text));
 for(const id of ['contact','capacity','staff','facility','fees','programs'])assert.match(source,new RegExp(`href="#facility-detail-${id}"`));
 assert.doesNotMatch(source,/href="#facility-detail-evaluation"/);
 assert.doesNotMatch(source,/detailSection\('evaluation'/);
 assert.match(source,/data-cost-index="0"/);
 assert.doesNotMatch(source,/선택하기 전에 확인할 근거/);
 assert.match(css,/SOFTM-FULL-DETAIL-INFO START 날짜:20261205/);
 assert.match(css,/\.hc-facility-info-layout/);
});
/** SOFTM-FULL-DETAIL-INFO END */

/** SOFTM-MOBILE-DETAIL-DENSITY START 날짜:20261205 : 모바일 상세에서 중복 제목을 제거하고 짧은 정보를 조밀하게 재배치 */
test('모바일 기관 상세는 중복 기본정보 제목 없이 핵심 정보와 프로그램을 압축 배치한다',()=>{
 const source=readFileSync(new URL('../care-pages.mjs',import.meta.url),'utf8');
 const html=readFileSync(new URL('../care-facility.html',import.meta.url),'utf8');
 const css=readFileSync(new URL('../care-service.css',import.meta.url),'utf8');
 assert.match(source,/class="hc-facility-common" aria-label="핵심 공개정보"/);
 assert.doesNotMatch(source,/id="facilityCommonTitle"/);
 assert.match(source,/hc-facility-page-nav/);
 assert.match(source,/hc-facility-source-card/);
 assert.match(css,/SOFTM-MOBILE-DETAIL-DENSITY START 날짜:20261205/);
 assert.match(css,/\.hc-facility-programs\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(css,/\.hc-facility-detail-metrics\{display:flex;flex-wrap:wrap/);
 assert.match(html,/care-service\.css\?v=20261205-facility-badges-inside1/);
 assert.match(html,/care-pages\.mjs\?v=20261211-photo-click1/);
});
/** SOFTM-MOBILE-DETAIL-DENSITY END */

/** SOFTM-EXPECTED-VACANCY START 날짜:20261205 : 남녀 현원을 모두 합산하고 실제 이용 가능 여부와 구분하는지 검사 */
test('전체 상세는 공단 정원과 남녀 현원이 모두 있을 때만 공석을 표시한다',()=>{
 const source=readFileSync(new URL('../care-pages.mjs',import.meta.url),'utf8');
 const index=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const html=readFileSync(new URL('../care-facility.html',import.meta.url),'utf8');
 const css=readFileSync(new URL('../care-service.css',import.meta.url),'utf8');
 assert.match(source,/function expectedVacancy\(capacity\)/);
 assert.match(source,/values\.some\(value=>!detailKnown\(value\)\)/);
 assert.match(source,/male\+female/);
 assert.match(source,/Math\.max\(0,total-current\)/);
 assert.match(source,/공단 공개자료 기준 · 정원/);
 assert.match(source,/className=''/);
 assert.match(source,/\['공석',`\$\{vacancy\.value\.toLocaleString\(\)\}명`/);
 assert.ok(source.indexOf("['공개 정원'")<source.indexOf("['현재 이용인원'")&&source.indexOf("['현재 이용인원'")<source.indexOf('...(vacancyMetric?[vacancyMetric]:[])'),'공석은 공개 정원의 다음 줄에 배치');
 assert.doesNotMatch(source,/<div class="hc-facility-vacancy" role="status">/);
 assert.match(source,/data-facility-common-vacancy/);
 assert.match(source,/facilityVacancyMetric\(null\)/);
 assert.match(source,/updateFacilityCommonVacancy\(host,expectedVacancy\(payload\?\.document\?\.capacity\|\|\{\}\)\)/);
 assert.match(source,/정원 \$\{vacancy\.total\.toLocaleString\(\)\}명 − 현원 \$\{vacancy\.current\.toLocaleString\(\)\}명 · 기관 확인 필요/);
 assert.match(source,/실제 이용 가능 여부와 대기 순서는 기관에 확인/);
 assert.match(index,/\['대기',v\.reserved/);
 assert.match(index,/\['공석'/);
 assert.doesNotMatch(index,/\['예약',v\.reserved/);
 assert.match(html,/care-pages\.mjs\?v=20261211-photo-click1/);
 assert.match(css,/\.hc-facility-common-vacancy\[data-known=true\] dd/);
 assert.match(css,/\.hc-facility-detail-metrics>div\.hc-facility-vacancy\{border-color:#b9ddcf;background:#edf8f3\}/);
 assert.doesNotMatch(css,/\.hc-facility-vacancy\{display:grid;grid-template-columns:minmax\(0,1fr\) auto/);
 assert.match(css,/SOFTM-EXPECTED-VACANCY START 날짜:20261205/);
});
/** SOFTM-EXPECTED-VACANCY END */

/** SOFTM-FACILITY-DETAIL-MAP START 날짜:20261205 : 전체 상세 위치 영역의 네이버 지도·기관 마커·외부 지도 대체 경로 검증 */
test('전체 상세의 위치 영역은 네이버 지도와 기관 마커를 직접 표시한다',()=>{
 const source=readFileSync(new URL('../care-pages.mjs',import.meta.url),'utf8');
 const mapSource=readFileSync(new URL('../care-facility-map.js',import.meta.url),'utf8');
 const html=readFileSync(new URL('../care-facility.html',import.meta.url),'utf8');
 const css=readFileSync(new URL('../care-service.css',import.meta.url),'utf8');
 assert.match(source,/data-facility-map/);
 assert.match(source,/CareFacilityMap\?\.mount\(\{host:document\.querySelector\('\[data-facility-map\]'\),row,type,mapUrl:mapBrowseUrl\(type,row\)\}\)/);
 assert.match(source,/전체 지도에서 이 기관 보기/);
 assert.match(source,/mapBrowseUrl\(type,row\)/);
 assert.match(source,/care-photos-common\.js\?v=20261205-detail-map-browse2/);
 assert.match(html,/care-decision-summary\.js\?v=20261206-remaining-slots1/);
 assert.match(html,/care-facility-map\.js\?v=20261205-detail-map-link1/);
 assert.match(html,/care-pages\.mjs\?v=20261211-photo-click1/);
 assert.match(mapSource,/ncpKeyId=etfcybk8vf&submodules=geocoder/);
 assert.match(mapSource,/new root\.naver\.maps\.Map/);
 assert.match(mapSource,/new root\.naver\.maps\.Marker/);
 assert.match(mapSource,/root\.naver\.maps\.Event\?\.addListener/);
 assert.match(mapSource,/root\.location\.href = mapUrl/);
 assert.match(mapSource,/CareDecisionSummary\?\.markerLines/);
 assert.match(mapSource,/care-named-marker/);
 assert.match(mapSource,/map-marker grade-\$\{grade\}/);
 assert.match(css,/\.hc-facility-map-canvas\{[^}]*height:360px/);
 assert.match(css,/\.hc-facility-map-standard-marker/);
 assert.match(css,/\.map-marker\.grade-A\{background:#2577da\}/);
 assert.match(css,/\.map-marker\.grade-B\{background:#11a46c\}/);
});
/** SOFTM-FACILITY-DETAIL-MAP END */
}

/** SOFTM-DETAIL-FAMILY START 날짜:20261205 : 가족 선택 중심 7개 탭·급여전환·사진 점진표시 검증 */
test('기관 상세는 가족 선택 중심 7개 묶음 탭과 고정 행동을 제공한다',()=>{
 const source=readFileSync(new URL('../care-pages.mjs',import.meta.url),'utf8');
 const html=readFileSync(new URL('../care-facility.html',import.meta.url),'utf8');
 const css=readFileSync(new URL('../care-service.css',import.meta.url),'utf8');
 for(const label of ['요약','이용/인력','시설','프로그램/비용','위치','공단자료','사진'])assert.match(source,new RegExp(`'${label}'`));
 assert.match(source,/async function facilityFamily\(\)/);
 assert.match(source,/id="facility-top" class="hc-family-hero"/);
 assert.match(source,/requested==='top'\?document\.getElementById\('facility-top'\)/);
 assert.match(source,/data-decision-vacancy>공개자료 미확인/);
 assert.match(source,/data-decision-cost>내 조건으로 계산하기/);
 assert.match(source,/data-fixed-phone[\s\S]*?>전화</);
 assert.match(source,/>길찾기</);
 assert.match(source,/data-fixed-compare/);
 assert.match(source,/class="hc-family-share-icon"[^>]*data-share-facility[^>]*aria-label=/);
 assert.doesNotMatch(source,/hc-family-service-single/);
 const familySource=source.slice(source.indexOf('async function facilityFamily()'),source.indexOf('/** SOFTM-DETAIL-FAMILY END'));
 assert.doesNotMatch(familySource,/id="saveFacility"/);
 assert.match(source,/mountPublicProfile/);
 assert.match(source,/function applyInstitutionFreshness/);
 assert.match(source,/id="facility-summary-content" class="hc-family-section hc-family-summary"/);
 assert.match(source,/data-institution-summary hidden/);
 assert.match(source,/function syncInstitutionSummary\(section,profileHost,factsHost\)/);
 assert.match(source,/profileHost\?\.dataset\.profileActive==='true'/);
 assert.match(source,/\.sf-item \[data-state="fresh"\],\.sf-item \[data-state="stale"\]/);
 assert.match(source,/addEventListener\('care:facts-loaded',syncSummary\)/);
 assert.match(html,/care-pages\.mjs\?v=20261211-photo-click1/);
 assert.match(source,/label==='기관 확인 가능 인원'&&ageDays>7/);
 assert.match(source,/\['운영시간','교통·방문 안내'\]\.includes\(label\)&&ageDays>90/);
 assert.match(html,/institution-content\.css\?v=20261205-detail-family1/);
 assert.match(css,/\.hc-family-tabs\{position:sticky/);
 assert.match(css,/\.hc-family-action-dock\{position:fixed/);
 assert.match(css,/\.hc-family-share-icon\{display:grid/);
 assert.match(css,/\.hc-family-hero-track\{[^}]*touch-action:pan-y/);
 assert.match(css,/\.hc-family-detail\{[^}]*grid-template-columns:minmax\(0,1fr\)[^}]*min-width:0/);
 assert.match(css,/\.hc-family-hero\{[^}]*min-width:0/);
 assert.match(css,/\.hc-family-hero#facility-top\{scroll-margin-top:72px\}/);
 assert.match(css,/\.hc-family-hero\.is-controls-dimmed[^}]*opacity:\.24/);
});

test('기관 상세는 선택 급여자료와 전체 사진을 제한 없이 점진 표시한다',()=>{
 const source=readFileSync(new URL('../care-pages.mjs',import.meta.url),'utf8');
 assert.match(source,/FACILITY_HERO_PHOTO_LIMIT=5,FACILITY_PHOTO_BATCH=20/);
 assert.match(source,/document\.serviceDetails\?\.\[serviceCode\]/);
 assert.match(source,/sections\.capacity\?\?document\.capacity/);
 assert.match(source,/NhisStaticData\.detail\(row\.i,serviceCode\)/);
 assert.match(source,/CareFacilityState\?\.detailUrl\(\{base:location\.href,type,id:row\.i,service:serviceSelect\.value,section:'summary-content'\}\)/);
 assert.match(source,/const append=\(\)=>/);
 assert.match(source,/shown>=photos\.length/);
 assert.match(source,/track\.addEventListener\('pointerdown'/);
 assert.match(source,/track\.addEventListener\('pointermove'/);
 assert.match(source,/draggable="false"/);
 assert.match(source,/hero\.classList\.add\('is-controls-dimmed'\)/);
 assert.match(source,/event\.key==='ArrowLeft'/);
 assert.doesNotMatch(source,/photos\.slice\(0,10\)/);
});
/** SOFTM-DETAIL-FAMILY END */

/** SOFTM-EVALUATION-HISTORY START 날짜:20261205 : 전체 상세의 평가회차 선택과 2025년 개편 영역 연결을 기본 검사 */
test('전체 상세는 선택 기관의 평가 묶음만 읽고 연도별 세부 점수를 전환한다',()=>{
 const source=readFileSync(new URL('../care-pages.mjs',import.meta.url),'utf8');
 const loader=readFileSync(new URL('../nhis-static-data.js',import.meta.url),'utf8');
 const css=readFileSync(new URL('../care-service.css',import.meta.url),'utf8');
 assert.match(loader,/evaluation-history\/\$\{key\.slice\(0,2\)\}\.json\.gz/);
 assert.match(source,/globalThis\.NhisStaticData\.evaluations\(row\.i\)/);
 assert.match(source,/data-evaluation-select/);
 assert.match(source,/mountFacilityEvaluationDetails\(host,row,payload\)/);
 assert.match(source,/id="facilityEvaluationDetails"/);
 assert.match(source,/const revised=evaluation\.criteriaVersion==='2025',domainItems=/);
 assert.doesNotMatch(source,/criteriaVersion==='2025'\|\|Number\(evaluation\.year\)>=2025/);
 assert.doesNotMatch(source,/evaluation\.score\?\?row\.es/);
 assert.doesNotMatch(source,/evaluation\.date\|\|row\.ed/);
 assert.match(source,/const detailNumber=value=>detailKnown\(value\)&&Number\.isFinite/);
 for(const field of ['operation2025','respect2025','service2025','result2025'])assert.match(source,new RegExp(field));
 assert.match(source,/2025년 정기평가부터 평가영역이 5개에서 4개로 변경/);
 assert.match(css,/\.hc-evaluation-history-control select/);
});
/** SOFTM-EVALUATION-HISTORY END */

/** SOFTM-RECIPIENT-RETURN START 날짜:20261121 : 대상자 입력 복귀를 허용해도 외부 주소·임의 해시를 허용하지 않는지 확인 */
test('대상자 입력 복귀 위치만 보존하고 외부 로그인 복귀 주소를 차단한다',async t=>{
 const previous=globalThis.location;t.after(()=>{if(previous===undefined)delete globalThis.location;else globalThis.location=previous;});
 globalThis.location={href:'https://dolbomhannun.kr/care-account.html',origin:'https://dolbomhannun.kr'};
 const {safeReturn}=await import('../care-member-api.mjs');
 assert.equal(safeReturn('care-account.html#careRecipient'),'/care-account.html#careRecipient');
 assert.equal(safeReturn('care-account.html#unrecognized'),'/care-account.html');
 assert.equal(safeReturn('care-share.html#private-fragment'),'/care-share.html');
 for(const url of ['https://example.invalid/care-account.html#careRecipient','//example.invalid/care-account.html','javascript:alert(1)'])assert.equal(safeReturn(url),'care-account.html');
});
/** SOFTM-RECIPIENT-RETURN END */

test('saved flags preserve creation and removal history across snapshots',()=>{
 reset();workspace.setBasket('daycare',['a']);const created=workspace.savedStates('daycare')[0].createdAt;
 workspace.toggleActive('daycare','a');const selected=workspace.snapshot();
 workspace.toggleActive('daycare','a');const deselected=workspace.snapshot();
 assert.deepEqual(workspace.mergeSnapshots(selected,deselected).activeCompare.daycare,[]);
 workspace.setBasket('daycare',[]);const removed=workspace.snapshot();
 reset();workspace.applySnapshot(removed);
 assert.deepEqual(workspace.mergeSnapshots(selected,workspace.snapshot()).baskets.daycare,[]);
 workspace.setBasket('daycare',['a']);const row=workspace.savedStates('daycare')[0];
 assert.equal(row.createdAt,created);assert.equal(row.isSaved,true);assert.equal(row.isCompare,false);
});
test('legacy arrays migrate without invented creation dates',()=>{
 reset();workspace.applySnapshot({v:1,baskets:{daycare:['a','b']},activeCompare:{daycare:['b']},consultations:[]});
 assert.deepEqual(workspace.savedStates('daycare'),[
 {institutionId:'a',isSaved:true,isCompare:false,createdAt:null,updatedAt:null},
 {institutionId:'b',isSaved:true,isCompare:true,createdAt:null,updatedAt:null}]);
});

test('legacy map writes update flags and preserve removal on sync',()=>{
 const data=reset();workspace.snapshot();
 data.set('careCompare:v1:daycare',JSON.stringify(['map-id']));
 let row=workspace.savedStates('daycare')[0];assert.equal(row.isSaved,true);assert.ok(row.createdAt>0);
 data.set('careCompareActive:v1:daycare',JSON.stringify(['map-id']));
 const selected=workspace.snapshot();assert.equal(selected.savedStates.daycare[0].isCompare,true);
 data.set('careCompare:v1:daycare','[]');data.set('careCompareRemoved:v1:daycare','["map-id"]');
 const removed=workspace.snapshot();assert.equal(removed.savedStates.daycare[0].isSaved,false);assert.equal(removed.savedStates.daycare[0].isCompare,false);
 assert.deepEqual(workspace.mergeSnapshots(selected,removed).baskets.daycare,[]);
});

test('consultation preparation reuses records across entry points without losing user edits',()=>{
 reset();const row={i:'1',n:'기관',g:'A'};
 const first=workspace.ensureRecord('daycare',row,[],{sourceDate:'2026-12-01'});
 first.notes='보호자 메모';first.status='scheduled';first.visitAt='2026-12-20T10:00';first.questions[0].answer='답변';first.checklist[0].checked=true;
 workspace.saveRecord(first);
 const [again]=workspace.prepareConsultations('daycare',[row,row]);
 assert.equal(workspace.records().length,1);assert.equal(again.notes,first.notes);assert.equal(again.status,first.status);assert.equal(again.visitAt,first.visitAt);assert.equal(again.questions[0].answer,'답변');assert.equal(again.checklist[0].checked,true);assert.equal(again.comparison.sourceDate,'2026-12-01');
 assert.deepEqual(workspace.basketIds('daycare'),[]);
 workspace.ensureRecord('facility',row);assert.equal(workspace.records().length,2);
});

test('navigation routes map actions to popups and list actions to dedicated pages',()=>{
 const shell=readFileSync(new URL('../care-shell.mjs',import.meta.url),'utf8');
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const map=readFileSync(new URL('../map-experience.js',import.meta.url),'utf8');
 for(const label of ['시설찾기','담은기관','맞춤찾기','상담기록'])assert.ok(shell.includes(label));
 assert.ok(shell.includes("globalThis.CareListMode?.isList()"));
 assert.ok(shell.includes("document.getElementById('careSavedTab')?.click()"));
 assert.ok(shell.includes("CareMapExperience?.openMatch?.()"));
 assert.ok(map.includes("void matchController.open()"));
 assert.ok(html.includes("function compareSelected(){if(CareListMode.isList())"));
 assert.ok(html.includes('id="compareTitle">비교표'));
});
