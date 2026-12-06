/** SOFTM-DETAIL-SPECIALTIES START 날짜:20261204 : 실제 제공기관 등록을 작은 배지로 표시하고 미등재는 단정하지 않는지 검증 */
import assert from 'node:assert/strict';

async function verifyDetailOrder(page, { hospital, scored, out, name, width }) {
 const sheet = page.locator('#detailSheet');
 const summary = sheet.locator('#detailDecision');
 /** SOFTM-DETAIL-TOOLBAR-ACTIONS START 날짜:20261204 : 확장·닫기 버튼을 우측의 얇은 조작 바로 유지하고 중복 지역 문구를 차단 */
 const toolbarMetrics = await sheet.locator('.care-detail-toolbar').evaluate(element => {
  const visibleButtons = [...element.querySelectorAll('button')].filter(button => getComputedStyle(button).display !== 'none');
  const toolbarBox = element.getBoundingClientRect();
  const lastBox = visibleButtons.at(-1)?.getBoundingClientRect();
  const previousBox = visibleButtons.at(-2)?.getBoundingClientRect();
  return {
   height: toolbarBox.height,
   rightGap: lastBox ? toolbarBox.right - lastBox.right : Infinity,
   buttonGap: lastBox && previousBox ? lastBox.left - previousBox.right : 0,
   hasRegion: Boolean(document.querySelector('#detailRegion'))
  };
 });
 assert.ok(toolbarMetrics.height <= 50, '상단 조작 바를 50px 이하로 압축');
 assert.ok(toolbarMetrics.rightGap <= 8, '마지막 조작 버튼을 오른쪽 끝에 배치');
 assert.ok(toolbarMetrics.buttonGap <= 4, '확장·닫기 버튼을 가까이 배치');
 assert.equal(toolbarMetrics.hasRegion, false, '중복 지역·시설유형 문구 제거');
 /** SOFTM-DETAIL-TOOLBAR-ACTIONS END */
 const evidence = sheet.locator('.detail-view:visible .care-detail-evidence');
 const contact = sheet.locator('.detail-view:visible .care-detail-contact');
 await contact.waitFor({state:'visible'});
 /** SOFTM-POPUP-REFERENCE-CARD START 날짜:20261206 : 핵심지표 다음에 대표사진이 이어지고 가로로 넘치지 않는지 검증 */
 const topSummary = sheet.locator('.care-detail-top-summary');
 const topMetrics = await topSummary.evaluate(element => {
  const entry = element.querySelector('[data-detail-page-entry]');
  const decision = element.querySelector('#detailDecision');
  return {
   fits: element.scrollWidth <= element.clientWidth + 1,
   decisionFirst: decision.compareDocumentPosition(entry) & Node.DOCUMENT_POSITION_FOLLOWING,
   photoLinks: entry.querySelectorAll('.care-detail-page-photo').length
  };
 });
 assert.ok(topMetrics.decisionFirst, '예상 빈자리·공단 평가를 대표사진보다 먼저 배치');
 assert.equal(topMetrics.fits, true, '상단 통합 카드가 가로로 넘치지 않음');
 const vacancyTotal = summary.locator('.care-decision-highlight-vacancy dd span');
 if (await vacancyTotal.count()) {
  const totalMetrics = await vacancyTotal.evaluate(element => {
   const style = getComputedStyle(element), card = element.closest('.care-decision-highlight');
   return {
    fontSize: parseFloat(style.fontSize),
    fontWeight: parseInt(style.fontWeight, 10),
    color: style.color,
    fits: card.scrollWidth <= card.clientWidth + 1
   };
  });
  assert.ok(totalMetrics.fontSize >= 16, '총인원을 16px 이상으로 표시');
  assert.ok(totalMetrics.fontWeight >= 700, '총인원을 굵게 표시');
  assert.equal(totalMetrics.color, 'rgb(79, 72, 66)', '총인원을 짙은 색으로 표시');
  assert.equal(totalMetrics.fits, true, '총인원 강조 뒤에도 빈자리 카드가 넘치지 않음');
 }
 /** SOFTM-POPUP-REFERENCE-CARD END */
 /** SOFTM-DETAIL-NAME-FULL-LINK START 날짜:20261204 : 기관명과 전체 상세 보기가 한 행 안에서 넘치지 않는지 검증 */
 const titleRow = sheet.locator('.care-detail-name-bar');
 const titleMetrics = await titleRow.evaluate(element => {
  const title = element.querySelector('#detailName');
  const actions = element.querySelector('#detailFullPage');
  const titleBox = title.getBoundingClientRect();
  const actionBox = actions.getBoundingClientRect();
  return {
   fits: element.scrollWidth <= element.clientWidth + 1,
   sameLine: Math.abs((titleBox.top + titleBox.height / 2) - (actionBox.top + actionBox.height / 2)) < 3,
   actionsAfterTitle: actionBox.left >= titleBox.left + titleBox.width - 1,
   titleWhiteSpace: getComputedStyle(title).whiteSpace,
   actionText: actions.textContent.trim(),
   actionHref: actions.getAttribute('href')
  };
 });
 assert.equal(titleMetrics.actionText, '전체 상세 보기', '제목 행에 전체 상세 보기 표시');
 assert.match(titleMetrics.actionHref, /^care-facility\.html\?/);
 assert.equal(titleMetrics.sameLine, true, '기관명과 전체 상세 버튼을 같은 줄에 정렬');
 assert.equal(titleMetrics.actionsAfterTitle, true, '전체 상세 버튼을 기관명 오른쪽에 배치');
 assert.equal(titleMetrics.fits, true, '좁은 화면에서도 제목 행이 가로로 넘치지 않음');
 assert.notEqual(titleMetrics.titleWhiteSpace, 'nowrap', '긴 기관명은 버튼을 유지하며 필요한 만큼 줄바꿈');
 /** SOFTM-DETAIL-NAME-FULL-LINK END */
 /** SOFTM-MOBILE-DETAIL-READING START 날짜:20261129 : 기관 변경 후 고정 제목과 실제 표시 데이터가 같고 닫기와 수치가 작은 화면에서 읽히는지 확인 */
 if (width <= 1000) {
  assert.equal(await sheet.locator('.care-detail-name-bar #detailName').count(), 1, '제목 원본을 전체 상세 행동과 같은 헤더 행에서 사용');
  assert.equal(await sheet.locator('[id=detailName]').count(), 1);
  const close = await sheet.locator('#detailClose').boundingBox();
  assert.ok(close && close.width >= 44 && close.height >= 44);
  if (!hospital) {
   const positions = await summary.locator('.care-decision-highlight dd > b').evaluateAll(cells => cells.map(cell => ({
    top: cell.getBoundingClientRect().top,
    bottom: cell.getBoundingClientRect().bottom,
    size: parseFloat(getComputedStyle(cell).fontSize)
   })));
   assert.ok(positions.length >= 1 && positions.every(value => value.size >= 17));
  }
 }
 /** SOFTM-MOBILE-DETAIL-READING END */
 const [evidenceBox, contactBox] = await Promise.all([evidence.boundingBox(), contact.boundingBox()]);
 assert.ok(evidenceBox && contactBox && evidenceBox.y + evidenceBox.height <= contactBox.y + 1, '기관 현황이 위치·연락처 위에 표시');
 const grade = summary.getByText('공단 평가', {exact:true});
 const score = summary.locator('.care-decision-score-value');
 if (hospital) {
  assert.equal(await grade.count(), 0, '요양병원에 공단 평가 미표시');
  assert.equal(await score.count(), 0, '요양병원에 공단 총점 미표시');
 } else {
  for (const label of [grade, score]) {
   const box = await label.boundingBox();
   assert.ok(box && box.y + box.height <= contactBox.y + 1, '등급·총점은 연락처보다 먼저 표시');
  }
 }
 if (scored) assert.match(await score.innerText(), /95\.30점/,'공단 총점이 있으면 평가 카드에 숫자로 표시');
 else assert.match(await score.innerText(), /총점 미공개/,'점수 자료가 없으면 미공개로 표시');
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
 /** SOFTM-DETAIL-TAB-STICKY START 날짜:20261204 : 두 주 탭 모두 같은 위치에서 상단에 붙고 세부 탭 가로 이동이 세로 위치를 바꾸지 않는지 검증 */
 if (!hospital) {
  const scroll = sheet.locator('.care-detail-scroll');
  await scroll.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await sheet.locator('#detailTabOfficial').click();
  await page.waitForTimeout(50);
  const officialPosition = await sheet.evaluate(element => {
   const scrollElement=element.querySelector('.care-detail-scroll'),tabs=element.querySelector('.detail-main-tabs');
   return {scrollTop:scrollElement.scrollTop,expected:element.querySelector('#detailBody').offsetTop,delta:tabs.getBoundingClientRect().top-scrollElement.getBoundingClientRect().top};
  });
  assert.ok(Math.abs(officialPosition.scrollTop-officialPosition.expected)<2, '공단 상세도 주 탭 시작 위치로 이동');
  assert.ok(Math.abs(officialPosition.delta)<2, '공단 상세 주 탭이 상단에 붙음');
  await scroll.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await sheet.locator('#detailTabBasic').click();
  const basicPosition = await sheet.evaluate(element => {
   const scrollElement=element.querySelector('.care-detail-scroll'),tabs=element.querySelector('.detail-main-tabs');
   return {scrollTop:scrollElement.scrollTop,expected:element.querySelector('#detailBody').offsetTop,delta:tabs.getBoundingClientRect().top-scrollElement.getBoundingClientRect().top};
  });
  assert.ok(Math.abs(basicPosition.scrollTop-basicPosition.expected)<2, '한눈 요약도 주 탭 시작 위치로 이동');
  assert.ok(Math.abs(basicPosition.delta)<2, '한눈 요약 주 탭이 상단에 붙음');
 }
 /** SOFTM-DETAIL-TAB-STICKY END */
 if (scored && [390,1440].includes(width)) {
  await summary.screenshot({path:`${out}/${name}-${width}-evaluation.png`, animations:'disabled'});
  await contact.screenshot({path:`${out}/${name}-${width}-contact.png`, animations:'disabled'});
 }
}

export async function verifyDetailSpecialties(page, { expected, out, name, width }) {
 await verifyDetailOrder(page, {hospital: name === 'map-specialties-hospital', scored: name === 'map-specialties-multiple', out, name, width});
 const section = page.locator('#detailDecision .care-detail-features');
 assert.equal(await page.evaluate(() => sessionStorage.getItem('careMatch:v1')), null, '맞춤조건 없이도 서비스 표시');
 if (!expected.length) {
  assert.equal(await section.count(), 0, '미등재·자료 실패·의료기관에는 빈 서비스 행 미표시');
  assert.doesNotMatch(await page.locator('#detailDecision').innerText(), /특화 없음|특화 미제공/);
  return { labels: [], section: false };
 }
 await section.waitFor({state:'visible'});
 const badges = section.locator('.care-feature-badge');
 assert.equal(await badges.count(), expected.length, '확인된 서비스 수만큼 배지 표시');
 const labels = await badges.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label') || ''));
 const titles = await badges.evaluateAll(nodes => nodes.map(node => node.getAttribute('title')));
 expected.forEach(label => assert.ok(labels.some(value => value.includes(label)), `${label} 공식 명칭 유지`));
 assert.ok(titles.every(value => value===null), '콘텐츠를 가리는 브라우저 기본 툴팁 제거');
 if (expected.includes('인지활동형 프로그램 제공기관')) assert.ok((await badges.allTextContents()).includes('인지활동형 프로그램 제공'));
 const metrics = await section.evaluate(element => {
  const badgeHeights = [...element.querySelectorAll('.care-feature-badge')].map(badge => badge.getBoundingClientRect().height);
  return {
   fits: element.scrollWidth <= element.clientWidth + 1,
   maxBadgeHeight: Math.max(...badgeHeights),
   hasDetails: !!element.querySelector('details,summary,.care-feature-content')
  };
 });
 assert.ok(metrics.fits, '좁은 화면에서도 배지가 가로로 넘치지 않음');
 assert.ok(metrics.maxBadgeHeight <= 36, '배지는 본문을 밀어내지 않는 압축 높이 유지');
 assert.equal(metrics.hasDetails, false, '넓은 펼침 영역 제거');
 await section.screenshot({ path: `${out}/${name}-${width}-features.png`, animations: 'disabled' });
 return { labels, section: true, metrics };
}
/** SOFTM-DETAIL-SPECIALTIES END */
