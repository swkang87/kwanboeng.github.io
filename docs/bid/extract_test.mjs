// 공고문 내려받기·글자 뽑기 시험(이 PC 에서 — AI 부르지 않음): 대상 공고마다 고른 첫 후보 → 형식별 성공률
// 사용: node extract_test.mjs [건수]   (결과 = extract_out.json, 글자 = docs/<번호>.txt)
import * as esbuild from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const npmPlugin = { name: 'npm', setup(b) { b.onResolve({ filter: /^npm:/ }, (a) => ({ path: require.resolve(a.path.slice(4).replace(/@[\d.]+$/, '')) })) } }
await esbuild.build({ entryPoints: [path.join(here, '../../supabase/functions/bid-ai/extract.ts')], bundle: true, format: 'esm', platform: 'node', outfile: path.join(here, 'extract.mjs'), plugins: [npmPlugin], logLevel: 'error' })
const X = await import('./extract.mjs')
const targets = JSON.parse(fs.readFileSync(path.join(here, 'targets.json'), 'utf8'))
const N = Number(process.argv[2] || 40)
fs.mkdirSync(path.join(here, 'docs'), { recursive: true })
const out = []
for (const t of targets.slice(0, N)) {
  const cands = X.pickCandidates(t.attachments)
  const r = { notice_no: t.notice_no, title: t.title, lb: t.lb, vs: t.vs, cands: cands.map((c) => c.name + ' (' + c.score + ')'), tries: [] }
  for (const c of cands.slice(0, 3)) {
    const tr = { name: c.name }
    try {
      const res = await fetch(c.url, { signal: AbortSignal.timeout(45000) })
      if (!res.ok) throw new Error('HTTP ' + res.status)
      const b = new Uint8Array(await res.arrayBuffer())
      tr.bytes = b.length; tr.sniff = X.sniff(b)
      const d = await X.toDoc(b)
      tr.kind = d.kind; tr.chars = d.text ? d.text.length : null; tr.ok = true
      if (d.kind === 'pdf') fs.writeFileSync(path.join(here, 'docs', t.notice_no + '.pdf'), b)
      else fs.writeFileSync(path.join(here, 'docs', t.notice_no + '.txt'), d.text)
      r.tries.push(tr); r.used = tr; break
    } catch (e) { tr.error = String(e.message || e); r.tries.push(tr) }
  }
  out.push(r)
  console.log(t.notice_no, r.used ? r.used.kind + ' ' + (r.used.chars || r.used.bytes) : 'FAIL ' + r.tries.map((x) => x.name + ':' + x.error).join(' | '))
}
fs.writeFileSync(path.join(here, 'extract_out.json'), JSON.stringify(out, null, 1))
const by = {}
for (const r of out) for (const t of r.tries) { const k = t.kind || (t.sniff === 'pdf' ? 'pdf' : t.sniff === 'zip' ? 'hwpx' : t.sniff === 'cfb' ? 'hwp' : (t.name.match(/\.(\w+)$/) || [, '이름만'])[1]); by[k] = by[k] || { ok: 0, fail: 0 }; t.ok ? by[k].ok++ : by[k].fail++ }
console.log('공고:', out.length, '성공', out.filter((r) => r.used).length, '형식별 시도', JSON.stringify(by))
