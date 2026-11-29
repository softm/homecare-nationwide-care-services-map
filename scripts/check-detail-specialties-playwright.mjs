/** SOFTM-DETAIL-SPECIALTIES START 날짜:20261129 : 실제 제공 서비스 한 줄과 펼친 유형·기준일을 검증 */
import assert from 'node:assert/strict';

async function verifyDetailOrder(page, { hospital, scored, out, name, width }) {
 const sheet = page.locator('#detailSheet');
 const summary = sheet.locator('#detailDecision');
 const evidence = sheet.locator('.detail-view:visible .care-detail-evidence');
 const contact = sheet.locator('.detail-view:visible .care-detail-contact');
 await contact.waitFor({state:'visible'});
 /** SOFTM-MOBILE-DETAIL-READING START 날짜:20261129 : 기관 변경 후 고정 제목과 실제 표시 데이터가 같고 닫기와 수치가 작은 화면에서 읽히는지 확인 */
 if (width <= 1000) {
  assert.equal(await sheet.locator('.care-detail-toolbar #detailName').count(), 1, '제목 원본을 고정 헤더에서 사용');
  assert.equal(await sheet.locator('[id=detailName]').count(), 1);
  const close = await sheet.locator('#detailClose').boundingBox();
  assert.ok(close && close.width >= 44 && close.height >= 44);
  if (!hospital) {
   const positions = await summary.locator('.care-decision-evaluation dd').evaluateAll(cells => cells.map(cell => ({
    top: cell.getBoundingClientRect().top,
    size: parseFloat(getComputedStyle(cell).fontSize)
   })));
   assert.ok(positions.length === 2 && positions.every(value => value.size >= 20));
   assert.ok(Math.abs(positions[0].top - positions[1].top) < 2, '등급과 점수는 같은 줄에서 비교');
  }
 }
 /** SOFTM-MOBILE-DETAIL-READING END */
 const [evidenceBox, contactBox] = await Promise.all([evidence.boundingBox(), contact.boundingBox()]);
 assert.ok(evidenceBox && contactBox && evidenceBox.y + evidenceBox.height <= contactBox.y + 1, '기관 현황이 위치·연락처 위에 표시');
 const grade = summary.getByText('공단 평가등급', {exact:true});
 const score = summary.locator('.care-decision-score dt');
 const meter = summary.locator('.care-decision-score meter');
 if (hospital) {
  assert.equal(await grade.count(), 0, '요양병원에 공단 평가 미표시');
  assert.equal(await score.count(), 0, '요양병원에 공단 총점 미표시');
 } else {
  for (const label of [grade, score]) {
   const box = await label.boundingBox();
   assert.ok(box && box.y + box.height <= contactBox.y + 1, '등급·총점은 연락처보다 먼저 표시');
  }
 }
 if (scored) {
  assert.ok(await meter.isVisible(), '공단 총점이 있으면 점수 막대 표시');
  assert.equal(await meter.evaluate(element => element.value), 95.3);
 } else {
  assert.equal(await meter.count(), 0, '점수 자료가 없으면 막대를 그리지 않음');
 }
 assert.ok(await contact.locator('.care-contact-icon[data-icon=address]').isVisible(), '주소에 위치 아이콘 표시');
 assert.ok((await contact.locator('.care-detail-address-content').innerText()).trim(), '실제 주소 표시');
 for (const action of ['[data-care-nav]', '[data-care-address]', '[data-institution-share]']) {
  assert.ok(await contact.locator('.care-address-toolbar').locator(action).isVisible(), '길안내·주소 복사·공유 유지');
 }
 await contact.locator('.basic-live-loading').waitFor({state:'hidden'});
 for (const field of await contact.locator('.basic-live-item').all()) {
  assert.ok(await field.locator('dt .care-contact-icon[aria-hidden=true]').isVisible(), '제공된 연락정보는 아이콘과 텍스트로 표시');
  assert.ok((await field.locator('dt').innerText()).trim() && (await field.locator('dd').innerText()).trim());
 }
 if (scored && [390,1440].includes(width)) {
  await summary.screenshot({path:`${out}/${name}-${width}-evaluation.png`, animations:'disabled'});
  await contact.screenshot({path:`${out}/${name}-${width}-contact.png`, animations:'disabled'});
 }
}

export async function verifyDetailSpecialties(page, { expected, out, name, width }) {
 await verifyDetailOrder(page, {hospital: name === 'map-specialties-hospital', scored: name === 'map-specialties-multiple', out, name, width});
 const section = page.locator('#detailDecision details.care-detail-features');
 assert.equal(await page.evaluate(() => sessionStorage.getItem('careMatch:v1')), null, '맞춤조건 없이도 서비스 표시');
 if (!expected.length) {
  assert.equal(await section.count(), 0, '미등재·자료 실패·의료기관에는 빈 서비스 행 미표시');
  assert.doesNotMatch(await page.locator('#detailDecision').innerText(), /특화 없음|특화 미제공/);
  return { labels: [], section: false };
 }

 const toggle = section.locator('summary');
 const preview = toggle.locator('.care-feature-preview');
 const count = toggle.locator('.care-feature-count');
 const content = section.locator('.care-feature-content');
 const source = content.locator('.care-feature-source');
 await toggle.waitFor({state:'visible'});
 assert.equal(await toggle.locator('.care-feature-label').innerText(), '제공 서비스');
 assert.equal(await section.evaluate(element => element.open), false, '서비스 상세는 기본 접힘');
 assert.equal(await source.isVisible(), false, '닫힌 행에는 기준일 미표시');
 const previewText = (await preview.innerText()).trim();
 assert.ok(previewText, '첫 서비스의 실제 이름 표시');
 if (expected.length === 1) {
  assert.equal(previewText, '인지활동형 프로그램(주야간보호)');
  assert.equal(await count.count(), 0, '서비스 하나면 추가 개수 미표시');
 } else {
  assert.equal(previewText, '주야간보호 내 치매전담실');
  assert.equal((await count.innerText()).trim(), `외 ${expected.length - 1}개`);
 }
 const metrics = await toggle.evaluate(element => {
  const preview = element.querySelector('.care-feature-preview');
  return {
   fits: element.scrollWidth <= element.clientWidth + 1,
   tapHeight: element.getBoundingClientRect().height,
   closedHeight: element.parentElement.getBoundingClientRect().height,
   previewHeight: preview.getBoundingClientRect().height,
   lineHeight: parseFloat(getComputedStyle(preview).lineHeight)
  };
 });
 assert.ok(metrics.fits, '좁은 화면에서도 행이 가로로 넘치지 않음');
 assert.ok(metrics.tapHeight >= 44 && metrics.closedHeight <= 50, '기본 접힌 행은 44px 이상 터치 가능하고 한 행 높이로 유지');
 if (width >= 390) assert.ok(metrics.previewHeight <= metrics.lineHeight + 1, '기본 글자 크기에서 한 줄 요약');
 await toggle.screenshot({ path: `${out}/${name}-${width}-features.png`, animations: 'disabled' });

 await toggle.click();
 assert.equal(await section.evaluate(element => element.open), true, '누르면 상세 펼침');
 assert.ok(await source.isVisible(), '펼친 상태에서 공단 출처와 기준일 표시');
 assert.match(await source.innerText(), /공단 기관검색.*2026-09-04/);
 const services = content.locator('li');
 const labels = await services.locator('b').allTextContents();
 assert.deepEqual(labels, expected, '모든 공식 서비스명 표시');
 for (const item of await services.all()) {
  const label = await item.locator('b').innerText();
  if (label === '주야간보호기관 내 단기보호 시범사업') {
   assert.equal(await item.locator('span').count(), 0, '이름과 세부 유형이 같은 시범사업은 한 번만 표시');
  } else {
   const type = item.locator('span');
   assert.ok(await type.isVisible() && (await type.innerText()).trim(), '서비스별 실제 급여 유형 표시');
  }
 }
 assert.ok(await content.evaluate(element => element.scrollWidth <= element.clientWidth + 1), '긴 세부 유형의 가로 넘침 없음');
 assert.match(await content.innerText(), /현재 이용 대상·운영 일정은 기관에 확인/);
 await section.screenshot({ path: `${out}/${name}-${width}-feature-guide.png`, animations: 'disabled' });
 await toggle.focus();
 await page.keyboard.press('Enter');
 assert.equal(await section.evaluate(element => element.open), false, '키보드로 상세 접기');
 assert.equal(await source.isVisible(), false, '접으면 기준일 숨김');
 return { labels, preview: previewText, section: true, metrics };
}
/** SOFTM-DETAIL-SPECIALTIES END */
