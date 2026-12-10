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
 /** SOFTM-TYPE-GRID START 날짜:20261129 : 첫 설치와 지도 도구가 기존 아이콘·유형 순서·선택 상태를 공유 */
 const typeIcons={
  type: '<path d="M12 20s-8-5-8-11a4 4 0 0 1 8-2 4 4 0 0 1 8 2c0 6-8 11-8 11Z"/><path d="M9 11h6M12 8v6"/>',
  facility: '<path d="m3 10 9-7 9 7M5 9v12h14V9M9 21v-7h6v7"/>',
  daycare: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
  bath: '<path d="M12 2s-7 8-7 13a7 7 0 0 0 14 0c0-5-7-13-7-13Z"/>',
  bed: '<path d="M3 5v16M3 16h18v5M3 9h6v7M9 10h10a2 2 0 0 1 2 2v4"/>',
  equipment: '<circle cx="10" cy="4" r="2"/><path d="M10 7v7h7l3 6M10 10h6M7 10a6 6 0 1 0 7 9"/>',
  medical: '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z"/>',
 };
 const iconForType={facility:'facility',daycare:'daycare','home-care':'type','home-nursing':'medical','home-bath':'bath','short-stay':'bed','welfare-equipment':'equipment',dementia:'type','nursing-hospital':'medical'};
 /** SOFTM-TYPE-GRID END */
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
   if(id===type){if(panel.open)close();return;}
   if(panel.open&&opener?.matches('[data-mobile-focus="type"]')){
    try{root.sessionStorage.setItem('careMobileFocus:resume:v1',JSON.stringify({type:id,time:Date.now()}));}catch{}
   } // SOFTM-TYPE-GRID 날짜:20261129 : 전체 지도 도구로 유형을 바꾸면 새 유형에서도 전체 지도 유지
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
  /** SOFTM-TYPE-GRID START 날짜:20261129 : 분류 안내창 대신 기존 지도의 두 열 아이콘 선택창 하나를 모든 진입점에서 사용 */
  const panel=document.createElement('dialog');
  panel.id='careTypePanel';
  panel.className='care-focus-types';
  panel.setAttribute('aria-labelledby','careTypeTitle');
  panel.innerHTML=`<header><h2 id="careTypeTitle" tabindex="-1">돌봄 유형 선택</h2><button type="button" data-close aria-label="유형 선택 닫기">×</button></header><div class="care-type-scroll"></div>`;
  const list=panel.querySelector('.care-type-scroll');
  for(const id of menuOrder){
   const button=document.createElement('a');
   button.href=destination(location.href,id).href;
   button.dataset.type=id;
   button.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true">${typeIcons[iconForType[id]]}</svg><span>${menuLabel(id)}</span>`;
   if(id===type)button.setAttribute('aria-current','true');
   button.onclick=event=>{
    if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    try{selectType(id);event.preventDefault();}catch(error){console.error(error);}
   };
   list.append(button);
  }
  document.body.append(panel);
  /** SOFTM-TYPE-GRID END */
  /** SOFTM-FIRST-TYPE START 날짜:20261129 : 첫 실행과 수동 재진입에서 동일한 대화상자를 한 번 열고 닫을 때 원래 조작으로 복귀 */
  let opener=toggle, previousSaved=false;
  function open(trigger=document.activeElement){
   if(panel.open)return;
   opener=trigger&&trigger!==document.body?trigger:toggle;
   previousSaved=document.body.dataset.careWorkspace==='saved';
   if(previousSaved)document.getElementById('careSearchTab')?.click();
   if(document.body.classList.contains('care-mobile-filters-open'))document.querySelector('.care-filter-panel-close')?.click();
   for(const link of list.querySelectorAll('[data-type]'))link.href=destination(location.href,link.dataset.type).href;
   document.body.classList.add('care-type-open');
   toggle.setAttribute('aria-expanded','true');
   panel.showModal();
   panel.querySelector('h2').focus({preventScroll:true});
   list.scrollTop=0;
   resize();
  }
  function close(){
   if(!panel.open)return;
   panel.close();
   document.body.classList.remove('care-type-open');
   toggle.setAttribute('aria-expanded','false');
   // SOFTM-FIRST-TYPE-DEFAULT 날짜:20261211 : 미선택 첫 진입의 닫기·Esc·바깥 클릭은 주야간보호로 진입
   if(!type){selectType('daycare');return;}
   if(previousSaved)document.getElementById('careSavedTab')?.click();
   resize();
   (opener?.isConnected?opener:toggle).focus({preventScroll:true});
  }
  toggle.onclick=()=>open(toggle);
  panel.querySelector('[data-close]').onclick=close;
  panel.addEventListener('click',event=>{if(event.target===panel)close();}); // SOFTM-TYPE-GRID 날짜:20261129 : 기존 지도 창처럼 바깥을 눌러 복귀
  panel.addEventListener('cancel',event=>{event.preventDefault();close();});
  /** SOFTM-FIRST-TYPE END */
  if(!type)open(); // SOFTM-FIRST-TYPE 날짜:20261129 : 유형이 없는 첫 진입에서는 탐색 모드와 무관하게 바로 선택
  return {open,close};
 }
 root.CareCategoryPicker=Object.freeze({categories,menuOrder,menuLabel,resolve,save,destination,mount});
})(typeof window==='undefined'?globalThis:window);
/** SOFTM-TYPE-ENTRY END */
