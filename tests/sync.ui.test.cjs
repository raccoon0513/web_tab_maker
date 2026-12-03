// 실행: npm test (tests/README.md 참고)
// 원곡 같이 재생: 원곡 소리 열기(소리 + 맞춤 정보), 재생 시각이 원곡 박을 따라감, 미세 조정, 끄기, 새로고침, 잘못된 파일
//   (못 연 이유가 원곡 소리 줄에 남는지, 푸는 동안 "읽는 중"이 보이는지, 단계가 콘솔에 적히는지 포함)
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
// 소리 파일이 아닌데 이름만 .mp3
const badAudio = output('sync_bad.mp3');
fs.writeFileSync(badAudio, Buffer.from('this is not audio'.repeat(64)));

// 소리 풀기(decodeAudioData)를 잠깐 붙잡아 두기: window.__decodeHold가 Promise면 풀릴 때까지 기다림 ("읽는 중" 표시 확인용)
const holdDecode = () => {
  const decode = BaseAudioContext.prototype.decodeAudioData;
  window.__decodeHold = null;
  BaseAudioContext.prototype.decodeAudioData = function (...args) {
    const hold = window.__decodeHold;
    return hold ? hold.then(() => decode.apply(this, args)) : decode.apply(this, args);
  };
};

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
  // 재생 중 볼륨 바꾸기 (setTargetAtTime으로 옮겨 감)
  const target = AudioParam.prototype.setTargetAtTime;
  AudioParam.prototype.setTargetAtTime = function (v, ...rest) {
    window.__starts.push({ kind: 'vol', v });
    return target.call(this, v, ...rest);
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
    const logs = []; // 원곡 소리 열기 단계 기록 (콘솔)
    page.on('console', m => m.text().startsWith('[원곡 소리]') && logs.push(`${m.type()} ${m.text()}`));
    await page.addInitScript(recordStarts);
    await page.addInitScript(holdDecode);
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
    if (theme === 'dark') {
      // 어두운 화면의 튜토 위 원곡 소리 줄
      await page.click('button:text-is("튜토")'); await page.waitForTimeout(200);
      await page.screenshot({ path: output('sync_tutorial_dark.png'), clip: { x: 0, y: 0, width: 1440, height: 360 } });
      await page.click('button:text-is("오선보")'); await page.waitForTimeout(200);
      // 어두운 화면의 실패 이유 줄 (열어 둔 소리는 그대로 남음)
      await page.setInputFiles(audioInput, [badAudio]);
      await page.waitForSelector('.source-audio-error');
      assert.ok(/sync_test\.wav/.test(await page.textContent('.source-audio-name')), 'previous audio kept');
      await page.screenshot({ path: output('sync_error_dark.png'), clip: { x: 0, y: 0, width: 1440, height: 300 } });
    }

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

      // 잘못된 맞춤 정보는 알리고 아무것도 바꾸지 않음. 이유는 원곡 소리 줄에 남고 콘솔에도 적힘
      logs.length = 0;
      await page.setInputFiles(audioInput, [wav, badSync]); await page.waitForTimeout(300);
      assert.ok(/맞춤 정보\(sync_bad\.json\)를 읽지 못했습니다/.test(await status()), await status());
      assert.ok(/맞춤 정보\(sync_bad\.json\)를 읽지 못했습니다/.test(await page.textContent('.source-audio-error')));
      assert.ok(await page.isDisabled(toggle), 'audio not opened either');
      assert.ok(logs.some(l => /^info .*고른 파일 2개/.test(l)), logs.join('\n'));
      assert.ok(logs.some(l => /^warning .*sync_bad\.json/.test(l)), logs.join('\n'));

      // 소리 파일이 아니면: 줄에 이유(오류 이름)가 남고, 아래 안내 문구가 사라져도 그대로
      logs.length = 0;
      await page.setInputFiles(audioInput, [badAudio]);
      await page.waitForSelector('.source-audio-error:has-text("sync_bad.mp3")');
      assert.ok(/소리 파일\(sync_bad\.mp3\)을 읽지 못했습니다 \(\w+\)/.test(await page.textContent('.source-audio-error')),
        await page.textContent('.source-audio-error'));
      assert.ok(await page.isDisabled(toggle));
      assert.ok(logs.some(l => /^info .*파일 읽음/.test(l)) && logs.some(l => /^warning .*sync_bad\.mp3/.test(l)), logs.join('\n'));
      await page.evaluate(() => new Promise(r => setTimeout(r, 4300))); // 안내 문구가 사라지는 시간(4초)보다 길게
      assert.equal(await status(), '');
      assert.equal(await page.locator('.source-audio-error').count(), 1, 'reason stays on the row');
      await page.screenshot({ path: output('sync_error_light.png'), clip: { x: 0, y: 0, width: 1440, height: 300 } });

      // 소리만 다시 열기 (맞춤 정보는 저장된 것을 씀). 푸는 동안은 "읽는 중", 앞의 실패 이유는 지워짐
      logs.length = 0;
      await page.evaluate(() => { window.__decodeHold = new Promise(r => { window.__releaseDecode = r; }); });
      await page.setInputFiles(audioInput, [wav]);
      await page.waitForSelector('.source-audio-busy');
      assert.ok(/원곡 소리 읽는 중… sync_test\.wav \(0\.\dMB\)/.test(await page.textContent('.source-audio-busy')),
        await page.textContent('.source-audio-busy'));
      assert.equal(await page.locator('.source-audio-error').count(), 0, 'old reason cleared');
      assert.ok(await page.isDisabled(toggle), 'not usable while decoding');
      await page.evaluate(() => { window.__decodeHold = null; window.__releaseDecode(); });
      await page.waitForFunction(() => /원곡 소리를 열었습니다/.test(document.querySelector('.status-message')?.textContent || ''));
      assert.equal(await page.locator('.source-audio-busy').count(), 0);
      assert.ok(await page.isChecked(toggle));
      d = await saved(); assert.equal(d.source.sync.beatTimes.length, 40, 'saved sync reused');
      assert.ok(['고른 파일 1개', '파일 읽음', '소리 풂'].every(step => logs.some(l => l.includes(step))), logs.join('\n'));

      // 튜토에서도 원곡과 같이: 막대 시각 = 원곡 시각(맞춤 조정 0.1 반영), 원곡을 같은 시계로
      const rollTime = async () => parseFloat(await page.getAttribute('.tutorial-view', 'data-time'));
      const SHIFT = 0.1; // 지금 맞춤 조정
      await page.click('button:text-is("튜토")'); await page.waitForTimeout(200);
      assert.equal(await page.locator('.tutorial-audio .source-audio').count(), 1, 'original row above the roll');
      assert.equal(await page.locator('.source-panel').count(), 0);
      assert.ok(await page.isChecked(toggle));
      const rollBox = await page.locator('.tutorial-view').boundingBox();
      const barBox = await page.locator('.statusbar').boundingBox();
      assert.ok(rollBox.y + rollBox.height <= barBox.y + 1, `roll fits above statusbar ${rollBox.y + rollBox.height} ${barBox.y}`);
      await page.screenshot({ path: output('sync_tutorial_light.png'), clip: { x: 0, y: 0, width: 1440, height: 360 } });

      // 처음부터: 처음 위치는 악보 맨 앞(원곡 0.4초)의 1.5초 앞 → 원곡은 1.1초 늦게 0초부터
      await starts();
      await page.click('button[title="튜토를 처음부터 재생"]'); await page.waitForTimeout(1500); // 처음 1.1초는 원곡 앞이라 조금 길게
      // 재생 중 볼륨: 원곡 30, 악보 소리 20이 바로 반영
      await page.locator('input[aria-label="원곡 볼륨"]').fill('30');
      await page.locator('input[aria-label="악보 소리 볼륨"]').fill('20');
      await page.evaluate(() => document.activeElement.blur()); // 슬라이더에 둔 채로는 Space가 재생 키로 가지 않음
      await page.keyboard.press(' ');
      s = await starts();
      orig = s.filter(x => x.kind === 'orig');
      tones = [...new Set(s.filter(x => x.kind === 'tone').map(x => x.when))].sort((x, y) => x - y);
      assert.equal(orig.length, 1, 'original starts once in tutorial');
      near(orig[0].offset, 0, 'original from 0s');
      near(tones[0] - orig[0].when, AUDIO_START - SHIFT + (a1 / 48) * BEAT_SEC, 'first bar hits on the original beat');
      near(tones[1] - tones[0], ((a2 - a1) / 48) * BEAT_SEC, 'bar gap follows original beats');
      const vols = s.filter(x => x.kind === 'vol').map(x => Math.round(x.v * 100));
      assert.ok(vols.includes(30) && vols.includes(20), `live volume ${vols}`);
      const mix = await page.evaluate(() => JSON.parse(localStorage.getItem('tabEditorOriginalMix')));
      assert.deepEqual(mix, { original: 30, score: 20 });

      // 멈춘 자리를 휠로 옮긴 뒤 이어서: 원곡도 그 자리(원곡 초)부터
      await page.mouse.move(rollBox.x + rollBox.width / 2, rollBox.y + 200);
      await page.mouse.wheel(0, 480); await page.waitForTimeout(150);
      const t1 = await rollTime();
      assert.ok(t1 > 0.5 && t1 < 4, `wheel moved ${t1}`);
      await starts();
      await page.click('button[title="튜토를 지금 위치부터 재생 (Space)"]'); await page.waitForTimeout(400);
      await page.keyboard.press(' ');
      s = await starts(); orig = s.filter(x => x.kind === 'orig');
      assert.equal(orig.length, 1);
      near(orig[0].offset, t1, 'original resumes where the roll is', 0.006);

      // 튜토에서 같이 재생을 끄면: 보던 자리를 악보 BPM 시각으로 옮기고, 원곡 없이 재생
      const t2 = await rollTime();
      assert.equal(d.measures[0].timeSig.num, 4);
      await page.uncheck(toggle); await page.waitForTimeout(150);
      const m1Orig = 4 * BEAT_SEC; // 원곡에서 첫 마디 길이 (4박)
      const m1Plain = 4 * 60 / BPM;
      near(await rollTime(), (t2 - (AUDIO_START - SHIFT)) / m1Orig * m1Plain, 'same place in score time', 0.006);
      await starts();
      await page.click('button[title="튜토를 처음부터 재생"]'); await page.waitForTimeout(400);
      await page.keyboard.press(' ');
      s = await starts();
      assert.equal(s.filter(x => x.kind === 'orig').length, 0, 'no original when off');
      assert.equal(await rollTime() < 0, true);
      await page.check(toggle);
      await page.locator('input[aria-label="원곡 볼륨"]').fill('100');
      await page.locator('input[aria-label="악보 소리 볼륨"]').fill('50');
      await page.click('button:text-is("오선보")'); await page.waitForTimeout(200);
      assert.equal(await page.locator('.tutorial-audio').count(), 0);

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
