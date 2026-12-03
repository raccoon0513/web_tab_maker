// 실행: npm test (tests/README.md 참고)
// 기타 편곡 2단계 (guitarReduce.js): 변환 옵션, 자동 역할, 멜로디(한 음, 큰 소리, 줄기), 베이스 리듬, 화음, 전체 흐름, 속도
import assert from 'node:assert/strict';
import {
  reduceForGuitar, guessRoles, normalizeConvertOptions, rolesForSource, scoreToSource, SCORE_TRACK_ID, GUITAR_CONVERT_DEFAULTS,
} from '../src/lib/guitarReduce.js';
import { sourceToScore } from '../src/lib/midiToScore.js';
import { arrangeForGuitar } from '../src/lib/guitarArrange.js';

const BAR = 192; // 4/4 한 마디 (4분음표 = 48)
const N = (pitch, tick, duration, velocity = 80) => ({ pitch, tick, duration, velocity });
const T = (id, name, notes, extra = {}) => ({ id, name, instrument: name, family: 'piano', channel: id, isDrum: false, notes, ...extra });
const src = (tracks, timeSignatures = [{ tick: 0, num: 4, den: 4 }]) => ({
  title: 't', tempos: [{ tick: 0, bpm: 100 }], timeSignatures, durationTicks: 0, tracks,
});
const pitches = (notes) => notes.map((n) => n.pitch);
const ticks = (notes) => notes.map((n) => n.tick);
const reduce = (s, opts = {}) => reduceForGuitar(s, s.tracks.map((t) => t.id), opts);
const part = (r, name) => r.source.tracks.find((t) => t.name === name).notes;

// 1. 옵션: 기본값, 모르는 값은 기본값, 트랙 id는 그대로
assert.deepEqual(normalizeConvertOptions(null), { ...GUITAR_CONVERT_DEFAULTS });
assert.deepEqual(normalizeConvertOptions({ mode: 'x', chordNotes: 9, bassRhythm: 'beat', melody: 3, bass: '2', rolesFor: 'a' }),
  { ...GUITAR_CONVERT_DEFAULTS, bassRhythm: 'beat', melody: 3, bass: 'auto', rolesFor: 'a' });
assert.equal(GUITAR_CONVERT_DEFAULTS.mode, 'solo');
// 트랙 지정은 고른 그 원곡에서만 (다른 원곡이거나 없는 트랙이면 자동)
const songA = { importedAt: 'A', tracks: [{ id: 1, isDrum: false }, { id: 2, isDrum: true }] };
assert.deepEqual(rolesForSource({ melody: 1, bass: 2, rolesFor: 'A' }, songA), { melody: 1, bass: 'auto' }, 'drum is not a role');
assert.deepEqual(rolesForSource({ melody: 1, bass: 'auto', rolesFor: 'B' }, songA), { melody: 'auto', bass: 'auto' });

// 2. 자동 역할: 이름(보컬·베이스)과 악기 계열. Bassoon은 베이스가 아님, 드럼은 뺌
const named = src([T(1, 'Vocals', []), T(2, 'Guitar', []), T(3, 'Bass', []), T(4, 'Drums', [], { isDrum: true })]);
assert.deepEqual(guessRoles(named, [1, 2, 3, 4]), { melodyId: 1, bassId: 3 });
assert.deepEqual(guessRoles(src([T(1, 'Right Hand', []), T(2, 'Left', [], { family: 'bass' })]), [1, 2]), { melodyId: null, bassId: 2 });
assert.deepEqual(guessRoles(src([T(1, 'Bassoon', [])]), [1]), { melodyId: null, bassId: null });
assert.deepEqual(guessRoles(named, [2]), { melodyId: null, bassId: null }, 'only chosen tracks');

// 3. 멜로디 트랙: 같은 순간(32분음표 안)이면 큰 소리 하나, 같으면 높은 음. 앞 음은 다음 음에서 끊김. 아주 짧은 음은 뺌
let r = reduce(src([T(1, 'Vocals', [
  N(64, 0, 96, 90), N(76, 2, 96, 40),   // 거의 같은 순간: 큰 소리 E4 (배음 E5는 작음)
  N(67, 48, 48, 70),                    // 앞 음(E4, 0~96)을 48에서 끊음
  N(69, 96, 4, 90),                     // 32분음표보다 짧음 → 뺌
  N(71, 144, 24, 60), N(72, 146, 24, 60), // 같은 크기면 높은 음
])]), { chordNotes: 0 });
const mel = part(r, '멜로디');
assert.deepEqual(pitches(mel), [64, 67, 72]);
assert.deepEqual(mel.map((n) => n.duration), [48, 48, 24]);
assert.equal(r.roles.melody, 'Vocals');

// 4. 멜로디 줄기 (멜로디 트랙이 없을 때): 그 순간 가장 높은 음. 높은 멜로디 음이 울리는 동안 아래에서 시작한 음은 멜로디 아님
r = reduce(src([T(1, 'Piano', [
  N(48, 0, 192), N(55, 0, 96), N(72, 0, 96),  // C3 G3 C5 → 멜로디 C5
  N(60, 48, 48),                             // C5가 아직 울림 → 멜로디 아님
  N(74, 96, 48), N(52, 96, 96),              // D5
  N(71, 144, 48),                            // B4 (D5는 끝남)
])]), { chordNotes: 0 });
assert.deepEqual(pitches(part(r, '멜로디')), [72, 74, 71]);
assert.equal(r.roles.melody, '가장 높은 음');
assert.equal(r.roles.bass, '가장 낮은 음');
assert.deepEqual(pitches(part(r, '베이스')), [48], 'C3 held for the whole bar → one bass note');

// 5. 베이스 리듬: 강박(1·3박), 마디 첫 박, 모든 박. 같은 원래 음이 이어지면 늘림
const walking = src([T(1, 'Vocals', [N(76, 0, 2 * BAR)]), T(2, 'Bass', [
  N(36, 0, 48), N(38, 48, 48), N(40, 96, 48), N(41, 144, 48),     // 1마디: 박마다 다른 음
  N(43, BAR + 2, BAR - 2),                                         // 2마디: 한 음을 길게 (조금 늦게 시작)
])]);
r = reduce(walking, { chordNotes: 0 });
assert.deepEqual(part(r, '베이스').map((n) => [n.pitch, n.tick, n.duration]), [[36, 0, 96], [40, 96, 96], [43, BAR, BAR]]);
r = reduce(walking, { chordNotes: 0, bassRhythm: 'bar' });
assert.deepEqual(pitches(part(r, '베이스')), [36, 43]);
r = reduce(walking, { chordNotes: 0, bassRhythm: 'beat' });
assert.deepEqual(pitches(part(r, '베이스')), [36, 38, 40, 41, 43]);
// 3/4 박자의 강박은 첫 박만
r = reduce(src([T(2, 'Bass', [N(36, 0, 48), N(38, 48, 48), N(40, 96, 48)])], [{ tick: 0, num: 3, den: 4 }]), { chordNotes: 0 });
assert.deepEqual(ticks(part(r, '베이스')), [0]);
// 베이스 소리가 겹치면 가장 낮은 음 (드럼이 섞인 높은 잡음은 버림)
r = reduce(src([T(2, 'Bass', [N(45, 0, 96), N(57, 0, 96, 120)])]), { chordNotes: 0 });
assert.deepEqual(pitches(part(r, '베이스')), [45]);

// 6. 화음: 구간마다 많이 울린 음이름. 멜로디·베이스와 같은 음이름은 빼고, 멜로디 아래 가장 가까운 높이
//    재료 C E G B (Cmaj7), 멜로디 C5, 베이스 C3 → E, G를 멜로디 아래로: E4 G4. 같은 화음이면 다시 치지 않고 늘림
const cmaj7 = src([
  T(1, 'Vocals', [N(72, 0, 2 * BAR)]),
  T(2, 'Bass', [N(48, 0, 2 * BAR)]),
  T(3, 'Strings', [60, 64, 67, 71].map((p) => N(p, 0, 2 * BAR))),
]);
r = reduce(cmaj7);
assert.deepEqual(part(r, '화음').map((n) => [n.pitch, n.tick, n.duration]), [[64, 0, 2 * BAR], [67, 0, 2 * BAR]]);
assert.deepEqual(r.stats, { melody: 1, bass: 1, chord: 2, original: 6 });
r = reduce(cmaj7, { chordNotes: 3 });
assert.deepEqual(pitches(part(r, '화음')), [64, 67, 71]);
r = reduce(cmaj7, { chordNotes: 0 });
assert.equal(part(r, '화음').length, 0);
// 화음이 바뀌면 다시 침 (반 마디 간격): 앞 반은 C E G, 뒤 반은 F A C
const change = src([
  T(1, 'Vocals', [N(79, 0, BAR)]),
  T(3, 'Keys', [N(60, 0, 96), N(64, 0, 96), N(67, 0, 96), N(65, 96, 96), N(69, 96, 96), N(72, 96, 96)]),
]);
r = reduce(change, { chordNotes: 2 });
const ch = part(r, '화음');
assert.deepEqual([...new Set(ticks(ch))], [0, 96], 'chord re-struck at the half bar');
assert.ok(ch.every((n) => n.pitch < 79), 'below the melody');
// 박 간격이면 구간이 넷: 같은 화음이 이어지면 늘려서 두 번만 침
r = reduce(change, { chordNotes: 2, chordSpan: 'beat' });
assert.deepEqual([...new Set(ticks(part(r, '화음')))], [0, 96]);

// 7. 트랙 지정: 멜로디를 'Strings'로 지정하면 그 트랙에서 (체크 안 한 트랙이어도)
r = reduceForGuitar(cmaj7, [1, 2], { melody: 3, chordNotes: 0 });
assert.equal(r.roles.melody, 'Strings');
assert.equal(part(r, '멜로디').length, 1);

// 8. 전체 흐름: 여러 트랙 → 덜어내기 → 격자 → 1단계 편곡. 한 비트 최대 4음, 멜로디는 한 줄
const busy = [];
for (let m = 0; m < 8; m++) {
  const t0 = m * BAR;
  for (let k = 0; k < 16; k++) busy.push(N(72 + (k % 5), t0 + k * 12, 12, 90));        // 16분음표 멜로디
  for (let k = 0; k < 8; k++) busy.push(...[48, 52, 55, 60, 64].map((p) => N(p, t0 + k * 24, 24, 60))); // 8분 화음 반복
}
const song = src([T(1, 'Vocals', busy.filter((n) => n.pitch >= 72)), T(2, 'Bass', busy.filter((n) => n.pitch === 48).map((n) => ({ ...n, pitch: 36 }))),
  T(3, 'Other', busy.filter((n) => n.pitch < 72))]);
r = reduce(song);
assert.equal(part(r, '멜로디').length, 8 * 16, 'melody rhythm kept');
assert.equal(part(r, '베이스').length, 8 * 2, 'bass on beats 1 and 3');
assert.ok(r.stats.chord <= 8 * 2 * 2, `chords ${r.stats.chord}`);
const score = sourceToScore(r.source, { trackIds: [1, 2, 3], grid: 16, instrument: 'guitar' });
const arranged = arrangeForGuitar(score.measures);
const beats = arranged.measures.flatMap((m) => m.beats);
assert.ok(beats.every((b) => b.notes.length <= 4 && b.notes.every((n) => n.string)), 'playable');
assert.ok(r.stats.melody + r.stats.bass + r.stats.chord < r.stats.original / 2, `reduced: ${JSON.stringify(r.stats)}`);

// 8-1. 편집기 악보 → 원곡 모양 (원곡 MIDI 없이 솔로 편곡): 붙임줄은 한 음, sustain은 길이, 뮤트는 뺌, 박자 바뀜도 옮김
const scoreMeasures = [
  { id: 1, timeSig: { num: 4, den: 4 }, beats: [
    { time: 0, duration: 48, notes: [{ pitch: 48, sustain: 192 }, { pitch: 72 }] },
    { time: 48, duration: 48, notes: [{ string: 6, mute: true }, { pitch: 74 }] },
    { time: 144, duration: 48, tieId: 't1', notes: [{ pitch: 76 }] },
  ] },
  { id: 2, timeSig: { num: 3, den: 4 }, beats: [
    { time: 0, duration: 96, tieId: 't1', notes: [{ pitch: 76 }] },
    { time: 96, duration: 48, notes: [{ pitch: 43 }, { pitch: 79 }] },
  ] },
];
const fromScore = scoreToSource(scoreMeasures, 90);
assert.deepEqual(fromScore.tempos, [{ tick: 0, bpm: 90 }]);
assert.deepEqual(fromScore.timeSignatures, [{ tick: 0, num: 4, den: 4 }, { tick: BAR, num: 3, den: 4 }]);
assert.deepEqual(fromScore.tracks[0].notes.map((n) => [n.pitch, n.tick, n.duration]),
  [[48, 0, 192], [72, 0, 48], [74, 48, 48], [76, 144, 144], [43, BAR + 96, 48], [79, BAR + 96, 48]]);
// 그대로 솔로 편곡 → 격자 → 1단계: 멜로디 C5 D5 E5(붙임줄 하나) G5.
// 베이스는 1마디 C3 하나 (길게 눌러 3박까지 이어짐. 2마디는 3/4라 첫 박만 보는데 G2는 셋째 박에 시작해 베이스 박이 아님)
r = reduceForGuitar(fromScore, [SCORE_TRACK_ID], { chordNotes: 0 });
assert.deepEqual(pitches(part(r, '멜로디')), [72, 74, 76, 79]);
assert.deepEqual(part(r, '베이스').map((n) => [n.pitch, n.tick, n.duration]), [[48, 0, BAR]]);
assert.equal(r.roles.melody, '가장 높은 음');
const soloScore = arrangeForGuitar(sourceToScore(r.source, { trackIds: [1, 2, 3], grid: 32, instrument: 'guitar' }).measures).measures;
assert.deepEqual(soloScore.map((m) => m.timeSig), [{ num: 4, den: 4 }, { num: 3, den: 4 }], 'time signatures kept');
assert.ok(soloScore.every((m) => m.beats.every((b) => b.notes.every((n) => n.string))), 'all placed');

// 9. 속도: 200마디, 마디마다 48음
const big = [];
for (let m = 0; m < 200; m++) for (let k = 0; k < 16; k++) big.push(N(60 + (k % 12), m * BAR + k * 12, 24), N(40 + (k % 7), m * BAR + k * 12, 12), N(72 + (k % 4), m * BAR + k * 12, 12));
const t0 = Date.now();
r = reduce(src([T(1, 'Piano', big)]));
const ms = Date.now() - t0;
assert.ok(ms < 3000, `200 measures took ${ms}ms`);

console.log(`reduce: all tests passed (200마디 ${ms}ms)`);
