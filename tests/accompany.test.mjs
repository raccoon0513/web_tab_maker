// 실행: npm test (tests/README.md 참고)
// 반주 만들기 (ACCOMP_PLAN.md): 코드 시간표, 멜로디 읽기, 피아노 패턴 6개, 음 배치, 자동 고르기, 악보에 합치기·지우기, 버튼 상태, 알림,
// 기타 패턴 4개(코드 모양, 멜로디 줄 아래·같은 손 자리, 자동 고르기, 합치기·지우기)
import assert from 'node:assert/strict';
import * as A from '../src/lib/accompany.js';
import { staffEvents } from '../src/lib/notation.js';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const nm = (p) => NAMES[p % 12] + (Math.floor(p / 12) - 1);
const ts44 = { num: 4, den: 4 };
const measure = (chords, beats = [], timeSig = ts44) => ({ id: 1, timeSig, chords, beats });
const ch = (time, root, quality = 'maj', bass) => (bass ? { time, root, quality, bass } : { time, root, quality });
// 시각마다 음 이름: { 0: 'C3+G3', ... } (길이가 기본과 다르면 /길이)
const byTime = (notes, unit) => {
  const out = {};
  notes.forEach((n) => { out[n.abs] = (out[n.abs] ? `${out[n.abs]}+` : '') + nm(n.pitch) + (unit && n.ticks !== unit ? `/${n.ticks}` : ''); });
  return out;
};
const plan = (score, opts) => A.planAccompaniment(score, { bpm: 100, ...opts });
const quarters = (pitches, start = 0) => pitches.map((p, k) => ({ time: start + k * 48, duration: 48, notes: [{ pitch: p }] }));

// --- 코드 시간표 ---
{
  const score = [
    measure([ch(96, 'C')]),
    measure([]),
    measure([ch(0, 'NC', 'NC'), ch(96, 'G', '7')]),
  ];
  assert.deepEqual(A.chordSpans(score).map((s) => [s.start, s.end, s.chord.root]), [[96, 384, 'C'], [480, 576, 'G']],
    '첫 코드 앞·N.C.는 없음, 코드는 다음 기호까지(마디를 넘어), 마지막은 곡 끝까지');
}

// --- 멜로디 읽기: 이전 반주 음(acc)과 뮤트는 뺌, 길이는 sustain ---
{
  const score = [measure([], [
    { time: 0, duration: 48, notes: [{ pitch: 72, sustain: 96 }, { pitch: 48, acc: true }, { string: 6, mute: true }] },
  ])];
  assert.deepEqual(A.melodyNotes(score), [{ start: 0, end: 96, pitch: 72 }]);
}

// --- 패턴 (4/4, 멜로디 없음, 100 BPM): C 한 마디 ---
{
  const score = [measure([ch(0, 'C')])];
  const p = (pattern) => byTime(plan(score, { pattern }).notes, { block: 192, beats: 48, bassChord: 48 }[pattern] || 24);
  assert.deepEqual(p('block'), { 0: 'C3+G3+C4+E4' }, '블록: 베이스 + 위 화음 셋, 마디 길이');
  assert.deepEqual(p('beats'), { 0: 'C3+G3+C4+E4', 48: 'C3+G3+C4+E4', 96: 'C3+G3+C4+E4', 144: 'C3+G3+C4+E4' });
  assert.deepEqual(p('bassChord'), { 0: 'C3', 48: 'G3+C4+E4', 96: 'G3+C4+E4', 144: 'G3+C4+E4' });
  assert.deepEqual(p('alberti'), { 0: 'C3', 24: 'G3', 48: 'E3', 72: 'G3', 96: 'C3', 120: 'G3', 144: 'E3', 168: 'G3' },
    '알베르티: C3 위 닫힌 배치 낮은-높은-가운데-높은');
  assert.deepEqual(p('arpeggio'), { 0: 'C3', 24: 'G3', 48: 'C4', 72: 'E4', 96: 'C3', 120: 'G3', 144: 'C4', 168: 'E4' },
    '펼침: 근음-5도-옥타브-10도 (4/4는 4칸 묶음)');
  assert.deepEqual(p('rootEighths'), Object.fromEntries([0, 24, 48, 72, 96, 120, 144, 168].map((t) => [t, 'C3+C4'])));
}

// --- 박자: 3/4 왈츠, 6/8 펼침 6칸 ---
{
  const waltz = [measure([ch(0, 'G')], [], { num: 3, den: 4 })];
  assert.deepEqual(byTime(plan(waltz, { pattern: 'bassChord' }).notes), { 0: 'G2', 48: 'G3+B3+D4', 96: 'G3+B3+D4' }, '3/4 쿵-짝-짝');
  assert.equal(plan(waltz).groups[0].pattern, 'bassChord', '3/4 자동 = 베이스 + 화음');
  const six = [measure([ch(0, 'C')], [], { num: 6, den: 8 })];
  assert.deepEqual(byTime(plan(six, { pattern: 'arpeggio' }).notes), { 0: 'C3', 24: 'G3', 48: 'C4', 72: 'E4', 96: 'C4', 120: 'G3' },
    '6/8 펼침: 올라갔다 내려옴 6칸');
  assert.deepEqual(byTime(plan(six, { pattern: 'bassChord' }).notes, 72), { 0: 'C3', 72: 'G3+C4+E4' }, '6/8 박 = 점4분');
  assert.equal(plan(six).groups[0].pattern, 'arpeggio', '6/8 자동 = 펼침화음');
}

// --- 음 배치 ---
{
  // 성부 진행: 같은 음은 그 자리에 (C → F: C4 그대로), 위 화음은 베이스와 다른 음이름 먼저 (G7 = F B D)
  const score = [measure([ch(0, 'C'), ch(96, 'F')]), measure([ch(0, 'G', '7'), ch(96, 'C')])];
  const chords = byTime(plan(score, { pattern: 'block' }).notes);
  assert.deepEqual(chords, { 0: 'C3+G3+C4+E4', 96: 'F2+F3+A3+C4', 192: 'G2+F3+B3+D4', 288: 'C3+E3+G3+C4' });
  // 슬래시 코드: 베이스는 베이스음, 펼침은 베이스 → 근음 → 5도 → 3도 (낮은 곳에서 3도로 붙지 않게)
  const slash = [measure([ch(0, 'C', 'maj', 'E')])];
  assert.equal(byTime(plan(slash, { pattern: 'block' }).notes)[0].split('+')[0], 'E2');
  assert.deepEqual(Object.values(byTime(plan(slash, { pattern: 'arpeggio' }).notes)).slice(0, 4), ['E2', 'C3', 'G3', 'E4']);
  // 9·13 코드도 위 화음은 셋까지: 3도와 7도, 13도(9도보다 먼저)
  const v = A.voiceChord({ root: 'C', quality: '13' });
  assert.deepEqual(v.upper.map((p) => p % 12).sort((x, y) => x - y), [4, 9, 10], `C13 위 화음 E A Bb ${v.upper.map(nm)}`);
  // 위 화음은 베이스와 다른 음이름을 먼저 (G7 = B D F, 근음 G를 겹쳐 2도로 붙지 않게)
  assert.deepEqual(A.voiceChord({ root: 'G', quality: '7' }).upper.map(nm), ['F3', 'B3', 'D4']);
  // 모든 종류·근음에서: 위 화음은 한 옥타브 안, C3 ~ E4 (큰보표 아래 오선에 덧줄 둘까지), 베이스보다 장3도(베이스가 C3 이상이면 단3도) 이상 위
  ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'].forEach((root) => {
    ['maj', 'm', 'sus4', 'dim', 'aug', '7', 'M7', 'm7', 'm7b5', 'dim7', '9', '11', '13', '69', '7b9'].forEach((quality) => {
      const vv = A.voiceChord({ root, quality });
      assert.ok(vv.upper.length >= 2, `${root}${quality} 위 화음 둘 이상`);
      assert.ok(vv.upper.at(-1) - vv.upper[0] <= 12 && vv.upper[0] >= 48 && vv.upper[0] >= vv.bass + (vv.bass >= 48 ? 3 : 4) && vv.upper.at(-1) <= 64,
        `${root}${quality} ${vv.bass} ${vv.upper}`);
      assert.ok(vv.bass >= 40 && vv.bass <= 51, `${root}${quality} 베이스 ${vv.bass}`);
    });
  });
}

// --- 멜로디 ---
{
  // 반주 맨 위 음은 그 순간 멜로디보다 단3도 이상 아래 (멜로디 G4 → E4까지)
  const score = [measure([ch(0, 'C')], quarters([67, 69, 67, 71]))];
  ['block', 'beats', 'bassChord', 'alberti', 'arpeggio', 'rootEighths'].forEach((pattern) => {
    const top = Math.max(...plan(score, { pattern }).notes.map((n) => n.pitch));
    assert.ok(top <= 64, `${pattern}: 반주 맨 위 ${nm(top)}`);
  });
  // 멜로디가 아주 낮아도 (C4) 멈추지 않고 그 아래로 (위 화음이 안 들어가면 베이스만)
  const low = [measure([ch(0, 'F')], quarters([60, 60, 60, 60]))];
  const lowNotes = plan(low, { pattern: 'block' }).notes;
  assert.ok(lowNotes.length >= 1 && lowNotes.every((n) => n.pitch <= 57), lowNotes.map((n) => nm(n.pitch)).join(' '));
  // 멜로디와 같은 음이름의 3도는 화음 칸에서 뺌 (근음·5도는 둠). E5 멜로디 위 C 블록 → E 없음
  const third = [measure([ch(0, 'C')], [{ time: 0, duration: 192, notes: [{ pitch: 76 }] }])];
  assert.deepEqual(byTime(plan(third, { pattern: 'block' }).notes, 192), { 0: 'C3+G3+C4' });
  // 같은 순간에 시작하는 멜로디 음과 같은 높이는 넣지 않음 (멜로디 쪽에 이미 있음)
  const same = [measure([ch(0, 'C')], [{ time: 0, duration: 192, notes: [{ pitch: 79 }, { pitch: 48 }] }])];
  assert.ok(!plan(same, { pattern: 'block' }).notes.some((n) => n.pitch === 48));
}

// --- 자동 고르기 (ACCOMP_PLAN.md 3장) ---
{
  const pick = (beats, bpm, timeSig = ts44) => plan([measure([ch(0, 'C')], beats, timeSig)], { bpm }).groups[0];
  assert.equal(pick([], 60).pattern, 'arpeggio', '느림 → 펼침');
  assert.equal(pick([], 100).pattern, 'alberti', '보통·멜로디 없음 → 알베르티');
  assert.equal(pick([], 100).reason, '4/4·100 BPM·멜로디 없음');
  assert.equal(pick(quarters([72, 74, 76, 77]), 100).pattern, 'bassChord', '보통·4분음표 멜로디 → 베이스 + 화음');
  const eighths = [0, 24, 48, 72, 96, 120, 144, 168].map((t) => ({ time: t, duration: 24, notes: [{ pitch: 72 }] }));
  assert.equal(pick(eighths, 100).pattern, 'beats', '보통·바쁜 멜로디 → 한 단계 단순(박마다)');
  assert.equal(pick(eighths, 60).pattern, 'bassChord', '느림·바쁜 멜로디 → 베이스 + 화음');
  assert.equal(pick([], 140).pattern, 'beats', '빠름 → 박마다');
  assert.equal(pick(eighths, 140).pattern, 'block', '빠름·바쁜 멜로디 → 블록');
  assert.equal(pick(eighths, 100, { num: 3, den: 4 }).pattern, 'beats', '3/4 바쁜 멜로디 → 박마다');
  const rhChords = [0, 96].map((t) => ({ time: t, duration: 96, notes: [{ pitch: 64 }, { pitch: 67 }, { pitch: 72 }] }));
  assert.equal(pick(rhChords, 100).pattern, 'rootEighths', '멜로디 쪽에 화음이 있으면 8비트 근음');
  // 4마디 묶음은 한 패턴 (2마디만 바빠도 묶음 전체로 판단), 다음 묶음은 따로
  const song = [0, 1, 2, 3, 4].map((i) => measure([ch(0, i % 2 ? 'G' : 'C')], i === 4 ? eighths : quarters([72, 74, 76, 77])));
  const groups = plan(song).groups;
  assert.deepEqual(groups.map((g) => [g.fromMeasure, g.toMeasure, g.pattern]), [[0, 3, 'bassChord'], [4, 4, 'beats']]);
  // 1박 이하로 짧은 코드는 그 코드만 블록 (알베르티 중에도)
  const quick = [measure([ch(0, 'C'), ch(144, 'G')]), measure([ch(0, 'C')])];
  const qn = byTime(plan(quick, { pattern: 'alberti' }).notes);
  assert.equal(qn[144], 'G2+G3+B3+D4', `짧은 G는 블록 ${JSON.stringify(qn)}`);
  assert.equal(qn[168], undefined);
}

// --- 범위: 선택 구간 안에서만 ---
{
  const score = [measure([ch(0, 'C')]), measure([ch(0, 'F')]), measure([ch(0, 'G')])];
  const notes = plan(score, { pattern: 'block', start: 192, end: 384 }).notes;
  assert.deepEqual([...new Set(notes.map((n) => n.abs))], [192]);
  const all = plan(score, { pattern: 'block' });
  assert.deepEqual(plan(score, { pattern: 'block' }), all, '같은 입력 → 같은 결과');
}

// --- 악보에 합치기 ---
{
  // 멜로디 2분음표 + 알베르티 8분: 비트 길이는 짧은 쪽, 멜로디는 sustain으로 제 길이, 반주 음은 acc
  const score = [measure([ch(0, 'C')], [{ time: 0, duration: 96, notes: [{ pitch: 72 }] }, { time: 96, duration: 96, notes: [{ pitch: 76 }] }])];
  const r = A.accompany(score, { bpm: 100, pattern: 'alberti' });
  assert.equal(r.added, 8);
  const b0 = r.score[0].beats[0];
  assert.equal(b0.duration, 24);
  assert.deepEqual(b0.notes, [{ pitch: 72, sustain: 96 }, { pitch: 48, acc: true }]);
  assert.equal(r.score[0].beats.length, 8);
  assert.deepEqual(r.score[0].chords, score[0].chords, '코드 기호 그대로');
  // 큰보표로 그리면 위 오선은 2분음표 둘 그대로, 아래 오선은 8분음표 8개 (0단계)
  const upper = (n) => n.pitch >= 60;
  assert.deepEqual(staffEvents(r.score[0], upper).map((e) => [e.time, e.ticks]), [[0, 96], [96, 96]]);
  assert.equal(staffEvents(r.score[0], (n) => n.pitch < 60).length, 8);
  // 다시 만들기: 이전 반주(acc)만 지우고 새로 (멜로디는 그대로)
  const again = A.accompany(r.score, { bpm: 100, pattern: 'block' });
  const notes = again.score[0].beats.flatMap((b) => b.notes);
  assert.deepEqual(notes.filter((n) => !n.acc).map((n) => n.pitch), [72, 76]);
  assert.deepEqual(notes.filter((n) => n.acc).map((n) => n.pitch).sort((x, y) => x - y), [48, 55, 60, 64]);
  // 구간 밖의 이전 반주는 남음
  const two = [measure([ch(0, 'C')]), measure([ch(0, 'G')])];
  const first = A.accompany(two, { pattern: 'block' }).score;
  const partly = A.accompany(first, { pattern: 'beats', start: 192, end: 384 }).score;
  assert.deepEqual(partly[0].beats.map((b) => b.time), [0], '1마디 블록은 그대로');
  assert.equal(partly[1].beats.length, 4, '2마디만 박마다로');
}

// --- 엇박 멜로디: 비트가 겹치지 않음, 멜로디 길이 그대로, 지우면 원래 악보 ---
{
  const MEASURE = 192;
  const noOverlap = (sc, label) => sc.forEach((m, mi) => m.beats.forEach((b, i) => {
    const next = m.beats[i + 1];
    assert.ok(b.time + b.duration <= (next ? next.time : MEASURE), `${label}: ${mi}마디 ${b.time} 비트가 다음과 겹침`);
  }));
  // 8분 늦게 들어오는 2분음표, 3박 반부터 점4분음표가 다음 마디 점4분음표로 붙임줄, 마지막 8분 엇박
  const score = [
    measure([ch(0, 'C')], [{ time: 24, duration: 96, notes: [{ pitch: 72 }] }, { time: 120, duration: 72, tieId: 't1', notes: [{ pitch: 76 }] }]),
    measure([ch(0, 'G', '7')], [{ time: 0, duration: 72, tieId: 't1', notes: [{ pitch: 76 }] }, { time: 168, duration: 24, notes: [{ pitch: 71 }] }]),
  ];
  A.ACCOMP_PATTERNS.forEach(({ id }) => {
    const r = A.accompany(score, { bpm: 100, pattern: id });
    noOverlap(r.score, id);
    assert.deepEqual(A.melodyNotes(r.score), A.melodyNotes(score), `${id}: 멜로디 음의 시작·길이 그대로`);
    const back = A.clearAccompaniment(r.score);
    assert.equal(back.removed, r.added, `${id}: 넣은 만큼 지움`);
    assert.deepEqual(back.score, score, `${id}: 지우면 반주를 넣기 전 악보`);
  });
  // 구간만 지우기: 2마디 반주만 사라지고 1마디는 그대로
  const made = A.accompany(score, { bpm: 100, pattern: 'bassChord' }).score;
  const part = A.clearAccompaniment(made, { start: 192, end: 384 });
  assert.deepEqual(part.score[0], made[0]);
  assert.deepEqual(part.score[1], score[1]);
  noOverlap(part.score, '구간 지우기');
  // 지울 반주가 없으면 그대로
  const none = A.clearAccompaniment(score);
  assert.equal(none.removed, 0);
  assert.equal(none.score, score);
}

// --- 반주 줄 버튼 상태 ---
{
  const score = [measure([]), measure([ch(0, 'C')])];
  assert.deepEqual(A.accompanyScope(score), { hasChords: true, accNotes: 0 });
  assert.equal(A.accompanyScope(score, { start: 0, end: 192 }).hasChords, false, '첫 코드 앞');
  assert.equal(A.accompanyScope(score, { start: 96, end: 240 }).hasChords, true, '코드에 걸침');
  assert.equal(A.accompanyScope([measure([ch(0, 'NC', 'NC')])]).hasChords, false, 'N.C.만');
  const made = A.accompany(score, { pattern: 'block' }).score;
  assert.equal(A.accompanyScope(made).accNotes, 4);
  assert.equal(A.accompanyScope(made, { start: 0, end: 192 }).accNotes, 0);
}

// --- 알림 문구 ---
{
  const g = (from, to, pattern, reason = '4/4·100 BPM·멜로디 없음') => ({ fromMeasure: from, toMeasure: to, pattern, reason });
  assert.equal(A.accompanySummary({ added: 8, groups: [g(0, 0, 'block', '직접 고름')], pattern: 'block' }), '반주 8음을 넣었습니다: 블록');
  assert.equal(A.accompanySummary({ added: 32, groups: [g(0, 3, 'alberti')], pattern: 'auto' }),
    '반주 32음을 넣었습니다: 알베르티 (자동: 4/4·100 BPM·멜로디 없음)');
  assert.equal(A.accompanySummary({ added: 64, groups: [g(0, 3, 'alberti'), g(4, 7, 'alberti', '4/4·100 BPM·멜로디 느긋함')], pattern: 'auto' }),
    '반주 64음을 넣었습니다: 알베르티 (자동)', '같은 패턴은 합치고, 이유가 다르면 이유는 뺌');
  assert.equal(A.accompanySummary({ added: 40, groups: [g(0, 3, 'alberti'), g(4, 4, 'bassChord')], pattern: 'auto' }),
    '반주 40음을 넣었습니다 (자동): 1~4마디 알베르티, 5마디 베이스 + 화음');
  assert.equal(A.accompanySummary({ added: 99, groups: [g(0, 3, 'alberti'), g(4, 7, 'bassChord'), g(8, 11, 'alberti'), g(12, 13, 'beats')], pattern: 'auto' }),
    '반주 99음을 넣었습니다 (자동): 알베르티 8마디, 베이스 + 화음 4마디, 박마다 화음 2마디', '3갈래가 넘으면 패턴별 마디 수');
  // 실제 계획에서 나온 묶음으로
  const song = [0, 1, 2, 3, 4].map(() => measure([ch(0, 'C')], quarters([72, 74, 76, 77])));
  const r = A.accompany(song, { bpm: 100 });
  assert.match(A.accompanySummary({ ...r, pattern: 'auto' }), /^반주 \d+음을 넣었습니다: 베이스 \+ 화음 \(자동: 4\/4·100 BPM·멜로디 보통\)$/);
}

// --- 기타 (3단계, ACCOMP_PLAN.md 12장) ---
{
  const TUNE = { 1: 64, 2: 59, 3: 55, 4: 50, 5: 45, 6: 40 };
  const gplan = (score, opts) => A.planAccompaniment(score, { bpm: 100, instrument: 'guitar', ...opts });
  // 시각마다 '줄:음높이' (굵은 줄부터)
  const byString = (notes) => {
    const out = {};
    [...notes].sort((x, y) => x.abs - y.abs || y.string - x.string)
      .forEach((n) => { out[n.abs] = (out[n.abs] ? `${out[n.abs]} ` : '') + `${n.string}:${n.pitch}`; });
    return out;
  };
  const C = [measure([ch(0, 'C')])];
  // 개방 C (x32010): 5번 C3, 4번 E3, 3번 G3, 2번 C4, 1번 E4. 두 번째 베이스는 5도(3번 줄 G)
  const openC = '5:48 4:52 3:55 2:60 1:64';
  assert.deepEqual(byString(gplan(C, { pattern: 'strum' }).notes), { 0: openC, 48: openC, 96: openC, 144: openC }, '스트럼: 박마다 모양 전체');
  assert.deepEqual(byString(gplan(C, { pattern: 'fingerArp' }).notes),
    { 0: '5:48', 24: '3:55', 48: '2:60', 72: '1:64', 96: '5:48', 120: '3:55', 144: '2:60', 168: '1:64' }, '아르페지오: 베이스 → 위 3줄');
  assert.deepEqual(byString(gplan(C, { pattern: 'travis' }).notes),
    { 0: '5:48 1:64', 24: '2:60', 48: '3:55', 72: '1:64', 96: '5:48', 120: '2:60', 144: '3:55', 168: '1:64' },
    '트래비스: 엄지 5번 ↔ 3번, 사이에 2번·1번, 첫 박은 1번 줄을 같이');
  assert.deepEqual(byString(gplan(C, { pattern: 'boomChick' }).notes),
    { 0: '5:48', 48: '3:55 2:60 1:64', 96: '3:55', 144: '3:55 2:60 1:64' }, '붐-칙: 1박 베이스, 3박 두 번째 베이스, 2·4박 위 3줄');
  const waltz = [measure([ch(0, 'G')], [], { num: 3, den: 4 })];
  const w = byString(gplan(waltz, { pattern: 'boomChick' }).notes);
  assert.deepEqual(Object.keys(w).map(Number), [0, 48, 96]);
  assert.equal(w[0], '6:43', '개방 G 베이스');
  assert.equal(w[48], w[96], '3/4 붐-칙-칙');

  // 자동: 느림 아르페지오, 보통 트래비스, 빠름 스트럼, 3/4 붐-칙, 6/8 아르페지오, 바쁜 멜로디는 한 단계 단순
  const gpick = (beats, bpm, timeSig = ts44) => gplan([measure([ch(0, 'C')], beats, timeSig)], { bpm }).groups[0].pattern;
  const busy = [0, 24, 48, 72, 96, 120, 144, 168].map((t) => ({ time: t, duration: 24, notes: [{ pitch: 76, string: 1 }] }));
  assert.equal(gpick([], 60), 'fingerArp');
  assert.equal(gpick([], 100), 'travis');
  assert.equal(gpick([], 140), 'strum');
  assert.equal(gpick([], 100, { num: 3, den: 4 }), 'boomChick');
  assert.equal(gpick([], 100, { num: 6, den: 8 }), 'fingerArp');
  assert.equal(gpick(busy, 100), 'boomChick', '보통·바쁜 멜로디 → 붐-칙');
  assert.equal(gpick(busy, 140), 'strum');
  assert.equal(gplan(C, { pattern: 'alberti' }).groups[0].pattern, 'travis', '피아노 패턴 id는 기타에서 자동으로');

  // 멜로디가 있으면: 멜로디 줄(1·2번)보다 굵은 줄에만, 멜로디보다 낮게, 같은 순간 멜로디와 같이 잡을 수 있게 (프렛 차이 3, 손가락 4)
  const fretted = (s, f, time, duration = 48) => ({ time, duration, notes: [{ pitch: TUNE[s] + f, string: s }] });
  const song = [
    measure([ch(0, 'C')], [fretted(1, 3, 0), fretted(1, 5, 48), fretted(2, 5, 96), fretted(1, 8, 144)]),
    measure([ch(0, 'A', 'm')], [fretted(1, 0, 0), fretted(2, 1, 48), fretted(1, 1, 96), fretted(1, 0, 144)]),
    measure([ch(0, 'F')], [fretted(2, 6, 0, 96), fretted(1, 5, 96, 96)]),
    measure([ch(0, 'G', '7')], [fretted(3, 4, 0, 192)]),
  ];
  const mel = A.melodyNotes(song);
  ['strum', 'fingerArp', 'travis', 'boomChick'].forEach((pattern) => {
    const notes = gplan(song, { pattern }).notes;
    assert.ok(notes.length > 0, pattern);
    notes.forEach((n) => {
      const ringing = mel.filter((m) => m.start <= n.abs && n.abs < m.end);
      const lowest = Math.max(...mel.filter((m) => m.start < n.abs + n.ticks && m.end > n.abs).map((m) => m.string));
      assert.ok(n.string > lowest, `${pattern} ${n.abs}: ${n.string}번 줄은 멜로디 줄 아래`);
      assert.ok(ringing.every((m) => n.pitch < m.pitch), `${pattern} ${n.abs}: 멜로디보다 낮게`);
      assert.equal(n.pitch - TUNE[n.string] >= 0, true);
    });
    // 같은 순간 반주 + 울리는 멜로디의 누르는 프렛 차이 3 안
    [...new Set(notes.map((n) => n.abs))].forEach((t) => {
      const frets = [...notes.filter((n) => n.abs === t), ...mel.filter((m) => m.start <= t && t < m.end)]
        .map((n) => n.pitch - TUNE[n.string]).filter((f) => f > 0);
      assert.ok(frets.length === 0 || Math.max(...frets) - Math.min(...frets) <= 3, `${pattern} ${t}: 프렛 ${frets}`);
    });
  });
  // 4마디: G7 동안 멜로디가 3번 줄 → 반주는 4~6번 줄만
  assert.ok(gplan(song, { pattern: 'strum' }).notes.filter((n) => n.abs >= 576).every((n) => n.string >= 4));

  // 합치기: 반주 음에 줄과 acc, 한 비트에 같은 줄 둘 없음, 멜로디 그대로, 지우면 원래 악보
  const r = A.accompany(song, { bpm: 100, instrument: 'guitar' });
  assert.ok(r.added > 0);
  r.score.forEach((m) => m.beats.forEach((b) => {
    const strings = b.notes.map((n) => n.string);
    assert.equal(new Set(strings).size, strings.length, `${m.id}마디 ${b.time}: 같은 줄 둘`);
    b.notes.filter((n) => n.acc).forEach((n) => assert.ok(n.string >= 1 && n.string <= 6));
  }));
  assert.deepEqual(A.melodyNotes(r.score), mel, '멜로디 음 그대로');
  const back = A.clearAccompaniment(r.score);
  assert.equal(back.removed, r.added);
  assert.deepEqual(back.score, song, '지우면 반주를 넣기 전 악보');
  // 다시 만들기: 이전 반주만 바뀜
  const again = A.accompany(r.score, { bpm: 100, instrument: 'guitar', pattern: 'strum' });
  assert.deepEqual(A.melodyNotes(again.score), mel);

  // 슬래시 코드는 베이스음이 맨 아래 (C/E: 6번 줄 개방 E)
  assert.equal(A.voiceGuitar({ root: 'C', quality: 'maj', bass: 'E' }).bass.pitch % 12, 4);
  // 모든 근음·종류: 모양이 있으면 반주 음이 나오고, 줄은 서로 다르고, 누르는 프렛 차이 3 안
  ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'].forEach((root) => {
    ['maj', 'm', 'sus4', 'dim', 'aug', '7', 'M7', 'm7', 'm7b5', 'dim7', '9', '13'].forEach((quality) => {
      const g = A.voiceGuitar({ root, quality });
      assert.ok(g && g.notes.length >= 3, `${root}${quality}`);
      assert.equal(new Set(g.notes.map((n) => n.string)).size, g.notes.length);
      const frets = g.notes.map((n) => n.pitch - TUNE[n.string]).filter((f) => f > 0);
      assert.ok(frets.length === 0 || Math.max(...frets) - Math.min(...frets) <= 3, `${root}${quality} ${frets}`);
    });
  });
  // 멜로디가 베이스 줄까지 내려와 있으면(6번 줄) 넣을 자리가 없음
  assert.equal(A.voiceGuitar({ root: 'C', quality: 'maj' }, { melody: [{ pitch: 41, string: 6 }] }), null);
  // 알림
  assert.match(A.accompanySummary({ ...gplan(C, {}), added: 36, pattern: 'auto' }), /^반주 36음을 넣었습니다: 트래비스 \(자동: /);
  assert.deepEqual(A.patternsFor('guitar').map((p) => p.label), ['자동', '스트럼', '아르페지오', '트래비스', '붐-칙']);
}

// --- 속도: 200마디, 멜로디 8분음표 ---
{
  const roots = ['C', 'A', 'F', 'G'];
  const song = Array.from({ length: 200 }, (_, i) => ({
    id: i + 1, timeSig: ts44, chords: [ch(0, roots[i % 4], i % 4 === 1 ? 'm' : 'maj'), ch(96, roots[(i + 1) % 4], '7')],
    beats: [0, 24, 48, 72, 96, 120, 144, 168].map((t, k) => ({ time: t, duration: 24, notes: [{ pitch: 72 + (k % 5) }] })),
  }));
  const t0 = performance.now();
  const res = A.accompany(song, { bpm: 100 });
  const ms = performance.now() - t0;
  assert.ok(res.added > 1000);
  assert.ok(ms < 1500, `200마디 ${ms.toFixed(0)}ms`);
}

console.log('accompany tests passed');
