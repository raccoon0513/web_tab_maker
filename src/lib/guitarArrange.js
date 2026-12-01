// 기타 편곡 1단계: 칠 수 없는 음을 칠 수 있게 바꾼다 (솔로 핑거스타일 기준)
//
// 쓰는 곳: 원곡 → 기타 악보 변환, "기타용으로 정리" (악기 전환은 음을 바꾸지 않으므로 쓰지 않음)
// 순서
//   1. 음역 맞추기 (foldRange): 기타 음역(E2 ~ E6 = 1번 줄 24프렛) 밖의 음을 옥타브 단위로 안으로 옮긴다.
//      옮긴 음에는 from(원래 음 높이)을 남겨 화면에서 다른 색으로 보이고, 줄 정보는 지운다(높이가 바뀌어 맞지 않음).
//      옮겼더니 같은 비트의 다른 음과 높이가 같아지면 옮긴 음을 뺀다 (같은 소리 두 번).
//      한계: 음 하나씩 옮기므로 E2를 지나 내려가는 베이스(F2 E2 D2 C2)는 중간에서 한 옥타브 뛴다 (D3 C3)
//   2. 손에 맞추기: assignStrings 편곡 모드. 한 비트 최대 4음, 손가락 4개.
//      손 모양이 나쁘면 가운데 음부터 빼고, 베이스는 빼기 전에 한 옥타브 올려 보고(멜로디가 높을 때), 멜로디는 거의 빼지 않는다
//      (자세한 규칙과 값은 stringPlacement.js의 ARRANGE_COST)
// 원본은 그대로 두고 새 악보를 돌려준다. 이미 정리한 악보를 다시 정리해도 바뀌지 않는다.

import { assignStrings, MOVED_MARK as MOVED } from './stringPlacement.js';
import { STANDARD_TUNING, MAX_FRET, LOWEST_PITCH } from './guitar.js';

export const HIGHEST_PITCH = STANDARD_TUNING[1] + MAX_FRET; // E6

// 음역 맞추기. 반환: { measures, moved: 옮긴 음 수, merged: 옮겨서 겹쳐 뺀 음 수 } (붙임줄 조각도 각각 셈)
export const foldRange = (measures, low = LOWEST_PITCH, high = HIGHEST_PITCH) => {
  let moved = 0;
  let merged = 0;
  const out = measures.map((m) => ({
    ...m,
    beats: m.beats.map((b) => {
      const kept = [];
      const pitches = new Set(b.notes.filter((n) => !n.mute && n.pitch >= low && n.pitch <= high).map((n) => n.pitch));
      b.notes.forEach((n) => {
        if (n.mute || (n.pitch >= low && n.pitch <= high)) { kept.push({ ...n }); return; }
        let p = n.pitch;
        while (p < low) p += 12;
        while (p > high) p -= 12;
        if (pitches.has(p)) { merged += 1; return; }
        pitches.add(p);
        const note = { ...n, pitch: p, from: n.from ?? n.pitch, [MOVED]: true };
        delete note.string;
        kept.push(note);
        moved += 1;
      });
      return { ...b, notes: kept };
    }),
  }));
  return { measures: out, moved, merged };
};

// 기타용으로 정리. options: { maxNotes: 한 비트 최대 음 수 (기본 4) }
// 반환: { measures, moved: 옮긴 음 수, dropped: 뺀 음 수 } (붙임줄 조각도 각각 셈)
export const arrangeForGuitar = (measures, options = {}) => {
  const folded = foldRange(measures);
  const placed = assignStrings(folded.measures, STANDARD_TUNING, { arrange: true, maxNotes: options.maxNotes });
  let moved = 0;
  placed.measures.forEach((m) => m.beats.forEach((b) => b.notes.forEach((n) => {
    if (n[MOVED]) { moved += 1; delete n[MOVED]; }
  })));
  return { measures: placed.measures, moved, dropped: folded.merged + placed.dropped };
};
