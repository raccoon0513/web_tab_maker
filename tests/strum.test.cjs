// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await b.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.addInitScript(() => {
    window.__starts = [];
    const orig = AudioScheduledSourceNode.prototype.start;
    AudioScheduledSourceNode.prototype.start = function (t) {
      if (this instanceof OscillatorNode && this.type === 'triangle') window.__starts.push({ t, f: this.frequency.value });
      return orig.apply(this, arguments);
    };
  });
  await page.goto(BASE_URL); await page.evaluate(() => localStorage.clear()); await page.reload();
  // 6음 화음 + 같은 줄 연속 음 + 빠른 16분 화음
  await page.evaluate(() => localStorage.setItem('tabEditorScore', JSON.stringify({ version: 2, bpm: 120, measures: [
    { id: 1, timeSig: { num: 4, den: 4 }, beats: [
      { time: 0, duration: 48, notes: { 1: 0, 2: 0, 3: 1, 4: 2, 5: 2, 6: 0 } },
      { time: 48, duration: 12, notes: { 1: 3, 2: 3, 3: 3 } },
    ] }] })));
  await page.reload();
  await page.click('button[title="처음부터 재생"]'); await page.waitForTimeout(500);
  const s = await page.evaluate(() => window.__starts);
  const midi = f => Math.round(69 + 12 * Math.log2(f / 440));
  const first = s.slice(0, 6), base = first[0].t;
  console.log('chord 1:', first.map(x => `${midi(x.f)}@${((x.t - base) * 1000).toFixed(1)}ms`).join('  '));
  const second = s.slice(6), b2 = second[0].t;
  console.log('16th chord:', second.map(x => `${midi(x.f)}@${((x.t - b2) * 1000).toFixed(1)}ms`).join('  '));
  assert.deepEqual(first.map(x => midi(x.f)), [40, 47, 52, 56, 59, 64]); // 6번줄 → 1번줄
  assert.ok(Math.abs((first[5].t - base) - 0.06) < 1e-6);                 // 12ms × 5
  // 16분음표(0.125초) 화음: 스트럼 전체가 음 길이의 40% 이하
  assert.ok(second[2].t - b2 <= 0.125 * 0.4 + 1e-6);
  await page.click('button[title="정지 (Space)"]');
  // 음색 토글 후 재생도 오류 없이
  await page.click('button[title="음색: 기타음"]');
  assert.equal(await page.evaluate(() => localStorage.getItem('tabEditorTone')), 'pluck');
  await page.click('button[title="처음부터 재생"]'); await page.waitForTimeout(400);
  await page.keyboard.press('q'); // 미리듣기도 줄 소리로
  assert.ok(!errs.length, errs.join('\n'));
  console.log('strum tests passed');
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
