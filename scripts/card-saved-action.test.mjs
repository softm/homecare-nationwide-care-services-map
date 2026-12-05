import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../map-experience.css', import.meta.url), 'utf8');
const experience = fs.readFileSync(new URL('../map-experience.js', import.meta.url), 'utf8');
const listMode = fs.readFileSync(new URL('../care-list-mode.css', import.meta.url), 'utf8');
const controls = fs.readFileSync(new URL('../stitch-controls.js', import.meta.url), 'utf8');

test('PC 카드에서 담은 기관 보기 동작과 축소된 담기 폭을 명확히 표시한다', () => {
  assert.match(html, /data-popup-saved aria-label="담은 기관 보기"><span>담은기관<br>보기<\/span><\/button>\$\{CareMapExperience\.button\(c,true\)\}/);
  assert.match(html, /map-experience\.css\?v=20261206-save-right1/);
  assert.match(html, /stitch-desktop\.css\?v=20261206-save-right1/);
  assert.match(html, /map-experience\.js\?v=20261206-basket-highlight1/);
  assert.match(html, /care-list-mode\.css\?v=20261206-basket-highlight1/);
  assert.match(css, /grid-template-columns:minmax\(0,1fr\) 70px/);
  assert.match(css, /\[data-popup-saved\] > span \{[^}]*line-height:1\.15/);
});

test('담기와 빼기는 더하기·체크 아이콘, 행동 문구와 선택 카드 하이라이트로 구분한다', () => {
  assert.match(experience, /active \? '빼기' : '담기'/);
  assert.match(experience, /active \? '✓ 비교에서 빼기' : '\+ 비교에 담기'/);
  assert.match(css, /M5 12h14M12 5v14/);
  assert.match(css, /m5 12 4 4L19 6/);
  assert.match(listMode, /\.row:has\(\.care-basket-button\[aria-pressed="true"\]\)/);
  assert.match(listMode, /background:#f5f1e9/);
  assert.match(listMode, /outline:3px solid #1b66dc/);
});

test('전화번호를 카드에 표시하고 한 번 누르면 실제 tel 링크로 연결한다', () => {
  assert.match(html, /stitch-controls\.js\?v=20261205-phone-number-only1/);
  assert.match(controls, /link\.href = `tel:\$\{number\}`/);
  assert.match(controls, /link\.textContent = phone/);
  assert.doesNotMatch(controls, /link\.textContent = `\$\{phone\} 전화하기`/);
  assert.match(controls, /link\.setAttribute\('aria-label', `\$\{phone\}로 전화하기`\)/);
  assert.match(controls, /root\.location\.href = hydrated\.href/);
});

test('동적 목록에도 전화 링크를 채우고 미공개·실패 상태를 구분한다', () => {
  assert.match(controls, /new MutationObserver\(hydratePhones\)/);
  assert.match(controls, /전화번호 미공개/);
  assert.match(controls, /전화번호 다시 확인/);
  assert.match(controls, /care:phone-click/);
});
