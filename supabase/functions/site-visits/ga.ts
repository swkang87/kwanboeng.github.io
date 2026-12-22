// site-visits — GA4 Data API 부르기와 값 정리(DB·권한과 무관한 부분). 회사 값 없음.
//   키·토큰·client_email·구글 응답 원문은 오류 문구나 로그에 넣지 않는다(GaError.message = 화면에 보여도 되는 문구만).

export class GaError extends Error {}

type Fetch = typeof fetch
export type Range = { name: string; startDate: string; endDate: string }

// ── 날짜(한국시간) ─────────────────────────────────────────
const pad = (n: number) => String(n).padStart(2, '0')
const fmt = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
export const kstDate = (now: number) => fmt(new Date(now + 9 * 3600e3))
const at = (ymd: string) => new Date(ymd + 'T00:00:00Z')
export const addDays = (ymd: string, n: number) => fmt(new Date(at(ymd).getTime() + n * 86400e3))

export function periods(now: number) {
  const today = kstDate(now), t = at(today)
  const y = t.getUTCFullYear(), m = t.getUTCMonth(), day = t.getUTCDate()
  const lastDayPrev = new Date(Date.UTC(y, m, 0)).getUTCDate()          // 지난달 말일(1월이면 전년 12월)
  const yesterday = addDays(today, -1)
  return {
    today, yesterday,
    ranges: [
      { name: 'today', startDate: today, endDate: today },
      { name: 'yesterday', startDate: yesterday, endDate: yesterday },
      { name: 'last7', startDate: addDays(today, -6), endDate: today },
      { name: 'month', startDate: today.slice(0, 8) + '01', endDate: today },
    ] as Range[],
    prevMonth: { name: 'prevMonth', startDate: fmt(new Date(Date.UTC(y, m - 1, 1))), endDate: fmt(new Date(Date.UTC(y, m - 1, Math.min(day, lastDayPrev)))) } as Range,
    last30: { name: 'last30', startDate: addDays(today, -29), endDate: today } as Range,
  }
}

// ── 유입경로 분류 — AI 를 먼저 본다(gemini.google.com 이 구글로 들어가지 않게) ──
export function sourceGroup(source: string): 'ai' | 'naver' | 'google' | 'direct' | 'etc' {
  const s = String(source || '').toLowerCase()
  if (/chatgpt|openai|perplexity|gemini|copilot|claude/.test(s)) return 'ai'
  if (s.includes('naver')) return 'naver'
  if (s.includes('google')) return 'google'
  if (s === '(direct)') return 'direct'
  return 'etc'
}

// ── 응답 풀이 — 보고서가 없으면 null(받지 못함), 보고서는 있는데 행이 없으면 0 ──
const num = (v: any) => { const n = Number(v?.value); return Number.isFinite(n) ? n : 0 }
const rowsOf = (r: any): any[] | null => (r && typeof r === 'object' && Array.isArray(r.metricHeaders) ? (r.rows || []) : null)

export function byRange(report: any, names: string[]): Record<string, number | null> {
  const rows = rowsOf(report), out: Record<string, number | null> = {}
  for (const n of names) out[n] = rows ? 0 : null
  // 기간이 여러 개면 GA4 가 마지막 측정기준으로 기간 이름(dateRange)을 붙인다
  for (const r of rows || []) {
    const n = r.dimensionValues?.[r.dimensionValues.length - 1]?.value
    if (n in out) out[n] = num(r.metricValues?.[0])
  }
  return out
}
export function single(report: any): number | null {
  const rows = rowsOf(report)
  return rows ? (rows.length ? num(rows[0].metricValues?.[0]) : 0) : null
}
export function daily(report: any, start: string, days = 30) {
  const rows = rowsOf(report)
  if (!rows) return null
  const m = new Map<string, number>(rows.map((r) => [String(r.dimensionValues?.[0]?.value), num(r.metricValues?.[0])]))
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(start, i)
    return { date, users: m.get(date.replace(/-/g, '')) ?? 0 }
  })
}
export function sources(report: any) {
  const rows = rowsOf(report)
  if (!rows) return null
  const sum: Record<string, number> = { naver: 0, google: 0, direct: 0, ai: 0, etc: 0 }
  for (const r of rows) sum[sourceGroup(r.dimensionValues?.[0]?.value)] += num(r.metricValues?.[0])
  return Object.entries(sum).map(([key, sessions]) => ({ key, sessions }))
}
export function topPages(report: any, limit = 5) {
  const rows = rowsOf(report)
  if (!rows) return null
  const m = new Map<string, number>()
  for (const r of rows) {
    const raw = String(r.dimensionValues?.[0]?.value ?? ''), path = raw === '/index.html' ? '/' : raw
    m.set(path, (m.get(path) || 0) + num(r.metricValues?.[0]))
  }
  return [...m].map(([path, views]) => ({ path, views })).sort((a, b) => b.views - a.views).slice(0, limit)
}

// ── 인증 — 서비스 계정 JWT(RS256) → 액세스 토큰(읽기 전용) ──
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const b64u = (b: Uint8Array | string) => {
  const u = typeof b === 'string' ? new TextEncoder().encode(b) : b
  let s = ''
  for (const c of u) s += String.fromCharCode(c)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export async function signJwt(saJson: string, now: number) {
  try {
    const sa = JSON.parse(saJson)
    const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s/g, '')), (c) => c.charCodeAt(0))
    const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
    if (!sa.client_email) throw 0
    const iat = Math.floor(now / 1000)
    const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64u(JSON.stringify({
      iss: sa.client_email, scope: 'https://www.googleapis.com/auth/analytics.readonly', aud: TOKEN_URL, iat, exp: iat + 3600,
    }))
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head))
    return head + '.' + b64u(new Uint8Array(sig))
  } catch {
    throw new GaError('GA4 서비스 계정 키를 읽지 못했어요. 등록한 값을 확인해 주세요.')
  }
}

async function call(f: Fetch, url: string, init: RequestInit) {
  try {
    const res = await f(url, { ...init, signal: AbortSignal.timeout(15000) })
    return { status: res.status, body: await res.json().catch(() => null) as any }
  } catch {
    throw new GaError('GA4에 연결하지 못했어요.')
  }
}
async function accessToken(f: Fetch, saJson: string, now: number) {
  const assertion = await signJwt(saJson, now)
  const r = await call(f, TOKEN_URL, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) })
  if (r.status !== 200 || !r.body?.access_token) throw new GaError('GA4 서비스 계정 인증이 안 됐어요. 키가 살아 있는지 확인해 주세요.')
  return String(r.body.access_token)
}
async function report(f: Fetch, token: string, property: string, method: string, body: unknown) {
  const r = await call(f, `https://analyticsdata.googleapis.com/v1beta/properties/${property}:${method}`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  if (r.status === 200 && r.body) return r.body
  if (r.status === 401 || r.status === 403) throw new GaError('GA4 숫자를 볼 권한이 없어요. 속성에 서비스 계정이 추가됐는지, Data API가 켜졌는지 확인해 주세요.')
  if (r.status === 429) throw new GaError('GA4 조회 한도를 넘었어요. 잠시 뒤 다시 시도해요.')
  throw new GaError('GA4에서 숫자를 받지 못했어요(코드 ' + r.status + ').')
}

export async function fetchVisits(f: Fetch, property: string, saJson: string, now: number) {
  const p = periods(now), users = [{ name: 'activeUsers' }]
  const range = (r: Range) => [{ startDate: r.startDate, endDate: r.endDate }]
  const token = await accessToken(f, saJson, now)
  const [batch, pages] = await Promise.allSettled([
    report(f, token, property, 'batchRunReports', { requests: [
      { dateRanges: p.ranges, metrics: users },
      { dateRanges: range(p.prevMonth), metrics: users },
      { dateRanges: range(p.last30), dimensions: [{ name: 'date' }], metrics: users, limit: 100 },
      { dateRanges: range(p.last30), dimensions: [{ name: 'sessionSource' }], metrics: [{ name: 'sessions' }], limit: 10000 },
      { dateRanges: p.ranges, metrics: users,
        dimensionFilter: { filter: { fieldName: 'pagePath', stringFilter: { matchType: 'BEGINS_WITH', value: '/games/' } } } },
    ] }),
    report(f, token, property, 'runReport', {
      dateRanges: range(p.last30), dimensions: [{ name: 'pagePath' }], metrics: [{ name: 'screenPageViews' }],
      orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }], limit: 1000,
    }),
  ])
  if (batch.status === 'rejected') throw batch.reason        // 방문자 숫자가 없으면 실패로 본다(마지막 값 유지)
  const rs = Array.isArray(batch.value.reports) ? batch.value.reports : []
  if (!rowsOf(rs[0])) throw new GaError('GA4 응답을 읽지 못했어요.')
  const names = p.ranges.map((r) => r.name)
  const out = {
    today: p.today, yesterday: p.yesterday,
    users: byRange(rs[0], names),
    games: byRange(rs[4], names),
    prevMonth: { users: single(rs[1]), startDate: p.prevMonth.startDate, endDate: p.prevMonth.endDate },
    daily: daily(rs[2], p.last30.startDate),
    sources: sources(rs[3]),
    pages: pages.status === 'fulfilled' ? topPages(pages.value) : null,
    note: null as string | null,
  }
  if ([rs[1], rs[2], rs[3], rs[4]].some((r) => !rowsOf(r)) || !out.pages) out.note = '일부 숫자를 받지 못했어요.'
  return out
}
