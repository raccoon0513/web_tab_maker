// 기타 전용 지식: 튜닝, 줄·프렛과 음높이의 관계, 빈 줄 찾기
//
// 악보 데이터는 악기를 모르는 "음높이(MIDI 번호)"를 기준으로 저장하고,
// 기타에서 어느 줄로 칠지는 노트의 string에 메모해 둔다. 프렛은 저장하지 않고 여기서 계산한다.
// (피아노를 추가할 때는 같은 자리에 piano.js를 두고 손 배정 같은 지식을 넣는다)

// 스탠다드 튜닝: 줄 번호(1 = 가장 가는 줄) → 개방현 음높이
export const STANDARD_TUNING = Object.freeze({ 1: 64, 2: 59, 3: 55, 4: 50, 5: 45, 6: 40 });
export const STRING_COUNT = 6;
export const MAX_FRET = 24;
export const LOWEST_PITCH = STANDARD_TUNING[6]; // E2

export const pitchOf = (string, fret, tuning = STANDARD_TUNING) => tuning[string] + fret;

// 노트의 프렛 (뮤트는 'X', 줄이 없는 음은 null)
export const fretOf = (note, tuning = STANDARD_TUNING) => {
  if (note.string == null) return null;
  return note.mute ? 'X' : note.pitch - tuning[note.string];
};

// 비트(같은 순간에 치는 음들)에서 그 줄에 있는 노트
export const noteOnString = (beat, string) => beat.notes.find((n) => n.string === string);

// 이 음높이를 칠 수 있는 줄 중, 비어 있고 프렛이 가장 낮은 줄 (없으면 null)
//   isFree(string): 그 줄이 비어 있는지 (여러 비트를 함께 따질 때 호출하는 쪽에서 정함)
export const lowestFretString = (pitch, isFree, tuning = STANDARD_TUNING) => {
  let best = null;
  let bestFret = Infinity;
  for (let s = 1; s <= STRING_COUNT; s++) {
    const fret = pitch - tuning[s];
    if (fret >= 0 && fret <= MAX_FRET && fret < bestFret && isFree(s)) {
      best = s;
      bestFret = fret;
    }
  }
  return best;
};

// --- 음 하나를 가리키는 이름 ---
// 한 비트 안에서 음을 구별: 기타 줄에 놓인 음은 줄 번호로, 줄이 없는 음(피아노에서 넣은 음)은 음 높이로.
// 선택·삭제·이동이 이 이름으로 음을 찾는다
export const noteId = (note) => (note.string != null ? `s${note.string}` : `p${note.pitch}`);
export const findNoteById = (beat, id) => beat.notes.find((n) => noteId(n) === id);

// 줄에 놓여 있고, 그 줄로 칠 수 있는 음인지 (프렛 0~24)
export const playableOn = (note, tuning) => {
  if (note.string == null || !tuning[note.string]) return false;
  if (note.mute) return true;
  const fret = note.pitch - tuning[note.string];
  return fret >= 0 && fret <= MAX_FRET;
};

// 줄 자동 배치(assignStrings)는 곡 전체를 보고 정하므로 stringPlacement.js에 있다
