// 코드 구역(악보 위 옅은 띠, .chord-lane)을 누르는 도우미
//   lanePoint(page, 마디 번호 1부터, dx): 그 마디 첫 칸 자리의 화면 좌표 (dx = 마디 왼쪽 끝에서 오른쪽으로 px)
//   clickLane(page, 마디 번호, { dx, shift }): 그 자리를 클릭 → 이제 키가 코드에 듦
const lanePoint = (page, measure, dx = 3) => page.evaluate(([n, x]) => {
  const num = [...document.querySelectorAll('.measure-number')].find((e) => e.textContent.trim() === String(n));
  num.closest('.score-line').scrollIntoView({ block: 'nearest' });
  const lane = num.closest('.score-overlay').querySelector('.chord-lane').getBoundingClientRect();
  return { x: num.getBoundingClientRect().left + x, y: lane.top + lane.height / 2 };
}, [measure, dx]);

const clickLane = async (page, measure = 1, { dx = 3, shift = false } = {}) => {
  const p = await lanePoint(page, measure, dx);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(p.x, p.y);
  if (shift) await page.keyboard.up('Shift');
  await page.waitForTimeout(40);
};

module.exports = { lanePoint, clickLane };
