// 실행: npm test (tests/README.md 참고)
// "코드 같이" 토글 (CHORD_MODE_PLAN.md 10장): Delete·Ctrl+D·Ctrl+C/X/V·박자 바꾸기에서 코드 기호가 음과 같이 움직임. 끄면 원래 시각에 그대로
const { BASE_URL, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL);
  const q = (t) => ({ time: t, duration: 48, notes: [{ pitch: 60, string: 2 }] });
  const seed = (measures) => page.evaluate((ms) => {
    localStorage.clear();
    localStorage.setItem('tabEditorPianoKeys', '0');
    localStorage.setItem('tabEditorScore', JSON.stringify({ version: 4, bpm: 120, measures: ms }));
  }, measures);
  const base = [
    { id: 1, timeSig: { num: 4, den: 4 }, beats: [0, 48, 96, 144].map(q), chords: [{ time: 0, root: 'C', quality: 'maj' }, { time: 96, root: 'F', quality: 'maj' }] },
    { id: 2, timeSig: { num: 4, den: 4 }, beats: [0, 48].map(q), chords: [{ time: 0, root: 'G', quality: '7' }] },
  ];
  await seed(base);
  await page.reload(); await page.waitForTimeout(300);
  await page.click('body', { position: { x: 5, y: 5 } });

  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
  // 코드 기호를 [마디 번호, 위치, 이름]으로
  const chords = async () => (await saved()).measures.flatMap((m, mi) => (m.chords || []).map(c => [mi + 1, c.time, c.root + (c.quality === 'maj' ? '' : c.quality)]));
  const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(40); };
  const status = () => page.textContent('.status-message');
  const toggle = '.chord-follow-toggle';
  const pressed = async () => (await page.getAttribute(toggle, 'aria-pressed')) === 'true';
  const posBeats = async () => {
    const m = (await page.textContent('.statusbar')).match(/위치\s*(\d+)마디 ([\d.]+)박/);
    return (Number(m[1]) - 1) * 4 + Number(m[2]) - 1;
  };
  // 4/4 악보에서 커서를 (마디, 박)으로 (박 = 1부터)
  const goto = async (mNum, beat) => {
    await key('Escape');
    for (let i = 0; i < 20; i++) {
      const d = (mNum - 1) * 4 + beat - 1 - await posBeats();
      if (d === 0) return;
      await key(d > 0 ? 'ArrowRight' : 'ArrowLeft');
    }
    throw new Error('goto');
  };

  // 기본 켬, 입력 모드 상태 줄에 있음
  assert.equal(await page.locator(toggle).count(), 1);
  assert.equal(await pressed(), true, 'default on');

  // Delete: 3박부터 2박(F 자리) 지우면 F는 지워지고 G7은 같이 당겨짐
  await goto(1, 3); await key('Shift+ArrowRight'); await key('Delete');
  assert.deepEqual(await chords(), [[1, 0, 'C'], [1, 96, 'G7']]);
  assert.ok(/코드 기호 1개 지움, 1개 같이 옮김/.test(await status()), await status());
  await key('Control+z');
  assert.deepEqual(await chords(), [[1, 0, 'C'], [1, 96, 'F'], [2, 0, 'G7']], 'undo');
  // 구간 없이 커서 자리 Delete (F 자리 음 1박): F만 지워지고 G7은 1박 당겨짐
  await goto(1, 3); await key('Delete');
  assert.deepEqual(await chords(), [[1, 0, 'C'], [1, 144, 'G7']]);
  assert.ok(/코드 기호 1개 지움, 1개 같이 옮김/.test(await status()));
  await key('Control+z');
  // Backspace는 자리가 그대로라 기호도 그대로
  await goto(1, 3); await key('Shift+ArrowRight'); await key('Backspace');
  assert.deepEqual(await chords(), [[1, 0, 'C'], [1, 96, 'F'], [2, 0, 'G7']]);
  await key('Control+z');

  // Ctrl+D: 1~2박을 복제하면 C도 복제, F와 G7은 2박 밀림
  await goto(1, 1); await key('Shift+ArrowRight'); await key('Control+d');
  assert.deepEqual(await chords(), [[1, 0, 'C'], [1, 96, 'C'], [2, 0, 'F'], [2, 96, 'G7']]);
  assert.ok(/코드 기호 1개 복제, 2개 같이 옮김/.test(await status()), await status());
  await key('Control+z');

  // Ctrl+C → Ctrl+V: 같은 자리의 기호는 붙인 것으로 바뀜
  await goto(1, 1); await key('Shift+ArrowRight'); await key('Control+c');
  assert.ok(/코드 기호 1개 포함/.test(await status()));
  await goto(2, 1); await key('Control+v');
  assert.deepEqual(await chords(), [[1, 0, 'C'], [1, 96, 'F'], [2, 0, 'C']]);
  assert.ok(/코드 기호 1개/.test(await status()));
  await key('Control+z');
  // Ctrl+X: 클립보드에는 기호도, 악보의 기호는 그대로
  await goto(1, 3); await key('Shift+ArrowRight'); await key('Control+x');
  assert.deepEqual(await chords(), [[1, 0, 'C'], [1, 96, 'F'], [2, 0, 'G7']]);
  assert.ok(/코드 기호 1개는 복사만/.test(await status()), await status());
  await goto(1, 1); await key('Control+v');
  assert.deepEqual(await chords(), [[1, 0, 'F'], [1, 96, 'F'], [2, 0, 'G7']], 'cut chord pasted');
  await key('Control+z'); await key('Control+z');
  assert.deepEqual(await chords(), [[1, 0, 'C'], [1, 96, 'F'], [2, 0, 'G7']]);

  // 끄면: Delete·Ctrl+D는 음만, 기호는 원래 시각에 그대로. 복사에도 기호가 안 들어감
  await page.click(toggle);
  assert.equal(await pressed(), false);
  await page.click('body', { position: { x: 5, y: 5 } });
  await goto(1, 3); await key('Shift+ArrowRight'); await key('Delete');
  assert.deepEqual(await chords(), [[1, 0, 'C'], [1, 96, 'F'], [2, 0, 'G7']], 'off: delete keeps chords');
  assert.equal((await saved()).measures[1].beats.length, 0, 'notes pulled (2마디 음이 1마디로)');
  await key('Control+z');
  await goto(1, 1); await key('Shift+ArrowRight'); await key('Control+d');
  assert.deepEqual(await chords(), [[1, 0, 'C'], [1, 96, 'F'], [2, 0, 'G7']], 'off: duplicate keeps chords');
  await key('Control+z');
  await goto(1, 1); await key('Shift+ArrowRight'); await key('Control+c');
  assert.ok(!/코드 기호/.test(await status()));
  // 새로고침해도 꺼진 채
  await page.reload(); await page.waitForTimeout(300);
  assert.equal(await pressed(), false, 'remembered');
  assert.equal(await page.evaluate(() => localStorage.getItem('tabEditorChordFollow')), '0');

  // 박자 바꾸기 (뒤 마디에 음이 넘치지 않는 악보)
  const short = [
    { id: 1, timeSig: { num: 4, den: 4 }, beats: [0, 48].map(q), chords: [{ time: 0, root: 'C', quality: 'maj' }, { time: 96, root: 'F', quality: 'maj' }] },
    { id: 2, timeSig: { num: 4, den: 4 }, beats: [0, 48].map(q), chords: [{ time: 0, root: 'G', quality: '7' }, { time: 144, root: 'A', quality: 'm' }] },
  ];
  const num = page.locator('xpath=//span[normalize-space()="박자"]/following-sibling::select[1]');
  // 꺼짐: 기호는 악보 처음부터의 시각 그대로 (3/4 마디 = 144). 마디를 넘는 기호(Am, 2마디 4박)가 있어도 바뀜
  await seed(short);
  await page.evaluate(() => localStorage.setItem('tabEditorChordFollow', '0'));
  await page.reload(); await page.waitForTimeout(300);
  await num.selectOption('3');
  assert.deepEqual((await saved()).measures.map(m => m.timeSig.num), [3, 3, 3]);
  assert.deepEqual(await chords(), [[1, 0, 'C'], [1, 96, 'F'], [2, 48, 'G7'], [3, 48, 'Am']]);   // Am = 192 + 144 = 336 = 3마디 2박
  assert.ok(/코드 기호는 원래 시각에 그대로/.test(await status()), await status());
  // 켬: 음처럼 (마디, 위치) 그대로라 Am(4박)이 넘쳐서 막힘. 넘치는 것이 없으면 같이 옮김
  await seed(short);
  await page.reload(); await page.waitForTimeout(300);
  assert.equal(await pressed(), true);
  await num.selectOption('3');
  assert.ok(/노트나 코드 기호가 있어 박자를 바꿀 수 없습니다/.test(await status()));
  assert.deepEqual((await saved()).measures.map(m => m.timeSig.num), [4, 4]);
  await seed(short.map((m, i) => (i === 1 ? { ...m, chords: [m.chords[0]] } : m)));
  await page.reload(); await page.waitForTimeout(300);
  await num.selectOption('3');
  assert.deepEqual(await chords(), [[1, 0, 'C'], [1, 96, 'F'], [2, 0, 'G7']]);
  assert.ok(/코드 기호 3개도 음과 같이 옮겼습니다/.test(await status()), await status());

  // 보이는 모드: 입력·TAB 입력·코드 (선택 모드에는 없음)
  await page.click('body', { position: { x: 5, y: 5 } });
  await key(']'); assert.equal(await page.locator(toggle).count(), 1, 'TAB');
  await key(']'); await key('`'); assert.equal(await page.locator(toggle).count(), 0, 'SELECT');
  await key('`'); await key('a'); assert.equal(await page.locator('.chord-panel').count(), 1);
  assert.equal(await page.locator(toggle).count(), 1, 'CHORD');
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.click('button[title="어두운 화면으로"]');
    await page.waitForTimeout(100);
    const box = await page.locator('.status-row').boundingBox();
    await page.screenshot({ path: output(`chordfollow_${theme}.png`), clip: { x: 0, y: box.y - 4, width: 900, height: box.height + 8 } });
  }

  console.log(errs.join('\n') || 'chord follow UI tests passed'); await b.close();
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
