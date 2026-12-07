// 녹음 지연 맞추기 창 (MIC_PLAN.md 4단계): 상태 줄 "녹음 지연" 버튼으로 엶
//
// 녹음한 음(건반·마이크)이 칸보다 늦게 들어가면 늘리고, 일찍 들어가면 줄임. 바꾸는 즉시 다음 녹음부터 씀 (App이 브라우저에 기억).
// 슬라이더(←→ 0.01초) + 숫자 칸(직접 입력, ↑↓ 0.01초), "0으로", "닫기". Esc·Enter = 닫기. 창이 열려 있는 동안 편집 단축키는 App이 막는다.

import { useEffect, useRef, useState } from 'react';
import { MAX_RECORD_LATENCY, RECORD_LATENCY_STEP, clampRecordLatency } from '../lib/audio';

const RecordLatencyDialog = ({ value, onChange, onClose }) => {
  const dialogRef = useRef(null);
  // 숫자 칸에 입력하는 동안의 글자("-", "0." 같은 중간 상태 포함). null이면 저장된 값을 보여줌
  const [text, setText] = useState(null);
  // 열리면 슬라이더에 포커스 (←→로 바로 조절)
  useEffect(() => {
    const el = dialogRef.current;
    if (el) (el.querySelector('input[type="range"]') || el).focus();
  }, []);
  const set = (v) => { setText(null); onChange(clampRecordLatency(v)); };
  const typeText = (t) => {
    setText(t);
    const n = Number(t);
    if (t.trim() !== '' && Number.isFinite(n)) onChange(clampRecordLatency(n));
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape' || (e.key === 'Enter' && e.target.tagName !== 'BUTTON')) { e.preventDefault(); onClose(); }
  };

  return (
    <div className="help-backdrop" onClick={onClose}>
      <div className="latency-dialog" role="dialog" aria-modal="true" aria-label="녹음 지연" tabIndex={-1} ref={dialogRef}
        onClick={e => e.stopPropagation()} onKeyDown={onKeyDown}>
        <h2>녹음 지연</h2>
        <div className="latency-dialog-row" title="녹음한 음이 칸보다 늦게 들어가면 늘리고, 일찍 들어가면 줄임">
          <input className="latency-dialog-slider" type="range" min={-MAX_RECORD_LATENCY} max={MAX_RECORD_LATENCY} step={RECORD_LATENCY_STEP}
            value={value} aria-label="녹음 지연 (초)" onChange={e => set(e.target.value)} />
          <input className="input-box latency-dialog-input" type="text" inputMode="decimal" aria-label="녹음 지연 (초) 숫자"
            value={text ?? value.toFixed(2)}
            onChange={e => typeText(e.target.value)}
            onBlur={() => setText(null)}
            onKeyDown={e => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); set(value + (e.key === 'ArrowUp' ? 1 : -1) * RECORD_LATENCY_STEP); }
            }} />
          초
        </div>
        <div className="latency-dialog-buttons">
          <button className="tool-button" onClick={() => set(0)}>0으로</button>
          <button className="tool-button latency-dialog-ok" onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
};

export default RecordLatencyDialog;
