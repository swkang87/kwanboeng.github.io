// esign 본문(연결은 index.ts). 시험 = docs/esign/test/fn_test.mjs
export type Settings = {
  enabled: boolean; from_address: string; notify_to: string; origins: string[]; site_url: string; tsa_url: string | null
  company: string; dept: string; tel: string          // app_settings.esign (config ESIGN 에서 복사)
}
export type Mail = {
  id: string; kind: string; rejects: number; ver: number; contract_id: string; doc_no: string; title: string; party: string; rep: string | null; email: string | null
  deadline: string | null; need: string[]; message: string | null; change_note: string | null; access: boolean; method: string | null; signer: string | null
  sent_path: string | null; sent_sha: string | null; final_path: string | null; final_sha: string | null; start_date: string | null; amount: number | null; has_tsa: boolean
  owner_id: string; owner_email: string | null
}
type State = { state: string; [k: string]: unknown }
export type Deps = {
  apiKey: string
  secret: string                                                        // 링크·번호 암호값을 만드는 비밀키(저장·응답하지 않음)
  fetch: typeof fetch
  settings: () => Promise<Settings | null>
  rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>   // 실패하면 던진다
  put: (path: string, bytes: Uint8Array, type: string) => Promise<void>
  get: (path: string) => Promise<Uint8Array>
  sign: (path: string, seconds: number, download?: string) => Promise<string>
  drop: (paths: string[]) => Promise<void>
  list: (folder: string) => Promise<string[]>                            // 폴더 안 모든 파일(한 단계 아래 포함)
  push: (contractId: string, payload: Record<string, unknown>) => Promise<void>
  code: () => string                                                    // 6자리 번호
  base64: (b: Uint8Array) => string
  later: (p: Promise<unknown>) => void
  sleep: (ms: number) => Promise<void>
}

const GAP_MS = 600                              // Resend 초당 2건 제한
const MAX_JSON = 20000
const MAX_STAMP = 2 * 1048576, MAX_SCAN = 15 * 1048576, MAX_ATT = 10 * 1048576, MAX_BODY = 25 * 1048576
const MAX_ATTACH_MAIL = 7 * 1048576             // 이보다 큰 완료본은 메일에 붙이지 않는다
const STAFF = ['replied', 'change', 'locked', 'expired', 'unsigned', 'done_us']
const DOC: Record<string, string> = { biz: '사업자등록증', bank: '통장사본', proxy: '위임장' }

const enc = new TextEncoder()
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
async function hmac(secret: string, text: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(text)))
}
export async function sha256(b: Uint8Array): Promise<string> { return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource))) }
// 링크 값 = 계약 id . 몇 번째 링크 . 서명(추측 불가). 다시 보내면 숫자가 올라가 옛 링크가 막힌다. 서버에는 저장하지 않는다
export async function makeToken(secret: string, id: string, ver: number): Promise<string> {
  const sig = await hmac(secret, `esign-link|${id}|${ver}`)
  return `${id.replace(/-/g, '')}.${ver}.${btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')}`
}
export async function readToken(secret: string, t: unknown): Promise<{ id: string; ver: number } | null> {
  const m = /^([0-9a-f]{32})\.(\d{1,6})\.[A-Za-z0-9_-]{43}$/.exec(typeof t === 'string' ? t : '')
  if (!m) return null
  const id = m[1].replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'), want = await makeToken(secret, id, Number(m[2]))
  let diff = want.length ^ (t as string).length
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ (t as string).charCodeAt(i)
  return diff === 0 ? { id, ver: Number(m[2]) } : null
}
const codeHash = async (secret: string, id: string, code: string) => hex(await hmac(secret, `esign-code|${id}|${code}`))

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c])
}
const line = (v: unknown, n: number) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim().slice(0, n)
const day = (d: string | null) => { const m = /^\d{4}-(\d\d)-(\d\d)/.exec(d ?? ''); return m ? `${+m[1]}월 ${+m[2]}일` : '' }

const at = (b: Uint8Array, s: string) => [...s].every((c, k) => b[k] === c.charCodeAt(0))
function kindOf(b: Uint8Array): { ext: string; type: string } | null {
  if (at(b, '\xff\xd8\xff')) return { ext: 'jpg', type: 'image/jpeg' }
  if (at(b, '\x89PNG')) return { ext: 'png', type: 'image/png' }
  if (new TextDecoder('latin1').decode(b.subarray(0, 1024)).includes('%PDF-')) return { ext: 'pdf', type: 'application/pdf' }
  return null
}

async function readBody(req: Request, max: number): Promise<Uint8Array | null> {
  const parts: Uint8Array[] = []; let n = 0
  if (!req.body) return new Uint8Array()
  const rd = req.body.getReader()
  for (;;) {
    const { done, value } = await rd.read()
    if (done) break
    n += value.length
    if (n > max) { await rd.cancel().catch(() => {}); return null }
    parts.push(value)
  }
  const out = new Uint8Array(n); let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}

/* ── 메일 ── */
type Parts = { subject: string; hello?: string; lines: string[]; quote?: string | null; box?: [string, string][]; button?: [string, string]; big?: string; foot?: string[] }
function render(p: Parts) {
  const font = "font-family:'Malgun Gothic','Apple SD Gothic Neo',sans-serif;"
  const html = `<!doctype html><html><body style="margin:0;padding:20px 12px;background:#f1f5f9;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #dde3ef;border-radius:8px;${font}color:#0d1e3a;font-size:15px;line-height:1.7;"><tr><td style="padding:26px 26px 24px;">` +
    (p.hello ? `<p style="margin:0 0 12px;">${esc(p.hello)}</p>` : '') +
    p.lines.map((x) => `<p style="margin:0 0 12px;">${esc(x)}</p>`).join('') +
    (p.quote ? `<div style="margin:4px 0 16px;padding:12px 16px;border-left:3px solid #1d4ed8;background:#f4f6fb;word-break:break-word;">${esc(p.quote).replace(/\n/g, '<br>')}</div>` : '') +
    (p.big ? `<p style="margin:8px 0 16px;font-size:32px;font-weight:700;letter-spacing:8px;">${esc(p.big)}</p>` : '') +
    (p.box ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 18px;background:#f4f6fb;border-radius:6px;font-size:14px;">${p.box.map(([k, v], i, a) => `<tr><td style="padding:${i ? 4 : 12}px 12px ${i === a.length - 1 ? 12 : 4}px 16px;color:#5a6a82;white-space:nowrap;vertical-align:top;width:1%;">${esc(k)}</td><td style="padding:${i ? 4 : 12}px 16px ${i === a.length - 1 ? 12 : 4}px 0;word-break:break-all;">${esc(v)}</td></tr>`).join('')}</table>` : '') +
    (p.button ? `<p style="margin:0 0 18px;"><a href="${esc(p.button[1])}" style="display:block;padding:14px;background:#1d4ed8;color:#fff;text-align:center;text-decoration:none;font-weight:700;border-radius:7px;">${esc(p.button[0])}</a></p>` : '') +
    (p.foot ?? []).map((x) => `<p style="margin:0 0 4px;font-size:13px;color:#5a6a82;">${esc(x)}</p>`).join('') + '</td></tr></table></body></html>'
  const text = [p.hello, ...p.lines, p.quote, p.big, ...(p.box ?? []).map(([k, v]) => k + ': ' + v), p.button ? p.button[0] + ': ' + p.button[1] : '', ...(p.foot ?? [])].filter(Boolean).join('\n\n')
  return { subject: p.subject.slice(0, 180), html, text }
}
export function buildMail(s: Settings, m: Mail, link: string, attached: boolean) {
  const need = m.need.map((k) => DOC[k]), desk = s.site_url + '/docs.html#esign/' + m.contract_id
  const who = [m.party, m.rep].filter(Boolean).join(' ') + ' 님, 안녕하세요.'
  const contact = [s.company, s.dept, s.tel].filter(Boolean).join(' ')
  const mine = { foot: ['문의: ' + contact] }
  const box: [string, string][] = [['계약', m.title], ['번호', m.doc_no]]
  const ask: [string, string][] = [...box, ['회신 기한', day(m.deadline)], ...(need.length ? [['준비할 서류', need.join(', ')] as [string, string]] : [])]
  const signFoot = [...(m.access ? ['계약서를 열 때 필요한 확인번호는 담당자가 따로 알려 드립니다.'] : []), '회원 가입이나 로그인은 필요 없습니다. 이 메일을 다른 사람에게 전달하지 마세요.', ...mine.foot]
  const staff = (subject: string, lines: string[], quote?: string | null) => render({ subject: `[전자계약] ${subject} · ${m.party} · ${m.title}`, lines, quote, box: [...box, ['상대 회사', m.party]], button: ['ERP에서 보기', desk] })
  switch (m.kind) {
    case 'invite': return render({ subject: `[${s.company}] 계약서를 확인해 주세요 · ${m.title}`, hello: who, lines: ['저희 도장을 찍은 계약서를 보내 드립니다. 읽어 보시고 도장을 찍어 회신해 주세요.'], quote: m.message, box: ask, button: ['계약서 보고 도장 찍기', link], foot: signFoot })
    case 'again': return render({ subject: `[${s.company}] 계약서를 다시 보내 드립니다 · ${m.title}`, hello: who, lines: ['계약서를 다시 보내 드립니다. 앞서 받으신 메일의 링크는 이제 열리지 않으니 아래 단추를 눌러 주세요.'], quote: m.message, box: ask, button: ['계약서 보고 도장 찍기', link], foot: signFoot })
    case 'remind': return render({ subject: `[${s.company}] 계약서 회신 기한이 ${day(m.deadline)}입니다 · ${m.title}`, hello: who, lines: ['보내 드린 계약서의 회신을 기다리고 있습니다. 이미 회신하셨다면 이 메일은 무시해 주세요.'], box: ask, button: ['계약서 보고 도장 찍기', link], foot: signFoot })
    case 'done_them': return render({ subject: `[${s.company}] 계약이 완료되었습니다 · ${m.title}`, hello: who, lines: ['보내 주신 회신을 확인했고, 계약이 완료되었습니다.', attached ? '완료된 계약서를 붙여 드립니다. 이 파일이 원본이니 보관해 주세요.' : '완료된 계약서는 파일이 커서 담당자가 따로 보내 드립니다.'], box: [...box, ['파일 확인값', m.final_sha ?? '']], foot: [`받은 파일이 원본인지는 ${s.site_url}/verify.html 에서 확인할 수 있습니다.`, ...mine.foot] })
    case 'done_us': return render({ subject: `[전자계약] 계약 완료 · ${m.party} · ${m.title}`, lines: ['계약이 완료되었습니다.' + (attached ? ' 완료본을 붙여 드리니 회사 보관함에도 저장해 주세요.' : ' 파일이 커서 붙이지 못했으니 ERP에서 받아 주세요.'), ...(m.method === 'paper' ? ['종이에 찍은 계약입니다. 종이 원본을 받으면 ERP에서 「원본 받음」을 눌러 주세요.'] : [])], box: [...box, ['상대 회사', m.party], ['파일 확인값', m.final_sha ?? '']], button: ['ERP에서 보기', desk] })
    case 'replied': return staff('회신이 왔습니다', ['상대가 도장을 찍어 회신했습니다. 도장과 서류를 보고, 원래 알던 번호로 전화해 확인한 뒤 완료해 주세요.'])
    case 'change': return staff('고쳐 달라는 의견이 왔습니다', ['상대가 아래 내용을 고쳐 달라고 했습니다.'], m.change_note)
    case 'locked': return staff('번호를 여러 번 틀려 잠겼습니다', ['번호를 5번 틀려 링크를 잠갔습니다. 상대에게 본인이 한 것인지 확인한 뒤 다시 보내 주세요.'])
    case 'expired': return staff('회신 기한이 지났습니다', ['기한까지 회신이 없어 링크를 닫았습니다. 계속 진행하려면 다시 보내 주세요.'])
    case 'unsigned': return staff('일 시작일까지 계약이 끝나지 않았습니다', [`계약서에 적힌 시작일(${day(m.start_date)})이 되었지만 아직 계약이 완료되지 않았습니다.`])
  }
  throw new Error('kind')
}
const PUSH: Record<string, string> = { replied: '계약 회신이 왔습니다', change: '계약 수정 요청이 왔습니다', locked: '계약 링크가 잠겼습니다', expired: '계약 회신 기한이 지났습니다', unsigned: '계약이 아직 끝나지 않았습니다' }

async function post(d: Deps, s: Settings, to: string, mail: { subject: string; html: string; text: string }, key: string, attachments?: { filename: string; content: string }[]) {
  const res = await d.fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: 'Bearer ' + d.apiKey, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify({ from: `${s.company.replace(/[",<>\\\r\n]/g, ' ').trim()} <${s.from_address}>`, to: [to], reply_to: s.notify_to, ...mail, ...(attachments ? { attachments } : {}) }),
  })
  const j = await res.json().catch(() => ({}))
  return { ok: res.ok, id: j.id ?? null, error: res.ok ? null : `${res.status} ${String(j.name ?? '').slice(0, 60)}` }   // 오류 문구에는 주소가 들어올 수 있어 코드만
}

/* ── 외부 시각 확인(RFC 3161): 확인값만 보낸다. 실패해도 계약은 그대로 ── */
export function tsaRequest(shaHex: string): Uint8Array {
  const h = Uint8Array.from(shaHex.match(/../g)!, (x) => parseInt(x, 16))
  return new Uint8Array([0x30, 0x39, 0x02, 0x01, 0x01, 0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01, 0x05, 0x00, 0x04, 0x20, ...h, 0x01, 0x01, 0xff])
}
async function timestamp(d: Deps, s: Settings, m: Mail): Promise<void> {
  if (!s.tsa_url || m.has_tsa || !m.final_sha) return
  try {
    const res = await d.fetch(s.tsa_url, { method: 'POST', headers: { 'Content-Type': 'application/timestamp-query' }, body: tsaRequest(m.final_sha) as BodyInit, signal: AbortSignal.timeout(6000) })
    const b = new Uint8Array(await res.arrayBuffer())
    if (res.ok && b.length < 20000 && /^30(8[12])?(..){1,2}30..020100/.test(hex(b.subarray(0, 12))) && hex(b).includes(m.final_sha)) await d.rpc('esign_x_tsa', { p_id: m.contract_id, p_tsa: d.base64(b) })
  } catch { /* 보조 기록이라 넘어간다 */ }
}

async function sendOne(d: Deps, s: Settings, m: Mail): Promise<boolean> {
  const done = (ok: boolean, id: string | null, error: string | null, reject = false) => d.rpc('esign_x_mailed', { p_id: m.id, p_ok: ok, p_mail_id: id, p_error: error, p_reject: reject })
  try {
    const final = m.kind.startsWith('done'), check = final ? [m.final_path, m.final_sha] : m.kind === 'invite' || m.kind === 'again' ? [m.sent_path, m.sent_sha] : null
    let attachments: { filename: string; content: string }[] | undefined
    if (check) {
      // 보관함의 실제 파일로 확인값을 다시 계산한다. 화면이 적어 준 값과 다르면 내보내지 않는다
      const b = await d.get(check[0]!)
      if (await sha256(b) !== check[1]) { await done(false, null, 'hash'); return false }
      if (final && b.length <= MAX_ATTACH_MAIL) attachments = [{ filename: `${m.doc_no}_${m.title}`.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 100) + '.pdf', content: d.base64(b) }]
      if (final) await timestamp(d, s, m)
    }
    const staff = STAFF.includes(m.kind), to = staff ? m.owner_email || s.notify_to : m.email
    if (!to) { await done(false, null, 'no address'); return false }
    const link = staff ? '' : `${s.site_url}/sign.html#${await makeToken(d.secret, m.contract_id, m.ver)}`
    const r = await post(d, s, to, buildMail(s, m, link, !!attachments), `esign-${m.id}-${m.rejects}`, attachments)
    await done(r.ok, r.id, r.error, !r.ok)
    if (PUSH[m.kind]) await d.push(m.contract_id, { title: PUSH[m.kind], body: `${m.party} · ${m.title}`, tag: 'esign-' + m.contract_id, url: 'docs.html#esign/' + m.contract_id }).catch(() => {})
    return r.ok
  } catch {
    await done(false, null, 'network').catch(() => {})
    return false
  }
}
export async function flush(d: Deps, s: Settings) {
  const rows = await d.rpc('esign_x_claim', { p_limit: 5 }) as Mail[]
  let sent = 0
  for (let i = 0; i < rows.length; i++) { if (i) await d.sleep(GAP_MS); if (await sendOne(d, s, rows[i])) sent++ }
  for (const x of await d.rpc('esign_x_purge_due', { p_limit: 10 }) as { id: string; all: boolean; paths: string[] | null }[]) {
    try { const p = x.all ? await d.list(x.id) : x.paths ?? []; if (p.length) await d.drop(p); await d.rpc('esign_x_purged', { p_id: x.id }) } catch { console.error('esign: 파일 지우기 실패(다음에 다시)') }
  }
  return { sent, failed: rows.length - sent }
}

/* ── 요청 ── */
export async function handle(req: Request, d: Deps): Promise<Response> {
  const origin = req.headers.get('Origin') ?? ''
  let s: Settings | null = null
  try { s = await d.settings() } catch { /* 아래에서 안내 */ }
  const allowed = !!s && s.origins.includes(origin)
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin', ...(allowed ? { 'Access-Control-Allow-Origin': origin } : {}) } })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Vary: 'Origin', ...(allowed ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Max-Age': '3600' } : {}) } })
  if (req.method !== 'POST') return reply({ state: 'bad' }, 405)
  if (!s || !s.enabled || !d.apiKey) return reply({ state: 'off' }, 503)

  let b: Record<string, unknown>; const files: Record<string, { name: string; bytes: Uint8Array }> = {}
  try {
    const type = req.headers.get('Content-Type') ?? '', form = type.startsWith('multipart/form-data')
    if (form && !allowed) return reply({ state: 'origin' }, 403)
    const buf = await readBody(req, form ? MAX_BODY : MAX_JSON)
    if (!buf) return reply({ state: 'big' }, 413)
    if (form) {
      const fd = await new Response(buf as BodyInit, { headers: { 'Content-Type': type } }).formData()
      const raw = String(fd.get('data') ?? '')
      if (raw.length > MAX_JSON) return reply({ state: 'big' }, 413)
      b = JSON.parse(raw)
      for (const k of ['stamp', 'scan', 'biz', 'bank', 'proxy']) { const f = fd.get(k); if (f instanceof File) files[k] = { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } }
    } else b = JSON.parse(new TextDecoder().decode(buf))
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Error('shape')
  } catch { return reply({ state: 'bad' }, 400) }

  // 예약·직원 화면이 부르는 메일 보내기. 누가 불러도 이미 정해진 메일을 한 통씩 보낼 뿐이다
  if (b.action === 'flush') { try { return reply({ ok: true, ...(await flush(d, s)) }) } catch { return reply({ error: 'flush' }, 500) } }
  if (!allowed) return reply({ state: 'origin' }, 403)

  try {
    if (b.action === 'verify') return reply(/^[0-9a-f]{64}$/.test(String(b.sha)) ? await d.rpc('esign_x_verify', { p_sha: b.sha }) : { state: 'bad' })
    const tk = await readToken(d.secret, b.t)
    if (!tk) return reply({ state: 'old' })
    const ip = req.headers.get('cf-connecting-ip') ?? (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim(), ua = (req.headers.get('user-agent') ?? '').slice(0, 300)
    const base = { p_id: tk.id, p_ver: tk.ver, p_access: typeof b.access === 'string' && b.access ? b.access.slice(0, 20) : null, p_ip: ip, p_ua: ua }
    const kick = () => d.later(flush(d, s!).catch(() => console.error('esign: 메일 보내기 실패(예약이 다시 보냄)')))

    if (b.action === 'open') {
      const r = await d.rpc('esign_x_open', { ...base, p_view: b.view === true }) as State
      if (r.state === 'locked') kick()
      if (Array.isArray(r.pages)) r.pages = await Promise.all(r.pages.map((p) => d.sign(String(p), 1800)))
      return reply(r)
    }
    if (b.action === 'print') {
      const r = await d.rpc('esign_x_print', base) as State
      return reply(r.state === 'ok' ? { state: 'ok', url: await d.sign(String(r.path), 120, `${r.doc_no}_출력용.pdf`) } : { state: r.state })
    }
    if (b.action === 'change') {
      const r = await d.rpc('esign_x_change', { ...base, p_note: typeof b.note === 'string' ? b.note.slice(0, 2000) : '' }) as State
      kick()
      return reply(r)
    }
    if (b.action === 'code') {
      const code = d.code(), r = await d.rpc('esign_x_code', { ...base, p_hash: await codeHash(d.secret, tk.id, code) }) as State
      if (r.state !== 'ok') return reply({ state: r.state })
      const m = await post(d, s, String(r.email), render({ subject: `[${s.company}] 확인 번호 ${code}`, lines: [`「${r.title}」 계약서를 회신하기 위한 번호입니다. 10분 안에 화면에 넣어 주세요.`], big: code, foot: ['요청한 적이 없으면 이 메일을 무시하고, 번호를 아무에게도 알려 주지 마세요.'] }), `esign-code-${tk.id}-${tk.ver}-${r.n}`).catch(() => ({ ok: false }))
      return reply({ state: m.ok ? 'ok' : 'mail' })
    }
    if (b.action === 'reply') {
      const code = String(b.code ?? ''), method = String(b.method ?? '')
      if (!/^\d{6}$/.test(code)) return reply({ state: 'bad' })
      const p_hash = await codeHash(d.secret, tk.id, code)
      const pre = await d.rpc('esign_x_reply', { ...base, p_hash, p_reply: null }) as State     // 파일을 받아 두기 전에 번호부터
      if (pre.state !== 'ok') { if (pre.state === 'locked') kick(); return reply(pre) }
      const rand = hex(crypto.getRandomValues(new Uint8Array(8))), put: [string, Uint8Array, string][] = [], meta: { kind: string; path: string; name: string }[] = []
      let stamp: string | null = null, scan: string | null = null
      for (const [k, f] of Object.entries(files)) {
        const t = kindOf(f.bytes), max = k === 'stamp' ? MAX_STAMP : k === 'scan' ? MAX_SCAN : MAX_ATT
        if (!t || (k === 'stamp' && t.ext !== 'png') || (k === 'scan' && t.ext !== 'pdf')) return reply({ state: 'file', which: k })
        if (f.bytes.length > max) return reply({ state: 'big', which: k })
        const path = `${tk.id}/${DOC[k] ? 'att/' : ''}${k}-${rand}.${t.ext}`
        if (k === 'stamp') { if (method === 'paper') continue; stamp = path } else if (k === 'scan') { if (method !== 'paper') continue; scan = path } else meta.push({ kind: k, path, name: line(f.name, 100) || DOC[k] })
        put.push([path, f.bytes, t.type])
      }
      const clean = () => d.drop(put.map((x) => x[0])).catch(() => {})
      let r: State
      try {
        for (const [p, x, t] of put) await d.put(p, x, t)
        r = await d.rpc('esign_x_reply', { ...base, p_hash, p_reply: { method, signer: line(b.signer, 60), title: line(b.title, 60), is_rep: b.is_rep === true, agree: b.agree === true, consent: Array.isArray(b.consent) ? b.consent.slice(0, 10).map((x) => line(x, 200)) : [], stamp, scan, files: meta } }) as State
      } catch (e) { await clean(); throw e }
      if (r.state !== 'ok') await clean(); else kick()
      return reply(r)
    }
    return reply({ state: 'bad' }, 400)
  } catch { console.error('esign: 처리 실패', String(b.action).slice(0, 20)); return reply({ state: 'error' }, 500) }
}
