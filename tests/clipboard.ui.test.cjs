// 실행: npm test (tests/README.md 참고)
// 입력 모드 Ctrl+C / X / V / D: 복사, 잘라내기(자리 유지), 붙여넣기(합치기), 바로 뒤에 복제. Ctrl을 누르면 건반 입력 안 됨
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
    const notes = async () => (await saved()).measures.flatMap((m, mi) => m.beats.map(bt => [mi * 192 + bt.time, bt.notes.map(n => n.pitch).sort().join('+')]));
    const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(40); };
    const status = () => page.textContent('.status-message');
    const pos = async () => (await page.textContent('.statusbar')).match(/위치\s*(\d+마디 [\d.]+박)/)[1];

    // C4 D4 를 넣고 처음으로
    await page.click('body', { position: { x: 5, y: 5 } });
    await key('q'); await key('w'); await key('ArrowLeft'); await key('ArrowLeft');

    // 아무것도 복사 안 한 상태의 붙여넣기
    await key('Control+v');
    assert.ok(/붙여넣을 내용이 없습니다/.test(await status()));

    // 2박 선택 → Ctrl+C → 3박 자리로 가서 Ctrl+V
    await key('Shift+ArrowRight'); await key('Control+c');
    assert.ok(/2박을 복사했습니다/.test(await status()));
    assert.deepEqual(await notes(), [[0, '60'], [48, '62']], 'Ctrl+C does not insert notes (c is a piano key)');
    await key('ArrowRight'); // 선택 풀고 커서 3박
    await key('Control+v');
    assert.deepEqual(await notes(), [[0, '60'], [48, '62'], [96, '60'], [144, '62']]);
    assert.equal(await pos(), '2마디 1박', 'cursor after pasted span');

    // 같은 자리에 다시 붙이면 합쳐짐: 1박에 E4를 먼저 넣고 C4 D4를 1박에 붙이면 1박 = C4+E4
    for (let i = 0; i < 4; i++) await key('ArrowLeft');
    await key('e'); await key('ArrowLeft');
    await key('Control+v');
    assert.deepEqual((await notes()).slice(0, 2), [[0, '60+64'], [48, '62']]);

    // Ctrl+X: 1~2박을 잘라내기 → 자리는 그대로, 클립보드에 들어감
    for (let i = 0; i < 2; i++) await key('ArrowLeft');
    await key('Shift+ArrowRight'); await key('Control+x');
    assert.deepEqual(await notes(), [[96, '60'], [144, '62']]);
    assert.ok(/잘라냈습니다/.test(await status()));

    // Ctrl+D: 3~4박 선택 → 바로 뒤(2마디 1~2박)에 복제, 복제한 쪽이 선택됨 → 한 번 더
    await key('ArrowRight'); await key('ArrowRight');
    await key('Shift+ArrowRight'); await key('Control+d');
    assert.deepEqual(await notes(), [[96, '60'], [144, '62'], [192, '60'], [240, '62']]);
    assert.equal((await page.textContent('.range-cell')).trim(), '선택 2박', 'duplicate is selected');
    await key('Control+d');
    assert.deepEqual(await notes(), [[96, '60'], [144, '62'], [192, '60'], [240, '62'], [288, '60'], [336, '62']]);
    await page.screenshot({ path: output(`clipboard_${theme}.png`), clip: { x: 0, y: 0, width: 1440, height: 420 } });

    // 선택 없이 Ctrl+D: 커서 자리 음 하나를 바로 뒤에 (뒤는 밀림)
    await key('Escape');
    for (let i = 0; i < 8; i++) await key('ArrowLeft'); // 1박 (맨 앞에서 멈춤)
    await key('ArrowRight'); await key('ArrowRight'); // 3박 (C4)
    await key('Control+d');
    assert.deepEqual((await notes()).slice(0, 4), [[96, '60'], [144, '60'], [192, '62'], [240, '60']]);
    await page.close();
  }
  console.log(errs.join('\n') || 'clipboard UI tests passed'); await b.close();
  if (errs.length) process.exit(1);
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
