// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch(); const errs = [];
  // 운영체제 설정을 따름
  const ctx = await b.newContext({ colorScheme: 'dark', viewport: { width: 1300, height: 800 } });
  const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  const bg = () => page.evaluate(() => getComputedStyle(document.querySelector('.score-paper')).backgroundColor);
  assert.equal(await bg(), 'rgb(35, 37, 39)');
  await page.click('button[title="밝은 화면으로"]');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
  assert.equal(await bg(), 'rgb(255, 255, 255)');
  await page.reload(); await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light', 'choice persists');
  // 모드 버튼 = 단축키와 같은 동작
  await page.evaluate(() => localStorage.setItem('tabEditorScore', JSON.stringify({ version: 2, bpm: 120, measures: [{ id: 1, timeSig: { num: 4, den: 4 }, beats: [{ time: 0, duration: 48, notes: { 1: 3 } }] }] })));
  await page.reload(); await page.waitForTimeout(100);
  await page.click('button[title^="선택 모드"]');
  assert.equal(await page.$eval('button[title^="선택 모드"]', e => e.getAttribute('aria-pressed')), 'true');
  assert.equal(await page.$eval('button[title^="선택한 노트 길이를"]', e => e.disabled), false);
  assert.ok(await page.$('rect[style*="var(--accent)"]'), 'nearest note selected');
  await page.keyboard.press('`');
  assert.equal(await page.$eval('button[title^="입력 모드"]', e => e.getAttribute('aria-pressed')), 'true');
  // 상태 줄 오류 메시지
  await page.click('button[title^="TAB 입력 모드"]'); await page.click('button[title^="입력 모드"]');
  await page.click('button[title^="선택 모드"]'); await page.keyboard.press('ArrowDown');
  for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowDown');
  const msg = await page.$eval('.status-message', e => ({ t: e.textContent, err: e.classList.contains('error') }));
  console.log('status:', JSON.stringify(msg));
  assert.ok(msg.err && msg.t.length > 0);
  // 단축키 안내: 열고 Esc로 닫기, 열려 있는 동안 편집 키 무시
  await page.click('button[title="단축키 안내"]');
  assert.ok(await page.$('.help-dialog'));
  const before = await page.evaluate(() => localStorage.getItem('tabEditorScore'));
  await page.keyboard.press('`'); await page.keyboard.press('Delete');
  assert.equal(await page.evaluate(() => localStorage.getItem('tabEditorScore')), before);
  await page.keyboard.press('Escape');
  assert.equal(await page.$('.help-dialog'), null);
  await page.click('button[title="단축키 안내"]'); await page.waitForTimeout(50);
  await page.screenshot({ path: output('help_light.png') });
  assert.ok(!errs.length, errs.join('\n')); console.log('theme/mode/help tests passed'); await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
