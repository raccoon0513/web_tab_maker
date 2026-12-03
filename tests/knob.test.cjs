// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const page = await b.newPage({ viewport: { width: 1500, height: 700 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL); await page.evaluate(() => localStorage.clear()); await page.reload();
  assert.equal(await page.$('div[title^="High"]'), null); // 삼각파일 땐 EQ 숨김
  assert.equal(await page.$eval('button[title="음색: 삼각파"]', e => e.getAttribute('aria-pressed')), 'true');
  await page.click('button[title="음색: 기타음"]');
  assert.equal(await page.$eval('button[title="음색: 기타음"]', e => e.getAttribute('aria-pressed')), 'true');
  const eq = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorEq')));
  assert.deepEqual(await eq(), { low: 3, mid: -10, high: -18 });
  // 글꼴이 늦게 적용되면 툴바 글자 폭이 줄어 노브가 옮겨지므로, 글꼴을 기다리고 끌 때마다 위치를 다시 잰다
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(100);
  const knob = await page.$('div[title^="High"]');
  const dragKnob = async (dy) => {
    const box = await knob.boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + 10;
    await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx, cy + dy, { steps: 5 }); await page.mouse.up();
  };
  // 위로 50px 드래그 → +12dB (36dB 범위 / 150px)
  await dragKnob(-50);
  assert.equal((await eq()).high, -6);
  // 범위 밖으로 끌어도 +12에서 멈춤
  await dragKnob(-400);
  assert.equal((await eq()).high, 12);
  await knob.dblclick();
  assert.equal((await eq()).high, -18);
  // 노브를 만진 뒤에도 스페이스바가 재생을 토글 (노브가 포커스를 가져가지 않음)
  await page.evaluate(() => localStorage.setItem('tabEditorScore', JSON.stringify({ version: 2, bpm: 120, measures: [{ id: 1, timeSig: { num: 4, den: 4 }, beats: [{ time: 0, duration: 192, notes: { 1: 0 } }] }] })));
  await page.reload(); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(100);
  const k2 = await page.$('div[title^="Mid"]'); const b2 = await k2.boundingBox();
  await page.mouse.move(b2.x + 13, b2.y + 10); await page.mouse.down(); await page.mouse.move(b2.x + 13, b2.y + 30, { steps: 3 }); await page.mouse.up();
  await page.keyboard.press(' '); await page.waitForTimeout(300);
  const playing = await page.evaluate(() => document.querySelector('.playhead').style.display === 'block');
  assert.ok(playing, 'space should start playback after knob use');
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'BODY');
  await page.keyboard.press(' ');
  await page.screenshot({ path: output('shot_knob.png'), clip: { x: 40, y: 40, width: 1250, height: 60 } });
  assert.ok(!errs.length, errs.join('\n')); console.log('knob tests passed'); await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
