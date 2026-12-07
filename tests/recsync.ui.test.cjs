// 실행: npm test (tests/README.md 참고)
// 원곡을 들으며 녹음 (MIC_PLAN.md 3단계): "같이 재생"이 켜져 있으면 녹음도 원곡이 시계
//   악보 BPM은 120(박 0.5초)인데 원곡은 0.5초부터 박 하나가 0.75초(80 BPM). 3마디에서 녹음하면
//   - 원곡이 한 마디 앞(2마디 = 4번 박 = 3.5초)부터 나오고, 카운트인 클릭 4번이 원곡 박 간격(0.75초)으로
//   - 가짜 마이크의 0.5초 간격 음이 원곡 박 기준으로 칸에 맞춰짐: 0.5초 = 32 tick (악보 BPM이면 48)
//   - 건반을 0.75초마다 누르면 4분음표(48 tick) 간격
//   - "같이 재생"을 끄면 예전처럼 악보 BPM (클릭 0.5초 간격, 원곡 없음)
//   소리는 못 들으므로 예약되는 소리의 시각(오디오 시계)을 기록해서 확인 (sync.ui.test.cjs와 같은 방법)
const { BASE_URL, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const { Midi } = require('@tonejs/midi');
const { MELODY, writeMelodyWav, fakeMicArgs, scoreNotes } = require('./support/fakeMic.cjs');

const BEAT_SEC = 0.75;
const AUDIO_START = 0.5;
const ORIG_SEC = 20;

// 원곡 소리: 20초 작은 사인파 (16비트 모노 22050Hz). 길이로 원곡 재생을 알아봄
const writeOriginal = (file) => {
  const rate = 22050;
  const n = ORIG_SEC * rate;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 220 * i / rate) * 1000), 44 + i * 2);
  fs.writeFileSync(file, buf);
};

// 예약되는 소리 기록: 메트로놈 클릭(사인파 800·1200Hz)과 원곡(길이 20초인 버퍼)
const recordStarts = () => {
  window.__starts = [];
  const osc = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (when, ...rest) {
    if (this.type === 'sine' && [800, 1200].includes(this.frequency.value)) window.__starts.push({ kind: 'click', when });
    return osc.call(this, when, ...rest);
  };
  const buf = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when, offset, ...rest) {
    if (this.buffer && Math.abs(this.buffer.duration - 20) < 0.01) window.__starts.push({ kind: 'orig', when, offset });
    return buf.call(this, when, offset, ...rest);
  };
};

const near = (a, b, msg, eps = 0.003) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} != ${b}`);

(async () => {
  const micWav = output('recsync-mic.wav');
  writeMelodyWav(micWav);
  const origWav = output('recsync_orig.wav');
  writeOriginal(origWav);
  const syncFile = output('recsync_orig.json');
  fs.writeFileSync(syncFile, JSON.stringify({
    version: 1, source: 'recsync_orig.wav', bpm: 80, beats_per_bar: 4, warped: true, audio_start: AUDIO_START,
    beat_times: Array.from({ length: 60 }, (_, k) => AUDIO_START + k * BEAT_SEC),
  }));
  // 원곡 MIDI: 120 BPM, 12마디에 음 하나 (녹음할 1~11마디는 비어 있게)
  const midiFile = output('recsync.mid');
  const midi = new Midi();
  midi.header.setTempo(120);
  midi.addTrack().addNote({ midi: 36, ticks: midi.header.ppq * 4 * 11, durationTicks: midi.header.ppq * 4 });
  fs.writeFileSync(midiFile, Buffer.from(midi.toArray()));

  const b = await chromium.launch({ args: fakeMicArgs(micWav) });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone'] });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('dialog', d => d.accept());
  await page.addInitScript(recordStarts);
  await page.goto(BASE_URL); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(200);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
  const status = () => page.textContent('.status-message');
  const starts = () => page.evaluate(() => window.__starts.splice(0));
  const recorded = async () => scoreNotes(await saved()).filter(n => n.pitch !== 36);
  const pos = async () => (await page.textContent('.statusbar')).match(/위치\s*(\d+마디 [\d.]+박)/)[1];
  const stop = async () => { await page.click('body', { position: { x: 5, y: 5 } }); await page.keyboard.press(' '); await page.waitForTimeout(300); };

  // 원곡 가져오기 → 피아노 악보 → 원곡 소리 + 맞춤 정보 ("같이 재생"이 켜짐)
  await page.setInputFiles('input[accept*=".mid"]', midiFile); await page.waitForTimeout(200);
  await page.click('button:text-is("피아노 악보로 변환")'); await page.waitForTimeout(200);
  assert.equal((await saved()).bpm, 120);
  await page.setInputFiles('.source-audio input[type=file]', [origWav, syncFile]);
  await page.waitForFunction(() => /원곡 소리를 열었습니다/.test(document.querySelector('.status-message')?.textContent || ''));
  assert.ok(await page.isChecked('.source-audio input[type=checkbox]'));

  // 커서를 3마디로 (4분음표 8칸)
  await page.click('body', { position: { x: 5, y: 5 } });
  await page.click('button[aria-label="4분음표"]');
  for (let i = 0; i < 8; i += 1) await page.keyboard.press('ArrowRight');
  assert.equal(await pos(), '3마디 1박');

  // 1. 마이크 녹음 (칸 = 16분음표): 카운트인 3초(0.75초 × 4) + 4.6초
  await page.click('button.mic-toggle');
  await page.waitForFunction(() => /^[A-G]#?\d$/.test(document.querySelector('.mic-note')?.textContent || ''), null, { timeout: 5000 });
  await page.click('button[aria-label="16분음표"]');
  await starts();
  await page.click('button[title*="실시간 녹음"]');
  await page.waitForTimeout(3000 + 4600);
  await stop();
  let s = await starts();
  const orig = s.filter(x => x.kind === 'orig');
  const clicks = [...new Set(s.filter(x => x.kind === 'click').map(x => x.when))].sort((x, y) => x - y);
  assert.equal(orig.length, 1, 'original plays once');
  near(orig[0].offset, AUDIO_START + 4 * BEAT_SEC, 'original from one bar before the start bar');
  near(clicks[0], orig[0].when, 'count-in starts with the original');
  for (let i = 1; i < 8; i += 1) near(clicks[i] - clicks[i - 1], BEAT_SEC, `click gap #${i} follows the original`);
  const msg = await status();
  console.log('status', msg);
  const m = msg.match(/마이크로 음 (\d+)개를 넣었습니다/);
  assert.ok(m, 'summary status');
  const heads = await recorded();
  console.log('recorded', heads.map(n => `${n.pitch}@${n.abs}/${n.len}`).join(' '));
  assert.equal(heads.length, Number(m[1]));
  assert.ok(heads.length >= 5 && heads.length <= 9, `notes: ${heads.length}`);
  assert.ok(heads.every(n => n.abs >= 384), 'from the start bar');
  const k0 = MELODY.indexOf(heads[0].pitch);
  assert.ok(k0 >= 0, `first pitch ${heads[0].pitch}`);
  heads.forEach((n, i) => assert.equal(n.pitch, MELODY[(k0 + i) % 3], `pitch #${i}`));
  // 원곡 박 기준 간격: 0.5초 = 32 tick, 쉼 넘어 1초 = 64 tick (한 칸 12 tick 오차까지. 악보 BPM이면 48·96)
  for (let i = 1; i < heads.length; i += 1) {
    const want = heads[i].pitch === MELODY[0] ? 64 : 32;
    const gap = heads[i].abs - heads[i - 1].abs;
    assert.ok(Math.abs(gap - want) <= 12, `gap #${i}: ${gap} (want ${want})`);
    assert.equal(gap % 12, 0, 'on the 16th grid');
  }
  await page.keyboard.press('Control+z'); await page.waitForTimeout(200);
  assert.equal((await recorded()).length, 0, 'one undo removes the take');
  await page.click('button.mic-toggle');
  assert.equal(await page.getAttribute('button.mic-toggle', 'aria-pressed'), 'false');

  // 2. 건반 녹음 (칸 = 4분음표): 카운트인 3초 뒤 0.75초마다 → 3마디 1·2·3박
  await page.click('button[aria-label="4분음표"]');
  await page.click('button[title*="실시간 녹음"]');
  await page.waitForTimeout(3000 + 250);
  for (const k of ['q', 'w', 'e']) { await page.keyboard.press(k); await page.waitForTimeout(750); }
  await stop();
  const keys = await recorded();
  console.log('keyboard', keys.map(n => `${n.pitch}@${n.abs}/${n.len}`).join(' '));
  assert.deepEqual(keys.map(n => [n.pitch, n.abs]), [[60, 384], [62, 432], [64, 480]]);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(200);
  assert.equal((await recorded()).length, 0);

  // 3. "같이 재생"을 끄면 악보 BPM으로 녹음 (클릭 0.5초, 원곡 없음)
  await page.uncheck('.source-audio input[type=checkbox]');
  await starts();
  await page.click('button[title*="실시간 녹음"]');
  await page.waitForTimeout(1200);
  await stop();
  s = await starts();
  assert.equal(s.filter(x => x.kind === 'orig').length, 0, 'no original');
  const c2 = [...new Set(s.filter(x => x.kind === 'click').map(x => x.when))].sort((x, y) => x - y);
  for (let i = 1; i < 4; i += 1) near(c2[i] - c2[i - 1], 0.5, `score BPM click gap #${i}`);

  assert.ok(errs.length === 0, errs.join('\n'));
  console.log('record with original tests passed');
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
