// Supabase Edge Function: bid-collect — 입찰공고 수집·알림 (2026-12-10, v2.34.0 · 보완1 v2.34.1: 문자셋 · 표준 하루 단위 · 국방 상세 · 출처별 시간 몫)
//
// 호출자 인증 (verify_jwt = false — 아래에서 직접 확인한다)
//   · 예약 실행(pg_cron → pg_net, 30분마다): x-hook-token → DB 함수 bid_hook_ok 로 Vault 'bid_hook_token' 과 대조
//       action 'tick' : 켜진 출처를 마지막 성공 시각부터(빈틈 없게, 1시간 겹침) 받아 넣고 → 알림 시각이면 알림
//       action 'backfill' {source} : 한 번만 쓰는 「지난 공고 다시 받기」(2026-12-14 tune1) — 처음 수집 시작 전 60일 중 아직 투찰마감 전인 공고만,
//                                    이미 있는 공고는 건드리지 않음. 커서(cursor_at)는 그대로, 기록 = bid_collect_logs trigger 'backfill60'
//   · 입찰관리 화면: Authorization: Bearer <로그인 JWT> + has_perm('bid')
//       action 'collect' {source?}   : 지금 수집(관리자만)
//       action 'lookup'  {source,no} : 직접 등록 — 공고번호로 그 출처에서 찾아 넣기
//       action 'notify_preview'      : 지금 보낼 알림 내용(보내지 않음)
//       action 'notify_test'         : 부른 사람 본인 기기에만 요약·마감 알림 시험 발송
// 출처(어댑터) = 나라장터(용역 + 면허제한 + 참가가능지역 + 기초금액) · 표준데이터 · LH · 국방 · 가스공사 · 수자원공사 → 공통 형식 → bid_notices upsert.
// 판정은 DB(bid_judge_notice, 공고가 들어오면 트리거)가 한다. 회사 값(면허·지역·키워드·알림 시각)은 DB bid_settings · bid_entities 에만.
// 서비스키 = Secret DATA_GO_KR_KEY(나라장터 계약정보와 같은 키). 응답·오류·기록에 키를 넣지 않는다(hide).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.117.2'
import { sendPush, type PushSub } from './webpush.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-hook-token',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const URL_ = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const SUBJECT = Deno.env.get('PUSH_SUBJECT') || URL_
const KEY = Deno.env.get('DATA_GO_KR_KEY') ?? ''
const hide = (s: string) => (KEY ? s.split(KEY).join('****').split(encodeURIComponent(KEY)).join('****') : s)
const admin = createClient(URL_, SERVICE, { auth: { autoRefreshToken: false, persistSession: false } })

const BUDGET_MS = 100_000            // 한 번 실행에서 수집에 쓰는 시간(Edge Function 한도 안)
const OVERLAP_MS = 3600_000          // 지난 성공 시각보다 1시간 앞부터 다시(늦게 등록된 공고 놓치지 않게)
const SRC_LOCK_MS = 3 * 60_000       // 같은 출처 동시 실행 막기

// ── 시각(한국시간) ───────────────────────────────────────────
const KST = 9 * 3600_000
function kstParts(t: number) {
  const d = new Date(t + KST)
  const p = (n: number) => String(n).padStart(2, '0')
  return { y: d.getUTCFullYear(), m: p(d.getUTCMonth() + 1), d: p(d.getUTCDate()), H: p(d.getUTCHours()), M: p(d.getUTCMinutes()), wd: d.getUTCDay() }
}
const ymdhm = (t: number) => { const k = kstParts(t); return '' + k.y + k.m + k.d + k.H + k.M }
const ymd = (t: number) => { const k = kstParts(t); return '' + k.y + k.m + k.d }
const ym = (t: number) => { const k = kstParts(t); return '' + k.y + k.m }
const dateKst = (t: number) => { const k = kstParts(t); return k.y + '-' + k.m + '-' + k.d }
// 출처의 일시 글자(한국시간) → ISO(+09:00). '2026-12-10 11:00:00' · '202612101100' · '20261210' · '2026/12/10 11:00' · 날짜 + 따로 온 시각
function kstIso(v: unknown, time?: unknown): string | null {
  let s = String(v ?? '').trim()
  if (!s) return null
  if (time) s += ' ' + String(time).trim()
  const digits = s.replace(/[^0-9]/g, '')
  if (digits.length < 8) return null
  const y = digits.slice(0, 4), mo = digits.slice(4, 6), d = digits.slice(6, 8)
  const H = digits.length >= 10 ? digits.slice(8, 10) : '00', M = digits.length >= 12 ? digits.slice(10, 12) : '00'
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31 || +H > 24 || +M > 59) return null
  return y + '-' + mo + '-' + d + 'T' + (H === '24' ? '23' : H) + ':' + (H === '24' ? '59' : M) + ':00+09:00'
}
const num = (v: unknown): number | null => {
  const s = String(v ?? '').replace(/[^0-9.\-]/g, '')
  if (!s || s === '-' || s === '.') return null
  const n = Number(s); return isFinite(n) ? n : null
}
const int = (v: unknown) => { const n = num(v); return n == null ? null : Math.round(n) }
const str = (v: unknown) => { const s = String(v ?? '').trim(); return s ? s : null }

// 시도 이름(DB bid_region_short 와 같은 규칙)
const RGN: Array<[string, string]> = [['서울특별시', '서울'], ['부산광역시', '부산'], ['대구광역시', '대구'], ['인천광역시', '인천'], ['광주광역시', '광주'], ['대전광역시', '대전'],
  ['울산광역시', '울산'], ['세종특별자치시', '세종'], ['경기도', '경기'], ['강원특별자치도', '강원'], ['강원도', '강원'], ['충청북도', '충북'], ['충청남도', '충남'],
  ['전북특별자치도', '전북'], ['전라북도', '전북'], ['전라남도', '전남'], ['경상북도', '경북'], ['경상남도', '경남'], ['제주특별자치도', '제주'], ['제주도', '제주']]
const SHORT = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주']
function regionShort(s: string): string[] {
  let t = s || ''
  for (const [a, b] of RGN) t = t.split(a).join(b)
  return SHORT.filter((x) => t.includes(x))
}

// ── 공공데이터포털 호출 + 응답 읽기(JSON · XML) ─────────────────
type Got = { items: any[]; total: number }
function xmlItems(text: string): Got {
  const items: any[] = []
  const re = /<item>([\s\S]*?)<\/item>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const o: Record<string, string> = {}
    const fr = /<([A-Za-z0-9_]+)>([\s\S]*?)<\/\1>/g
    let f: RegExpExecArray | null
    while ((f = fr.exec(m[1]))) o[f[1]] = f[2].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim()
    items.push(o)
  }
  const tc = text.match(/<totalCount>(\d+)<\/totalCount>/)
  return { items, total: tc ? Number(tc[1]) : items.length }
}
// 「자료 없음」 응답(공공데이터포털 공통 오류 03 NODATA_ERROR — 그 기간에 새 공고가 없음) = 0건 성공(2026-12-11 보완2 — LH 가 이것으로 실패 처리돼 커서가 멈췄음)
function noData(code: any, msg: any): boolean {
  const c = String(code ?? '').trim(), m = String(msg ?? '')
  return c === '03' || /NODATA|NO_DATA|데이터\s*없음|자료가\s*없|조회된\s*데이터가\s*없/i.test(m)
}
async function call(base: string, op: string, params: Record<string, string>): Promise<Got> {
  const q = new URLSearchParams({ serviceKey: KEY, ...params })
  let res: Response
  try {
    res = await fetch(base + op + '?' + q.toString(), { signal: AbortSignal.timeout(30000) })
  } catch (e) {
    throw new Error('연결 실패: ' + hide(String((e as Error)?.message || e)).slice(0, 120))
  }
  // 문자셋: LH 는 EUC-KR XML 이라 UTF-8 로 읽으면 한글이 깨진다(2026-12-10 보완 — 그래서 「용역」 거르기에 전부 빠져 0건이었음)
  const buf = new Uint8Array(await res.arrayBuffer())
  const headAscii = new TextDecoder('latin1').decode(buf.slice(0, 200))
  const cs = ((headAscii.match(/encoding="([^"]+)"/i) || (res.headers.get('content-type') || '').match(/charset=([^;\s]+)/i) || [])[1] || 'utf-8').toLowerCase()
  let text: string
  try { text = new TextDecoder(cs).decode(buf) } catch { text = new TextDecoder('utf-8').decode(buf) }
  const t = text.trim()
  if (t.startsWith('<')) {
    const code = (t.match(/<returnReasonCode>([^<]*)</) || t.match(/<resultCode>([^<]*)</) || [])[1]
    const msg = (t.match(/<returnAuthMsg>([^<]*)</) || t.match(/<resultMsg>([^<]*)</) || t.match(/<errMsg>([^<]*)</) || [])[1]
    if (noData(code, msg)) return { items: [], total: 0 }
    if (/OpenAPI_ServiceResponse|cmmMsgHeader/.test(t) || (code && !/^0+$/.test(code))) throw new Error('API 오류 ' + (code || res.status) + ' ' + (msg || '').slice(0, 80))
    return xmlItems(t)
  }
  let j: any
  try { j = JSON.parse(t) } catch { throw new Error('응답을 읽지 못했습니다(HTTP ' + res.status + '): ' + hide(t).slice(0, 100)) }
  const errObj = j['nkoneps.com.response.ResponseError'] || j.OpenAPI_ServiceResponse
  const head = (errObj && (errObj.header || errObj.cmmMsgHeader)) || (j.response && j.response.header) || j.header || null
  const rc = head && String(head.resultCode ?? head.returnReasonCode ?? '')
  if (noData(rc, head && (head.resultMsg || head.returnAuthMsg))) return { items: [], total: 0 }
  if (errObj || (rc && !/^0+$/.test(rc))) throw new Error('API 오류 ' + (rc || res.status) + ' ' + String((head && (head.resultMsg || head.returnAuthMsg)) || '').slice(0, 80))
  const body = (j.response && j.response.body) || j.body || {}
  let items = body.items ?? []
  if (!Array.isArray(items)) items = items && items.item ? (Array.isArray(items.item) ? items.item : [items.item]) : []
  return { items, total: Number(body.totalCount || items.length || 0) }
}
async function callAll(base: string, op: string, params: Record<string, string>, rows: number, maxPages = 20, counter?: { calls: number }): Promise<any[]> {
  const out: any[] = []
  for (let page = 1; page <= maxPages; page++) {
    const r = await call(base, op, { ...params, numOfRows: String(rows), pageNo: String(page) })
    if (counter) counter.calls++
    out.push(...r.items)
    if (!r.items.length || page * rows >= r.total) break
  }
  return out
}

// ── 공통 형식 ───────────────────────────────────────────────
type Lic = { code?: string | null; name?: string | null }
type Notice = {
  source: string; notice_no: string; notice_ord: string; title: string | null; org_name: string | null; demand_name: string | null
  work_div: string | null; contract_method: string | null; award_method: string | null; license_raw: string | null; license_groups: Lic[][]
  region_raw: string | null; regions: string[]; joint_allowed: boolean | null; est_price: number | null; base_amount: number | null
  base_open_at: string | null; lwlt_rate: number | null; range_begin: number | null; range_end: number | null
  reg_close_at: string | null; bid_begin_at: string | null; bid_close_at: string | null; open_at: string | null
  url: string | null; attachments: Array<{ name: string; url: string }>; flags: string[]; is_private: boolean
  notice_kind: string | null; canceled: boolean; raw: unknown
}
type Ctx = { privatePatterns: string[]; calls: number; enabled: Set<string> }
function blank(source: string, no: string, ord: string): Notice {
  return { source, notice_no: no, notice_ord: ord || '000', title: null, org_name: null, demand_name: null, work_div: null, contract_method: null,
    award_method: null, license_raw: null, license_groups: [], region_raw: null, regions: [], joint_allowed: null, est_price: null, base_amount: null,
    base_open_at: null, lwlt_rate: null, range_begin: null, range_end: null, reg_close_at: null, bid_begin_at: null, bid_close_at: null, open_at: null,
    url: null, attachments: [], flags: [], is_private: false, notice_kind: null, canceled: false, raw: null }
}
function finish(n: Notice, ctx: Ctx): Notice {
  const m = (n.contract_method || '') + ' ' + (n.award_method || '')
  if (/협상/.test(m) && !n.flags.includes('협상')) n.flags.push('협상')
  if (/제안/.test(m) && !n.flags.includes('제안서')) n.flags.push('제안서')
  const dn = n.demand_name || ''
  n.is_private = !!dn && ctx.privatePatterns.some((p) => p && dn.includes(p))
  if (n.notice_kind && /취소/.test(n.notice_kind)) n.canceled = true
  n.flags = [...new Set(n.flags)]
  return n
}
function licFromNames(s: string | null): Lic[][] {
  const names = String(s || '').split(/[,\n]/).map((x) => x.trim()).filter(Boolean)
  return names.length ? [names.map((x) => { const c = x.match(/(?:^|\D)(\d{4})\s*\)?$/); return { name: x.replace(/\/?\s*\d{4}\s*$/, '').trim() || x, code: c ? c[1] : null } })] : []
}

// ── 출처별 어댑터 ────────────────────────────────────────────
type Adapter = {
  chunkMs: number                                              // 한 번에 받는 기간
  fetch: (from: number, to: number, ctx: Ctx) => Promise<Notice[]>
  lookup?: (no: string, ctx: Ctx) => Promise<Notice[]>
  after?: (ctx: Ctx, deadline: number) => Promise<void>        // 수집 뒤 덧붙이기(나라장터 면허 정보 기다리는 공고)
}

// 나라장터(조달청 입찰공고정보서비스 — 용역)
const G2B = 'https://apis.data.go.kr/1230000/ad/BidPublicInfoService02/'
function g2bNotice(it: any, ctx: Ctx): Notice {
  const n = blank('g2b', String(it.bidNtceNo || '').trim(), String(it.bidNtceOrd || '000').trim())
  n.title = str(it.bidNtceNm); n.org_name = str(it.ntceInsttNm); n.demand_name = str(it.dminsttNm)
  n.work_div = str(it.srvceDivNm) || '용역'; n.contract_method = str(it.cntrctCnclsMthdNm); n.award_method = str(it.sucsfbidMthdNm)
  n.est_price = int(it.presmptPrce); n.lwlt_rate = num(it.sucsfbidLwltRate)
  n.reg_close_at = kstIso(it.bidQlfctRgstDt); n.bid_begin_at = kstIso(it.bidBeginDt); n.bid_close_at = kstIso(it.bidClseDt); n.open_at = kstIso(it.opengDt)
  n.url = str(it.bidNtceDtlUrl) || str(it.bidNtceUrl)
  for (let i = 1; i <= 10; i++) { const u = str(it['ntceSpecDocUrl' + i]); if (u) n.attachments.push({ name: str(it['ntceSpecFileNm' + i]) || ('첨부 ' + i), url: u }) }
  if (str(it.stdNtceDocUrl)) n.attachments.unshift({ name: '표준 공고서', url: String(it.stdNtceDocUrl) })
  const jm = String(it.cmmnSpldmdMethdNm || '')
  n.joint_allowed = /공동|분담/.test(jm) ? true : (/단독|불가|불허/.test(jm) ? false : null)
  n.notice_kind = str(it.ntceKindNm) || (String(it.reNtceYn) === 'Y' ? '재공고' : null)
  if (String(it.pqEvalYn) === 'Y') n.flags.push('PQ')
  if (String(it.arsltCmptYn) === 'Y' || String(it.dsgntCmptYn) === 'Y') n.flags.push('자격확인')
  if (String(it.indstrytyLmtYn) === 'Y') n.flags.push('업종대기')            // 면허 행을 받으면 지움
  if (str(it.rgnLmtBidLocplcJdgmBssNm)) n.flags.push('지역제한')            // 지역 행을 받으면 지움
  n.region_raw = null
  n.raw = it
  return n
}
// 나라장터 면허제한 행(2026-12-10 원문 확인): 행 하나 = 요구 하나(주 면허 lcnsLmtNm 또는 허용 업종 permsnIndstrytyList 중 하나),
// 같은 제한그룹(lmtGrpNo)의 행 = 모두 필요, 다른 제한그룹 = 다른 조합(또는). → license_groups = 행 목록, 항목마다 alt = 제한그룹 번호(판정은 DB)
// 허용 업종 = '[건설엔지니어링업(종합)/4966],[건설엔지니어링업(설계,사업관리-일반)/4967]' — 이름 안 쉼표 때문에 대괄호 단위로 나눔
function licItem(t: string, alt: string): Lic & { alt: string } | null {
  const s = String(t || '').trim().replace(/^\[|\]$/g, '').trim(); if (!s) return null
  const c = s.match(/\/\s*(\d{4})\s*$/)
  return { name: c ? s.slice(0, c.index).trim() : s, code: c ? c[1] : null, alt }
}
function permList(v: string): string[] {
  const s = String(v || '').trim(); if (!s) return []
  if (s.includes('[')) return s.split(/\]\s*,\s*\[/)
  return [...s.matchAll(/\s*(.+?\/\s*\d{4})\s*(?:,|$)/g)].map((m) => m[1])
}
function g2bLicGroups(rows: any[]): { groups: Lic[][]; raw: string } {
  const sorted = [...rows].sort((a, b) => Number(a.lmtGrpNo || 1) - Number(b.lmtGrpNo || 1) || Number(a.lmtSno || 0) - Number(b.lmtSno || 0))
  const groups: Lic[][] = []
  const byAlt = new Map<string, string[]>()
  for (const r of sorted) {
    const alt = String(r.lmtGrpNo || '1')
    const row = [licItem(r.lcnsLmtNm, alt), ...permList(r.permsnIndstrytyList).map((x) => licItem(x, alt))].filter(Boolean) as Lic[]
    if (!row.length) continue
    groups.push(row)
    if (!byAlt.has(alt)) byAlt.set(alt, [])
    byAlt.get(alt)!.push(row.map((x) => x.name + (x.code ? '/' + x.code : '')).join(' 또는 '))
  }
  const alts = [...byAlt.values()].map((v) => v.join(' + '))
  return { groups, raw: alts.length > 1 ? alts.map((x) => '(' + x + ')').join(' 또는 ') : (alts[0] || '') }
}
async function g2bDetails(ns: Notice[], from: number, to: number, ctx: Ctx) {
  const key = (no: string, ord: string) => no + '|' + ord
  const map = new Map(ns.map((n) => [key(n.notice_no, n.notice_ord), n]))
  const range = { inqryDiv: '1', inqryBgnDt: ymdhm(from), inqryEndDt: ymdhm(to), type: 'json' }
  const lic = await callAll(G2B, 'getBidPblancListInfoLicenseLimit02', { ...range, bidNtceOrd: '' }, 999, 20, ctx)
  const byN = new Map<string, any[]>()
  for (const r of lic) { const k = key(String(r.bidNtceNo).trim(), String(r.bidNtceOrd || '000').trim()); if (!byN.has(k)) byN.set(k, []); byN.get(k)!.push(r) }
  for (const [k, rows] of byN) { const n = map.get(k); if (n) { const g = g2bLicGroups(rows); n.license_groups = g.groups; n.license_raw = g.raw; n.flags = n.flags.filter((f) => f !== '업종대기') } }
  const rg = await callAll(G2B, 'getBidPblancListInfoPrtcptPsblRgn02', range, 999, 20, ctx)
  const byR = new Map<string, string[]>()
  for (const r of rg) { const k = key(String(r.bidNtceNo).trim(), String(r.bidNtceOrd || '000').trim()); if (!byR.has(k)) byR.set(k, []); byR.get(k)!.push(String(r.prtcptPsblRgnNm || '')) }
  for (const [k, names] of byR) { const n = map.get(k); if (n) { n.region_raw = names.filter(Boolean).join(', '); n.regions = regionShort(n.region_raw); n.flags = n.flags.filter((f) => f !== '지역제한') } }
  return { lic, rg }
}
const g2bAdapter: Adapter = {
  chunkMs: 6 * 3600_000,                                       // 6시간씩 — 월요일 등 하루치(면허 행 수천 건)는 한 번 호출이 30초를 넘어 실행 한도에 걸렸음(2026-12-11)
  async fetch(from, to, ctx) {
    const items = await callAll(G2B, 'getBidPblancListInfoServc02', { inqryDiv: '1', inqryBgnDt: ymdhm(from), inqryEndDt: ymdhm(to), type: 'json' }, 999, 20, ctx)
    const ns = items.map((it) => g2bNotice(it, ctx))
    // 면허·지역·기초금액은 덧붙이는 정보 — 실패해도 공고는 넣고(업종대기·지역제한 표시가 남아 다음 회차에 번호로 다시 물음)
    try { await g2bDetails(ns, from, to, ctx) } catch (e) { console.warn('면허·지역 조회 실패', hide(String((e as Error)?.message || e)).slice(0, 120)) }
    // 기초금액(늦게 공개됨 — 이 기간에 등록된 기초금액을 받아 해당 공고에 넣음)
    let bs: any[] = []
    try { bs = await callAll(G2B, 'getBidPblancListInfoServcBsisAmount02', { inqryDiv: '1', inqryBgnDt: ymdhm(from), inqryEndDt: ymdhm(to), type: 'json' }, 999, 20, ctx) }
    catch (e) { console.warn('기초금액 조회 실패', hide(String((e as Error)?.message || e)).slice(0, 120)) }
    const map = new Map(ns.map((n) => [n.notice_no + '|' + n.notice_ord, n]))
    const late: any[] = []
    for (const b of bs) {
      const n = map.get(String(b.bidNtceNo).trim() + '|' + String(b.bidNtceOrd || '000').trim())
      if (n) applyBsis(n, b); else late.push(b)
    }
    const out = ns.map((n) => finish(n, ctx))
    ;(out as any).__lateBsis = late
    return out
  },
  async lookup(no, ctx) {
    const m = no.toUpperCase().replace(/\s/g, '').match(/^([A-Z0-9]+?)(?:-(\d{2,3}))?$/)
    if (!m) return []
    const items = await callAll(G2B, 'getBidPblancListInfoServc02', { inqryDiv: '2', bidNtceNo: m[1], type: 'json' }, 100, 2, ctx)
    const ns = items.map((it) => g2bNotice(it, ctx))
    for (const n of ns) await g2bPending(n, ctx)
    return ns.map((n) => finish(n, ctx))
  },
  async after(ctx, deadline) {
    // 면허·지역 정보를 아직 못 받은 공고(마감 전) — 번호로 다시 물어봄(한 번에 20건)
    const { data } = await admin.from('bid_notices').select('*').eq('source', 'g2b').eq('is_latest', true)
      .overlaps('flags', ['업종대기', '지역제한']).gt('bid_close_at', new Date().toISOString()).order('collected_at').limit(20)
    for (const row of data || []) {
      if (Date.now() > deadline) break
      const n = { ...row } as any as Notice
      const before = JSON.stringify([n.license_groups, n.regions, n.flags])
      await g2bPending(n, ctx)
      if (JSON.stringify([n.license_groups, n.regions, n.flags]) !== before) {
        await admin.from('bid_notices').update({ license_groups: n.license_groups, license_raw: n.license_raw, region_raw: n.region_raw, regions: n.regions, flags: n.flags, collected_at: new Date().toISOString() })
          .eq('id', (row as any).id)
      } else {
        await admin.from('bid_notices').update({ collected_at: new Date().toISOString() }).eq('id', (row as any).id)
      }
    }
  },
}
function applyBsis(n: Notice, b: any) {
  n.base_amount = int(b.bssamt) ?? n.base_amount
  n.base_open_at = kstIso(b.bssamtOpenDt) ?? n.base_open_at
  n.range_begin = num(b.rsrvtnPrceRngBgnRate) ?? n.range_begin
  n.range_end = num(b.rsrvtnPrceRngEndRate) ?? n.range_end
}
async function g2bPending(n: Notice, ctx: Ctx) {
  try { await g2bPending1(n, ctx) } catch (e) { console.warn('면허·지역 다시 묻기 실패', hide(String((e as Error)?.message || e)).slice(0, 120)) }
}
async function g2bPending1(n: Notice, ctx: Ctx) {
  const p = { inqryDiv: '2', bidNtceNo: n.notice_no, bidNtceOrd: n.notice_ord, type: 'json' }
  if (n.flags.includes('업종대기')) {
    const rows = await callAll(G2B, 'getBidPblancListInfoLicenseLimit02', p, 100, 2, ctx)
    if (rows.length) { const g = g2bLicGroups(rows); n.license_groups = g.groups; n.license_raw = g.raw; n.flags = n.flags.filter((f) => f !== '업종대기') }
  }
  if (n.flags.includes('지역제한')) {
    const rows = await callAll(G2B, 'getBidPblancListInfoPrtcptPsblRgn02', p, 100, 2, ctx)
    if (rows.length) { n.region_raw = rows.map((r) => String(r.prtcptPsblRgnNm || '')).filter(Boolean).join(', '); n.regions = regionShort(n.region_raw); n.flags = n.flags.filter((f) => f !== '지역제한') }
  }
}

// 조달청 공공데이터개방표준(입찰공고) — 나라장터 밖 자체조달 기관 포함
const STD = 'https://apis.data.go.kr/1230000/ao/PubDataOpnStdService/'
// 조회 기간은 같은 날짜(한국시간) 안이어야 한다 — 하루를 넘기면 오류 07(입력범위값 초과). 한 페이지 999건까지 됨(2026-12-10 확인)
const kstDayEnd = (t: number) => { const k = kstParts(t); return new Date(k.y + '-' + k.m + '-' + k.d + 'T23:59:00+09:00').getTime() }
const stdAdapter: Adapter = {
  chunkMs: 86400_000,
  async fetch(from, to, ctx) {
    const items: any[] = []
    for (let a = from; a < to;) {
      const dayEnd = kstDayEnd(a)
      const b = Math.min(dayEnd, to)
      if (b > a) items.push(...await callAll(STD, 'getDataSetOpnStdBidPblancInfo', { bidNtceBgnDt: ymdhm(a), bidNtceEndDt: ymdhm(b), type: 'json' }, 999, 20, ctx))
      a = dayEnd + 60_000
    }
    const out: Notice[] = []
    for (const it of items) {
      const div = String(it.bsnsDivNm || '')
      if (div && !/용역/.test(div)) continue                               // 물품·공사·외자 빼기
      if (String(it.ppsNtceYn) === 'Y' && ctx.enabled.has('g2b')) continue  // 나라장터 공고는 나라장터 출처로
      const n = blank('std', String(it.bidNtceNo || '').trim(), String(it.bidNtceOrd || '000').trim())
      n.title = str(it.bidNtceNm); n.org_name = str(it.ntceInsttNm); n.demand_name = str(it.dmndInsttNm)
      n.work_div = div || null; n.contract_method = str(it.cntrctCnclsMthdNm); n.award_method = str(it.bidwinrDcsnMthdNm)
      n.est_price = int(it.presmptPrce)
      n.reg_close_at = kstIso(it.bidPrtcptQlfctRgstClseDate, it.bidPrtcptQlfctRgstClseTm)
      n.bid_begin_at = kstIso(it.bidBeginDate, it.bidBeginTm); n.bid_close_at = kstIso(it.bidClseDate, it.bidClseTm); n.open_at = kstIso(it.opengDate, it.opengTm)
      n.url = str(it.bidNtceUrl); n.notice_kind = str(it.bidNtceSttusNm)
      n.joint_allowed = String(it.cmmnCntrctYn) === 'Y' ? true : (String(it.cmmnCntrctYn) === 'N' ? false : null)
      n.license_raw = str(it.bidprcPsblIndstrytyNm); n.license_groups = licFromNames(n.license_raw)
      if (String(it.indstrytyLmtYn) === 'Y' && !n.license_groups.length) n.flags.push('업종대기')
      n.region_raw = str(it.prtcptPsblRgnNm); n.regions = regionShort(n.region_raw || '')
      if (String(it.rgnLmtYn) === 'Y' && !n.regions.length) n.flags.push('지역제한')
      n.raw = it
      out.push(finish(n, ctx))
    }
    return out
  },
}

// LH 입찰공고정보
const LH = 'https://apis.data.go.kr/B552555/OpenBidInfoList/'
function lhNotice(it: any, ctx: Ctx): Notice | null {
  const job = String(it.cstrtnJobGbNm || '')
  if (job && !/용역/.test(job)) return null
  const n = blank('lh', String(it.bidNum || '').trim(), String(it.bidDegree || '000').trim())
  n.title = str(it.bidnmKor); n.org_name = 'LH' + (str(it.zoneHqCd) ? ' ' + it.zoneHqCd : ''); n.demand_name = n.org_name
  n.work_div = job || null; n.contract_method = str(it.tndrCtrctMedCd); n.award_method = str(it.sunjungNm)
  n.est_price = int(it.presmtPrc); n.base_amount = int(it.fdmtlAmt)
  n.reg_close_at = kstIso(it.cooperdocAcptEndDtm); n.bid_begin_at = kstIso(it.tndrdocAcptBgninDtm); n.bid_close_at = kstIso(it.tndrdocAcptEndDtm); n.open_at = kstIso(it.openDtm)
  n.notice_kind = str(it.bidProgrsStatus)
  const gd = String(it.gongdongNm || '')
  n.joint_allowed = /허용|가능|공동/.test(gd) ? true : (/불가|불허|단독/.test(gd) ? false : null)
  const names: string[] = []
  for (let g = 1; g <= 10; g++) for (let l = 1; l <= 10; l++) { const v = str(it['req' + g + 'Reqlic' + l + 'Nm']); if (v) names.push(v) }
  // 면허 조건이 묶음마다 어떻게 쓰이는지 확인 전이라 하나라도 맞으면 통과(놓치지 않기 우선)
  n.license_raw = names.join(', ') || null; n.license_groups = names.length ? [names.map((x) => ({ name: x, code: null }))] : []
  if (!names.length) n.flags.push('업종정보없음')   // 2026-12-10 실제 응답: 용역 76건 모두 면허 칸이 비어 있음
  if (n.base_amount === 0) n.base_amount = null
  if (n.est_price === 0) n.est_price = null
  const zones = [1, 2, 3, 4].map((i) => str(it['zoneRstrct' + i])).filter(Boolean) as string[]
  n.region_raw = zones.join(', ') || null; n.regions = regionShort(n.region_raw || '')
  if (zones.length && !n.regions.length) n.flags.push('지역제한')
  if ([1, 2, 3, 4].some((i) => str(it['vndrrstrctNm' + i]))) n.flags.push('자격확인')
  n.raw = it
  return finish(n, ctx)
}
const lhAdapter: Adapter = {
  chunkMs: 3 * 86400_000,
  async fetch(from, to, ctx) {
    const items = await callAll(LH, 'getOpenBidInfo', { tndrbidRegDtStart: ymd(from), tndrbidRegDtEnd: ymd(to), type: 'json', _type: 'json' }, 100, 30, ctx)
    return items.map((it) => lhNotice(it, ctx)).filter(Boolean) as Notice[]
  },
  async lookup(no, ctx) {
    const to = Date.now(), from = to - 60 * 86400_000
    const items = await callAll(LH, 'getOpenBidInfo', { tndrbidRegDtStart: ymd(from), tndrbidRegDtEnd: ymd(to), bidNum: no.trim(), type: 'json', _type: 'json' }, 100, 2, ctx)
    return items.map((it) => lhNotice(it, ctx)).filter(Boolean) as Notice[]
  },
}

// 방위사업청(국방 전자조달) — 시설 경쟁 · 국내 경쟁 공고 중 용역
const DAPA = 'https://apis.data.go.kr/1690000/BidPblancInfoService/'
function dapaNotice(it: any, ctx: Ctx): Notice | null {
  const div = String(it.busiDivs || '')
  if (div && !/용역/.test(div)) return null
  const n = blank('dapa', String(it.pblancNo || it.g2bPblancNo || '').trim(), String(it.pblancOdr || it.g2bPblancOdr || '000').trim())
  n.title = str(it.cntrwkNm) || str(it.bidNm); n.org_name = str(it.ornt); n.demand_name = n.org_name
  n.work_div = div || null; n.contract_method = str(it.cntrctMth); n.award_method = str(it.bidStle)
  n.base_amount = (int(it.baseAmnt) ?? int(it.bsicExpt)) || null
  n.reg_close_at = kstIso(it.bidPartcptRegistClosDt); n.bid_close_at = kstIso(it.biddocPresentnClosDt); n.open_at = kstIso(it.opengDt)
  n.notice_kind = str(it.pblancSe)
  n.flags.push('상세대기')                 // 목록에는 업종·지역이 없음 → 상세 오퍼레이션으로 채움(after)
  n.raw = { ...it, __list: it.cntrwkNo ? 'fclty' : 'dmstc' }
  return finish(n, ctx)
}
// 상세의 면허 목록: '[3588] 엔지니어링사업(토질, 지질)^[7378] 기술사사무소(토질,지질)' — 코드는 나라장터 업종코드와 같은 체계.
// 구분자 '^' 와 '|' 의 뜻(그리고/또는)을 명세가 밝히지 않아 하나라도 맞으면 통과(놓치지 않기 우선), '|' 가 섞이면 「자격 확인」
function dapaApplyDetail(n: Notice, d: any) {
  const licRaw = String(d.lcnsLmttList || '').trim()
  const items = licRaw ? licRaw.split(/[\^|]/).map((x) => x.trim()).filter(Boolean).map((x) => {
    const m = x.match(/^\[(\d{3,5})\]\s*(.*)$/)
    return m ? { code: m[1].padStart(4, '0'), name: m[2].trim() || m[1] } : { code: null, name: x }
  }) : []
  n.license_raw = licRaw ? licRaw.replace(/\^/g, ', ').replace(/\|/g, ' / ') : null
  n.license_groups = items.length ? [items] : []
  if (/\|/.test(licRaw) && /\^/.test(licRaw) && !n.flags.includes('자격확인')) n.flags.push('자격확인')
  const area = String(d.areaLmttList || '').replace(/\[\d+\]\s*/g, '').replace(/[\^|]/g, ', ').trim()
  n.region_raw = area || null; n.regions = regionShort(area)
  n.flags = n.flags.filter((f) => f !== '상세대기' && f !== '업종정보없음' && f !== '지역제한')
  if (area && !n.regions.length) n.flags.push('지역제한')
  n.est_price = int(d.estmPrce) || n.est_price
  const lw = num(d.scsbidLwltRt); n.lwlt_rate = lw && lw > 0 ? lw : null
  const rb = num(d.asessRtLwlt), re = num(d.asessRtUplmt)
  if (rb != null && re != null && !(rb === 0 && re === 0)) { n.range_begin = rb; n.range_end = re }
  const cm = String(d.copertnOutsrcFlflMthd || '')
  n.joint_allowed = /단독/.test(cm) ? false : (/공동|분담|주계약/.test(cm) ? true : n.joint_allowed)
  n.reg_close_at = kstIso(d.bidPartcptReqstClosDt || d.bidPartcptRegistClosDt) ?? n.reg_close_at
  n.award_method = str(d.sucbidrDecsnMth) || n.award_method
  n.contract_method = str(d.cntrctMth) || n.contract_method
  if (!n.base_amount) n.base_amount = int(d.baseAmnt) || null
}
async function dapaDetail(raw: any, ctx: Ctx): Promise<any | null> {
  const fclty = raw.__list === 'fclty' || !!raw.cntrwkNo
  const p: Record<string, string> = fclty
    ? { pblancYear: String(raw.pblancYear || ''), pblancSeCode: String(raw.pblancSeCode || ''), pblancNo: String(raw.pblancNo || ''), pblancOdr: String(raw.pblancOdr || ''), cntrwkNo: String(raw.cntrwkNo || ''), orntCode: String(raw.orntCode || '') }
    : { demandYear: String(raw.demandYear || ''), orntCode: String(raw.orntCode || ''), dcsNo: String(raw.dcsNo || ''), pblancNo: String(raw.pblancNo || ''), pblancOdr: String(raw.pblancOdr || '') }
  const r = await call(DAPA, fclty ? 'getFcltyCmpetBidPblancDetail' : 'getDmstcCmpetBidPblancDetail', { ...p, numOfRows: '10', pageNo: '1' })
  ctx.calls++
  return r.items[0] || null
}
const dapaAdapter: Adapter = {
  chunkMs: 3 * 86400_000,
  async fetch(from, to, ctx) {
    const p = { anmtDateBegin: ymd(from), anmtDateEnd: ymd(to), type: 'json', _type: 'json' }
    const a = await callAll(DAPA, 'getFcltyCmpetBidPblancList', p, 100, 20, ctx)
    const b = await callAll(DAPA, 'getDmstcCmpetBidPblancList', p, 100, 20, ctx)
    return [...a, ...b].map((it) => dapaNotice(it, ctx)).filter(Boolean) as Notice[]
  },
  async after(ctx, deadline) {
    // 공개수의(협상) 계획 — 경쟁 공고 목록에 없는 공고(예: 상주 건축감리). 목록은 최근 며칠만 돌려주고 날짜 조건을 받지 않음 → 회차마다 통째로
    // 상세 오퍼레이션의 인자는 명세에 없어 목록만(면허·지역 = 업종정보없음·지역정보없음 → 키워드 규칙). 2026-12-11 고래 대조에서 발견
    try {
      const nego: Notice[] = []
      for (const op of ['getFcltyOthbcVltrnNtatPlanList', 'getDmstcOthbcVltrnNtatPlanList']) {
        const items = await callAll(DAPA, op, {}, 300, 5, ctx)
        for (const it of items) {
          if (!/용역/.test(String(it.busiDivs || ''))) continue
          const n = blank('dapa', String(it.pblancNo || '').trim(), String(it.pblancOdr || '1').trim())
          n.title = str(it.cntrwkNm) || str(it.othbcNtatNm); n.org_name = str(it.ornt); n.demand_name = n.org_name
          n.work_div = '용역'; n.contract_method = '공개수의(협상)'; n.award_method = str(it.bidMth)
          n.base_amount = /단가/.test(String(it.bidMth || '')) ? null : ((int(it.baseAmnt) ?? int(it.bsicExpt)) || null)
          n.bid_close_at = kstIso(it.prqudoPresentnClosDt); n.open_at = kstIso(it.opengDt)
          n.notice_kind = str(it.progrsSttus); n.canceled = /취소/.test(String(it.progrsSttus || ''))
          n.flags.push('업종정보없음', '지역정보없음', '협상'); n.raw = { ...it, __list: 'nego' }
          if (n.notice_no) nego.push(finish(n, ctx))
        }
      }
      await save(nego)
    } catch (e) { console.warn('국방 공개수의 목록 실패', hide(String((e as Error)?.message || e)).slice(0, 120)) }
    // 상세를 아직 못 받은 공고(마감 전·마감 모름) — 한 건씩(공고마다 상세 1번)
    const { data } = await admin.from('bid_notices').select('*').eq('source', 'dapa').eq('is_latest', true)
      .contains('flags', ['상세대기']).or('bid_close_at.is.null,bid_close_at.gt.' + new Date().toISOString()).order('collected_at').limit(60)
    for (const row of data || []) {
      if (Date.now() > deadline) break
      const n = { ...row } as any as Notice
      let d: any = null
      try { d = await dapaDetail((row as any).raw || {}, ctx) } catch (e) { console.warn('국방 상세 실패', hide(String((e as Error)?.message || e)).slice(0, 120)) }
      if (d) {
        dapaApplyDetail(n, d)
        await admin.from('bid_notices').update({ license_groups: n.license_groups, license_raw: n.license_raw, region_raw: n.region_raw, regions: n.regions, flags: n.flags,
          est_price: n.est_price, base_amount: n.base_amount, lwlt_rate: n.lwlt_rate, range_begin: n.range_begin, range_end: n.range_end, joint_allowed: n.joint_allowed,
          reg_close_at: n.reg_close_at, award_method: n.award_method, contract_method: n.contract_method, collected_at: new Date().toISOString() }).eq('id', (row as any).id)
      } else {
        await admin.from('bid_notices').update({ collected_at: new Date().toISOString() }).eq('id', (row as any).id)
      }
    }
  },
}

// 한국가스공사 입찰정보(업종 정보 없음)
const KOGAS = 'https://apis.data.go.kr/B551210/bidInfoList2/'
function kogasNotice(it: any, ctx: Ctx): Notice | null {
  const w = String(it.WORK_TYPE_NAME || '')
  if (w && !/용역/.test(w)) return null
  const n = blank('kogas', String(it.NOTICE_CODE || '').trim(), '000')
  n.title = str(it.NOTICE_NAME); n.org_name = '한국가스공사'; n.demand_name = n.org_name
  n.work_div = w || null; n.contract_method = str(it.CONT_METHOD_NAME); n.award_method = str(it.BID_TYPE_NAME)
  n.bid_begin_at = kstIso(it.NOTICE_DT); n.bid_close_at = kstIso(it.END_DT); n.open_at = kstIso(it.OPEN_DT)
  n.canceled = String(it.CANCEL_YN) === 'Y'; n.notice_kind = n.canceled ? '취소' : null
  n.flags.push('업종정보없음', '지역정보없음'); n.raw = it
  return finish(n, ctx)
}
const kogasAdapter: Adapter = {
  chunkMs: 3 * 86400_000,
  async fetch(from, to, ctx) {
    const items = await callAll(KOGAS, 'getBidInfoList2', { DOCDATE_START: ymd(from), DOCDATE_END: ymd(to), type: 'json', _type: 'json' }, 100, 20, ctx)
    return items.map((it) => kogasNotice(it, ctx)).filter(Boolean) as Notice[]
  },
  async lookup(no, ctx) {
    const to = Date.now(), from = to - 60 * 86400_000
    const items = await callAll(KOGAS, 'getBidInfoList2', { DOCDATE_START: ymd(from), DOCDATE_END: ymd(to), NOTICE_CODE: no.trim(), type: 'json' }, 100, 2, ctx)
    return items.map((it) => kogasNotice(it, ctx)).filter(Boolean) as Notice[]
  },
}

// 한국수자원공사 전자조달 — 용역 입찰공고(달 단위 조회, 업종 정보 없음)
const KWATER = 'https://apis.data.go.kr/B500001/ebid/tndr3/'
function kwaterNotice(it: any, ctx: Ctx): Notice {
  const n = blank('kwater', String(it.tndrPbanno || '').trim(), '000')
  n.title = str(it.tndrPblancNm); n.org_name = '한국수자원공사' + (str(it.cntrctDeptNm) ? ' ' + it.cntrctDeptNm : ''); n.demand_name = '한국수자원공사'
  n.work_div = str(it.cntrctDivNm) || '용역'; n.contract_method = str(it.ctrmthdCdNm)
  n.est_price = int(it.tndrPlnprc) || null           // 0 = 아직 공개 안 됨(원문 확인 — 금액 모름)
  n.bid_begin_at = kstIso(it.tndrPblancDe); n.bid_close_at = kstIso(it.tndrPblancEnddt)
  n.notice_kind = str(it.tndrStat); n.flags.push('업종정보없음', '지역정보없음'); n.raw = it
  return finish(n, ctx)
}
const kwaterAdapter: Adapter = {
  chunkMs: 40 * 86400_000,
  async fetch(from, to, ctx) {
    const months = new Set([ym(from), ym(to)])
    const out: Notice[] = []
    for (const m of months) {
      const items = await callAll(KWATER, 'servcList', { searchDt: m, _type: 'json' }, 100, 30, ctx)
      out.push(...items.map((it) => kwaterNotice(it, ctx)))
    }
    return out
  },
}

const ADAPTERS: Record<string, Adapter> = { g2b: g2bAdapter, std: stdAdapter, lh: lhAdapter, dapa: dapaAdapter, kogas: kogasAdapter, kwater: kwaterAdapter }

// ── 저장 ────────────────────────────────────────────────────
// 이미 있는 줄의 값(면허·지역·기초금액)은 새 값이 비어 있으면 그대로 둔다
async function save(ns: Notice[]): Promise<{ count: number; fresh: number }> {
  if (!ns.length) return { count: 0, fresh: 0 }
  const uniq = new Map<string, Notice>()
  for (const n of ns) if (n.notice_no) uniq.set(n.source + '|' + n.notice_no + '|' + n.notice_ord, n)
  const list = [...uniq.values()]
  let fresh = 0
  for (let i = 0; i < list.length; i += 200) {
    const part = list.slice(i, i + 200)
    const src = part[0].source
    const { data: olds } = await admin.from('bid_notices').select('source,notice_no,notice_ord,license_groups,license_raw,region_raw,regions,base_amount,base_open_at,range_begin,range_end,lwlt_rate,est_price,joint_allowed,reg_close_at,flags')
      .eq('source', src).in('notice_no', [...new Set(part.map((p) => p.notice_no))])
    const om = new Map((olds || []).map((o: any) => [o.notice_no + '|' + o.notice_ord, o]))
    const now = new Date().toISOString()
    const rows = part.map((n) => {
      const o: any = om.get(n.notice_no + '|' + n.notice_ord)
      if (!o) fresh++
      const r: any = { ...n, collected_at: now }
      if (o) {
        if (!n.license_groups.length && Array.isArray(o.license_groups) && o.license_groups.length) {
          r.license_groups = o.license_groups; r.license_raw = o.license_raw; r.flags = r.flags.filter((f: string) => f !== '업종대기')
        }
        if (!n.regions.length && !n.region_raw && (o.region_raw || (o.regions || []).length)) {
          r.region_raw = o.region_raw; r.regions = o.regions; r.flags = r.flags.filter((f: string) => f !== '지역제한')
        }
        // 국방: 상세를 이미 받은 공고(상세대기·업종정보없음이 없는 예전 줄)는 목록만 다시 와도 상세값 유지
        const of: string[] = o.flags || []
        if (r.flags.includes('상세대기') && !of.includes('상세대기') && !of.includes('업종정보없음')) {
          r.flags = r.flags.filter((f: string) => f !== '상세대기')
          if (of.includes('자격확인') && !r.flags.includes('자격확인')) r.flags.push('자격확인')
          if (of.includes('지역제한') && !r.flags.includes('지역제한')) r.flags.push('지역제한')
          for (const k of ['joint_allowed', 'reg_close_at']) if (o[k] != null) r[k] = o[k]
        }
        for (const k of ['base_amount', 'base_open_at', 'range_begin', 'range_end', 'lwlt_rate', 'est_price']) if (r[k] == null && o[k] != null && o[k] !== 0) r[k] = o[k]
      }
      return r
    })
    const { error } = await admin.from('bid_notices').upsert(rows, { onConflict: 'source,notice_no,notice_ord' })
    if (error) throw new Error('저장 실패: ' + error.message)
  }
  return { count: list.length, fresh }
}
async function saveLateBsis(late: any[]) {
  for (const b of late || []) {
    const patch: any = {}
    const n = blank('g2b', '', ''); applyBsis(n, b)
    for (const k of ['base_amount', 'base_open_at', 'range_begin', 'range_end']) if ((n as any)[k] != null) patch[k] = (n as any)[k]
    if (!Object.keys(patch).length) continue
    await admin.from('bid_notices').update(patch).eq('source', 'g2b').eq('notice_no', String(b.bidNtceNo).trim()).eq('notice_ord', String(b.bidNtceOrd || '000').trim())
  }
}

// ── 출처 하나 수집(빈틈 없이: 커서는 성공한 기간만큼만 앞으로) ────────
async function collectSource(key: string, deadline: number, trigger: string, ctx: Ctx, again = false) {
  const ad = ADAPTERS[key]
  if (!ad) return { source: key, skipped: 'no-adapter' }
  const now = Date.now()
  // 잠금: 3분 안에 다른 실행이 시작했으면 건너뜀
  const lockBefore = new Date(now - SRC_LOCK_MS).toISOString()
  // again = 같은 실행의 두 번째 차례(이미 잠근 출처) — 잠금 시각만 새로
  const { data: locked } = again
    ? await admin.from('bid_sources').update({ last_run_at: new Date(now).toISOString() }).eq('key', key).select('*')
    : await admin.from('bid_sources').update({ last_run_at: new Date(now).toISOString() })
      .eq('key', key).or('last_run_at.is.null,last_run_at.lt.' + lockBefore).select('*')
  if (!locked || !locked.length) return { source: key, skipped: 'running' }
  const src: any = locked[0]
  const { data: st } = await admin.from('bid_settings').select('backfill_days').eq('id', 1).maybeSingle()
  const backfill = Math.max(1, Number(st?.backfill_days) || 14)
  let from = src.cursor_at ? new Date(src.cursor_at).getTime() - OVERLAP_MS : now - backfill * 86400_000
  from = Math.max(from, now - 60 * 86400_000)
  const to = now
  const startCalls = ctx.calls
  const logRow = { source: key, started_at: new Date(now).toISOString(), win_from: new Date(from).toISOString(), trigger }
  const { data: lg } = await admin.from('bid_collect_logs').insert(logRow).select('id').maybeSingle()
  let count = 0, fresh = 0, cursor = from, err: string | null = null
  try {
    while (cursor < to && Date.now() < deadline) {
      const end = Math.min(cursor + ad.chunkMs, to)
      const ns = await ad.fetch(cursor, end, ctx)
      const r = await save(ns)
      if ((ns as any).__lateBsis) await saveLateBsis((ns as any).__lateBsis)
      count += r.count; fresh += r.fresh
      cursor = end
      await admin.from('bid_sources').update({ cursor_at: new Date(cursor).toISOString() }).eq('key', key)
    }
    if (ad.after && Date.now() < deadline) await ad.after(ctx, deadline)
  } catch (e) {
    err = hide(String((e as Error)?.message || e)).slice(0, 300)
  }
  const today = dateKst(Date.now())
  const sameDay = src.today_date === today
  const upd: any = {
    last_count: count, today_date: today, today_count: (sameDay ? Number(src.today_count) || 0 : 0) + fresh,
  }
  if (err) { upd.last_error = err; upd.last_error_at = new Date().toISOString() }
  else { upd.last_success_at = new Date().toISOString(); upd.last_error = null }
  await admin.from('bid_sources').update(upd).eq('key', key)
  if (lg?.id) await admin.from('bid_collect_logs').update({ finished_at: new Date().toISOString(), win_to: new Date(cursor).toISOString(), ok: !err, count, calls: ctx.calls - startCalls, error: err }).eq('id', lg.id)
  return { source: key, ok: !err, count, fresh, reached: new Date(cursor).toISOString(), done: cursor >= to, error: err }
}

// ── 지난 공고 다시 받기(한 번만, 2026-12-14 tune1) ─────────────────
// 범위 = 지금 − BACKFILL_DAYS ~ 그 출처의 처음 정기 수집 시작 시각(+ 1시간 겹침). 앞 회차가 끝낸 곳(trigger 'backfill60' 의 win_to)부터 이어서.
// 넣는 것 = 투찰마감이 아직 안 지난 공고(마감 일시를 주지 않는 공고는 넣음) 중 DB 에 없는 것만(있는 줄은 고치지 않음). 커서·잠금은 건드리지 않음.
const BACKFILL_DAYS = 60
async function backfillSource(key: string, deadline: number) {
  const ad = ADAPTERS[key]
  if (!ad) return { source: key, error: '알 수 없는 출처' }
  const { data: src } = await admin.from('bid_sources').select('key,enabled,kind').eq('key', key).maybeSingle()
  if (!src || src.kind !== 'api' || !src.enabled) return { source: key, error: '꺼진 출처는 다시 받지 않습니다' }
  const { data: first } = await admin.from('bid_collect_logs').select('win_from').eq('source', key).neq('trigger', 'backfill60')
    .not('win_from', 'is', null).order('win_from').limit(1).maybeSingle()
  if (!first?.win_from) return { source: key, error: '정기 수집 기록이 없습니다' }
  const end = new Date(first.win_from).getTime() + OVERLAP_MS
  const { data: last } = await admin.from('bid_collect_logs').select('win_to').eq('source', key).eq('trigger', 'backfill60')
    .not('win_to', 'is', null).order('win_to', { ascending: false }).limit(1).maybeSingle()
  const now = Date.now()
  const from = last?.win_to ? new Date(last.win_to).getTime() : now - BACKFILL_DAYS * 86400_000
  if (from >= end) return { source: key, done: true, note: '이미 끝남' }
  const ctx = await makeCtx()
  const { data: lg } = await admin.from('bid_collect_logs').insert({ source: key, started_at: new Date(now).toISOString(), win_from: new Date(from).toISOString(), trigger: 'backfill60' }).select('id').maybeSingle()
  let cursor = from, got = 0, open = 0, fresh = 0, err: string | null = null
  try {
    while (cursor < end && Date.now() < deadline) {
      const e = Math.min(cursor + ad.chunkMs, end)
      const ns = await ad.fetch(cursor, e, ctx)
      got += ns.length
      const live = ns.filter((n) => !n.canceled && (!n.bid_close_at || Date.parse(n.bid_close_at) > Date.now()))
      open += live.length
      const add: Notice[] = []
      for (let i = 0; i < live.length; i += 200) {
        const part = live.slice(i, i + 200)
        const { data: have } = await admin.from('bid_notices').select('notice_no,notice_ord').eq('source', key).in('notice_no', [...new Set(part.map((p) => p.notice_no))])
        const hs = new Set((have || []).map((h: any) => h.notice_no + '|' + h.notice_ord))
        for (const n of part) if (!hs.has(n.notice_no + '|' + n.notice_ord)) add.push(n)
      }
      if (add.length) { const r = await save(add); fresh += r.fresh }
      cursor = e
    }
  } catch (e) {
    err = hide(String((e as Error)?.message || e)).slice(0, 300)
  }
  if (lg?.id) await admin.from('bid_collect_logs').update({ finished_at: new Date().toISOString(), win_to: new Date(cursor).toISOString(), ok: !err, count: fresh, calls: ctx.calls, error: err }).eq('id', lg.id)
  return { source: key, ok: !err, got, open, fresh, calls: ctx.calls, reached: new Date(cursor).toISOString(), done: cursor >= end, error: err }
}

async function makeCtx(): Promise<Ctx> {
  const { data: st } = await admin.from('bid_settings').select('private_patterns').eq('id', 1).maybeSingle()
  const { data: ss } = await admin.from('bid_sources').select('key,enabled')
  return { privatePatterns: (st?.private_patterns as string[]) || [], calls: 0, enabled: new Set((ss || []).filter((s: any) => s.enabled).map((s: any) => s.key)) }
}
async function collectAll(only: string | null, trigger: string) {
  if (!KEY) throw new Error('서비스키(Secret DATA_GO_KR_KEY)가 없습니다.')
  const deadline = Date.now() + BUDGET_MS
  const ctx = await makeCtx()
  const { data: ss } = await admin.from('bid_sources').select('key,enabled,kind,sort').eq('kind', 'api').order('sort')
  // 출처별 시간 몫(2026-12-10 보완): 남은 시간을 남은 출처 수로 나눠 차례로 → 한 출처(백필 중인 나라장터)가 시간을 다 쓰지 않게.
  // 몫 안에 끝내지 못한 출처(백필 중)는 남은 시간으로 한 번 더. 커서는 성공한 기간만큼만 앞으로 가므로 빈틈 없음.
  const list = (ss || []).filter((s: any) => (only ? s.key === only : s.enabled))
  const out: any[] = []
  for (let i = 0; i < list.length; i++) {
    const left = deadline - Date.now()
    if (left <= 0) { out.push({ source: list[i].key, skipped: 'time' }); continue }
    const share = Date.now() + Math.max(8_000, Math.floor(left / (list.length - i)))
    out.push(await collectSource(list[i].key, Math.min(share, deadline), trigger, ctx))
  }
  for (const r of out.slice()) {
    if (Date.now() > deadline - 8_000) break
    if (r && r.ok && r.done === false) out.push({ ...(await collectSource(r.source, deadline, trigger, ctx, true)), pass: 2 })
  }
  return { results: out, calls: ctx.calls }
}

// ── 알림 ────────────────────────────────────────────────────
const RANK: Record<string, number> = { '가능': 3, '협정': 2, '확인': 1, '불가': 0 }
async function bestVerdicts(ids: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>()
  const { data: ents } = await admin.from('bid_entities').select('id').eq('active', true)
  const act = new Set((ents || []).map((e: any) => e.id))
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await admin.from('bid_notice_judgments').select('notice_id,entity_id,verdict').in('notice_id', ids.slice(i, i + 300))
    for (const j of data || []) {
      if (!act.has(j.entity_id)) continue
      const cur = m.get(j.notice_id)
      if (!cur || RANK[j.verdict] > RANK[cur]) m.set(j.notice_id, j.verdict)
    }
  }
  return m
}
async function summaryFor(sinceIso: string) {
  const { data } = await admin.from('bid_notices').select('id,title,bid_close_at').eq('is_latest', true).eq('canceled', false)
    .gt('first_seen_at', sinceIso).or('bid_close_at.is.null,bid_close_at.gt.' + new Date().toISOString()).limit(2000)
  const v = await bestVerdicts((data || []).map((d: any) => d.id))
  const c = { '가능': 0, '협정': 0, '확인': 0 } as Record<string, number>
  for (const d of data || []) { const x = v.get(d.id); if (x && x in c) c[x]++ }
  return c
}
async function deadlineFor(kind: 'reg_d1' | 'close_d0', day: string) {
  const col = kind === 'reg_d1' ? 'reg_close_at' : 'bid_close_at'
  const fromIso = day + 'T00:00:00+09:00', toIso = day + 'T23:59:59+09:00'
  const { data } = await admin.from('bid_notices').select('id,source,notice_no,title,' + col).eq('is_latest', true).eq('canceled', false)
    .gte(col, fromIso).lte(col, toIso).limit(500)
  const list = (data || []) as any[]
  if (!list.length) return []
  const { data: rv } = await admin.from('bid_reviews').select('source,notice_no,status').in('notice_no', [...new Set(list.map((x) => x.notice_no))])
  const st = new Map((rv || []).map((r: any) => [r.source + '|' + r.notice_no, r.status]))
  const v = await bestVerdicts(list.map((x) => x.id))
  return list.filter((x) => {
    const s = st.get(x.source + '|' + x.notice_no) || 'new'
    if (s === 'skip') return false
    if (s === 'join') return true
    const vv = v.get(x.id); return vv === '가능' || vv === '협정' || vv === '확인'
  })
}
function summaryText(c: Record<string, number>) {
  return '새 참여 가능 ' + c['가능'] + '건 · 협정 필요 ' + c['협정'] + '건 · 확인 필요 ' + c['확인'] + '건'
}
function deadlineText(kind: string, list: any[]) {
  const head = (kind === 'reg_d1' ? '내일 참가신청 마감 ' : '오늘 투찰 마감 ') + list.length + '건'
  const names = list.slice(0, 2).map((x) => String(x.title || '').slice(0, 24)).join(' / ')
  return head + (names ? ' — ' + names + (list.length > 2 ? ' 외' : '') : '')
}
async function deliver(targets: Array<PushSub & { sub_id: string; user_id: string }>, payload: unknown) {
  const { data: v } = await admin.rpc('push_vapid_get', {})
  if (!v || !(v as any).public || !(v as any).private) return { sent: 0, error: 'VAPID 키 없음' }
  const vapid = { publicKey: (v as any).public, privateJwk: (v as any).private, subject: SUBJECT }
  const ok: string[] = [], gone: string[] = [], fail: string[] = []
  for (const t of targets) {
    const r = await sendPush(t, payload, vapid, { ttl: 6 * 3600, urgency: 'normal' })
    if (r.status >= 200 && r.status < 300) ok.push(t.sub_id)
    else if (r.status === 404 || r.status === 410) gone.push(t.sub_id)
    else fail.push(t.sub_id)
  }
  if (ok.length || gone.length || fail.length) await admin.rpc('push_mark', { p_ok: ok, p_gone: gone, p_fail: fail })
  return { sent: ok.length, gone: gone.length, failed: fail.length }
}
// 같은 알림은 사람마다 한 번만(bid_push_logs 유일키) — 처음 기록된 사람에게만 보냄
async function sendOnce(kind: string, ref: string, payload: unknown) {
  const { data: tg } = await admin.rpc('bid_push_targets', {})
  const targets = (tg || []) as any[]
  const users = [...new Set(targets.map((t) => t.user_id))]
  if (!users.length) return { sent: 0, users: 0 }
  const { data: ins } = await admin.from('bid_push_logs').upsert(users.map((u) => ({ kind, ref, user_id: u })), { onConflict: 'kind,ref,user_id', ignoreDuplicates: true }).select('user_id')
  const fresh = new Set((ins || []).map((r: any) => r.user_id))
  const mine = targets.filter((t) => fresh.has(t.user_id))
  if (!mine.length) return { sent: 0, users: 0, dup: true }
  return { users: fresh.size, ...(await deliver(mine, payload)) }
}
const SLOT_MARK = '00000000-0000-0000-0000-000000000000'
async function notifyTick() {
  const { data: st } = await admin.from('bid_settings').select('notify_enabled,notify_times').eq('id', 1).maybeSingle()
  if (!st || !st.notify_enabled) return { skipped: 'off' }
  const times = ((st.notify_times as string[]) || []).filter((t) => /^\d{2}:\d{2}$/.test(t)).sort()
  if (!times.length) return { skipped: 'no-times' }
  const now = Date.now(), today = dateKst(now)
  const out: any[] = []
  for (let i = 0; i < times.length; i++) {
    const slot = new Date(today + 'T' + times[i] + ':00+09:00').getTime()
    if (now < slot || now >= slot + 3600_000) continue                       // 알림 시각 뒤 첫 회차(1시간 안)
    const ref = today + ' ' + times[i]
    // 이 시각을 처리했는지 표시(사람 없음 표시줄)
    const { data: mark } = await admin.from('bid_push_logs').upsert([{ kind: 'slot', ref, user_id: SLOT_MARK }], { onConflict: 'kind,ref,user_id', ignoreDuplicates: true }).select('id')
    if (!mark || !mark.length) continue
    const prev = i > 0 ? new Date(today + 'T' + times[i - 1] + ':00+09:00').getTime() : new Date(today + 'T' + times[times.length - 1] + ':00+09:00').getTime() - 86400_000
    const c = await summaryFor(new Date(prev).toISOString())
    if (c['가능'] + c['협정'] + c['확인'] > 0) {
      out.push({ summary: await sendOnce('summary', ref, { title: '입찰공고', body: summaryText(c), tag: 'bid-summary', url: 'admin-bid.html#notices/new' }) })
    }
    if (i === 0) {                                                           // 하루 첫 알림 시각 = 마감 알림
      const tomorrow = dateKst(now + 86400_000)
      const d1 = await deadlineFor('reg_d1', tomorrow)
      if (d1.length) out.push({ reg_d1: await sendOnce('reg_d1', today, { title: '입찰 참가신청 마감', body: deadlineText('reg_d1', d1), tag: 'bid-reg', url: 'admin-bid.html#notices' }) })
      const d0 = await deadlineFor('close_d0', today)
      if (d0.length) out.push({ close_d0: await sendOnce('close_d0', today, { title: '입찰 투찰 마감', body: deadlineText('close_d0', d0), tag: 'bid-close', url: 'admin-bid.html#notices' }) })
    }
  }
  return { slots: out }
}
async function preview() {
  const now = Date.now()
  const c = await summaryFor(new Date(now - 86400_000).toISOString())
  const d1 = await deadlineFor('reg_d1', dateKst(now + 86400_000))
  const d0 = await deadlineFor('close_d0', dateKst(now))
  return { summary: summaryText(c), counts: c, reg_d1: deadlineText('reg_d1', d1), close_d0: deadlineText('close_d0', d0), reg_d1_n: d1.length, close_d0_n: d0.length }
}

// ── 요청 처리 ─────────────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'POST 만 허용됩니다.' })
  try {
    let body: any = {}
    try { body = await req.json() } catch { /* 빈 몸 */ }
    const action = String(body.action || '')

    const hook = req.headers.get('x-hook-token')
    if (hook) {
      const { data: ok, error } = await admin.rpc('bid_hook_ok', { p_token: hook })
      if (error || ok !== true) return json(401, { error: '인증에 실패했습니다.' })
      if (action === 'backfill') {
        if (!KEY) return json(500, { error: '서비스키가 없습니다.' })
        return json(200, { ok: true, ...(await backfillSource(String(body.source || ''), Date.now() + BUDGET_MS)) })
      }
      if (action !== 'tick') return json(400, { error: '알 수 없는 action 입니다.' })
      const c = await collectAll(null, 'cron')
      const n = await notifyTick()
      return json(200, { ok: true, collect: c, notify: n })
    }

    const auth = req.headers.get('Authorization') || ''
    if (!auth.startsWith('Bearer ')) return json(401, { error: '로그인이 필요합니다.' })
    const caller = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { autoRefreshToken: false, persistSession: false } })
    const { data: who, error: whoErr } = await caller.auth.getUser()
    if (whoErr || !who?.user) return json(401, { error: '로그인이 필요합니다.' })
    const { data: can, error: permErr } = await caller.rpc('has_perm', { p_key: 'bid' })
    if (permErr) return json(500, { error: '권한을 확인하지 못했습니다.' })
    if (can !== true) return json(403, { error: '입찰관리 권한이 있는 사람만 쓸 수 있습니다.' })
    const { data: me } = await admin.from('users').select('id,role').eq('auth_id', who.user.id).maybeSingle()

    if (action === 'collect') {
      if (me?.role !== 'admin') return json(403, { error: '지금 수집은 관리자만 할 수 있습니다(30분마다 자동으로 받습니다).' })
      const only = body.source ? String(body.source) : null
      if (only && !ADAPTERS[only]) return json(400, { error: '알 수 없는 출처입니다.' })
      return json(200, { ok: true, ...(await collectAll(only, 'manual')) })
    }
    if (action === 'lookup') {
      const src = String(body.source || ''), no = String(body.no || '').trim()
      const ad = ADAPTERS[src]
      if (!ad || !ad.lookup) return json(400, { error: '이 출처는 공고번호로 찾을 수 없습니다 — 직접 입력해 주세요.' })
      if (!no || no.length > 40) return json(400, { error: '공고번호를 넣어 주세요.' })
      if (!KEY) return json(500, { error: '서비스키가 등록되지 않았습니다(관리자에게 문의).' })
      const ctx = await makeCtx()
      const ns = await ad.lookup(no, ctx)
      if (!ns.length) return json(404, { error: '그 출처에서 이 공고번호를 찾지 못했습니다 — 직접 입력해 주세요.' })
      await save(ns)
      return json(200, { ok: true, count: ns.length, notice_no: ns[0].notice_no, source: src })
    }
    if (action === 'notify_preview') return json(200, { ok: true, ...(await preview()) })
    if (action === 'notify_test') {
      const p = await preview()
      const { data: tg } = await admin.rpc('bid_push_targets', { p_user: me?.id })
      const targets = (tg || []) as any[]
      if (!targets.length) return json(200, { ok: true, sent: 0, targets: 0, note: '이 계정에 알림을 켠 기기가 없습니다(내 정보 → 휴대폰 앱 · 알림).' })
      const a = await deliver(targets, { title: '입찰공고(시험)', body: p.summary, tag: 'bid-test-summary', url: 'admin-bid.html#notices/new' })
      const b = await deliver(targets, { title: '입찰 마감(시험)', body: p.reg_d1 + ' · ' + p.close_d0, tag: 'bid-test-deadline', url: 'admin-bid.html#notices' })
      return json(200, { ok: true, targets: targets.length, summary: a, deadline: b, preview: p })
    }
    return json(400, { error: '알 수 없는 요청입니다.' })
  } catch (e) {
    return json(502, { error: hide(String((e as Error)?.message || e)).slice(0, 300) })
  }
})
