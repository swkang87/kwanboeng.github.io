// check-home-dashboard.mjs — 직원 납품 home-dashboard 검사 (개발용 도구, 운영 화면과 무관)
//
// 사용: node scripts/check-home-dashboard.mjs <풀어 둔 납품 폴더> [--zip <압축 파일 이름>] [--current <지금 반영본 버전>] [--json <결과 파일>]
//   <납품 폴더> = dashboard.jsx 가 들어 있는 폴더. 종료 코드 0 = 통과, 1 = 반영 불가, 2 = 사람 확인 필요(규격 변경 제안 등)
//
// 기존 검증 방식 재사용:
//   - Babel = ERP 화면과 같은 @babel/standalone 7.24.7(home.html 의 SRI 해시로 확인) — preset react(ERP 방식) · react+env 둘 다
//   - 문법 검사는 _btmp 의 @babel/parser 로 구문 트리를 읽어서 한다(글자 검색이 아니라 문자열·주석에 속지 않음)
//   - 문자 단위 검사(BOM · CRLF · 제어 문자 · 120자)는 scripts/check_home_dashboard_text.py
// 필요한 것: 저장소 _btmp/node_modules(@babel/parser · @babel/traverse) — 없으면 `cd _btmp && npm install`.
//   Babel standalone 7.24.7 은 _btmp/babel-standalone-7.24.7.min.js 에 받아 두고 쓴다(없으면 받아서 해시 확인).

import { readFileSync, existsSync, writeFileSync, readdirSync } from 'fs';
import { createHash } from 'crypto';
import { execFileSync } from 'child_process';
import { createRequire } from 'module';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, '_btmp', 'package.json'));
const BABEL_FILE = path.join(ROOT, '_btmp', 'babel-standalone-7.24.7.min.js');
const BABEL_URL = 'https://unpkg.com/@babel/standalone@7.24.7/babel.min.js';
const REQUIRED = ['dashboard.jsx', 'dashboard.css', 'README.md', 'CHANGELOG.md'];

const args = process.argv.slice(2);
const dir = args[0];
function opt(name) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; }
if (!dir || !existsSync(dir)) { console.error('납품 폴더를 주세요: node scripts/check-home-dashboard.mjs <폴더>'); process.exit(1); }

const results = [];   // { group, name, level: 'pass'|'warn'|'fail'|'review', detail }
function add(group, name, level, detail) { results.push({ group, name, level, detail: detail || '' }); }

// ── 버전 ────────────────────────────────────────────────
function cmpVer(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); }
  return 0;
}
function headVersion(file) {
  const first = readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/)[0];
  const m = /home-dashboard v(\d+\.\d+\.\d+)/.exec(first);
  return m ? m[1] : null;
}

// ── 1. 구조 ─────────────────────────────────────────────
for (const f of REQUIRED) add('구조', f, existsSync(path.join(dir, f)) ? 'pass' : 'fail', existsSync(path.join(dir, f)) ? '' : '없음');
if (results.some(r => r.level === 'fail')) finish();

const jsxPath = path.join(dir, 'dashboard.jsx'), cssPath = path.join(dir, 'dashboard.css');
const vJsx = headVersion(jsxPath), vCss = headVersion(cssPath);
const zipName = opt('--zip');
const vZip = zipName ? ((/home-dashboard_v(\d+\.\d+\.\d+)/.exec(zipName) || [])[1] || null) : null;
const version = vJsx;
add('버전', '파일 맨 위 주석', vJsx && vJsx === vCss ? 'pass' : 'fail', `dashboard.jsx ${vJsx || '없음'} · dashboard.css ${vCss || '없음'}`);
if (zipName) add('버전', '압축 이름과 같음', vZip && vZip === vJsx ? 'pass' : 'fail', `압축 ${vZip || '버전 없음'} · 파일 ${vJsx || '없음'}`);
const current = opt('--current');
if (current) add('버전', '지금 반영본보다 높음', vJsx && cmpVer(vJsx, current) > 0 ? 'pass' : 'fail', `납품 ${vJsx} · 지금 ${current}`);
const changelog = readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8');
add('버전', 'CHANGELOG 에 이 버전', version && changelog.includes('v' + version) ? 'pass' : 'fail');

// ── 2. 문자 단위(파이썬) ─────────────────────────────────
const longFail = version && cmpVer(version, '1.0.0') > 0 ? '1' : '0';   // v1.0.0 은 경고만, v1.0.1 부터 실패
try {
  const out = execFileSync('python', ['-I', path.join(ROOT, 'scripts', 'check_home_dashboard_text.py'), dir, longFail], { encoding: 'utf8' });
  for (const r of JSON.parse(out)) {
    if (!r.fail.length && !r.warn.length) add('문자', r.file, 'pass', 'UTF-8 · BOM 없음 · CRLF');
    for (const m of r.fail) add('문자', r.file, 'fail', m);
    for (const m of r.warn) add('문자', r.file, 'warn', m);
  }
} catch (e) { add('문자', '파이썬 검사', 'fail', '실행 실패: ' + e.message.split('\n')[0]); }

// ── 3. Babel 7.24.7 변환 ────────────────────────────────
const jsx = readFileSync(jsxPath, 'utf8').replace(/^﻿/, '');
function babelStandalone() {
  if (!existsSync(BABEL_FILE)) {
    execFileSync('curl', ['-sSL', '-o', BABEL_FILE, BABEL_URL]);
  }
  const home = readFileSync(path.join(ROOT, 'home.html'), 'utf8');
  const m = /@babel\/standalone@7\.24\.7\/babel\.min\.js" integrity="(sha384-[^"]+)"/.exec(home);
  const want = m ? m[1] : null;
  const got = 'sha384-' + createHash('sha384').update(readFileSync(BABEL_FILE)).digest('base64');
  if (!want || want !== got) throw new Error('Babel 파일 해시가 home.html 의 SRI 와 다릅니다');
  const sandbox = { console, setTimeout, clearTimeout };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(BABEL_FILE, 'utf8'), sandbox);
  return sandbox.Babel;
}
try {
  const Babel = babelStandalone();
  for (const presets of [['react'], ['react', 'env']]) {
    try { Babel.transform(jsx, { presets, filename: 'dashboard.jsx' }); add('Babel 7.24.7', presets.join('+'), 'pass'); }
    catch (e) { add('Babel 7.24.7', presets.join('+'), 'fail', String(e.message).split('\n')[0]); }
  }
} catch (e) { add('Babel 7.24.7', '준비', 'fail', e.message); }

// ── 4. 금지 문법·금지 API (구문 트리) ──────────────────────
const { parse } = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const counts = {};
const where = {};
function hit(key, node) { counts[key] = (counts[key] || 0) + 1; (where[key] = where[key] || []).push(node.loc ? node.loc.start.line : '?'); }
let ast = null;
try { ast = parse(jsx, { sourceType: 'script', plugins: ['jsx'], errorRecovery: false }); }
catch (e) { add('문법', '구문 읽기', 'fail', e.message); }
const BANNED_IDS = ['innerHTML', 'outerHTML', 'dangerouslySetInnerHTML', 'fetch', 'XMLHttpRequest', 'localStorage', 'sessionStorage', 'eval',
  'supabase', 'Sysbar', 'HomeDataHost', 'APP_CONFIG', 'WebSocket', 'importScripts'];
const usedMethods = new Set();
if (ast) {
  traverse(ast, {
    OptionalMemberExpression(p) { hit('?.', p.node); },
    OptionalCallExpression(p) { hit('?.', p.node); },
    CatchClause(p) { if (!p.node.param) hit('괄호 없는 catch', p.node); },
    Function(p) { if (p.node.async) hit('async', p.node); },
    AwaitExpression(p) { hit('await', p.node); },
    CallExpression(p) {
      const c = p.node.callee;
      if ((c.type === 'FunctionExpression' || c.type === 'ArrowFunctionExpression') && p.findParent(q => q.isJSXExpressionContainer())) hit('JSX 안 즉시실행', p.node);
      // toISOString().split
      if (c.type === 'MemberExpression' && c.property && c.property.name === 'split' && c.object.type === 'CallExpression'
          && c.object.callee.type === 'MemberExpression' && c.object.callee.property && c.object.callee.property.name === 'toISOString') hit('toISOString().split', p.node);
      // HomeData 함수 이름: call(api,'이름') · useResource(api,'이름') · 그 밖에 'getXxx' 글자를 넘기는 곳
      for (const a of p.node.arguments) {
        if (a.type === 'StringLiteral' && /^[a-z][A-Za-z]+$/.test(a.value)) usedMethods.add(a.value);
        if (a.type === 'ConditionalExpression') for (const b of [a.consequent, a.alternate]) if (b.type === 'StringLiteral') usedMethods.add(b.value);
      }
    },
    MemberExpression(p) {
      const n = p.node;
      const prop = n.computed ? (n.property.type === 'StringLiteral' ? n.property.value : null) : n.property.name;
      if (prop && BANNED_IDS.includes(prop)) hit(prop, n);
      if (prop && n.object.type === 'MemberExpression' && !n.object.computed && n.object.property.name === 'api') usedMethods.add(prop);
      if (prop && n.object.type === 'Identifier' && (n.object.name === 'api' || n.object.name === 'HomeData')) usedMethods.add(prop);
      if (prop && n.object.type === 'MemberExpression' && !n.object.computed && n.object.property.name === 'HomeData') usedMethods.add(prop);
    },
    Identifier(p) {
      if (BANNED_IDS.includes(p.node.name) && !p.parentPath.isMemberExpression({ property: p.node }) && !p.parentPath.isObjectProperty({ key: p.node })) hit(p.node.name, p.node);
    },
    JSXAttribute(p) { if (p.node.name && p.node.name.name === 'dangerouslySetInnerHTML') hit('dangerouslySetInnerHTML', p.node); },
    StringLiteral(p) { if (/^https?:\/\//i.test(p.node.value)) hit('외부 주소 글자', p.node); },
    TemplateLiteral(p) { if (p.node.quasis.some(q => /https?:\/\//i.test(q.value.raw))) hit('외부 주소 글자', p.node); },
  });
  const rules = ['?.', '괄호 없는 catch', 'async', 'await', 'JSX 안 즉시실행', 'toISOString().split', ...BANNED_IDS, '외부 주소 글자'];
  for (const k of rules) add(k === '외부 주소 글자' || BANNED_IDS.includes(k) ? '금지 API' : '금지 문법', k, counts[k] ? 'fail' : 'pass',
    counts[k] ? `${counts[k]}곳 (줄 ${where[k].slice(0, 8).join(',')})` : '');
}

// ── 5. HomeData 는 규격 문서에 있는 함수만 ─────────────────
const contract = readFileSync(path.join(ROOT, 'docs', 'home-data-contract.md'), 'utf8');
const allowed = new Set([...contract.matchAll(/^\| `([A-Za-z]+)\(/gm)].map(m => m[1]));
// 글자로 넘긴 이름은 규격 함수이거나 「동사 + 대문자」 모양(getFoo 등)일 때만 HomeData 함수로 본다('create' 같은 화면 상태 글자 제외)
const homeDataLike = [...usedMethods].filter(m => allowed.has(m) || /^(get|set|save|clear|list|create|add|remove|close|delete|un|sub)[A-Z]/.test(m));
const outside = homeDataLike.filter(m => !allowed.has(m));
add('HomeData 규격', `규격 함수 ${allowed.size}개 중 사용`, outside.length ? 'fail' : 'pass',
  `사용 ${homeDataLike.filter(m => allowed.has(m)).sort().join(', ')}${outside.length ? ' · 규격 밖: ' + outside.join(', ') : ''}`);
if (allowed.size !== 18) add('HomeData 규격', '규격 문서 함수 수', 'warn', `규격 문서에서 ${allowed.size}개를 읽음(18개 예상)`);

// ── 6. 회사 값 하드코딩(config.js 의 실제 값) ──────────────
function loadConfig() {
  const box = { window: {} }; vm.createContext(box);
  vm.runInContext(readFileSync(path.join(ROOT, 'config.js'), 'utf8'), box);
  return box.window.APP_CONFIG || box.APP_CONFIG || {};
}
const css = readFileSync(cssPath, 'utf8');
const mockPath = path.join(dir, 'home-data.mock.js');
try {
  const C = loadConfig();
  const vals = new Set();
  const put = v => { if (typeof v === 'string' && v.trim().length >= 2) vals.add(v.trim()); };
  ['COMPANY_KO', 'COMPANY_KO_EM', 'COMPANY_EN', 'COMPANY_SHORT', 'COMPANY_BIZ_NO', 'ADDRESS', 'TEL', 'FAX', 'ADMIN_TEAM_NAME', 'AUTH_DOMAIN', 'SESSION_PREFIX'].forEach(k => put(C[k]));
  (C.CEO_NAMES || []).forEach(put);
  (C.TEAMS || []).forEach(t => put(t && t.name));
  if (C.WEATHER) { put(C.WEATHER.label); String(C.WEATHER.label || '').split(/\s+/).forEach(put); }
  put(C.LOGO_URL);
  // 회사 이름 앞부분(예: 「관보」) · 영문 첫 낱말
  if (C.COMPANY_SHORT) put(C.COMPANY_SHORT.slice(0, 2));
  if (C.COMPANY_EN) put(C.COMPANY_EN.split(/\s+/)[0]);
  const vlist = [...vals];
  for (const [name, text, level] of [['dashboard.jsx', jsx, 'fail'], ['dashboard.css', css, 'fail'],
    ['home-data.mock.js', existsSync(mockPath) ? readFileSync(mockPath, 'utf8') : '', 'warn']]) {
    const low = text.toLowerCase();
    const found = vlist.filter(v => low.includes(v.toLowerCase()));
    add('하드코딩', name, found.length ? level : 'pass', found.length ? '회사 값: ' + found.join(', ') : `회사 값 ${vlist.length}종 없음`);
  }
  if (C.COLOR_PRIMARY && (jsx + css).toLowerCase().includes(String(C.COLOR_PRIMARY).toLowerCase())) add('하드코딩', '회사 기준색', 'warn', C.COLOR_PRIMARY + ' 가 코드에 있음(우연 여부 확인)');
} catch (e) { add('하드코딩', 'config.js 읽기', 'fail', e.message); }

// ── 7. CSS 범위 ─────────────────────────────────────────
{
  const sels = [];
  css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{/g, '').replace(/([^{}]+)\{/g, (m, s) => { s.split(',').forEach(x => sels.push(x.trim())); return m; });
  const outsideSel = sels.filter(s => s && !s.startsWith('@') && !/^\.hd-/.test(s) && !/^\d/.test(s) && !/^(from|to)$/.test(s));
  add('CSS', '선택자 범위(.hd-)', outsideSel.length ? 'warn' : 'pass', outsideSel.length ? outsideSel.slice(0, 6).join(' | ') : `${sels.length}개 모두 .hd-`);
  const ext = /@import|url\(\s*['"]?(https?:)?\/\//i.test(css);
  add('CSS', '외부 불러오기(@import·url)', ext ? 'fail' : 'pass');
}

// ── 8. README·CHANGELOG 의 규격 변경 제안 ─────────────────
{
  const readme = readFileSync(path.join(dir, 'README.md'), 'utf8');
  const lines = (readme + '\n' + changelog).split(/\r?\n/).filter(l => /(규격|계약|HomeData)/.test(l) && /(변경|제안|추가|요청|바꿔|정리)/.test(l));
  add('규격 변경 제안', 'README·CHANGELOG', lines.length ? 'review' : 'pass',
    lines.length ? `사람이 읽고 판단할 줄 ${lines.length}개:\n      - ` + lines.map(l => l.trim().slice(0, 160)).join('\n      - ') : '');
}

finish();

function finish() {
  const n = lv => results.filter(r => r.level === lv).length;
  const icon = { pass: 'PASS', warn: 'WARN', fail: 'FAIL', review: 'REVIEW' };
  let group = '';
  for (const r of results) {
    if (r.group !== group) { group = r.group; console.log('\n[' + group + ']'); }
    console.log(`  ${icon[r.level].padEnd(6)} ${r.name}${r.detail ? ' — ' + r.detail : ''}`);
  }
  const summary = { pass: n('pass'), warn: n('warn'), fail: n('fail'), review: n('review') };
  console.log(`\n결과: 통과 ${summary.pass} · 경고 ${summary.warn} · 실패 ${summary.fail} · 사람 확인 ${summary.review}`);
  const out = opt('--json');
  if (out) writeFileSync(out, JSON.stringify({ dir, summary, results }, null, 2));
  process.exit(summary.fail ? 1 : summary.review ? 2 : 0);
}
