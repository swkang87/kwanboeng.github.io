/*
 * hwpx-engine.js — HWPX 서식 채우기 엔진 (화이트라벨 공용, 회사 고유값 없음)
 *
 * 한글 서식(HWPX = ZIP + XML)에 넣어 둔 표시를 데이터로 바꿔 새 HWPX 를 만든다. 서버·한글 설치가 필요 없다.
 *   {{토큰}}                값 치환 (XML 특수문자는 자동 이스케이프). 값이 바뀐 문단은 줄 배치 정보(linesegarray)를 지워
 *                           한글이 열 때 다시 계산하게 한다.
 *   {{#행:이름}}            표의 데이터 행 1줄(이 표시가 든 행)을 데이터 수만큼 복제. rowAddr·rowCnt·표 높이 갱신,
 *                           정의의 merge:[{col, by}] (열 번호·묶음 값 이름, 여러 개 가능)가 있으면 같은 값이 이어지는 칸을
 *                           rowSpan 으로 병합. by 값은 표시 글자와 달라도 된다(예: 분야+구분으로 묶고 칸에는 '참여'만).
 *                           예전 mergeCol·mergeBy 도 그대로 쓴다.
 *                           fit(그 쪽이 그대로 담는 행 수)을 넘으면 표 아래 빈 문단을 줄인다. squeeze:{cap, minH, picPad} 가 있으면
 *                           cap(빈 문단을 다 줄여야 담기는 행 수)을 넘을 때 반복 행(+ 같은 높이 위쪽 고정 행) 높이를 함께 줄이고
 *                           (minH 아래로는 안 줄임), 그 행의 그림은 행 높이 − picPad 를 넘지 않게 한다.
 *                           spacerAfter:'글자' 면 빈 문단은 그 글자가 든 문단 아래에서부터 줄인다.
 *   {{#여백}}               이 표시만 든 문단 = 늘었다 줄었다 하는 빈칸(줄 간격 「고정 값」 문단). 쪽 맞추기(def.pageFit)가 그 쪽의
 *                           남는 높이(기준 여유 slack − 늘어난 글 줄 − 표가 fit 행보다 늘어난 높이, 줄면 더함)를 여백 문단들에 똑같이
 *                           나눠 높이를 정한다(모자라면 0 → 그다음 빈 줄 지우기 등). 빈 줄 지우기 대상이 아니다. 없는 서식은 그대로.
 *   {{#끝행}}               이 표시가 든 행은 지우고, 그 칸들의 테두리(borderFillIDRef, 열 번호별)를 채운 뒤 표의 맨 아래에
 *                           닿는 칸에 입힌다. 반복 행을 늘리거나 줄여도 표 아래 굵은 선이 맨 끝 행에 오게 한다.
 *   {{#블록:이름}} … {{/블록:이름}}   이 표시만 든 문단 사이를 데이터 수만큼 복제(두 번째부터 쪽 나누기). 표시 문단은 지운다.
 *                           0개면 블록을 통째로 지운다. 표시 문단에 구역 속성(secPr)이 있으면 다음 문단으로 옮긴다.
 *   {{도장:키}} / {{도장:키@자리}}    그 문단에 글 앞으로(IN_FRONT_OF_TEXT) 그림. 크기·위치는 정의 pictures[토큰] (없으면 '도장:키').
 *                           값은 자리까지 붙은 키(도장:키@자리)가 있으면 그것, 없으면 도장:키.
 *                           pictures[토큰].outOfCell 이면 표 칸 안 그림을 표가 든 문단으로 옮겨 그 칸 가운데에 둔다
 *                           (칸보다 큰 도장도 행 높이를 바꾸지 않음). zigzag:n 이면 한 표 안에서 위에서부터 왼쪽·오른쪽 번갈아 n 만큼.
 *                           zigzag:'auto' 면 그 표에 행보다 키 큰 도장이 하나라도 있을 때만 번갈아 비킨다 — 비키는 폭 = 칸 안에서
 *                           도장이 칸 선에서 zigzagEdge 만큼 떨어지는 데까지(행이 넉넉하면 칸 가운데 그대로).
 *   {{이미지:키}}          글자처럼 취급하는 그림. 정의 pictures 의 상자(boxW×boxH) 안에 비율 유지.
 *   그림 토큰의 값 = images 에 등록한 그림 id. 값이 없으면 토큰만 지우고 warnings 에 남긴다.
 *
 * 사용 (브라우저: JSZip 을 먼저 불러온다)
 *   HwpxEngine.open(arrayBuffer).then(function (doc) {
 *     var res = HwpxEngine.fill(doc, def, data);      // res.warnings, res.leftovers(남은 {{ }})
 *     return HwpxEngine.save(doc);                     // Blob (Node 에서는 Uint8Array)
 *   });
 *   data = { title, vars:{토큰:값}, rows:{이름:[{토큰:값}]}, blocks:{이름:[{토큰:값}]}, images:{id:{bytes:Uint8Array, ext:'png'}} }
 *   def  = { rows:{이름:{merge:[{col, by}], fit, squeeze, label}}, pictures:{토큰:{…}} } — 서류 정의(doc-defs.js)
 */
(function (root) {
  'use strict';

  var HWPUNIT_PER_PX = 75;          // 96 dpi 기준 (7200 HWPUNIT = 1 inch)
  var TOKEN_RE = /\{\{([^{}]+)\}\}/g;

  /* ================= XML: 원문 보존형 최소 파서 ================= */
  // 노드: {t:'el', n:이름, a:[[속성, 원문값]], c:[자식], sc:빈요소였는지} / {t:'text', v:원문} / {t:'raw', v:원문(<?…?>, 주석, CDATA)}
  function parseXml(src) {
    var rootNode = { t: 'doc', c: [] };
    var stack = [rootNode];
    var i = 0, n = src.length;
    while (i < n) {
      var lt = src.indexOf('<', i);
      if (lt < 0) { stack[stack.length - 1].c.push({ t: 'text', v: src.slice(i) }); break; }
      if (lt > i) stack[stack.length - 1].c.push({ t: 'text', v: src.slice(i, lt) });
      var end;
      if (src.substr(lt, 2) === '<?') { end = src.indexOf('?>', lt) + 2; stack[stack.length - 1].c.push({ t: 'raw', v: src.slice(lt, end) }); i = end; continue; }
      if (src.substr(lt, 4) === '<!--') { end = src.indexOf('-->', lt) + 3; stack[stack.length - 1].c.push({ t: 'raw', v: src.slice(lt, end) }); i = end; continue; }
      if (src.substr(lt, 9) === '<![CDATA[') { end = src.indexOf(']]>', lt) + 3; stack[stack.length - 1].c.push({ t: 'raw', v: src.slice(lt, end) }); i = end; continue; }
      if (src.charAt(lt + 1) === '/') {
        end = src.indexOf('>', lt);
        var cname = src.slice(lt + 2, end).replace(/\s+$/, '');
        var top = stack.pop();
        if (!top || top.n !== cname) throw new Error('XML 구조 오류: </' + cname + '>');
        i = end + 1; continue;
      }
      // 여는 태그 (따옴표 안의 > 는 건너뜀)
      var j = lt + 1, q = '';
      while (j < n) {
        var ch = src.charAt(j);
        if (q) { if (ch === q) q = ''; }
        else if (ch === '"' || ch === "'") q = ch;
        else if (ch === '>') break;
        j++;
      }
      var inner = src.slice(lt + 1, j);
      var selfClose = /\/\s*$/.test(inner);
      if (selfClose) inner = inner.replace(/\/\s*$/, '');
      var m = /^([^\s]+)/.exec(inner);
      var el = { t: 'el', n: m[1], a: [], c: [], sc: selfClose };
      var re = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, am;
      var rest = inner.slice(m[1].length);
      while ((am = re.exec(rest))) el.a.push([am[1], am[2] !== undefined ? am[2] : am[3].replace(/"/g, '&quot;')]);
      stack[stack.length - 1].c.push(el);
      if (!selfClose) stack.push(el);
      i = j + 1;
    }
    if (stack.length !== 1) throw new Error('XML 구조 오류: 닫히지 않은 요소 ' + stack[stack.length - 1].n);
    return rootNode;
  }

  function serialize(node) {
    var out = [];
    (function w(nd) {
      if (nd.t === 'text' || nd.t === 'raw') { out.push(nd.v); return; }
      if (nd.t === 'doc') { nd.c.forEach(w); return; }
      out.push('<', nd.n);
      for (var k = 0; k < nd.a.length; k++) out.push(' ', nd.a[k][0], '="', nd.a[k][1], '"');
      if (!nd.c.length && nd.sc) { out.push('/>'); return; }
      out.push('>');
      nd.c.forEach(w);
      out.push('</', nd.n, '>');
    })(node);
    return out.join('');
  }

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function unesc(s) {
    return String(s).replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, function (all, e) {
      if (e === 'lt') return '<'; if (e === 'gt') return '>'; if (e === 'amp') return '&';
      if (e === 'quot') return '"'; if (e === 'apos') return "'";
      if (e.charAt(1) === 'x') return String.fromCodePoint(parseInt(e.slice(2), 16));
      return String.fromCodePoint(parseInt(e.slice(1), 10));
    });
  }

  function attr(el, k) { for (var i = 0; i < el.a.length; i++) if (el.a[i][0] === k) return unesc(el.a[i][1]); return null; }
  function setAttr(el, k, v) {
    for (var i = 0; i < el.a.length; i++) if (el.a[i][0] === k) { el.a[i][1] = esc(v); return; }
    el.a.push([k, esc(v)]);
  }
  function kids(el, name) { return el.c.filter(function (x) { return x.t === 'el' && (!name || x.n === name); }); }
  function kid(el, name) { for (var i = 0; i < el.c.length; i++) if (el.c[i].t === 'el' && el.c[i].n === name) return el.c[i]; return null; }
  function findAll(node, name, out) {
    out = out || [];
    (node.c || []).forEach(function (x) { if (x.t !== 'el') return; if (x.n === name) out.push(x); findAll(x, name, out); });
    return out;
  }
  function clone(nd) {
    if (nd.t !== 'el') { var o = { t: nd.t, v: nd.v }; return o; }
    var c = { t: 'el', n: nd.n, a: nd.a.map(function (p) { return [p[0], p[1]]; }), c: nd.c.map(clone), sc: nd.sc };
    if (nd._scope) c._scope = nd._scope;
    return c;
  }
  function el(name, attrs, children) {
    var a = [];
    Object.keys(attrs || {}).forEach(function (k) { a.push([k, esc(attrs[k])]); });
    return { t: 'el', n: name, a: a, c: children || [], sc: !(children && children.length) };
  }
  // 한 요소 안의 글자(hp:t) 전체
  function textOf(node) {
    var s = '';
    (function w(nd) {
      if (nd.t !== 'el') return;
      if (nd.n === 'hp:t') { nd.c.forEach(function (x) { if (x.t === 'text') s += unesc(x.v); }); return; }
      nd.c.forEach(w);
    })(node);
    return s;
  }

  /* ================= 그림 크기 (PNG·JPEG 머리 읽기) ================= */
  function imageSize(bytes) {
    var b = bytes;
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) {
      return { w: ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0, h: ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0, ext: 'png', mime: 'image/png' };
    }
    if (b[0] === 0xFF && b[1] === 0xD8) {
      var i = 2;
      while (i < b.length) {
        if (b[i] !== 0xFF) { i++; continue; }
        var mk = b[i + 1];
        if (mk >= 0xC0 && mk <= 0xCF && mk !== 0xC4 && mk !== 0xC8 && mk !== 0xCC) {
          return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], ext: 'jpg', mime: 'image/jpeg' };
        }
        i += 2 + ((b[i + 2] << 8) | b[i + 3]);
      }
    }
    return null;
  }

  function u32(v) { v = Math.round(v); return v < 0 ? v + 4294967296 : v; }

  /* ================= 문서 열기 ================= */
  function getZipLib() {
    if (root.JSZip) return root.JSZip;
    throw new Error('JSZip 을 불러오지 못했습니다.');
  }

  function open(data) {
    var JSZip = getZipLib();
    return JSZip.loadAsync(data).then(function (zip) {
      var doc = { zip: zip, files: {}, order: [] };
      zip.forEach(function (path, f) { if (!f.dir) doc.order.push(path); });
      var hpf = zip.file('Contents/content.hpf');
      if (!hpf) throw new Error('HWPX 파일이 아닙니다(Contents/content.hpf 없음).');
      var jobs = doc.order.filter(function (p) { return /\.(xml|hpf)$/i.test(p); }).map(function (p) {
        return zip.file(p).async('string').then(function (s) { doc.files[p] = s; });
      });
      return Promise.all(jobs).then(function () {
        doc.hpf = parseXml(doc.files['Contents/content.hpf']);
        doc.sections = [];
        findAll(doc.hpf, 'opf:item').forEach(function (it) {
          var href = attr(it, 'href') || '';
          if (/^Contents\/section\d+\.xml$/.test(href)) doc.sections.push({ path: href, tree: parseXml(doc.files[href]) });
        });
        doc.bin = {};   // 새로 넣을 그림: 경로 → bytes
        return doc;
      });
    });
  }

  /* ================= 채우기 ================= */
  function fill(doc, def, data) {
    def = def || {}; data = data || {};
    var ctx = {
      def: def, data: data, doc: doc, warnings: [], fitLog: [],
      globalScope: data.vars || {},
      imageIds: {},          // 데이터 그림 id → manifest id
      nextObjId: 0, nextZ: 0, nextBin: 1
    };
    initIds(ctx);
    doc.sections.forEach(function (sec) {
      var secEl = kids(sec.tree).filter(function (x) { return x.n === 'hs:sec'; })[0];
      if (!secEl) return;
      expandBlocks(ctx, secEl);
      markElastic(secEl);
      expandRows(ctx, secEl);
      shrinkSpacers(ctx, secEl);
      replaceTokens(ctx, secEl);
      fitPages(ctx, secEl);
      placeOutOfCell(ctx, secEl);
    });
    if (data.title) setTitle(doc, data.title);
    var leftovers = [];
    doc.sections.forEach(function (sec) {
      var s = textOfAll(sec.tree);
      var m; TOKEN_RE.lastIndex = 0;
      while ((m = TOKEN_RE.exec(s))) if (leftovers.indexOf(m[0]) < 0) leftovers.push(m[0]);
    });
    return { warnings: ctx.warnings, leftovers: leftovers, fit: ctx.fitLog };
  }

  function textOfAll(tree) {
    var s = '';
    (function w(nd) { if (nd.t === 'text') s += unesc(nd.v) + '\n'; else if (nd.c) nd.c.forEach(w); })(tree);
    return s;
  }

  function initIds(ctx) {
    var maxId = 0, maxZ = 0;
    ctx.doc.sections.forEach(function (sec) {
      (function w(nd) {
        if (nd.t !== 'el') return;
        if (nd.n !== 'hp:p') {
          var v = parseInt(attr(nd, 'id'), 10); if (v > maxId && v < 2147483000) maxId = v;
          v = parseInt(attr(nd, 'instid'), 10); if (v > maxId && v < 2147483000) maxId = v;
        }
        var z = parseInt(attr(nd, 'zOrder'), 10); if (z > maxZ) maxZ = z;
        nd.c.forEach(w);
      })(sec.tree);
    });
    ctx.nextObjId = maxId + 1;
    ctx.nextZ = maxZ + 1;
    var maxBin = 0;
    findAll(ctx.doc.hpf, 'opf:item').forEach(function (it) {
      var m = /^BinData\/[A-Za-z]*?(\d+)\./.exec(attr(it, 'href') || '');
      if (m && +m[1] > maxBin) maxBin = +m[1];
    });
    ctx.nextBin = maxBin + 1;
  }
  function newId(ctx) { return String(ctx.nextObjId++); }

  // 복제본 안의 개체 id 를 새로 매긴다 (같은 id 가 두 번 나오지 않게). 필드 시작·끝은 같은 짝으로 맞춘다.
  function renumber(ctx, node) {
    var fieldMap = {};
    (function w(nd) {
      if (nd.t !== 'el') return;
      if (nd.n !== 'hp:p' && nd.n !== 'hp:subList') {
        var id = attr(nd, 'id');
        if (id && /^\d+$/.test(id) && id !== '0') {
          var nid = newId(ctx);
          if (nd.n === 'hp:fieldBegin') fieldMap[id] = nid;
          setAttr(nd, 'id', nid);
        }
        if (attr(nd, 'instid')) setAttr(nd, 'instid', newId(ctx));
        if (attr(nd, 'zOrder') !== null && nd.n !== 'hp:p') setAttr(nd, 'zOrder', String(ctx.nextZ++));
      }
      nd.c.forEach(w);
    })(node);
    (function w2(nd) {
      if (nd.t !== 'el') return;
      if (nd.n === 'hp:fieldEnd') { var b = attr(nd, 'beginIDRef'); if (b && fieldMap[b]) setAttr(nd, 'beginIDRef', fieldMap[b]); }
      nd.c.forEach(w2);
    })(node);
  }

  /* ---- 반복 블록 (구역 바로 아래 문단만) ---- */
  function markerOf(p) {
    var t = textOf(p).replace(/^\s+|\s+$/g, '');
    var m = /^\{\{([#\/])블록:([^{}]+)\}\}$/.exec(t);
    return m ? { kind: m[1], name: m[2] } : null;
  }
  function takeSecRun(p) {
    // 표시 문단의 구역 속성(secPr)·단 정의(colPr) 실행 단위를 떼어 돌려준다
    var out = [];
    p.c = p.c.filter(function (x) {
      if (x.t === 'el' && x.n === 'hp:run' && (kid(x, 'hp:secPr') || hasColPr(x))) {
        x.c = x.c.filter(function (y) { return !(y.t === 'el' && y.n === 'hp:t'); });
        out.push(x); return false;
      }
      return true;
    });
    return out;
  }
  function hasColPr(run) { return run.c.some(function (y) { return y.t === 'el' && y.n === 'hp:ctrl' && kid(y, 'hp:colPr'); }); }

  function expandBlocks(ctx, secEl) {
    var src = secEl.c, out = [], carry = [];
    var i = 0;
    function pushPara(p) {
      if (carry.length && p.t === 'el' && p.n === 'hp:p') { p.c = carry.concat(p.c); carry = []; }
      out.push(p);
    }
    while (i < src.length) {
      var nd = src[i];
      var mk = (nd.t === 'el' && nd.n === 'hp:p') ? markerOf(nd) : null;
      if (!mk) { pushPara(nd); i++; continue; }
      if (mk.kind === '/') { ctx.warnings.push('블록 끝 표시만 있습니다: ' + mk.name); carry = carry.concat(takeSecRun(nd)); i++; continue; }
      // 끝 표시 찾기
      var j = i + 1;
      while (j < src.length && !(src[j].t === 'el' && src[j].n === 'hp:p' && (function (m) { return m && m.kind === '/' && m.name === mk.name; })(markerOf(src[j])))) j++;
      if (j >= src.length) throw new Error('블록 끝 표시가 없습니다: {{/블록:' + mk.name + '}}');
      carry = carry.concat(takeSecRun(nd)).concat(takeSecRun(src[j]));
      var body = src.slice(i + 1, j);
      var items = (ctx.data.blocks && ctx.data.blocks[mk.name]) || [];
      items.forEach(function (item, k) {
        var paras = body.map(clone);
        if (k > 0) {
          paras.forEach(function (p) { renumber(ctx, p); });
          var first = paras.filter(function (p) { return p.t === 'el' && p.n === 'hp:p'; })[0];
          if (first) { setAttr(first, 'pageBreak', '1'); dropLineseg(first); }
        }
        paras.forEach(function (p) { if (p.t === 'el') p._scope = item; pushPara(p); });
      });
      i = j + 1;
    }
    if (carry.length) {
      // 블록 뒤에 문단이 없으면 빈 문단에 실어 둔다
      out.push({ t: 'el', n: 'hp:p', a: [['id', '0'], ['paraPrIDRef', '0'], ['styleIDRef', '0'], ['pageBreak', '0'], ['columnBreak', '0'], ['merged', '0']], c: carry, sc: false });
    }
    secEl.c = out;
    // 첫 문단의 쪽 나누기는 의미가 없으므로 끈다(블록이 0개여서 뒤 문단이 첫 문단이 된 경우)
    var firstP = out.filter(function (x) { return x.t === 'el' && x.n === 'hp:p'; })[0];
    if (firstP && attr(firstP, 'pageBreak') === '1') setAttr(firstP, 'pageBreak', '0');
  }

  /* ---- 반복 표 행 ---- */
  // 행 자신의 글자(칸 안에 든 다른 표의 글자는 뺌 — 표 안 표의 반복 행 표시를 바깥 행이 가져가지 않게)
  function ownText(tr) {
    var s = '';
    (function w(nd) { if (nd.t === 'text') { s += unesc(nd.v); return; } if (!nd.c || nd.n === 'hp:tbl') return; nd.c.forEach(w); })({ t: 'el', c: tr.c });
    return s;
  }
  function rowMarker(tr) {
    var m = /\{\{#행:([^{}]+)\}\}/.exec(ownText(tr));
    return m ? m[1] : null;
  }
  function cellAddr(tc) { return kid(tc, 'hp:cellAddr'); }
  function cellSpan(tc) { return kid(tc, 'hp:cellSpan'); }
  function cellSz(tc) { return kid(tc, 'hp:cellSz'); }

  function expandRows(ctx, secEl) {
    // 바깥 문단의 범위(scope)를 표까지 내려보내며 처리
    (function w(nd, scope) {
      if (nd.t !== 'el') return;
      if (nd._scope) scope = nd._scope;
      if (nd.n === 'hp:tbl') expandTable(ctx, nd, scope);
      nd.c.forEach(function (x) { w(x, scope); });
    })(secEl, null);
  }

  function expandTable(ctx, tbl, scope) {
    var trs = kids(tbl, 'hp:tr');
    // {{#끝행}}: 테두리 견본 행을 떼어 둔다
    var lastBf = null;
    for (var li = 0; li < trs.length; li++) {
      if (ownText(trs[li]).indexOf('{{#끝행}}') < 0) continue;
      var lt = trs[li], lh = 0;
      lastBf = {};
      kids(lt, 'hp:tc').forEach(function (tc) {
        lastBf[attr(cellAddr(tc), 'colAddr')] = attr(tc, 'borderFillIDRef');
        if (attr(cellSpan(tc), 'rowSpan') === '1') lh = Math.max(lh, +attr(cellSz(tc), 'height'));
      });
      var lrow = +attr(cellAddr(kids(lt, 'hp:tc')[0]), 'rowAddr');
      for (var lj = li + 1; lj < trs.length; lj++) {
        kids(trs[lj], 'hp:tc').forEach(function (tc) { var ca = cellAddr(tc); setAttr(ca, 'rowAddr', String(+attr(ca, 'rowAddr') - 1)); });
      }
      tbl.c = tbl.c.filter(function (x) { return x !== lt; });
      setAttr(tbl, 'rowCnt', String(+attr(tbl, 'rowCnt') - 1));
      var lsz = kid(tbl, 'hp:sz');
      if (lsz) setAttr(lsz, 'height', String(Math.max(0, +attr(lsz, 'height') - lh)));
      tbl._dirty = true;
      trs = kids(tbl, 'hp:tr');
      break;
    }
    for (var ri = 0; ri < trs.length; ri++) {
      var name = rowMarker(trs[ri]);
      if (!name) continue;
      var items = (scope && scope.__rows && scope.__rows[name]) || (ctx.data.rows && ctx.data.rows[name]) || [];
      var rdef = (ctx.def.rows && ctx.def.rows[name]) || {};
      var tpl = trs[ri];
      var baseRow = +attr(cellAddr(kids(tpl, 'hp:tc')[0]), 'rowAddr');
      var rowH = 0;
      kids(tpl, 'hp:tc').forEach(function (tc) { if (attr(cellSpan(tc), 'rowSpan') === '1') rowH = Math.max(rowH, +attr(cellSz(tc), 'height')); });
      // squeeze:{cap, minH, picPad}: cap 행(빈 줄을 다 줄여야 담기는 행 수, 없으면 fit)을 넘으면 반복 행(+ 같은 높이의 위쪽 고정 행)의
      // 높이를 함께 줄여 cap 행 높이 안에 넣는다(minH 아래로는 안 줄임).
      // 그 행들의 그림은 (행 높이 − picPad) 를 넘지 않게 — 도장이 칸 밖으로 나가지 않게
      var newH = rowH, picMax = null;
      var cap = rdef.squeeze && (rdef.squeeze.cap || rdef.fit);
      if (cap && items.length > cap) {
        newH = Math.max(rdef.squeeze.minH || 0, Math.floor(cap * rowH / items.length));
        if (newH < rowH) {
          picMax = rdef.squeeze.picPad !== undefined ? newH - rdef.squeeze.picPad : null;
          ctx.warnings.push((rdef.label || name) + ': 줄이 많아 줄 높이를 ' + (Math.round(newH / 28.346) / 10) + 'mm 로 줄였어요' +
            (picMax ? '(도장 최대 ' + (Math.round(picMax / 28.346) / 10) + 'mm)' : '') + '.');
          for (var ui = 1; ui < ri; ui++) {
            var same = kids(trs[ui], 'hp:tc').every(function (tc) { return +attr(cellSz(tc), 'height') === rowH * (+attr(cellSpan(tc), 'rowSpan') || 1); });
            if (!same) continue;
            kids(trs[ui], 'hp:tc').forEach(function (tc) { setAttr(cellSz(tc), 'height', String(newH * (+attr(cellSpan(tc), 'rowSpan') || 1))); });
            trs[ui]._scope = { __picMax: picMax };
            var tsz = kid(tbl, 'hp:sz');
            if (tsz) setAttr(tsz, 'height', String(Math.max(0, +attr(tsz, 'height') - (rowH - newH))));
          }
        } else newH = rowH;
      }
      var clones = items.map(function (item, k) {
        var tr = clone(tpl);
        tr._scope = picMax ? Object.assign({}, item, { __picMax: picMax }) : item;
        kids(tr, 'hp:tc').forEach(function (tc) {
          setAttr(cellAddr(tc), 'rowAddr', String(baseRow + k));
          if (newH !== rowH) setAttr(cellSz(tc), 'height', String(newH * (+attr(cellSpan(tc), 'rowSpan') || 1)));
        });
        return tr;
      });
      // 같은 값이 이어지면 병합 (열마다 따로)
      var merges = rdef.merge || ((rdef.mergeCol !== undefined && rdef.mergeBy) ? [{ col: rdef.mergeCol, by: rdef.mergeBy }] : []);
      merges.forEach(function (m) {
        var k0 = 0;
        while (k0 < clones.length) {
          var v = items[k0][m.by], k1 = k0 + 1;
          while (k1 < clones.length && v && items[k1][m.by] === v) k1++;
          if (k1 - k0 > 1) {
            var head = cellAtCol(clones[k0], m.col);
            if (head) {
              setAttr(cellSpan(head), 'rowSpan', String(k1 - k0));
              setAttr(cellSz(head), 'height', String(+attr(cellSz(head), 'height') * (k1 - k0)));
              for (var kk = k0 + 1; kk < k1; kk++) {
                var c2 = cellAtCol(clones[kk], m.col);
                clones[kk].c = clones[kk].c.filter(function (x) { return x !== c2; });
              }
            }
          }
          k0 = k1;
        }
      });
      var delta = clones.length - 1;
      // 아래 행 번호 밀기
      for (var rj = ri + 1; rj < trs.length; rj++) {
        kids(trs[rj], 'hp:tc').forEach(function (tc) { var ca = cellAddr(tc); setAttr(ca, 'rowAddr', String(+attr(ca, 'rowAddr') + delta)); });
      }
      var pos = tbl.c.indexOf(tpl);
      Array.prototype.splice.apply(tbl.c, [pos, 1].concat(clones));
      setAttr(tbl, 'rowCnt', String(+attr(tbl, 'rowCnt') + delta));
      var sz = kid(tbl, 'hp:sz');
      if (sz) setAttr(sz, 'height', String(Math.max(0, +attr(sz, 'height') + clones.length * newH - rowH)));
      tbl._dirty = true;
      if (rdef.fit && clones.length * newH > rdef.fit * rowH) tbl._extra = (tbl._extra || 0) + clones.length * newH - rdef.fit * rowH;
      if (rdef.fit) tbl._delta = (tbl._delta || 0) + clones.length * newH - rdef.fit * rowH;   // 줄면 음수(여백 문단이 받음)
      if (rdef.spacerAfter) tbl._spacerAfter = rdef.spacerAfter;
      // 쪽 맞추기가 더 줄일 수 있는 반복 행(squeeze 정의가 있고 도장이 없는 표 — 도장 크기를 다시 맞추지 않게)
      if (rdef.squeeze && rdef.squeeze.picPad === undefined && clones.length) {
        // 위쪽 고정 행 중 반복 행과 같은 높이인 것(사업책임 줄 등)도 함께 — 미리 줄일 때(cap)와 같은 규칙. 머리 행(0)은 제외
        var sqRows = [];
        if (newH === rowH) for (var uj = 1; uj < ri; uj++) {
          if (kids(trs[uj], 'hp:tc').every(function (tc) { return +attr(cellSz(tc), 'height') === rowH * (+attr(cellSpan(tc), 'rowSpan') || 1); })) sqRows.push(trs[uj]);
        }
        (tbl._sq = tbl._sq || []).push({ rows: sqRows.concat(clones), h: newH, minH: rdef.squeeze.fitMinH || rdef.squeeze.minH || 0, label: rdef.label || name });
      }
      // cap(빈 줄을 다 줄이면 담기는 높이, 한글로 잰 값) 안이면 「넘어갈 수 있어요」 경고를 내지 않는다(빈 줄 높이 추정이 실제보다 작음)
      if (cap) tbl._capOk = (tbl._capOk !== false) && clones.length * newH <= cap * rowH + Math.round(rowH / 2);
      trs = kids(tbl, 'hp:tr');
      ri += delta;
    }
    // 맨 아래에 닿는 칸에 끝행 테두리
    if (lastBf) {
      var bottom = -1, cells = [];
      kids(tbl, 'hp:tr').forEach(function (tr) {
        kids(tr, 'hp:tc').forEach(function (tc) {
          var end = +attr(cellAddr(tc), 'rowAddr') + (+attr(cellSpan(tc), 'rowSpan') || 1) - 1;
          cells.push([tc, end]);
          if (end > bottom) bottom = end;
        });
      });
      cells.forEach(function (ce) {
        var bf = lastBf[attr(cellAddr(ce[0]), 'colAddr')];
        if (ce[1] === bottom && bf) setAttr(ce[0], 'borderFillIDRef', bf);
      });
    }
  }
  // 표가 서식 설계(fit 행)보다 길어지면, 그 표가 든 문단부터 다음 쪽 나누기 전까지의 빈 문단을 늘어난 높이만큼 지운다
  // (원본 서식 쪽이 거의 꽉 차 있어 서명란이 다음 쪽으로 넘어가지 않게). 빈 문단이 모자라면 넘어간다.
  var DEFAULT_LINE_H = 2340;
  function isEmptyPara(p) {
    if (p._elastic) return false;          // 여백 문단은 지우지 않고 높이만 바꾼다(fitPages)
    if (attr(p, 'pageBreak') === '1') return false;
    if (/\S/.test(textOf(p))) return false;
    var hasObj = false;
    (function w(nd) { if (nd.t !== 'el' || hasObj) return; if (/^hp:(tbl|pic|ctrl|secPr|rect|container|equation|ole)$/.test(nd.n)) { hasObj = true; return; } nd.c.forEach(w); })(p);
    return !hasObj;
  }
  // {{#여백}} 만 든 본문 문단 표시(블록 복제 뒤 — 복제본마다)
  function markElastic(secEl) {
    secEl.c.forEach(function (p) { if (p.t === 'el' && p.n === 'hp:p' && textOf(p).trim() === '{{#여백}}') p._elastic = true; });
  }
  function lineHeight(p) {
    var la = kid(p, 'hp:linesegarray'), ls = la && kid(la, 'hp:lineseg');
    if (!ls) return DEFAULT_LINE_H;
    return (+attr(ls, 'vertsize') || 0) + (+attr(ls, 'spacing') || 0) || DEFAULT_LINE_H;
  }
  function shrinkSpacers(ctx, secEl) {
    var paras = secEl.c;
    var drop = [];
    for (var i = 0; i < paras.length; i++) {
      var p = paras[i];
      if (p.t !== 'el' || p.n !== 'hp:p') continue;
      var extra = 0, capOk = false, after = null, tbls = findAll(p, 'hp:tbl');
      tbls.forEach(function (t) { extra += t._extra || 0; if (t._capOk) capOk = true; if (t._spacerAfter) after = t._spacerAfter; });
      if (extra <= 0) continue;
      // 이 표가 든 쪽에 여백 문단이 있으면 빈 줄을 미리 지우지 않는다(쪽 맞추기가 여백부터 줄인다)
      var el = false;
      for (var k = i + 1; k < paras.length; k++) { if (paras[k].t !== 'el' || paras[k].n !== 'hp:p') continue; if (attr(paras[k], 'pageBreak') === '1') break; if (paras[k]._elastic) { el = true; break; } }
      if (el) continue;
      var got = 0;
      for (var j = i + 1; j < paras.length && extra > 0; j++) {
        var q = paras[j];
        if (q.t !== 'el' || q.n !== 'hp:p') continue;
        if (attr(q, 'pageBreak') === '1') break;
        // spacerAfter: 이 글자가 든 문단을 지난 뒤의 빈 줄만 줄인다(그 위 간격은 그대로)
        if (after) { if (textOf(q).indexOf(after) >= 0) after = null; continue; }
        if (drop.indexOf(q) < 0 && isEmptyPara(q)) { drop.push(q); extra -= lineHeight(q); got += lineHeight(q); }
      }
      p._dropped = (p._dropped || 0) + got;          // 쪽 맞추기(fitPages)가 이미 줄인 높이를 안다
      // 쪽 맞추기 정의가 있으면 남은 높이는 그쪽이 다른 빈 줄·장평으로 처리하고 경고도 거기서 낸다
      if (extra > 0 && !capOk && !ctx.def.pageFit) ctx.warnings.push('표가 길어 일부 쪽이 다음 쪽으로 넘어갈 수 있어요. 한글에서 확인하세요.');
    }
    if (drop.length) secEl.c = paras.filter(function (x) { return drop.indexOf(x) < 0; });
  }

  /* ---- 쪽 맞추기 (def.pageFit) ----
   * 값이 길어져(용역명 등) 글 줄이 늘어나면 그 쪽이 넘친다. 한글처럼 줄 나눔을 계산해 늘어난 줄 수를 예측하고,
   *   ① 그 쪽의 빈 줄(빈 문단)을 늘어난 높이만큼 지우고(빈 줄 묶음이 큰 곳부터 고르게, 묶음마다 1줄은 남긴 뒤 마지막에 그것도)
   *   ② 그래도 넘치면 늘어난 문단의 장평을 단계적으로 줄이고(pageFit.ratios, 하한까지)
   *   ③ 그래도 넘치면 경고. 쪽 끝의 빈 줄은 늘 지운다(다음 쪽으로 밀려 빈 쪽이 생기지 않게).
   * def.pageFit = { ref:{토큰: 기준값}, shrink:[장평을 줄일 토큰], ratios:[95,90,85], margin, pages:[{label, match:[글자…], slack}] }
   *   본문 문단만 잰다(표 칸 안 글은 칸 높이 여유가 있어 제외). 장평은 shrink 토큰이 든, 줄이 늘어난 문단에만.
   *   ref   = 쪽 여유(slack)를 잴 때 넣은 값. 문단마다 「지금 값」과 「기준값」의 줄 수 차이 × 줄 높이 = 늘어난 높이.
   *   slack = 기준값으로 만든 그 쪽을 한글로 열었을 때 맨 아래 줄 아래에 남는 높이(HWPUNIT). 반복 표는 fit 행 수 기준.
   * 글자 폭: 한글에서 잰 값(FONT_METRICS). 모르는 글꼴은 한글 1글자 = 글자 크기, 영문 = 0.6 로 넉넉히 잡는다.
   */
  // 글꼴별 폭(1/1000 글자 크기): a = U+0021~U+007E, nl = 한글·기호, sp = 빈칸. 2026-11-11 이 PC 한글에서 줄 나눔으로 확인
  var FONT_METRICS = {
    'HY그래픽': { sp: 500, nl: 1000, a: [500, 458, 583, 666, 958, 875, 333, 375, 375, 583, 583, 250, 583, 250, 458, 583, 583, 583, 583, 583, 583, 583, 583, 583, 583, 375, 375, 583, 583, 583, 541, 1000, 708, 666, 708, 708, 583, 541, 750, 666, 291, 333, 666, 541, 875, 708, 791, 666, 791, 666, 666, 666, 708, 625, 916, 625, 625, 583, 375, 458, 375, 458, 500, 250, 541, 583, 541, 583, 583, 375, 541, 541, 291, 291, 541, 291, 833, 541, 583, 583, 583, 375, 500, 375, 583, 500, 750, 500, 458, 458, 416, 291, 416, 583] },
    '한컴 고딕': { sp: 500, nl: 932, a: [446, 297, 583, 583, 892, 892, 297, 446, 446, 446, 583, 297, 583, 297, 446, 583, 583, 583, 583, 583, 583, 583, 583, 583, 583, 297, 297, 446, 583, 446, 669, 1052, 644, 627, 639, 721, 596, 554, 710, 718, 247, 410, 626, 529, 884, 710, 752, 586, 752, 610, 592, 621, 696, 635, 961, 617, 611, 594, 446, 961, 446, 434, 446, 297, 560, 588, 490, 588, 559, 340, 588, 592, 244, 301, 530, 244, 892, 592, 577, 588, 588, 383, 475, 357, 592, 530, 788, 528, 530, 473, 446, 446, 446, 669] }
  };
  var LINE_TOL = 300;      // 지금 값의 줄 폭을 이만큼 좁게 잡는다(약 1mm — 늘어난 줄 수가 한글보다 적게 나오지 않게). 기준값은 그대로 센다
  function headerInfo(ctx) {
    if (ctx.hdr) return ctx.hdr;
    var h = ctx.doc.files['Contents/header.xml'] || '', faces = {}, cp = {}, pp = {};
    h.replace(/<hh:fontface lang="(\w+)"[^>]*>([\s\S]*?)<\/hh:fontface>/g, function (a, lang, body) {
      faces[lang] = {}; body.replace(/<hh:font id="(\d+)" face="([^"]+)"/g, function (b, id, f) { faces[lang][id] = f; return b; }); return a;
    });
    h.replace(/<hh:charPr id="(\d+)" height="(\d+)"[\s\S]*?<\/hh:charPr>/g, function (a, id, ht) {
      function g(tag) { var m = new RegExp('<hh:' + tag + ' ([^>]*)/>').exec(a), o = {}; if (m) m[1].replace(/(\w+)="(-?\d+)"/g, function (x, k, v) { o[k] = +v; return x; }); return o; }
      cp[id] = { h: +ht, font: g('fontRef'), ratio: g('ratio'), sp: g('spacing'), rel: g('relSz') }; return a;
    });
    h.replace(/<hh:paraPr id="(\d+)"[\s\S]*?<\/hh:paraPr>/g, function (a, id) {
      var c = /<hp:case[\s\S]*?<\/hp:case>/.exec(a), s = c ? c[0] : a;     // HwpUnitChar 값(한글이 쓰는 값)
      function v(k) { var m = new RegExp('<hc:' + k + ' value="(-?\\d+)"').exec(s); return m ? +m[1] : 0; }
      var ls = /<hh:lineSpacing type="(\w+)" value="(\d+)"/.exec(s);
      // 한글 줄 나눔: breakNonLatinWord="KEEP_WORD" 인 문단이 실제로는 한글을 글자 단위로 끊는다(2026-11-11 한글로 확인)
      pp[id] = { intent: v('intent'), left: v('left'), right: v('right'), lsType: ls ? ls[1] : 'PERCENT', ls: ls ? +ls[2] : 160,
        charBreak: /breakNonLatinWord="KEEP_WORD"/.test(a) }; return a;
    });
    var pg = null;
    ctx.doc.sections.forEach(function (sec) { if (!pg) pg = findAll(sec.tree, 'hp:pagePr')[0]; });
    var mg = pg && kid(pg, 'hp:margin');
    var colW = pg && mg ? (+attr(pg, 'width') - (+attr(mg, 'left') || 0) - (+attr(mg, 'right') || 0) - (+attr(mg, 'gutter') || 0)) : 0;
    ctx.hdr = { faces: faces, cp: cp, pp: pp, colW: colW, extraCp: {} };
    return ctx.hdr;
  }
  function charLang(ch) {
    var c = ch.charCodeAt(0);
    if (c < 0x80) return 'LATIN';
    if ((c >= 0xAC00 && c <= 0xD7A3) || (c >= 0x3130 && c <= 0x318F) || (c >= 0x1100 && c <= 0x11FF)) return 'HANGUL';
    if (c >= 0x4E00 && c <= 0x9FFF) return 'HANJA';
    return 'SYMBOL';
  }
  var LANG_KEY = { LATIN: 'latin', HANGUL: 'hangul', HANJA: 'hanja', SYMBOL: 'symbol' };
  function charWidth(H, ch, cp, ratio) {
    var L = charLang(ch), k = LANG_KEY[L], face = (H.faces[L] || {})[cp.font[k]], fm = FONT_METRICS[face], a;
    if (ch === ' ') a = fm ? fm.sp : 500;
    else if (L === 'LATIN') a = fm ? (fm.a[ch.charCodeAt(0) - 0x21] || 600) : 600;
    else a = fm ? fm.nl : 1000;
    var size = cp.h * (cp.rel[k] || 100) / 100;
    return size * a / 1000 * (ratio || cp.ratio[k] || 100) / 100 + size * (cp.sp[k] || 0) / 100;
  }
  // runs = [{cp:글자모양 id, s:글자}] → 줄 수
  function countLines(ctx, runs, ppId, W, ratio, exact) {
    var H = headerInfo(ctx), pp = H.pp[ppId] || { intent: 0, left: 0, right: 0, charBreak: true };
    var chars = [];
    runs.forEach(function (r) {
      var cp = H.cp[r.cp]; if (!cp) return;
      for (var i = 0; i < r.s.length; i++) {
        var ch = r.s.charAt(i);
        if (ch === '\n') { chars.push({ ch: ch, br: true }); continue; }
        chars.push({ ch: ch, L: charLang(ch), w: ch === '\t' ? 4000 : charWidth(H, ch, cp, ratio) });
      }
    });
    function canBreak(j) {
      var a = chars[j - 1], b = chars[j];
      if (a.ch === ' ' || a.ch === '\t') return true;
      if (b.ch === ' ') return false;
      var la = a.L === 'LATIN', lb = b.L === 'LATIN';
      if (la && lb) return false;                 // 영문 낱말 안
      return pp.charBreak;                        // 한글·기호 사이, 영문↔한글 경계
    }
    var tol = exact ? 0 : LINE_TOL;
    var first = W - pp.left - pp.right - (pp.intent > 0 ? pp.intent : 0) - tol, rest = W - pp.left - pp.right - tol;
    var n = 1, s0 = 0, x = 0, lim = first, i = 0;
    while (i < chars.length) {
      var c = chars[i];
      if (c.br) { n++; s0 = i + 1; x = 0; lim = rest; i++; continue; }
      if (x + c.w > lim && c.ch !== ' ') {
        var b = i;
        while (b > s0 && !canBreak(b)) b--;
        if (b <= s0) b = i;
        n++; s0 = b; i = b; x = 0; lim = rest;
        continue;
      }
      x += c.w; i++;
    }
    return n;
  }
  function runsWidth(ctx, runs) {
    var H = headerInfo(ctx), w = 0;
    runs.forEach(function (r) { var cp = H.cp[r.cp]; if (cp) for (var i = 0; i < r.s.length; i++) w += charWidth(H, r.s.charAt(i), cp); });
    return w;
  }
  function maxCharH(ctx, runs) {
    var H = headerInfo(ctx), h = 0;
    runs.forEach(function (r) { var cp = H.cp[r.cp]; if (cp && cp.h > h) h = cp.h; });
    return h || 1000;
  }
  function lineAdvance(ctx, runs, ppId) {
    var H = headerInfo(ctx), pp = H.pp[ppId] || {}, h = 0;
    runs.forEach(function (r) { var cp = H.cp[r.cp]; if (cp && cp.h > h) h = cp.h; });
    if (!h) h = 1000;
    if (pp.lsType === 'FIXED') return pp.ls;
    if (pp.lsType === 'PERCENT') return Math.ceil(h * pp.ls / 100) + 2;
    return Math.ceil(h * 1.6) + (pp.ls || 0);
  }
  // 한 글자(hp:t)의 글자: 탭·줄 바꿈 등 안쪽 요소도 글자로
  function tText(t) {
    var s = '';
    t.c.forEach(function (x) {
      if (x.t === 'text') s += unesc(x.v);
      else if (x.t === 'el') s += x.n === 'hp:tab' ? '\t' : x.n === 'hp:lineBreak' ? '\n' : (x.n === 'hp:nbSpace' || x.n === 'hp:fwSpace') ? ' ' : x.n === 'hp:hyphen' ? '-' : '';
    });
    return s;
  }
  // 기준값 글자: 쪽 맞추기 기준값(ref)이 있는 토큰은 기준값, 나머지는 지금 값 그대로
  function refText(ctx, s, scopes) {
    var ref = ctx.def.pageFit.ref;
    return s.replace(TOKEN_RE, function (all, key) {
      if (/^[#\/]/.test(key) || /^(도장|이미지):/.test(key)) return '';
      if (Object.prototype.hasOwnProperty.call(ref, key)) { ctx._fitHit = true; ctx._fitKeys[key] = true; return String(ref[key]); }
      var v = lookup(scopes, key);
      return v === undefined || v === null ? all : String(v);
    });
  }
  // 문단의 줄 수(지금 값 · 기준값)를 계산해 p._fit 에 둔다. tc = 문단이 든 표 칸(없으면 본문)
  function measurePara(ctx, p, tc) {
    var runs = p._fitRuns; delete p._fitRuns;
    if (!runs || !p._fitHit) return;
    var W = headerInfo(ctx).colW;
    if (tc) {
      var cm = kid(tc, 'hp:cellMargin'), cs = cellSz(tc);
      W = (+attr(cs, 'width') || 0) - (cm ? (+attr(cm, 'left') || 0) + (+attr(cm, 'right') || 0) : 1020);
    }
    var ppId = attr(p, 'paraPrIDRef');
    var act = runs.map(function (r) { return { cp: r.cp, s: r.act }; }), ref = runs.map(function (r) { return { cp: r.cp, s: r.ref }; });
    var nRef = countLines(ctx, ref, ppId, W, 0, true), nAct = countLines(ctx, act, ppId, W);
    // 지금 값이 기준값보다 짧으면(글자 폭 합) 줄이 늘지 않은 것으로 본다(여유 1mm 때문에 괜히 늘어난 것으로 세지 않게)
    if (nAct > nRef && runsWidth(ctx, act) <= runsWidth(ctx, ref)) nAct = nRef;
    p._fit = { keys: p._fitKeys, W: W, pp: ppId, act: act, nAct: nAct, nRef: nRef, adv: lineAdvance(ctx, act, ppId), h: maxCharH(ctx, act), cell: !!tc };
  }
  // 글자모양을 장평 r% 로 복사한 새 id (header.xml 에 더함)
  function ratioCharPr(ctx, cpId, r) {
    var H = headerInfo(ctx), key = cpId + '@' + r;
    if (H.extraCp[key]) return H.extraCp[key];
    var hdr = ctx.doc.files['Contents/header.xml'];
    var m = new RegExp('<hh:charPr id="' + cpId + '"[\\s\\S]*?</hh:charPr>').exec(hdr);
    var cnt = /<hh:charProperties itemCnt="(\d+)"/.exec(hdr);
    if (!m || !cnt) return cpId;
    var nid = String(+cnt[1]);
    var x = m[0].replace('id="' + cpId + '"', 'id="' + nid + '"').replace(/<hh:ratio ([^>]*)\/>/, function (a, at) {
      return '<hh:ratio ' + at.replace(/="(\d+)"/g, function (b, v) { return '="' + Math.min(+v, r) + '"'; }) + '/>';
    });
    hdr = hdr.replace('</hh:charProperties>', x + '</hh:charProperties>').replace(/(<hh:charProperties itemCnt=")(\d+)(")/, function (a, b, k, c) { return b + (+k + 1) + c; });
    ctx.doc.files['Contents/header.xml'] = hdr;
    var o = H.cp[cpId], c2 = { h: o.h, font: o.font, rel: o.rel, sp: o.sp, ratio: {} };
    Object.keys(o.ratio).forEach(function (k) { c2.ratio[k] = Math.min(o.ratio[k], r); });
    H.cp[nid] = c2; H.extraCp[key] = nid;
    return nid;
  }
  // 문단 모양을 줄 간격 ls% 로 복사한 새 id (header.xml 에 더함)
  function spacingParaPr(ctx, ppId, ls) {
    var H = headerInfo(ctx), key = 'pp' + ppId + '@' + ls;
    if (H.extraCp[key]) return H.extraCp[key];
    var hdr = ctx.doc.files['Contents/header.xml'];
    var m = new RegExp('<hh:paraPr id="' + ppId + '"[\\s\\S]*?</hh:paraPr>').exec(hdr);
    var cnt = /<hh:paraProperties itemCnt="(\d+)"/.exec(hdr);
    if (!m || !cnt) return ppId;
    var nid = String(+cnt[1]);
    var x = m[0].replace('id="' + ppId + '"', 'id="' + nid + '"').replace(/(<hh:lineSpacing type="PERCENT" value=")\d+(")/g, '$1' + ls + '$2');
    hdr = hdr.replace('</hh:paraProperties>', x + '</hh:paraProperties>').replace(/(<hh:paraProperties itemCnt=")(\d+)(")/, function (a, b, k, c) { return b + (+k + 1) + c; });
    ctx.doc.files['Contents/header.xml'] = hdr;
    var o = H.pp[ppId], p2 = {}; Object.keys(o).forEach(function (k) { p2[k] = o[k]; }); p2.ls = ls;
    H.pp[nid] = p2; H.extraCp[key] = nid;
    return nid;
  }
  // 문단 모양을 줄 간격 「고정 값」 v(HWPUNIT)로 복사한 새 id. hp:case = v, hp:default = 2v(서식 규칙)
  function fixedParaPr(ctx, ppId, v) {
    var H = headerInfo(ctx), key = 'ppF' + ppId + '@' + v;
    if (H.extraCp[key]) return H.extraCp[key];
    var hdr = ctx.doc.files['Contents/header.xml'];
    var m = new RegExp('<hh:paraPr id="' + ppId + '"[\\s\\S]*?</hh:paraPr>').exec(hdr);
    var cnt = /<hh:paraProperties itemCnt="(\d+)"/.exec(hdr);
    if (!m || !cnt) return ppId;
    var nid = String(+cnt[1]), k = 0;
    var x = m[0].replace('id="' + ppId + '"', 'id="' + nid + '"').replace(/<hh:lineSpacing type="\w+" value="\d+"/g, function () {
      return '<hh:lineSpacing type="FIXED" value="' + (k++ === 0 ? v : 2 * v) + '"';
    });
    hdr = hdr.replace('</hh:paraProperties>', x + '</hh:paraProperties>').replace(/(<hh:paraProperties itemCnt=")(\d+)(")/, function (a, b, n, c) { return b + (+n + 1) + c; });
    ctx.doc.files['Contents/header.xml'] = hdr;
    var o = H.pp[ppId] || {}, p2 = {}; Object.keys(o).forEach(function (kk) { p2[kk] = o[kk]; }); p2.lsType = 'FIXED'; p2.ls = v;
    H.pp[nid] = p2; H.extraCp[key] = nid;
    return nid;
  }
  function fitPages(ctx, secEl) {
    var pf = ctx.def.pageFit;
    // 쪽 나누기: 쪽 나누기 문단에서 새 쪽
    var segs = [], cur = null;
    secEl.c.forEach(function (p) {
      if (p.t !== 'el' || p.n !== 'hp:p') return;
      if (!cur || attr(p, 'pageBreak') === '1') { cur = []; segs.push(cur); }
      cur.push(p);
    });
    var drop = [];
    segs.forEach(function (seg) {
      // 쪽 끝 빈 줄: 다음 쪽으로 밀려 빈 쪽을 만들 수 있으므로 지운다(맨 앞 문단은 남김)
      for (var e = seg.length - 1; e > 0 && isEmptyPara(seg[e]); e--) drop.push(seg[e]);
      seg = seg.filter(function (q) { return drop.indexOf(q) < 0; });
      if (!pf || !pf.pages) return;
      var txt = '';
      seg.forEach(function (q) { txt += textOf(q) + '\n'; });
      var pd = null;
      for (var k = 0; k < pf.pages.length && !pd; k++) {
        var c = pf.pages[k];
        if ((c.match || []).every(function (m) { return txt.indexOf(m) >= 0; })) pd = c;
      }
      if (!pd) return;
      // 늘어난 높이: 글 줄(지금 − 기준) + 반복 표(fit 넘은 만큼 − 이미 지운 빈 줄)
      var fits = [];
      seg.forEach(function (q) { (function w(nd) { if (nd.t !== 'el') return; if (nd.n === 'hp:p' && nd._fit) fits.push(nd); nd.c.forEach(w); })(q); });
      var shrinkKeys = pf.shrink || [];
      function canShrink(q) { return q._fit.nAct > q._fit.nRef && shrinkKeys.some(function (k) { return q._fit.keys[k]; }); }
      function textExtra(ratio) {
        return fits.reduce(function (s, q) {
          var n = ratio && canShrink(q) ? countLines(ctx, q._fit.act, q._fit.pp, q._fit.W, ratio) : q._fit.nAct;
          return s + (n - q._fit.nRef) * q._fit.adv;
        }, 0);
      }
      var tblExtra = 0, done = 0;
      seg.forEach(function (q) { findAll(q, 'hp:tbl').forEach(function (t) { tblExtra += t._extra || 0; }); done += q._dropped || 0; });
      var tx0 = textExtra(0);
      var elastic = seg.filter(function (q) { return q._elastic; });
      if (elastic.length) {   // 여백 쪽: 표가 줄어든 높이도 센다(빈 줄은 미리 지우지 않았음)
        tblExtra = 0; seg.forEach(function (q) { findAll(q, 'hp:tbl').forEach(function (t) { tblExtra += t._delta || 0; }); });
      }
      var need = tx0 + tblExtra - done - (pd.slack || 0) + (tx0 > 0 ? (pf.margin || 0) : 0);
      var log = { page: pd.label, textLines: fits.reduce(function (s, q) { return s + q._fit.nAct - q._fit.nRef; }, 0), need: need, dropped: 0, ratio: 100 };
      if (elastic.length) {
        // ⓪ 여백: 서식 높이 합 − 넘친 높이(남으면 +)를 여백 문단에 똑같이. 모자라면 0 으로 두고 남은 만큼 아래 단계로
        var H0 = headerInfo(ctx), base = 0;
        elastic.forEach(function (q) { var pp = H0.pp[attr(q, 'paraPrIDRef')]; base += pp && pp.lsType === 'FIXED' ? pp.ls : 0; });
        var room = base - need, each = Math.max(0, Math.floor(room / elastic.length));
        elastic.forEach(function (q) { setAttr(q, 'paraPrIDRef', fixedParaPr(ctx, attr(q, 'paraPrIDRef'), each)); dropLineseg(q); });
        need = room >= 0 ? 0 : -room;
        log.elastic = each;
      }
      if (need > 0) {
        // ① 빈 줄: 연속한 빈 문단 묶음. 1차 = 묶음마다 1줄 남기고 큰 묶음부터(같으면 아래쪽), 2차 = 남은 1줄도 아래쪽부터
        // (여백 문단이 있는 쪽은 ②-1 줄 높이를 먼저 줄이고 빈 줄은 그다음 — 머리 항목·서명란 간격을 지킨다)
        var dropBlanks = function () {
        var groups = [], g = null;
        seg.forEach(function (q, i) { if (i > 0 && isEmptyPara(q)) { if (!g) { g = []; groups.push(g); } g.push(q); } else g = null; });
        var pass = 1;
        while (need > 0) {
          var best = null;
          groups.forEach(function (gr) { if (gr.length > (pass === 1 ? 1 : 0) && (!best || gr.length >= best.length)) best = gr; });
          if (!best) { if (pass === 1) { pass = 2; continue; } break; }
          var q = best.pop(); drop.push(q); need -= lineHeight(q); log.dropped++;
        }
        };
        // ②-1 줄 높이: 이 쪽의 squeeze 표 반복 행을 하한(minH)까지 더 줄인다
        var squeezeRows = function () {
        seg.forEach(function (q) {
          findAll(q, 'hp:tbl').forEach(function (t) {
            (t._sq || []).forEach(function (x) {
              var n = x.rows.length, room = (x.h - x.minH) * n;
              if (need <= 0 || room <= 0) return;
              var h2 = x.h - Math.ceil(Math.min(room, need) / n);
              x.rows.forEach(function (tr) {
                kids(tr, 'hp:tc').forEach(function (tc) { setAttr(cellSz(tc), 'height', String(h2 * (+attr(cellSpan(tc), 'rowSpan') || 1))); });
              });
              var sz = kid(t, 'hp:sz');
              if (sz) setAttr(sz, 'height', String(Math.max(0, +attr(sz, 'height') - (x.h - h2) * n)));
              need -= (x.h - h2) * n; x.h = h2; log.rowH = h2;
              ctx.warnings.push(x.label + ': 내용이 길어 줄 높이를 ' + (Math.round(h2 / 28.346) / 10) + 'mm 로 줄였어요.');
            });
          });
        });
        };
        if (elastic.length) { squeezeRows(); dropBlanks(); } else { dropBlanks(); squeezeRows(); }
        // ②-2 장평: 늘어난 문단만 단계적으로
        if (need > 0) {
          // 넘침이 풀리는 가장 큰 장평, 없으면 줄이 줄어드는 가장 작은 장평(줄이 안 줄면 장평을 바꾸지 않음)
          var base = textExtra(0), ratios = pf.ratios || [], used = 0, usedGain = 0;
          for (var ri = 0; ri < ratios.length; ri++) {
            var gain = base - textExtra(ratios[ri]);
            if (gain > 0) { used = ratios[ri]; usedGain = gain; }
            if (gain >= need) break;
          }
          if (used) {
            need -= usedGain;
            log.ratio = used;
            fits.forEach(function (q) {
              if (!canShrink(q)) return;
              kids(q, 'hp:run').forEach(function (run) { var cp = attr(run, 'charPrIDRef'); if (cp !== null) setAttr(run, 'charPrIDRef', ratioCharPr(ctx, cp, used)); });
              dropLineseg(q);
            });
            ctx.warnings.push(pd.label + ': 내용이 길어 ' + shrinkKeys.join('·') + ' 글자 폭(장평)을 ' + used + '% 로 줄였어요.');
          }
        }
        // ②-3 줄 간격: 그래도 넘치면 접힌 문단(장평을 줄인 문단과 같은 것)의 줄 간격을 낮춘다(하한 minLineSpacing %)
        //       — 두 줄이 된 300% 문단을 150% 로 하면 문단 높이가 원래 한 줄과 같다
        if (need > 0 && pf.minLineSpacing) {
          fits.forEach(function (q) {
            if (need <= 0 || !canShrink(q)) return;
            var H = headerInfo(ctx), pp = H.pp[q._fit.pp], f = q._fit;
            if (!pp || pp.lsType !== 'PERCENT' || pp.ls <= pf.minLineSpacing) return;
            var n = countLines(ctx, f.act, f.pp, f.W, used || 0);
            var ls2 = Math.max(pf.minLineSpacing, pp.ls - Math.ceil(need * 100 / (n * f.h)));
            var adv2 = Math.ceil(f.h * ls2 / 100) + 2;
            setAttr(q, 'paraPrIDRef', spacingParaPr(ctx, f.pp, ls2));
            dropLineseg(q);
            need -= n * (f.adv - adv2); log.lineSpacing = ls2;
            ctx.warnings.push(pd.label + ': 내용이 길어 ' + shrinkKeys.join('·') + ' 줄 간격을 ' + ls2 + '% 로 줄였어요.');
          });
        }
        if (need > 0) ctx.warnings.push(pd.label + ': 내용이 길어 한 쪽을 넘을 수 있어요(약 ' + Math.ceil(need / 283.46) + 'mm). 한글에서 확인하세요.');
      }
      log.left = need;
      ctx.fitLog.push(log);
    });
    if (drop.length) secEl.c = secEl.c.filter(function (x) { return drop.indexOf(x) < 0; });
  }

  function cellAtCol(tr, col) {
    var tcs = kids(tr, 'hp:tc');
    for (var i = 0; i < tcs.length; i++) if (+attr(cellAddr(tcs[i]), 'colAddr') === +col) return tcs[i];
    return null;
  }

  /* ---- 토큰 치환 ---- */
  function lookup(scopes, key) {
    for (var i = scopes.length - 1; i >= 0; i--) {
      var s = scopes[i];
      if (s && Object.prototype.hasOwnProperty.call(s, key)) return s[key];
    }
    return undefined;
  }
  function dropLineseg(p) { p.c = p.c.filter(function (x) { return !(x.t === 'el' && x.n === 'hp:linesegarray'); }); }

  function replaceTokens(ctx, secEl) {
    var scopes = [ctx.globalScope];
    var paraStack = [], tcStack = [];
    var pf = ctx.def.pageFit && ctx.def.pageFit.ref;
    function markDirty() { paraStack.forEach(function (p) { p._dirty = true; }); }
    (function w(nd, parent) {
      if (nd.t !== 'el') return;
      var pushedScope = false;
      if (nd._scope) { scopes.push(nd._scope); pushedScope = true; }
      if (nd.n === 'hp:tc') tcStack.push(nd);
      if (nd.n === 'hp:p') {
        paraStack.push(nd);
        // 쪽 맞추기: 바꾸기 전에 문단 글자를 「지금 값」·「기준값」 두 벌로 잡아 둔다
        // 표 칸 안 글은 재지 않는다(칸 높이에 여유가 있어 줄이 늘어도 표가 그만큼 늘지 않음).
        // pageFit.cells 면 칸 안 글도 잰다(준공계처럼 쪽 전체가 표 한 칸인 서식 — 칸 높이가 고정이라 줄이 늘면 쪽이 넘침)
        if (pf && (!tcStack.length || ctx.def.pageFit.cells)) {
          ctx._fitHit = false; ctx._fitKeys = {};
          nd._fitRuns = kids(nd, 'hp:run').map(function (r) {
            var s = kids(r, 'hp:t').map(tText).join('');
            return { cp: attr(r, 'charPrIDRef'), ref: refText(ctx, s, scopes), act: replaceText(ctx, s, scopes, null) };
          });
          nd._fitHit = ctx._fitHit; nd._fitKeys = ctx._fitKeys;
        }
      }
      if (nd._dirty) markDirty();
      if (nd.n === 'hp:run') {
        processRun(ctx, nd, scopes, markDirty);
      } else if (nd.n !== 'hp:t') {
        // 글자가 아닌 곳(필드 매개변수 등)의 토큰도 바꾼다
        nd.c.forEach(function (x) {
          if (x.t === 'text' && x.v.indexOf('{{') >= 0) {
            var nv = esc(replaceText(ctx, unesc(x.v), scopes, null));
            if (nv !== x.v) { x.v = nv; markDirty(); }
          }
        });
      }
      nd.c.forEach(function (x) { w(x, nd); });
      if (nd.n === 'hp:p') {
        paraStack.pop();
        if (pf && (!tcStack.length || ctx.def.pageFit.cells)) measurePara(ctx, nd, tcStack.length ? tcStack[tcStack.length - 1] : null);
        if (nd._dirty) dropLineseg(nd);
      }
      if (nd.n === 'hp:tc') tcStack.pop();
      if (pushedScope) scopes.pop();
    })(secEl, null);
  }

  function processRun(ctx, run, scopes, markDirty) {
    var newKids = [];
    run.c.forEach(function (x) {
      if (!(x.t === 'el' && x.n === 'hp:t')) { newKids.push(x); return; }
      var pics = [];
      var changed = false;
      x.c.forEach(function (tn) {
        if (tn.t !== 'text' || tn.v.indexOf('{{') < 0) return;
        var nv = replaceText(ctx, unesc(tn.v), scopes, pics);
        tn.v = esc(nv); changed = true;
      });
      if (changed) markDirty();
      pics.forEach(function (p) { newKids.push(p); });
      newKids.push(x);
    });
    run.c = newKids;
  }

  function replaceText(ctx, s, scopes, pics) {
    return s.replace(TOKEN_RE, function (all, key) {
      if (/^[#\/]/.test(key)) return '';                         // 행 표시 등
      var m = /^(도장|이미지):(.+)$/.exec(key);
      if (m) {
        var base = m[1] + ':' + m[2].split('@')[0];
        // 자리별 값(도장:회사@공문)이 있으면 그것, 없으면 기본 키(도장:회사)
        var imgId = lookup(scopes, key);
        if (imgId === undefined) imgId = lookup(scopes, base);
        if (!pics) return '';
        if (!imgId) { ctx.warnings.push('그림 없음: ' + base); return ''; }
        var pic = makePic(ctx, key, m[1], imgId, lookup(scopes, '__picMax'));
        if (pic) pics.push(pic);
        return '';
      }
      var v = lookup(scopes, key);
      if (v === undefined || v === null) return all;               // 남은 토큰 → 경고
      return String(v);
    });
  }

  /* ---- 그림 ---- */
  function registerImage(ctx, imgId) {
    if (ctx.imageIds[imgId]) return ctx.imageIds[imgId];
    var img = ctx.data.images && ctx.data.images[imgId];
    if (!img || !img.bytes) { ctx.warnings.push('그림 데이터 없음: ' + imgId); return null; }
    var info = imageSize(img.bytes);
    if (!info) { ctx.warnings.push('PNG·JPG 그림만 넣을 수 있습니다: ' + imgId); return null; }
    var n = ctx.nextBin++;
    var itemId = 'image' + n;
    var href = 'BinData/' + itemId + '.' + info.ext;
    ctx.doc.bin[href] = img.bytes;
    var manifest = findAll(ctx.doc.hpf, 'opf:manifest')[0];
    var items = kids(manifest, 'opf:item');
    var lastImg = null;
    items.forEach(function (it) { if (/^BinData\//.test(attr(it, 'href') || '')) lastImg = it; });
    var neu = el('opf:item', { id: itemId, href: href, 'media-type': info.mime, isEmbeded: '1' });
    var at = lastImg ? manifest.c.indexOf(lastImg) + 1 : 0;
    manifest.c.splice(at, 0, neu);
    ctx.imageIds[imgId] = { id: itemId, w: info.w, h: info.h };
    return ctx.imageIds[imgId];
  }

  function makePic(ctx, token, kind, imgId, picMax) {
    var pdef = (ctx.def.pictures && (ctx.def.pictures[token] || ctx.def.pictures[token.split('@')[0]])) || null;
    if (!pdef) { ctx.warnings.push('그림 자리 정의 없음: ' + token); return null; }
    var reg = registerImage(ctx, imgId);
    if (!reg) return null;
    var ow = reg.w * HWPUNIT_PER_PX, oh = reg.h * HWPUNIT_PER_PX;
    var bw = pdef.boxW || pdef.w, bh = pdef.boxH || pdef.h;
    // 줄인 행(squeeze) 안에 들게: 세로만 줄인다(가로 상자는 그대로 — 둥근 도장은 정사각, 세로로 긴 도장은 비율대로 더 좁게)
    if (picMax && picMax > 0) bh = Math.min(bh, picMax);
    var sc = Math.min(bw / ow, bh / oh);
    var w = Math.round(ow * sc), h = Math.round(oh * sc);
    var inline = kind === '이미지' || pdef.inline;
    // 상자 가운데 맞춤(글 앞 그림만): 상자 기준 위치 + 남는 폭의 절반. 정렬이 CENTER 면 한글이 가운데에 둔다.
    var ha = pdef.horzAlign || 'LEFT', va = pdef.vertAlign || 'TOP';
    var hx = (pdef.horzOffset || 0) + (inline || ha === 'CENTER' ? 0 : Math.round((bw - w) / 2));
    var vy = (pdef.vertOffset || 0) + (inline || va === 'CENTER' ? 0 : Math.round((bh - h) / 2));
    var id = newId(ctx), inst = newId(ctx);
    var f6 = function (v) { return String(Math.round(v * 1e6) / 1e6); };
    var xml =
      '<hp:pic id="' + id + '" zOrder="' + (ctx.nextZ++) + '" numberingType="PICTURE" textWrap="' + (inline ? 'TOP_AND_BOTTOM' : 'IN_FRONT_OF_TEXT') + '" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="' + inst + '" reverse="0">' +
      '<hp:offset x="0" y="0"/><hp:orgSz width="' + ow + '" height="' + oh + '"/><hp:curSz width="' + w + '" height="' + h + '"/>' +
      '<hp:flip horizontal="0" vertical="0"/><hp:rotationInfo angle="0" centerX="' + Math.round(w / 2) + '" centerY="' + Math.round(h / 2) + '" rotateimage="1"/>' +
      '<hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:scaMatrix e1="' + f6(w / ow) + '" e2="0" e3="0" e4="0" e5="' + f6(h / oh) + '" e6="0"/><hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/></hp:renderingInfo>' +
      '<hc:img binaryItemIDRef="' + reg.id + '" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/>' +
      '<hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="' + ow + '" y="0"/><hc:pt2 x="' + ow + '" y="' + oh + '"/><hc:pt3 x="0" y="' + oh + '"/></hp:imgRect>' +
      '<hp:imgClip left="0" right="' + ow + '" top="0" bottom="' + oh + '"/><hp:inMargin left="0" right="0" top="0" bottom="0"/>' +
      '<hp:imgDim dimwidth="' + ow + '" dimheight="' + oh + '"/><hp:effects/>' +
      '<hp:sz width="' + w + '" widthRelTo="ABSOLUTE" height="' + h + '" heightRelTo="ABSOLUTE" protect="0"/>' +
      (inline
        ? '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>'
        : '<hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="' + (pdef.flowWithText === 0 ? 0 : 1) + '" allowOverlap="1" holdAnchorAndSO="0" vertRelTo="' + (pdef.vertRelTo || 'PARA') + '" horzRelTo="' + (pdef.horzRelTo || 'COLUMN') + '" vertAlign="' + va + '" horzAlign="' + ha + '" vertOffset="' + u32(vy) + '" horzOffset="' + u32(hx) + '"/>') +
      '<hp:outMargin left="0" right="0" top="0" bottom="0"/></hp:pic>';
    var node = parseXml(xml).c[0];
    if (pdef.outOfCell && !inline) node._outCell = { pdef: pdef, w: w, h: h };
    return node;
  }

  // 표가 든 문단의 정렬과 글자 폭(쪽 폭 − 쪽 여백 − 문단 여백). 모르면 null
  function tblPara(ctx, secEl, tbl) {
    var p = null;
    (function w(nd) { if (p || nd.t !== 'el') return; if (nd.n === 'hp:p' && kids(nd, 'hp:run').some(function (r) { return r.c.indexOf(tbl) >= 0; })) { p = nd; return; } nd.c.forEach(w); })(secEl);
    var pg = findAll(secEl, 'hp:pagePr')[0], mg = pg && kid(pg, 'hp:margin');
    var hdr = ctx.doc.files['Contents/header.xml'] || '';
    if (!p || !pg || !mg) return null;
    var m = new RegExp('<hh:paraPr id="' + attr(p, 'paraPrIDRef') + '"[\\s\\S]*?</hh:paraPr>').exec(hdr);
    if (!m) return null;
    var al = /<hh:align horizontal="(\w+)"/.exec(m[0]);
    var ml = /<hc:left value="(-?\d+)"/.exec(m[0]), mr = /<hc:right value="(-?\d+)"/.exec(m[0]);
    var width = (+attr(pg, 'width') || 0) - (+attr(mg, 'left') || 0) - (+attr(mg, 'right') || 0) - (+attr(mg, 'gutter') || 0)
      - (ml ? +ml[1] : 0) - (mr ? +mr[1] : 0);
    return { align: al ? al[1] : 'LEFT', width: width };
  }

  // 칸 밖 그림(pictures[토큰].outOfCell): 표 칸 안 그림은 칸보다 크면 행이 같이 커진다. 그래서 표가 든 문단으로 옮기고
  // 그 칸의 가운데(+ vertOffset/horzOffset)에 둔다. zigzag 가 있으면 한 표 안에서 위에서부터 왼쪽·오른쪽 번갈아 그만큼 비킨다
  // (큰 도장이 이웃 줄 도장과 겹치지 않게). 행 높이는 그대로.
  function placeOutOfCell(ctx, secEl) {
    var found = [];
    (function w(nd, stack) {
      if (nd.t !== 'el') return;
      if (nd.n === 'hp:pic' && nd._outCell) {
        var tc = null, tbl = null, tblRun = null, picRun = stack[stack.length - 1];
        for (var i = stack.length - 1; i >= 0; i--) {
          if (!tc && stack[i].n === 'hp:tc') tc = stack[i];
          else if (tc && stack[i].n === 'hp:tbl') { tbl = stack[i]; tblRun = stack[i - 1]; break; }
        }
        if (tbl && tblRun && tblRun.n === 'hp:run') found.push({ pic: nd, tc: tc, tbl: tbl, tblRun: tblRun, picRun: picRun });
        else ctx.warnings.push('칸 밖 그림: 표 칸 안이 아니라 그대로 둠');
        return;
      }
      stack.push(nd);
      nd.c.slice().forEach(function (x) { w(x, stack); });
      stack.pop();
    })(secEl, []);
    var perTbl = [];
    found.forEach(function (f) { if (perTbl.indexOf(f.tbl) < 0) perTbl.push(f.tbl); });
    perTbl.forEach(function (tbl) {
      var rowH = [], colW = [];
      kids(tbl, 'hp:tr').forEach(function (tr) {
        kids(tr, 'hp:tc').forEach(function (tc) {
          var ad = cellAddr(tc), sp = cellSpan(tc), sz = cellSz(tc);
          if (+attr(sp, 'rowSpan') === 1) rowH[+attr(ad, 'rowAddr')] = +attr(sz, 'height');
          if (+attr(sp, 'colSpan') === 1) colW[+attr(ad, 'colAddr')] = +attr(sz, 'width');
        });
      });
      function sum(a, n) { var s = 0; for (var i = 0; i < n; i++) s += a[i] || 0; return s; }
      var om = kid(tbl, 'hp:outMargin');
      var top = om ? +attr(om, 'top') || 0 : 0, left = om ? +attr(om, 'left') || 0 : 0;
      // 글자처럼 놓인 표는 문단 정렬을 따른다: 오른쪽·가운데 정렬 문단이면 남는 폭만큼(가운데는 절반) 표가 오른쪽에 있다
      // (떠 있는 표 = 글자처럼 취급 아님 은 자리가 맞지 않는다 — 그런 표의 칸에는 outOfCell 을 쓰지 말 것)
      var tp = tblPara(ctx, secEl, tbl);
      if (tp) {
        var sz0 = kid(tbl, 'hp:sz');
        var spare = tp.width - (+attr(sz0, 'width') || 0) - left - (om ? +attr(om, 'right') || 0 : 0);
        if (spare > 0) left += tp.align === 'RIGHT' ? spare : tp.align === 'CENTER' ? Math.round(spare / 2) : 0;
      }
      var list = found.filter(function (f) { return f.tbl === tbl; });
      list.sort(function (a, b) { return +attr(cellAddr(a.tc), 'rowAddr') - +attr(cellAddr(b.tc), 'rowAddr'); });
      // zigzag:'auto' — 이 표에서 칸보다 키 큰 도장이 있으면(쪽에 담으려고 행 높이를 줄인 경우) 표 전체를 번갈아 놓는다
      var tight = list.some(function (f) { return f.pic._outCell.h > +attr(cellSz(f.tc), 'height'); });
      list.forEach(function (f, k) {
        var o = f.pic._outCell, d = o.pdef;
        var ad = cellAddr(f.tc), sz = cellSz(f.tc);
        var r = +attr(ad, 'rowAddr'), c = +attr(ad, 'colAddr');
        var zw = d.zigzag === 'auto' ? (tight ? Math.max(0, Math.round((+attr(sz, 'width') - o.w) / 2) - (d.zigzagEdge || 0)) : 0) : (d.zigzag || 0);
        var zig = zw ? (k % 2 ? 1 : -1) * zw : 0;
        var y = top + sum(rowH, r) + Math.round((+attr(sz, 'height') - o.h) / 2) + (d.vertOffset || 0);
        var x = left + sum(colW, c) + Math.round((+attr(sz, 'width') - o.w) / 2) + (d.horzOffset || 0) + zig;
        var pos = kid(f.pic, 'hp:pos');
        setAttr(pos, 'flowWithText', '0'); setAttr(pos, 'vertRelTo', 'PARA'); setAttr(pos, 'horzRelTo', 'PARA');
        setAttr(pos, 'vertAlign', 'TOP'); setAttr(pos, 'horzAlign', 'LEFT');
        setAttr(pos, 'vertOffset', String(u32(y))); setAttr(pos, 'horzOffset', String(u32(x)));
        f.picRun.c = f.picRun.c.filter(function (x2) { return x2 !== f.pic; });
        var at = f.tblRun.c.indexOf(f.tbl);
        f.tblRun.c.splice(at + 1, 0, f.pic);
        delete f.pic._outCell;
      });
    });
  }

  function setTitle(doc, title) {
    var t = findAll(doc.hpf, 'opf:title')[0];
    if (t) t.c = [{ t: 'text', v: esc(title) }];
  }

  // 서식 버전 표시: content.hpf 의 <opf:meta name="kbsys-template">값</opf:meta>. 서류 정의의 templateVersion 과 다르면 화면이 만들기를 막는다.
  // (서식을 한글에서 고쳐 다시 저장하면 이 표시가 없어질 수 있다 → 「예전 버전」으로 보인다. 서식은 만드는 스크립트로 다시 만들 것)
  var VER_META = 'kbsys-template';
  function templateVersion(doc) {
    var m = findAll(doc.hpf, 'opf:meta').filter(function (x) { return attr(x, 'name') === VER_META; })[0];
    var v = m ? m.c.filter(function (x) { return x.t === 'text'; }).map(function (x) { return unesc(x.v); }).join('').trim() : '';
    return v || null;
  }
  function setTemplateVersion(doc, v) {
    var md = findAll(doc.hpf, 'opf:metadata')[0];
    if (!md) throw new Error('content.hpf 에 metadata 가 없습니다.');
    md.c = md.c.filter(function (x) { return !(x.t === 'el' && x.n === 'opf:meta' && attr(x, 'name') === VER_META); });
    md.c.push(el('opf:meta', { name: VER_META, content: 'text' }, [{ t: 'text', v: esc(v) }]));
  }

  /* ================= 저장 ================= */
  function save(doc, opts) {
    var JSZip = getZipLib();
    var out = new JSZip();
    var nodeEnv = typeof Blob === 'undefined' || (opts && opts.type === 'uint8array');
    doc.sections.forEach(function (sec) { doc.files[sec.path] = serialize(sec.tree); });
    doc.files['Contents/content.hpf'] = serialize(doc.hpf);
    var keep = {};
    findAll(doc.hpf, 'opf:item').forEach(function (it) { keep[attr(it, 'href')] = true; });
    var jobs = [];
    // mimetype 은 첫 항목·무압축
    var mt = doc.zip.file('mimetype');
    var order = ['mimetype'].concat(doc.order.filter(function (p) { return p !== 'mimetype'; }));
    return (mt ? mt.async('string') : Promise.resolve('application/hwp+zip')).then(function (mimetype) {
      out.file('mimetype', mimetype, { compression: 'STORE' });
      order.slice(1).forEach(function (p) {
        if (/^BinData\//.test(p) && !keep[p]) return;              // 서식에서 등록 해제된 그림은 버림
        if (doc.files[p] !== undefined) out.file(p, doc.files[p]);
        else jobs.push(doc.zip.file(p).async('uint8array').then(function (b) { return [p, b]; }));
      });
      return Promise.all(jobs);
    }).then(function (bins) {
      bins.forEach(function (pb) { out.file(pb[0], pb[1]); });
      Object.keys(doc.bin).forEach(function (p) { out.file(p, doc.bin[p]); });
      return out.generateAsync({ type: nodeEnv ? 'uint8array' : 'blob', mimeType: 'application/hwp+zip', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    });
  }

  var API = {
    open: open,
    fill: fill,
    save: save,
    imageSize: imageSize,
    templateVersion: templateVersion,
    setTemplateVersion: setTemplateVersion,
    // 서식 만들기 스크립트·검증용
    _xml: { parse: parseXml, serialize: serialize, attr: attr, setAttr: setAttr, kids: kids, kid: kid, findAll: findAll, clone: clone, el: el, textOf: textOf, esc: esc, unesc: unesc }
  };
  root.HwpxEngine = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
