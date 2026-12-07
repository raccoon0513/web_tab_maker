// 실행: npm test (tests/README.md 참고)
// 구간 편집 (scoreEdit.js): 시간표로 펼치기·다시 나누기, 지우기(자리 유지 / 당기기), 자리 만들기, 붙임줄 묶음
import assert from 'node:assert/strict';
import { flatten, layout, clearRange, deleteRange, insertSpace, beatSpanAt, nextBeatAfter, tieStartAt, copyRange, pasteAt, duplicateRange, addNoteAt } from '../src/lib/scoreEdit.js';
import { makeMeasure } from '../src/lib/scoreModel.js';

const M = (beats, sig = { num: 4, den: 4 }) => ({ ...makeMeasure(1, sig), beats });
const n = (pitch) => ({ pitch });
// 마디마다 [시간, 길이, 음높이들, 붙임줄 있음]
const shape = (measures) => measures.map((m) => m.beats.map((b) => [b.time, b.duration, b.notes.map((x) => x.pitch).join('+'), b.tieId ? 'T' : '']));

// --- 펼치기 → 다시 나누기: 그대로 ---
const song = [
  M([{ time: 0, duration: 48, notes: [n(60)] }, { time: 48, duration: 48, notes: [n(62)] }, { time: 144, duration: 48, notes: [n(64)], tieId: 'a' }]),
  M([{ time: 0, duration: 96, notes: [n(64)], tieId: 'a' }, { time: 96, duration: 48, notes: [n(65)] }]),
];
assert.deepEqual(shape(layout(song, flatten(song))), shape(song));
assert.deepEqual(flatten(song).map((it) => it.abs), [0, 48, 144, 192, 288]);

// 마디 경계를 걸치는 비트는 잘라서 붙임줄
let out = layout([M([])], [{ abs: 144, beat: { time: 0, duration: 96, notes: [n(67)] } }]);
assert.deepEqual(shape(out), [[[144, 48, '67', 'T']], [[0, 48, '67', 'T']]]);
assert.equal(out[0].beats[0].tieId, out[1].beats[0].tieId);
// 박자표가 다른 마디도 그 박자로 (3/4 다음 마디 시작은 144)
out = layout([M([], { num: 3, den: 4 }), M([])], [{ abs: 120, beat: { time: 0, duration: 48, notes: [n(60)] } }]);
assert.deepEqual(shape(out), [[[120, 24, '60', 'T']], [[0, 24, '60', 'T']]]);

// --- Backspace (자리 유지) ---
// 1박(48~96)만: 62가 사라지고 나머지 위치 그대로
assert.deepEqual(shape(clearRange(song, 48, 96)), [[[0, 48, '60', ''], [144, 48, '64', 'T']], [[0, 96, '64', 'T'], [96, 48, '65', '']]]);
// 붙임줄 첫 조각을 지우면 묶음 전체
assert.deepEqual(shape(clearRange(song, 144, 145)), [[[0, 48, '60', ''], [48, 48, '62', '']], [[96, 48, '65', '']]]);
// 뒤 조각만 지우면 앞 조각은 붙임줄이 풀린 따로 음
assert.deepEqual(shape(clearRange(song, 192, 240)), [[[0, 48, '60', ''], [48, 48, '62', ''], [144, 48, '64', '']], [[96, 48, '65', '']]]);
assert.equal(tieStartAt(song, 192), 144, 'continuation → chain head');
assert.equal(tieStartAt(song, 48), 48);

// --- Delete (당기기) ---
// 48~96을 지우면 뒤 음이 48씩 앞으로: 붙임줄 음(144~288)은 96~240 → 다음 마디로 넘어가는 부분은 다시 잘림
let d = deleteRange(song, 48, 96);
assert.deepEqual(flatten(d).map((it) => [it.abs, it.beat.notes[0].pitch]), [[0, 60], [96, 64], [144, 64], [192, 64], [240, 65]]);
assert.equal(new Set(flatten(d).filter((it) => it.beat.notes[0].pitch === 64).map((it) => it.beat.tieId)).size, 1, 'still one tied note');
assert.equal(d.length, 2, 'measures kept');
// 길게 울리던 음이 지운 구간 안까지 오면 구간 앞에서 끊김
d = deleteRange([M([{ time: 0, duration: 96, notes: [{ pitch: 60, sustain: 144 }] }, { time: 144, duration: 48, notes: [n(62)] }])], 48, 96);
assert.deepEqual(shape(d), [[[0, 48, '60', ''], [96, 48, '62', '']]]);
assert.equal(d[0].beats[0].notes[0].sustain, undefined);
// 마디를 넘어 당겨짐: 2마디 첫 음이 1마디 끝으로
d = deleteRange([M([{ time: 0, duration: 48, notes: [n(60)] }]), M([{ time: 0, duration: 48, notes: [n(72)] }])], 0, 48);
assert.deepEqual(shape(d), [[[144, 48, '72', '']], []]);

// --- 자리 만들기 (Ctrl+D 준비) ---
const ins = insertSpace(song, 48, 48);
assert.deepEqual(flatten(ins).map((it) => it.abs), [0, 96, 192, 240, 336]);

// --- 커서 자리 길이, 다음 음 ---
assert.equal(beatSpanAt(song, 144), 144, 'tie chain 48 + 96');
assert.equal(beatSpanAt(song, 0), 48);
assert.equal(beatSpanAt(song, 96), 0, 'empty');
assert.equal(nextBeatAfter(song, 96), 144);
assert.equal(nextBeatAfter(song, 300), Infinity);

// 원본은 그대로
assert.deepEqual(flatten(song).map((it) => it.abs), [0, 48, 144, 192, 288]);
console.log('scoreEdit: range tests passed');
// --- 복사·붙여넣기 ---
const clip = copyRange(song, 0, 96);   // C4, D4 (2박)
assert.equal(clip.length, 96);
assert.deepEqual(clip.items.map((it) => [it.offset, it.beat.notes[0].pitch]), [[0, 60], [48, 62]]);
// 빈 곳에 붙이기: 2마디 3박(192 + 96)부터
let pasted = pasteAt(song, 288, clip, { isPiano: true });
assert.deepEqual(flatten(pasted).filter((it) => it.abs >= 288).map((it) => [it.abs, it.beat.notes.map((x) => x.pitch).join('+')]), [[288, '65+60'], [336, '62']]);
// 피아노: 같은 순간 기존 비트와 합침, 같은 높이는 하나만
pasted = pasteAt(song, 0, copyRange(song, 0, 48), { isPiano: true });
assert.deepEqual(flatten(pasted)[0].beat.notes, [{ pitch: 60 }]);
// 기타: 같은 줄의 기존 음은 붙여넣는 음으로 바뀜, 다른 줄이면 함께
const gtr = [M([{ time: 0, duration: 48, notes: [{ pitch: 64, string: 1 }, { pitch: 59, string: 2 }] }])];
const gclip = { length: 48, items: [{ offset: 0, beat: { time: 0, duration: 48, notes: [{ pitch: 65, string: 1 }, { pitch: 55, string: 3 }] } }] };
pasted = pasteAt(gtr, 0, gclip, { isPiano: false });
assert.deepEqual(pasted[0].beats[0].notes.map((x) => `${x.pitch}@${x.string}`).sort(), ['55@3', '59@2', '65@1']);
// 줄 없는 음을 기타에 붙이면 빈 줄 중 가장 낮은 프렛
pasted = pasteAt(gtr, 0, { length: 48, items: [{ offset: 0, beat: { time: 0, duration: 48, notes: [{ pitch: 60 }] } }] }, { isPiano: false });
assert.deepEqual(pasted[0].beats[0].notes.find((x) => x.pitch === 60).string, 3, 'C4 → 3번 줄 5프렛 (1, 2번 줄은 차 있음)');
// 기존 비트보다 긴 음은 그 음만 길게 (sustain), 비트 길이는 그대로
pasted = pasteAt(gtr, 0, { length: 96, items: [{ offset: 0, beat: { time: 0, duration: 96, notes: [{ pitch: 50, string: 4 }] } }] }, { isPiano: false });
assert.equal(pasted[0].beats[0].duration, 48);
assert.equal(pasted[0].beats[0].notes.find((x) => x.pitch === 50).sustain, 96);
// 붙임줄 묶음은 새 이름으로 (원래 묶음과 섞이지 않음)
pasted = pasteAt(song, 384, copyRange(song, 144, 288), { isPiano: true });
const ties = new Set(flatten(pasted).filter((it) => it.beat.notes[0].pitch === 64).map((it) => it.beat.tieId));
assert.equal(ties.size, 2, 'original + pasted chain');

// --- 복제 (Ctrl+D): 구간 바로 뒤에 같은 길이만큼 밀고 붙임 ---
const dup = duplicateRange(song, 0, 96, { isPiano: true });
assert.deepEqual(flatten(dup).map((it) => [it.abs, it.beat.notes[0].pitch]),
  [[0, 60], [48, 62], [96, 60], [144, 62], [240, 64], [288, 64], [384, 65]]);

// --- 음 하나 넣기 (마이크 녹음, addNoteAt) ---
{
  // 빈 곳: 새 비트, 기타는 빈 줄 중 가장 낮은 프렛 (A3 = 3번 줄 2프렛)
  const one = addNoteAt([M([])], 48, 96, 57, {});
  assert.deepEqual(shape(one), [[[48, 96, '57', '']]]);
  assert.equal(one[0].beats[0].notes[0].string, 3, 'A3 = 3번 줄 2프렛');
  // 마디를 넘으면 붙임줄, 마디가 모자라면 늘림
  assert.deepEqual(shape(addNoteAt([M([])], 144, 96, 60, { isPiano: true })), [[[144, 48, '60', 'T']], [[0, 48, '60', 'T']]]);
  // 같은 순간 비트가 있으면 더함 (비트 길이 그대로, 더 긴 음은 sustain), 피아노는 같은 높이 하나
  const base = [M([{ time: 0, duration: 48, notes: [n(48)] }])];
  const merged = addNoteAt(base, 0, 96, 60, { isPiano: true });
  assert.deepEqual(shape(merged), [[[0, 48, '48+60', '']]]);
  assert.equal(merged[0].beats[0].notes[1].sustain, 96);
  assert.deepEqual(shape(addNoteAt(base, 0, 48, 48, { isPiano: true })), [[[0, 48, '48', '']]]);
}
console.log('scoreEdit copy/paste: all tests passed');

