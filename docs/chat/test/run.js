/* 프로젝트 대화 화면 시험(헤드리스 Chromium + 가짜 Supabase · 가짜 데스크탑 앱) — 2026-12-12
 *   실행: NODE_PATH=<react·react-dom·@babel/standalone 이 있는 node_modules> node docs/chat/test/run.js
 *   외부 CDN(React·Babel·supabase-js·글꼴)은 가로채서 로컬 파일·가짜로 바꾼다(SRI 는 시험에서만 뺌). 실제 DB·NAS 에는 닿지 않는다.
 *   결과 = 시나리오 × 단계 × 기대 × 실제 × PASS/FAIL 표(docs/chat/test/ui_test_result.md 에 붙임).
 */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const REPO = process.env.REPO || path.resolve(__dirname, '../../..');
const NM = process.env.NM || (process.env.NODE_PATH || '').split(':')[0];
const FAKE = fs.readFileSync(path.join(__dirname, 'fake-sb.js'), 'utf8');
const BASE = 'http://t.local/';
const SHOTS = process.env.SHOTS || '';

// ── 시험 자료(가짜 이름) ──
const U = (n) => 'a0000000-0000-4000-8000-00000000000' + n;
const P = (n) => 'b0000000-0000-4000-8000-00000000000' + n;
const users = [
  { id: U(1), name: '홍길동', role: 'employee', team_id: 't1', auth_id: 'auth-1' },
  { id: U(2), name: '김철수', role: 'manager', team_id: 't1', auth_id: 'auth-2' },
  { id: U(3), name: '이영희', role: 'employee', team_id: 't2', auth_id: 'auth-3' },
  { id: U(4), name: '관리자', role: 'admin', team_id: 't0', auth_id: 'auth-4' },
  { id: U(5), name: '협력업체', role: 'contractor', team_id: null, auth_id: 'auth-5' },
  { id: U(6), name: '이규', role: 'employee', team_id: 't2', auth_id: 'auth-6' },
  { id: U(7), name: '이규민', role: 'employee', team_id: 't2', auth_id: 'auth-7' },
  { id: U(8), name: '퇴사자', role: 'employee', team_id: 't2', auth_id: 'auth-8', leave_date: '2026-01-31' },
];
const projects = [
  { id: P(1), name: '○○ 도로 실시설계', mgmt_no: '26-101', status: '진행중', category: '관급', pm_id: U(2), client: '○○시', start_date: '2026-03-01', end_date: '2026-12-31' },
  { id: P(2), name: '△△ 하수도 정비', mgmt_no: '26-201', status: '진행중', category: '관급', pm_id: U(3), client: '△△군', start_date: '2026-04-01', end_date: '2027-02-28' },
  { id: P(3), name: '□□ 감리', mgmt_no: null, status: '진행중', category: '사급', pm_id: U(1), client: '□□건설', start_date: '2026-05-01', end_date: '2026-12-20' },
];
function ts(i) {   // 2026-12-11 00:00 부터 i 분
  const d = new Date(Date.UTC(2026, 11, 11, 0, 0, 0) + i * 60000);
  return d.toISOString().slice(0, 19) + '.000000+00:00';
}
function seed(me, extra) {
  const msgs = [];
  for (let i = 0; i < 70; i++) {
    const id = 'c0000000-0000-4000-8000-' + String(100000000000 + i).slice(-12);
    if (i === 5 || i === 62) { msgs.push({ id, project_id: P(1), author_id: null, author_name: null, kind: 'system', body: '상태: 진행중 → 중지 (김철수)', reply_to: null, mentions: [], attachments: [], sys_type: 'status', created_at: ts(i), deleted: false }); continue; }
    const author = i % 10 === 3 ? U(1) : (i % 2 ? U(2) : U(3));
    const u = users.find(x => x.id === author);
    const m = { id, project_id: P(1), author_id: author, author_name: u.name, kind: 'text', body: i === 2 ? '측량 성과 보고서 검토 부탁드립니다' : '메시지 ' + i, reply_to: null, mentions: [], attachments: [], created_at: ts(i), deleted: false };
    if (i === 60) { m.kind = 'file'; m.body = '도면 올립니다'; m.attachments = [{ name: '도면.dwg', path: '\\\\nas\\작업중\\용역\\2026\\26-101_도로\\주고받은 파일\\20261211\\도면.dwg', kind: 'file', size: 1234567 }]; }
    msgs.push(m);
  }
  msgs.push({ id: 'c0000000-0000-4000-8000-200000000001', project_id: P(2), author_id: U(3), author_name: '이영희', kind: 'text', body: '@홍길동 하수도 도면 확인 부탁', reply_to: null, mentions: [U(1)], attachments: [], created_at: ts(80), deleted: false });
  return Object.assign({
    me, users, projects,
    project_members: [{ id: 'm1', project_id: P(1), user_id: U(1), role: 'support' }, { id: 'm2', project_id: P(1), user_id: U(3), role: 'support' },
                      { id: 'm3', project_id: P(1), user_id: U(5), role: 'contractor' }],
    chat_messages: msgs,
    chat_reads: [{ project_id: P(1), user_id: U(1), last_read_at: ts(64) }],
    chat_mutes: [], chat_prefs: [], perms: {},
  }, extra || {});
}

const results = [];
function rec(sc, step, expect, actual, pass) { results.push({ sc, step, expect, actual: String(actual), pass: !!pass }); }

async function open(browser, o) {
  const ctx = await browser.newContext({ viewport: o.viewport || { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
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
const log = (page) => page.evaluate(() => window.__FAKE_LOG);
const rpcs = async (page, name) => (await log(page)).filter(x => x.op === 'rpc' && x.name === name);
const inserts = async (page) => (await log(page)).filter(x => x.op === 'insert' && x.table === 'chat_messages').map(x => x.rows[0]);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function text(page, sel) { const el = await page.$(sel); return el ? (await el.textContent()).trim() : ''; }
async function shot(page, name) { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); }

async function scenarioA(browser) {
  const S = 'A 직원·웹';
  const { ctx, page, errors } = await open(browser, { enabled: true, seed: seed(U(1)) });
  await page.goto(BASE + 'chat.html');
  await page.waitForSelector('.cu-notice-box', { timeout: 15000 });
  rec(S, '처음 안내', '안내 문구 보임', await text(page, '.cu-notice-box p'), (await text(page, '.cu-notice-box p')).includes('전 직원·관리자가 볼 수 있습니다'));
  await shot(page, 'A0_notice');
  await page.click('.cu-notice-box button');
  await page.waitForSelector('.cu-rl .cu-r');
  rec(S, '안내 확인 → 저장', 'chat_notice_ack 1번', (await rpcs(page, 'chat_notice_ack')).length, (await rpcs(page, 'chat_notice_ack')).length === 1);
  await page.waitForFunction(() => { const b = document.querySelector('.sys-side-b.on .sys-side-badge'); return b && b.textContent.trim() === '6'; }, null, { timeout: 8000 }).catch(() => {});
  rec(S, '왼쪽 메뉴 숫자', '6(안 읽은 5 + 나를 부른 1)', await text(page, '.sys-side-b.on .sys-side-badge'), (await text(page, '.sys-side-b.on .sys-side-badge')) === '6');
  rec(S, '처음에는 「전체」', '3개', (await page.$$('.cu-r')).length, (await page.$$('.cu-r')).length === 3 && await page.locator('.cu-tab.on').innerText().then(t => t.includes('전체')));
  await page.click('.cu-tab:nth-child(1)');
  const mine = await page.$$eval('.cu-r', els => els.map(e => e.querySelector('.rn').textContent));
  rec(S, '「내 방」 목록', '참여·PM 방 2개(26-101, □□ 감리)', mine.join(' | '), mine.length === 2 && mine.some(t => t.includes('26-101')) && mine.some(t => t.includes('□□')));
  rec(S, '방 숫자', '26-101 방 5', await text(page, '.cu-r .cu-badge:not(.at)'), (await text(page, '.cu-r .cu-badge:not(.at)')) === '5');
  await page.click('.cu-tab:nth-child(2)');
  const all = await page.$$('.cu-r');
  rec(S, '「전체」 목록', '3개 + 하수도 방 @1', all.length + ' / ' + await text(page, '.cu-badge.at'), all.length === 3 && (await text(page, '.cu-badge.at')) === '@1');
  await page.fill('.cu-q', '하수도');
  rec(S, '방 찾기', '1개', (await page.$$('.cu-r')).length, (await page.$$('.cu-r')).length === 1);
  await page.fill('.cu-q', '');
  await page.click('.cu-tab:nth-child(1)');
  // 방 열기
  await page.click('.cu-r:has-text("26-101")');
  await page.waitForSelector('.cu-room .cu-msg');
  const nMsg = await page.$$eval('.cu-msg, .cu-sys', els => els.length);
  rec(S, '방 열기 · 최근 글', '60개(나머지는 「이전 대화 더 보기」)', nMsg + ' / 더 보기 ' + !!(await page.$('.cu-more')), nMsg === 60 && !!(await page.$('.cu-more')));
  rec(S, '「여기부터 안 읽은 글」', '줄 있음', !!(await page.$('.cu-unread')), !!(await page.$('.cu-unread')));
  rec(S, '시스템 소식 회색 줄', '있음 · 알림 없음', (await page.$$('.cu-sys')).length, (await page.$$('.cu-sys')).length >= 1);
  await page.waitForFunction(() => (window.__FAKE_LOG || []).some(x => x.op === 'rpc' && x.name === 'chat_mark_read'), null, { timeout: 5000 }).catch(() => {});
  const mr = await rpcs(page, 'chat_mark_read');
  rec(S, '읽음 처리', 'chat_mark_read(26-101 방)', mr.length ? mr[mr.length - 1].args.p_project === P(1) : 'none', mr.length >= 1 && mr[mr.length - 1].args.p_project === P(1));
  await page.waitForFunction(() => { const b = document.querySelector('.sys-side-b.on .sys-side-badge'); return b && b.textContent.trim() === '1'; }, null, { timeout: 4000 }).catch(() => {});
  rec(S, '읽은 뒤 왼쪽 메뉴 숫자', '1', await text(page, '.sys-side-b.on .sys-side-badge'), (await text(page, '.sys-side-b.on .sys-side-badge')) === '1');
  await shot(page, 'A1_room');
  // 멘션 자동 완성 + 보내기
  await page.click('.cu-ta');
  await page.keyboard.type('@이규');
  await page.waitForSelector('.cu-pop button');
  const pop = await page.$$eval('.cu-pop button', els => els.map(e => e.textContent));
  rec(S, '@ 자동 완성', '이규·이규민 보임, 퇴사자·협력업체 없음', pop.join(','), pop.some(t => t.startsWith('@이규민')) && pop.some(t => /^@이규(참여자)?$/.test(t)) && !pop.some(t => t.includes('퇴사자') || t.includes('협력')));
  await page.click('.cu-pop button:has-text("@이규민")');
  await page.keyboard.type('확인 부탁드립니다');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window.__FAKE_LOG || []).some(x => x.op === 'insert' && x.table === 'chat_messages'), null, { timeout: 5000 });
  let ins = await inserts(page);
  rec(S, '보내기(Enter)', 'body·mentions=[이규민]', JSON.stringify({ b: ins[0].body, m: ins[0].mentions }), ins[0].body === '@이규민 확인 부탁드립니다' && ins[0].mentions.length === 1 && ins[0].mentions[0] === U(7));
  await page.waitForSelector('.cu-msg.mine .cu-at');
  rec(S, '보낸 글 화면', '@이규민 강조', await text(page, '.cu-msg.mine:last-of-type .cu-at, .cu-msg.mine .cu-at'), (await text(page, '.cu-msg.mine .cu-at')).includes('@이규민'));
  // 손으로 친 @이규 (자동 완성 없이) — 「이규민」에 걸리지 않아야
  await page.click('.cu-ta');
  await page.keyboard.type('@이규 내일 회의');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await sleep(400);
  ins = await inserts(page);
  rec(S, '손으로 친 @이규', 'mentions=[이규]만', JSON.stringify(ins[1] && ins[1].mentions), ins[1] && ins[1].mentions.length === 1 && ins[1].mentions[0] === U(6));
  // 다른 사람 글(실시간)
  await page.evaluate((p) => window.__fakeServerInsert({ project_id: p, author: 'a0000000-0000-4000-8000-000000000002', body: '실시간 도착 확인' }), P(1));
  await page.waitForSelector('.cu-body:has-text("실시간 도착 확인")', { timeout: 4000 }).catch(() => {});
  rec(S, '실시간 받기', '새 글 바로 보임', !!(await page.$('.cu-body:has-text("실시간 도착 확인")')), !!(await page.$('.cu-body:has-text("실시간 도착 확인")')));
  await page.evaluate((p) => window.__fakeServerInsert({ project_id: p, author: 'a0000000-0000-4000-8000-000000000003', body: '@홍길동 하나 더', mentions: ['a0000000-0000-4000-8000-000000000001'] }), P(2));
  await page.click('.cu-tab:nth-child(2)');
  await page.waitForFunction(() => { const r = [...document.querySelectorAll('.cu-r')].find(e => e.textContent.includes('26-201')); return r && r.querySelector('.cu-badge.at') && r.querySelector('.cu-badge.at').textContent === '@2'; }, null, { timeout: 4000 }).catch(() => {});
  const p2b = await page.$$eval('.cu-r', els => { const r = els.find(e => e.textContent.includes('26-201')); return r ? (r.querySelector('.cu-badge.at') || {}).textContent : ''; });
  rec(S, '다른 방 멘션(실시간)', '목록 @2', p2b, p2b === '@2');
  await page.click('.cu-tab:nth-child(1)');
  // 답장
  const other = await page.$('.cu-msg:not(.mine) .cu-body:has-text("실시간 도착 확인")');
  const otherMsg = await other.evaluateHandle(e => e.closest('.cu-msg'));
  await otherMsg.hover();
  await (await otherMsg.$('.cu-dots')).click();
  await page.click('.cu-acts button:has-text("답장")');
  rec(S, '답장 띠', '원래 글 보임', await text(page, '.cu-bar .t'), (await text(page, '.cu-bar .t')).includes('실시간 도착 확인'));
  await page.keyboard.type('네 확인했습니다');
  await page.keyboard.press('Enter');
  await sleep(400);
  ins = await inserts(page);
  const replyRow = ins[ins.length - 1];
  const target = (await page.evaluate(() => window.__FAKE_DB.chat_messages.find(c => c.body === '실시간 도착 확인'))).id;
  rec(S, '답장 보내기', 'reply_to = 원래 글', replyRow.reply_to === target, replyRow.reply_to === target);
  await page.waitForSelector('.cu-quote');
  rec(S, '답장 인용', '↩ 원래 글', await text(page, '.cu-quote'), (await text(page, '.cu-quote')).includes('실시간 도착 확인'));
  // 수정
  const myLast = await page.evaluateHandle(() => [...document.querySelectorAll('.cu-msg.mine')].pop());
  await myLast.hover();
  await (await myLast.$('.cu-dots')).click();
  await page.click('.cu-acts button:has-text("수정")');
  await page.fill('.cu-edit textarea', '네 확인했습니다(고침)');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.cu-edited', { timeout: 4000 }).catch(() => {});
  rec(S, '본인 글 수정', 'chat_edit · (수정됨)', (await rpcs(page, 'chat_edit')).length + ' / ' + !!(await page.$('.cu-edited')), (await rpcs(page, 'chat_edit')).length === 1 && !!(await page.$('.cu-edited')));
  // 삭제
  const myLast2 = await page.evaluateHandle(() => [...document.querySelectorAll('.cu-msg.mine')].pop());
  await myLast2.hover();
  await (await myLast2.$('.cu-dots')).click();
  await page.click('.cu-acts button:has-text("삭제")');
  await page.click('.cu-acts button.danger');
  await page.waitForSelector('.cu-del', { timeout: 4000 }).catch(() => {});
  rec(S, '본인 글 삭제', 'chat_delete · 「삭제된 메시지입니다」', (await rpcs(page, 'chat_delete')).length + ' / ' + !!(await page.$('.cu-del')), (await rpcs(page, 'chat_delete')).length === 1 && !!(await page.$('.cu-del')));
  // 남의 글에는 수정·삭제 없음(직원)
  const oth = await page.evaluateHandle(() => [...document.querySelectorAll('.cu-msg:not(.mine)')].pop());
  await oth.hover();
  await (await oth.$('.cu-dots')).click();
  const acts = await page.$$eval('.cu-msg.menu .cu-acts button', els => els.map(e => e.textContent));
  rec(S, '남의 글 메뉴', '답장·복사만', acts.join(','), acts.length === 2 && !acts.some(t => t === '수정' || t === '삭제'));
  await (await oth.$('.cu-dots')).click();
  // 파일 글 · 첨부(웹)
  rec(S, '파일 글', '이름·크기·「경로 복사」', await text(page, '.cu-file'), (await text(page, '.cu-file')).includes('도면.dwg') && !!(await page.$('.cu-file button:has-text("경로 복사")')));
  await page.click('.cu-clip');
  await page.waitForSelector('.cu-toast.on');
  rec(S, '웹에서 첨부', '「사무실 PC의 관보ERP에서」 안내', await text(page, '.cu-toast'), (await text(page, '.cu-toast')).includes('사무실 PC의 관보ERP'));
  // 찾기 → 오래된 글로
  await page.click('button[aria-label="대화 찾기"]');
  await page.fill('.cu-sform input', '측량 성과');
  await page.click('.cu-sform button');
  await page.waitForSelector('.cu-sr-i');
  rec(S, '방 안 찾기', '1건', (await page.$$('.cu-sr-i')).length, (await page.$$('.cu-sr-i')).length === 1);
  await page.click('.cu-sr-i');
  await page.waitForSelector('.cu-msg.hl', { timeout: 4000 }).catch(() => {});
  rec(S, '찾은 글로 가기', '강조 · 「최신 대화로」', !!(await page.$('.cu-msg.hl')) + ' / ' + !!(await page.$('button:has-text("최신 대화로")')), !!(await page.$('.cu-msg.hl')) && !!(await page.$('button:has-text("최신 대화로")')));
  await page.click('button:has-text("최신 대화로")');
  await page.waitForFunction(() => !document.querySelector('button.cu-more:not([disabled])') || [...document.querySelectorAll('button.cu-more')].every(b => b.textContent !== '최신 대화로'), null, { timeout: 4000 }).catch(() => {});
  rec(S, '최신 대화로', '최근 글 보임', !!(await page.$('.cu-body:has-text("실시간 도착 확인")')), !!(await page.$('.cu-body:has-text("실시간 도착 확인")')));
  // 참여자 · 방 나가기
  await page.click('button[aria-label="참여자"]');
  const ppl = await page.$$eval('.cu-person', els => els.map(e => e.textContent));
  rec(S, '참여자', 'PM·서포트 3명(기술지원 제외)', ppl.join(','), ppl.length === 3 && !ppl.some(t => t.includes('협력')));
  await page.click('.cu-mute-row button');
  await sleep(300);
  const mu = await rpcs(page, 'chat_set_mute');
  rec(S, '방 나가기(알림만 끔)', 'chat_set_mute true · 「알림 꺼짐」', (mu[0] && mu[0].args.p_mute) + ' / ' + await text(page, '.cu-title small'), mu.length === 1 && mu[0].args.p_mute === true && (await text(page, '.cu-title small')).includes('알림 꺼짐'));
  // 이전 대화
  await page.click('button[aria-label="참여자"]');
  await page.evaluate(() => { const l = document.querySelector('.cu-list'); l.scrollTop = 0; l.dispatchEvent(new Event('scroll')); });
  await page.waitForFunction(() => document.querySelectorAll('.cu-msg, .cu-sys').length >= 70, null, { timeout: 5000 }).catch(() => {});
  rec(S, '이전 대화 더 보기', '70개 넘게', await page.$$eval('.cu-msg, .cu-sys', els => els.length), (await page.$$eval('.cu-msg, .cu-sys', els => els.length)) >= 70);
  rec(S, '자바스크립트 오류', '0', errors.length ? errors.join(' / ') : 0, errors.length === 0);
  await ctx.close();
}

async function scenarioB(browser) {
  const S = 'B 데스크탑 앱';
  const { ctx, page, errors } = await open(browser, { enabled: true, tauri: true, seed: seed(U(1), { chat_prefs: [{ user_id: U(1), notice_ack_at: ts(1) }] }) });
  await page.goto(BASE + 'chat.html#p=' + P(1));
  await page.waitForSelector('.cu-room .cu-msg', { timeout: 15000 });
  rec(S, '알림 눌러 연 주소(#p=)', '그 방이 열림', await text(page, '.cu-title b'), (await text(page, '.cu-title b')).includes('26-101'));
  await page.click('.cu-clip');
  await page.waitForSelector('.cu-amenu');
  await page.click('.cu-ta');
  await page.keyboard.type('배치도 수정본');
  await page.click('.cu-amenu button:has-text("파일 고르기")');
  await page.waitForFunction(() => (window.__FAKE_LOG || []).some(x => x.op === 'insert' && x.rows[0].kind === 'file'), null, { timeout: 5000 });
  const calls = await page.evaluate(() => window.__DESK_CALLS.filter(c => c.cmd === 'desk_chat_attach'));
  rec(S, '첨부 명령', 'desk_chat_attach{projectId, mgmtNo 26-101, pick files}', JSON.stringify(calls[0] && calls[0].args.req), calls.length === 1 && calls[0].args.req.projectId === P(1) && calls[0].args.req.mgmtNo === '26-101' && calls[0].args.req.pick === 'files');
  const fileRow = (await inserts(page)).find(r => r.kind === 'file');
  rec(S, '파일 글 저장', 'kind file · 경로 · 설명글', JSON.stringify({ b: fileRow.body, p: fileRow.attachments[0].path.slice(-14) }), fileRow.body === '배치도 수정본' && /배치도_v2\.dwg$/.test(fileRow.attachments[0].path));
  await page.waitForSelector('.cu-file:has-text("배치도_v2.dwg") button:has-text("열기")');
  await page.click('.cu-file:has-text("배치도_v2.dwg") button:has-text("열기")');
  await page.click('.cu-file:has-text("배치도_v2.dwg") button:has-text("내 PC로")');
  await sleep(300);
  const opens = await page.evaluate(() => window.__DESK_CALLS.filter(c => c.cmd === 'desk_chat_open').map(c => c.args.req.mode));
  rec(S, '열기 · 내 PC로', 'desk_chat_open reveal, fetch', opens.join(','), opens.join(',') === 'reveal,fetch');
  rec(S, '내 PC로 결과', '받은 경로 안내', await text(page, '.cu-toast'), (await text(page, '.cu-toast')).includes('내 PC로 가져왔어요'));
  // 앱이 넘긴 끌어다 놓기
  const handled = await page.evaluate(() => window.__kbDeskDrop && window.__kbDeskDrop({ token: 'drop-1', count: 2, names: ['a.dwg', 'b.pdf'] }));
  await page.waitForSelector('.cu-bar.ask');
  rec(S, '끌어다 놓기 확인 띠', '2개 항목 · 첨부 물음', (handled ? 'handled ' : '') + await text(page, '.cu-bar.ask .t'), handled === true && (await text(page, '.cu-bar.ask .t')).includes('2개 항목'));
  await page.click('.cu-bar.ask button:has-text("첨부")');
  await sleep(500);
  const c2 = await page.evaluate(() => window.__DESK_CALLS.filter(c => c.cmd === 'desk_chat_attach').map(c => c.args.req));
  rec(S, '끌어다 놓기 첨부', 'pick drop · dropToken drop-1', JSON.stringify(c2[1]), c2.length === 2 && c2[1].pick === 'drop' && c2[1].dropToken === 'drop-1');
  // 관리번호 없는 방
  const attachBefore = await page.evaluate(() => window.__DESK_CALLS.filter(c => c.cmd === 'desk_chat_attach').length);
  await page.goto(BASE + 'chat.html#p=' + P(3));
  await page.waitForFunction(() => { const b = document.querySelector('.cu-title b'); return b && b.textContent.includes('□□'); }, null, { timeout: 8000 });
  await page.waitForSelector('.cu-room .cu-ta');
  await page.click('.cu-clip');
  await page.waitForSelector('.cu-toast.on');
  const attachAfter = await page.evaluate(() => window.__DESK_CALLS.filter(c => c.cmd === 'desk_chat_attach').length);
  rec(S, '관리번호 없는 용역', '「관리번호 부여 후」 안내 · 명령 안 부름', await text(page, '.cu-toast') + ' / 늘어난 호출 ' + (attachAfter - attachBefore), (await text(page, '.cu-toast')).includes('관리번호 부여 후') && attachAfter === attachBefore);
  // 트레이 알림: 첫 감시 = 요약, 그 뒤 새 멘션 → 그 방 주소
  await sleep(1200);
  const n1 = await page.evaluate(() => window.__DESK_CALLS.filter(c => c.cmd === 'desk_notify').map(c => c.args));
  rec(S, '트레이 첫 감시', '요약 1건(chat.html)', JSON.stringify(n1), n1.length >= 1 && n1[0].path === 'chat.html');
  await page.evaluate((p) => window.__fakeServerInsert({ project_id: p, author: 'a0000000-0000-4000-8000-000000000003', body: '@홍길동 트레이 시험', mentions: ['a0000000-0000-4000-8000-000000000001'] }), P(2));
  await sleep(8000);
  await page.evaluate(() => window.__kbDeskTick && window.__kbDeskTick());
  await page.waitForFunction(() => window.__DESK_CALLS.some(c => c.cmd === 'desk_notify' && /#p\//.test(c.args.path || '')), null, { timeout: 5000 }).catch(() => {});
  const n2 = await page.evaluate(() => window.__DESK_CALLS.filter(c => c.cmd === 'desk_notify' && /#p\//.test(c.args.path || '')).map(c => c.args));
  rec(S, '트레이 새 멘션 알림', 'path chat.html#p/하수도 방(앱 1.5.0 이 받는 글자만) · 제목 @', JSON.stringify(n2[0] || null), n2.length === 1 && n2[0].path === 'chat.html#p/' + P(2) && /^[A-Za-z0-9._\-#\/]+$/.test(n2[0].path) && n2[0].title.startsWith('@ '));
  rec(S, '자바스크립트 오류', '0', errors.length ? errors.join(' / ') : 0, errors.length === 0);
  await ctx.close();
  // 예전 앱(대화 기능 없음)
  const o2 = await open(browser, { enabled: true, tauri: true, deskFeatures: [], seed: seed(U(1), { chat_prefs: [{ user_id: U(1), notice_ack_at: ts(1) }] }) });
  await o2.page.goto(BASE + 'chat.html#p=' + P(1));
  await o2.page.waitForSelector('.cu-room .cu-ta');
  await o2.page.click('.cu-clip');
  await o2.page.waitForSelector('.cu-toast.on');
  rec(S, '예전 앱(1.4.x)', '「최신 버전으로 업데이트」 안내', await text(o2.page, '.cu-toast'), (await text(o2.page, '.cu-toast')).includes('최신 버전으로 업데이트'));
  await o2.ctx.close();
}

async function scenarioC(browser) {
  const S = 'C 공개 전 · 권한';
  let o = await open(browser, { enabled: false, seed: seed(U(1)) });
  await o.page.goto(BASE + 'chat.html');
  await o.page.waitForSelector('.ch-msg', { timeout: 15000 });
  rec(S, '공개 전 직원', '「준비 중」 · 메뉴 없음', await text(o.page, '.ch-msg') + ' / 메뉴 ' + (await o.page.$$('.sys-side-b:has-text("프로젝트 대화")')).length, (await text(o.page, '.ch-msg')).includes('준비 중') && (await o.page.$$('.sys-side-b:has-text("프로젝트 대화")')).length === 0);
  const calls = (await log(o.page)).filter(x => x.op === 'rpc' && /^chat_/.test(x.name)).length;
  rec(S, '공개 전 직원 서버 호출', '대화 함수 0번', calls, calls === 0);
  await o.page.goto(BASE + 'home.html');
  await sleep(1500);
  rec(S, '공개 전 다른 화면 메뉴', '「프로젝트 대화」 없음', (await o.page.$$('.sys-side-b:has-text("프로젝트 대화")')).length, (await o.page.$$('.sys-side-b:has-text("프로젝트 대화")')).length === 0);
  await o.ctx.close();
  o = await open(browser, { enabled: false, seed: seed(U(4), { perms: {} }) });
  await o.page.goto(BASE + 'chat.html');
  await o.page.waitForSelector('.ch-band', { timeout: 15000 });
  await o.page.waitForSelector('.cu-notice-box, .cu-rl');
  rec(S, '공개 전 관리자', '미리보기 띠 · 대화 화면', await text(o.page, '.ch-band'), (await text(o.page, '.ch-band')).includes('미리보기'));
  rec(S, '관리자 미리보기 메뉴', '이 화면에서만 「프로젝트 대화」', (await o.page.$$('.sys-side-b.on:has-text("프로젝트 대화")')).length, (await o.page.$$('.sys-side-b.on:has-text("프로젝트 대화")')).length === 1);
  rec(S, '자바스크립트 오류', '0', o.errors.length ? o.errors.join(' / ') : 0, o.errors.length === 0);
  await o.ctx.close();
  o = await open(browser, { enabled: true, seed: seed(U(5)) });
  await o.page.goto(BASE + 'chat.html');
  await o.page.waitForSelector('.ch-msg, .cu-rl', { timeout: 15000 });
  rec(S, '협력업체', '「직원만 이용」 · 대화 함수 0번', await text(o.page, '.ch-msg'), (await text(o.page, '.ch-msg')).includes('직원만') && (await log(o.page)).filter(x => x.op === 'rpc' && /^chat_/.test(x.name)).length === 0);
  await o.ctx.close();
}

async function scenarioD(browser) {
  const S = 'D 휴대폰(390)';
  const o = await open(browser, { enabled: true, viewport: { width: 390, height: 844 }, seed: seed(U(1), { chat_prefs: [{ user_id: U(1), notice_ack_at: ts(1) }] }) });
  await o.page.goto(BASE + 'chat.html');
  await o.page.waitForSelector('.cu-r', { timeout: 15000 });
  const roomHidden = await o.page.$eval('.ch-room', e => getComputedStyle(e).display);
  rec(S, '처음 = 방 목록만', '대화 칸 숨김', roomHidden, roomHidden === 'none');
  await o.page.click('.cu-r:has-text("26-101")');
  await o.page.waitForSelector('.cu-room .cu-msg');
  const listHidden = await o.page.$eval('.ch-list', e => getComputedStyle(e).display);
  rec(S, '방 열기 = 대화만', '목록 숨김 · ← 단추', listHidden + ' / ' + await o.page.$eval('.cu-back', e => getComputedStyle(e).display), listHidden === 'none' && (await o.page.$eval('.cu-back', e => getComputedStyle(e).display)) !== 'none');
  const ov = await o.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  rec(S, '가로 넘침', '0px', ov, ov <= 0);
  await shot(o.page, 'D1_mobile_room');
  await o.page.click('.cu-back');
  await o.page.waitForFunction(() => getComputedStyle(document.querySelector('.ch-list')).display !== 'none', null, { timeout: 3000 }).catch(() => {});
  rec(S, '← = 목록으로', '목록 보임', await o.page.$eval('.ch-list', e => getComputedStyle(e).display), (await o.page.$eval('.ch-list', e => getComputedStyle(e).display)) !== 'none');
  rec(S, '자바스크립트 오류', '0', o.errors.length ? o.errors.join(' / ') : 0, o.errors.length === 0);
  await o.ctx.close();
}

// 글쓰기 제한 분류(config CHAT.LIMITED_CATEGORIES): 읽기는 누구나, 쓰기는 권한 키 chat_limited
async function scenarioF(browser) {
  const S = 'F 제한 분류';
  for (const [who, uid, perms, can] of [['직원', U(1), {}, false], ['관리팀', U(1), { chat_limited: true }, true]]) {
    for (const vp of [{ width: 1280, height: 800 }, { width: 390, height: 780 }]) {
      const sd = seed(uid, { perms, chat_prefs: [{ user_id: uid, notice_ack_at: ts(1) }] });
      sd.projects = sd.projects.map(p => p.id === P(1) ? Object.assign({}, p, { category: '기술지원' }) : p);
      const o = await open(browser, { enabled: true, seed: sd, viewport: vp }), n = who + ' ' + vp.width;
      await o.page.goto(BASE + 'chat.html#p=' + P(1));
      await o.page.waitForSelector('.cu-msg'); await sleep(600);
      const ro = await o.page.locator('.cu-ro').count(), ta = await o.page.locator('.cu-comp textarea').count();
      rec(S, n + ' 기술지원 방', can ? '입력칸' : '안내만', '안내 ' + ro + ' 입력칸 ' + ta, can ? !ro && ta === 1 : ro === 1 && !ta);
      await shot(o.page, 'F_' + (can ? 'manage' : 'staff') + '_' + vp.width);
      await o.page.goto(BASE + 'chat.html#p=' + P(2)); await o.page.reload();
      await o.page.waitForSelector('.cu-comp textarea');
      rec(S, n + ' 다른 분류 방', '입력칸', '있음', !(await o.page.locator('.cu-ro').count()));
      rec(S, n + ' 자바스크립트 오류', '0', o.errors.join(' / ') || 0, !o.errors.length);
      await o.ctx.close();
    }
  }
}

async function scenarioE(browser) {
  const S = 'E 공정관리';
  const extra = { chat_prefs: [{ user_id: U(1), notice_ack_at: ts(1) }],
    project_members: [{ id: 'm1', project_id: P(1), user_id: U(1), role: 'support' }, { id: 'm2', project_id: P(1), user_id: U(3), role: 'support' },
                      { id: 'm4', project_id: P(2), user_id: U(1), role: 'chat' }] };
  const o = await open(browser, { enabled: true, seed: seed(U(1), extra) });
  await o.page.goto(BASE + 'project.html#mine');
  await o.page.waitForSelector('.my-proj-card', { timeout: 20000 });
  const cards = await o.page.$$eval('.my-proj-card', els => els.map(e => e.textContent));
  rec(S, '내 프로젝트', '26-101 방·□□ 감리(대화 참여한 하수도는 빠짐)', cards.length + '개', cards.length === 2 && !cards.some(t => t.includes('하수도')));
  await o.page.waitForSelector('.my-proj-card .chat-bdg', { timeout: 5000 }).catch(() => {});
  rec(S, '목록 💬 숫자', '도로 카드 💬 5', await text(o.page, '.my-proj-card .chat-bdg'), (await text(o.page, '.my-proj-card .chat-bdg')).includes('5'));
  await o.page.click('.my-proj-card .chat-bdg');
  await o.page.waitForSelector('.pdm-box .pd-chat .cu-room', { timeout: 10000 });
  rec(S, '💬 누르면 상세 「대화」 탭', '대화 칸 · 「크게」 링크', !!(await o.page.$('.pd-chat a[href^="chat.html#p="]')), !!(await o.page.$('.pd-chat a[href^="chat.html#p="]')));
  await o.page.waitForSelector('.pd-chat .cu-msg');
  await shot(o.page, 'E1_project_chat');
  await o.page.click('.pd-tab:has-text("상세")');
  await o.page.waitForSelector('.pdm-box .card');
  rec(S, '상세 탭 → 주간보고 입력', '참여자(서포트) 단추 있음', !!(await o.page.$('.pdm-box button:has-text("주간보고 입력")')), !!(await o.page.$('.pdm-box button:has-text("주간보고 입력")')));
  await o.page.keyboard.press('Escape');
  await o.page.goto(BASE + 'project.html?project=' + P(2) + '#mine');
  await o.page.waitForSelector('.pdm-box', { timeout: 20000 });
  await o.page.waitForSelector('.pdm-box .card');
  rec(S, '대화 참여만인 용역', '주간보고 입력 단추 없음', !!(await o.page.$('.pdm-box button:has-text("주간보고 입력")')), !(await o.page.$('.pdm-box button:has-text("주간보고 입력")')));
  const memText = await o.page.$$eval('.pdm-box strong', els => els.map(e => e.textContent).join('|'));
  rec(S, '참여인원 표시', '「홍길동(대화 참여)」', memText.includes('홍길동(대화 참여)'), memText.includes('홍길동(대화 참여)'));
  rec(S, '자바스크립트 오류', '0', o.errors.length ? o.errors.join(' / ') : 0, o.errors.length === 0);
  await o.ctx.close();
}

(async () => {
  if (!NM || !fs.existsSync(path.join(NM, 'react'))) { console.error('NM(react 가 있는 node_modules) 경로를 주세요'); process.exit(2); }
  const browser = await chromium.launch();
  for (const fn of [scenarioA, scenarioB, scenarioC, scenarioD, scenarioE, scenarioF]) {
    try { await fn(browser); } catch (e) { rec(fn.name, '진행', '끝까지', 'ERROR ' + e.message.split('\n')[0], false); }
  }
  await browser.close();
  const pass = results.filter(r => r.pass).length;
  const lines = ['| 시나리오 | 단계 | 기대 | 실제 | 결과 |', '|---|---|---|---|---|']
    .concat(results.map(r => '| ' + [r.sc, r.step, r.expect, r.actual.replace(/\|/g, '/').slice(0, 160), r.pass ? 'PASS' : '**FAIL**'].join(' | ') + ' |'));
  console.log(lines.join('\n'));
  console.log('\nTOTAL ' + pass + '/' + results.length);
  process.exit(pass === results.length ? 0 : 1);
})();
