// 서버 기능 시험(화면 없이). node docs/esign/test/fn_test.mjs <node_modules> <PG host> <PG port> <db>
import { start } from './server.mjs'
import { createHash } from 'node:crypto'
import { makeToken, readToken, tsaRequest } from '../../../supabase/functions/esign/handler.ts'
const [nm, pgHost, pgPort, db] = process.argv.slice(2)
let pass = 0, fail = 0; const t = (n, ok, x = '') => { ok ? pass++ : fail++; if (!ok) console.log('FAIL', n, JSON.stringify(x)) }
const s = await start({ nm, pgHost, pgPort: +pgPort, db, company: '예시종합기술(주)' })
const PDF = Buffer.from('%PDF-1.7 시험'), JPG = Buffer.from([255, 216, 255, 224, 1, 2]), PNG = Buffer.from('\x89PNG\r\n\x1a\n시험', 'latin1'), sha = (b) => createHash('sha256').update(b).digest('hex')
const call = async (b, o = {}) => { const form = b instanceof FormData; const r = await fetch(s.base + '/functions/v1/esign', { method: 'POST', headers: { origin: o.origin ?? s.base, ...(form ? {} : { 'content-type': 'application/json' }) }, body: form ? b : typeof b === 'string' ? b : JSON.stringify(b) }); const j = await r.json(); j.http = r.status; return j }
const put = async (p, b) => { s.files.set(p, b); await s.q("insert into storage.objects (bucket_id, name) values ('esign', $1)", [p]) }
const P = { title: '시험 <b>측량</b>', party_name: '가나측량(주)', party_rep: '홍길동', party_email: 'hong@example.com', need: ['biz', 'bank'], days: 14, spots: [{ who: 'us', page: 1, x: .6, y: .8, w: .1 }, { who: 'them', page: 1, x: .2, y: .8, w: .1 }] }
async function sent(access = null, more = {}, bad) {
  const id = await s.as('team', 'esign_save', { p_id: null, p: { ...P, ...more } }); await put(id + '/src.pdf', PDF); await put(id + '/sent.pdf', PDF); await put(id + '/p1.jpg', JPG)
  await s.as('team', 'esign_save', { p_id: id, p: { ...P, ...more, src_path: id + '/src.pdf' } })
  await s.as('admin', 'esign_send', { p_id: id, p_sent: id + '/sent.pdf', p_sha: bad || sha(PDF), p_pages: [id + '/p1.jpg'], p_access: access })
  const m = s.mails.at(-1); return { id, t: /sign\.html#([\w.-]+)/.exec(m?.text || '')?.[1] }
}
const lastCode = () => /\b(\d{6})\b/.exec(s.mails.at(-1).subject)[1]
const form = (d, f) => { const x = new FormData(); x.append('data', JSON.stringify(d)); for (const [k, b, n] of f) x.append(k, new Blob([b]), n || k); return x }
const R = (tk, code, more = {}) => ({ action: 'reply', t: tk, code, method: 'photo', signer: '홍길동', title: '대표', is_rep: true, agree: true, consent: ['읽음'], ...more })
const F = [['stamp', PNG], ['biz', JPG, '사업자.jpg'], ['bank', PDF, '통장.pdf']]

let c = await sent(), r
let m = s.mails.at(-1)
t('초대 메일', m.to[0] === 'hong@example.com' && m.from === '예시종합기술(주) <contact@kwanboeng.com>', m.from)
t('메일 글 꾸며 넣기 막음', m.html.includes('시험 &lt;b&gt;측량') && !m.html.includes('<b>측량'))
t('링크 값을 DB 에 안 남김', !JSON.stringify(await s.q('select * from esign_contracts')).includes(c.t.split('.')[2]) && !JSON.stringify(await s.q('select * from esign_events')).includes(c.t.split('.')[2]))
t('다른 계약으로 바꾼 링크', (await call({ action: 'open', t: crypto.randomUUID().replace(/-/g, '') + c.t.slice(32) })).state === 'old')
t('번째를 바꾼 링크', (await call({ action: 'open', t: c.t.replace('.1.', '.2.') })).state === 'old' && (await call({ action: 'open', t: '' })).state === 'old' && (await call({ action: 'open' })).state === 'old')
t('다른 홈페이지에서', (await call({ action: 'open', t: c.t }, { origin: 'https://x.com' })).http === 403)
t('형식 오류', (await call('{')).http === 400 && (await call({ action: 'zz', t: c.t })).http === 400 && (await call('x'.repeat(30000))).http === 413)
r = await call({ action: 'open', t: c.t }); t('열기만 = 쪽 그림 없음·열람 아님', r.state === 'ok' && !r.pages && !(await s.q('select opened_at from esign_contracts where id = $1', [c.id]))[0].opened_at)
r = await call({ action: 'open', t: c.t, view: true }); t('보기 = 쪽 그림, 상대 자리만', r.pages.length === 1 && r.spots.length === 1 && r.spots[0].who === 'them' && !JSON.stringify(r).includes('hong@'))
await call({ action: 'code', t: c.t }); m = s.mails.at(-1); let code = lastCode()
t('번호 메일', m.to[0] === 'hong@example.com' && m.html.includes(code)); t('번호 원문을 안 남김', !(await s.q('select code_hash h from esign_contracts where id = $1', [c.id]))[0].h.includes(code))
t('1분 안 다시', (await call({ action: 'code', t: c.t })).state === 'wait')
const wrong = code === '000000' ? '000001' : '000000'
r = await call(form(R(c.t, wrong), F)); t('틀린 번호 = 파일도 안 받음', r.state === 'code_wrong' && r.left === 4 && ![...s.files.keys()].some((k) => k.includes('/stamp-')))
t('그림 아닌 도장', (await call(form(R(c.t, code), [['stamp', Buffer.from('<svg>')], ...F.slice(1)]))).state === 'file')
t('통장사본 없이', (await call(form(R(c.t, code), F.slice(0, 2)))).state === 'bad' && ![...s.files.keys()].some((k) => k.includes('/stamp-')))
t('위임장 없이', (await call(form(R(c.t, code, { is_rep: false }), F))).state === 'bad'); t('동의 없이', (await call(form(R(c.t, code, { agree: false }), F))).state === 'bad')
s.opt.putFail = true; t('올리기 실패', (await call(form(R(c.t, code), F))).state === 'error'); s.opt.putFail = false
r = await call(form(R(c.t, code), F)); m = s.mails.at(-1)
t('회신', r.state === 'ok' && s.files.has((await s.q('select stamp_path p from esign_contracts where id = $1', [c.id]))[0].p), r)
t('담당자 메일·알림', m.to[0] === 't@x.kr' && m.subject.includes('회신이 왔습니다') && s.pushes.at(-1).url.endsWith(c.id), m.to)
t('두 번 회신', (await call(form(R(c.t, code), F))).state === 'replied')
const att = (await s.q('select files f from esign_contracts where id = $1', [c.id]))[0].f; t('첨부 이름·경로', att.length === 2 && att[0].name === '사업자.jpg' && att.every((x) => x.path.includes('/att/')), att)
// 완료
const FIN = Buffer.from('%PDF-1.7 완료본'); await put(c.id + '/final.pdf', FIN)
s.opt.tsa = async (b) => { s.tsaReq = b; const h = Buffer.from(b).subarray(24, 56); return new Response(Buffer.concat([Buffer.from([0x30, 0x82, 0x00, 0x40, 0x30, 0x03, 0x02, 0x01, 0x00, 0x30]), h])) }
await s.as('team', 'esign_complete', { p_id: c.id, p_final: c.id + '/final.pdf', p_sha: sha(FIN), p_checks: { name: true, phone: true, account: true, how: '전화' } })
const two = s.mails.slice(-2); t('양쪽에 완료본', two.map((x) => x.to[0]).sort().join() === 'hong@example.com,t@x.kr' && two.every((x) => Buffer.from(x.attachments[0].content, 'base64').equals(FIN) && x.html.includes(sha(FIN))), two.map((x) => x.to))
t('첨부 서류는 메일에 없음', two.every((x) => x.attachments.length === 1)); t('시각 확인 저장', !!(await s.q('select tsa from esign_contracts where id = $1', [c.id]))[0].tsa)
t('원본 확인', (await call({ action: 'verify', sha: sha(FIN) })).state === 'final' && (await call({ action: 'verify', sha: sha(Buffer.from('x')) })).state === 'none' && (await call({ action: 'verify', sha: 'x' })).state === 'bad')
t('원본 확인에 이름 없음', !JSON.stringify(await call({ action: 'verify', sha: sha(FIN) })).includes('가나')); t('완료 뒤 링크', (await call({ action: 'open', t: c.t, view: true })).state === 'done')
// 바뀐 파일은 보내지 않음
let n = s.mails.length; const c2 = await sent(null, {}, 'f'.repeat(64)); t('확인값이 다른 계약서는 안 보냄', s.mails.length === n && (await s.q('select last_error e from esign_mails where contract_id = $1', [c2.id]))[0].e === 'hash')
// 확인번호 · 잠김
const c3 = await sent('4321'); r = await call({ action: 'open', t: c3.t, view: true }); t('확인번호 전', r.state === 'access' && !r.pages); t('확인번호 안내', s.mails.at(-1).text.includes('확인번호'))
for (let i = 0; i < 4; i++) r = await call({ action: 'open', t: c3.t, view: true, access: '1111' }); t('틀린 확인번호', r.state === 'access_wrong')
t('맞는 확인번호', (await call({ action: 'open', t: c3.t, view: true, access: '4321' })).state === 'ok'); r = await call({ action: 'open', t: c3.t, view: true, access: '1111' })
t('5번 틀리면 잠김', r.state === 'locked' && (await call({ action: 'open', t: c3.t, view: true, access: '4321' })).state === 'locked'); t('잠김 알림', s.mails.at(-1).subject.includes('잠겼'))
// 다시 보내기 · 수정 요청 · 회수 · 기한
await s.as('team', 'esign_resend', { p_id: c3.id, p_days: 7, p_message: '다시 부탁드립니다', p_email: null }); const t3 = /sign\.html#([\w.-]+)/.exec(s.mails.at(-1).text)[1]
t('다시 보내면 옛 링크 막힘', t3 !== c3.t && (await call({ action: 'open', t: c3.t, access: '4321' })).state === 'old' && (await call({ action: 'open', t: t3, access: '4321' })).message === '다시 부탁드립니다')
t('수정 요청', (await call({ action: 'change', t: t3, access: '4321', note: '2쪽 기간을 고쳐 주세요' })).state === 'ok' && s.mails.at(-1).text.includes('2쪽 기간을') && (await call({ action: 'change', t: t3, access: '4321', note: 'x' })).state === 'again')
t('출력용', (await call({ action: 'print', t: t3, access: '4321' })).url.includes('/sent.pdf') && (await call({ action: 'print', t: t3 })).state === 'access')
await s.as('team', 'esign_recall', { p_id: c3.id, p_reason: null }); r = await call({ action: 'open', t: t3, access: '4321' }); t('회수', r.state === 'recalled' && !r.title)
const c4 = await sent(); await s.q("update esign_contracts set deadline = (now() at time zone 'Asia/Seoul')::date - 1 where id = $1", [c4.id]); t('기한 지남', (await call({ action: 'open', t: c4.t, view: true })).state === 'expired' && (await call({ action: 'code', t: c4.t })).state === 'expired')
// 90일 뒤 정리: 파일까지
await s.q("update esign_contracts set deadline = current_date - 100 where id = $1", [c4.id]); await s.flush(); const g = (await s.q('select * from esign_contracts where id = $1', [c4.id]))[0]
t('90일 뒤 정리', ![...s.files.keys()].some((k) => k.startsWith(c4.id)) && g.party_email === null && g.files_state === 'gone' && !(JSON.stringify(await s.q('select * from esign_events where contract_id = $1', [c4.id])).includes('hong@')))
// 메일 거절 → 새 키로 다시
s.opt.mail = 422; const before = s.mails.length; await sent(); s.opt.mail = 200; await s.q("update esign_mails set next_try_at = now() - interval '1 minute' where status = 'failed'"); await s.flush(); t('거절된 메일 다시', s.mails.slice(before).some((x) => /-1$/.test(x.key)))
const big = form(R(c.t, '123456'), [['stamp', PNG], ['biz', Buffer.concat([JPG, Buffer.alloc(26 * 1048576)])]]); t('너무 큰 요청', (await call(big).catch(() => ({ http: 413 }))).http === 413)
t('꺼짐', await (async () => { await s.q('update esign_settings set enabled = false'); const x = await call({ action: 'open', t: c.t }); await s.q('update esign_settings set enabled = true'); return x.state === 'off' })())
t('시각 확인 요청 모양', tsaRequest('ab'.repeat(32)).length === 59 && !!(await readToken('k', await makeToken('k', c.id, 3))) && !(await readToken('k2', await makeToken('k', c.id, 3))))
console.log(`통과 ${pass} · 실패 ${fail}`); await s.stop(); process.exit(fail ? 1 : 0)
