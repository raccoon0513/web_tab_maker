// 실행: npm test (tests/README.md 참고)
// 리하모니 3단계 (REHARM_PLAN.md 6장, 13·14장): 반주 마디 표시(쓴 패턴 + 반주 음 지문), 코드가 바뀐 마디 찾기,
// 손대지 않은 반주만 같은 패턴으로 다시 만들기, 알림, 불러오기 (3-1).
// 구성음(ct): 넣는 높이, 손대지 않은 구성음만 새 코드로(피아노 옥타브, 기타 모양, 끼운 코드 경계에서 자름), 구성음 + 반주 함께, 알림 (3-2)
import assert from 'node:assert/strict';
import * as A from '../src/lib/accompany.js';
import * as R from '../src/lib/reharm.js';
import * as F from '../src/lib/reharmFollow.js';
import { loadScoreData, serializeScore } from '../src/lib/scoreModel.js';
import { placedChordPitches } from '../src/lib/chords.js';
import { guitarShapes, sameShapeNotes } from '../src/lib/chordShapes.js';

const ts44 = { num: 4, den: 4 };
const measure = (chords, beats = []) => ({ id: 1, timeSig: ts44, chords, beats });
const ch = (time, root, quality = 'maj') => ({ time, root, quality });
// 마디의 반주 음 음이름(pc) 모음
const accPcs = (sc, mi) => [...new Set(sc[mi].beats.flatMap((b) => b.notes.filter((n) => n.acc).map((n) => n.pitch % 12)))].sort((x, y) => x - y);
const accNotes = (sc, mi) => sc[mi].beats.flatMap((b) => b.notes.filter((n) => n.acc).map((n) => `${b.time}:${n.pitch}`));
// C | F | G | C, 1마디에 멜로디 E5 온음표
const song = () => [
  measure([ch(0, 'C')], [{ time: 0, duration: 192, notes: [{ pitch: 76 }] }]),
  measure([ch(0, 'F')]),
  measure([ch(0, 'G')]),
  measure([ch(0, 'C')]),
];
const pick = (sc, mIndex, method, unit = 'half') => R.reharmCandidates(sc, { mIndex, time: 0, unit }).find((c) => c.method === method);

// --- 마디 표시: 만들면 붙고, 지우면 빠짐 ---
{
  const made = A.accompany(song(), { pattern: 'block' }).score;
  made.forEach((m, mi) => {
    assert.equal(m.accomp.pattern, 'block', `${mi + 1}마디 패턴`);
    assert.equal(m.accomp.sig, A.accompSig(m), `${mi + 1}마디 지문 = 지금 반주 음`);
    assert.match(m.accomp.sig, /^[0-9a-f]{8}$/);
  });
  assert.equal(new Set(made.map((m) => m.accomp.sig)).size, 4, '마디마다 다른 지문');
  // 자동이면 실제로 쓴 패턴이 적힘
  const auto = A.accompany(song(), { bpm: 100 });
  auto.score.forEach((m, mi) => assert.equal(m.accomp.pattern, auto.groups.find((g) => g.fromMeasure <= mi && mi <= g.toMeasure).pattern));
  assert.ok(auto.score.every((m) => m.accomp.pattern !== A.AUTO_PATTERN));
  // 구간이 마디를 다 덮지 않으면 그 마디는 표시 없음 (일부만 다시 만든 마디는 다시 만들 패턴을 모름)
  const part = A.accompany(made, { pattern: 'beats', start: 0, end: 288 }).score;
  assert.equal(part[0].accomp.pattern, 'beats');
  assert.equal(part[1].accomp, undefined, '2마디는 반만 덮음');
  assert.deepEqual(part[2].accomp, made[2].accomp, '구간 밖은 그대로');
  // 지우기: 걸친 마디의 표시도 지움
  const cleared = A.clearAccompaniment(made, { start: 192, end: 384 }).score;
  assert.deepEqual(cleared.map((m) => !!m.accomp), [true, false, true, true]);
  assert.deepEqual(A.clearAccompaniment(made).score, song(), '모두 지우면 반주를 넣기 전 악보');
  // 옆 마디를 따로 만들어도(둘레 비트 길이를 다시 맞춰도) 앞 마디 지문은 그대로
  const two = A.accompany(A.accompany(song(), { pattern: 'alberti', start: 0, end: 384 }).score, { pattern: 'bassChord', start: 384, end: 768 }).score;
  two.forEach((m, mi) => assert.equal(m.accomp.sig, A.accompSig(m), `따로 만든 뒤 ${mi + 1}마디`));
}

// --- 저장·불러오기: 표시가 남고, 이상한 값은 버림 ---
{
  const made = A.accompany(song(), { pattern: 'block' }).score;
  const back = loadScoreData(JSON.parse(JSON.stringify(serializeScore(made, 100, null, 'piano'))));
  assert.deepEqual(back.measures.map((m) => m.accomp), made.map((m) => m.accomp));
  const bad = loadScoreData({ version: 4, bpm: 100, measures: [{ ...made[0], accomp: { pattern: 3 } }, { ...made[1], accomp: 'x' }] });
  assert.deepEqual(bad.measures.map((m) => 'accomp' in m), [false, false]);
}

// --- 코드가 바뀐 마디 ---
{
  const s = song();
  assert.deepEqual(A.changedChordMeasures(s, s), [], '그대로');
  assert.deepEqual(A.changedChordMeasures(s, R.applyReharm(s, pick(s, 1, 'tension'))), [1], 'F → FM7');
  // C7 → F: C7은 1마디 뒤 반 (앞 코드 C 자리)
  const sec = pick(s, 1, 'secondary');
  assert.equal(sec.text, 'C7 → F');
  assert.deepEqual(A.changedChordMeasures(s, R.applyReharm(s, sec)), [0]);
  // 경과 dim: F → F#dim7 → G (2마디 뒤 반)
  assert.deepEqual(A.changedChordMeasures(s, R.applyReharm(s, pick(s, 1, 'passingDim'))), [1]);
  // 기호가 지워져 앞 코드가 길어져도 바뀐 것
  const gone = s.map((m, mi) => (mi === 2 ? { ...m, chords: [] } : m));
  assert.deepEqual(A.changedChordMeasures(s, gone), [2]);
}

// --- 손대지 않은 반주는 새 코드로 다시 만듦 ---
{
  const made = A.accompany(song(), { pattern: 'block' }).score;
  const after = R.applyReharm(made, pick(made, 1, 'tension'));   // F → FM7
  const f = A.followAccompaniment(made, after, { instrument: 'piano' });
  assert.deepEqual([f.remade, f.edited, f.unknown], [1, 0, 0]);
  assert.deepEqual(accPcs(made, 1), [0, 5, 9], 'F 반주');
  assert.deepEqual(accPcs(f.score, 1), [0, 4, 5, 9], 'FM7 반주 (E가 생김)');
  [0, 2, 3].forEach((mi) => assert.deepEqual(f.score[mi], after[mi], `${mi + 1}마디 그대로`));
  assert.equal(f.score[1].accomp.pattern, 'block', '같은 패턴');
  assert.equal(f.score[1].accomp.sig, A.accompSig(f.score[1]), '새 지문');
  assert.deepEqual(f.score.map((m) => m.chords), after.map((m) => m.chords), '코드는 리하모니 그대로');
  // 멜로디는 그대로: 세컨더리 C7은 1마디(멜로디 있음) 뒤 반에 들어감
  const sec = R.applyReharm(made, pick(made, 1, 'secondary'));
  const g = A.followAccompaniment(made, sec, { instrument: 'piano' });
  assert.equal(g.remade, 1);
  assert.ok(accNotes(g.score, 0).some((t) => t.startsWith('96:')), 'C7 자리에 반주');
  assert.ok(accPcs(g.score, 0).includes(10), 'C7의 Bb');
  assert.deepEqual(A.melodyNotes(g.score), A.melodyNotes(made));
  // 코드가 그대로면 아무것도 안 함
  const same = A.followAccompaniment(made, made);
  assert.equal(same.score, made);
  assert.deepEqual([same.remade, same.edited, same.unknown], [0, 0, 0]);
}

// --- 손으로 고친 반주, 표시 없는 반주는 그대로 ---
{
  const made = A.accompany(song(), { pattern: 'beats' }).score;
  // 2마디 반주 음 하나를 반음 올림 (손으로 고침)
  const edited = made.map((m, mi) => (mi !== 1 ? m : {
    ...m,
    beats: m.beats.map((b, bi) => (bi !== 0 ? b : { ...b, notes: b.notes.map((n, ni) => (ni === 0 ? { ...n, pitch: n.pitch + 1 } : n)) })),
  }));
  const after = R.applyReharm(edited, pick(edited, 1, 'tension'));
  const f = A.followAccompaniment(edited, after, { instrument: 'piano' });
  assert.deepEqual([f.remade, f.edited, f.unknown], [0, 1, 0]);
  assert.deepEqual(f.score[1].beats, edited[1].beats, '고친 마디 반주 그대로');
  // 반주 음 하나를 지워도 손으로 고친 것
  const fewer = made.map((m, mi) => (mi !== 1 ? m : { ...m, beats: m.beats.slice(1) }));
  assert.equal(A.followAccompaniment(fewer, R.applyReharm(fewer, pick(fewer, 1, 'tension'))).edited, 1);
  // 멜로디만 고치면 지문은 그대로 → 따라 바뀌고, 새 멜로디를 피함
  const sung = made.map((m, mi) => (mi !== 1 ? m : { ...m, beats: m.beats.map((b) => (b.time === 0 ? { ...b, notes: [...b.notes, { pitch: 77 }] } : b)) }));
  const fs = A.followAccompaniment(sung, R.applyReharm(sung, pick(sung, 1, 'tension')));
  assert.equal(fs.remade, 1);
  assert.ok(fs.score[1].beats[0].notes.some((n) => n.pitch === 77 && !n.acc), '멜로디 음 남음');
  // 표시가 없는 반주 (이 기능 전에 만든 것)
  const old = made.map((m) => { const c = { ...m }; delete c.accomp; return c; });
  const u = A.followAccompaniment(old, R.applyReharm(old, pick(old, 1, 'tension')));
  assert.deepEqual([u.remade, u.edited, u.unknown], [0, 0, 1]);
  // 반주가 없는 곡은 아무 일 없음
  const bare = song();
  assert.deepEqual(A.followAccompaniment(bare, R.applyReharm(bare, pick(bare, 1, 'tension'))).unknown, 0);
  // 피아노 패턴으로 만든 반주를 기타 악보에서: 패턴이 맞지 않아 그대로
  assert.equal(A.followAccompaniment(made, R.applyReharm(made, pick(made, 1, 'tension')), { instrument: 'guitar' }).unknown, 1);
}

// --- 구간 리하모니: 여러 마디를 한 번에, 이웃한 같은 패턴은 이어서 ---
{
  const made = A.accompany(song(), { pattern: 'block' }).score;
  const opt = R.rangeReharmOptions(made, { start: 0, end: 768, unit: 'half' }).find((o) => o.method === 'tension');
  assert.equal(opt.count, 4);
  const f = A.followAccompaniment(made, opt.score, { instrument: 'piano' });
  assert.deepEqual([f.remade, f.edited, f.unknown], [4, 0, 0]);
  assert.equal(opt.text, 'CM7 → FM7 → GM7 → CM7', '조가 없어서 G도 M7');
  assert.deepEqual(accPcs(f.score, 2), [2, 6, 7, 11], 'GM7 반주');
  f.score.forEach((m, mi) => assert.equal(m.accomp.sig, A.accompSig(m), `${mi + 1}마디 새 지문`));
  // 마디마다 패턴이 다르면 패턴마다 따로
  const mixed = A.accompany(A.accompany(song(), { pattern: 'block', start: 0, end: 384 }).score, { pattern: 'beats', start: 384, end: 768 }).score;
  const o2 = R.rangeReharmOptions(mixed, { start: 0, end: 768, unit: 'half' }).find((o) => o.method === 'tension');
  const f2 = A.followAccompaniment(mixed, o2.score);
  assert.equal(f2.remade, 4);
  assert.deepEqual(f2.score.map((m) => m.accomp.pattern), ['block', 'block', 'beats', 'beats']);
  assert.equal(f2.score[3].beats.filter((b) => b.notes.some((n) => n.acc)).length, 4, '4마디는 박마다');
  // 기타 반주도 같은 방법
  const gtr = A.accompany(song(), { pattern: 'strum', instrument: 'guitar' }).score;
  assert.ok(gtr[1].beats.some((b) => b.notes.some((n) => n.acc && n.string)));
  const gf = A.followAccompaniment(gtr, R.applyReharm(gtr, pick(gtr, 1, 'tension')), { instrument: 'guitar' });
  assert.equal(gf.remade, 1);
  assert.equal(gf.score[1].accomp.pattern, 'strum');
  assert.ok(accPcs(gf.score, 1).includes(4), 'FM7의 E');
}

// --- 알림 ---
{
  assert.equal(A.followSummary({ remade: 0, edited: 0, unknown: 0 }), '');
  assert.equal(A.followSummary({ remade: 2, edited: 0, unknown: 0 }), ' 반주 2마디도 새 코드로 다시 만들었습니다.');
  assert.equal(A.followSummary({ remade: 0, edited: 1, unknown: 0 }), ' 반주 1마디는 그대로 두었습니다 (손으로 고친 반주).');
  assert.equal(A.followSummary({ remade: 0, edited: 0, unknown: 3 }), ' 반주 3마디는 그대로 두었습니다 (예전에 만든 반주).');
  assert.equal(A.followSummary({ remade: 3, edited: 1, unknown: 1 }),
    ' 반주는 3마디를 새 코드로 다시 만들고, 2마디는 그대로 두었습니다 (손으로 고쳤거나 예전에 만든 반주).');
}

// ===== 3-2 구성음 =====
const PIANO = [21, 108];
const GUITAR = [40, 88];
const ctBeat = (time, duration, pitches, extra = []) => ({ time, duration, notes: [...extra, ...pitches.map((p) => (typeof p === 'number' ? { pitch: p, ct: true } : { ...p, ct: true }))] });
// 마디의 구성음: { 시각: '높이,높이' } (길이가 비트와 다르면 /길이)
const ctAt = (sc, mi) => Object.fromEntries(sc[mi].beats.filter((b) => b.notes.some((n) => n.ct))
  .map((b) => [b.time, b.notes.filter((n) => n.ct).map((n) => n.pitch).sort((x, y) => x - y).join(',') + (b.notes.some((n) => n.ct && n.sustain) ? '/s' : '')]));
const tunes = (sc) => sc.map((m) => m.beats.flatMap((b) => b.notes.filter((n) => !n.ct && !n.acc).map((n) => `${b.time}:${n.pitch}:${n.sustain || b.duration}`)));
const pickAt = (sc, mIndex, method, text, unit = 'half') => {
  const c = R.reharmCandidates(sc, { mIndex, time: 0, unit }).find((x) => x.method === method && (!text || x.text === text));
  assert.ok(c, `${method} ${text || ''}`);
  return c;
};

// --- 넣는 높이 (코드 모드와 같은 규칙) ---
{
  assert.deepEqual(placedChordPitches({ root: 'C', quality: 'maj' }, 48, ...PIANO), [48, 52, 55]);
  assert.deepEqual(placedChordPitches({ root: 'A', quality: 'm7' }, 48, ...PIANO), [57, 60, 64, 67], '근음 = 그 옥타브 C~B');
  assert.deepEqual(placedChordPitches({ root: 'C', quality: 'maj', bass: 'E' }, 48, ...PIANO), [40, 48, 52, 55], '슬래시 베이스는 아래');
  assert.deepEqual(placedChordPitches({ root: 'C', quality: 'maj' }, 0, ...PIANO), [24, 28, 31], '음역 밖이면 옥타브째');
  assert.deepEqual(placedChordPitches({ root: 'C', quality: 'maj' }, 36, ...GUITAR), [48, 52, 55], '기타 음역 (E2부터)');
  assert.deepEqual(placedChordPitches({ quality: 'NC' }, 48, ...PIANO), []);
}

// --- 피아노: 손대지 않은 구성음은 새 코드로 ---
{
  // C | F, 1마디에 C 구성음(C3 옥타브, 한 마디) + 멜로디 E5 온음표
  const s = [measure([ch(0, 'C')], [ctBeat(0, 192, [48, 52, 55], [{ pitch: 76 }])]), measure([ch(0, 'F')], [ctBeat(0, 192, [53, 57, 60])])];
  // 텐션 F → FM7: 같은 옥타브에 E가 더해짐
  const t = F.followReharm(s, R.applyReharm(s, pickAt(s, 1, 'tension', 'FM7')));
  assert.deepEqual(t.ct, { changed: 1, kept: 0 });
  assert.deepEqual(ctAt(t.score, 1), { 0: '53,57,60,64' });
  assert.deepEqual(t.score[0], s[0], '1마디 그대로');
  assert.equal(F.reharmFollowSummary(t), ' 구성음 1곳도 새 코드로 바꿨습니다.');
  // 세컨더리 C7 → F: 1마디 뒤 반이 C7. C는 반 마디로 잘리고 C7 구성음이 뒤 반에, 멜로디 온음표는 그대로
  const sec = F.followReharm(s, R.applyReharm(s, pickAt(s, 1, 'secondary', 'C7 → F')));
  assert.deepEqual(sec.ct, { changed: 1, kept: 0 });
  assert.deepEqual(ctAt(sec.score, 0), { 0: '48,52,55', 96: '48,52,55,58' });
  assert.deepEqual(sec.score[0].beats.map((b) => [b.time, b.duration]), [[0, 96], [96, 96]], '비트는 반 마디씩');
  assert.deepEqual(tunes(sec.score), tunes(s), '멜로디 E5는 온음표 그대로 (sustain)');
  assert.deepEqual(sec.score[1], s[1], '2마디 F 구성음 그대로');
  // 코드가 그대로면 아무것도 안 함
  const same = F.followReharm(s, s);
  assert.equal(same.score, s);
  assert.deepEqual(same.ct, { changed: 0, kept: 0 });
}

// --- ii–V 끼우기: F 한 마디 → Dm7 + G7 (끼운 코드 경계에서 자름, 같은 옥타브) ---
{
  const s = [
    { ...measure([ch(0, 'F')], [ctBeat(0, 192, [53, 57, 60])]), key: { tonic: 'C', mode: 'major' } },
    measure([ch(0, 'C')], [ctBeat(0, 192, [48, 52, 55])]),
  ];
  const f = F.followReharm(s, R.applyReharm(s, pickAt(s, 1, 'iiV', 'Dm7 → G7 → C')));
  assert.deepEqual(f.ct, { changed: 1, kept: 0 });
  assert.deepEqual(ctAt(f.score, 0), { 0: '50,53,57,60', 96: '55,59,62,65' });
  assert.deepEqual(f.score[1], s[1]);
  // 대리 C → Am7: 낮은 옥타브(C1)에 넣은 C도 같은 옥타브의 A (음역 끝에서 옮겨진 다른 옥타브가 아님)
  const low = [s[0], measure([ch(0, 'C')], [ctBeat(0, 192, [24, 28, 31])])];
  const sub = F.followReharm(low, R.applyReharm(low, pickAt(low, 1, 'substitute', 'Am7')));
  assert.deepEqual(ctAt(sub.score, 1), { 0: '33,36,40,43' });
}

// --- 손으로 고친 구성음, 표시 없는 음은 그대로 ---
{
  const base = (pitches, extra) => [measure([ch(0, 'C')], [ctBeat(0, 192, pitches, extra)]), measure([ch(0, 'F')])];
  const tension = (s) => F.followReharm(s, R.applyReharm(s, pickAt(s, 0, 'tension', 'CM7')));
  // 한 음을 반음 옮김
  const moved = base([48, 53, 55]);
  const a = tension(moved);
  assert.deepEqual(a.ct, { changed: 0, kept: 1 });
  assert.deepEqual(a.score[0].beats, moved[0].beats);
  assert.equal(F.reharmFollowSummary(a), ' 구성음 1곳은 그대로 두었습니다 (손으로 고친 구성음).');
  // 전위 (C/E 기호 없이 E G C)
  assert.equal(tension(base([52, 55, 60])).ct.kept, 1, '전위');
  // 한 음만 길이를 바꿈
  const longer = base([48, 52, { pitch: 55, sustain: 384 }]);
  assert.equal(tension(longer).ct.kept, 1, '길이가 다름');
  // 한 음을 지움
  assert.equal(tension(base([48, 52])).ct.kept, 1, '음이 모자람');
  // 다른 옥타브에 통째로 옮긴 것은 손대지 않은 것과 같음 (넣을 때 옥타브가 달랐던 것과 구별 못 함)
  assert.equal(tension(base([60, 64, 67])).ct.changed, 1);
  // 표시가 없는 음 (이 기능 전에 넣은 구성음 = 멜로디)
  const plain = [measure([ch(0, 'C')], [{ time: 0, duration: 192, notes: [{ pitch: 48 }, { pitch: 52 }, { pitch: 55 }] }]), measure([ch(0, 'F')])];
  const p = tension(plain);
  assert.deepEqual(p.ct, { changed: 0, kept: 0 });
  assert.deepEqual(p.score[0].beats, plain[0].beats);
  // 구성음과 고친 구성음이 섞임
  const two = [measure([ch(0, 'C')], [ctBeat(0, 192, [48, 52, 55])]), measure([ch(0, 'F')], [ctBeat(0, 192, [53, 58, 60])])];
  const opt = R.rangeReharmOptions(two, { start: 0, end: 384, unit: 'half' }).find((o) => o.method === 'tension');
  const mixed = F.followReharm(two, opt.score);
  assert.deepEqual(mixed.ct, { changed: 1, kept: 1 });
  assert.equal(F.reharmFollowSummary(mixed), ' 구성음은 1곳을 새 코드로 바꾸고, 1곳은 그대로 두었습니다 (손으로 고친 구성음).');
}

// --- 기타: 모양 중 하나면 손대지 않은 것, 새 코드는 가까운 모양 ---
{
  const shapeCt = (chord, key) => guitarShapes(chord).find((sh) => sh.key === key);
  const C = { root: 'C', quality: 'maj' };
  const open = shapeCt(C, '5:x32010');
  const notesOf = (sh) => [6, 5, 4, 3, 2, 1].filter((st) => sh.frets[st] != null).map((st) => ({ pitch: [0, 64, 59, 55, 50, 45, 40][st] + sh.frets[st], string: st }));
  const s = [measure([ch(0, 'C')], [ctBeat(0, 192, notesOf(open))]), measure([ch(0, 'F')])];
  const f = F.followReharm(s, R.applyReharm(s, pickAt(s, 0, 'tension', 'CM7')), { instrument: 'guitar' });
  assert.deepEqual(f.ct, { changed: 1, kept: 0 });
  const got = f.score[0].beats[0].notes.filter((n) => n.ct);
  const sh = guitarShapes({ root: 'C', quality: 'M7' }).find((x) => sameShapeNotes(x, got));
  assert.ok(sh, `CM7 모양 중 하나: ${JSON.stringify(got)}`);
  assert.equal(sh.key, '5:x32000', '개방 C → 개방 CM7 (같은 근음 줄, 같은 자리)');
  // 5번 줄 3프렛 C → 5번 줄 3프렛 CM7
  const barre = [measure([ch(0, 'C')], [ctBeat(0, 192, notesOf(shapeCt(C, '5:x35553')))]), measure([ch(0, 'F')])];
  const fb = F.followReharm(barre, R.applyReharm(barre, pickAt(barre, 0, 'tension', 'CM7')), { instrument: 'guitar' });
  const gb = fb.score[0].beats[0].notes.filter((n) => n.ct);
  assert.equal(guitarShapes({ root: 'C', quality: 'M7' }).find((x) => sameShapeNotes(x, gb)).bassString, 5);
  assert.ok(gb.every((n) => n.pitch - [0, 64, 59, 55, 50, 45, 40][n.string] >= 2), '3프렛 자리 그대로 (개방현 없음)');
  // 모양이 아닌 운지 (줄 하나를 옮김) = 손으로 고침
  const odd = notesOf(open).map((n) => (n.string === 1 ? { pitch: 67, string: 1 } : n));
  const k = F.followReharm([measure([ch(0, 'C')], [ctBeat(0, 192, odd)]), measure([ch(0, 'F')])],
    R.applyReharm([measure([ch(0, 'C')], [ctBeat(0, 192, odd)]), measure([ch(0, 'F')])], pickAt([measure([ch(0, 'C')], [ctBeat(0, 192, odd)]), measure([ch(0, 'F')])], 0, 'tension', 'CM7')),
    { instrument: 'guitar' });
  assert.deepEqual(k.ct, { changed: 0, kept: 1 });
  // 멜로디가 1번 줄에서 울리고 있으면 새 모양은 1번 줄을 쓰지 않음 (CM7 모양은 모두 1번 줄을 써서 그 음만 뺌)
  const sung = [measure([ch(0, 'G'), ch(96, 'C')], [{ time: 0, duration: 96, notes: [{ pitch: 67, string: 1, sustain: 192 }] }, ctBeat(96, 96, notesOf(open))]), measure([ch(0, 'F')])];
  const cm7 = R.reharmCandidates(sung, { mIndex: 0, time: 96, unit: 'half' }).find((c) => c.text === 'CM7');
  const fs = F.followReharm(sung, R.applyReharm(sung, cm7), { instrument: 'guitar' });
  assert.deepEqual(fs.ct, { changed: 1, kept: 0 });
  const gs = fs.score[0].beats.find((b) => b.time === 96).notes.filter((n) => n.ct);
  assert.deepEqual(gs.map((n) => `${n.string}:${n.pitch}`).sort(), ['2:59', '3:55', '4:52', '5:48'], '개방 CM7에서 1번 줄만 뺌');
  assert.ok(fs.score[0].beats[0].notes.some((n) => n.pitch === 67 && n.string === 1 && !n.ct), '멜로디 그대로');
}

// --- 구성음 + 반주 함께: 반주는 바뀐 구성음을 멜로디로 보고 다시 만듦 ---
{
  const s = [measure([ch(0, 'C')], [ctBeat(0, 192, [60, 64, 67])]), measure([ch(0, 'F')])];
  const made = A.accompany(s, { pattern: 'block' }).score;
  const f = F.followReharm(made, R.applyReharm(made, pickAt(made, 0, 'tension', 'CM7')));
  assert.deepEqual(f.ct, { changed: 1, kept: 0 });
  assert.deepEqual(f.acc, { remade: 1, edited: 0, unknown: 0 });
  assert.deepEqual(ctAt(f.score, 0), { 0: '60,64,67,71' });
  assert.ok(f.score[0].beats.flatMap((b) => b.notes).filter((n) => n.acc).every((n) => n.pitch < 71 - 2), '반주는 구성음 아래');
  assert.equal(F.reharmFollowSummary(f), ' 구성음 1곳도 새 코드로 바꿨습니다. 반주 1마디도 새 코드로 다시 만들었습니다.');
  // 아무것도 없으면 ''
  assert.equal(F.reharmFollowSummary({ ct: { changed: 0, kept: 0 }, acc: { remade: 0, edited: 0, unknown: 0 } }), '');
}

console.log('reharm follow tests passed');
