// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const errs = [];
  for (const theme of ['light', 'dark']) {
    const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', e => errs.push(e.message)); page.on('dialog', d => d.accept());
    await page.goto(BASE_URL);
    await page.evaluate(t => { localStorage.clear(); localStorage.setItem('tabEditorTheme', t); }, theme); await page.reload(); await page.waitForTimeout(200);
    const srcBtn = 'button:text-is("튜토")';
    assert.ok(await page.isDisabled(srcBtn), 'disabled on empty score');
    // 악보: 8마디, 마디마다 4분음표 4개 + 화음 (MIDI 없이)
    await page.evaluate(() => { const ms = []; for (let i = 0; i < 8; i++) ms.push({ id: i + 1, timeSig: { num: 4, den: 4 }, beats: [0, 48, 96, 144].map((t, j) => ({ time: t, duration: 48,
      notes: j === 0 ? [{ pitch: 40 + i, string: 6 }, { pitch: 55, string: 3 }, { pitch: 64 + (i % 3), string: 1 }] : [{ pitch: 59 + j + i % 4, string: 2 }] })) });
      localStorage.setItem('tabEditorScore', JSON.stringify({ version: 3, bpm: 120, measures: ms })); });
    await page.reload(); await page.waitForTimeout(200);
    assert.ok(!(await page.isDisabled(srcBtn)), 'enabled with notes');
    // 커서를 3마디로 옮긴 뒤 튜토 → 3마디에서 시작
    await page.click('body', { position: { x: 5, y: 5 } });
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
    await page.click(srcBtn); await page.waitForTimeout(150);
    // 120bpm 4/4 → 3마디 시작 = 4초, 1초 앞에서 시작
    assert.equal(await page.getAttribute('.tutorial-view', 'data-time'), '3.00', 'starts at cursor measure');
    assert.equal(await page.locator('.tutorial-view canvas').count(), 1);
    assert.equal(await page.locator('.score-line').count(), 0);
    assert.equal(await page.locator('.source-panel').count(), 0, 'source panel hidden in source view');
    const r = await page.locator('.tutorial-view').boundingBox();
    const sb = await page.locator('.statusbar').boundingBox();
    assert.ok(r.y + r.height <= sb.y, `roll fits above statusbar ${r.y + r.height} ${sb.y}`);
    // 튜토 폭은 악보 줄처럼 창 폭을 따라감: 종이 안쪽을 꽉 채우고(1440 창이면 1200보다 넓음), 창을 줄이면 다시 맞춤
    const rollFit = () => page.evaluate(() => {
      const paper = document.querySelector('.score-paper'); const s = getComputedStyle(paper); const ws = document.querySelector('.workspace');
      return { view: document.querySelector('.tutorial-view').getBoundingClientRect().width, canvas: document.querySelector('.tutorial-view canvas').getBoundingClientRect().width,
        room: paper.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight), overflow: ws.scrollWidth - ws.clientWidth };
    });
    if (theme === 'light') {
      const wide = await rollFit();
      assert.ok(wide.view > 1200 && Math.abs(wide.view - wide.room) < 1.5 && Math.abs(wide.canvas - wide.view) < 1.5 && wide.overflow === 0, `roll fills paper ${JSON.stringify(wide)}`);
      await page.setViewportSize({ width: 1000, height: 900 }); await page.waitForTimeout(500);
      const narrow = await rollFit();
      assert.ok(narrow.view < 1000 && Math.abs(narrow.view - narrow.room) < 1.5 && Math.abs(narrow.canvas - narrow.view) < 1.5 && narrow.overflow === 0, `roll follows resize ${JSON.stringify(narrow)}`);
      await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(500);
    }
    assert.ok(await page.isDisabled('input[aria-label="BPM"]'));
    await page.screenshot({ path: output(`roll_${theme}_start.png`) });

    // 편집 키가 막혀 있는지: 숫자 입력해도 기타 악보 그대로
    const before = await page.evaluate(() => localStorage.getItem('tabEditorScore'));
    await page.keyboard.press('3'); await page.keyboard.press('q'); await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => localStorage.getItem('tabEditorScore')), before, 'no edits in source view');

    // 휠로 앞으로 이동
    const box = await page.locator('.tutorial-view').boundingBox();
    await page.mouse.move(box.x + 300, box.y + 200);
    await page.mouse.wheel(0, 1200); await page.waitForTimeout(100);
    await page.screenshot({ path: output(`roll_${theme}_wheel.png`) });

    // 재생 → 진행 → 멈춤(그 자리) → 다시 재생 이어서
    const label = () => page.evaluate(() => {
      // 캔버스는 글자를 못 읽으므로 테스트용으로 rollRef 대신 화면 상태를 픽셀로 확인하지 않고, 재생 상태만 확인
      return document.querySelector('.statusbar').textContent; });
    await page.click('button[title="튜토를 처음부터 재생"]'); await page.waitForTimeout(1600);
    await page.screenshot({ path: output(`roll_${theme}_play.png`) });
    const img1 = await page.locator('.tutorial-view canvas').screenshot();
    await page.keyboard.press(' '); await page.waitForTimeout(300); // 멈춤
    const img2 = await page.locator('.tutorial-view canvas').screenshot();
    await page.waitForTimeout(300);
    const img3 = await page.locator('.tutorial-view canvas').screenshot();
    assert.ok(img2.equals(img3), 'paused: frame stays');
    await page.keyboard.press(' '); await page.waitForTimeout(400);
    const img4 = await page.locator('.tutorial-view canvas').screenshot();
    assert.ok(!img4.equals(img3), 'resumed: frame moves');
    await page.keyboard.press(' ');

    // 다른 보기로 돌아가면 악보, 원곡 보기는 저장됨
    await page.mouse.move(box.x + 300, box.y + 200); await page.mouse.wheel(0, 6000); await page.waitForTimeout(100); // 25초 앞으로 → 곡 끝(8마디)
    await page.click('button:text-is("둘 다")'); assert.ok(await page.locator('.score-line').count() > 0);
    const pos = await page.textContent('.statusbar');
    assert.ok(/위치\s*8마디 1박/.test(pos), 'cursor follows tutorial position: ' + pos);
    await page.click(srcBtn); await page.reload(); await page.waitForTimeout(200);
    assert.equal(await page.locator('.tutorial-view').count(), 1, 'source view persisted');
    await page.close();
  }
  console.log(errs.join('\n') || 'tutorial UI tests passed'); await b.close();
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
