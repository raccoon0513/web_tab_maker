// 실행: npm test (tests/README.md 참고)
// 선택 모드 마우스: 음 클릭, Ctrl+클릭(넣고 빼기), 빈 곳 클릭(풀기), 끌기 네모, Ctrl+끌기(더하기). 고른 음을 ↑로 옮기고 되돌리기
const { BASE_URL, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');

const SCORE = {
  version: 3, bpm: 100,
  measures: [{ id: 1, timeSig: { num: 4, den: 4 }, beats: [
    { time: 0, duration: 48, notes: [{ pitch: 60, string: 2 }] },
    { time: 48, duration: 48, notes: [{ pitch: 62, string: 2 }] },
    { time: 96, duration: 48, notes: [{ pitch: 64, string: 1 }] },
    { time: 144, duration: 48, notes: [{ pitch: 65, string: 1 }] },
  ] }],
};

(async () => {
  const b = await chromium.launch();
  const errs = [];
  for (const theme of ['light', 'dark']) {
    const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', e => errs.push(e.message));
    await page.goto(BASE_URL);
    await page.evaluate(([s, t]) => { localStorage.clear(); localStorage.setItem('tabEditorScore', s); localStorage.setItem('tabEditorTheme', t); }, [JSON.stringify(SCORE), theme]);
    await page.reload(); await page.waitForTimeout(200);
    const selected = () => page.locator('.selected-note').count();
    const pitches = async () => (await page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')))).measures[0].beats.map(bt => bt.notes[0].pitch);

    await page.click('button:text-is("선택")'); await page.waitForTimeout(80);
    // TAB 숫자의 가운데 (왼쪽부터 1~4번째 음)
    const tabBoxes = await page.$$eval('.vf-layer .vf-tabnote', els => els.map(e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }));
    assert.equal(tabBoxes.length, 4);
    const [n1, n2, n3, n4] = tabBoxes;
    const overlay = await page.locator('.score-overlay').first().boundingBox();

    // 클릭 = 그 음만
    await page.mouse.click(n2.x, n2.y); await page.waitForTimeout(50);
    assert.equal(await selected(), 1);
    // Ctrl+클릭 = 더하기, 한 번 더 = 빼기
    await page.keyboard.down('Control');
    await page.mouse.click(n3.x, n3.y); await page.waitForTimeout(50);
    assert.equal(await selected(), 2);
    await page.mouse.click(n3.x, n3.y); await page.waitForTimeout(50);
    await page.keyboard.up('Control');
    assert.equal(await selected(), 1);
    // 빈 곳 클릭 = 모두 풀기
    await page.mouse.click(overlay.x + overlay.width - 20, overlay.y + overlay.height / 2); await page.waitForTimeout(50);
    assert.equal(await selected(), 0);

    // 끌기 네모: 1~3번째 음 (오선보와 TAB을 모두 덮는 높이)
    await page.mouse.move(n1.x - 15, overlay.y + 4); await page.mouse.down();
    await page.mouse.move(n3.x + 12, overlay.y + overlay.height - 4, { steps: 6 });
    assert.equal(await page.locator('.select-marquee').count(), 1, 'marquee visible while dragging');
    await page.screenshot({ path: output(`select_marquee_${theme}.png`), clip: { x: 0, y: 0, width: 1440, height: 420 } });
    await page.mouse.up(); await page.waitForTimeout(50);
    assert.equal(await page.locator('.select-marquee').count(), 0);
    assert.equal(await selected(), 3);
    // Ctrl+끌기 = 4번째 음을 더함
    await page.keyboard.down('Control');
    await page.mouse.move(n4.x - 10, n4.y - 10); await page.mouse.down();
    await page.mouse.move(n4.x + 10, n4.y + 10, { steps: 4 }); await page.mouse.up();
    await page.keyboard.up('Control'); await page.waitForTimeout(50);
    assert.equal(await selected(), 4);

    // 고른 음 모두 반음 올리기 → 되돌리기
    await page.keyboard.press('ArrowUp'); await page.waitForTimeout(80);
    assert.deepEqual(await pitches(), [61, 63, 65, 66]);
    await page.keyboard.press('Control+z'); await page.waitForTimeout(80);
    assert.deepEqual(await pitches(), [60, 62, 64, 65]);
    await page.close();
  }
  console.log(errs.join('\n') || 'select mode mouse UI tests passed'); await b.close();
  if (errs.length) process.exit(1);
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
