// 실행: npm test (tests/README.md 참고)
// 마이크 단음 입력 (MIC_PLAN.md 2단계): 크롬의 가짜 마이크(소리 파일을 마이크처럼 되풀이)로 정해진 멜로디를 녹음에 넣음
//   - 상태 줄 "마이크" 버튼, 음 이름·소리 크기 표시, 녹음 → 악보에 음(칸 맞춤, 기타 줄), 녹음 한 번 = 되돌리기 한 번
//   - 가짜 마이크는 마이크를 연 순간부터 파일을 되풀이하므로 녹음 칸과의 위상은 매번 다름.
//     그래서 칸을 16분음표(0.125초)로 두고, 음 사이(0.5초 = 48 tick)를 한 칸 오차까지 봄
const { BASE_URL, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');

// 2초 되풀이: A3, C4, E4 (각 0.45초 + 쉼 0.05초), 그다음 0.5초 쉼. 48000Hz 16비트 한 채널
const RATE = 48000;
const MELODY = [57, 60, 64];
const writeWav = (file) => {
  const n = RATE * 2;
  const pcm = new Int16Array(n);
  MELODY.forEach((midi, k) => {
    const f = 440 * 2 ** ((midi - 69) / 12);
    const from = Math.round(k * 0.5 * RATE);
    const len = Math.round(0.45 * RATE);
    for (let i = 0; i < len; i += 1) {
      const t = i / RATE;
      const env = Math.min(1, t / 0.005, (len - i) / RATE / 0.005); // 앞뒤 5ms 부드럽게 (딸깍 소리 없이)
      const s = Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(4 * Math.PI * f * t) + 0.3 * Math.sin(6 * Math.PI * f * t);
      pcm[from + i] = Math.round(0.3 * env * (s / 1.8) * 32767);
    }
  });
  const data = Buffer.from(pcm.buffer);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8);
  head.write('fmt ', 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36); head.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([head, data]));
};

(async () => {
  const wav = output('mic-melody.wav');
  writeWav(wav);
  const b = await chromium.launch({
    args: [
      '--autoplay-policy=no-user-gesture-required',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${wav}`,
    ],
  });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', permissions: ['microphone'] });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE_URL); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(200);
  await page.evaluate(() => document.fonts.ready);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
  const notesOf = (data) => data.measures.flatMap((m, mi) => m.beats.flatMap(bt => bt.notes.map(n => ({ abs: mi * 192 + bt.time, ticks: n.sustain || bt.duration, tieId: bt.tieId, ...n }))));
  const status = () => page.textContent('.status-message');

  // 버튼: 처음엔 꺼짐, 누르면 켜지고 표시가 생김
  const mic = 'button.mic-toggle';
  assert.equal(await page.getAttribute(mic, 'aria-pressed'), 'false');
  assert.equal(await page.$('.mic-meter'), null);
  await page.click(mic);
  assert.equal(await page.getAttribute(mic, 'aria-pressed'), 'true');
  assert.ok(/마이크 입력을 켰습니다/.test(await status()));
  // 가짜 마이크의 멜로디가 음 이름으로 보임
  await page.waitForFunction(() => /^[A-G]#?\d$/.test(document.querySelector('.mic-note')?.textContent || ''), null, { timeout: 5000 });
  const heard = new Set();
  for (let i = 0; i < 25; i += 1) {
    const t = await page.textContent('.mic-note');
    if (await page.$('.mic-note.is-held')) heard.add(t);
    await page.waitForTimeout(80);
  }
  console.log('meter heard', [...heard].join(' '));
  assert.ok(['A3', 'C4', 'E4'].some(x => heard.has(x)), `meter shows melody notes: ${[...heard]}`);
  const level = await page.$eval('.mic-level-bar', e => parseFloat(e.style.width));
  assert.ok(level >= 0 && level <= 100);

  // 녹음: 칸 = 16분음표, 120 BPM. 카운트인 2초 + 4.6초 녹음 → 음 6~7개
  await page.click('button[aria-label="16분음표"]');
  await page.click('button[title*="실시간 녹음"]');
  await page.waitForTimeout(2000 + 4600);
  await page.click('body', { position: { x: 5, y: 5 } });
  await page.keyboard.press(' ');
  await page.waitForTimeout(300);
  const msg = await status();
  console.log('status', msg);
  const m = msg.match(/마이크로 음 (\d+)개를 넣었습니다/);
  assert.ok(m, 'summary status after recording');

  const notes = notesOf(await saved());
  // 마디를 넘은 음(붙임줄 묶음)은 한 음으로, 길이는 조각을 합침
  const heads = [];
  notes.forEach(n => {
    const h = n.tieId && heads.find(x => x.tieId === n.tieId && x.pitch === n.pitch);
    if (h) h.len += n.ticks; else heads.push({ ...n, len: n.ticks });
  });
  console.log('recorded', heads.map(n => `${n.pitch}@${n.abs}/${n.len} s${n.string}`).join(' '));
  assert.equal(heads.length, Number(m[1]), 'status count = notes in score');
  assert.ok(heads.length >= 5 && heads.length <= 8, `notes: ${heads.length}`);
  // 높이는 멜로디 순서대로 돌아감
  const k0 = MELODY.indexOf(heads[0].pitch);
  assert.ok(k0 >= 0, `first pitch ${heads[0].pitch}`);
  heads.forEach((n, i) => assert.equal(n.pitch, MELODY[(k0 + i) % 3], `pitch #${i}`));
  // 칸 사이: 같은 순환 안 0.5초(48 tick), E4 → A3는 1초(96 tick). 한 칸(12 tick) 오차까지
  for (let i = 1; i < heads.length; i += 1) {
    const want = heads[i].pitch === MELODY[0] ? 96 : 48;
    const gap = heads[i].abs - heads[i - 1].abs;
    assert.ok(Math.abs(gap - want) <= 12, `gap #${i}: ${gap} (want ${want})`);
    assert.equal(gap % 12, 0, 'on the 16th grid');
  }
  // 길이: 0.45초 ≈ 3~4칸 (마지막 음은 녹음을 멈춘 자리에서 끊겼을 수 있음)
  heads.slice(0, -1).forEach((n, i) => assert.ok(n.len >= 24 && n.len <= 60, `length #${i}: ${n.len}`));
  // 기타 줄이 정해짐
  heads.forEach((n, i) => assert.ok(n.string >= 1 && n.string <= 6, `string #${i}`));

  // 스크린샷 (밝은·어두운): 마이크가 켜져 있는 상태 줄
  await page.screenshot({ path: output('mic-light.png') });
  await page.click('button[title="어두운 화면으로"]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: output('mic-dark.png') });
  await page.click('button[title="밝은 화면으로"]');

  // 녹음 한 번 = 되돌리기 한 번 → 빈 악보
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  console.log('undo', await status());
  assert.equal(notesOf(await saved()).length, 0, 'one undo removes the whole take');
  await page.keyboard.press('Control+Shift+z');
  await page.waitForTimeout(200);
  assert.equal(notesOf(await saved()).length, notes.length, 'redo brings the take back');

  // 녹음이 아닐 때는 마이크 음을 넣지 않음
  const before = notesOf(await saved()).length;
  await page.waitForTimeout(1500);
  assert.equal(notesOf(await saved()).length, before);

  // 선택 모드로 가면 버튼이 없어지고 마이크는 닫힘, 돌아오면 다시 켜진 채
  await page.click('button[title^="선택 모드"]');
  await page.waitForTimeout(200);
  assert.equal(await page.$(mic), null);
  await page.click('button[title^="입력 모드"]');
  await page.waitForTimeout(200);
  assert.equal(await page.getAttribute(mic, 'aria-pressed'), 'true');
  // 끄기
  await page.click(mic);
  assert.equal(await page.getAttribute(mic, 'aria-pressed'), 'false');
  assert.ok(/마이크 입력을 껐습니다/.test(await status()));
  assert.equal(await page.$('.mic-meter'), null);

  // 건반 녹음도 녹음 한 번 = 되돌리기 한 번 (마이크가 꺼져 있어도)
  await page.click('body', { position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  assert.equal(notesOf(await saved()).length, 0);
  await page.click('button[aria-label="4분음표"]');
  await page.click('button[title*="실시간 녹음"]');
  await page.waitForTimeout(2000 + 200);
  for (const k of ['q', 'w', 'e']) { await page.keyboard.press(k); await page.waitForTimeout(500); }
  await page.keyboard.press(' ');
  await page.waitForTimeout(300);
  assert.deepEqual(notesOf(await saved()).map(n => n.pitch), [60, 62, 64], 'keyboard take');
  assert.ok(!/마이크로/.test((await status()) || ''), 'no mic summary without mic');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  assert.equal(notesOf(await saved()).length, 0, 'one undo removes the keyboard take');

  assert.ok(errs.length === 0, errs.join('\n'));
  console.log('mic tests passed');
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
