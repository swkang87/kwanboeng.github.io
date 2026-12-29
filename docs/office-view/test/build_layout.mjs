// 자리 배치(layout) 만들기 — 좌표·색만, 직원 이름·id 없음. 결과 = ../layout.json (DB office_layouts.layout 의 원본)
//   node docs/office-view/test/build_layout.mjs
// 05_layout.sql 도 함께 쓴다
import { writeFileSync } from 'node:fs'
const ops = [], box = (...a) => ops.push(['box', ...a]), rug = (...a) => ops.push(['rug', ...a]), face = (...a) => ops.push(['face', ...a]),
  circ = (...a) => ops.push(['circ', ...a]), wallX = (...a) => ops.push(['wallX', ...a]), wallY = (...a) => ops.push(['wallY', ...a])
const palette = {
  wall: ['#3E4450', '#F4F3F0'], low: ['#C3C1BC', '#F4F3F0'], panel: ['#E1E4E8', '#9DABC0'], navy: ['#34405C', '#252F45'], white: ['#FFFFFF', '#F1F1EF'],
  wood: ['#DDBA8A', '#C29C6B'], green: ['#4E9B70', '#BFC3C8'], floor: ['#D9DADD', '#C3C5CA'], floor2: ['#DCDDE0', '#C3C5CA'], sill: ['#9AA3B0', '#F4F3F0'],
  pot: ['#7D8B86', '#5E6C68'], planter: ['#EDEDEB', '#D8D8D5'], legSteel: ['#D9D9D6', '#BFC0C2'], legGray: ['#B9BCC1', '#9A9EA5'],
}
const zones = [
  { name: '관리팀', color: '#2B4C7E', top: 'navy', leg: 'legSteel', hutch: 'white' }, { name: '설계2팀', color: '#C2650F', top: 'wood', leg: 'legGray' },
  { name: '지반팀', color: '#5A8A16', top: 'wood', leg: 'legGray' }, { name: '설계1팀', color: '#0E7F94', top: 'wood', leg: 'legGray' }, { name: '임원', color: '#5B5E66', top: 'wood', leg: 'legGray' }]
// 바닥
box(0, 1.1, -0.3, 5.9, 7.1, 0.3, 'floor', -100); box(5.9, 0, -0.3, 20, 8.2, 0.3, 'floor2', -99)
rug([0, 1.1, 4.0, 2.6], '#D2D0CB'); rug([4.0, 1.1, 1.9, 1.3], '#DCE3E2'); rug([0, 3.7, 5.9, 4.5], '#E2D6C4'); rug([23.0, 0, 2.9, 4.6], '#DDE2EA'); rug([23.0, 4.6, 2.9, 3.6], '#E2D6C4')
rug([6.4, 1.45, 4.2, 6.55], '#2B4C7E', 0.07); rug([10.9, 1.45, 4.2, 6.55], '#C2650F', 0.07); rug([15.5, 1.45, 4.2, 6.55], '#0E7F94', 0.07)
// 벽 [고정 좌표, 시작, 끝, 두께, 높이, 색, 그리는 순서]
wallY(-0.15, 5.9, 25.9, 0.15, 2.2, 'wall', -60); box(5.75, -0.15, 0, 0.15, 1.25, 2.2, 'wall', -61); wallY(0.95, 0, 5.9, 0.15, 2.2, 'wall', -62)
wallX(-0.15, 0.95, 8.2, 0.15, 2.2, 'wall', -63); wallX(25.9, 0, 8.2, 0.15, 2.2, 'wall', -59)
face(-40, [[6.2, 0, 0], [7.5, 0, 0], [7.5, 0, 2.1], [6.2, 0, 2.1]], '#8B6F69'); face(-39, [[6.25, 0, 2.1], [6.75, 0, 2.1], [6.75, 0, 2.18], [6.25, 0, 2.18]], '#2E9E5B')
face(-40, [[9.3, 0, 1.25], [10.4, 0, 1.25], [10.4, 0, 1.85], [9.3, 0, 1.85]], '#5A4A3A'); face(-39, [[9.36, 0, 1.3], [10.34, 0, 1.3], [10.34, 0, 1.8], [9.36, 0, 1.8]], '#F1EBDD')
circ(-39, [12.6, 0, 1.8], 0, 0, 8, '#3E4450'); circ(-38, [12.6, 0, 1.8], 0, 0, 6.5, '#FFFFFF')
// 낮은 칸막이
wallY(3.7, 0, 5.9, 0.15, 1, 'low'); wallX(4.0, 1.1, 2.4, 0.15, 1, 'low'); wallY(2.4, 4.0, 5.9, 0.15, 1, 'low'); wallX(5.9, 3.7, 7.1, 0.15, 1, 'low')
wallX(23.0, 0, 1.3, 0.15, 1, 'low'); wallX(23.0, 2.1, 6.4, 0.15, 1, 'low'); wallX(23.0, 7.2, 8.2, 0.15, 1, 'low'); wallY(4.6, 23.15, 25.9, 0.15, 1, 'low')
// 창턱·화분
for (let x = 0; x < 25.89; x++) box(x, 8.05, 0, +Math.min(1, 25.9 - x).toFixed(2), 0.15, 0.55, 'sill', 60 + x)
for (const x of [6.5, 9.5, 12.5, 15.5, 18.5, 21.5, 2.5]) { box(x, 8.07, 0.55, 0.22, 0.12, 0.18, 'pot', 61 + x); circ(61.01 + x, [+(x + 0.11).toFixed(2), 8.13, 0.95], 0, 0, 8, '#5C9E63') }
// 집기
box(0.1, 1.3, 0, 0.5, 2.2, 1.9, 'wood'); box(0.9, 1.2, 0, 2.6, 0.45, 1.9, 'wood'); box(4.1, 1.2, 0, 1.0, 0.5, 0.9, 'white'); box(5.25, 1.2, 0, 0.5, 0.5, 1.7, 'white')
box(7.7, 0.2, 0, 0.75, 0.35, 0.5, ['#4A97D4', '#2F78B5']); box(10.6, 0.15, 0, 0.6, 0.55, 1.05, 'white'); box(11.3, 0.15, 0, 0.6, 0.55, 1.05, 'white')
box(13.4, 0.15, 0, 2.9, 0.75, 0.75, 'green'); box(16.4, 0.15, 0, 2.9, 0.75, 0.75, 'green'); box(13.8, 0.25, 0.75, 0.6, 0.45, 0.28, 'white'); box(17.0, 0.25, 0.75, 0.6, 0.45, 0.28, 'white')
box(18.2, 0.3, 0.75, 0.5, 0.35, 0.2, ['#2A2D33', '#3A3F48']); box(19.5, 0.15, 0, 1.1, 0.6, 1.0, ['#E9EAEC', '#C9CCD1'])
for (let y = 4.3; y < 7.89; y += 1) box(5.95, +y.toFixed(2), 0, 0.38, +Math.min(1, 7.9 - y).toFixed(2), 1.1, 'navy')
box(22.35, 2.2, 0, 0.6, 2.2, 1.8, 'white'); box(22.4, 7.2, 0, 0.5, 0.45, 1.8, 'white')
box(19.8, 3.2, 0.72, 1.2, 2.4, 0.05, ['#66B08A', '#3F8A63']); box(20.2, 3.6, 0, 0.4, 1.6, 0.72, ['#9CA3AD', '#7D858F'], 5.59)
box(23.95, 1.2, 0.72, 1.0, 2.6, 0.06, 'white'); box(24.3, 1.7, 0, 0.3, 1.6, 0.72, 'white', 3.79)
for (const [x, y] of [[8.75, 0.3], [9.55, 0.35], [22.45, 1.3]]) {
  const f = (n) => +n.toFixed(3), at = [f(x + 0.21), f(y + 0.21), 1.35]
  box(x, y, 0, 0.42, 0.42, 0.45, 'planter', f(y + 0.42)); circ(f(y + 0.43), at, 0, 0, 22, '#3F8A4C'); circ(f(y + 0.44), at, -6, -9, 13, '#5DAE69'); circ(f(y + 0.45), at, 8, 4, 10, '#4E9C5A')
}
// 책상 사이 파티션
for (const a of [[2.94, 11.2, 14.8], [4.57, 11.2, 14.8], [6.12, 11.2, 14.8]]) wallY(...a, 0.06, 1.15, 'panel')
wallX(12.92, 3.0, 6.12, 0.06, 1.15, 'panel'); wallX(12.97, 6.18, 7.8, 0.06, 1.15, 'panel')
for (const a of [[2.94, 16.1, 18.6], [4.57, 16.1, 18.6], [6.12, 16.1, 18.6]]) wallY(...a, 0.06, 1.15, 'panel')
wallX(17.67, 3.0, 6.12, 0.06, 1.15, 'panel')
const seat = (seatId, zone, desk, chair, avatar = 'a') => ({ seatId, zone, desk, chair, userId: null, avatar })
const seats = [
  seat('S01', '관리팀', [7.3, 6.2, 1.9, 0.8], [8.25, 7.4]), seat('S02', '관리팀', [7.55, 4.6, 0.7, 1.6], [7.05, 5.4], 'b'), seat('S03', '설계2팀', [12.1, 3.0, 0.7, 1.6], [11.6, 3.8]),
  seat('S04', '설계2팀', [11.2, 6.2, 1.8, 0.8], [12.1, 7.4]), seat('S05', '지반팀', [13.0, 6.2, 1.8, 0.8], [13.9, 7.4]), seat('S06', '지반팀', [13.0, 3.0, 0.7, 1.6], [14.2, 3.8]),
  seat('S07', '지반팀', [13.0, 4.6, 0.7, 1.6], [14.2, 5.4]), seat('S08', '설계1팀', [16.4, 6.2, 1.8, 0.8], [17.3, 7.4]), seat('S09', '설계1팀', [17.0, 3.0, 0.7, 1.6], [16.5, 3.8]),
  seat('S10', '설계1팀', [17.0, 4.6, 0.7, 1.6], [16.5, 5.4]),
  seat('E01', '임원', [2.0, 5.4, 1.8, 0.8], [2.9, 6.6]), seat('E02', '관리팀', [7.3, 3.8, 1.9, 0.8], null), seat('E03', '관리팀', [8.25, 4.6, 0.7, 1.6], null), seat('E04', '설계2팀', [12.1, 4.6, 0.7, 1.6], [11.6, 5.4]),
  seat('E05', '설계1팀', [17.7, 3.0, 0.7, 1.6], null), seat('E06', '설계1팀', [17.7, 4.6, 0.7, 1.6], null), seat('E07', '임원', [23.5, 6.9, 1.9, 0.7], [24.45, 7.75])]
// 한 줄에 도형 하나·자리 하나
const pretty = (l) => '{\n' + Object.keys(l).map((k) => JSON.stringify(k) + ': ' + (['ops', 'seats', 'zones'].includes(k)
  ? '[\n' + l[k].map((x) => '  ' + JSON.stringify(x)).join(',\n') + '\n]' : JSON.stringify(l[k]))).join(',\n') + '\n}'
const layout = {
  version: 1,
  // 화면 변환: X 가 squeezeTo 보다 작은 쪽은 가로 squeeze 배로 줄여 그린다
  view: { width: 1265, height: 522, scale: 54, cy: 0.95, cz: 0.5, ox: 20, oy: 76, squeezeTo: 5.9, squeeze: 0.45 },
  palette, zones, ops,
  rooms: [['창고', 2.0, 2.4], ['탕비실', 4.95, 1.75], ['사장실', 3.0, 4.4], ['회의실', 24.45, 4.1], ['부사장실 (공석)', 24.45, 5.2], ['출입구', 6.85, 0.3], ['관리팀', 8.5, 1.9], ['설계2팀 · 지반팀', 13.0, 1.9], ['설계1팀', 17.6, 1.9]],
  meeting: { name: '회의실', chairs: [[23.55, 1.75, 'E'], [25.35, 1.75, 'W'], [23.55, 2.95, 'E'], [25.35, 2.95, 'W']] },
  seats,
}
writeFileSync(new URL('../layout.json', import.meta.url), pretty(layout) + '\n')
writeFileSync(new URL('../db/05_layout.sql', import.meta.url), `-- 자리 배치 넣기(02_apply.sql 다음, 한 번만). 직원 연결은 비어 있다 — userId 는 06_link_seats.sql 로 운영 DB 안에서만 채운다.
insert into public.office_layouts (name, layout, is_active) values ('본사', $layout$${pretty(layout)}$layout$::jsonb, true);
`)
console.log(ops.length, 'ops', JSON.stringify(layout).length, 'bytes')
