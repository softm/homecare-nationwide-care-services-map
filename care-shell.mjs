/** SOFTM-MEMBERS START 날짜:20261120 : 지도·맞춤·담기·상담에 같은 메뉴와 계정 진입점 제공 */
import { refreshSession, currentSession, api } from './care-member-api.mjs';
import { TYPES, snapshot, applySnapshot, mergeSnapshots, switchOwner } from './care-workspace.mjs';
import { escapeHtml as esc } from './care-photos-common.js';
const paths={map:'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3V6zm6-3v15m6-12v15',search:'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',match:'M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6',saved:'M6 3h12v18l-6-4-6 4V3z',records:'M7 4H4v17h16V4h-3M8 2h8v5H8V2zm0 10h8m-8 4h6'};
export const icon=key=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[key]||paths.map}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export function notice(message,error=false){const el=document.getElementById('hcStatus');if(el){el.textContent=message;el.dataset.error=String(error);}}
export async function task(button,fn){if(button)button.disabled=true;try{return await fn();}catch(e){notice(e.message,true);return null;}finally{if(button)button.disabled=false;}}
export function finishLoading(){document.getElementById('hcStartup')?.remove();}
// SOFTM-MAP-TAB-TYPE 날짜:20261129 : 유형을 지정하지 않은 지도 탭은 첫 선택·마지막 선택 복원을 지도 진입 로직에 맡긴다.
export function mapTabUrl(type) {
 return TYPES.includes(type) ? `index.html?type=${encodeURIComponent(type)}` : 'index.html';
}
function bindDetailBack(link) {
 link.addEventListener('click',event=>{
  if(history.length<=1||!document.referrer)return;
  try{if(new URL(document.referrer).origin!==location.origin)return;}catch{return;}
  event.preventDefault();history.back();
 });
} // SOFTM-DETAIL-BACK 날짜:20261205 : 서비스 내부에서 연 상세는 실제 이전 화면으로, 직접 진입은 링크의 유형별 지도로 복귀
function mountMapNavToggle(nav) {
 nav.id='hcPrimaryNav';
 const button=document.createElement('button');button.type='button';button.className='hc-nav-toggle';button.hidden=true;button.setAttribute('aria-controls',nav.id);button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>메뉴 보기</span>';document.body.append(button);
 let listOpen=false;
 const sync=()=>{const next=document.body.dataset.careSheet==='list'||document.body.dataset.careMode==='list';if(!next||next&&!listOpen)document.body.classList.remove('hc-nav-peek');listOpen=next;button.hidden=!next;const expanded=next&&document.body.classList.contains('hc-nav-peek');button.setAttribute('aria-expanded',String(expanded));button.setAttribute('aria-label',expanded?'하단 메뉴 접기':'하단 메뉴 열기');button.querySelector('span').textContent=expanded?'메뉴 접기':'메뉴 보기';};
 button.addEventListener('click',()=>{document.body.classList.toggle('hc-nav-peek');sync();});
 new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['data-care-sheet','data-care-mode']});sync();
} // SOFTM-MOBILE-LIST-NAV 날짜:20261206 : 목록을 읽을 때 하단 주 메뉴를 접고 작은 버튼으로 다시 열거나 닫기
let workspaceOwner='',workspaceRevision=0,workspaceReady=false,workspaceSyncing=null,workspaceQueued=false,workspaceScheduled=false,applyingWorkspace=false,retryTimer=0;
const syncableSession=()=>{const session=currentSession();return session?.user?.onboarding==='complete'?session:null;};
function resetWorkspaceSync(owner=''){clearTimeout(retryTimer);workspaceOwner=owner;workspaceRevision=0;workspaceReady=false;workspaceSyncing=null;workspaceQueued=false;workspaceScheduled=false;}
function queueWorkspaceSync(){
 if(applyingWorkspace||!syncableSession())return;
 if(workspaceSyncing){workspaceQueued=true;return;}
 if(workspaceScheduled)return;workspaceScheduled=true;
 queueMicrotask(()=>{workspaceScheduled=false;void synchronizeWorkspace().catch(()=>{});});
}
export async function synchronizeWorkspace(){
 const session=syncableSession(),owner=session?.user?.id||'';if(!owner)return null;
 if(owner!==workspaceOwner)resetWorkspaceSync(owner);
 if(workspaceSyncing){workspaceQueued=true;return workspaceSyncing;}
 workspaceSyncing=(async()=>{
  if(!workspaceReady){
   for(let attempt=0;attempt<3;attempt++){
    const remote=await api('/api/me/workspace'),merged=mergeSnapshots(remote.workspace,snapshot());let revision=remote.revision;
    try{if(!remote.workspace||JSON.stringify(remote.workspace)!==JSON.stringify(merged))revision=(await api('/api/me/workspace',{method:'PUT',headers:{'If-Match':String(remote.revision)},body:merged})).revision;}
    catch(error){if(error.status===409)continue;throw error;}
    workspaceRevision=revision;workspaceReady=true;applyingWorkspace=true;try{applySnapshot(merged);}finally{applyingWorkspace=false;}globalThis.dispatchEvent?.(new CustomEvent('care:records-loaded'));return merged;
   }
   throw new Error('담은 기관을 계정과 동기화하지 못했습니다. 잠시 후 다시 시도합니다.');
  }
  for(let attempt=0;attempt<3;attempt++){
   const local=snapshot();
   try{workspaceRevision=(await api('/api/me/workspace',{method:'PUT',headers:{'If-Match':String(workspaceRevision)},body:local})).revision;return local;}
   catch(error){if(error.status!==409)throw error;const latest=await api('/api/me/workspace');workspaceRevision=latest.revision;const merged=mergeSnapshots(latest.workspace,snapshot());applyingWorkspace=true;try{applySnapshot(merged);}finally{applyingWorkspace=false;}}
  }
  throw new Error('다른 기기의 변경과 겹쳤습니다. 자동 저장을 다시 시도합니다.');
 })();
 try{return await workspaceSyncing;}catch(error){clearTimeout(retryTimer);retryTimer=setTimeout(queueWorkspaceSync,3000);throw error;}finally{workspaceSyncing=null;if(workspaceQueued){workspaceQueued=false;queueWorkspaceSync();}}
}
function renderShell(){
 document.body.classList.add('hc-integrated');
 const map=location.pathname.endsWith('/index.html')||location.pathname.endsWith('/'),file=location.pathname.split('/').pop();
 const selected=map?'map':file==='care-analysis.html'?'match':['care-saved.html','care-compare.html','care-facility.html'].includes(file)?'saved':'records';
 const type=new URLSearchParams(location.search).get('type');
 const nav=document.createElement('nav');nav.className='hc-nav';nav.setAttribute('aria-label','주요 서비스');
 nav.innerHTML=[['map',mapTabUrl(type),'시설찾기'],['saved',`care-saved.html?type=${encodeURIComponent(type||'daycare')}&mode=list`,'담은기관'],['match',`care-analysis.html?type=${encodeURIComponent(type||'daycare')}`,'맞춤찾기'],['records','care-records.html','상담기록']].map(([key,url,label])=>`<a href="${url}" ${selected===key&&!file?.includes('account')&&!file?.includes('institution')?'aria-current="page"':''}>${icon(key==='map'?'search':key)}<span>${label}</span></a>`).join('');
 if(map)nav.addEventListener('click',event=>{const link=event.target.closest('a');if(!link||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;const currentType=new URLSearchParams(location.search).get('type');if(!TYPES.includes(currentType))return;if(link.getAttribute('href').startsWith('care-saved.html')){event.preventDefault();location.assign(`index.html?type=${encodeURIComponent(currentType)}&mode=${globalThis.CareListMode?.isList()?'list':'map'}&workspace=saved`);}else if(link.getAttribute('href').startsWith('care-analysis.html')&&!globalThis.CareListMode?.isList()&&globalThis.CareMapExperience?.openMatch?.()){event.preventDefault();}});
 document.body.append(nav);
 // SOFTM-SAVED-NAV 날짜:20261210 : 통합 지도에서 담은 기관 작업공간의 메뉴 선택 상태도 동기화
 if(map){const syncNav=()=>{const saved=document.body.dataset.careWorkspace==='saved';for(const [index,link] of [...nav.querySelectorAll('a')].entries()){if(index===(saved?1:0))link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}};new MutationObserver(syncNav).observe(document.body,{attributes:true,attributeFilter:['data-care-workspace']});syncNav();}
 if(map){mountMapNavToggle(nav);const account=document.createElement('a');account.className='hc-account-link hc-map-account';account.href='care-account.html';account.dataset.hcAccount='';account.textContent='로그인';document.body.append(account);}
 // SOFTM-BRAND-CONSISTENCY 날짜:20261121 : 지도와 회원·맞춤·상담 화면에서 동일한 대표 아이콘 사용
 else {const header=document.createElement('header');header.className='hc-header';const brand=`<a class="hc-brand" href="index.html"><img class="hc-brand-icon" src="assets/brand/dolbom-hannun-icon-20261122-tight.png" width="36" height="36" alt="">돌봄한눈</a>`;const detailBack=file==='care-facility.html'?`<a class="hc-detail-back" data-hc-detail-back href="${mapTabUrl(type)}" aria-label="이전 화면으로 돌아가기" title="이전 화면으로 돌아가기"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></a>`:'';header.innerHTML=`${detailBack?`<div class="hc-header-brand-group">${detailBack}${brand}</div>`:brand}<a class="hc-account-link" data-hc-account href="care-account.html">로그인</a>`;document.body.prepend(header);const back=header.querySelector('[data-hc-detail-back]');if(back)bindDetailBack(back);} // SOFTM-DETAIL-BACK 날짜:20261205 : 단일 기관 상세에서 로고 왼쪽에 이전 화면 복귀 버튼 제공
 if(document.body.classList.contains('hc-page')){const footer=document.createElement('footer');footer.className='hc-footer';footer.innerHTML='<span>가족의 선택에 필요한 근거, 돌봄한눈</span><a href="service-guide.html">이용 안내</a><a href="about.html">자료 출처</a><a href="privacy.html">개인정보처리방침</a><a href="institution-signup.html">기관회원</a>';document.body.append(footer);}
}
globalThis.addEventListener?.('care:session',event=>{const data=event.detail,owner=data?.user?.id||'';switchOwner(owner||null);if(owner!==workspaceOwner)resetWorkspaceSync(owner);if(data?.user?.onboarding==='complete')queueWorkspaceSync();document.querySelectorAll('[data-hc-account]').forEach(a=>{const signedIn=Boolean(data?.user);a.classList.toggle('hc-account-icon',signedIn);a.setAttribute('aria-label',signedIn?'내 정보':'로그인');a.title=signedIn?'내 정보':'로그인';a.textContent=signedIn?String(data.user.name||data.user.username||'회원').slice(-2):'로그인';});});
globalThis.addEventListener?.('care:workspace-change',queueWorkspaceSync);
globalThis.addEventListener?.('online',queueWorkspaceSync);
export async function storageDialog(){
 const session=currentSession();if(!session?.user){location.href='care-account.html?return=care-records.html';return;}
 if(session.user.onboarding!=='complete'){location.href=session.user.kind==='institution'?'institution-signup.html':'care-account.html?view=complete';return;}
 await synchronizeWorkspace();const remote=await api('/api/me/workspace'),local=snapshot(),dialog=document.createElement('dialog');dialog.className='hc-dialog';
 const count=w=>(w?.consultations?.length||0)+'건의 상담 · '+Object.values(w?.baskets||{}).reduce((a,b)=>a+b.length,0)+'곳의 담은 기관';
 dialog.innerHTML=`<h2>자동 저장 상태</h2><p>이 기기: ${esc(count(local))}<br>계정 저장본: ${remote.workspace?esc(count(remote.workspace)):'아직 없음'}</p><p class="hc-muted">로그인 상태에서 담기·해제와 상담 기록은 계정에 자동 저장됩니다. 로그인 전에 담은 기관도 로그인 후 자동으로 합쳐집니다.</p><div class="hc-actions"><button data-storage="close" class="quiet">닫기</button></div>`;
 document.body.append(dialog);dialog.showModal();dialog.addEventListener('close',()=>dialog.remove());
 dialog.onclick=event=>{if(event.target.closest('[data-storage="close"]'))dialog.close();};
}
if(typeof document!=='undefined'){
 if(!document.querySelector('.hc-nav'))renderShell();
 refreshSession().catch(()=>{});
 document.addEventListener('click',event=>{const button=event.target.closest('[data-storage-open]');if(button)void task(button,storageDialog);});
 if(new URLSearchParams(location.search).get('workspace')==='saved'){
  let opened=false;
  const open=()=>{const button=document.getElementById('careSavedTab');if(opened||!button||!document.body.dataset.careWorkspace)return;opened=true;observer.disconnect();requestAnimationFrame(()=>button.click());};
  const observer=new MutationObserver(open);observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-care-workspace']});open();setTimeout(()=>observer.disconnect(),20000);
 }
}
/** SOFTM-MEMBERS END */

// SOFTM-ACCOUNT-BADGE 날짜:20261210 : 로그인한 회원은 공통 원형 계정 버튼에 이름을 표시
