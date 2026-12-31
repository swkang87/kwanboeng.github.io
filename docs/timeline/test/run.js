/* 진행현황 · 직원 타임라인 화면 시험(헤드리스 + 가짜 DB, 가짜 이름)
 *   실행: NODE_PATH=<react·react-dom·@babel/standalone 이 있는 node_modules> [SHOTS=폴더] node docs/timeline/test/run.js
 */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const REPO = process.env.REPO || path.resolve(__dirname, '../../..');
const NM = process.env.NM || (process.env.NODE_PATH || '').split(':')[0];
// 대화 시험의 가짜 DB 에 타임라인 함수만 더한다. 실제 DB 규칙(권한·정리·표시)은 run_db.sh 가 시험한다
const FAKE = fs.readFileSync(path.join(__dirname, '../../chat/test/fake-sb.js'), 'utf8').replace('var RPC = {', `var RPC = {
    timeline_project: function (a) { if (window.__TL_FAIL) throw new Error('x'); return clone(SEED.tl[a.p_project] || { can_edit: true, rows: [], raw: [] }); },
    timeline_person: function (a) { return clone((SEED.tlp[a.p_user] || {})[a.p_year] || { first_year: 2026, rows: [], raw: [] }); },
    timeline_month: function (a) { if (window.__TL_FAIL) throw new Error('x'); return clone((SEED.tlm || {})[a.p_month.slice(0, 7)] || { rows: [], raw: [], sys: [], away: [] }); },
    timeline_staff: function () { return clone(SEED.staff); },
    timeline_update: function (a) { Object.keys(SEED.tl).forEach(function (k) { var d = SEED.tl[k];
      if (a.p_hide) d.rows = d.rows.filter(function (r) { return r.id !== a.p_id; });
      d.rows.forEach(function (r) { if (r.id === a.p_id) { r.date = a.p_date; r.end = a.p_end; r.kind = a.p_kind; r.content = a.p_content; r.check = false; r.people = a.p_people;
        r.names = SEED.staff.filter(function (x) { return a.p_people.indexOf(x.id) >= 0; }).map(function (x) { return x.name; }).concat(a.p_people_text ? [a.p_people_text] : []); } }); }); return null; },`);
const BASE = 'http://t.local/';
const SHOTS = process.env.SHOTS || '';


const Y = new Date().getFullYear();   // 올해 자료로 시험
const U = (n) => 'a0000000-0000-4000-8000-00000000000' + n, P = (n) => 'b0000000-0000-4000-8000-00000000000' + n, R = (n) => 'd0000000-0000-4000-8000-0000000000' + String(n).padStart(2, '0');
const users = [
  { id: U(1), name: '정바다', role: 'employee', team_id: 't1', auth_id: 'auth-1' },
  { id: U(2), name: '한가람', role: 'manager', team_id: 't1', auth_id: 'auth-2' },
  { id: U(3), name: '오하늘', role: 'employee', team_id: 't2', auth_id: 'auth-3' },
  { id: U(5), name: '협력업체', role: 'contractor', team_id: null, auth_id: 'auth-5' },
];
const projects = [
  { id: P(1), name: '○○천 재해예방사업 실시설계용역', mgmt_no: '26-201', status: '진행중', category: '관급', pm_id: U(2), client: '○○시', start_date: Y + '-01-05', end_date: Y + '-12-30' },
  { id: P(2), name: '△△리 하수도 정비 기본 및 실시설계용역', mgmt_no: '26-202', status: '진행중', category: '관급', pm_id: U(3), client: '△△군', start_date: Y + '-02-01', end_date: (Y + 1) + '-02-28' },
];
const row = (n, d, kind, content, names, o) => Object.assign({ id: R(n), date: Y + '-' + d, end: null, kind, content, people: names.map(x => (users.find(u => u.name === x) || {}).id).filter(Boolean), people_text: null, names, check: false }, o || {});
const rows = [
  row(1, '03-26', 'report', '중간보고회. 2번 개소 옹벽 높이 다시 검토하기로 함', ['한가람', '정바다']),
  row(2, '03-20', 'admin', '수량산출서·내역서 1차분 메일 송부', ['정바다']),
  row(3, '03-12', 'design', '3개소 중 1개소 도면 완료', ['정바다'], { check: true }),
  row(4, '02-24', 'site', '2번 개소 추가측량', ['오하늘', '정바다']),
  row(5, '02-10', 'meet', '발주처 협의. 배수로 노선 변경 요청받음', ['한가람']),
  row(6, '01-12', 'site', '현황측량 완료', ['오하늘', '정바다'], { end: Y + '-01-13' }),
  row(7, '01-07', 'admin', '착수계 제출(문서24)', ['오하늘']),
];
const raw = [
  { id: 'c1', date: Y + '-03-31', content: '보완도면 작업 시작', files: null, names: ['정바다'] },
  { id: 'c2', date: Y + '-03-30', content: '발주처에서 보완요청 옴. 2번 개소 배수 계획', files: null, names: ['한가람'] },
];
function seed(me, o) {
  o = o || {};
  const of = (r, p) => Object.assign({}, r, { project_id: P(p), no: projects[p - 1].mgmt_no, project: projects[p - 1].name });
  return { me, users, projects, staff: users.slice(0, 3).map(u => ({ id: u.id, name: u.name })),
    project_members: [], chat_messages: [], chat_reads: [], chat_mutes: [], chat_prefs: [], perms: {},
    weekly_reports: projects.map((p, i) => ({ id: 'w' + i, project_id: p.id, week_date: Y + '-01-05', progress: i ? 20 : 65, summary: '도면 작성 중' })),
    tl: { [P(1)]: { can_edit: !!o.edit, rows, raw } },
    tlp: { [U(1)]: { [Y]: { first_year: Y - 1, rows: rows.filter(r => r.names.includes('정바다')).map(r => of(r, 1)).concat([of(row(20, '03-18', 'site', '관로 노선 현장 확인', ['정바다']), 2)]),
      away: [{ id: 's1', kind: 'out', date: Y + '-03-24', end: null, content: '○○시청 하천과' }, { id: 's2', kind: 'trip', date: Y + '-03-16', end: Y + '-03-17', content: '△△리 현장' },
        { id: 's3', kind: 'out', date: Y + '-03-10', end: null, content: null }, { id: 'l1', kind: 'leave', date: Y + '-03-19', end: null, type: '연차', days: 0.5, from: '14:00', to: '18:00' },
        { id: 'l2', kind: 'leave', date: Y + '-02-26', end: Y + '-02-27', type: '연차', days: 2, from: null, to: null }], raw: [of(raw[0], 1)] } } } };
}
const results = [];
function rec(sc, step, ok, actual) { results.push({ sc, step, ok: !!ok, actual: actual === undefined ? '' : String(actual) }); }
async function open(browser, o) {
  const ctx = await browser.newContext({ viewport: o.viewport || { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage(); page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  const cfg = fs.readFileSync(path.join(REPO, 'config.js'), 'utf8').replace(/ENABLED:\s+(?:true|false),(\s+PUSH:)/, 'ENABLED:           ' + (o.enabled ? 'true' : 'false') + ',$1').replace(/ATTACH:(\s+)false/, 'ATTACH:$1true');
  await page.route('**/*', async route => {
    const url = route.request().url();
    if (url.startsWith(BASE)) {
      let p = decodeURIComponent(new URL(url).pathname);
      if (p === '/config.js') return route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: cfg });
      if (p === '/__fake.js') return route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: FAKE });
      const file = path.join(REPO, p);
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({ status: 404, body: '' });
      let body = fs.readFileSync(file);
      let ct = 'application/octet-stream';
      if (p.endsWith('.html')) {
        ct = 'text/html; charset=utf-8';
        let s = body.toString('utf8').replace(/\sintegrity="[^"]*"/g, '');
        s = s.replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^"]*"[^>]*><\/script>/,
          '<script>window.__SEED=' + JSON.stringify(o.seed).replace(/</g, '\\u003c') + ';</script><script src="/__fake.js"></script>');
        body = s;
      } else if (p.endsWith('.js')) ct = 'application/javascript; charset=utf-8';
      else if (p.endsWith('.css')) ct = 'text/css';
      else if (p.endsWith('.png')) ct = 'image/png';
      return route.fulfill({ status: 200, contentType: ct, body });
    }
    if (url.includes('react@18.3.1/umd/react.production.min.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: fs.readFileSync(path.join(NM, 'react/umd/react.production.min.js')) });
    if (url.includes('react-dom@18.3.1/umd/react-dom.production.min.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: fs.readFileSync(path.join(NM, 'react-dom/umd/react-dom.production.min.js')) });
    if (url.includes('@babel/standalone')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: fs.readFileSync(path.join(NM, '@babel/standalone/babel.min.js')) });
    if (/\.css(\?|$)|fonts\.googleapis|pretendard/.test(url)) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    return route.fulfill({ status: 204, body: '' });
  });
  const me = o.seed.users.find(u => u.id === o.seed.me);
  await ctx.addInitScript(({ user, tauri, deskFeatures }) => {
    try {
      if (!sessionStorage.getItem('__t_init')) {
        sessionStorage.setItem('kwanbo_session', JSON.stringify(user));
        sessionStorage.setItem('kwanbo_login_ts', String(Date.now()));
        sessionStorage.setItem('kwanbo_desk_unlocked', JSON.stringify({ uid: user.id }));
        sessionStorage.setItem('__t_init', '1');
      }
    } catch (e) {}
    if (tauri) {
      window.__DESK_CALLS = [];
      window.__DESK_HANDLERS = {
        desk_config: () => ({ pollSeconds: 15, lockIdleMinutes: 0, features: deskFeatures }),
        desk_notify: () => null, desk_badge: () => null,
        desk_chat_attach: (a) => ({ ok: true, folder: '\\\\nas\\작업중\\용역\\2026\\26-101_도로\\주고받은 파일\\20261212',
          items: [{ name: (a.req.pick === 'drop' ? '끌어온.pdf' : '배치도_v2.dwg'), orig: '배치도.dwg', path: '\\\\nas\\작업중\\용역\\2026\\26-101_도로\\주고받은 파일\\20261212\\배치도_v2.dwg', kind: 'file', size: 2048000 }] }),
        desk_chat_open: (a) => (a.req.mode === 'fetch' ? { ok: true, dest: 'C:\\Users\\me\\Downloads\\배치도_v2.dwg' } : { ok: true }),
      };
      window.__TAURI__ = { core: { invoke: function (cmd, args) { window.__DESK_CALLS.push({ cmd, args: JSON.parse(JSON.stringify(args || {})) }); const h = window.__DESK_HANDLERS[cmd]; return Promise.resolve(h ? h(args || {}) : null); } } };
    }
  }, { user: me, tauri: !!o.tauri, deskFeatures: o.deskFeatures || ['chat'] });
  return { ctx, page, errors };
}

const SZ = { pc: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } };
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const over = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return Math.max(e.scrollWidth - e.clientWidth, document.documentElement.scrollWidth - innerWidth); }, sel);
const updates = page => page.evaluate(() => window.__FAKE_LOG.filter(x => x.op === 'rpc' && x.name === 'timeline_update').length);

async function drawer(browser, size, edit) {
  const S = '진행현황 ' + size + (edit ? ' PM' : ' 직원');
  const { ctx, page, errors } = await open(browser, { enabled: true, viewport: SZ[size], seed: seed(U(edit ? 2 : 1), { edit }) });
  await page.goto(BASE + 'project.html#weekly');
  const go = page.locator('.tl-go:visible');
  await go.first().waitFor({ timeout: 30000 });
  rec(S, '용역마다 단추', await go.count() === 2, await go.count());
  await shot(page, 'weekly_' + size);
  const at = await page.$$eval('.tl-go', a => a.filter(e => e.offsetParent).findIndex(e => { let x = e; while (x && !/설계용역/.test(x.textContent)) x = x.parentElement; return /재해예방/.test(x.textContent); }));
  const btn = go.nth(at);
  const hash = await page.evaluate(() => location.hash), hist = await page.evaluate(() => history.length);
  const openIt = async () => { await btn.click(); await page.waitForSelector('.tl-t tbody tr'); };
  await openIt();
  rec(S, '제목 줄', /26-20\d .*PM .*공정률 \d+%/.test(await page.textContent('.tl-sub')), await page.textContent('.tl-sub'));
  const t2 = await page.$$eval('.tl-t tbody tr', a => a.map(x => x.innerText.replace(/\s+/g, ' ')));
  rec(S, '최신순 9줄, 미정리 포함', t2.length === 9 && /3\. 31 미정리/.test(t2[0]) && /1\. 7 행정/.test(t2[8]), t2.length + ' / ' + t2[0]);
  rec(S, '여러 날 표시', t2.some(x => /1\. 12~13/.test(x)));
  rec(S, '원래 글이 바뀐 줄 「다시 확인」', t2.filter(x => /다시 확인/.test(x)).length === 1);
  rec(S, '고치기 단추', (await page.locator('.tl-ed').count()) === (edit ? 7 : 0), await page.locator('.tl-ed').count());
  rec(S, '가로 넘침 없음', await over(page, '.tl-dr') <= 0, await over(page, '.tl-dr'));
  await shot(page, 'drawer_' + size + (edit ? '_pm' : ''));
  if (edit) {
    await page.locator('.tl-t tr', { hasText: '1개소 도면 완료' }).locator('.tl-ed').click();
    await page.waitForSelector('.tl-pp input');
    await page.waitForFunction(() => document.querySelectorAll('.tl-pp input').length === 3);
    await shot(page, 'edit_' + size);
    rec(S, '고치기 넘침 없음', await over(page, '.tl-dr') <= 0, await over(page, '.tl-dr'));
    await page.fill('.tl-f textarea', '  '); await page.click('.tl-f .tl-b.p');
    rec(S, '빈 내용 막음', /내용을 넣어/.test(await page.textContent('.tl-er')) && await updates(page) === 0);
    await page.fill('.tl-f textarea', '3개소 중 1개소 도면 완료(수정)'); await page.click('.tl-f .tl-b.p');
    await page.waitForSelector('.tl-f', { state: 'detached' });
    await page.waitForSelector('.tl-t tr:has-text("(수정)")');
    rec(S, '저장하면 바뀌고 「다시 확인」 사라짐', await page.locator('.tl-ck').count() === 0);
    await page.locator('.tl-ed').first().click(); await page.click('.tl-f .tl-lnk');
    rec(S, '빼기 전에 물음', /뺄까요/.test(await page.textContent('.tl-f')) && await updates(page) === 1);
    await page.click('.tl-f .tl-b.p'); await page.waitForFunction(() => document.querySelectorAll('.tl-t tbody tr').length === 8);
    rec(S, '빼면 줄이 사라짐', true);
  }
  await page.click('.tl-tg button:has-text("공정표")'); await page.waitForSelector('.tl-g');
  rec(S, '공정표 칸', (await page.$$eval('.tl-g th', a => a.map(x => x.textContent).join())) === '일자,행정,협의,현장,설계,보고회');
  rec(S, '공정표 아래 정리 전 글', /정리 전인 글 2개/.test(await page.textContent('.tl-h3')));
  rec(S, '공정표에서 창은 넘치지 않음', await over(page, '.tl-dr') <= 0, await over(page, '.tl-dr'));
  await shot(page, 'grid_' + size);
  await page.goBack(); await page.waitForSelector('.tl-ov', { state: 'detached' });
  rec(S, '뒤로 = 창만 닫힘, 주소 그대로', await page.evaluate(() => location.hash) === hash && await go.count() === 2, await page.evaluate(() => location.hash));
  await btn.click(); await page.waitForSelector('.tl-tg .on');
  rec(S, '고른 모양 기억', await page.textContent('.tl-tg .on') === '공정표');
  await page.click('.tl-x'); await page.waitForSelector('.tl-ov', { state: 'detached' });
  rec(S, '닫은 뒤 본문 스크롤 풀림', await page.evaluate(() => document.body.style.overflow) === '');
  rec(S, '오류 0', !errors.length, errors.join(' / ').slice(0, 300));
  await ctx.close();
}
async function person(browser, size) {
  const S = '직원 타임라인 ' + size;
  const { ctx, page, errors } = await open(browser, { enabled: true, viewport: SZ[size], seed: seed(U(1)) });
  await page.goto(BASE + 'timeline.html');
  await page.waitForSelector('.tl-t tbody tr', { timeout: 20000 });
  const n = () => page.locator('.tl-pg .tl-t tbody tr').count();
  rec(S, '내 기록부터', await page.textContent('.tl-hd h2') === '정바다' && await n() === 12, await n());
  const txt = (await page.locator('.tl-pg .tl-t tbody tr').allTextContents()).join('|');
  rec(S, '출장·외근·휴가', /3\. 16~17출장△△리 현장/.test(txt) && /3\. 24외근○○시청 하천과/.test(txt) && /3\. 10외근\(행선지 안 적음\)/.test(txt) && /3\. 19휴가반차 14:00~18:00/.test(txt) && /2\. 26~27휴가연차 2일/.test(txt), txt);
  rec(S, '용역 목록에 빈 항목 없음', await page.locator('select[aria-label="용역"] option').count() === 3);
  rec(S, '가로 넘침 없음', await over(page, '.tl-pg') <= 0, await over(page, '.tl-pg'));
  await shot(page, 'person_' + size);
  if (size === 'pc') rec(S, '업무관리 메뉴에 있음', /타임라인/.test(await page.textContent('.sys-side')));
  await page.selectOption('select[aria-label="용역"]', P(2)); rec(S, '용역 고르기', await n() === 1, await n());
  await page.selectOption('select[aria-label="용역"]', '');
  await page.locator('.tl-pg .tl-t .tl-lnk').first().click(); await page.waitForSelector('.tl-dr .tl-t');
  rec(S, '용역 이름 → 진행현황', /재해예방/.test(await page.textContent('.tl-dr .tl-sub')));
  await page.keyboard.press('Escape'); await page.waitForSelector('.tl-ov', { state: 'detached' });
  await page.selectOption('select[aria-label="직원"]', U(3)); await page.waitForSelector('.tl-em:has-text("기록이 없어요")');
  rec(S, '다른 직원 · 빈 화면', await page.textContent('.tl-hd h2') === '오하늘');
  await page.selectOption('select[aria-label="직원"]', U(1)); await page.waitForSelector('.tl-pg .tl-t');
  await page.selectOption('select[aria-label="연도"]', String(Y - 1)); await page.waitForSelector('.tl-em:has-text("' + (Y - 1) + '년 기록이")');
  rec(S, '지난해 고르기', true);
  rec(S, '오류 0', !errors.length, errors.join(' / ').slice(0, 300));
  await ctx.close();
}
async function day(browser, size) {
  const S = '날짜별 ' + size, m = size === 'mobile', o = seed(U(1));
  // 요일이 늘 같게 2026년 3월로 고정
  const at = (r, p) => Object.assign({}, r, p ? { project_id: P(p), no: projects[p - 1].mgmt_no, project: projects[p - 1].name } : {});
  const x = (id, date, kind, content, names, e) => Object.assign({ id, date, end: null, kind, content, names }, e || {});
  o.tlm = { '2026-03': {
    rows: [at(x('r2', '2026-03-25', 'site', '현황측량', ['오하늘', '정바다'], { end: '2026-03-27' }), 2), at(x('r1', '2026-03-26', 'report', '중간보고회. 2번 개소 옹벽 높이 다시 검토하기로 함', ['한가람', '정바다'], { check: true }), 1)],
    raw: [at(x('c1', '2026-03-26', undefined, '발주처에서 보완요청 옴', ['한가람']), 1)],
    sys: [at({ id: 's1', date: '2026-03-26', content: '계약 변경 1차' }, 1)],
    away: [x('l1', '2026-03-26', 'leave', undefined, ['한가람'], { end: '2026-03-30', type: '연차', days: 3 }), x('o1', '2026-03-26', 'out', '○○시청 하천과', ['오하늘'])] },
    '2026-02': { rows: [], raw: [at(x('c9', '2026-02-28', undefined, '2월 끝 글', ['정바다']), 2)], sys: [], away: [] } };
  const { ctx, page, errors } = await open(browser, { enabled: true, viewport: SZ[size], seed: o });
  const items = m ? '.tl-mr' : '.tl-day .tl-t tbody tr';
  const texts = () => page.$$eval(items, a => a.map(e => e.innerText.replace(/\s+/g, ' ').trim()));
  const calls = () => page.evaluate(() => window.__FAKE_LOG.filter(v => v.op === 'rpc' && v.name === 'timeline_month').length);
  const calDay = d => page.locator('.tl-cal td button[aria-label^="3. ' + d + '"]').first();
  await page.goto(BASE + 'timeline.html'); await page.waitForSelector('.tl-tabs', { timeout: 20000 });
  await page.click('.tl-tabs button:has-text("날짜별")'); await page.waitForSelector('.tl-em:has-text("이날은 기록이 없어요")');
  const now = await page.evaluate(() => Sysbar.dtDate(new Date().toISOString()));
  rec(S, '처음은 오늘, 주소에 날짜', await page.evaluate(() => location.hash) === '#day/' + now, await page.evaluate(() => location.hash));
  rec(S, '오늘이면 다음날 막힘', await page.locator('button[aria-label="다음날"]').isDisabled());
  await page.evaluate(() => { location.hash = '#day/2026-03-26'; }); await page.waitForSelector(items);
  const t = await texts();
  rec(S, '제목 · 건수', /2026\. 3\. 26 \(목\)/.test(await page.textContent('.tl-dn h2')) && /기록 6건/.test(await page.textContent('.tl-dc')), await page.textContent('.tl-dn'));
  const kinds = t.map(v => (v.match(/보고회|현장|자동|미정리|외근|휴가/) || [''])[0]).join();
  rec(S, '용역끼리 모이고 출장·휴가는 아래', kinds === '보고회,자동,미정리,현장,외근,휴가', t.join(' | '));
  rec(S, '여러 날 표시 · 다시 확인 · 이름', t.some(v => /현황측량 ?3\. 25~27/.test(v) && /오하늘, 정바다/.test(v)) && t.some(v => /다시 확인/.test(v)), t.join(' | '));
  rec(S, '미정리만 글씨색', await page.locator(m ? '.tl-mr.raw' : '.tl-day tr.raw').count() === 1);
  rec(S, '가로 넘침 없음', await over(page, '.tl-pg') <= 0, await over(page, '.tl-pg'));
  await shot(page, 'day_' + size);
  if (m) { rec(S, '달력은 접혀 있음', await page.locator('.tl-cal').count() === 0); await page.click('.tl-n:has-text("달력")'); await page.waitForSelector('.tl-cal'); await shot(page, 'day_cal_mobile'); rec(S, '달력 펴도 넘침 없음', await over(page, '.tl-pg') <= 0); }
  const nums = await page.$$eval('.tl-cal td button', a => a.map(b => b.childNodes[0].textContent + ':' + b.querySelector('i').textContent).filter(v => !/:$/.test(v)).join());
  rec(S, '달력 숫자(토·일 휴가 뺌)', nums === '25:1,26:6,27:2,30:1', nums);
  await calDay('27').click(); await page.waitForFunction(() => /3\. 27/.test(document.querySelector('.tl-dn h2').textContent));
  rec(S, '날짜 누르면 그날 · 숫자 = 목록', (await texts()).length === 2 && /기록 2건/.test(await page.textContent('.tl-dc')) && (!m || await page.locator('.tl-cal').count() === 0));
  await page.click('button[aria-label="다음날"]'); await page.waitForSelector('.tl-em');
  rec(S, '토요일은 휴가 안 나옴', /3\. 28 \(토\)/.test(await page.textContent('.tl-dn h2')));
  await page.evaluate(() => { location.hash = '#day/2026-03-01'; }); await page.waitForSelector('.tl-dn h2:has-text("3. 1 ")');
  const c0 = await calls(); await page.click('button[aria-label="전날"]'); await page.waitForSelector(items);
  rec(S, '달을 넘겨 전날', /2\. 28 \(토\)/.test(await page.textContent('.tl-dn h2')) && /2월 끝 글/.test((await texts())[0]) && await calls() === c0 + 1, await calls() - c0);
  if (!m) {
    await page.click('button[aria-label="이전 달"]'); await page.waitForSelector('.tl-cal .h:has-text("2026년 1월")');
    rec(S, '달만 넘기면 고른 날은 그대로', /2\. 28/.test(await page.textContent('.tl-dn h2')) && (await texts()).length === 1);
    await page.click('.tl-day .tl-lnk'); await page.waitForSelector('.tl-dr'); rec(S, '용역 이름 → 진행현황', /하수도/.test(await page.textContent('.tl-dr .tl-sub')));
    await page.keyboard.press('Escape'); await page.waitForSelector('.tl-ov', { state: 'detached' });
    rec(S, '창을 닫아도 그 날짜', await page.evaluate(() => location.hash) === '#day/2026-02-28' && /2\. 28/.test(await page.textContent('.tl-dn h2')));
    await page.reload(); await page.waitForSelector(items); rec(S, '새로고침해도 그 날짜', /2\. 28/.test(await page.textContent('.tl-dn h2')));
    await page.evaluate(() => { window.__TL_FAIL = 1; location.hash = '#day/2025-05-05'; }); await page.waitForSelector('.tl-er');
    await page.evaluate(() => { window.__TL_FAIL = 0; }); await page.click('.tl-er .tl-lnk'); await page.waitForSelector('.tl-em:has-text("기록이 없어요")');
    rec(S, '실패하면 다시 불러오기', true);
    await page.evaluate(() => { location.hash = '#day/2099-13-45'; }); await page.waitForFunction(n => document.querySelector('.tl-dn h2').textContent.includes(n), String(+now.slice(5, 7)) + '. ' + String(+now.slice(8)));
    rec(S, '틀린 날짜 = 오늘', true);
  }
  await page.click('.tl-tabs button:has-text("직원별")'); await page.waitForSelector('select[aria-label="직원"]');
  rec(S, '직원별로 돌아감', await page.evaluate(() => location.hash) === '');
  rec(S, '오류 0', !errors.length, errors.join(' / ').slice(0, 300));
  await ctx.close();
}
async function contractor(browser) {
  const { ctx, page } = await open(browser, { enabled: true, viewport: SZ.pc, seed: seed(U(5)) });
  await page.goto(BASE + 'timeline.html'); await page.waitForSelector('.ch-msg', { timeout: 20000 });
  const calls = await page.evaluate(() => window.__FAKE_LOG.filter(x => x.op === 'rpc' && /^timeline_/.test(x.name)).length);
  rec('협력업체', '볼 수 없고 자료도 부르지 않음', /직원만/.test(await page.textContent('.ch-msg')) && calls === 0, calls);
  await ctx.close();
}
(async () => {
  const b = await chromium.launch();
  for (const [f, a] of [[drawer, ['pc']], [drawer, ['pc', true]], [drawer, ['mobile']], [drawer, ['mobile', true]], [person, ['pc']], [person, ['mobile']], [contractor, []], [day, ['pc']], [day, ['mobile']]].filter((x, i) => !process.env.ONLY || +process.env.ONLY === i)) {
    try { await f(b, ...a); } catch (e) { rec(f.name + ' ' + a.join(), '끝까지', false, e.message.split('\n').slice(0, 3).join(' ')); }
  }
  await b.close();
  results.forEach(r => console.log((r.ok ? 'PASS' : 'FAIL') + ' | ' + r.sc + ' | ' + r.step + (r.ok ? '' : ' | ' + r.actual)));
  const p = results.filter(r => r.ok).length; console.log('TOTAL ' + p + '/' + results.length); process.exit(p === results.length ? 0 : 1);
})();
