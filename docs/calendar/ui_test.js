/* 홈 「통합 달력」(월력형) 화면 시험 — 가짜 서버 · 가짜 이름, 오늘 = 2026-12-31 로 고정
 *   NM=<react·react-dom·@babel/standalone 의 node_modules> NODE_PATH=$(npm root -g) [SHOTS=<사진 폴더>] [FONT=<Pretendard woff2 폴더>] node docs/calendar/ui_test.js
 */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.resolve(__dirname, '../..'), NM = process.env.NM, SHOTS = process.env.SHOTS || '', FONT = process.env.FONT || '', BASE = 'http://t.local/';
const TB = ['leave_requests', 'project_events', 'company_events', 'teams', 'leave_plans', 'notices', 'notice_reads', 'home_prefs', 'user_prefs', 'office_layouts'];
const FAKE = fs.readFileSync(path.join(REPO, 'docs/chat/test/fake-sb.js'), 'utf8').replace("'chat_prefs'].forEach", "'chat_prefs'," + TB.map(t => `'${t}'`).join(',') + '].forEach');
const cfg0 = fs.readFileSync(path.join(REPO, 'config.js'), 'utf8');
const TEAMS = [...cfg0.slice(cfg0.indexOf('  TEAMS: [')).split(']')[0].matchAll(/name: '([^']+)',\s*color: '([^']+)'/g)].map(m => ({ name: m[1], color: m[2] }));
const PEOPLE = [['김가람', '박하늘', '최누리', '정바다'], ['문한결', '윤새봄'], ['서은솔', '오시내', '임마루'], ['나보람', '배이슬']];
const users = []; PEOPLE.forEach((a, t) => a.forEach(n => users.push({ id: 'u' + users.length, name: n, team_id: 't' + t, role: 'employee', auth_id: 'a' + users.length })));
const uid = n => users.find(u => u.name === n).id, ds = d => '2026-12-' + String(d).padStart(2, '0');
const L = { 1: '서은솔2 문한결4 나보람2 최누리8', 2: '윤새봄4 나보람2', 4: '박하늘2 김가람2', 7: '문한결2', 8: '배이슬4 정바다2', 10: '서은솔8 나보람2', 11: '정바다8 배이슬2 나보람2', 14: '최누리8 나보람2',
  15: '김가람2 정바다2', 16: '윤새봄2 박하늘2 나보람4', 17: '정바다2 서은솔2', 18: '정바다4 배이슬4', 22: '나보람2', 23: '정바다8 박하늘8 나보람2', 24: '최누리8 정바다8 임마루8 서은솔2 나보람2 배이슬4', 28: '서은솔2 배이슬8', 29: '나보람2', 30: '윤새봄2 나보람2' };
const leave = (n, a, b, h, type) => ({ id: 'l' + n + a, user_id: uid(n), start_date: ds(a), end_date: ds(b), days: h / 8, type: type || '연차', status: 'approved', start_time: h < 8 ? '09:00:00' : null, end_time: h < 8 ? (h === 2 ? '11:00:00' : '14:00:00') : null });
const leaves = []; Object.keys(L).forEach(d => L[d].split(' ').forEach(x => leaves.push(leave(x.slice(0, -1), +d, +d, +x.slice(-1)))));
leaves.push(leave('오시내', 9, 13, 8), leave('박하늘', 29, 29, 4, '공가'));   // 여러 날(토·일 빼고 보임) · 공가
const PJ = [['솔밭지구 급경사지 정비 설계', 4, 1], ['새터마을 진입도로 확장 설계', 11, 1], ['노을교 보수보강 설계', 22, 0], ['은행길 보도 정비 설계', 23, 1], ['윗마을 상수관로 교체 설계', 24, 1], ['물빛저수지 둑높이기 측량', 24, 1], ['큰들지구 지반조사', 31, 1], ['해오름 산업단지 진입로 설계', 31, 0],
  ['가람천 정비 실시설계', 0, 0], ['한들지구 배수개선사업 기본 및 실시설계 용역(1공구, 2공구) 및 부대시설 정비 측량', 0, 0]];
const projects = PJ.map((p, i) => ({ id: 'p' + i, name: p[0], start_date: '2026-03-02', end_date: p[1] ? ds(p[1]) : null, status: p[2] ? '완료' : '진행중', category: '관급' }));
const pev = (i, d, type, title) => ({ id: 'v' + i + d, project_id: 'p' + i, event_date: ds(d), type, title, projects: { name: PJ[i][0] } });
const seed = perms => ({ me: 'u9', perms, users, projects, teams: TEAMS.map((t, i) => ({ id: 't' + i, name: t.name })), leave_requests: leaves,
  project_events: [pev(8, 3, '보고회', '보고회'), pev(9, 17, '보고회', '주민설명회'), pev(9, 21, '협의', '협의')],
  company_events: [{ id: 'c1', title: '종무식', date: ds(31), end_date: null, category: '행사', memo: '16시 회의실' }, { id: 'c2', title: '안전교육', date: ds(16), end_date: ds(17), category: '교육' }, { id: 'c3', title: '송년회', date: ds(16), end_date: null, category: '회식' }],
  leave_plans: [{ id: 'q1', user_id: uid('윤새봄'), start_date: ds(31), end_date: ds(31), leave_type: '연차', start_time: null, end_time: null, status: 'plan' }] });
const CDN = [['react@18', 'react/umd/react.production.min.js'], ['react-dom@18', 'react-dom/umd/react-dom.production.min.js'], ['@babel/standalone', '@babel/standalone/babel.min.js']];
let bad = 0, ok = 0;
const T = (n, good, got) => { good ? ok++ : bad++; console.log(`| ${n} | ${good ? 'PASS' : 'FAIL ' + JSON.stringify(got)} |`); };
async function open(br, { width = 1280, height = 900, perms = {}, edit }) {
  const mobile = width < 500, ctx = await br.newContext({ viewport: { width, height }, deviceScaleFactor: 2, locale: 'ko-KR', timezoneId: 'Asia/Seoul', isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
  ctx.setDefaultTimeout(20000);
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(String(e))); page.on('dialog', d => d.accept());
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|manifest/.test(m.text())) errs.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-12-31T10:00:00+09:00'));
  let cfg = cfg0.replace(/(OFFICE_VIEW: \{\s+ENABLED:\s*)true/, '$1false'); if (edit) cfg = edit(cfg);
  await page.route('**/*', r => {
    const url = r.request().url();
    if (url.startsWith(BASE)) {
      const p = decodeURIComponent(new URL(url).pathname), f = path.join(REPO, p), js = 'text/javascript; charset=utf-8';
      if (p === '/config.js') return r.fulfill({ contentType: js, body: cfg });
      if (p === '/__fake.js') return r.fulfill({ contentType: js, body: FAKE });
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.fulfill({ status: 404, body: '' });
      if (p.endsWith('.html')) return r.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(f, 'utf8').replace(/\sintegrity="[^"]*"/g, '')
        .replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^"]*"[^>]*><\/script>/, () => '<script>window.__SEED=' + JSON.stringify(seed(perms)) + ';</script><script src="/__fake.js"></script>') });
      return r.fulfill({ contentType: /\.js$/.test(p) ? js : p.endsWith('.css') ? 'text/css' : 'application/octet-stream', body: fs.readFileSync(f) });
    }
    if (FONT && /pretendard\.min\.css/.test(url)) return r.fulfill({ contentType: 'text/css', body: [[400, 'Regular'], [600, 'SemiBold'], [700, 'Bold'], [800, 'ExtraBold']].map(x => `@font-face{font-family:Pretendard;font-weight:${x[0]};src:url(https://font.local/Pretendard-${x[1]}.woff2)}`).join('') });
    if (FONT && url.startsWith('https://font.local/')) return r.fulfill({ contentType: 'font/woff2', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.join(FONT, path.basename(url))) });
    const c = CDN.find(x => url.includes(x[0]));
    if (c) return r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(NM, c[1])), headers: { 'access-control-allow-origin': '*' } });
    return r.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });
  await ctx.addInitScript(u => { if (!sessionStorage.getItem('__t')) { sessionStorage.setItem('kwanbo_session', JSON.stringify(u)); sessionStorage.setItem('kwanbo_login_ts', String(Date.now())); sessionStorage.setItem('__t', '1'); } }, users[9]);
  await page.goto(BASE + 'home.html'); await page.waitForSelector('.cal'); await page.waitForSelector('.cal-w, .cal-cnt', { state: 'attached' }); await page.waitForTimeout(500);
  const cal = page.locator('.cal'), cell = d => page.locator('.cal-month .cal-cell').filter({ has: page.locator(`.cal-dn:text-matches("^${d}(\\\\D|$)")`) }).first();
  return { ctx, page, errs, cal, cell, shot: async (n, full) => { if (SHOTS) full ? await page.screenshot({ path: path.join(SHOTS, n + '.png') }) : await cal.screenshot({ path: path.join(SHOTS, n + '.png') }); },
    wide: () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    over: () => page.evaluate(() => [...document.querySelectorAll('.cal-cell,.cal-p,.cal-w')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map(e => e.innerText)) };
}
(async () => {
  const br = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  { // PC · 회사 일정 권한 있음
    const s = await open(br, { perms: { company_events: true } }), tx = d => s.cell(d).locator('.cal-full').innerText();
    await s.shot('pc_month');
    const a = await tx(24);
    T('월간: 연차 6명 모두 보임(+N 없음)', ['최누리', '정바다', '임마루', '서은솔', '나보람', '배이슬'].every(n => a.includes(n)) && !a.includes('+'), a);
    T('월간: 준공에 용역 이름', a.includes('준공 윗마을 상수관로 교체 설계'), a);
    const b = await tx(16); T('월간: 회사 일정 2건 모두', b.includes('안전교육') && b.includes('송년회'), b);
    T('월간: 여러 날 연차는 토·일 제외', (await tx(11)).includes('오시내') && !(await s.cell(12).innerText()).includes('오시내'));
    T('월간: 공가 표시', (await tx(29)).replace(/\s/g, '').includes('박하늘공가4H'), await tx(29));
    T('월간: 예정 표시', (await tx(31)).replace(/\s/g, '').includes('윤새봄예정'), await tx(31));
    T('월간: 끝난 용역만 회색', await s.cell(31).locator('.cal-p.done').count() === 1);
    T('월간: 공휴일 이름 · 오늘 한 칸', (await s.cell(25).innerText()).includes('크리스마스') && await s.page.locator('.cal-cell.today').count() === 1);
    T('팀 색 = config 네 팀 모두 다름', new Set(await s.page.evaluate(() => ['최누리', '문한결', '서은솔', '나보람'].map(n => getComputedStyle([...document.querySelectorAll('.cal-w')].find(e => e.textContent.startsWith(n))).color))).size === 4 && TEAMS.length === 4);
    T('이모지 없음', !/\p{Extended_Pictographic}/u.test(await s.cal.innerText()));
    T('넘침 0', await s.wide() <= 0 && !(await s.over()).length, await s.over());
    await s.cell(31).click(); await s.page.waitForSelector('.cal-tbl');
    const m = await s.page.locator('.cal-tbl').innerText(); T('날짜 창: 회사·준공·예정 + 메모', ['종무식', '16시 회의실', '해오름', '윤새봄'].every(x => m.includes(x)), m);
    await s.shot('pc_day', true);
    await s.page.locator('.cal-tbl >> text=수정').click(); T('수정: 값이 채워진 칸 열림', await s.page.locator('.nform input').first().inputValue() === '종무식');
    await s.page.locator('.nform input').first().fill('종무식(변경)'); await s.page.locator('.nform >> text=저장').click(); await s.page.waitForSelector('.cal-cell >> text=종무식(변경)'); T('수정 저장', true);
    await s.page.locator('text=회사 일정 등록').first().click(); await s.page.locator('.nform input').nth(0).fill('시험 일정'); await s.page.locator('.nform input[type=date]').first().fill('2026-12-21'); await s.shot('pc_form');
    await s.page.locator('.nform >> text=저장').click(); await s.page.waitForSelector('.cal-cell >> text=시험 일정'); T('등록', true);
    await s.cell(21).click(); await s.page.locator('.cal-tbl >> text=삭제').click(); await s.page.waitForSelector('.cal-cell >> text=시험 일정', { state: 'detached' }); T('삭제', true);
    await s.page.locator('.cal-tab', { hasText: '주간' }).click(); await s.page.waitForSelector('.cal-week'); await s.shot('pc_week');
    T('주간: 시간 보임', (await s.cal.innerText()).includes('09:00~11:00')); T('주간: 넘침 0', await s.wide() <= 0 && !(await s.over()).length, await s.over());
    await s.page.locator('.cal-nav').last().click(); T('주간: 다음 주', (await s.page.locator('.cal-mo').innerText()).includes('1월') || (await s.page.locator('.cal-mo').innerText()).includes('1/'), await s.page.locator('.cal-mo').innerText());
    await s.page.locator('.cal-tab', { hasText: '연간' }).click(); await s.page.waitForSelector('.cal-mm'); if (!(await s.page.locator('.cal-mo').innerText()).includes('2026')) await s.page.locator('.cal-nav').first().click(); await s.shot('pc_year');
    T('연간: 12달', await s.page.locator('.cal-mm').count() === 12);
    T('PC 오류 0', !s.errs.length, s.errs); await s.ctx.close();
  }
  { const s = await open(br, {}); T('권한 없음: 등록 단추 없음', await s.page.locator('.cal-add').count() === 0);
    await s.cell(31).click(); await s.page.waitForSelector('.cal-tbl'); T('권한 없음: 수정·삭제 없음', await s.page.locator('.cal-act').count() === 0); await s.ctx.close(); }
  { const s = await open(br, { width: 1000 }); T('앱 좁은 창(1000px): 넘침 0', await s.wide() <= 0 && !(await s.over()).length, await s.over()); await s.shot('pc_month_1000'); await s.ctx.close(); }
  { // 화이트라벨: 팀 이름·색·기준색만 바꿔도 따라옴
    const s = await open(br, { edit: c => c.replace(/COLOR_PRIMARY:\s+'[^']+'/, "COLOR_PRIMARY: '#14532d'").replace(`'${TEAMS[0].name}', color: '${TEAMS[0].color}'`, `'${TEAMS[0].name}', color: '#e11d48'`) });
    const c = await s.page.evaluate(() => [getComputedStyle(document.querySelector('.cal')).color, getComputedStyle([...document.querySelectorAll('.cal-w')].find(e => e.textContent.startsWith('최누리'))).color]);
    T('화이트라벨: 기준색·팀 색이 config 를 따름', c[0] === 'rgb(20, 83, 45)' && c[1] === 'rgb(176, 23, 56)', c); await s.ctx.close();
  }
  for (const width of [390, 360]) {
    const s = await open(br, { width, height: 844, perms: { company_events: true } }), n = '휴대폰 ' + width;
    await s.shot('m' + width + '_month');
    const t = await s.cell(24).innerText(); T(n + ': 건수만', t.includes('준공 2') && t.includes('연차 6') && !t.includes('최누리'), t);
    T(n + ': 가로 넘침 0', await s.wide() <= 0, await s.wide());
    T(n + ': 잘린 건수 0', !(await s.page.evaluate(() => [...document.querySelectorAll('.cal-cnt')].filter(e => e.scrollWidth > e.clientWidth).map(e => e.innerText))).length);
    await s.cell(31).click(); await s.page.waitForSelector('.sys-daysheet'); await s.page.waitForTimeout(400); const x = await s.page.locator('.sys-daysheet').innerText();
    T(n + ': 누르면 시트', ['종무식', '해오름', '윤새봄'].every(k => x.includes(k)) && !/📋|🎌|📅/u.test(x), x); await s.shot('m' + width + '_sheet', true);
    await s.page.locator('.sys-daysheet-x').click(); await s.page.waitForTimeout(500);
    await s.page.locator('.cal-tab', { hasText: '주간' }).click(); await s.page.waitForSelector('.cal-week'); await s.shot('m' + width + '_week'); T(n + ': 주간 넘침 0', await s.wide() <= 0);
    await s.page.locator('.cal-tab', { hasText: '연간' }).click(); await s.page.waitForSelector('.cal-mm'); await s.shot('m' + width + '_year'); T(n + ': 연간 넘침 0', await s.wide() <= 0);
    T(n + ': 오류 0', !s.errs.length, s.errs); await s.ctx.close();
  }
  await br.close(); console.log(`\n${ok} PASS / ${bad} FAIL`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
