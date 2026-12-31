/* worklog-ui.js — 업무일지(자동 기록) 화면 부품 (전역 WorklogUI, Babel 없이 React.createElement)
 *   WorklogUI.MyPage     내 업무일지(worklog.html#my_log)     — 내 기록 한 달 + 초과근무 입력
 *   WorklogUI.TeamPage   전체 업무일지(worklog.html#all_logs) — config WORKLOG.TEAMS 의 하루, 직원을 고르면 그 사람의 한 달
 *   WorklogUI.AdminPage  관리팀 업무일지(admin-worklog.html)   — 관리팀의 하루 + 예정 업무
 * 직접 쓰는 칸은 없다. 여러 화면에 이미 남은 기록을 DB 함수 worklog_days 가 사람·날짜별로 모아 준다(docs/worklog-auto/sql, 권한 판정도 거기).
 * 초과근무만 입력한다 — 급여관리 월별수당이 work_logs 의 초과근무 시각을 읽기 때문.
 * 모양(.tl-*)과 날짜 계산은 timeline-ui.js 것을 쓴다(먼저 불러올 것). 이름 = config WORKLOG. 고치면 부르는 HTML 의 ?v= 도 올릴 것.
 */
(function (global) {
  'use strict';
  var A = global.APP_CONFIG || {}, CFG = A.WORKLOG || {}, L = CFG.LABELS || {}, T = global.TimelineUI, U = T.util;
  var TEAMS = CFG.TEAMS || [], AUTO_FROM = CFG.AUTO_FROM || '', DOCS = CFG.DOC_LABELS || {};
  var OT_START = CFG.OT_START || '18:30', OT_HOURS = CFG.OT_HOURS || [18, 19, 20, 21, 22, 23], OT_MINS = [0, 10, 20, 30, 40, 50];
  var EVENTS = (A.PAYROLL && A.PAYROLL.ALLOWANCE_EVENT_TYPES) || [];
  function lb(k, d) { return L[k] || d; }
  function el() { return React.createElement.apply(null, arguments); }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function dowKo(d) { return '일월화수목금토'.charAt(U.dow(d)); }
  function nowHM() { var d = new Date(); return two(d.getHours()) + ':' + two(d.getMinutes()); }

  var CSS = '.wl-hd{display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap;padding:20px 24px 12px;}.wl-hd h2{font-size:19px;font-weight:800;margin:0;line-height:1.35;}'
    + '.wl-r{margin-left:auto;display:flex;gap:8px;flex-wrap:wrap;align-items:center;}'
    + '.wl-nav{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:0 24px 12px;position:relative;}.wl-nav strong{font-size:17px;font-weight:800;margin:0 6px;white-space:nowrap;font-variant-numeric:tabular-nums;}'
    + '.wl-t td.b{font-weight:700;white-space:nowrap;}.wl-t tr.same td.b{border-bottom-color:#dcdfe4;}.wl-t tr.no td{color:#8a93a1;}.wl-ft{color:#5b6472;font-size:13px;margin-top:10px;}'
    + '.wl-cal{position:absolute;z-index:20;top:100%;left:24px;background:#fff;border:1px solid #1a1d24;padding:12px;width:264px;box-shadow:0 6px 18px rgba(15,23,42,.16);}'
    + '.wl-md{font-weight:700;padding:14px 0 6px;border-bottom:1px solid #1a1d24;font-variant-numeric:tabular-nums;}'
    + '.wl-todo{border:1px solid #1a1d24;padding:14px 16px;margin-top:26px;}.wl-todo h3{font-size:15px;font-weight:800;margin:0 0 8px;}'
    + '.wl-todo .i{display:flex;align-items:flex-start;gap:9px;border-bottom:1px solid #dcdfe4;padding:8px 0;}.wl-todo .i input[type=checkbox]{width:17px;height:17px;margin-top:2px;flex-shrink:0;}.wl-todo .i label{flex:1;min-width:0;overflow-wrap:anywhere;cursor:pointer;}'
    + '.wl-todo .i.dn label{color:#8a93a1;text-decoration:line-through;}.wl-todo .a{display:flex;gap:8px;margin-top:12px;}.wl-todo .tx{flex:1;min-width:0;font:inherit;font-size:14px;border:1px solid #aab1bc;border-radius:3px;padding:6px 8px;}'
    + '.wl-ov{position:fixed;inset:0;z-index:185;background:rgba(15,23,42,.35);display:flex;align-items:center;justify-content:center;padding:16px;}.wl-dl{background:#fff;width:440px;max-width:100%;max-height:100%;overflow:auto;padding:20px 22px;border:1px solid #1a1d24;}'
    + '.wl-dl h2{font-size:18px;font-weight:800;margin:0 0 14px;}.wl-dl .tl-f{border:0;padding:0;background:none;}.wl-dl .tl-f input[type=text]{width:100%;}'
    + 'html.sys-m .wl-hd{padding:14px 14px 10px;}html.sys-m .wl-nav{padding:0 14px 10px;}html.sys-m .wl-cal{left:14px;}html.sys-m .tl-n{min-height:40px;}html.sys-m .wl-todo .tx{font-size:16px;}html.sys-m .wl-todo .i input[type=checkbox]{width:22px;height:22px;}';
  function css() {
    T.css();
    if (document.getElementById('wl-css')) return;
    var s = document.createElement('style'); s.id = 'wl-css'; s.textContent = CSS; document.head.appendChild(s);
  }

  // ── 자료: worklog_days 의 줄 → 화면 줄 { k, u, date, end, o(같은 날 안 순서), label, text, raw, check, project_id, no, project }
  var ORDER = { tl: 0, chat: 1, event: 2, weekly: 3, letter: 4, doc: 5, todo: 6, hand: 7, hand_admin: 7, ot: 8, away: 9 };
  function rows(items) {
    var out = [];
    (items || []).forEach(function (x, i) {
      var r = { k: x.src + x.id + '-' + x.u, u: x.u, date: x.date, end: x.end, o: ORDER[x.src], i: i, src: x.src, kind: x.kind, project_id: x.project_id, no: x.no, project: x.project };
      if (x.src === 'tl') { r.label = U.kindLabel(x.kind); r.text = x.content; r.check = x.check; }
      else if (x.src === 'chat') { r.label = U.RAW; r.text = U.rawText(x); r.raw = true; }
      else if (x.src === 'away') { r.label = U.AWAY[x.kind] || x.kind; r.text = U.awayText(x); }
      else if (x.src === 'weekly') {
        r.label = lb('weekly', '주간보고');
        r.text = '공정률 ' + (x.prev != null && x.prev !== x.pct ? x.prev + '% → ' + x.pct + '%' : (x.pct == null ? '안 적음' : x.pct + '%') + (x.prev != null ? ' (그대로)' : ''));
      }
      else if (x.src === 'letter') { r.label = lb('letter', '공문'); r.text = [x.doc_no, x.content].filter(Boolean).join(' ') + (x.draft ? ' (확정 전)' : ''); }
      else if (x.src === 'doc') { r.label = lb('doc', '서류'); r.text = (DOCS[x.doc_type] || x.doc_type) + (x.remade ? ' 다시 만듦' : ' 발급'); if (!x.project_id) r.project = x.content; }
      else if (x.src === 'event') { r.label = x.kind; r.text = x.content || x.kind; }
      else if (x.src === 'todo') { if (AUTO_FROM && x.date < AUTO_FROM) return; r.label = lb('todo', '할 일'); r.text = x.content; }   // 그 전에는 직접 쓴 일지에 이미 적혀 있음
      else if (x.src === 'ot') { r.label = lb('overtime', '초과근무'); r.text = [(x.start || OT_START) + '~' + (x.stop || ''), x.content].filter(Boolean).join(' · '); }
      else {   // 직접 쓴 일지(2026년까지) — 업무마다 한 줄
        (x.tasks || []).forEach(function (t, n) {
          if (!t || !String(t.content || '').trim()) return;
          out.push(Object.assign({}, r, { k: r.k + 't' + n, i: i + n / 1000, label: lb('task', '업무'), text: t.content + (t.status && t.status !== '완료' ? ' (' + t.status + ')' : '') }));
        });
        if (!String(x.issues || '').trim()) return;
        r.i = i + 0.999; r.label = lb('issue', '이슈'); r.text = x.issues;
      }
      out.push(r);
    });
    return out;
  }
  function inDay(a, b) { return (a.o - b.o) || (a.i - b.i); }

  // 여러 달을 받아 두고 다시 쓰는 창고. args = { p_user } 또는 { p_teams }
  function useMonths(sb, args, need, tick) {
    var id = JSON.stringify(args) + '|' + tick;
    var a = React.useState({}), cache = a[0], setCache = a[1], asked = React.useRef({});
    function load(ym) {
      var key = id + '|' + ym;
      if (asked.current[key]) return;
      asked.current[key] = true;
      function put(v) { if (v.err) asked.current[key] = false; setCache(function (o) { var n = Object.assign({}, o); n[key] = v; return n; }); }
      sb.rpc('worklog_days', Object.assign({ p_from: ym + '-01', p_to: U.addDay(U.addMonth(ym, 1) + '-01', -1), p_event_types: EVENTS }, args)).then(function (r) {
        put(r.error ? { err: Sysbar.describeError(r.error) } : { people: (r.data && r.data.people) || [], rows: rows(r.data && r.data.items) });
      }, function (x) { put({ err: Sysbar.describeError(x) }); });
    }
    React.useEffect(function () { need.forEach(load); }, [id].concat(need));
    // 다시 읽는 동안에는 앞서 읽은 것을 보여 준다(할 일을 누를 때 표가 깜빡이지 않게)
    function get(ym) { for (var t = tick; t >= 0; t--) { var v = cache[JSON.stringify(args) + '|' + t + '|' + ym]; if (v && (t === tick || !v.err)) return v; } return null; }
    return { get: get, load: load };
  }

  function Pj(p) {
    var r = p.r, nm = (r.no ? r.no + ' ' : '') + (r.project || '');
    if (!r.project_id) return nm || null;
    return el('button', { className: 'tl-lnk', style: { textAlign: 'left', whiteSpace: 'normal', color: 'inherit', textDecorationColor: '#aab1bc' },
      onClick: function () { T.open(p.sb, { id: r.project_id, name: r.project, mgmt_no: r.no }); } }, nm);
  }
  function txt(r) { return [r.text, r.end ? el('span', { key: 'w', className: 'tl-w' }, U.dateText(r)) : null, r.check ? el('span', { key: 'c', className: 'tl-ck' }, U.RECHECK) : null]; }
  function Table(p) {
    return el('table', { className: 'tl-t wl-t' },
      el('colgroup', null, p.cols.map(function (c, i) { return el('col', { key: i, style: c[1] ? { width: c[1] } : null }); })),
      el('thead', null, el('tr', null, p.cols.map(function (c) { return el('th', { key: c[0] }, c[0]); }))),
      el('tbody', null, p.children));
  }
  function Err(p) { return el('div', { className: 'tl-er', role: 'alert' }, p.text, ' ', el('button', { className: 'tl-lnk', onClick: p.again }, '다시 불러오기')); }
  function MobileRow(p) {
    var r = p.r;
    return el('div', { className: 'tl-mr' + (r.raw ? ' raw' : ''), style: { gridTemplateColumns: '64px minmax(0,1fr)' } }, el('b', null, r.label),
      el('div', null, el('div', { className: 'c' }, txt(r)), r.project ? el('div', { className: 's' }, el(Pj, { sb: p.sb, r: r })) : null));
  }

  // ── 한 사람의 한 달(최신순)
  function PersonMonth(p) {
    var m = Sysbar.isMobile(), now = U.today(), ym = p.ym;
    var st = useMonths(p.sb, { p_user: p.uid }, [ym], p.tick || 0), d = st.get(ym);
    var list = d && !d.err ? d.rows.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : inDay(a, b); }) : null, body;
    if (d && d.err) body = el(Err, { text: d.err, again: function () { st.load(ym); } });
    else if (!list) body = el('div', { className: 'tl-em' }, '불러오는 중…');
    else if (!list.length) body = el('div', { className: 'tl-em' }, '이 달에는 기록이 없어요.');
    else if (m) body = el('div', null, list.map(function (r, i) {
      return el(React.Fragment, { key: r.k }, !i || list[i - 1].date !== r.date ? el('div', { className: 'wl-md' }, U.md(r.date) + ' (' + dowKo(r.date) + ')') : null, el(MobileRow, { sb: p.sb, r: r }));
    }));
    else body = el(Table, { cols: [['일자', 104], ['구분', 84], ['용역', 270], ['내용']] }, list.map(function (r, i) {
      return el('tr', { key: r.k, className: r.raw ? 'raw' : null }, el('td', { className: 'b' }, !i || list[i - 1].date !== r.date ? U.md(r.date) + ' (' + dowKo(r.date) + ')' : ''),
        el('td', null, r.label), el('td', null, el(Pj, { sb: p.sb, r: r })), el('td', { className: 'c' }, txt(r)));
    }));
    return el('div', null,
      el('div', { className: 'wl-hd' }, el('div', null, el('h2', null, p.title), el('div', { className: 'tl-sub' }, p.name + (list ? ' · 기록 ' + list.length + '건' : ''))), p.right),
      el('div', { className: 'wl-nav' },
        el('button', { className: 'tl-n', onClick: function () { p.onMonth(U.addMonth(ym, -1)); } }, m ? '‹' : '‹ 전달'),
        el('strong', { 'aria-live': 'polite' }, +ym.slice(0, 4) + '년 ' + +ym.slice(5) + '월'),
        el('button', { className: 'tl-n', disabled: ym >= now.slice(0, 7), onClick: function () { p.onMonth(U.addMonth(ym, 1)); } }, m ? '›' : '다음달 ›'),
        el('button', { className: 'tl-n', disabled: ym === now.slice(0, 7), onClick: function () { p.onMonth(now.slice(0, 7)); } }, '이번 달')),
      el('div', { className: 'tl-body' }, body));
  }

  function MyPage(p) {
    React.useEffect(css, []);
    var a = React.useState(function () { return U.today().slice(0, 7); }), ym = a[0], setYm = a[1];
    var b = React.useState(false), ot = b[0], setOt = b[1];
    var c = React.useState(0), tick = c[0], setTick = c[1];
    return el('div', { className: 'tl tl-pg' },
      el(PersonMonth, { sb: p.sb, uid: p.user.id, name: p.user.name, title: '내 업무일지', ym: ym, onMonth: setYm, tick: tick,
        right: p.canWrite ? el('div', { className: 'wl-r' }, el('button', { className: 'tl-b p', onClick: function () { setOt(true); } }, '초과근무 입력')) : null }),
      ot ? el(OvertimeDialog, { sb: p.sb, user: p.user, onClose: function () { setOt(false); }, onSaved: function (d) { setOt(false); setYm(d.slice(0, 7)); setTick(tick + 1); } }) : null);
  }

  // ── 초과근무 입력 — 예전 업무일지 화면과 같은 규칙: PC 에서만, 직원의 종료 시각은 저장하는 때, 관리자·팀장은 고름
  function OvertimeDialog(p) {
    var boss = p.user.role === 'admin' || p.user.role === 'manager', m = Sysbar.isMobile(), sb = p.sb;
    var a = React.useState(U.today), date = a[0], setDate = a[1];
    var b = React.useState(OT_START), end = b[0], setEnd = b[1];
    var c = React.useState(''), why = c[0], setWhy = c[1];
    var d = React.useState(null), row = d[0], setRow = d[1];   // null 불러오는 중 · {} 없음
    var e = React.useState(''), err = e[0], setErr = e[1];
    var f = React.useState(false), busy = f[0], setBusy = f[1];
    var g = React.useState(nowHM), clock = g[0], setClock = g[1];
    var box = React.useRef(null);
    React.useEffect(function () {
      var last = document.activeElement, t = setInterval(function () { setClock(nowHM()); }, 1000);
      function key(ev) { if (ev.key === 'Escape') p.onClose(); }
      document.addEventListener('keydown', key); if (box.current) box.current.focus();
      return function () { clearInterval(t); document.removeEventListener('keydown', key); if (last && last.focus) last.focus(); };
    }, []);
    React.useEffect(function () {
      var alive = true;
      setRow(null); setErr('');
      if (m || !date) return;
      sb.from('work_logs').select('id,overtime,overtime_end,overtime_reason').eq('user_id', p.user.id).eq('log_date', date).maybeSingle().then(function (r) {
        if (!alive) return;
        if (r.error) { setErr(Sysbar.describeError(r.error)); return; }
        var x = r.data || {};
        setRow(x); setEnd((x.overtime && x.overtime_end) || OT_START); setWhy((x.overtime && x.overtime_reason) || '');
      });
      return function () { alive = false; };
    }, [date]);
    function save(on) {
      var fin = boss ? end : nowHM();
      setErr('');
      if (on && !(fin > OT_START)) { setErr(OT_START + ' 이후에 입력할 수 있어요.'); return; }
      setBusy(true);
      // 초과근무 칸만 보낸다 — 그날 직접 쓴 업무·이슈는 그대로 남는다
      var o = { overtime: on, overtime_start: on ? OT_START : null, overtime_end: on ? fin : null, overtime_reason: on ? why.trim() : '' }, now = new Date().toISOString();
      sb.from('work_logs').upsert(Object.assign({ user_id: p.user.id, log_date: date, overtime_submitted_at: on ? now : null, updated_at: now }, o), { onConflict: 'user_id,log_date' }).then(function (r) {
        setBusy(false);
        if (r.error) { setErr(Sysbar.describeError(r.error)); return; }
        sb.from('work_logs_history').insert(Object.assign({ work_log_id: row.id || null, user_id: p.user.id, log_date: date, action: row.id ? 'update' : 'create', saved_at: now }, o))
          .then(function (h) { if (h.error) console.warn('[history]', h.error); });
        p.onSaved(date);
      }, function (x) { setBusy(false); setErr(Sysbar.describeError(x)); });
    }
    var hm = end.split(':'), mins = OT_MINS.indexOf(+hm[1]) < 0 ? OT_MINS.concat(+hm[1]).sort(function (x, y) { return x - y; }) : OT_MINS;
    var hours = OT_HOURS.indexOf(+hm[0]) < 0 ? OT_HOURS.concat(+hm[0]).sort(function (x, y) { return x - y; }) : OT_HOURS;
    return el('div', { className: 'wl-ov tl', onMouseDown: function (ev) { if (ev.target === ev.currentTarget) p.onClose(); } },
      el('div', { className: 'wl-dl', role: 'dialog', 'aria-modal': true, 'aria-label': '초과근무 입력', tabIndex: -1, ref: box },
        el('h2', null, '초과근무 입력'),
        m ? el('div', null, el('p', { style: { marginBottom: 16 } }, '초과근무 입력은 PC에서만 할 수 있어요.'), el('button', { className: 'tl-b', onClick: p.onClose }, '닫기'))
          : el('div', { className: 'tl-f' },
            el('div', { className: 'tl-fr' },
              el('div', null, el('label', { htmlFor: 'wl-ot-d' }, '날짜'), el('input', { id: 'wl-ot-d', type: 'date', value: date, max: U.today(), onChange: function (ev) { if (ev.target.value) setDate(ev.target.value); } })),
              el('div', null, el('label', null, '시작'), el('div', { style: { padding: '7px 0' } }, OT_START)),
              el('div', null, el('label', { htmlFor: 'wl-ot-h' }, '종료'), boss
                ? el('div', { style: { display: 'flex', gap: 6 } },
                    el('select', { id: 'wl-ot-h', value: +hm[0], onChange: function (ev) { setEnd(two(+ev.target.value) + ':' + hm[1]); } }, hours.map(function (v) { return el('option', { key: v, value: v }, v + '시'); })),
                    el('select', { 'aria-label': '종료 분', value: +hm[1], onChange: function (ev) { setEnd(hm[0] + ':' + two(+ev.target.value)); } }, mins.map(function (v) { return el('option', { key: v, value: v }, two(v) + '분'); })))
                : el('div', { style: { padding: '7px 0' } }, clock + ' (저장하는 시각)'))),
            el('div', { style: { marginBottom: 14 } }, el('label', { htmlFor: 'wl-ot-w' }, '사유'), el('input', { id: 'wl-ot-w', type: 'text', value: why, maxLength: 200, onChange: function (ev) { setWhy(ev.target.value); } })),
            row && row.overtime ? el('div', { className: 'tl-note', style: { marginBottom: 12 } }, '이날 저장된 시각은 ' + OT_START + '~' + row.overtime_end + '이고, 저장하면 바뀝니다.') : null,
            err ? el('div', { className: 'tl-er', role: 'alert' }, err) : null,
            el('div', { className: 'tl-fb' },
              el('button', { className: 'tl-b p', disabled: busy || !row, onClick: function () { save(true); } }, busy ? '저장 중…' : '저장'),
              el('button', { className: 'tl-b', disabled: busy, onClick: p.onClose }, '닫기'),
              boss && row && row.overtime ? el('button', { className: 'tl-ed', disabled: busy, onClick: function () { save(false); } }, '이날 초과근무 지우기') : null))));
  }

  // ── 여러 사람의 하루. 한 달치를 받아 달력 숫자와 목록을 같은 자료로 만든다
  function TeamDay(p) {
    var m = Sysbar.isMobile(), now = U.today(), day = p.day;
    var a = React.useState(day.slice(0, 7)), ym = a[0], setYm = a[1];
    var b = React.useState(false), cal = b[0], setCal = b[1];
    React.useEffect(function () { setYm(day.slice(0, 7)); }, [day]);
    var st = useMonths(p.sb, { p_teams: p.teams }, cal && ym !== day.slice(0, 7) ? [day.slice(0, 7), ym] : [day.slice(0, 7)], p.tick || 0), d = st.get(day.slice(0, 7)), cd = st.get(ym);
    var ok = d && !d.err, team = {}, ids = {};
    var people = ok ? d.people.filter(function (x) { return !p.team || x.team === p.team; }).sort(function (x, y) { return (p.teams.indexOf(x.team) - p.teams.indexOf(y.team)) || (x.name < y.name ? -1 : 1); }) : [];
    if (cd && !cd.err) cd.people.forEach(function (x) { if (!p.team || x.team === p.team) ids[x.id] = 1; });
    var lines = [], n = 0;
    people.forEach(function (x) {
      var l = d.rows.filter(function (r) { return r.u === x.id && U.onDay(r, day); }).sort(inDay); n += l.length;
      (l.length ? l : [null]).forEach(function (r, i) { lines.push({ x: x, r: r, first: !i, tf: !team[x.team] }); team[x.team] = 1; });
    });
    function go(v) { setCal(false); p.onDay(v); }
    var body;
    if (d && d.err) body = el(Err, { text: d.err, again: function () { st.load(day.slice(0, 7)); } });
    else if (!d) body = el('div', { className: 'tl-em' }, '불러오는 중…');
    else if (!lines.length) body = el('div', { className: 'tl-em' }, '볼 수 있는 직원이 없어요.');
    else if (m) body = el('div', null, lines.map(function (v) {
      return el(React.Fragment, { key: v.r ? v.r.k : v.x.id }, v.first ? el('div', { className: 'wl-md' }, v.x.name, p.teamCol ? el('span', { className: 'tl-w' }, v.x.team) : null, v.r ? null : el('span', { className: 'tl-w' }, '기록 없음')) : null,
        v.r ? el(MobileRow, { sb: p.sb, r: v.r }) : null);
    }));
    else body = el(Table, { cols: (p.teamCol ? [['팀', 92]] : []).concat([['이름', 84], ['구분', 84], ['용역', 270], ['내용']]) }, lines.map(function (v) {
      var r = v.r;
      return el('tr', { key: r ? r.k : v.x.id, className: !r ? 'no' : r.raw ? 'raw' : null },
        p.teamCol ? el('td', { className: 'b' }, v.tf ? v.x.team : '') : null, el('td', { className: 'b' }, v.first ? v.x.name : ''),
        el('td', null, r ? r.label : ''), el('td', null, r ? el(Pj, { sb: p.sb, r: r }) : ''), el('td', { className: 'c' }, r ? txt(r) : '기록 없음'));
    }));
    return el('div', null,
      el('div', { className: 'wl-hd' }, el('div', null, el('h2', null, p.title), el('div', { className: 'tl-sub' }, ok ? '이날 기록 ' + n + '건' : ' ')), p.right ? p.right(ok ? d.people : []) : null),
      el('div', { className: 'wl-nav' },
        el('button', { className: 'tl-n', 'aria-label': '전날', disabled: !!p.min && day <= p.min, onClick: function () { go(U.addDay(day, -1)); } }, m ? '‹' : '‹ 전날'),
        el('strong', { 'aria-live': 'polite' }, +day.slice(0, 4) + '. ' + U.md(day) + ' (' + dowKo(day) + ')'),
        el('button', { className: 'tl-n', 'aria-label': '다음날', disabled: day >= now, onClick: function () { go(U.addDay(day, 1)); } }, m ? '›' : '다음날 ›'),
        el('button', { className: 'tl-n', disabled: day === now, onClick: function () { go(now); } }, '오늘'),
        el('button', { className: 'tl-n', 'aria-expanded': cal, onClick: function () { setYm(day.slice(0, 7)); setCal(!cal); } }, '달력'),
        cal ? el('div', { className: 'wl-cal' }, el(U.Calendar, { ym: ym, day: day, min: p.min, items: cd && !cd.err ? cd.rows.filter(function (r) { return ids[r.u]; }) : null, onMonth: setYm, onDay: go })) : null),
      el('div', { className: 'tl-body' }, body, p.foot));
  }

  function TeamPage(p) {
    React.useEffect(css, []);
    var a = React.useState(U.today), day = a[0], setDay = a[1];
    var b = React.useState(''), team = b[0], setTeam = b[1];
    var c = React.useState(null), who = c[0], setWho = c[1];   // { id, name } — 고르면 그 사람의 한 달
    var d = React.useState(''), ym = d[0], setYm = d[1];
    var last = React.useRef([]);
    function right(people) {
      if (people.length) last.current = people;
      var l = last.current.filter(function (x) { return !team || x.team === team; }).sort(function (x, y) { return x.name < y.name ? -1 : 1; });
      return el('div', { className: 'wl-r' },
        el('select', { className: 'tl-sel', 'aria-label': '팀', value: team, onChange: function (ev) { setTeam(ev.target.value); setWho(null); } }, el('option', { value: '' }, '전체 팀'), TEAMS.map(function (t) { return el('option', { key: t, value: t }, t); })),
        el('select', { className: 'tl-sel', 'aria-label': '직원', value: who ? who.id : '', onChange: function (ev) { var v = ev.target.value; setYm(day.slice(0, 7)); setWho(l.filter(function (x) { return x.id === v; })[0] || null); } },
          el('option', { value: '' }, '전체 직원'), l.map(function (x) { return el('option', { key: x.id, value: x.id }, x.name); })));
    }
    return el('div', { className: 'tl tl-pg' }, who
      ? el(PersonMonth, { key: who.id, sb: p.sb, uid: who.id, name: [who.team, who.name].filter(Boolean).join(' '), title: '전체 업무일지', ym: ym, onMonth: setYm, right: right([]) })
      : el(TeamDay, { sb: p.sb, teams: TEAMS, team: team, teamCol: true, day: day, onDay: setDay, title: '전체 업무일지', right: right,
          foot: el('div', { className: 'wl-ft' }, '직원 한 명을 고르면 그 사람의 한 달 일지가 「내 업무일지」와 같은 모양으로 나옵니다.') }));
  }

  // ── 관리팀: 하루 + 예정 업무(완료를 누르면 누른 사람의 그날 일지에 들어감)
  function AdminPage(p) {
    React.useEffect(css, []);
    var a = React.useState(U.today), day = a[0], setDay = a[1];
    var b = React.useState(0), tick = b[0], setTick = b[1];
    var team = A.ADMIN_TEAM_NAME || '관리팀';
    return el('div', { className: 'tl tl-pg' },
      el(TeamDay, { sb: p.sb, teams: [team], day: day, min: AUTO_FROM, onDay: setDay, tick: tick, title: team + ' 업무일지',
        right: function () { return el('div', { className: 'wl-r' }, el('button', { className: 'tl-b', onClick: p.onArchive }, archiveLabel())); },
        foot: el(Todos, { sb: p.sb, user: p.user, onDone: function () { setTick(function (n) { return n + 1; }); } }) }));
  }
  function archiveLabel() { return AUTO_FROM ? (+AUTO_FROM.slice(0, 4) - 1) + '년 업무일지 보기' : ''; }

  function Todos(p) {
    var sb = p.sb;
    var a = React.useState(null), list = a[0], setList = a[1];
    var b = React.useState(''), text = b[0], setText = b[1];
    var c = React.useState(null), ed = c[0], setEd = c[1];     // { id, title, del }
    var d = React.useState(''), err = d[0], setErr = d[1];
    var e = React.useState(false), busy = e[0], setBusy = e[1];
    var done = React.useRef({});   // 이 화면에서 완료로 누른 것 — 잘못 눌렀을 때 되돌릴 수 있게 남겨 둔다
    function load() {
      sb.from('shared_todos').select('id,title,status').eq('scope', 'admin').neq('status', '완료').order('created_at', { ascending: true }).then(function (r) {
        if (r.error) { setErr(Sysbar.describeError(r.error)); return; }
        setList(r.data || []);
      });
    }
    React.useEffect(load, []);
    function run(q, ok) {
      setBusy(true); setErr('');
      q.then(function (r) { setBusy(false); if (r.error || (r.data && !r.data.length)) { setErr(r.error ? Sysbar.describeError(r.error) : '저장하지 못했어요. 다시 불러온 뒤 해 보세요.'); load(); return; } ok(); },
        function (x) { setBusy(false); setErr(Sysbar.describeError(x)); });
    }
    function check(t, on) {
      run(sb.from('shared_todos').update(on ? { status: '완료', completed_by: p.user.id, completed_at: new Date().toISOString() } : { status: '대기', completed_by: null, completed_at: null }).eq('id', t.id).select('id'), function () {
        if (on) done.current[t.id] = t; else delete done.current[t.id];
        load(); p.onDone();
      });
    }
    function add() { var v = text.trim(); if (v && !busy) run(sb.from('shared_todos').insert({ title: v, created_by: p.user.id, status: '대기', scope: 'admin' }).select('id'), function () { setText(''); load(); }); }
    function rename() { var v = ed.title.trim(); if (v) run(sb.from('shared_todos').update({ title: v }).eq('id', ed.id).select('id'), function () { setEd(null); load(); }); }
    function del() { run(sb.from('shared_todos').delete().eq('id', ed.id).select('id'), function () { setEd(null); load(); }); }
    var open = list || [], shown = open.concat(Object.keys(done.current).filter(function (k) { return !open.some(function (x) { return x.id === k; }); }).map(function (k) { return done.current[k]; }));
    return el('div', { className: 'wl-todo' }, el('h3', null, '예정 업무'),
      err ? el('div', { className: 'tl-er', role: 'alert' }, err) : null,
      !list ? el('div', { className: 'tl-note' }, '불러오는 중…') : !shown.length ? el('div', { className: 'tl-note' }, '예정된 업무가 없어요.') : shown.map(function (t) {
        var dn = !!done.current[t.id];
        if (ed && ed.id === t.id) return el('div', { key: t.id, className: 'i' }, ed.del
          ? [el('span', { key: 1, style: { flex: 1 } }, '「' + t.title + '」을(를) 지울까요?'), el('button', { key: 2, className: 'tl-n', disabled: busy, onClick: del }, '지우기'), el('button', { key: 3, className: 'tl-n', onClick: function () { setEd(null); } }, '취소')]
          : [el('input', { key: 1, className: 'tx', 'aria-label': '할 일 고치기', autoFocus: true, value: ed.title, onChange: function (ev) { setEd({ id: t.id, title: ev.target.value }); } }), el('button', { key: 2, className: 'tl-n', disabled: busy, onClick: rename }, '저장'), el('button', { key: 3, className: 'tl-n', onClick: function () { setEd(null); } }, '취소')]);
        return el('div', { key: t.id, className: 'i' + (dn ? ' dn' : '') },
          el('input', { type: 'checkbox', id: 'wl-td-' + t.id, checked: dn, disabled: busy, onChange: function () { check(t, !dn); } }), el('label', { htmlFor: 'wl-td-' + t.id }, t.title),
          dn ? null : el('button', { className: 'tl-ed', onClick: function () { setEd({ id: t.id, title: t.title }); } }, '고치기'),
          dn ? null : el('button', { className: 'tl-ed', onClick: function () { setEd({ id: t.id, del: true }); } }, '지우기'));
      }),
      el('div', { className: 'a' }, el('input', { className: 'tx', 'aria-label': '할 일 추가', placeholder: '할 일 추가', value: text, maxLength: 200, onChange: function (ev) { setText(ev.target.value); },
        onKeyDown: function (ev) { if (ev.key === 'Enter' && !ev.nativeEvent.isComposing) add(); } }), el('button', { className: 'tl-b p', disabled: busy || !text.trim(), onClick: add }, '추가')),
      el('div', { className: 'wl-ft' }, '할 일을 완료로 누르면 누른 사람의 그날 일지에 「' + lb('todo', '할 일') + '」로 들어갑니다.'));
  }

  global.WorklogUI = { MyPage: MyPage, TeamPage: TeamPage, AdminPage: AdminPage, archiveLabel: archiveLabel };
})(window);
