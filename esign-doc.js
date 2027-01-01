/*
 * esign-doc.js — 전자계약 PDF·도장·사진 만들기 (화이트라벨 공용, 회사 고유값 없음) (2027-01-01, v3.11.0)
 * docs.html(전자계약 탭)과 sign.html(상대방 화면)이 함께 쓴다. 회사 이름·문구는 config.js COMPANY_KO · ESIGN.
 *   EsignDoc.sent({src, seal, spots, docNo})              우리 직인 + 쪽마다 번호 줄 → PDF 바이트(보내는 계약서, 이 뒤로 바뀌지 않음)
 *   EsignDoc.previews(pdf)                                「효력 없음」을 겹친 쪽 그림(JPG) 목록
 *   EsignDoc.final({sent|scan, stamp, spots, row, events}) 상대 도장 + 서명 확인서 → PDF 바이트(완료본)
 *   EsignDoc.render(pdf) → {n, page(i, width) → canvas}   미리보기
 *   EsignDoc.nameStamp(name) · stampPhoto(file) · rotate(png, 도) · photo(file) · toPdf(files) · sha256(bytes)
 * 도장 자리 spot = {who, page(1부터), x, y, w} — 보이는 쪽의 왼쪽 위 기준 비율(0~1). 돌려 저장된 쪽(/Rotate)도 보이는 대로 찍는다.
 */
(function (root) {
  'use strict';
  var PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  var LIBS = {
    PDFLib: ['https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js', 'sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI'],
    fontkit: ['https://cdn.jsdelivr.net/npm/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js', 'sha384-2p6U+1mmqF10USehFeRiyG2ESG9FwIqN+jxULn5w9jjQIihSn9Pt13dVCn/Hawjn'],
    pdfjsLib: [PDFJS + 'pdf.min.js', 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e'],
    SealPrep: ['seal-prep.js?v=2026111301', null]
  };
  var MAX_PAGES = 40;
  var DEF = { FOOTER: '{번호} · {쪽}/{전체} · 이 계약은 보낸 회사가 회신을 확인한 때 성립합니다.', DRAFT_MARK: '회신 전 · 효력 없음', SIGNER_US: '{회사}' };
  function cfg(k) { var c = (root.APP_CONFIG && root.APP_CONFIG.ESIGN) || {}; return c[k] != null ? c[k] : DEF[k]; }
  function fill(t, v) { return String(t).replace(/\{([^}]+)\}/g, function (m, k) { return v[k] != null ? v[k] : m; }); }

  var loading = {};
  function lib(name) {
    if (root[name]) return Promise.resolve(root[name]);
    if (loading[name]) return loading[name];
    loading[name] = new Promise(function (ok, no) {
      var s = document.createElement('script'); s.src = LIBS[name][0];
      if (LIBS[name][1]) { s.integrity = LIBS[name][1]; s.crossOrigin = 'anonymous'; }
      s.onload = function () { if (name === 'pdfjsLib') root.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; ok(root[name]); };
      s.onerror = function () { s.remove(); delete loading[name]; no(new Error('문서 도구를 불러오지 못했습니다. 잠시 뒤 다시 눌러 주세요.')); };
      document.head.appendChild(s);
    });
    return loading[name];
  }
  function getBytes(url) { return fetch(url, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error('파일을 불러오지 못했습니다 (' + r.status + ')'); return r.arrayBuffer(); }).then(function (b) { return new Uint8Array(b); }); }
  var fonts = null;
  function loadFonts() {
    if (fonts) return fonts;
    fonts = Promise.all([getBytes('tools/jungong/fonts/NanumGothic.ttf'), getBytes('tools/jungong/fonts/NanumGothicBold.ttf'), lib('fontkit'), lib('PDFLib')]).then(function (r) {
      return { raw: r[0], reg: r[2].create(r[0]), bold: r[2].create(r[1]) };
    });
    fonts.catch(function () { fonts = null; });
    return fonts;
  }
  function width(f, t, size) { var w = 0; Array.from(String(t)).forEach(function (c) { w += f.glyphForCodePoint(c.codePointAt(0)).advanceWidth; }); return w / f.unitsPerEm * size; }
  // 글자를 윤곽선으로 그린다(글꼴을 파일에 넣지 않아 가볍고 어디서나 같은 모양)
  function outline(pg, f, t, x, y, size, color, rot) {
    var P = root.PDFLib, s = size / f.unitsPerEm, a = (rot || 0) * Math.PI / 180;
    Array.from(String(t)).forEach(function (c) {
      var g = f.glyphForCodePoint(c.codePointAt(0)), d = g.path.scale(s, -s).toSVG();
      if (d) pg.drawSvgPath(d, { x: x, y: y, color: color, borderWidth: 0, rotate: P.degrees(rot || 0) });
      x += g.advanceWidth * s * Math.cos(a); y += g.advanceWidth * s * Math.sin(a);
    });
  }
  // 보이는 쪽 크기와, 보이는 좌표(왼쪽 위 기준 pt) → PDF 좌표
  function view(pg) {
    var b = pg.getCropBox(), r = ((pg.getRotation().angle % 360) + 360) % 360, flip = r === 90 || r === 270;
    return { w: flip ? b.height : b.width, h: flip ? b.width : b.height, rot: r, at: function (px, py) {
      if (r === 90) return [b.x + py, b.y + px];
      if (r === 180) return [b.x + b.width - px, b.y + py];
      if (r === 270) return [b.x + b.width - py, b.y + b.height - px];
      return [b.x + px, b.y + b.height - py];
    } };
  }
  function load(bytes) {
    return lib('PDFLib').then(function (P) { return P.PDFDocument.load(bytes); }).catch(function (e) {
      if (/encrypt/i.test(String(e && e.message))) throw new Error('암호가 걸린 PDF는 쓸 수 없습니다. 암호 없이 다시 저장해 주세요.');
      if (/문서 도구/.test(String(e && e.message))) throw e;
      throw new Error('PDF를 읽지 못했습니다. 다시 저장한 파일로 올려 주세요.');
    });
  }
  function stampAll(pdf, png, spots, who) {
    return pdf.embedPng(png).then(function (img) {
      var pages = pdf.getPages();
      spots.filter(function (s) { return s.who === who; }).forEach(function (s) {
        var pg = pages[s.page - 1]; if (!pg) return;
        var v = view(pg), side = s.w * v.w, k = side / Math.max(img.width, img.height), w = img.width * k, h = img.height * k;    // 자리는 정사각형, 그림은 비율대로 가운데
        var p = v.at(s.x * v.w + (side - w) / 2, s.y * v.h + (side + h) / 2);
        pg.drawImage(img, { x: p[0], y: p[1], width: w, height: h, rotate: root.PDFLib.degrees(v.rot) });
      });
    });
  }

  function sent(o) {
    return Promise.all([load(o.src), loadFonts()]).then(function (r) {
      var pdf = r[0], f = r[1].reg, pages = pdf.getPages(), gray = root.PDFLib.rgb(0.35, 0.4, 0.47);
      if (pages.length > MAX_PAGES) throw new Error('계약서는 ' + MAX_PAGES + '쪽까지 보낼 수 있습니다.');
      return stampAll(pdf, o.seal, o.spots, 'us').then(function () {
        pages.forEach(function (pg, i) {
          var v = view(pg), t = fill(cfg('FOOTER'), { '번호': o.docNo, '쪽': i + 1, '전체': pages.length }), size = 7.5, p = v.at((v.w - width(f, t, size)) / 2, v.h - 12);
          outline(pg, f, t, p[0], p[1], size, gray, v.rot);
        });
        pdf.setTitle(o.docNo);
        return pdf.save();
      });
    });
  }

  function render(bytes) {
    return lib('pdfjsLib').then(function (J) { return J.getDocument({ data: bytes.slice(), cMapUrl: PDFJS + 'cmaps/', cMapPacked: true, standardFontDataUrl: PDFJS + 'standard_fonts/' }).promise; }).then(function (doc) {
      return { n: doc.numPages, page: function (i, w) {
        return doc.getPage(i).then(function (pg) {
          var v = pg.getViewport({ scale: w / pg.getViewport({ scale: 1 }).width }), c = document.createElement('canvas');
          c.width = Math.round(v.width); c.height = Math.round(v.height);
          return pg.render({ canvasContext: c.getContext('2d'), viewport: v }).promise.then(function () { return c; });
        });
      } };
    });
  }
  function toBlob(c, type, q) { return new Promise(function (ok, no) { c.toBlob(function (b) { if (b) ok(b); else no(new Error('그림을 만들지 못했습니다.')); }, type, q); }); }
  function blobBytes(b) { return b.arrayBuffer().then(function (x) { return new Uint8Array(x); }); }
  function mark(c) {
    var g = c.getContext('2d'), t = cfg('DRAFT_MARK'), step = c.width * 0.42;
    g.save(); g.translate(c.width / 2, c.height / 2); g.rotate(-Math.PI / 7); g.textAlign = 'center'; g.fillStyle = 'rgba(71,85,105,.17)'; g.font = 'bold ' + Math.round(c.width / 15) + 'px sans-serif';
    for (var y = -c.height; y < c.height; y += step) g.fillText(t, 0, y);
    g.restore();
    return c;
  }
  // 한 쪽씩 차례로(휴대폰·느린 PC 에서 메모리를 아낀다)
  function series(n, fn) { var out = [], p = Promise.resolve(); for (var i = 0; i < n; i++) (function (i) { p = p.then(function () { return fn(i); }).then(function (x) { out.push(x); }); })(i); return p.then(function () { return out; }); }
  function previews(bytes) {
    return render(bytes).then(function (d) { return series(d.n, function (i) { return d.page(i + 1, 1300).then(function (c) { return toBlob(mark(c), 'image/jpeg', 0.82); }).then(blobBytes); }); });
  }

  function sha256(bytes) { return crypto.subtle.digest('SHA-256', bytes).then(function (b) { return Array.from(new Uint8Array(b)).map(function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join(''); }); }

  /* ── 서명 확인서 ── */
  var GRADE = { basic: '기본 (이메일 번호 확인)', identity: '본인인증', corp: '법인 인증서' };
  var METHOD = { photo: '종이에 찍은 도장 사진', image: '도장 그림 파일', made: '회사 이름으로 만든 도장', drawn: '손 서명', paper: '종이에 날인한 스캔본' };
  var DOCS = { biz: '사업자등록증', bank: '통장사본', proxy: '위임장', mail: '받은 메일' };
  function eventText(e, row) {     // → [제목, 내용] | null(확인서에 적지 않는 기록)
    var d = e.detail || {};
    switch (e.kind) {
      case 'send': return ['우리 직인, 발송', '받는 메일 ' + (d.to || row.party_email)];
      case 'resend': return ['다시 발송', '받는 메일 ' + (d.to || row.party_email)];
      case 'open': return ['상대가 계약서를 열어 봄', ''];
      case 'change': return ['수정 의견 받음', ''];
      case 'print': return ['출력용 파일 받음', ''];
      case 'verify': return [d.method === 'email_code' ? '이메일 번호 확인' : '본인 확인', [d.name, d.method === 'email_code' ? '받는 메일로 보낸 6자리 번호가 맞음' : d.provider].filter(Boolean).join(' · ')];
      case 'consent': return ['동의', (d.items || []).join(' / ')];
      case 'reply': return ['상대 날인, 회신', [METHOD[d.method], (d.files || []).map(function (k) { return DOCS[k]; }).join(', ')].filter(Boolean).join(' · 낸 서류: ')];
      case 'staff_reply': return ['메일로 받은 계약서를 담당자가 올림', '이메일 번호 확인을 거치지 않음'];
      case 'done': return ['회신 확인, 계약 성립', d.how || ''];
    }
    return null;
  }
  function certificate(pdf, f, row, events, kst) {
    var P = root.PDFLib, W = 595.28, H = 841.89, L = 56, R = W - 56, black = P.rgb(0.06, 0.09, 0.16), gray = P.rgb(0.35, 0.4, 0.47), lineC = P.rgb(0.8, 0.84, 0.88), pg, y, font;
    var company = (root.APP_CONFIG && root.APP_CONFIG.COMPANY_KO) || '';
    function page() { pg = pdf.addPage([W, H]); y = 64; }
    function wrap(t, w, size, ft) {
      var out = [], cur = '';
      Array.from(String(t)).forEach(function (c) { if (c === '\n' || (cur && width(ft, cur + c, size) > w)) { var sp = c === '\n' ? -1 : cur.lastIndexOf(' '); if (sp > cur.length * 0.5) { out.push(cur.slice(0, sp)); cur = cur.slice(sp + 1) + c; } else { out.push(cur); cur = c === ' ' || c === '\n' ? '' : c; } } else cur += c; });
      out.push(cur); return out;
    }
    function text(t, x, yy, size, color, bold) { if (!t) return; if (bold) outline(pg, f.bold, t, x, H - yy, size, color || black); else pg.drawText(String(t), { x: x, y: H - yy, size: size, font: font, color: color || black }); }
    function need(h) { if (y + h > H - 60) page(); }
    function pair(k, v) { var ls = wrap(v, R - L - 92, 10.5, f.reg); need(ls.length * 17); text(k, L, y, 10.5, gray); ls.forEach(function (s, i) { text(s, L + 92, y + i * 17, 10.5); }); y += ls.length * 17 + 3; }
    return pdf.embedFont(f.raw, { subset: false }).then(function (ft) {
      font = ft; page();
      var t = '서명 확인서', ts = 22; text(t, (W - width(f.bold, t, ts)) / 2, y + 8, ts, black, true); y += 52;
      var r = row.reply || {};
      pair('계약 번호', row.doc_no); pair('계약 이름', row.title); pair('보낸 회사', company);
      pair('상대 회사', row.party_name + (row.party_biz_no ? ' (' + row.party_biz_no + ')' : ''));
      pair('서명한 사람', [r.signer, r.title].filter(Boolean).join(' ') + (r.is_rep === true ? ' (대표자)' : r.is_rep === false ? ' (위임받은 사람)' : ''));
      pair('서명 등급', r.by_staff ? '담당자가 올림 (이메일 번호 확인 없음)' : GRADE[row.grade] || row.grade);
      pair('날인 방법', METHOD[r.method] || '');
      y += 12; pg.drawLine({ start: { x: L, y: H - y }, end: { x: R, y: H - y }, thickness: 0.7, color: lineC }); y += 20;
      events.forEach(function (e) {
        var q = eventText(e, row); if (!q) return;
        var sub = [q[1], e.ip ? '접속 주소 ' + e.ip : ''].filter(Boolean).join(' · '), ls = sub ? wrap(sub, R - L - 130, 9, f.reg) : [], h = 16 + ls.length * 13 + 9;
        need(h); text(kst(e.at), L, y, 9.5, gray); text(q[0], L + 130, y, 10.5, black, true);
        ls.forEach(function (s, i) { text(s, L + 130, y + 15 + i * 13, 9, gray); }); y += h;
      });
      y += 4; need(130); pg.drawLine({ start: { x: L, y: H - y }, end: { x: R, y: H - y }, thickness: 0.7, color: lineC }); y += 22;
      text('보낸 계약서의 확인값 (SHA-256)', L, y, 10.5, black, true); y += 17; text(row.sent_sha || '', L, y, 9.3); y += 24;
      wrap((r.method === 'paper' ? '앞의 계약서는 종이에 날인한 것을 옮긴 사본입니다. ' : '') + '파일이 조금이라도 바뀌면 확인값이 달라집니다. 이 파일 전체의 확인값은 완료 안내 메일과 ' + company + ' 서버에 따로 보관합니다.' + (cfg('VERIFY_TEXT') ? ' ' + cfg('VERIFY_TEXT') : ''), R - L, 9.3, f.reg).forEach(function (s) { text(s, L, y, 9.3, gray); y += 14.5; });
    });
  }
  function final(o) {
    return Promise.all([load(o.scan || o.sent), loadFonts()]).then(function (r) {
      var pdf = r[0];
      return (o.scan ? Promise.resolve() : stampAll(pdf, o.stamp, o.spots, 'them')).then(function () {
        pdf.registerFontkit(root.fontkit);
        return certificate(pdf, r[1], o.row, o.events, o.kst);
      }).then(function () { pdf.setTitle(o.row.doc_no + ' ' + o.row.title); return pdf.save(); });
    });
  }

  /* ── 도장·사진 ── */
  // 회사 이름으로 네모 도장 그림 만들기(PNG). 법인 표기는 빼고 글자 수에 맞춰 칸을 나눈다
  function nameStamp(name) {
    var t = Array.from(String(name).replace(/\(주\)|㈜|주식회사|\(유\)|유한회사|\s/g, '')).slice(0, 12), n = t.length || 1;
    var cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols), S = 480, c = document.createElement('canvas'), g = c.getContext('2d'), pad = 52, cw = (S - pad * 2) / cols, ch = (S - pad * 2) / rows, fs = Math.min(cw, ch) * 0.94;
    c.width = c.height = S; g.strokeStyle = g.fillStyle = '#b91c1c'; g.lineWidth = 20; g.strokeRect(18, 18, S - 36, S - 36);
    g.font = 'bold ' + fs + 'px "Batang","AppleMyungjo","Nanum Myeongjo",serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    t.forEach(function (x, i) { var r = Math.floor(i / cols), k = i % cols, last = r === rows - 1 ? n - r * cols : cols; g.fillText(x, pad + cw * (k + 0.5 + (cols - last) / 2), pad + ch * (r + 0.54)); });
    return toBlob(c, 'image/png').then(blobBytes);
  }
  function image(file) {
    return new Promise(function (ok, no) { var u = URL.createObjectURL(file), im = new Image(); im.onload = function () { ok(im); setTimeout(function () { URL.revokeObjectURL(u); }, 1000); }; im.onerror = function () { URL.revokeObjectURL(u); no(new Error('사진을 읽지 못했습니다. JPG나 PNG로 올려 주세요.')); }; im.src = u; });
  }
  // 종이에 찍은 도장 사진 → 도장만 남긴 PNG. 붉은 정도로 골라내 그늘·누런 종이에도 된다. 붉은 도장이 아니면 밝은 배경만 지운다(SealPrep)
  function stampPhoto(file) {
    return image(file).then(function (im) {
      var k = Math.min(1, 1400 / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.round(im.naturalWidth * k), h = Math.round(im.naturalHeight * k), c = document.createElement('canvas'), g = c.getContext('2d');
      c.width = w; c.height = h; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(im, 0, 0, w, h);
      var D = g.getImageData(0, 0, w, h), d = D.data, cols = new Uint32Array(w), rows = new Uint32Array(h), n = 0, i, x, y;
      for (i = 0; i < d.length; i += 4) {
        var red = d[i] - Math.max(d[i + 1], d[i + 2]), sat = red / Math.max(40, d[i]), a = Math.max(0, Math.min(1, (sat - 0.16) / 0.22));
        d[i] = 190; d[i + 1] = 24; d[i + 2] = 24; d[i + 3] = Math.round(a * 255);
        if (a > 0.6) { n++; cols[(i / 4) % w]++; rows[Math.floor(i / 4 / w)]++; }
      }
      if (n < w * h * 0.002 || n > w * h * 0.7) return lib('SealPrep').then(function (S) { return blobBytes(file).then(function (b) { return S.toPng(b, { clean: true }); }); }).then(function (r) { if (r.empty) throw new Error('사진에서 도장을 찾지 못했습니다. 흰 종이에 찍어 가까이서 다시 찍어 주세요.'); return r.bytes; });
      function edge(a, min) { var s = 0, e = a.length - 1; while (s < e && a[s] < min) s++; while (e > s && a[e] < min) e--; return [s, e]; }     // 티끌 몇 점은 무시
      var X = edge(cols, 3), Y = edge(rows, 3), pad = Math.round((X[1] - X[0]) * 0.03) + 2;
      x = Math.max(0, X[0] - pad); y = Math.max(0, Y[0] - pad); g.clearRect(0, 0, w, h); g.putImageData(D, 0, 0);
      var o = document.createElement('canvas'); o.width = Math.min(w, X[1] + pad) - x; o.height = Math.min(h, Y[1] + pad) - y; o.getContext('2d').drawImage(c, -x, -y);
      return toBlob(o, 'image/png').then(blobBytes);
    });
  }
  function rotate(png, deg) {
    return image(new Blob([png], { type: 'image/png' })).then(function (im) {
      var a = deg * Math.PI / 180, W = im.naturalWidth, H = im.naturalHeight, c = document.createElement('canvas'), g = c.getContext('2d');
      c.width = Math.ceil(Math.abs(W * Math.cos(a)) + Math.abs(H * Math.sin(a))); c.height = Math.ceil(Math.abs(W * Math.sin(a)) + Math.abs(H * Math.cos(a)));
      g.translate(c.width / 2, c.height / 2); g.rotate(a); g.drawImage(im, -W / 2, -H / 2);
      return toBlob(c, 'image/png').then(blobBytes);
    });
  }
  // 큰 사진을 줄여 JPG 로(긴 변 max px)
  function photo(file, max) {
    return image(file).then(function (im) {
      var k = Math.min(1, (max || 2000) / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas'), g = c.getContext('2d');
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
      return toBlob(c, 'image/jpeg', 0.84);
    });
  }
  // 찍은 사진·스캔 파일 여러 개 → PDF 하나(차례대로)
  function toPdf(files) {
    if (files.length === 1 && isPdf(files[0])) return blobBytes(files[0]).then(function (b) { return load(b).then(function () { return b; }); });
    return lib('PDFLib').then(function (P) { return P.PDFDocument.create(); }).then(function (pdf) {
      return series(files.length, function (i) {
        if (isPdf(files[i])) return blobBytes(files[i]).then(load).then(function (src) { return pdf.copyPages(src, src.getPageIndices()); }).then(function (ps) { ps.forEach(function (p) { pdf.addPage(p); }); });
        return photo(files[i], 2200).then(blobBytes).then(function (b) { return pdf.embedJpg(b); }).then(function (im) {
          var land = im.width > im.height, w = land ? 841.89 : 595.28, h = land ? 595.28 : 841.89, k = Math.min(w / im.width, h / im.height);
          pdf.addPage([w, h]).drawImage(im, { x: (w - im.width * k) / 2, y: (h - im.height * k) / 2, width: im.width * k, height: im.height * k });
        });
      }).then(function () { return pdf.save(); });
    });
  }
  function isPdf(f) { return f.type === 'application/pdf' || /\.pdf$/i.test(f.name || ''); }

  root.EsignDoc = { lib: lib, sent: sent, previews: previews, final: final, render: render, sha256: sha256, nameStamp: nameStamp, stampPhoto: stampPhoto, rotate: rotate, photo: photo, toPdf: toPdf, toBlob: toBlob, blobBytes: blobBytes, image: image, eventText: eventText,
    METHOD: METHOD, DOCS: DOCS, GRADE: GRADE, MAX_PAGES: MAX_PAGES };
})(window);
