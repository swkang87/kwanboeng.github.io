// site-visits — 권한 → 캐시 → GA4 순서(시험할 수 있게 DB·시계·GA4 를 밖에서 받는다)
import { fetchVisits, GaError, kstDate } from './ga.ts'

export const TTL_MS = 60 * 60e3         // 캐시 유지
export const FORCE_MS = 10 * 60e3       // 「새로 보기」도 이 시간 안에는 다시 부르지 않음
export const RETRY_MS = 5 * 60e3        // 실패 뒤 대기(force 포함)

export type Row = { property_id: string; payload: any; fetched_at: string | null; last_error: string | null; last_error_at: string | null }
export type Deps = {
  propertyId: string
  saJson: string
  now: () => number
  fetch: typeof fetch
  access: (auth: string) => Promise<'ok' | 'login' | 'denied' | 'error'>   // 로그인 + has_perm('system')
  read: (id: string) => Promise<Row | null>
  write: (row: Row) => Promise<void>
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

export async function handle(req: Request, d: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const auth = req.headers.get('Authorization') || ''
    const who = auth.startsWith('Bearer ') ? await d.access(auth) : 'login'
    if (who === 'login') return json(401, { error: '로그인이 필요해요.' })
    if (who === 'denied') return json(403, { error: '시스템 화면 권한이 있는 사람만 볼 수 있어요.' })
    if (who !== 'ok') return json(500, { error: '권한을 확인하지 못했어요.' })

    const id = d.propertyId.trim()
    if (!id || !d.saJson.trim()) return json(200, { configured: false, fetchedAt: null, stale: false, error: null, data: null })
    const out = (row: Row | null, error: string | null) =>
      json(200, { configured: true, fetchedAt: row?.payload ? row.fetched_at : null, stale: !!error, error, data: row?.payload ?? null })
    if (!/^\d+$/.test(id)) return out(null, 'GA4 속성 ID는 숫자여야 해요(G-로 시작하는 측정 ID가 아니에요).')

    let body: any = {}
    try { body = await req.json() } catch { /* 빈 몸 */ }
    const force = body?.force === true

    const now = d.now()
    const row = await d.read(id)
    // 날짜가 바뀌면 「오늘」이 어제 숫자가 되므로 1시간 안이어도 새로 받는다
    const age = row?.payload && row.fetched_at && row.payload.today === kstDate(now) ? now - Date.parse(row.fetched_at) : Infinity
    if (row && age < (force ? FORCE_MS : TTL_MS)) return out(row, null)
    if (row?.last_error_at && now - Date.parse(row.last_error_at) < RETRY_MS)
      return out(row, row.last_error || 'GA4에서 숫자를 받지 못했어요.')

    try {
      const payload = await fetchVisits(d.fetch, id, d.saJson, now)
      const next: Row = { property_id: id, payload, fetched_at: new Date(now).toISOString(), last_error: null, last_error_at: null }
      await d.write(next)
      return out(next, null)
    } catch (e) {
      const msg = e instanceof GaError ? e.message : 'GA4에서 숫자를 받지 못했어요.'
      console.error('site-visits fetch failed:', msg)       // 정해진 문구만(원문·키 없음)
      const next: Row = { property_id: id, payload: row?.payload ?? null, fetched_at: row?.fetched_at ?? null, last_error: msg, last_error_at: new Date(now).toISOString() }
      await d.write(next)
      return out(next, msg)
    }
  } catch (e) {
    console.error('site-visits error:', (e as Error)?.name || 'unknown')
    return json(500, { error: '방문자 숫자를 불러오지 못했어요.' })
  }
}
