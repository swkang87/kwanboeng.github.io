// Supabase Edge Function: weather (2026-12-10, 홈 대시보드 1차)
// 기상청 「단기예보 조회서비스」(공공데이터포털 VilageFcstInfoService_2.0)를 서버에서 불러 HomeData.getWeather 모양으로 돌려준다.
//   요청 {nx, ny, label} — 격자·이름은 화면의 config.js WEATHER(회사 값은 여기 없음).
//   응답(늘 200) { label, updatedAt, current:{temp, sky, icon}, hourly:[{time, temp, sky, icon, pop}], error }
//     current = 초단기실황(기온·강수형태) + 초단기예보(하늘상태), hourly = 단기예보(다음 정시부터 24시간, 기온·하늘·강수형태·강수확률)
//     받지 못한 값은 null(만들어 넣지 않음). icon = clear | partly | cloudy | rain | snow | sleet | shower
// 캐시: 표 weather_cache(grid 'nx,ny') — 30분 안이면 캐시로 응답. 받기 실패면 6시간 안 캐시를 error 문구와 함께 돌려줌.
// 권한: 로그인 + is_internal_staff()(협력업체·비활성 제외). 서버 키(service_role)로 부르면 시스템 호출(점검용).
// 서비스키 = Secret WEATHER_API_KEY(없으면 DATA_GO_KR_KEY — 같은 공공데이터포털 계정 키). 응답·오류·로그에 키를 넣지 않는다.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const KEY = Deno.env.get('WEATHER_API_KEY') || Deno.env.get('DATA_GO_KR_KEY') || ''
const hide = (s: string) => (KEY ? s.split(KEY).join('****').split(encodeURIComponent(KEY)).join('****') : s)
const API = 'https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/'
const TTL_MS = 30 * 60e3          // 캐시 유지
const STALE_MS = 6 * 3600e3       // 실패 때 돌려줄 수 있는 캐시 나이
const RETRY_MS = 5 * 60e3         // 실패 뒤 다시 부르기까지(기상청에 몰려 부르지 않게)

// ── 한국시간 ───────────────────────────────────────────────
const pad = (n: number) => String(n).padStart(2, '0')
const kst = (t: number) => new Date(t + 9 * 3600e3)      // getUTC* = 한국시간
const ymd = (d: Date) => d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate())
const isoK = (t: number) => {
  const d = kst(t)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+09:00`
}
const hhmmK = (t: number) => { const d = kst(t); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) }

// 단기예보 발표 = 02·05·08·11·14·17·20·23시, 10분 뒤부터 받을 수 있음
function baseVilage(now: number) {
  const k = kst(now), m = k.getUTCHours() * 60 + k.getUTCMinutes()
  for (const h of [23, 20, 17, 14, 11, 8, 5, 2]) if (h * 60 + 10 <= m) return { date: ymd(k), time: pad(h) + '00' }
  return { date: ymd(kst(now - 86400e3)), time: '2300' }
}
// 초단기실황 = 매시 정시 자료(40분쯤 올라옴), 초단기예보 = 매시 30분 발표(45분쯤 올라옴) → 45분 전 시각의 시
function baseUltra(now: number, min: '00' | '30') {
  const k = kst(now - 45 * 60e3)
  return { date: ymd(k), time: pad(k.getUTCHours()) + min }
}

class KmaError extends Error { constructor(msg: string) { super(msg) } }

async function kma(op: string, base: { date: string; time: string }, nx: number, ny: number, rows: number): Promise<any[]> {
  const q = new URLSearchParams({ serviceKey: KEY, pageNo: '1', numOfRows: String(rows), dataType: 'JSON',
    base_date: base.date, base_time: base.time, nx: String(nx), ny: String(ny) })
  let text = ''
  try {
    const res = await fetch(API + op + '?' + q.toString(), { signal: AbortSignal.timeout(15000) })
    text = await res.text()
  } catch (e) {
    throw new KmaError('기상청에 연결하지 못했습니다.' + (e ? ' (' + hide(String((e as Error).message || e)).slice(0, 80) + ')' : ''))
  }
  let body: any = null
  try { body = JSON.parse(text) } catch { /* 키 오류는 XML 로 오기도 한다 */ }
  // 공공데이터포털 게이트웨이 오류(키 미등록 등)는 JSON 이어도 OpenAPI_ServiceResponse 봉투로 온다(2026-12-10 실측, HTTP 403)
  if (!body || !body.response) {
    if (/SERVICE_KEY_IS_NOT_REGISTERED|SERVICE KEY IS NOT REGISTERED/i.test(text))
      throw new KmaError('날씨 서비스키가 기상청 단기예보에 등록(활용신청)되지 않았습니다. 관리자에게 문의해 주세요.')
    if (/LIMITED_NUMBER_OF_SERVICE_REQUESTS/i.test(text)) throw new KmaError('오늘 날씨 조회 한도를 넘었습니다.')
    if (/SERVICE_ACCESS_DENIED|UNREGISTERED_IP/i.test(text)) throw new KmaError('기상청 날씨 서비스 접근이 거부되었습니다(활용신청 확인 필요).')
    throw new KmaError('기상청 응답을 읽지 못했습니다.')
  }
  const code = String(body?.response?.header?.resultCode ?? '')
  if (code === '03') return []                                  // NO_DATA
  if (code !== '00') {
    if (code === '30') throw new KmaError('날씨 서비스키가 기상청 단기예보에 등록(활용신청)되지 않았습니다. 관리자에게 문의해 주세요.')
    if (code === '22') throw new KmaError('오늘 날씨 조회 한도를 넘었습니다.')
    throw new KmaError('기상청 날씨를 받지 못했습니다(코드 ' + code.slice(0, 4) + ').')
  }
  const it = body?.response?.body?.items?.item
  return Array.isArray(it) ? it : []
}

// ── 값 풀이 ────────────────────────────────────────────────
const SKY: Record<string, string> = { '1': '맑음', '3': '구름많음', '4': '흐림' }
const PTY: Record<string, string> = { '1': '비', '2': '비/눈', '3': '눈', '4': '소나기', '5': '빗방울', '6': '빗방울눈날림', '7': '눈날림' }
const PTY_ICON: Record<string, string> = { '1': 'rain', '2': 'sleet', '3': 'snow', '4': 'shower', '5': 'rain', '6': 'sleet', '7': 'snow' }
const SKY_ICON: Record<string, string> = { '1': 'clear', '3': 'partly', '4': 'cloudy' }
const num = (v: unknown) => { const n = Number(v); return v == null || v === '' || !Number.isFinite(n) ? null : n }
function look(sky: string | null, pty: string | null) {
  if (pty && pty !== '0' && PTY[pty]) return { sky: PTY[pty], icon: PTY_ICON[pty] }
  if (sky && SKY[sky]) return { sky: SKY[sky], icon: SKY_ICON[sky] }
  return { sky: null, icon: null }
}
// 예보 항목 → { 'YYYYMMDDHHmm': { 분류: 값 } }
function byTime(items: any[]) {
  const m = new Map<string, Record<string, string>>()
  for (const i of items) {
    const k = String(i.fcstDate) + String(i.fcstTime)
    if (!m.has(k)) m.set(k, {})
    m.get(k)![String(i.category)] = String(i.fcstValue)
  }
  return m
}
const keyToIso = (k: string) => `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}T${k.slice(8, 10)}:${k.slice(10, 12)}:00+09:00`

async function fetchWeather(nx: number, ny: number, now: number) {
  const [nc, uf, vf] = await Promise.allSettled([
    kma('getUltraSrtNcst', baseUltra(now, '00'), nx, ny, 20),
    kma('getUltraSrtFcst', baseUltra(now, '30'), nx, ny, 60),
    kma('getVilageFcst', baseVilage(now), nx, ny, 1000),
  ])
  const all = [nc, uf, vf]
  if (all.every(r => r.status === 'rejected')) throw (nc as PromiseRejectedResult).reason
  const k = kst(now), hourKey = ymd(k) + pad(k.getUTCHours()) + '00'

  // 지금: 기온·강수형태 = 실황, 하늘 = 초단기예보에서 이번 시간(없으면 단기예보)
  let temp: number | null = null, pty: string | null = null, sky: string | null = null
  if (nc.status === 'fulfilled') {
    for (const i of nc.value) {
      if (i.category === 'T1H') temp = num(i.obsrValue)
      if (i.category === 'PTY') pty = String(i.obsrValue)
    }
  }
  const pickSky = (m: Map<string, Record<string, string>>) => {
    const ks = [...m.keys()].filter(x => x >= hourKey && m.get(x)!.SKY).sort()
    return ks.length ? m.get(ks[0])!.SKY : null
  }
  const vm = vf.status === 'fulfilled' ? byTime(vf.value) : new Map<string, Record<string, string>>()
  if (uf.status === 'fulfilled') sky = pickSky(byTime(uf.value))
  if (!sky) sky = pickSky(vm)
  const cur = look(sky, pty)

  // 시간별: 다음 정시부터 24개
  const hourly = [...vm.keys()].filter(x => x > hourKey).sort().slice(0, 24).map(x => {
    const v = vm.get(x)!, l = look(v.SKY ?? null, v.PTY ?? null)
    return { time: keyToIso(x), temp: num(v.TMP), sky: l.sky, icon: l.icon, pop: num(v.POP) }
  })
  const partial = all.filter(r => r.status === 'rejected').length
  return {
    updatedAt: isoK(now),
    current: { temp, sky: cur.sky, icon: cur.icon },
    hourly,
    note: partial ? '일부 날씨 정보를 받지 못했습니다.' : null,
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const auth = req.headers.get('Authorization') || ''
    if (!auth.startsWith('Bearer ')) return json(401, { error: '로그인이 필요합니다.' })
    const url = Deno.env.get('SUPABASE_URL') ?? ''
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { autoRefreshToken: false, persistSession: false } })
    // 시스템 호출 = 서버 키(service_role) — 토큰으로 서버 전용 표(weather_cache, authenticated 권한 없음)를 실제로 읽을 수 있을 때만
    let system = false
    try {
      const tok = auth.slice(7), pl = JSON.parse(atob(tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
      if (pl && pl.role === 'service_role') {
        const t = createClient(url, tok, { auth: { autoRefreshToken: false, persistSession: false } })
        const { error } = await t.from('weather_cache').select('grid', { head: true, count: 'exact' }).limit(1)
        system = !error
      }
    } catch { /* 사용자 토큰 */ }
    if (!system) {
      const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') ?? '', { global: { headers: { Authorization: auth } } })
      const { data: who, error: whoErr } = await caller.auth.getUser()
      if (whoErr || !who?.user) return json(401, { error: '로그인이 필요합니다.' })
      const { data: ok, error: e2 } = await caller.rpc('is_internal_staff')
      if (e2) return json(500, { error: '권한을 확인하지 못했습니다.' })
      if (ok !== true) return json(403, { error: '직원만 볼 수 있습니다.' })
    }

    let body: any = {}
    try { body = await req.json() } catch { /* 빈 몸 */ }
    const nx = Number(body.nx), ny = Number(body.ny)
    const label = String(body.label ?? '').slice(0, 40)
    if (!Number.isInteger(nx) || !Number.isInteger(ny) || nx < 1 || nx > 149 || ny < 1 || ny > 253)
      return json(200, { label, updatedAt: null, current: null, hourly: [], error: '날씨 위치(격자)가 설정되지 않았습니다(config.js WEATHER).' })
    const grid = nx + ',' + ny
    const now = Date.now()

    const { data: row } = await admin.from('weather_cache').select('payload,fetched_at,last_error,last_error_at').eq('grid', grid).maybeSingle()
    const age = row?.fetched_at ? now - Date.parse(row.fetched_at) : Infinity
    const out = (p: any, error: string | null) =>
      json(200, { label, updatedAt: p?.updatedAt ?? null, current: p?.current ?? null, hourly: p?.hourly ?? [], error })
    const staleMsg = () => '최신 날씨를 받지 못해 ' + hhmmK(Date.parse(row!.fetched_at)) + ' 기준 정보입니다.'

    if (row?.payload && age < TTL_MS && !(system && body.force)) return out(row.payload, row.payload.note ?? null)
    if (!KEY) {
      if (row?.payload && age < STALE_MS) return out(row.payload, staleMsg())
      return out(null, '날씨 서비스키가 등록되지 않았습니다. 관리자에게 문의해 주세요.')
    }
    // 방금 실패했으면 다시 부르지 않음
    if (row?.last_error_at && now - Date.parse(row.last_error_at) < RETRY_MS && !(system && body.force)) {
      if (row.payload && age < STALE_MS) return out(row.payload, staleMsg())
      return out(null, row.last_error || '기상청 날씨를 받지 못했습니다.')
    }

    try {
      const p = await fetchWeather(nx, ny, now)
      await admin.from('weather_cache').upsert({ grid, payload: p, fetched_at: new Date(now).toISOString(), last_error: null, last_error_at: null })
      return out(p, p.note)
    } catch (e) {
      const msg = e instanceof KmaError ? e.message : '기상청 날씨를 받지 못했습니다.'
      console.error('weather fetch failed:', hide(String((e as Error)?.message || e)).slice(0, 200))
      await admin.from('weather_cache').upsert({ grid, payload: row?.payload ?? null, fetched_at: row?.fetched_at ?? null,
        last_error: msg, last_error_at: new Date(now).toISOString() })
      if (row?.payload && age < STALE_MS) return out(row.payload, staleMsg())
      return out(null, msg)
    }
  } catch (e) {
    console.error('weather error:', hide(String((e as Error)?.message || e)).slice(0, 200))
    return json(500, { error: '날씨를 불러오지 못했습니다.' })
  }
})
