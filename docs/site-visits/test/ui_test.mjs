// 「홈페이지 방문자」 카드 화면 시험(가짜 서버 — 실제 로그인·DB 없음)
//   node docs/site-visits/test/ui_test.mjs <node_modules 폴더(react·react-dom·@babel/standalone·supabase-js)> <사진 폴더>
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { execSync } from 'node:child_process'
let pw; try { pw = createRequire(import.meta.url)('playwright') } catch { pw = createRequire(execSync('npm root -g').toString().trim() + '/')('playwright') }
const [NM, OUT] = process.argv.slice(2), ROOT = new URL('../../../', import.meta.url).pathname
let mutate = (s) => s
const srv = createServer((q, r) => {
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = ROOT + p.slice(1)
  if (!existsSync(f) || p === '/') { r.writeHead(404); return r.end() }
  let b = readFileSync(f); if (p === '/config.js') b = mutate(b.toString())
  r.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html; charset=utf-8' : p.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'application/octet-stream' }); r.end(b)
}).listen(0)
const BASE = 'http://localhost:' + srv.address().port
const REF = /https:\/\/([a-z0-9]+)\.supabase\.co/.exec(readFileSync(ROOT + 'config.js', 'utf8'))[1]
const CDN = { 'react.production.min.js': 'react/umd/', 'react-dom.production.min.js': 'react-dom/umd/', 'babel.min.js': '@babel/standalone/', 'supabase.js': '@supabase/supabase-js/dist/umd/' }
const day = (n) => new Date(Date.now() + 9 * 3600e3 - n * 86400e3).toISOString().slice(0, 10)
const data = (o) => ({ today: day(0), yesterday: day(1), users: { today: 7, yesterday: 31, last7: 184, month: 1512 }, games: { today: 1, yesterday: 4, last7: 22, month: 97 },
  prevMonth: { users: 1310, startDate: '2026-11-01', endDate: '2026-11-22' },
  daily: Array.from({ length: 30 }, (_, i) => ({ date: day(29 - i), users: i === 29 ? 7 : i % 7 === 5 ? 0 : 18 + (i * 13) % 37 })),
  sources: [['naver', 412], ['google', 388], ['direct', 240], ['ai', 57], ['etc', 31]].map(([key, sessions]) => ({ key, sessions })),
  pages: [['/', 1204], ['/service-permit.html', 655], ['/games/drone-survey.html', 210], ['/service-geotech.html', 96], ['/a-very-long-unknown-path/that-is-not-in-page-names/index-of-something.html', 12]].map(([path, views]) => ({ path, views })), note: null, ...o })
const ok = (d, o) => ({ status: 200, body: { configured: true, fetchedAt: new Date().toISOString(), stale: false, error: null, data: d, ...o } })
const usage = { db_bytes: 210e6, storage: [{ bucket: 'contract-pdfs', files: 12, bytes: 9e6 }], users_login: 12, top_tables: [{ name: 't1', bytes: 5e6 }], backup_last_ok: { ran_at: new Date().toISOString(), size_bytes: 3e7 }, checked_at: new Date().toISOString() }

let pass = 0, fail = 0
const T = (name, good, got = '') => { good ? pass++ : fail++; console.log(`| ${name} | ${good ? 'PASS' : 'FAIL ' + JSON.stringify(got)} |`) }
const br = await pw.chromium.launch()
async function open(width, reply, { cfg, usageFail } = {}) {
  mutate = cfg || ((s) => s)
  const ctx = await br.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: 2, locale: 'ko-KR', timezoneId: 'Asia/Seoul', hasTouch: width < 500, serviceWorkers: 'block' })
  await ctx.addInitScript((ref) => {
    const tok = 'e30.' + btoa(JSON.stringify({ sub: 'u1', exp: 4e9 })) + '.x', u = { id: 'u1', name: '시험', role: 'admin' }
    sessionStorage.setItem('kwanbo_session', JSON.stringify(u))
    localStorage.setItem('sb-' + ref + '-auth-token', JSON.stringify({ access_token: tok, refresh_token: 'r', expires_at: 4e9, expires_in: 1e6, token_type: 'bearer', user: { id: 'u1' } }))
  }, REF)
  const s = { calls: [], errs: [], reply }
  await ctx.route((u) => u.origin !== BASE, async (rt) => {
    const u = rt.request().url(), n = u.split('/').pop().split('?')[0], H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    if (CDN[n] && !u.includes('supabase.co')) return rt.fulfill({ body: readFileSync(NM + '/' + CDN[n] + n), contentType: 'text/javascript', headers: H })
    if (!u.includes('supabase.co')) return rt.fulfill({ status: 200, body: '', contentType: 'text/css', headers: H })
    if (rt.request().method() === 'OPTIONS') return rt.fulfill({ status: 200, headers: H })
    let r = { status: 200, body: [] }
    if (n === 'site-visits') { s.calls.push(rt.request().postDataJSON()); r = await s.reply(s.calls.length) }
    else if (n === 'system_usage') r = usageFail ? { status: 500, body: { message: 'x' } } : { status: 200, body: usage }
    else if (n === 'my_perms') r = { status: 200, body: { system: true } }
    await rt.fulfill({ status: r.status, body: JSON.stringify(r.body), contentType: 'application/json', headers: H }).catch(() => {})
  })
  ctx.setDefaultTimeout(8000)
  const page = await ctx.newPage(); page.on('pageerror', (e) => s.errs.push(String(e)))
  await page.goto(BASE + '/admin-system.html'); await page.waitForSelector('.page .bk, .page .al-e')
  await page.waitForTimeout(500)
  return Object.assign(s, { page, ctx, text: () => page.locator('.page').innerText(), shot: (n) => page.screenshot({ path: `${OUT}/${n}_${width}.png`, fullPage: true }),
    over: () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth) })
}
console.log('| 시나리오 | 결과 |\n|---|---|')
for (const w of [1280, 390]) {
  const base = async (s, n) => { const t = await s.text(); await s.shot(n); T(`${w} ${n}: 백업·사용량 그대로`, /정상/.test(t) && /데이터베이스/.test(t), t); T(`${w} ${n}: 가로 넘침 0 · JS 오류 0`, (await s.over()) <= 0 && !s.errs.length, [await s.over(), s.errs]); return t }
  let go; let s = await open(w, () => new Promise((r) => { go = r }))
  let t = await base(s, 'loading'); T(`${w} 불러오는 중 문구`, t.includes('방문자 숫자를 불러오는 중'), t); go(ok(data())); await s.ctx.close()
  s = await open(w, () => ({ status: 200, body: { configured: false, fetchedAt: null, stale: false, error: null, data: null } }))
  t = await base(s, 'unset'); T(`${w} 설정 전 문구`, t.includes('GA4 연결 설정이 아직 없어요'), t); await s.ctx.close()
  s = await open(w, () => ok(data(), { stale: true, error: 'GA4에 연결하지 못했어요.', fetchedAt: new Date(Date.now() - 2 * 3600e3).toISOString() }))
  t = await base(s, 'failed'); T(`${w} 실패: 안내 + 마지막 값`, t.includes('GA4에 연결하지 못했어요. 아래는 마지막으로') && t.includes('1,512'), t); await s.ctx.close()
  s = await open(w, () => ok(data()))
  t = await base(s, 'normal')
  T(`${w} 정상: 숫자 · 증감 · 체험하기`, ['1,512', '▲ 15%', '그중 체험하기 97명', '오늘 (집계 중)'].every((x) => t.includes(x)), t)
  T(`${w} 정상: 이름 바꾸기 · 모르는 경로 그대로`, t.includes('개발행위허가') && t.includes('/a-very-long-unknown-path') && t.includes('412회 · 37%'), t)
  T(`${w} 숫자 칸 ${w < 500 ? 2 : 4}열`, (await s.page.evaluate(() => getComputedStyle(document.querySelector('.vs-nums')).gridTemplateColumns.split(' ').length)) === (w < 500 ? 2 : 4))
  T(`${w} 카드 자리 = 사용량 아래`, await s.page.evaluate(() => document.querySelector('.vs-nums').getBoundingClientRect().top > document.querySelector('.ug').getBoundingClientRect().bottom))
  T(`${w} 그래프 폭 = 칸 폭(오늘 막대 안 잘림)`, await s.page.evaluate(() => { const v = document.querySelector('.vs-chart svg'); return +v.getAttribute('width') === v.parentNode.clientWidth }))
  const bar = s.page.locator('.vs-chart svg g rect').last(); w < 500 ? await bar.tap() : await bar.hover()
  T(`${w} 툴팁(날짜 · 인원 · 집계 중)`, /7명 \(집계 중\)/.test(await s.page.locator('.vs-tip').innerText())); T(`${w} 툴팁 때도 넘침 0`, (await s.over()) <= 0)
  await s.shot('tooltip')
  await s.page.click('text=새로 보기'); await s.page.waitForTimeout(400)
  T(`${w} 새로 보기 = force`, JSON.stringify(s.calls) === '[{},{"force":true}]', s.calls)
  s.reply = () => ({ status: 500, body: { error: 'x' } }); await s.page.click('text=새로 보기'); await s.page.waitForTimeout(400); t = await s.text()
  T(`${w} 함수 500 → 보이던 숫자 유지 + 안내, 백업 그대로`, t.includes('불러오지 못했어요') && t.includes('1,512') && t.includes('정상'), t); await s.ctx.close()
}
let s = await open(1280, () => ({ status: 403, body: { error: 'x' } })); let t = await s.text(); T('403 · 값 없음 → 안내만, 백업·사용량 그대로', t.includes('불러오지 못했어요') && t.includes('데이터베이스'), t); await s.ctx.close()
s = await open(1280, () => ok(data()), { usageFail: true }); t = await s.text(); T('사용량 실패해도 방문자는 보임', t.includes('1,512') && t.includes('정보를 불러오지 못했어요'), t); await s.ctx.close()
for (const u of [0, null]) { s = await open(1280, () => ok(data({ prevMonth: { users: u, startDate: '2026-11-01', endDate: '2026-11-22' } }))); t = await s.text(); T(`지난달 ${u} → 증감 없음`, !t.includes('대비'), t); await s.ctx.close() }
s = await open(1280, () => ok(data({ games: { today: null, yesterday: null, last7: null, month: null }, daily: null, sources: null, pages: null, note: '일부 숫자를 받지 못했어요.' }))); t = await s.text(); T('받지 못한 값 = — / 안내', t.includes('그중 체험하기 —') && (t.match(/이 숫자는 받지 못했어요/g) || []).length === 3, t); await s.ctx.close()
s = await open(1280, () => ok(data({ daily: data().daily.map((d) => ({ ...d, users: 0 })), sources: data().sources.map((x) => ({ ...x, sessions: 0 })), pages: [] }))); t = await s.text(); T('전부 0건 → 오류 없이 표시', t.includes('최근 30일 방문이 없어요') && !s.errs.length, t); await s.ctx.close()
s = await open(1280, () => ok(data({ today: day(1), yesterday: day(2) }), { stale: true, error: 'x.' })); t = await s.text(); T('어제 받아 둔 숫자 → 「오늘」 대신 날짜', !t.includes('오늘 (집계 중)'), t); await s.ctx.close()
s = await open(1280, () => ok(data()), { cfg: (c) => c.replace(/(VISITS: \{\s+ENABLED:\s+)true/, '$1false') }); t = await s.text(); T('ENABLED=false → 카드 없음 · 호출 0', !t.includes('홈페이지 방문자\n') && !s.calls.length && t.includes('데이터베이스'), [s.calls, t]); await s.shot('disabled'); await s.ctx.close()
console.log(`\nPASS ${pass} · FAIL ${fail}`); await br.close(); srv.close(); process.exit(fail ? 1 : 0)
