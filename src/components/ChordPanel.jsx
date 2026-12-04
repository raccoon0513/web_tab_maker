// 코드 모드 오른쪽 창 (CHORD_MODE_PLAN.md 2장)
//
//   윗줄 (작게)  왼쪽: 검색칸 / 지금 고른 코드 이름 / "코드 표기만" 토글.  오른쪽: 지금 코드의 그림 (끌어서 악보에 놓기)
//   아랫줄       근음 열 / 종류 열 (기타는 모양 열이 더 붙음). 열마다 따로 스크롤
//
// 검색칸: 코드 이름 전체(GM7, Gmaj7, gm7, Bb7, C#m, C/E)를 치면 그 코드를 바로 고르고,
//         종류만 치면(M, m7, sus) 종류 열을 걸러 보여 줌. Enter = 커서 자리에 넣기(기호를 골라 뒀으면 그 기호를 바꿈), Esc = 칸에서 나가기
// 근음·종류를 고르는 일만 이 창이 하고, 악보에 넣고 바꾸는 일은 App이 한다 (onPick..., onSubmit).

import { useLayoutEffect, useRef, useState } from 'react';
import { Renderer, Stave, StaveNote, Voice, Formatter, Accidental } from 'vexflow/bravura';
import { ROOT_CHOICES, QUALITIES, NC, chordName, parseChordName, pitchClassOf, qualitiesMatching, chordStaffKeys } from '../lib/chords';

export const CHORD_DRAG_TYPE = 'application/x-tab-chord';
export const CHORD_PANEL_WIDTH = 280;

// 지금 코드의 작은 오선보 (높은음자리표, 근음 = C4~B4의 그 음, 온음표 화음)
const PICTURE_WIDTH = 116;
const PICTURE_HEIGHT = 104;
function ChordStaff({ chord, theme }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.innerHTML = '';
    const css = getComputedStyle(el);
    const ink = css.getPropertyValue('--ink').trim();
    const staffColor = css.getPropertyValue('--staff').trim();
    const renderer = new Renderer(el, Renderer.Backends.SVG);
    renderer.resize(PICTURE_WIDTH, PICTURE_HEIGHT);
    const ctx = renderer.getContext();
    ctx.setFillStyle(ink);
    ctx.setStrokeStyle(ink);
    const stave = new Stave(0, 6, PICTURE_WIDTH - 2).addClef('treble');
    stave.setStyle({ strokeStyle: staffColor, fillStyle: ink });
    stave.setContext(ctx).draw();
    const keys = chordStaffKeys(chord);
    if (keys.length === 0) return;
    const note = new StaveNote({ clef: 'treble', keys: keys.map((k) => k.key), duration: 'w' });
    keys.forEach((k, i) => { if (k.acc) note.addModifier(new Accidental(k.acc), i); });
    note.setStyle({ fillStyle: ink, strokeStyle: ink });
    const voice = new Voice({ numBeats: 4, beatValue: 4 }).setMode(Voice.Mode.SOFT).addTickables([note]);
    new Formatter().joinVoices([voice]).format([voice], PICTURE_WIDTH - stave.getNoteStartX() - 8);
    voice.draw(ctx, stave);
  }, [chord, theme]);
  return <div className="chord-picture-staff" ref={ref} />;
}

export default function ChordPanel({
  chord, theme, symbolOnly, onToggleSymbolOnly, onPickRoot, onPickQuality, onSearchChord, onSubmit, selectedSymbol,
}) {
  const [text, setText] = useState('');
  const rootPc = chord.quality === NC ? null : pitchClassOf(chord.root);
  const parsed = text.trim() ? parseChordName(text) : null;
  // 이름으로 안 읽히면 종류만 친 것으로 보고 종류 열을 거름
  const shown = text.trim() && !parsed ? qualitiesMatching(text.trim()) : QUALITIES;

  const onChange = (e) => {
    const v = e.target.value;
    setText(v);
    const c = v.trim() ? parseChordName(v) : null;
    if (c) onSearchChord(c);
  };
  const onKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (text.trim() && !parsed) { onSubmit(null, text.trim()); return; }
      onSubmit(parsed || chord);
      setText('');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.currentTarget.blur();
    }
  };
  const onDragStart = (e) => {
    e.dataTransfer.setData(CHORD_DRAG_TYPE, JSON.stringify(chord));
    e.dataTransfer.setData('text/plain', chordName(chord));
    e.dataTransfer.effectAllowed = 'copy';
  };

  // 종류 열: 묶음 이름을 그 묶음 첫 줄 위에
  let lastGroup = null;
  return (
    <aside className="chord-panel" aria-label="코드">
      <div className="chord-panel-top">
        <div className="chord-panel-info">
          <input className="input-box chord-search" type="text" value={text} onChange={onChange} onKeyDown={onKeyDown}
            placeholder="검색: GM7, C/E" aria-label="코드 검색" spellCheck={false} autoComplete="off" />
          <div className="chord-current" title={selectedSymbol ? '고른 기호 (바꾸면 악보의 기호가 바뀜)' : '지금 고른 코드'}>
            {chordName(chord)}
          </div>
          <button className="tool-button advance-toggle chord-symbol-only" aria-pressed={symbolOnly} onClick={onToggleSymbolOnly}
            title="켜면 악보에 코드 기호만 넣음. 끄면 구성음도 같이 넣음">코드 표기만</button>
        </div>
        <div className="chord-picture" draggable onDragStart={onDragStart} title="악보로 끌어다 놓으면 그 자리에 넣음">
          <ChordStaff chord={chord} theme={theme} />
        </div>
      </div>
      <div className="chord-panel-lists">
        <div className="chord-list chord-roots" role="group" aria-label="근음">
          {ROOT_CHOICES.map((r) => (
            <button key={r.pc} className="chord-item" aria-pressed={rootPc === r.pc} onClick={() => onPickRoot(r)}>{r.label}</button>
          ))}
        </div>
        <div className="chord-list chord-qualities" role="group" aria-label="종류">
          {shown.length === 0 && <div className="chord-list-empty">맞는 종류 없음</div>}
          {shown.map((q) => {
            const head = q.group !== lastGroup ? q.group : null;
            lastGroup = q.group;
            return (
              <div key={q.id} className="chord-quality-row">
                {head && <div className="chord-group-label">{head}</div>}
                <button className="chord-item" aria-pressed={chord.quality === q.id} onClick={() => onPickQuality(q.id)}>
                  {q.label || q.suffix}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
