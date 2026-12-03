// 피아노 → 기타로 바꿀 때 묻는 창: 그대로 / 칠 수 있게 / 솔로 편곡 (+ 솔로 편곡 세부)
//
// 원곡 패널의 "기타 변환" 옵션과 같은 설정을 쓰고, 여기서 고른 값도 함께 기억한다 (App의 guitarOptions).
// 편집기 악보에는 트랙이 없어서 멜로디·베이스는 자동 (그 순간 가장 높은 음 / 가장 낮은 음).
// Esc = 취소, Enter = 바꾸기 (버튼에 포커스가 있으면 그 버튼). 창이 열려 있는 동안 편집 단축키는 App이 막는다.

import { useEffect, useRef, useState } from 'react';
import { GUITAR_MODES, BASS_RHYTHMS, CHORD_NOTE_CHOICES, CHORD_SPANS } from '../lib/guitarReduce';

const GuitarSwitchDialog = ({ options, onConfirm, onCancel }) => {
  const dialogRef = useRef(null);
  // 열리면 고른 편곡 방식에 포커스: 방향키로 방식을 바꾸고 Enter로 바로 바꿀 수 있게 (div의 autoFocus는 포커스가 안 감)
  useEffect(() => {
    const el = dialogRef.current;
    if (el) (el.querySelector('input[name="guitar-switch-mode"]:checked') || el).focus();
  }, []);
  const [mode, setMode] = useState(options.mode);
  const [bassRhythm, setBassRhythm] = useState(options.bassRhythm);
  const [chordNotes, setChordNotes] = useState(options.chordNotes);
  const [chordSpan, setChordSpan] = useState(options.chordSpan);
  const solo = mode === 'solo';
  const confirm = () => onConfirm({ mode, bassRhythm, chordNotes, chordSpan });

  const onKeyDown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); onCancel(); return; }
    if (e.key === 'Enter' && e.target.tagName !== 'BUTTON' && e.target.tagName !== 'SELECT') { e.preventDefault(); confirm(); }
  };

  const select = (label, value, onChange, choices) => (
    <label className="convert-dialog-option">
      {label}
      <select className="input-box" aria-label={`바꾸기 ${label}`} value={value} disabled={!solo}
        onChange={(e) => onChange(e.target.value)}>
        {choices.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
      </select>
    </label>
  );

  return (
    <div className="help-backdrop" onClick={onCancel}>
      <div className="convert-dialog" role="dialog" aria-modal="true" aria-label="기타 악보로 바꾸기" tabIndex={-1} ref={dialogRef}
        onClick={e => e.stopPropagation()} onKeyDown={onKeyDown}>
        <h2>기타 악보로 바꾸기</h2>
        <p className="convert-dialog-hint">피아노 악보를 기타 악보로 바꿉니다. 어떻게 바꿀까요? 바꾼 뒤 Ctrl+Z로 되돌릴 수 있습니다.</p>
        <div className="convert-dialog-modes" role="radiogroup" aria-label="편곡">
          {GUITAR_MODES.map(m => (
            <label key={m.id} className={`convert-dialog-mode${mode === m.id ? ' is-checked' : ''}`}>
              <input type="radio" name="guitar-switch-mode" value={m.id} checked={mode === m.id} onChange={() => setMode(m.id)} />
              <span className="convert-dialog-mode-label">{m.label}</span>
              <span className="convert-dialog-mode-desc">{m.title}</span>
            </label>
          ))}
        </div>
        <div className="convert-dialog-options">
          {select('베이스 리듬', bassRhythm, setBassRhythm, BASS_RHYTHMS)}
          {select('화음', chordNotes, (v) => setChordNotes(Number(v)), CHORD_NOTE_CHOICES.map(n => ({ id: n, label: `${n}음` })))}
          {select('화음 간격', chordSpan, setChordSpan, CHORD_SPANS)}
        </div>
        {solo && <p className="convert-dialog-hint">솔로 편곡의 멜로디는 그 순간 가장 높은 음, 베이스는 가장 낮은 음으로 자동으로 정합니다.</p>}
        <div className="convert-dialog-buttons">
          <button className="tool-button" onClick={onCancel}>취소</button>
          <button className="tool-button convert-dialog-ok" onClick={confirm}>바꾸기</button>
        </div>
      </div>
    </div>
  );
};

export default GuitarSwitchDialog;
