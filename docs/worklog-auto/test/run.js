/* 업무일지 자동 기록 화면 시험(헤드리스 + 가짜 DB, 가짜 이름). DB 규칙은 run_db.sh 가 시험한다
 *   실행: NODE_PATH=<react·react-dom·@babel/standalone 이 있는 node_modules> [SHOTS=폴더] node docs/worklog-auto/test/run.js
 */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.resolve(__dirname, '../../..'), NM = (process.env.NODE_PATH || '').split(':')[0], SHOTS = process.env.SHOTS || '', BASE = 'http://t.local/';
const FAKE = fs.readFileSync(path.join(__dirname, '../../chat/test/fake-sb.js'), 'utf8').replace("['users', 'projects',", "['teams', 'work_logs', 'work_logs_history', 'admin_work_logs', 'shared_todos', 'users', 'projects',").replace('var RPC = {', `var RPC = {
  timeline_month: function () { return { rows: [], raw: [], sys: [], away: [] }; }, timeline_staff: function () { return []; }, timeline_person: function () { return { rows: [], raw: [] }; },
  worklog_days: function (a) { if (window.__WL_FAIL) throw new Error('x');
    var ppl = SEED.people.filter(function (u) { return a.p_user ? u.id === a.p_user : a.p_teams.indexOf(u.team) >= 0; }), ids = ppl.map(function (u) { return u.id; });
    var ot = (DB.work_logs || []).filter(function (w) { return w.overtime; }).map(function (w) { return { u: w.user_id, id: 'ot' + w.log_date, src: 'ot', date: w.log_date, start: w.overtime_start, stop: w.overtime_end, content: w.overtime_reason }; });
    var td = (DB.shared_todos || []).filter(function (t) { return t.status === '완료'; }).map(function (t) { return { u: t.completed_by, id: t.id, src: 'todo', date: '2027-01-14', content: t.title }; });
    return clone({ people: ppl, items: SEED.items.concat(ot, td).filter(function (i) { return ids.indexOf(i.u) >= 0 && i.date <= a.p_to && (i.end || i.date) >= a.p_from; }) }); },`);
const U = n => 'a0000000-0000-4000-8000-00000000000' + n, P = n => 'b0000000-0000-4000-8000-00000000000' + n;
const TEAMS = [{ id: 't1', name: '설계1팀' }, { id: 't2', name: '설계2팀' }, { id: 't3', name: '지반팀' }, { id: 't4', name: '관리팀' }];
const users = [
  { id: U(1), name: '정바다', role: 'employee', team_id: 't1', auth_id: 'auth-1' }, { id: U(2), name: '한가람', role: 'manager', team_id: 't2', auth_id: 'auth-2' },
  { id: U(3), name: '오하늘', role: 'employee', team_id: 't3', auth_id: 'auth-3' }, { id: U(4), name: '윤나무', role: 'employee', team_id: 't4', auth_id: 'auth-4' }];
const pj = n => ({ project_id: P(n), no: n === 1 ? '26-201' : '26-202', project: n === 1 ? '○○천 재해예방사업 실시설계용역' : '△△리 하수도 정비 실시설계용역' });
const items = [
  { u: U(1), id: 'c1', src: 'chat', date: '2027-01-14', content: '보완도면 작업 시작', files: null, ...pj(1) },
  { u: U(1), id: 'w1', src: 'weekly', date: '2027-01-11', pct: 52, prev: 45, ...pj(1) }, { u: U(1), id: 'w2', src: 'weekly', date: '2027-01-11', pct: 30, prev: 30, ...pj(2) },
  { u: U(1), id: 't1', src: 'tl', date: '2027-01-12', end: '2027-01-13', kind: 'site', content: '현황측량 완료', check: false, ...pj(1) },
  { u: U(3), id: 't1', src: 'tl', date: '2027-01-12', end: '2027-01-13', kind: 'site', content: '현황측량 완료', check: false, ...pj(1) },
  { u: U(1), id: 'l1', src: 'away', kind: 'leave', date: '2027-01-07', end: null, type: '연차', days: 0.5, from: '14:00', to: '18:00' },
  { u: U(1), id: 'o1', src: 'letter', date: '2027-01-08', doc_no: '가나27-3호', content: '자료 협조 요청', draft: true },
  { u: U(2), id: 'e1', src: 'event', date: '2027-01-14', kind: '보고회', content: '중간보고회', ...pj(2) },
  { u: U(1), id: 'h1', src: 'hand', date: '2026-12-30', tasks: [{ content: '도면 정리', status: '진행중' }, { content: ' ', status: '완료' }], issues: '장비 점검 필요' },
  { u: U(4), id: 'd1', src: 'doc', date: '2027-01-14', doc_type: 'chaksu', content: '용역', remade: false, ...pj(1) },
  { u: U(4), id: 'd0', src: 'todo', date: '2026-12-30', content: '예전 할 일' }];
const seed = (me, o) => Object.assign({ me, users, teams: TEAMS, items, people: users.map(u => ({ id: u.id, name: u.name, team: TEAMS.find(t => t.id === u.team_id).name })), projects: [], project_members: [], chat_messages: [], chat_reads: [], chat_mutes: [], chat_prefs: [],
  perms: {}, work_logs: [], work_logs_history: [], admin_work_logs: [{ id: 'a1', user_id: U(4), log_date: '2026-12-31', tasks: [{ id: 'x', content: '연말 정산', status: '완료' }], issues: '' }],
  shared_todos: [{ id: 'td1', title: '세금계산서 발행', status: '대기', scope: 'admin', created_at: '2027-01-02' }, { id: 'td2', title: '선금 신청', status: '대기', scope: 'admin', created_at: '2027-01-03' }] }, o || {});
const res = [], rec = (s, t, ok, got) => res.push({ s, t, ok: !!ok, got: got === undefined ? '' : String(got).slice(0, 300) });
const SZ = { pc: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } };
const NEW = '2027-01-14T15:20:00+09:00', OLD = '2026-12-31T19:20:00+09:00';
async function open(b, sd, o) {
  o = Object.assign({ at: NEW, size: 'pc' }, o);
  const ctx = await b.newContext({ viewport: SZ[o.size], timezoneId: 'Asia/Seoul' }), page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load/.test(m.text())) errors.push(m.text()); });
  await page.clock.setFixedTime(new Date(o.at));
  await page.route('**/*', r => {
    const url = r.request().url(), js = f => r.fulfill({ contentType: 'application/javascript; charset=utf-8', body: typeof f === 'string' ? f : fs.readFileSync(f.p) });
    if (url.startsWith(BASE)) {
      const p = new URL(url).pathname, f = path.join(REPO, p);
      if (p === '/__fake.js') return js(FAKE);
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.fulfill({ status: 404, body: '' });
      if (p.endsWith('.html')) return r.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(f, 'utf8').replace(/\sintegrity="[^"]*"/g, '')
        .replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^"]*"[^>]*><\/script>/, () => '<script>window.__SEED=' + JSON.stringify(sd).replace(/</g, '\\u003c') + ';</script><script src="/__fake.js"></script>') });
      if (p.endsWith('.js')) return js({ p: f });
      return r.fulfill({ body: fs.readFileSync(f) });
    }
    if (url.includes('react.production')) return js({ p: NM + '/react/umd/react.production.min.js' });
    if (url.includes('react-dom.production')) return js({ p: NM + '/react-dom/umd/react-dom.production.min.js' });
    if (url.includes('@babel/standalone')) return js({ p: NM + '/@babel/standalone/babel.min.js' });
    return r.fulfill({ status: 204, body: '' });
  });
  await ctx.addInitScript(([u, t]) => { if (!sessionStorage.getItem('__i')) { sessionStorage.setItem('kwanbo_session', JSON.stringify(u)); sessionStorage.setItem('kwanbo_login_ts', String(t)); sessionStorage.setItem('__i', '1'); } }, [users.find(u => u.id === sd.me), +new Date(o.at)]);
  return { ctx, page, errors };
}
const lines = p => p.$$eval('.wl-t tbody tr', a => a.map(x => [...x.cells].map(c => c.innerText.trim()).join('|')));
const over = p => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, n + '.png') }); };
const side = p => p.evaluate(() => [...document.querySelectorAll('.sys-side a, .sys-side button')].map(x => x.innerText.trim()).join(','));

async function my(b, size) {
  const S = '내 업무일지 ' + size, { ctx, page, errors } = await open(b, seed(U(1)), { size });
  await page.goto(BASE + 'worklog.html'); await page.waitForSelector(size === 'pc' ? '.wl-t tbody tr' : '.wl-md');
  await shot(page, 'my_' + size);
  if (size === 'pc') {
    const l = await lines(page);
    rec(S, '최신순 · 날짜는 첫 줄만', l.length === 6 && /^1\. 14 \(목\)\|미정리\|26-201 ○○천.*\|보완도면/.test(l[0]) && /^1\. 11 \(월\)\|주간보고/.test(l[2]) && /^\|주간보고/.test(l[3]), l.join(' // '));
    rec(S, '주간보고 문구', /45% → 52%/.test(l[2]) && /30% \(그대로\)/.test(l[3]), l[2] + l[3]);
    rec(S, '공문 확정 전 · 휴가 반차', /가나27-3호 자료 협조 요청 \(확정 전\)/.test(l[4]) && /휴가\|\|반차 14:00~18:00/.test(l[5]), l[4] + l[5]);
    rec(S, '메뉴에 「내 기록」 없음', !/내 기록/.test(await side(page)) && /전체 업무일지/.test(await side(page)));
    rec(S, '쓰는 칸 없음', await page.locator('.main-content textarea, .main-content input').count() === 0);
    await page.click('text=‹ 전달'); await page.waitForFunction(() => /도면 정리/.test(document.body.innerText));
    const o = await lines(page); rec(S, '지난 달 = 직접 쓴 일지도 보임', o.length === 2 && /12\. 30 \(수\)\|업무\|\|도면 정리 \(진행중\)/.test(o[0]) && /이슈\|\|장비 점검/.test(o[1]), o.join(' // '));
    await page.click('text=이번 달'); await page.waitForFunction(() => /보완도면/.test(document.body.innerText));
    // 초과근무: 직원 = 저장하는 시각
    await page.click('text=초과근무 입력'); await page.waitForSelector('.wl-dl button.p:enabled');
    await page.click('.wl-dl button.p'); rec(S, '18:30 전에는 저장 안 됨', /18:30 이후/.test(await page.textContent('.wl-dl')));
    await page.clock.setFixedTime(new Date('2027-01-14T21:10:00+09:00')); await page.fill('#wl-ot-w', '납품 준비');
    await shot(page, 'ot_pc'); await page.click('.wl-dl button.p'); await page.waitForSelector('.wl-dl', { state: 'detached' });
    await page.waitForFunction(() => /18:30~21:10 · 납품 준비/.test(document.body.innerText)); rec(S, '초과근무가 일지에 바로 나옴', true);
    const w = await page.evaluate(() => window.__FAKE_LOG.filter(x => x.table === 'work_logs' && x.op === 'insert').map(x => x.rows[0]));
    rec(S, '초과근무만 보냄(업무·이슈 안 건드림)', w.length === 1 && (!('tasks' in w[0]) && !('issues' in w[0])), JSON.stringify(w));
  } else {
    rec(S, '휴대폰 한 줄 모양', /1\. 14 \(목\)/.test(await page.textContent('.wl-md')) && await page.locator('.tl-mr').count() === 6);
    await page.click('text=초과근무 입력'); rec(S, 'PC 안내', /PC에서만/.test(await page.textContent('.wl-dl')));
  }
  rec(S, '가로 넘침·오류 없음', await over(page) <= 0 && !errors.length, errors.join(' / ') + await over(page)); await ctx.close();
}
async function team(b, size) {
  const S = '전체 업무일지 ' + size, { ctx, page, errors } = await open(b, seed(U(3)), { size });
  await page.goto(BASE + 'worklog.html#all_logs'); await page.waitForSelector(size === 'pc' ? '.wl-t tbody tr' : '.wl-md'); await shot(page, 'team_' + size);
  if (size === 'pc') {
    const l = await lines(page);
    rec(S, '세 팀 모두 · 기록 없음', l.length === 3 && /^설계1팀\|정바다\|미정리/.test(l[0]) && /^설계2팀\|한가람\|보고회/.test(l[1]) && /^지반팀\|오하늘\|\|\|기록 없음/.test(l[2]), l.join(' // '));
    rec(S, '관리팀은 안 나옴', !/윤나무/.test(await page.textContent('.tl-pg')));
    await page.click('text=‹ 전날'); let t = await lines(page); rec(S, '여러 날 기록은 그 사이 날에도', t.filter(x => /현황측량/.test(x)).length === 2, t.join(' // '));
    await page.click('text=달력'); await page.waitForSelector('.wl-cal'); await shot(page, 'team_cal'); await page.click('.wl-cal td button:has-text("11")'); rec(S, '달력으로 이동', /1\. 11 \(월\)/.test(await page.textContent('.wl-nav')) && !(await page.locator('.wl-cal').count()));
    await page.selectOption('select[aria-label="팀"]', '지반팀'); rec(S, '팀 고르기', (await lines(page)).length === 1);
    await page.selectOption('select[aria-label="팀"]', ''); await page.selectOption('select[aria-label="직원"]', U(1)); await page.waitForFunction(() => /기록 6건/.test(document.body.innerText));
    rec(S, '직원을 고르면 한 달', /2027년 1월/.test(await page.textContent('.wl-nav')) && /설계1팀 정바다/.test(await page.textContent('.tl-sub'))); await shot(page, 'team_person');
    await page.selectOption('select[aria-label="직원"]', ''); await page.waitForSelector('text=이날 기록'); rec(S, '전체로 돌아가기', true);
    await page.evaluate(() => { window.__WL_FAIL = true; }); await page.click('text=달력'); await page.click('.wl-cal [aria-label="이전 달"]'); await page.click('.wl-cal td button:has-text("20")'); await page.waitForSelector('.tl-er');
    await page.evaluate(() => { window.__WL_FAIL = false; }); await page.click('text=다시 불러오기'); await page.waitForSelector('.wl-t'); rec(S, '실패 뒤 다시 불러오기', true);
  } else rec(S, '이름별 묶음', await page.locator('.wl-md').count() === 3);
  rec(S, '가로 넘침·오류 없음', await over(page) <= 0 && !errors.filter(e => !/x/.test(e)).length, errors.join(' / ')); await ctx.close();
}
async function admin(b, size) {
  const S = '관리팀 ' + size, { ctx, page, errors } = await open(b, seed(U(4), { perms: { worklog_admin: true } }), { size });
  await page.goto(BASE + 'admin-worklog.html'); await page.waitForSelector(size === 'pc' ? '.wl-t tbody tr' : '.wl-md'); await page.waitForSelector('.wl-todo .i'); await shot(page, 'admin_' + size);
  if (size === 'pc') {
    let l = await lines(page); rec(S, '하루 표', l.length === 1 && /^윤나무\|서류\|26-201.*\|착수계 발급/.test(l[0]), l.join());
    await page.click('#wl-td-td1'); await page.waitForFunction(() => /할 일/.test((document.querySelector('.wl-t') || {}).innerText || '') && /세금계산서/.test(document.querySelector('.wl-t').innerText)); rec(S, '할 일 완료가 일지에', true);
    await page.click('#wl-td-td1'); await page.waitForFunction(() => document.querySelector('.wl-t') && !/세금계산서/.test(document.querySelector('.wl-t').innerText)); rec(S, '잘못 누른 완료 되돌리기', true);
    await page.fill('[aria-label="할 일 추가"]', '새 할 일'); await page.click('.wl-todo .a button'); await page.waitForSelector('.wl-todo .i:has-text("새 할 일")'); rec(S, '할 일 추가', true);
    await page.click('.wl-todo .i:has-text("선금 신청") >> text=지우기'); await page.click('.wl-todo .i >> text=취소'); await page.click('.wl-todo .i:has-text("선금 신청") >> text=고치기'); await page.fill('[aria-label="할 일 고치기"]', '선금 청구'); await page.click('.wl-todo .i >> text=저장'); await page.waitForSelector('.wl-todo .i:has-text("선금 청구")'); rec(S, '할 일 고치기·지우기 취소', true);
    await page.click('text=2026년 업무일지 보기'); await page.waitForSelector('text=연말 정산'); await shot(page, 'admin_archive');
    rec(S, '2026년 일지는 보기만', await page.locator('.page textarea, .itab:visible').count() === 0 && /2026년 관리팀 업무일지/.test(await page.textContent('.pt')), await page.textContent('.pt'));
    await page.click('.wl-date-btn:has-text("▶")'); rec(S, '2026년 뒤로는 안 넘어감', await page.inputValue('.page input[type=date]') === '2026-12-31');
    await page.click('text=지금 업무일지로'); await page.waitForSelector('.wl-todo'); rec(S, '지금 업무일지로', true);
    await page.click('text=달력'); rec(S, '새 일지는 1월 1일부터', await page.isDisabled('.wl-cal [aria-label="이전 달"]'));
  }
  rec(S, '가로 넘침·오류 없음', await over(page) <= 0 && !errors.length, errors.join(' / ') + await over(page)); await ctx.close();
}
async function rest(b) {
  let r = await open(b, seed(U(2)), { size: 'pc' }); await r.page.goto(BASE + 'worklog.html#history'); await r.page.waitForSelector('.wl-nav');
  rec('그 밖', '옛 주소 #history = 내 업무일지', /내 업무일지/.test(await r.page.textContent('.wl-hd')) && /#my_log/.test(r.page.url()));
  await r.page.click('text=초과근무 입력'); await r.page.waitForSelector('.wl-dl button.p:enabled'); await r.page.selectOption('#wl-ot-h', '20'); await r.page.click('.wl-dl button.p'); await r.page.waitForSelector('.wl-dl', { state: 'detached' });
  await r.page.waitForFunction(() => /18:30~20:30/.test(document.body.innerText)); rec('그 밖', '팀장은 종료 시각을 고름', true); await r.ctx.close();
  r = await open(b, seed(U(1))); await r.page.goto(BASE + 'timeline.html'); await r.page.waitForSelector('.tl-cal'); rec('그 밖', '타임라인 = 날짜별만, 오늘', !(await r.page.locator('.tl-tabs').count()) && /1\. 14/.test(await r.page.textContent('.tl-dn'))); await r.ctx.close();
  // 12월 31일까지는 예전 화면 그대로
  r = await open(b, seed(U(1)), { at: OLD }); await r.page.goto(BASE + 'worklog.html'); await r.page.waitForSelector('.main-content textarea, .main-content input');
  await shot(r.page, 'old_my'); rec('12월 31일', '직접 쓰는 화면 · 내 기록 메뉴', !(await r.page.locator('.wl-nav').count()) && /내 기록/.test(await side(r.page)), r.errors.join()); await r.ctx.close();
  r = await open(b, seed(U(1)), { at: OLD }); await r.page.goto(BASE + 'timeline.html'); await r.page.waitForSelector('.tl-tabs'); rec('12월 31일', '타임라인 두 탭', true); await r.ctx.close();
  r = await open(b, seed(U(4), { perms: { worklog_admin: true } }), { at: OLD }); await r.page.goto(BASE + 'admin-worklog.html'); await r.page.waitForSelector('.itab'); rec('12월 31일', '관리팀 쓰는 화면', await r.page.locator('.itab').count() === 2 && !r.errors.length, r.errors.join()); await r.ctx.close();
}
(async () => {
  const b = await chromium.launch(), T = [['my pc', () => my(b, 'pc')], ['my m', () => my(b, 'mobile')], ['team pc', () => team(b, 'pc')], ['team m', () => team(b, 'mobile')], ['admin pc', () => admin(b, 'pc')], ['admin m', () => admin(b, 'mobile')], ['rest', () => rest(b)]];
  await Promise.all(T.map(async ([n, f]) => { try { await f(); } catch (e) { rec(n, '멈춤', false, e.message.split('\n').slice(0, 4).join(' ')); } }));
  await b.close();
  res.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.s + ' — ' + r.t + (r.ok ? '' : ' :: ' + r.got)));
  const bad = res.filter(r => !r.ok).length; console.log(res.length - bad + '/' + res.length); process.exit(bad ? 1 : 0);
})();
