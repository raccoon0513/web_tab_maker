// 마이크 단음 입력의 계산 (MIC_PLAN.md): 표본 줄이기, 음 높이 찾기(YIN), 음 나누기, 악보 칸 맞추기
//
// 브라우저 소리 장치와 상관없는 계산만 둔다 (node 테스트에서 만든 소리로 확인).
// 흐름: 마이크 표본(44100·48000Hz) → createResampler(16000Hz) → createPitchStream(1024표본 창, 256표본마다 yin)
//       → createNoteTracker(음 시작·끝) → snapNote(악보 칸)

export const DETECT_RATE = 16000;   // 줄인 표본 빈도 (Hz). 기타 가장 높은 E6 1319Hz까지 충분
export const FRAME_SIZE = 1024;     // 한 번에 보는 표본 수 (64ms)
export const HOP_SIZE = 256;        // 다음 프레임까지 (16ms)
export const MIN_FREQ = 70;         // 찾는 가장 낮은 높이 (기타 E2 82Hz, 낮은 남자 목소리)
export const MAX_FREQ = 1400;       // 찾는 가장 높은 높이 (기타 E6 1319Hz)
export const YIN_THRESHOLD = 0.15;  // 이보다 주기가 뚜렷해야 음으로 봄 (YIN 정규화 차이 값)
export const MIN_RMS = 0.01;        // 이보다 작은 소리는 음 없음 (약 -40dBFS)

export const midiOfFreq = (freq) => 69 + 12 * Math.log2(freq / 440);
export const freqOfMidi = (midi) => 440 * 2 ** ((midi - 69) / 12);

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// --- 1. 표본 줄이기 ---
// 들어오는 조각을 이어 받아 toRate로 줄임. 출력 표본마다 그 자리 주변(줄이는 비율만큼)의 평균 (높은 소리가 접혀 들어오는 것을 줄임)
export const createResampler = (fromRate, toRate = DETECT_RATE) => {
  const ratio = fromRate / toRate;
  const half = Math.max(0.5, ratio / 2);
  let buf = new Float32Array(0);
  let pos = half;           // 다음 출력 표본의 자리 (buf 안 표본 번호, 소수)
  return (chunk) => {
    const joined = new Float32Array(buf.length + chunk.length);
    joined.set(buf);
    joined.set(chunk, buf.length);
    const out = [];
    while (pos + half <= joined.length) {
      const a = Math.max(0, Math.floor(pos - half));
      const b = Math.min(joined.length, Math.ceil(pos + half));
      let sum = 0;
      for (let i = a; i < b; i += 1) sum += joined[i];
      out.push(sum / (b - a));
      pos += ratio;
    }
    // 다음 조각과 이어지도록 앞으로 쓸 표본만 남김
    const keep = Math.max(0, Math.floor(pos - half));
    buf = joined.slice(keep);
    pos -= keep;
    return Float32Array.from(out);
  };
};

// --- 2. 음 높이 찾기 (YIN) ---
// frame: 표본(rate Hz). 반환 { freq: Hz 또는 null(음 없음), clarity: 0~1 (1이 가장 뚜렷), rms }
export const yin = (frame, rate = DETECT_RATE, { minFreq = MIN_FREQ, maxFreq = MAX_FREQ, threshold = YIN_THRESHOLD } = {}) => {
  let energy = 0;
  for (let i = 0; i < frame.length; i += 1) energy += frame[i] * frame[i];
  const rms = Math.sqrt(energy / frame.length);
  const tauMin = Math.max(2, Math.floor(rate / maxFreq));
  const tauMax = Math.min(Math.ceil(rate / minFreq), Math.floor(frame.length / 2) - 1);
  const width = frame.length - tauMax - 1;
  if (rms === 0 || width <= 0) return { freq: null, clarity: 0, rms };
  // 차이 함수 d(τ)와 누적 평균으로 나눈 값 d'(τ) (YIN 1~3단계)
  const cmnd = new Float64Array(tauMax + 2);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax + 1; tau += 1) {
    let d = 0;
    for (let j = 0; j < width; j += 1) {
      const diff = frame[j] - frame[j + tau];
      d += diff * diff;
    }
    running += d;
    cmnd[tau] = running > 0 ? (d * tau) / running : 1;
  }
  // 문턱보다 낮은 첫 골짜기 (4단계), 그 골짜기의 바닥까지
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t += 1) {
    if (cmnd[t] < threshold) {
      while (t + 1 <= tauMax && cmnd[t + 1] < cmnd[t]) t += 1;
      tau = t;
      break;
    }
  }
  if (tau < 0) {
    let best = 1;
    for (let t = tauMin; t <= tauMax; t += 1) best = Math.min(best, cmnd[t]);
    return { freq: null, clarity: Math.max(0, 1 - best), rms };
  }
  // 골짜기 바닥을 포물선으로 다듬기 (5단계)
  const a = cmnd[tau - 1];
  const b = cmnd[tau];
  const c = cmnd[tau + 1];
  const den = a - 2 * b + c;
  const better = den > 0 ? tau + (a - c) / (2 * den) : tau;
  return { freq: rate / better, clarity: Math.max(0, 1 - b), rms };
};

// --- 3. 프레임 흐름 ---
// 마이크 조각(inputRate)을 받아 16000Hz로 줄이고, HOP_SIZE마다 FRAME_SIZE 창으로 yin을 돌림.
// onFrame({ time, freq, clarity, rms }): time = 창 가운데 시각 (흐름 시작부터 초)
export const createPitchStream = ({ inputRate, onFrame, rate = DETECT_RATE, frameSize = FRAME_SIZE, hopSize = HOP_SIZE }) => {
  const resample = createResampler(inputRate, rate);
  let buf = new Float32Array(frameSize * 4);
  let len = 0;             // buf에 든 표본 수
  let next = 0;            // 다음 창이 시작하는 buf 안 자리
  let dropped = 0;         // 앞에서 버린 표본 수 (시각 계산용)
  return (chunk) => {
    const xs = resample(chunk);
    if (len + xs.length > buf.length) {
      // 이미 본 표본을 버리고 앞으로 당김, 그래도 모자라면 늘림
      buf.copyWithin(0, next, len);
      len -= next;
      dropped += next;
      next = 0;
      if (len + xs.length > buf.length) {
        const bigger = new Float32Array((len + xs.length) * 2);
        bigger.set(buf.subarray(0, len));
        buf = bigger;
      }
    }
    buf.set(xs, len);
    len += xs.length;
    while (next + frameSize <= len) {
      const r = yin(buf.subarray(next, next + frameSize), rate);
      onFrame({ ...r, time: (dropped + next + frameSize / 2) / rate });
      next += hopSize;
    }
  };
};

// --- 4. 음 나누기 ---
// 프레임을 차례로 받아 끝난 음 [{ start, end, pitch }] (초, MIDI 번호)를 돌려줌. 규칙은 MIC_PLAN.md 3장
export const createNoteTracker = ({
  hopSec = HOP_SIZE / DETECT_RATE,
  minRms = MIN_RMS,     // 음이 시작하려면 이만큼 커야 함
  keepRms = MIN_RMS * 0.4, // 울리는 음은 이만큼(약 -48dBFS)까지 작아져도 이어 봄 (작게 잡히는 마이크에서 소리가 출렁여도 안 끊기게)
  onsetFrames = 3,      // 같은 높이가 이만큼 이어지면 음 시작
  changeFrames = 4,     // 다른 높이가 이만큼 이어지면 새 음 (이어 부르기). 3이면 바이브레이션 골짜기에서 음이 쪼개짐
  gapFrames = 1,        // 정말 조용한(keepRms 아래) 프레임이 이만큼을 넘으면 음 끝 (쉼). 창이 64ms라 조용함이 약 0.1초면 2프레임
                        //   (그보다 짧은 조용함은 자음으로 보고 이어 봄)
  holdFrames = 6,       // 소리는 있는데 높이를 놓친 것(자음, 숨소리)은 이만큼(약 0.1초)까지 같은 음. 그 안에 다른 높이가 오면 빈틈 없이 이어 부른 것
  smoothFrames = 4,     // 높이는 최근 이만큼 프레임의 평균으로 비교 (넓은 바이브레이션을 누그러뜨림)
  tolerance = 0.8,      // 같은 음으로 보는 높이 차이 (반음). 음 처음에는 가운데 값이 바이브레이션 한쪽으로 치우쳐서 0.6이면 쪼개짐
  minNoteSec = 0.06,    // 이보다 짧은 음은 버림
  rise = 2.5,           // 소리가 RISE_BACK 프레임 전보다 이만큼 커지면 다시 친 것 (같은 높이 새 음)
  riseBack = 3,
} = {}) => {
  // 프레임 f = { time, raw(그 프레임의 높이), midi(최근 평균, 비교용), rms }
  let note = null;   // { start, pitches(raw), tail(최근 같은 음 프레임), lastTime, missed, quiet, other, levels }
  let run = [];      // 음이 없을 때 시작 후보 프레임
  let recent = [];   // 최근 소리 있는 프레임의 높이 (smoothFrames개, 소리가 끊기면 비움)
  const pitchOf = (n) => Math.round(median(n.pitches));
  // 바이브레이션을 섞은 높이: 음의 가운데(중앙값)와 비교할 값
  const smooth = (midi) => {
    recent.push(midi);
    if (recent.length > smoothFrames) recent.shift();
    return recent.reduce((a, b) => a + b, 0) / recent.length;
  };
  const begin = (frames) => {
    note = { start: frames[0].time, pitches: frames.map((f) => f.raw), tail: [], lastTime: frames.at(-1).time, missed: 0, quiet: 0, other: [], levels: frames.map((f) => f.rms) };
  };
  // 다른 높이로 넘어감: 평균은 늦게 따라오므로, 바로 앞 프레임 중 높이가 이미 새 음 쪽인 것부터 새 음 (빠른 반음 진행도 제때)
  const changeTo = (next, out) => {
    const target = median(next.map((x) => x.raw));
    const center = median(note.pitches);
    const moved = [];
    for (let i = note.tail.length - 1; i >= 0; i -= 1) {
      const x = note.tail[i];
      if (Math.abs(x.raw - target) >= Math.abs(x.raw - center)) break;
      moved.unshift(x);
    }
    const frames = [...moved, ...next];
    finish(frames[0].time, out);
    begin(frames);
  };
  const finish = (end, out) => {
    if (note && end - note.start >= minNoteSec) out.push({ start: note.start, end, pitch: pitchOf(note) });
    note = null;
  };
  const push = (frame) => {
    const out = [];
    const voiced = frame.freq != null && frame.rms >= (note ? keepRms : minRms);
    const raw = voiced ? midiOfFreq(frame.freq) : null;
    const f = voiced ? { time: frame.time, raw, midi: smooth(raw), rms: frame.rms } : null;
    if (!f) recent = [];
    if (!note) {
      if (!f) { run = []; return out; }
      if (run.length && Math.abs(f.midi - median(run.map((x) => x.midi))) > tolerance) run = [];
      run.push(f);
      if (run.length >= onsetFrames) { begin(run); run = []; }
      return out;
    }
    // 소리 크기는 소리를 놓친 프레임까지 모두 기억 (끊겼다가 갑자기 커지면 다시 부른 것)
    note.levels.push(frame.rms);
    if (!f) {
      note.missed += 1;
      if (frame.rms < keepRms) note.quiet += 1;
      note.other = [];
      if (note.quiet > gapFrames || note.missed > holdFrames) finish(note.lastTime + hopSec, out);
      return out;
    }
    note.missed = 0;
    note.quiet = 0;
    if (Math.abs(f.midi - median(note.pitches)) <= tolerance) {
      // 잠깐 벗어났다 돌아온 프레임(바이브레이션 끝)도 이 음의 높이 → 가운데 값이 한쪽으로 치우치지 않음
      note.pitches.push(...note.other.map((x) => x.raw));
      note.other = [];
      // 같은 높이에서 소리가 갑자기 커짐 → 다시 친 음 (기타를 다시 튕김, 끊었다가 다시 부름)
      //   음 처음(창이 소리로 다 차기 전)은 소리가 커지는 중이라 보지 않음
      const back = note.levels.length > riseBack + onsetFrames ? note.levels[note.levels.length - 1 - riseBack] : null;
      if (back !== null && f.rms > back * rise && f.time - note.start >= minNoteSec) {
        finish(f.time, out);
        begin([f]);
        return out;
      }
      note.pitches.push(f.raw);
      note.tail.push(f);
      if (note.tail.length > smoothFrames) note.tail.shift();
      note.lastTime = f.time;
      return out;
    }
    // 다른 높이: 이어지면 새 음, 잠깐이면(바이브레이션 끝 등) 무시
    if (note.other.length && Math.abs(f.midi - median(note.other.map((x) => x.midi))) > tolerance) note.other = [];
    note.other.push(f);
    if (note.other.length >= changeFrames) changeTo(note.other, out);
    return out;
  };
  // 녹음을 멈출 때: 울리던 음을 마저 끝냄
  const flush = () => {
    const out = [];
    if (note) finish(note.lastTime + hopSec, out);
    run = [];
    return out;
  };
  // 지금 울리는 음 (화면 표시용): { start, pitch } 또는 null
  const active = () => (note ? { start: note.start, pitch: pitchOf(note) } : null);
  return { push, flush, active };
};

// 녹음해 둔 표본 전체를 한 번에 (테스트, 나중에 파일 읽기용). chunk: 마이크처럼 조각으로 나눠 넣을 크기
export const detectNotes = (samples, inputRate, { chunk = 128, tracker: trackerOpts = {} } = {}) => {
  const tracker = createNoteTracker(trackerOpts);
  const notes = [];
  const frames = [];
  const stream = createPitchStream({ inputRate, onFrame: (fr) => { frames.push(fr); notes.push(...tracker.push(fr)); } });
  for (let i = 0; i < samples.length; i += chunk) stream(samples.subarray(i, Math.min(samples.length, i + chunk)));
  notes.push(...tracker.flush());
  return { notes, frames };
};

// --- 5. 악보 칸 맞추기 ---
// note { start, end, pitch } (초, 녹음 시계) → { abs, ticks, pitch } 또는 null (녹음 시작 전)
//   originAbs: 녹음 시작(카운트인 끝) 악보 위치(tick), step: 칸 (tick, 상태 줄 "길이")
//   시계: tickAt(초) → 그 순간의 악보 위치(tick, 소수)를 주면 그것으로 (원곡 박을 따라가는 녹음),
//         없으면 originSec(녹음 시작 시각) + secondsPerTick (고정 BPM)
//   latencySec: 마이크·장치 지연 (소리가 실제보다 이만큼 늦게 들어옴)
// 시작과 끝을 각각 칸에 맞춤 (끝도 맞춰서 다음 음과 겹치지 않음). 길이는 적어도 한 칸
// 녹음 시계(초) → 녹음 시작 위치부터의 tick (지연을 뺌)
const ticksFrom = ({ tickAt, originSec, originAbs = 0, secondsPerTick, latencySec = 0 }) => (tickAt
  ? (sec) => tickAt(sec - latencySec) - originAbs
  : (sec) => (sec - latencySec - originSec) / secondsPerTick);
export const snapNote = (note, opts) => {
  const { originAbs = 0, step } = opts;
  const ticksAt = ticksFrom(opts);
  const a = Math.round(ticksAt(note.start) / step) * step;
  if (a < 0) return null;
  const b = Math.round(ticksAt(note.end) / step) * step;
  return { abs: originAbs + a, ticks: Math.max(step, b - a), pitch: note.pitch };
};

// 여러 음을 한꺼번에: 같은 칸에 걸린 음은 실제로 더 길게 낸 것, 다음 음과 겹치면 다음 음 시작에서 자름
export const snapNotes = (notes, opts) => {
  const byAbs = new Map();
  notes.forEach((n) => {
    const s = snapNote(n, opts);
    if (!s) return;
    const had = byAbs.get(s.abs);
    if (!had || n.end - n.start > had.sec) byAbs.set(s.abs, { ...s, sec: n.end - n.start });
  });
  const list = [...byAbs.values()].sort((x, y) => x.abs - y.abs);
  return list.map((item, i) => {
    const s = { abs: item.abs, ticks: item.ticks, pitch: item.pitch };
    const next = list[i + 1];
    return next && s.abs + s.ticks > next.abs ? { ...s, ticks: next.abs - s.abs } : s;
  });
};

// 녹음 중 끝난 음을 하나씩 받아 악보에 넣을 음을 내줌 (실시간판 snapNotes)
// 같은 칸에 두 음이 걸리면 실제로 더 길게 낸 음. 겹칠 수 있는 것은 "칸 가운데(경계)보다 일찍 끝난 짧은 음 + 그 경계 전에 시작한 다음 음"뿐이라
// (경계를 지나 끝난 음 뒤의 음은 다음 칸 이후로 맞춰짐), 그런 짧은 음만 잠깐 들고 있다가
//   - 같은 칸의 다음 음이 끝나면 둘 중 긴 것을 남기고,
//   - 경계 + DETECT_MARGIN_SEC가 지나도록 경계 전에 시작한 음이 없거나, 다른 칸의 음이 오면 넣음.
// opts는 snapNote와 같음. add(note) / tick(지금 초, 울리는 음의 시작 초 또는 null) / flush() 모두 → 지금 넣을 [{ abs, ticks, pitch }]
const DETECT_MARGIN_SEC = 0.1; // 음이 시작하고 "울리는 음"으로 잡히기까지 (3프레임 + 창 반쯤)
export const createNotePlacer = (opts) => {
  const { originAbs = 0, step } = opts;
  const ticksAt = ticksFrom(opts);
  let pending = null; // { snapped, sec(실제 길이), boundary(녹음 시작부터 tick) }
  const boundaryOf = (s) => s.abs - originAbs + step / 2;
  const take = () => {
    const out = pending ? [pending.snapped] : [];
    pending = null;
    return out;
  };
  const add = (note) => {
    const snapped = snapNote(note, opts);
    if (!snapped) return [];
    const sec = note.end - note.start;
    if (pending && pending.snapped.abs === snapped.abs) {
      if (sec > pending.sec) pending = { ...pending, snapped, sec };
      return ticksAt(note.end) >= pending.boundary ? take() : []; // 경계를 지나 끝났으면 이 칸에 더 올 음이 없음
    }
    const out = take();
    const boundary = boundaryOf(snapped);
    if (ticksAt(note.end) >= boundary) out.push(snapped);
    else pending = { snapped, sec, boundary };
    return out;
  };
  const tick = (nowSec, activeStart = null) => {
    if (!pending || ticksAt(nowSec - DETECT_MARGIN_SEC) < pending.boundary) return [];
    if (activeStart !== null && ticksAt(activeStart) < pending.boundary) return []; // 같은 칸의 음이 아직 울리는 중
    return take();
  };
  return { add, tick, flush: take };
};
