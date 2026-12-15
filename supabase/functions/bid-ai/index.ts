// Supabase Edge Function: bid-ai — 입찰 공고문 판독 (2026-12-11, 입찰관리 2단계 · 2단계-b 규칙 판독)
//
// 2단계-b(2026-12-11): Claude API 키를 넣지 않기로 함(승우 결정) → 예약 회차는 먼저 「규칙 판독」(rule.ts — 정규식, 비용 0)을 하고,
//   AI 판독은 키(Secret ANTHROPIC_API_KEY)가 있고 설정이 켜져 있을 때만 한다(키가 없으면 「API 키 없음」으로 멈추지 않고 건너뜀). 코드는 남김.
//   결과는 같은 표 bid_ai_reads — 칸 method('rule' | 'ai')로 구분. 규칙 판독은 PDF 도 글자를 꺼냄(extract.ts pdfText).
//   규칙 판독 한 건 = 이 함수를 hook 토큰으로 다시 부른 요청 하나(action 'rule_one') — 요청마다 CPU 한도가 따로라 큰 공고문 몇 개로 회차 전체가 멈추지 않음.
//
// 목적: 나라장터 API 가 면허·지역을 비워 「면허 공고문 확인」·「확인 필요」로 남는 공고의 실제 참가자격을 공고문에서 읽어 판정을 확정한다.
// 호출자 인증 (verify_jwt = false — 아래에서 직접 확인한다. bid-collect 와 같은 방식)
//   · 예약 실행(pg_cron 'bid-ai' 10·40분 → pg_net): x-hook-token → bid_hook_ok
//       action 'tick' : 판독 대상(bid_ai_targets)을 하루 한도·월 비용 한도 안에서 시간 몫(약 110초)만큼 읽음
//       action 'dry' {notice_ids} : 서버 안 점검(내려받기·글자 뽑기만, 10건까지)
//   · 입찰관리 화면: Authorization: Bearer <로그인 JWT> + has_perm('bid')
//       action 'status'                 : 사용량·상태(키는 있는지 여부만)
//       action 'read' {notice_id}       : 다시 읽기(관리자만 — 같은 공고문이면 예전 결과를 다시 씀, force 면 다시 부름)
//       action 'dry'  {notice_id}       : 공고문 내려받기·글자 뽑기만(AI 부르지 않음, 관리자만)
//       action 'text_read' {notice_id}  : 화면 「지금 읽기」(tune3 — bid 권한이면 누구나): 규칙 판독(같은 파일이면 예전 결과) + 첨부 본문 저장
// 본문 저장(tune3, 2026-12-15): 예약 규칙 판독 = 이미 받은 공고문 한 개만, 화면 「지금 읽기」·관리자 다시 읽기 = pdf·hwpx·hwp 첨부 전부(과업지시서 포함, 최대 TEXT_MAX_FILES)의 뽑은 글자를
//   표 bid_notice_texts(공고·첨부 주소마다 한 줄, 차수 포함)에 저장 — 상세 창 「공고문」 칸이 읽음. 이미 저장한 파일은 다시 받지 않음.
// 흐름: 첨부 중 공고문 고르기 → 내려받기(앞 바이트로 형식 판정) → PDF 는 문서 그대로 / HWPX·HWP 는 글자 → Claude(구조화 출력 JSON)
//       → 확신도 낮음·실패면 한 단계 위 모델로 1번 더 → bid_ai_reads 에 저장 → bid_judge_notice(공고문 기준으로 다시 판정)
// 비밀값: Claude API 키 = Secret ANTHROPIC_API_KEY(없으면 판독만 꺼지고 나머지는 그대로). 응답·오류·기록에 키를 넣지 않는다.
// AI 에 보내는 우리 회사 정보 = 보유 면허(코드·이름)와 법인 지역뿐. 회사 값은 DB(bid_settings · bid_entities)에서 읽는다.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.117.2'
import Anthropic from 'npm:@anthropic-ai/sdk@1.20.0'
import { pickCandidates, pickTextCandidates, pickAllTextFiles, toDoc, toText, sniff, sha256, MAX_BYTES, type Doc } from './extract.ts'
import { callModel, normalize, priceOf, type Ctx } from './ai.ts'
import { ruleRead, RULE_VER, type RuleCtx } from './rule.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-hook-token',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const URL_ = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const AKEY = Deno.env.get('ANTHROPIC_API_KEY') ?? ''
const hide = (s: string) => (AKEY ? s.split(AKEY).join('****') : s)
const admin = createClient(URL_, SERVICE, { auth: { autoRefreshToken: false, persistSession: false } })

const BUDGET_MS = 110_000          // 한 번 실행에서 판독에 쓰는 시간(Edge Function 한도 안)
const NEED_MS = 40_000             // 남은 시간이 이보다 적으면 다음 공고를 시작하지 않음
const DL_TIMEOUT_MS = 45_000
// ── 공통 ─────────────────────────────────────────────────────
async function makeCtx(): Promise<Ctx> {
  const { data: st, error } = await admin.from('bid_settings').select('*').eq('id', 1).single()
  if (error) throw new Error('설정을 읽지 못했습니다: ' + error.message)
  const { data: ents } = await admin.from('bid_entities').select('licenses,regions').eq('active', true)
  const codes = new Set<string>()
  const regs = new Set<string>()
  for (const e of ents || []) { (e.licenses || []).forEach((c: string) => codes.add(c)); (e.regions || []).forEach((r: string) => regs.add(r)) }
  const names = (st.license_names || {}) as Record<string, string>
  const licenses: [string, string][] = Array.from(codes).map((c) => [c, names[c] || ''])
  return { st, licenses, ourCodes: codes, regions: Array.from(regs) }
}

async function usage(): Promise<any> {
  const { data } = await admin.rpc('bid_ai_usage')
  return data || {}
}
async function setState(patch: Record<string, unknown>) {
  await admin.from('bid_ai_state').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', 1)
}
// 판독을 막는 이유(없으면 null): 꺼짐 · 키 없음 · 하루 한도 · 월 비용 한도
function blocked(u: any, st: any): string | null {
  if (!st.ai_enabled) return '꺼짐(설정)'
  if (!AKEY) return 'API 키 없음(Secret ANTHROPIC_API_KEY)'
  if ((u.today ?? 0) >= (st.ai_daily_max ?? 0)) return '하루 한도(' + st.ai_daily_max + '건)'
  if ((u.month_krw ?? 0) >= (st.ai_month_budget_krw ?? 0)) return '월 비용 한도(' + Number(st.ai_month_budget_krw).toLocaleString('ko-KR') + '원)'
  return null
}

async function download(url: string): Promise<Uint8Array> {
  const u = new URL(url)
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('주소 형식')
  const res = await fetch(url, { signal: AbortSignal.timeout(DL_TIMEOUT_MS), redirect: 'follow' })
  if (!res.ok) throw new Error('HTTP ' + res.status)
  const len = Number(res.headers.get('content-length') || 0)
  if (len > MAX_BYTES) throw new Error('파일이 너무 큼(' + Math.round(len / 1048576) + 'MB)')
  const b = new Uint8Array(await res.arrayBuffer())
  if (b.length > MAX_BYTES) throw new Error('파일이 너무 큼(' + Math.round(b.length / 1048576) + 'MB)')
  return b
}

type Picked = { doc: Doc; name: string; url: string } | { error: string; network: boolean }
async function fetchDoc(atts: any[]): Promise<Picked> {
  const cands = pickCandidates(atts || []).slice(0, 3)
  if (!cands.length) return { error: '공고문으로 보이는 첨부가 없음', network: false }
  const errs: string[] = []
  let net = 0
  for (const c of cands) {
    try {
      const bytes = await download(c.url)
      const doc = await toDoc(bytes)
      return { doc, name: c.name, url: c.url }
    } catch (e) {
      const m = String((e as Error)?.message || e)
      if (/HTTP 5|timeout|abort|network|connect|dns/i.test(m)) net++
      errs.push(c.name + ': ' + m)
    }
  }
  return { error: errs.join(' | ').slice(0, 500), network: net === cands.length }
}

// ── 규칙 판독 ────────────────────────────────────────────────
async function makeRuleCtx(ctx: Ctx): Promise<RuleCtx> {
  const { data: al } = await admin.from('bid_license_alias').select('alias,alias_norm,code,source').in('source', ['doc', '*'])
  const dict = (al || []).filter((a: any) => a.alias_norm && a.code).map((a: any) => ({ norm: String(a.alias_norm), code: String(a.code), name: String(a.alias) }))
  // rule2: 법정 등록 자격 사전(bid_qual_dict)
  const { data: qd } = await admin.from('bid_qual_dict').select('qual,aliases,fields,code').eq('active', true)
  const quals = ((qd || []) as any[]).map((q) => ({ qual: String(q.qual), aliases: (q.aliases || []).map(String), code: q.code || null,
    fields: (Array.isArray(q.fields) ? q.fields : []).map((f: any) => ({ name: String(f.name), aliases: (f.aliases || []).map(String), code: f.code || null })) }))
  return { ourCodes: ctx.ourCodes, regions: ctx.regions, dict, names: (ctx.st.license_names || {}) as Record<string, string>, quals }
}
type TPicked = { doc: Doc; name: string; url: string } | { error: string; network: boolean }
async function fetchText(atts: any[]): Promise<TPicked> {
  const cands = pickTextCandidates(atts || []).slice(0, 3)
  if (!cands.length) return { error: '공고문으로 보이는 첨부가 없음', network: false }
  const errs: string[] = []
  let net = 0
  for (const c of cands) {
    try {
      const doc = await toDoc(await download(c.url), true)
      return { doc, name: c.name, url: c.url }
    } catch (e) {
      const m = String((e as Error)?.message || e)
      if (/HTTP 5|timeout|abort|network|connect|dns/i.test(m)) net++
      errs.push(c.name + ': ' + m)
    }
  }
  return { error: errs.join(' | ').slice(0, 500), network: net === cands.length }
}
// ── 본문 저장(tune3) ─────────────────────────────────────────
const TEXT_MAX_FILES = 6
const CUT_MARK = '글자 뽑기 중 끊김'
// onlyHave = 이미 내려받은 공고문 한 개만(예약 회차 — DB 용량·호출 수를 아끼려고 나머지 첨부는 화면 「나머지 첨부 읽기」 때)
async function saveTexts(n: any, opts: { via: string; force?: boolean; have?: { url: string; bytes: Uint8Array }; until?: number; onlyHave?: boolean }): Promise<any> {
  const all = pickAllTextFiles(n.attachments || []).slice(0, TEXT_MAX_FILES)
  const files = opts.onlyHave ? all.filter((f) => !!opts.have && f.url === opts.have.url) : all
  const sum = { files: files.length, ok: 0, notext: 0, failed: 0, skipped: 0, late: 0 }
  if (!files.length) return sum
  const { data: ex } = await admin.from('bid_notice_texts').select('file_url,status,error').eq('notice_id', n.id)
  const done = new Map<string, any>(((ex || []) as any[]).map((r) => [r.file_url, r]))
  for (const f of files) {
    const prev = done.get(f.url)
    // 저장한 파일은 다시 받지 않음(받기 실패는 다시 시도, 끊긴 파일은 force 일 때만)
    // tune4: 보관 기간이 지나 본문을 비운 파일(expired)은 다시 받음
    if (prev && !opts.force && prev.status !== 'expired' && (prev.status !== 'failed' || String(prev.error || '').startsWith(CUT_MARK))) { sum.skipped++; continue }
    if (opts.until && Date.now() > opts.until) { sum.late++; continue }
    const row: any = { notice_id: n.id, source: n.source, notice_no: n.notice_no, notice_ord: n.notice_ord, file_url: f.url, file_name: f.name, via: opts.via,
      extracted_at: new Date().toISOString(), text: null, chars: 0, truncated: false, error: null, expired_at: null }
    let bytes: Uint8Array
    try { bytes = opts.have && opts.have.url === f.url ? opts.have.bytes : await download(f.url) }
    catch (e) {
      await admin.from('bid_notice_texts').upsert({ ...row, status: 'failed', error: ('내려받기 실패: ' + String((e as Error)?.message || e)).slice(0, 300) }, { onConflict: 'notice_id,file_url' })
      sum.failed++; continue
    }
    row.file_bytes = bytes.length
    row.input_hash = await sha256(bytes)
    // 글자 뽑기 중 요청이 끊기면(CPU 한도 등) 이 줄이 남아 다음에 같은 파일로 다시 막히지 않게 함
    await admin.from('bid_notice_texts').upsert({ ...row, status: 'failed', error: CUT_MARK + '(파일이 크거나 복잡함)' }, { onConflict: 'notice_id,file_url' })
    try {
      const d = await toText(bytes)
      const real = d.text.replace(/\s/g, '').length
      Object.assign(row, real >= 30
        ? { status: 'ok', file_type: d.kind, text: d.text, chars: d.text.length, truncated: d.truncated }
        : { status: 'notext', file_type: d.kind, chars: d.text.length, error: d.kind.toUpperCase() + ' 글자가 없음(스캔 그림 파일일 수 있음)' })
    } catch (e) {
      const k = sniff(bytes)
      Object.assign(row, { status: 'notext', file_type: k === 'zip' ? 'hwpx' : k === 'cfb' ? 'hwp' : k === 'pdf' ? 'pdf' : null, error: String((e as Error)?.message || e).slice(0, 300) })
    }
    if (row.status === 'ok') sum.ok++; else sum.notext++
    await admin.from('bid_notice_texts').upsert(row, { onConflict: 'notice_id,file_url' })
  }
  return sum
}

async function readRule(noticeId: string, ctx: Ctx, rctx: RuleCtx, opts: { trigger: string; by?: string | null; force?: boolean; dry?: boolean; textMax?: number; textUntil?: number; textOnlyMain?: boolean }): Promise<any> {
  const { data: n, error } = await admin.from('bid_notices').select('id,source,notice_no,notice_ord,title,contract_method,award_method,attachments').eq('id', noticeId).maybeSingle()
  if (error || !n) return { ok: false, error: '공고를 찾지 못했습니다.' }
  const base = { notice_id: n.id, source: n.source, notice_no: n.notice_no, notice_ord: n.notice_ord, trigger: opts.trigger, requested_by: opts.by || null, method: 'rule', model: RULE_VER }
  const got = await fetchText(n.attachments || [])
  if ('error' in got) {
    if (opts.dry) return { ok: false, notice_id: n.id, notice_no: n.notice_no, status: got.network ? 'failed' : 'nofile', error: got.error }
    const status = got.network ? 'failed' : 'nofile'
    await admin.from('bid_ai_reads').insert({ ...base, status, error: got.error })
    await admin.rpc('bid_judge_notice', { p_id: n.id })
    const texts = opts.textUntil && !opts.textOnlyMain ? await saveTexts(n, { via: opts.trigger, force: opts.force, until: opts.textUntil }) : undefined
    return { ok: false, notice_no: n.notice_no, status, error: got.error, texts }
  }
  const { doc } = got
  const hash = await sha256(doc.bytes)
  const fileInfo = { file_name: got.name, file_url: got.url, file_type: doc.kind, file_bytes: doc.bytes.length, text_chars: doc.text ? doc.text.length : null, truncated: !!doc.truncated, input_hash: hash }
  const keepText = async () => opts.textUntil ? await saveTexts(n, { via: opts.trigger, force: opts.force, have: { url: got.url, bytes: doc.bytes }, until: opts.textUntil, onlyHave: opts.textOnlyMain }) : undefined
  // 같은 공고문(같은 파일) + 같은 규칙 판 = 예전 결과를 다시 씀
  if (!opts.force && !opts.dry) {
    const { data: prev } = await admin.from('bid_ai_reads').select('id,status,result,ai_verdict,ai_reason,confidence,error')
      .eq('input_hash', hash).eq('method', 'rule').eq('model', RULE_VER).in('status', ['ok', 'low']).order('created_at', { ascending: false }).limit(1)
    if (prev && prev.length) {
      const p = prev[0]
      await admin.from('bid_ai_reads').insert({ ...base, ...fileInfo, status: p.status, result: p.result, ai_verdict: p.ai_verdict, ai_reason: p.ai_reason, confidence: p.confidence, error: p.error, reused_from: p.id })
      await admin.rpc('bid_judge_notice', { p_id: n.id })
      return { ok: true, notice_no: n.notice_no, status: p.status, reused: true, texts: await keepText() }
    }
  }
  const rr = ruleRead(doc.text || '', rctx, { title: n.title, contract_method: n.contract_method, award_method: n.award_method })
  const R = rr.result
  if (opts.dry) return { ok: true, notice_id: n.id, notice_no: n.notice_no, status: rr.ok ? 'ok' : 'low', ...fileInfo, result: R, text: opts.textMax ? (doc.text || '').slice(0, opts.textMax) : undefined }
  const row = { ...base, ...fileInfo, status: rr.ok ? 'ok' : 'low', result: R, ai_verdict: R.verdict, ai_reason: String(R.verdict_reason || '').slice(0, 300), confidence: R.confidence, error: rr.ok ? null : R.low_reason }
  const { error: insErr } = await admin.from('bid_ai_reads').insert(row)
  if (insErr) {
    // 결과를 못 넣으면 실패 줄만 남김(대상 함수가 2시간 뒤 3번까지만 다시 고름 — 같은 공고가 매 회차 자리를 차지하지 않게)
    await admin.from('bid_ai_reads').insert({ ...base, ...fileInfo, status: 'failed', error: ('판독 결과를 저장하지 못했습니다: ' + insErr.message).slice(0, 300) })
    return { ok: false, notice_no: n.notice_no, status: 'failed', error: '판독 결과를 저장하지 못했습니다: ' + insErr.message }
  }
  await admin.rpc('bid_judge_notice', { p_id: n.id })
  return { ok: true, notice_no: n.notice_no, status: row.status, file_type: doc.kind, texts: await keepText() }
}

// 규칙 판독 회차: 대상마다 이 함수를 다시 부름(요청마다 CPU 한도 따로) — 2개씩 동시에, 시간 몫 안에서
//   Supabase 는 한 요청에서 이어진 함수 호출 수를 제한함(같은 trace 30번 남짓 → 「Rate limit exceeded for trace」) → 한 회차 RULE_PER_TICK 건만
const RULE_BUDGET_MS = 105_000
const RULE_PER_TICK = 25
async function rulePass(t0: number, hook: string): Promise<any> {
  const { data: tg, error } = await admin.rpc('bid_ai_targets', { p_limit: RULE_PER_TICK, p_method: 'rule' })
  if (error) throw new Error('규칙 판독 대상을 읽지 못했습니다: ' + error.message)
  const list = ((tg || []) as any[]).map((t) => t.notice_id)
  const res: any[] = []
  const self = URL_ + '/functions/v1/bid-ai'
  let i = 0
  let limited = false
  async function worker() {
    while (!limited && i < list.length && Date.now() - t0 < RULE_BUDGET_MS - 30_000) {
      const id = list[i++]
      let one: any = null
      for (let k = 0; k < 2 && !(one && (one.ok || one.status === 'nofile' || one.status === 'low')); k++) {
        try {
          const r = await fetch(self, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-hook-token': hook }, body: JSON.stringify({ action: 'rule_one', notice_id: id }), signal: AbortSignal.timeout(60_000) })
          const j = await r.json().catch(() => ({}))
          one = r.ok ? j : { ok: false, status: 'failed', error: 'HTTP ' + r.status + ' ' + String(j?.error || '').slice(0, 100) }
        } catch (e) { one = { ok: false, status: 'failed', error: String((e as Error)?.message || e).slice(0, 150) } }
        if (!one.ok && !one.status) one.status = 'failed'
        if (/Rate limit exceeded/i.test(String(one.error || ''))) { limited = true; break }
      }
      if (limited && one.status === 'failed') break   // 한도 = 다음 회차에 같은 공고부터(실패로 세지 않음)
      res.push(one)
    }
  }
  await Promise.all([worker(), worker()])
  const fails = res.filter((r) => r.status === 'failed')
  return { targets: list.length, read: res.length, ok: res.filter((r) => r.status === 'ok').length, low: res.filter((r) => r.status === 'low').length,
    nofile: res.filter((r) => r.status === 'nofile').length, failed: fails.length, limited,
    errors: [...new Set(fails.map((r) => String(r.error || '').slice(0, 120)))].slice(0, 3), ms: Date.now() - t0, at: new Date().toISOString() }
}

async function readOne(noticeId: string, ctx: Ctx, opts: { trigger: string; by?: string | null; force?: boolean; dry?: boolean }): Promise<any> {
  const { data: n, error } = await admin.from('bid_notices').select('id,source,notice_no,notice_ord,title,attachments').eq('id', noticeId).maybeSingle()
  if (error || !n) return { ok: false, error: '공고를 찾지 못했습니다.' }
  const base = { notice_id: n.id, source: n.source, notice_no: n.notice_no, notice_ord: n.notice_ord, trigger: opts.trigger, requested_by: opts.by || null }
  const got = await fetchDoc(n.attachments || [])
  if ('error' in got) {
    if (opts.dry) return { ok: false, notice_no: n.notice_no, error: got.error }
    const status = got.network ? 'failed' : 'nofile'
    await admin.from('bid_ai_reads').insert({ ...base, status, error: got.error })
    await admin.rpc('bid_judge_notice', { p_id: n.id })
    return { ok: false, notice_no: n.notice_no, status, error: got.error }
  }
  const { doc } = got
  const hash = await sha256(doc.bytes)
  const fileInfo = { file_name: got.name, file_url: got.url, file_type: doc.kind, file_bytes: doc.bytes.length, text_chars: doc.text ? doc.text.length : null, truncated: !!doc.truncated, input_hash: hash }
  if (opts.dry) return { ok: true, notice_no: n.notice_no, ...fileInfo, sample: doc.text ? doc.text.slice(0, 300) : null }

  // 같은 공고문(같은 파일)을 이미 읽었으면 다시 부르지 않음
  if (!opts.force) {
    const { data: prev } = await admin.from('bid_ai_reads').select('*').eq('input_hash', hash).eq('method', 'ai').eq('status', 'ok').order('created_at', { ascending: false }).limit(1)
    if (prev && prev.length) {
      const p = prev[0]
      const row = { ...base, ...fileInfo, status: 'ok', model: p.model, models_tried: p.models_tried, result: p.result, ai_verdict: p.ai_verdict, ai_reason: p.ai_reason, confidence: p.confidence, reused_from: p.id }
      const { data: ins } = await admin.from('bid_ai_reads').insert(row).select('id').single()
      await admin.rpc('bid_judge_notice', { p_id: n.id })
      return { ok: true, notice_no: n.notice_no, status: 'ok', reused: true, id: ins?.id }
    }
  }

  const client = new Anthropic({ apiKey: AKEY, maxRetries: 2, timeout: 90_000 })
  const models = [ctx.st.ai_model, ctx.st.ai_model_retry].filter((m: string, i: number, a: string[]) => m && a.indexOf(m) === i)
  const tried: string[] = []
  let inT = 0, outT = 0, cost = 0, calls = 0
  let final: { result: any; ok: boolean } | null = null
  let lastErr = ''
  let used = ''
  for (let i = 0; i < models.length; i++) {
    const c = await callModel(client, models[i], doc, ctx, i > 0, hide)
    tried.push(models[i]); calls++
    inT += c.inT; outT += c.outT; cost += priceOf(ctx.st, models[i], c.inT, c.outT)
    if (c.result) {
      const nr = normalize(c.result, ctx)
      if (!final || nr.ok) { final = nr; used = models[i] }
      if (nr.ok) break
    } else lastErr = c.error || '알 수 없는 오류'
    if (c.error && /401|키 인증/.test(c.error)) break
  }
  const krw = Math.round(cost * Number(ctx.st.ai_usd_krw || 0) * 100) / 100
  const row: any = { ...base, ...fileInfo, models_tried: tried, api_calls: calls, input_tokens: inT, output_tokens: outT, cost_usd: Math.round(cost * 1e6) / 1e6, cost_krw: krw }
  if (final) {
    Object.assign(row, { status: final.ok ? 'ok' : 'low', model: used, result: final.result, ai_verdict: final.result.verdict, ai_reason: String(final.result.verdict_reason || '').slice(0, 300), confidence: final.result.confidence, error: final.ok ? null : (lastErr || '확신도 낮음 또는 근거 없음') })
  } else {
    Object.assign(row, { status: 'failed', error: lastErr })
  }
  const { data: ins, error: insErr } = await admin.from('bid_ai_reads').insert(row).select('id').single()
  if (insErr) return { ok: false, notice_no: n.notice_no, error: '판독 결과를 저장하지 못했습니다: ' + insErr.message }
  await admin.rpc('bid_judge_notice', { p_id: n.id })
  return { ok: !!final, notice_no: n.notice_no, status: row.status, id: ins?.id, model: used, file_type: doc.kind, tokens: [inT, outT], krw, error: row.error || undefined }
}

async function tick(hook: string): Promise<any> {
  const t0 = Date.now()
  const ctx = await makeCtx()
  // ① 규칙 판독(비용 0) — 늘
  let rule: any = null
  try { rule = await rulePass(t0, hook) } catch (e) { rule = { error: String((e as Error)?.message || e).slice(0, 200), at: new Date().toISOString() } }
  // ② AI 판독 — 키가 있고 켜져 있을 때만(키가 없으면 「멈춤」이 아니라 건너뜀)
  let u = await usage()
  if (!AKEY || !ctx.st.ai_enabled) {
    const skip = !AKEY ? 'API 키 없음 — 사용 안 함' : '꺼짐(설정)'
    await setState({ last_run_at: new Date().toISOString(), stopped: null, last_result: { read: 0, ai_skipped: skip, rule } })
    return { ok: true, rule, ai_skipped: skip }
  }
  const why = blocked(u, ctx.st)
  if (why) { await setState({ last_run_at: new Date().toISOString(), stopped: why, last_result: { read: 0, rule } }); return { ok: true, rule, stopped: why, read: 0 } }
  const room = Math.max(0, Number(ctx.st.ai_daily_max) - Number(u.today || 0))
  const { data: tg, error } = await admin.rpc('bid_ai_targets', { p_limit: Math.min(room, 8), p_method: 'ai' })
  if (error) throw new Error('판독 대상을 읽지 못했습니다: ' + error.message)
  const res: any[] = []
  let stopped: string | null = null
  for (const t of (tg || []) as any[]) {
    if (Date.now() - t0 > BUDGET_MS - NEED_MS) break
    u = await usage()
    stopped = blocked(u, ctx.st)
    if (stopped) break
    try { res.push(await readOne(t.notice_id, ctx, { trigger: 'cron' })) }
    catch (e) { res.push({ ok: false, error: hide(String((e as Error)?.message || e)).slice(0, 200) }) }
  }
  const sum = { read: res.length, ok: res.filter((r) => r.status === 'ok').length, low: res.filter((r) => r.status === 'low').length,
    nofile: res.filter((r) => r.status === 'nofile').length, failed: res.filter((r) => !r.ok && r.status !== 'low' && r.status !== 'nofile').length, ms: Date.now() - t0 }
  await setState({ last_run_at: new Date().toISOString(), stopped, last_result: { ...sum, rule } })
  return { ok: true, ...sum, rule, stopped }
}

// ── 요청 처리 ─────────────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'POST 만 허용됩니다.' })
  try {
    let body: any = {}
    try { body = await req.json() } catch { /* 빈 몸 */ }
    const action = String(body.action || '')
    const t0 = Date.now()

    const hook = req.headers.get('x-hook-token')
    if (hook) {
      const { data: ok, error } = await admin.rpc('bid_hook_ok', { p_token: hook })
      if (error || ok !== true) return json(401, { error: '인증에 실패했습니다.' })
      if (action === 'dry') {
        // 서버 안 점검용(같은 hook 토큰 — DB 안에서만 부름): 공고문 내려받기·글자 뽑기만, AI 부르지 않음, 최대 10건
        const ids = (Array.isArray(body.notice_ids) ? body.notice_ids : []).map(String).filter((x: string) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 10)
        const ctx = await makeCtx()
        const out: any[] = []
        for (const id of ids) out.push(await readOne(id, ctx, { trigger: 'dry', dry: true }))
        return json(200, { ok: true, results: out })
      }
      if (action === 'text_one') {
        // 본문 저장 한 건(hook — 시험·채우기용, 규칙 판독은 하지 않음)
        const id = String(body.notice_id || '')
        if (!/^[0-9a-f-]{36}$/i.test(id)) return json(400, { error: '공고 id 가 필요합니다.' })
        const { data: n } = await admin.from('bid_notices').select('id,source,notice_no,notice_ord,attachments').eq('id', id).maybeSingle()
        if (!n) return json(404, { error: '공고를 찾지 못했습니다.' })
        return json(200, { ok: true, notice_no: n.notice_no, texts: await saveTexts(n, { via: 'hook', force: !!body.force, until: t0 + 100_000 }) })
      }
      if (action === 'rule_one') {
        // 예약 회차(rulePass)가 부르는 규칙 판독 한 건(저장함) + 첨부 본문 저장(tune3)
        const id = String(body.notice_id || '')
        if (!/^[0-9a-f-]{36}$/i.test(id)) return json(400, { error: '공고 id 가 필요합니다.' })
        const ctx = await makeCtx()
        return json(200, await readRule(id, ctx, await makeRuleCtx(ctx), { trigger: 'cron', force: !!body.force, textUntil: t0 + 40_000, textOnlyMain: true }))
      }
      if (action === 'rule_batch') {
        // rule2: 정한 공고들을 규칙 판독(저장) — 규칙 판이 바뀐 뒤 열린 공고를 다시 읽힐 때(hook 전용, 25건까지, 2개씩 동시)
        const ids = (Array.isArray(body.notice_ids) ? body.notice_ids : []).map(String).filter((x: string) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, RULE_PER_TICK)
        const self = URL_ + '/functions/v1/bid-ai'
        const res: any[] = []
        let i = 0
        async function w() {
          while (i < ids.length && Date.now() - t0 < RULE_BUDGET_MS - 25_000) {
            const id = ids[i++]
            try {
              const r = await fetch(self, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-hook-token': hook! }, body: JSON.stringify({ action: 'rule_one', notice_id: id, force: !!body.force }), signal: AbortSignal.timeout(60_000) })
              const j = await r.json().catch(() => ({}))
              res.push({ id, status: r.ok ? j.status : 'failed', error: r.ok ? (j.error || undefined) : 'HTTP ' + r.status })
            } catch (e) { res.push({ id, status: 'failed', error: String((e as Error)?.message || e).slice(0, 120) }) }
          }
        }
        await Promise.all([w(), w()])
        return json(200, { ok: true, asked: ids.length, done: res.length, results: res })
      }
      if (action === 'rule') {
        // 시험용(hook 토큰 — DB 안에서만): 규칙 판독 결과만 돌려줌(저장 안 함), 4건까지 · text_max 면 글자 앞부분도
        const ids = (Array.isArray(body.notice_ids) ? body.notice_ids : []).map(String).filter((x: string) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 4)
        const ctx = await makeCtx(); const rctx = await makeRuleCtx(ctx)
        const out = await Promise.all(ids.map((id: string) => readRule(id, ctx, rctx, { trigger: 'dry', dry: true, textMax: Math.min(Number(body.text_max) || 0, 60000) })))
        return json(200, { ok: true, results: out })
      }
      if (action === 'text') {
        // 점검용(hook 토큰 — DB 안에서만): 글자 판독용 첫 공고문의 글자(앞 max 자). 저장하지 않음
        const ids = (Array.isArray(body.notice_ids) ? body.notice_ids : []).map(String).filter((x: string) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 4)
        const max = Math.min(Number(body.max) || 20000, 60000)
        const out: any[] = []
        for (const id of ids) {
          const { data: n } = await admin.from('bid_notices').select('id,notice_no,attachments').eq('id', id).maybeSingle()
          const cands = pickTextCandidates((n?.attachments || []) as any[]).slice(0, 3)
          let got: any = { notice_no: n?.notice_no, cands: cands.map((c) => c.name) }
          for (const c of cands) {
            try { const d = await toDoc(await download(c.url), true); got = { ...got, name: c.name, kind: d.kind, chars: d.text?.length, text: (d.text || '').slice(0, max) }; break }
            catch (e) { got.errors = (got.errors || []).concat(c.name + ': ' + String((e as Error)?.message || e).slice(0, 150)) }
          }
          out.push(got)
        }
        return json(200, { ok: true, results: out })
      }
      if (action !== 'tick') return json(400, { error: '알 수 없는 action 입니다.' })
      return json(200, await tick(hook))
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

    if (action === 'status') return json(200, { ok: true, key: !!AKEY, usage: await usage() })
    if (action === 'text_read') {
      // 화면 「지금 읽기」(tune3 — bid 권한이면 누구나, 비용 0): 규칙 판독(같은 파일·같은 판이면 예전 결과) + 첨부 본문 저장
      const id = String(body.notice_id || '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json(400, { error: '공고 id 가 필요합니다.' })
      const ctx = await makeCtx()
      return json(200, await readRule(id, ctx, await makeRuleCtx(ctx), { trigger: 'manual', by: me?.id, force: false, textUntil: t0 + 100_000 }))
    }
    if (action === 'rule_read') {
      // 화면 「규칙으로 다시 읽기」(관리자만, 비용 0)
      if (me?.role !== 'admin') return json(403, { error: '공고문 다시 읽기는 관리자만 할 수 있습니다(예약 실행이 30분마다 읽습니다).' })
      const id = String(body.notice_id || '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json(400, { error: '공고 id 가 필요합니다.' })
      const ctx = await makeCtx()
      return json(200, await readRule(id, ctx, await makeRuleCtx(ctx), { trigger: 'manual', by: me?.id, force: true, textUntil: t0 + 100_000 }))
    }
    if (action === 'read' || action === 'dry') {
      if (me?.role !== 'admin') return json(403, { error: '공고문 다시 읽기는 관리자만 할 수 있습니다(예약 실행이 30분마다 읽습니다).' })
      const id = String(body.notice_id || '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json(400, { error: '공고 id 가 필요합니다.' })
      const ctx = await makeCtx()
      if (action === 'read') {
        const why = blocked(await usage(), ctx.st)
        if (why) return json(409, { error: '지금은 읽을 수 없습니다 — ' + why })
      }
      return json(200, await readOne(id, ctx, { trigger: action === 'dry' ? 'dry' : 'manual', by: me?.id, force: !!body.force, dry: action === 'dry' }))
    }
    return json(400, { error: '알 수 없는 요청입니다.' })
  } catch (e) {
    return json(502, { error: hide(String((e as Error)?.message || e)).slice(0, 300) })
  }
})
