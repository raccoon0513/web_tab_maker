// 화면(UI) 테스트가 함께 쓰는 설정
//   BASE_URL: 테스트할 페이지 주소. run-all.mjs가 vite preview 주소를 넘겨줌
//   fixture(이름): tests/fixtures 안의 파일 경로 (테스트용 MIDI 등)
//   output(이름): tests/output 안의 파일 경로 (스크린샷, 저장 파일. git에는 안 올라감)
const path = require('path');
const fs = require('fs');

const BASE_URL = process.env.BASE_URL || 'http://localhost:4174/web_tab_maker/';
const OUT = path.join(__dirname, '..', 'output');
fs.mkdirSync(OUT, { recursive: true });

module.exports = {
  BASE_URL,
  fixture: (name) => path.join(__dirname, '..', 'fixtures', name),
  output: (name) => path.join(OUT, name),
};
