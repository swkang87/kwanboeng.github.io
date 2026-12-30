/**
 * office-view.js — 「오늘 사무실」 (2026-12-24)
 *
 * window.OfficeView.mount(el, { data: HomeData, mode: 'scene' | 'list', folded, onFold(접힘), canArrange }) → destroy()
 *   scene = 사무실 그림 + 이름표 + 자리에 없는 사람(PC), list = 팀별 목록(휴대폰). 그림을 못 그리면 목록으로 대신한다.
 *   canArrange = 「자리배치」 단추(사람만 옮김, 그림일 때만). 저장 권한은 DB 가 따로 막는다.
 *   data 는 docs/home-data-contract.md 의 HomeData(getMe · getToday · getOfficeLayout · getOfficeLayoutForEdit · saveOfficeLayout · setStatus · getStatusLog · subscribe)만 쓴다.
 * 회사 값(방·벽·가구·구역·자리·직원 연결)은 전부 DB office_layouts.layout 에 있다 — 여기에는 그리는 방법만 둔다.
 *   layout 모양은 docs/home-data-contract.md 「자리 배치」. 직원 글자는 textContent 로만 넣는다.
 * Babel 없이 그대로 돈다(ES5 문법).
 */
(function (global) {
  'use strict';

  var doc = global.document;
  var NS = 'http://www.w3.org/2000/svg';
  // 이름, 글자색, 바탕색, 점 색
  var ST = {
    office: ['사무실', '#1E6B3E', '#E1F2E7', '#2FA35A'],
    meet:   ['회의 중', '#2F3B4C', '#E3E8F0', '#5B6B82'],
    out:    ['외근', '#A8420B', '#FCE8D9', '#E0702A'],
    trip:   ['출장', '#1D46C8', '#E1E8FC', '#3B6BEA'],
    leave:  ['휴가', '#6326C9', '#EEE5FC', '#8B5CF6'],
  };
  var OFF = ['근무시간 외', '#6B6560', '#EEECEA', '#B5AFAA'];
  var KEYS = ['office', 'meet', 'out', 'trip', 'leave'];
  var DARK = ['#4B5563', '#374151'];
  var WEEK = ['일', '월', '화', '수', '목', '금', '토'];

  var CSS = [
    '.ov{position:relative;color:#1C1C1C;font-size:13px;display:flex;flex-direction:column;gap:12px}',
    '.ov *{box-sizing:border-box}',
    '.ov-top{display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center;justify-content:space-between}',
    '.ov-date{font-size:12px;color:#5E5652}',
    '.ov-acts{display:flex;gap:6px;margin-left:auto}',
    '.ov-acts .ov-btn{padding:5px 11px;min-height:32px;font-size:12.5px}',
    '.sys-m .ov-acts .ov-btn{min-height:44px}',
    '.ov .ov-me{font-weight:700;color:#fff;background:#2B4C7E;border-color:#2B4C7E}',
    '.ov-more{position:absolute;transform:translate(-100%,-50%);font-size:11.5px;font-weight:700;line-height:16px;padding:2px 8px;border-radius:10px;white-space:nowrap;color:#2F3B4C;background:#E3E8F0;border:1px solid #C4CDDB}',
    '.ov-chips{display:flex;flex-wrap:wrap;gap:6px}',
    '.ov-chip{font-size:12.5px;padding:4px 11px;border-radius:16px}',
    '.ov-card{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px}',
    '.ov-scene{padding:8px 8px 12px;background:linear-gradient(#FBFAF8,#EFEAE6)}',
    '.ov-scroll{overflow-x:auto}',
    '.ov-stage{position:relative;min-width:900px}',
    '.ov-stage svg{display:block;width:100%;height:auto}',
    '.ov-lb{position:absolute;transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center;font:inherit;font-size:12.5px;line-height:15px;font-weight:500;white-space:nowrap;background:#fff;color:#1C1C1C;border:1px solid rgba(0,0,0,.08);border-radius:8px;padding:1px 7px 2px;box-shadow:0 2px 6px rgba(40,30,30,.18);cursor:pointer}',
    '.ov-lb.below{transform:translate(-50%,0)}',
    '.ov-lb.away{border:1.5px dashed #8C8C8C;background:rgba(255,255,255,.92);color:#4A4A4A}',
    '.ov-lb.off{background:#F1EFED;color:#6B6560}',
    '.ov-lb.sel{background:#2B4C7E;color:#fff}',
    '.ov-lb.free{border:1.5px dashed #2B4C7E;background:rgba(255,255,255,.85);color:#2B4C7E;font-weight:700;padding:3px 7px}',
    '.ov-lb.free.on,.ov-lb.free:hover{background:#DCE6F5}',
    '.ov-lb.edit{padding:3px 5px}',
    '.ov-editing .ov-scroll{padding-bottom:20px}',
    '.ov-row.sel{border-color:#2B4C7E;background:#DCE6F5}',
    '.ov-bar{position:sticky;top:0;z-index:300;display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;border-color:#2B4C7E;background:#F3F7FD}',
    '.ov-bar .ov-acts{flex-wrap:wrap}',
    '.ov-tag{font-weight:700}',
    '.ov-rl{position:absolute;transform:translate(-50%,-50%);font-size:12px;font-weight:700;color:#5A5F6A;letter-spacing:.02em;pointer-events:none;white-space:nowrap}',
    '.ov-hint{padding:4px 8px 0;font-size:12px;color:#5E5652}',
    '.ov-h{font-size:13.5px;font-weight:700;margin-bottom:8px}',
    '.ov-h span{color:#5E5652;font-weight:500}',
    '.ov-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px}',
    '.ov-row{display:flex;align-items:flex-start;gap:8px;width:100%;padding:9px 12px;border:1px solid #E8E3DF;border-radius:10px;background:#fff;color:inherit;font:inherit;text-align:left;cursor:pointer;min-height:44px}',
    '.ov-row:hover{border-color:#c7d2fe}',
    '.ov-row i{flex:none;width:9px;height:9px;border-radius:50%;margin-top:5px}',
    '.ov-row>span{display:flex;flex-direction:column;min-width:0;overflow-wrap:anywhere}',
    '.ov-row b{font-size:13px}',
    '.ov-row.off b,.ov-row.off small{color:#6B6560}',
    '.ov-row small{font-size:12.5px;color:#4A4440}',
    '.ov button:focus-visible,.ov input:focus-visible,.ov select:focus-visible{outline:2px solid #2B4C7E;outline-offset:1px}',
    '.ov-btn{border:1px solid #D9D3CF;background:#fff;color:#1C1C1C;border-radius:8px;padding:8px 12px;font:inherit;font-size:13px;cursor:pointer;min-height:38px}',
    '.ov-btn:disabled{opacity:.45;cursor:not-allowed}',
    '.ov-save{font-size:14px;font-weight:700;color:#fff;background:#2B4C7E;border:0;padding:10px 16px;min-height:42px}',
    '.ov-err{color:#b91c1c;font-size:13px}',
    '.ov-err:empty{display:none}',
    '.ov-ov{position:fixed;inset:0;background:rgba(28,30,36,.38);z-index:900;display:flex;align-items:center;justify-content:center;padding:16px}',
    '.ov-dlg{width:min(480px,100%);max-height:100%;overflow-y:auto;background:#fff;border-radius:14px;padding:20px;box-shadow:0 16px 44px rgba(20,22,30,.3);display:flex;flex-direction:column;gap:10px}',
    '.ov-dh{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}',
    '.ov-sub{font-size:12px;color:#5E5652}',
    '.ov-name{font-size:20px;font-weight:700}',
    '.ov-now{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:14px;color:#333;overflow-wrap:anywhere}',
    '.ov-bub{font-size:11px;line-height:15px;padding:1px 7px;border-radius:9px;white-space:nowrap;font-weight:700}',
    '.ov-sec{border-top:1px solid #F0ECE9;padding-top:10px}',
    '.ov-opts{display:flex;flex-wrap:wrap;gap:6px}',
    '.ov-fields{display:flex;flex-wrap:wrap;gap:8px}',
    '.ov-fields label{display:flex;flex-direction:column;gap:3px;font-size:12px;color:#5E5652;flex:1 1 120px;min-width:0}',
    '.ov-fields label.w{flex:1 1 100%}',
    '.ov-times{display:flex;gap:6px}',
    '.ov-fields input,.ov-fields select{width:100%;min-width:0;font:inherit;font-size:16px;padding:8px 10px;border:1px solid #D9D3CF;border-radius:8px;color:#1C1C1C;background:#fff}',
    '.ov-log{display:flex;gap:10px;font-size:13px;line-height:19px;overflow-wrap:anywhere}',
    '.ov-log time{flex:none;color:#6B625D;font-variant-numeric:tabular-nums}',
    '.ov-log span span{color:#6B625D}',
  ].join('\n');

  function injectCss() {
    if (doc.getElementById('office-view-css')) return;
    var s = doc.createElement('style');
    s.id = 'office-view-css'; s.textContent = CSS;
    doc.head.appendChild(s);
  }
  function h(tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (tag === 'button') e.type = 'button';
    return e;
  }
  function add(p) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) p.appendChild(arguments[i]); return p; }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); return e; }

  // ── 한국시간 ─────────────────────────────────────────────
  function k(t) {   // 시각(ISO·ms) → 한국시간 { ymd, hm, md }
    var d = new Date((typeof t === 'number' ? t : Date.parse(t)) + 9 * 3600e3);
    if (isNaN(d.getTime())) return null;
    var s = d.toISOString();
    return { ymd: s.slice(0, 10), hm: s.slice(11, 16), md: (d.getUTCMonth() + 1) + '/' + d.getUTCDate(), day: d.getUTCDay(), h: d.getUTCHours(), mi: s.slice(14, 16) };
  }
  function nowK() { return k(Date.now()); }
  function whenText(iso) { var a = k(iso); return a ? (a.ymd === nowK().ymd ? '' : a.md + ' ') + a.hm : ''; }

  // ── 글자 ─────────────────────────────────────────────────
  function iga(n) {
    var c = n.charCodeAt(n.length - 1) - 0xAC00;
    return n + (c >= 0 && c < 11172 && c % 28 ? '이' : '가');
  }
  function fullName(s) { return s.name + (s.position ? ' ' + s.position : ''); }
  function stOf(s) { return ST[s.status] ? s.status : 'office'; }
  function offNow(s) { return !!s.offHours && stOf(s) === 'office'; }   // 정해 둔 근무시간 밖(회의·외근·출장·휴가는 그대로 보인다)
  function leaveSoon(s) { return !s.leaveActive && s.leaveFrom && nowK().hm < s.leaveFrom; }
  function tagOf(s) {
    if (s.status === 'leave') return s.leaveFrom ? '휴가 ' + s.leaveFrom + '~' + s.leaveTo : '휴가 중';
    if (offNow(s)) return OFF[0];
    if (stOf(s) === 'office' && leaveSoon(s)) return '휴가 ' + s.leaveFrom + '~' + s.leaveTo;
    return ST[stOf(s)][0];
  }
  function shortTag(s) {   // 옆 이름표와 부딪힐 때만 쓰는 짧은 글자(자리에 없으면 언제까지, 있으면 언제부터)
    return !s.leaveFrom || tagOf(s).indexOf('~') < 0 ? null : s.status === 'leave' ? '휴가 ~' + s.leaveTo : '휴가 ' + s.leaveFrom + '~';
  }
  function tagColor(s) { return offNow(s) ? OFF[1] : ST[stOf(s) === 'office' && leaveSoon(s) ? 'leave' : stOf(s)][1]; }
  function placeText(status, dest, ret) {
    var w = whenText(ret);
    return (dest || (status === 'meet' ? '장소 미입력' : '목적지 미입력')) + (w ? ' · ' + w + (status === 'meet' ? '까지' : ' 복귀') : '');
  }
  function whereOf(s) {
    var st = stOf(s);
    if (st === 'leave') return (s.leaveType || '휴가') + (s.leaveFrom ? ' · ' + s.leaveFrom + '~' + s.leaveTo : ' · 종일');
    if (st !== 'office') return placeText(st, s.destination, s.returnAt);
    if (offNow(s)) return s.workFrom ? '근무시간 ' + s.workFrom + '~' + s.workTo : OFF[0];
    if (s.leaveFrom) return '자리에 있음 · 오늘 휴가 ' + s.leaveFrom + '~' + s.leaveTo + (leaveSoon(s) ? ' 예정' : ' 끝');
    return '자리에 있음';
  }

  var OWN = -16;   // 자기 몸 위 이름표의 위쪽 끝(엉덩이 높이 기준, 그림 단위) — 얼굴과 어깨는 보인다
  var FRONT = 2;   // 맨 앞줄(등을 보이는 자리) 이름표의 위쪽 끝 — 몸 바로 아래, 의자를 덮는다

  // ── 그림: layout + 직원 → 도형 목록(그리는 순서대로) + 이름표 자리 ─────────
  function buildScene(L, staff) {
    var V = L.view, SC = V.scale, U = SC / 54, sh = [], seq = 0, byId = {}, zones = {}, labels = [], placed = {}, free = [];
    staff.forEach(function (s) { byId[s.id] = s; });
    (L.zones || []).forEach(function (z) { zones[z.name] = z; });
    function pal(c) { return Array.isArray(c) ? c : (L.palette && L.palette[c]) || DARK; }
    function mx(X) { return X < V.squeezeTo ? X * V.squeeze : V.squeezeTo * V.squeeze + (X - V.squeezeTo); }
    function pr(X, Y, Z) { return [mx(X) * SC + V.ox, Y * V.cy * SC - Z * V.cz * SC + V.oy]; }
    function path(pts) { return 'M' + pts.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' L') + ' Z'; }
    function circ(cx, cy, r) { return 'M' + (cx - r).toFixed(1) + ' ' + cy.toFixed(1) + ' a' + r + ' ' + r + ' 0 1 0 ' + 2 * r + ' 0 a' + r + ' ' + r + ' 0 1 0 ' + (-2 * r) + ' 0 Z'; }
    function raw(z, d, fill, op) { sh.push({ k: z, q: seq++, d: d, fill: fill, op: op == null ? 1 : op, line: op == null }); }
    function face(z, pts, fill, op) { raw(z, path(pts.map(function (p) { return pr(p[0], p[1], p[2]); })), fill, op); }
    function box(x, y, z, w, d, ht, c, z2) {
      var c2 = pal(c), kk = z2 != null ? z2 : y + d + z * 0.001;
      face(kk, [[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + ht], [x, y + d, z + ht]], c2[1]);
      face(kk, [[x, y, z + ht], [x + w, y, z + ht], [x + w, y + d, z + ht], [x, y + d, z + ht]], c2[0]);
    }
    var OPS = {
      box: box,
      wallX: function (x, y0, y1, t, ht, c, z) { for (var y = y0; y < y1 - 0.01; y += 1) box(x, y, 0, t, Math.min(1, y1 - y), ht, c, z); },
      wallY: function (y, x0, x1, t, ht, c, z) { for (var x = x0; x < x1 - 0.01; x += 1) box(x, y, 0, Math.min(1, x1 - x), t, ht, c, z); },
      rug: function (r, fill, op) { face(-90, [[r[0], r[1], 0], [r[0] + r[2], r[1], 0], [r[0] + r[2], r[1] + r[3], 0], [r[0], r[1] + r[3], 0]], fill, op == null ? undefined : op); },
      face: face,
      circ: function (z, at, dx, dy, r, fill) { var c = pr(at[0], at[1], at[2]); raw(z, circ(c[0] + dx * U, c[1] + dy * U, r * U), fill); },
    };
    (L.ops || []).forEach(function (o) { if (OPS[o[0]]) OPS[o[0]].apply(null, o.slice(1)); });

    function desk(r, f, monitor, zone) {
      var x = r[0], y = r[1], w = r[2], d = r[3], z = y + d, Z = zones[zone] || {}, leg = Z.leg || DARK;
      if (w > d) { box(x, y, 0, 0.05, d, 0.7, leg, z - 0.01); box(x + w - 0.05, y, 0, 0.05, d, 0.7, leg, z - 0.01); }
      else { box(x, y, 0, w, 0.05, 0.7, leg, z - 0.01); box(x, y + d - 0.05, 0, w, 0.05, 0.7, leg, z - 0.01); }
      box(x, y, 0.7, w, d, 0.05, Z.top || DARK, z);
      if (Z.hutch) {
        if (f === 'N' || f === 'S') box(x, f === 'S' ? y + d - 0.04 : y, 0.75, w, 0.04, 0.32, Z.hutch, z + 0.005);
        else box(f === 'E' ? x + w - 0.04 : x, y, 0.75, 0.04, d, 0.32, Z.hutch, z + 0.005);
      }
      if (!monitor) return;
      var cx = x + w / 2, cy = y + d / 2;
      if (f === 'N') box(cx - 0.35, y + 0.12, 0.75, 0.7, 0.06, 0.42, ['#2A2D33', '#5B8FC7'], z + 0.02);
      else if (f === 'S') box(cx - 0.35, y + d - 0.18, 0.75, 0.7, 0.06, 0.42, ['#2A2D33', '#2A2D33'], z + 0.002);
      else box(f === 'E' ? x + w - 0.18 : x + 0.12, cy - 0.35, 0.75, 0.06, 0.7, 0.42, ['#2A2D33', '#2A2D33'], z + 0.02);
    }
    function facing(r, c) { return r[2] > r[3] ? (c && c[1] < r[1] ? 'S' : 'N') : (c && c[0] < r[0] ? 'E' : 'W'); }
    function chair(x, y, f) {
      box(x - 0.04, y - 0.04, 0, 0.08, 0.08, 0.4, DARK, y + 0.2);
      box(x - 0.25, y - 0.25, 0.4, 0.5, 0.5, 0.08, DARK, y + 0.24);
      if (f === 'N') box(x - 0.25, y + 0.2, 0.48, 0.5, 0.07, 0.55, DARK, y + 0.3);
      else if (f === 'S') box(x - 0.25, y - 0.27, 0.48, 0.5, 0.07, 0.55, DARK, y + 0.1);
      else box(f === 'E' ? x - 0.29 : x + 0.22, y - 0.25, 0.48, 0.07, 0.5, 0.55, DARK, y + 0.1);
    }
    function person(x, y, f, color, long) {
      var z = y + 0.26, a = pr(x, y, 0.48), ax = a[0] / U, ay = a[1] / U, hair = long ? '#5A3A2C' : '#2E2A28';
      function raw(k0, dd, fill) { sh.push({ k: k0, q: seq++, d: dd, fill: fill, op: 1, line: true, u: U }); }   // 사람은 54 배율 크기로 그려 U 배로 키운다
      function locks(w, b) {
        return 'M' + (ax - w) + ' ' + (ay - 35) + ' A' + w + ' ' + w + ' 0 0 1 ' + (ax + w) + ' ' + (ay - 35) + ' L' + (ax + w + 1) + ' ' + (ay - b) + ' Q' + ax + ' ' + (ay - b + 5) + ' ' + (ax - w - 1) + ' ' + (ay - b) + ' Z';
      }
      if (f === 'E' || f === 'W') {
        var dx = f === 'E' ? 13 : -13;
        raw(z, path([[ax - 6, ay - 2], [ax + 6, ay - 2], [ax + 6 + dx, ay + 3], [ax - 6 + dx, ay + 3]]), '#3A3F4A');
      }
      raw(z + 0.001, 'M' + (ax - 12) + ' ' + ay + ' L' + (ax + 12) + ' ' + ay + ' L' + (ax + 10) + ' ' + (ay - 20) + ' Q' + (ax + 9) + ' ' + (ay - 27) + ' ' + ax + ' ' + (ay - 27) + ' Q' + (ax - 9) + ' ' + (ay - 27) + ' ' + (ax - 10) + ' ' + (ay - 20) + ' Z', color);
      if (f === 'N') { raw(z + 0.002, long ? locks(10.5, 17) : circ(ax, ay - 35, 9), hair); return; }
      if (long) raw(z + 0.0015, locks(11.5, 18), hair);
      raw(z + 0.002, circ(ax, ay - 35, long ? 8.5 : 9), '#F2CFB1');
      raw(z + 0.003, 'M' + (ax - 9) + ' ' + (ay - 35) + ' A9 9 0 0 1 ' + (ax + 9) + ' ' + (ay - 35) + (long ? ' Q' + (ax + 3) + ' ' + (ay - 36) + ' ' + (ax - 2) + ' ' + (ay - 41) + ' Q' + (ax - 5) + ' ' + (ay - 36) + ' ' + (ax - 9) + ' ' + (ay - 35) : '') + ' Z', hair);
    }

    // 빈자리 먼저(시안과 같은 순서), 그다음 회의실 의자, 사람 있는 자리
    var used = [];
    L.seats.forEach(function (s) {
      var who = s.userId ? byId[s.userId] : null;
      if (who && s.chair && !placed[who.id]) { placed[who.id] = true; used.push([s, who]); return; }
      desk(s.desk, facing(s.desk, s.chair), false, s.zone);
      if (s.chair && !s.fixed) {
        var fa = pr(s.chair[0], s.chair[1], 0.48), fb = facing(s.desk, s.chair) === 'N';
        free.push({ seatId: s.seatId, below: true, own: !fb, at: [fa[0], fa[1] + (fb ? FRONT : OWN) * U], z: Math.round(s.chair[1] * 10) });
      }
      if (!s.chair || s.emptyChair === false) return;      // emptyChair: false = 비어 있을 때 의자를 그리지 않는 자리
      var cf = facing(s.desk, s.chair), in1 = s.fixed ? 0 : 1;   // 빈자리는 의자를 책상 안으로 밀어 넣는다
      chair(s.chair[0] + in1 * (cf === 'E' ? 0.42 : cf === 'W' ? -0.42 : 0), s.chair[1] + in1 * (cf === 'N' ? -0.25 : cf === 'S' ? 0.25 : 0), cf);
    });
    var MT = (L.meeting && L.meeting.chairs) || [], mi = 0, more = 0;
    MT.forEach(function (m) { chair(m[0], m[1], m[2]); });
    used.forEach(function (u) {
      var s = u[0], who = u[1], c = s.chair, st = stOf(who), f = facing(s.desk, c), long = s.avatar === 'b', color = (zones[who.team] || zones[s.zone] || {}).color || '#5B5E66';
      desk(s.desk, f, true, s.zone); chair(c[0], c[1], f);
      var over = st === 'meet' && mi >= MT.length, away = over || (st !== 'office' && st !== 'meet'), below, at, a, own = false;
      if (over) more++;                                // 회의실 의자가 모자라면 자기 자리는 비우고 회의실 옆 「외 N명」
      if (st === 'meet' && !over) {
        var i = mi++, m = MT[i];
        person(m[0], m[1], m[2], color, long);
        a = pr(m[0], m[1], 0.48); below = own = true; at = [a[0], a[1] + OWN * U];
      } else {
        if (!away) person(c[0], c[1], f, color, long);
        a = pr(c[0], c[1], 0.48); below = true; own = f !== 'N';   // 앞줄은 의자 위(몸 바로 아래), 나머지는 자기 가슴 아래(위·아래 사람과 구역 이름을 가리지 않게)
        at = [a[0], a[1] + (own ? OWN : FRONT) * U];
      }
      labels.push({ staff: who, seat: s, away: away, below: below, own: own, at: at, z: Math.round(c[1] * 10) });
    });
    sh.sort(function (p, q) { return (p.k - q.k) || (p.q - q.q); });
    return {
      shapes: sh, labels: labels, free: free, view: V,
      rooms: (L.rooms || []).map(function (r) { return { label: r[0], at: pr(r[1], r[2], 0) }; }),
      more: more && MT.length ? { n: more, at: pr(Math.min.apply(null, MT.map(function (m) { return m[0]; })) - 0.85, MT.reduce(function (t, m) { return t + m[1]; }, 0) / MT.length, 0) } : null,
      unseated: staff.filter(function (s) { return !placed[s.id]; }),
    };
  }

  // 이름표끼리 겹치면 ① 휴가 시간을 짧게 ② 자기 몸 위 이름표는 옆으로, 그 밖은 위(발밑 이름표는 아래)로 조금 옮긴다
  function separate(els) {
    function touch(p, q) {
      var a = p.el.getBoundingClientRect(), b = q.el.getBoundingClientRect();
      return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom ? { a: a, b: b } : null;
    }
    els.forEach(function (o, i) {
      for (var j = 0; j < i; j++) if (touch(o, els[j])) [o, els[j]].forEach(function (p) { if (p.short) p.tag.textContent = p.short; });
    });
    els.forEach(function (o, i) {
      for (var n = 0; n < 8; n++) {
        var t = null;
        for (var j = 0; j < i && !t; j++) t = touch(o, els[j]);
        if (!t) break;
        var a = t.a, b = t.b, z = a.height && o.el.offsetHeight ? a.height / o.el.offsetHeight : 1;   // 화면 배율(zoom)
        if (o.own) {
          o.dx = (o.dx || 0) + (a.left + a.right < b.left + b.right ? b.left - a.right - 2 : b.right - a.left + 2) / z;
          o.el.style.marginLeft = o.dx + 'px';
        } else {
          o.dy = (o.dy || 0) + (o.below ? (b.bottom - a.top + 2) : (b.top - a.bottom - 2)) / z;
          o.el.style.marginTop = o.dy + 'px';
        }
      }
    });
  }

  function mount(el, opt) {
    opt = opt || {};
    var data = opt.data, mode = opt.mode === 'list' ? 'list' : 'scene';
    var folded = !!opt.folded, note = '', alive = true, today = null, layout = null, meId = null, ver = 0, dlg = null, unsub = null, edit = null;
    injectCss();
    var root = h('div', 'ov'), body = h('div', 'ov');
    body.appendChild(h('div', 'ov-card ov-sub', '불러오는 중…'));
    add(clear(el), add(root, body));

    function find(id) { return ((today && today.staff) || []).filter(function (s) { return s.id === id; })[0] || null; }
    function errBox(e) {
      var c = h('div', 'ov-card'), b = h('button', 'ov-btn', '다시 불러오기');
      b.style.marginTop = '8px';
      b.onclick = start;
      return add(c, h('div', 'ov-err', (e && e.message) || '오늘 현황을 불러오지 못했습니다.'), b);
    }
    function load() {
      var v = ++ver;
      return data.getToday().then(function (d) {
        if (!alive || v !== ver) return;
        today = d; draw(); if (dlg) dlg.refresh();
      }, function (e) {
        if (!alive || v !== ver) return;
        if (!today) add(clear(body), errBox(e));      // 이미 보이는 값이 있으면 그대로 둔다
      });
    }
    function start() {
      var lay = mode === 'scene' ? data.getOfficeLayout().then(function (l) { return l; }, function () { return layout; }) : Promise.resolve(null);
      return lay.then(function (l) { if (!alive) return; layout = l; return load(); });
    }

    function row(s) {
      var b = h('button', 'ov-row'), i = h('i'), t = h('span'), n = h('b', '', fullName(s) + ' '), g = h('span', 'ov-tag', tagOf(s));
      i.style.background = offNow(s) ? OFF[3] : ST[stOf(s)][3]; if (offNow(s)) b.className += ' off'; g.style.color = tagColor(s);
      b.setAttribute('data-ov', 'r' + s.id);
      b.onclick = function () { open(s.id); };
      return add(b, i, add(t, add(n, g), h('small', '', whereOf(s))));
    }
    function section(title, count, list) {
      var g = h('div', 'ov-grid'), t = h('div', 'ov-h', title + ' ');
      list.forEach(function (s) { g.appendChild(row(s)); });
      return add(h('div', 'ov-card'), add(t, h('span', '', count + '명')), g);
    }
    function drawTop(parent) {
      var n = nowK(), cnt = {}, chips = h('div', 'ov-chips'), acts = h('div', 'ov-acts'), top = h('div', 'ov-top');
      today.staff.forEach(function (s) { var a = offNow(s) ? 'off' : stOf(s); cnt[a] = (cnt[a] || 0) + 1; });
      KEYS.concat(cnt.off ? ['off'] : []).forEach(function (a) {
        var t = ST[a] || OFF, c = h('div', 'ov-chip', t[0] + ' ');
        c.style.color = t[1]; c.style.background = t[2];
        chips.appendChild(add(c, h('b', '', String(cnt[a] || 0))));
      });
      if (edit) {                                      // 자리 옮기는 중에는 다른 단추를 숨긴다
        add(parent, add(top, h('div', 'ov-date', '자리배치 편집 중'))); return;
      }
      if (opt.canArrange && mode === 'scene' && layout && !folded) {
        var ar = h('button', 'ov-btn', '자리배치');
        ar.setAttribute('data-ov', 'arrange'); ar.onclick = function () { startEdit(ar); };
        acts.appendChild(ar);
      }
      if (meId && find(meId)) {
        var mine = h('button', 'ov-btn ov-me', '내 상태 바꾸기');
        mine.setAttribute('data-ov', 'me'); mine.onclick = function () { open(meId); };
        acts.appendChild(mine);
      }
      var fb = h('button', 'ov-btn', folded ? '펼치기 ▾' : '접기 ▴');
      fb.setAttribute('data-ov', 'fold'); fb.setAttribute('aria-expanded', folded ? 'false' : 'true');
      fb.onclick = function () { folded = !folded; draw(); if (opt.onFold) opt.onFold(folded); };
      acts.appendChild(fb);
      if (note) { var nt = h('div', 'ov-err', note); nt.setAttribute('role', 'alert'); add(parent, nt); }
      add(parent, add(top, h('div', 'ov-date', n.md.replace('/', '월 ') + '일 (' + WEEK[n.day] + ') · ' + (n.h < 12 ? '오전 ' : '오후 ') + (n.h % 12 || 12) + ':' + n.mi + ' 기준'), chips, acts));
    }
    // ── 자리배치 편집(사람만 옮김) ─────────────────────────────
    //   edit = { id, version, layout(고치는 사본), sel(고른 직원), said(안내), dirty, busy, err, conflict }
    function startEdit(btn) {
      if (edit || (btn && btn.disabled)) return;
      if (btn) btn.disabled = true;
      note = '';
      data.getOfficeLayoutForEdit().then(function (r) {   // 늘 지금 저장된 배치에서 시작한다
        if (!alive) return;
        if (!r) throw new Error('자리 배치가 없습니다.');
        layout = r.layout;
        edit = { id: r.id, version: r.version, layout: JSON.parse(JSON.stringify(r.layout)), hair: {}, sel: null, said: '옮길 직원을 누르세요.' };
        draw(); focusKey('cancel');
      }).catch(function (e) { if (alive) { edit = null; note = e.message; draw(); } });
    }
    function seatOf(uid) { return edit.layout.seats.filter(function (s) { return s.userId === uid; })[0] || null; }
    function put(s, uid) { s.userId = uid; s.avatar = (uid && edit.hair[uid]) || 'a'; }
    function pick(uid) {   // 직원을 누름: 고르기 · 다시 누르면 취소 · 고른 사람이 있으면 자리 바꾸기
      if (edit.busy) return;
      var a = edit.sel, who = find(uid), sa = a && seatOf(a), sb = seatOf(uid);
      edit.err = '';
      if (!a || (!sa && !sb)) { edit.sel = uid; edit.said = fullName(who) + ' — 앉을 책상이나 바꿀 직원을 누르세요.'; }
      else if (a === uid) { edit.sel = null; edit.said = '옮길 직원을 누르세요.'; }
      else {
        [sa, sb].forEach(function (s) { if (s) edit.hair[s.userId] = s.avatar; });
        if (sb) put(sb, a);
        if (sa) put(sa, uid);
        done(sa && sb ? fullName(find(a)) + ' ↔ ' + fullName(who) + ' 자리를 바꿨어요.'
          : fullName(find(sb ? a : uid)) + ' 앉힘 · ' + fullName(find(sb ? uid : a)) + ' 자리 미배정');
      }
      draw();
    }
    function sit(seatId) {   // 빈 책상을 누름
      if (edit.busy) return;
      var a = edit.sel, from = a && seatOf(a), to = edit.layout.seats.filter(function (s) { return s.seatId === seatId; })[0];
      if (!a) { edit.said = '먼저 옮길 직원을 누른 다음 책상을 누르세요.'; draw(); return; }
      if (from) { edit.hair[a] = from.avatar; put(from, null); }
      put(to, a); done(fullName(find(a)) + ' 자리를 옮겼어요.'); draw();
    }
    function unseat() {
      var a = edit.sel, s = a && seatOf(a);
      if (!s || edit.busy) return;
      edit.hair[a] = s.avatar; put(s, null); done(fullName(find(a)) + ' 자리를 비웠어요.'); draw(); focusKey('save');
    }
    function hairSwap() {
      var s = edit.sel && seatOf(edit.sel);
      if (!s || edit.busy) return;
      s.avatar = s.avatar === 'b' ? 'a' : 'b'; edit.dirty = true; edit.err = ''; draw();
    }
    function done(t) { edit.sel = null; edit.dirty = true; edit.err = ''; edit.said = t + ' 다 옮겼으면 「저장」을 누르세요.'; }
    function stopEdit() { if (edit && !edit.busy) { edit = null; draw(); focusKey('arrange'); } }
    function saveEdit() {
      if (!edit || edit.busy || !edit.dirty) return;
      edit.busy = true; edit.err = ''; draw();
      data.saveOfficeLayout({ id: edit.id, version: edit.version, layout: edit.layout }).then(function () {
        if (!alive) return;
        layout = edit.layout; edit = null; draw(); focusKey('arrange');
      }, function (e) {
        if (!alive) return;
        edit.busy = false; edit.conflict = !!e.conflict; edit.err = e.message; draw(); focusKey(edit.conflict ? 'redo' : 'save');
      });
    }
    function drawBar(parent) {
      var bar = h('div', 'ov-card ov-bar'), msg = h('div'), acts = h('div', 'ov-acts'), s = edit.sel && seatOf(edit.sel);
      function btn(key, text, fn, off, cls) {
        var b = h('button', 'ov-btn' + (cls ? ' ' + cls : ''), text);
        b.setAttribute('data-ov', key); b.disabled = !!off || !!edit.busy; b.onclick = fn; acts.appendChild(b);
      }
      var said = h('div', '', edit.said), er = h('div', 'ov-err', edit.err ? edit.err + (edit.conflict ? ' 덮어쓰지 않았어요. 새 배치에서 다시 옮겨 주세요.' : '') : '');
      said.setAttribute('aria-live', 'polite'); er.setAttribute('role', 'alert');
      if (s) { btn('unseat', '자리 비우기', unseat); btn('hair', '머리 모양 바꾸기', hairSwap); }
      btn('cancel', '취소', stopEdit);
      if (edit.conflict) btn('redo', '새 배치 불러오기', function () { edit = null; draw(); startEdit(); }, false, 'ov-me');
      else btn('save', edit.busy ? '저장하는 중…' : '저장', saveEdit, !edit.dirty, 'ov-me');
      add(parent, add(bar, add(msg, said, er), acts));
    }
    function drawEdit(parent) {   // 상태와 상관없이 모두 자기 자리에 앉혀 보여 준다
      var staff = today.staff.map(function (s) { return { id: s.id, name: s.name, position: s.position, team: s.team, status: 'office' }; });
      if (edit.sel && !find(edit.sel)) edit.sel = null;
      drawBar(parent);
      return drawScene(parent, buildScene(edit.layout, staff));
    }
    function drawScene(parent, sc) {
      var V = sc.view;
      var card = h('div', 'ov-card ov-scene' + (edit ? ' ov-editing' : '')), stage = h('div', 'ov-stage'), svg = doc.createElementNS(NS, 'svg');
      function pos(e, at) { e.style.left = (at[0] / V.width * 100) + '%'; e.style.top = (at[1] / V.height * 100) + '%'; }
      svg.setAttribute('viewBox', '0 0 ' + V.width + ' ' + V.height); svg.setAttribute('aria-hidden', 'true');
      sc.shapes.forEach(function (s) {
        var p = doc.createElementNS(NS, 'path');
        p.setAttribute('d', s.d); if (s.u) p.setAttribute('transform', 'scale(' + s.u + ')'); p.setAttribute('fill', s.fill); p.setAttribute('fill-opacity', s.op);
        p.setAttribute('stroke', s.line ? s.fill : 'none'); p.setAttribute('stroke-width', s.line ? 0.6 : 0); p.setAttribute('stroke-linejoin', 'round');
        svg.appendChild(p);
      });
      stage.appendChild(svg);
      sc.rooms.forEach(function (r) { var e = h('span', 'ov-rl', r.label); pos(e, r.at); stage.appendChild(e); });
      if (sc.more) { var mo = h('span', 'ov-more', '외 ' + sc.more.n + '명'); pos(mo, sc.more.at); stage.appendChild(mo); }
      var els = sc.labels.map(function (l) {
        if (edit) {
          var on = edit.sel === l.staff.id, eb = h('button', 'ov-lb edit' + (l.below ? ' below' : '') + (on ? ' sel' : ''), fullName(l.staff));
          pos(eb, l.at); eb.style.zIndex = l.z; eb.setAttribute('data-ov', 'l' + l.staff.id);
          if (l.seat.fixed) eb.disabled = true;
          eb.setAttribute('aria-pressed', on ? 'true' : 'false'); eb.onclick = function () { pick(l.staff.id); };
          stage.appendChild(eb);
          return { el: eb, below: l.below, own: l.own };
        }
        var s = l.staff, sel = dlg && dlg.id === s.id, b = h('button', 'ov-lb' + (l.away ? ' away' : '') + (offNow(s) ? ' off' : '') + (l.below ? ' below' : '') + (sel ? ' sel' : '')), t = h('span', 'ov-tag', tagOf(s));
        if (!sel) t.style.color = tagColor(s);
        pos(b, l.at); b.style.zIndex = l.z;
        b.setAttribute('data-ov', 'l' + s.id);
        b.setAttribute('aria-label', fullName(s) + ' ' + tagOf(s)); b.title = tagOf(s);
        b.onclick = function () { open(s.id); };
        stage.appendChild(add(b, h('span', '', fullName(s)), t));
        return { el: b, below: l.below, own: l.own, tag: t, short: shortTag(s) };
      });
      if (edit) {
        sc.free.forEach(function (l) {
          var b = h('button', 'ov-lb free' + (l.below ? ' below' : '') + (edit.sel ? ' on' : ''), edit.sel ? '여기로' : '빈자리');
          pos(b, l.at); b.style.zIndex = l.z; b.setAttribute('data-ov', 's' + l.seatId);
          b.setAttribute('aria-label', '빈자리 ' + l.seatId); b.onclick = function () { sit(l.seatId); };
          stage.appendChild(b); els.push({ el: b, below: l.below, own: l.own });
        });
        add(parent, add(card, add(h('div', 'ov-scroll'), stage), h('div', 'ov-hint', '직원을 누른 다음 책상을 누르면 옮겨요 · 다른 직원을 누르면 서로 바뀌어요 · 「저장」 전에는 아무에게도 바뀌지 않아요')));
        if (sc.unseated.length) {
          var un = h('div', 'ov-grid');
          sc.unseated.forEach(function (s) {
            var on = edit.sel === s.id, b = h('button', 'ov-row' + (on ? ' sel' : ''));
            b.setAttribute('data-ov', 'r' + s.id); b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.onclick = function () { pick(s.id); };
            un.appendChild(add(b, add(h('span'), h('b', '', fullName(s)), h('small', '', s.team || ''))));
          });
          add(parent, add(h('div', 'ov-card'), add(h('div', 'ov-h', '자리 미배정 '), h('span', '', sc.unseated.length + '명')), un));
        }
        return function () { separate(els); };
      }
      add(parent, add(card, add(h('div', 'ov-scroll'), stage), h('div', 'ov-hint', '이름표를 누르면 상세와 상태 바꾸기 창이 열려요 · 점선 이름표 = 지금 자리에 없음')));
      var away = today.staff.filter(function (s) { var a = stOf(s); return a !== 'office' && a !== 'meet'; });
      if (sc.unseated.length) add(parent, section('자리 미배정', sc.unseated.length, sc.unseated));
      if (away.length) add(parent, section('자리에 없는 사람', away.length, away));
      return function () { separate(els); };
    }
    function drawList(parent) {
      var teams = [], by = {};
      today.staff.forEach(function (s) { var t = s.team || '팀 없음'; if (!by[t]) { by[t] = []; teams.push(t); } by[t].push(s); });
      teams.forEach(function (t) { parent.appendChild(section(t, by[t].length, by[t])); });
    }
    function draw() {
      var act = doc.activeElement, key = act && body.contains(act) ? act.getAttribute('data-ov') : null;
      var old = body.querySelector('.ov-scroll'), left = old ? old.scrollLeft : 0, frag = h('div', 'ov'), after = null;
      drawTop(frag);
      try {
        if (edit) { var f3 = h('div', 'ov'); after = drawEdit(f3); frag.appendChild(f3); }
        else if (folded) { /* 머리 줄(인원·단추)만 */ }
        else if (mode === 'scene' && layout) { var f2 = h('div', 'ov'); after = drawScene(f2, buildScene(layout, today.staff)); frag.appendChild(f2); }
        else drawList(frag);
      } catch (e) {                                    // 배치 값이 잘못돼도 목록은 보인다
        if (global.console) console.warn('[office-view] 그림 대신 목록으로 표시', e);
        edit = null; after = null; drawList(frag);
      }
      root.replaceChild(frag, body); body = frag;
      if (after) { body.querySelector('.ov-scroll').scrollLeft = left; after(); }
      if (key) focusKey(key);
    }
    function focusKey(key) {
      var all = body.querySelectorAll('[data-ov]');
      for (var i = 0; i < all.length; i++) if (all[i].getAttribute('data-ov') === key) { all[i].focus({ preventScroll: true }); return; }
    }

    // ── 상태 창 ─────────────────────────────────────────────
    function open(id) {
      if (dlg) dlg.close();
      var s0 = find(id);
      if (!s0) return;
      var act = doc.activeElement, backKey = act ? act.getAttribute('data-ov') : null;
      var form = { status: null, dest: '', date: '', time: '' }, busy = false, logVer = 0;
      var back = h('div', 'ov-ov'), box = h('div', 'ov-dlg'), sub = h('div', 'ov-sub'), name = h('div', 'ov-name'), x = h('button', 'ov-btn', '닫기');
      var nowBox = h('div', 'ov-now'), by = h('div', 'ov-sub'), opts = h('div', 'ov-opts'), note = h('div', 'ov-sub'), fields = h('div', 'ov-fields'), err = h('div', 'ov-err'), save = h('button', 'ov-btn ov-save'), logs = h('div');
      logs.style.cssText = 'display:flex;flex-direction:column;gap:4px';
      err.setAttribute('role', 'alert');
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', fullName(s0) + ' 상태'); box.tabIndex = -1;
      var acts = h('div'); acts.appendChild(save);
      add(box, add(h('div', 'ov-dh'), add(h('div'), sub, name), x), nowBox, by,
        h('div', 'ov-sub ov-sec', '상태 바꾸기 · 다른 직원 상태도 바꿀 수 있어요'), opts, note, fields, err, acts,
        add(h('div', 'ov-sec ov-h'), doc.createTextNode('오늘 변경 기록 '), h('span', '', '이 직원의 근무시간 중에 바뀐 것만 남아요')), logs);
      root.appendChild(add(back, box));

      function allDay(s) { return s.status === 'leave' && !s.leaveFrom; }
      function fill(s, status) {   // 지금 그 상태면 있는 값으로 채운다
        var same = s.status === status, r = same && s.returnAt ? k(s.returnAt) : null;
        form.status = status;
        form.dest = same ? (s.destination || '') : (status === 'meet' && layout && layout.meeting && layout.meeting.name) || (status === 'meet' ? '회의실' : '');
        form.date = r ? r.ymd : (status === 'trip' ? nowK().ymd : '');
        form.time = r ? r.hm : (status === 'trip' ? s.workTo || '18:00' : '');
      }
      function info() {
        var s = find(id) || s0;
        s0 = s;
        sub.textContent = s.team || ''; name.textContent = fullName(s);
        var b = h('span', 'ov-bub', s.status === 'leave' ? '휴가 중' : offNow(s) ? OFF[0] : ST[stOf(s)][0]), bc = offNow(s) ? OFF : ST[stOf(s)];
        b.style.color = bc[1]; b.style.background = bc[2];
        add(clear(nowBox), b, h('span', '', whereOf(s)));
        by.textContent = (s.status === 'leave' ? '연차관리에서 자동 반영 · ' : '')
          + (s.updatedAt ? '마지막 변경: ' + (s.updatedByName === s.name ? '본인' : (s.updatedByName || '알 수 없음')) + ' · ' + whenText(s.updatedAt) : '직접 바꾼 적 없음');
        var lock = allDay(s) || !s.canEdit;
        clear(opts);
        KEYS.forEach(function (a) {
          var o = h('button', 'ov-btn', ST[a][0]), on = form.status === a;
          o.disabled = a === 'leave' || lock || busy;
          o.setAttribute('aria-pressed', on ? 'true' : 'false');
          o.setAttribute('data-st', a);
          if (on) o.style.cssText = 'border-color:' + ST[a][1] + ';color:' + ST[a][1] + ';background:' + ST[a][2] + ';font-weight:700';
          o.onclick = function () { fill(s0, a); err.textContent = ''; info(); inputs(); opts.querySelector('[data-st="' + a + '"]').focus(); };
          opts.appendChild(o);
        });
        note.textContent = allDay(s) ? '종일 휴가라 바꿀 수 없어요 · 휴가는 연차관리에서만 바뀌어요'
          : (s.status === 'leave' ? '지금 바꾸면 휴가 시간이 끝난 뒤부터 보여요 · ' : '') + '휴가는 연차관리에서 자동으로 바뀌어요 · 복귀 시각이 지나면 사무실로 바뀌어요';
        save.textContent = busy ? '저장하는 중…' : (id === meId ? '내 상태 저장' : fullName(s) + ' 상태 저장');
        save.disabled = busy || lock || !form.status || form.status === 'leave';
      }
      function field(label, type, key, ph) {
        var l = h('label', key === 'dest' ? 'w' : '', label), i = h('input');
        i.type = type; i.value = form[key]; if (ph) i.placeholder = ph; if (key === 'dest') i.maxLength = 100;
        i.oninput = function () { form[key] = i.value; };
        return add(l, i);
      }
      function timeField(label, step) {   // 시·분을 고른다(분은 step 분 단위, 이미 든 값이 단위에 안 맞으면 그 값도 넣는다)
        var l = h('div', 'ov-tf'), cap = h('div', 'ov-sub', label), w = h('div', 'ov-times'), cur = form.time.split(':');
        function sel(name, list, v) {
          var s = h('select');
          s.setAttribute('aria-label', label + ' ' + name);
          s.appendChild(h('option', '', name)).value = '';
          list.forEach(function (x) { s.appendChild(h('option', '', x + name)).value = x; });
          s.value = v || '';
          return s;
        }
        function nums(n, by, extra) {
          var o = [];
          for (var i = 0; i < n; i++) { var x = (i < 10 ? '0' : '') + i; if (i % by === 0 || x === extra) o.push(x); }
          return o;
        }
        var H = sel('시', nums(24, 1), cur[0]), M = sel('분', nums(60, step, cur[1]), cur[1]);
        H.onchange = function () { if (!H.value) M.value = ''; else if (!M.value) M.value = '00'; form.time = H.value ? H.value + ':' + M.value : ''; };
        M.onchange = function () { if (!M.value) M.value = H.value ? '00' : ''; form.time = H.value ? H.value + ':' + M.value : ''; };
        l.style.cssText = 'flex:1 1 150px;min-width:0;display:flex;flex-direction:column;gap:3px';
        return add(l, cap, add(w, H, M));
      }
      function inputs() {
        var a = form.status;
        clear(fields);
        if (a !== 'out' && a !== 'meet' && a !== 'trip') return;
        add(fields, field(a === 'meet' ? '장소' : '목적지', 'text', 'dest', a === 'meet' ? '예: 회의실' : '예: 현장 이름'));
        if (a === 'trip') add(fields, field('복귀 예정 날짜 (필수)', 'date', 'date'), timeField('복귀 예정 시각 (필수)', 10));
        else add(fields, timeField(a === 'meet' ? '끝나는 시각 (선택)' : '복귀 예정 시각 (선택)', 10));
      }
      function loadLog() {
        var v = ++logVer;
        data.getStatusLog(id, today.date).then(function (list) {
          if (!dlg || dlg.id !== id || v !== logVer) return;
          clear(logs);
          if (!list.length) { logs.appendChild(h('div', 'ov-sub', '오늘 바뀐 기록이 없어요')); return; }
          list.forEach(function (l) {
            var t = ST[l.status] ? ST[l.status][0] : l.status, d = l.status === 'office' ? '' : ' · ' + placeText(l.status, l.destination, l.returnAt);
            var line = h('span', '', t + d + ' ');
            add(logs, add(h('div', 'ov-log'), h('time', '', k(l.changedAt).hm), add(line, h('span', '', '· ' + (l.changedById === l.userId ? '본인' : iga(l.changedByName || '알 수 없는 사람') + ' 바꿈')))));
          });
        }, function (e) { if (dlg && dlg.id === id && v === logVer) add(clear(logs), h('div', 'ov-err', e.message)); });
      }
      function close() {
        if (!dlg) return;
        dlg = null; doc.removeEventListener('keydown', onKey, true);
        root.removeChild(back);
        if (alive) { draw(); if (backKey) focusKey(backKey); }
      }
      function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
        if (e.key !== 'Tab') return;
        var f = [].filter.call(box.querySelectorAll('button,input,select'), function (n) { return !n.disabled; }), a = f[0], z = f[f.length - 1];
        if (!box.contains(doc.activeElement)) { e.preventDefault(); a.focus(); }
        else if (e.shiftKey && (doc.activeElement === a || doc.activeElement === box)) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && doc.activeElement === z) { e.preventDefault(); a.focus(); }
      }
      save.onclick = function () {
        if (busy) return;
        var a = form.status, p = { status: a };
        if (a !== 'office') {
          p.destination = form.dest;
          if (a === 'trip') {
            if (!form.date || !form.time) { err.textContent = '출장은 복귀 예정 날짜와 시각을 넣어 주세요.'; return; }
            p.returnAt = form.date + 'T' + form.time;
          } else p.returnAt = form.time ? nowK().ymd + 'T' + form.time : null;
        }
        busy = true; err.textContent = ''; info();
        data.setStatus(id, p).then(function () { busy = false; if (alive) { if (dlg && dlg.id === id) close(); load(); } },
          function (e) { busy = false; if (alive && dlg && dlg.id === id) { info(); err.textContent = e.message; save.focus(); } });
      };
      x.onclick = close;
      back.onmousedown = function (e) { if (e.target === back) close(); };
      doc.addEventListener('keydown', onKey, true);
      dlg = { id: id, close: close, refresh: function () {   // 실시간 갱신: 넣던 값·초점은 그대로, 위쪽 정보와 기록만
        var f = doc.activeElement, st = f && opts.contains(f) ? f.getAttribute('data-st') : null;
        info(); if (st) opts.querySelector('[data-st="' + st + '"]').focus();
        loadLog();
      } };
      if (stOf(s0) !== 'leave') fill(s0, stOf(s0));
      info(); inputs(); loadLog(); draw(); box.focus();
    }

    data.getMe().then(function (m) { meId = m.id; if (alive && today) draw(); }, function () { /* 저장 단추 글자에만 쓴다 */ });
    start();
    unsub = data.subscribe(function (ev) { if (alive && ev && ev.type === 'today') start(); });   // 자리 배치도 다시 읽는다(다른 사람이 저장)
    return function destroy() {
      if (!alive) return;
      if (dlg) { alive = false; dlg.close(); }
      alive = false;
      if (unsub) unsub();
      if (root.parentNode) root.parentNode.removeChild(root);
    };
  }

  global.OfficeView = Object.freeze({ mount: mount, buildScene: buildScene });
})(typeof window !== 'undefined' ? window : this);
