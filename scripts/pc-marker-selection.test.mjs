/** SOFTM-PC-SELECTION-RESTORE START 날짜:20261010 : 상세 이후 재선택과 비동기 목록 확장의 선택 역전을 재현 */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const experience=fs.readFileSync(new URL('../map-experience.js',import.meta.url),'utf8');
function fn(source,name){const start=source.indexOf(`function ${name}(`);assert.ok(start>=0,name);let pos=source.indexOf('{',start),depth=1,end=pos+1;for(;depth;end++){if(source[end]==='{')depth++;if(source[end]==='}')depth--;}return source.slice(start,end);}
test('상세 복귀 예약과 이전 고정 기관을 새 마커 선택이 대체한다',()=>{
 const ctx=vm.createContext({detailOrigin:{},detailSelection:{id:'A',workspace:'search'},restoreGeneration:2,workspace:'search',selectionInteracted:false});
 vm.runInContext(fn(experience,'releaseDetailSelection')+';'+fn(experience,'cancelDetail')+';'+fn(experience,'selectMarker')+';selectMarker("B")',ctx);
 assert.equal(ctx.detailOrigin,null);assert.equal(ctx.restoreGeneration,3);assert.equal(ctx.detailSelection.id,'B');assert.equal(ctx.selectionInteracted,true);
});
/** SOFTM-PC-SELECTION-RESTORE END */

/** SOFTM-MARKER-DIRECT START 날짜:20261129 : 첫 클릭·기관 교체·같은 기관의 읽기 상태와 늦은 목록 갱신을 검증 */
for(const width of [320,768,1000,1001,1440]){
 test(`마커 한 번으로 상세 표시 및 연속 전환 (${width}px)`,()=>{
  const a={i:'A',n:'첫 기관'},b={i:'B',n:'다음 기관'},sheet={hidden:true,style:{visibility:''}};
  const log=[];
  const ctx=vm.createContext({
   DATA:[a,b],activeDetail:null,window:{innerWidth:width},$:()=>sheet,detailMoveTimer:11,markerBlinkTimer:12,
   clearTimeout:id=>log.push(['cancel',id]),restoreBlinkedMarker:()=>{},preserveCareSelectionResults:()=>{},
   CareMapExperience:{selectMarker:id=>log.push(['pin',id]),beginDetail:(first,id)=>log.push(['begin',first,id])},
   careMapFocus:{enter:()=>log.push(['mobile'])},ensureMarkerSelectionInList:id=>log.push(['list',id]),
   openDetail:row=>{assert.equal(ctx.detailMoveTimer,null);assert.equal(ctx.markerBlinkTimer,null);ctx.activeDetail=row;sheet.hidden=false;sheet.style.visibility='';log.push(['open',row.i]);},
   focusMobileRow:(id,follow,allow)=>{assert.equal(follow,false);assert.equal(allow,true);log.push(['select',id]);},
   CareDetailLayout:{focus:target=>assert.equal(target,sheet)},setStatus:()=>{}
  });
  vm.runInContext(fn(html,'handleMarkerClick'),ctx);
  ctx.handleMarkerClick('A');
  assert.equal(ctx.activeDetail,a);
  assert.equal(sheet.hidden,false);
  assert.deepEqual(log.filter(([action])=>action==='begin'),[['begin',true,'A']]);
  assert.equal(log.filter(([action])=>action==='mobile').length,width<=1000?1:0);
  assert.equal(log.filter(([action])=>action==='list').length,width>1000?1:0);
  const firstLength=log.length;
  ctx.handleMarkerClick('A');ctx.handleMarkerClick('unknown');
  assert.equal(log.length,firstLength,'이미 열린 기관의 탭·스크롤과 지도는 건드리지 않음');
  ctx.handleMarkerClick('B');
  assert.equal(ctx.activeDetail,b);
  assert.deepEqual(log.filter(([action])=>action==='begin').at(-1),['begin',false,'B']);
  assert.deepEqual(log.filter(([action])=>action==='select'),[['select','A'],['select','B']]);
  assert.deepEqual(log.filter(([action])=>action==='pin'),[['pin','A']],'교체할 때 최초 복귀 맥락 보존');
  sheet.style.visibility='hidden';ctx.detailMoveTimer=13;
  ctx.handleMarkerClick('B');
  assert.equal(sheet.style.visibility,'','다른 진입점이 예약한 숨은 상세도 마커를 누르면 즉시 표시');
  sheet.hidden=true;ctx.activeDetail=null;
  ctx.handleMarkerClick('B');
  assert.equal(ctx.activeDetail,b);assert.equal(sheet.hidden,false,'이미 선택된 마커도 한 번에 다시 열림');
 });
}
test('늦게 완료된 이전 목록 확장이 현재 상세를 스크롤하지 않는다',async()=>{
 let done;const calls=[];const ctx=vm.createContext({activeDetail:{i:'A'},areaRows:[{i:'A'}],markerSelectionRow:()=>null,renderList:()=>new Promise(resolve=>done=resolve),scrollMarkerSelectionToList:id=>calls.push(id)});
 vm.runInContext(fn(html,'ensureMarkerSelectionInList')+';ensureMarkerSelectionInList("A")',ctx);ctx.activeDetail={i:'B'};done();await Promise.resolve();assert.deepEqual(calls,[]);
});
/** SOFTM-MARKER-DIRECT END */
