// Supabase Edge Function: contact-inquiry — 홈페이지 문의(contact.html)를 저장하고 회사 메일로 보낸다. verify_jwt = false(방문자는 로그인하지 않음).
//   요청 { client_id, topic, location, message, name, phone, email, from_page, agree_collect, agree_overseas, elapsed, website } → { ok:true } 또는 { error }
//        파일이 있으면 multipart/form-data: data = 위 JSON, file = 파일들. 비공개 보관함 contact-files 에 두었다가 메일에 붙여 보내고 며칠 뒤 지운다(지우기도 flush)
//   요청 { action:'flush' } — 못 보낸 문의 다시 보내기(예약 작업 contact-mail, 10분마다)
// 설정(받는 메일·보내는 주소·허용 홈페이지·하루 상한) = 표 contact_settings. 비밀값 = RESEND_API_KEY(급여 알림과 같은 것).
// 방문자 이름·연락처·내용은 응답·로그에 남기지 않는다.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { encodeBase64 } from 'jsr:@std/encoding@1/base64'
import { handle, type Row, type Settings } from './handler.ts'

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void }

const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', key, { auth: { autoRefreshToken: false, persistSession: false } })

const bucket = () => db.storage.from('contact-files')
const must = <T>(r: { data: T; error: unknown }): NonNullable<T> => { if (r.error || r.data == null) throw new Error('storage'); return r.data as NonNullable<T> }

// 접속 주소는 날마다 바뀌는 암호값으로만 남긴다(횟수 세기용)
async function hashIp(ip: string): Promise<string> {
  const enc = new TextEncoder()
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', k, enc.encode(new Date().toISOString().slice(0, 10) + '|' + ip))
  return Array.from(new Uint8Array(sig).slice(0, 16), (x) => x.toString(16).padStart(2, '0')).join('')
}

Deno.serve((req) => handle(req, {
  apiKey: Deno.env.get('RESEND_API_KEY') ?? '',
  fetch,
  settings: async () => {
    const { data, error } = await db.from('contact_settings').select('enabled, mail_to, from_address, from_name, origins').eq('id', 1).maybeSingle()
    if (error) throw new Error('settings')
    return data as Settings | null
  },
  submit: async (p, ip) => {
    const { data, error } = await db.rpc('contact_submit', { p, p_ip_hash: await hashIp(ip) })
    if (error) { console.error('contact-inquiry submit:', error.code); throw new Error('submit') }
    return data
  },
  claim: async (limit) => {
    const { data, error } = await db.rpc('contact_mail_claim', { p_limit: limit })
    if (error) { console.error('contact-inquiry claim:', error.code); throw new Error('claim') }
    return (data ?? []) as Row[]
  },
  done: async (id, patch) => {
    const { error } = await db.from('contact_inquiries').update(patch).eq('id', id)
    if (error) { console.error('contact-inquiry done:', error.code); throw new Error('done') }
  },
  put: async (path, bytes) => { must(await bucket().upload(path, bytes, { contentType: 'application/octet-stream', upsert: true })) },
  get: async (path) => new Uint8Array(await must(await bucket().download(path)).arrayBuffer()),
  drop: async (folder) => {
    const list = must(await bucket().list(folder))
    if (list.length) must(await bucket().remove(list.map((f) => folder + '/' + f.name)))
  },
  stale: async () => {
    const { data, error } = await db.rpc('contact_files_due', { p_limit: 20 })
    if (error) throw new Error('stale')
    return (data ?? []) as { id: string; client_id: string }[]
  },
  base64: encodeBase64,
  later: (p) => { EdgeRuntime.waitUntil(p) },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
}))
