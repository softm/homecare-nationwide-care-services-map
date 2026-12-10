/** SOFTM-SAVED-MAP 날짜:20261210 : 기존 주소의 유형 선택과 안전한 통합 작업공간 진입 검사 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {savedMapUrl} from '../care-saved-entry.mjs';
const base='https://dolbomhannun.kr/care-saved.html';
test('지정 유형을 유지하고 단일 기관 제한 없이 요청한 담은 목록에 진입한다',()=>{
 const url=new URL(savedMapUrl(base+'?type=home-care&institution=1&mode=list','daycare'));
 assert.equal(url.pathname,'/index.html');assert.equal(url.search,'?type=home-care&mode=list&workspace=saved');
});
test('유효한 최근 유형, 저장된 유형, 기본 유형 순으로 선택한다',()=>{
 assert.equal(new URL(savedMapUrl(base,'facility')).searchParams.get('type'),'facility');
 assert.equal(new URL(savedMapUrl(base+'?type=invalid','',type=>type==='home-care')).searchParams.get('type'),'home-care');
 assert.equal(new URL(savedMapUrl(base,'',()=>false)).searchParams.get('type'),'daycare');
});
