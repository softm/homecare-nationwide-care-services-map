import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = name => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

test('목록 반복 안내를 제거하고 배지 규격을 통일한다', () => {
  assert.doesNotMatch(read('care-service-facts.mjs'), /현재 이용 가능 여부·송영·비용은 기관에 확인해 주세요\./);
  for (const [file, selector] of [
    ['care-list-view.css', '.care-list-service'],
    ['care-decision-summary.css', '.care-decision-vacancy'],
    ['care-match.css', '.care-match-list-highlights span']
  ]) {
    const css = read(file);
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(css, new RegExp(`${escaped}\\s*\\{[^}]*min-height:26px[^}]*padding:4px 9px[^}]*border-radius:999px`));
  }
});
