// 실행: npm test (tests/README.md 참고)
// 리하모니 계산 (REHARM_PLAN.md 3~5장): 방법별 후보, 끼워 넣기 시간, 멜로디 검사, 적용
import assert from 'node:assert/strict';
import * as R from '../src/lib/reharm.js';
import { flattenChords, chordName } from '../src/lib/chords.js';

const ts44 = { num: 4, den: 4 };
const ch = (root, quality, time = 0) => ({ time, root, quality });
const bar = (chords = [], beats = [], extra = {}) => ({ timeSig: ts44, beats, chords, ...extra });
const song = (...bars) => bars.map((b, i) => ({ id: i + 1, ...b }));
const note = (time, duration, pitch, extra = {}) => ({ time, duration, notes: [{ pitch, ...extra }] });
const C_MAJOR = { tonic: 'C', mode: 'major' };
const A_MINOR = { tonic: 'A', mode: 'minor' };
const cands = (score, mIndex, time = 0, unit = 'measure') => R.reharmCandidates(score, { mIndex, time, unit });
const texts = (list, method) => list.filter((c) => !method || c.method === method).map((c) => c.text);
const at = (list, method, text) => list.find((c) => c.method === method && c.text === text);

// --- 멜로디 음 분류 ---
const CM7 = { root: 'C', quality: 'M7' };
assert.equal(R.classifyNote(CM7, 64), 'chord', 'E = 3도');
assert.equal(R.classifyNote(CM7, 62), 'tension', 'D = 9');
assert.equal(R.classifyNote(CM7, 65), 'avoid', 'F = 11은 메이저에서 피할 음');
assert.equal(R.classifyNote(CM7, 61), 'avoid', 'b9');
const G7 = { root: 'G', quality: '7' };
assert.equal(R.classifyNote(G7, 68), 'tension', 'b9 (Ab)');
assert.equal(R.classifyNote(G7, 64), 'tension', '13 (E)');
assert.equal(R.classifyNote(G7, 60), 'avoid', '11 (C)');
const Dm7 = { root: 'D', quality: 'm7' };
assert.equal(R.classifyNote(Dm7, 64), 'tension', '9');
assert.equal(R.classifyNote(Dm7, 67), 'tension', '11');
assert.equal(R.classifyNote(Dm7, 70), 'avoid', 'b13');
assert.equal(R.classifyNote({ root: 'A', quality: 'm' }, 67), 'tension', 'Am 위의 G');
assert.equal(R.classifyNote({ root: 'A', quality: 'm6' }, 67), 'avoid', 'Am6 위의 G (6도와 반음)');
assert.equal(R.classifyNote({ root: 'B', quality: 'm7b5' }, 60), 'avoid', 'm7(b5)의 b9');
assert.equal(R.classifyNote({ root: 'G', quality: 'sus4' }, 71), 'avoid', 'sus4의 3도');

// --- 조 안의 자리 ---
assert.equal(R.degreeOf(C_MAJOR, { root: 'G', quality: 'maj' }).id, 'V');
assert.equal(R.degreeOf(C_MAJOR, { root: 'G', quality: '7' }).id, 'V');
assert.equal(R.degreeOf(C_MAJOR, { root: 'B', quality: 'm7b5' }).id, 'vii');
assert.equal(R.degreeOf(C_MAJOR, { root: 'D', quality: '7' }), null, 'D7은 C장조 자리가 아님');
assert.equal(R.degreeOf(C_MAJOR, { root: 'F', quality: 'M7' }).id, 'IV');
assert.equal(R.degreeOf(A_MINOR, { root: 'E', quality: '7' }).id, 'V');
assert.equal(R.degreeOf(A_MINOR, { root: 'E', quality: 'm' }).id, 'v');
assert.equal(R.degreeOf(A_MINOR, { root: 'G', quality: 'maj' }).id, 'VII');
assert.equal(R.degreeOf(null, CM7), null);

// --- 텐션 ---
let list = cands(song(bar([ch('C', 'maj')], [], { key: C_MAJOR })), 0);
assert.deepEqual(texts(list, 'tension'), ['CM7', 'C6', 'Cadd9']);
assert.deepEqual(texts(list), ['CM7', 'C6', 'Cadd9', 'Am7', 'Em7'], '처음 코드: 앞에 끼우기 없음, 뒤 코드 없음');
list = cands(song(bar([ch('D', 'm')], [], { key: C_MAJOR })), 0);
assert.deepEqual(texts(list, 'tension'), ['Dm7', 'Dm9']);
list = cands(song(bar([ch('G', 'maj')], [], { key: C_MAJOR })), 0);
assert.deepEqual(texts(list, 'tension'), ['G7', 'G9', 'G13']);
list = cands(song(bar([ch('E', 'm')], [], { key: C_MAJOR })), 0);
assert.deepEqual(texts(list, 'tension'), ['Em7'], 'iii: Em9의 F#은 조 밖이라 없음');
list = cands(song(bar([ch('G', '7')], [], { key: C_MAJOR })), 0);
assert.deepEqual(texts(list, 'tension'), ['G9', 'G13'], '7화음 위에는 9·13');
// 조가 없으면 종류만 보고, 대리·차용은 없음
list = cands(song(bar([ch('C', 'maj')])), 0);
assert.deepEqual(texts(list), ['CM7', 'C6', 'Cadd9']);
// 슬래시 베이스는 텐션에서 그대로
list = cands(song(bar([{ time: 0, root: 'C', quality: 'maj', bass: 'E' }], [], { key: C_MAJOR })), 0);
assert.deepEqual(texts(list, 'tension'), ['CM7/E', 'C6/E', 'Cadd9/E']);

// --- 대리 ---
list = cands(song(bar([ch('F', 'maj')], [], { key: C_MAJOR })), 0);
assert.deepEqual(texts(list, 'substitute'), ['Dm7']);
list = cands(song(bar([ch('G', '7')], [], { key: C_MAJOR })), 0);
assert.deepEqual(texts(list, 'substitute'), ['Bm7(b5)']);
list = cands(song(bar([ch('A', 'm')], [], { key: A_MINOR })), 0);
assert.deepEqual(texts(list, 'substitute'), ['CM7'], '단조 i → bIIIM7');
list = cands(song(bar([ch('E', 'b')], [], { key: { tonic: 'Eb', mode: 'major' } })), 0);
assert.deepEqual(texts(list), [], '못 읽는 코드는 후보 없음');
list = cands(song(bar([ch('Eb', 'maj')], [], { key: { tonic: 'Eb', mode: 'major' } })), 0);
assert.deepEqual(texts(list, 'substitute'), ['Cm7', 'Gm7'], 'Eb장조 글자');

// --- 차용 (장조만) ---
list = cands(song(bar([ch('F', 'maj')], [], { key: C_MAJOR })), 0);
assert.deepEqual(texts(list, 'borrow'), ['Fm', 'Fm6']);
list = cands(song(bar([ch('A', 'm')], [], { key: C_MAJOR })), 0);
assert.deepEqual(texts(list, 'borrow'), ['Ab', 'AbM7']);
list = cands(song(bar([ch('G', 'maj')], [], { key: C_MAJOR })), 0);
assert.deepEqual(texts(list, 'borrow'), ['Bb7']);
list = cands(song(bar([ch('D', 'm7')], [], { key: C_MAJOR })), 0);
assert.deepEqual(texts(list, 'borrow'), ['Dm7(b5)']);
list = cands(song(bar([ch('F', 'maj')], [], { key: A_MINOR })), 0);
assert.deepEqual(texts(list, 'borrow'), [], '단조에서는 차용 없음');
// 조가 바뀌면 그 마디의 조로: 1마디 C장조의 F는 IV, 2마디 G장조의 F는 조 밖
const keyChange = song(bar([ch('F', 'maj')], [], { key: C_MAJOR }), bar([ch('F', 'maj')], [], { key: { tonic: 'G', mode: 'major' } }));
assert.deepEqual(texts(cands(keyChange, 0), 'borrow'), ['Fm', 'Fm6']);
assert.deepEqual(texts(cands(keyChange, 1), 'borrow'), []);
assert.deepEqual(texts(cands(keyChange, 1), 'substitute'), []);

// --- 세컨더리 도미넌트 (앞에 끼우기) ---
const cDm = song(bar([ch('C', 'maj')]), bar([ch('D', 'm')]));
list = cands(cDm, 1);
let c = at(list, 'secondary', 'A7 → Dm');
assert.ok(c, texts(list).join(', '));
assert.deepEqual(c.placements.map((p) => [p.abs, chordName(p.chord)]), [[0, 'A7']], '칸 = 마디: 앞 코드 C 자리가 A7로');
assert.deepEqual(c.seq.map(({ name, isNew }) => ({ name, isNew })), [{ name: 'A7', isNew: true }, { name: 'Dm', isNew: false }]);
assert.deepEqual(c.seq[0].chord, { root: 'A', quality: '7' }, '소리용 코드');
c = at(cands(cDm, 1, 0, 'half'), 'secondary', 'A7 → Dm');
assert.deepEqual(c.placements.map((p) => p.abs), [96], '칸 = 반 마디: C의 뒤 반');
c = at(cands(cDm, 1, 0, 'beat'), 'secondary', 'A7 → Dm');
assert.deepEqual(c.placements.map((p) => p.abs), [144]);
assert.equal(texts(cands(cDm, 0), 'secondary').length, 0, '곡 처음 코드 앞에는 끼우지 않음');
// 3/4: 반 마디를 못 쓰면 박
const waltz = [{ id: 1, timeSig: { num: 3, den: 4 }, beats: [], chords: [ch('C', 'maj')] }, { id: 2, timeSig: { num: 3, den: 4 }, beats: [], chords: [ch('D', 'm')] }];
assert.deepEqual(at(cands(waltz, 1, 0, 'half'), 'secondary', 'A7 → Dm').placements.map((p) => p.abs), [96]);

// --- 도미넌트로 ---
const cF = song(bar([ch('C', 'maj')]), bar([ch('F', 'maj')]));
c = at(cands(cF, 0), 'toDominant', 'C7 → F');
assert.ok(c);
assert.deepEqual(c.placements.map((p) => [p.abs, chordName(p.chord)]), [[0, 'C7']]);
assert.equal(texts(cands(song(bar([ch('C', 'maj')]), bar([ch('G', 'maj')])), 0), 'toDominant').length, 0, '다음이 5도 아래가 아니면 없음');
// 같은 결과는 앞 방법 이름 하나만: G → C에서 텐션 G7 = 도미넌트로 G7
list = cands(song(bar([ch('G', 'maj')], [], { key: C_MAJOR }), bar([ch('C', 'maj')])), 0);
assert.ok(at(list, 'tension', 'G7'));
assert.equal(texts(list, 'toDominant').length, 0);
assert.equal(texts(list).filter((t) => t.startsWith('G7')).length, 1);

// --- ii–V (앞에 칸 둘) ---
// 사용자 예: F(한 마디) → C, 칸 = 반 마디 → F 자리가 Dm7 + G7
const fC = song(bar([ch('F', 'maj')]), bar([ch('C', 'maj')]));
c = at(cands(fC, 1, 0, 'half'), 'iiV', 'Dm7 → G7 → C');
assert.ok(c);
assert.deepEqual(c.placements.map((p) => [p.abs, chordName(p.chord)]), [[0, 'Dm7'], [96, 'G7']]);
assert.deepEqual(c.seq.map((s) => s.isNew), [true, true, false]);
assert.equal(texts(cands(fC, 1, 0, 'measure'), 'iiV').length, 0, '칸 = 마디면 F 한 마디에 두 칸이 안 들어감');
assert.deepEqual(at(cands(fC, 1, 0, 'beat'), 'iiV', 'Dm7 → G7 → C').placements.map((p) => p.abs), [96, 144], 'F는 앞 반 마디로 남음');
// 적용
let applied = R.applyReharm(fC, c);
assert.deepEqual(flattenChords(applied).map((it) => [it.abs, chordName(it.chord)]), [[0, 'Dm7'], [96, 'G7'], [192, 'C']]);
assert.deepEqual(flattenChords(fC).map((it) => chordName(it.chord)), ['F', 'C'], '원본은 그대로');
// 단조 목표: ii7(b5) – V7
assert.ok(at(cands(song(bar([ch('F', 'maj')]), bar([ch('A', 'm')])), 1, 0, 'half'), 'iiV', 'Bm7(b5) → E7 → Am'));
// 앞 코드가 두 마디면 칸 = 마디로 두 칸
c = at(cands(song(bar([ch('F', 'maj')]), bar([]), bar([ch('C', 'maj')])), 2), 'iiV', 'Dm7 → G7 → C');
assert.deepEqual(c.placements.map((p) => p.abs), [0, 192]);

// --- 트라이톤 ---
list = cands(song(bar([ch('G', '7')]), bar([ch('C', 'maj')])), 0);
c = at(list, 'tritone', 'Db7');
assert.deepEqual(c.placements.map((p) => [p.abs, chordName(p.chord)]), [[0, 'Db7']], '도미넌트면 바꾸기');
c = at(cands(song(bar([ch('D', 'm7')]), bar([ch('C', 'maj')])), 1, 0, 'half'), 'tritone', 'Db7 → C');
assert.deepEqual(c.placements.map((p) => p.abs), [96], '아니면 앞에 끼우기');

// --- 경과 dim (뒤에 끼우기) ---
c = at(cands(song(bar([ch('C', 'maj')]), bar([ch('D', 'm7')])), 0, 0, 'half'), 'passingDim', 'C → C#dim7 → Dm7');
assert.deepEqual(c.placements.map((p) => [p.abs, chordName(p.chord)]), [[96, 'C#dim7']]);
assert.deepEqual(c.seq.map((s) => s.isNew), [false, true, false]);
assert.ok(at(cands(song(bar([ch('E', 'm')]), bar([ch('D', 'm7')])), 0, 0, 'half'), 'passingDim', 'Em → Ebdim7 → Dm7'), '내려가면 반음 아래');
assert.equal(texts(cands(song(bar([ch('C', 'maj')]), bar([ch('D', 'm7')])), 0, 0, 'measure'), 'passingDim').length, 0, 'X가 칸 하나뿐이면 없음');
assert.equal(texts(cands(song(bar([ch('C', 'maj')]), bar([ch('E', 'm')])), 0, 0, 'half'), 'passingDim').length, 0, '온음 차이가 아니면 없음');

// --- 바뀌는 것이 없는 후보는 뺌 ---
const g7C = song(bar([ch('G', '7')]), bar([ch('C', 'maj')]));
assert.equal(texts(cands(g7C, 1, 0, 'measure'), 'secondary').length, 0, '앞이 이미 G7');
assert.equal(texts(cands(g7C, 1, 0, 'half'), 'secondary').length, 0, '반 마디여도 G7 → G7은 같음');

// --- N.C.와 없는 자리 ---
assert.deepEqual(cands(song(bar([{ time: 0, quality: 'NC' }])), 0), []);
assert.deepEqual(cands(song(bar([ch('C', 'maj')])), 0, 96), [], '그 자리에 기호가 없음');
assert.deepEqual(cands(song(bar([ch('C', 'maj')])), 5), []);
// 뒤가 N.C.면 도미넌트로·경과 dim 없음
list = cands(song(bar([ch('C', 'maj')]), bar([{ time: 0, quality: 'NC' }])), 0, 0, 'half');
assert.equal(texts(list, 'toDominant').length + texts(list, 'passingDim').length, 0);

// --- 멜로디 검사 ---
// C(멜로디 B 온음표) → F: C7은 B가 피할 음(한 박 넘게)이라 빠지고 CM7은 남음
let mel = song(bar([ch('C', 'maj')], [note(0, 192, 71)], { key: C_MAJOR }), bar([ch('F', 'maj')]));
list = cands(mel, 0);
assert.ok(at(list, 'tension', 'CM7'));
assert.equal(texts(list, 'toDominant').length, 0);
// 맞는 정도 순: 멜로디 A 온음표면 C6(구성음)이 CM7(텐션)보다 앞
mel = song(bar([ch('C', 'maj')], [note(0, 192, 69)], { key: C_MAJOR }));
assert.deepEqual(texts(cands(mel, 0), 'tension'), ['C6', 'CM7', 'Cadd9']);
// 약박의 짧은 경과음(8분 F)은 괜찮음, 2분음표 F는 빠짐
mel = song(bar([ch('C', 'maj')], [note(0, 24, 64), note(24, 24, 65), note(48, 144, 64)], { key: C_MAJOR }));
assert.ok(at(cands(mel, 0), 'tension', 'CM7'));
mel = song(bar([ch('C', 'maj')], [note(0, 96, 65), note(96, 96, 64)], { key: C_MAJOR }));
assert.equal(at(cands(mel, 0), 'tension', 'CM7'), undefined);
// 반주 음(acc)·구성음(ct)은 멜로디가 아님
mel = song(bar([ch('C', 'maj')], [note(0, 192, 65, { acc: true }), note(0, 192, 66, { ct: true })], { key: C_MAJOR }));
assert.ok(at(cands(mel, 0), 'tension', 'CM7'));
// 끼우는 코드는 그 칸의 멜로디로: F(멜로디 뒤 반에 C 2분음표) → C, 칸 = 반 마디면 G7 칸에 C(11)가 있어 ii–V 빠짐
mel = song(bar([ch('F', 'maj')], [note(96, 96, 72)]), bar([ch('C', 'maj')]));
assert.equal(texts(cands(mel, 1, 0, 'half'), 'iiV').length, 0);
// 멜로디가 B면 G7의 구성음이라 남음
mel = song(bar([ch('F', 'maj')], [note(96, 96, 71)]), bar([ch('C', 'maj')]));
assert.equal(texts(cands(mel, 1, 0, 'half'), 'iiV').length, 1);
// 붙임줄은 한 음: 4분 + 4분(붙임줄) F는 한 박 넘는 피할 음
mel = song(bar([ch('C', 'maj')], [{ time: 0, duration: 48, tieId: 't', notes: [{ pitch: 65 }] }, { time: 48, duration: 48, tieId: 't', notes: [{ pitch: 65 }] }], { key: C_MAJOR }));
assert.equal(R.melodyOf(mel).length, 1);
assert.equal(at(cands(mel, 0), 'tension', 'CM7'), undefined);

// --- 구간 리하모니 (12장) ---
// C장조 C | Am | F | G | C (한 마디씩)
const prog = song(bar([ch('C', 'maj')], [], { key: C_MAJOR }), bar([ch('A', 'm')]), bar([ch('F', 'maj')]), bar([ch('G', 'maj')]), bar([ch('C', 'maj')]));
const names = (score) => flattenChords(score).map((it) => `${it.abs}:${chordName(it.chord)}`);
const opts = (score, start, end, unit = 'measure') => R.rangeReharmOptions(score, { start, end, unit });
const opt = (list, method) => list.find((o) => o.method === method);
assert.deepEqual(R.RANGE_METHODS, ['tension', 'secondary', 'iiV', 'tritone', 'passingDim']);
let ro = opts(prog, 0, 960, 'half');
assert.deepEqual(ro.map((o) => o.method), R.RANGE_METHODS, '방법마다 한 줄 (대리·차용·도미넌트로는 없음)');
assert.deepEqual(ro.map((o) => o.methodName), ['텐션', '세컨더리 도미넌트', 'ii–V', '트라이톤', '경과 dim']);
// 텐션: 코드마다 맨 앞 후보 (멜로디가 없으면 표 순서)
assert.equal(opt(ro, 'tension').count, 5);
assert.equal(opt(ro, 'tension').text, 'CM7 → Am7 → FM7 → G7 → CM7');
assert.deepEqual(opt(ro, 'tension').seq.map((x) => x.isNew), [true, true, true, true, true]);
// 세컨더리: 앞 코드의 뒤 반에 끼움. 첫 코드는 앞(구간 밖)이 없어서 건너뜀, 원래 코드는 그대로
const sec = opt(ro, 'secondary');
assert.equal(sec.count, 4);
assert.equal(sec.text, 'C → E7 → Am → C7 → F → D7 → G → G7 → C');
assert.deepEqual(names(sec.score), ['0:C', '96:E7', '192:Am', '288:C7', '384:F', '480:D7', '576:G', '672:G7', '768:C']);
assert.deepEqual(sec.seq.filter((x) => x.isNew).map((x) => x.name), ['E7', 'C7', 'D7', 'G7']);
// ii–V: 반 마디 칸이면 두 칸이 앞 코드를 다 차지해서(원래 코드가 사라짐) 없음, 박 칸이면 나옴
assert.equal(opt(ro, 'iiV').count, 0);
assert.equal(opt(ro, 'iiV').text, 'C → Am → F → G → C', '바뀌는 곳이 없으면 원래 진행');
assert.equal(opt(opts(prog, 0, 960, 'beat'), 'iiV').text, 'C → Bm7(b5) → E7 → Am → Gm7 → C7 → F → Am7 → D7 → G → Dm7 → G7 → C');
// 트라이톤: 도미넌트(7)만 바꿈. 3화음뿐이면 0곳, 세컨더리를 적용한 뒤면 E7 → Bb7 등
assert.equal(opt(ro, 'tritone').count, 0);
const tri = opt(opts(sec.score, 0, 960, 'half'), 'tritone');
assert.equal(tri.count, 4);
assert.equal(tri.text, 'C → Bb7 → Am → Gb7 → F → Ab7 → G → Db7 → C');
// 경과 dim: 근음이 온음 위·아래인 F → G 사이에만
assert.equal(opt(ro, 'passingDim').text, 'C → Am → F → F#dim7 → G → C');
// 구간 밖은 그대로: 2~3마디(192~576)만이면 Am, F만 바뀜 (Am 앞 C는 구간 밖이라 E7 없음)
ro = opts(prog, 192, 576, 'half');
assert.equal(opt(ro, 'tension').text, 'Am7 → FM7');
assert.equal(opt(ro, 'secondary').text, 'Am → C7 → F');
assert.deepEqual(names(opt(ro, 'tension').score), ['0:C', '192:Am7', '384:FM7', '576:G', '768:C']);
// 구간 끝을 넘는 경과 dim은 없음 (F 끝 = 576이 구간 끝이면 F#dim7은 480, 안이라 됨 / 구간이 F 앞 반만이면 없음)
assert.equal(opt(opts(prog, 384, 480, 'half'), 'passingDim').count, 0);
// 멜로디: 부딪히는 곳은 건너뜀. C 위에 B 온음표면 C7(세컨더리 → F)은 빠짐
const melProg = song(bar([ch('C', 'maj')], [note(0, 192, 71)], { key: C_MAJOR }), bar([ch('F', 'maj')]));
assert.equal(opt(opts(melProg, 0, 384, 'half'), 'secondary').count, 0);
// N.C.는 건너뜀, 원래 악보는 그대로
const withNc = song(bar([ch('C', 'maj')], [], { key: C_MAJOR }), bar([{ time: 0, quality: 'NC' }]), bar([ch('F', 'maj')]));
assert.equal(opt(opts(withNc, 0, 576), 'tension').text, 'CM7 → N.C. → FM7');
assert.deepEqual(names(withNc), ['0:C', '192:N.C.', '384:F']);
// 같은 방법을 거듭: 텐션 → 9th → 더 없음 (0곳)
const t1 = opt(opts(prog, 0, 960), 'tension').score;
const t2 = opt(opts(t1, 0, 960), 'tension');
assert.equal(t2.text, 'CM9 → Am9 → FM9 → G9 → CM9');
assert.equal(opt(opts(t2.score, 0, 960), 'tension').count, 0);

console.log('reharm: all tests passed');
