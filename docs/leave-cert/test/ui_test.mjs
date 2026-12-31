// 연차 사용 확인서 화면·PDF 시험(가짜 서버 · 가짜 이름 · 가짜 직인 — 실제 로그인·DB 없음). 권한·자격 규칙 시험은 db/04_test.sql
//   node docs/leave-cert/test/ui_test.mjs <node_modules(react·react-dom·@babel/standalone·@supabase/supabase-js·pdf-lib·@pdf-lib/fontkit)> <결과 폴더> <묶음: 1500|1024|390|etc> — 묶음은 동시에 돌려도 됨
//   (파일 이름 한글 확인은 LANG=C.UTF-8 필요. 굵은 글씨는 윤곽선이라 pdftotext 에 안 나옴 → 합계는 layout 결과로 확인)
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { execSync } from 'node:child_process'
const pw = createRequire(execSync('npm root -g').toString().trim() + '/')('playwright')
const [NM, OUT, PART] = process.argv.slice(2), ROOT = new URL('../../../', import.meta.url).pathname
let pass = 0, fail = 0
const T = (n, good, got = '') => { good ? pass++ : fail++; console.log(`| ${n} | ${good ? 'PASS' : 'FAIL ' + JSON.stringify(got)} |`) }
const srv = createServer((q, r) => {
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = ROOT + p.slice(1)
  if (!existsSync(f) || p === '/') { r.writeHead(404); return r.end() }
  r.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html; charset=utf-8' : p.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'application/octet-stream' }); r.end(readFileSync(f))
}).listen(0)
const BASE = 'http://localhost:' + srv.address().port, cfg = readFileSync(ROOT + 'config.js', 'utf8'), REF = /https:\/\/([a-z0-9]+)\.supabase\.co/.exec(cfg)[1], PRE = /SESSION_PREFIX:\s*'([^']+)'/.exec(cfg)[1]
const CDN = { 'react.production.min.js': 'react/umd/', 'react-dom.production.min.js': 'react-dom/umd/', 'babel.min.js': '@babel/standalone/', 'supabase.js': '@supabase/supabase-js/dist/umd/', 'pdf-lib.min.js': 'pdf-lib/dist/', 'fontkit.umd.min.js': '@pdf-lib/fontkit/dist/' }
const kd = (o) => new Date(Date.now() + 324e5 + o * 864e5).toISOString().slice(0, 10), Y = 2026
const L = (i, u, s, e, days, reason, x) => ({ id: 'l' + i, user_id: u, type: '연차', start_date: s, end_date: e, days, reason, status: 'approved', start_time: null, end_time: null, created_at: s + 'T00:12:00Z', is_retroactive: false, ...x })
const LONG = '이사 준비와 관공서 서류 발급 및 자녀 학교 상담이 같은 날 겹쳐 하루 종일 자리를 비워야 해서 신청합니다'
const leaves = [L(1, 'u1', '2026-11-12', '2026-11-13', 2, '가족 행사 참석'), L(2, 'u1', '2026-09-11', '2026-09-11', 0.5, '', { start_time: '14:00', end_time: '18:00' }), L(3, 'u1', '2026-02-06', '2026-02-06', 1, '개인 사유'),
  L(4, 'u1', kd(0), kd(0), 1, '오늘'), L(5, 'u1', '2026-08-03', '2026-08-03', 1, '대기', { status: 'pending' }), L(6, 'u1', '2026-07-03', '2026-07-03', 1, LONG), L(7, 'u2', '2026-05-04', '2026-05-04', 1, '병원 진료')]
for (let i = 0; i < 24; i++) leaves.push(L(20 + i, 'u3', `2026-${String(1 + (i >> 1)).padStart(2, '0')}-${i % 2 ? '20' : '06'}`, `2026-${String(1 + (i >> 1)).padStart(2, '0')}-${i % 2 ? '20' : '06'}`, 1, i % 5 ? '개인 사유' : LONG))
for (let i = 0; i < 3; i++) leaves.push(L(60 + i, 'u4', `2026-0${i + 3}-10`, `2026-0${i + 3}-10`, 1, '개인 사유'))
const users = [['u0', '가나회사', 'admin', '-'], ['u1', '홍길동', 'employee', '대리'], ['u2', '김관리', 'employee', '과장'], ['u3', '박많음', 'employee', '사원'], ['u4', '이팀장', 'manager', '이사']].map(([id, name, role, position]) => ({ id, name, role, position, team_id: 't1', total_days: 15, hire_date: '2021-03-02', join_date: '2021-03-02', leave_date: null, leave_eligible: true }))
const nolog = new Set(['l3'])
const item = (l) => ({ id: l.id, type: l.type, start: l.start_date, end: l.end_date, from: l.start_time, to: l.end_time, days: l.days, reason: l.reason || null, retro: l.is_retroactive, applied_at: l.created_at,
  first: nolog.has(l.id) || l.id === 'l2' || l.user_id === 'u4' ? null : { name: '이팀장', position: '이사', role: 'manager', at: l.start_date + 'T01:40:00Z' }, final: nolog.has(l.id) ? null : { name: '가나회사', position: '-', role: 'admin', at: l.start_date + 'T05:03:00Z' } })
const br = await pw.chromium.launch()
let seal = null
{ const p = await br.newPage(); await p.setContent('<div style="width:300px;height:300px;border:12px solid #c22;color:#c22;font:bold 70px sans-serif;display:flex;align-items:center;justify-content:center;box-sizing:border-box;background:#fff">시험</div>'); seal = await p.locator('div').screenshot(); await p.close() }
async function open({ hash, width = 1360, me = 'u1', perms = {}, noSeal = false, err = null }) {
  const u = users.find((x) => x.id === me), s = { certs: [], rpc: [], errs: [], writes: 0 }, mobile = width < 500
  const ctx = await br.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: 2, locale: 'ko-KR', timezoneId: 'Asia/Seoul', hasTouch: mobile, isMobile: mobile, serviceWorkers: 'block', acceptDownloads: true })
  await ctx.addInitScript(([ref, pre, u]) => {
    const tok = 'e30.' + btoa(JSON.stringify({ sub: u.id, exp: 4e9 })) + '.x'
    sessionStorage.setItem(pre + '_session', JSON.stringify({ id: u.id, name: u.name, role: u.role, team_id: 't1' })); localStorage.setItem(pre + '_pwa_banner_off', '1')
    localStorage.setItem('sb-' + ref + '-auth-token', JSON.stringify({ access_token: tok, refresh_token: 'r', expires_at: 4e9, expires_in: 1e6, token_type: 'bearer', user: { id: u.id } }))
  }, [REF, PRE, u])
  await ctx.route((x) => x.origin !== BASE, async (rt) => {
    const q = rt.request(), url = new URL(q.url()), n = url.pathname.split('/').pop(), m = q.method()
    const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    if (CDN[n]) return rt.fulfill({ body: readFileSync(NM + '/' + CDN[n] + n), contentType: 'text/javascript', headers: H })
    if (!url.host.includes('supabase.co')) return rt.fulfill({ status: 200, body: '', contentType: 'text/css', headers: H })
    if (m === 'OPTIONS') return rt.fulfill({ status: 200, headers: H })
    if (url.pathname.includes('/object/sign/') && m === 'GET') return rt.fulfill({ body: seal, contentType: 'image/png', headers: H })
    let body = [], status = 200
    if (url.pathname.includes('/object/sign/')) body = { signedURL: '/object/sign/seals/x/seal.png?token=t' }
    if (n === 'my_perms') body = perms
    if (n === 'users') body = users
    if (n === 'get_my_profile') body = [u]
    if (n === 'teams') body = [{ id: 't1', name: '설계팀', manager_id: 'u4' }]
    if (n === 'leave_requests') { if (m !== 'GET') s.writes++; body = me === 'u1' ? leaves.filter((l) => l.user_id === 'u1' || l.user_id === 'u2') : leaves }
    if (n === 'leave_cert_seal_path') body = noSeal ? null : 'x/seal.png'
    if (n === 'leave_certs') body = s.certs.filter((c) => 'eq.' + c.user_id === url.searchParams.get('user_id')).reverse()
    if (n === 'leave_cert_issue') {
      const j = q.postDataJSON(); s.rpc.push(j)
      if (err) { status = 400; body = err } else {
        const ls = j.p_kind === 'single' ? leaves.filter((l) => l.id === j.p_leave) : leaves.filter((l) => l.user_id === j.p_user && l.status === 'approved' && l.end_date < kd(0) && +l.start_date.slice(0, 4) === j.p_year).sort((a, b) => a.start_date.localeCompare(b.start_date))
        const who = users.find((x) => x.id === ls[0].user_id), seq = s.certs.length + 1
        body = { id: 'c' + seq, cert_no: `연차-2027-${String(seq).padStart(3, '0')}`, kind: j.p_kind, user_id: who.id, use_year: Y, issued_on: '2027-01-04', issued_at: '2027-01-04T01:00:00Z', issued_by: me, issued_by_name: u.name, content: { person: { name: who.name, position: who.position, team: '설계팀', hired: who.hire_date }, items: ls.map(item), days: ls.reduce((a, l) => a + l.days, 0) } }
        s.certs.push(body)
      }
    }
    if ((q.headers().accept || '').includes('vnd.pgrst.object') && status === 200) body = Array.isArray(body) ? body[0] || null : body
    await rt.fulfill({ status, body: JSON.stringify(body), contentType: 'application/json', headers: H }).catch(() => {})
  })
  ctx.setDefaultTimeout(15000)
  const page = await ctx.newPage(); s.page = page; s.ctx = ctx
  page.on('pageerror', (e) => s.errs.push(String(e)))
  page.on('dialog', (d) => { s.errs.push('dialog ' + d.message()); d.dismiss() })
  page.on('console', (m) => { if (m.type() === 'error' && !/WebSocket|manifest|Failed to load resource/i.test(m.text())) s.errs.push(m.text()) })
  await page.goto(BASE + '/leave.html' + hash)
  return s
}
const noX = (p) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
const dl = async (p, loc) => { const [d] = await Promise.all([p.waitForEvent('download'), loc.click()]); return d }
const txt = (f) => execSync(`pdftotext -layout "${f}" -`).toString()
const pages = (f) => +/Pages:\s+(\d+)/.exec(execSync(`pdfinfo "${f}"`))[1]
const btns = (p, t) => p.locator('button', { hasText: new RegExp('^' + t + '$') })

const sums = (p, row) => p.evaluate((r) => LeaveCert.layout(r, (t, z) => t.length * z * 0.5, LeaveCert.config()).flat().filter((x) => x.bold).map((x) => x.text), row)
for (const width of [1500, 1024, 390].filter((w) => String(w) === PART)) {
  const s = await open({ hash: '#history', width }), p = s.page
  await btns(p, '확인서').first().waitFor()
  T(`${width} 신청 내역: 승인 + 지난 4건만 「확인서」(오늘·대기 제외)`, (await btns(p, '확인서').count()) === 4, await btns(p, '확인서').count())
  T(`${width} PDF 도구는 누르기 전 안 받음`, await p.evaluate(() => !window.PDFLib))
  const d = await dl(p, btns(p, '확인서').first())
  T(`${width} 한 번 눌러 PDF · 파일 이름`, d.suggestedFilename() === '연차사용확인서_홍길동_20261112.pdf', d.suggestedFilename())
  await p.waitForSelector('text=연차-2027-001 확인서를 내려받았습니다.')
  await btns(p, '발급 기록 보기').click(); await btns(p, '다시 받기').first().waitFor()
  const a = await dl(p, btns(p, '다시 받기').first()); T(`${width} 발급 기록에서 다시 받기 = 새 번호 없음`, s.rpc.length === 1 && a.suggestedFilename() === d.suggestedFilename())
  await p.waitForSelector('text=연차-2027-001 확인서를'); T(`${width} 가로 넘침 0`, await noX(p)); await p.screenshot({ path: `${OUT}/history_${width}.png` })
  if (width === 1500) {
    const f = OUT + '/single.pdf'; await d.saveAs(f); const t = txt(f)
    T('한 건 PDF: 1쪽 · 내용', pages(f) === 1 && ['연차-2027-001', '홍길동', '2026. 11. 12.(목) ~ 2026. 11. 13.(금)', '가족 행사 참석', '이팀장 이사', '2026. 11. 12. 10:40', '1차 승인', '관리부', '2027. 01. 04.'].every((x) => t.includes(x)) && !/입사일|2021|관리자 계정/.test(t), t)
    const y = await dl(p, btns(p, '한 해 모아서 발급')); await y.saveAs(OUT + '/year.pdf'); const yt = txt(OUT + '/year.pdf'), ys = await sums(p, s.certs[1])
    T('모음 PDF: 합계 4.5일 · 4건 · 기재 없음 · 전산 결재기록 없음 · 오늘 건 빠짐', pages(OUT + '/year.pdf') === 1 && ['4.5일', '4건'].every((x) => ys.includes(x)) && yt.includes('기재 없음') && yt.includes('전산 결재기록 없음') && yt.includes('해당 없음') && yt.includes('관리부') && !/입사일|관리자 계정/.test(yt) && !yt.includes('오늘'), yt)
    const n = await dl(p, btns(p, '확인서').last()); await n.saveAs(OUT + '/nolog.pdf'); const nt = txt(OUT + '/nolog.pdf')
    T('결재기록 없는 건: 이름 지어내지 않음', nt.includes('전산 결재기록 없음') && !nt.includes('관리부') && !nt.includes('이팀장'), nt)
  }
  T(`${width} 연차 기록에 쓰기 0 · 콘솔 오류 0`, !s.writes && !s.errs.length, s.errs); await s.ctx.close()
  const m = await open({ hash: '#admin_certs', width, me: 'u2', perms: { leave_cert: true } }), q = m.page
  await q.locator('#cert-user option').nth(1).waitFor({ state: 'attached' })
  T(`${width} 관리팀: 쓴 연차가 있는 직원만 목록`, (await q.locator('#cert-user option').count()) === 5, await q.locator('#cert-user option').allInnerTexts())
  await q.locator('#cert-user').selectOption('u3')
  T(`${width} 관리팀: 그 직원 24건`, (await btns(q, '확인서').count()) === 24, await btns(q, '확인서').count())
  const yy = await dl(q, btns(q, '한 해 모아서 발급')); await yy.saveAs(`${OUT}/long_${width}.pdf`)
  T(`${width} 24건 모음 PDF: 2쪽 이상 · 쪽 번호`, pages(`${OUT}/long_${width}.pdf`) >= 2 && /1\s*\/\s*3/.test(txt(`${OUT}/long_${width}.pdf`)) && (await sums(q, m.certs[0])).includes('24건'), pages(`${OUT}/long_${width}.pdf`))
  T(`${width} 관리팀 대상 = 고른 직원`, m.rpc[0].p_user === 'u3' && m.rpc[0].p_year === Y, m.rpc)
  await q.waitForSelector('text=내려받았습니다')
  if (width === 1500) {   // 팀장 = 1차 승인 줄·칸 없음
    await q.locator('#cert-user').selectOption('u4')
    const l1 = await dl(q, btns(q, '확인서').first()); await l1.saveAs(OUT + '/lead_single.pdf'); const l1r = await sums(q, m.certs.at(-1)), l1t = txt(OUT + '/lead_single.pdf')
    T('팀장 한 건: 1차 승인 줄 없음 · 최종 승인 관리부', !/1차 승인|해당 없음/.test(l1t) && /최종 승인\s+관리부/.test(l1t), l1t)
    const l2 = await dl(q, btns(q, '한 해 모아서 발급')); await l2.saveAs(OUT + '/lead_year.pdf'); const l2r = await sums(q, m.certs.at(-1)), l2t = txt(OUT + '/lead_year.pdf')
    T('팀장 모음: 1차 승인 칸 없음 · 관리부', !l2r.includes('1차 승인') && l2r.includes('최종 승인') && !l2t.includes('해당 없음') && l2t.includes('관리부') && !l1r.includes('입사일'), l2r)
  }
  T(`${width} 관리팀 가로 넘침 0`, await noX(q)); await q.screenshot({ path: `${OUT}/admin_${width}.png` }); T(`${width} 관리팀 콘솔 오류 0`, !m.errs.length, m.errs); await m.ctx.close()
}
if (PART === 'etc') { const s = await open({ hash: '#admin_certs', perms: {} }); await s.page.waitForTimeout(2500); T('권한 없는 직원: 확인서 발급 탭 없음', (await s.page.locator('#cert-user').count()) === 0 && !s.page.url().includes('admin_certs'), s.page.url()); await s.ctx.close()
  const n = await open({ hash: '#history', noSeal: true }); await dl(n.page, btns(n.page, '확인서').first()); T('직인 없는 회사: 도장 없이 + 안내', await n.page.waitForSelector('text=도장 없이').then(() => true)); await n.ctx.close()
  const e = await open({ hash: '#history', err: { code: '22023', message: '승인이 끝나고 사용일이 지난 연차만 확인서를 발급할 수 있습니다.' } }); await btns(e.page, '확인서').first().click(); T('서버 거절 문구 그대로 · 단추 되살아남', await e.page.waitForSelector('p[role=status]:has-text("승인이 끝나고 사용일이 지난 연차만")').then(() => true) && await btns(e.page, '확인서').first().isEnabled()); await e.ctx.close() }
console.log(`\n${pass}/${pass + fail}`)
await br.close(); srv.close(); process.exit(fail ? 1 : 0)
