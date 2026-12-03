// 실행: npm test (tests/README.md 참고)
// 피아노 → 기타로 바꿀 때 묻는 창: 기본값(원곡 패널 옵션과 같은 설정), 그대로면 세부 옵션 꺼짐, Esc = 취소(피아노 그대로),
// 창이 열린 동안 편집 키 막힘, Enter = 솔로 편곡(원곡 MIDI 없이 지금 악보로), 되돌리기, 칠 수 있게, 고른 값 기억, 빈 악보는 창 없이 바로
const { BASE_URL, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');

// 피아노 악보: 2마디. 왼손 낮은 베이스(E2 아래 포함) + 오른손 멜로디 + 6음 화음
const beat = (time, duration, pitches) => ({ time, duration, notes: pitches.map(p => ({ pitch: p })) });
const PIANO = {
  version: 3, bpm: 90, instrument: 'piano',
  measures: [
    { id: 1, timeSig: { num: 4, den: 4 }, beats: [
      beat(0, 48, [36, 72]), beat(48, 48, [74]), beat(96, 48, [43, 76]), beat(144, 48, [48, 52, 55, 60, 64, 79]),
    ] },
    { id: 2, timeSig: { num: 4, den: 4 }, beats: [
      beat(0, 96, [33, 69, 72, 76]), beat(96, 96, [38, 74]),
    ] },
  ],
};

(async () => {
  const b = await chromium.launch();
  const errs = [];
  for (const theme of ['light', 'dark']) {
    const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', e => errs.push(e.message));
    page.on('dialog', d => d.accept()); // "새 악보" 확인 창
    await page.goto(BASE_URL);
    await page.evaluate(([s, t]) => {
      localStorage.clear(); localStorage.setItem('tabEditorScore', s); localStorage.setItem('tabEditorTheme', t);
    }, [JSON.stringify(PIANO), theme]);
    await page.reload(); await page.waitForTimeout(250);
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
    const status = () => page.textContent('.status-message');
    const dialog = page.locator('.convert-dialog');
    const checked = () => page.locator('.convert-dialog input[name="guitar-switch-mode"]:checked').inputValue();
    const allNotes = (d) => d.measures.flatMap(m => m.beats.flatMap(bt => bt.notes));
    const original = JSON.stringify((await saved()).measures);

    // 창이 뜸. 기본값은 원곡 패널 옵션과 같은 설정 (처음엔 솔로 편곡)
    await page.click('button:text-is("기타")');
    await dialog.waitFor();
    assert.equal(await checked(), 'solo');
    assert.equal(await page.evaluate(() => document.activeElement.value), 'solo', 'focus on the checked mode');
    assert.ok(!(await page.isDisabled('select[aria-label="바꾸기 화음"]')));
    await page.screenshot({ path: output(`guitarswitch_${theme}.png`), clip: { x: 0, y: 0, width: 1440, height: 640 } });
    // "그대로"를 고르면 솔로 편곡 세부 옵션은 꺼짐
    await page.check('.convert-dialog input[value="plain"]');
    assert.ok(await page.isDisabled('select[aria-label="바꾸기 화음"]'));
    // 창이 열린 동안 편집 키(건반 Q = C4)는 막힘
    await page.keyboard.press('q'); await page.waitForTimeout(80);
    assert.equal(JSON.stringify((await saved()).measures), original, 'keys blocked while the dialog is open');
    // Esc = 취소: 피아노 그대로
    await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    assert.equal(await dialog.count(), 0);
    assert.equal((await saved()).instrument, 'piano');
    assert.ok(/기타로 바꾸지 않았습니다/.test(await status()));

    // Enter = 바꾸기 (다시 열면 고른 값이 아니라 기억한 값: 솔로 편곡). 원곡 MIDI 없이 지금 악보로 솔로 편곡
    await page.click('button:text-is("기타")'); await dialog.waitFor();
    assert.equal(await checked(), 'solo', 'cancel does not remember');
    await page.keyboard.press('Enter'); await page.waitForTimeout(250);
    assert.equal(await dialog.count(), 0);
    assert.ok(/기타로 바꿨습니다 \(솔로 편곡\): 멜로디 \d+음, 베이스 \d+음, 화음 \d+음 \/ 원래 17음/.test(await status()), await status());
    let d = await saved();
    assert.equal(d.instrument, undefined, 'guitar');
    assert.ok(allNotes(d).every(n => n.string >= 1 && n.pitch >= 40), 'all playable');
    assert.ok(d.measures.every(m => m.beats.every(bt => bt.notes.length <= 4)));
    assert.ok(allNotes(d).some(n => n.pitch === 79), 'melody kept');

    // 되돌리기 → 피아노 악보 그대로
    await page.click('body', { position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+z'); await page.waitForTimeout(200);
    d = await saved();
    assert.equal(d.instrument, 'piano');
    assert.equal(JSON.stringify(d.measures), original, 'undo restores the piano score');

    // 칠 수 있게: 음은 그대로 두고 옥타브만 옮김. 고른 값은 원곡 패널 옵션에도 기억
    await page.click('button:text-is("기타")'); await dialog.waitFor();
    await page.check('.convert-dialog input[value="playable"]');
    await page.click('.convert-dialog-ok'); await page.waitForTimeout(250);
    assert.ok(/기타로 바꿨습니다 \(칠 수 있게\): 칠 수 있게 옥타브를 옮긴 음 \d+개\(보라색\), 뺀 음 \d+개/.test(await status()), await status());
    assert.ok(await page.locator('.score-overlay .moved-note').count() > 0, 'purple marks');
    const remembered = await page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorGuitarConvert')));
    assert.equal(remembered.mode, 'playable');
    await page.click('button:text-is("피아노")'); await page.waitForTimeout(100);
    await page.click('button:text-is("기타")'); await dialog.waitFor();
    assert.equal(await checked(), 'playable', 'next time the remembered mode is checked');
    await page.click('.convert-dialog button:text-is("취소")'); await page.waitForTimeout(100);

    // 빈 악보는 창 없이 바로 기타로
    await page.click('button[title^="새 악보"]'); await page.waitForTimeout(150);
    await page.click('button:text-is("기타")'); await page.waitForTimeout(150);
    assert.equal(await dialog.count(), 0, 'no dialog for an empty score');
    assert.equal((await saved()).instrument, undefined);
    await page.close();
  }
  console.log(errs.join('\n') || 'guitar switch dialog UI tests passed'); await b.close();
  if (errs.length) process.exit(1);
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
