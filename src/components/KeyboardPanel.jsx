// 입력 모드 아래쪽 건반 패널 (Cubase의 가상 키보드처럼)
//
//   [옥타브 바]  피아노 88건반 전체(A0~C8). 지금 칠 수 있는 범위를 밝게.
//                클릭하거나 끌면 그 옥타브로 이동 (Shift+←/→와 같은 일)
//   [건반 한 줄] 컴퓨터 키보드로 칠 수 있는 범위(아랫줄 Z의 C ~ 윗줄 P의 E) 전체.
//                C 건반에는 옥타브 이름(C3, C4…). 어느 컴퓨터 키인지는 표시하지 않음
//                (같은 음을 내는 키, 예를 들어 / 와 E는 같은 건반이 눌림)
//   건반을 클릭하면 그 음을 입력. Ctrl+클릭은 커서를 그대로 두고 음만 더함 (화음 쌓기)

import { useRef } from 'react';

const LOWEST = 21;   // A0
const HIGHEST = 108; // C8
const BLACK = new Set([1, 3, 6, 8, 10]);
const isBlack = (p) => BLACK.has(((p % 12) + 12) % 12);
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (p) => `${SHARP_NAMES[p % 12]}${Math.floor(p / 12) - 1}`;

// 옥타브 바에 그릴 흰 건반 목록 (52개)과 각 음의 x 위치(0~1)
const WHITES = [];
for (let p = LOWEST; p <= HIGHEST; p += 1) if (!isBlack(p)) WHITES.push(p);
const xOf = (pitch) => WHITES.indexOf(isBlack(pitch) ? pitch - 1 : pitch) / WHITES.length;
const xEndOf = (pitch) => (WHITES.indexOf(isBlack(pitch) ? pitch + 1 : pitch) + 1) / WHITES.length;

export const WHITE_KEY_WIDTH = 40;
const BLACK_KEY_WIDTH = 24;

export default function KeyboardPanel({
  low, high, activePitches, octave, minOctave, maxOctave, onOctaveChange,
  usableRange, onKeyPress, onKeyRelease,
}) {
  const barRef = useRef(null);
  const dragRef = useRef(false);

  // 건반 배치: 흰 건반은 나란히, 검은 건반은 두 흰 건반 경계에 걸침
  const whites = [];
  const blacks = [];
  for (let p = low; p <= high; p += 1) {
    if (isBlack(p)) blacks.push({ pitch: p, x: whites.length * WHITE_KEY_WIDTH - BLACK_KEY_WIDTH / 2 });
    else whites.push({ pitch: p, x: whites.length * WHITE_KEY_WIDTH });
  }
  const width = whites.length * WHITE_KEY_WIDTH;

  // 바의 x 위치 → 그 자리의 C가 시작이 되도록
  const octaveAt = (clientX) => {
    const r = barRef.current.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    const white = WHITES[Math.min(WHITES.length - 1, Math.floor(ratio * WHITES.length))];
    return Math.min(maxOctave, Math.max(minOctave, Math.floor(white / 12) - 1));
  };
  const onBarDown = (e) => {
    dragRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    onOctaveChange(octaveAt(e.clientX));
  };
  const onBarMove = (e) => { if (dragRef.current) onOctaveChange(octaveAt(e.clientX)); };
  const onBarUp = () => { dragRef.current = false; };

  const keyProps = (pitch) => ({
    role: 'button',
    'aria-label': noteName(pitch),
    'data-pitch': pitch,
    onPointerDown: (e) => { e.preventDefault(); onKeyPress(pitch, e.ctrlKey || e.metaKey); },
    onPointerUp: () => onKeyRelease(pitch),
    onPointerLeave: () => onKeyRelease(pitch),
  });

  return (
    <div className="key-panel">
      <div
        className="octave-bar"
        style={{ width }}
        ref={barRef}
        onPointerDown={onBarDown}
        onPointerMove={onBarMove}
        onPointerUp={onBarUp}
        role="slider"
        aria-label="입력 옥타브"
        aria-valuemin={minOctave}
        aria-valuemax={maxOctave}
        aria-valuenow={octave}
        aria-valuetext={`C${octave}부터`}
        title="클릭하거나 끌어서 옥타브 바꾸기 (Shift+← →)"
      >
        {/* 기타로 칠 수 없는 범위는 흐리게 */}
        {usableRange && (
          <>
            <div className="octave-out-of-range" style={{ left: 0, width: `${xOf(usableRange[0]) * 100}%` }} />
            <div className="octave-out-of-range" style={{ left: `${xEndOf(usableRange[1]) * 100}%`, right: 0 }} />
          </>
        )}
        {WHITES.filter((p) => p % 12 === 0 && p < HIGHEST).map((p) => (
          <div key={p} className="octave-tick" style={{ left: `${xOf(p) * 100}%` }}>
            <span className="octave-tick-label">{noteName(p)}</span>
          </div>
        ))}
        <div className="octave-window" style={{ left: `${xOf(low) * 100}%`, width: `${(xEndOf(Math.min(high, HIGHEST)) - xOf(low)) * 100}%` }} />
      </div>

      <div className="piano-keys" style={{ width }}>
        {whites.map(({ pitch, x }) => (
          <div key={pitch} className={`white-key${activePitches.has(pitch) ? ' down' : ''}${pitch > HIGHEST ? ' off' : ''}`}
            style={{ left: x, width: WHITE_KEY_WIDTH }} {...keyProps(pitch)}>
            {pitch % 12 === 0 && <span className="key-note">{noteName(pitch)}</span>}
          </div>
        ))}
        {blacks.map(({ pitch, x }) => (
          <div key={pitch} className={`black-key${activePitches.has(pitch) ? ' down' : ''}${pitch > HIGHEST ? ' off' : ''}`}
            style={{ left: x, width: BLACK_KEY_WIDTH }} {...keyProps(pitch)} />
        ))}
      </div>
    </div>
  );
}
