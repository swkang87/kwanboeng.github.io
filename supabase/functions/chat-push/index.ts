// Supabase Edge Function: chat-push — 프로젝트 대화 새 메시지 웹 푸시 (2026-12-12, 관보ERP 3.0.0)
//
// 호출자 인증 (verify_jwt = false — 아래에서 직접 확인한다. 연차 알림 leave-push 와 같은 방식·같은 토큰)
//   · DB 트리거(chat_messages_push → pg_net): x-hook-token 헤더 → DB 함수 push_hook_ok 로 Vault(leave_push_token) 값과 대조
//       action 'chat' {message_id} : 그 메시지의 알림 대상(chat_push_targets — 참여자(방 나간 사람·글쓴이 제외) + 멘션 대상) 기기에 알림
//   · 그 밖의 호출(로그인 사용자 포함)은 모두 401. 화면이 직접 부르는 기능은 없다.
// 트리거는 app_settings.chat.push 가 true 일 때만 부른다(3.0.0 공개 전 = false → 이 함수가 불리지 않음).
// 알림 내용 = 제목「[관리번호] 용역명」(멘션이면 앞에 「@」) · 내용「이름: 글」(파일이면 📎 파일 이름).
//   app_settings.chat.preview = false 이면 글 내용을 넣지 않는다(「○○ 님의 새 메시지」).
//   tag = 방마다 하나(같은 방 알림은 겹쳐 보임), 누르면 chat.html#p=<용역 id>. 앱 아이콘 숫자(badge)는 건드리지 않는다(연차 결재 수 그대로).
// 결과: 성공 → last_success_at, 410·404(사라진 구독) → 삭제, 그 밖 실패 → fail_count (push_mark — 연차 알림과 같은 함수)
// 비밀키는 Vault(push_vapid_private)에만 있고 service_role 함수 push_vapid_get 으로만 읽는다. 외부 라이브러리 없음(webpush.ts — leave-push 와 같은 파일).
// 필요한 값: Supabase 기본 SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY. 선택 PUSH_SUBJECT(VAPID 연락처, 없으면 SUPABASE_URL). 새 비밀값 없음.

import { sendPush, type PushSub } from './webpush.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

const URL_ = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const SUBJECT = Deno.env.get('PUSH_SUBJECT') || URL_

async function rpc(fn: string, args: Record<string, unknown>): Promise<{ data: any; error: string | null }> {
  const res = await fetch(URL_ + '/rest/v1/rpc/' + fn, {
    method: 'POST',
    headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  })
  const text = await res.text()
  if (!res.ok) return { data: null, error: res.status + ' ' + text.slice(0, 200) }
  try { return { data: text ? JSON.parse(text) : null, error: null } } catch { return { data: text, error: null } }
}

async function vapid(): Promise<{ publicKey: string; privateJwk: string; subject: string } | null> {
  const { data, error } = await rpc('push_vapid_get', {})
  if (error || !data || !data.public || !data.private) return null
  return { publicKey: data.public, privateJwk: data.private, subject: SUBJECT }
}

// 글자 수 자르기(한글 포함 — 코드 포인트 기준)
function cut(s: string, n: number): string {
  const a = Array.from(String(s || '').replace(/\s+/g, ' ').trim())
  return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join('')
}

// 알림 제목·내용(회사 값 없음 — 용역명·관리번호·이름은 DB 값)
export function chatPayload(m: any, preview: boolean, mention: boolean) {
  const room = (m.mgmt_no ? '[' + m.mgmt_no + '] ' : '') + (m.project || '')
  const title = (mention ? '@ ' : '') + cut(room, 40)
  const who = m.author || '직원'
  let text: string
  if (!preview) {
    text = mention ? who + ' 님이 회원님을 불렀습니다' : who + ' 님의 새 메시지'
  } else if (m.kind === 'file') {
    const n = Number(m.files) || 0
    const name = m.file_name || '파일'
    text = who + ': 📎 ' + (n > 1 ? name + ' 외 ' + (n - 1) + '개' : name) + (m.body ? ' — ' + m.body : '')
  } else {
    text = who + ': ' + (m.body || '')
  }
  return { title, body: cut(text, 120), tag: 'chat-' + m.project_id, url: 'chat.html#p=' + m.project_id }
}

async function deliver(targets: Array<PushSub & { sub_id: string; mention?: boolean }>, payloadFor: (t: any) => unknown) {
  const v = await vapid()
  if (!v) return { sent: 0, error: 'VAPID 키 없음' }
  const ok: string[] = [], gone: string[] = [], fail: string[] = []
  const log: Array<{ status: number }> = []
  for (const t of targets) {
    const r = await sendPush(t, payloadFor(t), v, { ttl: 86400, urgency: 'normal' })
    log.push({ status: r.status })
    if (r.status >= 200 && r.status < 300) ok.push(t.sub_id)
    else if (r.status === 404 || r.status === 410) gone.push(t.sub_id)
    else { fail.push(t.sub_id); console.warn('push 실패', r.status, r.text) }
  }
  if (ok.length || gone.length || fail.length) {
    const m = await rpc('push_mark', { p_ok: ok, p_gone: gone, p_fail: fail })
    if (m.error) console.warn('push_mark 실패', m.error)
  }
  return { sent: ok.length, gone: gone.length, failed: fail.length, statuses: log.map((x) => x.status) }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'POST 만 허용됩니다.' }, 405)

  const hook = req.headers.get('x-hook-token')
  if (!hook) return json({ error: '인증이 필요합니다.' }, 401)
  const { data: okHook, error: hErr } = await rpc('push_hook_ok', { p_token: hook })
  if (hErr || okHook !== true) return json({ error: '인증에 실패했습니다.' }, 401)

  let body: Record<string, unknown> = {}
  try { body = await req.json() } catch { return json({ error: '요청 형식이 올바르지 않습니다.' }, 400) }
  if (String(body.action || '') !== 'chat') return json({ error: '알 수 없는 action 입니다.' }, 400)

  const id = String(body.message_id || '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'message_id 가 올바르지 않습니다.' }, 400)
  const { data, error: tErr } = await rpc('chat_push_targets', { p_message_id: id })
  if (tErr) return json({ error: '대상 조회 실패' }, 500)
  const m = data && data.message
  const targets = (data && data.targets) || []
  if (!m || !targets.length) return json({ sent: 0, targets: 0 })
  const preview = data.preview !== false
  const res = await deliver(targets, (t: any) => chatPayload(m, preview, t.mention === true))
  return json({ targets: targets.length, ...res })
})
