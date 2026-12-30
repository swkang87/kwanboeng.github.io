// node docs/contact/test/fn_test.mjs — 가짜 DB·가짜 메일 서버로 handler.ts 확인(실제 발송 없음)
import { handle, buildMail } from '../../../supabase/functions/contact-inquiry/handler.ts'
let pass = 0, fail = 0
const t = (n, ok, x = '') => { ok ? pass++ : fail++; if (!ok) console.log('FAIL', n, x) }
const O = 'https://kwanboeng.com'
const S = { enabled: true, mail_to: ['to@example.com'], from_address: 'contact@example.com', from_name: '홈페이지 문의', origins: [O] }
const good = { client_id: crypto.randomUUID(), topic: '개발행위허가', location: '김해시', message: '창고를 지으려 합니다.\n약 900㎡입니다.', name: '홍길동',
  phone: '010-0000-0000', email: 'hong@example.com', from_page: '개발행위허가', agree_collect: true, agree_overseas: true, elapsed: 9000, website: '' }
const run = async (body, o = {}) => {
  const log = { submit: [], mail: [], done: [], put: [], drop: [] }, jobs = []
  const rows = o.rows ?? [{ id: 'r1', created_at: '2026-12-31T00:00:00Z', rejects: 0, ...body }]
  let sendBody = typeof body === 'string' ? body : JSON.stringify(body)
  if (o.files) { const fd = new FormData(); fd.append('data', sendBody); for (const [n, x] of o.files) fd.append('file', new File([x], n)); sendBody = fd }
  const res = await handle(new Request('https://f/', { method: o.method ?? 'POST', headers: { Origin: o.origin ?? O, 'cf-connecting-ip': '1.2.3.4' },
    ...(o.method && o.method !== 'POST' ? {} : { body: sendBody }) }), {
    apiKey: o.key ?? 'k', settings: async () => { if (o.setErr) throw 1; return o.s ?? S },
    submit: async (p, ip) => { log.submit.push([p, ip]); if (o.subErr) throw 1; return { status: o.status ?? 'ok', id: 'r1', files_state: o.state ?? (p.files.length ? 'wait' : 'none') } },
    claim: async () => rows, done: async (id, p) => { log.done.push([id, p]) },
    fetch: async (u, i) => { log.mail.push(i); if (o.net) throw new Error('x'); return new Response(JSON.stringify(o.mail === 422 ? { name: 'validation_error', message: 'hong@example.com' } : { id: 'm1' }), { status: o.mail ?? 200 }) },
    put: async (p, x) => { if (o.putErr) throw 1; log.put.push([p, x.length]) }, drop: async (x) => { log.drop.push(x) }, stale: async () => o.stale ?? [],
    get: async () => { if (o.getErr) throw 1; return new Uint8Array([1, 2, 3]) }, base64: (x) => Buffer.from(x).toString('base64'),
    later: (p) => jobs.push(p), sleep: async () => {} })
  await Promise.all(jobs)
  return { st: res.status, h: res.headers, j: await res.json().catch(() => null), log }
}
let r = await run(good)
t('정상', r.st === 200 && r.j.ok && r.log.submit[0][1] === '1.2.3.4' && r.log.done[0][1].mail_status === 'sent')
t('CORS', r.h.get('access-control-allow-origin') === O)
let m = JSON.parse(r.log.mail[0].body)
t('답장 주소', m.reply_to === 'hong@example.com' && m.to[0] === 'to@example.com')
t('제목', m.subject === '[홈페이지 문의] 개발행위허가 · 김해시 · 홍길동', m.subject)
t('키', r.log.mail[0].headers['Idempotency-Key'] === 'contact-r1-0')
t('줄바꿈 유지', m.html.includes('합니다.<br>약') && r.log.submit[0][0].message.includes('\n'))
r = await run({ ...good, topic: '', name: '', location: '', email: '', message: '측량' })
t('연락처와 내용만', r.st === 200 && r.log.submit[0][0].topic === '분야 안 고름' && r.log.submit[0][0].name === '이름 안 적음')
t('사전 요청', (await run('', { method: 'OPTIONS' })).st === 204)
t('사전 요청 다른 곳', !(await run('', { method: 'OPTIONS', origin: 'https://x.com' })).h.get('access-control-allow-origin'))
for (const [n, p, st] of [['숨은 칸', { website: 'x' }, 400], ['너무 빠름', { elapsed: 500 }, 400], ['시간 없음', { elapsed: undefined }, 400],
  ['내용 없음', { message: ' ' }, 400], ['긴 내용', { message: 'a'.repeat(4001) }, 400], ['긴 이름', { name: 'a'.repeat(81) }, 400], ['연락처 없음', { phone: '', email: '' }, 400],
  ['틀린 메일', { email: 'a@b' }, 400], ['메일 끼워넣기', { email: 'a@b.com,c@d.com' }, 400], ['틀린 전화', { phone: '123' }, 400], ['동의 1', { agree_collect: false }, 400],
  ['동의 2', { agree_overseas: 'true' }, 400], ['번호 틀림', { client_id: 'x' }, 400], ['긴 분야', { topic: 'a'.repeat(41) }, 400], ['글자 아님', { message: { a: 1 } }, 400]]) {
  r = await run({ ...good, ...p }); t(n, r.st === st && r.j.error && !r.log.submit.length && !r.log.mail.length, r.st)
}
t('다른 홈페이지', (await run(good, { origin: 'https://x.com' })).st === 403)
t('형식 오류', (await run('{')).st === 400 && (await run('null')).st === 400 && (await run('[]')).st === 400)
t('너무 큼', (await run('x'.repeat(20001))).st === 413)
t('GET', (await run('', { method: 'GET' })).st === 405)
t('꺼짐', (await run(good, { s: { ...S, enabled: false } })).st === 503)
t('설정 오류', (await run(good, { setErr: 1 })).st === 503)
t('저장 실패', (r = await run(good, { subErr: 1 })).st === 500 && !r.log.mail.length)
t('횟수 제한', (r = await run(good, { status: 'rate' })).st === 429 && !r.log.mail.length)
r = await run(good, { mail: 422 }); t('거절 = 접수는 성공', r.st === 200 && r.log.done[0][1].mail_status === 'failed' && r.log.done[0][1].rejects === 1 && !JSON.stringify(r.log.done).includes('hong'))
r = await run(good, { net: 1 }); t('끊김 = 같은 키로 다시', r.st === 200 && r.log.done[0][1].last_error === 'network' && !('rejects' in r.log.done[0][1]))
r = await run({ action: 'flush' }, { origin: '', rows: [{ ...good, id: 'a', created_at: '2026-12-31T00:00:00Z', rejects: 1 }, { ...good, id: 'b', created_at: '2026-12-31T00:00:00Z', rejects: 0 }] })
t('다시 보내기', r.st === 200 && r.j.sent === 2 && r.log.mail[0].headers['Idempotency-Key'] === 'contact-a-1')
r = await run({ ...good, name: '홍\r\nBcc: x@y.com', message: '<script>alert(1)</script>' }); m = JSON.parse(r.log.mail[0].body)
t('꾸며 넣은 코드', !m.html.includes('<script>') && !/[\r\n]/.test(r.log.submit[0][0].name))
m = buildMail(S, { ...good, email: null, id: 'a', created_at: '2026-12-31T00:00:00Z', rejects: 0 })
t('메일 없는 문의', m.reply_to === 'to@example.com' && m.text.includes('전화로 연락'))
const JPG = new Uint8Array([255, 216, 255, 224, 1]), PDF = '%PDF-1.7 x', big = (n) => { const a = new Uint8Array(n); a.set(JPG); return a }
r = await run(good, { files: [['현장 사진.JPG', JPG], ['도면.pdf', PDF]] })
t('첨부 올리기', r.st === 200 && r.log.put.length === 2 && r.log.put[0][0] === good.client_id + '/0.jpg' && r.log.submit[0][0].files[1].name === '도면.pdf' && r.log.done[0][1].files_state === 'held', JSON.stringify(r.j))
for (const [n, f] of [['실행 파일', [['a.exe', 'MZ']]], ['이름만 사진', [['a.jpg', 'MZ']]], ['두 확장자', [['a.pdf.exe', PDF]]], ['확장자 속임', [['a\u202egpj.exe', JPG]]], ['확장자 없음', [['a', JPG]]],
  ['내장 이름', [['a.constructor', JPG]]], ['11개', Array(11).fill(['a.jpg', JPG])], ['합계 초과', [['a.jpg', big(6e6)], ['b.jpg', big(6e6)]]]]) {
  r = await run(good, { files: f }); t(n, (r.st === 400 || r.st === 413) && !r.log.submit.length && !r.log.put.length, r.st)
}
t('첨부 다른 홈페이지', (r = await run(good, { files: [['a.jpg', JPG]], origin: 'https://x.com' })).st === 403 && !r.log.put.length)
r = await run(good, { files: [['../../x/a<b>.jpg', JPG]] }); t('이름 정리', r.log.submit[0][0].files[0].name === '.._.._x_a_b_.jpg' && !r.log.put[0][0].includes('..'), r.log.submit[0]?.[0].files[0].name)
r = await run(good, { files: [['a.jpg', JPG]], putErr: 1 }); t('올리기 실패 = 메일 안 보냄', r.st === 500 && !r.log.mail.length && !r.log.done.length)
r = await run(good, { files: [['a.jpg', JPG]], status: 'files' }); t('보관함 가득', r.st === 429 && /파일을 빼고/.test(r.j.error))
r = await run(good, { files: [['a.jpg', JPG]], state: 'held' }); t('이미 올린 것은 다시 안 올림', r.st === 200 && !r.log.put.length)
const held = { ...good, id: 'a', created_at: '2026-12-31T00:00:00Z', rejects: 0, attempts: 1, files_state: 'held', files: [{ name: '사진.jpg', path: 'c/0.jpg', size: 3 }] }
r = await run({ action: 'flush' }, { rows: [held] }); m = JSON.parse(r.log.mail[0].body)
t('메일에 붙음', m.attachments[0].filename === '사진.jpg' && m.attachments[0].content === 'AQID' && m.text.includes('첨부: 사진.jpg'))
r = await run({ action: 'flush' }, { rows: [held], getErr: 1 }); t('못 읽으면 다시', !r.log.mail.length && r.log.done[0][1].mail_status === 'failed')
r = await run({ action: 'flush' }, { rows: [{ ...held, attempts: 3 }], getErr: 1 }); m = JSON.parse(r.log.mail[0].body); t('끝내 못 읽으면 알림', !m.attachments && m.text.includes('전달되지 않았습니다(사진.jpg)'))
r = await run({ action: 'flush' }, { rows: [], stale: [{ id: 'a', client_id: 'c' }] }); t('며칠 뒤 지움', r.log.drop[0] === 'c' && r.log.done[0][1].files_state === 'gone')
console.log(`pass ${pass} fail ${fail}`); process.exit(fail ? 1 : 0)
