// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
// 악보 줄 폭이 창 폭을 따라가는지 볼 악보: 4/4 24마디 (8분음표 8개 마디 둘, 빈 마디 하나씩)
const eighths = Array.from({ length: 8 }, (_, i) => ({ time: i * 24, duration: 24, notes: [{ pitch: 64 + (i % 5), string: 1 }] }));
const SCORE = JSON.stringify({ version: 4, bpm: 100, measures: Array.from({ length: 24 }, (_, id) => ({ id, timeSig: { num: 4, den: 4 }, beats: id % 3 === 2 ? [] : eighths })) });
// 줄 폭, 종이 안쪽 폭, 작업 영역 가로 넘침, 첫 줄 마디 수 (둘 다 보기라 오선 + TAB = 마디마다 2)
const fitOf = (page) => page.evaluate(() => {
  const ws = document.querySelector('.workspace');
  const paper = document.querySelector('.score-paper');
  const s = getComputedStyle(paper);
  const first = document.querySelector('.score-line');
  return {
    line: first.getBoundingClientRect().width,
    room: paper.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight),
    overflow: ws.scrollWidth - ws.clientWidth,
    bars: first.querySelectorAll('.vf-stave').length / 2,
  };
});
(async () => {
  const b = await chromium.launch();
  const bars = [];
  for (const w of [900, 1200, 1600, 2000]) {
    const page = await b.newPage({ viewport: { width: w, height: 500 } });
    await page.goto(BASE_URL); await page.evaluate(() => { localStorage.clear(); localStorage.setItem('tabEditorTone', 'pluck'); }); await page.evaluate((s) => localStorage.setItem('tabEditorScore', s), SCORE); await page.reload(); await page.waitForTimeout(150);
    // 툴바 안 각 항목의 글자가 한 줄인지 (높이로 판단)
    const tall = await page.$$eval('.tab-toolbar button, .tab-toolbar span, .tab-toolbar label', els =>
      els.filter(e => e.offsetParent && e.getBoundingClientRect().height > 46).map(e => e.textContent.trim() + ':' + Math.round(e.getBoundingClientRect().height)));
    const rows = await page.$$eval('.tab-toolbar > *', els => [...new Set(els.map(e => Math.round(e.getBoundingClientRect().top)))].length);
    console.log(`width ${w}: tall items [${tall.join(', ')}], distinct item rows ${rows}`);
    assert.deepEqual(tall, []);
    await page.screenshot({ path: output(`wrap_${w}.png`), clip: { x: 0, y: 20, width: w, height: 170 } });
    // 악보 줄은 종이를 꽉 채우고(창 폭을 따라감) 옆으로 넘치지 않음
    const fit = await fitOf(page);
    console.log(`width ${w}: line ${Math.round(fit.line)}, bars per line ${fit.bars}`);
    assert.ok(Math.abs(fit.line - fit.room) < 1.5, `line fills paper ${fit.line} / ${fit.room}`);
    assert.equal(fit.overflow, 0, 'no sideways scroll');
    bars.push(fit.bars);
    if (w === 2000) {
      // 창을 줄이면 멈춘 뒤 다시 나눔, 아주 좁으면 최소 폭(420px)으로 두고 옆으로 스크롤
      await page.setViewportSize({ width: 1200, height: 500 }); await page.waitForTimeout(500);
      const narrow = await fitOf(page);
      assert.ok(Math.abs(narrow.line - narrow.room) < 1.5 && narrow.bars === bars[1], `resize to 1200: ${JSON.stringify(narrow)} vs ${bars[1]}`);
      await page.setViewportSize({ width: 400, height: 500 }); await page.waitForTimeout(500);
      const phone = await fitOf(page);
      assert.ok(phone.line === 420 && phone.overflow > 0 && phone.bars === 1, `phone: ${JSON.stringify(phone)}`);
    }
    await page.close();
  }
  // 넓은 창일수록 한 줄에 마디가 더 들어감
  assert.ok(bars.every((n, i) => i === 0 || n >= bars[i - 1]) && bars[3] > bars[0], `bars per line ${bars}`);
  console.log('wrap tests passed'); await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
