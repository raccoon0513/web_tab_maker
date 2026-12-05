// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const M = (id, beats) => ({ id, timeSig: { num: 4, den: 4 }, beats });
const seed = (page, measures) => page.evaluate(m => localStorage.setItem('tabEditorScore', JSON.stringify({ version: 3, bpm: 120, measures: m })), measures);
const read = page => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
const notesAt = (d, mi, t) => [...d.measures[mi].beats.find(b => b.time === t).notes].sort((a, b) => a.string - b.string);
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await b.newPage({ viewport: { width: 1400, height: 800 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  const key = async k => { await page.keyboard.press(k); await page.waitForTimeout(40); };
  const fresh = async (measures) => { await seed(page, measures); await page.reload(); await page.waitForSelector('svg'); await page.waitForTimeout(120); await page.mouse.click(5, 5); };
  await page.goto(BASE_URL);

  // 1) ↑: 음높이만 1 올라가고 줄은 그대로 (프렛은 계산)
  await fresh([M(1, [{ time: 0, duration: 48, notes: [{ pitch: 60, string: 2, sustain: 96 }] }])]);
  await key('`'); await key('ArrowUp');
  let d = await read(page);
  assert.equal(d.version, 4);
  assert.deepEqual(notesAt(d, 0, 0), [{ pitch: 61, string: 2, sustain: 96 }], 'pitch+1, sustain kept');
  // 화면 숫자 = 계산된 프렛 2
  assert.ok((await page.$$eval('svg text', ts => ts.map(t => t.textContent))).includes('2'));

  // 2) ↓로 개방현 아래가 되면 굵은 줄로 이동: 2번줄 0프렛(B3=59) → 58 → 3번줄 3프렛
  await fresh([M(1, [{ time: 0, duration: 48, notes: [{ pitch: 59, string: 2 }] }])]);
  await key('`'); await key('ArrowDown');
  assert.deepEqual(notesAt(await read(page), 0, 0), [{ pitch: 58, string: 3 }]);

  // 3) Shift+↑: 한 옥타브
  await key('Shift+ArrowUp');
  assert.deepEqual(notesAt(await read(page), 0, 0), [{ pitch: 70, string: 3 }]);

  // 4) Ctrl+↓: 같은 음 그대로 굵은 줄로 (3번줄 15프렛 → 4번줄 20프렛)
  await key('Control+ArrowDown');
  assert.deepEqual(notesAt(await read(page), 0, 0), [{ pitch: 70, string: 4 }]);
  // Ctrl+↑ 두 번: 4 → 3 → 2번줄. 2번줄 개방현(59)보다 높으니 옥타브 보정 없음
  await key('Control+ArrowUp'); await key('Control+ArrowUp');
  assert.deepEqual(notesAt(await read(page), 0, 0), [{ pitch: 70, string: 2 }]);
  await key('`');

  // 5) Ctrl+↑로 개방현보다 낮아지면 한 옥타브 올림: 6번줄 F2(41) → 5번줄(A2=45) → 53
  await fresh([M(1, [{ time: 0, duration: 48, notes: [{ pitch: 41, string: 6 }] }])]);
  await key('`'); await key('Control+ArrowUp');
  assert.deepEqual(notesAt(await read(page), 0, 0), [{ pitch: 53, string: 5 }]);
  await key('`');

  // 6) 화음에서 두 음을 함께 내려도 서로 자리를 비켜 줌
  //    1번줄 개방 E4(64)와 2번줄 개방 B3(59)을 -1: 둘 다 개방현 아래라 굵은 줄로 가야 함.
  //    B3가 먼저 3번줄로 비켜 주고, 그 빈 2번줄로 D#4가 들어감
  await fresh([M(1, [{ time: 0, duration: 48, notes: [{ pitch: 64, string: 1 }, { pitch: 59, string: 2 }] }])]);
  await key('`'); await key('Shift+ArrowRight');
  await key('ArrowDown');
  assert.deepEqual(notesAt(await read(page), 0, 0), [{ pitch: 63, string: 2 }, { pitch: 58, string: 3 }]);
  await key('`');

  // 7) TAB 입력 모드: 4번 줄로 가서 X → 그 줄에 있던 음이 뮤트로 바뀜
  await fresh([M(1, [{ time: 0, duration: 48, notes: [{ pitch: 50, string: 4 }, { pitch: 55, string: 3 }] }])]);
  await key(']'); await key('ArrowDown'); await key('ArrowDown'); await key('ArrowDown'); await key('x'); await key(']');
  assert.deepEqual(notesAt(await read(page), 0, 0), [{ pitch: 55, string: 3 }, { string: 4, mute: true }]);

  // 8) 입력: 빈 줄 중 가장 낮은 프렛 (C4 두 번 → 2번줄 1프렛, 3번줄 5프렛)
  await fresh([M(1, [])]);
  await page.keyboard.down('q'); await page.keyboard.down('q'); await page.keyboard.up('q'); await page.waitForTimeout(60);
  await key('ArrowLeft');
  await key('q');
  d = await read(page);
  assert.deepEqual(notesAt(d, 0, 0), [{ pitch: 60, string: 2 }, { pitch: 60, string: 3 }]);

  // 9) 예전 v2 JSON 파일 불러오기 → v3로 변환
  const v2 = { version: 2, bpm: 77, measures: [{ id: 1, timeSig: { num: 3, den: 4 }, beats: [{ time: 0, duration: 48, notes: { 6: 0, 1: 'X' }, sustain: { 6: 144 } }] }] };
  fs.writeFileSync(output('old_v2.json'), JSON.stringify(v2));
  await page.setInputFiles('input[type=file][accept=".json"]', output('old_v2.json')); await page.waitForTimeout(200);
  d = await read(page);
  assert.equal(d.version, 4); assert.equal(d.bpm, 77);
  assert.deepEqual(notesAt(d, 0, 0), [{ string: 1, mute: true }, { pitch: 40, string: 6, sustain: 144 }]);
  assert.equal(await page.$eval('.status-message', e => e.textContent), '악보를 불러왔습니다.');

  // 10) 저장 파일도 v3
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button[title^="악보를 파일"]')]);
  const saved = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  assert.equal(saved.version, 4); assert.ok(Array.isArray(saved.measures[0].beats[0].notes));

  assert.ok(!errs.length, errs.join('\n'));
  console.log('v3 model tests passed'); await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
