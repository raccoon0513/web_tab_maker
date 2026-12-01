// 실행: npm test (tests/README.md 참고)
// 화면에서 MIDI 내보내기 → 그 파일을 MIDI 가져오기 → 원곡 패널 "기타 (줄 정보)" → 기타 악보로 변환 → TAB 그대로
const { BASE_URL, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');

// 줄을 일부러 "가장 낮은 프렛"이 아닌 곳에 둔 기타 악보 (자동 배치였다면 다른 줄로 갔을 음들) + 뮤트 + 빨간 음
const SCORE = {
  version: 3, bpm: 100,
  measures: [
    { id: 1, timeSig: { num: 4, den: 4 }, beats: [
      { time: 0, duration: 48, notes: [{ pitch: 64, string: 2 }, { pitch: 59, string: 3 }, { string: 6, mute: true }] }, // 2번 줄 5프렛, 3번 줄 4프렛
      { time: 48, duration: 48, notes: [{ pitch: 57, string: 4 }] },                                                    // 4번 줄 7프렛
      { time: 96, duration: 96, notes: [{ pitch: 35 }] },                                                               // E2 아래 (빨간 음)
    ] },
    { id: 2, timeSig: { num: 3, den: 4 }, beats: [
      { time: 0, duration: 144, notes: [{ pitch: 52, string: 5 }] },                                                    // 5번 줄 7프렛
    ] },
  ],
};

(async () => {
  const b = await chromium.launch();
  const errs = [];
  for (const theme of ['light', 'dark']) {
    const page = await b.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    page.on('pageerror', e => errs.push(e.message));
    const dialogs = []; page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
    await page.goto(BASE_URL);
    await page.evaluate(([s, t]) => { localStorage.clear(); localStorage.setItem('tabEditorScore', s); localStorage.setItem('tabEditorTheme', t); }, [JSON.stringify(SCORE), theme]);
    await page.reload(); await page.waitForTimeout(200);
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
    const status = () => page.textContent('.status-message');

    // 내보내기
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("MIDI 내보내기")')]);
    assert.equal(download.suggestedFilename(), 'guitar_tab_score.mid');
    const file = output(`export_${theme}.mid`);
    await download.saveAs(file);
    assert.ok(/채널 1~6.*채널 7/.test(await status()), 'export message');

    // 같은 파일 가져오기 → 줄 정보 트랙 하나
    await page.setInputFiles('input[accept*=".mid"]', file); await page.waitForTimeout(200);
    const rows = page.locator('.source-tracks tbody tr');
    assert.equal(await rows.count(), 1);
    assert.ok(/기타 \(줄 정보\)/.test(await rows.nth(0).textContent()));
    assert.equal((await rows.nth(0).locator("td.num").first().textContent()).trim(), "1, 2, 3, 4, 5, 7", "channels (6번 줄은 뮤트뿐이라 채널 6 없음)");

    // 기타 악보로 변환: 줄이 원래 자리 그대로, 뮤트 그대로, 박자 그대로.
    // 빨간 음(E2 아래 B1)은 편곡이 한 옥타브 올려(B2, 보라색) 줄에 놓음
    await page.click('button:text-is("기타 악보로 변환")'); await page.waitForTimeout(200);
    assert.ok(/기타 악보로 바꿀까요/.test(dialogs.at(-1)), 'confirm overwrite');
    let d = await saved();
    assert.equal(d.instrument, undefined, 'guitar');
    assert.equal(d.bpm, 100);
    const norm = (ms) => ms.map(m => [m.timeSig.num, m.timeSig.den, m.beats.map(bt => [bt.time, bt.duration,
      bt.notes.map(n => (n.mute ? `${n.string}X` : n.from != null ? `${n.from}->moved` : `${n.pitch}@${n.string ?? '-'}`)).sort().join(' ')])]);
    const expected = JSON.parse(JSON.stringify(SCORE.measures));
    expected[0].beats[2].notes = [{ pitch: 47, from: 35, string: 6 }];
    assert.deepEqual(norm(d.measures), norm(expected));
    const lifted = d.measures[0].beats[2].notes[0];
    assert.ok(lifted.pitch === 47 && lifted.from === 35 && lifted.string >= 5, `B1 lifted to B2: ${JSON.stringify(lifted)}`);
    assert.ok(/기타 악보로 변환했습니다/.test(await status()) && /옥타브를 옮긴 음 1개\(보라색\), 뺀 음 0개/.test(await status()), await status());
    // 편곡 기본값은 솔로 편곡이지만, 줄 정보 트랙은 덜어내지 않음
    assert.ok(/줄 정보가 있는 트랙이라 덜어내지 않고/.test(await status()), await status());
    await page.click('button:text-is("둘 다")'); await page.waitForTimeout(200);
    assert.ok(await page.locator(".vf-layer .vf-tabnote").count() > 0, "TAB shown");
    await page.screenshot({ path: output(`midiexport_${theme}.png`), clip: { x: 0, y: 0, width: 1440, height: 560 } });

    // 피아노 악보로 변환: 뮤트는 빠짐
    await page.click('button:text-is("피아노 악보로 변환")'); await page.waitForTimeout(200);
    d = await saved();
    assert.equal(d.instrument, 'piano');
    const notes = d.measures.flatMap(m => m.beats.flatMap(bt => bt.notes));
    assert.ok(notes.length === 5 && notes.every(n => !n.mute), 'mutes dropped for piano');

    // 빈 악보는 내보내지 않음
    await page.click('button[title^="새 악보"]'); await page.waitForTimeout(100);
    await page.click('button:has-text("MIDI 내보내기")'); await page.waitForTimeout(100);
    assert.ok(/내보낼 음이 없습니다/.test(await status()));
    await page.close();
  }
  console.log(errs.join('\n') || 'MIDI export UI tests passed'); await b.close();
  if (errs.length) process.exit(1);
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
