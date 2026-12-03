// 악보 → 음 목록 (시작·끝 tick과 채널). MIDI 내보내기와 기타 솔로 편곡(악보에서 바로)이 같이 쓴다.
//
// MIDI 라이브러리(@tonejs/midi)를 부르지 않는 작은 파일로 따로 둔다
// (Node 계산 테스트에서 guitarReduce.js가 이걸 쓸 때 브라우저용 라이브러리를 끌고 오지 않게).
//
// 기타 채널 관례 (자세한 것은 midiExport.js): 1~6 = 1~6번 줄(줄 없는 음은 1), 7 = 뮤트(음 높이 = 그 줄 개방현). 피아노는 전부 1.

import { buildMeasureStarts } from './scoreModel.js';
import { STANDARD_TUNING, STRING_COUNT, noteId } from './guitar.js';

export const MUTE_CHANNEL = 7; // 사람이 보는 채널 번호 (1~16)

// 악보의 음을 시작·끝(우리 tick)과 채널이 붙은 목록으로 펼침. 붙임줄로 이어진 같은 음은 하나로 합침
export const scoreToNoteEvents = (measures, instrument = 'guitar') => {
  const starts = buildMeasureStarts(measures);
  const isGuitar = instrument !== 'piano';
  const events = [];
  const tied = new Map(); // `${tieId}|${noteId}` → 이어 붙일 수 있는 마지막 음

  measures.forEach((m, mi) => {
    m.beats.forEach((b) => {
      const abs = starts[mi] + b.time;
      b.notes.forEach((n) => {
        if (n.mute && !isGuitar) return; // 피아노에는 뮤트가 없음
        const length = n.sustain || b.duration;
        const key = b.tieId ? `${b.tieId}|${noteId(n)}` : null;
        const prev = key && tied.get(key);
        if (prev && prev.end >= abs) {
          // 붙임줄: 앞 음에 이어지면 다시 치지 않고 길이만 늘림
          prev.end = Math.max(prev.end, abs + length);
          return;
        }
        let channel = 1;
        let pitch = n.pitch;
        if (isGuitar && n.mute) {
          channel = MUTE_CHANNEL;
          pitch = STANDARD_TUNING[n.string];
        } else if (isGuitar && n.string >= 1 && n.string <= STRING_COUNT) {
          channel = n.string;
        }
        const ev = { channel, pitch, start: abs, end: abs + length };
        events.push(ev);
        if (key) tied.set(key, ev);
      });
    });
  });
  return events;
};
