// Supabase Edge Function: bid-result — 나라장터 개찰결과 수집(입찰관리 price-r1, 2026-12-15 · 연구용)
// 호출자 = 예약(pg_cron 'bid-result' 01:00~05:55 KST 5분마다 → bid_res_cron_tick → pg_net) 또는 DB 안 시험
//   x-hook-token(Vault 'bid_hook_token', DB 함수 bid_hook_ok). verify_jwt = false.
// 서비스키 = Secret DATA_GO_KR_KEY(bid-collect 와 같은 키). 응답·오류·기록에 키를 넣지 않는다(hide).
// 회사 값 없음 — 지역(코드)·사업자번호·분야 규칙·호출 한도는 DB(bid_res_settings · bid_res_fields)에서 읽는다.
//
// 흐름(tick 한 번 = 약 100초, 오퍼레이션마다 하루 호출 수 = daily_limit × use_pct% 안에서):
//   ① 목록: 입찰공고 검색(지역제한 코드)으로 법인 지역 제한 용역 공고를 7일씩 — 과거 받기(backfill_from 에서 거꾸로, months_back 까지) + 매일 최근 10일
//   ② 분류: DB bid_res_classify(공고명 키워드 → 면허 코드, 「기타」 키워드면 면허를 묻지 않음)
//   ③ 면허: 분야를 못 정한 공고만 공고번호로 면허제한 조회 → 다시 분류
//   ④ 결과: 분야 공고(개찰 지난 것, 최근 개찰부터) = 개찰업체(투찰금액·순위) · 복수예비가격(15개·추첨) · 참가가능지역(단독/묶음) · 낙찰자
//        → DB bid_res_finish(사정률·투찰 사정률·하한 미달·1순위·우리). 「기타」 공고는 업체 투찰을 받지 않음.
//   action 'probe' : 오퍼레이션 확인(저장 안 함) · 'tick' : 위 흐름 · 'status' : 진행률
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.117.2'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-hook-token' }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const URL_ = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const KEY = Deno.env.get('DATA_GO_KR_KEY') ?? ''
const hide = (s: string) => (KEY ? s.split(KEY).join('****').split(encodeURIComponent(KEY)).join('****') : s)
const admin = createClient(URL_, SERVICE, { auth: { autoRefreshToken: false, persistSession: false } })

const SCS = 'https://apis.data.go.kr/1230000/as/ScsbidInfoService/'
const BID = 'https://apis.data.go.kr/1230000/ad/BidPublicInfoService02/'
const BUDGET_MS = 100_000
const PAR = 4 // 동시에 묻는 공고 수
const WEEK = 7 * 86400_000
const KST = 9 * 3600_000

// ── 시각 ─────────────────────────────────────────────────────
const kp = (t: number) => { const d = new Date(t + KST); const p = (n: number) => String(n).padStart(2, '0'); return { y: d.getUTCFullYear(), m: p(d.getUTCMonth() + 1), d: p(d.getUTCDate()) } }
const ymd0 = (t: number) => { const k = kp(t); return '' + k.y + k.m + k.d + '0000' }
const ymd9 = (t: number) => { const k = kp(t); return '' + k.y + k.m + k.d + '2359' }
const dayKst = (t: number) => { const k = kp(t); return k.y + '-' + k.m + '-' + k.d }
const dateMs = (s: string) => Date.parse(s + 'T00:00:00+09:00')
function kstIso(v: unknown): string | null {
  const d = String(v ?? '').replace(/[^0-9]/g, '')
  if (d.length < 8) return null
  const H = d.length >= 10 ? d.slice(8, 10) : '00', M = d.length >= 12 ? d.slice(10, 12) : '00'
  return d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8) + 'T' + H + ':' + M + ':00+09:00'
}
const num = (v: unknown): number | null => { const s = String(v ?? '').replace(/[^0-9.\-]/g, ''); if (!s || s === '-' || s === '.') return null; const n = Number(s); return isFinite(n) ? n : null }
const int = (v: unknown) => { const n = num(v); return n == null ? null : Math.round(n) }
const str = (v: unknown) => { const s = String(v ?? '').trim(); return s ? s : null }
const digits = (v: unknown) => String(v ?? '').replace(/[^0-9]/g, '')

// ── 공공데이터포털 호출(오퍼레이션별 하루 호출 수를 세고 한도를 넘지 않음) ─────────────
type Got = { items: any[]; total: number; code?: string; msg?: string }
class Quota extends Error {}
const Q: { day: string; cap: number; used: Map<string, number>; made: Map<string, number> } = { day: '', cap: 0, used: new Map(), made: new Map() }
async function loadQuota(cap: number) {
  Q.day = dayKst(Date.now()); Q.cap = cap; Q.used = new Map(); Q.made = new Map()
  const { data } = await admin.from('bid_res_calls').select('op,n').eq('day', Q.day)
  for (const r of data || []) Q.used.set(r.op, r.n)
}
async function saveQuota() {
  const rows = [...Q.made.entries()].map(([op, k]) => ({ day: Q.day, op, n: (Q.used.get(op) || 0) }))
  if (rows.length) await admin.from('bid_res_calls').upsert(rows, { onConflict: 'day,op' })
}
const left = (op: string) => Q.cap - (Q.used.get(op) || 0)
async function call(base: string, op: string, params: Record<string, string>): Promise<Got> {
  if (left(op) <= 0) throw new Quota(op + ' 오늘 한도')
  Q.used.set(op, (Q.used.get(op) || 0) + 1); Q.made.set(op, (Q.made.get(op) || 0) + 1)
  const q = new URLSearchParams({ serviceKey: KEY, type: 'json', ...params })
  let res: Response
  try { res = await fetch(base + op + '?' + q.toString(), { signal: AbortSignal.timeout(30000) }) }
  catch (e) { throw new Error('연결 실패: ' + hide(String((e as Error)?.message || e)).slice(0, 120)) }
  const t = (await res.text()).trim()
  if (t.startsWith('<')) {
    const code = (t.match(/<returnReasonCode>([^<]*)</) || t.match(/<resultCode>([^<]*)</) || [])[1]
    const msg = (t.match(/<returnAuthMsg>([^<]*)</) || t.match(/<resultMsg>([^<]*)</) || t.match(/<errMsg>([^<]*)</) || [])[1]
    if (String(code) === '03') return { items: [], total: 0, code, msg }
    if (String(code) === '22' || /LIMITED_NUMBER_OF_SERVICE_REQUESTS/.test(String(msg))) { Q.used.set(op, Q.cap); throw new Quota(op + ' 포털 한도 초과(' + code + ')') }
    throw new Error('API 오류 ' + (code || res.status) + ' ' + hide(msg || t.slice(0, 80)))
  }
  let j: any
  try { j = JSON.parse(t) } catch { throw new Error('응답을 읽지 못했습니다(HTTP ' + res.status + '): ' + hide(t).slice(0, 100)) }
  const errObj = j['nkoneps.com.response.ResponseError'] || j.OpenAPI_ServiceResponse
  const head = (errObj && (errObj.header || errObj.cmmMsgHeader)) || (j.response && j.response.header) || j.header || null
  const rc = head ? String(head.resultCode ?? head.returnReasonCode ?? '') : ''
  const msg = head ? String(head.resultMsg || head.returnAuthMsg || '') : ''
  if (rc === '03') return { items: [], total: 0, code: rc, msg }
  if (rc === '22') { Q.used.set(op, Q.cap); throw new Quota(op + ' 포털 한도 초과(22)') }
  if (errObj || (rc && !/^0+$/.test(rc))) throw new Error('API 오류 ' + (rc || res.status) + ' ' + msg.slice(0, 80))
  const body = (j.response && j.response.body) || j.body || {}
  let items = body.items ?? []
  if (!Array.isArray(items)) items = items && items.item ? (Array.isArray(items.item) ? items.item : [items.item]) : []
  return { items, total: Number(body.totalCount || items.length || 0), code: rc, msg }
}
async function callAll(base: string, op: string, params: Record<string, string>, rows = 999, maxPages = 10): Promise<any[]> {
  const out: any[] = []
  for (let page = 1; page <= maxPages; page++) {
    const r = await call(base, op, { ...params, numOfRows: String(rows), pageNo: String(page) })
    out.push(...r.items)
    if (!r.items.length || page * rows >= r.total) break
  }
  return out
}

// ── ① 목록 ──────────────────────────────────────────────────
async function listWeek(st: any, from: number, to: number): Promise<number> {
  const items = await callAll(BID, 'getBidPblancListInfoServcPPSSrch02', { inqryDiv: '1', inqryBgnDt: ymd0(from), inqryEndDt: ymd9(to), prtcptLmtRgnCd: st.region_code })
  // 같은 공고번호는 마지막 차수 하나만, 취소공고는 버림(취소된 번호는 상태를 nobid 로)
  const byNo = new Map<string, any>()
  for (const it of items) {
    const no = String(it.bidNtceNo || '').trim(); if (!no) continue
    const prev = byNo.get(no)
    if (!prev || String(it.bidNtceOrd || '000') >= String(prev.bidNtceOrd || '000')) byNo.set(no, it)
  }
  const rows = [...byNo.values()].map((it) => ({
    notice_no: String(it.bidNtceNo).trim(), notice_ord: String(it.bidNtceOrd || '000').trim(),
    title: str(it.bidNtceNm), org_name: str(it.ntceInsttNm), demand_name: str(it.dminsttNm),
    notice_at: kstIso(it.bidNtceDt), open_at: kstIso(it.opengDt), contract_method: str(it.cntrctCnclsMthdNm), award_method: str(it.sucsfbidMthdNm),
    kind: str(it.ntceKindNm), presmpt_price: int(it.presmptPrce), lwlt_rate: num(it.sucsfbidLwltRate), prdprc_method: str(it.prearngPrceDcsnMthdNm),
    tot_prdprc: int(it.totPrdprcNum), drwt_prdprc: int(it.drwtPrdprcNum),
    raw: Object.fromEntries(Object.entries(it).filter(([k]) => !/^ntceSpec|Url|Ofcl|Email|TelNo|exctvNm/i.test(k))),
  }))
  if (!rows.length) return 0
  // 이미 있는 줄: 목록 칸만 고치고 상태·결과는 그대로(새 차수면 다시 분류)
  const { data: ex } = await admin.from('bid_res_notices').select('notice_no,notice_ord,status').in('notice_no', rows.map((r) => r.notice_no))
  const exMap = new Map((ex || []).map((r: any) => [r.notice_no, r]))
  const ins = rows.filter((r) => !exMap.has(r.notice_no)).map((r) => ({ ...r, status: /취소/.test(r.kind || '') ? 'nobid' : 'listed' }))
  if (ins.length) { const { error } = await admin.from('bid_res_notices').insert(ins); if (error) throw new Error('목록 저장 실패: ' + error.message) }
  for (const r of rows.filter((x) => exMap.has(x.notice_no))) {
    const e: any = exMap.get(r.notice_no)
    if (r.notice_ord > e.notice_ord) {
      const patch: any = { ...r }
      if (/취소/.test(r.kind || '')) patch.status = 'nobid'
      else if (['listed', 'lic_wait', 'ready', 'wait_result', 'other'].includes(e.status)) patch.status = e.status === 'other' || e.status === 'ready' ? e.status : 'listed'
      await admin.from('bid_res_notices').update(patch).eq('notice_no', r.notice_no)
    }
  }
  return ins.length
}

// ── ③ 면허 ──────────────────────────────────────────────────
async function licenseOf(no: string, ord: string): Promise<string[]> {
  const rows = await callAll(BID, 'getBidPblancListInfoLicenseLimit02', { inqryDiv: '2', bidNtceNo: no, bidNtceOrd: ord }, 100, 2)
  const set = new Set<string>()
  for (const r of rows) for (const s of [r.lcnsLmtNm, r.permsnIndstrytyList]) for (const m of String(s || '').matchAll(/(?<!\d)(\d{4})(?!\d)/g)) set.add(m[1])
  return [...set]
}

// ── ④ 결과 ──────────────────────────────────────────────────
async function fetchResult(n: any, st: any): Promise<string> {
  const p = { bidNtceNo: n.notice_no }
  const compt = await callAll(SCS, 'getOpengResultListInfoOpengCompt', { ...p, bidNtceOrd: n.notice_ord }, 999, 3)
  if (!compt.length) return 'empty'
  const prep = await callAll(SCS, 'getOpengResultListInfoServcPreparPcDetail', { inqryDiv: '2', ...p }, 100, 2)
  let regions: string[] | null = null
  try {
    const rg = await callAll(BID, 'getBidPblancListInfoPrtcptPsblRgn02', { inqryDiv: '2', ...p, bidNtceOrd: n.notice_ord }, 100, 2)
    regions = [...new Set(rg.map((r) => String(r.prtcptPsblRgnNm || '').trim()).filter(Boolean))]
  } catch (e) { if (e instanceof Quota) throw e }
  let win: any = null
  try {
    const s = await callAll(SCS, 'getScsbidListSttusServc', { inqryDiv: '4', ...p }, 50, 1)
    win = s.sort((a, b) => String(b.rbidNo || '').localeCompare(String(a.rbidNo || '')))[0] || null
  } catch (e) { if (e instanceof Quota) throw e }
  const ord = String(n.notice_ord)
  const pr = prep.filter((x) => String(x.bidNtceOrd || ord) === ord || prep.length <= 16)
  const base = pr.map((x) => int(x.bssamt)).find((x) => x && x > 0) ?? null
  const plan = pr.map((x) => int(x.plnprc)).find((x) => x && x > 0) ?? null
  const prices = pr.filter((x) => int(x.compnoRsrvtnPrceSno) != null && int(x.bsisPlnprc) != null)
    .map((x) => ({ notice_no: n.notice_no, sno: int(x.compnoRsrvtnPrceSno)!, price: int(x.bsisPlnprc), drawn: String(x.drwtYn || '').toUpperCase() === 'Y', draw_count: int(x.drwtNum) }))
  const seen = new Set<string>()
  const bids = compt.map((x) => ({
    notice_no: n.notice_no, rbid_no: String(x.rbidNo || '000'), bizno: digits(x.prcbdrBizno), name: str(x.prcbdrNm), rank: int(x.opengRank),
    amount: int(x.bidprcAmt), bidprc_rate: num(x.bidprcrt), rmrk: str(x.rmrk), bid_at: kstIso(x.bidprcDt),
  })).filter((b) => b.bizno && !seen.has(b.rbid_no + '|' + b.bizno) && seen.add(b.rbid_no + '|' + b.bizno))
  const rk = regions || []
  const kind = rk.length ? (rk.length === 1 ? '단독' : '묶음') : null
  const upd: any = { base_amount: base, plan_price: plan, regions: rk.length ? rk : null, region_kind: kind,
    winner_bizno: win ? digits(win.bidwinnrBizno) || null : null, winner_name: win ? str(win.bidwinnrNm) : null, winner_amount: win ? int(win.sucsfbidAmt) : null,
    status: 'done', fetched_at: new Date().toISOString(), last_error: null }
  if (prices.length) { const { error } = await admin.from('bid_res_prices').upsert(prices, { onConflict: 'notice_no,sno' }); if (error) throw new Error('예비가격 저장 실패: ' + error.message) }
  for (let i = 0; i < bids.length; i += 500) {
    const { error } = await admin.from('bid_res_bids').upsert(bids.slice(i, i + 500), { onConflict: 'notice_no,rbid_no,bizno' })
    if (error) throw new Error('투찰 저장 실패: ' + error.message)
  }
  await admin.from('bid_res_notices').update(upd).eq('notice_no', n.notice_no)
  await admin.rpc('bid_res_finish', { p_no: n.notice_no })
  return 'done'
}

// ── tick ────────────────────────────────────────────────────
async function tick(trigger: string): Promise<any> {
  const t0 = Date.now()
  const { data: st, error } = await admin.from('bid_res_settings').select('*').eq('id', 1).single()
  if (error || !st) throw new Error('설정을 읽지 못했습니다.')
  if (!st.enabled) return { ok: true, skipped: '꺼짐' }
  await loadQuota(Math.floor(Number(st.daily_limit) * Number(st.use_pct) / 100))
  const out: any = { listed: 0, weeks: 0, daily: false, license: 0, results: 0, empty: 0, errors: [] as string[], stop: null as string | null }
  const late = () => Date.now() - t0 > BUDGET_MS
  try {
    // ① 매일 최근 10일(하루 한 번)
    const today = dayKst(Date.now())
    if (!st.daily_from || st.daily_from < today) {
      out.listed += await listWeek(st, Date.now() - 10 * 86400_000, Date.now() - 4 * 86400_000)
      out.listed += await listWeek(st, Date.now() - 3 * 86400_000, Date.now())
      await admin.from('bid_res_settings').update({ daily_from: today, updated_at: new Date().toISOString() }).eq('id', 1)
      out.daily = true
    }
    // ① 과거 받기(주 단위, 한 회차 최대 8주)
    let bf = st.backfill_from ? dateMs(st.backfill_from) : Date.now()
    const stopAt = Date.now() - Number(st.months_back) * 30.44 * 86400_000
    for (let w = 0; !st.backfill_done && w < 8 && !late(); w++) {
      if (bf <= stopAt) { await admin.from('bid_res_settings').update({ backfill_done: true }).eq('id', 1); st.backfill_done = true; break }
      const from = Math.max(stopAt, bf - WEEK)
      out.listed += await listWeek(st, from, bf - 86400_000)
      bf = from; out.weeks++
      await admin.from('bid_res_settings').update({ backfill_from: dayKst(bf), updated_at: new Date().toISOString() }).eq('id', 1)
    }
    // ② 분류
    const { data: c1 } = await admin.rpc('bid_res_classify'); out.classify = c1
    // ③ 면허(분야 못 정한 것, 최근 개찰부터 — 회차 시간의 절반까지만, 나머지는 결과 받기에)
    const licLate = () => Date.now() - t0 > BUDGET_MS / 2
    try {
    while (!licLate()) {
      const { data: lw } = await admin.from('bid_res_notices').select('notice_no,notice_ord').eq('status', 'lic_wait').order('open_at', { ascending: false, nullsFirst: false }).limit(20)
      if (!lw || !lw.length) break
      for (let i = 0; i < lw.length && !licLate(); i += PAR) {
        await Promise.all(lw.slice(i, i + PAR).map(async (r: any) => {
          const codes = await licenseOf(r.notice_no, r.notice_ord)
          await admin.from('bid_res_notices').update({ license_codes: codes, status: 'listed' }).eq('notice_no', r.notice_no)
          out.license++
        }))
      }
      await admin.rpc('bid_res_classify')
    }
    } catch (e) { if (!(e instanceof Quota)) throw e; out.stop_license = (e as Error).message; await admin.rpc('bid_res_classify') }
    // ④ 결과(분야 공고, 개찰 하루 지난 것, 최근부터 — 결과가 아직 없으면 wait_result, 30일 지나도 없으면 nobid)
    const cut = new Date(Date.now() - 86400_000).toISOString()
    while (!late()) {
      const { data: rs } = await admin.from('bid_res_notices').select('notice_no,notice_ord,open_at,tries')
        .in('status', ['ready', 'wait_result']).lt('open_at', cut).order('tries').order('open_at', { ascending: false }).limit(12)
      if (!rs || !rs.length) break
      const one = async (n: any) => {
        try {
          const r = await fetchResult(n, st)
          if (r === 'empty') {
            const old = Date.parse(n.open_at) < Date.now() - 30 * 86400_000
            await admin.from('bid_res_notices').update({ status: old || n.tries >= 3 ? 'nobid' : 'wait_result', tries: n.tries + 1, fetched_at: new Date().toISOString() }).eq('notice_no', n.notice_no)
            out.empty++
          } else out.results++
        } catch (e) {
          if (e instanceof Quota) throw e
          const m = hide(String((e as Error)?.message || e)).slice(0, 200)
          out.errors.push(n.notice_no + ': ' + m)
          await admin.from('bid_res_notices').update({ status: n.tries >= 2 ? 'error' : 'wait_result', tries: n.tries + 1, last_error: m }).eq('notice_no', n.notice_no)
        }
      }
      for (let i = 0; i < rs.length && !late(); i += PAR) await Promise.all(rs.slice(i, i + PAR).map(one))
    }
  } catch (e) {
    if (e instanceof Quota) out.stop = (e as Error).message
    else out.errors.push(hide(String((e as Error)?.message || e)).slice(0, 200))
  }
  await saveQuota()
  out.calls = Object.fromEntries(Q.made); out.ms = Date.now() - t0
  await admin.from('bid_res_logs').insert({ trigger, result: out })
  return { ok: true, ...out }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'POST 만 허용됩니다.' })
  try {
    const hook = req.headers.get('x-hook-token')
    if (!hook) return json(401, { error: '인증에 실패했습니다.' })
    const { data: ok, error } = await admin.rpc('bid_hook_ok', { p_token: hook })
    if (error || ok !== true) return json(401, { error: '인증에 실패했습니다.' })
    if (!KEY) return json(500, { error: '서비스키(Secret DATA_GO_KR_KEY)가 없습니다.' })
    let body: any = {}
    try { body = await req.json() } catch { /* 빈 몸 */ }
    const action = String(body.action || '')
    if (action === 'tick') return json(200, await tick(String(body.trigger || 'cron')))
    if (action === 'probe') {
      // 오퍼레이션 확인(시험용 — 호출 수는 세지 않음)
      Q.cap = 1e9
      const out: any[] = []
      for (const c of (Array.isArray(body.calls) ? body.calls : []).slice(0, 8)) {
        try {
          const r = await call(String(c.base || SCS), String(c.op), c.params || {})
          const first = r.items[0] || null
          out.push({ op: c.op, ok: true, total: r.total, n: r.items.length, code: r.code, keys: first ? Object.keys(first) : [],
            sample: c.full ? r.items.slice(0, Number(c.full) || 1) : (first ? Object.fromEntries(Object.entries(first).slice(0, 40)) : null) })
        } catch (e) { out.push({ op: c.op, ok: false, error: hide(String((e as Error)?.message || e)).slice(0, 200) }) }
      }
      return json(200, { ok: true, results: out })
    }
    return json(400, { error: '알 수 없는 action 입니다.' })
  } catch (e) {
    return json(502, { error: hide(String((e as Error)?.message || e)).slice(0, 300) })
  }
})
