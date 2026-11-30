// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL);
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('tabEditorScore', JSON.stringify({ version: 3, bpm: 240, measures: [
    { id: 1, timeSig: { num: 4, den: 4 }, beats: [0, 48, 96, 144].map(t => ({ time: t, duration: 48, notes: [{ pitch: 64, string: 1 }] })) },
    { id: 2, timeSig: { num: 4, den: 4 }, beats: [{ time: 0, duration: 192, notes: [{ pitch: 55, string: 3 }] }] }] })); });
  await page.reload(); await page.waitForTimeout(300);
  const count = () => page.evaluate(() => ({ stave: document.querySelectorAll('.vf-layer .vf-stavenote').length, tab: document.querySelectorAll('.vf-layer .vf-tabnote').length }));
  // 기본 = 둘 다
  let c = await count(); assert.ok(c.stave > 0 && c.tab > 0, 'both: ' + JSON.stringify(c));
  await page.click('button:text-is("오선보")'); c = await count(); assert.ok(c.stave > 0 && c.tab === 0, 'staff: ' + JSON.stringify(c));
  await page.click('button:text-is("TAB")'); c = await count(); assert.ok(c.stave === 0 && c.tab > 0, 'tab: ' + JSON.stringify(c));
  assert.equal(await page.evaluate(() => localStorage.getItem('tabEditorView')), 'tab');
  await page.reload(); await page.waitForTimeout(300); c = await count(); assert.ok(c.stave === 0, 'view persisted');

  for (const v of ['오선보', '둘 다', 'TAB']) {
    await page.click(`button:text-is("${v}")`); await page.click('button:text-is("입력")');
    // 2마디 안쪽 클릭 → 커서가 2마디로
    const box = await page.evaluate(() => { const t = [...document.querySelectorAll('.score-overlay text')].find(e => e.textContent === '2').getBoundingClientRect(); const s = document.querySelector('.score-overlay').getBoundingClientRect(); return { x: t.x + 40, y: s.y + s.height * 0.6 }; });
    await page.mouse.click(box.x, box.y); await page.waitForTimeout(80);
    const status = await page.textContent('.statusbar');
    assert.ok(/2\s*마디|마디\s*2/.test(status), `${v} click → ${status}`);
    // 재생 중 플레이헤드가 악보 줄 안에 보이는지
    await page.click('button[title="처음부터 재생"]'); await page.waitForTimeout(400);
    const ph = await page.evaluate(() => { const p = document.querySelector('.playhead'); const r = p.getBoundingClientRect(); const l = document.querySelector('.score-line').getBoundingClientRect();
      return { shown: getComputedStyle(p).display !== 'none', inside: r.top >= l.top - 10 && r.bottom <= l.bottom + 10 && r.left > l.left, h: r.height }; });
    await page.click('button[title="정지 (Space)"]');
    assert.ok(ph.shown && ph.inside && ph.h > 20, `${v} playhead ${JSON.stringify(ph)}`);
  }

  // 성능: 200마디, 마디당 8음 화음
  await page.evaluate(() => { const ms = []; for (let i = 0; i < 200; i++) ms.push({ id: i + 1, timeSig: { num: 4, den: 4 }, beats: [0, 24, 48, 72, 96, 120, 144, 168].map(t => ({ time: t, duration: 24, notes: [{ pitch: 40 + (t / 24) % 5, string: 6 }, { pitch: 55, string: 3 }] })) });
    localStorage.setItem('tabEditorScore', JSON.stringify({ version: 3, bpm: 120, measures: ms })); });
  await page.reload(); await page.waitForTimeout(500);
  await page.click('button:text-is("둘 다")'); await page.click('button:text-is("입력")'); await page.click('body', { position: { x: 5, y: 5 } });
  const t0 = Date.now(); for (let i = 0; i < 5; i++) await page.keyboard.press('q');
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r())));
  console.log('200 measures, 5 edits:', Date.now() - t0, 'ms');
  console.log(errs.join('\n') || 'view mode tests passed'); await b.close();
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
