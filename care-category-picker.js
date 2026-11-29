/** SOFTM-TYPE-ENTRY START 날짜:20260911 : 돌봄 용어를 몰라도 생활 상황으로 유형을 고르고 명시적 선택만 재방문에 복원 */
(function(root){
 'use strict';
 const key='careCategory:v1';
 const categories=[
  ['daycare','낮 동안 돌봄받기','주·야간보호','낮이나 저녁에 센터를 오가며 돌봄','☀','blue'],
  ['home-care','집에서 돌봄받기','방문요양','요양보호사가 방문해 일상생활 지원','⌂','green'],
  ['facility','시설에서 생활하기','요양원·공동생활가정','시설에 입소해 생활하며 돌봄','▤','purple'],
  ['home-nursing','방문간호','방문간호','간호 인력이 방문해 건강 관리','✚','green'],
  ['home-bath','방문목욕','방문목욕','목욕 인력이 방문해 목욕 지원','♧','blue'],
  ['short-stay','단기보호','단기보호','짧은 기간 시설에 머물며 돌봄','◷','purple'],
  ['welfare-equipment','복지용구','복지용구','휠체어 등 복지용구 구입·대여','◇','green'],
  ['dementia','치매전담형','특화기관 모아보기','치매전담 서비스를 제공하는 기관','♡','purple'],
  ['nursing-hospital','요양병원','의료기관','입원하여 진료를 받는 의료기관','✚','blue']
 ];
 // SOFTM-MOBILE-POPUP 날짜:20261129 : 유형별 데이터와 이동 경로를 유지하고 이용 상황에 따라 아홉 개의 선택을 묶는다.
 const groups=[
  {label:'센터·시설에서 돌봄', types:['daycare','facility','short-stay'], icon:'M3 21h18M5 21V7l7-4 7 4v14M9 10h1m4 0h1m-6 4h1m4 0h1m-5 7v-4h4v4'},
  {label:'집에서 받는 지원', types:['home-care','home-nursing','home-bath','welfare-equipment'], icon:'m3 11 9-8 9 8M5 10v11h5v-6h4v6h5V10'},
  {label:'치매전담·입원 진료', types:['dementia','nursing-hospital'], icon:'M20 5a5 5 0 0 0-8 1 5 5 0 0 0-8-1c-2 2-2 5 0 8l8 7 8-7c2-3 2-6 0-8ZM8 11h2l1-2 2 5 1-3h2'}
 ];
 /** SOFTM-TYPE-MENU-TEXT START 날짜:20260911 : 상단에는 생활 상황 문구 대신 기존 기관 카테고리명을 간결하게 표시 */
 const menuLabels=Object.freeze({facility:'요양원·공동생활가정',daycare:'주야간보호','home-care':'방문요양','home-nursing':'방문간호','home-bath':'방문목욕','short-stay':'단기보호','welfare-equipment':'복지용구',dementia:'치매전담형','nursing-hospital':'요양병원(의료기관)'});
 const menuOrder=Object.freeze(['facility','daycare','home-care','home-nursing','home-bath','short-stay','welfare-equipment','dementia','nursing-hospital']);
 const menuLabel=type=>menuLabels[type]||'돌봄 유형';
 /** SOFTM-TYPE-MENU-TEXT END */
 const valid=type=>categories.some(row=>row[0]===type);
 function resolve(value,storage){
  const url=new URL(value),explicit=url.searchParams.get('type');
  if(valid(explicit))return explicit;
  // 과거 유형 없는 공유·기관 링크는 기존 주야간보호 해석을 보존합니다.
  if(!explicit&&(url.searchParams.has('institution')||url.searchParams.has('basket')||new URLSearchParams(url.hash.slice(1)).has('basket')))return 'daycare';
  try{const saved=storage?.getItem(key);if(valid(saved))return saved;}catch{}
  return null;
 }
 function save(storage,type){if(valid(type))try{storage?.setItem(key,type);}catch{}}
 function destination(value,type,{center,zoom,filters={},advanced}={}){
  if(!valid(type))throw Error('지원하지 않는 돌봄 유형입니다.');
  const url=new URL(value);url.searchParams.set('type',type);url.hash='';
  for(const name of ['basket','institution'])url.searchParams.delete(name);
  for(const [name,val] of Object.entries(filters)){if(val)url.searchParams.set(name,val);else url.searchParams.delete(name);}
  if(center){url.searchParams.set('lat',center.lat);url.searchParams.set('lng',center.lng);url.searchParams.set('z',zoom);}
  if(!['facility','daycare','short-stay','dementia'].includes(type))url.searchParams.delete('cap');
  if(['nursing-hospital','welfare-equipment'].includes(type))url.searchParams.delete('staff');
  if(type==='nursing-hospital')for(const p of ['grades','scores','conf'])url.searchParams.delete(p);
  if(root.CareAdvancedSearch){const state=advanced||root.CareAdvancedSearch.readState?.(url.searchParams,type);if(state)root.CareAdvancedSearch.writeState(url.searchParams,root.CareAdvancedSearch.sanitize(state,type));}
  return url;
 }
 function mount({type,getMap,snapshot=()=>({}),resize=()=>{}}){
  let storage;try{storage=root.localStorage;}catch{}
  document.body.classList.add('care-type-enabled');document.body.classList.toggle('care-type-neutral',!type);
  /** SOFTM-TYPE-MENU-TEXT START 날짜:20260911 : 기존 텍스트형 상단 메뉴로 유형을 바로 선택하고 유형 안내는 별도 유지 */
  function selectType(id){
   save(storage,id);
   if(id===type){if(!panel.hidden)close();return;}
   const map=getMap(),center=map?.getCenter();
   const url=destination(location.href,id,{...snapshot(),center:center?{lat:center.lat(),lng:center.lng()}:null,zoom:map?.getZoom()});
   if(type)location.assign(url.href);else location.replace(url.href);
  }
  const header=document.querySelector('.care-type-header')||document.createElement('div');header.className='care-type-header';header.replaceChildren(); // SOFTM-CATEGORY-TOP 날짜:20260915 : 초기 정적 메뉴를 같은 DOM에서 활성화해 로딩 중 상단 메뉴가 사라지지 않도록 유지
  const menu=document.createElement('nav');menu.className='care-type-menu';menu.setAttribute('aria-label','돌봄기관 유형');
  for(const id of menuOrder){
   const [,,official,description]=categories.find(row=>row[0]===id);
   const button=document.createElement('button');button.type='button';button.className='care-type-menu-item';button.dataset.typeMenu=id;
   button.textContent=menuLabel(id);
   button.title=official+' · '+description;
   if(id===type)button.setAttribute('aria-current','true');
   button.onclick=()=>selectType(id);menu.append(button);
  }
  /** SOFTM-TYPE-SELECTOR START 날짜:20261121 : 현재 기관 유형과 변경 가능한 조작부를 한 버튼에서 읽을 수 있도록 표시 */
  const toggle=document.createElement('button');toggle.type='button';toggle.className='care-type-toggle';
  const value=document.createElement('span');value.className='care-type-value';value.textContent=type?menuLabel(type):'유형 선택';
  toggle.append(value);toggle.insertAdjacentHTML('beforeend','<svg class="care-type-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>');
  toggle.setAttribute('aria-label',type?`현재 ${menuLabel(type)} · 기관 유형 변경`:'기관 유형 선택');toggle.title=toggle.getAttribute('aria-label');
  toggle.setAttribute('aria-controls','careTypePanel');toggle.setAttribute('aria-expanded','false');header.append(menu,toggle);document.body.append(header);
  /** SOFTM-TYPE-SELECTOR END */
  /** SOFTM-CATEGORY-BACK START 날짜:20260911 : 이전 동작을 유지한 채 카테고리 스크롤 밖으로 옮겨 모바일에서도 상단에서 복귀 */
  const back=document.querySelector('.care-workspace-back');
  if(back){
   back.closest('.care-workspace-tabs')?.setAttribute('aria-label','기관 찾기와 담은 기관');
   header.prepend(back);document.body.classList.add('care-type-back-top');
  }
  /** SOFTM-CATEGORY-BACK END */
  /** SOFTM-TYPE-MENU-TEXT END */
  /** SOFTM-CATEGORY-VISIBLE START 날짜:20260911 : 선택 후 새 화면과 회전·글꼴 로딩에서도 활성 유형을 메뉴 안에 노출 */
  let revealFrame=0;
  function revealSelectedCategory(){
   cancelAnimationFrame(revealFrame);
   revealFrame=requestAnimationFrame(()=>{
    const active=menu.querySelector('[aria-current="true"]');if(!active||!menu.clientWidth)return;
    const item=active.getBoundingClientRect(),viewport=menu.getBoundingClientRect();
    if(item.left<viewport.left+4||item.right>viewport.right-4)
     menu.scrollLeft+=item.left-viewport.left-(menu.clientWidth-item.width)/2;
   });
  }
  revealSelectedCategory();
  if(root.ResizeObserver){const observer=new ResizeObserver(revealSelectedCategory);observer.observe(menu);const active=menu.querySelector('[aria-current="true"]');if(active)observer.observe(active);}
  else root.addEventListener('resize',revealSelectedCategory);
  root.addEventListener('pageshow',revealSelectedCategory);
  document.fonts?.ready.then(revealSelectedCategory);
  /** SOFTM-CATEGORY-VISIBLE END */
  const panel=document.createElement('dialog');panel.id='careTypePanel';panel.className='care-type-panel';panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-labelledby','careTypeTitle'); // SOFTM-TYPE-A11Y 날짜:20261126 : 유형 선택을 배경 탐색과 분리된 접근성 대화상자로 제공
  panel.innerHTML=`<header class="care-type-heading"><h2 id="careTypeTitle" tabindex="-1">어떤 돌봄이 필요하세요?</h2><button type="button" data-close aria-label="유형 선택 닫기"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header>
   <div class="care-type-scroll">
    <div class="care-type-options" id="careTypeOptions"></div>
    <footer class="care-type-tools">
     <button type="button" class="care-type-all" aria-expanded="true" aria-controls="careTypeOptions">주요 유형만 보기</button>
     <details class="care-type-help"><summary>유형이 헷갈리나요?</summary><p>센터를 오가며 돌봄을 받으려면 <b>주·야간보호</b>, 집에서 일상생활 도움을 받으려면 <b>방문요양</b>, 시설에서 생활하려면 <b>요양원·공동생활가정</b>을 살펴보세요.</p><p>일정 기간만 시설에 머물 때는 <b>단기보호</b>, 집에서 간호나 목욕을 받으려면 <b>방문간호·방문목욕</b>을 선택하세요.</p><a href="service-guide.html#seamless-journey">전체 이용 흐름 보기</a></details>
    </footer>
   </div>`;
  document.body.append(panel);
  const scrollArea=panel.querySelector('.care-type-scroll');
  const list=panel.querySelector('.care-type-options');
  for(const group of groups){
   const section=document.createElement('section');
   section.className='care-type-group';
   section.innerHTML=`<h3><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${group.icon}"/></svg>${group.label}</h3><div class="care-type-group-list"></div>`;
   const rows=section.querySelector('.care-type-group-list');
   for(const id of group.types){
    const [,title,official,description]=categories.find(row=>row[0]===id);
    const name=id==='dementia'||id==='nursing-hospital'?title:official;
    const button=document.createElement('a');button.href=destination(location.href,id).href;
    button.className='care-type-option';button.dataset.type=id;
    button.innerHTML=`<span class="care-type-copy"><strong>${name}</strong><span>${description}</span></span>`;
    if(id===type){
     button.setAttribute('aria-current','true');
     button.insertAdjacentHTML('beforeend','<span class="care-type-selected">선택됨</span>');
    }
    button.onclick=event=>{try{selectType(id);event.preventDefault();}catch(error){console.error(error);}};
    rows.append(button);
   }
   list.append(section);
  }
  const all=panel.querySelector('.care-type-all');
  function showAll(expanded){
   all.setAttribute('aria-expanded',String(expanded));
   all.textContent=expanded?'주요 유형만 보기':'전체 유형 보기 · 9개';
   for(const section of list.children){
    for(const option of section.querySelectorAll('[data-type]')){
     option.hidden=!expanded&&!['daycare','home-care','facility'].includes(option.dataset.type);
    }
    section.hidden=!section.querySelector('[data-type]:not([hidden])');
   }
  }
  all.onclick=()=>showAll(all.getAttribute('aria-expanded')!=='true');
  /** SOFTM-FIRST-TYPE START 날짜:20261129 : 첫 실행과 수동 재진입에서 동일한 대화상자를 한 번 열고 닫을 때 원래 조작으로 복귀 */
  let opener=toggle, previousSaved=false;
  function open(){
   if(panel.open)return;
   opener=document.activeElement===document.body?toggle:document.activeElement;
   previousSaved=document.body.dataset.careWorkspace==='saved';
   if(previousSaved)document.getElementById('careSearchTab')?.click();
   if(document.body.classList.contains('care-mobile-filters-open'))document.querySelector('.care-filter-panel-close')?.click();
   showAll(true);
   for(const link of list.querySelectorAll('[data-type]'))link.href=destination(location.href,link.dataset.type).href;
   panel.querySelector('.care-type-help').open=false;
   document.body.classList.add('care-type-open');
   toggle.setAttribute('aria-expanded','true');
   panel.hidden=false;
   panel.showModal();
   panel.querySelector('h2').focus({preventScroll:true});
   scrollArea.scrollTop=0;
   resize();
  }
  function close(){
   if(!panel.open)return;
   panel.close();
   panel.hidden=true;
   document.body.classList.remove('care-type-open');
   toggle.setAttribute('aria-expanded','false');
   if(previousSaved)document.getElementById('careSavedTab')?.click();
   resize();
   (opener?.isConnected?opener:toggle).focus({preventScroll:true});
  }
  toggle.onclick=open;
  panel.querySelector('[data-close]').onclick=close;
  panel.addEventListener('cancel',event=>{event.preventDefault();close();});
  /** SOFTM-FIRST-TYPE END */
  if(!type)open(); // SOFTM-FIRST-TYPE 날짜:20261129 : 유형이 없는 첫 진입에서는 탐색 모드와 무관하게 바로 선택
  return {open,close};
 }
 root.CareCategoryPicker=Object.freeze({categories,menuOrder,menuLabel,resolve,save,destination,mount});
})(typeof window==='undefined'?globalThis:window);
/** SOFTM-TYPE-ENTRY END */
