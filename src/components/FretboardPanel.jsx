// TAB 입력 모드 아래쪽 기타 지판 (입력 모드의 피아노 건반 자리)
//
//   줄 6개(위 = 1번 줄) × 프렛 0~24. 맨 왼쪽 칸은 개방현(0프렛), 그 오른쪽 굵은 선이 너트.
//   칸을 클릭하면 그 줄·프렛을 커서 자리에 입력하고 그 줄이 현재 줄이 됨. Ctrl+클릭은 자동 전진을 하지 않음.
//   현재 줄은 바탕을 칠하고, 커서 자리 비트에 이미 있는 음은 점(프렛 숫자)으로, 뮤트는 개방현 칸에 X로 보여 줌.
//   3·5·7·9·15·17·19·21프렛에 점 하나, 12·24프렛에 점 둘 (기타 지판의 자개 표시처럼).

import { STANDARD_TUNING, STRING_COUNT, MAX_FRET } from '../lib/guitar';

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const SINGLE_MARKS = new Set([3, 5, 7, 9, 15, 17, 19, 21]);
const DOUBLE_MARKS = new Set([12, 24]);
const FRETS = Array.from({ length: MAX_FRET + 1 }, (_, f) => f);
const STRINGS = Array.from({ length: STRING_COUNT }, (_, i) => i + 1);

// notesAtCursor: [{ string, fret }] (뮤트는 fret = 'X')
export default function FretboardPanel({ currentString, notesAtCursor, onPick }) {
  const atCursor = new Map(notesAtCursor.map((n) => [n.string, n.fret]));
  return (
    <div className="fret-panel">
      <div className="fretboard" role="grid" aria-label="기타 지판">
        {STRINGS.map((s) => FRETS.map((f) => {
          const here = atCursor.get(s);
          const classes = ['fret-cell'];
          if (f === 0) classes.push('is-open');
          if (s === currentString) classes.push('is-current-string');
          const pitch = STANDARD_TUNING[s] + f;
          return (
            <div key={`${s}-${f}`} className={classes.join(' ')} data-string={s} data-fret={f}
              role="button" aria-label={`${s}번 줄 ${f}프렛 (${SHARP_NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1})`}
              title={`${s}번 줄 ${f}프렛 (Ctrl+클릭: 커서 그대로)`}
              onPointerDown={(e) => { e.preventDefault(); onPick(s, f, e.ctrlKey || e.metaKey); }}>
              <span className="fret-string-line" style={{ height: 1 + (s - 1) * 0.35 }} />
              {here === f && <span className="fret-dot">{f}</span>}
              {f === 0 && here === 'X' && <span className="fret-mute">X</span>}
              {s === 3 && SINGLE_MARKS.has(f) && <span className="fret-inlay" />}
              {(s === 2 || s === 4) && DOUBLE_MARKS.has(f) && <span className="fret-inlay" />}
            </div>
          );
        }))}
      </div>
      <div className="fret-numbers" aria-hidden="true">
        {FRETS.map((f) => (
          <span key={f} className={`fret-number${SINGLE_MARKS.has(f) || DOUBLE_MARKS.has(f) ? ' is-marked' : ''}`}>{f}</span>
        ))}
      </div>
    </div>
  );
}
