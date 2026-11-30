// Node에서 src/lib/midiImport.js를 테스트할 때만 쓰는 연결 장치
//   @tonejs/midi는 CommonJS 패키지라 Node가 `import { Midi } from '@tonejs/midi'`를 못 읽음
//   (브라우저용 빌드에서는 vite가 알아서 처리하므로 앱 코드는 그대로 둠)
//   그래서 테스트할 때 '@tonejs/midi'를 tonejs-midi-shim.mjs로 바꿔 끼움
// 사용: node --import ./support/register-midi-shim.mjs midi.test.mjs  (run-all.mjs가 알아서 붙임)
import { register } from 'node:module';

register('./midi-shim-hooks.mjs', import.meta.url);
