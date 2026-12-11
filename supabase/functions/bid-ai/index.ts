// Supabase Edge Function: bid-ai — 입찰 공고문 AI 판독 (2026-12-11, 입찰관리 2단계)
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
// 흐름: 첨부 중 공고문 고르기 → 내려받기(앞 바이트로 형식 판정) → PDF 는 문서 그대로 / HWPX·HWP 는 글자 → Claude(구조화 출력 JSON)
//       → 확신도 낮음·실패면 한 단계 위 모델로 1번 더 → bid_ai_reads 에 저장 → bid_judge_notice(공고문 기준으로 다시 판정)
// 비밀값: Claude API 키 = Secret ANTHROPIC_API_KEY(없으면 판독만 꺼지고 나머지는 그대로). 응답·오류·기록에 키를 넣지 않는다.
// AI 에 보내는 우리 회사 정보 = 보유 면허(코드·이름)와 법인 지역뿐. 회사 값은 DB(bid_settings · bid_entities)에서 읽는다.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.117.2'
import Anthropic from 'npm:@anthropic-ai/sdk@1.20.0'
import { pickCandidates, pickTextCandidates, toDoc, sha256, MAX_BYTES, type Doc } from './extract.ts'
import { callModel, normalize, priceOf, type Ctx } from './ai.ts'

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
    const { data: prev } = await admin.from('bid_ai_reads').select('*').eq('input_hash', hash).eq('status', 'ok').order('created_at', { ascending: false }).limit(1)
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

async function tick(): Promise<any> {
  const t0 = Date.now()
  const ctx = await makeCtx()
  let u = await usage()
  const why = blocked(u, ctx.st)
  if (why) { await setState({ last_run_at: new Date().toISOString(), stopped: why, last_result: { read: 0 } }); return { ok: true, stopped: why, read: 0 } }
  const room = Math.max(0, Number(ctx.st.ai_daily_max) - Number(u.today || 0))
  const { data: tg, error } = await admin.rpc('bid_ai_targets', { p_limit: Math.min(room, 8) })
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
  await setState({ last_run_at: new Date().toISOString(), stopped, last_result: sum })
  return { ok: true, ...sum, stopped }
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
      if (action === 'dry') {
        // 서버 안 점검용(같은 hook 토큰 — DB 안에서만 부름): 공고문 내려받기·글자 뽑기만, AI 부르지 않음, 최대 10건
        const ids = (Array.isArray(body.notice_ids) ? body.notice_ids : []).map(String).filter((x: string) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 10)
        const ctx = await makeCtx()
        const out: any[] = []
        for (const id of ids) out.push(await readOne(id, ctx, { trigger: 'dry', dry: true }))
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
      return json(200, await tick())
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
