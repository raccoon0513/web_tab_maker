// 실행: npm test (tests/README.md 참고)
// 원곡 같이 재생: 원곡 소리 열기(소리 + 맞춤 정보), 재생 시각이 원곡 박을 따라감, 미세 조정, 끄기, 새로고침, 잘못된 파일
//   소리가 실제로 들리는지는 못 들으므로, 재생할 때 예약되는 소리의 시각(오디오 시계)을 기록해서 확인한다
const { BASE_URL, fixture, output } = require('./support/env.cjs');
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');

// 테스트용 원곡: 6초짜리 사인파 WAV (16비트 모노)
const writeWav = (file, seconds = 6, rate = 22050) => {
  const n = Math.round(seconds * rate);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 220 * i / rate) * 3000), 44 + i * 2);
  fs.writeFileSync(file, buf);
};
const WAV_SEC = 6;
const wav = output('sync_test.wav');
writeWav(wav, WAV_SEC);
// 맞춤 정보: 원곡은 0.5초부터 시작하고 박 하나가 1초 (piano2 MIDI는 96 BPM = 박 하나 0.625초)
const BEAT_SEC = 1.0;
const AUDIO_START = 0.5;
const syncFile = output('sync_test.json');
fs.writeFileSync(syncFile, JSON.stringify({
  version: 1, source: 'sync_test.wav', bpm: 60, beats_per_bar: 4, warped: true, audio_start: AUDIO_START,
  beat_times: Array.from({ length: 40 }, (_, k) => AUDIO_START + k * BEAT_SEC),
}));
const badSync = output('sync_bad.json');
fs.writeFileSync(badSync, JSON.stringify({ version: 1, bpm: 60, beat_times: [1, 1, 2] }));

// 재생할 때 예약되는 소리 기록: 악보 소리(삼각파)와 원곡(길이 6초인 버퍼)
const recordStarts = () => {
  window.__starts = [];
  const osc = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (when, ...rest) {
    if (this.type === 'triangle') window.__starts.push({ kind: 'tone', when });
    return osc.call(this, when, ...rest);
  };
  const buf = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when, offset, ...rest) {
    if (this.buffer && Math.abs(this.buffer.duration - 6) < 0.01) window.__starts.push({ kind: 'orig', when, offset });
    return buf.call(this, when, offset, ...rest);
  };
};

const near = (a, b, msg, eps = 0.003) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} != ${b}`);

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const errs = [];
  for (const theme of ['light', 'dark']) {
    const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', e => errs.push(e.message));
    page.on('console', m => m.type() === 'error' && errs.push(m.text()));
    page.on('dialog', d => d.accept());
    await page.addInitScript(recordStarts);
    await page.goto(BASE_URL);
    await page.evaluate(t => { localStorage.clear(); localStorage.setItem('tabEditorTheme', t); }, theme); await page.reload(); await page.waitForTimeout(200);
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorScore')));
    const status = () => page.textContent('.status-message');
    const starts = () => page.evaluate(() => window.__starts.splice(0));
    const audioInput = '.source-audio input[type=file]';
    const toggle = '.source-audio input[type=checkbox]';

    // 원곡을 가져오면 "원곡 소리" 줄이 생김 (아직 소리 없음)
    await page.setInputFiles('input[accept*=".mid"]', fixture('piano2.mid')); await page.waitForTimeout(200);
    assert.ok(/소리 파일 없음/.test(await page.textContent('.source-audio-name')));
    assert.ok(/맞춤 정보 없음/.test(await page.textContent('.source-audio-sync')));
    assert.ok(await page.isDisabled(toggle), 'no audio yet');
    await page.click('button:text-is("피아노 악보로 변환")'); await page.waitForTimeout(200);

    // 소리 + 맞춤 정보를 한 번에
    await page.setInputFiles(audioInput, [wav, syncFile]);
    await page.waitForFunction(() => /원곡 소리를 열었습니다/.test(document.querySelector('.status-message')?.textContent || ''));
    assert.ok(/sync_test\.wav \(0:06\), 맞춤 정보: 박 40개/.test(await status()), await status());
    assert.ok(/sync_test\.wav/.test(await page.textContent('.source-audio-name')));
    assert.ok(/박 40개/.test(await page.textContent('.source-audio-sync')));
    assert.ok(await page.isChecked(toggle));
    assert.ok(await page.isDisabled('input[aria-label="BPM"]'), 'BPM follows the original');
    let d = await saved();
    assert.equal(d.source.sync.beatTimes.length, 40);
    assert.equal(d.source.sync.audioName, 'sync_test.wav');
    assert.equal(d.source.sync.offset, 0);
    await page.screenshot({ path: output(`sync_${theme}.png`), clip: { x: 0, y: 0, width: 1440, height: 260 } });

    if (theme === 'light') {
      // 악보의 첫 두 음 시작 (tick)
      const onsets = [];
      let mStart = 0;
      d.measures.forEach(m => {
        m.beats.forEach(bt => { if (bt.notes.some(n => !n.mute)) onsets.push(mStart + bt.time); });
        mStart += m.timeSig.num * 192 / m.timeSig.den;
      });
      const [a1, a2] = [...new Set(onsets)].sort((x, y) => x - y);
      const BPM = d.bpm;

      // 처음부터 재생: 원곡은 맞춤 정보의 0번 박(0.5초) 지점부터, 악보 음은 원곡 박 간격(1초)으로
      await starts();
      await page.click('button[title="처음부터 재생"]'); await page.waitForTimeout(800);
      await page.keyboard.press(' '); // 정지
      let s = await starts();
      let orig = s.filter(x => x.kind === 'orig');
      let tones = [...new Set(s.filter(x => x.kind === 'tone').map(x => x.when))].sort((x, y) => x - y);
      assert.equal(orig.length, 1, 'original starts once');
      near(orig[0].offset, AUDIO_START, 'original from beat 0');
      near(tones[0] - orig[0].when, (a1 / 48) * BEAT_SEC, 'first note follows original beats');
      near(tones[1] - tones[0], ((a2 - a1) / 48) * BEAT_SEC, 'note gap follows original beats');

      // 미세 조정 +0.1초 = 원곡이 늦게 → 같은 자리에서 원곡의 0.1초 앞 지점
      await page.fill('input[aria-label="원곡 맞춤 조정 (초)"]', '0.1'); await page.keyboard.press('Enter');
      d = await saved(); assert.equal(d.source.sync.offset, 0.1);
      await page.focus('input[aria-label="원곡 맞춤 조정 (초)"]'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('Enter');
      d = await saved(); assert.equal(d.source.sync.offset, 0.11, 'ArrowUp adds 0.01');
      await page.fill('input[aria-label="원곡 맞춤 조정 (초)"]', '-'); // 입력 중인 글자는 저장값을 바꾸지 않음
      d = await saved(); assert.equal(d.source.sync.offset, 0.11);
      await page.fill('input[aria-label="원곡 맞춤 조정 (초)"]', '0.1'); await page.keyboard.press('Enter');
      await page.click('button[title="처음부터 재생"]'); await page.waitForTimeout(500);
      await page.keyboard.press(' ');
      s = await starts(); orig = s.filter(x => x.kind === 'orig');
      near(orig[0].offset, AUDIO_START - 0.1, 'offset shifts original');

      // 커서가 있는 마디부터 재생(Space)해도 원곡 지점이 맞음: 커서를 4분음표 4칸 옮긴 자리의 마디 시작
      await page.click('body', { position: { x: 5, y: 5 } });
      for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
      const lens = d.measures.map(m => m.timeSig.num * 192 / m.timeSig.den);
      let measureStart = 0;
      while (measureStart + lens[0] <= 4 * 48 && lens.length) measureStart += lens.shift();
      await page.keyboard.press(' '); await page.waitForTimeout(500);
      await page.keyboard.press(' ');
      s = await starts(); orig = s.filter(x => x.kind === 'orig');
      tones = [...new Set(s.filter(x => x.kind === 'tone').map(x => x.when))].sort((x, y) => x - y);
      assert.equal(orig.length, 1);
      near(orig[0].offset, AUDIO_START + (measureStart / 48) * BEAT_SEC - 0.1, 'original from the cursor measure');
      const firstAfter = onsets.filter(t => t >= measureStart).sort((x, y) => x - y)[0];
      near(tones[0] - orig[0].when, ((firstAfter - measureStart) / 48) * BEAT_SEC, 'first note after cursor measure');

      // 같이 재생을 끄면: BPM 칸이 다시 켜지고, 원곡 없이 악보 BPM으로
      await page.uncheck(toggle);
      assert.ok(!(await page.isDisabled('input[aria-label="BPM"]')));
      await page.click('button[title="처음부터 재생"]'); await page.waitForTimeout(800);
      await page.keyboard.press(' ');
      s = await starts();
      assert.equal(s.filter(x => x.kind === 'orig').length, 0, 'no original when off');
      tones = [...new Set(s.filter(x => x.kind === 'tone').map(x => x.when))].sort((x, y) => x - y);
      near(tones[1] - tones[0], ((a2 - a1) / 48) * (60 / BPM), 'score BPM when off');
      await page.check(toggle);

      // 새로고침: 맞춤 정보는 남고, 소리 파일은 다시 열어야 함
      await page.reload(); await page.waitForTimeout(300);
      assert.ok(/sync_test\.wav을\(를\) 다시 열어 주세요/.test(await page.textContent('.source-audio-name')));
      assert.ok(/박 40개/.test(await page.textContent('.source-audio-sync')));
      assert.ok(!(await page.isDisabled('input[aria-label="BPM"]')), 'no audio: BPM usable');
      assert.ok(await page.isDisabled(toggle));
      d = await saved(); assert.equal(d.source.sync.offset, 0.1, 'offset kept');

      // 잘못된 맞춤 정보는 알리고 아무것도 바꾸지 않음
      await page.setInputFiles(audioInput, [wav, badSync]); await page.waitForTimeout(300);
      assert.ok(/맞춤 정보\(sync_bad\.json\)를 읽지 못했습니다/.test(await status()), await status());
      assert.ok(await page.isDisabled(toggle), 'audio not opened either');

      // 소리만 다시 열기 (맞춤 정보는 저장된 것을 씀)
      await page.setInputFiles(audioInput, [wav]);
      await page.waitForFunction(() => /원곡 소리를 열었습니다/.test(document.querySelector('.status-message')?.textContent || ''));
      assert.ok(await page.isChecked(toggle));
      d = await saved(); assert.equal(d.source.sync.beatTimes.length, 40, 'saved sync reused');

      // 다른 원곡을 가져오면 열어 둔 소리는 쓰지 않음
      await page.setInputFiles('input[accept*=".mid"]', fixture('piano2.mid')); await page.waitForTimeout(300);
      assert.ok(/소리 파일 없음/.test(await page.textContent('.source-audio-name')));
      assert.ok(/맞춤 정보 없음/.test(await page.textContent('.source-audio-sync')));
      assert.ok(!(await page.isDisabled('input[aria-label="BPM"]')));
    }
    await page.close();
  }
  assert.ok(errs.length === 0, errs.join('\n'));
  console.log('original sync UI tests passed');
  await b.close();
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
