// 오른쪽 코드 창 (CHORD_MODE_PLAN.md 2장, 13장). 모든 편집 모드에서 보이고, 접기 버튼은 App이 그림
//
//   맨 위 줄     조 (REHARM_PLAN.md 2장): 커서가 있는 마디부터의 조. 첫 줄 = 조 없음(1마디, 앞에 조가 없을 때) / 앞과 같음
//   윗줄 (작게)  왼쪽: 지금 고른 코드 이름 / 검색칸 / 퀀타이즈 / "코드 표기만" 토글.  오른쪽: 지금 코드의 그림
//   바꿔 볼 코드 (REHARM_PLAN.md 7장, 악보의 기호를 골랐을 때만): 리하모니 후보 한 줄 = 진행 + 방법 이름. 클릭 = 적용.
//                포커스가 목록 안에 있으면(Tab) ↑↓ 옮기기, Enter 적용, Esc 나가기 (악보 쪽 키로 넘어가지 않음)
//   아랫줄       근음 열 / 종류 열 (기타는 모양 열이 더 붙음). 열마다 따로 스크롤
//   맨 아래 줄   반주 (ACCOMP_PLAN.md 5장, 기타는 12장): 패턴 고르기(피아노·기타 목록이 다름) / 만들기 / 지우기
//   그림: 피아노는 작은 오선보, 기타는 지금 모양의 코드 그림(세로 지판을 4프렛만 잘라냄, 시작 프렛이 1이 아니면 "3fr")
//   끌어서 악보에 놓기: 그림(지금 코드, 기타는 그 운지), 근음 열(그 근음 + 지금 종류), 종류 열(지금 근음 + 그 종류),
//         모양 열(지금 코드 + 그 운지). 끄는 글자 = JSON { root, quality, bass?, frets? } (frets = 기타 줄별 프렛)
//
// 검색칸: 코드 이름 전체(GM7, Gmaj7, gm7, Bb7, C#m, C/E)를 치면 그 코드를 바로 고르고,
//         종류만 치면(M, m7, sus) 종류 열을 걸러 보여 줌. Enter = 커서 자리에 넣기(기호를 골라 뒀으면 그 기호를 바꿈), Esc = 칸에서 나가기
// 근음·종류를 고르는 일만 이 창이 하고, 악보에 넣고 바꾸는 일은 App이 한다 (onPick..., onSubmit).

import { useLayoutEffect, useRef, useState } from 'react';
import { Renderer, Stave, StaveNote, Voice, Formatter, Accidental } from 'vexflow/bravura';
import { ROOT_CHOICES, QUALITIES, NC, chordName, parseChordName, pitchClassOf, qualitiesMatching, chordStaffKeys } from '../lib/chords';
import { patternsFor } from '../lib/accompany';
import { MAJOR_TONICS, MINOR_TONICS, keyId, keyName } from '../lib/keys';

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

// 기타 코드 그림 (코드 책 모양): 왼쪽이 6번 줄, 위가 낮은 프렛. 줄 위 o = 개방현, x = 치지 않는 줄.
// 보통 4프렛. 악보에 적힌 운지가 더 넓으면 6프렛까지 칸을 늘리고 칸 높이를 줄임
const BOX = { left: 40, right: 108, top: 24, fret: 17, frets: 4 };
function ChordBox({ shape }) {
  const gap = (BOX.right - BOX.left) / 5;
  const xOf = (s) => BOX.left + (6 - s) * gap;
  const pressed = shape ? Object.values(shape.frets).filter((f) => f != null && f > 0) : [];
  const rows = shape && pressed.length ? Math.min(6, Math.max(BOX.frets, Math.max(...pressed) - shape.base + 1)) : BOX.frets;
  const fretH = (BOX.fret * BOX.frets) / rows;
  const bottom = BOX.top + fretH * rows;
  const ink = { fill: 'var(--ink)' };
  const line = { stroke: 'var(--staff)', strokeWidth: 1 };
  return (
    <svg className="chord-box" width={PICTURE_WIDTH} height={PICTURE_HEIGHT} viewBox={`0 0 ${PICTURE_WIDTH} ${PICTURE_HEIGHT}`}>
      {[6, 5, 4, 3, 2, 1].map((s) => <line key={`s${s}`} x1={xOf(s)} x2={xOf(s)} y1={BOX.top} y2={bottom} style={line} />)}
      {Array.from({ length: rows + 1 }, (_, i) => (
        <line key={`f${i}`} x1={BOX.left} x2={BOX.right} y1={BOX.top + i * fretH} y2={BOX.top + i * fretH} style={line} />
      ))}
      {shape && shape.base === 1 && (
        <rect className="chord-box-nut" x={BOX.left - 1} y={BOX.top - 3} width={BOX.right - BOX.left + 2} height={4} style={ink} />
      )}
      {shape && shape.base > 1 && (
        <text className="chord-box-fret" x={BOX.left - 9} y={BOX.top + fretH * 0.5 + 4} textAnchor="end" style={{ ...ink, fontSize: 11 }}>{shape.base}fr</text>
      )}
      {shape && [6, 5, 4, 3, 2, 1].map((s) => {
        const f = shape.frets[s];
        if (f == null || f === 0) {
          return (
            <text key={`m${s}`} className="chord-box-mark" x={xOf(s)} y={BOX.top - 8} textAnchor="middle" style={{ ...ink, fontSize: 11 }}>
              {f == null ? 'x' : 'o'}
            </text>
          );
        }
        const row = f - shape.base;
        if (row < 0 || row >= rows) return null;
        return <circle key={`d${s}`} className="chord-box-dot" cx={xOf(s)} cy={BOX.top + (row + 0.5) * fretH} r={Math.min(5.5, fretH / 2 - 1)} style={ink} />;
      })}
    </svg>
  );
}

// 퀀타이즈 버튼의 음표 그림 (입력 길이 버튼과 같은 Bravura 기호). 길이(tick, 4분음표 = 48)가 음표 하나나
// 점음표 하나로 적히면 그 기호, 아니면 null (5/4 마디처럼: 버튼에 글자를 씀)
const NOTE_GLYPHS = {
  192: ['', '온음표'], 96: ['', '2분음표'], 48: ['', '4분음표'],
  24: ['', '8분음표'], 12: ['', '16분음표'], 6: ['', '32분음표'],
};
const DOT_GLYPH = '';
const noteGlyph = (ticks) => {
  if (NOTE_GLYPHS[ticks]) return { glyph: NOTE_GLYPHS[ticks][0], name: NOTE_GLYPHS[ticks][1] };
  const plain = NOTE_GLYPHS[(ticks * 2) / 3];
  return plain ? { glyph: plain[0] + DOT_GLYPH, name: `점${plain[1]}` } : null;
};

// 끌기 시작: 놓을 코드(와 기타 운지)를 실어 보냄
const startChordDrag = (e, chord, shape) => {
  const data = chord.quality === NC ? { quality: NC } : { root: chord.root, quality: chord.quality, ...(chord.bass ? { bass: chord.bass } : {}) };
  if (shape && chord.quality !== NC) data.frets = shape.frets;
  e.dataTransfer.setData(CHORD_DRAG_TYPE, JSON.stringify(data));
  e.dataTransfer.setData('text/plain', chordName(chord));
  e.dataTransfer.effectAllowed = 'copy';
};

// quantize = { value, options: [{ id, label, ticks, disabled }], onChange } (코드를 넣는 자리 단위, App이 정함.
//   ticks = 지금 커서 마디 박자에서 그 단위의 길이: 버튼에 그 길이의 음표 그림)
// shape = 그림에 그릴 기타 모양 (모양 열의 것이거나 악보 한 열의 운지), shapes = 모양 열 (피아노는 null)
// accomp = { pattern, onPattern, onMake, onClear, rangeLabel: '선택 구간' | '곡 전체', hasChords, accNotes } (반주 줄, 없으면 줄을 안 그림)
// keyRow = { value: 'same' | 'G:major', prev: 앞 마디까지의 조(없으면 null), measure: 커서 마디 번호(1부터), onChange } (조 줄)
// reharm = { items: reharm.js 후보 목록, onApply(i), range? } (바꿔 볼 코드 칸, 기호도 구간도 고르지 않았으면 null)
//   range: 구간 목록 (rangeReharmOptions, 방법마다 한 줄 + 바뀌는 곳 수, 0곳이면 누를 수 없음)
export default function ChordPanel({
  chord, theme, symbolOnly, onToggleSymbolOnly, onPickRoot, onPickQuality, onSearchChord, onSubmit, selectedSymbol,
  quantize, shapes, shape, onPickShape, accomp, keyRow, reharm,
}) {
  const isGuitar = Array.isArray(shapes);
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
  // 바꿔 볼 코드 목록 안의 키: 악보 쪽 키(↑↓ 반음 옮기기, Enter 넣기, Esc 풀기)로 넘기지 않음
  const onReharmKeyDown = (e) => {
    const items = [...e.currentTarget.querySelectorAll('.chord-reharm-item:not(:disabled)')];
    const at = items.indexOf(document.activeElement);
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      if (items.length === 0) return;
      const next = at < 0 ? 0 : Math.min(items.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)));
      items[next].focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (at >= 0) reharm.onApply(Number(items[at].dataset.index));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (document.activeElement) document.activeElement.blur();
    }
  };
  // 근음 열·종류 열에서 끌 때의 코드 (누를 때 고르는 코드와 같음: 근음을 바꾸면 슬래시 베이스는 뺌)
  const withRoot = (r) => ({ root: r.name, quality: chord.quality === NC ? 'maj' : chord.quality });
  const withQuality = (id) => (id === NC ? { root: chord.root, quality: NC } : { ...chord, quality: id });

  return (
    <aside className="chord-panel" aria-label="코드">
      {keyRow && (
        <div className="chord-key-row">
          <span className="tool-label">조</span>
          <select className="input-box chord-key" aria-label="조" value={keyRow.value}
            title={`조 (${keyRow.measure}마디부터)`}
            onChange={(e) => { keyRow.onChange(e.target.value); e.target.blur(); }}>
            <option value="same">{keyRow.prev ? `앞과 같음 (${keyName(keyRow.prev)})` : '조 없음'}</option>
            <optgroup label="장조">
              {MAJOR_TONICS.map((t) => <option key={t} value={keyId({ tonic: t, mode: 'major' })}>{keyName({ tonic: t, mode: 'major' })}</option>)}
            </optgroup>
            <optgroup label="단조">
              {MINOR_TONICS.map((t) => <option key={t} value={keyId({ tonic: t, mode: 'minor' })}>{keyName({ tonic: t, mode: 'minor' })}</option>)}
            </optgroup>
          </select>
        </div>
      )}
      <div className="chord-panel-top">
        <div className="chord-panel-info">
          <div className="chord-current" title={selectedSymbol ? '고른 기호 (바꾸면 악보의 기호가 바뀜)' : '지금 고른 코드'}>
            {chordName(chord)}
          </div>
          <input className="input-box chord-search" type="text" value={text} onChange={onChange} onKeyDown={onKeyDown}
            placeholder="검색: GM7, C/E" aria-label="코드 검색" spellCheck={false} autoComplete="off" />
          {quantize && (
            <div className="chord-quantize-row">
              <span className="tool-label" title="코드 퀀타이즈: 코드를 넣는 자리 단위 (Enter, 끌어다 놓기, 클릭한 커서)">퀀타이즈</span>
              <span className="toggle-group chord-quantize" role="group" aria-label="코드 퀀타이즈">
                {quantize.options.map((q) => {
                  const note = noteGlyph(q.ticks);
                  return (
                    <button key={q.id} data-unit={q.id} aria-pressed={quantize.value === q.id} disabled={q.disabled}
                      onClick={() => quantize.onChange(q.id)} aria-label={q.label}
                      title={q.disabled ? `${q.label}: 3/4처럼 분자가 홀수인 박자에서는 박을 씀` : `${q.label}${note ? ` (${note.name})` : ''}`}>
                      {note ? <span className="note-icon" aria-hidden="true">{note.glyph}</span> : q.label}
                    </button>
                  );
                })}
              </span>
            </div>
          )}
          <button className="tool-button advance-toggle chord-symbol-only" aria-pressed={symbolOnly} onClick={onToggleSymbolOnly}
            title="켜면 악보에 코드 기호만 넣음. 끄면 구성음도 같이 넣음">코드 표기만</button>
        </div>
        <div className="chord-picture" draggable onDragStart={(e) => startChordDrag(e, chord, isGuitar ? shape : null)}
          title="악보로 끌어다 놓으면 그 자리에 넣음 (마지막 마디 뒤 빈 곳이면 마디를 하나 붙여서)">
          {isGuitar ? <ChordBox shape={shape} /> : <ChordStaff chord={chord} theme={theme} />}
        </div>
      </div>
      {reharm && (
        <div className="chord-reharm" role="group" aria-label="바꿔 볼 코드" onKeyDown={onReharmKeyDown}>
          <div className="tool-label chord-reharm-title">바꿔 볼 코드</div>
          <div className="chord-reharm-list">
            {reharm.items.length === 0 && <div className="chord-list-empty">바꿔 볼 코드 없음</div>}
            {reharm.items.map((c, i) => (
              <button key={`${c.method}:${c.text}`} className="chord-item chord-reharm-item" data-index={i} onClick={() => reharm.onApply(i)}
                disabled={reharm.range && c.count === 0} title={reharm.range && c.count > 0 ? c.text : undefined}>
                {reharm.range && c.count === 0 ? <span className="chord-reharm-seq chord-reharm-old">바꿀 곳 없음</span> : (
                <span className="chord-reharm-seq">
                  {c.seq.map((s, k) => (
                    <span key={k}>
                      {k > 0 && <span className="chord-reharm-arrow"> → </span>}
                      <span className={s.isNew ? 'chord-reharm-new' : 'chord-reharm-old'}>{s.name}</span>
                    </span>
                  ))}
                </span>)}
                <span className="chord-reharm-method">
                  {c.methodName}{reharm.range && c.count > 0 && <span className="chord-reharm-count"> {c.count}곳</span>}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="chord-panel-lists">
        <div className="chord-list chord-roots" role="group" aria-label="근음">
          {ROOT_CHOICES.map((r) => (
            <button key={r.pc} className="chord-item" aria-pressed={rootPc === r.pc} onClick={() => onPickRoot(r)}
              draggable onDragStart={(e) => startChordDrag(e, withRoot(r))}>{r.label}</button>
          ))}
        </div>
        <div className="chord-list chord-qualities" role="group" aria-label="종류">
          {shown.length === 0 && <div className="chord-list-empty">맞는 종류 없음</div>}
          {shown.map((q) => (
            <button key={q.id} className="chord-item" aria-pressed={chord.quality === q.id} onClick={() => onPickQuality(q.id)}
              draggable onDragStart={(e) => startChordDrag(e, withQuality(q.id))}>
              {q.label || q.suffix}
            </button>
          ))}
        </div>
        {isGuitar && (
          <div className="chord-list chord-shapes" role="group" aria-label="모양">
            {shapes.length === 0 && <div className="chord-list-empty">모양 없음</div>}
            {shapes.map((sh) => (
              <button key={sh.key} className="chord-item chord-shape-item" aria-pressed={!!shape && sh.key === shape.key} onClick={() => onPickShape(sh)}
                draggable onDragStart={(e) => startChordDrag(e, chord, sh)} title={`운지 ${sh.pattern} (6번 줄부터)`}>
                <span className="chord-shape-label">{sh.label}</span>
                <span className="chord-shape-pattern">{sh.pattern}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {accomp && (
        <div className="chord-accomp-row">
          <span className="tool-label">반주</span>
          <select className="input-box chord-accomp-pattern" aria-label="반주 패턴" value={accomp.pattern}
            onChange={(e) => { accomp.onPattern(e.target.value); e.target.blur(); }}>
            {patternsFor(isGuitar ? 'guitar' : 'piano').map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <button className="tool-button chord-accomp-make" disabled={!accomp.hasChords} onClick={accomp.onMake}
            title={accomp.hasChords ? `${accomp.rangeLabel}에 반주 만들기 (이전 반주는 바뀜)` : `${accomp.rangeLabel}에 코드 기호가 없음`}>만들기</button>
          <button className="tool-button chord-accomp-clear" disabled={accomp.accNotes === 0} onClick={accomp.onClear}
            title={accomp.accNotes > 0 ? `${accomp.rangeLabel}의 반주 음 지우기 (멜로디는 그대로)` : `${accomp.rangeLabel}에 반주 음이 없음`}>지우기</button>
        </div>
      )}
    </aside>
  );
}
