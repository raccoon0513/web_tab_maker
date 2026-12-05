// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } }); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL);
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('tabEditorScore', JSON.stringify({ version: 3, bpm: 240, measures: [
    { id: 1, timeSig: { num: 4, den: 4 }, beats: [0, 48, 96, 144].map(t => ({ time: t, duration: 48, notes: [{ pitch: 64, string: 1 }, { pitch: 45, string: 5 }] })) },
    { id: 2, timeSig: { num: 4, den: 4 }, beats: [{ time: 0, duration: 192, notes: [{ pitch: 55, string: 3 }] }] }] })); });
  await page.reload(); await page.waitForTimeout(300);
  const staves = () => page.evaluate(() => document.querySelectorAll('.vf-layer .vf-stave').length);
  // 기본: 높은음 → 오선 2마디 + TAB 2마디
  assert.ok(await page.isVisible('button:text-is("높은음")')); assert.ok(!(await page.isVisible('select[aria-label="큰보표 나누는 음"]')));
  assert.equal(await staves(), 4);
  await page.click('button:text-is("큰보표")'); await page.waitForTimeout(100);
  assert.equal(await staves(), 6, 'grand: two staves per measure + TAB');
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('tabEditorNotation'))).grand, true);
  // 나눔 기본 C4: A2(45)는 아래, E4(64)는 위, G3(55)는 아래 → G3으로 바꾸면 위
  await page.selectOption('select[aria-label="큰보표 나누는 음"]', '55'); await page.waitForTimeout(100);
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('tabEditorNotation'))).split, 55);
  await page.reload(); await page.waitForTimeout(200);
  assert.equal(await staves(), 6, 'grand persisted'); assert.equal(await page.inputValue('select[aria-label="큰보표 나누는 음"]'), '55');
  // TAB 보기·튜토에서는 스위치 숨김
  await page.click('button:text-is("TAB")'); assert.ok(!(await page.isVisible('button:text-is("큰보표")')));
  await page.click('button:text-is("튜토")'); assert.ok(!(await page.isVisible('button:text-is("큰보표")')));
  for (const v of ['오선보', '둘 다']) {
    await page.click(`button:text-is("${v}")`); await page.click('button:text-is("입력")');
    const pt = await page.evaluate(() => { const t = [...document.querySelectorAll('.score-overlay text')].find(e => e.textContent === '2').getBoundingClientRect(); const s = document.querySelector('.score-overlay').getBoundingClientRect(); return { x: t.x + 40, y: s.y + s.height * 0.5 }; });
    await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(80);
    assert.ok(/위치\s*2마디/.test(await page.textContent('.statusbar')), v + ' click');
    await page.click('button[title="처음부터 재생"]'); await page.waitForTimeout(300);
    const ph = await page.evaluate(() => { const p = document.querySelector('.playhead').getBoundingClientRect(); const staves = [...document.querySelectorAll('.vf-stave')].map(s => s.getBoundingClientRect()); const top = Math.min(...staves.map(s => s.top)), bottom = Math.max(...staves.map(s => s.bottom)); return { top: p.top, bottom: p.bottom, sTop: top, sBottom: bottom }; });
    await page.click('button[title="정지 (Space)"]');
    assert.ok(ph.top <= ph.sTop + 2 && ph.bottom >= ph.sBottom - 2, v + ' playhead spans all staves ' + JSON.stringify(ph));
  }
  // 큰보표 두 오선은 각자 자기 길이로 (ACCOMP_PLAN.md 6장). 나눔은 위에서 G3(55)로 바꾼 그대로
  //   1마디: 왼손 온음표 화음(비트 길이 4분, sustain) + 오른손 4분음표 4개 → 아래 오선 온음표 하나
  //   2마디: 오른손만 → 아래 오선 온쉼표 하나 / 3마디: 왼손 한 음만 길게 → 위 오선 온쉼표, 아래 온음표
  await page.evaluate(() => {
    localStorage.setItem('tabEditorPianoKeys', '0'); localStorage.setItem('tabEditorChordQuantize', 'beat');
    const quarters = (extra) => [0, 48, 96, 144].map(t => ({ time: t, duration: 48, notes: [{ pitch: 72 + t / 48, string: 1 }, ...(t === 0 ? extra : [])] }));
    localStorage.setItem('tabEditorScore', JSON.stringify({ version: 4, bpm: 120, measures: [
      { id: 1, timeSig: { num: 4, den: 4 }, beats: quarters([{ pitch: 48, string: 5, sustain: 192 }, { pitch: 52, string: 4, sustain: 192 }]) },
      { id: 2, timeSig: { num: 4, den: 4 }, beats: quarters([]) },
      { id: 3, timeSig: { num: 4, den: 4 }, beats: [{ time: 0, duration: 48, notes: [{ pitch: 43, string: 6, sustain: 192 }] }] }] }));
  });
  await page.reload(); await page.waitForTimeout(300);
  // 오선(TAB 포함)마다 그 위에 그려진 음표·쉼표 수 (가로로 그 마디 안, 세로로 가장 가까운 오선)
  const perStave = () => page.evaluate(() => {
    const staves = [...document.querySelectorAll('.vf-layer .vf-stave')].map(s => s.getBoundingClientRect());
    const counts = staves.map(() => 0);
    document.querySelectorAll('.vf-layer .vf-stavenote').forEach((n) => {
      const r = n.getBoundingClientRect(); const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
      let best = -1, bd = Infinity;
      staves.forEach((s, i) => { if (cx < s.left || cx > s.right) return; const d = Math.abs(cy - (s.top + s.height / 2)); if (d < bd) { bd = d; best = i; } });
      if (best >= 0) counts[best]++;
    });
    return counts;
  });
  await page.click('button:text-is("오선보")'); await page.waitForTimeout(100);
  assert.deepEqual(await perStave(), [4, 1, 4, 1, 1, 1], 'staff only: each staff its own rhythm');
  await page.click('button:text-is("둘 다")'); await page.waitForTimeout(100);
  assert.deepEqual(await perStave(), [4, 1, 0, 4, 1, 0, 1, 1, 0], 'both: each staff its own rhythm, TAB untouched');
  // 오선보만 보기에서 3마디(왼손만, 2~4박은 두 오선 어디에도 새 기호가 없음): 커서가 박마다 오른쪽으로
  await page.click('button:text-is("오선보")'); await page.waitForTimeout(100);
  await page.click('body', { position: { x: 5, y: 5 } }); await page.keyboard.press('a');
  assert.equal(await page.locator('.chord-panel').count(), 1);
  const m3 = await page.evaluate(() => { const r = document.querySelectorAll('.vf-layer .vf-stave')[4].getBoundingClientRect(); return { x: r.x + 12, y: r.y + r.height / 2 }; });
  await page.mouse.click(m3.x, m3.y); await page.waitForTimeout(80);
  const where = async () => ({ pos: (await page.textContent('.statusbar')).match(/위치\s*(\d+마디 [\d.]+박)/)[1], x: Number(await page.getAttribute('.score-cursor', 'x')) });
  const steps = [await where()];
  for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(60); steps.push(await where()); }
  assert.deepEqual(steps.map(s => s.pos), ['3마디 1박', '3마디 2박', '3마디 3박', '3마디 4박'], JSON.stringify(steps));
  steps.slice(1).forEach((s, i) => assert.ok(s.x > steps[i].x + 5, 'cursor moves right ' + JSON.stringify(steps)));
  await page.screenshot({ path: output('grand-own-rhythm.png') });
  // 반주 만들기가 넣은 음(acc)은 높이와 상관없이 아래 오선 (ACCOMP_PLAN.md 4장): E4·C4 반주는 아래, G5 멜로디는 위
  await page.evaluate(() => {
    localStorage.setItem('tabEditorScore', JSON.stringify({ version: 4, bpm: 120, measures: [
      { id: 1, timeSig: { num: 4, den: 4 }, beats: [0, 48, 96, 144].map(t => ({ time: t, duration: 48, notes: [{ pitch: t ? 64 : 79, ...(t ? { acc: true } : { sustain: 192 }) }, ...(t ? [] : [{ pitch: 60, acc: true }])] })) }] }));
  });
  await page.reload(); await page.waitForTimeout(300);
  await page.click('button:text-is("오선보")'); await page.waitForTimeout(100);
  assert.deepEqual(await perStave(), [1, 4], 'acc notes on the lower staff');
  console.log(errs.join('\n') || 'grand staff tests passed'); await b.close();
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
