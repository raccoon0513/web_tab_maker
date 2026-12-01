// 실행: npm test (tests/README.md 참고)
// 입력 모드 구간 선택: Shift+←→, 마우스 끌기, Shift+클릭 / Backspace(자리 유지)와 Delete(당기기)
const { BASE_URL, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');

(async () => {
  const b = await chromium.launch();
  const errs = [];
  for (const theme of ['light', 'dark']) {
    const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', e => errs.push(e.message));
    await page.goto(BASE_URL);
    await page.evaluate(t => { localStorage.clear(); localStorage.setItem('tabEditorTheme', t); }, theme);
    await page.reload(); await page.waitForTimeout(200);
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
    // 절대 위치(4/4 기준)와 음높이 목록
    const notes = async () => (await saved()).measures.flatMap((m, mi) => m.beats.map(bt => [mi * 192 + bt.time, bt.notes.map(n => n.pitch).join('+')]));
    const rangeText = async () => ((await page.locator('.range-cell').count()) ? (await page.textContent('.range-cell')).trim() : '');
    const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(40); };

    // 4분음표로 C4 D4 E4 F4 | G4
    await page.click('body', { position: { x: 5, y: 5 } });
    for (const k of ['q', 'w', 'e', 'r', 't']) await key(k);
    for (let i = 0; i < 5; i++) await key('ArrowLeft');
    assert.deepEqual(await notes(), [[0, '60'], [48, '62'], [96, '64'], [144, '65'], [192, '67']]);

    // Shift+→ 한 번 = 커서 열 + 다음 열 (2박). 화면에 구간 표시
    await key('Shift+ArrowRight');
    assert.equal(await rangeText(), '선택 2박');
    assert.ok(await page.locator('.score-range').count() >= 1);
    await page.screenshot({ path: output(`range_${theme}.png`), clip: { x: 0, y: 0, width: 1440, height: 420 } });

    // Backspace: 음만 지우고 자리는 그대로
    await key('Backspace');
    assert.deepEqual(await notes(), [[96, '64'], [144, '65'], [192, '67']]);
    assert.equal(await rangeText(), '', 'selection cleared');
    assert.ok(/위치\s*1마디 1박/.test(await page.textContent('.statusbar')));

    // 다시 2박 선택 → Delete: 뒤의 음이 2박 앞으로 (다음 마디의 G4도 당겨짐)
    await key('Shift+ArrowRight'); await key('Delete');
    assert.deepEqual(await notes(), [[0, '64'], [48, '65'], [96, '67']]);
    assert.ok(/지우고 뒤의 음을 앞으로 당겼습니다/.test(await page.textContent('.status-message')));

    // 선택 없이 Delete: 커서 자리 음 길이만큼 당김. 선택 없이 Backspace: 그 음만
    await key('Delete');
    assert.deepEqual(await notes(), [[0, '65'], [48, '67']]);
    await key('Backspace');
    assert.deepEqual(await notes(), [[48, '67']]);
    // 빈자리에서 Delete: 다음 음 전까지 한 열만큼 당김
    await key('Delete');
    assert.deepEqual(await notes(), [[0, '67']]);

    // 그냥 →를 누르면 선택이 풀림. Esc도
    await key('Shift+ArrowRight'); assert.equal(await rangeText(), '선택 2박');
    await key('ArrowRight'); assert.equal(await rangeText(), '');
    await key('Shift+ArrowLeft'); assert.equal(await rangeText(), '선택 2박', 'Shift+← extends left');
    await key('Escape'); assert.equal(await rangeText(), '');

    // 마우스 끌기: 1박 열에서 3박 열까지 (각 열의 가운데 = 커서 막대 가운데)
    for (const k of ['ArrowLeft', 'ArrowLeft', 'ArrowLeft']) await key(k);
    const colCenter = async () => { const r = await page.locator('.score-cursor').boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
    const c1 = await colCenter();
    await key('ArrowRight'); await key('ArrowRight');
    const c3 = await colCenter();
    await key('ArrowRight');
    const c4 = await colCenter();
    await page.mouse.move(c1.x, c1.y); await page.mouse.down(); await page.mouse.move(c3.x, c3.y, { steps: 6 }); await page.mouse.up();
    { const rt = await rangeText(); assert.equal(rt, '선택 3박', 'drag selects 3 columns: ' + rt + ' c1=' + JSON.stringify(c1) + ' c3=' + JSON.stringify(c3)); }
    assert.equal(await page.evaluate(() => window.getSelection().toString()), '', 'range drag does not select score glyphs as text');
    // 선택한 채로 입력 길이를 바꿔도 구간은 그대로. 그다음 Shift+→는 새 길이(8분)만큼 늘어남
    const box = await page.locator('.score-range').first().boundingBox();
    await key('-');
    assert.equal(await rangeText(), '선택 3박', 'length change keeps range');
    const box2 = await page.locator('.score-range').first().boundingBox();
    assert.ok(Math.abs(box.width - box2.width) < 1 && Math.abs(box.x - box2.x) < 1, 'range drawn in the same place');
    await key('Shift+ArrowRight');
    assert.equal(await rangeText(), '선택 3.5박', 'extends by the new length');
    await key('Shift+ArrowLeft');
    assert.equal(await rangeText(), '선택 3박');
    await key('=');
    assert.equal(await rangeText(), '선택 3박');
    // 클릭(끌지 않음)은 커서만 옮기고 선택을 풂
    await page.mouse.click(c4.x, c4.y);
    assert.equal(await rangeText(), '');
    assert.ok(/위치\s*1마디 4박/.test(await page.textContent('.statusbar')));
    // Shift+클릭: 커서(4박)에서 1박까지
    await page.keyboard.down('Shift'); await page.mouse.click(c1.x, c1.y); await page.keyboard.up('Shift');
    assert.equal(await rangeText(), '선택 4박', 'shift+click');
    // 선택 중에 음을 치면 선택이 풀리고 커서 자리에 입력
    await key('z');
    assert.equal(await rangeText(), '');
    await page.close();
  }
  console.log(errs.join('\n') || 'range selection UI tests passed'); await b.close();
  if (errs.length) process.exit(1);
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
