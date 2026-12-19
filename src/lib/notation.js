// 악보 그리기 (VexFlow): 기타 악보 데이터 → 오선보 / TAB
//
// 오선보는 두 가지 (notation 옵션)
//   - 높은음 (grand: false): 기타 관례대로 높은음자리표 하나, 실제 소리보다 한 옥타브 높게 (음자리표 아래 8)
//   - 큰보표 (grand: true): 피아노 악보처럼 높은음자리표 + 낮은음자리표, 실제 소리 높이 그대로.
//       split 음 이상은 위 줄, 미만은 아래 줄 (반주 만들기가 넣은 음 acc는 높이와 상관없이 아래 줄). 두 오선은 각자 자기 음의 길이(sustain 포함)로 그림 (staffEvents),
//       한쪽 줄에 음이 없는 구간은 그 줄에만 쉼표
//   markUnplaced: 기타 악보에서 줄이 없는 음(기타로 칠 수 없음)을 빨간색으로. TAB에는 숫자가 없음
//
// 하는 일
//   1) 마디마다 비트를 "음표 칸"으로 바꿈: 빈 구간은 쉼표, 한 기호로 못 쓰는 길이는 붙임줄로 나눔
//   2) VexFlow 음표를 만들어 마디의 최소 폭을 재고, 마디를 통째로 줄에 채움 (줄 폭에 맞게 늘림)
//   3) 화면에 그리는 함수와, 편집에 필요한 좌표(음표 x, 줄 y, 시간 ↔ x)를 함께 돌려줌
//
// React를 모르는 모듈이다. 그리는 시점(어느 SVG에 그릴지)은 화면 쪽(ScoreView)이 정한다.

import {
  Stave, TabStave, StaveNote, TabNote, GhostNote, Voice, Formatter, Accidental, Beam, StaveTie, Dot, StaveConnector,
} from 'vexflow/bravura';
import { TPQ, measureLength, getTimeSig, sameTimeSig, buildMeasureStarts } from './scoreModel.js';
import { STANDARD_TUNING, fretOf, noteId } from './guitar.js';
import { chordsOf, chordName } from './chords.js';

export const VIEW_STAFF = 'staff';
export const VIEW_BOTH = 'both';
export const VIEW_TAB = 'tab';

// 오선보 종류 기본값: 높은음(기타 관례), 큰보표일 때 나누는 음은 가운데 도(C4)
export const DEFAULT_NOTATION = Object.freeze({ grand: false, split: 60, markUnplaced: true });

// 한 기호로 쓸 수 있는 길이 (긴 것부터). 이보다 복잡한 길이는 여러 개를 붙임줄로 이음
const NOTE_VALUES = [
  { ticks: TPQ * 6, code: 'w', dots: 1 },
  { ticks: TPQ * 4, code: 'w', dots: 0 },
  { ticks: TPQ * 3, code: 'h', dots: 1 },
  { ticks: TPQ * 2, code: 'h', dots: 0 },
  { ticks: TPQ * 1.5, code: 'q', dots: 1 },
  { ticks: TPQ, code: 'q', dots: 0 },
  { ticks: TPQ * 0.75, code: '8', dots: 1 },
  { ticks: TPQ / 2, code: '8', dots: 0 },
  { ticks: TPQ * 0.375, code: '16', dots: 1 },
  { ticks: TPQ / 4, code: '16', dots: 0 },
  { ticks: TPQ * 0.1875, code: '32', dots: 1 },
  { ticks: TPQ / 8, code: '32', dots: 0 },
  { ticks: TPQ / 16, code: '64', dots: 0 },
];

// 길이를 기호 여러 개로 나눔 (큰 것부터). 가장 작은 단위보다 짧은 나머지는 앞 조각에 붙임
export const splitDuration = (ticks) => {
  const parts = [];
  let rest = ticks;
  while (rest >= NOTE_VALUES.at(-1).ticks) {
    const v = NOTE_VALUES.find((nv) => nv.ticks <= rest);
    parts.push(v);
    rest -= v.ticks;
  }
  if (parts.length === 0) parts.push(NOTE_VALUES.at(-1));
  return parts;
};

// 칸 나누기: notesOf(비트)가 음을 돌려주는 비트만 칸이 되고, 칸 길이는 lengthOf(비트, 그 음들).
// 다음 칸과 겹치거나 마디를 넘는 길이는 잘라서 표시, 빈 구간은 쉼표
const eventsOf = (measure, notesOf, lengthOf) => {
  const len = measureLength(measure);
  const beats = measure.beats
    .filter((b) => b.time < len)
    .map((beat) => ({ beat, notes: notesOf(beat) }))
    .filter((x) => x.notes.length > 0)
    .sort((a, b) => a.beat.time - b.beat.time);
  const events = [];
  let t = 0;
  beats.forEach(({ beat, notes }, i) => {
    if (beat.time > t) events.push({ kind: 'rest', time: t, ticks: beat.time - t });
    const next = i + 1 < beats.length ? beats.at(i + 1).beat.time : len;
    const end = Math.min(beat.time + lengthOf(beat, notes), next, len);
    events.push({ kind: 'note', time: beat.time, ticks: Math.max(end - beat.time, 1), beat });
    t = Math.max(t, end);
  });
  if (t < len) events.push({ kind: 'rest', time: t, ticks: len - t });
  return events;
};

// 마디 안의 칸: 비트(음)와 빈 구간(쉼표)을 시간순으로. 칸 길이는 비트 길이
export const measureEvents = (measure) => eventsOf(measure, (b) => b.notes, (b) => b.duration);

// 큰보표 오선 하나의 칸 (ACCOMP_PLAN.md 6장): 이 오선에 오는 음(accepts)이 있는 비트만 보고,
// 칸 길이 = 그 음들의 실제 길이(sustain, 없으면 비트 길이) 중 가장 긴 것. 같은 오선의 다음 음이나 마디 끝에서 자름.
// 그래서 왼손이 온음표로 누르고 오른손이 4분음표로 움직여도 아래 오선은 온음표 하나
export const staffEvents = (measure, accepts) => eventsOf(
  measure,
  (b) => b.notes.filter(accepts),
  (b, notes) => Math.max(...notes.map((n) => n.sustain || b.duration)),
);

// --- 음높이 → 오선보 위치 ---

const SHARP_NAMES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
const LETTER_INDEX = { c: 0, d: 1, e: 2, f: 3, g: 4, a: 5, b: 6 };

// 60 → 'c/4' (조표 없이 #으로)
const vexKey = (pitch) => `${SHARP_NAMES.at(pitch % 12)}/${Math.floor(pitch / 12) - 1}`;

// 60 → 'C4' (나누는 음 선택 목록용)
export const pitchLabel = (pitch) => `${SHARP_NAMES.at(pitch % 12).toUpperCase()}${Math.floor(pitch / 12) - 1}`;

// VexFlow 줄 번호 (높은음자리표 기준): 가온 C(c/4) = 0, 한 음(도레미)마다 0.5. 맨 아래 줄 E4 = 1, 맨 위 줄 F5 = 5
const staffLine = (pitch) => {
  const octave = Math.floor(pitch / 12) - 1;
  const letter = LETTER_INDEX[SHARP_NAMES.at(pitch % 12).charAt(0)];
  return (octave * 7 + letter - 4 * 7) / 2;
};

// 음의 실제 높이. 뮤트(음높이 없음)는 그 줄의 개방현 높이에 X 머리로 표시
const soundingPitch = (note) => (note.mute ? STANDARD_TUNING[note.string] : note.pitch);

// 큰보표에서 아래 오선(왼손)에 올 음: 나눔 음보다 낮은 음, 그리고 반주 만들기가 넣은 음(acc)은 높이와 상관없이 (ACCOMP_PLAN.md 4장)
const onLowerStaff = (note, split) => !!note.acc || soundingPitch(note) < split;

// 오선 하나의 성질
//   accepts(음): 이 오선에 올 음인지 / written: 적는 높이 / lineShift: 낮은음자리표는 같은 이름 음이 6줄(3칸) 위
//   rest, wholeRest: 쉼표를 둘 자리 (가운데 줄 / 온쉼표는 넷째 줄에 매달림)
const staffSpecs = (notation) => (notation.grand
  ? [
    { id: 'upper', clef: 'treble', accepts: (n) => !onLowerStaff(n, notation.split), written: (p) => p, lineShift: 0, rest: 'b/4', wholeRest: 'd/5' },
    { id: 'lower', clef: 'bass', accepts: (n) => onLowerStaff(n, notation.split), written: (p) => p, lineShift: 6, rest: 'd/3', wholeRest: 'f/3' },
  ]
  : [
    // 기타 악보는 실제 소리보다 한 옥타브 높게 적음 (높은음자리표 아래 8)
    { id: 'upper', clef: 'treble', annotation: '8vb', accepts: () => true, written: (p) => p + 12, lineShift: 0, rest: 'b/4', wholeRest: 'd/5' },
  ]);

// --- 크기 ---

// 한 줄 폭 (px). 화면에서는 App이 작업 영역 폭에 맞춰 넘김(2026-12-07 사용자 결정 "화면 폭 따라가기"), 이 값은 기본값
export const LINE_WIDTH = 1200;
// 화면이 아주 좁아도 이만큼은 둠 (큰보표 첫 마디 = 음자리표·박자표 + 8분음표 8개 마디가 들어가는 폭). 더 좁으면 옆으로 스크롤
export const MIN_LINE_WIDTH = 420;
// 마디 최소 폭은 "4/4에 8분음표 8개가 있는 마디"의 폭 (referenceWidth, 2026-12-07 사용자 결정)
const MEASURE_PADDING = 28;              // 음표 양옆 여백
const SPACING_FACTOR = 1.35;             // 최소 폭에 곱해 숨 쉴 틈을 줌
const STAFF_TOP = 10;                    // 오선 위쪽 여유 (덧줄, 마디 번호)
const STAFF_TO_TAB = 96;                 // 오선 맨 위 줄에서 TAB 스테이브 시작까지
const GRAND_GAP = 84;                    // 큰보표: 위 오선 맨 위 줄에서 아래 오선 맨 위 줄까지
const BOTTOM_ROOM = 16;
const TAB_STEM_ROOM = 34;                // TAB만 볼 때 아래로 내리는 기둥 자리
// 코드 기호: 악보에 코드가 하나라도 있으면 모든 줄 위에 이만큼 자리를 더 둠 (덧줄 음과 덜 겹치게)
const CHORD_ROOM = 18;
const CHORD_ABOVE = 30;                  // 맨 위 줄(오선, TAB만 보기는 TAB)에서 코드 글자 밑선까지

// 코드 기호를 쓸 y (글자 밑선): 맨 위 오선 위, TAB만 보기면 TAB 위
export const chordRowY = (m) => (m.staffLines ? m.staffLines[0] : m.tabLines[0]) - CHORD_ABOVE;

// 코드 기호 글자 폭 어림 (15px 굵은 글꼴): 마디가 좁아 이름끼리 겹치지 않게 마디 최소 폭에 씀
const charWidth = (ch) => (/[A-Z#]/.test(ch) ? 11.5 : /[()/.]/.test(ch) ? 6 : 9.5);
const CHORD_GAP = 12;
export const chordLabelWidth = (name) => [...name].reduce((a, ch) => a + charWidth(ch), 0);
// 음표 자리는 시간에 거의 비례하므로, 기호마다 "다음 기호(또는 마디 끝)까지의 시간 비율 × 폭"이 글자 폭보다 넓어야 함
const chordMinWidth = (measure) => {
  const chords = chordsOf(measure);
  if (chords.length === 0) return 0;
  const len = measureLength(measure);
  let need = 0;
  chords.forEach((c, i) => {
    const next = i + 1 < chords.length ? chords[i + 1].time : len;
    const share = Math.max(1, next - c.time) / len;
    need = Math.max(need, (chordLabelWidth(chordName(c)) + CHORD_GAP) / share);
  });
  return Math.round(need + MEASURE_PADDING);
};

// --- 한 마디를 VexFlow 음표로 ---

const buildMeasure = (measure, mIndex, view, tieInfo, notation) => {
  const showStaff = view !== VIEW_TAB;
  const showTab = view !== VIEW_STAFF;
  const ts = getTimeSig(measure);
  const events = measureEvents(measure);
  const specs = showStaff ? staffSpecs(notation) : [];

  // 오선마다 따로: 음표, 마디 안 붙임줄, 다음/앞 마디와 잇는 붙임줄, 칸 시작 시각 → 첫 음표(좌표용)
  const staffs = specs.map((spec) => ({ spec, notes: [], ties: [], tieStarts: [], tieEnds: [], unplaced: [], moved: [], firstAt: new Map() }));
  const tabNotes = [];
  const eventGeom = [];

  // 칸 하나를 기호 조각으로. 통째로 빈 마디(오선)는 박자와 상관없이 온쉼표 하나 (악보 관례)
  const isWholeRest = (evs) => evs.length === 1 && evs[0].kind === 'rest';
  const partsOf = (evs, ev) => (isWholeRest(evs) ? [{ ticks: ev.ticks, code: 'w', dots: 0 }] : splitDuration(ev.ticks));
  const tieOf = (ev) => (ev.kind === 'note' && ev.beat.tieId ? tieInfo[`${mIndex}-${ev.time}`] : null);
  const sortedNotes = (ev) => (ev.kind === 'note' ? [...ev.beat.notes].sort((a, b) => soundingPitch(a) - soundingPitch(b)) : []);

  // 오선보: 큰보표는 오선마다 자기 리듬(staffEvents), 높은음 오선 하나는 마디 리듬(events) 그대로
  staffs.forEach((st) => {
    const { spec } = st;
    const { accepts } = spec;
    const evs = notation.grand ? staffEvents(measure, accepts) : events;
    const wholeRest = isWholeRest(evs);
    evs.forEach((ev) => {
      // 이 칸에서 이 오선이 맡을 음 (없으면 쉼표)
      const mine = sortedNotes(ev).filter(accepts);
      const keys = mine.map((n) => vexKey(spec.written(soundingPitch(n))) + (n.mute ? '/x2' : ''));
      const idx = keys.map((_, k) => k);
      const rest = mine.length === 0;
      let first = null;
      let prev = null;
      partsOf(evs, ev).forEach((part) => {
        const note = rest
          ? new StaveNote({ clef: spec.clef, keys: [wholeRest ? spec.wholeRest : spec.rest], duration: `${part.code}r`, dots: part.dots, alignCenter: wholeRest })
          : new StaveNote({ clef: spec.clef, keys, duration: part.code, dots: part.dots, autoStem: true });
        if (part.dots) Dot.buildAndAttach([note], { all: true });
        // 편곡이 옥타브를 옮긴 음(from): 보라색, 기타로 칠 수 없는 음: 빨간색 (색은 테마에서 읽어야 하므로 draw에서 칠함)
        if (!rest) mine.forEach((n, k) => { if (n.from != null) st.moved.push({ note, index: k }); });
        if (!rest && notation.markUnplaced) {
          mine.forEach((n, k) => { if (n.string == null) st.unplaced.push({ note, index: k }); });
        }
        st.notes.push(note);
        if (prev && !rest) st.ties.push({ firstNote: prev, lastNote: note, firstIndexes: idx, lastIndexes: idx });
        if (!first) first = note;
        prev = note;
      });
      st.firstAt.set(ev.time, first);
      const tie = tieOf(ev);
      if (tie && !rest) {
        // 붙임줄은 앞/뒤 조각에도 있는 음만 (붙임줄 조각에 나중에 더한 음은 새로 친 음. 소리도 그렇게 냄)
        const linked = (ids) => {
          const ks = ids ? idx.filter((k) => ids.includes(noteId(mine[k]))) : idx;
          return { indexes: ks, ids: ks.map((k) => noteId(mine[k])) };
        };
        const next = tie.hasNext ? linked(tie.nextIds) : null;
        const back = tie.hasPrev ? linked(tie.prevIds) : null;
        if (next && next.indexes.length) st.tieStarts.push({ tieId: ev.beat.tieId, note: prev, ...next });
        if (back && back.indexes.length) st.tieEnds.push({ tieId: ev.beat.tieId, note: first, ...back });
      }
    });
  });

  // 큰보표를 오선보만 볼 때: 마디 리듬의 보이지 않는 칸. 두 오선 어디에도 그 시각에 시작하는 기호가 없는 칸(쉼표 자리)의
  // x를 잡는 데만 씀 (배치에만 넣고 그리지 않음). TAB이 보이면 TAB이 이 일을 함
  const useMarker = notation.grand && showStaff && !showTab;
  const markerNotes = [];

  events.forEach((ev) => {
    const parts = partsOf(events, ev);
    const tie = tieOf(ev);
    const isContinuation = !!(tie && tie.hasPrev);
    const notes = sortedNotes(ev);
    let tabFirst = null;
    let markerFirst = null;

    parts.forEach((part, pi) => {
      if (useMarker) {
        const g = new GhostNote({ duration: part.code, dots: part.dots });
        markerNotes.push(g);
        if (pi === 0) markerFirst = g;
      }
      if (showTab) {
        let tabNote;
        const placed = notes.filter((n) => n.string != null);
        if (placed.length === 0) {
          // 쉼표, 또는 줄에 놓인 음이 하나도 없는 칸 (TAB에는 빈자리)
          tabNote = new GhostNote({ duration: part.code, dots: part.dots });
        } else {
          tabNote = new TabNote({
            positions: placed.map((n) => ({ str: n.string, fret: fretOf(n) })),
            duration: part.code,
            dots: part.dots,
          }, view === VIEW_TAB);
          // 붙임줄로 이어진 뒷부분은 괄호로 (이미 친 음)
          if (pi > 0 || isContinuation) tabNote.setGhost(true);
        }
        tabNotes.push(tabNote);
        if (pi === 0) tabFirst = tabNote;
      }
    });

    // 편집용: 음마다 어느 오선에 있는지, 칸의 x를 잡을 기호 (이 시각에 시작하는 오선 기호, 음이 있는 오선 먼저.
    // 없으면 보이지 않는 칸. 같은 시각의 기호는 VexFlow가 같은 x에 둠)
    const noteStaff = notes.map((n) => staffs.findIndex((st) => st.spec.accepts(n)));
    const order = [...staffs.filter((_, k) => noteStaff.includes(k)), ...staffs];
    const staffNote = order.map((st) => st.firstAt.get(ev.time)).find(Boolean) || markerFirst;
    eventGeom.push({ time: ev.time, kind: ev.kind, notes, noteStaff, staffNote, tabNote: tabFirst });
  });

  const makeVoice = (tickables) => new Voice({ numBeats: ts.num, beatValue: ts.den }).setMode(Voice.Mode.SOFT).addTickables(tickables);
  const beamGroups = Beam.getDefaultBeamGroups(`${ts.num}/${ts.den}`);
  staffs.forEach((st) => {
    st.voice = makeVoice(st.notes);
    Accidental.applyAccidentals([st.voice], 'C');
    st.beams = Beam.generateBeams(st.notes, { groups: beamGroups });
  });
  const tabVoice = showTab ? makeVoice(tabNotes) : null;
  const tabBeams = view === VIEW_TAB
    ? Beam.generateBeams(tabNotes.filter((n) => n instanceof TabNote), { groups: beamGroups, stemDirection: -1 })
    : [];

  const markerVoice = useMarker ? makeVoice(markerNotes) : null;

  const voices = [...staffs.map((st) => st.voice), tabVoice, markerVoice].filter(Boolean);
  const formatter = new Formatter();
  voices.forEach((v) => formatter.joinVoices([v]));
  const minWidth = formatter.preCalculateMinTotalWidth(voices);

  return {
    mIndex, measure, ts, events, eventGeom, staffs, tabVoice, markerVoice, voices, formatter, tabBeams, minWidth,
  };
};

// 줄 머리 장식(음자리표, TAB 표시, 박자표)이 차지하는 폭
const headerWidth = (view, withTimeSig, ts, notation) => {
  const probe = (s) => s.getNoteStartX() - s.getX();
  let w = 0;
  if (view !== VIEW_TAB) {
    staffSpecs(notation).forEach((spec) => {
      const s = new Stave(0, 0, 500).addClef(spec.clef, 'default', spec.annotation);
      if (withTimeSig) s.addTimeSignature(`${ts.num}/${ts.den}`);
      w = Math.max(w, probe(s));
    });
  }
  if (view !== VIEW_STAFF) {
    const t = new TabStave(0, 0, 500).addTabGlyph();
    if (withTimeSig) t.addTimeSignature(`${ts.num}/${ts.den}`);
    w = Math.max(w, probe(t));
  }
  return w;
};

// 마디 중간에 박자가 바뀔 때 (줄 머리가 아닌 곳) 박자표가 차지하는 폭
const timeSigWidth = (view, ts) => {
  const s = view === VIEW_TAB ? new TabStave(0, 0, 500) : new Stave(0, 0, 500);
  const before = s.getNoteStartX();
  s.addTimeSignature(`${ts.num}/${ts.den}`);
  return s.getNoteStartX() - before;
};

// --- 붙임줄 조각 정보 ---
// { 'mIndex-time': { hasPrev, hasNext, prevIds, nextIds } }
//   hasPrev/hasNext: 같은 붙임줄(tieId)의 앞/뒤 조각이 있는지 (위치 기준: 마디 시작에서 출발하는 긴 음도 처리)
//   prevIds/nextIds: 바로 앞/뒤 조각에 있는 음(noteId). 붙임줄은 양쪽 조각에 다 있는 음끼리만 그림
//   (붙임줄 뒤 조각에 반주나 화음 쌓기로 음이 더해지면 조각마다 음 수가 달라짐)
export const tieInfoOf = (score) => {
  const starts = buildMeasureStarts(score);
  const groups = {};
  score.forEach((m, mIndex) => m.beats.forEach((b) => {
    if (b.tieId) (groups[b.tieId] ||= []).push({ key: `${mIndex}-${b.time}`, abs: starts[mIndex] + b.time, beat: b });
  }));
  const info = {};
  Object.values(groups).forEach((pieces) => {
    pieces.sort((a, b) => a.abs - b.abs);
    const min = pieces[0].abs;
    const max = pieces.at(-1).abs;
    const ids = (p) => (p ? p.beat.notes.map(noteId) : []);
    pieces.forEach((p, i) => {
      const before = pieces.slice(0, i).findLast((q) => q.abs < p.abs);
      const after = pieces.slice(i + 1).find((q) => q.abs > p.abs);
      info[p.key] = { hasPrev: p.abs > min, hasNext: p.abs < max, prevIds: ids(before), nextIds: ids(after) };
    });
  });
  return info;
};

// --- 전체 악보 ---
// tieInfo: tieInfoOf(score) (붙임줄 조각의 앞뒤). prevIds/nextIds가 없으면 조각의 음을 모두 이음
// 반환: { lines: [{ width, height, measures: [...], draw(ctx, colors) }] }
//
// 빠르게 다시 그리기: 편집 한 번은 보통 한 줄만 바꾼다. 그래서
//   - 마디 내용이 같으면 최소 폭을 다시 계산하지 않고 (widthCache)
//   - 줄에 들어간 마디들이 모두 같으면 그 줄을 통째로 재사용한다 (lineCache).
//   재사용된 줄은 같은 객체이므로 화면(ScoreView)도 그 줄은 다시 그리지 않는다.
const WIDTH_CACHE_LIMIT = 4000;
const widthCache = new Map();   // 마디 키 → 최소 폭
let lineCache = new Map();      // 줄 키 → 줄 (직전 engrave 결과만 보관)

// 마디 그림을 결정하는 모든 것: 보기, 위치, 내용, 붙임줄 앞뒤, 앞 마디와 박자가 다른지
const measureKey = (measure, mIndex, view, tieInfo, showSig, notation) => {
  const ties = measure.beats.filter((b) => b.tieId).map((b) => {
    const t = tieInfo[`${mIndex}-${b.time}`];
    // 앞뒤 조각의 음은 다른 마디에 있으므로 키에 같이 넣음 (앞 마디 음을 바꾸면 이 마디 붙임줄도 바뀜)
    return t ? `${b.time}:${t.hasPrev ? 1 : 0}${t.hasNext ? 1 : 0}:${t.prevIds || ''}:${t.nextIds || ''}` : '';
  }).join(',');
  // 코드 기호는 VexFlow 그림에 없고 마디 폭에만 영향 (글자 폭)
  const cw = chordMinWidth(measure);
  return `${view}|${modeOf(notation)}|${mIndex}|${showSig ? 1 : 0}|${JSON.stringify(measure.timeSig)}|${JSON.stringify(measure.beats)}|${ties}${cw ? `|c${cw}` : ''}`;
};

const modeOf = (notation) => `${notation.grand ? `g${notation.split}` : 't'}${notation.markUnplaced ? 'u' : ''}`;

// 마디 최소 폭: 4/4에 8분음표 8개가 있는 마디의 폭 (빈 마디, 온음표 하나뿐인 마디도 이만큼은 넓게. 박자와 상관없이 같음)
// 보기·오선보 종류마다 한 번 재서 기억. 음은 임시표·덧줄 없는 자리 (큰보표 B4, 높은음 기타 B3 = 2번 줄 개방현)
const referenceCache = new Map();
const referenceWidth = (view, notation) => {
  const key = `${view}|${modeOf(notation)}`;
  if (!referenceCache.has(key)) {
    const pitch = notation.grand ? 71 : 59;
    const beats = Array.from({ length: 8 }, (_, i) => ({ time: i * (TPQ / 2), duration: TPQ / 2, notes: [{ pitch, string: 2 }] }));
    const built = buildMeasure({ id: 0, timeSig: { num: 4, den: 4 }, beats }, 0, view, {}, notation);
    referenceCache.set(key, built.minWidth * SPACING_FACTOR + MEASURE_PADDING);
  }
  return referenceCache.get(key);
};

// theme: 테마가 바뀌면 줄을 새로 만들어 다시 그림 (한 번 그린 VexFlow 객체를 다른 색으로 또 그리지 않도록)
// notation: { grand, split } (오선보 종류, 위 DEFAULT_NOTATION 참고)
export const engrave = (score, view, tieInfo, theme = '', notation = DEFAULT_NOTATION, lineWidth = LINE_WIDTH) => {
  const sigs = score.map((m) => getTimeSig(m));
  const showSigs = sigs.map((ts, i) => i === 0 || !sameTimeSig(ts, sigs.at(i - 1)));
  const keys = score.map((m, i) => measureKey(m, i, view, tieInfo, showSigs.at(i), notation));

  // 이번에 새로 만든 마디 (폭 계산 때 만든 것을 그리기에서 그대로 씀)
  const fresh = new Map();
  const build = (i) => {
    if (!fresh.has(i)) fresh.set(i, buildMeasure(score.at(i), i, view, tieInfo, notation));
    return fresh.get(i);
  };

  // 마디마다 자연 폭 (줄 머리 장식 제외)
  if (widthCache.size > WIDTH_CACHE_LIMIT) widthCache.clear();
  const minMeasure = referenceWidth(view, notation);
  const natural = score.map((m, i) => {
    let minWidth = widthCache.get(keys.at(i));
    if (minWidth === undefined) {
      minWidth = build(i).minWidth;
      widthCache.set(keys.at(i), minWidth);
    }
    const extra = i > 0 && showSigs.at(i) ? timeSigWidth(view, sigs.at(i)) : 0;
    return Math.max(minMeasure, minWidth * SPACING_FACTOR + MEASURE_PADDING, chordMinWidth(m)) + extra;
  });

  // 마디를 통째로 줄에 채움
  const rows = [];
  let row = [];
  let used = 0;
  score.forEach((_, i) => {
    const first = row.length === 0;
    const head = first ? headerWidth(view, showSigs.at(i), sigs.at(i), notation) : 0;
    const w = natural.at(i) + head;
    if (!first && used + w > lineWidth) {
      rows.push(row);
      const head2 = headerWidth(view, showSigs.at(i), sigs.at(i), notation);
      row = [{ i, w: natural.at(i) + head2 }];
      used = natural.at(i) + head2;
      return;
    }
    row.push({ i, w });
    used += w;
  });
  if (row.length) rows.push(row);

  const showStaff = view !== VIEW_TAB;
  const showTab = view !== VIEW_STAFF;
  const specs = showStaff ? staffSpecs(notation) : [];
  const top = STAFF_TOP + CHORD_ROOM; // 코드 구역 띠는 기호가 없어도 늘 보이므로 자리도 늘 둠 (첫 코드를 넣을 때 악보가 밀리지 않게)
  const staffY = top;
  // 오선마다 맨 위 줄 y (큰보표는 두 개)
  const staffYs = specs.map((_, k) => top + k * GRAND_GAP);
  const tabY = showStaff ? staffYs.at(-1) + STAFF_TO_TAB : top;

  const nextCache = new Map();
  const lines = rows.map((items, lineIndex) => {
    const total = items.reduce((s, it) => s + it.w, 0);
    const isLast = lineIndex === rows.length - 1;
    // 줄 폭에 맞게 늘림 (마지막 줄은 너무 듬성해지지 않게 절반 이상 찼을 때만)
    const stretch = !isLast || total > lineWidth * 0.5 ? lineWidth / total : 1;

    const lineKey = `${theme}|${lineWidth}|${stretch}|${top}|${items.map((it) => keys.at(it.i)).join('\n')}`;
    const cached = lineCache.get(lineKey);
    if (cached) {
      nextCache.set(lineKey, cached);
      return cached;
    }

    // 붙임줄: 줄 안에서 시작과 끝이 다 있으면 온전히, 줄을 넘으면 반쪽씩 그림
    const openTies = {}; // tieId → { note, indexes }
    let x = 0;
    const lineTies = [];
    const measures = items.map((it, k) => {
      const b = build(it.i);
      const width = it.w * stretch;
      const firstInLine = k === 0;
      const showSig = showSigs.at(it.i);
      const sig = `${b.ts.num}/${b.ts.den}`;

      const staves = specs.map((spec, k) => {
        const st = new Stave(x, staffYs[k], width);
        if (firstInLine) st.addClef(spec.clef, 'default', spec.annotation);
        if (showSig) st.addTimeSignature(sig);
        return st;
      });
      const stave = staves[0] || null;
      let tabStave = null;
      if (showTab) {
        tabStave = new TabStave(x, tabY, width);
        if (firstInLine) tabStave.addTabGlyph();
        if (showSig) tabStave.addTimeSignature(sig);
      }
      // 오선보와 TAB의 음표 시작점을 맞춤 (장식 폭이 달라도 같은 x에 음표가 오게)
      const allStaves = [...staves, tabStave].filter(Boolean);
      const startX = Math.max(...allStaves.map((s) => s.getNoteStartX()));
      allStaves.forEach((s) => s.setNoteStartX(startX));
      const endX = allStaves.at(0).getNoteEndX();

      b.staffs.forEach((st, k) => st.voice.getTickables().forEach((n) => n.setStave(staves[k])));
      if (b.tabVoice) b.tabVoice.getTickables().forEach((n) => n.setStave(tabStave));
      if (b.markerVoice) b.markerVoice.getTickables().forEach((n) => n.setStave(staves[0]));

      // 큰보표: 줄 첫머리에 중괄호와 왼쪽 세로줄, 마디 끝 세로줄은 두 오선을 이어서
      const connectors = [];
      if (staves.length === 2) {
        if (firstInLine) {
          connectors.push(new StaveConnector(staves[0], staves[1]).setType(StaveConnector.type.BRACE));
          connectors.push(new StaveConnector(staves[0], staves[1]).setType(StaveConnector.type.SINGLE_LEFT));
        }
        connectors.push(new StaveConnector(staves[0], staves[1]).setType(StaveConnector.type.SINGLE_RIGHT));
      }
      b.formatter.format(b.voices, Math.max(10, endX - startX - 12));

      // 붙임줄 잇기 (오선마다 따로: 큰보표에서 위·아래 줄의 붙임줄은 서로 섞이지 않음)
      b.staffs.forEach((st, k) => {
        st.tieEnds.forEach((te) => {
          const id = `${k}:${te.tieId}`;
          const open = openTies[id];
          if (open) {
            // 같은 음끼리 짝지음 (VexFlow는 양쪽 개수가 같아야 함)
            const pairs = te.ids.map((nid, k) => [open.ids.indexOf(nid), te.indexes[k]]).filter(([a]) => a >= 0);
            if (pairs.length) {
              lineTies.push({
                firstNote: open.note, lastNote: te.note,
                firstIndexes: pairs.map(([a]) => open.indexes[a]), lastIndexes: pairs.map(([, b]) => b),
              });
            }
          } else {
            lineTies.push({ firstNote: null, lastNote: te.note, firstIndexes: te.indexes, lastIndexes: te.indexes });
          }
          delete openTies[id];
        });
        st.tieStarts.forEach((tsInfo) => {
          openTies[`${k}:${tsInfo.tieId}`] = { note: tsInfo.note, indexes: tsInfo.indexes, ids: tsInfo.ids };
        });
      });

      // 편집용 좌표: 칸마다 x, 시간 ↔ x 변환 점
      const len = measureLength(b.measure);
      const events = b.eventGeom.map((g) => {
        // 음표 머리/숫자의 가운데 x. 커서는 TAB이 있으면 TAB 숫자 기준
        const staffX = g.staffNote ? g.staffNote.getAbsoluteX() + 6 : null;
        const tabX = g.tabNote && showTab ? g.tabNote.getAbsoluteX() + 4 : null;
        // TAB 숫자 글자의 실제 가운데 (VexFlow는 숫자를 getAbsoluteX()를 가운데로 씀).
        // 숫자 위에 겹쳐 그리는 표시(선택, 옮긴 음)에만 씀. 커서·클릭은 tabX 그대로
        const tabTextX = g.tabNote && showTab ? g.tabNote.getAbsoluteX() : null;
        return {
          time: g.time,
          kind: g.kind,
          x: tabX ?? staffX ?? startX,
          staffX,
          tabX,
          tabTextX,
          notes: g.notes.map((n, ni) => {
            const k = g.noteStaff[ni];
            const st = staves[k];
            return {
            id: noteId(n),
            string: n.string,
            fret: fretOf(n),
            unplaced: notation.markUnplaced && n.string == null,
            from: n.from ?? null,
            staffY: st ? st.getYForNote(staffLine(specs[k].written(soundingPitch(n))) + specs[k].lineShift) : null,
            tabY: tabStave && n.string != null ? tabStave.getYForLine(n.string - 1) : null,
            };
          }),
        };
      });

      const result = {
        mIndex: b.mIndex,
        x0: x,
        x1: x + width,
        noteStartX: startX,
        noteEndX: endX,
        len,
        points: [...events.map((e) => ({ time: e.time, x: e.x })), { time: len, x: endX }],
        events,
        // 오선 영역 위·아래 끝 (큰보표는 위 오선 맨 위 줄 ~ 아래 오선 맨 아래 줄)
        staffLines: stave ? [stave.getYForLine(0), staves.at(-1).getYForLine(4)] : null,
        tabLines: tabStave ? [tabStave.getYForLine(0), tabStave.getYForLine(5)] : null,
        stave,
        staves,
        tabStave,
        connectors,
        built: b,
      };
      x += width;
      return result;
    });

    // 줄 끝에서 다음 줄로 넘어가는 붙임줄: 이 줄에서는 오른쪽 끝까지 반쪽만
    Object.values(openTies).forEach((open) => {
      lineTies.push({ firstNote: open.note, lastNote: null, firstIndexes: open.indexes, lastIndexes: open.indexes });
    });

    const lastStave = measures.at(-1).tabStave || measures.at(-1).staves.at(-1);
    const height = lastStave.getYForLine(lastStave.getNumLines() - 1) + BOTTOM_ROOM + (view === VIEW_TAB ? TAB_STEM_ROOM : 0)
      + (showStaff && !showTab ? 30 : 0);

    // 그리기 (colors: { ink, staff, page, danger, moved })
    const draw = (ctx, colors) => {
      ctx.setFillStyle(colors.ink);
      ctx.setStrokeStyle(colors.ink);
      ctx.setBackgroundFillStyle(colors.page);
      measures.forEach((m) => {
        [...m.staves, m.tabStave].filter(Boolean).forEach((s) => {
          s.setStyle({ strokeStyle: colors.staff, fillStyle: colors.ink });
          s.setContext(ctx).draw();
        });
        m.connectors.forEach((c) => {
          c.setStyle({ strokeStyle: colors.staff, fillStyle: colors.ink });
          c.setContext(ctx).draw();
        });
        m.built.staffs.forEach((st, k) => {
          st.moved.forEach(({ note, index }) => note.setKeyStyle(index, { fillStyle: colors.moved, strokeStyle: colors.moved }));
          st.unplaced.forEach(({ note, index }) => note.setKeyStyle(index, { fillStyle: colors.danger, strokeStyle: colors.danger }));
          st.voice.draw(ctx, m.staves[k]);
          st.beams.forEach((bm) => bm.setContext(ctx).draw());
          st.ties.forEach((t) => new StaveTie(t).setContext(ctx).draw());
        });
        if (m.built.tabVoice) m.built.tabVoice.draw(ctx, m.tabStave);
        m.built.tabBeams.forEach((bm) => bm.setContext(ctx).draw());
      });
      lineTies.forEach((t) => new StaveTie(t).setContext(ctx).draw());
    };

    const line = { width: lineWidth, height, measures, draw };
    nextCache.set(lineKey, line);
    return line;
  });

  lineCache = nextCache;
  return { lines, staffY, tabY };
};

// 마디 안 시간 → x (칸 사이는 직선으로 이음)
export const timeToX = (m, time) => {
  const pts = m.points;
  if (time <= pts[0].time) return pts[0].x;
  for (let i = 1; i < pts.length; i++) {
    const a = pts.at(i - 1);
    const b = pts.at(i);
    if (time <= b.time) return a.x + ((time - a.time) / (b.time - a.time || 1)) * (b.x - a.x);
  }
  return pts.at(-1).x;
};

// 마디 안 x → 시간 (timeToX의 반대)
export const xToTime = (m, x) => {
  const pts = m.points;
  if (x <= pts[0].x) return pts[0].time;
  for (let i = 1; i < pts.length; i++) {
    const a = pts.at(i - 1);
    const b = pts.at(i);
    if (x <= b.x) return a.time + ((x - a.x) / (b.x - a.x || 1)) * (b.time - a.time);
  }
  return pts.at(-1).time;
};
