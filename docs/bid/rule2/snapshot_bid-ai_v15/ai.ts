// bid-ai — Claude 부르기(구조화 출력) · 결과 다듬기 · 비용 (회사 값 없음 — 면허·지역은 ctx 로 받음)
import Anthropic from 'npm:@anthropic-ai/sdk@1.20.0'
import { b64, type Doc } from './extract.ts'

export type Ctx = { st: any; licenses: [string, string][]; ourCodes: Set<string>; regions: string[] }

export const RETRY_FALLBACK_MODELS = ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-opus-5', 'claude-fable-5-1', 'claude-fable-5-2']

// ── 구조화 출력 스키마(모든 칸 필수 · 모르면 빈 글자/빈 배열) ─────────────
const S = (d?: string) => (d ? { type: 'string', description: d } : { type: 'string' })
const obj = (props: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, required: Object.keys(props), properties: props })
export const SCHEMA = obj({
  prequalified_only: { type: 'boolean' },
  license_required: { type: 'boolean' },
  license_options: { type: 'array', items: obj({ requirements: { type: 'array', items: obj({ any_of: { type: 'array', items: obj({ name: S(), notice_code: S(), our_code: S() }) } }) } }) },
  license_evidence: S(),
  region: obj({ limited: { type: 'boolean' }, regions: { type: 'array', items: S() }, text: S(), evidence: S() }),
  joint: obj({ allowed: { type: 'string', enum: ['허용', '불허', '의무', '모름'] }, method: S(), evidence: S() }),
  performance_limit: obj({ required: { type: 'boolean' }, text: S(), evidence: S() }),
  award: obj({ method: S(), qualification_review: { type: 'boolean' }, lower_rate: S(), evidence: S() }),
  deadlines: obj({ participation: S(), documents: S(), site_briefing: S() }),
  special: { type: 'array', items: S() },
  verdict: { type: 'string', enum: ['가능', '협정', '불가', '확인'] },
  verdict_reason: S(),
  confidence: { type: 'string', enum: ['높음', '낮음'] },
})

export const SYSTEM = '너는 한국 공공기관 입찰공고문에서 입찰 참가자격을 정확히 뽑아내는 도우미다. 공고문에 적힌 내용만 근거로 쓰고 추측하지 않는다. '
  + '근거(evidence)는 공고문 문장을 그대로 짧게(120자 이내) 옮긴다. 공고문에 없는 항목은 빈 글자 또는 빈 배열로 둔다.'

export function promptText(licenses: [string, string][], regions: string[]): string {
  return [
    '위 공고문을 읽고 JSON 으로 답해라.',
    '[우리 회사 보유 면허(업종코드 이름)]',
    ...licenses.map(([c, n]) => c + ' ' + n),
    '[우리 법인 소재지] ' + (regions.join(', ') || '(없음)'),
    '규칙:',
    '1. license_options = 참가자격으로 요구하는 업종(면허) 조합. 서로 다른 조합 중 하나만 갖추면 되면(「또는」) 조합을 여러 개로, 한 조합 안에서 모두 갖춰야 하는 업종(「및」, 「모두」)은 requirements 를 여러 개로, 한 요구 안에서 아무것이나 하나면 되는 업종은 any_of 를 여러 개로 적는다.',
    '2. 각 업종: name = 공고문의 업종 이름, notice_code = 공고문에 적힌 업종코드(4자리 숫자, 없으면 빈 글자), our_code = 위 보유 면허 목록에서 같은 업종의 코드(같은 업종이 아니면 빈 글자 — 이름이 비슷하다는 것만으로 맞추지 말 것).',
    '3. license_required = 공고문이 특정 업종 등록을 참가자격으로 요구하면 true(업종 요구가 없으면 false, license_options 는 빈 배열).',
    '4. region.limited = 법인 소재지(본사 소재지)로 참가를 제한하면 true, regions = 허용하는 시도 이름(예: 부산광역시). 지역 제한이 없으면 limited false.',
    '5. joint.allowed = 공동수급(공동도급) 허용/불허/의무/모름, method = 공동이행·분담이행 등.',
    '6. performance_limit = 용역 수행실적을 참가자격으로 요구하는지.',
    '7. award: method = 낙찰자 결정 방법(적격심사, 협상에 의한 계약, 최저가 등), qualification_review = 적격심사면 true, lower_rate = 낙찰하한율(예: 87.745%, 없으면 빈 글자).',
    '8. deadlines: 참가신청(입찰참가자격 등록) 마감, 서류 제출 마감, 현장설명 일시 — 공고문에 적힌 대로, 없으면 빈 글자.',
    '9. special = 중소기업·소기업·소상공인·여성기업 등 참가 제한과 그 밖 특이사항(짧게).',
    '10. verdict: 우리 회사(보유 면허·소재지 기준)가 단독으로 참가할 수 있으면 가능, 면허 일부만 있어 공동수급이 필요하면 협정, 면허나 지역 때문에 참가할 수 없으면 불가, 공고문만으로 판단하지 못하면 확인. verdict_reason = 한 줄 사유.',
    '11. confidence = 참가자격 문단을 찾아 근거가 분명하면 높음, 아니면 낮음.',
    '12. prequalified_only = 사전심사(PQ·사업수행능력평가·SOQ) 결과 선정·통보된 업체나 공고문에 이름이 적힌 업체만 참가할 수 있으면 true(이때 업종 등록 요구가 따로 없어도 license_required 는 false 로 두고, 우리 회사가 선정됐는지는 알 수 없으므로 verdict 는 확인).',
  ].join('\n')
}

export function priceOf(st: any, model: string, inT: number, outT: number): number {
  const p = (st.ai_prices || {})[model]
  if (!p) return 0
  const long = p.long_at && inT > p.long_at
  const pin = long ? (p.in_long ?? p.in) : p.in, pout = long ? (p.out_long ?? p.out) : p.out
  return (inT * pin + outT * pout) / 1e6
}

// ── Claude 부르기(구조화 출력) ─────────────────────────────────
export type Call = { model: string; result: any | null; inT: number; outT: number; error?: string }
export async function callModel(client: Anthropic, model: string, doc: Doc, ctx: Ctx, retry: boolean, hide: (s: string) => string = (x) => x): Promise<Call> {
  const ask = promptText(ctx.licenses, ctx.regions)
  const content: any[] = doc.kind === 'pdf'
    ? [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64(doc.bytes) } }, { type: 'text', text: ask }]
    : [{ type: 'text', text: '<공고문>\n' + doc.text + '\n</공고문>' + (doc.truncated ? '\n(공고문이 길어 앞부분만 보냄)' : '') + '\n\n' + ask }]
  const params: any = {
    model, max_tokens: 8000, system: SYSTEM, messages: [{ role: 'user', content }],
    output_config: { effort: retry ? 'medium' : 'low', format: { type: 'json_schema', schema: SCHEMA } },
  }
  let resp: any
  try {
    if (retry && RETRY_FALLBACK_MODELS.includes(model)) {
      // 재시도 모델이 안전 분류로 거절하면 서버가 다른 모델로 넘김(server-side fallback). 이 기능이 거부되면 없이 한 번 더.
      try {
        resp = await client.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } as any)
      } catch (e) {
        if (e instanceof Anthropic.BadRequestError) resp = await client.messages.create(params)
        else throw e
      }
    } else {
      resp = await client.messages.create(params)
    }
  } catch (e) {
    let m: string
    if (e instanceof Anthropic.AuthenticationError) m = 'API 키 인증 실패(401)'
    else if (e instanceof Anthropic.RateLimitError) m = '요청 한도 초과(429)'
    else if (e instanceof Anthropic.APIError) m = 'API 오류 ' + (e.status ?? '') + ': ' + String(e.message).slice(0, 200)
    else m = String((e as Error)?.message || e).slice(0, 200)
    return { model, result: null, inT: 0, outT: 0, error: hide(m) }
  }
  const inT = (resp.usage?.input_tokens || 0) + (resp.usage?.cache_creation_input_tokens || 0) + (resp.usage?.cache_read_input_tokens || 0)
  const outT = resp.usage?.output_tokens || 0
  if (resp.stop_reason === 'refusal') return { model, result: null, inT, outT, error: '모델이 답을 거절함(' + (resp.stop_details?.category || '') + ')' }
  if (resp.stop_reason === 'max_tokens') return { model, result: null, inT, outT, error: '답이 길어 잘림(max_tokens)' }
  const tb = (resp.content || []).find((b: any) => b.type === 'text')
  try { return { model, result: JSON.parse(tb?.text || ''), inT, outT } }
  catch { return { model, result: null, inT, outT, error: 'JSON 해석 실패' } }
}

// AI 결과 → 판정 함수가 읽는 모양(license_groups = 요구 행 목록, alt = 조합 번호, code '-' = 우리 면허 아님)
export function normalize(r: any, ctx: Ctx): { result: any; ok: boolean } {
  const groups: any[] = []
  ;(r.license_options || []).forEach((opt: any, i: number) => {
    for (const req of opt.requirements || []) {
      const row = (req.any_of || []).map((x: any) => {
        const our = String(x.our_code || '').trim()
        const nc = String(x.notice_code || '').trim()
        const code = ctx.ourCodes.has(our) ? our : /^\d{4}$/.test(nc) ? nc : '-'
        return { code, name: String(x.name || '').slice(0, 80), alt: 'ai' + (i + 1) }
      }).filter((x: any) => x.name || x.code !== '-')
      if (row.length) groups.push(row)
    }
  })
  const out: any = { ...r, license_groups: groups }
  const licOk = r.license_required === false || (groups.length > 0 && String(r.license_evidence || '').trim() !== '')
  // 사전심사 통보 업체만 참가 = 우리가 선정됐는지 공고문으로는 모름 → 판정을 바꾸지 않음(「AI 확인 필요」)
  if (r.prequalified_only === true) {
    out.low_reason = '사전심사(PQ) 결과 통보·선정된 업체만 참가 — 우리 회사 선정 여부는 통보 문서로 확인'
    return { result: out, ok: false }
  }
  return { result: out, ok: r.confidence === '높음' && licOk }
}

