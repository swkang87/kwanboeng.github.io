// node docs/contact/test/ui_test.js [캡처 폴더] — 가짜 서버로 문의 화면 확인(실제 접수·발송 없음)
const { chromium } = require('playwright'), fs = require('fs'), path = require('path')
const ROOT = path.resolve(__dirname, '../../..'), OUT = process.argv[2], H = 'https://kwanboeng.com'
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp' }
let pass = 0, fail = 0
const t = (n, ok, x = '') => { ok ? pass++ : fail++; if (!ok) console.log('FAIL', n, x) }
;(async () => {
  const b = await chromium.launch()
  await Promise.all([1440, 768, 390, 360].map(async (W) => {
    const mode = { r: 'ok' }, sent = [], errs = []
    const c = await b.newContext({ viewport: { width: W, height: W < 700 ? 800 : 900 }, deviceScaleFactor: 2, isMobile: W < 700, hasTouch: W < 700 })
    await c.route('**/*', async (r) => {
      const u = new URL(r.request().url())
      if (u.origin === H) {
        let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f += 'index.html'
        return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: MIME[path.extname(f)] || 'application/octet-stream' }) : r.fulfill({ status: 404 })
      }
      if (u.pathname === '/functions/v1/contact-inquiry') {
        if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': H, 'Access-Control-Allow-Headers': 'content-type' } })
        sent.push(r.request().postDataJSON())
        if (mode.r === 'down') return r.abort()
        await new Promise((x) => setTimeout(x, 200))
        const [st, body] = mode.r === 'rate' ? [429, { error: '짧은 시간에 여러 번 보내셨습니다.' }] : [200, { ok: true }]
        return r.fulfill({ status: st, json: body, headers: { 'Access-Control-Allow-Origin': H } })
      }
      if (/jsdelivr|fonts\.g/.test(u.host)) return r.continue().catch(() => {})
      return r.abort()
    })
    const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message))
    const shot = (n) => OUT && p.screenshot({ path: `${OUT}/${n}_${W}.png`, fullPage: true })
    const wide = () => p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    await p.goto(H + '/guide-underground.html'); await p.click('.pg-cta-btn'); await p.waitForURL('**/contact.html')
    t(W + ' 분야 미리 고름', await p.locator('input[name=topic]:checked').inputValue() === '지하안전평가·지반')
    t(W + ' 가로 넘침', await wide() <= 0, await wide())
    if (W === 390 || W === 1440) await p.waitForTimeout(800), await shot('문의하기')
    await p.click('#go')
    t(W + ' 빈칸 막음', !sent.length && await p.locator('.er.on').count() === 4, await p.locator('.er.on').count())
    if (W === 390) await shot('빈칸안내')
    await p.fill('#message', '지하 2층 굴착입니다. 평가 대상인지 궁금합니다.'); await p.fill('#name', '홍길동'); await p.fill('#phone', '12')
    t(W + ' 전화 확인', /전화번호를 다시/.test(await p.textContent('#e-contact')))
    await p.fill('#phone', '010-0000-0000'); await p.fill('#email', 'a@b')
    t(W + ' 메일 확인', /메일 주소를 다시/.test(await p.textContent('#e-contact')))
    await p.fill('#email', ''); await p.check('#a1'); await p.check('#a2')
    t(W + ' 안내 사라짐', await p.locator('.er.on').count() === 0)
    mode.r = 'down'; await p.click('#go'); await p.waitForSelector('.msg.on')
    t(W + ' 끊김 = 글 유지', await p.inputValue('#name') === '홍길동' && await p.isEnabled('#go'))
    if (W === 390) await shot('접수실패')
    mode.r = 'rate'; await p.click('#go'); await p.waitForFunction(() => /여러 번/.test(document.querySelector('#msg').textContent))
    mode.r = 'ok'; await p.click('#go'); await p.evaluate(() => document.getElementById('f').requestSubmit()); await p.waitForSelector('#done', { state: 'visible' })
    t(W + ' 두 번 눌러도 한 번', sent.length === 3, sent.length)
    t(W + ' 같은 번호', new Set(sent.map((s) => s.client_id)).size === 1)
    const s = sent[2]; t(W + ' 보낸 값', s.from_page === '지하안전평가 안내' && s.agree_collect === true && s.agree_overseas === true && s.website === '' && s.elapsed > 0)
    const ga = await p.evaluate(() => JSON.stringify(Array.from(window.dataLayer || []).map((x) => Array.from(x))))
    t(W + ' 통계', ga.includes('generate_lead') && !ga.includes('홍길동') && !ga.includes('010-'))
    if (W === 390) await shot('접수완료')
    await p.goto(H + '/contact.html?topic=repair'); t(W + ' 주소로 고름', await p.locator('input[name=topic]:checked').inputValue() === '옹벽·보수보강 설계')
    await p.goto(H + '/privacy.html'); t(W + ' 처리방침 넘침', await wide() <= 0); if (W === 390) await shot('처리방침')
    await p.goto(H + '/index.html'); t(W + ' 첫 화면 넘침', await wide() <= 0, await wide())
    t(W + ' 첫 화면 연결', await p.locator('a[href="contact.html"]').count() === 4 && await p.locator('footer a[href="privacy.html"]').count() === 1)
    if (OUT && (W === 390 || W === 1440)) { await p.locator('#contact').scrollIntoViewIfNeeded(); await p.waitForTimeout(900); await p.locator('#contact').screenshot({ path: `${OUT}/첫화면연락처_${W}.png` }) }
    await p.goto(H + '/videos/'); t(W + ' 영상 쪽 연결', await p.locator('a[href="/contact.html"]').count() >= 2 && await p.locator('a[href="/privacy.html"]').count() === 1)
    t(W + ' 오류 없음', !errs.length, errs.join()); await c.close()
  }))
  await b.close(); console.log(`pass ${pass} fail ${fail}`); process.exit(fail ? 1 : 0)
})()
