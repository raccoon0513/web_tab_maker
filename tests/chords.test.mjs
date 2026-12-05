// 실행: npm test (tests/README.md 참고)
// 코드 기호: 이름 읽기·쓰기, 구성음, 반음 옮기기, 악보 안의 자리, 저장 형식(version 4)
import assert from 'node:assert/strict';
import * as C from '../src/lib/chords.js';
import * as M from '../src/lib/scoreModel.js';
import { sourceToScore } from '../src/lib/midiToScore.js';
import { scoreToSource } from '../src/lib/guitarReduce.js';

const p = C.parseChordName;

// --- 이름 읽기 (검색칸, MIDI 글자) ---
assert.deepEqual(p('GM7'), { root: 'G', quality: 'M7' });
assert.deepEqual(p('Gmaj7'), { root: 'G', quality: 'M7' });
assert.deepEqual(p('G△7'), { root: 'G', quality: 'M7' });
assert.deepEqual(p('gm7'), { root: 'G', quality: 'm7' });       // 소문자 근음
assert.deepEqual(p('Bb7'), { root: 'Bb', quality: '7' });
assert.deepEqual(p('bb7'), { root: 'Bb', quality: '7' });
assert.deepEqual(p('C#m'), { root: 'C#', quality: 'm' });
assert.deepEqual(p('D#m'), { root: 'D#', quality: 'm' });      // 친 표기 그대로
assert.deepEqual(p('Ebm'), { root: 'Eb', quality: 'm' });
assert.deepEqual(p('C/E'), { root: 'C', quality: 'maj', bass: 'E' });
assert.deepEqual(p('c/e'), { root: 'C', quality: 'maj', bass: 'E' });
assert.deepEqual(p('Am7/G'), { root: 'A', quality: 'm7', bass: 'G' });
assert.deepEqual(p('C/C'), { root: 'C', quality: 'maj' });     // 베이스가 근음이면 슬래시 없음
assert.deepEqual(p('C6/9'), { root: 'C', quality: '69' });     // /9는 베이스가 아님
assert.deepEqual(p('C6/9/E'), { root: 'C', quality: '69', bass: 'E' });
assert.deepEqual(p('Cm7(b5)'), { root: 'C', quality: 'm7b5' });
assert.deepEqual(p('Cm7b5'), { root: 'C', quality: 'm7b5' });
assert.deepEqual(p('Cø'), { root: 'C', quality: 'm7b5' });
assert.deepEqual(p('CmM7'), { root: 'C', quality: 'mM7' });
assert.deepEqual(p('Cm(maj7)'), { root: 'C', quality: 'mM7' });
assert.deepEqual(p('CMAJ7'), { root: 'C', quality: 'M7' });    // 낱말은 대소문자 무관
assert.deepEqual(p('C7(#9)'), { root: 'C', quality: '7s9' });
assert.deepEqual(p('C7♭9'), { root: 'C', quality: '7b9' });
assert.deepEqual(p(' F '), { root: 'F', quality: 'maj' });
assert.deepEqual(p('N.C.'), { quality: 'NC' });
assert.deepEqual(p('nc'), { quality: 'NC' });
for (const bad of ['', 'H7', 'Cxyz', 'Verse', 'Intro', 'C/H', '7', 'm7', null, 3]) assert.equal(p(bad), null, String(bad));

// 모든 종류: 쓴 이름을 다시 읽으면 같은 코드
C.QUALITIES.forEach((q) => {
  const chord = q.id === C.NC ? { quality: C.NC } : { root: 'Eb', quality: q.id };
  assert.deepEqual(p(C.chordName(chord)), chord, q.id);
});
assert.equal(C.chordName({ root: 'G', quality: 'M7' }), 'GM7');
assert.equal(C.chordName({ root: 'C', quality: 'm7b5' }), 'Cm7(b5)');
assert.equal(C.chordName({ root: 'C', quality: 'maj', bass: 'E' }), 'C/E');
assert.equal(C.chordName({ quality: 'NC' }), 'N.C.');
assert.equal(C.QUALITIES.findIndex((q) => q.id === '69'), 17, '3화음 ~ 더한 음 = 18가지가 앞쪽');

// --- 구성음 ---
assert.deepEqual(C.chordPitches({ root: 'C', quality: 'maj' }, 48), [48, 52, 55]);
assert.deepEqual(C.chordPitches({ root: 'A', quality: 'm7' }, 57), [57, 60, 64, 67]);
assert.deepEqual(C.chordPitches({ root: 'C', quality: 'maj', bass: 'E' }, 48), [40, 48, 52, 55]);
assert.deepEqual(C.chordPitches({ root: 'G', quality: 'maj', bass: 'B' }, 55), [47, 55, 59, 62]);
assert.deepEqual(C.chordPitches({ quality: 'NC' }, 48), []);
assert.equal(C.pitchClassOf('B#'), 0);
assert.equal(C.pitchClassOf('Cb'), 11);

// --- 반음 옮기기 ---
assert.equal(C.transposeName('G', 1), 'G#');
assert.equal(C.transposeName('G', -1), 'Gb');
assert.equal(C.transposeName('Bb', 1), 'B');
assert.equal(C.transposeName('Eb', -1), 'D');
assert.equal(C.transposeName('Eb', 2), 'F');
assert.equal(C.transposeName('C#', 2), 'D#');
assert.equal(C.transposeName('B', 1), 'C');
assert.deepEqual(C.transposeChord({ root: 'C', quality: 'maj', bass: 'E' }, 2), { root: 'D', quality: 'maj', bass: 'F#' });
assert.deepEqual(C.transposeChord({ quality: 'NC' }, 2), { quality: 'NC' });

// --- 악보 안의 자리 ---
const ts34 = { num: 3, den: 4 };
let score = [M.makeMeasure(1), M.makeMeasure(2, ts34)];
score = C.setChordAt(score, 0, 96, { root: 'G', quality: '7' });
score = C.setChordAt(score, 0, 0, { root: 'C', quality: 'maj' });
assert.deepEqual(score[0].chords.map((c) => c.time), [0, 96], '시간순');
score = C.setChordAt(score, 0, 0, { root: 'A', quality: 'm' });
assert.equal(score[0].chords.length, 2, '같은 자리는 바뀜');
assert.equal(C.chordName(C.chordAt(score, 0, 0)), 'Am');
assert.equal(C.chordAt(score, 0, 48), null);
score = C.setChordAt(score, 3, 48, { root: 'D', quality: 'm' });   // 악보 끝 너머: 마디를 늘림
assert.equal(score.length, 4);
assert.deepEqual(score[3].timeSig, ts34);
assert.deepEqual(C.flattenChords(score).map((it) => [it.abs, C.chordName(it.chord)]), [[0, 'Am'], [96, 'G7'], [192 + 144 * 2 + 48, 'Dm']]);
score = C.setChordAt(score, 0, 96, null);
assert.deepEqual(score[0].chords.map((c) => c.time), [0]);
score = C.setChordAt(score, 0, 0, null);
assert.equal('chords' in score[0], false, '비면 필드 없음');
assert.equal(C.hasChords(score), true);
assert.equal(C.hasChords([M.makeMeasure(1)]), false);
// layoutChords: 절대 위치 → 마디
const laid = C.layoutChords([M.makeMeasure(1), M.makeMeasure(2, ts34)], [{ abs: 200, chord: { root: 'E', quality: 'm' } }, { abs: 0, chord: { root: 'C', quality: 'maj' } }]);
assert.deepEqual(laid[0].chords, [{ root: 'C', quality: 'maj', time: 0 }]);
assert.deepEqual(laid[1].chords, [{ root: 'E', quality: 'm', time: 8 }]);

// --- 구간 편집과 같이 ("코드 같이") ---
const E = await import('../src/lib/scoreEdit.js');
const q = (t) => ({ time: t, duration: 48, notes: [{ pitch: 60, string: 2 }] });
const two = [
  { ...M.makeMeasure(1), beats: [0, 48, 96, 144].map(q), chords: [{ time: 0, root: 'C', quality: 'maj' }, { time: 96, root: 'F', quality: 'maj' }] },
  { ...M.makeMeasure(2), beats: [0, 48].map(q), chords: [{ time: 0, root: 'G', quality: '7' }] },
];
const names = (sc) => C.flattenChords(sc).map((it) => [it.abs, C.chordName(it.chord)]);
// Delete [96, 192): F는 지우고 G7은 96으로
let r = C.followDelete(two, E.deleteRange(two, 96, 192), 96, 192);
assert.deepEqual(names(r.score), [[0, 'C'], [96, 'G7']]);
assert.deepEqual([r.removed, r.moved], [1, 1]);
assert.deepEqual(names(E.deleteRange(two, 96, 192)), [[0, 'C'], [96, 'F'], [192, 'G7']], '음 편집만으로는 기호 그대로 (꺼짐)');
// Ctrl+D [0, 96): C를 96에 복제, F와 G7은 96만큼 뒤로 (마디가 모자라면 늘림)
r = C.followDuplicate(two, E.duplicateRange(two, 0, 96), 0, 96);
assert.deepEqual(names(r.score), [[0, 'C'], [96, 'C'], [192, 'F'], [288, 'G7']]);
assert.deepEqual([r.copied, r.moved], [1, 2]);
const longer = C.followDuplicate(two, two, 96, 288).score;
assert.equal(longer.length, 3, '뒤로 밀린 기호 자리까지 마디를 늘림');
assert.deepEqual(names(longer), [[0, 'C'], [96, 'F'], [192, 'G7'], [288, 'F'], [384, 'G7']]);
// 복사·붙여넣기: 같은 자리는 붙인 것으로
const clipChords = C.copyChords(two, 0, 192);
assert.deepEqual(clipChords.map((c) => [c.offset, C.chordName(c.chord)]), [[0, 'C'], [96, 'F']]);
assert.deepEqual(names(C.pasteChords(two, 192, clipChords)), [[0, 'C'], [96, 'F'], [192, 'C'], [288, 'F']]);
assert.equal(C.pasteChords(two, 0, []), two, '붙일 기호가 없으면 그대로');

// --- 메이저·마이너를 여러 표기로 (검색칸): DMaj = D = DM, min7 = m7 ---
for (const t of ['D', 'DM', 'Dmaj', 'DMaj', 'DMAJ', 'Dmajor']) assert.deepEqual(p(t), { root: 'D', quality: 'maj' }, t);
for (const t of ['Dm', 'Dmin', 'DMin', 'Dminor', 'D-']) assert.deepEqual(p(t), { root: 'D', quality: 'm' }, t);
for (const t of ['Dm7', 'Dmin7', 'DMin7', 'D-7']) assert.deepEqual(p(t), { root: 'D', quality: 'm7' }, t);
// 종류만 치면 종류 열을 거름: M = 메이저도, maj·min 낱말, 종류 열 글자(maj, min)
const ids = (t) => C.qualitiesMatching(t).map((q) => q.id);
assert.deepEqual(ids('M'), ['maj', 'M7', 'M9']);
assert.deepEqual(ids('maj'), ['maj', '6', 'M7', 'M9']);
assert.ok(ids('Maj').includes('maj'));
assert.deepEqual(ids('min').slice(0, 3), ['m', 'm6', 'm7']);
assert.ok(ids('min7').includes('m7') && !ids('min7').includes('m'));
assert.deepEqual(ids('m').slice(0, 2), ['m', 'm6']);
assert.equal(C.qualityOf('maj').label, 'maj');
assert.equal(C.qualityOf('m').label, 'min');
assert.equal(C.chordName({ root: 'C', quality: 'm' }), 'Cm', '악보 기호는 그대로');

// --- 음에서 코드 알아보기 (코드 모드의 열 클릭) ---
const rec = (...ps) => C.chordName(C.recognizeChord(ps));
assert.equal(rec(48, 52, 55, 60, 64), 'C', '개방 C (겹친 음)');
assert.equal(rec(47, 50, 55, 59, 67), 'G/B', '전위 = 슬래시');
assert.equal(rec(45, 52, 57, 60, 64), 'Am');
assert.equal(rec(48, 52, 55, 57), 'C6', 'C E G A, 베이스 C');
assert.equal(rec(45, 48, 52, 55), 'Am7', '같은 음, 베이스 A');
assert.equal(rec(43, 47, 50, 53), 'G7');
assert.equal(rec(48, 52, 55, 59), 'CM7');
assert.equal(rec(48, 52, 55, 58, 62), 'C9');
assert.equal(rec(48, 52, 55, 62), 'Cadd9');
assert.equal(rec(48, 52), 'C', '완전5도는 없어도 됨');
assert.equal(rec(50, 60, 64, 67), 'Cadd9/D', 'D는 9도라 add9의 전위로');
assert.equal(rec(41, 60, 64, 67), 'C/F', '구성음이 아닌 베이스');
assert.equal(rec(51, 55, 58), 'Eb', '근음 이름은 기본 표기');
assert.equal(rec(52, 56, 59), 'E');
assert.equal(rec(47, 50, 53, 56), 'Bdim7');
assert.equal(rec(48, 55), '', 'C G: 3음이 없으면 알아볼 수 없음');
assert.equal(C.recognizeChord([60]), null, '한 음');
assert.equal(C.recognizeChord([60, 72]), null, '옥타브');
assert.equal(C.recognizeChord([]), null);

// --- 저장 형식 ---
const v3 = M.loadScoreData({ version: 3, bpm: 100, measures: [{ id: 1, timeSig: { num: 4, den: 4 }, beats: [] }] });
assert.equal('chords' in v3.measures[0], false, 'v3은 코드 없음');
const v4 = M.loadScoreData({ version: 4, bpm: 100, measures: [{ id: 1, timeSig: { num: 4, den: 4 }, beats: [], chords: [
  { time: 96, root: 'G', quality: '7' }, { time: 0, root: 'C', quality: 'maj', bass: 'E' },
  { time: 48, root: 'H', quality: 'maj' }, { time: 60, root: 'C', quality: 'zzz' }, { time: -1, root: 'C', quality: 'm' },
  { time: 144, quality: 'NC' }, 'junk',
] }] });
assert.deepEqual(v4.measures[0].chords.map(C.chordName), ['C/E', 'G7', 'N.C.'], '못 쓰는 것은 버림');
assert.equal(M.serializeScore(v4.measures, 100).version, 4);
assert.equal(M.loadScoreData({ version: 5, measures: [] }), null, '더 새 버전은 못 읽음');

// --- 원곡의 코드 → 악보 (격자에 맞춤), 악보 → 원곡 모양 ---
const source = {
  tempos: [{ tick: 0, bpm: 100 }], timeSignatures: [{ tick: 0, num: 4, den: 4 }],
  tracks: [{ id: 1, name: 'p', notes: [{ pitch: 60, tick: 0, duration: 48, velocity: 80 }] }],
  chords: [{ tick: 1, root: 'C', quality: 'maj' }, { tick: 197, root: 'F', quality: 'M7' }, { tick: 400, root: 'Q', quality: 'maj' }],
};
const fromSource = sourceToScore(source, { trackIds: [1], grid: 16, instrument: 'piano' });
assert.equal(fromSource.measures.length, 2, '코드가 있는 마디까지');
assert.deepEqual(C.flattenChords(fromSource.measures).map((it) => [it.abs, C.chordName(it.chord)]), [[0, 'C'], [192, 'FM7']], '16분 격자 (12틱)');
const back = scoreToSource(fromSource.measures, 100);
assert.deepEqual(back.chords, [{ tick: 0, root: 'C', quality: 'maj' }, { tick: 192, root: 'F', quality: 'M7' }]);

console.log('chords: all tests passed');
