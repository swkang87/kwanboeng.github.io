// bid-ai — 공고문 규칙 판독(비용 0, 외부 호출 없음) — 2026-12-11 입찰관리 2단계-b
//   공고문 글자(PDF·HWPX·HWP 에서 꺼낸 것)에서 참가자격 문단을 찾아 면허·지역·PQ 통보·공동수급 등을 정규식으로 읽는다.
//   결과 모양은 AI 판독(ai.ts normalize)과 같아 판정 함수 bid_judge_notice 가 그대로 쓴다(license_groups · region · joint · performance_limit · prequalified_only).
//   원칙: 애매하면 확정하지 않는다(ok = false → 판정 그대로 + 「규칙 판독: 확인 필요」). 틀리게 확정하는 것보다 보류가 낫다.
//   회사 값 없음 — 보유 면허(ourCodes)·법인 지역(regions)·업종 사전(dict = bid_license_alias)은 호출하는 쪽이 DB 에서 읽어 넘긴다.

export const RULE_VER = 'rule-v6'   // v5(rule2) = 법정 등록 자격(quals) 추가 · v6 = 「…하거나」·「경우도 가능」·엔지니어링사업자와 함께 나온 자격은 확인용

export type DictRow = { norm: string; code: string; name: string }
export type RuleCtx = { ourCodes: Set<string>; regions: string[]; dict: DictRow[]; names: Record<string, string>; quals?: QualRow[] }
export type NoticeMeta = { title?: string | null; contract_method?: string | null; award_method?: string | null }
type Ev = { k: string; v: string; ev: string }
type Tok = { s: number; e: number; code: string; name: string; src: 'code' | 'name' }

// ── 글자 다루기 ─────────────────────────────────────────────
export const norm = (s: string) => String(s || '').toLowerCase().replace(/[^0-9a-z가-힣]/g, '')
const clip = (s: string, n = 160) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t }
// 정규화한 글자 + 원래 위치 표(이름 사전 대조 후 원문 위치로 되돌리기)
function normMap(s: string): { n: string; map: number[] } {
  let n = ''; const map: number[] = []
  for (let i = 0; i < s.length; i++) {
    const c = s[i].toLowerCase()
    if (/[0-9a-z가-힣]/.test(c)) { n += c; map.push(i) }
  }
  return { n, map }
}

// 시도 이름 → 짧은 이름(DB bid_region_short 와 같은 규칙)
const SIDO: [string, string][] = [['서울특별시', '서울'], ['부산광역시', '부산'], ['대구광역시', '대구'], ['인천광역시', '인천'], ['광주광역시', '광주'], ['대전광역시', '대전'],
  ['울산광역시', '울산'], ['세종특별자치시', '세종'], ['경기도', '경기'], ['강원특별자치도', '강원'], ['강원도', '강원'], ['충청북도', '충북'], ['충청남도', '충남'],
  ['전북특별자치도', '전북'], ['전라북도', '전북'], ['전라남도', '전남'], ['경상북도', '경북'], ['경상남도', '경남'], ['제주특별자치도', '제주'], ['제주도', '제주']]
const SHORTS = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주']
export function regionShort(p: string): string[] {
  let s = String(p || '')
  for (const [a, b] of SIDO) s = s.split(a).join(b)
  return SHORTS.filter((x) => s.includes(x))
}

// ── 1. 참가자격 문단 찾기 ────────────────────────────────────
const HEAD = /(입\s*찰\s*참\s*가\s*자\s*격|참\s*가\s*자\s*격|입찰에\s*참가할\s*수\s*있는\s*(자|업체)|참가\s*할\s*수\s*있는\s*자)/
const NOT_HEAD = /(등록\s*(마감|기한|일시|방법|신청)|사전\s*심사\s*신청|제한\s*(대상|사유)|부정당|심사\s*신청서|확인\s*방법)/
function styleOf(line: string): { re: RegExp; num?: number } | null {
  let m = line.match(/^\s*(\d{1,2})\s*[.)]\s*\S/)
  if (m) return { re: /^\s*(\d{1,2})\s*[.)]\s*\S/, num: Number(m[1]) }
  if (/^\s*[IVX]{1,4}\s*[.)]/.test(line)) return { re: /^\s*[IVX]{1,4}\s*[.)]\s*\S/ }
  if (/^\s*[가-하]\s*[.)]\s*\S/.test(line)) return { re: /^\s*[가-하]\s*[.)]\s*\S/ }
  if (/^\s*[□■◆◇▣◈▶►]/.test(line)) return { re: /^\s*[□■◆◇▣◈▶►]/ }
  if (/^\s*[①-⑳]/.test(line)) return { re: /^\s*[①-⑳]/ }
  return null
}
export function findSection(text: string): { found: boolean; head: string; body: string } {
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i]
    if (!HEAD.test(L) || NOT_HEAD.test(L)) continue
    const stripped = L.replace(/\s+/g, '')
    if (stripped.length > 40) continue                       // 제목 줄은 짧다(본문 문장 속 「참가자격」은 건너뜀)
    if (/\.{4,}|…{2,}|·{4,}/.test(L) || /\d+\s*$/.test(L) && /목\s*차/.test(lines.slice(Math.max(0, i - 30), i).join(''))) continue   // 목차
    const st = styleOf(L)
    const out: string[] = []
    let chars = 0
    for (let j = i + 1; j < lines.length && chars < 9000; j++) {
      const M = lines[j]
      if (st) {
        const m2 = M.match(st.re)
        if (m2 && !HEAD.test(M)) {
          if (st.num == null) break
          const k = Number((M.match(/^\s*(\d{1,2})/) || [])[1])
          if (k > st.num && k <= st.num + 3) break
        }
      } else if (chars > 3500) break
      out.push(M); chars += M.length + 1
    }
    const body = out.join('\n')
    if (/(등록|면허|업종|신고|지정|자격|소재|통보|선정|지명)/.test(body)) return { found: true, head: clip(L, 60), body }
  }
  return { found: false, head: '', body: text.slice(0, 20000) }
}

// ── 2. PQ·사전심사 통보 업체만 ───────────────────────────────
const PQN = new RegExp([
  '사업\\s*수행\\s*능력\\s*(평가|심사)\\s*(결과)?[^\\n]{0,50}(통보|통지|선정|적격자로|적격\\s*업체)',
  '적격\\s*(업체|자)?\\s*(로|으로)?\\s*(통보|통지)',
  '(통보|통지)\\s*(를\\s*)?(받은|된)\\s*(업체|자|업자)',
  '(선정|지명)\\s*(통보\\s*)?(된|받은)\\s*(업체|자)',
  '명단\\s*(에|상에)\\s*(있는|포함된|기재된|게재된)',
  '(적격\\s*(업체|자)|참가\\s*대상\\s*자?)\\s*(로|으로)\\s*선정\\s*(된|되어|통보)',
  '선정된\\s*\\d+\\s*개\\s*사',
  '(사전\\s*심사|P\\.?\\s*Q|SOQ)[^\\n]{0,40}(통과|적격|선정)\\s*(된|한|받은)\\s*(업체|자)',
].join('|'))

// 맞은 글자 앞뒤에 「참가를 그 업체로 한정」하는 말이 있어야 PQ 통보로 봄(일정 제목 「평가 결과 통보 및 이의신청」, 적격심사·낙찰 통보는 아님)
const PQ_LIMIT = /(에\s*한하|에\s*한함|에\s*한합|만\s*(이|을|입찰|참가|투찰|자격|가능|해당)|만이|이어야|자격이\s*있|투찰이\s*가능|참가\s*(대상|자격)|대상\s*업체|대상자로|업체\s*\(|\d+\s*개\s*사)/
const PQ_NOT = /(적격\s*심사\s*(대상|서류)|낙찰\s*(자|통지)|이의\s*신청|결과\s*통보\s*(및|예정|일)|통보\s*(예정|일정|기간))/
export function pqFind(text: string): string | null {
  const re = new RegExp(PQN.source, 'g')
  for (const m of text.matchAll(re)) {
    const s = m.index || 0, e = s + m[0].length
    const before = text.slice(Math.max(0, s - 60), s), after = text.slice(e, e + 60)
    if (PQ_NOT.test(m[0]) || PQ_NOT.test(after.slice(0, 20)) || /적격\s*심사/.test(before.slice(-25))) continue
    if (!PQ_LIMIT.test(after) && !PQ_LIMIT.test(m[0]) && !/참가\s*(대상|자격)/.test(before)) continue
    return clip(text.slice(Math.max(0, s - 50), e + 60))
  }
  return null
}

// ── 3. 면허 ─────────────────────────────────────────────────
const CODE_RE = /[(\[（【<〔]\s*(?:업\s*종\s*(?:코\s*드|번\s*호)\s*[:：]?\s*)?(\d{4})\s*[)\]）】>〕]|업\s*종\s*(?:코\s*드|번\s*호)\s*[:：]?\s*(\d{4})/g
const LIC_LINE = /(등록|면허|신고|지정|업종|업\s*체|사업자|전문기관|자격)/
const OR_RE = /(또는|이거나|혹은|\bor\b|\/|중\s*(하나|1|한\s*가지|택\s*1)|택\s*일|택일)/i
const AND_RE = /(및|와|과|그리고|,|，|、|·|ㆍ|\+|모두)/
const LEAD_OR = /(어느\s*하나|중\s*(하나|1\s*(개|가지)?)\s*(이상)?|하나\s*이상|1\s*(개|가지)\s*이상|택\s*1|택일)/
const TAIL_OR = /^[^\n]{0,30}?(중\s*(하나|1\s*(개|가지)?|어느\s*하나|택\s*1|에서\s*1)|하나\s*이상|1\s*(개|가지)\s*이상|택일|이상\s*(을|를)?\s*(등록|보유))/

function tokensOf(body: string, ctx: RuleCtx): Tok[] {
  const toks: Tok[] = []
  for (const m of body.matchAll(CODE_RE)) {
    const code = m[1] || m[2]
    const y = Number(code)
    if (y >= 1990 && y <= 2035) continue           // 연도
    const s = m.index || 0
    // 코드 앞 이름(같은 줄, 괄호 앞 60자)
    const prevEnd = toks.length ? toks[toks.length - 1].e : 0
    let before = body.slice(Math.max(prevEnd, s - 60), s).split('\n').pop() || ''
    // 이름 앞 군더더기(「법」에 의한 · 또는 · 및 · 쉼표) 자르기
    before = before.replace(/^.*(」|』|의\s*한|따른|따라|또는|혹은|\s및\s|:|：)\s*/, '')
    const nm = (before.match(/([가-힣A-Za-z][가-힣A-Za-z0-9()（）,·\-\s]{1,55})$/) || [])[1] || ''
    toks.push({ s, e: s + m[0].length, code, name: clip(nm.replace(/^[\s,·및또는과와]+/, ''), 50), src: 'code' })
  }
  // 이름 사전(코드 없는 업종) — 긴 이름부터, 이미 잡힌 자리는 건너뜀
  const { n, map } = normMap(body)
  const dict = [...ctx.dict].filter((d) => d.norm.length >= 3).sort((a, b) => b.norm.length - a.norm.length)
  const taken: [number, number][] = toks.map((t) => [t.s, t.e])
  for (const d of dict) {
    let from = 0
    for (;;) {
      const k = n.indexOf(d.norm, from)
      if (k < 0) break
      from = k + d.norm.length
      const s = map[k], e = map[k + d.norm.length - 1] + 1
      if (taken.some(([a, b]) => s < b && e > a)) continue                       // 이미 잡힌 자리와 겹침
      // 바로 뒤(같은 줄 25자 안)에 업종코드가 있으면 그 코드가 이 업종 — 이름은 버림
      if (toks.some((t) => t.src === 'code' && t.s >= e - 2 && t.s - e <= 25 && !body.slice(e, t.s).includes('\n'))) continue
      taken.push([s, e])
      toks.push({ s, e, code: d.code, name: d.name, src: 'name' })
    }
  }
  return toks.sort((a, b) => a.s - b.s)
}

type LicOut = { groups: any[]; ambiguous: string | null; evidence: string; tokens: Tok[] }
export function readLicenses(body: string, ctx: RuleCtx): LicOut {
  const all = tokensOf(body, ctx)
  // 면허 문장에 있는 것만(실적·인력 자격 문장의 코드는 뺌 — 같은 줄에 등록·면허 등 낱말)
  const toks = all.filter((t) => {
    const ln = body.slice(body.lastIndexOf('\n', t.s) + 1, (body.indexOf('\n', t.e) + 1 || body.length + 1) - 1)
    const lnNext = body.slice(t.e, t.e + 200)
    // 적격심사·평가 기준 문장 속 업종 이름(예: 「기술·학술연구 용역 적격심사 세부기준」)은 참가자격이 아님 — rule-v3
    if (/(적격\s*심사|세부\s*기준|평가\s*기준|낙찰자\s*결정)/.test(ln)) return false
    return LIC_LINE.test(ln) || LIC_LINE.test(lnNext)
  })
  if (!toks.length) return { groups: [], ambiguous: '참가자격 문단에서 업종(면허)을 찾지 못함', evidence: '', tokens: [] }
  // 면허 요건으로 보이는 줄인데 업종을 하나도 못 뽑은 줄이 있으면 확정하지 않음(예: 「기술부문 중 기계, 전기 … 모두 신고」)
  const unread = unreadLicenseLine(body, all)
  // 묶음 나누기: 토큰 사이 글자로 또는/그리고 판단
  type Sep = 'or' | 'and' | 'unk'
  const seps: Sep[] = []
  let amb: string | null = null
  for (let i = 0; i + 1 < toks.length; i++) {
    const between = body.slice(toks[i].e, toks[i + 1].s)
    const isOr = OR_RE.test(between), isAnd = AND_RE.test(between)
    if (isOr && !isAnd) seps.push('or')
    else if (isAnd && !isOr) seps.push('and')
    else if (isOr && isAnd) { seps.push('unk'); amb = '「또는」과 「및」이 함께 있어 조합이 애매함' }
    else if (/\n/.test(between) || between.replace(/[\s\-•·※○◦▪]/g, '').length > 6) seps.push('and')   // 줄이 바뀐 다른 요건 = 그리고
    else { seps.push('unk'); amb = '업종 사이 연결이 애매함' }
  }
  // 앞말(첫 업종 앞 80자)·뒷말(마지막 업종 뒤 30자)의 「어느 하나 / 중 1」 = 전부 또는
  const lead = body.slice(Math.max(0, toks[0].s - 80), toks[0].s)
  const tail = body.slice(toks[toks.length - 1].e, toks[toks.length - 1].e + 40)
  const leadOr = LEAD_OR.test(lead) && !/모두/.test(lead)
  const tailOr = TAIL_OR.test(tail)
  if ((leadOr || tailOr) && seps.some((x) => x === 'and')) {
    if (seps.some((x) => x === 'or')) amb = amb || '「중 하나」와 「및」이 함께 있어 조합이 애매함'
    else if (toks.length <= 8) for (let i = 0; i < seps.length; i++) seps[i] = 'or'
    else amb = amb || '업종이 많아 「중 하나」 범위가 애매함'
  }
  // 「또는」이 섞이면: 그리고로 이어진 덩어리 사이가 또는 → 조합(alt)이 여럿. 한 덩어리 안 또는 → 한 행 안 또는.
  //   A 또는 B 및 C  처럼 우선순위가 애매하면 위에서 amb. 여기서는 or 만 / and 만 / (and 덩어리 + 줄바꿈 and) 만 처리.
  const rows: Tok[][] = [[toks[0]]]
  for (let i = 0; i < seps.length; i++) {
    if (seps[i] === 'or') rows[rows.length - 1].push(toks[i + 1])
    else rows.push([toks[i + 1]])
  }
  const groups = rows.map((r) => {
    const seen = new Set<string>()
    return r.filter((t) => { const k = t.code + '|' + norm(t.name); if (seen.has(k)) return false; seen.add(k); return true })
      .map((t) => ({ code: t.code === '' ? '-' : t.code, name: ctx.names[t.code] || t.name || t.code, alt: 'r1' }))
  })
  const ev = clip(body.slice(Math.max(0, body.lastIndexOf('\n', toks[0].s) + 1), Math.min(body.length, toks[toks.length - 1].e + 40)), 300)
  if (!amb && unread) amb = '읽지 못한 면허 요건 문장이 있음 — 「' + clip(unread, 60) + '」'
  return { groups, ambiguous: amb, evidence: ev, tokens: toks }
}
// 면허 요건 줄(등록·신고·허가 + 업·부문·분야) 중 업종 토큰이 하나도 없는 줄. 입찰참가자격 등록(G2B)·실적·인력·서류 줄은 뺌
const REQ_LINE = /(등록|신고|허가|지정)/
const REQ_WHAT = /(업\s*(을|를|으로|로|에|및|과|와|,|\)|$)|업체로|부문|분야|전문기관|사업자)/
const REQ_SKIP = /(국가\s*종합\s*전자\s*조달|G2B|나라장터|조달청|전자\s*조달|입찰\s*참가\s*자격\s*(등록|을\s*등록)|이용자\s*등록|지문|인증서|실적|경력|기술자|기술인|인력|감리원|보증|공동\s*수급|하도급|부정당|중소기업|소기업|소상공인|확인서|직접\s*생산|사업자\s*등록증|사업자등록|법인\s*등기|납세|신용평가|과업|제출|유의)/
function unreadLicenseLine(body: string, toks: Tok[]): string | null {
  let pos = 0
  for (const ln of body.split('\n')) {
    const s = pos, e = pos + ln.length
    pos = e + 1
    if (ln.replace(/\s/g, '').length < 8) continue
    if (!REQ_LINE.test(ln) || !REQ_WHAT.test(ln) || REQ_SKIP.test(ln)) continue
    if (toks.some((t) => t.s < e && t.e > s)) continue
    return ln.trim()
  }
  return null
}

// ── 4. 지역 ─────────────────────────────────────────────────
const REG_SENT = /[^\n]{0,80}(주된\s*영업소|본\s*사|본\s*점|영업소\s*소재지|소재지|관내|소재\s*(한|하는|하고))[^\n]{0,100}/g
type RegOut = { limited: boolean | null; regions: string[]; text: string; evidence: string; local: string[] }
export function readRegion(body: string): RegOut {
  const sents = Array.from(body.matchAll(REG_SENT)).map((m) => m[0])
    .filter((s) => !/(공동\s*수급|하도급|현장\s*(설명|사무소)|과업|용역\s*(장소|위치|대상)|사업\s*(위치|장소|대상지)|위치\s*[:：])/.test(s) || /(주된\s*영업소|본사|본점)/.test(s))
    // 지역업체 인정·참여도·가점 같은 평가(점수) 문장은 참가 제한이 아님 — rule-v2
    .filter((s) => !/(지역\s*업체\s*(로|으로|를|의)?\s*(인정|참여|평가|비율)|지역\s*업체\s*참여|참여\s*도|가\s*점|감\s*점|신인도|적격\s*심사|평가\s*(기준|항목)|지역\s*의무\s*공동)/.test(s))
  if (!sents.length) return { limited: false, regions: [], text: '', evidence: '', local: [] }
  const joined = sents.join(' / ')
  if (/(전국|지역\s*제한\s*(없음|없이)|제한\s*없음)/.test(joined) && !/(에\s*소재|관내|에\s*있는)/.test(joined.replace(/전국/g, ''))) {
    return { limited: false, regions: [], text: '전국', evidence: clip(sents[0]), local: [] }
  }
  const regs = regionShort(joined)
  const local = Array.from(new Set(Array.from(joined.matchAll(/([가-힣]{1,6}(시|군))(?=\s|,|·|및|과|와|에|내|관|소재|\)|$)/g)).map((m) => m[1])
    .filter((x) => !/^(도시|본시|당시|동시|해당시|일시|즉시|게시|개시|표시|명시|제시|지시|실시|수시|적시|공시|입찰시|계약시|신청시|제출시|작성시|미제출시|시군|해당군)$/.test(x))))
  return { limited: true, regions: regs, text: clip(joined, 200), evidence: clip(sents[0]), local }
}

// ── 5. 공동수급 · 실적 · 그 밖(요약 카드용) ───────────────────
export function readJoint(text: string): { allowed: string; method: string; evidence: string } {
  // 불허는 좁게(rule-v4 — 공고문 공동도급 판독이 API 보다 우선하게 되어서): 「공동수급체 구성 제한」「공동이행으로 참여한 자는 … 할 수 없음」 같은 문장은 불허가 아님
  const no = text.match(/[^\n]{0,60}(공동\s*(수급|도급|계약)[^\n]{0,15}(불허|허용\s*하지\s*(않|아니)|허용\s*되지\s*(않|아니)|허용\s*안\s*(함|됨|합)|불가(?!\s*(시|한\s*경우)))|단독\s*(으로\s*)?(만\s*)?(입찰|참가|이행)\s*(하여야|해야|만|함|합니다|하며))[^\n]{0,40}/)
  const yes = text.match(/[^\n]{0,60}(공동\s*(수급|도급)[^\n]{0,40}(허용(?!\s*(하지|되지|안|불가))|가능|할\s*수\s*있)|공동\s*이행\s*방식|분담\s*이행\s*방식|주\s*계약자\s*관리)[^\n]{0,40}/)
  const method = [/공동\s*이행/.test(text) ? '공동이행' : '', /분담\s*이행/.test(text) ? '분담이행' : '', /주\s*계약자/.test(text) ? '주계약자' : ''].filter(Boolean).join('·')
  if (no && !yes) return { allowed: '불허', method, evidence: clip(no[0]) }
  if (yes && !no) return { allowed: '허용', method, evidence: clip(yes[0]) }
  return { allowed: '모름', method, evidence: clip((no || yes || [''])[0]) }
}
function firstLine(text: string, re: RegExp, n = 160): string {
  const m = text.match(new RegExp('[^\\n]{0,40}(' + re.source + ')[^\\n]{0,120}'))
  return m ? clip(m[0], n) : ''
}

// ── 6. 우리 기준 간이 판정(요약 카드 표시용 — 실제 판정은 DB bid_judge_notice) ────
function verdictOf(groups: any[], ctx: RuleCtx, joint: string, regionFail: boolean): { v: string; r: string; licNo: boolean } {
  if (!groups.length) return { v: '확인', r: '면허 요건을 못 읽음', licNo: false }
  const ok = groups.filter((g) => g.some((x: any) => ctx.ourCodes.has(x.code)))
  const missing = groups.filter((g) => !g.some((x: any) => ctx.ourCodes.has(x.code))).map((g) => g.map((x: any) => x.name || x.code).join('/'))
  if (regionFail) return { v: '불가', r: '지역제한 — 법인 지역 밖', licNo: false }
  if (ok.length === groups.length) return { v: '가능', r: '요구 면허 모두 보유', licNo: false }
  if (ok.length > 0) return joint === '불허'
    ? { v: '불가', r: '면허 일부만 보유(' + missing.join(', ') + ' 없음) — 공동수급 불허', licNo: true }
    : { v: '협정', r: '면허 일부만 보유 — ' + missing.join(', ') + ' 협정', licNo: false }
  return { v: '불가', r: '요구 면허 없음(' + missing.join(', ') + ')', licNo: true }
}

// ── 본체 ───────────────────────────────────────────────────
export function ruleRead(text: string, ctx: RuleCtx, meta: NoticeMeta = {}): { result: any; ok: boolean } {
  const sec = findSection(text)
  const body = sec.body
  const items: Ev[] = []
  // PQ 통보
  const pqm = pqFind(body) || (/지명\s*경쟁/.test(meta.contract_method || '') ? pqFind(text) : null)
  const pqOnly = !!pqm && sec.found
  const pqEv = pqm || ''
  if (pqOnly) items.push({ k: 'PQ 통보', v: '사전심사·통보 업체만 참가', ev: pqEv })
  // 면허
  const lic = readLicenses(body, ctx)
  const groups = lic.groups
  if (groups.length) items.push({ k: '면허', v: groups.map((g) => g.map((x: any) => (x.name || '') + (x.code && x.code !== '-' ? '(' + x.code + ')' : '')).join(' 또는 ')).join(' 그리고 '), ev: lic.evidence })
  // 지역
  const reg = sec.found ? readRegion(body) : { limited: null, regions: [], text: '', evidence: '', local: [] } as RegOut
  const regOurs = reg.limited === true && reg.regions.some((r) => ctx.regions.includes(r))
  const regFail = reg.limited === true && reg.regions.length > 0 && !regOurs
  let regCertain = reg.limited === false || (reg.limited === true && reg.regions.length > 0)
  if (reg.limited === true) items.push({ k: '지역', v: reg.regions.length ? reg.regions.join('·') + (regOurs ? ' (통과)' : ' (법인 지역 밖)') : '제한 있음 — 시도를 못 읽음' + (reg.local.length ? '(' + reg.local.join('·') + ')' : ''), ev: reg.evidence })
  else if (reg.limited === false) items.push({ k: '지역', v: reg.text === '전국' ? '전국' : '지역 제한 문장 없음', ev: reg.evidence })
  // 공동수급 · 실적 · 그 밖
  const joint = readJoint(text)
  // 법정 등록 자격(rule2)
  const quals = readQuals(body, sec.found, ctx.quals)
  for (const q of quals) items.push({ k: '요구 자격', v: q.label + (q.certain ? '' : ' (확인 필요 — ' + q.why + ')'), ev: q.evidence })
  if (joint.allowed !== '모름' || joint.method) items.push({ k: '공동수급', v: joint.allowed + (joint.method ? ' · ' + joint.method : ''), ev: joint.evidence })
  const perfEv = firstLine(body, /(용역\s*)?(수행\s*)?실적[^\n]{0,40}(있는\s*자|이상인\s*자|보유|있는\s*업체|이상\s*수행)/)
  if (perfEv) items.push({ k: '실적 제한', v: '있음', ev: perfEv })
  const docsEv = firstLine(text, /직접\s*생산\s*확인|중소기업\s*(자)?\s*확인서|소기업\s*·?\s*소상공인\s*확인서|여성기업\s*확인서/)
  if (docsEv) items.push({ k: '제출서류', v: '직접생산·중소기업 확인 등', ev: docsEv })
  const regEv = firstLine(text, /(입찰\s*참가\s*(자격\s*)?(등록|신청)|참가\s*신청\s*(서)?|서류\s*제출|제출\s*(기한|마감))[^\n]{0,60}(\d{4}\s*[.\-년]|\d{1,2}\s*[.\/월]\s*\d{1,2})/)
  if (regEv) items.push({ k: '신청·서류 마감', v: '', ev: regEv })
  const siteEv = firstLine(text, /현장\s*설명/)
  if (siteEv) items.push({ k: '현장설명', v: /(생략|없음|실시하지\s*않)/.test(siteEv) ? '없음' : '있음', ev: siteEv })

  const vd = verdictOf(groups, ctx, joint.allowed, regFail)
  // 확정 조건: 참가자격 문단 찾음 · PQ 통보 아님 · 면허 조합 애매함 없음 · (지역 확실 또는 면허만으로 불가)
  let low: string | null = null
  if (!sec.found) low = '참가자격 문단을 찾지 못함'
  else if (pqOnly) low = '사전심사(PQ) 결과 통보·선정된 업체만 참가 — 우리 회사 선정 여부는 통보 문서로 확인'
  else if (!groups.length) low = lic.ambiguous || '업종(면허)을 찾지 못함'
  else if (lic.ambiguous) low = lic.ambiguous
  else if (groups.some((g) => g.every((x: any) => x.code === '-' && !x.name))) low = '업종 이름을 읽지 못함'
  else if (!regCertain && !vd.licNo) low = '지역제한 문장을 해석하지 못함' + (reg.local.length ? '(' + reg.local.join('·') + ')' : '')
  if (!regCertain && vd.licNo) regCertain = true
  const result = {
    method: 'rule', rule_ver: RULE_VER, section_found: sec.found, section_head: sec.head,
    prequalified_only: pqOnly,
    license_required: groups.length > 0,
    license_groups: groups,
    license_evidence: lic.evidence,
    region: { limited: reg.limited === true ? true : reg.limited === false ? false : null, regions: reg.regions, text: reg.text, evidence: reg.evidence },
    joint,
    performance_limit: { required: !!perfEv, text: perfEv ? '실적 제한 있음' : '', evidence: perfEv },
    deadlines: { participation: regEv, documents: '', site_briefing: siteEv },
    quals,
    items,
    verdict: low ? '확인' : vd.v,
    verdict_reason: low ? low : vd.r,
    confidence: low ? '낮음' : '높음',
    low_reason: low,
  }
  return { result, ok: !low }
}

// ── 7. 법정 등록 자격(rule2, rule-v5) ─────────────────────────────────────────
//   업종코드가 없거나 API 가 주지 않는 등록 자격(안전진단전문기관[수리] · 건축사사무소 등)을 참가자격 문단에서 찾는다.
//   사전 = DB bid_qual_dict(호출하는 쪽이 넘김 — 회사 값 없음). 판정은 DB bid_judge_notice 가 회사 보유 자격(bid_settings.held_quals)과 비교.
//   원칙: 확실할 때만 certain — 줄에 「또는」(괄호 안 분야 제외)·앞뒤 줄 「중 하나」·실적·인력·제출서류·구성원 같은 말이 있으면 확인용으로만 남김.
export type QualRow = { qual: string; aliases: string[]; fields: { name: string; aliases: string[]; code: string | null }[]; code: string | null }
type QualHit = { s: number; e: number; row: QualRow }
const Q_VERB = /(등록|신고|지정|인가|허가|면허|갖춘|보유)/
const Q_SKIP = /(실적|기술자|기술인|인력|하도급|구성원|제출|사본|등록증|첨부|확인서|증명서|가\s*점|감\s*점|평가\s*(기준|항목)|제외|우대|감리원|책임자|협력|분담)/
const Q_OR = /(또는|[가-힣]거나|혹은|\/|중\s*(하나|1)|어느\s*하나|택\s*1|택일|하나\s*이상|도\s*(가능|참가|인정))/
const Q_ALT = /엔지니어링/   // 기술사사무소·건축사사무소는 흔히 「엔지니어링사업자로 신고하거나」의 대안 — 같은 줄·앞 2줄에 있으면 확인용
const Q_LEAD = /(중\s*(하나|1\s*(개|가지)?)|어느\s*하나|택\s*1|택일|하나\s*이상|1\s*(개|가지)\s*이상)/
export function readQuals(body: string, found: boolean, quals: QualRow[] | undefined): any[] {
  if (!found || !quals || !quals.length) return []
  const { n, map } = normMap(body)
  const hits: QualHit[] = []
  for (const row of quals) {
    const names = [row.qual, ...(row.aliases || [])].map(norm).filter((x) => x.length >= 3).sort((a, b) => b.length - a.length)
    for (const a of names) {
      let from = 0
      for (;;) {
        const k = n.indexOf(a, from)
        if (k < 0) break
        from = k + a.length
        const s = map[k], e = map[k + a.length - 1] + 1
        if (hits.some((h) => s < h.e && e > h.s)) continue
        hits.push({ s, e, row })
      }
    }
  }
  if (!hits.length) return []
  hits.sort((a, b) => a.s - b.s)
  const lines = body.split('\n')
  const starts: number[] = []
  let p = 0
  for (const l of lines) { starts.push(p); p += l.length + 1 }
  const lineOf = (pos: number) => { let i = 0; while (i + 1 < starts.length && starts[i + 1] <= pos) i++; return i }
  const out: any[] = []
  const seen = new Set<string>()
  hits.forEach((h, hi) => {
    const li = lineOf(h.s)
    const line = lines[li]
    const ls = starts[li]
    // 법 이름(「…」) 안의 글자는 자격이 아님
    const before = body.slice(ls, h.s)
    if ((before.match(/「/g) || []).length > (before.match(/」/g) || []).length) return
    // 법 이름(「」)과 짧은 괄호(분야 목록 「[수리 또는 종합 분야]」)만 지움 — 긴 괄호 안 「…신고하거나 …」는 남김
    const stripped = line.replace(/「[^」]*」|『[^』]*』|｢[^｣]*｣/g, ' ').replace(/\[[^\]]{0,20}\]|\([^)]{0,20}\)|（[^）]{0,20}）|<[^>]{0,20}>/g, ' ')
    const prev = lines.slice(Math.max(0, li - 3), li).join(' ')
    const next = lines[li + 1] || ''
    let why = ''
    if (!Q_VERB.test(line)) why = '등록·신고 문장이 아님'
    else if (Q_SKIP.test(line)) why = '실적·인력·서류·구성원 문장'
    else if (Q_OR.test(stripped)) why = '「또는」으로 다른 자격과 함께 나옴'
    else if (Q_ALT.test(line) || Q_ALT.test(lines.slice(Math.max(0, li - 2), li).join(' '))) why = '엔지니어링사업자 신고와 함께 나옴(대안일 수 있음)'
    else if (Q_LEAD.test(prev) || /(또는|혹은|[가-힣]거나)\s*$/.test(lines[li - 1] || '') || /^\s*(또는|혹은|이거나)/.test(next) || /^\s*[-·•]?\s*(또는|혹은|이거나)/.test(line)) why = '앞뒤 줄이 「중 하나」·「또는」'
    // 분야: 이 자격 글자 앞 20자 ~ 뒤 40자(다른 자격 글자 전까지)
    const ws = Math.max(hi > 0 ? hits[hi - 1].e : 0, h.s - 20, ls)
    const we = Math.min(hi + 1 < hits.length ? hits[hi + 1].s : body.length, h.e + 40, ls + line.length)
    const wn = norm(body.slice(ws, we))
    const fields = (h.row.fields || []).filter((f) => [f.name, ...(f.aliases || [])].map(norm).some((a) => a && wn.includes(a)))
    const any_of = fields.length ? fields.map((f) => ({ qual: h.row.qual, field: f.name, code: f.code || null })) : [{ qual: h.row.qual, field: null, code: h.row.code || null }]
    const label = h.row.qual + (fields.length ? '[' + fields.map((f) => f.name).join('·') + ']' : '')
    // 같은 줄이 「또는」이면 그 줄의 자격을 한 묶음(하나라도 보유하면 통과)으로 — 확인용
    const og = why === '「또는」으로 다른 자격과 함께 나옴' ? out.find((o) => o.line === li && o.why === why) : null
    if (og) { og.any_of = og.any_of.concat(any_of); og.label += ' 또는 ' + label; return }
    const key = label + '|' + (why ? 0 : 1)
    if (seen.has(key)) return
    seen.add(key)
    out.push({ label, any_of, certain: !why, why: why || null, evidence: clip(line, 200), line: li })
  })
  out.forEach((o) => { delete o.line })
  // 같은 자격(분야 무관)이 확실한 줄에 한 번이라도 나오면 확인용 줄은 뺌
  return out.filter((g) => g.certain || !out.some((o) => o.certain && o.any_of[0].qual === g.any_of[0].qual))
}
