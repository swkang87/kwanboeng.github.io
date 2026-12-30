// 홈 「오늘 사무실」 화면 시험(가짜 서버 · 가짜 이름 — 실제 로그인·DB 없음, 2026-12-24 14:20 고정)
//   node docs/office-view/test/ui_test.mjs <node_modules 폴더(react·react-dom·@babel/standalone·@supabase/supabase-js)> <사진 폴더>
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { execSync } from 'node:child_process'
const pw = createRequire(execSync('npm root -g').toString().trim() + '/')('playwright')
const [NM, OUT, PART] = process.argv.slice(2)   // PART: 'main'(기본 화면 세 폭) · 'rest'(나머지) · 'hours'(근무시간) · 없으면 전부
const ROOT = new URL('../../../', import.meta.url).pathname
let pass = 0, fail = 0
const T = (n, good, got = '') => { good ? pass++ : fail++; console.log(`| ${n} | ${good ? 'PASS' : 'FAIL ' + JSON.stringify(got)} |`) }

const layout = JSON.parse(readFileSync(ROOT + 'docs/office-view/layout.json')), D = '2026-12-24'
layout.seats.slice(0, 10).forEach((s, i) => { s.userId = 'u' + i })
const POS = ['실장', '대리', '주임', '이사', '이사', '대리', '대리', '상무', '부장', '대리'], TEAM = ['관리팀', '관리팀', '설계2팀', '설계2팀', '지반팀', '지반팀', '설계1팀', '설계1팀', '설계1팀', '설계1팀']
const NAME = ['가나다', '나다라', '다라마', '라마바', '마바사', '바사아', '사아자', '아자차', '자차카', '차카타', '카타파']
const person = (i, x = {}) => ({ id: 'u' + i, name: NAME[i], team: TEAM[i] || '관리팀', position: POS[i] || '사원', status: 'office', destination: null, returnAt: null, leaveType: null, leaveFrom: null, leaveTo: null, leaveActive: false, updatedByName: null, updatedAt: null, canEdit: true, ...x })
const HALF = { leaveType: '반차', leaveFrom: '14:00', leaveTo: '18:00' }
const base = () => [person(0), person(1), person(2, { status: 'leave', leaveType: '연차', leaveActive: true }), person(3, { status: 'out', destination: '○○군 현장', returnAt: D + 'T16:00:00+09:00', updatedByName: NAME[3], updatedAt: D + 'T08:47:00+09:00' }), person(4),
  person(5, { status: 'trip', destination: '시험 비행단 <b>x</b>', returnAt: '2026-12-26T18:00:00+09:00', updatedByName: NAME[6], updatedAt: D + 'T09:35:00+09:00' }), person(6, { leaveType: '반차', leaveFrom: '16:00', leaveTo: '18:00' }),
  person(7, { status: 'meet', destination: '회의실', returnAt: D + 'T15:00:00+09:00', updatedByName: NAME[7], updatedAt: D + 'T13:55:00+09:00' }), person(8, { status: 'meet', destination: '회의실', returnAt: D + 'T15:00:00+09:00' }), person(9, { status: 'leave', leaveActive: true, ...HALF }), person(10)]

const srv = createServer((q, r) => {
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = ROOT + p.slice(1)
  if (p === '/shell') { r.writeHead(200, { 'Content-Type': 'text/html' }); return r.end('<script>window.__KB_ERP_SHELL__="t"</script><style>body{margin:0}iframe{border:0;width:100vw;height:100vh;display:block}</style><iframe src="/home.html?embed=1"></iframe>') }
  if (!existsSync(f) || p === '/') { r.writeHead(404); return r.end() }
  r.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html; charset=utf-8' : p.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'application/octet-stream' }); r.end(readFileSync(f))
}).listen(0)
const BASE = 'http://localhost:' + srv.address().port, cfg = readFileSync(ROOT + 'config.js', 'utf8'), REF = /https:\/\/([a-z0-9]+)\.supabase\.co/.exec(cfg)[1], PRE = /SESSION_PREFIX:\s*'([^']+)'/.exec(cfg)[1]
const CDN = { 'react.production.min.js': 'react/umd/', 'react-dom.production.min.js': 'react-dom/umd/', 'babel.min.js': '@babel/standalone/', 'supabase.js': '@supabase/supabase-js/dist/umd/' }
const br = await pw.chromium.launch()
async function open({ width = 1360, shell = false, role = 'manager', perms = { home_manage: true }, noLayout = false, conflict = false, install = false, folded = false, showOn = "'app','web','mobile'", stage = 'manage', mut = null, path = null }) {
  const s = { staff: base(), log: [{ id: 1, user_id: 'u7', status: 'meet', destination: '회의실', return_at: D + 'T06:00:00+00:00', changed_by: 'u7', changed_at: D + 'T04:55:00+00:00' }], writes: [], saves: [], ver: 1, layout: structuredClone(layout), prefs: [], errs: [], js: [], next: D + 'T15:00:00+09:00', todayCalls: 0 }
  if (mut) mut(s.staff)
  const mobile = width < 500
  const ctx = await br.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: 2, locale: 'ko-KR', timezoneId: 'Asia/Seoul', hasTouch: mobile, isMobile: mobile, serviceWorkers: 'block' })
  await ctx.addInitScript(([ref, pre, role]) => {
    const tok = 'e30.' + btoa(JSON.stringify({ sub: 'u0', exp: 4e9 })) + '.x'
    sessionStorage.setItem(pre + '_session', JSON.stringify({ id: 'u0', name: '가나다', role }))
    localStorage.setItem('sb-' + ref + '-auth-token', JSON.stringify({ access_token: tok, refresh_token: 'r', expires_at: 4e9, expires_in: 1e6, token_type: 'bearer', user: { id: 'u0' } }))
  }, [REF, PRE, role])
  await ctx.route((u) => u.origin !== BASE, async (rt) => {
    const q = rt.request(), u = new URL(q.url()), n = u.pathname.split('/').pop(), m = q.method(), H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    if (CDN[n]) return rt.fulfill({ body: readFileSync(NM + '/' + CDN[n] + n), contentType: 'text/javascript', headers: H })
    if (!u.host.includes('supabase.co')) return rt.fulfill({ status: 200, body: u.host.includes('nager') ? '[]' : '', contentType: u.host.includes('nager') ? 'application/json' : 'text/css', headers: H })
    if (m === 'OPTIONS') return rt.fulfill({ status: 200, headers: H })
    let body = []
    if (n === 'my_perms') body = perms
    if (n === 'my_pending_approvals') body = { team: 0, final: 0, cancel: 0, total: 0 }
    if (n === 'home_me') body = { id: 'u0', name: NAME[0], team: TEAM[0], isAdminTeam: true }
    if (n === 'home_today') { s.todayCalls++; const id = (q.postDataJSON() || {}).p_user; body = { date: D, staff: id ? s.staff.filter((x) => x.id === id) : s.staff, nextChange: s.next } }
    if (n === 'office_layouts') {
      if (m === 'PATCH') {
        if (conflict && s.ver === 1) s.ver = 2                     // 편집하는 동안 다른 사람이 저장
        if (u.searchParams.get('updated_at') === 'eq.v' + s.ver && u.searchParams.get('id') === 'eq.L1') { s.saves.push(q.postDataJSON()); s.layout = s.saves.at(-1).layout; body = [{ updated_at: 'v' + ++s.ver }] } else body = []
      } else body = noLayout ? [] : [{ id: 'L1', layout: s.layout, updated_at: 'v' + s.ver }]
    }
    if (n === 'user_prefs') { if (m === 'POST') s.prefs.push(q.postDataJSON()); body = folded ? [{ value: { folded: true } }] : [] }
    if (n === 'users_work_hours') body = { start: '09:00', end: '18:00', users: { u1: ['10:00', '16:00'] } }
    if (n === 'users_set_work_hours' || (n === 'users' && m === 'PATCH')) s.saves.push([n, q.postDataJSON()])
    if (n === 'users_private_list') body = NAME.map((nm, i) => ({ id: 'u' + i, name: nm, role: i ? 'employee' : 'admin', phone: '0100000000' + i, team_id: null }))
    if (n === 'users' && m === 'GET') body = NAME.map((nm, i) => ({ id: 'u' + i, name: nm, role: 'employee' }))
    if (n === 'staff_status_log') body = s.log.filter((l) => 'eq.' + l.user_id === u.searchParams.get('user_id'))
    if (n === 'staff_status' && m === 'POST') {
      const j = q.postDataJSON(), row = Array.isArray(j) ? j[0] : j, p = s.staff.find((x) => x.id === row.user_id)
      s.writes.push(row)
      Object.assign(p, { status: row.status, destination: row.destination, returnAt: row.return_at, updatedByName: NAME[0], updatedAt: D + 'T14:20:00+09:00' })
      s.log.unshift({ id: 9, user_id: row.user_id, status: row.status, destination: row.destination, return_at: row.return_at, changed_by: 'u0', changed_at: D + 'T05:20:00+00:00' })
    }
    if ((q.headers().accept || '').includes('vnd.pgrst.object')) body = Array.isArray(body) ? body[0] || null : body
    await rt.fulfill({ status: 200, body: JSON.stringify(body), contentType: 'application/json', headers: H }).catch(() => {})
  })
  // 켜지 않은 곳(PC 웹·휴대폰)도 시험하려고 SHOW_ON 만 바꿔 준다. showOn: null = config.js 그대로
  if (showOn) await ctx.route('**/config.js*', (rt) => rt.fulfill({ body: cfg.replace(/SHOW_ON:\s*\[[^\]]*\]/, `SHOW_ON: [${showOn}]`).replace(/STAGE:(\s*)'(?:manage|all)'/, `STAGE:$1'${stage}'`), contentType: 'text/javascript; charset=utf-8' }))
  ctx.setDefaultTimeout(8000)
  const page = await ctx.newPage()
  page.on('pageerror', (e) => s.errs.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error' && !/WebSocket|manifest/i.test(m.text())) s.errs.push(m.text()) })
  page.on('request', (q) => { if (/office-view\.js|home-data\.js/.test(q.url())) s.js.push(q.url()) })
  const at = new Date(D + 'T14:20:00+09:00')
  if (install) await page.clock.install({ time: at }); else await page.clock.setFixedTime(at)
  await page.goto(BASE + (path || (shell ? '/shell' : '/home.html')))
  s.page = page; s.ctx = ctx; s.f = shell ? page.frames().find((f) => f.url().includes('home.html')) || await page.waitForEvent('frameattached') : page.mainFrame()
  if (path) { s.f = page.mainFrame(); return s }
  if (role === 'contractor') { await page.waitForURL('**/project.html*'); return s }
  await s.f.waitForSelector('text=공지사항'); await s.f.waitForTimeout(install ? 200 : 500)
  s.count = (sel) => s.f.locator(sel).count()
  s.text = (sel) => s.f.locator(sel).first().innerText()
  return s
}
// 이름표끼리 · 이름표가 (다른) 사람 머리를 덮는지. shapes 의 머리 자리는 배치 좌표에서 계산
const overlaps = (f, sel, lay = layout) => f.evaluate(([sel, L]) => {
  const root = document.querySelector(sel), st = root.querySelector('.ov-stage').getBoundingClientRect(), V = L.view, k = st.width / V.width, u = k * V.scale / 54
  const mx = (X) => X < V.squeezeTo ? X * V.squeeze : V.squeezeTo * V.squeeze + X - V.squeezeTo
  const pr = (x, y) => [mx(x) * V.scale + V.ox, y * V.cy * V.scale - 0.48 * V.cz * V.scale + V.oy]
  const lb = [...root.querySelectorAll('.ov-lb')].map((e) => ({ id: e.dataset.ov.slice(1), t: e.innerText, r: e.getBoundingClientRect(), dash: e.classList.contains('away') }))
  const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1, bad = []
  lb.forEach((a, i) => lb.slice(i + 1).forEach((b) => { if (hit(a.r, b.r)) bad.push(['이름표', a.t, b.t]) }))
  let mi = 0
  root.querySelectorAll('.ov-rl').forEach((e) => { const h = e.getBoundingClientRect(); lb.forEach((q) => { if (hit(q.r, h)) bad.push(['방 이름', q.t, e.innerText]) }) })
  lb.forEach((p) => {
    if (p.dash) return
    const s = L.seats.find((x) => x.userId === p.id), m = /회의 중/.test(p.t) && mi < L.meeting.chairs.length ? L.meeting.chairs[mi++] : s.chair, [x, y] = pr(m[0], m[1])
    const h = { left: st.left + x * k - 9 * u, right: st.left + x * k + 9 * u, top: st.top + y * k - 44 * u, bottom: st.top + y * k - 26 * u }
    const body = { left: st.left + x * k - 12 * u, right: st.left + x * k + 12 * u, top: h.top, bottom: st.top + y * k }
    lb.forEach((q) => { if (hit(q.r, h)) bad.push(['머리', q.t, p.t]); if (q !== p && hit(q.r, body)) bad.push(['남의 몸', q.t, p.t]) })
  })
  return bad
}, [sel, lay])

if (!PART || PART === 'main') for (const [where, width] of [['앱 탭', 1000], ['앱 탭', 1360], ['PC 웹', 1440]]) {
  const s = await open({ width, shell: where === '앱 탭' }), f = s.f
  T(`${where} ${width}: 그림 · 이름표 10 · 도형 ${layout.ops.length}+`, (await s.count('.ov-lb')) === 10 && (await s.count('.ov-stage path')) > layout.ops.length, [await s.count('.ov-lb'), await s.count('.ov-stage path')])
  T(`${where} ${width}: 이름표가 이름표·사람을 안 가림`, !(await overlaps(f, '.ov')).length, await overlaps(f, '.ov'))
  const chips = (await f.locator('.ov-chip').allInnerTexts()).join(' ')
  T(`${where} ${width}: 상태별 인원`, chips === '사무실 5 회의 중 2 외근 1 출장 1 휴가 2', chips)
  T(`${where} ${width}: 이름표 두 줄 · 안 부딪히면 휴가 시간 그대로`, (await f.locator('[data-ov=lu9]').innerText()) === '차카타 대리\n휴가 14:00~18:00' && (await f.locator('[data-ov=lu6]').innerText()) === '사아자 대리\n휴가 16:00~18:00' && !(await f.locator('[data-ov=lu6]').getAttribute('class')).includes('away'))
  T(`${where} ${width}: 자리 미배정 1명 · 자리에 없는 사람 4명`, /자리 미배정 1명[\s\S]*카타파/.test(await f.locator('.ov-card').nth(1).innerText()) && /자리에 없는 사람 4명/.test(await f.locator('.ov-card').nth(2).innerText()))
  T(`${where} ${width}: 목적지는 글자로만(태그 안 만듦)`, (await f.locator('.ov-row b b').count()) === 0 && (await f.locator('text=시험 비행단 <b>x</b>').count()) === 1)
  T(`${where} ${width}: 본문 가로 넘침 0`, await f.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
  await f.locator('.ov').first().screenshot({ path: `${OUT}/${where === '앱 탭' ? 'app' : 'web'}_${width}.png` })
  // 무작위 상태 40벌 + 모두 회의 + 모두 반차
  const S = [() => ({}), () => ({ status: 'meet' }), () => ({ status: 'out' }), () => ({ status: 'trip' }), () => ({ status: 'leave', leaveActive: true }), () => ({ status: 'leave', leaveActive: true, ...HALF }), () => ({ leaveType: '반차', leaveFrom: '16:00', leaveTo: '18:00' })]
  let seed = 11; const R = (n) => (seed = (seed * 48271) % 2147483647) % n
  const sets = [Array.from({ length: 10 }, (_, i) => person(i, i === 2 ? { status: 'leave', leaveActive: true, ...HALF } : {})), ...Array.from({ length: 40 }, () => Array.from({ length: 10 }, (_, i) => person(i, S[R(7)]()))), Array.from({ length: 10 }, (_, i) => person(i, S[1]())), Array.from({ length: 10 }, (_, i) => person(i, S[5]())), Array.from({ length: 10 }, (_, i) => person(i, S[6]()))]
  // 자리배치를 바꿔도: 15자리에 15명을 섞어 앉힌 24벌(상태도 섞음)
  const jobs = sets.map((x) => [x, layout]), OPEN = layout.seats.filter((x) => !x.fixed).map((x) => x.seatId)
  for (let n = 0; n < 24; n++) {
    const ids = OPEN.map((_, i) => i).sort(() => R(3) - 1), L = structuredClone(layout)
    L.seats.forEach((x) => { const i = OPEN.indexOf(x.seatId); x.userId = i < 0 ? null : 'u' + ids[i] })
    jobs.push([ids.map((i) => ({ ...person(i, n < 4 ? S[0]() : n < 8 ? S[5 + n % 2]() : S[R(7)]()), name: NAME[i % 11] })), L])
  }
  let bad = [], cut = 0
  await f.evaluate(() => { const d = document.createElement('div'); d.id = 'T'; document.querySelector('.page').appendChild(d) })
  for (const [st, lay] of jobs) {
    await f.evaluate(async ([st, L]) => {
      const ok = (v) => () => Promise.resolve(v)
      window._d = OfficeView.mount(document.getElementById('T'), { mode: 'scene', data: { getMe: ok({ id: 'x' }), getOfficeLayout: ok(L), getToday: ok({ date: '2026-12-24', staff: st }), subscribe: () => () => {} } })
      await new Promise((r) => setTimeout(r, 0))
    }, [st, lay])
    if (st === sets[0]) await f.locator('#T .ov-scene').screenshot({ path: `${OUT}/all_${width}.png` })
    cut += await f.locator('#T .ov-lb', { hasText: /휴가 (~18:00|16:00~$)/ }).count(); const o = await overlaps(f, '#T', lay); if (o.length) { bad.push(o); if (bad.length === 1) await f.locator('#T .ov-stage').screenshot({ path: `${OUT}/bad_${width}.png` }) }
    await f.evaluate(() => window._d())
  }
  T(`${where} ${width}: 상태 44벌 + 자리 바꾼 24벌에서 겹침 0 · 부딪히면 시간 짧게`, !bad.length && cut > 0, [cut, bad.length, bad.slice(0, 3)])
  T(`${where} ${width}: destroy 뒤 남은 것 0`, await f.evaluate(() => document.getElementById('T').childNodes.length === 0))
  if (where === 'PC 웹') await s.page.screenshot({ path: OUT + '/web_1440_home.png', fullPage: false })
  T(`${where} ${width}: 콘솔 오류 0`, !s.errs.length, s.errs)

  if (width === 1360) {
    // 상태 창
    await f.locator('[data-ov=lu7]').click(); await f.waitForSelector('.ov-log')
    let t = await s.text('.ov-dlg')
    T('창: 현재 상태 · 마지막 변경 · 기록', /아자차 상무[\s\S]*회의 중\n회의실 · 15:00까지/.test(t) && t.includes('마지막 변경: 본인 · 13:55') && /13:55\n회의 중 · 회의실 · 15:00까지 · 본인/.test(t), t)
    await s.page.screenshot({ path: OUT + '/dialog.png' })
    T('창: 휴가 단추 잠김', await f.locator('[data-st=leave]').isDisabled())
    for (let i = 0; i < 20; i++) await s.page.keyboard.press('Tab')
    T('창: Tab 이 창 안에서만 돎', await f.evaluate(() => document.querySelector('.ov-dlg').contains(document.activeElement)))
    await s.page.keyboard.press('Escape')
    T('Esc 로 닫힘 · 이름표로 초점 복귀', (await s.count('.ov-dlg')) === 0 && await f.evaluate(() => document.activeElement.dataset.ov === 'lu7'))
    await s.page.keyboard.press('Enter'); await f.waitForSelector('.ov-dlg'); await f.locator('[data-st=trip]').click()
    await f.locator('.ov-dlg input[type=date]').fill(''); await f.locator('.ov-save').click()
    T('출장은 복귀 예정 필수', (await s.text('.ov-err')).includes('복귀 예정 날짜와 시각') && !s.writes.length)
    await f.locator('[data-st=out]').click(); await f.getByLabel('시각 (선택) 시').selectOption('13'); await f.locator('.ov-save').click(); await f.waitForFunction(() => document.querySelector('.ov-err').textContent)
    T('지난 복귀 시각 막음', (await s.text('.ov-err')).includes('지금보다 뒤') && !s.writes.length)
    await f.locator('.ov-dlg input').first().fill('시험 현장'); await f.getByLabel('시각 (선택) 시').selectOption('17'); await f.getByLabel('시각 (선택) 분').selectOption('30')
    T('시각은 손으로 치는 칸이 없음', (await s.count('.ov-dlg input[type=time]')) === 0 && (await s.count('.ov-dlg select')) === 2)
    await f.locator('.ov-save').click(); await f.waitForSelector('.ov-dlg', { state: 'detached' }); await f.waitForTimeout(300)
    const w = s.writes[0]
    T('저장 값 = 외근 · 목적지 · 한국시간', w && w.user_id === 'u7' && w.status === 'out' && w.destination === '시험 현장' && w.return_at === '2026-12-24T08:30:00.000Z' && !('updated_by' in w), w)
    T('저장 뒤 이름표 = 외근(점선)', (await f.locator('[data-ov=lu7]').innerText()).endsWith('외근') && (await f.locator('[data-ov=lu7]').getAttribute('class')).includes('away'))
    await f.locator('[data-ov=lu7]').click(); await f.waitForSelector('.ov-log'); t = await s.text('.ov-dlg')
    T('다시 열면 기록 맨 위 = 바꾼 사람', /14:20\n외근 · 시험 현장 · 17:30 복귀 · 가나다가 바꿈/.test(t), t)
    await s.page.keyboard.press('Escape')
    await f.locator('[data-ov=lu2]').click(); await f.waitForSelector('.ov-dlg')
    T('종일 휴가 = 바꿀 수 없음', await f.locator('[data-st=office]').isDisabled() && await f.locator('.ov-save').isDisabled())
    await s.page.keyboard.press('Escape')
  }
  await s.ctx.close()
}
if (!PART || PART === 'rest') {
{ // 내 상태 바꾸기 · 접기 · 회의 5명 이상
  const s = await open({ shell: true }), f = s.f
  await f.locator('[data-ov=me]').click(); await f.waitForSelector('.ov-dlg')
  T('내 상태 바꾸기 = 본인 창', (await s.text('.ov-name')) === '가나다 실장' && (await s.text('.ov-save')) === '내 상태 저장')
  await f.locator('[data-st=out]').click(); await s.page.screenshot({ path: OUT + '/dialog_me.png' })
  await f.locator('.ov-dlg input').first().fill('시험 현장'); await f.locator('.ov-save').click(); await f.waitForSelector('.ov-dlg', { state: 'detached' })
  T('시각 없이 외근 저장', s.writes.length === 1 && s.writes[0].user_id === 'u0' && s.writes[0].return_at === null, s.writes)
  await f.locator('[data-ov=fold]').click()
  T('접기 = 머리 줄만 남고 계정에 저장', (await s.count('.ov-lb')) === 0 && (await s.count('.ov-chip')) === 5 && (await s.count('.ov-card')) === 0 && await f.evaluate(() => document.activeElement.dataset.ov === 'fold') && s.prefs.length === 1 && s.prefs[0].key === 'home.office' && s.prefs[0].value.folded === true && s.prefs[0].user_id === 'u0', s.prefs)
  await f.locator('[data-ov=fold]').click(); T('펼치기 = 그림 다시', (await s.count('.ov-lb')) === 10 && s.prefs[1].value.folded === false)
  for (let i = 2; i < 8; i++) Object.assign(s.staff[i], person(i, { status: 'meet', destination: '회의실' }))
  Object.assign(s.staff[8], person(8)); await f.evaluate(() => { document.querySelector('[data-ov=lu1]').click() }); await f.locator('[data-st=meet]').click(); await f.locator('.ov-save').click(); await f.waitForSelector('.ov-more')
  T('회의 7명 = 의자 6명 + 「외 1명」, 넘친 사람은 빈자리', (await s.text('.ov-more')) === '외 1명' && (await f.locator('.ov-lb.away', { hasText: '회의 중' }).count()) === 1 && !(await overlaps(f, '.ov')).length, await s.text('.ov-more'))
  await f.locator('.ov').first().screenshot({ path: OUT + '/meeting_more.png' })
  T('추가 기능: 콘솔 오류 0', !s.errs.length, s.errs); await s.ctx.close()
}
for (const width of [1000, 1360]) { // 자리배치(사람만 옮기기)
  const s = await open({ shell: true, width }), f = s.f, who = (sid) => s.saves.at(-1).layout.seats.find((x) => x.seatId === sid), cl = (k) => f.locator(`[data-ov=${k}]`).click(), N = `자리배치 ${width}: `
  await cl('arrange'); await f.waitForSelector('.ov-bar')
  T(N + '모두 자기 자리 · 빈자리 5 · 고정석 제외 · 다른 단추 숨김', (await s.count('.ov-lb.edit')) === 10 && (await s.count('.ov-lb.free')) === 5 && !(await s.count('[data-ov=sE01],[data-ov=sE07],[data-ov=me],[data-ov=fold]')) && await f.locator('[data-ov=save]').isDisabled(), [await s.count('.ov-lb.edit'), await s.count('.ov-lb.free')])
  T(N + '이름표 겹침 0', !(await f.evaluate(() => { const r = [...document.querySelectorAll('.ov-lb')].map((e) => [e.innerText, e.getBoundingClientRect()]); return r.flatMap((a, i) => r.slice(i + 1).filter((b) => a[1].left < b[1].right - 1 && b[1].left < a[1].right - 1 && a[1].top < b[1].bottom - 1 && b[1].top < a[1].bottom - 1).map((b) => a[0] + '/' + b[0])) })).length)
  T(N + '이름표가 그림 칸 밖으로 안 잘림 · 저장 단추 파랑', await f.evaluate(() => { const b = document.querySelector('.ov-scroll').getBoundingClientRect(); return [...document.querySelectorAll('.ov-lb')].every((e) => { const r = e.getBoundingClientRect(); return r.bottom <= b.bottom && r.top >= b.top }) && getComputedStyle(document.querySelector('[data-ov=save]')).backgroundColor === 'rgb(43, 76, 126)' }))
  await cl('sE02'); T(N + '사람 없이 책상을 누르면 안내만', (await s.text('.ov-bar')).includes('먼저 옮길 직원') && !(await s.count('.ov-lb.sel')))
  await cl('lu1'); await f.locator('.ov').first().screenshot({ path: `${OUT}/seat_pick_${width}.png` }); await cl('sE02')           // 빈 책상으로
  await cl('lu3'); await cl('lu8')                               // 서로 바꾸기
  await cl('lu4'); await cl('unseat')                            // 비우기
  await cl('ru10'); await cl('sE05')                             // 미배정 앉히기
  await cl('lu9'); await cl('hair')                              // 머리 모양
  await cl('lu9')                                                // 다시 누르면 고르기 취소
  T(N + '저장 전에는 서버에 안 보냄 · 미배정 = 비운 사람', !s.saves.length && (await s.count('.ov-row')) === 1 && (await s.text('.ov-row')).includes(NAME[4]))
  await f.locator('.ov').first().screenshot({ path: `${OUT}/seat_edit_${width}.png` })
  await cl('save'); await f.waitForSelector('.ov-bar', { state: 'detached' })
  const seats = s.saves[0].layout.seats
  T(N + '저장 값: 옮김·바꿈·비움·앉힘·머리 모양', who('S02').userId === null && who('E02').userId === 'u1' && who('E02').avatar === 'b' && who('S02').avatar === 'a' && who('S04').userId === 'u8' && who('S09').userId === 'u3' && who('S05').userId === null && who('E05').userId === 'u10' && who('S10').avatar === 'b' && seats.length === layout.seats.length, seats.map((x) => [x.seatId, x.userId, x.avatar].join()))
  T(N + '책상·방은 그대로', JSON.stringify({ ...s.saves[0].layout, seats: seats.map((x) => ({ ...x, userId: 0, avatar: 0 })) }) === JSON.stringify({ ...layout, seats: layout.seats.map((x) => ({ ...x, userId: 0, avatar: 0 })) }) && Object.keys(s.saves[0]).join() === 'layout')
  T(N + '저장 뒤 보통 화면', (await s.count('.ov-lb.edit')) === 0 && (await s.count('.ov-lb')) === 10 && (await s.count('[data-ov=me]')) === 1)
  await cl('arrange'); await f.waitForSelector('.ov-bar'); await cl('lu0'); await cl('lu3'); await cl('cancel')
  T(N + '취소 = 저장 안 함', s.saves.length === 1 && !(await s.count('.ov-bar')) && s.layout.seats[0].userId === 'u0')
  T(N + '콘솔 오류 0', !s.errs.length, s.errs); await s.ctx.close()
}
{
  const s = await open({ shell: true, conflict: true }), f = s.f, cl = (k) => f.locator(`[data-ov=${k}]`).click()
  await cl('arrange'); await f.waitForSelector('.ov-bar'); await cl('lu0'); await cl('lu3'); await cl('save'); await f.waitForSelector('[data-ov=redo]')
  T('다른 사람이 먼저 저장 = 덮어쓰지 않고 알림', !s.saves.length && (await s.text('.ov-bar')).includes('먼저 저장했습니다'))
  await cl('redo'); await f.waitForSelector('[data-ov=save]'); await cl('lu0'); await cl('lu3'); await cl('save'); await f.waitForSelector('.ov-bar', { state: 'detached' })
  T('새 배치 불러온 뒤에는 저장됨', s.saves.length === 1 && s.saves[0].layout.seats[0].userId === 'u3'); await s.ctx.close()
}
{ // STAGE all 로 전 직원에게 열려도 권한 없으면 단추 없음
  const s = await open({ shell: true, perms: {}, role: 'employee', stage: 'all' })
  T('권한 없는 직원: 사무실은 보이고 「자리배치」 단추는 없음', (await s.count('.ov-lb')) === 10 && !(await s.count('[data-ov=arrange]')) && (await s.count('[data-ov=me]')) === 1); await s.ctx.close()
}
{
  const s = await open({ shell: true, folded: true })
  T('접어 둔 계정은 접힌 채 열림', (await s.count('.ov-lb')) === 0 && (await s.count('.ov-chip')) === 5 && (await s.text('[data-ov=fold]')).includes('펼치기')); await s.ctx.close()
}
{
  const s = await open({ width: 390 }), f = s.f
  T('휴대폰 390: 목록 · 그림 없음 · 팀 4', (await s.count('.ov-stage')) === 0 && (await s.count('.ov-row')) === 11 && (await s.count('.ov-h')) === 4)
  T('휴대폰 390: 가로 넘침 0', await f.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
  await s.page.screenshot({ path: OUT + '/mobile.png' })
  await f.locator('[data-ov=ru5]').click(); await f.waitForSelector('.ov-dlg input[type=date]'); await f.waitForTimeout(200)
  T('휴대폰 390: 창 넘침 0 · 출장 값 채움', await f.evaluate(() => { const d = document.querySelector('.ov-dlg'); return d.scrollWidth <= d.clientWidth && d.querySelector('input[type=date]').value === '2026-12-26' }))
  await s.page.screenshot({ path: OUT + '/mobile_dialog.png' })
  T('휴대폰 390: 콘솔 오류 0', !s.errs.length, s.errs); await s.ctx.close()
}
for (const [n, o] of [['PC 웹 · 권한 없는 직원', { width: 1440, perms: {}, role: 'employee' }], ['앱 · 권한 없는 직원', { shell: true, perms: {}, role: 'employee' }], ['휴대폰 · 권한 없는 직원', { width: 390, perms: {}, role: 'employee' }]]) {
  const s = await open(o)
  T(`${n}: 안 보임 · 스크립트 안 부름 · 오류 0`, (await s.count('.ov')) === 0 && !(await s.f.locator('text=오늘 사무실').count()) && !s.js.length && !s.errs.length, [s.js, s.errs]); await s.ctx.close()
}
for (const [n, o, shown] of [['앱', { shell: true }, true], ['PC 웹', { width: 1440 }, false], ['휴대폰', { width: 390 }, true], ['휴대폰 직원', { width: 360, perms: {}, role: 'employee' }, true], ['휴대폰 큰 화면', { width: 430, perms: {}, role: 'employee' }, true]]) {
  const s = await open({ ...o, showOn: null })
  T(`지금 config 그대로 · ${n}: ${shown ? '보임' : '안 보임 · 스크립트 안 부름'}`, shown ? (o.width ? (await s.count('.ov-row')) === 11 && await s.f.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth) && !s.errs.length : (await s.count('.ov-lb')) === 10) : !(await s.count('.ov')) && !s.js.some((u) => n === '휴대폰' ? u.includes('office-view') : true) && !s.errs.length, [s.js, s.errs]); await s.ctx.close()
}
{
  const s = await open({ width: 1440, role: 'contractor' })
  T('협력업체: 홈이 아니라 공정관리로 · 스크립트 안 부름', !s.js.length, s.js); await s.ctx.close()
}
{
  const s = await open({ shell: true, noLayout: true })
  T('배치가 없으면 목록으로', (await s.count('.ov-stage')) === 0 && (await s.count('.ov-row')) === 11 && !s.errs.length, s.errs); await s.ctx.close()
}
{ // nextChange(15:00) 1.5초 뒤 다시 읽음
  const s = await open({ shell: true, install: true }); await s.f.waitForSelector('.ov-lb'); const a = s.todayCalls
  await s.page.clock.runFor(39 * 60e3); const b = s.todayCalls
  s.staff[7].status = 'office'; s.next = '2026-12-25T00:00:00+09:00'
  await s.page.clock.runFor(63e3); await new Promise((r) => setTimeout(r, 300))
  T('회의 끝나는 시각에 저절로 다시 읽음', b === a && s.todayCalls === a + 1 && (await s.f.locator('[data-ov=lu7]').innerText()).endsWith('사무실'), [a, b, s.todayCalls]); await s.ctx.close()
}
}
if (!PART || PART === 'hours') {
{ // 근무시간 밖(offHours) — 사무실인 사람만 「근무시간 외」, 회의·외근·출장·휴가는 그대로
  const mut = (st) => { st.forEach((x) => Object.assign(x, { workFrom: '09:00', workTo: '18:00', offHours: true })); Object.assign(st[1], { workFrom: '10:00', workTo: '14:00' }); Object.assign(st[0], { offHours: false }) }
  for (const width of [1000, 1440]) {
    const s = await open({ width, shell: width === 1000, mut }), cls = (i) => s.f.locator(`[data-ov=lu${i}]`).getAttribute('class')
    T(`근무시간 외 ${width}: 흐린 이름표 · 다른 상태는 그대로`, (await s.f.locator('[data-ov=lu1]').innerText()).endsWith('근무시간 외') && (await cls(1)).includes(' off') && !(await cls(0)).includes(' off') && !(await cls(3)).includes(' off') && !(await cls(7)).includes(' off'), await s.f.locator('.ov-lb').allInnerTexts())
    T(`근무시간 외 ${width}: 인원 칩`, (await s.f.locator('.ov-chip').allInnerTexts()).join(' ') === '사무실 1 회의 중 2 외근 1 출장 1 휴가 2 근무시간 외 4', await s.f.locator('.ov-chip').allInnerTexts())
    T(`근무시간 외 ${width}: 이름표가 안 가림`, !(await overlaps(s.f, '.ov')).length, await overlaps(s.f, '.ov'))
    await s.f.locator('.ov').first().screenshot({ path: OUT + `/off_${width}.png` })
    await s.f.locator('[data-ov=lu1]').click()
    T(`근무시간 외 ${width}: 상태 창에 근무시간`, /근무시간 외[\s\S]*근무시간 10:00~14:00/.test(await s.text('.ov-now')) && !s.errs.length, [await s.text('.ov-now'), s.errs]); await s.ctx.close()
  }
  const s = await open({ width: 390, mut }), r = s.f.locator('[data-ov=ru1]')
  T('근무시간 외 휴대폰 목록', (await r.innerText()).includes('근무시간 10:00~14:00') && (await r.getAttribute('class')).includes('off') && !s.errs.length, [await r.innerText(), s.errs]); await s.ctx.close()
}
{ // 직원관리 「근무시간」 칸
  const s = await open({ width: 1440, role: 'admin', perms: { staff: true }, path: '/admin-staff.html' }), f = s.f
  await f.waitForSelector('text=10:00~16:00')
  T('직원관리: 목록에 근무시간', (await f.locator('td', { hasText: '09:00~18:00' }).count()) >= 9 && !s.errs.length, s.errs)
  await f.locator('tr', { hasText: '10:00~16:00' }).locator('button', { hasText: '수정' }).first().click()
  const a = f.getByLabel('근무 시작'), b = f.getByLabel('근무 끝'), sv = f.locator('.mbox button', { hasText: /저장|수정/ }).last()
  T('직원관리: 창에 지금 값', (await a.inputValue()) === '10:00' && (await b.inputValue()) === '16:00')
  await f.locator('.mbox').first().screenshot({ path: OUT + '/staff_hours.png' })
  await b.fill('09:00'); await sv.click(); await f.waitForTimeout(200)
  T('직원관리: 거꾸로 된 시간은 저장 안 함', !s.saves.length && (await f.locator('.mbox').first().innerText()).includes('끝이 시작보다 늦어야'), s.saves)
  await b.fill('17:00'); await sv.click(); await f.waitForTimeout(500)
  T('직원관리: users 에는 안 보내고 따로 저장', s.saves.length === 2 && !('work_start' in s.saves[0][1]) && JSON.stringify(s.saves[1]) === JSON.stringify(['users_set_work_hours', { p_user: 'u1', p_start: '10:00', p_end: '17:00' }]), s.saves)
  await s.ctx.close()
}
}
console.log(`\nPASS ${pass} · FAIL ${fail}`)
await br.close(); srv.close(); process.exit(fail ? 1 : 0)
