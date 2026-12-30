// contact-inquiry 본문(연결은 index.ts). 시험 = docs/contact/test/fn_test.mjs
export type Settings = { enabled: boolean; mail_to: string[]; from_address: string; from_name: string; origins: string[] }
export type Row = {
  id: string; created_at: string; topic: string; location: string | null; message: string; name: string
  phone: string | null; email: string | null; from_page: string | null; rejects: number
}
export type Deps = {
  apiKey: string
  fetch: typeof fetch
  settings: () => Promise<Settings | null>
  submit: (p: Record<string, string>, ip: string) => Promise<{ status: string }>
  claim: (limit: number) => Promise<Row[]>
  done: (id: string, patch: Record<string, unknown>) => Promise<void>
  later: (p: Promise<unknown>) => void      // 응답을 먼저 돌려주고 메일은 뒤에서
  sleep: (ms: number) => Promise<void>
}

const EMAIL = /^[^\s@<>(),;:"\\[\]]+@[^\s@<>(),;:"\\[\]]+\.[^\s@<>(),;:"\\[\]]+$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MIN_FILL_MS = 3000
const GAP_MS = 600                          // Resend 초당 2건 제한
const MAX_BODY = 20000

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c])
}
const line = (v: unknown) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim()
const para = (v: unknown) => (typeof v === 'string' ? v : '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim()

export function check(b: Record<string, unknown>): { ok: true; value: Record<string, string> } | { ok: false; error: string } {
  const v = {
    client_id: line(b.client_id), topic: line(b.topic), location: line(b.location), message: para(b.message),
    name: line(b.name), phone: line(b.phone), email: line(b.email), from_page: line(b.from_page).slice(0, 200),
  }
  const bad = (error: string) => ({ ok: false as const, error })
  if (!UUID.test(v.client_id)) return bad('화면을 새로 연 뒤 다시 보내 주세요.')
  if (!v.topic || v.topic.length > 40) return bad('문의 분야를 골라 주세요.')
  if (v.message.length < 5) return bad('문의 내용을 적어 주세요.')
  if (v.message.length > 4000) return bad('문의 내용은 4,000자까지 적을 수 있습니다.')
  if (!v.name || v.name.length > 80) return bad('이름 또는 회사명을 적어 주세요.')
  if (v.location.length > 200) return bad('대상지 위치는 200자까지 적을 수 있습니다.')
  if (!v.phone && !v.email) return bad('전화번호나 메일 주소 중 하나는 적어 주세요.')
  const digits = v.phone.replace(/\D/g, '').length
  if (v.phone && (v.phone.length > 40 || digits < 8 || digits > 15)) return bad('전화번호를 다시 확인해 주세요.')
  if (v.email && (v.email.length > 200 || !EMAIL.test(v.email))) return bad('메일 주소를 다시 확인해 주세요.')
  if (b.agree_collect !== true || b.agree_overseas !== true) return bad('개인정보 동의 두 가지를 확인해 주세요.')
  return { ok: true, value: v }
}

function when(iso: string): string {
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'long', timeStyle: 'short' }).format(new Date(iso))
}

export function buildMail(s: Settings, r: Row) {
  const subject = ['[홈페이지 문의] ' + r.topic, r.location, r.name].filter(Boolean).join(' · ').slice(0, 150)
  const tel = r.phone ? r.phone.replace(/[^\d+]/g, '') : ''
  const rows: [string, string, string][] = [
    ['분야', r.topic, esc(r.topic)],
    ['이름·회사', r.name, esc(r.name)],
    ['전화', r.phone || '적지 않음', r.phone ? `<a href="tel:${esc(tel)}" style="color:#1b3a6b;font-weight:700;">${esc(r.phone)}</a>` : '적지 않음'],
    ['메일', r.email || '적지 않음', r.email ? `<a href="mailto:${esc(r.email)}" style="color:#1b3a6b;">${esc(r.email)}</a>` : '적지 않음'],
    ['대상지', r.location || '적지 않음', esc(r.location || '적지 않음')],
    ['보고 온 페이지', r.from_page || '알 수 없음', esc(r.from_page || '알 수 없음')],
    ['접수', when(r.created_at), esc(when(r.created_at))],
  ]
  const note = r.email
    ? '이 메일에 「답장」하면 문의한 분에게 바로 갑니다.'
    : '메일 주소를 남기지 않은 문의입니다. 답장은 전달되지 않으니 전화로 연락해 주세요.'
  const html = '<!doctype html><html><body style="margin:0;padding:20px 12px;background:#f1f5f9;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#fff;border:1px solid #dde3ef;border-radius:8px;font-family:\'Malgun Gothic\',\'Apple SD Gothic Neo\',sans-serif;color:#0d1e3a;font-size:15px;line-height:1.7;">' +
    '<tr><td style="padding:22px 24px 6px;font-size:18px;font-weight:700;">홈페이지에서 새 문의가 왔습니다</td></tr>' +
    `<tr><td style="padding:0 24px 14px;font-size:13px;color:#5a6a82;">${esc(note)}</td></tr>` +
    `<tr><td style="padding:0 24px;"><div style="padding:16px 18px;background:#f4f6fb;border-radius:6px;word-break:break-word;">${esc(r.message).replace(/\n/g, '<br>')}</div></td></tr>` +
    '<tr><td style="padding:14px 24px 24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;">' +
    rows.map(([k, , h]) => `<tr><td style="padding:7px 12px 7px 0;color:#5a6a82;white-space:nowrap;vertical-align:top;width:1%;">${k}</td><td style="padding:7px 0;word-break:break-word;">${h}</td></tr>`).join('') +
    '</table></td></tr></table></body></html>'
  const text = ['홈페이지에서 새 문의가 왔습니다', note, '', r.message, '', ...rows.map(([k, t]) => k + ': ' + t)].join('\n')
  return { from: `${s.from_name} <${s.from_address}>`, to: s.mail_to, reply_to: r.email || s.mail_to[0], subject, html, text }
}

async function send(d: Deps, s: Settings, r: Row): Promise<boolean> {
  try {
    const res = await d.fetch('https://api.resend.com/emails', {
      method: 'POST',
      // 같은 문의가 겹쳐 불려도 한 통. 분명히 거절된 뒤에만 새 키로 다시 보낸다
      headers: { Authorization: 'Bearer ' + d.apiKey, 'Content-Type': 'application/json', 'Idempotency-Key': `contact-${r.id}-${r.rejects}` },
      body: JSON.stringify(buildMail(s, r)),
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok) {
      await d.done(r.id, { mail_status: 'sent', sent_at: new Date().toISOString(), mail_id: data.id ?? null, last_error: null })
      return true
    }
    // 오류 문구에는 주소가 들어올 수 있어 코드만 남긴다
    await d.done(r.id, { mail_status: 'failed', rejects: r.rejects + 1, last_error: `${res.status} ${String(data.name ?? '').slice(0, 60)}` })
  } catch {
    await d.done(r.id, { mail_status: 'failed', last_error: 'network' }).catch(() => {})   // 남기지 못해도 예약 작업이 다시 집는다
  }
  return false
}

export async function flush(d: Deps, s: Settings): Promise<{ sent: number; failed: number }> {
  const rows = await d.claim(5)
  let sent = 0
  for (let i = 0; i < rows.length; i++) {
    if (i) await d.sleep(GAP_MS)
    if (await send(d, s, rows[i])) sent++
  }
  return { sent, failed: rows.length - sent }
}

export async function handle(req: Request, d: Deps): Promise<Response> {
  const origin = req.headers.get('Origin') ?? ''
  let s: Settings | null = null
  try { s = await d.settings() } catch { /* 아래에서 안내 */ }
  const allowed = !!s && s.origins.includes(origin)
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', Vary: 'Origin', ...(allowed ? { 'Access-Control-Allow-Origin': origin } : {}) },
  })
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { Vary: 'Origin', ...(allowed
      ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Max-Age': '3600' } : {}) } })
  }
  if (req.method !== 'POST') return reply({ error: 'POST 만 됩니다.' }, 405)
  if (!s || !s.enabled || !d.apiKey) return reply({ error: '지금은 온라인 접수를 할 수 없습니다. 전화로 문의해 주세요.' }, 503)

  let b: Record<string, unknown>
  try {
    const raw = await req.text()
    if (raw.length > MAX_BODY) return reply({ error: '내용이 너무 깁니다.' }, 413)
    b = JSON.parse(raw)
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Error('shape')
  } catch { return reply({ error: '요청 형식이 올바르지 않습니다.' }, 400) }

  // 예약 작업의 다시 보내기. 누가 불러도 저장된 문의를 회사 메일로 보낼 뿐이라(건마다 한 통 · 하루 상한) 인증이 없다
  if (b.action === 'flush') {
    try { return reply({ ok: true, ...(await flush(d, s)) }) } catch { return reply({ error: 'flush' }, 500) }
  }

  if (!allowed) return reply({ error: '홈페이지에서만 보낼 수 있습니다.' }, 403)
  // 숨은 칸을 채웠거나 열자마자 보낸 것 = 자동 프로그램. 사람이 걸렸을 때를 위해 성공인 척하지 않는다
  if (line(b.website) || !(Number(b.elapsed) >= MIN_FILL_MS)) {
    return reply({ error: '자동 전송으로 보여 접수하지 못했습니다. 잠시 뒤 다시 보내시거나 전화로 문의해 주세요.' }, 400)
  }
  const c = check(b)
  if (!c.ok) return reply({ error: c.error }, 400)

  const ip = req.headers.get('cf-connecting-ip') ?? (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim()
  let r: { status: string }
  try { r = await d.submit(c.value, ip) } catch { return reply({ error: '접수하지 못했습니다. 잠시 뒤 다시 보내시거나 전화로 문의해 주세요.' }, 500) }
  if (r.status !== 'ok') {
    return reply({ error: r.status === 'rate' ? '짧은 시간에 여러 번 보내셨습니다. 잠시 뒤 다시 보내시거나 전화로 문의해 주세요.'
      : '지금은 온라인 접수가 많습니다. 전화로 문의해 주세요.' }, 429)
  }
  d.later(flush(d, s).catch(() => console.error('contact-inquiry: 메일 보내기 실패(예약 작업이 다시 보냄)')))
  return reply({ ok: true })
}
