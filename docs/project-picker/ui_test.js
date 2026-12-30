/* 수금관리 「프로젝트 고르기」 찾기 칸 시험(가짜 서버 · 가짜 이름)
 *   NM=<react·react-dom·@babel/standalone 의 node_modules> NODE_PATH=$(npm root -g) SHOTS=<사진 폴더> node docs/project-picker/ui_test.js
 */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.resolve(__dirname, '../..'), NM = process.env.NM, SHOTS = process.env.SHOTS || '', BASE = 'http://t.local/';
const FAKE = fs.readFileSync(path.join(REPO, 'docs/chat/test/fake-sb.js'), 'utf8')
  .replace("'chat_prefs'].forEach", "'chat_prefs', 'teams', 'collections', 'performance', 'contracts', 'expected_collections', 'project_expenses', 'vendors', 'user_prefs'].forEach");
const U = n => 'a0000000-0000-4000-8000-00000000000' + n, P = n => 'b0000000-0000-4000-8000-0000000000' + String(n).padStart(2, '0');
const pj = (n, no, client, short, name, status) => ({ id: P(n), mgmt_no: no, client, client_short: short, name, status: status || '진행중', category: '관급', pm_id: U(2) });
const projects = [
  pj(1, '26-201', '○○광역시 북구청', '북구', '가온 경관개선 실시설계용역'),
  pj(2, '26-202', '○○광역시 북구청', '북구', '나래 하수도 정비 설계용역'),
  pj(3, '26-101', '주식회사 다온건설', 'DAON', '다온 신축현장 가시설 설계'),
  pj(4, '26-102', '라온기술(주)', null, '라온 (2공구) 측량용역 이름이 아주 길어서 한 줄에 다 들어가지 않는 용역의 이름을 시험하는 줄', '완료'),
  pj(5, null, null, null, '마루 취소 용역', '계약취소'),
].concat(Array.from({ length: 40 }, (_, i) => pj(10 + i, '26-3' + String(i).padStart(2, '0'), '시험 발주처', null, '바다 시험용역 ' + i)));
const users = [{ id: U(1), name: '가나다', role: 'admin', team_id: 't1', auth_id: 'x1' }, { id: U(2), name: '나다라', role: 'employee', team_id: 't1', auth_id: 'x2' }];
const seed = { me: U(1), perms: { perf: true, tax: true }, users, projects, teams: [{ id: 't1', name: '시험팀' }], project_members: [],
  collections: [{ id: 'c1', project_id: P(2), amount: 1000, collected_at: '2026-12-01', memo: '선금', entry_type: 'both', outsource_cost: 0 }],
  vendors: [{ id: 'v1', name: '시험외주', kind: 'external', active: true }] };
const CDN = [['react@18', 'react/umd/react.production.min.js'], ['react-dom@18', 'react-dom/umd/react-dom.production.min.js'], ['@babel/standalone', '@babel/standalone/babel.min.js']];
let ok = 0, bad = 0;
const T = (n, good, got) => { good ? ok++ : bad++; console.log(`| ${n} | ${good ? 'PASS' : 'FAIL ' + JSON.stringify(got)} |`); };

async function run(br, width, height) {
  const mobile = width < 500, W = width + 'px ';
  const ctx = await br.newContext({ viewport: { width, height }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|manifest/.test(m.text())) errs.push(m.text()); });
  await page.route('**/*', async r => {
    const url = r.request().url();
    if (url.startsWith(BASE)) {
      const p = decodeURIComponent(new URL(url).pathname), f = path.join(REPO, p);
      if (p === '/__fake.js') return r.fulfill({ contentType: 'text/javascript; charset=utf-8', body: FAKE });
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.fulfill({ status: 404, body: '' });
      if (p.endsWith('.html')) return r.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(f, 'utf8').replace(/\sintegrity="[^"]*"/g, '')
        .replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^"]*"[^>]*><\/script>/, () => '<script>window.__SEED=' + JSON.stringify(seed) + ';</script><script src="/__fake.js"></script>') });
      return r.fulfill({ contentType: p.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'application/octet-stream', body: fs.readFileSync(f) });
    }
    const c = CDN.find(x => url.includes(x[0]));
    if (c) return r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(NM, c[1])), headers: { 'access-control-allow-origin': '*' } });
    return r.fulfill({ status: 204, body: '' });
  });
  await ctx.addInitScript(u => { sessionStorage.setItem('kwanbo_session', JSON.stringify(u)); sessionStorage.setItem('kwanbo_login_ts', String(Date.now())); }, users[0]);
  await page.goto(BASE + 'admin-perf.html#entries');
  const inp = page.locator('.mbox input[role=combobox]'), opt = page.locator('.ps-opt'), box = page.locator('.mbox .ps-box');
  const names = () => page.locator('.ps-opt .ps-name').allInnerTexts();
  const shot = async n => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, n + '_' + width + '.png') }); };
  const btn = t => page.locator('button:visible', { hasText: t }).first();
  const save = () => page.locator('.mf .btn-p').click();
  const db = t => page.evaluate(x => window.__FAKE_DB[x], t);

  await btn('+ 수금').click(); await inp.waitFor();
  await inp.click(); await opt.first().waitFor();
  const all = await names();
  T(W + '안 치면 전체 45건 · 완료·취소가 맨 아래', all.length === 45 && all[43].startsWith('라온') && all[44].startsWith('마루'), [all.length, all.slice(-2)]);
  await inp.press('Enter');
  T(W + '안 친 채 Enter = 아무것도 안 고름', await box.count() === 0);
  const g = await page.locator('.ps-list').evaluate(e => { const r = e.getBoundingClientRect(), x = document.elementFromPoint(r.left + 20, r.bottom - 6); return [r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, e.contains(x), r.height]; });
  T(W + '목록이 화면 안에 다 보임(창에 안 잘림)', g[0] && g[1] && g[2] >= 120, g);
  await shot('list_all');
  const find = async (q, want) => { await inp.fill(q); const n = await names(); T(W + '찾기 「' + q + '」', JSON.stringify(n.map(x => x.slice(0, 2))) === JSON.stringify(want), n.slice(0, 5)); };
  await find('26201', ['가온']); await find('26-201', ['가온']); await find('북구 경관', ['가온']); await find('북구', ['가온', '나래']);
  await find('daon', ['다온']); await find('(주)다온건설', ['다온']); await find('주식회사 다온', ['다온']); await find('주식회', ['다온']); await find('2공구', ['라온']); await find('없는말', []);
  T(W + '없으면 안내', await page.locator('.ps-none').count() === 1);
  await inp.fill('북구'); await shot('search');
  // 글자만 치고 저장
  await page.locator('.mbox input[placeholder="0"]').fill('5000');
  T(W + '글자만 치면 「아직 고르지 않았어요」', await page.locator('.ps-warn').count() === 1);
  await save();
  T(W + '고르지 않으면 저장 안 됨', (await db('collections')).length === 1 && await page.locator('.al-e').count() === 1);
  // 방향키 + Enter
  await inp.click(); await inp.fill('북구'); await inp.press('ArrowDown'); await inp.press('Enter');
  T(W + '방향키 + Enter 로 고름', (await box.innerText()).includes('나래'), await box.count());
  await shot('picked');
  await page.locator('.ps-x').click();
  T(W + '× = 지우고 바로 다시 찾기', await inp.evaluate(e => e === document.activeElement && e.value === '') && await opt.count() === 45);
  await inp.press('Escape');
  T(W + 'Esc = 목록만 닫힘', await page.locator('.ps-list').count() === 0 && await page.locator('.mbox').count() === 1);
  // 한글 조합 중 Enter 는 무시
  await inp.fill('경관');
  await inp.evaluate(e => e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, isComposing: true })));
  T(W + '한글 조합 중 Enter 는 고르지 않음', await box.count() === 0);
  await opt.first()[mobile ? 'tap' : 'click']();
  T(W + '눌러서 고름', (await box.innerText()).includes('가온'));
  await save(); await page.locator('.mbox').waitFor({ state: 'detached' });
  const c = (await db('collections')).filter(x => x.id !== 'c1')[0] || {};
  T(W + '고른 용역으로 저장', c.project_id === P(1) && c.amount === 5000, c);
  // 고치기
  await page.locator('tr', { hasText: '나래' }).first().locator('button', { hasText: '수정' }).click();
  T(W + '수정 창 = 지금 용역이 골라져 있음', (await box.innerText()).includes('나래'));
  await page.locator('.mc').click();
  // 외주비 · 기타경비
  for (const [b, type, label] of [['+ 외주비', 'outsource', '외주비'], ['+ 기타경비', 'other', '기타경비']]) {
    await btn(b).click(); await inp.click(); await inp.fill('다온'); await opt.first().click();
    await page.locator('.mbox input[placeholder="0"]').fill('700'); await save(); await page.locator('.mbox').waitFor({ state: 'detached' });
    const e = (await db('project_expenses')).slice(-1)[0] || {};
    T(W + label + ' 저장', e.project_id === P(3) && e.expense_type === type, e);
  }
  // 예상 수금일(정산 상세 창 위에 뜸)
  await page.goto(BASE + 'admin-perf.html#settle'); await page.reload();
  await page.locator('tr', { hasText: '나래' }).first().click(); await btn('+ 예상').click(); await box.waitFor();
  T(W + '예상 수금일 = 그 용역이 골라져 있음', (await box.innerText()).includes('나래'));
  await page.locator('.ps-x').click(); await inp.fill('다온'); await opt.first().click();
  const m = page.locator('.mbox', { hasText: '예상 금액(원)' });
  await m.locator('input[type=date]').fill('2026-12-31'); await m.locator('input[placeholder="0"]').fill('900'); await m.locator('.mf .btn-p').click(); await m.waitFor({ state: 'detached' });
  const x = (await db('expected_collections')).slice(-1)[0] || {};
  T(W + '예상 수금일 저장', x.project_id === P(3) && x.amount === 900, x);
  // 기여율
  await page.goto(BASE + 'admin-perf.html#perf'); await page.reload();
  await btn('+ 기여율 입력').click(); await inp.click(); await opt.first().waitFor();
  const g2 = await page.locator('.ps-list').evaluate(e => { const r = e.getBoundingClientRect(); return r.bottom <= innerHeight && e.contains(document.elementFromPoint(r.left + 20, r.bottom - 6)); });
  T(W + '기여율: 짧은 창에서도 목록이 안 잘림', g2); await shot('rate');
  await inp.fill('나래'); await opt.first().click(); await page.locator('.mbox td', { hasText: '나다라' }).waitFor();
  T(W + '기여율: 고르면 PM 100%', await page.locator('.mbox input[type=number]').first().inputValue() === '100');
  await page.locator('.ps-x').click();
  T(W + '기여율: 지우면 직원 표도 사라짐', await page.locator('.mbox input[type=number]').count() === 0);
  T(W + '가로 넘침 0', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  T(W + '오류 0', !errs.length, errs);
  await ctx.close();
}
(async () => {
  const br = await chromium.launch();
  const rs = await Promise.allSettled([run(br, 1440, 900), run(br, 1024, 700), run(br, 390, 844)]);
  rs.forEach(r => { if (r.status === 'rejected') { bad++; console.log('중단: ' + String(r.reason).slice(0, 600)); } });
  await br.close();
  console.log(`\n${ok} PASS · ${bad} FAIL`); process.exit(bad ? 1 : 0);
})();
