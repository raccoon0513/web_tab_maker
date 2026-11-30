// 테스트 한 번에 돌리기
//
//   npm test                    전부 (빌드 → 미리보기 서버 → 테스트 → 요약)
//   npm test -- keyboard grand  이름에 keyboard 또는 grand가 들어간 테스트만
//   npm test -- --skip-build    빌드를 건너뛰고 지난 빌드(tests/output/dist)로
//
// 하는 일
//   1. vite로 실제 배포와 같은 방식으로 빌드 (결과는 tests/output/dist, dist 폴더는 건드리지 않음)
//   2. vite preview로 그 결과를 띄움 (http://localhost:4174/web_tab_maker/)
//   3. 테스트 파일을 하나씩 실행: *.test.mjs = 계산 테스트(Node), *.test.cjs = 화면 테스트(Playwright 크롬)
//   4. 통과/실패 요약. 실패가 있으면 종료 코드 1

import { spawn } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const outDir = path.join('tests', 'output', 'dist');
const PORT = 4174;
const BASE_URL = `http://localhost:${PORT}/web_tab_maker/`;
const TEST_TIMEOUT_MS = 180_000;

const args = process.argv.slice(2);
const skipBuild = args.includes('--skip-build');
const filters = args.filter((a) => !a.startsWith('--'));

// node 명령을 띄우고 끝날 때까지 기다림 (출력은 모아서 돌려줌)
const run = (nodeArgs, { cwd, env, timeoutMs, inherit = false }) => new Promise((resolve) => {
  const child = spawn(process.execPath, nodeArgs, { cwd, env, stdio: inherit ? 'inherit' : 'pipe' });
  let out = '';
  if (!inherit) {
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
  }
  const timer = timeoutMs ? setTimeout(() => { out += `\n(시간 초과 ${timeoutMs / 1000}초)`; child.kill(); }, timeoutMs) : null;
  child.on('close', (code) => { if (timer) clearTimeout(timer); resolve({ code, out }); });
});

const waitForServer = async (url, ms = 30_000) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch { /* 아직 안 뜸 */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
};

const main = async () => {
  if (!existsSync(viteBin)) {
    console.error('vite가 없습니다. 프로젝트 폴더에서 npm install을 먼저 실행하세요.');
    process.exit(1);
  }

  const tests = readdirSync(here)
    .filter((f) => /\.test\.(mjs|cjs)$/.test(f))
    .filter((f) => filters.length === 0 || filters.some((k) => f.includes(k)))
    .sort((a, b) => (a.endsWith('.mjs') === b.endsWith('.mjs') ? a.localeCompare(b) : a.endsWith('.mjs') ? -1 : 1));
  const needsBrowser = tests.some((f) => f.endsWith('.cjs'));

  let preview = null;
  if (needsBrowser) {
    if (!skipBuild) {
      console.log('빌드 중...');
      const build = await run([viteBin, 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: root, env: process.env, inherit: true });
      if (build.code !== 0) { console.error('빌드 실패'); process.exit(1); }
    }
    preview = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--outDir', outDir], { cwd: root, stdio: 'ignore' });
    if (!(await waitForServer(BASE_URL))) {
      console.error(`미리보기 서버가 뜨지 않았습니다 (${BASE_URL}). 포트 ${PORT}을 다른 프로그램이 쓰고 있는지 확인하세요.`);
      preview.kill();
      process.exit(1);
    }
  }

  const results = [];
  for (const file of tests) {
    // @tonejs/midi를 쓰는 계산 테스트(이름에 midi)는 Node 연결 장치를 붙임
    const nodeArgs = /midi/i.test(file) && file.endsWith('.mjs') ? ['--import', './support/register-midi-shim.mjs', file] : [file];
    const started = Date.now();
    const { code, out } = await run(nodeArgs, { cwd: here, env: { ...process.env, BASE_URL }, timeoutMs: TEST_TIMEOUT_MS });
    const sec = ((Date.now() - started) / 1000).toFixed(1);
    const lastLine = out.trim().split('\n').at(-1) || '';
    const ok = code === 0;
    results.push({ file, ok, out });
    console.log(`${ok ? '통과' : '실패'}  ${file.padEnd(26)} ${sec.padStart(5)}초  ${ok ? lastLine : ''}`);
  }

  if (preview) preview.kill();

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length}개 중 ${results.length - failed.length}개 통과${failed.length ? `, ${failed.length}개 실패` : ''}`);
  failed.forEach((r) => {
    console.log(`\n── ${r.file} 출력 (끝부분) ──`);
    console.log(r.out.trim().split('\n').slice(-25).join('\n'));
  });
  process.exit(failed.length ? 1 : 0);
};

main();
