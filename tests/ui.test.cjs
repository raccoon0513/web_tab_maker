// 실행: npm test (tests/README.md 참고)
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
const URL = BASE_URL;
const read = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
const key = async (page, k) => { await page.keyboard.down(k); await page.keyboard.up(k); await page.waitForTimeout(30); };

(async () => {
  const browser = await chromium.launch({ args:['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  // A. 구버전(v1) 캐시 자동 변환
  await page.goto(URL);
  await page.evaluate(() => localStorage.setItem('tabEditorScore', JSON.stringify(
    [{id:1,beats:[{time:0,duration:1,notes:{1:0}},{time:1.5,duration:0.5,notes:{2:3}},{time:3,duration:2,notes:{3:2},tieId:'t1'}]},
     {id:2,beats:[{time:0,duration:1,notes:{3:2},tieId:'t1'}]}])));
  await page.reload(); await page.waitForTimeout(200);
  let d = await read(page);
  assert.equal(d.version, 4); assert.equal(d.bpm, 120);
  assert.deepEqual(d.measures[0].beats[0].notes, [{pitch:64,string:1}]); // v1 1번줄 0프렛 → E4
  assert.deepEqual(d.measures[0].beats.map(b => [b.time, b.duration]), [[0,48],[72,24],[144,96]]);
  // VexFlow 렌더: TAB 숫자는 .vf-tabnote, 마디 번호는 오버레이
  const texts = await page.$$eval('.vf-tabnote text', ts => ts.map(t => t.textContent));
  assert.ok(texts.includes('0') && texts.includes('3') && texts.includes('2'), 'render v1 notes: ' + texts);
  const nums = await page.$$eval('.score-overlay text', ts => ts.map(t => t.textContent));
  assert.ok(nums.includes('1') && nums.includes('2'), 'measure numbers: ' + nums);
  await page.screenshot({ path: output('shot_v1.png') });

  // 재생 (붙임줄 포함) → 오류 없이 재생/정지
  await page.click('button[title="처음부터 재생"]'); await page.waitForTimeout(600);
  await page.click('button[title="정지 (Space)"]'); await page.waitForTimeout(100);

  // B. 새 악보: 3/4로 바꾼 뒤 온음표 입력 → 3/4 + 1/4로 붙임줄 분할
  page.on('dialog', dlg => dlg.accept());
  await page.click('button[title^="새 악보"]'); await page.waitForTimeout(100);
  const selects = await page.$$('select');
  await selects[0].selectOption('3'); await page.waitForTimeout(100);
  d = await read(page);
  assert.deepEqual(d.measures[0].timeSig, {num:3,den:4});
  await page.click('body', { position: { x: 5, y: 5 } });
  await key(page, '='); await key(page, '=');        // 온음표(192틱)
  await key(page, 'q');                               // C4
  d = await read(page);
  assert.equal(d.measures.length, 2);
  assert.deepEqual(d.measures[1].timeSig, {num:3,den:4});
  const b0 = d.measures[0].beats[0], b1 = d.measures[1].beats[0];
  assert.deepEqual([b0.time,b0.duration,b1.time,b1.duration], [0,144,0,48]);
  assert.ok(b0.tieId && b0.tieId === b1.tieId);
  assert.deepEqual(b0.notes, [{pitch:60,string:2}]); // C4 = 2번줄 1프렛

  // 4분음표로 바꿔 2개 더 입력 (커서는 2마디 48틱)
  await key(page, '-'); await key(page, '-');
  await key(page, 'w'); await key(page, 'e');
  d = await read(page);
  assert.deepEqual(d.measures[1].beats.map(b => b.time), [0,48,96]);
  // → 다음 입력은 3마디로 넘어가야 함
  await key(page, 'r');
  d = await read(page);
  assert.equal(d.measures.length >= 3, true);
  assert.deepEqual(d.measures[2].beats.map(b => b.time), [0]);

  // 박자 변경 거부: 2마디에서 2/4로 줄이면 96 위치 노트가 넘침
  await key(page, 'ArrowLeft'); await key(page, 'ArrowLeft'); // 3마디 0 → 2마디 96 → 2마디 48
  const cur = await page.$$eval('select', s => s.map(x => x.value));
  // 커서를 확실히 2마디로: 클릭 대신 키로 이동했음
  await selects[0].selectOption('2'); await page.waitForTimeout(100);
  d = await read(page);
  assert.deepEqual(d.measures[1].timeSig, {num:3,den:4}, 'should refuse');

  // 6/8로 변경 (같은 길이 144) → 허용
  await selects[0].selectOption('6'); await page.waitForTimeout(50);
  await selects[1].selectOption('8'); await page.waitForTimeout(100);
  d = await read(page);
  assert.deepEqual(d.measures[1].timeSig, {num:6,den:8});
  assert.deepEqual(d.measures[0].timeSig, {num:3,den:4});

  // C. 선택 모드 리플 편집: 첫 노트(2마디 0 이후 등) 길이 줄이기
  await page.click('body', { position: { x: 5, y: 5 } });
  await key(page, '`');
  await key(page, 'ArrowRight');
  await key(page, '-');
  d = await read(page);
  assert.ok(!errors.length, errors.join('\n'));
  await key(page, '`');

  // 메트로놈 + 녹음 시작/정지
  await page.click('button[title="메트로놈 켜기/끄기"]');
  await page.click('button[title="처음부터 재생"]'); await page.waitForTimeout(400);
  await key(page, ' ');
  await page.click('button[title*="실시간 녹음"]'); await page.waitForTimeout(300);
  await key(page, ' ');

  await page.screenshot({ path: output('shot_new.png') });
  console.log(JSON.stringify(d.measures.map(m => ({ts: m.timeSig, beats: m.beats.map(b => [b.time, b.duration, JSON.stringify(b.notes), b.tieId ? 'tie' : ''])}))));
  assert.ok(!errors.length, errors.join('\n'));
  console.log('UI tests passed');
  await browser.close();
})().catch(e => { console.error('FAIL', e.message, (e.stack||'').split('\n').slice(1,3).join(' | ')); process.exit(1); });
