// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
const seed = (page, measures) => page.evaluate(m => localStorage.setItem('tabEditorScore', JSON.stringify({ version: 2, bpm: 120, measures: m })), measures);
const read = page => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')).measures);
const M = (id, beats) => ({ id, timeSig: { num: 4, den: 4 }, beats });
// v3 노트를 비교하기 쉬운 "줄: 프렛" 모양으로 바꿔서 비교
const TUN = { 1: 64, 2: 59, 3: 55, 4: 50, 5: 45, 6: 40 };
const byString = (b, f) => { const o = {}; [...b.notes].sort((x, y) => x.string - y.string).forEach(n => { const v = f(n); if (v !== undefined) o[n.string] = v; }); return o; };
const oldNotes = b => JSON.stringify(byString(b, n => (n.mute ? 'X' : n.pitch - TUN[n.string])));
const oldSustain = b => { const o = byString(b, n => n.sustain); return Object.keys(o).length ? JSON.stringify(o) : ''; };
const flat = ms => ms.flatMap((m, i) => m.beats.map(b => [i, b.time, b.duration, oldNotes(b), b.tieId ? 'T' : '', oldSustain(b)])).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await b.newPage({ viewport: { width: 1500, height: 800 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  const key = async k => { await page.keyboard.press(k); await page.waitForTimeout(30); };
  await page.goto(BASE_URL);

  // 0) 입력 모드에서는 비활성
  await seed(page, [M(1, [])]); await page.reload();
  const lenBtn = 'button[title^="선택한 노트 길이를"]', extBtn = 'button[title^="선택한 노트를 다음"]';
  assert.equal(await page.$eval(lenBtn, e => e.disabled), true);
  assert.equal(await page.$eval(extBtn, e => e.disabled), true);

  // A) 1, 2, 0.5, 2, 3박 → 모두 선택 → 1박으로 (리플)
  await seed(page, [M(1, [
    { time: 0, duration: 48, notes: { 1: 0 } }, { time: 48, duration: 96, notes: { 1: 1 } },
    { time: 144, duration: 24, notes: { 1: 2 } }, { time: 168, duration: 96, notes: { 1: 3 } }]),
    M(2, [{ time: 72, duration: 144, notes: { 1: 5 } }])]);
  await page.reload(); await page.waitForSelector('svg'); await page.waitForTimeout(150); await page.mouse.click(5, 5);
  await key('`');
  for (let i = 0; i < 4; i++) await key('Shift+ArrowRight');
  assert.equal(await page.$eval(lenBtn, e => e.disabled), false);
  await page.click(lenBtn);
  let ms = await read(page);
  console.log('A', JSON.stringify(flat(ms).map(r => r.slice(0, 3))));
  assert.deepEqual(flat(ms).map(r => r.slice(0, 3)), [[0, 0, 48], [0, 48, 48], [0, 96, 48], [0, 144, 48], [1, 0, 48]]);
  // 선택 유지 → 한 번 더 눌러도 그대로
  await page.click(lenBtn);
  assert.deepEqual(flat(await read(page)).map(r => r.slice(0, 3)), [[0, 0, 48], [0, 48, 48], [0, 96, 48], [0, 144, 48], [1, 0, 48]]);
  await key('`');

  // B) 1박, 빈 3박, 1박 → 첫 노트 선택 → 4박
  await seed(page, [M(1, [{ time: 0, duration: 48, notes: { 2: 1 } }]), M(2, [{ time: 0, duration: 48, notes: { 2: 3 } }])]);
  await page.reload(); await page.waitForSelector('svg'); await page.waitForTimeout(150); await page.mouse.click(5, 5);
  await key('`'); await page.click(extBtn);
  ms = await read(page);
  console.log('B', JSON.stringify(flat(ms)));
  assert.deepEqual(flat(ms).map(r => r.slice(0, 3)), [[0, 0, 192], [1, 0, 48]]);
  await key('`');

  // C) 마디를 넘는 늘리기 → 붙임줄로 분할
  await seed(page, [M(1, [{ time: 96, duration: 48, notes: { 3: 2 } }]), M(2, [{ time: 48, duration: 48, notes: { 3: 4 } }])]);
  await page.reload(); await page.waitForSelector('svg'); await page.waitForTimeout(150); await page.mouse.click(5, 5);
  // 커서를 노트 위치(1마디 96)로: 오른쪽 2번
  await key('ArrowRight'); await key('ArrowRight');
  await key('`'); await page.click(extBtn);
  ms = await read(page);
  console.log('C', JSON.stringify(flat(ms)));
  assert.deepEqual(flat(ms).map(r => r.slice(0, 5)), [[0, 96, 96, '{"3":2}', 'T'], [1, 0, 48, '{"3":2}', 'T'], [1, 48, 48, '{"3":4}', '']]);
  await key('`');

  // D) 화음 중 일부만 선택 → 그 음만 sustain
  await seed(page, [M(1, [{ time: 0, duration: 48, notes: { 1: 0, 2: 1 } }, { time: 144, duration: 48, notes: { 3: 0 } }])]);
  await page.reload(); await page.waitForSelector('svg'); await page.waitForTimeout(150); await page.mouse.click(5, 5);
  await key('`'); // 가장 가까운 노트 = 1번줄
  await page.click(extBtn);
  ms = await read(page);
  console.log('D', JSON.stringify(flat(ms)));
  assert.deepEqual(flat(ms)[0], [0, 0, 48, '{"1":0,"2":1}', '', '{"1":144}']);
  // 마지막 노트만 선택 → 뒤에 노트 없음
  await key('ArrowRight'); await key('ArrowRight');
  await page.click(extBtn);
  assert.deepEqual(flat(await read(page))[1], [0, 144, 48, '{"3":0}', '', '']);
  await key('`');

  // E) 스페이스바 포커스 문제: 버튼 클릭 후 포커스가 남지 않음, 스페이스바는 재생/정지만
  await page.click('button[title="처음부터 재생"]'); await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'BODY');
  const playheadOn = () => page.evaluate(() => document.querySelector('.playhead').style.display === 'block');
  assert.equal(await playheadOn(), true);
  await key(' '); await page.waitForTimeout(150);
  assert.equal(await playheadOn(), false, 'space should stop, not re-press the play button');
  // 메트로놈 토글 클릭 후 스페이스 → 메트로놈 상태 그대로, 재생 시작
  const metroBg = () => page.$eval('button[title="메트로놈 켜기/끄기"]', e => e.getAttribute('aria-pressed'));
  await page.click('button[title="메트로놈 켜기/끄기"]'); const before = await metroBg();
  await key(' '); await page.waitForTimeout(150);
  assert.equal(await metroBg(), before, 'space must not toggle metronome again');
  await key(' ');
  // BPM 입력 후 Enter → 포커스 빠지고 단축키 동작
  await page.click('input[type=number]'); await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'BODY');

  await page.screenshot({ path: output('shot_step2.png'), clip: { x: 40, y: 40, width: 1300, height: 60 } });
  assert.ok(!errs.length, errs.join('\n'));
  console.log('step2 tests passed'); await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
