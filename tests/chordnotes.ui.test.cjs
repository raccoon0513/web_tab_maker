// 실행: npm test (tests/README.md 참고)
// 코드 모드 4단계: "코드 표기만"을 끄면 구성음도 넣음 (기본형, 근음 = 입력 옥타브의 C~B, 길이 = 퀀타이즈 한 칸),
// 넣은 음이 골라진 채로 ↑↓·-/=·Delete, Alt+↑↓ 전위(기호는 슬래시 표기로). 피아노·기타
const { BASE_URL, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL);
  const empty = [{ id: 1, timeSig: { num: 4, den: 4 }, beats: [] }];
  const seed = (data, extra = {}) => page.evaluate(([d, x]) => {
    localStorage.clear();
    localStorage.setItem('tabEditorPianoKeys', '0');
    localStorage.setItem('tabEditorChordSymbolOnly', '0');
    Object.entries(x).forEach(([k, v]) => localStorage.setItem(k, v));
    localStorage.setItem('tabEditorScore', JSON.stringify(d));
  }, [data, extra]);
  const open = async (data, extra) => {
    await seed(data, extra);
    await page.reload(); await page.waitForTimeout(300);
    await page.click('body', { position: { x: 5, y: 5 } });
    await page.keyboard.press('a');
    assert.equal(await page.locator('.chord-panel').count(), 1);
  };
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
  const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(40); };
  const status = () => page.textContent('.status-message');
  // 마디 m의 time 자리 음: 피아노는 높이, 기타는 "줄:높이"
  const notesAt = async (m, t) => {
    const beat = (await saved()).measures[m].beats.find(x => x.time === t);
    if (!beat) return null;
    return beat.notes.map(n => (n.string ? `${n.string}:${n.pitch}` : n.pitch)).sort((x, y) => String(x).localeCompare(String(y), 'en', { numeric: true }));
  };
  const pitchesAt = async (m, t) => (await saved()).measures[m].beats.find(x => x.time === t).notes.map(n => n.pitch).sort((x, y) => x - y);
  const durAt = async (m, t) => (await saved()).measures[m].beats.find(x => x.time === t).duration;
  const symbols = async () => (await saved()).measures.flatMap((m, mi) => (m.chords || []).map(c => [mi + 1, c.time, c.quality === 'NC' ? 'N.C.' : c.root + (c.quality === 'maj' ? '' : c.quality) + (c.bass ? '/' + c.bass : '')]));

  // --- 피아노 ---
  await open({ version: 4, bpm: 120, instrument: 'piano', measures: empty });
  assert.equal(await page.getAttribute('.chord-symbol-only', 'aria-pressed'), 'false');
  // Enter: C 기본형 C3 E3 G3, 한 마디(퀀타이즈 기본) 길이, 기호 C, 커서는 다음 마디
  await key('Enter');
  assert.deepEqual(await pitchesAt(0, 0), [48, 52, 55]);
  assert.equal(await durAt(0, 0), 192);
  assert.deepEqual(await symbols(), [[1, 0, 'C']]);
  assert.equal(await page.locator('.chord-panel').count(), 1, 'still chord mode');
  // 넣은 음이 골라져 있음: ↑ = 반음, Shift+↑ = 옥타브, ↓로 돌아옴
  await key('ArrowUp');
  assert.deepEqual(await pitchesAt(0, 0), [49, 53, 56]);
  await key('ArrowDown');
  assert.deepEqual(await pitchesAt(0, 0), [48, 52, 55]);
  await key('Shift+ArrowUp');
  assert.deepEqual(await pitchesAt(0, 0), [60, 64, 67]);
  await key('Shift+ArrowDown');
  // 기호는 음을 고쳐도 그대로
  assert.deepEqual(await symbols(), [[1, 0, 'C']]);
  // Alt+↑ 전위: 맨 아래 음이 한 옥타브 위로, 기호는 슬래시
  await key('Alt+ArrowUp');
  assert.deepEqual(await pitchesAt(0, 0), [52, 55, 60]);
  assert.deepEqual(await symbols(), [[1, 0, 'C/E']]);
  assert.ok(/위로 전위했습니다. 코드 기호: C\/E/.test(await status()), await status());
  await key('Alt+ArrowUp');
  assert.deepEqual(await pitchesAt(0, 0), [55, 60, 64]);
  assert.deepEqual(await symbols(), [[1, 0, 'C/G']]);
  await key('Alt+ArrowUp');
  assert.deepEqual(await pitchesAt(0, 0), [60, 64, 67]);
  assert.deepEqual(await symbols(), [[1, 0, 'C']]);
  await key('Alt+ArrowDown');
  assert.deepEqual(await pitchesAt(0, 0), [55, 60, 64]);
  assert.deepEqual(await symbols(), [[1, 0, 'C/G']]);
  await key('Alt+ArrowDown'); await key('Alt+ArrowDown');
  assert.deepEqual(await pitchesAt(0, 0), [48, 52, 55]);
  assert.deepEqual(await symbols(), [[1, 0, 'C']]);
  // - = 길이 (선택 모드와 같은 키). 창의 버튼을 눌러도 선택은 그대로
  await page.click('.chord-symbol-only'); await page.click('.chord-symbol-only');
  await page.click('body', { position: { x: 5, y: 5 } });
  await key('-');
  assert.equal(await durAt(0, 0), 96, 'shorter');
  // Delete = 고른 음 지우기 (기호는 그대로), 되돌리기
  await key('Delete');
  assert.equal((await saved()).measures[0].beats.length, 0);
  assert.deepEqual(await symbols(), [[1, 0, 'C']]);
  await key('Control+z');
  assert.deepEqual(await pitchesAt(0, 0), [48, 52, 55]);
  await key('Delete');   // 되돌리면 선택은 풀려 있음: 커서 칸의 기호를 지움 (음은 그대로)
  assert.deepEqual(await symbols(), []);
  assert.deepEqual(await pitchesAt(0, 0), [48, 52, 55]);
  // 고른 음이 없으면 Alt+↑는 알림만
  await key('Alt+ArrowUp');
  assert.ok(/전위할 음이 없습니다/.test(await status()));

  // 퀀타이즈 박, 슬래시 코드(Am7/G), 입력 옥타브 C4: 근음 A4, 베이스 G는 그 아래
  await open({ version: 4, bpm: 120, instrument: 'piano', measures: [{ ...empty[0], beats: [{ time: 48, duration: 48, notes: [{ pitch: 69 }] }] }] },
    { tabEditorChordQuantize: 'beat', tabEditorOctave: '4' });
  await key('ArrowRight');
  await page.fill('.chord-search', 'Am7/G'); await page.press('.chord-search', 'Enter');
  // 이미 있던 A4(69)와 합쳐짐 (같은 높이는 하나)
  assert.deepEqual(await pitchesAt(0, 48), [67, 69, 72, 76, 79]);
  assert.equal(await durAt(0, 48), 48);
  assert.deepEqual(await symbols(), [[1, 48, 'Am7/G']]);
  // Esc = 선택 풀기 → ↑는 음을 안 옮김
  await page.click('body', { position: { x: 5, y: 5 } });
  await key('Escape'); await key('ArrowUp');
  assert.deepEqual(await pitchesAt(0, 48), [67, 69, 72, 76, 79]);
  // N.C.는 음 없음
  await page.fill('.chord-search', 'N.C.'); await page.press('.chord-search', 'Enter');
  assert.equal((await saved()).measures[0].beats.filter(x => x.time === 96).length, 0);
  // 코드 표기만을 켜면 기호만 (Am을 골라 다음 칸에)
  await page.click('.chord-symbol-only');
  await page.click('.chord-qualities .chord-item:text-is("m")');
  await page.click('body', { position: { x: 5, y: 5 } });
  await key('n'); await key('Enter');
  assert.equal((await saved()).measures[0].beats.filter(x => x.time === 144).length, 0, 'symbol only');
  assert.deepEqual(await symbols(), [[1, 48, 'Am7/G'], [1, 96, 'N.C.'], [1, 144, 'Am']]);

  // --- 기타 ---
  await open({ version: 4, bpm: 120, measures: empty });
  await key('Enter');
  // C3 E3 G3를 빈 줄 중 가장 낮은 프렛에: 5번 줄 3프렛, 4번 줄 2프렛, 3번 줄 개방
  assert.deepEqual(await notesAt(0, 0), ['3:55', '4:52', '5:48']);
  await page.screenshot({ path: output('chordnotes_light.png'), clip: { x: 0, y: 0, width: 1400, height: 420 } });
  await page.click('button[title="어두운 화면으로"]'); await page.waitForTimeout(150);
  await page.screenshot({ path: output('chordnotes_dark.png'), clip: { x: 0, y: 0, width: 1400, height: 420 } });
  await page.click('button[title="밝은 화면으로"]');
  await page.click('body', { position: { x: 5, y: 5 } });
  await key('Alt+ArrowUp');
  // C3이 C4로: 빈 줄 중 가장 낮은 프렛 = 2번 줄 1프렛
  assert.deepEqual(await notesAt(0, 0), ['2:60', '3:55', '4:52']);
  assert.deepEqual(await symbols(), [[1, 0, 'C/E']]);
  // Ctrl+↓: 고른 음을 굵은 줄 쪽으로 (선택 모드와 같음)
  await key('Control+ArrowDown');
  assert.notDeepEqual(await notesAt(0, 0), ['2:60', '3:55', '4:52']);
  await key('Control+z');
  assert.deepEqual(await notesAt(0, 0), ['2:60', '3:55', '4:52']);
  // A로 나오기
  await key('a');
  assert.equal(await page.locator('.chord-panel').count(), 0);

  console.log(errs.join('\n') || 'chord notes UI tests passed'); await b.close();
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
