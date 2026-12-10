// Supabase Edge Function: g2b-contract (2026-12-10, v2.33.0)
// 조달청 「나라장터 계약정보서비스」(용역)를 서버에서 불러 정규화 → 캐시 표 g2b_contracts 에 넣는다.
//   action 'lookup' {no}        : 계약번호(R26TA02453980 / -01) 한 건 — 최초(00)부터 마지막 변경 차수까지 모아 한 줄로
//   action 'scan'   {days,force}: 최근 N일(기본 설정값) 우리 회사 계약 — 7일씩 나눠, 설정의 기관 낱말(insttNm)로 거른 뒤 업체 목록의 사업자번호로 고름
//   action 'ping'               : 나라장터 접속 확인(1건)
// 권한: 로그인 + has_perm('project_admin')(공정관리 관리 탭 = 프로젝트 등록 권한자). 그 밖 401/403. 서버 키(service_role)로 부르면 시스템 호출.
// 화이트라벨: API 주소·사업자번호·기관 낱말·기간·횟수 = DB app_settings.g2b(config.js G2B 사본, 관리자가 화면을 열면 Sysbar 가 복사).
// 서비스키 = Secret DATA_GO_KR_KEY. 응답·오류·로그에 키를 넣지 않는다(오류 문구에서 가림).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const KEY = Deno.env.get('DATA_GO_KR_KEY') ?? ''
const hide = (s: string) => (KEY ? s.split(KEY).join('****').split(encodeURIComponent(KEY)).join('****') : s)

type Cfg = {
  api_base: string; op: string; biz_no: string; instt_keywords: string[]; scan_days: number; page_rows: number
  lookup_per_hour: number; scan_min_minutes: number; max_orders: number; bid_regex: string; private_regex: string
  small_clause: string; bid_over: number
}
const DEF: Cfg = {
  api_base: 'https://apis.data.go.kr/1230000/ao/CntrctInfoService/', op: 'getCntrctInfoListServcPPSSrch', biz_no: '',
  instt_keywords: [], scan_days: 30, page_rows: 999, lookup_per_hour: 120, scan_min_minutes: 10, max_orders: 30,
  bid_regex: '(일반|제한|지명)\\s*경쟁|입찰', private_regex: '수의', small_clause: '25\\s*조\\s*(①|제?\\s*1\\s*항)\\s*(제\\s*)?5\\s*호', bid_over: 22000000,
}

// ── 나라장터 호출 ──────────────────────────────────────────────
async function g2b(cfg: Cfg, params: Record<string, string>): Promise<{ items: any[]; total: number }> {
  const q = new URLSearchParams({ serviceKey: KEY, type: 'json', ...params })
  let res: Response
  try {
    res = await fetch(cfg.api_base + cfg.op + '?' + q.toString(), { signal: AbortSignal.timeout(40000) })
  } catch (e) {
    throw new Error('나라장터에 연결하지 못했습니다: ' + hide(String((e as Error)?.message || e)).slice(0, 120))
  }
  const text = await res.text()
  let j: any
  try { j = JSON.parse(text) } catch { throw new Error('나라장터 응답을 읽지 못했습니다(HTTP ' + res.status + '): ' + hide(text).slice(0, 120)) }
  const err = j['nkoneps.com.response.ResponseError'] || (j.response && j.response.header && j.response.header.resultCode !== '00' ? j.response : null)
  if (err) {
    const h = err.header || {}
    throw new Error('나라장터 오류 ' + (h.resultCode || '') + ' ' + (h.resultMsg || ''))
  }
  const body = (j.response && j.response.body) || {}
  let items = body.items || []
  if (!Array.isArray(items)) items = items.item ? (Array.isArray(items.item) ? items.item : [items.item]) : []
  return { items, total: Number(body.totalCount || 0) }
}

// ── 정규화 ───────────────────────────────────────────────────
const d10 = (s: string) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : (s && /^\d{8}$/.test(s) ? s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8) : null))
const num = (s: unknown) => { const n = Number(String(s ?? '').replace(/[^0-9.-]/g, '')); return isFinite(n) ? n : 0 }
function parseCorps(s: string) {
  // [1^주계약업체^단독^업체명^대표^국가^지분^…^^사업자번호],[2^…]
  return String(s || '').split(/\]\s*,\s*\[/).map(x => x.replace(/^\[|\]$/g, '').split('^')).filter(f => f.length >= 7)
    .map(f => ({ role: f[1] || '', type: f[2] || '', name: f[3] || '', share: num(f[6]), bizno: String(f[f.length - 1] || '').replace(/[^0-9]/g, '') }))
}
function firstDemand(s: string) { const m = String(s || '').match(/^\[?\d+\^[^^]*\^([^^]*)/); return m ? m[1] : null }
function refOf(it: any) { return String(it.cntrctRefNo || it.dcsnCntrctNo || '') }   // R26TA0245398000 = 번호 13 + 차수 2
function pickLatest(items: any[]) { return items.slice().sort((a, b) => String(b.rgstDt || '').localeCompare(String(a.rgstDt || '')))[0] }

function methodOf(cfg: Cfg, it: any, amount: number) {
  // 기준(2026-12-10): 입찰 = 공고(입찰공고번호)가 있는 계약(견적입찰 포함), 수의 = 공고 없는 1인 견적 수의
  const ntce = String(it.ntceNo || '').trim()
  const raw = String(it.cntrctCnclsMthdNm || '')
  if (ntce) return { method: '입찰', check: null }
  if (new RegExp(cfg.bid_regex).test(raw)) return { method: '입찰', check: null }
  if (new RegExp(cfg.private_regex).test(raw)) {
    const small = new RegExp(cfg.small_clause).test(String(it.baseLawNm || ''))
    const w = amount ? amount.toLocaleString('ko-KR') + '원' : ''
    return { method: '수의', check: '확인 필요 — 나라장터에 공고번호가 없어 1인 견적 수의로 판단' + (small && amount > cfg.bid_over ? '(소액수의 ' + w + ', 견적입찰이었으면 입찰로)' : '') }
  }
  return { method: null, check: '확인 필요 — 계약방법 「' + raw + '」: 공고가 있었으면 입찰, 없었으면 수의' }
}

function normalize(cfg: Cfg, byOrder: Map<number, any>) {
  const orders = [...byOrder.keys()].sort((a, b) => a - b)
  const first = byOrder.get(orders[0]), last = byOrder.get(orders[orders.length - 1])
  const ref = refOf(last), base = ref.slice(0, 13), lastOrder = orders[orders.length - 1]
  const total = num(last.totCntrctAmt), thisAmt = num(last.thtmCntrctAmt)
  const amount = total > 0 ? total : thisAmt
  const corps = parseCorps(last.corpList)
  const ours = corps.find(c => cfg.biz_no && c.bizno === cfg.biz_no) || null
  const joint = String(last.cmmnCntrctYn || '') === 'Y' || corps.length > 1
  const m = methodOf(cfg, { ...last, ntceNo: last.ntceNo || first.ntceNo }, amount)
  return {
    base_no: base, last_order: lastOrder, contract_no: base + '-' + String(lastOrder).padStart(2, '0'),
    name: last.cntrctNm || null, instt_name: last.cntrctInsttNm || null, demand_name: firstDemand(last.dminsttList),
    contract_date: d10(first.cntrctDate) || d10(first.cntrctCnclsDate), change_date: lastOrder > 0 ? d10(last.cntrctDate) : null,
    start_date: d10(first.wbgnDate) || d10(last.wbgnDate), end_date: d10(last.ttalScmpltDate) || d10(last.thtmScmpltDate),
    total_amount: total || null, this_amount: thisAmt || null, amount: amount || null,
    our_share: ours ? ours.share : null, our_amount: ours && amount ? Math.round(amount * ours.share / 100) : null,
    joint, joint_type: ours ? ours.type : (corps[0] ? corps[0].type : null), corps,
    long_term: last.lngtrmCtnuDivNm || null, method_raw: last.cntrctCnclsMthdNm || null, base_law: last.baseLawNm || null,
    ntce_no: String(last.ntceNo || first.ntceNo || '').trim() || null, method: m.method, method_check: m.check,
    raw: Object.fromEntries(orders.map(o => [String(o).padStart(2, '0'), byOrder.get(o)])),
    ours: !!ours, fetched_at: new Date().toISOString(),
  }
}

// 계약번호 앞 13자리의 차수 00 부터 차례로(이미 받은 차수는 건너뜀). 00 이 없어도 01 부터는 봄
async function fetchOrders(cfg: Cfg, base: string, byOrder = new Map<number, any>()) {
  for (let o = 0; o <= cfg.max_orders; o++) {
    if (byOrder.has(o)) continue
    const r = await g2b(cfg, { inqryDiv: '2', dcsnCntrctNo: base + String(o).padStart(2, '0'), numOfRows: '10', pageNo: '1' })
    if (!r.items.length) { if (o === 0) continue; if (![...byOrder.keys()].some(k => k > o)) break; continue }
    byOrder.set(o, pickLatest(r.items))
  }
  return byOrder
}
async function lookup(cfg: Cfg, input: string) {
  const s = String(input || '').toUpperCase().replace(/\s/g, '')
  const m = s.match(/^([A-Z0-9]{13})(?:-?(\d{2}))?$/)
  if (!m) throw Object.assign(new Error('계약번호 모양이 아닙니다(예: R26TA02453980 또는 R26TA02453980-01)'), { status: 400 })
  const byOrder = await fetchOrders(cfg, m[1])
  if (!byOrder.size) return null
  return normalize(cfg, byOrder)
}

function weeks(days: number) {
  const out: [string, string][] = [], fmt = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '')
  const end = new Date(Date.now() + 9 * 3600e3)        // 한국 날짜
  let cur = new Date(end)
  const start = new Date(end.getTime() - (days - 1) * 86400e3)
  while (cur >= start) {
    const from = new Date(Math.max(start.getTime(), cur.getTime() - 6 * 86400e3))
    out.push([fmt(from), fmt(cur)])
    cur = new Date(from.getTime() - 86400e3)
  }
  return out
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const auth = req.headers.get('Authorization') || ''
    if (!auth.startsWith('Bearer ')) return json(401, { error: '로그인이 필요합니다.' })
    const url = Deno.env.get('SUPABASE_URL') ?? ''
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') ?? '', { global: { headers: { Authorization: auth } } })
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { autoRefreshToken: false, persistSession: false } })
    // 시스템 호출 = 서버 키(service_role)로 부름(사무실 PC 예약 작업·점검용 — 이 키를 가진 쪽은 이미 DB 전체 권한)
    //   판정 = 토큰 role 이 service_role 이고, 그 토큰으로 서버 전용 표(g2b_api_calls — authenticated 권한 없음)를 실제로 읽을 수 있을 때만(위조 토큰은 DB 가 거부)
    let uid: string | null = null, system = false
    try {
      const tok = auth.slice(7), pl = JSON.parse(atob(tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
      if (pl && pl.role === 'service_role') {
        const t = createClient(url, tok, { auth: { autoRefreshToken: false, persistSession: false } })
        const { error } = await t.from('g2b_api_calls').select('id', { head: true, count: 'exact' }).limit(1)
        system = !error
      }
    } catch { /* 사용자 토큰 */ }
    if (!system) {
      const { data: who, error: whoErr } = await caller.auth.getUser()
      if (whoErr || !who?.user) return json(401, { error: '로그인이 필요합니다.' })
      const { data: can, error: permErr } = await caller.rpc('has_perm', { p_key: 'project_admin' })
      if (permErr) return json(500, { error: '권한을 확인하지 못했습니다.' })
      if (can !== true) return json(403, { error: '공정관리 관리 권한이 있는 사람만 쓸 수 있습니다.' })
      const { data: me } = await admin.from('users').select('id').eq('auth_id', who.user.id).maybeSingle()
      uid = me?.id ?? null
    }
    if (!KEY) return json(500, { error: '나라장터 서비스키가 등록되지 않았습니다(관리자에게 문의).' })

    const { data: st } = await admin.from('app_settings').select('g2b').eq('id', 1).maybeSingle()
    const cfg: Cfg = { ...DEF, ...((st?.g2b as Partial<Cfg>) || {}) }
    cfg.biz_no = String(cfg.biz_no || '').replace(/[^0-9]/g, '')

    let body: any = {}
    try { body = await req.json() } catch { /* 빈 몸 */ }
    const action = String(body.action || '')

    // 횟수 제한 + 오래된 호출 기록 정리(캐시)
    await admin.from('g2b_api_calls').delete().lt('at', new Date(Date.now() - 3 * 86400e3).toISOString())
    if (action === 'lookup' || action === 'ping') {
      const { count } = await admin.from('g2b_api_calls').select('id', { count: 'exact', head: true })
        .eq('user_id', uid).in('action', ['lookup', 'ping']).gte('at', new Date(Date.now() - 3600e3).toISOString())
      if ((count ?? 0) >= cfg.lookup_per_hour) return json(429, { error: '조회가 너무 많습니다. 잠시 뒤에 다시 해 주세요(한 시간 ' + cfg.lookup_per_hour + '번).' })
    }

    if (action === 'ping') {
      await admin.from('g2b_api_calls').insert({ user_id: uid, action })
      const t = Date.now()
      const r = await g2b(cfg, { inqryDiv: '1', inqryBgnDate: weeks(1)[0][0], inqryEndDate: weeks(1)[0][1], numOfRows: '1', pageNo: '1' })
      return json(200, { ok: true, total: r.total, ms: Date.now() - t })
    }

    if (action === 'lookup') {
      await admin.from('g2b_api_calls').insert({ user_id: uid, action })
      const row = await lookup(cfg, String(body.no || ''))
      if (!row) return json(404, { error: '나라장터에서 이 계약번호를 찾지 못했습니다. 자체 조달 기관(한전·코레일·수자원공사 등) 계약은 나라장터에 없습니다 — 계약서 PDF 로 채우거나 직접 입력해 주세요.' })
      const { ours, ...save } = row
      const { data: proj } = await admin.from('projects').select('id,g2b_contract_no').like('g2b_contract_no', save.base_no + '%')
      const pid = (proj || []).find(p => String(p.g2b_contract_no || '').slice(0, 13) === save.base_no)?.id ?? null
      const { data: prev } = await admin.from('g2b_contracts').select('seen_in_scan_at').eq('base_no', save.base_no).maybeSingle()
      await admin.from('g2b_contracts').upsert({ ...save, project_id: pid, seen_in_scan_at: prev?.seen_in_scan_at ?? null })
      return json(200, { ok: true, row: { ...save, project_id: pid, ours } })
    }

    if (action === 'scan') {
      if (!cfg.biz_no) return json(500, { error: '회사 사업자번호 설정이 없습니다(config COMPANY_BIZ_NO → 관리자가 화면을 한 번 열면 복사됩니다).' })
      if (!cfg.instt_keywords.length) return json(500, { error: '나라장터 기간 조회용 기관 낱말 설정이 없습니다(config G2B.INSTT_KEYWORDS).' })
      const days = Math.min(Math.max(Number(body.days) || cfg.scan_days, 1), 90)
      const { data: sync } = await admin.from('g2b_sync').select('*').eq('id', 1).maybeSingle()
      const recent = sync?.last_scan_at && Date.now() - new Date(sync.last_scan_at).getTime() < cfg.scan_min_minutes * 60e3
      if (recent && !body.force) return json(200, { ok: true, skipped: 'recent', last_scan_at: sync.last_scan_at, result: sync.last_result })
      if (recent && body.force) return json(429, { error: '기간 조회는 ' + cfg.scan_min_minutes + '분에 한 번만 할 수 있습니다.' })
      // 동시 호출 막기: 3분 안에 다른 조회가 시작됐으면 거절
      const lockBefore = new Date(Date.now() - 3 * 60e3).toISOString()
      const { data: locked } = await admin.from('g2b_sync').update({ scan_lock_at: new Date().toISOString() })
        .eq('id', 1).or('scan_lock_at.is.null,scan_lock_at.lt.' + lockBefore).select('id')
      if (!locked || !locked.length) return json(409, { error: '다른 사람이 지금 나라장터를 조회하고 있습니다. 잠시 뒤에 다시 열어 주세요.' })
      await admin.from('g2b_api_calls').insert({ user_id: uid, action })
      try {
        const found = new Map<string, Map<number, any>>()
        let calls = 0, rows = 0
        for (const [from, to] of weeks(days)) {
          for (const kw of cfg.instt_keywords) {
            for (let page = 1; page <= 20; page++) {
              const r = await g2b(cfg, { inqryDiv: '1', inqryBgnDate: from, inqryEndDate: to, insttNm: kw, numOfRows: String(cfg.page_rows), pageNo: String(page) })
              calls++; rows += r.items.length
              for (const it of r.items) {
                if (!parseCorps(it.corpList).some(c => c.bizno === cfg.biz_no)) continue
                const ref = refOf(it); if (ref.length < 15) continue
                const b = ref.slice(0, 13), o = Number(ref.slice(13, 15)) || 0
                if (!found.has(b)) found.set(b, new Map())
                const mo = found.get(b)!; const prev = mo.get(o)
                if (!prev || String(it.rgstDt || '') > String(prev.rgstDt || '')) mo.set(o, it)
              }
              if (page * cfg.page_rows >= r.total) break
            }
          }
        }
        // 캐시 저장(이미 있는 줄은 차수가 더 크거나 같을 때만 덮음) + 공정관리 연결
        const { data: projs } = await admin.from('projects').select('id,g2b_contract_no').not('g2b_contract_no', 'is', null)
        const pmap = new Map<string, string>(); (projs || []).forEach(p => pmap.set(String(p.g2b_contract_no).slice(0, 13), p.id))
        const { data: olds } = await admin.from('g2b_contracts').select('base_no,last_order,raw').in('base_no', [...found.keys()].length ? [...found.keys()] : ['-'])
        const omap = new Map<string, any>(); (olds || []).forEach(o => omap.set(o.base_no, o))
        const now = new Date().toISOString(), up: any[] = []
        for (const [b, mo] of found) {
          const old = omap.get(b)
          if (old && old.raw) for (const [k, v] of Object.entries(old.raw)) if (!mo.has(Number(k))) mo.set(Number(k), v)
          // 기간 안에 변경 차수만 보였으면(최초 계약이 기간 밖) 빠진 차수를 계약번호로 채움 — 계약일·착수일 = 최초 계약 기준
          if (!mo.has(0) || [...mo.keys()].length < Math.max(...mo.keys()) + 1) { await fetchOrders(cfg, b, mo); calls++ }
          const { ours: _o, ...row } = normalize(cfg, mo)
          up.push({ ...row, project_id: pmap.get(b) ?? null, seen_in_scan_at: now })
        }
        if (up.length) { const { error } = await admin.from('g2b_contracts').upsert(up); if (error) throw new Error('캐시 저장 실패: ' + error.message) }
        // 공정관리에 나중에 등록된 계약도 연결
        const { data: all } = await admin.from('g2b_contracts').select('base_no,project_id')
        for (const c of all || []) { const p = pmap.get(c.base_no) ?? null; if (p !== c.project_id) await admin.from('g2b_contracts').update({ project_id: p }).eq('base_no', c.base_no) }
        const unreg = up.filter(x => !x.project_id).length
        const result = { days, windows: weeks(days).length, keywords: cfg.instt_keywords.length, calls, rows, ours: up.length, unregistered: unreg }
        await admin.from('g2b_sync').update({ last_scan_at: now, scan_lock_at: null, last_result: result }).eq('id', 1)
        return json(200, { ok: true, result, last_scan_at: now })
      } catch (e) {
        await admin.from('g2b_sync').update({ scan_lock_at: null }).eq('id', 1)
        throw e
      }
    }
    return json(400, { error: '알 수 없는 요청입니다.' })
  } catch (e) {
    const status = (e as any)?.status || 502
    return json(status, { error: hide(String((e as Error)?.message || e)) })
  }
})
