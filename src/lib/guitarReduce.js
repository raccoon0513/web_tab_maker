// 기타 편곡 2단계: 원곡(여러 트랙)을 솔로 핑거스타일 재료로 덜어낸다 (멜로디 + 베이스 + 화음)
//
// 쓰는 곳: 원곡 패널 "기타 악보로 변환"의 편곡 옵션이 "솔로 편곡"일 때.
// 결과는 원곡과 같은 모양(트랙 3개: 멜로디, 베이스, 화음)이라, 그다음은 지금처럼
// sourceToScore(격자 맞추기, 비트 묶기) → arrangeForGuitar(1단계: 음역·손 모양).
//
// 역할 (옵션: 'auto' 또는 트랙 id. 지정한 트랙은 체크하지 않았어도 씀)
//   멜로디: 자동이면 이름에 vocal·voice·vox·melody·lead·sing이 들어간 트랙.
//           없으면 고른 트랙(이름이 베이스인 트랙은 빼고)에서 그 순간 가장 높은 음 줄기 (피아노 독주처럼 한 트랙에 다 섞인 경우)
//   베이스: 자동이면 멜로디로 쓰지 않은 모든 음(베이스 트랙 포함) 중 그 박에서 가장 낮은 음.
//           (베이스 트랙만 보면 피아노 독주를 분리해 생긴 "Bass" 트랙 같은 군더더기를 잡고 진짜 왼손을 놓침.
//            밴드 곡은 베이스 기타가 보통 가장 낮아 결과가 같음.) 트랙을 지정하면 그 트랙만
//   화음 재료: 고른 트랙 중 멜로디·베이스로 지정하지 않은 트랙에서 멜로디·베이스로 쓴 음을 뺀 나머지
// 덜어내기
//   멜로디: 거의 같은 순간(32분음표 안)에 시작한 음은 하나만. 멜로디 트랙이면 가장 큰 소리(음 추출의 배음은 보통 작음),
//           줄기로 뽑을 때는 가장 높은 음. 앞 음은 다음 음이 시작하면 끊고, 32분음표 이하로 짧은 음은 뺀다 (잡음)
//   베이스: 정한 박(마디 첫 박 / 강박 / 모든 박)마다 하나. 그 박 근처에서 시작하는 음과 그 박을 지나서도 울리는 음 중 가장 낮은 음.
//           다음 베이스 박까지 길게. 같은 원래 음이 이어지면 다시 치지 않고 늘린다 (길게 누른 베이스 위에서 시작한 음은 베이스가 아님)
//   화음: 정한 간격(마디 / 반 마디 / 박)마다 그 구간에서 많이 울린(길이 × 세기) 음이름을 정한 개수만큼.
//         멜로디·베이스와 같은 음이름은 빼고, 아주 약한 음이름(가장 강한 것의 15% 미만)도 뺀다.
//         멜로디 아래, 베이스 위에서 멜로디에 가장 가까운 높이로 놓는다. 앞 구간과 같은 화음이면 다시 치지 않고 늘린다
// 박자는 원곡의 박자표를 따르고(midiToScore와 같은 마디 나누기), 강박은 4/4면 1·3박, 6/8이면 1·4번째 8분, 홀수 박자면 첫 박.

import { TPQ, TIME_SIG_DENOMINATORS, MAX_TIME_SIG_NUM, buildMeasureStarts, getTimeSig, sameTimeSig } from './scoreModel.js';
import { scoreToNoteEvents } from './scoreNotes.js';
import { flattenChords } from './chords.js';

export const GUITAR_MODES = Object.freeze([
  { id: 'plain', label: '그대로', title: '줄 배치만 (칠 수 없는 음은 빨간색으로 남음)' },
  { id: 'playable', label: '칠 수 있게', title: '음은 그대로 두고, 칠 수 없는 음만 옥타브를 옮기거나 뺌' },
  { id: 'solo', label: '솔로 편곡', title: '멜로디 + 베이스 + 화음으로 덜어낸 뒤 칠 수 있게 (솔로 핑거스타일)' },
]);
export const BASS_RHYTHMS = Object.freeze([
  { id: 'bar', label: '마디 첫 박' },
  { id: 'strong', label: '강박' },
  { id: 'beat', label: '모든 박' },
]);
export const CHORD_NOTE_CHOICES = Object.freeze([0, 1, 2, 3]);
export const CHORD_SPANS = Object.freeze([
  { id: 'bar', label: '마디' },
  { id: 'half', label: '반 마디' },
  { id: 'beat', label: '박' },
]);
// rolesFor: 멜로디·베이스 트랙을 고른 원곡 (원곡의 importedAt). 다른 원곡을 가져오면 트랙 지정은 '자동'으로 봄
export const GUITAR_CONVERT_DEFAULTS = Object.freeze({
  mode: 'solo', melody: 'auto', bass: 'auto', bassRhythm: 'strong', chordNotes: 2, chordSpan: 'half', rolesFor: null,
});

// 이 원곡에 쓸 멜로디·베이스 지정 (다른 원곡에서 고른 것이거나 없는 트랙이면 '자동')
export const rolesForSource = (options, source) => {
  const valid = (id) => id !== 'auto' && options.rolesFor === source.importedAt
    && source.tracks.some((t) => t.id === id && !t.isDrum);
  return { melody: valid(options.melody) ? options.melody : 'auto', bass: valid(options.bass) ? options.bass : 'auto' };
};

// 저장해 둔 옵션을 믿을 수 있는 값으로 (모르는 값은 기본값)
export const normalizeConvertOptions = (raw) => {
  const o = raw && typeof raw === 'object' ? raw : {};
  const pick = (value, ids, fallback) => (ids.includes(value) ? value : fallback);
  const track = (v) => (v === 'auto' || Number.isInteger(v) ? v : 'auto');
  const d = GUITAR_CONVERT_DEFAULTS;
  return {
    mode: pick(o.mode, GUITAR_MODES.map((m) => m.id), d.mode),
    melody: track(o.melody),
    bass: track(o.bass),
    bassRhythm: pick(o.bassRhythm, BASS_RHYTHMS.map((m) => m.id), d.bassRhythm),
    chordNotes: pick(o.chordNotes, CHORD_NOTE_CHOICES, d.chordNotes),
    chordSpan: pick(o.chordSpan, CHORD_SPANS.map((m) => m.id), d.chordSpan),
    rolesFor: typeof o.rolesFor === 'string' ? o.rolesFor : null,
  };
};

const SAME_MOMENT = TPQ / 8;      // 32분음표: 이 안에 시작한 음은 같은 순간으로 봄, 이 이하로 짧은 멜로디 음은 뺌
const WEAK_PITCH_CLASS = 0.15;    // 화음: 가장 강한 음이름의 이 비율 미만은 뺌
const CHORD_TOP_DEFAULT = 76;     // 화음 위 한계 (멜로디가 없을 때): E5
const CHORD_BOTTOM_DEFAULT = 52;  // 화음 아래 한계 (베이스가 없을 때): E3
const MELODY_NAME = /vocal|voice|vox|melody|lead|sing|보컬|멜로디/i;
const BASS_NAME = /bass(?!oon)|베이스/i;

// --- 역할 ---

// 자동 역할: { melodyId, bassId } (없으면 null)
export const guessRoles = (source, trackIds) => {
  const tracks = source.tracks.filter((t) => trackIds.includes(t.id) && !t.isDrum);
  const melody = tracks.find((t) => MELODY_NAME.test(t.name)) || null;
  const bass = tracks.find((t) => t !== melody && (BASS_NAME.test(t.name) || t.family === 'bass')) || null;
  return { melodyId: melody ? melody.id : null, bassId: bass ? bass.id : null };
};

const soundingNotes = (tracks) => tracks.flatMap((t) => t.notes
  .filter((n) => !n.mute && n.pitch != null)
  .map((n) => ({ pitch: n.pitch, tick: n.tick, duration: Math.max(1, n.duration), velocity: n.velocity ?? 80, trackId: t.id })));

// --- 마디와 박 (midiToScore의 마디 나누기와 같음) ---

const usableSig = (ts) => (ts && ts.num >= 1 && ts.num <= MAX_TIME_SIG_NUM && TIME_SIG_DENOMINATORS.includes(ts.den)
  ? ts : { num: 4, den: 4 });

const buildMeasures = (timeSignatures, endTick) => {
  const sigs = [...timeSignatures].sort((a, b) => a.tick - b.tick);
  const sigAt = (tick) => {
    let cur = sigs[0];
    sigs.forEach((s) => { if (s.tick <= tick) cur = s; });
    return usableSig(cur);
  };
  const out = [];
  let t = 0;
  do {
    const { num, den } = sigAt(t);
    const beat = (TPQ * 4) / den;
    out.push({ start: t, num, beat, len: num * beat });
    t += num * beat;
  } while (t < endTick);
  return out;
};

// 베이스를 치는 박 (마디 안 몇 번째 박)
const bassBeats = (num, rhythm) => {
  if (rhythm === 'beat') return [...Array(num).keys()];
  if (rhythm === 'strong' && num >= 4 && num % 2 === 0) return [0, num / 2];
  return [0];
};

// 화음 구간 (마디 안 [시작 박, 끝 박])
const chordWindows = (num, span) => {
  if (span === 'beat') return [...Array(num).keys()].map((k) => [k, k + 1]);
  if (span === 'half' && num >= 2 && num % 2 === 0) return [[0, num / 2], [num / 2, num]];
  return [[0, num]];
};

// --- 멜로디 ---

// 거의 같은 순간에 시작한 음 묶음마다 하나 고르기
const groupOnsets = (notes) => {
  const sorted = [...notes].sort((a, b) => a.tick - b.tick || b.pitch - a.pitch);
  const groups = [];
  sorted.forEach((n) => {
    const g = groups.at(-1);
    if (g && n.tick - g[0].tick <= SAME_MOMENT) g.push(n);
    else groups.push([n]);
  });
  return groups;
};

// 앞 음은 다음 음 시작에서 끊고, 너무 짧은 음은 뺌
const finishLine = (line) => {
  line.forEach((n, k) => {
    const next = line[k + 1];
    if (next && n.tick + n.duration > next.tick) n.duration = next.tick - n.tick;
  });
  return line.filter((n) => n.duration > SAME_MOMENT);
};

// 멜로디 트랙: 같은 순간이면 가장 큰 소리 (같으면 높은 음)
const melodyFromTrack = (notes) => finishLine(groupOnsets(notes).map((g) => {
  const best = g.reduce((b, n) => (n.velocity > b.velocity || (n.velocity === b.velocity && n.pitch > b.pitch) ? n : b));
  return { ...best, src: best };
}));

// 멜로디 줄기: 같은 순간이면 가장 높은 음. 더 높은 멜로디 음이 아직 울리고 있으면 아래에서 시작한 음은 멜로디가 아님
const melodySkyline = (notes) => {
  const line = [];
  groupOnsets(notes).forEach((g) => {
    const top = g.reduce((b, n) => (n.pitch > b.pitch ? n : b));
    const cur = line.at(-1);
    if (cur && cur.tick + cur.duration > top.tick && top.pitch < cur.pitch) return;
    line.push({ ...top, src: top });
  });
  return finishLine(line);
};

// --- 베이스 ---

// 박 T의 베이스: 박 근처(4분의 1박 앞 ~ 반 박 뒤 직전)에서 시작하는 음과, 그보다 먼저 시작해 T를 지나서도 울리는 음 중 가장 낮은 음
const bassAt = (pool, T, beat) => {
  const cands = pool.filter((n) => (n.tick >= T - beat / 4 && n.tick < T + beat / 2 && n.duration > SAME_MOMENT)
    || (n.tick < T - beat / 4 && n.tick + n.duration > T + beat / 4));
  return cands.length ? cands.reduce((b, n) => (n.pitch < b.pitch ? n : b)) : null;
};

const buildBass = (pool, measures, rhythm, endTick) => {
  const targets = measures.flatMap((m) => bassBeats(m.num, rhythm).map((k) => ({ T: m.start + k * m.beat, beat: m.beat })));
  const out = [];
  targets.forEach(({ T, beat }, i) => {
    const next = i + 1 < targets.length ? targets[i + 1].T : Math.max(endTick, T + beat);
    const pick = bassAt(pool, T, beat);
    if (!pick) return;
    const prev = out.at(-1);
    if (prev && prev.src === pick && prev.tick + prev.duration === T) { prev.duration += next - T; return; }
    out.push({ pitch: pick.pitch, tick: T, duration: next - T, velocity: pick.velocity, src: pick });
  });
  return out;
};

// --- 화음 ---

const overlapping = (notes, a, b) => notes.filter((n) => n.tick < b && n.tick + n.duration > a);

const buildChords = (pool, melody, bass, measures, count, span) => {
  if (count === 0) return [];
  const out = [];
  let prev = null; // { pitches, end, notes }
  measures.forEach((m) => {
    chordWindows(m.num, span).forEach(([k0, k1]) => {
      const a = m.start + k0 * m.beat;
      const b = m.start + k1 * m.beat;
      const weight = new Map();
      overlapping(pool, a, b).forEach((n) => {
        const len = Math.min(b, n.tick + n.duration) - Math.max(a, n.tick);
        weight.set(n.pitch % 12, (weight.get(n.pitch % 12) || 0) + len * n.velocity);
      });
      const melodyHere = overlapping(melody, a, b);
      const bassHere = bass.find((n) => n.tick <= a && n.tick + n.duration > a) || overlapping(bass, a, b)[0];
      const avoid = new Set(melodyHere.map((n) => n.pitch % 12));
      if (bassHere) avoid.add(bassHere.pitch % 12);
      const strongest = Math.max(0, ...weight.values());
      const pcs = [...weight.entries()]
        .filter(([pc, w]) => !avoid.has(pc) && w >= strongest * WEAK_PITCH_CLASS)
        .sort((x, y) => y[1] - x[1] || x[0] - y[0])
        .slice(0, count)
        .map(([pc]) => pc);
      const top = melodyHere.length ? Math.min(...melodyHere.map((n) => n.pitch)) - 1 : CHORD_TOP_DEFAULT;
      const bottom = bassHere ? bassHere.pitch + 1 : CHORD_BOTTOM_DEFAULT;
      // 멜로디 아래에서 그 음이름의 가장 높은 음 (베이스보다는 위)
      const pitches = [...new Set(pcs.map((pc) => top - ((((top - pc) % 12) + 12) % 12)).filter((p) => p >= bottom))]
        .sort((x, y) => x - y);
      if (!pitches.length) { prev = null; return; }
      if (prev && prev.end === a && prev.pitches.join() === pitches.join()) {
        prev.notes.forEach((n) => { n.duration += b - a; });
        prev.end = b;
        return;
      }
      const notes = pitches.map((p) => ({ pitch: p, tick: a, duration: b - a, velocity: 70 }));
      out.push(...notes);
      prev = { pitches, end: b, notes };
    });
  });
  return out;
};

// --- 편집기 악보에서 바로 (원곡 MIDI 없이) ---

// 편집기 악보 → 원곡 모양 (트랙 하나 '악보'). 피아노 → 기타로 바꿀 때 솔로 편곡의 재료로 씀.
// 뮤트는 빼고, 붙임줄로 이어진 음은 한 음으로, sustain은 그 음의 길이로. 마디마다 바뀌는 박자도 옮김
export const SCORE_TRACK_ID = 1;
export const scoreToSource = (measures, bpm) => {
  const starts = buildMeasureStarts(measures);
  const timeSignatures = [];
  measures.forEach((m, i) => {
    const sig = getTimeSig(m);
    if (i === 0 || !sameTimeSig(sig, getTimeSig(measures[i - 1]))) timeSignatures.push({ tick: starts[i], num: sig.num, den: sig.den });
  });
  const notes = scoreToNoteEvents(measures, 'piano')
    .map((e) => ({ pitch: e.pitch, tick: e.start, duration: e.end - e.start, velocity: 80 }))
    .sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
  return {
    title: '악보',
    importedAt: null,
    tempos: [{ tick: 0, bpm }],
    timeSignatures: timeSignatures.length ? timeSignatures : [{ tick: 0, num: 4, den: 4 }],
    durationTicks: Math.max(0, ...notes.map((n) => n.tick + n.duration)),
    tracks: [{ id: SCORE_TRACK_ID, name: '악보', instrument: '악보', family: 'score', channel: 1, isDrum: false, notes }],
    // 코드 기호도 원곡처럼 담아 다시 악보로 만들 때 그대로 (midiToScore.js)
    chords: flattenChords(measures).map(({ abs, chord }) => ({ tick: abs, ...chord })),
  };
};

// --- 전체 ---

// options: GUITAR_CONVERT_DEFAULTS 모양 (melody / bass: 'auto' 또는 트랙 id)
// 반환: { source: 덜어낸 원곡 (트랙 1 멜로디, 2 베이스, 3 화음), stats: { melody, bass, chord, original },
//        roles: { melody: 이름, bass: 이름 } }
export const reduceForGuitar = (source, trackIds, options = {}) => {
  const opt = normalizeConvertOptions({ ...GUITAR_CONVERT_DEFAULTS, ...options });
  const usable = (id) => source.tracks.find((t) => t.id === id && !t.isDrum) || null;
  const chosen = source.tracks.filter((t) => trackIds.includes(t.id) && !t.isDrum);
  const auto = guessRoles(source, trackIds);
  const melodyTrack = opt.melody === 'auto' ? usable(auto.melodyId) : usable(opt.melody);
  // 베이스는 지정했을 때만 트랙 (자동은 멜로디 아닌 음 전체에서 가장 낮은 음)
  let bassTrack = opt.bass === 'auto' ? null : usable(opt.bass);
  if (bassTrack && bassTrack === melodyTrack) bassTrack = null;

  const rest = chosen.filter((t) => t !== melodyTrack && t !== bassTrack);
  const restNotes = soundingNotes(rest);
  const original = soundingNotes([...new Set([...chosen, melodyTrack, bassTrack].filter(Boolean))]).length;

  // 멜로디. 줄기로 뽑을 때 이름이 베이스인 트랙은 후보에서 뺌 (베이스 찾을 때는 씀)
  const namedBassId = auto.bassId;
  const melody = melodyTrack
    ? melodyFromTrack(soundingNotes([melodyTrack]))
    : melodySkyline(restNotes.filter((n) => n.trackId !== namedBassId));
  const usedForMelody = new Set(melodyTrack ? [] : melody.map((n) => n.src));
  const harmonyPool = restNotes.filter((n) => !usedForMelody.has(n));

  // 박
  const endTick = Math.max(1, ...[...chosen, melodyTrack, bassTrack].filter(Boolean)
    .flatMap((t) => t.notes.map((n) => n.tick + n.duration)));
  const measures = buildMeasures(source.timeSignatures, endTick);

  // 베이스: 베이스 트랙이 없으면 멜로디 아닌 음에서 가장 낮은 음
  const bass = buildBass(bassTrack ? soundingNotes([bassTrack]) : harmonyPool, measures, opt.bassRhythm, endTick);
  const usedForBass = new Set(bassTrack ? [] : bass.map((n) => n.src));
  const chordPool = harmonyPool.filter((n) => !usedForBass.has(n));

  const chords = buildChords(chordPool, melody, bass, measures, opt.chordNotes, opt.chordSpan);

  const clean = (notes) => notes.map(({ pitch, tick, duration, velocity }) => ({ pitch, tick, duration, velocity }))
    .sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
  const track = (id, name, notes) => ({ id, name, instrument: name, family: 'arranged', channel: id, isDrum: false, notes: clean(notes) });
  return {
    source: {
      ...source,
      tracks: [track(1, '멜로디', melody), track(2, '베이스', bass), track(3, '화음', chords)],
    },
    stats: { melody: melody.length, bass: bass.length, chord: chords.length, original },
    roles: {
      melody: melodyTrack ? melodyTrack.name : '가장 높은 음',
      bass: bassTrack ? bassTrack.name : '가장 낮은 음',
    },
  };
};
