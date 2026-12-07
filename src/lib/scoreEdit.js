// 구간 편집: 지우기(자리 유지 / 당기기), 자리 만들기, 복사·붙여넣기
//
// 악보는 마디마다 비트를 따로 들고 있지만, 구간 편집은 곡 전체를 한 줄의 시간표로 보는 편이 쉽다.
//   flatten: 마디 → [{ abs: 곡 처음부터의 tick, beat }]
//   layout : [{ abs, beat }] → 마디 (마디의 박자표는 그대로. 마디 경계를 걸치는 비트는 잘라서 붙임줄로)
// 구간은 [start, end) 절대 tick. "구간 안의 비트" = 시작이 구간 안에 있는 비트.
// 붙임줄(tieId) 묶음은 한 음이다: 첫 조각이 지워지면 묶음 전체가 지워지고,
// 일부 조각만 지워지면 남은 조각들은 붙임줄을 풀어 따로 친 음이 된다.

import { buildMeasureStarts, makeMeasure, getTimeSig } from './scoreModel.js';
import { noteOnString, lowestFretString, STANDARD_TUNING, MAX_FRET } from './guitar.js';

let tieCounter = 0;
const newTieId = () => `e${Date.now().toString(36)}-${(tieCounter += 1)}`;

const copyBeat = (beat) => ({ ...beat, notes: beat.notes.map((n) => ({ ...n })) });
// 객체에서 key 하나를 뺀 사본
const without = (obj, key) => { const out = { ...obj }; delete out[key]; return out; };

export const flatten = (measures) => {
  const starts = buildMeasureStarts(measures);
  const items = [];
  measures.forEach((m, mi) => m.beats.forEach((b) => items.push({ abs: starts[mi] + b.time, beat: copyBeat(b) })));
  return items.sort((a, b) => a.abs - b.abs);
};

// 원래 마디 틀(박자표)을 유지하며 다시 나눔. 뒤로 넘치면 마지막 박자표로 마디를 늘림
export const layout = (measures, items) => {
  const out = measures.map((m) => ({ ...m, beats: [] }));
  if (out.length === 0) out.push(makeMeasure(1));
  const lastEnd = items.reduce((mx, it) => Math.max(mx, it.abs + it.beat.duration), 0);
  let starts = buildMeasureStarts(out);
  while (starts.at(-1) < lastEnd) {
    out.push(makeMeasure(out.length + 1, getTimeSig(out.at(-1))));
    starts = buildMeasureStarts(out);
  }
  const measureAt = (t) => {
    let i = 0;
    while (i + 1 < out.length && starts[i + 1] <= t) i += 1;
    return i;
  };
  items.forEach(({ abs, beat }) => {
    const pieces = [];
    let t = abs;
    let rest = beat.duration;
    while (rest > 0) {
      const mi = measureAt(t);
      const part = Math.min(rest, starts[mi + 1] - t);
      pieces.push({ mi, time: t - starts[mi], duration: part });
      t += part;
      rest -= part;
    }
    const tieId = pieces.length > 1 ? (beat.tieId || newTieId()) : beat.tieId;
    pieces.forEach((p) => {
      const b = { ...copyBeat(beat), time: p.time, duration: p.duration };
      if (tieId) b.tieId = tieId; else delete b.tieId;
      out[p.mi].beats.push(b);
    });
  });
  out.forEach((m) => m.beats.sort((a, b) => a.time - b.time));
  return out;
};

const inRange = (abs, start, end) => abs >= start && abs < end;

// 구간 안의 비트를 뺀 나머지. 붙임줄 묶음 처리 포함 (위 설명)
const removeInRange = (items, start, end) => {
  const firstAbs = new Map(); // tieId → 첫 조각 위치
  items.forEach(({ abs, beat }) => {
    if (beat.tieId && !(firstAbs.has(beat.tieId) && firstAbs.get(beat.tieId) <= abs)) firstAbs.set(beat.tieId, abs);
  });
  const wholeGone = new Set();
  const broken = new Set();
  items.forEach(({ abs, beat }) => {
    if (!beat.tieId || !inRange(abs, start, end)) return;
    if (inRange(firstAbs.get(beat.tieId), start, end)) wholeGone.add(beat.tieId);
    else broken.add(beat.tieId);
  });
  return items
    .filter(({ abs, beat }) => !inRange(abs, start, end) && !(beat.tieId && wholeGone.has(beat.tieId)))
    .map((it) => {
      if (it.beat.tieId && broken.has(it.beat.tieId)) return { ...it, beat: without(it.beat, 'tieId') };
      return it;
    });
};

// 구간의 음만 지움 (자리 유지 = Backspace)
export const clearRange = (measures, start, end) => layout(measures, removeInRange(flatten(measures), start, end));

// 구간을 지우고 뒤의 음을 그만큼 앞으로 당김 (Delete). 앞에서 구간 안까지 울리던 비트는 구간 앞에서 끊음
export const deleteRange = (measures, start, end) => {
  const len = end - start;
  const items = removeInRange(flatten(measures), start, end).map(({ abs, beat }) => {
    if (abs >= end) return { abs: abs - len, beat };
    if (abs < start && abs + beat.duration > start) {
      // 구간 안까지 울리던 길이(sustain)도 구간 앞에서 끝나게
      const notes = beat.notes.map((n) => {
        return !n.sustain || abs + n.sustain <= start ? n : without(n, 'sustain');
      });
      return { abs, beat: { ...beat, duration: start - abs, notes } };
    }
    return { abs, beat };
  });
  return layout(measures, items);
};

// at 위치에 len만큼 빈자리를 만들고 뒤의 음을 민다
export const insertSpace = (measures, at, len) =>
  layout(measures, flatten(measures).map(({ abs, beat }) => ({ abs: abs >= at ? abs + len : abs, beat })));

// --- 복사·붙여넣기 ---

// 구간을 클립보드 내용으로: { length, items: [{ offset, beat }] }. 붙임줄 묶음은 구간 안 조각만 (묶음 표시는 유지)
export const copyRange = (measures, start, end) => ({
  length: end - start,
  items: flatten(measures).filter(({ abs }) => inRange(abs, start, end)).map(({ abs, beat }) => ({ offset: abs - start, beat })),
});

// 붙여넣을 음을 기존 비트에 합침
//   피아노: 같은 높이가 없으면 더함. 기타: 같은 줄의 기존 음은 붙여넣는 음으로 바뀜.
//   줄 없는 음을 기타 악보에 붙이면 빈 줄 중 가장 낮은 프렛 (없으면 줄 없이 = 빨간 음)
//   비트 길이는 기존 것을 유지하고, 붙여넣는 음이 더 길면 그 음만 길게 울림(sustain)
const mergeNotes = (target, incoming, incomingDuration, isPiano, tuning) => {
  const notes = target.notes.map((n) => ({ ...n }));
  incoming.forEach((src) => {
    const n = { ...src };
    const own = n.sustain || incomingDuration;
    delete n.sustain;
    if (own > target.duration) n.sustain = own;
    if (isPiano) {
      if (n.mute) return;
      if (!notes.some((x) => !x.mute && x.pitch === n.pitch)) notes.push(n);
      return;
    }
    if (n.string == null && !n.mute) {
      const s = lowestFretString(n.pitch, (k) => !noteOnString({ notes }, k), tuning);
      if (s) n.string = s;
      else if (notes.some((x) => x.string == null && x.pitch === n.pitch)) return;
    }
    if (n.string != null) {
      const i = notes.findIndex((x) => x.string === n.string);
      if (i >= 0) notes.splice(i, 1);
    }
    notes.push(n);
  });
  return { ...target, notes };
};

// 클립보드를 at 위치부터 붙여넣음 (같은 순간의 기존 비트와 합침). 붙임줄 표시는 새 이름으로
export const pasteAt = (measures, at, clip, { isPiano = false, tuning = STANDARD_TUNING } = {}) => {
  const items = flatten(measures);
  const tieMap = new Map();
  clip.items.forEach(({ offset, beat }) => {
    const abs = at + offset;
    const pasted = copyBeat(beat);
    if (pasted.tieId) {
      if (!tieMap.has(pasted.tieId)) tieMap.set(pasted.tieId, newTieId());
      pasted.tieId = tieMap.get(pasted.tieId);
    }
    if (!isPiano) {
      // 기타 악보에 넣을 수 없는 줄 정보(그 줄로 못 치는 높이)는 지움
      pasted.notes = pasted.notes.map((n) => {
        if (n.mute || n.string == null) return n;
        const fret = n.pitch - tuning[n.string];
        return fret >= 0 && fret <= MAX_FRET ? n : without(n, 'string');
      });
    }
    let target = items.find((it) => it.abs === abs);
    if (!target) {
      target = { abs, beat: { ...pasted, notes: [] } };
      items.push(target);
    }
    target.beat = mergeNotes(target.beat, pasted.notes, pasted.duration, isPiano, tuning);
  });
  return layout(measures, items.sort((a, b) => a.abs - b.abs));
};

// 음 하나를 abs 위치에 ticks 길이로 넣음 (마이크 녹음, MIC_PLAN.md 4장). 합치는 규칙은 붙여넣기와 같음:
// 같은 순간 비트가 있으면 그 비트에 더함(비트 길이는 그대로, 더 길면 sustain), 기타는 빈 줄 중 가장 낮은 프렛, 마디를 넘으면 붙임줄
export const addNoteAt = (measures, abs, ticks, pitch, opts) =>
  pasteAt(measures, abs, { length: ticks, items: [{ offset: 0, beat: { time: 0, duration: ticks, notes: [{ pitch }] } }] }, opts);

// 구간을 바로 뒤에 복제 (Ctrl+D): 구간 끝에 같은 길이만큼 자리를 만들어 뒤를 밀고, 거기에 구간 내용을 붙임
export const duplicateRange = (measures, start, end, opts) =>
  pasteAt(insertSpace(measures, end, end - start), end, copyRange(measures, start, end), opts);

// 커서 자리 비트의 소리 길이 (붙임줄 묶음이면 묶음 전체). 없으면 0
export const beatSpanAt = (measures, abs) => {
  const items = flatten(measures);
  const here = items.find((it) => it.abs === abs);
  if (!here) return 0;
  if (!here.beat.tieId) return here.beat.duration;
  return items.filter((it) => it.beat.tieId === here.beat.tieId && it.abs >= abs).reduce((mx, it) => Math.max(mx, it.abs + it.beat.duration), 0) - abs;
};

// abs의 비트가 붙임줄 묶음의 뒤 조각이면 그 묶음의 첫 조각 위치, 아니면 abs 그대로
export const tieStartAt = (measures, abs) => {
  const items = flatten(measures);
  const here = items.find((it) => it.abs === abs);
  if (!here || !here.beat.tieId) return abs;
  return items.filter((it) => it.beat.tieId === here.beat.tieId).reduce((mn, it) => Math.min(mn, it.abs), abs);
};

// abs 다음에 시작하는 비트 위치 (없으면 Infinity)
export const nextBeatAfter = (measures, abs) => {
  const it = flatten(measures).find((x) => x.abs > abs);
  return it ? it.abs : Infinity;
};
