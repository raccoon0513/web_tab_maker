// MIDI 원곡(source) → 피아노 악보
//
// 원곡은 음마다 시작 tick과 길이만 있는 "녹음" 같은 데이터다. 악보는 마디와 박자 격자 위에
// "같은 순간에 치는 음 묶음(비트)"이 차례로 놓인 구조라 다음 순서로 바꾼다.
//   1. 고른 트랙의 음을 합침 (드럼 제외는 화면에서 기본값으로)
//   2. 시작과 끝을 가장 가까운 격자(8분/16분/32분)에 맞춤 (퀀타이즈)
//   3. 시작이 같은 음끼리 한 비트로 묶음
//        비트 길이 = 묶음에서 가장 짧은 음, 단 다음 비트 시작을 넘지 않게
//        그보다 긴 음은 sustain(그 음만 따로 울리는 길이)으로 → 소리와 튜토에는 길게, 오선보에는 다음 음까지
//   4. 마디를 넘는 비트는 쪼개고 붙임줄(tieId)로 이음
//   - 템포: 악보는 BPM이 하나뿐이라 첫 템포. 박자: 마디마다 MIDI의 박자 변화를 따름
//   - 세기(velocity)는 악보에 없으므로 버림
//
// 원곡의 tick은 가져올 때 이미 TPQ(4분음표 = 48) 단위로 바뀌어 있다.

import { TPQ, timeSigLength, TIME_SIG_DENOMINATORS, MAX_TIME_SIG_NUM, makeMeasure } from './scoreModel.js';

export const GRID_CHOICES = [
  { id: 8, label: '8분음표', ticks: TPQ / 2 },
  { id: 16, label: '16분음표', ticks: TPQ / 4 },
  { id: 32, label: '32분음표', ticks: TPQ / 8 },
];
export const DEFAULT_GRID = 16;

const BPM_MIN = 20;
const BPM_MAX = 400;

// 편집기가 다룰 수 있는 박자표만 (아니면 4/4)
const usableSig = (ts) => (ts && ts.num >= 1 && ts.num <= MAX_TIME_SIG_NUM && TIME_SIG_DENOMINATORS.includes(ts.den)
  ? { num: ts.num, den: ts.den }
  : { num: 4, den: 4 });

// 원곡의 박자 변화를 따라 마디 시작 tick과 박자를 만듦 (endTick을 덮을 때까지)
const buildMeasureGrid = (timeSignatures, endTick) => {
  const sigs = [...timeSignatures].sort((a, b) => a.tick - b.tick);
  const sigAt = (tick) => {
    let cur = sigs[0];
    sigs.forEach((s) => { if (s.tick <= tick) cur = s; });
    return usableSig(cur);
  };
  const grid = [];
  let t = 0;
  do {
    const timeSig = sigAt(t);
    grid.push({ start: t, timeSig, length: timeSigLength(timeSig) });
    t += grid.at(-1).length;
  } while (t < endTick);
  return grid;
};

// options: { trackIds: 변환할 트랙 id 목록, grid: 8 | 16 | 32 }
// 반환: { measures, bpm, noteCount, tempoChanges }
export const sourceToScore = (source, { trackIds, grid = DEFAULT_GRID }) => {
  const step = (GRID_CHOICES.find((g) => g.id === grid) || GRID_CHOICES[1]).ticks;
  const q = (tick) => Math.round(tick / step) * step;

  // 1~2. 합치고 격자에 맞춤. 같은 시작·같은 높이는 하나로 (긴 쪽)
  const byKey = new Map();
  source.tracks.filter((t) => trackIds.includes(t.id)).forEach((track) => {
    track.notes.forEach((n) => {
      const start = q(n.tick);
      const end = Math.max(start + step, q(n.tick + n.duration));
      const key = `${start}:${n.pitch}`;
      const prev = byKey.get(key);
      if (!prev || prev.end < end) byKey.set(key, { pitch: n.pitch, start, end });
    });
  });
  const notes = [...byKey.values()];

  // 3. 시작이 같은 음끼리 묶음
  const groups = new Map();
  notes.forEach((n) => {
    if (!groups.has(n.start)) groups.set(n.start, []);
    groups.get(n.start).push(n);
  });
  const onsets = [...groups.keys()].sort((a, b) => a - b);

  const lastEnd = notes.reduce((m, n) => Math.max(m, n.end), 0);
  const measureGrid = buildMeasureGrid(source.timeSignatures, Math.max(lastEnd, 1));
  const measures = measureGrid.map((g, i) => makeMeasure(i + 1, g.timeSig));
  const measureIndexAt = (tick) => {
    let idx = 0;
    measureGrid.forEach((g, i) => { if (g.start <= tick) idx = i; });
    return idx;
  };

  let tieCounter = 0;
  onsets.forEach((start, oi) => {
    const group = groups.get(start).sort((a, b) => a.pitch - b.pitch);
    const nextOnset = oi + 1 < onsets.length ? onsets[oi + 1] : Infinity;
    const shortest = Math.min(...group.map((n) => n.end - n.start));
    const length = Math.min(shortest, nextOnset - start);
    const beatNotes = group.map((n) => {
      const own = n.end - n.start;
      return own > length ? { pitch: n.pitch, sustain: own } : { pitch: n.pitch };
    });

    // 4. 마디를 넘으면 쪼개서 붙임줄로
    const pieces = [];
    let t = start;
    while (t < start + length) {
      const mi = measureIndexAt(t);
      const g = measureGrid[mi];
      const pieceEnd = Math.min(start + length, g.start + g.length);
      pieces.push({ mi, time: t - g.start, duration: pieceEnd - t });
      t = pieceEnd;
    }
    const tieId = pieces.length > 1 ? `midi-${tieCounter += 1}` : null;
    pieces.forEach((p) => {
      measures[p.mi].beats.push({
        time: p.time,
        duration: p.duration,
        notes: beatNotes.map((n) => ({ ...n })),
        ...(tieId ? { tieId } : {}),
      });
    });
  });

  const firstBpm = source.tempos.length ? source.tempos[0].bpm : 120;
  const bpm = Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(firstBpm)));
  const tempoChanges = source.tempos.filter((t, i) => i > 0 && Math.round(t.bpm) !== Math.round(source.tempos[i - 1].bpm)).length;

  return { measures, bpm, noteCount: notes.length, tempoChanges };
};
