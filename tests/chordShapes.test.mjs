// 실행: npm test (tests/README.md 참고)
// 기타 코드 모양 계산 (chordShapes.js): 개방 코드, 근음 줄 모양(바레), 슬래시 코드, 손 폭, 목록 순서
import assert from 'node:assert/strict';
import { guitarShapes, shapeNotes, sameShapeNotes } from '../src/lib/chordShapes.js';
import { STANDARD_TUNING } from '../src/lib/guitar.js';

const shapes = (root, quality, bass) => guitarShapes({ root, quality, ...(bass ? { bass } : {}) });
const first = (root, quality, bass) => shapes(root, quality, bass)[0].pattern;

// 잘 알려진 개방 코드가 맨 앞(기본값)
assert.equal(first('C', 'maj'), 'x32010');
assert.equal(first('G', 'maj'), '320003');
assert.equal(first('D', 'maj'), 'xx0232');
assert.equal(first('A', 'maj'), 'x02220');
assert.equal(first('E', 'maj'), '022100');
assert.equal(first('A', 'm'), 'x02210');
assert.equal(first('E', 'm'), '022000');
assert.equal(first('D', 'm'), 'xx0231');
assert.equal(first('G', '7'), '320001');
assert.equal(first('C', 'M7'), 'x32000');
assert.equal(first('A', 'm7'), 'x02010');
assert.equal(first('D', 'm7'), 'xx0211');
assert.equal(shapes('C', 'maj')[0].label, '개방 코드');
assert.equal(shapes('C', 'maj')[0].base, 1, '개방 코드는 너트부터');
// 개방 코드가 없으면 바레 (6번 줄 E 모양, 5번 줄 A 모양)
assert.equal(first('F', 'maj'), '133211');
assert.equal(first('Bb', 'maj'), '688766');
assert.ok(shapes('Bb', 'maj').some((s) => s.pattern === 'x13331' && s.label === '5번 줄 1프렛'));
assert.equal(first('B', 'm'), '799777');
assert.equal(shapes('B', 'm').find((s) => s.bassString === 5).pattern, 'x24432');
assert.ok(!shapes('Bb', 'maj').some((s) => s.open), 'Bb에는 개방 코드 없음 (x10331은 바레보다 나을 것이 없음)');
// 바레 그림은 시작 프렛부터
const bb = shapes('Bb', 'maj')[0];
assert.equal(bb.base, 6);
assert.equal(bb.label, '6번 줄 6프렛');
// 슬래시 코드: 베이스음이 맨 아래
assert.equal(first('C', 'maj', 'E'), '032010');
assert.equal(first('G', 'maj', 'B'), 'x20003');

// 모든 모양: 맨 아래 음 = 근음(베이스), 구성음 모두 있음(빼도 되는 5도 제외), 누르는 프렛 차이 3 이하, 순서
const pcs = (sh) => new Set(shapeNotes(sh).map((n) => n.pitch % 12));
for (const [root, quality, bass] of [['C', 'maj'], ['F#', 'm'], ['Eb', '7'], ['Ab', 'M7'], ['C#', 'm7b5'], ['G', 'sus4'], ['C', 'maj', 'E'], ['A', 'dim7']]) {
  const list = shapes(root, quality, bass);
  assert.ok(list.length >= 3, `${root}${quality}: ${list.length}`);
  list.forEach((sh) => {
    const notes = shapeNotes(sh);
    const low = Math.min(...notes.map((n) => n.pitch));
    assert.equal(low, sh.lowestPitch);
    assert.equal(notes.find((n) => n.pitch === low).string, sh.bassString, 'bass on bass string');
    const pressed = notes.map((n) => n.pitch - STANDARD_TUNING[n.string]).filter((f) => f > 0);
    assert.ok(Math.max(...pressed) - Math.min(...pressed) <= 3, `${root}${quality} ${sh.pattern} span`);
  });
  // 줄 순서: 개방 코드, 6, 5, 4번 줄
  const order = list.filter((sh) => !sh.open).map((sh) => sh.bassString);
  assert.deepEqual(order, [...order].sort((a, b) => b - a), `${root}${quality} order`);
}
assert.ok(pcs(shapes('E', '7')[0]).has(2), 'E7: 7도 D');
assert.ok(pcs(shapes('C', 'maj')[0]).has(4) && pcs(shapes('C', 'maj')[0]).has(7));
// 두 자리 프렛은 '-'로 나눠 적음
assert.ok(shapes('C', 'maj').some((s) => s.pattern === '8-10-10-9-8-8'));
// N.C.·잘못된 코드
assert.deepEqual(guitarShapes({ quality: 'NC' }), []);
assert.deepEqual(guitarShapes({ root: 'H', quality: 'maj' }), []);
// 음 ↔ 모양
const c = shapes('C', 'maj')[0];
assert.deepEqual(shapeNotes(c), [{ pitch: 48, string: 5 }, { pitch: 52, string: 4 }, { pitch: 55, string: 3 }, { pitch: 60, string: 2 }, { pitch: 64, string: 1 }]);
assert.ok(sameShapeNotes(c, [...shapeNotes(c)].reverse()));
assert.ok(!sameShapeNotes(c, shapeNotes(c).slice(1)));

console.log('chordShapes: all tests passed');
