// site-visits 함수 시험(가짜 GA4 · 가짜 DB · 시험용으로 그 자리에서 만든 키) — node --experimental-strip-types docs/site-visits/test/fn_test.mjs
import { generateKeyPairSync, createVerify } from 'node:crypto'
import { handle } from '../../../supabase/functions/site-visits/handler.ts'
import * as ga from '../../../supabase/functions/site-visits/ga.ts'

let pass = 0, fail = 0
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ok ? pass++ : fail++
  console.log(`| ${name} | ${JSON.stringify(want)} | ${JSON.stringify(got)} | ${ok ? 'PASS' : 'FAIL'} |`)
}
console.log('| 시나리오 | 기대 | 실제 | 결과 |\n|---|---|---|---|')
const K = (s) => Date.parse(s + '+09:00'), MIN = 60e3
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' })
const EMAIL = 'secret-sa@example.iam.gserviceaccount.com'
const SA = JSON.stringify({ client_email: EMAIL, private_key: pem })

// 기간
const pr = (s) => { const p = ga.periods(K(s)).prevMonth; return p.startDate + '~' + p.endDate }
eq('3월 31일의 지난달 기간(평년)', pr('2026-03-31T10:00:00'), '2026-02-01~2026-02-28')
eq('3월 31일의 지난달 기간(윤년)', pr('2028-03-31T10:00:00'), '2028-02-01~2028-02-29')
eq('1월의 지난달 = 전년 12월', pr('2027-01-15T10:00:00'), '2026-12-01~2026-12-15')
eq('한국시간 00:30 의 오늘(UTC 전날)', ga.periods(K('2026-12-22T00:30:00')).today, '2026-12-22')
eq('최근 7일 = 오늘 포함', ga.periods(K('2026-12-22T09:00:00')).ranges[2], { name: 'last7', startDate: '2026-12-16', endDate: '2026-12-22' })
eq('최근 30일 = 오늘 포함', ga.periods(K('2026-12-22T09:00:00')).last30.startDate, '2026-11-23')
// 유입
for (const [s, w] of [['gemini.google.com', 'ai'], ['chatgpt.com', 'ai'], ['copilot.microsoft.com', 'ai'], ['m.search.naver.com', 'naver'], ['google', 'google'], ['(direct)', 'direct'], ['(not set)', 'etc'], ['bing', 'etc']])
  eq('유입 ' + s, ga.sourceGroup(s), w)

// 가짜 GA4
const R = (rows) => ({ metricHeaders: [{ name: 'x' }], ...(rows.length ? { rows: rows.map(([d, v]) => ({ dimensionValues: (d == null ? [] : [].concat(d)).map(value => ({ value })), metricValues: [{ value: String(v) }] })) } : {}) })
const good = () => ({ reports: [
  R([['last7', 40], ['today', 3], ['month', 120], ['yesterday', 9]]), R([[null, 100]]), R([['20261221', 9], ['20261222', 3]]),
  R([['gemini.google.com', 2], ['google', 10], ['naver.com', 5], ['(direct)', 7], ['bing', 1]]), R([['month', 4]]) ] })
const PAGES = R([['/service-permit.html', 30], ['/', 20], ['/index.html', 15], ['/a', 5], ['/b', 4], ['/c', 3], ['/d', 2]])
function world(o = {}) {
  const w = { t: K('2026-12-22T10:00:00'), row: null, token: 0, batch: 0, pages: 0, mode: 'ok', bodies: [], who: 'ok', id: '123456', sa: SA, reports: good(), ...o }
  w.call = async (body, hdr = { Authorization: 'Bearer x' }) => {
    const res = await handle(new Request('http://x', { method: 'POST', headers: hdr, body: body ? JSON.stringify(body) : undefined }), {
      propertyId: w.id, saJson: w.sa, now: () => w.t, access: async () => w.who, read: async () => w.row, write: async (r) => { w.row = r },
      fetch: async (u, i) => {
        if (String(u).includes('/token')) { w.token++; w.assertion = i.body.get('assertion'); return Response.json(w.mode === 'token' ? { error: 'invalid_grant', error_description: EMAIL } : { access_token: 'TOKEN-ABC' }, { status: w.mode === 'token' ? 400 : 200 }) }
        w.bodies.push(JSON.parse(i.body))
        if (String(u).endsWith(':batchRunReports')) { w.batch++; if (w.mode === 'net') throw new Error('boom ' + EMAIL); return Response.json(w.mode === 'down' ? { error: { message: 'denied ' + EMAIL } } : w.reports, { status: w.mode === 'down' ? 403 : 200 }) }
        w.pages++; return w.mode === 'pages' ? Response.json({}, { status: 500 }) : Response.json(PAGES)
      } })
    const text = await res.text(); w.texts = (w.texts || '') + text
    return { status: res.status, j: JSON.parse(text) }
  }
  return w
}
const logs = []; console.error = (...a) => logs.push(a.join(' '))
const all = []
const W = (o) => { const w = world(o); all.push(w); return w }

// 권한
let w = W(); eq('권한: 토큰 없음', (await w.call(null, {})).status, 401)
w = W({ who: 'login' }); eq('권한: 비로그인 토큰', (await w.call()).status, 401)
w = W({ who: 'denied' }); eq('권한: system 없음 → 403, GA4 호출 0', [(await w.call()).status, w.token], [403, 0])
w = W(); eq('권한: system 있음', (await w.call()).status, 200)
// 설정
w = W({ sa: '' }); let r = await w.call(); eq('비밀값 없음 → 200 configured:false, 호출 0', [r.status, r.j.configured, w.token], [200, false, 0])
w = W({ id: 'G-ABC123' }); r = await w.call(); eq('측정 ID 를 넣음 → 오류 안내, 호출 0', [r.status, r.j.configured, /숫자/.test(r.j.error), w.token], [200, true, true, 0])
w = W({ sa: '{bad' }); r = await w.call(); eq('JSON 깨짐 → 오류 안내', [r.status, /키를 읽지/.test(r.j.error), r.j.data], [200, true, null])
// 값
w = W(); r = await w.call(); const d = r.j.data
eq('기간별 방문자(행 순서와 무관)', d.users, { today: 3, yesterday: 9, last7: 40, month: 120 })
eq('체험하기 — 없는 기간은 0', d.games, { today: 0, yesterday: 0, last7: 0, month: 4 })
eq('지난달 같은 기간', d.prevMonth, { users: 100, startDate: '2026-11-01', endDate: '2026-11-22' })
eq('일별 30개 · 빈 날 0', [d.daily.length, d.daily[0], d.daily[28].users, d.daily[29]], [30, { date: '2026-11-23', users: 0 }, 9, { date: '2026-12-22', users: 3 }])
eq('유입 합계', d.sources, [{ key: 'naver', sessions: 5 }, { key: 'google', sessions: 10 }, { key: 'direct', sessions: 7 }, { key: 'ai', sessions: 2 }, { key: 'etc', sessions: 1 }])
eq('첫 화면 합치기(20+15) → 상위 5개', d.pages, [{ path: '/', views: 35 }, { path: '/service-permit.html', views: 30 }, { path: '/a', views: 5 }, { path: '/b', views: 4 }, { path: '/c', views: 3 }])
eq('호출 = 토큰 1 · batch 1(보고서 5) · runReport 1', [w.token, w.batch, w.bodies.find(b => b.requests).requests.length, w.pages], [1, 1, 5, 1])
const [h, c, s] = w.assertion.split('.'), claim = JSON.parse(Buffer.from(c, 'base64url'))
eq('JWT 서명 맞음 · 읽기 전용 scope 만', [createVerify('RSA-SHA256').update(h + '.' + c).verify(publicKey, s, 'base64url'), claim.scope], [true, 'https://www.googleapis.com/auth/analytics.readonly'])
w = W({ reports: { reports: [R([]), R([]), R([]), R([]), R([])] } }); r = await w.call()
eq('자료 0건 → 0(실패 아님)', [r.j.error, r.j.data.users.today, r.j.data.prevMonth.users, r.j.data.note], [null, 0, 0, null])
w = W({ mode: 'pages' }); r = await w.call(); eq('페이지 보고서만 실패 → null + 안내', [r.j.data.users.today, r.j.data.pages, r.j.data.note], [3, null, '일부 숫자를 받지 못했어요.'])
w = W({ reports: { reports: good().reports.slice(0, 1) } }); r = await w.call(); eq('보고서 빠짐 → 0 이 아니라 null', [r.j.data.games.today, r.j.data.prevMonth.users, r.j.data.daily, r.j.data.sources], [null, null, null, null])
// 캐시
w = W(); await w.call(); w.t += 59 * MIN; await w.call(); eq('59분 뒤 다시 부르지 않음', w.batch, 1)
w.t += 2 * MIN; await w.call(); eq('61분 뒤 새로 받음', w.batch, 2)
w.t += 9 * MIN; await w.call({ force: true }); eq('force 9분 → 안 받음', w.batch, 2)
w.t += 2 * MIN; await w.call({ force: true }); eq('force 11분 → 받음', w.batch, 3)
w = W({ t: K('2026-12-22T23:50:00') }); await w.call(); w.t += 20 * MIN; r = await w.call(); eq('자정이 지나면 1시간 안이어도 새로 받음', [w.batch, r.j.data.today], [2, '2026-12-23'])
// 실패
w = W(); await w.call(); const first = w.row.fetched_at; w.mode = 'down'; w.t += 70 * MIN; r = await w.call()
eq('실패 → 마지막 값 + 기준 시각 + 문구', [r.status, r.j.stale, r.j.data.users.month, r.j.fetchedAt === first, /권한/.test(r.j.error)], [200, true, 120, true, true])
w.t += 4 * MIN; r = await w.call({ force: true }); eq('실패 뒤 4분 force → 안 부름, 마지막 값', [w.batch, r.j.stale, r.j.data.users.month], [2, true, 120])
w.mode = 'ok'; w.t += 2 * MIN; r = await w.call(); eq('실패 뒤 6분 → 다시 받음, 오류 지움', [w.batch, r.j.stale, w.row.last_error], [3, false, null])
for (const m of ['token', 'net', 'down']) { w = W({ mode: m }); r = await w.call(); eq(`실패(${m}) · 마지막 값 없음 → 문구만`, [r.status, r.j.data, r.j.fetchedAt, !!r.j.error], [200, null, null, true]) }
// 비밀
const dump = all.map(x => x.texts + JSON.stringify(x.row)).join('') + logs.join('')
eq('응답·로그·캐시에 메일·토큰·키 없음', [EMAIL, 'TOKEN-ABC', 'PRIVATE KEY', pem.split('\n')[1]].map(x => dump.includes(x)), [false, false, false, false])
console.log(`\nPASS ${pass} · FAIL ${fail}`); process.exit(fail ? 1 : 0)
