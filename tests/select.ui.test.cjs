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
    // 소리 개수 세기: 음 하나를 낼 때마다 만들어지는 오실레이터·버퍼 소리를 셈
    await page.addInitScript(() => {
      window.__sounds = 0;
      const osc = AudioContext.prototype.createOscillator;
      const buf = AudioContext.prototype.createBufferSource;
      AudioContext.prototype.createOscillator = function (...a) { window.__sounds += 1; return osc.apply(this, a); };
      AudioContext.prototype.createBufferSource = function (...a) { window.__sounds += 1; return buf.apply(this, a); };
    });
    const soundsDuring = async (fn) => { await page.evaluate(() => { window.__sounds = 0; }); await fn(); await page.waitForTimeout(80); return page.evaluate(() => window.__sounds); };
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
    // 끌어도 브라우저가 악보 글자(음표·쉼표 글꼴)를 텍스트로 선택하지 않음 (파란 막대가 생기지 않음)
    const browserSelection = () => page.evaluate(() => window.getSelection().toString());
    assert.equal(await browserSelection(), '', 'no browser text selection after marquee drag');
    const paper = await page.locator('.score-paper').boundingBox();
    await page.mouse.move(paper.x + 6, paper.y + 6); await page.mouse.down();   // 종이 여백에서 시작해 악보를 가로지름
    await page.mouse.move(paper.x + paper.width - 20, paper.y + paper.height - 6, { steps: 8 }); await page.mouse.up();
    assert.equal(await browserSelection(), '', 'no browser text selection when dragging from the paper margin');
    assert.equal(await selected(), 3, 'margin drag does not change the note selection');
    // Ctrl+끌기 = 4번째 음을 더함
    await page.keyboard.down('Control');
    await page.mouse.move(n4.x - 10, n4.y - 10); await page.mouse.down();
    await page.mouse.move(n4.x + 10, n4.y + 10, { steps: 4 }); await page.mouse.up();
    await page.keyboard.up('Control'); await page.waitForTimeout(50);
    assert.equal(await selected(), 4);

    // 고른 음 모두 반음 올리기 → 되돌리기. 확인 소리는 가장 앞 열의 음 하나만 (음 하나를 옮길 때와 같은 개수)
    const fourSounds = await soundsDuring(() => page.keyboard.press('ArrowUp'));
    assert.deepEqual(await pitches(), [61, 63, 65, 66]);
    await page.keyboard.press('Control+z'); await page.waitForTimeout(80);
    assert.deepEqual(await pitches(), [60, 62, 64, 65]);
    await page.mouse.click(n2.x, n2.y); await page.waitForTimeout(50);
    const oneSound = await soundsDuring(() => page.keyboard.press('ArrowUp'));
    assert.ok(oneSound > 0, 'moving a note plays it');
    assert.equal(fourSounds, oneSound, `4 columns moved → only the first column sounds (${fourSounds} vs ${oneSound})`);
    await page.close();
  }
  console.log(errs.join('\n') || 'select mode mouse UI tests passed'); await b.close();
  if (errs.length) process.exit(1);
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
