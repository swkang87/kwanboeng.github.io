// preview.mjs — 저장소를 로컬 정적 서버로 띄운다(개발용 도구, 운영과 무관)
//
// 켜기:  node scripts/preview.mjs            → http://localhost:8080/home.html
//        node scripts/preview.mjs --port 8090
// 끄기:  node scripts/preview.mjs --stop     (켤 때 _btmp/preview.pid 에 적어 둔 프로세스를 끝냄)
//
// - 이 PC 안에서만(127.0.0.1) 열린다. 캐시를 끄고(no-store) 매번 새로 읽는다 → 고친 파일이 바로 보임.
// - 데이터는 실제 Supabase(config.js)를 쓴다 = 로그인·저장이 운영 DB 에 그대로 간다. 시험 데이터는 끝나면 지울 것.
// - 저장소 밖 경로(.. 로 올라가기)·숨김 폴더(.git 등)는 주지 않는다.

import http from 'http';
import { readFileSync, writeFileSync, existsSync, statSync, unlinkSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PID_FILE = path.join(ROOT, '_btmp', 'preview.pid');
const args = process.argv.slice(2);
const portArg = args.indexOf('--port');
const PORT = portArg >= 0 ? Number(args[portArg + 1]) : 8080;

if (args.includes('--stop')) {
  if (!existsSync(PID_FILE)) { console.log('켜진 미리보기 서버 기록이 없습니다.'); process.exit(0); }
  const { pid, port } = JSON.parse(readFileSync(PID_FILE, 'utf8'));
  try { process.kill(pid); console.log(`미리보기 서버(프로세스 ${pid}, 포트 ${port})를 껐습니다.`); }
  catch (e) { console.log(`프로세스 ${pid} 가 이미 없습니다.`); }
  try { unlinkSync(PID_FILE); } catch (e) { /* 없음 */ }
  process.exit(0);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.jsx': 'text/babel; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.pdf': 'application/pdf', '.hwpx': 'application/hwp+zip', '.apk': 'application/vnd.android.package-archive',
};

const server = http.createServer((req, res) => {
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); res.end('bad url'); return; }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(ROOT, '.' + rel);
  const inside = file === ROOT || file.startsWith(ROOT + path.sep);
  const hidden = path.relative(ROOT, file).split(path.sep).some(s => s.startsWith('.') && s !== '.well-known');
  if (!inside || hidden || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('없음'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(readFileSync(file));
});
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `포트 ${PORT} 를 이미 쓰고 있습니다(--port 로 바꾸거나 --stop).` : e.message); process.exit(1); });
server.listen(PORT, '127.0.0.1', () => {
  writeFileSync(PID_FILE, JSON.stringify({ pid: process.pid, port: PORT, started: new Date().toISOString() }));
  console.log(`미리보기: http://localhost:${PORT}/home.html  (끄기: node scripts/preview.mjs --stop)`);
});
