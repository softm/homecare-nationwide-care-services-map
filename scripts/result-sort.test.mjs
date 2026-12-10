/** SOFTM-RESULT-SORT START 날짜:20260909 : 중심점 거리·검색 관련도·좌표 누락의 정렬 결과를 검사 */
import test from 'node:test';import assert from 'node:assert/strict';import '../result-sort.js';
const {compare,distance,usesCenter}=globalThis.CareResultSort;
const near={i:'1',n:'가까운센터',a:'서울',point:{lat:37,lng:127}},far={i:'2',n:'행복센터',a:'서울',point:{lat:38,lng:127}},unknown={i:'3',n:'위치없음'};
const options={mode:'distance',point:{lat:37,lng:127},query:'행복센터',coord:r=>r.point};
test('중심점을 변경하면 가까운 기관 순서가 바뀐다',()=>{assert.ok(compare(near,far,options)<0);assert.ok(compare(near,far,{...options,point:far.point})>0);});
test('정확도순은 먼 기관이라도 기관명 완전 일치를 우선한다',()=>assert.ok(compare(near,far,{...options,mode:'accuracy'})>0));
test('좌표가 없는 기관은 뒤에 유지하고 같은 거리는 이름으로 안정 정렬한다',()=>{assert.ok(compare(near,unknown,options)<0);assert.ok(compare(unknown,{i:'4',n:'하늘'},options)<0);});
test('잘못된 좌표는 거리를 계산하지 않는다',()=>{assert.equal(distance(null,near.point),Infinity);assert.equal(distance({lat:NaN,lng:127},near.point),Infinity);assert.equal(distance(near.point,near.point),0);});
test('지도 중심과 내 위치는 정확도·거리 정렬에서만 사용한다',()=>{assert.equal(usesCenter('accuracy'),true);assert.equal(usesCenter('distance'),true);assert.equal(usesCenter('rating'),false);assert.equal(usesCenter('name'),false);}); // SOFTM-SORT-ORIGIN 날짜:20260910 : 위치 권한과 무관한 정렬에서 중심점을 요청하지 않도록 범위를 고정
test('공단 평가점수 기본 상태는 버튼에서 실제 정렬 기준을 표시한다',()=>{const {triggerText}=globalThis.CareResultSort;assert.equal(triggerText('rating','공단 평가점수순',''),'기본 정렬 : 공단 평가점수순');assert.equal(triggerText('distance','거리순',' · 지도 중심'),'정렬 · 거리순 · 지도 중심');}); // SOFTM-SORT-DEFAULT-LABEL 날짜:20261128 : 기본 상태만 축약하고 다른 정렬 문구는 유지
/** SOFTM-RESULT-SORT END */

/** SOFTM-SORT-PERSIST START 날짜:20260910 : 카테고리 공용 저장·명시된 공유 조건·손상된 저장소 복원을 검증 */
const memory=()=>{const values=new Map();return {getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)};};
test('다음 카테고리에서 같은 정렬과 현재 위치 중심점을 복원한다',()=>{
 const storage=memory(),a=globalThis.CareResultSort.createPreference(storage),point={lat:37,lng:127};
 a.write({mode:'distance',origin:'current',point});
 assert.deepEqual(globalThis.CareResultSort.createPreference(storage).read(['rating','distance'],null),{mode:'distance',origin:'current',point});
});
test('공유 주소의 유효한 정렬은 저장값보다 우선하고 미지원 기준은 기본값으로 복원한다',()=>{
 const pref=globalThis.CareResultSort.createPreference(memory());pref.write({mode:'caregiver',origin:'map'});
 assert.equal(pref.read(['rating','name'],'name').mode,'name');
 assert.equal(pref.read(['rating','name'],null).mode,'rating');
 assert.equal(pref.read(['rating','name'],'bad').mode,'rating');
});
test('위치 좌표가 잘못되면 정렬은 유지하되 지도 중심을 사용한다',()=>{
 const pref=globalThis.CareResultSort.createPreference(memory());pref.write({mode:'distance',origin:'current',point:{lat:200,lng:127}});
 assert.deepEqual(pref.read(['rating','distance'],null),{mode:'distance',origin:'map',point:null});
});
test('저장소 차단과 손상된 JSON도 기본 정렬을 방해하지 않는다',()=>{
 const pref=globalThis.CareResultSort.createPreference({getItem(){throw Error('denied')},setItem(){throw Error('denied')}});
 assert.doesNotThrow(()=>pref.write({mode:'name'}));assert.equal(pref.read(['rating'],null).mode,'rating');
 const broken=globalThis.CareResultSort.createPreference({getItem:()=>'{bad'});assert.equal(broken.read(['rating'],null).mode,'rating');
});
/** SOFTM-SORT-PERSIST END */

/** SOFTM-SORT-KEYS START 날짜:20260917 : 큰 목록에서도 좌표 조회가 비교 횟수에 비례해 늘지 않고 기존 정렬과 같은지 검사 */
test('거리·정확도 정렬은 기관당 좌표를 한 번만 읽으며 기존 순서를 유지한다',async()=>{
 const {readFile}=await import('node:fs/promises'),{runInNewContext}=await import('node:vm');
 const source=await readFile(new URL('../result-sort.js',import.meta.url),'utf8');
 const begin=source.indexOf(' function sort(rows)'),end=source.indexOf('\n }',begin)+3;
 for(const mode of ['accuracy','distance']){
  const rows=Array.from({length:1500},(_,i)=>({i:String(i),n:i%3?'기관'+i:'행복센터',a:'서울',point:i%7?{lat:37+i/10000,lng:127}:null})).reverse();
  let calls=0;
  const config={select:{value:mode},center:()=>near.point,coord:row=>{calls++;return row.point}};
  const expected=rows.slice().sort((a,b)=>compare(a,b,{mode,point:near.point,query:'행복센터',coord:row=>row.point}));
  const optimized=runInNewContext(source.slice(begin,end)+';sort',{config,origin:'map',currentPoint:null,document:{getElementById:()=>({value:'행복센터'})},distance,relevance:globalThis.CareResultSort.relevance,score:()=>0});
  optimized(rows);
  assert.equal(calls,rows.length);
  assert.deepEqual(rows.map(row=>row.i),expected.map(row=>row.i));
 }
});
/** SOFTM-SORT-KEYS END */
