// 실행: npm test (tests/README.md 참고)
// 기타 편곡 1단계 (guitarArrange.js + stringPlacement.js 편곡 모드):
// 음역 맞추기, 한 비트 최대 음 수, 넓은 손 모양 정리, 역할(멜로디·베이스·가운데)에 따른 빼기, 붙임줄, 다시 정리, 속도
import assert from 'node:assert/strict';
import { arrangeForGuitar, foldRange, HIGHEST_PITCH } from '../src/lib/guitarArrange.js';
import { assignStrings, ARRANGE_COST } from '../src/lib/stringPlacement.js';
import { STANDARD_TUNING as T, LOWEST_PITCH } from '../src/lib/guitar.js';

const M = (beats, timeSig = { num: 4, den: 4 }) => ({ id: 1, timeSig, beats });
const beat = (time, notes, extra = {}) => ({ time, duration: 48, notes, ...extra });
const P = (...pitches) => pitches.map((p) => ({ pitch: p }));
const pitchesOf = (b) => b.notes.filter((n) => !n.mute).map((n) => n.pitch).sort((a, c) => a - c);
const allBeats = (measures) => measures.flatMap((m) => m.beats);
const width = (b) => {
  const f = b.notes.filter((n) => n.string && !n.mute).map((n) => n.pitch - T[n.string]).filter((x) => x > 0);
  return f.length ? Math.max(...f) - Math.min(...f) : 0;
};

assert.equal(LOWEST_PITCH, 40);
assert.equal(HIGHEST_PITCH, 88);

// 1. 음역 맞추기: E2 아래는 올리고(필요하면 여러 옥타브), E6 위는 내림. 원래 높이는 from, 줄 정보는 지움
let f = foldRange([M([beat(0, [{ pitch: 36, string: 6 }, { pitch: 64 }]), beat(48, P(91)), beat(96, P(12)), beat(144, P(40, 88))])]);
const [b0, b1, b2, b3] = f.measures[0].beats;
assert.deepEqual(b0.notes.map((n) => [n.pitch, n.from, n.string]), [[48, 36, undefined], [64, undefined, undefined]]);
assert.deepEqual(b1.notes.map((n) => [n.pitch, n.from]), [[79, 91]]);
assert.deepEqual(b2.notes.map((n) => [n.pitch, n.from]), [[48, 12]]);
assert.deepEqual(pitchesOf(b3), [40, 88], 'edges stay');
assert.equal(f.moved, 3);
assert.equal(f.merged, 0);
// 옮겼더니 같은 비트의 다른 음과 같아지면 하나로 (옮긴 쪽을 뺌)
f = foldRange([M([beat(0, P(36, 48, 64))])]);
assert.deepEqual(pitchesOf(f.measures[0].beats[0]), [48, 64]);
assert.equal(f.measures[0].beats[0].notes[0].from, undefined, 'the original 48 stays, not the moved one');
assert.equal(f.merged, 1);
// 원본은 그대로
const original = [M([beat(0, P(30))])];
foldRange(original);
assert.equal(original[0].beats[0].notes[0].pitch, 30);

// 2. 한 비트 최대 4음: C 화음 6음 → 4음. 멜로디(가장 높은 음)와 베이스(가장 낮은 음)는 남고, 음이름 C·E·G는 모두 남음
let r = arrangeForGuitar([M([beat(0, P(48, 52, 55, 60, 64, 67))])]);
let kept = pitchesOf(r.measures[0].beats[0]);
assert.equal(kept.length, 4, `kept ${kept}`);
assert.ok(kept.includes(48) && kept.includes(67), `bass and melody kept: ${kept}`);
assert.deepEqual([...new Set(kept.map((p) => p % 12))].sort((a, c) => a - c), [0, 4, 7], `all chord tones kept: ${kept}`);
assert.equal(r.dropped, 2);
assert.ok(r.measures[0].beats[0].notes.every((n) => n.string), 'every kept note has a string');
// 최대 음 수는 바꿀 수 있음
r = arrangeForGuitar([M([beat(0, P(48, 52, 55, 60, 64, 67))])], { maxNotes: 3 });
assert.equal(pitchesOf(r.measures[0].beats[0]).length, 3);

// 3. 넓은 손 모양: C3 + E4 + B5는 그대로 잡으면 손 폭이 11 이상 → 베이스 C3을 C4로 올려 셋 다 침 (빼지 않음)
r = arrangeForGuitar([M([beat(0, P(48, 64, 83))])]);
kept = pitchesOf(r.measures[0].beats[0]);
assert.deepEqual(kept, [60, 64, 83]);
assert.deepEqual([r.moved, r.dropped], [1, 0]);
assert.ok(width(r.measures[0].beats[0]) <= 4, `width ${width(r.measures[0].beats[0])}`);
// 가운데 음이 멜로디와 너무 멀면 가운데 음을 뺌. 멜로디는 남고, 개방현 베이스도 그대로
//   E2 + D#4 + E6: E6(1번 줄 24프렛)와 D#4는 어느 줄에 놓아도 손 폭 4 안에 못 잡음 → D#4를 뺌
r = arrangeForGuitar([M([beat(0, P(40, 63, 88))])]);
assert.deepEqual(pitchesOf(r.measures[0].beats[0]), [40, 88]);
assert.deepEqual([r.moved, r.dropped], [0, 1]);
// 보통 배치(편곡 아님)는 음을 빼지 않아 넓은 손 모양이 그대로 남음 (비교)
const plain = assignStrings([M([beat(0, P(48, 64, 83))])]);
assert.equal(plain.dropped, 0);
assert.ok(width(plain.measures[0].beats[0]) >= 5, 'plain placement keeps the wide shape');

// 4. 손가락 4개: 개방현 없이 서로 다른 프렛 5곳을 누르는 모양은 하나를 뺌
//    (G#2 C#3 F#3 B3 D#4 = 6:4 5:4 4:4 3:4 2:4는 4프렛 바레라 괜찮음 → 그대로)
r = arrangeForGuitar([M([beat(0, P(44, 49, 54, 59, 63))])], { maxNotes: 6 });
assert.equal(pitchesOf(r.measures[0].beats[0]).length, 5, 'barre shape is fine');

// 4-1. 멜로디가 높고 베이스가 낮아 손이 안 닿으면 베이스를 빼지 않고 한 옥타브 올림
//      G2 + E5: G2(6번 줄 3프렛)와 E5(1번 줄 12프렛)는 폭 9 → G3로 올려(개방 3번 줄 등) 둘 다 침
r = arrangeForGuitar([M([beat(0, P(43, 76))])]);
assert.deepEqual(pitchesOf(r.measures[0].beats[0]), [55, 76]);
assert.equal(r.measures[0].beats[0].notes.find((n) => n.pitch === 55).from, 43);
assert.deepEqual([r.moved, r.dropped], [1, 0]);
assert.ok(width(r.measures[0].beats[0]) <= 4);
// 올린 음이 다른 음과 겹치거나 멜로디보다 높아지면 올리지 않음: C3 + C4 + D4 → C3을 올리면 C4와 겹침
r = arrangeForGuitar([M([beat(0, P(48, 60, 62))])]);
assert.ok(r.measures[0].beats[0].notes.every((n) => n.from == null), 'no shift when it would double');
// 붙임줄로 이어진 베이스는 두 조각 모두 같이 올림
r = arrangeForGuitar([M([beat(144, P(43, 76), { tieId: 'b' })]), M([beat(0, P(43, 76), { tieId: 'b' })])]);
const [bh, bt] = allBeats(r.measures);
assert.deepEqual([pitchesOf(bh), pitchesOf(bt)], [[55, 76], [55, 76]]);
assert.equal(bh.notes.find((n) => n.pitch === 55).string, bt.notes.find((n) => n.pitch === 55).string);
assert.ok(bt.notes.every((n) => !('_pre' in n)), 'temporary pre-shift mark removed');
assert.deepEqual([r.moved, r.dropped], [2, 0]);

// 5. 음이 하나뿐이면(멜로디) 절대 빼지 않음, 범위 밖이면 옮김
r = arrangeForGuitar([M([beat(0, P(28)), beat(48, P(100))])]);
assert.deepEqual(allBeats(r.measures).map(pitchesOf), [[40], [88]]);
assert.equal(r.moved, 2);
assert.equal(r.dropped, 0);

// 6. 붙임줄: 마디를 넘는 낮은 음은 두 조각 모두 같은 높이·같은 줄로 옮김
r = arrangeForGuitar([M([beat(144, P(30), { tieId: 'u' })]), M([beat(0, P(30), { tieId: 'u' })])]);
const [head, tail] = allBeats(r.measures);
assert.deepEqual([head.notes[0].pitch, tail.notes[0].pitch], [42, 42]);
assert.equal(head.notes[0].string, tail.notes[0].string);
assert.equal(r.moved, 2);
// 붙임줄 앞 조각에서 뺀 음은 뒤 조각에서도 뺌
r = arrangeForGuitar([M([beat(144, P(48, 52, 55, 60, 64, 67), { tieId: 'c' })]), M([beat(0, P(48, 52, 55, 60, 64, 67), { tieId: 'c' })])]);
const [h2, t2] = allBeats(r.measures);
assert.deepEqual(pitchesOf(t2), pitchesOf(h2));
assert.equal(pitchesOf(h2).length, 4);
assert.deepEqual(t2.notes.map((n) => n.string).sort(), h2.notes.map((n) => n.string).sort());
assert.equal(r.dropped, 4);

// 7. 뮤트와 이미 줄이 맞는 음은 그대로
r = arrangeForGuitar([M([beat(0, [{ string: 5, mute: true }, { pitch: 64, string: 2 }])])]);
assert.deepEqual(r.measures[0].beats[0].notes, [{ string: 5, mute: true }, { pitch: 64, string: 2 }]);

// 8. 다시 정리해도 그대로 (옮긴 음, 뺀 음 0)
const song = [];
for (let i = 0; i < 8; i++) {
  const root = 31 + ((i * 7) % 12); // G1부터: E2 아래 베이스가 섞임
  song.push(M([0, 48, 96, 144].map((t, k) => beat(t, P(root, root + 12 + k, root + 19, root + 24, root + 28, root + 31 + k)))));
}
const once = arrangeForGuitar(song);
assert.ok(once.moved > 0 && once.dropped > 0);
const twice = arrangeForGuitar(once.measures);
assert.deepEqual(twice.measures, once.measures);
assert.equal(twice.moved, 0);
assert.equal(twice.dropped, 0);
allBeats(once.measures).forEach((b) => {
  assert.ok(pitchesOf(b).length <= ARRANGE_COST.MAX_NOTES);
  assert.ok(width(b) <= 4, `width ${width(b)}`);
  assert.ok(b.notes.every((n) => n.pitch >= 40 && n.pitch <= 88 && n.string));
  assert.ok(b.notes.every((n) => !('_moved' in n)), 'temporary mark removed');
});
// 원래 악보는 그대로
assert.equal(song[0].beats[0].notes.length, 6);

// 9. 속도: 200마디, 비트마다 6음 화음
const big = [];
for (let i = 0; i < 200; i++) {
  const root = 36 + ((i * 5) % 12);
  big.push(M([0, 48, 96, 144].map((t, k) => beat(t, P(root, root + 7, root + 12 + k, root + 16, root + 19, root + 24 + k)))));
}
const t0 = Date.now();
r = arrangeForGuitar(big);
const ms = Date.now() - t0;
assert.ok(ms < 5000, `200 measures took ${ms}ms`);
assert.ok(allBeats(r.measures).every((b) => pitchesOf(b).length <= 4 && width(b) <= 4));

console.log(`arrange: all tests passed (200마디 6음 화음 ${ms}ms, 옮긴 음 ${r.moved}, 뺀 음 ${r.dropped})`);
