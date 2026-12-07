// 실행: npm test (tests/README.md 참고)
// 마이크 단음 입력 계산 (pitchDetect.js, MIC_PLAN.md): 만든 소리로 음 높이 찾기(YIN), 표본 줄이기, 음 나누기, 악보 칸 맞추기
import assert from 'node:assert/strict';
import {
  DETECT_RATE, MIN_RMS, midiOfFreq, freqOfMidi, createResampler, yin, createNoteTracker, detectNotes, snapNote, snapNotes,
  createNotePlacer,
} from '../src/lib/pitchDetect.js';

const RATE = 48000;
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} != ${b} (±${eps})`);

// --- 만든 소리 ---
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
const GUITAR = [1, 0.8, 0.6, 0.5, 0.35, 0.25, 0.15];    // 기타 비슷한 배음 세기
const VOICE = [1, 0.5, 0.33, 0.25];
// 음 하나: 배음(harm), 어택 5ms + 감쇠(decay 초, 0이면 그대로), 바이브레이션(vib 반음, vibHz)
const tone = (midi, sec, { harm = VOICE, amp = 0.3, decay = 0, vib = 0, vibHz = 5.5, rate = RATE } = {}) => {
  const n = Math.round(sec * rate);
  const out = new Float32Array(n);
  const f0 = freqOfMidi(midi);
  const total = harm.reduce((a, b) => a + b, 0);
  let phase = 0;
  for (let i = 0; i < n; i += 1) {
    const t = i / rate;
    phase += (2 * Math.PI * f0 * 2 ** ((vib * Math.sin(2 * Math.PI * vibHz * t)) / 12)) / rate;
    let s = 0;
    harm.forEach((h, k) => { s += h * Math.sin((k + 1) * phase); });
    out[i] = (amp * Math.min(1, t / 0.005) * (decay ? Math.exp(-t / decay) : 1) * s) / total;
  }
  return out;
};
const silence = (sec, rate = RATE) => new Float32Array(Math.round(sec * rate));
const noise = (sec, a) => Float32Array.from({ length: Math.round(sec * RATE) }, () => a * rnd());
const cat = (...parts) => {
  const out = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
  let k = 0;
  parts.forEach((p) => { out.set(p, k); k += p.length; });
  return out;
};
const notesOf = (x, opts) => detectNotes(x, opts?.rate ?? RATE, opts).notes;
// 기대한 음 [시작, 끝, 높이]와 비교 (시작 ±30ms, 끝 ±60ms: 창 크기 64ms 때문에 끝이 조금 늦음)
// 쉼 없이 이어 부르는 곳은 창이 두 음에 걸쳐 중간 높이가 나와서 경계를 조금 늦게 잡음 (±45ms. 120 BPM 16분음표 반 칸 62ms 안이라 칸 맞추기로 흡수)
const expectNotes = (got, want, msg, startEps = 0.03) => {
  assert.deepEqual(got.map((n) => n.pitch), want.map((w) => w[2]), `${msg}: ${JSON.stringify(got)}`);
  got.forEach((n, i) => {
    near(n.start, want[i][0], startEps, `${msg} ${i} start`);
    near(n.end, want[i][1], 0.06, `${msg} ${i} end`);
  });
};

// 1. 높이 ↔ MIDI 번호
assert.equal(midiOfFreq(440), 69);
near(freqOfMidi(60), 261.6256, 1e-3, 'C4');
near(midiOfFreq(freqOfMidi(40.3)), 40.3, 1e-9, 'round trip');

// 2. YIN 한 창: 사인파와 기타 비슷한 소리 E2(40) ~ E6(88)이 20센트 안 (E6은 한 주기가 12표본뿐이고 높은 배음이 16000Hz에 다 안 들어가 10센트쯤 어긋남).
//    조용함·잡음은 음 없음
const frameOf = (midi, harm) => tone(midi, 1024 / DETECT_RATE + 0.01, { harm, rate: DETECT_RATE }).subarray(0, 1024);
for (let m = 40; m <= 88; m += 3) {
  [[1], GUITAR].forEach((harm) => {
    const r = yin(frameOf(m, harm));
    assert.ok(r.freq, `${m} found`);
    near(midiOfFreq(r.freq), m, 0.2, `yin ${m} ${harm.length}`);
    assert.ok(r.clarity > 0.85, `clarity ${m} ${r.clarity}`);
  });
}
assert.equal(yin(new Float32Array(1024)).freq, null, 'zeros');
assert.equal(yin(Float32Array.from({ length: 1024 }, () => 0.3 * rnd())).freq, null, 'white noise');
// 약한 바탕음(2배음이 더 큼)도 한 옥타브 위로 착각하지 않음
near(midiOfFreq(yin(frameOf(45, [0.3, 1, 0.6, 0.4])).freq), 45, 0.1, 'weak fundamental');

// 3. 표본 줄이기: 조각으로 나눠 넣어도 한 번에 넣은 것과 같고, 길이는 1/3, 높이는 그대로
{
  const x = tone(57, 0.5);
  const whole = createResampler(RATE)(x);
  const r = createResampler(RATE);
  const parts = [];
  for (let i = 0; i < x.length; i += 128) parts.push(...r(x.subarray(i, i + 128)));
  assert.equal(parts.length, whole.length);
  parts.forEach((v, i) => near(v, whole[i], 1e-6, `chunk ${i}`));
  near(whole.length, x.length / 3, 2, 'length');
  near(midiOfFreq(yin(whole.subarray(2000, 3024)).freq), 57, 0.1, 'resampled pitch');
  const x44 = tone(57, 0.5, { rate: 44100 });
  near(midiOfFreq(yin(createResampler(44100)(x44).subarray(2000, 3024)).freq), 57, 0.1, '44100 resampled pitch');
}

// 4. 음 나누기
// 4-1. 기타 비슷한 한 음 (감쇠): E2, A2, E3, E4, E5
[40, 45, 52, 64, 76].forEach((m) => {
  expectNotes(notesOf(cat(silence(0.2), tone(m, 1, { harm: GUITAR, decay: 0.6 }), silence(0.2))), [[0.2, 1.2, m]], `guitar ${m}`);
});
// 4-2. 노래 비슷한 소리의 바이브레이션은 한 음 (±0.5·±0.7반음, 5.5Hz·4Hz)
[[0.5, 5.5], [0.7, 5.5], [0.5, 4]].forEach(([vib, vibHz]) => {
  expectNotes(notesOf(cat(silence(0.2), tone(62, 1.5, { vib, vibHz }), silence(0.2))), [[0.2, 1.7, 62]], `vibrato ${vib} ${vibHz}`);
});
// 4-3. 멜로디 (사이에 쉼): C4 D4 E4
expectNotes(notesOf(cat(silence(0.3), tone(60, 0.4), silence(0.1), tone(62, 0.4), silence(0.1), tone(64, 0.8), silence(0.3))),
  [[0.3, 0.7, 60], [0.8, 1.2, 62], [1.3, 2.1, 64]], 'melody');
// 4-4. 이어 부르기 (쉼 없이 반음씩, 바이브레이션이 있어도)
expectNotes(notesOf(cat(silence(0.2), tone(60, 0.4), tone(61, 0.4), tone(62, 0.4), silence(0.2))),
  [[0.2, 0.6, 60], [0.6, 1.0, 61], [1.0, 1.4, 62]], 'legato semitones', 0.045);
expectNotes(notesOf(cat(silence(0.2), tone(60, 0.6, { vib: 0.4 }), tone(61, 0.6, { vib: 0.4 }), silence(0.2))),
  [[0.2, 0.8, 60], [0.8, 1.4, 61]], 'legato with vibrato', 0.045);
// 4-5. 빠른 16분음표 (120 BPM, 한 음 0.125초)
{
  const run = [60, 62, 64, 65, 67, 65, 64, 62];
  expectNotes(notesOf(cat(silence(0.2), ...run.map((m) => tone(m, 0.125)), silence(0.2))),
    run.map((m, i) => [0.2 + i * 0.125, 0.2 + (i + 1) * 0.125, m]), 'fast sixteenths', 0.045);
}
// 4-6. 같은 높이를 다시 튕김 (소리가 줄었다가 갑자기 커짐) → 두 음
expectNotes(notesOf(cat(silence(0.3), tone(57, 0.5, { harm: GUITAR, decay: 0.25 }), tone(57, 0.6, { harm: GUITAR, decay: 0.25 }), silence(0.3))),
  [[0.3, 0.8, 57], [0.8, 1.4, 57]], 'repluck');
// 4-7. 버리는 것: 30ms 짧은 소리, 아주 작은 소리, 잡음
assert.deepEqual(notesOf(cat(silence(0.3), tone(60, 0.03), silence(0.3))), [], 'blip');
assert.deepEqual(notesOf(cat(silence(0.2), tone(60, 0.5, { amp: MIN_RMS }), silence(0.2))), [], 'too quiet');
assert.deepEqual(notesOf(noise(1, 0.005)), [], 'quiet noise');
assert.deepEqual(notesOf(noise(1, 0.2)), [], 'loud noise');
// 4-8. 잡음 섞인 음, 44100Hz 입력, 큰 조각으로 넣어도 같은 결과
{
  const x = tone(64, 0.8);
  const nz = noise(0.8, 0.03);
  expectNotes(notesOf(cat(silence(0.2), x.map((v, i) => v + nz[i]), silence(0.2))), [[0.2, 1.0, 64]], 'tone + noise');
  expectNotes(notesOf(cat(silence(0.2, 44100), tone(57, 0.5, { harm: GUITAR, rate: 44100 }), silence(0.2, 44100)), { rate: 44100 }),
    [[0.2, 0.7, 57]], '44100');
  const song = cat(silence(0.3), tone(60, 0.4), silence(0.1), tone(62, 0.4), silence(0.3));
  assert.deepEqual(notesOf(song, { chunk: 4096 }), notesOf(song, { chunk: 128 }), 'chunk size');
}
// 4-9. 지금 울리는 음 (화면 표시): 음 중간엔 그 음, 멈추면(flush) 없음
{
  const tracker = createNoteTracker();
  const x = cat(silence(0.1), tone(69, 0.5));
  const { frames } = detectNotes(x, RATE);
  frames.forEach((f) => tracker.push(f));
  assert.equal(tracker.active()?.pitch, 69);
  near(tracker.active().start, 0.1, 0.03, 'active start');
  const rest = tracker.flush();
  assert.equal(rest.length, 1);
  assert.equal(tracker.active(), null);
}
// 4-10. 속도: 10초 소리가 1초 안 (실제로는 수십 ms)
{
  const long = cat(...Array.from({ length: 20 }, (_, i) => tone(48 + (i % 12), 0.5, { harm: GUITAR, decay: 0.5 })));
  const t0 = performance.now();
  const notes = notesOf(long);
  const ms = performance.now() - t0;
  assert.equal(notes.length, 20);
  notes.forEach((n, i) => assert.equal(n.pitch, 48 + (i % 12)));
  assert.ok(ms < 1000, `10 s took ${ms}ms`);
  console.log(`pitchDetect: 10초 소리 ${Math.round(ms)}ms`);
}
// 4-11. 이어 부르기(연음)가 끊기지 않음 (2026-12-08, 실제 마이크에서 사용자가 겪음)
{
  // 소리가 작게 잡히고 크기가 출렁임 (자동 음량을 끈 마이크): 크기가 시작 문턱(MIN_RMS) 아래로 내려가도 울리는 음은 이어짐
  const wobble = (x, depth, hz) => x.map((v, i) => v * (1 - depth * (0.5 + 0.5 * Math.sin((2 * Math.PI * hz * i) / RATE))));
  const line = [60, 62, 64, 62, 60];
  const quiet = wobble(cat(silence(0.2), ...line.map((m) => tone(m, 0.5, { amp: 0.045, vib: 0.4 })), silence(0.2)), 0.6, 4);
  const got = notesOf(quiet);
  expectNotes(got, line.map((m, i) => [0.2 + i * 0.5, 0.2 + (i + 1) * 0.5, m]), 'quiet wobbling legato', 0.045);
  got.slice(1).forEach((n, i) => assert.equal(n.start, got[i].end, `quiet legato ${i} no gap`));
  // 작아지며 끝나는 음: 시작 문턱 아래로 내려가도 들리는 동안은 같은 음
  expectNotes(notesOf(cat(silence(0.2), tone(64, 1, { amp: 0.06, decay: 0.4 }), silence(0.3))), [[0.2, 0.92, 64]], 'fading tail');
  // 음 사이 자음(소리는 있는데 높이가 없음 60ms): 앞 음이 다음 음까지 이어짐 (쉼 없음)
  const cons = notesOf(cat(silence(0.2), tone(60, 0.4), noise(0.06, 0.05), tone(62, 0.4), silence(0.2)));
  expectNotes(cons, [[0.2, 0.66, 60], [0.66, 1.06, 62]], 'consonant between notes');
  assert.equal(cons[1].start, cons[0].end, 'consonant: no gap');
  // 넓은 바이브레이션 (±1반음 6.5Hz, ±0.7반음 2초)도 한 음
  expectNotes(notesOf(cat(silence(0.2), tone(62, 1.5, { vib: 1, vibHz: 6.5 }), silence(0.2))), [[0.2, 1.7, 62]], 'wide vibrato');
  expectNotes(notesOf(cat(silence(0.2), tone(64, 2, { vib: 0.7 }), silence(0.2))), [[0.2, 2.2, 64]], 'long vibrato');
  // 진짜 쉼(조용함 0.1초)은 그대로 쉼 (4-3과 같음), 같은 높이를 끊었다 다시 부르면 두 음
  expectNotes(notesOf(cat(silence(0.2), tone(64, 0.4), silence(0.1), tone(64, 0.4), silence(0.2))),
    [[0.2, 0.6, 64], [0.7, 1.1, 64]], 'same pitch after a rest');
}

// 5. 악보 칸 맞추기: 120 BPM(1 tick = 1/96초), 녹음 시작 10초 = 2마디 처음(192), 칸 = 8분음표(24 tick = 0.25초)
{
  const opts = { originSec: 10, originAbs: 192, secondsPerTick: 60 / 120 / 48, step: 24 };
  // 시작 10.26초 → 1칸(216), 끝 10.74초 → 3칸 → 길이 2칸
  assert.deepEqual(snapNote({ start: 10.26, end: 10.74, pitch: 60 }, opts), { abs: 216, ticks: 48, pitch: 60 });
  // 아주 짧아도 한 칸
  assert.deepEqual(snapNote({ start: 10.0, end: 10.05, pitch: 60 }, opts), { abs: 192, ticks: 24, pitch: 60 });
  // 지연 0.05초를 빼면 10.31초 → 1칸
  assert.deepEqual(snapNote({ start: 10.31, end: 10.79, pitch: 60 }, { ...opts, latencySec: 0.05 }), { abs: 216, ticks: 48, pitch: 60 });
  // 녹음 시작 전: 반 칸 넘게 이르면 버림, 조금 이르면 첫 칸
  assert.equal(snapNote({ start: 9.8, end: 10.2, pitch: 60 }, opts), null);
  assert.equal(snapNote({ start: 9.9, end: 10.2, pitch: 60 }, opts).abs, 192);
  // 여러 음: 같은 칸이면 더 길게 낸 음, 겹치면 다음 음 시작에서 자름
  assert.deepEqual(snapNotes([
    { start: 10.0, end: 10.05, pitch: 60 }, { start: 10.1, end: 10.4, pitch: 62 },   // 둘 다 192 → 62 (끝 10.4초 → 2칸)
    { start: 10.5, end: 11.1, pitch: 64 }, { start: 10.75, end: 11.0, pitch: 65 },   // 240(길이 72) → 264에서 자름
  ], opts), [
    { abs: 192, ticks: 48, pitch: 62 },
    { abs: 240, ticks: 24, pitch: 64 },
    { abs: 264, ticks: 24, pitch: 65 },
  ]);
}

// 5-2. 녹음 중 하나씩 넣기 (createNotePlacer): 192칸의 경계(가운데) = 10.125초, 기다림 = 경계 + 0.1초
{
  const opts = { originSec: 10, originAbs: 192, secondsPerTick: 60 / 120 / 48, step: 24 };
  // 경계를 지나 끝난 음은 바로
  let p = createNotePlacer(opts);
  assert.deepEqual(p.add({ start: 10.26, end: 10.74, pitch: 60 }), [{ abs: 216, ticks: 48, pitch: 60 }]);
  assert.deepEqual(p.flush(), []);
  // 짧은 음(꺾어 부르기 앞소리) 뒤 같은 칸에서 시작한 더 긴 음 → 긴 음만, 그 음이 끝나는 순간
  p = createNotePlacer(opts);
  assert.deepEqual(p.add({ start: 10.0, end: 10.05, pitch: 60 }), []);
  assert.deepEqual(p.tick(10.1, null), []);
  assert.deepEqual(p.tick(10.3, 10.08), []);                     // 같은 칸에서 시작한 음이 아직 울림
  assert.deepEqual(p.add({ start: 10.08, end: 10.4, pitch: 62 }), [{ abs: 192, ticks: 48, pitch: 62 }]);
  // 짧은 음 뒤에 아무것도 없으면 경계 + 0.1초 뒤에
  p = createNotePlacer(opts);
  assert.deepEqual(p.add({ start: 10.0, end: 10.05, pitch: 60 }), []);
  assert.deepEqual(p.tick(10.2, null), []);
  assert.deepEqual(p.tick(10.23, null), [{ abs: 192, ticks: 24, pitch: 60 }]);
  assert.deepEqual(p.tick(10.5, null), []);
  // 짧은 음 뒤 다음 칸의 음 → 둘 다
  p = createNotePlacer(opts);
  p.add({ start: 10.0, end: 10.05, pitch: 60 });
  assert.deepEqual(p.add({ start: 10.2, end: 10.5, pitch: 64 }), [{ abs: 192, ticks: 24, pitch: 60 }, { abs: 216, ticks: 24, pitch: 64 }]);
  // 같은 칸의 두 짧은 음 → 긴 것, 녹음을 멈추면 flush로
  p = createNotePlacer(opts);
  p.add({ start: 10.0, end: 10.07, pitch: 60 });
  assert.deepEqual(p.add({ start: 10.08, end: 10.11, pitch: 62 }), []);
  assert.deepEqual(p.flush(), [{ abs: 192, ticks: 24, pitch: 60 }]);
  // 녹음 시작 전 음은 버림
  assert.deepEqual(createNotePlacer(opts).add({ start: 9.5, end: 9.8, pitch: 60 }), []);
}

// 5-3. 원곡 박을 따라가는 녹음 시계 (tickAt): 11초까지 120 BPM(1초 = 96 tick), 그 뒤 60 BPM(1초 = 48 tick)
{
  const tickAt = (sec) => (sec < 11 ? 192 + (sec - 10) * 96 : 288 + (sec - 11) * 48);
  const opts = { tickAt, originAbs: 192, step: 24 };
  // 고정 BPM과 같은 구간: 앞 5장과 같은 결과
  assert.deepEqual(snapNote({ start: 10.26, end: 10.74, pitch: 60 }, opts), { abs: 216, ticks: 48, pitch: 60 });
  // 느려진 구간: 11.5~12초 = 312~336 tick → 312, 한 칸
  assert.deepEqual(snapNote({ start: 11.5, end: 12.0, pitch: 62 }, opts), { abs: 312, ticks: 24, pitch: 62 });
  // 지연 0.05초
  assert.deepEqual(snapNote({ start: 11.55, end: 12.05, pitch: 62 }, { ...opts, latencySec: 0.05 }), { abs: 312, ticks: 24, pitch: 62 });
  assert.equal(snapNote({ start: 9.8, end: 10.2, pitch: 60 }, opts), null);
  // 하나씩 넣기도 같은 시계: 312칸의 경계 = 324 tick = 11.75초, 기다림 = 경계 + 0.1초
  const p = createNotePlacer(opts);
  assert.deepEqual(p.add({ start: 11.5, end: 11.6, pitch: 62 }), []);
  assert.deepEqual(p.tick(11.8, null), []);
  assert.deepEqual(p.tick(11.86, null), [{ abs: 312, ticks: 24, pitch: 62 }]);
  assert.deepEqual(p.add({ start: 12.0, end: 13.0, pitch: 64 }), [{ abs: 336, ticks: 48, pitch: 64 }]);
}

console.log('pitchDetect: all tests passed');
