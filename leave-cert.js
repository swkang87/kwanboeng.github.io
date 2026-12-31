/*
 * leave-cert.js — 연차 사용 확인서 PDF (화이트라벨 공용, 회사 고유값 없음) (2026-12-31, v3.5.0)
 *
 * 내용은 전부 DB 함수 leave_cert_issue 가 만들어 준 줄(leave_certs)의 content 를 쓴다 — 화면이 이름·결재 내역을 만들지 않는다.
 * 회사 이름·문구는 config.js COMPANY_KO · LEAVE_CERT, 도장은 doc_company_seals 의 직인(leave_cert_seal_path).
 *   LeaveCert.issue(sb, {kind:'single', leave} | {kind:'year', user, year}) → 발급(번호 받기) + PDF 내려받기
 *   LeaveCert.download(sb, row)   이미 발급한 줄을 같은 번호·같은 내용으로 다시 내려받기
 *   LeaveCert.layout(row, measure, cfg) → 쪽마다 그릴 것 목록(순수 함수, 시험용)
 */
(function (root) {
  'use strict';
  var W = 595.28, H = 841.89, L = 53, R = W - 53, BOTTOM = 790;
  var FOOT = 150;          // 맨 아래 확인 문구·날짜·회사명 자리 높이
  var SEAL_W = 52.7;       // 직인 폭 18.6mm(공문과 같음)
  var GRAY = 0.953;
  var DEF = {
    TITLE: '{종류} 사용 확인서', CLOSING: '위와 같이 {종류}를 사용하였음을 확인합니다.', SENDER: '{회사} 대표이사', NO_LABEL: '발급번호',
    NO_REASON: '기재 없음', NO_RECORD: '전산 결재기록 없음', NO_FIRST: '해당 없음', ADMIN_NAME: '관리자 계정', FINAL_NAME: '', FILE: '{종류}사용확인서_{이름}_{기간}'
  };
  var LIBS = [
    ['PDFLib', 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js', 'sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI'],
    ['fontkit', 'https://cdn.jsdelivr.net/npm/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js', 'sha384-2p6U+1mmqF10USehFeRiyG2ESG9FwIqN+jxULn5w9jjQIihSn9Pt13dVCn/Hawjn'],
    ['SealPrep', 'seal-prep.js?v=2026111301', null]
  ];

  function config() {
    var a = root.APP_CONFIG || {}, c = a.LEAVE_CERT || {}, o = {}, k;
    for (k in DEF) o[k] = c[k] != null ? c[k] : DEF[k];
    o.COMPANY = a.COMPANY_KO || '';
    return o;
  }
  function fill(t, v) { return String(t).replace(/\{([^}]+)\}/g, function (m, k) { return v[k] != null ? v[k] : m; }); }

  /* ── 글자 ── */
  function dots(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? m[1] + '. ' + m[2] + '. ' + m[3] + '.' : '-'; }
  function mdots(iso) { var m = /^\d{4}-(\d{2})-(\d{2})/.exec(iso || ''); return m ? m[1] + '. ' + m[2] + '.' : '-'; }
  function wday(iso) { var p = iso.split('-'); return '(' + '일월화수목금토'.charAt(new Date(+p[0], +p[1] - 1, +p[2]).getDay()) + ')'; }
  function kst(utc) {     // DB 시각(UTC) → 회사 시간대 'YYYY-MM-DD HH:mm' (화면 공통 함수, 없으면 한국시간)
    if (root.Sysbar && root.Sysbar.dtText) return root.Sysbar.dtText(utc);
    var d = new Date(new Date(utc).getTime() + 324e5).toISOString(); return d.slice(0, 10) + ' ' + d.slice(11, 16);
  }
  function num(n) { return String(Number(n)); }
  function person(p) { return [p.name, p.position].filter(Boolean).join(' '); }
  function approver(a, cfg) { return a.role === 'admin' && cfg.ADMIN_NAME ? cfg.ADMIN_NAME : person(a); }
  function finalBy(a, cfg) { return cfg.FINAL_NAME || approver(a, cfg); }
  function timeOf(i) { return i.from && i.to ? i.from + '~' + i.to : ''; }

  /* ── 배치(pt, 위에서부터) ── */
  function layout(row, measure, cfg) {
    var c = row.content, items = c.items, single = row.kind === 'single', type = items[0].type, pages = [], out, y;
    function T(x, base, text, size, bold, cs) { out.push({ k: 'text', x: x, y: base, text: text, size: size, bold: !!bold, cs: cs || 0 }); }
    function mid(cx, base, text, size, bold, cs) { cs = cs || 0; T(cx - (measure(text, size, bold) + cs * (Array.from(text).length - 1)) / 2, base, text, size, bold, cs); }
    function wrap(text, width, size, bold) {
      var lines = [];
      String(text).split(/\r?\n/).forEach(function (para) {
        var cur = '';
        Array.from(para).forEach(function (ch) {
          if (cur && measure(cur + ch, size, bold) > width) {
            var sp = cur.lastIndexOf(' ');
            if (sp > 0 && ch !== ' ') { lines.push(cur.slice(0, sp)); cur = cur.slice(sp + 1) + ch; } else { lines.push(cur); cur = ch === ' ' ? '' : ch; }
          } else cur += ch;
        });
        lines.push(cur);
      });
      return lines;
    }
    var SZ = 10.7, LH = 15.6, PAD = 7.4;
    // cells: [{t, w, h(머리칸), a:'l'|'c'}]  — 폭은 pt
    function prep(cells) {
      var n = 1;
      cells.forEach(function (q) { q.lines = wrap(q.t == null ? '' : q.t, q.w - 14, SZ, q.h); n = Math.max(n, q.lines.length); });
      return { cells: cells, height: n * LH + PAD * 2 };
    }
    function draw(r) {
      var x = L;
      r.cells.forEach(function (q) {
        if (q.h) out.push({ k: 'rect', x: x, y: y, w: q.w, h: r.height, gray: GRAY });
        out.push({ k: 'box', x: x, y: y, w: q.w, h: r.height });
        var top = y + (r.height - q.lines.length * LH) / 2;
        q.lines.forEach(function (s, i) {
          var base = top + i * LH + 11.6;
          if (q.a === 'l') T(x + 9, base, s, SZ, q.h); else mid(x + q.w / 2, base, s, SZ, q.h);
        });
        x += q.w;
      });
      y += r.height;
    }
    function page() { out = []; pages.push(out); y = 60; T(L, y, cfg.NO_LABEL + ' ' + row.cert_no, 10); }
    function head(t) { y += 27; T(L, y, t, 11.5, true); y += 7; }
    function row_(cells) { draw(prep(cells)); }
    function need(h) { if (y + h > BOTTOM) { page(); y += 14; return true; } return false; }

    page();
    y = 112; mid(W / 2, y, fill(cfg.TITLE, { '종류': type }), 24, true, 5.3); y += 15;
    head('1. 사용자');
    var a = 85, h = 58, b = (R - L - a - h * 2) / 3, p = c.person;     // 입사일은 찍지 않는다(2026-12-31 승우 결정)
    row_([{ t: '성명', w: a, h: 1 }, { t: p.name, w: b, a: 'l' }, { t: '소속', w: h, h: 1 }, { t: p.team || '-', w: b, a: 'l' }, { t: '직급', w: h, h: 1 }, { t: p.position || '-', w: b, a: 'l' }]);

    if (single) {
      var it = items[0], full = R - L, tm = timeOf(it);
      var per = dots(it.start) + wday(it.start) + (it.end !== it.start ? ' ~ ' + dots(it.end) + wday(it.end) : '') + (tm ? '  ' + tm : '');
      head('2. 사용 내역');
      row_([{ t: '종류', w: a, h: 1 }, { t: it.type, w: 165, a: 'l' }, { t: '사용 일수', w: a, h: 1 }, { t: num(it.days) + '일', w: full - a * 2 - 165, a: 'l' }]);
      row_([{ t: '사용 기간', w: a, h: 1 }, { t: per, w: full - a, a: 'l' }]);
      row_([{ t: '사유', w: a, h: 1 }, { t: it.reason || cfg.NO_REASON, w: full - a, a: 'l' }]);
      head('3. 결재 내역');
      var k1 = 100, k2 = 182, k3 = full - k1 - k2;
      var line = function (n, who, at) { row_([{ t: n, w: k1 }, { t: who, w: k2 }, { t: at ? dt(at) : '-', w: k3 }]); };
      var dt = function (at) { var s = kst(at); return dots(s) + ' ' + s.slice(11, 16); };
      row_([{ t: '구분', w: k1, h: 1 }, { t: '결재자', w: k2, h: 1 }, { t: '결재 일시', w: k3, h: 1 }]);
      if (!it.first && !it.final) {                          // 결재 기록이 없는 건 — 누가 넣었는지 모르므로 사람 이름을 적지 않는다
        line('전산 등록', '-', it.applied_at);
        row_([{ t: '승인', w: k1 }, { t: cfg.NO_RECORD, w: k2 + k3 }]);
      } else {
        line(it.retro ? '신청(사후)' : '신청', person(p), it.applied_at);
        if (it.first) line('1차 승인', approver(it.first, cfg), it.first.at);     // 1차 승인을 거치지 않은 건(팀장 등)은 줄을 두지 않는다
        if (it.final) line('최종 승인', finalBy(it.final, cfg), it.final.at); else row_([{ t: '최종 승인', w: k1 }, { t: cfg.NO_RECORD, w: k2 + k3 }]);
      }
    } else {
      var hasFirst = items.some(function (i) { return i.first; });         // 한 해 모두 1차 승인이 없으면(팀장 등) 칸을 두지 않는다
      var w = [118, 48, 0, hasFirst ? 82 : 0, hasFirst ? 92 : 118]; w[2] = R - L - w[0] - w[1] - w[3] - w[4];
      var hd = function () { row_(['사용 기간', '일수', '사유', '1차 승인', '최종 승인'].map(function (t, i) { return { t: t, w: w[i], h: 1 }; }).filter(function (q) { return q.w; })); };
      var ap = function (q, who) { var s = kst(q.at); return who(q, cfg) + '\n' + (s.slice(0, 4) === String(row.use_year) ? mdots(s) : dots(s)); };
      head('2. 사용 내역 (' + row.use_year + '. 01. 01. ~ ' + row.use_year + '. 12. 31.)');
      hd();
      items.forEach(function (it) {
        var cross = it.end.slice(0, 4) !== it.start.slice(0, 4);
        var cells = [{ t: mdots(it.start) + (it.end !== it.start ? ' ~ ' + (cross ? dots(it.end) : mdots(it.end)) : '') + (timeOf(it) ? '\n' + timeOf(it) : ''), w: w[0] },
          { t: num(it.days) + '일', w: w[1] }, { t: it.reason || cfg.NO_REASON, w: w[2], a: 'l' }];
        if (!it.first && !it.final) cells.push({ t: cfg.NO_RECORD, w: w[3] + w[4] });
        else {
          if (hasFirst) cells.push({ t: it.first ? ap(it.first, approver) : cfg.NO_FIRST, w: w[3] });
          cells.push({ t: it.final ? ap(it.final, finalBy) : cfg.NO_RECORD, w: w[4] });
        }
        var r = prep(cells);
        if (need(r.height)) hd();
        draw(r);
      });
      var tot = prep([{ t: '합계', w: w[0], h: 1 }, { t: num(c.days) + '일', w: w[1], h: 1 }, { t: items.length + '건', w: w[2] + w[3] + w[4], h: 1 }]);
      need(tot.height); draw(tot);
    }
    if (y + 20 > BOTTOM - FOOT) page();
    var f = BOTTOM - FOOT + 34;
    mid(W / 2, f, fill(cfg.CLOSING, { '종류': type }), 12.2);
    mid(W / 2, f + 35, dots(row.issued_on), 12.2);
    var s = fill(cfg.SENDER, { '회사': cfg.COMPANY }), sw = measure(s, 16, true);
    out.push({ k: 'img', x: W / 2 + sw / 2 - 14, cy: f + 66, w: SEAL_W });
    mid(W / 2, f + 72, s, 16, true);
    if (pages.length > 1) pages.forEach(function (pg, i) { out = pg; mid(W / 2, 818, (i + 1) + ' / ' + pages.length, 9); });
    return pages;
  }

  /* ── PDF ── 글꼴은 통째로 넣는다(부분 글꼴은 한글 글리프가 빠짐 — letter-doc.js 와 같은 이유), 굵은 글씨는 윤곽선 */
  function buildPdf(row, res) {
    var P = root.PDFLib, cfg = config(), black = P.rgb(0, 0, 0), line = P.rgb(0.33, 0.33, 0.33);
    var pages = layout(row, res.measure, cfg);
    return P.PDFDocument.create().then(function (pdf) {
      pdf.registerFontkit(root.fontkit);
      pdf.setTitle(fileName(row, cfg)); pdf.setAuthor(cfg.COMPANY);
      return Promise.all([pdf.embedFont(res.reg, { subset: false }), res.seal ? pdf.embedPng(res.seal) : null]).then(function (e) {
        pages.forEach(function (items) {
          var pg = pdf.addPage([W, H]);
          items.forEach(function (it) {
            if (it.k === 'rect') pg.drawRectangle({ x: it.x, y: H - it.y - it.h, width: it.w, height: it.h, color: P.rgb(it.gray, it.gray, it.gray) });
            else if (it.k === 'box') pg.drawRectangle({ x: it.x, y: H - it.y - it.h, width: it.w, height: it.h, borderColor: line, borderWidth: 0.7 });
            else if (it.k === 'img') {
              if (!e[1]) return;
              var h = it.w * e[1].height / e[1].width;
              pg.drawImage(e[1], { x: it.x, y: H - it.cy - h / 2, width: it.w, height: h });
            } else if (it.text && it.bold) outline(pg, P, res.bold, it, black);
            else if (it.text) pg.drawText(it.text, { x: it.x, y: H - it.y, size: it.size, font: e[0], color: black });
          });
        });
        return pdf.save();
      });
    });
  }
  function outline(pg, P, fk, it, color) {
    var s = it.size / fk.unitsPerEm, x = it.x;
    Array.from(it.text).forEach(function (ch) {
      var g = fk.glyphForCodePoint(ch.codePointAt(0)), d = g.path.scale(s, -s).toSVG();
      if (d) pg.drawSvgPath(d, { x: x, y: H - it.y, color: color, borderWidth: 0 });
      x += g.advanceWidth * s + it.cs;
    });
  }
  function makeMeasure(reg, bold) {
    var cache = {};
    return function (t, size, b) {
      var f = b ? bold : reg, w = 0;
      Array.from(String(t)).forEach(function (ch) {
        var k = (b ? 'b' : 'r') + ch;
        if (cache[k] === undefined) { var g = f.glyphForCodePoint(ch.codePointAt(0)); cache[k] = g.advanceWidth / f.unitsPerEm; }
        w += cache[k];
      });
      return w * size;
    };
  }
  function fileName(row, cfg) {
    var i = row.content.items[0], per = row.kind === 'year' ? row.use_year + '년' : i.start.replace(/-/g, '');
    return fill((cfg || config()).FILE, { '종류': i.type, '이름': row.content.person.name, '기간': per, '번호': row.cert_no }).replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ') + '.pdf';
  }

  /* ── 불러오기(처음 누를 때만) ── */
  function script(d) {
    if (root[d[0]]) return Promise.resolve();
    return new Promise(function (ok, no) {
      var s = document.createElement('script');
      s.src = d[1]; if (d[2]) { s.integrity = d[2]; s.crossOrigin = 'anonymous'; }
      s.onload = function () { ok(); }; s.onerror = function () { s.remove(); no(new Error('PDF 도구를 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.')); };
      document.head.appendChild(s);
    });
  }
  function bytes(url, opt) {
    return fetch(url, opt || { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error('파일을 불러오지 못했어요 (' + r.status + ')'); return r.arrayBuffer(); }).then(function (b) { return new Uint8Array(b); });
  }
  var base = null;
  function loadBase() {
    if (base) return base;
    base = Promise.all([bytes('tools/jungong/fonts/NanumGothic.ttf'), bytes('tools/jungong/fonts/NanumGothicBold.ttf')].concat(LIBS.map(script))).then(function (r) {
      var bold = root.fontkit.create(r[1]);
      return { reg: r[0], bold: bold, measure: makeMeasure(root.fontkit.create(r[0]), bold) };
    });
    base.catch(function () { base = null; });
    return base;
  }
  function loadSeal(sb) {
    return sb.rpc('leave_cert_seal_path').then(function (r) {
      if (r.error) throw r.error;
      if (!r.data) return null;                               // 등록된 직인이 없는 회사 → 도장 없이
      var a = root.APP_CONFIG || {};
      return sb.storage.from((a.DOCS && a.DOCS.SEAL_BUCKET) || 'seals').createSignedUrl(r.data, 60).then(function (s) {
        if (s.error || !s.data) throw (s.error || new Error('직인을 불러오지 못했어요.'));
        return bytes(s.data.signedUrl, { cache: 'no-store' });
      }).then(function (b) { return root.SealPrep.toPng(b, { clean: true }); }).then(function (x) { return x.bytes; });
    });
  }
  // → {row, sealed}
  function download(sb, row) {
    return loadBase().then(function (b) {
      return loadSeal(sb).then(function (seal) {
        return buildPdf(row, { reg: b.reg, bold: b.bold, measure: b.measure, seal: seal }).then(function (pdf) {
          var url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' })), a = document.createElement('a');
          a.href = url; a.download = fileName(row); document.body.appendChild(a); a.click(); a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
          return { row: row, sealed: !!seal };
        });
      });
    });
  }
  function issue(sb, o) {
    return loadBase().then(function () {                     // 도구를 못 불러오면 번호도 받지 않는다
      return sb.rpc('leave_cert_issue', { p_kind: o.kind, p_leave: o.leave || null, p_user: o.user || null, p_year: o.year || null }).then(function (r) {
        if (r.error) throw r.error;
        return download(sb, Array.isArray(r.data) ? r.data[0] : r.data);
      });
    });
  }
  root.LeaveCert = { issue: issue, download: download, layout: layout, fileName: fileName, config: config };
})(typeof window !== 'undefined' ? window : globalThis);
