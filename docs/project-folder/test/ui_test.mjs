// 발주처 약칭 · 폴더 이름 화면 시험(가짜 서버 · 가짜 이름 — 실제 로그인·DB 없음)
//   node docs/project-folder/test/ui_test.mjs <node_modules(react·react-dom·@babel/standalone·@supabase/supabase-js·xlsx)> <사진 폴더> <묶음: form|bulk|view>
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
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
const CDN = { 'react.production.min.js': 'react/umd/', 'react-dom.production.min.js': 'react-dom/umd/', 'babel.min.js': '@babel/standalone/', 'supabase.js': '@supabase/supabase-js/dist/umd/', 'xlsx.full.min.js': 'xlsx/dist/' }
// DB 함수 흉내(진짜 규칙 시험은 db/04_test.sql)
const clean = (t) => String(t || '').replace(/[\\/:*?"<>|_\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim()
const folder = (r) => clean(r.no) ? [clean(r.no), clean(r.short), clean(clean(r.name).slice(0, 40))].filter(Boolean).join('_') : null
const Y = new Date().getFullYear(), yy = String(Y).slice(2)
const pj = (i, x) => ({ id: 'p' + i, name: '용역 ' + i, category: '관급', client: '나라구청', client_short: null, client_dept: '', client_contact: '', pm_id: 'u0', pm_external_name: null, start_date: Y + '-02-01', end_date: Y + '-12-31', status: '진행중', memo: '', mgmt_no: `${yy}-2${String(i).padStart(2, '0')}`, contract_date: Y + '-02-01', work_type: null, contract_method: null, g2b_contract_no: null, created_at: `${Y}-02-${String(i + 1).padStart(2, '0')}T00:00:00`, updated_at: null, completed_at: null, status_note: null, ...x })
const seed = () => [pj(1, { client: '나라구청', client_short: '나라구(옛)' }), pj(2, { client: '나라구청', client_short: '나라구', name: '다라 측량/조사 용역' }), pj(3, { client: '가나광역시 나라구' }), pj(4, { client: '(주)마바건축', category: '사급', mgmt_no: `${yy}-101` }), pj(5, { client: '나라구청', mgmt_no: null, contract_date: null }), pj(6, { client: '사아군청' }), pj(7, { client: '사아군청' }), pj(8, { client: '사아군청' })]
const br = await pw.chromium.launch()
async function open({ hash, width = 1360, role = 'admin', perms = null, failOn = null, stale = null, rpcFail = false }) {
  const s = { db: seed(), patches: [], inserts: [], rpc: 0, errs: [] }
  const mobile = width < 500
  const ctx = await br.newContext({ viewport: { width, height: 1000 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', hasTouch: mobile, isMobile: mobile, serviceWorkers: 'block', acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] })
  await ctx.addInitScript(([ref, pre, role]) => {
    const tok = 'e30.' + btoa(JSON.stringify({ sub: 'u0', exp: 4e9 })) + '.x'
    sessionStorage.setItem(pre + '_session', JSON.stringify({ id: 'u0', name: '가나다', role }))
    localStorage.setItem('sb-' + ref + '-auth-token', JSON.stringify({ access_token: tok, refresh_token: 'r', expires_at: 4e9, expires_in: 1e6, token_type: 'bearer', user: { id: 'u0' } }))
  }, [REF, PRE, role])
  await ctx.route((u) => u.origin !== BASE, async (rt) => {
    const q = rt.request(), u = new URL(q.url()), n = u.pathname.split('/').pop(), m = q.method(), g = (k) => u.searchParams.get(k)
    const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' }
    if (CDN[n]) return rt.fulfill({ body: readFileSync(NM + '/' + CDN[n] + n), contentType: 'text/javascript', headers: H })
    if (!u.host.includes('supabase.co')) return rt.fulfill({ status: 200, body: '', contentType: 'text/css', headers: H })
    if (m === 'OPTIONS') return rt.fulfill({ status: 200, headers: H })
    let body = [], status = 200
    if (n === 'my_perms') body = perms || (role === 'admin' ? { project_admin: true, project_no: true, project_manage: true, project_archive: true, perf: true } : {})
    if (n === 'users' || n === 'get_my_profile') body = [{ id: 'u0', name: '가나다', role, team_id: null }, { id: 'u1', name: '라마바', role: 'employee', team_id: null }].slice(0, n === 'users' ? 2 : 1)
    if (n === 'g2b_contracts') body = [{ base_no: 'B1', contract_no: 'R26TA00000001-00', name: '나라장터 용역', demand_name: '나라구청', instt_name: '조달', amount: 1000 }]
    if (n === 'project_mgmt_no_assign') body = { status: 'ok', mgmt_no: yy + '-299' }
    if (n === 'project_folder_names') { s.rpc++; if (rpcFail) { status = 500; body = { message: 'x' } } else body = q.postDataJSON().p_rows.map((r) => ({ k: r.k, folder: folder(r) })) }
    if (n === 'projects') {
      const id = (g('id') || '').replace('eq.', '')
      if (m === 'GET') { body = s.db.filter((p) => (!id || p.id === id) && (g('client_short') !== 'not.is.null' || p.client_short)).map((p) => ({ ...p })); if (g('order') === 'created_at.desc') body.sort((a, b) => b.created_at.localeCompare(a.created_at)) }
      if (m === 'POST') { const j = q.postDataJSON(), row = { ...pj(90), mgmt_no: null, ...(Array.isArray(j) ? j[0] : j), id: 'new' }; s.inserts.push(j); s.db.push(row); body = [row] }
      if (m === 'PATCH') {
        const p = s.db.find((x) => x.id === id), j = q.postDataJSON(), cond = g('client_short')
        if (stale === id) p.client_short = '남이 바꿈'
        if (failOn === id) { status = 400; body = { code: '23514', message: 'violates check constraint "projects_client_short_chk"' } }
        else if (cond && cond !== (p.client_short ? 'eq.' + p.client_short : 'is.null')) body = []
        else { Object.assign(p, j); if ('client_short' in j) p.client_short = clean(j.client_short) || null; s.patches.push({ id, ...j }); body = [{ ...p }] }
      }
    }
    if ((q.headers().accept || '').includes('vnd.pgrst.object') && status === 200) body = Array.isArray(body) ? body[0] || null : body
    await rt.fulfill({ status, body: JSON.stringify(body), contentType: 'application/json', headers: H }).catch(() => {})
  })
  ctx.setDefaultTimeout(9000)
  const page = await ctx.newPage(); s.page = page; s.ctx = ctx
  page.on('pageerror', (e) => s.errs.push(String(e)))
  page.on('dialog', (d) => { s.errs.push('dialog ' + d.message()); d.dismiss() })
  page.on('console', (m) => { if (m.type() === 'error' && !/WebSocket|manifest|Failed to load resource/i.test(m.text())) s.errs.push(m.text()) })
  await page.goto(BASE + '/project.html' + hash)
  return s
}
const noX = (p) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
const field = (p, label) => p.locator('.form-group', { has: p.locator(`label:text-is("${label}")`) }).locator('input,select').first()

if (PART === 'form') {
  for (const width of [1500, 1024, 390]) {
    const s = await open({ hash: '#admin', width }), p = s.page
    const mk = p.locator('button', { hasText: '새 프로젝트' }).first(); await mk.waitFor(); await mk.click()
    await field(p, '용역명 *').fill('다라 도로 측량/조사')
    await p.waitForFunction(() => /폴더 이름/.test(document.querySelector('.pfd-prev').innerText) && document.querySelector('.pfd-prev b').innerText.length > 3)
    T(`${width} 등록: 약칭 없으면 빼고 미리보기 · 안내`, (await p.locator('.pfd-prev b').innerText()) === '(번호)_다라 도로 측량 조사' && (await p.locator('.pfd-hint').innerText()).includes('비워 두면'), await p.locator('.pfd-box').innerText())
    await field(p, '발주처 *').fill('나라구청')
    await p.waitForFunction(() => document.querySelector('.pfd-short').value === '나라구')
    T(`${width} 등록: 똑같은 발주처 = 가장 최근 약칭 자동`, true)
    T(`${width} 등록: 다른 옛 약칭은 추천 단추`, (await p.locator('.pfd-picks button').allInnerTexts()).join() === '나라구(옛)', await p.locator('.pfd-picks').innerText())
    await p.waitForFunction(() => document.querySelector('.pfd-prev b').innerText === '(번호)_나라구_다라 도로 측량 조사')
    await field(p, '발주처 *').fill('하하광역시 나라구')
    await p.waitForFunction(() => document.querySelector('.pfd-short').value === '')
    T(`${width} 등록: 표기만 다르면 자동 안 함 · 추천만`, (await p.locator('.pfd-picks button').allInnerTexts()).join() === '나라구,나라구(옛)', await p.locator('.pfd-picks').innerText())
    await p.locator('.pfd-short').fill('직접값'); await field(p, '발주처 *').fill('나라구청'); await p.waitForTimeout(500)
    T(`${width} 등록: 직접 고친 값은 안 덮음`, (await p.locator('.pfd-short').inputValue()) === '직접값')
    await p.locator('.pfd-picks button', { hasText: /^나라구$/ }).click()
    await p.locator('.pfd-short').scrollIntoViewIfNeeded()
    T(`${width} 등록: 가로 넘침 0`, await noX(p))
    await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/form_${width}.png` })
    if (width === 1500) {
      const g = await open({ hash: '#admin', width }), gp = g.page
      await gp.locator('button', { hasText: '새 프로젝트' }).first().click(); await gp.locator('.pfd-short').fill('옛 직접값')
      await gp.locator('.g2b-open').click(); await gp.locator('.g2b-item').click()
      await gp.waitForFunction(() => document.querySelector('.pfd-short').value === '나라구')
      T('나라장터로 채우기: 발주처가 바뀌면 약칭도 새로 찾음', true); T('나라장터 콘솔 오류 0', !g.errs.length, g.errs); await g.ctx.close()
      await p.locator('.pm-select').selectOption('u0'); await p.locator('button', { hasText: '프로젝트 등록' }).last().click()
      await p.waitForTimeout(600)
      const j = s.inserts[0]; const b = Array.isArray(j) ? j[0] : j
      T('등록 저장: client_short 들어감 · 화면용 값(_) 안 보냄', !!b && b.client_short === '나라구' && !Object.keys(b).some((k) => k[0] === '_'), b)
      T('등록 뒤 칸 비움', (await p.locator('.pfd-short').inputValue()) === '')
    }
    T(`${width} 콘솔 오류 0`, !s.errs.length, s.errs); await s.ctx.close()
  }
}
if (PART === 'view') {
  for (const width of [1500, 1024, 390]) {
    const s = await open({ hash: '#archive/p2', width }), p = s.page
    await p.waitForFunction(() => document.querySelector('.pfd-detail b'))
    T(`${width} 상세: 약칭 · 폴더 이름`, (await p.locator('.pfd-detail b').innerText()) === `${yy}-202_나라구_다라 측량 조사 용역` && (await p.locator('.pfd-tag').innerText()).includes('나라구'))
    await p.locator('.pfd-detail button').click(); await p.waitForSelector('text=복사했어요')
    T(`${width} 상세: 복사한 글자`, (await p.evaluate(() => navigator.clipboard.readText())) === `${yy}-202_나라구_다라 측량 조사 용역`)
    T(`${width} 상세: 가로 넘침 0`, await noX(p)); await p.screenshot({ path: `${OUT}/detail_${width}.png` })
    if (width === 1500) {
      // 수정 창: 약칭 없는 건을 열어 저장만 하면 약칭이 안 바뀜 / 발주처를 바꾸면 채움 / 도로 돌리면 거둠
      const e = await open({ hash: '#archive/p6', width }), q = e.page
      await q.locator('button', { hasText: '프로젝트 수정' }).last().click(); await q.waitForSelector('.pfd-short'); await q.waitForTimeout(500)
      await field(q, '발주처').fill('나라구청'); await q.waitForFunction(() => document.querySelector('.pfd-short').value === '나라구')
      T('수정: 발주처를 바꾸면 자동 채움', true)
      await field(q, '발주처').fill('사아군청'); await q.waitForFunction(() => document.querySelector('.pfd-short').value === '')
      T('수정: 발주처를 되돌리면 채운 값 거둠', true)
      await q.locator('.modal-footer .btn-primary').click(); await q.waitForTimeout(500)
      T('수정: 약칭을 안 건드리면 저장 값에 없음', e.patches.length === 1 && !('client_short' in e.patches[0]), e.patches)
      await q.locator('button', { hasText: '프로젝트 수정' }).last().click(); await q.locator('.pfd-short').fill('사아군'); await q.locator('.modal-footer .btn-primary').click()
      await q.waitForFunction(() => /사아군_용역 6/.test((document.querySelector('.pfd-detail b') || {}).innerText || ''))
      T('수정: 저장 뒤 상세 폴더 이름 바뀜', e.patches[1].client_short === '사아군'); T('수정 콘솔 오류 0', !e.errs.length, e.errs); await e.ctx.close()
      const n = await open({ hash: '#archive/p5', width }); await n.page.waitForSelector('text=관리번호 부여 후')
      T('상세: 관리번호 없으면 복사 단추 없음', (await n.page.locator('.pfd-detail button').count()) === 0); await n.ctx.close()
      const c = await open({ hash: '#mine', width, role: 'contractor' }); await c.page.locator('text=용역 2').or(c.page.locator('text=다라 측량/조사 용역')).first().click(); await c.page.waitForSelector('.pno-detail')
      T('협력업체: 약칭 · 폴더 이름 없음 · 함수 안 부름', (await c.page.locator('.pfd-detail,.pfd-tag').count()) === 0 && c.rpc === 0, c.rpc); await c.ctx.close()
      const a = await open({ hash: '#admin', width }), ap = a.page
      await ap.locator('button', { hasText: '프로젝트 수정' }).first().click().catch(() => {}); await ap.locator('text=용역 6 >> visible=true').first().click(); await ap.waitForSelector('.pfd-short')
      await ap.locator('.pfd-short').fill('사아군'); await ap.locator('button', { hasText: '💾 저장' }).first().click(); await ap.waitForTimeout(500)
      T('관리 탭 수정: 저장', a.patches.length === 1 && a.patches[0].client_short === '사아군', a.patches); T('관리 탭 콘솔 오류 0', !a.errs.length, a.errs); await a.ctx.close()
    }
    T(`${width} 콘솔 오류 0`, !s.errs.length, s.errs); await s.ctx.close()
  }
}
if (PART === 'bulk') {
  for (const width of [1500, 1024, 390]) {
    const s = await open({ hash: '#archive', width, failOn: 'p8', stale: 'p7' }), p = s.page
    await p.locator('button', { hasText: '발주처 약칭 일괄 입력' }).click(); await p.waitForSelector('.pfd-tbl tbody tr')
    const rows = p.locator('.pfd-tbl tbody tr')
    T(`${width} 일괄: 올해 8건`, (await rows.count()) === 8, await rows.count())
    await p.locator('.pfd-only input').check(); T(`${width} 일괄: 약칭 없는 것만 6건`, (await rows.count()) === 6, await rows.count())
    const r6 = rows.filter({ hasText: '용역 6' })
    await r6.locator('input').fill('사아군'); await r6.locator('button').click()
    T(`${width} 일괄: 같은 발주처에 적용 · 입력해도 줄이 안 사라짐`, (await p.locator('.pfd-dirty').count()) === 3 && (await rows.count()) === 6, await p.locator('.pfd-dirty').count())
    await p.waitForFunction(() => [...document.querySelectorAll('.pfd-fn')].filter((x) => /_사아군_용역/.test(x.innerText)).length === 3)
    T(`${width} 일괄: 폴더 이름 미리보기`, true); T(`${width} 일괄: 가로 넘침 0`, await noX(p)); await p.screenshot({ path: `${OUT}/bulk_${width}.png` })
    await p.locator('.pfd-bulk .modal-footer .btn-secondary').click()
    T(`${width} 일괄: 저장 안 한 변경이 있으면 닫기 확인`, (await p.locator('.pfd-ask').count()) === 1)
    await p.locator('.pfd-bulk .modal-footer .btn-primary').click(); await p.waitForSelector('text=1건 저장했습니다')
    T(`${width} 일괄: 1건 저장 · 2건(오류·남이 바꿈)은 남김`, s.patches.length === 1 && (await p.locator('.pfd-fail').count()) === 2 && /20자/.test((await p.locator('.pfd-fail').allInnerTexts()).join()) && s.db.find((x) => x.id === 'p7').client_short === '남이 바꿈', [s.patches, await p.locator('.pfd-fail').allInnerTexts()])
    await p.locator('.pfd-bulk .modal-footer .btn-secondary').click(); await p.locator('.pfd-bulk .modal-footer .btn-secondary').click()
    await p.locator('input[placeholder^="관리번호 · 용역명 · 발주처 · 담당자"]').fill('사아군'); await p.waitForTimeout(300)
    T(`${width} 전체 용역: 약칭으로 찾기`, /용역 6/.test(await p.locator('.pa-tbl').innerText()))
    if (width === 1500) {
      await p.locator('input[placeholder^="관리번호 · 용역명 · 발주처 · 담당자"]').fill('')
      const [d] = await Promise.all([p.waitForEvent('download'), p.locator('button', { hasText: '엑셀' }).click()])
      const X = createRequire(NM + '/')('xlsx'), ws = X.readFile(await d.path()).Sheets, a = X.utils.sheet_to_json(Object.values(ws)[0], { header: 1 }), i = a[0].indexOf('발주처 약칭')
      T('엑셀: 발주처 약칭 열', i === a[0].indexOf('발주처') + 1 && a.some((r) => r[i] === '나라구' && r[i - 1] === '나라구청') && a.slice(1).every((r) => r.length <= a[0].length), a[0])
      const e = await open({ hash: '#archive', width, role: 'employee', perms: {} }); await e.page.waitForSelector('.pa-tbl')
      T('권한 없는 직원: 일괄 입력 단추 없음', (await e.page.locator('button', { hasText: '일괄 입력' }).count()) === 0); await e.ctx.close()
      const m = await open({ hash: '#archive', width, role: 'employee', perms: { project_no: true } }); await m.page.waitForSelector('.pa-tbl'); await m.page.waitForTimeout(500)
      T('관리번호 권한 직원: 단추 있음', (await m.page.locator('button', { hasText: '일괄 입력' }).count()) === 1); await m.ctx.close()
      const x = await open({ hash: '#archive/p2', width, rpcFail: true }); await x.page.waitForSelector('text=폴더 이름을 불러오지 못했어요'); T('폴더 이름 함수 오류 안내', true); await x.ctx.close()
    }
    T(`${width} 콘솔 오류 0`, !s.errs.length, s.errs); await s.ctx.close()
  }
}
console.log(`\n${PART}: ${pass}/${pass + fail}`)
await br.close(); srv.close(); process.exit(fail ? 1 : 0)
