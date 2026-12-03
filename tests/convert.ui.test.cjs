// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const errs = [];
  for (const theme of ['light', 'dark']) {
    const page = await b.newPage({ viewport: { width: 1440, height: 900 } }); page.on('pageerror', e => errs.push(e.message));
    const dialogs = []; page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
    await page.goto(BASE_URL);
    await page.evaluate(t => { localStorage.clear(); localStorage.setItem('tabEditorTheme', t); }, theme); await page.reload(); await page.waitForTimeout(200);
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
    // 기존 악보에 음 하나
    await page.click('body', { position: { x: 5, y: 5 } }); await page.keyboard.press('q'); await page.waitForTimeout(50);
    await page.setInputFiles('input[accept*=".mid"]', fixture('piano2.mid')); await page.waitForTimeout(200);
    const boxes = page.locator('.source-tracks input[type=checkbox]');
    assert.equal(await boxes.count(), 2); assert.ok(await boxes.nth(0).isChecked() && await boxes.nth(1).isChecked());
    // 오른손만 → 변환
    await boxes.nth(1).uncheck();
    await page.click('button:text-is("피아노 악보로 변환")'); await page.waitForTimeout(200);
    assert.ok(/지금 악보는 사라집니다/.test(dialogs.at(-1)), 'confirm overwrite');
    let d = await saved();
    assert.equal(d.instrument, 'piano'); assert.equal(d.bpm, 96);
    const pitches = d.measures.flatMap(m => m.beats.flatMap(bt => bt.notes.map(n => n.pitch)));
    assert.equal(pitches.length, 26, 'melody notes: ' + pitches.length); assert.ok(pitches.every(p => p >= 72));
    assert.ok(/피아노 악보로 변환했습니다: 음 26개/.test(await page.textContent('.status-message')));
    // 두 트랙 모두, 8분 격자
    await boxes.nth(1).check(); await page.selectOption('select[aria-label="변환 격자"]', '8');
    await page.click('button:text-is("피아노 악보로 변환")'); await page.waitForTimeout(200);
    d = await saved();
    const all = d.measures.flatMap(m => m.beats.flatMap(bt => bt.notes));
    assert.ok(all.some(n => n.pitch < 48) && all.some(n => n.sustain), 'bass with sustain');
    assert.ok(await page.isDisabled('button:text-is("TAB")'), 'piano view');
    await page.screenshot({ path: output(`convert_${theme}.png`), clip: { x: 0, y: 0, width: 1440, height: 620 } });
    // 튜토로 볼 수 있음, 재생 오류 없음
    await page.click('button:text-is("튜토")'); await page.waitForTimeout(100);
    await page.keyboard.press(' '); await page.waitForTimeout(500); await page.keyboard.press(' ');
    await page.click('button:text-is("오선보")');
    // 기타로 바꾸면 묻는 창 → "그대로" = 줄 배치만
    await page.click('button:text-is("기타")'); await page.waitForSelector('.convert-dialog');
    await page.check('.convert-dialog input[value="plain"]'); await page.click('.convert-dialog-ok'); await page.waitForTimeout(150);
    d = await saved(); assert.equal(d.instrument, undefined);
    assert.ok(/기타로 바꿨습니다/.test(await page.textContent('.status-message')));
    // 아무 트랙도 없으면 버튼 꺼짐
    await boxes.nth(0).uncheck(); await boxes.nth(1).uncheck();
    assert.ok(await page.isDisabled('button:text-is("피아노 악보로 변환")'));
    await page.close();
  }
  console.log(errs.join('\n') || 'convert UI tests passed'); await b.close();
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
