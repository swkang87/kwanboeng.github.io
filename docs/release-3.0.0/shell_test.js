/* 관보ERP 3.0.0 — 셸(erp.html) + 홈 대시보드 + 「오늘 사무실」 + 프로젝트 대화를 합친 화면 시험(가짜 서버 · 가짜 이름)
 *   NM=<react·react-dom·@babel/standalone 의 node_modules> NODE_PATH=$(npm root -g) SHOTS=<사진 폴더> node docs/release-3.0.0/shell_test.js
 */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.resolve(__dirname, '../..'), NM = process.env.NM, SHOTS = process.env.SHOTS || '', BASE = 'http://t.local/';
const FAKE0 = fs.readFileSync(path.join(REPO, 'docs/chat/test/fake-sb.js'), 'utf8');
const layout = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/office-view/layout.json')));
const D = '2026-12-29';
const U = n => 'a0000000-0000-4000-8000-0000000000' + String(n).padStart(2, '0'), P = n => 'b0000000-0000-4000-8000-00000000000' + n;
const NAME = ['가나다', '나다라', '다라마', '라마바', '마바사', '바사아', '사아자', '아자차', '자차카', '차카타'];
const POS = ['실장', '대리', '주임', '이사', '이사', '대리', '대리', '상무', '부장', '대리'];
const TEAM = ['관리팀', '관리팀', '설계2팀', '설계2팀', '지반팀', '지반팀', '설계1팀', '설계1팀', '설계1팀', '설계1팀'];
layout.seats.slice(0, 10).forEach((s, i) => { s.userId = U(i + 1); });
const staff = NAME.map((n, i) => ({ id: U(i + 1), name: n, team: TEAM[i], position: POS[i], status: 'office', destination: null, returnAt: null, leaveType: null, leaveFrom: null, leaveTo: null, leaveActive: false, updatedByName: null, updatedAt: null, canEdit: true }));
Object.assign(staff[2], { status: 'leave', leaveType: '연차', leaveActive: true });
Object.assign(staff[3], { status: 'out', destination: '○○군 현장', returnAt: D + 'T16:00:00+09:00' });
Object.assign(staff[5], { status: 'trip', destination: '○○시청', returnAt: '2026-12-30T18:00:00+09:00' });
Object.assign(staff[7], { status: 'meet', destination: '회의실', returnAt: D + 'T15:00:00+09:00' });
const FAKE = FAKE0.replace("'chat_prefs'].forEach", "'chat_prefs', 'office_layouts', 'notices', 'notice_reads', 'home_prefs', 'user_prefs', 'company_events'].forEach")
  .replace("invoke: function () { return Promise.resolve({ data: null, error: null }); }", "invoke: function () { return Promise.resolve({ data: SEED.weather, error: null }); }")
  .replace('var RPC = {', `var RPC = {
  home_polls: function () { return []; },
  home_me: function () { return { id: ME, name: meRow().name, team: '관리팀', isAdminTeam: true }; },
  home_today: function () { return { date: '${D}', staff: SEED.staff, nextChange: null }; },`);
if (!/home_polls/.test(FAKE) || !/SEED\.weather/.test(FAKE) || !/'company_events'\]/.test(FAKE)) throw new Error('가짜 서버에 홈 함수를 넣지 못함');
function seed(perms, role, favs) {
  return { me: U(1), perms, staff,
    users: NAME.map((n, i) => ({ id: U(i + 1), name: n, role: i ? 'employee' : (role || 'employee'), team_id: 't' + (i >> 1), auth_id: 'auth-' + i })),
    projects: [{ id: P(1), name: '○○ 도로 실시설계', mgmt_no: '26-101', client_short: '○○시', status: '진행중', category: '관급', pm_id: U(2) }, { id: P(2), name: '△△ 하수도 정비', mgmt_no: '26-201', status: '진행중', category: '관급', pm_id: U(3) }],
    project_members: [{ id: 'm1', project_id: P(1), user_id: U(1), role: 'support' }],
    chat_messages: [1, 2, 3].map(i => ({ id: 'c0000000-0000-4000-8000-00000000000' + i, project_id: P(1), author_id: U(2), author_name: NAME[1], kind: 'text', body: ['측량 성과 보고서 올렸습니다', '도면 검토 부탁드립니다', '내일 10시 현장 회의입니다'][i - 1], reply_to: null, mentions: [], attachments: [], created_at: `2026-12-28T0${i}:00:00.000000+00:00`, deleted: false })),
    chat_reads: [], chat_mutes: [], chat_prefs: [{ user_id: U(1), notice_ack_at: '2026-12-20T00:00:00+00:00' }],
    office_layouts: [{ id: 'L1', is_active: true, layout, updated_at: 'v1' }], company_events: [{ id: 'e1', title: '전 직원 회의', date: '2026-12-30', end_date: null, category: '일반' }],
    weather: { label: '부산', updatedAt: D + 'T14:00:00+09:00', current: { temp: 6, sky: '맑음' }, hourly: [], error: null }, home_prefs: [], user_prefs: favs ? [{ user_id: U(1), key: 'erp.favorites', value: { items: favs } }] : [],
    notices: [{ id: 'n1', title: '연말 휴무 안내', content: '12월 31일은 오전 근무입니다.', author_name: NAME[1], created_at: '2026-12-28T01:00:00+00:00', important: true }], notice_reads: [],
  };
}
const CDN = [['react@18', 'react/umd/react.production.min.js'], ['react-dom@18', 'react-dom/umd/react-dom.production.min.js'], ['@babel/standalone', '@babel/standalone/babel.min.js']];
let ok = 0, bad = 0;
const T = (n, good, got) => { good ? ok++ : bad++; console.log(`| ${n} | ${good ? 'PASS' : 'FAIL ' + JSON.stringify(got)} |`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function open(br, { file = 'erp.html', width = 1440, height = 900, perms = {}, role, release = true, attach = true, dash = false, tauri = true, favs = null }) {
  const mobile = width < 500;
  const ctx = await br.newContext({ viewport: { width, height }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
  ctx.setDefaultTimeout(20000);
  const page = await ctx.newPage(), errs = [], reqs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|manifest/.test(m.text())) errs.push(m.text()); });
  let cfg = fs.readFileSync(path.join(REPO, 'config.js'), 'utf8');
  if (release) cfg = cfg.replace(/ENABLED:\s+false,(\s+PUSH:)/, 'ENABLED: true,$1').replace(/STAGE:(\s*)'manage'/g, "STAGE:$1'all'");   // 공개 때 바꿀 값
  else cfg = cfg.replace(/ENABLED:\s+true,(\s+PUSH:)/, 'ENABLED: false,$1').replace(/STAGE:(\s*)'all'/g, "STAGE:$1'manage'");   // 공개 설정 브랜치에서도 공개 전 모습을 시험
  cfg = cfg.replace(/ATTACH:(\s+)(true|false),/, 'ATTACH:$1' + attach + ',');
  cfg = cfg.replace(/(HOME_DASHBOARD: \{\s+ENABLED:\s*)(true|false)/, '$1' + dash);   // 새 홈은 꺼 둠(2026-12-31) — 다시 켤 때를 위해 dash:true 로도 시험
  const sd = seed(perms, role, favs);
  await page.route('**/*', async r => {
    const url = r.request().url();
    if (url.startsWith(BASE)) {
      const p = decodeURIComponent(new URL(url).pathname); reqs.push(p);
      if (p === '/config.js') return r.fulfill({ contentType: 'text/javascript; charset=utf-8', body: cfg });
      if (p === '/__fake.js') return r.fulfill({ contentType: 'text/javascript; charset=utf-8', body: FAKE });
      const f = path.join(REPO, p);
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.fulfill({ status: 404, body: '' });
      if (p.endsWith('.html')) return r.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(f, 'utf8').replace(/\sintegrity="[^"]*"/g, '')
        .replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^"]*"[^>]*><\/script>/, () => '<script>window.__SEED=' + JSON.stringify(sd).replace(/</g, '\\u003c') + ';</script><script src="/__fake.js"></script>') });
      return r.fulfill({ contentType: /\.jsx?$/.test(p) ? 'text/javascript; charset=utf-8' : p.endsWith('.css') ? 'text/css' : 'application/octet-stream', body: fs.readFileSync(f) });
    }
    const c = CDN.find(x => url.includes(x[0]));
    if (c) return r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(NM, c[1])), headers: { 'access-control-allow-origin': '*' } });
    return r.fulfill({ status: /nager/.test(url) ? 200 : 204, contentType: 'application/json', body: /nager/.test(url) ? '[]' : '' });
  });
  await ctx.addInitScript(({ user, tauri }) => {
    if (!sessionStorage.getItem('__t')) {
      sessionStorage.setItem('kwanbo_session', JSON.stringify(user)); sessionStorage.setItem('kwanbo_login_ts', String(Date.now()));
      sessionStorage.setItem('kwanbo_desk_unlocked', JSON.stringify({ uid: user.id })); sessionStorage.setItem('__t', '1');
    }
    if (tauri && window === window.top) {   // 앱은 맨 위 창에만 다리를 넣는다
      window.__CALLS = [];
      window.__TAURI__ = { core: { invoke: (cmd, args) => { window.__CALLS.push({ cmd, args }); return Promise.resolve(cmd === 'desk_config' ? { pollSeconds: 3600, lockIdleMinutes: 0, features: ['chat'] } : cmd === 'desk_chat_attach' ? { ok: false, code: 'cancel' } : null); } } };
    }
  }, { user: sd.users[0], tauri });
  await page.goto(BASE + file);
  const s = { ctx, page, errs, reqs };
  s.frame = async name => { for (let i = 0; i < 100; i++) { const f = page.frames().find(x => x.url().includes('/' + name)); if (f) return f; await sleep(100); } throw new Error(name + ' 탭 없음'); };
  s.shot = async (n, o) => { if (SHOTS) await page.screenshot(Object.assign({ path: path.join(SHOTS, n + '.png') }, o)); };
  return s;
}

const tests = {
  async '셸 · 관리팀'(br) {
    const s = await open(br, { dash: true, perms: { home_manage: true, staff: true } }), n = '셸 · 관리팀';
    const h = await s.frame('home.html');
    await h.waitForSelector('.ov-lb'); await h.waitForSelector('#home-dash .hd-card');
    await s.page.waitForSelector('.et-row:has-text("프로젝트 대화") .et-badge');
    T(n + ': 대화 메뉴 숫자 3', (await s.page.innerText('.et-row:has-text("프로젝트 대화") .et-badge')) === '3');
    T(n + ': 「파일」 단추 보임', await s.page.locator('.eb-btn[title*="파일"]').count() === 1);
    const t = await h.innerText('#home-dash');
    T(n + ': 대시보드에 오늘 카드 없음(오늘 사무실과 겹침)', !t.includes('출장·외근') && (await h.locator('#home-dash .hd-card').count()) === 5, [await h.locator('#home-dash .hd-card').count()]);
    T(n + ': 가로 넘침 0', await h.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    await sleep(500); await s.shot('app_home_manage');
    T(n + ': 오류 0', !s.errs.length, s.errs); await s.ctx.close();
  },
  async '셸 · 직원'(br) {
    const s = await open(br, { dash: true }), n = '셸 · 직원', h = await s.frame('home.html');
    await h.waitForSelector('.ov-lb'); await h.waitForSelector('#home-dash .hd-card');
    T(n + ': 「파일」 단추 없음', await s.page.locator('.eb-btn[title*="파일"]').count() === 0);
    T(n + ': 트레이 「파일」도 열지 않음', await s.page.evaluate(() => window.__kbDeskOpenFiles() === false && !window.__CALLS.some(c => c.cmd === 'desk_open_files')));
    T(n + ': 회사 이름 옆 「시범판」 · 안 잘림', await s.page.evaluate(() => { const b = document.querySelector('.ebrand b'), i = b.querySelector('.sys-rel'); return !!i && i.textContent === '시범판' && b.scrollWidth <= b.clientWidth; }));
    await h.waitForSelector('button:has-text("내 상태 바꾸기")');
    T(n + ': 자리배치 · 관리포털 없음', await h.locator('button:has-text("자리배치")').count() === 0 && await s.page.locator('.et-row:has-text("관리포털")').count() === 0);
    // 공지 카드 → 상세
    await h.locator('#home-dash button:has-text("연말 휴무 안내"), #home-dash [role=button]:has-text("연말 휴무 안내")').first().click();
    await h.waitForSelector('text=12월 31일은 오전 근무입니다.');
    T(n + ': 공지 카드 → 상세 창', true);
    await sleep(500); await s.shot('app_home_staff');
    T(n + ': 오류 0', !s.errs.length, s.errs); await s.ctx.close();
  },
  async '셸 · 대화'(br) {
    const s = await open(br, {}), n = '셸 · 대화', pid = P(1), top = s.page;
    await (await s.frame('home.html')).waitForSelector('text=공지사항');
    await top.waitForSelector('.et-row:has-text("프로젝트 대화")');
    { const rows = await top.locator('.et-row').allInnerTexts(), at = k => rows.findIndex(t => t.includes(k));
      T(n + ': 메뉴 순서 홈 → 프로젝트 대화 → 공정관리', at('홈') >= 0 && at('프로젝트 대화') === at('홈') + 1 && at('공정관리') > at('프로젝트 대화'), rows.slice(0, 4)); }
    T(n + ': 대화방이 없을 때 놓으면 안 받음', await top.evaluate(() => window.__kbDeskDrop({ token: 'x', count: 1, names: ['a'] })) === false);
    await top.evaluate(p => window.__kbErpOpen('chat.html#p=' + p), pid);
    const c = await s.frame('chat.html'); await c.waitForSelector('text=내일 10시 현장 회의입니다');
    await sleep(1200);
    const marks = () => c.evaluate(() => window.__FAKE_LOG.filter(x => x.name === 'chat_mark_read').length);
    T(n + ': 보는 방 = 셸이 앎', (await top.evaluate(() => window.__kbChatActiveRoomOf())) === pid);
    T(n + ': 화면이 바닥까지 참', await c.evaluate(() => Math.abs(document.querySelector('.ch-wrap').getBoundingClientRect().bottom - innerHeight) < 3), await c.evaluate(() => [document.querySelector('.ch-wrap').getBoundingClientRect().bottom, innerHeight]));
    T(n + ': 읽음 처리 · 메뉴 숫자 사라짐', (await marks()) === 1 && await top.locator('.et-row:has-text("프로젝트 대화") .et-badge').count() === 0, [await marks()]);
    await s.shot('app_chat');
    await top.evaluate(() => window.__kbErpOpen('home.html')); await sleep(300);
    T(n + ': 다른 탭이면 보는 방 없음', (await top.evaluate(() => window.__kbChatActiveRoomOf())) === null);
    T(n + ': 다른 탭에서 놓으면 안 받음', await top.evaluate(() => window.__kbDeskDrop({ token: 'x', count: 1, names: ['a'] })) === false);
    await c.evaluate(([p, u]) => window.__fakeServerInsert({ project_id: p, author: u, body: '가려진 동안 온 글' }), [pid, U(2)]);
    await sleep(1500);
    T(n + ': 가려진 탭은 읽음 처리 안 함', (await marks()) === 1, await marks());
    await top.evaluate(() => window.__kbErpOpen('chat.html')); await sleep(1500);
    T(n + ': 다시 보면 읽음 처리', (await marks()) === 2, await marks());
    T(n + ': 대화방에 놓으면 받음', await top.evaluate(() => window.__kbDeskDrop({ token: 'tok1', count: 2, names: ['도면.dwg', '보고서.hwp'] })) === true);
    await c.waitForSelector('text=2개'); await s.shot('app_chat_drop');
    // 끌어다 놓기: 탭 안에서 놓은 파일이 맨 위 창의 WebView2 로 → 앱 답 → 첨부는 DB 가 만든 폴더 이름으로
    await top.evaluate(() => { window.__POST = []; window.chrome = window.chrome || {}; window.chrome.webview = { postMessageWithAdditionalObjects: (m, f) => window.__POST.push([m, f.length]) }; });
    await c.evaluate(() => { const dt = new DataTransfer(); dt.items.add(new File(['x'], '도면.dwg')); document.querySelector('.cu-comp').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); });
    T(n + ': 놓은 파일을 맨 위 창으로', JSON.stringify(await top.evaluate(() => window.__POST)) === '[[{"kbDrop":1},1]]', await top.evaluate(() => window.__POST));
    await c.click('button:text-is("첨부")'); await sleep(300);
    const req = await top.evaluate(() => (window.__CALLS.find(x => x.cmd === 'desk_chat_attach') || { args: {} }).args.req);
    T(n + ': 첨부 요청 = 폴더 이름 · 표', !!req && req.folderName === '26-101_○○시_○○ 도로 실시설계' && req.pick === 'drop' && req.dropToken === 'tok1' && !('projectName' in req), req);
    await c.evaluate(() => { window.__P = 0; window.__kbChatProgress = () => { window.__P++; }; });
    await top.evaluate(() => window.__kbChatProgress({ done: 1, total: 2, name: 'a' }));
    T(n + ': 진행 표시가 탭 안으로', await c.evaluate(() => window.__P) === 1);
    T(n + ': 오류 0', !s.errs.length, s.errs); await s.ctx.close();
  },
  async '휴대폰'(br) {
    const s = await open(br, { dash: true, file: 'home.html', width: 390, height: 844, tauri: false }), n = '휴대폰';
    await s.page.waitForSelector('#home-dash .hd-card'); await s.page.waitForSelector('.ov .ov-grid .ov-row');
    T(n + ': 카드 5개(오늘은 「오늘 사무실」 목록이 대신) · 사무실 그림 없음', await s.page.locator('#home-dash .hd-card').count() === 5 && await s.page.locator('.ov-grid .ov-row').count() === NAME.length && await s.page.locator('.ov-lb').count() === 0, [await s.page.locator('#home-dash .hd-card').count(), await s.page.locator('.ov-grid .ov-row').count(), await s.page.locator('.ov-lb').count()]);
    const t = await s.page.locator('.ov-grid .ov-row', { hasText: NAME[3] }).first().innerText();
    T(n + ': 외근은 목록에', t.includes('외근') && t.includes('○○군 현장'), t);
    T(n + ': 가로 넘침 0', await s.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), await s.page.evaluate(() => document.documentElement.scrollWidth));
    T(n + ': 서랍에 「시범판」', await s.page.evaluate(() => document.querySelector('.sys-side-brand .sys-rel').textContent) === '시범판');
    await sleep(400); await s.shot('mobile_home', { fullPage: true });
    T(n + ': 오류 0', !s.errs.length, s.errs); await s.ctx.close();
  },
  async 'PC 웹'(br) {
    const s = await open(br, { file: 'home.html', tauri: false }), n = 'PC 웹';
    await s.page.waitForSelector('text=통합 달력'); await sleep(500);
    T(n + ': 예전 홈 그대로(새 홈 요청 0)', await s.page.locator('#home-dash,.ov').count() === 0 && !s.reqs.some(p => /home-dashboard|home-data|office-view/.test(p)), s.reqs);
    await s.shot('web_home'); T(n + ': 오류 0', !s.errs.length, s.errs); await s.ctx.close();
  },
  async '셸 · 첨부 끔'(br) {
    const s = await open(br, { attach: false }), n = '셸 · 첨부 끔', top = s.page;
    await (await s.frame('home.html')).waitForSelector('text=공지사항');
    await top.evaluate(p => window.__kbErpOpen('chat.html#p/' + p), P(1));   // 앱 알림이 여는 주소
    const c = await s.frame('chat.html'); await c.waitForSelector('text=내일 10시 현장 회의입니다'); await sleep(500);
    T(n + ': 알림 주소로 그 방이 열림', (await top.evaluate(() => window.__kbChatActiveRoomOf())) === P(1));
    T(n + ': 📎 없음 · 보내기 있음', await c.locator('.cu-clip').count() === 0 && await c.locator('.cu-send').count() === 1);
    T(n + ': 놓아도 안 받음', await top.evaluate(() => window.__kbDeskDrop({ token: 'x', count: 1, names: ['a'] })) === false);
    await c.fill('.cu-ta', '글만 보내기'); await c.click('.cu-send'); await c.waitForSelector('.cu-list >> text=글만 보내기', { timeout: 5000 }).catch(() => {});
    T(n + ': 글 보내기', await c.locator('text=글만 보내기').count() > 0);
    await s.shot('app_chat_noattach'); T(n + ': 오류 0', !s.errs.length, s.errs); await s.ctx.close();
  },
  async '첫 화면 · 새 홈 끔'(br) {
    // 지금 배포된 설정 그대로(관리팀 · 앱)와 공개 설정(직원 · 앱 / 휴대폰)
    const run = async (n, opt, office) => {
      const s = await open(br, opt), h = opt.file ? s.page : await s.frame('home.html');
      await h.waitForSelector('text=통합 달력'); await h.waitForSelector('text=연말 휴무 안내');
      if (office) await h.waitForSelector(opt.file ? '.ov .ov-grid .ov-row' : '.ov-lb');   // 휴대폰은 그림 대신 팀별 목록(3.4.1~)
       await sleep(600);
      const ys = await h.evaluate(() => { const y = q => { const e = q; return e ? e.getBoundingClientRect().top : null; }; const ti = [...document.querySelectorAll('.sec-title')]; return [y(document.querySelector('.ov')), y(ti.find(e => e.textContent.includes('공지사항'))), y(ti.find(e => e.textContent.includes('통합 달력')))]; });
      T(n + ': ' + (office ? '사무실 → 공지 → 달력 순서' : '공지 → 달력'), (office ? ys[0] !== null && ys[0] < ys[1] : ys[0] === null) && ys[1] < ys[2], ys);
      T(n + ': 새 홈 없음(모듈 요청 0)', await h.locator('#home-dash,.legacy-head').count() === 0 && !s.reqs.some(p => /home-dashboard/.test(p)));
      T(n + ': 가로 넘침 0', await h.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
      await s.shot('simple_' + (opt.file ? 'mobile' : opt.release === false ? 'app_manage' : 'app_staff'), { fullPage: true });
      await h.locator('text=연말 휴무 안내').first().click(); await h.waitForSelector('text=12월 31일은 오전 근무입니다.');
      T(n + ': 공지 누르면 내용', true);
      T(n + ': 오류 0', !s.errs.length, s.errs); await s.ctx.close();
    };
    await Promise.all([run('새 홈 끔 · 관리팀 앱', { release: false, perms: { home_manage: true, staff: true } }, true), run('새 홈 끔 · 직원 앱', {}, true), run('새 홈 끔 · 직원 휴대폰', { file: 'home.html', width: 390, height: 844, tauri: false }, true)]);
  },
  async '공개 전 설정 · 직원'(br) {
    const n = '공개 전 설정 · 직원', s = await open(br, { release: false }), h = await s.frame('home.html');
    await h.waitForSelector('text=통합 달력'); await s.page.waitForSelector('.et-row:has-text("연차관리")'); await sleep(500);
    T(n + ': 새 홈 · 대화 메뉴 안 보임', await h.locator('#home-dash,.ov').count() === 0 && await s.page.locator('.et-row:has-text("프로젝트 대화")').count() === 0);
    T(n + ': 오류 0', !s.errs.length, s.errs); await s.ctx.close();
  },
  async '즐겨찾기 별표'(br) {
    const FAVS = ['chat', 'project/mine', 'project/weekly', 'leave', 'leave/apply', 'me/payslip', 'admin/pf', 'admin/sy', 'worklog/none'];
    const perms = { staff: true, perf: true };   // 시스템(sy) 권한 없음 — 별표 수에서 빠져야 함
    const star = (pg, root, l, q) => pg.evaluate(([root, l, q]) => { const r = [...document.querySelectorAll(root)].find(x => [...x.querySelectorAll('span')].some(y => y.textContent === l)); if (!r) return 'no-row'; return [...r.querySelectorAll(q)].map(x => x.textContent).join(' '); }, [root, l, q]);
    const app = async () => {
      const s = await open(br, { favs: FAVS, perms }), n = '별표 · 앱', w = l => star(s.page, '.et-row', l, '.et-favn,.et-star.fav');
      await s.page.waitForSelector('.et-favn');
      const got = [await w('공정관리'), await w('프로젝트 대화'), await w('연차관리'), await w('업무관리'), await w('내 정보관리')];
      T(n + ': 접힌 상위 = 하위 개수', JSON.stringify(got) === JSON.stringify(['★2', '★', '★1 ★', '', '★1']), got);
      T(n + ': 관리포털 = 볼 수 있는 하위만', /^★1$/.test(await w('관리포털')), await w('관리포털'));
      await s.shot('star_app_closed');
      await s.page.locator('.et-row.top:has-text("공정관리")').click();
      T(n + ': 펼치면 개수 대신 항목에', (await w('공정관리')) === '' && (await w('내 프로젝트')) === '★' && (await w('월간달력')) === '');
      const row = s.page.locator('.et-row.sub:has-text("월간달력")'); await row.hover(); await row.locator('.et-star').click();
      await s.page.locator('.et-row.top:has-text("공정관리")').click();
      T(n + ': 새로 등록하면 바로 개수에', (await w('공정관리')) === '★3', await w('공정관리'));
      await s.page.click('button[role=tab]:has-text("나의메뉴")');
      T(n + ': 나의메뉴에는 개수 없음', await s.page.locator('.et-favn').count() === 0);
      const h = await s.frame('home.html');
      T(n + ': 탭 안 화면은 즐겨찾기를 읽지 않음', await h.evaluate(() => sessionStorage.getItem('kwanbo_favorites')) === null);
      T(n + ': 오류 0', !s.errs.length, s.errs); await s.ctx.close();
    };
    const web = async (n, opt, mobile) => {
      const s = await open(br, Object.assign({ file: 'home.html', tauri: false, favs: FAVS, perms }, opt)), w = l => star(s.page, '#sys-side .sys-side-b', l, '.sys-side-star');
      if (mobile) await s.page.locator('.sys-mtop button, .sys-mbar button, button[aria-label*="메뉴"]').first().click();
      await s.page.waitForSelector('#sys-side .sys-side-star'); await sleep(500);
      const got = [await w('공정관리'), await w('프로젝트 대화'), await w('연차관리'), await w('업무관리'), await w('내 정보관리'), await w('관리포털')];
      T(n + ': 접힌 상위 = 하위 개수', JSON.stringify(got) === JSON.stringify(['★2', '★', '★ ★1', '', '★1', '★1']), got);
      await s.shot('star_' + (mobile ? 'mobile' : 'web') + '_closed');
      await s.page.locator('#sys-side .sys-side-b:has-text("공정관리")').click(); await s.page.locator('#sys-side .sys-side-b:has-text("관리포털")').click(); await sleep(200);
      T(n + ': 펼치면 항목에', (await w('공정관리')) === '' && (await w('내 프로젝트')) === '★' && (await w('월간달력')) === '' && (await w('수금관리')) === '★');
      const bad = await s.page.evaluate(() => [...document.querySelectorAll('#sys-side .sys-side-b')].filter(b => b.scrollWidth > b.clientWidth || [...b.children].some(c => c.tagName === 'SPAN' && !/chev/.test(c.className) && c.getBoundingClientRect().height > 26)).map(b => b.textContent));
      T(n + ': 줄바꿈 · 넘침 0', !bad.length, bad);
      await s.shot('star_' + (mobile ? 'mobile' : 'web') + '_open');
      T(n + ': 오류 0', !s.errs.length, s.errs); await s.ctx.close();
    };
    const none = async (n, opt) => {
      const s = await open(br, Object.assign({ file: 'home.html', tauri: false }, opt)); await s.page.waitForSelector('#sys-side .sys-side-b'); await sleep(700);
      T(n + ': 별표 없음', await s.page.locator('.sys-side-star').count() === 0);
      T(n + ': 오류 0', !s.errs.length, s.errs); await s.ctx.close();
    };
    const con = async () => {
      const s = await open(br, { file: 'me.html', tauri: false, role: 'contractor', favs: ['project/mine', 'me/payslip', 'leave/apply'] }), n = '별표 · 협력업체';
      await s.page.waitForSelector('#sys-side .sys-side-star'); await sleep(300);
      const l = await s.page.evaluate(() => [...document.querySelectorAll('.sys-side-star')].map(x => x.parentNode.textContent));
      T(n + ': 열 수 있는 메뉴에만', JSON.stringify(l) === JSON.stringify(['공정관리★1']), l); await s.ctx.close();
    };
    await Promise.all([app(), web('별표 · PC 웹', {}, false), web('별표 · 휴대폰', { width: 390, height: 844 }, true), none('별표 · 즐겨찾기 없는 사람', {}), con()]);
  },
};
(async () => {
  const br = await chromium.launch();
  await Promise.all(Object.entries(tests).map(([n, f]) => f(br).catch(e => T(n + ': 끝까지 실행', false, String(e).slice(0, 400)))));
  await br.close(); console.log(`PASS ${ok} · FAIL ${bad}`); process.exit(bad ? 1 : 0);
})();
