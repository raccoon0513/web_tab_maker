// 상태 줄의 마이크 표시 (.mic-meter, MIC_PLAN.md 5장): 소리 크기 막대 + 지금 들리는 음 이름
// 마이크 프레임은 1초에 60번쯤 오므로, App 전체를 다시 그리지 않게 이 부품만 화면 주기(requestAnimationFrame)에 맞춰 바꿈
import { useEffect, useState } from 'react';
import { pitchLabel } from '../lib/notation';
import { levelOfRms } from '../lib/micInput';

// subscribe(listener) → 해제 함수. listener({ rms, midi, active })
export default function MicMeter({ subscribe }) {
  const [view, setView] = useState({ level: 0, name: '', held: false });
  useEffect(() => {
    let latest = null;
    let raf = 0;
    const paint = () => {
      raf = 0;
      if (latest) setView(latest);
    };
    const off = subscribe(({ rms, midi, active }) => {
      // 음으로 잡힌 동안은 그 음, 아니면 그 순간 높이(흐리게), 둘 다 없으면 비움
      const pitch = active ? active.pitch : midi === null ? null : Math.round(midi);
      latest = { level: levelOfRms(rms), name: pitch === null ? '' : pitchLabel(pitch), held: !!active };
      if (!raf) raf = requestAnimationFrame(paint);
    });
    return () => {
      off();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [subscribe]);
  return (
    <span className="mic-meter" title="마이크 소리 크기와 지금 들리는 음">
      <span className="mic-level"><span className="mic-level-bar" style={{ width: `${Math.round(view.level * 100)}%` }} /></span>
      <b className={`mic-note${view.held ? ' is-held' : ''}`}>{view.name || '–'}</b>
    </span>
  );
}
