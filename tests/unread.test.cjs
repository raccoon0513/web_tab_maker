// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch(); const page = await b.newPage();
  await page.goto(BASE_URL);
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('tabEditorScore', JSON.stringify({ version: 99, measures: [] })); });
  await page.reload(); await page.waitForTimeout(150);
  const r = await page.evaluate(() => ({ backup: localStorage.getItem('tabEditorScore.unreadable'), now: JSON.parse(localStorage.getItem('tabEditorScore')).version }));
  assert.equal(JSON.parse(r.backup).version, 99); assert.equal(r.now, 3);
  console.log('unreadable cache backed up'); await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
