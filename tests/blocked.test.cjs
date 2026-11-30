// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1400, height: 900 } }); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL);
  // 1박에 6줄 다 찬 화음
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('tabEditorScore', JSON.stringify({ version: 3, bpm: 100, measures: [
    { id: 1, timeSig: { num: 4, den: 4 }, beats: [{ time: 0, duration: 48, notes: [[64, 1], [59, 2], [55, 3], [50, 4], [45, 5], [40, 6]].map(([p, s]) => ({ pitch: p, string: s })) }] }] })); });
  await page.reload(); await page.waitForTimeout(200);
  const pos = async () => (await page.textContent('.statusbar')).match(/위치\s*\d+마디 \d+박/)[0];
  const saved = () => page.evaluate(() => localStorage.getItem('tabEditorScore'));
  await page.click('body', { position: { x: 5, y: 5 } });
  const before = await saved();
  // 빈 줄 없음 → 그대로
  await page.keyboard.press('q'); await page.waitForTimeout(80);
  assert.ok(/빈 줄이 없어서/.test(await page.textContent('.status-message')));
  assert.equal(await pos(), '위치 1마디 1박'); assert.equal(await saved(), before);
  // 화음 중 일부만 들어가면 커서 이동: 2박에서 E2 아래 + 정상 음
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+ArrowLeft'); // 옥타브 C2로
  await page.keyboard.down('z'); await page.keyboard.down('/'); await page.keyboard.up('z'); await page.keyboard.up('/'); await page.waitForTimeout(80);
  const d = JSON.parse(await saved()).measures[0].beats.find(x => x.time === 48);
  assert.deepEqual(d.notes.map(n => n.pitch), [52], 'only playable note added');
  assert.equal(await pos(), '위치 1마디 3박');
  // 전부 막히면 그대로
  await page.keyboard.press('z'); await page.waitForTimeout(80);
  assert.equal(await pos(), '위치 1마디 3박');
  assert.ok(!JSON.parse(await saved()).measures[0].beats.some(x => x.time === 96), 'no empty beat');
  console.log(errs.join('\n') || 'blocked input tests passed'); await b.close();
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
