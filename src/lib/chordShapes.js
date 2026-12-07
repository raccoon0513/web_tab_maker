// 기타 코드 모양 (CHORD_MODE_PLAN.md 5장). 코드 책 자료를 옮기지 않고 직접 계산한다.
//
//   모양 = { key, label, pattern, bassString, bassFret, frets, base, open }
//     frets[s] (s = 1~6, 1 = 가장 가는 줄): 누르는 프렛 (0 = 개방현), 치지 않는 줄은 null
//     pattern: 6번 줄부터 적은 운지 ('x32010', 두 자리 프렛이 있으면 'x-10-12-12-12-10')
//     base: 그림의 첫 프렛 (1이면 너트를 그림, 아니면 옆에 "3fr")
//   근음 줄 모양: 6·5·4번 줄에서 근음(슬래시 코드는 베이스음)을 맨 아래 음으로 하고,
//     손 폭(누르는 프렛 차이 3, 개방현 제외) 안에서 구성음을 모두 칠 수 있는 운지. 손 자리마다 가장 좋은 것.
//   개방 코드: 3프렛 안에서 개방현을 쓰는 운지 (C, A, G, E, D 모양 같은 것). 있으면 목록 맨 앞이고 기본값.
//   목록 순서: 개방 코드, 6번 줄, 5번 줄, 4번 줄 (줄 안에서는 낮은 프렛부터).

import { STANDARD_TUNING } from './guitar.js';
import { qualityOf, pitchClassOf, isNoteName, NC } from './chords.js';

const SPAN = 3;             // 누르는 프렛끼리의 최대 차이 (4프렛 손 폭)
const MAX_SHAPE_FRET = 15;  // 이보다 높은 프렛은 쓰지 않음
const BASS_STRINGS = [6, 5, 4];
const PER_STRING = 3;       // 한 줄에 보여 줄 모양 수

// 꼭 있어야 하는 음과 빼도 되는 음 (pc). 4음 이상 코드의 완전5도, 11·13 코드의 9도, 11 코드의 3도는 빼도 됨
const toneSets = (chord) => {
  const q = qualityOf(chord.quality);
  const rootPc = pitchClassOf(chord.root);
  const required = new Set();
  const optional = new Set();
  q.intervals.forEach((iv) => {
    const pc = (rootPc + iv) % 12;
    const omit = (iv === 7 && q.intervals.length >= 4)
      || (iv === 14 && ['11', 'm11', '13'].includes(q.id))
      || (iv === 4 && q.id === '11');
    (omit ? optional : required).add(pc);
  });
  required.forEach((pc) => optional.delete(pc));
  return { required, optional, all: new Set([...required, ...optional]) };
};

const patternOf = (frets) => {
  const cells = [6, 5, 4, 3, 2, 1].map((s) => (frets[s] == null ? 'x' : String(frets[s])));
  return cells.some((c) => c.length > 1) ? cells.join('-') : cells.join('');
};

// 손가락 수: 가장 낮은 프렛에 여러 음이 있고 그 사이 줄이 모두 눌려 있으면 한 손가락(바레)
//   frets: { 줄 번호: 프렛 또는 null } (반주 만들기도 멜로디와 같이 잡을 수 있는지 볼 때 씀)
export const fingersOf = (frets) => {
  const pressed = [1, 2, 3, 4, 5, 6].filter((s) => frets[s] != null && frets[s] > 0);
  if (pressed.length === 0) return 0;
  const minF = Math.min(...pressed.map((s) => frets[s]));
  const atMin = pressed.filter((s) => frets[s] === minF);
  if (atMin.length >= 2) {
    const hi = Math.max(...atMin);
    const lo = Math.min(...atMin);
    let barre = true;
    for (let s = lo; s <= hi; s += 1) if (frets[s] == null || frets[s] < minF) barre = false;
    if (barre) return 1 + pressed.filter((s) => frets[s] > minF).length;
  }
  return pressed.length;
};

// 한 근음 줄·근음 프렛·손 자리(w ~ w+3)에서 가장 좋은 운지 (없으면 null). allowOpen이면 개방현도 씀
//   점수: 치는 줄이 많을수록 좋음, 가운데 비는 줄·빠진 음·손가락 수·같은 높이 겹침은 깎음,
//   근음(베이스)이 누르는 프렛 중 가장 낮은 자리(검지·바레)면 조금 더함
const bestInWindow = (tones, bs, bf, w, tuning, allowOpen) => {
  const bassPitch = tuning[bs] + bf;
  const strings = [];
  for (let s = bs - 1; s >= 1; s -= 1) strings.push(s);
  const options = strings.map((s) => {
    const opts = [null];
    if (allowOpen && tuning[s] > bassPitch && tones.all.has(tuning[s] % 12)) opts.push(0);
    for (let f = Math.max(1, w); f <= Math.min(w + SPAN, MAX_SHAPE_FRET); f += 1) {
      const pitch = tuning[s] + f;
      if (pitch > bassPitch && tones.all.has(pitch % 12)) opts.push(f);
    }
    return opts;
  });
  let best = null;
  const frets = { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null };
  frets[bs] = bf;
  const visit = (i) => {
    if (i === strings.length) {
      const sounding = [1, 2, 3, 4, 5, 6].filter((s) => frets[s] != null);
      const pcs = new Set(sounding.map((s) => (tuning[s] + frets[s]) % 12));
      for (const pc of tones.required) if (!pcs.has(pc)) return;
      if (fingersOf(frets) > 4) return;
      const pressed = sounding.filter((s) => frets[s] > 0).map((s) => frets[s]);
      if (pressed.length && Math.max(...pressed) - Math.min(...pressed) > SPAN) return;
      // 가운데 비는 줄(치는 줄 사이의 x)은 치기 어려움
      const top = Math.min(...sounding);
      let innerMutes = 0;
      for (let s = top; s <= bs; s += 1) if (frets[s] == null) innerMutes += 1;
      let missingOptional = 0;
      tones.optional.forEach((pc) => { if (!pcs.has(pc)) missingOptional += 1; });
      const pitches = sounding.map((s) => tuning[s] + frets[s]);
      const unisons = pitches.length - new Set(pitches).size;
      const fingers = fingersOf(frets);
      const indexOnBass = bf > 0 && pressed.length && bf === Math.min(...pressed) ? 2 : 0;
      const score = sounding.length * 10 - innerMutes * 12 - missingOptional * 4 - unisons * 8 - fingers - w * 0.05 + indexOnBass;
      if (!best || score > best.score) {
        best = { frets: { ...frets }, score, fingers, usesOpen: sounding.some((s) => frets[s] === 0) };
      }
      return;
    }
    options[i].forEach((f) => { frets[strings[i]] = f; visit(i + 1); });
    frets[strings[i]] = null;
  };
  visit(0);
  return best;
};

const makeShape = (frets, bs, bf, open, tuning) => {
  const pressed = [1, 2, 3, 4, 5, 6].map((s) => frets[s]).filter((f) => f != null && f > 0);
  const maxF = pressed.length ? Math.max(...pressed) : 0;
  const minF = pressed.length ? Math.min(...pressed) : 0;
  const base = maxF <= 4 ? 1 : minF;
  const pattern = patternOf(frets);
  return {
    key: `${bs}:${pattern}`,
    label: open ? '개방 코드' : `${bs}번 줄 ${bf === 0 ? '개방' : `${bf}프렛`}`,
    pattern,
    bassString: bs,
    bassFret: bf,
    frets,
    base,
    open,
    lowestPitch: tuning[bs] + bf,
  };
};

// 코드의 모양 목록 (N.C.이거나 근음이 없으면 빈 목록)
export const guitarShapes = (chord, tuning = STANDARD_TUNING) => {
  if (!chord || chord.quality === NC || !isNoteName(chord.root) || !qualityOf(chord.quality)) return [];
  const tones = toneSets(chord);
  const bassPc = chord.bass ? pitchClassOf(chord.bass) : pitchClassOf(chord.root);
  const found = [];
  BASS_STRINGS.forEach((bs) => {
    const first = ((bassPc - tuning[bs]) % 12 + 12) % 12;
    for (let bf = first; bf <= MAX_SHAPE_FRET - 1; bf += 12) {
      const windows = bf === 0 ? [1] : [];
      for (let w = Math.max(1, bf - SPAN); bf > 0 && w <= bf; w += 1) windows.push(w);
      windows.forEach((w) => {
        // 낮은 자리(3프렛 안)에서는 개방현을 쓰는 운지와 안 쓰는 운지(바레 등)를 따로 찾음
        [false, ...(w <= 3 ? [true] : [])].forEach((allowOpen) => {
          const r = bestInWindow(tones, bs, bf, w, tuning, allowOpen);
          if (r) found.push({ ...r, bs, bf });
        });
      });
    }
  });
  // 개방 코드: 개방현을 하나 이상 쓰고 3프렛 안. 베이스가 개방현이거나, 손가락 3개 이하거나,
  // 같은 자리의 개방현 없는 운지보다 손가락이 적을 때만 (Bb의 x10331처럼 바레 x13331보다 나을 것 없는 것은 뺌)
  const isOpen = (r) => r.usesOpen && [1, 2, 3, 4, 5, 6].every((s) => r.frets[s] == null || r.frets[s] <= 3);
  const closedFingers = (r) => Math.min(...found.filter((c) => c.bs === r.bs && c.bf === r.bf && !c.usesOpen).map((c) => c.fingers));
  const openBest = found.filter(isOpen)
    .filter((r) => r.bf === 0 || r.fingers <= 3 || r.fingers < closedFingers(r))
    .sort((a, b) => b.score - a.score)[0];
  const shapes = [];
  const seen = new Set();
  if (openBest) {
    const sh = makeShape(openBest.frets, openBest.bs, openBest.bf, true, tuning);
    shapes.push(sh);
    seen.add(sh.pattern);
  }
  BASS_STRINGS.forEach((bs) => {
    const mine = found.filter((r) => r.bs === bs).sort((a, b) => b.score - a.score);
    const picked = [];
    mine.forEach((r) => {
      const sh = makeShape(r.frets, bs, r.bf, false, tuning);
      sh.score = r.score;
      if (seen.has(sh.pattern) || picked.length >= PER_STRING) return;
      // 가장 좋은 것보다 많이 나쁜 운지(음이 둘 이상 적음)는 빼서 목록을 짧게
      if (picked.length && r.score < mine[0].score - 15) return;
      seen.add(sh.pattern);
      picked.push(sh);
    });
    shapes.push(...picked.sort((a, b) => a.bassFret - b.bassFret));
  });
  return shapes;
};

// 모양 → 악보에 넣을 음 [{ pitch, string }] (굵은 줄부터)
export const shapeNotes = (shape, tuning = STANDARD_TUNING) => [6, 5, 4, 3, 2, 1]
  .filter((s) => shape.frets[s] != null)
  .map((s) => ({ pitch: tuning[s] + shape.frets[s], string: s }));

// 줄별 프렛 { 1~6: 프렛 또는 null }로 만든 모양 (악보에 적힌 운지). 맨 아래 음의 줄이 근음 줄 자리.
// key는 'custom:x32010', custom = true. 치는 줄이 없거나 프렛이 이상하면 null
export const shapeFromFrets = (frets, tuning = STANDARD_TUNING) => {
  if (!frets || typeof frets !== 'object') return null;
  const clean = { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null };
  for (let s = 1; s <= 6; s += 1) {
    const f = frets[s];
    if (f == null) continue;
    if (!Number.isInteger(f) || f < 0 || f > 24) return null;
    clean[s] = f;
  }
  const sounding = [6, 5, 4, 3, 2, 1].filter((s) => clean[s] != null);
  if (sounding.length === 0) return null;
  const bs = sounding[0];
  const sh = makeShape(clean, bs, clean[bs], false, tuning);
  return { ...sh, key: `custom:${sh.pattern}`, label: '악보 운지', custom: true };
};

// 악보 한 열의 음(줄이 있는 음, 뮤트는 치지 않는 줄)으로 만든 모양. 줄 없는 음이 있거나 치는 음이 없으면 null
export const shapeFromNotes = (notes, tuning = STANDARD_TUNING) => {
  const frets = {};
  for (const n of notes) {
    if (n.mute) continue;
    if (n.string == null || n.pitch == null) return null;
    frets[n.string] = n.pitch - tuning[n.string];
  }
  return shapeFromFrets(frets, tuning);
};

// 음 목록 [{ string, pitch }]이 이 모양과 같은 줄·높이인지
export const sameShapeNotes = (shape, notes, tuning = STANDARD_TUNING) => {
  const want = shapeNotes(shape, tuning).map((n) => `${n.string}:${n.pitch}`).sort();
  const got = notes.filter((n) => n.string != null && !n.mute).map((n) => `${n.string}:${n.pitch}`).sort();
  return want.length === got.length && want.every((k, i) => k === got[i]);
};
