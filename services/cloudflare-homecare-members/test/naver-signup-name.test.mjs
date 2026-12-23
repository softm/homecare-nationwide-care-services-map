import test from 'node:test';
import assert from 'node:assert/strict';
import { environment,client } from './helpers.mjs';
import {random} from '../src/security.mjs';

function fixture(){
 const env=environment(),c=client(env),accessToken=random();let name='테스트 보호자';
 env.COMMON_ACCOUNT={async fetch(request){
  assert.equal(new URL(request.url).pathname,'/api/apps/homecare/session');
  assert.equal(request.headers.get('X-Homecare-Naver-Signup'),'1');
  if(request.headers.get('Authorization')!=='Bearer '+accessToken)return Response.json({error:'unauthorized'},{status:401});
  return Response.json({uid:'verified-naver-test',site:'homecare',...(name?{naverSignupName:name}:{})});
 }};
 const login=body=>c.call('/api/auth/common',{method:'POST',body:{accessToken,...body}});
 return {env,c,login,setName:value=>name=value};
}
test('trusted Naver name prefills only blank pending guardian, including a resumed signup',async()=>{
 const f=fixture();f.setName('');
 const first=await f.login({naverSignupName:'forged'});assert.equal(first.status,200);assert.equal(first.body.data.user.name,'');
 f.setName('테스트 보호자');
 const next=await f.login();assert.equal(next.body.data.user.id,first.body.data.user.id);assert.equal(next.body.data.user.name,'테스트 보호자');
 assert.equal((await f.c.call('/api/auth/session')).body.data.user.name,'테스트 보호자');
});
test('Naver trusted name never overwrites existing pending or completed member info',async()=>{
 const f=fixture();const first=await f.login();assert.equal(first.body.data.user.name,'테스트 보호자');
 f.setName('새 이름');assert.equal((await f.login()).body.data.user.name,'테스트 보호자');
 const done=await f.c.call('/api/auth/complete',{method:'POST',body:{name:'직접 선택한 이름',phone:'010-1234-5678',terms:true}});
 assert.equal(done.status,200);
 const again=await f.login();assert.equal(again.body.data.user.name,'직접 선택한 이름');assert.equal(again.body.data.user.phone,'010-1234-5678');assert.equal(again.body.data.user.onboarding,'complete');
});
test('other login without verified hint cannot prefill from client fields',async()=>{
 const f=fixture();f.setName('');const r=await f.login({name:'client name',naverSignupName:'client hint'});assert.equal(r.status,200);assert.equal(r.body.data.user.name,'');
});
