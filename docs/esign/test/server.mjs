// 전자계약 시험 서버: 진짜 DB 함수(내 PC 의 빈 PostgreSQL) + 진짜 handler.ts + 가짜 메일·보관함. 실제 발송·운영 접속 없음
//   start({nm, pgHost, pgPort, db}) → {base, mails, files, q(sql, args), as(user, fn, args), stop}
//   준비: 빈 DB 에 test/00_stub.sql → db/02_apply.sql. nm = node_modules(pg · pdfjs-dist · react … 가 든 곳)
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import { handle } from '../../../supabase/functions/esign/handler.ts'
const ROOT = new URL('../../../', import.meta.url).pathname
export async function start({ nm, pgHost, pgPort, db, company }) {
  const pg = createRequire(nm + '/')('pg'); pg.types.setTypeParser(1082, (x) => x); pg.types.setTypeParser(1700, Number); pg.types.setTypeParser(20, Number)
  const pool = new pg.Pool({ host: pgHost, port: pgPort, user: 'postgres', database: db, max: 5 })
  const q = async (s, a) => (await pool.query(s, a)).rows
  const mails = [], files = new Map(), pushes = [], opt = { mail: 200 }, secret = 'test-secret'
  const ids = Object.fromEntries((await q('select role, contract, id, auth_id, name from users')).map((u) => [u.role === 'admin' ? 'admin' : u.contract ? 'team' : 'staff', u]))
  await q("update app_settings set esign = esign || jsonb_build_object('company', $1::text, 'tel', '000-000-0000')", [company])
  async function role(r, sub, fn) {
    const c = await pool.connect()
    try { await c.query('begin'); await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: sub || '', role: r })]); await c.query('set local role ' + r); const x = await fn(c); await c.query('commit'); return x } catch (e) { await c.query('rollback'); throw e } finally { c.release() }
  }
  const sigs = {}; for (const f of await q("select proname, proargnames n, string_to_array(pg_get_function_identity_arguments(oid), ', ') a, proretset from pg_proc where pronamespace = 'public'::regnamespace")) sigs[f.proname] = f
  async function rpc(c, name, args) {
    const ks = Object.keys(args || {}), ty = (k) => { const a = sigs[name].a.find((x) => x.startsWith(k + ' ')); return a.slice(k.length + 1) }
    const r = await c.query(`select ${name}(${ks.map((k, i) => `${k} => $${i + 1}::${ty(k)}`).join(', ')}) v`, ks.map((k) => (ty(k) === 'jsonb' && args[k] != null ? JSON.stringify(args[k]) : args[k])))
    return r.rows[0]?.v === '' ? null : r.rows[0]?.v ?? null
  }
  const jobs = []
  const deps = {
    apiKey: 'k', secret, sleep: async () => {}, base64: (b) => Buffer.from(b).toString('base64'), code: () => String(Math.floor(Math.random() * 1e6)).padStart(6, '0'), later: (p) => { jobs.push(p) },
    settings: async () => { const s = (await q('select * from esign_settings'))[0], a = (await q('select esign from app_settings'))[0].esign; return { ...s, ...a, origins: [base], site_url: base } },
    rpc: (n, a) => role('service_role', null, (c) => rpc(c, n, a)),
    fetch: async (u, i) => { if (!String(u).includes('resend')) { if (opt.tsa) return opt.tsa(i.body); throw new Error('no net') } const m = JSON.parse(i.body); m.key = i.headers['Idempotency-Key']; if (opt.mail === 200) mails.push(m); return new Response(JSON.stringify(opt.mail === 200 ? { id: 'm' + mails.length } : { name: 'validation_error' }), { status: opt.mail }) },
    put: async (p, b) => { if (opt.putFail) throw new Error('x'); files.set(p, Buffer.from(b)); await q("insert into storage.objects (bucket_id, name) values ('esign', $1)", [p]) },
    get: async (p) => { if (!files.has(p)) throw new Error('none'); return new Uint8Array(files.get(p)) },
    sign: async (p) => base + '/storage/v1/object/sign/esign/' + p + '?token=x',
    drop: async (ps) => { for (const p of ps) { files.delete(p); await q('delete from storage.objects where name = $1', [p]) } },
    list: async (f) => [...files.keys()].filter((k) => k.startsWith(f + '/')), push: async (id, p) => { pushes.push(p) },
  }
  const flush = async () => { await Promise.all(jobs.splice(0)); await handle(new Request(base + '/', { method: 'POST', body: '{"action":"flush"}' }), deps) }
  // DB 함수가 net.http_post 로 부르는 것을 흉내: 호출이 쌓이면 바로 보낸다
  const kicked = async () => { if ((await q('delete from net.calls returning 1')).length) await flush() }
  const seal = { bytes: null }
  const srv = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'), p = decodeURIComponent(url.pathname), J = (s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b ?? null)) }
    try {
      const body = req.method === 'GET' ? null : Buffer.concat(await Readable.from(req).toArray())
      if (p === '/functions/v1/esign') {
        const r = await handle(new Request(base + p, { method: req.method, headers: { ...Object.fromEntries(Object.entries(req.headers).filter(([k]) => !['host', 'connection', 'content-length', 'transfer-encoding'].includes(k))), 'cf-connecting-ip': '203.0.113.10' }, body: body?.length ? body : undefined }), deps)
        const out = Buffer.from(await r.arrayBuffer()); await Promise.all(jobs.splice(0)); res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(out)
      }
      const tok = (req.headers.authorization || '').split('.')[1], sub = tok ? JSON.parse(Buffer.from(tok, 'base64').toString()).sub : null
      if (p.startsWith('/storage/v1/object/sign/')) {
        const [b, ...n] = p.slice(24).split('/'), name = n.join('/')
        if (req.method === 'GET') { const f = b === 'seals' ? seal.bytes : files.get(name); res.writeHead(f ? 200 : 404, { 'content-type': /pdf$/.test(name) ? 'application/pdf' : /png$/.test(name) ? 'image/png' : 'image/jpeg', ...(url.searchParams.get('dl') ? { 'content-disposition': 'attachment' } : {}) }); return res.end(f || '') }
        const seen = await role('authenticated', sub, (c) => c.query('select 1 from storage.objects where bucket_id = $1 and name = $2', [b, name]))
        return seen.rowCount ? J(200, { signedURL: '/object/sign/' + b + '/' + encodeURIComponent(name).replace(/%2F/g, '/') + '?token=x' }) : J(400, { statusCode: '404', error: 'not_found', message: 'Object not found' })
      }
      if (p.startsWith('/storage/v1/object/esign/')) { const name = p.slice(25); await role('authenticated', sub, (c) => c.query("insert into storage.objects (bucket_id, name) values ('esign', $1)", [name])); files.set(name, body); return J(200, { Key: name, Id: '1' }) }
      if (p.startsWith('/rest/v1/rpc/')) {
        const n = p.slice(13), v = await role('authenticated', sub, (c) => rpc(c, n, body?.length ? JSON.parse(body) : {})); await kicked(); return J(200, v)
      }
      if (p.startsWith('/rest/v1/')) {
        const t = p.slice(9), w = [], a = []; let tail = ''
        for (const [k, v] of url.searchParams) { if (k === 'order') tail += ' order by ' + v.split(',').map((x) => x.replace('.desc', ' desc').replace('.asc', '')).join(', '); else if (/^eq\./.test(v)) { a.push(v.slice(3)); w.push(`${k}::text = $${a.length}`) } }
        const r = await role('authenticated', sub, (c) => c.query(`select ${url.searchParams.get('select')} from ${t}${w.length ? ' where ' + w.join(' and ') : ''}${tail}`, a))
        return J(200, (req.headers.accept || '').includes('vnd.pgrst.object') ? r.rows[0] ?? null : r.rows)
      }
      const f = ROOT + p.slice(1); if (p === '/' || !existsSync(f)) { res.writeHead(404); return res.end() }
      let out = readFileSync(f); if (p === '/config.js') out = out.toString().replace(/SUPABASE_URL:\s*'[^']*'/, `SUPABASE_URL: '${base}'`).replace(/COMPANY_KO:\s*'[^']*'/, `COMPANY_KO: '${company}'`).replace(/COMPANY_KO_EM:\s*'[^']*'/, `COMPANY_KO_EM: '${company.replace(/\(주\)/, '')}'`).replace(/TEL:( +)'051\) 853-2633',( +)\n( +)DAYS/, "TEL: '000-000-0000',\n DAYS").replace(/(TEL: +)'051\) 853-2633'/g, "$1'000-000-0000'")
      res.writeHead(200, { 'content-type': { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8' }[p.split('.').pop()] || 'application/octet-stream' }); res.end(out)
    } catch (e) { J(e.code === '42501' ? 403 : 400, { code: e.code, message: e.message }) }
  })
  await new Promise((r) => srv.listen(0, r)); const base = 'http://localhost:' + srv.address().port
  const as = (u, n, a) => role('authenticated', ids[u].auth_id, (c) => rpc(c, n, a)).then(async (v) => { await kicked(); return v })
  return { base, mails, files, pushes, opt, ids, q, as, flush, seal, deps, handle, pool, stop: async () => { srv.closeAllConnections(); srv.close(); await pool.end() } }
}
