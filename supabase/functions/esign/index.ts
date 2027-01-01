// Supabase Edge Function: esign — 전자계약(간편 서명). verify_jwt = false(상대방은 로그인하지 않음).
//   상대방 화면(sign.html · verify.html) 요청 { action: open | print | change | code | reply | verify, t: 링크 값, access: 확인번호, ... } → { state, ... }
//   { action:'flush' } — 줄 선 메일 보내기 + 지울 파일 지우기(직원 화면의 DB 함수와 예약 esign-tick 이 부름)
// 링크 값·번호는 저장하지 않고 비밀키로 계산한 값과 맞춰 본다(handler.ts). 판정은 모두 DB 함수 esign_x_*(service_role 만)가 한다.
// 비밀값 = RESEND_API_KEY(급여 알림·문의와 같은 것) · Supabase 기본값. 이름·메일·번호는 로그에 남기지 않는다.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { encodeBase64 } from 'jsr:@std/encoding@1/base64'
import { handle, type Settings } from './handler.ts'
import { sendPush } from './webpush.ts'

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void }
const url = Deno.env.get('SUPABASE_URL') ?? '', key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
const box = () => db.storage.from('esign')
const must = <T>(r: { data: T; error: unknown }): NonNullable<T> => { if (r.error || r.data == null) throw new Error('storage'); return r.data as NonNullable<T> }
const rpc = async (fn: string, args: Record<string, unknown>) => {
  const { data, error } = await db.rpc(fn, args)
  if (error) { console.error('esign rpc:', fn, error.code); throw new Error(fn) }
  return data
}

Deno.serve((req) => handle(req, {
  apiKey: Deno.env.get('RESEND_API_KEY') ?? '', secret: key, fetch, rpc,
  settings: async () => {
    const [a, b] = await Promise.all([
      db.from('esign_settings').select('enabled, from_address, notify_to, origins, site_url, tsa_url').eq('id', 1).maybeSingle(),
      db.from('app_settings').select('esign').eq('id', 1).maybeSingle(),
    ])
    if (a.error || b.error) throw new Error('settings')
    const c = b.data?.esign
    return a.data && c?.company ? { ...a.data, company: c.company, dept: c.dept ?? '', tel: c.tel ?? '' } as Settings : null
  },
  put: async (path, bytes, type) => { must(await box().upload(path, bytes, { contentType: type, upsert: false })) },
  get: async (path) => new Uint8Array(await must(await box().download(path)).arrayBuffer()),
  sign: async (path, seconds, download) => must(await box().createSignedUrl(path, seconds, download ? { download } : undefined)).signedUrl,
  drop: async (paths) => { must(await box().remove(paths)) },
  list: async (folder) => {
    const out: string[] = []
    for (const f of [folder, folder + '/att']) for (const x of must(await box().list(f, { limit: 1000 }))) if (x.id) out.push(f + '/' + x.name)
    return out
  },
  push: async (id, payload) => {
    const t = await rpc('esign_x_push_targets', { p_id: id }) as { sub_id: string; endpoint: string; p256dh: string; auth: string }[]
    const v = t.length ? await rpc('push_vapid_get', {}) as { public?: string; private?: string } | null : null
    if (!v?.public || !v.private) return
    const ok: string[] = [], gone: string[] = [], fail: string[] = []
    for (const x of t) {
      const r = await sendPush(x, payload, { publicKey: v.public, privateJwk: v.private, subject: Deno.env.get('PUSH_SUBJECT') || url }, { ttl: 86400, urgency: 'high' })
      ;(r.status >= 200 && r.status < 300 ? ok : r.status === 404 || r.status === 410 ? gone : fail).push(x.sub_id)
    }
    await rpc('push_mark', { p_ok: ok, p_gone: gone, p_fail: fail })
  },
  // 치우침 없는 6자리
  code: () => { const a = new Uint32Array(1); do crypto.getRandomValues(a); while (a[0] >= 4294000000); return String(a[0] % 1000000).padStart(6, '0') },
  base64: encodeBase64,
  later: (p) => { EdgeRuntime.waitUntil(p) },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
}))
