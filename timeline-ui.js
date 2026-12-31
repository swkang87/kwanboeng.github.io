/* timeline-ui.js — 용역 「진행현황」 · 「타임라인」 화면 부품 (전역 TimelineUI, Babel 없이 React.createElement)
 *   TimelineUI.open(sb, project)  용역 하나의 진행현황 창(PC 오른쪽 창 · 휴대폰 전체 화면). project = { id, name, mgmt_no, sub }
 *   TimelineUI.Page               타임라인(timeline.html) — 직원별 · 날짜별 탭
 * 자료 = DB 함수 timeline_project · timeline_person · timeline_month · timeline_staff · timeline_update (docs/timeline/sql).
 * 직원이 쓰는 곳은 「프로젝트 대화」뿐 — 여기는 보는 화면(정리된 줄만 PM·관리팀이 고침). 이름·종류 = config TIMELINE.
 * 이 파일을 고치면 부르는 HTML 의 ?v= 도 올릴 것.
 */
(function (global) {
  'use strict';
  var CFG = (global.APP_CONFIG && global.APP_CONFIG.TIMELINE) || {};
  var LABEL = CFG.PROJECT_LABEL || '진행현황';
  var PERSON_LABEL = CFG.PERSON_LABEL || '타임라인';
  var AUTO = CFG.AUTO_LABEL || '자동';
  var KINDS = CFG.KINDS || [{ key: 'admin', label: '행정' }];
  var RAW = CFG.RAW_LABEL || '미정리';
  var AWAY = CFG.AWAY_LABELS || { trip: '출장', out: '외근', leave: '휴가' };   // 타임라인에만
  var RECHECK = CFG.RECHECK_LABEL || '다시 확인';
  var VIEW_KEY = ((global.APP_CONFIG && APP_CONFIG.SESSION_PREFIX) || 'app') + '_timeline_view';

  function enabled() { return !!CFG.ENABLED; }
  function kindLabel(k) { for (var i = 0; i < KINDS.length; i++) if (KINDS[i].key === k) return KINDS[i].label; return k; }
  function chatLabel() { return Sysbar.chatLabel ? Sysbar.chatLabel() : '프로젝트 대화'; }
  function md(d) { return parseInt(d.slice(5, 7), 10) + '. ' + parseInt(d.slice(8, 10), 10); }
  function dateText(r) {
    if (!r.end) return md(r.date);
    return md(r.date) + '~' + (r.end.slice(0, 7) === r.date.slice(0, 7) ? parseInt(r.end.slice(8, 10), 10) : md(r.end));
  }
  // 출장·외근 = 행선지, 휴가 = 종류와 일수(하루가 안 되면 시각)
  function awayText(x) {
    if (x.kind !== 'leave') return x.content || '(행선지 안 적음)';
    var d = Number(x.days), nm = x.type === '연차' && d === 0.5 ? '반차' : x.type === '연차' && d === 0.25 ? '반반차' : x.type;
    return d < 1 ? nm + (x.from && x.to ? ' ' + x.from + '~' + x.to : '') : nm + ' ' + d + '일';
  }
  // 정리된 줄 + 정리 전 글을 한 줄로(최신순)
  function merge(d) {
    var a = (d.raw || []).map(function (x) { return Object.assign({ raw: true }, x); }).concat(d.rows || [], (d.away || []).map(function (x) { return Object.assign({ away: true }, x, { content: awayText(x) }); }));
    return a.map(function (x, i) { return { x: x, i: i }; })
      .sort(function (p, q) { return p.x.date < q.x.date ? 1 : p.x.date > q.x.date ? -1 : p.i - q.i; }).map(function (o) { return o.x; });
  }
  function rawText(r) {
    var f = r.files && r.files.length ? '파일: ' + r.files.join(', ') : '';
    return r.content ? (f ? r.content + '\n' + f : r.content) : f;
  }

  var CSS = '.tl-ov{position:fixed;inset:0;z-index:185;background:rgba(15,23,42,.35);display:flex;justify-content:flex-end;}'
    + '.tl-dr{background:#fff;width:860px;max-width:100%;height:100%;overflow:auto;box-shadow:-6px 0 24px rgba(15,23,42,.18);outline:none;}'
    + '.tl{color:#1a1d24;font-size:14px;line-height:1.55;}'
    + '.tl-hd{position:sticky;top:0;z-index:3;background:#fff;padding:18px 24px 12px;display:flex;gap:12px;align-items:flex-start;}'
    + '.tl-hd h2{font-size:19px;font-weight:800;margin:0;line-height:1.35;}'
    + '.tl-sub{color:#5b6472;font-size:13px;margin-top:2px;overflow-wrap:anywhere;}'
    + '.tl-x{margin-left:auto;flex-shrink:0;border:0;background:none;font-size:22px;line-height:1;color:#5b6472;cursor:pointer;width:36px;height:36px;font-family:inherit;}'
    + '.tl-bar{display:flex;align-items:center;gap:14px;padding:0 24px 12px;flex-wrap:wrap;}'
    + '.tl-tg{display:inline-flex;border:1px solid #1a1d24;}'
    + '.tl-tg button{border:0;background:#fff;color:#1a1d24;font:inherit;font-size:13px;padding:5px 14px;cursor:pointer;white-space:nowrap;}'
    + '.tl-tg button.on{background:#1a1d24;color:#fff;}'
    + '.tl-lnk{border:0;background:none;padding:0;font:inherit;font-size:13px;color:#1a1d24;text-decoration:underline;text-underline-offset:3px;cursor:pointer;white-space:nowrap;}'
    + '.tl-note{color:#5b6472;font-size:13px;}'
    + '.tl-body{padding:0 24px 32px;}'
    + '.tl-t{width:100%;border-collapse:collapse;table-layout:fixed;border-top:2px solid #1a1d24;}'
    + '.tl-t th{background:#f2f3f5;border-bottom:1px solid #1a1d24;text-align:left;font-weight:700;font-size:13px;padding:7px 8px;white-space:nowrap;}'
    + '.tl-t td{border-bottom:1px solid #dcdfe4;padding:8px;vertical-align:top;overflow-wrap:anywhere;}'
    + '.tl-t .c{white-space:pre-wrap;}.tl-t .d{white-space:nowrap;font-variant-numeric:tabular-nums;}'
    + '.tl-t tr.raw td,.tl-ck{color:#8a4b00;}'
    + '.tl-t tr.yr td{background:#fff;font-weight:700;color:#5b6472;padding:12px 8px 5px;font-size:13px;}'
    + '.tl-ck{font-size:12px;margin-left:6px;white-space:nowrap;}'
    + '.tl-ed{border:0;background:none;padding:0 0 0 8px;font:inherit;font-size:12px;color:#5b6472;text-decoration:underline;cursor:pointer;white-space:nowrap;}'
    + '.tl-gw{overflow-x:auto;}'
    + '.tl-g{width:100%;min-width:680px;border-collapse:collapse;table-layout:fixed;font-size:13px;}'
    + '.tl-g th,.tl-g td{border:1px solid #c5cad2;padding:7px;vertical-align:top;overflow-wrap:anywhere;}'
    + '.tl-g th{background:#eef0f3;font-weight:700;}'
    + '.tl-g td:first-child,.tl-g th:first-child{position:sticky;left:0;background:#fff;text-align:center;font-weight:700;white-space:nowrap;}'
    + '.tl-g th:first-child{background:#eef0f3;}.tl-g .w{color:#5b6472;font-size:12px;}.tl-g .e+.e{margin-top:8px;}'
    + '.tl-g tr.yr td{text-align:left;color:#5b6472;}'
    + '.tl-h3{font-size:14px;font-weight:700;color:#8a4b00;margin:22px 0 8px;}'
    + '.tl-em{padding:36px 8px;text-align:center;color:#5b6472;border-top:2px solid #1a1d24;border-bottom:1px solid #dcdfe4;}'
    + '.tl-er{padding:14px;border:1px solid #b42318;color:#b42318;margin-bottom:12px;}'
    + '.tl-f{border:1px solid #1a1d24;padding:14px;background:#fafbfc;}'
    + '.tl-f label{display:block;font-size:12px;font-weight:700;color:#5b6472;margin-bottom:3px;}'
    + '.tl-f input,.tl-f select,.tl-f textarea,.tl-sel{font:inherit;font-size:14px;border:1px solid #aab1bc;border-radius:3px;padding:6px 8px;background:#fff;color:#1a1d24;max-width:100%;}'
    + '.tl-f textarea{width:100%;min-height:64px;resize:vertical;}'
    + '.tl-fr{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px;}'
    + '.tl-pp{display:flex;flex-wrap:wrap;gap:4px 14px;}.tl-pp label{display:inline-flex;align-items:center;gap:5px;font-size:14px;font-weight:400;color:#1a1d24;margin:0;cursor:pointer;}.tl-pp input{width:auto;padding:0;}'
    + '.tl-fb{display:flex;gap:8px;align-items:center;flex-wrap:wrap;}'
    + '.tl-b{font:inherit;font-size:14px;border:1px solid #1a1d24;background:#fff;color:#1a1d24;padding:7px 16px;border-radius:3px;cursor:pointer;white-space:nowrap;}'
    + '.tl-b.p{background:#1a1d24;color:#fff;}.tl-b:disabled{opacity:.5;cursor:default;}'
    + '.tl-go{display:inline-block;margin-top:3px;border:0;background:none;padding:0;font:inherit;font-size:11px;font-weight:600;color:#1a1d24;text-decoration:underline;text-underline-offset:2px;cursor:pointer;white-space:nowrap;}'
    + '.tl-pg{max-width:1060px;margin:0 auto;background:#fff;min-height:60vh;padding-bottom:40px;}'
    + '.tl-pg .tl-hd{position:static;}'
    // 휴대폰 상단 막대(z 300)가 창 머리와 닫기 단추를 가리지 않게 그 위로, 서랍 메뉴(955)보다는 아래
    + 'html.sys-m .tl-ov{z-index:950;}.tl .tl-t td{font-size:14px;word-break:keep-all;overflow-wrap:anywhere;}'
    + 'html.sys-m .tl-hd{padding:14px 14px 10px;}html.sys-m .tl-bar{padding:0 14px 10px;}html.sys-m .tl-body{padding:0 14px calc(28px + env(safe-area-inset-bottom));}'
    + 'html.sys-m .tl-hd{padding-top:calc(14px + env(safe-area-inset-top));}html.sys-m .tl-pg .tl-hd{padding-top:14px;}'
    + 'html.sys-m .tl-x{width:44px;height:44px;margin-top:-8px;}html.sys-m .tl-tg button{min-height:40px;}html.sys-m .tl-b{min-height:44px;}'
    + 'html.sys-m .tl-t th,html.sys-m .tl-t td{padding:8px 5px;}html.sys-m .tl-go{font-size:13px;padding:6px 0;}'
    + 'html.sys-m .tl-f input,html.sys-m .tl-f select,html.sys-m .tl-f textarea,html.sys-m .tl-sel{font-size:16px;}'
    + '.tl-tabs{display:flex;gap:22px;margin:0 24px;padding-top:14px;border-bottom:1px solid #c5cad2;}'
    + '.tl-tabs button{border:0;border-bottom:2px solid transparent;margin-bottom:-1px;background:none;font:inherit;font-size:15px;color:#5b6472;padding:6px 2px 9px;cursor:pointer;}'
    + '.tl-tabs button.on{color:#1a1d24;font-weight:700;border-bottom-color:#1a1d24;}'
    + '.tl-day{display:grid;grid-template-columns:232px minmax(0,1fr);gap:26px;align-items:start;padding:18px 24px 32px;}'
    + '.tl-dn{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}.tl-dn h2{font-size:20px;font-weight:800;margin:0 6px;white-space:nowrap;font-variant-numeric:tabular-nums;}'
    + '.tl-n{font:inherit;font-size:13px;border:1px solid #aab1bc;border-radius:3px;background:#fff;color:#1a1d24;padding:5px 11px;cursor:pointer;white-space:nowrap;}.tl-n:disabled{opacity:.4;cursor:default;}'
    + '.tl-dc{color:#5b6472;font-size:13px;margin:6px 0 12px;}.tl-w{color:#5b6472;font-size:12px;margin-left:6px;white-space:nowrap;}'
    + '.tl-cal .h{display:flex;justify-content:space-between;align-items:center;font-weight:700;padding-bottom:6px;}'
    + '.tl-cal .h button{border:0;background:none;font:inherit;font-size:18px;line-height:1;width:32px;height:32px;color:#1a1d24;cursor:pointer;}.tl-cal button:disabled{opacity:.35;cursor:default;}'
    + '.tl-cal table{width:100%;border-collapse:collapse;table-layout:fixed;text-align:center;}.tl-cal th{font-weight:400;font-size:12px;color:#5b6472;padding:4px 0;border-top:1px solid #dcdfe4;}'
    + '.tl-cal td{padding:0;border-top:1px solid #dcdfe4;}.tl-cal td button{display:block;width:100%;height:40px;border:0;background:none;font:inherit;font-size:13px;line-height:1.25;color:#1a1d24;padding:3px 0;cursor:pointer;font-variant-numeric:tabular-nums;}'
    + '.tl-cal td button:hover:enabled{background:#f2f3f5;}.tl-cal i{display:block;font-style:normal;font-size:11px;min-height:14px;color:#5b6472;}'
    + '.tl-cal .sun{color:#b42318;}.tl-cal td .tod{font-weight:800;text-decoration:underline;text-underline-offset:2px;}.tl-cal td button.on,.tl-cal td button.on:hover{background:#1a1d24;color:#fff;}.tl-cal .on i{color:#fff;}'
    + '.tl-ml{border-top:2px solid #1a1d24;}.tl-mr{display:grid;grid-template-columns:52px minmax(0,1fr);border-bottom:1px solid #dcdfe4;padding:10px 0;}.tl-mr b{font-size:13px;}.tl-mr .c{white-space:pre-wrap;overflow-wrap:anywhere;}'
    + '.tl-mr .s{font-size:13px;color:#5b6472;margin-top:2px;}.tl-mr.raw b,.tl-mr.raw .c{color:#8a4b00;}.tl-mr .tl-lnk{text-align:left;white-space:normal;color:inherit;text-decoration-color:#aab1bc;padding:2px 0;}'
    + 'html.sys-m .tl-tabs{margin:0 14px;padding-top:6px;}html.sys-m .tl-tabs button{min-height:44px;}html.sys-m .tl-day{display:block;padding:12px 14px calc(28px + env(safe-area-inset-bottom));}'
    + 'html.sys-m .tl-dn{flex-wrap:nowrap;justify-content:space-between;gap:6px;}html.sys-m .tl-dn h2{font-size:17px;margin:0;}html.sys-m .tl-n{min-height:44px;min-width:44px;}html.sys-m .tl-cal{margin:12px 0 4px;}'
    + 'html.sys-m .tl-cal td button{height:46px;font-size:15px;}html.sys-m .tl-cal .h button{width:44px;height:44px;}'
    + '@media print{.tl-ov,.tl-go{display:none!important;}}';
  function css() {
    if (document.getElementById('tl-css')) return;
    var s = document.createElement('style'); s.id = 'tl-css'; s.textContent = CSS; document.head.appendChild(s);
  }

  // 연도가 바뀌는 자리에 연도 줄(한 해뿐이고 올해면 없음)
  function withYears(list) {
    var ys = {}, out = [], y = null, now = String(new Date().getFullYear());
    list.forEach(function (r) { ys[r.date.slice(0, 4)] = 1; });
    var k = Object.keys(ys), show = k.length > 1 || (k.length === 1 && k[0] !== now);
    list.forEach(function (r) { var v = r.date.slice(0, 4); if (show && v !== y) out.push({ year: v }); y = v; out.push(r); });
    return out;
  }

  // 대장형. person = 직원별(담당 대신 용역 칸)
  function Ledger(p) {
    var h = React.createElement, m = Sysbar.isMobile(), person = p.person;
    var list = p.years === false ? p.list : withYears(p.list);
    var W = person ? (m ? [74, 92, 54, null] : [84, 270, 70, null]) : (m ? [74, 54, null, 64] : [84, 70, null, 150]);
    var H = person ? ['일자', '용역', '구분', '내용'] : ['일자', '구분', '내용', '담당'];
    return h('table', { className: 'tl-t' },
      h('colgroup', null, W.map(function (w, i) { return h('col', { key: i, style: w ? { width: w } : null }); })),
      h('thead', null, h('tr', null, H.map(function (x) { return h('th', { key: x }, x); }))),
      h('tbody', null, list.map(function (r) {
        if (r.year) return h('tr', { key: 'y' + r.year, className: 'yr' }, h('td', { colSpan: 4 }, r.year + '년'));
        if (p.editId === r.id) return h('tr', { key: r.id }, h('td', { colSpan: 4, style: { padding: '8px 0' } }, p.editor(r)));
        var kind = h('td', { key: 'k' }, r.raw ? RAW : r.away ? (AWAY[r.kind] || r.kind) : kindLabel(r.kind));
        var body = h('td', { key: 'c', className: 'c' }, r.raw ? rawText(r) : r.content,
          r.check ? h('span', { className: 'tl-ck' }, RECHECK) : null,
          !r.raw && p.onEdit ? h('button', { className: 'tl-ed', onClick: function () { p.onEdit(r.id); } }, '고치기') : null);
        return h('tr', { key: r.id, className: r.raw ? 'raw' : null },
          h('td', { className: 'd' }, dateText(r)),
          person ? h('td', null, r.away ? null : h('button', { className: 'tl-lnk', style: { textAlign: 'left', whiteSpace: 'normal', color: 'inherit', textDecorationColor: '#aab1bc' },
            onClick: function () { p.onProject(r); } }, (r.no ? r.no + ' ' : '') + r.project)) : null,
          kind, body, person ? null : h('td', null, (r.names || []).join(', ')));
      })));
  }

  // 공정표형: 구분을 칸으로. config 에 없는 구분이 있으면 끝에 칸을 더한다
  function Grid(p) {
    var h = React.createElement, cols = KINDS.slice(), byDate = [], idx = {};
    p.list.forEach(function (r) {
      if (!cols.some(function (c) { return c.key === r.kind; })) cols.push({ key: r.kind, label: r.kind });
      var k = r.date + '|' + (r.end || '');
      if (!idx[k]) { idx[k] = { date: r.date, end: r.end, items: [] }; byDate.push(idx[k]); }
      idx[k].items.push(r);
    });
    return h('div', { className: 'tl-gw' }, h('table', { className: 'tl-g' },
      h('colgroup', null, h('col', { style: { width: 82 } }), cols.map(function (c) { return h('col', { key: c.key }); })),
      h('thead', null, h('tr', null, h('th', null, '일자'), cols.map(function (c) { return h('th', { key: c.key }, c.label); }))),
      h('tbody', null, withYears(byDate).map(function (g) {
        if (g.year) return h('tr', { key: 'y' + g.year, className: 'yr' }, h('td', { colSpan: cols.length + 1 }, g.year + '년'));
        return h('tr', { key: g.date + g.end }, h('td', null, dateText(g)), cols.map(function (c) {
          return h('td', { key: c.key }, g.items.filter(function (r) { return r.kind === c.key; }).map(function (r) {
            return h('div', { key: r.id, className: 'e' }, r.content, r.check ? h('span', { className: 'tl-ck' }, RECHECK) : null,
              h('div', { className: 'w' }, (r.names || []).join(', ')));
          }));
        }));
      }))));
  }

  // 정리된 줄 고치기(PM · 관리팀)
  function Editor(p) {
    var h = React.createElement, r = p.row;
    var a = React.useState({ date: r.date, end: r.end || '', kind: r.kind, content: r.content, people: r.people || [], text: r.people_text || '' }), f = a[0], setF = a[1];
    var b = React.useState(''), err = b[0], setErr = b[1];
    var c = React.useState(false), busy = c[0], setBusy = c[1];
    var d = React.useState(false), ask = d[0], setAsk = d[1];
    function set(k, v) { var o = {}; o[k] = v; setF(Object.assign({}, f, o)); }
    // 목록에 없는 사람(퇴사 등)도 이름과 함께 남긴다
    var staff = p.staff.slice();
    (r.people || []).forEach(function (id, i) { if (!staff.some(function (s) { return s.id === id; })) staff.push({ id: id, name: (r.names || [])[i] || '(직원)' }); });
    function send(hide) {
      if (!hide) {
        if (!f.date) { setErr('일자를 넣어 주세요.'); return; }
        if (f.end && f.end < f.date) { setErr('끝난 날이 시작한 날보다 빨라요.'); return; }
        if (!f.content.trim()) { setErr('내용을 넣어 주세요.'); return; }
      }
      setBusy(true); setErr('');
      p.sb.rpc('timeline_update', { p_id: r.id, p_date: f.date || null, p_end: f.end || null, p_kind: f.kind, p_content: f.content,
        p_people: f.people, p_people_text: f.text, p_hide: !!hide }).then(function (res) {
        setBusy(false);
        if (res.error) { setErr(Sysbar.describeError(res.error)); return; }
        p.onDone();
      }, function (x) { setBusy(false); setErr(Sysbar.describeError(x)); });
    }
    return h('div', { className: 'tl-f' },
      h('div', { className: 'tl-fr' },
        h('div', null, h('label', null, '일한 날'), h('input', { type: 'date', value: f.date, onChange: function (e) { set('date', e.target.value); } })),
        h('div', null, h('label', null, '끝난 날(여러 날이면)'), h('input', { type: 'date', value: f.end, onChange: function (e) { set('end', e.target.value); } })),
        h('div', null, h('label', null, '구분'), h('select', { value: f.kind, onChange: function (e) { set('kind', e.target.value); } },
          KINDS.concat(KINDS.some(function (k) { return k.key === r.kind; }) ? [] : [{ key: r.kind, label: r.kind }]).map(function (k) { return h('option', { key: k.key, value: k.key }, k.label); })))),
      h('div', { style: { marginBottom: 12 } }, h('label', null, '내용'), h('textarea', { value: f.content, maxLength: 500, onChange: function (e) { set('content', e.target.value); } })),
      h('div', { style: { marginBottom: 12 } }, h('label', null, '담당 · 동행'), h('div', { className: 'tl-pp' }, staff.map(function (s) {
        var on = f.people.indexOf(s.id) >= 0;
        return h('label', { key: s.id }, h('input', { type: 'checkbox', checked: on, onChange: function () {
          set('people', on ? f.people.filter(function (x) { return x !== s.id; }) : f.people.concat([s.id])); } }), s.name);
      })), h('input', { value: f.text, maxLength: 100, placeholder: '직원이 아닌 사람', style: { marginTop: 8, width: 240 }, onChange: function (e) { set('text', e.target.value); } })),
      err ? h('div', { className: 'tl-er', role: 'alert' }, err) : null,
      ask ? h('div', { className: 'tl-fb' }, h('span', null, '이 줄을 ' + LABEL + '에서 뺄까요? 대화 글은 그대로 남아요.'),
              h('button', { className: 'tl-b p', disabled: busy, onClick: function () { send(true); } }, '빼기'),
              h('button', { className: 'tl-b', disabled: busy, onClick: function () { setAsk(false); } }, '그대로 두기'))
          : h('div', { className: 'tl-fb' }, h('button', { className: 'tl-b p', disabled: busy, onClick: function () { send(false); } }, busy ? '저장 중…' : '저장'),
              h('button', { className: 'tl-b', disabled: busy, onClick: p.onCancel }, '취소'),
              h('button', { className: 'tl-lnk', style: { marginLeft: 'auto' }, disabled: busy, onClick: function () { setAsk(true); } }, LABEL + '에서 빼기')));
  }

  function ProjectDrawer(p) {
    var h = React.createElement, pj = p.project;
    var a = React.useState(null), data = a[0], setData = a[1];
    var b = React.useState(''), err = b[0], setErr = b[1];
    var c = React.useState(function () { try { return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'ledger'; } catch (e) { return 'ledger'; } }), view = c[0], setView = c[1];
    var d = React.useState(null), editId = d[0], setEditId = d[1];
    var e = React.useState([]), staff = e[0], setStaff = e[1];
    var box = React.useRef(null);
    function load() {
      return p.sb.rpc('timeline_project', { p_project: pj.id }).then(function (r) {
        if (r.error) { setErr(Sysbar.describeError(r.error)); return; }
        setErr(''); setData(r.data || { rows: [], raw: [] });
      }, function (x) { setErr(Sysbar.describeError(x)); });
    }
    React.useEffect(function () { load(); if (box.current) box.current.focus(); }, []);
    function edit(id) {
      setEditId(id);
      if (!staff.length) p.sb.rpc('timeline_staff').then(function (r) { if (!r.error) setStaff(r.data || []); });
    }
    function pick(v) { setView(v); setEditId(null); try { localStorage.setItem(VIEW_KEY, v); } catch (x) {} }
    var raw = data ? merge({ raw: data.raw }) : [], rows = data ? data.rows || [] : [];
    var list = data ? merge(data) : [];
    var body;
    if (!data) body = err ? null : h('div', { className: 'tl-em' }, '불러오는 중…');
    else if (!list.length) body = h('div', { className: 'tl-em' }, '아직 기록이 없어요. 「' + chatLabel() + '」에 한 줄을 쓰면 여기에 보여요.');
    else if (view === 'grid') body = h('div', null,
      rows.length ? h(Grid, { list: rows }) : h('div', { className: 'tl-em' }, '아직 정리된 기록이 없어요.'),
      raw.length ? h('div', null, h('h3', { className: 'tl-h3' }, '아직 정리 전인 글 ' + raw.length + '개'), h(Ledger, { list: raw })) : null);
    else body = h(Ledger, { list: list, onEdit: data.can_edit ? edit : null, editId: editId,
      editor: function (r) { return h(Editor, { sb: p.sb, row: r, staff: staff, onCancel: function () { setEditId(null); }, onDone: function () { setEditId(null); load(); } }); } });
    return h('div', { className: 'tl-ov', onMouseDown: function (ev) { if (ev.target === ev.currentTarget && !editId) p.onClose(); } },
      h('div', { className: 'tl-dr tl', role: 'dialog', 'aria-modal': 'true', 'aria-label': LABEL, tabIndex: -1, ref: box },
        h('div', { className: 'tl-hd' },
          h('div', { style: { minWidth: 0 } }, h('h2', null, LABEL),
            h('div', { className: 'tl-sub' }, [(pj.mgmt_no ? pj.mgmt_no + ' ' : '') + pj.name].concat(pj.sub || []).join(' · '))),
          h('button', { className: 'tl-x', onClick: p.onClose, 'aria-label': '닫기' }, '×')),
        h('div', { className: 'tl-bar' },
          h('div', { className: 'tl-tg', role: 'group', 'aria-label': '보는 모양' },
            [['ledger', '대장'], ['grid', '공정표']].map(function (v) {
              return h('button', { key: v[0], className: view === v[0] ? 'on' : '', 'aria-pressed': view === v[0], onClick: function () { pick(v[0]); } }, v[1]);
            })),
          h('a', { className: 'tl-lnk', href: 'chat.html#p=' + pj.id }, chatLabel() + '에 쓰기')),
        h('div', { className: 'tl-body' }, err ? h('div', { className: 'tl-er', role: 'alert' }, err) : null, body)));
  }

  // 어느 화면에서든 창 하나. 휴대폰 「뒤로」 = 창 닫기(history 한 칸, 주소는 그대로)
  var cur = null;
  function open(sb, project) {
    if (cur) return;
    css();
    var el = document.createElement('div'); document.body.appendChild(el);
    var root = ReactDOM.createRoot(el), last = document.activeElement, prevOverflow = document.body.style.overflow;
    var pushed = false;
    try { history.pushState(Object.assign({}, history.state, { timeline: 1 }), ''); pushed = true; } catch (e) {}
    function done() {
      if (!cur) return;
      cur = null;
      window.removeEventListener('popstate', onPop, true); document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      root.unmount(); el.remove();
      try { if (last && last.focus) last.focus({ preventScroll: true }); } catch (e) {}
    }
    function onPop(ev) { ev.stopImmediatePropagation(); done(); }   // 화면 탭 처리기보다 먼저 — 창만 닫음
    function close() { if (pushed) history.back(); else done(); }
    function onKey(ev) { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } }
    window.addEventListener('popstate', onPop, true); document.addEventListener('keydown', onKey, true);
    document.body.style.overflow = 'hidden';
    cur = { close: close };
    root.render(React.createElement(ProjectDrawer, { sb: sb, project: project, onClose: close }));
  }

  function PersonPage(p) {
    var h = React.createElement, me = p.user, thisYear = new Date().getFullYear();
    var a = React.useState([{ id: me.id, name: me.name }]), staff = a[0], setStaff = a[1];
    var b = React.useState(me.id), uid = b[0], setUid = b[1];
    var c = React.useState(thisYear), year = c[0], setYear = c[1];
    var d = React.useState(''), pid = d[0], setPid = d[1];
    var e = React.useState(null), data = e[0], setData = e[1];
    var f = React.useState(''), err = f[0], setErr = f[1];
    var seq = React.useRef(0);
    React.useEffect(function () {
      p.sb.rpc('timeline_staff').then(function (r) {
        if (r.error || !r.data) return;
        var l = r.data;
        setStaff(l.some(function (x) { return x.id === me.id; }) ? l : [{ id: me.id, name: me.name }].concat(l));
      });
    }, []);
    React.useEffect(function () {
      var n = ++seq.current; setData(null); setErr('');
      p.sb.rpc('timeline_person', { p_user: uid, p_year: year }).then(function (r) {
        if (n !== seq.current) return;
        if (r.error) { setErr(Sysbar.describeError(r.error)); return; }
        setData(r.data || { rows: [], raw: [] });
      }, function (x) { if (n === seq.current) setErr(Sysbar.describeError(x)); });
    }, [uid, year]);
    var all = data ? merge(data) : [], pjs = [], seen = {};
    all.forEach(function (r) { if (r.project_id && !seen[r.project_id]) { seen[r.project_id] = 1; pjs.push({ id: r.project_id, t: (r.no ? r.no + ' ' : '') + r.project }); } });
    pjs.sort(function (x, y) { return x.t < y.t ? -1 : 1; });
    var pf = seen[pid] ? pid : '';
    var list = pf ? all.filter(function (r) { return r.project_id === pf; }) : all;
    var years = [], y0 = Math.min((data && data.first_year) || thisYear, year, thisYear);
    for (var y = thisYear; y >= y0; y--) years.push(y);
    var name = (staff.filter(function (s) { return s.id === uid; })[0] || {}).name || '';
    return h('div', null,
      h('div', { className: 'tl-hd' }, h('div', null, h('h2', null, name), h('div', { className: 'tl-sub' }, year + '년' + (data ? ' · 기록 ' + list.length + '건' : '')))),
      h('div', { className: 'tl-bar' },
        h('select', { className: 'tl-sel', 'aria-label': '직원', value: uid, onChange: function (ev) { setUid(ev.target.value); setPid(''); } },
          staff.map(function (s) { return h('option', { key: s.id, value: s.id }, s.name + (s.id === me.id ? ' (나)' : '')); })),
        h('select', { className: 'tl-sel', 'aria-label': '연도', value: year, onChange: function (ev) { setYear(parseInt(ev.target.value, 10)); } },
          years.map(function (v) { return h('option', { key: v, value: v }, v + '년'); })),
        h('select', { className: 'tl-sel', 'aria-label': '용역', value: pf, onChange: function (ev) { setPid(ev.target.value); } },
          h('option', { value: '' }, '전체 용역'), pjs.map(function (x) { return h('option', { key: x.id, value: x.id }, x.t); }))),
      h('div', { className: 'tl-body' },
        err ? h('div', { className: 'tl-er', role: 'alert' }, err)
          : !data ? h('div', { className: 'tl-em' }, '불러오는 중…')
          : !list.length ? h('div', { className: 'tl-em' }, year + '년 기록이 없어요. 「' + chatLabel() + '」에 쓴 글이 여기에 모여요.')
          : h(Ledger, { list: list, person: true, years: false, onProject: function (r) { open(p.sb, { id: r.project_id, name: r.project, mgmt_no: r.no }); } })));
  }

  // ── 날짜별: 하루를 고르면 그날 회사 전체에서 있었던 일. 한 달치를 한 번에 받아 달력 숫자와 목록을 같은 자료로 만든다
  function ymd(t) { return new Date(t).toISOString().slice(0, 10); }
  function dayMs(d) { return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)); }
  function addDay(d, n) { return ymd(dayMs(d) + n * 864e5); }
  function addMonth(m, n) { return ymd(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).slice(0, 7); }
  function dow(d) { return new Date(dayMs(d)).getUTCDay(); }
  function today() { return Sysbar.dtDate(new Date().toISOString()); }
  // 여러 날 휴가의 토·일은 쉬는 날이라 뺀다(연차 달력과 같은 규칙)
  function onDay(x, d) { return x.date <= d && d <= (x.end || x.date) && !(x.kind === 'leave' && x.end && (dow(d) === 0 || dow(d) === 6)); }
  // 용역끼리 모으고(번호 없는 용역은 뒤), 정리된 줄 → 자동 → 정리 전 글. 출장·외근·휴가는 맨 아래
  function dayItems(data) {
    var a = [];
    [['rows', {}], ['sys', { sys: true }], ['raw', { raw: true }]].forEach(function (g, gi) {
      (data[g[0]] || []).forEach(function (x) { a.push({ s: (x.no || '~') + ' ' + x.project + ' ' + x.project_id + ' ' + gi, i: a.length, x: Object.assign({}, x, g[1]) }); });
    });
    a.sort(function (p, q) { return p.s < q.s ? -1 : p.s > q.s ? 1 : p.i - q.i; });
    var o = { trip: 0, out: 1, leave: 2 };
    var w = (data.away || []).map(function (x, i) { return { i: i, x: Object.assign({}, x, { away: true, content: awayText(x) }) }; })
      .sort(function (p, q) { return (o[p.x.kind] - o[q.x.kind]) || (p.i - q.i); });
    return a.concat(w).map(function (v) { return v.x; });
  }

  function Calendar(p) {
    var h = React.createElement, ym = p.ym, first = ym + '-01', now = today(), last = +addDay(addMonth(ym, 1) + '-01', -1).slice(8);
    var cells = [], weeks = [], i;
    for (i = 0; i < dow(first); i++) cells.push(null);
    for (i = 1; i <= last; i++) cells.push(ym + '-' + (i < 10 ? '0' + i : i));
    while (cells.length) weeks.push(cells.splice(0, 7));
    return h('div', { className: 'tl-cal' },
      h('div', { className: 'h' }, h('button', { 'aria-label': '이전 달', disabled: !!p.min && ym <= p.min.slice(0, 7), onClick: function () { p.onMonth(addMonth(ym, -1)); } }, '‹'),
        h('span', { 'aria-live': 'polite' }, +ym.slice(0, 4) + '년 ' + +ym.slice(5) + '월'),
        h('button', { 'aria-label': '다음 달', disabled: ym >= now.slice(0, 7), onClick: function () { p.onMonth(addMonth(ym, 1)); } }, '›')),
      h('table', null, h('thead', null, h('tr', null, '일월화수목금토'.split('').map(function (x) { return h('th', { key: x, className: x === '일' ? 'sun' : null }, x); }))),
        h('tbody', null, weeks.map(function (w, wi) { return h('tr', { key: wi }, [0, 1, 2, 3, 4, 5, 6].map(function (k) {
          var d = w[k]; if (!d) return h('td', { key: k });
          var n = p.items ? p.items.filter(function (x) { return onDay(x, d); }).length : 0;
          return h('td', { key: k }, h('button', { className: (d === p.day ? 'on ' : '') + (k === 0 ? 'sun ' : '') + (d === now ? 'tod' : ''), disabled: d > now || (!!p.min && d < p.min), 'aria-pressed': d === p.day,
            'aria-label': md(d) + (n ? ' 기록 ' + n + '건' : ''), onClick: function () { p.onDay(d); } }, +d.slice(8), h('i', null, n || '')));
        })); }))));
  }

  function DayPage(p) {
    var h = React.createElement, m = Sysbar.isMobile(), day = p.day, now = today();
    var a = React.useState(day.slice(0, 7)), ym = a[0], setYm = a[1];
    var b = React.useState({}), cache = b[0], setCache = b[1];   // 달 → 줄 목록 | { err }
    var c = React.useState(false), calOpen = c[0], setCalOpen = c[1];
    var asked = React.useRef({});
    React.useEffect(function () { setYm(day.slice(0, 7)); }, [day]);
    function load(k) {
      if (asked.current[k]) return;
      asked.current[k] = true;
      function put(v) { setCache(function (o) { var n = Object.assign({}, o); n[k] = v; return n; }); if (v && v.err) asked.current[k] = false; }
      put(null);
      p.sb.rpc('timeline_month', { p_month: k + '-01' }).then(function (r) { put(r.error ? { err: Sysbar.describeError(r.error) } : dayItems(r.data || {})); },
        function (x) { put({ err: Sysbar.describeError(x) }); });
    }
    React.useEffect(function () { load(day.slice(0, 7)); load(ym); }, [day, ym]);
    var cur = cache[day.slice(0, 7)], err = cur && cur.err, list = cur && !err ? cur.filter(function (x) { return onDay(x, day); }) : null;
    var calItems = cache[ym] && !cache[ym].err ? cache[ym] : null;
    function go(d) { setCalOpen(false); p.onDay(d); }
    var cal = h(Calendar, { ym: ym, day: day, items: calItems, onMonth: setYm, onDay: go });
    function kind(r) { return r.sys ? AUTO : r.raw ? RAW : r.away ? (AWAY[r.kind] || r.kind) : kindLabel(r.kind); }
    function pj(r) { return r.project_id ? h('button', { className: 'tl-lnk', style: { textAlign: 'left', whiteSpace: 'normal', color: 'inherit', textDecorationColor: '#aab1bc' },
      onClick: function () { open(p.sb, { id: r.project_id, name: r.project, mgmt_no: r.no }); } }, (r.no ? r.no + ' ' : '') + r.project) : null; }
    function text(r) { return [r.raw ? rawText(r) : r.content, r.end ? h('span', { key: 'w', className: 'tl-w' }, dateText(r)) : null, r.check ? h('span', { key: 'c', className: 'tl-ck' }, RECHECK) : null]; }
    function who(r) { return (r.names || []).filter(Boolean).join(', '); }
    var body;
    if (err) body = h('div', { className: 'tl-er', role: 'alert' }, err, ' ', h('button', { className: 'tl-lnk', onClick: function () { load(day.slice(0, 7)); } }, '다시 불러오기'));
    else if (!list) body = h('div', { className: 'tl-em' }, '불러오는 중…');
    else if (!list.length) body = h('div', { className: 'tl-em' }, '이날은 기록이 없어요.');
    else if (m) body = h('div', { className: 'tl-ml' }, list.map(function (r) {
      return h('div', { key: kind(r) + r.id + who(r), className: 'tl-mr' + (r.raw ? ' raw' : '') }, h('b', null, kind(r)),
        h('div', null, h('div', { className: 'c' }, text(r)), r.project_id ? h('div', { className: 's' }, pj(r)) : null, who(r) ? h('div', { className: 's' }, who(r)) : null));
    }));
    else body = h('table', { className: 'tl-t' },
      h('colgroup', null, [230, 66, null, 120].map(function (w, i) { return h('col', { key: i, style: w ? { width: w } : null }); })),
      h('thead', null, h('tr', null, ['용역', '구분', '내용', '담당'].map(function (x) { return h('th', { key: x }, x); }))),
      h('tbody', null, list.map(function (r) {
        return h('tr', { key: kind(r) + r.id + who(r), className: r.raw ? 'raw' : null }, h('td', null, pj(r)), h('td', null, kind(r)), h('td', { className: 'c' }, text(r)), h('td', null, who(r)));
      })));
    var todayBtn = h('button', { className: 'tl-n', disabled: day === now, onClick: function () { setYm(now.slice(0, 7)); go(now); } }, '오늘');
    return h('div', { className: 'tl-day' }, m ? null : cal, h('div', null,
      h('div', { className: 'tl-dn' },
        h('button', { className: 'tl-n', 'aria-label': '전날', onClick: function () { go(addDay(day, -1)); } }, m ? '‹' : '‹ 전날'),
        h('h2', null, +day.slice(0, 4) + '. ' + md(day) + ' (' + '일월화수목금토'.charAt(dow(day)) + ')'),
        h('button', { className: 'tl-n', 'aria-label': '다음날', disabled: day >= now, onClick: function () { go(addDay(day, 1)); } }, m ? '›' : '다음날 ›'),
        m ? h('button', { className: 'tl-n', 'aria-expanded': calOpen, onClick: function () { setYm(day.slice(0, 7)); setCalOpen(!calOpen); } }, calOpen ? '닫기' : '달력') : todayBtn),
      m && calOpen ? h('div', null, cal, h('div', { style: { textAlign: 'right' } }, todayBtn)) : null,
      h('div', { className: 'tl-dc' }, list ? '이날 기록 ' + list.length + '건' : ' '), body));
  }

  // 주소: 없음 = 직원별, #day = 오늘, #day/YYYY-MM-DD = 그날(새로고침·앱 탭 복원 때 그대로)
  //   업무일지가 자동 기록이 된 뒤(Sysbar.worklogAuto)에는 직원별이 업무일지로 가고 날짜별만 남는다 — 주소 없음 = 오늘
  function readHash() {
    var x = /^day(?:\/(\d{4}-\d{2}-\d{2}))?$/.exec(Sysbar.hashTab()), now = today();
    if (!x) return Sysbar.worklogAuto() ? now : null;
    return x[1] && !isNaN(dayMs(x[1])) && ymd(dayMs(x[1])) === x[1] && x[1] <= now ? x[1] : now;
  }
  function Page(p) {
    var h = React.createElement, a = React.useState(readHash), day = a[0], setDay = a[1], kept = React.useRef(day);
    React.useEffect(css, []);
    React.useEffect(function () {
      function on() { setDay(readHash()); }
      window.addEventListener('hashchange', on); return function () { window.removeEventListener('hashchange', on); };
    }, []);
    function go(d) {
      if (d) kept.current = d;
      setDay(d);
      try { history.replaceState(history.state, '', d ? '#day/' + d : location.pathname + location.search); } catch (e) {}
    }
    return h('div', { className: 'tl tl-pg' },
      Sysbar.worklogAuto() ? null : h('div', { className: 'tl-tabs', role: 'tablist' }, [['직원별', !day, function () { go(null); }], ['날짜별', !!day, function () { if (!day) go(kept.current || today()); }]].map(function (t) {
        return h('button', { key: t[0], role: 'tab', 'aria-selected': t[1], className: t[1] ? 'on' : '', onClick: t[2] }, t[0]);
      })),
      day ? h(DayPage, { sb: p.sb, day: day, onDay: go }) : h(PersonPage, p));
  }

  global.TimelineUI = { enabled: enabled, label: LABEL, personLabel: PERSON_LABEL, open: open, css: css, Page: Page,
    util: { AWAY: AWAY, RAW: RAW, RECHECK: RECHECK, kindLabel: kindLabel, awayText: awayText, rawText: rawText, md: md, dateText: dateText, addDay: addDay, addMonth: addMonth, dow: dow, today: today, onDay: onDay, Calendar: Calendar } };   // worklog-ui.js 가 씀
})(window);
