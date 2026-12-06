/** SOFTM-MEMBERS START 날짜:20261120 : 브라우저에는 인증 토큰을 저장하지 않고 전용 계정 쿠키와 CSRF로 통신 */
export const API_BASE=typeof location!=='undefined'&&['localhost','127.0.0.1'].includes(location.hostname)?`${location.protocol}//${location.hostname}:8788`:'https://api.dolbomhannun.kr'; // SOFTM-DOMAIN-MIGRATION 날짜:20261124 : 새 공식 도메인에서 SameSite 회원 쿠키를 유지하도록 API도 같은 사이트로 이전
export const ACCOUNT_BASE='https://softm-hannun-account.softm.workers.dev';
let auth=null,sessionRevision=0,pendingSession=null;
export const currentSession=()=>auth;
export async function api(path,{method='GET',body,headers={},blob=false}={}) {
 const h=new Headers(headers); if(body&&!(body instanceof FormData)){h.set('Content-Type','application/json');body=JSON.stringify(body);}
 if(method!=='GET'&&auth?.csrf)h.set('X-CSRF-Token',auth.csrf);
 let response;try{response=await fetch(`${API_BASE}${path}`,{method,headers:h,body,credentials:'include',cache:'no-store',signal:AbortSignal.timeout(25000)});}catch{throw new Error('회원 서비스에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.');}
 if(blob&&response.ok)return response.blob();
 const result=await response.json().catch(()=>({}));
 if(!response.ok){const e=new Error(result.error?.message||'요청을 처리하지 못했습니다.');e.status=response.status;e.code=result.error?.code;throw e;}
 return result.data;
}
export function acceptSession(value) {sessionRevision++;auth=value;globalThis.dispatchEvent?.(new CustomEvent('care:session',{detail:auth}));return value;}
export function refreshSession() {
 if(pendingSession)return pendingSession;
 const revision=sessionRevision;
 pendingSession=(async()=>{try{const value=await api('/api/auth/session');return revision===sessionRevision?acceptSession(value):auth;}catch(e){if(e.status===401)return revision===sessionRevision?acceptSession(null):auth;throw e;}finally{pendingSession=null;}})();
 return pendingSession;
}
export async function login(body){return acceptSession(await api('/api/auth/login',{method:'POST',body}));}
export async function signup(body){const value=await api('/api/auth/signup',{method:'POST',body});acceptSession(value);return value;}
export async function logout(){await api('/api/auth/logout',{method:'POST',body:{}});acceptSession(null);}
const SOCIAL_PROOF=/^[A-Za-z0-9_-]{43}$/;
const NATIVE_AUTH_STORAGE='careNativeAuth:v1';
const encodeSocialProof=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const nativeAndroidApp=()=>typeof navigator!=='undefined'&&navigator.userAgent.includes('AdMobNative/1')&&location.origin==='https://dolbomhannun.kr';
async function finishSocial(code,verifier,returnTo) {
 if(!SOCIAL_PROOF.test(code)||!SOCIAL_PROOF.test(verifier))throw new Error('잘못된 인증 응답입니다.');
 const exchanged=await fetch(`${ACCOUNT_BASE}/api/connect/exchange`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({site:'homecare',origin:location.origin,code,verifier}),cache:'no-store'}),value=await exchanged.json().catch(()=>({}));
 if(!exchanged.ok||!SOCIAL_PROOF.test(value.accessToken||''))throw new Error(value.message||'한눈 계정 로그인을 완료하지 못했습니다.');
 const result=await api('/api/auth/common',{method:'POST',body:{accessToken:value.accessToken}});acceptSession(result);
 location.href=result.user.onboarding==='complete'?safeReturn(returnTo):`care-account.html?view=complete&return=${encodeURIComponent(safeReturn(returnTo))}`;
 return result;
}
export async function startSocial(provider,returnTo='care-account.html') {
 if(!['google','kakao','naver'].includes(provider))throw new Error('지원하지 않는 SNS 로그인입니다.');
 const nativeApp=nativeAndroidApp(),popup=nativeApp?null:window.open('about:blank','_blank','popup,width=480,height=780');
 if(!nativeApp&&!popup)throw new Error('로그인 팝업을 허용해 주세요.');
 try {
  const verifier=encodeSocialProof(crypto.getRandomValues(new Uint8Array(32))),challenge=encodeSocialProof(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)))),requestId=encodeSocialProof(crypto.getRandomValues(new Uint8Array(32)));
  const connect=new URL('/connect',ACCOUNT_BASE);connect.search=new URLSearchParams({site:'homecare',origin:location.origin,challenge,request:requestId,provider,...(nativeApp?{transport:'android'}:{})});
  if(nativeApp){
   localStorage.setItem(NATIVE_AUTH_STORAGE,JSON.stringify({requestId,verifier,returnTo:safeReturn(returnTo),createdAt:Date.now()}));
   location.assign(connect.href);
   return {nativePending:true};
  }
  const code=await new Promise((resolve,reject)=>{let settled=false,timer,watch;const cleanup=()=>{removeEventListener('message',receive);clearTimeout(timer);clearInterval(watch);};const stop=error=>{if(settled)return;settled=true;cleanup();try{popup.close();}catch{}reject(error);};const receive=event=>{if(event.source!==popup||event.origin!==new URL(ACCOUNT_BASE).origin||event.data?.type!=='softm:authorization'||event.data?.requestId!==requestId)return;settled=true;cleanup();resolve(event.data.code);};addEventListener('message',receive);timer=setTimeout(()=>stop(new Error('로그인 시간이 만료됐습니다.')),300000);watch=setInterval(()=>{if(popup.closed)stop(new Error('로그인 창이 닫혔습니다.'));},700);popup.location.assign(connect.href);});
  const result=await finishSocial(code,verifier,returnTo);try{popup.close();}catch{}return result;
 } catch(error) {try{popup.close();}catch{}throw error;}
}
export async function resumeNativeSocial() {
 const fields=new URLSearchParams(location.hash.slice(1));
 if(fields.get('nativeAuth')!=='1')return null;
 history.replaceState(null,'',location.pathname+location.search);
 let pending;try{pending=JSON.parse(localStorage.getItem(NATIVE_AUTH_STORAGE)||'null');}catch{pending=null;}
 localStorage.removeItem(NATIVE_AUTH_STORAGE);
 const request=fields.get('request'),code=fields.get('code'),error=fields.get('error');
 if(!pending||!SOCIAL_PROOF.test(pending.requestId)||pending.requestId!==request||!SOCIAL_PROOF.test(pending.verifier)||!Number.isFinite(pending.createdAt)||Date.now()-pending.createdAt<0||Date.now()-pending.createdAt>300000)throw new Error('로그인 요청이 만료됐습니다. 다시 시도해 주세요.');
 if(error==='cancelled')throw new Error('로그인을 취소했습니다.');
 if(error||!SOCIAL_PROOF.test(code))throw new Error('로그인을 완료하지 못했습니다. 다시 시도해 주세요.');
 return finishSocial(code,pending.verifier,pending.returnTo);
}
export function safeReturn(value){try{const url=new URL(value||'care-account.html',location.href);return url.origin===location.origin&&/\/(?:index|care-[\w-]+|institution-[\w-]+)\.html$/.test(url.pathname)?url.pathname+url.search+(url.pathname.endsWith('/care-account.html')&&url.hash==='#careRecipient'?'#careRecipient':''):'care-account.html';}catch{return 'care-account.html';}} // SOFTM-RECIPIENT-RETURN 날짜:20261121 : 로그인 뒤 명시적인 대상자 입력 위치만 보존하며 외부 주소와 기타 해시는 계속 차단
export async function saveBlob(blob,name){
 if(typeof globalThis.hannunSaveFile==='function'){
  if(blob.size>10*1024*1024)throw new Error('10MB 이하 파일을 저장할 수 있습니다.');
  const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(new Error('파일을 읽지 못했습니다.'));reader.readAsDataURL(blob);});
  if(!globalThis.hannunSaveFile({name,type:blob.type.split(';')[0],base64:data}))throw new Error('파일 저장을 취소했거나 완료하지 못했습니다.');
  return;
 }
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export async function download(path,name){await saveBlob(await api(path,{blob:true}),name);}
/** SOFTM-MEMBERS END */
