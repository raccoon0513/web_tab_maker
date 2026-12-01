// 실행: npm test (tests/README.md 참고)
// 원곡 패널의 "기타 변환" 옵션: 기본값(솔로 편곡), 솔로 편곡 결과와 알림, 그대로 / 칠 수 있게,
// 솔로 편곡이 아니면 세부 옵션이 꺼짐, 멜로디 트랙 지정, 화음 0음, 새로고침해도 기억, 다른 원곡이면 트랙 지정은 자동으로
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');

(async () => {
  const b = await chromium.launch();
  const errs = [];
  for (const theme of ['light', 'dark']) {
    const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', e => errs.push(e.message));
    page.on('dialog', d => d.accept());
    await page.goto(BASE_URL);
    await page.evaluate(t => { localStorage.clear(); localStorage.setItem('tabEditorTheme', t); localStorage.setItem('tabEditorView', 'both'); }, theme);
    await page.reload(); await page.waitForTimeout(200);
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
    const status = () => page.textContent('.status-message');
    const opt = (label) => page.locator(`select[aria-label="기타 변환 ${label}"]`);
    const convert = async () => { await page.click('button:text-is("기타 악보로 변환")'); await page.waitForTimeout(250); };
    const allNotes = (d) => d.measures.flatMap(m => m.beats.flatMap(bt => bt.notes));

    await page.setInputFiles('input[accept*=".mid"]', fixture('piano2.mid')); await page.waitForTimeout(200);

    // 기본값
    assert.ok(await page.locator('.source-options').isVisible());
    assert.equal(await opt('편곡').inputValue(), 'solo');
    assert.equal(await opt('멜로디').inputValue(), 'auto');
    assert.equal(await opt('베이스').inputValue(), 'auto');
    assert.equal(await opt('베이스 리듬').inputValue(), 'strong');
    assert.equal(await opt('화음').inputValue(), '2');
    assert.equal(await opt('화음 간격').inputValue(), 'half');
    const trackLabels = await opt('멜로디').locator('option').allTextContents();
    assert.deepEqual(trackLabels, ['자동', 'Right Hand', 'Left Hand']);
    await page.screenshot({ path: output(`guitarconvert_${theme}.png`), clip: { x: 0, y: 60, width: 1440, height: 260 } });

    // 솔로 편곡: 멜로디(가장 높은 음 줄기) + 강박 베이스 + 화음, 모두 줄에 놓이고 한 박 4음까지
    await convert();
    assert.ok(/기타 악보로 변환했습니다 \(솔로 편곡\): 멜로디 32음\(가장 높은 음\), 베이스 8음\(가장 낮은 음\), 화음 7음 \/ 원곡 58음, 8마디, BPM 96/.test(await status()), await status());
    let d = await saved();
    assert.ok(allNotes(d).every(n => n.string >= 1), 'all placed');
    assert.ok(d.measures.every(m => m.beats.every(bt => bt.notes.length <= 4)));
    assert.equal(allNotes(d).length, 47);

    // 그대로: 줄 배치만, E2 아래 음은 빨간색
    await opt('편곡').selectOption('plain');
    assert.ok(await opt('멜로디').isDisabled() && await opt('화음').isDisabled(), 'details only for solo');
    await convert();
    assert.ok(/\(그대로\): 음 58개.*칠 수 없는 음 8개는 빨간색/.test(await status()), await status());
    assert.ok(await page.locator('.unplaced-mark').count() > 0);

    // 칠 수 있게: 음은 그대로 두고 옥타브만 옮김
    await opt('편곡').selectOption('playable');
    await convert();
    assert.ok(/\(칠 수 있게\): 음 58개.*옮긴 음 11개\(보라색\), 뺀 음 0개/.test(await status()), await status());

    // 솔로 편곡 + 멜로디를 Left Hand로 지정 + 화음 0음
    await opt('편곡').selectOption('solo');
    await opt('멜로디').selectOption({ label: 'Left Hand' });
    await opt('화음').selectOption('0');
    await convert();
    assert.ok(/멜로디 \d+음\(Left Hand\).*화음 0음/.test(await status()), await status());

    // 새로고침해도 기억
    await page.reload(); await page.waitForTimeout(250);
    assert.equal(await opt('편곡').inputValue(), 'solo');
    assert.equal(await opt('화음').inputValue(), '0');
    assert.equal(await opt('멜로디').inputValue(), '2', 'same source keeps the chosen melody track');

    // 다른 원곡(같은 파일을 다시 가져와도 새 원곡)이면 트랙 지정은 자동으로
    await page.setInputFiles('input[accept*=".mid"]', fixture('piano2.mid')); await page.waitForTimeout(200);
    assert.equal(await opt('멜로디').inputValue(), 'auto');
    assert.equal(await opt('화음').inputValue(), '0', 'other options stay');
    await page.close();
  }
  console.log(errs.join('\n') || 'guitar convert options UI tests passed'); await b.close();
  if (errs.length) process.exit(1);
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
