// 실행: npm test (tests/README.md 참고)
// 기타 편곡 화면: "기타용으로 정리" 버튼, 옮긴 음 보라색(오선보 머리, TAB 숫자), 다시 눌러도 그대로,
// 되돌리기, 보라색 음을 직접 옮기면 표시가 사라짐, 피아노에서는 버튼이 없음, 원곡 "기타 악보로 변환"에도 적용
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');

// 기타 악보: G2 + E5 (손이 안 닿음 → 베이스를 G3로), C2 (E2 아래 → C3), C 화음 6음 (→ 4음)
const SCORE = {
  version: 3, bpm: 100,
  measures: [
    { id: 1, timeSig: { num: 4, den: 4 }, beats: [
      { time: 0, duration: 48, notes: [{ pitch: 43 }, { pitch: 76 }] },
      { time: 48, duration: 48, notes: [{ pitch: 36 }] },
      { time: 96, duration: 96, notes: [48, 52, 55, 60, 64, 67].map(p => ({ pitch: p })) },
    ] },
  ],
};

(async () => {
  const b = await chromium.launch();
  const errs = [];
  for (const theme of ['light', 'dark']) {
    const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', e => errs.push(e.message));
    const dialogs = []; page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
    await page.goto(BASE_URL);
    await page.evaluate(([s, t]) => {
      localStorage.clear(); localStorage.setItem('tabEditorScore', s); localStorage.setItem('tabEditorTheme', t); localStorage.setItem('tabEditorView', 'both');
    }, [JSON.stringify(SCORE), theme]);
    await page.reload(); await page.waitForTimeout(250);
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
    const status = () => page.textContent('.status-message');
    const button = page.locator('button.arrange-button');
    const notesOf = (d) => d.measures.flatMap(m => m.beats.flatMap(bt => bt.notes));
    const moved = page.locator('.score-overlay .moved-note');

    // 불러온 그대로는 줄 없는 음이 있음 (빨간 ?)
    assert.ok(await page.locator('.unplaced-mark').count() > 0, 'red marks before arranging');
    assert.equal(await moved.count(), 0);

    // 기타용으로 정리
    assert.ok(await button.isVisible() && await button.isEnabled());
    await button.click(); await page.waitForTimeout(250);
    assert.ok(/기타용으로 정리했습니다: 칠 수 있게 옥타브를 옮긴 음 2개\(보라색\), 뺀 음 2개/.test(await status()), await status());
    let d = await saved();
    let notes = notesOf(d);
    assert.ok(notes.every(n => n.string >= 1 && n.pitch >= 40), 'every note on a string, nothing below E2');
    assert.deepEqual(notes.filter(n => n.from != null).map(n => [n.from, n.pitch]).sort(), [[36, 48], [43, 55]]);
    assert.ok(d.measures[0].beats.every(bt => bt.notes.length <= 4), 'at most 4 notes per beat');
    assert.equal(await page.locator('.unplaced-mark').count(), 0, 'no red marks');

    // 보라색: TAB 숫자(겹친 표시)와 오선보 음표 머리(VexFlow가 칠함)
    assert.equal(await moved.count(), 2);
    const movedColor = await page.evaluate(() => getComputedStyle(document.querySelector('.app') || document.documentElement).getPropertyValue('--moved').trim());
    assert.ok(/^#[0-9a-f]{6}$/i.test(movedColor), `moved color ${movedColor}`);
    const textFill = await moved.first().locator('text').evaluate(el => getComputedStyle(el).fill);
    const rgb = (hex) => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`;
    assert.equal(textFill, rgb(movedColor), 'TAB number drawn in the moved color');
    const purpleHeads = await page.locator(`.vf-layer .vf-stavenote [fill="${movedColor}"]`).count();
    assert.ok(purpleHeads >= 2, `purple note heads: ${purpleHeads}`);
    assert.ok(/원래 C2|원래 G2/.test(await moved.first().locator('title').textContent()), 'tooltip names the original note');
    await page.screenshot({ path: output(`arrange_${theme}.png`), clip: { x: 0, y: 0, width: 1440, height: 560 } });

    // 다시 누르면 바뀌는 것 없음
    await button.click(); await page.waitForTimeout(150);
    assert.ok(/이미 기타로 칠 수 있는 악보입니다/.test(await status()), await status());

    // 되돌리기 → 정리 전으로, 다시 하기 → 정리 후로
    await page.click('body', { position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+z'); await page.waitForTimeout(200);
    d = await saved();
    assert.ok(notesOf(d).some(n => n.pitch === 36 && n.string == null), 'undo restores the red C2');
    assert.ok(await page.locator('.unplaced-mark').count() > 0);
    await page.keyboard.press('Control+y'); await page.waitForTimeout(200);
    assert.equal(await moved.count(), 2, 'redo brings the arrangement back');

    // 보라색 음을 선택 모드에서 직접 ↑로 옮기면 보라색이 사라짐
    await page.click('button:text-is("선택")'); await page.waitForTimeout(100);
    const box = await moved.first().locator('rect').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await page.waitForTimeout(100);
    await page.keyboard.press('ArrowUp'); await page.waitForTimeout(200);
    assert.equal(await moved.count(), 1, 'moving a purple note by hand clears its mark');
    d = await saved();
    assert.equal(notesOf(d).filter(n => n.from != null).length, 1);

    // 피아노에서는 버튼이 없음
    await page.click('button:text-is("피아노")'); await page.waitForTimeout(150);
    assert.equal(await button.count(), 0, 'no arrange button for piano');
    await page.click('button:text-is("기타")'); await page.waitForSelector('.convert-dialog');
    await page.check('.convert-dialog input[value="plain"]'); await page.click('.convert-dialog-ok'); await page.waitForTimeout(150);
    assert.equal(await button.count(), 1);

    // 원곡 → 기타 악보로 변환 (편곡 "칠 수 있게" = 1단계): piano2.mid의 E2 아래 베이스 8개 + 손이 안 닿는 베이스 → 옮김, 뺀 음 없음
    await page.setInputFiles('input[accept*=".mid"]', fixture('piano2.mid')); await page.waitForTimeout(200);
    await page.selectOption('select[aria-label="기타 변환 편곡"]', 'playable');
    await page.click('button:text-is("기타 악보로 변환")'); await page.waitForTimeout(250);
    assert.ok(/기타 악보로 변환했습니다 \(칠 수 있게\): 음 58개.*옥타브를 옮긴 음 11개\(보라색\), 뺀 음 0개/.test(await status()), await status());
    d = await saved();
    assert.ok(notesOf(d).every(n => n.string >= 1), 'all notes placed');
    assert.equal(notesOf(d).length, 58);
    assert.equal(await page.locator('.unplaced-mark').count(), 0);
    assert.ok(await moved.count() > 0);
    await page.close();
  }
  console.log(errs.join('\n') || 'arrange UI tests passed'); await b.close();
  if (errs.length) process.exit(1);
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
