// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const page = await b.newPage({ viewport: { width: 1400, height: 700 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL); await page.evaluate(() => localStorage.clear()); await page.reload();
  assert.equal(await page.$('input[type=range]'), null); // 기본음일 땐 안 보임
  await page.click('button[title="음색: 기타음"]');
  const slider = await page.$('input[type=range]');
  assert.equal(await slider.inputValue(), '15');
  await slider.fill('60'); await page.waitForTimeout(50);
  assert.equal(await page.evaluate(() => localStorage.getItem('tabEditorToneBrightness')), '60');
  await page.reload();
  assert.equal(await (await page.$('input[type=range]')).inputValue(), '60');
  await page.screenshot({ path: output('shot_slider.png'), clip: { x: 40, y: 40, width: 1100, height: 60 } });
  assert.ok(!errs.length, errs.join('\n')); console.log('slider tests passed'); await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
