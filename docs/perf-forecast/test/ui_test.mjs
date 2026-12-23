// 수금관리 「예상 수금 전체 보기 · 외주계약 바로 입력」 시험(가짜 서버 · 가짜 데이터 — 실제 로그인·DB 없음, 시계 2026-12-23 고정)
//   node docs/perf-forecast/test/ui_test.mjs <node_modules 폴더(react·react-dom·@babel/standalone·supabase-js·xlsx)> <사진 폴더> [비교할 이전 admin-perf.html]
//   W=390 처럼 폭을 골라 나눠 돌릴 수 있음
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { execSync } from 'node:child_process'
let pw; try { pw = createRequire(import.meta.url)('playwright') } catch { pw = createRequire(execSync('npm root -g').toString().trim() + '/')('playwright') }
const [NM, OUT, OLD] = process.argv.slice(2), ROOT = new URL('../../../', import.meta.url).pathname
const XLSX = createRequire(NM + '/')('xlsx'), Babel = createRequire(NM + '/')('@babel/standalone')
let pass = 0, fail = 0
const T = (name, good, got = '') => { good ? pass++ : fail++; console.log(`| ${name} | ${good ? 'PASS' : 'FAIL ' + JSON.stringify(got)} |`) }
const html = readFileSync(ROOT + 'admin-perf.html', 'utf8')
const src = (h) => /<script type="text\/babel">([\s\S]*?)<\/script>/.exec(h)[1]
try { Babel.transform(src(html), { presets: ['react', 'env'] }); T('Babel(react+env) 변환', true) } catch (e) { T('Babel 변환', false, String(e)) }

// ── 카드 숫자: 이전 forecastMonth 와 새 forecastMonth 비교(무작위 2,000벌) ──
if (OLD) {
  const old = src(readFileSync(OLD, 'utf8')), now = src(html)
  const cut = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b))
  const f0 = new Function(cut(old, 'function forecastMonth', '// 「확인 필요」 —') + ';return forecastMonth')()
  const [f1, all] = new Function(cut(now, 'function forecastItems', '// 예상 수금 금액 = ') + ';return [forecastMonth,forecastAll]')()
  let bad = 0, badSum = 0, badOut = 0, seed = 7; const R = (n) => (seed = (seed * 48271) % 2147483647) % n
  for (let k = 0; k < 2000; k++) {
    const list = Array.from({ length: 12 }, (_, i) => { const st = ['진행중', '완료', '중지', '계약취소'][R(4)], c = R(4) ? R(90) * 1e5 : 0
      return { p: { id: 'p' + i, status: st, end_date: R(4) ? `2026-${String(10 + R(3)).padStart(2, '0')}-1${R(9)}` : null }, contract: c, unpaid: c - R(60) * 1e5, expOut: 9, outLeft: R(3) ? R(9999999) - 2e6 : 0, noDue: st === '계약취소' } })
    const L = { list, rows: new Map(list.map((r) => [r.p.id, r])) }
    const ex = Array.from({ length: R(8) }, (_, i) => ({ id: i, project_id: 'p' + R(13), amount: (1 + R(50)) * 1e5, is_done: !R(4), expected_date: `2026-${String(10 + R(3))}-0${1 + R(9)}` }))
    for (const ym of ['2026-10', '2026-11', '2026-12']) if (JSON.stringify(f0(L, ex, ym)) !== JSON.stringify((({ manual, auto, total }) => ({ manual, auto, total }))(f1(L, ex, ym)))) bad++
    const a = all(L, ex, '2026-11'), due = list.filter((r) => !r.noDue && r.contract > 0 && r.unpaid > 0).reduce((s, r) => s + r.unpaid, 0)
    if (a.total + a.groups[4].sum - a.over.sum !== due) badSum++
    // 외주비는 프로젝트마다 정확히 한 번만 빠짐
    const owe = list.filter((r) => !r.noDue && r.contract > 0 && r.unpaid > 0).reduce((s, r) => s + Math.max(0, r.outLeft), 0)
    if (a.out + a.groups[4].out !== owe) badOut++
  }
  T('카드 forecastMonth 이전 = 새(6,000회)', bad === 0, bad)
  T('전체 + 중지 − 초과 입력 = 받을 돈(2,000회)', badSum === 0, badSum)
  T('뺀 외주비 합계 = 프로젝트별 지급할 외주비(2,000회)', badOut === 0, badOut)
}

// ── 가짜 데이터 ──
const LONG = '○○천 재해예방 정비사업 실시설계용역 및 소규모환경영향평가 · 재해영향성검토 · 도시관리계획 결정(변경) 용역(전차분 포함)'
const mk = (id, name, status, end, amount, x = {}) => ({ p: { id, name, client: x.client || '시험시청', pm_id: 'u1', status, end_date: end, start_date: '2026-01-02', category: '관급', mgmt_no: '26-' + id.slice(1), work_type: null },
  c: x.noCt ? null : { id: 'c' + id, project_id: id, amount, prior_collected: x.prior || 0, expected_outsource: x.eo || 0, prior_outsource: x.po || 0, memo: '메모유지', start_date: '2026-01-02' }, out: x.out })
const D = [
  mk('p201', '완료 종료일 없음', '완료', null, 10e6),
  mk('p202', '지난 종료일', '진행중', '2026-09-30', 20e6),
  mk('p203', '이번 달 종료', '진행중', '2026-12-31', 30e6, { eo: 28e6, out: 5e6, po: 3e6 }),
  mk('p204', LONG, '진행중', '2027-02-10', 1234567890, { client: '아주 긴 이름의 발주처 도시기반시설본부 상수도사업소', out: 5e6 }),
  mk('p205', '일부만 입력', '진행중', '2026-12-20', 50e6, { eo: 10e6 }),
  mk('p206', '지난 달 입력', '진행중', '2027-03-31', 7e6),
  mk('p207', '날짜 미정', '진행중', null, 80e6),
  mk('p208', '중지 건', '중지', '2026-12-10', 9e6),
  mk('p209', '계약취소 건', '계약취소', '2026-12-10', 99e6, { out: 1e6 }),
  mk('p210', '계약 줄 없음', '진행중', '2026-12-30', 0, { noCt: true, out: 2e6 }),
  mk('p211', '외주 초과', '진행중', '2027-02-20', 11e6, { eo: 1e6, out: 3e6 }),
  mk('p212', '계약취소 입력 있음', '계약취소', null, 77e6),
  ...Array.from({ length: 14 }, (_, i) => mk('p' + (220 + i), '이후 용역 ' + i, '진행중', `2027-0${4 + i % 5}-15`, 1e6)),
]
const expected = [
  { id: 'e1', project_id: 'p205', amount: 15e6, expected_date: '2027-01-15', is_done: false, memo: '기성' },
  { id: 'e2', project_id: 'p206', amount: 7e6, expected_date: '2026-10-05', is_done: false, memo: '' },
  { id: 'e3', project_id: 'p212', amount: 77e6, expected_date: '2026-12-15', is_done: false, memo: '' },
  { id: 'e4', project_id: 'p203', amount: 1e6, expected_date: '2026-11-15', is_done: true, memo: '' }]
const srv = createServer((q, r) => {
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = ROOT + p.slice(1)
  if (!existsSync(f) || p === '/') { r.writeHead(404); return r.end() }
  r.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html; charset=utf-8' : p.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'application/octet-stream' }); r.end(readFileSync(f))
}).listen(0)
const BASE = 'http://localhost:' + srv.address().port, REF = /https:\/\/([a-z0-9]+)\.supabase\.co/.exec(readFileSync(ROOT + 'config.js', 'utf8'))[1]
const CDN = { 'react.production.min.js': 'react/umd/', 'react-dom.production.min.js': 'react-dom/umd/', 'babel.min.js': '@babel/standalone/', 'supabase.js': '@supabase/supabase-js/dist/umd/', 'xlsx.full.min.js': 'xlsx/dist/' }
const br = await pw.chromium.launch()
async function open(width) {
  const db = { projects: D.map((d) => d.p), contracts: D.filter((d) => d.c).map((d) => ({ ...d.c })), expected_collections: expected.map((e) => ({ ...e })), collections: [], performance: [], users: [{ id: 'u1', name: '시험직원', team_id: null }],
    project_expenses: D.filter((d) => d.out).map((d) => ({ id: 'x' + d.p.id, project_id: d.p.id, expense_type: 'outsource', amount: d.out, paid_at: '2026-05-01' })) }
  const ctx = await br.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, locale: 'ko-KR', timezoneId: 'Asia/Seoul', hasTouch: width < 500, isMobile: width < 500, serviceWorkers: 'block', acceptDownloads: true })
  await ctx.addInitScript((ref) => {
    const tok = 'e30.' + btoa(JSON.stringify({ sub: 'u1', exp: 4e9 })) + '.x'
    sessionStorage.setItem('kwanbo_session', JSON.stringify({ id: 'u1', name: '시험', role: 'admin' }))
    localStorage.setItem('sb-' + ref + '-auth-token', JSON.stringify({ access_token: tok, refresh_token: 'r', expires_at: 4e9, expires_in: 1e6, token_type: 'bearer', user: { id: 'u1' } }))
  }, REF)
  const s = { writes: [], errs: [], db }
  await ctx.route((u) => u.origin !== BASE, async (rt) => {
    const q = rt.request(), u = new URL(q.url()), n = u.pathname.split('/').pop(), m = q.method(), H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    const isDb = u.host.includes('supabase.co')
    if (CDN[n] && !isDb) return rt.fulfill({ body: readFileSync(NM + '/' + CDN[n] + n), contentType: 'text/javascript', headers: H })
    if (!isDb) return rt.fulfill({ status: 200, body: '', contentType: 'text/css', headers: H })
    if (m === 'OPTIONS') return rt.fulfill({ status: 200, headers: H })
    let body = db[n] || []
    if (n === 'my_perms') body = { perf: true }
    else if (m !== 'GET' && !u.pathname.includes('/rpc/')) {
      const j = q.postDataJSON(); s.writes.push({ m, n, j, q: u.search, prefer: q.headers().prefer || '' })
      if (n === 'contracts' && m === 'POST') { if (!db.contracts.some((c) => c.project_id === j.project_id)) db.contracts.push({ id: 'new', prior_collected: 0, expected_outsource: 0, memo: '', ...j }); body = [] }
      if (n === 'contracts' && m === 'PATCH') { const id = u.searchParams.get('project_id').slice(3); body = db.contracts.filter((c) => c.project_id === id); body.forEach((c) => Object.assign(c, j)) }
      if (n === 'expected_collections' && m === 'POST') { db.expected_collections.push({ id: 'n' + s.writes.length, ...j }); body = [j] }
    }
    await rt.fulfill({ status: 200, body: JSON.stringify(body), contentType: 'application/json', headers: H }).catch(() => {})
  })
  ctx.setDefaultTimeout(8000)
  const page = await ctx.newPage(); page.on('pageerror', (e) => s.errs.push(String(e)))
  await page.clock.setFixedTime(new Date('2026-12-23T13:00:00+09:00'))
  await page.goto(BASE + '/admin-perf.html'); await page.waitForSelector('.fc-head'); await page.waitForTimeout(300)
  return Object.assign(s, { page, ctx, shot: (x) => page.screenshot({ path: `${OUT}/${x}_${width}.png` }),
    over: () => page.evaluate(() => Math.max(document.documentElement.scrollWidth - document.documentElement.clientWidth, ...[...document.querySelectorAll('.mbox')].map((b) => b.scrollWidth - b.clientWidth))),
    // 한 줄이어야 하는 칸: 줄바꿈·잘림 확인
    wraps: () => page.evaluate(() => [...document.querySelectorAll('.fa-amt,.fa-h .num,.fa-ym .num,.fc-more,.mbox .btn,.fa-mid,.nt-sub')].filter((e) => e.offsetParent && (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' || [...e.childNodes].some((c) => { if (c.nodeType !== 3) return false; const r = document.createRange(); r.selectNode(c); return r.getClientRects().length > 1 }))).map((e) => e.textContent)) })
}
const grp = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.fa-g')].map((g) => [g.dataset.g, [g.querySelector('.fa-h .badge').textContent, g.querySelector('.fa-h .num').textContent, g.querySelectorAll('.fa-row').length]])))
for (const w of (process.env.W || '1920,1500,1280,390').split(',').map(Number)) {
  const s = await open(w), p = s.page
  await s.shot('1_status')
  const heads = await p.locator('.fc-head').allInnerTexts()
  T(`${w} 카드 숫자 · 「전체 보기 ›」`, heads.length === 2 && heads.every((h) => h.includes('전체 보기 ›')) && heads[0].includes('10,000,000원') && heads[0].includes('받을 돈 30,000,000 − 외주비 20,000,000') && heads[1].includes('12,000,000원') && heads[1].includes('받을 돈 15,000,000 − 외주비 3,000,000'), heads)
  T(`${w} 현황 넘침 0`, (await s.over()) <= 0, await s.over())
  await p.locator('.fc-head').first().click(); await p.waitForSelector('.fa-box')
  const g = await grp(p)
  T(`${w} 지난 미수 3건(완료·종료일 없음, 지난 종료일, 지난 달 입력)`, g.past.join() === '3건,37,000,000원,3', g.past)
  T(`${w} 이번 달 1건 · 이후 17건`, g.now.join() === '1건,10,000,000원,1' && g.later.join() === '17건,1,271,567,890원,17', [g.now, g.later])
  T(`${w} 날짜 미정 = 미정 80 + 입력 후 남은 35(일부 입력 15/50)`, g.none.join() === '2건,108,000,000원,2', g.none)
  T(`${w} 중지 접힘 · 합계 제외 · 계약취소 없음`, g.stop.join() === '1건,9,000,000원,0' && (await p.locator('.fa-box').innerText()).includes('1,426,567,890원') && (await p.locator('.fa-box').innerText()).includes('받을 돈 1,456,567,890 − 나갈 외주비 30,000,000') && !(await p.locator('.fa-box').innerText()).includes('계약취소'), g.stop)
  const tx = await p.locator('.fa-box').innerText()
  T(`${w} 지난 개월 · 구분 표시`, ['3개월 지남', '2개월 지남', '완료 · 종료일 없음 · 자동', '예상 2027.01.15 · 입력', '입력 후 남은 미수', '2027-02 · 2건'].every((x) => tx.includes(x)), tx)
  T(`${w} 창 넘침 0 · 줄바꿈·잘림 0`, (await s.over()) <= 0 && !(await s.wraps()).length, [await s.over(), await s.wraps()])
  await s.shot('2_all')
  await p.locator('.fa-h[aria-expanded]').click(); T(`${w} 중지 펼치기`, (await grp(p)).stop[2] === 1)
  // 스크롤 → 상세(긴 이름) → 외주계약 입력 → 닫기
  const box = p.locator('.fa-box'); await box.evaluate((b) => { b.scrollTop = 160 }); const top0 = await box.evaluate((b) => b.scrollTop)
  await p.locator('.fa-row', { hasText: '재해예방' }).evaluate((b) => b.click()); await p.waitForSelector('text=나갈 돈')
  const det = p.locator('.mbox', { hasText: '나갈 돈' }), sec = p.locator('.dsec', { hasText: '나갈 돈' })
  let t = await sec.innerText()
  T(`${w} 상세: 미입력 표시 · 버튼 「외주계약 입력」 · 마이너스 없음`, /외주계약\s+미입력/.test(t) && /지급할 외주비\s+외주계약 미입력/.test(t) && t.includes('외주계약·지급 입력') && !/지급할 외주비\s+-/.test(t), t)
  T(`${w} 상세가 위에 · 넘침 0 · 줄바꿈 0`, (await s.over()) <= 0 && !(await s.wraps()).length && await det.evaluate((d) => { const r = d.getBoundingClientRect(); return d.contains(document.elementFromPoint(r.x + r.width / 2, r.y + 60)) }), [await s.over(), await s.wraps()])
  await s.shot('3_detail')
  await sec.locator('button').click(); const m = p.locator('.mbox', { hasText: '외주처가 여럿이면 합계' })
  T(`${w} 작은 창: 자동 지급액 · 두 칸`, (await m.innerText()).includes('5,000,000원') && (await m.locator('input').count()) === 2)
  await m.locator('text=저장').click(); T(`${w} 빈칸 저장 막음`, (await m.innerText()).includes('금액이나 시스템 전 지급액을 넣어 주세요') && !s.writes.length)
  await m.locator('input').first().fill('3000000'); await m.locator('input').nth(1).fill('1000000'); T(`${w} 지급액보다 작음 = 안내만`, (await m.innerText()).includes('보다 작아요') && /지급 합계\s+6,000,000원/.test(await m.innerText()) && await m.locator('.btn-p').isEnabled())
  await s.shot('4_input'); T(`${w} 작은 창 넘침 0`, (await s.over()) <= 0)
  await m.locator('.btn-p').click(); await m.waitFor({ state: 'detached' }); await p.waitForTimeout(400)
  const c4 = s.db.contracts.find((c) => c.project_id === 'p204')
  T(`${w} 저장 payload = 외주 두 칸만`, s.writes.length === 1 && s.writes[0].m === 'PATCH' && JSON.stringify(s.writes[0].j) === '{"expected_outsource":3000000,"prior_outsource":1000000}' && c4.amount === 1234567890 && c4.memo === '메모유지', s.writes)
  t = await sec.innerText(); T(`${w} 저장 뒤 바로 반영 · 버튼 「수정」 · 초과면 마이너스`, t.includes('외주계약·지급 수정') && t.includes('-3,000,000') && /시스템 전 외주 지급\s+1,000,000/.test(t) && /외주 지급\s+5,000,000/.test(t) && /순수익\(누적\)\s+-5,000,000/.test(t) && !t.includes('미입력'), t)
  // 상세에서 예상 수금 입력 → 창에 반영
  await p.locator('.dsec', { hasText: '예상 수금일' }).locator('text=+ 예상 수금').click()
  const em = p.locator('.mbox', { hasText: '예상 금액(원)' }); await em.locator('input[type=date]').fill('2026-12-28'); await em.locator('input.num').fill('4567890'); await em.locator('.btn-p').click(); await em.waitFor({ state: 'detached' }); await p.waitForTimeout(400)
  await det.locator('.mc').click(); await det.waitFor({ state: 'detached' })
  const top1 = await box.evaluate((b) => b.scrollTop), g2 = await grp(p)
  T(`${w} 닫으면 전체 창 그대로 · 스크롤 유지`, top0 > 0 && top0 === top1, [top0, top1])
  T(`${w} 고친 값 반영(이번 달 +1, 남은 미수 → 날짜 미정)`, g2.now.join() === '2건,14,567,890원,2' && g2.none.join() === '3건,1,338,000,000원,3' && (await box.innerText()).includes('1,426,567,890원'), g2)
  if (w === 1280) {
    const [dl] = await Promise.all([p.waitForEvent('download'), box.locator('text=엑셀').click()])
    const a = XLSX.utils.sheet_to_json(XLSX.readFile(await dl.path()).Sheets['예상수금전체'], { header: 1 })
    T('엑셀 머리 · 줄 수 · 금액 숫자', a[0].join() === '묶음,월,관리번호,발주처,용역명,상태,날짜,구분,받을 돈,나갈 외주비,남는 금액' && a.length === 1 + 3 + 2 + 16 + 3 + 1 && a.slice(1).every((x) => x[8] - x[9] === x[10]) && a.at(-1)[0] === '중지', [a.length, a[0], a.at(-1)])
  }
  await box.locator('.mc').click(); T(`${w} 전체 창 닫힘`, (await p.locator('.mbox').count()) === 0)
  // 카드 안 프로젝트 줄 = 상세만
  await p.locator('.fc-grid a').first().click(); T(`${w} 카드 줄 = 상세 창만`, (await det.count()) === 1 && (await p.locator('.fa-box').count()) === 0); await det.locator('.mc').click()
  // 확인 필요
  const chk = p.locator('.chk-h', { hasText: '외주계약 미입력' }); T(`${w} 확인 필요: 미입력 1건(p210) · 초과 2건(p204·p211) · 계약취소 제외`, /1건/.test(await chk.innerText()) && /2건/.test(await p.locator('.chk-h', { hasText: '외주계약보다 많음' }).innerText()), await chk.innerText())
  await chk.click(); await s.shot('5_check'); T(`${w} 확인 필요 넘침 0`, (await s.over()) <= 0)
  // 계약 줄 없는 프로젝트
  s.writes.length = 0; await p.locator('tr', { hasText: '계약 줄 없음' }).first().locator('a').click(); await sec.locator('button').click(); await m.locator('input').first().fill('2500000'); await m.locator('.btn-p').click(); await m.waitFor({ state: 'detached' }); await p.waitForTimeout(300)
  const W = s.writes, nc = s.db.contracts.find((c) => c.project_id === 'p210')
  T(`${w} 계약 줄 없음 = 빈 계약(금액 0, 있으면 안 건드림) → 외주계약만 수정`, W.length === 2 && JSON.stringify(W[0].j) === '{"project_id":"p210","amount":0}' && /ignore-duplicates/.test(W[0].prefer) && JSON.stringify(W[1].j) === '{"expected_outsource":2500000,"prior_outsource":0}' && nc.expected_outsource === 2500000, W)
  T(`${w} JS 오류 0`, !s.errs.length, s.errs)
  await s.ctx.close()
}
await br.close(); srv.close(); console.log(`\n${pass} PASS · ${fail} FAIL`); process.exit(fail ? 1 : 0)
