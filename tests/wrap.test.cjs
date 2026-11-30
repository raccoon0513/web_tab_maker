// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch();
  for (const w of [900, 1200, 1600, 2000]) {
    const page = await b.newPage({ viewport: { width: w, height: 500 } });
    await page.goto(BASE_URL); await page.evaluate(() => { localStorage.clear(); localStorage.setItem('tabEditorTone', 'pluck'); }); await page.reload(); await page.waitForTimeout(150);
    // 툴바 안 각 항목의 글자가 한 줄인지 (높이로 판단)
    const tall = await page.$$eval('.tab-toolbar button, .tab-toolbar span, .tab-toolbar label', els =>
      els.filter(e => e.offsetParent && e.getBoundingClientRect().height > 46).map(e => e.textContent.trim() + ':' + Math.round(e.getBoundingClientRect().height)));
    const rows = await page.$$eval('.tab-toolbar > *', els => [...new Set(els.map(e => Math.round(e.getBoundingClientRect().top)))].length);
    console.log(`width ${w}: tall items [${tall.join(', ')}], distinct item rows ${rows}`);
    assert.deepEqual(tall, []);
    await page.screenshot({ path: output(`wrap_${w}.png`), clip: { x: 0, y: 20, width: w, height: 170 } });
    await page.close();
  }
  console.log('wrap tests passed'); await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
