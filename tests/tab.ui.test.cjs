// 실행: npm test (tests/README.md 참고)
// TAB 입력 모드: ↑↓ 줄, 숫자 = 프렛(두 자리), X 뮤트, Backspace는 현재 줄만, 자동 전진(두 자리 기다림 포함),
// 아래 기타 지판 클릭, TAB 줄 클릭으로 줄 고르기, Delete, 되돌리기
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
    // [절대 위치, "음높이@줄" 또는 "줄X"] (정렬)
    const notes = async () => (await saved()).measures.flatMap((m, mi) => m.beats.map(bt => [mi * 192 + bt.time,
      bt.notes.map(n => (n.mute ? `${n.string}X` : `${n.pitch}@${n.string}`)).sort().join(' ')]));
    const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(40); };
    const pos = async () => (await page.textContent('.statusbar')).match(/위치\s*(\d+마디 [\d.]+박)/)[1];
    const stringNow = async () => (await page.textContent('.statusbar')).match(/줄\s*(\d)번/)[1];

    await page.click('body', { position: { x: 5, y: 5 } });
    await key(']');
    assert.equal(await page.getAttribute('button:text-is("TAB 입력")', 'aria-pressed'), 'true');
    assert.equal(await page.locator('.fret-panel').count(), 1, 'fretboard instead of piano keys');
    assert.equal(await page.locator('.key-panel').count(), 0);
    assert.equal(await page.locator('.tab-string-cursor').count(), 1);
    assert.equal(await stringNow(), '1');

    // 숫자 = 현재 줄 프렛, 커서 그대로 (자동 전진 꺼짐)
    await key('5');
    assert.deepEqual(await notes(), [[0, '69@1']]);
    assert.equal(await pos(), '1마디 1박');
    // ↓ 2번 줄 → 3: 같은 자리 화음
    await key('ArrowDown'); await key('3');
    assert.deepEqual(await notes(), [[0, '62@2 69@1']]);
    // 두 자리: 3번 줄에서 1 → 2 (빠르게) = 12프렛
    await key('ArrowDown'); await key('1'); await key('2');
    assert.deepEqual(await notes(), [[0, '62@2 67@3 69@1']]);
    // 기다렸다 치면 한 자리씩: 4번 줄 1 … (0.9초) … 3 = 3프렛으로 바뀜
    await key('ArrowDown'); await key('1'); await page.waitForTimeout(900); await key('3');
    assert.deepEqual(await notes(), [[0, '53@4 62@2 67@3 69@1']]);
    // X = 뮤트, Backspace = 현재 줄만
    await key('ArrowDown'); await key('x');
    assert.deepEqual(await notes(), [[0, '53@4 5X 62@2 67@3 69@1']]);
    await key('Backspace');
    assert.deepEqual(await notes(), [[0, '53@4 62@2 67@3 69@1']]);
    // 지판에 커서 자리의 음이 점으로
    assert.equal(await page.locator('.fret-dot').count(), 4);

    // 자동 전진 켜기
    await page.click('.statusbar .advance-toggle');
    assert.equal(await page.getAttribute('.statusbar .advance-toggle', 'aria-pressed'), 'true');
    await key('ArrowRight'); // 2박, 5번 줄
    await key('7');                       // 바로 전진
    assert.equal(await pos(), '1마디 3박');
    await key('1');                       // 두 자리를 기다리느라 전진하지 않음
    assert.equal(await pos(), '1마디 3박');
    await key('0');                       // 10프렛, 그리고 전진
    assert.equal(await pos(), '1마디 4박');
    await key('2'); await page.waitForTimeout(950); // 기다림이 끝나면 저절로 전진
    assert.equal(await pos(), '2마디 1박');
    assert.deepEqual((await notes()).slice(1), [[48, '52@5'], [96, '55@5'], [144, '47@5']]);

    // 지판 클릭: 6번 줄 3프렛 → 입력 + 전진, Ctrl+클릭은 커서 그대로
    await page.click('.fret-cell[data-string="6"][data-fret="3"]');
    assert.equal(await pos(), '2마디 2박');
    assert.equal(await stringNow(), '6');
    await page.click('.fret-cell[data-string="1"][data-fret="0"]', { modifiers: ['Control'] });
    assert.equal(await pos(), '2마디 2박');
    assert.deepEqual((await notes()).slice(4), [[192, '43@6'], [240, '64@1']]);
    await page.screenshot({ path: output(`tab_${theme}.png`) });

    // TAB 줄 클릭으로 줄 고르기: 6번 줄 높이를 재 두고, 1번 줄로 갔다가 그 높이를 클릭
    for (let i = 0; i < 5; i++) await key('ArrowDown');
    const r6 = await page.locator('.tab-string-cursor').boundingBox();
    for (let i = 0; i < 5; i++) await key('ArrowUp');
    assert.equal(await stringNow(), '1');
    await page.mouse.click(r6.x + r6.width / 2, r6.y + r6.height / 2);
    assert.equal(await stringNow(), '6');

    // Delete = 열을 지우고 당김 (1박 화음이 사라지고 뒤가 한 박 앞으로)
    for (let i = 0; i < 8; i++) await key('ArrowLeft');
    await key('Delete');
    assert.deepEqual((await notes()).slice(0, 2), [[0, '52@5'], [48, '55@5']]);
    // 되돌리기
    await key('Control+z');
    assert.deepEqual((await notes())[0], [0, '53@4 62@2 67@3 69@1']);
    await page.close();
  }
  console.log(errs.join('\n') || 'TAB input UI tests passed'); await b.close();
  if (errs.length) process.exit(1);
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
