// 실행: npm test (tests/README.md 참고)
// 녹음 지연 맞추기 (MIC_PLAN.md 4단계): 상태 줄 "녹음 지연" 버튼 → 창에서 슬라이더·숫자 칸으로 조절
//   - 값은 브라우저에 기억, 범위 ±0.5초, 창이 열려 있는 동안 편집 키는 막힘, Esc·Enter·닫기로 닫힘, 바뀌었으면 알림
//   - 녹음에 적용: 120 BPM(박 0.5초)에서 카운트인 끝 0.5·1.0·1.5초에 건반을 누르면 지연 0은 2·3·4박, 지연 0.5초는 1·2·3박
//   - 밝은·어두운 스크린샷 (latency-light.png, latency-dark.png)
const { BASE_URL, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
const { scoreNotes } = require('./support/fakeMic.cjs');

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(200);
  await page.evaluate(() => document.fonts.ready);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
  const status = () => page.textContent('.status-message');
  const button = '.record-latency-button';
  const dialog = '.latency-dialog';
  const numberBox = 'input[aria-label="녹음 지연 (초) 숫자"]';
  const shown = async () => (await page.textContent(button)).replace(/\s+/g, ' ').trim();

  // 버튼: 처음 0.00초, 누르면 창이 열리고 슬라이더에 포커스
  assert.equal(await shown(), '녹음 지연 0.00초');
  await page.click(button);
  assert.ok(await page.$(dialog), 'dialog open');
  assert.equal(await page.evaluate(() => document.activeElement.type), 'range');
  // 슬라이더 → 0.01초씩, 버튼에도 바로 보임
  for (let i = 0; i < 5; i += 1) await page.keyboard.press('ArrowRight');
  assert.equal(await page.inputValue(numberBox), '0.05');
  assert.equal(await shown(), '녹음 지연 0.05초');
  // 숫자 칸: 직접 입력, ↑↓ 0.01초, 범위 밖은 끝 값으로
  await page.fill(numberBox, '0.3');
  assert.equal(await shown(), '녹음 지연 0.30초');
  await page.focus(numberBox); await page.keyboard.press('ArrowUp');
  assert.equal(await page.inputValue(numberBox), '0.31');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  assert.equal(await page.inputValue(numberBox), '0.29');
  await page.fill(numberBox, '9');
  assert.equal(await shown(), '녹음 지연 0.50초');
  await page.fill(numberBox, '-0.8');
  assert.equal(await shown(), '녹음 지연 -0.50초');
  await page.fill(numberBox, '0.3');
  // 열려 있는 동안 편집 키는 막힘
  await page.click(`${dialog} h2`);
  await page.keyboard.press('q');
  assert.equal(scoreNotes(await saved()).length, 0, 'keys blocked while open');
  await page.screenshot({ path: output('latency-light.png') });
  // Esc로 닫힘 + 알림, 브라우저에 기억
  await page.keyboard.press('Escape');
  assert.equal(await page.$(dialog), null);
  assert.ok(/녹음 지연을 0\.30초로 맞췄습니다/.test(await status()), await status());
  assert.equal(await page.evaluate(() => localStorage.getItem('tabEditorRecordLatency')), '0.3');
  await page.reload(); await page.waitForTimeout(200);
  assert.equal(await shown(), '녹음 지연 0.30초', 'remembered');
  // 바꾸지 않고 닫으면 알림 없음 (Enter로 닫기)
  await page.click(button);
  await page.keyboard.press('Enter');
  assert.equal(await page.$(dialog), null);
  assert.ok(!/녹음 지연을/.test((await status()) || ''));

  // 녹음에 적용: 지연 0 → 2·3·4박, 지연 0.5초 → 1·2·3박 (누르는 때를 0.5초 앞으로 당김)
  const recordKeys = async () => {
    await page.click('button[title*="실시간 녹음"]');
    await page.waitForTimeout(2000 + 100 + 500); // 카운트인 2초 + 시작 여유 0.1초 + 0.5초
    for (const k of ['q', 'w', 'e']) { await page.keyboard.press(k); await page.waitForTimeout(500); }
    await page.click('body', { position: { x: 5, y: 5 } });
    await page.keyboard.press(' ');
    await page.waitForTimeout(300);
    return scoreNotes(await saved()).map(n => [n.pitch, n.abs]);
  };
  const setLatency = async (v) => {
    await page.click(button);
    await page.fill(numberBox, String(v));
    await page.click('.latency-dialog-ok');
  };
  await page.click('body', { position: { x: 5, y: 5 } });
  // 페이지를 연 뒤 첫 소리는 컴퓨터에 따라 시계가 늦게 돌기 시작해서(노트북에서 0.5초쯤) 누르는 때를 맞출 수 없음
  // → 재생을 한 번 해서 소리를 깨워 둠
  await page.keyboard.press(' '); await page.waitForTimeout(1500);
  await page.keyboard.press(' '); await page.waitForTimeout(300);
  await setLatency(0);
  assert.deepEqual(await recordKeys(), [[60, 48], [62, 96], [64, 144]], 'latency 0');
  await page.keyboard.press('Control+z'); await page.waitForTimeout(200);
  assert.equal(scoreNotes(await saved()).length, 0);
  await setLatency(0.5);
  assert.deepEqual(await recordKeys(), [[60, 0], [62, 48], [64, 96]], 'latency 0.5');

  // 어두운 화면의 창
  await page.evaluate(() => localStorage.setItem('tabEditorTheme', 'dark')); await page.reload(); await page.waitForTimeout(300);
  await page.click(button);
  await page.screenshot({ path: output('latency-dark.png') });
  await page.keyboard.press('Escape');

  assert.ok(errs.length === 0, errs.join('\n'));
  console.log('record latency UI tests passed');
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
