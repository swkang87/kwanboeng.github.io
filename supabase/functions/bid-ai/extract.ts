// bid-ai — 공고문 파일 고르기 · 형식 알아보기 · 글자 뽑기 (회사 값 없음)
//   PDF  = AI 에는 문서 그대로 / 규칙 판독에는 글자(unpdf = pdf.js — 스캔 PDF 는 글자 없음)
//   HWPX = ZIP 안 Contents/section*.xml 의 글자
//   HWP  = OLE(CFB) 안 BodyText/Section* → 압축 풀기(raw deflate) → 문단 글자(HWPTAG_PARA_TEXT)
//          배포용·암호 문서는 글자를 못 뽑음 → 「공고문 직접 확인」
import JSZip from 'npm:jszip@3.10.1'
import CFB from 'npm:cfb@1.2.2'
import { inflateSync } from 'npm:fflate@0.8.2'
import { getDocumentProxy, extractText } from 'npm:unpdf@0.12.1'

export type Att = { url: string; name: string }
export type Cand = Att & { score: number }
export type Doc = { kind: 'pdf' | 'hwpx' | 'hwp'; bytes: Uint8Array; text?: string; truncated?: boolean }

export const MAX_BYTES = 15 * 1024 * 1024     // 내려받을 파일 크기 한도
export const MAX_CHARS = 150_000              // AI 에 보낼 글자 수 한도(넘으면 앞부분만 + truncated 표시)

// 공고문으로 보이는 첨부를 점수순으로(과업지시서·내역서·서식은 뒤로, 엑셀·그림·압축은 뺌)
export function pickCandidates(atts: Att[]): Cand[] {
  const seen = new Set<string>()
  const out: Cand[] = []
  // 나라장터는 「표준 공고서」(확장자 없음)와 첫 첨부가 같은 주소인 일이 있음 → 확장자 있는 이름을 남김
  const named = new Map<string, Att>()
  for (const a of atts || []) if (a && a.url && /\.[a-z0-9]{2,5}$/i.test(String(a.name || '').trim()) && !named.has(a.url)) named.set(a.url, a)
  atts = (atts || []).map((a) => (a && a.url && named.has(a.url) ? named.get(a.url)! : a))
  for (const a of atts || []) {
    if (!a || !a.url || seen.has(a.url)) continue
    const name = String(a.name || '').trim()
    const low = name.toLowerCase()
    const ext = (low.match(/\.([a-z0-9]{2,5})$/) || [])[1] || ''
    if (ext && !['pdf', 'hwpx', 'hwp'].includes(ext)) continue
    let s = 0
    if (/공고/.test(name)) s += 10
    if (/^표준\s*공고서$/.test(name)) s += 6
    if (/과업|내역|제안요청|시방|도면|설계서|산출|단가|청렴|서약|각서|양식|서식|별지|별표|명세|계약특수|일반조건|입찰유의/.test(name)) s -= 8
    if (/정정|변경/.test(name)) s += 1
    s += ext === 'pdf' ? 3 : ext === 'hwpx' ? 2 : ext === 'hwp' ? 1 : 0
    if (s <= 0) continue
    seen.add(a.url)
    out.push({ url: a.url, name, score: s })
  }
  return out.sort((x, y) => y.score - x.score)
}

// 규칙 판독(글자가 필요)용 순서: 같은 점수대면 HWPX > HWP > PDF(PDF 는 글자 순서가 흐트러질 때가 있음)
export function pickTextCandidates(atts: Att[]): Cand[] {
  const rank = (n: string) => { const e = (n.toLowerCase().match(/\.([a-z0-9]{2,5})$/) || [])[1] || ''; return e === 'hwpx' ? 3 : e === 'hwp' ? 2 : e === 'pdf' ? 1 : 0 }
  // 확장자 없는 「표준 공고서」(나라장터가 만든 요약)는 첨부 공고문 뒤로
  return pickCandidates(atts).map((c) => ({ ...c, score: Math.floor(Math.max(0, c.score - (rank(c.name) ? 0 : 8)) / 4) * 10 + rank(c.name) }))
    .sort((x, y) => y.score - x.score)
}

export async function pdfText(b: Uint8Array): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(b))
  const { text } = await extractText(pdf, { mergePages: false })
  return tidy((Array.isArray(text) ? text : [text]).join('\n'))
}

export function sniff(b: Uint8Array): 'pdf' | 'zip' | 'cfb' | 'other' {
  if (b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'pdf'
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return 'zip'
  if (b.length >= 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0 && b[4] === 0xa1 && b[5] === 0xb1 && b[6] === 0x1a && b[7] === 0xe1) return 'cfb'
  return 'other'
}

function decodeXml(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, '&')
}
export function tidy(t: string): string {
  // NUL 등 제어 문자는 지움(Postgres jsonb 가 \u0000 을 받지 않음 — 저장 실패 원인이었음)
  return t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\r/g, '').replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

export async function hwpxText(b: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(b)
  const names = Object.keys(zip.files).filter((n) => /^Contents\/section\d+\.xml$/i.test(n))
    .sort((a, c) => Number(a.match(/(\d+)\.xml$/i)![1]) - Number(c.match(/(\d+)\.xml$/i)![1]))
  if (!names.length) throw new Error('HWPX 안에 본문(section)이 없음')
  let out = ''
  for (const n of names) {
    const xml = await zip.files[n].async('string')
    out += decodeXml(xml.replace(/<hp:lineBreak\s*\/>/g, '\n').replace(/<hp:tab[^>]*\/>/g, ' ')
      .replace(/<\/hp:p>/g, '\n').replace(/<\/hp:tc>/g, ' | ').replace(/<[^>]+>/g, '')) + '\n'
  }
  return tidy(out)
}

// HWP 본문 스트림은 압축 끝 뒤에 남는 바이트가 있어 DecompressionStream 이 끝에서 오류를 냄 → 받은 데까지 씀
async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  // tune3: HWP 본문 압축 끝에 남는 바이트가 있으면 Deno DecompressionStream 이 글자를 내기 전에
  //   「failed to write whole buffer」로 멈춤(HWP 9개 전부 실패) → fflate(끝 바이트 무시) 먼저, 안 되면 예전 방법
  try { return inflateSync(data) } catch (_) { /* 아래 */ }
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const parts: Uint8Array[] = []
  let n = 0
  try {
    for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); n += value.length }
  } catch (e) { if (!n) throw e }
  const out = new Uint8Array(n)
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}
function u8(c: unknown): Uint8Array {
  if (c instanceof Uint8Array) return c
  return Uint8Array.from(c as number[])
}
// HWP 5.0 문단 글자: 제어 문자 0·10·13·24~31 = 1글자, 그 밖 1~31 = 8글자(인라인·확장 제어)
function paraText(rec: Uint8Array): string {
  const n = rec.length >> 1
  let s = ''
  for (let i = 0; i < n;) {
    const c = rec[i * 2] | (rec[i * 2 + 1] << 8)
    if (c >= 32) { s += String.fromCharCode(c); i++; continue }
    if (c === 10 || c === 13) { s += '\n'; i++; continue }
    if (c === 0 || (c >= 24 && c <= 31)) { s += c === 24 ? '-' : (c >= 30 ? ' ' : ''); i++; continue }
    if (c === 9) s += ' '
    i += 8
  }
  return s
}
export async function hwpText(b: Uint8Array): Promise<string> {
  const cfb = CFB.parse(b)
  const fh = CFB.find(cfb, 'FileHeader')
  if (!fh) throw new Error('HWP 머리(FileHeader)가 없음')
  const h = u8(fh.content)
  const prop = h.length >= 40 ? (h[36] | (h[37] << 8) | (h[38] << 16) | (h[39] << 24)) >>> 0 : 0
  if (prop & 2) throw new Error('암호가 걸린 HWP')
  if (prop & 4) throw new Error('배포용 HWP(글자 암호화)')
  const compressed = (prop & 1) === 1
  const secs: { k: number; c: Uint8Array }[] = []
  cfb.FullPaths.forEach((p: string, i: number) => {
    const m = p.match(/BodyText\/Section(\d+)$/i)
    if (m) secs.push({ k: Number(m[1]), c: u8(cfb.FileIndex[i].content) })
  })
  if (!secs.length) throw new Error('HWP 본문(BodyText)이 없음')
  secs.sort((x, y) => x.k - y.k)
  let out = ''
  for (const s of secs) {
    const d = compressed ? await inflateRaw(s.c) : s.c
    const dv = new DataView(d.buffer, d.byteOffset, d.byteLength)
    let p = 0
    while (p + 4 <= d.length) {
      const hd = dv.getUint32(p, true); p += 4
      const tag = hd & 0x3ff
      let size = hd >>> 20
      if (size === 0xfff) { if (p + 4 > d.length) break; size = dv.getUint32(p, true); p += 4 }
      if (p + size > d.length) break
      if (tag === 67) out += paraText(d.subarray(p, p + size))
      p += size
    }
    out += '\n'
  }
  return tidy(out)
}

// 파일 → 문서(형식은 이름이 아니라 앞 바이트로 판정)
// needText = 규칙 판독(PDF 도 글자를 뽑음). AI 는 PDF 를 문서 그대로 보냄
export async function toDoc(bytes: Uint8Array, needText = false): Promise<Doc> {
  const k = sniff(bytes)
  if (k === 'pdf' && !needText) return { kind: 'pdf', bytes }
  let text = ''
  let kind: 'pdf' | 'hwpx' | 'hwp'
  if (k === 'pdf') { kind = 'pdf'; text = await pdfText(bytes) }
  else if (k === 'zip') { kind = 'hwpx'; text = await hwpxText(bytes) }
  else if (k === 'cfb') { kind = 'hwp'; text = await hwpText(bytes) }
  else throw new Error('알 수 없는 파일 형식')
  if (text.replace(/\s/g, '').length < 200) throw new Error(kind.toUpperCase() + ' 글자가 거의 없음(' + text.length + '자)')
  const truncated = text.length > MAX_CHARS
  return { kind, bytes, text: truncated ? text.slice(0, MAX_CHARS) : text, truncated }
}

// ── 본문 보기(tune3, 2026-12-15) ─────────────────────────────
// 화면 상세 창 「공고문」 칸용: pdf·hwpx·hwp 로 보이는 첨부 전부(과업지시서 포함). 이름에 확장자가 없으면 「공고」가 든 것만.
// 같은 주소는 한 번(나라장터 「표준 공고서」 = 첫 첨부와 같은 주소 → 확장자 있는 이름을 남김). 순서 = 공고문 먼저 → 나머지는 첨부 순서.
export function pickAllTextFiles(atts: Att[]): Att[] {
  const extOf = (n: string) => (n.toLowerCase().match(/\.([a-z0-9]{2,5})$/) || [])[1] || ''
  const named = new Map<string, Att>()
  for (const a of atts || []) if (a && a.url && extOf(String(a.name || '').trim()) && !named.has(a.url)) named.set(a.url, a)
  const seen = new Set<string>()
  const out: (Att & { k: number; i: number })[] = []
  ;(atts || []).forEach((a0, i) => {
    if (!a0 || !a0.url || seen.has(a0.url)) return
    const a = named.get(a0.url) || a0
    const name = String(a.name || '').trim()
    const ext = extOf(name)
    if (ext && !['pdf', 'hwpx', 'hwp'].includes(ext)) return
    if (!ext && !/공고/.test(name)) return
    seen.add(a.url)
    out.push({ url: a.url, name, k: /공고/.test(name) && !/과업|내역|서식|양식/.test(name) ? 0 : 1, i })
  })
  return out.sort((x, y) => x.k - y.k || x.i - y.i).map((x) => ({ url: x.url, name: x.name }))
}
// 글자만(글자 수 하한 없음 — 저장·보기용). 형식은 앞 바이트로.
export async function toText(bytes: Uint8Array): Promise<{ kind: 'pdf' | 'hwpx' | 'hwp'; text: string; truncated: boolean }> {
  const k = sniff(bytes)
  let text = ''
  let kind: 'pdf' | 'hwpx' | 'hwp'
  if (k === 'pdf') { kind = 'pdf'; text = await pdfText(bytes) }
  else if (k === 'zip') { kind = 'hwpx'; text = await hwpxText(bytes) }
  else if (k === 'cfb') { kind = 'hwp'; text = await hwpText(bytes) }
  else throw new Error('pdf·hwpx·hwp 가 아닌 파일')
  const truncated = text.length > MAX_CHARS
  return { kind, text: truncated ? text.slice(0, MAX_CHARS) : text, truncated }
}

export async function sha256(b: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', b))
  return Array.from(h, (x) => x.toString(16).padStart(2, '0')).join('')
}
export function b64(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}
