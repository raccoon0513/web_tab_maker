// 기타 줄 자동 배치: 줄이 없는 음을 어느 줄 몇 프렛에 놓을지 곡 전체를 보고 정한다
//
// 쓰는 곳: 악기 전환(피아노 → 기타), 원곡 → 기타 악보 변환.
// 음 높이는 바꾸지 않는다 (칠 수 없는 음은 줄 없이 남김 = 화면에 빨간색). 옥타브 옮기기·화음 줄이기는 "편곡"에서 따로.
//
// 규칙
//   1. 이미 칠 수 있는 줄에 놓인 음은 그대로 (사용자가 고른 줄, MIDI 줄 정보). 이 음들이 손 위치의 기준점
//   2. 붙임줄로 이어진 음은 앞 조각과 같은 줄
// 점수 (작을수록 좋음). 비트마다 따로가 아니라 곡 전체에서 합이 가장 작은 배치를 고른다 (동적 계획법)
//   - 손 폭: 개방현을 뺀 가장 낮은/높은 프렛 차이. 3까지 자연스러움, 4는 손 벌림(감점), 5 이상은 거의 불가(큰 감점)
//   - 손 이동: 손은 4프렛 너비의 창(window)으로 본다. 다음 음들이 창 안이면 0, 벗어나면 창을 옮긴 거리만큼
//     (개방현·뮤트만 치는 비트는 손이 그대로)
//   - 울리는 줄: 앞 비트의 음이 아직 울리는(sustain, 붙임줄) 줄에 다른 음을 놓으면 감점 (기타는 줄마다 한 소리라 끊김)
//   - 낮은 포지션: 다른 조건이 같으면 낮은 프렛 쪽
//   - 줄이 모자라 음을 빼야 하면 높은 음일수록 빼기 싫어함 (멜로디를 지킴).
//     보통 가장 낮은 음이 빠지지만, 손 모양이 훨씬 좋아지면 가운데 음이 빠지기도 함 (베이스가 남음)
// 울리는 줄은 바로 앞 비트만 본다 (그보다 앞 비트에서 길게 울리는 음은 놓칠 수 있음).

import { buildMeasureStarts } from './scoreModel.js';
import { STANDARD_TUNING, STRING_COUNT, MAX_FRET, playableOn } from './guitar.js';

export const PLACEMENT_COST = Object.freeze({
  NATURAL_WIDTH: 3,   // 이 폭까지는 감점 없음 (예: 5~8프렛)
  STRETCH: 3,         // 폭 4 (손 벌림)
  OVER_WIDTH: 50,     // 폭 5 이상: 4를 넘는 한 칸마다
  MOVE: 1,            // 손 창을 한 프렛 옮길 때마다
  HEIGHT: 0.15,       // 손 위치(가장 낮은 누르는 프렛) 한 프렛마다
  RING: 6,            // 울리는 줄에 다른 음을 놓을 때마다
  DROP_PITCH: 0.5,    // 음을 뺄 때 그 음 높이(반음)마다: 높은 음일수록 빼기 싫음
});
const HAND_SPAN = PLACEMENT_COST.NATURAL_WIDTH; // 손 창 = [H, H + 3]
const MAX_CANDIDATES = 60;                      // 비트마다 남기는 후보 수 (계산량 제한)

const widthCost = (w) => {
  if (w <= PLACEMENT_COST.NATURAL_WIDTH) return 0;
  if (w === PLACEMENT_COST.NATURAL_WIDTH + 1) return PLACEMENT_COST.STRETCH;
  return PLACEMENT_COST.STRETCH + (w - PLACEMENT_COST.NATURAL_WIDTH - 1) * PLACEMENT_COST.OVER_WIDTH;
};

// 비트 하나의 후보들: 줄 없는 음(rest)을 빈 줄에 놓는 방법. 최대한 많이 놓는 것만 남김
const buildCandidates = (fixed, rest, tuning) => {
  const used = new Set(fixed.map((n) => n.string));
  const fixedFrets = fixed.filter((n) => !n.mute).map((n) => n.pitch - tuning[n.string]);
  const options = rest.map((n) => {
    const list = [];
    for (let s = 1; s <= STRING_COUNT; s++) {
      const fret = n.pitch - tuning[s];
      if (!used.has(s) && fret >= 0 && fret <= MAX_FRET) list.push({ s, fret });
    }
    return list;
  });

  const results = [];
  let bestPlaced = -1;
  const assign = new Array(rest.length).fill(null);
  const taken = new Set();
  const walk = (i, placed) => {
    if (placed + (rest.length - i) < bestPlaced) return; // 더 많이 놓을 수 없으면 그만
    if (i === rest.length) {
      if (placed > bestPlaced) { bestPlaced = placed; results.length = 0; }
      results.push(assign.slice());
      return;
    }
    options[i].forEach(({ s, fret }) => {
      if (taken.has(s)) return;
      taken.add(s); assign[i] = { s, fret };
      walk(i + 1, placed + 1);
      taken.delete(s); assign[i] = null;
    });
    walk(i + 1, placed); // 이 음은 빼기
  };
  walk(0, 0);

  return results.map((a) => {
    const frets = fixedFrets.concat(a.filter(Boolean).map((x) => x.fret)).filter((f) => f > 0);
    const lo = frets.length ? Math.min(...frets) : null;
    const hi = frets.length ? Math.max(...frets) : null;
    let local = frets.length ? widthCost(hi - lo) + lo * PLACEMENT_COST.HEIGHT : 0;
    a.forEach((x, i) => { if (!x) local += rest[i].pitch * PLACEMENT_COST.DROP_PITCH; });
    return { assign: a, lo, hi, local };
  }).sort((x, y) => x.local - y.local).slice(0, MAX_CANDIDATES);
};

// 손 창 [H, H+3]을 lo~hi를 덮도록 가장 적게 옮긴 새 H
const moveHand = (H, lo, hi) => {
  if (lo == null) return H;             // 누르는 음이 없으면 그대로
  if (H == null) return lo;             // 처음
  if (hi - lo > HAND_SPAN) return lo;   // 창보다 넓은 손 모양: 검지를 가장 낮은 프렛에
  return Math.min(Math.max(H, hi - HAND_SPAN), lo);
};

// 악보를 기타로 바꿀 때 줄 배치 (원본은 그대로, 새 악보를 돌려줌)
//   반환: { measures, unplaced: 줄 없이 남은 음 개수 (붙임줄 조각도 각각 셈) }
export const assignStrings = (measures, tuning = STANDARD_TUNING) => {
  const out = measures.map((m) => ({ ...m, beats: m.beats.map((b) => ({ ...b, notes: b.notes.map((n) => ({ ...n })) })) }));
  const starts = buildMeasureStarts(out);
  const slots = [];
  out.forEach((m, mi) => m.beats.forEach((beat) => slots.push({ beat, start: starts[mi] + beat.time })));
  slots.sort((a, b) => a.start - b.start);

  // 붙임줄: 같은 tieId의 첫 조각만 정하고, 뒤 조각은 앞 조각을 따름. 울림은 마지막 조각 끝까지
  const tieEnd = new Map();
  slots.forEach(({ beat, start }) => {
    if (beat.tieId) tieEnd.set(beat.tieId, Math.max(tieEnd.get(beat.tieId) || 0, start + beat.duration));
  });
  const tiePrev = new Map();
  const decisions = [];
  slots.forEach((slot) => {
    const { beat } = slot;
    if (beat.tieId && tiePrev.has(beat.tieId)) slot.follows = tiePrev.get(beat.tieId);
    else decisions.push(slot);
    if (beat.tieId) tiePrev.set(beat.tieId, slot);
  });

  // 비트마다 고정 음 / 놓을 음 / 후보
  decisions.forEach((slot) => {
    const used = new Set();
    slot.fixed = [];
    slot.rest = [];
    slot.other = []; // 줄이 겹친 뮤트 등 다룰 수 없는 음은 그대로
    slot.beat.notes.forEach((n) => {
      if (playableOn(n, tuning) && !used.has(n.string)) { used.add(n.string); slot.fixed.push(n); }
      else if (n.mute) slot.other.push(n);
      else slot.rest.push(n);
    });
    slot.rest.sort((a, b) => b.pitch - a.pitch);
    slot.cands = buildCandidates(slot.fixed, slot.rest, tuning);
  });

  // 후보가 이 순간 울리고 있는 줄들: 줄 → { pitch, end }
  const ringOf = (slot, cand) => {
    const ring = new Map();
    const endOf = (n) => {
      const own = slot.start + (n.sustain || slot.beat.duration);
      return slot.beat.tieId ? Math.max(own, tieEnd.get(slot.beat.tieId)) : own;
    };
    slot.fixed.forEach((n) => ring.set(n.string, { pitch: n.mute ? null : n.pitch, end: endOf(n) }));
    cand.assign.forEach((x, i) => { if (x) ring.set(x.s, { pitch: slot.rest[i].pitch, end: endOf(slot.rest[i]) }); });
    return ring;
  };

  // 동적 계획법: 후보마다 (누적 점수, 앞 후보, 손 위치)
  let prevSlot = null;
  decisions.forEach((slot) => {
    slot.dp = slot.cands.map((cand) => {
      if (!prevSlot) return { cost: cand.local, from: -1, hand: moveHand(null, cand.lo, cand.hi) };
      let best = null;
      prevSlot.cands.forEach((pc, pi) => {
        const p = prevSlot.dp[pi];
        const hand = moveHand(p.hand, cand.lo, cand.hi);
        const move = p.hand == null || hand == null ? 0 : Math.abs(hand - p.hand) * PLACEMENT_COST.MOVE;
        let ring = 0;
        if (cand.assign.some(Boolean)) {
          const ringing = pc.ringCache || (pc.ringCache = ringOf(prevSlot, pc));
          cand.assign.forEach((x, i) => {
            const r = x && ringing.get(x.s);
            if (r && r.end > slot.start && r.pitch !== slot.rest[i].pitch) ring += PLACEMENT_COST.RING;
          });
        }
        const cost = p.cost + cand.local + move + ring;
        if (!best || cost < best.cost) best = { cost, from: pi, hand };
      });
      return best;
    });
    prevSlot = slot;
  });

  // 가장 좋은 길을 거꾸로 따라가며 적용
  if (decisions.length) {
    let k = decisions.at(-1).dp.reduce((bi, d, i, arr) => (d.cost < arr[bi].cost ? i : bi), 0);
    for (let i = decisions.length - 1; i >= 0; i--) {
      const slot = decisions[i];
      slot.choice = slot.cands[k];
      k = slot.dp[k].from;
    }
  }

  let unplaced = 0;
  const strip = (n) => { const plain = { ...n }; delete plain.string; return plain; };
  // 순서: 정해진 음, 새로 놓은 음, 빨간 음 (몇 번을 다시 배치해도 같은 결과가 되도록)
  decisions.forEach((slot) => {
    const placed = [];
    const red = [];
    slot.rest.forEach((n, i) => {
      const x = slot.choice.assign[i];
      if (x) placed.push({ ...strip(n), string: x.s });
      else { unplaced += 1; red.push(strip(n)); }
    });
    slot.beat.notes = [...slot.fixed, ...placed, ...red, ...slot.other];
  });

  // 붙임줄 뒤 조각: 앞 조각에서 같은 음의 줄을 그대로. 없는 음은 빈 줄 중 가장 낮은 프렛
  slots.filter((s) => s.follows).forEach((slot) => {
    const prevNotes = slot.follows.beat.notes;
    const used = new Set();
    const notes = slot.beat.notes.map((n) => {
      const same = prevNotes.find((p) => (n.mute ? p.mute && p.string === n.string : !p.mute && p.pitch === n.pitch));
      if (same && same.string == null && !n.mute) { unplaced += 1; return strip(n); } // 앞 조각이 빨간 음이면 이것도
      if (same && same.string != null && !used.has(same.string)) {
        used.add(same.string);
        return n.mute ? { ...n } : { ...strip(n), string: same.string };
      }
      return null;
    });
    slot.beat.notes = notes.map((n, i) => {
      if (n) return n;
      const orig = slot.beat.notes[i];
      if (orig.mute) return { ...orig };
      let best = null;
      for (let s = 1; s <= STRING_COUNT; s++) {
        const fret = orig.pitch - tuning[s];
        if (!used.has(s) && fret >= 0 && fret <= MAX_FRET && (!best || fret < best.fret)) best = { s, fret };
      }
      if (best) { used.add(best.s); return { ...strip(orig), string: best.s }; }
      unplaced += 1;
      return strip(orig);
    });
    // 앞 조각과 같은 순서로 (앞 조각에 없는 음은 뒤에)
    const order = (n) => {
      const i = prevNotes.findIndex((p) => (n.mute ? p.mute && p.string === n.string : !p.mute && p.pitch === n.pitch));
      return i < 0 ? prevNotes.length : i;
    };
    slot.beat.notes.sort((a, b) => order(a) - order(b));
  });

  return { measures: out, unplaced };
};
