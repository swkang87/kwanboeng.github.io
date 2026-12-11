// ai.ts 시험(가짜 Claude API 서버 — 진짜 API·키 없음): 요청 모양 · 구조화 출력 해석 · 재시도 · 서버 쪽 fallback 거부 시 다시 · 비용 · normalize
import * as esbuild from 'esbuild'
import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const npmPlugin = { name: 'npm', setup(b) { b.onResolve({ filter: /^npm:/ }, (a) => { const m = a.path.slice(4).replace(/@[\d.]+$/, ''); return m === '@anthropic-ai/sdk' ? { path: m, external: true } : { path: require.resolve(m) } }) } }  // SDK 는 시험과 같은 사본(오류 클래스 instanceof)
await esbuild.build({ entryPoints: [path.join(here, '../../supabase/functions/bid-ai/ai.ts')], bundle: true, format: 'esm', platform: 'node', outfile: path.join(here, 'ai.mjs'), plugins: [npmPlugin], logLevel: 'error' })
const A = await import('./ai.mjs')
const Anthropic = (await import('@anthropic-ai/sdk')).default

const reqs = []
let script = []   // 응답 차례
const srv = http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => body += c)
  req.on('end', () => {
    const j = JSON.parse(body || '{}')
    reqs.push({ url: req.url, headers: req.headers, body: j })
    const f = script.shift() || (() => [500, { type: 'error', error: { type: 'api_error', message: 'no script' } }])
    const [code, out] = f(j)
    res.writeHead(code, { 'content-type': 'application/json', 'request-id': 'req_test' })
    res.end(JSON.stringify(out))
  })
})
await new Promise((r) => srv.listen(0, '127.0.0.1', r))
const base = 'http://127.0.0.1:' + srv.address().port
const client = new Anthropic({ apiKey: 'sk-test-FAKEKEY', baseURL: base, maxRetries: 0, timeout: 10000 })
const ctx = { st: { ai_prices: { 'claude-haiku-5-5': { in: 0.10, out: 0.50, long_at: 100000, in_long: 0.50, out_long: 2.50 }, 'claude-sonnet-5-5': { in: 2, out: 10 } } },
  licenses: [['3588', '엔지니어링사업(토질, 지질)'], ['5023', '측량업(기타-공공측량업)']], ourCodes: new Set(['3588', '5023']), regions: ['부산'] }
const res = []; const ok = (w, c, g) => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + w + (g !== undefined && !c ? ' — ' + JSON.stringify(g).slice(0, 300) : '')) }
const good = {
  prequalified_only: false, license_required: true, license_options: [{ requirements: [{ any_of: [{ name: '엔지니어링사업(토질·지질)', notice_code: '3588', our_code: '3588' }] }] }, { requirements: [{ any_of: [{ name: '전기공사업', notice_code: '', our_code: '' }] }] }],
  license_evidence: '엔지니어링산업 진흥법에 따른 엔지니어링사업자(토질·지질) 신고를 필한 자', region: { limited: true, regions: ['부산광역시'], text: '부산광역시', evidence: '법인등기부상 본점소재지가 부산광역시' },
  joint: { allowed: '허용', method: '공동이행', evidence: '' }, performance_limit: { required: false, text: '', evidence: '' }, award: { method: '적격심사', qualification_review: true, lower_rate: '87.745%', evidence: '' },
  deadlines: { participation: '2026. 12. 15. 18:00', documents: '', site_briefing: '' }, special: ['소기업 제한'], verdict: '가능', verdict_reason: '면허 3588 보유 · 부산', confidence: '높음' }
const msg = (o, extra) => (j) => [200, Object.assign({ id: 'msg_1', type: 'message', role: 'assistant', model: j.model, content: [{ type: 'text', text: JSON.stringify(o) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 12000, output_tokens: 800 } }, extra || {})]

// 1) 글자 문서(HWPX) + 높음
script = [msg(good)]
let c = await A.callModel(client, 'claude-haiku-5-5', { kind: 'hwpx', bytes: new Uint8Array(3), text: '공고문 글자' }, ctx, false)
const r0 = reqs[0]
ok('요청 경로 /v1/messages', r0.url === '/v1/messages', r0.url)
ok('모델·max_tokens', r0.body.model === 'claude-haiku-5-5' && r0.body.max_tokens === 8000, r0.body)
ok('output_config = effort low + json_schema', r0.body.output_config && r0.body.output_config.effort === 'low' && r0.body.output_config.format.type === 'json_schema' && r0.body.output_config.format.schema.type === 'object', r0.body.output_config)
ok('스키마 모든 object additionalProperties false', JSON.stringify(r0.body.output_config.format.schema).split('"type":"object"').length - 1 === JSON.stringify(r0.body.output_config.format.schema).split('"additionalProperties":false').length - 1)
ok('글자 문서 = text 블록 하나(공고문 + 질문)', r0.body.messages[0].content.length === 1 && r0.body.messages[0].content[0].text.indexOf('<공고문>') === 0)
ok('보내는 회사 정보 = 면허·지역뿐', r0.body.messages[0].content[0].text.indexOf('3588 엔지니어링사업') > 0 && r0.body.messages[0].content[0].text.indexOf('[우리 법인 소재지] 부산') > 0)
ok('thinking·temperature 안 보냄', !('thinking' in r0.body) && !('temperature' in r0.body))
ok('키 = x-api-key 헤더(또는 같은 키 Bearer)', r0.headers['x-api-key'] === 'sk-test-FAKEKEY' || r0.headers['authorization'] === 'Bearer sk-test-FAKEKEY', { xk: 'x-api-key' in r0.headers, authIsKey: r0.headers['authorization'] === 'Bearer sk-test-FAKEKEY', authLen: (r0.headers['authorization'] || '').length })
ok('결과 해석', c.result && c.result.verdict === '가능' && c.inT === 12000 && c.outT === 800, c)
const n1 = A.normalize(c.result, ctx)
ok('normalize: 조합 2개 = alt ai1·ai2, 우리 아님 = code -', JSON.stringify(n1.result.license_groups) === JSON.stringify([[{ code: '3588', name: '엔지니어링사업(토질·지질)', alt: 'ai1' }], [{ code: '-', name: '전기공사업', alt: 'ai2' }]]), n1.result.license_groups)
ok('normalize: 높음 + 근거 = ok', n1.ok === true)
ok('비용(하이쿠 12000/800) = $0.0016', Math.abs(A.priceOf(ctx.st, 'claude-haiku-5-5', 12000, 800) - 0.0016) < 1e-9)
ok('비용(긴 입력 120000) = 긴 단가', Math.abs(A.priceOf(ctx.st, 'claude-haiku-5-5', 120000, 1000) - (120000 * 0.5 + 1000 * 2.5) / 1e6) < 1e-9)

// 2) PDF 문서 = document 블록(base64) + 질문
script = [msg(good)]
c = await A.callModel(client, 'claude-haiku-5-5', { kind: 'pdf', bytes: new Uint8Array([37, 80, 68, 70, 45]) }, ctx, false)
const r1 = reqs[1]
ok('PDF = document base64 + text', r1.body.messages[0].content[0].type === 'document' && r1.body.messages[0].content[0].source.media_type === 'application/pdf' && r1.body.messages[0].content[0].source.data === Buffer.from([37, 80, 68, 70, 45]).toString('base64') && r1.body.messages[0].content[1].type === 'text', r1.body.messages[0].content)

// 3) 재시도(소넷) = 베타 fallback 헤더·인자, effort medium
script = [msg(good)]
c = await A.callModel(client, 'claude-sonnet-5-5', { kind: 'hwpx', bytes: new Uint8Array(3), text: 'x' }, ctx, true)
const r2 = reqs[2]
ok('재시도 = fallbacks default + beta 헤더', r2.body.fallbacks === 'default' && String(r2.headers['anthropic-beta'] || '').indexOf('server-side-fallback-2026-07-01') >= 0 && !('betas' in r2.body), { h: r2.headers['anthropic-beta'], b: Object.keys(r2.body) })
ok('재시도 effort medium', r2.body.output_config.effort === 'medium')
// 4) fallback 이 400 이면 없이 한 번 더
script = [() => [400, { type: 'error', error: { type: 'invalid_request_error', message: 'fallbacks not supported' } }], msg(good)]
c = await A.callModel(client, 'claude-sonnet-5-5', { kind: 'hwpx', bytes: new Uint8Array(3), text: 'x' }, ctx, true)
ok('fallback 400 → 없이 다시 → 성공', c.result && reqs[4] && !('fallbacks' in reqs[4].body), reqs.slice(3).map((r) => Object.keys(r.body)))
// 5) 거절 · 잘림 · JSON 깨짐 · 401 · 429
script = [msg(good, { stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'cyber', explanation: '' } })]
c = await A.callModel(client, 'claude-haiku-5-5', { kind: 'hwpx', bytes: new Uint8Array(3), text: 'x' }, ctx, false)
ok('refusal = 결과 없음 + 사유', !c.result && /거절/.test(c.error), c)
script = [msg(good, { stop_reason: 'max_tokens' })]
c = await A.callModel(client, 'claude-haiku-5-5', { kind: 'hwpx', bytes: new Uint8Array(3), text: 'x' }, ctx, false)
ok('max_tokens = 잘림', !c.result && /잘림/.test(c.error), c)
script = [(j) => [200, { id: 'm', type: 'message', role: 'assistant', model: j.model, content: [{ type: 'text', text: '{깨짐' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }]]
c = await A.callModel(client, 'claude-haiku-5-5', { kind: 'hwpx', bytes: new Uint8Array(3), text: 'x' }, ctx, false)
ok('JSON 깨짐 = JSON 해석 실패', !c.result && /JSON/.test(c.error), c)
script = [() => [401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key sk-test-FAKEKEY' } }]]
c = await A.callModel(client, 'claude-haiku-5-5', { kind: 'hwpx', bytes: new Uint8Array(3), text: 'x' }, ctx, false, (s) => s.split('sk-test-FAKEKEY').join('****'))
ok('401 = 키 인증 실패(키 안 보임)', /401/.test(c.error) && c.error.indexOf('FAKEKEY') < 0, c)
script = [() => [429, { type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }]]
c = await A.callModel(client, 'claude-haiku-5-5', { kind: 'hwpx', bytes: new Uint8Array(3), text: 'x' }, ctx, false)
ok('429 = 요청 한도 초과', /429/.test(c.error), c)
// 6) normalize: 낮음 / 근거 없음 / 면허 요구 없음 / 우리 코드 아닌 our_code 무시
ok('낮음 = low', A.normalize(Object.assign({}, good, { confidence: '낮음' }), ctx).ok === false)
ok('면허 요구인데 근거 없음 = low', A.normalize(Object.assign({}, good, { license_evidence: '' }), ctx).ok === false)
ok('면허 요구 없음 + 높음 = ok(조합 없음)', (function() { var x = A.normalize(Object.assign({}, good, { license_required: false, license_options: [], license_evidence: '' }), ctx); return x.ok && x.result.license_groups.length === 0; })())
ok('our_code 가 우리 목록 밖이면 공고 코드/-', JSON.stringify(A.normalize(Object.assign({}, good, { license_options: [{ requirements: [{ any_of: [{ name: 'A', notice_code: '4110', our_code: '9999' }, { name: 'B', notice_code: '', our_code: '9999' }] }] }] }), ctx).result.license_groups) === JSON.stringify([[{ code: '4110', name: 'A', alt: 'ai1' }, { code: '-', name: 'B', alt: 'ai1' }]]))
{ const x = A.normalize(Object.assign({}, good, { prequalified_only: true, license_required: false, license_options: [], verdict: '확인' }), ctx); ok('사전심사 통보 업체만 = low + 사유', x.ok === false && /사전심사/.test(x.result.low_reason), x); }
ok('스키마에 prequalified_only 필수', reqs[0].body.output_config.format.schema.required.indexOf('prequalified_only') >= 0)
srv.close()
console.log('RESULT ' + res.filter(Boolean).length + '/' + res.length)
fs.writeFileSync(path.join(here, 'ai_test_out.txt'), 'RESULT ' + res.filter(Boolean).length + '/' + res.length + '\n')
