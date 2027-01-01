// 화면 시험: 가짜 회사로 보내기 → 상대 회신(휴대폰) → 확인·완료 → 원본 확인까지. 결과 그림은 <결과 폴더>에
//   node docs/esign/test/ui_test.mjs <node_modules> <PG host> <PG port> <db> <결과 폴더>   (Playwright 는 전역 설치된 것)
import { start } from './server.mjs'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
const [nm, pgHost, pgPort, db, OUT] = process.argv.slice(2), ROOT = new URL('../../../', import.meta.url).pathname
const pw = createRequire(execSync('npm root -g').toString().trim() + '/')('playwright'), req = createRequire(nm + '/')
let pass = 0, fail = 0; const T = (n, ok, x = '') => { ok ? pass++ : fail++; console.log((ok ? 'ok   ' : 'FAIL ') + n + (ok ? '' : ' ' + JSON.stringify(x))) }
const CO = '예시종합기술(주)', s = await start({ nm, pgHost, pgPort: +pgPort, db, company: CO })
const sha = (b) => createHash('sha256').update(b).digest('hex')
// 시험 계약서(2쪽, 두 번째 쪽은 90도 돌려 저장된 쪽)
const { PDFDocument, degrees } = req('pdf-lib'), fontkit = req('@pdf-lib/fontkit')
async function contract(rotated) {
  const d = await PDFDocument.create(); d.registerFontkit(fontkit); const f = await d.embedFont(readFileSync(ROOT + 'tools/jungong/fonts/NanumGothic.ttf'), { subset: false })
  const p = d.addPage([595.28, 841.89]), w = (t, x, y, z = 11) => p.drawText(t, { x, y, size: z, font: f })
  w('용 역 계 약 서', 220, 760, 22)
  ;['1. 용역명    행복리 창고부지 현황측량 용역', '2. 계약금액  일금 삼백오십만원정 (3,500,000원, 부가세 별도)', '3. 계약기간  2027. 1. 15. ~ 2027. 1. 29.', '4. 납품      2027. 1. 29. 측량 성과품, 발주자 사무실', '5. 검사      납품 뒤 10일 안에 확인', '6. 지급      검사 뒤 30일 안에 계좌 이체', '7. 전자계약  양 당사자는 이 계약을 전자문서로 작성하고 전자서명으로 날인한다.', '              계약은 발주자가 회신을 확인한 때 성립한다.'].forEach((t, i) => w(t, 70, 690 - i * 34))
  w('2027. 1. 15.', 260, 360); w('수급자', 70, 290); w('가나측량(주)', 70, 268); w('대표 홍길동 (인)', 70, 246); w('발주자', 330, 290); w(CO, 330, 268); w('대표이사 이대표 (인)', 330, 246)
  const q = d.addPage([595.28, 841.89]); q.drawText('붙임  과업 내용서', { x: 70, y: 760, size: 14, font: f }); q.drawText('현황측량 1식, 성과품 2부', { x: 70, y: 720, size: 11, font: f }); if (rotated) q.setRotation(degrees(90))
  return Buffer.from(await d.save())
}
const SRC = OUT + '/행복리_현황측량_계약서.pdf'; writeFileSync(SRC, await contract(false)); const SRC2 = OUT + '/돌린쪽.pdf'; writeFileSync(SRC2, await contract(true))
const br = await pw.chromium.launch()
const shot = async (html, file, w, h) => { const p = await br.newPage({ viewport: { width: w, height: h } }); await p.setContent('<meta charset=utf-8><style>*{margin:0;box-sizing:border-box}body{font-family:sans-serif}</style>' + html); await p.screenshot({ path: file }); await p.close() }
await shot('<div style="width:300px;height:300px;border:14px solid #c22;color:#c22;font:bold 84px sans-serif;display:flex;align-items:center;justify-content:center;text-align:center;line-height:1.15">예시<br>직인</div>', OUT + '/seal.png', 300, 300); s.seal.bytes = readFileSync(OUT + '/seal.png')
await shot('<div style="width:900px;height:1200px;background:linear-gradient(115deg,#f4f0e6 10%,#b9b3a6 90%)"><div style="position:absolute;left:330px;top:430px;width:250px;height:250px;border-radius:50%;border:13px solid #b3262c;color:#b3262c;font:bold 66px sans-serif;display:flex;align-items:center;justify-content:center;text-align:center;line-height:1.1;transform:rotate(-6deg);opacity:.9">가나<br>측량</div></div>', OUT + '/도장사진.png', 900, 1200)
const card = (t, rows) => `<div style="padding:60px;background:#fff;width:800px;height:1000px;border:1px solid #999"><h1 style="text-align:center;margin-bottom:50px">${t} (예시)</h1>${rows.map((r) => `<p style="font-size:26px;line-height:2.1">${r}</p>`).join('')}</div>`
await shot(card('사업자등록증', ['상호: 가나측량(주)', '등록번호: 000-00-00000', '대표자: 홍길동']), OUT + '/사업자등록증.png', 800, 1000); await shot(card('통장사본', ['예금주: 가나측량(주)', '은행: 예시은행', '계좌: 000-0000-0000']), OUT + '/통장사본.png', 800, 1000)
const [pj] = await s.q("insert into projects (name) values ('행복리 창고부지 개발행위허가') returning id"); await s.q("insert into vendors (name) values ('가나측량(주)')")
const CDN = { 'react.production.min.js': 'react/umd/', 'react-dom.production.min.js': 'react-dom/umd/', 'babel.min.js': '@babel/standalone/', 'supabase.js': '@supabase/supabase-js/dist/umd/', 'pdf-lib.min.js': 'pdf-lib/dist/', 'fontkit.umd.min.js': '@pdf-lib/fontkit/dist/', 'pdf.min.js': 'pdfjs-dist/build/', 'pdf.worker.min.js': 'pdfjs-dist/build/', 'jszip.min.js': 'jszip/dist/', 'xlsx.full.min.js': 'xlsx/dist/' }
const errs = [], PRE = /SESSION_PREFIX:\s*'([^']+)'/.exec(readFileSync(ROOT + 'config.js', 'utf8'))[1]
async function ctx(who, width, height = 900) {
  const mobile = width < 500, c = await br.newContext({ viewport: { width, height }, deviceScaleFactor: mobile ? 2 : 1.5, isMobile: mobile, hasTouch: mobile, locale: 'ko-KR', timezoneId: 'Asia/Seoul', serviceWorkers: 'block', acceptDownloads: true })
  const u = who && s.ids[who], row = u && { id: u.id, name: u.name, role: u.role === 'admin' ? 'admin' : 'employee', team_id: 't1', position: '과장' }
  if (u) await c.addInitScript(([pre, r, a]) => { const t = 'e30.' + btoa(JSON.stringify({ sub: a, exp: 4e9 })) + '.x'; sessionStorage.setItem(pre + '_session', JSON.stringify(r)); localStorage.setItem(pre + '_pwa_banner_off', '1'); localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: t, refresh_token: 'r', expires_at: 4e9, expires_in: 1e6, token_type: 'bearer', user: { id: a } })) }, [PRE, row, u.auth_id])
  await c.route((x) => x.href.startsWith('http'), async (rt) => {
    const url = new URL(rt.request().url()), n = url.pathname.split('/').pop(), H = { 'access-control-allow-origin': '*' }, J = (b) => rt.fulfill({ body: JSON.stringify((rt.request().headers().accept || '').includes('pgrst.object') && Array.isArray(b) ? b[0] || null : b), contentType: 'application/json' })
    if (url.origin !== s.base) {
      if (CDN[n]) return rt.fulfill({ body: readFileSync(nm + '/' + CDN[n] + n), contentType: 'text/javascript', headers: H })
      const m = /pdf\.js\/[\d.]+\/(cmaps|standard_fonts)\/(.+)/.exec(url.pathname); if (m) return rt.fulfill({ body: readFileSync(`${nm}/pdfjs-dist/${m[1]}/${m[2]}`), headers: H })
      return rt.fulfill({ status: 200, body: '', contentType: 'text/css', headers: H })
    }
    if (url.pathname.startsWith('/rest/v1/') && !/esign/.test(n)) {
      if (n === 'my_perms') return J(u.role === 'admin' || who === 'team' ? { docs_contract: true, docs_letter: true } : { docs_letter: true })
      if (n === 'get_my_profile') return J([row]); if (n === 'my_pending_approvals') return J({ team: 0, final: 0, cancel: 0, total: 0, letter: 0 })
      if (n === 'users') return J(Object.values(s.ids).map((x) => ({ id: x.id, name: x.name, role: x.role }))); if (n === 'teams') return J([{ id: 't1', name: '관리부' }])
      if (n === 'projects') return J([{ id: pj.id, name: '행복리 창고부지 개발행위허가', mgmt_no: '27-101' }]); if (n === 'vendors') return J([{ id: (await s.q('select id from vendors'))[0].id, name: '가나측량(주)', biz_no: '000-00-00000' }])
      return J([])
    }
    return rt.continue()
  })
  c.setDefaultTimeout(20000); const p = await c.newPage()
  p.on('pageerror', (e) => errs.push(who + ' ' + e)); p.on('dialog', (d) => { errs.push('dialog ' + d.message()); d.dismiss() }); p.on('console', (m) => { if (m.type() === 'error' && !/WebSocket|manifest|Failed to load resource/i.test(m.text())) errs.push(who + ' ' + m.text().slice(0, 300)) })
  return p
}
const snap = async (p, f, full) => { // 왼쪽 메뉴가 떠 있거나 고정 막대가 겹치지 않게 창을 본문 높이로 늘려 찍는다
  const v = p.viewportSize(); if (v.width > 500) await p.mouse.move(v.width - 30, v.height / 2)
  if (full) await p.setViewportSize({ width: v.width, height: Math.max(v.height, await p.evaluate(() => document.documentElement.scrollHeight)) })
  await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(400); await p.screenshot({ path: OUT + '/' + f }); if (full) await p.setViewportSize(v)
}
const btn = (p, t) => p.getByRole('button', { name: t, exact: true }), fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
const link = () => /(http\S+sign\.html#\S+)/.exec(s.mails.at(-1).text)[1], code = () => /\b(\d{6})\b/.exec(s.mails.at(-1).subject)[1]
const txt = (b) => { writeFileSync('/tmp/_x.pdf', b); return execSync('pdftotext -layout /tmp/_x.pdf -').toString() }, png = (b, n, page) => { writeFileSync('/tmp/_x.pdf', b); execSync(`pdftoppm -r 80 -png ${page ? `-f ${page} -l ${page}` : ''} /tmp/_x.pdf "${OUT}/${n}"`) }

// ── 1. 관리자: 새 계약 ──
let a = await ctx('admin', 1360, 980)
await a.goto(s.base + '/docs.html#esign'); await a.getByText('아직 보낸 계약이 없습니다').waitFor(); T('빈 목록', true)
await btn(a, '새 계약 보내기').click(); await a.locator('input[type=file]').first().setInputFiles(SRC); await a.locator('.es-spot.them').waitFor()
const spots = await a.evaluate(() => [...document.querySelectorAll('.es-spot')].map((e) => [e.className, parseFloat(e.style.left), parseFloat(e.style.top)])); T('(인) 자리를 찾아 우리·상대를 나눔', spots.find((x) => x[0].includes('us'))[1] > 50 && spots.find((x) => x[0].includes('them'))[1] < 40, spots)
T('전자서명 조항 있음 = 안내 없음', !(await a.getByText('전자서명 조항이 보이지').count()))
const b0 = await a.locator('.es-spot.them').boundingBox(); await a.mouse.move(b0.x + 20, b0.y + 20); await a.mouse.down(); await a.mouse.move(b0.x + 50, b0.y + 24, { steps: 4 }); await a.mouse.up(); const b1 = await a.locator('.es-spot.them').boundingBox(); T('자리 끌어 옮기기', Math.abs(b1.x - b0.x - 30) < 3, b1.x - b0.x)
await btn(a, '직인 찍고 보내기').click(); T('빠진 칸 안내', await a.getByText('상대 회사를 적어 주세요.').isVisible()); await a.getByLabel('계약 이름').fill('행'); T('고치면 안내가 사라짐', !(await a.getByText('상대 회사를 적어 주세요.').count()))
await a.getByLabel('계약 이름').fill('행복리 창고부지 현황측량'); await a.getByLabel('연결할 용역 (선택)').fill('27-101 행복리 창고부지 개발행위허가'); await a.getByLabel('계약금액 (원, 없으면 비워 둠)').fill('3500000'); await a.getByLabel('일 시작일').fill('2027-01-15'); await a.getByLabel('일 끝나는 날').fill('2027-01-29')
await a.getByLabel('회사 이름').fill('가나측량(주)'); T('거래처에서 사업자번호 채움', (await a.getByLabel('사업자번호').inputValue()) === '000-00-00000'); await a.getByLabel('받는 사람').fill('홍길동 대표'); await a.getByLabel('받는 이메일').fill('hong@example.com'); await a.getByLabel('확인 전화를 걸 번호').fill('000-0000-0000')
await a.getByText('우리가 일을 맡기는 외주계약입니다.').click(); T('기본계약서 없음 안내', await a.getByText('간편 서명이 인정되지 않을 수').isVisible()); await a.getByText('계약서에 일의 내용과').click(); await a.getByLabel('종이 기본계약서를 맺은 날 (없으면 비워 둠)').fill('2027-01-04')
await snap(a, '/1_보내기.png', true)
await btn(a, '직인 찍고 보내기').click(); await a.getByText('상대 회신 기다림').waitFor({ timeout: 60000 })
T('초대 메일', s.mails.length === 1 && s.mails[0].to[0] === 'hong@example.com' && s.mails[0].subject.includes(CO)); const L1 = link()
const row = async (w = '') => (await s.q('select * from esign_contracts ' + (w || 'order by seq desc limit 1')))[0]; let c = await row(), sent = s.files.get(c.sent_path)
T('번호·용역·거래처 연결', /^전자-\d{4}-001$/.test(c.doc_no) && c.project_id === pj.id && !!c.vendor_id); T('보낸 파일 확인값', sha(sent) === c.sent_sha && c.pages.length === 2, sha(sent)); png(sent, '_sent', 1)
writeFileSync(OUT + '/p1.jpg', s.files.get(c.pages[0]))

// ── 2. 상대: 휴대폰 ──
{ const p = await ctx(null, 390, 844); await p.setContent(s.mails[0].html); await p.screenshot({ path: OUT + '/2_메일.png', fullPage: true }); await p.context().close() }
let m = await ctx(null, 390, 844)
await m.goto(L1); await btn(m, '계약서 보기').waitFor(); T('처음 화면만으로는 열람 아님', !(await row()).opened_at); await snap(m, '/3_처음.png')
await btn(m, '계약서 보기').click(); await m.locator('.pg img').first().evaluate((i) => i.complete || new Promise((r) => { i.onload = r })); T('열람 기록', !!(await row()).opened_at); T('휴대폰 가로 넘침 없음(읽기)', await fits(m)); await snap(m, '/4_읽기.png')
await btn(m, '도장 찍기').click(); await btn(m, '다음').click(); T('방법 안 고름 안내', await m.getByText('방법을 하나 골라 주세요.').isVisible())
await m.getByText('도장이 없어요').click(); await btn(m, '회사 이름으로 만들기').click(); await m.locator('.seal img').waitFor(); await m.locator('.seal').screenshot({ path: OUT + '/만든도장.png' })
await btn(m, '손으로 서명하기').count() || await m.getByText('도장이 없어요').click(); await btn(m, '손으로 서명하기').click(); const cv = await m.locator('canvas.draw').boundingBox(); await m.mouse.move(cv.x + 60, cv.y + 120); await m.mouse.down(); for (let i = 0; i < 24; i++) await m.mouse.move(cv.x + 60 + i * 9, cv.y + 100 + Math.sin(i / 2) * 50); await m.mouse.up(); await btn(m, '이 서명 쓰기').click(); await m.locator('.seal img').waitFor(); await m.locator('.seal').screenshot({ path: OUT + '/손서명.png' }); T('이름 도장·손 서명', true)
const [fc] = await Promise.all([m.waitForEvent('filechooser'), m.getByText('종이에 찍어 사진 올리기').click()]); await fc.setFiles(OUT + '/도장사진.png'); await m.waitForTimeout(1500); await m.locator('.seal img').waitFor(); for (let i = 0; i < 2; i++) { await btn(m, '오른쪽으로 조금').click(); await m.waitForTimeout(300) }
T('휴대폰 가로 넘침 없음(도장)', await fits(m)); await snap(m, '/5_도장.png', true)
await btn(m, '다음').click(); await btn(m, '회신하기').click(); T('서류 없이 막힘', await m.getByText('사업자등록증, 통장사본을(를) 올려 주세요.').isVisible())
await m.locator('#f-biz').setInputFiles(OUT + '/사업자등록증.png'); await m.locator('.up.ok').first().waitFor(); await m.locator('#f-bank').setInputFiles(OUT + '/통장사본.png'); await m.locator('.up.ok').nth(1).waitFor()
T('받는 사람 이름이 미리 들어감', (await m.getByLabel('이름').inputValue()) === '홍길동 대표'); await m.getByLabel('이름').fill('홍길동'); await m.getByLabel('직책').fill('대표이사'); for (const x of await m.locator('input[type=checkbox]').all()) await x.check()
await btn(m, '이메일로 번호 받기').click(); await m.getByText('번호를 보냈습니다').waitFor(); const cd = code(); await m.getByLabel('6자리 번호').fill(cd === '111111' ? '222222' : '111111'); await btn(m, '회신하기').click(); await m.getByText('4번 더 틀리면').waitFor(); T('틀린 번호 안내', true)
await m.getByLabel('6자리 번호').fill(cd); await m.evaluate(() => { const e = document.getElementById('err'); if (e) e.remove() }); T('휴대폰 가로 넘침 없음(회신)', await fits(m)); await snap(m, '/6_회신.png', true)
await btn(m, '회신하기').click(); await m.getByText('회신했습니다').waitFor(); await snap(m, '/7_회신끝.png'); T('담당자에게 메일', s.mails.at(-1).subject.includes('회신이 왔습니다')); await m.reload(); await m.getByText('회신하셨습니다').waitFor(); T('다시 열면 내용이 안 보임', !(await m.locator('.pg').count())); await m.context().close()

// ── 3. 관리팀: 확인·완료 ──
let g = await ctx('team', 1360, 980); await g.goto(s.base + '/docs.html#esign'); await g.getByText('회신 확인 차례').first().waitFor(); T('왼쪽 메뉴 숫자', (await g.locator('.sys-side-sub').getByText('전자계약').locator('xpath=ancestor-or-self::*[self::a or self::button][1]').innerText()).includes('1'))
await g.getByRole('button', { name: '행복리 창고부지 현황측량' }).click(); await g.getByText('상대가 찍은 도장').waitFor(); await g.locator('.es-thumb img').first().waitFor()
T('열기 전에는 첨부가 안 보임', (await g.locator('.es-thumb img').count()) === 1); await btn(g, '열어 보기').first().click(); await g.locator('.es-thumb img').nth(1).waitFor(); await btn(g, '열어 보기').first().click(); await g.locator('.es-thumb img').nth(2).waitFor()
T('열어 본 기록', (await s.q("select count(*) n from esign_events where kind = 'view_file'"))[0].n === 2); await btn(g, '확인하고 계약 완료').click(); T('확인 없이 막힘', await g.getByText('확인할 것을 모두 확인해 주세요.').isVisible())
for (const x of await g.locator('.dc-card input[type=checkbox]').all()) await x.check(); await g.getByLabel(/누구와 어떻게/).fill('홍길동 대표와 전화로 확인'); await g.evaluate(() => window.scrollTo(0, 0)); await snap(g, '/8_회신확인.png', true)
await btn(g, '확인하고 계약 완료').click(); await g.getByText('계약 완료', { exact: true }).first().waitFor({ timeout: 60000 }); c = await row(); const fin = s.files.get(c.final_path)
T('완료본 확인값·메일 2통', sha(fin) === c.final_sha && s.mails.slice(-2).every((x) => x.attachments?.length === 1) && s.mails.slice(-2).map((x) => x.to[0]).sort().join() === 'a@x.kr,hong@example.com', s.mails.slice(-2).map((x) => [x.to, (x.attachments || []).length])); const tx = txt(fin); T('서명 확인서 글', tx.includes(c.sent_sha) && tx.includes('203.0.113.10') && tx.includes('홍길동') && tx.includes('가나측량'), tx.slice(-900)); png(fin, '9_완료본')
console.log('완료본 크기', Math.round(fin.length / 1024) + 'KB', '보낸본', Math.round(sent.length / 1024) + 'KB'); await snap(g, '/10_완료화면.png', true)
const [d] = await Promise.all([g.waitForEvent('download'), btn(g, '완료본 받기').click()]); T('완료본 파일 이름', d.suggestedFilename() === c.doc_no + '_행복리 창고부지 현황측량.pdf', d.suggestedFilename())
// 원본 확인
writeFileSync(OUT + '/완료본.pdf', fin); const bad = Buffer.from(fin); bad[bad.length - 30] ^= 1; writeFileSync(OUT + '/바뀐파일.pdf', bad)
m = await ctx(null, 390, 844); await m.goto(s.base + '/verify.html'); for (const [f, t] of [['완료본', '원본이 맞습니다'], ['바뀐파일', '보관된 원본과 다른 파일입니다']]) { await m.locator('#f').setInputFiles(OUT + '/' + f + '.pdf'); await m.getByText(t).waitFor(); T('원본 확인: ' + f, true); if (f === '완료본') await snap(m, '/11_원본확인.png') }

// ── 4. 종이 · 수정 요청 · 회수 · 관리팀 저장 · 메일로 받은 파일 ──
async function quick(p, name, src = SRC) { await p.goto(s.base + '/docs.html?' + Math.random() + '#esign/new'); await p.locator('input[type=file]').first().setInputFiles(src); await p.locator('.es-spot.them').waitFor(); await p.getByLabel('계약 이름').fill(name); await p.getByLabel('회사 이름').fill('나다산업(주)'); await p.getByLabel('받는 사람').fill('김대표'); await p.getByLabel('받는 이메일').fill('kim@example.com') }
await quick(g, '달빛동 지반조사', SRC2); T('관리팀에게는 보내기 단추 없음', !(await btn(g, '직인 찍고 보내기').count())); await btn(g, '저장하기').click(); await g.getByText('직인 찍을 차례').waitFor()
await a.goto(s.base + '/docs.html?1#esign'); await a.getByRole('button', { name: '달빛동 지반조사' }).click(); await btn(a, '열어서 보내기').click(); await a.locator('.es-spot.them').waitFor(); await btn(a, '우리 직인 자리 추가').waitFor(); await a.locator('.es-view').evaluate((e) => { e.scrollTop = e.scrollHeight }); await a.waitForTimeout(300); await btn(a, '우리 직인 자리 추가').click(); await btn(a, '직인 찍고 보내기').click(); await a.getByText('상대 회신 기다림').waitFor({ timeout: 60000 })
c = await row(); T('관리팀이 만들고 관리자가 보냄', c.status === 'sent' && c.spots.some((x) => x.page === 2)); png(s.files.get(c.sent_path), '돌린쪽', 2)
m = await ctx(null, 390, 844); await m.goto(link()); await btn(m, '계약서 보기').click(); await btn(m, '고쳐 달라고 하기').click(); await m.getByLabel('어디를 어떻게 고치면 될까요?').fill('2쪽 성과품을 3부로 고쳐 주세요.'); await btn(m, '보내기').click(); await m.getByText('의견을 보냈습니다').waitFor()
await g.goto(s.base + '/docs.html?2#esign/' + c.id); await g.getByText('2쪽 성과품을 3부로').first().waitFor(); await snap(g, '/12_수정요청.png', true); await btn(g, '다시 보내기').click(); await g.getByLabel('상대에게 할 말').fill('말씀하신 부분은 그대로 진행하기로 했습니다.'); await g.getByRole('dialog').getByRole('button', { name: '다시 보내기' }).click(); await g.getByText('상대 회신 기다림').waitFor()
const old = m.url(); await m.goto(link()); await m.getByText('말씀하신 부분은').waitFor(); await btn(m, '계약서 보기').click(); await btn(m, '도장 찍기').click(); await m.getByText('출력해서 종이에 찍기').click()
const [dl] = await Promise.all([m.waitForEvent('request', (r) => r.url().includes('/sent-')), btn(m, '출력용 계약서 받기').click()]); T('출력용 파일', !!dl); await m.waitForTimeout(800); if (!m.url().includes('sign.html')) await m.goBack()
if (!(await btn(m, '찍은 계약서 올리기').count())) { await m.goto(link()); await btn(m, '계약서 보기').click(); await btn(m, '도장 찍기').click(); await m.getByText('출력해서 종이에 찍기').click() }
execSync(`pdftoppm -r 90 -jpeg "${SRC}" "${OUT}/scan"`); const [fc2] = await Promise.all([m.waitForEvent('filechooser'), btn(m, '찍은 계약서 올리기').click()]); await fc2.setFiles([OUT + '/scan-1.jpg', OUT + '/scan-2.jpg']); await m.getByText('올렸습니다: scan-1.jpg 외 1개').waitFor(); await snap(m, '/13_종이.png', true); await btn(m, '다음').click()
await m.locator('#f-biz').setInputFiles(OUT + '/사업자등록증.png'); await m.locator('#f-bank').setInputFiles(OUT + '/통장사본.png'); await m.getByText('대표자에게 위임받았습니다').click(); await m.locator('#f-proxy').setInputFiles(SRC); await m.locator('.up.ok').nth(2).waitFor(); await m.getByLabel('직책').fill('과장'); for (const x of await m.locator('input[type=checkbox]').all()) await x.check(); await btn(m, '이메일로 번호 받기').click(); await m.getByText('번호를 보냈습니다').waitFor(); await m.getByLabel('6자리 번호').fill(code()); await btn(m, '회신하기').click(); await m.getByText('종이 원본은 담당자에게').waitFor(); T('종이 스캔 + 위임장 회신', true)
await g.goto(s.base + '/docs.html?3#esign/' + c.id); await g.getByText('받은 스캔본').waitFor(); await g.locator('.es-cmp .es-pg').nth(3).waitFor(); await snap(g, '/14_대조.png', true); for (const x of await g.locator('.dc-card input[type=checkbox]').all()) await x.check(); await g.getByLabel(/누구와 어떻게/).fill('김대표와 전화로 확인'); await btn(g, '확인하고 계약 완료').click(); await g.getByText('종이 원본 미도착').waitFor({ timeout: 60000 }); await btn(g, '종이 원본 받음').click(); await g.getByText('종이 원본 미도착').waitFor({ state: 'detached' }); T('종이 완료·원본 받음', (await row("where id = '" + c.id + "'")).original === 'got')
// 메일로 받은 파일 · 회수
await quick(a, '별빛길 수량산출'); await btn(a, '직인 찍고 보내기').click(); await a.getByText('상대 회신 기다림').waitFor({ timeout: 60000 }); const L4 = link(); await btn(a, '받은 파일 올리기').click(); await a.getByRole('dialog').locator('input[type=file]').first().setInputFiles(SRC); await a.getByRole('dialog').getByText('바꾸기').waitFor(); await a.getByLabel('메모').fill('메일 답장으로 받음'); await snap(a, '/15_받은파일.png'); await a.getByRole('dialog').getByRole('button', { name: '올리기', exact: true }).click(); await a.getByText('메일로 받아 담당자가 올림').waitFor(); T('메일로 받은 파일', true)
await btn(a, '회수하기').click(); await a.getByRole('dialog').getByRole('button', { name: '회수하기' }).click(); await a.getByText('회수함').first().waitFor(); await m.goto(L4); await m.getByText('이 링크는 열리지 않습니다').or(m.getByText('거둔 계약서입니다')).waitFor(); T('회수한 링크', true)
// 전자서명 조항 없음 안내 · 암호·PDF 아님 · 목록 · 휴대폰 · 권한
await quick(a, '해님로 경계측량'); await a.getByLabel('계약금액 (원, 없으면 비워 둠)').fill('12000000'); T('인지세 안내', await a.getByText('인지세 대상일 수').isVisible()); await btn(a, '직인 찍고 보내기').click(); await a.getByText('상대 회신 기다림').waitFor({ timeout: 60000 })
await a.goto(s.base + '/docs.html?4#esign'); await btn(a, '전체 4').click(); await snap(a, '/16_목록.png'); await a.getByLabel('계약 찾기').fill('27-101'); T('용역 번호로 찾기', (await a.locator('.es-list tbody tr').count()) === 1)
const h = await ctx('team', 390, 844); await h.goto(s.base + '/docs.html#esign'); await h.locator('.es-list, .es-empty').first().waitFor(); await h.getByRole('button', { name: /^전체/ }).click(); T('휴대폰 목록 가로 넘침 없음', await fits(h)); await h.screenshot({ path: OUT + '/17_휴대폰목록.png' }); await h.getByRole('button', { name: '해님로 경계측량' }).click(); await h.getByText('지나온 과정').waitFor(); T('휴대폰 상세 가로 넘침 없음', await fits(h))
const e = await ctx('staff', 1360); await e.goto(s.base + '/docs.html#esign'); await e.waitForURL(/#letter/); T('권한 없는 직원은 메뉴·화면 없음', !(await e.getByText('전자계약').count()))
T('화면 오류 없음', !errs.length, errs.slice(0, 5)); console.log(`통과 ${pass} · 실패 ${fail}`)
await br.close(); await s.stop(); process.exit(fail ? 1 : 0)
